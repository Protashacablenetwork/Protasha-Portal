import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sounds } from '../utils/audio';
import { showToast } from '../utils/uiFeedback';
import { CheckCircle2, Cloud, Database, Cpu, Sparkles, WifiOff, AlertTriangle } from 'lucide-react';
import { isDeviceEffectivelyOffline } from '../utils/offlineSyncQueue';

export interface PullRefreshResult {
  offline?: boolean;
  error?: boolean;
  syncedPendingCount?: number;
}

interface PullToRefreshProps {
  onRefresh: () => Promise<PullRefreshResult | void> | void;
  lang: 'bn' | 'en';
  children: React.ReactNode;
}

function getWindowScrollTop(): number {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    window.scrollY || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0
  );
}

function hasScrollableScrolledAncestor(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    if (node.scrollTop > 1) return true;
    const role = node.getAttribute('role');
    const ariaModal = node.getAttribute('aria-modal');
    if (role === 'dialog' || ariaModal === 'true') return true;
    const style = window.getComputedStyle(node);
    if (style.position === 'fixed') return true;
    node = node.parentElement;
  }
  return false;
}

function hasActiveFullScreenOverlay(boundary: HTMLElement): boolean {
  if (typeof document === 'undefined') return false;
  if (document.body.classList.contains('has-active-portal')) return true;
  const fixedOverlays = document.querySelectorAll('.fixed.inset-0');
  for (let i = 0; i < fixedOverlays.length; i++) {
    const el = fixedOverlays[i] as HTMLElement;
    if (el !== boundary && !boundary.contains(el)) {
      const style = window.getComputedStyle(el);
      if (style.display !== 'none' && style.visibility !== 'hidden') {
        return true;
      }
    }
  }
  return false;
}

export const PullToRefresh: React.FC<PullToRefreshProps> = ({ onRefresh, lang, children }) => {
  const isBn = lang === 'bn';
  const containerRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);

  // Pulling visual tracking state
  const [pullProgress, setPullProgress] = useState<number>(0);
  const [isReady, setIsReady] = useState<boolean>(false);

  // Full app loading system state
  const [isFullAppSyncing, setIsFullAppSyncing] = useState<boolean>(false);
  const [syncStage, setSyncStage] = useState<number>(1);
  const [syncProgress, setSyncProgress] = useState<number>(15);
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [syncOutcome, setSyncOutcome] = useState<'success' | 'offline' | 'error'>('success');
  const [syncedPendingCount, setSyncedPendingCount] = useState<number>(0);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pullDistanceRef = useRef(0);
  const pullingRef = useRef(false);
  const directionLockedRef = useRef<'none' | 'vertical' | 'horizontal'>('none');
  const refreshingRef = useRef(false);
  const isReadyRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const deadZone = 28;
  const threshold = 105;
  const maxPull = 140;

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;

    const resetPullIndicator = () => {
      if (indicatorRef.current) {
        indicatorRef.current.style.opacity = '0';
        indicatorRef.current.style.transform = 'translateY(-12px) scale(0.88)';
      }
      pullDistanceRef.current = 0;
      pullingRef.current = false;
      directionLockedRef.current = 'none';
      isReadyRef.current = false;
      setPullProgress(0);
      setIsReady(false);
    };

    const triggerFullAppSync = async () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      resetPullIndicator();
      sounds.playTap();

      setIsFullAppSyncing(true);
      setIsComplete(false);
      setSyncOutcome('success');
      setSyncedPendingCount(0);
      setSyncStage(1);
      setSyncProgress(25);

      const t1 = setTimeout(() => {
        setSyncStage(2);
        setSyncProgress(65);
      }, 400);

      const t2 = setTimeout(() => {
        setSyncStage(3);
        setSyncProgress(92);
      }, 950);

      let outcome: 'success' | 'offline' | 'error' = 'success';
      let flushedCount = 0;

      try {
        if (isDeviceEffectivelyOffline()) {
          outcome = 'offline';
          await new Promise((resolve) => setTimeout(resolve, 650));
        } else {
          const [res] = await Promise.all([
            Promise.resolve(onRefreshRef.current()),
            new Promise((resolve) => setTimeout(resolve, 1000))
          ]);
          if (res && typeof res === 'object') {
            if (res.offline || isDeviceEffectivelyOffline()) {
              outcome = 'offline';
            } else if (res.error) {
              outcome = 'error';
            } else if (typeof res.syncedPendingCount === 'number' && res.syncedPendingCount > 0) {
              flushedCount = res.syncedPendingCount;
            }
          } else if (isDeviceEffectivelyOffline()) {
            outcome = 'offline';
          }
        }
      } catch (err) {
        console.warn('Sync refresh error:', err);
        outcome = isDeviceEffectivelyOffline() ? 'offline' : 'error';
      } finally {
        clearTimeout(t1);
        clearTimeout(t2);
        setSyncProgress(100);
        setSyncOutcome(outcome);
        setSyncedPendingCount(flushedCount);
        setIsComplete(true);

        if (outcome === 'offline') {
          sounds.playTap();
          showToast(
            isBn
              ? 'নেটওয়ার্ক চেক করুন — আপনি এখন অফলাইনে আছেন। নতুন এন্ট্রি ডিভাইসে নিরাপদ থাকবে ও নেটওয়ার্ক চালু হলেই সেভ হবে।'
              : 'Please check your network — you are currently offline. New entries are saved locally and will sync when online.',
            'warning'
          );
        } else if (outcome === 'error') {
          sounds.playTap();
          showToast(
            isBn
              ? 'নেটওয়ার্ক চেক করুন — সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। আপনার ডেটা ডিভাইসে নিরাপদ আছে।'
              : 'Please check your network — could not reach the server. Your data is safe locally.',
            'warning'
          );
        } else {
          sounds.playSuccess();
          showToast(
            flushedCount > 0
              ? isBn
                ? `নেটওয়ার্ক সংযুক্ত! অফলাইনের ${flushedCount} টি ডেটা ও সকল তথ্য সফলভাবে সিঙ্ক হয়েছে।`
                : `Connected! ${flushedCount} offline entries and all data synced successfully.`
              : isBn
                ? 'নেটওয়ার্ক সংযুক্ত! সিস্টেম সফলভাবে রিফ্রেশ হয়েছে ও সর্বাধুনিক তথ্য প্রদর্শিত হচ্ছে।'
                : 'Connected! System refreshed successfully with latest data.',
            'success'
          );
        }

        setTimeout(() => {
          setIsFullAppSyncing(false);
          setIsComplete(false);
          setSyncProgress(15);
          refreshingRef.current = false;
        }, outcome === 'success' ? 750 : 1200);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current || e.touches.length !== 1) return;
      if (getWindowScrollTop() > 1) return;
      if (hasActiveFullScreenOverlay(containerEl)) return;
      if (hasScrollableScrolledAncestor(e.target, containerEl)) return;

      startXRef.current = e.touches[0].clientX;
      startYRef.current = e.touches[0].clientY;
      pullDistanceRef.current = 0;
      directionLockedRef.current = 'none';
      pullingRef.current = true;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!pullingRef.current || refreshingRef.current) return;
      if (e.touches.length !== 1 || getWindowScrollTop() > 1) {
        resetPullIndicator();
        return;
      }

      const dx = e.touches[0].clientX - startXRef.current;
      const dy = e.touches[0].clientY - startYRef.current;

      if (directionLockedRef.current === 'none') {
        if (Math.abs(dx) > 10 && Math.abs(dx) >= Math.abs(dy)) {
          directionLockedRef.current = 'horizontal';
          resetPullIndicator();
          return;
        }
        if (dy < -8) {
          // User is scrolling downward through page content
          resetPullIndicator();
          return;
        }
        if (dy > deadZone && dy > Math.abs(dx) * 1.5) {
          directionLockedRef.current = 'vertical';
        } else {
          return;
        }
      }

      if (directionLockedRef.current !== 'vertical') return;

      if (dy <= deadZone) {
        if (pullDistanceRef.current > 0) {
          if (indicatorRef.current) {
            indicatorRef.current.style.opacity = '0';
            indicatorRef.current.style.transform = 'translateY(-12px) scale(0.88)';
          }
          pullDistanceRef.current = 0;
          setPullProgress(0);
          if (isReadyRef.current) {
            isReadyRef.current = false;
            setIsReady(false);
          }
        }
        return;
      }

      const pull = Math.min((dy - deadZone) * 0.42, maxPull);
      pullDistanceRef.current = pull;
      const progress = Math.min(1, pull / threshold);
      setPullProgress(progress);

      if (indicatorRef.current) {
        const offsetY = Math.min(20, (pull / threshold) * 18 - 8);
        const scale = 0.9 + progress * 0.1;
        indicatorRef.current.style.transform = `translateY(${offsetY}px) scale(${scale})`;
        indicatorRef.current.style.opacity = `${Math.min(1, pull / 28)}`;
      }

      if (pull >= threshold) {
        if (!isReadyRef.current) {
          isReadyRef.current = true;
          setIsReady(true);
          sounds.playTap();
        }
      } else {
        if (isReadyRef.current) {
          isReadyRef.current = false;
          setIsReady(false);
        }
      }
    };

    const handleTouchEnd = () => {
      if (!pullingRef.current || refreshingRef.current) return;
      const shouldRefresh =
        directionLockedRef.current === 'vertical' &&
        pullDistanceRef.current >= threshold &&
        getWindowScrollTop() <= 1 &&
        !hasActiveFullScreenOverlay(containerEl);

      if (shouldRefresh) {
        void triggerFullAppSync();
      } else {
        resetPullIndicator();
      }
    };

    containerEl.addEventListener('touchstart', handleTouchStart, { passive: true });
    containerEl.addEventListener('touchmove', handleTouchMove, { passive: true });
    containerEl.addEventListener('touchend', handleTouchEnd, { passive: true });
    containerEl.addEventListener('touchcancel', resetPullIndicator, { passive: true });

    return () => {
      containerEl.removeEventListener('touchstart', handleTouchStart);
      containerEl.removeEventListener('touchmove', handleTouchMove);
      containerEl.removeEventListener('touchend', handleTouchEnd);
      containerEl.removeEventListener('touchcancel', resetPullIndicator);
    };
  }, [isBn]);

  // Circumference for 14px radius circle = 87.96
  const strokeDashoffset = 88 - pullProgress * 88;

  return (
    <div ref={containerRef} className="relative w-full">
      {/* 1. SOFTWARE SYSTEM PULL INDICATOR (POSITIONED CLEANLY BELOW HEADER BAR OVER SCENIC IMAGE) */}
      <div
        ref={indicatorRef}
        style={{ transform: 'translateY(-12px) scale(0.88)' }}
        className="absolute top-[86px] left-0 right-0 flex justify-center transition-all duration-100 ease-out z-[70] pointer-events-none opacity-0"
      >
        <div
          className={`flex items-center gap-3.5 px-4 py-2 rounded-full backdrop-blur-xl border transition-all duration-200 pointer-events-auto shadow-2xl select-none ${
            isReady
              ? 'bg-slate-900/90 dark:bg-black/95 border-emerald-400/50 shadow-emerald-500/20 scale-105 ring-2 ring-emerald-500/30'
              : 'bg-slate-900/80 dark:bg-black/90 border-white/20 shadow-black/40 scale-100'
          }`}
        >
          {/* Circular SVG Gauge tracking real pull percentage */}
          <div className="relative w-9 h-9 grid place-items-center shrink-0">
            <svg className="w-9 h-9 -rotate-90 transform" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r="14"
                stroke="currentColor"
                strokeWidth="2.5"
                className="text-white/15"
                fill="none"
              />
              <circle
                cx="18"
                cy="18"
                r="14"
                stroke="url(#pullSystemGrad)"
                strokeWidth="3.2"
                strokeDasharray="88"
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="none"
                className="transition-all duration-75"
              />
              <defs>
                <linearGradient id="pullSystemGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor={isReady ? '#10b981' : '#818cf8'} />
                </linearGradient>
              </defs>
            </svg>

            {/* Inner Rotating Icon */}
            <span
              style={{ transform: `rotate(${pullProgress * 360}deg)` }}
              className="absolute inset-0 flex items-center justify-center text-xs text-white transition-transform"
            >
              <Cpu className={`w-4 h-4 ${isReady ? 'text-emerald-400' : 'text-sky-400'}`} />
            </span>
          </div>

          {/* Software Telemetry Status Text */}
          <div className="flex flex-col text-left leading-tight pr-1">
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${isReady ? 'bg-emerald-400 animate-ping' : 'bg-sky-400'}`} />
              <span className="text-[11px] font-black tracking-tight text-white uppercase">
                {isBn ? 'রিফ্রেশ' : 'Refresh'}
              </span>
              <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-md bg-white/10 text-sky-300">
                {Math.round(pullProgress * 100)}%
              </span>
            </div>
            <span className={`text-[10px] font-medium mt-0.5 ${isReady ? 'text-emerald-300 font-bold' : 'text-slate-300'}`}>
              {isReady
                ? isBn
                  ? 'ছেড়ে দিন • এখনই রিলোড হবে'
                  : 'Release to reload system'
                : isBn
                  ? 'নিচে টেনে ছেড়ে দিন'
                  : 'Pull down to refresh'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. FULL APP SOFTWARE SYSTEM LOADING OVERLAY (ELEGANT FULL SCREEN PORTAL) */}
      {isFullAppSyncing &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200 select-none">
            {/* Ambient Backlight Glow */}
            <div
              className={`absolute w-72 h-72 rounded-full blur-3xl pointer-events-none ${
                isComplete && syncOutcome !== 'success'
                  ? 'bg-gradient-to-tr from-amber-500/25 via-orange-500/20 to-rose-500/20'
                  : 'bg-gradient-to-tr from-sky-500/20 via-emerald-500/20 to-indigo-500/20'
              }`}
            />

            {/* Central High-Tech Software System Sync Card */}
            <div
              className={`relative w-full max-w-[340px] rounded-3xl bg-slate-900/95 dark:bg-black/95 border p-6 shadow-2xl shadow-black/80 flex flex-col items-center text-center overflow-hidden ${
                isComplete && syncOutcome !== 'success' ? 'border-amber-400/35' : 'border-white/15'
              }`}
            >
              {/* Top ambient highlight line */}
              <div
                className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent to-transparent ${
                  isComplete && syncOutcome !== 'success'
                    ? 'via-amber-400'
                    : isComplete
                      ? 'via-emerald-400'
                      : 'via-sky-400'
                }`}
              />

              {/* Multi-ring Orbital Spinner */}
              <div className="relative w-20 h-20 mb-4 grid place-items-center">
                {isComplete ? (
                  syncOutcome === 'offline' ? (
                    <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-400/45 text-amber-300 flex items-center justify-center animate-in zoom-in-75 duration-200">
                      <WifiOff className="w-9 h-9" />
                    </div>
                  ) : syncOutcome === 'error' ? (
                    <div className="w-16 h-16 rounded-2xl bg-orange-500/20 border border-orange-400/45 text-orange-300 flex items-center justify-center animate-in zoom-in-75 duration-200">
                      <AlertTriangle className="w-9 h-9" />
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center animate-in zoom-in-75 duration-200">
                      <CheckCircle2 className="w-9 h-9" />
                    </div>
                  )
                ) : (
                  <>
                    {/* Outer clockwise ring */}
                    <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-sky-400 border-r-indigo-400 animate-spin" />
                    {/* Inner counter-clockwise ring */}
                    <div
                      style={{ animationDirection: 'reverse', animationDuration: '1.2s' }}
                      className="absolute inset-2 rounded-full border-2 border-transparent border-b-emerald-400 border-l-teal-400 animate-spin"
                    />
                    {/* Center Core Badge */}
                    <div className="w-10 h-10 rounded-xl bg-slate-800/90 border border-white/20 text-sky-400 flex items-center justify-center shadow-inner">
                      <Database className="w-5 h-5 animate-pulse" />
                    </div>
                  </>
                )}
              </div>

              {/* Brand Header */}
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-white/90 text-[10px] font-bold tracking-wider uppercase mb-1.5 border border-white/10">
                <Sparkles className={`w-3 h-3 ${isComplete && syncOutcome !== 'success' ? 'text-amber-300' : 'text-sky-400'}`} />
                <span>{isBn ? 'প্রত্যাশা ডিজিটাল সিস্টেম' : 'Protyasha Digital System'}</span>
              </div>

              <h3 className={`text-base font-extrabold tracking-tight ${isComplete && syncOutcome !== 'success' ? 'text-amber-200' : 'text-white'}`}>
                {isComplete
                  ? syncOutcome === 'offline'
                    ? isBn
                      ? 'নেটওয়ার্ক চেক করুন!'
                      : 'Check Your Network!'
                    : syncOutcome === 'error'
                      ? isBn
                        ? 'সংযোগ পাওয়া যায়নি!'
                        : 'Connection Unavailable!'
                      : isBn
                        ? 'সফলভাবে সিঙ্ক হয়েছে!'
                        : 'Synced Successfully!'
                  : isBn
                    ? 'লাইভ ডাটা সিংক হচ্ছে...'
                    : 'Syncing Live Data...'}
              </h3>

              {/* Dynamic Software Step Status */}
              <p className="text-xs text-slate-300 mt-1 min-h-[18px] transition-all duration-200">
                {isComplete
                  ? syncOutcome === 'offline'
                    ? isBn
                      ? 'আপনি অফলাইনে আছেন। নতুন এন্ট্রি ডিভাইসে নিরাপদ থাকবে ও নেটওয়ার্ক ফিরলে সেভ হবে।'
                      : 'You are offline. Entries stay saved locally and sync automatically when online.'
                    : syncOutcome === 'error'
                      ? isBn
                        ? 'সার্ভারে পৌঁছানো যায়নি। আপনার ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
                        : 'Could not reach the server. Please verify your internet connection.'
                      : syncedPendingCount > 0
                        ? isBn
                          ? `অফলাইনের ${syncedPendingCount} টি ডেটা ও সব খাতা আপ-টু-ডেট`
                          : `${syncedPendingCount} offline entries and all ledgers updated`
                        : isBn
                          ? 'নেটওয়ার্ক সংযুক্ত আছে • সব খাতা ও ব্যালেন্স আপ-টু-ডেট'
                          : 'Connected • All ledgers and balances updated'
                  : syncStage === 1
                    ? isBn
                      ? 'সার্ভার ও ক্লাউড ডাটাবেসের সাথে সংযুক্ত হচ্ছে...'
                      : 'Connecting to server & cloud database...'
                    : syncStage === 2
                      ? isBn
                        ? 'লেনদেন, ব্যালেন্স ও স্টাফ হিসাবের তথ্য রিফ্রেশ হচ্ছে...'
                        : 'Refreshing transactions, balances & staff ledger...'
                      : isBn
                        ? 'সিস্টেম ক্যাশ সিংক ও নতুন ডেটা লোড সম্পন্ন হচ্ছে...'
                        : 'Finalizing system cache & live records...'}
              </p>

              {/* Animated Progress Bar */}
              <div className="w-full mt-4 bg-white/10 rounded-full h-2 overflow-hidden p-0.5 border border-white/10">
                <div
                  style={{ width: `${syncProgress}%` }}
                  className={`h-full rounded-full transition-all duration-300 ease-out ${
                    isComplete && syncOutcome !== 'success'
                      ? 'bg-gradient-to-r from-amber-400 via-orange-400 to-rose-400 shadow-[0_0_12px_rgba(251,191,36,0.5)]'
                      : 'bg-gradient-to-r from-sky-400 via-teal-400 to-emerald-400 shadow-[0_0_12px_rgba(56,189,248,0.6)]'
                  }`}
                />
              </div>

              {/* Telemetry Tags */}
              <div className="w-full mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400">
                <div className="flex items-center gap-1">
                  <Cloud className={`w-3 h-3 ${isComplete && syncOutcome !== 'success' ? 'text-amber-300' : 'text-sky-400'}`} />
                  <span>{isBn ? 'ফায়ারবেস ক্লাউড' : 'Firebase Cloud'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isComplete && syncOutcome !== 'success'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400 animate-pulse'
                    }`}
                  />
                  <span
                    className={`font-semibold ${
                      isComplete && syncOutcome !== 'success' ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                  >
                    {isComplete && syncOutcome !== 'success'
                      ? isBn
                        ? 'অফলাইন মোড'
                        : 'Offline'
                      : isBn
                        ? 'লাইভ সিংক'
                        : 'Live Sync'}
                  </span>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 3. CONTENT WRAPPER */}
      <div className="w-full">{children}</div>
    </div>
  );
};
