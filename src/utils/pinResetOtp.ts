import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where
} from 'firebase/firestore';
import {
  AppUser,
  OtpDeviceBlock,
  PinResetRequest,
  StaffAccount,
  UserRole
} from '../types';
import {
  db,
  staffDb,
  safeSetDoc,
  safeDeleteDoc,
  handleFirestoreError,
  OperationType
} from './firebase';
import { getDeviceId, getDeviceLabel } from './deviceSession';
import { getCachedNetworkInfo, resolveClientNetworkInfo } from './presenceAndIpLog';
import { normalizePhoneNumber } from './permissions';
import { getStoredUsers, saveStoredUser } from './userStorage';
import { loadStaffLinksFromCloud, readCachedStaffAccounts, readCachedStaffLinks, syncStaffPinEverywhere } from './staffSync';
import { isActualStaffAccount } from './ownerDueSync';
import { removeBiometricAccount } from './biometricAuth';
import { recordSecurityThreat, sanitizeSafeInput } from './securityShield';
import { safeStorage } from './safeStorage';
import { consumeSmsVerifiedToken, sendSmsOtp, verifySmsOtp } from './smsOtpClient';

export const OTP_COOLDOWN_SEC = 30;
export const MAX_OTP_ATTEMPTS = 5;
export const DEVICE_BLOCK_DURATION_MS = 8 * 60 * 60 * 1000; // 8 Hours
export const OTP_EXPIRY_MS = 30 * 60 * 1000; // 30 Minutes validity window
export const OTP_HELPLINE_PHONE = '01777877207';

const LOCAL_OTP_BLOCK_PREFIX = 'protyasha_otp_block_v1_';
const SMS_RESET_META_PREFIX = 'pcn_sms_reset_meta_';
const smsVerifiedTokens = new Map<string, string>();

function setSmsResetMeta(reqId: string, data: { smsMode: boolean; phone: string; deviceId: string }): void {
  try {
    sessionStorage.setItem(`${SMS_RESET_META_PREFIX}${reqId}`, JSON.stringify(data));
  } catch {}
}

function getSmsResetMeta(reqId: string): { smsMode: boolean; phone: string; deviceId: string } | null {
  try {
    const raw = sessionStorage.getItem(`${SMS_RESET_META_PREFIX}${reqId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.smsMode === true && typeof parsed.phone === 'string') {
      return parsed;
    }
  } catch {}
  return null;
}

function clearSmsResetMeta(reqId: string): void {
  smsVerifiedTokens.delete(reqId);
  try {
    sessionStorage.removeItem(`${SMS_RESET_META_PREFIX}${reqId}`);
  } catch {}
}

interface LocalOtpGuardState {
  attemptsUsed: number;
  blockedUntil: number;
  isBlocked: boolean;
  lastCooldownUntil: number;
  lastReqId?: string;
  lastPhone?: string;
  updatedAtMs: number;
}

export interface ResettableAccountMatch {
  accountId: string;
  accountSource: 'users' | 'staff';
  userName: string;
  phone: string;
  role: UserRole;
  isMasterAdminProtected?: boolean;
  isSuspended?: boolean;
}

export interface OtpDeviceBlockStatus {
  deviceId: string;
  deviceLabel: string;
  isBlocked: boolean;
  blockedUntil: number;
  remainingMs: number;
  attemptsUsed: number;
  maxAttempts: number;
  cooldownRemainingSec: number;
}

function sanitizeIdPart(raw: string, maxLen = 48): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_');
  return cleaned.slice(0, maxLen) || 'x';
}

function sanitizeShortText(raw: unknown, maxLen: number, fallback = ''): string {
  const cleaned = sanitizeSafeInput(String(raw ?? ''), maxLen);
  return cleaned || fallback;
}

export function getOtpBlockStorageKey(deviceId: string): string {
  return `${LOCAL_OTP_BLOCK_PREFIX}${sanitizeIdPart(deviceId, 64)}`;
}

function readLocalOtpGuard(deviceId: string): LocalOtpGuardState {
  const fallback: LocalOtpGuardState = {
    attemptsUsed: 0,
    blockedUntil: 0,
    isBlocked: false,
    lastCooldownUntil: 0,
    updatedAtMs: 0
  };
  try {
    const raw = safeStorage.getItem(getOtpBlockStorageKey(deviceId));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalOtpGuardState>;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const now = Date.now();
    const blockedUntil = Number(parsed.blockedUntil || 0);
    // If an 8h block has naturally expired, auto-reset attempts counter cleanly
    if (parsed.isBlocked && blockedUntil > 0 && blockedUntil <= now) {
      const resetState: LocalOtpGuardState = {
        attemptsUsed: 0,
        blockedUntil: 0,
        isBlocked: false,
        lastCooldownUntil: Number(parsed.lastCooldownUntil || 0),
        lastReqId: parsed.lastReqId,
        lastPhone: parsed.lastPhone,
        updatedAtMs: now
      };
      writeLocalOtpGuard(deviceId, resetState);
      return resetState;
    }
    return {
      attemptsUsed: Math.max(0, Number(parsed.attemptsUsed || 0)),
      blockedUntil,
      isBlocked: Boolean(parsed.isBlocked && blockedUntil > now),
      lastCooldownUntil: Number(parsed.lastCooldownUntil || 0),
      lastReqId: parsed.lastReqId,
      lastPhone: parsed.lastPhone,
      updatedAtMs: Number(parsed.updatedAtMs || 0)
    };
  } catch {
    return fallback;
  }
}

function writeLocalOtpGuard(deviceId: string, state: LocalOtpGuardState): void {
  try {
    safeStorage.setItem(getOtpBlockStorageKey(deviceId), JSON.stringify(state));
  } catch {}
}

/**
 * Generates a cryptographically random 6-digit numeric OTP on every send/resend.
 */
export function generateRandomOtp(length = 6): string {
  const digits = '0123456789';
  const out: string[] = [];
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const buf = new Uint32Array(length);
    window.crypto.getRandomValues(buf);
    for (let i = 0; i < length; i++) {
      out.push(digits[buf[i] % 10]);
    }
    return out.join('');
  }
  for (let i = 0; i < length; i++) {
    out.push(digits[Math.floor(Math.random() * 10)]);
  }
  return out.join('');
}

export function buildPinResetDocId(phone: string, deviceId: string): string {
  const norm = normalizePhoneNumber(phone) || sanitizeIdPart(phone, 24);
  const dev = sanitizeIdPart(deviceId, 48);
  return `otp_${sanitizeIdPart(norm, 28)}_${dev}`.slice(0, 128);
}

export function isMasterAdminIdentifier(rawInput: string, role?: UserRole): boolean {
  const clean = String(rawInput || '').trim().toLowerCase();
  const norm = normalizePhoneNumber(clean);
  const isMasterPhoneOrAlias =
    clean === 'admin' ||
    clean === 'admin-master' ||
    clean === 'admin-primary' ||
    clean === '01777877207' ||
    norm === '01777877207';
  return isMasterPhoneOrAlias || role === 'admin';
}

export function formatRemainingDuration(ms: number, isBn: boolean): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return isBn
      ? `${hrs} ঘণ্টা ${pad(mins)} মিনিট ${pad(secs)} সেকেন্ড`
      : `${hrs}h ${pad(mins)}m ${pad(secs)}s`;
  }
  if (mins > 0) {
    return isBn ? `${pad(mins)} মিনিট ${pad(secs)} সেকেন্ড` : `${pad(mins)}m ${pad(secs)}s`;
  }
  return isBn ? `${secs} সেকেন্ড` : `${secs}s`;
}

async function resolveSafeNetworkIp(): Promise<string> {
  const cached = getCachedNetworkInfo();
  if (cached?.ip) return sanitizeShortText(cached.ip, 64, 'unknown');
  try {
    const net = await resolveClientNetworkInfo();
    return sanitizeShortText(net.ip, 64, 'unknown');
  } catch {
    return 'unknown';
  }
}

/**
 * Checks whether the current device is blocked for 8 hours (synchronizing local cache & Firestore).
 * Allows Admin remote unblock to immediately restore access.
 */
export async function getOtpDeviceBlockStatus(): Promise<OtpDeviceBlockStatus> {
  const rawDeviceId = getDeviceId();
  const deviceId = sanitizeIdPart(rawDeviceId, 120);
  const deviceLabel = sanitizeShortText(getDeviceLabel(), 150, 'Browser');
  const now = Date.now();

  let local = readLocalOtpGuard(deviceId);

  try {
    const blockRef = doc(db, 'otp_device_blocks', deviceId);
    const snap = await getDocFromServer(blockRef).catch(() => getDoc(blockRef));
    if (snap.exists()) {
      const remote = snap.data() as OtpDeviceBlock;
      const remoteUpdatedMs = Date.parse(remote.updatedAt || '') || 0;
      const remoteBlockedUntil = Number(remote.blockedUntil || 0);
      const remoteActiveBlock = Boolean(remote.isBlocked && remoteBlockedUntil > now);

      if (!remote.isBlocked && remoteUpdatedMs >= local.updatedAtMs) {
        // Admin unblocked remotely or reset after successful PIN reset
        local = {
          attemptsUsed: Math.max(0, Number(remote.attemptsUsed || 0)),
          blockedUntil: 0,
          isBlocked: false,
          lastCooldownUntil: local.lastCooldownUntil,
          lastReqId: local.lastReqId,
          lastPhone: local.lastPhone,
          updatedAtMs: Math.max(now, remoteUpdatedMs)
        };
        writeLocalOtpGuard(deviceId, local);
      } else if (remoteActiveBlock) {
        local = {
          ...local,
          attemptsUsed: Math.max(local.attemptsUsed, Number(remote.attemptsUsed || MAX_OTP_ATTEMPTS)),
          blockedUntil: Math.max(local.blockedUntil, remoteBlockedUntil),
          isBlocked: true,
          updatedAtMs: Math.max(local.updatedAtMs, remoteUpdatedMs)
        };
        writeLocalOtpGuard(deviceId, local);
      } else if (remote.isBlocked && remoteBlockedUntil > 0 && remoteBlockedUntil <= now) {
        // Remote 8-hour lock expired naturally
        local = {
          ...local,
          attemptsUsed: 0,
          blockedUntil: 0,
          isBlocked: false,
          updatedAtMs: now
        };
        writeLocalOtpGuard(deviceId, local);
      } else {
        const mergedAttempts = Math.max(local.attemptsUsed, Number(remote.attemptsUsed || 0));
        if (mergedAttempts !== local.attemptsUsed) {
          local = { ...local, attemptsUsed: mergedAttempts };
          writeLocalOtpGuard(deviceId, local);
        }
      }
    }
  } catch {
    // Offline fallback uses local guard state seamlessly
  }

  const isBlocked = Boolean(local.isBlocked && local.blockedUntil > now);
  const remainingMs = isBlocked ? Math.max(0, local.blockedUntil - now) : 0;
  const cooldownRemainingSec =
    local.lastCooldownUntil > now ? Math.max(0, Math.ceil((local.lastCooldownUntil - now) / 1000)) : 0;

  return {
    deviceId,
    deviceLabel,
    isBlocked,
    blockedUntil: isBlocked ? local.blockedUntil : 0,
    remainingMs,
    attemptsUsed: isBlocked ? Math.max(MAX_OTP_ATTEMPTS, local.attemptsUsed) : local.attemptsUsed,
    maxAttempts: MAX_OTP_ATTEMPTS,
    cooldownRemainingSec
  };
}

async function persistDeviceBlockRecord(params: {
  deviceId: string;
  deviceLabel: string;
  attemptsUsed: number;
  blockedUntil: number;
  isBlocked: boolean;
  phone?: string;
  userName?: string;
  reason?: string;
}): Promise<void> {
  const now = Date.now();
  const ip = await resolveSafeNetworkIp();
  const payload: OtpDeviceBlock = {
    id: params.deviceId,
    deviceId: params.deviceId,
    deviceLabel: sanitizeShortText(params.deviceLabel, 150, 'Browser'),
    ip,
    phone: params.phone ? sanitizeShortText(params.phone, 32) : null,
    userName: params.userName ? sanitizeShortText(params.userName, 150) : null,
    attemptsUsed: Math.min(50, Math.max(0, Math.floor(params.attemptsUsed))),
    blockedUntil: Math.max(0, Math.floor(params.blockedUntil)),
    isBlocked: Boolean(params.isBlocked),
    reason: params.reason ? sanitizeShortText(params.reason, 300) : null,
    updatedAt: new Date(now).toISOString()
  };

  await safeSetDoc(doc(db, 'otp_device_blocks', params.deviceId), payload);
}

async function triggerEightHourDeviceBlock(params: {
  deviceId: string;
  deviceLabel: string;
  attemptsUsed: number;
  phone?: string;
  userName?: string;
  reasonBn: string;
}): Promise<OtpDeviceBlockStatus> {
  const now = Date.now();
  const blockedUntil = now + DEVICE_BLOCK_DURATION_MS;

  const prev = readLocalOtpGuard(params.deviceId);
  writeLocalOtpGuard(params.deviceId, {
    ...prev,
    attemptsUsed: params.attemptsUsed,
    blockedUntil,
    isBlocked: true,
    updatedAtMs: now
  });

  await persistDeviceBlockRecord({
    deviceId: params.deviceId,
    deviceLabel: params.deviceLabel,
    attemptsUsed: params.attemptsUsed,
    blockedUntil,
    isBlocked: true,
    phone: params.phone,
    userName: params.userName,
    reason: params.reasonBn
  }).catch(() => {});

  await recordSecurityThreat({
    threatType: 'brute_force_pin',
    severity: 'high',
    titleBn: 'পিন রিসেট OTP অপব্যবহারে ডিভাইস ৮ ঘণ্টার জন্য ব্লক হয়েছে',
    titleEn: 'Device Blocked for 8 Hours Due to OTP Abuse',
    details: `${params.attemptsUsed} বার OTP চেষ্টার কারণে ডিভাইস (${params.deviceLabel}) ৮ ঘণ্টার জন্য ব্লক করা হয়েছে। ফোন: ${params.phone || 'অজানা'}।`,
    target: sanitizeShortText(params.phone || 'pin_reset', 120),
    blocked: true,
    actionTaken: '৮ ঘণ্টার জন্য ডিভাইস ব্লক',
    dedupeKey: `otp_block_${params.deviceId}`
  }).catch(() => {});

  return {
    deviceId: params.deviceId,
    deviceLabel: params.deviceLabel,
    isBlocked: true,
    blockedUntil,
    remainingMs: DEVICE_BLOCK_DURATION_MS,
    attemptsUsed: params.attemptsUsed,
    maxAttempts: MAX_OTP_ATTEMPTS,
    cooldownRemainingSec: 0
  };
}

/**
 * Looks up a registered account in `users` or `staff` by mobile number.
 * Protects Master Admin credentials from unauthenticated PIN resets.
 */
export async function findResettableAccountByPhone(rawPhone: string): Promise<ResettableAccountMatch | null> {
  const trimmed = String(rawPhone || '').trim();
  const norm = normalizePhoneNumber(trimmed);
  if (!trimmed || (norm.length < 6 && trimmed.toLowerCase() !== 'admin')) {
    return null;
  }

  if (isMasterAdminIdentifier(trimmed)) {
    return {
      accountId: 'admin-master',
      accountSource: 'users',
      userName: 'প্রত্যাশা অ্যাডমিন',
      phone: '01777877207',
      role: 'admin',
      isMasterAdminProtected: true
    };
  }

  // 1. Check Firestore `users`
  try {
    const usersRef = collection(db, 'users');
    const exactSnap = await getDocs(query(usersRef, where('phone', '==', trimmed)));
    let matchedDoc: (typeof exactSnap.docs)[number] | undefined = exactSnap.docs[0];

    if (!matchedDoc && norm.length >= 6) {
      const allSnap = await getDocs(usersRef);
      matchedDoc = allSnap.docs.find((d) => normalizePhoneNumber(d.data()?.phone) === norm);
    }

    if (matchedDoc) {
      const data = matchedDoc.data() as AppUser;
      const role = (data.role || 'user') as UserRole;
      if (isMasterAdminIdentifier(data.phone || matchedDoc.id, role)) {
        return {
          accountId: matchedDoc.id,
          accountSource: 'users',
          userName: data.name || 'অ্যাডমিন',
          phone: data.phone || trimmed,
          role: 'admin',
          isMasterAdminProtected: true
        };
      }
      return {
        accountId: matchedDoc.id,
        accountSource: 'users',
        userName: sanitizeShortText(data.name, 150, 'ব্যবহারকারী'),
        phone: sanitizeShortText(data.phone || trimmed, 32),
        role,
        isSuspended: data.status === 'suspended'
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }

  // 2. Fallback to local stored users
  const localUser = getStoredUsers().find(
    (u) => u.phone === trimmed || (norm.length >= 6 && normalizePhoneNumber(u.phone) === norm)
  );
  if (localUser) {
    if (isMasterAdminIdentifier(localUser.phone || localUser.id, localUser.role)) {
      return {
        accountId: localUser.id,
        accountSource: 'users',
        userName: localUser.name || 'অ্যাডমিন',
        phone: localUser.phone || trimmed,
        role: 'admin',
        isMasterAdminProtected: true
      };
    }
    return {
      accountId: localUser.id,
      accountSource: 'users',
      userName: sanitizeShortText(localUser.name, 150, 'ব্যবহারকারী'),
      phone: sanitizeShortText(localUser.phone || trimmed, 32),
      role: localUser.role || 'user',
      isSuspended: localUser.status === 'suspended'
    };
  }

  // 3. Check unified `staff` directory
  let staffList: StaffAccount[] = readCachedStaffAccounts();
  try {
    const snap = await getDocs(collection(staffDb, 'staff'));
    const cloudStaff: StaffAccount[] = [];
    snap.forEach((docSnap) => {
      const sData = docSnap.data() as StaffAccount;
      if (sData && (sData.id || docSnap.id) && sData.name) {
        cloudStaff.push({ ...sData, id: String(sData.id || docSnap.id) });
      }
    });
    if (cloudStaff.length > 0) staffList = cloudStaff;
  } catch {}

  const matchedStaff = staffList.find((s) => {
    if (!isActualStaffAccount(s)) return false;
    return normalizePhoneNumber(s.phone) === norm;
  });

  if (matchedStaff) {
    return {
      accountId: String(matchedStaff.id),
      accountSource: 'staff',
      userName: sanitizeShortText(matchedStaff.name, 150, 'স্টাফ'),
      phone: sanitizeShortText(matchedStaff.phone || trimmed, 32),
      role: 'staff',
      isSuspended: matchedStaff.isActive === false
    };
  }

  return null;
}

export interface RequestOtpOutcome {
  success: boolean;
  request?: PinResetRequest;
  blockStatus: OtpDeviceBlockStatus;
  errorType?:
    | 'blocked_8h'
    | 'cooldown'
    | 'master_admin_protected'
    | 'account_suspended'
    | 'account_not_found'
    | 'invalid_phone'
    | 'network_error';
  messageBn: string;
  messageEn: string;
}

/**
 * Sends or resends a random 6-digit OTP to Admin Panel (`pin_reset_requests`).
 * Enforces 30-second countdown between requests and locks the device for 8 hours on the 5th attempt.
 */
export async function requestPinResetOtp(rawPhone: string): Promise<RequestOtpOutcome> {
  const cleanPhone = String(rawPhone || '').trim();
  const norm = normalizePhoneNumber(cleanPhone);
  const blockStatus = await getOtpDeviceBlockStatus();

  if (blockStatus.isBlocked) {
    const durBn = formatRemainingDuration(blockStatus.remainingMs, true);
    const durEn = formatRemainingDuration(blockStatus.remainingMs, false);
    return {
      success: false,
      blockStatus,
      errorType: 'blocked_8h',
      messageBn: `অতিরিক্ত বার চেষ্টার কারণে এই ডিভাইসটি ৮ ঘণ্টার জন্য ব্লক করা হয়েছে। অনুগ্রহ করে ${durBn} পর আবার চেষ্টা করুন।`,
      messageEn: `This device is blocked for 8 hours due to repeated attempts. Try again in ${durEn}.`
    };
  }

  if (blockStatus.cooldownRemainingSec > 0) {
    return {
      success: false,
      blockStatus,
      errorType: 'cooldown',
      messageBn: `অনুগ্রহ করে ${blockStatus.cooldownRemainingSec} সেকেন্ড অপেক্ষা করে আবার OTP পাঠান।`,
      messageEn: `Please wait ${blockStatus.cooldownRemainingSec}s before requesting a new OTP.`
    };
  }

  if (!cleanPhone || norm.length < 10) {
    return {
      success: false,
      blockStatus,
      errorType: 'invalid_phone',
      messageBn: 'অনুগ্রহ করে সঠিক ১১ সংখ্যার মোবাইল নাম্বার লিখুন।',
      messageEn: 'Please enter a valid 11-digit mobile number.'
    };
  }

  const account = await findResettableAccountByPhone(cleanPhone);
  if (!account) {
    return {
      success: false,
      blockStatus,
      errorType: 'account_not_found',
      messageBn: 'এই মোবাইল নাম্বারে কোনো নিবন্ধিত অ্যাকাউন্ট পাওয়া যায়নি।',
      messageEn: 'No registered account found for this mobile number.'
    };
  }

  if (account.isMasterAdminProtected) {
    return {
      success: false,
      blockStatus,
      errorType: 'master_admin_protected',
      messageBn:
        'প্রধান অ্যাডমিন অ্যাকাউন্ট নিরাপত্তার কারণে এখান থেকে রিসেট করা যাবে না। প্রোফাইল > এডমিন সিকিউরিটি সেটিংস থেকে পিন পরিবর্তন করুন।',
      messageEn:
        'Master Admin PIN cannot be reset from login for security. Please change it inside Profile > Admin Settings.'
    };
  }

  if (account.isSuspended) {
    return {
      success: false,
      blockStatus,
      errorType: 'account_suspended',
      messageBn: 'আপনার অ্যাকাউন্টটি স্থগিত রয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।',
      messageEn: 'Your account is suspended. Please contact admin.'
    };
  }

  const nextAttempts = blockStatus.attemptsUsed + 1;
  if (nextAttempts >= MAX_OTP_ATTEMPTS) {
    const blocked = await triggerEightHourDeviceBlock({
      deviceId: blockStatus.deviceId,
      deviceLabel: blockStatus.deviceLabel,
      attemptsUsed: nextAttempts,
      phone: account.phone,
      userName: account.userName,
      reasonBn: `৫ম বার OTP চেষ্টার কারণে ডিভাইস ৮ ঘণ্টার জন্য ব্লক হয়েছে`
    });
    return {
      success: false,
      blockStatus: blocked,
      errorType: 'blocked_8h',
      messageBn:
        '৫ বার চেষ্টা পূর্ণ হওয়ায় নিরাপত্তার জন্য এই ডিভাইসটি ৮ ঘণ্টার জন্য ব্লক করা হয়েছে। জরুরি সহায়তায় ০১৭৭৭৮৭৭২০৭ নম্বরে কল করুন।',
      messageEn:
        'Maximum 5 attempts reached. This device is now blocked for 8 hours. Call 01777877207 for help.'
    };
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const cooldownUntil = now + OTP_COOLDOWN_SEC * 1000;
  const expiresAt = now + OTP_EXPIRY_MS;
  const reqId = buildPinResetDocId(account.phone, blockStatus.deviceId);
  const ip = await resolveSafeNetworkIp();

  // Primary path: send cryptographically random 6-digit OTP directly via server-side MRAM SMS gateway
  const smsResult = await sendSmsOtp('reset', account.phone, blockStatus.deviceId);
  const sentViaSms = smsResult.success;

  // Fallback path (only if SMS is unconfigured or gateway failed): Admin Panel manual OTP
  const otpCode = sentViaSms ? 'SMS-SENT' : generateRandomOtp(6);

  // Check if a request doc already exists so we preserve createdAt & wrongVerifyCount cleanly
  let existingCreatedAt = nowIso;
  let existingWrongCount = 0;
  try {
    const prevSnap = await getDoc(doc(db, 'pin_reset_requests', reqId));
    if (prevSnap.exists()) {
      const prevData = prevSnap.data() as Partial<PinResetRequest>;
      if (prevData.createdAt && typeof prevData.createdAt === 'string') {
        existingCreatedAt = prevData.createdAt;
      }
      if (prevData.status === 'pending' || prevData.status === 'verified') {
        existingWrongCount = Number(prevData.wrongVerifyCount || 0);
      }
    }
  } catch {}

  const requestDoc: PinResetRequest = {
    id: reqId,
    accountId: sanitizeShortText(account.accountId, 128),
    accountSource: account.accountSource,
    userName: sanitizeShortText(account.userName, 150, 'ব্যবহারকারী'),
    phone: sanitizeShortText(account.phone, 32),
    role: account.role,
    otpCode,
    status: 'pending',
    attemptCount: nextAttempts,
    wrongVerifyCount: existingWrongCount,
    deviceId: blockStatus.deviceId,
    deviceLabel: blockStatus.deviceLabel,
    ip,
    lastSentAt: now,
    cooldownUntil,
    expiresAt,
    verifiedAt: null,
    completedAt: null,
    createdAt: existingCreatedAt,
    updatedAt: nowIso
  };

  try {
    await safeSetDoc(doc(db, 'pin_reset_requests', reqId), requestDoc);
  } catch (err) {
    // If OTP was already delivered via direct SMS, do not fail the reset flow just because Firestore is unavailable/quota-limited
    if (!sentViaSms) {
      handleFirestoreError(err, OperationType.WRITE, `pin_reset_requests/${reqId}`);
      return {
        success: false,
        blockStatus,
        errorType: 'network_error',
        messageBn: 'ইন্টারনেট বা সার্ভার সংযোগের কারণে OTP পাঠানো যায়নি। পুনরায় চেষ্টা করুন।',
        messageEn: 'Failed to send OTP due to connection error. Please retry.'
      };
    }
  }

  if (sentViaSms) {
    setSmsResetMeta(reqId, { smsMode: true, phone: account.phone, deviceId: blockStatus.deviceId });
    smsVerifiedTokens.delete(reqId);
  } else {
    clearSmsResetMeta(reqId);
  }

  writeLocalOtpGuard(blockStatus.deviceId, {
    attemptsUsed: nextAttempts,
    blockedUntil: 0,
    isBlocked: false,
    lastCooldownUntil: cooldownUntil,
    lastReqId: reqId,
    lastPhone: account.phone,
    updatedAtMs: now
  });

  await persistDeviceBlockRecord({
    deviceId: blockStatus.deviceId,
    deviceLabel: blockStatus.deviceLabel,
    attemptsUsed: nextAttempts,
    blockedUntil: 0,
    isBlocked: false,
    phone: account.phone,
    userName: account.userName
  }).catch(() => {});

  const nextStatus: OtpDeviceBlockStatus = {
    ...blockStatus,
    attemptsUsed: nextAttempts,
    cooldownRemainingSec: OTP_COOLDOWN_SEC
  };

  return {
    success: true,
    request: requestDoc,
    blockStatus: nextStatus,
    messageBn: sentViaSms
      ? smsResult.messageBn
      : `SMS পাঠানো যায়নি (${smsResult.messageBn}) — তাই বিকল্প হিসেবে OTP অ্যাডমিন প্যানেলে পাঠানো হয়েছে (${OTP_HELPLINE_PHONE})।`,
    messageEn: sentViaSms
      ? smsResult.messageEn
      : `SMS failed (${smsResult.messageEn}) — fallback OTP sent to Admin Panel (${OTP_HELPLINE_PHONE}).`
  };
}

export interface VerifyOtpOutcome {
  success: boolean;
  request?: PinResetRequest;
  blockStatus: OtpDeviceBlockStatus;
  errorType?:
    | 'blocked_8h'
    | 'invalid_otp'
    | 'expired'
    | 'cancelled'
    | 'not_found'
    | 'network_error';
  messageBn: string;
  messageEn: string;
}

/**
 * Verifies the Admin-provided OTP against Firestore `pin_reset_requests/{reqId}`.
 * Increments device attempts on invalid OTP and blocks device for 8 hours on the 5th attempt.
 */
export async function verifyPinResetOtp(
  reqId: string,
  enteredOtp: string
): Promise<VerifyOtpOutcome> {
  const cleanOtp = String(enteredOtp || '').replace(/\D/g, '').trim();
  const blockStatus = await getOtpDeviceBlockStatus();

  if (blockStatus.isBlocked) {
    const durBn = formatRemainingDuration(blockStatus.remainingMs, true);
    return {
      success: false,
      blockStatus,
      errorType: 'blocked_8h',
      messageBn: `এই ডিভাইসটি ৮ ঘণ্টার জন্য ব্লক আছে। ${durBn} পর আবার চেষ্টা করুন।`,
      messageEn: 'This device is currently blocked for 8 hours.'
    };
  }

  if (cleanOtp.length < 4) {
    return {
      success: false,
      blockStatus,
      errorType: 'invalid_otp',
      messageBn: 'অনুগ্রহ করে সঠিক ৬ সংখ্যার OTP কোড লিখুন।',
      messageEn: 'Please enter the valid 6-digit OTP code.'
    };
  }

  // If this OTP was delivered via direct server SMS, verify securely on the server first
  const smsMeta = getSmsResetMeta(reqId);
  if (smsMeta?.smsMode) {
    const verifyRes = await verifySmsOtp('reset', smsMeta.phone, smsMeta.deviceId, cleanOtp);
    if (!verifyRes.success || !verifyRes.verified || !verifyRes.verifiedToken) {
      const nowMs = Date.now();
      const nextAttempts = blockStatus.attemptsUsed + 1;
      if (verifyRes.code === 'invalid_otp' && nextAttempts >= MAX_OTP_ATTEMPTS) {
        const blocked = await triggerEightHourDeviceBlock({
          deviceId: blockStatus.deviceId,
          deviceLabel: blockStatus.deviceLabel,
          attemptsUsed: nextAttempts,
          phone: smsMeta.phone,
          userName: 'ব্যবহারকারী',
          reasonBn: '৫ বার ভুল OTP / অতিরিক্ত চেষ্টার কারণে ৮ ঘণ্টার ব্লক'
        });
        return {
          success: false,
          blockStatus: blocked,
          errorType: 'blocked_8h',
          messageBn:
            '৫ বার ভুল/অতিরিক্ত চেষ্টার কারণে এই ডিভাইসটি ৮ ঘণ্টার জন্য ব্লক করা হয়েছে। সহায়তায় ০১৭৭৭৮৭৭২০৭ নম্বরে কল করুন।',
          messageEn:
            'Maximum 5 attempts reached. Device blocked for 8 hours. Call 01777877207 for help.'
        };
      }
      if (verifyRes.code === 'invalid_otp') {
        const prevGuard = readLocalOtpGuard(blockStatus.deviceId);
        writeLocalOtpGuard(blockStatus.deviceId, {
          ...prevGuard,
          attemptsUsed: nextAttempts,
          updatedAtMs: nowMs
        });
      }
      return {
        success: false,
        blockStatus: verifyRes.code === 'invalid_otp' ? { ...blockStatus, attemptsUsed: nextAttempts } : blockStatus,
        errorType: verifyRes.code === 'expired' ? 'expired' : 'invalid_otp',
        messageBn: verifyRes.messageBn,
        messageEn: verifyRes.messageEn
      };
    }

    smsVerifiedTokens.set(reqId, verifyRes.verifiedToken);
    const nowIso = new Date().toISOString();
    const docRef = doc(db, 'pin_reset_requests', reqId);
    const fallbackReq: PinResetRequest = {
      id: reqId,
      accountId: '',
      accountSource: 'users',
      userName: 'ব্যবহারকারী',
      phone: smsMeta.phone,
      role: 'user',
      otpCode: 'SMS-SENT',
      status: 'verified',
      attemptCount: blockStatus.attemptsUsed,
      wrongVerifyCount: 0,
      deviceId: smsMeta.deviceId,
      deviceLabel: blockStatus.deviceLabel,
      ip: 'unknown',
      lastSentAt: Date.now(),
      cooldownUntil: Date.now(),
      expiresAt: Date.now() + OTP_EXPIRY_MS,
      verifiedAt: nowIso,
      completedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    let mergedReq = fallbackReq;
    try {
      const snap = await getDocFromServer(docRef).catch(() => getDoc(docRef));
      if (snap.exists()) {
        mergedReq = { ...(snap.data() as PinResetRequest), status: 'verified', verifiedAt: nowIso, updatedAt: nowIso };
      }
      await safeSetDoc(docRef, mergedReq).catch(() => {});
    } catch {}
    return {
      success: true,
      request: mergedReq,
      blockStatus,
      messageBn: 'SMS OTP যাচাই সফল হয়েছে! এখন আপনার নতুন পিন বা পাসওয়ার্ড সেট করুন।',
      messageEn: 'SMS OTP verified successfully! Now set your new custom PIN.'
    };
  }

  try {
    const docRef = doc(db, 'pin_reset_requests', reqId);
    const snap = await getDocFromServer(docRef).catch(() => getDoc(docRef));
    if (!snap.exists()) {
      return {
        success: false,
        blockStatus,
        errorType: 'not_found',
        messageBn: 'OTP রিকোয়েস্টটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে। অনুগ্রহ করে নতুন OTP পাঠান।',
        messageEn: 'OTP request not found. Please send a new OTP.'
      };
    }

    const req = snap.data() as PinResetRequest;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    if (req.status === 'cancelled') {
      return {
        success: false,
        blockStatus,
        errorType: 'cancelled',
        messageBn: 'অ্যাডমিন এই OTP রিকোয়েস্টটি বাতিল করেছেন।',
        messageEn: 'This OTP request was cancelled by admin.'
      };
    }

    if (req.status === 'expired' || (req.expiresAt > 0 && req.expiresAt < now)) {
      await safeSetDoc(docRef, { ...req, status: 'expired', updatedAt: nowIso }).catch(() => {});
      return {
        success: false,
        blockStatus,
        errorType: 'expired',
        messageBn: 'OTP-এর মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে নতুন OTP পাঠান।',
        messageEn: 'OTP has expired. Please request a new OTP.'
      };
    }

    if (String(req.otpCode || '').trim() !== cleanOtp) {
      const nextAttempts = blockStatus.attemptsUsed + 1;
      const nextWrongCount = (Number(req.wrongVerifyCount || 0) || 0) + 1;

      await safeSetDoc(docRef, {
        ...req,
        wrongVerifyCount: nextWrongCount,
        updatedAt: nowIso
      }).catch(() => {});

      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        const blocked = await triggerEightHourDeviceBlock({
          deviceId: blockStatus.deviceId,
          deviceLabel: blockStatus.deviceLabel,
          attemptsUsed: nextAttempts,
          phone: req.phone,
          userName: req.userName,
          reasonBn: `৫ বার ভুল OTP / অতিরিক্ত চেষ্টার কারণে ৮ ঘণ্টার ব্লক`
        });
        return {
          success: false,
          blockStatus: blocked,
          errorType: 'blocked_8h',
          messageBn:
            '৫ বার ভুল/অতিরিক্ত চেষ্টার কারণে এই ডিভাইসটি ৮ ঘণ্টার জন্য ব্লক করা হয়েছে। সহায়তায় ০১৭৭৭৮৭৭২০৭ নম্বরে কল করুন।',
          messageEn:
            'Maximum 5 attempts reached. Device blocked for 8 hours. Call 01777877207 for help.'
        };
      }

      const prevGuard = readLocalOtpGuard(blockStatus.deviceId);
      writeLocalOtpGuard(blockStatus.deviceId, {
        ...prevGuard,
        attemptsUsed: nextAttempts,
        updatedAtMs: now
      });

      await persistDeviceBlockRecord({
        deviceId: blockStatus.deviceId,
        deviceLabel: blockStatus.deviceLabel,
        attemptsUsed: nextAttempts,
        blockedUntil: 0,
        isBlocked: false,
        phone: req.phone,
        userName: req.userName
      }).catch(() => {});

      const remainingTries = Math.max(1, MAX_OTP_ATTEMPTS - nextAttempts);
      return {
        success: false,
        blockStatus: { ...blockStatus, attemptsUsed: nextAttempts },
        errorType: 'invalid_otp',
        messageBn: `ভুল OTP! সঠিক কোড দিন (আর ${remainingTries} বার চেষ্টা করলে ডিভাইস ৮ ঘণ্টার জন্য ব্লক হবে)।`,
        messageEn: `Invalid OTP! (${remainingTries} attempt(s) left before 8h device block).`
      };
    }

    // Verified successfully
    const verifiedReq: PinResetRequest = {
      ...req,
      status: 'verified',
      verifiedAt: nowIso,
      updatedAt: nowIso
    };
    await safeSetDoc(docRef, verifiedReq);

    return {
      success: true,
      request: verifiedReq,
      blockStatus,
      messageBn: 'OTP যাচাই সফল হয়েছে! এখন আপনার নতুন পিন বা পাসওয়ার্ড সেট করুন।',
      messageEn: 'OTP verified successfully! Now set your new custom PIN.'
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `pin_reset_requests/${reqId}`);
    return {
      success: false,
      blockStatus,
      errorType: 'network_error',
      messageBn: 'OTP যাচাই করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।',
      messageEn: 'Failed to verify OTP due to connection error.'
    };
  }
}

/**
 * Permanently updates the user's PIN/Password across Firestore (`users`, `settings/staff_support_auth`),
 * local cache (`protyasha_app_users`), clears stale fingerprint credentials, marks OTP request completed,
 * and clears device attempt lockouts.
 */
export async function completePinResetWithNewPin(
  req: PinResetRequest,
  newPin: string
): Promise<{ success: boolean; messageBn: string; messageEn: string }> {
  const cleanPin = String(newPin || '').replace(/\D/g, '').trim();
  if (!/^\d{4,8}$/.test(cleanPin)) {
    return {
      success: false,
      messageBn: 'নতুন পিন অবশ্যই ৪ থেকে ৮ সংখ্যার হতে হবে।',
      messageEn: 'New PIN must be 4 to 8 digits.'
    };
  }

  if (isMasterAdminIdentifier(req.phone || req.accountId, req.role)) {
    return {
      success: false,
      messageBn: 'নিরাপত্তার কারণে প্রধান অ্যাডমিন পিন এখান থেকে পরিবর্তন করা যাবে না।',
      messageEn: 'Master Admin PIN cannot be modified via reset page.'
    };
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  try {
    const reqRef = doc(db, 'pin_reset_requests', req.id);
    const smsToken = smsVerifiedTokens.get(req.id);
    const smsMeta = getSmsResetMeta(req.id);
    let serverReq: PinResetRequest = req;

    if (smsMeta?.smsMode && smsToken) {
      // Single-use server verification prevents skipping SMS OTP
      const consumed = await consumeSmsVerifiedToken('reset', smsMeta.phone, smsMeta.deviceId, smsToken);
      if (!consumed) {
        return {
          success: false,
          messageBn: 'SMS OTP যাচাই মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে আবার OTP নিন।',
          messageEn: 'SMS OTP verification has expired. Please request a new OTP.'
        };
      }
      clearSmsResetMeta(req.id);
    } else {
      // Re-verify server state of the Admin-panel OTP request before committing PIN reset
      const reqSnap = await getDocFromServer(reqRef).catch(() => getDoc(reqRef));
      if (!reqSnap.exists()) {
        return {
          success: false,
          messageBn: 'রিসেট সেশনটি পাওয়া যায়নি। অনুগ্রহ করে আবার OTP নিন।',
          messageEn: 'Reset session not found. Please request OTP again.'
        };
      }
      serverReq = reqSnap.data() as PinResetRequest;
      if (serverReq.status !== 'verified' || (serverReq.expiresAt > 0 && serverReq.expiresAt < now)) {
        return {
          success: false,
          messageBn: 'OTP যাচাই মেয়াদোত্তীর্ণ বা অকার্যকর হয়েছে। নতুন করে চেষ্টা করুন।',
          messageEn: 'OTP verification has expired or is invalid. Please try again.'
        };
      }
    }

    const normPhone = normalizePhoneNumber(req.phone);
    const updatedUserDocs: AppUser[] = [];

    // 1. Update matching doc(s) in `users` collection (never touch admin role)
    try {
      const usersSnap = await getDocs(collection(db, 'users'));
      for (const docSnap of usersSnap.docs) {
        const u = docSnap.data() as AppUser;
        if (!u || u.role === 'admin') continue;
        const uId = String(u.id || docSnap.id);
        const matchesId = req.accountSource === 'users' && uId === req.accountId;
        const matchesPhone = normPhone.length >= 6 && normalizePhoneNumber(u.phone) === normPhone;
        if (matchesId || matchesPhone) {
          const nextUser: AppUser = {
            ...u,
            id: uId,
            pin: cleanPin,
            updatedAt: nowIso
          };
          await safeSetDoc(doc(db, 'users', docSnap.id), nextUser, { merge: true });
          saveStoredUser(nextUser);
          updatedUserDocs.push(nextUser);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${req.accountId}`);
    }

    // Also update local stored user even if `users` doc was only cached
    const localStored = getStoredUsers().find(
      (u) =>
        u.role !== 'admin' &&
        (u.id === req.accountId || (normPhone.length >= 6 && normalizePhoneNumber(u.phone) === normPhone))
    );
    if (localStored) {
      saveStoredUser({ ...localStored, pin: cleanPin, updatedAt: nowIso });
    }

    // 2. If Staff account (or linked to staff), sync `settings/staff_support_auth` everywhere
    if (req.role === 'staff' || req.accountSource === 'staff' || updatedUserDocs.some((u) => u.role === 'staff')) {
      const links = await loadStaffLinksFromCloud().catch(() => readCachedStaffLinks());
      const linkedStaffId = links[req.accountId] || (req.accountSource === 'staff' ? req.accountId : undefined);
      await syncStaffPinEverywhere({
        staffId: linkedStaffId || req.accountId,
        phone: req.phone,
        newPin: cleanPin
      }).catch(() => {});
    }

    // 3. Clear old enrolled fingerprint PIN on this device so stale sealed PIN cannot mismatch
    removeBiometricAccount(req.phone);
    removeBiometricAccount(req.accountId);

    // 4. Mark request completed
    const completedReq: PinResetRequest = {
      ...serverReq,
      status: 'completed',
      completedAt: nowIso,
      updatedAt: nowIso
    };
    await safeSetDoc(reqRef, completedReq);

    // 5. Reset device attempt counter after successful verification + PIN reset
    const deviceId = sanitizeIdPart(getDeviceId(), 120);
    const deviceLabel = sanitizeShortText(getDeviceLabel(), 150, 'Browser');
    writeLocalOtpGuard(deviceId, {
      attemptsUsed: 0,
      blockedUntil: 0,
      isBlocked: false,
      lastCooldownUntil: 0,
      updatedAtMs: now
    });
    await persistDeviceBlockRecord({
      deviceId,
      deviceLabel,
      attemptsUsed: 0,
      blockedUntil: 0,
      isBlocked: false,
      phone: req.phone,
      userName: req.userName
    }).catch(() => {});

    return {
      success: true,
      messageBn: 'পিন / পাসওয়ার্ড সফলভাবে রিসেট হয়েছে! এখন নতুন পিন দিয়ে লগইন করুন।',
      messageEn: 'PIN / Password reset successful! You can now sign in with your new PIN.'
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `pin_reset_requests/${req.id}`);
    return {
      success: false,
      messageBn: 'নতুন পিন সংরক্ষণ করা যায়নি। পুনরায় চেষ্টা করুন।',
      messageEn: 'Failed to save new PIN. Please try again.'
    };
  }
}

/**
 * Fetches latest active/pending/verified OTP request for the current device (so if user reopens page, countdown persists).
 */
export async function findLatestDevicePinResetRequest(): Promise<PinResetRequest | null> {
  const deviceId = sanitizeIdPart(getDeviceId(), 120);
  const guard = readLocalOtpGuard(deviceId);
  if (!guard.lastReqId) return null;
  try {
    const snap = await getDoc(doc(db, 'pin_reset_requests', guard.lastReqId));
    if (!snap.exists()) return null;
    const data = snap.data() as PinResetRequest;
    const now = Date.now();
    if (
      (data.status === 'pending' || data.status === 'verified') &&
      (data.expiresAt <= 0 || data.expiresAt > now)
    ) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Admin Real-Time Listener: subscribes to OTP requests (`pin_reset_requests`).
 */
export function subscribePinResetRequests(
  onUpdate: (requests: PinResetRequest[]) => void,
  maxItems = 100
): () => void {
  const q = query(
    collection(db, 'pin_reset_requests'),
    orderBy('updatedAt', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: PinResetRequest[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as PinResetRequest;
        if (data && (data.id || docSnap.id)) {
          items.push({ ...data, id: data.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'pin_reset_requests');
    }
  );
}

/**
 * Admin Real-Time Listener: subscribes to 8-hour blocked devices (`otp_device_blocks`).
 */
export function subscribeOtpDeviceBlocks(
  onUpdate: (blocks: OtpDeviceBlock[]) => void
): () => void {
  const q = query(collection(db, 'otp_device_blocks'), orderBy('updatedAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items: OtpDeviceBlock[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as OtpDeviceBlock;
        if (data && (data.id || docSnap.id)) {
          items.push({ ...data, id: data.id || docSnap.id });
        }
      });
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'otp_device_blocks');
    }
  );
}

export async function adminCancelPinResetRequest(req: PinResetRequest): Promise<void> {
  await safeSetDoc(doc(db, 'pin_reset_requests', req.id), {
    ...req,
    status: 'cancelled',
    updatedAt: new Date().toISOString()
  });
}

export async function adminDeletePinResetRequest(reqId: string): Promise<void> {
  await safeDeleteDoc(doc(db, 'pin_reset_requests', reqId));
}

export async function adminUnblockOtpDevice(block: OtpDeviceBlock): Promise<void> {
  const nowIso = new Date().toISOString();
  await safeSetDoc(doc(db, 'otp_device_blocks', block.id), {
    ...block,
    attemptsUsed: 0,
    blockedUntil: 0,
    isBlocked: false,
    reason: null,
    updatedAt: nowIso
  });
  // If admin is testing on same device, clear local guard too
  if (sanitizeIdPart(getDeviceId(), 120) === block.deviceId) {
    writeLocalOtpGuard(block.deviceId, {
      attemptsUsed: 0,
      blockedUntil: 0,
      isBlocked: false,
      lastCooldownUntil: 0,
      updatedAtMs: Date.now()
    });
  }
}
