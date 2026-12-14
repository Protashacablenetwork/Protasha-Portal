import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  writeBatch
} from 'firebase/firestore';
import {
  AppPresenceRecord,
  IpAccessLog,
  IpAccessUserType,
  UserSession
} from '../types';
import {
  db,
  handleFirestoreError,
  isFirestoreQuotaExceeded,
  OperationType,
  safeDeleteDoc,
  safeSetDoc
} from './firebase';
import { getDeviceId, getDeviceLabel } from './deviceSession';
import { safeStorage } from './safeStorage';

const CLIENT_IP_CACHE_KEY = 'protyasha_client_ip_info_v1';
const LAUNCH_LOG_ID_KEY = 'protyasha_launch_ip_log_id_v1';
const LOCAL_IP_LOGS_KEY = 'protyasha_local_ip_logs_v1';
const IP_CACHE_TTL_MS = 20 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
export const PRESENCE_ACTIVE_WINDOW_MS = 300 * 1000;
const LIVE_TABS_KEY = 'protyasha_live_presence_tabs_v1';

export interface ResolvedNetworkInfo {
  ip: string;
  location: string;
  isp: string;
  fetchedAt: number;
}

let inFlightNetworkPromise: Promise<ResolvedNetworkInfo> | null = null;

function sanitizeShortText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const BN_DIGITS_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9'
};

export function normalizePhoneDigits(phone?: string): string {
  const ascii = String(phone || '').replace(/[০-৯]/g, (d) => BN_DIGITS_MAP[d] ?? d);
  const digits = ascii.replace(/\D/g, '');
  if (digits.length > 11 && digits.startsWith('880')) {
    return '0' + digits.slice(3);
  }
  return digits;
}

function isPrivateOrLocalIp(ip: string): boolean {
  const clean = ip.trim();
  if (!clean || clean === 'unknown' || clean === '::1' || clean === 'localhost') return true;
  if (
    clean.startsWith('127.') ||
    clean.startsWith('10.') ||
    clean.startsWith('192.168.') ||
    clean.startsWith('169.254.')
  ) {
    return true;
  }
  if (clean.startsWith('172.')) {
    const second = Number(clean.split('.')[1]);
    if (!Number.isNaN(second) && second >= 16 && second <= 31) return true;
  }
  const lower = clean.toLowerCase();
  return lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:');
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function getCachedNetworkInfo(): ResolvedNetworkInfo | null {
  try {
    const raw = sessionStorage.getItem(CLIENT_IP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResolvedNetworkInfo;
    if (
      parsed &&
      typeof parsed.ip === 'string' &&
      parsed.ip &&
      Date.now() - Number(parsed.fetchedAt || 0) < IP_CACHE_TTL_MS
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

export async function resolveClientNetworkInfo(): Promise<ResolvedNetworkInfo> {
  const cached = getCachedNetworkInfo();
  if (cached && !isPrivateOrLocalIp(cached.ip)) {
    return cached;
  }

  if (inFlightNetworkPromise) {
    return inFlightNetworkPromise;
  }

  inFlightNetworkPromise = (async () => {
    let ip = '';
    let location = '';
    let isp = '';

    // 1. Try local/Cloud Run Express server endpoint first
    const serverRes = await fetchJsonWithTimeout('/api/client-ip', 2500);
    if (serverRes && typeof serverRes.ip === 'string' && serverRes.ip !== 'unknown') {
      ip = sanitizeShortText(serverRes.ip, 64);
    }

    // 2. If server is offline/static hosting or behind loopback proxy, resolve public IP + Geo from client HTTPS endpoints
    if (!ip || isPrivateOrLocalIp(ip)) {
      const who = await fetchJsonWithTimeout('https://ipwho.is/', 3500);
      if (who && who.success !== false && typeof who.ip === 'string' && who.ip) {
        ip = sanitizeShortText(who.ip, 64);
        const city = sanitizeShortText(who.city, 60);
        const country = sanitizeShortText(who.country, 60);
        location = [city, country].filter(Boolean).join(', ').slice(0, 120);
        isp = sanitizeShortText(who?.connection?.isp || who?.connection?.org || '', 120);
      } else {
        const ipify = await fetchJsonWithTimeout('https://api.ipify.org?format=json', 3000);
        if (ipify && typeof ipify.ip === 'string' && ipify.ip) {
          ip = sanitizeShortText(ipify.ip, 64);
        }
      }
    } else {
      // Optional best-effort geo enrichment for server-detected public IP
      const who = await fetchJsonWithTimeout(
        `https://ipwho.is/${encodeURIComponent(ip)}`,
        2800
      );
      if (who && who.success !== false) {
        const city = sanitizeShortText(who.city, 60);
        const country = sanitizeShortText(who.country, 60);
        location = [city, country].filter(Boolean).join(', ').slice(0, 120);
        isp = sanitizeShortText(who?.connection?.isp || who?.connection?.org || '', 120);
      }
    }

    const result: ResolvedNetworkInfo = {
      ip: ip || 'unknown',
      location,
      isp,
      fetchedAt: Date.now()
    };

    try {
      sessionStorage.setItem(CLIENT_IP_CACHE_KEY, JSON.stringify(result));
    } catch {}

    return result;
  })();

  try {
    return await inFlightNetworkPromise;
  } finally {
    inFlightNetworkPromise = null;
  }
}

export function resolveUserIdentityMeta(user: UserSession | null): {
  isRegistered: boolean;
  userType: IpAccessUserType;
  role: string;
  userId: string;
  userName: string;
  userPhone: string;
} {
  if (!user) {
    return {
      isRegistered: false,
      userType: 'unregistered',
      role: 'unregistered',
      userId: '',
      userName: 'অনিবন্ধিত ভিজিটর',
      userPhone: ''
    };
  }
  if (user.role === 'visitor') {
    return {
      isRegistered: false,
      userType: 'visitor',
      role: 'visitor',
      userId: sanitizeShortText(user.id || '', 128),
      userName: sanitizeShortText(user.name || 'ভিজিটর মোড', 150) || 'ভিজিটর মোড',
      userPhone: sanitizeShortText(user.phone || '', 32)
    };
  }
  return {
    isRegistered: true,
    userType: 'registered',
    role: sanitizeShortText(user.role || 'user', 32) || 'user',
    userId: sanitizeShortText(user.id || '', 128),
    userName: sanitizeShortText(user.name || 'নিবন্ধিত সদস্য', 150) || 'নিবন্ধিত সদস্য',
    userPhone: sanitizeShortText(user.phone || '', 32)
  };
}

function getOrCreateLaunchLogId(): string {
  try {
    const existing = sessionStorage.getItem(LAUNCH_LOG_ID_KEY);
    if (existing && /^[a-zA-Z0-9_\-]{4,128}$/.test(existing)) {
      return existing;
    }
  } catch {}
  const created = `iplog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  try {
    sessionStorage.setItem(LAUNCH_LOG_ID_KEY, created);
  } catch {}
  return created;
}

export function readLocalIpLogs(): IpAccessLog[] {
  try {
    const raw = safeStorage.getItem(LOCAL_IP_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalIpLog(entry: IpAccessLog): void {
  try {
    const existing = readLocalIpLogs().filter((item) => item.id !== entry.id);
    const updated = [entry, ...existing]
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
      .slice(0, 120);
    safeStorage.setItem(LOCAL_IP_LOGS_KEY, JSON.stringify(updated));
  } catch {}
}

/**
 * Automatically records an IP access log whenever ANY user or visitor launches the app,
 * and enriches/logs when the user logs in or enters visitor mode.
 */
export async function recordAppLaunchIpLog(params: {
  user: UserSession | null;
  eventType: 'app_open' | 'login' | 'visitor_enter';
  currentScreen?: string;
  forceNewId?: boolean;
}): Promise<void> {
  if (typeof window === 'undefined') return;

  const deviceId = getDeviceId().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const deviceLabel = sanitizeShortText(getDeviceLabel(), 150) || 'Browser';
  const identity = resolveUserIdentityMeta(params.user);

  let logId = getOrCreateLaunchLogId();
  if (params.forceNewId) {
    logId = `iplog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      sessionStorage.setItem(LAUNCH_LOG_ID_KEY, logId);
    } catch {}
  }

  const net = await resolveClientNetworkInfo();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const existingLocal = readLocalIpLogs().find((item) => item.id === logId);

  const payload: IpAccessLog = {
    id: logId,
    ip: sanitizeShortText(net.ip || 'unknown', 64) || 'unknown',
    userType: identity.userType,
    role: identity.role,
    userId: identity.userId,
    userName: identity.userName,
    userPhone: identity.userPhone,
    deviceId,
    deviceLabel,
    location: sanitizeShortText(net.location, 150),
    isp: sanitizeShortText(net.isp, 150),
    currentScreen: sanitizeShortText(params.currentScreen || 'হোম', 120),
    eventType: params.eventType,
    sessionKey: sanitizeShortText(
      identity.userId || normalizePhoneDigits(identity.userPhone) || deviceId,
      128
    ),
    createdAt: existingLocal?.createdAt || nowIso,
    updatedAt: nowIso,
    timestamp: existingLocal?.timestamp || nowMs
  };

  writeLocalIpLog(payload);

  if (isFirestoreQuotaExceeded()) return;

  try {
    await safeSetDoc(doc(db, 'ip_access_logs', logId), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ip_access_logs/${logId}`);
  }
}

export function subscribeIpAccessLogs(
  onUpdate: (logs: IpAccessLog[]) => void,
  maxItems = 250
): () => void {
  const cached = readLocalIpLogs();
  if (cached.length > 0) {
    onUpdate(cached);
  }

  const q = query(
    collection(db, 'ip_access_logs'),
    orderBy('timestamp', 'desc'),
    limit(maxItems)
  );

  return onSnapshot(
    q,
    (snap) => {
      const items: IpAccessLog[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as IpAccessLog;
        if (data && (data.id || docSnap.id)) {
          items.push({ ...data, id: data.id || docSnap.id });
        }
      });
      items.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
      try {
        safeStorage.setItem(LOCAL_IP_LOGS_KEY, JSON.stringify(items.slice(0, 120)));
      } catch {}
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'ip_access_logs');
    }
  );
}

export async function deleteIpAccessLog(logId: string): Promise<void> {
  const safeId = sanitizeShortText(logId, 128);
  if (!safeId) return;
  try {
    const remaining = readLocalIpLogs().filter((l) => l.id !== safeId);
    safeStorage.setItem(LOCAL_IP_LOGS_KEY, JSON.stringify(remaining));
  } catch {}
  await safeDeleteDoc(doc(db, 'ip_access_logs', safeId));
}

export async function clearAllIpAccessLogs(logs: IpAccessLog[]): Promise<void> {
  try {
    safeStorage.removeItem(LOCAL_IP_LOGS_KEY);
  } catch {}
  if (!logs.length || isFirestoreQuotaExceeded()) return;
  const chunkSize = 400;
  for (let i = 0; i < logs.length; i += chunkSize) {
    const batch = writeBatch(db);
    logs.slice(i, i + chunkSize).forEach((entry) => {
      if (entry?.id) {
        batch.delete(doc(db, 'ip_access_logs', entry.id));
      }
    });
    try {
      await batch.commit();
    } catch {}
  }
}

export interface PresenceTrackerState {
  user: UserSession | null;
  currentScreen: string;
}

export interface PresenceTrackerController {
  updateState: (next: PresenceTrackerState) => void;
  stop: () => void;
}

/**
 * Starts real-time presence tracking for EVERY active app user (registered, visitor, or unregistered).
 * Writes immediately on launch, refreshes every 25s while visible, and marks offline on unload/pagehide.
 */
export function startAppPresenceTracker(
  initialState: PresenceTrackerState
): PresenceTrackerController {
  if (typeof window === 'undefined') {
    return { updateState: () => {}, stop: () => {} };
  }

  const deviceId = getDeviceId().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const deviceLabel = sanitizeShortText(getDeviceLabel(), 150) || 'Browser';
  const presenceRef = doc(db, 'app_presence', deviceId);
  const startedAt = Date.now();

  let currentState: PresenceTrackerState = initialState;
  let stopped = false;
  let resolvedIp = getCachedNetworkInfo()?.ip || 'unknown';
  let resolvedLocation = getCachedNetworkInfo()?.location || '';

  const buildPayload = (isOnline: boolean): AppPresenceRecord => {
    const identity = resolveUserIdentityMeta(currentState.user);
    const nowMs = Date.now();
    return {
      id: deviceId,
      deviceId,
      deviceLabel,
      ip: sanitizeShortText(resolvedIp || 'unknown', 64) || 'unknown',
      location: sanitizeShortText(resolvedLocation, 150),
      isRegistered: identity.isRegistered,
      userType: identity.userType,
      role: identity.role,
      userId: identity.userId,
      userName: identity.userName,
      userPhone: identity.userPhone,
      currentScreen: sanitizeShortText(currentState.currentScreen || 'হোম', 120),
      isOnline,
      startedAt,
      lastActiveAt: nowMs,
      updatedAt: new Date(nowMs).toISOString()
    };
  };

  let lastOnlinePushAt = 0;
  const tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const syncLiveTabs = (removeSelf = false): number => {
    try {
      const now = Date.now();
      const raw = window.localStorage?.getItem(LIVE_TABS_KEY);
      const parsed: Record<string, number> = raw ? JSON.parse(raw) : {};
      const next: Record<string, number> = {};
      for (const [k, ts] of Object.entries(parsed)) {
        if (k === tabId) continue;
        if (typeof ts === 'number' && now - ts < 90_000) {
          next[k] = ts;
        }
      }
      if (!removeSelf) {
        next[tabId] = now;
      }
      window.localStorage?.setItem(LIVE_TABS_KEY, JSON.stringify(next));
      return Object.keys(next).length;
    } catch {
      return removeSelf ? 0 : 1;
    }
  };

  const pushPresence = (isOnline: boolean, force = false) => {
    if (stopped && isOnline) return;
    if (isOnline) {
      syncLiveTabs(false);
    }
    if (isFirestoreQuotaExceeded()) return;
    const now = Date.now();
    if (isOnline && !force && lastOnlinePushAt > 0 && now - lastOnlinePushAt < 10_000) {
      return;
    }
    if (isOnline) {
      lastOnlinePushAt = now;
    }
    const payload = buildPayload(isOnline);
    safeSetDoc(presenceRef, payload, { merge: true }).catch(() => {});
  };

  // Immediate presence write on app boot
  pushPresence(true, true);

  // Enrich with resolved IP & location once available
  resolveClientNetworkInfo()
    .then((net) => {
      if (stopped) return;
      if (net.ip && net.ip !== 'unknown') {
        resolvedIp = net.ip;
      }
      if (net.location) {
        resolvedLocation = net.location;
      }
      pushPresence(true, true);
    })
    .catch(() => {});

  const intervalId = window.setInterval(() => {
    if (stopped) return;
    if (document.visibilityState !== 'hidden') {
      pushPresence(true, true);
    }
  }, HEARTBEAT_INTERVAL_MS);

  const handleVisibility = () => {
    if (stopped) return;
    if (document.visibilityState === 'visible') {
      pushPresence(true);
    }
  };

  const handleWindowFocusOrOnline = () => {
    if (stopped) return;
    pushPresence(true);
  };

  const handleUserInteraction = () => {
    if (stopped || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastOnlinePushAt >= 25_000) {
      pushPresence(true, true);
    }
  };

  const handlePageExit = (ev?: Event) => {
    if (stopped) return;
    if (ev && 'persisted' in ev && (ev as PageTransitionEvent).persisted) return;
    const remainingTabs = syncLiveTabs(true);
    if (remainingTabs === 0) {
      pushPresence(false, true);
    }
  };

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('focus', handleWindowFocusOrOnline);
  window.addEventListener('online', handleWindowFocusOrOnline);
  window.addEventListener('pointerdown', handleUserInteraction, { passive: true });
  window.addEventListener('keydown', handleUserInteraction, { passive: true });
  window.addEventListener('pagehide', handlePageExit);
  window.addEventListener('beforeunload', handlePageExit);

  return {
    updateState(next: PresenceTrackerState) {
      if (stopped) return;
      const changed =
        currentState.currentScreen !== next.currentScreen ||
        currentState.user?.id !== next.user?.id ||
        currentState.user?.role !== next.user?.role ||
        currentState.user?.phone !== next.user?.phone ||
        currentState.user?.name !== next.user?.name;
      currentState = next;
      if (changed) {
        pushPresence(true, true);
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleWindowFocusOrOnline);
      window.removeEventListener('online', handleWindowFocusOrOnline);
      window.removeEventListener('pointerdown', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      const remainingTabs = syncLiveTabs(true);
      if (remainingTabs === 0) {
        safeSetDoc(presenceRef, buildPayload(false), { merge: true }).catch(() => {});
      }
    }
  };
}

export function isPresenceLive(record: Partial<AppPresenceRecord> | null | undefined, nowMs = Date.now()): boolean {
  if (!record || record.isOnline !== true) return false;
  const last = Number(record.lastActiveAt || 0);
  if (!last) return false;
  return nowMs - last <= PRESENCE_ACTIVE_WINDOW_MS;
}

export function subscribeAppPresence(
  onUpdate: (records: AppPresenceRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'app_presence'),
    (snap) => {
      const items: AppPresenceRecord[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as AppPresenceRecord;
        if (data && (data.id || docSnap.id)) {
          items.push({ ...data, id: data.id || docSnap.id });
        }
      });
      items.sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0));
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'app_presence');
    }
  );
}

/**
 * Matches the freshest presence record for a registered user by userId or normalized phone.
 */
export function matchPresenceForUser(
  targetUser: { id?: string; phone?: string },
  presenceRecords: AppPresenceRecord[],
  nowMs = Date.now()
): AppPresenceRecord | null {
  const uid = String(targetUser.id || '').trim();
  const targetDigits = normalizePhoneDigits(targetUser.phone);

  const candidates = presenceRecords.filter((rec) => {
    if (!rec.isRegistered && rec.userType !== 'registered') return false;
    if (uid && rec.userId && rec.userId === uid) return true;
    if (targetDigits && rec.userPhone && normalizePhoneDigits(rec.userPhone) === targetDigits) return true;
    return false;
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aLive = isPresenceLive(a, nowMs) ? 1 : 0;
    const bLive = isPresenceLive(b, nowMs) ? 1 : 0;
    if (aLive !== bLive) return bLive - aLive;
    return Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
  });

  return candidates[0];
}
