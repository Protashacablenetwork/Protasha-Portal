import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  X
} from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import { toBengaliNumber } from '../utils/formatters';
import { showToast } from '../utils/uiFeedback';
import { useSubViewBack } from '../utils/useSubViewBack';
import {
  applyUiDesignToDom,
  DEFAULT_UI_DESIGN_CONFIG,
  getUiDesignMeta,
  mergeUiDesignConfig,
  UI_DESIGN_PRESETS,
  UiCornerStyle,
  UiDesignConfig,
  UiDesignCustomColors,
  UiDesignId,
  UiDesignMeta
} from '../utils/uiDesignPresets';

interface UiDesignManagerModalProps {
  isOpen: boolean;
  lang: Language;
  currentConfig: UiDesignConfig;
  onClose: () => void;
  onSave: (nextConfig: UiDesignConfig) => Promise<void>;
  onSubViewChange?: (isSubView: boolean) => void;
}

const CORNER_OPTIONS: {
  id: UiCornerStyle;
  labelBn: string;
  labelEn: string;
  sampleRadius: string;
}[] = [
  { id: 'auto', labelBn: 'অটো (ডিজাইন অনুযায়ী)', labelEn: 'Auto (Preset)', sampleRadius: 'rounded-2xl' },
  { id: 'rounded', labelBn: 'স্মুথ রাউন্ড', labelEn: 'Smooth Rounded', sampleRadius: 'rounded-2xl' },
  { id: 'pill', labelBn: 'অতিরিক্ত গোল (পিল)', labelEn: 'Soft Pill', sampleRadius: 'rounded-3xl' },
  { id: 'sharp', labelBn: 'শার্প এডিটোরিয়াল', labelEn: 'Sharp Crisp', sampleRadius: 'rounded-md' }
];

const NAV_LABELS: Record<UiDesignMeta['navStyle'], { bn: string; en: string }> = {
  curved: { bn: 'কার্ভড নচ ডক', en: 'Curved Notch Dock' },
  floating_pill: { bn: 'ফ্লোটিং পিল বার', en: 'Floating Pill Dock' },
  glass_pill: { bn: 'ব্লার গ্লাস ডক', en: 'Frosted Glass Dock' },
  docked_clean: { bn: 'ক্লিন ডকড বার', en: 'Clean Docked Bar' },
  minimal_bar: { bn: 'সুইস হেয়ারলাইন বার', en: 'Swiss Minimal Bar' }
};

const DesignMiniWireframe: React.FC<{
  preset: UiDesignMeta;
  customColors?: UiDesignCustomColors;
  isDark?: boolean;
}> = ({ preset, customColors, isDark }) => {
  const bg = isDark
    ? customColors?.canvasDarkHex || preset.canvasDarkHex
    : customColors?.canvasLightHex || preset.canvasLightHex;
  const primary = customColors?.primaryHex || preset.primaryHex;
  const secondary = customColors?.secondaryHex || preset.secondaryHex;
  const surface = isDark ? 'rgba(255,255,255,0.08)' : '#ffffff';
  const border = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.09)';

  return (
    <div
      style={{ backgroundColor: bg }}
      className="relative w-full h-28 rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-700/80 flex flex-col justify-between shadow-inner"
    >
      <div className="flex-1 min-h-0">
        <div
          style={{ background: `linear-gradient(135deg, ${primary}, ${secondary})` }}
          className="h-9 w-full relative flex items-center px-2 justify-between"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-white/90" />
          <span className="w-10 h-1.5 rounded bg-white/60" />
        </div>
        <div className="px-2 pt-3 grid grid-cols-2 gap-1">
          <div className="h-7 rounded-lg" style={{ backgroundColor: primary, opacity: 0.85 }} />
          <div className="h-7 rounded-lg" style={{ backgroundColor: secondary, opacity: 0.85 }} />
        </div>
      </div>

      <div className="px-2 pb-1.5">
        <div
          style={{ backgroundColor: surface, borderColor: border }}
          className="h-3 w-full rounded-full border flex items-center justify-around px-2 shadow-xs"
        >
          <span style={{ backgroundColor: primary }} className="w-3.5 h-1.5 rounded-full" />
          <span className="w-1.5 h-1 rounded-full bg-slate-400/60" />
          <span className="w-1.5 h-1 rounded-full bg-slate-400/60" />
        </div>
      </div>
    </div>
  );
};

export const UiDesignManagerModal: React.FC<UiDesignManagerModalProps> = ({
  isOpen,
  lang,
  currentConfig,
  onClose,
  onSave,
  onSubViewChange
}) => {
  const isBn = lang === 'bn';
  const [draft, setDraft] = useState<UiDesignConfig>(() => mergeUiDesignConfig(currentConfig));
  const [isSaving, setIsSaving] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  useSubViewBack(isOpen, 0, () => {}, onSubViewChange, 'uiDesignStudio');

  useEffect(() => {
    if (!isOpen) return;
    setDraft(mergeUiDesignConfig(currentConfig));
  }, [isOpen, currentConfig]);

  // Apply live preview onto DOM while inspecting inside modal; revert if modal closes without saving
  useEffect(() => {
    if (!isOpen) return;
    applyUiDesignToDom(draft);
    return () => {
      applyUiDesignToDom(currentConfig);
    };
  }, [isOpen, draft, currentConfig]);

  if (!isOpen) return null;

  const activeMeta = getUiDesignMeta(draft.designId);
  const activeCustomColors = draft.customColors?.[draft.designId] || {};

  const handleSelectPreset = (designId: UiDesignId) => {
    sounds.playTap();
    setDraft((prev) => ({
      ...prev,
      designId
    }));
  };

  const handleColorChange = (key: keyof UiDesignCustomColors, value: string) => {
    sounds.playTap();
    setDraft((prev) => {
      const currentDesignColors = prev.customColors?.[prev.designId] || {
        primaryHex: activeMeta.primaryHex,
        secondaryHex: activeMeta.secondaryHex,
        accentHex: activeMeta.accentHex,
        canvasLightHex: activeMeta.canvasLightHex,
        canvasDarkHex: activeMeta.canvasDarkHex
      };
      const updatedDesignColors = { ...currentDesignColors, [key]: value };
      const nextCustomColors = {
        ...(prev.customColors || {}),
        [prev.designId]: updatedDesignColors
      };
      return {
        ...prev,
        customColors: nextCustomColors
      };
    });
  };

  const handleResetPresetColors = () => {
    sounds.playTap();
    setDraft((prev) => {
      const nextCustomColors = { ...(prev.customColors || {}) };
      delete nextCustomColors[prev.designId];
      return {
        ...prev,
        customColors: nextCustomColors
      };
    });
    showToast(
      isBn ? 'এই ডিজাইনের কালার ডিফল্টে রিসেট করা হয়েছে' : 'Preset colors reset to default',
      'info'
    );
  };

  const handleReset = () => {
    sounds.playTap();
    setDraft(mergeUiDesignConfig(DEFAULT_UI_DESIGN_CONFIG));
    showToast(
      isBn ? 'ক্লাসিক প্রত্যাশা ও সকল কাস্টমাইজেশন রিসেট করা হয়েছে' : 'Reset to default preset and colors',
      'info'
    );
  };

  const handleSaveAndBroadcast = async () => {
    if (isSaving) return;
    sounds.playTap();
    setIsSaving(true);
    try {
      const payload = mergeUiDesignConfig({
        ...draft,
        updatedAt: new Date().toISOString()
      });
      await onSave(payload);
      showToast(
        isBn
          ? `"${activeMeta.titleBn}" পুরো অ্যাপের UI ডিজাইন হিসেবে চালু হয়েছে`
          : `"${activeMeta.titleEn}" applied across the app`,
        'success'
      );
      onClose();
    } catch (err) {
      console.error('[UiDesignManagerModal] Save failed:', err);
      showToast(
        isBn ? 'UI ডিজাইন সেভ করতে সমস্যা হয়েছে' : 'Failed to save UI design',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden animate-in fade-in duration-200 select-none">
      {/* Top Sticky Studio Bar (Cleaned of extraneous toggles as requested) */}
      <header className="shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            aria-label={isBn ? 'পিছনে যান' : 'Back'}
            className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Palette className="w-4 h-4 text-[#E52E2E] shrink-0" />
              <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                {isBn ? 'অ্যাপ UI ডিজাইন স্টুডিও' : 'App UI Design Studio'}
              </h2>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-[#E52E2E] dark:text-rose-300 shrink-0">
                {isBn
                  ? `${toBengaliNumber(UI_DESIGN_PRESETS.length)}টি ডিজাইন`
                  : `${UI_DESIGN_PRESETS.length} Layouts`}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isBn
                ? 'সব ড্যাশবোর্ড কার্ড, লেআউট, কালার কাস্টমাইজেশন ও বটম নেভ এক ক্লিকে পরিবর্তন করুন'
                : 'Transform dashboard cards, custom colors & navigation across all devices'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setIsPreviewOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-100 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            <span>{isBn ? 'লাইভ প্রিভিউ' : 'Live Preview'}</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isBn ? 'রিসেট' : 'Reset'}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAndBroadcast}
            disabled={isSaving}
            style={{
              backgroundColor: activeCustomColors.primaryHex || activeMeta.primaryHex,
              color: '#ffffff'
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isBn ? 'সবার জন্য চালু করুন' : 'Publish UI'}</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8 max-w-6xl w-full mx-auto space-y-5 pb-28">
        {/* Active Selection Banner */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              style={{
                background: `linear-gradient(135deg, ${activeCustomColors.primaryHex || activeMeta.primaryHex}, ${activeCustomColors.secondaryHex || activeMeta.secondaryHex})`
              }}
              className="w-12 h-12 rounded-2xl text-white flex items-center justify-center font-black text-base shadow-md shrink-0 tabular-nums"
            >
              {isBn ? toBengaliNumber(activeMeta.number) : activeMeta.number}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {isBn ? 'নির্বাচিত ডিজাইন' : 'Selected Preset'}
                </span>
                <span
                  style={{ backgroundColor: `${activeCustomColors.primaryHex || activeMeta.primaryHex}18`, color: activeCustomColors.primaryHex || activeMeta.primaryHex }}
                  className="text-[10px] font-black px-2 py-0.5 rounded-full"
                >
                  {isBn ? activeMeta.tagBn : activeMeta.tagEn}
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white mt-1 truncate">
                {isBn ? activeMeta.titleBn : activeMeta.titleEn}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {isBn ? activeMeta.subtitleBn : activeMeta.subtitleEn}
              </p>
              <div className="flex items-center gap-2 flex-wrap mt-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <LayoutGrid className="w-3 h-3" />
                  <span>{isBn ? activeMeta.layoutSummaryBn : activeMeta.layoutSummaryEn}</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <Layers className="w-3 h-3" />
                  <span>{isBn ? NAV_LABELS[activeMeta.navStyle].bn : NAV_LABELS[activeMeta.navStyle].en}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Layout Options: Hero Banner */}
          <div className="flex flex-col gap-2.5 sm:items-end shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setDraft((prev) => ({
                  ...prev,
                  showHeroBanner: !prev.showHeroBanner
                }));
              }}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                draft.showHeroBanner
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <ImageIcon className="w-4 h-4 shrink-0" />
              <span>
                {isBn
                  ? draft.showHeroBanner
                    ? 'উপরের কভার ব্যানার: চালু'
                    : 'উপরের কভার ব্যানার: লুকানো'
                  : draft.showHeroBanner
                    ? 'Top Cover Photo: Visible'
                    : 'Top Cover Photo: Hidden'}
              </span>
            </button>
          </div>
        </div>

        {/* Color Customization Panel for Active Design */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#E52E2E]" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                {isBn ? 'এই ডিজাইনের কালার কাস্টমাইজেশন' : 'Customize Design Colors'}
              </h3>
            </div>
            {draft.customColors?.[draft.designId] && (
              <button
                type="button"
                onClick={handleResetPresetColors}
                className="text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 dark:bg-rose-950/50 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 cursor-pointer"
              >
                {isBn ? 'কালার রিসেট করুন' : 'Reset Colors'}
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isBn
              ? 'প্রতিটি ডিজাইনের প্রাইমারি, সেকেন্ডারি, অ্যাকসেন্ট ও ব্যাকগ্রাউন্ড কালার আপনার পছন্দমতো পরিবর্তন করুন।'
              : 'Customize primary, secondary, accent, and background colors for this selected layout preset.'}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
            <label className="flex flex-col gap-1.5 cursor-pointer">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'প্রাইমারি কালার' : 'Primary Color'}
              </span>
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                <input
                  type="color"
                  value={activeCustomColors.primaryHex || activeMeta.primaryHex}
                  onChange={(e) => handleColorChange('primaryHex', e.target.value)}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <span className="text-xs font-mono font-bold uppercase">
                  {activeCustomColors.primaryHex || activeMeta.primaryHex}
                </span>
              </div>
            </label>

            <label className="flex flex-col gap-1.5 cursor-pointer">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'সেকেন্ডারি কালার' : 'Secondary Color'}
              </span>
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                <input
                  type="color"
                  value={activeCustomColors.secondaryHex || activeMeta.secondaryHex}
                  onChange={(e) => handleColorChange('secondaryHex', e.target.value)}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <span className="text-xs font-mono font-bold uppercase">
                  {activeCustomColors.secondaryHex || activeMeta.secondaryHex}
                </span>
              </div>
            </label>

            <label className="flex flex-col gap-1.5 cursor-pointer">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'অ্যাকসেন্ট কালার' : 'Accent Color'}
              </span>
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                <input
                  type="color"
                  value={activeCustomColors.accentHex || activeMeta.accentHex}
                  onChange={(e) => handleColorChange('accentHex', e.target.value)}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <span className="text-xs font-mono font-bold uppercase">
                  {activeCustomColors.accentHex || activeMeta.accentHex}
                </span>
              </div>
            </label>

            <label className="flex flex-col gap-1.5 cursor-pointer">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'লাইট ক্যানভাস' : 'Light Canvas'}
              </span>
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                <input
                  type="color"
                  value={activeCustomColors.canvasLightHex || activeMeta.canvasLightHex}
                  onChange={(e) => handleColorChange('canvasLightHex', e.target.value)}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <span className="text-xs font-mono font-bold uppercase">
                  {activeCustomColors.canvasLightHex || activeMeta.canvasLightHex}
                </span>
              </div>
            </label>

            <label className="flex flex-col gap-1.5 cursor-pointer col-span-2 sm:col-span-1">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'ডার্ক ক্যানভাস' : 'Dark Canvas'}
              </span>
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-2 rounded-xl border border-slate-200 dark:border-slate-700">
                <input
                  type="color"
                  value={activeCustomColors.canvasDarkHex || activeMeta.canvasDarkHex}
                  onChange={(e) => handleColorChange('canvasDarkHex', e.target.value)}
                  className="w-8 h-8 rounded-lg border-0 cursor-pointer bg-transparent"
                />
                <span className="text-xs font-mono font-bold uppercase">
                  {activeCustomColors.canvasDarkHex || activeMeta.canvasDarkHex}
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* Card Corner Radius Customization Strip */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>{isBn ? 'কার্ডের কোণা ও জ্যামিতিক স্টাইল' : 'Card Corner Geometry'}</span>
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {CORNER_OPTIONS.map((opt) => {
              const selected = draft.cardCornerStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setDraft((prev) => ({ ...prev, cardCornerStyle: opt.id }));
                  }}
                  className={`min-h-[44px] px-3 py-2 border text-left transition-all cursor-pointer flex items-center gap-2.5 ${opt.sampleRadius} ${
                    selected
                      ? 'border-slate-900 dark:border-white bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className={`w-4 h-4 border-2 shrink-0 ${opt.sampleRadius} ${
                      selected
                        ? 'border-current bg-current/25'
                        : 'border-slate-400 dark:border-slate-500'
                    }`}
                  />
                  <span className="text-xs font-bold leading-tight">
                    {isBn ? opt.labelBn : opt.labelEn}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 10 Full-App UI Design Cards Grid */}
        <div>
          <div className="flex items-center justify-between mb-3 px-0.5">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              {isBn
                ? '১০টি পূর্ণাঙ্গ ড্যাশবোর্ড ও কার্ড লেআউট ডিজাইন'
                : '10 Full-App Dashboard & Card Architectures'}
            </h3>
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isBn ? 'ট্যাপ করে নির্বাচন করুন' : 'Tap to preview & select'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {UI_DESIGN_PRESETS.map((preset) => {
              const isSelected = draft.designId === preset.id;
              const presetCustom = draft.customColors?.[preset.id];
              const pColor = presetCustom?.primaryHex || preset.primaryHex;
              const sColor = presetCustom?.secondaryHex || preset.secondaryHex;
              const aColor = presetCustom?.accentHex || preset.accentHex;

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`group text-left rounded-3xl p-3.5 border transition-all cursor-pointer active:scale-[0.985] flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'bg-white dark:bg-slate-900 border-2 shadow-lg ring-4'
                      : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs hover:shadow-md'
                  }`}
                  style={
                    isSelected
                      ? {
                          borderColor: pColor,
                          boxShadow: `0 16px 34px -16px ${pColor}66`,
                          ['--tw-ring-color' as string]: `${pColor}22`
                        }
                      : undefined
                  }
                >
                  <div className="space-y-2.5 w-full">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          style={{
                            background: `linear-gradient(135deg, ${pColor}, ${sColor})`
                          }}
                          className="w-6 h-6 rounded-lg text-white text-[11px] font-black flex items-center justify-center shrink-0 tabular-nums"
                        >
                          {isBn ? toBengaliNumber(preset.number) : preset.number}
                        </span>
                        <span
                          style={{
                            backgroundColor: `${pColor}15`,
                            color: pColor
                          }}
                          className="text-[10px] font-extrabold px-2 py-0.5 rounded-full truncate"
                        >
                          {isBn ? preset.tagBn : preset.tagEn}
                        </span>
                      </div>

                      {isSelected ? (
                        <span
                          style={{ backgroundColor: pColor }}
                          className="w-6 h-6 rounded-full text-white flex items-center justify-center shadow-sm shrink-0"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      ) : (
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: pColor }} />
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: sColor }} />
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: aColor }} />
                        </div>
                      )}
                    </div>

                    <DesignMiniWireframe preset={preset} customColors={presetCustom} />

                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                        {isBn ? preset.titleBn : preset.titleEn}
                      </h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2 leading-relaxed">
                        {isBn ? preset.subtitleBn : preset.subtitleEn}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 w-full text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {isBn ? preset.layoutSummaryBn : preset.layoutSummaryEn}
                    </span>
                    <span className="shrink-0 text-slate-700 dark:text-slate-200">
                      {isSelected
                        ? isBn
                          ? 'সক্রিয়'
                          : 'Active'
                        : isBn
                          ? 'বাছাই করুন'
                          : 'Select'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Preview Modal Overlay */}
      {isPreviewOpen && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full p-5 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-5 h-5 text-sky-500" />
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {isBn ? 'লাইভ প্রিভিউ: ' : 'Live Preview: '}
                  {isBn ? activeMeta.titleBn : activeMeta.titleEn}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              style={{ backgroundColor: activeCustomColors.canvasLightHex || activeMeta.canvasLightHex }}
              className="p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4 shadow-sm"
            >
              <div
                style={{
                  background: `linear-gradient(135deg, ${activeCustomColors.primaryHex || activeMeta.primaryHex}, ${activeCustomColors.secondaryHex || activeMeta.secondaryHex})`
                }}
                className="p-4 rounded-xl text-white shadow-md flex items-center justify-between"
              >
                <div>
                  <p className="text-[11px] font-bold opacity-80 uppercase tracking-wide">
                    {isBn ? 'নমুনা ব্যালেন্স কার্ড' : 'Sample Balance Card'}
                  </p>
                  <p className="text-2xl font-black mt-0.5">৳ ১২,৪৫০.০০</p>
                </div>
                <span className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center font-bold">
                  {isBn ? toBengaliNumber(activeMeta.number) : activeMeta.number}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
                  <span className="text-[10px] font-bold text-slate-500">
                    {isBn ? 'আজকের আয়' : 'Today Income'}
                  </span>
                  <p className="text-base font-black text-emerald-600 mt-0.5">৳ ৩,৫০০</p>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs">
                  <span className="text-[10px] font-bold text-slate-500">
                    {isBn ? 'আজকের খরচ' : 'Today Expense'}
                  </span>
                  <p className="text-base font-black text-rose-600 mt-0.5">৳ ১,২০০</p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    style={{ backgroundColor: activeCustomColors.accentHex || activeMeta.accentHex }}
                    className="w-3 h-3 rounded-full"
                  />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isBn ? 'ন্যাভিগেশন স্টাইল: ' : 'Navigation Style: '}
                    {isBn ? NAV_LABELS[activeMeta.navStyle].bn : NAV_LABELS[activeMeta.navStyle].en}
                  </span>
                </div>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                  {isBn ? 'সক্রিয়' : 'Active'}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs font-bold cursor-pointer"
              >
                {isBn ? 'প্রিভিউ বন্ধ করুন' : 'Close Preview'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sticky Action Footer on Mobile */}
      <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isBn ? 'অ্যাক্টিভ প্রিসেট' : 'Active Layout'}
          </p>
          <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
            {isBn ? activeMeta.titleBn : activeMeta.titleEn}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="sm:hidden min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {isBn ? 'রিসেট' : 'Reset'}
          </button>
          <button
            type="button"
            onClick={handleSaveAndBroadcast}
            disabled={isSaving}
            style={{
              backgroundColor: activeCustomColors.primaryHex || activeMeta.primaryHex,
              color: '#ffffff'
            }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-black shadow-lg flex items-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isBn ? 'পুরো অ্যাপে চালু করুন' : 'Apply to Full App'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
