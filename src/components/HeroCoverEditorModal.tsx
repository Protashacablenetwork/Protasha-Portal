import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Film,
  History,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Loader2,
  Monitor,
  RotateCcw,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { Language } from '../types';
import { compressImage } from '../utils/imageCompressor';
import { sounds } from '../utils/audio';
import { showConfirm } from '../utils/uiFeedback';
import { toBengaliNumber } from '../utils/formatters';
import {
  HERO_COVER_TEMPLATES,
  HeroCoverHistoryItem,
  deleteHeroCoverHistoryItem,
  isBuiltInHeroTemplate,
  loadHeroCoverHistory,
  recordHeroCoverInHistory
} from '../utils/heroCoverTemplates';
import defaultScenicLandscape from '../assets/images/scenic_river_bridge_landscape_1792226647109.jpg';

interface HeroCoverEditorModalProps {
  isOpen: boolean;
  lang: Language;
  currentImageUrl: string;
  updatedByName?: string;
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
  if (str.startsWith('./hero-templates/')) return 'Template';
  if (!str.startsWith('data:')) return 'URL';
  const approxBytes = Math.round((str.length * 3) / 4);
  if (approxBytes < 1024) return `${approxBytes} B`;
  return `${Math.round(approxBytes / 1024)} KB`;
}

function formatHistoryDate(iso: string, isBn: boolean): string {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return isBn ? 'সংরক্ষিত' : 'Saved';
  try {
    const d = new Date(ms);
    return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return isBn ? 'সংরক্ষিত' : 'Saved';
  }
}

type EditorTab = 'templates' | 'upload' | 'url' | 'history';

export const HeroCoverEditorModal: React.FC<HeroCoverEditorModalProps> = ({
  isOpen,
  lang,
  currentImageUrl,
  updatedByName,
  onClose,
  onSave
}) => {
  const isBn = lang === 'bn';
  const initialCustom = (currentImageUrl || '').trim();

  const [activeTab, setActiveTab] = useState<EditorTab>('templates');
  const [draftUrl, setDraftUrl] = useState<string>(initialCustom);
  const [urlInput, setUrlInput] = useState<string>(
    initialCustom && !initialCustom.startsWith('data:') && !isBuiltInHeroTemplate(initialCustom)
      ? initialCustom
      : ''
  );
  const [fileName, setFileName] = useState<string>('');
  const [previewFrame, setPreviewFrame] = useState<'desktop' | 'mobile'>('mobile');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] = useState<'loaded' | 'loading' | 'error'>('loaded');
  const [historyItems, setHistoryItems] = useState<HeroCoverHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const clean = (currentImageUrl || '').trim();
    setDraftUrl(clean);
    setUrlInput(
      clean && !clean.startsWith('data:') && !isBuiltInHeroTemplate(clean) ? clean : ''
    );
    setActiveTab('templates');
    setFileName('');
    setErrorMsg(null);
    setPreviewStatus('loaded');
    setIsProcessing(false);
    setIsSaving(false);

    let cancelled = false;
    setIsLoadingHistory(true);
    loadHeroCoverHistory()
      .then((items) => {
        if (!cancelled) setHistoryItems(items);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false);
      });

    return () => {
      cancelled = true;
    };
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

  const trimmedDraft = draftUrl.trim();
  const activePreviewSrc = trimmedDraft || defaultScenicLandscape;
  const isDefaultPreview = !trimmedDraft;
  const isAnimatedGif = !isDefaultPreview && isGifSource(draftUrl, fileName);
  const matchedTemplate = HERO_COVER_TEMPLATES.find((t) => t.imageUrl === trimmedDraft);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setIsProcessing(true);

    try {
      const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name || '');

      if (isGif) {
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
              ? `এই GIF ফাইলটি তুলনামূলক বড় (~${kb} KB)। সরাসরি আপলোডের জন্য সর্বোচ্চ ~৬৩০ KB GIF ব্যবহার করুন অথবা "লিংক" ট্যাবে GIF লিংক দিন।`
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

  const handleSelectTemplate = (imageUrl: string) => {
    sounds.playTap();
    setErrorMsg(null);
    setFileName('');
    setUrlInput('');
    setDraftUrl(imageUrl);
    setPreviewStatus(imageUrl ? 'loading' : 'loaded');
  };

  const handleSelectHistoryItem = (item: HeroCoverHistoryItem) => {
    sounds.playTap();
    setErrorMsg(null);
    setFileName(item.label || '');
    setUrlInput(item.imageUrl.startsWith('data:') ? '' : item.imageUrl);
    setDraftUrl(item.imageUrl);
    setPreviewStatus('loading');
  };

  const handleDeleteHistoryItem = async (item: HeroCoverHistoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (deletingId) return;
    sounds.playTap();
    const ok = await showConfirm({
      title: isBn ? 'পুরনো ছবিটি মুছবেন?' : 'Delete Saved Cover?',
      message: isBn
        ? 'এই ছবিটি পুরনো ছবির তালিকা থেকে স্থায়ীভাবে মুছে ফেলা হবে।'
        : 'This cover image will be removed permanently from the saved history list.',
      confirmLabel: isBn ? 'মুছে ফেলুন' : 'Delete',
      cancelLabel: isBn ? 'থাকুক' : 'Keep',
      destructive: true
    });
    if (!ok) return;
    setDeletingId(item.id);
    try {
      const updated = await deleteHeroCoverHistoryItem(item.id);
      setHistoryItems(updated);
      sounds.playSuccess();
    } finally {
      setDeletingId(null);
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
      destructive: true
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
    if (activeTab === 'url' && urlInput.trim() && !/^(https?:\/\/|data:image\/)/i.test(urlInput.trim())) {
      setErrorMsg(
        isBn
          ? 'সঠিক ছবির লিংক দিন (https:// দিয়ে শুরু হওয়া ইমেজ বা GIF লিংক)।'
          : 'Please enter a valid image URL starting with https:// or http://.'
      );
      return;
    }
    if (previewStatus === 'error' && trimmedDraft) {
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
      const prevCustom = (currentImageUrl || '').trim();
      let updatedHist = historyItems;

      // Preserve the previous custom photo in history before replacing it
      if (prevCustom && prevCustom !== trimmedDraft && !isBuiltInHeroTemplate(prevCustom)) {
        updatedHist = await recordHeroCoverInHistory({
          imageUrl: prevCustom,
          label: isBn ? 'আগের কভার ছবি' : 'Previous cover',
          createdBy: updatedByName,
          existingHistory: updatedHist
        });
      }

      // Save the new custom photo (upload/GIF/URL) into history too so Admin can always restore it later
      if (trimmedDraft && !isBuiltInHeroTemplate(trimmedDraft)) {
        updatedHist = await recordHeroCoverInHistory({
          imageUrl: trimmedDraft,
          label: fileName || (trimmedDraft.startsWith('data:image/gif') ? (isBn ? 'অ্যানিমেটেড GIF' : 'Animated GIF') : (isBn ? 'আপলোড করা কভার' : 'Uploaded cover')),
          createdBy: updatedByName,
          existingHistory: updatedHist
        });
      }

      setHistoryItems(updatedHist);
      await onSave(trimmedDraft);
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
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[90vh] animate-in zoom-in-95 duration-150"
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
                {isBn ? 'মেইন পেইজের কভার ছবি ও টেমপ্লেট' : 'Home Cover Photo & Templates'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isBn
                  ? 'নতুন ছবি আপলোড করুন, টেমপ্লেট বাছুন অথবা পুরনো ছবি ফিরিয়ে আনুন'
                  : 'Upload new cover, choose a template, or restore previous photos'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isSaving && onClose()}
            disabled={isSaving}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-10 h-10 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {/* Live Preview Frame */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
                  {isBn ? 'লাইভ প্রিভিউ' : 'Live Preview'}
                </span>
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 truncate">
                  {isAnimatedGif ? <Film className="w-3.5 h-3.5 shrink-0" /> : <Sparkles className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">
                    {matchedTemplate
                      ? isBn
                        ? matchedTemplate.titleBn
                        : matchedTemplate.titleEn
                      : isAnimatedGif
                        ? isBn
                          ? 'GIF অ্যানিমেশন'
                          : 'Animated GIF'
                        : fileName
                          ? `${fileName} (${formatByteEstimate(draftUrl)})`
                          : isBn
                            ? 'কাস্টম ছবি'
                            : 'Custom Image'}
                  </span>
                </span>
              </div>

              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setPreviewFrame('mobile');
                  }}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    previewFrame === 'mobile'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>{isBn ? 'মোবাইল' : 'Mobile'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setPreviewFrame('desktop');
                  }}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    previewFrame === 'desktop'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>{isBn ? 'পিসি' : 'PC'}</span>
                </button>
              </div>
            </div>

            <div className="bg-slate-100 dark:bg-slate-800/70 rounded-2xl p-2.5 border border-slate-200/80 dark:border-slate-700/80 flex justify-center">
              <div
                className={`relative overflow-hidden rounded-2xl bg-slate-900 border border-slate-200/60 dark:border-slate-700 shadow-lg transition-all duration-300 ${
                  previewFrame === 'mobile' ? 'w-full max-w-[320px] h-40' : 'w-full h-44 sm:h-48'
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

                <div
                  style={{
                    background: 'linear-gradient(to top, var(--brand-page-bg, #ffffff) 12%, transparent 100%)'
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

          {/* 4-Tab Bar: Templates / Upload / URL / Old History */}
          <div className="grid grid-cols-4 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80">
            {[
              {
                id: 'templates' as const,
                icon: LayoutGrid,
                label: isBn ? `টেমপ্লেট (${toBengaliNumber(HERO_COVER_TEMPLATES.length)})` : `Templates (${HERO_COVER_TEMPLATES.length})`
              },
              {
                id: 'upload' as const,
                icon: Upload,
                label: isBn ? 'আপলোড' : 'Upload'
              },
              {
                id: 'url' as const,
                icon: Link2,
                label: isBn ? 'লিংক' : 'URL'
              },
              {
                id: 'history' as const,
                icon: History,
                label: isBn
                  ? `পুরনো (${toBengaliNumber(historyItems.length)})`
                  : `Saved (${historyItems.length})`
              }
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setActiveTab(tab.id);
                    setErrorMsg(null);
                  }}
                  className={`min-h-[42px] px-1 rounded-xl text-[11px] sm:text-xs font-bold flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-[#E52E2E] dark:text-rose-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate leading-none">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Panel: Ready-Made Matching Templates */}
          {activeTab === 'templates' && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {isBn
                  ? 'অ্যাপের সাথে মানানসই যেকোনো টেমপ্লেটে ট্যাপ করে প্রিভিউ দেখুন ও সেভ করুন:'
                  : 'Tap any themed template below to preview and save it as the live home cover:'}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {HERO_COVER_TEMPLATES.map((tpl) => {
                  const isSelected = trimmedDraft === tpl.imageUrl;
                  const isLiveNow = (currentImageUrl || '').trim() === tpl.imageUrl;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl.imageUrl)}
                      className={`group relative rounded-2xl overflow-hidden border-2 text-left transition-all cursor-pointer bg-slate-900 active:scale-[0.98] ${
                        isSelected
                          ? 'border-[#E52E2E] ring-2 ring-rose-500/25 shadow-md'
                          : 'border-slate-200 dark:border-slate-700 hover:border-rose-300'
                      }`}
                    >
                      <div className="relative h-24 w-full overflow-hidden">
                        <img
                          src={tpl.previewUrl}
                          alt={isBn ? tpl.titleBn : tpl.titleEn}
                          loading="lazy"
                          className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

                        {isSelected && (
                          <div className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#E52E2E] text-white flex items-center justify-center shadow-md">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                        {isLiveNow && !isSelected && (
                          <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[9px] font-extrabold shadow-xs">
                            {isBn ? 'চালু' : 'Live'}
                          </div>
                        )}
                      </div>
                      <div className="px-2.5 py-2 bg-white dark:bg-slate-800/95">
                        <div className="text-[11px] font-extrabold text-slate-900 dark:text-white truncate leading-tight">
                          {isBn ? tpl.titleBn : tpl.titleEn}
                        </div>
                        <div className="flex items-center justify-between gap-1 mt-0.5">
                          <span
                            style={{ color: tpl.accentHex }}
                            className="text-[10px] font-bold truncate"
                          >
                            {isBn ? tpl.tagBn : tpl.tagEn}
                          </span>
                          {isLiveNow && (
                            <span className="text-[9px] font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0">
                              {isBn ? 'সক্রিয়' : 'Active'}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tab Panel: Device Upload */}
          {activeTab === 'upload' && (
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
                className="w-full min-h-[136px] p-5 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#E52E2E] dark:hover:border-rose-500 bg-slate-50/80 dark:bg-slate-800/40 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 transition-all flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer disabled:opacity-60"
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
                        {isBn ? 'ডিভাইস থেকে নতুন ছবি বা GIF আপলোড করুন' : 'Upload New Image or GIF'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isBn
                          ? 'নতুন ছবি সেভ করলেই আগের ছবিটি স্বয়ংক্রিয়ভাবে পুরনো ছবির তালিকায় জমা থাকবে।'
                          : 'Saving a new image automatically keeps the previous one in your Saved list.'}
                      </p>
                    </div>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Tab Panel: External URL */}
          {activeTab === 'url' && (
            <div className="space-y-2.5">
              <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {isBn ? 'ছবি বা অ্যানিমেটেড GIF লিংক (URL)' : 'Image or GIF URL'}
              </label>
              <div className="relative flex items-center gap-2">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => handleUrlInputChange(e.target.value)}
                  placeholder="https://example.com/banner.jpg"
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
                  ? 'সরাসরি ছবির লিংক (.jpg, .png, .webp বা .gif) দিলে প্রিভিউতে তাৎক্ষণিক দেখা যাবে এবং সেভ করলে পুরনো তালিকায়ও সংরক্ষিত থাকবে।'
                  : 'Paste a direct image URL (.jpg, .png, .webp or .gif) to preview and save it with history backup.'}
              </p>
            </div>
          )}

          {/* Tab Panel: Old / Previously Uploaded Cover History */}
          {activeTab === 'history' && (
            <div className="space-y-2.5">
              {isLoadingHistory ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-[#E52E2E]" />
                  <span className="text-xs font-bold">
                    {isBn ? 'পুরনো ছবি লোড হচ্ছে...' : 'Loading saved covers...'}
                  </span>
                </div>
              ) : historyItems.length === 0 ? (
                <div className="py-10 px-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 text-center space-y-1.5">
                  <History className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                    {isBn ? 'এখনো কোনো পুরনো আপলোড করা ছবি নেই' : 'No saved uploads yet'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'আপলোড বা লিংক দিয়ে নতুন কভার ছবি সেভ করলেই আগের ছবিগুলো এখানে জমা থাকবে — পরে চাইলে ১ ট্যাপেই পুনরায় দেখাতে পারবেন।'
                      : 'When you upload or add a custom cover image, old covers are saved here so you can restore them anytime.'}
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'যেকোনো পুরনো ছবিতে ট্যাপ করে আবার চালু করুন (প্রিভিউ দেখে সেভ করুন):'
                      : 'Tap any previously saved photo to reuse it (then tap Save):'}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {historyItems.map((item) => {
                      const isSelected = trimmedDraft === item.imageUrl.trim();
                      const isLiveNow = (currentImageUrl || '').trim() === item.imageUrl.trim();
                      const isDeleting = deletingId === item.id;
                      return (
                        <div
                          key={item.id}
                          onClick={() => handleSelectHistoryItem(item)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectHistoryItem(item);
                            }
                          }}
                          className={`group relative rounded-2xl overflow-hidden border-2 transition-all cursor-pointer bg-slate-900 ${
                            isSelected
                              ? 'border-[#E52E2E] ring-2 ring-rose-500/25 shadow-md'
                              : 'border-slate-200 dark:border-slate-700 hover:border-rose-300'
                          }`}
                        >
                          <div className="relative h-24 w-full overflow-hidden">
                            <img
                              src={item.imageUrl}
                              alt={item.label || (isBn ? 'পুরনো কভার ছবি' : 'Saved cover')}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={(e) => handleDeleteHistoryItem(item, e)}
                              aria-label={isBn ? 'মুছে ফেলুন' : 'Delete saved cover'}
                              className="absolute top-1.5 left-1.5 w-7 h-7 rounded-lg bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                            >
                              {isDeleting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {isSelected && (
                              <div className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#E52E2E] text-white flex items-center justify-center shadow-md">
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </div>
                            )}
                          </div>
                          <div className="px-2.5 py-2 bg-white dark:bg-slate-800/95">
                            <div className="text-[11px] font-extrabold text-slate-900 dark:text-white truncate">
                              {item.label || (item.sourceType === 'gif' ? 'GIF' : isBn ? 'কভার ছবি' : 'Cover Photo')}
                            </div>
                            <div className="flex items-center justify-between gap-1 mt-0.5 text-[10px]">
                              <span className="text-slate-500 dark:text-slate-400 truncate">
                                {formatHistoryDate(item.createdAt, isBn)}
                              </span>
                              <span className={`font-bold shrink-0 ${isLiveNow ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#E52E2E] dark:text-rose-400'}`}>
                                {isLiveNow
                                  ? isBn
                                    ? 'সক্রিয়'
                                    : 'Active'
                                  : isBn
                                    ? 'দেখান'
                                    : 'Reuse'}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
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
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isBn ? 'ডিফল্ট ছবি' : 'Reset Default'}</span>
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-slate-200/75 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={isSaving || isProcessing || (previewStatus === 'error' && !isDefaultPreview)}
              onClick={handleSaveClick}
              className="min-h-[42px] px-5 rounded-xl bg-[#E52E2E] hover:bg-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-md shadow-rose-600/20 transition-all active:scale-[0.98] cursor-pointer"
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
