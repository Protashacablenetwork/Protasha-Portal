import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Eye, EyeOff, Loader2, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { Language } from '../types';
import { formatCurrency, formatSignedCurrency, toBengaliNumber, translations } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { safeStorage } from '../utils/safeStorage';
import { loadFirebase, loadFirestore } from '../utils/cloudBridge';
import { useUiDesign } from '../utils/uiDesignPresets';
import {
  isIncomeTransaction,
  parseNumber,
  getTransactionMonth
} from '../portals/ayByay/data/categories';
import type { Transaction as AyByayTransaction, SalaryPayment } from '../portals/ayByay/types';
import {
  fetchAyByayTransactionsFromSheet,
  isTxSheetFirstReadActive,
  loadCachedSheetTransactions
} from '../utils/ayByaySheetSync';

interface BalanceCardProps {
  balance?: number;
  lang: Language;
}

const isSalaryTx = (t: any): boolean =>
  (t?.id && String(t.id).startsWith('tx-sal-')) ||
  t?.category === 'বেতন (Salary)' ||
  (typeof t?.description === 'string' &&
    (t.description.includes('স্টাফ বেতন') || t.description.includes('বেতন')));

export const BalanceCard: React.FC<BalanceCardProps> = ({ lang }) => {
  const { config, designId } = useUiDesign();
  const [isVisible, setIsVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const isMountedRef = useRef(true);
  const initialSyncDoneRef = useRef(false);
  const initialSyncWaitersRef = useRef<Array<() => void>>([]);
  const t = translations[lang];
  const isBn = lang === 'bn';

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      initialSyncWaitersRef.current.forEach((resolve) => resolve());
      initialSyncWaitersRef.current = [];
    };
  }, []);

  const now = new Date();
  const currentMonthYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [ayByayTxns, setAyByayTxns] = useState<AyByayTransaction[]>(() => {
    try {
      const raw = safeStorage.getItem('isp_cache_txns');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [ayByaySalaries, setAyByaySalaries] = useState<SalaryPayment[]>(() => {
    try {
      const raw = safeStorage.getItem('isp_cache_salaries');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [autoBillMap, setAutoBillMap] = useState<Record<string, AyByayTransaction>>({});

  const syncLiveBillAutoIncome = useCallback(async () => {
    try {
      const [{ fetchNetConnectionSummary, fetchPrevMonthDueBillSummary }] = await Promise.all([
        import('../portals/ayByay/utils/billSyncHelper')
      ]);
      const [netConnSummary, prevDueSummary] = await Promise.all([
        fetchNetConnectionSummary(currentMonthYM, false),
        fetchPrevMonthDueBillSummary(currentMonthYM, false)
      ]);

      let dismissedMap: Record<string, number> = {};
      try {
        const raw = safeStorage.getItem('ay_byay_dismissed_auto_tx');
        if (raw) dismissedMap = JSON.parse(raw) || {};
      } catch {}

      const buildAuto = (
        txId: string,
        summary: { totalPay: number; totalDue: number; count: number; bnMonth: string } | null,
        category: string,
        title: string
      ): AyByayTransaction | null => {
        if (!summary || summary.totalPay <= 0) return null;
        if (dismissedMap[txId] !== undefined && dismissedMap[txId] === summary.totalPay) {
          return null;
        }
        const today = new Date().toISOString().split('T')[0];
        return {
          id: txId,
          type: 'income',
          description: `${title} (${summary.bnMonth} - ${summary.count} জন গ্রাহক)`,
          category,
          amount: summary.totalPay,
          date: today,
          paymentMethod: 'নগদ (Cash)',
          source: 'ay-byay',
          createdAt: new Date().toISOString()
        };
      };

      const netTx = buildAuto(
        `tx-bill-net-conn-${currentMonthYM}`,
        netConnSummary,
        'নেট সংযোগ',
        'নতুন নেট সংযোগ বিল আদায়'
      );
      const dueTx = buildAuto(
        `tx-bill-due-prev-${currentMonthYM}`,
        prevDueSummary,
        'বকেয়া বিল',
        'আগের মাসের বকেয়া বিল আদায়'
      );

      setAutoBillMap(() => {
        const next: Record<string, AyByayTransaction> = {};
        if (netTx) next[netTx.id] = netTx;
        if (dueTx) next[dueTx.id] = dueTx;
        return next;
      });
    } catch {}
  }, [currentMonthYM]);

  useEffect(() => {
    let active = true;
    let unsubTxns: (() => void) | null = null;
    let unsubSalaries: (() => void) | null = null;

    const handleAyByayEvent = () => {
      try {
        const rawTx = safeStorage.getItem('isp_cache_txns');
        if (rawTx) {
          const parsed = JSON.parse(rawTx);
          if (Array.isArray(parsed)) setAyByayTxns(parsed);
        }
        const rawSal = safeStorage.getItem('isp_cache_salaries');
        if (rawSal) {
          const parsedSal = JSON.parse(rawSal);
          if (Array.isArray(parsedSal)) setAyByaySalaries(parsedSal);
        }
      } catch {}
    };

    const handleBillEvent = () => {
      void syncLiveBillAutoIncome();
    };

    window.addEventListener('aybyay-data-changed', handleAyByayEvent);
    window.addEventListener('bill-manager-data-updated', handleBillEvent);

    const timer = setTimeout(() => {
      void syncLiveBillAutoIncome();

      Promise.all([loadFirebase(), loadFirestore()])
        .then(([{ staffDb }, { collection, onSnapshot }]) => {
          if (!active) return;

          const resolveInitialSync = () => {
            if (!initialSyncDoneRef.current) {
              initialSyncDoneRef.current = true;
              initialSyncWaitersRef.current.forEach((resolve) => resolve());
              initialSyncWaitersRef.current = [];
            }
          };

          if (isTxSheetFirstReadActive()) {
            const cached = loadCachedSheetTransactions().filter(
              (data: any) =>
                data && data.id && !data.isDeleted && (!data.source || data.source === 'ay-byay')
            );
            if (cached.length > 0) {
              setAyByayTxns(cached);
              try {
                safeStorage.setItem('isp_cache_txns', JSON.stringify(cached));
              } catch {}
            }
            resolveInitialSync();
            void fetchAyByayTransactionsFromSheet()
              .then((res) => {
                if (!active || !res.ok) return;
                const list = res.transactions.filter(
                  (data: any) =>
                    data && data.id && !data.isDeleted && (!data.source || data.source === 'ay-byay')
                );
                setAyByayTxns(list);
                try {
                  safeStorage.setItem('isp_cache_txns', JSON.stringify(list));
                } catch {}
              })
              .catch(() => {});
          } else {
            try {
              unsubTxns = onSnapshot(
                collection(staffDb, 'ay_byay_transactions'),
                (snap) => {
                  if (!active) return;
                  const list: AyByayTransaction[] = [];
                  snap.forEach((docSnap) => {
                    const data = docSnap.data() as any;
                    if (
                      data &&
                      (data.id || docSnap.id) &&
                      !data.isDeleted &&
                      (!data.source || data.source === 'ay-byay')
                    ) {
                      list.push({ ...data, id: data.id || docSnap.id });
                    }
                  });
                  setAyByayTxns(list);
                  try {
                    safeStorage.setItem('isp_cache_txns', JSON.stringify(list));
                  } catch {}
                  resolveInitialSync();
                },
                () => {
                  resolveInitialSync();
                }
              );
            } catch {}
          }

          try {
            unsubSalaries = onSnapshot(
              collection(staffDb, 'ay_byay_salaries'),
              (snap) => {
                if (!active) return;
                const list: SalaryPayment[] = [];
                snap.forEach((docSnap) => {
                  const data = docSnap.data() as SalaryPayment;
                  if (data && data.id && data.staffId) {
                    list.push(data);
                  }
                });
                setAyByaySalaries(list);
                try {
                  safeStorage.setItem('isp_cache_salaries', JSON.stringify(list));
                } catch {}
              },
              () => {}
            );
          } catch {}
        })
        .catch(() => {});
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('aybyay-data-changed', handleAyByayEvent);
      window.removeEventListener('bill-manager-data-updated', handleBillEvent);
      if (unsubTxns) {
        try {
          unsubTxns();
        } catch {}
      }
      if (unsubSalaries) {
        try {
          unsubSalaries();
        } catch {}
      }
    };
  }, [syncLiveBillAutoIncome]);

  const companySummary = useMemo(() => {
    const mergedMap = new Map<string, AyByayTransaction>();
    (ayByayTxns || []).forEach((item) => {
      if (item && item.id && !(item as any).isDeleted && (!item.source || item.source === 'ay-byay')) {
        mergedMap.set(item.id, item);
      }
    });

    Object.values(autoBillMap).forEach((autoTx) => {
      const existing = mergedMap.get(autoTx.id);
      if (!existing || Math.round(parseNumber(existing.amount)) !== Math.round(parseNumber(autoTx.amount))) {
        mergedMap.set(autoTx.id, {
          ...autoTx,
          date:
            existing?.date && getTransactionMonth(existing.date) === currentMonthYM
              ? existing.date
              : autoTx.date
        });
      }
    });

    let inc = 0;
    let nonSalExp = 0;
    let salExpInTx = 0;
    let hasTxn = false;

    mergedMap.forEach((item) => {
      const d = item.date || item.createdAt || '';
      if (!d || getTransactionMonth(d) !== currentMonthYM) return;
      hasTxn = true;
      const amt = parseNumber(item.amount);
      if (isIncomeTransaction(item)) {
        inc += amt;
      } else if (isSalaryTx(item)) {
        salExpInTx += amt;
      } else {
        nonSalExp += amt;
      }
    });

    const salFromList = (ayByaySalaries || [])
      .filter((s) => s && s.month === currentMonthYM && s.paymentStatus === 'paid')
      .reduce((acc, s) => acc + (Number(s.netSalary) || 0), 0);

    const effectiveSalary = Math.max(salExpInTx, salFromList);
    const totalExpense = nonSalExp + effectiveSalary;

    if (!hasTxn && salFromList <= 0) {
      try {
        const cachedRaw = safeStorage.getItem('protyasha_cached_summary');
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (parsed && typeof parsed.totalIncome === 'number' && typeof parsed.totalExpense === 'number') {
            return {
              income: parsed.totalIncome,
              expense: parsed.totalExpense,
              net: parsed.totalIncome - parsed.totalExpense
            };
          }
        }
      } catch {}
    }

    return {
      income: inc,
      expense: totalExpense,
      net: inc - totalExpense
    };
  }, [ayByayTxns, ayByaySalaries, autoBillMap, currentMonthYM]);

  const companySummaryNetRef = useRef(0);
  companySummaryNetRef.current = companySummary.net;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (isVisible) {
      timer = setTimeout(() => {
        setIsVisible(false);
      }, 7000);
    }
    return () => clearTimeout(timer);
  }, [isVisible]);

  const waitForInitialSync = useCallback(() => {
    if (initialSyncDoneRef.current) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 1400);
      initialSyncWaitersRef.current.push(() => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }, []);

  const handleToggle = async () => {
    if (isLoading) return;

    if (isVisible) {
      sounds.playTap();
      setIsVisible(false);
      return;
    }

    sounds.playTap();
    setIsLoading(true);

    const minDelay = new Promise<void>((resolve) => setTimeout(resolve, 550));
    const liveSyncWithTimeout = Promise.race([
      Promise.all([syncLiveBillAutoIncome(), waitForInitialSync()]),
      new Promise<void>((resolve) => setTimeout(resolve, 2200))
    ]);

    try {
      await Promise.all([minDelay, liveSyncWithTimeout]);
    } catch {}

    if (!isMountedRef.current) return;

    setIsLoading(false);
    setIsVisible(true);
    sounds.playBalanceChime();

    import('canvas-confetti')
      .then((mod) => {
        const runConfetti = mod.default || (mod as any);
        if (typeof runConfetti === 'function') {
          runConfetti({
            particleCount: 28,
            spread: 45,
            origin: { y: 0.28 },
            colors:
              companySummaryNetRef.current < 0
                ? ['#E52E2E', '#DC2626', '#FB7185']
                : ['#059669', '#10B981', '#34D399', '#F59E0B'],
            disableForReducedMotion: true
          });
        }
      })
      .catch(() => {});
  };

  const isLoss = companySummary.net < 0;
  const isProfit = companySummary.net > 0;

  const fmtInline = (n: number) =>
    isBn ? toBengaliNumber(formatCurrency(n, 'bn')) : formatCurrency(n, 'en');
  const fmtSigned = (n: number) =>
    isBn ? toBengaliNumber(formatSignedCurrency(n, 'bn')) : formatSignedCurrency(n, 'en');

  const statusHeading = isLoss
    ? isBn
      ? 'কোম্পানি আয় - ব্যয় (নিট লস)'
      : 'Company Net Loss'
    : isProfit
      ? isBn
        ? 'কোম্পানি আয় - ব্যয় (অবশিষ্ট লাভ)'
        : 'Company Net Profit'
      : isBn
        ? 'কোম্পানি আয় - ব্যয় (অবশিষ্ট)'
        : 'Company Net Balance';

  const ratioPct =
    companySummary.income > 0
      ? Math.min(100, Math.max(12, Math.round((companySummary.expense / companySummary.income) * 100)))
      : 42;

  const wrapperOverlapClass =
    designId === 'classic_protyasha'
      ? config.showHeroBanner
        ? 'px-4 -mt-5 z-20'
        : 'px-4 pt-1 pb-2 z-20'
      : designId === 'sky_glass' ||
          designId === 'azure_telemetry' ||
          designId === 'emerald_islamic' ||
          designId === 'obsidian_luxe'
        ? config.showHeroBanner
          ? 'px-4 -mt-12 z-20 mb-2'
          : 'px-4 pt-1 pb-2 z-20'
        : 'px-4 pt-1 pb-2.5 z-20';

  // 1. PASTEL BENTO: Violet gradient banner + clean split summary chip
  if (designId === 'pastel_bento') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#6D28D9] via-[#7C3AED] to-[#A855F7] p-4 sm:p-5 text-white shadow-[0_18px_36px_-14px_rgba(109,40,217,0.48)] cursor-pointer active:scale-[0.985] transition-all"
        >
          <div className="absolute -right-8 -top-8 w-36 h-36 rounded-full bg-white/15 blur-xl pointer-events-none" />
          <div className="flex items-start justify-between gap-3 relative z-10">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-100/95">
                <span>{isVisible ? statusHeading : isBn ? 'লাইভ নিট ব্যালেন্স' : 'Live Net Earnings'}</span>
              </span>
              {isLoading ? (
                <div className="mt-2 h-8 w-36 rounded-xl bg-white/20 animate-pulse" />
              ) : isVisible ? (
                <h3 className="mt-1 text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-white">
                  {fmtSigned(companySummary.net)}
                </h3>
              ) : (
                <h3 className="mt-1 text-lg sm:text-xl font-black tracking-tight text-white">
                  {t.tap_to_check_balance}
                </h3>
              )}
              <p className="text-[11px] text-violet-100/90 mt-1 tabular-nums">
                {isVisible
                  ? isBn
                    ? `আয় ${fmtInline(companySummary.income)} · ব্যয় ${fmtInline(companySummary.expense)}`
                    : `In ${fmtInline(companySummary.income)} · Out ${fmtInline(companySummary.expense)}`
                  : isBn
                    ? 'ট্যাপ করে চলতি মাসের কোম্পানির ব্যালেন্স দেখুন'
                    : 'Tap to reveal current monthly company net'}
              </p>
            </div>

            <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center shrink-0">
              {isLoading ? (
                <Loader2 className="w-5 h-5 animate-spin text-white" />
              ) : isVisible ? (
                <EyeOff className="w-5 h-5 text-white" />
              ) : (
                <Eye className="w-5 h-5 text-white" />
              )}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-white/20 grid grid-cols-2 gap-2 relative z-10 text-[11px]">
            <div className="rounded-xl bg-white/15 px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-violet-100 font-semibold">{isBn ? 'মোট আয়' : 'Income'}</span>
              <span className="font-black tabular-nums">
                {isVisible ? fmtInline(companySummary.income) : '••••'}
              </span>
            </div>
            <div className="rounded-xl bg-white/15 px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-violet-100 font-semibold">{isBn ? 'মোট ব্যয়' : 'Expense'}</span>
              <span className="font-black tabular-nums">
                {isVisible ? fmtInline(companySummary.expense) : '••••'}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. SKY GLASSMORPHISM: Centered Circular Glowing Balance Orb
  if (designId === 'sky_glass') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card relative overflow-hidden rounded-[28px] bg-white/68 dark:bg-slate-900/68 backdrop-blur-xl border border-white/80 dark:border-sky-400/25 shadow-[0_18px_40px_-14px_rgba(14,165,233,0.3)] p-4 cursor-pointer active:scale-[0.985] transition-all"
        >
          <div className="flex flex-col items-center text-center">
            <div className="relative w-24 h-24 rounded-full p-1.5 bg-white/90 dark:bg-slate-800/90 shadow-[0_0_26px_rgba(14,165,233,0.35)] border-2 border-sky-300/70 dark:border-sky-500/40 flex items-center justify-center">
              <div className="w-full h-full rounded-full bg-gradient-to-tr from-[#0284C7] via-[#0EA5E9] to-[#38BDF8] flex flex-col items-center justify-center text-white shadow-inner">
                {isLoading ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : (
                  <>
                    <span className="text-2xl font-black leading-none">৳</span>
                    <span className="text-[9px] font-extrabold uppercase tracking-wider mt-0.5 text-sky-50">
                      {isVisible ? (isBn ? 'লুকান' : 'Hide') : isBn ? 'দেখুন' : 'Check'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="mt-2.5 min-w-0 w-full">
              {isLoading ? (
                <p className="text-xs font-bold text-sky-700 dark:text-sky-300">
                  {isBn ? 'লাইভ ব্যালেন্স আনা হচ্ছে...' : 'Syncing live balance...'}
                </p>
              ) : isVisible ? (
                <>
                  <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{statusHeading}</p>
                  <h3 className={`text-2xl font-black tabular-nums tracking-tight ${isLoss ? 'text-rose-600 dark:text-rose-400' : 'text-sky-700 dark:text-sky-300'}`}>
                    {fmtSigned(companySummary.net)}
                  </h3>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl bg-white/75 dark:bg-slate-800/75 border border-white/80 dark:border-slate-700 py-1.5 px-2.5 font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {isBn ? `আয়: ${fmtInline(companySummary.income)}` : `In: ${fmtInline(companySummary.income)}`}
                    </div>
                    <div className="rounded-xl bg-white/75 dark:bg-slate-800/75 border border-white/80 dark:border-slate-700 py-1.5 px-2.5 font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                      {isBn ? `ব্যয়: ${fmtInline(companySummary.expense)}` : `Out: ${fmtInline(companySummary.expense)}`}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">{t.tap_to_check_balance}</h4>
                  <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {isBn ? 'গ্লোয়িং রিং-এ ট্যাপ করে আয়-ব্যয় দেখুন' : 'Tap the glowing orb to check company net'}
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. INDIGO CLOUD: Crisp Electric Indigo Hero Banner + Orange Pill Button
  if (designId === 'indigo_cloud') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#4338CA] via-[#4F46E5] to-[#6366F1] p-4 sm:p-5 text-white shadow-[0_18px_36px_-14px_rgba(79,70,229,0.5)] cursor-pointer active:scale-[0.985] transition-all"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-white/18 backdrop-blur-md border border-white/25 flex items-center justify-center text-2xl font-black shrink-0 shadow-sm">
                {isLoading ? <Loader2 className="w-6 h-6 animate-spin" /> : '৳'}
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-indigo-100 block">
                  {isVisible ? statusHeading : isBn ? 'ক্লাউড ক্যাশ ব্যালেন্স' : 'Cloud Net Balance'}
                </span>
                {isVisible ? (
                  <h3 className="text-xl sm:text-2xl font-black tabular-nums tracking-tight text-white">
                    {fmtSigned(companySummary.net)}
                  </h3>
                ) : (
                  <h4 className="text-sm sm:text-base font-extrabold text-white truncate">
                    {t.tap_to_check_balance}
                  </h4>
                )}
                <p className="text-[10px] text-indigo-100/90 tabular-nums truncate">
                  {isVisible
                    ? isBn
                      ? `আয় ${fmtInline(companySummary.income)} · ব্যয় ${fmtInline(companySummary.expense)}`
                      : `In ${fmtInline(companySummary.income)} · Out ${fmtInline(companySummary.expense)}`
                    : isBn
                      ? 'চলতি মাসের রিয়েল-টাইম হিসাব'
                      : 'Real-time monthly cashflow'}
                </p>
              </div>
            </div>

            <span className="px-3.5 py-2 rounded-full bg-[#FF7A00] text-white text-xs font-black shadow-md shrink-0 inline-flex items-center gap-1.5">
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isVisible ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>{isBn ? 'লুকান' : 'Hide'}</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isBn ? 'দেখুন' : 'View'}</span>
                </>
              )}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // 4. WIDGET ORANGE: Bright Orange Bottom Curved-Arc Balance Widget
  if (designId === 'widget_orange') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FF6D00] via-[#FF7A00] to-[#F59E0B] p-4 sm:p-5 text-white shadow-[0_16px_34px_-12px_rgba(255,109,0,0.45)] cursor-pointer active:scale-[0.985] transition-all"
        >
          {/* Decorative sweeping blue arc curve inside the orange widget */}
          <svg
            className="absolute inset-x-0 bottom-4 w-full h-16 pointer-events-none opacity-85"
            viewBox="0 0 320 64"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M -10 56 Q 160 8 330 56"
              fill="none"
              stroke="rgba(56,189,248,0.85)"
              strokeWidth="8"
              strokeLinecap="round"
            />
          </svg>

          <div className="relative z-10 flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold text-orange-100 uppercase tracking-wider">
                {isVisible ? statusHeading : isBn ? 'উইজেট ব্যালেন্স' : 'Net Balance Widget'}
              </span>
              {isLoading ? (
                <div className="mt-1.5 h-8 w-36 rounded-xl bg-white/25 animate-pulse" />
              ) : isVisible ? (
                <h3 className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-white mt-0.5">
                  {fmtSigned(companySummary.net)}
                </h3>
              ) : (
                <h3 className="text-lg font-black text-white mt-1">{t.tap_to_check_balance}</h3>
              )}
              <p className="text-[11px] text-orange-50/95 mt-0.5 tabular-nums">
                {isVisible
                  ? isBn
                    ? `আয় ${fmtInline(companySummary.income)} · ব্যয় ${fmtInline(companySummary.expense)}`
                    : `In ${fmtInline(companySummary.income)} · Out ${fmtInline(companySummary.expense)}`
                  : isBn
                    ? 'ট্যাপ করে নিট ক্যাশ পজিশন দেখুন'
                    : 'Tap to inspect live cashflow arc'}
              </p>
            </div>

            <div className="w-10 h-10 rounded-full bg-[#0284C7] border-2 border-white/80 flex items-center justify-center shadow-md shrink-0">
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-white" />
              ) : isVisible ? (
                <EyeOff className="w-4 h-4 text-white" />
              ) : (
                <Eye className="w-4 h-4 text-white" />
              )}
            </div>
          </div>

          <div className="relative z-10 mt-5 flex justify-center">
            <span className="px-6 py-1.5 rounded-full bg-[#0284C7] text-white text-xs font-black shadow-md">
              {isVisible ? (isBn ? 'ব্যালেন্স লুকান' : 'Hide Balance') : isBn ? 'ব্যালেন্স দেখুন' : 'Check Balance'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // 5. VIOLET SMART PANEL: Purple Header + White Progress Slider Track
  if (designId === 'violet_storage') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card rounded-[28px] bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] p-4 text-white shadow-[0_18px_36px_-14px_rgba(124,58,237,0.48)] cursor-pointer active:scale-[0.985] transition-all space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold text-violet-200">
                {isVisible ? statusHeading : isBn ? 'স্মার্ট ক্যাশ ট্র্যাকার' : 'Smart Treasury Panel'}
              </span>
              {isVisible ? (
                <h3 className="text-2xl font-black tabular-nums text-white mt-0.5">
                  {fmtSigned(companySummary.net)}
                </h3>
              ) : (
                <h4 className="text-base font-black text-white mt-0.5">{t.tap_to_check_balance}</h4>
              )}
            </div>
            <div className="px-3 py-1.5 rounded-full bg-white text-[#6D28D9] text-xs font-black flex items-center gap-1.5 shadow-sm shrink-0">
              {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{isVisible ? (isBn ? 'লুকান' : 'Hide') : isBn ? 'চেক' : 'Check'}</span>
            </div>
          </div>

          {/* Clean white inset telemetry slider card */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 p-3 shadow-sm">
            <div className="flex items-center justify-between text-[11px] font-bold mb-1.5 tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">
                {isBn ? 'আয়: ' : 'In: '}
                {isVisible ? fmtInline(companySummary.income) : '৳ ••••'}
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                {isBn ? 'ব্যয়: ' : 'Out: '}
                {isVisible ? fmtInline(companySummary.expense) : '৳ ••••'}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden p-0.5">
              <div
                style={{ width: `${isVisible ? ratioPct : 64}%` }}
                className="h-full rounded-full bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#14B8A6] transition-all duration-500"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 6. AZURE TELEMETRY: Radial Segmented Semi-Circle Arc Gauge
  if (designId === 'azure_telemetry') {
    const segCount = 16;
    const activeSegs = isVisible ? Math.max(3, Math.round((ratioPct / 100) * segCount)) : 10;
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card rounded-3xl bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-slate-800 shadow-[0_16px_32px_-14px_rgba(2,132,199,0.22)] p-4 cursor-pointer active:scale-[0.985] transition-all"
        >
          <div className="flex flex-col items-center">
            <div className="relative w-52 h-24 flex items-end justify-center">
              <svg viewBox="0 0 200 105" className="w-full h-full overflow-visible" aria-hidden="true">
                {Array.from({ length: segCount }).map((_, idx) => {
                  const angleDeg = -180 + (idx / (segCount - 1)) * 180;
                  const rad = (angleDeg * Math.PI) / 180;
                  const r1 = 72;
                  const r2 = 86;
                  const cx = 100;
                  const cy = 92;
                  const x1 = cx + r1 * Math.cos(rad);
                  const y1 = cy + r1 * Math.sin(rad);
                  const x2 = cx + r2 * Math.cos(rad);
                  const y2 = cy + r2 * Math.sin(rad);
                  const filled = idx < activeSegs;
                  return (
                    <line
                      key={idx}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={filled ? (idx > 11 ? '#F97316' : '#0EA5E9') : '#CBD5E1'}
                      strokeWidth="5"
                      strokeLinecap="round"
                      opacity={filled ? 1 : 0.4}
                    />
                  );
                })}
              </svg>

              <div className="absolute inset-x-0 bottom-1 text-center">
                {isLoading ? (
                  <Loader2 className="w-6 h-6 animate-spin text-sky-600 mx-auto" />
                ) : isVisible ? (
                  <span className={`text-xl font-black tabular-nums ${amountColorClassFor(isLoss, isProfit)}`}>
                    {fmtSigned(companySummary.net)}
                  </span>
                ) : (
                  <span className="text-sm font-black text-slate-900 dark:text-white">
                    {isBn ? 'ট্যাপ করে দেখুন' : 'Tap to Check'}
                  </span>
                )}
              </div>
            </div>

            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-1">
              {isVisible ? statusHeading : t.tap_to_check_balance}
            </p>

            <div className="mt-2.5 w-full grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200/70 dark:border-sky-900/50 px-3 py-1.5 flex items-center justify-between">
                <span className="text-sky-800 dark:text-sky-300 font-bold">{isBn ? 'আয়' : 'Income'}</span>
                <span className="font-black text-sky-700 dark:text-sky-200 tabular-nums">
                  {isVisible ? fmtInline(companySummary.income) : '••••'}
                </span>
              </div>
              <div className="rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200/70 dark:border-orange-900/50 px-3 py-1.5 flex items-center justify-between">
                <span className="text-orange-800 dark:text-orange-300 font-bold">{isBn ? 'ব্যয়' : 'Expense'}</span>
                <span className="font-black text-orange-700 dark:text-orange-200 tabular-nums">
                  {isVisible ? fmtInline(companySummary.expense) : '••••'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 7. EMERALD BANKING SUITE: Embossed Treasury Debit-Card Layout
  if (designId === 'emerald_islamic') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#065F46] p-4 sm:p-5 text-white border border-amber-400/50 shadow-[0_18px_36px_-14px_rgba(4,120,87,0.5)] cursor-pointer active:scale-[0.985] transition-all"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-6 rounded-md bg-gradient-to-br from-amber-200 via-amber-400 to-yellow-600 border border-amber-100/50 shadow-inner" />
              <span className="text-[10px] font-black tracking-widest text-amber-200 uppercase">
                {isBn ? 'প্রত্যাশা ট্রেজারি' : 'PROTASHA TREASURY'}
              </span>
            </div>
            <ShieldCheck className="w-5 h-5 text-amber-300" />
          </div>

          <div className="mt-4 flex items-end justify-between gap-2">
            <div>
              <p className="text-[11px] text-emerald-100/90 font-semibold">
                {isVisible ? statusHeading : isBn ? 'কোম্পানি নিট ব্যালেন্স' : 'Available Treasury Net'}
              </p>
              {isLoading ? (
                <div className="mt-1 h-7 w-32 rounded-lg bg-white/20 animate-pulse" />
              ) : isVisible ? (
                <h3 className="text-2xl font-black tabular-nums text-amber-200 mt-0.5">
                  {fmtSigned(companySummary.net)}
                </h3>
              ) : (
                <h4 className="text-base font-black text-white mt-0.5">{t.tap_to_check_balance}</h4>
              )}
            </div>

            <span className="px-3 py-1.5 rounded-xl bg-amber-400/20 border border-amber-300/45 text-amber-200 text-xs font-extrabold inline-flex items-center gap-1.5">
              {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{isVisible ? (isBn ? 'লুকান' : 'Hide') : isBn ? 'দেখুন' : 'Show'}</span>
            </span>
          </div>

          {isVisible && (
            <div className="mt-3 pt-2 border-t border-white/15 flex items-center justify-between text-[11px] text-emerald-100 tabular-nums">
              <span>{isBn ? `আয়: ${fmtInline(companySummary.income)}` : `In: ${fmtInline(companySummary.income)}`}</span>
              <span>{isBn ? `ব্যয়: ${fmtInline(companySummary.expense)}` : `Out: ${fmtInline(companySummary.expense)}`}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 8. OBSIDIAN EXECUTIVE LUXE: Carbon & Gold Architectural Hero
  if (designId === 'obsidian_luxe') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card rounded-2xl bg-gradient-to-br from-[#18181B] via-[#27272A] to-[#09090B] p-4 sm:p-5 text-white border border-amber-500/45 shadow-xl cursor-pointer active:scale-[0.985] transition-all"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                {isVisible ? statusHeading : isBn ? 'এক্সিকিউটিভ ব্যালেন্স' : 'Executive Ledger'}
              </span>
              {isLoading ? (
                <div className="mt-2 h-7 w-32 rounded bg-zinc-700 animate-pulse" />
              ) : isVisible ? (
                <h3 className="text-2xl font-black tabular-nums text-amber-200 mt-1">
                  {fmtSigned(companySummary.net)}
                </h3>
              ) : (
                <h4 className="text-base font-black text-white mt-1">{t.tap_to_check_balance}</h4>
              )}
              <p className="text-[11px] text-zinc-300 mt-0.5 tabular-nums truncate">
                {isVisible
                  ? isBn
                    ? `আয় ${fmtInline(companySummary.income)} · ব্যয় ${fmtInline(companySummary.expense)}`
                    : `In ${fmtInline(companySummary.income)} · Out ${fmtInline(companySummary.expense)}`
                  : isBn
                    ? 'ট্যাপ করে নিট ব্যালেন্স দেখুন'
                    : 'Tap to inspect balance'}
              </p>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : isVisible ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 9. MINIMAL NORDIC SWISS: Crisp 1px Architectural Balance Sheet
  if (designId === 'minimal_nordic') {
    return (
      <div className={`relative ${wrapperOverlapClass} select-none`}>
        <div
          onClick={handleToggle}
          role="button"
          tabIndex={0}
          className="app-theme-card rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 p-4 cursor-pointer active:scale-[0.99] transition-all"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500 dark:text-zinc-400 block">
                {isVisible ? statusHeading : isBn ? 'নেট ক্যাশ ফ্লো' : 'Net Balance'}
              </span>
              {isLoading ? (
                <div className="mt-1.5 h-7 w-32 rounded bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
              ) : isVisible ? (
                <h3 className={`text-2xl font-black tabular-nums tracking-tight mt-0.5 ${amountColorClassFor(isLoss, isProfit)}`}>
                  {fmtSigned(companySummary.net)}
                </h3>
              ) : (
                <h4 className="text-base font-black text-zinc-900 dark:text-white mt-0.5">
                  {t.tap_to_check_balance}
                </h4>
              )}
            </div>

            <span className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0">
              {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{isVisible ? (isBn ? 'লুকান' : 'Hide') : isBn ? 'দেখুন' : 'View'}</span>
            </span>
          </div>

          {isVisible && (
            <div className="mt-3 pt-2.5 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-2 gap-3 text-xs tabular-nums">
              <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold">
                <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                <span>{fmtInline(companySummary.income)}</span>
              </div>
              <div className="flex items-center justify-end gap-1.5 text-rose-700 dark:text-rose-400 font-bold">
                <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                <span>{fmtInline(companySummary.expense)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 10. CLASSIC PROTASHA (Original Pill Design Preserved)
  const cardBorderClass = !isVisible
    ? 'border-slate-200/90 dark:border-slate-800'
    : isLoss
      ? 'border-rose-300 dark:border-rose-800/80'
      : isProfit
        ? 'border-emerald-300 dark:border-emerald-800/80'
        : 'border-slate-200 dark:border-slate-700';

  const iconBgClass = !isVisible
    ? 'shadow-sm'
    : isLoss
      ? 'from-rose-600 to-red-600 shadow-rose-500/35'
      : isProfit
        ? 'from-emerald-600 to-teal-600 shadow-emerald-500/35'
        : 'from-slate-600 to-slate-700 shadow-slate-500/20';

  const amountColorClass = amountColorClassFor(isLoss, isProfit);

  return (
    <div className={`relative ${wrapperOverlapClass}`}>
      <div
        onClick={handleToggle}
        style={
          !isVisible
            ? {
                borderColor: 'var(--brand-border)',
                boxShadow: '0 8px 22px -12px rgba(var(--brand-ring-rgb), 0.25)'
              }
            : undefined
        }
        className={`app-theme-card relative overflow-hidden w-full bg-white dark:bg-slate-900 rounded-3xl p-3.5 shadow-md dark:shadow-none border flex items-center justify-between gap-2 cursor-pointer select-none active:scale-[0.985] transition-all duration-200 ${cardBorderClass}`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            style={
              !isVisible || isLoading
                ? {
                    background: 'linear-gradient(135deg, var(--brand-grad-from), var(--brand-grad-to))',
                    color: 'var(--brand-on-gradient, #ffffff)'
                  }
                : undefined
            }
            className={`w-11 h-11 rounded-full bg-gradient-to-tr shadow-sm flex items-center justify-center text-white text-xl font-bold shrink-0 transition-colors ${
              isLoading ? 'animate-pulse' : ''
            } ${iconBgClass}`}
          >
            {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : '৳'}
          </div>

          <div className="flex flex-col justify-center min-w-0">
            {isLoading ? (
              <div className="animate-in fade-in duration-150 min-w-0 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>{isBn ? 'ব্যালেন্স লোড হচ্ছে...' : 'Loading balance...'}</span>
                </div>
                <div className="h-5 w-32 rounded-lg bg-slate-200/90 dark:bg-slate-700/80 animate-pulse" />
                <div className="h-2.5 w-44 max-w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ) : isVisible ? (
              <div className="animate-in fade-in zoom-in-95 duration-200 min-w-0">
                <span
                  className={`text-[11px] font-bold block -mb-0.5 truncate ${
                    isLoss
                      ? 'text-rose-600 dark:text-rose-400'
                      : isProfit
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {statusHeading}
                </span>
                <h3 className={`text-xl font-extrabold tracking-tight tabular-nums ${amountColorClass}`}>
                  {fmtSigned(companySummary.net)}
                </h3>
                <p className="text-[10px] font-medium text-slate-600 dark:text-slate-300 truncate tabular-nums">
                  {isBn
                    ? `আয় ${fmtInline(companySummary.income)} · ব্যয় ${fmtInline(companySummary.expense)}`
                    : `In ${fmtInline(companySummary.income)} · Out ${fmtInline(companySummary.expense)}`}
                </p>
              </div>
            ) : (
              <div className="animate-in fade-in duration-200 min-w-0">
                <h4 className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                  {t.tap_to_check_balance}
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  {isBn ? 'ট্যাপ করে কোম্পানির আয় - ব্যয় ব্যালেন্স দেখুন' : 'Tap to reveal company net balance'}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="pr-1 text-slate-500 dark:text-slate-300 hover:text-slate-700 dark:hover:text-white transition-colors shrink-0">
          {isLoading ? (
            <div
              style={{
                backgroundColor: 'var(--brand-soft-bg)',
                color: 'var(--brand-text)'
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center"
            >
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : isVisible ? (
            <div
              className={`flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                isLoss
                  ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                  : isProfit
                    ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                    : 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>{isBn ? 'লুকান' : 'Hide'}</span>
            </div>
          ) : (
            <div
              style={{
                backgroundColor: 'var(--brand-soft-bg)',
                color: 'var(--brand-text)'
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center"
            >
              <Eye className="w-4 h-4" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function amountColorClassFor(isLoss: boolean, isProfit: boolean): string {
  return isLoss
    ? 'text-rose-600 dark:text-rose-400'
    : isProfit
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-slate-900 dark:text-slate-100';
}
