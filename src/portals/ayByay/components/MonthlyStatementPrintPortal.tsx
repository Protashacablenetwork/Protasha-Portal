import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Transaction } from '../types';
import { isIncomeTransaction, isExpenseTransaction } from '../data/categories';

export interface MonthlyStatementPrintData {
  companyName: string;
  monthLabel: string;
  dateRangeLabel: string;
  transactions: Transaction[];
  totalIncome: number;
  totalExpense: number;
}

interface MonthlyStatementPrintPortalProps {
  isOpen: boolean;
  data: MonthlyStatementPrintData | null;
  onAfterPrint: () => void;
}

function formatShortDate(dateStr?: string): string {
  const parts = String(dateStr || '').split('-');
  if (parts.length >= 3) {
    return `${parts[2]}/${parts[1]}/${parts[0].slice(-2)}`;
  }
  return String(dateStr || '-');
}

export const MonthlyStatementPrintPortal: React.FC<MonthlyStatementPrintPortalProps> = ({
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

  if (!isOpen || !data || !portalNode) return null;

  const { companyName, monthLabel, dateRangeLabel, transactions, totalIncome, totalExpense } = data;
  const netTotal = totalIncome - totalExpense;

  return createPortal(
    <div id="printable-aybyay-report" className="bg-white text-slate-900">
      <div className="space-y-6">
        {/* Official Printable Header - matches MonthlyReportModal on-screen layout */}
        <div className="text-center pb-4 border-b border-slate-200">
          <div className="text-2xl font-black text-slate-900 tracking-tight text-center">
            {companyName}
          </div>
          <div className="text-sm font-medium text-slate-700 text-center mt-1">
            ব্রডব্যান্ড ইন্টারনেট সার্ভিস প্রোভাইডার
          </div>
          <div className="flex justify-between items-center mt-4 border-t border-b border-slate-300 py-2">
            <div className="text-sm font-bold text-slate-900">
              মাস : {monthLabel}
            </div>
            <div className="text-lg font-bold text-slate-900">
              দৈনিক আয় - ব্যয় হিসাব
            </div>
            <div className="text-sm font-bold text-slate-900">
              তারিখ : {dateRangeLabel}
            </div>
          </div>
        </div>

        {/* Detailed Statement Table - matches MonthlyReportModal on-screen layout */}
        <div>
          <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2.5">
            📑 বিস্তারিত লেনদেন তালিকা
          </h4>
          {transactions.length === 0 ? (
            <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl">
              এই মাসে কোনো লেনদেন পাওয়া যায়নি
            </div>
          ) : (
            <div className="border border-slate-300">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300 text-center">
                    <th className="py-2 px-1 border-r border-slate-300">ক্রমিক</th>
                    <th className="py-2 px-1 border-r border-slate-300">তারিখ</th>
                    <th className="py-2 px-1 border-r border-slate-300">বিবরণ</th>
                    <th className="py-2 px-1 border-r border-slate-300">রেফারেন্স</th>
                    <th className="py-2 px-1 border-r border-slate-300">আয়</th>
                    <th className="py-2 px-1 border-r border-slate-300">ব্যয়</th>
                    <th className="py-2 px-1">স্ট্যাটাস</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300 text-slate-900">
                  {transactions.map((t, index) => {
                    const income = isIncomeTransaction(t);
                    const expense = isExpenseTransaction(t);
                    return (
                      <tr key={t.id || index} className="border-b border-slate-300">
                        <td className="py-2 px-1 border-r border-slate-300 text-center">{index + 1}</td>
                        <td className="py-2 px-1 border-r border-slate-300 whitespace-nowrap text-center">
                          {formatShortDate(t.date)}
                        </td>
                        <td className="py-2 px-1.5 border-r border-slate-300 wrap-break-word">{t.description}</td>
                        <td className="py-2 px-1.5 border-r border-slate-300 wrap-break-word">{t.note || '-'}</td>
                        <td className="py-2 px-1 border-r border-slate-300 text-center">
                          {income ? t.amount : ''}
                        </td>
                        <td className="py-2 px-1 border-r border-slate-300 text-center">
                          {expense ? t.amount : ''}
                        </td>
                        <td className="py-2 px-1 text-center">{income ? 'আয়' : 'পরিশোধ'}</td>
                      </tr>
                    );
                  })}
                  {/* Summary Row (inside tbody so it prints once at table end) */}
                  <tr className="font-bold">
                    <td colSpan={4} className="py-2 px-1 border-r border-slate-300 text-right">
                      মোট :{' '}
                    </td>
                    <td className="py-2 px-1 border-r border-slate-300 text-center">{totalIncome}</td>
                    <td className="py-2 px-1 border-r border-slate-300 text-center">{totalExpense}</td>
                    <td className="py-2 px-1 text-center">টাকা</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Totals Summary - matches MonthlyReportModal on-screen layout */}
        <div className="flex justify-end mt-4 aybyay-print-keep-together">
          <div className="w-64 border-t border-slate-300 pt-2">
            <div className="flex justify-between items-center text-sm font-bold text-slate-900 mb-1">
              <span>টোটাল মাসিক আয় - ব্যয়</span>
            </div>
            <div className="flex justify-between items-center text-sm mb-1">
              <span>টোটাল আয় -</span>
              <span className="border border-slate-300 px-2 py-0.5 text-right w-20">{totalIncome}</span>
              <span>টাকা</span>
            </div>
            <div className="flex justify-between items-center text-sm mb-1">
              <span>টোটাল ব্যয় -</span>
              <span className="border border-slate-300 px-2 py-0.5 text-right w-20">{totalExpense}</span>
              <span>টাকা</span>
            </div>
            <div className="flex justify-between items-center text-sm font-bold border-t border-slate-300 pt-1 mt-1">
              <span>মোট =</span>
              <span className="w-20 text-right">{netTotal}</span>
              <span>টাকা</span>
            </div>
          </div>
        </div>

        {/* Signature Footer - matches MonthlyReportModal on-screen layout */}
        <div className="pt-8 pb-4 flex justify-between items-end border-t border-slate-200 text-xs text-slate-600 aybyay-print-keep-together">
          <div>
            <p className="font-medium text-slate-600">কম্পিউটার জেনারেটেড রিপোর্ট</p>
          </div>
          <div className="text-center">
            <div className="w-36 border-b border-slate-400 pb-1 mb-1"></div>
            <p className="font-semibold text-slate-700">কর্তৃপক্ষের স্বাক্ষর</p>
          </div>
        </div>
      </div>
    </div>,
    portalNode
  );
};
