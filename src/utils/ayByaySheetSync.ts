import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { staffDb, safeSetDoc } from './firebase';
import { safeStorage } from './safeStorage';
import type { Transaction, InventoryItem, InventoryLog } from '../portals/ayByay/types';

export const AY_BYAY_SHEET_CONFIG_DOC = 'ay_byay_sheet_sync';
export const AY_BYAY_SHEET_CONFIG_CACHE_KEY = 'protyasha_ay_byay_sheet_config_v1';
export const AY_BYAY_SHEET_PENDING_KEY = 'protyasha_ay_byay_sheet_pending_v1';
export const AY_BYAY_SHEET_DELETED_KEY = 'protyasha_ay_byay_sheet_deleted_v1';
export const AY_BYAY_SHEET_TX_CACHE_KEY = 'protyasha_ay_byay_sheet_tx_cache_v1';
export const AY_BYAY_FALLBACK_TX_KEY = 'protyasha_ay_byay_fallback_tx_v1';
export const AY_BYAY_SHEET_CONFIG_EVENT = 'protyasha-aybyay-sheet-config-updated';

// Inventory Sheet caches & tombstones
export const INV_SHEET_ITEMS_CACHE_KEY = 'protyasha_inv_sheet_items_cache_v1';
export const INV_SHEET_LOGS_CACHE_KEY = 'protyasha_inv_sheet_logs_cache_v1';
export const INV_SHEET_DELETED_ITEMS_KEY = 'protyasha_inv_sheet_del_items_v1';
export const INV_SHEET_DELETED_LOGS_KEY = 'protyasha_inv_sheet_del_logs_v1';
export const INV_FALLBACK_ITEMS_KEY = 'protyasha_inv_fallback_items_v1';
export const INV_FALLBACK_LOGS_KEY = 'protyasha_inv_fallback_logs_v1';

export interface AyByaySheetSyncConfig {
  enabled: boolean;
  scriptUrl: string;
  sheetUrl?: string;
  secretToken?: string;
  lastSyncedAt?: string;
  lastStatus?: 'idle' | 'ok' | 'error';
  lastError?: string;
  totalSheetRows?: number;
  // Inventory / Material Stock Google Sheet settings
  inventoryEnabled?: boolean;
  useSeparateInventorySheet?: boolean;
  inventoryScriptUrl?: string;
  inventorySheetUrl?: string;
  inventorySecretToken?: string;
  inventoryLastSyncedAt?: string;
  totalInventoryRows?: number;
  totalInventoryLogRows?: number;
  readFromSheetOnly?: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface SheetPendingOp {
  id: string;
  op: 'upsert' | 'delete';
  entity?: 'tx' | 'inventory_item' | 'inventory_log';
  tx?: Transaction;
  item?: InventoryItem;
  log?: InventoryLog;
  ts: number;
}

export const DEFAULT_AY_BYAY_SHEET_CONFIG: AyByaySheetSyncConfig = {
  enabled: false,
  scriptUrl: '',
  sheetUrl: '',
  secretToken: '',
  lastStatus: 'idle',
  inventoryEnabled: true,
  useSeparateInventorySheet: false,
  inventoryScriptUrl: '',
  inventorySheetUrl: '',
  inventorySecretToken: '',
  readFromSheetOnly: true,
  updatedAt: ''
};

export function isValidAppsScriptUrl(url: string): boolean {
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

export function isSheetSyncActive(cfg?: AyByaySheetSyncConfig | null): boolean {
  return Boolean(cfg && cfg.enabled && isValidAppsScriptUrl(cfg.scriptUrl));
}

export interface ResolvedInventorySheetTarget {
  active: boolean;
  scriptUrl: string;
  secretToken: string;
  sheetUrl: string;
  isSeparate: boolean;
}

export function resolveInventorySheetTarget(cfg?: AyByaySheetSyncConfig | null): ResolvedInventorySheetTarget {
  if (!cfg || cfg.inventoryEnabled === false) {
    return { active: false, scriptUrl: '', secretToken: '', sheetUrl: '', isSeparate: false };
  }
  const separate = Boolean(cfg.useSeparateInventorySheet && String(cfg.inventoryScriptUrl || '').trim());
  if (separate) {
    const url = String(cfg.inventoryScriptUrl || '').trim();
    return {
      active: isValidAppsScriptUrl(url),
      scriptUrl: url,
      secretToken: String(cfg.inventorySecretToken || '').trim(),
      sheetUrl: String(cfg.inventorySheetUrl || '').trim(),
      isSeparate: true
    };
  }
  if (cfg.enabled && isValidAppsScriptUrl(cfg.scriptUrl)) {
    return {
      active: true,
      scriptUrl: String(cfg.scriptUrl || '').trim(),
      secretToken: String(cfg.secretToken || '').trim(),
      sheetUrl: String(cfg.sheetUrl || '').trim(),
      isSeparate: false
    };
  }
  return { active: false, scriptUrl: '', secretToken: '', sheetUrl: '', isSeparate: false };
}

export function isInventorySheetSyncActive(cfg?: AyByaySheetSyncConfig | null): boolean {
  return resolveInventorySheetTarget(cfg).active;
}

export function isTxSheetFirstReadActive(cfg?: AyByaySheetSyncConfig | null): boolean {
  const c = cfg || loadLocalAyByaySheetConfig();
  return isSheetSyncActive(c) && c.readFromSheetOnly !== false;
}

export function isInventorySheetFirstReadActive(cfg?: AyByaySheetSyncConfig | null): boolean {
  const c = cfg || loadLocalAyByaySheetConfig();
  return isInventorySheetSyncActive(c) && c.readFromSheetOnly !== false;
}

export function loadLocalAyByaySheetConfig(): AyByaySheetSyncConfig {
  try {
    const raw = safeStorage.getItem(AY_BYAY_SHEET_CONFIG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          ...DEFAULT_AY_BYAY_SHEET_CONFIG,
          ...parsed,
          enabled: Boolean(parsed.enabled),
          scriptUrl: String(parsed.scriptUrl || '').trim(),
          sheetUrl: String(parsed.sheetUrl || '').trim(),
          secretToken: String(parsed.secretToken || '').trim(),
          inventoryEnabled: parsed.inventoryEnabled !== false,
          useSeparateInventorySheet: Boolean(parsed.useSeparateInventorySheet),
          inventoryScriptUrl: String(parsed.inventoryScriptUrl || '').trim(),
          inventorySheetUrl: String(parsed.inventorySheetUrl || '').trim(),
          inventorySecretToken: String(parsed.inventorySecretToken || '').trim(),
          readFromSheetOnly: parsed.readFromSheetOnly !== false
        };
      }
    }
  } catch {}
  return { ...DEFAULT_AY_BYAY_SHEET_CONFIG };
}

function saveLocalConfigOnly(cfg: AyByaySheetSyncConfig): void {
  try {
    safeStorage.setItem(AY_BYAY_SHEET_CONFIG_CACHE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(AY_BYAY_SHEET_CONFIG_EVENT, { detail: cfg }));
  } catch {}
}

export async function saveAyByaySheetConfig(
  patch: Partial<AyByaySheetSyncConfig>,
  actor?: string
): Promise<{ ok: boolean; savedToCloud: boolean; config: AyByaySheetSyncConfig; error?: string }> {
  const current = loadLocalAyByaySheetConfig();
  const merged: AyByaySheetSyncConfig = {
    ...current,
    ...patch,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    scriptUrl: String(patch.scriptUrl !== undefined ? patch.scriptUrl : current.scriptUrl || '').trim(),
    sheetUrl: String(patch.sheetUrl !== undefined ? patch.sheetUrl : current.sheetUrl || '').trim(),
    secretToken: String(patch.secretToken !== undefined ? patch.secretToken : current.secretToken || '').trim(),
    inventoryEnabled: patch.inventoryEnabled !== undefined ? Boolean(patch.inventoryEnabled) : current.inventoryEnabled !== false,
    useSeparateInventorySheet:
      patch.useSeparateInventorySheet !== undefined
        ? Boolean(patch.useSeparateInventorySheet)
        : Boolean(current.useSeparateInventorySheet),
    inventoryScriptUrl: String(
      patch.inventoryScriptUrl !== undefined ? patch.inventoryScriptUrl : current.inventoryScriptUrl || ''
    ).trim(),
    inventorySheetUrl: String(
      patch.inventorySheetUrl !== undefined ? patch.inventorySheetUrl : current.inventorySheetUrl || ''
    ).trim(),
    inventorySecretToken: String(
      patch.inventorySecretToken !== undefined ? patch.inventorySecretToken : current.inventorySecretToken || ''
    ).trim(),
    readFromSheetOnly:
      patch.readFromSheetOnly !== undefined
        ? Boolean(patch.readFromSheetOnly)
        : current.readFromSheetOnly !== false,
    updatedAt: new Date().toISOString(),
    updatedBy: actor || current.updatedBy || 'admin'
  };

  if (merged.enabled && !isValidAppsScriptUrl(merged.scriptUrl)) {
    return {
      ok: false,
      savedToCloud: false,
      config: current,
      error: 'আয়-ব্যয়ের জন্য সঠিক Google Apps Script Web App URL দিন (https://script.google.com/macros/s/.../exec)'
    };
  }
  if (
    merged.inventoryEnabled &&
    merged.useSeparateInventorySheet &&
    !isValidAppsScriptUrl(merged.inventoryScriptUrl || '')
  ) {
    return {
      ok: false,
      savedToCloud: false,
      config: current,
      error: 'মালামাল স্টকের জন্য সঠিক আলাদা Google Apps Script Web App URL দিন'
    };
  }

  saveLocalConfigOnly(merged);

  let savedToCloud = false;
  try {
    await safeSetDoc(doc(staffDb, 'settings', AY_BYAY_SHEET_CONFIG_DOC), merged);
    savedToCloud = true;
  } catch (err) {
    console.warn('[AyByaySheetSync] Could not save config to Firestore (local cache kept):', err);
  }

  return { ok: true, savedToCloud, config: merged };
}

export function subscribeAyByaySheetConfig(
  onUpdate: (cfg: AyByaySheetSyncConfig) => void
): () => void {
  onUpdate(loadLocalAyByaySheetConfig());

  const handleLocalEvent = (e: Event) => {
    const detail = (e as CustomEvent<AyByaySheetSyncConfig>)?.detail;
    if (detail) {
      onUpdate(detail);
    } else {
      onUpdate(loadLocalAyByaySheetConfig());
    }
  };
  window.addEventListener(AY_BYAY_SHEET_CONFIG_EVENT, handleLocalEvent);

  let unsub: (() => void) | null = null;
  try {
    unsub = onSnapshot(
      doc(staffDb, 'settings', AY_BYAY_SHEET_CONFIG_DOC),
      (snap) => {
        if (!snap.exists()) return;
        const cloud = snap.data() as Partial<AyByaySheetSyncConfig>;
        if (!cloud || typeof cloud !== 'object') return;
        const local = loadLocalAyByaySheetConfig();
        const next: AyByaySheetSyncConfig = {
          ...DEFAULT_AY_BYAY_SHEET_CONFIG,
          ...local,
          ...cloud,
          enabled: Boolean(cloud.enabled),
          scriptUrl: String(cloud.scriptUrl || '').trim(),
          sheetUrl: String(cloud.sheetUrl || '').trim(),
          secretToken: String(cloud.secretToken || '').trim(),
          inventoryEnabled: cloud.inventoryEnabled !== false,
          useSeparateInventorySheet: Boolean(cloud.useSeparateInventorySheet),
          inventoryScriptUrl: String(cloud.inventoryScriptUrl || '').trim(),
          inventorySheetUrl: String(cloud.inventorySheetUrl || '').trim(),
          inventorySecretToken: String(cloud.inventorySecretToken || '').trim()
        };
        try {
          safeStorage.setItem(AY_BYAY_SHEET_CONFIG_CACHE_KEY, JSON.stringify(next));
        } catch {}
        onUpdate(next);
      },
      () => {
        // Keep using cached local config when offline or quota exhausted
      }
    );
  } catch {}

  return () => {
    window.removeEventListener(AY_BYAY_SHEET_CONFIG_EVENT, handleLocalEvent);
    if (unsub) unsub();
  };
}

export async function resolveActiveSheetConfig(
  provided?: AyByaySheetSyncConfig | null
): Promise<AyByaySheetSyncConfig> {
  if (provided && (provided.scriptUrl || provided.inventoryScriptUrl)) return provided;
  const local = loadLocalAyByaySheetConfig();
  if (local.scriptUrl || local.inventoryScriptUrl) return local;
  try {
    const snap = await getDoc(doc(staffDb, 'settings', AY_BYAY_SHEET_CONFIG_DOC));
    if (snap.exists()) {
      const data = snap.data() as AyByaySheetSyncConfig;
      if (data && (data.scriptUrl || data.inventoryScriptUrl)) {
        saveLocalConfigOnly({ ...DEFAULT_AY_BYAY_SHEET_CONFIG, ...data });
        return { ...DEFAULT_AY_BYAY_SHEET_CONFIG, ...data };
      }
    }
  } catch {}
  return local;
}

// -----------------------------------------------------------------------------
// Pending queue helpers
// -----------------------------------------------------------------------------
function loadPendingOps(): SheetPendingOp[] {
  try {
    const raw = safeStorage.getItem(AY_BYAY_SHEET_PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingOps(ops: SheetPendingOp[]): void {
  try {
    safeStorage.setItem(AY_BYAY_SHEET_PENDING_KEY, JSON.stringify(ops.slice(-300)));
  } catch {}
}

export function getSheetPendingCount(): number {
  return loadPendingOps().length;
}

function enqueuePendingOp(op: SheetPendingOp): void {
  const ent = op.entity || 'tx';
  const existing = loadPendingOps().filter((item) => !((item.entity || 'tx') === ent && item.id === op.id));
  existing.push({ ...op, entity: ent });
  savePendingOps(existing);
}

function removePendingOp(id: string, entity: 'tx' | 'inventory_item' | 'inventory_log' = 'tx'): void {
  const filtered = loadPendingOps().filter((item) => !((item.entity || 'tx') === entity && item.id === id));
  savePendingOps(filtered);
}

// -----------------------------------------------------------------------------
// Generic local set / cache helpers
// -----------------------------------------------------------------------------
function loadIdSet(key: string): Set<string> {
  try {
    const raw = safeStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) return new Set(parsed.map(String));
  } catch {}
  return new Set();
}

function saveIdSet(key: string, ids: Set<string>): void {
  try {
    safeStorage.setItem(key, JSON.stringify(Array.from(ids).slice(-1200)));
  } catch {}
}

function loadRecordMap<T>(key: string): Record<string, T> {
  try {
    const raw = safeStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveRecordMap<T>(key: string, map: Record<string, T>): void {
  try {
    safeStorage.setItem(key, JSON.stringify(map));
  } catch {}
}

function loadArrayCache<T>(key: string): T[] {
  try {
    const raw = safeStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveArrayCache<T>(key: string, list: T[]): void {
  try {
    safeStorage.setItem(key, JSON.stringify(list));
  } catch {}
}

// Transaction tombstones & fallback caches
export const loadSheetDeletedIds = () => loadIdSet(AY_BYAY_SHEET_DELETED_KEY);
export const saveSheetDeletedIds = (ids: Set<string>) => saveIdSet(AY_BYAY_SHEET_DELETED_KEY, ids);
export function markLocalDeletedId(id: string): void {
  const set = loadSheetDeletedIds();
  set.add(String(id));
  saveSheetDeletedIds(set);
}
export function unmarkLocalDeletedId(id: string): void {
  const set = loadSheetDeletedIds();
  if (set.delete(String(id))) saveSheetDeletedIds(set);
}
export const loadCachedSheetTransactions = () => loadArrayCache<Transaction>(AY_BYAY_SHEET_TX_CACHE_KEY);
export const loadFallbackTransactions = () => loadRecordMap<Transaction>(AY_BYAY_FALLBACK_TX_KEY);
export function putFallbackTransaction(tx: Transaction): void {
  const map = loadFallbackTransactions();
  map[tx.id] = stripExtraFields(tx);
  saveRecordMap(AY_BYAY_FALLBACK_TX_KEY, map);
  unmarkLocalDeletedId(tx.id);
}
export function removeFallbackTransaction(id: string): void {
  const map = loadFallbackTransactions();
  if (map[id]) {
    delete map[id];
    saveRecordMap(AY_BYAY_FALLBACK_TX_KEY, map);
  }
}

// Inventory item tombstones & fallback caches
export const loadDeletedInvItemIds = () => loadIdSet(INV_SHEET_DELETED_ITEMS_KEY);
export const saveDeletedInvItemIds = (ids: Set<string>) => saveIdSet(INV_SHEET_DELETED_ITEMS_KEY, ids);
export function markDeletedInvItemId(id: string): void {
  const set = loadDeletedInvItemIds();
  set.add(String(id));
  saveDeletedInvItemIds(set);
}
export function unmarkDeletedInvItemId(id: string): void {
  const set = loadDeletedInvItemIds();
  if (set.delete(String(id))) saveDeletedInvItemIds(set);
}
export const loadCachedSheetInvItems = () => loadArrayCache<InventoryItem>(INV_SHEET_ITEMS_CACHE_KEY);
export const loadFallbackInvItems = () => loadRecordMap<InventoryItem>(INV_FALLBACK_ITEMS_KEY);
export function putFallbackInvItem(item: InventoryItem): void {
  const map = loadFallbackInvItems();
  map[item.id] = sanitizeInventoryItem(item);
  saveRecordMap(INV_FALLBACK_ITEMS_KEY, map);
  unmarkDeletedInvItemId(item.id);
}
export function removeFallbackInvItem(id: string): void {
  const map = loadFallbackInvItems();
  if (map[id]) {
    delete map[id];
    saveRecordMap(INV_FALLBACK_ITEMS_KEY, map);
  }
}

// Inventory log tombstones & fallback caches
export const loadDeletedInvLogIds = () => loadIdSet(INV_SHEET_DELETED_LOGS_KEY);
export const saveDeletedInvLogIds = (ids: Set<string>) => saveIdSet(INV_SHEET_DELETED_LOGS_KEY, ids);
export function markDeletedInvLogId(id: string): void {
  const set = loadDeletedInvLogIds();
  set.add(String(id));
  saveDeletedInvLogIds(set);
}
export function unmarkDeletedInvLogId(id: string): void {
  const set = loadDeletedInvLogIds();
  if (set.delete(String(id))) saveDeletedInvLogIds(set);
}
export const loadCachedSheetInvLogs = () => loadArrayCache<InventoryLog>(INV_SHEET_LOGS_CACHE_KEY);
export const loadFallbackInvLogs = () => loadRecordMap<InventoryLog>(INV_FALLBACK_LOGS_KEY);
export function putFallbackInvLog(log: InventoryLog): void {
  const map = loadFallbackInvLogs();
  map[log.id] = sanitizeInventoryLog(log);
  saveRecordMap(INV_FALLBACK_LOGS_KEY, map);
  unmarkDeletedInvLogId(log.id);
}
export function removeFallbackInvLog(id: string): void {
  const map = loadFallbackInvLogs();
  if (map[id]) {
    delete map[id];
    saveRecordMap(INV_FALLBACK_LOGS_KEY, map);
  }
}

// -----------------------------------------------------------------------------
// Field sanitizers
// -----------------------------------------------------------------------------
export function stripExtraFields(tx: Transaction): Transaction {
  return {
    id: String(tx.id),
    type: tx.type === 'expense' ? 'expense' : 'income',
    description: String(tx.description || ''),
    category: String(tx.category || ''),
    amount: Number(tx.amount) || 0,
    date: String(tx.date || ''),
    paymentMethod: tx.paymentMethod ? String(tx.paymentMethod) : undefined,
    note: tx.note ? String(tx.note) : undefined,
    recordedBy: tx.recordedBy ? String(tx.recordedBy) : undefined,
    recordedByGmail: tx.recordedByGmail ? String(tx.recordedByGmail) : undefined,
    source: 'ay-byay',
    createdAt: tx.createdAt ? String(tx.createdAt) : new Date().toISOString()
  };
}

export function sanitizeInventoryItem(raw: Partial<InventoryItem> & { id: string }): InventoryItem {
  const nowIso = new Date().toISOString();
  return {
    id: String(raw.id),
    name: String(raw.name || 'মালামাল'),
    category: (raw.category || 'other') as InventoryItem['category'],
    unit: (raw.unit || 'পিস') as InventoryItem['unit'],
    currentStock: Number(raw.currentStock) || 0,
    minStockAlert: Number(raw.minStockAlert) || 0,
    unitCost: Number(raw.unitCost) || 0,
    supplier: raw.supplier ? String(raw.supplier) : undefined,
    location: raw.location ? String(raw.location) : undefined,
    notes: raw.notes ? String(raw.notes) : undefined,
    recordedBy: raw.recordedBy ? String(raw.recordedBy) : undefined,
    createdAt: raw.createdAt ? String(raw.createdAt) : nowIso,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : nowIso
  };
}

export function sanitizeInventoryLog(raw: Partial<InventoryLog> & { id: string }): InventoryLog {
  const nowIso = new Date().toISOString();
  const validType: InventoryLog['type'] =
    raw.type === 'out' || raw.type === 'return' || raw.type === 'damaged' ? raw.type : 'in';
  return {
    id: String(raw.id),
    itemId: String(raw.itemId || ''),
    itemName: String(raw.itemName || ''),
    type: validType,
    quantity: Number(raw.quantity) || 0,
    date: String(raw.date || nowIso.slice(0, 10)).slice(0, 10),
    recipientOrSource: String(raw.recipientOrSource || ''),
    costPerUnit: raw.costPerUnit !== undefined ? Number(raw.costPerUnit) || 0 : undefined,
    totalCost: raw.totalCost !== undefined ? Number(raw.totalCost) || 0 : undefined,
    addedToExpense: Boolean(raw.addedToExpense),
    transactionId: raw.transactionId ? String(raw.transactionId) : undefined,
    note: raw.note ? String(raw.note) : undefined,
    recordedBy: raw.recordedBy ? String(raw.recordedBy) : undefined,
    createdAt: raw.createdAt ? String(raw.createdAt) : nowIso
  };
}

function normalizeIncomingSheetRow(raw: any): { tx: Transaction | null; isDeleted: boolean; updatedAt: string } {
  if (!raw || typeof raw !== 'object') {
    return { tx: null, isDeleted: false, updatedAt: '' };
  }
  const id = String(raw.id || '').trim();
  if (!id) return { tx: null, isDeleted: false, updatedAt: '' };

  const delVal = raw.isDeleted;
  const isDeleted = delVal === true || String(delVal).toLowerCase() === 'true' || String(delVal) === '1';
  const updatedAt = String(raw.updatedAt || raw.createdAt || '');
  if (isDeleted) return { tx: null, isDeleted: true, updatedAt };

  const rawType = String(raw.type || '').toLowerCase();
  const type: 'income' | 'expense' =
    rawType === 'expense' || rawType === 'ব্যয়' || rawType === 'খরচ' ? 'expense' : 'income';

  const tx: Transaction = {
    id,
    type,
    description: String(raw.description || ''),
    category: String(raw.category || ''),
    amount: Number(raw.amount) || 0,
    date: String(raw.date || '').slice(0, 10),
    paymentMethod: raw.paymentMethod ? String(raw.paymentMethod) : 'নগদ (Cash)',
    note: raw.note ? String(raw.note) : '',
    recordedBy: raw.recordedBy ? String(raw.recordedBy) : undefined,
    recordedByGmail: raw.recordedByGmail ? String(raw.recordedByGmail) : undefined,
    source: 'ay-byay',
    createdAt: String(raw.createdAt || updatedAt || new Date().toISOString())
  };

  return { tx, isDeleted: false, updatedAt };
}

function isRowDeletedFlag(raw: any): boolean {
  const v = raw?.isDeleted;
  return v === true || String(v).toLowerCase() === 'true' || String(v) === '1';
}

// -----------------------------------------------------------------------------
// HTTP helpers
// -----------------------------------------------------------------------------
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 18000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'follow', cache: 'no-store' });
  } finally {
    window.clearTimeout(timer);
  }
}

async function postToEndpoint(
  scriptUrl: string,
  secretToken: string,
  payload: Record<string, any>,
  timeoutMs = 18000
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const body = JSON.stringify({
      ...payload,
      token: secretToken || undefined
    });
    const res = await fetchWithTimeout(
      scriptUrl.trim(),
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
      return { ok: false, error: 'অবৈধ রেসপন্স (Apps Script ডিপ্লয়মেন্ট যাচাই করুন)' };
    }
    if (json && json.ok) return { ok: true, data: json };
    return { ok: false, error: json?.error || 'শিটে সংরক্ষণ ব্যর্থ হয়েছে' };
  } catch (err: any) {
    return { ok: false, error: err?.name === 'AbortError' ? 'সময় শেষ (Timeout)' : 'নেটওয়ার্ক ত্রুটি' };
  }
}

export async function pingAyByaySheetScript(
  scriptUrl: string,
  secretToken?: string
): Promise<{ ok: boolean; message: string; sheetName?: string; rowCount?: number; inventoryCount?: number; inventoryLogCount?: number }> {
  const trimmed = String(scriptUrl || '').trim();
  if (!isValidAppsScriptUrl(trimmed)) {
    return {
      ok: false,
      message: 'সঠিক Apps Script Web App URL দিন (https://script.google.com/macros/s/.../exec)'
    };
  }
  try {
    const sep = trimmed.includes('?') ? '&' : '?';
    const tokenParam = secretToken ? `&token=${encodeURIComponent(secretToken)}` : '';
    const res = await fetchWithTimeout(`${trimmed}${sep}action=ping${tokenParam}&_t=${Date.now()}`, { method: 'GET' }, 15000);
    if (!res.ok) {
      return { ok: false, message: `সার্ভার সাড়া দেয়নি (HTTP ${res.status})` };
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        message: 'সঠিক JSON পাওয়া যায়নি। Deploy করার সময় "Who has access: Anyone" নির্বাচন করা আছে কি না যাচাই করুন।'
      };
    }
    if (json && json.ok) {
      const invPart =
        typeof json.inventoryCount === 'number'
          ? ` • মালামাল: ${json.inventoryCount} টি, লগ: ${Number(json.inventoryLogCount) || 0} টি`
          : '';
      return {
        ok: true,
        message: `সংযুক্ত হয়েছে! আয়-ব্যয়: ${Number(json.rowCount) || 0} টি${invPart}`,
        sheetName: json.sheetName,
        rowCount: Number(json.rowCount) || 0,
        inventoryCount: typeof json.inventoryCount === 'number' ? json.inventoryCount : undefined,
        inventoryLogCount: typeof json.inventoryLogCount === 'number' ? json.inventoryLogCount : undefined
      };
    }
    return { ok: false, message: json?.error || 'সংযোগ যাচাই ব্যর্থ হয়েছে' };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      message: isAbort
        ? 'সময় শেষ হয়ে গেছে (Timeout)। ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।'
        : 'গুগল শিটে সংযোগ করা যায়নি। URL ও ডিপ্লয়মেন্ট পার্মিশন ("Anyone") যাচাই করুন।'
    };
  }
}

// -----------------------------------------------------------------------------
// Ay-Byay Transactions Sheet API
// -----------------------------------------------------------------------------
export async function fetchAyByayTransactionsFromSheet(
  cfg?: AyByaySheetSyncConfig | null
): Promise<{ ok: boolean; transactions: Transaction[]; deletedIds: Set<string>; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  if (!isSheetSyncActive(activeCfg)) {
    return { ok: false, transactions: loadCachedSheetTransactions(), deletedIds: loadSheetDeletedIds(), error: 'disabled' };
  }

  try {
    const base = activeCfg.scriptUrl.trim();
    const sep = base.includes('?') ? '&' : '?';
    const tokenParam = activeCfg.secretToken ? `&token=${encodeURIComponent(activeCfg.secretToken)}` : '';
    const url = `${base}${sep}action=list&includeDeleted=1${tokenParam}&_t=${Date.now()}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 18000);
    if (!res.ok) {
      return { ok: false, transactions: loadCachedSheetTransactions(), deletedIds: loadSheetDeletedIds(), error: `HTTP ${res.status}` };
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        transactions: loadCachedSheetTransactions(),
        deletedIds: loadSheetDeletedIds(),
        error: 'Apps Script থেকে সঠিক JSON আসেনি ("Anyone" এক্সেস দিন)'
      };
    }
    if (!json || !json.ok || !Array.isArray(json.rows)) {
      return { ok: false, transactions: loadCachedSheetTransactions(), deletedIds: loadSheetDeletedIds(), error: json?.error || 'শিট থেকে ডেটা পড়া যায়নি' };
    }

    const txMap = new Map<string, Transaction>();
    const deletedIds = new Set<string>();
    const updatedMap = new Map<string, string>();

    for (const raw of json.rows) {
      const { tx, isDeleted, updatedAt } = normalizeIncomingSheetRow(raw);
      const id = String(raw?.id || '').trim();
      if (!id) continue;
      const prevUpd = updatedMap.get(id) || '';
      if (prevUpd && updatedAt && updatedAt < prevUpd) continue;
      updatedMap.set(id, updatedAt);

      if (isDeleted) {
        deletedIds.add(id);
        txMap.delete(id);
      } else if (tx) {
        deletedIds.delete(id);
        txMap.set(id, tx);
      }
    }

    const list = Array.from(txMap.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    saveArrayCache(AY_BYAY_SHEET_TX_CACHE_KEY, list);
    saveSheetDeletedIds(deletedIds);

    saveLocalConfigOnly({
      ...activeCfg,
      lastSyncedAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: '',
      totalSheetRows: list.length
    });

    return { ok: true, transactions: list, deletedIds };
  } catch (err: any) {
    return {
      ok: false,
      transactions: loadCachedSheetTransactions(),
      deletedIds: loadSheetDeletedIds(),
      error: err?.name === 'AbortError' ? 'টাইমআউট' : 'সংযোগ ব্যর্থ'
    };
  }
}

export async function upsertAyByayTransactionToSheet(
  tx: Transaction,
  cfg?: AyByaySheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  if (!isSheetSyncActive(activeCfg)) return { ok: false, skipped: true };
  const cleanTx = stripExtraFields(tx);
  const res = await postToEndpoint(activeCfg.scriptUrl, activeCfg.secretToken || '', {
    action: 'upsert',
    entity: 'tx',
    row: { ...cleanTx, updatedAt: new Date().toISOString(), isDeleted: false }
  });
  if (res.ok) {
    removePendingOp(cleanTx.id, 'tx');
    unmarkLocalDeletedId(cleanTx.id);
    const cached = loadCachedSheetTransactions().filter((t) => t.id !== cleanTx.id);
    saveArrayCache(AY_BYAY_SHEET_TX_CACHE_KEY, [cleanTx, ...cached]);
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({ id: cleanTx.id, op: 'upsert', entity: 'tx', tx: cleanTx, ts: Date.now() });
  }
  return { ok: false, error: res.error };
}

export async function deleteAyByayTransactionInSheet(
  id: string,
  cfg?: AyByaySheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  if (!isSheetSyncActive(activeCfg)) return { ok: false, skipped: true };
  const res = await postToEndpoint(activeCfg.scriptUrl, activeCfg.secretToken || '', {
    action: 'delete',
    entity: 'tx',
    id: String(id),
    updatedAt: new Date().toISOString()
  });
  if (res.ok) {
    removePendingOp(String(id), 'tx');
    markLocalDeletedId(String(id));
    removeFallbackTransaction(String(id));
    saveArrayCache(AY_BYAY_SHEET_TX_CACHE_KEY, loadCachedSheetTransactions().filter((t) => t.id !== id));
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({ id: String(id), op: 'delete', entity: 'tx', ts: Date.now() });
  }
  return { ok: false, error: res.error };
}

export async function bulkSyncAyByayTransactionsToSheet(
  txs: Transaction[],
  cfg?: AyByaySheetSyncConfig | null
): Promise<{ ok: boolean; added?: number; updated?: number; total?: number; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  if (!isSheetSyncActive(activeCfg)) {
    return { ok: false, error: 'প্রথমে সঠিক Apps Script URL সেট করে সংযোগ চালু করুন' };
  }
  const nowIso = new Date().toISOString();
  const deduped = Array.from(
    new Map(
      (txs || [])
        .filter((t) => t && t.id && (!t.source || t.source === 'ay-byay'))
        .map((t) => [t.id, { ...stripExtraFields(t), updatedAt: nowIso, isDeleted: false }])
    ).values()
  );

  const res = await postToEndpoint(activeCfg.scriptUrl, activeCfg.secretToken || '', { action: 'bulk_sync', entity: 'tx', rows: deduped }, 30000);
  if (!res.ok) {
    saveLocalConfigOnly({ ...activeCfg, lastStatus: 'error', lastError: res.error || 'বাল্ক সিঙ্ক ব্যর্থ' });
    return { ok: false, error: res.error };
  }

  saveArrayCache(AY_BYAY_SHEET_TX_CACHE_KEY, deduped.map((r) => stripExtraFields(r)));
  savePendingOps(loadPendingOps().filter((p) => (p.entity || 'tx') !== 'tx'));
  saveLocalConfigOnly({
    ...activeCfg,
    lastSyncedAt: nowIso,
    lastStatus: 'ok',
    lastError: '',
    totalSheetRows: Number(res.data?.total ?? deduped.length)
  });

  return {
    ok: true,
    added: Number(res.data?.added || 0),
    updated: Number(res.data?.updated || 0),
    total: Number(res.data?.total ?? deduped.length)
  };
}

// -----------------------------------------------------------------------------
// Inventory (মালামাল স্টক ও মুভমেন্ট লগ) Sheet API
// -----------------------------------------------------------------------------
export async function fetchInventoryFromSheet(
  cfg?: AyByaySheetSyncConfig | null
): Promise<{
  ok: boolean;
  items: InventoryItem[];
  logs: InventoryLog[];
  deletedItemIds: Set<string>;
  deletedLogIds: Set<string>;
  error?: string;
}> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const target = resolveInventorySheetTarget(activeCfg);
  if (!target.active) {
    return {
      ok: false,
      items: loadCachedSheetInvItems(),
      logs: loadCachedSheetInvLogs(),
      deletedItemIds: loadDeletedInvItemIds(),
      deletedLogIds: loadDeletedInvLogIds(),
      error: 'disabled'
    };
  }

  try {
    const sep = target.scriptUrl.includes('?') ? '&' : '?';
    const tokenParam = target.secretToken ? `&token=${encodeURIComponent(target.secretToken)}` : '';
    const url = `${target.scriptUrl}${sep}action=list_inventory&includeDeleted=1${tokenParam}&_t=${Date.now()}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 18000);
    if (!res.ok) {
      return {
        ok: false,
        items: loadCachedSheetInvItems(),
        logs: loadCachedSheetInvLogs(),
        deletedItemIds: loadDeletedInvItemIds(),
        deletedLogIds: loadDeletedInvLogIds(),
        error: `HTTP ${res.status}`
      };
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        items: loadCachedSheetInvItems(),
        logs: loadCachedSheetInvLogs(),
        deletedItemIds: loadDeletedInvItemIds(),
        deletedLogIds: loadDeletedInvLogIds(),
        error: 'Apps Script থেকে সঠিক JSON আসেনি'
      };
    }

    if (!json || !json.ok || !Array.isArray(json.items)) {
      return {
        ok: false,
        items: loadCachedSheetInvItems(),
        logs: loadCachedSheetInvLogs(),
        deletedItemIds: loadDeletedInvItemIds(),
        deletedLogIds: loadDeletedInvLogIds(),
        error: json?.error || 'মালামাল স্টকের জন্য নতুন Apps Script কোডটি আপডেট করে Deploy করুন'
      };
    }

    const itemMap = new Map<string, InventoryItem>();
    const delItemIds = new Set<string>();
    for (const raw of json.items) {
      const id = String(raw?.id || '').trim();
      if (!id) continue;
      if (isRowDeletedFlag(raw)) {
        delItemIds.add(id);
        itemMap.delete(id);
      } else {
        delItemIds.delete(id);
        itemMap.set(id, sanitizeInventoryItem({ ...raw, id }));
      }
    }

    const logMap = new Map<string, InventoryLog>();
    const delLogIds = new Set<string>();
    if (Array.isArray(json.logs)) {
      for (const raw of json.logs) {
        const id = String(raw?.id || '').trim();
        if (!id) continue;
        if (isRowDeletedFlag(raw)) {
          delLogIds.add(id);
          logMap.delete(id);
        } else {
          delLogIds.delete(id);
          logMap.set(id, sanitizeInventoryLog({ ...raw, id }));
        }
      }
    }

    const items = Array.from(itemMap.values()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const logs = Array.from(logMap.values()).sort((a, b) => (b.createdAt || b.date || '').localeCompare(a.createdAt || a.date || ''));

    saveArrayCache(INV_SHEET_ITEMS_CACHE_KEY, items);
    saveArrayCache(INV_SHEET_LOGS_CACHE_KEY, logs);
    saveDeletedInvItemIds(delItemIds);
    saveDeletedInvLogIds(delLogIds);

    saveLocalConfigOnly({
      ...activeCfg,
      inventoryLastSyncedAt: new Date().toISOString(),
      totalInventoryRows: items.length,
      totalInventoryLogRows: logs.length
    });

    return { ok: true, items, logs, deletedItemIds: delItemIds, deletedLogIds: delLogIds };
  } catch (err: any) {
    return {
      ok: false,
      items: loadCachedSheetInvItems(),
      logs: loadCachedSheetInvLogs(),
      deletedItemIds: loadDeletedInvItemIds(),
      deletedLogIds: loadDeletedInvLogIds(),
      error: err?.name === 'AbortError' ? 'টাইমআউট' : 'সংযোগ ব্যর্থ'
    };
  }
}

export async function upsertInventoryItemToSheet(
  item: InventoryItem,
  cfg?: AyByaySheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const target = resolveInventorySheetTarget(activeCfg);
  if (!target.active) return { ok: false, skipped: true };
  const clean = sanitizeInventoryItem(item);
  const res = await postToEndpoint(target.scriptUrl, target.secretToken, {
    action: 'upsert',
    entity: 'inventory_item',
    row: { ...clean, updatedAt: clean.updatedAt || new Date().toISOString(), isDeleted: false }
  });
  if (res.ok) {
    removePendingOp(clean.id, 'inventory_item');
    unmarkDeletedInvItemId(clean.id);
    const cached = loadCachedSheetInvItems().filter((i) => i.id !== clean.id);
    saveArrayCache(INV_SHEET_ITEMS_CACHE_KEY, [clean, ...cached]);
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({ id: clean.id, op: 'upsert', entity: 'inventory_item', item: clean, ts: Date.now() });
  }
  return { ok: false, error: res.error };
}

export async function deleteInventoryItemInSheet(
  id: string,
  cfg?: AyByaySheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const target = resolveInventorySheetTarget(activeCfg);
  if (!target.active) return { ok: false, skipped: true };
  const res = await postToEndpoint(target.scriptUrl, target.secretToken, {
    action: 'delete',
    entity: 'inventory_item',
    id: String(id),
    updatedAt: new Date().toISOString()
  });
  if (res.ok) {
    removePendingOp(String(id), 'inventory_item');
    markDeletedInvItemId(String(id));
    removeFallbackInvItem(String(id));
    saveArrayCache(INV_SHEET_ITEMS_CACHE_KEY, loadCachedSheetInvItems().filter((i) => i.id !== id));
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({ id: String(id), op: 'delete', entity: 'inventory_item', ts: Date.now() });
  }
  return { ok: false, error: res.error };
}

export async function upsertInventoryLogToSheet(
  log: InventoryLog,
  cfg?: AyByaySheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const target = resolveInventorySheetTarget(activeCfg);
  if (!target.active) return { ok: false, skipped: true };
  const clean = sanitizeInventoryLog(log);
  const res = await postToEndpoint(target.scriptUrl, target.secretToken, {
    action: 'upsert',
    entity: 'inventory_log',
    row: { ...clean, updatedAt: new Date().toISOString(), isDeleted: false }
  });
  if (res.ok) {
    removePendingOp(clean.id, 'inventory_log');
    unmarkDeletedInvLogId(clean.id);
    const cached = loadCachedSheetInvLogs().filter((l) => l.id !== clean.id);
    saveArrayCache(INV_SHEET_LOGS_CACHE_KEY, [clean, ...cached]);
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({ id: clean.id, op: 'upsert', entity: 'inventory_log', log: clean, ts: Date.now() });
  }
  return { ok: false, error: res.error };
}

export async function deleteInventoryLogInSheet(
  id: string,
  cfg?: AyByaySheetSyncConfig | null,
  options?: { queueOnFailure?: boolean }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const target = resolveInventorySheetTarget(activeCfg);
  if (!target.active) return { ok: false, skipped: true };
  const res = await postToEndpoint(target.scriptUrl, target.secretToken, {
    action: 'delete',
    entity: 'inventory_log',
    id: String(id),
    updatedAt: new Date().toISOString()
  });
  if (res.ok) {
    removePendingOp(String(id), 'inventory_log');
    markDeletedInvLogId(String(id));
    removeFallbackInvLog(String(id));
    saveArrayCache(INV_SHEET_LOGS_CACHE_KEY, loadCachedSheetInvLogs().filter((l) => l.id !== id));
    return { ok: true };
  }
  if (options?.queueOnFailure !== false) {
    enqueuePendingOp({ id: String(id), op: 'delete', entity: 'inventory_log', ts: Date.now() });
  }
  return { ok: false, error: res.error };
}

export async function bulkSyncInventoryToSheet(
  items: InventoryItem[],
  logs: InventoryLog[],
  cfg?: AyByaySheetSyncConfig | null
): Promise<{ ok: boolean; itemsTotal?: number; logsTotal?: number; itemsAdded?: number; logsAdded?: number; error?: string }> {
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const target = resolveInventorySheetTarget(activeCfg);
  if (!target.active) {
    return { ok: false, error: 'প্রথমে সঠিক Apps Script URL সেট করে সংযোগ চালু করুন' };
  }
  const nowIso = new Date().toISOString();
  const dedupedItems = Array.from(
    new Map((items || []).filter((i) => i && i.id).map((i) => [i.id, { ...sanitizeInventoryItem(i), updatedAt: i.updatedAt || nowIso, isDeleted: false }])).values()
  );
  const dedupedLogs = Array.from(
    new Map((logs || []).filter((l) => l && l.id).map((l) => [l.id, { ...sanitizeInventoryLog(l), updatedAt: nowIso, isDeleted: false }])).values()
  );

  const res = await postToEndpoint(
    target.scriptUrl,
    target.secretToken,
    { action: 'bulk_sync_inventory', items: dedupedItems, logs: dedupedLogs },
    35000
  );
  if (!res.ok) return { ok: false, error: res.error };

  saveArrayCache(INV_SHEET_ITEMS_CACHE_KEY, dedupedItems.map((i) => sanitizeInventoryItem(i)));
  saveArrayCache(INV_SHEET_LOGS_CACHE_KEY, dedupedLogs.map((l) => sanitizeInventoryLog(l)));
  savePendingOps(loadPendingOps().filter((p) => (p.entity || 'tx') === 'tx'));
  saveLocalConfigOnly({
    ...activeCfg,
    inventoryLastSyncedAt: nowIso,
    totalInventoryRows: Number(res.data?.itemsTotal ?? dedupedItems.length),
    totalInventoryLogRows: Number(res.data?.logsTotal ?? dedupedLogs.length)
  });

  return {
    ok: true,
    itemsTotal: Number(res.data?.itemsTotal ?? dedupedItems.length),
    logsTotal: Number(res.data?.logsTotal ?? dedupedLogs.length),
    itemsAdded: Number(res.data?.itemsAdded || 0),
    logsAdded: Number(res.data?.logsAdded || 0)
  };
}

// -----------------------------------------------------------------------------
// Pending queue flush (transactions + inventory)
// -----------------------------------------------------------------------------
export async function flushPendingSheetOps(
  cfg?: AyByaySheetSyncConfig | null
): Promise<{ flushed: number; remaining: number }> {
  const ops = loadPendingOps();
  if (ops.length === 0) return { flushed: 0, remaining: 0 };
  const activeCfg = await resolveActiveSheetConfig(cfg);
  const txActive = isSheetSyncActive(activeCfg);
  const invActive = isInventorySheetSyncActive(activeCfg);
  if (!txActive && !invActive) return { flushed: 0, remaining: ops.length };

  let flushed = 0;
  for (const op of ops) {
    const ent = op.entity || 'tx';
    if (ent === 'tx' && txActive) {
      if (op.op === 'upsert' && op.tx) {
        const res = await upsertAyByayTransactionToSheet(op.tx, activeCfg, { queueOnFailure: false });
        if (res.ok) { removePendingOp(op.id, 'tx'); flushed++; }
      } else if (op.op === 'delete') {
        const res = await deleteAyByayTransactionInSheet(op.id, activeCfg, { queueOnFailure: false });
        if (res.ok) { removePendingOp(op.id, 'tx'); flushed++; }
      }
    } else if (ent === 'inventory_item' && invActive) {
      if (op.op === 'upsert' && op.item) {
        const res = await upsertInventoryItemToSheet(op.item, activeCfg, { queueOnFailure: false });
        if (res.ok) { removePendingOp(op.id, 'inventory_item'); flushed++; }
      } else if (op.op === 'delete') {
        const res = await deleteInventoryItemInSheet(op.id, activeCfg, { queueOnFailure: false });
        if (res.ok) { removePendingOp(op.id, 'inventory_item'); flushed++; }
      }
    } else if (ent === 'inventory_log' && invActive) {
      if (op.op === 'upsert' && op.log) {
        const res = await upsertInventoryLogToSheet(op.log, activeCfg, { queueOnFailure: false });
        if (res.ok) { removePendingOp(op.id, 'inventory_log'); flushed++; }
      } else if (op.op === 'delete') {
        const res = await deleteInventoryLogInSheet(op.id, activeCfg, { queueOnFailure: false });
        if (res.ok) { removePendingOp(op.id, 'inventory_log'); flushed++; }
      }
    }
  }
  return { flushed, remaining: loadPendingOps().length };
}

// -----------------------------------------------------------------------------
// Zero-duplicate merge helpers
// -----------------------------------------------------------------------------
export function mergeAyByayTransactions(params: {
  cloudTx: Transaction[];
  sheetTx: Transaction[];
  deletedIds?: Set<string>;
  autoBillTx?: Record<string, Transaction>;
  fallbackTx?: Record<string, Transaction>;
}): Transaction[] {
  const { cloudTx, sheetTx, deletedIds, autoBillTx, fallbackTx } = params;
  const mergedMap = new Map<string, Transaction>();
  const isDeleted = (id: string) => Boolean(deletedIds && deletedIds.has(id));

  for (const tx of sheetTx || []) {
    if (!tx || !tx.id || isDeleted(tx.id)) continue;
    mergedMap.set(tx.id, tx);
  }
  for (const tx of cloudTx || []) {
    if (!tx || !tx.id || isDeleted(tx.id)) continue;
    mergedMap.set(tx.id, tx);
  }
  if (fallbackTx) {
    for (const tx of Object.values(fallbackTx)) {
      if (!tx || !tx.id || isDeleted(tx.id)) continue;
      if (!mergedMap.has(tx.id)) mergedMap.set(tx.id, tx);
    }
  }
  if (autoBillTx) {
    for (const autoTx of Object.values(autoBillTx)) {
      if (!autoTx || !autoTx.id || isDeleted(autoTx.id)) continue;
      const existing = mergedMap.get(autoTx.id);
      if (!existing || Math.round(Number(existing.amount) || 0) !== Math.round(Number(autoTx.amount) || 0)) {
        mergedMap.set(autoTx.id, autoTx);
      }
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function mergeInventoryItems(params: {
  cloudItems: InventoryItem[];
  sheetItems: InventoryItem[];
  deletedIds?: Set<string>;
  fallbackItems?: Record<string, InventoryItem>;
}): InventoryItem[] {
  const { cloudItems, sheetItems, deletedIds, fallbackItems } = params;
  const mergedMap = new Map<string, InventoryItem>();
  const isDeleted = (id: string) => Boolean(deletedIds && deletedIds.has(id));
  const pickNewer = (prev: InventoryItem | undefined, next: InventoryItem) => {
    if (!prev) return next;
    return String(next.updatedAt || '') >= String(prev.updatedAt || '') ? next : prev;
  };

  for (const item of sheetItems || []) {
    if (!item || !item.id || isDeleted(item.id)) continue;
    mergedMap.set(item.id, pickNewer(mergedMap.get(item.id), item));
  }
  for (const item of cloudItems || []) {
    if (!item || !item.id || isDeleted(item.id)) continue;
    mergedMap.set(item.id, pickNewer(mergedMap.get(item.id), item));
  }
  if (fallbackItems) {
    for (const item of Object.values(fallbackItems)) {
      if (!item || !item.id || isDeleted(item.id)) continue;
      mergedMap.set(item.id, pickNewer(mergedMap.get(item.id), item));
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export function mergeInventoryLogs(params: {
  cloudLogs: InventoryLog[];
  sheetLogs: InventoryLog[];
  deletedIds?: Set<string>;
  fallbackLogs?: Record<string, InventoryLog>;
}): InventoryLog[] {
  const { cloudLogs, sheetLogs, deletedIds, fallbackLogs } = params;
  const mergedMap = new Map<string, InventoryLog>();
  const isDeleted = (id: string) => Boolean(deletedIds && deletedIds.has(id));

  for (const log of sheetLogs || []) {
    if (!log || !log.id || isDeleted(log.id)) continue;
    mergedMap.set(log.id, log);
  }
  for (const log of cloudLogs || []) {
    if (!log || !log.id || isDeleted(log.id)) continue;
    mergedMap.set(log.id, log);
  }
  if (fallbackLogs) {
    for (const log of Object.values(fallbackLogs)) {
      if (!log || !log.id || isDeleted(log.id)) continue;
      if (!mergedMap.has(log.id)) mergedMap.set(log.id, log);
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) =>
    (b.createdAt || b.date || '').localeCompare(a.createdAt || a.date || '')
  );
}

/**
 * Generates ready-to-paste Google Apps Script code supporting:
 *  - 'আয়-ব্যয় হিসাব' (tx)
 *  - 'মালামাল স্টক' (inventory_item)
 *  - 'মালামাল মুভমেন্ট লগ' (inventory_log)
 * All with unique ID deduplication, soft-delete tombstones, and LockService safety.
 */
export function generateAyByayAppsScriptCode(secretToken?: string): string {
  const tokenLine = secretToken && secretToken.trim()
    ? `var SECRET_TOKEN = ${JSON.stringify(secretToken.trim())};`
    : `var SECRET_TOKEN = ''; // ঐচ্ছিক: নিরাপত্তা বাড়াতে চাইলে এখানে একটি সিক্রেট কোড লিখতে পারেন`;

  return `/**
 * প্রত্যাশা ক্যাবল নেটওয়ার্ক — আয়-ব্যয় ও মালামাল স্টক ডুয়াল-সিঙ্ক Google Apps Script
 * ট্যাব ১: আয়-ব্যয় হিসাব
 * ট্যাব ২: মালামাল স্টক
 * ট্যাব ৩: মালামাল মুভমেন্ট লগ
 * একই ID ব্যবহার করা হয় বলে কোনো এন্ট্রি কখনো ডাবল হয় না।
 */
var TX_SHEET = 'আয়-ব্যয় হিসাব';
var INV_SHEET = 'মালামাল স্টক';
var INV_LOG_SHEET = 'মালামাল মুভমেন্ট লগ';
${tokenLine}

var TX_HEADERS = [
  'id', 'type', 'date', 'category', 'description', 'amount',
  'paymentMethod', 'note', 'recordedBy', 'recordedByGmail',
  'source', 'createdAt', 'updatedAt', 'isDeleted'
];

var INV_HEADERS = [
  'id', 'name', 'category', 'unit', 'currentStock', 'minStockAlert',
  'unitCost', 'supplier', 'location', 'notes', 'recordedBy',
  'createdAt', 'updatedAt', 'isDeleted'
];

var INV_LOG_HEADERS = [
  'id', 'itemId', 'itemName', 'type', 'quantity', 'date',
  'recipientOrSource', 'costPerUnit', 'totalCost', 'addedToExpense',
  'transactionId', 'note', 'recordedBy', 'createdAt', 'updatedAt', 'isDeleted'
];

function getSheetConfig_(entity) {
  if (entity === 'inventory_item') {
    return { name: INV_SHEET, headers: INV_HEADERS, color: '#0369a1', updatedCol: 13, deletedCol: 14 };
  }
  if (entity === 'inventory_log') {
    return { name: INV_LOG_SHEET, headers: INV_LOG_HEADERS, color: '#6d28d9', updatedCol: 15, deletedCol: 16 };
  }
  return { name: TX_SHEET, headers: TX_HEADERS, color: '#0f766e', updatedCol: 13, deletedCol: 14 };
}

function getOrCreateSheet_(entity) {
  var cfg = getSheetConfig_(entity);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(cfg.name);
  if (!sheet) {
    sheet = ss.insertSheet(cfg.name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(cfg.headers);
    sheet.getRange(1, 1, 1, cfg.headers.length)
      .setFontWeight('bold')
      .setBackground(cfg.color)
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.hideColumns(1); // আইডি কলাম হাইড রাখা (মুছবেন না!)
  }
  return { sheet: sheet, cfg: cfg };
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyToken_(token) {
  if (!SECRET_TOKEN) return true;
  return String(token || '') === SECRET_TOKEN;
}

function formatDateIfNeeded_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return val;
}

function rowToObj_(values, headers, entity) {
  var obj = {};
  for (var i = 0; i < headers.length; i++) {
    var v = values[i] !== undefined ? values[i] : '';
    if (headers[i] === 'date') v = String(formatDateIfNeeded_(v) || '').slice(0, 10);
    obj[headers[i]] = v;
  }
  if (entity === 'tx') {
    obj.amount = Number(obj.amount) || 0;
  } else if (entity === 'inventory_item') {
    obj.currentStock = Number(obj.currentStock) || 0;
    obj.minStockAlert = Number(obj.minStockAlert) || 0;
    obj.unitCost = Number(obj.unitCost) || 0;
  } else if (entity === 'inventory_log') {
    obj.quantity = Number(obj.quantity) || 0;
    obj.costPerUnit = Number(obj.costPerUnit) || 0;
    obj.totalCost = Number(obj.totalCost) || 0;
    obj.addedToExpense = obj.addedToExpense === true || String(obj.addedToExpense).toLowerCase() === 'true';
  }
  obj.isDeleted = obj.isDeleted === true || String(obj.isDeleted).toLowerCase() === 'true';
  return obj;
}

function objToRow_(entity, data, nowIso) {
  var dateVal = String(formatDateIfNeeded_(data.date || '')).slice(0, 10);
  if (entity === 'inventory_item') {
    return [
      String(data.id || ''),
      String(data.name || ''),
      String(data.category || 'other'),
      String(data.unit || 'পিস'),
      Number(data.currentStock) || 0,
      Number(data.minStockAlert) || 0,
      Number(data.unitCost) || 0,
      String(data.supplier || ''),
      String(data.location || ''),
      String(data.notes || ''),
      String(data.recordedBy || ''),
      String(data.createdAt || nowIso),
      String(data.updatedAt || nowIso),
      data.isDeleted ? 'TRUE' : 'FALSE'
    ];
  }
  if (entity === 'inventory_log') {
    return [
      String(data.id || ''),
      String(data.itemId || ''),
      String(data.itemName || ''),
      String(data.type || 'in'),
      Number(data.quantity) || 0,
      dateVal,
      String(data.recipientOrSource || ''),
      Number(data.costPerUnit) || 0,
      Number(data.totalCost) || 0,
      data.addedToExpense ? 'TRUE' : 'FALSE',
      String(data.transactionId || ''),
      String(data.note || ''),
      String(data.recordedBy || ''),
      String(data.createdAt || nowIso),
      String(data.updatedAt || nowIso),
      data.isDeleted ? 'TRUE' : 'FALSE'
    ];
  }
  return [
    String(data.id || ''),
    String(data.type || 'income'),
    dateVal,
    String(data.category || ''),
    String(data.description || ''),
    Number(data.amount) || 0,
    String(data.paymentMethod || 'নগদ (Cash)'),
    String(data.note || ''),
    String(data.recordedBy || ''),
    String(data.recordedByGmail || ''),
    String(data.source || 'ay-byay'),
    String(data.createdAt || nowIso),
    String(data.updatedAt || nowIso),
    data.isDeleted ? 'TRUE' : 'FALSE'
  ];
}

function buildIdIndexMap_(sheet) {
  var lastRow = sheet.getLastRow();
  var map = {};
  if (lastRow <= 1) return map;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i][0] || '').trim();
    if (id) map[id] = i + 2;
  }
  return map;
}

function readEntityRows_(entity, includeDeleted) {
  var res = getOrCreateSheet_(entity);
  var lastRow = res.sheet.getLastRow();
  var out = [];
  if (lastRow > 1) {
    var data = res.sheet.getRange(2, 1, lastRow - 1, res.cfg.headers.length).getValues();
    for (var i = 0; i < data.length; i++) {
      var obj = rowToObj_(data[i], res.cfg.headers, entity);
      if (!obj.id) continue;
      if (!includeDeleted && obj.isDeleted) continue;
      out.push(obj);
    }
  }
  return out;
}

function bulkSyncEntity_(entity, incoming, nowIso) {
  var res = getOrCreateSheet_(entity);
  var sheet = res.sheet;
  var headers = res.cfg.headers;
  var idMap = buildIdIndexMap_(sheet);
  var added = 0;
  var updated = 0;
  var toAppend = [];

  for (var i = 0; i < incoming.length; i++) {
    var r = incoming[i];
    var rid = String((r && r.id) || '').trim();
    if (!rid) continue;
    var vals = objToRow_(entity, r, nowIso);
    if (idMap[rid] && idMap[rid] > 0) {
      sheet.getRange(idMap[rid], 1, 1, headers.length).setValues([vals]);
      updated++;
    } else {
      toAppend.push(vals);
      idMap[rid] = -1;
      added++;
    }
  }
  if (toAppend.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, headers.length).setValues(toAppend);
  }
  return { added: added, updated: updated, total: Math.max(0, sheet.getLastRow() - 1) };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = String(params.action || 'list');
    if (!verifyToken_(params.token)) {
      return jsonOut_({ ok: false, error: 'ভুল সিক্রেট টোকেন (Unauthorized)' });
    }
    var includeDeleted = String(params.includeDeleted || '') === '1';

    if (action === 'ping') {
      var txRes = getOrCreateSheet_('tx');
      var invRes = getOrCreateSheet_('inventory_item');
      var logRes = getOrCreateSheet_('inventory_log');
      return jsonOut_({
        ok: true,
        sheetName: TX_SHEET,
        rowCount: Math.max(0, txRes.sheet.getLastRow() - 1),
        inventoryCount: Math.max(0, invRes.sheet.getLastRow() - 1),
        inventoryLogCount: Math.max(0, logRes.sheet.getLastRow() - 1)
      });
    }

    if (action === 'list_inventory') {
      var items = readEntityRows_('inventory_item', includeDeleted);
      var logs = readEntityRows_('inventory_log', includeDeleted);
      return jsonOut_({ ok: true, items: items, logs: logs });
    }

    var entity = String(params.entity || 'tx');
    var rows = readEntityRows_(entity, includeDeleted);
    return jsonOut_({ ok: true, rows: rows, count: rows.length });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!verifyToken_(body.token)) {
      return jsonOut_({ ok: false, error: 'ভুল সিক্রেট টোকেন (Unauthorized)' });
    }
    var action = String(body.action || '');
    var entity = String(body.entity || 'tx');
    var nowIso = new Date().toISOString();

    if (action === 'upsert') {
      var row = body.row || {};
      var id = String(row.id || '').trim();
      if (!id) return jsonOut_({ ok: false, error: 'id প্রয়োজন' });
      var res = getOrCreateSheet_(entity);
      var idMap = buildIdIndexMap_(res.sheet);
      var values = objToRow_(entity, row, nowIso);
      if (idMap[id]) {
        res.sheet.getRange(idMap[id], 1, 1, res.cfg.headers.length).setValues([values]);
        return jsonOut_({ ok: true, mode: 'updated', entity: entity, id: id });
      } else {
        res.sheet.appendRow(values);
        return jsonOut_({ ok: true, mode: 'added', entity: entity, id: id });
      }
    }

    if (action === 'delete') {
      var delId = String(body.id || '').trim();
      if (!delId) return jsonOut_({ ok: false, error: 'id প্রয়োজন' });
      var dRes = getOrCreateSheet_(entity);
      var dMap = buildIdIndexMap_(dRes.sheet);
      if (dMap[delId]) {
        dRes.sheet.getRange(dMap[delId], dRes.cfg.updatedCol).setValue(body.updatedAt || nowIso);
        dRes.sheet.getRange(dMap[delId], dRes.cfg.deletedCol).setValue('TRUE');
        return jsonOut_({ ok: true, mode: 'deleted', entity: entity, id: delId });
      }
      return jsonOut_({ ok: true, mode: 'not_found', entity: entity, id: delId });
    }

    if (action === 'bulk_sync') {
      var incoming = Array.isArray(body.rows) ? body.rows : [];
      var stats = bulkSyncEntity_(entity, incoming, nowIso);
      return jsonOut_({ ok: true, entity: entity, added: stats.added, updated: stats.updated, total: stats.total });
    }

    if (action === 'bulk_sync_inventory') {
      var itemsIn = Array.isArray(body.items) ? body.items : [];
      var logsIn = Array.isArray(body.logs) ? body.logs : [];
      var itemStats = bulkSyncEntity_('inventory_item', itemsIn, nowIso);
      var logStats = bulkSyncEntity_('inventory_log', logsIn, nowIso);
      return jsonOut_({
        ok: true,
        itemsAdded: itemStats.added,
        itemsUpdated: itemStats.updated,
        itemsTotal: itemStats.total,
        logsAdded: logStats.added,
        logsUpdated: logStats.updated,
        logsTotal: logStats.total
      });
    }

    return jsonOut_({ ok: false, error: 'অজানা অ্যাকশন: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
`;
}
