import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { TransactionType } from '../types';
import { 
  INCOME_CATEGORIES, 
  EXPENSE_CATEGORIES, 
  PAYMENT_METHODS, 
  QUICK_TEMPLATES,
  parseNumber,
  getPrevMonthKey
} from '../data/categories';
import { 
  PlusCircle, 
  Check, 
  Tag, 
  Calendar, 
  CreditCard, 
  FileText,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Edit2,
  ShieldCheck,
  Zap,
  RefreshCw,
  Calculator,
  Users,
  AlertCircle,
  CheckCircle2,
  Download
} from 'lucide-react';
import { showToast } from '../../../utils/uiFeedback';
import { ALL_MONTHS, getActiveSheetLink } from '../../billManager/constants';
import { fetchSheetRecordsFast } from '../../billManager/utils';
import { safeStorage } from '../../../utils/safeStorage';

interface TransactionFormProps {
  onAddTransaction: (data: {
    type: TransactionType;
    description: string;
    category: string;
    amount: number;
    date: string;
    paymentMethod: string;
    note?: string;
  }) => Promise<boolean>;
  isSubmitting: boolean;
  selectedMonth?: string;
  initialType?: TransactionType;
  initialCategory?: string;
  isOpenInitially?: boolean;
  onToggleOpen?: (isOpen: boolean) => void;
  isAdminLoggedIn?: boolean;
  onRequireLogin?: () => void;
}

const ANIMATED_PROMPTS = [
  '✨ নতুন আয় বা ব্যয়ের হিসাব এন্ট্রি করতে এখানে চাপ দিন ✍️',
  '📶 ইন্টারনেট বিল, ডিস বিল বা বকেয়া কালেকশন যোগ করুন ⚡',
  '🌐 ব্যান্ডউইথ বিল, বিদ্যুৎ, কেবল ও বিজ্ঞাপন প্রচার খরচ লিখুন 📑',
  '💰 ক্লিক করলেই এন্ট্রি ফর্ম চলে আসবে — কোনো ডেটা হারাবে না 🔒'
];

const DRAFT_STORAGE_KEY = 'aay_byay_form_draft_v2';

export const TransactionForm: React.FC<TransactionFormProps> = ({
  onAddTransaction,
  isSubmitting,
  selectedMonth,
  initialType = 'income',
  initialCategory,
  isOpenInitially = false,
  onToggleOpen,
  isAdminLoggedIn = true,
  onRequireLogin
}) => {
  // Form visibility state: Default to false as requested ("নতুন লেনদেন এন্ট্রি ফরম দেখাবে না লেখা এনিমেশন হবে চাপ দিলে ফর্ম আসবে")
  const [isOpen, setIsOpen] = useState(isOpenInitially);

  // Animated text index & typewriter effect
  const [promptIndex, setPromptIndex] = useState(0);

  // Form Fields (load from draft if available to ensure "ডেটা হারাবে না")
  const [type, setType] = useState<TransactionType>(initialType);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(
    initialCategory || (initialType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0])
  );
  const [customCategory, setCustomCategory] = useState('');
  const [date, setDate] = useState(() => {
    const now = new Date();
    const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (selectedMonth && selectedMonth !== currentYM) {
      const dayStr = String(now.getDate()).padStart(2, '0');
      return `${selectedMonth}-${dayStr}`;
    }
    return now.toISOString().split('T')[0];
  });

  // Sync date when selectedMonth changes
  useEffect(() => {
    if (selectedMonth) {
      const now = new Date();
      const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      if (selectedMonth === currentYM) {
        setDate(now.toISOString().split('T')[0]);
      } else if (!date.startsWith(selectedMonth)) {
        const dayStr = String(now.getDate()).padStart(2, '0');
        setDate(`${selectedMonth}-${dayStr}`);
      }
    }
  }, [selectedMonth]);
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0]);
  const [note, setNote] = useState('');
  const [showMoreFields, setShowMoreFields] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  
  // Internet Bill Component States
  const [billGrandTotal, setBillGrandTotal] = useState<string>('');
  const [billDeduction, setBillDeduction] = useState<string>('');
  const [billDue, setBillDue] = useState<string>('');
  const [isFetchingSummary, setIsFetchingSummary] = useState(false);
  const [fetchError, setFetchError] = useState<{ message: string; needsAuth?: boolean; target?: string } | null>(null);
  const [showJsonPaste, setShowJsonPaste] = useState(false);
  const [billSyncStatus, setBillSyncStatus] = useState<{
    month: string;
    count: number;
    grandTotal: number;
    totalDue: number;
    totalPay: number;
    source: 'live' | 'cache' | 'api';
  } | null>(null);

  const fetchRequestIdRef = useRef(0);
  const lastAutoSyncKeyRef = useRef<string>('');

  const activeMonthYM = useMemo(() => {
    if (date && /^\d{4}-\d{2}/.test(date)) {
      return date.substring(0, 7);
    }
    if (selectedMonth && /^\d{4}-\d{2}/.test(selectedMonth)) {
      return selectedMonth.substring(0, 7);
    }
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, [date, selectedMonth]);

  const activeBnMonth = useMemo(() => {
    const monthPart = parseInt((activeMonthYM.split('-')[1] || ''), 10);
    return monthPart >= 1 && monthPart <= 12 ? ALL_MONTHS[monthPart - 1] : '';
  }, [activeMonthYM]);

  const isBillAutoCategory =
    category === 'মাসিক ইন্টারনেট বিল' ||
    category === 'নেট সংযোগ' ||
    category === 'বকেয়া বিল';

  const effectiveTargetMonthYM = useMemo(() => {
    if (category === 'বকেয়া বিল') {
      return getPrevMonthKey(activeMonthYM);
    }
    return activeMonthYM;
  }, [category, activeMonthYM]);

  const effectiveTargetBnMonth = useMemo(() => {
    const monthPart = parseInt((effectiveTargetMonthYM.split('-')[1] || ''), 10);
    return monthPart >= 1 && monthPart <= 12 ? ALL_MONTHS[monthPart - 1] : '';
  }, [effectiveTargetMonthYM]);

  // Calculate Net Bill for auto-synced Bill Manager Pro categories
  useEffect(() => {
    if (isBillAutoCategory) {
      const gTotal = parseFloat(billGrandTotal) || 0;
      const deduct = parseFloat(billDeduction) || 0;
      const due = parseFloat(billDue) || 0;
      const net = Math.max(0, gTotal - deduct - due);
      setAmount(String(net));
    }
  }, [isBillAutoCategory, billGrandTotal, billDeduction, billDue]);

  const fetchSummaryData = useCallback(
    async (
      targetYM: string = activeMonthYM,
      isManual: boolean = false,
      targetCategory: string = category
    ) => {
      const reqId = ++fetchRequestIdRef.current;
      const resolvedYM =
        targetCategory === 'বকেয়া বিল' ? getPrevMonthKey(targetYM) : targetYM;
      const sheetService: 'নেট বিল' | 'নেট সংযোগ' | 'বকেয়া বিল' =
        targetCategory === 'নেট সংযোগ'
          ? 'নেট সংযোগ'
          : targetCategory === 'বকেয়া বিল'
          ? 'বকেয়া বিল'
          : 'নেট বিল';

      const monthPart = parseInt((resolvedYM.split('-')[1] || ''), 10);
      const targetBnMonth = monthPart >= 1 && monthPart <= 12 ? ALL_MONTHS[monthPart - 1] : '';

      setIsFetchingSummary(true);
      setFetchError(null);

      const applyBillTotals = (
        grandTotal: number,
        totalDue: number,
        count: number,
        source: 'live' | 'cache' | 'api',
        totalPay?: number
      ) => {
        const roundedGrand = Math.round(grandTotal);
        const roundedDue = Math.round(totalDue);
        const roundedPay = Math.round(totalPay ?? Math.max(0, roundedGrand - roundedDue));
        setBillGrandTotal(String(roundedGrand));
        setBillDue(String(roundedDue));
        setFetchError(null);
        setBillSyncStatus({
          month: targetBnMonth || resolvedYM,
          count,
          grandTotal: roundedGrand,
          totalDue: roundedDue,
          totalPay: roundedPay,
          source
        });
      };

      let hydratedFromCache = false;

      // 1. Instant local cache hydration from Bill Manager Pro storage
      if (targetBnMonth) {
        try {
          const cachedRaw = safeStorage.getItem(`bill_v4_${sheetService}_${targetBnMonth}`);
          if (cachedRaw) {
            const cachedRecs = JSON.parse(cachedRaw) as Array<{ pay?: number; due?: number }>;
            if (Array.isArray(cachedRecs) && cachedRecs.length > 0) {
              const totalPay = cachedRecs.reduce((s, r) => s + (Number(r.pay) || 0), 0);
              const totalDue = cachedRecs.reduce((s, r) => s + (Number(r.due) || 0), 0);
              const grandTotal = totalPay + totalDue;
              if (reqId !== fetchRequestIdRef.current) return;
              applyBillTotals(grandTotal, totalDue, cachedRecs.length, 'cache', totalPay);
              hydratedFromCache = true;
            }
          }
        } catch {
          // ignore cache parse errors
        }
      }

      const sheetUrl = targetBnMonth ? getActiveSheetLink(sheetService, targetBnMonth) : '';

      try {
        // 2. Live Google Sheet fetch via fast CSV Bill Manager pipeline
        if (sheetUrl) {
          const recs = await fetchSheetRecordsFast(sheetUrl, sheetService, { forceFresh: isManual });
          if (reqId !== fetchRequestIdRef.current) return;
          if (recs) {
            const totalPay = recs.reduce((s, r) => s + (r.pay || 0), 0);
            const totalDue = recs.reduce((s, r) => s + (r.due || 0), 0);
            const grandTotal = totalPay + totalDue;

            safeStorage.setItem(`bill_v4_${sheetService}_${targetBnMonth}`, JSON.stringify(recs));
            if (sheetService === 'নেট বিল') {
              try {
                const aggRaw = safeStorage.getItem('bill_monthly_aggregates');
                const parsedAgg = aggRaw ? JSON.parse(aggRaw) : { net: {}, dis: {} };
                const nextAgg = {
                  net: { ...(parsedAgg?.net || {}), [targetBnMonth]: totalPay },
                  dis: { ...(parsedAgg?.dis || {}) }
                };
                safeStorage.setItem('bill_monthly_aggregates', JSON.stringify(nextAgg));
              } catch {
                // ignore aggregates update failure
              }
            }

            applyBillTotals(grandTotal, totalDue, recs.length, 'live', totalPay);
            if (isManual) {
              showToast(
                recs.length > 0
                  ? `✅ ${targetBnMonth} মাসের ${sheetService} (${recs.length} জন) অটো আপডেট হয়েছে`
                  : `ℹ️ ${targetBnMonth} মাসের ${sheetService} শিট সংযুক্ত (০ জন গ্রাহক)`,
                recs.length > 0 ? 'success' : 'info'
              );
            }
            return;
          }
        }

        // 3. Secondary optional proxy fallback (only for মাসিক ইন্টারনেট বিল)
        if (sheetService === 'নেট বিল') {
          const proxyResponse = await fetch(`/api/ay-byay/external/summary?month=${encodeURIComponent(resolvedYM)}`, {
            headers: { 'Accept': 'application/json' }
          });
          if (reqId !== fetchRequestIdRef.current) return;

          const contentType = proxyResponse.headers.get('content-type') || '';
          if (proxyResponse.ok && contentType.includes('application/json')) {
            const proxyResult = await proxyResponse.json();
            const source = proxyResult.data || proxyResult;
            if (
              proxyResult.success !== false &&
              (source.grandTotal !== undefined || source.totalBill !== undefined || source.totalDue !== undefined)
            ) {
              const gTotal = Number(source.grandTotal ?? source.totalBill ?? source.total ?? source.totalPay ?? 0);
              const tDue = Number(source.totalDue ?? source.due ?? source.dueBill ?? source.dueAmount ?? 0);
              applyBillTotals(gTotal, tDue, Number(source.count || 0), 'api');
              if (isManual) {
                showToast(`✅ ${targetBnMonth || resolvedYM} মাসের বিল আপডেট হয়েছে`, 'success');
              }
              return;
            }
          }
        }

        if (!hydratedFromCache) {
          setBillGrandTotal('');
          setBillDue('');
          setBillSyncStatus(null);
          setFetchError({
            message: !sheetUrl
              ? `${targetBnMonth || resolvedYM} মাসের অনলাইন ${sheetService} শিট লিংক নেই — নিচে ম্যানুয়ালি লিখুন অথবা তারিখ থেকে সঠিক মাস বেছে নিন।`
              : `${targetBnMonth || resolvedYM} মাসের ${sheetService} ডেটা লোড করা যায়নি। নিচে ম্যানুয়ালি তথ্য দিন অথবা পুনরায় চেষ্টা করুন।`
          });
        }
      } catch {
        if (reqId !== fetchRequestIdRef.current) return;
        if (!hydratedFromCache) {
          setBillGrandTotal('');
          setBillDue('');
          setBillSyncStatus(null);
          setFetchError({
            message: 'অটো-লোড সার্ভার সংযোগ পাওয়া যায়নি। অনুগ্রহ করে ম্যানুয়ালি বিলের তথ্য দিন।'
          });
        }
      } finally {
        if (reqId === fetchRequestIdRef.current) {
          setIsFetchingSummary(false);
        }
      }
    },
    [activeMonthYM, category]
  );

  // Auto-sync Monthly Internet Bill, Net Connection, and Previous-Month Due Bill whenever form is open or real-time updates arrive
  useEffect(() => {
    if (!isOpen) {
      lastAutoSyncKeyRef.current = '';
      return;
    }
    if (type === 'income' && isBillAutoCategory) {
      const syncKey = `${activeMonthYM}:${category}`;
      if (lastAutoSyncKeyRef.current !== syncKey) {
        lastAutoSyncKeyRef.current = syncKey;
        fetchSummaryData(activeMonthYM, false, category);
      }
    }
  }, [isOpen, type, category, isBillAutoCategory, activeMonthYM, fetchSummaryData]);

  // Listen to real-time updates from Bill Manager Pro portal
  useEffect(() => {
    if (!isOpen || type !== 'income' || !isBillAutoCategory) return;
    const handleBillUpdate = () => {
      fetchSummaryData(activeMonthYM, false, category);
    };
    window.addEventListener('bill-manager-data-updated', handleBillUpdate);
    return () => window.removeEventListener('bill-manager-data-updated', handleBillUpdate);
  }, [isOpen, type, category, isBillAutoCategory, activeMonthYM, fetchSummaryData]);

  const handleJsonPaste = (jsonStr: string) => {
    try {
      const data = JSON.parse(jsonStr);
      const gTotal = data.grandTotal ?? data.totalBill ?? data.total ?? data.totalPay ?? 0;
      const tDue = data.totalDue ?? data.due ?? data.dueBill ?? data.dueAmount ?? 0;
      
      if (gTotal || tDue) {
        setBillGrandTotal(String(gTotal));
        setBillDue(String(tDue));
        setShowJsonPaste(false);
        setFetchError(null);
      }
    } catch (e) {
      // invalid json
    }
  };




  // Restore draft on mount
  useEffect(() => {
    try {
      const savedDraft = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed.description) setDescription(parsed.description);
        if (parsed.amount) setAmount(parsed.amount);
        if (parsed.type) setType(parsed.type);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.customCategory) setCustomCategory(parsed.customCategory);
        if (parsed.date) setDate(parsed.date);
        if (parsed.paymentMethod) setPaymentMethod(parsed.paymentMethod);
        if (parsed.note) setNote(parsed.note);
      }
    } catch (e) {
      // ignore
    }
  }, []);

  // Save draft whenever user types so "ডেটা হারাবে না"
  useEffect(() => {
    try {
      const draft = {
        type,
        description,
        amount,
        category,
        customCategory,
        date,
        paymentMethod,
        note
      };
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch (e) {
      // ignore
    }
  }, [type, description, amount, category, customCategory, date, paymentMethod, note]);

  // Rotate animated prompt every 3.5 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setPromptIndex((prev) => (prev + 1) % ANIMATED_PROMPTS.length);
    }, 3500);
    return () => clearInterval(timer);
  }, []);

  // React to external initialType / initialCategory updates
  useEffect(() => {
    if (initialType) {
      setType(initialType);
      if (initialCategory) {
        setCategory(initialCategory);
        setCustomCategory('');
        setIsOpen(true); // auto-open if specific category was requested
      } else {
        setCategory(initialType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
      }
    }
  }, [initialType, initialCategory]);

  const toggleFormOpen = () => {
    if (!isAdminLoggedIn && !isOpen) {
      if (onRequireLogin) onRequireLogin();
      return;
    }
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (onToggleOpen) onToggleOpen(nextState);
  };

  // Handle Type Change
  const handleTypeChange = (newType: TransactionType) => {
    setType(newType);
    setCategory(newType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    setCustomCategory('');
  };

  // Quick Template apply
  const applyTemplate = (tpl: typeof QUICK_TEMPLATES[0]) => {
    setType(tpl.type);
    setDescription(tpl.label);
    setCategory(tpl.category);
    setCustomCategory('');
    setAmount(String(tpl.amount));
    if (
      tpl.category === 'মাসিক ইন্টারনেট বিল' ||
      tpl.category === 'নেট সংযোগ' ||
      tpl.category === 'বকেয়া বিল'
    ) {
      lastAutoSyncKeyRef.current = `${activeMonthYM}:${tpl.category}`;
      fetchSummaryData(activeMonthYM, false, tpl.category);
    }
    if (!isOpen) setIsOpen(true);
  };

  const isOtherCategory = 
    category === 'অন্যান্য আয়' || 
    category === 'অন্যান্য খরচ' || 
    category.startsWith('অন্যান্য');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isAdminLoggedIn) {
      if (onRequireLogin) onRequireLogin();
      return;
    }

    const numAmount = parseNumber(amount);
    if (numAmount <= 0) {
      showToast('সঠিক টাকার পরিমাণ দিন (যেমন: ১৩১৩ বা 1313)', 'warning');
      return;
    }

    // Final category resolution: if "অন্যান্য", use the custom typed text!
    let finalCategory = category;
    if (isOtherCategory) {
      if (!customCategory.trim()) {
        showToast(type === 'income' ? 'অনুগ্রহ করে অন্যান্য আয়ের খাতের নাম লিখুন' : 'অনুগ্রহ করে অন্যান্য খরচের খাতের নাম লিখুন', 'warning');
        return;
      }
      finalCategory = customCategory.trim();
    }

    // Auto-fill description if blank
    const finalDescription = description.trim() || `${finalCategory} বাবদ ${type === 'income' ? 'আয়' : 'ব্যয়'}`;

    let success = false;
    try {
      success = await onAddTransaction({
        type,
        description: finalDescription,
        category: finalCategory,
        amount: numAmount,
        date: date || new Date().toISOString().split('T')[0],
        paymentMethod,
        note: note.trim()
      });
    } catch (err) {
      console.error('Transaction form submit failed:', err);
      showToast('❌ লেনদেন সংরক্ষণ ব্যর্থ হয়েছে! আবার চেষ্টা করুন।', 'error');
      success = false;
    }

    if (success) {
      setDescription('');
      setAmount('');
      setBillGrandTotal('');
      setBillDeduction('');
      setBillDue('');
      setBillSyncStatus(null);
      setCustomCategory('');
      setNote('');
      setShowMoreFields(false);
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
      }, 2500);
    }

    // Always close the entry form after submitting (success or failure); draft stays saved on failure
    setIsOpen(false);
    if (onToggleOpen) onToggleOpen(false);
  };

  const activeCategories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div className="w-full mb-6 no-print">
      {/* 
        ANIMATED INTERACTIVE BANNER: 
        User requirement: "নতুন লেনদেন এন্ট্রি ফরম দেখাবে না লেখা এনিমেশন হবে চাপ দিলে ফর্ম আসবে , ডেটা হারাবে না"
      */}
      <div 
        onClick={toggleFormOpen}
        id="btn-toggle-entry-form"
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') toggleFormOpen(); }}
        className={`group relative overflow-hidden rounded-3xl p-4 sm:p-5 cursor-pointer transition-all duration-300 shadow-sm border ${
          isOpen 
            ? 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white border-indigo-500/40 shadow-md' 
            : 'bg-gradient-to-r from-emerald-50 via-teal-50 to-indigo-50 dark:from-slate-900 dark:via-emerald-950/40 dark:to-slate-900 hover:from-emerald-100/90 hover:via-teal-100/90 hover:to-indigo-100 dark:hover:from-slate-800 text-slate-800 dark:text-slate-100 border-emerald-300/80 dark:border-emerald-800 shadow-xs hover:shadow-md'
        }`}
      >
        {/* Animated Background Shimmer Glow */}
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-out pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
          <div className="flex items-center gap-3">
            {/* Animated Pulsing Icon */}
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${
              isOpen 
                ? 'bg-indigo-600 text-white shadow-sm' 
                : 'bg-emerald-600 dark:bg-emerald-500 text-white shadow-md shadow-emerald-200 dark:shadow-none animate-pulse'
            }`}>
              {isOpen ? <ChevronUp className="w-5 h-5" /> : <Zap className="w-5 h-5" />}
            </div>

            {/* Dynamic Text with Entrance Animation */}
            <div>
              <div className="flex items-center gap-2">
                <span className={`text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                  isOpen ? 'bg-indigo-800 text-indigo-200' : 'bg-emerald-600 dark:bg-emerald-500 text-white'
                }`}>
                  {isOpen ? 'ফরম সক্রিয়' : 'ক্লিক করুন'}
                </span>
                <span className={`text-xs font-semibold ${isOpen ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
                  (ডেটা স্বয়ংক্রিয় সংরক্ষিত)
                </span>
              </div>

              {/* Animated Text Switching */}
              <div className="mt-1 min-h-[28px] flex items-center">
                <p 
                  key={promptIndex} 
                  className={`text-xs sm:text-sm md:text-base font-bold transition-all duration-300 transform animate-in fade-in slide-in-from-bottom-1 leading-snug ${
                    isOpen ? 'text-indigo-100' : 'text-slate-900 dark:text-emerald-300 group-hover:text-emerald-950 dark:group-hover:text-emerald-200'
                  }`}
                >
                  {isOpen ? '✍️ নিচে আপনার আয় বা ব্যয়ের তথ্য প্রদান করুন' : ANIMATED_PROMPTS[promptIndex]}
                </p>
              </div>
            </div>
          </div>

          {/* Right Action Trigger Pill */}
          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <span className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition shadow-xs ${
              isOpen 
                ? 'bg-white/10 hover:bg-white/20 text-white border border-white/20' 
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}>
              {isOpen ? (
                <>
                  <span>ফরম লুকান</span>
                  <ChevronUp className="w-4 h-4" />
                </>
              ) : (
                <>
                  <span>+ এন্ট্রি ফরম খুলুন</span>
                  <ChevronDown className="w-4 h-4 animate-bounce" />
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* 
        EXPANDABLE FORM CONTAINER: 
        Only rendered / shown when clicked (or if auto-triggered)
      */}
      {isOpen && (
        <div className="mt-3 bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-slate-800 animate-in fade-in slide-in-from-top-3 duration-300">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                <Edit2 className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-slate-100">
                  নতুন লেনদেন সংযোজন
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  সঠিক খাত ও বিবরণ দিয়ে সেভ করুন, অনলাইন ক্লাউড ডেটাবেসে সাথে সাথে সংরক্ষিত হবে
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMoreFields(!showMoreFields)}
                className={`text-xs font-bold px-3 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                  showMoreFields 
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800' 
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
                title={showMoreFields ? 'সংক্ষিপ্ত ভিউতে ফিরে যান' : 'বাড়তি নোট ও রেফারেন্স ফিল্ড খুলুন'}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{showMoreFields ? 'সংক্ষিপ্ত ভিউ' : '+ বাড়তি নোট'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                title="ফরম লুকান"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Quick Category Templates */}
          {/* Filter removed as requested */}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Income vs Expense Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 dark:bg-slate-800 rounded-2xl">
              <button
                type="button"
                id="btn-type-income"
                onClick={() => handleTypeChange('income')}
                className={`py-2.5 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'income'
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>📥 আয় (Income)</span>
              </button>
              <button
                type="button"
                id="btn-type-expense"
                onClick={() => handleTypeChange('expense')}
                className={`py-2.5 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'expense'
                    ? 'bg-rose-600 text-white shadow-md'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>📤 ব্যয় (Expense)</span>
              </button>
            </div>

            {/* 1. Description */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 ml-1">
                লেনদেনের বিবরণ (ঐচ্ছিক - খালি রাখলে খাত অটো বসবে)
              </label>
              <input
                type="text"
                id="descInput"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={type === 'income' ? 'যেমন: সেপ্টেম্বর ইন্টারনেট বিল কালেকশন (খালি রাখলে খাতের নাম বসবে)' : 'যেমন: আপস্ট্রিম ব্যান্ডউইথ সেপ্টেম্বর বিল'}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/20 transition"
              />
            </div>

            {/* 2. Account Category (হিসাবের খাত / বিভাগ) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 ml-1 flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>হিসাবের খাত / বিভাগ *</span>
              </label>
              <select
                id="categorySelect"
                value={category}
                onChange={(e) => {
                  const newCategory = e.target.value;
                  setCategory(newCategory);
                  if (
                    newCategory === 'মাসিক ইন্টারনেট বিল' ||
                    newCategory === 'নেট সংযোগ' ||
                    newCategory === 'বকেয়া বিল'
                  ) {
                    lastAutoSyncKeyRef.current = `${activeMonthYM}:${newCategory}`;
                    fetchSummaryData(activeMonthYM, false, newCategory);
                  }
                }}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/20 transition"
              >
                {activeCategories.map((cat) => (
                  <option key={cat} value={cat} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {cat}
                  </option>
                ))}
              </select>

              {/* Custom Category Input */}
              {isOtherCategory && (
                <div className="mt-2.5 animate-in fade-in slide-in-from-top-1 duration-200">
                  <label className="block text-xs font-bold text-amber-900 dark:text-amber-300 mb-1 ml-1 flex items-center gap-1">
                    <span>✍️ {type === 'income' ? 'অন্যান্য আয়ের নাম লিখুন' : 'অন্যান্য খরচের নাম লিখুন'} *</span>
                  </label>
                  <input
                    type="text"
                    id="customCategoryInput"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder={type === 'income' ? 'যেমন: পুরোনো ক্যাবল/রাউটার বিক্রয়, অন্যান্য সার্ভিস' : 'যেমন: অফিসের চা-নাস্তা, মেরামত ফি, অনুদান'}
                    className="w-full px-4 py-2 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-amber-800/60 dark:placeholder:text-amber-300/50 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-300 transition"
                    required
                  />
                </div>
              )}
            </div>

            {/* 3. Amount of Money (টাকার অংক / পরিমাণ - Auto Calculator for Bill Manager Pro categories) */}
            <div>
              {isBillAutoCategory ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 ml-1">
                      {category === 'নেট সংযোগ'
                        ? `নেট সংযোগ অটো-ক্যালকুলেটর (${effectiveTargetBnMonth || effectiveTargetMonthYM})`
                        : category === 'বকেয়া বিল'
                        ? `আগের মাসের বকেয়া বিল অটো-ক্যালকুলেটর (${effectiveTargetBnMonth || effectiveTargetMonthYM})`
                        : `ইন্টারনেট বিল অটো-ক্যালকুলেটর (${effectiveTargetBnMonth || effectiveTargetMonthYM})`}
                    </label>
                    <div className="flex items-center gap-3">
                      <button 
                        type="button"
                        onClick={() => setShowJsonPaste(!showJsonPaste)}
                        className="text-[11px] font-bold text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 flex items-center gap-1 cursor-pointer transition"
                      >
                        <FileText className="w-3 h-3" />
                        <span>{showJsonPaste ? 'পেস্ট লুকান' : 'ডেটা পেস্ট করুন'}</span>
                      </button>
                      <button 
                        type="button"
                        onClick={() => fetchSummaryData(activeMonthYM, true, category)}
                        className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300 flex items-center gap-1 cursor-pointer transition"
                      >
                        <RefreshCw className={`w-3 h-3 ${isFetchingSummary ? 'animate-spin' : ''}`} />
                        <span>অটো আপডেট</span>
                      </button>
                    </div>
                  </div>

                  {billSyncStatus && !fetchError && (
                    <div
                      id="bill-auto-sync-status"
                      className={`p-2.5 rounded-xl border text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 tabular-nums ${
                        billSyncStatus.source === 'live'
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                          : 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/70 text-indigo-800 dark:text-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          বিল ম্যানেজার প্রো ({category === 'বকেয়া বিল' ? `পূর্ববর্তী ${billSyncStatus.month}` : billSyncStatus.month} মাস):{' '}
                          {billSyncStatus.count > 0
                            ? `${billSyncStatus.count.toLocaleString('bn-BD')} জন — `
                            : ''}
                          আদায় ৳{billSyncStatus.totalPay.toLocaleString('bn-BD')}, বাকি বকেয়া ৳{billSyncStatus.totalDue.toLocaleString('bn-BD')}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-current/15 shrink-0">
                        {billSyncStatus.source === 'live'
                          ? 'লাইভ শিট সিঙ্ক'
                          : billSyncStatus.source === 'cache'
                          ? 'ক্যাশ থেকে লোড'
                          : 'সার্ভার সিঙ্ক'}
                      </span>
                    </div>
                  )}

                  {showJsonPaste && (
                    <div className="p-3 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 rounded-xl animate-in fade-in zoom-in-95 duration-200">
                       <label className="block text-[11px] font-bold text-indigo-900 dark:text-indigo-300 mb-1.5">
                         লিঙ্ক থেকে পাওয়া JSON ডাটা এখানে পেস্ট করুন (অটো ফিল হবে)
                       </label>
                       <textarea
                         rows={2}
                         onChange={(e) => handleJsonPaste(e.target.value)}
                         placeholder='{"grandTotal": 68825, "totalDue": 11000, ...}'
                         className="w-full px-3 py-2 text-[10px] font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-200"
                       />
                    </div>
                  )}

                  {isFetchingSummary && (
                    <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 animate-pulse ml-1">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>বিল ম্যানেজার প্রো ({effectiveTargetBnMonth || effectiveTargetMonthYM}) থেকে লাইভ তথ্য আপডেট হচ্ছে...</span>
                    </div>
                  )}
                  {fetchError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                      <div className="flex items-center gap-2 font-bold mb-1">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{fetchError.message}</span>
                      </div>
                      {fetchError.needsAuth && fetchError.target && (
                        <div className="mt-2 flex flex-col gap-2">
                          <p className="text-[11px] leading-relaxed">
                            বিলিং সার্ভারে সেশন সক্রিয় নেই। এটি ঠিক করতে নিচের বাটনে ক্লিক করে বিলিং পেজটি একবার ওপেন করুন এবং তারপর এখানে ফিরে এসে পুনরায় চেষ্টা করুন।
                          </p>
                          <div className="flex gap-2">
                            <a 
                              href={fetchError.target} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 text-white rounded-lg font-bold hover:bg-rose-700 transition shadow-sm"
                            >
                              <span>বিলিং সিস্টেম ওপেন করুন</span>
                              <Download className="w-3.5 h-3.5 rotate-270" />
                            </a>
                            <button
                              type="button"
                              onClick={() => fetchSummaryData(activeMonthYM, true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-bold hover:bg-slate-300 dark:hover:bg-slate-600 transition"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>পুনরায় চেষ্টা করুন</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-1.5 ml-1">
                      ১. সর্বমোট বিল (৳)
                    </label>
                    <input
                      type="number"
                      value={billGrandTotal}
                      onChange={(e) => setBillGrandTotal(e.target.value)}
                      placeholder="মোট বিল"
                      step="any"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-rose-600 dark:text-rose-400 mb-1.5 ml-1">
                      ২. কোম্পানি কর্তন (-)
                    </label>
                    <input
                      type="number"
                      value={billDeduction}
                      onChange={(e) => setBillDeduction(e.target.value)}
                      placeholder="কর্তন"
                      step="any"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-amber-600 dark:text-amber-400 mb-1.5 ml-1">
                      ৩. বকেয়া বিল (-)
                    </label>
                    <input
                      type="number"
                      value={billDue}
                      onChange={(e) => setBillDue(e.target.value)}
                      placeholder="বকেয়া"
                      step="any"
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-800 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1.5 ml-1">
                      ৪. অবশিষ্ট বিল (মোট)
                    </label>
                    <input
                      type="text"
                      value={amount}
                      readOnly
                      placeholder="০"
                      className="w-full px-4 py-2.5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-300 dark:border-emerald-800 rounded-xl text-sm font-black text-emerald-700 dark:text-emerald-300 cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 ml-1">
                    টাকার পরিমাণ (৳) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    id="amountInput"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="টাকার পরিমাণ (যেমন: ৫০০০ বা 5000)"
                    className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-black text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/20 transition"
                    required
                  />
                </div>
              )}
            </div>

            {/* 4. Date */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 ml-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>তারিখ</span>
              </label>
              <input
                type="date"
                id="dateInput"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/20 transition"
              />
            </div>

            {/* Payment Method & Extended Note Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 ml-1 flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>পেমেন্ট মাধ্যম</span>
                </label>
                <select
                  id="paymentMethodSelect"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/20 transition"
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                      {method}
                    </option>
                  ))}
                </select>
              </div>

              {/* Note field or toggle button based on view */}
              <div className="flex flex-col justify-end">
                {showMoreFields ? (
                  <div className="animate-in fade-in duration-150">
                    <div className="flex items-center justify-between mb-1.5 ml-1">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>বাড়তি নোট / রেফারেন্স (ঐচ্ছিক)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowMoreFields(false)}
                        className="text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        লুকান
                      </button>
                    </div>
                    <input
                      type="text"
                      id="noteInput"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="ইনভয়েস / রসিদ নং বা মন্তব্য"
                      className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-indigo-300 dark:border-indigo-700 rounded-xl text-sm font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200/20 transition"
                    />
                  </div>
                ) : (
                  <div>
                    {note ? (
                      <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/50 flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs text-indigo-900 dark:text-indigo-200 font-medium truncate">
                          <FileText className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span className="truncate">নোট: {note}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowMoreFields(true)}
                          className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold hover:underline shrink-0 ml-2 cursor-pointer"
                        >
                          সম্পাদনা
                        </button>
                      </div>
                    ) : (
                      <div>
                        <span className="block text-xs font-bold text-transparent select-none mb-1.5 ml-1 hidden sm:block">
                          ঐচ্ছিক
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowMoreFields(true)}
                          className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/40 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 text-indigo-500" />
                          <span>+ বাড়তি নোট বা ভাউচার নং লিখুন</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Submit Action Buttons */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>অটো-ড্রাফট সক্রিয় — ভুলবশত পেজ রিলোড হলেও তথ্য হারাবে না</span>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="w-1/3 sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  id="btn-submit-transaction"
                  disabled={isSubmitting}
                  className={`w-2/3 sm:w-auto px-6 py-2.5 rounded-xl text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    type === 'income'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  } disabled:opacity-50 active:scale-95`}
                >
                  {isSubmitting ? (
                    <>
                      <span className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                      <span>সংরক্ষণ হচ্ছে...</span>
                    </>
                  ) : savedSuccess ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>সফলভাবে যুক্ত হয়েছে!</span>
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-4 h-4" />
                      <span>{type === 'income' ? 'আয় সংরক্ষণ করুন' : 'ব্যয় সংরক্ষণ করুন'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
