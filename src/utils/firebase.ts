import { initializeApp, getApps, getApp } from 'firebase/app';
import { safeStorage } from './safeStorage';
import { getAuth } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  enableNetwork,
  setLogLevel,
  doc,
  getDocFromServer,
  setDoc,
  deleteDoc,
  DocumentReference,
  SetOptions
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const databaseId = (firebaseConfig as any).firestoreDatabaseId || 'staff-collection-db';

// Initialize Firestore with IndexedDB persistent local cache (instant cached reads on boot)
// + experimentalForceLongPolling to prevent WebChannel drops and 10s backend timeouts across proxies/browsers.
export const db = (() => {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      },
      databaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        { experimentalForceLongPolling: true },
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

export interface SafeWriteOptions {
  critical?: boolean;
}

// Safe Firestore write helper that strips undefined and reports structured errors
export async function safeSetDoc(
  docRef: DocumentReference<any>,
  data: any,
  options?: SetOptions,
  writeOptions?: SafeWriteOptions
): Promise<void> {
  const cleanData = stripUndefined(data);
  const isCritical = Boolean(writeOptions?.critical);
  // For non-critical background writes, bypass network request during quota backoff to avoid retry floods.
  // For critical user writes (attendance, transactions, restore), still attempt cloud write and throw on quota failure.
  if (!isCritical && isFirestoreQuotaExceeded()) {
    notifyCloudMutation(docRef?.path || null);
    return;
  }
  try {
    if (options) {
      await setDoc(docRef, cleanData, options);
    } else {
      await setDoc(docRef, cleanData);
    }
    if (isFirestoreQuotaExceeded()) {
      clearFirestoreQuotaExceeded();
    }
    notifyCloudMutation(docRef?.path || null);
  } catch (err: any) {
    const wasQuota = handleFirestoreError(err, OperationType.WRITE, docRef?.path || null);
    if (wasQuota) {
      if (isCritical) {
        throw new CloudQuotaExceededError();
      }
      notifyCloudMutation(docRef?.path || null);
      return;
    }
    throw err;
  }
}

// Safe Firestore delete helper that reports structured errors
export async function safeDeleteDoc(
  docRef: DocumentReference<any>,
  writeOptions?: SafeWriteOptions
): Promise<void> {
  const isCritical = Boolean(writeOptions?.critical);
  if (!isCritical && isFirestoreQuotaExceeded()) {
    notifyCloudMutation(docRef?.path || null);
    return;
  }
  try {
    await deleteDoc(docRef);
    if (isFirestoreQuotaExceeded()) {
      clearFirestoreQuotaExceeded();
    }
    notifyCloudMutation(docRef?.path || null);
  } catch (err: any) {
    const wasQuota = handleFirestoreError(err, OperationType.DELETE, docRef?.path || null);
    if (wasQuota) {
      if (isCritical) {
        throw new CloudQuotaExceededError();
      }
      notifyCloudMutation(docRef?.path || null);
      return;
    }
    throw err;
  }
}

// Validate connection to the newly provisioned Firestore database on boot
export async function testFirestoreConnection(): Promise<boolean> {
  if (isFirestoreQuotaExceeded()) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    clearFirestoreQuotaExceeded();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'test/connection');
    return false;
  }
}

// Validate connection to the provisioned Firestore database once after boot without blocking startup
if (!(globalThis as any).__PCN_FB_CONN_CHECKED__) {
  (globalThis as any).__PCN_FB_CONN_CHECKED__ = true;
  setTimeout(() => {
    void testFirestoreConnection();
  }, 3000);
}
