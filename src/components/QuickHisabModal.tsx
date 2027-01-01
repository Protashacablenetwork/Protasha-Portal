import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  ArrowLeft, 
  TrendingUp, 
  TrendingDown, 
  Users, 
  PieChart, 
  RefreshCw,
  DollarSign,
  ShieldCheck,
  Calculator,
  Edit2,
  Trash2,
  Plus,
  Camera,
  Check,
  X,
  RotateCcw,
  Sparkles,
  Search,
  Printer,
  Wallet,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Calendar,
  Phone,
  MapPin,
  FileText,
  ChevronRight
} from 'lucide-react';
import { Language, StaffAccount, StaffAttendanceRecord, UserSession, QuickHisabOwner } from '../types';
import { initialQuickHisabOwners } from '../data/initialData';
import { formatCurrency, formatSignedCurrency, formatPercentage, getLocalYearMonth, toBengaliNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { compressImageFile } from '../utils/imageStorage';
import confetti from 'canvas-confetti';
import { isIncomeTransaction, isExpenseTransaction, parseNumber, getTransactionMonth, getMonthBengaliName, getNextMonthKey } from '../portals/ayByay/data/categories';
import { db, staffDb, safeSetDoc, safeDeleteDoc, handleFirestoreError, OperationType } from '../utils/firebase';
import { collection, doc, getDoc, getDocs, onSnapshot } from 'firebase/firestore';
import { safeStorage } from '../utils/safeStorage';
import { useSubViewBack } from '../utils/useSubViewBack';
import { showConfirm, showToast } from '../utils/uiFeedback';
import { computeOwnersDividendLedger } from '../utils/ownerDueSync';
import { archiveToRecycleBin } from '../utils/recycleBin';
import { getCashReserveTxId, syncCashReserveToAyByay } from '../utils/cashReserveSync';
import { OwnerDetailView } from './OwnerDetailView';
import { QuickHisabReceiptModal } from './QuickHisabReceiptModal';
import {
  canModifyOwnedRecord,
  getActorStamp,
  hasSubAdminPermission,
  isSubAdmin as checkIsSubAdmin
} from '../utils/permissions';
import {
  fetchAyByayTransactionsFromSheet,
  isTxSheetFirstReadActive,
  loadCachedSheetTransactions
} from '../utils/ayByaySheetSync';

interface QuickHisabModalProps {
  isOpen: boolean;
  lang: Language;
  user: UserSession | null;
  staffAccounts: StaffAccount[];
  onSaveStaffAccounts?: (updated: StaffAccount[]) => void;
  quickHisabOwners?: QuickHisabOwner[];
  onSaveOwners?: (updated: QuickHisabOwner[]) => void;
  attendanceRecords?: StaffAttendanceRecord[];
  onClose: () => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

interface SummaryData {
  totalIncome: number;
  totalExpense: number;
  staffSalary: number;
  otherExpense: number;
  netProfit: number;
  incomeCount?: number;
  expenseCount?: number;
  source?: 'ayByay' | 'cached' | 'manual';
}

interface CashReserveEntry {
  amount: number;
  note?: string;
  updatedBy?: string;
  updatedAt: string;
}

// Fallback baseline summary
const DEFAULT_SUMMARY: SummaryData = {
  totalIncome: 0,
  totalExpense: 0,
  staffSalary: 0,
  otherExpense: 0,
  netProfit: 0,
  incomeCount: 0,
  expenseCount: 0,
  source: 'ayByay'
};

export const QuickHisabModal: React.FC<QuickHisabModalProps> = ({
  isOpen,
  lang,
  user,
  staffAccounts,
  onSaveStaffAccounts,
  quickHisabOwners: propOwners,
  onSaveOwners,
  attendanceRecords = [],
  onClose,
  onSubViewChange
}) => {
  const isBn = lang === 'bn';
  const isAdmin = user?.role === 'admin';
  const isSubAdmin = checkIsSubAdmin(user);
  const canAddOwner = isAdmin || (isSubAdmin && hasSubAdminPermission(user, 'quickHisab'));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isOpen || !isSubAdmin) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [isOpen, isSubAdmin]);

  const canEditThisOwner = useCallback(
    (owner: QuickHisabOwner | null | undefined) => {
      if (!owner) return false;
      if (isAdmin) return true;
      return canModifyOwnedRecord(owner, user, 'quickHisab', nowMs).allowed;
    },
    [isAdmin, user, nowMs]
  );

  // Month selection (defaults strictly to actual local current month, e.g., 2026-12)
  const currentMonthKey = getLocalYearMonth();
  const [isLiveAyByaySynced, setIsLiveAyByaySynced] = useState(true);

  // Real-time cached Ay-Byay data state
  const [ayByayTxns, setAyByayTxns] = useState<any[]>(() => {
    try {
      const raw = safeStorage.getItem('isp_cache_txns');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [ayByaySalaries, setAyByaySalaries] = useState<any[]>(() => {
    try {
      const raw = safeStorage.getItem('isp_cache_salaries');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [manualMonthlyRecords, setManualMonthlyRecords] = useState<Record<string, SummaryData>>({});

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    set.add(currentMonthKey);

    const prevDate = new Date();
    prevDate.setDate(1);
    prevDate.setMonth(prevDate.getMonth() - 1);
    set.add(getLocalYearMonth(prevDate));

    (ayByayTxns || []).forEach(t => {
      if (t && t.date && t.date.length >= 7) {
        const ym = getTransactionMonth(t.date);
        if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
      }
    });
    (ayByaySalaries || []).forEach(s => {
      if (s && s.month && s.month.length >= 7) {
        const ym = s.month.substring(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
      }
    });
    Object.keys(manualMonthlyRecords || {}).forEach(ym => {
      if (/^\d{4}-\d{2}$/.test(ym)) set.add(ym);
    });
    return Array.from(set).sort().reverse();
  }, [ayByayTxns, ayByaySalaries, manualMonthlyRecords, currentMonthKey]);

  const runningMonthKey = currentMonthKey;
  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthKey);

  // Auto-select current running month when modal opens
  useEffect(() => {
    if (isOpen) {
      setSelectedMonth(getLocalYearMonth());
    }
  }, [isOpen]);

  // Calculate live metrics for any month strictly from Ay-Byay transactions & salaries
  const calculateMonthStats = useCallback((monthKey: string, txList: any[], salList: any[], manualMap?: Record<string, SummaryData>): SummaryData => {
    let inc = 0;
    let nonSalExp = 0;
    let salExpInTx = 0;
    let incCount = 0;
    let expCount = 0;
    let hasTxn = false;

    const isSalaryTx = (t: any) =>
      (t.id && String(t.id).startsWith('tx-sal-')) ||
      t.category === 'বেতন (Salary)' ||
      (typeof t.description === 'string' && (t.description.includes('স্টাফ বেতন') || t.description.includes('বেতন')));

    (txList || []).forEach((t: any) => {
      if (!t || t.isDeleted) return;
      const d = t.date || t.createdAt;
      if (!d || typeof d !== 'string') return;
      if (getTransactionMonth(d) === monthKey) {
        hasTxn = true;
        const amt = parseNumber(t.amount);
        if (isIncomeTransaction(t)) {
          inc += amt;
          incCount++;
        } else {
          if (isSalaryTx(t)) {
            salExpInTx += amt;
          } else {
            nonSalExp += amt;
          }
          expCount++;
        }
      }
    });

    // Salaries recorded in ay_byay_salaries collection for this month
    const salFromList = (Array.isArray(salList) ? salList : [])
      .filter((s: any) => s && s.month === monthKey && s.paymentStatus === 'paid')
      .reduce((acc: number, s: any) => acc + (Number(s.netSalary) || 0), 0);

    // Accurately account for staff salary without double counting
    const effectiveSalary = Math.max(salExpInTx, salFromList);
    const totalExp = nonSalExp + effectiveSalary;
    const net = inc - totalExp;

    if (hasTxn || salFromList > 0 || salExpInTx > 0) {
      return {
        totalIncome: inc,
        totalExpense: totalExp,
        staffSalary: effectiveSalary,
        otherExpense: nonSalExp,
        netProfit: net,
        incomeCount: incCount,
        expenseCount: expCount,
        source: 'ayByay'
      };
    }

    // Cloud manual/archived month record fallback
    if (manualMap && manualMap[monthKey]) {
      return { ...manualMap[monthKey], source: 'manual' };
    }

    // Local cached summary fallback
    try {
      const saved = safeStorage.getItem('protyasha_cached_summary');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.totalIncome === 'number' && monthKey === currentMonthKey) {
          return parsed;
        }
      }
    } catch {}

    return DEFAULT_SUMMARY;
  }, [currentMonthKey]);

  // 1. Reliable instant Summary state initialized from current live data
  const [summary, setSummary] = useState<SummaryData>(() => {
    try {
      const rawTxns = safeStorage.getItem('isp_cache_txns');
      const rawSal = safeStorage.getItem('isp_cache_salaries');
      const tx = rawTxns ? JSON.parse(rawTxns) : [];
      const sa = rawSal ? JSON.parse(rawSal) : [];
      return calculateMonthStats(currentMonthKey, tx, sa);
    } catch {
      return DEFAULT_SUMMARY;
    }
  });

  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // 2. Owners state (Synced with props, safeStorage, and defaults)
  const [owners, setOwners] = useState<QuickHisabOwner[]>(() => {
    if (propOwners && Array.isArray(propOwners) && propOwners.length > 0) {
      return propOwners;
    }
    const saved = safeStorage.getItem('protyasha_quick_hisab_owners');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      } catch {}
    }
    return initialQuickHisabOwners;
  });

  // Keep internal owners synced if prop changes from outside
  useEffect(() => {
    if (propOwners && Array.isArray(propOwners) && propOwners.length > 0) {
      setOwners(propOwners);
    }
  }, [propOwners]);

  // Admin Modal: Add or Edit Owner
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingOwner, setEditingOwner] = useState<QuickHisabOwner | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formShareUnits, setFormShareUnits] = useState<number>(1.0);
  const [formAvatarUrl, setFormAvatarUrl] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Quick avatar upload directly from card
  const [quickUploadOwnerId, setQuickUploadOwnerId] = useState<string | number | null>(null);
  const quickFileInputRef = useRef<HTMLInputElement>(null);

  // Admin Financial Editor State (Only for Admin)
  const [isFinEditorOpen, setIsFinEditorOpen] = useState(false);
  const [editIncome, setEditIncome] = useState(String(summary.totalIncome));
  const [editExpense, setEditExpense] = useState(String(summary.totalExpense));
  const [editStaffSalary, setEditStaffSalary] = useState(String(summary.staffSalary));
  const [isSavingFin, setIsSavingFin] = useState(false);

  // Selected Owner for dedicated detail page
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);

  // Admin Cash Reserve State (Per-Month)
  const [monthlyCashReserves, setMonthlyCashReserves] = useState<Record<string, CashReserveEntry>>(() => {
    try {
      const raw = safeStorage.getItem('protyasha_quick_hisab_cash_reserves');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [isReserveEditorOpen, setIsReserveEditorOpen] = useState(false);
  const [reserveAmountInput, setReserveAmountInput] = useState('0');
  const [reserveNoteInput, setReserveNoteInput] = useState('');
  const [isSavingReserve, setIsSavingReserve] = useState(false);

  // Receipt Modal State (Individual Owner or All-Owners Master 12.5-Share Sheet)
  const [receiptState, setReceiptState] = useState<{
    isOpen: boolean;
    mode: 'owner' | 'master';
    ownerId?: string;
  }>({ isOpen: false, mode: 'master' });

  useSubViewBack(
    isOpen,
    (isEditorOpen ? 1 : 0) + (isFinEditorOpen ? 1 : 0) + (selectedOwnerId ? 1 : 0) + (receiptState.isOpen ? 1 : 0),
    () => {
      if (receiptState.isOpen) {
        setReceiptState(prev => ({ ...prev, isOpen: false }));
      } else if (isFinEditorOpen) {
        setIsFinEditorOpen(false);
      } else if (isEditorOpen) {
        setIsEditorOpen(false);
        setEditingOwner(null);
      } else if (selectedOwnerId) {
        setSelectedOwnerId(null);
      }
    },
    onSubViewChange,
    'quickHisab'
  );

  // Keep cash reserve input synced when month switches or editor opens
  useEffect(() => {
    const entry = monthlyCashReserves[selectedMonth];
    setReserveAmountInput(String(Math.max(0, Number(entry?.amount) || 0)));
    setReserveNoteInput(entry?.note || '');
  }, [selectedMonth, monthlyCashReserves]);

  const handleOpenReserveEditor = () => {
    if (!isAdmin) return;
    sounds.playTap();
    const entry = monthlyCashReserves[selectedMonth];
    setReserveAmountInput(String(Math.max(0, Number(entry?.amount) || 0)));
    setReserveNoteInput(entry?.note || '');
    setIsReserveEditorOpen(prev => !prev);
  };

  const handleSaveCashReserve = async (customAmount?: number, customNote?: string) => {
    if (!isAdmin) return;
    const rawVal = customAmount !== undefined ? customAmount : Number(reserveAmountInput);
    const sanitizedAmount = Math.max(0, Math.round(Number.isFinite(rawVal) ? rawVal : 0));
    const currentNetProfit = Math.max(0, summary.netProfit || 0);
    const boundedAmount = currentNetProfit > 0 ? Math.min(currentNetProfit, sanitizedAmount) : sanitizedAmount;
    const noteText = (customNote !== undefined ? customNote : reserveNoteInput).trim();
    const nextMonthKey = getNextMonthKey(selectedMonth);
    const nextMonthBn = getMonthBengaliName(nextMonthKey);

    setIsSavingReserve(true);
    const entry: CashReserveEntry = {
      amount: boundedAmount,
      note: noteText,
      updatedBy: user?.name || (isBn ? 'এডমিন' : 'Admin'),
      updatedAt: new Date().toISOString()
    };

    const nextMap: Record<string, CashReserveEntry> = {
      ...monthlyCashReserves,
      [selectedMonth]: entry
    };

    setMonthlyCashReserves(nextMap);
    setReserveAmountInput(String(boundedAmount));
    try {
      safeStorage.setItem('protyasha_quick_hisab_cash_reserves', JSON.stringify(nextMap));
    } catch {}

    const reserveTxId = getCashReserveTxId(selectedMonth);
    const existingTx = ayByayTxns.find((t: any) => t && t.id === reserveTxId) || null;

    try {
      const docRef = doc(db, 'settings', 'quick_hisab_summary');
      const snap = await getDoc(docRef);
      const existingData = snap.exists() ? snap.data() : {};
      const mergedReserves = { ...(existingData.monthlyCashReserves || {}), [selectedMonth]: entry };

      await safeSetDoc(docRef, {
        monthlyRecords: existingData.monthlyRecords || manualMonthlyRecords || {},
        quickHisabSummary: existingData.quickHisabSummary || summary,
        monthlyCashReserves: mergedReserves,
        updatedAt: new Date().toISOString()
      });

      const syncResult = await syncCashReserveToAyByay({
        sourceMonthKey: selectedMonth,
        entry,
        existingTx,
        actorGmail: user?.gmail || null,
        clearDismissed: true
      });

      if (syncResult.action === 'upserted' && syncResult.transaction) {
        const syncedTx = syncResult.transaction;
        setAyByayTxns(prev => [syncedTx, ...prev.filter((t: any) => t && t.id !== reserveTxId)]);
      } else if (syncResult.action === 'deleted') {
        setAyByayTxns(prev => prev.filter((t: any) => t && t.id !== reserveTxId));
      }

      showToast(
        isBn
          ? boundedAmount > 0
            ? `ক্যাশ রিজার্ভ ${formatCurrency(boundedAmount, lang)} সংরক্ষিত — ${nextMonthBn} মাসে আয়-ব্যয় পোর্টালে আয় হিসাবে এন্ট্রি হয়েছে`
            : `ক্যাশ রিজার্ভ শূন্য করা হয়েছে — সম্পূর্ণ লাভ বণ্টিত ও ${nextMonthBn} মাসের রিজার্ভ আয় বাতিল হয়েছে`
          : boundedAmount > 0
          ? `Cash reserve saved & added as ${nextMonthKey} income in Ay-Byay`
          : 'Cash reserve cleared',
        'success'
      );
      sounds.playSuccess();
      setIsReserveEditorOpen(false);
    } catch (e) {
      console.warn('Could not save cash reserve to Firestore:', e);
      try {
        const offlineSync = await syncCashReserveToAyByay({
          sourceMonthKey: selectedMonth,
          entry,
          existingTx,
          actorGmail: user?.gmail || null,
          clearDismissed: true
        });
        if (offlineSync.action === 'upserted' && offlineSync.transaction) {
          const syncedTx = offlineSync.transaction;
          setAyByayTxns(prev => [syncedTx, ...prev.filter((t: any) => t && t.id !== reserveTxId)]);
        } else if (offlineSync.action === 'deleted') {
          setAyByayTxns(prev => prev.filter((t: any) => t && t.id !== reserveTxId));
        }
      } catch {}
      showToast(isBn ? 'লোকালি সেভ হয়েছে (অফলাইন)' : 'Saved locally', 'info');
    } finally {
      setIsSavingReserve(false);
    }
  };

  const handleOpenFinEditor = () => {
    if (!isAdmin) return;
    sounds.playTap();
    setEditIncome(String(summary.totalIncome));
    setEditExpense(String(summary.totalExpense));
    setEditStaffSalary(String(summary.staffSalary));
    setIsFinEditorOpen(true);
  };

  const handleSaveFinSummary = async () => {
    if (!isAdmin) return;
    setIsSavingFin(true);
    const inc = Number(editIncome) || 0;
    const exp = Number(editExpense) || 0;
    const sal = Number(editStaffSalary) || 0;
    const oth = Math.max(0, exp - sal);
    const net = inc - exp;

    const updatedSummary: SummaryData & { lastUpdated: string } = {
      totalIncome: inc,
      totalExpense: exp,
      staffSalary: sal,
      otherExpense: oth,
      netProfit: net,
      source: 'manual',
      lastUpdated: new Date().toISOString()
    };

    setSummary(updatedSummary);
    setManualMonthlyRecords(prev => ({ ...prev, [selectedMonth]: updatedSummary }));
    try {
      safeStorage.setItem('protyasha_cached_summary', JSON.stringify(updatedSummary));
    } catch {}

    try {
      const docRef = doc(db, 'settings', 'quick_hisab_summary');
      const snap = await getDoc(docRef);
      const existingData = snap.exists() ? snap.data() : {};
      const monthlyRecords = { ...(existingData.monthlyRecords || {}), [selectedMonth]: updatedSummary };

      await safeSetDoc(docRef, {
        monthlyRecords,
        quickHisabSummary: selectedMonth === currentMonthKey ? updatedSummary : (existingData.quickHisabSummary || updatedSummary),
        monthlyCashReserves: existingData.monthlyCashReserves || monthlyCashReserves || {},
        updatedAt: new Date().toISOString()
      });
    } catch (e) {
      console.warn('Could not save summary to Firestore:', e);
    } finally {
      setIsSavingFin(false);
      setIsFinEditorOpen(false);
      sounds.playSuccess();
    }
  };

  const [cloudSyncFlags, setCloudSyncFlags] = useState<{ txns: boolean; summary: boolean }>({
    txns: false,
    summary: false
  });
  const syncedReserveSigRef = useRef<Record<string, string>>({});

  // Real-Time onSnapshot subscriptions for Ay-Byay & Quick Hisab Firestore collections
  useEffect(() => {
    if (!isOpen) {
      setCloudSyncFlags({ txns: false, summary: false });
      return;
    }

    let active = true;
    let unsubTxns: (() => void) | null = null;
    let unsubSals: (() => void) | null = null;
    let unsubSummary: (() => void) | null = null;

    if (isTxSheetFirstReadActive()) {
      const cached = loadCachedSheetTransactions().filter((t: any) => t && t.id && !t.isDeleted);
      if (cached.length > 0) {
        setAyByayTxns(cached);
        try { safeStorage.setItem('isp_cache_txns', JSON.stringify(cached)); } catch {}
      }
      setCloudSyncFlags(prev => (prev.txns ? prev : { ...prev, txns: true }));
      void fetchAyByayTransactionsFromSheet()
        .then((res) => {
          if (!active || !res.ok) return;
          const sheetTx = res.transactions.filter((t: any) => t && t.id && !t.isDeleted);
          setAyByayTxns(sheetTx);
          try { safeStorage.setItem('isp_cache_txns', JSON.stringify(sheetTx)); } catch {}
        })
        .catch(() => {});
    } else {
      try {
        const qTxns = collection(staffDb, 'ay_byay_transactions');
        unsubTxns = onSnapshot(qTxns, (snapshot) => {
          const cloudTx: any[] = [];
          snapshot.forEach(docSnap => {
            const t = docSnap.data();
            if (t && (t.id || docSnap.id) && !t.isDeleted) {
              cloudTx.push({ ...t, id: t.id || docSnap.id });
            }
          });
          setAyByayTxns(cloudTx);
          try { safeStorage.setItem('isp_cache_txns', JSON.stringify(cloudTx)); } catch {}
          setCloudSyncFlags(prev => (prev.txns ? prev : { ...prev, txns: true }));
        }, (err) => {
          handleFirestoreError(err, OperationType.LIST, 'ay_byay_transactions');
        });
      } catch (e) {
        console.warn('Realtime transactions subscription error:', e);
      }
    }

    try {
      const qSals = collection(staffDb, 'ay_byay_salaries');
      unsubSals = onSnapshot(qSals, (snapshot) => {
        const cloudSals: any[] = [];
        snapshot.forEach(docSnap => {
          const s = docSnap.data();
          if (s) cloudSals.push(s);
        });
        setAyByaySalaries(cloudSals);
        try { safeStorage.setItem('isp_cache_salaries', JSON.stringify(cloudSals)); } catch {}
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ay_byay_salaries');
      });
    } catch (e) {
      console.warn('Realtime ay_byay_salaries subscription error:', e);
    }

    try {
      unsubSummary = onSnapshot(doc(db, 'settings', 'quick_hisab_summary'), (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data?.monthlyRecords && typeof data.monthlyRecords === 'object') {
            setManualMonthlyRecords(data.monthlyRecords);
          }
          if (data?.monthlyCashReserves && typeof data.monthlyCashReserves === 'object') {
            setMonthlyCashReserves(data.monthlyCashReserves);
            try {
              safeStorage.setItem('protyasha_quick_hisab_cash_reserves', JSON.stringify(data.monthlyCashReserves));
            } catch {}
          }
        }
        setCloudSyncFlags(prev => (prev.summary ? prev : { ...prev, summary: true }));
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/quick_hisab_summary');
      });
    } catch (e) {
      console.warn('Realtime quick_hisab_summary subscription error:', e);
    }

    return () => {
      active = false;
      if (unsubTxns) unsubTxns();
      if (unsubSals) unsubSals();
      if (unsubSummary) unsubSummary();
    };
  }, [isOpen]);

  // Reconcile any existing monthlyCashReserves into next-month Ay-Byay income once both snapshots load
  useEffect(() => {
    if (!isOpen || !isAdmin || !cloudSyncFlags.txns || !cloudSyncFlags.summary) return;
    let cancelled = false;

    const reconcileReserves = async () => {
      for (const [sourceMonth, entry] of Object.entries(monthlyCashReserves || {})) {
        if (cancelled || !/^\d{4}-\d{2}$/.test(sourceMonth)) continue;
        const amt = Math.max(0, Math.round(Number(entry?.amount) || 0));
        const txId = getCashReserveTxId(sourceMonth);
        const existingTx = ayByayTxns.find((t: any) => t && t.id === txId) || null;
        const sig = `${amt}|${entry?.updatedAt || ''}|${existingTx ? Math.round(Number(existingTx.amount) || 0) : 'none'}`;
        if (syncedReserveSigRef.current[sourceMonth] === sig) continue;
        syncedReserveSigRef.current[sourceMonth] = sig;

        if (amt > 0) {
          const needsSync =
            !existingTx ||
            Math.round(Number(existingTx.amount) || 0) !== amt ||
            getTransactionMonth(existingTx.date) !== getNextMonthKey(sourceMonth);
          if (needsSync) {
            await syncCashReserveToAyByay({
              sourceMonthKey: sourceMonth,
              entry: { ...entry, amount: amt },
              existingTx,
              actorGmail: user?.gmail || null,
              clearDismissed: false
            }).catch(() => {});
          }
        } else if (existingTx) {
          await syncCashReserveToAyByay({
            sourceMonthKey: sourceMonth,
            entry: { ...entry, amount: 0 },
            existingTx,
            actorGmail: user?.gmail || null,
            clearDismissed: false
          }).catch(() => {});
        }
      }
    };

    void reconcileReserves();
    return () => {
      cancelled = true;
    };
  }, [isOpen, isAdmin, cloudSyncFlags.txns, cloudSyncFlags.summary, monthlyCashReserves, ayByayTxns, user?.gmail]);

  // Dedicated real-time listener for Quick Hisab Owners collection
  useEffect(() => {
    if (!isOpen) return;

    let unsub: (() => void) | null = null;
    try {
      const q = collection(db, 'quick_hisab_owners');
      unsub = onSnapshot(q, (snapshot) => {
        const cloudOwners: QuickHisabOwner[] = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data() as QuickHisabOwner;
          if (data && data.name) {
            cloudOwners.push({ ...data, id: String(data.id || docSnap.id) });
          }
        });
        if (!snapshot.empty || owners.length === 0) {
          setOwners(cloudOwners);
          try {
            safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(cloudOwners));
          } catch {}
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'quick_hisab_owners');
      });
    } catch (e) {
      console.warn('Realtime quick_hisab_owners subscription error:', e);
    }

    return () => {
      if (unsub) unsub();
    };
  }, [isOpen]);

  // Recalculate summary in real-time whenever selectedMonth, ayByayTxns, ayByaySalaries, or manualMonthlyRecords change
  useEffect(() => {
    const updated = calculateMonthStats(selectedMonth, ayByayTxns, ayByaySalaries, manualMonthlyRecords);
    setSummary(updated);
    setIsLiveAyByaySynced(true);
    if (selectedMonth === currentMonthKey) {
      try {
        safeStorage.setItem('protyasha_cached_summary', JSON.stringify(updated));
      } catch {}
    }
  }, [selectedMonth, ayByayTxns, ayByaySalaries, manualMonthlyRecords, calculateMonthStats, currentMonthKey]);

  // Live in-app & cross-tab events listener (dispatched upon adding/editing/deleting transactions in Ay-Byay)
  useEffect(() => {
    const handleAyByayDataChanged = () => {
      try {
        const rawTxns = safeStorage.getItem('isp_cache_txns');
        const rawSals = safeStorage.getItem('isp_cache_salaries');
        const txns = rawTxns ? JSON.parse(rawTxns) : [];
        const sals = rawSals ? JSON.parse(rawSals) : [];
        if (Array.isArray(txns) && txns.length > 0) setAyByayTxns(txns);
        if (Array.isArray(sals)) setAyByaySalaries(sals);
      } catch {}
    };

    window.addEventListener('aybyay-data-changed', handleAyByayDataChanged);
    window.addEventListener('storage', handleAyByayDataChanged);
    return () => {
      window.removeEventListener('aybyay-data-changed', handleAyByayDataChanged);
      window.removeEventListener('storage', handleAyByayDataChanged);
    };
  }, []);

  // Manual Refresh handler (forces fresh getDocs pull from cloud)
  const fetchSummary = async (monthKey: string = selectedMonth) => {
    setLoading(true);
    try {
      const cloudTx: any[] = [];
      if (isTxSheetFirstReadActive()) {
        const sheetRes = await fetchAyByayTransactionsFromSheet();
        if (sheetRes.ok) {
          sheetRes.transactions.forEach((t: any) => {
            if (t && t.id && !t.isDeleted) cloudTx.push(t);
          });
        } else {
          loadCachedSheetTransactions().forEach((t: any) => {
            if (t && t.id && !t.isDeleted) cloudTx.push(t);
          });
        }
      } else {
        const qTxns = collection(staffDb, 'ay_byay_transactions');
        const snapTxns = await getDocs(qTxns);
        snapTxns.forEach(docSnap => {
          const t = docSnap.data();
          if (t && (t.id || docSnap.id) && !t.isDeleted) cloudTx.push({ ...t, id: t.id || docSnap.id });
        });
      }
      if (cloudTx.length > 0) {
        setAyByayTxns(cloudTx);
        try { safeStorage.setItem('isp_cache_txns', JSON.stringify(cloudTx)); } catch {}
      }

      const qSals = collection(staffDb, 'ay_byay_salaries');
      const snapSals = await getDocs(qSals);
      const cloudSals: any[] = [];
      snapSals.forEach(docSnap => {
        const s = docSnap.data();
        if (s) cloudSals.push(s);
      });
      if (cloudSals.length > 0) {
        setAyByaySalaries(cloudSals);
        try { safeStorage.setItem('isp_cache_salaries', JSON.stringify(cloudSals)); } catch {}
      }

      const freshTxns = cloudTx.length > 0 ? cloudTx : ayByayTxns;
      const freshSals = cloudSals.length > 0 ? cloudSals : ayByaySalaries;
      const computed = calculateMonthStats(monthKey, freshTxns, freshSals);
      setSummary(computed);
      setIsLiveAyByaySynced(true);
      sounds.playSuccess();
    } catch (error) {
      console.warn('Manual refresh warning:', error);
    } finally {
      setLoading(false);
    }
  };

  // Persist owners changes
  const saveUpdatedOwners = (newOwners: QuickHisabOwner[]) => {
    const prevById = new Map(owners.map(o => [String(o.id), o]));
    const nextIds = new Set(newOwners.map(o => String(o.id)));

    setOwners(newOwners);
    try {
      safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(newOwners));
    } catch {}

    // Save only added/changed owner documents that the current user is allowed to write
    newOwners.forEach(o => {
      const prev = prevById.get(String(o.id));
      const changed = !prev || JSON.stringify(prev) !== JSON.stringify(o);
      const allowed = prev ? canEditThisOwner(prev) : canAddOwner;
      if (changed && allowed) {
        safeSetDoc(doc(db, 'quick_hisab_owners', String(o.id)), {
          ...o,
          id: String(o.id)
        }).catch(() => {});
      }
    });

    // Delete any removed owners that the user is allowed to remove
    prevById.forEach((prevOwner, id) => {
      if (!nextIds.has(id) && canEditThisOwner(prevOwner)) {
        safeDeleteDoc(doc(db, 'quick_hisab_owners', id)).catch(() => {});
      }
    });

    if (isAdmin) {
      safeSetDoc(doc(db, 'settings', 'owners_meta'), {
        initialized: true,
        updatedAt: new Date().toISOString()
      }).catch(() => {});
    }

    if (onSaveOwners) {
      onSaveOwners(newOwners);
    }
  };

  // Open editor for adding new owner
  const handleOpenAddOwner = () => {
    if (!canAddOwner) return;
    sounds.playTap();
    setEditingOwner(null);
    setFormName(isBn ? `মালিক ${owners.length + 1}` : `Owner ${owners.length + 1}`);
    setFormPhone('');
    setFormAddress('');
    setFormNotes('');
    setFormShareUnits(1.0);
    setFormAvatarUrl('');
    setIsEditorOpen(true);
  };

  // Open editor for editing existing owner
  const handleOpenEditOwner = (owner: QuickHisabOwner) => {
    if (!canEditThisOwner(owner)) return;
    sounds.playTap();
    setEditingOwner(owner);
    setFormName(owner.name);
    setFormPhone(owner.phone || '');
    setFormAddress(owner.address || '');
    setFormNotes(owner.notes || '');
    setFormShareUnits(owner.shareUnits);
    setFormAvatarUrl(owner.avatarUrl || '');
    setIsEditorOpen(true);
  };

  // Save Add/Edit
  const handleSaveOwnerForm = () => {
    if (editingOwner) {
      if (!canEditThisOwner(editingOwner)) return;
    } else if (!canAddOwner) {
      return;
    }
    const cleanName = formName.trim();
    if (!cleanName) return;

    sounds.playSuccess();
    const nowIso = new Date().toISOString();
    let updated: QuickHisabOwner[];

    if (editingOwner) {
      // Edit (preserve original recordedBy & createdAt)
      updated = owners.map(o => {
        if (o.id === editingOwner.id) {
          return {
            ...o,
            name: cleanName,
            phone: formPhone.trim(),
            address: formAddress.trim(),
            notes: formNotes.trim(),
            shareUnits: formShareUnits,
            avatarUrl: formAvatarUrl,
            isHalf: formShareUnits === 0.5,
            createdAt: o.createdAt || nowIso,
            updatedAt: nowIso
          };
        }
        return o;
      });
    } else {
      // Add
      const newOwner: QuickHisabOwner = {
        id: `owner-${Date.now()}`,
        name: cleanName,
        phone: formPhone.trim(),
        address: formAddress.trim(),
        notes: formNotes.trim(),
        shareUnits: formShareUnits,
        avatarUrl: formAvatarUrl,
        isHalf: formShareUnits === 0.5,
        recordedBy: getActorStamp(user),
        createdAt: nowIso,
        updatedAt: nowIso
      };
      updated = [...owners, newOwner];
    }

    saveUpdatedOwners(updated);
    setIsEditorOpen(false);
  };

  // Delete owner (archives to Recycle Bin first)
  const handleDeleteOwner = async (id: string | number) => {
    const targetOwner = owners.find(o => o.id === id);
    if (!targetOwner || !canEditThisOwner(targetOwner)) return;
    sounds.playTap();
    const confirmed = await showConfirm({
      message: isBn ? 'এই মালিককে তালিকা থেকে মুছে রিসাইকেল বিনে পাঠাতে চান?' : 'Delete this owner and move to Recycle Bin?',
      confirmLabel: isBn ? 'মুছে ফেলুন' : 'Delete',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (confirmed) {
      void archiveToRecycleBin({
        entityType: 'owner',
        originalId: String(targetOwner.id),
        title: targetOwner.name,
        subtitle: `${targetOwner.shareUnits} শেয়ার${targetOwner.phone ? ` • ${targetOwner.phone}` : ''}`,
        deletedByUser: user,
        recordedBy: targetOwner.recordedBy,
        created: targetOwner.createdAt ? Date.parse(targetOwner.createdAt) : Date.now(),
        payload: targetOwner as unknown as Record<string, any>
      });
      const updated = owners.filter(o => o.id !== id);
      saveUpdatedOwners(updated);
      safeDeleteDoc(doc(db, 'quick_hisab_owners', String(id))).catch(() => {});
      setIsEditorOpen(false);
    }
  };

  // Handle Photo File Upload
  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingPhoto(true);
      const compressedDataUrl = await compressImageFile(file, 260, 0.85);
      if (compressedDataUrl) {
        setFormAvatarUrl(compressedDataUrl);
      }
    } catch (err) {
      console.error('Error compressing owner photo:', err);
    } finally {
      setIsUploadingPhoto(false);
      if (e.target) e.target.value = '';
    }
  };

  // Quick Photo Upload directly from owner card
  const handleQuickPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const targetOwner = owners.find(o => o.id === quickUploadOwnerId);
    if (!quickUploadOwnerId || !targetOwner || !canEditThisOwner(targetOwner)) return;
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressed = await compressImageFile(file, 260, 0.85);
      if (compressed) {
        const updated = owners.map(o => o.id === quickUploadOwnerId ? { ...o, avatarUrl: compressed, updatedAt: new Date().toISOString() } : o);
        saveUpdatedOwners(updated);
        sounds.playSuccess();
      }
    } catch (err) {
      console.error('Quick photo upload error:', err);
    } finally {
      setQuickUploadOwnerId(null);
      if (e.target) e.target.value = '';
    }
  };

  // Reset to default 13 owners (12 full + 1 half)
  const handleResetToDefault = async () => {
    if (!isAdmin) return;
    sounds.playTap();
    const confirmed = await showConfirm({
      message: isBn ? 'মালিকানা তালিকা ডিফল্ট ১৩ জনে (১২ পূর্ণ + ১ অর্ধেক) রিসেট করতে চান?' : 'Reset to default 13 owners?',
      confirmLabel: isBn ? 'রিসেট করুন' : 'Reset',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (confirmed) {
      saveUpdatedOwners(initialQuickHisabOwners);
    }
  };

  const handleConfirmDistribution = () => {
    sounds.playSuccess();
    try {
      confetti({
        particleCount: 60,
        spread: 80,
        origin: { y: 0.6 }
      });
    } catch {}
  };

  if (!isOpen) return null;

  // Dynamic share + cash reserve + current-month company due (salary-first -> dividend-second) calculations
  const netProfit = summary.netProfit || 0;
  const activeReserveEntry = monthlyCashReserves[selectedMonth];
  const configuredCashReserve = Math.max(0, Number(activeReserveEntry?.amount) || 0);
  const dividendLedger = computeOwnersDividendLedger(
    owners,
    staffAccounts,
    netProfit,
    configuredCashReserve,
    {
      selectedMonth,
      ayByaySalaries,
      attendanceRecords
    }
  );
  const {
    totalShareUnits,
    effectiveCashReserve,
    distributableProfit,
    isLoss,
    byOwnerId,
    totalCompanyDueAllOwners,
    totalDeductedFromSalary,
    totalDeductedFromDividend,
    totalNetPayableAfterDeduction,
    ownersWithDueCount,
    ownersAlsoStaffCount
  } = dividendLedger;
  const monthLabelShort = isBn ? getMonthBengaliName(selectedMonth) : selectedMonth;

  const hasProfitToShare = !isLoss && distributableProfit > 0;
  const fullOwnersCount = owners.filter(o => o.shareUnits === 1.0).length;
  const halfOwnersCount = owners.filter(o => o.shareUnits === 0.5).length;

  // Signed per-share preview: green profit share when positive, red loss share when negative, 0 when reserved
  const fullShareAmount = hasProfitToShare
    ? (distributableProfit * 1.0) / totalShareUnits
    : isLoss
    ? (netProfit * 1.0) / totalShareUnits
    : 0;
  const halfShareAmount = hasProfitToShare
    ? (distributableProfit * 0.5) / totalShareUnits
    : isLoss
    ? (netProfit * 0.5) / totalShareUnits
    : 0;

  const selectedOwnerBreakdown = selectedOwnerId ? byOwnerId[String(selectedOwnerId)] || null : null;
  const selectedOwnerIndex = selectedOwnerId
    ? Math.max(0, owners.findIndex(o => String(o.id) === String(selectedOwnerId)))
    : 0;

  const receiptBreakdown = receiptState.ownerId ? byOwnerId[String(receiptState.ownerId)] || null : null;
  const receiptOwnerIndex = receiptState.ownerId
    ? Math.max(0, owners.findIndex(o => String(o.id) === String(receiptState.ownerId)))
    : 0;

  const filteredOwners = owners.filter(o =>
    o.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    String(o.id).includes(searchQuery) ||
    String(o.phone || '').includes(searchQuery)
  );

  const renderAmount = (amount: number) => {
    return formatCurrency(amount, lang);
  };
  const renderSignedAmount = (amount: number) => {
    return formatSignedCurrency(amount, lang);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950 flex flex-col select-none animate-in slide-in-from-bottom duration-300">
      {/* Hidden File Input for Quick Photo Change */}
      <input
        type="file"
        ref={quickFileInputRef}
        onChange={handleQuickPhotoUpload}
        accept="image/*"
        className="hidden"
      />

      {/* Header */}
      <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-2 min-h-[58px] flex items-center justify-between gap-2 shadow-xs shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            aria-label={isBn ? 'ফিরে যান' : 'Go Back'}
            className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] -ml-1 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug truncate">
              {isBn ? (
                <>
                  কুইক হিসাব ও লভ্যাংশ
                  <span className="hidden sm:inline"> ড্যাশবোর্ড</span>
                </>
              ) : (
                <>
                  Quick Hisab &amp; Profit
                  <span className="hidden sm:inline"> Dashboard</span>
                </>
              )}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight truncate mt-0.5 flex items-center gap-1.5">
              <span className="truncate tabular-nums">
                {isBn
                  ? `${toBengaliNumber(owners.length)} মালিক · ${toBengaliNumber(totalShareUnits)} অংশ বণ্টন`
                  : `${owners.length} Owners · ${totalShareUnits} Shares`}
              </span>
              {isAdmin ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-bold whitespace-nowrap shrink-0">
                  · {isBn ? 'এডমিন' : 'Admin'}
                </span>
              ) : isSubAdmin ? (
                <span className="text-indigo-700 dark:text-indigo-400 font-bold whitespace-nowrap shrink-0">
                  · {isBn ? 'সাব-অ্যাডমিন' : 'Sub-Admin'}
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setReceiptState({ isOpen: true, mode: 'master' });
            }}
            className="min-h-[40px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            title={isBn ? 'মাস্টার লভ্যাংশ রশিদ ও PDF' : 'Master Receipt & PDF'}
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>{isBn ? 'রশিদ' : 'Receipt'}</span>
          </button>
          <button
            type="button"
            onClick={() => fetchSummary(selectedMonth)}
            disabled={loading}
            aria-label={isBn ? 'তথ্য রিফ্রেশ করুন' : 'Refresh Data'}
            title={isBn ? 'তথ্য রিফ্রেশ করুন' : 'Refresh Data'}
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#E52E2E] hover:bg-rose-50 dark:hover:bg-rose-950/30 active:rotate-180 transition-all duration-500 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-24">
        {/* Month Selector Bar (Old months vs Current month) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/40 flex items-center justify-center text-[#E52E2E]">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {isBn ? 'হিসাবের মাস নির্বাচন করুন' : 'Select Accounting Month'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {selectedMonth === runningMonthKey 
                  ? (isBn ? 'বর্তমান (কারেন্ট) মাস' : 'Current Month') 
                  : (isBn ? 'পুরোনো মাসের সংরক্ষিত হিসাব' : 'Archived Month')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedMonth(e.target.value);
                  sounds.playTap();
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#E52E2E] cursor-pointer"
            >
              {availableMonths.map((ym) => (
                <option key={ym} value={ym} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {getMonthBengaliName(ym)}
                  {ym === runningMonthKey ? (isBn ? ' (চলতি মাস)' : ' (Current)') : ''}
                </option>
              ))}
            </select>
            {selectedMonth !== runningMonthKey && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMonth(runningMonthKey);
                  sounds.playTap();
                }}
                className="px-2.5 py-1.5 rounded-xl bg-[#E52E2E]/10 text-[#E52E2E] text-[11px] font-bold hover:bg-[#E52E2E]/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isBn ? 'বর্তমান' : 'Current'}
              </button>
            )}
          </div>
        </div>

        {/* Live Ay-Byay Connection Status Banner */}
        <div className={`border rounded-2xl p-3 flex items-center justify-between gap-3 shadow-2xs ${
          isLoss
            ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
            : 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
        }`}>
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              isLoss
                ? 'bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-400'
                : 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400'
            }`}>
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-bold flex items-center gap-1.5 truncate ${
                isLoss ? 'text-rose-900 dark:text-rose-200' : 'text-emerald-900 dark:text-emerald-200'
              }`}>
                <span>{isBn ? 'আয়-ব্যয় ড্যাশবোর্ডের সাথে সরাসরি যুক্ত' : 'Synced with Ay-Byay Dashboard'}</span>
                {summary.source === 'ayByay' && isLiveAyByaySynced && (
                  <span className="text-[10px] font-black opacity-80">
                    • {isBn ? 'লাইভ' : 'LIVE'}
                  </span>
                )}
              </p>
              <p className={`text-[10px] truncate mt-0.5 ${
                isLoss ? 'text-rose-700/90 dark:text-rose-400/90' : 'text-emerald-700/90 dark:text-emerald-400/90'
              }`}>
                {isBn
                  ? `${getMonthBengaliName(selectedMonth)} মাসের ভিত্তিতে ${isLoss ? 'নিট লস / ঘাটতি' : 'নিট লাভ'} ও ${toBengaliNumber(totalShareUnits)} অংশ স্বয়ংক্রিয়ভাবে হিসাব হচ্ছে`
                  : `${isLoss ? 'Net loss' : 'Net profit'} & ${totalShareUnits} shares live calculated for ${selectedMonth}`}
                {summary.incomeCount !== undefined && summary.expenseCount !== undefined ? ` (${toBengaliNumber(summary.incomeCount + summary.expenseCount)}টি লেনদেন)` : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Empty Month Notice Banner if no records exist for archived month */}
        {summary.totalIncome === 0 && summary.totalExpense === 0 && selectedMonth !== currentMonthKey && (
          <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/30 dark:bg-amber-950/30 dark:border-amber-900/40 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {isBn ? 'এই মাসের কোনো হিসাব বা ডেটা সংরক্ষিত নেই' : 'No records found for this month'}
              </p>
              <p className="text-[10px] text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                {isBn ? 'নিচে সকল হিসাব শূন্য (০) দেখানো হচ্ছে। এডমিন প্যানেল থেকে এই মাসের হিসাব যোগ করতে পারেন।' : 'Showing zero balance. Admin can add records for this month.'}
              </p>
            </div>
          </div>
        )}

        {/* Main Financial Stats Cards (Always reliably loaded) */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-emerald-100 dark:border-emerald-900/30 shadow-xs">
            <div className="w-9 h-9 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600 mb-2.5">
              <TrendingUp className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-0.5">{isBn ? 'কোম্পানি মোট আয়' : 'Total Income'}</p>
            <h3 className="text-lg sm:text-xl font-black text-emerald-600 tabular-nums">
              {renderAmount(summary.totalIncome)}
            </h3>
          </div>

          <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-rose-100 dark:border-rose-900/30 shadow-xs">
            <div className="w-9 h-9 rounded-2xl bg-rose-50 dark:bg-rose-950/40 flex items-center justify-center text-rose-600 mb-2.5">
              <TrendingDown className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-0.5">{isBn ? 'কোম্পানি মোট ব্যয়' : 'Total Expense'}</p>
            <h3 className="text-lg sm:text-xl font-black text-rose-600 tabular-nums">
              {renderAmount(summary.totalExpense)}
            </h3>
          </div>
        </div>

        {/* Net Profit / Loss Banner Card */}
        <div className={`p-5 sm:p-6 rounded-3xl text-white shadow-lg relative overflow-hidden ${
          isLoss
            ? 'bg-gradient-to-br from-rose-700 via-red-700 to-rose-900 shadow-rose-900/25'
            : netProfit > 0
            ? 'bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-700 shadow-emerald-600/20'
            : 'bg-gradient-to-br from-slate-700 via-slate-800 to-slate-900 shadow-slate-700/20'
        }`}>
          <div className="absolute right-[-8%] bottom-[-20%] opacity-10 pointer-events-none">
            <Calculator className="w-36 h-36 stroke-[1]" />
          </div>
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-bold tracking-wide uppercase mb-1.5 backdrop-blur-sm">
                {isLoss ? <TrendingDown className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                {isLoss
                  ? (isBn ? 'নিট লস / ঘাটতি (ব্যয় আয়ের চেয়ে বেশি)' : 'Net Loss / Deficit')
                  : hasProfitToShare
                  ? (isBn ? 'নিট লাভ — বণ্টনযোগ্য তহবিল' : 'Net Profit — Distributable')
                  : netProfit > 0
                  ? (isBn ? 'নিট লাভ (ক্যাশ রিজার্ভে সংরক্ষিত)' : 'Net Profit (Fully Reserved)')
                  : (isBn ? 'অবশিষ্ট টাকা (কোনো লাভ বা লস নেই)' : 'Break-Even (Zero Profit)')}
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tabular-nums tracking-tight">
                {renderSignedAmount(netProfit)}
              </h2>
              <p className="text-[11px] text-white/90 mt-1 font-medium leading-relaxed">
                {isLoss
                  ? (isBn
                      ? `আয় অপেক্ষা ব্যয় ${renderAmount(Math.abs(netProfit))} বেশি হওয়ায় এই মাসে বণ্টনযোগ্য কোনো লাভ নেই (লভ্যাংশ ৳ ০)`
                      : `Expenses exceed income by ${renderAmount(Math.abs(netProfit))} — no profit available`)
                  : hasProfitToShare
                  ? effectiveCashReserve > 0
                    ? (isBn
                        ? `ক্যাশ রিজার্ভ ${renderAmount(effectiveCashReserve)} বাদে ${renderAmount(distributableProfit)} — সর্বমোট ${toBengaliNumber(totalShareUnits)} অংশে স্বয়ংক্রিয়ভাবে বণ্টনযোগ্য`
                        : `After ${renderAmount(effectiveCashReserve)} cash reserve, ${renderAmount(distributableProfit)} auto-divided across ${totalShareUnits} shares`)
                    : (isBn
                        ? `সর্বমোট ${toBengaliNumber(totalShareUnits)} অংশের অনুপাতে স্বয়ংক্রিয়ভাবে মালিকদের মাঝে বণ্টনযোগ্য`
                        : `Auto-divided among owners across ${totalShareUnits} share units`)
                  : netProfit > 0
                  ? (isBn
                      ? `সম্পূর্ণ নিট লাভ ${renderAmount(effectiveCashReserve)} এডমিন ক্যাশ রিজার্ভে রাখা হয়েছে — বণ্টনযোগ্য ৳ ০`
                      : `Entire profit kept in Cash Reserve — ৳ 0 distributable`)
                  : (isBn
                      ? 'এই মাসে আয় ও ব্যয় সমান থাকায় কোনো লভ্যাংশ অবশিষ্ট নেই'
                      : 'No net profit available for distribution')}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shadow-inner shrink-0">
              {isLoss ? <TrendingDown className="w-7 h-7" /> : <ShieldCheck className="w-7 h-7" />}
            </div>
          </div>
        </div>

        {/* Admin Cash Reserve & 12.5-Share Auto-Distribution Waterfall Card */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                effectiveCashReserve > 0
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}>
                <Wallet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                  {isBn ? 'এডমিন ক্যাশ রিজার্ভ ও স্বয়ংক্রিয় বণ্টন' : 'Cash Reserve & Auto-Distribution'}
                </h3>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {isBn
                    ? `ক্যাশে টাকা রাখার পর বাকি লাভ ${toBengaliNumber(totalShareUnits)} অংশে স্বয়ংক্রিয় ভাগ হয়`
                    : `Remaining profit after reserve auto-splits across ${totalShareUnits} shares`}
                </p>
              </div>
            </div>

            {isAdmin && netProfit > 0 && (
              <button
                type="button"
                onClick={handleOpenReserveEditor}
                className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 active:scale-95 transition-all"
              >
                <span>{effectiveCashReserve > 0 ? (isBn ? 'পরিবর্তন' : 'Edit') : (isBn ? 'ক্যাশে রাখুন' : 'Set Reserve')}</span>
                {isReserveEditorOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          {/* 3-Step Waterfall Summary */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                {isLoss ? (isBn ? 'নিট লস' : 'Net Loss') : (isBn ? 'মোট নিট লাভ' : 'Net Profit')}
              </p>
              <p className={`text-xs sm:text-sm font-black tabular-nums mt-0.5 ${
                isLoss ? 'text-rose-600 dark:text-rose-400' : netProfit > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-300'
              }`}>
                {renderSignedAmount(netProfit)}
              </p>
            </div>

            <div className="p-2.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40">
              <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 truncate">
                {isBn ? '(-) ক্যাশ রিজার্ভ' : '(-) Cash Reserve'}
              </p>
              <p className="text-xs sm:text-sm font-black text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                {renderAmount(effectiveCashReserve)}
              </p>
            </div>

            <div className={`p-2.5 rounded-2xl border ${
              isLoss
                ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-100 dark:border-rose-900/40'
                : hasProfitToShare
                ? 'bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/40'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-100 dark:border-slate-800'
            }`}>
              <p className={`text-[10px] font-semibold truncate ${
                isLoss
                  ? 'text-rose-700 dark:text-rose-300'
                  : hasProfitToShare
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}>
                {isBn ? `(=) বণ্টন (${toBengaliNumber(totalShareUnits)})` : `(=) Pool (${totalShareUnits})`}
              </p>
              <p className={`text-xs sm:text-sm font-black tabular-nums mt-0.5 ${
                isLoss
                  ? 'text-rose-600 dark:text-rose-400'
                  : hasProfitToShare
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}>
                {renderAmount(distributableProfit)}
              </p>
            </div>
          </div>

          {effectiveCashReserve > 0 && (
            <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2 rounded-xl border border-amber-200/60 dark:border-amber-900/40 space-y-0.5">
              {activeReserveEntry?.note && (
                <p>{isBn ? 'রিজার্ভ কারণ: ' : 'Reserve Note: '}{activeReserveEntry.note}</p>
              )}
              <p className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400">
                {isBn
                  ? `✓ পরবর্তী মাস (${getMonthBengaliName(getNextMonthKey(selectedMonth))})-এ আয়-ব্যয় পোর্টালে ${renderAmount(effectiveCashReserve)} আয় হিসাবে স্বয়ংক্রিয় এন্ট্রি হয়েছে`
                  : `✓ Added ${renderAmount(effectiveCashReserve)} as income in Ay-Byay for ${getMonthBengaliName(getNextMonthKey(selectedMonth))}`}
              </p>
            </div>
          )}

          {/* Inline Admin Cash Reserve Editor */}
          {isAdmin && isReserveEditorOpen && netProfit > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3 animate-in fade-in duration-150">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: isBn ? '০ (সম্পূর্ণ বণ্টন)' : '0 (Full)', val: 0 },
                  { label: isBn ? '৳ ৫,০০০' : '৳ 5,000', val: 5000 },
                  { label: isBn ? '৳ ১০,০০০' : '৳ 10,000', val: 10000 },
                  { label: isBn ? '১০%' : '10%', val: Math.round(netProfit * 0.1) },
                  { label: isBn ? '২০%' : '20%', val: Math.round(netProfit * 0.2) },
                  { label: isBn ? '২৫%' : '25%', val: Math.round(netProfit * 0.25) }
                ].map((preset) => {
                  const boundedPreset = Math.min(netProfit, preset.val);
                  const isActivePreset = Number(reserveAmountInput) === boundedPreset;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setReserveAmountInput(String(boundedPreset));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors tabular-nums ${
                        isActivePreset
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isBn ? `ক্যাশে রাখার পরিমাণ (সর্বোচ্চ ${renderAmount(netProfit)})` : `Cash Reserve Amount (Max ${renderAmount(netProfit)})`}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={netProfit}
                    value={reserveAmountInput}
                    onChange={(e) => setReserveAmountInput(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isBn ? 'কারণ / নোট (ঐচ্ছিক)' : 'Note / Purpose (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={reserveNoteInput}
                    onChange={(e) => setReserveNoteInput(e.target.value)}
                    placeholder={isBn ? 'যেমন: জরুরি ফাইবার ফান্ড' : 'e.g. Emergency fiber fund'}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {(() => {
                const draftReserve = Math.min(netProfit, Math.max(0, Number(reserveAmountInput) || 0));
                const draftDistributable = Math.max(0, netProfit - draftReserve);
                const draftPerShare = totalShareUnits > 0 ? draftDistributable / totalShareUnits : 0;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 text-[11px]">
                    <div className="space-y-0.5">
                      <span className="block font-semibold text-emerald-800 dark:text-emerald-300 tabular-nums">
                        {isBn
                          ? `বণ্টনযোগ্য তহবিল: ${renderAmount(draftDistributable)} (প্রতি ১ অংশ: ${renderAmount(draftPerShare)})`
                          : `Pool: ${renderAmount(draftDistributable)} (Per 1.0: ${renderAmount(draftPerShare)})`}
                      </span>
                      {draftReserve > 0 && (
                        <span className="block text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          {isBn
                            ? `সংরক্ষণ করলে ${getMonthBengaliName(getNextMonthKey(selectedMonth))} মাসে আয়-ব্যয় পোর্টালে আয় হিসাবে যুক্ত হবে`
                            : `Will be added to ${getNextMonthKey(selectedMonth)} Ay-Byay income on save`}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => setIsReserveEditorOpen(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold"
                      >
                        {isBn ? 'বাতিল' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={isSavingReserve}
                        onClick={() => handleSaveCashReserve()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold shadow-xs active:scale-95 transition-all disabled:opacity-50"
                      >
                        {isSavingReserve ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'সংরক্ষণ করুন' : 'Save Reserve')}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Key Share Unit Formula Summary: Full Owners vs Half Owners (Green on Profit, Red on Loss) */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className={`p-3.5 sm:p-4 rounded-3xl border shadow-xs ${
            isLoss
              ? 'bg-rose-50/85 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
              : hasProfitToShare
              ? 'bg-emerald-50/85 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}>
            <div className="flex items-center justify-between gap-1 mb-1.5">
              <span className={`text-xs font-bold truncate ${
                isLoss
                  ? 'text-rose-900 dark:text-rose-200'
                  : hasProfitToShare
                  ? 'text-emerald-900 dark:text-emerald-200'
                  : 'text-slate-800 dark:text-slate-200'
              }`}>
                {isBn ? `পূর্ণ মালিক (${toBengaliNumber(fullOwnersCount)} জন)` : `Full Owners (${fullOwnersCount})`}
              </span>
              <span className={`text-[10px] font-black tabular-nums shrink-0 ${
                isLoss
                  ? 'text-rose-600 dark:text-rose-400'
                  : hasProfitToShare
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500'
              }`}>
                {isBn ? toBengaliNumber(formatPercentage((1.0 / totalShareUnits) * 100, 'en', 2)) : formatPercentage((1.0 / totalShareUnits) * 100, 'en', 2)}%
              </span>
            </div>
            <p className={`text-base sm:text-lg font-black tabular-nums ${
              isLoss
                ? 'text-rose-600 dark:text-rose-400'
                : hasProfitToShare
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-700 dark:text-slate-300'
            }`}>
              {isLoss ? renderSignedAmount(fullShareAmount) : renderAmount(fullShareAmount)}
            </p>
            <p className={`text-[10px] mt-1 font-medium ${
              isLoss
                ? 'text-rose-700/90 dark:text-rose-300/80'
                : hasProfitToShare
                ? 'text-emerald-700/90 dark:text-emerald-300/80'
                : 'text-slate-500 dark:text-slate-400'
            }`}>
              {isLoss
                ? (isBn ? 'প্রতি পূর্ণ মালিকের লস অংশ (১ অংশ)' : 'Loss share per full owner')
                : hasProfitToShare
                ? (isBn ? 'প্রতি পূর্ণ মালিক লাভ পাবেন (১ অংশ)' : 'Profit per full owner (1 share)')
                : (isBn ? 'ক্যাশে সংরক্ষিত (বণ্টন ৳ ০)' : 'Kept in reserve (৳ 0)')}
            </p>
          </div>

          <div className={`p-3.5 sm:p-4 rounded-3xl border shadow-xs ${
            isLoss
              ? 'bg-rose-50/85 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
              : hasProfitToShare
              ? 'bg-emerald-50/85 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}>
            <div className="flex items-center justify-between gap-1 mb-1.5">
              <span className={`text-xs font-bold truncate ${
                isLoss
                  ? 'text-rose-900 dark:text-rose-200'
                  : hasProfitToShare
                  ? 'text-emerald-900 dark:text-emerald-200'
                  : 'text-slate-800 dark:text-slate-200'
              }`}>
                {isBn ? `অর্ধেক মালিক (${toBengaliNumber(halfOwnersCount)} জন)` : `Half Owners (${halfOwnersCount})`}
              </span>
              <span className={`text-[10px] font-black tabular-nums shrink-0 ${
                isLoss
                  ? 'text-rose-600 dark:text-rose-400'
                  : hasProfitToShare
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500'
              }`}>
                {isBn ? toBengaliNumber(formatPercentage((0.5 / totalShareUnits) * 100, 'en', 2)) : formatPercentage((0.5 / totalShareUnits) * 100, 'en', 2)}%
              </span>
            </div>
            <p className={`text-base sm:text-lg font-black tabular-nums ${
              isLoss
                ? 'text-rose-600 dark:text-rose-400'
                : hasProfitToShare
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-700 dark:text-slate-300'
            }`}>
              {isLoss ? renderSignedAmount(halfShareAmount) : renderAmount(halfShareAmount)}
            </p>
            <p className={`text-[10px] mt-1 font-medium ${
              isLoss
                ? 'text-rose-700/90 dark:text-rose-300/80'
                : hasProfitToShare
                ? 'text-emerald-700/90 dark:text-emerald-300/80'
                : 'text-slate-500 dark:text-slate-400'
            }`}>
              {isLoss
                ? (isBn ? 'প্রতি অর্ধেক মালিকের লস অংশ (০.৫)' : 'Loss share per half owner')
                : hasProfitToShare
                ? (isBn ? 'প্রতি অর্ধেক মালিক লাভ পাবেন (০.৫)' : 'Profit per half owner (0.5)')
                : (isBn ? 'ক্যাশে সংরক্ষিত (বণ্টন ৳ ০)' : 'Kept in reserve (৳ 0)')}
            </p>
          </div>
        </div>

        {/* Expenses Breakdown */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              {isBn ? 'কোম্পানি ব্যয়ের বিস্তারিত খাতসমূহ' : 'Expense Breakdown'}
            </h3>
            {isAdmin && (
              <button
                onClick={handleOpenFinEditor}
                className="text-[11px] font-bold text-[#E52E2E] hover:underline flex items-center gap-1 active:scale-95 transition-transform"
              >
                <Edit2 className="w-3 h-3" />
                <span>{isBn ? 'হিসাব পরিবর্তন' : 'Edit Figures'}</span>
              </button>
            )}
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs divide-y divide-slate-100 dark:divide-slate-800/60">
            {/* Staff Salary */}
            <div className="p-3.5 sm:p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/40 flex items-center justify-center text-blue-600">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {isBn ? 'স্টাফ বেতন ও মজুরি' : 'Staff Salary & Wages'}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {isBn ? 'সকল লাইন টেকনিশিয়ানের বেতন' : 'Technicians & linemen expenses'}
                  </p>
                </div>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {renderAmount(summary.staffSalary)}
              </p>
            </div>

            {/* Other Expenses */}
            <div className="p-3.5 sm:p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/40 flex items-center justify-center text-orange-600">
                  <PieChart className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {isBn ? 'অন্যান্য অফিস ও লাইন রক্ষণাবেক্ষণ খরচ' : 'Office & Maintenance Expenses'}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {isBn ? 'ফাইবার তার, স্প্লিটার, বিদ্যুৎ ইত্যাদি' : 'Fiber cables, utilities & admin'}
                  </p>
                </div>
              </div>
              <p className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                {renderAmount(summary.otherExpense)}
              </p>
            </div>
          </div>
        </div>

        {/* Owners Profit Sharing Section with Admin-Only Control Tools */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <div>
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                {isBn ? `মালিকদের লভ্যাংশ বণ্টন তালিকা (${owners.length} জন)` : `Owner Share Distribution (${owners.length})`}
              </h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {isBn 
                  ? `সর্বমোট ${totalShareUnits} অংশ (${fullOwnersCount} জন পূর্ণ + ${halfOwnersCount} জন অর্ধেক)` 
                  : `Total ${totalShareUnits} Shares (${fullOwnersCount} Full + ${halfOwnersCount} Half)`}
              </p>
            </div>

            {/* Owner Add (Admin or permitted Sub-Admin) & Reset (Admin only) */}
            {(canAddOwner || isAdmin) && (
              <div className="flex items-center gap-1.5">
                {canAddOwner && (
                  <button
                    onClick={handleOpenAddOwner}
                    className="px-2.5 py-1.5 rounded-xl bg-[#E52E2E] text-white text-[11px] font-bold flex items-center gap-1 shadow-sm active:scale-95 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isBn ? 'নতুন মালিক' : 'Add'}</span>
                  </button>
                )}
                {isAdmin && (
                  <button
                    onClick={handleResetToDefault}
                    title={isBn ? 'ডিফল্ট তালিকায় রিসেট' : 'Reset to Default'}
                    className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {isSubAdmin && (
            <div className="px-3 py-2 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
              {canAddOwner
                ? isBn
                  ? 'সাব-অ্যাডমিন: সব তথ্য দেখতে পারবেন; নতুন মালিক যোগ এবং নিজের যোগ করা মালিক ৩০ মিনিটের মধ্যে এডিট বা মুছে ফেলতে পারবেন।'
                  : 'Sub-Admin: View all data, add new owners, and edit/delete your own entries within 30 minutes.'
                : isBn
                ? 'সাব-অ্যাডমিন (শুধু দেখার অনুমতি): সব হিসাব দেখতে পারবেন, তবে ডেটা এন্ট্রি বা পরিবর্তনের অনুমতি চালু নেই।'
                : 'Sub-Admin (View-only): Full view enabled; owner entry permission is not enabled.'}
            </div>
          )}

          {/* Search bar */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={isBn ? 'মালিকের নাম দিয়ে খুঁজুন...' : 'Search owner name...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-[#E52E2E]"
            />
          </div>

          {/* Company Due Deduction Summary Bar (Current month only: Salary first -> Dividend second) */}
          {(totalCompanyDueAllOwners > 0 || totalDeductedFromSalary > 0 || totalDeductedFromDividend > 0) && (
            <div className="p-3.5 rounded-2xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                  {isBn
                    ? `চলতি মাস (${monthLabelShort}) কোম্পানি পাওনা সমন্বয় (${toBengaliNumber(ownersWithDueCount)} জন)`
                    : `${monthLabelShort} Company Due Adjustment (${ownersWithDueCount})`}
                </p>
                <span className="text-xs font-black text-rose-600 dark:text-rose-400 tabular-nums">
                  {renderAmount(totalCompanyDueAllOwners)}
                </span>
              </div>
              <div className={`grid gap-2 pt-1.5 border-t border-rose-200/70 dark:border-rose-900/40 text-[11px] ${
                totalDeductedFromSalary > 0 ? 'grid-cols-3' : 'grid-cols-2'
              }`}>
                {totalDeductedFromSalary > 0 && (
                  <div>
                    <span className="block text-[10px] text-slate-600 dark:text-slate-400">
                      {isBn ? 'স্টাফ বেতন থেকে:' : 'From Salary:'}
                    </span>
                    <span className="font-bold text-indigo-700 dark:text-indigo-400 tabular-nums">
                      -{renderAmount(totalDeductedFromSalary)}
                    </span>
                  </div>
                )}
                <div>
                  <span className="block text-[10px] text-slate-600 dark:text-slate-400">
                    {isBn ? 'লভ্যাংশ থেকে কর্তন:' : 'From Dividend:'}
                  </span>
                  <span className="font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                    -{renderAmount(totalDeductedFromDividend)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] text-slate-600 dark:text-slate-400">
                    {isBn ? 'কর্তন পর প্রদেয়:' : 'Net Payable:'}
                  </span>
                  <span className="font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {renderAmount(totalNetPayableAfterDeduction)}
                  </span>
                </div>
              </div>
              {ownersAlsoStaffCount > 0 && (
                <p className="text-[10px] text-slate-600 dark:text-slate-400">
                  {isBn
                    ? `নিয়ম: মালিক ও স্টাফ (একই ব্যক্তি) হলে প্রথমে স্টাফ বেতন ও অবশিষ্ট পাওনা থাকলে মালিকের লভ্যাংশ থেকে কর্তন হয়।`
                    : `Rule: For dual Owner & Staff, dues deduct from Staff Salary first, then from Dividend.`}
                </p>
              )}
            </div>
          )}

          {/* Owners List */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-2 shadow-xs space-y-1.5">
            {filteredOwners.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                {isBn ? 'কোনো মালিক পাওয়া যায়নি' : 'No owners found'}
              </div>
            ) : (
              filteredOwners.map((owner, idx) => {
                const breakdown = byOwnerId[String(owner.id)];
                const shareUnits = breakdown ? breakdown.shareUnits : (Number(owner.shareUnits) || 0);
                const isHalf = breakdown ? breakdown.isHalf : Boolean(owner.isHalf || shareUnits === 0.5);
                const sharePercentage = breakdown ? breakdown.sharePercentage : (shareUnits / totalShareUnits) * 100;
                const grossShare = breakdown ? breakdown.grossShare : (hasProfitToShare ? (distributableProfit * shareUnits) / totalShareUnits : 0);
                const signedShareAmount = breakdown
                  ? breakdown.signedShareAmount
                  : isLoss
                  ? (netProfit * shareUnits) / totalShareUnits
                  : grossShare;
                const isAlsoStaff = breakdown ? breakdown.isAlsoStaff : false;
                const staffRoles = breakdown ? breakdown.staffRoles : [];
                const companyDue = breakdown ? breakdown.applicableCompanyDue : 0;
                const deductedFromSalary = breakdown ? breakdown.deductedFromSalary : 0;
                const deductedAmount = breakdown ? breakdown.deductedAmount : 0;
                const remainingSalaryPayable = breakdown ? breakdown.remainingSalaryPayable : 0;
                const netPayable = breakdown ? breakdown.netPayable : grossShare;
                const unpaidDueAfter = breakdown ? breakdown.unpaidDueAfterDividend : 0;

                return (
                  <div
                    key={owner.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      sounds.playTap();
                      setSelectedOwnerId(String(owner.id));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        sounds.playTap();
                        setSelectedOwnerId(String(owner.id));
                      }
                    }}
                    className={`p-3 sm:p-3.5 rounded-2xl transition-all border cursor-pointer active:scale-[0.99] space-y-2 ${
                      isLoss
                        ? 'bg-rose-50/45 border-rose-200/85 dark:bg-rose-950/20 dark:border-rose-900/55 hover:border-rose-300 dark:hover:border-rose-700'
                        : hasProfitToShare
                        ? companyDue > 0
                          ? 'bg-amber-50/35 border-amber-200/80 dark:bg-amber-950/15 dark:border-amber-900/45 hover:border-amber-300'
                          : 'bg-emerald-50/35 border-emerald-200/75 dark:bg-emerald-950/15 dark:border-emerald-900/45 hover:border-emerald-300 dark:hover:border-emerald-700'
                        : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800/60 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        {/* Owner Photo / Circular Avatar */}
                        <div className="relative shrink-0 mt-0.5">
                          {owner.avatarUrl ? (
                            <img
                              src={owner.avatarUrl}
                              alt={owner.name}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-full object-cover border-2 border-white dark:border-slate-800 shadow-xs"
                            />
                          ) : (
                            <div className={`w-11 h-11 rounded-full flex items-center justify-center text-xs font-black shadow-xs ${
                              isLoss
                                ? 'bg-gradient-to-tr from-rose-600 to-red-600 text-white'
                                : hasProfitToShare
                                ? 'bg-gradient-to-tr from-emerald-600 to-teal-600 text-white'
                                : isHalf
                                ? 'bg-gradient-to-tr from-amber-500 to-orange-500 text-white'
                                : 'bg-gradient-to-tr from-slate-600 to-slate-700 text-white'
                            }`}>
                              {isBn ? toBengaliNumber(idx + 1) : (idx + 1)}
                            </div>
                          )}

                          {/* Quick camera icon for Admin or Sub-Admin within 30-min own window */}
                          {canEditThisOwner(owner) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setQuickUploadOwnerId(owner.id);
                                quickFileInputRef.current?.click();
                              }}
                              title={isBn ? 'ছবি পরিবর্তন করুন' : 'Change photo'}
                              className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center text-[10px] shadow-sm hover:scale-110 active:scale-95 transition-transform"
                            >
                              <Camera className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>

                        {/* Owner Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[13px] sm:text-sm font-black text-slate-900 dark:text-white leading-snug break-words">
                              {owner.name}
                            </p>
                            {isAlsoStaff && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 text-[9.5px] font-extrabold whitespace-nowrap">
                                {isBn ? 'মালিক ও স্টাফ (একই ব্যক্তি)' : 'Owner & Staff'}
                              </span>
                            )}
                          </div>

                          <p className={`text-[11px] font-bold mt-0.5 tabular-nums ${
                            isHalf
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}>
                            {isHalf
                              ? (isBn ? 'অর্ধেক মালিক (০.৫ অংশ)' : '0.5 Half Share')
                              : (isBn ? `পূর্ণ মালিক (${toBengaliNumber(shareUnits)} অংশ)` : `${shareUnits} Share`)}
                            <span className="text-slate-400 dark:text-slate-500 font-semibold">
                              {' '}· {isBn ? toBengaliNumber(formatPercentage(sharePercentage, 'en', 2)) : formatPercentage(sharePercentage, 'en', 2)}%
                            </span>
                            {isAlsoStaff && (
                              <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                                {' '}· {staffRoles.length > 0 && staffRoles[0] !== 'মালিক ও স্টাফ' && staffRoles[0] !== 'মালিক' ? staffRoles[0] : (isBn ? 'স্টাফ' : 'Staff')}
                              </span>
                            )}
                          </p>

                          {(owner.phone || owner.address) && (
                            <div className="mt-1 flex flex-col gap-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                              {owner.phone && (
                                <a
                                  href={`tel:${owner.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 hover:text-[#E52E2E] transition-colors w-fit"
                                >
                                  <Phone className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                  <span className="font-semibold tabular-nums">{owner.phone}</span>
                                </a>
                              )}
                              {owner.address && (
                                <div className="inline-flex items-center gap-1">
                                  <MapPin className="w-2.5 h-2.5 text-rose-500 shrink-0" />
                                  <span className="truncate max-w-[165px] sm:max-w-[240px]">{owner.address}</span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right Column: Profit (Green) / Loss (Red) + Receipt & Admin Quick Actions */}
                      <div className="text-right shrink-0 flex flex-col items-end justify-between">
                        <div className="flex items-center gap-1">
                          <p className={`text-sm sm:text-base font-black tabular-nums ${
                            isLoss
                              ? 'text-rose-600 dark:text-rose-400'
                              : hasProfitToShare
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}>
                            {isLoss
                              ? renderSignedAmount(signedShareAmount)
                              : hasProfitToShare
                              ? renderAmount(netPayable)
                              : renderAmount(0)}
                          </p>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        </div>
                        <p className={`text-[9.5px] font-bold tracking-tight ${
                          isLoss
                            ? 'text-rose-600/85 dark:text-rose-400/85'
                            : hasProfitToShare
                            ? 'text-emerald-700/85 dark:text-emerald-400/85'
                            : 'text-slate-400'
                        }`}>
                          {isLoss
                            ? (isBn ? 'লস অংশ (বণ্টন ৳ ০)' : 'Loss Share (৳ 0)')
                            : hasProfitToShare
                            ? deductedAmount > 0
                              ? (isBn ? 'লভ্যাংশ কর্তনের পর প্রাপ্য' : 'Net Payable')
                              : deductedFromSalary > 0
                              ? (isBn ? 'পূর্ণ লভ্যাংশ (বেতন থেকে কর্তন)' : 'Full Dividend (Paid via Salary)')
                              : (isBn ? 'প্রাপ্য লভ্যাংশ (লাভ)' : 'Profit Share')
                            : netProfit > 0
                            ? (isBn ? 'ক্যাশে সংরক্ষিত' : 'Reserved')
                            : (isBn ? 'লভ্যাংশ ৳ ০' : 'Payable ৳ 0')}
                        </p>

                        {/* Quick Receipt + Admin Edit/Delete */}
                        <div className="flex items-center gap-1 mt-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              sounds.playTap();
                              setReceiptState({ isOpen: true, mode: 'owner', ownerId: String(owner.id) });
                            }}
                            className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-colors ${
                              isLoss
                                ? 'bg-white dark:bg-slate-800 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50'
                                : 'bg-white dark:bg-slate-800 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50'
                            }`}
                            title={isBn ? 'মালিকের রশিদ দেখুন' : 'View Owner Receipt'}
                          >
                            <Printer className="w-2.5 h-2.5 shrink-0" />
                            <span>{isBn ? 'রশিদ' : 'Receipt'}</span>
                          </button>

                          {canEditThisOwner(owner) && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEditOwner(owner)}
                                className="p-1.5 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                                title={isBn ? 'সম্পাদনা করুন' : 'Edit owner'}
                              >
                                <Edit2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteOwner(owner.id)}
                                className="p-1.5 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-500 hover:text-rose-600 transition-colors"
                                title={isBn ? 'মুছে ফেলুন' : 'Delete owner'}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Current-Month Company Due Deduction Strip (Salary First -> Dividend Second) */}
                    {(companyDue > 0 || deductedFromSalary > 0 || deductedAmount > 0) && (
                      <div className="pt-2 border-t border-rose-200/70 dark:border-rose-900/40 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] font-bold tabular-nums">
                        <span className="text-rose-600 dark:text-rose-400">
                          {isBn ? `${monthLabelShort} পাওনা: ${renderAmount(companyDue)}` : `${monthLabelShort} Due: ${renderAmount(companyDue)}`}
                        </span>
                        {deductedFromSalary > 0 && (
                          <span className="text-indigo-700 dark:text-indigo-400">
                            {isBn
                              ? `১. বেতন থেকে কর্তন: -${renderAmount(deductedFromSalary)}${remainingSalaryPayable > 0 ? ` (বাকি বেতন: ${renderAmount(remainingSalaryPayable)})` : ''}`
                              : `1. Salary Deduct: -${renderAmount(deductedFromSalary)}`}
                          </span>
                        )}
                        {deductedAmount > 0 && (
                          <span className="text-amber-700 dark:text-amber-400">
                            {isBn
                              ? `${isAlsoStaff ? '২. ' : ''}লভ্যাংশ থেকে কর্তন: -${renderAmount(deductedAmount)}`
                              : `${isAlsoStaff ? '2. ' : ''}Dividend Deduct: -${renderAmount(deductedAmount)}`}
                          </span>
                        )}
                        {unpaidDueAfter > 0 && (
                          <span className="text-rose-700 dark:text-rose-300">
                            {isBn ? `অবশিষ্ট বকেয়া: ${renderAmount(unpaidDueAfter)}` : `Remaining Due: ${renderAmount(unpaidDueAfter)}`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Bottom Receipt Sheet + Admin Confirm Distribution Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setReceiptState({ isOpen: true, mode: 'master' });
            }}
            className="w-full py-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-bold text-sm shadow-xs active:scale-[0.98] transition-all flex items-center justify-center gap-2 hover:border-slate-300"
          >
            <Printer className="w-4 h-4 text-emerald-600" />
            <span>{isBn ? 'সব মালিকের রশিদ / শীট (PDF)' : 'All Owners Receipt / PDF'}</span>
          </button>

          {isAdmin && (
            <button
              onClick={handleConfirmDistribution}
              disabled={!hasProfitToShare}
              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-lg active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:bg-slate-400 disabled:cursor-not-allowed"
            >
              <DollarSign className="w-4 h-4" />
              <span>
                {isLoss
                  ? (isBn ? 'লস/ঘাটতি — বণ্টনযোগ্য লাভ নেই' : 'Loss — No Profit to Distribute')
                  : !hasProfitToShare
                  ? (isBn ? 'বণ্টনযোগ্য কোনো তহবিল নেই' : 'No Distributable Pool')
                  : (isBn ? 'লভ্যাংশ বণ্টন চূড়ান্ত করুন' : 'Confirm Distribution')}
              </span>
            </button>
          )}
        </div>

      </div>

      {/* Owner Add/Edit Modal (Admin or permitted Sub-Admin) */}
      {isEditorOpen && (editingOwner ? canEditThisOwner(editingOwner) : canAddOwner) && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-sm p-5 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingOwner 
                  ? (isBn ? 'মালিকের তথ্য পরিবর্তন' : 'Edit Owner Details') 
                  : (isBn ? 'নতুন মালিক যোগ করুন' : 'Add New Owner')}
              </h3>
              <button 
                onClick={() => setIsEditorOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Owner Photo Picker */}
            <div className="flex flex-col items-center justify-center gap-2 py-1">
              <div className="relative">
                {formAvatarUrl ? (
                  <img 
                    src={formAvatarUrl} 
                    alt="Preview" 
                    className="w-20 h-20 rounded-full object-cover border-2 border-[#E52E2E] shadow-sm"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 border border-dashed border-slate-300 dark:border-slate-700">
                    <Users className="w-8 h-8" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#E52E2E] text-white flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-all"
                  title={isBn ? 'ছবি নির্বাচন করুন' : 'Upload photo'}
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>

              <input
                type="file"
                ref={fileInputRef}
                onChange={handlePhotoSelect}
                accept="image/*"
                className="hidden"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[11px] font-bold text-[#E52E2E] hover:underline"
                >
                  {formAvatarUrl ? (isBn ? 'ছবি পরিবর্তন' : 'Change Photo') : (isBn ? 'ছবি আপলোড করুন' : 'Upload Photo')}
                </button>
                {formAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => setFormAvatarUrl('')}
                    className="text-[11px] font-bold text-slate-400 hover:text-rose-600"
                  >
                    {isBn ? 'ছবি মুছুন' : 'Remove'}
                  </button>
                )}
              </div>
            </div>

            {/* Name Input */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'মালিকের নাম' : 'Owner Name'}
              </label>
              <input
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={isBn ? 'উদা: মোঃ আব্দুর রহিম' : 'e.g. John Doe'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#E52E2E]"
              />
            </div>

            {/* Phone Input */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <Phone className="w-3 h-3 text-emerald-600" />
                <span>{isBn ? 'মোবাইল নাম্বার' : 'Mobile Number'}</span>
              </label>
              <input
                type="tel"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder={isBn ? 'উদা: ০১৭০০-০০০০০০' : 'e.g. 01700-000000'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#E52E2E]"
              />
            </div>

            {/* Address Input */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-rose-500" />
                <span>{isBn ? 'ঠিকানা' : 'Address'}</span>
              </label>
              <input
                type="text"
                value={formAddress}
                onChange={(e) => setFormAddress(e.target.value)}
                placeholder={isBn ? 'উদা: গ্রাম / বাজার, থানা, জেলা' : 'e.g. Village, City'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#E52E2E]"
              />
            </div>

            {/* Notes Input */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <FileText className="w-3 h-3 text-indigo-500" />
                <span>{isBn ? 'মন্তব্য / নোট (ঐচ্ছিক)' : 'Notes (Optional)'}</span>
              </label>
              <input
                type="text"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder={isBn ? 'শেয়ার বা অন্যান্য বিবরণ...' : 'Notes...'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-[#E52E2E]"
              />
            </div>

            {/* Share Unit Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {isBn ? 'শেয়ারের ধরন' : 'Share Type'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormShareUnits(1.0)}
                  className={`p-2.5 rounded-xl border text-left text-xs font-bold transition-all ${
                    formShareUnits === 1.0
                      ? 'border-[#E52E2E] bg-rose-50 dark:bg-rose-950/30 text-[#E52E2E]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800'
                  }`}
                >
                  <p className="leading-tight">{isBn ? 'পূর্ণ শেয়ার' : 'Full Share'}</p>
                  <p className="text-[10px] opacity-75 mt-0.5">{isBn ? '১ অংশ (৮%)' : '1.0 Share (8%)'}</p>
                </button>

                <button
                  type="button"
                  onClick={() => setFormShareUnits(0.5)}
                  className={`p-2.5 rounded-xl border text-left text-xs font-bold transition-all ${
                    formShareUnits === 0.5
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800'
                  }`}
                >
                  <p className="leading-tight">{isBn ? 'অর্ধেক শেয়ার' : 'Half Share'}</p>
                  <p className="text-[10px] opacity-75 mt-0.5">{isBn ? '০.৫ অংশ (৪%)' : '0.5 Share (4%)'}</p>
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex gap-2">
              {editingOwner && canEditThisOwner(editingOwner) && (
                <button
                  type="button"
                  onClick={() => handleDeleteOwner(editingOwner.id)}
                  className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-bold text-xs hover:bg-rose-100"
                >
                  {isBn ? 'মুছুন' : 'Delete'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSaveOwnerForm}
                disabled={!formName.trim()}
                className="flex-1 py-2.5 rounded-xl bg-[#E52E2E] text-white font-bold text-xs shadow-md active:scale-95 transition-all disabled:opacity-50"
              >
                {isBn ? 'সংরক্ষণ' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Financial Figures Edit Modal (Only accessible to Admin) */}
      {isFinEditorOpen && isAdmin && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-sm p-5 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#E52E2E]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isBn ? 'কোম্পানি আয় ও ব্যয় হিসাব সম্পাদনা' : 'Edit Company Accounts'}
                </h3>
              </div>
              <button 
                onClick={() => setIsFinEditorOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Income */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>{isBn ? 'কোম্পানি মোট আয় (৳)' : 'Total Income (৳)'}</span>
                </label>
                <input
                  type="number"
                  value={editIncome}
                  onChange={(e) => setEditIncome(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                />
              </div>

              {/* Total Expense */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1">
                  <TrendingDown className="w-3.5 h-3.5" />
                  <span>{isBn ? 'কোম্পানি মোট ব্যয় (৳)' : 'Total Expense (৳)'}</span>
                </label>
                <input
                  type="number"
                  value={editExpense}
                  onChange={(e) => setEditExpense(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-rose-500"
                />
              </div>

              {/* Staff Salary */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  <span>{isBn ? 'স্টাফ বেতন ও মজুরি (৳)' : 'Staff Salary & Wages (৳)'}</span>
                </label>
                <input
                  type="number"
                  value={editStaffSalary}
                  onChange={(e) => setEditStaffSalary(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
              </div>

              {/* Live Preview of Calculated Net Profit / Loss */}
              {(() => {
                const previewNet = (Number(editIncome) || 0) - (Number(editExpense) || 0);
                return (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700/60 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      {previewNet < 0
                        ? (isBn ? 'অবশিষ্ট নিট লস / ঘাটতি' : 'Calculated Net Loss')
                        : (isBn ? 'অবশিষ্ট নিট লাভ' : 'Calculated Net Profit')}:
                    </span>
                    <span className={`text-sm font-black tabular-nums ${previewNet < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {formatSignedCurrency(previewNet, lang)}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  fetchSummary();
                  setIsFinEditorOpen(false);
                }}
                className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 flex items-center gap-1"
                title={isBn ? 'API থেকে রিলোড' : 'Reload API'}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isBn ? 'API সিঙ্ক' : 'Sync'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsFinEditorOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSaveFinSummary}
                disabled={isSavingFin}
                className="flex-1 py-2.5 rounded-xl bg-[#E52E2E] text-white font-bold text-xs shadow-md active:scale-95 transition-all disabled:opacity-50"
              >
                {isSavingFin ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...') : (isBn ? 'সংরক্ষণ' : 'Save')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Dedicated Owner Detail Sub-Page */}
      {selectedOwnerBreakdown && (
        <OwnerDetailView
          breakdown={selectedOwnerBreakdown}
          ownerIndex={selectedOwnerIndex}
          totalShareUnits={totalShareUnits}
          netProfit={netProfit}
          cashReserve={effectiveCashReserve}
          distributableProfit={distributableProfit}
          cashReserveNote={activeReserveEntry?.note}
          selectedMonth={selectedMonth}
          lang={lang}
          isAdmin={isAdmin}
          canEditOwner={canEditThisOwner(selectedOwnerBreakdown.owner)}
          user={user}
          staffAccounts={staffAccounts}
          onSaveStaffAccounts={onSaveStaffAccounts}
          onEditOwner={() => handleOpenEditOwner(selectedOwnerBreakdown.owner)}
          onOpenReceipt={() =>
            setReceiptState({
              isOpen: true,
              mode: 'owner',
              ownerId: String(selectedOwnerBreakdown.owner.id)
            })
          }
          onBack={() => setSelectedOwnerId(null)}
        />
      )}

      {/* Owner Individual & All-Owners 12.5-Share Receipt Modal (PDF / Print / Memo) */}
      <QuickHisabReceiptModal
        isOpen={receiptState.isOpen}
        initialMode={receiptState.mode}
        breakdown={receiptBreakdown}
        ownerIndex={receiptOwnerIndex}
        owners={owners}
        ledger={dividendLedger}
        summary={{
          totalIncome: summary.totalIncome,
          totalExpense: summary.totalExpense,
          staffSalary: summary.staffSalary,
          otherExpense: summary.otherExpense,
          netProfit: summary.netProfit
        }}
        selectedMonth={selectedMonth}
        cashReserveNote={activeReserveEntry?.note}
        lang={lang}
        onClose={() => setReceiptState(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
