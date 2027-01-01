import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  ArrowLeft, 
  Plus, 
  Trash2, 
  Check, 
  Users, 
  Phone, 
  ArrowDownLeft, 
  ArrowUpRight, 
  FileText, 
  Printer, 
  Search, 
  X, 
  Upload, 
  Image as ImageIcon,
  Edit2,
  AlertTriangle,
  Download,
  CheckCircle2,
  Calendar,
  ChevronDown,
  FileSpreadsheet,
  History,
  Sparkles,
  ChevronRight,
  RotateCcw
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { Language, QuickHisabOwner, StaffAccount, StaffTransaction, UserSession } from '../types';
import { initialQuickHisabOwners } from '../data/initialData';
import { formatCurrency, toBengaliNumber, toEnglishNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { compressImage } from '../utils/imageCompressor';
import { savePersistentImage } from '../utils/imageStorage';
import { useSubViewBack } from '../utils/useSubViewBack';
import { doesOwnerMatchAccount, isActualStaffAccount, isDualOwnerStaffAccount, isNonStaffRoleAccount, isOwnerRoleAccount, isSubAdminOrAdminAccountMatch, normalizePersonName } from '../utils/ownerDueSync';
import { archiveToRecycleBin } from '../utils/recycleBin';
import { canModifyOwnedRecord, formatRemainingCountdown, getActorStamp, hasSubAdminPermission, normalizePhoneNumber } from '../utils/permissions';
import { StaffSheetSyncModal } from './StaffSheetSyncModal';
import {
  DEFAULT_STAFF_SHEET_CONFIG,
  StaffSheetSyncConfig,
  flushPendingStaffSheetOps,
  isStaffSheetSyncActive,
  subscribeStaffSheetConfig
} from '../utils/staffSheetSync';

interface StaffManagerModalProps {
  isOpen: boolean;
  staffAccounts: StaffAccount[];
  quickHisabOwners?: QuickHisabOwner[];
  lang: Language;
  user: UserSession | null;
  onClose: () => void;
  onSaveStaffAccounts: (updated: StaffAccount[]) => void;
  onDeleteStaffAccount?: (staffId: string) => void;
  onDeleteStaffTransaction?: (staffId: string, txId: string) => void;
  onLogAction?: (action: string, actionBn: string, details: string) => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

export const StaffManagerModal: React.FC<StaffManagerModalProps> = ({
  isOpen,
  staffAccounts,
  quickHisabOwners,
  lang,
  user,
  onClose,
  onSaveStaffAccounts,
  onDeleteStaffAccount,
  onDeleteStaffTransaction,
  onLogAction,
  onSubViewChange
}) => {
  const isBn = lang === 'bn';

  const [accounts, setAccounts] = useState<StaffAccount[]>(staffAccounts);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals inside Staff Manager
  const [isAddStaffOpen, setIsAddStaffOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffAccount | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<StaffAccount | null>(null);

  // Month Selection & Historical Ledger State (defaults to latest active/running month)
  const getCurrentYearMonth = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  };
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentYearMonth());
  const [staffDetailMonth, setStaffDetailMonth] = useState<string>(() => getCurrentYearMonth());
  const [staffDetailScope, setStaffDetailScope] = useState<'active' | 'history'>('active');
  const [printingMonth, setPrintingMonth] = useState<string>(() => getCurrentYearMonth());
  const [printingScope, setPrintingScope] = useState<'active' | 'history'>('active');

  // Dedicated Member-by-Member Monthly History Modal State
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyMonth, setHistoryMonth] = useState<string>(() => getCurrentYearMonth());
  const [historyStaffId, setHistoryStaffId] = useState<string>('');
  const [historySearch, setHistorySearch] = useState('');

  // Custom Confirmation & Toast States
  const [deletingStaff, setDeletingStaff] = useState<StaffAccount | null>(null);
  const [deletingTx, setDeletingTx] = useState<{ staffId: string; txId: string; note: string; amount: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [staffSheetCfg, setStaffSheetCfg] = useState<StaffSheetSyncConfig>(DEFAULT_STAFF_SHEET_CONFIG);
  const [isStaffSheetModalOpen, setIsStaffSheetModalOpen] = useState(false);

  useEffect(() => {
    if (!isOpen || user?.role !== 'admin') return;
    const unsub = subscribeStaffSheetConfig((cfg) => {
      setStaffSheetCfg(cfg);
      if (isStaffSheetSyncActive(cfg)) {
        void flushPendingStaffSheetOps(cfg).catch(() => {});
      }
    });
    return unsub;
  }, [isOpen, user?.role]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Add Dues / Collection Entry State
  const [entryStaff, setEntryStaff] = useState<StaffAccount | null>(null);
  const [editingTx, setEditingTx] = useState<StaffTransaction | null>(null);
  const [entryType, setEntryType] = useState<'due' | 'collection'>('due');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryUserName, setEntryUserName] = useState('');
  const [entryCustomerName, setEntryCustomerName] = useState('');
  const [entryAddress, setEntryAddress] = useState('');
  const [entryReference, setEntryReference] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [entryDate, setEntryDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState('লাইন টেকনিশিয়ান');
  const [staffAddress, setStaffAddress] = useState('');
  const [staffReference, setStaffReference] = useState('');
  const [staffAvatar, setStaffAvatar] = useState('');
  const [staffNotes, setStaffNotes] = useState('');
  const [initialDue, setInitialDue] = useState('');
  const [dueViewMode, setDueViewMode] = useState<'due' | 'settled' | 'all'>('due');
  const [accountSourceMode, setAccountSourceMode] = useState<'staff' | 'owner' | 'custom'>('staff');
  const [selectedStaffOptionId, setSelectedStaffOptionId] = useState('');
  const [selectedOwnerOptionId, setSelectedOwnerOptionId] = useState('');

  const [nonStaffVersion, setNonStaffVersion] = useState(0);
  useEffect(() => {
    const handleNonStaffUpdated = () => setNonStaffVersion((v) => v + 1);
    window.addEventListener('non-staff-users-updated', handleNonStaffUpdated);
    return () => window.removeEventListener('non-staff-users-updated', handleNonStaffUpdated);
  }, []);

  // Full active staff roster (for 1-click dropdown selection even when their company due is 0)
  const staffRoster = React.useMemo(() => {
    void nonStaffVersion;
    return (accounts || []).filter(isActualStaffAccount);
  }, [accounts, nonStaffVersion]);

  // Deduplicated unique owners list from Quick Hisab for 1-click form autofill
  const uniqueOwners = React.useMemo(() => {
    const source = quickHisabOwners && quickHisabOwners.length > 0 ? quickHisabOwners : initialQuickHisabOwners;
    const seen = new Set<string>();
    return (source || []).filter((o) => {
      if (!o || !o.name) return false;
      const phoneKey = normalizePhoneNumber(toEnglishNumber(o.phone || ''));
      const nameKey = normalizePersonName(o.name, true);
      const key = phoneKey.length >= 6 ? `p:${phoneKey}` : `n:${nameKey}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [quickHisabOwners]);

  // Format YYYY-MM into friendly Bengali/English label (e.g. '2026-10' -> 'অক্টোবর ২০২৬')
  const formatMonthLabelBn = (ym: string): string => {
    if (!ym || ym === 'all') return isBn ? 'সকল মাস (সর্বমোট)' : 'All Time (Total)';
    const parts = ym.split('-');
    if (parts.length < 2) return ym;
    const year = parseInt(parts[0], 10);
    const monthIdx = parseInt(parts[1], 10) - 1;
    const monthNamesBn = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
    ];
    const monthNamesEn = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    if (isBn) {
      const monthName = monthNamesBn[monthIdx] || parts[1];
      return `${monthName} ${toBengaliNumber(year)}`;
    }
    const monthName = monthNamesEn[monthIdx] || parts[1];
    return `${monthName} ${year}`;
  };

  // Compute all available months from all historical transactions across all accounts
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    const now = new Date();
    const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    monthsSet.add(currentYM);

    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevYM = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
    monthsSet.add(prevYM);

    (accounts || []).forEach((acc) => {
      (acc.transactions || []).forEach((tx) => {
        if (tx.date && tx.date.length >= 7) {
          const ym = tx.date.substring(0, 7);
          if (/^\d{4}-\d{2}$/.test(ym)) {
            monthsSet.add(ym);
          }
        }
      });
    });

    return Array.from(monthsSet).sort().reverse();
  }, [accounts]);

  const normalizeDateStr = (raw?: string, created?: number): string => {
    const eng = toEnglishNumber(String(raw || '').trim());
    if (/^\d{4}-\d{2}-\d{2}/.test(eng)) return eng.slice(0, 10);
    if (typeof created === 'number' && Number.isFinite(created) && created > 0) {
      const d = new Date(created);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return '';
  };

  // Sort transactions chronologically: Oldest date/entry first (top), newest last (bottom)
  const getSortedTransactions = (txs: StaffTransaction[] = []) => {
    return txs
      .map((tx, idx) => ({ tx, idx }))
      .sort((a, b) => {
        const dA = normalizeDateStr(a.tx.date, a.tx.created);
        const dB = normalizeDateStr(b.tx.date, b.tx.created);
        if (dA !== dB) return dA.localeCompare(dB);
        const timeA = a.tx.created || (dA ? new Date(dA).getTime() : 0);
        const timeB = b.tx.created || (dB ? new Date(dB).getTime() : 0);
        if (timeA !== timeB) return timeA - timeB;
        return a.idx - b.idx;
      })
      .map((item) => item.tx);
  };

  // Compute FULL monthly metrics (History view — keeps every settled & new cycle in the month)
  const getAccountMonthlyMetrics = (acc: StaffAccount, monthKey: string) => {
    const allTxs = acc.transactions || [];
    if (monthKey === 'all') {
      const txDue = allTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const txCollected = allTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const periodDue = allTxs.length === 0 && (acc.totalDue || 0) > 0 ? (acc.totalDue || 0) : txDue;
      const periodCollected = allTxs.length === 0 && (acc.totalCollected || 0) > 0 ? (acc.totalCollected || 0) : txCollected;
      const closingDue = Math.max(0, periodDue - periodCollected);
      return {
        openingBalance: 0,
        periodDue,
        periodCollected,
        closingDue,
        transactions: allTxs,
        allTransactionsCount: allTxs.length
      };
    }

    // Specific month YYYY-MM
    const startDate = `${monthKey}-01`;
    const pastTxs = allTxs.filter((t) => {
      const d = normalizeDateStr(t.date, t.created);
      return d !== '' && d < startDate;
    });
    const pastDue = pastTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const pastColl = pastTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const openingBalance = Math.max(0, pastDue - pastColl);

    const monthTxs = allTxs.filter((t) => normalizeDateStr(t.date, t.created).startsWith(monthKey));
    const periodDue = monthTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const periodCollected = monthTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const closingDue = Math.max(0, openingBalance + periodDue - periodCollected);

    return {
      openingBalance,
      periodDue,
      periodCollected,
      closingDue,
      transactions: monthTxs,
      allTransactionsCount: allTxs.length
    };
  };

  // Compute ACTIVE CYCLE metrics (resets to fresh cycle once previous dues hit 0 and a new entry starts)
  const getAccountActiveCycleMetrics = (acc: StaffAccount, monthKey: string) => {
    const rawTxs = acc.transactions || [];
    if (rawTxs.length === 0) {
      const baseDue = Math.max(0, Number(acc.totalDue) || 0);
      const baseColl = Math.max(0, Number(acc.totalCollected) || 0);
      const baseRem = Math.max(0, baseDue - baseColl);
      return {
        openingBalance: 0,
        periodDue: monthKey === 'all' ? baseDue : 0,
        periodCollected: monthKey === 'all' ? baseColl : 0,
        closingDue: monthKey === 'all' ? baseRem : 0,
        transactions: [] as StaffTransaction[],
        allTransactionsCount: 0,
        hasPreviousSettledCycles: false,
        settledCyclesCount: 0,
        lastSettledDate: null as string | null
      };
    }

    const sortedAll = getSortedTransactions(rawTxs);
    const scopedAll =
      monthKey === 'all'
        ? sortedAll
        : sortedAll.filter((t) => {
            const d = normalizeDateStr(t.date, t.created);
            if (!d) return true;
            return d.slice(0, 7) <= monthKey;
          });

    let runningBalance = 0;
    let hadActivityInCycle = false;
    const zeroSettleIndices: number[] = [];

    scopedAll.forEach((tx, idx) => {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'due') {
        runningBalance += amt;
        if (amt > 0) hadActivityInCycle = true;
      } else {
        runningBalance -= amt;
        if (amt > 0) hadActivityInCycle = true;
      }
      if (hadActivityInCycle && Math.abs(runningBalance) <= 0.001) {
        runningBalance = 0;
        zeroSettleIndices.push(idx);
        hadActivityInCycle = false;
      }
    });

    const lastZeroIdx = zeroSettleIndices.length > 0 ? zeroSettleIndices[zeroSettleIndices.length - 1] : -1;
    const prevZeroIdx = zeroSettleIndices.length > 1 ? zeroSettleIndices[zeroSettleIndices.length - 2] : -1;
    const hasActivityAfterLastSettle = lastZeroIdx >= 0 && lastZeroIdx < scopedAll.length - 1;

    const cycleStartIdx =
      lastZeroIdx >= 0
        ? hasActivityAfterLastSettle
          ? lastZeroIdx + 1
          : prevZeroIdx + 1
        : 0;

    const settledCyclesCount = hasActivityAfterLastSettle
      ? zeroSettleIndices.length
      : Math.max(0, zeroSettleIndices.length - 1);

    const lastSettledDate =
      cycleStartIdx > 0 && lastZeroIdx >= 0
        ? normalizeDateStr(scopedAll[lastZeroIdx]?.date, scopedAll[lastZeroIdx]?.created) || null
        : null;

    const cycleTxs = scopedAll.slice(cycleStartIdx);

    if (monthKey === 'all') {
      const periodDue = cycleTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const periodCollected = cycleTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const closingDue = Math.max(0, periodDue - periodCollected);
      return {
        openingBalance: 0,
        periodDue,
        periodCollected,
        closingDue,
        transactions: cycleTxs,
        allTransactionsCount: rawTxs.length,
        hasPreviousSettledCycles: settledCyclesCount > 0 || cycleStartIdx > 0,
        settledCyclesCount,
        lastSettledDate
      };
    }

    const startDate = `${monthKey}-01`;
    const pastTxs = cycleTxs.filter((t) => {
      const d = normalizeDateStr(t.date, t.created);
      return d !== '' && d < startDate;
    });
    const pastDue = pastTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const pastColl = pastTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const openingBalance = Math.max(0, pastDue - pastColl);

    const monthTxs = cycleTxs.filter((t) => normalizeDateStr(t.date, t.created).startsWith(monthKey));
    const periodDue = monthTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const periodCollected = monthTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const closingDue = Math.max(0, openingBalance + periodDue - periodCollected);

    return {
      openingBalance,
      periodDue,
      periodCollected,
      closingDue,
      transactions: monthTxs,
      allTransactionsCount: rawTxs.length,
      hasPreviousSettledCycles: settledCyclesCount > 0 || cycleStartIdx > 0,
      settledCyclesCount,
      lastSettledDate
    };
  };

  // Helper returning either Active Cycle or Full Monthly History metrics based on scope
  const getScopedAccountMetrics = (acc: StaffAccount, monthKey: string, scope: 'active' | 'history') => {
    return scope === 'history'
      ? {
          ...getAccountMonthlyMetrics(acc, monthKey),
          hasPreviousSettledCycles: false,
          settledCyclesCount: 0,
          lastSettledDate: null as string | null
        }
      : getAccountActiveCycleMetrics(acc, monthKey);
  };

  interface SettledPaymentEntry {
    entryKey: string;
    staff: StaffAccount;
    tx: StaffTransaction | null;
    date: string;
    time: string;
    paidAmount: number;
    balanceBefore: number;
    balanceAfter: number;
    isFullSettlement: boolean;
    paymentNumber: number;
    totalPersonPayments: number;
    isLegacySummary: boolean;
    sortKey: string;
    sortTime: number;
  }

  const formatPaymentOrdinalBn = (n: number): string => {
    if (n === 1) return '১ম বার';
    if (n === 2) return '২য় বার';
    if (n === 3) return '৩য় বার';
    if (n === 4) return '৪র্থ বার';
    if (n === 5) return '৫ম বার';
    return `${toBengaliNumber(n)} বার`;
  };

  // Extract every actual payment (collection) entry separately so 0-activity staff stay excluded
  // and multiple payments by the same person each render as an independent entry.
  const getAccountSettledPaymentEntries = (acc: StaffAccount, monthKey: string): SettledPaymentEntry[] => {
    const rawTxs = acc.transactions || [];
    if (rawTxs.length === 0) {
      const baseColl = Math.max(0, Number(acc.totalCollected) || 0);
      const baseDue = Math.max(0, Number(acc.totalDue) || 0);
      const baseRem = Math.max(0, baseDue - baseColl);
      if (monthKey === 'all' && baseColl > 0) {
        return [
          {
            entryKey: `${acc.id}__legacy`,
            staff: acc,
            tx: null,
            date: acc.updatedAt ? String(acc.updatedAt).slice(0, 10) : '',
            time: '',
            paidAmount: baseColl,
            balanceBefore: baseDue,
            balanceAfter: baseRem,
            isFullSettlement: baseRem <= 0.001,
            paymentNumber: 1,
            totalPersonPayments: 1,
            isLegacySummary: true,
            sortKey: acc.updatedAt ? String(acc.updatedAt).slice(0, 10) : '',
            sortTime: acc.updatedAt ? Date.parse(acc.updatedAt) || 0 : 0
          }
        ];
      }
      return [];
    }

    const sortedAll = getSortedTransactions(rawTxs);
    let runningBalance = 0;
    const collectedEntries: Omit<SettledPaymentEntry, 'totalPersonPayments'>[] = [];
    let personMonthPaymentSeq = 0;

    sortedAll.forEach((tx, idx) => {
      const amt = Number(tx.amount) || 0;
      const dStr = normalizeDateStr(tx.date, tx.created);
      if (tx.type === 'due') {
        runningBalance += amt;
      } else {
        const balanceBefore = Math.max(0, runningBalance);
        runningBalance -= amt;
        const balanceAfter = Math.max(0, runningBalance);
        if (Math.abs(runningBalance) <= 0.001) {
          runningBalance = 0;
        }
        const matchesMonth = monthKey === 'all' || dStr.startsWith(monthKey);
        if (amt > 0 && matchesMonth) {
          personMonthPaymentSeq += 1;
          collectedEntries.push({
            entryKey: `${acc.id}__${tx.id || tx.created || idx}`,
            staff: acc,
            tx,
            date: dStr || tx.date || '',
            time: tx.time || '',
            paidAmount: amt,
            balanceBefore,
            balanceAfter,
            isFullSettlement: balanceAfter <= 0.001,
            paymentNumber: personMonthPaymentSeq,
            isLegacySummary: false,
            sortKey: dStr || '',
            sortTime: Number(tx.created) || (dStr ? new Date(dStr).getTime() : 0)
          });
        }
      }
    });

    return collectedEntries.map((entry) => ({
      ...entry,
      totalPersonPayments: personMonthPaymentSeq
    }));
  };

  // Master staff/owner accounts are shared with Attendance, Salary, Support & Quick Hisab — never delete their profile from here
  const isStaffOrLinkedOwnerAccount = (acc?: StaffAccount | null): boolean => {
    if (!acc) return false;
    if (isActualStaffAccount(acc) || isDualOwnerStaffAccount(acc) || isSubAdminOrAdminAccountMatch(acc)) {
      return true;
    }
    if (isOwnerRoleAccount(acc)) {
      return uniqueOwners.some((o) => doesOwnerMatchAccount(o, acc));
    }
    return false;
  };

  const hasCompanyDueLedgerData = (acc?: StaffAccount | null): boolean => {
    if (!acc) return false;
    return (
      (acc.transactions || []).length > 0 ||
      Math.abs(Number(acc.totalDue) || 0) > 0 ||
      Math.abs(Number(acc.totalCollected) || 0) > 0 ||
      Math.abs(Number(acc.remainingDue) || 0) > 0
    );
  };

  // Printable Report Mode State
  const [isPrintingReport, setIsPrintingReport] = useState(false);
  const [printingStaff, setPrintingStaff] = useState<StaffAccount | null>(null);

  // Mark document.body during active modal so @media print isolates #staff-print-portal-root for multi-page output
  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('has-staff-print-portal');
    return () => {
      document.body.classList.remove('has-staff-print-portal');
    };
  }, [isOpen]);

  // Reset selected month to current running local month whenever modal opens
  useEffect(() => {
    if (isOpen) {
      const currentYM = getCurrentYearMonth();
      setSelectedMonth(currentYM);
      setStaffDetailMonth(currentYM);
      setHistoryMonth(currentYM);
      setStaffDetailScope('active');
    }
  }, [isOpen]);

  // Synchronize with props
  useEffect(() => {
    setAccounts(staffAccounts);
  }, [staffAccounts]);

  // Refresh 30-min edit/delete countdown every 15s for Sub-Admin
  useEffect(() => {
    if (!isOpen || user?.role !== 'sub-admin') return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [isOpen, user?.role]);

  // Keep selectedStaff up to date if accounts change
  useEffect(() => {
    if (selectedStaff) {
      const updated = accounts.find(a => a.id === selectedStaff.id);
      if (updated) {
        setSelectedStaff(updated);
      } else {
        setSelectedStaff(null);
      }
    }
  }, [accounts]);

  // Universal device hardware/browser back button for inner sub-views (LIFO unwinding)
  const staffSubViewDepth =
    (isHistoryOpen ? 1 : 0) +
    (historyStaffId ? 1 : 0) +
    (selectedStaff ? 1 : 0) +
    (isPrintingReport ? 1 : 0) +
    (isAddStaffOpen ? 1 : 0) +
    (entryStaff || editingTx ? 1 : 0) +
    (deletingStaff ? 1 : 0) +
    (deletingTx ? 1 : 0);

  useSubViewBack(
    isOpen,
    staffSubViewDepth,
    () => {
      if (deletingStaff) {
        setDeletingStaff(null);
      } else if (deletingTx) {
        setDeletingTx(null);
      } else if (isPrintingReport) {
        setIsPrintingReport(false);
        setPrintingStaff(null);
      } else if (isAddStaffOpen) {
        setIsAddStaffOpen(false);
        setEditingStaff(null);
      } else if (entryStaff || editingTx) {
        setEntryStaff(null);
        setEditingTx(null);
      } else if (selectedStaff) {
        setSelectedStaff(null);
      } else if (historyStaffId) {
        setHistoryStaffId('');
      } else if (isHistoryOpen) {
        setIsHistoryOpen(false);
      }
    },
    onSubViewChange,
    'staffManager'
  );

  // Escape key inside StaffManagerModal
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deletingStaff) {
          setDeletingStaff(null);
        } else if (deletingTx) {
          setDeletingTx(null);
        } else if (isPrintingReport) {
          setIsPrintingReport(false);
          setPrintingStaff(null);
        } else if (isAddStaffOpen) {
          setIsAddStaffOpen(false);
          setEditingStaff(null);
        } else if (entryStaff || editingTx) {
          setEntryStaff(null);
          setEditingTx(null);
        } else if (selectedStaff) {
          setSelectedStaff(null);
        } else if (historyStaffId) {
          setHistoryStaffId('');
        } else if (isHistoryOpen) {
          setIsHistoryOpen(false);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isHistoryOpen, historyStaffId, isAddStaffOpen, entryStaff, editingTx, selectedStaff, isPrintingReport, deletingStaff, deletingTx, onClose]);

  // Accounts with active company due vs individual payment entries (only actual payments appear in Paid tab)
  const accountsWithDue = useMemo(
    () => accounts.filter((a) => {
      const m = getAccountActiveCycleMetrics(a, selectedMonth);
      return m.closingDue > 0;
    }),
    [accounts, selectedMonth]
  );

  const settledPaymentEntries = useMemo(() => {
    const entries: SettledPaymentEntry[] = [];
    accounts.forEach((a) => {
      entries.push(...getAccountSettledPaymentEntries(a, selectedMonth));
    });
    return entries.sort((a, b) => {
      if (a.sortKey !== b.sortKey) return b.sortKey.localeCompare(a.sortKey);
      if (a.sortTime !== b.sortTime) return b.sortTime - a.sortTime;
      return b.paymentNumber - a.paymentNumber;
    });
  }, [accounts, selectedMonth]);

  const getReportAccountsForMonth = (monthKey: string, scope: 'active' | 'history' = 'active') =>
    accounts.filter((a) => {
      const m = getScopedAccountMetrics(a, monthKey, scope);
      return (
        m.closingDue !== 0 ||
        m.periodDue > 0 ||
        m.periodCollected > 0 ||
        m.openingBalance !== 0 ||
        (monthKey === 'all' && ((a.totalDue || 0) > 0 || (a.totalCollected || 0) > 0 || (a.transactions || []).length > 0))
      );
    });

  const reportAccounts = useMemo(
    () => getReportAccountsForMonth(selectedMonth, 'active'),
    [accounts, selectedMonth]
  );

  // Aggregate totals across company due accounts (active cycles on main page)
  const periodTotals = useMemo(() => {
    let dueSum = 0;
    let collSum = 0;
    let remainingSum = 0;
    accounts.forEach((a) => {
      const m = getAccountActiveCycleMetrics(a, selectedMonth);
      dueSum += (m.periodDue + m.openingBalance);
      collSum += m.periodCollected;
      remainingSum += m.closingDue;
    });
    return {
      totalDues: dueSum,
      totalCollected: collSum,
      netRemainingDue: remainingSum,
    };
  }, [accounts, selectedMonth]);

  if (!isOpen) return null;

  const totalDues = periodTotals.totalDues;
  const totalCollected = periodTotals.totalCollected;
  const netRemainingDue = periodTotals.netRemainingDue;

  // Filter visible accounts / payment entries by search query
  const activeTabAccounts = dueViewMode === 'all' ? accounts : accountsWithDue;
  const filteredAccounts = activeTabAccounts.filter(a => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (a.name || '').toLowerCase().includes(q) ||
      (a.phone || '').toLowerCase().includes(q) ||
      (a.role || '').toLowerCase().includes(q)
    );
  });

  const filteredSettledEntries = settledPaymentEntries.filter((entry) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const a = entry.staff;
    const tx = entry.tx;
    return (
      (a.name || '').toLowerCase().includes(q) ||
      (a.phone || '').toLowerCase().includes(q) ||
      (a.role || '').toLowerCase().includes(q) ||
      (tx?.customerName || '').toLowerCase().includes(q) ||
      (tx?.note || '').toLowerCase().includes(q) ||
      (tx?.reference || '').toLowerCase().includes(q) ||
      (tx?.userName || '').toLowerCase().includes(q) ||
      (entry.date || '').toLowerCase().includes(q)
    );
  });

  // Handle Staff Photo Upload with Automatic Image Compression (~30KB)
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const compressedDataUrl = await compressImage(file, 400, 400, 0.85);
        setStaffAvatar(compressedDataUrl);
        sounds.playSuccess();
      } catch (err) {
        console.error('Error compressing staff photo:', err);
      }
    }
  };

  const isAdmin = user?.role === 'admin';
  const isSubAdmin = user?.role === 'sub-admin';
  const canAddDues = isAdmin || (isSubAdmin && hasSubAdminPermission(user, 'staffManager'));
  const actorStamp = getActorStamp(user) || (isAdmin ? 'admin-primary' : '');

  const canModifyAccount = (acc?: StaffAccount | null, checkTime: number = nowMs): boolean =>
    Boolean(acc && (isAdmin || canModifyOwnedRecord(acc, user, 'staffManager', checkTime).allowed));

  const canModifyTx = (tx?: StaffTransaction | null, checkTime: number = nowMs): boolean =>
    Boolean(tx && (isAdmin || canModifyOwnedRecord(tx, user, 'staffManager', checkTime).allowed));

  // Create or Update Company Due Account (reusing existing staff/owner record to avoid duplicates)
  const handleSaveStaffForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddDues) {
      showToast(isBn ? 'দুঃখিত, এই অপশনে ডেটা এন্ট্রির অনুমতি নেই' : 'Sorry, you do not have permission to add dues');
      return;
    }

    if (!staffName.trim()) {
      showToast(isBn ? 'অনুগ্রহ করে নাম লিখুন' : 'Please enter name');
      return;
    }

    const parsedInitialDue = parseFloat(toEnglishNumber(initialDue).replace(/,/g, ''));
    const initDueVal = !isNaN(parsedInitialDue) && parsedInitialDue > 0 ? parsedInitialDue : 0;

    let updatedList: StaffAccount[] = [];
    let nextTabMode: 'due' | 'settled' | 'all' = initDueVal > 0 ? 'due' : 'all';

    if (editingStaff) {
      if (!canModifyAccount(editingStaff, Date.now())) {
        showToast(
          isBn
            ? 'সাব-অ্যাডমিন শুধুমাত্র নিজের তৈরি হিসাব ৩০ মিনিটের মধ্যে এডিট করতে পারবেন'
            : 'Sub-Admin can only edit own created accounts within 30 minutes'
        );
        return;
      }
      sounds.playSuccess();
      updatedList = accounts.map(a => {
        if (a.id === editingStaff.id) {
          return {
            ...a,
            name: staffName.trim(),
            phone: staffPhone.trim(),
            role: staffRole.trim() || a.role,
            userCode: a.userCode || '',
            address: staffAddress.trim() || '',
            reference: staffReference.trim() || '',
            avatarUrl: staffAvatar || a.avatarUrl || '',
            notes: staffNotes.trim() || '',
            isActive: a.isActive !== false
          };
        }
        return a;
      });
      if (onLogAction) {
        onLogAction('Updated Account', 'হিসাব তথ্য পরিবর্তন', `${staffName.trim()} (${staffRole.trim()})`);
      }
      nextTabMode = dueViewMode;
      showToast(`"${staffName.trim()}" এর তথ্য আপডেট করা হয়েছে!`);
    } else {
      // Check if an existing staff or owner account was picked from dropdown
      const existingTargetAcc =
        (accountSourceMode === 'staff' && selectedStaffOptionId
          ? accounts.find((a) => String(a.id) === String(selectedStaffOptionId))
          : undefined) ||
        (accountSourceMode === 'owner' && selectedOwnerOptionId
          ? (() => {
              const ownerObj = uniqueOwners.find((o) => String(o.id) === String(selectedOwnerOptionId));
              return ownerObj
                ? accounts.find((a) => isOwnerRoleAccount(a) && doesOwnerMatchAccount(ownerObj, a))
                : undefined;
            })()
          : undefined);

      sounds.playSuccess();
      const nowIso = new Date().toISOString();
      const todayStr = nowIso.split('T')[0];
      const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      if (existingTargetAcc) {
        const allowAccountMetadataUpdate = canModifyAccount(existingTargetAcc, Date.now());
        if (initDueVal <= 0) {
          updatedList = accounts.map((a) => {
            if (a.id !== existingTargetAcc.id) return a;
            return {
              ...a,
              ...(allowAccountMetadataUpdate
                ? {
                    name: staffName.trim() || a.name,
                    phone: staffPhone.trim() || a.phone || '',
                    role: staffRole.trim() || a.role,
                    address: staffAddress.trim() || a.address || '',
                    reference: staffReference.trim() || a.reference || '',
                    avatarUrl: staffAvatar || a.avatarUrl || '',
                    notes: staffNotes.trim() || a.notes || ''
                  }
                : {})
            };
          });
          const targetClosing = getAccountActiveCycleMetrics(existingTargetAcc, selectedMonth).closingDue;
          nextTabMode = targetClosing > 0 ? 'due' : 'all';
          if (onLogAction) {
            onLogAction('Updated Member Role/Profile', 'সদস্যের পরিচয় ও তথ্য আপডেট', `${existingTargetAcc.name} (${staffRole.trim()})`);
          }
          showToast(`"${existingTargetAcc.name}" এর তথ্য ও পরিচয় (${staffRole.trim()}) আপডেট করা হয়েছে!`);
        } else {
          const dueTx: StaffTransaction = {
            id: `stx-${Date.now()}`,
            staffId: existingTargetAcc.id,
            type: 'due',
            amount: initDueVal,
            date: todayStr,
            time: timeStr,
            userName: existingTargetAcc.userCode || '',
            customerName: staffName.trim() || existingTargetAcc.name,
            customerAddress: staffAddress.trim() || existingTargetAcc.address || '',
            reference: staffReference.trim() || existingTargetAcc.reference || '',
            note: staffNotes.trim() || 'কোম্পানি পাওনা যোগ',
            recordedBy: actorStamp || 'admin-primary',
            created: Date.now()
          };

          updatedList = accounts.map((a) => {
            if (a.id !== existingTargetAcc.id) return a;
            const nextTxs = [...(a.transactions || []), dueTx];
            const newTotalDue = nextTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (t.amount || 0), 0);
            const newTotalCollected = nextTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (t.amount || 0), 0);
            return {
              ...a,
              ...(allowAccountMetadataUpdate
                ? {
                    role: staffRole.trim() || a.role,
                    address: staffAddress.trim() || a.address || '',
                    reference: staffReference.trim() || a.reference || '',
                    avatarUrl: staffAvatar || a.avatarUrl || '',
                    notes: staffNotes.trim() || a.notes || ''
                  }
                : {}),
              totalDue: newTotalDue,
              totalCollected: newTotalCollected,
              remainingDue: newTotalDue - newTotalCollected,
              transactions: nextTxs
            };
          });

          if (onLogAction) {
            onLogAction('Added Company Due', 'কোম্পানি পাওনা যোগ', `${existingTargetAcc.name}: ৳${initDueVal}`);
          }
          showToast(`"${existingTargetAcc.name}" এর খাতায় ${formatCurrency(initDueVal, lang)} কোম্পানি পাওনা যোগ হয়েছে!`);
        }
      } else {
        const newAccountId = `staff-${Date.now()}`;
        const createdMs = Date.now();
        const initialTx: StaffTransaction[] =
          initDueVal > 0
            ? [
                {
                  id: `stx-${createdMs}`,
                  staffId: newAccountId,
                  type: 'due',
                  amount: initDueVal,
                  date: todayStr,
                  time: timeStr,
                  userName: '',
                  customerName: staffName.trim() || '',
                  customerAddress: staffAddress.trim() || '',
                  reference: staffReference.trim() || '',
                  note: staffNotes.trim() || 'কোম্পানি পাওনা বিল',
                  recordedBy: actorStamp || 'admin-primary',
                  created: createdMs
                }
              ]
            : [];

        const newAccount: StaffAccount = {
          id: newAccountId,
          name: staffName.trim(),
          phone: staffPhone.trim(),
          role: staffRole.trim() || 'সাধারণ সদস্য / গ্রাহক',
          userCode: '',
          address: staffAddress.trim() || '',
          reference: staffReference.trim() || '',
          avatarUrl: staffAvatar || '',
          totalDue: initDueVal,
          totalCollected: 0,
          remainingDue: initDueVal,
          notes: staffNotes.trim() || '',
          isActive: true,
          baseSalary: 0,
          recordedBy: actorStamp || 'admin-primary',
          createdAt: nowIso,
          transactions: initialTx
        };

        updatedList = [newAccount, ...accounts];
        if (onLogAction) {
          onLogAction(
            initDueVal > 0 ? 'Added Company Due Account' : 'Added Member Account',
            initDueVal > 0 ? 'নতুন কোম্পানি পাওনা হিসাব যোগ' : 'নতুন সদস্য হিসাব যোগ',
            `${staffName.trim()} (${staffRole.trim()}): ৳${initDueVal}`
          );
        }
        showToast(
          initDueVal > 0
            ? `"${staffName.trim()}" এর কোম্পানি পাওনা হিসাব তৈরি হয়েছে!`
            : `"${staffName.trim()}" সদস্য হিসেবে যোগ হয়েছেন (বর্তমান পাওনা: ৳০)!`
        );
      }
    }

    const sanitizedList: StaffAccount[] = JSON.parse(JSON.stringify(updatedList));
    setAccounts(sanitizedList);
    onSaveStaffAccounts(sanitizedList);
    setDueViewMode(nextTabMode);

    // Reset form
    setIsAddStaffOpen(false);
    setEditingStaff(null);
    setSelectedStaffOptionId('');
    setSelectedOwnerOptionId('');
    setStaffName('');
    setStaffPhone('');
    setStaffRole('লাইন টেকনিশিয়ান');
    setStaffAddress('');
    setStaffReference('');
    setStaffAvatar('');
    setStaffNotes('');
    setInitialDue('');
  };

  // Auto-fill form from selected active Staff member
  const handleSelectStaffForAccount = (staffId: string) => {
    setSelectedStaffOptionId(staffId);
    if (!staffId) return;
    const picked = staffRoster.find((s) => String(s.id) === String(staffId));
    if (!picked) return;
    sounds.playTap();
    const matchedOwner = uniqueOwners.find((o) => doesOwnerMatchAccount(o, picked));
    if (isDualOwnerStaffAccount(picked)) {
      setStaffRole(picked.role || 'মালিক ও স্টাফ');
    } else if (matchedOwner && !isOwnerRoleAccount(picked)) {
      // Automatically suggest dual role if this staff is also listed as an owner
      setStaffRole(picked.role === 'ম্যানেজার / কালেক্টর' ? 'মালিক ও ম্যানেজার' : picked.role === 'লাইন টেকনিশিয়ান' ? 'মালিক ও লাইন টেকনিশিয়ান' : 'মালিক ও স্টাফ');
    } else {
      setStaffRole(picked.role || 'লাইন টেকনিশিয়ান');
    }
    setStaffName(picked.name.trim());
    setStaffPhone((picked.phone || '').trim());
    setStaffAddress((picked.address || '').trim());
    setStaffReference((picked.reference || '').trim());
    setStaffAvatar(picked.avatarUrl || '');
    if (picked.notes) {
      setStaffNotes(picked.notes.trim());
    }
  };

  // Auto-fill form from selected Quick Hisab owner
  const handleSelectOwnerForAccount = (ownerId: string) => {
    setSelectedOwnerOptionId(ownerId);
    if (!ownerId) return;
    const owner = uniqueOwners.find((o) => String(o.id) === String(ownerId));
    if (!owner) return;
    sounds.playTap();
    const matchedStaff = staffRoster.find((s) => doesOwnerMatchAccount(owner, s));
    if (matchedStaff && isDualOwnerStaffAccount(matchedStaff)) {
      setStaffRole(matchedStaff.role || 'মালিক ও স্টাফ');
    } else if (matchedStaff) {
      setStaffRole(matchedStaff.role === 'ম্যানেজার / কালেক্টর' ? 'মালিক ও ম্যানেজার' : matchedStaff.role === 'লাইন টেকনিশিয়ান' ? 'মালিক ও লাইন টেকনিশিয়ান' : 'মালিক ও স্টাফ');
    } else {
      setStaffRole('মালিক / অংশীদার');
    }
    setStaffName(owner.name.trim());
    setStaffPhone((owner.phone || '').trim());
    setStaffAddress((owner.address || '').trim());
    if (owner.avatarUrl) {
      setStaffAvatar(owner.avatarUrl);
    }
    if (owner.notes && !staffNotes.trim()) {
      setStaffNotes(owner.notes.trim());
    }
  };

  // Open Edit Account Modal
  const handleOpenEditStaff = (staff: StaffAccount) => {
    if (!canModifyAccount(staff, Date.now())) {
      showToast(
        isBn
          ? 'শুধুমাত্র নিজের তৈরি হিসাব ৩০ মিনিটের মধ্যে পরিবর্তন করা যাবে'
          : 'You can only edit accounts you created within 30 minutes'
      );
      return;
    }
    sounds.playTap();
    setEditingStaff(staff);
    const matchedOwner = uniqueOwners.find((o) => doesOwnerMatchAccount(o, staff));
    setSelectedOwnerOptionId(matchedOwner ? String(matchedOwner.id) : '');
    setSelectedStaffOptionId(isActualStaffAccount(staff) ? String(staff.id) : '');
    setStaffName(staff.name);
    setStaffPhone(staff.phone);
    setStaffRole(staff.role);
    setStaffAddress(staff.address || '');
    setStaffReference(staff.reference || '');
    setStaffAvatar(staff.avatarUrl || '');
    setStaffNotes(staff.notes || '');
    setInitialDue('');
    setIsAddStaffOpen(true);
    window.history.pushState({ staffModal: 'edit' }, '');
  };

  // Request Delete Staff Account / Clear Company Due Ledger (Open Custom Dialog)
  const handleRequestDeleteStaff = (staff: StaffAccount) => {
    if (!canModifyAccount(staff, Date.now())) {
      showToast(
        isBn
          ? 'শুধুমাত্র নিজের তৈরি হিসাব ৩০ মিনিটের মধ্যে ডিলিট করা যাবে'
          : 'You can only delete accounts you created within 30 minutes'
      );
      return;
    }
    if (isStaffOrLinkedOwnerAccount(staff) && !hasCompanyDueLedgerData(staff)) {
      showToast(
        isBn
          ? `"${staff.name}" এর কোনো কোম্পানি পাওনা বা লেনদেন নেই (মূল স্টাফ প্রোফাইল হাজিরা ও বেতনের জন্য সংরক্ষিত)`
          : `"${staff.name}" has no company due ledger to clear (staff profile preserved)`
      );
      return;
    }
    sounds.playTap();
    setDeletingStaff(staff);
    window.history.pushState({ staffModal: 'deleteStaff' }, '');
  };

  // Confirm Delete: for Staff/Owner, clears ONLY company due ledger while keeping master profile intact across the app
  const handleConfirmDeleteStaff = () => {
    if (!deletingStaff) return;
    if (!canModifyAccount(deletingStaff, Date.now())) {
      setDeletingStaff(null);
      showToast(isBn ? '৩০ মিনিটের সময়সীমা শেষ বা অনুমতি নেই' : '30-minute window expired or permission denied');
      return;
    }
    sounds.playSuccess();
    const staffId = deletingStaff.id;
    const staffName = deletingStaff.name;

    if (isStaffOrLinkedOwnerAccount(deletingStaff)) {
      const oldTxs = deletingStaff.transactions || [];
      oldTxs.forEach((tx) => {
        void archiveToRecycleBin({
          entityType: 'staff_tx',
          originalId: String(tx.id || `stx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
          title: `${deletingStaff.name} • ${tx.type === 'due' ? 'কোম্পানি পাওনা' : 'কালেকশন জমা'}`,
          subtitle: `${tx.date || ''} • ${tx.customerName || tx.note || ''}`,
          amount: Number(tx.amount) || 0,
          deletedByUser: user,
          recordedBy: tx.recordedBy,
          created: Number(tx.created) || Date.now(),
          payload: {
            staffId: deletingStaff.id,
            staffName: deletingStaff.name,
            staffPhone: deletingStaff.phone,
            staffRole: deletingStaff.role,
            transaction: tx
          }
        });
      });

      const clearedAccount: StaffAccount = {
        ...deletingStaff,
        totalDue: 0,
        totalCollected: 0,
        remainingDue: 0,
        transactions: [],
        updatedAt: new Date().toISOString()
      };
      const updated = accounts.map((a) => (a.id === staffId ? clearedAccount : a));
      const sanitizedList: StaffAccount[] = JSON.parse(JSON.stringify(updated));
      setAccounts(sanitizedList);
      onSaveStaffAccounts(sanitizedList);
      if (selectedStaff?.id === staffId) setSelectedStaff(clearedAccount);
      if (onLogAction) {
        onLogAction(
          'Cleared Company Due Ledger',
          'কোম্পানি পাওনা হিসাব খালি করা হয়েছে (স্টাফ প্রোফাইল সংরক্ষিত)',
          `Name: ${staffName}`
        );
      }
      setDeletingStaff(null);
      showToast(
        isBn
          ? `"${staffName}" এর কোম্পানি পাওনা হিসাব মুছে ফেলা হয়েছে — মূল স্টাফ প্রোফাইল (হাজিরা ও বেতন) সম্পূর্ণ নিরাপদ রয়েছে!`
          : `Company due ledger cleared for "${staffName}" (staff profile preserved)!`
      );
      return;
    }

    // Standalone custom non-staff member: safe to delete account directly
    const updated = accounts.filter(a => a.id !== staffId);
    setAccounts(updated);
    if (onDeleteStaffAccount) {
      onDeleteStaffAccount(staffId);
    } else {
      onSaveStaffAccounts(updated);
    }
    if (selectedStaff?.id === staffId) setSelectedStaff(null);
    if (onLogAction) {
      onLogAction('Deleted Custom Member Account', 'সাধারণ সদস্য হিসাব বাতিল', `Name: ${staffName}`);
    }
    setDeletingStaff(null);
    showToast(`"${staffName}" সদস্য হিসাব সফলভাবে মুছে ফেলা হয়েছে!`);
  };

  // Close Dues / Collection / Edit Entry Modal
  const handleCloseEntry = () => {
    setEntryStaff(null);
    setEditingTx(null);
    setEntryAmount('');
    setEntryUserName('');
    setEntryCustomerName('');
    setEntryAddress('');
    setEntryReference('');
    setEntryNote('');
  };

  // Open Add Due or Record Collection Entry Modal
  const handleOpenEntry = (staff: StaffAccount, type: 'due' | 'collection') => {
    if (!canAddDues) {
      showToast(isBn ? 'হিসাব এন্ট্রি করার অনুমতি নেই' : 'Permission denied');
      return;
    }
    sounds.playTap();
    setEditingTx(null);
    setEntryStaff(staff);
    setEntryType(type);
    setEntryAmount('');
    setEntryUserName('');
    setEntryCustomerName(isOwnerRoleAccount(staff) && !isDualOwnerStaffAccount(staff) ? staff.name : '');
    setEntryAddress('');
    setEntryReference('');
    setEntryNote('');
    setEntryDate(new Date().toISOString().split('T')[0]);
    window.history.pushState({ staffModal: 'entry' }, '');
  };

  // Open Edit Staff Transaction Modal (Admin or Sub-Admin own entry within 30 mins)
  const handleOpenEditTx = (staff: StaffAccount, tx: StaffTransaction) => {
    if (!canModifyTx(tx, Date.now())) {
      showToast(
        isBn
          ? 'শুধুমাত্র নিজের এন্ট্রি করা লেনদেন ৩০ মিনিটের মধ্যে এডিট করা যাবে'
          : 'You can only edit your own entry within 30 minutes'
      );
      return;
    }
    sounds.playTap();
    setEditingTx(tx);
    setEntryStaff(staff);
    setEntryType(tx.type);
    setEntryAmount(tx.amount.toString());
    setEntryUserName(tx.userName || '');
    setEntryCustomerName(tx.customerName || '');
    setEntryAddress(tx.customerAddress || '');
    setEntryReference(tx.reference || '');
    setEntryNote(tx.note || '');
    setEntryDate(tx.date || new Date().toISOString().split('T')[0]);
    window.history.pushState({ staffModal: 'entry' }, '');
  };

  // Submit Dues / Collection Entry or Save Edited Transaction
  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddDues) {
      showToast(isBn ? 'হিসাব এন্ট্রি করার অনুমতি নেই' : 'Permission denied');
      return;
    }
    if (!entryStaff) return;

    if (editingTx && !canModifyTx(editingTx, Date.now())) {
      showToast(
        isBn
          ? '৩০ মিনিট সময়সীমা শেষ বা অন্য কারো এন্ট্রি পরিবর্তন করা যাবে না'
          : '30-minute window expired or cannot edit others entry'
      );
      return;
    }

    const amt = parseFloat(toEnglishNumber(entryAmount).replace(/,/g, ''));
    if (isNaN(amt) || amt <= 0) {
      showToast(isBn ? 'দয়া করে সঠিক টাকার পরিমাণ দিন' : 'Please enter a valid amount');
      return;
    }

    sounds.playSuccess();

    // If in editing mode for an existing transaction
    if (editingTx) {
      const updatedTx: StaffTransaction = {
        ...editingTx,
        type: entryType,
        amount: amt,
        date: entryDate,
        userName: entryUserName.trim() || '',
        customerName: entryCustomerName.trim() || '',
        customerAddress: entryAddress.trim() || '',
        reference: entryReference.trim() || '',
        note: entryNote.trim() || (entryCustomerName.trim() ? entryCustomerName.trim() : (entryType === 'due' ? 'কোম্পানি পাওনা বিল' : 'স্টাফ কালেকশন ক্যাশ জমা')),
        recordedBy: editingTx.recordedBy || actorStamp || 'admin-primary',
      };

      const updatedList = accounts.map(a => {
        if (a.id === entryStaff.id) {
          const oldTxs = a.transactions || [];
          const txs = oldTxs.map(t => t.id === editingTx.id ? updatedTx : t);
          const newTotalDue = txs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
          const newTotalCollected = txs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
          const newRemaining = newTotalDue - newTotalCollected;

          const updatedAccount = {
            ...a,
            totalDue: newTotalDue,
            totalCollected: newTotalCollected,
            remainingDue: newRemaining,
            transactions: txs
          };
          if (selectedStaff && selectedStaff.id === a.id) {
            setSelectedStaff(updatedAccount);
          }
          return updatedAccount;
        }
        return a;
      });

      const sanitizedList: StaffAccount[] = JSON.parse(JSON.stringify(updatedList));
      setAccounts(sanitizedList);
      onSaveStaffAccounts(sanitizedList);

      if (onLogAction) {
        onLogAction(
          'Staff Transaction Edited',
          'স্টাফ লেনদেন পরিবর্তন',
          `${entryStaff.name} [${entryUserName.trim() || 'সাধারণ'}]: ৳${amt}`
        );
      }

      handleCloseEntry();
      showToast('লেনদেন রেকর্ড সফলভাবে পরিবর্তন করা হয়েছে!');
      return;
    }

    // Creating a new transaction
    const now = new Date();
    const timeFormatted = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const newTx: StaffTransaction = {
      id: `stx-${Date.now()}`,
      staffId: entryStaff.id,
      type: entryType,
      amount: amt,
      date: entryDate,
      time: timeFormatted,
      userName: entryUserName.trim() || '',
      customerName: entryCustomerName.trim() || '',
      customerAddress: entryAddress.trim() || '',
      reference: entryReference.trim() || '',
      note: entryNote.trim() || (entryCustomerName.trim() ? entryCustomerName.trim() : (entryType === 'due' ? 'কোম্পানি পাওনা বিল' : 'স্টাফ কালেকশন ক্যাশ জমা')),
      recordedBy: actorStamp || 'admin-primary',
      created: Date.now()
    };

    const updatedList = accounts.map(a => {
      if (a.id === entryStaff.id) {
        const txs = [...(a.transactions || []), newTx];
        const newTotalDue = txs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
        const newTotalCollected = txs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
        const newRemaining = newTotalDue - newTotalCollected;

        const updatedAccount = {
          ...a,
          totalDue: newTotalDue,
          totalCollected: newTotalCollected,
          remainingDue: newRemaining,
          transactions: txs
        };
        if (selectedStaff && selectedStaff.id === a.id) {
          setSelectedStaff(updatedAccount);
        }
        return updatedAccount;
      }
      return a;
    });

    const sanitizedList: StaffAccount[] = JSON.parse(JSON.stringify(updatedList));
    setAccounts(sanitizedList);
    onSaveStaffAccounts(sanitizedList);

    if (onLogAction) {
      onLogAction(
        entryType === 'due' ? 'Staff Due Added' : 'Staff Collection Recorded',
        entryType === 'due' ? 'স্টাফ পাওনা যোগ' : 'স্টাফ কালেকশন জমা',
        `${entryStaff.name} [${entryUserName.trim() || 'সাধারণ'}]: ৳${amt}`
      );
    }

    handleCloseEntry();
    showToast(`${entryType === 'due' ? 'পাওনা এন্ট্রি' : 'কালেকশন জমা'} সফলভাবে সংরক্ষিত হয়েছে!`);
  };

  // Request Delete Individual Staff Transaction (Custom Dialog)
  const handleRequestDeleteTx = (staffId: string, tx: StaffTransaction) => {
    if (!canModifyTx(tx, Date.now())) {
      showToast(
        isBn
          ? 'শুধুমাত্র নিজের এন্ট্রি করা লেনদেন ৩০ মিনিটের মধ্যে ডিলিট করা যাবে'
          : 'You can only delete your own entry within 30 minutes'
      );
      return;
    }
    sounds.playTap();
    setDeletingTx({
      staffId,
      txId: tx.id,
      note: tx.note || (tx.type === 'due' ? 'কোম্পানি পাওনা' : 'স্টাফ কালেকশন জমা'),
      amount: tx.amount
    });
    window.history.pushState({ staffModal: 'deleteTx' }, '');
  };

  // Confirm Delete Individual Staff Transaction
  const handleConfirmDeleteTx = () => {
    if (!deletingTx || !canAddDues) return;
    const targetStaffObj = accounts.find(a => a.id === deletingTx.staffId);
    const targetTxObj = targetStaffObj?.transactions?.find(t => String(t.id || '').trim() === String(deletingTx.txId || '').trim());
    if (!isAdmin && (!targetTxObj || !canModifyTx(targetTxObj, Date.now()))) {
      setDeletingTx(null);
      showToast(
        isBn
          ? '৩০ মিনিটের সময়সীমা শেষ বা অন্য কারো এন্ট্রি মুছা যাবে না'
          : '30-minute window expired or cannot delete others entry'
      );
      return;
    }
    sounds.playSuccess();
    const { staffId, txId } = deletingTx;

    let targetUpdatedStaff: StaffAccount | null = null;
    const updatedList = accounts.map(a => {
      if (a.id === staffId) {
        const txs = a.transactions || [];
        const updatedTxs = txs.filter(t => {
          const tid = String(t.id || '').trim();
          const targetId = String(txId || '').trim();
          if (tid && targetId && tid === targetId) return false;
          if (!tid && t.amount === deletingTx.amount && t.note === deletingTx.note) return false;
          return true;
        });
        const newTotalDue = updatedTxs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
        const newTotalCollected = updatedTxs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
        const newRemaining = newTotalDue - newTotalCollected;

        const updatedStaff: StaffAccount = {
          ...a,
          totalDue: newTotalDue,
          totalCollected: newTotalCollected,
          remainingDue: newRemaining,
          transactions: updatedTxs
        };
        targetUpdatedStaff = updatedStaff;
        return updatedStaff;
      }
      return a;
    });

    const sanitizedList: StaffAccount[] = JSON.parse(JSON.stringify(updatedList));
    setAccounts(sanitizedList);
    if (targetUpdatedStaff && selectedStaff && selectedStaff.id === staffId) {
      setSelectedStaff(targetUpdatedStaff);
    }
    setDeletingTx(null);

    // Synchronize to Cloud & Server
    if (onDeleteStaffTransaction) {
      onDeleteStaffTransaction(staffId, txId);
    } else {
      onSaveStaffAccounts(sanitizedList);
    }
    if (onLogAction) {
      onLogAction('Staff Transaction Deleted', 'স্টাফ লেনদেন এন্ট্রি বাতিল', `Staff: ${staffId}, Entry: ${txId}`);
    }
    showToast('লেনদেন রেকর্ড সফলভাবে মুছে ফেলা হয়েছে এবং ক্লাউডে সংরক্ষিত হয়েছে!');
  };

  // Print & PDF Export Handler (Supports selected month & active/history scope)
  const handlePrintPDF = (
    staffArg?: StaffAccount | null | any,
    monthArg?: string,
    scopeArg: 'active' | 'history' = 'active'
  ) => {
    try {
      sounds.playSuccess();
      const validStaff = (staffArg && typeof staffArg === 'object' && 'id' in staffArg && 'name' in staffArg && !('nativeEvent' in staffArg)) ? staffArg : null;
      setPrintingStaff(validStaff);
      const targetMonth = monthArg || (validStaff ? staffDetailMonth : selectedMonth);
      setPrintingMonth(targetMonth);
      setPrintingScope(scopeArg);
      setIsPrintingReport(true);
      window.history.pushState({ staffModal: 'print' }, '');
      setTimeout(() => {
        try {
          window.print();
        } catch {}
      }, 350);
    } catch (e) {
      console.error('Error initiating print report:', e);
      setIsPrintingReport(false);
      setPrintingStaff(null);
      showToast(isBn ? 'রিপোর্ট তৈরিতে সমস্যা হয়েছে' : 'Failed to generate report');
    }
  };

  // Direct File Download Handler (Supports selected month, active/history scope & multi-page print)
  const handleDownloadDirectFile = (
    staffArg?: StaffAccount | null,
    monthArg?: string,
    scopeArg?: 'active' | 'history'
  ) => {
    sounds.playSuccess();
    const targetStaff = staffArg || printingStaff;
    const targetMonth = monthArg || (targetStaff ? staffDetailMonth : selectedMonth);
    const scope = scopeArg || printingScope || 'active';
    const monthLabel = formatMonthLabelBn(targetMonth);
    const scopeSuffix = scope === 'history' ? '_হিস্টোরি' : '';
    const docTitle = targetStaff
      ? `${targetStaff.name}_হিসাব${scopeSuffix}_রিপোর্ট_${targetMonth}`
      : `কোম্পানি_পাওনা${scopeSuffix}_রিপোর্ট_${targetMonth}`;
    const filename = `${docTitle}_${new Date().toISOString().split('T')[0]}.html`;

    const staffMetrics = targetStaff ? getScopedAccountMetrics(targetStaff, targetMonth, scope) : null;
    const sortedTxs = targetStaff && staffMetrics ? getSortedTransactions(staffMetrics.transactions) : [];
    const targetAccounts = !targetStaff ? getReportAccountsForMonth(targetMonth, scope) : [];
    const overallTotals = targetAccounts.reduce(
      (acc, st) => {
        const m = getScopedAccountMetrics(st, targetMonth, scope);
        acc.opening += m.openingBalance;
        acc.due += m.periodDue;
        acc.collected += m.periodCollected;
        acc.closing += m.closingDue;
        return acc;
      },
      { opening: 0, due: 0, collected: 0, closing: 0 }
    );

    const htmlContent = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <title>${docTitle}</title>
  <link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    @page { size: A4 portrait; margin: 10mm 12mm; }
    body { font-family: 'Hind Siliguri', sans-serif; background-color: #ffffff; color: #000; margin: 0; padding: 24px; }
    .report-wrapper { max-width: 820px; margin: 0 auto; }
    
    .no-print-bar { display: flex; justify-content: flex-end; gap: 10px; margin-bottom: 14px; }
    .no-print-btn { background: #E52E2E; color: #fff; border: none; border-radius: 8px; padding: 8px 16px; font-weight: 700; font-size: 13px; cursor: pointer; font-family: inherit; }

    .ledger-top { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 12px; font-weight: bold; font-size: 16px; border-bottom: 2px solid #000; padding-bottom: 8px; page-break-inside: avoid; break-inside: avoid; }
    .staff-title { font-size: 18px; font-weight: 700; text-align: left; }
    .month-title { font-size: 14px; font-weight: 700; background: #f1f5f9; padding: 4px 10px; border-radius: 6px; border: 1px solid #cbd5e1; }

    .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; background: #f8fafc; padding: 10px; border: 1px solid #cbd5e1; border-radius: 8px; text-align: center; page-break-inside: avoid; break-inside: avoid; }
    .summary-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px; background: #f8fafc; padding: 10px; border: 1px solid #cbd5e1; border-radius: 8px; text-align: center; page-break-inside: avoid; break-inside: avoid; }
    .summary-box p { margin: 0; }
    .summary-box .title { font-size: 11px; font-weight: bold; color: #64748b; }
    .summary-box .val { font-size: 16px; font-weight: 900; color: #0f172a; }

    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 12px; page-break-inside: auto; break-inside: auto; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { background-color: #cbd5e1; border: 1.5px solid #000; padding: 7px 4px; text-align: center; font-weight: 700; color: #000; }
    td { border: 1.5px solid #000; padding: 6px 6px; text-align: center; color: #000; height: 26px; }
    .text-left { text-align: left; }
    .text-right { text-align: right; }
    .font-bold { font-weight: 700; }

    .sig-section { display: flex; justify-content: space-between; margin-top: 48px; padding: 0 40px; page-break-inside: avoid; break-inside: avoid; }
    .sig-box { border-top: 1.5px solid #000; width: 160px; text-align: center; font-size: 13px; font-weight: bold; padding-top: 6px; }

    @media print {
      html, body { height: auto !important; overflow: visible !important; padding: 0 !important; }
      .report-wrapper { max-width: 100% !important; width: 100% !important; margin: 0 !important; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="report-wrapper">
    <div class="no-print no-print-bar">
      <button type="button" class="no-print-btn" onclick="window.print()">প্রিন্ট / PDF সেভ করুন</button>
    </div>

    <div style="text-align: center; margin-bottom: 16px; border-bottom: 2px solid #000; padding-bottom: 10px; page-break-inside: avoid; break-inside: avoid;">
      <h1 style="margin: 0; font-size: 22px; font-weight: 900;">প্রত্যাশা ক্যাবল নেটওয়ার্ক</h1>
      <p style="margin: 4px 0 0 0; font-size: 13px; font-weight: bold; color: #334155;">
        ${targetStaff
          ? `ব্যক্তিগত হিসাব খাতা ${scope === 'history' ? 'পুরো মাসের হিস্টোরি ' : ''}অডিট রিপোর্ট - ${targetStaff.name} (${targetStaff.role})`
          : `কালেকশন ও কোম্পানি পাওনা ${scope === 'history' ? 'পুরো মাসের হিস্টোরি ' : ''}সার্বিক অডিট রিপোর্ট`}
      </p>
      <p style="margin: 2px 0 0 0; font-size: 11px; color: #64748b;">হেড অফিস: ইসলামপুর ও জামালপুর অঞ্চল | হেল্পলাইন: ০১৭৭৭-৮৭৭২০৭</p>
    </div>

    ${targetStaff && staffMetrics ? `
      <div class="ledger-top">
        <div class="staff-title">${targetStaff.name} হিসাব (${targetStaff.phone || '-'})</div>
        <div class="month-title">মাস ঃ ${monthLabel}</div>
      </div>

      <div class="summary-grid">
        <div class="summary-box">
          <p class="title">পূর্ববর্তী জের</p>
          <p class="val" style="color: #b45309;">৳ ${toBengaliNumber(staffMetrics.openingBalance)}</p>
        </div>
        <div class="summary-box">
          <p class="title">মাসের পাওনা</p>
          <p class="val" style="color: #be123c;">৳ ${toBengaliNumber(staffMetrics.periodDue)}</p>
        </div>
        <div class="summary-box">
          <p class="title">কালেকশন জমা</p>
          <p class="val" style="color: #047857;">৳ ${toBengaliNumber(staffMetrics.periodCollected)}</p>
        </div>
        <div class="summary-box">
          <p class="title">অবশিষ্ট পাওনা</p>
          <p class="val">৳ ${toBengaliNumber(staffMetrics.closingDue)}</p>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width: 7%;">ক্রমিক</th>
            <th style="width: 13%;">তারিখ</th>
            <th style="width: 12%;">ইউজার</th>
            <th style="width: 26%;">নাম</th>
            <th style="width: 18%;">ঠিকানা</th>
            <th style="width: 10%;">টাকা</th>
            <th style="width: 8%;">রেফারেন্স</th>
            <th style="width: 6%;">স্টাটাস</th>
          </tr>
        </thead>
        <tbody>
          ${staffMetrics.openingBalance > 0 ? `
            <tr style="background-color: #fef3c7; font-weight: bold;">
              <td>১</td>
              <td>${targetMonth !== 'all' ? `${targetMonth}-01` : '-'}</td>
              <td>-</td>
              <td class="text-left font-bold" style="color: #92400e;">পূর্ববর্তী মাসের জের / বকেয়া স্থানান্তর</td>
              <td class="text-left">-</td>
              <td class="text-right font-bold" style="color: #92400e;">${toBengaliNumber(staffMetrics.openingBalance)}</td>
              <td>পূর্বের হিসাব</td>
              <td class="font-bold" style="color: #b45309;">জের</td>
            </tr>
          ` : ''}
          ${sortedTxs.map((tx, idx) => `
            <tr>
              <td>${toBengaliNumber(idx + 1 + (staffMetrics.openingBalance > 0 ? 1 : 0))}</td>
              <td>${tx.date || '-'}</td>
              <td>${tx.userName || '-'}</td>
              <td class="text-left font-bold">${tx.customerName || tx.note || '-'}</td>
              <td class="text-left">${tx.customerAddress || '-'}</td>
              <td class="text-right font-bold">${toBengaliNumber(tx.amount)}</td>
              <td>${tx.reference || '-'}</td>
              <td class="font-bold" style="color: ${tx.type === 'due' ? '#be123c' : '#047857'};">${tx.type === 'due' ? 'পাওনা' : 'জমা'}</td>
            </tr>
          `).join('')}
          <tr class="font-bold" style="background-color: #f1f5f9;">
            <td colspan="5" class="text-right" style="padding-right: 15px;">
              ${staffMetrics.openingBalance > 0 ? `মোট (জের ${toBengaliNumber(staffMetrics.openingBalance)} + পাওনা ${toBengaliNumber(staffMetrics.periodDue)} - জমা ${toBengaliNumber(staffMetrics.periodCollected)}) =` : 'মোট সমাপনী বকেয়া পাওনা :'}
            </td>
            <td class="text-right font-bold">${toBengaliNumber(staffMetrics.closingDue)}</td>
            <td colspan="2">${staffMetrics.closingDue > 0 ? 'বকেয়া রয়েছে' : 'পরিশোধিত'}</td>
          </tr>
        </tbody>
      </table>
    ` : `
      <div class="ledger-top">
        <div class="staff-title">কালেকশন ও কোম্পানি পাওনা তালিকা (মোট ${toBengaliNumber(targetAccounts.length)} জন)</div>
        <div class="month-title">মাস ঃ ${monthLabel}</div>
      </div>

      <div class="summary-grid-3">
        <div class="summary-box">
          <p class="title">মোট কোম্পানি পাওনা (জের সহ)</p>
          <p class="val" style="color: #be123c;">৳ ${toBengaliNumber(overallTotals.opening + overallTotals.due)}</p>
        </div>
        <div class="summary-box">
          <p class="title">মোট কালেকশন জমা</p>
          <p class="val" style="color: #047857;">৳ ${toBengaliNumber(overallTotals.collected)}</p>
        </div>
        <div class="summary-box">
          <p class="title">নীট অবশিষ্ট পাওনা</p>
          <p class="val">৳ ${toBengaliNumber(overallTotals.closing)}</p>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>ক্রমিক</th>
            <th>নাম ও পরিচয় / পদবী</th>
            <th>ফোন নম্বর</th>
            <th>পূর্বের জের</th>
            <th>নতুন পাওনা</th>
            <th>কালেকশন জমা</th>
            <th>অবশিষ্ট পাওনা</th>
          </tr>
        </thead>
        <tbody>
          ${targetAccounts.map((st, idx) => {
            const m = getScopedAccountMetrics(st, targetMonth, scope);
            return `
              <tr>
                <td>${toBengaliNumber(idx + 1)}</td>
                <td class="text-left font-bold">${st.name} (${st.role})</td>
                <td>${st.phone || '-'}</td>
                <td class="text-right font-bold">${toBengaliNumber(m.openingBalance)}</td>
                <td class="text-right font-bold">${toBengaliNumber(m.periodDue)}</td>
                <td class="text-right font-bold">${toBengaliNumber(m.periodCollected)}</td>
                <td class="text-right font-bold">${toBengaliNumber(m.closingDue)}</td>
              </tr>
            `;
          }).join('')}
          <tr class="font-bold" style="background-color: #f1f5f9;">
            <td colspan="3" class="text-right" style="padding-right: 12px;">সর্বমোট (${toBengaliNumber(targetAccounts.length)} জন) =</td>
            <td class="text-right font-bold" style="color: #b45309;">${toBengaliNumber(overallTotals.opening)}</td>
            <td class="text-right font-bold" style="color: #be123c;">${toBengaliNumber(overallTotals.due)}</td>
            <td class="text-right font-bold" style="color: #047857;">${toBengaliNumber(overallTotals.collected)}</td>
            <td class="text-right font-bold">${toBengaliNumber(overallTotals.closing)}</td>
          </tr>
        </tbody>
      </table>
    `}

    <div class="sig-section">
      <div class="sig-box">হিসাবরক্ষক স্বাক্ষর</div>
      <div class="sig-box">অ্যাডমিন অনুমোদন</div>
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 250);
    showToast(isBn ? 'রিপোর্ট ফাইলটি সরাসরি ডিভাইসে সেভ হয়েছে!' : 'Report saved to device!');
  };

  // Export Individual Staff Ledger to Excel (.xlsx)
  const handleExportStaffExcel = (
    staff: StaffAccount,
    monthKey?: string,
    scopeArg: 'active' | 'history' = 'active'
  ) => {
    sounds.playSuccess();
    const targetMonth = monthKey || staffDetailMonth || 'all';
    const metrics = getScopedAccountMetrics(staff, targetMonth, scopeArg);
    const monthLabel = formatMonthLabelBn(targetMonth);
    const scopeLabel = scopeArg === 'history' ? 'পুরো মাসের হিস্টোরি' : 'চলমান সক্রিয় হিসাব';
    
    const rows: any[] = [];
    rows.push([`প্রত্যাশা ক্যাবল নেটওয়ার্ক - স্টাফ লেনদেন হিসাব খাতা (${scopeLabel})`]);
    rows.push([`নাম: ${staff.name}`, `পদবী: ${staff.role}`, `ফোন: ${staff.phone || '-'}`]);
    rows.push([`হিসাবের মাস / সময়কাল: ${monthLabel}`, `ডাউনলোড তারিখ: ${new Date().toLocaleDateString('bn-BD')}`]);
    rows.push([]);
    rows.push(['ক্রমিক', 'তারিখ', 'ইউজার কোড', 'নাম / বিবরণ', 'ঠিকানা', 'টাকা (৳)', 'রেফারেন্স', 'ধরণ', 'চলমান অবশিষ্ট (৳)']);

    let serial = 1;
    let runningBal = metrics.openingBalance;
    if (metrics.openingBalance > 0) {
      rows.push([
        serial++,
        targetMonth !== 'all' ? `${targetMonth}-01` : '-',
        '-',
        'পূর্ববর্তী মাসের জের / বকেয়া স্থানান্তর',
        '-',
        metrics.openingBalance,
        'পূর্বের হিসাব',
        'প্রারম্ভিক জের',
        runningBal
      ]);
    }

    const sortedTxs = getSortedTransactions(metrics.transactions);
    sortedTxs.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      runningBal = tx.type === 'due' ? runningBal + amt : runningBal - amt;
      rows.push([
        serial++,
        tx.date || '-',
        tx.userName || '-',
        tx.customerName || tx.note || '-',
        tx.customerAddress || '-',
        amt,
        tx.reference || '-',
        tx.type === 'due' ? 'কোম্পানি পাওনা' : 'কালেকশন জমা',
        Math.max(0, runningBal)
      ]);
    });

    rows.push([]);
    rows.push(['সারসংক্ষেপ হিসাব:']);
    if (metrics.openingBalance > 0) {
      rows.push(['পূর্ববর্তী মাসের জের', '', '', '', '', metrics.openingBalance]);
    }
    rows.push(['নতুন পাওনা', '', '', '', '', metrics.periodDue]);
    rows.push(['কালেকশন জমা', '', '', '', '', metrics.periodCollected]);
    rows.push(['সমাপনী অবশিষ্ট পাওনা', '', '', '', '', metrics.closingDue]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'হিসাব খাতা');
    
    const cleanName = staff.name.replace(/[^a-zA-Z0-9\u0980-\u09FF]/g, '_');
    const suffix = scopeArg === 'history' ? '_History' : '';
    XLSX.writeFile(wb, `Protyasha_Ledger_${cleanName}_${targetMonth}${suffix}.xlsx`);
    showToast(isBn ? 'এক্সেল ফাইল ডাউনলোড সম্পন্ন হয়েছে!' : 'Excel file downloaded successfully!');
  };

  // Export Overall Company Dues to Excel (.xlsx)
  const handleExportOverallExcel = (
    monthKey?: string,
    scopeArg: 'active' | 'history' = 'active'
  ) => {
    sounds.playSuccess();
    const targetMonth = monthKey || selectedMonth || 'all';
    const monthLabel = formatMonthLabelBn(targetMonth);
    const targetAccounts = getReportAccountsForMonth(targetMonth, scopeArg);
    const scopeLabel = scopeArg === 'history' ? 'পুরো মাসের হিস্টোরি' : 'চলমান সক্রিয় হিসাব';
    const rows: any[] = [];
    rows.push([`প্রত্যাশা ক্যাবল নেটওয়ার্ক - কালেকশন ও কোম্পানি পাওনা সার্বিক হিসাব (${scopeLabel})`]);
    rows.push([`হিসাবের মাস / সময়কাল: ${monthLabel}`, `ডাউনলোড তারিখ: ${new Date().toLocaleDateString('bn-BD')}`]);
    rows.push([]);
    rows.push(['ক্রমিক', 'নাম ও পদবী', 'ফোন নম্বর', 'পূর্বের জের (৳)', 'নতুন পাওনা (৳)', 'কালেকশন জমা (৳)', 'অবশিষ্ট পাওনা (৳)']);

    let sumOpen = 0;
    let sumDue = 0;
    let sumColl = 0;
    let sumClose = 0;

    targetAccounts.forEach((st, idx) => {
      const m = getScopedAccountMetrics(st, targetMonth, scopeArg);
      sumOpen += m.openingBalance;
      sumDue += m.periodDue;
      sumColl += m.periodCollected;
      sumClose += m.closingDue;
      rows.push([
        idx + 1,
        `${st.name} (${st.role})`,
        st.phone || '-',
        m.openingBalance,
        m.periodDue,
        m.periodCollected,
        m.closingDue
      ]);
    });

    rows.push(['', `সর্বমোট (${targetAccounts.length} জন)`, '', sumOpen, sumDue, sumColl, sumClose]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'সার্বিক পাওনা');
    const suffix = scopeArg === 'history' ? '_History' : '';
    XLSX.writeFile(wb, `Protyasha_Company_Dues_${targetMonth}${suffix}.xlsx`);
    showToast(isBn ? 'সার্বিক এক্সেল ফাইল ডাউনলোড সম্পন্ন হয়েছে!' : 'Overall Excel file downloaded!');
  };

  const printOverallAccounts = getReportAccountsForMonth(printingMonth, printingScope);
  const printOverallTotals = printOverallAccounts.reduce(
    (acc, st) => {
      const m = getScopedAccountMetrics(st, printingMonth, printingScope);
      acc.opening += m.openingBalance;
      acc.due += m.periodDue;
      acc.collected += m.periodCollected;
      acc.closing += m.closingDue;
      return acc;
    },
    { opening: 0, due: 0, collected: 0, closing: 0 }
  );

  const printablePortalSheet = (
    <div
      id="staff-print-portal-root"
      className={`${
        isPrintingReport
          ? 'fixed inset-0 z-[100] bg-white text-slate-900 p-4 sm:p-8 overflow-y-auto'
          : 'hidden'
      } print:block print:static print:inset-auto print:z-auto print:bg-white print:text-slate-900 print:p-0 print:m-0 print:overflow-visible print:h-auto print:max-h-none`}
    >
      <div
        id="printable-staff-report"
        className="max-w-3xl mx-auto space-y-6 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs print:max-w-none print:w-full print:p-0 print:border-0 print:rounded-none print:shadow-none"
      >
        {/* Company Printable Header */}
        <div className="staff-print-keep-together flex items-center justify-between border-b-2 border-slate-900 pb-4">
          <div>
            <h1 className="text-2xl font-black uppercase text-slate-900 tracking-tight">
              প্রত্যাশা ক্যাবল নেটওয়ার্ক
            </h1>
            <p className="text-xs font-bold text-slate-600 mt-1">
              {printingStaff
                ? `ব্যক্তিগত হিসাব খাতা ${printingScope === 'history' ? '(পুরো মাসের হিস্টোরি) ' : ''}অডিট রিপোর্ট - ${printingStaff.name}`
                : `কালেকশন ও কোম্পানি পাওনা খাতা ${printingScope === 'history' ? '(পুরো মাসের হিস্টোরি) ' : ''}অডিট রিপোর্ট`}
            </p>
            <p className="text-[11px] text-slate-500">
              হেড অফিস: ইসলামপুর ও জামালপুর অঞ্চল | হেল্পলাইন: ০১৭৭৭-৮৭৭২০৭
            </p>
          </div>
          <div className="text-right">
            <span className="px-3 py-1 bg-slate-900 text-white font-extrabold text-xs rounded-md inline-block">
              {printingScope === 'history' ? 'মাসিক হিস্টোরি রিপোর্ট' : 'অফিসিয়াল রিপোর্ট'}
            </span>
            <p className="text-[11px] font-bold text-slate-600 mt-2">
              তারিখ: {new Date().toLocaleDateString('bn-BD')}
            </p>
            <p className="text-[10px] text-slate-500">
              প্রিন্ট সময়: {new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true })}
            </p>
          </div>
        </div>

        {printingStaff ? (() => {
          const printingStaffMetrics = getScopedAccountMetrics(printingStaff, printingMonth, printingScope);
          const sortedPrintingTxs = getSortedTransactions(printingStaffMetrics.transactions || []);
          return (
            /* INDIVIDUAL STAFF PDF REPORT SHEET */
            <div className="space-y-6">
              {/* Individual Profile Header */}
              <div className="staff-print-keep-together flex items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-300">
                {printingStaff.avatarUrl && (
                  <img src={printingStaff.avatarUrl} alt={printingStaff.name} className="w-14 h-14 rounded-xl object-cover border border-slate-300" />
                )}
                <div className="flex-1">
                  <h2 className="text-lg font-black text-slate-900">{printingStaff.name}</h2>
                  <p className="text-xs text-slate-600 font-bold">{printingStaff.role} • ফোন: {printingStaff.phone || '-'}</p>
                  {printingStaff.notes && <p className="text-xs text-slate-500 mt-0.5">নোট: {printingStaff.notes}</p>}
                </div>
              </div>

              {/* Individual Summary Box */}
              <div className="staff-print-keep-together grid grid-cols-4 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-300 text-center">
                <div>
                  <p className="text-[10px] font-bold text-slate-500 uppercase">পূর্ববর্তী জের</p>
                  <p className="text-base font-black text-amber-700">{formatCurrency(printingStaffMetrics.openingBalance, lang)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-slate-500 uppercase">মাসের পাওনা</p>
                  <p className="text-base font-black text-rose-700">{formatCurrency(printingStaffMetrics.periodDue, lang)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-slate-500 uppercase">কালেকশন জমা</p>
                  <p className="text-base font-black text-emerald-700">{formatCurrency(printingStaffMetrics.periodCollected, lang)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-slate-500 uppercase">অবশিষ্ট পাওনা</p>
                  <p className="text-base font-black text-slate-900">{formatCurrency(printingStaffMetrics.closingDue, lang)}</p>
                </div>
              </div>

              {/* Individual Transaction Ledger Table */}
              <div className="space-y-3">
                <div className="staff-print-keep-together flex justify-between items-center border-b-2 border-black pb-2 text-sm font-bold text-slate-900">
                  <span className="text-base font-black">
                    {printingStaff.name} হিসাব ({toBengaliNumber(sortedPrintingTxs.length)}টি এন্ট্রি)
                  </span>
                  <span className="bg-slate-100 px-3 py-1 rounded-md border border-slate-300">
                    মাস : {formatMonthLabelBn(printingMonth)}
                  </span>
                </div>

                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full border-collapse border border-black text-xs text-slate-900">
                    <thead>
                      <tr className="bg-slate-200 text-slate-900 font-bold">
                        <th className="border border-black p-2 text-center w-12">ক্রমিক</th>
                        <th className="border border-black p-2 text-center w-24">তারিখ</th>
                        <th className="border border-black p-2 text-center w-20">ইউজার</th>
                        <th className="border border-black p-2 text-left">নাম</th>
                        <th className="border border-black p-2 text-left">ঠিকানা</th>
                        <th className="border border-black p-2 text-right w-20">টাকা</th>
                        <th className="border border-black p-2 text-center w-20">রেফারেন্স</th>
                        <th className="border border-black p-2 text-center w-16">স্টাটাস</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printingStaffMetrics.openingBalance > 0 && (
                        <tr className="bg-amber-50/80 font-bold">
                          <td className="border border-black p-2 text-center">১</td>
                          <td className="border border-black p-2 text-center">{printingMonth !== 'all' ? `${printingMonth}-01` : '-'}</td>
                          <td className="border border-black p-2 text-center">-</td>
                          <td className="border border-black p-2 text-left text-amber-900 font-bold">পূর্ববর্তী মাসের জের / বকেয়া স্থানান্তর</td>
                          <td className="border border-black p-2 text-left">-</td>
                          <td className="border border-black p-2 text-right font-black text-amber-900">{toBengaliNumber(printingStaffMetrics.openingBalance)}</td>
                          <td className="border border-black p-2 text-center">পূর্বের হিসাব</td>
                          <td className="border border-black p-2 text-center font-bold text-amber-800">জের</td>
                        </tr>
                      )}
                      {sortedPrintingTxs.map((tx, idx) => (
                        <tr key={tx.id || idx} className="hover:bg-slate-50">
                          <td className="border border-black p-2 text-center font-bold">
                            {toBengaliNumber(idx + 1 + (printingStaffMetrics.openingBalance > 0 ? 1 : 0))}
                          </td>
                          <td className="border border-black p-2 text-center">{tx.date || '-'}</td>
                          <td className="border border-black p-2 text-center">{tx.userName || '-'}</td>
                          <td className="border border-black p-2 text-left font-medium">{tx.customerName || tx.note || '-'}</td>
                          <td className="border border-black p-2 text-left">{tx.customerAddress || '-'}</td>
                          <td className="border border-black p-2 text-right font-black">{toBengaliNumber(tx.amount)}</td>
                          <td className="border border-black p-2 text-center">{tx.reference || '-'}</td>
                          <td className={`border border-black p-2 text-center font-bold ${tx.type === 'due' ? 'text-rose-600' : 'text-emerald-700'}`}>
                            {tx.type === 'due' ? 'পাওনা' : 'জমা'}
                          </td>
                        </tr>
                      ))}

                      {/* Empty rows only when entries are few to keep notebook format */}
                      {Array.from({ length: Math.max(0, 8 - sortedPrintingTxs.length) }).map((_, emptyIdx) => (
                        <tr key={`empty-${emptyIdx}`}>
                          <td className="border border-black p-2 h-7 text-center"></td>
                          <td className="border border-black p-2 text-center"></td>
                          <td className="border border-black p-2 text-center"></td>
                          <td className="border border-black p-2 text-left"></td>
                          <td className="border border-black p-2 text-left"></td>
                          <td className="border border-black p-2 text-right"></td>
                          <td className="border border-black p-2 text-center"></td>
                          <td className="border border-black p-2 text-center"></td>
                        </tr>
                      ))}

                      <tr className="font-bold bg-slate-100 text-slate-900">
                        <td colSpan={5} className="border border-black p-2 text-right pr-4 font-black">
                          {printingStaffMetrics.openingBalance > 0 
                            ? `মোট (জের ${toBengaliNumber(printingStaffMetrics.openingBalance)} + পাওনা ${toBengaliNumber(printingStaffMetrics.periodDue)} - জমা ${toBengaliNumber(printingStaffMetrics.periodCollected)}) =` 
                            : 'মোট সমাপনী বকেয়া পাওনা :'}
                        </td>
                        <td className="border border-black p-2 text-right font-black">
                          {toBengaliNumber(printingStaffMetrics.closingDue)}
                        </td>
                        <td className="border border-black p-2 text-center" colSpan={2}>
                          {printingStaffMetrics.closingDue > 0 ? 'বকেয়া রয়েছে' : 'পরিশোধিত'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })() : (
          /* ALL STAFF OVERALL REPORT SHEET */
          <div className="space-y-6">
            {/* Header Title for Month */}
            <div className="staff-print-keep-together flex justify-between items-center border-b border-slate-300 pb-2">
              <h2 className="text-sm font-bold text-slate-700 uppercase">কালেকশন ও কোম্পানি পাওনা সার্বিক হিসাব</h2>
              <span className="text-xs font-bold bg-slate-100 px-3 py-1 rounded-md border border-slate-300">
                মাস : {formatMonthLabelBn(printingMonth)}
              </span>
            </div>

            {/* Report Summary Cards */}
            <div className="staff-print-keep-together grid grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-300">
              <div className="text-center">
                <p className="text-[11px] font-bold text-slate-500 uppercase">মোট কোম্পানি পাওনা (জের সহ)</p>
                <p className="text-lg font-black text-rose-700">{formatCurrency(printOverallTotals.opening + printOverallTotals.due, lang)}</p>
              </div>
              <div className="text-center border-x border-slate-300">
                <p className="text-[11px] font-bold text-slate-500 uppercase">মোট সংগৃহীত / জমা</p>
                <p className="text-lg font-black text-emerald-700">{formatCurrency(printOverallTotals.collected, lang)}</p>
              </div>
              <div className="text-center">
                <p className="text-[11px] font-bold text-slate-500 uppercase">নীট অবশিষ্ট পাওনা</p>
                <p className="text-lg font-black text-indigo-900">{formatCurrency(printOverallTotals.closing, lang)}</p>
              </div>
            </div>

            {/* Printable Company Due Table */}
            <div>
              <h3 className="staff-print-keep-together text-xs font-bold uppercase text-slate-700 mb-2">
                কোম্পানি পাওনা হিসাব বিবরণী টেবিল (মোট {toBengaliNumber(printOverallAccounts.length)} জন)
              </h3>
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-left border-collapse border border-slate-300 text-xs">
                  <thead>
                    <tr className="bg-slate-200 text-slate-800 font-bold border-b border-slate-300">
                      <th className="p-2 border border-slate-300">ক্রমিক</th>
                      <th className="p-2 border border-slate-300">নাম ও পরিচয় / পদবী</th>
                      <th className="p-2 border border-slate-300">ফোন নম্বর</th>
                      <th className="p-2 border border-slate-300 text-right">পূর্বের জের</th>
                      <th className="p-2 border border-slate-300 text-right">নতুন পাওনা</th>
                      <th className="p-2 border border-slate-300 text-right">কালেকশন জমা</th>
                      <th className="p-2 border border-slate-300 text-right">অবশিষ্ট পাওনা</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printOverallAccounts.map((st, idx) => {
                      const m = getScopedAccountMetrics(st, printingMonth, printingScope);
                      return (
                        <tr key={st.id} className="border-b border-slate-200">
                          <td className="p-2 border border-slate-300 font-bold">{toBengaliNumber(idx + 1)}</td>
                          <td className="p-2 border border-slate-300">
                            <p className="font-bold text-slate-900">{st.name}</p>
                            <p className="text-[10px] text-slate-500">{st.role}</p>
                          </td>
                          <td className="p-2 border border-slate-300 font-medium">{st.phone || '-'}</td>
                          <td className="p-2 border border-slate-300 text-right font-bold text-amber-700">{formatCurrency(m.openingBalance, lang)}</td>
                          <td className="p-2 border border-slate-300 text-right font-bold text-rose-700">{formatCurrency(m.periodDue, lang)}</td>
                          <td className="p-2 border border-slate-300 text-right font-bold text-emerald-700">{formatCurrency(m.periodCollected, lang)}</td>
                          <td className="p-2 border border-slate-300 text-right font-bold text-slate-900">{formatCurrency(m.closingDue, lang)}</td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-100 font-black text-slate-900">
                      <td colSpan={3} className="p-2 border border-slate-300 text-right">
                        সর্বমোট ({toBengaliNumber(printOverallAccounts.length)} জন) =
                      </td>
                      <td className="p-2 border border-slate-300 text-right text-amber-800">{formatCurrency(printOverallTotals.opening, lang)}</td>
                      <td className="p-2 border border-slate-300 text-right text-rose-700">{formatCurrency(printOverallTotals.due, lang)}</td>
                      <td className="p-2 border border-slate-300 text-right text-emerald-700">{formatCurrency(printOverallTotals.collected, lang)}</td>
                      <td className="p-2 border border-slate-300 text-right text-slate-900">{formatCurrency(printOverallTotals.closing, lang)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Signature & Approval Block */}
        <div className="staff-print-keep-together pt-12 flex items-center justify-between text-xs font-bold text-slate-700">
          <div className="text-center border-t border-slate-400 pt-2 w-40">
            হিসাবরক্ষক স্বাক্ষর
          </div>
          <div className="text-center border-t border-slate-400 pt-2 w-40">
            অ্যাডমিন অনুমোদন
          </div>
        </div>

        {/* Action buttons for preview screen */}
        <div className="print:hidden flex flex-col gap-3 pt-6 border-t border-slate-200 mt-6">
          {/* Primary Download & Print Buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => handleDownloadDirectFile(printingStaff, printingMonth, printingScope)}
              className="h-14 rounded-2xl bg-[#00A86B] hover:bg-[#008f5a] text-white font-black text-xs flex items-center justify-center shadow-md active:scale-95 transition-all"
            >
              <span>ডিভাইসে সরাসরি ফাইল সেভ</span>
            </button>

            <button
              onClick={() => window.print()}
              className="h-14 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white font-black text-xs flex items-center justify-center shadow-md active:scale-95 transition-all"
            >
              <span>প্রিন্ট / PDF সেভ করুন</span>
            </button>
          </div>

          {/* Back Button */}
          <button
            onClick={() => {
              setIsPrintingReport(false);
              setPrintingStaff(null);
            }}
            className="w-full h-12 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center transition-all active:scale-95 border border-slate-200"
          >
            <span>বন্ধ করুন (পিছনে যান)</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {typeof document !== 'undefined' && createPortal(printablePortalSheet, document.body)}
      <div className="print:hidden fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950 flex flex-col overflow-x-hidden select-none animate-in slide-in-from-bottom duration-200">
        {/* Main Top Header */}
        <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-2.5 sm:py-3 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  onClose();
                }}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center active:scale-95 transition-all shrink-0 cursor-pointer"
                aria-label={isBn ? 'পিছনে যান' : 'Back'}
              >
                <ArrowLeft className="w-4.5 h-4.5 stroke-[2.2]" />
              </button>
              <div className="w-9 h-9 rounded-xl bg-rose-500/12 border border-rose-200/70 dark:border-rose-800/50 flex items-center justify-center text-[#E52E2E] shrink-0">
                <Users className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                  {isBn ? 'কালেকশন ও কোম্পানি পাওনা' : 'Collection & Company Dues'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium leading-tight truncate">
                  {isBn ? 'স্টাফ, মালিক ও সদস্যদের পাওনা হিসাব খাতা' : 'Individual Dues & Collection Ledger'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto sm:justify-end">
              {/* Monthly Member History Button */}
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setHistoryMonth(selectedMonth);
                  setHistoryStaffId('');
                  setHistorySearch('');
                  setIsHistoryOpen(true);
                }}
                className="flex-1 sm:flex-initial h-9 px-2 sm:px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 border border-amber-200 dark:border-amber-800 active:scale-95 transition-all cursor-pointer whitespace-nowrap min-w-0"
                title={isBn ? 'সদস্যদের পুরো মাসের লেনদেন হিস্টোরি' : 'Member Monthly History'}
              >
                <History className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate">{isBn ? 'হিস্টোরি' : 'History'}</span>
              </button>

              {/* Export to Excel Button */}
              <button
                type="button"
                onClick={() => handleExportOverallExcel(selectedMonth, 'active')}
                className="flex-1 sm:flex-initial h-9 px-2 sm:px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 border border-emerald-200 dark:border-emerald-800 active:scale-95 transition-all cursor-pointer whitespace-nowrap min-w-0"
                title={isBn ? 'সার্বিক এক্সেল ফাইল ডাউনলোড' : 'Export Excel'}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
                <span className="truncate">{isBn ? 'এক্সেল' : 'Excel'}</span>
              </button>

              {/* Google Sheet Sync Button (Admin Only) */}
              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setIsStaffSheetModalOpen(true);
                  }}
                  className={`flex-1 sm:flex-initial h-9 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 border active:scale-95 transition-all cursor-pointer whitespace-nowrap min-w-0 ${
                    isStaffSheetSyncActive(staffSheetCfg)
                      ? 'bg-sky-600 hover:bg-sky-700 text-white border-sky-600'
                      : 'bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                  }`}
                  title={isBn ? 'প্রতিটি ব্যক্তির নামে আলাদা গুগল শিট ট্যাব সিঙ্ক' : 'Sync each person to separate Google Sheet tab'}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span className="truncate">
                    {isStaffSheetSyncActive(staffSheetCfg)
                      ? (isBn ? 'শিট চালু' : 'Sheet On')
                      : (isBn ? 'গুগল শিট' : 'Sheet')}
                  </span>
                </button>
              )}

              {/* PDF Report Download Button */}
              <button
                type="button"
                onClick={() => handlePrintPDF(null, selectedMonth, 'active')}
                className="flex-1 sm:flex-initial h-9 px-2 sm:px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all cursor-pointer whitespace-nowrap min-w-0"
                title={isBn ? 'পিডিএফ রিপোর্ট ও প্রিন্ট' : 'Download PDF Report'}
              >
                <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500 shrink-0" />
                <span className="truncate">{isBn ? 'পিডিএফ' : 'PDF'}</span>
              </button>

              {/* Add Due / Account Button */}
              {canAddDues && (
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setEditingStaff(null);
                    setAccountSourceMode('staff');
                    setSelectedStaffOptionId('');
                    setSelectedOwnerOptionId('');
                    setStaffName('');
                    setStaffPhone('');
                    setStaffRole('লাইন টেকনিশিয়ান');
                    setStaffAddress('');
                    setStaffReference('');
                    setStaffAvatar('');
                    setStaffNotes('');
                    setInitialDue('');
                    setIsAddStaffOpen(true);
                    window.history.pushState({ staffModal: 'add' }, '');
                  }}
                  className="flex-1 sm:flex-initial h-9 px-2 sm:px-3.5 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 shadow-sm active:scale-95 transition-all whitespace-nowrap min-w-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] shrink-0" />
                  <span className="sm:hidden truncate">{isBn ? 'নতুন এন্ট্রি' : 'Add'}</span>
                  <span className="hidden sm:inline">{isBn ? 'নতুন এন্ট্রি / সদস্য' : 'Add Member / Due'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

      {/* Body Area */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-4 py-3.5 sm:py-4 space-y-3.5 sm:space-y-4 pb-28">
        
        {/* Month History & Navigation Filter Toolbar */}
        <div className="bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-2xl bg-rose-500/10 text-[#E52E2E] flex items-center justify-center font-bold shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                  {isBn ? 'চলমান হিসাব ও মাসিক হিস্টোরি' : 'Active Cycle & Monthly History'}
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  {isBn 
                    ? 'পূর্বের সব টাকা পরিশোধের পর নতুন পাওনা এলে হিসাব নতুনভাবে শুরু হয় (আগের হিসাব হিস্টোরিতে থাকে)'
                    : 'Fresh cycle starts after 0 balance; full monthly record is in History'}
                </p>
              </div>
            </div>

            {/* Single Unified Month Selector & Member History (HTML Download desktop only) */}
            <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
              <select
                value={selectedMonth}
                onChange={(e) => {
                  sounds.playTap();
                  setSelectedMonth(e.target.value);
                }}
                className="flex-1 min-w-0 sm:flex-initial text-[11px] sm:text-xs font-bold bg-transparent border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 sm:px-3 py-1.5 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-rose-500 cursor-pointer truncate"
              >
                {availableMonths.map((ym) => (
                  <option key={ym} value={ym} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {formatMonthLabelBn(ym)}
                    {ym === getCurrentYearMonth() ? (isBn ? ' (চলতি মাস)' : ' (Current)') : ''}
                  </option>
                ))}
                <option value="all" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {isBn ? 'সকল মাস (সর্বমোট)' : 'All Time (Total)'}
                </option>
              </select>

              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setHistoryMonth(selectedMonth);
                  setHistoryStaffId('');
                  setHistorySearch('');
                  setIsHistoryOpen(true);
                }}
                className="h-8 px-2.5 sm:px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] sm:text-xs font-bold flex items-center gap-1 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <History className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{isBn ? 'পুরো মাসের হিস্টোরি' : 'Full History'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadDirectFile(null, selectedMonth, 'active')}
                className="hidden sm:flex h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold items-center gap-1 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                title={isBn ? 'এইচটিএমএল রিপোর্ট ফাইল ডাউনলোড' : 'Download HTML File'}
              >
                <Download className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden md:inline">{isBn ? 'ফাইল' : 'HTML'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Total Summary Cards Banner */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3.5">
          
          {/* 1. Total Dues */}
          <div className="p-2.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-rose-500/12 via-rose-500/6 to-transparent border border-rose-200 dark:border-rose-900/50 min-w-0">
            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block truncate">
              {isBn ? 'কোম্পানি পাওনা' : 'Total Dues'}
            </span>
            <h3 className="text-[15px] sm:text-xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums truncate">
              {formatCurrency(totalDues, lang)}
            </h3>
            <p className="text-[9.5px] sm:text-[10px] text-slate-400 mt-0.5 leading-tight">
              {selectedMonth === 'all'
                ? isBn ? 'সর্বমোট কোম্পানি পাওনা' : 'All-time Due'
                : isBn ? `${formatMonthLabelBn(selectedMonth)} এর পাওনা` : 'Selected Month Due'}
            </p>
          </div>

          {/* 2. Total Collected */}
          <div className="p-2.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-emerald-500/12 via-emerald-500/6 to-transparent border border-emerald-200 dark:border-emerald-900/50 min-w-0">
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block truncate">
              {isBn ? 'মোট কালেকশন' : 'Total Collected'}
            </span>
            <h3 className="text-[15px] sm:text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums truncate">
              {formatCurrency(totalCollected, lang)}
            </h3>
            <p className="text-[9.5px] sm:text-[10px] text-slate-400 mt-0.5 leading-tight">
              {selectedMonth === 'all'
                ? isBn ? 'সর্বমোট আদায় হয়েছে' : 'All-time Collected'
                : isBn ? `${formatMonthLabelBn(selectedMonth)} এ আদায়` : 'Month Collected'}
            </p>
          </div>

          {/* 3. Net Balance */}
          <div className="p-2.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-gradient-to-br from-rose-500/12 via-rose-500/6 to-transparent border border-rose-200 dark:border-rose-900/50 min-w-0">
            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block truncate">
              {isBn ? 'অবশিষ্ট পাওনা' : 'Net Due'}
            </span>
            <h3 className="text-[15px] sm:text-xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums truncate">
              {formatCurrency(netRemainingDue, lang)}
            </h3>
            <p className="text-[9.5px] sm:text-[10px] text-slate-400 mt-0.5 leading-tight">
              {selectedMonth === 'all'
                ? isBn ? 'সর্বমোট অবশিষ্ট পাওনা' : 'Current Balance'
                : isBn ? 'মাসের সমাপনী বকেয়া' : 'Closing Balance'}
            </p>
          </div>
        </div>

        {/* Sub-Admin Rule Banner */}
        {isSubAdmin && (
          <div
            className={`px-3.5 py-2.5 rounded-2xl border text-[11px] font-bold ${
              canAddDues
                ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/60 text-indigo-800 dark:text-indigo-200'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {canAddDues
              ? isBn
                ? 'সাব-অ্যাডমিন: নতুন পাওনা ও কালেকশন এন্ট্রি অনুমোদিত • শুধু নিজের এন্ট্রি ৩০ মিনিটের মধ্যে এডিট বা মুছে ফেলতে পারবেন'
                : 'Sub-Admin: Entry permitted • Edit or delete own entries within 30 minutes only'
              : isBn
                ? 'সাব-অ্যাডমিন (শুধু দেখার মোড): সম্পূর্ণ খাতা দেখতে পারবেন • ডেটা এন্ট্রির জন্য অ্যাডমিনের পার্মিশন প্রয়োজন'
                : 'Sub-Admin (View-Only): Full ledger visible • Admin permission required for entries'}
          </div>
        )}

        {/* Search & Filter Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isBn ? 'নাম, ফোন নম্বর বা পরিচয়/পদবী দিয়ে খুঁজুন...' : 'Search by name, phone or role...'}
            className="w-full h-11 pl-10 pr-4 text-xs rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-rose-500 shadow-2xs"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Filter Tabs: Due, Paid Entries & All Members */}
        {accounts.length > 0 && (
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs">
            <button
              type="button"
              onClick={() => setDueViewMode('due')}
              className={`h-9 rounded-xl text-[11px] sm:text-xs font-bold transition-all ${
                dueViewMode === 'due'
                  ? 'bg-[#E52E2E] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isBn ? `বকেয়া (${accountsWithDue.length})` : `Due (${accountsWithDue.length})`}
            </button>
            <button
              type="button"
              onClick={() => setDueViewMode('settled')}
              className={`h-9 rounded-xl text-[11px] sm:text-xs font-bold transition-all ${
                dueViewMode === 'settled'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isBn ? `পরিশোধ (${settledPaymentEntries.length})` : `Paid (${settledPaymentEntries.length})`}
            </button>
            <button
              type="button"
              onClick={() => setDueViewMode('all')}
              className={`h-9 rounded-xl text-[11px] sm:text-xs font-bold transition-all ${
                dueViewMode === 'all'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isBn ? `সকল সদস্য (${accounts.length})` : `All (${accounts.length})`}
            </button>
          </div>
        )}

        {/* Company Due Accounts / Separate Payment Cards Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#E52E2E]" />
              <span>
                {dueViewMode === 'settled'
                  ? isBn
                    ? `পরিশোধ তালিকা (${toBengaliNumber(filteredSettledEntries.length)}টি এন্ট্রি)`
                    : `Payment Entries (${filteredSettledEntries.length})`
                  : dueViewMode === 'all'
                  ? isBn
                    ? `সকল সদস্য ও পাওনা তালিকা (${filteredAccounts.length} জন)`
                    : `All Members (${filteredAccounts.length})`
                  : isBn
                  ? `কোম্পানি পাওনা তালিকা (${filteredAccounts.length} জন)`
                  : `Company Due List (${filteredAccounts.length})`}
              </span>
            </h3>
            <span className="text-[10px] text-slate-400">
              {isBn ? 'কার্ডে ট্যাপ করে বিস্তারিত দেখুন' : 'Tap card for full ledger'}
            </span>
          </div>

          {dueViewMode === 'settled' ? (
            filteredSettledEntries.length === 0 ? (
              <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800">
                <Users className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {isBn
                    ? 'এই মাসে কোনো পরিশোধ বা কালেকশন জমা এন্ট্রি নেই'
                    : 'No payment records found for this period'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredSettledEntries.map((entry) => {
                  const staff = entry.staff;
                  const tx = entry.tx;
                  const isDualRoleAcc = isDualOwnerStaffAccount(staff);
                  const isOwnerAcc = isOwnerRoleAccount(staff);
                  const isNonStaffAcc = isNonStaffRoleAccount(staff);
                  const canEditOrDelTx = Boolean(!entry.isLegacySummary && tx && canModifyTx(tx));
                  const detailText = [
                    tx?.customerName && tx.customerName !== staff.name ? tx.customerName : '',
                    tx?.note && tx.note !== tx?.customerName ? tx.note : '',
                    tx?.reference ? `রেফা: ${tx.reference}` : ''
                  ]
                    .filter(Boolean)
                    .join(' • ');

                  return (
                    <div
                      key={entry.entryKey}
                      className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/40 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                    >
                      <div>
                        {/* Top Row: Avatar + Name/Role + Actions */}
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div
                            onClick={() => {
                              sounds.playTap();
                              setStaffDetailMonth(selectedMonth);
                              setStaffDetailScope('history');
                              setSelectedStaff(staff);
                              window.history.pushState({ staffModal: 'detail' }, '');
                            }}
                            className="flex items-center gap-2.5 sm:gap-3 cursor-pointer group flex-1 min-w-0"
                          >
                            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 p-0.5 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                              <div className="w-full h-full rounded-[14px] bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
                                {staff.avatarUrl ? (
                                  <img src={staff.avatarUrl} alt={staff.name} className="w-full h-full object-cover" />
                                ) : (
                                  <span className="text-lg font-black text-emerald-600">
                                    {staff.name.substring(0, 1)}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                                  {staff.name}
                                </h4>
                                {isDualRoleAcc ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                                    {staff.role || 'মালিক ও স্টাফ'}
                                  </span>
                                ) : (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                      isOwnerAcc
                                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                        : isNonStaffAcc
                                        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                    }`}
                                  >
                                    {staff.role}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1 mt-0.5 truncate">
                                <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{staff.phone || (isBn ? 'নম্বর দেওয়া হয়নি' : 'No phone')}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrintPDF(staff, selectedMonth, 'history');
                              }}
                              className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-900/60 flex items-center justify-center active:scale-95"
                              title={isBn ? 'পিডিএফ রিপোর্ট ডাউনলোড' : 'PDF Report'}
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            {canEditOrDelTx && tx && (
                              <>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenEditTx(staff, tx);
                                  }}
                                  className="w-7 h-7 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95"
                                  title={isBn ? 'এই পরিশোধ এন্ট্রি এডিট করুন' : 'Edit Payment'}
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRequestDeleteTx(staff.id, tx);
                                  }}
                                  className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center hover:bg-rose-100 active:scale-95"
                                  title={isBn ? 'শুধু এই পরিশোধ রসিদ মুছে ফেলুন' : 'Delete Payment Entry'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Payment Timestamp + Sequence + Settlement Badge */}
                        <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                          {entry.date && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              <span>{entry.date}{entry.time ? ` • ${entry.time}` : ''}</span>
                            </span>
                          )}
                          {entry.totalPersonPayments > 1 && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50">
                              {isBn ? `${formatPaymentOrdinalBn(entry.paymentNumber)} পরিশোধ` : `Payment #${entry.paymentNumber}`}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-lg border ${
                              entry.isFullSettlement
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                            }`}
                          >
                            {entry.isFullSettlement
                              ? isBn ? '✓ সম্পূর্ণ পরিশোধিত (৳০)' : '✓ Fully Settled'
                              : isBn ? `আংশিক পরিশোধ` : 'Partial Payment'}
                          </span>
                        </div>

                        {/* Per-Payment Amounts Bar */}
                        <div className="grid grid-cols-3 gap-2 my-2.5 p-2.5 rounded-2xl bg-emerald-50/45 dark:bg-slate-800/60 border border-emerald-100 dark:border-slate-800 text-center">
                          <div>
                            <p className="text-[10px] font-medium text-slate-400">{isBn ? 'তখন পাওনা' : 'Due Before'}</p>
                            <p className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                              {formatCurrency(entry.balanceBefore, lang)}
                            </p>
                          </div>
                          <div className="border-x border-slate-200 dark:border-slate-700">
                            <p className="text-[10px] font-medium text-slate-400">{isBn ? 'পরিশোধ জমা' : 'Paid Amount'}</p>
                            <p className="text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {formatCurrency(entry.paidAmount, lang)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-medium text-slate-400">{isBn ? 'তখন অবশিষ্ট' : 'After Paid'}</p>
                            <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                              {formatCurrency(entry.balanceAfter, lang)}
                            </p>
                          </div>
                        </div>

                        {detailText && (
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2.5 truncate px-1">
                            {detailText}
                          </p>
                        )}
                      </div>

                      {/* Bottom Action Row */}
                      <div className="flex gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                        {canAddDues && (
                          <>
                            <button
                              onClick={() => handleOpenEntry(staff, 'due')}
                              className="flex-1 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition-all"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{isBn ? 'পাওনা যোগ' : '+ Add Due'}</span>
                            </button>

                            <button
                              onClick={() => handleOpenEntry(staff, 'collection')}
                              className="flex-1 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition-all shadow-xs"
                            >
                              <ArrowDownLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                              <span>{isBn ? 'কালেকশন জমা' : '+ Collection'}</span>
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => {
                            sounds.playTap();
                            setStaffDetailMonth(selectedMonth);
                            setStaffDetailScope('history');
                            setSelectedStaff(staff);
                            window.history.pushState({ staffModal: 'detail' }, '');
                          }}
                          className={`${canAddDues ? 'px-3' : 'flex-1'} h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center active:scale-95`}
                        >
                          {isBn ? 'খাতা' : 'Ledger'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredAccounts.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800">
              <Users className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {dueViewMode === 'all'
                  ? isBn
                    ? 'কোনো সদস্য বা হিসাব পাওয়া যায়নি'
                    : 'No members found'
                  : isBn
                  ? 'বর্তমানে কারো কাছে কোনো কোম্পানি পাওনা নেই'
                  : 'No active company dues found'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredAccounts.map((staff) => {
                const cardMetrics = getAccountActiveCycleMetrics(staff, selectedMonth);
                const cardTotalDue = cardMetrics.openingBalance + cardMetrics.periodDue;
                const cardCollected = cardMetrics.periodCollected;
                const cardRemaining = cardMetrics.closingDue;
                const duePercent = cardTotalDue > 0 
                  ? Math.min(100, Math.round((cardCollected / cardTotalDue) * 100)) 
                  : 100;
                const isDualRoleAcc = isDualOwnerStaffAccount(staff);
                const isOwnerAcc = isOwnerRoleAccount(staff);
                const isNonStaffAcc = isNonStaffRoleAccount(staff);
                const isProtectedMaster = isStaffOrLinkedOwnerAccount(staff);
                const canDeleteStaffCard = canModifyAccount(staff) && (!isProtectedMaster || hasCompanyDueLedgerData(staff));

                return (
                  <div
                    key={staff.id}
                    className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    {/* Top Row: Photo + Info + Actions */}
                    <div>
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        {/* Clickable Profile Info */}
                        <div 
                          onClick={() => {
                            sounds.playTap();
                            setStaffDetailMonth(selectedMonth);
                            setStaffDetailScope('active');
                            setSelectedStaff(staff);
                            window.history.pushState({ staffModal: 'detail' }, '');
                          }}
                          className="flex items-center gap-2.5 sm:gap-3 cursor-pointer group flex-1 min-w-0"
                        >
                          {/* Photo Avatar */}
                          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-amber-500 p-0.5 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                            <div className="w-full h-full rounded-[14px] bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
                              {staff.avatarUrl ? (
                                <img src={staff.avatarUrl} alt={staff.name} className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-lg font-black text-rose-500">
                                  {staff.name.substring(0, 1)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors truncate">
                                {staff.name}
                              </h4>
                              {isDualRoleAcc ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                                  {staff.role || 'মালিক ও স্টাফ'}
                                </span>
                              ) : (
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    isOwnerAcc
                                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                      : isNonStaffAcc
                                      ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  {staff.role}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1 mt-0.5 truncate">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{staff.phone || (isBn ? 'নম্বর দেওয়া হয়নি' : 'No phone')}</span>
                            </p>
                          </div>
                        </div>

                        {/* Actions (PDF Report, Edit, Scoped Delete) */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePrintPDF(staff, selectedMonth, 'active');
                            }}
                            className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-900/60 flex items-center justify-center active:scale-95"
                            title={isBn ? 'পিডিএফ রিপোর্ট ডাউনলোড' : 'PDF Report'}
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {canModifyAccount(staff) && (
                            <button
                              onClick={() => handleOpenEditStaff(staff)}
                              className="w-7 h-7 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95"
                              title="তথ্য পরিবর্তন"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteStaffCard && (
                            <button
                              onClick={() => handleRequestDeleteStaff(staff)}
                              className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center hover:bg-rose-100 active:scale-95"
                              title={isProtectedMaster ? 'শুধু কোম্পানি পাওনা হিসাব মুছে ফেলুন' : 'মুছে ফেলুন'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Amounts Bar */}
                      <div className="grid grid-cols-3 gap-2 my-3 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-center">
                        <div>
                          <p className="text-[10px] font-medium text-slate-400">
                            {isBn ? 'কোম্পানি পাওনা' : 'Due'}
                            {selectedMonth !== 'all' && cardMetrics.openingBalance > 0 && (
                              <span className="block text-[9px] text-amber-600 dark:text-amber-400 font-bold">
                                (জের ৳{cardMetrics.openingBalance})
                              </span>
                            )}
                          </p>
                          <p className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">{formatCurrency(cardTotalDue, lang)}</p>
                        </div>
                        <div className="border-x border-slate-200 dark:border-slate-700">
                          <p className="text-[10px] font-medium text-slate-400">{isBn ? 'কালেকশন জমা' : 'Collected'}</p>
                          <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{formatCurrency(cardCollected, lang)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-medium text-slate-400">{isBn ? 'অবশিষ্ট পাওনা' : 'Remaining'}</p>
                          <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">{formatCurrency(cardRemaining, lang)}</p>
                        </div>
                      </div>

                      {/* Collection Progress Bar */}
                      <div className="space-y-1 mb-3">
                        <div className="flex justify-between text-[10px] font-bold text-slate-500">
                          <span>{isBn ? 'কালেকশন রিকভারি অগ্রগতি' : 'Collection Progress'}</span>
                          <span>{toBengaliNumber(duePercent)}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                            style={{ width: `${duePercent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Bottom Action Row */}
                    <div className="flex gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                      {canAddDues && (
                        <>
                          <button
                            onClick={() => handleOpenEntry(staff, 'due')}
                            className="flex-1 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition-all"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isBn ? 'পাওনা যোগ' : '+ Add Due'}</span>
                          </button>

                          <button
                            onClick={() => handleOpenEntry(staff, 'collection')}
                            className="flex-1 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-95 transition-all shadow-xs"
                          >
                            <ArrowDownLeft className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>{isBn ? 'কালেকশন জমা' : '+ Collection'}</span>
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => {
                          sounds.playTap();
                          setStaffDetailMonth(selectedMonth);
                          setStaffDetailScope('active');
                          setSelectedStaff(staff);
                          window.history.pushState({ staffModal: 'detail' }, '');
                        }}
                        className={`${canAddDues ? 'px-3' : 'flex-1'} h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center active:scale-95`}
                      >
                        {isBn ? 'খাতা' : 'Ledger'}
                      </button>
                    </div>

                  </div>
                );
              })}
            </div>
          )}

        </div>

      </div>

      {/* Modal 1: Individual Staff Ledger History View */}
      {selectedStaff && (() => {
        const detailMetrics = getScopedAccountMetrics(selectedStaff, staffDetailMonth, staffDetailScope);
        const sortedDetailTxs = getSortedTransactions(detailMetrics.transactions);
        let runningBal = detailMetrics.openingBalance;
        const sortedDetailRows = sortedDetailTxs.map((tx) => {
          const amt = Number(tx.amount) || 0;
          runningBal = tx.type === 'due' ? runningBal + amt : runningBal - amt;
          return {
            tx,
            balanceAfter: Math.max(0, runningBal),
            rawBalanceAfter: runningBal
          };
        });
        const showTxActionCol =
          isAdmin ||
          (isSubAdmin &&
            hasSubAdminPermission(user, 'staffManager') &&
            sortedDetailTxs.some((t) => canModifyTx(t)));

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 select-none animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-t-[32px] sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
              
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-rose-500 to-amber-500 p-0.5 text-white flex items-center justify-center font-bold text-base overflow-hidden shrink-0 shadow-xs">
                    {selectedStaff.avatarUrl ? (
                      <img src={selectedStaff.avatarUrl} alt={selectedStaff.name} className="w-full h-full object-cover rounded-[14px]" />
                    ) : (
                      <span className="text-lg font-black text-white">{selectedStaff.name.substring(0, 1)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                      {selectedStaff.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate">
                      {selectedStaff.role} • {selectedStaff.phone || '-'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Print / PDF Button */}
                  <button
                    onClick={() => handlePrintPDF(selectedStaff, staffDetailMonth, staffDetailScope)}
                    className="h-8 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1 border border-rose-200/60 dark:border-rose-900/40 active:scale-95 transition-all cursor-pointer"
                    title={isBn ? 'এই স্টাফের পিডিএফ প্রিন্ট' : 'Print PDF'}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                  </button>

                  {/* Excel Export Button */}
                  <button
                    onClick={() => handleExportStaffExcel(selectedStaff, staffDetailMonth, staffDetailScope)}
                    className="h-8 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1 border border-emerald-200/60 dark:border-emerald-900/40 active:scale-95 transition-all cursor-pointer"
                    title={isBn ? 'এক্সেল ফাইল ডাউনলোড' : 'Download Excel'}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="hidden sm:inline">{isBn ? 'এক্সেল' : 'Excel'}</span>
                  </button>

                  {/* Close Button */}
                  <button
                    onClick={() => setSelectedStaff(null)}
                    className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scope Switcher + Month Selector */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 space-y-2">
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setStaffDetailScope('active');
                    }}
                    className={`h-8 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      staffDetailScope === 'active'
                        ? 'bg-[#E52E2E] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isBn ? 'চলমান হিসাব (সক্রিয়)' : 'Active Cycle'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setStaffDetailScope('history');
                    }}
                    className={`h-8 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      staffDetailScope === 'history'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isBn ? 'পুরো মাসের হিস্টোরি' : 'Full Month History'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <History className="w-3.5 h-3.5 text-rose-500" />
                    <span>{isBn ? 'হিসাবের মাস:' : 'Select Month:'}</span>
                  </div>
                  <select
                    value={staffDetailMonth}
                    onChange={(e) => {
                      sounds.playTap();
                      setStaffDetailMonth(e.target.value);
                    }}
                    className="text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-2.5 py-1 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-rose-500 cursor-pointer"
                  >
                    {availableMonths.map((ym) => (
                      <option key={ym} value={ym}>
                        {formatMonthLabelBn(ym)}
                        {ym === getCurrentYearMonth() ? (isBn ? ' (চলতি মাস)' : ' (Current)') : ''}
                      </option>
                    ))}
                    <option value="all">{isBn ? 'সকল রেকর্ড (সর্বমোট)' : 'All Records (Total)'}</option>
                  </select>
                </div>
              </div>

              {staffDetailScope === 'active' && detailMetrics.hasPreviousSettledCycles && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isBn
                        ? 'পূর্বের সব বকেয়া পরিশোধ হওয়ায় শুধু নতুন হিসাব দেখানো হচ্ছে।'
                        : 'Showing fresh cycle after full settlement.'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setStaffDetailScope('history')}
                    className="text-amber-700 dark:text-amber-300 underline underline-offset-2 shrink-0 cursor-pointer"
                  >
                    {isBn ? 'পুরো মাসের হিস্টোরি →' : 'Full History →'}
                  </button>
                </div>
              )}

              {/* Individual Totals Banner */}
              <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl border border-slate-200 dark:border-slate-700 text-center">
                <div>
                  <p className="text-[10px] text-slate-400 font-bold">
                    {staffDetailMonth === 'all' ? (isBn ? 'মোট পাওনা' : 'Total Due') : (isBn ? 'মোট পাওনা' : 'Period Due')}
                  </p>
                  <p className="text-xs sm:text-sm font-black text-rose-600 dark:text-rose-400 tabular-nums">
                    {formatCurrency(detailMetrics.openingBalance + detailMetrics.periodDue, lang)}
                  </p>
                  {staffDetailMonth !== 'all' && detailMetrics.openingBalance > 0 && (
                    <p className="text-[9px] text-amber-600 dark:text-amber-400 font-bold truncate mt-0.5">
                      {isBn ? `(জের ৳${toBengaliNumber(detailMetrics.openingBalance)} + নতুন ৳${toBengaliNumber(detailMetrics.periodDue)})` : `(Carried ৳${detailMetrics.openingBalance})`}
                    </p>
                  )}
                </div>
                <div className="border-x border-slate-200 dark:border-slate-700">
                  <p className="text-[10px] text-slate-400 font-bold">{isBn ? 'কালেকশন জমা' : 'Collected'}</p>
                  <p className="text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {formatCurrency(detailMetrics.periodCollected, lang)}
                  </p>
                  <p className="text-[9px] text-slate-400 mt-0.5">
                    {staffDetailMonth === 'all' ? (isBn ? 'মোট আদায়' : 'All Collected') : (isBn ? 'এই মাসে জমা' : 'Month Received')}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-400 font-bold">{isBn ? 'অবশিষ্ট পাওনা' : 'Remaining'}</p>
                  <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white tabular-nums">
                    {formatCurrency(detailMetrics.closingDue, lang)}
                  </p>
                  <p className="text-[9px] text-slate-400 mt-0.5">
                    {detailMetrics.closingDue > 0 ? (isBn ? 'বকেয়া রয়েছে' : 'Balance Due') : (isBn ? 'পরিশোধিত' : 'Settled')}
                  </p>
                </div>
              </div>

              {/* Transaction Ledger Table */}
              <div>
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span>{staffDetailScope === 'history' ? (isBn ? 'পুরো মাসের লেনদেন হিস্টোরি' : 'Monthly History') : (isBn ? 'চলমান লেনদেন খাতা' : 'Active Ledger')}</span>
                    <span className="text-[10px] text-rose-600 dark:text-rose-400 font-bold bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded-md border border-rose-200/60 dark:border-rose-900/40">
                      {formatMonthLabelBn(staffDetailMonth)}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {toBengaliNumber(sortedDetailTxs.length + (detailMetrics.openingBalance > 0 ? 1 : 0))} টি এন্ট্রি
                  </span>
                </h4>

                {sortedDetailTxs.length === 0 && detailMetrics.openingBalance === 0 ? (
                  <div className="py-8 text-center bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                    <p className="text-xs text-slate-400">
                      {isBn ? `${formatMonthLabelBn(staffDetailMonth)} এ কোনো লেনদেন রেকর্ড নেই` : 'No transactions recorded for this period'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-64 rounded-xl border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left border-collapse text-[10px]">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          <th className="p-2 border border-slate-200 dark:border-slate-700">ক্রমিক</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">তারিখ</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">ইউজার</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">নাম</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">ঠিকানা</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">টাকা</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">রেফারেন্স</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">স্টাটাস</th>
                          <th className="p-2 border border-slate-200 dark:border-slate-700">অবশিষ্ট</th>
                          {showTxActionCol && (
                            <th className="p-2 border border-slate-200 dark:border-slate-700 text-center">অ্যাকশন</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {/* Opening Balance Row if prior month due exists */}
                        {detailMetrics.openingBalance > 0 && (
                          <tr className="bg-amber-50/90 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 font-bold">
                            <td className="p-2 border border-slate-200 dark:border-slate-700 text-amber-900 dark:text-amber-200">১</td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 whitespace-nowrap text-amber-900 dark:text-amber-200">
                              {staffDetailMonth !== 'all' ? `${staffDetailMonth}-01` : '-'}
                            </td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 text-amber-800 dark:text-amber-300">-</td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 text-amber-900 dark:text-amber-200 font-extrabold">
                              পূর্ববর্তী মাসের জের / বকেয়া স্থানান্তর
                            </td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 text-amber-800 dark:text-amber-300">-</td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 font-black text-amber-900 dark:text-amber-200 whitespace-nowrap">
                              {formatCurrency(detailMetrics.openingBalance, lang)}
                            </td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 text-amber-800 dark:text-amber-300">পূর্বের হিসাব</td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                                জের
                              </span>
                            </td>
                            <td className="p-2 border border-slate-200 dark:border-slate-700 font-bold text-amber-900 dark:text-amber-200 whitespace-nowrap tabular-nums">
                              {formatCurrency(detailMetrics.openingBalance, lang)}
                            </td>
                            {showTxActionCol && (
                              <td className="p-2 border border-slate-200 dark:border-slate-700 text-center text-slate-400">
                                —
                              </td>
                            )}
                          </tr>
                        )}

                        {sortedDetailRows.map(({ tx, balanceAfter, rawBalanceAfter }, idx) => {
                          const txMod = canModifyOwnedRecord(tx, user, 'staffManager', nowMs);
                          const allowRowAction = isAdmin || txMod.allowed;
                          const serialNo = idx + 1 + (detailMetrics.openingBalance > 0 ? 1 : 0);
                          const isSettlementMilestone =
                            staffDetailScope === 'history' &&
                            Math.abs(rawBalanceAfter) <= 0.001 &&
                            idx < sortedDetailRows.length - 1;
                          return (
                            <React.Fragment key={tx.id}>
                              <tr className="border-b border-slate-100 dark:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                                <td className="p-2 border border-slate-200 dark:border-slate-700 font-bold">{toBengaliNumber(serialNo)}</td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700 whitespace-nowrap">{tx.date}</td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700 font-medium">{tx.userName || '-'}</td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700 font-medium">{tx.customerName || tx.note || '-'}</td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700">{tx.customerAddress || '-'}</td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700 font-bold whitespace-nowrap tabular-nums">
                                  {formatCurrency(tx.amount, lang)}
                                </td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700">{tx.reference || '-'}</td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700 font-bold whitespace-nowrap">
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                    tx.type === 'due' 
                                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400' 
                                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                                  }`}>
                                    {tx.type === 'due' ? 'পাওনা' : 'জমা'}
                                  </span>
                                </td>
                                <td className="p-2 border border-slate-200 dark:border-slate-700 font-black whitespace-nowrap tabular-nums">
                                  {formatCurrency(balanceAfter, lang)}
                                </td>
                                {showTxActionCol && (
                                  <td className="p-2 border border-slate-200 dark:border-slate-700 text-center whitespace-nowrap">
                                    {allowRowAction ? (
                                      <div className="flex flex-col items-center gap-1">
                                        <div className="flex items-center justify-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleOpenEditTx(selectedStaff, tx);
                                            }}
                                            className="h-7 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center gap-1 font-bold text-[11px] transition-all active:scale-95 shadow-2xs"
                                            title="লেনদেন এডিট করুন"
                                          >
                                            <Edit2 className="w-3 h-3" />
                                            <span>এডিট</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleRequestDeleteTx(selectedStaff.id, tx);
                                            }}
                                            className="h-7 px-2 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center gap-1 font-bold text-[11px] transition-all active:scale-95 shadow-2xs"
                                            title="লেনদেন ডিলিট করুন"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                            <span>ডিলিট</span>
                                          </button>
                                        </div>
                                        {isSubAdmin && (
                                          <span className="text-[9px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                                            {formatRemainingCountdown(txMod.remainingMs, true)}
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-[10px] text-slate-400">—</span>
                                    )}
                                  </td>
                                )}
                              </tr>
                              {isSettlementMilestone && (
                                <tr className="bg-emerald-50/80 dark:bg-emerald-950/30">
                                  <td
                                    colSpan={showTxActionCol ? 10 : 9}
                                    className="p-1.5 text-center text-[9px] font-extrabold text-emerald-700 dark:text-emerald-300 border border-slate-200 dark:border-slate-700"
                                  >
                                    ✓ পূর্বের পাওনা সম্পূর্ণ পরিশোধ (৳০) — এরপর থেকে নতুন হিসাব শুরু
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}

                        {/* Summary Total Row */}
                        <tr className="bg-slate-100 dark:bg-slate-800 font-bold border-t-2 border-slate-300 dark:border-slate-600">
                          <td colSpan={5} className="p-2 text-right pr-3 text-slate-800 dark:text-slate-200">
                            {detailMetrics.openingBalance > 0 ? (
                              <span>
                                মোট (জের {toBengaliNumber(detailMetrics.openingBalance)} + পাওনা {toBengaliNumber(detailMetrics.periodDue)} - জমা {toBengaliNumber(detailMetrics.periodCollected)}) =
                              </span>
                            ) : (
                              <span>মোট অবশিষ্ট পাওনা :</span>
                            )}
                          </td>
                          <td className="p-2 font-black text-slate-900 dark:text-white whitespace-nowrap">
                            {formatCurrency(detailMetrics.closingDue, lang)}
                          </td>
                          <td colSpan={showTxActionCol ? 4 : 3} className="p-2 text-center">
                            <span className={`text-[10px] font-bold ${
                              detailMetrics.closingDue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}>
                              {detailMetrics.closingDue > 0 ? 'বকেয়া রয়েছে' : 'সম্পূর্ণ পরিশোধিত'}
                            </span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Modal Bottom Actions (Admin & permitted Sub-Admin) */}
              {canAddDues && (
                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => handleOpenEntry(selectedStaff, 'due')}
                    className="flex-1 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-xs font-bold active:scale-95 transition-all cursor-pointer"
                  >
                    + পাওনা যোগ
                  </button>
                  <button
                    onClick={() => handleOpenEntry(selectedStaff, 'collection')}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold active:scale-95 transition-all cursor-pointer shadow-xs"
                  >
                    + কালেকশন জমা
                  </button>
                </div>
              )}

            </div>
          </div>
        );
      })()}

      {/* Modal 2: Add Due / Record Collection Entry */}
      {entryStaff && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 select-none animate-in fade-in duration-200">
          <form onSubmit={handleSaveEntry} className="bg-white dark:bg-slate-900 w-full max-w-md rounded-t-[32px] sm:rounded-3xl p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {editingTx ? 'লেনদেন এডিট ও সংশোধন করুন' : (entryType === 'due' ? 'কোম্পানি পাওনা যোগ করুন' : 'কালেকশন জমা নিন')}
                </h3>
                <p className="text-[11px] text-slate-500">
                  হিসাব: <span className="font-bold text-slate-800 dark:text-slate-200">{entryStaff.name}</span> ({entryStaff.role})
                  {editingTx && (
                    <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
                      এডিট মোড
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseEntry}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Type Selector Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
              <button
                type="button"
                onClick={() => setEntryType('due')}
                className={`py-2 rounded-xl text-xs font-bold transition-all ${
                  entryType === 'due' ? 'bg-rose-500 text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                কোম্পানি পাওনা (Due)
              </button>
              <button
                type="button"
                onClick={() => setEntryType('collection')}
                className={`py-2 rounded-xl text-xs font-bold transition-all ${
                  entryType === 'collection' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                কালেকশন জমা (Collect)
              </button>
            </div>

            {/* Quick Owner & Staff Auto-Fill Picker inside Due/Collection Modal */}
            {(uniqueOwners.length > 0 || staffRoster.length > 0) && (
              <div className="p-2.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/50">
                <label className="block text-[11px] font-bold text-indigo-800 dark:text-indigo-300 mb-1">
                  মালিক বা স্টাফ তালিকা থেকে নাম সিলেক্ট করুন (অটো-ফিল)
                </label>
                <select
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    if (val.startsWith('owner:')) {
                      const oid = val.slice(6);
                      const owner = uniqueOwners.find((o) => String(o.id) === oid);
                      if (owner) {
                        sounds.playTap();
                        setEntryCustomerName(owner.name.trim());
                        setEntryAddress((owner.address || '').trim());
                      }
                    } else if (val.startsWith('staff:')) {
                      const sid = val.slice(6);
                      const st = staffRoster.find((s) => String(s.id) === sid);
                      if (st) {
                        sounds.playTap();
                        setEntryCustomerName(st.name.trim());
                        setEntryAddress((st.address || '').trim());
                      }
                    }
                  }}
                  className="w-full h-9 px-2.5 text-xs font-semibold rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="">-- মালিক বা স্টাফ সিলেক্ট করলে নাম ও ঠিকানা অটো বসবে --</option>
                  {uniqueOwners.length > 0 && (
                    <optgroup label="মালিক / অংশীদার তালিকা">
                      {uniqueOwners.map((o) => (
                        <option key={`owner-${o.id}`} value={`owner:${o.id}`}>
                          {o.name}{o.phone ? ` (${o.phone})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {staffRoster.length > 0 && (
                    <optgroup label="স্টাফ তালিকা">
                      {staffRoster.map((s) => (
                        <option key={`staff-${s.id}`} value={`staff:${s.id}`}>
                          {s.name} — {s.role}{s.phone ? ` (${s.phone})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            )}

            {/* User ID and Name row */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ইউজার (User ID)
                </label>
                <input
                  type="text"
                  value={entryUserName}
                  onChange={(e) => setEntryUserName(e.target.value)}
                  placeholder="যেমন: pcn42"
                  className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  নাম (মালিক / গ্রাহক)
                </label>
                <input
                  type="text"
                  value={entryCustomerName}
                  onChange={(e) => setEntryCustomerName(e.target.value)}
                  placeholder="যেমন: মোঃ কাজল আলী"
                  className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Address and Reference row */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  ঠিকানা
                </label>
                <input
                  type="text"
                  value={entryAddress}
                  onChange={(e) => setEntryAddress(e.target.value)}
                  placeholder="যেমন: চর শিমুল চূড়া"
                  className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  রেফারেন্স
                </label>
                <input
                  type="text"
                  value={entryReference}
                  onChange={(e) => setEntryReference(e.target.value)}
                  placeholder="যেমন: গতমাসের বিল বকেয়া"
                  className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Amount and Date row */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  টাকার পরিমাণ (৳) *
                </label>
                <input
                  type="text"
                  required
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  placeholder="যেমন: ৬০০"
                  className="w-full h-10 px-3 text-xs font-bold rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  তারিখ *
                </label>
                <input
                  type="date"
                  required
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Note / Description */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                বিবরণ / নোট
              </label>
              <input
                type="text"
                value={entryNote}
                onChange={(e) => setEntryNote(e.target.value)}
                placeholder="অতিরিক্ত মন্তব্য বা বিবরণ..."
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              className={`w-full h-11 rounded-2xl font-bold text-xs text-white flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all ${
                entryType === 'due' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>
                {editingTx 
                  ? 'পরিবর্তন সংরক্ষণ করুন' 
                  : (entryType === 'due' ? 'পাওনা রেকর্ড সংরক্ষণ করুন' : 'কালেকশন জমা সংরক্ষণ করুন')}
              </span>
            </button>

          </form>
        </div>
      )}

      {/* Modal 3: Add / Edit Company Due Account Form (Admin Only) */}
      {isAddStaffOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 select-none animate-in fade-in duration-200">
          <form onSubmit={handleSaveStaffForm} className="bg-white dark:bg-slate-900 w-full max-w-md rounded-t-[32px] sm:rounded-3xl p-5 shadow-2xl space-y-3.5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingStaff ? 'হিসাবের তথ্য পরিবর্তন করুন' : 'নতুন সদস্য / কোম্পানি পাওনা যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddStaffOpen(false);
                  setEditingStaff(null);
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Source Mode Switcher & Quick Dropdowns (Staff + Owner + Custom Person) */}
            {!editingStaff && (() => {
              const selectedStaffObj = selectedStaffOptionId
                ? staffRoster.find((s) => String(s.id) === String(selectedStaffOptionId))
                : undefined;
              const selectedOwnerObj = selectedOwnerOptionId
                ? uniqueOwners.find((o) => String(o.id) === String(selectedOwnerOptionId))
                : undefined;
              const existingMatchedOwnerAcc = selectedOwnerObj
                ? accounts.find((a) => isOwnerRoleAccount(a) && doesOwnerMatchAccount(selectedOwnerObj, a))
                : undefined;

              return (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setAccountSourceMode('staff');
                        setSelectedOwnerOptionId('');
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition ${
                        accountSourceMode === 'staff'
                          ? 'bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      স্টাফ সিলেক্ট
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setAccountSourceMode('owner');
                        setSelectedStaffOptionId('');
                        setStaffRole('মালিক / অংশীদার');
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition ${
                        accountSourceMode === 'owner'
                          ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      মালিক সিলেক্ট
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setAccountSourceMode('custom');
                        setSelectedStaffOptionId('');
                        setSelectedOwnerOptionId('');
                        setStaffName('');
                        setStaffPhone('');
                        setStaffAddress('');
                        setStaffAvatar('');
                        setStaffRole('সাধারণ সদস্য / গ্রাহক');
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition ${
                        accountSourceMode === 'custom'
                          ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      সদস্য / অন্যান্য
                    </button>
                  </div>

                  {accountSourceMode === 'staff' && (
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        স্টাফ নির্বাচন করুন (সিলেক্ট করলে তথ্য অটো বসবে)
                      </label>
                      <select
                        value={selectedStaffOptionId}
                        onChange={(e) => handleSelectStaffForAccount(e.target.value)}
                        className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      >
                        <option value="">-- তালিকা থেকে স্টাফ সিলেক্ট করুন --</option>
                        {staffRoster.map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {s.name} ({s.role}){s.remainingDue > 0 ? ` — বকেয়া ৳${s.remainingDue}` : ''}
                          </option>
                        ))}
                      </select>
                      {selectedStaffObj && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            "{selectedStaffObj.name}" — বর্তমান বকেয়া: {formatCurrency(selectedStaffObj.remainingDue, lang)}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddStaffOpen(false);
                              setEditingStaff(null);
                              setSelectedStaffOptionId('');
                              handleOpenEntry(selectedStaffObj, 'due');
                            }}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#E52E2E] text-white text-[10px] font-bold active:scale-95 transition"
                          >
                            + পাওনা যোগ
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {accountSourceMode === 'owner' && (
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                        মালিক / অংশীদার নির্বাচন করুন (লভ্যাংশ থেকে কর্তনযোগ্য)
                      </label>
                      <select
                        value={selectedOwnerOptionId}
                        onChange={(e) => handleSelectOwnerForAccount(e.target.value)}
                        className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      >
                        <option value="">-- কুইক হিসাব থেকে মালিক সিলেক্ট করুন --</option>
                        {uniqueOwners.map((o) => (
                          <option key={o.id} value={String(o.id)}>
                            {o.name}{o.phone ? ` — ${o.phone}` : ''}
                          </option>
                        ))}
                      </select>
                      {existingMatchedOwnerAcc && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-700 flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            "{existingMatchedOwnerAcc.name}" এর হিসাব আছে (বকেয়া: {formatCurrency(existingMatchedOwnerAcc.remainingDue, lang)})
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddStaffOpen(false);
                              setEditingStaff(null);
                              setSelectedOwnerOptionId('');
                              handleOpenEntry(existingMatchedOwnerAcc, 'due');
                            }}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#E52E2E] text-white text-[10px] font-bold active:scale-95 transition"
                          >
                            + পাওনা যোগ
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {accountSourceMode === 'custom' && (
                    <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                      স্টাফ বা মালিকের বাইরে যেকোনো সাধারণ সদস্য, গ্রাহক বা ব্যক্তির কোম্পানি পাওনা নিচে লিখুন।
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Name */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                ব্যক্তির নাম (স্টাফ / মালিক / সদস্য) *
              </label>
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="যেমন: মোঃ আরিফুল ইসলাম / কাজী রাজু"
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Phone */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                মোবাইল নম্বর (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                placeholder="যেমন: 01777877207"
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Role / Designation Dropdown + Dual Owner+Staff Toggle */}
            <div className="space-y-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  পরিচয় / পদবি *
                </label>
                <select
                  required
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value)}
                  className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="লাইন টেকনিশিয়ান">লাইন টেকনিশিয়ান (Line Technician)</option>
                  <option value="সিনিয়র লাইন টেকনিশিয়ান ও স্প্লাইসার">সিনিয়র লাইন টেকনিশিয়ান ও স্প্লাইসার (Senior Tech & Splicer)</option>
                  <option value="ম্যানেজার / কালেক্টর">ম্যানেজার / কালেক্টর (Manager / Collector)</option>
                  <option value="বিল সংগ্রাহক">বিল সংগ্রাহক (Bill Collector)</option>
                  <option value="মালিক ও স্টাফ">মালিক ও স্টাফ (Owner & Staff — উভয় পরিচয়)</option>
                  <option value="মালিক ও লাইন টেকনিশিয়ান">মালিক ও লাইন টেকনিশিয়ান (Owner & Tech)</option>
                  <option value="মালিক ও ম্যানেজার">মালিক ও ম্যানেজার (Owner & Manager)</option>
                  <option value="মালিক / অংশীদার">মালিক / অংশীদার (Owner / Partner - লভ্যাংশ থেকে কর্তন)</option>
                  <option value="সাধারণ সদস্য / গ্রাহক">সাধারণ সদস্য / গ্রাহক (General Member / Customer - স্টাফ নয়)</option>
                  <option value="অন্যান্য">অন্যান্য (Other - স্টাফ নয়)</option>
                  {![
                    'লাইন টেকনিশিয়ান',
                    'সিনিয়র লাইন টেকনিশিয়ান ও স্প্লাইসার',
                    'ম্যানেজার / কালেক্টর',
                    'বিল সংগ্রাহক',
                    'মালিক ও স্টাফ',
                    'মালিক ও লাইন টেকনিশিয়ান',
                    'মালিক ও ম্যানেজার',
                    'মালিক / অংশীদার',
                    'সাধারণ সদস্য / গ্রাহক',
                    'অন্যান্য'
                  ].includes(staffRole) && staffRole && (
                    <option value={staffRole}>{staffRole}</option>
                  )}
                </select>
              </div>

              <label className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isDualOwnerStaffAccount({ role: staffRole })}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    sounds.playTap();
                    if (checked) {
                      if (staffRole === 'লাইন টেকনিশিয়ান') {
                        setStaffRole('মালিক ও লাইন টেকনিশিয়ান');
                      } else if (staffRole === 'ম্যানেজার / কালেক্টর') {
                        setStaffRole('মালিক ও ম্যানেজার');
                      } else if (!isDualOwnerStaffAccount({ role: staffRole })) {
                        setStaffRole('মালিক ও স্টাফ');
                      }
                    } else {
                      if (staffRole === 'মালিক ও লাইন টেকনিশিয়ান') {
                        setStaffRole('লাইন টেকনিশিয়ান');
                      } else if (staffRole === 'মালিক ও ম্যানেজার') {
                        setStaffRole('ম্যানেজার / কালেক্টর');
                      } else if (staffRole === 'মালিক ও স্টাফ') {
                        setStaffRole('লাইন টেকনিশিয়ান');
                      } else if (staffRole.includes('মালিক ও ')) {
                        setStaffRole(staffRole.replace('মালিক ও ', '').trim() || 'লাইন টেকনিশিয়ান');
                      }
                    }
                  }}
                  className="mt-0.5 w-4 h-4 accent-amber-600 rounded shrink-0"
                />
                <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200 leading-snug">
                  একই ব্যক্তি মালিক ও স্টাফ — টিক দিলে তিনি মালিকানা লভ্যাংশ ও স্টাফ তালিকা (হাজিরা/বেতন) উভয় স্থানেই থাকবেন
                </span>
              </label>
            </div>

            {/* Address */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                ঠিকানা
              </label>
              <input
                type="text"
                value={staffAddress}
                onChange={(e) => setStaffAddress(e.target.value)}
                placeholder="যেমন: চর শিমুল চূড়া"
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Reference */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                রেফারেন্স
              </label>
              <input
                type="text"
                value={staffReference}
                onChange={(e) => setStaffReference(e.target.value)}
                placeholder="যেমন: রসিদ নং / ফিল্ড রেফারেন্স"
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Avatar Photo Upload */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                ছবি (ডিভাইস থেকে আপলোড)
              </label>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0">
                  {staffAvatar ? (
                    <img src={staffAvatar} alt="Account Preview" className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <label className="flex-1 h-10 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all border border-slate-200 dark:border-slate-700">
                  <Upload className="w-4 h-4 text-[#E52E2E]" />
                  <span>{staffAvatar ? 'ছবি পরিবর্তন' : 'ছবি সিলেক্ট করুন'}</span>
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
              </div>
            </div>

            {/* Initial Due Amount (Optional — leave blank/0 to add member without money) */}
            {!editingStaff && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  কোম্পানি পাওনার পরিমাণ (৳) <span className="text-slate-400 font-semibold">(ঐচ্ছিক — টাকা না লিখেও সদস্য যোগ হবে)</span>
                </label>
                <input
                  type="text"
                  value={initialDue}
                  onChange={(e) => setInitialDue(e.target.value)}
                  placeholder="যেমন: ১০০০ (শুধু সদস্য যোগ করতে খালি রাখুন)"
                  className="w-full h-10 px-3 text-xs font-bold rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50/40 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            )}

            {/* Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                নোট / বিবরণ
              </label>
              <input
                type="text"
                value={staffNotes}
                onChange={(e) => setStaffNotes(e.target.value)}
                placeholder="যেমন: বকেয়া বিল বা মালামালের বিবরণ"
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>{editingStaff ? 'তথ্য আপডেট করুন' : 'সদস্য ও হিসাব সংরক্ষণ করুন'}</span>
            </button>

          </form>
        </div>
      )}

      {/* Dedicated Member-Wise Full Monthly History Modal */}
      {isHistoryOpen && (() => {
        const selectedHistoryStaff = historyStaffId
          ? accounts.find((a) => a.id === historyStaffId) || null
          : null;
        const qHist = historySearch.trim().toLowerCase();
        const historyAccountList = accounts.filter((a) => {
          if (!qHist) return true;
          return (
            (a.name || '').toLowerCase().includes(qHist) ||
            (a.phone || '').toLowerCase().includes(qHist) ||
            (a.role || '').toLowerCase().includes(qHist)
          );
        });

        const overallHistoryTotals = accounts.reduce(
          (acc, st) => {
            const m = getAccountMonthlyMetrics(st, historyMonth);
            acc.opening += m.openingBalance;
            acc.due += m.periodDue;
            acc.collected += m.periodCollected;
            acc.closing += m.closingDue;
            acc.txCount += m.transactions.length;
            return acc;
          },
          { opening: 0, due: 0, collected: 0, closing: 0, txCount: 0 }
        );

        const singleMetrics = selectedHistoryStaff
          ? getAccountMonthlyMetrics(selectedHistoryStaff, historyMonth)
          : null;
        const singleSortedTxs = singleMetrics ? getSortedTransactions(singleMetrics.transactions) : [];
        let histRunningBal = singleMetrics ? singleMetrics.openingBalance : 0;
        const singleRows = singleSortedTxs.map((tx) => {
          const amt = Number(tx.amount) || 0;
          histRunningBal = tx.type === 'due' ? histRunningBal + amt : histRunningBal - amt;
          return {
            tx,
            balanceAfter: Math.max(0, histRunningBal),
            rawBalanceAfter: histRunningBal
          };
        });

        return (
          <div className="print:hidden fixed inset-0 z-[55] bg-slate-100 dark:bg-slate-950 flex flex-col overflow-x-hidden select-none animate-in slide-in-from-bottom duration-200">
            {/* Sticky Top Bar */}
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-5 py-2.5 sm:py-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      if (selectedHistoryStaff) {
                        setHistoryStaffId('');
                      } else {
                        setIsHistoryOpen(false);
                      }
                    }}
                    className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center active:scale-95 transition-all shrink-0 cursor-pointer"
                    aria-label={isBn ? 'পিছনে যান' : 'Back'}
                  >
                    <ArrowLeft className="w-4.5 h-4.5 stroke-[2.2]" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                      {selectedHistoryStaff
                        ? `${selectedHistoryStaff.name} — ${isBn ? 'মাসিক হিস্টোরি' : 'Monthly History'}`
                        : isBn ? 'পুরো মাসের লেনদেন হিস্টোরি' : 'Full Monthly History'}
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium truncate">
                      {isBn
                        ? `${formatMonthLabelBn(historyMonth)} • আলাদা সদস্য ভিত্তিক সম্পূর্ণ লেনদেন খাতা`
                        : `${formatMonthLabelBn(historyMonth)} • Individual member monthly ledger`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedHistoryStaff ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePrintPDF(selectedHistoryStaff, historyMonth, 'history')}
                        className="h-9 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{isBn ? 'প্রিন্ট' : 'Print'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportStaffExcel(selectedHistoryStaff, historyMonth, 'history')}
                        className="h-9 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{isBn ? 'এক্সেল' : 'Excel'}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleExportOverallExcel(historyMonth, 'history')}
                        className="h-9 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{isBn ? 'এক্সেল' : 'Excel'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintPDF(null, historyMonth, 'history')}
                        className="h-9 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{isBn ? 'পিডিএফ' : 'PDF'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setHistoryStaffId('');
                      setIsHistoryOpen(false);
                    }}
                    className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                    aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-20">
              {/* Filter Bar: Month Picker + Individual Member Picker */}
              <div className="bg-white dark:bg-slate-900 p-3.5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isBn ? 'মাস নির্বাচন করুন' : 'Select Month'}
                  </label>
                  <select
                    value={historyMonth}
                    onChange={(e) => {
                      sounds.playTap();
                      setHistoryMonth(e.target.value);
                    }}
                    className="w-full h-10 px-3 text-xs font-bold rounded-2xl bg-amber-50/70 dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                  >
                    {availableMonths.map((ym) => (
                      <option key={ym} value={ym}>
                        {formatMonthLabelBn(ym)}
                        {ym === getCurrentYearMonth() ? (isBn ? ' (চলতি মাস)' : ' (Current)') : ''}
                      </option>
                    ))}
                    <option value="all">{isBn ? 'সকল মাস (সর্বমোট হিস্টোরি)' : 'All Time History'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isBn ? 'সদস্য নির্বাচন করুন (আলাদা হিসাব দেখতে)' : 'Select Member'}
                  </label>
                  <select
                    value={historyStaffId}
                    onChange={(e) => {
                      sounds.playTap();
                      setHistoryStaffId(e.target.value);
                    }}
                    className="w-full h-10 px-3 text-xs font-bold rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-rose-500 cursor-pointer"
                  >
                    <option value="">{isBn ? `সকল সদস্য তালিকা (${accounts.length} জন)` : `All Members (${accounts.length})`}</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedHistoryStaff && singleMetrics ? (
                /* INDIVIDUAL MEMBER FULL-MONTH HISTORY LEDGER */
                <div className="space-y-4">
                  {/* Profile + Quick Actions Strip */}
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-500 p-0.5 shrink-0">
                        <div className="w-full h-full rounded-[14px] bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
                          {selectedHistoryStaff.avatarUrl ? (
                            <img src={selectedHistoryStaff.avatarUrl} alt={selectedHistoryStaff.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-lg font-black text-rose-500">{selectedHistoryStaff.name.substring(0, 1)}</span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {selectedHistoryStaff.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate">
                          {selectedHistoryStaff.role} • {selectedHistoryStaff.phone || '-'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadDirectFile(selectedHistoryStaff, historyMonth, 'history')}
                        className="hidden sm:flex h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-blue-600" />
                        <span>{isBn ? 'ফাইল সেভ' : 'Save File'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryStaffId('')}
                        className="h-9 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold cursor-pointer"
                      >
                        {isBn ? 'সব সদস্য' : 'All Members'}
                      </button>
                    </div>
                  </div>

                  {/* 4 Summary Metrics for Selected Month */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-center">
                      <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{isBn ? 'পূর্বের জের' : 'Opening'}</p>
                      <p className="text-sm sm:text-base font-black text-amber-900 dark:text-amber-200 mt-0.5 tabular-nums">
                        {formatCurrency(singleMetrics.openingBalance, lang)}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-center">
                      <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">{isBn ? 'মাসের নতুন পাওনা' : 'Month Due'}</p>
                      <p className="text-sm sm:text-base font-black text-rose-700 dark:text-rose-300 mt-0.5 tabular-nums">
                        {formatCurrency(singleMetrics.periodDue, lang)}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-center">
                      <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">{isBn ? 'মাসের মোট জমা' : 'Month Paid'}</p>
                      <p className="text-sm sm:text-base font-black text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                        {formatCurrency(singleMetrics.periodCollected, lang)}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                      <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{isBn ? 'সমাপনী অবশিষ্ট' : 'Closing Due'}</p>
                      <p className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {formatCurrency(singleMetrics.closingDue, lang)}
                      </p>
                    </div>
                  </div>

                  {/* Full Chronological Month Ledger Table */}
                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        {isBn ? 'সম্পূর্ণ মাসের লেনদেন বিবরণী' : 'Full Monthly Ledger Entries'}
                      </h4>
                      <span className="text-[10px] font-bold text-slate-500">
                        {toBengaliNumber(singleRows.length + (singleMetrics.openingBalance > 0 ? 1 : 0))} টি এন্ট্রি
                      </span>
                    </div>

                    {singleRows.length === 0 && singleMetrics.openingBalance === 0 ? (
                      <div className="py-10 text-center bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                        <p className="text-xs text-slate-400 font-bold">
                          {isBn ? `${formatMonthLabelBn(historyMonth)} এ এই সদস্যের কোনো লেনদেন নেই` : 'No transactions found for this member in selected month'}
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">ক্রমিক</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">তারিখ</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">ইউজার</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">নাম / বিবরণ</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">ঠিকানা</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">টাকা</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">ধরণ</th>
                              <th className="p-2.5 border border-slate-200 dark:border-slate-700">অবশিষ্ট</th>
                            </tr>
                          </thead>
                          <tbody>
                            {singleMetrics.openingBalance > 0 && (
                              <tr className="bg-amber-50/90 dark:bg-amber-950/40 font-bold">
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700">১</td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                                  {historyMonth !== 'all' ? `${historyMonth}-01` : '-'}
                                </td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700">-</td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700 text-amber-900 dark:text-amber-200">
                                  পূর্ববর্তী মাসের জের / বকেয়া স্থানান্তর
                                </td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700">-</td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap tabular-nums">
                                  {formatCurrency(singleMetrics.openingBalance, lang)}
                                </td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700">
                                  <span className="px-1.5 py-0.5 rounded text-[9px] bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                                    জের
                                  </span>
                                </td>
                                <td className="p-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap tabular-nums">
                                  {formatCurrency(singleMetrics.openingBalance, lang)}
                                </td>
                              </tr>
                            )}

                            {singleRows.map(({ tx, balanceAfter, rawBalanceAfter }, idx) => {
                              const serialNo = idx + 1 + (singleMetrics.openingBalance > 0 ? 1 : 0);
                              const isSettlementMilestone =
                                Math.abs(rawBalanceAfter) <= 0.001 && idx < singleRows.length - 1;
                              return (
                                <React.Fragment key={tx.id}>
                                  <tr className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700 font-bold">
                                      {toBengaliNumber(serialNo)}
                                    </td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                                      {tx.date}
                                    </td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700">{tx.userName || '-'}</td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700 font-medium">
                                      {tx.customerName || tx.note || '-'}
                                      {tx.reference ? ` (${tx.reference})` : ''}
                                    </td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700">{tx.customerAddress || '-'}</td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700 font-bold whitespace-nowrap tabular-nums">
                                      {formatCurrency(tx.amount, lang)}
                                    </td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                          tx.type === 'due'
                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                                        }`}
                                      >
                                        {tx.type === 'due' ? 'পাওনা' : 'জমা'}
                                      </span>
                                    </td>
                                    <td className="p-2.5 border border-slate-200 dark:border-slate-700 font-black whitespace-nowrap tabular-nums">
                                      {formatCurrency(balanceAfter, lang)}
                                    </td>
                                  </tr>
                                  {isSettlementMilestone && (
                                    <tr className="bg-emerald-50/90 dark:bg-emerald-950/35">
                                      <td
                                        colSpan={8}
                                        className="p-2 text-center text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 border border-slate-200 dark:border-slate-700"
                                      >
                                        ✓ পূর্বের পাওনা সম্পূর্ণ পরিশোধিত (৳০) — এরপর থেকে নতুন হিসাবের শুরু
                                      </td>
                                    </tr>
                                  )}
                                </React.Fragment>
                              );
                            })}

                            <tr className="bg-slate-100 dark:bg-slate-800 font-black">
                              <td colSpan={5} className="p-2.5 border border-slate-200 dark:border-slate-700 text-right">
                                {isBn ? 'মাসিক সমাপনী অবশিষ্ট পাওনা =' : 'Closing Balance ='}
                              </td>
                              <td className="p-2.5 border border-slate-200 dark:border-slate-700 whitespace-nowrap tabular-nums">
                                {formatCurrency(singleMetrics.closingDue, lang)}
                              </td>
                              <td colSpan={2} className="p-2.5 border border-slate-200 dark:border-slate-700 text-center">
                                <span className={singleMetrics.closingDue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}>
                                  {singleMetrics.closingDue > 0 ? 'বকেয়া রয়েছে' : 'সম্পূর্ণ পরিশোধিত'}
                                </span>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* ALL MEMBERS MONTHLY SUMMARY DIRECTORY */
                <div className="space-y-4">
                  {/* Overall Full-Month Totals Strip */}
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                    <div className="p-3 rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/40">
                      <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 block">
                        {isBn ? 'মাসিক মোট পাওনা (জের সহ)' : 'Total Month Due'}
                      </span>
                      <p className="text-sm sm:text-lg font-black text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                        {formatCurrency(overallHistoryTotals.opening + overallHistoryTotals.due, lang)}
                      </p>
                    </div>
                    <div className="p-3 rounded-3xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/40">
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">
                        {isBn ? 'মাসিক মোট কালেকশন' : 'Total Month Paid'}
                      </span>
                      <p className="text-sm sm:text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                        {formatCurrency(overallHistoryTotals.collected, lang)}
                      </p>
                    </div>
                    <div className="p-3 rounded-3xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/40">
                      <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 block">
                        {isBn ? 'মাসিক সমাপনী পাওনা' : 'Closing Balance'}
                      </span>
                      <p className="text-sm sm:text-lg font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {formatCurrency(overallHistoryTotals.closing, lang)}
                      </p>
                    </div>
                  </div>

                  {/* Search Input */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder={isBn ? 'আলাদা সদস্য খুঁজতে নাম, নম্বর বা পদবী লিখুন...' : 'Search member by name, phone or role...'}
                      className="w-full h-11 pl-10 pr-9 text-xs rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                    />
                    {historySearch && (
                      <button
                        type="button"
                        onClick={() => setHistorySearch('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Individual Member Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {historyAccountList.map((acc) => {
                      const m = getAccountMonthlyMetrics(acc, historyMonth);
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => {
                            sounds.playTap();
                            setHistoryStaffId(acc.id);
                          }}
                          className="w-full text-left p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-700 shadow-2xs transition-all active:scale-[0.99] cursor-pointer space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-500 p-0.5 shrink-0">
                                <div className="w-full h-full rounded-[14px] bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center">
                                  {acc.avatarUrl ? (
                                    <img src={acc.avatarUrl} alt={acc.name} className="w-full h-full object-cover" />
                                  ) : (
                                    <span className="text-sm font-black text-rose-500">{acc.name.substring(0, 1)}</span>
                                  )}
                                </div>
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">{acc.name}</h4>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {acc.role} • {toBengaliNumber(m.transactions.length)} টি লেনদেন
                                </p>
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                          </div>

                          <div className="grid grid-cols-3 gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-center">
                            <div>
                              <p className="text-[10px] text-slate-400 font-medium">{isBn ? 'মাসিক পাওনা' : 'Month Due'}</p>
                              <p className="text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                                {formatCurrency(m.openingBalance + m.periodDue, lang)}
                              </p>
                            </div>
                            <div className="border-x border-slate-200 dark:border-slate-700">
                              <p className="text-[10px] text-slate-400 font-medium">{isBn ? 'মাসিক জমা' : 'Paid'}</p>
                              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {formatCurrency(m.periodCollected, lang)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-400 font-medium">{isBn ? 'অবশিষ্ট' : 'Balance'}</p>
                              <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                                {formatCurrency(m.closingDue, lang)}
                              </p>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Floating Toast Notification Popup Banner */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[120] bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-top duration-200">
          <CheckCircle2 className="w-4.5 h-4.5 text-emerald-400 shrink-0" />
          <span className="text-xs font-bold">{toastMessage}</span>
        </div>
      )}

      {/* Modal 4: Custom Delete Account / Clear Company Due Confirmation Popup */}
      {deletingStaff && (() => {
        const isProtectedTarget = isStaffOrLinkedOwnerAccount(deletingStaff);
        return (
          <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 select-none animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4 animate-in zoom-in-95 duration-200">
              
              <div className="w-14 h-14 rounded-full bg-rose-500/15 text-rose-600 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-7 h-7 stroke-[2.2]" />
              </div>

              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isProtectedTarget ? 'কোম্পানি পাওনা হিসাব মুছে ফেলার সম্মতি' : 'সদস্য হিসাব মুছে ফেলার সম্মতি'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 font-medium leading-relaxed">
                  আপনি কি <span className="font-bold text-rose-600 dark:text-rose-400">"{deletingStaff.name}"</span> ({deletingStaff.role}) এর{' '}
                  {isProtectedTarget
                    ? 'শুধুমাত্র কোম্পানি পাওনা ও কালেকশন লেনদেন খাতা মুছে ফেলতে চান?'
                    : 'সকল পাওনা, লেনদেন ও সদস্য হিসাবটি মুছে ফেলতে চান?'}
                </p>
              </div>

              {isProtectedTarget ? (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-2xl border border-amber-200/70 dark:border-amber-800/50 text-[11px] text-amber-800 dark:text-amber-200 font-bold text-left flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    স্টাফ ও মালিক সুরক্ষা: স্টাফের মূল প্রোফাইল (হাজিরা, বেতন, সাপোর্ট ও কুইক হিসাব) সম্পূর্ণ নিরাপদ থাকবে — শুধু এই পেইজের পাওনা হিসাব শূন্য (৳০) হবে এবং লেনদেন রিসাইকেল বিনে সংরক্ষিত থাকবে।
                  </span>
                </div>
              ) : (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 rounded-2xl border border-rose-200/60 dark:border-rose-900/40 text-[11px] text-rose-700 dark:text-rose-300 font-bold text-left flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>সতর্কতা: এটি রিসাইকেল বিনে স্থানান্তরিত হবে এবং মূল তালিকা থেকে সরে যাবে।</span>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeletingStaff(null)}
                  className="flex-1 h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-all active:scale-95"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteStaff}
                  className="flex-1 h-11 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isProtectedTarget ? 'হ্যাঁ, হিসাব মুছুন' : 'হ্যাঁ, ডিলিট করুন'}</span>
                </button>
              </div>

            </div>
          </div>
        );
      })()}

      {/* Modal 5: Custom Delete Transaction Confirmation Popup */}
      {deletingTx && (
        <div
          onClick={() => setDeletingTx(null)}
          className="fixed inset-0 z-[110] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 select-none animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4 animate-in zoom-in-95 duration-150"
          >
            
            <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/50 text-[#E52E2E] dark:text-rose-400 flex items-center justify-center mx-auto">
              <Trash2 className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                লেনদেন রসিদ মুছে ফেলবেন?
              </h3>
              <div className="mt-3 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-left">
                <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {deletingTx.note || 'লেনদেন রসিদ'}
                </p>
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                  ৳{deletingTx.amount}
                </p>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2.5 leading-relaxed">
                নিশ্চিত করলে এই লেনদেন রসিদটি রিসাইকেল বিনে পাঠানো হবে। প্রয়োজনে পরবর্তীতে পুনরুদ্ধার করা যাবে।
              </p>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTx}
                className="flex-1 min-h-[44px] rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-md shadow-rose-600/20 transition-all cursor-pointer"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>হ্যাঁ, মুছুন</span>
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
      {user?.role === 'admin' && (
        <StaffSheetSyncModal
          isOpen={isStaffSheetModalOpen}
          onClose={() => setIsStaffSheetModalOpen(false)}
          config={staffSheetCfg}
          staffAccounts={staffAccounts}
          isAdmin={user?.role === 'admin'}
          actorName={user?.name || 'admin'}
          onPulledFromSheet={(sheetStaff) => {
            if (!Array.isArray(sheetStaff) || sheetStaff.length === 0) return;
            const mergedMap = new Map<string, StaffAccount>();
            staffAccounts.forEach((acc) => {
              if (acc && acc.id) mergedMap.set(String(acc.id), acc);
            });
            sheetStaff.forEach((sAcc) => {
              const sid = String(sAcc.id);
              const existing = mergedMap.get(sid);
              if (!existing) {
                mergedMap.set(sid, sAcc);
              } else {
                const txMap = new Map<string, StaffTransaction>();
                (sAcc.transactions || []).forEach((t) => { if (t?.id) txMap.set(String(t.id), t); });
                (existing.transactions || []).forEach((t) => { if (t?.id) txMap.set(String(t.id), t); });
                const mergedTxs = Array.from(txMap.values()).sort((a, b) => (Number(b.created) || 0) - (Number(a.created) || 0));
                const totalDue = mergedTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (Number(t.amount) || 0), 0);
                const totalCollected = mergedTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (Number(t.amount) || 0), 0);
                mergedMap.set(sid, {
                  ...sAcc,
                  ...existing,
                  avatarUrl: existing.avatarUrl || sAcc.avatarUrl || '',
                  transactions: mergedTxs,
                  totalDue: mergedTxs.length > 0 ? totalDue : existing.totalDue,
                  totalCollected: mergedTxs.length > 0 ? totalCollected : existing.totalCollected,
                  remainingDue: mergedTxs.length > 0 ? totalDue - totalCollected : existing.remainingDue
                });
              }
            });
            onSaveStaffAccounts(Array.from(mergedMap.values()));
          }}
        />
      )}
    </>
  );
};
