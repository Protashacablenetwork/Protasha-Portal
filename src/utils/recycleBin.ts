import {
  AppUser,
  BannerAd,
  NotificationItem,
  PaymentChannel,
  PopupNotice,
  QuickHisabOwner,
  RecycleBinEntityType,
  RecycleBinItem,
  StaffAccount,
  StaffAttendanceRecord,
  StaffTransaction,
  SupportTicket,
  Transaction,
  UserSession
} from '../types';
import { CloudOperationType, loadFirebase, loadFirestore, reportCloudError } from './cloudBridge';
import { safeStorage } from './safeStorage';
import {
  broadcastStaffAccounts,
  normalizeAttendanceRecord,
  readCachedStaffAccounts,
  sanitizeAttendanceForRules,
  sanitizeStaffForFirestore,
  syncStaffOrSubAdminUserToDirectory,
  unmarkDeletedStaffId
} from './staffSync';
import { saveStoredUser } from './userStorage';
import { MAX_CLOUD_NOTIFICATIONS, pruneNotificationsLast30Days } from './notificationRetention';
import {
  isSheetSyncActive,
  isInventorySheetSyncActive,
  loadLocalAyByaySheetConfig,
  putFallbackTransaction,
  putFallbackInvItem,
  putFallbackInvLog,
  unmarkLocalDeletedId,
  unmarkDeletedInvItemId,
  unmarkDeletedInvLogId,
  upsertAyByayTransactionToSheet,
  upsertInventoryItemToSheet,
  upsertInventoryLogToSheet
} from './ayByaySheetSync';
import { syncStaffToSheet } from './staffSheetSync';
import { upsertAttendanceToSheet } from './attendanceSheetSync';

export const RECYCLE_BIN_STORAGE_KEY = 'protyasha_recycle_bin';
export const RECYCLE_BIN_TX_DELETED_AT_KEY = 'protyasha_deleted_tx_timestamps';
export const RECYCLE_BIN_RETENTION_DAYS = 30;
export const RECYCLE_BIN_RETENTION_MS = RECYCLE_BIN_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface RecycleBinRetentionInfo {
  deletedAtMs: number;
  expiresAtMs: number;
  remainingMs: number;
  daysLeft: number;
  hoursLeft: number;
  isExpired: boolean;
}

const activePurgeKeys = new Set<string>();

const toSafeNumber = (val: unknown, fallback = 0): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

export function readMainTxDeletedAtMap(): Record<string, string> {
  try {
    const raw = safeStorage.getItem(RECYCLE_BIN_TX_DELETED_AT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    }
  } catch {}
  return {};
}

export function recordMainTxDeletedAt(txId: string, deletedAtIso?: string): string {
  const cleanId = String(txId || '').trim();
  const iso = String(deletedAtIso || new Date().toISOString()).slice(0, 64);
  if (!cleanId) return iso;
  try {
    const map = readMainTxDeletedAtMap();
    map[cleanId] = iso;
    safeStorage.setItem(RECYCLE_BIN_TX_DELETED_AT_KEY, JSON.stringify(map));
  } catch {}
  return iso;
}

export function removeMainTxDeletedAt(txId: string): void {
  const cleanId = String(txId || '').trim();
  if (!cleanId) return;
  try {
    const map = readMainTxDeletedAtMap();
    if (cleanId in map) {
      delete map[cleanId];
      safeStorage.setItem(RECYCLE_BIN_TX_DELETED_AT_KEY, JSON.stringify(map));
    }
  } catch {}
}

export function clearMainTxDeletedAtMap(): void {
  try {
    safeStorage.removeItem(RECYCLE_BIN_TX_DELETED_AT_KEY);
  } catch {}
}

export function getRecycleBinRetentionInfo(
  deletedAt?: string | number | null,
  nowMs: number = Date.now()
): RecycleBinRetentionInfo | null {
  if (deletedAt === undefined || deletedAt === null || deletedAt === '') return null;
  const deletedAtMs =
    typeof deletedAt === 'number'
      ? Number.isFinite(deletedAt)
        ? deletedAt
        : NaN
      : Date.parse(String(deletedAt));
  if (!Number.isFinite(deletedAtMs) || deletedAtMs <= 0) return null;

  const expiresAtMs = deletedAtMs + RECYCLE_BIN_RETENTION_MS;
  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  const isExpired = nowMs >= expiresAtMs;
  const daysLeft = isExpired ? 0 : Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
  const hoursLeft = isExpired ? 0 : Math.ceil(remainingMs / (60 * 60 * 1000));

  return {
    deletedAtMs,
    expiresAtMs,
    remainingMs,
    daysLeft,
    hoursLeft,
    isExpired
  };
}

export function isRecycleBinItemExpired(
  item?: Pick<RecycleBinItem, 'deletedAt'> | null,
  nowMs: number = Date.now()
): boolean {
  if (!item?.deletedAt) return false;
  return getRecycleBinRetentionInfo(item.deletedAt, nowMs)?.isExpired ?? false;
}

export function resolveMainTxDeletedAt(
  txId: string,
  recycleBinItems: RecycleBinItem[] = [],
  txFallbackDeletedAt?: string
): string | undefined {
  const cleanId = String(txId || '').trim();
  if (!cleanId) return txFallbackDeletedAt;
  const matchedBin = (recycleBinItems || []).find(
    (item) => item && item.entityType === 'transaction' && String(item.originalId) === cleanId
  );
  if (matchedBin?.deletedAt) return matchedBin.deletedAt;
  const map = readMainTxDeletedAtMap();
  if (map[cleanId]) return map[cleanId];
  return txFallbackDeletedAt;
}

export function sanitizeBinDocId(rawId?: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `rb_${Date.now()}`;
}

export function buildRecycleBinId(entityType: RecycleBinEntityType, originalId: string): string {
  const cleanOrig = sanitizeBinDocId(originalId).slice(0, 90);
  return sanitizeBinDocId(`rb_${entityType}_${cleanOrig}`);
}

/**
 * Strictly sanitizes any Transaction document so it always complies with
 * `isValidTransaction` in firestore.rules (both `transactions` and `ay_byay_transactions`).
 */
export function sanitizeTransactionForFirestore(
  input: Partial<Transaction> & {
    description?: string;
    categoryType?: 'income' | 'expense';
    paymentMethod?: string;
    purpose?: string;
    createdAt?: string;
  },
  overrides?: { isDeleted?: boolean; source?: 'main' | 'ay-byay' }
): Transaction & Record<string, any> {
  const type: 'income' | 'expense' = input.type === 'expense' ? 'expense' : 'income';
  const id = sanitizeBinDocId(input.id || `trx-${Date.now()}`);
  const out: Transaction & Record<string, any> = {
    id,
    trxId: String(input.trxId || id).slice(0, 64),
    type,
    method: String(input.method || input.paymentMethod || 'নগদ').slice(0, 100),
    amount: toSafeNumber(input.amount, 0),
    person: String(input.person || input.description || 'লেনদেন').slice(0, 200),
    phone: String(input.phone || '').slice(0, 32),
    date: String(input.date || new Date().toISOString().split('T')[0]).slice(0, 32),
    time: String(input.time || '').slice(0, 32),
    note: String(input.note || '').slice(0, 5000),
    category: String(input.category || '').slice(0, 150),
    source: overrides?.source ?? (input.source === 'ay-byay' ? 'ay-byay' : 'main'),
    isDeleted: overrides?.isDeleted !== undefined ? overrides.isDeleted : Boolean(input.isDeleted),
    created: toSafeNumber(input.created, Date.now())
  };

  if (typeof input.bankName === 'string' && input.bankName) {
    out.bankName = input.bankName.slice(0, 150);
  }
  if (typeof input.description === 'string') {
    out.description = input.description.slice(0, 500);
  }
  if (input.categoryType === 'income' || input.categoryType === 'expense') {
    out.categoryType = input.categoryType;
  }
  if (typeof input.paymentMethod === 'string' && input.paymentMethod) {
    out.paymentMethod = input.paymentMethod.slice(0, 100);
  }
  if (typeof input.purpose === 'string' && input.purpose) {
    out.purpose = input.purpose.slice(0, 300);
  }
  if (typeof input.recordedBy === 'string' && input.recordedBy) {
    out.recordedBy = input.recordedBy.slice(0, 128);
  }
  if (typeof input.recordedByGmail === 'string' && input.recordedByGmail) {
    out.recordedByGmail = input.recordedByGmail.slice(0, 200);
  }
  if (typeof input.createdAt === 'string' && input.createdAt) {
    out.createdAt = input.createdAt.slice(0, 64);
  }

  return out;
}

export function readCachedRecycleBin(): RecycleBinItem[] {
  try {
    const raw = safeStorage.getItem(RECYCLE_BIN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item) => item && item.id && item.entityType && item.payload);
      }
    }
  } catch {}
  return [];
}

export function broadcastRecycleBin(items: RecycleBinItem[]): void {
  const safeList = Array.isArray(items)
    ? [...items]
        .filter((i) => i && i.id && i.entityType && i.payload)
        .sort((a, b) => String(b.deletedAt || '').localeCompare(String(a.deletedAt || '')))
    : [];
  try {
    safeStorage.setItem(RECYCLE_BIN_STORAGE_KEY, JSON.stringify(safeList));
  } catch {}
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('recycle-bin-changed', { detail: safeList }));
    }
  } catch {}
}

function compactPayloadForBin(payload: Record<string, any>): Record<string, any> {
  try {
    const cloned = JSON.parse(JSON.stringify(payload || {}));
    const serialized = JSON.stringify(cloned);
    if (serialized.length > 820000) {
      if (typeof cloned.avatarUrl === 'string' && cloned.avatarUrl.length > 100000) {
        cloned.avatarUrl = '';
      }
      if (typeof cloned.image === 'string' && cloned.image.length > 100000) {
        cloned.image = '';
      }
      if (typeof cloned.imageUrl === 'string' && cloned.imageUrl.length > 750000) {
        cloned.imageUrl = cloned.imageUrl.slice(0, 750000);
      }
    }
    return cloned;
  } catch {
    return payload || {};
  }
}

export async function archiveToRecycleBin(params: {
  entityType: RecycleBinEntityType;
  originalId: string | number;
  title: string;
  subtitle?: string;
  amount?: number;
  deletedByUser?: UserSession | null;
  recordedBy?: string | null;
  created?: number;
  deletedAt?: string;
  payload: Record<string, any>;
}): Promise<RecycleBinItem> {
  const originalId = String(params.originalId || '').trim().slice(0, 128) || `item_${Date.now()}`;
  const binId = buildRecycleBinId(params.entityType, originalId);
  const deletedBy =
    params.deletedByUser?.id ||
    params.deletedByUser?.phone ||
    params.deletedByUser?.role ||
    'admin';
  const deletedByName = params.deletedByUser?.name || 'Admin';

  const item: RecycleBinItem = {
    id: binId,
    entityType: params.entityType,
    originalId,
    title: String(params.title || 'ডিলিট করা ডেটা').trim().slice(0, 300) || 'ডিলিট করা ডেটা',
    deletedAt: String(params.deletedAt || new Date().toISOString()).slice(0, 64),
    payload: compactPayloadForBin(params.payload)
  };

  if (params.subtitle) {
    item.subtitle = String(params.subtitle).trim().slice(0, 500);
  }
  if (params.amount !== undefined && Number.isFinite(Number(params.amount))) {
    item.amount = Number(params.amount);
  }
  if (deletedBy) {
    item.deletedBy = String(deletedBy).slice(0, 128);
  }
  if (deletedByName) {
    item.deletedByName = String(deletedByName).slice(0, 150);
  }
  if (params.created !== undefined && Number.isFinite(Number(params.created))) {
    item.created = Number(params.created);
  }
  if (params.recordedBy) {
    item.recordedBy = String(params.recordedBy).slice(0, 128);
  }

  const existing = readCachedRecycleBin().filter((i) => i.id !== item.id);
  broadcastRecycleBin([item, ...existing]);

  try {
    const [{ db, safeSetDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);
    await safeSetDoc(doc(db, 'recycle_bin', item.id), item);
  } catch (err) {
    void reportCloudError(err, CloudOperationType.WRITE, `recycle_bin/${item.id}`);
  }

  return item;
}

export async function removeRecycleBinItemFromCloud(binId: string): Promise<void> {
  const cleanId = sanitizeBinDocId(binId);
  const remaining = readCachedRecycleBin().filter((i) => i.id !== cleanId);
  broadcastRecycleBin(remaining);
  try {
    const [{ db, safeDeleteDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);
    await safeDeleteDoc(doc(db, 'recycle_bin', cleanId));
  } catch (err) {
    void reportCloudError(err, CloudOperationType.DELETE, `recycle_bin/${cleanId}`);
  }
}

export async function emptyRecycleBinItemsFromCloud(items: RecycleBinItem[]): Promise<void> {
  if (!Array.isArray(items) || items.length === 0) return;
  const ids = new Set(items.map((i) => i.id));
  const remaining = readCachedRecycleBin().filter((i) => !ids.has(i.id));
  broadcastRecycleBin(remaining);

  try {
    const [{ db, safeDeleteDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);
    await Promise.all(
      items.map((i) =>
        safeDeleteDoc(doc(db, 'recycle_bin', sanitizeBinDocId(i.id))).catch((err) => {
          void reportCloudError(err, CloudOperationType.DELETE, `recycle_bin/${i.id}`);
        })
      )
    );
  } catch {}
}

export interface RestoreRecycleBinCallbacks {
  onMainTransactionRestored?: (trx: Transaction) => void;
  onStaffAccountsUpdated?: (list: StaffAccount[]) => void;
  onSupportTicketRestored?: (ticket: SupportTicket) => void;
  onAttendanceRestored?: (rec: StaffAttendanceRecord) => void;
  onOwnerRestored?: (owner: QuickHisabOwner) => void;
  onBannerRestored?: (banner: BannerAd) => void;
  onChannelRestored?: (channel: PaymentChannel) => void;
  onPopupNoticeRestored?: (notice: PopupNotice) => void;
  onNotificationRestored?: (notif: NotificationItem) => void;
}

export async function restoreRecycleBinItem(
  item: RecycleBinItem,
  callbacks?: RestoreRecycleBinCallbacks
): Promise<void> {
  const [{ db, staffDb, safeSetDoc, safeDeleteDoc }, { doc, getDoc }] = await Promise.all([
    loadFirebase(),
    loadFirestore()
  ]);

  const nowIso = new Date().toISOString();
  const payload = item.payload || {};

  switch (item.entityType) {
    case 'transaction': {
      const restored = sanitizeTransactionForFirestore(payload, { isDeleted: false, source: 'main' });
      await safeSetDoc(doc(db, 'transactions', restored.id), restored);
      try {
        const raw = safeStorage.getItem('protyasha_transactions');
        const list: Transaction[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((t) => t.id === restored.id);
        const next = exists ? list.map((t) => (t.id === restored.id ? restored : t)) : [restored, ...list];
        safeStorage.setItem('protyasha_transactions', JSON.stringify(next));
      } catch {}
      callbacks?.onMainTransactionRestored?.(restored);
      break;
    }

    case 'ay_byay_tx': {
      const restored = sanitizeTransactionForFirestore(payload, { isDeleted: false, source: 'ay-byay' });
      if (restored.id.startsWith('tx-bill-') || restored.id.startsWith('tx-cash-reserve-')) {
        try {
          const rawDismissed = safeStorage.getItem('ay_byay_dismissed_auto_tx');
          if (rawDismissed) {
            const map = JSON.parse(rawDismissed);
            if (map && typeof map === 'object' && restored.id in map) {
              delete map[restored.id];
              safeStorage.setItem('ay_byay_dismissed_auto_tx', JSON.stringify(map));
            }
          }
        } catch {}
      }

      const activeSheetCfg = loadLocalAyByaySheetConfig();
      const sheetActive = isSheetSyncActive(activeSheetCfg);
      const [cloudRes, sheetRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_transactions', restored.id), restored)
          .then(() => ({ ok: true as const, err: null as unknown }))
          .catch((err) => ({ ok: false as const, err })),
        sheetActive
          ? upsertAyByayTransactionToSheet(restored as any, activeSheetCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);

      if (!cloudRes.ok && !sheetRes.ok) {
        throw cloudRes.err || new Error('রিস্টোর ব্যর্থ হয়েছে');
      }

      unmarkLocalDeletedId(restored.id);
      if (!cloudRes.ok && sheetRes.ok) {
        putFallbackTransaction(restored as any);
      }

      try {
        const raw = safeStorage.getItem('isp_cache_txns');
        const list: any[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((t) => t.id === restored.id);
        const next = exists ? list.map((t) => (t.id === restored.id ? restored : t)) : [restored, ...list];
        safeStorage.setItem('isp_cache_txns', JSON.stringify(next));
        safeStorage.setItem('protyasha_transactions', JSON.stringify(next));
        window.dispatchEvent(
          new CustomEvent('aybyay-data-changed', {
            detail: { action: 'restored', type: 'transactions', data: next, restoredTx: restored }
          })
        );
      } catch {}
      break;
    }

    case 'staff': {
      const sanitized = sanitizeStaffForFirestore({
        ...payload,
        id: payload.id || item.originalId,
        isActive: true,
        updatedAt: nowIso
      });
      const nextDeletedIds = unmarkDeletedStaffId(sanitized.id);
      await safeSetDoc(doc(staffDb, 'staff', sanitized.id), sanitized, undefined, { critical: true });
      await safeSetDoc(
        doc(db, 'settings', 'staff_meta'),
        { initialized: true, updatedAt: nowIso, deletedIds: nextDeletedIds },
        { merge: true },
        { critical: true }
      ).catch(() => {});
      const current = readCachedStaffAccounts();
      const exists = current.some((s) => String(s.id) === String(sanitized.id));
      const updatedList = exists
        ? current.map((s) => (String(s.id) === String(sanitized.id) ? sanitized : s))
        : [sanitized, ...current];
      broadcastStaffAccounts(updatedList);
      void syncStaffToSheet(sanitized).catch(() => {});
      callbacks?.onStaffAccountsUpdated?.(updatedList);
      break;
    }

    case 'staff_tx': {
      const tx = payload.transaction as StaffTransaction | undefined;
      const targetStaffId = String(payload.staffId || tx?.staffId || '').trim();
      if (!tx || !targetStaffId) break;

      let parentStaff: StaffAccount | null = null;
      try {
        const snap = await getDoc(doc(staffDb, 'staff', targetStaffId));
        if (snap.exists()) {
          parentStaff = snap.data() as StaffAccount;
        }
      } catch {}
      if (!parentStaff) {
        parentStaff =
          readCachedStaffAccounts().find((s) => String(s.id) === targetStaffId) || {
            id: targetStaffId,
            name: String(payload.staffName || 'স্টাফ'),
            phone: String(payload.staffPhone || ''),
            role: String(payload.staffRole || 'লাইন টেকনিশিয়ান'),
            totalDue: 0,
            totalCollected: 0,
            remainingDue: 0,
            createdAt: nowIso,
            isActive: true,
            transactions: []
          };
      }

      const nextDeletedIds = unmarkDeletedStaffId(targetStaffId);
      const existingTxs = Array.isArray(parentStaff.transactions) ? parentStaff.transactions : [];
      const alreadyHasTx = existingTxs.some((t) => String(t.id) === String(tx.id));
      const restoredTxs = alreadyHasTx ? existingTxs : [tx, ...existingTxs];
      const newTotalDue = restoredTxs
        .filter((t) => t.type === 'due')
        .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
      const newTotalCollected = restoredTxs
        .filter((t) => t.type === 'collection')
        .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

      const sanitizedStaff = sanitizeStaffForFirestore({
        ...parentStaff,
        id: targetStaffId,
        totalDue: newTotalDue,
        totalCollected: newTotalCollected,
        remainingDue: newTotalDue - newTotalCollected,
        transactions: restoredTxs,
        updatedAt: nowIso
      });

      await safeSetDoc(doc(staffDb, 'staff', sanitizedStaff.id), sanitizedStaff, undefined, { critical: true });
      await safeSetDoc(
        doc(db, 'settings', 'staff_meta'),
        { initialized: true, updatedAt: nowIso, deletedIds: nextDeletedIds },
        { merge: true },
        { critical: true }
      ).catch(() => {});

      const current = readCachedStaffAccounts();
      const exists = current.some((s) => String(s.id) === String(sanitizedStaff.id));
      const updatedList = exists
        ? current.map((s) => (String(s.id) === String(sanitizedStaff.id) ? sanitizedStaff : s))
        : [sanitizedStaff, ...current];
      broadcastStaffAccounts(updatedList);
      void syncStaffToSheet(sanitizedStaff).catch(() => {});
      callbacks?.onStaffAccountsUpdated?.(updatedList);
      break;
    }

    case 'support_ticket': {
      const ticket: SupportTicket = {
        ...(payload as SupportTicket),
        id: String(payload.id || item.originalId),
        updatedAt: nowIso
      };
      await safeSetDoc(doc(db, 'support_tickets', ticket.id), ticket);
      try {
        const raw = safeStorage.getItem('protyasha_support_tickets');
        const list: SupportTicket[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((t) => t.id === ticket.id);
        const next = exists ? list.map((t) => (t.id === ticket.id ? ticket : t)) : [ticket, ...list];
        safeStorage.setItem('protyasha_support_tickets', JSON.stringify(next));
      } catch {}
      callbacks?.onSupportTicketRestored?.(ticket);
      break;
    }

    case 'attendance': {
      const normalized = normalizeAttendanceRecord(payload, String(payload.id || item.originalId));
      const rec: StaffAttendanceRecord = sanitizeAttendanceForRules(
        normalized || {
          ...(payload as StaffAttendanceRecord),
          id: String(payload.id || item.originalId),
          updatedAt: nowIso
        }
      );
      await safeSetDoc(doc(db, 'staff_attendance', rec.id), rec, undefined, { critical: true });
      void upsertAttendanceToSheet(rec).catch(() => {});
      try {
        const raw = safeStorage.getItem('protyasha_staff_attendance');
        const list: StaffAttendanceRecord[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((r) => r.id === rec.id);
        const next = exists ? list.map((r) => (r.id === rec.id ? rec : r)) : [rec, ...list];
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(next));
      } catch {}
      callbacks?.onAttendanceRestored?.(rec);
      break;
    }

    case 'owner': {
      const owner: QuickHisabOwner = {
        id: String(payload.id || item.originalId),
        name: String(payload.name || item.title).slice(0, 150),
        shareUnits: toSafeNumber(payload.shareUnits, 1),
        ...(payload.phone ? { phone: String(payload.phone).slice(0, 32) } : {}),
        ...(payload.address ? { address: String(payload.address).slice(0, 300) } : {}),
        ...(payload.notes ? { notes: String(payload.notes).slice(0, 1000) } : {}),
        ...(payload.avatarUrl ? { avatarUrl: String(payload.avatarUrl).slice(0, 900000) } : {}),
        ...(payload.isHalf !== undefined ? { isHalf: Boolean(payload.isHalf) } : {}),
        ...(payload.recordedBy ? { recordedBy: String(payload.recordedBy).slice(0, 128) } : {}),
        createdAt: String(payload.createdAt || nowIso).slice(0, 64),
        updatedAt: nowIso
      };
      await safeSetDoc(doc(db, 'quick_hisab_owners', String(owner.id)), owner);
      try {
        const raw = safeStorage.getItem('protyasha_quick_hisab_owners');
        const list: QuickHisabOwner[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((o) => String(o.id) === String(owner.id));
        const next = exists ? list.map((o) => (String(o.id) === String(owner.id) ? owner : o)) : [...list, owner];
        safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(next));
      } catch {}
      callbacks?.onOwnerRestored?.(owner);
      break;
    }

    case 'user': {
      const restoredUser: AppUser = {
        ...(payload as AppUser),
        id: String(payload.id || item.originalId),
        role: payload.role || 'user',
        status: payload.status === 'suspended' ? 'suspended' : 'active',
        updatedAt: nowIso
      };
      await safeSetDoc(doc(db, 'users', restoredUser.id), restoredUser);
      saveStoredUser(restoredUser);
      if (restoredUser.role === 'staff') {
        await syncStaffOrSubAdminUserToDirectory(restoredUser).catch(() => {});
      }
      break;
    }

    case 'banner': {
      const banner: BannerAd & { updatedAt?: string } = {
        id: String(payload.id || item.originalId),
        badgeBn: String(payload.badgeBn || '').slice(0, 100),
        badgeEn: String(payload.badgeEn || '').slice(0, 100),
        titleBn: String(payload.titleBn || item.title).slice(0, 200),
        titleEn: String(payload.titleEn || '').slice(0, 200),
        subtitleBn: String(payload.subtitleBn || '').slice(0, 400),
        subtitleEn: String(payload.subtitleEn || '').slice(0, 400),
        imageUrl: String(payload.imageUrl || '').slice(0, 900000) || 'https://placehold.co/800x400?text=Banner',
        linkUrl: String(payload.linkUrl || '').slice(0, 500),
        isActive: payload.isActive !== false,
        priority: toSafeNumber(payload.priority, 1),
        updatedAt: nowIso
      };
      await safeSetDoc(doc(db, 'banners', banner.id), banner);
      try {
        const raw = safeStorage.getItem('protyasha_banners');
        const list: BannerAd[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((b) => String(b.id) === banner.id);
        const next = exists ? list.map((b) => (String(b.id) === banner.id ? banner : b)) : [...list, banner];
        safeStorage.setItem('protyasha_banners', JSON.stringify(next));
      } catch {}
      callbacks?.onBannerRestored?.(banner);
      break;
    }

    case 'channel': {
      const channel: PaymentChannel & { order?: number; updatedAt?: string } = {
        id: String(payload.id || item.originalId),
        name: String(payload.name || item.title).slice(0, 100),
        labelBn: String(payload.labelBn || payload.name || item.title).slice(0, 150),
        labelEn: String(payload.labelEn || payload.name || item.title).slice(0, 150),
        icon: String(payload.icon || 'wallet').slice(0, 64),
        ...(payload.imageUrl ? { imageUrl: String(payload.imageUrl).slice(0, 900000) } : {}),
        color: String(payload.color || 'text-slate-700').slice(0, 100),
        bg: String(payload.bg || 'bg-slate-50').slice(0, 100),
        border: String(payload.border || 'border-slate-200').slice(0, 100),
        isDefault: Boolean(payload.isDefault),
        order: toSafeNumber((payload as any).order, 99),
        updatedAt: nowIso
      };
      await safeSetDoc(doc(db, 'channels', channel.id), channel);
      try {
        const raw = safeStorage.getItem('protyasha_channels');
        const list: PaymentChannel[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((c) => String(c.id) === channel.id);
        const next = exists ? list.map((c) => (String(c.id) === channel.id ? channel : c)) : [...list, channel];
        safeStorage.setItem('protyasha_channels', JSON.stringify(next));
      } catch {}
      callbacks?.onChannelRestored?.(channel);
      break;
    }

    case 'popup_notice': {
      const notice: PopupNotice = {
        ...(payload as PopupNotice),
        id: String(payload.id || item.originalId),
        updatedAt: nowIso
      };
      await safeSetDoc(doc(db, 'popup_notices', notice.id), notice);
      try {
        const raw = safeStorage.getItem('protyasha_popup_notices');
        const list: PopupNotice[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((n) => n.id === notice.id);
        const next = exists ? list.map((n) => (n.id === notice.id ? notice : n)) : [notice, ...list];
        safeStorage.setItem('protyasha_popup_notices', JSON.stringify(next));
      } catch {}
      callbacks?.onPopupNoticeRestored?.(notice);
      break;
    }

    case 'notification': {
      const notif = payload as NotificationItem;
      const notifRef = doc(db, 'settings', 'broadcast_notifications');
      let existingList: NotificationItem[] = [];
      try {
        const snap = await getDoc(notifRef);
        if (snap.exists() && Array.isArray(snap.data()?.list)) {
          existingList = snap.data().list as NotificationItem[];
        }
      } catch {}
      if (existingList.length === 0) {
        try {
          const raw = safeStorage.getItem('protyasha_notifications');
          if (raw) existingList = JSON.parse(raw);
        } catch {}
      }
      const exists = existingList.some((n) => n.id === notif.id);
      const next = pruneNotificationsLast30Days(
        exists ? existingList : [notif, ...existingList],
        MAX_CLOUD_NOTIFICATIONS
      );
      await safeSetDoc(notifRef, { list: next, updatedAt: nowIso });
      try {
        safeStorage.setItem('protyasha_notifications', JSON.stringify(next));
      } catch {}
      callbacks?.onNotificationRestored?.(notif);
      break;
    }

    case 'salary': {
      const sal = { ...payload, id: String(payload.id || item.originalId), updatedAt: nowIso };
      await safeSetDoc(doc(staffDb, 'ay_byay_salaries', sal.id), sal);
      safeSetDoc(doc(staffDb, 'staff_salaries', sal.id), sal).catch(() => {});
      try {
        const raw = safeStorage.getItem('isp_cache_salaries');
        const list: any[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((s) => s.id === sal.id);
        const next = exists ? list.map((s) => (s.id === sal.id ? sal : s)) : [sal, ...list];
        safeStorage.setItem('isp_cache_salaries', JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'restored', type: 'salaries', data: next } }));
      } catch {}
      break;
    }

    case 'inventory_item': {
      const inv = { ...payload, id: String(payload.id || item.originalId), updatedAt: nowIso };
      const sheetCfg = loadLocalAyByaySheetConfig();
      const invSheetOn = isInventorySheetSyncActive(sheetCfg);
      const [cloudRes, sheetRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_inventory', inv.id), inv)
          .then(() => ({ ok: true as const, err: null as unknown }))
          .catch((err) => ({ ok: false as const, err })),
        invSheetOn
          ? upsertInventoryItemToSheet(inv as any, sheetCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);
      if (!cloudRes.ok && !sheetRes.ok) {
        throw cloudRes.err || new Error('মালামাল রিস্টোর ব্যর্থ হয়েছে');
      }
      unmarkDeletedInvItemId(inv.id);
      if (!cloudRes.ok && sheetRes.ok) putFallbackInvItem(inv as any);
      try {
        const raw = safeStorage.getItem('isp_cache_inventory');
        const list: any[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((i) => i.id === inv.id);
        const next = exists ? list.map((i) => (i.id === inv.id ? inv : i)) : [inv, ...list];
        safeStorage.setItem('isp_cache_inventory', JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'restored', type: 'inventory_item', item: inv } }));
      } catch {}
      break;
    }

    case 'inventory_log': {
      const log: Record<string, any> = { ...payload, id: String(payload.id || item.originalId) };
      const sheetCfg = loadLocalAyByaySheetConfig();
      const invSheetOn = isInventorySheetSyncActive(sheetCfg);
      const [cloudRes, sheetRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_inventory_logs', log.id), log)
          .then(() => ({ ok: true as const, err: null as unknown }))
          .catch((err) => ({ ok: false as const, err })),
        invSheetOn
          ? upsertInventoryLogToSheet(log as any, sheetCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);
      if (!cloudRes.ok && !sheetRes.ok) {
        throw cloudRes.err || new Error('মুভমেন্ট লগ রিস্টোর ব্যর্থ হয়েছে');
      }
      unmarkDeletedInvLogId(log.id);
      if (!cloudRes.ok && sheetRes.ok) putFallbackInvLog(log as any);
      try {
        let invItem: any = null;
        try {
          const invSnap = await getDoc(doc(staffDb, 'ay_byay_inventory', String(log.itemId)));
          if (invSnap.exists()) invItem = invSnap.data();
        } catch {}
        if (!invItem) {
          const rawInv = safeStorage.getItem('isp_cache_inventory');
          const invList: any[] = rawInv ? JSON.parse(rawInv) : [];
          invItem = invList.find((i) => i && String(i.id) === String(log.itemId)) || null;
        }
        if (invItem) {
          const delta = Number(log.quantity) || 0;
          const nextStock =
            log.type === 'in' || log.type === 'return'
              ? (Number(invItem.currentStock) || 0) + delta
              : Math.max(0, (Number(invItem.currentStock) || 0) - delta);
          const updatedInv = { ...invItem, currentStock: nextStock, updatedAt: nowIso };
          await safeSetDoc(doc(staffDb, 'ay_byay_inventory', String(log.itemId)), updatedInv).catch(() => {});
          if (invSheetOn) {
            await upsertInventoryItemToSheet(updatedInv as any, sheetCfg).catch(() => {});
          }
          window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'restored', type: 'inventory_item', item: updatedInv } }));
        }
      } catch {}
      try {
        const raw = safeStorage.getItem('isp_cache_inventory_logs');
        const list: any[] = raw ? JSON.parse(raw) : [];
        const exists = list.some((l) => l.id === log.id);
        const next = exists ? list.map((l) => (l.id === log.id ? log : l)) : [log, ...list];
        safeStorage.setItem('isp_cache_inventory_logs', JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'restored', type: 'inventory_log', log } }));
      } catch {}
      break;
    }
  }

  // Delete from recycle_bin collection and cache after successful restoration
  await safeDeleteDoc(doc(db, 'recycle_bin', sanitizeBinDocId(item.id))).catch((err) => {
    void reportCloudError(err, CloudOperationType.DELETE, `recycle_bin/${item.id}`);
  });
  if (item.entityType === 'transaction') {
    removeMainTxDeletedAt(String(item.originalId));
  }
  const remaining = readCachedRecycleBin().filter((i) => i.id !== item.id);
  broadcastRecycleBin(remaining);
}

export async function purgeExpiredRecycleBinEntries(params: {
  recycleBinItems: RecycleBinItem[];
  transactions: Transaction[];
  nowMs?: number;
}): Promise<{
  purgedBinIds: string[];
  purgedMainTxIds: string[];
  purgedCount: number;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const binItems = Array.isArray(params.recycleBinItems) ? params.recycleBinItems : [];
  const txs = Array.isArray(params.transactions) ? params.transactions : [];
  const localDeletedMap = readMainTxDeletedAtMap();

  const binByMainTxId = new Map<string, RecycleBinItem>();
  binItems.forEach((item) => {
    if (item && item.entityType === 'transaction' && item.originalId) {
      binByMainTxId.set(String(item.originalId), item);
    }
  });

  const binIdsToPurge = new Set<string>();
  const mainTxIdsToPurge = new Set<string>();

  binItems.forEach((item) => {
    if (!item || !item.id) return;
    if (!isRecycleBinItemExpired(item, nowMs)) return;
    const lockKey = `bin:${item.id}`;
    if (!activePurgeKeys.has(lockKey)) {
      activePurgeKeys.add(lockKey);
      binIdsToPurge.add(item.id);
      if (item.entityType === 'transaction' && item.originalId) {
        const txId = String(item.originalId);
        const txLockKey = `tx:${txId}`;
        if (!activePurgeKeys.has(txLockKey)) {
          activePurgeKeys.add(txLockKey);
          mainTxIdsToPurge.add(txId);
        }
      }
    }
  });

  txs.forEach((trx) => {
    if (!trx || !trx.id) return;
    if (!(trx.isDeleted === true || (trx as any).isDeleted === 'true')) return;
    const txId = String(trx.id);
    const companionBin = binByMainTxId.get(txId);
    const deletedAtStr = companionBin?.deletedAt || localDeletedMap[txId] || (trx as any).deletedAt;
    const retention = getRecycleBinRetentionInfo(deletedAtStr, nowMs);
    if (!retention?.isExpired) return;

    const txLockKey = `tx:${txId}`;
    if (!activePurgeKeys.has(txLockKey)) {
      activePurgeKeys.add(txLockKey);
      mainTxIdsToPurge.add(txId);
    }
    if (companionBin?.id && !binIdsToPurge.has(companionBin.id)) {
      const binLockKey = `bin:${companionBin.id}`;
      if (!activePurgeKeys.has(binLockKey)) {
        activePurgeKeys.add(binLockKey);
        binIdsToPurge.add(companionBin.id);
      }
    }
  });

  const purgedBinIds = Array.from(binIdsToPurge);
  const purgedMainTxIds = Array.from(mainTxIdsToPurge);

  if (purgedBinIds.length === 0 && purgedMainTxIds.length === 0) {
    return { purgedBinIds: [], purgedMainTxIds: [], purgedCount: 0 };
  }

  try {
    if (purgedBinIds.length > 0) {
      const purgedBinSet = new Set(purgedBinIds);
      const remainingBin = readCachedRecycleBin().filter((i) => !purgedBinSet.has(i.id));
      broadcastRecycleBin(remainingBin);
    }

    if (purgedMainTxIds.length > 0) {
      const purgedTxSet = new Set(purgedMainTxIds);
      try {
        const raw = safeStorage.getItem('protyasha_transactions');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const nextTxs = parsed.filter((t: any) => !purgedTxSet.has(String(t?.id)));
            safeStorage.setItem('protyasha_transactions', JSON.stringify(nextTxs));
          }
        }
      } catch {}
      purgedMainTxIds.forEach((txId) => removeMainTxDeletedAt(txId));
    }

    const [{ db, safeDeleteDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);

    await Promise.all([
      ...purgedBinIds.map((binId) =>
        safeDeleteDoc(doc(db, 'recycle_bin', sanitizeBinDocId(binId))).catch((err) => {
          void reportCloudError(err, CloudOperationType.DELETE, `recycle_bin/${binId}`);
        })
      ),
      ...purgedMainTxIds.map((txId) =>
        safeDeleteDoc(doc(db, 'transactions', txId)).catch((err) => {
          void reportCloudError(err, CloudOperationType.DELETE, `transactions/${txId}`);
        })
      )
    ]);
  } finally {
    purgedBinIds.forEach((id) => activePurgeKeys.delete(`bin:${id}`));
    purgedMainTxIds.forEach((id) => activePurgeKeys.delete(`tx:${id}`));
  }

  return {
    purgedBinIds,
    purgedMainTxIds,
    purgedCount: new Set([
      ...purgedBinIds,
      ...purgedMainTxIds.map((id) => buildRecycleBinId('transaction', id))
    ]).size
  };
}

