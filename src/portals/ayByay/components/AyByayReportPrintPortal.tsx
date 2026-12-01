import React, { useEffect, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Transaction, SalaryPayment } from '../types';
import { formatCurrency, isIncomeTransaction, parseNumber } from '../data/categories';
import { toBengaliNumber } from '../../../utils/formatters';
import { AyByayReportKind, AyByayReportCategoryItem } from '../utils/ayByayReportPdf';

export interface AyByayReportPrintData {
  kind: AyByayReportKind;
  title: string;
  subtitle?: string;
  companyName?: string;
  periodLabel: string;
  currencySymbol?: string;
  transactions?: Transaction[];
  salaries?: SalaryPayment[];
  categoryBreakdown?: AyByayReportCategoryItem[];
  totals: {
    income: number;
    expense: number;
    net: number;
    paidSalary?: number;
    pendingSalary?: number;
  };
  categoryFilter?: string;
  searchQuery?: string;
}

interface AyByayReportPrintPortalProps {
  isOpen: boolean;
  data: AyByayReportPrintData | null;
  onAfterPrint: () => void;
}

function getAccentStyle(kind: AyByayReportKind) {
  switch (kind) {
    case 'income':
      return {
        borderColor: '#059669',
        badgeBg: '#ecfdf5',
        badgeText: '#065f46',
        badgeLabel: 'মোট আয় প্রতিবেদন'
      };
    case 'expense':
      return {
        borderColor: '#e11d48',
        badgeBg: '#fff1f2',
        badgeText: '#9f1239',
        badgeLabel: 'মোট ব্যয় প্রতিবেদন'
      };
    case 'bandwidth_ops':
      return {
        borderColor: '#0284c7',
        badgeBg: '#f0f9ff',
        badgeText: '#075985',
        badgeLabel: 'অপারেশন ও ব্যান্ডউইথ ব্যয়'
      };
    case 'staff_salary':
      return {
        borderColor: '#2563eb',
        badgeBg: '#eff6ff',
        badgeText: '#1e40af',
        badgeLabel: 'স্টাফ বেতন ও পে-রোল'
      };
    default:
      return {
        borderColor: '#312e81',
        badgeBg: '#eef2ff',
        badgeText: '#312e81',
        badgeLabel: 'আর্থিক স্টেটমেন্ট ও খতিয়ান'
      };
  }
}

function formatDateBn(dateStr?: string): string {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-');
  if (parts.length === 3) {
    return `${toBengaliNumber(parts[2])}/${toBengaliNumber(parts[1])}/${toBengaliNumber(parts[0])}`;
  }
  return toBengaliNumber(dateStr);
}

export const AyByayReportPrintPortal: React.FC<AyByayReportPrintPortalProps> = ({
  isOpen,
  data,
  onAfterPrint
}) => {
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen || !data) return;

    const div = document.createElement('div');
    div.id = 'aybyay-print-portal-root';
    div.className = 'hidden print:block';
    document.body.appendChild(div);
    document.body.classList.add('has-aybyay-print-portal');
    setPortalNode(div);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('has-aybyay-print-portal');
      try {
        div.remove();
      } catch {}
      setPortalNode(null);
      onAfterPrint();
    };

    const handleAfterPrint = () => cleanup();
    window.addEventListener('afterprint', handleAfterPrint);

    const printTimer = window.setTimeout(() => {
      window.print();
    }, 180);

    const safetyTimer = window.setTimeout(() => {
      cleanup();
    }, 60000);

    return () => {
      window.clearTimeout(printTimer);
      window.clearTimeout(safetyTimer);
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('has-aybyay-print-portal');
      try {
        div.remove();
      } catch {}
    };
  }, [isOpen, data, onAfterPrint]);

  const txnsWithRunning = useMemo(() => {
    if (!data?.transactions || data.kind === 'staff_salary') return [];
    let running = 0;
    return data.transactions.map((txn, idx) => {
      const amt = parseNumber(txn.amount);
      const isInc = isIncomeTransaction(txn);
      running = isInc ? running + amt : running - amt;
      return {
        txn,
        serial: idx + 1,
        amount: amt,
        isIncome: isInc,
        runningBalance: running
      };
    });
  }, [data]);

  if (!isOpen || !data || !portalNode) return null;

  const sym = data.currencySymbol || '৳';
  const company = data.companyName || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক';
  const accent = getAccentStyle(data.kind);
  const isPayroll = data.kind === 'staff_salary';
  const salaries = data.salaries || [];
  const topCategories = (data.categoryBreakdown || []).slice(0, 6);
  const todayFormatted = formatDateBn(new Date().toISOString().split('T')[0]);

  const filterParts: string[] = [];
  if (data.categoryFilter && data.categoryFilter !== 'all') {
    filterParts.push(`খাত: ${data.categoryFilter}`);
  }
  if (data.searchQuery && data.searchQuery.trim()) {
    filterParts.push(`সার্চ: "${data.searchQuery.trim()}"`);
  }

  return createPortal(
    <div
      id="printable-aybyay-report"
      className="bg-white text-slate-900 text-xs leading-relaxed"
    >
      {/* Official Header Banner */}
      <div
        className="border-b-4 pb-3 mb-4 flex items-start justify-between gap-4"
        style={{ borderColor: accent.borderColor }}
      >
        <div>
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            {company}
          </p>
          <h1 className="text-xl font-black text-slate-900 mt-0.5">
            {data.title}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {data.subtitle || `${data.periodLabel} • আনুষ্ঠানিক হিসাব বিবরণী`}
          </p>
          <div className="flex items-center gap-2 flex-wrap mt-2 text-[11px]">
            <span className="px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-300 font-bold text-slate-800">
              সময়কাল: {data.periodLabel}
            </span>
            {filterParts.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 font-semibold text-amber-800">
                {filterParts.join(' • ')}
              </span>
            )}
          </div>
        </div>

        <div className="text-right shrink-0">
          <span
            className="inline-block px-3 py-1 rounded-md text-[11px] font-bold border"
            style={{
              backgroundColor: accent.badgeBg,
              color: accent.badgeText,
              borderColor: accent.borderColor
            }}
          >
            {accent.badgeLabel}
          </span>
          <p className="text-[11px] text-slate-600 mt-2">
            প্রিন্টের তারিখ: <strong className="text-slate-900">{todayFormatted}</strong>
          </p>
          <p className="text-[11px] text-slate-600 mt-0.5">
            মোট রেকর্ড:{' '}
            <strong className="text-slate-900">
              {toBengaliNumber(isPayroll ? salaries.length : txnsWithRunning.length)} টি
            </strong>
          </p>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-3 gap-3 mb-4 aybyay-print-keep-together">
        {data.kind === 'income' && (
          <>
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <div className="text-[10px] font-bold text-emerald-700">সর্বমোট আয়</div>
              <div className="text-base font-black text-emerald-900 tabular-nums mt-0.5">
                {formatCurrency(data.totals.income, sym)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-600">মোট জমার এন্ট্রি ও গড়</div>
              <div className="text-base font-black text-slate-900 tabular-nums mt-0.5">
                {toBengaliNumber(txnsWithRunning.length)} টি •{' '}
                {formatCurrency(
                  txnsWithRunning.length > 0
                    ? Math.round(data.totals.income / txnsWithRunning.length)
                    : 0,
                  sym
                )}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-teal-50 border border-teal-200">
              <div className="text-[10px] font-bold text-teal-700">প্রধান আয়ের খাত</div>
              <div className="text-sm font-black text-teal-900 truncate mt-0.5">
                {topCategories[0]?.category || '-'}
              </div>
            </div>
          </>
        )}

        {(data.kind === 'expense' || data.kind === 'bandwidth_ops') && (
          <>
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
              <div className="text-[10px] font-bold text-rose-700">সর্বমোট ব্যয়</div>
              <div className="text-base font-black text-rose-900 tabular-nums mt-0.5">
                {formatCurrency(data.totals.expense, sym)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-bold text-slate-600">মোট খরচের এন্ট্রি ও গড়</div>
              <div className="text-base font-black text-slate-900 tabular-nums mt-0.5">
                {toBengaliNumber(txnsWithRunning.length)} টি •{' '}
                {formatCurrency(
                  txnsWithRunning.length > 0
                    ? Math.round(data.totals.expense / txnsWithRunning.length)
                    : 0,
                  sym
                )}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <div className="text-[10px] font-bold text-amber-800">সর্বোচ্চ ব্যয়ের খাত</div>
              <div className="text-sm font-black text-amber-950 truncate mt-0.5">
                {topCategories[0]?.category || '-'}
              </div>
            </div>
          </>
        )}

        {isPayroll && (
          <>
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <div className="text-[10px] font-bold text-emerald-700">পরিশোধিত বেতন</div>
              <div className="text-base font-black text-emerald-900 tabular-nums mt-0.5">
                {formatCurrency(data.totals.paidSalary ?? data.totals.expense, sym)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <div className="text-[10px] font-bold text-amber-800">বকেয়া বেতন</div>
              <div className="text-base font-black text-amber-950 tabular-nums mt-0.5">
                {formatCurrency(data.totals.pendingSalary ?? 0, sym)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
              <div className="text-[10px] font-bold text-blue-700">মোট স্টাফ রেকর্ড</div>
              <div className="text-base font-black text-blue-900 tabular-nums mt-0.5">
                {toBengaliNumber(salaries.length)} জন
              </div>
            </div>
          </>
        )}

        {(data.kind === 'net_profit' || data.kind === 'ledger') && (
          <>
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <div className="text-[10px] font-bold text-emerald-700">সর্বমোট আয় (+)</div>
              <div className="text-base font-black text-emerald-900 tabular-nums mt-0.5">
                {formatCurrency(data.totals.income, sym)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
              <div className="text-[10px] font-bold text-rose-700">সর্বমোট ব্যয় (-)</div>
              <div className="text-base font-black text-rose-900 tabular-nums mt-0.5">
                {formatCurrency(data.totals.expense, sym)}
              </div>
            </div>
            <div
              className={`p-3 rounded-lg border ${
                data.totals.net >= 0
                  ? 'bg-indigo-50 border-indigo-200'
                  : 'bg-red-50 border-red-200'
              }`}
            >
              <div
                className={`text-[10px] font-bold ${
                  data.totals.net >= 0 ? 'text-indigo-700' : 'text-red-700'
                }`}
              >
                {data.totals.net >= 0 ? 'নিট উদ্বৃত্ত / লাভ' : 'নিট ঘাটতি / লস'}
              </div>
              <div
                className={`text-base font-black tabular-nums mt-0.5 ${
                  data.totals.net >= 0 ? 'text-indigo-950' : 'text-red-800'
                }`}
              >
                {formatCurrency(data.totals.net, sym)}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Category Breakdown Summary Grid */}
      {!isPayroll && topCategories.length > 0 && (
        <div className="mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200 aybyay-print-keep-together">
          <div className="text-[11px] font-bold text-slate-800 mb-2">
            খাতভিত্তিক সংক্ষিপ্ত হিসাব
          </div>
          <div className="grid grid-cols-3 gap-2">
            {topCategories.map((cat) => (
              <div
                key={cat.category}
                className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="font-semibold text-slate-700 truncate">{cat.category}</span>
                <span className="font-black text-slate-900 tabular-nums shrink-0">
                  {formatCurrency(cat.amount, sym)} ({toBengaliNumber(cat.percentage)}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-page Repeating Table */}
      {isPayroll ? (
        <table className="w-full text-[11px] border border-slate-300">
          <thead>
            <tr className="bg-slate-900 text-white font-bold">
              <th className="py-2 px-2 border-r border-slate-700 text-center w-12">ক্রমিক</th>
              <th className="py-2 px-2.5 border-r border-slate-700 text-left">স্টাফের নাম ও পদবি</th>
              <th className="py-2 px-2 border-r border-slate-700 text-center w-28">মাস / তারিখ</th>
              <th className="py-2 px-2.5 border-r border-slate-700 text-right w-28">মূল ও বোনাস</th>
              <th className="py-2 px-2.5 border-r border-slate-700 text-right w-24">কর্তন</th>
              <th className="py-2 px-2.5 border-r border-slate-700 text-right w-28">নিট বেতন</th>
              <th className="py-2 px-2 text-center w-24">অবস্থা</th>
            </tr>
          </thead>
          <tbody>
            {salaries.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-500">
                  এই সময়কালে কোনো বেতন রেকর্ড পাওয়া যায়নি।
                </td>
              </tr>
            ) : (
              salaries.map((sal, idx) => {
                const baseBonus = parseNumber(sal.baseSalary) + parseNumber(sal.bonusOrAllowance);
                const deduction = parseNumber(sal.deductionOrAdvance);
                const isPaid = sal.paymentStatus === 'paid';
                return (
                  <tr
                    key={sal.id || idx}
                    className={`border-b border-slate-200 ${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}`}
                  >
                    <td className="py-2 px-2 border-r border-slate-200 text-center font-bold text-slate-600">
                      {toBengaliNumber(idx + 1)}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-200">
                      <div className="font-bold text-slate-900">{sal.staffName || 'কর্মী'}</div>
                      <div className="text-[10px] text-slate-500">{sal.staffDesignation || 'স্টাফ'}</div>
                    </td>
                    <td className="py-2 px-2 border-r border-slate-200 text-center text-slate-700">
                      {sal.paymentDate ? formatDateBn(sal.paymentDate) : toBengaliNumber(sal.month || '-')}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-200 text-right font-semibold tabular-nums">
                      {formatCurrency(baseBonus, sym)}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-200 text-right font-semibold text-rose-700 tabular-nums">
                      {deduction > 0 ? formatCurrency(deduction, sym) : '-'}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-200 text-right font-black text-slate-900 tabular-nums">
                      {formatCurrency(sal.netSalary, sym)}
                    </td>
                    <td className="py-2 px-2 text-center font-bold">
                      <span className={isPaid ? 'text-emerald-700' : 'text-amber-700'}>
                        {isPaid ? '✓ পরিশোধিত' : 'বকেয়া'}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      ) : (
        <table className="w-full text-[11px] border border-slate-300">
          <thead>
            <tr className="bg-slate-900 text-white font-bold">
              <th className="py-2 px-2 border-r border-slate-700 text-center w-12">ক্রমিক</th>
              <th className="py-2 px-2 border-r border-slate-700 text-center w-24">তারিখ</th>
              <th className="py-2 px-2.5 border-r border-slate-700 text-left">বিবরণ ও মাধ্যম</th>
              <th className="py-2 px-2 border-r border-slate-700 text-left w-36">ক্যাটাগরি</th>
              <th className="py-2 px-2.5 border-r border-slate-700 text-right w-28">পরিমাণ</th>
              <th className="py-2 px-2.5 text-right w-28">চলতি ব্যালেন্স</th>
            </tr>
          </thead>
          <tbody>
            {txnsWithRunning.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-500">
                  এই সময়কাল বা ফিল্টারে কোনো লেনদেন পাওয়া যায়নি।
                </td>
              </tr>
            ) : (
              txnsWithRunning.map(({ txn, serial, amount, isIncome, runningBalance }) => (
                <tr
                  key={txn.id || serial}
                  className={`border-b border-slate-200 ${serial % 2 === 0 ? 'bg-slate-50/70' : 'bg-white'}`}
                >
                  <td className="py-2 px-2 border-r border-slate-200 text-center font-bold text-slate-600">
                    {toBengaliNumber(serial)}
                  </td>
                  <td className="py-2 px-2 border-r border-slate-200 text-center whitespace-nowrap text-slate-700 font-medium">
                    {formatDateBn(txn.date)}
                  </td>
                  <td className="py-2 px-2.5 border-r border-slate-200">
                    <div className="font-bold text-slate-900">{txn.description || txn.category || 'লেনদেন'}</div>
                    <div className="text-[10px] text-slate-500">
                      {txn.paymentMethod || 'নগদ'}
                      {txn.note ? ` • ${txn.note}` : ''}
                    </div>
                  </td>
                  <td className="py-2 px-2 border-r border-slate-200 font-semibold text-slate-700">
                    {txn.category || 'সাধারণ'}
                  </td>
                  <td
                    className={`py-2 px-2.5 border-r border-slate-200 text-right font-black tabular-nums whitespace-nowrap ${
                      isIncome ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {isIncome ? '+' : '-'}
                    {formatCurrency(amount, sym)}
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                      runningBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
                    }`}
                  >
                    {formatCurrency(runningBalance, sym)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}

      {/* Grand Summary & Authority Signatures */}
      <div className="mt-5 aybyay-print-keep-together">
        <div
          className="p-3.5 rounded-lg border-2 flex items-center justify-between gap-4"
          style={{
            backgroundColor: accent.badgeBg,
            borderColor: accent.borderColor
          }}
        >
          <div>
            <div className="text-sm font-black text-slate-900">চূড়ান্ত হিসাব সারসংক্ষেপ</div>
            <div className="text-[11px] text-slate-600 mt-0.5">
              হিসাবকাল: {data.periodLabel} • মোট রেকর্ড:{' '}
              {toBengaliNumber(isPayroll ? salaries.length : txnsWithRunning.length)} টি
            </div>
          </div>

          <div className="text-right tabular-nums">
            {isPayroll ? (
              <>
                <div className="text-sm font-black text-emerald-800">
                  মোট পরিশোধিত: {formatCurrency(data.totals.paidSalary ?? data.totals.expense, sym)}
                </div>
                <div className="text-xs font-bold text-amber-800">
                  মোট বকেয়া: {formatCurrency(data.totals.pendingSalary ?? 0, sym)}
                </div>
              </>
            ) : data.kind === 'income' ? (
              <div className="text-base font-black text-emerald-900">
                সর্বমোট আয়: {formatCurrency(data.totals.income, sym)}
              </div>
            ) : data.kind === 'expense' || data.kind === 'bandwidth_ops' ? (
              <div className="text-base font-black text-rose-900">
                সর্বমোট ব্যয়: {formatCurrency(data.totals.expense, sym)}
              </div>
            ) : (
              <>
                <div className="text-[11px] font-bold text-slate-700">
                  আয়: {formatCurrency(data.totals.income, sym)} | ব্যয়:{' '}
                  {formatCurrency(data.totals.expense, sym)}
                </div>
                <div
                  className={`text-base font-black ${
                    data.totals.net >= 0 ? 'text-indigo-950' : 'text-rose-800'
                  }`}
                >
                  নিট ব্যালেন্স: {formatCurrency(data.totals.net, sym)}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="pt-12 pb-2 flex items-end justify-between text-xs text-slate-700">
          <div className="text-center w-48">
            <div className="border-t border-slate-500 pt-1.5 font-semibold">
              প্রস্তুতকারী / হিসাবরক্ষক
            </div>
          </div>
          <div className="text-[10px] text-slate-400">
            {company} • স্বয়ংক্রিয় প্রতিবেদন
          </div>
          <div className="text-center w-48">
            <div className="border-t border-slate-500 pt-1.5 font-semibold">
              অ্যাডমিন / কর্তৃপক্ষের স্বাক্ষর
            </div>
          </div>
        </div>
      </div>
    </div>,
    portalNode
  );
};
