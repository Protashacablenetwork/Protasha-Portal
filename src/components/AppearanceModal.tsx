import React from 'react';
import { ArrowLeft, Check, Moon, Palette } from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import {
  ACCENT_PRESETS,
  ThemeStyleMode,
  useAppearanceSettings,
} from '../utils/appTheme';

interface AppearanceModalProps {
  isOpen: boolean;
  lang?: Language;
  onClose: () => void;
}

const THEME_STYLES: Array<{
  id: ThemeStyleMode;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
  chipEn: string;
  chipBn: string;
}> = [
  {
    id: 'system',
    titleEn: 'System',
    titleBn: 'সিস্টেম',
    subtitleEn: 'Follow device',
    subtitleBn: 'ডিভাইস অনুযায়ী',
    chipEn: 'Auto',
    chipBn: 'অটো',
  },
  {
    id: 'light',
    titleEn: 'Light',
    titleBn: 'লাইট',
    subtitleEn: 'Crisp daylight',
    subtitleBn: 'উজ্জ্বল দিন',
    chipEn: 'Daylight',
    chipBn: 'ডে-লাইট',
  },
  {
    id: 'dark',
    titleEn: 'Dark',
    titleBn: 'ডার্ক',
    subtitleEn: 'Midnight navy',
    subtitleBn: 'মিডনাইট নেভি',
    chipEn: 'Midnight',
    chipBn: 'মিডনাইট',
  },
  {
    id: 'real_black',
    titleEn: 'Real Black',
    titleBn: 'রিয়েল ব্ল্যাক',
    subtitleEn: 'Pure #000000',
    subtitleBn: 'পিওর #000000',
    chipEn: 'Pure Black',
    chipBn: 'পিওর ব্ল্যাক',
  },
];

export const AppearanceModal: React.FC<AppearanceModalProps> = ({
  isOpen,
  lang = 'bn',
  onClose,
}) => {
  const { settings, preset, updateSettings } = useAppearanceSettings();
  const isBn = lang === 'bn';

  if (!isOpen) return null;

  const activeStyleMeta =
    THEME_STYLES.find((item) => item.id === settings.style) || THEME_STYLES[1];

  const renderPreviewFrame = (styleId: ThemeStyleMode) => {
    if (styleId === 'system') {
      return (
        <div className="w-full h-24 rounded-xl overflow-hidden grid grid-cols-2 border border-slate-200/80 dark:border-slate-700/70">
          {/* Left Light Half */}
          <div className="bg-[#F8FAFC] p-2 flex flex-col justify-between">
            <div className="h-2.5 w-full rounded-md bg-white border border-slate-200/70" />
            <div className="h-8 rounded-lg bg-[#E9EEF5] flex items-center justify-center">
              <span
                className="w-4 h-4 rounded-full shadow-xs"
                style={{ backgroundColor: preset.primary }}
              />
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-4/5 rounded-full bg-slate-200" />
              <div
                className="h-1.5 w-3/4 rounded-full"
                style={{ backgroundColor: preset.primary }}
              />
            </div>
          </div>
          {/* Right Dark Half */}
          <div className="bg-[#0B1220] p-2 flex flex-col justify-between">
            <div className="h-2.5 w-full rounded-md bg-[#162033]" />
            <div className="h-8 rounded-lg bg-[#1A253B] flex items-center justify-center">
              <span
                className="w-4 h-4 rounded-full shadow-xs"
                style={{ backgroundColor: preset.primary }}
              />
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-4/5 rounded-full bg-slate-700" />
              <div
                className="h-1.5 w-3/4 rounded-full"
                style={{ backgroundColor: preset.primary }}
              />
            </div>
          </div>
        </div>
      );
    }

    const isLightCard = styleId === 'light';
    const isRealBlackCard = styleId === 'real_black';

    const outerBg = isLightCard
      ? '#F8FAFC'
      : isRealBlackCard
        ? '#000000'
        : '#0B1220';
    const topBarBg = isLightCard
      ? '#FFFFFF'
      : isRealBlackCard
        ? '#0A0A0D'
        : '#152036';
    const boxBg = isLightCard
      ? '#E9EEF5'
      : isRealBlackCard
        ? '#121318'
        : '#1B2840';
    const lineBg = isLightCard
      ? '#CBD5E1'
      : isRealBlackCard
        ? '#24252D'
        : '#2D3C58';

    return (
      <div
        className="w-full h-24 rounded-xl p-2 flex flex-col justify-between border border-slate-200/80 dark:border-slate-700/70"
        style={{ backgroundColor: outerBg }}
      >
        <div
          className="h-2.5 w-full rounded-md"
          style={{ backgroundColor: topBarBg }}
        />
        <div
          className="h-8 w-full rounded-lg flex items-center justify-center"
          style={{ backgroundColor: boxBg }}
        >
          <span
            className="w-4 h-4 rounded-full shadow-xs"
            style={{ backgroundColor: preset.primary }}
          />
        </div>
        <div className="space-y-1">
          <div
            className="h-1.5 w-2/3 rounded-full"
            style={{ backgroundColor: lineBg }}
          />
          <div className="flex justify-center pt-0.5">
            <div
              className="h-1.5 w-2/5 rounded-full"
              style={{ backgroundColor: preset.primary }}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-slate-50 dark:bg-slate-950 overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'থিম ও কালার সেটিংস' : 'Appearance Settings'}
    >
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              aria-label={isBn ? 'ফিরে যান' : 'Go back'}
              className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-2xs"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
                {isBn ? 'থিম ও কালার' : 'Appearance'}
              </h1>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {isBn ? 'অ্যাপের থিম, অ্যাকসেন্ট কালার ও ডিসপ্লে স্টাইল' : 'Theme style, accent colour & display options'}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-16 space-y-6">
        {/* SECTION 1: THEME STYLE */}
        <section aria-labelledby="theme-style-heading" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: preset.primary }}
              />
              <h2
                id="theme-style-heading"
                className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                {isBn ? 'থিম স্টাইল' : 'THEME STYLE'}
              </h2>
            </div>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1 rounded-lg">
              {isBn ? activeStyleMeta.chipBn : activeStyleMeta.chipEn}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {THEME_STYLES.map((item) => {
              const isSelected = settings.style === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    updateSettings({ style: item.id });
                  }}
                  className={`p-2.5 rounded-2xl bg-white dark:bg-slate-900 text-left transition-all cursor-pointer active:scale-[0.98] ${
                    isSelected
                      ? 'shadow-md'
                      : 'border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                  style={
                    isSelected
                      ? {
                          border: `2px solid ${preset.primary}`,
                          boxShadow: `0 6px 20px rgba(${preset.ringRgb}, 0.14)`,
                        }
                      : undefined
                  }
                >
                  {renderPreviewFrame(item.id)}

                  <div className="mt-2.5 px-1 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className="text-sm font-extrabold leading-tight truncate"
                        style={isSelected ? { color: preset.primary } : undefined}
                      >
                        <span className={!isSelected ? 'text-slate-900 dark:text-white' : ''}>
                          {isBn ? item.titleBn : item.titleEn}
                        </span>
                      </p>
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {isBn ? item.subtitleBn : item.subtitleEn}
                      </p>
                    </div>

                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                        isSelected
                          ? 'text-white shadow-xs'
                          : 'border-2 border-slate-200 dark:border-slate-700 bg-transparent'
                      }`}
                      style={isSelected ? { backgroundColor: preset.primary } : undefined}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* SECTION 2: ACCENT COLOUR */}
        <section aria-labelledby="accent-colour-heading" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: preset.primary }}
              />
              <h2
                id="accent-colour-heading"
                className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                {isBn ? 'অ্যাকসেন্ট কালার' : 'ACCENT COLOUR'}
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1 rounded-lg">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: preset.primary }}
              />
              <span>{isBn ? preset.nameBn : preset.nameEn}</span>
            </span>
          </div>

          <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
            <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2 sm:gap-3">
              {ACCENT_PRESETS.map((item) => {
                const isSelected = settings.accent === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      updateSettings({ accent: item.id });
                    }}
                    className={`flex flex-col items-center justify-center py-2.5 px-1.5 rounded-2xl transition-all cursor-pointer active:scale-95 ${
                      isSelected ? '' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                    style={
                      isSelected
                        ? {
                            backgroundColor: `rgba(${item.ringRgb}, 0.10)`,
                          }
                        : undefined
                    }
                  >
                    <div
                      className="relative w-12 h-12 rounded-full flex items-center justify-center transition-transform"
                      style={{
                        background: `linear-gradient(135deg, ${item.gradientFrom}, ${item.gradientTo})`,
                        boxShadow: isSelected
                          ? `0 0 0 3px #ffffff, 0 0 0 5px ${item.primary}, 0 6px 14px rgba(${item.ringRgb}, 0.35)`
                          : `0 3px 8px rgba(${item.ringRgb}, 0.22)`,
                      }}
                    >
                      {isSelected && (
                        <Check className="w-5 h-5 text-white stroke-[3] drop-shadow-xs" />
                      )}
                    </div>
                    <span
                      className={`mt-2 text-[11px] leading-tight text-center ${
                        isSelected
                          ? 'font-extrabold text-slate-900 dark:text-white'
                          : 'font-semibold text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {isBn ? item.nameBn : item.nameEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 3: DISPLAY OPTIONS */}
        <section aria-labelledby="display-options-heading" className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: preset.primary }}
            />
            <h2
              id="display-options-heading"
              className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              {isBn ? 'ডিসপ্লে অপশন' : 'DISPLAY OPTIONS'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Pure black (OLED) */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Moon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'পিওর ব্ল্যাক (OLED)' : 'Pure black (OLED)'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {isBn
                      ? 'ডার্ক ও সিস্টেম মোডে পিওর #000000 সারফেস ব্যবহার করুন'
                      : 'Use true #000000 surfaces in dark & auto modes'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.pureBlackOled}
                onClick={() => {
                  sounds.playTap();
                  updateSettings({ pureBlackOled: !settings.pureBlackOled });
                }}
                className={`w-12 h-7 rounded-full transition-colors relative p-1 cursor-pointer shrink-0 ${
                  settings.pureBlackOled ? '' : 'bg-slate-300 dark:bg-slate-700'
                }`}
                style={
                  settings.pureBlackOled
                    ? { backgroundColor: preset.primary }
                    : undefined
                }
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                    settings.pureBlackOled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Wallpaper colours */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-500 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Palette className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'ওয়ালপেপার কালারস' : 'Wallpaper colours'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {isBn
                      ? 'নির্বাচিত অ্যাকসেন্ট অনুযায়ী অ্যাপের ব্যাকগ্রাউন্ড টিন্ট পরিবর্তন করুন'
                      : 'Blend selected accent tint across app background surfaces'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.wallpaperColours}
                onClick={() => {
                  sounds.playTap();
                  updateSettings({ wallpaperColours: !settings.wallpaperColours });
                }}
                className={`w-12 h-7 rounded-full transition-colors relative p-1 cursor-pointer shrink-0 ${
                  settings.wallpaperColours ? '' : 'bg-slate-300 dark:bg-slate-700'
                }`}
                style={
                  settings.wallpaperColours
                    ? { backgroundColor: preset.primary }
                    : undefined
                }
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                    settings.wallpaperColours ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
