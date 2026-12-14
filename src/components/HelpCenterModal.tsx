import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  LifeBuoy,
  Search,
  ChevronDown,
  PhoneCall,
  Sparkles,
  BookOpen,
  Cloud,
  MessageSquare,
  Code2,
  ShieldCheck,
} from 'lucide-react';
import { Language, UserSession } from '../types';
import { sounds } from '../utils/audio';
import { useSubViewBack } from '../utils/useSubViewBack';
import { CURRENT_APP_VERSION } from '../utils/appVersion';

interface HelpCenterModalProps {
  isOpen: boolean;
  lang: Language;
  user: UserSession | null;
  onClose: () => void;
  onOpenAiAssistant?: () => void;
  onOpenAppGuide?: () => void;
  onOpenDriveBackup?: () => void;
  onOpenSupportTickets?: () => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

interface FaqItem {
  id: string;
  cat: 'backup' | 'ai' | 'accounts' | 'security';
  qBn: string;
  qEn: string;
  aBn: string;
  aEn: string;
}

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({
  isOpen,
  lang,
  user,
  onClose,
  onOpenAiAssistant,
  onOpenAppGuide,
  onOpenDriveBackup,
  onOpenSupportTickets,
  onSubViewChange,
}) => {
  const isBn = lang === 'bn';
  const [searchQuery, setSearchQuery] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string>('faq-mobile-switch');

  useSubViewBack(isOpen, 0, () => {}, onSubViewChange, 'helpCenter');

  const faqs: FaqItem[] = useMemo(
    () => [
      {
        id: 'faq-mobile-switch',
        cat: 'backup',
        qBn: 'মোবাইল পরিবর্তন করলে বা অ্যাপ আনইনস্টল হলে ডেটা হারাবে কি?',
        qEn: 'Will my data be lost if I change my phone or reinstall the app?',
        aBn: 'না। সব লেনদেন, স্টাফ হিসাব ও সেটিংস সাথে সাথে ক্লাউড ডেটাবেসে সেভ থাকে। তাছাড়া "ব্যাকআপ ও ফিরিয়ে আনা" প্যানেলে স্বয়ংক্রিয় ক্লাউড স্ন্যাপশট ও গুগল ড্রাইভ সুবিধা রয়েছে — নতুন ফোনে লগইন করে এক ক্লিকেই সব ফিরিয়ে আনা যায়।',
        aEn: 'No. Every entry syncs immediately to Firebase Cloud, and Backup & Restore maintains cross-device snapshots plus Google Drive backups so you can restore on any new phone.',
      },
      {
        id: 'faq-ai-entry',
        cat: 'ai',
        qBn: 'AI হিসাব সহায়ক দিয়ে কীভাবে হিসাব দেখব বা নতুন এন্ট্রি লিখব?',
        qEn: 'How do I query accounts or add new entries using AI Assistant?',
        aBn: 'মেনুর "সহায়তা > AI হিসাব সহায়ক"-এ গিয়ে সাধারণ বাংলায় লিখুন যেমন "এ মাসে কত আয় হলো?", "স্টাফ বকেয়া কত?" অথবা নতুন খরচ লিখুন "চা ২০" বা "ইন্টারনেট বিল ৫০০ বিকাশে"। AI সাথে সাথে উত্তর দেবে ও খাতায় লিখে রাখবে।',
        aEn: 'Open Help > AI Accounting Assistant and type naturally (e.g. "Monthly balance?", "Total staff dues?") or write an entry like "Tea 20" or "Internet bill 500 bKash".',
      },
      {
        id: 'faq-pin-forgot',
        cat: 'security',
        qBn: 'অ্যাডমিন বা ইউজার PIN ভুলে গেলে কী করব?',
        qEn: 'What should I do if I forget my Admin or User PIN?',
        aBn: 'ইউজার ও সাব-অ্যাডমিনের PIN অ্যাডমিন প্যানেলের "ব্যবহারকারী ও একাউন্ট নিয়ন্ত্রণ" থেকে রিসেট করা যায়। এছাড়া জিমেইল সংযুক্ত থাকলে সাপোর্ট হটলাইনে যোগাযোগ করলে যাচাই করে সাহায্য করা হবে।',
        aEn: 'User & Sub-Admin PINs can be reset from User & Account Management by Admin. Contact official support for Admin recovery assistance.',
      },
      {
        id: 'faq-pdf-report',
        cat: 'accounts',
        qBn: 'আয়-ব্যয় পোর্টালের মাসিক রিপোর্ট PDF ও প্রিন্ট কীভাবে করব?',
        qEn: 'How to print or download Monthly PDF reports in Ay-Byay Portal?',
        aBn: 'আয়-ব্যয় পোর্টালের "মাসিক রিপোর্ট" পেজে গিয়ে যে মাসের হিসাব দরকার তা নির্বাচন করুন। এরপর প্রিন্ট বা PDF বাটনে চাপলে কেবল পরিষ্কার রিপোর্ট তালিকাই প্রিন্ট হবে।',
        aEn: 'Inside Ay-Byay Portal > Monthly Report, pick the desired month and click Print or Download PDF for a clean table-only printout.',
      },
      {
        id: 'faq-offline',
        cat: 'backup',
        qBn: 'ইন্টারনেট সংযোগ না থাকলে কি অ্যাপ ব্যবহার করা যাবে?',
        qEn: 'Can I use the app when my internet connection drops?',
        aBn: 'হ্যাঁ, অ্যাপে অফলাইন লোকাল ক্যাশ চালু রয়েছে। মেনু থেকে "অফলাইন মোড" চালু করে কিংবা ইন্টারনেট ফিরে এলে "সিংক" বাটনে চাপলে সব ডেটা ক্লাউডে সমন্বয় হয়ে যাবে।',
        aEn: 'Yes, persistent local cache keeps your recent records viewable offline and syncs automatically once internet resumes.',
      },
      {
        id: 'faq-cyber',
        cat: 'security',
        qBn: 'সাইবার হামলা বা বট অ্যাটাক হলে কোথা থেকে দেখব ও বন্ধ করব?',
        qEn: 'Where can Admins inspect and block cyber or bot attacks?',
        aBn: 'অ্যাডমিন মেনুর "অডিট লগ ও সিস্টেম রেকর্ড > সাইবার সুরক্ষা" ট্যাব থেকে সব প্রতিরোধকৃত হামলা, আইপি ও ডিভাইস লগ দেখা এবং এক ক্লিকে আইপি ব্লক/আনব্লক করা যায়।',
        aEn: 'Admins can view blocked cyber/bot probes inside Audit Log > Cyber Shield and block or unblock attacker IPs in one tap.',
      },
    ],
    []
  );

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter((f) => `${f.qBn} ${f.qEn} ${f.aBn} ${f.aEn}`.toLowerCase().includes(q));
  }, [faqs, searchQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[85] bg-slate-50 dark:bg-slate-950 overflow-y-auto animate-in fade-in duration-150">
      <header className="sticky top-0 z-20 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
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
                <LifeBuoy className="w-5 h-5 text-emerald-600" />
                <span>{isBn ? 'হ্যাল্প সেন্টার' : 'Help Center'}</span>
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isBn ? 'সমস্যা সমাধান, প্রশ্নোত্তর ও তাৎক্ষণিক সাপোর্ট' : 'FAQs, troubleshooting & direct support'}
              </p>
            </div>
          </div>

          <div className="relative lg:w-96 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? 'আপনার সমস্যা বা প্রশ্ন লিখুন...' : 'Search help topics & FAQs...'}
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
        </div>
      </header>

      <main className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-16 space-y-6">
        {/* Quick Support Actions */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {onOpenAiAssistant && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
                onOpenAiAssistant();
              }}
              className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-left space-y-1.5 shadow-2xs cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Sparkles className="w-5 h-5 text-blue-600" />
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'AI হিসাব সহায়ক' : 'AI Assistant'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {isBn ? 'তাৎক্ষণিক হিসাব ও প্রশ্ন' : 'Instant Q&A & entry'}
              </div>
            </button>
          )}

          {onOpenAppGuide && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
                onOpenAppGuide();
              }}
              className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-left space-y-1.5 shadow-2xs cursor-pointer active:scale-[0.98] transition-transform"
            >
              <BookOpen className="w-5 h-5 text-indigo-600" />
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'অ্যাপ গাইড' : 'App Guide'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {isBn ? 'সকল ফিচারের নিয়ম' : 'Full walkthrough'}
              </div>
            </button>
          )}

          {onOpenSupportTickets && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
                onOpenSupportTickets();
              }}
              className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-left space-y-1.5 shadow-2xs cursor-pointer active:scale-[0.98] transition-transform"
            >
              <MessageSquare className="w-5 h-5 text-rose-600" />
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'সাপোর্ট টিকেট' : 'Support Tickets'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {isBn ? 'অভিযোগ ও লাইন সাপোর্ট' : 'Complaints & tracking'}
              </div>
            </button>
          )}

          {user?.role === 'admin' && onOpenDriveBackup && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
                onOpenDriveBackup();
              }}
              className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-left space-y-1.5 shadow-2xs cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Cloud className="w-5 h-5 text-emerald-600" />
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'ব্যাকআপ ও রিস্টোর' : 'Backup & Restore'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {isBn ? 'ডেটা সুরক্ষা প্যানেল' : 'Cloud recovery'}
              </div>
            </button>
          )}
        </section>

        {/* FAQs + Helpline Desktop Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* FAQs */}
        <section className="lg:col-span-8 space-y-2.5">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
            {isBn ? 'সচরাচর জিজ্ঞাসিত প্রশ্ন (FAQ)' : 'Frequently Asked Questions'}
          </h2>

          <div className="space-y-2.5">
            {filteredFaqs.map((faq) => {
              const isExpanded = openFaqId === faq.id || !!searchQuery.trim();
              return (
                <div
                  key={faq.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setOpenFaqId((prev) => (prev === faq.id ? '' : faq.id));
                    }}
                    className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {isBn ? faq.qBn : faq.qEn}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {isBn ? faq.aBn : faq.aEn}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Official Helpline & Developer Footer Card */}
        <section className="lg:col-span-4 lg:sticky lg:top-24 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — হেল্পলাইন' : 'Protyasha Cable Network — Helpline'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isBn ? 'সকাল ৯টা থেকে রাত ১১টা পর্যন্ত সরাসরি সহায়তা' : 'Direct support 9 AM to 11 PM'}
              </p>
            </div>
          </div>

          <a
            href="tel:01777877207"
            className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <PhoneCall className="w-4 h-4" />
            <span>{isBn ? 'সরাসরি কল করুন: ০১৭৭৭-৮৭৭২০৭' : 'Call Support: 01777-877207'}</span>
          </a>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5 font-semibold">
              <Code2 className="w-3.5 h-3.5 text-slate-400" />
              <span>{isBn ? 'ডেভেলপার: Md Riad Mia' : 'Developer: Md Riad Mia'}</span>
            </span>
            <span className="flex items-center gap-1 font-mono">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>v{CURRENT_APP_VERSION}</span>
            </span>
          </div>
        </section>
        </div>
      </main>
    </div>
  );
};
