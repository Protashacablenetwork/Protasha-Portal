import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Calculator,
  ChevronRight,
  Headphones,
  Layers,
  UserCheck,
  Zap
} from 'lucide-react';
import { Language, SubAdminPermissionKey, UserSession } from '../types';
import { sounds } from '../utils/audio';
import { toBengaliNumber } from '../utils/formatters';
import { isStaffSessionActive } from '../utils/permissions';
import { useUiDesign } from '../utils/uiDesignPresets';
import { getBillManagerLogoUrl } from '../portals/billManager/utils';

interface PrimaryFeatureCardsProps {
  lang: Language;
  user?: UserSession | null;
  serviceStatuses: Record<string, any>;
  onOpenBillManager: () => void;
  onOpenAyByay: () => void;
  onOpenQuickHisab: () => void;
}

export const PrimaryFeatureCards: React.FC<PrimaryFeatureCardsProps> = ({
  lang,
  user,
  serviceStatuses,
  onOpenBillManager,
  onOpenAyByay,
  onOpenQuickHisab
}) => {
  const { designId } = useUiDesign();
  const isBn = lang === 'bn';

  const isStaff = isStaffSessionActive(user);
  const canViewAll = isStaff || user?.role === 'admin' || user?.role === 'sub-admin';
  const isRoleBlocked = (_key: SubAdminPermissionKey) => false;

  const isBillRestricted = !canViewAll && isRoleBlocked('billManager');
  const isAyByayRestricted = !canViewAll && isRoleBlocked('ayByay');
  const isQuickHisabRestricted = !canViewAll && isRoleBlocked('quickHisab');

  const isBillLocked =
    !canViewAll &&
    (isBillRestricted ||
      serviceStatuses.billManager?.isActive === false ||
      String(serviceStatuses.billManager?.isActive) === 'false');
  const isAyByayLocked =
    !canViewAll &&
    (isAyByayRestricted ||
      serviceStatuses.ayByay?.isActive === false ||
      String(serviceStatuses.ayByay?.isActive) === 'false');
  const isQuickHisabLocked =
    !canViewAll &&
    (isQuickHisabRestricted ||
      serviceStatuses.quickHisab?.isActive === false ||
      String(serviceStatuses.quickHisab?.isActive) === 'false');

  const defaultBillLogo = getBillManagerLogoUrl();
  const rawBillLogo = serviceStatuses.billManager?.logoUrl;
  const billLogoSrc =
    !rawBillLogo || String(rawBillLogo).includes('bill-manager.ai.studio')
      ? defaultBillLogo
      : rawBillLogo;
  const ayByayLogoSrc =
    serviceStatuses.ayByay?.logoUrl ||
    'https://i.ibb.co/0jZfwH1s/file-0000000079b4821185e81949d65e68d5.png';

  const billTitle = isBn ? 'বিল ম্যানেজমেন্ট প্রো' : 'Bill Management Pro';
  const billShort = isBn ? 'বিল প্রো' : 'Bill Pro';
  const billDesc = isBillRestricted
    ? isBn
      ? 'অনুমতি সীমাবদ্ধ'
      : 'Restricted'
    : isBn
      ? 'স্মার্ট বিলিং ও কালেকশন'
      : 'Smart Billing System';

  const ayTitle = isBn ? 'আয়-ব্যয় হিসাব' : 'Income-Expense';
  const ayShort = isBn ? 'আয়-ব্যয়' : 'Ledger';
  const ayDesc = isAyByayRestricted
    ? isBn
      ? 'অনুমতি সীমাবদ্ধ'
      : 'Restricted'
    : isBn
      ? 'স্মার্ট দৈনন্দিন খাতা'
      : 'Daily Accounts';

  const quickTitle = isBn ? 'কুইক হিসাব' : 'Quick Hisab';
  const quickDesc = isQuickHisabLocked
    ? isBn
      ? 'সাময়িকভাবে বন্ধ'
      : 'Offline'
    : isBn
      ? 'আয়-ব্যয় ও ১২.৫ শেয়ার বণ্টন'
      : '12.5 Shares Profit Dashboard';

  // 1. PASTEL BENTO: Stacked Pastel Tinted Horizontal Strips with Monochrome Action Pills
  if (designId === 'pastel_bento') {
    const items = [
      {
        id: 'bill',
        title: billTitle,
        desc: billDesc,
        locked: isBillLocked,
        onClick: onOpenBillManager,
        bg: 'bg-[#EDE9FE] dark:bg-violet-950/60 border-violet-200/80 dark:border-violet-800/60',
        iconBg: 'bg-white dark:bg-violet-900/70',
        icon: (
          <img
            src={billLogoSrc}
            alt={billTitle}
            className="w-6 h-6 object-contain rounded-lg"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = defaultBillLogo;
            }}
          />
        )
      },
      {
        id: 'ay',
        title: ayTitle,
        desc: ayDesc,
        locked: isAyByayLocked,
        onClick: onOpenAyByay,
        bg: 'bg-[#CCFBF1] dark:bg-teal-950/60 border-teal-200/80 dark:border-teal-800/60',
        iconBg: 'bg-white dark:bg-teal-900/70',
        icon: <img src={ayByayLogoSrc} alt={ayTitle} className="w-6 h-6 object-contain rounded-lg" />
      },
      {
        id: 'quick',
        title: quickTitle,
        desc: quickDesc,
        locked: isQuickHisabLocked,
        onClick: onOpenQuickHisab,
        bg: 'bg-[#FFEDD5] dark:bg-orange-950/55 border-orange-200/80 dark:border-orange-800/60',
        iconBg: 'bg-orange-500 text-white',
        icon: <Calculator className="w-5 h-5" />
      }
    ];

    return (
      <div className="px-4 pt-1 pb-2.5 select-none space-y-2.5">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              sounds.playTap();
              item.onClick();
            }}
            className={`app-theme-card w-full text-left rounded-[24px] p-3.5 border flex items-center justify-between gap-3 cursor-pointer active:scale-[0.985] transition-all ${
              item.locked ? 'opacity-65 grayscale bg-slate-200 dark:bg-slate-800 border-slate-300' : item.bg
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shadow-xs shrink-0 ${item.iconBg}`}>
                {item.icon}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">{item.title}</h3>
                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">{item.desc}</p>
              </div>
            </div>
            <span className="px-3.5 py-2 rounded-full bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs font-extrabold shrink-0 shadow-xs">
              {isBn ? 'খুলুন' : 'Open'}
            </span>
          </button>
        ))}
      </div>
    );
  }

  // 2. SKY GLASSMORPHISM: 3-Column Translucent Frosted Glass Tiles
  if (designId === 'sky_glass') {
    const cards = [
      {
        key: 'bill',
        title: billShort,
        sub: isBn ? 'বিলিং' : 'Billing',
        locked: isBillLocked,
        onClick: onOpenBillManager,
        ring: 'from-orange-400 to-amber-500',
        content: (
          <img
            src={billLogoSrc}
            alt={billShort}
            className="w-6 h-6 object-contain rounded-lg"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = defaultBillLogo;
            }}
          />
        )
      },
      {
        key: 'ay',
        title: ayShort,
        sub: isBn ? 'ক্যাশ খাতা' : 'Cashbook',
        locked: isAyByayLocked,
        onClick: onOpenAyByay,
        ring: 'from-emerald-400 to-teal-500',
        content: <img src={ayByayLogoSrc} alt={ayShort} className="w-6 h-6 object-contain rounded-lg" />
      },
      {
        key: 'quick',
        title: quickTitle,
        sub: isBn ? 'শেয়ার ১২.৫' : 'Shares',
        locked: isQuickHisabLocked,
        onClick: onOpenQuickHisab,
        ring: 'from-sky-400 to-indigo-500',
        content: <Calculator className="w-5 h-5 text-white" />
      }
    ];

    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-3 gap-2.5">
          {cards.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => {
                sounds.playTap();
                c.onClick();
              }}
              className={`app-theme-card min-h-[112px] p-3 rounded-[24px] bg-white/65 dark:bg-slate-900/60 backdrop-blur-xl border border-white/80 dark:border-sky-400/25 shadow-sm flex flex-col items-center justify-center text-center gap-2 cursor-pointer active:scale-95 transition-all ${
                c.locked ? 'grayscale opacity-65' : ''
              }`}
            >
              <div className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${c.ring} p-2 flex items-center justify-center shadow-md`}>
                {c.content}
              </div>
              <div className="min-w-0 w-full">
                <h3 className="text-xs font-black text-slate-900 dark:text-white truncate">{c.title}</h3>
                <p className="text-[10px] font-semibold text-sky-800 dark:text-sky-300 truncate">{c.sub}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 3. INDIGO CLOUD STUDIO: 3-Column Upright App Shortcut Tiles
  if (designId === 'indigo_cloud') {
    const shortcuts = [
      {
        key: 'bill',
        title: billShort,
        sub: isBn ? 'বিলিং প্রো' : 'Smart Billing',
        locked: isBillLocked,
        onClick: onOpenBillManager,
        badge: 'bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-orange-500/25',
        icon: <Zap className="w-6 h-6" />
      },
      {
        key: 'ay',
        title: ayShort,
        sub: isBn ? 'দৈনিক খাতা' : 'Accounts',
        locked: isAyByayLocked,
        onClick: onOpenAyByay,
        badge: 'bg-gradient-to-br from-teal-500 to-emerald-500 text-white shadow-teal-500/25',
        icon: <Layers className="w-6 h-6" />
      },
      {
        key: 'quick',
        title: quickTitle,
        sub: isBn ? '১২.৫ শেয়ার' : 'Quick Shares',
        locked: isQuickHisabLocked,
        onClick: onOpenQuickHisab,
        badge: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-indigo-500/25',
        icon: <Calculator className="w-6 h-6" />
      }
    ];

    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-3 gap-2.5">
          {shortcuts.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => {
                sounds.playTap();
                s.onClick();
              }}
              className={`app-theme-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 shadow-xs hover:shadow-md flex flex-col items-center text-center gap-2 cursor-pointer active:scale-95 transition-all ${
                s.locked ? 'grayscale opacity-65' : ''
              }`}
            >
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-md ${s.badge}`}>
                {s.icon}
              </div>
              <div className="min-w-0 w-full">
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{s.title}</h3>
                <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">{s.sub}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 4. ORANGE WIDGET BOARD: Asymmetric Split Hero Card (Left Tall Sky Card + Right Stacked Mini Widgets)
  if (designId === 'widget_orange') {
    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-2 gap-2.5">
          {/* Left Tall Showcase Card: Bill Management Pro */}
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenBillManager();
            }}
            className={`app-theme-card row-span-2 text-left rounded-[28px] p-4 flex flex-col justify-between min-h-[172px] shadow-md cursor-pointer active:scale-[0.98] transition-all ${
              isBillLocked
                ? 'bg-slate-400 grayscale text-white'
                : 'bg-gradient-to-b from-[#BAE6FD] via-[#38BDF8] to-[#0284C7] text-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-2xl bg-white/95 p-1 flex items-center justify-center shadow-sm">
                <img
                  src={billLogoSrc}
                  alt={billTitle}
                  className="w-full h-full object-contain rounded-lg"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = defaultBillLogo;
                  }}
                />
              </div>
              <span className="w-7 h-7 rounded-full bg-white/25 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4 text-white" />
              </span>
            </div>

            <div className="mt-4">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-950/80 dark:text-sky-100 bg-white/45 px-2 py-0.5 rounded-full">
                {isBn ? 'মূল পোর্টাল' : 'Core Portal'}
              </span>
              <h3 className="text-base font-black text-white leading-snug mt-2 drop-shadow-xs">
                {billTitle}
              </h3>
              <p className="text-[11px] font-semibold text-sky-50 mt-0.5">{billDesc}</p>
            </div>
          </button>

          {/* Right Top Mini Widget: Ay-Byay */}
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenAyByay();
            }}
            className={`app-theme-card text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3 shadow-xs flex flex-col justify-between min-h-[80px] cursor-pointer active:scale-[0.98] transition-all ${
              isAyByayLocked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-900 dark:text-white truncate">{ayTitle}</span>
              <ArrowRight className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            </div>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-1">{ayDesc}</p>
          </button>

          {/* Right Bottom Mini Widget: Quick Hisab */}
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenQuickHisab();
            }}
            className={`app-theme-card text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3 shadow-xs flex flex-col justify-between min-h-[80px] cursor-pointer active:scale-[0.98] transition-all ${
              isQuickHisabLocked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-900 dark:text-white truncate">{quickTitle}</span>
              <Calculator className="w-3.5 h-3.5 text-orange-500 shrink-0" />
            </div>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-1">
              {isBn ? '১২.৫ শেয়ার বণ্টন' : '12.5 Shares Split'}
            </p>
          </button>
        </div>
      </div>
    );
  }

  // 5. VIOLET SMART PANEL: 3-Column Saturated Amber / Pink / Teal Pastel Trio with White Action Chips
  if (designId === 'violet_storage') {
    const trio = [
      {
        key: 'bill',
        title: billShort,
        sub: isBn ? 'বিল কালেকশন' : 'Billing',
        bg: 'from-[#F59E0B] to-[#D97706]',
        textTint: 'text-amber-700',
        locked: isBillLocked,
        onClick: onOpenBillManager
      },
      {
        key: 'ay',
        title: ayShort,
        sub: isBn ? 'ক্যাশ খাতা' : 'Ledger',
        bg: 'from-[#EC4899] to-[#DB2777]',
        textTint: 'text-pink-700',
        locked: isAyByayLocked,
        onClick: onOpenAyByay
      },
      {
        key: 'quick',
        title: quickTitle,
        sub: isBn ? 'শেয়ার হিসাব' : 'Shares',
        bg: 'from-[#14B8A6] to-[#0D9488]',
        textTint: 'text-teal-700',
        locked: isQuickHisabLocked,
        onClick: onOpenQuickHisab
      }
    ];

    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-3 gap-2">
          {trio.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => {
                sounds.playTap();
                c.onClick();
              }}
              className={`app-theme-card rounded-[24px] p-3 text-left text-white bg-gradient-to-br ${c.bg} shadow-md flex flex-col justify-between min-h-[126px] cursor-pointer active:scale-95 transition-all ${
                c.locked ? 'grayscale opacity-65' : ''
              }`}
            >
              <div>
                <h3 className="text-xs sm:text-sm font-black leading-tight">{c.title}</h3>
                <p className="text-[10px] text-white/90 font-medium mt-0.5 truncate">{c.sub}</p>
              </div>
              <span className={`mt-3 w-full py-1.5 rounded-full bg-white text-center text-[11px] font-black shadow-xs ${c.textTint}`}>
                {isBn ? 'খুলুন' : 'Open'}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 6. AZURE TELEMETRY: Wide Horizontal Striped Telemetry Bar Rows
  if (designId === 'azure_telemetry') {
    const strips = [
      {
        key: 'bill',
        title: billTitle,
        sub: billDesc,
        pct: 84,
        barColor: 'bg-sky-500',
        iconBg: 'bg-sky-100 dark:bg-sky-900/60 text-sky-600 dark:text-sky-300',
        locked: isBillLocked,
        onClick: onOpenBillManager,
        icon: <Zap className="w-5 h-5" />
      },
      {
        key: 'ay',
        title: ayTitle,
        sub: ayDesc,
        pct: 68,
        barColor: 'bg-emerald-500',
        iconBg: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300',
        locked: isAyByayLocked,
        onClick: onOpenAyByay,
        icon: <Layers className="w-5 h-5" />
      },
      {
        key: 'quick',
        title: quickTitle,
        sub: quickDesc,
        pct: 92,
        barColor: 'bg-orange-500',
        iconBg: 'bg-orange-100 dark:bg-orange-900/60 text-orange-600 dark:text-orange-300',
        locked: isQuickHisabLocked,
        onClick: onOpenQuickHisab,
        icon: <Calculator className="w-5 h-5" />
      }
    ];

    return (
      <div className="px-4 pt-1 pb-3 select-none space-y-2.5">
        {strips.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => {
              sounds.playTap();
              s.onClick();
            }}
            className={`app-theme-card w-full text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3.5 shadow-xs flex items-center gap-3 cursor-pointer active:scale-[0.985] transition-all ${
              s.locked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${s.iconBg}`}>
              {s.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">{s.title}</h3>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">{s.sub}</p>
              <div className="mt-2 w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div style={{ width: `${s.pct}%` }} className={`h-full rounded-full ${s.barColor}`} />
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  }

  // 7. EMERALD BANKING SUITE: 3-Column Gold-Trimmed Banking Deck
  if (designId === 'emerald_islamic') {
    const tiles = [
      {
        key: 'bill',
        title: billShort,
        sub: isBn ? 'স্মার্ট বিল' : 'Billing',
        locked: isBillLocked,
        onClick: onOpenBillManager,
        icon: <Zap className="w-5 h-5 text-emerald-700 dark:text-emerald-300" />
      },
      {
        key: 'ay',
        title: ayShort,
        sub: isBn ? 'আয়-ব্যয়' : 'Ledger',
        locked: isAyByayLocked,
        onClick: onOpenAyByay,
        icon: <Layers className="w-5 h-5 text-emerald-700 dark:text-emerald-300" />
      },
      {
        key: 'quick',
        title: quickTitle,
        sub: isBn ? 'শেয়ার ১২.৫' : 'Shares',
        locked: isQuickHisabLocked,
        onClick: onOpenQuickHisab,
        icon: <Calculator className="w-5 h-5 text-amber-600 dark:text-amber-300" />
      }
    ];

    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-3 gap-2.5">
          {tiles.map((tItem) => (
            <button
              key={tItem.key}
              type="button"
              onClick={() => {
                sounds.playTap();
                tItem.onClick();
              }}
              className={`app-theme-card rounded-2xl bg-white dark:bg-slate-900 border-t-2 border-t-amber-500 border border-emerald-200/80 dark:border-emerald-800/70 p-3 shadow-xs flex flex-col items-center text-center gap-2 cursor-pointer active:scale-95 transition-all ${
                tItem.locked ? 'grayscale opacity-65' : ''
              }`}
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-800 flex items-center justify-center">
                {tItem.icon}
              </div>
              <div className="min-w-0 w-full">
                <h3 className="text-xs font-black text-slate-900 dark:text-white truncate">{tItem.title}</h3>
                <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 truncate">{tItem.sub}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 8. OBSIDIAN EXECUTIVE LUXE: Wide Editorial Stack
  if (designId === 'obsidian_luxe') {
    const stack = [
      { key: 'bill', title: billTitle, desc: billDesc, locked: isBillLocked, onClick: onOpenBillManager, icon: <Zap className="w-5 h-5 text-amber-300" /> },
      { key: 'ay', title: ayTitle, desc: ayDesc, locked: isAyByayLocked, onClick: onOpenAyByay, icon: <Layers className="w-5 h-5 text-amber-300" /> },
      { key: 'quick', title: quickTitle, desc: quickDesc, locked: isQuickHisabLocked, onClick: onOpenQuickHisab, icon: <Calculator className="w-5 h-5 text-amber-300" /> }
    ];

    return (
      <div className="px-4 pt-1 pb-3 select-none space-y-2.5">
        {stack.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              sounds.playTap();
              item.onClick();
            }}
            className={`app-theme-card w-full text-left rounded-2xl bg-gradient-to-r from-[#18181B] to-[#27272A] text-white border border-amber-500/30 p-3.5 shadow-md flex items-center justify-between gap-3 cursor-pointer active:scale-[0.985] transition-all ${
              item.locked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                {item.icon}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-white truncate">{item.title}</h3>
                <p className="text-[11px] text-zinc-300 truncate">{item.desc}</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-amber-300 shrink-0" />
          </button>
        ))}
      </div>
    );
  }

  // 9. MINIMAL NORDIC SWISS: Architectural 1 + 2 Bento
  if (designId === 'minimal_nordic') {
    return (
      <div className="px-4 pt-1 pb-3 select-none space-y-2.5">
        {/* Top Full-Width Architectural Dark Ink Card */}
        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            onOpenBillManager();
          }}
          className={`app-theme-card w-full text-left rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 p-4 flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition-all ${
            isBillLocked ? 'grayscale opacity-65' : ''
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white p-1 flex items-center justify-center shrink-0">
              <img
                src={billLogoSrc}
                alt={billTitle}
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = defaultBillLogo;
                }}
              />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">{billTitle}</h3>
              <p className="text-[11px] opacity-80 truncate">{billDesc}</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>

        {/* Bottom 2 Crisp Hairline Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenAyByay();
            }}
            className={`app-theme-card text-left rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 p-3.5 flex flex-col justify-between min-h-[88px] cursor-pointer active:scale-[0.99] transition-all ${
              isAyByayLocked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <Layers className="w-4 h-4 text-rose-600" />
              <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />
            </div>
            <div className="mt-2">
              <h3 className="text-xs font-black text-zinc-900 dark:text-white truncate">{ayTitle}</h3>
              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">{ayDesc}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenQuickHisab();
            }}
            className={`app-theme-card text-left rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 p-3.5 flex flex-col justify-between min-h-[88px] cursor-pointer active:scale-[0.99] transition-all ${
              isQuickHisabLocked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <Calculator className="w-4 h-4 text-zinc-900 dark:text-white" />
              <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />
            </div>
            <div className="mt-2">
              <h3 className="text-xs font-black text-zinc-900 dark:text-white truncate">{quickTitle}</h3>
              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                {isBn ? '১২.৫ শেয়ার' : '12.5 Shares'}
              </p>
            </div>
          </button>
        </div>
      </div>
    );
  }

  // 10. CLASSIC PROTASHA (Default 2 + 1 Signature Portal Layout Preserved)
  return (
    <div className="px-4 pt-1 pb-3 select-none space-y-2.5 sm:space-y-3.5">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
        <div
          onClick={() => {
            sounds.playTap();
            onOpenBillManager();
          }}
          role="button"
          tabIndex={0}
          className={`group relative overflow-hidden rounded-3xl p-3 sm:p-4 text-white shadow-md cursor-pointer border active:scale-[0.98] transition-all flex flex-col justify-between min-h-[105px] sm:min-h-[115px] ${
            isBillLocked
              ? 'bg-slate-500/80 grayscale border-slate-400/30'
              : 'bg-gradient-to-br from-[#9A3412] via-[#C2410C] to-[#F97316] shadow-orange-950/35 border-orange-300/40 hover:shadow-lg hover:shadow-orange-900/45'
          }`}
        >
          <div className="absolute right-2 -bottom-1 text-orange-100/15 pointer-events-none group-hover:text-orange-100/25 transition-colors">
            <Zap className="w-14 h-14 sm:w-18 sm:h-18 stroke-[1.2]" />
          </div>

          <div className="flex items-center justify-between relative z-10">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-white shadow-xs p-0.5 flex items-center justify-center border border-orange-200/70 overflow-hidden shrink-0 group-hover:scale-105 transition-transform">
              <img
                src={billLogoSrc}
                alt="বিল ম্যানেজমেন্ট প্রো লোগো"
                className="w-full h-full object-contain rounded-lg"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = defaultBillLogo;
                }}
              />
            </div>
            {isBillRestricted ? (
              <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-black/40 text-white">
                {isBn ? 'সীমিত' : 'Locked'}
              </span>
            ) : (
              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white/15 backdrop-blur-md flex items-center justify-center text-orange-50 group-hover:translate-x-0.5 transition-transform">
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </div>
            )}
          </div>

          <div className="relative z-10 mt-2">
            <h3 className="text-xs sm:text-sm md:text-base font-black tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.38)] leading-snug">
              {billTitle}
            </h3>
            <p className="text-[10px] sm:text-[11px] text-orange-50/95 font-medium mt-0.5 truncate drop-shadow-[0_1px_1px_rgba(0,0,0,0.22)]">
              {billDesc}
            </p>
          </div>
        </div>

        <div
          onClick={() => {
            sounds.playTap();
            onOpenAyByay();
          }}
          role="button"
          tabIndex={0}
          className={`group relative overflow-hidden rounded-3xl p-3 sm:p-4 text-white shadow-md cursor-pointer border active:scale-[0.98] transition-all flex flex-col justify-between min-h-[105px] sm:min-h-[115px] ${
            isAyByayLocked
              ? 'bg-slate-600/90 grayscale border-slate-500/40'
              : 'bg-gradient-to-br from-[#0F172A] via-[#1E1B4B] to-[#0F766E] shadow-teal-950/30 border-teal-500/30 hover:shadow-lg hover:shadow-teal-900/40'
          }`}
        >
          <div className="absolute right-2 -bottom-1 text-teal-400/10 pointer-events-none group-hover:text-teal-400/15 transition-colors">
            <Layers className="w-14 h-14 sm:w-18 sm:h-18 stroke-[1.2]" />
          </div>

          <div className="flex items-center justify-between relative z-10">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-white shadow-xs p-0.5 flex items-center justify-center border border-teal-400/40 overflow-hidden shrink-0 group-hover:scale-105 transition-transform">
              <img src={ayByayLogoSrc} alt="আয়-ব্যয় লোগো" className="w-full h-full object-contain rounded-lg" />
            </div>
            {isAyByayRestricted ? (
              <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-black/35 text-white">
                {isBn ? 'সীমিত' : 'Locked'}
              </span>
            ) : (
              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center text-teal-300 group-hover:translate-x-0.5 transition-transform">
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </div>
            )}
          </div>

          <div className="relative z-10 mt-2">
            <h3 className="text-xs sm:text-sm md:text-base font-black tracking-tight drop-shadow-xs leading-snug">
              <span className="text-emerald-400">{isBn ? 'আয়' : 'Income'}</span>
              <span className="text-slate-400">-</span>
              <span className="text-rose-400">{isBn ? 'ব্যয়' : 'Expense'}</span>
              <span className="text-white ml-1">{isBn ? 'হিসাব' : 'Ledger'}</span>
            </h3>
            <p className="text-[10px] sm:text-[11px] text-slate-300 font-medium mt-0.5 truncate">{ayDesc}</p>
          </div>
        </div>
      </div>

      <div
        onClick={() => {
          sounds.playTap();
          onOpenQuickHisab();
        }}
        role="button"
        tabIndex={0}
        style={
          !isQuickHisabLocked
            ? {
                borderColor: 'rgba(var(--brand-ring-rgb), 0.38)'
              }
            : undefined
        }
        className={`group relative overflow-hidden rounded-3xl p-4 sm:p-5 text-white shadow-md cursor-pointer border active:scale-[0.99] transition-all flex items-center justify-between min-h-[90px] ${
          isQuickHisabLocked
            ? 'bg-slate-700/80 grayscale border-slate-600/30 shadow-none'
            : 'bg-gradient-to-r from-[#0f172a] via-[#1e293b] to-[#0f172a] hover:shadow-xl'
        }`}
      >
        <div className="absolute right-[-5%] top-[-20%] opacity-10 pointer-events-none">
          <Calculator className="w-24 h-24 stroke-[1]" />
        </div>

        <div className="flex items-center gap-4 relative z-10">
          <div
            style={
              !isQuickHisabLocked
                ? {
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--brand-on-primary, #ffffff)',
                    borderColor: 'rgba(255,255,255,0.22)'
                  }
                : undefined
            }
            className={`w-12 h-12 rounded-2xl flex items-center justify-center border group-hover:scale-105 transition-transform shadow-sm ${
              isQuickHisabLocked ? 'bg-slate-600/40 text-slate-300 border-slate-500/30' : ''
            }`}
          >
            <Calculator className="w-7 h-7 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-black tracking-tight text-white leading-tight">
                {quickTitle}
              </h3>
              {isQuickHisabLocked && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-600">
                  {isBn ? 'বন্ধ রয়েছে' : 'Offline'}
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-200 font-medium mt-0.5">
              {isBn ? 'কোম্পানি আয়-ব্যয় ও ১২.৫ শেয়ার বণ্টন ড্যাশবোর্ড' : 'Company Income-Expense & 12.5 Shares Profit Dashboard'}
            </p>
          </div>
        </div>

        <div className="w-8 h-8 rounded-full bg-white/15 backdrop-blur-md flex items-center justify-center text-white group-hover:translate-x-1 transition-transform relative z-10">
          <ArrowRight className="w-4 h-4 stroke-[3]" />
        </div>
      </div>
    </div>
  );
};

interface OperationsHubCardsProps {
  lang: Language;
  user?: UserSession | null;
  serviceStatuses?: Record<string, any>;
  openTicketsCount?: number;
  todayPresentCount?: number;
  totalStaffCount?: number;
  onOpenSupportTickets?: () => void;
  onOpenStaffAttendance?: () => void;
}

export const OperationsHubCards: React.FC<OperationsHubCardsProps> = ({
  lang,
  user,
  serviceStatuses = {},
  openTicketsCount = 0,
  todayPresentCount = 0,
  totalStaffCount = 0,
  onOpenSupportTickets,
  onOpenStaffAttendance
}) => {
  const { designId } = useUiDesign();
  if (!onOpenSupportTickets && !onOpenStaffAttendance) return null;

  const isBn = lang === 'bn';
  const isStaff = isStaffSessionActive(user);
  const canViewAll = isStaff || user?.role === 'admin' || user?.role === 'sub-admin';

  const isTicketsLocked =
    !canViewAll &&
    (serviceStatuses.supportTickets?.isActive === false ||
      String(serviceStatuses.supportTickets?.isActive) === 'false');
  const isAttendanceLocked =
    !canViewAll &&
    (serviceStatuses.staffAttendance?.isActive === false ||
      String(serviceStatuses.staffAttendance?.isActive) === 'false');

  const ticketBadge =
    openTicketsCount > 0
      ? isBn
        ? toBengaliNumber(openTicketsCount)
        : openTicketsCount
      : null;

  const attBadge =
    totalStaffCount > 0
      ? isBn
        ? `${toBengaliNumber(todayPresentCount)}/${toBengaliNumber(totalStaffCount)}`
        : `${todayPresentCount}/${totalStaffCount}`
      : null;

  // PASTEL BENTO: Soft Lavender & Mint Bento Tiles with diagonal ArrowUpRight badges
  if (designId === 'pastel_bento') {
    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenSupportTickets?.();
            }}
            className={`app-theme-card text-left p-3.5 rounded-[24px] bg-[#F3E8FF] dark:bg-purple-950/55 border border-purple-200/80 dark:border-purple-800/60 flex flex-col justify-between min-h-[96px] cursor-pointer active:scale-[0.98] transition-all ${
              isTicketsLocked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-xl bg-white dark:bg-purple-900/70 text-purple-700 dark:text-purple-200 flex items-center justify-center shadow-2xs">
                <Headphones className="w-4 h-4" />
              </div>
              <div className="w-7 h-7 rounded-full bg-white/90 dark:bg-purple-900/70 text-slate-900 dark:text-white flex items-center justify-center">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-center justify-between gap-1">
                <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                  {isBn ? 'সাপোর্ট টিকেট' : 'Support Tickets'}
                </p>
                {ticketBadge && (
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-purple-700 text-white tabular-nums">
                    {ticketBadge}
                  </span>
                )}
              </div>
              <p className="text-[10px] font-semibold text-purple-800 dark:text-purple-200 truncate mt-0.5">
                {openTicketsCount > 0
                  ? isBn
                    ? `${toBengaliNumber(openTicketsCount)}টি খোলা`
                    : `${openTicketsCount} open`
                  : isBn
                    ? 'লাইভ কমপ্লেইন'
                    : 'Live tracker'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenStaffAttendance?.();
            }}
            className={`app-theme-card text-left p-3.5 rounded-[24px] bg-[#DCFCE7] dark:bg-emerald-950/55 border border-emerald-200/80 dark:border-emerald-800/60 flex flex-col justify-between min-h-[96px] cursor-pointer active:scale-[0.98] transition-all ${
              isAttendanceLocked ? 'grayscale opacity-65' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-xl bg-white dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-200 flex items-center justify-center shadow-2xs">
                <UserCheck className="w-4 h-4" />
              </div>
              <div className="w-7 h-7 rounded-full bg-white/90 dark:bg-emerald-900/70 text-slate-900 dark:text-white flex items-center justify-center">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-center justify-between gap-1">
                <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                  {isBn ? 'স্টাফ হাজিরা' : 'Attendance'}
                </p>
                {attBadge && (
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-emerald-700 text-white tabular-nums">
                    {attBadge}
                  </span>
                )}
              </div>
              <p className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-200 truncate mt-0.5">
                {isBn ? 'দৈনিক হাজিরা ও ছুটি' : 'Daily & Leaves'}
              </p>
            </div>
          </button>
        </div>
      </div>
    );
  }

  // INDIGO CLOUD: Stacked Sleek Horizontal List Rows
  if (designId === 'indigo_cloud') {
    return (
      <div className="px-4 pt-1 pb-3 select-none space-y-2">
        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            onOpenSupportTickets?.();
          }}
          className={`app-theme-card w-full text-left p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-3 cursor-pointer active:scale-[0.985] transition-all ${
            isTicketsLocked ? 'grayscale opacity-65' : ''
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {isBn ? 'সাপোর্ট টিকেট ট্র্যাকার' : 'Support Ticket Tracker'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {openTicketsCount > 0
                  ? isBn
                    ? `${toBengaliNumber(openTicketsCount)}টি টিকেট খোলা আছে`
                    : `${openTicketsCount} active tickets`
                  : isBn
                    ? 'সব কমপ্লেইন ও টিকেট দেখুন'
                    : 'View live support queue'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {ticketBadge && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 tabular-nums">
                {ticketBadge}
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            onOpenStaffAttendance?.();
          }}
          className={`app-theme-card w-full text-left p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-3 cursor-pointer active:scale-[0.985] transition-all ${
            isAttendanceLocked ? 'grayscale opacity-65' : ''
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-500/12 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {isBn ? 'স্টাফ হাজিরা ও ছুটি' : 'Staff Attendance & Leaves'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {isBn ? 'আজকের উপস্থিতি ও ছুটির অনুমোদন' : 'Today presence & leave approvals'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {attBadge && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 tabular-nums">
                {attBadge}
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>
      </div>
    );
  }

  // VIOLET SMART PANEL: Dual Gradient Pill Split
  if (designId === 'violet_storage') {
    return (
      <div className="px-4 pt-1 pb-3 select-none">
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenSupportTickets?.();
            }}
            className="app-theme-card text-left rounded-[22px] p-3 bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-sm flex items-center justify-between gap-2 cursor-pointer active:scale-95 transition-all"
          >
            <div className="min-w-0">
              <p className="text-xs font-black truncate">{isBn ? 'সাপোর্ট টিকেট' : 'Support'}</p>
              <p className="text-[10px] text-violet-100 truncate">
                {ticketBadge ? (isBn ? `${ticketBadge}টি খোলা` : `${ticketBadge} open`) : isBn ? 'লাইভ ট্র্যাকার' : 'Live queue'}
              </p>
            </div>
            <Headphones className="w-5 h-5 text-white/90 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onOpenStaffAttendance?.();
            }}
            className="app-theme-card text-left rounded-[22px] p-3 bg-gradient-to-r from-[#06B6D4] to-[#0284C7] text-white shadow-sm flex items-center justify-between gap-2 cursor-pointer active:scale-95 transition-all"
          >
            <div className="min-w-0">
              <p className="text-xs font-black truncate">{isBn ? 'স্টাফ হাজিরা' : 'Attendance'}</p>
              <p className="text-[10px] text-cyan-100 truncate">
                {attBadge ? (isBn ? `উপস্থিত ${attBadge}` : `${attBadge} today`) : isBn ? 'দৈনিক হাজিরা' : 'Daily log'}
              </p>
            </div>
            <UserCheck className="w-5 h-5 text-white/90 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  // SKY GLASS: Frosted Translucent Glass Operations Bar
  const isGlass = designId === 'sky_glass';
  const isNordic = designId === 'minimal_nordic';
  const isObsidian = designId === 'obsidian_luxe';

  return (
    <div className="px-4 pt-1 pb-3 select-none">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            onOpenSupportTickets?.();
          }}
          className={`app-theme-card group text-left p-3 border shadow-xs active:scale-[0.98] transition-all flex flex-col justify-between min-h-[88px] cursor-pointer ${
            isNordic ? 'rounded-xl' : 'rounded-2xl'
          } ${
            isTicketsLocked
              ? 'bg-slate-100/90 dark:bg-slate-900/60 border-slate-300/80 dark:border-slate-800 grayscale opacity-75'
              : isGlass
                ? 'bg-white/65 dark:bg-slate-900/55 backdrop-blur-lg border-white/80 dark:border-sky-400/25'
                : isObsidian
                  ? 'bg-[#18181B] text-white border-amber-500/30'
                  : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <div
              style={{
                backgroundColor: isObsidian ? 'rgba(245,158,11,0.16)' : 'var(--brand-soft-bg)',
                borderColor: isObsidian ? 'rgba(245,158,11,0.35)' : 'var(--brand-border)',
                color: isObsidian ? '#FCD34D' : 'var(--brand-text)'
              }}
              className="w-8 h-8 rounded-xl border flex items-center justify-center shrink-0"
            >
              <Headphones className="w-4 h-4 stroke-[2.2]" />
            </div>
            {ticketBadge && (
              <span
                style={{
                  backgroundColor: isObsidian ? 'rgba(245,158,11,0.2)' : 'var(--brand-soft-bg)',
                  color: isObsidian ? '#FCD34D' : 'var(--brand-text)',
                  borderColor: isObsidian ? 'rgba(245,158,11,0.4)' : 'var(--brand-border)'
                }}
                className="text-[10px] font-black px-1.5 py-0.5 rounded-md border tabular-nums"
              >
                {ticketBadge}
              </span>
            )}
          </div>
          <div className="mt-2">
            <p className={`text-[11px] sm:text-xs font-extrabold leading-tight truncate ${isObsidian ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
              {isBn ? 'সাপোর্ট টিকেট' : 'Support Tickets'}
            </p>
            <p className={`text-[10px] font-semibold truncate mt-0.5 ${isObsidian ? 'text-zinc-300' : 'text-slate-600 dark:text-slate-300'}`}>
              {openTicketsCount > 0
                ? isBn
                  ? `${toBengaliNumber(openTicketsCount)}টি খোলা`
                  : `${openTicketsCount} open`
                : isBn
                  ? 'কমপ্লেইন ট্র্যাকার'
                  : 'Live tracker'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            sounds.playTap();
            onOpenStaffAttendance?.();
          }}
          className={`app-theme-card group text-left p-3 border shadow-xs active:scale-[0.98] transition-all flex flex-col justify-between min-h-[88px] cursor-pointer ${
            isNordic ? 'rounded-xl' : 'rounded-2xl'
          } ${
            isAttendanceLocked
              ? 'bg-slate-100/90 dark:bg-slate-900/60 border-slate-300/80 dark:border-slate-800 grayscale opacity-75'
              : isGlass
                ? 'bg-white/65 dark:bg-slate-900/55 backdrop-blur-lg border-white/80 dark:border-sky-400/25'
                : isObsidian
                  ? 'bg-[#18181B] text-white border-amber-500/30'
                  : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-teal-300 dark:hover:border-teal-700'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4 stroke-[2.2]" />
            </div>
            {attBadge && (
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/80 text-teal-700 dark:text-teal-300 tabular-nums">
                {attBadge}
              </span>
            )}
          </div>
          <div className="mt-2">
            <p className={`text-[11px] sm:text-xs font-extrabold leading-tight truncate ${isObsidian ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
              {isBn ? 'স্টাফ হাজিরা' : 'Attendance'}
            </p>
            <p className={`text-[10px] font-semibold truncate mt-0.5 ${isObsidian ? 'text-zinc-300' : 'text-slate-500 dark:text-slate-400'}`}>
              {isBn ? 'হাজিরা ও ছুটি' : 'Daily & Leaves'}
            </p>
          </div>
        </button>
      </div>
    </div>
  );
};
