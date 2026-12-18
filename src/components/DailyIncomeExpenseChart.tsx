import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid
} from 'recharts';
import { Language, Transaction } from '../types';
import { toBengaliNumber, formatCurrency } from '../utils/formatters';
import { TrendingUp, TrendingDown, BarChart2 } from 'lucide-react';
import { sounds } from '../utils/audio';
import { useUiDesign, UiDesignId } from '../utils/uiDesignPresets';

interface DailyIncomeExpenseChartProps {
  transactions: Transaction[];
  lang: Language;
  currentMonthIndex?: number;
  currentYear?: number;
}

const CHART_PALETTES: Record<UiDesignId, { income: string; expense: string }> = {
  classic_protyasha: { income: '#10b981', expense: '#ef4444' },
  pastel_bento: { income: '#8b5cf6', expense: '#14b8a6' },
  sky_glass: { income: '#0ea5e9', expense: '#f97316' },
  indigo_cloud: { income: '#4f46e5', expense: '#f59e0b' },
  widget_orange: { income: '#0284c7', expense: '#ff6d00' },
  violet_storage: { income: '#14b8a6', expense: '#ec4899' },
  azure_telemetry: { income: '#0284c7', expense: '#f97316' },
  emerald_islamic: { income: '#059669', expense: '#d97706' },
  obsidian_luxe: { income: '#f59e0b', expense: '#fb7185' },
  minimal_nordic: { income: '#18181b', expense: '#e11d48' }
};

const CustomTooltip = ({ active, payload, label, lang }: any) => {
  if (active && payload && payload.length) {
    const isBn = lang === 'bn';
    return (
      <div className="bg-slate-900/95 text-white p-3 rounded-2xl shadow-xl border border-slate-700 text-xs backdrop-blur-sm animate-in fade-in duration-150">
        <p className="font-bold text-slate-300 mb-1.5 border-b border-slate-700 pb-1">
          {isBn ? `তারিখ: ${label}` : `Date: ${label}`}
        </p>
        {payload.map((entry: any, index: number) => (
          <div key={`item-${index}`} className="flex items-center justify-between gap-4 my-1">
            <span className="flex items-center gap-1.5 font-medium" style={{ color: entry.color }}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
              <span>{entry.name}:</span>
            </span>
            <span className="font-extrabold font-mono text-white">
              {formatCurrency(entry.value, lang)}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

export const DailyIncomeExpenseChart: React.FC<DailyIncomeExpenseChartProps> = ({
  transactions,
  lang,
  currentMonthIndex,
  currentYear
}) => {
  const { designId, meta } = useUiDesign();
  const isBn = lang === 'bn';
  const [chartType, setChartType] = useState<'bar' | 'area'>('bar');

  const monthsBn = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
    'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
  ];

  const dailyDataMap: Record<number, { day: number; dateStr: string; income: number; expense: number }> = {};

  const filtered = transactions.filter((trx) => {
    if (trx.isDeleted) return false;
    if (currentMonthIndex !== undefined && currentYear !== undefined) {
      const parts = (trx.date || '').split('-');
      if (parts.length >= 2) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        return y === currentYear && m === currentMonthIndex;
      }
    }
    return true;
  });

  filtered.forEach((trx) => {
    const parts = (trx.date || '').split('-');
    let dayNum = 1;
    if (parts.length >= 3) {
      dayNum = parseInt(parts[2], 10);
    }

    if (!dailyDataMap[dayNum]) {
      const monthNum = parts.length >= 2 ? parts[1] : '10';
      const labelStr = isBn
        ? `${toBengaliNumber(dayNum)}/${toBengaliNumber(monthNum)}`
        : `${monthNum}/${dayNum}`;
      dailyDataMap[dayNum] = { day: dayNum, dateStr: labelStr, income: 0, expense: 0 };
    }

    if (trx.type === 'income') {
      dailyDataMap[dayNum].income += trx.amount;
    } else {
      dailyDataMap[dayNum].expense += trx.amount;
    }
  });

  const chartData = Object.values(dailyDataMap)
    .sort((a, b) => a.day - b.day)
    .map((item) => ({
      label: item.dateStr,
      income: item.income,
      expense: item.expense
    }));

  const periodIncome = chartData.reduce((acc, curr) => acc + curr.income, 0);
  const periodExpense = chartData.reduce((acc, curr) => acc + curr.expense, 0);

  const palette = CHART_PALETTES[designId] || CHART_PALETTES.classic_protyasha;
  const isObsidian = designId === 'obsidian_luxe';
  const isNordic = designId === 'minimal_nordic';
  const isGlass = designId === 'sky_glass';

  return (
    <div
      className={`app-theme-card p-4 border shadow-sm transition-all select-none ${
        isNordic ? 'rounded-xl' : 'rounded-3xl'
      } ${
        isObsidian
          ? 'bg-[#18181B] border-amber-500/35 text-white'
          : isGlass
            ? 'bg-white/65 dark:bg-slate-900/55 backdrop-blur-xl border-white/80 dark:border-sky-400/25'
            : isNordic
              ? 'bg-white dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700'
              : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between mb-3.5 flex-wrap gap-2">
        <div>
          <h3 className={`text-xs sm:text-sm font-bold flex items-center gap-1.5 ${isObsidian ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
            <BarChart2 className="w-4 h-4" style={{ color: meta.primaryHex }} />
            <span>{isBn ? 'দৈনিক আয় ও ব্যয়ের তুলনামূলক চার্ট' : 'Daily Income vs Expense Chart'}</span>
          </h3>
          <p className={`text-[10px] mt-0.5 ${isObsidian ? 'text-zinc-400' : 'text-slate-500 dark:text-slate-400'}`}>
            {currentMonthIndex !== undefined
              ? isBn
                ? `${monthsBn[currentMonthIndex]} মাসের দৈনন্দিন গ্রাফ`
                : 'Daily breakdown for selected month'
              : isBn
                ? 'সাম্প্রতিক সকল দিনের হিসাব'
                : 'Recent daily overview'}
          </p>
        </div>

        <div className="flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setChartType('bar');
            }}
            style={chartType === 'bar' ? { color: meta.primaryHex } : undefined}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
              chartType === 'bar'
                ? 'bg-white dark:bg-slate-900 shadow-2xs font-bold'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isBn ? 'বার চার্ট' : 'Bar'}
          </button>
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setChartType('area');
            }}
            style={chartType === 'area' ? { color: meta.primaryHex } : undefined}
            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
              chartType === 'area'
                ? 'bg-white dark:bg-slate-900 shadow-2xs font-bold'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isBn ? 'ট্রেন্ড চার্ট' : 'Trend'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mb-3">
        <div
          className={`p-2.5 rounded-2xl border flex items-center justify-between ${
            designId === 'pastel_bento'
              ? 'bg-[#EDE9FE] dark:bg-violet-950/50 border-violet-200/70 dark:border-violet-800/50'
              : 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200/60 dark:border-emerald-900/40'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <div className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
            <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
              {isBn ? 'মোট আয়' : 'Total Income'}
            </span>
          </div>
          <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
            {formatCurrency(periodIncome, lang)}
          </span>
        </div>

        <div
          className={`p-2.5 rounded-2xl border flex items-center justify-between ${
            designId === 'pastel_bento'
              ? 'bg-[#CCFBF1] dark:bg-teal-950/50 border-teal-200/70 dark:border-teal-800/50'
              : 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-200/60 dark:border-rose-900/40'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <div className="w-6 h-6 rounded-lg bg-rose-100 dark:bg-rose-900/60 text-rose-600 flex items-center justify-center">
              <TrendingDown className="w-3.5 h-3.5" />
            </div>
            <span className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
              {isBn ? 'মোট ব্যয়' : 'Total Expense'}
            </span>
          </div>
          <span className="text-xs font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
            {formatCurrency(periodExpense, lang)}
          </span>
        </div>
      </div>

      <div className="w-full h-56 pt-2">
        {chartData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            {chartType === 'bar' ? (
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" opacity={0.45} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#64748b', fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 9, fill: '#64748b', fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val) => `${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                />
                <Tooltip content={<CustomTooltip lang={lang} />} />
                <Legend
                  verticalAlign="top"
                  align="right"
                  iconType="circle"
                  wrapperStyle={{ fontSize: 11, fontWeight: 700, paddingBottom: 10 }}
                />
                <Bar
                  dataKey="income"
                  name={isBn ? 'দৈনিক আয়' : 'Daily Income'}
                  fill={palette.income}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="expense"
                  name={isBn ? 'দৈনিক ব্যয়' : 'Daily Expense'}
                  fill={palette.expense}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            ) : (
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id={`incomeGrad-${designId}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={palette.income} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={palette.income} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id={`expenseGrad-${designId}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={palette.expense} stopOpacity={0.4} />
                    <stop offset="95%" stopColor={palette.expense} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" opacity={0.45} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#64748b', fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 9, fill: '#64748b', fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val) => `${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                />
                <Tooltip content={<CustomTooltip lang={lang} />} />
                <Legend
                  verticalAlign="top"
                  align="right"
                  iconType="circle"
                  wrapperStyle={{ fontSize: 11, fontWeight: 700, paddingBottom: 10 }}
                />
                <Area
                  type="monotone"
                  dataKey="income"
                  name={isBn ? 'দৈনিক আয়' : 'Daily Income'}
                  stroke={palette.income}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill={`url(#incomeGrad-${designId})`}
                />
                <Area
                  type="monotone"
                  dataKey="expense"
                  name={isBn ? 'দৈনিক ব্যয়' : 'Daily Expense'}
                  stroke={palette.expense}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill={`url(#expenseGrad-${designId})`}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400 dark:text-slate-600 text-xs font-medium">
            {isBn ? 'এই মাসে কোনো লেনদেন রেকর্ড নেই' : 'No transactions recorded for this month'}
          </div>
        )}
      </div>
    </div>
  );
};
