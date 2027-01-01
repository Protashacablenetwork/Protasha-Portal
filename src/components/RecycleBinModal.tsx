import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  RotateCcw,
  Trash,
  Trash2,
  AlertCircle,
  Clock,
  Lock,
  Search,
  Loader2,
  X
} from 'lucide-react';
import {
  Language,
  RecycleBinEntityType,
  RecycleBinItem,
  Transaction,
  UserSession
} from '../types';
import { formatCurrency, formatTransactionDate, toBengaliNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { showConfirm, showToast } from '../utils/uiFeedback';
import {
  canModifyOwnedRecord,
  canModifyTransaction,
  isSubAdmin as checkIsSubAdmin
} from '../utils/permissions';
import {
  getRecycleBinRetentionInfo,
  RECYCLE_BIN_RETENTION_DAYS,
  resolveMainTxDeletedAt
} from '../utils/recycleBin';

interface RecycleBinModalProps {
  isOpen: boolean;
  transactions: Transaction[];
  recycleBinItems?: RecycleBinItem[];
  lang: Language;
  user?: UserSession | null;
  onClose: () => void;
  onRestore: (id: string) => Promise<void> | void;
  onPermanentDelete: (id: string) => Promise<void> | void;
  onRestoreBinItem?: (item: RecycleBinItem) => Promise<void> | void;
  onPermanentDeleteBinItem?: (item: RecycleBinItem) => Promise<void> | void;
  onEmptyTrash: () => Promise<void> | void;
}

type BinCategoryFilter =
  | 'all'
  | 'transactions'
  | 'ay_byay'
  | 'staff'
  | 'operations'
  | 'settings';

interface UnifiedBinEntry {
  key: string;
  kind: 'main_tx' | 'bin_item';
  entityType: RecycleBinEntityType;
  categoryGroup: Exclude<BinCategoryFilter, 'all'>;
  title: string;
  subtitle: string;
  amount?: number;
  deletedAtLabel: string;
  deletedByName?: string;
  sortTime: number;
  canModify: boolean;
  isOwner: boolean;
  expired: boolean;
  minsLeft: number;
  retentionDaysLeft?: number;
  retentionHoursLeft?: number;
  expiresAtLabel?: string;
  trx?: Transaction;
  binItem?: RecycleBinItem;
}

const ENTITY_LABELS: Record<
  RecycleBinEntityType,
  { bn: string; en: string; badgeClass: string; group: Exclude<BinCategoryFilter, 'all'> }
> = {
  transaction: {
    bn: 'মূল লেনদেন',
    en: 'Transaction',
    badgeClass: 'bg-rose-50 text-[#E52E2E] dark:bg-rose-950/50 dark:text-rose-300 border-rose-200/70',
    group: 'transactions'
  },
  ay_byay_tx: {
    bn: 'আয়-ব্যয় লেনদেন',
    en: 'Ay-Byay Tx',
    badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200/70',
    group: 'ay_byay'
  },
  salary: {
    bn: 'স্টাফ বেতন',
    en: 'Salary',
    badgeClass: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300 border-teal-200/70',
    group: 'ay_byay'
  },
  inventory_item: {
    bn: 'মালামাল (ইনভেন্টরি)',
    en: 'Inventory Item',
    badgeClass: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300 border-cyan-200/70',
    group: 'ay_byay'
  },
  inventory_log: {
    bn: 'স্টক মুভমেন্ট লগ',
    en: 'Inventory Log',
    badgeClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300 border-sky-200/70',
    group: 'ay_byay'
  },
  staff: {
    bn: 'স্টাফ প্রোফাইল',
    en: 'Staff Account',
    badgeClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200/70',
    group: 'staff'
  },
  staff_tx: {
    bn: 'স্টাফ পাওনা/আদায়',
    en: 'Staff Entry',
    badgeClass: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 border-violet-200/70',
    group: 'staff'
  },
  owner: {
    bn: 'কুইক হিসাব মালিক',
    en: 'Owner Share',
    badgeClass: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200/70',
    group: 'staff'
  },
  support_ticket: {
    bn: 'সাপোর্ট টিকেট',
    en: 'Support Ticket',
    badgeClass: 'bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300 border-orange-200/70',
    group: 'operations'
  },
  attendance: {
    bn: 'স্টাফ হাজিরা/ছুটি',
    en: 'Attendance',
    badgeClass: 'bg-lime-50 text-lime-700 dark:bg-lime-950/50 dark:text-lime-300 border-lime-200/70',
    group: 'operations'
  },
  user: {
    bn: 'ব্যবহারকারী',
    en: 'App User',
    badgeClass: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border-blue-200/70',
    group: 'settings'
  },
  banner: {
    bn: 'বিজ্ঞাপন ব্যানার',
    en: 'Banner Ad',
    badgeClass: 'bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 border-fuchsia-200/70',
    group: 'settings'
  },
  channel: {
    bn: 'পেমেন্ট চ্যানেল',
    en: 'Payment Channel',
    badgeClass: 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border-purple-200/70',
    group: 'settings'
  },
  popup_notice: {
    bn: 'পপ-আপ নোটিশ',
    en: 'Popup Notice',
    badgeClass: 'bg-pink-50 text-pink-700 dark:bg-pink-950/50 dark:text-pink-300 border-pink-200/70',
    group: 'settings'
  },
  notification: {
    bn: 'নোটিফিকেশন',
    en: 'Notification',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200/70',
    group: 'settings'
  }
};

function formatDeletedTimestamp(isoOrDate?: string, lang: Language = 'bn'): string {
  if (!isoOrDate) return '';
  try {
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return isoOrDate;
    return d.toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return isoOrDate;
  }
}

function formatExpiryDate(ms?: number, lang: Language = 'bn'): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    return new Date(ms).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
      day: '2-digit',
      month: 'short'
    });
  } catch {
    return '';
  }
}

export const RecycleBinModal: React.FC<RecycleBinModalProps> = ({
  isOpen,
  transactions,
  recycleBinItems = [],
  lang,
  user,
  onClose,
  onRestore,
  onPermanentDelete,
  onRestoreBinItem,
  onPermanentDeleteBinItem,
  onEmptyTrash
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeFilter, setActiveFilter] = useState<BinCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [isEmptying, setIsEmptying] = useState(false);

  const isBn = lang === 'bn';
  const isAdmin = user?.role === 'admin';
  const isSubAdmin = checkIsSubAdmin(user);

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), isSubAdmin ? 15000 : 60000);
    return () => clearInterval(timer);
  }, [isOpen, isSubAdmin]);

  const unifiedEntries = useMemo<UnifiedBinEntry[]>(() => {
    const softDeletedTxs = (transactions || []).filter(
      (t) => t && (t.isDeleted === true || (t as any).isDeleted === 'true')
    );
    const softTxIds = new Set(softDeletedTxs.map((t) => String(t.id)));

    const list: UnifiedBinEntry[] = [];

    softDeletedTxs.forEach((trx) => {
      const deletedAtIso = resolveMainTxDeletedAt(trx.id, recycleBinItems, (trx as any).deletedAt);
      const retention = getRecycleBinRetentionInfo(deletedAtIso, nowMs);
      if (retention?.isExpired) return;

      const modCheck = canModifyTransaction(trx, user, nowMs);
      const minsLeft =
        modCheck.allowed && Number.isFinite(modCheck.remainingMs)
          ? Math.max(1, Math.ceil(modCheck.remainingMs / 60000))
          : 0;
      const sortTime = retention?.deletedAtMs || Number(trx.created) || Date.parse(trx.date || '') || 0;
      list.push({
        key: `tx_${trx.id}`,
        kind: 'main_tx',
        entityType: 'transaction',
        categoryGroup: 'transactions',
        title: trx.person || (isBn ? 'লেনদেন' : 'Transaction'),
        subtitle: `${trx.method || ''} • ${formatTransactionDate(trx.date, trx.time, lang)}`,
        amount: Number(trx.amount) || 0,
        deletedAtLabel: deletedAtIso
          ? formatDeletedTimestamp(deletedAtIso, lang)
          : formatTransactionDate(trx.date, trx.time, lang),
        sortTime,
        canModify: modCheck.allowed,
        isOwner: modCheck.isOwner,
        expired: modCheck.expired,
        minsLeft,
        retentionDaysLeft: retention?.daysLeft ?? RECYCLE_BIN_RETENTION_DAYS,
        retentionHoursLeft: retention?.hoursLeft,
        expiresAtLabel: retention ? formatExpiryDate(retention.expiresAtMs, lang) : undefined,
        trx
      });
    });

    (recycleBinItems || []).forEach((item) => {
      if (!item || !item.id || !item.entityType) return;
      if (item.entityType === 'transaction' && softTxIds.has(String(item.originalId))) {
        return;
      }
      const retention = getRecycleBinRetentionInfo(item.deletedAt, nowMs);
      if (retention?.isExpired) return;

      const meta = ENTITY_LABELS[item.entityType] || ENTITY_LABELS.notification;
      let modCheck = {
        allowed: isAdmin,
        isOwner: isAdmin,
        expired: false,
        remainingMs: isAdmin ? Number.POSITIVE_INFINITY : 0
      };
      if (!isAdmin && isSubAdmin) {
        const permKey =
          item.entityType === 'ay_byay_tx' ||
          item.entityType === 'salary' ||
          item.entityType === 'inventory_item' ||
          item.entityType === 'inventory_log'
            ? 'ayByay'
            : item.entityType === 'staff' || item.entityType === 'staff_tx'
            ? 'staffManager'
            : item.entityType === 'owner'
            ? 'quickHisab'
            : item.entityType === 'support_ticket'
            ? 'supportTickets'
            : item.entityType === 'attendance'
            ? 'staffAttendance'
            : 'transactions';
        modCheck = canModifyOwnedRecord(
          {
            recordedBy: item.recordedBy || item.deletedBy,
            created: item.created,
            createdAt: item.deletedAt
          },
          user,
          permKey,
          nowMs
        );
      }
      const minsLeft =
        modCheck.allowed && Number.isFinite(modCheck.remainingMs)
          ? Math.max(1, Math.ceil(modCheck.remainingMs / 60000))
          : 0;
      const sortTime = retention?.deletedAtMs || Date.parse(item.deletedAt || '') || Number(item.created) || 0;

      list.push({
        key: `bin_${item.id}`,
        kind: 'bin_item',
        entityType: item.entityType,
        categoryGroup: meta.group,
        title: item.title || item.originalId,
        subtitle: item.subtitle || item.originalId,
        amount: item.amount,
        deletedAtLabel: formatDeletedTimestamp(item.deletedAt, lang),
        deletedByName: item.deletedByName,
        sortTime,
        canModify: modCheck.allowed,
        isOwner: modCheck.isOwner,
        expired: modCheck.expired,
        minsLeft,
        retentionDaysLeft: retention?.daysLeft ?? RECYCLE_BIN_RETENTION_DAYS,
        retentionHoursLeft: retention?.hoursLeft,
        expiresAtLabel: retention ? formatExpiryDate(retention.expiresAtMs, lang) : undefined,
        binItem: item
      });
    });

    list.sort((a, b) => b.sortTime - a.sortTime);
    return list;
  }, [transactions, recycleBinItems, user, nowMs, isAdmin, isSubAdmin, isBn, lang]);

  const groupCounts = useMemo(() => {
    const counts: Record<BinCategoryFilter, number> = {
      all: unifiedEntries.length,
      transactions: 0,
      ay_byay: 0,
      staff: 0,
      operations: 0,
      settings: 0
    };
    unifiedEntries.forEach((e) => {
      counts[e.categoryGroup] = (counts[e.categoryGroup] || 0) + 1;
    });
    return counts;
  }, [unifiedEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedEntries.filter((entry) => {
      if (activeFilter !== 'all' && entry.categoryGroup !== activeFilter) return false;
      if (!q) return true;
      const label = ENTITY_LABELS[entry.entityType];
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        (entry.deletedByName || '').toLowerCase().includes(q) ||
        (label?.bn || '').toLowerCase().includes(q) ||
        (label?.en || '').toLowerCase().includes(q)
      );
    });
  }, [unifiedEntries, activeFilter, searchQuery]);

  if (!isOpen) return null;

  const filterTabs: Array<{ id: BinCategoryFilter; bn: string; en: string }> = [
    { id: 'all', bn: 'সবগুলো', en: 'All' },
    { id: 'transactions', bn: 'মূল লেনদেন', en: 'Transactions' },
    { id: 'ay_byay', bn: 'আয়-ব্যয়', en: 'Ay-Byay' },
    { id: 'staff', bn: 'স্টাফ ও মালিক', en: 'Staff & Owners' },
    { id: 'operations', bn: 'টিকেট ও হাজিরা', en: 'Tickets & Att.' },
    { id: 'settings', bn: 'ইউজার ও সেটিংস', en: 'Users & Ads' }
  ];

  const handleRestoreClick = async (entry: UnifiedBinEntry) => {
    if (busyKey || isEmptying) return;
    sounds.playTap();
    setBusyKey(entry.key);
    try {
      if (entry.kind === 'main_tx' && entry.trx) {
        await Promise.resolve(onRestore(entry.trx.id));
      } else if (entry.kind === 'bin_item' && entry.binItem && onRestoreBinItem) {
        await Promise.resolve(onRestoreBinItem(entry.binItem));
      }
    } catch (err) {
      console.error('Recycle bin restore failed:', err);
      showToast(
        isBn ? '❌ ডেটা রিস্টোর ব্যর্থ হয়েছে! আবার চেষ্টা করুন।' : 'Restore failed! Please try again.',
        'error'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handlePermanentDeleteClick = async (entry: UnifiedBinEntry) => {
    if (busyKey || isEmptying) return;
    const confirmed = await showConfirm({
      message: isBn
        ? `"${entry.title}" স্থায়ীভাবে মুছে ফেলতে চান? এটি আর পুনরুদ্ধার করা যাবে না।`
        : `Permanently delete "${entry.title}"? This cannot be undone.`,
      confirmLabel: isBn ? 'স্থায়ীভাবে মুছুন' : 'Delete Permanently',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (!confirmed) return;

    sounds.playTap();
    setBusyKey(entry.key);
    try {
      if (entry.kind === 'main_tx' && entry.trx) {
        await Promise.resolve(onPermanentDelete(entry.trx.id));
      } else if (entry.kind === 'bin_item' && entry.binItem && onPermanentDeleteBinItem) {
        await Promise.resolve(onPermanentDeleteBinItem(entry.binItem));
      }
    } catch (err) {
      console.error('Recycle bin permanent delete failed:', err);
      showToast(
        isBn ? '❌ স্থায়ীভাবে মুছতে ব্যর্থ হয়েছে! আবার চেষ্টা করুন।' : 'Permanent delete failed! Please try again.',
        'error'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-100 dark:bg-slate-950 flex flex-col select-none animate-in slide-in-from-right duration-200">
      {/* Top Bar */}
      <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 h-14 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              {isBn ? 'রিসাইকেল বিন' : 'Recycle Bin'}
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 tabular-nums shrink-0">
              {isBn ? toBengaliNumber(unifiedEntries.length) : unifiedEntries.length}
            </span>
          </div>
        </div>

        {isAdmin && unifiedEntries.length > 0 && (
          <button
            disabled={isEmptying}
            onClick={async () => {
              const confirmed = await showConfirm({
                message: isBn
                  ? `রিসাইকেল বিনের সকল (${toBengaliNumber(unifiedEntries.length)}টি) ডিলিট করা ডেটা স্থায়ীভাবে মুছে ফেলতে চান?`
                  : `Permanently delete all ${unifiedEntries.length} items in the recycle bin?`,
                confirmLabel: isBn ? 'সব মুছুন' : 'Empty All',
                cancelLabel: isBn ? 'বাতিল' : 'Cancel',
                danger: true
              });
              if (confirmed) {
                sounds.playTap();
                setIsEmptying(true);
                try {
                  await Promise.resolve(onEmptyTrash());
                } catch (err) {
                  console.error('Empty recycle bin failed:', err);
                  showToast(
                    isBn ? '❌ রিসাইকেল বিন খালি করতে ব্যর্থ হয়েছে!' : 'Failed to empty recycle bin!',
                    'error'
                  );
                } finally {
                  setIsEmptying(false);
                }
              }
            }}
            className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-xs font-bold text-[#E52E2E] hover:bg-rose-100 dark:hover:bg-rose-950/60 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isEmptying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            <span>{isBn ? 'সব খালি করুন' : 'Empty All'}</span>
          </button>
        )}
      </div>

      {/* 30-Day Per-Item Auto-Delete Notice */}
      <div className="bg-amber-50/90 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/50 px-4 py-2 flex items-center gap-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
        <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          {isBn
            ? `প্রতিটি ডেটা ডিলিট হওয়ার তারিখ থেকে আলাদাভাবে ${toBengaliNumber(RECYCLE_BIN_RETENTION_DAYS)} দিন পর্যন্ত এখানে থাকবে এবং ${toBengaliNumber(RECYCLE_BIN_RETENTION_DAYS)} দিন পর স্বয়ংক্রিয়ভাবে স্থায়ী মুছে যাবে।`
            : `Each deleted item is kept individually for ${RECYCLE_BIN_RETENTION_DAYS} days from its deletion date and auto-deletes permanently afterward.`}
        </span>
      </div>

      {/* Search & Category Filter Bar */}
      {unifiedEntries.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 py-2.5 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isBn
                  ? 'নাম, ধরন বা বিবরণ দিয়ে খুঁজুন...'
                  : 'Search by title, type, or details...'
              }
              className="w-full h-9 pl-9 pr-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-400/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {filterTabs.map((tab) => {
              const count = groupCounts[tab.id];
              if (tab.id !== 'all' && count === 0) return null;
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setActiveFilter(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                    active
                      ? 'bg-[#E52E2E] text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{isBn ? tab.bn : tab.en}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {isBn ? toBengaliNumber(count) : count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* List Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 pb-24 max-w-4xl w-full mx-auto">
        {filteredEntries.length === 0 ? (
          <div className="py-20 text-center text-slate-400">
            <AlertCircle className="w-12 h-12 mx-auto stroke-1 text-slate-300 dark:text-slate-600 mb-2" />
            <p className="text-sm font-semibold">
              {unifiedEntries.length === 0
                ? isBn
                  ? 'রিসাইকেল বিনে কোনো ডিলিট করা তথ্য নেই'
                  : 'Recycle bin is empty'
                : isBn
                ? 'খোঁজা ফলাফলে কোনো তথ্য পাওয়া যায়নি'
                : 'No matching deleted items found'}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {isBn
                ? 'অ্যাডমিন প্যানেল বা অ্যাপ থেকে ডিলিট করা যেকোনো ডেটা এখানে সংরক্ষিত থাকবে ও রিস্টোর করা যাবে।'
                : 'Any data deleted across the app will appear here for restoration.'}
            </p>
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const meta = ENTITY_LABELS[entry.entityType] || ENTITY_LABELS.notification;
            const isBusy = busyKey === entry.key;

            return (
              <div
                key={entry.key}
                className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap mb-1">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${meta.badgeClass}`}
                    >
                      {isBn ? meta.bn : meta.en}
                    </span>

                    {entry.retentionDaysLeft !== undefined && (
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg border tabular-nums ${
                          entry.retentionDaysLeft <= 3
                            ? 'bg-rose-50 text-[#E52E2E] border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
                            : entry.retentionDaysLeft <= 7
                            ? 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
                            : 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <Clock className="w-2.5 h-2.5" />
                        <span>
                          {entry.retentionDaysLeft <= 1 && entry.retentionHoursLeft !== undefined && entry.retentionHoursLeft < 24
                            ? isBn
                              ? `${toBengaliNumber(Math.max(1, entry.retentionHoursLeft))} ঘণ্টা বাকি`
                              : `${Math.max(1, entry.retentionHoursLeft)}h left`
                            : isBn
                            ? `${toBengaliNumber(entry.retentionDaysLeft)} দিন বাকি`
                            : `${entry.retentionDaysLeft}d left`}
                        </span>
                      </span>
                    )}

                    {isSubAdmin && entry.canModify && Number.isFinite(entry.minsLeft) && entry.minsLeft > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.5 rounded-md border border-amber-200/70">
                        <Clock className="w-2.5 h-2.5" />
                        <span>{isBn ? `${toBengaliNumber(entry.minsLeft)} মিঃ` : `${entry.minsLeft}m`}</span>
                      </span>
                    )}
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {entry.title}
                  </h4>

                  {entry.subtitle && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                      {entry.subtitle}
                    </p>
                  )}

                  <div className="flex items-center gap-2.5 flex-wrap mt-1.5">
                    {entry.amount !== undefined && entry.amount > 0 && (
                      <span className="text-xs font-extrabold text-[#E52E2E] tabular-nums">
                        {formatCurrency(entry.amount, lang)}
                      </span>
                    )}
                    {entry.deletedAtLabel && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {isBn ? `ডিলিট: ${entry.deletedAtLabel}` : `Deleted: ${entry.deletedAtLabel}`}
                      </span>
                    )}
                    {entry.expiresAtLabel && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        • {isBn ? `অটো ডিলিট: ${entry.expiresAtLabel}` : `Auto-delete: ${entry.expiresAtLabel}`}
                      </span>
                    )}
                    {entry.deletedByName && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        • {entry.deletedByName}
                      </span>
                    )}
                  </div>
                </div>

                {entry.canModify ? (
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      disabled={isBusy || isEmptying}
                      onClick={() => handleRestoreClick(entry)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 transition-all"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      <span>{isBn ? 'রিস্টোর' : 'Restore'}</span>
                    </button>

                    <button
                      disabled={isBusy || isEmptying}
                      onClick={() => handlePermanentDeleteClick(entry)}
                      className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-[#E52E2E] border border-rose-200/70 dark:border-rose-800/60 flex items-center justify-center cursor-pointer disabled:opacity-50 active:scale-95 transition-all"
                      title={isBn ? 'স্থায়ীভাবে মুছুন' : 'Delete Permanently'}
                    >
                      <Trash className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 shrink-0 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 self-end sm:self-center">
                    <Lock className="w-3 h-3" />
                    <span>
                      {entry.isOwner && entry.expired
                        ? isBn
                          ? 'সময় শেষ'
                          : 'Expired'
                        : isBn
                        ? 'সংরক্ষিত'
                        : 'Read-Only'}
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
