import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone
} from 'lucide-react';
import { Language, PinResetRequest } from '../types';
import { sounds } from '../utils/audio';
import { toBengaliNumber } from '../utils/formatters';
import {
  completePinResetWithNewPin,
  findLatestDevicePinResetRequest,
  formatRemainingDuration,
  getOtpDeviceBlockStatus,
  MAX_OTP_ATTEMPTS,
  OTP_COOLDOWN_SEC,
  OTP_HELPLINE_PHONE,
  OtpDeviceBlockStatus,
  requestPinResetOtp,
  verifyPinResetOtp
} from '../utils/pinResetOtp';
import { normalizeOtpDigits, useWebOtpAutoRead } from '../utils/useWebOtpAutoRead';

interface PinResetPageProps {
  lang: Language;
  initialPhone?: string;
  onBack: () => void;
  onResetComplete: (phone: string, messageBn: string, messageEn: string) => void;
}

export const PinResetPage: React.FC<PinResetPageProps> = ({
  lang,
  initialPhone = '',
  onBack,
  onResetComplete
}) => {
  const isBn = lang === 'bn';

  const [phone, setPhone] = useState(() => {
    const clean = (initialPhone || '').trim();
    return clean.toLowerCase() === 'admin' ? '' : clean;
  });
  const [activeRequest, setActiveRequest] = useState<PinResetRequest | null>(null);
  const [step, setStep] = useState<'request' | 'verify_otp' | 'set_pin'>('request');

  const [otpInput, setOtpInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [isCheckingDevice, setIsCheckingDevice] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const [blockStatus, setBlockStatus] = useState<OtpDeviceBlockStatus | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [blockRemainingMs, setBlockRemainingMs] = useState(0);

  const [otpStatus, setOtpStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>('idle');
  const [otpListenKey, setOtpListenKey] = useState(0);
  const lastAutoSubmittedOtpRef = useRef('');
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, []);

  // Initial load: check 8-hour device lock & resume pending/verified OTP request if any
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      setIsCheckingDevice(true);
      try {
        const [status, latestReq] = await Promise.all([
          getOtpDeviceBlockStatus(),
          findLatestDevicePinResetRequest()
        ]);
        if (!mounted) return;
        setBlockStatus(status);
        setCooldownSec(status.cooldownRemainingSec);
        setBlockRemainingMs(status.remainingMs);

        if (latestReq && !status.isBlocked) {
          setActiveRequest(latestReq);
          if (!phone) setPhone(latestReq.phone);
          if (latestReq.status === 'verified') {
            setStep('set_pin');
          } else if (latestReq.status === 'pending') {
            setStep('verify_otp');
          }
        }
      } finally {
        if (mounted) setIsCheckingDevice(false);
      }
    };
    init();
    return () => {
      mounted = false;
    };
  }, []);

  // 1-second timer for 30s OTP cooldown & 8-hour device lock countdown
  useEffect(() => {
    if (cooldownSec <= 0 && blockRemainingMs <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
      setBlockRemainingMs((prev) => {
        if (prev <= 1000) {
          if (prev > 0) {
            void getOtpDeviceBlockStatus().then((st) => {
              setBlockStatus(st);
              setBlockRemainingMs(st.remainingMs);
            });
          }
          return 0;
        }
        return prev - 1000;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec, blockRemainingMs]);

  const applyBlockStatus = (status: OtpDeviceBlockStatus) => {
    setBlockStatus(status);
    setCooldownSec(status.cooldownRemainingSec);
    setBlockRemainingMs(status.remainingMs);
  };

  const handleSendOrResendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isBusy || cooldownSec > 0 || blockRemainingMs > 0) return;

    sounds.playTap();
    setIsBusy(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const targetPhone = phone.trim() || activeRequest?.phone || '';
      const res = await requestPinResetOtp(targetPhone);
      applyBlockStatus(res.blockStatus);

      if (!res.success || !res.request) {
        setErrorMsg(isBn ? res.messageBn : res.messageEn);
        return;
      }

      sounds.playSuccess();
      setActiveRequest(res.request);
      setPhone(res.request.phone);
      setOtpInput('');
      setOtpStatus('idle');
      lastAutoSubmittedOtpRef.current = '';
      setOtpListenKey((k) => k + 1);
      setStep('verify_otp');
      setInfoMsg(isBn ? res.messageBn : res.messageEn);
    } catch {
      setErrorMsg(
        isBn
          ? 'OTP পাঠানো যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।'
          : 'Failed to send OTP. Check internet connection and retry.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const runVerifyOtp = useCallback(async (rawOtp: string) => {
    const code = normalizeOtpDigits(rawOtp, 6);
    if (!activeRequest || isBusy || blockRemainingMs > 0 || otpStatus === 'success') return;
    if (code.length < 4) return;

    sounds.playTap();
    setIsBusy(true);
    setOtpStatus('verifying');
    setErrorMsg('');
    setInfoMsg('');

    try {
      const res = await verifyPinResetOtp(activeRequest.id, code);
      applyBlockStatus(res.blockStatus);

      if (!res.success || !res.request) {
        setOtpStatus('error');
        setErrorMsg(isBn ? res.messageBn : res.messageEn);
        setOtpListenKey((k) => k + 1);
        return;
      }

      sounds.playSuccess();
      setOtpStatus('success');
      setActiveRequest(res.request);
      setInfoMsg(
        isBn
          ? 'সঠিক OTP! সফলভাবে যাচাই হয়েছে। নতুন পিন সেট করুন...'
          : 'Correct OTP! Verified successfully. Proceeding to new PIN...'
      );
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
      advanceTimerRef.current = window.setTimeout(() => {
        setStep('set_pin');
      }, 750);
    } catch {
      setOtpStatus('error');
      setErrorMsg(isBn ? 'OTP যাচাই ব্যর্থ হয়েছে। আবার চেষ্টা করুন।' : 'OTP verification failed.');
      setOtpListenKey((k) => k + 1);
    } finally {
      setIsBusy(false);
    }
  }, [activeRequest, blockRemainingMs, isBn, isBusy, otpStatus]);

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    lastAutoSubmittedOtpRef.current = normalizeOtpDigits(otpInput, 6);
    await runVerifyOtp(otpInput);
  };

  const handleOtpValueChange = useCallback((rawValue: string) => {
    const digits = normalizeOtpDigits(rawValue, 6);
    setOtpInput(digits);
    if (otpStatus === 'error') {
      setOtpStatus('idle');
    }
    if (errorMsg) setErrorMsg('');
    if (digits.length < 6) {
      lastAutoSubmittedOtpRef.current = '';
      return;
    }
    if (digits !== lastAutoSubmittedOtpRef.current) {
      lastAutoSubmittedOtpRef.current = digits;
      void runVerifyOtp(digits);
    }
  }, [errorMsg, otpStatus, runVerifyOtp]);

  const isAutoReadActive =
    step === 'verify_otp' &&
    Boolean(activeRequest) &&
    !(blockStatus?.isBlocked && blockRemainingMs > 0) &&
    otpStatus !== 'success';

  const { isSupported: isWebOtpCapable, isListening: isWebOtpListening } = useWebOtpAutoRead({
    enabled: isAutoReadActive,
    resetKey: otpListenKey,
    onCodeReceived: (code) => {
      handleOtpValueChange(code);
    }
  });

  const handleSaveNewPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !activeRequest) return;

    const cleanPin = newPin.trim();
    const cleanConfirm = confirmPin.trim();
    if (!/^\d{4,8}$/.test(cleanPin)) {
      setErrorMsg(
        isBn
          ? 'নতুন পিন অবশ্যই ৪ থেকে ৮ সংখ্যার হতে হবে (শুধু ইংরেজি সংখ্যা)।'
          : 'New PIN must be 4 to 8 numeric digits.'
      );
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setErrorMsg(
        isBn ? 'উভয় পিন নম্বর মিলছে না! আবার চেক করুন।' : 'PINs do not match! Please re-check.'
      );
      return;
    }

    sounds.playTap();
    setIsBusy(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const res = await completePinResetWithNewPin(activeRequest, cleanPin);
      if (!res.success) {
        setErrorMsg(isBn ? res.messageBn : res.messageEn);
        return;
      }
      sounds.playSuccess();
      onResetComplete(activeRequest.phone, res.messageBn, res.messageEn);
    } catch {
      setErrorMsg(isBn ? 'নতুন পিন সেভ করা যায়নি।' : 'Failed to save new PIN.');
    } finally {
      setIsBusy(false);
    }
  };

  const isDeviceBlocked = Boolean(blockStatus?.isBlocked && blockRemainingMs > 0);
  const attemptsUsed = blockStatus?.attemptsUsed || 0;
  const remainingAttempts = Math.max(0, MAX_OTP_ATTEMPTS - attemptsUsed);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-rose-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 flex flex-col select-none animate-in fade-in duration-200">
      {/* Top App Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 h-14 flex items-center justify-between shadow-xs shrink-0">
        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            onBack();
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold active:scale-95 transition-all cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isBn ? 'ফিরে যান' : 'Back'}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <KeyRound className="w-4 h-4 text-[#E52E2E]" />
          <h1 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {isBn ? 'পিন / পাসওয়ার্ড রিসেট' : 'PIN / Password Reset'}
          </h1>
        </div>

        <div className="w-16" aria-hidden="true" />
      </header>

      {/* Main Content Container */}
      <div className="flex-1 w-full max-w-lg mx-auto px-4 py-5 flex flex-col gap-4">
        {/* Direct SMS OTP Info Banner */}
        <div className="rounded-2xl bg-gradient-to-r from-[#E52E2E] to-rose-600 text-white p-4 shadow-lg shadow-rose-600/20 border border-rose-400/40">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                <Smartphone className="w-6 h-6 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-black tracking-tight leading-snug">
                  {isBn
                    ? 'সরাসরি আপনার ফোনে SMS-এ OTP যাবে'
                    : 'OTP sent directly via SMS'}
                </p>
                <p className="text-[11px] font-semibold text-rose-100 mt-0.5">
                  {isBn
                    ? 'অ্যাডমিনকে কল দিতে হবে না — SMS কোড দিয়ে নিজেই পিন রিসেট করুন'
                    : 'No need to call admin — reset your PIN directly with SMS OTP'}
                </p>
              </div>
            </div>
            <a
              href={`tel:${OTP_HELPLINE_PHONE}`}
              onClick={() => sounds.playTap()}
              className="shrink-0 px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-[11px] font-bold flex items-center gap-1 transition-all"
              title={OTP_HELPLINE_PHONE}
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>{isBn ? 'সহায়তা' : 'Help'}</span>
            </a>
          </div>
        </div>

        {/* Step Progress Strip */}
        {!isDeviceBlocked && (
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'request', bn: '১. OTP পাঠান', en: '1. Send OTP' },
              { id: 'verify_otp', bn: '২. OTP যাচাই', en: '2. Verify OTP' },
              { id: 'set_pin', bn: '৩. নতুন পিন', en: '3. New PIN' }
            ].map((item, idx) => {
              const stepIdx = step === 'request' ? 0 : step === 'verify_otp' ? 1 : 2;
              const isCurrent = idx === stepIdx;
              const isDone = idx < stepIdx;
              return (
                <div
                  key={item.id}
                  className={`px-2 py-2 rounded-xl text-center text-[11px] font-extrabold border transition-all ${
                    isCurrent
                      ? 'bg-rose-50 dark:bg-rose-950/50 border-[#E52E2E] text-[#E52E2E]'
                      : isDone
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
                  }`}
                >
                  {isBn ? item.bn : item.en}
                </div>
              );
            })}
          </div>
        )}

        {/* Attempt Counter & Security Badge */}
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs text-xs">
          <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-bold">
            <ShieldCheck className="w-4 h-4 text-[#E52E2E]" />
            <span>
              {isBn
                ? `চেষ্টা ব্যবহৃত: ${toBengaliNumber(attemptsUsed)} / ${toBengaliNumber(MAX_OTP_ATTEMPTS)} বার`
                : `Attempts used: ${attemptsUsed} / ${MAX_OTP_ATTEMPTS}`}
            </span>
          </div>
          <span
            className={`text-[11px] font-extrabold px-2 py-0.5 rounded-lg ${
              isDeviceBlocked
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                : remainingAttempts <= 1
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {isDeviceBlocked
              ? isBn
                ? '৮ ঘণ্টা ব্লক'
                : 'Blocked 8h'
              : isBn
              ? `বাকি ${toBengaliNumber(remainingAttempts)} বার`
              : `${remainingAttempts} left`}
          </span>
        </div>

        {/* Feedback Banners */}
        {errorMsg && !(step === 'verify_otp' && otpStatus === 'error') && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs font-bold leading-relaxed">
            {errorMsg}
          </div>
        )}
        {infoMsg && !errorMsg && !(step === 'verify_otp' && otpStatus === 'success') && (
          <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-bold leading-relaxed flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* Main Card Body */}
        {isCheckingDevice ? (
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 flex flex-col items-center justify-center gap-2 shadow-sm">
            <div className="w-8 h-8 rounded-full border-3 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
            <span className="text-xs font-bold text-slate-500">
              {isBn ? 'ডিভাইসের নিরাপত্তা যাচাই হচ্ছে...' : 'Checking device security...'}
            </span>
          </div>
        ) : isDeviceBlocked ? (
          /* ================= 8-HOUR BLOCKED STATE ================= */
          <div className="rounded-3xl bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-900 p-6 text-center shadow-lg space-y-4">
            <div className="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-950/70 text-[#E52E2E] mx-auto flex items-center justify-center">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-black text-rose-700 dark:text-rose-400">
                {isBn ? 'ডিভাইসটি ৮ ঘণ্টার জন্য ব্লক করা হয়েছে' : 'Device Blocked for 8 Hours'}
              </h2>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 leading-relaxed">
                {isBn
                  ? '৫ বার OTP চেষ্টা পূর্ণ হওয়ায় নিরাপত্তার স্বার্থে আপনার এই ডিভাইস থেকে পিন রিসেট সাময়িকভাবে বন্ধ রাখা হয়েছে।'
                  : 'For security, PIN reset is disabled on this device for 8 hours after 5 attempts.'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900">
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                {isBn ? 'ব্লক খোলার বাকি সময়' : 'Remaining Block Time'}
              </p>
              <p className="text-xl font-black text-[#E52E2E] tabular-nums">
                {formatRemainingDuration(blockRemainingMs, isBn)}
              </p>
            </div>

            <a
              href={`tel:${OTP_HELPLINE_PHONE}`}
              className="w-full py-3 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-black flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all"
            >
              <PhoneCall className="w-4 h-4" />
              <span>{isBn ? `সাহায্যের জন্য কল করুন: ${OTP_HELPLINE_PHONE}` : `Call Helpline: ${OTP_HELPLINE_PHONE}`}</span>
            </a>
          </div>
        ) : step === 'request' ? (
          /* ================= STEP 1: ENTER PHONE & SEND RANDOM OTP ================= */
          <form
            onSubmit={handleSendOrResendOtp}
            className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4"
          >
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'আপনার নিবন্ধিত মোবাইল নাম্বার দিন' : 'Enter Your Registered Mobile Number'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {isBn
                  ? 'আপনার নিবন্ধিত মোবাইল নাম্বারে সরাসরি SMS-এর মাধ্যমে ৬ সংখ্যার OTP পাঠানো হবে। সেটি বসিয়েই নতুন পিন সেট করতে পারবেন।'
                  : 'A 6-digit OTP will be sent directly via SMS to your registered mobile number to set a new PIN.'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isBn ? 'মোবাইল নাম্বার' : 'Mobile Number'} *
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                  <Smartphone className="w-4 h-4 text-slate-400" />
                </div>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="01XXXXXXXXX"
                  required
                  className="w-full h-12 pl-10 pr-4 text-sm font-bold bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-[#E52E2E]"
                />
              </div>
            </div>

            {cooldownSec > 0 && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-center justify-between text-xs font-bold text-amber-800 dark:text-amber-300">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  <span>{isBn ? 'পুনরায় OTP পাঠানোর কাউন্টডাউন' : 'Resend cooldown'}</span>
                </span>
                <span className="tabular-nums font-black">
                  {isBn ? `${toBengaliNumber(cooldownSec)} সেকেন্ড` : `${cooldownSec}s`}
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy || cooldownSec > 0}
              style={{
                background: 'linear-gradient(135deg, var(--brand-primary-dark), var(--brand-primary))',
                color: 'var(--brand-on-primary, #ffffff)'
              }}
              className="w-full h-12 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
            >
              {isBusy ? (
                <span>{isBn ? 'OTP পাঠানো হচ্ছে...' : 'Sending OTP...'}</span>
              ) : cooldownSec > 0 ? (
                <span>
                  {isBn
                    ? `অপেক্ষা করুন (${toBengaliNumber(cooldownSec)} সে.)`
                    : `Wait (${cooldownSec}s)`}
                </span>
              ) : (
                <span>{isBn ? 'OTP পাঠান' : 'Send OTP'}</span>
              )}
            </button>
          </form>
        ) : step === 'verify_otp' && activeRequest ? (
          /* ================= STEP 2: ENTER ADMIN OTP + 30S COOLDOWN RESEND ================= */
          <form
            onSubmit={handleVerifyOtp}
            className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4"
          >
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {activeRequest.userName}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {activeRequest.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setStep('request');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className="text-[11px] font-bold text-[#E52E2E] hover:underline shrink-0 cursor-pointer"
              >
                {isBn ? 'নাম্বার বদলান' : 'Change Number'}
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isBn ? 'ফোনে প্রাপ্ত ৬ সংখ্যার OTP (অটো-ভেরিফাই)' : '6-Digit SMS OTP (Auto-Verify)'} *
              </label>
              <input
                type="tel"
                name="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="one-time-code"
                disabled={otpStatus === 'success'}
                value={otpInput}
                onChange={(e) => handleOtpValueChange(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) {
                    e.preventDefault();
                    handleOtpValueChange(pasted);
                  }
                }}
                placeholder="• • • • • •"
                required
                className={`w-full h-14 px-4 text-center tracking-[0.45em] text-2xl font-black bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl border-2 focus:outline-none transition-colors ${
                  otpStatus === 'success'
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : otpStatus === 'error'
                    ? 'border-rose-500 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                    : otpStatus === 'verifying'
                    ? 'border-amber-400 focus:border-amber-500'
                    : 'border-slate-200 dark:border-slate-700 focus:border-[#E52E2E]'
                }`}
              />

              {/* Live Auto-Read / Auto-Verify Status Strip */}
              <div className="mt-2 min-h-[20px]">
                {otpStatus === 'verifying' ? (
                  <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1.5">
                    <span className="w-3 h-3 rounded-full border-2 border-amber-500/30 border-t-amber-600 animate-spin" />
                    <span>{isBn ? 'OTP স্বয়ংক্রিয়ভাবে যাচাই করা হচ্ছে...' : 'Auto-verifying OTP...'}</span>
                  </p>
                ) : otpStatus === 'success' ? (
                  <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{isBn ? 'সঠিক OTP! সফলভাবে যাচাই হয়েছে।' : 'Correct OTP! Verified successfully.'}</span>
                  </p>
                ) : otpStatus === 'error' && errorMsg ? (
                  <p className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400 text-center">
                    {errorMsg}
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5 text-center">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isWebOtpListening ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                    <span>
                      {isBn
                        ? isWebOtpCapable && isWebOtpListening
                          ? 'SMS এলেই OTP অটো-টাইপ হয়ে নিজে থেকেই যাচাই হবে...'
                          : 'SMS নোটিফিকেশন থেকে OTP অটো-ফিল হলেই যাচাই হবে'
                        : isWebOtpCapable && isWebOtpListening
                        ? 'Listening for SMS — OTP will auto-fill & verify...'
                        : 'OTP auto-verifies as soon as 6 digits fill in'}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy || otpInput.length < 4 || otpStatus === 'success'}
              style={{
                background:
                  otpStatus === 'success'
                    ? 'linear-gradient(135deg, #059669, #0d9488)'
                    : 'linear-gradient(135deg, var(--brand-primary-dark), var(--brand-primary))',
                color: 'var(--brand-on-primary, #ffffff)'
              }}
              className="w-full h-12 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all disabled:opacity-70 cursor-pointer"
            >
              {otpStatus === 'success' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isBn ? 'সঠিক OTP — যাচাই সফল!' : 'Verified!'}</span>
                </>
              ) : isBusy ? (
                <span>{isBn ? 'যাচাই হচ্ছে...' : 'Verifying...'}</span>
              ) : (
                <span>{isBn ? 'OTP যাচাই করুন' : 'Verify OTP'}</span>
              )}
            </button>

            {/* 30-Second Live Countdown + Resend New Random OTP */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              {cooldownSec > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-300">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 animate-spin" style={{ animationDuration: '4s' }} />
                      <span>
                        {isBn
                          ? 'আবার OTP পাঠানোর ৩০ সেকেন্ড কাউন্টডাউন'
                          : '30s OTP resend countdown'}
                      </span>
                    </span>
                    <span className="font-black text-sm tabular-nums text-[#E52E2E]">
                      {isBn ? `${toBengaliNumber(cooldownSec)} সে.` : `${cooldownSec}s`}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#E52E2E] transition-all duration-1000"
                      style={{
                        width: `${Math.min(100, Math.round((cooldownSec / OTP_COOLDOWN_SEC) * 100))}%`
                      }}
                    />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleSendOrResendOtp()}
                  className="w-full h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 text-[#E52E2E] ${isBusy ? 'animate-spin' : ''}`} />
                  <span>
                    {isBn
                      ? 'আবার নতুন রেনডম OTP পাঠান'
                      : 'Send New Random OTP'}
                  </span>
                </button>
              )}

              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 font-medium">
                {isBn
                  ? 'প্রতিবার পাঠালে সম্পূর্ণ নতুন রেনডম OTP তৈরি হবে। ৫ বার চেষ্টা করলে ৮ ঘণ্টার জন্য ডিভাইস ব্লক হবে।'
                  : 'A brand new random OTP is generated each time. 5 attempts block this device for 8 hours.'}
              </p>
            </div>
          </form>
        ) : (
          /* ================= STEP 3: SET NEW CUSTOM PIN / PASSWORD ================= */
          <form
            onSubmit={handleSaveNewPin}
            className="rounded-3xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <div>
                <h2 className="text-base font-extrabold">
                  {isBn ? 'নিজের মতো নতুন পিন / পাসওয়ার্ড সেট করুন' : 'Set Your New Custom PIN'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'ভবিষ্যতে সবসময় এই নতুন পিন দিয়েই লগইন করতে পারবেন।'
                    : 'This will permanently become your new login PIN.'}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isBn ? 'নতুন পিন / পাসওয়ার্ড (৪-৮ সংখ্যা)' : 'New PIN (4-8 digits)'} *
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                  <Lock className="w-4 h-4 text-slate-400" />
                </div>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  autoComplete="new-password"
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="••••"
                  required
                  className="w-full h-12 pl-10 pr-11 text-center tracking-[0.35em] text-lg font-extrabold bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {isBn ? 'নতুন পিন নিশ্চিত করুন' : 'Confirm New PIN'} *
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                  <Lock className="w-4 h-4 text-slate-400" />
                </div>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  autoComplete="new-password"
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="••••"
                  required
                  className="w-full h-12 pl-10 pr-4 text-center tracking-[0.35em] text-lg font-extrabold bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy || newPin.length < 4 || confirmPin.length < 4}
              className="w-full h-12 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/25 active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer"
            >
              {isBusy
                ? isBn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : isBn
                ? 'নতুন পিন সংরক্ষণ করুন'
                : 'Save New PIN'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
