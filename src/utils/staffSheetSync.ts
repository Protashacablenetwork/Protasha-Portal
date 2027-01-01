import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { staffDb, safeSetDoc } from './firebase';
import { safeStorage } from './safeStorage';
import type { StaffAccount, StaffTransaction } from '../types';

export const STAFF_SHEET_CONFIG_DOC = 'staff_sheet_sync';
export const STAFF_SHEET_CONFIG_CACHE_KEY = 'protyasha_staff_sheet_config_v1';
export const STAFF_SHEET_PENDING_KEY = 'protyasha_staff_sheet_pending_v1';
export const STAFF_SHEET_CONFIG_EVENT = 'protyasha-staff-sheet-config-updated';

export interface StaffSheetSyncConfig {
  enabled: boolean;
  scriptUrl: string;
  sheetUrl?: string;
  secretToken?: string;
  lastSyncedAt?: string;
  lastStatus?: 'idle' | 'ok' | 'error';
  lastError?: string;
  totalPeople?: number;
  totalTabs?: number;
  totalTransactions?: number;
  readFromSheetOnly?: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface StaffSheetPendingOp {
  id: string;
  op: 'upsert_staff' | 'delete_staff' | 'delete_staff_tx';
  staff?: StaffAccount;
  staffId: string;
  staffName?: string;
  txId?: string;
  ts: number;
}

export const DEFAULT_STAFF_SHEET_CONFIG: StaffSheetSyncConfig = {
  enabled: false,
  scriptUrl: '',
  sheetUrl: '',
  secretToken: '',
  lastStatus: 'idle',
  readFromSheetOnly: true,
  updatedAt: ''
};

export function isValidStaffScriptUrl(url: string): boolean {
  const raw = String(url || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'script.google.com' || host === 'script.googleusercontent.com';
  } catch {
    return false;
  }
}

export function isStaffSheetSyncActive(cfg?: StaffSheetSyncConfig | null): boolean {
  return Boolean(cfg && cfg.enabled && isValidStaffScriptUrl(cfg.scriptUrl));
}

export function isStaffSheetFirstReadActive(cfg?: StaffSheetSyncConfig | null): boolean {
  const c = cfg || loadLocalStaffSheetConfig();
  return isStaffSheetSyncActive(c) && c.readFromSheetOnly !== false;
}

export function mergeStaffWithSheetPreserveAvatars(
  localList: StaffAccount[],
  sheetList: StaffAccount[]
): StaffAccount[] {
  const localById = new Map<string, StaffAccount>();
  (localList || []).forEach((a) => {
    if (a && a.id) localById.set(String(a.id), a);
  });
  return (sheetList || []).map((s) => {
    const existing = localById.get(String(s.id));
    if (!existing) return s;
    return {
      ...s,
      avatarUrl: s.avatarUrl || existing.avatarUrl || ''
    };
  });
}

export function loadLocalStaffSheetConfig(): StaffSheetSyncConfig {
  try {
    const raw = safeStorage.getItem(STAFF_SHEET_CONFIG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          ...DEFAULT_STAFF_SHEET_CONFIG,
          ...parsed,
          enabled: Boolean(parsed.enabled),
          scriptUrl: String(parsed.scriptUrl || '').trim(),
          sheetUrl: String(parsed.sheetUrl || '').trim(),
          secretToken: String(parsed.secretToken || '').trim(),
          readFromSheetOnly: parsed.readFromSheetOnly !== false
        };
      }
    }
  } catch {}
  return { ...DEFAULT_STAFF_SHEET_CONFIG };
}

function saveLocalConfigOnly(cfg: StaffSheetSyncConfig): void {
  try {
    safeStorage.setItem(STAFF_SHEET_CONFIG_CACHE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(STAFF_SHEET_CONFIG_EVENT, { detail: cfg }));
  } catch {}
}

export async function saveStaffSheetConfig(
  patch: Partial<StaffSheetSyncConfig>,
  actor?: string
): Promise<{ ok: boolean; savedToCloud: boolean; config: StaffSheetSyncConfig; error?: string }> {
  const current = loadLocalStaffSheetConfig();
  const merged: StaffSheetSyncConfig = {
    ...current,
    ...patch,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    scriptUrl: String(patch.scriptUrl !== undefined ? patch.scriptUrl : current.scriptUrl || '').trim(),
    sheetUrl: String(patch.sheetUrl !== undefined ? patch.sheetUrl : current.sheetUrl || '').trim(),
    secretToken: String(patch.secretToken !== undefined ? patch.secretToken : current.secretToken || '').trim(),
    readFromSheetOnly:
      patch.readFromSheetOnly !== undefined
        ? Boolean(patch.readFromSheetOnly)
        : current.readFromSheetOnly !== false,
    updatedAt: new Date().toISOString(),
    updatedBy: actor || current.updatedBy || 'admin'
  };

  if (merged.enabled && !isValidStaffScriptUrl(merged.scriptUrl)) {
    return {
      ok: false,
      savedToCloud: false,
      config: current,
      error: 'সঠিক Google Apps Script Web App URL দিন (https://script.google.com/macros/s/.../exec)'
    };
  }

  saveLocalConfigOnly(merged);

  let savedToCloud = false;
  try {
    await safeSetDoc(doc(staffDb, 'settings', STAFF_SHEET_CONFIG_DOC), merged);
    savedToCloud = true;
  } catch (err) {
    console.warn('[StaffSheetSync] Could not save config to Firestore (local cache kept):', err);
  }

  return { ok: true, savedToCloud, config: merged };
}

export function subscribeStaffSheetConfig(
  onUpdate: (cfg: StaffSheetSyncConfig) => void
): () => void {
  onUpdate(loadLocalStaffSheetConfig());

  const handleLocalEvent = (e: Event) => {
    const detail = (e as CustomEvent<StaffSheetSyncConfig>)?.detail;
    onUpdate(detail || loadLocalStaffSheetConfig());
  };
  window.addEventListener(STAFF_SHEET_CONFIG_EVENT, handleLocalEvent);

  let unsub: (() => void) | null = null;
  try {
    unsub = onSnapshot(
      doc(staffDb, 'settings', STAFF_SHEET_CONFIG_DOC),
      (snap) => {
        if (!snap.exists()) return;
        const cloud = snap.data() as Partial<StaffSheetSyncConfig>;
        if (!cloud || typeof cloud !== 'object') return;
        const local = loadLocalStaffSheetConfig();
        const next: StaffSheetSyncConfig = {
          ...DEFAULT_STAFF_SHEET_CONFIG,
          ...local,
          ...cloud,
          enabled: Boolean(cloud.enabled),
          scriptUrl: String(cloud.scriptUrl || '').trim(),
          sheetUrl: String(cloud.sheetUrl || '').trim(),
          secretToken: String(cloud.secretToken || '').trim()
        };
        saveLocalConfigOnly(next);
      },
      () => {}
    );
  } catch {}

  return () => {
    window.removeEventListener(STAFF_SHEET_CONFIG_EVENT, handleLocalEvent);
    if (unsub) {
      try { unsub(); } catch {}
    }
  };
}

async function resolveActiveConfig(override?: StaffSheetSyncConfig | null): Promise<StaffSheetSyncConfig> {
  if (override) return override;
  const local = loadLocalStaffSheetConfig();
  if (local.enabled && isValidStaffScriptUrl(local.scriptUrl)) return local;
  try {
    const snap = await getDoc(doc(staffDb, 'settings', STAFF_SHEET_CONFIG_DOC));
    if (snap.exists()) {
      const cloud = snap.data() as Partial<StaffSheetSyncConfig>;
      if (cloud && typeof cloud === 'object') {
        const merged: StaffSheetSyncConfig = {
          ...DEFAULT_STAFF_SHEET_CONFIG,
          ...local,
          ...cloud,
          enabled: Boolean(cloud.enabled),
          scriptUrl: String(cloud.scriptUrl || '').trim(),
          sheetUrl: String(cloud.sheetUrl || '').trim(),
          secretToken: String(cloud.secretToken || '').trim()
        };
        saveLocalConfigOnly(merged);
        return merged;
      }
    }
  } catch {}
  return local;
}

// -----------------------------------------------------------------------------
// Pending queue (automatic retry when back online)
// -----------------------------------------------------------------------------
function loadPendingOps(): StaffSheetPendingOp[] {
  try {
    const raw = safeStorage.getItem(STAFF_SHEET_PENDING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function savePendingOps(ops: StaffSheetPendingOp[]): void {
  try {
    safeStorage.setItem(STAFF_SHEET_PENDING_KEY, JSON.stringify(ops.slice(-150)));
  } catch {}
}

function enqueuePendingOp(op: StaffSheetPendingOp): void {
  const existing = loadPendingOps().filter((p) => !(p.staffId === op.staffId && p.op === op.op && (p.txId || '') === (op.txId || '')));
  existing.push(op);
  savePendingOps(existing);
}

function removePendingOpForStaff(staffId: string, op?: StaffSheetPendingOp['op'], txId?: string): void {
  const cleanId = String(staffId || '').trim();
  savePendingOps(
    loadPendingOps().filter((p) => {
      if (String(p.staffId) !== cleanId) return true;
      if (op && p.op !== op) return true;
      if (txId && String(p.txId || '') !== String(txId)) return true;
      return false;
    })
  );
}

// -----------------------------------------------------------------------------
// Sanitize StaffAccount & transactions (strips huge base64 avatars for fast sync)
// -----------------------------------------------------------------------------
function sanitizeTxForSheet(tx: StaffTransaction, staffId: string): StaffTransaction {
  return {
    id: String(tx.id || `stx-${Date.now()}`),
    staffId: String(tx.staffId || staffId),
    type: tx.type === 'collection' ? 'collection' : 'due',
    amount: Number(tx.amount) || 0,
    date: String(tx.date || ''),
    time: String(tx.time || ''),
    userName: String(tx.userName || ''),
    customerName: String(tx.customerName || ''),
    customerAddress: String(tx.customerAddress || ''),
    reference: String(tx.reference || ''),
    note: String(tx.note || ''),
    recordedBy: String(tx.recordedBy || ''),
    created: Number(tx.created) || Date.now()
  };
}

export function sanitizeStaffForSheet(staff: StaffAccount): Omit<StaffAccount, 'avatarUrl'> & { avatarUrl: string; updatedAt: string } {
  const staffId = String(staff.id || '').trim();
  const cleanTxs = Array.isArray(staff.transactions)
    ? Array.from(
        new Map(
          staff.transactions
            .filter((t) => t && t.id)
            .map((t) => [String(t.id), sanitizeTxForSheet(t, staffId)])
        ).values()
      ).sort((a, b) => (Number(a.created) || 0) - (Number(b.created) || 0))
    : [];

  const totalDue = cleanTxs
    .filter((t) => t.type === 'due')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const totalCollected = cleanTxs
    .filter((t) => t.type === 'collection')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  return {
    id: staffId,
    name: String(staff.name || 'সদস্য').trim(),
    phone: String(staff.phone || '').trim(),
    role: String(staff.role || 'স্টাফ').trim(),
    userCode: String(staff.userCode || '').trim(),
    address: String(staff.address || '').trim(),
    reference: String(staff.reference || '').trim(),
    // Never ship large base64 images to Google Sheets
    avatarUrl:
      typeof staff.avatarUrl === 'string' && /^https?:\/\//i.test(staff.avatarUrl)
        ? staff.avatarUrl.slice(0, 500)
        : '',
    totalDue: cleanTxs.length > 0 ? totalDue : Number(staff.totalDue) || 0,
    totalCollected: cleanTxs.length > 0 ? totalCollected : Number(staff.totalCollected) || 0,
    remainingDue:
      cleanTxs.length > 0
        ? totalDue - totalCollected
        : (Number(staff.totalDue) || 0) - (Number(staff.totalCollected) || 0),
    notes: String(staff.notes || '').trim(),
    createdAt: String(staff.createdAt || new Date().toISOString()),
    updatedAt: String(staff.updatedAt || new Date().toISOString()),
    baseSalary: Number(staff.baseSalary) || 0,
    isActive: staff.isActive !== false,
    recordedBy: String(staff.recordedBy || ''),
    transactions: cleanTxs
  };
}

// -----------------------------------------------------------------------------
// Cross-origin Apps Script transport (text/plain avoids CORS preflight)
// -----------------------------------------------------------------------------
async function postToStaffSheet(
  scriptUrl: string,
  secretToken: string | undefined,
  payload: Record<string, any>,
  timeoutMs = 25000
): Promise<{ ok: boolean; data?: any; error?: string }> {
  const url = String(scriptUrl || '').trim();
  if (!isValidStaffScriptUrl(url)) {
    return { ok: false, error: 'অবৈধ Google Apps Script URL' };
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify({
        ...payload,
        ...(secretToken && secretToken.trim() ? { token: secretToken.trim() } : {})
      }),
      signal: controller?.signal
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status} — Apps Script সাড়া দেয়নি` };
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        error: 'Apps Script থেকে সঠিক JSON আসেনি (Execute as: Me এবং Who has access: Anyone নিশ্চিত করুন)'
      };
    }
    if (!json || json.ok !== true) {
      return { ok: false, error: String(json?.error || 'Google Sheet আপডেট করা যায়নি') };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: 'সংযোগ সময় শেষ (Timeout)' };
    }
    return { ok: false, error: String(err?.message || 'নেটওয়ার্ক ত্রুটি') };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function testStaffSheetConnection(
  scriptUrl: string,
  secretToken?: string
): Promise<{ ok: boolean; totalPeople?: number; totalTabs?: number; totalTransactions?: number; error?: string }> {
  const res = await postToStaffSheet(scriptUrl, secretToken, { action: 'ping' }, 20000);
  if (!res.ok) return { ok: false, error: res.error };
  return {
    ok: true,
    totalPeople: Number(res.data?.totalPeople || 0),
    totalTabs: Number(res.data?.totalTabs || 0),
    totalTransactions: Number(res.data?.totalTransactions || 0)
  };
}

export async function syncStaffToSheet(
  staff: StaffAccount,
  cfg?: StaffSheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; tabName?: string; error?: string }> {
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isStaffSheetSyncActive(activeCfg)) return { ok: false, skipped: true };
  if (!staff || !staff.id) return { ok: false, skipped: true };

  const clean = sanitizeStaffForSheet(staff);
  const res = await postToStaffSheet(activeCfg.scriptUrl, activeCfg.secretToken, {
    action: 'upsert_staff',
    staff: clean
  });
  if (res.ok) {
    removePendingOpForStaff(clean.id, 'upsert_staff');
    saveLocalConfigOnly({
      ...activeCfg,
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      totalPeople: Number(res.data?.totalPeople ?? activeCfg.totalPeople ?? 0),
      totalTabs: Number(res.data?.totalTabs ?? activeCfg.totalTabs ?? 0),
      totalTransactions: Number(res.data?.totalTransactions ?? activeCfg.totalTransactions ?? 0)
    });
    return { ok: true, tabName: res.data?.tabName };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({
      id: `${clean.id}-${Date.now()}`,
      op: 'upsert_staff',
      staffId: clean.id,
      staffName: clean.name,
      staff: clean,
      ts: Date.now()
    });
  }
  return { ok: false, error: res.error };
}

export async function deleteStaffInSheet(
  staffId: string,
  staffName?: string,
  cfg?: StaffSheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isStaffSheetSyncActive(activeCfg)) return { ok: false, skipped: true };
  const cleanId = String(staffId || '').trim();
  if (!cleanId) return { ok: false, skipped: true };

  const res = await postToStaffSheet(activeCfg.scriptUrl, activeCfg.secretToken, {
    action: 'delete_staff',
    staffId: cleanId,
    staffName: String(staffName || ''),
    updatedAt: new Date().toISOString()
  });
  if (res.ok) {
    removePendingOpForStaff(cleanId);
    saveLocalConfigOnly({
      ...activeCfg,
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      totalPeople: Number(res.data?.totalPeople ?? activeCfg.totalPeople ?? 0),
      totalTabs: Number(res.data?.totalTabs ?? activeCfg.totalTabs ?? 0),
      totalTransactions: Number(res.data?.totalTransactions ?? activeCfg.totalTransactions ?? 0)
    });
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({
      id: `del-${cleanId}-${Date.now()}`,
      op: 'delete_staff',
      staffId: cleanId,
      staffName: String(staffName || ''),
      ts: Date.now()
    });
  }
  return { ok: false, error: res.error };
}

export async function deleteStaffTxInSheet(
  staffId: string,
  txId: string,
  updatedStaff?: StaffAccount,
  cfg?: StaffSheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isStaffSheetSyncActive(activeCfg)) return { ok: false, skipped: true };
  const cleanStaffId = String(staffId || '').trim();
  const cleanTxId = String(txId || '').trim();
  if (!cleanStaffId || !cleanTxId) return { ok: false, skipped: true };

  const res = await postToStaffSheet(activeCfg.scriptUrl, activeCfg.secretToken, {
    action: 'delete_staff_tx',
    staffId: cleanStaffId,
    txId: cleanTxId,
    staff: updatedStaff ? sanitizeStaffForSheet(updatedStaff) : undefined,
    updatedAt: new Date().toISOString()
  });
  if (res.ok) {
    removePendingOpForStaff(cleanStaffId, 'delete_staff_tx', cleanTxId);
    saveLocalConfigOnly({
      ...activeCfg,
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      totalPeople: Number(res.data?.totalPeople ?? activeCfg.totalPeople ?? 0),
      totalTabs: Number(res.data?.totalTabs ?? activeCfg.totalTabs ?? 0),
      totalTransactions: Number(res.data?.totalTransactions ?? activeCfg.totalTransactions ?? 0)
    });
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({
      id: `deltx-${cleanStaffId}-${cleanTxId}`,
      op: 'delete_staff_tx',
      staffId: cleanStaffId,
      txId: cleanTxId,
      staff: updatedStaff ? sanitizeStaffForSheet(updatedStaff) : undefined,
      ts: Date.now()
    });
  }
  return { ok: false, error: res.error };
}

export async function bulkSyncStaffToSheet(
  staffList: StaffAccount[],
  cfg?: StaffSheetSyncConfig | null
): Promise<{
  ok: boolean;
  totalPeople?: number;
  totalTabs?: number;
  totalTransactions?: number;
  error?: string;
}> {
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isStaffSheetSyncActive(activeCfg)) {
    return { ok: false, error: 'প্রথমে সঠিক Apps Script URL সেট করে সংযোগ চালু করুন' };
  }
  const cleanList = Array.from(
    new Map(
      (staffList || [])
        .filter((s) => s && s.id)
        .map((s) => [String(s.id), sanitizeStaffForSheet(s)])
    ).values()
  );

  const res = await postToStaffSheet(
    activeCfg.scriptUrl,
    activeCfg.secretToken,
    {
      action: 'bulk_sync_staff',
      staffList: cleanList
    },
    60000
  );
  if (!res.ok) return { ok: false, error: res.error };

  savePendingOps([]);
  const nowIso = new Date().toISOString();
  const totalPeople = Number(res.data?.totalPeople ?? cleanList.length);
  const totalTabs = Number(res.data?.totalTabs ?? cleanList.length);
  const totalTransactions = Number(
    res.data?.totalTransactions ??
      cleanList.reduce((sum, s) => sum + (s.transactions?.length || 0), 0)
  );
  const updatedCfg: StaffSheetSyncConfig = {
    ...activeCfg,
    lastSyncedAt: nowIso,
    lastStatus: 'ok',
    lastError: '',
    totalPeople,
    totalTabs,
    totalTransactions,
    updatedAt: nowIso
  };
  saveLocalConfigOnly(updatedCfg);
  void safeSetDoc(doc(staffDb, 'settings', STAFF_SHEET_CONFIG_DOC), updatedCfg).catch(() => {});

  return { ok: true, totalPeople, totalTabs, totalTransactions };
}

export async function fetchStaffFromSheet(
  cfg?: StaffSheetSyncConfig | null
): Promise<{ ok: boolean; staffList: StaffAccount[]; error?: string }> {
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isStaffSheetSyncActive(activeCfg)) {
    return { ok: false, staffList: [], error: 'কোম্পানি পাওনা গুগল শিট সিঙ্ক চালু নেই' };
  }
  const res = await postToStaffSheet(activeCfg.scriptUrl, activeCfg.secretToken, { action: 'list_staff' }, 35000);
  if (!res.ok) return { ok: false, staffList: [], error: res.error };

  const rawList = Array.isArray(res.data?.staffList) ? res.data.staffList : [];
  const parsed: StaffAccount[] = rawList
    .filter((s: any) => s && s.id)
    .map((s: any) => {
      const sid = String(s.id);
      const txs: StaffTransaction[] = Array.isArray(s.transactions)
        ? s.transactions
            .filter((t: any) => t && t.id && !t.isDeleted)
            .map((t: any) => sanitizeTxForSheet(t, sid))
        : [];
      const totalDue = txs.filter((t) => t.type === 'due').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
      const totalCollected = txs.filter((t) => t.type === 'collection').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
      return {
        id: sid,
        name: String(s.name || 'সদস্য'),
        phone: String(s.phone || ''),
        role: String(s.role || 'স্টাফ'),
        userCode: String(s.userCode || ''),
        address: String(s.address || ''),
        reference: String(s.reference || ''),
        avatarUrl: String(s.avatarUrl || ''),
        totalDue: txs.length > 0 ? totalDue : Number(s.totalDue) || 0,
        totalCollected: txs.length > 0 ? totalCollected : Number(s.totalCollected) || 0,
        remainingDue:
          txs.length > 0
            ? totalDue - totalCollected
            : (Number(s.totalDue) || 0) - (Number(s.totalCollected) || 0),
        notes: String(s.notes || ''),
        createdAt: String(s.createdAt || new Date().toISOString()),
        updatedAt: String(s.updatedAt || new Date().toISOString()),
        baseSalary: Number(s.baseSalary) || 0,
        isActive: s.isActive !== false,
        recordedBy: String(s.recordedBy || ''),
        transactions: txs
      };
    });

  saveLocalConfigOnly({
    ...activeCfg,
    lastSyncedAt: new Date().toISOString(),
    lastStatus: 'ok',
    lastError: '',
    totalPeople: parsed.length,
    totalTabs: Number(res.data?.totalTabs ?? parsed.length),
    totalTransactions: parsed.reduce((sum, s) => sum + (s.transactions?.length || 0), 0)
  });

  return { ok: true, staffList: parsed };
}

export async function flushPendingStaffSheetOps(
  cfg?: StaffSheetSyncConfig | null
): Promise<{ flushed: number; remaining: number }> {
  const ops = loadPendingOps();
  if (ops.length === 0) return { flushed: 0, remaining: 0 };
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isStaffSheetSyncActive(activeCfg)) return { flushed: 0, remaining: ops.length };

  let flushed = 0;
  for (const op of ops) {
    if (op.op === 'upsert_staff' && op.staff) {
      const r = await syncStaffToSheet(op.staff, activeCfg, { queueOnFailure: false });
      if (r.ok) { removePendingOpForStaff(op.staffId, 'upsert_staff'); flushed++; }
    } else if (op.op === 'delete_staff') {
      const r = await deleteStaffInSheet(op.staffId, op.staffName, activeCfg, { queueOnFailure: false });
      if (r.ok) { removePendingOpForStaff(op.staffId, 'delete_staff'); flushed++; }
    } else if (op.op === 'delete_staff_tx' && op.txId) {
      const r = await deleteStaffTxInSheet(op.staffId, op.txId, op.staff, activeCfg, { queueOnFailure: false });
      if (r.ok) { removePendingOpForStaff(op.staffId, 'delete_staff_tx', op.txId); flushed++; }
    }
  }
  return { flushed, remaining: loadPendingOps().length };
}

export function getPendingStaffSheetOpsCount(): number {
  return loadPendingOps().length;
}

/**
 * Generates ready-to-paste Google Apps Script code for Company Dues & Collection:
 *  - Creates a master 'সারসংক্ষেপ' summary tab
 *  - Creates ONE separate sheet tab PER PERSON named after that person
 *  - Automatically renames the person's tab if their name changes (matched by staffId)
 *  - Zero duplicates via txId & LockService concurrency protection
 */
export function generateStaffAppsScriptCode(secretToken?: string): string {
  const tokenLine = secretToken && secretToken.trim()
    ? `var SECRET_TOKEN = ${JSON.stringify(secretToken.trim())};`
    : `var SECRET_TOKEN = ''; // ঐচ্ছিক: নিরাপত্তা বাড়াতে চাইলে এখানে একটি সিক্রেট কোড লিখতে পারেন`;

  return `/**
 * প্রত্যাশা ক্যাবল নেটওয়ার্ক — কোম্পানি পাওনা ও কালেকশন Google Apps Script
 * প্রতিটি ব্যক্তির নামে আলাদা আলাদা শিট ট্যাব তৈরি হয় + ১টি 'সারসংক্ষেপ' ট্যাব।
 * ফায়ারবেসের মতোই একই ID ব্যবহার করা হয় বলে কোনো হিসাব কখনো ডাবল হয় না।
 */
var SUMMARY_SHEET = 'সারসংক্ষেপ';
${tokenLine}

var SUMMARY_HEADERS = [
  'staffId', 'নাম', 'পদবি', 'ফোন', 'ইউজার কোড', 'ঠিকানা', 'রেফারেন্স',
  'মোট পাওনা', 'মোট জমা', 'অবশিষ্ট পাওনা', 'লেনদেন সংখ্যা', 'ট্যাব নাম',
  'মাসিক বেতন', 'নোট', 'সক্রিয়', 'তৈরির তারিখ', 'আপডেট', 'isDeleted'
];

var PERSON_HEADERS = [
  'txId', 'তারিখ', 'সময়', 'ধরন', 'ইউজার', 'গ্রাহকের নাম', 'ঠিকানা',
  'টাকা (৳)', 'রেফারেন্স', 'নোট', 'এন্ট্রি করেছেন', 'staffId', 'created', 'updatedAt', 'isDeleted'
];

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sanitizeTabName_(rawName, fallbackId) {
  var name = String(rawName || 'সদস্য')
    .replace(/[:\\\\/?*\\[\\]]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
  if (!name) name = String(fallbackId || 'সদস্য').slice(0, 20);
  if (name === SUMMARY_SHEET) name = name + ' (ব্যক্তি)';
  return name.slice(0, 88);
}

function getUniqueTabName_(ss, desiredName, staffId, phone) {
  var base = sanitizeTabName_(desiredName, staffId);
  var candidate = base;
  var existing = ss.getSheetByName(candidate);
  if (!existing) return candidate;
  var existingMetaId = String(existing.getRange(1, 1).getValue() || '').trim();
  if (existingMetaId === 'ID:' + staffId || existingMetaId === staffId) return candidate;

  var phoneTail = String(phone || '').replace(/\\D/g, '').slice(-4);
  if (phoneTail) {
    candidate = (base + ' (' + phoneTail + ')').slice(0, 95);
    existing = ss.getSheetByName(candidate);
    if (!existing) return candidate;
    existingMetaId = String(existing.getRange(1, 1).getValue() || '').trim();
    if (existingMetaId === 'ID:' + staffId || existingMetaId === staffId) return candidate;
  }

  var n = 2;
  while (n < 50) {
    candidate = (base + ' ' + n).slice(0, 95);
    existing = ss.getSheetByName(candidate);
    if (!existing) return candidate;
    existingMetaId = String(existing.getRange(1, 1).getValue() || '').trim();
    if (existingMetaId === 'ID:' + staffId || existingMetaId === staffId) return candidate;
    n++;
  }
  return (base.slice(0, 80) + '_' + String(staffId).slice(-6));
}

function ensureSummarySheet_(ss) {
  var sheet = ss.getSheetByName(SUMMARY_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(SUMMARY_SHEET, 0);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(SUMMARY_HEADERS);
    sheet.getRange(1, 1, 1, SUMMARY_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#be123c')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.hideColumns(1); // staffId কলাম হাইড (মুছবেন না!)
  }
  return sheet;
}

function readSummaryRows_(summary) {
  var lastRow = summary.getLastRow();
  var map = {};
  if (lastRow <= 1) return map;
  var values = summary.getRange(2, 1, lastRow - 1, SUMMARY_HEADERS.length).getValues();
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var id = String(row[0] || '').trim();
    if (!id) continue;
    map[id] = {
      rowIndex: i + 2,
      id: id,
      name: String(row[1] || ''),
      role: String(row[2] || ''),
      phone: String(row[3] || ''),
      userCode: String(row[4] || ''),
      address: String(row[5] || ''),
      reference: String(row[6] || ''),
      totalDue: Number(row[7]) || 0,
      totalCollected: Number(row[8]) || 0,
      remainingDue: Number(row[9]) || 0,
      txCount: Number(row[10]) || 0,
      tabName: String(row[11] || ''),
      baseSalary: Number(row[12]) || 0,
      notes: String(row[13] || ''),
      isActive: row[14] !== false && String(row[14]).toLowerCase() !== 'false',
      createdAt: String(row[15] || ''),
      updatedAt: String(row[16] || ''),
      isDeleted: row[17] === true || String(row[17]).toLowerCase() === 'true'
    };
  }
  return map;
}

function findPersonSheetById_(ss, staffId, knownTabName) {
  if (knownTabName) {
    var byKnown = ss.getSheetByName(knownTabName);
    if (byKnown) {
      var m = String(byKnown.getRange(1, 1).getValue() || '').trim();
      if (!m || m === 'ID:' + staffId || m === staffId) return byKnown;
    }
  }
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var sh = sheets[i];
    if (sh.getName() === SUMMARY_SHEET) continue;
    var meta = String(sh.getRange(1, 1).getValue() || '').trim();
    if (meta === 'ID:' + staffId || meta === staffId) return sh;
  }
  return null;
}

function writePersonSheet_(ss, staff, knownTabName) {
  var staffId = String(staff.id || '').trim();
  if (!staffId) return '';
  var sheet = findPersonSheetById_(ss, staffId, knownTabName);
  var desiredTab = getUniqueTabName_(ss, staff.name, staffId, staff.phone);

  if (!sheet) {
    sheet = ss.insertSheet(desiredTab);
  } else if (sheet.getName() !== desiredTab) {
    try { sheet.setName(desiredTab); } catch (e) {}
  }

  var actualTabName = sheet.getName();
  var txs = Array.isArray(staff.transactions) ? staff.transactions : [];
  // Deduplicate by txId
  var txMap = {};
  var deduped = [];
  for (var i = 0; i < txs.length; i++) {
    var t = txs[i];
    if (!t || !t.id || t.isDeleted === true) continue;
    var tid = String(t.id);
    if (txMap[tid]) continue;
    txMap[tid] = true;
    deduped.push(t);
  }
  deduped.sort(function (a, b) {
    return (Number(a.created) || 0) - (Number(b.created) || 0);
  });

  var totalDue = 0;
  var totalCollected = 0;
  for (var j = 0; j < deduped.length; j++) {
    if (deduped[j].type === 'collection') totalCollected += Number(deduped[j].amount) || 0;
    else totalDue += Number(deduped[j].amount) || 0;
  }
  var remaining = totalDue - totalCollected;
  if (deduped.length === 0) {
    totalDue = Number(staff.totalDue) || 0;
    totalCollected = Number(staff.totalCollected) || 0;
    remaining = totalDue - totalCollected;
  }

  var updatedAt = String(staff.updatedAt || new Date().toISOString());
  var rows = [];
  // Row 1: Hidden ID anchor + Person profile banner
  rows.push([
    'ID:' + staffId,
    'নাম: ' + String(staff.name || ''),
    'পদবি: ' + String(staff.role || ''),
    'ফোন: ' + String(staff.phone || '-'),
    'ইউজার: ' + String(staff.userCode || '-'),
    'ঠিকানা: ' + String(staff.address || '-'),
    'মোট পাওনা: ' + totalDue,
    'মোট জমা: ' + totalCollected,
    'অবশিষ্ট: ' + remaining,
    'আপডেট: ' + updatedAt.slice(0, 10),
    '', '', '', '', ''
  ]);
  // Row 2: Column Headers
  rows.push(PERSON_HEADERS);

  // Rows 3+: Transactions
  for (var k = 0; k < deduped.length; k++) {
    var tx = deduped[k];
    rows.push([
      String(tx.id),
      String(tx.date || ''),
      String(tx.time || ''),
      tx.type === 'collection' ? 'জমা' : 'পাওনা',
      String(tx.userName || ''),
      String(tx.customerName || tx.note || ''),
      String(tx.customerAddress || ''),
      Number(tx.amount) || 0,
      String(tx.reference || ''),
      String(tx.note || ''),
      String(tx.recordedBy || ''),
      staffId,
      Number(tx.created) || 0,
      updatedAt,
      false
    ]);
  }

  // Final total summary row
  rows.push([
    'TOTAL', '', '', 'মোট হিসাব', '', 'মোট পাওনা: ৳' + totalDue, 'মোট জমা: ৳' + totalCollected,
    remaining, remaining > 0 ? 'বকেয়া রয়েছে' : 'পরিশোধিত', '', '', staffId, '', updatedAt, false
  ]);

  sheet.clear();
  sheet.getRange(1, 1, rows.length, PERSON_HEADERS.length).setValues(rows);

  // Formatting
  sheet.getRange(1, 1, 1, PERSON_HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#fff1f2')
    .setFontColor('#9f1239');
  sheet.getRange(2, 1, 1, PERSON_HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#0f766e')
    .setFontColor('#ffffff');
  sheet.getRange(rows.length, 1, 1, PERSON_HEADERS.length)
    .setFontWeight('bold')
    .setBackground('#f1f5f9')
    .setFontColor('#0f172a');
  sheet.setFrozenRows(2);
  sheet.hideColumns(1);  // txId hidden
  sheet.hideColumns(12); // staffId hidden

  return {
    tabName: actualTabName,
    totalDue: totalDue,
    totalCollected: totalCollected,
    remainingDue: remaining,
    txCount: deduped.length
  };
}

function upsertSummaryRow_(summary, summaryMap, staff, meta, isDeleted) {
  var id = String(staff.id || '').trim();
  var nowIso = String(staff.updatedAt || new Date().toISOString());
  var rowVals = [
    id,
    String(staff.name || ''),
    String(staff.role || ''),
    String(staff.phone || ''),
    String(staff.userCode || ''),
    String(staff.address || ''),
    String(staff.reference || ''),
    Number(meta.totalDue) || 0,
    Number(meta.totalCollected) || 0,
    Number(meta.remainingDue) || 0,
    Number(meta.txCount) || 0,
    String(meta.tabName || ''),
    Number(staff.baseSalary) || 0,
    String(staff.notes || ''),
    staff.isActive !== false,
    String(staff.createdAt || nowIso),
    nowIso,
    Boolean(isDeleted)
  ];
  var existing = summaryMap[id];
  if (existing) {
    summary.getRange(existing.rowIndex, 1, 1, SUMMARY_HEADERS.length).setValues([rowVals]);
  } else {
    summary.appendRow(rowVals);
    summaryMap[id] = { rowIndex: summary.getLastRow(), id: id, tabName: meta.tabName };
  }
}

function readStats_(ss) {
  var summary = ensureSummarySheet_(ss);
  var map = readSummaryRows_(summary);
  var totalPeople = 0;
  var totalTx = 0;
  for (var id in map) {
    if (!map[id].isDeleted) {
      totalPeople++;
      totalTx += Number(map[id].txCount) || 0;
    }
  }
  return {
    totalPeople: totalPeople,
    totalTabs: Math.max(0, ss.getSheets().length - 1),
    totalTransactions: totalTx
  };
}

function readAllFromSheets_(ss) {
  var summary = ensureSummarySheet_(ss);
  var map = readSummaryRows_(summary);
  var list = [];
  for (var id in map) {
    var rec = map[id];
    if (rec.isDeleted) continue;
    var txs = [];
    var personSheet = findPersonSheetById_(ss, id, rec.tabName);
    if (personSheet && personSheet.getLastRow() >= 3) {
      var vals = personSheet.getRange(3, 1, personSheet.getLastRow() - 2, PERSON_HEADERS.length).getValues();
      for (var i = 0; i < vals.length; i++) {
        var r = vals[i];
        var txId = String(r[0] || '').trim();
        if (!txId || txId === 'TOTAL') continue;
        var isDel = r[14] === true || String(r[14]).toLowerCase() === 'true';
        if (isDel) continue;
        var typeText = String(r[3] || '');
        txs.push({
          id: txId,
          staffId: id,
          date: String(r[1] || ''),
          time: String(r[2] || ''),
          type: (typeText === 'জমা' || typeText.toLowerCase() === 'collection') ? 'collection' : 'due',
          userName: String(r[4] || ''),
          customerName: String(r[5] || ''),
          customerAddress: String(r[6] || ''),
          amount: Number(r[7]) || 0,
          reference: String(r[8] || ''),
          note: String(r[9] || ''),
          recordedBy: String(r[10] || ''),
          created: Number(r[12]) || 0
        });
      }
    }
    list.push({
      id: id,
      name: rec.name,
      role: rec.role,
      phone: rec.phone,
      userCode: rec.userCode,
      address: rec.address,
      reference: rec.reference,
      totalDue: rec.totalDue,
      totalCollected: rec.totalCollected,
      remainingDue: rec.remainingDue,
      baseSalary: rec.baseSalary,
      notes: rec.notes,
      isActive: rec.isActive,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      transactions: txs
    });
  }
  return list;
}

function doGet(e) {
  return jsonOut_({ ok: true, status: 'ready', service: 'Protyasha Company Dues & Collection Sync' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);

    if (SECRET_TOKEN && String(body.token || '') !== SECRET_TOKEN) {
      return jsonOut_({ ok: false, error: 'সিক্রেট টোকেন মেলেনি' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var summary = ensureSummarySheet_(ss);
    var action = String(body.action || '');

    if (action === 'ping') {
      var st = readStats_(ss);
      return jsonOut_({ ok: true, totalPeople: st.totalPeople, totalTabs: st.totalTabs, totalTransactions: st.totalTransactions });
    }

    if (action === 'list_staff') {
      var staffList = readAllFromSheets_(ss);
      var stList = readStats_(ss);
      return jsonOut_({ ok: true, staffList: staffList, totalTabs: stList.totalTabs });
    }

    if (action === 'upsert_staff') {
      var staff = body.staff;
      if (!staff || !staff.id) return jsonOut_({ ok: false, error: 'অবৈধ স্টাফ ডেটা' });
      var map = readSummaryRows_(summary);
      var knownTab = map[String(staff.id)] ? map[String(staff.id)].tabName : '';
      var meta = writePersonSheet_(ss, staff, knownTab);
      upsertSummaryRow_(summary, map, staff, meta, false);
      var stUp = readStats_(ss);
      return jsonOut_({
        ok: true,
        tabName: meta.tabName,
        totalPeople: stUp.totalPeople,
        totalTabs: stUp.totalTabs,
        totalTransactions: stUp.totalTransactions
      });
    }

    if (action === 'delete_staff') {
      var staffId = String(body.staffId || '').trim();
      if (!staffId) return jsonOut_({ ok: false, error: 'staffId পাওয়া যায়নি' });
      var delMap = readSummaryRows_(summary);
      var existing = delMap[staffId];
      var personSh = findPersonSheetById_(ss, staffId, existing ? existing.tabName : '');
      if (personSh) {
        if (ss.getSheets().length > 1) {
          ss.deleteSheet(personSh);
        } else {
          personSh.clear();
        }
      }
      if (existing) {
        upsertSummaryRow_(summary, delMap, {
          id: staffId,
          name: existing.name || body.staffName || '',
          role: existing.role,
          phone: existing.phone,
          userCode: existing.userCode,
          address: existing.address,
          reference: existing.reference,
          baseSalary: existing.baseSalary,
          notes: existing.notes,
          isActive: false,
          createdAt: existing.createdAt,
          updatedAt: body.updatedAt || new Date().toISOString()
        }, { totalDue: 0, totalCollected: 0, remainingDue: 0, txCount: 0, tabName: '' }, true);
      }
      var stDel = readStats_(ss);
      return jsonOut_({ ok: true, totalPeople: stDel.totalPeople, totalTabs: stDel.totalTabs, totalTransactions: stDel.totalTransactions });
    }

    if (action === 'delete_staff_tx') {
      var sId = String(body.staffId || '').trim();
      var txId = String(body.txId || '').trim();
      if (!sId || !txId) return jsonOut_({ ok: false, error: 'staffId বা txId পাওয়া যায়নি' });
      var txMap = readSummaryRows_(summary);
      var exStaff = txMap[sId];
      if (body.staff && body.staff.id) {
        var metaTx = writePersonSheet_(ss, body.staff, exStaff ? exStaff.tabName : '');
        upsertSummaryRow_(summary, txMap, body.staff, metaTx, false);
      } else {
        var shTx = findPersonSheetById_(ss, sId, exStaff ? exStaff.tabName : '');
        if (shTx && shTx.getLastRow() >= 3) {
          var rowsData = shTx.getRange(3, 1, shTx.getLastRow() - 2, PERSON_HEADERS.length).getValues();
          for (var rIdx = rowsData.length - 1; rIdx >= 0; rIdx--) {
            if (String(rowsData[rIdx][0] || '').trim() === txId) {
              shTx.deleteRow(rIdx + 3);
            }
          }
        }
      }
      var stTx = readStats_(ss);
      return jsonOut_({ ok: true, totalPeople: stTx.totalPeople, totalTabs: stTx.totalTabs, totalTransactions: stTx.totalTransactions });
    }

    if (action === 'bulk_sync_staff') {
      var incoming = Array.isArray(body.staffList) ? body.staffList : [];
      var bMap = readSummaryRows_(summary);
      for (var bi = 0; bi < incoming.length; bi++) {
        var item = incoming[bi];
        if (!item || !item.id) continue;
        var prevTab = bMap[String(item.id)] ? bMap[String(item.id)].tabName : '';
        var bMeta = writePersonSheet_(ss, item, prevTab);
        upsertSummaryRow_(summary, bMap, item, bMeta, false);
      }
      // Keep summary sheet cleanly in first position
      try {
        ss.setActiveSheet(summary);
        ss.moveActiveSheet(1);
      } catch (e) {}
      var stBulk = readStats_(ss);
      return jsonOut_({
        ok: true,
        totalPeople: stBulk.totalPeople,
        totalTabs: stBulk.totalTabs,
        totalTransactions: stBulk.totalTransactions
      });
    }

    return jsonOut_({ ok: false, error: 'অজানা action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
`;
}
