/**
 * Client-side APK storage and download management utility using IndexedDB + safeStorage.
 * Allows admins to upload APK files directly, stores them in persistent browser storage,
 * and enables users to download APK packages directly to update the mobile application.
 */

import { safeStorage } from './safeStorage';

const DB_NAME = 'protyasha_apk_db';
const DB_VERSION = 1;
const STORE_NAME = 'apk_packages';
const ACTIVE_APK_META_KEY = 'protyasha_active_apk_meta';

export interface StoredApkPackage {
  id: string;
  blob: Blob;
  fileName: string;
  fileSizeBytes: number;
  version?: string;
  downloadUrl?: string;
  updatedAt: string;
}

export interface ApkMetadata {
  fileName: string;
  fileSizeBytes: number;
  version?: string;
  downloadUrl?: string;
  hasLocalBlob?: boolean;
  updatedAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function getApkDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });

  return dbPromise;
}

/**
 * Save an uploaded APK file into local IndexedDB and record metadata in safeStorage.
 */
export async function saveApkFileLocally(
  file: File | Blob,
  fileName: string,
  version?: string,
  downloadUrl?: string
): Promise<ApkMetadata> {
  const meta: ApkMetadata = {
    fileName: fileName || (file instanceof File ? file.name : 'protyasha_update.apk'),
    fileSizeBytes: file.size,
    version,
    downloadUrl,
    hasLocalBlob: true,
    updatedAt: new Date().toISOString()
  };

  try {
    const db = await getApkDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const pkg: StoredApkPackage = {
        id: 'latest_apk',
        blob: file,
        fileName: meta.fileName,
        fileSizeBytes: meta.fileSizeBytes,
        version: meta.version,
        downloadUrl: meta.downloadUrl,
        updatedAt: meta.updatedAt
      };
      const req = store.put(pkg);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[apkStorage] Failed to store APK blob in IndexedDB:', err);
  }

  try {
    safeStorage.setItem(ACTIVE_APK_META_KEY, JSON.stringify(meta));
  } catch {}

  return meta;
}

/**
 * Retrieve the active stored APK package (including Blob).
 */
export async function getLocalApkFile(): Promise<StoredApkPackage | null> {
  try {
    const db = await getApkDB();
    return await new Promise<StoredApkPackage | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get('latest_apk');
      req.onsuccess = () => {
        resolve(req.result || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Retrieve metadata of active APK from safeStorage.
 */
export function getApkMetadata(): ApkMetadata | null {
  try {
    const raw = safeStorage.getItem(ACTIVE_APK_META_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {}
  return null;
}

/**
 * Remove stored APK package from IndexedDB and safeStorage.
 */
export async function removeLocalApkFile(): Promise<void> {
  try {
    safeStorage.removeItem(ACTIVE_APK_META_KEY);
    const db = await getApkDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete('latest_apk');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {}
}

/**
 * Format bytes into human-readable MB / KB.
 */
export function formatApkSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

/**
 * Triggers a direct browser download of the APK file.
 * Handles Blob URLs, remote HTTPS URLs, or relative hosting URLs.
 */
export async function downloadApkFile(options: {
  url?: string;
  blob?: Blob;
  fileName?: string;
}): Promise<boolean> {
  const { url, blob, fileName } = options;
  const targetName = fileName || 'protyasha_update.apk';

  // 1. If we have a direct Blob, create ObjectURL and download
  if (blob) {
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = targetName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => {
      window.URL.revokeObjectURL(blobUrl);
    }, 12000);
    return true;
  }

  // 2. Check if a local blob exists in IndexedDB
  const localPkg = await getLocalApkFile();
  if (localPkg?.blob) {
    const blobUrl = window.URL.createObjectURL(localPkg.blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = localPkg.fileName || targetName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => {
      window.URL.revokeObjectURL(blobUrl);
    }, 12000);
    return true;
  }

  // 3. If a direct URL is specified
  if (url && url.trim()) {
    const cleanUrl = url.trim();
    const link = document.createElement('a');
    link.href = cleanUrl;
    link.download = targetName;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  }

  return false;
}
