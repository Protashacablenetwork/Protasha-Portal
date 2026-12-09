import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import {
  UpdateCheckResult,
  applyAppUpdateAndReload,
  markUpdateNotified,
  markVersionFeaturesAcknowledged
} from '../utils/appVersion';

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

  if (!updateResult) return null;

  const isBn = lang === 'bn';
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

  const handleDownload = async () => {
    if (isApplying) return;
    sounds.playTap();
    if (isPreview) {
      onLater();
      return;
    }
    setIsApplying(true);
    markVersionFeaturesAcknowledged(updateResult.releaseInfo);
    markUpdateNotified(updateResult);
    await applyAppUpdateAndReload();
  };

  const handleLater = () => {
    sounds.playTap();
    onLater();
  };

  const handleSkip = () => {
    sounds.playTap();
    if (!isPreview) {
      markVersionFeaturesAcknowledged(updateResult.releaseInfo);
      markUpdateNotified(updateResult);
    }
    onSkip();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'নতুন অ্যাপ আপডেট' : 'New App Update'}
      className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-5 animate-in fade-in duration-200 select-none"
    >
      <div className="relative w-full max-w-[332px] rounded-[28px] bg-white dark:bg-slate-900 px-6 pt-14 pb-6 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.45)] border border-slate-100/80 dark:border-slate-800 text-center overflow-visible animate-in zoom-in-95 duration-200 mt-8">
        {/* Top Overlapping Blush-Pink Circle with Rocket Icon */}
        <div className="absolute -top-11 left-1/2 -translate-x-1/2 w-[88px] h-[88px] rounded-full bg-[#FFE4E8] dark:bg-rose-950 flex items-center justify-center shadow-[0_8px_24px_rgba(240,40,73,0.2)]">
          <svg
            viewBox="0 0 64 64"
            className="w-12 h-12 drop-shadow-xs"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Exhaust Flame */}
            <path
              d="M17 47C13 48 10 51 9 55C13 54 16 51 17 47Z"
              fill="#F59E0B"
            />
            <path
              d="M21 43C15 44 12 48 11 53C16 52 20 49 21 43Z"
              fill="#FB923C"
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
            {/* Base Nozzle */}
            <path d="M21 35L18 39L25 46L29 43L21 35Z" fill="#475569" />
          </svg>
        </div>

        {/* Heading */}
        <h2 className="text-[22px] font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug">
          {isBn ? 'নতুন ভার্সন এসেছে' : 'New Version Coming'}
        </h2>

        {/* Soft Pink Version Pill */}
        <div className="inline-flex items-center justify-center px-5 py-1.5 mt-3 rounded-full bg-[#FFE8EC] dark:bg-rose-950/75 text-[#E53E52] dark:text-rose-300 text-sm font-bold tracking-wide">
          Ver.{updateResult.latestVersion}
        </div>

        {/* Numbered Feature List */}
        <ol className="mt-5 space-y-1.5 text-[13.5px] leading-relaxed font-medium text-slate-600 dark:text-slate-300 text-center">
          {displayFeatures.map((feat, idx) => (
            <li key={idx} className="break-words">
              {idx + 1}. {feat}
            </li>
          ))}
        </ol>

        {/* Full-Width Rounded Red Download CTA Button */}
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

        {/* Bottom Text Actions: Later & Skip */}
        <div className="mt-5 flex items-center justify-around px-2">
          <button
            type="button"
            disabled={isApplying}
            onClick={handleLater}
            className="text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 py-1 px-4 cursor-pointer transition-colors disabled:opacity-50"
          >
            {isBn ? 'পরে' : 'Later'}
          </button>
          <button
            type="button"
            disabled={isApplying}
            onClick={handleSkip}
            className="text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 py-1 px-4 cursor-pointer transition-colors disabled:opacity-50"
          >
            {isBn ? 'বাদ দিন' : 'Skip'}
          </button>
        </div>
      </div>
    </div>
  );
};
