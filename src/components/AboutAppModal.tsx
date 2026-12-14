import React from 'react';
import {
  ArrowLeft,
  Cloud,
  Code2,
  FileText,
  Layers,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import { CURRENT_APP_VERSION } from '../utils/appVersion';
import { useAppearanceSettings } from '../utils/appTheme';

interface AboutAppModalProps {
  isOpen: boolean;
  lang?: Language;
  onClose: () => void;
}

export const AboutAppModal: React.FC<AboutAppModalProps> = ({
  isOpen,
  lang = 'bn',
  onClose,
}) => {
  const { preset } = useAppearanceSettings();
  const isBn = lang === 'bn';

  if (!isOpen) return null;

  const highlights = [
    {
      icon: Layers,
      iconBg: 'bg-rose-500',
      tint: 'from-rose-50/90 to-white dark:from-rose-950/30 dark:to-slate-900',
      value: isBn ? '১২+' : '12+',
      label: isBn ? 'স্মার্ট মডিউল' : 'Smart Modules',
    },
    {
      icon: Cloud,
      iconBg: 'bg-indigo-600',
      tint: 'from-indigo-50/90 to-white dark:from-indigo-950/30 dark:to-slate-900',
      value: isBn ? 'রিয়েল-টাইম' : 'Real-Time',
      label: isBn ? 'ক্লাউড সিংক' : 'Cloud Sync',
    },
    {
      icon: ShieldCheck,
      iconBg: 'bg-emerald-600',
      tint: 'from-emerald-50/90 to-white dark:from-emerald-950/30 dark:to-slate-900',
      value: isBn ? '১০০%' : '100%',
      label: isBn ? 'নিরাপদ রোল ও পিন' : 'Role & PIN Security',
    },
    {
      icon: FileText,
      iconBg: 'bg-amber-500',
      tint: 'from-amber-50/90 to-white dark:from-amber-950/30 dark:to-slate-900',
      value: isBn ? 'অটো PDF' : 'Auto PDF',
      label: isBn ? 'রিপোর্ট ও প্রিন্ট' : 'Reports & Print',
    },
  ];

  const features = isBn
    ? [
        'গ্রাহকের ব্রডব্যান্ড ইন্টারনেট ও ডিস বিল সংগ্রহ ও বকেয়া ব্যবস্থাপনা',
        'আয়-ব্যয় পোর্টাল, কুইক হিসাব, লভ্যাংশ বণ্টন ও স্বয়ংক্রিয় রিজার্ভ হিসাব',
        'স্টাফ হাজিরা, বেতন ও ছুটি ম্যানেজমেন্ট সহ কাস্টমার সাপোর্ট টিকিট',
        'মাসিক স্টেটমেন্ট PDF ডাউনলোড, প্রিন্ট ও গুগল ড্রাইভ ব্যাকআপ',
      ]
    : [
        'Customer Broadband Internet & Cable TV billing, dues, and receipts',
        'Income-Expense portal, Quick Accounts, profit sharing, and reserves',
        'Staff attendance, payroll management, and live customer support tickets',
        'Automated Monthly PDF statements, clean print layouts & Drive backups',
      ];

  return (
    <div
      className="fixed inset-0 z-[95] bg-slate-50 dark:bg-slate-950 overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'সফটওয়্যার সম্পর্কে' : 'About Software'}
    >
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            aria-label={isBn ? 'ফিরে যান' : 'Go back'}
            className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-2xs"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
              {isBn ? 'অ্যাপ সম্পর্কে' : 'About App'}
            </h1>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isBn ? `ভার্সন ${CURRENT_APP_VERSION}` : `Version ${CURRENT_APP_VERSION}`}
            </p>
          </div>
        </div>
      </header>

      <main className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-16 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Hero Identity Card */}
        <section
          className="lg:col-span-5 relative overflow-hidden rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 text-center shadow-sm"
          style={{
            backgroundImage: `radial-gradient(circle at 50% 0%, rgba(${preset.ringRgb}, 0.08), transparent 62%)`,
          }}
        >
          {/* Subtle decorative concentric rings behind emblem */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-20 -translate-x-1/2 -translate-y-1/2 w-56 h-56 rounded-full border border-slate-200/60 dark:border-slate-800/60"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-20 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full border border-slate-200/40 dark:border-slate-800/40"
          />

          <div className="relative z-10 flex flex-col items-center">
            <div className="flex items-center gap-3 text-[10px] font-extrabold uppercase tracking-[0.22em] text-amber-700 dark:text-amber-400 mb-5">
              <span className="w-6 h-px bg-amber-400/60" />
              <span>{isBn ? 'অফিসিয়াল এডিশন' : 'SMART ISP EDITION'}</span>
              <span className="w-6 h-px bg-amber-400/60" />
            </div>

            {/* App Emblem */}
            <div className="w-20 h-20 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-lg flex items-center justify-center mb-4">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-inner"
                style={{
                  background: `linear-gradient(135deg, ${preset.gradientFrom}, ${preset.gradientTo})`,
                }}
              >
                <Wifi className="w-7 h-7 stroke-[2.4]" />
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              <span>{isBn ? 'প্রত্যাশা ' : 'Protasha '}</span>
              <span style={{ color: preset.primary }}>
                {isBn ? 'ক্যাবল নেটওয়ার্ক' : 'Cable Network'}
              </span>
            </h2>

            {/* Clean unboxed single-line meta summary */}
            <p className="mt-3 text-xs font-bold text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              <span className="font-mono font-extrabold" style={{ color: preset.primary }}>
                v{CURRENT_APP_VERSION}
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>{isBn ? 'ব্রডব্যান্ড ও ক্যাবল ম্যানেজমেন্ট' : 'Broadband & Cable Billing'}</span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {isBn ? 'ক্লাউড সিংক' : 'Cloud Synced'}
              </span>
            </p>

            <div className="w-full max-w-sm h-px bg-slate-200/80 dark:bg-slate-800 my-5" />

            <p className="text-base font-extrabold text-slate-900 dark:text-white">
              {isBn
                ? 'স্মার্ট বিলিং, দৈনিক হিসাব ও নেটওয়ার্ক পরিচালনা।'
                : 'Smart billing, daily accounts & ISP operations.'}
            </p>
            <p className="mt-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
              {isBn
                ? 'গ্রাহকের মাসিক বিল কালেকশন, আয়-ব্যয় পোর্টাল, কুইক হিসাব ও লভ্যাংশ, স্টাফ হাজিরা-বেতন, ইনভেন্টরি এবং কাস্টমার সাপোর্ট পরিচালনার পূর্ণাঙ্গ ডিজিটাল সফটওয়্যার।'
                : 'A complete digital platform to manage customer broadband & cable billing, income-expense accounts, quick profit ledger, staff payroll, inventory, and live support tickets.'}
            </p>
          </div>
        </section>

        {/* Right Desktop Column: At a Glance, Capabilities & Developer */}
        <div className="lg:col-span-7 space-y-6">
        {/* AT A GLANCE GRID */}
        <section aria-labelledby="at-a-glance-heading" className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <span
              className="w-1 h-4 rounded-full shrink-0"
              style={{ backgroundColor: preset.primary }}
            />
            <h2
              id="at-a-glance-heading"
              className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              {isBn ? 'এক নজরে' : 'AT A GLANCE'}
            </h2>
          </div>

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {highlights.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className={`p-4 rounded-2xl bg-gradient-to-br ${item.tint} border border-slate-200/80 dark:border-slate-800 shadow-xs`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl ${item.iconBg} text-white flex items-center justify-center shadow-sm mb-3`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white leading-tight">
                    {item.value}
                  </p>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.label}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* SOFTWARE DESCRIPTION */}
        <section className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            {isBn ? 'সফটওয়্যারের মূল সুবিধাসমূহ' : 'Key Software Capabilities'}
          </h3>
          <ul className="space-y-2.5">
            {features.map((feat) => (
              <li
                key={feat}
                className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full mt-2 shrink-0"
                  style={{ backgroundColor: preset.primary }}
                />
                <span>{feat}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* DEVELOPER CREDIT CARD */}
        <section
          aria-labelledby="developer-credit-heading"
          className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4"
        >
          <div
            className="w-14 h-14 rounded-2xl text-white flex items-center justify-center shrink-0 shadow-md"
            style={{
              background: `linear-gradient(135deg, ${preset.gradientFrom}, ${preset.gradientTo})`,
            }}
          >
            <Code2 className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <p
              id="developer-credit-heading"
              className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              {isBn ? 'সফটওয়্যার ডেভেলপার' : 'DEVELOPER'}
            </p>
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              Md Riad Mia
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              {isBn
                ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — ব্রডব্যান্ড ইন্টারনেট সার্ভিস প্রোভাইডার ম্যানেজমেন্ট সিস্টেম'
                : 'Protasha Cable Network — Broadband Internet & Billing Management System'}
            </p>
          </div>
        </section>
        </div>
      </main>
    </div>
  );
};
