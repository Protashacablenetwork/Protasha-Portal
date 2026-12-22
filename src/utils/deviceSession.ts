import {
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  setDoc,
  collection,
  query,
  where,
  serverTimestamp
} from 'firebase/firestore';
import {
  db,
  ensureFirestoreNetworkEnabled,
  isFirestoreQuotaExceeded,
  setFirestoreQuotaExceeded,
  clearFirestoreQuotaExceeded,
  safeSetDoc
} from './firebase';
import { safeStorage } from './safeStorage';
import { UserRole, UserSession } from '../types';

const DEVICE_ID_KEY = 'protyasha_device_id';
const SESSION_TOKEN_KEY = 'protyasha_session_token';
const SESSION_LOGIN_AT_KEY = 'protyasha_session_login_at';
const VERIFIED_ACCOUNT_KEY = 'protyasha_verified_session_key';
const PENDING_VERIFY_KEY = 'protyasha_pending_session_verify';

let runtimeDeviceId: string | null = null;
const runtimeSessionClaims = new Map<
  string,
  {
    sessionToken: string;
    loginAt: number;
    deviceId: string;
    pendingVerify: boolean;
  }
>();

function readSafeSessionItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const ss = window.sessionStorage?.getItem(key);
    if (ss) return ss;
  } catch {}
  return safeStorage.getItem(key);
}

function writeSafeSessionItem(key: string, value: string): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.setItem(key, value);
    } catch {}
  }
  safeStorage.setCriticalItem(key, value);
}

function removeSafeSessionItem(key: string): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(key);
    } catch {}
  }
  safeStorage.removeItem(key);
}

export interface DeviceSessionRecord {
  accountKey: string;
  userId: string;
  phone: string;
  role: UserRole;
  name: string;
  deviceId: string;
  deviceLabel: string;
  sessionToken: string;
  isActive: boolean;
  forcedLogout?: boolean;
  loginAt: number;
  lastActiveAt: number;
  serverLastActiveAt?: any;
  updatedAt: string;
}

const STALE_SESSION_MS = 5 * 60 * 1000; // 5 minutes without heartbeat = previous device is no longer active
export const ACTIVE_SESSION_WINDOW_MS = STALE_SESSION_MS;

let serverClockOffsetMs = 0;

function readTimestampMillis(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val?.toMillis === 'function') {
    const ms = val.toMillis();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof val?.seconds === 'number') {
    return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
  }
  return 0;
}

function normalizeSessionPhoneDigits(phone?: string): string {
  const bnMap: Record<string, string> = {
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
  const ascii = String(phone || '').replace(/[০-৯]/g, (d) => bnMap[d] ?? d);
  const digits = ascii.replace(/\D/g, '');
  if (digits.length > 11 && digits.startsWith('880')) {
    return '0' + digits.slice(3);
  }
  return digits;
}

export function getSessionLastActiveMs(session: Partial<DeviceSessionRecord> | null | undefined): number {
  if (!session) return 0;
  const serverMs = readTimestampMillis((session as any).serverLastActiveAt);
  if (serverMs > 0) {
    // Convert server timestamp back to local-clock frame if we know offset, else use directly
    return serverMs - serverClockOffsetMs;
  }
  return Number(session.lastActiveAt || 0);
}

export function isDeviceSessionLive(
  session: Partial<DeviceSessionRecord> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!session || session.isActive !== true) return false;
  const serverMs = readTimestampMillis((session as any).serverLastActiveAt);
  if (serverMs > 0) {
    const estimatedServerNow = nowMs + serverClockOffsetMs;
    return estimatedServerNow - serverMs <= ACTIVE_SESSION_WINDOW_MS;
  }
  const last = Number(session.lastActiveAt || 0);
  if (!last) return false;
  return nowMs - last <= ACTIVE_SESSION_WINDOW_MS;
}

export function matchActiveSessionForUser(
  targetUser: { id?: string; phone?: string; role?: UserRole },
  sessionsByKey: Record<string, DeviceSessionRecord>
): DeviceSessionRecord | null {
  if (!sessionsByKey) return null;
  const exactKey = getSessionAccountKey({
    id: targetUser.id,
    phone: targetUser.phone,
    role: targetUser.role
  });
  if (sessionsByKey[exactKey]) {
    return sessionsByKey[exactKey];
  }
  const uid = String(targetUser.id || '').trim();
  const targetDigits = normalizeSessionPhoneDigits(targetUser.phone);
  for (const sess of Object.values(sessionsByKey)) {
    if (!sess) continue;
    if (uid && sess.userId && sess.userId === uid) return sess;
    if (targetDigits && sess.phone && normalizeSessionPhoneDigits(sess.phone) === targetDigits) return sess;
  }
  return null;
}

export interface ClaimSessionResult {
  allowed: boolean;
  reason?: 'already_active_other_device' | 'offline_unverified' | 'error';
  activeDeviceLabel?: string;
  loginAt?: number;
  canForceTakeover?: boolean;
  messageBn?: string;
  messageEn?: string;
  sessionToken?: string;
  accountKey?: string;
}

/**
 * Persistent unique ID per browser/device installation.
 * Uses memory + sessionStorage + localStorage so storage quota pressure never causes ID drift mid-session.
 */
export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device';
  if (runtimeDeviceId && /^[a-zA-Z0-9_\-]+$/.test(runtimeDeviceId)) {
    return runtimeDeviceId;
  }

  let existing = safeStorage.getItem(DEVICE_ID_KEY);
  if (!existing) {
    try {
      existing = window.localStorage?.getItem(DEVICE_ID_KEY) || null;
    } catch {}
  }
  if (!existing) {
    try {
      existing = window.sessionStorage?.getItem(DEVICE_ID_KEY) || null;
    } catch {}
  }

  if (existing && /^[a-zA-Z0-9_\-]+$/.test(existing)) {
    runtimeDeviceId = existing;
    writeSafeSessionItem(DEVICE_ID_KEY, existing);
    return existing;
  }

  const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  runtimeDeviceId = created;
  writeSafeSessionItem(DEVICE_ID_KEY, created);
  return created;
}

/**
 * Human-readable short device & browser label for lock conflict messages and admin view.
 */
export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent || '';

  let os = 'Device';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Browser';
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  return `${os} • ${browser}`;
}

export function getSessionAccountKey(params: {
  id?: string;
  phone?: string;
  role?: UserRole;
}): string {
  const rawPhone = (params.phone || '').trim().replace(/[^0-9a-zA-Z]/g, '');
  if (rawPhone) {
    return `phone_${rawPhone}`;
  }
  const rawId = (params.id || 'unknown').trim().replace(/[^a-zA-Z0-9_\-]/g, '_');
  return `id_${rawId || 'unknown'}`;
}

export function getSessionDocId(accountKey: string): string {
  const safeKey = accountKey.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 96);
  return `active_session_${safeKey}`;
}

function generateSessionToken(): string {
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 11)}`;
}

function persistLocalClaimState(
  accountKey: string,
  sessionToken: string,
  loginAt: number,
  deviceId: string,
  pendingVerify: boolean
) {
  runtimeSessionClaims.set(accountKey, {
    sessionToken,
    loginAt,
    deviceId,
    pendingVerify
  });
  writeSafeSessionItem(SESSION_TOKEN_KEY, sessionToken);
  writeSafeSessionItem(SESSION_LOGIN_AT_KEY, String(loginAt));
  writeSafeSessionItem(VERIFIED_ACCOUNT_KEY, accountKey);
  if (pendingVerify) {
    writeSafeSessionItem(PENDING_VERIFY_KEY, 'true');
  } else {
    removeSafeSessionItem(PENDING_VERIFY_KEY);
  }
}

function clearLocalClaimState(accountKey?: string) {
  if (accountKey) {
    runtimeSessionClaims.delete(accountKey);
  } else {
    runtimeSessionClaims.clear();
  }
  removeSafeSessionItem(SESSION_TOKEN_KEY);
  removeSafeSessionItem(SESSION_LOGIN_AT_KEY);
  removeSafeSessionItem(VERIFIED_ACCOUNT_KEY);
  removeSafeSessionItem(PENDING_VERIFY_KEY);
}

function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  const code = (err as any)?.code;
  return (
    code === 'resource-exhausted' ||
    code === 8 ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily write units')
  );
}

function isOfflineNetworkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  const code = (err as any)?.code;
  return (
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to get document') ||
    msg.includes('client is offline')
  );
}

function withSessionTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`${label}_timeout`));
      }
    }, timeoutMs);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return msg.includes('_timeout') || msg.includes('timed out') || msg.includes('deadline-exceeded');
}

/**
 * Atomically claims the single-device session lock for an account.
 * Rejects login if another device already holds an active session for the same account.
 */
export async function claimDeviceSession(params: {
  id?: string;
  phone: string;
  role: UserRole;
  name: string;
  forceTakeover?: boolean;
}): Promise<ClaimSessionResult> {
  if (params.role === 'visitor') {
    return { allowed: true };
  }

  const myDeviceId = getDeviceId();
  const deviceLabel = getDeviceLabel();
  const accountKey = getSessionAccountKey(params);
  const docId = getSessionDocId(accountKey);
  const sessionRef = doc(db, 'settings', docId);
  const sessionToken = generateSessionToken();
  const claimNowMs = Date.now();
  const isAdmin = params.role === 'admin';

  // If daily write quota is already marked as reached, allow login locally and mark pendingVerify
  // so verifyOnServer won't falsely kick out the user while write quota is exhausted.
  if (isFirestoreQuotaExceeded()) {
    persistLocalClaimState(accountKey, sessionToken, claimNowMs, myDeviceId, true);
    return {
      allowed: true,
      sessionToken,
      accountKey
    };
  }

  // If browser reports offline and this is Admin, allow immediate local login with pendingVerify
  // so Admin can always unlock the app even without internet access.
  if (typeof navigator !== 'undefined' && navigator.onLine === false && isAdmin) {
    persistLocalClaimState(accountKey, sessionToken, claimNowMs, myDeviceId, true);
    return {
      allowed: true,
      sessionToken,
      accountKey
    };
  }

  // If browser is online, make sure Firestore network isn't paused from a prior offline toggle
  try {
    await withSessionTimeout(ensureFirestoreNetworkEnabled(isAdmin), 2500, 'enable_network');
  } catch {}

  try {
    let writtenLoginAt = claimNowMs;
    const txResult = await withSessionTimeout(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(sessionRef);
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        if (snap.exists() && !params.forceTakeover) {
          const existing = snap.data() as Partial<DeviceSessionRecord>;
          const lastSeenMs = Number(existing.lastActiveAt || existing.loginAt || 0);
          const isStillAlive = lastSeenMs > 0 && (nowMs - lastSeenMs) <= STALE_SESSION_MS;

          if (
            existing.isActive === true &&
            existing.deviceId &&
            existing.deviceId !== myDeviceId &&
            isStillAlive
          ) {
            return {
              allowed: false,
              activeDeviceLabel: existing.deviceLabel || 'অন্য ডিভাইস',
              loginAt: existing.loginAt
            };
          }
        }

        writtenLoginAt = nowMs;
        const payload = {
          accountKey,
          userId: params.id || accountKey,
          phone: params.phone,
          role: params.role,
          name: params.name || '',
          deviceId: myDeviceId,
          deviceLabel,
          sessionToken,
          isActive: true,
          forcedLogout: false,
          loginAt: nowMs,
          lastActiveAt: nowMs,
          serverLastActiveAt: serverTimestamp(),
          updatedAt: nowIso
        };

        tx.set(sessionRef, payload);
        return { allowed: true };
      }),
      6000,
      'claim_session'
    );

    if (txResult.allowed && isFirestoreQuotaExceeded()) {
      clearFirestoreQuotaExceeded();
    }

    if (!txResult.allowed) {
      const devName = txResult.activeDeviceLabel || 'অন্য ডিভাইস';
      const canForce = isAdmin;
      return {
        allowed: false,
        reason: 'already_active_other_device',
        activeDeviceLabel: devName,
        loginAt: txResult.loginAt,
        canForceTakeover: canForce,
        messageBn: canForce
          ? `এই অ্যাডমিন আইডি অন্য একটি ডিভাইসে (${devName}) এই মুহূর্তে চালু আছে। নিচের বাটনে চাপ দিয়ে আগের ডিভাইস লগআউট করে এখানে লগইন করতে পারবেন।`
          : `এই লগইন আইডি ইতিমধ্যে অন্য একটি ডিভাইসে (${devName}) চালু আছে। একসাথে শুধুমাত্র ১টি ডিভাইসে লগইন করা যাবে। আগের ডিভাইস থেকে লগআউট করে আবার চেষ্টা করুন।`,
        messageEn: canForce
          ? `This admin account is currently active on another device (${devName}). Tap below to sign out that device and log in here.`
          : `This account is already logged in on another device (${devName}). Only 1 device is allowed at a time. Please log out from the previous device first.`
      };
    }

    persistLocalClaimState(accountKey, sessionToken, writtenLoginAt, myDeviceId, false);

    return {
      allowed: true,
      sessionToken,
      accountKey
    };
  } catch (err) {
    console.warn('[DeviceSession] Transaction claim failed:', err);

    if (isQuotaExceededError(err)) {
      setFirestoreQuotaExceeded();
      persistLocalClaimState(accountKey, sessionToken, claimNowMs, myDeviceId, true);
      return {
        allowed: true,
        sessionToken,
        accountKey
      };
    }

    // Never lock out the master Admin due to offline mode, slow network, or transient transaction failure.
    // Once connected, verifyOnServer / real-time listener will reconcile the active session automatically.
    if (isAdmin) {
      persistLocalClaimState(accountKey, sessionToken, claimNowMs, myDeviceId, true);
      return {
        allowed: true,
        sessionToken,
        accountKey
      };
    }

    if (isOfflineNetworkError(err) || isTimeoutError(err)) {
      const isOfflineModeOn = safeStorage.getItem('protyasha_offline_mode') === 'true';
      const lastVerifiedKey = readSafeSessionItem(VERIFIED_ACCOUNT_KEY);
      if (isOfflineModeOn && lastVerifiedKey === accountKey) {
        persistLocalClaimState(accountKey, sessionToken, claimNowMs, myDeviceId, true);
        return { allowed: true, sessionToken, accountKey };
      }

      return {
        allowed: false,
        reason: 'offline_unverified',
        messageBn: 'এক-ডিভাইস লগইন যাচাইয়ের জন্য ইন্টারনেট সংযোগ প্রয়োজন। দয়া করে ইন্টারনেট চালু করে চেষ্টা করুন।',
        messageEn: 'Internet connection is required to verify single-device login. Please connect and retry.'
      };
    }

    return {
      allowed: false,
      reason: 'error',
      messageBn: 'ডিভাইস সেশন যাচাই করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      messageEn: 'Could not verify device session. Please try again.'
    };
  }
}

/**
 * Releases the active device lock ONLY if the current device owns it.
 */
export async function releaseDeviceSession(user: UserSession | null): Promise<void> {
  if (!user || user.role === 'visitor') return;

  const myDeviceId = getDeviceId();
  const accountKey = getSessionAccountKey({
    id: user.id,
    phone: user.phone,
    role: user.role
  });
  const docId = getSessionDocId(accountKey);
  const sessionRef = doc(db, 'settings', docId);

  clearLocalClaimState(accountKey);

  try {
    await withSessionTimeout(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(sessionRef);
        if (!snap.exists()) return;
        const existing = snap.data() as Partial<DeviceSessionRecord>;
        if (existing.deviceId === myDeviceId || !existing.deviceId) {
          tx.set(sessionRef, {
            accountKey,
            userId: user.id || accountKey,
            phone: user.phone || '',
            role: user.role,
            name: user.name || '',
            deviceId: '',
            deviceLabel: '',
            sessionToken: '',
            isActive: false,
            forcedLogout: false,
            loginAt: existing.loginAt || Date.now(),
            lastActiveAt: Date.now(),
            updatedAt: new Date().toISOString()
          });
        }
      }),
      2500,
      'release_session'
    );
  } catch (err) {
    console.warn('[DeviceSession] Release notice:', err);
  }
}

/**
 * Admin action: remotely unlocks/forces logout of a user's active device session.
 */
export async function adminForceReleaseSession(params: {
  id?: string;
  phone?: string;
  role?: UserRole;
  name?: string;
}): Promise<void> {
  const accountKey = getSessionAccountKey(params);
  const docId = getSessionDocId(accountKey);
  const sessionRef = doc(db, 'settings', docId);
  const nowMs = Date.now();

  await safeSetDoc(sessionRef, {
    accountKey,
    userId: params.id || accountKey,
    phone: params.phone || '',
    role: params.role || 'user',
    name: params.name || '',
    deviceId: '',
    deviceLabel: '',
    sessionToken: '',
    isActive: false,
    forcedLogout: true,
    loginAt: nowMs,
    lastActiveAt: nowMs,
    updatedAt: new Date(nowMs).toISOString()
  });
}

/**
 * Updates heartbeat timestamp if this device owns the session.
 */
export async function sendSessionHeartbeat(user: UserSession | null): Promise<void> {
  if (!user || user.role === 'visitor') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (safeStorage.getItem('protyasha_offline_mode') === 'true') return;
  if (isFirestoreQuotaExceeded()) return;

  const myDeviceId = getDeviceId();
  const accountKey = getSessionAccountKey({
    id: user.id,
    phone: user.phone,
    role: user.role
  });
  const docId = getSessionDocId(accountKey);
  const sessionRef = doc(db, 'settings', docId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(sessionRef);
      if (!snap.exists()) return;
      const existing = snap.data() as Partial<DeviceSessionRecord>;
      if (existing.isActive === true && existing.deviceId === myDeviceId) {
        const nowMs = Date.now();
        tx.set(
          sessionRef,
          {
            lastActiveAt: nowMs,
            serverLastActiveAt: serverTimestamp(),
            deviceLabel: getDeviceLabel(),
            updatedAt: new Date(nowMs).toISOString()
          },
          { merge: true }
        );
      }
    });
  } catch {}
}

/**
 * Verifies or claims active session on app boot / reconnect, and watches real-time
 * lock changes so a device is immediately signed out if unlocked or owned by another device.
 */
export function startDeviceSessionGuard(
  user: UserSession,
  onInvalidated: (reason: 'other_device' | 'forced_logout', otherDeviceLabel?: string) => void
): () => void {
  if (!user || user.role === 'visitor') {
    return () => {};
  }

  const myDeviceId = getDeviceId();
  const accountKey = getSessionAccountKey({
    id: user.id,
    phone: user.phone,
    role: user.role
  });
  const docId = getSessionDocId(accountKey);
  const sessionRef = doc(db, 'settings', docId);
  let unsubscribed = false;
  let invalidated = false;

  const getLocalContext = () => {
    const runtimeClaim = runtimeSessionClaims.get(accountKey);
    const verifiedAccount = readSafeSessionItem(VERIFIED_ACCOUNT_KEY);
    const matchesAccount = !verifiedAccount || verifiedAccount === accountKey;
    const token =
      runtimeClaim?.sessionToken ||
      (matchesAccount ? readSafeSessionItem(SESSION_TOKEN_KEY) : null) ||
      '';
    const loginAt =
      runtimeClaim?.loginAt ||
      (matchesAccount ? Number(readSafeSessionItem(SESSION_LOGIN_AT_KEY) || 0) : 0);
    const pendingVerify =
      Boolean(runtimeClaim?.pendingVerify) ||
      (matchesAccount && readSafeSessionItem(PENDING_VERIFY_KEY) === 'true');
    return { token, loginAt, pendingVerify };
  };

  const triggerInvalidate = (reason: 'other_device' | 'forced_logout', otherLabel?: string) => {
    if (unsubscribed || invalidated) return;
    invalidated = true;
    clearLocalClaimState(accountKey);
    onInvalidated(reason, otherLabel);
  };

  // Initial server check (handles legacy sessions & offline/quota-pending logins upon reconnect)
  const verifyOnServer = async () => {
    if (safeStorage.getItem('protyasha_offline_mode') === 'true') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    try {
      const serverSnap = await getDocFromServer(sessionRef);
      if (unsubscribed || invalidated) return;

      const { token: myToken, loginAt: myLoginAt, pendingVerify } = getLocalContext();

      if (!serverSnap.exists()) {
        // Legacy session before single-device lock existed -> claim for this device
        const claimed = await claimDeviceSession({
          id: user.id,
          phone: user.phone,
          role: user.role,
          name: user.name
        });
        if (!claimed.allowed && claimed.reason === 'already_active_other_device') {
          triggerInvalidate('other_device', claimed.activeDeviceLabel);
        }
        return;
      }

      const data = serverSnap.data() as Partial<DeviceSessionRecord>;

      // If this server doc carries our exact session token, it is 100% owned by this device/tab.
      if (data.isActive === true && data.sessionToken && myToken && data.sessionToken === myToken) {
        persistLocalClaimState(accountKey, myToken, myLoginAt || Number(data.loginAt || Date.now()), myDeviceId, false);
        return;
      }

      if (data.isActive === true && data.deviceId && data.deviceId !== myDeviceId) {
        const remoteLoginAt = Number(data.loginAt || 0);
        const isFreshLocalClaim =
          myLoginAt > 0 && remoteLoginAt > 0 && remoteLoginAt < myLoginAt - 1500;
        if (isFreshLocalClaim && pendingVerify) {
          const claimed = await claimDeviceSession({
            id: user.id,
            phone: user.phone,
            role: user.role,
            name: user.name
          });
          if (!claimed.allowed && claimed.reason === 'already_active_other_device') {
            triggerInvalidate('other_device', claimed.activeDeviceLabel);
          }
          return;
        }
        triggerInvalidate('other_device', data.deviceLabel);
        return;
      }

      if (data.isActive === false && data.forcedLogout === true) {
        const remoteEventAt = Number(data.lastActiveAt || data.loginAt || 0);
        // Ignore stale forcedLogout timestamps that happened BEFORE our latest valid login
        if (myLoginAt > 0 && remoteEventAt > 0 && remoteEventAt < myLoginAt - 1500) {
          const claimed = await claimDeviceSession({
            id: user.id,
            phone: user.phone,
            role: user.role,
            name: user.name
          });
          if (!claimed.allowed && claimed.reason === 'already_active_other_device') {
            triggerInvalidate('other_device', claimed.activeDeviceLabel);
          }
          return;
        }
        triggerInvalidate('forced_logout');
        return;
      }

      if (data.isActive === false) {
        const isVeryFreshLogin = myLoginAt > 0 && Date.now() - myLoginAt < 20000;
        const ownedBySameOrReleased = !data.deviceId || data.deviceId === myDeviceId;
        if (
          pendingVerify ||
          isVeryFreshLogin ||
          isFirestoreQuotaExceeded() ||
          (ownedBySameOrReleased && Boolean(myToken || myLoginAt))
        ) {
          const claimed = await claimDeviceSession({
            id: user.id,
            phone: user.phone,
            role: user.role,
            name: user.name
          });
          if (!claimed.allowed && claimed.reason === 'already_active_other_device') {
            triggerInvalidate('other_device', claimed.activeDeviceLabel);
          }
        } else {
          // Session was released elsewhere/previously
          triggerInvalidate('forced_logout');
        }
      } else if (data.isActive === true && data.deviceId === myDeviceId) {
        persistLocalClaimState(
          accountKey,
          data.sessionToken || myToken || generateSessionToken(),
          myLoginAt || Number(data.loginAt || Date.now()),
          myDeviceId,
          false
        );
      }
    } catch {}
  };

  verifyOnServer();

  const unsubSnapshot = onSnapshot(
    sessionRef,
    (snap) => {
      if (unsubscribed || invalidated) return;
      if (!snap.exists()) return;
      // Always ignore local persistent/memory cache snapshots (e.g. stale pre-login state right after runTransaction)
      if (snap.metadata.fromCache) {
        return;
      }

      const data = snap.data() as Partial<DeviceSessionRecord>;
      const { token: myToken, loginAt: myLoginAt, pendingVerify } = getLocalContext();

      // Our own active session token — never invalidate
      if (data.isActive === true && data.sessionToken && myToken && data.sessionToken === myToken) {
        return;
      }

      if (data.isActive === true && data.deviceId && data.deviceId !== myDeviceId) {
        const remoteLoginAt = Number(data.loginAt || 0);
        if (pendingVerify && myLoginAt > 0 && remoteLoginAt > 0 && remoteLoginAt < myLoginAt - 1500) {
          return;
        }
        triggerInvalidate('other_device', data.deviceLabel);
      } else if (data.isActive === false && data.forcedLogout === true) {
        const remoteEventAt = Number(data.lastActiveAt || data.loginAt || 0);
        if (myLoginAt > 0 && remoteEventAt > 0 && remoteEventAt < myLoginAt - 1500) {
          return;
        }
        triggerInvalidate('forced_logout');
      }
    },
    (err) => {
      console.warn('[DeviceSession] Listener warning:', err);
    }
  );

  let lastFocusHeartbeatAt = 0;
  const triggerThrottledHeartbeat = (minGapMs = 25000) => {
    if (unsubscribed || invalidated) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastFocusHeartbeatAt >= minGapMs) {
      lastFocusHeartbeatAt = now;
      sendSessionHeartbeat(user);
    }
  };

  const handleOnline = () => {
    verifyOnServer();
  };
  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      triggerThrottledHeartbeat(15000);
    }
  };
  const handleFocus = () => {
    triggerThrottledHeartbeat(15000);
  };
  const handleInteraction = () => {
    triggerThrottledHeartbeat(30000);
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pointerdown', handleInteraction, { passive: true });
    window.addEventListener('keydown', handleInteraction, { passive: true });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  const heartbeatInterval = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      if (!isFirestoreQuotaExceeded()) {
        lastFocusHeartbeatAt = Date.now();
        sendSessionHeartbeat(user);
      }
    }
  }, 45000);

  return () => {
    unsubscribed = true;
    unsubSnapshot();
    clearInterval(heartbeatInterval);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}

/**
 * Subscribe to all currently active device sessions (used in Admin UserManagementModal & AuditLogModal).
 */
export function subscribeActiveDeviceSessions(
  onUpdate: (sessionsByKey: Record<string, DeviceSessionRecord>) => void
): () => void {
  const myDeviceId = getDeviceId();
  const q = query(collection(db, 'settings'), where('isActive', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, DeviceSessionRecord> = {};
      snap.forEach((docSnap) => {
        if (!docSnap.id.startsWith('active_session_')) return;
        const data = docSnap.data() as DeviceSessionRecord;
        if (data && data.accountKey && data.isActive) {
          const srvMs = readTimestampMillis((data as any).serverLastActiveAt);
          if (data.deviceId === myDeviceId && srvMs > 0 && Number(data.lastActiveAt || 0) > 0) {
            const drift = srvMs - Number(data.lastActiveAt);
            if (Math.abs(drift) < 24 * 60 * 60 * 1000) {
              serverClockOffsetMs = drift;
              (globalThis as any).__PCN_SERVER_CLOCK_OFFSET_MS__ = drift;
            }
          }
          map[data.accountKey] = data;
        }
      });
      onUpdate(map);
    },
    (err) => {
      console.warn('[DeviceSession] Admin active sessions listener notice:', err);
    }
  );
}
