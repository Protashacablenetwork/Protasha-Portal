import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X
} from 'lucide-react';
import { Language, SystemLockConfig, SystemLockTemplateId } from '../types';

export interface SystemLockTemplateMeta {
  id: SystemLockTemplateId;
  nameBn: string;
  nameEn: string;
  descBn: string;
  descEn: string;
  backdropPreview: string;
  headerPreview: string;
  accentHex: string;
}

export const SYSTEM_LOCK_TEMPLATES: SystemLockTemplateMeta[] = [
  {
    id: 'emergency_govt',
    nameBn: '১. জরুরি বিজ্ঞপ্তি (অফিসিয়াল)',
    nameEn: '1. Emergency Notice (Official)',
    descBn: 'লাল হেডার, সাদা কার্ড, নীল বর্ডার বক্স ও গাঢ় নীল ফুটার',
    descEn: 'Red alert banner, crisp white card & deep navy footer',
    backdropPreview: '#091b3b',
    headerPreview: '#dc2626',
    accentHex: '#dc2626'
  },
  {
    id: 'cyber_shield',
    nameBn: '২. সাইবার ও টেক শিল্ড',
    nameEn: '2. Cyber & Tech Shield',
    descBn: 'ডার্ক গ্রিড, নিয়ন সায়ান গ্লাস কার্ড ও সিকিউরিটি বার',
    descEn: 'Midnight cyber grid, cyan glass card & security badge',
    backdropPreview: '#050b14',
    headerPreview: '#0284c7',
    accentHex: '#38bdf8'
  },
  {
    id: 'software_update',
    nameBn: '৩. সফটওয়্যার আপডেট প্রো',
    nameEn: '3. Software Update Pro',
    descBn: 'ইন্ডিগো-ভায়োলেট গ্রেডিয়েন্ট, আপগ্রেড রকেট ও প্রগ্রেস বার',
    descEn: 'Indigo gradient header, update progress & ETA card',
    backdropPreview: '#1e1b4b',
    headerPreview: '#4f46e5',
    accentHex: '#6366f1'
  },
  {
    id: 'minimal_luxury',
    nameBn: '৪. মিনিমাল ব্ল্যাক ও গোল্ড',
    nameEn: '4. Minimal Black & Gold',
    descBn: 'পিওর অবসিডিয়ান কালো ও সোনালি প্রিমিয়াম বর্ডার স্টাইল',
    descEn: 'Obsidian black surface with gold executive borders',
    backdropPreview: '#09090b',
    headerPreview: '#b45309',
    accentHex: '#f59e0b'
  },
  {
    id: 'amber_warning',
    nameBn: '৫. কমলা সতর্কতা ও মেরামত',
    nameEn: '5. Amber Maintenance Alert',
    descBn: 'হলুদ-কমলা স্ট্রাইপ হেডার ও স্পষ্ট রক্ষণাবেক্ষণ সতর্কতা',
    descEn: 'High-visibility amber caution header & clean schedule',
    backdropPreview: '#451a03',
    headerPreview: '#ea580c',
    accentHex: '#f97316'
  },
  {
    id: 'emerald_safe',
    nameBn: '৬. নিরাপদ সবুজ রক্ষণাবেক্ষণ',
    nameEn: '6. Emerald Safe Upgrade',
    descBn: 'সবুজ-টিল প্রশান্তিময় কার্ড (সকল তথ্য সুরক্ষিত বার্তাসহ)',
    descEn: 'Calm emerald card assuring full data protection',
    backdropPreview: '#022c22',
    headerPreview: '#059669',
    accentHex: '#10b981'
  },
  {
    id: 'crimson_alert',
    nameBn: '৭. রেড অ্যালার্ট হাই-সিকিউরিটি',
    nameEn: '7. Red Alert Lockdown',
    descBn: 'ফুল-এলার্ট ক্রিমসন কার্ড ও তাৎক্ষণিক সিকিউরিটি লকডাউন',
    descEn: 'High-priority crimson lockdown card & instant notice',
    backdropPreview: '#450a0a',
    headerPreview: '#be123c',
    accentHex: '#f43f5e'
  }
];

interface SystemLockPopupProps {
  config: SystemLockConfig;
  lang: Language;
  previewMode?: boolean;
  onClosePreview?: () => void;
  onAdminLoginClick?: () => void;
}

function renderMessageWithHighlight(
  rawMsg: string,
  highlight: string,
  highlightClassName: string
): React.ReactNode {
  const msg = String(rawMsg || '').trim();
  const hl = String(highlight || '').trim();
  if (!hl) return msg;

  if (msg.includes('{highlight}')) {
    const parts = msg.split('{highlight}');
    return (
      <>
        {parts.map((part, i) => (
          <React.Fragment key={i}>
            {part}
            {i < parts.length - 1 && <span className={highlightClassName}>{hl}</span>}
          </React.Fragment>
        ))}
      </>
    );
  }

  const idx = msg.indexOf(hl);
  if (idx >= 0) {
    return (
      <>
        {msg.slice(0, idx)}
        <span className={highlightClassName}>{hl}</span>
        {msg.slice(idx + hl.length)}
      </>
    );
  }

  return (
    <>
      {msg}{' '}
      <span className={highlightClassName}>{hl}</span>
    </>
  );
}

export const SystemLockPopup: React.FC<SystemLockPopupProps> = ({
  config,
  lang,
  previewMode = false,
  onClosePreview,
  onAdminLoginClick
}) => {
  const isBn = lang === 'bn';
  const tpl = config.templateId || 'emergency_govt';

  const badge = config.badgeText?.trim() || (isBn ? 'জরুরি বিজ্ঞপ্তি' : 'Emergency Notice');
  const hPrefix = config.headlinePrefix?.trim() || (isBn ? 'সিস্টেম সাময়িকভাবে' : 'System is Temporarily');
  const hHighlight = config.headlineHighlight?.trim() || (isBn ? 'বন্ধ' : 'Offline');
  const hSuffix = config.headlineSuffix?.trim() || (isBn ? 'রয়েছে' : 'for Upgrade');
  const footerTitle =
    config.footerTitle?.trim() ||
    (isBn
      ? 'কাজ সম্পন্ন না হওয়া পর্যন্ত পুরো অ্যাপ সাময়িকভাবে বন্ধ থাকবে'
      : 'The system remains temporarily locked until maintenance finishes');
  const footerSubtitle =
    config.footerSubtitle?.trim() ||
    (isBn ? 'সমাধান হলে আপনাদের জানানো হবে। অনুগ্রহ করে ধৈর্য ধরুন।' : 'We will be back online shortly. Thank you for your patience.');

  const AdminFooterControls = () => (
    <div className="mt-5 mb-2 flex items-center justify-center gap-3 flex-wrap shrink-0">
      {previewMode && onClosePreview && (
        <button
          type="button"
          onClick={onClosePreview}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-bold backdrop-blur-md border border-white/35 shadow-lg cursor-pointer active:scale-95 transition-all"
        >
          <X className="w-3.5 h-3.5" />
          <span>{isBn ? 'প্রিভিউ বন্ধ করুন' : 'Close Preview'}</span>
        </button>
      )}
      {!previewMode && onAdminLoginClick && (
        <button
          type="button"
          onClick={onAdminLoginClick}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-extrabold backdrop-blur-md border border-white/40 shadow-lg cursor-pointer active:scale-95 transition-all"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>{isBn ? 'অ্যাডমিন প্রবেশ / লগইন' : 'Admin Access / Login'}</span>
        </button>
      )}
    </div>
  );

  // =========================================================================
  // TEMPLATE 1: EMERGENCY GOVT / OFFICIAL NOTICE (Faithful to attached reference)
  // =========================================================================
  if (tpl === 'emergency_govt') {
    return (
      <div
        className="fixed inset-0 z-[250] flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200"
        style={{
          background: 'radial-gradient(circle at top, #12336d 0%, #091d42 52%, #051128 100%)'
        }}
      >
        <div className="w-full max-w-[460px] rounded-[24px] overflow-hidden shadow-[0_30px_90px_-15px_rgba(0,0,0,0.75)] bg-white">
          {/* Crimson Header Banner with Circular ! Icon */}
          <div className="bg-[#DC2626] px-5 sm:px-7 py-4 sm:py-5 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-full bg-white text-[#DC2626] flex items-center justify-center shrink-0 shadow-sm font-black text-2xl leading-none">
              !
            </div>
            <h2 className="text-white text-xl sm:text-2xl font-extrabold tracking-tight truncate">
              {badge}
            </h2>
          </div>

          {/* White Content Body */}
          <div className="px-6 sm:px-8 pt-7 pb-6 text-center bg-white">
            {/* Two-Tone Centered Headline */}
            <h1 className="text-[24px] sm:text-[28px] font-black text-[#0F1E3D] leading-[1.3] tracking-tight">
              <span className="block">{hPrefix}</span>
              <span className="block mt-0.5">
                <span className="text-[#D91616]">{hHighlight}</span>{' '}
                <span>{hSuffix}</span>
              </span>
            </h1>

            {/* Short Red Pill Divider */}
            <div className="w-14 h-[4px] rounded-full bg-[#DC2626] mx-auto my-4" />

            {/* Explanatory Message with Highlighted Segment */}
            <p className="text-[14px] sm:text-[15px] text-[#334155] font-semibold leading-[1.7] max-w-[380px] mx-auto">
              {renderMessageWithHighlight(
                config.message,
                config.messageHighlight,
                'text-[#D91616] font-extrabold'
              )}
            </p>

            {/* Two Side-by-Side Stat / Info Cards */}
            {config.showBoxes && (
              <div className="grid grid-cols-2 gap-3.5 mt-6">
                <div className="bg-[#F2F5FA] rounded-2xl px-3 py-4 border-b-[3px] border-[#1D4ED8] shadow-2xs flex flex-col items-center justify-center">
                  <div className="text-[17px] sm:text-[20px] font-black text-[#D91616] leading-snug break-words">
                    {config.leftBoxTitle || 'v2.7.0'}
                  </div>
                  <div className="text-[11px] sm:text-[12px] font-semibold text-[#475569] mt-1 leading-snug">
                    {config.leftBoxSubtitle || (isBn ? 'আপডেট চলমান' : 'Update in progress')}
                  </div>
                </div>

                <div className="bg-[#F2F5FA] rounded-2xl px-3 py-4 border-b-[3px] border-[#1D4ED8] shadow-2xs flex flex-col items-center justify-center">
                  <div className="text-[17px] sm:text-[20px] font-black text-[#D91616] leading-snug break-words">
                    {config.rightBoxTitle || (isBn ? 'প্রত্যাশা টিম' : 'Tech Team')}
                  </div>
                  <div className="text-[11px] sm:text-[12px] font-semibold text-[#475569] mt-1 leading-snug">
                    {config.rightBoxSubtitle || (isBn ? 'বিষয়টি নিয়ে কাজ করছে' : 'Working on it')}
                  </div>
                </div>
              </div>
            )}

            {/* Optional Helpline Pill */}
            {(config.supportPhone || config.estimatedTime) && (
              <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                {config.estimatedTime && (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-100 text-[#0F1E3D] text-[11px] font-bold">
                    <Clock className="w-3 h-3 text-[#1D4ED8]" />
                    <span>{config.estimatedTime}</span>
                  </span>
                )}
                {config.supportPhone && (
                  <a
                    href={`tel:${config.supportPhone}`}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-50 text-[#D91616] text-[11px] font-bold hover:bg-rose-100 transition-colors"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{config.supportPhone}</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Deep Navy Footer Strip */}
          <div className="bg-[#0B1E40] px-5 sm:px-7 py-4 text-center">
            <p className="text-white text-[13px] sm:text-[14px] font-extrabold leading-snug">
              {footerTitle}
            </p>
            <p className="text-slate-300 text-[11px] sm:text-[12px] font-medium mt-1 leading-snug">
              {footerSubtitle}
            </p>
          </div>
        </div>

        <AdminFooterControls />
      </div>
    );
  }

  // =========================================================================
  // TEMPLATE 2: CYBER & TECH SHIELD
  // =========================================================================
  if (tpl === 'cyber_shield') {
    return (
      <div
        className="fixed inset-0 z-[250] bg-[#050b14] text-white flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200"
        style={{
          backgroundImage:
            'linear-gradient(rgba(56, 189, 248, 0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(56, 189, 248, 0.05) 1px, transparent 1px)',
          backgroundSize: '42px 42px'
        }}
      >
        <div className="w-full max-w-[460px] rounded-3xl bg-slate-900/90 backdrop-blur-xl border border-sky-400/30 shadow-[0_25px_80px_-20px_rgba(14,165,233,0.45)] overflow-hidden">
          <div className="px-6 py-4 bg-gradient-to-r from-sky-600/30 via-cyan-600/20 to-indigo-600/30 border-b border-sky-400/25 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <span className="text-sm font-extrabold text-sky-200 truncate">{badge}</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[10px] font-black shrink-0 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
              SHIELD LOCK
            </span>
          </div>

          <div className="p-6 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center mx-auto shadow-[0_0_30px_rgba(56,189,248,0.25)]">
              <Lock className="w-8 h-8 text-sky-300" />
            </div>

            <h1 className="text-2xl font-black tracking-tight text-white leading-snug">
              {hPrefix}{' '}
              <span className="text-sky-400">{hHighlight}</span>{' '}
              {hSuffix}
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {renderMessageWithHighlight(
                config.message,
                config.messageHighlight,
                'text-amber-300 font-extrabold'
              )}
            </p>

            {config.showBoxes && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-sky-500/25">
                  <div className="text-base font-black text-sky-300">{config.leftBoxTitle}</div>
                  <div className="text-[11px] text-slate-400 mt-1">{config.leftBoxSubtitle}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-sky-500/25">
                  <div className="text-base font-black text-cyan-300">{config.rightBoxTitle}</div>
                  <div className="text-[11px] text-slate-400 mt-1">{config.rightBoxSubtitle}</div>
                </div>
              </div>
            )}

            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full w-2/3 bg-gradient-to-r from-sky-400 via-cyan-300 to-indigo-400 rounded-full animate-pulse" />
            </div>
          </div>

          <div className="px-6 py-4 bg-slate-950/90 border-t border-sky-500/20 text-center">
            <p className="text-xs font-extrabold text-white">{footerTitle}</p>
            <p className="text-[11px] text-slate-400 mt-1">{footerSubtitle}</p>
            {config.supportPhone && (
              <p className="text-[11px] font-mono text-sky-400 mt-1.5 font-bold">
                Hotline: {config.supportPhone}
              </p>
            )}
          </div>
        </div>
        <AdminFooterControls />
      </div>
    );
  }

  // =========================================================================
  // TEMPLATE 3: SOFTWARE UPDATE PRO
  // =========================================================================
  if (tpl === 'software_update') {
    return (
      <div
        className="fixed inset-0 z-[250] flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200"
        style={{
          background: 'linear-gradient(145deg, #1e1b4b 0%, #312e81 50%, #0f172a 100%)'
        }}
      >
        <div className="w-full max-w-[460px] rounded-[28px] bg-white text-slate-900 shadow-2xl overflow-hidden">
          <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-blue-600 px-6 py-5 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center shrink-0">
                <RefreshCw className="w-6 h-6 text-white animate-spin" style={{ animationDuration: '4s' }} />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-black uppercase tracking-widest text-indigo-100 block">
                  SYSTEM UPDATE
                </span>
                <h2 className="text-lg font-black truncate">{badge}</h2>
              </div>
            </div>
            <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
          </div>

          <div className="p-6 text-center space-y-4">
            <h1 className="text-2xl font-black text-slate-900 leading-snug">
              {hPrefix}{' '}
              <span className="text-indigo-600">{hHighlight}</span>{' '}
              {hSuffix}
            </h1>

            <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
              {renderMessageWithHighlight(
                config.message,
                config.messageHighlight,
                'text-indigo-700 font-extrabold bg-indigo-50 px-1.5 py-0.5 rounded'
              )}
            </p>

            {config.showBoxes && (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200/80">
                  <div className="text-base font-black text-indigo-700">{config.leftBoxTitle}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{config.leftBoxSubtitle}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-violet-50/80 border border-violet-200/80">
                  <div className="text-base font-black text-violet-700">{config.rightBoxTitle}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{config.rightBoxSubtitle}</div>
                </div>
              </div>
            )}

            <div className="pt-1">
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full w-3/4 bg-gradient-to-r from-indigo-600 to-violet-600 rounded-full animate-pulse" />
              </div>
              {config.estimatedTime && (
                <p className="text-[11px] font-bold text-indigo-600 mt-2 flex items-center justify-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{config.estimatedTime}</span>
                </p>
              )}
            </div>
          </div>

          <div className="bg-slate-900 px-6 py-4 text-center text-white">
            <p className="text-xs font-extrabold">{footerTitle}</p>
            <p className="text-[11px] text-slate-300 mt-1">{footerSubtitle}</p>
          </div>
        </div>
        <AdminFooterControls />
      </div>
    );
  }

  // =========================================================================
  // TEMPLATE 4: MINIMAL BLACK & GOLD
  // =========================================================================
  if (tpl === 'minimal_luxury') {
    return (
      <div className="fixed inset-0 z-[250] bg-black text-white flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200">
        <div className="w-full max-w-[460px] rounded-[28px] bg-[#0B0B0E] border border-amber-500/40 shadow-[0_25px_80px_-20px_rgba(245,158,11,0.28)] overflow-hidden">
          <div className="px-6 py-4 border-b border-amber-500/25 bg-gradient-to-r from-amber-500/15 via-transparent to-amber-500/15 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-amber-500 text-black flex items-center justify-center shrink-0">
                <Crown className="w-5 h-5" />
              </div>
              <span className="text-sm font-black tracking-wide text-amber-300">{badge}</span>
            </div>
            <span className="text-[10px] font-extrabold text-amber-400/80 uppercase tracking-widest">
              PRIORITY NOTICE
            </span>
          </div>

          <div className="p-6 text-center space-y-4">
            <h1 className="text-2xl font-black text-white leading-snug">
              {hPrefix}{' '}
              <span className="text-amber-400">{hHighlight}</span>{' '}
              {hSuffix}
            </h1>

            <div className="w-16 h-0.5 bg-gradient-to-r from-transparent via-amber-400 to-transparent mx-auto" />

            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
              {renderMessageWithHighlight(
                config.message,
                config.messageHighlight,
                'text-amber-300 font-extrabold'
              )}
            </p>

            {config.showBoxes && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-2xl bg-zinc-900 border border-amber-500/25">
                  <div className="text-base font-black text-amber-400">{config.leftBoxTitle}</div>
                  <div className="text-[11px] text-zinc-400 mt-1">{config.leftBoxSubtitle}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-zinc-900 border border-amber-500/25">
                  <div className="text-base font-black text-amber-400">{config.rightBoxTitle}</div>
                  <div className="text-[11px] text-zinc-400 mt-1">{config.rightBoxSubtitle}</div>
                </div>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-zinc-950 border-t border-amber-500/20 text-center">
            <p className="text-xs font-extrabold text-amber-200">{footerTitle}</p>
            <p className="text-[11px] text-zinc-400 mt-1">{footerSubtitle}</p>
          </div>
        </div>
        <AdminFooterControls />
      </div>
    );
  }

  // =========================================================================
  // TEMPLATE 5: AMBER MAINTENANCE ALERT
  // =========================================================================
  if (tpl === 'amber_warning') {
    return (
      <div
        className="fixed inset-0 z-[250] flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200"
        style={{
          background: 'linear-gradient(155deg, #431407 0%, #1c1917 65%, #0c0a09 100%)'
        }}
      >
        <div className="w-full max-w-[460px] rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden border-2 border-amber-500/60">
          <div className="bg-gradient-to-r from-amber-500 to-orange-600 px-6 py-4 text-white flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-lg font-black truncate">{badge}</h2>
          </div>

          <div className="p-6 text-center space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-extrabold">
              <AlertTriangle className="w-3.5 h-3.5 text-orange-600" />
              <span>{isBn ? 'রক্ষণাবেক্ষণ ও উন্নয়ন কাজ' : 'Maintenance & Upgrade'}</span>
            </div>

            <h1 className="text-2xl font-black text-slate-900 leading-snug">
              {hPrefix}{' '}
              <span className="text-orange-600">{hHighlight}</span>{' '}
              {hSuffix}
            </h1>

            <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
              {renderMessageWithHighlight(
                config.message,
                config.messageHighlight,
                'text-orange-700 font-extrabold'
              )}
            </p>

            {config.showBoxes && (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-amber-50 border-b-[3px] border-orange-500">
                  <div className="text-base font-black text-orange-700">{config.leftBoxTitle}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{config.leftBoxSubtitle}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-amber-50 border-b-[3px] border-orange-500">
                  <div className="text-base font-black text-orange-700">{config.rightBoxTitle}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{config.rightBoxSubtitle}</div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-stone-900 px-6 py-4 text-center text-white">
            <p className="text-xs font-extrabold text-amber-200">{footerTitle}</p>
            <p className="text-[11px] text-stone-300 mt-1">{footerSubtitle}</p>
          </div>
        </div>
        <AdminFooterControls />
      </div>
    );
  }

  // =========================================================================
  // TEMPLATE 6: EMERALD SAFE UPGRADE
  // =========================================================================
  if (tpl === 'emerald_safe') {
    return (
      <div
        className="fixed inset-0 z-[250] flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200"
        style={{
          background: 'linear-gradient(155deg, #022c22 0%, #064e3b 50%, #0f172a 100%)'
        }}
      >
        <div className="w-full max-w-[460px] rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden">
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-4 text-white flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <h2 className="text-lg font-black truncate">{badge}</h2>
          </div>

          <div className="p-6 text-center space-y-4">
            <h1 className="text-2xl font-black text-slate-900 leading-snug">
              {hPrefix}{' '}
              <span className="text-emerald-600">{hHighlight}</span>{' '}
              {hSuffix}
            </h1>

            <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
              {renderMessageWithHighlight(
                config.message,
                config.messageHighlight,
                'text-emerald-700 font-extrabold'
              )}
            </p>

            {config.showBoxes && (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <div className="text-base font-black text-emerald-700">{config.leftBoxTitle}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{config.leftBoxSubtitle}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200">
                  <div className="text-base font-black text-teal-700">{config.rightBoxTitle}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{config.rightBoxSubtitle}</div>
                </div>
              </div>
            )}

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{isBn ? 'আপনার সকল হিসাব ও ডেটা ১০০% নিরাপদ রয়েছে' : 'All accounts & financial records are 100% safe'}</span>
            </div>
          </div>

          <div className="bg-emerald-950 px-6 py-4 text-center text-white">
            <p className="text-xs font-extrabold">{footerTitle}</p>
            <p className="text-[11px] text-emerald-200/80 mt-1">{footerSubtitle}</p>
          </div>
        </div>
        <AdminFooterControls />
      </div>
    );
  }

  // =========================================================================
  // TEMPLATE 7: CRIMSON RED ALERT LOCKDOWN
  // =========================================================================
  return (
    <div
      className="fixed inset-0 z-[250] flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6 py-8 overflow-y-auto select-none animate-in fade-in duration-200"
      style={{
        background: 'radial-gradient(circle at top, #7f1d1d 0%, #450a0a 55%, #09090b 100%)'
      }}
    >
      <div className="w-full max-w-[460px] rounded-3xl bg-zinc-950 border border-rose-500/40 text-white shadow-[0_25px_90px_-15px_rgba(225,29,72,0.5)] overflow-hidden">
        <div className="bg-gradient-to-r from-rose-700 via-red-600 to-rose-700 px-6 py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-6 h-6 text-white shrink-0 animate-pulse" />
            <h2 className="text-lg font-black text-white truncate">{badge}</h2>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-black/30 text-[10px] font-black text-rose-100 shrink-0">
            LOCKED
          </span>
        </div>

        <div className="p-6 text-center space-y-4">
          <h1 className="text-2xl font-black text-white leading-snug">
            {hPrefix}{' '}
            <span className="text-rose-400">{hHighlight}</span>{' '}
            {hSuffix}
          </h1>

          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            {renderMessageWithHighlight(
              config.message,
              config.messageHighlight,
              'text-rose-400 font-extrabold'
            )}
          </p>

          {config.showBoxes && (
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/30">
                <div className="text-base font-black text-rose-300">{config.leftBoxTitle}</div>
                <div className="text-[11px] text-zinc-300 mt-1">{config.leftBoxSubtitle}</div>
              </div>
              <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/30">
                <div className="text-base font-black text-rose-300">{config.rightBoxTitle}</div>
                <div className="text-[11px] text-zinc-300 mt-1">{config.rightBoxSubtitle}</div>
              </div>
            </div>
          )}

          {config.supportPhone && (
            <a
              href={`tel:${config.supportPhone}`}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-600/25 border border-rose-500/40 text-rose-200 text-xs font-bold"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{config.supportPhone}</span>
            </a>
          )}
        </div>

        <div className="bg-black/80 px-6 py-4 border-t border-rose-900/50 text-center">
          <p className="text-xs font-extrabold text-rose-200">{footerTitle}</p>
          <p className="text-[11px] text-zinc-400 mt-1">{footerSubtitle}</p>
        </div>
      </div>
      <AdminFooterControls />
    </div>
  );
};
