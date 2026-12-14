import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Droplets,
  Eye,
  Film,
  Image as ImageIcon,
  LayoutTemplate,
  Link2,
  Loader2,
  Monitor,
  Palette,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Type,
  Upload
} from 'lucide-react';
import {
  FooterConfig,
  Language,
  LoginTemplateColorOverride,
  LoginTemplateLocaleCopy,
  LoginTemplateStartPage,
  LoginThemeConfig
} from '../types';
import {
  buildColorBackground,
  DEFAULT_LOGIN_COPY_BN,
  DEFAULT_LOGIN_COPY_EN,
  getLoginTemplateMeta,
  LOGIN_COLOR_PRESETS,
  LOGIN_TEMPLATES_META,
  mergeLoginThemeConfig
} from '../data/loginTemplates';
import { LoginPageMode, LoginTemplatesRenderer } from './LoginTemplatesRenderer';
import { compressImage } from '../utils/imageCompressor';
import { sounds } from '../utils/audio';
import { showConfirm, showToast } from '../utils/uiFeedback';
import { useSubViewBack } from '../utils/useSubViewBack';

interface LoginThemeManagerModalProps {
  isOpen: boolean;
  lang: Language;
  currentConfig: LoginThemeConfig;
  footerConfig: FooterConfig;
  adminAvatar?: string;
  onClose: () => void;
  onSave: (nextConfig: LoginThemeConfig) => Promise<void>;
  onSubViewChange?: (isSubView: boolean) => void;
}

const MAX_GIF_DATA_URL_CHARS = 780000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

type CopyFieldDef = {
  key: keyof LoginTemplateLocaleCopy;
  labelBn: string;
  labelEn: string;
  multiline?: boolean;
};

const COPY_GROUPS: { titleBn: string; titleEn: string; fields: CopyFieldDef[] }[] = [
  {
    titleBn: 'ব্র্যান্ড ও সাধারণ লেখা',
    titleEn: 'Brand & Portal Copy',
    fields: [
      { key: 'brandTitle', labelBn: 'প্রতিষ্ঠানের নাম', labelEn: 'Brand Title' },
      { key: 'brandSubtitle', labelBn: 'স্লোগান / সাব-টাইটেল', labelEn: 'Brand Subtitle' },
      { key: 'portalBadge', labelBn: 'টপ পোর্টাল ব্যাজ', labelEn: 'Top Portal Badge' },
      { key: 'visitorBtn', labelBn: 'ভিজিটর বাটন লেখা', labelEn: 'Visitor Mode Button' },
      { key: 'noticeTag', labelBn: 'নোটিশ ট্যাগ', labelEn: 'Notice Tag' },
      { key: 'noticeText', labelBn: 'জরুরি নোটিশ লেখা', labelEn: 'Emergency Notice Text', multiline: true },
      { key: 'sidebarTagline', labelBn: 'ডেস্কটপ সাইডবার ট্যাগলাইন', labelEn: 'Desktop Sidebar Tagline' },
      { key: 'featureOne', labelBn: 'ডেস্কটপ ফিচার ১', labelEn: 'Desktop Feature 1' },
      { key: 'featureTwo', labelBn: 'ডেস্কটপ ফিচার ২', labelEn: 'Desktop Feature 2' },
      { key: 'copyright', labelBn: 'কপিরাইট লাইন', labelEn: 'Copyright Text' }
    ]
  },
  {
    titleBn: 'Welcome Page (প্রথম পেইজ)',
    titleEn: 'Welcome Page Copy',
    fields: [
      { key: 'welcomeBadge', labelBn: 'স্বাগতম ব্যাজ', labelEn: 'Welcome Badge' },
      { key: 'welcomeTitle', labelBn: 'স্বাগতম হেডলাইন', labelEn: 'Welcome Headline' },
      { key: 'welcomeSubtitle', labelBn: 'স্বাগতম বিবরণ', labelEn: 'Welcome Subtitle', multiline: true },
      { key: 'welcomeLoginBtn', labelBn: 'লগইন বাটন লেখা', labelEn: 'Login Button Label' },
      { key: 'welcomeRegisterBtn', labelBn: 'রেজিস্ট্রেশন বাটন লেখা', labelEn: 'Register Button Label' }
    ]
  },
  {
    titleBn: 'Login Page (লগইন পেইজ)',
    titleEn: 'Login Page Copy',
    fields: [
      { key: 'loginTitle', labelBn: 'লগইন হেডলাইন', labelEn: 'Login Headline' },
      { key: 'loginSubtitle', labelBn: 'লগইন সাব-টাইটেল', labelEn: 'Login Subtitle' },
      { key: 'phoneLabel', labelBn: 'মোবাইল/আইডি লেবেল', labelEn: 'Phone / ID Label' },
      { key: 'phonePlaceholder', labelBn: 'মোবাইল প্লেসহোল্ডার', labelEn: 'Phone Placeholder' },
      { key: 'pinLabel', labelBn: 'পিন নম্বর লেবেল', labelEn: 'PIN Label' },
      { key: 'loginBtn', labelBn: 'সাবমিট বাটন লেখা', labelEn: 'Login Submit Button' },
      { key: 'resetPinLink', labelBn: 'পিন রিসেট লিংক', labelEn: 'Reset PIN Link' },
      { key: 'noAccountPrompt', labelBn: 'নতুন একাউন্ট প্রশ্ন', labelEn: 'New User Prompt' },
      { key: 'goToRegisterLink', labelBn: 'রেজিস্ট্রেশন লিংক', labelEn: 'Register Link Text' }
    ]
  },
  {
    titleBn: 'Register Page (রেজিস্টার পেইজ)',
    titleEn: 'Register Page Copy',
    fields: [
      { key: 'registerTitle', labelBn: 'রেজিস্টার হেডলাইন', labelEn: 'Register Headline' },
      { key: 'registerSubtitle', labelBn: 'রেজিস্টার সাব-টাইটেল', labelEn: 'Register Subtitle' },
      { key: 'nameLabel', labelBn: 'নাম লেবেল', labelEn: 'Full Name Label' },
      { key: 'namePlaceholder', labelBn: 'নাম প্লেসহোল্ডার', labelEn: 'Name Placeholder' },
      { key: 'regPhoneLabel', labelBn: 'ফোন লেবেল', labelEn: 'Mobile Label' },
      { key: 'regPhonePlaceholder', labelBn: 'ফোন প্লেসহোল্ডার', labelEn: 'Mobile Placeholder' },
      { key: 'setPinLabel', labelBn: 'পিন সেট লেবেল', labelEn: 'Set PIN Label' },
      { key: 'confirmPinLabel', labelBn: 'পিন নিশ্চিত লেবেল', labelEn: 'Confirm PIN Label' },
      { key: 'registerBtn', labelBn: 'একাউন্ট তৈরি বাটন', labelEn: 'Create Account Button' },
      { key: 'hasAccountPrompt', labelBn: 'আগে থেকেই একাউন্ট প্রশ্ন', labelEn: 'Existing Account Prompt' },
      { key: 'goToLoginLink', labelBn: 'লগইন লিংক', labelEn: 'Login Link Text' }
    ]
  }
];

export const LoginThemeManagerModal: React.FC<LoginThemeManagerModalProps> = ({
  isOpen,
  lang,
  currentConfig,
  footerConfig,
  adminAvatar,
  onClose,
  onSave,
  onSubViewChange
}) => {
  const isBn = lang === 'bn';
  const [draft, setDraft] = useState<LoginThemeConfig>(() =>
    mergeLoginThemeConfig(currentConfig)
  );
  const [activeTab, setActiveTab] = useState<'templates' | 'colors' | 'logo' | 'copy'>('templates');
  const [copyLang, setCopyLang] = useState<Language>(lang);
  const [previewPage, setPreviewPage] = useState<LoginPageMode>(() =>
    getLoginTemplateMeta(currentConfig.templateId).defaultStartsWithWelcome
      ? 'welcome'
      : 'login'
  );
  const [previewLang, setPreviewLang] = useState<Language>(lang);
  const [previewDevice, setPreviewDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [logoMethod, setLogoMethod] = useState<'upload' | 'url'>('upload');
  const [logoUrlInput, setLogoUrlInput] = useState('');
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showMobilePreviewModal, setShowMobilePreviewModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useSubViewBack(
    isOpen,
    showMobilePreviewModal ? 1 : 0,
    () => {
      if (showMobilePreviewModal) setShowMobilePreviewModal(false);
    },
    onSubViewChange,
    'loginThemeMgr'
  );

  useEffect(() => {
    if (!isOpen) return;
    const normalized = mergeLoginThemeConfig(currentConfig);
    setDraft(normalized);
    setLogoUrlInput(
      normalized.logoUrl && !normalized.logoUrl.startsWith('data:')
        ? normalized.logoUrl
        : ''
    );
    setLogoMethod(
      normalized.logoUrl && !normalized.logoUrl.startsWith('data:') ? 'url' : 'upload'
    );
    setPreviewPage(
      normalized.startPage === 'welcome'
        ? 'welcome'
        : normalized.startPage === 'login'
        ? 'login'
        : getLoginTemplateMeta(normalized.templateId).defaultStartsWithWelcome
        ? 'welcome'
        : 'login'
    );
    setCopyLang(lang);
    setPreviewLang(lang);
    setIsSaving(false);
  }, [isOpen, currentConfig, lang]);

  if (!isOpen) return null;

  const activeMeta = getLoginTemplateMeta(draft.templateId);
  const activeColorOverride = draft.templateColors?.[draft.templateId];
  const currentLogoPreview = draft.logoUrl.trim() || adminAvatar || '';
  const isGifLogo =
    currentLogoPreview.startsWith('data:image/gif') ||
    /\.gif([?#].*)?$/i.test(currentLogoPreview);

  const handleSelectTemplate = (templateId: LoginThemeConfig['templateId']) => {
    sounds.playTap();
    setDraft((prev) => ({ ...prev, templateId }));
    const meta = getLoginTemplateMeta(templateId);
    if (draft.startPage === 'auto') {
      setPreviewPage(meta.defaultStartsWithWelcome ? 'welcome' : 'login');
    }
  };

  const setActiveTemplateColor = (override: LoginTemplateColorOverride | null) => {
    setDraft((prev) => {
      const nextColors = { ...(prev.templateColors || {}) };
      if (!override) {
        delete nextColors[prev.templateId];
      } else {
        nextColors[prev.templateId] = override;
      }
      return {
        ...prev,
        templateColors: nextColors
      };
    });
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingLogo(true);
    try {
      const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name || '');
      if (isGif) {
        const rawGif = await readFileAsDataUrl(file);
        if (!rawGif || !rawGif.startsWith('data:image/')) {
          showToast(isBn ? 'GIF ফাইল পড়া যায়নি।' : 'Failed to read GIF file.', 'error');
          return;
        }
        if (rawGif.length > MAX_GIF_DATA_URL_CHARS) {
          showToast(
            isBn
              ? 'GIF ফাইলটি বড় (~৫৮০ KB এর বেশি)। ছোট GIF দিন অথবা লিংক ব্যবহার করুন।'
              : 'GIF is too large. Please use a smaller GIF or paste URL.',
            'error'
          );
          return;
        }
        setDraft((prev) => ({ ...prev, logoUrl: rawGif }));
        setLogoUrlInput('');
        sounds.playSuccess();
      } else {
        const compressed = await compressImage(file, 420, 420, 0.88, 220000);
        if (!compressed) {
          showToast(isBn ? 'লোগো প্রসেস করা যায়নি।' : 'Failed to process logo.', 'error');
          return;
        }
        setDraft((prev) => ({ ...prev, logoUrl: compressed }));
        setLogoUrlInput('');
        sounds.playSuccess();
      }
    } catch {
      showToast(isBn ? 'সঠিক ছবি বা GIF নির্বাচন করুন।' : 'Choose a valid image or GIF.', 'error');
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    if (!draft.logoUrl.trim()) return;
    sounds.playTap();
    const ok = await showConfirm({
      title: isBn ? 'কাস্টম লোগো সরাবেন?' : 'Reset Custom Logo?',
      message: isBn
        ? 'কাস্টম লগইন লোগোটি সরিয়ে ডিফল্ট প্রোফাইল/মনোগ্রাম লোগো দেখানো হবে।'
        : 'Remove custom login logo and use default emblem?',
      confirmLabel: isBn ? 'রিসেট করুন' : 'Reset',
      cancelLabel: isBn ? 'থাকুক' : 'Keep',
      destructive: true
    });
    if (!ok) return;
    setDraft((prev) => ({ ...prev, logoUrl: '' }));
    setLogoUrlInput('');
  };

  const handleResetCopy = async () => {
    sounds.playTap();
    const ok = await showConfirm({
      title: isBn ? 'সব লেখা ডিফল্টে ফিরবেন?' : 'Reset All Text to Defaults?',
      message: isBn
        ? 'বাংলা এবং ইংরেজি উভয় ভাষার কাস্টম লেখাগুলো আসল ডিফল্ট লেখায় ফিরে যাবে।'
        : 'All custom Bengali & English copy will revert to factory defaults.',
      confirmLabel: isBn ? 'ডিফল্ট করুন' : 'Reset Text',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      destructive: true
    });
    if (!ok) return;
    setDraft((prev) => ({
      ...prev,
      copy: {
        bn: { ...DEFAULT_LOGIN_COPY_BN },
        en: { ...DEFAULT_LOGIN_COPY_EN }
      }
    }));
    sounds.playSuccess();
  };

  const handleSaveAndApply = async () => {
    sounds.playTap();
    setIsSaving(true);
    try {
      await onSave({
        ...draft,
        updatedAt: new Date().toISOString()
      });
      sounds.playSuccess();
      showToast(
        isBn
          ? 'লগইন ডিজাইন ও লেখা সেভ হয়েছে — চলমান ব্যবহারকারীরা লগআউট হবেন না!'
          : 'Login design saved — active users remain signed in!',
        'success'
      );
      onClose();
    } catch {
      showToast(
        isBn ? 'সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' : 'Failed to save theme.',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const updateLocaleField = (key: keyof LoginTemplateLocaleCopy, value: string) => {
    setDraft((prev) => ({
      ...prev,
      copy: {
        ...prev.copy,
        [copyLang]: {
          ...prev.copy[copyLang],
          [key]: value
        }
      }
    }));
  };

  const renderPreviewPanel = () => (
    <div className="flex flex-col h-full bg-slate-100 dark:bg-slate-900/90 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Preview Toolbar */}
      <div className="p-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl">
          {(['welcome', 'login', 'register'] as LoginPageMode[]).map((pg) => (
            <button
              key={pg}
              type="button"
              onClick={() => setPreviewPage(pg)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                previewPage === pg
                  ? 'bg-[#E52E2E] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {pg === 'welcome' ? 'Welcome' : pg === 'login' ? 'Login' : 'Register'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl">
            <button
              type="button"
              onClick={() => setPreviewLang('bn')}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                previewLang === 'bn' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-500'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setPreviewLang('en')}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                previewLang === 'en' ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-500'
              }`}
            >
              ENG
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl">
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              title="Mobile Frame"
              className={`p-1.5 rounded-lg cursor-pointer ${
                previewDevice === 'mobile' ? 'bg-white dark:bg-slate-700 text-[#E52E2E] shadow-2xs' : 'text-slate-400'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              title="Wide Frame"
              className={`p-1.5 rounded-lg cursor-pointer ${
                previewDevice === 'desktop' ? 'bg-white dark:bg-slate-700 text-[#E52E2E] shadow-2xs' : 'text-slate-400'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Live Preview Stage */}
      <div className="flex-1 overflow-y-auto p-3 flex justify-center items-start">
        <div
          className={`w-full transition-all duration-200 ${
            previewDevice === 'mobile' ? 'max-w-[360px]' : 'max-w-[520px]'
          }`}
        >
          <LoginTemplatesRenderer
            lang={previewLang}
            pageMode={previewPage}
            onChangePageMode={setPreviewPage}
            onLanguageChange={setPreviewLang}
            themeConfig={draft}
            footerConfig={footerConfig}
            fallbackAvatar={adminAvatar}
            accountNumber="01777877207"
            onAccountNumberChange={() => {}}
            pin=""
            onPinChange={() => {}}
            showPin={false}
            onToggleShowPin={() => {}}
            honeypotTrap=""
            onHoneypotChange={() => {}}
            onLoginSubmit={(e) => e.preventDefault()}
            onForceAdminLogin={() => {}}
            canForceAdminLogin={false}
            enrolledBioAccount={null}
            isBiometricBusy={false}
            enableFingerprintOnLogin={true}
            onToggleEnableFingerprint={() => {}}
            onFingerprintLogin={() => {}}
            onRemoveBiometric={() => {}}
            onOpenResetPin={() => {}}
            regName=""
            onRegNameChange={() => {}}
            regPhone=""
            onRegPhoneChange={() => {}}
            regAvatar=""
            onRegAvatarUpload={() => {}}
            regPin=""
            onRegPinChange={() => {}}
            regConfirmPin=""
            onRegConfirmPinChange={() => {}}
            showRegPin={false}
            onToggleShowRegPin={() => {}}
            onRegisterSubmit={(e) => e.preventDefault()}
            onVisitorLogin={() => {}}
            isVisitorModeEnabled={true}
            onFooterAction={() => {}}
            isLoading={false}
            lockoutSec={0}
            previewMode={true}
          />
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[75] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden animate-in fade-in duration-150">
      {/* Full-Screen Top Header */}
      <header className="px-4 sm:px-6 lg:px-8 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            aria-label={isBn ? 'ফিরে যান' : 'Go back'}
            className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-2xs shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="w-10 h-10 rounded-2xl bg-[#E52E2E] text-white hidden sm:flex items-center justify-center shadow-sm shrink-0">
            <Palette className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-lg font-black text-slate-900 dark:text-white truncate">
              {isBn ? 'লগইন পেইজ ডিজাইন ও লোগো নিয়ন্ত্রণ' : 'Login Templates, Logo & Text'}
            </h1>
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
              {isBn
                ? `সক্রিয়: ${activeMeta.titleBn} • সেভ করলে লগইন থাকা ইউজাররা লগআউট হবেন না`
                : `Active: ${activeMeta.titleEn} • Saving updates login screens without signing out users`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMobilePreviewModal(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{isBn ? 'প্রিভিউ' : 'Preview'}</span>
          </button>

          <button
            type="button"
            disabled={isSaving || isProcessingLogo}
            onClick={handleSaveAndApply}
            className="hidden sm:inline-flex px-5 py-2.5 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-black shadow-sm items-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>
              {isSaving
                ? isBn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : isBn
                ? 'সেভ করুন ও সব ডিভাইসে চালু করুন'
                : 'Save & Apply Everywhere'}
            </span>
          </button>
        </div>
      </header>

      {/* Body: Left Controls + Right Desktop Live Preview */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden w-full">
        {/* Left Editor Column */}
        <div className="lg:col-span-7 flex flex-col min-h-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
            {/* Editor Sub-tabs */}
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('templates')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'templates'
                    ? 'bg-[#E52E2E] text-white shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? `${LOGIN_TEMPLATES_META.length}টি ডিজাইন` : `${LOGIN_TEMPLATES_META.length} Themes`}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('colors')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'colors'
                    ? 'bg-[#E52E2E] text-white shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                <Droplets className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'কালার / গ্রেডিয়েন্ট' : 'Colors & Grad'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('logo')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'logo'
                    ? 'bg-[#E52E2E] text-white shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'লোগো / GIF' : 'Logo & Media'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('copy')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'copy'
                    ? 'bg-[#E52E2E] text-white shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'সব লেখা এডিট' : 'Edit Text'}</span>
              </button>
            </div>

            {/* Scrollable Editor Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {activeTab === 'templates' && (
                <>
                  {/* Start Page & Bar Settings */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
                        {isBn ? 'প্রথমে কোন পেইজ খুলবে? (Start Screen)' : 'Initial Screen on Open'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('colors')}
                        className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#E52E2E] bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 rounded-full border border-rose-200 dark:border-rose-800 cursor-pointer"
                      >
                        <Droplets className="w-3 h-3" />
                        <span>{isBn ? 'এই ডিজাইনের কালার/গ্রেডিয়েন্ট বদলান' : 'Customize Theme Colors'}</span>
                      </button>
                    </div>
                    <div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'auto', bn: 'অটো (স্মার্ট)', en: 'Auto Smart' },
                            { id: 'welcome', bn: 'Welcome আগে', en: 'Welcome First' },
                            { id: 'login', bn: 'Login আগে', en: 'Login First' }
                          ] as { id: LoginTemplateStartPage; bn: string; en: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setDraft((prev) => ({ ...prev, startPage: opt.id }));
                              if (opt.id === 'welcome') setPreviewPage('welcome');
                              else if (opt.id === 'login') setPreviewPage('login');
                              else {
                                setPreviewPage(
                                  activeMeta.defaultStartsWithWelcome ? 'welcome' : 'login'
                                );
                              }
                            }}
                            className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                              draft.startPage === opt.id
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {isBn ? opt.bn : opt.en}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          {isBn ? 'ফুটার স্টোর/অফার/হেল্প দেখান' : 'Show Footer Links'}
                        </span>
                        <input
                          type="checkbox"
                          checked={draft.showFooterLinks}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, showFooterLinks: e.target.checked }))
                          }
                          className="w-4 h-4 accent-[#E52E2E] cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          {isBn ? 'নিচে জরুরি নোটিশ দেখান' : 'Show Emergency Notice'}
                        </span>
                        <input
                          type="checkbox"
                          checked={draft.showNoticeBar}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, showNoticeBar: e.target.checked }))
                          }
                          className="w-4 h-4 accent-[#E52E2E] cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>

                  {/* 19 Template Picker Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {LOGIN_TEMPLATES_META.map((tpl, idx) => {
                      const isSelected = draft.templateId === tpl.id;
                      const customClr = draft.templateColors?.[tpl.id];
                      const swatchBg = customClr
                        ? buildColorBackground(customClr)
                        : `linear-gradient(135deg, ${tpl.primaryColor}, ${tpl.secondaryColor})`;

                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl.id)}
                          className={`p-3 rounded-2xl border-2 text-left transition-all relative flex items-start gap-3 cursor-pointer ${
                            isSelected
                              ? 'border-[#E52E2E] bg-rose-50/70 dark:bg-rose-950/30 shadow-md'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                          }`}
                        >
                          {/* Hardware Backdrop Photo or Color Swatch Badge */}
                          <div
                            style={{ background: swatchBg }}
                            className="w-14 h-16 rounded-xl shrink-0 shadow-sm border border-white/40 flex flex-col items-center justify-center text-white relative overflow-hidden"
                          >
                            {tpl.backgroundImage && (
                              <img
                                src={tpl.backgroundImage}
                                alt=""
                                className="absolute inset-0 w-full h-full object-cover opacity-80"
                              />
                            )}
                            <div className="relative z-10 flex flex-col items-center justify-center w-full h-full bg-black/25 px-1">
                              <span className="text-[10px] font-black drop-shadow-xs">#{idx + 1}</span>
                              <div
                                style={{ backgroundColor: customClr ? customClr.primary : tpl.surfaceColor }}
                                className="w-8 h-2.5 rounded-sm mt-1 border border-white/50 shadow-2xs"
                              />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1 flex-wrap">
                              <span
                                className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                                  tpl.hasAnimatedBackdrop
                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {isBn ? tpl.tagBn : tpl.tagEn}
                              </span>
                              {isSelected && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-[#E52E2E]">
                                  <Check className="w-3.5 h-3.5" />
                                  {isBn ? 'সিলেক্টেড' : 'Active'}
                                </span>
                              )}
                            </div>
                            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white mt-1 leading-snug">
                              {isBn ? tpl.titleBn : tpl.titleEn}
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                              {isBn ? tpl.subtitleBn : tpl.subtitleEn}
                            </p>
                            {customClr && (
                              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                                <span
                                  style={{ background: buildColorBackground(customClr) }}
                                  className="w-3 h-3 rounded-full border border-white shadow-2xs"
                                />
                                <span>
                                  {customClr.mode === 'gradient'
                                    ? isBn ? 'কাস্টম গ্রেডিয়েন্ট' : 'Custom Gradient'
                                    : isBn ? 'কাস্টম সলিড' : 'Custom Solid'}
                                </span>
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {activeTab === 'colors' && (
                <div className="space-y-4">
                  {/* Active Template Header */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        style={{
                          background: activeColorOverride
                            ? buildColorBackground(activeColorOverride)
                            : `linear-gradient(135deg, ${activeMeta.primaryColor}, ${activeMeta.secondaryColor})`
                        }}
                        className="w-10 h-10 rounded-xl shadow-sm border border-white/40 shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {isBn ? 'নির্বাচিত টেমপ্লেট' : 'Editing Template Colors'}
                        </span>
                        <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                          {isBn ? activeMeta.titleBn : activeMeta.titleEn}
                        </h4>
                      </div>
                    </div>

                    {activeColorOverride && (
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          setActiveTemplateColor(null);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{isBn ? 'ডিফল্টে ফিরুন' : 'Reset Default'}</span>
                      </button>
                    )}
                  </div>

                  {/* Mode Selector: Default | Solid | Gradient */}
                  <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
                      {isBn ? 'কালার ধরন নির্বাচন করুন' : 'Select Color Style'}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          setActiveTemplateColor(null);
                        }}
                        className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          !activeColorOverride
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isBn ? 'ডিফল্ট' : 'Default'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          setActiveTemplateColor({
                            mode: 'solid',
                            primary: activeColorOverride?.primary || activeMeta.primaryColor,
                            secondary: activeColorOverride?.secondary || activeMeta.secondaryColor,
                            gradientAngle: activeColorOverride?.gradientAngle ?? 135
                          });
                        }}
                        className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          activeColorOverride?.mode === 'solid'
                            ? 'bg-[#E52E2E] text-white border-[#E52E2E] shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isBn ? 'সলিড কালার' : 'Solid Color'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          setActiveTemplateColor({
                            mode: 'gradient',
                            primary: activeColorOverride?.primary || activeMeta.primaryColor,
                            secondary: activeColorOverride?.secondary || activeMeta.secondaryColor,
                            gradientAngle: activeColorOverride?.gradientAngle ?? 135
                          });
                        }}
                        className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          activeColorOverride?.mode === 'gradient'
                            ? 'bg-[#E52E2E] text-white border-[#E52E2E] shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isBn ? 'গ্রেডিয়েন্ট' : 'Gradient'}
                      </button>
                    </div>

                    {/* Custom Color Inputs */}
                    {activeColorOverride && (
                      <div className="pt-2 space-y-3 border-t border-slate-100 dark:border-slate-800">
                        <div className={`grid gap-3 ${activeColorOverride.mode === 'gradient' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                            <div>
                              <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                {activeColorOverride.mode === 'gradient'
                                  ? isBn ? 'প্রথম কালার' : 'Start Color'
                                  : isBn ? 'মূল সলিড কালার' : 'Primary Solid Color'}
                              </span>
                              <span className="text-[10px] font-mono text-slate-500">
                                {activeColorOverride.primary}
                              </span>
                            </div>
                            <input
                              type="color"
                              value={activeColorOverride.primary}
                              onChange={(e) =>
                                setActiveTemplateColor({
                                  ...activeColorOverride,
                                  primary: e.target.value.toUpperCase()
                                })
                              }
                              className="w-11 h-9 rounded-lg border border-slate-300 cursor-pointer bg-transparent"
                            />
                          </div>

                          {activeColorOverride.mode === 'gradient' && (
                            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                              <div>
                                <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                  {isBn ? 'দ্বিতীয় কালার' : 'End Color'}
                                </span>
                                <span className="text-[10px] font-mono text-slate-500">
                                  {activeColorOverride.secondary}
                                </span>
                              </div>
                              <input
                                type="color"
                                value={activeColorOverride.secondary}
                                onChange={(e) =>
                                  setActiveTemplateColor({
                                    ...activeColorOverride,
                                    secondary: e.target.value.toUpperCase()
                                  })
                                }
                                className="w-11 h-9 rounded-lg border border-slate-300 cursor-pointer bg-transparent"
                              />
                            </div>
                          )}
                        </div>

                        {/* Gradient Angle Selector */}
                        {activeColorOverride.mode === 'gradient' && (
                          <div>
                            <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                              {isBn ? 'গ্রেডিয়েন্ট দিক (Direction)' : 'Gradient Direction'}
                            </span>
                            <div className="grid grid-cols-5 gap-1.5">
                              {[
                                { angle: 135, label: '↘ 135°' },
                                { angle: 90, label: '→ 90°' },
                                { angle: 180, label: '↓ 180°' },
                                { angle: 45, label: '↗ 45°' },
                                { angle: 0, label: '↑ 0°' }
                              ].map((dir) => (
                                <button
                                  key={dir.angle}
                                  type="button"
                                  onClick={() =>
                                    setActiveTemplateColor({
                                      ...activeColorOverride,
                                      gradientAngle: dir.angle
                                    })
                                  }
                                  className={`py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                                    (activeColorOverride.gradientAngle ?? 135) === dir.angle
                                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  {dir.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Quick One-Tap Presets */}
                  <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
                      {isBn ? 'রেডিমেড সলিড ও গ্রেডিয়েন্ট প্রিসেট (ট্যাপ করুন)' : 'Quick Solid & Gradient Presets'}
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {LOGIN_COLOR_PRESETS.map((preset) => {
                        const isMatched =
                          activeColorOverride &&
                          activeColorOverride.mode === preset.mode &&
                          activeColorOverride.primary === preset.primary &&
                          (preset.mode === 'solid' || activeColorOverride.secondary === preset.secondary);

                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              sounds.playTap();
                              setActiveTemplateColor({
                                mode: preset.mode,
                                primary: preset.primary,
                                secondary: preset.secondary,
                                gradientAngle: preset.gradientAngle
                              });
                            }}
                            className={`p-2 rounded-xl border text-left flex items-center gap-2 transition-all cursor-pointer ${
                              isMatched
                                ? 'border-[#E52E2E] bg-rose-50/70 dark:bg-rose-950/30 shadow-xs'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 hover:border-slate-300'
                            }`}
                          >
                            <span
                              style={{
                                background:
                                  preset.mode === 'solid'
                                    ? preset.primary
                                    : `linear-gradient(${preset.gradientAngle}deg, ${preset.primary}, ${preset.secondary})`
                              }}
                              className="w-7 h-7 rounded-lg shrink-0 border border-white/60 shadow-2xs"
                            />
                            <div className="min-w-0">
                              <span className="block text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                {isBn ? preset.labelBn : preset.labelEn}
                              </span>
                              <span className="block text-[9px] font-semibold uppercase text-slate-400">
                                {preset.mode === 'gradient'
                                  ? isBn ? 'গ্রেডিয়েন্ট' : 'Gradient'
                                  : isBn ? 'সলিড' : 'Solid'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'logo' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-4">
                    <div className="w-18 h-18 rounded-full bg-white border-2 border-rose-200 shadow-md flex items-center justify-center overflow-hidden shrink-0">
                      {currentLogoPreview ? (
                        <img src={currentLogoPreview} alt="Logo Preview" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-2xl font-black text-[#E52E2E]">{isBn ? 'প্র' : 'P'}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-sm font-black text-slate-900 dark:text-white">
                          {isBn ? 'বর্তমান লগইন লোগো' : 'Current Login Logo'}
                        </h4>
                        {isGifLogo && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                            <Film className="w-3 h-3" /> GIF
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {draft.logoUrl.trim()
                          ? isBn
                            ? 'কাস্টম লোগো সেট করা আছে (সব টেমপ্লেটে দেখাবে)'
                            : 'Custom logo active across all templates'
                          : isBn
                          ? 'এখন ডিফল্ট লোগো চলছে — চাইলে ছবি বা অ্যানিমেটেড GIF দিন'
                          : 'Using default logo — upload any PNG/JPG/WebP or GIF'}
                      </p>
                      {draft.logoUrl.trim() && (
                        <button
                          type="button"
                          onClick={handleResetLogo}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{isBn ? 'কাস্টম লোগো সরান' : 'Remove Custom Logo'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Upload / URL toggle */}
                  <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setLogoMethod('upload')}
                      className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        logoMethod === 'upload'
                          ? 'bg-white dark:bg-slate-900 text-[#E52E2E] shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ডিভাইস থেকে আপলোড' : 'Upload from Device'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogoMethod('url')}
                      className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        logoMethod === 'url'
                          ? 'bg-white dark:bg-slate-900 text-[#E52E2E] shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ছবির লিংক (URL)' : 'Image / GIF URL'}</span>
                    </button>
                  </div>

                  {logoMethod === 'upload' ? (
                    <div className="p-5 rounded-2xl border-2 border-dashed border-rose-300 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/15 text-center space-y-2.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isProcessingLogo}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer"
                      >
                        {isProcessingLogo ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Sparkles className="w-4 h-4" />
                        )}
                        <span>
                          {isProcessingLogo
                            ? isBn
                              ? 'লোগো প্রসেস হচ্ছে...'
                              : 'Processing...'
                            : isBn
                            ? 'লোগো / GIF সিলেক্ট করুন'
                            : 'Select Logo / GIF'}
                        </span>
                      </button>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isBn
                          ? 'JPG, PNG, WebP এবং অ্যানিমেটেড GIF সাপোর্ট করে (বর্গাকার লোগো সবচেয়ে সুন্দর দেখায়)'
                          : 'Supports JPG, PNG, WebP, and animated GIF'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        {isBn ? 'লোগো ছবির লিংক দিন (https://...)' : 'Paste Logo Image URL'}
                      </label>
                      <input
                        type="url"
                        value={logoUrlInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLogoUrlInput(val);
                          if (/^(https?:\/\/|data:image\/)/i.test(val.trim())) {
                            setDraft((prev) => ({ ...prev, logoUrl: val.trim() }));
                          } else if (!val.trim()) {
                            setDraft((prev) => ({ ...prev, logoUrl: '' }));
                          }
                        }}
                        placeholder="https://example.com/logo.png"
                        className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none focus:border-[#E52E2E]"
                      />
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'copy' && (
                <div className="space-y-4">
                  {/* Language Selector & Reset */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCopyLang('bn');
                          setPreviewLang('bn');
                        }}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                          copyLang === 'bn'
                            ? 'bg-[#E52E2E] text-white shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        বাংলা লেখা (BN)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCopyLang('en');
                          setPreviewLang('en');
                        }}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                          copyLang === 'en'
                            ? 'bg-[#E52E2E] text-white shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        English Text (EN)
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleResetCopy}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ডিফল্ট লেখা' : 'Reset Text'}</span>
                    </button>
                  </div>

                  {/* Copy Fields by Group */}
                  {COPY_GROUPS.map((group) => (
                    <div
                      key={group.titleEn}
                      className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                    >
                      <h4 className="text-xs font-black text-[#E52E2E] uppercase tracking-wider">
                        {isBn ? group.titleBn : group.titleEn}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {group.fields.map((field) => (
                          <div key={field.key} className={field.multiline ? 'sm:col-span-2' : ''}>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                              {isBn ? field.labelBn : field.labelEn}
                            </label>
                            {field.multiline ? (
                              <textarea
                                rows={2}
                                value={draft.copy[copyLang][field.key]}
                                onChange={(e) => updateLocaleField(field.key, e.target.value)}
                                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#E52E2E]"
                              />
                            ) : (
                              <input
                                type="text"
                                value={draft.copy[copyLang][field.key]}
                                onChange={(e) => updateLocaleField(field.key, e.target.value)}
                                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#E52E2E]"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Live Preview Column (Desktop) */}
          <div className="hidden lg:flex lg:col-span-5 p-4 flex-col min-h-0 bg-slate-50/70 dark:bg-slate-900/40">
            {renderPreviewPanel()}
          </div>
        </div>

      {/* Mobile Footer Save Bar (Desktop uses top header Save CTA, keeping mobile thumb bar) */}
      <div className="sm:hidden px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 cursor-pointer"
        >
          {isBn ? 'ফিরে যান' : 'Back'}
        </button>

        <button
          type="button"
          disabled={isSaving || isProcessingLogo}
          onClick={handleSaveAndApply}
          className="flex-1 justify-center px-5 py-2.5 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-black shadow-md flex items-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
        >
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>
            {isSaving
              ? isBn
                ? 'সংরক্ষণ হচ্ছে...'
                : 'Saving...'
              : isBn
              ? 'সেভ করুন ও চালু করুন'
              : 'Save & Apply'}
          </span>
        </button>
      </div>

      {/* Mobile Fullscreen Live Preview Overlay */}
      {showMobilePreviewModal && (
        <div className="fixed inset-0 z-60 bg-slate-950/85 backdrop-blur-xs p-3 flex flex-col lg:hidden">
          <div className="flex items-center justify-between mb-2 text-white">
            <span className="text-xs font-black">
              {isBn ? 'লাইভ প্রিভিউ (Welcome / Login / Register)' : 'Live Preview'}
            </span>
            <button
              type="button"
              onClick={() => setShowMobilePreviewModal(false)}
              className="px-3 py-1 rounded-full bg-white/15 text-white text-xs font-bold cursor-pointer"
            >
              {isBn ? 'বন্ধ করুন' : 'Close'}
            </button>
          </div>
          <div className="flex-1 min-h-0">{renderPreviewPanel()}</div>
        </div>
      )}
    </div>
  );
};
