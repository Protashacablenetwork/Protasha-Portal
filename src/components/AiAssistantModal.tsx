import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  Send,
  Sparkles,
  CheckCircle2,
  RotateCcw,
  Trash2,
  Loader2,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { Language, StaffAccount, Transaction, UserSession } from '../types';
import { canAddTransactions } from '../utils/permissions';
import { sounds } from '../utils/audio';
import { showConfirm } from '../utils/uiFeedback';
import { toBengaliNumber, getLocalYearMonth, getLocalDateString } from '../utils/formatters';
import { getPrevMonthKey } from '../portals/ayByay/data/categories';
import { db, staffDb } from '../utils/firebase';
import { collection, getDocs, getDoc, doc } from 'firebase/firestore';
import { safeStorage } from '../utils/safeStorage';
import { useSubViewBack } from '../utils/useSubViewBack';
import { runSmartAccountingAssistant, BillCustomerHint } from '../utils/smartAccountingEngine';
import {
  BillServiceSummary,
  fetchBillServiceSummary,
  fetchNetConnectionSummary,
  fetchPrevMonthDueBillSummary,
  ymToBnMonth,
} from '../portals/ayByay/utils/billSyncHelper';
import { ALL_MONTHS } from '../portals/billManager/constants';
import type { BillServiceType } from '../portals/billManager/types';

export interface AiEntryPayload {
  portal: 'main' | 'ay-byay';
  type: 'income' | 'expense';
  amount: number;
  category: string;
  method: 'নগদ' | 'বিকাশ' | 'নগদ অ্যাপ' | 'ব্যাংক';
  person: string;
  note: string;
  date?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  isError?: boolean;
  recordedEntry?: AiEntryPayload & { id?: string; undone?: boolean };
}

interface AiAssistantModalProps {
  isOpen: boolean;
  lang: Language;
  user: UserSession | null;
  transactions: Transaction[];
  staffAccounts: StaffAccount[];
  quickHisabOwners: any[];
  onClose: () => void;
  onCreateTransactionFromAi: (entry: AiEntryPayload) => Promise<{ success: boolean; createdId?: string; message?: string }>;
  onUndoTransactionFromAi?: (id: string, portal: 'main' | 'ay-byay') => Promise<void>;
  onSubViewChange?: (isSubView: boolean) => void;
}

export const AiAssistantModal: React.FC<AiAssistantModalProps> = ({
  isOpen,
  lang,
  user,
  transactions,
  staffAccounts,
  quickHisabOwners,
  onClose,
  onCreateTransactionFromAi,
  onUndoTransactionFromAi,
  onSubViewChange,
}) => {
  const isBn = lang === 'bn';
  const canWrite = user?.role === 'admin' || canAddTransactions(user);

  useSubViewBack(isOpen, 0, () => {}, onSubViewChange, 'aiAssistant');

  const welcomeMsg: ChatMessage = useMemo(
    () => ({
      id: 'welcome-ai',
      role: 'assistant',
      text: isBn
        ? 'আসসালামু আলাইকুম! আমি আপনার হিসাব সহায়ক। জিজ্ঞেস করুন, যেমন "এ মাসে আয় ও খরচ কত?" অথবা নতুন হিসাব বলুন, যেমন "চা ২০" বা "ইন্টারনেট বিল আদায় ৫০০ বিকাশে", আমি সাথে সাথে লিখে রাখব।'
        : 'Hello! I am your Hisab Sohayok (AI Accounting Assistant). Ask me anything about your accounts (e.g. "Monthly income & expenses?") or write an entry (e.g. "Tea 20" or "Internet bill received 500 bKash") and I will record it.',
      timestamp: new Date().toISOString(),
    }),
    [isBn]
  );

  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMsg]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [ayByayTxns, setAyByayTxns] = useState<any[]>([]);
  const [autoBillTxns, setAutoBillTxns] = useState<any[]>([]);
  const [salaries, setSalaries] = useState<any[]>([]);
  const [quickSummaryDoc, setQuickSummaryDoc] = useState<any>(null);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [billSummaries, setBillSummaries] = useState<BillServiceSummary[]>([]);
  const [billCustomers, setBillCustomers] = useState<BillCustomerHint[]>([]);
  const [isContextLoading, setIsContextLoading] = useState(false);

  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync welcome language when messages only has the welcome prompt
  useEffect(() => {
    setMessages((prev) => (prev.length === 1 && prev[0].id === 'welcome-ai' ? [welcomeMsg] : prev));
  }, [welcomeMsg]);

  // Fetch all Firestore collections & Bill Manager sheets matching BalanceCard/QuickHisab parity
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setIsContextLoading(true);

    const loadCachedBillCustomers = (): BillCustomerHint[] => {
      const list: BillCustomerHint[] = [];
      const serviceTypes: BillServiceType[] = ['নেট বিল', 'ডিস বিল', 'নেট সংযোগ', 'বকেয়া বিল'];
      serviceTypes.forEach((st) => {
        ALL_MONTHS.forEach((mBn) => {
          try {
            const raw = safeStorage.getItem(`bill_v4_${st}_${mBn}`);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach((r: any) => {
                if (!r) return;
                list.push({
                  serviceType: st,
                  monthBn: mBn,
                  id: String(r.id || r.userId || ''),
                  name: String(r.name || ''),
                  mobile: String(r.mobile || ''),
                  address: String(r.address || ''),
                  pay: Number(r.pay) || 0,
                  due: Number(r.due) || 0,
                });
              });
            }
          } catch {}
        });
      });
      return list;
    };

    const loadExtra = async () => {
      try {
        const currentYM = getLocalYearMonth();
        const [aySnap, salSnap, qSummarySnap, invSnap, attSnap] = await Promise.all([
          getDocs(collection(staffDb, 'ay_byay_transactions')).catch(() => null),
          getDocs(collection(staffDb, 'ay_byay_salaries')).catch(() => null),
          getDoc(doc(db, 'settings', 'quick_hisab_summary')).catch(() => null),
          getDocs(collection(staffDb, 'ay_byay_inventory')).catch(() => null),
          getDocs(collection(db, 'staff_attendance')).catch(() => null),
        ]);

        if (!active) return;

        if (aySnap) {
          const rows: any[] = [];
          aySnap.forEach((d) => {
            const data = d.data() as any;
            if (data && !data.isDeleted && (!data.source || data.source === 'ay-byay')) {
              rows.push({ ...data, id: data.id || d.id });
            }
          });
          setAyByayTxns(rows);
        } else {
          try {
            const cached = JSON.parse(safeStorage.getItem('isp_cache_txns') || '[]');
            if (Array.isArray(cached)) {
              setAyByayTxns(cached.filter((t: any) => t && !t.isDeleted && (!t.source || t.source === 'ay-byay')));
            }
          } catch {}
        }

        if (salSnap) {
          const salRows: any[] = [];
          salSnap.forEach((d) => {
            const data = d.data() as any;
            if (data && (data.id || d.id) && data.staffId) {
              salRows.push({ ...data, id: data.id || d.id });
            }
          });
          setSalaries(salRows);
        } else {
          try {
            const cachedSal = JSON.parse(safeStorage.getItem('isp_cache_salaries') || '[]');
            if (Array.isArray(cachedSal)) setSalaries(cachedSal);
          } catch {}
        }

        if (qSummarySnap && qSummarySnap.exists()) {
          setQuickSummaryDoc(qSummarySnap.data());
        }

        if (invSnap) {
          const invRows: any[] = [];
          invSnap.forEach((d) => invRows.push({ id: d.id, ...d.data() }));
          setInventoryItems(invRows);
        } else {
          try {
            const cachedInv = JSON.parse(safeStorage.getItem('isp_cache_inventory') || '[]');
            if (Array.isArray(cachedInv)) setInventoryItems(cachedInv);
          } catch {}
        }

        if (attSnap) {
          const attRows: any[] = [];
          attSnap.forEach((d) => attRows.push({ id: d.id, ...d.data() }));
          setAttendanceRecords(attRows);
        } else {
          try {
            const cachedAtt = JSON.parse(safeStorage.getItem('protyasha_staff_attendance') || '[]');
            if (Array.isArray(cachedAtt)) setAttendanceRecords(cachedAtt);
          } catch {}
        }

        // Sync live Bill Manager auto-income entries & current/previous month sheets (exact BalanceCard parity)
        const prevYM = getPrevMonthKey(currentYM);
        const [netConn, prevDue, netBill, disBill, dueBillCur, prevNetBill, prevDisBill] = await Promise.all([
          fetchNetConnectionSummary(currentYM, false).catch(() => null),
          fetchPrevMonthDueBillSummary(currentYM, false).catch(() => null),
          fetchBillServiceSummary('নেট বিল', currentYM, false).catch(() => null),
          fetchBillServiceSummary('ডিস বিল', currentYM, false).catch(() => null),
          fetchBillServiceSummary('বকেয়া বিল', currentYM, false).catch(() => null),
          fetchBillServiceSummary('নেট বিল', prevYM, false).catch(() => null),
          fetchBillServiceSummary('ডিস বিল', prevYM, false).catch(() => null),
        ]);
        if (!active) return;

        let dismissedMap: Record<string, number> = {};
        try {
          const raw = safeStorage.getItem('ay_byay_dismissed_auto_tx');
          if (raw) dismissedMap = JSON.parse(raw) || {};
        } catch {}

        const builtAuto: any[] = [];
        const todayLocal = getLocalDateString();
        if (netConn && netConn.totalPay > 0) {
          const txId = `tx-bill-net-conn-${currentYM}`;
          if (dismissedMap[txId] !== netConn.totalPay) {
            builtAuto.push({
              id: txId,
              type: 'income',
              description: `নতুন নেট সংযোগ বিল আদায় (${netConn.bnMonth} - ${netConn.count} জন গ্রাহক)`,
              category: 'নেট সংযোগ',
              amount: netConn.totalPay,
              date: todayLocal,
              paymentMethod: 'নগদ (Cash)',
              source: 'ay-byay',
            });
          }
        }
        if (prevDue && prevDue.totalPay > 0) {
          const txId = `tx-bill-due-prev-${currentYM}`;
          if (dismissedMap[txId] !== prevDue.totalPay) {
            builtAuto.push({
              id: txId,
              type: 'income',
              description: `আগের মাসের বকেয়া বিল আদায় (${ymToBnMonth(currentYM)} সমন্বয় - ${prevDue.count} জন)`,
              category: 'বকেয়া বিল',
              amount: prevDue.totalPay,
              date: todayLocal,
              paymentMethod: 'নগদ (Cash)',
              source: 'ay-byay',
            });
          }
        }
        setAutoBillTxns(builtAuto);

        const validBills = [netBill, disBill, netConn, prevDue, dueBillCur, prevNetBill, prevDisBill].filter(Boolean) as BillServiceSummary[];
        setBillSummaries(validBills);
        setBillCustomers(loadCachedBillCustomers());
      } finally {
        if (active) setIsContextLoading(false);
      }
    };

    void loadExtra();
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const sendPrompt = async (customText?: string) => {
    const textToSend = (customText ?? inputText).trim();
    if (!textToSend || isSending) return;

    sounds.playTap();
    if (!customText) setInputText('');

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: textToSend,
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setIsSending(true);

    try {
      await new Promise((resolve) => setTimeout(resolve, 140));

      const resultData = runSmartAccountingAssistant({
        message: textToSend,
        lang,
        canWrite,
        userName: user?.name || (user?.role === 'admin' ? 'Admin' : 'User'),
        transactions,
        ayByayTxns,
        autoBillTxns,
        salaries,
        staffAccounts,
        quickHisabOwners,
        quickSummaryDoc,
        inventoryItems,
        attendanceRecords,
        billSummaries,
        billCustomers,
      });

      let recordedEntry: ChatMessage['recordedEntry'] | undefined;
      let finalReply = String(resultData.replyText || '');

      if (resultData.intent === 'create_transaction' && resultData.entry && Number(resultData.entry.amount) > 0) {
        const entryPayload: AiEntryPayload = {
          portal: resultData.entry.portal === 'ay-byay' ? 'ay-byay' : 'main',
          type: resultData.entry.type === 'income' ? 'income' : 'expense',
          amount: Number(resultData.entry.amount),
          category: String(resultData.entry.category || (resultData.entry.type === 'income' ? 'আয়' : 'খরচ')),
          method: ['নগদ', 'বিকাশ', 'নগদ অ্যাপ', 'ব্যাংক'].includes(resultData.entry.method)
            ? resultData.entry.method
            : 'নগদ',
          person: String(resultData.entry.person || resultData.entry.category || 'হিসাব এন্ট্রি'),
          note: String(resultData.entry.note || textToSend),
          date: resultData.entry.date || getLocalDateString(),
        };

        const saveResult = await onCreateTransactionFromAi(entryPayload);
        if (saveResult.success) {
          recordedEntry = { ...entryPayload, id: saveResult.createdId, undone: false };
          sounds.playSuccess();
        } else {
          finalReply = saveResult.message || (isBn ? 'এন্ট্রি সংরক্ষণ করা যায়নি।' : 'Could not save transaction.');
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          text: finalReply,
          timestamp: new Date().toISOString(),
          recordedEntry,
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: isBn
            ? `হিসাব প্রক্রিয়াকরণ ত্রুটি: ${err?.message || 'আবার চেষ্টা করুন'}`
            : `Processing error: ${err?.message || 'Try again'}`,
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const quickSuggestions = isBn
    ? [
        'বর্তমান ব্যালেন্স কত?',
        'এ মাসে নিট লাভ কত?',
        'স্টাফদের মোট বকেয়া কত?',
        'আজকে কত খরচ হয়েছে?',
        'চা ২০',
      ]
    : [
        'What is current balance?',
        'Monthly net profit?',
        'Total staff dues?',
        'Today expenses?',
        'Tea 20',
      ];

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-[#F7F6F2] dark:bg-slate-950 animate-in fade-in duration-150">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#F7F6F2]/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80 px-4 sm:px-6 lg:px-10 py-3">
        <div className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              aria-label={isBn ? 'ফিরে যান' : 'Go back'}
              className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center shadow-2xs active:scale-95 transition-transform cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {isBn ? 'হিসাব সহায়ক' : 'Hisab Assistant'}
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600/10 text-blue-700 dark:text-blue-300 text-[10px] font-extrabold">
                  <Sparkles className="w-3 h-3" />
                  <span>AI</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isContextLoading
                  ? isBn
                    ? 'সব হিসাব লোড হচ্ছে...'
                    : 'Syncing ledger context...'
                  : canWrite
                    ? isBn
                      ? 'বাংলায় প্রশ্ন করুন ও নতুন হিসাব এন্ট্রি করুন'
                      : 'Ask questions & add entries naturally'
                    : isBn
                      ? 'হিসাব তথ্য দেখার জন্য রিড-অনলি মোড'
                      : 'Read-only account insights mode'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              sounds.playTap();
              const ok = await showConfirm({
                title: isBn ? 'চ্যাট ইতিহাস মুছে ফেলবেন?' : 'Clear Chat History?',
                message: isBn
                  ? 'বর্তমান AI কথোপকথনের সব মেসেজ মুছে ফেলা হবে।'
                  : 'All messages in the current conversation will be cleared.',
                confirmLabel: isBn ? 'হ্যাঁ, মুছুন' : 'Clear Chat',
                cancelLabel: isBn ? 'বাতিল' : 'Cancel',
                destructive: true,
              });
              if (ok) {
                setMessages([welcomeMsg]);
              }
            }}
            className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
            title={isBn ? 'চ্যাট পরিষ্কার করুন' : 'Clear chat'}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Permission Hint if Read-Only */}
      {!canWrite && (
        <div className="w-full px-4 sm:px-6 lg:px-10 pt-2.5">
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isBn
                ? 'আপনি হিসাবের সব তথ্য জানতে পারবেন, তবে নতুন এন্ট্রি লিখতে অ্যাডমিন/এন্ট্রি অনুমতি প্রয়োজন।'
                : 'You can ask accounting questions; Admin or entry permission is needed to record transactions.'}
            </span>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-10 py-5">
        <div className="w-full space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} animate-in fade-in slide-in-from-bottom-1 duration-150`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[76%] lg:max-w-[62%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-2xs ${
                    isUser
                      ? 'bg-[#1D4ED8] text-white rounded-br-md font-medium'
                      : msg.isError
                        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800 rounded-bl-md'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-800 rounded-bl-md'
                  }`}
                >
                  {msg.isError && (
                    <div className="flex items-center gap-1.5 text-xs font-extrabold mb-1 text-rose-600 dark:text-rose-400">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{isBn ? 'তথ্য' : 'Notice'}</span>
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                  {/* Embedded Confirmation Card when AI Saved a New Entry */}
                  {msg.recordedEntry && (
                    <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {msg.recordedEntry.undone
                            ? isBn
                              ? 'এন্ট্রি বাতিল করা হয়েছে'
                              : 'Entry undone'
                            : isBn
                              ? `${msg.recordedEntry.type === 'income' ? 'আয়' : 'খরচ'} ৳${toBengaliNumber(msg.recordedEntry.amount)} (${msg.recordedEntry.method}) · ${msg.recordedEntry.portal === 'ay-byay' ? 'আয়-ব্যয় পোর্টাল' : 'মূল হিসাব'}`
                              : `${msg.recordedEntry.type} ৳${msg.recordedEntry.amount} (${msg.recordedEntry.method}) saved`}
                        </span>
                      </div>
                      {!msg.recordedEntry.undone && msg.recordedEntry.id && onUndoTransactionFromAi && (
                        <button
                          type="button"
                          onClick={async () => {
                            sounds.playTap();
                            await onUndoTransactionFromAi(msg.recordedEntry!.id!, msg.recordedEntry!.portal);
                            setMessages((prev) =>
                              prev.map((m) =>
                                m.id === msg.id && m.recordedEntry
                                  ? { ...m, recordedEntry: { ...m.recordedEntry, undone: true } }
                                  : m
                              )
                            );
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-600 dark:text-slate-300 hover:text-rose-600 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{isBn ? 'বাতিল করুন' : 'Undo'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isSending && (
            <div className="flex items-start">
              <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 shadow-2xs">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>{isBn ? 'হিসাব যাচাই করছি...' : 'Analyzing accounts...'}</span>
              </div>
            </div>
          )}

          <div ref={scrollBottomRef} />
        </div>
      </main>

      {/* Bottom Sticky Input Area */}
      <footer className="sticky bottom-0 z-20 bg-[#F7F6F2]/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200/70 dark:border-slate-800/80 px-4 sm:px-6 lg:px-10 pt-2.5 pb-4 space-y-2.5">
        <div className="w-full space-y-2.5">
          {/* Quick Suggestion Pills */}
          <div className="flex items-center lg:flex-wrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {quickSuggestions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isSending}
                onClick={() => void sendPrompt(prompt)}
                className="px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer transition-colors disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Prompt Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isBn ? 'জিজ্ঞেস করুন বা খরচ লিখুন' : 'Ask a question or write an expense'}
              className="flex-1 h-12 px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 shadow-2xs"
            />
            <button
              type="submit"
              disabled={isSending || !inputText.trim()}
              aria-label={isBn ? 'পাঠান' : 'Send'}
              className="w-12 h-12 rounded-2xl bg-[#1D4ED8] hover:bg-blue-700 text-white flex items-center justify-center shadow-md shadow-blue-600/25 active:scale-95 transition-all cursor-pointer disabled:opacity-45 shrink-0"
            >
              {isSending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          </form>
        </div>
      </footer>
    </div>
  );
};
