import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db, safeSetDoc } from './firebase';
import { safeStorage } from './safeStorage';
import type { AttendanceStatus, LeaveType, StaffAttendanceRecord } from '../types';

export const ATTENDANCE_SHEET_CONFIG_DOC = 'attendance_sheet_sync';
export const ATTENDANCE_SHEET_CONFIG_CACHE_KEY = 'protyasha_attendance_sheet_config_v1';
export const ATTENDANCE_SHEET_PENDING_KEY = 'protyasha_attendance_sheet_pending_v1';
export const ATTENDANCE_SHEET_DELETED_KEY = 'protyasha_attendance_sheet_deleted_v1';
export const ATTENDANCE_LOCAL_CACHE_KEY = 'protyasha_staff_attendance';
export const ATTENDANCE_SHEET_CONFIG_EVENT = 'protyasha-attendance-sheet-config-updated';
export const ATTENDANCE_DATA_CHANGED_EVENT = 'protyasha-attendance-data-changed';

export interface AttendanceSheetSyncConfig {
  enabled: boolean;
  scriptUrl: string;
  sheetUrl?: string;
  secretToken?: string;
  lastSyncedAt?: string;
  lastStatus?: 'idle' | 'ok' | 'error';
  lastError?: string;
  totalRecords?: number;
  totalMonths?: number;
  totalStaff?: number;
  readFromSheetOnly?: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface AttendanceSheetPendingOp {
  id: string;
  op: 'upsert' | 'delete';
  record?: StaffAttendanceRecord;
  recordId: string;
  ts: number;
}

export const DEFAULT_ATTENDANCE_SHEET_CONFIG: AttendanceSheetSyncConfig = {
  enabled: false,
  scriptUrl: '',
  sheetUrl: '',
  secretToken: '',
  lastStatus: 'idle',
  readFromSheetOnly: true,
  updatedAt: ''
};

export function isValidAttendanceScriptUrl(url: string): boolean {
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

export function isAttendanceSheetSyncActive(cfg?: AttendanceSheetSyncConfig | null): boolean {
  return Boolean(cfg && cfg.enabled && isValidAttendanceScriptUrl(cfg.scriptUrl));
}

export function isAttendanceSheetFirstReadActive(cfg?: AttendanceSheetSyncConfig | null): boolean {
  const c = cfg || loadLocalAttendanceSheetConfig();
  return isAttendanceSheetSyncActive(c) && c.readFromSheetOnly !== false;
}

export function loadLocalAttendanceSheetConfig(): AttendanceSheetSyncConfig {
  try {
    const raw = safeStorage.getItem(ATTENDANCE_SHEET_CONFIG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          ...DEFAULT_ATTENDANCE_SHEET_CONFIG,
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
  return { ...DEFAULT_ATTENDANCE_SHEET_CONFIG };
}

function saveLocalConfigOnly(cfg: AttendanceSheetSyncConfig): void {
  try {
    safeStorage.setItem(ATTENDANCE_SHEET_CONFIG_CACHE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(ATTENDANCE_SHEET_CONFIG_EVENT, { detail: cfg }));
  } catch {}
}

export async function saveAttendanceSheetConfig(
  patch: Partial<AttendanceSheetSyncConfig>,
  actor?: string
): Promise<{ ok: boolean; savedToCloud: boolean; config: AttendanceSheetSyncConfig; error?: string }> {
  const current = loadLocalAttendanceSheetConfig();
  const merged: AttendanceSheetSyncConfig = {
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

  if (merged.enabled && !isValidAttendanceScriptUrl(merged.scriptUrl)) {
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
    await safeSetDoc(doc(db, 'settings', ATTENDANCE_SHEET_CONFIG_DOC), merged);
    savedToCloud = true;
  } catch (err) {
    console.warn('[AttendanceSheetSync] Could not save config to Firestore (local cache kept):', err);
  }

  return { ok: true, savedToCloud, config: merged };
}

export function subscribeAttendanceSheetConfig(
  onUpdate: (cfg: AttendanceSheetSyncConfig) => void
): () => void {
  onUpdate(loadLocalAttendanceSheetConfig());

  const handleLocalEvent = (e: Event) => {
    const detail = (e as CustomEvent<AttendanceSheetSyncConfig>)?.detail;
    onUpdate(detail || loadLocalAttendanceSheetConfig());
  };
  window.addEventListener(ATTENDANCE_SHEET_CONFIG_EVENT, handleLocalEvent);

  let unsub: (() => void) | null = null;
  try {
    unsub = onSnapshot(
      doc(db, 'settings', ATTENDANCE_SHEET_CONFIG_DOC),
      (snap) => {
        if (!snap.exists()) return;
        const cloud = snap.data() as Partial<AttendanceSheetSyncConfig>;
        if (!cloud || typeof cloud !== 'object') return;
        const local = loadLocalAttendanceSheetConfig();
        const next: AttendanceSheetSyncConfig = {
          ...DEFAULT_ATTENDANCE_SHEET_CONFIG,
          ...local,
          ...cloud,
          enabled: Boolean(cloud.enabled),
          scriptUrl: String(cloud.scriptUrl || '').trim(),
          sheetUrl: String(cloud.sheetUrl || '').trim(),
          secretToken: String(cloud.secretToken || '').trim(),
          readFromSheetOnly: cloud.readFromSheetOnly !== false
        };
        saveLocalConfigOnly(next);
      },
      () => {}
    );
  } catch {}

  return () => {
    window.removeEventListener(ATTENDANCE_SHEET_CONFIG_EVENT, handleLocalEvent);
    if (unsub) {
      try {
        unsub();
      } catch {}
    }
  };
}

async function resolveActiveConfig(override?: AttendanceSheetSyncConfig | null): Promise<AttendanceSheetSyncConfig> {
  if (override) return override;
  const local = loadLocalAttendanceSheetConfig();
  if (local.enabled && isValidAttendanceScriptUrl(local.scriptUrl)) return local;
  try {
    const snap = await getDoc(doc(db, 'settings', ATTENDANCE_SHEET_CONFIG_DOC));
    if (snap.exists()) {
      const cloud = snap.data() as Partial<AttendanceSheetSyncConfig>;
      if (cloud && typeof cloud === 'object') {
        const merged: AttendanceSheetSyncConfig = {
          ...DEFAULT_ATTENDANCE_SHEET_CONFIG,
          ...local,
          ...cloud,
          enabled: Boolean(cloud.enabled),
          scriptUrl: String(cloud.scriptUrl || '').trim(),
          sheetUrl: String(cloud.sheetUrl || '').trim(),
          secretToken: String(cloud.secretToken || '').trim(),
          readFromSheetOnly: cloud.readFromSheetOnly !== false
        };
        saveLocalConfigOnly(merged);
        return merged;
      }
    }
  } catch {}
  return local;
}

// -----------------------------------------------------------------------------
// Tombstone deleted IDs & offline pending queue
// -----------------------------------------------------------------------------
export function loadDeletedAttendanceIds(): Set<string> {
  try {
    const raw = safeStorage.getItem(ATTENDANCE_SHEET_DELETED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map((x) => String(x)));
    }
  } catch {}
  return new Set();
}

function saveDeletedAttendanceIds(ids: Set<string>): void {
  try {
    safeStorage.setItem(ATTENDANCE_SHEET_DELETED_KEY, JSON.stringify(Array.from(ids).slice(-500)));
  } catch {}
}

export function markDeletedAttendanceId(id: string): void {
  const s = loadDeletedAttendanceIds();
  s.add(String(id));
  saveDeletedAttendanceIds(s);
}

export function unmarkDeletedAttendanceId(id: string): void {
  const s = loadDeletedAttendanceIds();
  if (s.delete(String(id))) saveDeletedAttendanceIds(s);
}

function loadPendingOps(): AttendanceSheetPendingOp[] {
  try {
    const raw = safeStorage.getItem(ATTENDANCE_SHEET_PENDING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

function savePendingOps(ops: AttendanceSheetPendingOp[]): void {
  try {
    safeStorage.setItem(ATTENDANCE_SHEET_PENDING_KEY, JSON.stringify(ops.slice(-400)));
  } catch {}
}

function enqueuePendingOp(op: AttendanceSheetPendingOp): void {
  const next = loadPendingOps().filter((p) => String(p.recordId) !== String(op.recordId));
  next.push(op);
  savePendingOps(next);
}

function removePendingOp(recordId: string): void {
  const cleanId = String(recordId || '').trim();
  savePendingOps(loadPendingOps().filter((p) => String(p.recordId) !== cleanId));
}

export function getPendingAttendanceSheetOpsCount(): number {
  return loadPendingOps().length;
}

export function loadCachedAttendanceRecords(): StaffAttendanceRecord[] {
  try {
    const raw = safeStorage.getItem(ATTENDANCE_LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((r) => r && r.id && r.staffId && r.date);
      }
    }
  } catch {}
  return [];
}

// -----------------------------------------------------------------------------
// Record sanitization & normalization
// -----------------------------------------------------------------------------
const VALID_STATUSES: AttendanceStatus[] = ['present', 'absent', 'late', 'leave', 'half_day'];
const VALID_LEAVES: LeaveType[] = ['casual', 'sick', 'emergency', 'unpaid', 'none'];

export function sanitizeAttendanceForSheet(raw: Partial<StaffAttendanceRecord> & { id: string }): StaffAttendanceRecord | null {
  const id = String(raw?.id || '').trim();
  const staffId = String(raw?.staffId || '').trim();
  const date = String(raw?.date || '').trim().slice(0, 10);
  if (!id || !staffId || !date) return null;
  const month = String(raw?.month || date.slice(0, 7)).trim().slice(0, 7);
  const rawStatus = String(raw?.status || 'present').trim() as AttendanceStatus;
  const status: AttendanceStatus = VALID_STATUSES.includes(rawStatus) ? rawStatus : 'present';
  const rawLeave = String(raw?.leaveType || 'none').trim() as LeaveType;
  const leaveType: LeaveType | undefined = VALID_LEAVES.includes(rawLeave) && rawLeave !== 'none' ? rawLeave : undefined;
  const nowIso = new Date().toISOString();

  const out: StaffAttendanceRecord = {
    id,
    staffId,
    staffName: String(raw?.staffName || 'স্টাফ').trim().slice(0, 150),
    date,
    month,
    status,
    updatedAt: String(raw?.updatedAt || nowIso)
  };
  if (raw?.staffRole) out.staffRole = String(raw.staffRole).trim().slice(0, 100);
  if (raw?.checkInTime) out.checkInTime = String(raw.checkInTime).trim().slice(0, 32);
  if (leaveType) out.leaveType = leaveType;
  if (raw?.note) out.note = String(raw.note).trim().slice(0, 500);
  if (raw?.recordedBy) out.recordedBy = String(raw.recordedBy).trim().slice(0, 128);
  if (raw?.createdAt) out.createdAt = String(raw.createdAt).trim();
  return out;
}

// -----------------------------------------------------------------------------
// HTTP helpers (CORS-preflight free POST text/plain for Apps Script Web Apps)
// -----------------------------------------------------------------------------
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 18000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: 'follow',
      signal: controller.signal
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function postAttendanceScript(
  cfg: AttendanceSheetSyncConfig,
  payload: Record<string, any>,
  timeoutMs = 22000
): Promise<{ ok: boolean; json?: any; error?: string }> {
  const url = String(cfg.scriptUrl || '').trim();
  if (!isValidAttendanceScriptUrl(url)) {
    return { ok: false, error: 'সঠিক Apps Script Web App URL নেই' };
  }
  try {
    const body = JSON.stringify({
      ...payload,
      token: cfg.secretToken || ''
    });
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body
      },
      timeoutMs
    );
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: 'Apps Script থেকে সঠিক JSON আসেনি ("Anyone" এক্সেস দিন)' };
    }
    if (!json || !json.ok) {
      return { ok: false, json, error: json?.error || 'শিট আপডেট ব্যর্থ হয়েছে' };
    }
    return { ok: true, json };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'সময় শেষ (Timeout) — আবার চেষ্টা করুন' : err?.message || 'নেটওয়ার্ক সমস্যা'
    };
  }
}

function updateConfigMeta(partial: Partial<AttendanceSheetSyncConfig>): void {
  const cur = loadLocalAttendanceSheetConfig();
  saveLocalConfigOnly({ ...cur, ...partial });
}

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------
export async function testAttendanceSheetConnection(
  scriptUrl: string,
  secretToken?: string
): Promise<{
  ok: boolean;
  message: string;
  totalRecords?: number;
  totalMonths?: number;
  totalStaff?: number;
  error?: string;
}> {
  const url = String(scriptUrl || '').trim();
  if (!isValidAttendanceScriptUrl(url)) {
    return { ok: false, message: 'সঠিক Apps Script Web App URL দিন', error: 'Invalid URL' };
  }
  try {
    const sep = url.includes('?') ? '&' : '?';
    const tokenParam = secretToken ? `&token=${encodeURIComponent(secretToken.trim())}` : '';
    const res = await fetchWithTimeout(`${url}${sep}action=ping${tokenParam}&_t=${Date.now()}`, { method: 'GET' }, 15000);
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}`, error: `HTTP ${res.status}` };
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        message: 'Apps Script থেকে সঠিক JSON আসেনি। Deploy করার সময় "Who has access: Anyone" নির্বাচন করুন।',
        error: 'Invalid JSON'
      };
    }
    if (!json || !json.ok) {
      const msg = json?.error || 'সংযোগ যাচাই ব্যর্থ হয়েছে';
      return { ok: false, message: msg, error: msg };
    }
    const totalRecords = Number(json.totalRecords) || 0;
    const totalMonths = Number(json.totalMonths) || 0;
    const totalStaff = Number(json.totalStaff) || 0;
    return {
      ok: true,
      message: `সংযোগ সফল! শিটে ${totalRecords}টি হাজিরা রেকর্ড (${totalStaff} জন স্টাফ, ${totalMonths} মাস) রয়েছে।`,
      totalRecords,
      totalMonths,
      totalStaff
    };
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'সময় শেষ (Timeout) — আবার চেষ্টা করুন' : err?.message || 'সংযোগ ব্যর্থ';
    return { ok: false, message: msg, error: msg };
  }
}

export async function fetchAttendanceFromSheet(
  cfg?: AttendanceSheetSyncConfig | null
): Promise<{
  ok: boolean;
  records: StaffAttendanceRecord[];
  deletedIds: Set<string>;
  error?: string;
}> {
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isAttendanceSheetSyncActive(activeCfg)) {
    return { ok: false, records: loadCachedAttendanceRecords(), deletedIds: loadDeletedAttendanceIds(), error: 'disabled' };
  }

  try {
    const base = activeCfg.scriptUrl.trim();
    const sep = base.includes('?') ? '&' : '?';
    const tokenParam = activeCfg.secretToken ? `&token=${encodeURIComponent(activeCfg.secretToken)}` : '';
    const res = await fetchWithTimeout(
      `${base}${sep}action=list_attendance&includeDeleted=1${tokenParam}&_t=${Date.now()}`,
      { method: 'GET' },
      20000
    );
    if (!res.ok) {
      return { ok: false, records: loadCachedAttendanceRecords(), deletedIds: loadDeletedAttendanceIds(), error: `HTTP ${res.status}` };
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        records: loadCachedAttendanceRecords(),
        deletedIds: loadDeletedAttendanceIds(),
        error: 'Apps Script থেকে সঠিক JSON আসেনি ("Anyone" এক্সেস দিন)'
      };
    }
    if (!json || !json.ok || !Array.isArray(json.rows)) {
      return {
        ok: false,
        records: loadCachedAttendanceRecords(),
        deletedIds: loadDeletedAttendanceIds(),
        error: json?.error || 'শিট থেকে হাজিরা পড়া যায়নি'
      };
    }

    const deletedIds = loadDeletedAttendanceIds();
    const records: StaffAttendanceRecord[] = [];
    for (const row of json.rows) {
      if (!row || !row.id) continue;
      if (row.isDeleted) {
        deletedIds.add(String(row.id));
        continue;
      }
      const clean = sanitizeAttendanceForSheet(row);
      if (clean) {
        records.push(clean);
      }
    }
    saveDeletedAttendanceIds(deletedIds);

    // Keep any locally queued pending upserts/deletes overlaid so nothing vanishes while offline
    const pendingOps = loadPendingOps();
    const mergedMap = new Map<string, StaffAttendanceRecord>();
    records.forEach((r) => {
      if (!deletedIds.has(String(r.id))) mergedMap.set(String(r.id), r);
    });
    pendingOps.forEach((op) => {
      if (op.op === 'delete') {
        mergedMap.delete(String(op.recordId));
      } else if (op.op === 'upsert' && op.record) {
        const clean = sanitizeAttendanceForSheet(op.record);
        if (clean) mergedMap.set(String(clean.id), clean);
      }
    });

    const finalList = Array.from(mergedMap.values()).sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || '')) ||
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );

    const months = new Set(finalList.map((r) => r.month));
    const staffSet = new Set(finalList.map((r) => r.staffId));
    updateConfigMeta({
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      totalRecords: finalList.length,
      totalMonths: months.size,
      totalStaff: staffSet.size
    });

    return { ok: true, records: finalList, deletedIds };
  } catch (err: any) {
    return {
      ok: false,
      records: loadCachedAttendanceRecords(),
      deletedIds: loadDeletedAttendanceIds(),
      error: err?.name === 'AbortError' ? 'সময় শেষ (Timeout)' : err?.message || 'শিট থেকে আনা ব্যর্থ'
    };
  }
}

export async function upsertAttendanceToSheet(
  record: StaffAttendanceRecord,
  cfg?: AttendanceSheetSyncConfig | null
): Promise<{ ok: boolean; skipped?: boolean; queued?: boolean; error?: string }> {
  const clean = sanitizeAttendanceForSheet(record);
  if (!clean) return { ok: false, error: 'অবৈধ হাজিরা রেকর্ড' };
  unmarkDeletedAttendanceId(clean.id);

  const activeCfg = await resolveActiveConfig(cfg);
  if (!isAttendanceSheetSyncActive(activeCfg)) {
    return { ok: false, skipped: true };
  }

  const res = await postAttendanceScript(activeCfg, {
    action: 'upsert_attendance',
    record: clean
  });

  if (res.ok) {
    removePendingOp(clean.id);
    updateConfigMeta({
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      ...(typeof res.json?.totalRecords === 'number' ? { totalRecords: res.json.totalRecords } : {}),
      ...(typeof res.json?.totalMonths === 'number' ? { totalMonths: res.json.totalMonths } : {}),
      ...(typeof res.json?.totalStaff === 'number' ? { totalStaff: res.json.totalStaff } : {})
    });
    return { ok: true };
  }

  enqueuePendingOp({ id: `${clean.id}_${Date.now()}`, op: 'upsert', record: clean, recordId: clean.id, ts: Date.now() });
  updateConfigMeta({ lastStatus: 'error', lastError: res.error || 'সিঙ্ক ব্যর্থ' });
  return { ok: false, queued: true, error: res.error };
}

export async function bulkUpsertAttendanceToSheet(
  records: StaffAttendanceRecord[],
  cfg?: AttendanceSheetSyncConfig | null
): Promise<{
  ok: boolean;
  skipped?: boolean;
  queued?: boolean;
  added?: number;
  updated?: number;
  totalRecords?: number;
  totalMonths?: number;
  totalStaff?: number;
  error?: string;
}> {
  const cleaned = (records || [])
    .map((r) => sanitizeAttendanceForSheet(r))
    .filter((r): r is StaffAttendanceRecord => Boolean(r));
  if (cleaned.length === 0) return { ok: true, skipped: true, totalRecords: 0 };

  cleaned.forEach((r) => unmarkDeletedAttendanceId(r.id));

  const activeCfg = await resolveActiveConfig(cfg);
  if (!isAttendanceSheetSyncActive(activeCfg)) {
    return { ok: false, skipped: true };
  }

  const res = await postAttendanceScript(
    activeCfg,
    {
      action: 'bulk_upsert_attendance',
      records: cleaned
    },
    30000
  );

  if (res.ok) {
    cleaned.forEach((r) => removePendingOp(r.id));
    updateConfigMeta({
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      ...(typeof res.json?.totalRecords === 'number' ? { totalRecords: res.json.totalRecords } : {}),
      ...(typeof res.json?.totalMonths === 'number' ? { totalMonths: res.json.totalMonths } : {}),
      ...(typeof res.json?.totalStaff === 'number' ? { totalStaff: res.json.totalStaff } : {})
    });
    return {
      ok: true,
      added: Number(res.json?.added) || 0,
      updated: Number(res.json?.updated) || 0,
      totalRecords: Number(res.json?.totalRecords) || cleaned.length,
      totalMonths: Number(res.json?.totalMonths) || 0,
      totalStaff: Number(res.json?.totalStaff) || 0
    };
  }

  cleaned.forEach((r) =>
    enqueuePendingOp({ id: `${r.id}_${Date.now()}`, op: 'upsert', record: r, recordId: r.id, ts: Date.now() })
  );
  updateConfigMeta({ lastStatus: 'error', lastError: res.error || 'সিঙ্ক ব্যর্থ' });
  return { ok: false, queued: true, error: res.error };
}

export async function deleteAttendanceInSheet(
  recordId: string,
  cfg?: AttendanceSheetSyncConfig | null
): Promise<{ ok: boolean; skipped?: boolean; queued?: boolean; error?: string }> {
  const cleanId = String(recordId || '').trim();
  if (!cleanId) return { ok: false, error: 'Invalid record ID' };
  markDeletedAttendanceId(cleanId);

  const activeCfg = await resolveActiveConfig(cfg);
  if (!isAttendanceSheetSyncActive(activeCfg)) {
    return { ok: false, skipped: true };
  }

  const res = await postAttendanceScript(activeCfg, {
    action: 'delete_attendance',
    recordId: cleanId
  });

  if (res.ok) {
    removePendingOp(cleanId);
    updateConfigMeta({
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      ...(typeof res.json?.totalRecords === 'number' ? { totalRecords: res.json.totalRecords } : {}),
      ...(typeof res.json?.totalMonths === 'number' ? { totalMonths: res.json.totalMonths } : {}),
      ...(typeof res.json?.totalStaff === 'number' ? { totalStaff: res.json.totalStaff } : {})
    });
    return { ok: true };
  }

  enqueuePendingOp({ id: `del_${cleanId}_${Date.now()}`, op: 'delete', recordId: cleanId, ts: Date.now() });
  updateConfigMeta({ lastStatus: 'error', lastError: res.error || 'ডিলিট সিঙ্ক ব্যর্থ' });
  return { ok: false, queued: true, error: res.error };
}

export async function flushPendingAttendanceSheetOps(
  cfg?: AttendanceSheetSyncConfig | null
): Promise<{ flushed: number; remaining: number }> {
  const ops = loadPendingOps();
  if (ops.length === 0) return { flushed: 0, remaining: 0 };
  const activeCfg = await resolveActiveConfig(cfg);
  if (!isAttendanceSheetSyncActive(activeCfg)) return { flushed: 0, remaining: ops.length };

  let flushed = 0;
  const upserts = ops.filter((o) => o.op === 'upsert' && o.record).map((o) => o.record!);
  if (upserts.length > 0) {
    const res = await bulkUpsertAttendanceToSheet(upserts, activeCfg);
    if (res.ok) flushed += upserts.length;
  }
  const deletes = ops.filter((o) => o.op === 'delete');
  for (const d of deletes) {
    const res = await deleteAttendanceInSheet(d.recordId, activeCfg);
    if (res.ok) flushed += 1;
  }
  return { flushed, remaining: loadPendingOps().length };
}

// -----------------------------------------------------------------------------
// Google Apps Script Generator (Master Tab + Monthly Summary + Monthly Tabs)
// -----------------------------------------------------------------------------
export function generateAttendanceAppsScriptCode(secretToken?: string): string {
  const safeToken = String(secretToken || '').replace(/['"\\]/g, '').trim();
  return `/**
 * প্রত্যাশা পোর্টাল — স্টাফ হাজিরা ও ছুটি Google Sheet Auto Sync
 * ট্যাবসমূহ:
 *   1) "মাসিক সারসংক্ষেপ" — প্রতি স্টাফের মাসভিত্তিক উপস্থিত, লেট, অর্ধ-দিন, ছুটি, অনুপস্থিত ও উপস্থিতির হার
 *   2) "হাজিরা রেকর্ড"    — Firebase 'staff_attendance'-এর হুবহু কপি (কোনো ডাবল এন্ট্রি হবে না)
 *   3) প্রতিটি মাসের জন্য আলাদা ট্যাব (যেমন: 2026-12) — সহজে মাসভিত্তিক দেখার ও প্রিন্টের জন্য
 *
 * সেটআপ:
 *   Extensions -> Apps Script -> এই কোড পেস্ট করে Save করুন
 *   Deploy -> New deployment -> Web app
 *   Execute as: Me | Who has access: Anyone -> Deploy -> URL কপি করে অ্যাপে দিন
 */

var SECRET_TOKEN = '${safeToken}';
var MASTER_SHEET = 'হাজিরা রেকর্ড';
var SUMMARY_SHEET = 'মাসিক সারসংক্ষেপ';

var HEADERS = [
  'ID', 'Staff ID', 'স্টাফের নাম', 'পদবি', 'তারিখ', 'মাস',
  'স্ট্যাটাস', 'স্ট্যাটাস (বাংলা)', 'চেক-ইন সময়', 'ছুটির ধরন',
  'নোট', 'এন্ট্রিকারী', 'তৈরি সময়', 'আপডেট সময়', 'isDeleted'
];

var STATUS_BN = {
  present: 'উপস্থিত',
  late: 'লেট',
  half_day: 'অর্ধ-দিন',
  leave: 'ছুটি',
  absent: 'অনুপস্থিত'
};

var LEAVE_BN = {
  casual: 'নৈমিত্তিক ছুটি',
  sick: 'অসুস্থতার ছুটি',
  emergency: 'জরুরি ছুটি',
  unpaid: 'বিনা বেতনে ছুটি',
  none: ''
};

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  if (!SECRET_TOKEN) return true;
  return String(token || '').trim() === SECRET_TOKEN;
}

function getOrCreateSheet(ss, name, headerRow, headerBg) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0 && headerRow && headerRow.length) {
    sheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]);
    sheet.getRange(1, 1, 1, headerRow.length)
      .setFontWeight('bold')
      .setBackground(headerBg || '#0f766e')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function normalizeDateStr(v) {
  if (!v) return '';
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Asia/Dhaka', 'yyyy-MM-dd');
  }
  return String(v).trim().slice(0, 10);
}

function normalizeMonthStr(v, dateStr) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Asia/Dhaka', 'yyyy-MM');
  }
  var s = String(v || '').trim().slice(0, 7);
  if (/^\\d{4}-\\d{2}$/.test(s)) return s;
  return dateStr ? String(dateStr).slice(0, 7) : '';
}

function recordToRow(rec) {
  var dateStr = normalizeDateStr(rec.date);
  var monthStr = normalizeMonthStr(rec.month, dateStr);
  var st = String(rec.status || 'present').trim();
  var lv = String(rec.leaveType || '').trim();
  var nowIso = new Date().toISOString();
  return [
    String(rec.id || '').trim(),
    String(rec.staffId || '').trim(),
    String(rec.staffName || '').trim(),
    String(rec.staffRole || '').trim(),
    dateStr,
    monthStr,
    st,
    STATUS_BN[st] || st,
    String(rec.checkInTime || '').trim(),
    lv,
    String(rec.note || '').trim(),
    String(rec.recordedBy || '').trim(),
    String(rec.createdAt || nowIso),
    String(rec.updatedAt || nowIso),
    rec.isDeleted ? 'TRUE' : 'FALSE'
  ];
}

function rowToRecord(r) {
  var dateStr = normalizeDateStr(r[4]);
  var monthStr = normalizeMonthStr(r[5], dateStr);
  var isDel = String(r[14] || '').toUpperCase() === 'TRUE';
  var out = {
    id: String(r[0] || '').trim(),
    staffId: String(r[1] || '').trim(),
    staffName: String(r[2] || '').trim(),
    staffRole: String(r[3] || '').trim(),
    date: dateStr,
    month: monthStr,
    status: String(r[6] || 'present').trim(),
    checkInTime: String(r[8] || '').trim(),
    note: String(r[10] || '').trim(),
    recordedBy: String(r[11] || '').trim(),
    createdAt: String(r[12] || ''),
    updatedAt: String(r[13] || ''),
    isDeleted: isDel
  };
  var lv = String(r[9] || '').trim();
  if (lv && lv !== 'none') out.leaveType = lv;
  return out;
}

function readAllRecords(ss, includeDeleted) {
  var sheet = getOrCreateSheet(ss, MASTER_SHEET, HEADERS, '#0f766e');
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  var vals = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var rec = rowToRecord(vals[i]);
    if (!rec.id) continue;
    if (!includeDeleted && rec.isDeleted) continue;
    out.push(rec);
  }
  return out;
}

function rebuildMonthAndSummaryTabs(ss, allActiveRecords, touchedMonths) {
  // 1) Rebuild Monthly Summary Tab
  var sumHeaders = [
    'মাস', 'স্টাফের নাম', 'Staff ID', 'পদবি',
    'উপস্থিত', 'লেট', 'অর্ধ-দিন', 'ছুটি', 'অনুপস্থিত',
    'মোট এন্ট্রি', 'উপস্থিতির হার (%)', 'সর্বশেষ আপডেট'
  ];
  var sumSheet = getOrCreateSheet(ss, SUMMARY_SHEET, sumHeaders, '#1e293b');
  var agg = {};
  var monthSet = {};
  var staffSet = {};

  for (var i = 0; i < allActiveRecords.length; i++) {
    var r = allActiveRecords[i];
    if (!r.month || !r.staffId) continue;
    monthSet[r.month] = true;
    staffSet[r.staffId] = true;
    var key = r.month + '__' + r.staffId;
    if (!agg[key]) {
      agg[key] = {
        month: r.month,
        staffName: r.staffName,
        staffId: r.staffId,
        staffRole: r.staffRole || '',
        present: 0, late: 0, half_day: 0, leave: 0, absent: 0,
        total: 0, updatedAt: r.updatedAt || ''
      };
    }
    var a = agg[key];
    if (r.staffName) a.staffName = r.staffName;
    if (r.staffRole) a.staffRole = r.staffRole;
    if (r.status === 'present') a.present++;
    else if (r.status === 'late') a.late++;
    else if (r.status === 'half_day') a.half_day++;
    else if (r.status === 'leave') a.leave++;
    else if (r.status === 'absent') a.absent++;
    a.total++;
    if (String(r.updatedAt || '') > String(a.updatedAt || '')) a.updatedAt = r.updatedAt;
  }

  var sumRows = Object.keys(agg).sort().reverse().map(function (k) {
    var a = agg[k];
    var effectivePresent = a.present + a.late + (a.half_day * 0.5);
    var rate = a.total > 0 ? Math.round((effectivePresent / a.total) * 1000) / 10 : 0;
    return [
      a.month, a.staffName, a.staffId, a.staffRole,
      a.present, a.late, a.half_day, a.leave, a.absent,
      a.total, rate + '%', a.updatedAt
    ];
  });

  if (sumSheet.getLastRow() > 1) {
    sumSheet.getRange(2, 1, sumSheet.getLastRow() - 1, sumHeaders.length).clearContent();
  }
  if (sumRows.length > 0) {
    sumSheet.getRange(2, 1, sumRows.length, sumHeaders.length).setValues(sumRows);
  }

  // 2) Rebuild touched Monthly Tabs (e.g. "2026-12")
  var mHeaders = ['তারিখ', 'স্টাফের নাম', 'পদবি', 'স্ট্যাটাস', 'চেক-ইন সময়', 'ছুটির ধরন', 'নোট', 'এন্ট্রিকারী', 'আপডেট সময়', 'ID'];
  var monthsToBuild = touchedMonths && Object.keys(touchedMonths).length > 0 ? touchedMonths : monthSet;
  Object.keys(monthsToBuild).forEach(function (m) {
    if (!/^\\d{4}-\\d{2}$/.test(m)) return;
    var mSheet = getOrCreateSheet(ss, m, mHeaders, '#0d9488');
    var mRows = allActiveRecords
      .filter(function (r) { return r.month === m; })
      .sort(function (a, b) {
        return String(b.date).localeCompare(String(a.date)) || String(a.staffName).localeCompare(String(b.staffName));
      })
      .map(function (r) {
        return [
          r.date,
          r.staffName,
          r.staffRole || '',
          STATUS_BN[r.status] || r.status,
          r.checkInTime || '',
          LEAVE_BN[r.leaveType || 'none'] || '',
          r.note || '',
          r.recordedBy || '',
          r.updatedAt || '',
          r.id
        ];
      });
    if (mSheet.getLastRow() > 1) {
      mSheet.getRange(2, 1, mSheet.getLastRow() - 1, mHeaders.length).clearContent();
    }
    if (mRows.length > 0) {
      mSheet.getRange(2, 1, mRows.length, mHeaders.length).setValues(mRows);
    }
  });

  return {
    totalRecords: allActiveRecords.length,
    totalMonths: Object.keys(monthSet).length,
    totalStaff: Object.keys(staffSet).length
  };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (!checkToken(params.token)) return jsonOut({ ok: false, error: 'ভুল সিক্রেট টোকেন' });
    var action = String(params.action || 'ping').trim();
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'ping') {
      var active = readAllRecords(ss, false);
      var mSet = {}, sSet = {};
      active.forEach(function (r) {
        if (r.month) mSet[r.month] = true;
        if (r.staffId) sSet[r.staffId] = true;
      });
      return jsonOut({
        ok: true,
        totalRecords: active.length,
        totalMonths: Object.keys(mSet).length,
        totalStaff: Object.keys(sSet).length
      });
    }

    if (action === 'list_attendance') {
      var includeDeleted = String(params.includeDeleted || '') === '1';
      var rows = readAllRecords(ss, includeDeleted);
      return jsonOut({ ok: true, rows: rows });
    }

    return jsonOut({ ok: false, error: 'অজানা action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!checkToken(body.token)) return jsonOut({ ok: false, error: 'ভুল সিক্রেট টোকেন' });
    var action = String(body.action || '').trim();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var master = getOrCreateSheet(ss, MASTER_SHEET, HEADERS, '#0f766e');

    if (action === 'upsert_attendance' || action === 'bulk_upsert_attendance') {
      var list = action === 'upsert_attendance' ? (body.record ? [body.record] : []) : (Array.isArray(body.records) ? body.records : []);
      var existing = readAllRecords(ss, true);
      var indexById = {};
      for (var i = 0; i < existing.length; i++) indexById[existing[i].id] = i;

      var added = 0, updated = 0;
      var touchedMonths = {};
      for (var j = 0; j < list.length; j++) {
        var incoming = list[j];
        if (!incoming || !incoming.id || !incoming.staffId || !incoming.date) continue;
        var id = String(incoming.id).trim();
        var cleanRec = rowToRecord(recordToRow(Object.assign({}, incoming, { id: id, isDeleted: false })));
        if (cleanRec.month) touchedMonths[cleanRec.month] = true;
        if (indexById[id] !== undefined) {
          var prev = existing[indexById[id]];
          if (prev.month) touchedMonths[prev.month] = true;
          existing[indexById[id]] = cleanRec;
          updated++;
        } else {
          indexById[id] = existing.length;
          existing.push(cleanRec);
          added++;
        }
      }

      var allRows = existing.map(recordToRow);
      if (master.getLastRow() > 1) {
        master.getRange(2, 1, master.getLastRow() - 1, HEADERS.length).clearContent();
      }
      if (allRows.length > 0) {
        master.getRange(2, 1, allRows.length, HEADERS.length).setValues(allRows);
      }

      var activeRecords = existing.filter(function (r) { return !r.isDeleted; });
      var stats = rebuildMonthAndSummaryTabs(ss, activeRecords, touchedMonths);
      return jsonOut(Object.assign({ ok: true, added: added, updated: updated }, stats));
    }

    if (action === 'delete_attendance') {
      var recordId = String(body.recordId || '').trim();
      if (!recordId) return jsonOut({ ok: false, error: 'recordId পাওয়া যায়নি' });
      var all = readAllRecords(ss, true);
      var touched = {};
      for (var k = 0; k < all.length; k++) {
        if (all[k].id === recordId) {
          all[k].isDeleted = true;
          all[k].updatedAt = new Date().toISOString();
          if (all[k].month) touched[all[k].month] = true;
        }
      }
      var nextRows = all.map(recordToRow);
      if (master.getLastRow() > 1) {
        master.getRange(2, 1, master.getLastRow() - 1, HEADERS.length).clearContent();
      }
      if (nextRows.length > 0) {
        master.getRange(2, 1, nextRows.length, HEADERS.length).setValues(nextRows);
      }
      var activeAfter = all.filter(function (r) { return !r.isDeleted; });
      var delStats = rebuildMonthAndSummaryTabs(ss, activeAfter, touched);
      return jsonOut(Object.assign({ ok: true }, delStats));
    }

    return jsonOut({ ok: false, error: 'অজানা action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
`;
}
