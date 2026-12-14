import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Search,
  Home,
  PlusCircle,
  Wallet,
  Calculator,
  Users,
  Receipt,
  CalendarCheck,
  MessageSquare,
  Sparkles,
  Cloud,
  ShieldCheck,
  Palette,
  CloudSun,
  ChevronDown,
  CheckCircle2,
} from 'lucide-react';
import { Language } from '../types';
import { sounds } from '../utils/audio';
import { useSubViewBack } from '../utils/useSubViewBack';

interface AppGuideModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

interface GuideSection {
  id: string;
  category: 'accounts' | 'operations' | 'security' | 'tools';
  icon: any;
  colorClass: string;
  titleBn: string;
  titleEn: string;
  summaryBn: string;
  summaryEn: string;
  stepsBn: string[];
  stepsEn: string[];
}

export const AppGuideModal: React.FC<AppGuideModalProps> = ({
  isOpen,
  lang,
  onClose,
  onSubViewChange,
}) => {
  const isBn = lang === 'bn';
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState<'all' | 'accounts' | 'operations' | 'security' | 'tools'>('all');
  const [expandedId, setExpandedId] = useState<string>('dashboard');

  useSubViewBack(isOpen, 0, () => {}, onSubViewChange, 'appGuide');

  const sections: GuideSection[] = useMemo(
    () => [
      {
        id: 'dashboard',
        category: 'accounts',
        icon: Home,
        colorClass: 'bg-rose-500 text-white',
        titleBn: '১. হোম ড্যাশবোর্ড ও ব্যালেন্স কার্ড',
        titleEn: '1. Home Dashboard & Balance Cards',
        summaryBn: 'নগদ, বিকাশ, নগদ অ্যাপ ও ব্যাংকের রিয়েল-টাইম ব্যালেন্স এবং প্রতিদিনের সারসংক্ষেপ।',
        summaryEn: 'Real-time Cash, bKash, Nagad App & Bank balances and daily overview.',
        stepsBn: [
          'উপরের কার্ড স্লাইডারে ডানে-বামে সোয়াইপ করে মোট ব্যালেন্স, নগদ, বিকাশ, নগদ অ্যাপ ও ব্যাংক ব্যালেন্স দেখুন।',
          'যেকোনো পেমেন্ট মাধ্যম কার্ডে ট্যাপ করলে সরাসরি সেই মাধ্যমের লেনদেন স্টেটমেন্ট খুলে যাবে।',
          'চোখের আইকনে ট্যাপ করে ব্যালেন্স লুকাতে বা দেখাতে পারবেন।',
        ],
        stepsEn: [
          'Swipe left/right on the top carousel cards to view Total, Cash, bKash, Nagad App & Bank balances.',
          'Tap any payment channel card to filter its transactions directly.',
          'Toggle balance privacy anytime using the eye icon.',
        ],
      },
      {
        id: 'entry',
        category: 'accounts',
        icon: PlusCircle,
        colorClass: 'bg-emerald-600 text-white',
        titleBn: '২. নতুন আয়-ব্যয় এন্ট্রি ও রসিদ প্রিন্ট',
        titleEn: '2. Income/Expense Entry & Thermal Receipt',
        summaryBn: 'দ্রুত নতুন জমা বা খরচ এন্ট্রি করা এবং গ্রাহককে ডিজিটাল রসিদ পাঠানো।',
        summaryEn: 'Quickly add income/expense entries and print or share customer receipts.',
        stepsBn: [
          'নিচের ন্যাভিগেশন বারের (+) বাটনে চেপে "নতুন আয়" বা "নতুন ব্যয়" নির্বাচন করুন।',
          'পেমেন্ট মাধ্যম (নগদ/বিকাশ/নগদ অ্যাপ/ব্যাংক), টাকার পরিমাণ ও বিবরণ দিয়ে সংরক্ষণ করুন।',
          'যেকোনো লেনদেনে ক্লিক করে থার্মাল প্রিন্ট বা রসিদ ছবি ডাউনলোড করতে পারবেন।',
        ],
        stepsEn: [
          'Tap the (+) action button in bottom navigation to record Income or Expense.',
          'Select payment method, enter amount and person/note, then save.',
          'Open any transaction to print or share an official receipt.',
        ],
      },
      {
        id: 'ay-byay',
        category: 'accounts',
        icon: Wallet,
        colorClass: 'bg-teal-600 text-white',
        titleBn: '৩. আয়-ব্যয় পোর্টাল, মাসিক রিপোর্ট ও বেতন',
        titleEn: '3. Ay-Byay Portal, Monthly Reports & Payroll',
        summaryBn: 'প্রতিষ্ঠানের সম্পূর্ণ আয়-ব্যয়, মাসিক স্টেটমেন্ট PDF ডাউনলোড, প্রিন্ট ও স্টাফ বেতন খাতা।',
        summaryEn: 'Full company accounting, Monthly PDF reports, clean printouts, and staff payroll.',
        stepsBn: [
          'হোম স্ক্রিন থেকে "আয়-ব্যয় হিসাব" মডিউলে প্রবেশ করুন।',
          'মাসিক রিপোর্টে পছন্দের মাস নির্বাচন করে শুধু রিপোর্ট তালিকা অনুযায়ী ক্লিন PDF ডাউনলোড বা প্রিন্ট করুন।',
          'বেতন খাতা থেকে মাসভিত্তিক স্টাফদের বেতন, বোনাস, কর্তন ও পরিশোধ ভাউচার তৈরি করা যায়।',
        ],
        stepsEn: [
          'Open "Ay-Byay Account" from the Home services grid.',
          'In Monthly Report, choose a month and export clean table PDF or print directly.',
          'Manage monthly staff salaries, bonuses, deductions, and payment vouchers.',
        ],
      },
      {
        id: 'quick-hisab',
        category: 'accounts',
        icon: Calculator,
        colorClass: 'bg-indigo-600 text-white',
        titleBn: '৪. কুইক হিসাব ও শেয়ার লভ্যাংশ বণ্টন',
        titleEn: '4. Quick Hisab & Profit Sharing',
        summaryBn: 'অংশীদারদের শেয়ার অনুযায়ী মাসিক লাভ-ক্ষতি ও রিজার্ভ হিসাব স্বয়ংক্রিয়ভাবে বের করা।',
        summaryEn: 'Automated profit/loss calculation, reserve deductions, and partner share split.',
        stepsBn: [
          'হোম প্যানেলের "কুইক হিসাব" কার্ডে ট্যাপ করুন।',
          'অংশীদারদের নাম ও শেয়ার ইউনিট (যেমন ১ শেয়ার বা ০.৫ হাফ শেয়ার) সেট করুন।',
          'মাসিক আয়, খরচ ও রিজার্ভ লিখলেই প্রত্যেক মালিকের প্রাপ্য অংশ স্বয়ংক্রিয়ভাবে দেখিয়ে দেবে।',
        ],
        stepsEn: [
          'Tap "Quick Hisab" on the dashboard.',
          'Configure partner names and share units (full or 0.5 half share).',
          'Enter monthly totals to automatically split net profit among all partners.',
        ],
      },
      {
        id: 'staff-manager',
        category: 'operations',
        icon: Users,
        colorClass: 'bg-violet-600 text-white',
        titleBn: '৫. স্টাফ কালেকশন ও কোম্পানি পাওনা',
        titleEn: '5. Staff Collection & Company Dues',
        summaryBn: 'ফিল্ড স্টাফদের বকেয়া, গ্রাহক কালেকশন জমা ও লেনদেন লেজার।',
        summaryEn: 'Track field staff collections, company dues, and balance settlements.',
        stepsBn: [
          'স্টাফ ম্যানেজমেন্ট খুলে প্রতিটি স্টাফের আলাদা খতিয়ান দেখুন।',
          'স্টাফের হাতে থাকা পাওনা ও জমা হওয়া টাকা যুক্ত করলে অবশিষ্ট বকেয়া অটো আপডেট হয়।',
        ],
        stepsEn: [
          'Open Staff Manager to inspect per-staff financial accounts.',
          'Add collections or company charges to track real-time remaining dues.',
        ],
      },
      {
        id: 'bill-manager',
        category: 'operations',
        icon: Receipt,
        colorClass: 'bg-orange-500 text-white',
        titleBn: '৬. বিল ম্যানেজমেন্ট প্রো ও গুগল শিট',
        titleEn: '6. Bill Manager Pro & Google Sheet Sync',
        summaryBn: 'ইন্টারনেট ও ডিস গ্রাহকদের মাসিক বিল তালিকা, বকেয়া ও গুগল শিট থেকে লাইভ সিংক।',
        summaryEn: 'Broadband & Cable TV customer billing, due tracking & live Google Sheet sync.',
        stepsBn: [
          '"বিল ম্যানেজমেন্ট প্রো" পোর্টালে গ্রাহক আইডি, নাম ও প্যাকেজ অনুযায়ী বিল পরিচালনা করুন।',
          'লাইভ গুগল শিট লিংকের মাধ্যমে এক ক্লিকে বকেয়া তালিকা আপডেট করা যায়।',
        ],
        stepsEn: [
          'Open "Bill Management Pro" to manage customer IDs, bills & payment status.',
          'Sync connected Google Sheets anytime for up-to-date customer lists.',
        ],
      },
      {
        id: 'attendance',
        category: 'operations',
        icon: CalendarCheck,
        colorClass: 'bg-cyan-600 text-white',
        titleBn: '৭. স্টাফ হাজিরা ও ছুটি ব্যবস্থাপনা',
        titleEn: '7. Staff Attendance & Leave Management',
        summaryBn: 'প্রতিদিনের উপস্থিতি, দেরি, হাফ-ডে ও ছুটির রেকর্ড সংরক্ষণ।',
        summaryEn: 'Daily staff present/absent/late/leave tracking across all months.',
        stepsBn: [
          'স্টাফ হাজিরা অপশন থেকে প্রতিদিনের উপস্থিতি এক ক্লিকে মার্ক করুন।',
          'মাস শেষে হাজিরা রিপোর্ট দেখে বেতন সমন্বয় করা সহজ হয়।',
        ],
        stepsEn: [
          'Mark daily attendance for active staff with one tap.',
          'Review monthly summaries for accurate payroll calculation.',
        ],
      },
      {
        id: 'support-ticket',
        category: 'operations',
        icon: MessageSquare,
        colorClass: 'bg-pink-600 text-white',
        titleBn: '৮. কাস্টমার সাপোর্ট টিকেট ও লাইভ ট্র্যাকিং',
        titleEn: '8. Support Tickets & Live Tracking',
        summaryBn: 'লাইন কাটা, ONU/রাউটার সমস্যা, বিলিং অভিযোগ ও পাবলিক ট্র্যাকিং লিংক।',
        summaryEn: 'Customer complaint tickets, technician assignment, chat & public tracking.',
        stepsBn: [
          'নতুন টিকেট তৈরি করে নির্দিষ্ট স্টাফকে অ্যাসাইন করুন এবং লাইভ চ্যাটে অগ্রগতি আপডেট দিন।',
          'গ্রাহককে পাবলিক ট্র্যাকিং লিংক শেয়ার করলে তিনি নিজেই কাজের অবস্থা দেখতে পারবেন।',
        ],
        stepsEn: [
          'Create complaints, assign field staff, and post real-time status updates.',
          'Share public tracking links with customers for instant progress visibility.',
        ],
      },
      {
        id: 'ai-assistant',
        category: 'tools',
        icon: Sparkles,
        colorClass: 'bg-blue-600 text-white',
        titleBn: '৯. AI হিসাব সহায়ক (প্রশ্ন ও অটো এন্ট্রি)',
        titleEn: '9. AI Accounting Assistant',
        summaryBn: 'বাংলায় কথা বলে বা লিখেই সব হিসাব জানা এবং নতুন আয়-ব্যয় এন্ট্রি করা।',
        summaryEn: 'Ask accounting questions in natural Bengali/English or write entries directly.',
        stepsBn: [
          'মেনুর সহায়তা বিভাগ থেকে "AI হিসাব সহায়ক" খুলুন।',
          'প্রশ্ন করুন যেমন "এ মাসে কত খরচ হয়েছে?" বা "স্টাফ বকেয়া কত?" — AI রিয়েল ডেটা দেখে উত্তর দিবে।',
          'লিখুন যেমন "চা ২০" বা "ইন্টারনেট বিল আদায় ৫০০ বিকাশে" — AI সাথে সাথে খাতায় এন্ট্রি করে দিবে।',
        ],
        stepsEn: [
          'Open "AI Accounting Assistant" from the Support section in the menu.',
          'Ask questions like "Monthly profit?" or "Staff dues?" for instant live figures.',
          'Type entries like "Tea 20" or "Internet bill 500 bKash" to record automatically.',
        ],
      },
      {
        id: 'backup-restore',
        category: 'tools',
        icon: Cloud,
        colorClass: 'bg-emerald-500 text-white',
        titleBn: '১০. ক্লাউড ব্যাকআপ ও মোবাইল বদলালেও রিস্টোর',
        titleEn: '10. Cloud Backup & Mobile Switch Restore',
        summaryBn: 'গুগল ড্রাইভ, ফায়ারবেস মাস্টার ক্লাউড স্ন্যাপশট ও লোকাল JSON ব্যাকআপ।',
        summaryEn: 'Cross-device Firebase Snapshot, Google Drive backup & offline JSON export.',
        stepsBn: [
          'মেনু থেকে "সেন্ট্রালাইজড ব্যাকআপ ও রিস্টোর" খুলুন (মোবাইল ও পিসি উভয়েই সচল)।',
          'স্বয়ংক্রিয় ব্যাকআপ চালু রাখুন অথবা "এখনই ব্যাকআপ করুন" বাটনে চাপ দিন।',
          'নতুন মোবাইলে গেলে লগইন করে "ডেটা ফিরিয়ে আনুন" চাপলেই সব ডেটা হুবহু ফিরে আসবে।',
        ],
        stepsEn: [
          'Open Backup & Restore from the menu (works on both mobile and PC).',
          'Keep Auto Backup enabled or tap "Backup Now" anytime.',
          'On a new phone, sign in and tap "Restore Data" to bring everything back intact.',
        ],
      },
      {
        id: 'cyber-security',
        category: 'security',
        icon: ShieldCheck,
        colorClass: 'bg-slate-800 text-white',
        titleBn: '১১. সাইবার সুরক্ষা ফায়ারওয়াল, অ্যাপ লক ও নোটিশ',
        titleEn: '11. Cyber Firewall, System Lock & Popup Notices',
        summaryBn: 'বট/XSS হামলা প্রতিরোধ, আইপি ব্লকিং, ৭ স্টাইল অ্যাপ লক ও সম্মতি নোটিশ।',
        summaryEn: 'Bot & attack protection logs, IP blocklist, 7-template app lock & consent notices.',
        stepsBn: [
          'অডিট লগ > সাইবার সুরক্ষা ট্যাবে সন্দেহজনক বট/স্ক্যানার প্রচেষ্টা দেখা ও আইপি ব্লক করা যায়।',
          'অ্যাপ সেবা ও নোটিশ কন্ট্রোল থেকে রক্ষণাবেক্ষণের সময় ৭টি ডিজাইনে পুরো অ্যাপ সাময়িক লক করা যায়।',
        ],
        stepsEn: [
          'Inspect blocked bot/scanner attempts and blacklist IPs inside Audit Log > Cyber Shield.',
          'Use Service Control to show a 7-style maintenance lock screen during updates.',
        ],
      },
      {
        id: 'weather-prayer',
        category: 'tools',
        icon: CloudSun,
        colorClass: 'bg-sky-500 text-white',
        titleBn: '১২. আবহাওয়া, রমজান ও নামাজের সময়সূচী',
        titleEn: '12. Live Weather, Prayer & Ramadan Timings',
        summaryBn: 'দিন-রাত ও আবহাওয়া অনুযায়ী স্মার্ট থিম সহ লাইভ আবহাওয়া ও ১০ মিনিট আগের অটো রিমাইন্ডার।',
        summaryEn: 'Day/night weather cards with accurate BD prayer & Sehri/Iftar auto-reminders.',
        stepsBn: [
          'উপরের হেডার থেকে আবহাওয়া কিংবা নামাজ/রমজান কার্ডে ট্যাপ করে বিস্তারিত দেখুন।',
          'মেনু থেকে সেহরি ও ইফতারের ১০ মিনিট আগের অটো নোটিফিকেশন চালু/বন্ধ করা যায়।',
        ],
        stepsEn: [
          'Tap weather or prayer cards in the header for full live forecasts and timings.',
          'Toggle 10-minute Sehri & Iftar notifications from the profile menu.',
        ],
      },
      {
        id: 'theme-about',
        category: 'tools',
        icon: Palette,
        colorClass: 'bg-fuchsia-600 text-white',
        titleBn: '১৩. থিম, অ্যাকসেন্ট কালার ও ডেভেলপার তথ্য',
        titleEn: '13. Theme Styles, Accent Colours & About',
        summaryBn: 'লাইট, ডার্ক, রিয়েল ব্ল্যাক মোড ও ১৬+ কালার প্রিসেট পরিবর্তন।',
        summaryEn: 'Switch System/Light/Dark/Real Black themes and 16+ dynamic accent colours.',
        stepsBn: [
          'মেনুর নিচে "থিম ও কালার" থেকে পছন্দের মোড ও কালার বেছে নিন।',
          'সব লেখা ও বাটন প্রতিটি কালারের সাথে স্বয়ংক্রিয়ভাবে মানিয়ে যায়।',
        ],
        stepsEn: [
          'Open Theme & Colour near the bottom of the menu.',
          'Choose System, Light, Dark, or OLED Real Black along with your favorite accent.',
        ],
      },
    ],
    []
  );

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sections.filter((sec) => {
      if (selectedCat !== 'all' && sec.category !== selectedCat) return false;
      if (!q) return true;
      const haystack = [
        sec.titleBn,
        sec.titleEn,
        sec.summaryBn,
        sec.summaryEn,
        ...sec.stepsBn,
        ...sec.stepsEn,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [sections, searchQuery, selectedCat]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[85] bg-slate-50 dark:bg-slate-950 overflow-y-auto animate-in fade-in duration-150">
      <header className="sticky top-0 z-20 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              aria-label={isBn ? 'ফিরে যান' : 'Go back'}
              className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-2xs shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-lg font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-blue-600" />
                <span>{isBn ? 'অ্যাপ গাইড' : 'App Guide'}</span>
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isBn
                  ? 'পুরো প্রত্যাশা ডিজিটাল পোর্টালের প্রতিটি ফিচারের ব্যবহারবিধি'
                  : 'Complete feature guide & walkthrough for the entire app'}
              </p>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
            {/* Search */}
            <div className="relative lg:w-96 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isBn ? 'ফিচার বা নিয়ম খুঁজুন (যেমন: ব্যাকআপ, বেতন, AI)...' : 'Search guide topics...'}
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            {/* Category Filter */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'all', bn: 'সবগুলো', en: 'All' },
                { id: 'accounts', bn: 'হিসাব ও রিপোর্ট', en: 'Accounts' },
                { id: 'operations', bn: 'স্টাফ ও বিলিং', en: 'Operations' },
                { id: 'tools', bn: 'AI, ব্যাকআপ ও টুলস', en: 'AI & Tools' },
                { id: 'security', bn: 'নিরাপত্তা', en: 'Security' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setSelectedCat(c.id as any);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer transition-all ${
                    selectedCat === c.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200/80 dark:border-slate-800'
                  }`}
                >
                  {isBn ? c.bn : c.en}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-16">
        {filteredSections.length === 0 ? (
          <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center text-xs text-slate-500">
            {isBn ? 'আপনার খোঁজা তথ্য পাওয়া যায়নি' : 'No matching guide sections found'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 items-start">
          {filteredSections.map((sec) => {
            const Icon = sec.icon;
            const expanded = expandedId === sec.id || !!searchQuery.trim();
            return (
              <div
                key={sec.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setExpandedId((prev) => (prev === sec.id ? '' : sec.id));
                  }}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${sec.colorClass}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                        {isBn ? sec.titleBn : sec.titleEn}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        {isBn ? sec.summaryBn : sec.summaryEn}
                      </p>
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      expanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {expanded && (
                  <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                      {isBn ? sec.summaryBn : sec.summaryEn}
                    </p>
                    <ul className="space-y-1.5 pt-1">
                      {(isBn ? sec.stepsBn : sec.stepsEn).map((step, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
          </div>
        )}
      </main>
    </div>
  );
};
