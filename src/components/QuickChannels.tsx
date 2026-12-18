import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Plus,
  Sliders,
  Users,
  WalletCards
} from 'lucide-react';
import { Language, Transaction, PaymentChannel, UserSession, StaffAccount } from '../types';
import { formatCurrency } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { canAddTransactions, isStaffSessionActive } from '../utils/permissions';
import { useUiDesign } from '../utils/uiDesignPresets';
import { SmartChannelIcon, getChannelGradient } from './SmartChannelIcon';

interface QuickChannelsProps {
  transactions: Transaction[];
  channels: PaymentChannel[];
  staffAccounts?: StaffAccount[];
  lang: Language;
  user: UserSession | null;
  onSelectMethod: (method: string) => void;
  onOpenChannelManager: () => void;
  onOpenIncome: (method?: string) => void;
  onOpenExpense: (method?: string) => void;
  onOpenLedger: () => void;
  onOpenStaffManager?: () => void;
  serviceStatuses: Record<string, any>;
  currentMonthIndex: number;
  currentYear: number;
}

const PASTEL_TILE_PALETTE = [
  {
    bg: 'bg-[#EDE9FE] dark:bg-violet-950/55 border-violet-200/80 dark:border-violet-800/60',
    tint: 'text-violet-800 dark:text-violet-200'
  },
  {
    bg: 'bg-[#CCFBF1] dark:bg-teal-950/55 border-teal-200/80 dark:border-teal-800/60',
    tint: 'text-teal-800 dark:text-teal-200'
  },
  {
    bg: 'bg-[#FFEDD5] dark:bg-orange-950/55 border-orange-200/80 dark:border-orange-800/60',
    tint: 'text-orange-800 dark:text-orange-200'
  },
  {
    bg: 'bg-[#FCE7F3] dark:bg-pink-950/55 border-pink-200/80 dark:border-pink-800/60',
    tint: 'text-pink-800 dark:text-pink-200'
  }
];

export const QuickChannels: React.FC<QuickChannelsProps> = ({
  transactions,
  channels,
  lang,
  user,
  onSelectMethod,
  onOpenChannelManager,
  onOpenIncome,
  onOpenExpense,
  onOpenStaffManager,
  serviceStatuses,
  currentMonthIndex,
  currentYear
}) => {
  const { designId, meta } = useUiDesign();
  const isBn = lang === 'bn';
  const isStaff = isStaffSessionActive(user);
  const canViewAll = isStaff || user?.role === 'admin' || user?.role === 'sub-admin';
  const canAddTrx = canAddTransactions(user);

  const isTrxLocked =
    !canViewAll &&
    (serviceStatuses.transactions?.isActive === false ||
      String(serviceStatuses.transactions?.isActive) === 'false');
  const isStaffLocked =
    !canViewAll &&
    (serviceStatuses.staffManager?.isActive === false ||
      String(serviceStatuses.staffManager?.isActive) === 'false');

  const normalizeMethodName = (rawMethod: string | undefined): string => {
    if (!rawMethod) return '';
    const m = String(rawMethod).trim().toLowerCase();
    if (m.includes('bkash') || m.includes('বিকাশ')) return 'বিকাশ';
    if (m.includes('rocket') || m.includes('রকেট')) return 'রকেট';
    if (m.includes('cash') || m.includes('ক্যাশ')) return 'ক্যাশ';
    if (m.includes('nagad') || m.includes('নগদ')) return 'নগদ';
    if (m.includes('bank') || m.includes('ব্যাংক') || m.includes('চেক') || m.includes('check')) return 'ব্যাংক';
    return String(rawMethod).trim();
  };

  const filteredTransactions = transactions.filter((t) => {
    if (!t || t.isDeleted === true || (t as any).isDeleted === 'true') return false;
    const rawDate = t.date || (t as any).createdAt || (t as any).created;
    if (!rawDate) return true;
    if (typeof rawDate === 'string' && rawDate.includes('-')) {
      const parts = rawDate.split('T')[0].split('-');
      if (parts.length >= 2) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        return month === currentMonthIndex && year === currentYear;
      }
    }
    const d = new Date(rawDate);
    if (!isNaN(d.getTime())) {
      return d.getMonth() === currentMonthIndex && d.getFullYear() === currentYear;
    }
    return true;
  });

  const balances: Record<string, number> = {};
  channels.forEach((ch) => {
    balances[ch.name] = 0;
  });

  filteredTransactions.forEach((trx) => {
    const rawMethod = trx.method || (trx as any).paymentMethod;
    const targetChannel = normalizeMethodName(rawMethod);
    const amt = Number(trx.amount) || 0;
    const isIncome = trx.type === 'income' || (trx as any).categoryType === 'income';

    if (balances[targetChannel] !== undefined) {
      balances[targetChannel] += isIncome ? amt : -amt;
    } else if (rawMethod && balances[rawMethod] !== undefined) {
      balances[rawMethod] += isIncome ? amt : -amt;
    }
  });

  const bankChannel = channels.find((c) => c.name === 'ব্যাংক');
  const bankBalance = balances['ব্যাংক'] || 0;
  const nonBankChannels = channels.filter((c) => c.name !== 'ব্যাংক');

  const isObsidian = designId === 'obsidian_luxe';
  const isNordic = designId === 'minimal_nordic';
  const isGlass = designId === 'sky_glass';
  const isBento = designId === 'pastel_bento';
  const isRowList = designId === 'indigo_cloud' || designId === 'azure_telemetry';
  const isWidgetBox = designId === 'widget_orange';

  return (
    <div className="px-4 py-3 select-none">
      {/* Title & Channel Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <WalletCards className="w-4 h-4" style={{ color: meta.primaryHex }} />
          <span>{isBn ? 'পেমেন্ট চ্যানেল ও ব্যালেন্স হিসাব' : 'Payment Channels & Balance'}</span>
        </h3>

        {canAddTrx && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => {
                sounds.playTap();
                onOpenIncome();
              }}
              className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 rounded-full transition-all active:scale-95 shadow-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>{isBn ? 'টাকা জমা' : '+ Deposit'}</span>
            </button>

            <button
              onClick={() => {
                sounds.playTap();
                onOpenExpense();
              }}
              className="flex items-center gap-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 px-3 py-1.5 rounded-full transition-all active:scale-95 shadow-md cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5 stroke-[3]" />
              <span>{isBn ? 'টাকা খরচ' : '- Expense'}</span>
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenChannelManager();
                }}
                style={{
                  backgroundColor: 'var(--brand-soft-bg)',
                  borderColor: 'var(--brand-border)',
                  color: 'var(--brand-text)'
                }}
                className="flex items-center gap-1 text-[11px] font-bold border px-3 py-1.5 rounded-full transition-all active:scale-95 shadow-sm cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>{isBn ? 'ম্যানেজ' : 'Manage'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bank Account Banner */}
      {bankChannel && (
        <div
          onClick={() => {
            sounds.playTap();
            onSelectMethod('ব্যাংক');
          }}
          className={`app-theme-card mb-3 p-3.5 border shadow-xs cursor-pointer hover:shadow-md active:scale-[0.985] transition-all flex items-center justify-between group ${
            isNordic ? 'rounded-xl' : 'rounded-3xl'
          } ${
            isTrxLocked
              ? 'bg-slate-200 dark:bg-slate-800 grayscale border-slate-300 dark:border-slate-700 opacity-70'
              : isObsidian
                ? 'bg-[#18181B] border-amber-500/35 text-white'
                : isGlass
                  ? 'bg-white/65 dark:bg-slate-900/55 backdrop-blur-xl border-white/80 dark:border-sky-400/25'
                  : isBento
                    ? 'bg-[#E0E7FF] dark:bg-indigo-950/60 border-indigo-200/80 dark:border-indigo-800/60'
                    : isNordic
                      ? 'bg-white dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700'
                      : 'bg-gradient-to-r from-blue-50/90 via-indigo-50/70 to-blue-50/90 dark:from-blue-950/40 dark:via-indigo-950/30 dark:to-blue-950/40 border-blue-200/80 dark:border-blue-900/50'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center ${getChannelGradient('ব্যাংক')} group-hover:scale-105 transition-transform shrink-0`}
            >
              <SmartChannelIcon method="ব্যাংক" className="w-6 h-6 text-white" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h4 className={`text-sm font-bold truncate ${isObsidian ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                  {isBn ? 'ব্যাংক লেনদেন (সকল ব্যাংক)' : 'Bank Accounts'}
                </h4>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200 uppercase tracking-wider shrink-0">
                  {isBn ? 'ব্যাংক' : 'Bank'}
                </span>
              </div>
              <p className={`text-[11px] mt-0.5 truncate ${isObsidian ? 'text-zinc-300' : 'text-slate-500 dark:text-slate-400'}`}>
                {isBn ? 'ব্র্যাক, ইসলামী ব্যাংক, ডাচ-বাংলা ইত্যাদি' : 'BRAC, IBBL, DBBL & other banks'}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0 pl-2">
            <h4 className={`text-base font-extrabold tabular-nums ${isObsidian ? 'text-amber-300' : 'text-blue-700 dark:text-blue-400'}`}>
              {formatCurrency(bankBalance, lang)}
            </h4>
            <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 flex items-center justify-end gap-0.5 mt-0.5 group-hover:text-blue-600 transition-colors">
              {isBn ? 'স্টেটমেন্ট' : 'Details'}
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </span>
          </div>
        </div>
      )}

      {/* Channel Layout Variations by UI Design */}
      {isRowList ? (
        /* INDIGO CLOUD & AZURE TELEMETRY: Sleek Horizontal Rows */
        <div className="space-y-2">
          {nonBankChannels.map((ch) => {
            const bal = balances[ch.name] || 0;
            const iconGradient = getChannelGradient(ch.name);
            return (
              <div
                key={ch.id || ch.name}
                onClick={() => {
                  sounds.playTap();
                  onSelectMethod(ch.name);
                }}
                className={`app-theme-card p-3 rounded-2xl border shadow-2xs flex items-center justify-between gap-3 cursor-pointer active:scale-[0.985] transition-all ${
                  isTrxLocked
                    ? 'bg-slate-200 dark:bg-slate-800 grayscale border-slate-300 opacity-70'
                    : 'bg-white dark:bg-slate-900 border-slate-200/85 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 overflow-hidden ${iconGradient}`}>
                    <SmartChannelIcon method={ch.name} imageUrl={ch.imageUrl} className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {isBn ? ch.labelBn : ch.labelEn}
                    </p>
                    <p className={`text-xs font-black tabular-nums ${ch.color}`}>
                      {formatCurrency(bal, lang)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canAddTrx && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        sounds.playTap();
                        onOpenIncome(ch.name);
                      }}
                      className="w-8 h-8 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-xs active:scale-90 transition-all cursor-pointer"
                      title={isBn ? 'টাকা জমা' : 'Add Money'}
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                    </button>
                  )}
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
              </div>
            );
          })}
        </div>
      ) : isWidgetBox ? (
        /* ORANGE WIDGET BOARD: Crisp Unified Container with 2-Col Vivid Square Icon Chips */
        <div className="app-theme-card rounded-[28px] bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3.5 shadow-sm">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {nonBankChannels.map((ch) => {
              const bal = balances[ch.name] || 0;
              const iconGradient = getChannelGradient(ch.name);
              return (
                <div
                  key={ch.id || ch.name}
                  onClick={() => {
                    sounds.playTap();
                    onSelectMethod(ch.name);
                  }}
                  className="p-2.5 rounded-2xl bg-slate-50/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center gap-2.5 cursor-pointer active:scale-95 transition-all"
                >
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 overflow-hidden shadow-xs ${iconGradient}`}>
                    <SmartChannelIcon method={ch.name} imageUrl={ch.imageUrl} className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                      {isBn ? ch.labelBn : ch.labelEn}
                    </p>
                    <p className={`text-xs font-black tabular-nums truncate ${ch.color}`}>
                      {formatCurrency(bal, lang)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : isGlass ? (
        /* SKY GLASS: Horizontal Frosted Glass Scrollable Carousel */
        <div className="flex gap-2.5 overflow-x-auto pb-1.5 snap-x">
          {nonBankChannels.map((ch) => {
            const bal = balances[ch.name] || 0;
            const iconGradient = getChannelGradient(ch.name);
            return (
              <div
                key={ch.id || ch.name}
                onClick={() => {
                  sounds.playTap();
                  onSelectMethod(ch.name);
                }}
                className="app-theme-card min-w-[146px] snap-start p-3.5 rounded-[24px] bg-white/65 dark:bg-slate-900/55 backdrop-blur-xl border border-white/80 dark:border-sky-400/25 shadow-sm flex flex-col justify-between gap-3 cursor-pointer active:scale-95 transition-all shrink-0"
              >
                <div className="flex items-center justify-between">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden ${iconGradient}`}>
                    <SmartChannelIcon method={ch.name} imageUrl={ch.imageUrl} className="w-4.5 h-4.5 text-white" />
                  </div>
                  {canAddTrx && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        sounds.playTap();
                        onOpenIncome(ch.name);
                      }}
                      className="w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center shadow-xs cursor-pointer"
                      title={isBn ? 'টাকা জমা' : 'Add Money'}
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    </button>
                  )}
                </div>
                <div>
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                    {isBn ? ch.labelBn : ch.labelEn}
                  </p>
                  <h4 className={`text-sm font-black tabular-nums mt-0.5 ${ch.color}`}>
                    {formatCurrency(bal, lang)}
                  </h4>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* PASTEL BENTO (2x2 Pastel + ArrowUpRight), OBSIDIAN, NORDIC & CLASSIC GRID */
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {nonBankChannels.map((ch, idx) => {
            const bal = balances[ch.name] || 0;
            const iconGradient = getChannelGradient(ch.name);
            const pastel = PASTEL_TILE_PALETTE[idx % PASTEL_TILE_PALETTE.length];

            return (
              <div
                key={ch.id || ch.name}
                onClick={() => {
                  sounds.playTap();
                  onSelectMethod(ch.name);
                }}
                className={`app-theme-card p-3.5 border shadow-2xs cursor-pointer hover:shadow-md active:scale-98 transition-all flex flex-col justify-between group ${
                  isNordic ? 'rounded-xl' : 'rounded-3xl'
                } ${
                  isTrxLocked
                    ? 'bg-slate-200 dark:bg-slate-800 grayscale border-slate-300 dark:border-slate-700 opacity-70'
                    : isBento
                      ? pastel.bg
                      : isObsidian
                        ? 'bg-[#18181B] border-amber-500/30 text-white'
                        : isNordic
                          ? 'bg-white dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700'
                          : `${ch.bg} ${ch.border}`
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${iconGradient} group-hover:scale-105 transition-transform overflow-hidden`}>
                    <SmartChannelIcon method={ch.name} imageUrl={ch.imageUrl} className="w-5 h-5 text-white" />
                  </div>
                  {isBento && (
                    <span className="w-7 h-7 rounded-full bg-white/85 dark:bg-slate-900/70 text-slate-900 dark:text-white flex items-center justify-center shadow-2xs">
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>

                <div>
                  <p className={`text-[11px] font-semibold truncate ${isObsidian ? 'text-zinc-300' : isBento ? pastel.tint : 'text-slate-600 dark:text-slate-300'}`}>
                    {isBn ? ch.labelBn : ch.labelEn}
                  </p>
                  <div className="flex items-center justify-between mt-1 gap-1">
                    <h4 className={`text-base font-extrabold tabular-nums leading-tight truncate ${isObsidian ? 'text-amber-300' : ch.color}`}>
                      {formatCurrency(bal, lang)}
                    </h4>
                    <div className="flex items-center gap-1 shrink-0">
                      {canAddTrx && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            sounds.playTap();
                            onOpenIncome(ch.name);
                          }}
                          className="w-7 h-7 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-xs active:scale-90 transition-all cursor-pointer"
                          title={isBn ? 'টাকা জমা' : 'Add Money'}
                        >
                          <Plus className="w-4 h-4 stroke-[3]" />
                        </button>
                      )}
                      {!isBento && (
                        <div className="w-6 h-6 rounded-full bg-white/80 dark:bg-slate-800/80 flex items-center justify-center text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-100 shadow-2xs transition-colors">
                          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Collection & Company Dues Banner */}
      <div className="mt-3.5">
        <div
          onClick={() => {
            sounds.playTap();
            if (onOpenStaffManager) onOpenStaffManager();
          }}
          style={
            !isStaffLocked
              ? {
                  borderColor: 'rgba(var(--brand-ring-rgb), 0.4)'
                }
              : undefined
          }
          className={`app-theme-card p-4 border shadow-md cursor-pointer hover:shadow-lg active:scale-[0.985] transition-all flex items-center justify-between group ${
            isNordic ? 'rounded-xl' : 'rounded-3xl'
          } ${
            isStaffLocked
              ? 'bg-slate-700 grayscale border-slate-600 opacity-80 text-white'
              : isBento
                ? 'bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#7C3AED] text-white'
                : isNordic
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                  : 'bg-gradient-to-r from-[#0f172a] via-[#1e293b] to-[#172554] text-white'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{
                background: 'linear-gradient(135deg, var(--brand-grad-from), var(--brand-grad-to))',
                color: 'var(--brand-on-gradient, #ffffff)'
              }}
              className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm shrink-0 group-hover:scale-105 transition-transform"
            >
              <Users className="w-6 h-6 stroke-[2.2]" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-black truncate">
                  {isBn ? 'কালেকশন ও কোম্পানি পাওনা' : 'Collection & Company Dues'}
                </h4>
                <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-white/15 text-amber-200 border border-white/20 uppercase tracking-wider shrink-0">
                  {isBn ? 'ব্যক্তি হিসাব' : 'Due Ledger'}
                </span>
              </div>
              <p className="text-[11px] opacity-85 mt-0.5 truncate">
                {isBn ? 'স্টাফ, মালিক ও সদস্যদের পাওনা, কালেকশন ও পিডিএফ রিপোর্ট' : 'Staff, Owner & Member Dues, Collections & PDF'}
              </p>
            </div>
          </div>

          <div className="text-right pl-2 shrink-0">
            <div
              style={{
                backgroundColor: meta.primaryHex,
                color: '#ffffff'
              }}
              className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-xl shadow-sm group-hover:opacity-95 transition-all"
            >
              <span>{isBn ? 'হিসাব খাতা' : 'Manage'}</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
