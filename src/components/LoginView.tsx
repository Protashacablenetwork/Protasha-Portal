import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  UserPlus,
  LogIn,
  CheckCircle2,
  Store,
  Tag,
  Headphones,
  MapPin,
  Clock,
  Phone,
  ShieldCheck,
  RefreshCw,
  Smartphone
} from 'lucide-react';
import { PinResetPage } from './PinResetPage';
import { LoginPageMode, LoginTemplatesRenderer } from './LoginTemplatesRenderer';
import { loadFirebase, loadFirestore, loadDeviceSession, warmCloudCore } from '../utils/cloudBridge';
import { Language, FooterConfig, UserSession, BannerAd, StaffAccount, StaffSupportSession, UserRole, LoginThemeConfig } from '../types';
import { DEFAULT_LOGIN_THEME_CONFIG, getLoginTemplateMeta, mergeLoginThemeConfig } from '../data/loginTemplates';
import { safeStorage } from '../utils/safeStorage';
import { sounds } from '../utils/audio';
import { compressImage } from '../utils/imageCompressor';
import { saveStoredUser, findStoredUserByPhone } from '../utils/userStorage';
import { normalizePhoneNumber } from '../utils/permissions';
import { toEnglishNumber } from '../utils/formatters';
import { loadStaffLinksFromCloud, readCachedStaffAccounts, readCachedStaffLinks, resolveStaffForLoginUser } from '../utils/staffSync';
import { isActualStaffAccount } from '../utils/ownerDueSync';
import { useSubViewBack } from '../utils/useSubViewBack';
import { getDeviceId } from '../utils/deviceSession';
import { consumeSmsVerifiedToken, isSmsGatewayConfigured, sendSmsOtp, verifySmsOtp } from '../utils/smsOtpClient';
import { isDeviceTrustedForAccount, markDeviceTrustedForAccount, normalizeBdLocalPhone } from '../utils/trustedDevice';
import { normalizeOtpDigits, useWebOtpAutoRead } from '../utils/useWebOtpAutoRead';
import {
  authenticateWithFingerprint,
  checkBiometricCapability,
  enrollFingerprintAccount,
  getEnrolledBiometricAccount,
  removeBiometricAccount
} from '../utils/biometricAuth';
import {
  checkAuthLockout,
  checkBurstRateLimit,
  clearFailedAuthAttempts,
  detectAttackPayload,
  detectAutomatedClientBot,
  recordFailedAuthAttempt,
  recordSecurityThreat,
  sanitizeSafeInput
} from '../utils/securityShield';

interface LoginViewProps {
  lang: Language;
  footerConfig: FooterConfig;
  banners?: BannerAd[];
  adminAvatar?: string;
  loginThemeConfig?: LoginThemeConfig;
  onLanguageChange: (lang: Language) => void;
  onLoginSuccess: (user: UserSession) => void;
  onClose?: () => void;
  onOpenStoreModal?: () => void;
  onOpenOfferModal?: () => void;
  onOpenHelpModal?: () => void;
  sessionNotice?: string;
  onClearSessionNotice?: () => void;
  onSubViewChange?: (isSubView: boolean) => void;
  onOpenPinReset?: (currentPhone: string) => void;
  externalSuccessMsg?: string;
  onClearExternalSuccessMsg?: () => void;
  isVisitorModeEnabled?: boolean;
  visitorDisabledTitle?: string;
  visitorDisabledMessage?: string;
  initialPageMode?: LoginPageMode;
}

function withLoginTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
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
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

function resolveInitialPageMode(cfg: LoginThemeConfig): LoginPageMode {
  if (cfg.startPage === 'welcome') return 'welcome';
  if (cfg.startPage === 'login') return 'login';
  return getLoginTemplateMeta(cfg.templateId).defaultStartsWithWelcome ? 'welcome' : 'login';
}

export const LoginView: React.FC<LoginViewProps> = ({
  lang,
  footerConfig,
  banners = [],
  adminAvatar,
  loginThemeConfig,
  onLanguageChange,
  onLoginSuccess,
  sessionNotice,
  onClearSessionNotice,
  onSubViewChange,
  onOpenPinReset,
  externalSuccessMsg,
  onClearExternalSuccessMsg,
  isVisitorModeEnabled = true,
  visitorDisabledTitle,
  visitorDisabledMessage,
  initialPageMode
}) => {
  const isBn = lang === 'bn';
  const effectiveThemeConfig = loginThemeConfig
    ? mergeLoginThemeConfig(loginThemeConfig)
    : DEFAULT_LOGIN_THEME_CONFIG;

  // Mode: 'welcome' | 'login' | 'register'
  const [pageMode, setPageMode] = useState<LoginPageMode>(() =>
    initialPageMode || resolveInitialPageMode(effectiveThemeConfig)
  );
  const lastThemeKeyRef = useRef<string>(
    `${effectiveThemeConfig.templateId}:${effectiveThemeConfig.startPage}`
  );

  useEffect(() => {
    const nextKey = `${effectiveThemeConfig.templateId}:${effectiveThemeConfig.startPage}`;
    if (nextKey !== lastThemeKeyRef.current) {
      lastThemeKeyRef.current = nextKey;
      if (!initialPageMode) {
        setPageMode(resolveInitialPageMode(effectiveThemeConfig));
      }
    }
  }, [effectiveThemeConfig.templateId, effectiveThemeConfig.startPage, initialPageMode]);

  // Login Form States (Remember last logged in phone number)
  const [accountNumber, setAccountNumber] = useState(() => {
    return safeStorage.getItem('protyasha_last_phone') || '';
  });
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Informational Pop-up Modal State for Store, Offer, Help, and Visitor Restriction Notice
  const [activeModal, setActiveModal] = useState<'store' | 'offer' | 'help' | 'visitor_blocked' | null>(null);
  const [isResetPageOpen, setIsResetPageOpen] = useState(false);

  const pageDepth = !initialPageMode && pageMode !== 'welcome' ? 1 : 0;
  const modalDepth = activeModal || isResetPageOpen ? 1 : 0;
  const subViewDepth = pageDepth + modalDepth;
  useSubViewBack(
    true,
    subViewDepth,
    () => {
      if (activeModal) {
        setActiveModal(null);
      } else if (isResetPageOpen) {
        setIsResetPageOpen(false);
      } else if (!initialPageMode && pageMode !== 'welcome') {
        setPageMode('welcome');
        setErrorMsg('');
        setCanForceAdminLogin(false);
      }
    },
    onSubViewChange,
    'loginModal'
  );

  const closeActiveModal = () => {
    if (typeof window !== 'undefined' && (window.history.state as any)?.appSubView === 'loginModal') {
      window.history.back();
    } else {
      setActiveModal(null);
    }
  };

  // Register Form States (নাম, মোবাইল নাম্বার, ছবি, পিন)
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regAvatar, setRegAvatar] = useState('');
  const [regPin, setRegPin] = useState('');
  const [regConfirmPin, setRegConfirmPin] = useState('');
  const [showRegPin, setShowRegPin] = useState(false);

  // Registration SMS OTP Verification Modal States (name + phone + PIN + OTP)
  const [pendingRegData, setPendingRegData] = useState<{
    name: string;
    phone: string;
    maskedPhone: string;
    avatarUrl: string;
    pin: string;
    deviceId: string;
  } | null>(null);
  const [regOtpInput, setRegOtpInput] = useState('');
  const [regOtpError, setRegOtpError] = useState('');
  const [regOtpInfo, setRegOtpInfo] = useState('');
  const [regOtpBusy, setRegOtpBusy] = useState(false);
  const [regOtpCooldown, setRegOtpCooldown] = useState(0);
  const [regOtpStatus, setRegOtpStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>('idle');
  const [regOtpListenKey, setRegOtpListenKey] = useState(0);
  const lastAutoRegOtpRef = useRef('');

  useEffect(() => {
    if (regOtpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRegOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [regOtpCooldown]);

  // First-time Device Registration SMS OTP States (required on any new/unregistered device)
  const [pendingDeviceAuth, setPendingDeviceAuth] = useState<{
    session: UserSession;
    rawId: string;
    phone: string;
    maskedPhone: string;
    pin: string;
    deviceId: string;
    forceAdminTakeover: boolean;
    skipEnroll?: boolean;
    forceEnroll?: boolean;
    staffSessionObj?: StaffSupportSession;
  } | null>(null);
  const [devOtpInput, setDevOtpInput] = useState('');
  const [devOtpError, setDevOtpError] = useState('');
  const [devOtpInfo, setDevOtpInfo] = useState('');
  const [devOtpBusy, setDevOtpBusy] = useState(false);
  const [devOtpCooldown, setDevOtpCooldown] = useState(0);
  const [devOtpStatus, setDevOtpStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>('idle');
  const [devOtpListenKey, setDevOtpListenKey] = useState(0);
  const lastAutoDevOtpRef = useRef('');

  useEffect(() => {
    if (devOtpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setDevOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [devOtpCooldown]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState(externalSuccessMsg || '');

  useEffect(() => {
    if (externalSuccessMsg) {
      setSuccessMsg(externalSuccessMsg);
    }
  }, [externalSuccessMsg]);
  const [bioNotice, setBioNotice] = useState('');
  const [canForceAdminLogin, setCanForceAdminLogin] = useState(false);

  // Biometric / Fingerprint States (never blocks or crashes PIN login)
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const formOpenTimestampRef = useRef<number>(Date.now());
  const [honeypotTrap, setHoneypotTrap] = useState('');
  const [lockoutSec, setLockoutSec] = useState(0);
  const [isBiometricBusy, setIsBiometricBusy] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [enableFingerprintOnLogin, setEnableFingerprintOnLogin] = useState(false);
  const [enrolledBioAccount, setEnrolledBioAccount] = useState(() =>
    getEnrolledBiometricAccount(safeStorage.getItem('protyasha_last_phone') || '')
  );

  useEffect(() => {
    const check = checkAuthLockout(accountNumber);
    if (check.locked) setLockoutSec(check.remainingSec);
  }, [accountNumber]);

  useEffect(() => {
    if (lockoutSec <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSec]);

  useEffect(() => {
    let active = true;
    const warmTimer = setTimeout(() => {
      warmCloudCore();
      void loadDeviceSession();
    }, 120);
    checkBiometricCapability()
      .then((cap) => {
        if (active) setBiometricSupported(cap.available);
      })
      .catch(() => {
        if (active) setBiometricSupported(false);
      });
    return () => {
      active = false;
      clearTimeout(warmTimer);
    };
  }, []);

  useEffect(() => {
    setEnrolledBioAccount(getEnrolledBiometricAccount(accountNumber));
  }, [accountNumber]);

  const focusPinFallback = () => {
    setTimeout(() => {
      try {
        pinInputRef.current?.focus();
      } catch {}
    }, 60);
  };

  // Handle Photo Upload
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressedDataUrl = await compressImage(file, 400, 400, 0.85);
      setRegAvatar(compressedDataUrl);
      sounds.playSuccess();
    } catch (err) {
      console.error('Error compressing avatar in registration:', err);
    }
  };

  // Handle Login (supports both PIN login and biometric-verified login)
  const performLogin = async (
    forceAdminTakeover = false,
    overrideCredentials?: { accountId: string; pin: string; skipEnroll?: boolean; forceEnroll?: boolean }
  ) => {
    const rawId = (overrideCredentials ? overrideCredentials.accountId : accountNumber).trim();
    const cleanId = rawId.toLowerCase();
    const normInputPhoneId = normalizePhoneNumber(rawId);
    const cleanPin = toEnglishNumber(overrideCredentials ? overrideCredentials.pin : pin).trim();

    // Cyber/Bot Firewall 1: Honeypot trap check
    if (honeypotTrap.trim() !== '') {
      await recordSecurityThreat({
        threatType: 'honeypot_triggered',
        severity: 'critical',
        titleBn: 'লগইন ফর্ম হানিপট বট ফাঁদে আটক হয়েছে',
        titleEn: 'Login Honeypot Bot Trap Triggered',
        details: `অদৃশ্য হানিপট ফিল্ড পূরণ করায় স্বয়ংক্রিয় বট লগইন চেষ্টা ব্লক করা হয়েছে।`,
        target: sanitizeSafeInput(rawId || 'login', 120),
        blocked: true,
        actionTaken: 'লগইন বাতিল ও বট ব্লক',
        dedupeKey: 'login_honeypot'
      });
      setErrorMsg(isBn ? 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে। অনুগ্রহ করে পরে চেষ্টা করুন।' : 'Security verification failed.');
      return;
    }

    // Cyber/Bot Firewall 2: Inhuman submission speed + headless bot check
    if (!overrideCredentials && Date.now() - formOpenTimestampRef.current < 350) {
      const botInfo = detectAutomatedClientBot();
      if (botInfo.isBot) {
        await recordSecurityThreat({
          threatType: 'bot_detected',
          severity: 'critical',
          titleBn: 'দ্রুতগতির অটোমেটেড বট লগইন ব্লক হয়েছে',
          titleEn: 'Rapid Automated Bot Login Blocked',
          details: `বট সিগনেচার (${botInfo.indicators.join(', ')}) ও অতি দ্রুত সাবমিশন শনাক্ত হয়েছে।`,
          target: 'login',
          blocked: true,
          actionTaken: 'বট সাবমিশন প্রতিরোধ',
          dedupeKey: 'login_fast_bot'
        });
        setErrorMsg(isBn ? 'স্বয়ংক্রিয় বট অ্যাক্সেস অনুমতিপ্রাপ্ত নয়।' : 'Automated bot access is blocked.');
        return;
      }
    }

    // Cyber/Bot Firewall 3: Payload injection inspection
    const idInjection = detectAttackPayload(rawId);
    if (idInjection.detected && idInjection.threatType) {
      await recordSecurityThreat({
        threatType: idInjection.threatType,
        severity: 'critical',
        titleBn: 'লগইন ফিল্ডে ক্ষতিকর কোড ইনজেকশন ব্লক হয়েছে',
        titleEn: 'Malicious Injection Attempt in Login Blocked',
        details: `লগইন আইডিতে সন্দেহজনক পেলোড (${idInjection.matchedPattern}) শনাক্ত ও প্রতিরোধ করা হয়েছে।`,
        target: 'login',
        blocked: true,
        actionTaken: 'ইনজেকশন ব্লক ও লগ সংরক্ষিত',
        dedupeKey: `login_inj_${idInjection.threatType}`
      });
      setErrorMsg(isBn ? 'অবৈধ ইনপুট শনাক্ত হওয়ায় অনুরোধ ব্লক করা হয়েছে।' : 'Invalid input detected and blocked.');
      return;
    }

    // Cyber/Bot Firewall 4: Brute-force PIN lockout check
    const lockStatus = checkAuthLockout(cleanId);
    if (lockStatus.locked) {
      setLockoutSec(lockStatus.remainingSec);
      setErrorMsg(
        isBn
          ? `একাধিকবার ভুল পিন দেওয়ায় নিরাপত্তা লক চালু হয়েছে। অনুগ্রহ করে ${lockStatus.remainingSec} সেকেন্ড পর চেষ্টা করুন।`
          : `Too many failed PIN attempts. Locked for ${lockStatus.remainingSec}s.`
      );
      return;
    }

    // Cyber/Bot Firewall 5: Burst rate limit
    const rate = checkBurstRateLimit('login_submit', 8, 25_000);
    if (!rate.allowed) {
      await recordSecurityThreat({
        threatType: 'rate_limit_flood',
        severity: 'high',
        titleBn: 'লগইন ফ্লাডিং হামলা প্রতিরোধ করা হয়েছে',
        titleEn: 'Login Burst Flood Blocked',
        details: `স্বল্প সময়ে অতিরিক্ত (${rate.count} বার) লগইন রিকোয়েস্ট পাঠানো হয়েছে।`,
        target: 'login',
        blocked: true,
        actionTaken: `রেট-লিমিট (${rate.retryAfterSec} সেকেন্ড)`,
        dedupeKey: 'login_rate_limit'
      });
      setErrorMsg(
        isBn
          ? `অতিরিক্ত দ্রুত চেষ্টা করা হচ্ছে। ${rate.retryAfterSec} সেকেন্ড পর চেষ্টা করুন।`
          : `Too many requests. Try again in ${rate.retryAfterSec}s.`
      );
      return;
    }

    if (!cleanId || cleanPin.length < 4) {
      setErrorMsg(isBn ? 'সঠিক মোবাইল নাম্বার ও কমপক্ষে ৪ ডিজিটের পিন দিন' : 'Enter valid phone and at least 4-digit PIN');
      return;
    }

    sounds.playTap();
    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    setBioNotice('');
    setCanForceAdminLogin(false);
    if (onClearSessionNotice) onClearSessionNotice();

    const maybeEnrollFingerprint = async (session: UserSession) => {
      const shouldEnroll = Boolean(overrideCredentials?.forceEnroll) || enableFingerprintOnLogin;
      if (overrideCredentials?.skipEnroll || !shouldEnroll) return;
      try {
        const res = await enrollFingerprintAccount({
          accountId: rawId || session.phone,
          pin: cleanPin,
          name: session.name,
          role: session.role
        });
        if (res.success) {
          setEnrolledBioAccount(getEnrolledBiometricAccount(rawId || session.phone));
        }
      } catch {
        // Never block or crash login if biometric enrollment fails or is cancelled
      }
    };

    const finalizeVerifiedDeviceLogin = async (payload: {
      session: UserSession;
      rawId: string;
      pinForEnroll: string;
      forceAdminTakeover: boolean;
      skipEnroll?: boolean;
      forceEnroll?: boolean;
      staffSessionObj?: StaffSupportSession;
    }): Promise<boolean> => {
      const { claimDeviceSession } = await loadDeviceSession();
      const lockResult = await claimDeviceSession({
        id: payload.session.id || payload.session.phone,
        phone: payload.session.phone,
        role: payload.session.role,
        name: payload.session.name,
        forceTakeover: payload.forceAdminTakeover
      });

      if (!lockResult.allowed) {
        setIsLoading(false);
        sounds.playTap();
        if (payload.session.role === 'admin') {
          setCanForceAdminLogin(Boolean(lockResult.canForceTakeover));
        }
        setErrorMsg(
          isBn
            ? (lockResult.messageBn || 'অন্য ডিভাইসে লগইন করা আছে')
            : (lockResult.messageEn || 'Already logged in on another device')
        );
        return false;
      }

      if (payload.staffSessionObj) {
        try {
          sessionStorage.setItem('protyasha_support_staff_session', JSON.stringify(payload.staffSessionObj));
        } catch {}
      }

      safeStorage.setItem('protyasha_last_phone', payload.session.phone || payload.rawId);
      if (payload.session.role !== 'admin') {
        safeStorage.setItem('protyasha_user_phone', payload.session.phone || payload.rawId);
      }
      if (payload.session.avatarUrl) {
        safeStorage.setItem('protyasha_last_avatar', payload.session.avatarUrl);
      }

      clearFailedAuthAttempts(payload.session.phone || payload.rawId);
      if (payload.session.role === 'admin') {
        clearFailedAuthAttempts(payload.rawId);
        if (normInputPhoneId) clearFailedAuthAttempts(normInputPhoneId);
        clearFailedAuthAttempts('01777877207');
      }

      if (!payload.skipEnroll && (Boolean(payload.forceEnroll) || enableFingerprintOnLogin)) {
        try {
          const res = await enrollFingerprintAccount({
            accountId: payload.rawId || payload.session.phone,
            pin: payload.pinForEnroll,
            name: payload.session.name,
            role: payload.session.role
          });
          if (res.success) {
            setEnrolledBioAccount(getEnrolledBiometricAccount(payload.rawId || payload.session.phone));
          }
        } catch {
          // Never block or crash login if biometric enrollment fails or is cancelled
        }
      }

      setIsLoading(false);
      sounds.playSuccess();
      onLoginSuccess(payload.session);
      return true;
    };

    const gateNewDeviceWithOtpOrComplete = async (payload: {
      session: UserSession;
      rawId: string;
      pinForEnroll: string;
      forceAdminTakeover: boolean;
      skipEnroll?: boolean;
      forceEnroll?: boolean;
      staffSessionObj?: StaffSupportSession;
    }): Promise<void> => {
      const localBdPhone = normalizeBdLocalPhone(payload.session.phone);
      const deviceId = getDeviceId().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);

      // Require SMS OTP on first login from any unregistered/new device (only when SMS gateway is configured)
      if (localBdPhone && !isDeviceTrustedForAccount(deviceId, localBdPhone)) {
        const smsReady = await isSmsGatewayConfigured();
        if (smsReady) {
          const otpRes = await sendSmsOtp('device', localBdPhone, deviceId);
          setIsLoading(false);
          if (!otpRes.success) {
            if (otpRes.retryAfterSec) setDevOtpCooldown(otpRes.retryAfterSec);
            setErrorMsg(isBn ? otpRes.messageBn : otpRes.messageEn);
            return;
          }
          sounds.playSuccess();
          setPendingDeviceAuth({
            session: payload.session,
            rawId: payload.rawId,
            phone: localBdPhone,
            maskedPhone: otpRes.maskedPhone || localBdPhone,
            pin: payload.pinForEnroll,
            deviceId,
            forceAdminTakeover: payload.forceAdminTakeover,
            skipEnroll: payload.skipEnroll,
            forceEnroll: payload.forceEnroll,
            staffSessionObj: payload.staffSessionObj
          });
          setDevOtpInput('');
          setDevOtpError('');
          setDevOtpStatus('idle');
          lastAutoDevOtpRef.current = '';
          setDevOtpListenKey((k) => k + 1);
          setDevOtpInfo(isBn ? otpRes.messageBn : otpRes.messageEn);
          setDevOtpCooldown(otpRes.cooldownSec || 30);
          return;
        }
      }

      await finalizeVerifiedDeviceLogin(payload);
    };

    try {
      const [{ db, staffDb }, { collection, query, where, getDocs, doc, getDoc }] =
        await Promise.all([loadFirebase(), loadFirestore()]);

      // 1. Master Admin Check (handles 'admin', '01777877207', '+8801777877207', Bengali digits, 'admin-master', 'admin-primary')
      const isMasterAdminId =
        cleanId === 'admin' ||
        cleanId === '01777877207' ||
        cleanId === 'admin-master' ||
        cleanId === 'admin-primary' ||
        normInputPhoneId === '01777877207';

      const cachedAdminPin = (safeStorage.getItem('protyasha_admin_pin') || '').trim();
      let adminPinMatched = isMasterAdminId && Boolean(cachedAdminPin) && cleanPin === cachedAdminPin;

      if (isMasterAdminId && !adminPinMatched) {
        try {
          const [secSnap, primarySnap] = await Promise.all([
            withLoginTimeout(getDoc(doc(db, 'settings', 'admin_security')).catch(() => null), 4000, null),
            withLoginTimeout(getDoc(doc(db, 'users', 'admin-primary')).catch(() => null), 4000, null)
          ]);
          const secPin = secSnap?.exists() && secSnap.data()?.pin ? toEnglishNumber(String(secSnap.data().pin)).trim() : '';
          const primaryPin = primarySnap?.exists() && primarySnap.data()?.pin ? toEnglishNumber(String(primarySnap.data().pin)).trim() : '';
          if (secPin && cleanPin === secPin) {
            adminPinMatched = true;
            safeStorage.setItem('protyasha_admin_pin', secPin);
          } else if (primaryPin && cleanPin === primaryPin) {
            adminPinMatched = true;
            safeStorage.setItem('protyasha_admin_pin', primaryPin);
          } else if (secPin) {
            safeStorage.setItem('protyasha_admin_pin', secPin);
          }
        } catch {}
      }

      if (isMasterAdminId && !adminPinMatched) {
        try {
          const verifyResp = await withLoginTimeout(
            fetch('/api/auth/verify-admin-pin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pin: cleanPin })
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
            4000,
            null
          );
          if (verifyResp && verifyResp.success && verifyResp.matched === true) {
            adminPinMatched = true;
          }
        } catch {}
      }

      if (isMasterAdminId && adminPinMatched) {
        let serverAdminName = isBn ? 'প্রত্যাশা অ্যাডমিন' : 'Protyasha Admin';
        let serverAdminPhone = '01777877207';
        let serverAdminAvatar = adminAvatar || safeStorage.getItem('protyasha_admin_avatar') || '';

        try {
          const [adminProfileSnap, adminUserSnap] = await Promise.all([
            withLoginTimeout(getDoc(doc(db, 'settings', 'admin_profile')).catch(() => null), 3500, null),
            withLoginTimeout(getDoc(doc(db, 'users', 'admin-master')).catch(() => null), 3500, null)
          ]);
          const apData = adminProfileSnap?.exists() ? adminProfileSnap.data() : null;
          const auData = adminUserSnap?.exists() ? adminUserSnap.data() : null;

          if (apData?.name || auData?.name) {
            serverAdminName = apData?.name || auData?.name || serverAdminName;
          }
          if (apData?.phone || auData?.phone) {
            serverAdminPhone = apData?.phone || auData?.phone || serverAdminPhone;
          }
          const fetchedAvatar =
            (apData?.avatarUrl && !String(apData.avatarUrl).startsWith('/uploads/') ? String(apData.avatarUrl) : '') ||
            (auData?.avatarUrl && !String(auData.avatarUrl).startsWith('/uploads/') ? String(auData.avatarUrl) : '');
          if (fetchedAvatar) {
            serverAdminAvatar = fetchedAvatar;
            safeStorage.setItem('protyasha_admin_avatar', fetchedAvatar);
            safeStorage.setItem('protyasha_last_avatar', fetchedAvatar);
          }
        } catch {}

        const adminSession: UserSession = {
          id: 'admin-master',
          email: 'admin@protyasha.com',
          role: 'admin',
          name: serverAdminName,
          phone: serverAdminPhone,
          avatarUrl: serverAdminAvatar || '',
          virtualCardNumber: '9856 0000 2932 9162',
          accountType: 'general',
          profitPreference: false
        };
        await gateNewDeviceWithOtpOrComplete({
          session: adminSession,
          rawId,
          pinForEnroll: cleanPin,
          forceAdminTakeover,
          skipEnroll: overrideCredentials?.skipEnroll,
          forceEnroll: overrideCredentials?.forceEnroll
        });
        return;
      }

      // 2. Check Cloud Firestore FIRST so latest PIN / Role / Status updates from Admin apply immediately
      let userData: any = null;
      let userId: string = '';

      try {
        const usersRef = collection(db, 'users');
        const lookupPhone = cleanId === 'admin' ? '01777877207' : (normInputPhoneId.length >= 10 ? normInputPhoneId : rawId);
        const q = query(usersRef, where('phone', '==', lookupPhone));
        const querySnapshot = await withLoginTimeout<Awaited<ReturnType<typeof getDocs>> | null>(getDocs(q), 5000, null);
        if (querySnapshot && !querySnapshot.empty) {
          const matchedDoc =
            querySnapshot.docs.find((d) => (d.data() as any)?.pin === cleanPin && (d.data() as any)?.avatarUrl) ||
            querySnapshot.docs.find((d) => (d.data() as any)?.pin === cleanPin) ||
            querySnapshot.docs.find((d) => (d.data() as any)?.avatarUrl) ||
            querySnapshot.docs[0];
          userData = matchedDoc.data();
          userId = matchedDoc.id;
          saveStoredUser({ ...userData, id: userId });
        } else if (querySnapshot) {
          // Normalized phone lookup fallback (e.g., +88017... vs 017...)
          const normInput = normalizePhoneNumber(lookupPhone);
          if (normInput.length >= 6) {
            const allUsersSnap = await withLoginTimeout(getDocs(usersRef), 4500, null as any);
            const normMatches = allUsersSnap
              ? allUsersSnap.docs.filter((d: any) => normalizePhoneNumber(d.data()?.phone) === normInput)
              : [];
            if (normMatches.length > 0) {
              const matchedDoc =
                normMatches.find((d: any) => d.data()?.pin === cleanPin && d.data()?.avatarUrl) ||
                normMatches.find((d: any) => d.data()?.pin === cleanPin) ||
                normMatches[0];
              userData = matchedDoc.data();
              userId = matchedDoc.id;
              saveStoredUser({ ...userData, id: userId });
            }
          }
        }
      } catch (err) {
        console.warn('Firestore login check skipped, using local store:', err);
      }

      // Fallback to local persistent store if offline or not found remotely
      if (!userData) {
        const localUser = findStoredUserByPhone(cleanId === 'admin' ? '01777877207' : rawId);
        if (localUser) {
          userData = localUser;
          userId = localUser.id;
        }
      }

      // Load unified staff PIN config once if needed for staff-role verification
      let cachedStaffAuthData: { globalPin?: string; staffPins?: Record<string, string> } | null = null;
      const getStaffAuthConfig = async () => {
        if (cachedStaffAuthData) return cachedStaffAuthData;
        try {
          const pinSnap = await getDoc(doc(db, 'settings', 'staff_support_auth'));
          if (pinSnap.exists()) {
            cachedStaffAuthData = pinSnap.data() as { globalPin?: string; staffPins?: Record<string, string> };
            return cachedStaffAuthData;
          }
        } catch {}
        cachedStaffAuthData = { globalPin: '1234', staffPins: {} };
        return cachedStaffAuthData;
      };

      if (userData) {
        let pinMatchesUser = String(userData.pin || '') === cleanPin;
        const staffLinks = await loadStaffLinksFromCloud().catch(() => readCachedStaffLinks());
        const linkedStaffId = staffLinks[userId];

        // Load staff directory for staff/sub-admin profile & PIN hydration
        let cachedStaffList: StaffAccount[] = readCachedStaffAccounts();
        if (userData.role === 'staff' && (cachedStaffList.length === 0 || !userData.avatarUrl || !pinMatchesUser)) {
          try {
            const staffSnap = await getDocs(collection(staffDb, 'staff'));
            const cloudStaff: StaffAccount[] = [];
            staffSnap.forEach((docSnap) => {
              const sData = docSnap.data() as StaffAccount;
              if (sData && (sData.id || docSnap.id) && sData.name) {
                cloudStaff.push({
                  ...sData,
                  id: String(sData.id || docSnap.id),
                  isActive: sData.isActive !== false
                });
              }
            });
            if (cloudStaff.length > 0) cachedStaffList = cloudStaff;
          } catch {}
        }

        const matchedLinkedStaff =
          userData.role === 'staff'
            ? resolveStaffForLoginUser(
                { id: userId, phone: userData.phone, name: userData.name },
                cachedStaffList,
                staffLinks
              )
            : null;

        // If user has role 'staff', also accept the per-staff PIN from settings/staff_support_auth
        if (!pinMatchesUser && userData.role === 'staff') {
          const staffCfg = await getStaffAuthConfig();
          const staffSpecificPin =
            staffCfg?.staffPins?.[userId] ||
            (linkedStaffId ? staffCfg?.staffPins?.[linkedStaffId] : undefined) ||
            (matchedLinkedStaff ? staffCfg?.staffPins?.[matchedLinkedStaff.id] : undefined);
          if (staffSpecificPin && String(staffSpecificPin).trim() === cleanPin) {
            pinMatchesUser = true;
          }
        }

        if (pinMatchesUser) {
          if (userData.status === 'suspended') {
            setIsLoading(false);
            setErrorMsg(isBn ? 'আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।' : 'Your account has been suspended. Contact admin.');
            return;
          }

          const isStaffAcc = userData.role === 'staff';
          const resolvedRole: UserRole = (userData.role || 'user') as UserRole;
          const resolvedId = userId || ('usr_' + Date.now());
          const resolvedAvatar = userData.avatarUrl || matchedLinkedStaff?.avatarUrl || '';
          const resolvedName = userData.name || matchedLinkedStaff?.name || 'স্টাফ';

          const staffSessionObj: StaffSupportSession | undefined =
            resolvedRole === 'staff' || isStaffAcc
              ? {
                  staffId: matchedLinkedStaff?.id || linkedStaffId || resolvedId,
                  name: resolvedName,
                  phone: userData.phone,
                  roleTitle: matchedLinkedStaff?.role || 'স্টাফ',
                  loggedInAt: new Date().toISOString()
                }
              : undefined;

          const userSession: UserSession = {
            id: resolvedId,
            email: `${userData.phone}@protyasha.com`,
            role: resolvedRole,
            permissions: resolvedRole === 'sub-admin' ? userData.permissions : undefined,
            name: resolvedName,
            phone: userData.phone,
            gmail: userData.gmail || undefined,
            boundMethods: userData.boundMethods || undefined,
            avatarUrl: resolvedAvatar,
            virtualCardNumber: userData.virtualCardNumber || ('9856 ' + String(userData.phone || '').slice(-4).padStart(4, '0') + ' 2932 9162'),
            accountType: 'general',
            profitPreference: false
          };
          await gateNewDeviceWithOtpOrComplete({
            session: userSession,
            rawId,
            pinForEnroll: cleanPin,
            forceAdminTakeover: false,
            skipEnroll: overrideCredentials?.skipEnroll,
            forceEnroll: overrideCredentials?.forceEnroll,
            staffSessionObj
          });
          return;
        }
      }

      // 3. Unified Staff Directory Direct Login (Attendance-Only Staff Role)
      let staffList: StaffAccount[] = readCachedStaffAccounts();
      try {
        const staffSnap = await getDocs(collection(staffDb, 'staff'));
        const cloudStaff: StaffAccount[] = [];
        staffSnap.forEach((docSnap) => {
          const sData = docSnap.data() as StaffAccount;
          if (sData && (sData.id || docSnap.id) && sData.name) {
            cloudStaff.push({
              ...sData,
              id: String(sData.id || docSnap.id),
              isActive: sData.isActive !== false
            });
          }
        });
        if (cloudStaff.length > 0) {
          staffList = cloudStaff;
        }
      } catch {}

      const inputNormPhone = normalizePhoneNumber(rawId);
      const isNonStaffUserRecord =
        userData && (userData.role === 'sub-admin' || userData.role === 'admin');
      const cachedStaffLinks = readCachedStaffLinks();
      const matchedStaff = isNonStaffUserRecord
        ? undefined
        : resolveStaffForLoginUser(
            userData
              ? { id: userId, phone: userData.phone || rawId, name: userData.name }
              : { id: cleanId, phone: rawId },
            staffList.filter(isActualStaffAccount),
            cachedStaffLinks
          ) ||
          staffList.find((s) => {
            if (!isActualStaffAccount(s)) return false;
            const sNormPhone = normalizePhoneNumber(s.phone);
            if (inputNormPhone.length >= 6 && sNormPhone === inputNormPhone) return true;
            if (s.userCode && s.userCode.trim().toLowerCase() === cleanId) return true;
            if (String(s.id).trim().toLowerCase() === cleanId) return true;
            return false;
          });

      if (matchedStaff) {
        // Respect suspended status if a corresponding `users` account exists and is suspended
        if (userData && userData.status === 'suspended') {
          setIsLoading(false);
          setErrorMsg(isBn ? 'আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।' : 'Your account has been suspended. Contact admin.');
          return;
        }

        const staffAuthCfg = await getStaffAuthConfig();
        const globalStaffPin = String(staffAuthCfg?.globalPin || '1234').trim() || '1234';
        const staffPins = (staffAuthCfg?.staffPins && typeof staffAuthCfg.staffPins === 'object') ? staffAuthCfg.staffPins : {};

        const expectedStaffPin = String(staffPins[matchedStaff.id] || globalStaffPin || '1234').trim();
        const isStaffPinMatch =
          cleanPin === expectedStaffPin ||
          (userData && userData.role === 'staff' && String(userData.pin || '') === cleanPin);

        if (isStaffPinMatch) {
          const staffPhone = matchedStaff.phone || rawId;
          const staffSessionObj: StaffSupportSession = {
            staffId: matchedStaff.id,
            name: matchedStaff.name,
            phone: staffPhone,
            roleTitle: matchedStaff.role || 'স্টাফ',
            loggedInAt: new Date().toISOString()
          };
          const staffUserSession: UserSession = {
            id: matchedStaff.id,
            email: `${staffPhone}@protyasha.com`,
            role: 'staff',
            name: matchedStaff.name,
            phone: staffPhone,
            avatarUrl: matchedStaff.avatarUrl || '',
            virtualCardNumber: '9856 ' + String(staffPhone).slice(-4).padStart(4, '0') + ' 2932 9162',
            accountType: 'general',
            profitPreference: false
          };
          await gateNewDeviceWithOtpOrComplete({
            session: staffUserSession,
            rawId,
            pinForEnroll: cleanPin,
            forceAdminTakeover: false,
            skipEnroll: overrideCredentials?.skipEnroll,
            forceEnroll: overrideCredentials?.forceEnroll,
            staffSessionObj
          });
          return;
        }

        const failLock = await recordFailedAuthAttempt(rawId, 'Staff Login');
        if (failLock.locked) setLockoutSec(failLock.remainingSec);
        setIsLoading(false);
        sounds.playTap();
        setErrorMsg(
          failLock.locked
            ? isBn
              ? `একাধিকবার ভুল পিন! ${failLock.remainingSec} সেকেন্ডের জন্য লগইন লক করা হয়েছে।`
              : `Too many wrong PINs! Locked for ${failLock.remainingSec}s.`
            : isBn
            ? 'ভুল পিন নম্বর! পুনরায় চেষ্টা করুন।'
            : 'Invalid PIN! Please try again.'
        );
        return;
      }

      const failLock = await recordFailedAuthAttempt(rawId, userData ? 'Wrong PIN' : 'Unknown ID');
      if (failLock.locked) setLockoutSec(failLock.remainingSec);
      setIsLoading(false);
      sounds.playTap();
      if (failLock.locked) {
        setErrorMsg(
          isBn
            ? `একাধিকবার ভুল চেষ্টা! নিরাপত্তার জন্য ${failLock.remainingSec} সেকেন্ড লক করা হয়েছে।`
            : `Too many failed attempts! Locked for ${failLock.remainingSec}s.`
        );
      } else if (userData) {
        setErrorMsg(isBn ? 'ভুল পিন নম্বর! পুনরায় চেষ্টা করুন।' : 'Invalid PIN! Please try again.');
      } else {
        setErrorMsg(isBn ? 'এই মোবাইল নাম্বারে কোনো অ্যাকাউন্ট পাওয়া যায়নি।' : 'No account found with this phone number.');
      }
    } catch (err) {
      setIsLoading(false);
      console.error('Login error:', err);
      setErrorMsg(isBn ? 'লগইন প্রক্রিয়ায় সমস্যা হয়েছে। পুনরায় চেষ্টা করুন।' : 'Login failed. Please retry.');
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(false);
  };

  // Safe Fingerprint Login handler — never crashes on failure/cancel, smoothly falls back to PIN
  const handleFingerprintLogin = async () => {
    if (isLoading || isBiometricBusy) return;
    sounds.playTap();
    setErrorMsg('');
    setSuccessMsg('');
    setBioNotice('');
    setCanForceAdminLogin(false);

    const existing = getEnrolledBiometricAccount(accountNumber);

    // If fingerprint is NOT enrolled yet:
    if (!existing) {
      // If user already entered ID + PIN, enroll and log in together cleanly
      if (accountNumber.trim() && pin.trim().length >= 4) {
        setEnableFingerprintOnLogin(true);
        await performLogin(false, { accountId: accountNumber, pin, forceEnroll: true });
        return;
      }
      // Otherwise guide user smoothly to enter PIN once & enable fingerprint
      if (biometricSupported) {
        setEnableFingerprintOnLogin(true);
        setBioNotice(
          isBn
            ? 'ফিঙ্গারপ্রিন্ট চালু করতে একবার পিন নম্বর দিয়ে লগইন করুন — এরপর থেকে এক স্পর্শেই লগইন হবে।'
            : 'Enter your PIN once to enable Fingerprint login — next time you can sign in with 1 tap.'
        );
      } else {
        setBioNotice(
          isBn
            ? 'এই ব্রাউজার/সংযোগে ফিঙ্গারপ্রিন্ট পাওয়া যায়নি। পিন নম্বর দিয়ে সহজেই লগইন করুন।'
            : 'Fingerprint is unavailable in this browser/connection. Please sign in with your PIN.'
        );
      }
      focusPinFallback();
      return;
    }

    setIsBiometricBusy(true);
    try {
      const result = await authenticateWithFingerprint(accountNumber);
      setIsBiometricBusy(false);

      if (!result.success || !result.accountId || !result.pin) {
        setBioNotice(
          isBn
            ? (result.messageBn || 'ফিঙ্গারপ্রিন্ট বাতিল হয়েছে। পিন নম্বর দিয়ে লগইন করুন।')
            : (result.messageEn || 'Fingerprint cancelled. Please sign in with your PIN.')
        );
        focusPinFallback();
        return;
      }

      setAccountNumber(result.accountId);
      await performLogin(false, {
        accountId: result.accountId,
        pin: result.pin,
        skipEnroll: true
      });
    } catch {
      setIsBiometricBusy(false);
      setBioNotice(
        isBn
          ? 'ফিঙ্গারপ্রিন্ট কাজ করেনি। কোনো সমস্যা নেই — পিন নম্বর দিয়ে লগইন করুন।'
          : 'Fingerprint failed. No worries — please sign in with your PIN.'
      );
      focusPinFallback();
    }
  };

  // Handle Register
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (honeypotTrap.trim() !== '') {
      await recordSecurityThreat({
        threatType: 'honeypot_triggered',
        severity: 'critical',
        titleBn: 'রেজিস্ট্রেশন ফর্ম বট ফাঁদে আটক হয়েছে',
        titleEn: 'Registration Honeypot Bot Trap Triggered',
        details: 'অদৃশ্য হানিপট ফিল্ড পূরণ করায় অটোমেটেড বট রেজিস্ট্রেশন প্রতিরোধ করা হয়েছে।',
        target: 'register',
        blocked: true,
        actionTaken: 'রেজিস্ট্রেশন ব্লক',
        dedupeKey: 'reg_honeypot'
      });
      setErrorMsg(isBn ? 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে।' : 'Security check failed.');
      return;
    }

    const regInj = detectAttackPayload(`${regName} ${regPhone}`);
    if (regInj.detected && regInj.threatType) {
      await recordSecurityThreat({
        threatType: regInj.threatType,
        severity: 'critical',
        titleBn: 'রেজিস্ট্রেশনে ক্ষতিকর কোড ইনজেকশন ব্লক হয়েছে',
        titleEn: 'Malicious Injection in Registration Blocked',
        details: `নাম বা ফোনে সন্দেহজনক পেলোড (${regInj.matchedPattern}) শনাক্ত হয়েছে।`,
        target: 'register',
        blocked: true,
        actionTaken: 'ইনজেকশন ব্লক ও লগ সংরক্ষিত',
        dedupeKey: `reg_inj_${regInj.threatType}`
      });
      setErrorMsg(isBn ? 'অবৈধ অক্ষর/কোড শনাক্ত হওয়ায় অনুরোধ ব্লক করা হয়েছে।' : 'Invalid characters detected.');
      return;
    }

    const cleanRegName = sanitizeSafeInput(regName, 120);
    if (!cleanRegName) {
      setErrorMsg(isBn ? 'অনুগ্রহ করে আপনার নাম লিখুন' : 'Please enter your name');
      return;
    }
    if (!regPhone.trim() || regPhone.trim().length < 10) {
      setErrorMsg(isBn ? 'সঠিক ১১-সংখ্যার মোবাইল নাম্বার লিখুন' : 'Please enter valid phone number');
      return;
    }
    if (!regPin.trim() || regPin.trim().length < 4) {
      setErrorMsg(isBn ? 'কমপক্ষে ৪ সংখ্যার গোপনীয় পিন সেট করুন' : 'PIN must be at least 4 digits');
      return;
    }
    if (regPin !== regConfirmPin) {
      setErrorMsg(isBn ? 'উভয় পিন নম্বর মিলছে না! পুনরায় চেক করুন।' : 'PINs do not match!');
      return;
    }

    sounds.playTap();
    setIsLoading(true);
    setErrorMsg('');

    try {
      const [{ db }, { collection, query, where, getDocs }] =
        await Promise.all([loadFirebase(), loadFirestore()]);

      const cleanPhone = regPhone.trim();

      // Check duplicate locally first
      const existingLocal = findStoredUserByPhone(cleanPhone);
      if (existingLocal) {
        setIsLoading(false);
        setErrorMsg(isBn ? 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে' : 'An account already exists with this phone number');
        return;
      }

      // Check duplicate in Firestore
      try {
        const usersRef = collection(db, 'users');
        const q = query(usersRef, where('phone', '==', cleanPhone));
        const querySnapshot = await getDocs(q);
        if (!querySnapshot.empty) {
          setIsLoading(false);
          setErrorMsg(isBn ? 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে' : 'An account already exists with this phone number');
          return;
        }
      } catch (e) {
        console.warn('Firestore phone duplicate check skipped:', e);
      }

      // Send mandatory SMS OTP before creating the account (phone + PIN + OTP)
      const deviceId = getDeviceId().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
      const otpRes = await sendSmsOtp('signup', cleanPhone, deviceId);
      setIsLoading(false);

      if (!otpRes.success) {
        if (otpRes.retryAfterSec) {
          setRegOtpCooldown(otpRes.retryAfterSec);
        }
        setErrorMsg(isBn ? otpRes.messageBn : otpRes.messageEn);
        return;
      }

      sounds.playSuccess();
      setPendingRegData({
        name: cleanRegName,
        phone: cleanPhone,
        maskedPhone: otpRes.maskedPhone || cleanPhone,
        avatarUrl: regAvatar || '',
        pin: regPin.trim(),
        deviceId
      });
      setRegOtpInput('');
      setRegOtpError('');
      setRegOtpStatus('idle');
      lastAutoRegOtpRef.current = '';
      setRegOtpListenKey((k) => k + 1);
      setRegOtpInfo(isBn ? otpRes.messageBn : otpRes.messageEn);
      setRegOtpCooldown(otpRes.cooldownSec || 30);
    } catch (err) {
      setIsLoading(false);
      console.error('Registration error:', err);
      setErrorMsg(isBn ? 'রেজিস্ট্রেশন শুরু করা যায়নি! পুনরায় চেষ্টা করুন।' : 'Could not start registration! Please retry.');
    }
  };

  const handleResendRegOtp = async () => {
    if (!pendingRegData || regOtpBusy || regOtpCooldown > 0) return;
    sounds.playTap();
    setRegOtpBusy(true);
    setRegOtpError('');
    setRegOtpInfo('');
    try {
      const otpRes = await sendSmsOtp('signup', pendingRegData.phone, pendingRegData.deviceId);
      if (!otpRes.success) {
        if (otpRes.retryAfterSec) setRegOtpCooldown(otpRes.retryAfterSec);
        setRegOtpError(isBn ? otpRes.messageBn : otpRes.messageEn);
        return;
      }
      sounds.playSuccess();
      setRegOtpInput('');
      setRegOtpStatus('idle');
      lastAutoRegOtpRef.current = '';
      setRegOtpListenKey((k) => k + 1);
      setRegOtpCooldown(otpRes.cooldownSec || 30);
      setRegOtpInfo(isBn ? otpRes.messageBn : otpRes.messageEn);
    } finally {
      setRegOtpBusy(false);
    }
  };

  const runVerifyRegOtp = useCallback(async (rawOtp: string) => {
    if (!pendingRegData || regOtpBusy || regOtpStatus === 'success') return;
    const cleanOtp = normalizeOtpDigits(rawOtp, 6);
    if (cleanOtp.length !== 6) {
      setRegOtpStatus('error');
      setRegOtpError(isBn ? 'অনুগ্রহ করে ৬ সংখ্যার OTP কোড লিখুন।' : 'Please enter the 6-digit OTP code.');
      return;
    }

    sounds.playTap();
    setRegOtpBusy(true);
    setRegOtpStatus('verifying');
    setRegOtpError('');

    try {
      const verifyRes = await verifySmsOtp('signup', pendingRegData.phone, pendingRegData.deviceId, cleanOtp);
      if (!verifyRes.success || !verifyRes.verified || !verifyRes.verifiedToken) {
        setRegOtpStatus('error');
        setRegOtpError(isBn ? verifyRes.messageBn : verifyRes.messageEn);
        setRegOtpListenKey((k) => k + 1);
        return;
      }

      const consumed = await consumeSmsVerifiedToken(
        'signup',
        pendingRegData.phone,
        pendingRegData.deviceId,
        verifyRes.verifiedToken
      );
      if (!consumed) {
        setRegOtpStatus('error');
        setRegOtpError(isBn ? 'OTP যাচাই মেয়াদোত্তীর্ণ হয়েছে। নতুন OTP নিন।' : 'OTP verification expired. Please resend OTP.');
        return;
      }

      setRegOtpStatus('success');
      setRegOtpInfo(
        isBn
          ? 'সঠিক OTP! সফলভাবে যাচাই হয়েছে — অ্যাকাউন্ট তৈরি হচ্ছে...'
          : 'Correct OTP! Verified — creating your account...'
      );
      sounds.playSuccess();

      const [{ db, safeSetDoc }, { doc }, { claimDeviceSession }] =
        await Promise.all([loadFirebase(), loadFirestore(), loadDeviceSession()]);

      const newId = 'usr_' + Date.now();
      const newUser = {
        id: newId,
        name: pendingRegData.name,
        phone: pendingRegData.phone,
        avatarUrl: pendingRegData.avatarUrl,
        pin: pendingRegData.pin,
        role: 'user' as const,
        createdAt: new Date().toISOString(),
        status: 'active' as const
      };

      // 1. Save to local persistent store immediately
      saveStoredUser(newUser);

      // 2. Save directly to Cloud Firestore so user works across all devices in real time
      await safeSetDoc(doc(db, 'users', newId), newUser).catch(() => {});

      // 3. Claim single-device session lock for this new account
      await claimDeviceSession({
        id: newUser.id,
        phone: newUser.phone,
        role: 'user',
        name: newUser.name
      }).catch(() => {});

      const finalPhone = newUser.phone;
      const finalAvatar = newUser.avatarUrl;
      markDeviceTrustedForAccount(pendingRegData.deviceId, finalPhone);
      safeStorage.setItem('protyasha_user_phone', finalPhone);
      safeStorage.setItem('protyasha_last_phone', finalPhone);
      if (finalAvatar) {
        safeStorage.setItem('protyasha_last_avatar', finalAvatar);
      }

      setTimeout(() => {
        setPendingRegData(null);
        setRegOtpInput('');
        setRegOtpStatus('idle');
        lastAutoRegOtpRef.current = '';
        setSuccessMsg(isBn ? 'সঠিক OTP! অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে।' : 'OTP verified! Account created successfully!');
        onLoginSuccess({
          id: newUser.id,
          email: `${newUser.phone}@protyasha.com`,
          role: 'user',
          name: newUser.name,
          phone: newUser.phone,
          avatarUrl: newUser.avatarUrl,
          virtualCardNumber: '9856 ' + newUser.phone.slice(-4).padStart(4, '0') + ' 2932 9162',
          accountType: 'general',
          profitPreference: false
        });
      }, 750);
    } catch (err) {
      console.error('Account creation error:', err);
      setRegOtpStatus('error');
      setRegOtpError(isBn ? 'অ্যাকাউন্ট তৈরি করা যায়নি! পুনরায় চেষ্টা করুন।' : 'Account creation failed! Please retry.');
    } finally {
      setRegOtpBusy(false);
    }
  }, [isBn, onLoginSuccess, pendingRegData, regOtpBusy, regOtpStatus]);

  const handleVerifyRegOtpAndCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    lastAutoRegOtpRef.current = normalizeOtpDigits(regOtpInput, 6);
    await runVerifyRegOtp(regOtpInput);
  };

  const handleRegOtpValueChange = useCallback((rawValue: string) => {
    const digits = normalizeOtpDigits(rawValue, 6);
    setRegOtpInput(digits);
    if (regOtpStatus === 'error') {
      setRegOtpStatus('idle');
    }
    if (regOtpError) setRegOtpError('');
    if (digits.length < 6) {
      lastAutoRegOtpRef.current = '';
      return;
    }
    if (digits !== lastAutoRegOtpRef.current) {
      lastAutoRegOtpRef.current = digits;
      void runVerifyRegOtp(digits);
    }
  }, [regOtpError, regOtpStatus, runVerifyRegOtp]);

  const { isSupported: isRegWebOtpCapable, isListening: isRegWebOtpListening } = useWebOtpAutoRead({
    enabled: Boolean(pendingRegData) && regOtpStatus !== 'success',
    resetKey: regOtpListenKey,
    onCodeReceived: (code) => {
      handleRegOtpValueChange(code);
    }
  });

  // Device Registration OTP Handlers (first-time login on any new/unregistered device)
  const handleResendDeviceOtp = async () => {
    if (!pendingDeviceAuth || devOtpBusy || devOtpCooldown > 0) return;
    sounds.playTap();
    setDevOtpBusy(true);
    setDevOtpError('');
    setDevOtpInfo('');
    try {
      const otpRes = await sendSmsOtp('device', pendingDeviceAuth.phone, pendingDeviceAuth.deviceId);
      if (!otpRes.success) {
        if (otpRes.retryAfterSec) setDevOtpCooldown(otpRes.retryAfterSec);
        setDevOtpError(isBn ? otpRes.messageBn : otpRes.messageEn);
        return;
      }
      sounds.playSuccess();
      setDevOtpInput('');
      setDevOtpStatus('idle');
      lastAutoDevOtpRef.current = '';
      setDevOtpListenKey((k) => k + 1);
      setDevOtpCooldown(otpRes.cooldownSec || 30);
      setDevOtpInfo(isBn ? otpRes.messageBn : otpRes.messageEn);
    } finally {
      setDevOtpBusy(false);
    }
  };

  const runVerifyDeviceOtp = useCallback(async (rawOtp: string) => {
    if (!pendingDeviceAuth || devOtpBusy || devOtpStatus === 'success') return;
    const cleanOtp = normalizeOtpDigits(rawOtp, 6);
    if (cleanOtp.length !== 6) {
      setDevOtpStatus('error');
      setDevOtpError(isBn ? 'অনুগ্রহ করে ৬ সংখ্যার OTP কোড দিন।' : 'Please enter the 6-digit OTP code.');
      return;
    }

    sounds.playTap();
    setDevOtpBusy(true);
    setDevOtpStatus('verifying');
    setDevOtpError('');

    try {
      const verifyRes = await verifySmsOtp('device', pendingDeviceAuth.phone, pendingDeviceAuth.deviceId, cleanOtp);
      if (!verifyRes.success || !verifyRes.verified || !verifyRes.verifiedToken) {
        setDevOtpStatus('error');
        setDevOtpError(isBn ? verifyRes.messageBn : verifyRes.messageEn);
        setDevOtpListenKey((k) => k + 1);
        return;
      }

      const consumed = await consumeSmsVerifiedToken(
        'device',
        pendingDeviceAuth.phone,
        pendingDeviceAuth.deviceId,
        verifyRes.verifiedToken
      );
      if (!consumed) {
        setDevOtpStatus('error');
        setDevOtpError(isBn ? 'OTP যাচাই মেয়াদোত্তীর্ণ হয়েছে। নতুন OTP পাঠান।' : 'OTP verification expired. Please resend.');
        return;
      }

      const { claimDeviceSession } = await loadDeviceSession();
      const lockResult = await claimDeviceSession({
        id: pendingDeviceAuth.session.id || pendingDeviceAuth.session.phone,
        phone: pendingDeviceAuth.session.phone,
        role: pendingDeviceAuth.session.role,
        name: pendingDeviceAuth.session.name,
        forceTakeover: pendingDeviceAuth.forceAdminTakeover
      });

      if (!lockResult.allowed) {
        setPendingDeviceAuth(null);
        setDevOtpInput('');
        setDevOtpStatus('idle');
        lastAutoDevOtpRef.current = '';
        if (pendingDeviceAuth.session.role === 'admin') {
          setCanForceAdminLogin(Boolean(lockResult.canForceTakeover));
        }
        setErrorMsg(
          isBn
            ? (lockResult.messageBn || 'অন্য ডিভাইসে লগইন করা আছে')
            : (lockResult.messageEn || 'Already logged in on another device')
        );
        return;
      }

      // Mark this device as verified/registered for this account
      markDeviceTrustedForAccount(pendingDeviceAuth.deviceId, pendingDeviceAuth.phone);

      if (pendingDeviceAuth.staffSessionObj) {
        try {
          sessionStorage.setItem(
            'protyasha_support_staff_session',
            JSON.stringify(pendingDeviceAuth.staffSessionObj)
          );
        } catch {}
      }

      safeStorage.setItem('protyasha_last_phone', pendingDeviceAuth.session.phone || pendingDeviceAuth.rawId);
      if (pendingDeviceAuth.session.role !== 'admin') {
        safeStorage.setItem('protyasha_user_phone', pendingDeviceAuth.session.phone || pendingDeviceAuth.rawId);
      }
      if (pendingDeviceAuth.session.avatarUrl) {
        safeStorage.setItem('protyasha_last_avatar', pendingDeviceAuth.session.avatarUrl);
      }

      clearFailedAuthAttempts(pendingDeviceAuth.session.phone || pendingDeviceAuth.rawId);
      if (pendingDeviceAuth.session.role === 'admin') {
        clearFailedAuthAttempts(pendingDeviceAuth.rawId);
        clearFailedAuthAttempts('01777877207');
      }

      if (!pendingDeviceAuth.skipEnroll && (Boolean(pendingDeviceAuth.forceEnroll) || enableFingerprintOnLogin)) {
        try {
          const bioRes = await enrollFingerprintAccount({
            accountId: pendingDeviceAuth.rawId || pendingDeviceAuth.session.phone,
            pin: pendingDeviceAuth.pin,
            name: pendingDeviceAuth.session.name,
            role: pendingDeviceAuth.session.role
          });
          if (bioRes.success) {
            setEnrolledBioAccount(getEnrolledBiometricAccount(pendingDeviceAuth.rawId || pendingDeviceAuth.session.phone));
          }
        } catch {}
      }

      setDevOtpStatus('success');
      setDevOtpInfo(
        isBn
          ? 'সঠিক OTP! এই ডিভাইসটি সফলভাবে নিবন্ধন হয়েছে।'
          : 'Correct OTP! This device is now verified.'
      );
      sounds.playSuccess();

      const verifiedSession = pendingDeviceAuth.session;
      setTimeout(() => {
        setPendingDeviceAuth(null);
        setDevOtpInput('');
        setDevOtpStatus('idle');
        lastAutoDevOtpRef.current = '';
        setSuccessMsg(
          isBn
            ? 'নতুন ডিভাইস যাচাই সফল! স্বাগতম।'
            : 'Device verified successfully!'
        );
        onLoginSuccess(verifiedSession);
      }, 750);
    } catch (err) {
      console.error('Device OTP verification error:', err);
      setDevOtpStatus('error');
      setDevOtpError(isBn ? 'ডিভাইস যাচাই ব্যর্থ হয়েছে। আবার চেষ্টা করুন।' : 'Device verification failed.');
    } finally {
      setDevOtpBusy(false);
    }
  }, [devOtpBusy, devOtpStatus, enableFingerprintOnLogin, isBn, onLoginSuccess, pendingDeviceAuth]);

  const handleVerifyDeviceOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    lastAutoDevOtpRef.current = normalizeOtpDigits(devOtpInput, 6);
    await runVerifyDeviceOtp(devOtpInput);
  };

  const handleDevOtpValueChange = useCallback((rawValue: string) => {
    const digits = normalizeOtpDigits(rawValue, 6);
    setDevOtpInput(digits);
    if (devOtpStatus === 'error') {
      setDevOtpStatus('idle');
    }
    if (devOtpError) setDevOtpError('');
    if (digits.length < 6) {
      lastAutoDevOtpRef.current = '';
      return;
    }
    if (digits !== lastAutoDevOtpRef.current) {
      lastAutoDevOtpRef.current = digits;
      void runVerifyDeviceOtp(digits);
    }
  }, [devOtpError, devOtpStatus, runVerifyDeviceOtp]);

  const { isSupported: isDevWebOtpCapable, isListening: isDevWebOtpListening } = useWebOtpAutoRead({
    enabled: Boolean(pendingDeviceAuth) && devOtpStatus !== 'success',
    resetKey: devOtpListenKey,
    onCodeReceived: (code) => {
      handleDevOtpValueChange(code);
    }
  });

  // 1-Tap Visitor Mode Login (Respects Admin Visitor Mode Control)
  const handleVisitorLogin = () => {
    sounds.playTap();
    if (!isVisitorModeEnabled) {
      setActiveModal('visitor_blocked');
      return;
    }
    sounds.playSuccess();
    onLoginSuccess({
      email: 'visitor@protashacablenetwork.com',
      role: 'visitor',
      name: isBn ? 'সম্মানিত ভিজিটর' : 'Guest Visitor',
      phone: '01777877207',
      virtualCardNumber: '9856 0000 2932 9162',
      accountType: 'general',
      profitPreference: false
    });
  };

  const displayAvatar = safeStorage.getItem('protyasha_last_avatar') || adminAvatar;

  if (isResetPageOpen) {
    return (
      <PinResetPage
        lang={lang}
        initialPhone={accountNumber}
        onBack={() => {
          if (typeof window !== 'undefined' && (window.history.state as any)?.appSubView === 'loginModal') {
            window.history.back();
          } else {
            setIsResetPageOpen(false);
          }
        }}
        onResetComplete={(resetPhone, msgBn, msgEn) => {
          setAccountNumber(resetPhone);
          setPin('');
          setErrorMsg('');
          setBioNotice('');
          setEnrolledBioAccount(getEnrolledBiometricAccount(resetPhone));
          setSuccessMsg(isBn ? msgBn : msgEn);
          if (typeof window !== 'undefined' && (window.history.state as any)?.appSubView === 'loginModal') {
            window.history.back();
          } else {
            setIsResetPageOpen(false);
          }
        }}
      />
    );
  }

  const handlePageModeChange = (next: LoginPageMode) => {
    setPageMode(next);
    setErrorMsg('');
    setCanForceAdminLogin(false);
  };

  const handleFooterAction = (_kind: 'store' | 'offer' | 'help', url: string) => {
    if (url.startsWith('tel:')) {
      window.location.href = url;
    } else if (url.startsWith('http')) {
      window.open(url, '_blank');
    } else if (url === '#store' || url === '#offer' || url === '#help') {
      setActiveModal(url.replace('#', '') as 'store' | 'offer' | 'help');
    } else {
      handleVisitorLogin();
    }
  };

  return (
    <>
      <LoginTemplatesRenderer
        lang={lang}
        pageMode={pageMode}
        onChangePageMode={handlePageModeChange}
        onLanguageChange={onLanguageChange}
        themeConfig={effectiveThemeConfig}
        footerConfig={footerConfig}
        fallbackAvatar={displayAvatar}
        accountNumber={accountNumber}
        onAccountNumberChange={(val) => {
          setAccountNumber(val);
          if (onClearSessionNotice) onClearSessionNotice();
        }}
        pin={pin}
        onPinChange={(val) => {
          const cleanVal = toEnglishNumber(val).replace(/[^0-9]/g, '');
          setPin(cleanVal);
          if (bioNotice) setBioNotice('');
        }}
        showPin={showPin}
        onToggleShowPin={() => setShowPin((prev) => !prev)}
        pinInputRef={pinInputRef}
        honeypotTrap={honeypotTrap}
        onHoneypotChange={setHoneypotTrap}
        onLoginSubmit={handleLoginSubmit}
        onForceAdminLogin={() => performLogin(true)}
        canForceAdminLogin={canForceAdminLogin}
        enrolledBioAccount={enrolledBioAccount}
        isBiometricBusy={isBiometricBusy}
        enableFingerprintOnLogin={enableFingerprintOnLogin}
        onToggleEnableFingerprint={setEnableFingerprintOnLogin}
        onFingerprintLogin={handleFingerprintLogin}
        onRemoveBiometric={() => {
          if (!enrolledBioAccount) return;
          removeBiometricAccount(enrolledBioAccount.accountId);
          setEnrolledBioAccount(null);
          setBioNotice(isBn ? 'ফিঙ্গারপ্রিন্ট সরানো হয়েছে। পিন দিয়ে লগইন করুন।' : 'Fingerprint removed. Sign in with PIN.');
        }}
        onOpenResetPin={() => {
          setErrorMsg('');
          setSuccessMsg('');
          setCanForceAdminLogin(false);
          if (onClearExternalSuccessMsg) onClearExternalSuccessMsg();
          if (onOpenPinReset) {
            onOpenPinReset(accountNumber);
          } else {
            setIsResetPageOpen(true);
          }
        }}
        regName={regName}
        onRegNameChange={setRegName}
        regPhone={regPhone}
        onRegPhoneChange={setRegPhone}
        regAvatar={regAvatar}
        onRegAvatarUpload={handleImageUpload}
        regPin={regPin}
        onRegPinChange={(val) => setRegPin(val.replace(/[^0-9]/g, ''))}
        regConfirmPin={regConfirmPin}
        onRegConfirmPinChange={(val) => setRegConfirmPin(val.replace(/[^0-9]/g, ''))}
        showRegPin={showRegPin}
        onToggleShowRegPin={() => setShowRegPin((prev) => !prev)}
        onRegisterSubmit={handleRegisterSubmit}
        onVisitorLogin={handleVisitorLogin}
        isVisitorModeEnabled={isVisitorModeEnabled}
        onFooterAction={handleFooterAction}
        isLoading={isLoading}
        lockoutSec={lockoutSec}
        sessionNotice={sessionNotice}
        errorMsg={errorMsg}
        bioNotice={bioNotice}
        successMsg={successMsg}
      />

      {/* Informational Pop-up Modal for Store, Offer, and Help */}
      {activeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2.5">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
                  activeModal === 'store' ? 'bg-rose-50 dark:bg-rose-950/50 text-[#E52E2E]' :
                  activeModal === 'offer' ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600' :
                  activeModal === 'visitor_blocked' ? 'bg-rose-50 dark:bg-rose-950/50 text-[#E52E2E]' :
                  'bg-blue-50 dark:bg-blue-950/50 text-blue-600'
                }`}>
                  {activeModal === 'store' && <Store className="w-5 h-5" />}
                  {activeModal === 'offer' && <Tag className="w-5 h-5" />}
                  {activeModal === 'help' && <Headphones className="w-5 h-5" />}
                  {activeModal === 'visitor_blocked' && <UserPlus className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                    {activeModal === 'store' && (isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : 'Protasha Cable Network')}
                    {activeModal === 'offer' && (isBn ? 'চলমান স্পেশাল অফার' : 'Special Offers')}
                    {activeModal === 'help' && (isBn ? 'কাস্টমার সাপোর্ট ও সাহায্য' : 'Customer Support & Help')}
                    {activeModal === 'visitor_blocked' &&
                      (visitorDisabledTitle?.trim() ||
                        (isBn ? 'নতুন একাউন্ট তৈরি করুন' : 'Create an Account'))}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {activeModal === 'store' && (isBn ? 'প্রধান শাখা ও কাস্টমার পয়েন্ট' : 'Head Office & Customer Point')}
                    {activeModal === 'offer' && (isBn ? 'বর্তমান ডিসকাউন্ট প্যাকেজ' : 'Active Discounts')}
                    {activeModal === 'help' && (isBn ? '২৪/৭ সার্বক্ষণিক হেল্পলাইন' : '24/7 Dedicated Support')}
                    {activeModal === 'visitor_blocked' &&
                      (isBn ? 'সরাসরি ভিজিটর মোড বর্তমানে বন্ধ রয়েছে' : 'Direct Visitor Mode is currently disabled')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  closeActiveModal();
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white active:scale-95 transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {activeModal === 'store' && (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                      <MapPin className="w-4 h-4 text-[#E52E2E]" />
                      <span>{isBn ? 'প্রধান অফিসের ঠিকানা' : 'Head Office Address'}</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 pl-5 font-medium leading-relaxed">
                      {isBn 
                        ? 'দত্তপাড়া আনন্দ বাজার (টানা ব্রীজ), হাজী আবেদ আলী মার্কেট, ইসলামপুর, জামালপুর' 
                        : 'Duttapara Ananda Bazar (Tana Bridge), Haji Abed Ali Market, Islampur, Jamalpur'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                      <Clock className="w-4 h-4 text-emerald-600" />
                      <span>{isBn ? 'খোলা থাকার সময়সূচি' : 'Operating Hours'}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 pl-5">
                      {isBn ? 'প্রতিদিন সকাল ৯:০০ টা থেকে রাত ৯:০০ টা (শুক্রবার ও ছুটির দিনসহ খোলা)।' : 'Everyday 9:00 AM - 9:00 PM (Open 7 days a week).'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                      <Phone className="w-4 h-4 text-blue-600" />
                      <span>{isBn ? 'সরাসরি যোগাযোগ' : 'Direct Contact'}</span>
                    </div>
                    <p className="text-slate-800 dark:text-slate-100 pl-5 font-bold text-sm tabular-nums">
                      01777877207
                    </p>
                  </div>
                </div>
              )}

              {activeModal === 'offer' && (
                <div className="space-y-2.5">
                  {banners && banners.filter(b => b.isActive).length > 0 ? (
                    <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                      {banners.filter(b => b.isActive).map((banner) => (
                        <div
                          key={banner.id}
                          className="rounded-2xl bg-white dark:bg-slate-800 border border-rose-200/80 dark:border-slate-700 overflow-hidden shadow-2xs hover:shadow-xs transition-shadow"
                        >
                          {banner.imageUrl && (
                            <div className="w-full h-28 relative overflow-hidden bg-slate-100 dark:bg-slate-700">
                              <img src={banner.imageUrl} alt={banner.titleBn || 'Banner'} className="w-full h-full object-cover" />
                              {(banner.badgeBn || banner.badgeEn) && (
                                <div className="absolute top-2 left-2">
                                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#E52E2E] text-white shadow-xs">
                                    {isBn ? banner.badgeBn : (banner.badgeEn || banner.badgeBn)}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                          <div className="p-3">
                            {!banner.imageUrl && (banner.badgeBn || banner.badgeEn) && (
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#E52E2E] text-white">
                                  {isBn ? banner.badgeBn : (banner.badgeEn || banner.badgeBn)}
                                </span>
                              </div>
                            )}
                            {(banner.titleBn || banner.titleEn) && (
                              <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                                {isBn ? banner.titleBn : banner.titleEn}
                              </h4>
                            )}
                            {(banner.subtitleBn || banner.subtitleEn) && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                {isBn ? banner.subtitleBn : banner.subtitleEn}
                              </p>
                            )}
                            <a
                              href={banner.linkUrl?.startsWith('tel:') ? banner.linkUrl : 'tel:01777877207'}
                              className="mt-2.5 inline-flex items-center justify-center gap-1.5 w-full py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-[#E52E2E] dark:text-rose-300 text-xs font-bold transition-colors"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{isBn ? 'অফারটি নিতে যোগাযোগ করুন (01777877207)' : 'Call to Claim (01777877207)'}</span>
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-6 text-center">
                      <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-500 mx-auto flex items-center justify-center mb-2">
                        <Tag className="w-6 h-6" />
                      </div>
                      <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm mb-1">
                        {isBn ? 'বর্তমানে কোনো নতুন স্পেশাল অফার নেই' : 'No Active Offers Right Now'}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isBn ? 'নতুন ডিসকাউন্ট প্যাকেজ ও উৎসবের স্পেশাল অফার দ্রুতই এখানে আপডেট করা হবে।' : 'New promotional offers and discounts will be available soon.'}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {activeModal === 'help' && (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                      <Phone className="w-4 h-4 text-[#E52E2E]" />
                      <span>{isBn ? 'কাস্টমার কেয়ার হেল্পলাইন (২৪/৭)' : 'Customer Helpline (24/7)'}</span>
                    </div>
                    <p className="text-slate-800 dark:text-slate-100 pl-5 font-bold text-sm tabular-nums">
                      01777877207
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                      <Headphones className="w-4 h-4 text-emerald-600" />
                      <span>{isBn ? 'হোয়াটসঅ্যাপ ও টেকনিক্যাল সাপোর্ট' : 'WhatsApp & Technical Support'}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 pl-5">
                      {isBn ? 'ইন্টারনেট বা ক্যাবল সংযোগের যে কোনো সমস্যায় আমাদের টেকনিক্যাল টিম ২৪ ঘণ্টা প্রস্তুত রয়েছে।' : 'Our technical support team is ready 24/7 for internet or cable issues.'}
                    </p>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-1">
                      <span className="text-base">✉️</span>
                      <span>{isBn ? 'অফিসিয়াল ইমেইল সাপোর্ট' : 'Official Email Support'}</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 pl-5 font-semibold text-xs">
                      protashacablenetwork@gmail.com
                    </p>
                  </div>
                </div>
              )}

              {activeModal === 'visitor_blocked' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-slate-700 dark:text-slate-200">
                    <p className="font-semibold leading-relaxed text-xs sm:text-[13px]">
                      {visitorDisabledMessage?.trim() ||
                        (isBn
                          ? 'অ্যাডমিন বর্তমানে সরাসরি ভিজিটর মোড বন্ধ রেখেছেন। অ্যাপের তথ্য দেখতে ও সেবা ব্যবহার করতে অনুগ্রহ করে আপনার মোবাইল নাম্বার দিয়ে একটি নতুন একাউন্ট খুলুন অথবা লগইন করুন।'
                          : 'Direct Visitor Mode is currently turned off by the admin. Please create a new account with your mobile number or sign in to access the app.')}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <p className="text-[11px] font-medium text-emerald-900 dark:text-emerald-200 leading-relaxed">
                      {isBn
                        ? 'নতুন একাউন্ট খুলতে মাত্র ৩০ সেকেন্ড সময় লাগবে — নাম, মোবাইল নাম্বার ও পিন দিলেই সরাসরি প্রবেশ করতে পারবেন।'
                        : 'Creating an account takes only 30 seconds — just enter your name, mobile number, and a PIN.'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Close / Action Buttons */}
            {activeModal === 'visitor_blocked' ? (
              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setActiveModal(null);
                    setPageMode('register');
                    setErrorMsg('');
                    setSuccessMsg('');
                    setCanForceAdminLogin(false);
                  }}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold text-sm shadow-md shadow-emerald-600/25 flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{isBn ? 'নতুন একাউন্ট খুলুন' : 'Create New Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setActiveModal(null);
                    setPageMode('login');
                    setErrorMsg('');
                  }}
                  className="w-full py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-98 transition-all cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isBn ? 'আগে থেকেই একাউন্ট আছে? লগইন করুন' : 'Already have an account? Sign In'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  closeActiveModal();
                }}
                className="w-full mt-4 py-3 rounded-2xl bg-[#E52E2E] hover:bg-[#D32F2F] text-white font-bold text-sm shadow-md active:scale-98 transition-all cursor-pointer"
              >
                {isBn ? 'ঠিক আছে' : 'OK'}
              </button>
            )}
          </div>
        </div>
      )}
      {/* Registration SMS OTP Verification Modal */}
      {pendingRegData && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <form
            onSubmit={handleVerifyRegOtpAndCreateAccount}
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {isBn ? 'মোবাইল OTP যাচাই করুন' : 'Verify Mobile OTP'}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {pendingRegData.maskedPhone}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={regOtpBusy}
                onClick={() => {
                  sounds.playTap();
                  setPendingRegData(null);
                  setRegOtpInput('');
                  setRegOtpError('');
                  setRegOtpStatus('idle');
                  lastAutoRegOtpRef.current = '';
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {regOtpInfo && !regOtpError && regOtpStatus !== 'success' && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-start gap-2">
                <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{regOtpInfo}</span>
              </div>
            )}

            {regOtpError && regOtpStatus !== 'error' && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs font-bold">
                {regOtpError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isBn ? 'SMS-এ প্রাপ্ত ৬ সংখ্যার OTP (অটো-ভেরিফাই)' : '6-Digit SMS OTP (Auto-Verify)'} *
              </label>
              <input
                type="tel"
                name="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="one-time-code"
                autoFocus
                disabled={regOtpStatus === 'success'}
                value={regOtpInput}
                onChange={(e) => handleRegOtpValueChange(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) {
                    e.preventDefault();
                    handleRegOtpValueChange(pasted);
                  }
                }}
                placeholder="• • • • • •"
                required
                className={`w-full h-14 px-4 text-center tracking-[0.45em] text-2xl font-black bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl border-2 focus:outline-none transition-colors ${
                  regOtpStatus === 'success'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : regOtpStatus === 'error'
                    ? 'border-rose-500 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                    : regOtpStatus === 'verifying'
                    ? 'border-amber-400 focus:border-amber-500'
                    : 'border-slate-200 dark:border-slate-700 focus:border-emerald-500'
                }`}
              />

              {/* Live Auto-Read / Auto-Verify Status Strip */}
              <div className="mt-2 min-h-[20px]">
                {regOtpStatus === 'verifying' ? (
                  <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1.5">
                    <span className="w-3 h-3 rounded-full border-2 border-amber-500/30 border-t-amber-600 animate-spin" />
                    <span>{isBn ? 'OTP স্বয়ংক্রিয়ভাবে যাচাই করা হচ্ছে...' : 'Auto-verifying OTP...'}</span>
                  </p>
                ) : regOtpStatus === 'success' ? (
                  <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{isBn ? 'সঠিক OTP! অ্যাকাউন্ট তৈরি হচ্ছে...' : 'Correct OTP! Creating account...'}</span>
                  </p>
                ) : regOtpStatus === 'error' && regOtpError ? (
                  <p className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400 text-center">
                    {regOtpError}
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5 text-center">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isRegWebOtpListening ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                    <span>
                      {isBn
                        ? isRegWebOtpCapable && isRegWebOtpListening
                          ? 'SMS এলেই OTP অটো-টাইপ হয়ে নিজে থেকেই যাচাই হবে...'
                          : 'SMS নোটিফিকেশন থেকে OTP অটো-ফিল হলেই যাচাই হবে'
                        : isRegWebOtpCapable && isRegWebOtpListening
                        ? 'Listening for SMS — OTP will auto-fill & verify...'
                        : 'OTP auto-verifies as soon as 6 digits fill in'}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={regOtpBusy || regOtpInput.length !== 6 || regOtpStatus === 'success'}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-extrabold text-sm shadow-md shadow-emerald-600/25 flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-70 cursor-pointer"
            >
              {regOtpStatus === 'success' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isBn ? 'সঠিক OTP — অ্যাকাউন্ট তৈরি হচ্ছে!' : 'Verified!'}</span>
                </>
              ) : regOtpBusy ? (
                <span>{isBn ? 'যাচাই হচ্ছে...' : 'Verifying...'}</span>
              ) : (
                <span>{isBn ? 'যাচাই করে অ্যাকাউন্ট খুলুন' : 'Verify & Create Account'}</span>
              )}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              {regOtpCooldown > 0 ? (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-bold">
                  <Clock className="w-3.5 h-3.5" />
                  {isBn ? `${regOtpCooldown} সেকেন্ড পর আবার পাঠান` : `Resend in ${regOtpCooldown}s`}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={regOtpBusy}
                  onClick={handleResendRegOtp}
                  className="inline-flex items-center gap-1.5 font-extrabold text-[#E52E2E] hover:underline cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isBn ? 'আবার OTP পাঠান' : 'Resend OTP'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={regOtpBusy}
                onClick={() => {
                  setPendingRegData(null);
                  setRegOtpInput('');
                  setRegOtpError('');
                  setRegOtpStatus('idle');
                  lastAutoRegOtpRef.current = '';
                }}
                className="text-slate-500 dark:text-slate-400 font-semibold hover:underline cursor-pointer"
              >
                {isBn ? 'নাম্বার বদলান' : 'Change'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* First-Time Device Registration SMS OTP Modal */}
      {pendingDeviceAuth && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <form
            onSubmit={handleVerifyDeviceOtpSubmit}
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {isBn ? 'নতুন ডিভাইস রেজিস্ট্রেশন OTP' : 'New Device Verification OTP'}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {pendingDeviceAuth.maskedPhone}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={devOtpBusy}
                onClick={() => {
                  sounds.playTap();
                  setPendingDeviceAuth(null);
                  setDevOtpInput('');
                  setDevOtpError('');
                  setDevOtpStatus('idle');
                  lastAutoDevOtpRef.current = '';
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {devOtpInfo && !devOtpError && devOtpStatus !== 'success' && (
              <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200 text-xs font-semibold flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{devOtpInfo}</span>
              </div>
            )}

            {devOtpError && devOtpStatus !== 'error' && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs font-bold">
                {devOtpError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isBn ? 'SMS-এ প্রাপ্ত ৬ সংখ্যার OTP (অটো-ভেরিফাই)' : '6-Digit SMS OTP (Auto-Verify)'} *
              </label>
              <input
                type="tel"
                name="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="one-time-code"
                autoFocus
                disabled={devOtpStatus === 'success'}
                value={devOtpInput}
                onChange={(e) => handleDevOtpValueChange(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) {
                    e.preventDefault();
                    handleDevOtpValueChange(pasted);
                  }
                }}
                placeholder="• • • • • •"
                required
                className={`w-full h-14 px-4 text-center tracking-[0.45em] text-2xl font-black bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl border-2 focus:outline-none transition-colors ${
                  devOtpStatus === 'success'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : devOtpStatus === 'error'
                    ? 'border-rose-500 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                    : devOtpStatus === 'verifying'
                    ? 'border-amber-400 focus:border-amber-500'
                    : 'border-slate-200 dark:border-slate-700 focus:border-blue-600'
                }`}
              />

              <div className="mt-2 min-h-[20px]">
                {devOtpStatus === 'verifying' ? (
                  <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1.5">
                    <span className="w-3 h-3 rounded-full border-2 border-amber-500/30 border-t-amber-600 animate-spin" />
                    <span>{isBn ? 'OTP স্বয়ংক্রিয়ভাবে যাচাই করা হচ্ছে...' : 'Auto-verifying OTP...'}</span>
                  </p>
                ) : devOtpStatus === 'success' ? (
                  <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{isBn ? 'সঠিক OTP! ডিভাইস নিবন্ধন সম্পন্ন হয়েছে।' : 'Correct OTP! Device verified.'}</span>
                  </p>
                ) : devOtpStatus === 'error' && devOtpError ? (
                  <p className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400 text-center">
                    {devOtpError}
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5 text-center">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isDevWebOtpListening ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                    <span>
                      {isBn
                        ? isDevWebOtpCapable && isDevWebOtpListening
                          ? 'SMS এলেই OTP অটো-টাইপ হয়ে নিজে থেকেই যাচাই হবে...'
                          : 'SMS নোটিফিকেশন থেকে OTP অটো-ফিল হলেই যাচাই হবে'
                        : isDevWebOtpCapable && isDevWebOtpListening
                        ? 'Listening for SMS — OTP will auto-fill & verify...'
                        : 'OTP auto-verifies as soon as 6 digits fill in'}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={devOtpBusy || devOtpInput.length !== 6 || devOtpStatus === 'success'}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-extrabold text-sm shadow-md shadow-blue-600/25 flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-70 cursor-pointer"
            >
              {devOtpStatus === 'success' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isBn ? 'সঠিক OTP — লগইন হচ্ছে!' : 'Verified!'}</span>
                </>
              ) : devOtpBusy ? (
                <span>{isBn ? 'যাচাই হচ্ছে...' : 'Verifying...'}</span>
              ) : (
                <span>{isBn ? 'ডিভাইস যাচাই করে লগইন করুন' : 'Verify Device & Sign In'}</span>
              )}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              {devOtpCooldown > 0 ? (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-bold">
                  <Clock className="w-3.5 h-3.5" />
                  {isBn ? `${devOtpCooldown} সেকেন্ড পর আবার পাঠান` : `Resend in ${devOtpCooldown}s`}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={devOtpBusy}
                  onClick={handleResendDeviceOtp}
                  className="inline-flex items-center gap-1.5 font-extrabold text-[#E52E2E] hover:underline cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isBn ? 'আবার OTP পাঠান' : 'Resend OTP'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={devOtpBusy}
                onClick={() => {
                  setPendingDeviceAuth(null);
                  setDevOtpInput('');
                  setDevOtpError('');
                  setDevOtpStatus('idle');
                  lastAutoDevOtpRef.current = '';
                }}
                className="text-slate-500 dark:text-slate-400 font-semibold hover:underline cursor-pointer"
              >
                {isBn ? 'বাতিল করুন' : 'Cancel'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
