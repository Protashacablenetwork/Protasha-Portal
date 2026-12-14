import React from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Fingerprint,
  Gauge,
  Headphones,
  KeyRound,
  Lock,
  LogIn,
  Router,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
  User,
  UserPlus,
  Users,
  Wifi
} from 'lucide-react';
import {
  FooterConfig,
  Language,
  LoginTemplateColorOverride,
  LoginTemplateId,
  LoginThemeConfig
} from '../types';
import {
  buildColorBackground,
  darkenHex,
  getLoginTemplateMeta,
  hexToRgba
} from '../data/loginTemplates';
import { sounds } from '../utils/audio';

export type LoginPageMode = 'welcome' | 'login' | 'register';

export interface LoginTemplateRendererProps {
  lang: Language;
  pageMode: LoginPageMode;
  onChangePageMode: (next: LoginPageMode) => void;
  onLanguageChange: (lang: Language) => void;
  themeConfig: LoginThemeConfig;
  footerConfig: FooterConfig;
  fallbackAvatar?: string;
  // Login state
  accountNumber: string;
  onAccountNumberChange: (val: string) => void;
  pin: string;
  onPinChange: (val: string) => void;
  showPin: boolean;
  onToggleShowPin: () => void;
  pinInputRef?: React.RefObject<HTMLInputElement | null>;
  honeypotTrap: string;
  onHoneypotChange: (val: string) => void;
  onLoginSubmit: (e: React.FormEvent) => void;
  onForceAdminLogin: () => void;
  canForceAdminLogin: boolean;
  // Biometric
  enrolledBioAccount: { accountId: string } | null;
  isBiometricBusy: boolean;
  enableFingerprintOnLogin: boolean;
  onToggleEnableFingerprint: (checked: boolean) => void;
  onFingerprintLogin: () => void;
  onRemoveBiometric: () => void;
  onOpenResetPin: () => void;
  // Register state
  regName: string;
  onRegNameChange: (val: string) => void;
  regPhone: string;
  onRegPhoneChange: (val: string) => void;
  regAvatar: string;
  onRegAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  regPin: string;
  onRegPinChange: (val: string) => void;
  regConfirmPin: string;
  onRegConfirmPinChange: (val: string) => void;
  showRegPin: boolean;
  onToggleShowRegPin: () => void;
  onRegisterSubmit: (e: React.FormEvent) => void;
  // Visitor & Footer & Feedback
  onVisitorLogin: () => void;
  isVisitorModeEnabled: boolean;
  onFooterAction: (kind: 'store' | 'offer' | 'help', url: string) => void;
  isLoading: boolean;
  lockoutSec: number;
  sessionNotice?: string;
  errorMsg?: string;
  bioNotice?: string;
  successMsg?: string;
  previewMode?: boolean;
}

const PORTAL_SHOWCASE_ART =
  '/assets/aistudio/file_00000000110082119fc6a3fcf8daa81d_9ec45f02.png';

/**
 * Seated coral minimalist illustration inspired by the warm orange mockup
 */
const CoralSeatedIllustration: React.FC = () => (
  <svg
    viewBox="0 0 240 165"
    className="w-44 h-32 mx-auto select-none"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <circle cx="145" cy="70" r="56" fill="#FFF0E8" />
    <line x1="20" y1="152" x2="220" y2="152" stroke="#CBD5E1" strokeWidth="1.5" />
    {/* Plant */}
    <path d="M182 126H198L195 152H185L182 126Z" fill="#475569" />
    <path d="M190 126V92" stroke="#475569" strokeWidth="1.5" />
    <ellipse cx="182" cy="96" rx="7" ry="10" transform="rotate(-24 182 96)" fill="#FB7144" />
    <ellipse cx="199" cy="100" rx="6" ry="9" transform="rotate(24 199 100)" fill="#F15A24" />
    <ellipse cx="190" cy="84" rx="5.5" ry="8" fill="#FDBA74" />
    {/* Chair */}
    <path d="M52 72H76L72 112H55L52 72Z" stroke="#94A3B8" strokeWidth="1.5" fill="#FFFFFF" />
    <line x1="60" y1="112" x2="54" y2="152" stroke="#94A3B8" strokeWidth="1.5" />
    <line x1="100" y1="112" x2="108" y2="152" stroke="#94A3B8" strokeWidth="1.5" />
    {/* Person */}
    <path d="M74 96H118C124 96 128 100 130 107L143 147H128L116 112H74V96Z" fill="#1E293B" />
    <path d="M98 110L86 147H99L112 110H98Z" fill="#0F172A" />
    <path d="M75 56C65 58 60 68 62 84L65 96H105L108 70C106 60 98 55 88 55L75 56Z" fill="#F15A24" />
    {/* Laptop */}
    <path d="M114 96H145L154 73H124L114 96Z" fill="#475569" />
    <circle cx="136" cy="84" r="3" fill="#FFFFFF" />
    {/* Head & Mug */}
    <circle cx="88" cy="40" r="10" fill="#FDBA74" />
    <path d="M80 35C82 28 95 27 97 34C95 36 86 35 80 35Z" fill="#0F172A" />
    <rect x="97" y="75" width="9" height="10" rx="1.5" fill="#FFFFFF" stroke="#F15A24" strokeWidth="1.2" />
  </svg>
);

/**
 * Blush friendly character crest SVG inspired by reference #7
 */
const BlushHeroCrest: React.FC<{ isDark?: boolean }> = () => (
  <svg
    viewBox="0 0 140 120"
    className="w-28 h-24 mx-auto select-none"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <circle cx="70" cy="60" r="52" fill="#FFE4E8" />
    <circle cx="70" cy="60" r="41" fill="#FFF5F7" />
    <path d="M40 94C42 78 54 72 70 72C86 72 98 78 100 94" fill="#EE0000" />
    <circle cx="70" cy="52" r="16" fill="#FDBA74" />
    <path d="M54 50C54 37 64 32 74 33C82 34 86 41 86 50C81 45 64 43 54 50Z" fill="#1E293B" />
    <circle cx="65" cy="53" r="1.8" fill="#1E293B" />
    <circle cx="75" cy="53" r="1.8" fill="#1E293B" />
    <path d="M66 59C68 61.5 72 61.5 74 59" stroke="#9A3412" strokeWidth="1.8" strokeLinecap="round" />
    <rect x="88" y="49" width="16" height="26" rx="4" fill="#1E293B" />
    <rect x="90" y="53" width="12" height="17" rx="2" fill="#38BDF8" />
    <circle cx="108" cy="30" r="7" fill="#EE0000" />
    <path d="M105 30L107.2 32.2L111.5 27.8" stroke="white" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const LoginTemplatesRenderer: React.FC<LoginTemplateRendererProps> = ({
  lang,
  pageMode,
  onChangePageMode,
  onLanguageChange,
  themeConfig,
  footerConfig,
  fallbackAvatar,
  accountNumber,
  onAccountNumberChange,
  pin,
  onPinChange,
  showPin,
  onToggleShowPin,
  pinInputRef,
  honeypotTrap,
  onHoneypotChange,
  onLoginSubmit,
  onForceAdminLogin,
  canForceAdminLogin,
  enrolledBioAccount,
  isBiometricBusy,
  enableFingerprintOnLogin,
  onToggleEnableFingerprint,
  onFingerprintLogin,
  onRemoveBiometric,
  onOpenResetPin,
  regName,
  onRegNameChange,
  regPhone,
  onRegPhoneChange,
  regAvatar,
  onRegAvatarUpload,
  regPin,
  onRegPinChange,
  regConfirmPin,
  onRegConfirmPinChange,
  showRegPin,
  onToggleShowRegPin,
  onRegisterSubmit,
  onVisitorLogin,
  isVisitorModeEnabled,
  onFooterAction,
  isLoading,
  lockoutSec,
  sessionNotice,
  errorMsg,
  bioNotice,
  successMsg,
  previewMode = false
}) => {
  const isBn = lang === 'bn';
  const templateId: LoginTemplateId = themeConfig.templateId || 'classic';
  const templateMeta = getLoginTemplateMeta(templateId);
  const copy = isBn ? themeConfig.copy.bn : themeConfig.copy.en;
  const resolvedLogo = (themeConfig.logoUrl || '').trim() || (fallbackAvatar || '').trim();
  const isDarkTheme =
    templateId === 'midnight_glass' ||
    templateId === 'fiber_aurora_router' ||
    templateId === 'midnight_noc_hub';

  const handleNav = (next: LoginPageMode) => {
    if (!previewMode) sounds.playTap();
    onChangePageMode(next);
  };

  // Shared language switcher button
  const renderLanguagePill = (variant: 'light' | 'dark' | 'frosted' = 'light', accentBg = '#E52E2E') => {
    const wrapperCls =
      variant === 'dark'
        ? 'bg-slate-800/90 border-slate-700 text-slate-300'
        : variant === 'frosted'
        ? 'bg-white/20 backdrop-blur-md border-white/30 text-white'
        : 'bg-white/95 dark:bg-slate-800/90 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300';

    return (
      <div className={`inline-flex p-0.5 rounded-full shadow-xs border ${wrapperCls}`}>
        <button
          type="button"
          onClick={() => {
            if (!previewMode) sounds.playTap();
            onLanguageChange('bn');
          }}
          style={lang === 'bn' ? { background: accentBg, color: '#ffffff' } : undefined}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
            lang === 'bn' ? 'shadow-xs' : 'opacity-85 hover:opacity-100'
          }`}
        >
          বাংলা
        </button>
        <button
          type="button"
          onClick={() => {
            if (!previewMode) sounds.playTap();
            onLanguageChange('en');
          }}
          style={lang === 'en' ? { background: accentBg, color: '#ffffff' } : undefined}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
            lang === 'en' ? 'shadow-xs' : 'opacity-85 hover:opacity-100'
          }`}
        >
          ENG
        </button>
      </div>
    );
  };

  // Shared Logo badge renderer (uses admin custom logo or crisp initial monogram)
  const renderBrandLogo = (sizeClass = 'w-14 h-14', accentHex = '#E52E2E', ringClass = '') => (
    <div
      style={
        !resolvedLogo
          ? { background: `linear-gradient(135deg, ${accentHex}, ${accentHex}cc)` }
          : undefined
      }
      className={`${sizeClass} rounded-full p-0.5 shadow-lg flex items-center justify-center overflow-hidden shrink-0 ${ringClass} ${
        resolvedLogo ? 'bg-white' : ''
      }`}
    >
      {resolvedLogo ? (
        <img src={resolvedLogo} alt={copy.brandTitle} className="w-full h-full object-cover rounded-full" />
      ) : (
        <div className="w-full h-full rounded-full bg-white flex items-center justify-center">
          <span style={{ color: accentHex }} className="font-black text-xl leading-none">
            {isBn ? 'প্র' : 'P'}
          </span>
        </div>
      )}
    </div>
  );

  // Shared Feedback alerts
  const renderAlerts = () => (
    <>
      {sessionNotice && !errorMsg && (
        <div className="mb-2.5 p-2.5 rounded-xl text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 text-center">
          {sessionNotice}
        </div>
      )}
      {errorMsg && (
        <div className="mb-2.5 p-2.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 text-center animate-shake">
          <p>{errorMsg}</p>
          {canForceAdminLogin && pageMode === 'login' && (
            <button
              type="button"
              disabled={isLoading || previewMode}
              onClick={onForceAdminLogin}
              className="mt-2 w-full py-2 px-3 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-bold shadow-sm active:scale-[0.98] transition-all cursor-pointer"
            >
              {isLoading
                ? (isBn ? 'লগইন হচ্ছে...' : 'Signing in...')
                : (isBn ? 'আগের ডিভাইস লগআউট করে এখানে লগইন করুন' : 'Sign out other device & Log in here')}
            </button>
          )}
        </div>
      )}
      {bioNotice && !errorMsg && (
        <div className="mb-2.5 p-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-white/95 border border-rose-200 text-center flex items-center justify-center gap-2">
          <Fingerprint className="w-4 h-4 text-[#E52E2E] shrink-0" />
          <span>{bioNotice}</span>
        </div>
      )}
      {successMsg && (
        <div className="mb-2.5 p-2.5 rounded-xl text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 text-center flex items-center justify-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
    </>
  );

  // Shared Visitor Mode CTA
  const renderVisitorButton = (darkMode = false, accentHex = '#E52E2E') => (
    <button
      type="button"
      onClick={previewMode ? undefined : onVisitorLogin}
      className={`w-full py-2.5 px-3 rounded-2xl border shadow-2xs flex items-center justify-center gap-2 text-xs font-bold active:scale-[0.98] transition-all cursor-pointer ${
        darkMode
          ? 'bg-slate-800/80 hover:bg-slate-800 text-slate-200 border-slate-700'
          : isVisitorModeEnabled
          ? 'bg-white/95 hover:bg-slate-50 text-slate-700 border-slate-200'
          : 'bg-rose-50/80 hover:bg-rose-100/80 text-slate-700 border-rose-200'
      }`}
    >
      {isVisitorModeEnabled ? (
        <Users style={{ color: accentHex }} className="w-4 h-4 shrink-0" />
      ) : (
        <Lock style={{ color: accentHex }} className="w-4 h-4 shrink-0" />
      )}
      <span className="truncate">{copy.visitorBtn}</span>
      {!isVisitorModeEnabled && (
        <span
          style={{ backgroundColor: accentHex }}
          className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full text-white shrink-0"
        >
          {isBn ? 'বন্ধ' : 'OFF'}
        </span>
      )}
    </button>
  );

  // Shared Footer 3 Store/Offer/Help bar
  const renderFooterLinksBar = (darkMode = false, accentHex = '#E52E2E') => {
    if (!themeConfig.showFooterLinks) return null;
    const items = [
      { kind: 'store' as const, cfg: footerConfig.store, fallbackIcon: '📍' },
      { kind: 'offer' as const, cfg: footerConfig.offer, fallbackIcon: '🏷️' },
      { kind: 'help' as const, cfg: footerConfig.help, fallbackIcon: '❓' }
    ];
    return (
      <div
        className={`px-4 sm:px-5 py-2 flex items-center justify-around border-t shrink-0 ${
          darkMode
            ? 'border-slate-800 bg-slate-900/60 text-slate-300'
            : 'border-slate-200/60 bg-white/55 backdrop-blur-xs text-slate-700'
        }`}
      >
        {items.map((item) => (
          <button
            key={item.kind}
            type="button"
            onClick={() => {
              if (previewMode) return;
              sounds.playTap();
              onFooterAction(item.kind, item.cfg.url || `#${item.kind}`);
            }}
            className="flex flex-col items-center gap-0.5 group active:scale-95 transition-transform cursor-pointer"
          >
            <div
              style={{ borderColor: accentHex, color: accentHex }}
              className={`w-8 h-8 rounded-full border-2 flex items-center justify-center text-sm shadow-xs group-hover:scale-105 transition-transform ${
                darkMode ? 'bg-slate-800' : 'bg-white'
              }`}
            >
              {item.cfg.icon || item.fallbackIcon}
            </div>
            <span className="text-[10px] font-semibold">
              {isBn ? item.cfg.bn : item.cfg.en}
            </span>
          </button>
        ))}
      </div>
    );
  };

  // Shared Notice Marquee Bar
  const renderNoticeBar = () => {
    if (!themeConfig.showNoticeBar) return null;
    return (
      <div className="bg-amber-500 text-white text-[11px] font-extrabold py-1.5 px-3 overflow-hidden shrink-0 border-t border-amber-600 shadow-inner flex items-center gap-2">
        <span className="bg-amber-700 text-white text-[9px] px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0 font-black">
          {copy.noticeTag}
        </span>
        {React.createElement('marquee' as string, { scrollamount: 5, className: 'flex-1' }, copy.noticeText)}
      </div>
    );
  };

  // Reusable Fingerprint & Reset PIN Row
  const renderBioAndResetRow = (accentHex: string, darkMode = false) => (
    <div className="flex items-center justify-between gap-2 pt-0.5 flex-nowrap">
      <div className="min-w-0 flex items-center gap-1.5">
        {enrolledBioAccount ? (
          <>
            <button
              type="button"
              disabled={isLoading || isBiometricBusy || previewMode}
              onClick={onFingerprintLogin}
              style={{ color: accentHex }}
              className="inline-flex items-center gap-1 text-[11px] font-bold hover:underline active:opacity-80 cursor-pointer truncate"
            >
              <Fingerprint className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isBiometricBusy
                  ? (isBn ? 'যাচাই হচ্ছে...' : 'Verifying...')
                  : (isBn ? 'ফিঙ্গারপ্রিন্ট লগইন' : 'Fingerprint Login')}
              </span>
            </button>
            <button
              type="button"
              onClick={previewMode ? undefined : onRemoveBiometric}
              className="text-[10px] font-semibold text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
            >
              {isBn ? 'বন্ধ' : 'Off'}
            </button>
          </>
        ) : (
          <label
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer select-none min-w-0 ${
              darkMode ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            <input
              type="checkbox"
              checked={enableFingerprintOnLogin}
              onChange={(e) => onToggleEnableFingerprint(e.target.checked)}
              style={{ accentColor: accentHex }}
              className="w-3.5 h-3.5 rounded cursor-pointer shrink-0"
            />
            <span className="truncate">
              {isBn ? 'ফিঙ্গারপ্রিন্ট চালু করুন' : 'Enable Fingerprint'}
            </span>
          </label>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          if (previewMode) return;
          sounds.playTap();
          onOpenResetPin();
        }}
        style={{ color: accentHex }}
        className="inline-flex items-center gap-1 text-[11px] font-extrabold hover:underline active:opacity-80 cursor-pointer shrink-0 whitespace-nowrap"
      >
        <KeyRound className="w-3.5 h-3.5 shrink-0" />
        <span>{copy.resetPinLink}</span>
      </button>
    </div>
  );

  // Reusable Honeypot input
  const renderHoneypot = () => (
    <input
      type="text"
      name="company_website_verify"
      value={honeypotTrap}
      onChange={(e) => onHoneypotChange(e.target.value)}
      tabIndex={-1}
      autoComplete="off"
      aria-hidden="true"
      className="absolute -left-[9999px] w-px h-px opacity-0 pointer-events-none"
    />
  );

  // Theme Palette Config for all 19 templates + Admin Custom Color/Gradient Overrides
  type PaletteCfg = {
    accent: string;
    accentDark: string;
    outerBg: string;
    outerCustomBg?: string;
    cardBg: string;
    inputCls: string;
    iconColor: string;
    buttonBg: string;
    outlineBtnCls: string;
    headerGradient: string;
    isCustomColored: boolean;
  };

  const getBasePalette = (): PaletteCfg => {
    switch (templateId) {
      case 'fiber_aurora_router':
        return {
          accent: '#0EA5E9',
          accentDark: '#1E40AF',
          outerBg: 'bg-[#040B1A]',
          cardBg: 'bg-[#081529]/90 text-white',
          inputCls:
            'bg-slate-900/75 border border-sky-400/30 focus:border-[#0EA5E9] text-white placeholder:text-slate-400 rounded-2xl',
          iconColor: '#38BDF8',
          buttonBg: 'linear-gradient(135deg, #06B6D4, #2563EB)',
          outlineBtnCls: 'bg-white/10 text-sky-200 border border-sky-300/35 hover:bg-white/20',
          headerGradient: 'linear-gradient(135deg, #0284C7 0%, #1E3A8A 65%, #061329 100%)',
          isCustomColored: false
        };
      case 'onu_prism_lounge':
        return {
          accent: '#0284C7',
          accentDark: '#0F766E',
          outerBg: 'bg-[#EEF3F8]',
          cardBg: 'bg-white/95 text-slate-900',
          inputCls:
            'bg-slate-50 border border-slate-200 focus:border-[#0284C7] text-slate-900 rounded-2xl',
          iconColor: '#0284C7',
          buttonBg: 'linear-gradient(135deg, #0284C7, #0F766E)',
          outlineBtnCls: 'bg-white text-[#0284C7] border-2 border-sky-200 hover:bg-sky-50',
          headerGradient: 'linear-gradient(135deg, #0284C7, #0F766E)',
          isCustomColored: false
        };
      case 'crimson_ftth_core':
        return {
          accent: '#E11D48',
          accentDark: '#881337',
          outerBg: 'bg-[#1D0711]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-rose-50/55 border border-rose-200 focus:border-[#E11D48] text-slate-900 rounded-2xl',
          iconColor: '#E11D48',
          buttonBg: 'linear-gradient(135deg, #E11D48, #F59E0B)',
          outlineBtnCls: 'bg-white text-[#E11D48] border-2 border-rose-200 hover:bg-rose-50',
          headerGradient: 'linear-gradient(135deg, #9F1239 0%, #E11D48 55%, #F59E0B 100%)',
          isCustomColored: false
        };
      case 'emerald_gpon_link':
        return {
          accent: '#059669',
          accentDark: '#064E3B',
          outerBg: 'bg-[#03261C]',
          cardBg: 'bg-[#F3FCF8] text-slate-900',
          inputCls:
            'bg-white border border-emerald-200 focus:border-[#059669] text-slate-900 rounded-2xl',
          iconColor: '#059669',
          buttonBg: 'linear-gradient(135deg, #10B981, #047857)',
          outlineBtnCls: 'bg-white/95 text-[#047857] border-2 border-emerald-400 hover:bg-emerald-50',
          headerGradient: 'linear-gradient(135deg, #059669 0%, #065F46 65%, #022C22 100%)',
          isCustomColored: false
        };
      case 'solar_amber_mesh':
        return {
          accent: '#D97706',
          accentDark: '#92400E',
          outerBg: 'bg-[#FFF5E1]',
          cardBg: 'bg-[#FFFDF8] text-slate-900',
          inputCls:
            'bg-white border border-amber-200 focus:border-[#D97706] text-slate-900 rounded-2xl',
          iconColor: '#D97706',
          buttonBg: 'linear-gradient(135deg, #F59E0B, #C2410C)',
          outlineBtnCls: 'bg-white text-[#B45309] border-2 border-amber-300 hover:bg-amber-50',
          headerGradient: 'linear-gradient(135deg, #D97706, #9A3412)',
          isCustomColored: false
        };
      case 'midnight_noc_hub':
        return {
          accent: '#F59E0B',
          accentDark: '#1D4ED8',
          outerBg: 'bg-[#040711]',
          cardBg: 'bg-[#090F1E]/92 text-white',
          inputCls:
            'bg-slate-900/85 border border-slate-700/80 focus:border-[#F59E0B] text-white placeholder:text-slate-400 rounded-2xl',
          iconColor: '#F59E0B',
          buttonBg: 'linear-gradient(135deg, #F59E0B, #2563EB)',
          outlineBtnCls: 'bg-white/10 text-amber-200 border border-amber-400/35 hover:bg-white/20',
          headerGradient: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 65%, #B45309 100%)',
          isCustomColored: false
        };
      case 'sunset_coral':
        return {
          accent: '#F15A24',
          accentDark: '#C2410C',
          outerBg: 'bg-[#FDE2CE]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-[#FFF5EF] border-2 border-[#FED7C3] focus:border-[#F15A24] text-slate-900 rounded-2xl',
          iconColor: '#F15A24',
          buttonBg: 'linear-gradient(135deg, #F15A24, #EA580C)',
          outlineBtnCls: 'bg-white text-slate-900 border-2 border-slate-200 hover:border-[#F15A24]',
          headerGradient: 'linear-gradient(135deg, #FFF5EF, #FFE4D4)',
          isCustomColored: false
        };
      case 'crimson_fitness':
        return {
          accent: '#9D0D27',
          accentDark: '#2A0815',
          outerBg: 'bg-[#2A0815]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-slate-50/70 border-b-2 border-t-0 border-x-0 border-slate-300 focus:border-[#9D0D27] text-slate-900 rounded-t-xl rounded-b-none',
          iconColor: '#9D0D27',
          buttonBg: 'linear-gradient(90deg, #B91C3C, #3B0719)',
          outlineBtnCls: 'bg-white/15 text-white border border-white/45 hover:bg-white/25',
          headerGradient: 'linear-gradient(135deg, #9D0D27 0%, #52091B 58%, #1E0712 100%)',
          isCustomColored: false
        };
      case 'sky_neumorphic':
        return {
          accent: '#0284C7',
          accentDark: '#1D4ED8',
          outerBg: 'bg-[#DCE8F5]',
          cardBg: 'bg-[#EAF2FA] text-slate-800',
          inputCls:
            'bg-[#EAF2FA] border border-white/80 shadow-[inset_3px_3px_7px_#cad8e6,inset_-3px_-3px_7px_#ffffff] focus:border-[#0284C7] text-slate-900 rounded-2xl',
          iconColor: '#0284C7',
          buttonBg: 'linear-gradient(135deg, #38BDF8, #2563EB)',
          outlineBtnCls:
            'bg-[#EAF2FA] text-[#0284C7] border border-white shadow-[5px_5px_12px_#cbd8e6,-5px_-5px_12px_#ffffff]',
          headerGradient: 'linear-gradient(135deg, #38BDF8, #2563EB)',
          isCustomColored: false
        };
      case 'blush_character':
        return {
          accent: '#EE0000',
          accentDark: '#B91C1C',
          outerBg: 'bg-[#FFE5E9]',
          cardBg: 'bg-[#FFF8F9] text-slate-900',
          inputCls:
            'bg-white border border-rose-100 shadow-2xs focus:border-[#EE0000] text-slate-900 rounded-full',
          iconColor: '#EE0000',
          buttonBg: 'linear-gradient(135deg, #FF1A1A, #D60000)',
          outlineBtnCls: 'bg-white text-[#EE0000] border-2 border-[#EE0000]/30 hover:bg-rose-50',
          headerGradient: 'linear-gradient(180deg, #FFE8EC 0%, #FFF8F9 100%)',
          isCustomColored: false
        };
      case 'cyan_wave':
        return {
          accent: '#0EA5E9',
          accentDark: '#0369A1',
          outerBg: 'bg-[#0EA5E9]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-transparent border-b-2 border-t-0 border-x-0 border-sky-200 focus:border-[#0EA5E9] text-slate-900 rounded-none',
          iconColor: '#0EA5E9',
          buttonBg: 'linear-gradient(135deg, #0EA5E9, #0284C7)',
          outlineBtnCls: 'bg-white text-[#0EA5E9] border-2 border-[#0EA5E9] hover:bg-sky-50',
          headerGradient: 'linear-gradient(135deg, #38BDF8, #0284C7)',
          isCustomColored: false
        };
      case 'pcn_telecom_red':
        return {
          accent: '#DC0000',
          accentDark: '#7F1D1D',
          outerBg: 'bg-[#991B1B]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-[#FFF0F2] border border-rose-200 focus:border-[#DC0000] text-slate-900 rounded-full',
          iconColor: '#DC0000',
          buttonBg: 'linear-gradient(135deg, #EF4444, #B91C1C)',
          outlineBtnCls: 'bg-white text-[#DC0000] border-2 border-amber-300 hover:bg-amber-50',
          headerGradient: 'radial-gradient(circle at top, #EF4444 0%, #B91C1C 52%, #7F1D1D 100%)',
          isCustomColored: false
        };
      case 'pcn_portal_showcase':
        return {
          accent: '#DC0000',
          accentDark: '#881337',
          outerBg: 'bg-[#881337]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-[#FFF5F5] border border-rose-200 focus:border-[#DC0000] text-slate-900 rounded-2xl',
          iconColor: '#DC0000',
          buttonBg: 'linear-gradient(135deg, #EF4444, #B91C1C)',
          outlineBtnCls: 'bg-white text-[#DC0000] border-2 border-white hover:bg-rose-50',
          headerGradient: 'linear-gradient(160deg, #DC0000 0%, #991B1B 60%, #500724 100%)',
          isCustomColored: false
        };
      case 'ice_frost_3d':
        return {
          accent: '#2563EB',
          accentDark: '#1E40AF',
          outerBg: 'bg-[#DCE8FF]',
          cardBg: 'bg-[#EDF3FF] text-slate-900',
          inputCls:
            'bg-white/90 border border-blue-100 shadow-[0_6px_18px_rgba(37,99,235,0.08)] focus:border-[#2563EB] text-slate-900 rounded-full',
          iconColor: '#2563EB',
          buttonBg: 'linear-gradient(135deg, #3B82F6, #1D4ED8)',
          outlineBtnCls: 'bg-white/85 text-[#2563EB] border border-blue-200 hover:bg-white',
          headerGradient: 'linear-gradient(135deg, #EFF6FF, #DBEAFE)',
          isCustomColored: false
        };
      case 'emerald_fintech':
        return {
          accent: '#047857',
          accentDark: '#064E3B',
          outerBg: 'bg-[#064E3B]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-[#ECFDF5]/60 border border-emerald-200 focus:border-[#047857] text-slate-900 rounded-2xl',
          iconColor: '#047857',
          buttonBg: 'linear-gradient(135deg, #059669, #065F46)',
          outlineBtnCls: 'bg-white text-[#047857] border-2 border-emerald-500 hover:bg-emerald-50',
          headerGradient: 'linear-gradient(135deg, #059669, #064E3B)',
          isCustomColored: false
        };
      case 'midnight_glass':
        return {
          accent: '#F59E0B',
          accentDark: '#D97706',
          outerBg: 'bg-[#04070E]',
          cardBg: 'bg-[#0B1120] text-white',
          inputCls:
            'bg-slate-800/80 border border-slate-700 focus:border-[#F59E0B] text-white placeholder:text-slate-400 rounded-2xl',
          iconColor: '#F59E0B',
          buttonBg: 'linear-gradient(135deg, #F59E0B, #D97706)',
          outlineBtnCls: 'bg-white/10 text-amber-300 border border-amber-400/35 hover:bg-white/15',
          headerGradient: 'linear-gradient(135deg, #111827, #090D16)',
          isCustomColored: false
        };
      case 'royal_violet_split':
        return {
          accent: '#4338CA',
          accentDark: '#312E81',
          outerBg: 'bg-[#312E81]',
          cardBg: 'bg-white text-slate-900',
          inputCls:
            'bg-[#EEF2FF]/50 border border-indigo-200 focus:border-[#4338CA] text-slate-900 rounded-2xl',
          iconColor: '#4338CA',
          buttonBg: 'linear-gradient(135deg, #4F46E5, #3730A3)',
          outlineBtnCls: 'bg-white text-[#4338CA] border-2 border-indigo-200 hover:bg-indigo-50',
          headerGradient: 'linear-gradient(135deg, #4F46E5, #312E81)',
          isCustomColored: false
        };
      case 'bengal_heritage':
        return {
          accent: '#006A4E',
          accentDark: '#004D38',
          outerBg: 'bg-[#004D38]',
          cardBg: 'bg-[#FAFDFB] text-slate-900',
          inputCls:
            'bg-white border border-emerald-200 focus:border-[#006A4E] text-slate-900 rounded-2xl',
          iconColor: '#006A4E',
          buttonBg: 'linear-gradient(135deg, #006A4E, #004D38)',
          outlineBtnCls: 'bg-white text-[#F42A41] border-2 border-[#F42A41]/40 hover:bg-rose-50',
          headerGradient: 'linear-gradient(135deg, #006A4E 0%, #004D38 70%, #7F1D1D 100%)',
          isCustomColored: false
        };
      case 'classic':
      default:
        return {
          accent: '#E52E2E',
          accentDark: '#991B1B',
          outerBg: 'bg-slate-950/70',
          cardBg: 'bg-white text-slate-900',
          inputCls: 'bg-white border border-slate-200 focus:border-[#E52E2E] text-slate-900 rounded-2xl',
          iconColor: '#E52E2E',
          buttonBg: 'linear-gradient(135deg, var(--brand-primary-dark), var(--brand-primary))',
          outlineBtnCls: 'bg-white text-[#E52E2E] border-2 border-rose-200 hover:bg-rose-50',
          headerGradient: 'linear-gradient(135deg, var(--brand-primary-dark), var(--brand-primary))',
          isCustomColored: false
        };
    }
  };

  const applyColorOverride = (
    base: PaletteCfg,
    override?: LoginTemplateColorOverride
  ): PaletteCfg => {
    if (!override) return base;
    const fillCss = buildColorBackground(override);
    const secondary =
      override.mode === 'gradient' ? override.secondary : darkenHex(override.primary, 0.28);
    const outerCustomBg =
      override.mode === 'gradient'
        ? `linear-gradient(${override.gradientAngle ?? 135}deg, ${hexToRgba(override.primary, 0.92)}, ${hexToRgba(secondary, 0.96)})`
        : isDarkTheme
        ? `linear-gradient(160deg, ${darkenHex(override.primary, 0.72)}, #050811)`
        : `linear-gradient(160deg, ${hexToRgba(override.primary, 0.16)}, ${hexToRgba(override.primary, 0.34)})`;

    return {
      ...base,
      accent: override.primary,
      accentDark: secondary,
      iconColor: override.primary,
      buttonBg: fillCss,
      headerGradient:
        templateId === 'sunset_coral' || templateId === 'blush_character' || templateId === 'ice_frost_3d'
          ? `linear-gradient(135deg, ${hexToRgba(override.primary, 0.14)}, ${hexToRgba(secondary, 0.22)})`
          : fillCss,
      outerCustomBg,
      isCustomColored: true
    };
  };

  const colorOverride = themeConfig.templateColors?.[templateId];
  const palette = applyColorOverride(getBasePalette(), colorOverride);
  const classicAccent = palette.isCustomColored ? palette.accent : '#E52E2E';
  const classicGradient = palette.isCustomColored
    ? palette.buttonBg
    : 'linear-gradient(135deg, var(--brand-primary-dark), var(--brand-primary))';

  // ============================================================================
  // CLASSIC TEMPLATE (Preserves original Protasha 2-column & tabbed design + custom color support)
  // ============================================================================
  if (templateId === 'classic') {
    const outerWrapClass = previewMode
      ? 'w-full rounded-3xl overflow-hidden shadow-xl border border-slate-200 bg-white'
      : 'fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md overflow-y-auto overflow-x-hidden select-none flex flex-col md:items-center md:justify-center p-0 md:p-6';

    const cardWrapClass = previewMode
      ? 'w-full bg-gradient-to-br from-white via-slate-50 to-slate-100 flex flex-col'
      : 'w-full md:max-w-4xl lg:max-w-5xl bg-gradient-to-br from-white via-slate-50 to-slate-100 dark:from-black dark:via-slate-950 dark:to-slate-900 md:rounded-3xl shadow-2xl flex flex-col md:flex-row md:overflow-hidden min-h-[100dvh] md:min-h-[600px] md:my-auto border-0 md:border border-slate-200/70 dark:border-slate-800';

    return (
      <div
        style={
          !previewMode && palette.isCustomColored && palette.outerCustomBg
            ? { background: palette.outerCustomBg }
            : undefined
        }
        className={outerWrapClass}
      >
        <div className={cardWrapClass}>
          {!previewMode && (
            <div
              style={{
                background: classicGradient
              }}
              className="hidden md:flex md:w-5/12 p-8 text-white flex-col justify-between relative overflow-hidden shrink-0"
            >
              <div className="absolute -right-12 -bottom-12 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />
              <div className="relative z-10">
                <div className="flex items-center gap-2 mb-6">
                  <ShieldCheck className="w-6 h-6 text-amber-300" />
                  <span className="text-xs font-extrabold tracking-wider uppercase text-amber-200">
                    {copy.sidebarTagline}
                  </span>
                </div>
                <h2 className="text-2xl lg:text-3xl font-black leading-tight mb-3 tracking-tight">
                  {copy.brandTitle}
                </h2>
                <p className="text-xs font-medium text-white/90 leading-relaxed mb-6">
                  {copy.welcomeSubtitle}
                </p>
                <div className="space-y-3 text-xs font-semibold">
                  <div className="flex items-center gap-2.5 bg-white/10 p-3 rounded-2xl border border-white/15">
                    <Store className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>{copy.featureOne}</span>
                  </div>
                  <div className="flex items-center gap-2.5 bg-white/10 p-3 rounded-2xl border border-white/15">
                    <Tag className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>{copy.featureTwo}</span>
                  </div>
                </div>
              </div>
              <div className="relative z-10 pt-6 border-t border-white/20 text-[11px] text-white/80 font-semibold">
                {copy.copyright}
              </div>
            </div>
          )}

          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between px-4 sm:px-5 pt-3 sm:pt-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                <ShieldCheck style={{ color: classicAccent }} className="w-4 h-4" />
                <span>{copy.portalBadge}</span>
              </div>
              <div className="flex items-center gap-2">
                {renderLanguagePill('light', palette.isCustomColored ? palette.buttonBg : '#E52E2E')}
              </div>
            </div>

            <div className={`px-4 sm:px-5 ${pageMode === 'register' ? 'py-2.5 sm:py-3.5' : 'py-3.5 sm:py-4'} flex-1 flex flex-col justify-between`}>
              <div>
                <div className={`flex items-center gap-3 ${pageMode === 'register' ? 'mb-2.5' : 'mb-3.5'}`}>
                  {renderBrandLogo(pageMode === 'register' ? 'w-11 h-11' : 'w-13 h-13', classicAccent)}
                  <div className="min-w-0">
                    <h1
                      style={{ color: classicAccent }}
                      className={`${pageMode === 'register' ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'} font-black tracking-tight leading-tight truncate`}
                    >
                      {copy.brandTitle}
                    </h1>
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mt-0.5">
                      {copy.brandSubtitle}
                    </p>
                  </div>
                </div>

                {pageMode === 'welcome' ? (
                  <div className="space-y-3.5 py-2">
                    <div
                      style={
                        palette.isCustomColored
                          ? {
                              borderColor: hexToRgba(classicAccent, 0.28),
                              background: `linear-gradient(135deg, ${hexToRgba(classicAccent, 0.08)}, #ffffff)`
                            }
                          : undefined
                      }
                      className="p-4 rounded-2xl bg-gradient-to-br from-rose-50 via-white to-amber-50/70 border border-rose-200/80 shadow-xs"
                    >
                      <span
                        style={
                          palette.isCustomColored
                            ? { backgroundColor: hexToRgba(classicAccent, 0.14), color: classicAccent }
                            : undefined
                        }
                        className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-100 text-[#E52E2E] mb-2"
                      >
                        <Sparkles className="w-3 h-3" />
                        {copy.welcomeBadge}
                      </span>
                      <h2 className="text-xl font-black text-slate-900 leading-snug">{copy.welcomeTitle}</h2>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{copy.welcomeSubtitle}</p>
                    </div>
                    {renderAlerts()}
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleNav('login')}
                        style={{ background: classicGradient }}
                        className="h-12 rounded-2xl font-bold text-sm text-white shadow-md flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>{copy.welcomeLoginBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNav('register')}
                        style={{
                          color: classicAccent,
                          borderColor: hexToRgba(classicAccent, 0.35)
                        }}
                        className="h-12 rounded-2xl font-bold text-sm bg-white border-2 shadow-xs flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>{copy.welcomeRegisterBtn}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className={`grid grid-cols-2 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 ${pageMode === 'register' ? 'mb-2.5' : 'mb-3.5'} border border-slate-300/50 dark:border-slate-700`}>
                      <button
                        type="button"
                        onClick={() => handleNav('login')}
                        style={pageMode === 'login' ? { color: classicAccent } : undefined}
                        className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          pageMode === 'login'
                            ? 'bg-white dark:bg-slate-900 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{copy.welcomeLoginBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNav('register')}
                        style={pageMode === 'register' ? { color: classicAccent } : undefined}
                        className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          pageMode === 'register'
                            ? 'bg-white dark:bg-slate-900 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{copy.goToRegisterLink}</span>
                      </button>
                    </div>

                    {renderAlerts()}

                    {pageMode === 'login' ? (
                      <form onSubmit={onLoginSubmit} className="space-y-3 relative">
                        {renderHoneypot()}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            {copy.phoneLabel}
                          </label>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                              <Smartphone className="w-4 h-4 text-slate-400" />
                            </div>
                            <input
                              type="text"
                              autoComplete="off"
                              value={accountNumber}
                              onChange={(e) => onAccountNumberChange(e.target.value)}
                              placeholder={copy.phonePlaceholder}
                              required
                              className="w-full h-12 pl-10 pr-4 text-sm font-semibold bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-slate-400"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            {copy.pinLabel}
                          </label>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                              <Lock className="w-4 h-4 text-slate-400" />
                            </div>
                            <input
                              ref={pinInputRef}
                              type={showPin ? 'text' : 'password'}
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={8}
                              autoComplete="new-password"
                              value={pin}
                              onChange={(e) => onPinChange(e.target.value)}
                              placeholder="•••••"
                              required
                              className="w-full h-12 pl-10 pr-11 text-center tracking-[0.3em] text-lg font-bold bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-slate-400"
                            />
                            <button
                              type="button"
                              onClick={onToggleShowPin}
                              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-stretch gap-2.5 mt-3">
                          <button
                            type="submit"
                            disabled={isLoading || isBiometricBusy || lockoutSec > 0 || previewMode}
                            style={{
                              background: classicGradient,
                              color: '#ffffff'
                            }}
                            className="flex-1 h-12 rounded-2xl font-bold text-sm flex items-center justify-center transition-all shadow-md hover:opacity-95 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                          >
                            {lockoutSec > 0
                              ? (isBn ? `লক (${lockoutSec} সে.)` : `Locked (${lockoutSec}s)`)
                              : isLoading
                              ? (isBn ? 'যাচাই করা হচ্ছে...' : 'Verifying...')
                              : copy.loginBtn}
                          </button>
                          <button
                            type="button"
                            disabled={isLoading || isBiometricBusy || lockoutSec > 0 || previewMode}
                            onClick={onFingerprintLogin}
                            aria-label={isBn ? 'ফিঙ্গারপ্রিন্ট দিয়ে লগইন' : 'Login with Fingerprint'}
                            style={{ background: classicGradient }}
                            className="w-12 h-12 shrink-0 rounded-2xl text-white shadow-md flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                          >
                            <Fingerprint className={`w-6 h-6 ${isBiometricBusy ? 'animate-pulse' : ''}`} />
                          </button>
                        </div>

                        {renderBioAndResetRow(classicAccent)}
                      </form>
                    ) : (
                      <form onSubmit={onRegisterSubmit} className="space-y-2 relative">
                        {renderHoneypot()}
                        <div className="flex items-center gap-2.5 p-1.5 px-2.5 bg-white/70 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700">
                          <div
                            style={{ borderColor: hexToRgba(classicAccent, 0.55) }}
                            className="relative w-11 h-11 rounded-full bg-slate-100 border-2 flex items-center justify-center overflow-hidden shrink-0"
                          >
                            {regAvatar ? (
                              <img src={regAvatar} alt="Profile" className="w-full h-full object-cover" />
                            ) : (
                              <User className="w-5 h-5 text-slate-400" />
                            )}
                            <label className="absolute inset-0 bg-black/30 hover:bg-black/40 flex items-center justify-center cursor-pointer">
                              <Camera className="w-3.5 h-3.5 text-white" />
                              <input type="file" accept="image/*" onChange={onRegAvatarUpload} className="hidden" />
                            </label>
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                              {isBn ? 'প্রোফাইল ছবি' : 'Profile Photo'}
                            </span>
                            <p className="text-[10px] text-slate-500 truncate">
                              {regAvatar ? (isBn ? '✓ ছবি সিলেক্ট হয়েছে' : '✓ Photo selected') : (isBn ? 'ক্যামেরা বা গ্যালারি থেকে ছবি দিন' : 'Upload photo')}
                            </p>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                            {copy.nameLabel} *
                          </label>
                          <input
                            type="text"
                            value={regName}
                            onChange={(e) => onRegNameChange(e.target.value)}
                            placeholder={copy.namePlaceholder}
                            required
                            className="w-full h-10 px-3 text-xs font-semibold bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-slate-400"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                            {copy.regPhoneLabel} *
                          </label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={regPhone}
                            onChange={(e) => onRegPhoneChange(e.target.value)}
                            placeholder={copy.regPhonePlaceholder}
                            required
                            className="w-full h-10 px-3 text-xs font-semibold bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-slate-400"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                              {copy.setPinLabel} *
                            </label>
                            <div className="relative">
                              <input
                                type={showRegPin ? 'text' : 'password'}
                                inputMode="numeric"
                                pattern="[0-9]*"
                                maxLength={6}
                                value={regPin}
                                onChange={(e) => onRegPinChange(e.target.value)}
                                placeholder="••••"
                                required
                                className="w-full h-10 pl-3 pr-8 text-center tracking-widest text-sm font-bold bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-slate-400"
                              />
                              <button
                                type="button"
                                onClick={onToggleShowRegPin}
                                className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 cursor-pointer"
                              >
                                {showRegPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                              {copy.confirmPinLabel} *
                            </label>
                            <input
                              type={showRegPin ? 'text' : 'password'}
                              inputMode="numeric"
                              pattern="[0-9]*"
                              maxLength={6}
                              value={regConfirmPin}
                              onChange={(e) => onRegConfirmPinChange(e.target.value)}
                              placeholder="••••"
                              required
                              className="w-full h-10 px-3 text-center tracking-widest text-sm font-bold bg-white/95 dark:bg-slate-800/95 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-slate-400"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={isLoading || previewMode}
                          style={palette.isCustomColored ? { background: classicGradient } : undefined}
                          className="w-full h-11 rounded-2xl font-bold text-sm flex items-center justify-center transition-all bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md mt-1.5 cursor-pointer"
                        >
                          {isLoading ? (isBn ? 'অ্যাকাউন্ট তৈরি হচ্ছে...' : 'Creating...') : copy.registerBtn}
                        </button>
                      </form>
                    )}
                  </>
                )}
              </div>

              <div className={`${pageMode === 'register' ? 'mt-2.5 pt-2' : 'mt-3.5 pt-3'} border-t border-slate-200 dark:border-slate-800`}>
                {renderVisitorButton(false, classicAccent)}
              </div>
            </div>

            {renderFooterLinksBar(false, classicAccent)}
            {renderNoticeBar()}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 6 ANIMATED HARDWARE-BACKDROP TEMPLATES (Router, ONU & Optical Fiber Art)
  // ============================================================================
  const isHardwareTemplate =
    templateId === 'fiber_aurora_router' ||
    templateId === 'onu_prism_lounge' ||
    templateId === 'crimson_ftth_core' ||
    templateId === 'emerald_gpon_link' ||
    templateId === 'solar_amber_mesh' ||
    templateId === 'midnight_noc_hub';

  if (isHardwareTemplate) {
    const hwBgImage = templateMeta.backgroundImage;
    const isLightHardware =
      templateId === 'onu_prism_lounge' ||
      templateId === 'crimson_ftth_core' ||
      templateId === 'emerald_gpon_link' ||
      templateId === 'solar_amber_mesh';

    const outerHardwareCls = previewMode
      ? `w-full rounded-3xl overflow-hidden shadow-2xl border relative ${
          isDarkTheme ? 'border-slate-700/70' : 'border-slate-200'
        } ${palette.outerBg}`
      : `fixed inset-0 z-50 ${palette.outerBg} overflow-y-auto overflow-x-hidden select-none flex flex-col md:items-center md:justify-center p-0 md:p-6`;

    const hardwareCardCls = previewMode
      ? `w-full flex flex-col overflow-hidden relative z-10 ${palette.cardBg}`
      : `w-full md:max-w-4xl lg:max-w-5xl md:rounded-[32px] shadow-2xl flex flex-col md:flex-row overflow-hidden min-h-[100dvh] md:min-h-[620px] md:my-auto relative z-10 border-0 md:border ${
          isDarkTheme ? 'border-white/15 backdrop-blur-2xl' : 'border-white/60 backdrop-blur-xl'
        } ${palette.cardBg}`;

    const hardwareHeroBadgeLabel =
      templateId === 'fiber_aurora_router'
        ? isBn ? 'WiFi 6 ফাইবার অরোরা' : 'WiFi 6 Fiber Core'
        : templateId === 'onu_prism_lounge'
        ? isBn ? 'GPON অণু টার্মিনাল' : 'GPON ONU Station'
        : templateId === 'crimson_ftth_core'
        ? isBn ? 'FTTH অপটিক্যাল কোর' : 'FTTH Bridged Link'
        : templateId === 'emerald_gpon_link'
        ? isBn ? 'ফাইবার অণু কানেক্টিভিটি' : 'Optical GPON Link'
        : templateId === 'solar_amber_mesh'
        ? isBn ? 'স্মার্ট মেশ ও ফাইবার' : 'Smart Mesh Fiber'
        : isBn ? 'NOC নেটওয়ার্ক হাব' : 'NOC Control Hub';

    const renderAnimatedBackdropLayer = (compact = false) => (
      <div className="absolute inset-0 overflow-hidden pointer-events-none select-none">
        {hwBgImage && (
          <img
            src={hwBgImage}
            alt={copy.brandTitle}
            className="w-full h-full object-cover login-anim-bg-pan"
          />
        )}
        {/* Luminous kinetic light sweep */}
        <div
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${hexToRgba(palette.accent, 0.28)} 50%, transparent 100%)`
          }}
          className="absolute inset-y-0 w-1/2 login-anim-sweep"
        />
        {/* Ambient color tint + contrast scrim */}
        <div
          style={{
            background: isDarkTheme
              ? `linear-gradient(180deg, ${hexToRgba(palette.accentDark, compact ? 0.42 : 0.65)} 0%, rgba(4,9,20,0.86) 100%)`
              : `linear-gradient(180deg, ${hexToRgba(palette.accent, 0.24)} 0%, ${hexToRgba(palette.accentDark, 0.72)} 100%)`
          }}
          className="absolute inset-0"
        />
        {/* Breathing fiber orb */}
        <div
          style={{ background: palette.buttonBg }}
          className="absolute -right-12 -top-12 w-56 h-56 rounded-full blur-3xl opacity-35 login-anim-glow"
        />
      </div>
    );

    const renderHardwareDesktopSidebar = () => {
      if (previewMode) return null;
      return (
        <div className="hidden md:flex md:w-5/12 p-7 flex-col justify-between relative overflow-hidden shrink-0 text-white">
          {renderAnimatedBackdropLayer(false)}

          {/* Extra animated diagonal or floating glass hardware pill on desktop showcase */}
          <div className="relative z-10">
            <div className="flex items-center justify-between gap-2 mb-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/20 text-[10px] font-extrabold uppercase tracking-wider">
                <Router style={{ color: palette.accent }} className="w-3.5 h-3.5" />
                <span>{hardwareHeroBadgeLabel}</span>
              </div>
              <div className="w-9 h-9 rounded-full border border-white/25 flex items-center justify-center bg-black/25 backdrop-blur-md login-anim-float">
                <Cpu className="w-4 h-4 text-white" />
              </div>
            </div>

            <div className="flex items-center gap-3.5 mb-5">
              <div className="relative flex items-center justify-center">
                <div
                  style={{ borderColor: hexToRgba(palette.accent, 0.65) }}
                  className="absolute -inset-1.5 rounded-full border border-dashed login-anim-orbit pointer-events-none"
                />
                {renderBrandLogo('w-14 h-14', palette.accent, 'ring-2 ring-white/50')}
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/80 block">
                  {copy.portalBadge}
                </span>
                <h2 className="text-xl font-black leading-tight text-white drop-shadow-sm">
                  {copy.brandTitle}
                </h2>
              </div>
            </div>

            {/* Hardware photo showcase frame on desktop */}
            {hwBgImage && (
              <div className="relative rounded-2xl overflow-hidden border border-white/25 shadow-2xl mb-5 group">
                <img
                  src={hwBgImage}
                  alt={hardwareHeroBadgeLabel}
                  className="w-full h-44 object-cover login-anim-bg-pan"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent flex items-end justify-between p-3">
                  <div>
                    <span className="text-[10px] font-bold text-white/80 block">{copy.sidebarTagline}</span>
                    <span className="text-xs font-black text-white">{copy.brandSubtitle}</span>
                  </div>
                  <span
                    style={{ background: palette.buttonBg }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white shadow-lg login-anim-float"
                  >
                    <Wifi className="w-4 h-4" />
                  </span>
                </div>
              </div>
            )}

            <p className="text-xs font-medium text-white/90 leading-relaxed mb-4">
              {copy.welcomeSubtitle}
            </p>

            <div className="space-y-2 text-xs font-semibold">
              <div className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-black/35 backdrop-blur-md border border-white/15">
                <Store style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
                <span>{copy.featureOne}</span>
              </div>
              <div className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-black/35 backdrop-blur-md border border-white/15">
                <Wifi style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
                <span>{copy.featureTwo}</span>
              </div>
            </div>
          </div>

          <div className="relative z-10 pt-4 border-t border-white/20 text-[11px] text-white/80 font-semibold flex items-center justify-between">
            <span>{copy.copyright}</span>
            <span className="text-[10px] uppercase tracking-wider font-bold">{hardwareHeroBadgeLabel}</span>
          </div>
        </div>
      );
    };

    const renderHardwareWelcome = () => {
      // Variant A: Dark Full-bleed Router/ONU Glass Hero (fiber_aurora_router & midnight_noc_hub)
      if (!isLightHardware) {
        return (
          <div className="flex-1 flex flex-col justify-between p-5 sm:p-7 text-white relative overflow-hidden">
            {renderAnimatedBackdropLayer(false)}

            <div className="flex items-center justify-between gap-2 relative z-10">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-md border border-white/20 text-[10px] font-extrabold uppercase tracking-wider">
                <Router style={{ color: palette.accent }} className="w-3.5 h-3.5" />
                <span>{hardwareHeroBadgeLabel}</span>
              </div>
              {renderLanguagePill('frosted', palette.buttonBg)}
            </div>

            <div className="my-auto py-4 text-center relative z-10 space-y-4">
              <div className="flex justify-center">
                <div className="relative inline-flex items-center justify-center p-2">
                  <div
                    style={{ borderColor: hexToRgba(palette.accent, 0.7) }}
                    className="absolute inset-0 rounded-full border-2 border-dashed login-anim-orbit"
                  />
                  <div
                    style={{ background: palette.buttonBg }}
                    className="absolute inset-2 rounded-full blur-xl opacity-45 login-anim-glow"
                  />
                  {renderBrandLogo('w-20 h-20', palette.accent, 'ring-4 ring-white/30 relative z-10 login-anim-float')}
                </div>
              </div>

              <div className="p-4 sm:p-5 rounded-3xl bg-slate-950/60 backdrop-blur-xl border border-white/15 shadow-2xl space-y-2">
                <span
                  style={{ background: palette.buttonBg }}
                  className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full text-white shadow-sm"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{copy.welcomeBadge}</span>
                </span>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight text-white">
                  {copy.welcomeTitle}
                </h1>
                <p className="text-xs sm:text-sm text-slate-200/90 max-w-sm mx-auto leading-relaxed">
                  {copy.welcomeSubtitle}
                </p>

                <div className="grid grid-cols-2 gap-2 pt-2 text-left">
                  <div className="p-2.5 rounded-2xl bg-white/10 border border-white/15 flex items-center gap-2">
                    <Wifi style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
                    <span className="text-[11px] font-bold text-white/95 line-clamp-2">{copy.featureTwo}</span>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-white/10 border border-white/15 flex items-center gap-2">
                    <ShieldCheck style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
                    <span className="text-[11px] font-bold text-white/95 line-clamp-2">{copy.featureOne}</span>
                  </div>
                </div>
              </div>

              {renderAlerts()}

              <div className="grid grid-cols-2 gap-2.5 max-w-sm mx-auto pt-1">
                <button
                  type="button"
                  onClick={() => handleNav('login')}
                  style={{ background: palette.buttonBg }}
                  className="h-12 rounded-2xl text-white font-black text-sm shadow-xl flex items-center justify-center gap-1.5 hover:opacity-95 active:scale-95 transition-all cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{copy.welcomeLoginBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('register')}
                  className="h-12 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/35 backdrop-blur-md text-white font-bold text-sm flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{copy.welcomeRegisterBtn}</span>
                </button>
              </div>
            </div>

            <div className="relative z-10">{renderVisitorButton(true, palette.accent)}</div>
          </div>
        );
      }

      // Variant B: Light Architectural Hardware Backdrop Showcase (ONU Prism, Crimson FTTH, Emerald GPON, Solar Mesh)
      return (
        <div className={`flex-1 flex flex-col justify-between relative overflow-hidden ${palette.cardBg}`}>
          {/* Top Scenic Router / ONU / Fiber Window */}
          <div className="relative h-56 sm:h-64 overflow-hidden shrink-0">
            {hwBgImage && (
              <img
                src={hwBgImage}
                alt={hardwareHeroBadgeLabel}
                className="w-full h-full object-cover login-anim-bg-pan"
              />
            )}
            <div
              style={{
                background: palette.buttonBg
              }}
              className="absolute inset-0 opacity-25 mix-blend-multiply pointer-events-none"
            />
            <div
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${hexToRgba('#ffffff', 0.35)} 50%, transparent 100%)`
              }}
              className="absolute inset-y-0 w-1/3 login-anim-sweep pointer-events-none"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/30" />

            <div className="relative z-10 p-4 sm:p-5 flex items-center justify-between gap-2 text-white">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-md border border-white/25 text-[10px] font-extrabold uppercase tracking-wider">
                <Router className="w-3.5 h-3.5 text-amber-300" />
                <span>{hardwareHeroBadgeLabel}</span>
              </div>
              {renderLanguagePill('frosted', palette.buttonBg)}
            </div>

            {/* Diagonal / Curved Architectural Cutout */}
            {templateId === 'crimson_ftth_core' ? (
              <svg
                viewBox="0 0 1440 120"
                className="absolute -bottom-px left-0 w-full h-11 text-white fill-current"
                preserveAspectRatio="none"
              >
                <polygon points="0,120 1440,18 1440,120" />
              </svg>
            ) : templateId === 'solar_amber_mesh' ? (
              <svg
                viewBox="0 0 1440 120"
                className="absolute -bottom-px left-0 w-full h-10 text-[#FFFDF8] fill-current"
                preserveAspectRatio="none"
              >
                <path d="M0,20 Q720,125 1440,20 L1440,120 L0,120 Z" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 1440 120"
                className="absolute -bottom-px left-0 w-full h-10 fill-current"
                style={{ color: templateId === 'emerald_gpon_link' ? '#F3FCF8' : '#FFFFFF' }}
                preserveAspectRatio="none"
              >
                <path d="M0,44 C380,115 1040,-10 1440,56 L1440,120 L0,120 Z" />
              </svg>
            )}
          </div>

          <div className="flex-1 px-5 sm:px-7 pb-5 -mt-9 relative z-10 flex flex-col justify-between">
            <div className="text-center space-y-3">
              <div className="flex justify-center">
                <div className="relative inline-flex items-center justify-center">
                  <div
                    style={{ background: palette.buttonBg }}
                    className="absolute -inset-1.5 rounded-full blur-md opacity-45 login-anim-glow"
                  />
                  {renderBrandLogo('w-18 h-18', palette.accent, 'ring-4 ring-white shadow-xl relative z-10 login-anim-float')}
                </div>
              </div>

              <div>
                <span
                  style={{
                    backgroundColor: hexToRgba(palette.accent, 0.12),
                    color: palette.accent
                  }}
                  className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-3 py-0.5 rounded-full mb-1.5"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{copy.welcomeBadge}</span>
                </span>
                <h1 className="text-2xl font-black text-slate-900 leading-tight">{copy.welcomeTitle}</h1>
                <p className="text-xs text-slate-600 max-w-sm mx-auto mt-1.5 leading-relaxed">
                  {copy.welcomeSubtitle}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-left">
                <div
                  style={{ borderColor: hexToRgba(palette.accent, 0.25) }}
                  className="p-2.5 rounded-2xl bg-white/90 border shadow-2xs flex items-center gap-2"
                >
                  <Store style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-700 line-clamp-2">{copy.featureOne}</span>
                </div>
                <div
                  style={{ borderColor: hexToRgba(palette.accent, 0.25) }}
                  className="p-2.5 rounded-2xl bg-white/90 border shadow-2xs flex items-center gap-2"
                >
                  <Wifi style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-700 line-clamp-2">{copy.featureTwo}</span>
                </div>
              </div>

              {renderAlerts()}

              <div className="grid grid-cols-2 gap-2.5 pt-1 max-w-sm mx-auto">
                <button
                  type="button"
                  onClick={() => handleNav('login')}
                  style={{ background: palette.buttonBg }}
                  className="h-12 rounded-2xl text-white font-bold text-sm shadow-lg flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{copy.welcomeLoginBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('register')}
                  style={{
                    color: palette.accent,
                    borderColor: hexToRgba(palette.accent, 0.35)
                  }}
                  className="h-12 rounded-2xl bg-white border-2 font-bold text-sm shadow-xs flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{copy.welcomeRegisterBtn}</span>
                </button>
              </div>
            </div>

            <div className="pt-3">{renderVisitorButton(false, palette.accent)}</div>
          </div>
        </div>
      );
    };

    const renderHardwareAuth = () => {
      const isLogin = pageMode === 'login';
      const heading = isLogin ? copy.loginTitle : copy.registerTitle;
      const subheading = isLogin ? copy.loginSubtitle : copy.registerSubtitle;

      return (
        <div className="flex-1 flex flex-col justify-between min-h-0 relative overflow-hidden">
          {/* Animated Hardware Photo Header Window */}
          <div className="px-5 pt-4 pb-8 text-white relative overflow-hidden shrink-0">
            {renderAnimatedBackdropLayer(true)}

            <div className="flex items-center justify-between gap-2 mb-3 relative z-10">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-black/30 border border-white/20 backdrop-blur-md">
                <Router className="w-3 h-3" />
                {hardwareHeroBadgeLabel}
              </span>
              {renderLanguagePill('frosted', palette.buttonBg)}
            </div>

            <div className="flex items-center gap-3 relative z-10">
              <div className="relative">
                {renderBrandLogo('w-12 h-12', palette.accent, 'ring-2 ring-white/55 login-anim-float')}
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-black leading-tight truncate drop-shadow-xs">
                  {heading}
                </h1>
                <p className="text-[11px] text-white/90 truncate">{subheading}</p>
              </div>
            </div>
          </div>

          {/* Elevated Form Container */}
          <div
            className={`flex-1 flex flex-col justify-between px-5 sm:px-6 pb-4 -mt-4 rounded-t-[28px] pt-5 relative z-10 ${palette.cardBg}`}
          >
            <div>
              <div
                className={`grid grid-cols-2 p-1 rounded-2xl mb-3 border ${
                  isDarkTheme
                    ? 'bg-slate-900/90 border-slate-700/80'
                    : 'bg-slate-100 border-slate-200/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleNav('login')}
                  style={isLogin ? { color: palette.accent } : undefined}
                  className={`py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    isLogin
                      ? isDarkTheme
                        ? 'bg-slate-800 shadow-xs'
                        : 'bg-white shadow-xs'
                      : isDarkTheme
                      ? 'text-slate-400'
                      : 'text-slate-500'
                  }`}
                >
                  {copy.welcomeLoginBtn}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('register')}
                  style={!isLogin ? { color: palette.accent } : undefined}
                  className={`py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    !isLogin
                      ? isDarkTheme
                        ? 'bg-slate-800 shadow-xs'
                        : 'bg-white shadow-xs'
                      : isDarkTheme
                      ? 'text-slate-400'
                      : 'text-slate-500'
                  }`}
                >
                  {copy.goToRegisterLink}
                </button>
              </div>

              {renderAlerts()}
              {isLogin ? renderModernLoginForm() : renderModernRegisterForm()}
            </div>

            <div className={`mt-3 pt-2.5 border-t ${isDarkTheme ? 'border-slate-800' : 'border-slate-200/80'}`}>
              {renderVisitorButton(isDarkTheme, palette.accent)}
            </div>
          </div>
        </div>
      );
    };

    return (
      <div
        style={{
          ...(palette.isCustomColored && palette.outerCustomBg
            ? { background: palette.outerCustomBg }
            : {}),
          '--login-accent': palette.accent
        } as React.CSSProperties}
        className={outerHardwareCls}
      >
        {/* Subtle full-screen blurred router/ONU background ambience on live viewport */}
        {!previewMode && hwBgImage && (
          <div className="fixed inset-0 pointer-events-none overflow-hidden">
            <img
              src={hwBgImage}
              alt=""
              className="w-full h-full object-cover opacity-35 blur-md scale-110 login-anim-bg-pan"
            />
            <div
              style={{
                background: palette.isCustomColored && palette.outerCustomBg
                  ? palette.outerCustomBg
                  : isDarkTheme
                  ? 'rgba(4, 7, 17, 0.72)'
                  : hexToRgba(palette.accentDark, 0.45)
              }}
              className="absolute inset-0"
            />
          </div>
        )}

        <div className={hardwareCardCls}>
          {renderHardwareDesktopSidebar()}
          <div className="flex-1 flex flex-col min-h-0">
            {pageMode === 'welcome' ? renderHardwareWelcome() : renderHardwareAuth()}
            {renderFooterLinksBar(isDarkTheme, palette.accent)}
            {renderNoticeBar()}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODERN 12 TEMPLATES (Welcome, Login, Register 3-Page Flow + PC & Mobile Fit)
  // ============================================================================
  const outerWrapModern = previewMode
    ? `w-full rounded-3xl overflow-hidden shadow-xl border ${isDarkTheme ? 'border-slate-800' : 'border-slate-200'} ${palette.outerBg}`
    : `fixed inset-0 z-50 ${palette.outerBg} overflow-y-auto overflow-x-hidden select-none flex flex-col md:items-center md:justify-center p-0 md:p-6`;

  const cardWrapModern = previewMode
    ? `w-full flex flex-col overflow-hidden ${palette.cardBg}`
    : `w-full md:max-w-4xl lg:max-w-5xl md:rounded-[32px] shadow-2xl flex flex-col md:flex-row overflow-hidden min-h-[100dvh] md:min-h-[610px] md:my-auto border-0 md:border ${
        isDarkTheme ? 'border-amber-500/20' : 'border-white/40'
      } ${palette.cardBg}`;

  const isSplitTemplate =
    templateId === 'crimson_fitness' ||
    templateId === 'cyan_wave' ||
    templateId === 'royal_violet_split' ||
    templateId === 'emerald_fintech' ||
    templateId === 'bengal_heritage';

  const isTelecomRed = templateId === 'pcn_telecom_red' || templateId === 'pcn_portal_showcase';

  // Left Desktop Showcase Column for all modern templates
  const renderDesktopShowcase = () => {
    if (previewMode) return null;
    return (
      <div
        style={{ background: palette.headerGradient }}
        className={`hidden md:flex md:w-5/12 p-7 flex-col justify-between relative overflow-hidden shrink-0 ${
          templateId === 'sunset_coral' || templateId === 'blush_character' || templateId === 'ice_frost_3d'
            ? 'text-slate-900'
            : 'text-white'
        }`}
      >
        {templateId === 'pcn_portal_showcase' && (
          <img
            src={PORTAL_SHOWCASE_ART}
            alt="Showcase"
            className="absolute inset-0 w-full h-full object-cover opacity-25 mix-blend-luminosity pointer-events-none"
          />
        )}
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-6">
            {renderBrandLogo('w-12 h-12', palette.accent, 'ring-2 ring-white/50')}
            <div>
              <span
                style={{
                  color:
                    templateId === 'sunset_coral' || templateId === 'blush_character' || templateId === 'ice_frost_3d'
                      ? palette.accent
                      : '#FDE68A'
                }}
                className="block text-[10px] font-extrabold uppercase tracking-wider"
              >
                {copy.portalBadge}
              </span>
              <h2 className="text-xl font-black leading-tight">{copy.brandTitle}</h2>
            </div>
          </div>

          {templateId === 'sunset_coral' && (
            <div className="my-4 bg-white/80 rounded-3xl p-4 shadow-sm border border-orange-100">
              <CoralSeatedIllustration />
            </div>
          )}
          {templateId === 'blush_character' && (
            <div className="my-4 bg-white/80 rounded-3xl p-4 shadow-sm border border-rose-100">
              <BlushHeroCrest />
            </div>
          )}
          {templateId === 'pcn_portal_showcase' && (
            <div className="my-4 rounded-2xl overflow-hidden shadow-xl border-2 border-amber-300/70">
              <img src={PORTAL_SHOWCASE_ART} alt={copy.brandTitle} className="w-full h-52 object-cover object-top" />
            </div>
          )}

          <p className="text-xs font-medium opacity-90 leading-relaxed mb-5">{copy.welcomeSubtitle}</p>

          <div className="space-y-2.5 text-xs font-semibold">
            <div
              className={`flex items-center gap-2.5 p-3 rounded-2xl border ${
                templateId === 'sunset_coral' || templateId === 'blush_character' || templateId === 'ice_frost_3d'
                  ? 'bg-white/85 border-slate-200/80 text-slate-800'
                  : 'bg-white/10 border-white/15'
              }`}
            >
              <Store style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
              <span>{copy.featureOne}</span>
            </div>
            <div
              className={`flex items-center gap-2.5 p-3 rounded-2xl border ${
                templateId === 'sunset_coral' || templateId === 'blush_character' || templateId === 'ice_frost_3d'
                  ? 'bg-white/85 border-slate-200/80 text-slate-800'
                  : 'bg-white/10 border-white/15'
              }`}
            >
              <Wifi style={{ color: palette.accent }} className="w-4 h-4 shrink-0" />
              <span>{copy.featureTwo}</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 pt-4 border-t border-current/15 text-[11px] opacity-80 font-semibold flex items-center justify-between">
          <span>{copy.copyright}</span>
          <span className="uppercase tracking-wider text-[10px] font-bold">{copy.sidebarTagline}</span>
        </div>
      </div>
    );
  };

  // Renders Login Form inside Modern Templates
  const renderModernLoginForm = () => (
    <form onSubmit={onLoginSubmit} className="space-y-3 relative">
      {renderHoneypot()}

      {/* Mobile Number / Admin ID */}
      <div>
        <label className={`block text-[11px] font-bold mb-1 ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>
          <span className="inline-flex items-center gap-1.5">
            {isTelecomRed && (
              <span style={{ backgroundColor: palette.accent }} className="w-5 h-5 rounded-full text-white inline-flex items-center justify-center">
                <Smartphone className="w-3 h-3" />
              </span>
            )}
            <span>{copy.phoneLabel}</span>
          </span>
        </label>
        <div className="relative">
          {!isTelecomRed && (
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <Smartphone style={{ color: palette.iconColor }} className="w-4 h-4 opacity-80" />
            </div>
          )}
          <input
            type="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={accountNumber}
            onChange={(e) => onAccountNumberChange(e.target.value)}
            placeholder={copy.phonePlaceholder}
            required
            className={`w-full h-11 ${isTelecomRed ? 'px-4' : 'pl-10 pr-4'} text-sm font-semibold focus:outline-none transition-all ${palette.inputCls}`}
          />
        </div>
      </div>

      {/* Security PIN */}
      <div>
        <label className={`block text-[11px] font-bold mb-1 ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>
          <span className="inline-flex items-center gap-1.5">
            {isTelecomRed && (
              <span style={{ backgroundColor: palette.accent }} className="w-5 h-5 rounded-full text-white inline-flex items-center justify-center">
                <Lock className="w-3 h-3" />
              </span>
            )}
            <span>{copy.pinLabel}</span>
          </span>
        </label>
        <div className="relative">
          {!isTelecomRed && (
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <Lock style={{ color: palette.iconColor }} className="w-4 h-4 opacity-80" />
            </div>
          )}
          <input
            ref={pinInputRef}
            type={showPin ? 'text' : 'password'}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={8}
            autoComplete="new-password"
            value={pin}
            onChange={(e) => onPinChange(e.target.value)}
            placeholder="•••••"
            required
            className={`w-full h-11 ${isTelecomRed ? 'pl-4 pr-11' : 'pl-10 pr-11'} text-center tracking-[0.28em] text-base font-bold focus:outline-none transition-all ${palette.inputCls}`}
          />
          <button
            type="button"
            onClick={onToggleShowPin}
            className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Fingerprint Checkbox + Reset PIN link */}
      {renderBioAndResetRow(palette.accent, isDarkTheme)}

      {/* Primary Login + Fingerprint Button */}
      <div className="flex items-stretch gap-2 pt-1">
        <button
          type="submit"
          disabled={isLoading || isBiometricBusy || lockoutSec > 0 || previewMode}
          style={{ background: palette.buttonBg }}
          className={`flex-1 h-12 font-bold text-sm text-white shadow-lg flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all cursor-pointer ${
            templateId === 'ice_frost_3d' ||
            templateId === 'blush_character' ||
            templateId === 'cyan_wave' ||
            templateId === 'sky_neumorphic' ||
            isTelecomRed
              ? 'rounded-full'
              : 'rounded-2xl'
          }`}
        >
          <span>
            {lockoutSec > 0
              ? (isBn ? `লক (${lockoutSec} সে.)` : `Locked (${lockoutSec}s)`)
              : isLoading
              ? (isBn ? 'যাচাই করা হচ্ছে...' : 'Verifying...')
              : copy.loginBtn}
          </span>
          <ArrowRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          disabled={isLoading || isBiometricBusy || lockoutSec > 0 || previewMode}
          onClick={onFingerprintLogin}
          aria-label={isBn ? 'ফিঙ্গারপ্রিন্ট দিয়ে লগইন' : 'Login with Fingerprint'}
          style={{ background: palette.buttonBg }}
          className={`w-12 h-12 shrink-0 text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
            templateId === 'ice_frost_3d' || templateId === 'blush_character' || isTelecomRed
              ? 'rounded-full'
              : 'rounded-2xl'
          }`}
        >
          <Fingerprint className={`w-5 h-5 ${isBiometricBusy ? 'animate-pulse' : ''}`} />
        </button>
      </div>

      {/* Switch to Register link */}
      <div className="text-center pt-1">
        <span className={`text-xs ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
          {copy.noAccountPrompt}{' '}
        </span>
        <button
          type="button"
          onClick={() => handleNav('register')}
          style={{ color: palette.accent }}
          className="text-xs font-extrabold hover:underline cursor-pointer"
        >
          {copy.goToRegisterLink}
        </button>
      </div>
    </form>
  );

  // Renders Register Form inside Modern Templates
  const renderModernRegisterForm = () => (
    <form onSubmit={onRegisterSubmit} className="space-y-2.5 relative">
      {renderHoneypot()}

      {/* Compact Profile Photo Selector */}
      <div
        className={`flex items-center gap-2.5 p-2 rounded-2xl border ${
          isDarkTheme ? 'bg-slate-800/70 border-slate-700' : 'bg-slate-50/90 border-slate-200'
        }`}
      >
        <div
          style={{ borderColor: palette.accent }}
          className="relative w-10 h-10 rounded-full bg-white border-2 flex items-center justify-center overflow-hidden shrink-0"
        >
          {regAvatar ? (
            <img src={regAvatar} alt="Profile" className="w-full h-full object-cover" />
          ) : (
            <User className="w-5 h-5 text-slate-400" />
          )}
          <label className="absolute inset-0 bg-black/30 hover:bg-black/45 flex items-center justify-center cursor-pointer">
            <Camera className="w-3.5 h-3.5 text-white" />
            <input type="file" accept="image/*" onChange={onRegAvatarUpload} className="hidden" />
          </label>
        </div>
        <div className="min-w-0 flex-1">
          <span className={`block text-[11px] font-bold ${isDarkTheme ? 'text-slate-200' : 'text-slate-800'}`}>
            {isBn ? 'প্রোফাইল ছবি (ঐচ্ছিক)' : 'Profile Photo (Optional)'}
          </span>
          <p className="text-[10px] text-slate-500 truncate">
            {regAvatar ? (isBn ? '✓ ছবি সিলেক্ট হয়েছে' : '✓ Photo ready') : (isBn ? 'গ্যালারি বা ক্যামেরা থেকে ছবি দিন' : 'Tap to pick photo')}
          </p>
        </div>
      </div>

      <div>
        <label className={`block text-[11px] font-bold mb-0.5 ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>
          {copy.nameLabel} *
        </label>
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
            <User style={{ color: palette.iconColor }} className="w-4 h-4 opacity-80" />
          </div>
          <input
            type="text"
            value={regName}
            onChange={(e) => onRegNameChange(e.target.value)}
            placeholder={copy.namePlaceholder}
            required
            className={`w-full h-10 pl-10 pr-3 text-xs font-semibold focus:outline-none ${palette.inputCls}`}
          />
        </div>
      </div>

      <div>
        <label className={`block text-[11px] font-bold mb-0.5 ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>
          {copy.regPhoneLabel} *
        </label>
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
            <Smartphone style={{ color: palette.iconColor }} className="w-4 h-4 opacity-80" />
          </div>
          <input
            type="tel"
            inputMode="numeric"
            pattern="[0-9]*"
            value={regPhone}
            onChange={(e) => onRegPhoneChange(e.target.value)}
            placeholder={copy.regPhonePlaceholder}
            required
            className={`w-full h-10 pl-10 pr-3 text-xs font-semibold focus:outline-none ${palette.inputCls}`}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={`block text-[11px] font-bold mb-0.5 ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>
            {copy.setPinLabel} *
          </label>
          <div className="relative">
            <input
              type={showRegPin ? 'text' : 'password'}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              value={regPin}
              onChange={(e) => onRegPinChange(e.target.value)}
              placeholder="••••"
              required
              className={`w-full h-10 pl-3 pr-8 text-center tracking-widest text-sm font-bold focus:outline-none ${palette.inputCls}`}
            />
            <button
              type="button"
              onClick={onToggleShowRegPin}
              className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 cursor-pointer"
            >
              {showRegPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        <div>
          <label className={`block text-[11px] font-bold mb-0.5 ${isDarkTheme ? 'text-slate-300' : 'text-slate-700'}`}>
            {copy.confirmPinLabel} *
          </label>
          <input
            type={showRegPin ? 'text' : 'password'}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={regConfirmPin}
            onChange={(e) => onRegConfirmPinChange(e.target.value)}
            placeholder="••••"
            required
            className={`w-full h-10 px-3 text-center tracking-widest text-sm font-bold focus:outline-none ${palette.inputCls}`}
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={isLoading || previewMode}
        style={{ background: palette.buttonBg }}
        className={`w-full h-11 font-bold text-sm text-white shadow-lg flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all cursor-pointer ${
          templateId === 'ice_frost_3d' || templateId === 'blush_character' || isTelecomRed
            ? 'rounded-full'
            : 'rounded-2xl'
        }`}
      >
        <UserPlus className="w-4 h-4" />
        <span>{isLoading ? (isBn ? 'অ্যাকাউন্ট তৈরি হচ্ছে...' : 'Creating...') : copy.registerBtn}</span>
      </button>

      <div className="text-center pt-0.5">
        <span className={`text-xs ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
          {copy.hasAccountPrompt}{' '}
        </span>
        <button
          type="button"
          onClick={() => handleNav('login')}
          style={{ color: palette.accent }}
          className="text-xs font-extrabold hover:underline cursor-pointer"
        >
          {copy.goToLoginLink}
        </button>
      </div>
    </form>
  );

  // Renders Welcome Page specific to template style
  const renderModernWelcomePage = () => {
    // 1) PCN Portal Showcase hero welcome (Reference #11)
    if (templateId === 'pcn_portal_showcase') {
      return (
        <div
          style={{ background: palette.headerGradient }}
          className="flex-1 flex flex-col justify-between p-4 sm:p-6 text-white relative overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 relative z-10">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
              {copy.portalBadge}
            </span>
            {renderLanguagePill('frosted', '#DC0000')}
          </div>

          <div className="my-3 text-center relative z-10">
            <div className="inline-flex items-center gap-2.5 bg-white text-slate-900 px-4 py-2 rounded-2xl border-2 border-amber-300 shadow-lg mb-3">
              {renderBrandLogo('w-10 h-10', '#DC0000')}
              <div className="text-left">
                <h2 className="text-sm font-black text-[#DC0000] leading-tight">{copy.brandTitle}</h2>
                <p className="text-[10px] font-bold text-slate-600">{copy.brandSubtitle}</p>
              </div>
            </div>

            <div className="relative rounded-2xl overflow-hidden shadow-2xl border border-amber-300/60 mx-auto max-w-xs mb-3">
              <img
                src={PORTAL_SHOWCASE_ART}
                alt={copy.welcomeTitle}
                className="w-full h-36 object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent flex flex-col justify-end p-3 text-left">
                <span className="text-[10px] font-bold text-amber-300">{copy.welcomeBadge}</span>
                <h1 className="text-base font-black text-white leading-tight">{copy.welcomeTitle}</h1>
              </div>
            </div>

            {/* 4 Pillars bar from mockup */}
            <div className="grid grid-cols-4 gap-1 bg-white text-slate-800 rounded-2xl p-2 shadow-lg text-center mb-3">
              {[
                { icon: Gauge, label: isBn ? 'দ্রুতগতি' : 'Fast Speed' },
                { icon: ShieldCheck, label: isBn ? 'নিরাপদ' : 'Secure' },
                { icon: Headphones, label: isBn ? '২৪/৭ সাপোর্ট' : '24/7 Care' },
                { icon: TrendingUp, label: isBn ? 'স্মার্ট হিসাব' : 'Smart App' }
              ].map((pill, i) => (
                <div key={i} className="flex flex-col items-center justify-center py-1 px-0.5">
                  <pill.icon className="w-4 h-4 text-[#DC0000] mb-0.5" />
                  <span className="text-[9px] font-extrabold leading-tight">{pill.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 relative z-10">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleNav('login')}
                className="h-11 rounded-full bg-white text-[#DC0000] font-black text-sm shadow-lg flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
              >
                <span>{copy.welcomeLoginBtn}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleNav('register')}
                className="h-11 rounded-full bg-amber-400 text-slate-950 font-black text-sm shadow-lg flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{copy.welcomeRegisterBtn}</span>
              </button>
            </div>
            {renderVisitorButton(false, '#DC0000')}
          </div>
        </div>
      );
    }

    // 2) Full Dark Gradient Welcome (Crimson Fitness / Royal Violet / Bengal Heritage / Midnight Glass)
    if (
      templateId === 'crimson_fitness' ||
      templateId === 'pcn_telecom_red' ||
      templateId === 'midnight_glass' ||
      templateId === 'bengal_heritage' ||
      templateId === 'emerald_fintech'
    ) {
      return (
        <div
          style={{ background: palette.headerGradient }}
          className="flex-1 flex flex-col justify-between p-5 sm:p-7 text-white relative overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 relative z-10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/95">
              {copy.portalBadge}
            </span>
            {renderLanguagePill('frosted', palette.accent)}
          </div>

          <div className="my-auto py-5 text-center relative z-10 space-y-4">
            <div className="flex justify-center">
              {renderBrandLogo(
                'w-20 h-20',
                palette.accent,
                templateId === 'pcn_telecom_red' ? 'ring-4 ring-amber-300 shadow-2xl' : 'ring-4 ring-white/25 shadow-2xl'
              )}
            </div>
            <div>
              <span className="inline-block text-[10px] font-extrabold uppercase tracking-widest px-3 py-1 rounded-full bg-white/15 border border-white/25 mb-2.5">
                ✦ {copy.welcomeBadge} ✦
              </span>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                {copy.welcomeTitle}
              </h1>
              <p className="text-xs sm:text-sm text-white/85 max-w-sm mx-auto mt-2 leading-relaxed">
                {copy.welcomeSubtitle}
              </p>
            </div>

            {renderAlerts()}

            <div className="space-y-2.5 max-w-xs mx-auto pt-2">
              <button
                type="button"
                onClick={() => handleNav('login')}
                className="w-full h-12 rounded-full border border-white/60 bg-white/10 hover:bg-white/20 text-white font-bold text-sm flex items-center justify-center gap-2 backdrop-blur-xs transition-all cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{copy.welcomeLoginBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => handleNav('register')}
                style={{ color: templateId === 'midnight_glass' ? '#090D16' : palette.accentDark }}
                className="w-full h-12 rounded-full bg-white hover:bg-slate-50 font-black text-sm shadow-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{copy.welcomeRegisterBtn}</span>
              </button>
            </div>
          </div>

          <div className="relative z-10">{renderVisitorButton(true, palette.accent)}</div>
        </div>
      );
    }

    // 3) Cyan Wave / Royal Violet Split Welcome
    if (templateId === 'cyan_wave' || templateId === 'royal_violet_split') {
      return (
        <div className="flex-1 flex flex-col justify-between bg-white relative overflow-hidden">
          <div style={{ background: palette.headerGradient }} className="pt-4 pb-12 px-5 text-white relative">
            <div className="flex items-center justify-between mb-6">
              <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">
                {copy.portalBadge}
              </span>
              {renderLanguagePill('frosted', palette.accentDark)}
            </div>
            <div className="flex items-center gap-3.5">
              {renderBrandLogo('w-14 h-14', palette.accent, 'ring-2 ring-white/50')}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest opacity-80">
                  {copy.welcomeBadge}
                </span>
                <h1 className="text-2xl font-black tracking-tight">{copy.welcomeTitle}</h1>
              </div>
            </div>
            <svg
              viewBox="0 0 1440 120"
              className="absolute -bottom-1 left-0 w-full h-10 text-white fill-current"
              preserveAspectRatio="none"
            >
              <path d="M0,32 C320,120 680,-20 1440,64 L1440,120 L0,120 Z" />
            </svg>
          </div>

          <div className="flex-1 px-6 py-4 flex flex-col justify-between">
            <div className="space-y-4 my-auto text-center">
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-sm mx-auto">
                {copy.welcomeSubtitle}
              </p>
              {renderAlerts()}
              <div className="space-y-3 max-w-xs mx-auto pt-2">
                <button
                  type="button"
                  onClick={() => handleNav('login')}
                  className={`w-full h-12 rounded-full font-bold text-sm transition-all cursor-pointer ${palette.outlineBtnCls}`}
                >
                  {copy.welcomeLoginBtn}
                </button>
                <button
                  type="button"
                  onClick={() => handleNav('register')}
                  style={{ background: palette.buttonBg }}
                  className="w-full h-12 rounded-full text-white font-bold text-sm shadow-lg transition-all cursor-pointer"
                >
                  {copy.welcomeRegisterBtn}
                </button>
              </div>
            </div>
            <div className="pt-3">{renderVisitorButton(false, palette.accent)}</div>
          </div>
        </div>
      );
    }

    // 4) Soft Light Minimal Illustration / Neumorphic / Frost Welcome (sunset_coral, sky_neumorphic, blush_character, ice_frost_3d)
    return (
      <div className={`flex-1 flex flex-col justify-between p-5 sm:p-7 ${palette.cardBg}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {renderBrandLogo('w-8 h-8', palette.accent)}
            <span className="text-xs font-extrabold text-slate-700 truncate">{copy.portalBadge}</span>
          </div>
          {renderLanguagePill('light', palette.accent)}
        </div>

        <div className="my-auto py-4 text-center space-y-3">
          {templateId === 'sunset_coral' ? (
            <CoralSeatedIllustration />
          ) : templateId === 'blush_character' ? (
            <BlushHeroCrest />
          ) : (
            <div className="flex justify-center py-2">
              <div
                className={`p-4 rounded-[28px] ${
                  templateId === 'sky_neumorphic'
                    ? 'bg-[#EAF2FA] shadow-[10px_10px_22px_#cad7e6,-10px_-10px_22px_#ffffff]'
                    : 'bg-white shadow-[0_18px_40px_rgba(37,99,235,0.16)] border border-blue-50'
                }`}
              >
                {renderBrandLogo('w-16 h-16', palette.accent)}
              </div>
            </div>
          )}

          <div>
            <span
              style={{ color: palette.accent }}
              className="inline-block text-[10px] font-extrabold uppercase tracking-wider mb-1"
            >
              {copy.welcomeBadge}
            </span>
            <h1
              style={templateId === 'sunset_coral' ? { color: palette.accent } : undefined}
              className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight"
            >
              {copy.welcomeTitle}
            </h1>
            <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1.5 leading-relaxed">
              {copy.welcomeSubtitle}
            </p>
          </div>

          {renderAlerts()}

          <div className="flex items-center gap-3 max-w-xs mx-auto pt-2">
            <button
              type="button"
              onClick={() => handleNav('login')}
              style={{ background: palette.buttonBg }}
              className={`flex-1 h-12 text-white font-bold text-sm shadow-lg active:scale-95 transition-transform cursor-pointer ${
                templateId === 'ice_frost_3d' || templateId === 'sky_neumorphic' || templateId === 'blush_character'
                  ? 'rounded-full'
                  : 'rounded-2xl'
              }`}
            >
              {copy.welcomeLoginBtn}
            </button>
            <button
              type="button"
              onClick={() => handleNav('register')}
              className={`flex-1 h-12 font-bold text-sm active:scale-95 transition-transform cursor-pointer ${
                templateId === 'ice_frost_3d' || templateId === 'sky_neumorphic' || templateId === 'blush_character'
                  ? 'rounded-full'
                  : 'rounded-2xl'
              } ${palette.outlineBtnCls}`}
            >
              {copy.welcomeRegisterBtn}
            </button>
          </div>
        </div>

        <div>{renderVisitorButton(false, palette.accent)}</div>
      </div>
    );
  };

  // Renders Login or Register Screen for Modern Templates
  const renderModernAuthPage = () => {
    const isLogin = pageMode === 'login';
    const heading = isLogin ? copy.loginTitle : copy.registerTitle;
    const subheading = isLogin ? copy.loginSubtitle : copy.registerSubtitle;

    return (
      <div className="flex-1 flex flex-col justify-between min-h-0">
        {/* Top Banner / Split Header for Split & Telecom Templates */}
        {isSplitTemplate || isTelecomRed ? (
          <div
            style={{ background: palette.headerGradient }}
            className="px-5 pt-4 pb-8 text-white relative overflow-hidden shrink-0"
          >
            <div className="flex items-center justify-between gap-2 mb-3 relative z-10">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-white/90 truncate">
                {copy.portalBadge}
              </span>
              {renderLanguagePill('frosted', palette.accent)}
            </div>

            <div className="flex items-center gap-3 relative z-10">
              {renderBrandLogo(
                'w-12 h-12',
                palette.accent,
                isTelecomRed ? 'ring-2 ring-amber-300' : 'ring-2 ring-white/40'
              )}
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-black leading-tight truncate">{heading}</h1>
                <p className="text-[11px] text-white/85 truncate">{subheading}</p>
              </div>
            </div>
          </div>
        ) : (
          /* Clean Light / Dark Top Bar */
          <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2 shrink-0">
            <span
              className={`text-[11px] font-extrabold uppercase tracking-wider truncate ${
                isDarkTheme ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {copy.portalBadge}
            </span>
            {renderLanguagePill(isDarkTheme ? 'dark' : 'light', palette.accent)}
          </div>
        )}

        {/* Elevated Card Body */}
        <div
          className={`flex-1 flex flex-col justify-between px-5 sm:px-6 pb-4 ${
            isSplitTemplate || isTelecomRed
              ? `-mt-4 rounded-t-[28px] pt-5 relative z-10 ${palette.cardBg}`
              : 'pt-2'
          }`}
        >
          <div>
            {!(isSplitTemplate || isTelecomRed) && (
              <div className="text-center mb-4">
                <div className="flex justify-center mb-2">
                  {renderBrandLogo('w-12 h-12', palette.accent)}
                </div>
                <h1
                  style={
                    templateId === 'sunset_coral' || templateId === 'blush_character'
                      ? { color: palette.accent }
                      : undefined
                  }
                  className={`text-xl font-black leading-tight ${
                    isDarkTheme ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {heading}
                </h1>
                <p className={`text-[11px] mt-1 ${isDarkTheme ? 'text-slate-400' : 'text-slate-500'}`}>
                  {subheading}
                </p>
              </div>
            )}

            {/* Quick Mode Pill Tabs */}
            <div
              className={`grid grid-cols-2 p-1 rounded-2xl mb-3 border ${
                isDarkTheme
                  ? 'bg-slate-800/80 border-slate-700'
                  : 'bg-slate-100 border-slate-200/70'
              }`}
            >
              <button
                type="button"
                onClick={() => handleNav('login')}
                style={isLogin ? { color: palette.accent } : undefined}
                className={`py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isLogin
                    ? isDarkTheme
                      ? 'bg-slate-900 shadow-xs'
                      : 'bg-white shadow-xs'
                    : isDarkTheme
                    ? 'text-slate-400'
                    : 'text-slate-500'
                }`}
              >
                {copy.welcomeLoginBtn}
              </button>
              <button
                type="button"
                onClick={() => handleNav('register')}
                style={!isLogin ? { color: palette.accent } : undefined}
                className={`py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  !isLogin
                    ? isDarkTheme
                      ? 'bg-slate-900 shadow-xs'
                      : 'bg-white shadow-xs'
                    : isDarkTheme
                    ? 'text-slate-400'
                    : 'text-slate-500'
                }`}
              >
                {copy.goToRegisterLink}
              </button>
            </div>

            {renderAlerts()}
            {isLogin ? renderModernLoginForm() : renderModernRegisterForm()}
          </div>

          <div className={`mt-3 pt-2.5 border-t ${isDarkTheme ? 'border-slate-800' : 'border-slate-200/80'}`}>
            {renderVisitorButton(isDarkTheme, palette.accent)}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      style={
        !previewMode && palette.isCustomColored && palette.outerCustomBg
          ? { background: palette.outerCustomBg }
          : undefined
      }
      className={outerWrapModern}
    >
      <div className={cardWrapModern}>
        {renderDesktopShowcase()}
        <div className="flex-1 flex flex-col min-h-0">
          {pageMode === 'welcome' ? renderModernWelcomePage() : renderModernAuthPage()}
          {renderFooterLinksBar(isDarkTheme, palette.accent)}
          {renderNoticeBar()}
        </div>
      </div>
    </div>
  );
};
