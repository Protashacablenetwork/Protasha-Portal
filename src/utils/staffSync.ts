import { AppUser, AttendanceStatus, LeaveType, QuickHisabOwner, StaffAccount, StaffAttendanceRecord, StaffSupportSession, StaffTransaction, UserSession } from '../types';
import { loadFirebase, loadFirestore, reportCloudError, CloudOperationType } from './cloudBridge';
import { safeStorage } from './safeStorage';
import { toEnglishNumber } from './formatters';
import { normalizePhoneNumber } from './permissions';
import { saveStoredUser, getStoredUsers } from './userStorage';
import { savePersistentImage } from './imageStorage';
import {
  NonStaffUserRef,
  doesOwnerMatchAccount,
  isActualStaffAccount,
  isDualOwnerStaffAccount,
  isOwnerRoleAccount,
  isSubAdminOrAdminAccountMatch,
  isSubAdminOrAdminRoleText,
  normalizePersonName,
  setNonStaffUserRefs
} from './ownerDueSync';
import { deleteStaffInSheet, syncStaffToSheet } from './staffSheetSync';
import { upsertAttendanceToSheet } from './attendanceSheetSync';

const toSafeNumber = (val: unknown, fallback = 0): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

export function sanitizeStaffId(rawId?: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `staff-${Date.now()}`;
}

/**
 * Guarantees every staff document written from any part of the app conforms strictly
 * to the Firestore `isValidStaff` security rule schema and avoids silent write failures.
 */
export function sanitizeStaffForFirestore(
  input: Partial<StaffAccount> & { designation?: string; updatedAt?: string }
): StaffAccount & { updatedAt: string; designation?: string } {
  const nowIso = new Date().toISOString();
  const id = sanitizeStaffId(input.id);
  const name = String(input.name || 'স্টাফ').trim().slice(0, 150) || 'স্টাফ';
  const phone = String(input.phone || '').trim().slice(0, 32);
  const role = String(input.role || input.designation || 'লাইন টেকনিশিয়ান').trim().slice(0, 150);
  const totalDue = toSafeNumber(input.totalDue, 0);
  const totalCollected = toSafeNumber(input.totalCollected, 0);
  const remainingDue =
    input.remainingDue !== undefined ? toSafeNumber(input.remainingDue, 0) : totalDue - totalCollected;
  const transactions = Array.isArray(input.transactions) ? input.transactions.slice(0, 500) : [];

  const sanitized: StaffAccount & { updatedAt: string; designation?: string } = {
    id,
    name,
    phone,
    role,
    userCode: String(input.userCode || '').trim().slice(0, 64),
    address: String(input.address || '').trim().slice(0, 300),
    reference: String(input.reference || '').trim().slice(0, 200),
    avatarUrl:
      typeof input.avatarUrl === 'string' && input.avatarUrl.length <= 900000
        ? input.avatarUrl
        : '',
    totalDue,
    totalCollected,
    remainingDue,
    notes: String(input.notes || '').trim().slice(0, 2000),
    createdAt: String(input.createdAt || nowIso).slice(0, 64),
    updatedAt: String(input.updatedAt || nowIso).slice(0, 64),
    baseSalary: toSafeNumber(input.baseSalary, 0),
    isActive: input.isActive !== false,
    recordedBy: input.recordedBy ? String(input.recordedBy).slice(0, 128) : '',
    transactions
  };

  if (input.designation && typeof input.designation === 'string') {
    sanitized.designation = input.designation.trim().slice(0, 150);
  }

  return sanitized;
}

const DELETED_STAFF_IDS_KEY = 'protyasha_deleted_staff_ids';
let cachedDeletedStaffIds: Set<string> | null = null;
const recentlyRestoredStaffAt = new Map<string, number>();
const recentlyDeletedStaffAt = new Map<string, number>();

export function isStaffRecentlyRestored(id: string, windowMs = 60_000): boolean {
  const ts = recentlyRestoredStaffAt.get(String(id || '').trim());
  if (!ts) return false;
  if (Date.now() - ts <= windowMs) return true;
  recentlyRestoredStaffAt.delete(String(id || '').trim());
  return false;
}

export function getDeletedStaffIds(): Set<string> {
  if (cachedDeletedStaffIds !== null) return cachedDeletedStaffIds;
  const set = new Set<string>();
  try {
    const raw = safeStorage.getItem(DELETED_STAFF_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((id) => {
          const clean = String(id || '').trim();
          if (clean) set.add(clean);
        });
      }
    }
  } catch {}
  cachedDeletedStaffIds = set;
  return set;
}

function saveDeletedStaffIdsSet(set: Set<string>): string[] {
  const arr = Array.from(set).slice(-100);
  const nextSet = new Set(arr);
  cachedDeletedStaffIds = nextSet;
  try {
    safeStorage.setItem(DELETED_STAFF_IDS_KEY, JSON.stringify(arr));
  } catch {}
  return arr;
}

export function recordDeletedStaffIds(ids: string[]): string[] {
  const set = new Set(getDeletedStaffIds());
  const now = Date.now();
  (ids || []).forEach((id) => {
    const clean = String(id || '').trim();
    if (clean) {
      set.add(clean);
      recentlyRestoredStaffAt.delete(clean);
      recentlyDeletedStaffAt.set(clean, now);
    }
  });
  return saveDeletedStaffIdsSet(set);
}

export function unmarkDeletedStaffId(id: string): string[] {
  const clean = String(id || '').trim();
  if (clean) {
    recentlyDeletedStaffAt.delete(clean);
    recentlyRestoredStaffAt.set(clean, Date.now());
  }
  const set = new Set(getDeletedStaffIds());
  if (clean && set.has(clean)) {
    set.delete(clean);
    return saveDeletedStaffIdsSet(set);
  }
  return Array.from(set);
}

export function syncRemoteDeletedStaffIds(remoteIds: unknown): Set<string> {
  if (!Array.isArray(remoteIds)) {
    return getDeletedStaffIds();
  }
  const now = Date.now();
  const nextSet = new Set<string>();
  remoteIds.forEach((id) => {
    const clean = String(id || '').trim();
    if (clean && !isStaffRecentlyRestored(clean)) {
      nextSet.add(clean);
    }
  });
  // Preserve very recent local deletions until remote meta catches up
  recentlyDeletedStaffAt.forEach((ts, id) => {
    if (now - ts <= 15_000 && !isStaffRecentlyRestored(id)) {
      nextSet.add(id);
    } else if (now - ts > 15_000) {
      recentlyDeletedStaffAt.delete(id);
    }
  });
  saveDeletedStaffIdsSet(nextSet);
  return nextSet;
}

export const mergeRemoteDeletedStaffIds = syncRemoteDeletedStaffIds;

export function readCachedStaffAccounts(): StaffAccount[] {
  try {
    const raw = safeStorage.getItem('protyasha_staff');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const deleted = getDeletedStaffIds();
        return parsed.filter((s) => s && s.id && !deleted.has(String(s.id)));
      }
    }
  } catch {}
  return [];
}

export function broadcastStaffAccounts(list: StaffAccount[]) {
  const deleted = getDeletedStaffIds();
  const safeList = Array.isArray(list)
    ? list.filter((s) => s && s.id && !deleted.has(String(s.id)))
    : [];
  try {
    safeStorage.setItem('protyasha_staff', JSON.stringify(safeList));
  } catch {}
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('staff-data-changed', { detail: safeList }));
    }
  } catch {}
}

/**
 * Deduplicates and merges a single staff account into the unified directory,
 * writes it to Firestore `staff/{id}`, and broadcasts immediately across the whole app.
 */
export async function upsertSingleStaffToCloud(
  staffInput: Partial<StaffAccount> & { designation?: string; updatedAt?: string },
  currentList?: StaffAccount[]
): Promise<{ staff: StaffAccount; updatedList: StaffAccount[] }> {
  const sanitized = sanitizeStaffForFirestore(staffInput);
  const nowIso = new Date().toISOString();
  const nextDeletedIds = unmarkDeletedStaffId(sanitized.id);

  const [{ db, staffDb, safeSetDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);

  await safeSetDoc(doc(staffDb, 'staff', sanitized.id), sanitized, undefined, { critical: true }).catch((err) => {
    void reportCloudError(err, CloudOperationType.WRITE, `staff/${sanitized.id}`);
  });
  await safeSetDoc(
    doc(db, 'settings', 'staff_meta'),
    {
      initialized: true,
      updatedAt: nowIso,
      deletedIds: nextDeletedIds
    },
    { merge: true },
    { critical: true }
  ).catch(() => {});

  const baseList = Array.isArray(currentList) ? currentList : readCachedStaffAccounts();
  const existsIdx = baseList.findIndex((s) => String(s.id) === String(sanitized.id));
  const updatedList =
    existsIdx !== -1
      ? baseList.map((s, idx) => (idx === existsIdx ? sanitized : s))
      : [sanitized, ...baseList];

  broadcastStaffAccounts(updatedList);
  void syncStaffToSheet(sanitized).catch(() => {});
  return { staff: sanitized, updatedList };
}

export async function deleteSingleStaffFromCloud(
  staffId: string,
  currentList?: StaffAccount[]
): Promise<StaffAccount[]> {
  const cleanId = String(staffId);
  const nowIso = new Date().toISOString();
  const nextDeletedIds = recordDeletedStaffIds([cleanId]);

  const [{ db, staffDb, safeDeleteDoc, safeSetDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);

  await safeDeleteDoc(doc(staffDb, 'staff', cleanId), { critical: true }).catch((err) => {
    void reportCloudError(err, CloudOperationType.DELETE, `staff/${cleanId}`);
  });
  await safeSetDoc(
    doc(db, 'settings', 'staff_meta'),
    {
      initialized: true,
      updatedAt: nowIso,
      deletedIds: nextDeletedIds
    },
    { merge: true },
    { critical: true }
  ).catch(() => {});

  const baseList = Array.isArray(currentList) ? currentList : readCachedStaffAccounts();
  const updatedList = baseList.filter((s) => String(s.id) !== cleanId);
  broadcastStaffAccounts(updatedList);
  void deleteStaffInSheet(cleanId).catch(() => {});
  return updatedList;
}

const STAFF_LINKS_STORAGE_KEY = 'protyasha_staff_links';

export function readCachedStaffLinks(): Record<string, string> {
  try {
    const raw = safeStorage.getItem(STAFF_LINKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const cleaned: Record<string, string> = {};
        Object.entries(parsed).forEach(([k, v]) => {
          const cleanK = String(k || '').trim();
          const cleanV = String(v || '').trim();
          if (cleanK && cleanV) cleaned[cleanK] = cleanV;
        });
        return cleaned;
      }
    }
  } catch {}
  return {};
}

export function broadcastStaffLinks(links: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  Object.entries(links || {}).forEach(([k, v]) => {
    const cleanK = String(k || '').trim();
    const cleanV = String(v || '').trim();
    if (cleanK && cleanV) cleaned[cleanK] = cleanV;
  });
  try {
    safeStorage.setItem(STAFF_LINKS_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {}
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('staff-links-updated', { detail: cleaned }));
    }
  } catch {}
  return cleaned;
}

export async function loadStaffLinksFromCloud(): Promise<Record<string, string>> {
  try {
    const [{ db }, { doc, getDoc }] = await Promise.all([loadFirebase(), loadFirestore()]);
    const snap = await getDoc(doc(db, 'settings', 'staff_attendance_links'));
    if (snap.exists()) {
      const data = snap.data() as { links?: Record<string, string> };
      if (data?.links && typeof data.links === 'object') {
        return broadcastStaffLinks(data.links);
      }
    }
  } catch {}
  return readCachedStaffLinks();
}

export async function saveStaffLinksToCloud(links: Record<string, string>): Promise<Record<string, string>> {
  const cleaned = broadcastStaffLinks(links);
  try {
    const [{ db, safeSetDoc }, { doc }] = await Promise.all([loadFirebase(), loadFirestore()]);
    await safeSetDoc(doc(db, 'settings', 'staff_attendance_links'), {
      links: cleaned,
      updatedAt: new Date().toISOString()
    }).catch((err) => {
      void reportCloudError(err, CloudOperationType.WRITE, 'settings/staff_attendance_links');
    });
  } catch {}
  return cleaned;
}

export async function setSingleStaffLinkInCloud(
  userId: string,
  staffId: string | null
): Promise<Record<string, string>> {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) return readCachedStaffLinks();
  let current = readCachedStaffLinks();
  try {
    const [{ db }, { doc, getDoc }] = await Promise.all([loadFirebase(), loadFirestore()]);
    const snap = await getDoc(doc(db, 'settings', 'staff_attendance_links'));
    if (snap.exists()) {
      const data = snap.data() as { links?: Record<string, string> };
      if (data?.links && typeof data.links === 'object') {
        current = { ...data.links, ...current };
      }
    }
  } catch {}

  const next = { ...current };
  if (staffId && String(staffId).trim()) {
    next[cleanUid] = String(staffId).trim();
  } else {
    delete next[cleanUid];
  }
  return saveStaffLinksToCloud(next);
}

const getStaffRichnessScore = (acc: StaffAccount, linkedStaffIds?: Set<string>): number => {
  let score = 0;
  if (linkedStaffIds?.has(String(acc.id))) score += 1000;
  score += Math.min(500, Array.isArray(acc.transactions) ? acc.transactions.length * 20 : 0);
  if ((Number(acc.totalDue) || 0) > 0 || (Number(acc.totalCollected) || 0) > 0) score += 100;
  if ((Number(acc.baseSalary) || 0) > 0) score += 50;
  if (acc.avatarUrl && acc.avatarUrl.length > 10) score += 30;
  if (normalizePhoneNumber(acc.phone).length >= 6) score += 20;
  if (acc.userCode) score += 10;
  if (String(acc.id).startsWith('staff-')) score += 5;
  return score;
};

/**
 * Resolves a matching StaffAccount for any login user (checks explicit link map first,
 * then ID, normalized phone, userCode, and normalized name).
 */
export function resolveStaffForLoginUser(
  userLike: { id?: string; phone?: string; name?: string } | null | undefined,
  staffAccounts: StaffAccount[],
  linksOverride?: Record<string, string>
): StaffAccount | null {
  if (!userLike) return null;
  const safeList = (staffAccounts || []).filter((s) => s && s.id);
  if (safeList.length === 0) return null;

  const links = linksOverride || readCachedStaffLinks();
  const uId = String(userLike.id || '').trim();
  const linkedStaffId = uId ? links[uId] : undefined;

  if (linkedStaffId) {
    const explicit = safeList.find((s) => String(s.id) === String(linkedStaffId));
    if (explicit) return explicit;
  }

  const byId = uId ? safeList.find((s) => String(s.id) === uId) : undefined;
  if (byId) return byId;

  const uPhoneNorm = normalizePhoneNumber(userLike.phone);
  if (uPhoneNorm.length >= 6) {
    const byPhone = safeList.find((s) => normalizePhoneNumber(s.phone) === uPhoneNorm);
    if (byPhone) return byPhone;
  }

  const uRawPhone = String(userLike.phone || '').trim().toLowerCase();
  if (uRawPhone) {
    const byCode = safeList.find(
      (s) =>
        String(s.userCode || '').trim().toLowerCase() === uRawPhone ||
        String(s.phone || '').trim().toLowerCase() === uRawPhone
    );
    if (byCode) return byCode;
  }

  const uNameNorm = normalizePersonName(userLike.name, true);
  if (uNameNorm.length >= 2) {
    const byName = safeList.find((s) => {
      const sNameNorm = normalizePersonName(s.name, true);
      if (sNameNorm !== uNameNorm) return false;
      const sPhoneNorm = normalizePhoneNumber(s.phone);
      return !uPhoneNorm || !sPhoneNorm || sPhoneNorm === uPhoneNorm;
    });
    if (byName) return byName;
  }

  return null;
}

/**
 * Resolves the linked login AppUser for a given StaffAccount.
 */
export function resolveLoginUserForStaff(
  staff: Pick<StaffAccount, 'id' | 'name' | 'phone' | 'userCode'> | null | undefined,
  loginUsers: AppUser[],
  linksOverride?: Record<string, string>
): AppUser | null {
  if (!staff || !Array.isArray(loginUsers) || loginUsers.length === 0) return null;
  const links = linksOverride || readCachedStaffLinks();
  const sId = String(staff.id || '').trim();

  // 1. Explicit reverse link (prefer active staff role)
  const linkedUserIds = Object.entries(links)
    .filter(([, mappedStaffId]) => String(mappedStaffId) === sId)
    .map(([uid]) => uid);
  if (linkedUserIds.length > 0) {
    const linkedMatches = loginUsers.filter((u) => linkedUserIds.includes(String(u.id)));
    const preferred =
      linkedMatches.find((u) => u.role === 'staff') ||
      linkedMatches[0];
    if (preferred) return preferred;
  }

  // 2. Direct ID match
  const byId = loginUsers.find((u) => String(u.id) === sId);
  if (byId) return byId;

  // 3. Phone match (prioritize 'staff' role)
  const sPhoneNorm = normalizePhoneNumber(staff.phone);
  if (sPhoneNorm.length >= 6) {
    const phoneMatches = loginUsers.filter((u) => normalizePhoneNumber(u.phone) === sPhoneNorm);
    if (phoneMatches.length > 0) {
      return phoneMatches.find((u) => u.role === 'staff') || phoneMatches[0];
    }
  }

  // 4. Name match when phones don't conflict
  const sNameNorm = normalizePersonName(staff.name, true);
  if (sNameNorm.length >= 2) {
    const nameMatches = loginUsers.filter((u) => {
      if (normalizePersonName(u.name, true) !== sNameNorm) return false;
      const uPhoneNorm = normalizePhoneNumber(u.phone);
      return !sPhoneNorm || !uPhoneNorm || sPhoneNorm === uPhoneNorm;
    });
    if (nameMatches.length > 0) {
      return nameMatches.find((u) => u.role === 'staff') || nameMatches[0];
    }
  }

  return null;
}

/**
 * Collapses duplicate StaffAccount cards at render/selector time without losing avatars,
 * phone numbers, or salary metadata.
 */
export function deduplicateStaffAccounts(
  staffList: StaffAccount[],
  linksOverride?: Record<string, string>
): StaffAccount[] {
  const safe = (staffList || []).filter((s) => s && s.id);
  if (safe.length <= 1) return safe;

  const links = linksOverride || readCachedStaffLinks();
  const linkedStaffIds = new Set(Object.values(links));
  const reverseUserByStaffId = new Map<string, string>();
  Object.entries(links).forEach(([uid, sid]) => {
    if (!reverseUserByStaffId.has(sid)) reverseUserByStaffId.set(sid, uid);
  });

  // Sort richest first so survivors keep the canonical transactions & linked IDs
  const sorted = [...safe].sort(
    (a, b) => getStaffRichnessScore(b, linkedStaffIds) - getStaffRichnessScore(a, linkedStaffIds)
  );

  const result: StaffAccount[] = [];
  for (const item of sorted) {
    const itemPhone = normalizePhoneNumber(item.phone);
    const itemName = normalizePersonName(item.name, true);
    const itemLinkedUser = reverseUserByStaffId.get(String(item.id));

    const matchIdx = result.findIndex((existing) => {
      if (String(existing.id) === String(item.id)) return true;
      const exLinkedUser = reverseUserByStaffId.get(String(existing.id));
      if (itemLinkedUser && exLinkedUser && itemLinkedUser === exLinkedUser) return true;
      const exPhone = normalizePhoneNumber(existing.phone);
      if (itemPhone.length >= 6 && exPhone.length >= 6 && itemPhone === exPhone) return true;
      if (itemName.length >= 2 && normalizePersonName(existing.name, true) === itemName) {
        if (!itemPhone || !exPhone || itemPhone === exPhone) return true;
      }
      return false;
    });

    if (matchIdx === -1) {
      result.push({ ...item });
    } else {
      const survivor = result[matchIdx];
      result[matchIdx] = {
        ...survivor,
        avatarUrl: survivor.avatarUrl || item.avatarUrl || '',
        phone: survivor.phone || item.phone || '',
        userCode: survivor.userCode || item.userCode || '',
        baseSalary: (Number(survivor.baseSalary) || 0) > 0 ? survivor.baseSalary : item.baseSalary
      };
    }
  }

  return result;
}

/**
 * Enriches staff accounts with latest synced name, phone, and avatar from linked `users` accounts.
 */
export function enrichStaffAccountsWithLoginUsers(
  staffList: StaffAccount[],
  loginUsers: AppUser[],
  linksOverride?: Record<string, string>
): StaffAccount[] {
  const links = linksOverride || readCachedStaffLinks();
  return (staffList || []).map((acc) => {
    const linkedUser = resolveLoginUserForStaff(acc, loginUsers, links);
    if (!linkedUser) return acc;

    const userUpdatedMs = linkedUser.updatedAt ? new Date(linkedUser.updatedAt).getTime() : 0;
    const staffUpdatedMs = acc.updatedAt ? new Date(acc.updatedAt).getTime() : 0;
    const userIsNewer = userUpdatedMs > staffUpdatedMs;

    const resolvedAvatar = userIsNewer
      ? (linkedUser.avatarUrl ?? acc.avatarUrl ?? '')
      : (acc.avatarUrl || linkedUser.avatarUrl || '');
    const resolvedName = userIsNewer && linkedUser.name ? linkedUser.name : acc.name || linkedUser.name;
    const resolvedPhone = userIsNewer && linkedUser.phone ? linkedUser.phone : acc.phone || linkedUser.phone || '';

    return {
      ...acc,
      name: resolvedName,
      phone: resolvedPhone,
      avatarUrl: resolvedAvatar
    };
  });
}

export interface DuplicateStaffGroup {
  key: string;
  label: string;
  reason: 'phone' | 'name' | 'link';
  accounts: StaffAccount[];
  recommendedPrimaryId: string;
}

export function findDuplicateStaffGroups(
  staffList: StaffAccount[],
  linksOverride?: Record<string, string>
): DuplicateStaffGroup[] {
  const active = (staffList || []).filter(isActualStaffAccount);
  if (active.length <= 1) return [];

  const links = linksOverride || readCachedStaffLinks();
  const linkedStaffIds = new Set(Object.values(links));
  const usedIds = new Set<string>();
  const groups: DuplicateStaffGroup[] = [];

  for (let i = 0; i < active.length; i++) {
    const seed = active[i];
    if (usedIds.has(String(seed.id))) continue;

    const seedPhone = normalizePhoneNumber(seed.phone);
    const seedName = normalizePersonName(seed.name, true);
    let reason: 'phone' | 'name' | 'link' = 'name';

    const cluster = [seed];
    for (let j = i + 1; j < active.length; j++) {
      const cand = active[j];
      if (usedIds.has(String(cand.id))) continue;
      const candPhone = normalizePhoneNumber(cand.phone);
      const candName = normalizePersonName(cand.name, true);

      const phoneSame = seedPhone.length >= 6 && candPhone.length >= 6 && seedPhone === candPhone;
      const nameSame =
        seedName.length >= 2 &&
        candName === seedName &&
        (!seedPhone || !candPhone || seedPhone === candPhone);

      if (phoneSame) {
        reason = 'phone';
        cluster.push(cand);
      } else if (nameSame) {
        cluster.push(cand);
      }
    }

    if (cluster.length >= 2) {
      cluster.forEach((c) => usedIds.add(String(c.id)));
      const sorted = [...cluster].sort(
        (a, b) => getStaffRichnessScore(b, linkedStaffIds) - getStaffRichnessScore(a, linkedStaffIds)
      );
      groups.push({
        key: `dup_${sorted[0].id}`,
        label: sorted[0].name,
        reason,
        accounts: sorted,
        recommendedPrimaryId: sorted[0].id
      });
    }
  }

  return groups;
}

const VALID_ATTENDANCE_STATUSES: AttendanceStatus[] = ['present', 'absent', 'late', 'leave', 'half_day'];
const VALID_LEAVE_TYPES: LeaveType[] = ['casual', 'sick', 'emergency', 'unpaid', 'none'];

export function normalizeAttendanceDate(rawDate?: unknown, docId?: string): string {
  let candidate = toEnglishNumber(String(rawDate || '').trim());
  if (!candidate && docId) {
    const m = toEnglishNumber(docId).match(/(\d{4}-\d{1,2}-\d{1,2})$/);
    if (m) candidate = m[1];
  }
  if (!candidate) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(candidate)) {
    return candidate.slice(0, 10);
  }
  const partsMatch = candidate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (partsMatch) {
    return `${partsMatch[1]}-${partsMatch[2].padStart(2, '0')}-${partsMatch[3].padStart(2, '0')}`;
  }
  return candidate.slice(0, 16);
}

export function normalizeAttendanceMonth(rawMonth?: unknown, normalizedDate?: string): string {
  const mRaw = toEnglishNumber(String(rawMonth || '').trim());
  if (/^\d{4}-\d{2}/.test(mRaw)) {
    return mRaw.slice(0, 7);
  }
  const singleDigit = mRaw.match(/^(\d{4})[-/](\d{1,2})/);
  if (singleDigit) {
    return `${singleDigit[1]}-${singleDigit[2].padStart(2, '0')}`;
  }
  if (normalizedDate && /^\d{4}-\d{2}/.test(normalizedDate)) {
    return normalizedDate.slice(0, 7);
  }
  return '';
}

export function normalizeAttendanceRecord(
  raw: any,
  docId?: string
): StaffAttendanceRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawDocId = String(raw.id || docId || '').trim();
  const date = normalizeAttendanceDate(raw.date, rawDocId);
  let staffId = String(raw.staffId || '').trim();
  if (!staffId && rawDocId) {
    const suffixMatch = rawDocId.match(/^(.+)_\d{4}-\d{1,2}-\d{1,2}$/);
    if (suffixMatch) {
      staffId = suffixMatch[1].trim();
    }
  }
  if (!rawDocId && (!staffId || !date)) return null;
  if (!date) return null;

  const month = normalizeAttendanceMonth(raw.month, date);
  const safeStaffId = staffId || rawDocId;
  const safeId = rawDocId || `${safeStaffId}_${date}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const status: AttendanceStatus = VALID_ATTENDANCE_STATUSES.includes(raw.status)
    ? raw.status
    : 'present';
  const leaveType: LeaveType = VALID_LEAVE_TYPES.includes(raw.leaveType)
    ? raw.leaveType
    : 'none';

  return {
    id: safeId.slice(0, 128),
    staffId: safeStaffId.slice(0, 128),
    staffName: String(raw.staffName || 'স্টাফ').normalize('NFC').trim().slice(0, 150) || 'স্টাফ',
    staffRole: String(raw.staffRole || 'স্টাফ').trim().slice(0, 150),
    date,
    month: month || date.slice(0, 7),
    status,
    checkInTime: String(raw.checkInTime || '').slice(0, 32),
    leaveType,
    note: String(raw.note || '').slice(0, 1000),
    recordedBy: raw.recordedBy ? String(raw.recordedBy).slice(0, 128) : undefined,
    createdAt: raw.createdAt ? String(raw.createdAt).slice(0, 64) : undefined,
    updatedAt: String(raw.updatedAt || raw.createdAt || new Date().toISOString()).slice(0, 64)
  };
}

export const sanitizeAttendanceForRules = (
  rec: StaffAttendanceRecord,
  options?: { preserveUpdatedAt?: boolean }
): StaffAttendanceRecord => {
  const nowIso = new Date().toISOString();
  const normalizedDate = normalizeAttendanceDate(rec.date, rec.id) || rec.date || nowIso.slice(0, 10);
  const normalizedMonth = normalizeAttendanceMonth(rec.month, normalizedDate) || normalizedDate.slice(0, 7);
  const cleanId =
    String(rec.id || `${rec.staffId}_${normalizedDate}`)
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 128) || `att_${Date.now()}`;
  const cleanStaffId = String(rec.staffId || 'staff').trim().slice(0, 128) || 'staff';

  const sanitized: StaffAttendanceRecord = {
    id: cleanId,
    staffId: cleanStaffId,
    staffName: String(rec.staffName || 'স্টাফ').normalize('NFC').trim().slice(0, 150) || 'স্টাফ',
    staffRole: String(rec.staffRole || 'স্টাফ').trim().slice(0, 150),
    date: String(normalizedDate).slice(0, 16),
    month: String(normalizedMonth).slice(0, 16),
    status: VALID_ATTENDANCE_STATUSES.includes(rec.status) ? rec.status : 'present',
    checkInTime: String(rec.checkInTime || '').slice(0, 32),
    leaveType: rec.leaveType && VALID_LEAVE_TYPES.includes(rec.leaveType) ? rec.leaveType : 'none',
    note: String(rec.note || '').slice(0, 1000),
    recordedBy: rec.recordedBy ? String(rec.recordedBy).slice(0, 128) : '',
    createdAt: String(rec.createdAt || rec.updatedAt || nowIso).slice(0, 64),
    updatedAt: options?.preserveUpdatedAt && rec.updatedAt ? String(rec.updatedAt).slice(0, 64) : nowIso
  };
  return sanitized;
};

const getAttendanceRecencyMs = (rec: StaffAttendanceRecord): number => {
  const updatedMs = rec.updatedAt ? Date.parse(rec.updatedAt) : 0;
  if (Number.isFinite(updatedMs) && updatedMs > 0) return updatedMs;
  const createdMs = rec.createdAt ? Date.parse(rec.createdAt) : 0;
  return Number.isFinite(createdMs) ? createdMs : 0;
};

export function pickPreferredAttendanceRecord(
  current: StaffAttendanceRecord | undefined,
  candidate: StaffAttendanceRecord,
  primaryStaffId?: string
): StaffAttendanceRecord {
  if (!current) return candidate;
  if (primaryStaffId) {
    const curExact = String(current.staffId) === String(primaryStaffId);
    const candExact = String(candidate.staffId) === String(primaryStaffId);
    if (candExact && !curExact) return candidate;
    if (curExact && !candExact) return current;
  }
  return getAttendanceRecencyMs(candidate) >= getAttendanceRecencyMs(current) ? candidate : current;
}

export interface AttendanceResolver {
  primaryStaffById: Map<string, StaffAccount>;
  aliasIdsByPrimaryId: Map<string, Set<string>>;
  resolvePrimaryStaff: (rec: Pick<StaffAttendanceRecord, 'staffId' | 'staffName'>) => StaffAccount | null;
  doesRecordBelongToStaff: (
    rec: Pick<StaffAttendanceRecord, 'staffId' | 'staffName'>,
    staff: Pick<StaffAccount, 'id' | 'name'>
  ) => boolean;
}

/**
 * Resolves attendance records back to active/display staff cards even if a staff member
 * was deleted and restored/re-added with a new ID, deduplicated, or linked to a `usr_...` login ID,
 * or saved with decomposed Bengali Unicode characters (e.g. রিয়াদ vs রিয়াদ).
 */
export function buildAttendanceResolver(
  displayStaff: StaffAccount[],
  allStaffAccounts: StaffAccount[] = [],
  staffLinks?: Record<string, string>,
  loginUsers: AppUser[] = []
): AttendanceResolver {
  const links = staffLinks || readCachedStaffLinks();
  const primaryStaffById = new Map<string, StaffAccount>();
  const aliasIdsByPrimaryId = new Map<string, Set<string>>();
  const aliasIdToPrimaryId = new Map<string, string>();
  const staffByBaseName = new Map<string, StaffAccount[]>();
  const staffByFullName = new Map<string, StaffAccount[]>();

  const registerAlias = (primaryId: string, aliasId?: string) => {
    const cleanAlias = String(aliasId || '').trim();
    if (!cleanAlias) return;
    const set = aliasIdsByPrimaryId.get(primaryId) || new Set<string>([primaryId]);
    set.add(cleanAlias);
    aliasIdsByPrimaryId.set(primaryId, set);
    if (!aliasIdToPrimaryId.has(cleanAlias)) {
      aliasIdToPrimaryId.set(cleanAlias, primaryId);
    }
  };

  (displayStaff || []).forEach((s) => {
    if (!s || !s.id) return;
    const pid = String(s.id);
    primaryStaffById.set(pid, s);
    registerAlias(pid, pid);

    const baseName = normalizePersonName(s.name, true);
    if (baseName.length >= 2) {
      const arr = staffByBaseName.get(baseName) || [];
      arr.push(s);
      staffByBaseName.set(baseName, arr);
    }
    const fullName = normalizePersonName(s.name, false);
    if (fullName.length >= 2) {
      const arr = staffByFullName.get(fullName) || [];
      arr.push(s);
      staffByFullName.set(fullName, arr);
    }
  });

  // 1. Register explicit login user links (`uid -> sid`)
  Object.entries(links).forEach(([uid, sid]) => {
    const cleanSid = String(sid || '').trim();
    const cleanUid = String(uid || '').trim();
    if (cleanSid && primaryStaffById.has(cleanSid)) {
      registerAlias(cleanSid, cleanUid);
    }
  });

  // 2. Register any matching duplicate/historical StaffAccount entries & linked AppUsers
  const findBestPrimaryForAccount = (acc: Pick<StaffAccount, 'id' | 'name' | 'phone'>): StaffAccount | null => {
    const cleanId = String(acc.id || '').trim();
    if (primaryStaffById.has(cleanId)) return primaryStaffById.get(cleanId) || null;
    if (links[cleanId] && primaryStaffById.has(links[cleanId])) {
      return primaryStaffById.get(links[cleanId]) || null;
    }
    const accPhone = normalizePhoneNumber(acc.phone);
    if (accPhone.length >= 6) {
      for (const p of primaryStaffById.values()) {
        if (normalizePhoneNumber(p.phone) === accPhone) return p;
      }
    }
    const accBaseName = normalizePersonName(acc.name, true);
    if (accBaseName.length >= 2) {
      const candidates = staffByBaseName.get(accBaseName) || [];
      const compatible = candidates.find((p) => {
        const pPhone = normalizePhoneNumber(p.phone);
        return !accPhone || !pPhone || accPhone === pPhone;
      });
      if (compatible) return compatible;
    }
    return null;
  };

  (allStaffAccounts || []).forEach((acc) => {
    if (!acc || !acc.id) return;
    const owner = findBestPrimaryForAccount(acc);
    if (owner) {
      registerAlias(String(owner.id), String(acc.id));
    }
  });

  (loginUsers || []).forEach((u) => {
    if (!u || !u.id) return;
    const owner = findBestPrimaryForAccount(u);
    if (owner) {
      registerAlias(String(owner.id), String(u.id));
    }
  });

  const resolvePrimaryStaff = (
    rec: Pick<StaffAttendanceRecord, 'staffId' | 'staffName'>
  ): StaffAccount | null => {
    if (!rec) return null;
    const sid = String(rec.staffId || '').trim();
    if (sid) {
      const mappedPrimaryId = aliasIdToPrimaryId.get(sid);
      if (mappedPrimaryId && primaryStaffById.has(mappedPrimaryId)) {
        return primaryStaffById.get(mappedPrimaryId) || null;
      }
    }

    // Fallback by normalized name ONLY if `sid` is not explicitly owned by another active staff card
    const sidOwnedByOther = sid && primaryStaffById.has(sid);
    if (!sidOwnedByOther && rec.staffName) {
      const recFullName = normalizePersonName(rec.staffName, false);
      if (recFullName.length >= 2) {
        const fullMatches = staffByFullName.get(recFullName) || [];
        if (fullMatches.length > 0) return fullMatches[0];
      }
      const recBaseName = normalizePersonName(rec.staffName, true);
      if (recBaseName.length >= 2) {
        const baseMatches = staffByBaseName.get(recBaseName) || [];
        if (baseMatches.length > 0) return baseMatches[0];
      }
    }

    return null;
  };

  const doesRecordBelongToStaff = (
    rec: Pick<StaffAttendanceRecord, 'staffId' | 'staffName'>,
    staff: Pick<StaffAccount, 'id' | 'name'>
  ): boolean => {
    if (!rec || !staff) return false;
    const resolved = resolvePrimaryStaff(rec);
    if (resolved) {
      return String(resolved.id) === String(staff.id);
    }
    const aliases = aliasIdsByPrimaryId.get(String(staff.id));
    if (aliases?.has(String(rec.staffId || '').trim())) return true;
    const staffNameNorm = normalizePersonName(staff.name, true);
    const recNameNorm = normalizePersonName(rec.staffName, true);
    return staffNameNorm.length >= 2 && recNameNorm === staffNameNorm && !primaryStaffById.has(String(rec.staffId || '').trim());
  };

  return {
    primaryStaffById,
    aliasIdsByPrimaryId,
    resolvePrimaryStaff,
    doesRecordBelongToStaff
  };
}

/**
 * Merges duplicate StaffAccount entries into a single primary StaffAccount,
 * preserving all transactions, dues, attendance records, PINs, and login links.
 */
export async function mergeDuplicateStaffAccountsInCloud(params: {
  primaryStaffId: string;
  duplicateIds: string[];
  allStaff: StaffAccount[];
  attendanceRecords?: StaffAttendanceRecord[];
}): Promise<{
  updatedStaffList: StaffAccount[];
  updatedAttendanceRecords: StaffAttendanceRecord[];
  updatedLinks: Record<string, string>;
}> {
  const { primaryStaffId, duplicateIds, allStaff, attendanceRecords = [] } = params;
  const dupSet = new Set(duplicateIds.filter((id) => id && String(id) !== String(primaryStaffId)));
  const primary = allStaff.find((s) => String(s.id) === String(primaryStaffId));
  if (!primary || dupSet.size === 0) {
    return {
      updatedStaffList: allStaff,
      updatedAttendanceRecords: attendanceRecords,
      updatedLinks: readCachedStaffLinks()
    };
  }

  const duplicates = allStaff.filter((s) => dupSet.has(String(s.id)));
  const txMap = new Map<string, StaffTransaction>();
  [...(primary.transactions || []), ...duplicates.flatMap((d) => d.transactions || [])].forEach((tx) => {
    if (tx && tx.id) {
      txMap.set(String(tx.id), { ...tx, staffId: primary.id });
    }
  });
  const mergedTxs = Array.from(txMap.values()).sort(
    (a, b) => (Number(b.created) || 0) - (Number(a.created) || 0)
  );
  const totalDue = mergedTxs
    .filter((t) => t.type === 'due')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  const totalCollected = mergedTxs
    .filter((t) => t.type === 'collection')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const pickFirstNonEmpty = (vals: Array<string | undefined>): string =>
    vals.map((v) => String(v || '').trim()).find(Boolean) || '';

  const mergedPrimary: StaffAccount = {
    ...primary,
    name: primary.name || pickFirstNonEmpty(duplicates.map((d) => d.name)),
    phone: primary.phone || pickFirstNonEmpty(duplicates.map((d) => d.phone)),
    avatarUrl: primary.avatarUrl || pickFirstNonEmpty(duplicates.map((d) => d.avatarUrl)),
    userCode: primary.userCode || pickFirstNonEmpty(duplicates.map((d) => d.userCode)),
    address: primary.address || pickFirstNonEmpty(duplicates.map((d) => d.address)),
    reference: primary.reference || pickFirstNonEmpty(duplicates.map((d) => d.reference)),
    notes: primary.notes || pickFirstNonEmpty(duplicates.map((d) => d.notes)),
    baseSalary:
      (Number(primary.baseSalary) || 0) > 0
        ? primary.baseSalary
        : duplicates.map((d) => Number(d.baseSalary) || 0).find((n) => n > 0) || 0,
    totalDue: mergedTxs.length > 0 ? totalDue : Number(primary.totalDue) || 0,
    totalCollected: mergedTxs.length > 0 ? totalCollected : Number(primary.totalCollected) || 0,
    remainingDue:
      mergedTxs.length > 0
        ? totalDue - totalCollected
        : (Number(primary.totalDue) || 0) - (Number(primary.totalCollected) || 0),
    isActive: true,
    transactions: mergedTxs,
    updatedAt: new Date().toISOString()
  };

  let workingList = (await upsertSingleStaffToCloud(mergedPrimary, allStaff)).updatedList;

  // Reassign links pointing to any duplicate -> primaryStaffId
  const links = { ...readCachedStaffLinks() };
  let linksChanged = false;
  Object.entries(links).forEach(([uid, sid]) => {
    if (dupSet.has(String(sid)) || dupSet.has(String(uid))) {
      links[uid] = primary.id;
      linksChanged = true;
    }
  });
  for (const d of duplicates) {
    if (String(d.id).startsWith('usr_') && !links[d.id]) {
      links[d.id] = primary.id;
      linksChanged = true;
    }
  }
  const updatedLinks = linksChanged ? await saveStaffLinksToCloud(links) : links;

  // Reassign attendance records from duplicate staffIds to primaryStaffId
  const [{ db, safeSetDoc }, { doc, getDoc, collection, getDocs }] = await Promise.all([
    loadFirebase(),
    loadFirestore()
  ]);

  const updatedAttendanceRecords = [...attendanceRecords];
  const touchedIds = new Set<string>();
  for (let i = 0; i < updatedAttendanceRecords.length; i++) {
    const rec = updatedAttendanceRecords[i];
    if (dupSet.has(String(rec.staffId))) {
      const nextRec = sanitizeAttendanceForRules({
        ...rec,
        staffId: primary.id,
        staffName: mergedPrimary.name,
        staffRole: mergedPrimary.role || rec.staffRole || 'স্টাফ'
      });
      updatedAttendanceRecords[i] = nextRec;
      touchedIds.add(nextRec.id);
      await safeSetDoc(doc(db, 'staff_attendance', nextRec.id), nextRec, undefined, { critical: true }).catch(() => {});
      void upsertAttendanceToSheet(nextRec).catch(() => {});
    }
  }

  // Also scan Firestore attendance docs in case any weren't passed in
  try {
    const attSnap = await getDocs(collection(db, 'staff_attendance'));
    for (const docSnap of attSnap.docs) {
      if (touchedIds.has(docSnap.id)) continue;
      const rec = normalizeAttendanceRecord(docSnap.data(), docSnap.id);
      if (rec && dupSet.has(String(rec.staffId))) {
        const nextRec = sanitizeAttendanceForRules({
          ...rec,
          id: docSnap.id,
          staffId: primary.id,
          staffName: mergedPrimary.name,
          staffRole: mergedPrimary.role || rec.staffRole || 'স্টাফ'
        });
        await safeSetDoc(doc(db, 'staff_attendance', docSnap.id), nextRec, undefined, { critical: true }).catch(() => {});
        void upsertAttendanceToSheet(nextRec).catch(() => {});
        const idx = updatedAttendanceRecords.findIndex((r) => r.id === docSnap.id);
        if (idx !== -1) updatedAttendanceRecords[idx] = nextRec;
        else updatedAttendanceRecords.push(nextRec);
      }
    }
  } catch {}

  // Preserve PIN if primary didn't have one
  try {
    const authRef = doc(db, 'settings', 'staff_support_auth');
    const authSnap = await getDoc(authRef);
    if (authSnap.exists()) {
      const authData = authSnap.data() as { globalPin?: string; staffPins?: Record<string, string> };
      const pins = { ...(authData.staffPins || {}) };
      if (!pins[primary.id]) {
        const inherited = duplicates.map((d) => pins[d.id]).find(Boolean);
        if (inherited) {
          pins[primary.id] = inherited;
          await safeSetDoc(authRef, {
            globalPin: String(authData.globalPin || '1234'),
            staffPins: pins,
            updatedAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
    }
  } catch {}

  for (const dupId of dupSet) {
    workingList = await deleteSingleStaffFromCloud(dupId, workingList);
  }

  return { updatedStaffList: workingList, updatedAttendanceRecords, updatedLinks };
}

/**
 * Automatically mirrors ONLY `staff` accounts created/updated in User Management or Staff Selector
 * into the unified Firestore `staff` directory. Links to an existing StaffAccount when specified
 * or matched by phone/name so duplicate staff records are never created.
 */
export async function syncStaffOrSubAdminUserToDirectory(
  appUser: AppUser,
  options?: {
    preferredStaffId?: string;
    prevPhone?: string;
    keepAttendanceHistoryOnDisable?: boolean;
  }
): Promise<{ linkedStaffId?: string; updatedStaffList?: StaffAccount[] }> {
  if (!appUser) return {};

  let existingStaffList = readCachedStaffAccounts();
  try {
    const [{ staffDb }, { collection, getDocs }] = await Promise.all([loadFirebase(), loadFirestore()]);
    const snap = await getDocs(collection(staffDb, 'staff'));
    const cloudRows: StaffAccount[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as StaffAccount;
      if (data && (data.id || docSnap.id) && data.name) {
        cloudRows.push({ ...data, id: String(data.id || docSnap.id) });
      }
    });
    if (cloudRows.length > 0) {
      existingStaffList = cloudRows;
    }
  } catch {}

  const currentLinks = readCachedStaffLinks();
  const preferredId = String(options?.preferredStaffId || currentLinks[String(appUser.id)] || '').trim();
  const userPhoneNorm = normalizePhoneNumber(appUser.phone);
  const prevPhoneNorm = normalizePhoneNumber(options?.prevPhone);
  const userNameNorm = normalizePersonName(appUser.name, true);

  const existingMatch =
    (preferredId ? existingStaffList.find((s) => String(s.id) === preferredId) : undefined) ||
    existingStaffList.find((s) => String(s.id) === String(appUser.id)) ||
    (userPhoneNorm.length >= 6
      ? existingStaffList.find((s) => normalizePhoneNumber(s.phone) === userPhoneNorm)
      : undefined) ||
    (prevPhoneNorm.length >= 6
      ? existingStaffList.find((s) => normalizePhoneNumber(s.phone) === prevPhoneNorm)
      : undefined) ||
    (userNameNorm.length >= 2
      ? existingStaffList.find((s) => {
          if (normalizePersonName(s.name, true) !== userNameNorm) return false;
          const sPhoneNorm = normalizePhoneNumber(s.phone);
          return !userPhoneNorm || !sPhoneNorm || sPhoneNorm === userPhoneNorm;
        })
      : undefined);

  // Never add Sub-Admins (or regular Users/Admins) to the Staff Directory.
  if (appUser.role !== 'staff') {
    if (existingMatch) {
      const roleLower = String(existingMatch.role || '').toLowerCase();
      const isSyncedSubAdminRole = isSubAdminOrAdminRoleText(existingMatch);
      const isSameUserDoc = String(existingMatch.id) === String(appUser.id);
      const isOwnerOrCustomer =
        roleLower.includes('মালিক') ||
        roleLower.includes('অংশীদার') ||
        roleLower.includes('owner') ||
        roleLower.includes('partner') ||
        roleLower.includes('সদস্য') ||
        roleLower.includes('গ্রাহক') ||
        roleLower.includes('customer') ||
        roleLower.includes('member');

      if (
        !isOwnerOrCustomer &&
        (appUser.role === 'sub-admin' ||
          appUser.role === 'admin' ||
          isSyncedSubAdminRole ||
          isSameUserDoc ||
          options?.keepAttendanceHistoryOnDisable)
      ) {
        const hasDueLedger =
          (Number(existingMatch.totalDue) || 0) > 0 ||
          (Number(existingMatch.totalCollected) || 0) > 0 ||
          (Array.isArray(existingMatch.transactions) && existingMatch.transactions.length > 0);

        if (!hasDueLedger && !options?.keepAttendanceHistoryOnDisable) {
          const updatedStaffList = await deleteSingleStaffFromCloud(existingMatch.id, existingStaffList);
          return { updatedStaffList };
        } else {
          const res = await upsertSingleStaffToCloud(
            {
              ...existingMatch,
              isActive: options?.keepAttendanceHistoryOnDisable ? false : existingMatch.isActive,
              role:
                appUser.role === 'sub-admin'
                  ? 'সাব-অ্যাডমিন'
                  : appUser.role === 'admin'
                    ? 'অ্যাডমিন'
                    : options?.keepAttendanceHistoryOnDisable
                      ? existingMatch.role || 'স্টাফ'
                      : 'অন্যান্য',
              updatedAt: new Date().toISOString()
            },
            existingStaffList
          );
          return { linkedStaffId: res.staff.id, updatedStaffList: res.updatedList };
        }
      }
    }
    return {};
  }

  if (existingMatch) {
    const shouldNormalizeRole = isSubAdminOrAdminRoleText(existingMatch);
    const res = await upsertSingleStaffToCloud(
      {
        ...existingMatch,
        name: appUser.name || existingMatch.name,
        phone: appUser.phone || existingMatch.phone,
        role: shouldNormalizeRole ? 'স্টাফ' : existingMatch.role || 'স্টাফ',
        avatarUrl: appUser.avatarUrl !== undefined && appUser.avatarUrl !== ''
          ? appUser.avatarUrl
          : existingMatch.avatarUrl || '',
        isActive: appUser.status !== 'suspended',
        updatedAt: new Date().toISOString()
      },
      existingStaffList
    );
    await setSingleStaffLinkInCloud(appUser.id, res.staff.id);
    return { linkedStaffId: res.staff.id, updatedStaffList: res.updatedList };
  } else {
    const res = await upsertSingleStaffToCloud(
      {
        id: sanitizeStaffId(appUser.id),
        name: appUser.name,
        phone: appUser.phone || '',
        role: 'স্টাফ',
        avatarUrl: appUser.avatarUrl || '',
        baseSalary: 0,
        totalDue: 0,
        totalCollected: 0,
        remainingDue: 0,
        isActive: appUser.status !== 'suspended',
        recordedBy: appUser.recordedBy || 'admin',
        createdAt: appUser.createdAt || new Date().toISOString(),
        transactions: []
      },
      existingStaffList
    );
    await setSingleStaffLinkInCloud(appUser.id, res.staff.id);
    return { linkedStaffId: res.staff.id, updatedStaffList: res.updatedList };
  }
}

export const syncSubAdminUserToStaffDirectory = syncStaffOrSubAdminUserToDirectory;

/**
 * Matches a main-page logged-in `staff` or `sub-admin` session against the unified active Staff Directory.
 * Strictly ignores regular `user` and `visitor` accounts so regular users can never auto-match staff privileges.
 */
export function findMatchedStaffForUser(
  user: UserSession | null | undefined,
  staffAccounts: StaffAccount[],
  linksOverride?: Record<string, string>
): StaffAccount | null {
  if (!user || (user.role !== 'staff' && user.role !== 'sub-admin')) return null;
  const activeStaff = (staffAccounts || []).filter(isActualStaffAccount);
  if (activeStaff.length === 0) return null;

  return resolveStaffForLoginUser(user, activeStaff, linksOverride);
}

/**
 * Synchronizes profile edits (name, phone, address, notes, avatarUrl, optional PIN) bidirectionally across:
 * - Firestore `users/{id}` + local `protyasha_app_users` + IndexedDB avatar cache
 * - Firestore `staff/{id}` (in `staffDb`) + `protyasha_staff` + `staff-data-changed` event
 * - Firestore `quick_hisab_owners/{id}` + `protyasha_quick_hisab_owners`
 * - Firestore `staff_attendance/{id}` (`staffName`)
 * - Active `sessionStorage('protyasha_support_staff_session')`
 */
export async function syncAccountProfileEverywhere(params: {
  userId?: string;
  staffId?: string;
  ownerId?: string;
  prevPhone?: string;
  prevName?: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  avatarUrl?: string;
  explicitAvatar?: boolean;
  explicitAddress?: boolean;
  explicitNotes?: boolean;
  skipQuickHisabOwners?: boolean;
  pin?: string;
  role?: 'admin' | 'sub-admin' | 'staff' | 'user';
  attendanceRecords?: StaffAttendanceRecord[];
  staffAccounts?: StaffAccount[];
  quickHisabOwners?: QuickHisabOwner[];
}): Promise<{
  updatedStaffList: StaffAccount[];
  updatedAttendanceRecords: StaffAttendanceRecord[];
  updatedQuickHisabOwners: QuickHisabOwner[];
}> {
  const nowIso = new Date().toISOString();
  const links = readCachedStaffLinks();
  const cleanName = String(params.name || '').trim();
  const cleanPhone = String(params.phone || '').trim();
  const cleanAddress = params.address !== undefined ? String(params.address || '').trim() : undefined;
  const cleanNotes = params.notes !== undefined ? String(params.notes || '').trim() : undefined;
  const phoneNorm = normalizePhoneNumber(cleanPhone);
  const prevPhoneNorm = normalizePhoneNumber(params.prevPhone);
  const prevNameNorm = normalizePersonName(params.prevName, true);
  const newNameNorm = normalizePersonName(cleanName, true);

  const [{ db, staffDb, safeSetDoc }, { doc, collection, getDocs }] = await Promise.all([
    loadFirebase(),
    loadFirestore()
  ]);

  // Identify matching userIds & staffIds via links + phone + id
  const candidateUserIds = new Set<string>();
  const candidateStaffIds = new Set<string>();
  if (params.userId) {
    candidateUserIds.add(String(params.userId).trim());
    if (links[String(params.userId).trim()]) {
      candidateStaffIds.add(String(links[String(params.userId).trim()]).trim());
    }
  }
  if (params.staffId) {
    candidateStaffIds.add(String(params.staffId).trim());
    Object.entries(links).forEach(([uid, sid]) => {
      if (String(sid) === String(params.staffId).trim()) {
        candidateUserIds.add(uid);
      }
    });
  }

  // 1. Sync matching `users` docs in `db` + local user storage
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    const userUpdates: Promise<void>[] = [];
    usersSnap.forEach((docSnap) => {
      const u = docSnap.data() as AppUser;
      if (!u) return;
      const uId = String(u.id || docSnap.id).trim();
      const uPhoneNorm = normalizePhoneNumber(u.phone);
      const uNameNorm = normalizePersonName(u.name, true);
      const matchesId = candidateUserIds.has(uId) || candidateStaffIds.has(uId);
      const matchesPhone =
        (phoneNorm.length >= 6 && uPhoneNorm === phoneNorm) ||
        (prevPhoneNorm.length >= 6 && uPhoneNorm === prevPhoneNorm);
      const matchesNameWhenLinked =
        u.role === 'staff' &&
        ((prevNameNorm.length >= 2 && uNameNorm === prevNameNorm) ||
          (newNameNorm.length >= 2 && uNameNorm === newNameNorm)) &&
        (!uPhoneNorm || !phoneNorm || uPhoneNorm === phoneNorm || uPhoneNorm === prevPhoneNorm);

      if (matchesId || matchesPhone || matchesNameWhenLinked) {
        candidateUserIds.add(uId);
        if (links[uId]) candidateStaffIds.add(links[uId]);
        const nextAvatar = params.explicitAvatar
          ? (params.avatarUrl || '')
          : (params.avatarUrl || u.avatarUrl || '');
        const nextUserDoc: AppUser = {
          ...u,
          id: uId,
          name: cleanName || u.name,
          phone: cleanPhone || u.phone || '',
          avatarUrl: nextAvatar,
          ...(params.pin && params.pin.trim().length >= 4 ? { pin: params.pin.trim() } : {}),
          updatedAt: nowIso
        };
        saveStoredUser(nextUserDoc);
        if (nextAvatar && nextAvatar.startsWith('data:image/')) {
          savePersistentImage(`avatar_user_${uId}`, nextAvatar);
        }
        userUpdates.push(
          safeSetDoc(doc(db, 'users', docSnap.id), nextUserDoc)
            .then(() => undefined)
            .catch((err) => {
              void reportCloudError(err, CloudOperationType.WRITE, `users/${docSnap.id}`);
            })
        );
      }
    });
    if (userUpdates.length > 0) {
      await Promise.all(userUpdates);
    }
  } catch {
    // Offline fallback on stored users
    const localUsers = getStoredUsers();
    localUsers.forEach((u) => {
      const uId = String(u.id || '').trim();
      const uPhoneNorm = normalizePhoneNumber(u.phone);
      if (
        candidateUserIds.has(uId) ||
        (phoneNorm.length >= 6 && uPhoneNorm === phoneNorm) ||
        (prevPhoneNorm.length >= 6 && uPhoneNorm === prevPhoneNorm)
      ) {
        saveStoredUser({
          ...u,
          name: cleanName || u.name,
          phone: cleanPhone || u.phone,
          avatarUrl: params.explicitAvatar ? (params.avatarUrl || '') : (params.avatarUrl || u.avatarUrl || ''),
          updatedAt: nowIso
        });
      }
    });
  }

  // 2. Sync matching `staff` docs in `staffDb` (covers Staff, Dual Owner+Staff, and Owner-role ledger accounts)
  let workingStaffList = Array.isArray(params.staffAccounts) && params.staffAccounts.length > 0
    ? [...params.staffAccounts]
    : readCachedStaffAccounts();

  try {
    const staffSnap = await getDocs(collection(staffDb, 'staff'));
    const cloudRows: StaffAccount[] = [];
    staffSnap.forEach((docSnap) => {
      const data = docSnap.data() as StaffAccount;
      if (data && (data.id || docSnap.id) && data.name) {
        cloudRows.push({ ...data, id: String(data.id || docSnap.id) });
      }
    });
    if (cloudRows.length > 0) workingStaffList = cloudRows;
  } catch {}

  const matchedStaffToUpdate = workingStaffList.filter((s) => {
    const sId = String(s.id || '').trim();
    if (candidateStaffIds.has(sId) || candidateUserIds.has(sId)) return true;
    if (isSubAdminOrAdminRoleText(s)) return false;
    const roleLower = String(s.role || '').toLowerCase();
    if (
      !isOwnerRoleAccount(s) &&
      (roleLower.includes('সদস্য') || roleLower.includes('গ্রাহক') || roleLower.includes('customer') || roleLower.includes('member'))
    ) {
      return false;
    }

    const sPhoneNorm = normalizePhoneNumber(s.phone);
    if (
      (phoneNorm.length >= 6 && sPhoneNorm === phoneNorm) ||
      (prevPhoneNorm.length >= 6 && sPhoneNorm === prevPhoneNorm)
    ) {
      return true;
    }

    // Also match Owner/Dual-Staff records by normalized name if phones aren't conflicting
    const matchPrev = prevNameNorm.length >= 2 && doesOwnerMatchAccount({ name: params.prevName || cleanName, phone: params.prevPhone || cleanPhone }, s);
    const matchCurr = newNameNorm.length >= 2 && doesOwnerMatchAccount({ name: cleanName, phone: cleanPhone }, s);
    if (matchPrev || matchCurr) {
      const hasConflictingPhones =
        sPhoneNorm.length >= 6 &&
        phoneNorm.length >= 6 &&
        sPhoneNorm !== phoneNorm &&
        sPhoneNorm !== prevPhoneNorm;
      return !hasConflictingPhones;
    }
    return false;
  });

  for (const matched of matchedStaffToUpdate) {
    candidateStaffIds.add(String(matched.id));
    const nextStaff: StaffAccount = {
      ...matched,
      name: cleanName || matched.name,
      phone: cleanPhone || matched.phone,
      address: params.explicitAddress
        ? (cleanAddress || '')
        : (cleanAddress || matched.address || ''),
      notes: params.explicitNotes
        ? (cleanNotes || '')
        : (cleanNotes || matched.notes || ''),
      avatarUrl: params.explicitAvatar
        ? (params.avatarUrl || '')
        : (params.avatarUrl || matched.avatarUrl || ''),
      updatedAt: nowIso
    };
    const res = await upsertSingleStaffToCloud(nextStaff, workingStaffList);
    workingStaffList = res.updatedList;
  }

  // 3. Sync PIN to `settings/staff_support_auth` if a custom PIN was updated for a staff
  if (params.pin && params.pin.trim().length >= 4 && params.role === 'staff') {
    for (const sid of candidateStaffIds) {
      await syncStaffPinEverywhere({ staffId: sid, phone: cleanPhone, newPin: params.pin.trim() }).catch(() => {});
    }
  }

  // 4. Update `staff_attendance` records whose `staffId` matches
  const updatedAttendanceRecords = Array.isArray(params.attendanceRecords)
    ? [...params.attendanceRecords]
    : [];
  if (candidateStaffIds.size > 0 || candidateUserIds.size > 0) {
    const allIds = new Set([...candidateStaffIds, ...candidateUserIds]);
    const syncedAttIds = new Set<string>();

    for (let i = 0; i < updatedAttendanceRecords.length; i++) {
      const rec = updatedAttendanceRecords[i];
      if (allIds.has(String(rec.staffId)) && cleanName && rec.staffName !== cleanName) {
        const nextRec = sanitizeAttendanceForRules({ ...rec, staffName: cleanName });
        updatedAttendanceRecords[i] = nextRec;
        syncedAttIds.add(nextRec.id);
        await safeSetDoc(doc(db, 'staff_attendance', nextRec.id), nextRec).catch(() => {});
        void upsertAttendanceToSheet(nextRec).catch(() => {});
      }
    }

    try {
      const attSnap = await getDocs(collection(db, 'staff_attendance'));
      for (const docSnap of attSnap.docs) {
        if (syncedAttIds.has(docSnap.id)) continue;
        const rec = docSnap.data() as StaffAttendanceRecord;
        if (rec && allIds.has(String(rec.staffId)) && cleanName && rec.staffName !== cleanName) {
          const nextRec = sanitizeAttendanceForRules({ ...rec, id: docSnap.id, staffName: cleanName });
          await safeSetDoc(doc(db, 'staff_attendance', docSnap.id), nextRec).catch(() => {});
          void upsertAttendanceToSheet(nextRec).catch(() => {});
          const idx = updatedAttendanceRecords.findIndex((r) => r.id === docSnap.id);
          if (idx !== -1) updatedAttendanceRecords[idx] = nextRec;
          else updatedAttendanceRecords.push(nextRec);
        }
      }
    } catch {}
  }

  // 4b. Bidirectionally sync matching `quick_hisab_owners` docs in `db` + localStorage
  let workingOwnersList: QuickHisabOwner[] = [];
  if (Array.isArray(params.quickHisabOwners) && params.quickHisabOwners.length > 0) {
    workingOwnersList = [...params.quickHisabOwners];
  } else {
    try {
      const raw = safeStorage.getItem('protyasha_quick_hisab_owners');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) workingOwnersList = parsed;
      }
    } catch {}
  }

  if (!params.skipQuickHisabOwners) {
    try {
      const ownersSnap = await getDocs(collection(db, 'quick_hisab_owners'));
      const cloudOwners: QuickHisabOwner[] = [];
      ownersSnap.forEach((docSnap) => {
        const data = docSnap.data() as QuickHisabOwner;
        if (data && data.name) {
          cloudOwners.push({ ...data, id: String(data.id || docSnap.id) });
        }
      });
      if (cloudOwners.length > 0) workingOwnersList = cloudOwners;
    } catch {}

    const prevStub = { name: params.prevName || cleanName, phone: params.prevPhone || cleanPhone };
    const nextStub = { name: cleanName, phone: cleanPhone };
    let ownersChanged = false;
    const ownerUpdates: Promise<void>[] = [];

    workingOwnersList = workingOwnersList.map((owner) => {
      const oId = String(owner.id || '').trim();
      const idMatch = Boolean(params.ownerId && oId === String(params.ownerId).trim());
      const prevMatch = doesOwnerMatchAccount(owner, prevStub);
      const currMatch = doesOwnerMatchAccount(owner, nextStub);
      if (!idMatch && !prevMatch && !currMatch) return owner;

      const ownerPhoneNorm = normalizePhoneNumber(owner.phone);
      const conflictingPhone =
        !idMatch &&
        ownerPhoneNorm.length >= 6 &&
        phoneNorm.length >= 6 &&
        ownerPhoneNorm !== phoneNorm &&
        ownerPhoneNorm !== prevPhoneNorm;
      if (conflictingPhone) return owner;

      const nextOwner: QuickHisabOwner = {
        ...owner,
        name: cleanName || owner.name,
        phone: cleanPhone || owner.phone || '',
        address: params.explicitAddress
          ? (cleanAddress || '')
          : (cleanAddress || owner.address || ''),
        notes: params.explicitNotes
          ? (cleanNotes || '')
          : (cleanNotes || owner.notes || ''),
        avatarUrl: params.explicitAvatar
          ? (params.avatarUrl || '')
          : (params.avatarUrl || owner.avatarUrl || ''),
        updatedAt: nowIso
      };

      const changed =
        nextOwner.name !== owner.name ||
        (nextOwner.phone || '') !== (owner.phone || '') ||
        (nextOwner.address || '') !== (owner.address || '') ||
        (nextOwner.notes || '') !== (owner.notes || '') ||
        (nextOwner.avatarUrl || '') !== (owner.avatarUrl || '');

      if (changed) {
        ownersChanged = true;
        ownerUpdates.push(
          safeSetDoc(doc(db, 'quick_hisab_owners', oId), nextOwner)
            .then(() => undefined)
            .catch((err) => {
              void reportCloudError(err, CloudOperationType.WRITE, `quick_hisab_owners/${oId}`);
            })
        );
      }
      return nextOwner;
    });

    if (ownersChanged) {
      try {
        safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(workingOwnersList));
      } catch {}
      if (ownerUpdates.length > 0) {
        await Promise.all(ownerUpdates);
      }
    }
  }

  // 5. Update `protyasha_support_staff_session` if active for this person
  try {
    const rawSess = sessionStorage.getItem('protyasha_support_staff_session');
    if (rawSess) {
      const parsed = JSON.parse(rawSess) as StaffSupportSession;
      const sessId = String(parsed.staffId || '').trim();
      const sessPhoneNorm = normalizePhoneNumber(parsed.phone);
      if (
        candidateStaffIds.has(sessId) ||
        candidateUserIds.has(sessId) ||
        (phoneNorm.length >= 6 && sessPhoneNorm === phoneNorm) ||
        (prevPhoneNorm.length >= 6 && sessPhoneNorm === prevPhoneNorm)
      ) {
        sessionStorage.setItem(
          'protyasha_support_staff_session',
          JSON.stringify({
            ...parsed,
            name: cleanName || parsed.name,
            phone: cleanPhone || parsed.phone
          })
        );
      }
    }
  } catch {}

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('staff-profile-synced', {
          detail: {
            userId: params.userId,
            ownerId: params.ownerId,
            staffIds: Array.from(candidateStaffIds),
            name: cleanName,
            phone: cleanPhone,
            address: cleanAddress,
            notes: cleanNotes,
            avatarUrl: params.avatarUrl,
            explicitAvatar: Boolean(params.explicitAvatar),
            updatedStaffList: workingStaffList,
            updatedAttendanceRecords,
            updatedQuickHisabOwners: workingOwnersList
          }
        })
      );
    }
  } catch {}

  return {
    updatedStaffList: workingStaffList,
    updatedAttendanceRecords,
    updatedQuickHisabOwners: workingOwnersList
  };
}

/**
 * True whenever the current main-page user is an Admin, Sub-Admin, or Staff account.
 */
export function isStaffOrAdminUser(
  user: UserSession | null | undefined,
  staffAccounts: StaffAccount[]
): boolean {
  if (!user || user.role === 'visitor' || user.role === 'user') return false;
  if (user.role === 'admin' || user.role === 'sub-admin' || user.role === 'staff') return true;
  return Boolean(findMatchedStaffForUser(user, staffAccounts));
}

/**
 * Keeps `protyasha_support_staff_session` synchronized with `staff` / `sub-admin` main-page logins
 * and clears it for `admin`, `user`, and `visitor` accounts.
 */
export function syncMainLoginStaffSession(
  user: UserSession | null | undefined,
  staffAccounts: StaffAccount[]
): void {
  try {
    if (!user || user.role === 'visitor' || user.role === 'admin' || user.role === 'user') {
      sessionStorage.removeItem('protyasha_support_staff_session');
      return;
    }
    const matched = findMatchedStaffForUser(user, staffAccounts);
    if (matched) {
      const sessionObj: StaffSupportSession = {
        staffId: matched.id,
        name: matched.name,
        phone: matched.phone || user.phone || '',
        roleTitle: matched.role || 'স্টাফ',
        loggedInAt: new Date().toISOString()
      };
      sessionStorage.setItem('protyasha_support_staff_session', JSON.stringify(sessionObj));
    } else if (user.role === 'sub-admin' || user.role === 'staff') {
      const sessionObj: StaffSupportSession = {
        staffId: user.id || user.phone || user.role,
        name: user.name || 'স্টাফ',
        phone: user.phone || '',
        roleTitle: user.role === 'staff' ? 'স্টাফ' : 'সাব-এডমিন / স্টাফ',
        loggedInAt: new Date().toISOString()
      };
      sessionStorage.setItem('protyasha_support_staff_session', JSON.stringify(sessionObj));
    }
  } catch {}
}

/**
 * Synchronizes a staff member's PIN across both `settings/staff_support_auth.staffPins`
 * and matching `users` documents (`role === 'staff'`) so Staff Attendance PINs and
 * Main Login credentials stay 100% unified.
 */
export async function syncStaffPinEverywhere(params: {
  staffId?: string;
  phone?: string;
  newPin: string;
}): Promise<void> {
  const cleanPin = String(params.newPin || '').trim();
  if (cleanPin.length < 4) {
    throw new Error('পিন কমপক্ষে ৪ অক্ষর/সংখ্যার হতে হবে');
  }

  const nowIso = new Date().toISOString();
  const targetId = String(params.staffId || '').trim();
  const targetPhoneNorm = normalizePhoneNumber(params.phone);

  const [{ db, safeSetDoc }, { collection, doc, getDoc, getDocs }] = await Promise.all([
    loadFirebase(),
    loadFirestore()
  ]);

  // 1. Update `settings/staff_support_auth`
  try {
    const authRef = doc(db, 'settings', 'staff_support_auth');
    const authSnap = await getDoc(authRef);
    const authData = authSnap.exists() ? (authSnap.data() as { globalPin?: string; staffPins?: Record<string, string> }) : {};
    const existingGlobalPin = String(authData.globalPin || '1234').trim() || '1234';
    const nextPins: Record<string, string> = { ...(authData.staffPins || {}) };

    if (targetId) {
      nextPins[targetId] = cleanPin;
    }

    await safeSetDoc(authRef, {
      globalPin: existingGlobalPin,
      staffPins: nextPins,
      updatedAt: nowIso
    });
  } catch (err) {
    void reportCloudError(err, CloudOperationType.WRITE, 'settings/staff_support_auth');
  }

  // 2. Sync matching `users` docs where `role === 'staff'`
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    const updates: Promise<void>[] = [];
    usersSnap.forEach((docSnap) => {
      const u = docSnap.data() as AppUser;
      if (!u || u.role !== 'staff') return;
      const uId = String(u.id || docSnap.id).trim();
      const uPhoneNorm = normalizePhoneNumber(u.phone);
      const idMatch = Boolean(targetId && (uId === targetId || docSnap.id === targetId));
      const phoneMatch = Boolean(targetPhoneNorm.length >= 6 && uPhoneNorm === targetPhoneNorm);
      if (idMatch || phoneMatch) {
        const nextDoc: AppUser = {
          ...u,
          id: u.id || docSnap.id,
          pin: cleanPin,
          updatedAt: nowIso
        };
        updates.push(
          safeSetDoc(doc(db, 'users', docSnap.id), nextDoc)
            .then(() => undefined)
            .catch((err) => {
              void reportCloudError(err, CloudOperationType.WRITE, `users/${docSnap.id}`);
            })
        );
      }
    });
    if (updates.length > 0) {
      await Promise.all(updates);
    }
  } catch {}

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('staff-pin-updated', { detail: { staffId: targetId, phone: params.phone } }));
    }
  } catch {}
}

export function syncUsersCollectionToNonStaffRefs(
  usersList: Array<{ id?: string; phone?: string; role?: string }>
): NonStaffUserRef[] {
  const refs: NonStaffUserRef[] = [];
  (usersList || []).forEach((u) => {
    if (!u || (u.role !== 'sub-admin' && u.role !== 'admin')) return;
    refs.push({
      id: String(u.id || '').trim(),
      phoneNorm: normalizePhoneNumber(u.phone),
      role: u.role
    });
  });
  setNonStaffUserRefs(refs);
  return refs;
}

const reconciledStaffCleanupIds = new Set<string>();

export async function reconcileSubAdminsOutOfStaffDirectory(
  usersList: Array<{ id?: string; phone?: string; role?: string }>,
  staffList: StaffAccount[]
): Promise<void> {
  const refs = syncUsersCollectionToNonStaffRefs(usersList);
  if (!Array.isArray(staffList) || staffList.length === 0) return;

  const deletedIds = getDeletedStaffIds();
  let workingList = [...staffList];
  for (const acc of staffList) {
    if (!acc || !acc.id || deletedIds.has(String(acc.id)) || isOwnerRoleAccount(acc)) continue;
    const roleLower = String(acc.role || '').toLowerCase();
    const isCustomerOrMember =
      roleLower.includes('সদস্য') ||
      roleLower.includes('গ্রাহক') ||
      roleLower.includes('customer') ||
      roleLower.includes('member');
    if (isCustomerOrMember) continue;

    if (!isSubAdminOrAdminAccountMatch(acc, refs)) continue;

    const cleanupKey = `${acc.id}:${acc.role || ''}`;
    if (reconciledStaffCleanupIds.has(cleanupKey)) continue;
    reconciledStaffCleanupIds.add(cleanupKey);

    const hasDueLedger =
      (Number(acc.totalDue) || 0) > 0 ||
      (Number(acc.totalCollected) || 0) > 0 ||
      (Array.isArray(acc.transactions) && acc.transactions.length > 0);

    if (!hasDueLedger) {
      workingList = await deleteSingleStaffFromCloud(acc.id, workingList).catch(() => workingList);
    } else if (!isSubAdminOrAdminRoleText(acc)) {
      const matchedRef = refs.find(
        (r) =>
          (r.id && r.id === String(acc.id).trim()) ||
          (r.phoneNorm.length >= 6 && r.phoneNorm === normalizePhoneNumber(acc.phone))
      );
      const nextRole = matchedRef?.role === 'admin' ? 'অ্যাডমিন' : 'সাব-অ্যাডমিন';
      const res = await upsertSingleStaffToCloud(
        {
          ...acc,
          role: nextRole,
          updatedAt: new Date().toISOString()
        },
        workingList
      ).catch(() => null);
      if (res?.updatedList) workingList = res.updatedList;
    }
  }
}
