import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import {
  UpdateCheckResult,
  applyAppUpdateAndReload,
  markUpdateNotified,
  skipUpdateVersion,
  snoozeUpdateVersion
} from '../utils/appVersion';
import { downloadApkFile, formatApkSize } from '../utils/apkStorage';
import { showToast } from '../utils/uiFeedback';

interface InAppUpdatePopupProps {
  updateResult: UpdateCheckResult | null;
  lang: Language;
  isPreview?: boolean;
  onLater: () => void;
  onSkip: () => void;
}

export const InAppUpdatePopup: React.FC<InAppUpdatePopupProps> = ({
  updateResult,
  lang,
  isPreview = false,
  onLater,
  onSkip
}) => {
  const [isApplying, setIsApplying] = useState(false);
  const [isDownloadingApk, setIsDownloadingApk] = useState(false);

  const handleLater = () => {
    if (isApplying || isDownloadingApk) return;
    sounds.playTap();
    if (!isPreview && updateResult && updateResult.status === 'update_available') {
      snoozeUpdateVersion(updateResult);
      showToast(
        lang === 'bn'
          ? 'আপডেট রিমাইন্ডার পরে দেখানো হবে'
          : 'Update reminder saved for later',
        'info'
      );
    }
    onLater();
  };

  const handleSkip = () => {
    if (isApplying || isDownloadingApk) return;
    sounds.playTap();
    if (!isPreview && updateResult && updateResult.status === 'update_available') {
      skipUpdateVersion(updateResult);
      showToast(
        lang === 'bn'
          ? `v${updateResult.latestVersion} আপডেট নোটিশ বাদ দেওয়া হয়েছে`
          : `Skipped update notice for v${updateResult.latestVersion}`,
        'info'
      );
    }
    onSkip();
  };

  useEffect(() => {
    if (!updateResult) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplying && !isDownloadingApk) {
        handleLater();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!updateResult) return null;

  const isBn = lang === 'bn';
  const isUpToDate = !isPreview && updateResult.status === 'up_to_date';
  const hasApk = Boolean(
    updateResult.releaseInfo.apkUrl || updateResult.releaseInfo.apkFileName
  );

  const rawFeatures = isBn
    ? updateResult.releaseInfo.featuresBn
    : updateResult.releaseInfo.featuresEn;

  const fallbackFeatures = isBn
    ? [
        'আরও দ্রুত ও মসৃণ ডাউনলোড ও লোডিং',
        'উন্নত স্থায়িত্ব ও স্মার্ট পারফরম্যান্স',
        'সেরা অভিজ্ঞতার জন্য বাগ ফিক্স'
      ]
    : [
        'Faster & smoother downloads',
        'Better stability & performance',
        'Bug fixes for best experience'
      ];

  const displayFeatures = (rawFeatures && rawFeatures.length > 0 ? rawFeatures : fallbackFeatures).slice(0, 4);

  const handleDownloadApk = async () => {
    if (isDownloadingApk) return;
    sounds.playTap();
    if (isPreview) {
      showToast(isBn ? 'প্রিভিউ মোড: APK ডাউনলোড ট্রিগার হবে' : 'Preview Mode: APK download simulated', 'info');
      onLater();
      return;
    }
    setIsDownloadingApk(true);
    skipUpdateVersion(updateResult);
    markUpdateNotified(updateResult);

    try {
      const ok = await downloadApkFile({
        url: updateResult.releaseInfo.apkUrl,
        fileName: updateResult.releaseInfo.apkFileName || `Protyasha_v${updateResult.latestVersion}.apk`
      });
      if (ok) {
        showToast(
          isBn ? 'APK ফাইল ডাউনলোড শুরু হয়েছে' : 'APK download started',
          'success'
        );
      } else {
        showToast(
          isBn ? 'APK ডাউনলোড লিংক পাওয়া যায়নি' : 'APK download link unavailable',
          'error'
        );
      }
    } catch {
      showToast(
        isBn ? 'APK ফাইল ডাউনলোডে সমস্যা হয়েছে' : 'Failed to download APK file',
        'error'
      );
    } finally {
      setIsDownloadingApk(false);
      onLater();
    }
  };

  const handleDownload = async () => {
    if (isApplying) return;
    sounds.playTap();
    if (isPreview) {
      onLater();
      return;
    }
    setIsApplying(true);
    skipUpdateVersion(updateResult);
    markUpdateNotified(updateResult);

    try {
      // If an APK is provided and user clicked the main download, trigger APK download too
      if (hasApk) {
        void downloadApkFile({
          url: updateResult.releaseInfo.apkUrl,
          fileName: updateResult.releaseInfo.apkFileName || `Protyasha_v${updateResult.latestVersion}.apk`
        });
      }

      await applyAppUpdateAndReload();
    } catch {
      setIsApplying(false);
      showToast(
        isBn ? 'আপডেট করতে সমস্যা হয়েছে, আবার চেষ্টা করুন' : 'Update failed, please try again',
        'error'
      );
    }
  };

  if (isUpToDate) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isBn ? 'অ্যাপ আপডেট অবস্থা' : 'App Update Status'}
        onClick={(e) => {
          if (e.target === e.currentTarget) handleLater();
        }}
        className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-5 animate-in fade-in duration-200 select-none"
      >
        <div className="relative w-full max-w-[340px] rounded-[28px] bg-white dark:bg-slate-900 px-6 pt-14 pb-6 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.45)] border border-emerald-100 dark:border-emerald-900/60 text-center overflow-visible animate-in zoom-in-95 duration-200 mt-8">
          <div className="absolute -top-11 left-1/2 -translate-x-1/2 w-[88px] h-[88px] rounded-full bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center shadow-[0_8px_24px_rgba(16,185,129,0.28)] border-4 border-white dark:border-slate-900">
            <CheckCircle2 className="w-11 h-11 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h2 className="text-[20px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug">
            {isBn ? 'সর্বশেষ ভার্সনে আপডেট করা আছে!' : "You're Up to Date!"}
          </h2>
          <div className="inline-flex items-center justify-center px-4 py-1.5 mt-3 rounded-full bg-emerald-50 dark:bg-emerald-950/75 text-emerald-700 dark:text-emerald-300 text-sm font-bold tracking-wide border border-emerald-200/80 dark:border-emerald-800/60">
            Ver.{updateResult.currentVersion}
          </div>
          <p className="mt-3 text-[13px] leading-relaxed font-medium text-slate-600 dark:text-slate-300">
            {isBn
              ? 'আপনার অ্যাপটি ইতোমধ্যেই সর্বশেষ সংস্করণে রয়েছে এবং সকল নতুন ফিচার সক্রিয় আছে।'
              : 'Your app is already running the latest version with all new features active.'}
          </p>
          <button
            type="button"
            onClick={handleLater}
            className="mt-6 w-full h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-sm shadow-md shadow-emerald-600/30 transition-all cursor-pointer"
          >
            {isBn ? 'ঠিক আছে' : 'Awesome, Got it'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'নতুন অ্যাপ আপডেট' : 'New App Update'}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleLater();
      }}
      className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-5 animate-in fade-in duration-200 select-none"
    >
      <div className="relative w-full max-w-[340px] rounded-[28px] bg-white dark:bg-slate-900 px-6 pt-14 pb-6 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.45)] border border-slate-100/80 dark:border-slate-800 text-center overflow-visible animate-in zoom-in-95 duration-200 mt-8">
        {/* Top Overlapping Blush-Pink Circle with Animated Rocket Icon */}
        <div className="absolute -top-11 left-1/2 -translate-x-1/2 w-[88px] h-[88px] rounded-full bg-[#FFE4E8] dark:bg-rose-950 flex items-center justify-center shadow-[0_8px_24px_rgba(240,40,73,0.25)] overflow-hidden">
          {/* Soft Pulsing Thruster Glow Halo */}
          <div
            aria-hidden="true"
            className="pcn-rocket-badge-ring absolute inset-1.5 rounded-full bg-gradient-to-tr from-amber-400/20 via-rose-400/15 to-transparent pointer-events-none"
          />

          <svg
            viewBox="0 0 64 64"
            className={`pcn-rocket-svg w-13 h-13 drop-shadow-xs ${isApplying ? 'launching' : ''}`}
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Twinkling Stars around the Rocket */}
            <path
              className="pcn-rocket-spark-1"
              d="M17 12L18 15L21 16L18 17L17 20L16 17L13 16L16 15L17 12Z"
              fill="#F43F5E"
            />
            <path
              className="pcn-rocket-spark-2"
              d="M50 40L50.8 42.2L53 43L50.8 43.8L50 46L49.2 43.8L47 43L49.2 42.2L50 40Z"
              fill="#F59E0B"
            />
            <circle className="pcn-rocket-spark-3" cx="29" cy="11" r="1.5" fill="#FB7185" />

            {/* Exhaust Smoke / Spark Puffs */}
            <circle className="pcn-rocket-puff-1" cx="12" cy="52" r="2.2" fill="#FDBA74" />
            <circle className="pcn-rocket-puff-2" cx="15" cy="49" r="1.7" fill="#FDE68A" />

            {/* Animated Exhaust Flame (Outer & Inner Core) */}
            <path
              className="pcn-rocket-flame-outer"
              d="M21 43C14 44.5 9.5 49 8 56C14.5 54.5 19.5 50.5 21 43Z"
              fill="#F59E0B"
            />
            <path
              className="pcn-rocket-flame-inner"
              d="M21 43C16.5 44.2 13.5 47 12.5 51.5C17 50.5 19.8 47.8 21 43Z"
              fill="#FEF08A"
            />

            {/* Left & Bottom Fins */}
            <path
              d="M24 26L14 27L19 36L26 33L24 26Z"
              fill="#EF233C"
            />
            <path
              d="M38 40L37 50L28 45L31 38L38 40Z"
              fill="#EF233C"
            />
            {/* Rocket Body */}
            <path
              d="M52 12C43 12 33 17 26 24L21 35L29 43L40 38C47 31 52 21 52 12Z"
              fill="#F8FAFC"
              stroke="#E2E8F0"
              strokeWidth="1.5"
            />
            {/* Red Nose Cone */}
            <path
              d="M52 12C47.5 12 43 13.5 39 16L48 25C50.5 21 52 16.5 52 12Z"
              fill="#EF233C"
            />
            {/* Porthole Window */}
            <circle cx="37" cy="27" r="4.5" fill="#93C5FD" stroke="#64748B" strokeWidth="1.5" />
            <circle cx="35.6" cy="25.6" r="1.2" fill="#FFFFFF" opacity="0.85" />
            {/* Base Nozzle */}
            <path d="M21 35L18 39L25 46L29 43L21 35Z" fill="#475569" />
          </svg>
        </div>

        {/* Heading */}
        <h2 className="text-[22px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug">
          {isBn ? 'নতুন ভার্সন এসেছে' : 'New Version Coming'}
        </h2>

        {/* Soft Pink Version Pill & APK Tag */}
        <div className="flex items-center justify-center gap-2 flex-wrap mt-3">
          <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-[#FFE8EC] dark:bg-rose-950/75 text-[#E53E52] dark:text-rose-300 text-sm font-bold tracking-wide">
            Ver.{updateResult.latestVersion}
          </div>
          {hasApk && (
            <div className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/75 text-emerald-700 dark:text-emerald-300 text-xs font-bold tracking-wide">
              <span>APK</span>
              {updateResult.releaseInfo.apkSizeBytes ? (
                <span className="font-mono text-[11px]">
                  ({formatApkSize(updateResult.releaseInfo.apkSizeBytes)})
                </span>
              ) : null}
            </div>
          )}
        </div>

        {/* Numbered Feature List */}
        <ol className="mt-4 space-y-1.5 text-[13px] leading-relaxed font-medium text-slate-600 dark:text-slate-300 text-center">
          {displayFeatures.map((feat, idx) => (
            <li key={idx} className="break-words">
              {idx + 1}. {feat}
            </li>
          ))}
        </ol>

        {/* Action Buttons: If APK is available, provide direct APK download button + in-app update */}
        {hasApk ? (
          <div className="mt-5 space-y-2">
            <button
              type="button"
              disabled={isDownloadingApk || isApplying}
              onClick={handleDownloadApk}
              className="w-full h-12 rounded-full bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-sm shadow-[0_8px_20px_-4px_rgba(5,150,105,0.4)] transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-75"
            >
              {isDownloadingApk ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{isBn ? 'APK ডাউনলোড হচ্ছে...' : 'Downloading APK...'}</span>
                </>
              ) : (
                <>
                  <Download className="w-5 h-5" />
                  <span>{isBn ? 'সরাসরি APK ডাউনলোড করুন' : 'Direct APK Download'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isApplying || isDownloadingApk}
              onClick={handleDownload}
              className="w-full h-10 rounded-full bg-[#F02849] hover:bg-[#d91e3e] active:scale-[0.98] text-white font-bold text-xs shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-75"
            >
              {isApplying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isBn ? 'আপডেট হচ্ছে...' : 'Updating...'}</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isBn ? 'ইন-অ্যাপ ওয়েব আপডেট' : 'Instant Web Update'}</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isApplying}
            onClick={handleDownload}
            className="mt-6 w-full h-12 rounded-full bg-[#F02849] hover:bg-[#d91e3e] active:scale-[0.98] text-white font-bold text-base shadow-[0_8px_20px_-4px_rgba(240,40,73,0.45)] transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-75"
          >
            {isApplying ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>{isBn ? 'আপডেট হচ্ছে...' : 'Updating...'}</span>
              </>
            ) : (
              <span>{isBn ? 'ডাউনলোড' : 'Download'}</span>
            )}
          </button>
        )}

        {/* Bottom Text Actions: Later & Skip */}
        <div className="mt-4 flex items-center justify-around px-2">
          <button
            type="button"
            disabled={isApplying || isDownloadingApk}
            onClick={handleLater}
            className="text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 py-2 px-5 rounded-xl cursor-pointer transition-colors disabled:opacity-50"
          >
            {isBn ? 'পরে' : 'Later'}
          </button>
          <button
            type="button"
            disabled={isApplying || isDownloadingApk}
            onClick={handleSkip}
            className="text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 py-2 px-5 rounded-xl cursor-pointer transition-colors disabled:opacity-50"
          >
            {isBn ? 'বাদ দিন' : 'Skip'}
          </button>
        </div>
      </div>
    </div>
  );
};
