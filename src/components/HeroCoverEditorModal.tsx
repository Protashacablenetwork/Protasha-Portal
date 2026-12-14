import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Monitor,
  RotateCcw,
  Smartphone,
  Sparkles,
  Upload,
  X
} from 'lucide-react';
import { Language } from '../types';
import { compressImage } from '../utils/imageCompressor';
import { sounds } from '../utils/audio';
import { showConfirm } from '../utils/uiFeedback';
import defaultScenicLandscape from '../assets/images/scenic_river_bridge_landscape_1792226647109.jpg';

interface HeroCoverEditorModalProps {
  isOpen: boolean;
  lang: Language;
  currentImageUrl: string;
  onClose: () => void;
  onSave: (nextImageUrl: string) => Promise<void>;
}

const MAX_GIF_DATA_URL_CHARS = 860000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function isGifSource(src: string, fileName?: string): boolean {
  const clean = (src || '').trim().toLowerCase();
  const cleanFile = (fileName || '').trim().toLowerCase();
  return (
    clean.startsWith('data:image/gif') ||
    /\.gif([?#].*)?$/i.test(clean) ||
    cleanFile.endsWith('.gif')
  );
}

function formatByteEstimate(str: string): string {
  if (!str) return '';
  if (!str.startsWith('data:')) return 'External URL';
  const approxBytes = Math.round((str.length * 3) / 4);
  if (approxBytes < 1024) return `${approxBytes} B`;
  return `${Math.round(approxBytes / 1024)} KB`;
}

export const HeroCoverEditorModal: React.FC<HeroCoverEditorModalProps> = ({
  isOpen,
  lang,
  currentImageUrl,
  onClose,
  onSave
}) => {
  const isBn = lang === 'bn';
  const initialCustom = (currentImageUrl || '').trim();

  const [method, setMethod] = useState<'upload' | 'url'>(() =>
    initialCustom && !initialCustom.startsWith('data:') ? 'url' : 'upload'
  );
  const [draftUrl, setDraftUrl] = useState<string>(initialCustom);
  const [urlInput, setUrlInput] = useState<string>(
    initialCustom && !initialCustom.startsWith('data:') ? initialCustom : ''
  );
  const [fileName, setFileName] = useState<string>('');
  const [previewFrame, setPreviewFrame] = useState<'desktop' | 'mobile'>('mobile');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] = useState<'loaded' | 'loading' | 'error'>('loaded');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const clean = (currentImageUrl || '').trim();
    setDraftUrl(clean);
    setUrlInput(clean && !clean.startsWith('data:') ? clean : '');
    setMethod(clean && !clean.startsWith('data:') ? 'url' : 'upload');
    setFileName('');
    setErrorMsg(null);
    setPreviewStatus('loaded');
    setIsProcessing(false);
    setIsSaving(false);
  }, [isOpen, currentImageUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const activePreviewSrc = draftUrl.trim() || defaultScenicLandscape;
  const isDefaultPreview = !draftUrl.trim();
  const isAnimatedGif = !isDefaultPreview && isGifSource(draftUrl, fileName);
  const hasUnsavedChange = draftUrl.trim() !== (currentImageUrl || '').trim();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsProcessing(true);

    try {
      const isGif =
        file.type === 'image/gif' || /\.gif$/i.test(file.name || '');

      if (isGif) {
        // Read raw GIF data URL without canvas re-encoding so all animated frames remain intact
        const rawGifDataUrl = await readFileAsDataUrl(file);
        if (!rawGifDataUrl || !rawGifDataUrl.startsWith('data:image/')) {
          setErrorMsg(
            isBn
              ? 'GIF ফাইলটি পড়া যায়নি। অনুগ্রহ করে সঠিক GIF ফাইল নির্বাচন করুন।'
              : 'Could not read GIF file. Please pick a valid GIF.'
          );
          return;
        }
        if (rawGifDataUrl.length > MAX_GIF_DATA_URL_CHARS) {
          const kb = Math.round((rawGifDataUrl.length * 3) / 4 / 1024);
          setErrorMsg(
            isBn
              ? `এই GIF ফাইলটি তুলনামূলক বড় (~${kb} KB)। সরাসরি আপলোডের জন্য সর্বোচ্চ ~৬৩০ KB GIF ব্যবহার করুন অথবা "লিংক থেকে" ট্যাবে GIF লিংক দিন।`
              : `This GIF (~${kb} KB) is too large for direct upload (max ~630 KB). Please use a smaller GIF or paste an image URL.`
          );
          return;
        }
        setFileName(file.name);
        setDraftUrl(rawGifDataUrl);
        setUrlInput('');
        setPreviewStatus('loading');
        sounds.playSuccess();
      } else {
        const compressed = await compressImage(file, 1440, 640, 0.86, 540000);
        if (!compressed) {
          setErrorMsg(
            isBn
              ? 'ছবি প্রসেস করা যায়নি। অন্য একটি ছবি নির্বাচন করুন।'
              : 'Failed to process image.'
          );
          return;
        }
        setFileName(file.name);
        setDraftUrl(compressed);
        setUrlInput('');
        setPreviewStatus('loading');
        sounds.playSuccess();
      }
    } catch {
      setErrorMsg(
        isBn
          ? 'সঠিক ইমেজ ফাইল (JPG, PNG, WebP বা GIF) নির্বাচন করুন।'
          : 'Please choose a valid image file (JPG, PNG, WebP, or GIF).'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUrlInputChange = (val: string) => {
    setUrlInput(val);
    setFileName('');
    setErrorMsg(null);
    const trimmed = val.trim();
    if (!trimmed) {
      setDraftUrl('');
      setPreviewStatus('loaded');
      return;
    }
    if (/^(https?:\/\/|data:image\/)/i.test(trimmed)) {
      setDraftUrl(trimmed);
      setPreviewStatus('loading');
    } else {
      setDraftUrl('');
      setPreviewStatus('error');
    }
  };

  const handleResetDefault = async () => {
    if (isDefaultPreview) return;
    sounds.playTap();
    const ok = await showConfirm({
      title: isBn ? 'ডিফল্ট ছবিতে ফিরবেন?' : 'Reset to Default Cover?',
      message: isBn
        ? 'প্রিভিউতে থাকা কাস্টম ছবি সরিয়ে অ্যাপের আসল নদীর দৃশ্য ফিরিয়ে আনা হবে। সংরক্ষণ করতে সেভ বাটনে চাপুন।'
        : 'The custom cover in preview will be replaced with the original scenic banner.',
      confirmLabel: isBn ? 'ডিফল্ট সেট করুন' : 'Reset Default',
      cancelLabel: isBn ? 'থাকুক' : 'Keep',
      destructive: true,
    });
    if (!ok) return;
    setDraftUrl('');
    setUrlInput('');
    setFileName('');
    setErrorMsg(null);
    setPreviewStatus('loaded');
    sounds.playTap();
  };

  const handleSaveClick = async () => {
    if (method === 'url' && urlInput.trim() && !/^(https?:\/\/|data:image\/)/i.test(urlInput.trim())) {
      setErrorMsg(
        isBn
          ? 'সঠিক ছবির লিংক দিন (https:// দিয়ে শুরু হওয়া ইমেজ বা GIF লিংক)।'
          : 'Please enter a valid image URL starting with https:// or http://.'
      );
      return;
    }
    if (previewStatus === 'error' && draftUrl.trim()) {
      setErrorMsg(
        isBn
          ? 'প্রিভিউতে ছবিটি লোড হচ্ছে না। অনুগ্রহ করে সঠিক ছবি বা লিংক দিন।'
          : 'Image could not load in preview. Please check the file or URL.'
      );
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onSave(draftUrl.trim());
      sounds.playSuccess();
      onClose();
    } catch {
      setErrorMsg(
        isBn
          ? 'ছবি সংরক্ষণ করতে সমস্যা হয়েছে। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
          : 'Failed to save cover image. Please check connection and retry.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      onClick={() => !isSaving && onClose()}
      className="fixed inset-0 z-[130] bg-slate-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-5 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hero-cover-modal-title"
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[88vh] animate-in zoom-in-95 duration-150"
      >
        {/* Top Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#E52E2E]/10 text-[#E52E2E] flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="hero-cover-modal-title"
                className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate"
              >
                {isBn ? 'মেইন পেইজের কভার ছবি পরিবর্তন' : 'Change Home Cover Banner'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isBn
                  ? 'ছবি বা GIF আপলোড করে প্রিভিউ দেখে সেভ করুন'
                  : 'Upload image or animated GIF, preview live, then save'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isSaving && onClose()}
            disabled={isSaving}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-11 h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* Section 1: Live Preview Frame */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
                  {isBn ? 'লাইভ প্রিভিউ' : 'Live Preview'}
                </span>
                {!isDefaultPreview && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    {isAnimatedGif ? <Film className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                    <span>
                      {isAnimatedGif
                        ? isBn
                          ? 'GIF অ্যানিমেশন সক্রিয়'
                          : 'Animated GIF'
                        : fileName
                          ? `${fileName} (${formatByteEstimate(draftUrl)})`
                          : isBn
                            ? 'কাস্টম ছবি'
                            : 'Custom Image'}
                    </span>
                  </span>
                )}
              </div>

              {/* Mobile / PC Preview Switcher */}
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setPreviewFrame('mobile');
                  }}
                  className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    previewFrame === 'mobile'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{isBn ? 'মোবাইল' : 'Mobile'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setPreviewFrame('desktop');
                  }}
                  className={`h-8 px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    previewFrame === 'desktop'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>{isBn ? 'পিসি' : 'PC'}</span>
                </button>
              </div>
            </div>

            {/* Preview Container Matching Real Home Layout */}
            <div className="bg-slate-100 dark:bg-slate-800/70 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-700/80 flex justify-center">
              <div
                className={`relative overflow-hidden rounded-2xl bg-slate-900 border border-slate-200/60 dark:border-slate-700 shadow-lg transition-all duration-300 ${
                  previewFrame === 'mobile' ? 'w-full max-w-[320px] h-44' : 'w-full h-48 sm:h-52'
                }`}
              >
                <img
                  src={activePreviewSrc}
                  alt={isBn ? 'মেইন পেইজ কভার প্রিভিউ' : 'Home cover preview'}
                  referrerPolicy="no-referrer"
                  onLoad={() => setPreviewStatus('loaded')}
                  onError={() => {
                    if (!isDefaultPreview) setPreviewStatus('error');
                  }}
                  className="w-full h-full object-cover object-center"
                />

                {/* Simulated Header Title Bar Overlay */}
                <div className="pointer-events-none absolute inset-x-0 top-0 p-2.5 flex items-center justify-between bg-gradient-to-b from-black/45 via-black/15 to-transparent">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-full bg-white text-[#E52E2E] font-black text-[10px] flex items-center justify-center shadow-xs shrink-0">
                      প্র
                    </div>
                    <span className="text-[11px] font-extrabold text-white drop-shadow truncate">
                      {isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : 'Protasha Cable Network'}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-white/90 bg-black/30 px-2 py-0.5 rounded-lg backdrop-blur-xs">
                    ২৩°C জামালপুর
                  </span>
                </div>

                {/* Bottom Fade Matching Home Hero */}
                <div
                  style={{
                    background: 'linear-gradient(to top, var(--brand-page-bg, #ffffff) 10%, transparent 100%)'
                  }}
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-14"
                />

                {previewStatus === 'loading' && (
                  <div className="absolute inset-0 bg-slate-950/45 flex items-center justify-center gap-2 text-white text-xs font-bold backdrop-blur-[1px]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isBn ? 'লোড হচ্ছে...' : 'Loading preview...'}</span>
                  </div>
                )}

                {previewStatus === 'error' && !isDefaultPreview && (
                  <div className="absolute inset-0 bg-rose-950/85 flex flex-col items-center justify-center gap-1.5 text-rose-100 p-4 text-center">
                    <AlertCircle className="w-6 h-6 text-rose-300" />
                    <p className="text-xs font-bold">
                      {isBn
                        ? 'এই লিংক থেকে ছবি লোড করা যাচ্ছে না'
                        : 'Unable to load image from this URL'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Upload / Link Method Tabs */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setMethod('upload');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                method === 'upload'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Upload className="w-4 h-4 text-[#E52E2E]" />
              <span>{isBn ? 'ডিভাইস থেকে' : 'Device Upload'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setMethod('url');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                method === 'url'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{isBn ? 'লিংক থেকে' : 'Image URL'}</span>
            </button>
          </div>

          {/* Section 3: Input Panel */}
          {method === 'upload' ? (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.gif"
                onChange={handleFileChange}
                className="sr-only"
              />
              <button
                type="button"
                disabled={isProcessing || isSaving}
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[120px] p-5 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#E52E2E] dark:hover:border-rose-500 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 transition-all flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer disabled:opacity-60"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-7 h-7 text-[#E52E2E] animate-spin" />
                    <span className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      {isBn ? 'ছবি প্রস্তুত হচ্ছে...' : 'Preparing image...'}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-[#E52E2E]/10 text-[#E52E2E] flex items-center justify-center">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-sm font-extrabold text-slate-800 dark:text-white">
                        {isBn ? 'ডিভাইস থেকে ছবি বা GIF নির্বাচন করুন' : 'Choose Image or Animated GIF'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isBn
                          ? 'JPG, PNG, WebP এবং অ্যানিমেটেড GIF (সর্বোচ্চ ~৬৩০ KB) সাপোর্টেড'
                          : 'Supports JPG, PNG, WebP & animated GIF (up to ~630 KB)'}
                      </p>
                    </div>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {isBn ? 'ছবি বা অ্যানিমেটেড GIF লিংক (URL)' : 'Image or GIF URL'}
              </label>
              <div className="relative flex items-center gap-2">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => handleUrlInputChange(e.target.value)}
                  placeholder="https://example.com/banner.gif"
                  className="w-full min-h-[46px] pl-3.5 pr-10 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#E52E2E]/40 focus:border-[#E52E2E]"
                />
                {urlInput && (
                  <button
                    type="button"
                    onClick={() => handleUrlInputChange('')}
                    aria-label={isBn ? 'মুছুন' : 'Clear URL'}
                    className="absolute right-2 w-8 h-8 rounded-lg bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {isBn
                  ? 'সরাসরি ছবির লিংক (.jpg, .png, .webp বা .gif) দিলে প্রিভিউতে তাৎক্ষণিক দেখা যাবে।'
                  : 'Paste a direct image link (.jpg, .png, .webp or .gif) to preview immediately.'}
              </p>
            </div>
          )}

          {/* Validation / Error Message */}
          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer Bar */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            disabled={isDefaultPreview || isSaving}
            onClick={handleResetDefault}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isBn ? 'ডিফল্ট ছবি' : 'Reset Default'}</span>
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-slate-200/75 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={isSaving || isProcessing || (previewStatus === 'error' && !isDefaultPreview)}
              onClick={handleSaveClick}
              className="min-h-[44px] px-5 rounded-xl bg-[#E52E2E] hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-md shadow-rose-600/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isBn ? 'সেভ হচ্ছে...' : 'Saving...'}</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{isBn ? 'সেভ করুন' : 'Save Cover'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
