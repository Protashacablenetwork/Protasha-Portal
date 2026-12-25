import { initializeApp, getApps, getApp } from 'firebase/app';
import { safeStorage } from './safeStorage';
import { getAuth } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  enableNetwork,
  disableNetwork,
  setLogLevel,
  doc,
  getDocFromServer,
  setDoc,
  deleteDoc,
  DocumentReference,
  SetOptions
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  enqueueOfflineWrite,
  flushOfflineQueueWithExecutor,
  getOfflineQueueCount,
  isDeviceEffectivelyOffline,
  OFFLINE_ENTRY_QUEUED_EVENT,
  OFFLINE_SYNC_COMPLETE_EVENT,
  subscribeOfflineQueue,
  type OfflineFlushResult,
  type OfflineQueuedMutation
} from './offlineSyncQueue';

export {
  getOfflineQueueCount,
  isDeviceEffectivelyOffline,
  OFFLINE_ENTRY_QUEUED_EVENT,
  OFFLINE_SYNC_COMPLETE_EVENT,
  subscribeOfflineQueue,
  type OfflineFlushResult
};

const SESSION_MEMORY_FALLBACK_KEY = 'pcn_fs_memory_fallback';
const FS_RESET_PENDING_KEY = 'protyasha_fs_reset_pending';
const FS_SDK_EPOCH_KEY = 'pcn_fs_sdk_epoch';
const CURRENT_FS_SDK_EPOCH = '13.5.1-da08-fix1';

export function isFirestoreInternalAssertionError(error: unknown): boolean {
  const errMsg = (error instanceof Error ? `${error.message} ${error.stack || ''}` : String(error || '')).toLowerCase();
  return (
    errMsg.includes('internal assertion failed') ||
    errMsg.includes('unexpected state (id: da08)') ||
    errMsg.includes('unexpected state (id: b815)') ||
    errMsg.includes('unexpected state (id: ca9)') ||
    errMsg.includes('unexpected state (id: c050)') ||
    errMsg.includes('unexpected state (id:')
  );
}

async function wipeFirestoreIndexedDbCaches(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const idbWithDatabases = indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof idbWithDatabases.databases === 'function') {
      const dbs = await idbWithDatabases.databases();
      await Promise.all(
        dbs
          .map((d) => d?.name)
          .filter((name): name is string => Boolean(name && name.toLowerCase().includes('firestore')))
          .map(
            (name) =>
              new Promise<void>((resolve) => {
                try {
                  const req = indexedDB.deleteDatabase(name);
                  req.onsuccess = () => resolve();
                  req.onerror = () => resolve();
                  req.onblocked = () => resolve();
                } catch {
                  resolve();
                }
              })
          )
      );
    }
  } catch {}
}

let assertionRecoveryTriggered = false;
export function triggerFirestoreAssertionRecovery(reason?: string): void {
  if (assertionRecoveryTriggered) return;
  assertionRecoveryTriggered = true;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(SESSION_MEMORY_FALLBACK_KEY, '1');
    }
  } catch {}
  try {
    safeStorage.setItem(FS_RESET_PENDING_KEY, '1');
  } catch {}
  void wipeFirestoreIndexedDbCaches();
  console.warn('[Firestore recovery] Cleared stale local cache state after internal assertion:', reason || 'unknown');
}

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const databaseId = (firebaseConfig as any).firestoreDatabaseId || 'staff-collection-db';

const shouldUseMemoryCacheBoot = (() => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage?.getItem(SESSION_MEMORY_FALLBACK_KEY) === '1') {
      return true;
    }
    if (safeStorage.getItem(FS_RESET_PENDING_KEY) === '1') {
      safeStorage.removeItem(FS_RESET_PENDING_KEY);
      void wipeFirestoreIndexedDbCaches();
      return true;
    }
    if (safeStorage.getItem(FS_SDK_EPOCH_KEY) !== CURRENT_FS_SDK_EPOCH) {
      safeStorage.setItem(FS_SDK_EPOCH_KEY, CURRENT_FS_SDK_EPOCH);
      void wipeFirestoreIndexedDbCaches();
      return true;
    }
  } catch {}
  return false;
})();

// Initialize Firestore with IndexedDB persistent local cache (instant cached reads on boot)
// + experimentalForceLongPolling to avoid WebChannel write-stream handshake races (ID: da08) behind HTTP/2 proxies & mobile app switches.
export const db = (() => {
  const localCache = shouldUseMemoryCacheBoot
    ? memoryLocalCache()
    : persistentLocalCache({ tabManager: persistentMultipleTabManager() });
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache
      },
      databaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        { experimentalForceLongPolling: true, localCache: memoryLocalCache() },
        databaseId
      );
    } catch {
      return getFirestore(app, databaseId);
    }
  }
})();

// Unified reference to the active provisioned Firestore database
export const staffDb = db;

try {
  setLogLevel('silent');
} catch {}

export const auth = getAuth(app);

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${databaseId}/data?openUpgradeDialog=true`;

const QUOTA_TIMESTAMP_KEY = 'firestore_quota_exceeded_timestamp';
let sessionQuotaExceeded = false;

export function isFirestoreQuotaExceeded(): boolean {
  if (sessionQuotaExceeded) return true;
  try {
    const tsStr = safeStorage.getItem(QUOTA_TIMESTAMP_KEY);
    if (tsStr) {
      const ts = Number(tsStr);
      // Quotas in Firebase free tier reset at 00:00 PST daily.
      // If quota was hit within the last 10 minutes, pause background writes briefly to prevent retry floods:
      if (Date.now() - ts < 10 * 60 * 1000) {
        sessionQuotaExceeded = true;
        return true;
      } else {
        safeStorage.removeItem(QUOTA_TIMESTAMP_KEY);
      }
    }
  } catch {}
  return false;
}

export function setFirestoreQuotaExceeded() {
  if (!sessionQuotaExceeded) {
    sessionQuotaExceeded = true;
    try {
      safeStorage.setItem(QUOTA_TIMESTAMP_KEY, String(Date.now()));
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('protyasha-firestore-quota-exceeded'));
    }
  }
}

export function clearFirestoreQuotaExceeded() {
  sessionQuotaExceeded = false;
  try {
    safeStorage.removeItem(QUOTA_TIMESTAMP_KEY);
  } catch {}
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/**
 * Recursively remove undefined properties from objects/arrays because Firestore
 * rejects documents containing `undefined` anywhere in the payload.
 */
export function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

export class CloudQuotaExceededError extends Error {
  readonly code = 'resource-exhausted';
  constructor(message = 'Firestore daily write quota limit exceeded') {
    super(message);
    this.name = 'CloudQuotaExceededError';
  }
}

export function isCloudQuotaError(error: unknown): boolean {
  if (error instanceof CloudQuotaExceededError) return true;
  const errMsg = error instanceof Error ? error.message : String(error || '');
  const errCode = (error as any)?.code;
  return (
    errMsg.includes('RESOURCE_EXHAUSTED') ||
    errMsg.includes('Quota limit exceeded') ||
    errMsg.includes('quota metric') ||
    errMsg.includes('Free daily write units') ||
    errCode === 8 ||
    errCode === 'resource-exhausted'
  );
}

export function isOfflineFirestoreError(error: unknown): boolean {
  const errMsg = error instanceof Error ? error.message.toLowerCase() : String(error || '').toLowerCase();
  const errCode = String((error as any)?.code || '').toLowerCase();
  return (
    errMsg.includes('the client is offline') ||
    errMsg.includes('client is offline') ||
    errMsg.includes('network error') ||
    errMsg.includes('failed to fetch') ||
    errMsg.includes('networkerror') ||
    errCode === 'unavailable' ||
    (errCode === 'failed-precondition' && errMsg.includes('offline'))
  );
}

function isUserOfflineModeEnabled(): boolean {
  try {
    return safeStorage.getItem('protyasha_offline_mode') === 'true';
  } catch {
    return false;
  }
}

let firestoreNetworkPaused = isUserOfflineModeEnabled();
let lastForcedEnableAtMs = 0;

export async function ensureFirestoreNetworkEnabled(force = false): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (isUserOfflineModeEnabled()) {
    return;
  }
  // Never call enableNetwork(db) redundantly when Firestore network is already active;
  // interrupting an open PersistentWriteStream mid-handshake triggers INTERNAL ASSERTION FAILED (ID: da08).
  if (!firestoreNetworkPaused) {
    return;
  }
  const now = Date.now();
  if (!force && now - lastForcedEnableAtMs < 3000) {
    return;
  }
  lastForcedEnableAtMs = now;
  firestoreNetworkPaused = false;
  try {
    await enableNetwork(db);
  } catch {}
}

export async function reconnectAppOnline(): Promise<OfflineFlushResult | null> {
  if (isUserOfflineModeEnabled()) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  await ensureFirestoreNetworkEnabled(true);
  const res = await flushOfflineSyncQueue();
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('protyasha-realtime-sync-resume'));
    }
  } catch {}
  return res;
}

export async function pauseFirestoreNetwork(force = false): Promise<void> {
  if (!force && firestoreNetworkPaused) {
    return;
  }
  firestoreNetworkPaused = true;
  try {
    await disableNetwork(db);
  } catch {}
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): boolean {
  const errMsg = error instanceof Error ? error.message : String(error);
  const isQuota = isCloudQuotaError(error);

  if (isQuota) {
    setFirestoreQuotaExceeded();
    return true;
  }

  if (isFirestoreInternalAssertionError(error)) {
    triggerFirestoreAssertionRecovery(`${operationType} ${path || ''}: ${errMsg}`);
    return false;
  }

  if (
    isOfflineFirestoreError(error) ||
    isUserOfflineModeEnabled() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    console.warn(`[Firestore offline] ${operationType} ${path || ''}: ${errMsg}`);
    return false;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return false;
}

function notifyCloudMutation(path: string | null) {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('protyasha-cloud-mutation', { detail: { path } }));
    }
  } catch {}
}

let isFlushingOfflineQueue = false;
let flushStartedAtMs = 0;

function withWriteTimeout<T>(promise: Promise<T>, timeoutMs = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error('Offline sync write timed out');
      (err as any).code = 'unavailable';
      reject(err);
    }, timeoutMs);
    promise.then(
      (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function flushOfflineSyncQueue(): Promise<OfflineFlushResult> {
  if (isFlushingOfflineQueue && Date.now() - flushStartedAtMs < 25000) {
    return {
      flushedCount: 0,
      remainingCount: getOfflineQueueCount(),
      hadQuotaError: false,
      stoppedOffline: isDeviceEffectivelyOffline()
    };
  }
  if (isDeviceEffectivelyOffline()) {
    return {
      flushedCount: 0,
      remainingCount: getOfflineQueueCount(),
      hadQuotaError: false,
      stoppedOffline: true
    };
  }
  if (getOfflineQueueCount() === 0) {
    return {
      flushedCount: 0,
      remainingCount: 0,
      hadQuotaError: false,
      stoppedOffline: false
    };
  }

  isFlushingOfflineQueue = true;
  flushStartedAtMs = Date.now();
  try {
    await ensureFirestoreNetworkEnabled(true);
    const result = await flushOfflineQueueWithExecutor(
      async (item: OfflineQueuedMutation) => {
        const targetDb = item.useStaffDb ? staffDb : db;
        const [first, ...rest] = item.segments;
        const targetRef = doc(targetDb, first, ...rest);
        if (item.op === 'delete') {
          await withWriteTimeout(deleteDoc(targetRef), 8000);
        } else {
          const cleanPayload = stripUndefined(item.data ?? {});
          if (item.merge) {
            await withWriteTimeout(setDoc(targetRef, cleanPayload, { merge: true }), 8000);
          } else {
            await withWriteTimeout(setDoc(targetRef, cleanPayload), 8000);
          }
        }
        if (isFirestoreQuotaExceeded()) {
          clearFirestoreQuotaExceeded();
        }
        notifyCloudMutation(item.path);
      },
      (err) => {
        if (isCloudQuotaError(err)) {
          setFirestoreQuotaExceeded();
          return 'quota';
        }
        if (isOfflineFirestoreError(err)) {
          return 'offline';
        }
        if (isFirestoreInternalAssertionError(err)) {
          triggerFirestoreAssertionRecovery(err instanceof Error ? err.message : String(err));
          return 'offline';
        }
        return 'fatal';
      }
    );
    return result;
  } finally {
    isFlushingOfflineQueue = false;
    flushStartedAtMs = 0;
  }
}

export type CloudWriteOutcome = 'synced' | 'queued';

export interface SafeWriteOptions {
  critical?: boolean;
  timeoutMs?: number;
}

// Safe Firestore write helper that strips undefined, queues offline writes durably, and reports structured errors
export async function safeSetDoc(
  docRef: DocumentReference<any>,
  data: any,
  options?: SetOptions,
  writeOptions?: SafeWriteOptions
): Promise<CloudWriteOutcome> {
  const cleanData = stripUndefined(data);
  const isCritical = Boolean(writeOptions?.critical);
  const timeoutMs = writeOptions?.timeoutMs ?? 10000;
  const docPath = docRef?.path || '';
  const useStaffDb = (docRef as any)?.firestore === staffDb && staffDb !== db;
  const isMerge = Boolean(options && 'merge' in options && (options as { merge?: boolean }).merge);

  // When offline, persist the write in the durable offline queue instead of failing/rolling back local state
  if (isDeviceEffectivelyOffline()) {
    enqueueOfflineWrite({ op: 'set', path: docPath, useStaffDb, data: cleanData, merge: isMerge });
    notifyCloudMutation(docPath || null);
    return 'queued';
  }

  // For non-critical background writes, bypass network request during quota backoff to avoid retry floods.
  // For critical user writes (attendance, service controls, system lock, restore), still attempt cloud write and throw on quota failure.
  if (!isCritical && isFirestoreQuotaExceeded()) {
    notifyCloudMutation(docPath || null);
    return 'queued';
  }

  if (isCritical) {
    await ensureFirestoreNetworkEnabled(true);
  }

  try {
    const writePromise = options ? setDoc(docRef, cleanData, options) : setDoc(docRef, cleanData);
    if (isCritical) {
      await withWriteTimeout(writePromise, timeoutMs);
    } else {
      await writePromise;
    }
    if (isFirestoreQuotaExceeded()) {
      clearFirestoreQuotaExceeded();
    }
    notifyCloudMutation(docPath || null);
    return 'synced';
  } catch (err: any) {
    const wasQuota = handleFirestoreError(err, OperationType.WRITE, docPath || null);
    if (wasQuota) {
      if (isCritical) {
        throw new CloudQuotaExceededError();
      }
      notifyCloudMutation(docPath || null);
      return 'queued';
    }
    if (isOfflineFirestoreError(err) || isDeviceEffectivelyOffline()) {
      enqueueOfflineWrite({ op: 'set', path: docPath, useStaffDb, data: cleanData, merge: isMerge });
      notifyCloudMutation(docPath || null);
      return 'queued';
    }
    throw err;
  }
}

// Safe Firestore delete helper that queues offline deletes durably and reports structured errors
export async function safeDeleteDoc(
  docRef: DocumentReference<any>,
  writeOptions?: SafeWriteOptions
): Promise<void> {
  const isCritical = Boolean(writeOptions?.critical);
  const docPath = docRef?.path || '';
  const useStaffDb = (docRef as any)?.firestore === staffDb && staffDb !== db;

  if (isDeviceEffectivelyOffline()) {
    enqueueOfflineWrite({ op: 'delete', path: docPath, useStaffDb });
    notifyCloudMutation(docPath || null);
    return;
  }

  if (!isCritical && isFirestoreQuotaExceeded()) {
    notifyCloudMutation(docPath || null);
    return;
  }
  try {
    await deleteDoc(docRef);
    if (isFirestoreQuotaExceeded()) {
      clearFirestoreQuotaExceeded();
    }
    notifyCloudMutation(docPath || null);
  } catch (err: any) {
    const wasQuota = handleFirestoreError(err, OperationType.DELETE, docPath || null);
    if (wasQuota) {
      if (isCritical) {
        throw new CloudQuotaExceededError();
      }
      notifyCloudMutation(docPath || null);
      return;
    }
    if (isOfflineFirestoreError(err) || isDeviceEffectivelyOffline()) {
      enqueueOfflineWrite({ op: 'delete', path: docPath, useStaffDb });
      notifyCloudMutation(docPath || null);
      return;
    }
    throw err;
  }
}

// Validate connection to the newly provisioned Firestore database on boot
export async function testFirestoreConnection(): Promise<boolean> {
  if (
    isFirestoreQuotaExceeded() ||
    isUserOfflineModeEnabled() ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return false;
  }

  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
    clearFirestoreQuotaExceeded();
    if (getOfflineQueueCount() > 0) {
      void flushOfflineSyncQueue();
    }
    return true;
  };

  try {
    return await probe();
  } catch (firstError) {
    if (isOfflineFirestoreError(firstError)) {
      // Retry once after brief startup delay in case browser transport was still warming up
      await new Promise((r) => setTimeout(r, 1500));
      if (isUserOfflineModeEnabled() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return false;
      }
      try {
        return await probe();
      } catch (retryError) {
        if (isOfflineFirestoreError(retryError)) {
          console.warn('[Firestore] Client is offline during startup check; running with local cache.');
          return false;
        }
        handleFirestoreError(retryError, OperationType.GET, 'test/connection');
        return false;
      }
    }
    handleFirestoreError(firstError, OperationType.GET, 'test/connection');
    return false;
  }
}

// Respect persisted offline mode, restore network only if paused, and capture rare async IndexedDB assertion errors
if (typeof window !== 'undefined' && !(globalThis as any).__PCN_FB_NET_LISTENER__) {
  (globalThis as any).__PCN_FB_NET_LISTENER__ = true;
  if (firestoreNetworkPaused) {
    void disableNetwork(db).catch(() => {});
  }
  let hiddenAtMs = 0;
  let resumeTimerId: ReturnType<typeof setTimeout> | null = null;
  window.addEventListener('online', () => {
    if (!isUserOfflineModeEnabled()) {
      void reconnectAppOnline();
    }
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtMs = Date.now();
        if (resumeTimerId) {
          clearTimeout(resumeTimerId);
          resumeTimerId = null;
        }
      } else if (document.visibilityState === 'visible' && !isUserOfflineModeEnabled()) {
        if (getOfflineQueueCount() > 0 || (hiddenAtMs > 0 && Date.now() - hiddenAtMs > 15000)) {
          if (resumeTimerId) clearTimeout(resumeTimerId);
          resumeTimerId = setTimeout(() => {
            resumeTimerId = null;
            if (document.visibilityState === 'visible' && !isUserOfflineModeEnabled()) {
              void reconnectAppOnline();
            }
          }, 500);
        }
      }
    });
  }
}

if (typeof window !== 'undefined' && !(globalThis as any).__PCN_FB_ASSERT_LISTENER__) {
  (globalThis as any).__PCN_FB_ASSERT_LISTENER__ = true;
  window.addEventListener(
    'error',
    (event) => {
      const candidate = event.error || event.message;
      if (isFirestoreInternalAssertionError(candidate)) {
        triggerFirestoreAssertionRecovery(String(event.message || 'window.error'));
        event.preventDefault();
      }
    },
    true
  );
  window.addEventListener('unhandledrejection', (event) => {
    if (isFirestoreInternalAssertionError(event.reason)) {
      triggerFirestoreAssertionRecovery(
        event.reason instanceof Error ? event.reason.message : String(event.reason || 'unhandledrejection')
      );
      event.preventDefault();
    }
  });
}

// Validate connection to the provisioned Firestore database once after boot without blocking startup
if (!(globalThis as any).__PCN_FB_CONN_CHECKED__) {
  (globalThis as any).__PCN_FB_CONN_CHECKED__ = true;
  setTimeout(() => {
    if (!isDeviceEffectivelyOffline() && getOfflineQueueCount() > 0) {
      void flushOfflineSyncQueue();
    }
    void testFirestoreConnection();
  }, 2500);
}
