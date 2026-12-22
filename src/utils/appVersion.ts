import { loadFirebase, loadFirestore } from './cloudBridge';
import { NotificationItem } from '../types';
import { safeStorage } from './safeStorage';

export const CURRENT_APP_VERSION = '2.9.7';
export const CURRENT_BUILD_NUMBER = 297;
export const LAST_ACK_VERSION_KEY = 'protyasha_last_ack_app_version';
export const LAST_NOTIFIED_UPDATE_KEY = 'protyasha_last_notified_update_key';
export const LAST_CHECKED_AT_KEY = 'protyasha_last_update_checked_at';
export const SKIPPED_UPDATES_KEY = 'protyasha_skipped_updates_list';
export const SNOOZED_UPDATES_KEY = 'protyasha_snoozed_updates_map';
export const UPDATE_SNOOZE_DURATION_MS = 24 * 60 * 60 * 1000;

export interface AppVersionInfo {
  version: string;
  buildNumber: number;
  releaseDate: string;
  titleBn: string;
  titleEn: string;
  featuresBn: string[];
  featuresEn: string[];
  apkUrl?: string;
  apkFileName?: string;
  apkSizeBytes?: number;
}

export const CURRENT_RELEASE_INFO: AppVersionInfo = {
  version: CURRENT_APP_VERSION,
  buildNumber: CURRENT_BUILD_NUMBER,
  releaseDate: '2026-12-19',
  titleBn: 'গুগল শিট ব্যাকআপ, লাইভ সেহরি-ইফতার বার ও নোটিফিকেশন উন্নতি',
  titleEn: 'Google Sheets Backup, Live Sehri-Iftar Bar & Notification Fixes',
  featuresBn: [
    'ফায়ারবেসের সব ডেটা ১৭টি বাংলা ট্যাবসহ গুগল শিটে অটো-ব্যাকআপ এবং শুধু অ্যাডমিনের জন্য শিট লিংক নিয়ন্ত্রণ',
    'সেহরি ও ইফতারের শেষ ১০ মিনিটে কাউন্টডাউন, ঠিক সময়ে অ্যালার্ট এবং অ্যান্ড্রয়েড নোটিফিকেশন বারে লাইভ বাকি সময়',
    'অ্যাপ বন্ধ থাকলেও সার্ভার-সাইড ও সার্ভিস ওয়ার্কার পুশের মাধ্যমে জেলা অনুযায়ী সেহরি-ইফতার অ্যালার্ট',
    'রাতের পুরোনো আবহাওয়া বার্তা সকালে নোটিফিকেশন বারে আসা বন্ধ করা হয়েছে',
    'চেক ফর আপডেট চাপলে অপ্রয়োজনীয় নোটিফিকেশন বারে বার্তা যাওয়া বন্ধ করা হয়েছে'
  ],
  featuresEn: [
    'Full 1:1 Firestore backup mirror to Google Sheets across 17 formatted Bengali tabs with admin-only sheet link controls',
    'Last-10-minute Sehri & Iftar countdown notifications, exact time alerts, and live Android Notification Bar remaining time',
    'Closed-app background and server-side district-scoped Sehri & Iftar push alerts',
    'Prevented stale night weather alerts from showing in the notification bar in the morning',
    'Fixed manual Check for Update so it only shows in-app status instead of pushing to the device notification bar'
  ]
};

export interface UpdateCheckResult {
  status: 'up_to_date' | 'update_available' | 'offline';
  currentVersion: string;
  latestVersion: string;
  currentBuildNumber: number;
  latestBuildNumber: number;
  hasNewFeatures: boolean;
  releaseInfo: AppVersionInfo;
  checkedAt: number;
  swUpdateReady?: boolean;
  isSkippedOrApplied?: boolean;
  cloudAheadVersion?: string;
  cloudAheadBuildNumber?: number;
}

/**
 * Compares two semver strings (e.g. "2.5.1" vs "2.5.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function normalizeVersionInfo(raw: any): AppVersionInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const version = typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '';
  if (!version) return null;
  return {
    version,
    buildNumber: Number(raw.buildNumber) || 0,
    releaseDate: typeof raw.releaseDate === 'string' ? raw.releaseDate : CURRENT_RELEASE_INFO.releaseDate,
    titleBn: typeof raw.titleBn === 'string' && raw.titleBn ? raw.titleBn : CURRENT_RELEASE_INFO.titleBn,
    titleEn: typeof raw.titleEn === 'string' && raw.titleEn ? raw.titleEn : CURRENT_RELEASE_INFO.titleEn,
    featuresBn: Array.isArray(raw.featuresBn) ? raw.featuresBn.filter((x: any) => typeof x === 'string') : [],
    featuresEn: Array.isArray(raw.featuresEn) ? raw.featuresEn.filter((x: any) => typeof x === 'string') : [],
    apkUrl: typeof raw.apkUrl === 'string' && raw.apkUrl.trim() ? raw.apkUrl.trim() : undefined,
    apkFileName: typeof raw.apkFileName === 'string' && raw.apkFileName.trim() ? raw.apkFileName.trim() : undefined,
    apkSizeBytes: typeof raw.apkSizeBytes === 'number' && raw.apkSizeBytes > 0 ? raw.apkSizeBytes : undefined
  };
}

export function isVersionNewer(candidate: AppVersionInfo | null | undefined): boolean {
  if (!candidate) return false;
  const cmp = compareSemver(candidate.version, CURRENT_APP_VERSION);
  if (cmp > 0) return true;
  if (cmp === 0 && candidate.buildNumber > CURRENT_BUILD_NUMBER) return true;
  return false;
}

export function getSuggestedNextVersion(version: string = CURRENT_APP_VERSION): string {
  const parts = String(version || CURRENT_APP_VERSION)
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[parts.length - 1] += 1;
  return parts.join('.');
}

export function getUpdateAckKey(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber'>
): string {
  return `${result.latestVersion}_${result.latestBuildNumber}`;
}

export function getUpdateSignature(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber' | 'swUpdateReady'>
): string {
  const base = getUpdateAckKey(result);
  return result.swUpdateReady ? `${base}_sw` : base;
}

function readSkippedUpdatesList(): string[] {
  try {
    const raw = safeStorage.getItem(SKIPPED_UPDATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writeSkippedUpdatesList(list: string[]) {
  try {
    const unique = Array.from(new Set(list)).slice(-30);
    safeStorage.setItem(SKIPPED_UPDATES_KEY, JSON.stringify(unique));
  } catch {}
}

function readSnoozedUpdatesMap(): Record<string, number> {
  try {
    const raw = safeStorage.getItem(SNOOZED_UPDATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSnoozedUpdatesMap(map: Record<string, number>) {
  try {
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    for (const [k, exp] of Object.entries(map)) {
      if (typeof exp === 'number' && exp > now) {
        cleaned[k] = exp;
      }
    }
    safeStorage.setItem(SNOOZED_UPDATES_KEY, JSON.stringify(cleaned));
  } catch {}
}

export function isUpdateSkipped(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber'>
): boolean {
  const ackKey = getUpdateAckKey(result);
  if (safeStorage.getItem(LAST_ACK_VERSION_KEY) === ackKey) return true;
  return readSkippedUpdatesList().includes(ackKey);
}

export function skipUpdateVersion(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber' | 'swUpdateReady'>
) {
  const ackKey = getUpdateAckKey(result);
  safeStorage.setItem(LAST_ACK_VERSION_KEY, ackKey);
  safeStorage.setItem(LAST_NOTIFIED_UPDATE_KEY, getUpdateSignature(result));
  const list = readSkippedUpdatesList();
  if (!list.includes(ackKey)) {
    writeSkippedUpdatesList([...list, ackKey]);
  }
  const snoozed = readSnoozedUpdatesMap();
  if (snoozed[ackKey]) {
    delete snoozed[ackKey];
    writeSnoozedUpdatesMap(snoozed);
  }
}

export function snoozeUpdateVersion(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber' | 'swUpdateReady'>,
  durationMs: number = UPDATE_SNOOZE_DURATION_MS
) {
  const ackKey = getUpdateAckKey(result);
  const snoozed = readSnoozedUpdatesMap();
  snoozed[ackKey] = Date.now() + Math.max(60_000, durationMs);
  writeSnoozedUpdatesMap(snoozed);
  safeStorage.setItem(LAST_NOTIFIED_UPDATE_KEY, getUpdateSignature(result));
}

export function isUpdateSnoozed(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber'>
): boolean {
  const ackKey = getUpdateAckKey(result);
  const exp = readSnoozedUpdatesMap()[ackKey];
  return typeof exp === 'number' && exp > Date.now();
}

export function hasUpdateBeenNotified(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber' | 'swUpdateReady'>
): boolean {
  const sig = getUpdateSignature(result);
  return safeStorage.getItem(LAST_NOTIFIED_UPDATE_KEY) === sig;
}

export function markUpdateNotified(
  result: Pick<UpdateCheckResult, 'latestVersion' | 'latestBuildNumber' | 'swUpdateReady'>
) {
  safeStorage.setItem(LAST_NOTIFIED_UPDATE_KEY, getUpdateSignature(result));
}

export function buildCloudUpdateResult(raw: any): UpdateCheckResult | null {
  const info = normalizeVersionInfo(raw);
  if (!info || !isVersionNewer(info)) return null;
  return {
    status: 'update_available',
    currentVersion: CURRENT_APP_VERSION,
    latestVersion: info.version,
    currentBuildNumber: CURRENT_BUILD_NUMBER,
    latestBuildNumber: info.buildNumber,
    hasNewFeatures: true,
    releaseInfo: info,
    checkedAt: Date.now(),
    swUpdateReady: false
  };
}

async function fetchServerManifest(): Promise<AppVersionInfo | null> {
  const ts = Date.now();
  const assetBase = typeof window !== 'undefined' ? (window as any).__PCN_ASSET_BASE__ : '';
  const candidates = [
    ...(assetBase ? [`${assetBase}version.json?t=${ts}`] : []),
    `./version.json?t=${ts}`,
    `./public/version.json?t=${ts}`,
    `./HTDOCS_UPLOAD/version.json?t=${ts}`,
    `/version.json?t=${ts}`,
    `/api/app-version?t=${ts}`
  ];

  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache'
        }
      });
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) continue;
      const json = await res.json();
      const normalized = normalizeVersionInfo(json);
      if (normalized) return normalized;
    } catch {}
  }
  return null;
}

async function fetchCloudReleaseInfo(): Promise<AppVersionInfo | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (safeStorage.getItem('protyasha_offline_mode') === 'true') return null;

  try {
    const [{ db }, { doc, getDocFromServer }] = await Promise.all([loadFirebase(), loadFirestore()]);
    const snap = await getDocFromServer(doc(db, 'settings', 'app_version'));
    if (snap.exists()) {
      return normalizeVersionInfo(snap.data());
    }
  } catch {}
  return null;
}

async function checkServiceWorkerUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const reg of regs) {
      const sw = reg.active || reg.waiting || reg.installing;
      const scriptUrl = sw?.scriptURL || '';
      // Ignore FCM push messaging worker so background push updates never trigger false app-version popups
      if (scriptUrl.includes('firebase-messaging-sw.js')) {
        continue;
      }
      await reg.update().catch(() => {});
      if (reg.waiting) {
        return true;
      }
    }
  } catch {}
  return false;
}

/**
 * Checks whether the client is running the latest version and inspects new features
 * from both the server manifest (/api/app-version, /version.json) and Cloud Firestore.
 */
export async function checkForAppUpdates(): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();
  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    safeStorage.getItem('protyasha_offline_mode') === 'true';

  if (isOffline) {
    return {
      status: 'offline',
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: CURRENT_APP_VERSION,
      currentBuildNumber: CURRENT_BUILD_NUMBER,
      latestBuildNumber: CURRENT_BUILD_NUMBER,
      hasNewFeatures: false,
      releaseInfo: CURRENT_RELEASE_INFO,
      checkedAt
    };
  }

  const [serverInfo, cloudInfo, swUpdateReady] = await Promise.all([
    fetchServerManifest(),
    fetchCloudReleaseInfo(),
    checkServiceWorkerUpdate()
  ]);

  let bestInfo: AppVersionInfo = CURRENT_RELEASE_INFO;

  for (const candidate of [serverInfo, cloudInfo]) {
    if (!candidate) continue;
    const cmp = compareSemver(candidate.version, bestInfo.version);
    if (cmp > 0 || (cmp === 0 && candidate.buildNumber > bestInfo.buildNumber)) {
      bestInfo = {
        ...bestInfo,
        ...candidate,
        featuresBn: candidate.featuresBn.length > 0 ? candidate.featuresBn : bestInfo.featuresBn,
        featuresEn: candidate.featuresEn.length > 0 ? candidate.featuresEn : bestInfo.featuresEn,
        apkUrl: candidate.apkUrl || bestInfo.apkUrl,
        apkFileName: candidate.apkFileName || bestInfo.apkFileName,
        apkSizeBytes: candidate.apkSizeBytes || bestInfo.apkSizeBytes
      };
    } else if (cmp === 0 && candidate.buildNumber === bestInfo.buildNumber) {
      bestInfo = {
        ...bestInfo,
        featuresBn: candidate.featuresBn.length > bestInfo.featuresBn.length ? candidate.featuresBn : bestInfo.featuresBn,
        featuresEn: candidate.featuresEn.length > 0 ? candidate.featuresEn : bestInfo.featuresEn,
        apkUrl: candidate.apkUrl || bestInfo.apkUrl,
        apkFileName: candidate.apkFileName || bestInfo.apkFileName,
        apkSizeBytes: candidate.apkSizeBytes || bestInfo.apkSizeBytes
      };
    }
  }

  const isNewerRelease = isVersionNewer(bestInfo);
  const isCloudAhead = Boolean(cloudInfo && isVersionNewer(cloudInfo));
  const isSkippedOrApplied =
    isNewerRelease &&
    isUpdateSkipped({
      latestVersion: bestInfo.version,
      latestBuildNumber: bestInfo.buildNumber
    });
  // Only report an app update when the server/cloud manifest actually has a newer version or build
  // that this device has not already installed/skipped.
  const isUpdateAvailable = isNewerRelease && !isSkippedOrApplied;

  safeStorage.setItem(LAST_CHECKED_AT_KEY, String(checkedAt));

  return {
    status: isUpdateAvailable ? 'update_available' : 'up_to_date',
    currentVersion: CURRENT_APP_VERSION,
    latestVersion: isUpdateAvailable ? bestInfo.version : CURRENT_APP_VERSION,
    currentBuildNumber: CURRENT_BUILD_NUMBER,
    latestBuildNumber: isUpdateAvailable ? bestInfo.buildNumber : CURRENT_BUILD_NUMBER,
    hasNewFeatures: isUpdateAvailable,
    releaseInfo: isUpdateAvailable ? bestInfo : CURRENT_RELEASE_INFO,
    checkedAt,
    swUpdateReady: isUpdateAvailable && swUpdateReady,
    isSkippedOrApplied,
    cloudAheadVersion: isCloudAhead ? cloudInfo!.version : undefined,
    cloudAheadBuildNumber: isCloudAhead ? cloudInfo!.buildNumber : undefined
  };
}

export function markVersionFeaturesAcknowledged(info: AppVersionInfo) {
  skipUpdateVersion({
    latestVersion: info.version,
    latestBuildNumber: info.buildNumber,
    swUpdateReady: false
  });
}

export function buildUpdateNotificationItem(result: UpdateCheckResult): NotificationItem {
  const { releaseInfo, status, latestVersion } = result;
  const now = new Date();
  const timeBn = now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true });
  const timeEn = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

  const featuresListBn = (releaseInfo.featuresBn.length > 0
    ? releaseInfo.featuresBn
    : CURRENT_RELEASE_INFO.featuresBn
  )
    .map((f, idx) => `${idx + 1}. ${f}`)
    .join('\n');

  const featuresListEn = (releaseInfo.featuresEn.length > 0
    ? releaseInfo.featuresEn
    : CURRENT_RELEASE_INFO.featuresEn
  )
    .map((f, idx) => `${idx + 1}. ${f}`)
    .join('\n');

  const isNew = status === 'update_available';

  return {
    id: `notif_app_update_v${latestVersion}_b${result.latestBuildNumber}`,
    titleBn: isNew
      ? `নতুন অ্যাপ আপডেট পাওয়া গেছে (v${latestVersion})`
      : `নতুন ফিচার যুক্ত হয়েছে (v${latestVersion})`,
    titleEn: isNew
      ? `New App Update Available (v${latestVersion})`
      : `New Features Added (v${latestVersion})`,
    bodyBn: `${releaseInfo.titleBn}\n${featuresListBn}`,
    bodyEn: `${releaseInfo.titleEn}\n${featuresListEn}`,
    date: now.toISOString().split('T')[0],
    timeBn,
    timeEn,
    timestamp: now.getTime(),
    type: 'info',
    isGlobal: true
  };
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

export async function applyAppUpdateAndReload(): Promise<void> {
  const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await runWithTimeout(navigator.serviceWorker.getRegistrations(), 1800, []);
      await Promise.all(
        regs.map(async (reg) => {
          const sw = reg.active || reg.waiting || reg.installing;
          const scriptUrl = sw?.scriptURL || '';
          if (scriptUrl.includes('firebase-messaging-sw.js')) {
            if (isOnlineNow) {
              await runWithTimeout(reg.update(), 1500, undefined);
            }
            return;
          }
          if (reg.waiting) {
            try {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            } catch {}
          }
          await runWithTimeout(reg.unregister(), 1200, false);
        })
      );
    }
    if (isOnlineNow && typeof window !== 'undefined' && 'caches' in window) {
      const keys = await runWithTimeout(window.caches.keys(), 1500, []);
      await runWithTimeout(
        Promise.all(
          keys
            .filter((k) => !k.startsWith('pcn_fcm_'))
            .map((k) => runWithTimeout(window.caches.delete(k), 1000, false))
        ),
        1800,
        []
      );
    }
  } catch {}

  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('_upd', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  }
}

export interface ParsedUpdatePackageInfo {
  fileName: string;
  fileSizeBytes: number;
  isZip: boolean;
  isApk?: boolean;
  totalFiles: number;
  hasWebBundle: boolean;
  manifest: AppVersionInfo | null;
  apkBlob?: Blob;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate-raw');
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function parseUpdatePackageFile(file: File): Promise<ParsedUpdatePackageInfo> {
  const lowerName = (file.name || '').toLowerCase();

  // 1. Direct APK file (.apk)
  if (lowerName.endsWith('.apk')) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      isZip: true,
      isApk: true,
      totalFiles: 1,
      hasWebBundle: false,
      manifest: null,
      apkBlob: file
    };
  }

  if (lowerName.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const manifest = normalizeVersionInfo(parsed);
    if (!manifest) {
      throw new Error('JSON ফাইলে সঠিক version তথ্য পাওয়া যায়নি।');
    }
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      isZip: false,
      totalFiles: 1,
      hasWebBundle: false,
      manifest
    };
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('সঠিক ZIP ফাইল নয় (ফাইলটি নষ্ট বা অসম্পূর্ণ হতে পারে)।');
  }

  // Locate End of Central Directory record (0x06054b50)
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let pos = bytes.length - 22; pos >= minOffset; pos--) {
    if (
      bytes[pos] === 0x50 &&
      bytes[pos + 1] === 0x4b &&
      bytes[pos + 2] === 0x05 &&
      bytes[pos + 3] === 0x06
    ) {
      eocdOffset = pos;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('ZIP ফাইলের হেডার পড়া যায়নি।');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  let ptr = cdOffset;
  let totalFiles = 0;
  let hasIndexHtml = false;
  let hasAppJs = false;
  let versionEntry: { method: number; compressedSize: number; localHeaderOffset: number } | null = null;
  let versionEntryScore = 99;

  for (let i = 0; i < totalEntries && ptr + 46 <= eocdOffset; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const entryName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    const cleanName = entryName.replace(/^\.\//, '').toLowerCase();

    if (!cleanName.endsWith('/')) {
      totalFiles += 1;
      if (cleanName === 'index.html' || cleanName.endsWith('/index.html')) hasIndexHtml = true;
      if (cleanName === 'assets/app.js' || cleanName.endsWith('/assets/app.js')) hasAppJs = true;
      if (cleanName === 'version.json' || cleanName === 'public/version.json' || cleanName.endsWith('/version.json')) {
        const score = cleanName === 'version.json' ? 0 : cleanName === 'public/version.json' ? 1 : 2;
        if (score < versionEntryScore) {
          versionEntryScore = score;
          versionEntry = { method, compressedSize, localHeaderOffset };
        }
      }
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }

  let manifest: AppVersionInfo | null = null;
  if (versionEntry && versionEntry.localHeaderOffset + 30 <= bytes.length) {
    const lh = versionEntry.localHeaderOffset;
    if (view.getUint32(lh, true) === 0x04034b50) {
      const lhNameLen = view.getUint16(lh + 26, true);
      const lhExtraLen = view.getUint16(lh + 28, true);
      const dataStart = lh + 30 + lhNameLen + lhExtraLen;
      const dataEnd = Math.min(bytes.length, dataStart + versionEntry.compressedSize);
      const slice = bytes.subarray(dataStart, dataEnd);
      let rawBytes: Uint8Array | null = null;
      if (versionEntry.method === 0) {
        rawBytes = slice;
      } else if (versionEntry.method === 8) {
        rawBytes = await inflateRawBytes(slice);
      }
      if (rawBytes) {
        try {
          manifest = normalizeVersionInfo(JSON.parse(decoder.decode(rawBytes)));
        } catch {}
      }
    }
  }

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    isZip: true,
    totalFiles,
    hasWebBundle: hasIndexHtml && hasAppJs,
    manifest
  };
}
