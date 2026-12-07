import React, { useState, useMemo } from 'react';
import { Transaction } from '../types';
import {
  formatCurrency,
  getMonthBengaliName,
  getTransactionMonth,
  isIncomeTransaction,
  parseNumber
} from '../data/categories';
import { ConfirmModal } from './ConfirmModal';
import {
  Search,
  ArrowUpRight,
  ArrowDownRight,
  ChevronRight,
  Trash2,
  Edit2,
  Clock,
  Printer,
  Download,
  Loader2,
  Calendar
} from 'lucide-react';
import { TransactionModificationCheck, formatRemainingCountdown } from '../../../utils/permissions';
import { getLocalDateString, getLocalYearMonth } from '../../../utils/formatters';
import { generateAyByayReportPdf, AyByayReportKind } from '../utils/ayByayReportPdf';
import { AyByayReportPrintPortal, AyByayReportPrintData } from './AyByayReportPrintPortal';

interface TransactionListProps {
  transactions: Transaction[];
  selectedMonth?: string;
  activeTypeFilter: 'all' | 'income' | 'expense';
  onTypeFilterChange: (type: 'all' | 'income' | 'expense') => void;
  onSelectTransaction: (txn: Transaction) => void;
  onEditTransaction: (txn: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  currencySymbol?: string;
  companyName?: string;
  isAdminLoggedIn?: boolean;
  canModifyTransaction?: (txn: Transaction) => boolean;
  getModifyInfo?: (txn: Transaction) => TransactionModificationCheck;
}

export const TransactionList: React.FC<TransactionListProps> = ({
  transactions,
  selectedMonth,
  activeTypeFilter,
  onTypeFilterChange,
  onSelectTransaction,
  onEditTransaction,
  onDeleteTransaction,
  currencySymbol = '৳',
  companyName = 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
  isAdminLoggedIn = false,
  canModifyTransaction,
  getModifyInfo
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'month' | 'today' | 'week'>('month');
  const [deleteConfirmTxn, setDeleteConfirmTxn] = useState<Transaction | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  const activeTargetMonth = selectedMonth || getLocalYearMonth();
  const activeMonthLabel = getMonthBengaliName(activeTargetMonth);

  // Strictly scope all transactions to activeTargetMonth first; today/week are subsets within activeTargetMonth
  const dateScopedTransactions = useMemo(() => {
    if (!Array.isArray(transactions)) return [];
    const today = getLocalDateString();
    const now = new Date();
    const startOfWeek = getLocalDateString(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
    );

    return transactions.filter((t) => {
      if (!t) return false;
      const tDate = String(t.date || '');
      if (getTransactionMonth(tDate) !== activeTargetMonth) return false;
      if (dateFilter === 'today' && tDate !== today) return false;
      if (dateFilter === 'week' && tDate < startOfWeek) return false;
      return true;
    });
  }, [transactions, dateFilter, activeTargetMonth]);

  // Filter transactions based on type & search and sort chronologically (1st entry first, newer entries below)
  const filteredList = useMemo(() => {
    const matched = dateScopedTransactions.filter((t) => {
      if (activeTypeFilter !== 'all' && t.type !== activeTypeFilter) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = String(searchQuery).toLowerCase().trim();
        const matchDesc = String(t.description || '').toLowerCase().includes(q);
        const matchCat = String(t.category || '').toLowerCase().includes(q);
        const matchNote = String(t.note || '').toLowerCase().includes(q);
        const matchAmount = String(t.amount || '').includes(q);
        if (!matchDesc && !matchCat && !matchNote && !matchAmount) {
          return false;
        }
      }

      return true;
    });

    const getCreatedTs = (txn: Transaction): number => {
      if (txn.createdAt) {
        const ts = new Date(txn.createdAt).getTime();
        if (Number.isFinite(ts) && ts > 0) return ts;
      }
      const idMatch = String(txn.id || '').match(/(\d{10,})/);
      if (idMatch) {
        const num = Number(idMatch[1]);
        if (Number.isFinite(num)) return num;
      }
      return 0;
    };

    return [...matched].sort((a, b) => {
      const dateCmp = String(a.date || '').localeCompare(String(b.date || ''));
      if (dateCmp !== 0) return dateCmp;
      const tA = getCreatedTs(a);
      const tB = getCreatedTs(b);
      if (tA !== tB) return tA - tB;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }, [dateScopedTransactions, activeTypeFilter, searchQuery]);

  // Period Totals Summary
  const summaryTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    filteredList.forEach((t) => {
      const amt = parseNumber(t.amount);
      if (isIncomeTransaction(t)) income += amt;
      else expense += amt;
    });
    return {
      income,
      expense,
      net: income - expense
    };
  }, [filteredList]);

  const ledgerReportPayload = useMemo<AyByayReportPrintData>(() => {
    const sortedChronological = [...filteredList].sort((a, b) => {
      const dA = new Date(a.date).getTime() || 0;
      const dB = new Date(b.date).getTime() || 0;
      if (dA !== dB) return dA - dB;
      const tA = new Date(a.createdAt || 0).getTime() || 0;
      const tB = new Date(b.createdAt || 0).getTime() || 0;
      return tA - tB;
    });

    const totalIncome = sortedChronological
      .filter((t) => isIncomeTransaction(t))
      .reduce((acc, t) => acc + parseNumber(t.amount), 0);
    const totalExpense = sortedChronological
      .filter((t) => !isIncomeTransaction(t))
      .reduce((acc, t) => acc + parseNumber(t.amount), 0);

    const catMap: Record<string, number> = {};
    sortedChronological.forEach((t) => {
      const cat = String(t.category || 'অন্যান্য');
      catMap[cat] = (catMap[cat] || 0) + parseNumber(t.amount);
    });
    const denom =
      activeTypeFilter === 'income'
        ? totalIncome
        : activeTypeFilter === 'expense'
          ? totalExpense
          : totalIncome + totalExpense;

    const categoryBreakdown = Object.entries(catMap)
      .map(([category, amount]) => ({
        category,
        amount,
        percentage: denom > 0 ? Math.min(100, Math.round((amount / denom) * 100)) : 0
      }))
      .sort((a, b) => b.amount - a.amount);

    const kind: AyByayReportKind =
      activeTypeFilter === 'income'
        ? 'income'
        : activeTypeFilter === 'expense'
          ? 'expense'
          : 'ledger';

    const title =
      activeTypeFilter === 'income'
        ? 'মোট আয় ও জমা লেনদেন প্রতিবেদন'
        : activeTypeFilter === 'expense'
          ? 'মোট ব্যয় ও খরচ লেনদেন প্রতিবেদন'
          : 'পূর্ণাঙ্গ লেনদেন খতিয়ান প্রতিবেদন';

    const periodLabel =
      dateFilter === 'today'
        ? `${activeMonthLabel} (আজ)`
        : dateFilter === 'week'
          ? `${activeMonthLabel} (এই সপ্তাহ)`
          : activeMonthLabel;

    return {
      kind,
      title,
      subtitle: `${periodLabel} • মোট ${sortedChronological.length} টি লেনদেনের আনুষ্ঠানিক হিসাব`,
      companyName,
      periodLabel,
      currencySymbol,
      transactions: sortedChronological,
      categoryBreakdown,
      totals: {
        income: totalIncome,
        expense: totalExpense,
        net: totalIncome - totalExpense
      },
      searchQuery
    };
  }, [
    filteredList,
    activeTypeFilter,
    dateFilter,
    activeMonthLabel,
    companyName,
    currencySymbol,
    searchQuery
  ]);

  const handleDownloadLedgerPdf = async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      await generateAyByayReportPdf({
        ...ledgerReportPayload,
        fileNamePrefix: `ledger-${activeTargetMonth}-${activeTypeFilter}-${dateFilter}`
      });
    } catch (err) {
      console.error('Ledger PDF error:', err);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-4 no-print">
      {/* Compact 3-Column Current Month Summary Bar */}
      <div className="grid grid-cols-3 gap-2 p-2.5 sm:p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">মোট আয়</div>
          <div className="text-xs sm:text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums truncate mt-0.5">
            {formatCurrency(summaryTotals.income, currencySymbol)}
          </div>
        </div>
        <div className="min-w-0 border-x border-slate-200 dark:border-slate-700 px-2">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">মোট ব্যয়</div>
          <div className="text-xs sm:text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums truncate mt-0.5">
            {formatCurrency(summaryTotals.expense, currencySymbol)}
          </div>
        </div>
        <div className="min-w-0 pl-1">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">নিট ব্যালেন্স</div>
          <div
            className={`text-xs sm:text-sm font-extrabold tabular-nums truncate mt-0.5 ${
              summaryTotals.net >= 0
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatCurrency(summaryTotals.net, currencySymbol)}
          </div>
        </div>
      </div>

      {/* Period Segmented Selector (Strictly within Current Month) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>লেনদেন তালিকা</span>
          </span>
          <span className="text-xs text-slate-400" aria-hidden="true">
            ·
          </span>
          <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
            {filteredList.length} টি
          </span>
        </div>

        <div className="grid grid-cols-3 sm:inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/70 dark:border-slate-700/70 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setDateFilter('month')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap truncate cursor-pointer ${
              dateFilter === 'month'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {activeMonthLabel}
          </button>
          <button
            type="button"
            onClick={() => setDateFilter('today')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
              dateFilter === 'today'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            আজ
          </button>
          <button
            type="button"
            onClick={() => setDateFilter('week')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
              dateFilter === 'week'
                ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs font-bold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            এই সপ্তাহ
          </button>
        </div>
      </div>

      {/* Search & Clean Two-Zone Filter/Export Controls */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="বিবরণ, খাত বা নোট দিয়ে খুঁজুন..."
            className="w-full h-10 pl-9 pr-9 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg flex items-center justify-center text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          {/* Segmented Type Filter */}
          <div className="grid grid-cols-3 sm:inline-flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/70 dark:border-slate-700/70 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onTypeFilterChange('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap tabular-nums ${
                activeTypeFilter === 'all'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              সব ({dateScopedTransactions.length})
            </button>
            <button
              type="button"
              onClick={() => onTypeFilterChange('income')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTypeFilter === 'income'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
            >
              আয়
            </button>
            <button
              type="button"
              onClick={() => onTypeFilterChange('expense')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTypeFilter === 'expense'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
              }`}
            >
              ব্যয়
            </button>
          </div>

          {/* Balanced Print & PDF Actions */}
          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPrinting(true)}
              className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap border border-slate-200 dark:border-slate-700"
              title="ফিল্টার করা তালিকা প্রিন্ট করুন"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>প্রিন্ট</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadLedgerPdf}
              disabled={isDownloadingPdf}
              className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 shadow-2xs"
              title="PDF ডাউনলোড করুন"
            >
              {isDownloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* Clean Single-Elevation Transaction List */}
      <div className="border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
        {filteredList.length === 0 ? (
          <div className="text-center py-12 px-4">
            <p className="text-slate-600 dark:text-slate-300 text-sm font-semibold">
              {activeMonthLabel} মাসে কোনো লেনদেন পাওয়া যায়নি
            </p>
            <p className="text-slate-400 dark:text-slate-500 text-xs mt-1">
              নতুন আয় বা ব্যয়ের এন্ট্রি যোগ করলে এখানে দেখতে পাবেন
            </p>
          </div>
        ) : (
          filteredList.map((entry, idx) => {
            const isIncome = entry.type === 'income';
            const canModify = canModifyTransaction ? canModifyTransaction(entry) : isAdminLoggedIn;
            const modInfo = getModifyInfo ? getModifyInfo(entry) : null;

            return (
              <div
                key={entry.id}
                onClick={() => onSelectTransaction(entry)}
                className="group p-3.5 sm:p-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition cursor-pointer active:bg-slate-50"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-black text-[11px] flex items-center justify-center shrink-0 mt-2 tabular-nums">
                      {(idx + 1).toLocaleString('bn-BD')}
                    </span>
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isIncome
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isIncome ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowDownRight className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                        {entry.description || entry.category}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        <span
                          className={`font-semibold ${
                            isIncome
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {entry.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{entry.date}</span>
                        {entry.paymentMethod && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{entry.paymentMethod}</span>
                          </>
                        )}
                      </div>

                      {entry.note && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed break-words line-clamp-2">
                          {entry.note}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right-aligned Tabular Amount */}
                  <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                    <span
                      className={`text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                        isIncome
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isIncome ? '+' : '-'}
                      {formatCurrency(entry.amount, currencySymbol)}
                    </span>
                    {!canModify && (
                      <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 transition" />
                    )}
                  </div>
                </div>

                {/* Clean Action Strip when editable */}
                {canModify && (
                  <div className="flex items-center justify-end gap-1.5 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    {modInfo && Number.isFinite(modInfo.remainingMs) && modInfo.remainingMs > 0 && (
                      <span
                        title="সাব-অ্যাডমিন এডিট/ডিলিট করার বাকি সময়"
                        className="mr-auto inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums"
                      >
                        <Clock className="w-3 h-3" />
                        <span>{formatRemainingCountdown(modInfo.remainingMs, true)}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditTransaction(entry);
                      }}
                      title="এডিট করুন"
                      className="h-8 px-2.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-slate-800 transition inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>এডিট</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteConfirmTxn(entry);
                      }}
                      title="ডিলিট করুন"
                      className="h-8 px-2.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition inline-flex items-center gap-1 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>ডিলিট</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Confirm Delete Modal */}
      <ConfirmModal
        isOpen={!!deleteConfirmTxn}
        title="এন্ট্রি ডিলিট নিশ্চিতকরণ"
        message={`আপনি কি নিশ্চিত "${deleteConfirmTxn?.description || ''}" লেনদেনটি স্থায়ীভাবে মুছে ফেলতে চান?`}
        confirmText="হ্যাঁ, ডিলিট করুন"
        cancelText="বাতিল"
        type="danger"
        onConfirm={() => {
          if (deleteConfirmTxn) {
            onDeleteTransaction(deleteConfirmTxn.id);
            setDeleteConfirmTxn(null);
          }
        }}
        onCancel={() => setDeleteConfirmTxn(null)}
      />

      <AyByayReportPrintPortal
        isOpen={isPrinting}
        data={ledgerReportPayload}
        onAfterPrint={() => setIsPrinting(false)}
      />
    </div>
  );
};
