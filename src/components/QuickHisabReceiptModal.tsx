import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Printer,
  Download,
  Copy,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Wallet,
  Users,
  FileText,
  Loader2,
  ShieldCheck
} from 'lucide-react';
import { Language, QuickHisabOwner } from '../types';
import { formatCurrency, formatSignedCurrency, toBengaliNumber } from '../utils/formatters';
import { getMonthBengaliName } from '../portals/ayByay/data/categories';
import { OwnerDividendBreakdown, OwnersDividendLedgerResult } from '../utils/ownerDueSync';
import {
  generateAllOwnersMasterReceiptPdf,
  generateOwnerDividendReceiptPdf,
  QuickHisabSummaryInfo
} from '../utils/quickHisabReceiptPdf';
import { sounds } from '../utils/audio';
import { showToast } from '../utils/uiFeedback';

export interface QuickHisabReceiptModalProps {
  isOpen: boolean;
  initialMode: 'owner' | 'master';
  breakdown?: OwnerDividendBreakdown | null;
  ownerIndex?: number;
  owners: QuickHisabOwner[];
  ledger: OwnersDividendLedgerResult;
  summary: QuickHisabSummaryInfo;
  selectedMonth: string;
  cashReserveNote?: string;
  lang: Language;
  onClose: () => void;
}

export const QuickHisabReceiptModal: React.FC<QuickHisabReceiptModalProps> = ({
  isOpen,
  initialMode,
  breakdown,
  ownerIndex = 0,
  owners,
  ledger,
  summary,
  selectedMonth,
  cashReserveNote,
  lang,
  onClose
}) => {
  const isBn = lang === 'bn';
  const [mode, setMode] = useState<'owner' | 'master'>(initialMode);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode === 'owner' && breakdown ? 'owner' : 'master');
    }
  }, [isOpen, initialMode, breakdown]);

  const receiptNo = useMemo(() => {
    const cleanMonth = selectedMonth.replace('-', '');
    if (mode === 'owner' && breakdown) {
      const idTail = String(breakdown.owner.id).replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '01';
      return `QH-${cleanMonth}-${idTail}`;
    }
    return `QH-${cleanMonth}-ALL`;
  }, [selectedMonth, mode, breakdown]);

  useEffect(() => {
    if (!isPrinting) return;
    const cleanup = () => {
      document.body.classList.remove('has-quickhisab-print-portal');
      setIsPrinting(false);
    };
    window.addEventListener('afterprint', cleanup);
    const timer = window.setTimeout(() => {
      try {
        window.print();
      } catch {}
    }, 80);
    const safetyTimer = window.setTimeout(cleanup, 60000);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      window.clearTimeout(timer);
      window.clearTimeout(safetyTimer);
      document.body.classList.remove('has-quickhisab-print-portal');
    };
  }, [isPrinting]);

  if (!isOpen) return null;

  const {
    totalShareUnits,
    byOwnerId,
    effectiveCashReserve,
    distributableProfit,
    isLoss,
    totalGrossDividend,
    totalDeductedFromSalary,
    totalDeductedFromDividend,
    totalNetPayableAfterDeduction
  } = ledger;
  const hasProfitToShare = !isLoss && distributableProfit > 0;
  const monthLabel = isBn ? getMonthBengaliName(selectedMonth) : selectedMonth;
  const renderAmt = (amt: number) => formatCurrency(amt, lang);
  const renderSigned = (amt: number) => formatSignedCurrency(amt, lang);
  const printDate = new Date().toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });

  const handleDownloadPdf = async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    sounds.playTap();
    try {
      if (mode === 'owner' && breakdown) {
        await generateOwnerDividendReceiptPdf({
          breakdown,
          ownerIndex,
          ledger,
          summary,
          selectedMonth,
          cashReserveNote,
          receiptNo,
          lang
        });
      } else {
        await generateAllOwnersMasterReceiptPdf({
          owners,
          ledger,
          summary,
          selectedMonth,
          cashReserveNote,
          receiptNo,
          lang
        });
      }
      sounds.playSuccess();
      showToast(isBn ? 'রশিদ PDF সফলভাবে ডাউনলোড হয়েছে' : 'Receipt PDF downloaded successfully', 'success');
    } catch (err) {
      console.error('Quick Hisab receipt PDF error:', err);
      showToast(isBn ? 'PDF ডাউনলোড করতে সমস্যা হয়েছে' : 'Failed to generate PDF', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handlePrint = () => {
    sounds.playTap();
    document.body.classList.add('has-quickhisab-print-portal');
    setIsPrinting(true);
  };

  const handleCopyMemo = async () => {
    sounds.playTap();
    let text = '';
    if (mode === 'owner' && breakdown) {
      const {
        owner,
        shareUnits,
        sharePercentage,
        grossShare,
        signedShareAmount,
        isAlsoStaff,
        staffRoles,
        monthlySalaryPayableBeforeDeduction,
        deductedFromSalary,
        remainingSalaryPayable,
        dueAfterSalaryDeduction,
        applicableCompanyDue,
        deductedAmount,
        netPayable,
        unpaidDueAfterDividend
      } = breakdown;
      text = [
        '====================================',
        isBn ? '  প্রত্যাশা ক্যাবল নেটওয়ার্ক' : '  Protasha Cable Network',
        isLoss
          ? isBn ? '  মালিকের মাসিক লস / ঘাটতি বিবরণী' : '  Owner Monthly Loss Statement'
          : isBn ? '  মালিকের লভ্যাংশ ও হিসাব রশিদ' : '  Owner Profit Dividend Receipt',
        '====================================',
        `${isBn ? 'রশিদ নং' : 'Receipt'}: #${receiptNo}`,
        `${isBn ? 'মাস' : 'Month'}: ${monthLabel}`,
        `${isBn ? 'মালিকের নাম' : 'Owner'}: ${owner.name}${isAlsoStaff ? (isBn ? ' [মালিক ও স্টাফ — একই ব্যক্তি]' : ' [Owner & Staff]') : ''}`,
        isAlsoStaff
          ? `${isBn ? 'পদবি ও বেতন' : 'Staff Role & Salary'}: ${staffRoles[0] || (isBn ? 'স্টাফ' : 'Staff')} (${renderAmt(monthlySalaryPayableBeforeDeduction)})`
          : '',
        `${isBn ? 'শেয়ার অংশ' : 'Share'}: ${isBn ? toBengaliNumber(shareUnits) : shareUnits} / ${isBn ? toBengaliNumber(totalShareUnits) : totalShareUnits} (${sharePercentage.toFixed(2)}%)`,
        '------------------------------------',
        `${isBn ? 'মোট আয়' : 'Total Income'}: ${renderAmt(summary.totalIncome)}`,
        `${isBn ? 'মোট ব্যয়' : 'Total Expense'}: ${renderAmt(summary.totalExpense)}`,
        `${summary.netProfit < 0 ? (isBn ? 'নিট লস' : 'Net Loss') : (isBn ? 'মোট নিট লাভ' : 'Net Profit')}: ${renderSigned(summary.netProfit)}`,
        effectiveCashReserve > 0
          ? `${isBn ? 'ক্যাশ রিজার্ভ' : 'Cash Reserve'}: -${renderAmt(effectiveCashReserve)}`
          : '',
        effectiveCashReserve > 0
          ? `${isBn ? 'বণ্টনযোগ্য তহবিল' : 'Distributable'}: ${renderAmt(distributableProfit)}`
          : '',
        `${isLoss ? (isBn ? 'মালিকের লস অংশ' : 'Loss Share') : (isBn ? 'মালিকের মোট লভ্যাংশ' : 'Gross Dividend')}: ${isLoss ? renderSigned(signedShareAmount) : renderAmt(grossShare)}`,
        (applicableCompanyDue > 0 || deductedFromSalary > 0 || deductedAmount > 0)
          ? `${isBn ? `${monthLabel} মাসের কোম্পানি পাওনা` : `${monthLabel} Company Due`}: ${renderAmt(applicableCompanyDue)}`
          : '',
        isAlsoStaff && (applicableCompanyDue > 0 || deductedFromSalary > 0)
          ? `${isBn ? '১ম ধাপ: স্টাফ বেতন থেকে কর্তন' : 'Step 1: Salary Deduction'}: -${renderAmt(deductedFromSalary)} (${isBn ? 'বাকি বেতন' : 'Rem Salary'}: ${renderAmt(remainingSalaryPayable)})`
          : '',
        isAlsoStaff && (applicableCompanyDue > 0 || deductedFromSalary > 0)
          ? `${isBn ? 'বেতন কর্তনের পর অবশিষ্ট পাওনা' : 'Due After Salary'}: ${renderAmt(dueAfterSalaryDeduction)}`
          : '',
        (deductedAmount > 0 || (applicableCompanyDue > 0 && isAlsoStaff))
          ? `${isBn ? `${isAlsoStaff ? '২য় ধাপ: ' : ''}লভ্যাংশ থেকে কর্তন` : 'Dividend Deduction'}: -${renderAmt(deductedAmount)}`
          : '',
        unpaidDueAfterDividend > 0
          ? `${isBn ? 'কর্তনের পরও বকেয়া পাওনা' : 'Remaining Unpaid Due'}: ${renderAmt(unpaidDueAfterDividend)}`
          : '',
        '------------------------------------',
        `${isBn ? 'চূড়ান্ত প্রাপ্য নিট লভ্যাংশ' : 'Final Net Payable'}: ${renderAmt(netPayable)}`,
        '====================================',
        isBn ? 'হেল্পলাইন: ০১৭৭৭-৮৭৭২০৭' : 'Helpline: 01777-877207'
      ]
        .filter(Boolean)
        .join('\n');
    } else {
      const lines = owners.map((o, idx) => {
        const bd = byOwnerId[String(o.id)];
        const sh = bd ? bd.shareUnits : Number(o.shareUnits) || 0;
        const val = isLoss ? renderSigned(bd?.signedShareAmount || 0) : renderAmt(bd?.netPayable || 0);
        const tag = bd?.isAlsoStaff ? (isBn ? ' [মালিক ও স্টাফ]' : ' [Owner+Staff]') : '';
        const dedParts = [
          bd && bd.deductedFromSalary > 0 ? `${isBn ? 'বেতন কর্তন' : 'Sal'}: -${renderAmt(bd.deductedFromSalary)}` : '',
          bd && bd.deductedAmount > 0 ? `${isBn ? 'লভ্যাংশ কর্তন' : 'Div'}: -${renderAmt(bd.deductedAmount)}` : ''
        ].filter(Boolean).join(', ');
        return `${idx + 1}. ${o.name}${tag} (${sh} অংশ)${dedParts ? ` [${dedParts}]` : ''} => ${val}`;
      });
      text = [
        '====================================',
        isBn ? '  প্রত্যাশা ক্যাবল নেটওয়ার্ক' : '  Protasha Cable Network',
        `${isBn ? 'মালিকদের মাস্টার লভ্যাংশ শীট' : 'Masters Profit Distribution'} (${monthLabel})`,
        `#${receiptNo}`,
        '====================================',
        `${isBn ? 'মোট আয়' : 'Income'}: ${renderAmt(summary.totalIncome)} | ${isBn ? 'মোট ব্যয়' : 'Expense'}: ${renderAmt(summary.totalExpense)}`,
        `${summary.netProfit < 0 ? (isBn ? 'নিট লস' : 'Net Loss') : (isBn ? 'নিট লাভ' : 'Net Profit')}: ${renderSigned(summary.netProfit)}`,
        effectiveCashReserve > 0 ? `${isBn ? 'ক্যাশ রিজার্ভ' : 'Cash Reserve'}: -${renderAmt(effectiveCashReserve)}` : '',
        `${isBn ? 'বণ্টনযোগ্য তহবিল' : 'Distributable'}: ${renderAmt(distributableProfit)} (${toBengaliNumber(totalShareUnits)} অংশ)`,
        '------------------------------------',
        ...lines,
        '------------------------------------',
        totalDeductedFromSalary > 0 ? `${isBn ? 'মোট বেতন থেকে কর্তন' : 'Total Salary Deducted'}: -${renderAmt(totalDeductedFromSalary)}` : '',
        totalDeductedFromDividend > 0 ? `${isBn ? 'মোট লভ্যাংশ থেকে কর্তন' : 'Total Dividend Deducted'}: -${renderAmt(totalDeductedFromDividend)}` : '',
        `${isBn ? 'সর্বমোট নিট প্রদেয়' : 'Total Net Payable'}: ${renderAmt(totalNetPayableAfterDeduction)}`,
        '===================================='
      ]
        .filter(Boolean)
        .join('\n');
    }

    try {
      await navigator.clipboard.writeText(text);
      showToast(isBn ? 'রশিদের মেমো কপি করা হয়েছে' : 'Receipt memo copied', 'success');
    } catch {
      showToast(isBn ? 'কপি করা যায়নি' : 'Copy failed', 'error');
    }
  };

  // Shared voucher body used both in the modal preview and the #quickhisab-print-portal
  const renderVoucherDocument = (forPrint = false) => {
    const headerTone = isLoss
      ? 'from-rose-700 via-red-700 to-rose-900'
      : hasProfitToShare
      ? 'from-emerald-700 via-teal-700 to-emerald-800'
      : 'from-slate-800 via-slate-700 to-slate-900';

    return (
      <div
        className={`bg-white text-slate-900 ${
          forPrint ? 'p-4' : 'rounded-2xl border border-slate-200 overflow-hidden shadow-sm'
        }`}
      >
        {/* Official Voucher Header */}
        <div className={`bg-gradient-to-br ${headerTone} text-white p-5 ${forPrint ? 'rounded-xl mb-4' : ''}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center font-black text-base">
                  প্র
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-black leading-tight">
                    {isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : 'Protasha Cable Network'}
                  </h2>
                  <p className="text-[11px] text-white/85">
                    {isBn
                      ? 'দত্তপাড়া আনন্দ বাজার (টানা ব্রীজ), ইসলামপুর, জামালপুর'
                      : 'Dattapara Ananda Bazar, Islampur, Jamalpur'}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-white/80 mt-2">
                {isBn ? 'হেল্পলাইন: ০১৭৭৭-৮৭৭২০৭' : 'Helpline: 01777-877207'} ·{' '}
                {mode === 'owner'
                  ? isLoss
                    ? isBn ? 'মালিকের লস / ঘাটতি রশিদ' : 'Owner Loss Statement'
                    : isBn ? 'মালিকের লভ্যাংশ বণ্টন রশিদ' : 'Owner Dividend Receipt'
                  : isBn
                  ? `সকল মালিক (${toBengaliNumber(totalShareUnits)} অংশ) মাস্টার বণ্টন শীট`
                  : `All Owners (${totalShareUnits} Shares) Master Sheet`}
              </p>
            </div>

            <div className="text-right">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/20 text-[11px] font-black">
                {isLoss ? <TrendingDown className="w-3.5 h-3.5" /> : <TrendingUp className="w-3.5 h-3.5" />}
                {isLoss
                  ? isBn ? 'লস / ঘাটতি' : 'NET LOSS'
                  : hasProfitToShare
                  ? isBn ? 'লাভ বণ্টন রশিদ' : 'PROFIT RECEIPT'
                  : isBn ? 'ক্যাশ রিজার্ভ' : 'RESERVED'}
              </span>
              <p className="text-xs font-bold mt-1.5 tabular-nums">#{receiptNo}</p>
              <p className="text-[11px] text-white/85">{monthLabel}</p>
              <p className="text-[10px] text-white/75">{printDate}</p>
            </div>
          </div>
        </div>

        {/* Voucher Body */}
        <div className={forPrint ? 'space-y-4' : 'p-4 sm:p-5 space-y-4'}>
          {mode === 'owner' && breakdown ? (
            <>
              {/* Owner Identity Strip */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 qh-print-keep-together">
                <div className="flex items-center gap-3 min-w-0">
                  {breakdown.owner.avatarUrl && !forPrint ? (
                    <img
                      src={breakdown.owner.avatarUrl}
                      alt={breakdown.owner.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center font-black text-base text-white shrink-0 ${
                        isLoss ? 'bg-rose-600' : hasProfitToShare ? 'bg-emerald-600' : 'bg-slate-700'
                      }`}
                    >
                      {isBn ? toBengaliNumber(ownerIndex + 1) : ownerIndex + 1}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm sm:text-base font-black text-slate-900 truncate">
                        {breakdown.owner.name}
                      </h3>
                      {breakdown.isAlsoStaff && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-extrabold whitespace-nowrap">
                          {isBn ? 'মালিক ও স্টাফ (একই ব্যক্তি)' : 'Owner & Staff'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 font-semibold">
                      {breakdown.isHalf
                        ? isBn
                          ? `অর্ধেক মালিক (${toBengaliNumber(breakdown.shareUnits)} / ${toBengaliNumber(totalShareUnits)} অংশ)`
                          : `Half Owner (${breakdown.shareUnits}/${totalShareUnits})`
                        : isBn
                        ? `পূর্ণ মালিক (${toBengaliNumber(breakdown.shareUnits)} / ${toBengaliNumber(totalShareUnits)} অংশ)`
                        : `Full Owner (${breakdown.shareUnits}/${totalShareUnits})`}{' '}
                      · <span className="tabular-nums">{breakdown.sharePercentage.toFixed(2)}%</span>
                      {breakdown.isAlsoStaff && (
                        <span className="text-indigo-700 font-bold">
                          {' '}· {breakdown.staffRoles[0] || (isBn ? 'স্টাফ' : 'Staff')} (
                          {isBn ? 'বেতন' : 'Salary'}: {renderAmt(breakdown.monthlySalaryPayableBeforeDeduction)})
                        </span>
                      )}
                    </p>
                    {(breakdown.owner.phone || breakdown.owner.address) && (
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {[breakdown.owner.phone, breakdown.owner.address].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Financial Breakdown Ledger */}
              <div className="rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-200 text-xs sm:text-sm qh-print-keep-together">
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600">{isBn ? `মোট কোম্পানি আয় (${monthLabel})` : `Total Income (${monthLabel})`}</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{renderAmt(summary.totalIncome)}</span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-600">
                    {isBn
                      ? `মোট ব্যয় (বেতন ${renderAmt(summary.staffSalary)} + অন্যান্য ${renderAmt(summary.otherExpense)})`
                      : 'Total Expense'}
                  </span>
                  <span className="font-bold text-rose-600 tabular-nums">- {renderAmt(summary.totalExpense)}</span>
                </div>
                <div
                  className={`px-4 py-2.5 flex items-center justify-between gap-2 font-bold ${
                    summary.netProfit < 0 ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-900'
                  }`}
                >
                  <span>
                    {summary.netProfit < 0
                      ? isBn ? 'কোম্পানির নিট লস / ঘাটতি' : 'Company Net Loss'
                      : isBn ? 'কোম্পানির মোট নিট লাভ' : 'Company Net Profit'}
                  </span>
                  <span className={`font-black tabular-nums ${summary.netProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {renderSigned(summary.netProfit)}
                  </span>
                </div>

                {effectiveCashReserve > 0 && (
                  <>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-amber-50/70">
                      <span className="text-amber-900 font-semibold">
                        {isBn ? '(-) এডমিন ক্যাশ রিজার্ভ (হাতে রাখা টাকা)' : '(-) Admin Cash Reserve'}
                        {cashReserveNote ? ` (${cashReserveNote})` : ''}
                      </span>
                      <span className="font-bold text-amber-700 tabular-nums">
                        - {renderAmt(effectiveCashReserve)}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-2 font-bold">
                      <span className="text-slate-800">
                        {isBn
                          ? `(=) বণ্টনযোগ্য নিট তহবিল (÷ ${toBengaliNumber(totalShareUnits)} অংশ)`
                          : `(=) Distributable Pool (÷ ${totalShareUnits})`}
                      </span>
                      <span className="font-black text-emerald-700 tabular-nums">
                        {renderAmt(distributableProfit)}
                      </span>
                    </div>
                  </>
                )}

                <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    {isLoss
                      ? isBn
                        ? `মালিকের আনুপাতিক লস অংশ (${toBengaliNumber(breakdown.shareUnits)} / ${toBengaliNumber(totalShareUnits)})`
                        : 'Owner Loss Share'
                      : isBn
                      ? `মালিকের মোট প্রাপ্য লভ্যাংশ (${toBengaliNumber(breakdown.shareUnits)} / ${toBengaliNumber(totalShareUnits)})`
                      : 'Owner Gross Dividend'}
                  </span>
                  <span
                    className={`font-black tabular-nums ${
                      isLoss ? 'text-rose-600' : hasProfitToShare ? 'text-emerald-700' : 'text-slate-700'
                    }`}
                  >
                    {isLoss ? renderSigned(breakdown.signedShareAmount) : renderAmt(breakdown.grossShare)}
                  </span>
                </div>

                {(breakdown.applicableCompanyDue > 0 || breakdown.deductedFromSalary > 0 || breakdown.deductedAmount > 0 || breakdown.isAlsoStaff) && (
                  <>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-slate-600">
                        {isBn ? `কোম্পানি পাওনা (${monthLabel} মাস)` : `Company Due (${monthLabel})`}
                      </span>
                      <span className="font-bold text-rose-600 tabular-nums">
                        {renderAmt(breakdown.applicableCompanyDue)}
                      </span>
                    </div>
                    {breakdown.isAlsoStaff && (
                      <>
                        <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-indigo-50/60">
                          <div>
                            <p className="text-indigo-900 font-semibold">
                              {isBn ? '১ম ধাপ: (-) স্টাফ বেতন থেকে পাওনা কর্তন' : 'Step 1: (-) Deducted from Staff Salary'}
                            </p>
                            <p className="text-[11px] text-indigo-700 tabular-nums">
                              {isBn
                                ? `মাসিক বেতন: ${renderAmt(breakdown.monthlySalaryPayableBeforeDeduction)} · বাকি বেতন: ${renderAmt(breakdown.remainingSalaryPayable)}`
                                : `Salary: ${renderAmt(breakdown.monthlySalaryPayableBeforeDeduction)} · Remaining: ${renderAmt(breakdown.remainingSalaryPayable)}`}
                            </p>
                          </div>
                          <span className="font-bold text-indigo-700 tabular-nums">
                            {breakdown.deductedFromSalary > 0 ? `- ${renderAmt(breakdown.deductedFromSalary)}` : renderAmt(0)}
                          </span>
                        </div>
                        <div className="px-4 py-2 flex items-center justify-between gap-2 bg-slate-50">
                          <span className="text-slate-700 font-semibold">
                            {isBn ? '(=) বেতন কর্তনের পর অবশিষ্ট পাওনা' : '(=) Remaining Due After Salary'}
                          </span>
                          <span className="font-bold text-slate-800 tabular-nums">
                            {renderAmt(breakdown.dueAfterSalaryDeduction)}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-amber-800 font-semibold">
                        {isBn
                          ? `${breakdown.isAlsoStaff ? '২য় ধাপ: ' : ''}(-) মালিকের লভ্যাংশ থেকে কোম্পানি পাওনা কর্তন`
                          : `${breakdown.isAlsoStaff ? 'Step 2: ' : ''}(-) Due Deducted from Dividend`}
                      </span>
                      <span className="font-bold text-amber-700 tabular-nums">
                        {breakdown.deductedAmount > 0 ? `- ${renderAmt(breakdown.deductedAmount)}` : renderAmt(0)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Final Payable Highlight Box */}
              <div
                className={`p-4 rounded-xl border-2 flex items-center justify-between gap-3 qh-print-keep-together ${
                  isLoss
                    ? 'bg-rose-50 border-rose-300'
                    : hasProfitToShare
                    ? 'bg-emerald-50 border-emerald-300'
                    : 'bg-slate-50 border-slate-300'
                }`}
              >
                <div>
                  <p
                    className={`text-xs font-black ${
                      isLoss ? 'text-rose-900' : hasProfitToShare ? 'text-emerald-900' : 'text-slate-800'
                    }`}
                  >
                    {isLoss
                      ? isBn ? 'চূড়ান্ত বণ্টনযোগ্য লভ্যাংশ (লস থাকায় শূন্য)' : 'Final Dividend (Loss)'
                      : isBn ? 'চূড়ান্ত প্রাপ্য নিট লভ্যাংশ (হাতে প্রদেয়)' : 'Final Net Dividend Payable'}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {isLoss
                      ? isBn
                        ? `এই মাসে ${renderSigned(breakdown.signedShareAmount)} ঘাটতি থাকায় নগদ বণ্টন নেই`
                        : `Loss share ${renderSigned(breakdown.signedShareAmount)}`
                      : breakdown.unpaidDueAfterDividend > 0
                      ? isBn
                        ? `কর্তনের পরও বকেয়া পাওনা: ${renderAmt(breakdown.unpaidDueAfterDividend)}`
                        : `Remaining due: ${renderAmt(breakdown.unpaidDueAfterDividend)}`
                      : breakdown.isAlsoStaff && breakdown.deductedFromSalary > 0
                      ? isBn
                        ? `স্টাফ বেতন থেকে ${renderAmt(breakdown.deductedFromSalary)} সমন্বয় হয়েছে · বাকি প্রাপ্য বেতন: ${renderAmt(breakdown.remainingSalaryPayable)}`
                        : `${renderAmt(breakdown.deductedFromSalary)} deducted from salary · Remaining salary: ${renderAmt(breakdown.remainingSalaryPayable)}`
                      : isBn
                      ? `সর্বমোট ${toBengaliNumber(totalShareUnits)} অংশের অনুপাতে নির্ধারিত`
                      : `Auto-distributed across ${totalShareUnits} shares`}
                  </p>
                </div>
                <p
                  className={`text-xl sm:text-2xl font-black tabular-nums ${
                    isLoss ? 'text-rose-600' : hasProfitToShare ? 'text-emerald-700' : 'text-slate-800'
                  }`}
                >
                  {renderAmt(breakdown.netPayable)}
                </p>
              </div>
            </>
          ) : (
            /* MASTER 12.5 SHARE DISTRIBUTION SHEET */
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 qh-print-keep-together">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-[10px] font-bold text-slate-600">{isBn ? 'মোট আয়' : 'Total Income'}</p>
                  <p className="text-sm font-black text-emerald-700 tabular-nums mt-0.5">{renderAmt(summary.totalIncome)}</p>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <p className="text-[10px] font-bold text-slate-600">{isBn ? 'মোট ব্যয়' : 'Total Expense'}</p>
                  <p className="text-sm font-black text-rose-600 tabular-nums mt-0.5">{renderAmt(summary.totalExpense)}</p>
                </div>
                <div
                  className={`p-3 rounded-xl border ${
                    isLoss ? 'bg-rose-50 border-rose-300' : 'bg-emerald-50 border-emerald-300'
                  }`}
                >
                  <p className="text-[10px] font-bold text-slate-600">
                    {isLoss ? (isBn ? 'নিট লস / ঘাটতি' : 'Net Loss') : (isBn ? 'মোট নিট লাভ' : 'Net Profit')}
                  </p>
                  <p className={`text-sm font-black tabular-nums mt-0.5 ${isLoss ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {renderSigned(summary.netProfit)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-bold text-slate-600">{isBn ? 'বণ্টনযোগ্য তহবিল' : 'Distributable'}</p>
                  <p className="text-sm font-black text-slate-900 tabular-nums mt-0.5">{renderAmt(distributableProfit)}</p>
                </div>
              </div>

              {effectiveCashReserve > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 flex flex-wrap items-center justify-between gap-2 qh-print-keep-together">
                  <span>
                    {isBn ? 'এডমিন ক্যাশ রিজার্ভ (হাতে রাখা):' : 'Admin Cash Reserve:'}{' '}
                    {cashReserveNote ? `(${cashReserveNote})` : ''}
                  </span>
                  <span className="tabular-nums text-amber-700">
                    - {renderAmt(effectiveCashReserve)} ({isBn ? `অবশিষ্ট ${renderAmt(distributableProfit)} বণ্টন` : `${renderAmt(distributableProfit)} distributed`})
                  </span>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-2.5 py-2.5 text-center w-10">{isBn ? 'নং' : '#'}</th>
                      <th className="px-3 py-2.5">{isBn ? 'মালিকের নাম' : 'Owner'}</th>
                      <th className="px-2.5 py-2.5 text-center">{isBn ? 'অংশ' : 'Share'}</th>
                      <th className="px-3 py-2.5 text-right">{isLoss ? (isBn ? 'লস অংশ' : 'Loss') : (isBn ? 'মোট লভ্যাংশ' : 'Gross')}</th>
                      <th className="px-2.5 py-2.5 text-right">{isBn ? 'কর্তন' : 'Due'}</th>
                      <th className="px-3 py-2.5 text-right">{isBn ? 'নিট প্রাপ্য' : 'Payable'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {owners.map((owner, idx) => {
                      const bd = byOwnerId[String(owner.id)];
                      const sh = bd ? bd.shareUnits : Number(owner.shareUnits) || 0;
                      const pct = bd ? bd.sharePercentage : (sh / totalShareUnits) * 100;
                      return (
                        <tr key={owner.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}>
                          <td className="px-2.5 py-2 text-center font-bold text-slate-500 tabular-nums">
                            {isBn ? toBengaliNumber(idx + 1) : idx + 1}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-bold text-slate-900 leading-tight">{owner.name}</p>
                            {bd?.isAlsoStaff && (
                              <p className="text-[10px] font-extrabold text-indigo-700 leading-tight mt-0.5">
                                {isBn ? 'মালিক ও স্টাফ (একই ব্যক্তি)' : 'Owner & Staff'}
                              </p>
                            )}
                            {owner.phone && (
                              <p className="text-[10px] text-slate-500 tabular-nums">{owner.phone}</p>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center font-bold text-slate-700 tabular-nums">
                            {isBn ? toBengaliNumber(sh) : sh} ({pct.toFixed(1)}%)
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold tabular-nums ${
                              isLoss ? 'text-rose-600' : hasProfitToShare ? 'text-emerald-700' : 'text-slate-700'
                            }`}
                          >
                            {isLoss ? renderSigned(bd?.signedShareAmount || 0) : renderAmt(bd?.grossShare || 0)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-semibold tabular-nums">
                            {bd && (bd.deductedFromSalary > 0 || bd.deductedAmount > 0) ? (
                              <div className="space-y-0.5">
                                {bd.deductedFromSalary > 0 && (
                                  <p className="text-[10.5px] font-bold text-indigo-700 leading-tight">
                                    {isBn ? 'বেতন' : 'Sal'}: -{renderAmt(bd.deductedFromSalary)}
                                  </p>
                                )}
                                {bd.deductedAmount > 0 && (
                                  <p className="text-[10.5px] font-bold text-amber-700 leading-tight">
                                    {isBn ? 'লভ্যাংশ' : 'Div'}: -{renderAmt(bd.deductedAmount)}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-black tabular-nums ${
                              isLoss ? 'text-rose-600' : (bd?.netPayable || 0) > 0 ? 'text-emerald-700' : 'text-slate-700'
                            }`}
                          >
                            {renderAmt(bd?.netPayable || 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className={isLoss ? 'bg-rose-50 font-black' : hasProfitToShare ? 'bg-emerald-50 font-black' : 'bg-slate-100 font-black'}>
                      <td colSpan={3} className="px-3 py-2.5 text-slate-900">
                        {isBn
                          ? `সর্বমোট (${toBengaliNumber(totalShareUnits)} অংশ)`
                          : `Total (${totalShareUnits} Shares)`}
                      </td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${isLoss ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {isLoss ? renderSigned(summary.netProfit) : renderAmt(totalGrossDividend)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right tabular-nums">
                        {totalDeductedFromSalary > 0 || totalDeductedFromDividend > 0 ? (
                          <div className="space-y-0.5">
                            {totalDeductedFromSalary > 0 && (
                              <p className="text-[10.5px] text-indigo-700 leading-tight">
                                {isBn ? 'বেতন' : 'Sal'}: -{renderAmt(totalDeductedFromSalary)}
                              </p>
                            )}
                            {totalDeductedFromDividend > 0 && (
                              <p className="text-[10.5px] text-amber-700 leading-tight">
                                {isBn ? 'লভ্যাংশ' : 'Div'}: -{renderAmt(totalDeductedFromDividend)}
                              </p>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${isLoss ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {renderAmt(totalNetPayableAfterDeduction)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}

          {/* Signatures */}
          <div className="pt-8 pb-2 grid grid-cols-2 gap-8 text-center text-xs text-slate-600 qh-print-keep-together">
            <div>
              <div className="border-t border-dashed border-slate-400 pt-1.5 font-bold text-slate-800">
                {mode === 'owner'
                  ? isBn ? 'মালিক / অংশীদারের স্বাক্ষর' : 'Owner Signature'
                  : isBn ? 'হিসাবরক্ষক / ক্যাশিয়ার' : 'Accountant'}
              </div>
            </div>
            <div>
              <div className="border-t border-dashed border-slate-400 pt-1.5 font-bold text-slate-800">
                {isBn ? 'অ্যাডমিন অনুমোদন' : 'Admin Approval'}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex flex-col animate-in fade-in duration-150">
        {/* Top Control Bar */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 h-14 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isLoss ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600' : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600'
            }`}>
              <FileText className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {isBn ? 'কুইক হিসাব রশিদ সিস্টেম' : 'Quick Hisab Receipt'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {monthLabel} · #{receiptNo}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {breakdown && (
              <div className="hidden sm:flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mr-1">
                <button
                  type="button"
                  onClick={() => setMode('owner')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    mode === 'owner'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isBn ? 'একক রশিদ' : 'Owner Receipt'}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('master')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                    mode === 'master'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isBn ? 'সব মালিক শীট' : 'Master Sheet'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloadingPdf}
              className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {isDownloadingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{isBn ? 'PDF' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="h-9 px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isBn ? 'প্রিন্ট' : 'Print'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyMemo}
              title={isBn ? 'মেমো কপি করুন' : 'Copy Memo'}
              className="h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{isBn ? 'কপি' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Mode Switcher if breakdown available */}
        {breakdown && (
          <div className="sm:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMode('owner')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                mode === 'owner'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5 inline mr-1" />
              {isBn ? 'মালিকের রশিদ' : 'Owner Receipt'}
            </button>
            <button
              type="button"
              onClick={() => setMode('master')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                mode === 'master'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="w-3.5 h-3.5 inline mr-1" />
              {isBn ? 'সব মালিকের শীট' : 'Master Sheet'}
            </button>
          </div>
        )}

        {/* Scrollable Voucher Preview */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6">
          <div className="max-w-3xl mx-auto">
            {renderVoucherDocument(false)}
          </div>
        </div>
      </div>

      {/* Portal for Native Browser Print */}
      {isPrinting &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="quickhisab-print-portal-root">
            <div id="printable-quickhisab-receipt">{renderVoucherDocument(true)}</div>
          </div>,
          document.body
        )}
    </>
  );
};
