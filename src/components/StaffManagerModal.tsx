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
  Sparkles
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { Language, QuickHisabOwner, StaffAccount, StaffTransaction, UserSession } from '../types';
import { initialQuickHisabOwners } from '../data/initialData';
import { formatCurrency, toBengaliNumber, toEnglishNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { compressImage } from '../utils/imageCompressor';
import { savePersistentImage } from '../utils/imageStorage';
import { useSubViewBack } from '../utils/useSubViewBack';
import { doesOwnerMatchAccount, isActualStaffAccount, isNonStaffRoleAccount, isOwnerRoleAccount, normalizePersonName } from '../utils/ownerDueSync';
import { canModifyOwnedRecord, formatRemainingCountdown, getActorStamp, hasSubAdminPermission, normalizePhoneNumber } from '../utils/permissions';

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
  const [printingMonth, setPrintingMonth] = useState<string>(() => getCurrentYearMonth());

  // Custom Confirmation & Toast States
  const [deletingStaff, setDeletingStaff] = useState<StaffAccount | null>(null);
  const [deletingTx, setDeletingTx] = useState<{ staffId: string; txId: string; note: string; amount: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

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
  const [dueViewMode, setDueViewMode] = useState<'due' | 'settled'>('due');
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

  // Compute accounting metrics for an account for a given month ('all' or 'YYYY-MM')
  const getAccountMonthlyMetrics = (acc: StaffAccount, monthKey: string) => {
    const allTxs = acc.transactions || [];
    if (monthKey === 'all') {
      const txDue = allTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (t.amount || 0), 0);
      const txCollected = allTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (t.amount || 0), 0);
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

    // Specific month YYYY-MM (e.g. 2026-10 or 2026-11)
    const startDate = `${monthKey}-01`;
    const pastTxs = allTxs.filter((t) => (t.date || '') < startDate);
    const pastDue = pastTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (t.amount || 0), 0);
    const pastColl = pastTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (t.amount || 0), 0);
    const openingBalance = Math.max(0, pastDue - pastColl);

    const monthTxs = allTxs.filter((t) => (t.date || '').startsWith(monthKey));
    const periodDue = monthTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (t.amount || 0), 0);
    const periodCollected = monthTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (t.amount || 0), 0);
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

  // Sort transactions chronologically: Oldest first (top), newest last (bottom)
  const getSortedTransactions = (txs: StaffTransaction[] = []) => {
    return [...txs].sort((a, b) => {
      const timeA = a.created || (new Date(a.date).getTime());
      const timeB = b.created || (new Date(b.date).getTime());
      return timeA - timeB; // Ascending: Earlier entries first (top), later entries last (bottom)
    });
  };

  // Universal device hardware/browser back button for inner sub-views (LIFO unwinding)
  const staffSubViewDepth =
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
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isAddStaffOpen, entryStaff, editingTx, selectedStaff, isPrintingReport, deletingStaff, deletingTx, onClose]);

  // Accounts with active company due vs settled accounts (based on selectedMonth or all-time)
  const accountsWithDue = useMemo(
    () => accounts.filter((a) => {
      const m = getAccountMonthlyMetrics(a, selectedMonth);
      return m.closingDue > 0;
    }),
    [accounts, selectedMonth]
  );

  const settledAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        const m = getAccountMonthlyMetrics(a, selectedMonth);
        return m.closingDue <= 0 && (m.periodDue > 0 || m.periodCollected > 0 || m.openingBalance > 0);
      }),
    [accounts, selectedMonth]
  );

  const getReportAccountsForMonth = (monthKey: string) =>
    accounts.filter((a) => {
      const m = getAccountMonthlyMetrics(a, monthKey);
      return (
        m.closingDue !== 0 ||
        m.periodDue > 0 ||
        m.periodCollected > 0 ||
        m.openingBalance !== 0 ||
        (monthKey === 'all' && ((a.totalDue || 0) > 0 || (a.totalCollected || 0) > 0 || (a.transactions || []).length > 0))
      );
    });

  const reportAccounts = useMemo(
    () => getReportAccountsForMonth(selectedMonth),
    [accounts, selectedMonth]
  );

  // Aggregate totals across company due accounts for the selected month or all time
  const periodTotals = useMemo(() => {
    let dueSum = 0;
    let collSum = 0;
    let remainingSum = 0;
    accounts.forEach((a) => {
      const m = getAccountMonthlyMetrics(a, selectedMonth);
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

  // Filter visible due accounts by search query
  const activeTabAccounts = dueViewMode === 'settled' ? settledAccounts : accountsWithDue;
  const filteredAccounts = activeTabAccounts.filter(a => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (a.name || '').toLowerCase().includes(q) ||
      (a.phone || '').toLowerCase().includes(q) ||
      (a.role || '').toLowerCase().includes(q)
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

    const initDueVal = parseFloat(toEnglishNumber(initialDue).replace(/,/g, '')) || 0;

    let updatedList: StaffAccount[] = [];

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
            role: staffRole.trim(),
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
        onLogAction('Updated Account', 'হিসাব তথ্য পরিবর্তন', `${staffName.trim()} (${staffPhone.trim()})`);
      }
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

      if (initDueVal <= 0) {
        showToast(
          isBn
            ? 'কোম্পানি পাওনা তালিকায় যুক্ত করতে পাওনার পরিমাণ (৳) লিখুন'
            : 'Please enter a valid company due amount'
        );
        return;
      }

      sounds.playSuccess();
      const nowIso = new Date().toISOString();
      const todayStr = nowIso.split('T')[0];
      const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      if (existingTargetAcc) {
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

        const allowAccountMetadataUpdate = canModifyAccount(existingTargetAcc, Date.now());
        updatedList = accounts.map((a) => {
          if (a.id !== existingTargetAcc.id) return a;
          const nextTxs = [...(a.transactions || []), dueTx];
          const newTotalDue = nextTxs.filter((t) => t.type === 'due').reduce((s, t) => s + (t.amount || 0), 0);
          const newTotalCollected = nextTxs.filter((t) => t.type === 'collection').reduce((s, t) => s + (t.amount || 0), 0);
          return {
            ...a,
            ...(allowAccountMetadataUpdate
              ? {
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
      } else {
        const newAccountId = `staff-${Date.now()}`;
        const createdMs = Date.now();
        const initialTx: StaffTransaction[] = [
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
        ];

        const newAccount: StaffAccount = {
          id: newAccountId,
          name: staffName.trim(),
          phone: staffPhone.trim() || '01700000000',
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
          onLogAction('Added Company Due Account', 'নতুন কোম্পানি পাওনা হিসাব যোগ', `${staffName.trim()} (${staffRole.trim()}): ৳${initDueVal}`);
        }
        showToast(`"${staffName.trim()}" এর কোম্পানি পাওনা হিসাব তৈরি হয়েছে!`);
      }
    }

    const sanitizedList: StaffAccount[] = JSON.parse(JSON.stringify(updatedList));
    setAccounts(sanitizedList);
    onSaveStaffAccounts(sanitizedList);
    setDueViewMode('due');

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
    setStaffRole(picked.role || 'লাইন টেকনিশিয়ান');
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
    setStaffRole('মালিক / অংশীদার');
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

  // Request Delete Staff Account (Open Custom Dialog)
  const handleRequestDeleteStaff = (staff: StaffAccount) => {
    if (!canModifyAccount(staff, Date.now())) {
      showToast(
        isBn
          ? 'শুধুমাত্র নিজের তৈরি হিসাব ৩০ মিনিটের মধ্যে ডিলিট করা যাবে'
          : 'You can only delete accounts you created within 30 minutes'
      );
      return;
    }
    sounds.playTap();
    setDeletingStaff(staff);
    window.history.pushState({ staffModal: 'deleteStaff' }, '');
  };

  // Confirm Delete Staff Account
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
    const updated = accounts.filter(a => a.id !== staffId);
    setAccounts(updated);
    if (onDeleteStaffAccount) {
      onDeleteStaffAccount(staffId);
    } else {
      onSaveStaffAccounts(updated);
    }
    if (selectedStaff?.id === staffId) setSelectedStaff(null);
    if (onLogAction) {
      onLogAction('Deleted Staff', 'স্টাফ অ্যাকাউন্ট বাতিল', `Name: ${staffName}`);
    }
    setDeletingStaff(null);
    showToast(`"${staffName}" স্টাফ অ্যাকাউন্ট সফলভাবে মুছে ফেলা হয়েছে!`);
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
    setEntryUserName(staff.userCode || '');
    setEntryCustomerName(isOwnerRoleAccount(staff) ? staff.name : '');
    setEntryAddress(staff.address || '');
    setEntryReference(staff.reference || '');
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

  // Print & PDF Export Handler (Supports selected month)
  const handlePrintPDF = (staffArg?: StaffAccount | null | any, monthArg?: string) => {
    try {
      sounds.playSuccess();
      const validStaff = (staffArg && typeof staffArg === 'object' && 'id' in staffArg && 'name' in staffArg && !('nativeEvent' in staffArg)) ? staffArg : null;
      setPrintingStaff(validStaff);
      const targetMonth = monthArg || (validStaff ? staffDetailMonth : selectedMonth);
      setPrintingMonth(targetMonth);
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

  // Direct File Download Handler (Supports selected month & multi-page print)
  const handleDownloadDirectFile = (staffArg?: StaffAccount | null, monthArg?: string) => {
    sounds.playSuccess();
    const targetStaff = staffArg || printingStaff;
    const targetMonth = monthArg || (targetStaff ? staffDetailMonth : selectedMonth);
    const monthLabel = formatMonthLabelBn(targetMonth);
    const docTitle = targetStaff ? `${targetStaff.name}_হিসাব_রিপোর্ট_${targetMonth}` : `কোম্পানি_পাওনা_রিপোর্ট_${targetMonth}`;
    const filename = `${docTitle}_${new Date().toISOString().split('T')[0]}.html`;

    const staffMetrics = targetStaff ? getAccountMonthlyMetrics(targetStaff, targetMonth) : null;
    const sortedTxs = targetStaff && staffMetrics ? getSortedTransactions(staffMetrics.transactions) : [];
    const targetAccounts = !targetStaff ? getReportAccountsForMonth(targetMonth) : [];
    const overallTotals = targetAccounts.reduce(
      (acc, st) => {
        const m = getAccountMonthlyMetrics(st, targetMonth);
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
        ${targetStaff ? `ব্যক্তিগত হিসাব খাতা অডিট রিপোর্ট - ${targetStaff.name} (${targetStaff.role})` : 'কালেকশন ও কোম্পানি পাওনা সার্বিক অডিট রিপোর্ট'}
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
            const m = getAccountMonthlyMetrics(st, targetMonth);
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
  const handleExportStaffExcel = (staff: StaffAccount, monthKey?: string) => {
    sounds.playSuccess();
    const targetMonth = monthKey || staffDetailMonth || 'all';
    const metrics = getAccountMonthlyMetrics(staff, targetMonth);
    const monthLabel = formatMonthLabelBn(targetMonth);
    
    const rows: any[] = [];
    rows.push(['প্রত্যাশা ক্যাবল নেটওয়ার্ক - স্টাফ লেনদেন হিসাব খাতা']);
    rows.push([`নাম: ${staff.name}`, `পদবী: ${staff.role}`, `ফোন: ${staff.phone || '-'}`]);
    rows.push([`হিসাবের মাস / সময়কাল: ${monthLabel}`, `ডাউনলোড তারিখ: ${new Date().toLocaleDateString('bn-BD')}`]);
    rows.push([]);
    rows.push(['ক্রমিক', 'তারিখ', 'ইউজার কোড', 'নাম / বিবরণ', 'ঠিকানা', 'টাকা (৳)', 'রেফারেন্স', 'ধরণ']);

    let serial = 1;
    if (metrics.openingBalance > 0) {
      rows.push([
        serial++,
        targetMonth !== 'all' ? `${targetMonth}-01` : '-',
        '-',
        'পূর্ববর্তী মাসের জের / বকেয়া স্থানান্তর',
        '-',
        metrics.openingBalance,
        'পূর্বের হিসাব',
        'প্রারম্ভিক জের'
      ]);
    }

    const sortedTxs = getSortedTransactions(metrics.transactions);
    sortedTxs.forEach((tx) => {
      rows.push([
        serial++,
        tx.date || '-',
        tx.userName || '-',
        tx.customerName || tx.note || '-',
        tx.customerAddress || '-',
        tx.amount || 0,
        tx.reference || '-',
        tx.type === 'due' ? 'কোম্পানি পাওনা' : 'কালেকশন জমা'
      ]);
    });

    rows.push([]);
    rows.push(['সারসংক্ষেপ হিসাব:']);
    if (metrics.openingBalance > 0) {
      rows.push(['পূর্ববর্তী মাসের জের', '', '', '', '', metrics.openingBalance]);
    }
    rows.push(['এই মাসের নতুন পাওনা', '', '', '', '', metrics.periodDue]);
    rows.push(['এই মাসের কালেকশন জমা', '', '', '', '', metrics.periodCollected]);
    rows.push(['সমাপনী অবশিষ্ট পাওনা', '', '', '', '', metrics.closingDue]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'হিসাব খাতা');
    
    const cleanName = staff.name.replace(/[^a-zA-Z0-9\u0980-\u09FF]/g, '_');
    XLSX.writeFile(wb, `Protyasha_Ledger_${cleanName}_${targetMonth}.xlsx`);
    showToast(isBn ? 'এক্সেল ফাইল ডাউনলোড সম্পন্ন হয়েছে!' : 'Excel file downloaded successfully!');
  };

  // Export Overall Company Dues to Excel (.xlsx)
  const handleExportOverallExcel = (monthKey?: string) => {
    sounds.playSuccess();
    const targetMonth = monthKey || selectedMonth || 'all';
    const monthLabel = formatMonthLabelBn(targetMonth);
    const targetAccounts = getReportAccountsForMonth(targetMonth);
    const rows: any[] = [];
    rows.push(['প্রত্যাশা ক্যাবল নেটওয়ার্ক - কালেকশন ও কোম্পানি পাওনা সার্বিক হিসাব']);
    rows.push([`হিসাবের মাস / সময়কাল: ${monthLabel}`, `ডাউনলোড তারিখ: ${new Date().toLocaleDateString('bn-BD')}`]);
    rows.push([]);
    rows.push(['ক্রমিক', 'নাম ও পদবী', 'ফোন নম্বর', 'পূর্বের জের (৳)', 'নতুন পাওনা (৳)', 'কালেকশন জমা (৳)', 'অবশিষ্ট পাওনা (৳)']);

    let sumOpen = 0;
    let sumDue = 0;
    let sumColl = 0;
    let sumClose = 0;

    targetAccounts.forEach((st, idx) => {
      const m = getAccountMonthlyMetrics(st, targetMonth);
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
    XLSX.writeFile(wb, `Protyasha_Company_Dues_${targetMonth}.xlsx`);
    showToast(isBn ? 'সার্বিক এক্সেল ফাইল ডাউনলোড সম্পন্ন হয়েছে!' : 'Overall Excel file downloaded!');
  };

  const printOverallAccounts = getReportAccountsForMonth(printingMonth);
  const printOverallTotals = printOverallAccounts.reduce(
    (acc, st) => {
      const m = getAccountMonthlyMetrics(st, printingMonth);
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
              {printingStaff ? `ব্যক্তিগত হিসাব খাতা অডিট রিপোর্ট - ${printingStaff.name}` : 'কালেকশন ও কোম্পানি পাওনা খাতা অডিট রিপোর্ট'}
            </p>
            <p className="text-[11px] text-slate-500">
              হেড অফিস: ইসলামপুর ও জামালপুর অঞ্চল | হেল্পলাইন: ০১৭৭৭-৮৭৭২০৭
            </p>
          </div>
          <div className="text-right">
            <span className="px-3 py-1 bg-slate-900 text-white font-extrabold text-xs rounded-md inline-block">
              অফিসিয়াল রিপোর্ট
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
          const printingStaffMetrics = getAccountMonthlyMetrics(printingStaff, printingMonth);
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
                      const m = getAccountMonthlyMetrics(st, printingMonth);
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
              onClick={() => handleDownloadDirectFile(printingStaff, printingMonth)}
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
      <div className="print:hidden fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950 flex flex-col select-none animate-in slide-in-from-bottom duration-200">
        {/* Main Top Header */}
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 h-14 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 flex items-center justify-center text-[#E52E2E]">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-none">
                {isBn ? 'কালেকশন ও কোম্পানি পাওনা' : 'Collection & Company Dues'}
              </h2>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                {isBn ? 'স্টাফ, মালিক ও সদস্যদের পাওনা হিসাব খাতা' : 'Individual Dues & Collection Ledger'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Cloud Sync Status Indicator */}
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold border border-emerald-200 dark:border-emerald-800">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>ক্লাউড সিঙ্ক সক্রিয়</span>
          </div>

          {/* Export to Excel Button */}
          <button
            onClick={() => handleExportOverallExcel(selectedMonth)}
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5 border border-emerald-200 dark:border-emerald-800 active:scale-95 transition-all cursor-pointer"
            title={isBn ? 'সার্বিক এক্সেল ফাইল ডাউনলোড' : 'Export Excel'}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span className="hidden md:inline">{isBn ? 'এক্সেল' : 'Excel'}</span>
          </button>

          {/* PDF Report Download Button */}
          <button
            onClick={() => handlePrintPDF(null, selectedMonth)}
            className="h-9 px-2.5 sm:px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 active:scale-95 transition-all cursor-pointer"
            title={isBn ? 'পিডিএফ রিপোর্ট ও প্রিন্ট' : 'Download PDF Report'}
          >
            <FileText className="w-4 h-4 text-rose-500" />
            <span className="hidden sm:inline">{isBn ? 'পিডিএফ রিপোর্ট' : 'PDF Report'}</span>
          </button>

          {/* Add Due / Account Button */}
          {canAddDues && (
            <button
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
              className="h-9 px-3 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 transition-all"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>{isBn ? 'পাওনা যোগ' : 'Add Due'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Body Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-28">
        
        {/* Month History & Navigation Filter Toolbar */}
        <div className="bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-2xl bg-rose-500/10 text-[#E52E2E] flex items-center justify-center font-bold shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  {isBn ? 'হিসাবের মাস ও হিস্টোরি খাতা' : 'Accounting Month & History'}
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isBn 
                    ? selectedMonth === 'all'
                      ? 'সকল মাসের সর্বমোট পাওনা ও কালেকশন হিসাব প্রদর্শিত হচ্ছে'
                      : 'পূর্ববর্তী মাসের জের সহ এই মাসের সকল হিসাব, হিস্টোরি ও সমাপনী বকেয়া'
                    : 'Monthly ledger with carried opening dues & collections'}
                </p>
              </div>
            </div>

            {/* Single Unified Month Selector & HTML Download */}
            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
              <select
                value={selectedMonth}
                onChange={(e) => {
                  sounds.playTap();
                  setSelectedMonth(e.target.value);
                }}
                className="text-xs font-bold bg-rose-50 dark:bg-slate-800 border border-rose-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-rose-800 dark:text-slate-100 focus:outline-none focus:border-rose-500 cursor-pointer"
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
                onClick={() => handleDownloadDirectFile(null, selectedMonth)}
                className="h-8 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1 active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                title={isBn ? 'এইচটিএমএল রিপোর্ট ফাইল ডাউনলোড' : 'Download HTML File'}
              >
                <Download className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden md:inline">{isBn ? 'ফাইল' : 'HTML'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Total Summary Cards Banner */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
          
          {/* 1. Total Dues */}
          <div className="p-3 sm:p-4 rounded-3xl bg-gradient-to-br from-rose-500/10 via-rose-500/5 to-transparent border border-rose-200 dark:border-rose-900/40">
            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">
              {isBn ? 'কোম্পানি পাওনা' : 'Total Dues'}
            </span>
            <h3 className="text-base sm:text-xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
              {formatCurrency(totalDues, lang)}
            </h3>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {selectedMonth === 'all'
                ? isBn ? 'সর্বমোট কোম্পানি পাওনা' : 'All-time Due'
                : isBn ? `${formatMonthLabelBn(selectedMonth)} এর পাওনা` : 'Selected Month Due'}
            </p>
          </div>

          {/* 2. Total Collected */}
          <div className="p-3 sm:p-4 rounded-3xl bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent border border-emerald-200 dark:border-emerald-900/40">
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
              {isBn ? 'মোট কালেকশন' : 'Total Collected'}
            </span>
            <h3 className="text-base sm:text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
              {formatCurrency(totalCollected, lang)}
            </h3>
            <p className="text-[10px] text-slate-400 mt-0.5">
              {selectedMonth === 'all'
                ? isBn ? 'সর্বমোট আদায় হয়েছে' : 'All-time Collected'
                : isBn ? `${formatMonthLabelBn(selectedMonth)} এ আদায়` : 'Month Collected'}
            </p>
          </div>

          {/* 3. Net Balance */}
          <div className="p-3 sm:p-4 rounded-3xl bg-gradient-to-br from-blue-500/10 via-indigo-500/5 to-transparent border border-blue-200 dark:border-blue-900/40">
            <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider block">
              {isBn ? 'অবশিষ্ট পাওনা' : 'Net Due'}
            </span>
            <h3 className="text-base sm:text-xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
              {formatCurrency(netRemainingDue, lang)}
            </h3>
            <p className="text-[10px] text-slate-400 mt-0.5">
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

        {/* Filter Tabs: Only Due Accounts vs Settled */}
        {settledAccounts.length > 0 && (
          <div className="grid grid-cols-2 gap-2 p-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs">
            <button
              type="button"
              onClick={() => setDueViewMode('due')}
              className={`h-9 rounded-xl text-xs font-bold transition-all ${
                dueViewMode === 'due'
                  ? 'bg-[#E52E2E] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isBn ? `বকেয়া পাওনা (${accountsWithDue.length} জন)` : `With Due (${accountsWithDue.length})`}
            </button>
            <button
              type="button"
              onClick={() => setDueViewMode('settled')}
              className={`h-9 rounded-xl text-xs font-bold transition-all ${
                dueViewMode === 'settled'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isBn ? `পরিশোধিত (${settledAccounts.length} জন)` : `Settled (${settledAccounts.length})`}
            </button>
          </div>
        )}

        {/* Company Due Accounts Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#E52E2E]" />
              <span>
                {dueViewMode === 'settled'
                  ? isBn
                    ? `পরিশোধিত তালিকা (${filteredAccounts.length} জন)`
                    : `Settled Accounts (${filteredAccounts.length})`
                  : isBn
                  ? `কোম্পানি পাওনা তালিকা (${filteredAccounts.length} জন)`
                  : `Company Due List (${filteredAccounts.length})`}
              </span>
            </h3>
            <span className="text-[10px] text-slate-400">
              {isBn ? 'কার্ডে ট্যাপ করে বিস্তারিত দেখুন' : 'Tap card for full ledger'}
            </span>
          </div>

          {filteredAccounts.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800">
              <Users className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                {dueViewMode === 'settled'
                  ? isBn
                    ? 'কোনো পরিশোধিত হিসাব পাওয়া যায়নি'
                    : 'No settled accounts found'
                  : isBn
                  ? 'বর্তমানে কারো কাছে কোনো কোম্পানি পাওনা নেই'
                  : 'No active company dues found'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredAccounts.map((staff) => {
                const cardMetrics = getAccountMonthlyMetrics(staff, selectedMonth);
                const cardTotalDue = selectedMonth === 'all' 
                  ? (staff.totalDue || 0) 
                  : (cardMetrics.openingBalance + cardMetrics.periodDue);
                const cardCollected = selectedMonth === 'all' 
                  ? (staff.totalCollected || 0) 
                  : cardMetrics.periodCollected;
                const cardRemaining = selectedMonth === 'all' 
                  ? (staff.remainingDue || 0) 
                  : cardMetrics.closingDue;
                const duePercent = cardTotalDue > 0 
                  ? Math.min(100, Math.round((cardCollected / cardTotalDue) * 100)) 
                  : 100;
                const isOwnerAcc = isOwnerRoleAccount(staff);
                const isNonStaffAcc = isNonStaffRoleAccount(staff);

                return (
                  <div
                    key={staff.id}
                    className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    {/* Top Row: Photo + Info + Actions */}
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        {/* Clickable Profile Info */}
                        <div 
                          onClick={() => {
                            sounds.playTap();
                            setStaffDetailMonth(selectedMonth);
                            setSelectedStaff(staff);
                            window.history.pushState({ staffModal: 'detail' }, '');
                          }}
                          className="flex items-center gap-3 cursor-pointer group flex-1"
                        >
                          {/* Photo Avatar */}
                          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-amber-500 p-0.5 shrink-0 shadow-xs group-hover:scale-105 transition-transform">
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

                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                                {staff.name}
                              </h4>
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
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{staff.phone}</span>
                            </p>
                          </div>
                        </div>

                        {/* Actions (PDF Report, Edit, Delete) */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePrintPDF(staff, selectedMonth);
                            }}
                            className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-900/60 flex items-center justify-center active:scale-95"
                            title={isBn ? 'পিডিএফ রিপোর্ট ডাউনলোড' : 'PDF Report'}
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {canModifyAccount(staff) && (
                            <>
                              <button
                                onClick={() => handleOpenEditStaff(staff)}
                                className="w-7 h-7 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-95"
                                title="তথ্য পরিবর্তন"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleRequestDeleteStaff(staff)}
                                className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center hover:bg-rose-100 active:scale-95"
                                title="মুছে ফেলুন"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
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
        const detailMetrics = getAccountMonthlyMetrics(selectedStaff, staffDetailMonth);
        const sortedDetailTxs = getSortedTransactions(detailMetrics.transactions);
        const showTxActionCol =
          isAdmin ||
          (isSubAdmin &&
            hasSubAdminPermission(user, 'staffManager') &&
            sortedDetailTxs.some((t) => canModifyTx(t)));

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 select-none animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-t-[32px] sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
              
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
                  <div className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200 dark:border-emerald-800">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>ক্লাউড সিঙ্ক</span>
                  </div>

                  {/* Print / PDF Button */}
                  <button
                    onClick={() => handlePrintPDF(selectedStaff, staffDetailMonth)}
                    className="h-8 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1 border border-rose-200/60 dark:border-rose-900/40 active:scale-95 transition-all cursor-pointer"
                    title={isBn ? 'এই স্টাফের পিডিএফ প্রিন্ট' : 'Print PDF'}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                  </button>

                  {/* Excel Export Button */}
                  <button
                    onClick={() => handleExportStaffExcel(selectedStaff, staffDetailMonth)}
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

              {/* Single Clean Month History Selector Bar inside Ledger */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <History className="w-3.5 h-3.5 text-rose-500" />
                    <span>{isBn ? 'হিসাবের মাস নির্বাচন:' : 'Select Month:'}</span>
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
                    <span>{isBn ? 'লেনদেন ইতিহাস খাতা' : 'Ledger Transactions'}</span>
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
                            {showTxActionCol && (
                              <td className="p-2 border border-slate-200 dark:border-slate-700 text-center text-slate-400">
                                —
                              </td>
                            )}
                          </tr>
                        )}

                        {sortedDetailTxs.map((tx, idx) => {
                          const txMod = canModifyOwnedRecord(tx, user, 'staffManager', nowMs);
                          const allowRowAction = isAdmin || txMod.allowed;
                          const serialNo = idx + 1 + (detailMetrics.openingBalance > 0 ? 1 : 0);
                          return (
                            <tr key={tx.id} className="border-b border-slate-100 dark:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                              <td className="p-2 border border-slate-200 dark:border-slate-700 font-bold">{toBengaliNumber(serialNo)}</td>
                              <td className="p-2 border border-slate-200 dark:border-slate-700 whitespace-nowrap">{tx.date}</td>
                              <td className="p-2 border border-slate-200 dark:border-slate-700 font-medium">{tx.userName || '-'}</td>
                              <td className="p-2 border border-slate-200 dark:border-slate-700 font-medium">{tx.customerName || tx.note || '-'}</td>
                              <td className="p-2 border border-slate-200 dark:border-slate-700">{tx.customerAddress || '-'}</td>
                              <td className="p-2 border border-slate-200 dark:border-slate-700 font-bold whitespace-nowrap">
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
                          <td colSpan={showTxActionCol ? 3 : 2} className="p-2 text-center">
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
                        if (owner.address) setEntryAddress(owner.address.trim());
                      }
                    } else if (val.startsWith('staff:')) {
                      const sid = val.slice(6);
                      const st = staffRoster.find((s) => String(s.id) === sid);
                      if (st) {
                        sounds.playTap();
                        setEntryCustomerName(st.name.trim());
                        if (st.address) setEntryAddress(st.address.trim());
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
                {editingStaff ? 'হিসাবের তথ্য পরিবর্তন করুন' : 'নতুন কোম্পানি পাওনা যোগ করুন'}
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
                মোবাইল নম্বর *
              </label>
              <input
                type="text"
                required
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                placeholder="যেমন: 01777877207"
                className="w-full h-10 px-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Role / Designation Dropdown */}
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
                <option value="মালিক / অংশীদার">মালিক / অংশীদার (Owner / Partner - লভ্যাংশ থেকে কর্তন)</option>
                <option value="সাধারণ সদস্য / গ্রাহক">সাধারণ সদস্য / গ্রাহক (General Member / Customer - স্টাফ নয়)</option>
                <option value="অন্যান্য">অন্যান্য (Other - স্টাফ নয়)</option>
              </select>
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

            {/* Initial Due Amount (Only when creating/adding due) */}
            {!editingStaff && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  কোম্পানি পাওনার পরিমাণ (৳) *
                </label>
                <input
                  type="text"
                  required
                  value={initialDue}
                  onChange={(e) => setInitialDue(e.target.value)}
                  placeholder="যেমন: ১০০০"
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
              <span>{editingStaff ? 'তথ্য আপডেট করুন' : 'পাওনা ও হিসাব সংরক্ষণ করুন'}</span>
            </button>

          </form>
        </div>
      )}

      {/* Floating Toast Notification Popup Banner */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[120] bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-top duration-200">
          <CheckCircle2 className="w-4.5 h-4.5 text-emerald-400 shrink-0" />
          <span className="text-xs font-bold">{toastMessage}</span>
        </div>
      )}

      {/* Modal 4: Custom Delete Account Confirmation Popup (No native alert/confirm) */}
      {deletingStaff && (
        <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 select-none animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4 animate-in zoom-in-95 duration-200">
            
            <div className="w-14 h-14 rounded-full bg-rose-500/15 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7 stroke-[2.2]" />
            </div>

            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                হিসাব অ্যাকাউন্ট মুছে ফেলার সম্মতি
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 font-medium leading-relaxed">
                আপনি কি <span className="font-bold text-rose-600 dark:text-rose-400">"{deletingStaff.name}"</span> ({deletingStaff.role}) এর সকল পাওনা ও লেনদেন খাতা স্থায়ীভাবে মুছে ফেলতে চান?
              </p>
            </div>

            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 rounded-2xl border border-rose-200/60 dark:border-rose-900/40 text-[11px] text-rose-700 dark:text-rose-300 font-bold text-left flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>সতর্কতা: এটি স্থায়ীভাবে মুছে যাবে এবং সার্ভার থেকে কোনো ডেটা রিকভার করা সম্ভব নয়।</span>
            </div>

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
                <span>হ্যাঁ, ডিলিট করুন</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal 5: Custom Delete Transaction Confirmation Popup */}
      {deletingTx && (
        <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 select-none animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4 animate-in zoom-in-95 duration-200">
            
            <div className="w-12 h-12 rounded-full bg-rose-500/15 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6 stroke-[2.2]" />
            </div>

            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                লেনদেন রসিদ মুছে ফেলা
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 font-medium">
                আপনি কি <span className="font-bold text-slate-900 dark:text-white">"{deletingTx.note}"</span> (৳{deletingTx.amount}) এন্ট্রিটি মুছে ফেলতে চান?
              </p>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
                className="flex-1 h-10 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs transition-all"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTx}
                className="flex-1 h-10 rounded-2xl bg-rose-600 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-md"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>মুছে ফেলুন</span>
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
    </>
  );
};
