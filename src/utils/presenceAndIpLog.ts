import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  AppPresenceRecord,
  IpAccessLog,
  IpAccessUserType,
  Language,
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
import { toBengaliNumber } from './formatters';

const CLIENT_IP_CACHE_KEY = 'protyasha_client_ip_info_v1';
const LAUNCH_LOG_ID_KEY = 'protyasha_launch_ip_log_id_v1';
const LOCAL_IP_LOGS_KEY = 'protyasha_local_ip_logs_v1';
const LAST_IP_LOG_PRUNE_KEY = 'protyasha_last_iplog_prune_at_v1';
const IP_CACHE_TTL_MS = 20 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
export const PRESENCE_ACTIVE_WINDOW_MS = 300 * 1000;
export const SESSION_LOG_RETENTION_DAYS = 30;
export const SESSION_LOG_RETENTION_MS = SESSION_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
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

export function isIpLogWithinRetention(
  entry: Partial<IpAccessLog> | null | undefined,
  nowMs = Date.now(),
  retentionDays = SESSION_LOG_RETENTION_DAYS
): boolean {
  if (!entry) return false;
  const cutoff = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const updatedMs = Date.parse(entry.updatedAt || '');
  const ts = Number(entry.timestamp || 0);
  const createdMs = Date.parse(entry.createdAt || '');
  const latestMs = Math.max(
    Number.isFinite(updatedMs) ? updatedMs : 0,
    ts,
    Number.isFinite(createdMs) ? createdMs : 0
  );
  return latestMs >= cutoff;
}

export function readLocalIpLogs(): IpAccessLog[] {
  try {
    const raw = safeStorage.getItem(LOCAL_IP_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const nowMs = Date.now();
    return parsed.filter((item) => isIpLogWithinRetention(item, nowMs));
  } catch {
    return [];
  }
}

function writeLocalIpLog(entry: IpAccessLog): void {
  try {
    const nowMs = Date.now();
    const existing = readLocalIpLogs().filter(
      (item) => item.id !== entry.id && isIpLogWithinRetention(item, nowMs)
    );
    const updated = [entry, ...existing]
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
      .slice(0, 600);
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
  maxItems = 600,
  retentionDays = SESSION_LOG_RETENTION_DAYS
): () => void {
  const cached = readLocalIpLogs();
  if (cached.length > 0) {
    onUpdate(cached);
  }

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const q = query(
    collection(db, 'ip_access_logs'),
    where('timestamp', '>=', cutoffMs),
    orderBy('timestamp', 'desc'),
    limit(maxItems)
  );

  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now();
      const items: IpAccessLog[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as IpAccessLog;
        if (data && (data.id || docSnap.id)) {
          const item = { ...data, id: data.id || docSnap.id };
          if (isIpLogWithinRetention(item, nowMs, retentionDays)) {
            items.push(item);
          }
        }
      });
      items.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
      try {
        safeStorage.setItem(LOCAL_IP_LOGS_KEY, JSON.stringify(items.slice(0, 600)));
      } catch {}
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'ip_access_logs');
    }
  );
}

/**
 * Throttled background cleanup (max once per 12h) to prune server session logs older than 30 days
 * so Firestore storage stays compact.
 */
export async function pruneExpiredIpAccessLogs(
  retentionDays = SESSION_LOG_RETENTION_DAYS
): Promise<number> {
  if (isFirestoreQuotaExceeded()) return 0;
  try {
    const lastPrune = Number(safeStorage.getItem(LAST_IP_LOG_PRUNE_KEY) || 0);
    if (lastPrune > 0 && Date.now() - lastPrune < 12 * 60 * 60 * 1000) {
      return 0;
    }
    safeStorage.setItem(LAST_IP_LOG_PRUNE_KEY, String(Date.now()));
  } catch {}

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  try {
    const q = query(
      collection(db, 'ip_access_logs'),
      where('timestamp', '<', cutoffMs),
      limit(200)
    );
    const snap = await getDocs(q);
    if (snap.empty) return 0;

    let deleted = 0;
    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      docs.slice(i, i + 400).forEach((d) => {
        batch.delete(d.ref);
        deleted += 1;
      });
      await batch.commit();
    }
    return deleted;
  } catch {
    return 0;
  }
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

  let sessionStartedAt = startedAt;
  let lastActivityTickMs = startedAt;
  let currentState: PresenceTrackerState = initialState;
  let stopped = false;
  let resolvedIp = getCachedNetworkInfo()?.ip || 'unknown';
  let resolvedLocation = getCachedNetworkInfo()?.location || '';

  const rotateSessionIfIdle = (nowMs: number): boolean => {
    if (nowMs - lastActivityTickMs <= PRESENCE_ACTIVE_WINDOW_MS) {
      return false;
    }
    sessionStartedAt = nowMs;
    lastActivityTickMs = nowMs;
    recordAppLaunchIpLog({
      user: currentState.user,
      eventType: 'app_open',
      currentScreen: currentState.currentScreen,
      forceNewId: true
    }).catch(() => {});
    return true;
  };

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
      startedAt: sessionStartedAt,
      lastActiveAt: nowMs,
      updatedAt: new Date(nowMs).toISOString()
    };
  };

  let lastOnlinePushAt = 0;
  let lastIpLogTouchAt = 0;
  const tabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const touchActiveLaunchIpLog = (force = false) => {
    if (isFirestoreQuotaExceeded()) return;
    let activeLogId = '';
    try {
      activeLogId = sessionStorage.getItem(LAUNCH_LOG_ID_KEY) || '';
    } catch {}
    if (!activeLogId || !/^[a-zA-Z0-9_\-]{4,128}$/.test(activeLogId)) return;

    const now = Date.now();
    if (!force && lastIpLogTouchAt > 0 && now - lastIpLogTouchAt < 45_000) {
      return;
    }
    lastIpLogTouchAt = now;

    const identity = resolveUserIdentityMeta(currentState.user);
    const nowIso = new Date(now).toISOString();
    const cachedNet = getCachedNetworkInfo();
    const effectiveIp = sanitizeShortText(
      resolvedIp && resolvedIp !== 'unknown' ? resolvedIp : cachedNet?.ip || 'unknown',
      64
    ) || 'unknown';
    const effectiveLoc = sanitizeShortText(resolvedLocation || cachedNet?.location || '', 150);
    const effectiveIsp = sanitizeShortText(cachedNet?.isp || '', 150);
    const existingLocal = readLocalIpLogs().find((item) => item.id === activeLogId);

    const updatedEntry: IpAccessLog = {
      id: activeLogId,
      ip: effectiveIp !== 'unknown' ? effectiveIp : existingLocal?.ip || 'unknown',
      userType: identity.userType,
      role: identity.role,
      userId: identity.userId,
      userName: identity.userName,
      userPhone: identity.userPhone,
      deviceId,
      deviceLabel,
      location: effectiveLoc || existingLocal?.location || '',
      isp: effectiveIsp || existingLocal?.isp || '',
      currentScreen: sanitizeShortText(currentState.currentScreen || 'হোম', 120),
      eventType: existingLocal?.eventType || 'app_open',
      sessionKey: sanitizeShortText(
        identity.userId || normalizePhoneDigits(identity.userPhone) || deviceId,
        128
      ),
      createdAt: existingLocal?.createdAt || new Date(sessionStartedAt).toISOString(),
      updatedAt: nowIso,
      timestamp: existingLocal?.timestamp || sessionStartedAt
    };

    writeLocalIpLog(updatedEntry);
    safeSetDoc(doc(db, 'ip_access_logs', activeLogId), updatedEntry, { merge: true }).catch(() => {});
  };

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
    const now = Date.now();
    if (isOnline) {
      syncLiveTabs(false);
      rotateSessionIfIdle(now);
      lastActivityTickMs = now;
    }
    if (isFirestoreQuotaExceeded()) return;
    if (isOnline && !force && lastOnlinePushAt > 0 && now - lastOnlinePushAt < 10_000) {
      return;
    }
    if (isOnline) {
      lastOnlinePushAt = now;
    }
    const payload = buildPayload(isOnline);
    safeSetDoc(presenceRef, payload, { merge: true }).catch(() => {});
    touchActiveLaunchIpLog(!isOnline || force);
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
      pushPresence(true, true);
    }
  };

  const handleWindowFocusOrOnline = () => {
    if (stopped) return;
    pushPresence(true);
  };

  const handleUserInteraction = () => {
    if (stopped || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastActivityTickMs > PRESENCE_ACTIVE_WINDOW_MS) {
      pushPresence(true, true);
      return;
    }
    lastActivityTickMs = now;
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
        touchActiveLaunchIpLog(true);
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

/**
 * Matches all launch/IP logs belonging to a registered user (by userId or normalized phone) or a guest/visitor device (by deviceId).
 */
export function matchIpLogsForUser(
  target: { id?: string; phone?: string; deviceId?: string; isRegistered?: boolean },
  ipLogs: IpAccessLog[],
  nowMs = Date.now()
): IpAccessLog[] {
  const uid = String(target.id || '').trim();
  const targetDigits = normalizePhoneDigits(target.phone);
  const devId = String(target.deviceId || '').trim();

  const matched = ipLogs.filter((entry) => {
    if (!isIpLogWithinRetention(entry, nowMs)) return false;
    if (target.isRegistered === false) {
      if (devId && entry.deviceId === devId && entry.userType !== 'registered') return true;
      return false;
    }
    if (uid && entry.userId && String(entry.userId).trim() === uid) return true;
    if (targetDigits && entry.userPhone && normalizePhoneDigits(entry.userPhone) === targetDigits) return true;
    return false;
  });

  return matched.sort((a, b) => {
    const aLast = Math.max(Number(a.timestamp || 0), Date.parse(a.updatedAt || '') || 0);
    const bLast = Math.max(Number(b.timestamp || 0), Date.parse(b.updatedAt || '') || 0);
    return bLast - aLast;
  });
}

export function getIpLogLaunchMs(entry: Partial<IpAccessLog> | null | undefined): number {
  if (!entry) return 0;
  const ts = Number(entry.timestamp || 0);
  if (ts > 0) return ts;
  const parsed = Date.parse(entry.createdAt || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getIpLogLastUsedMs(entry: Partial<IpAccessLog> | null | undefined): number {
  if (!entry) return 0;
  const updatedMs = Date.parse(entry.updatedAt || '');
  const ts = Number(entry.timestamp || 0);
  return Math.max(Number.isFinite(updatedMs) ? updatedMs : 0, ts);
}

export interface UserUsageMetrics {
  totalSessions: number;
  totalMinutes: number;
  activeDaysCount: number;
  avgMinutesPerDay: number;
  avgMinutesPerSession: number;
  monthlyMinutes: number;
  monthlySessionsCount: number;
  monthlyActiveDaysCount: number;
  monthlyAvgMinutesPerDay: number;
  monthlyAvgMinutes: number;
  latestSessionMinutes: number;
  latestSessionDurationMs: number;
  isLatestSessionLive: boolean;
}

function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getIpLogSessionDurationMs(
  entry: Partial<IpAccessLog> | null | undefined,
  nowMs = Date.now(),
  allowLiveExtension = false
): number {
  if (!entry) return 0;
  const startMs = getIpLogLaunchMs(entry);
  if (!startMs) return 0;
  const lastMs = getIpLogLastUsedMs(entry);
  const effectiveEnd =
    allowLiveExtension && lastMs > 0 && nowMs >= lastMs && nowMs - lastMs <= PRESENCE_ACTIVE_WINDOW_MS
      ? Math.max(lastMs, nowMs)
      : Math.max(startMs, lastMs);
  return Math.max(0, effectiveEnd - startMs);
}

export function computeUserUsageMetrics(
  logs: IpAccessLog[],
  nowMs = Date.now(),
  matchedPresence?: Partial<AppPresenceRecord> | null,
  isUserLive = false
): UserUsageMetrics {
  const nowDate = new Date(nowMs);
  const monthStartMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).getTime();
  const monthEndMs = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 1).getTime();

  const recentLogs = logs.filter((entry) => isIpLogWithinRetention(entry, nowMs));

  let totalMs = 0;
  let monthlyMs = 0;
  let monthlySessionsCount = 0;
  let latestSessionDurationMs = 0;
  let isLatestSessionLive = false;
  const activeDaysSet = new Set<string>();
  const monthlyDaysSet = new Set<string>();

  if (recentLogs.length > 0) {
    recentLogs.forEach((entry, idx) => {
      const startMs = getIpLogLaunchMs(entry);
      const lastMs = getIpLogLastUsedMs(entry);
      const isLiveEntry =
        idx === 0 &&
        isUserLive &&
        lastMs > 0 &&
        nowMs - lastMs <= PRESENCE_ACTIVE_WINDOW_MS;
      const durMs = getIpLogSessionDurationMs(entry, nowMs, isLiveEntry);

      totalMs += durMs;
      const refMs = startMs || lastMs;
      if (refMs > 0) {
        activeDaysSet.add(toLocalDateKey(refMs));
      }
      if (startMs >= monthStartMs && startMs < monthEndMs) {
        monthlyMs += durMs;
        monthlySessionsCount += 1;
        monthlyDaysSet.add(toLocalDateKey(startMs));
      }
      if (idx === 0) {
        latestSessionDurationMs = durMs;
        isLatestSessionLive = isLiveEntry;
      }
    });

    const totalSessions = recentLogs.length;
    const totalMinutes = totalMs / 60_000;
    const activeDaysCount = Math.max(1, activeDaysSet.size);
    const avgMinutesPerDay = totalMinutes / activeDaysCount;
    const avgMinutesPerSession = totalSessions > 0 ? totalMinutes / totalSessions : 0;
    const monthlyMinutes = monthlyMs / 60_000;
    const monthlyActiveDaysCount = monthlyDaysSet.size;
    const monthlyAvgMinutesPerDay =
      monthlyActiveDaysCount > 0 ? monthlyMinutes / monthlyActiveDaysCount : 0;
    const monthlyAvgMinutes = monthlySessionsCount > 0 ? monthlyMinutes / monthlySessionsCount : 0;

    return {
      totalSessions,
      totalMinutes,
      activeDaysCount,
      avgMinutesPerDay,
      avgMinutesPerSession,
      monthlyMinutes,
      monthlySessionsCount,
      monthlyActiveDaysCount,
      monthlyAvgMinutesPerDay,
      monthlyAvgMinutes,
      latestSessionMinutes: latestSessionDurationMs / 60_000,
      latestSessionDurationMs,
      isLatestSessionLive
    };
  }

  // Fallback when only presence record exists (e.g., first live session before logs sync)
  const presStart = Number(matchedPresence?.startedAt || 0);
  const presLast = Number(matchedPresence?.lastActiveAt || 0);
  if (presStart > 0) {
    const isLivePres = Boolean(isUserLive && isPresenceLive(matchedPresence, nowMs));
    const effectiveEnd = isLivePres ? Math.max(presLast, nowMs) : Math.max(presStart, presLast);
    const durMs = Math.max(0, effectiveEnd - presStart);
    const mins = durMs / 60_000;
    const inCurrentMonth = presStart >= monthStartMs && presStart < monthEndMs;
    return {
      totalSessions: 1,
      totalMinutes: mins,
      activeDaysCount: 1,
      avgMinutesPerDay: mins,
      avgMinutesPerSession: mins,
      monthlyMinutes: inCurrentMonth ? mins : 0,
      monthlySessionsCount: inCurrentMonth ? 1 : 0,
      monthlyActiveDaysCount: inCurrentMonth ? 1 : 0,
      monthlyAvgMinutesPerDay: inCurrentMonth ? mins : 0,
      monthlyAvgMinutes: inCurrentMonth ? mins : 0,
      latestSessionMinutes: mins,
      latestSessionDurationMs: durMs,
      isLatestSessionLive: isLivePres
    };
  }

  return {
    totalSessions: 0,
    totalMinutes: 0,
    activeDaysCount: 0,
    avgMinutesPerDay: 0,
    avgMinutesPerSession: 0,
    monthlyMinutes: 0,
    monthlySessionsCount: 0,
    monthlyActiveDaysCount: 0,
    monthlyAvgMinutesPerDay: 0,
    monthlyAvgMinutes: 0,
    latestSessionMinutes: 0,
    latestSessionDurationMs: 0,
    isLatestSessionLive: false
  };
}

export function formatUsageMinutesText(
  minutesFloat: number,
  lang: Language,
  options?: { showSecondsUnderOneMin?: boolean; durationMs?: number; compact?: boolean }
): string {
  const isBn = lang === 'bn';
  if (!Number.isFinite(minutesFloat) || minutesFloat <= 0) {
    return isBn ? '০ মিনিট' : '0 min';
  }

  if (minutesFloat < 1) {
    if (options?.showSecondsUnderOneMin && options.durationMs && options.durationMs > 0) {
      const secs = Math.max(1, Math.round(options.durationMs / 1000));
      if (options.compact) {
        return isBn ? `< ১ মি. (${toBengaliNumber(secs)} সে.)` : `<1m (${secs}s)`;
      }
      return isBn ? `১ মিনিটের কম (${toBengaliNumber(secs)} সে.)` : `< 1 min (${secs}s)`;
    }
    const val = Math.max(0.1, Math.round(minutesFloat * 10) / 10);
    const txt = val.toFixed(1);
    return isBn ? `${toBengaliNumber(txt)} মিনিট` : `${txt} min`;
  }

  const rounded1 = Math.round(minutesFloat * 10) / 10;
  if (rounded1 < 60) {
    const txt = Number.isInteger(rounded1) ? String(rounded1) : rounded1.toFixed(1);
    return isBn ? `${toBengaliNumber(txt)} মিনিট` : `${txt} min`;
  }

  const wholeMins = Math.round(minutesFloat);
  const hrs = Math.floor(wholeMins / 60);
  const rem = wholeMins % 60;
  if (options?.compact) {
    return isBn ? `${toBengaliNumber(wholeMins)} মি.` : `${wholeMins}m`;
  }
  return rem > 0
    ? isBn
      ? `${toBengaliNumber(wholeMins)} মিনিট (${toBengaliNumber(hrs)} ঘ. ${toBengaliNumber(rem)} মি.)`
      : `${wholeMins} min (${hrs}h ${rem}m)`
    : isBn
    ? `${toBengaliNumber(wholeMins)} মিনিট (${toBengaliNumber(hrs)} ঘণ্টা)`
    : `${wholeMins} min (${hrs}h)`;
}

