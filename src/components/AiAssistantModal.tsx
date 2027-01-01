import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Send,
  Sparkles,
  Bot,
  CheckCircle2,
  RotateCcw,
  Trash2,
  Loader2,
  Lock,
  Radio,
  ChevronDown,
} from 'lucide-react';
import {
  AppPresenceRecord,
  AppUser,
  AuditLog,
  BannerAd,
  IpAccessLog,
  Language,
  NotificationItem,
  PaymentChannel,
  PopupNotice,
  RecycleBinItem,
  ServiceStatusConfig,
  StaffAccount,
  StaffAttendanceRecord,
  SupportTicket,
  Transaction,
  UserSession,
} from '../types';
import { canAddTransactions } from '../utils/permissions';
import { sounds } from '../utils/audio';
import { showConfirm, showToast } from '../utils/uiFeedback';
import { toBengaliNumber, getLocalYearMonth, getLocalDateString } from '../utils/formatters';
import { getPrevMonthKey } from '../portals/ayByay/data/categories';
import { db, staffDb } from '../utils/firebase';
import { collection, getDocs, getDoc, doc } from 'firebase/firestore';
import { safeStorage } from '../utils/safeStorage';
import { useSubViewBack } from '../utils/useSubViewBack';
import {
  fetchAyByayTransactionsFromSheet,
  fetchInventoryFromSheet,
  isInventorySheetFirstReadActive,
  isTxSheetFirstReadActive,
  loadCachedSheetInvItems,
  loadCachedSheetInvLogs,
  loadCachedSheetTransactions
} from '../utils/ayByaySheetSync';
import {
  fetchAttendanceFromSheet,
  isAttendanceSheetFirstReadActive,
  loadCachedAttendanceRecords
} from '../utils/attendanceSheetSync';
import {
  runSmartAccountingAssistant,
  buildWholeAppAiSnapshot,
  BillCustomerHint,
} from '../utils/smartAccountingEngine';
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
  sourceLabel?: string;
  recordedEntry?: AiEntryPayload & { id?: string; undone?: boolean };
}

interface AiAssistantModalProps {
  isOpen: boolean;
  lang: Language;
  user: UserSession | null;
  transactions: Transaction[];
  staffAccounts: StaffAccount[];
  quickHisabOwners: any[];
  channels?: PaymentChannel[];
  banners?: BannerAd[];
  supportTickets?: SupportTicket[];
  popupNotices?: PopupNotice[];
  notifications?: NotificationItem[];
  appUsers?: AppUser[];
  presenceRecords?: AppPresenceRecord[];
  ipLogs?: IpAccessLog[];
  recycleBinItems?: RecycleBinItem[];
  auditLogs?: AuditLog[];
  serviceStatuses?: Record<string, ServiceStatusConfig>;
  attendanceRecordsProp?: StaffAttendanceRecord[];
  currentDistrict?: { nameBn?: string; nameEn?: string; divisionBn?: string; divisionEn?: string } | null;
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
  channels = [],
  banners = [],
  supportTickets = [],
  popupNotices = [],
  notifications = [],
  appUsers = [],
  presenceRecords = [],
  ipLogs = [],
  recycleBinItems = [],
  auditLogs = [],
  serviceStatuses = {},
  attendanceRecordsProp = [],
  currentDistrict = null,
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
        ? 'আসসালামু আলাইকুম! আমি আপনার বুদ্ধিমান হিসাব সহায়ক AI এজেন্ট। আপনার প্রশ্নটি বা হিসাবটি এখানে লিখুন (যেমন "এ মাসে আয় কত?", "স্টাফদের বকেয়া কত?", "চা ২০"), আমি অ্যাপ থেকে তথ্য খুঁজে সাথে সাথে উত্তর দেব বা লিখে রাখব।'
        : 'Hello! I am your intelligent Hisab Assistant AI Agent. Ask me anything or write an entry (e.g. "Monthly income?", "Staff dues?", "Tea 20"), and I will look it up or record it instantly.',
      timestamp: new Date().toISOString(),
    }),
    [isBn]
  );

  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMsg]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isTypingReply, setIsTypingReply] = useState(false);
  const [typingStage, setTypingStage] = useState<'analyzing' | 'typing'>('analyzing');
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);

  // Lazy / on-demand context flags
  const [ayByayTxns, setAyByayTxns] = useState<any[]>([]);
  const [autoBillTxns, setAutoBillTxns] = useState<any[]>([]);
  const [salaries, setSalaries] = useState<any[]>([]);
  const [quickSummaryDoc, setQuickSummaryDoc] = useState<any>(null);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<any[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<StaffAttendanceRecord[]>(attendanceRecordsProp);
  const [billSummaries, setBillSummaries] = useState<BillServiceSummary[]>([]);
  const [billCustomers, setBillCustomers] = useState<BillCustomerHint[]>([]);
  const [isContextLoaded, setIsContextLoaded] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  const baselineViewportHeightRef = useRef<number>(0);
  const lastViewportWidthRef = useRef<number>(0);
  const isInputFocusedRef = useRef<boolean>(false);
  const keyboardFallbackActiveRef = useRef<boolean>(false);
  const prevDetectedKbRef = useRef<number>(0);

  const [isInputFocused, setIsInputFocused] = useState(false);
  const [keyboardFallbackActive, setKeyboardFallbackActive] = useState(false);
  const [viewportBox, setViewportBox] = useState<{
    top: number;
    height: number;
    detectedKeyboardPx: number;
  }>({ top: 0, height: 0, detectedKeyboardPx: 0 });

  const isTouchMobileDevice = () => {
    if (typeof window === 'undefined') return false;
    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
    const narrow = (window.innerWidth || document.documentElement.clientWidth || 0) <= 1024;
    const hasTouch = 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;
    return Boolean((coarse || hasTouch) && narrow);
  };

  const dismissKeyboardAndLowerBar = useCallback(() => {
    isInputFocusedRef.current = false;
    keyboardFallbackActiveRef.current = false;
    setIsInputFocused(false);
    setKeyboardFallbackActive(false);
    if (inputRef.current && document.activeElement === inputRef.current) {
      inputRef.current.blur();
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const syncViewportMetrics = useCallback(() => {
    if (typeof window === 'undefined') return 0;
    const vv = window.visualViewport;
    const winH = window.innerHeight || document.documentElement.clientHeight || 0;
    const winW = window.innerWidth || document.documentElement.clientWidth || 0;
    const vvH = vv && vv.height > 0 ? vv.height : winH;
    const vvTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    const effectiveH = Math.round(winH > 0 ? Math.min(vvH, winH) : vvH);

    if (Math.abs(winW - lastViewportWidthRef.current) > 60 || baselineViewportHeightRef.current === 0) {
      lastViewportWidthRef.current = winW;
      baselineViewportHeightRef.current = Math.max(winH, vvH, effectiveH);
    } else if (!isInputFocusedRef.current || effectiveH > baselineViewportHeightRef.current) {
      baselineViewportHeightRef.current = Math.max(baselineViewportHeightRef.current, effectiveH);
    }

    const detectedKb = Math.max(0, Math.round(baselineViewportHeightRef.current - effectiveH));

    // Auto-lower if native viewport reveals keyboard was dismissed
    if (prevDetectedKbRef.current >= 60 && detectedKb < 30) {
      dismissKeyboardAndLowerBar();
    }
    prevDetectedKbRef.current = detectedKb;

    setViewportBox((prev) =>
      prev.top === vvTop && prev.height === effectiveH && prev.detectedKeyboardPx === detectedKb
        ? prev
        : { top: vvTop, height: effectiveH, detectedKeyboardPx: detectedKb }
    );

    return detectedKb;
  }, [dismissKeyboardAndLowerBar]);

  // Lock body scroll and track viewport + keyboard dismissal hooks while modal is open
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    try {
      const vk = (navigator as any).virtualKeyboard;
      if (vk && typeof vk.overlaysContent === 'boolean' && vk.overlaysContent) {
        vk.overlaysContent = false;
      }
    } catch {}

    syncViewportMetrics();
    const vv = window.visualViewport;
    const onViewportChange = () => {
      const kb = syncViewportMetrics();
      if (isInputFocusedRef.current) {
        if (kb >= 60 && mainScrollRef.current) {
          mainScrollRef.current.scrollTop = mainScrollRef.current.scrollHeight;
        }
        scrollBottomRef.current?.scrollIntoView({ block: 'end' });
      }
    };

    const onKeyEvent = (e: KeyboardEvent) => {
      const code = (e as any).keyCode;
      if (
        e.key === 'Escape' ||
        e.key === 'GoBack' ||
        e.key === 'BrowserBack' ||
        e.key === 'Back' ||
        code === 4 ||
        code === 27
      ) {
        if (isInputFocusedRef.current || keyboardFallbackActiveRef.current) {
          dismissKeyboardAndLowerBar();
        }
      }
    };

    const onWindowFocusOrVisibility = () => {
      if (!isMountedRef.current) return;
      if (document.visibilityState === 'hidden') return;
      if (document.activeElement !== inputRef.current) {
        dismissKeyboardAndLowerBar();
      }
      syncViewportMetrics();
    };

    const onFocusOut = () => {
      setTimeout(() => {
        if (!isMountedRef.current) return;
        if (document.activeElement !== inputRef.current) {
          dismissKeyboardAndLowerBar();
          syncViewportMetrics();
        }
      }, 60);
    };

    const focusPoll = window.setInterval(() => {
      if (!isMountedRef.current) return;
      if (isInputFocusedRef.current || keyboardFallbackActiveRef.current) {
        if (document.activeElement !== inputRef.current) {
          dismissKeyboardAndLowerBar();
        } else {
          syncViewportMetrics();
        }
      }
    }, 250);

    vv?.addEventListener('resize', onViewportChange);
    vv?.addEventListener('scroll', onViewportChange);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('keydown', onKeyEvent, true);
    window.addEventListener('keyup', onKeyEvent, true);
    window.addEventListener('focusout', onFocusOut);
    window.addEventListener('focus', onWindowFocusOrVisibility);
    document.addEventListener('visibilitychange', onWindowFocusOrVisibility);

    requestAnimationFrame(() => {
      scrollBottomRef.current?.scrollIntoView({ block: 'end' });
    });

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      window.clearInterval(focusPoll);
      vv?.removeEventListener('resize', onViewportChange);
      vv?.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('keydown', onKeyEvent, true);
      window.removeEventListener('keyup', onKeyEvent, true);
      window.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('focus', onWindowFocusOrVisibility);
      document.removeEventListener('visibilitychange', onWindowFocusOrVisibility);
      isInputFocusedRef.current = false;
      keyboardFallbackActiveRef.current = false;
      setIsInputFocused(false);
      setKeyboardFallbackActive(false);
    };
  }, [isOpen, syncViewportMetrics, dismissKeyboardAndLowerBar]);

  useEffect(() => {
    setMessages((prev) => (prev.length === 1 && prev[0].id === 'welcome-ai' ? [welcomeMsg] : prev));
  }, [welcomeMsg]);

  useEffect(() => {
    if (attendanceRecordsProp.length > 0) {
      setAttendanceRecords((prev) => (prev.length === 0 ? attendanceRecordsProp : prev));
    }
  }, [attendanceRecordsProp]);

  // Lazy / background data load when query requires deeper records or on first user prompt
  const ensureFullContextLoaded = async () => {
    if (isContextLoaded) return;
    try {
      fetch('/api/ai/status', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (isMountedRef.current && d && typeof d.geminiReady === 'boolean') {
            setGeminiReady(d.geminiReady);
          }
        })
        .catch(() => {
          if (isMountedRef.current) setGeminiReady(false);
        });

      const currentYM = getLocalYearMonth();
      const useSheetTx = isTxSheetFirstReadActive();
      const useSheetInv = isInventorySheetFirstReadActive();
      const useSheetAtt = isAttendanceSheetFirstReadActive();

      const [aySnap, sheetTxRes, salSnap, qSummarySnap, invSnap, invLogSnap, sheetInvRes, attSnap, sheetAttRes] = await Promise.all([
        useSheetTx ? Promise.resolve(null) : getDocs(collection(staffDb, 'ay_byay_transactions')).catch(() => null),
        useSheetTx ? fetchAyByayTransactionsFromSheet().catch(() => null) : Promise.resolve(null),
        getDocs(collection(staffDb, 'ay_byay_salaries')).catch(() => null),
        getDoc(doc(db, 'settings', 'quick_hisab_summary')).catch(() => null),
        useSheetInv ? Promise.resolve(null) : getDocs(collection(staffDb, 'ay_byay_inventory')).catch(() => null),
        useSheetInv ? Promise.resolve(null) : getDocs(collection(staffDb, 'ay_byay_inventory_logs')).catch(() => null),
        useSheetInv ? fetchInventoryFromSheet().catch(() => null) : Promise.resolve(null),
        useSheetAtt ? Promise.resolve(null) : getDocs(collection(db, 'staff_attendance')).catch(() => null),
        useSheetAtt ? fetchAttendanceFromSheet().catch(() => null) : Promise.resolve(null),
      ]);

      if (!isMountedRef.current) return;

      if (useSheetTx) {
        const sourceTx = sheetTxRes?.ok ? sheetTxRes.transactions : loadCachedSheetTransactions();
        if (sourceTx.length > 0) {
          setAyByayTxns(sourceTx.filter((t: any) => t && !t.isDeleted && (!t.source || t.source === 'ay-byay')));
        } else {
          try {
            const cached = JSON.parse(safeStorage.getItem('isp_cache_txns') || '[]');
            if (Array.isArray(cached)) {
              setAyByayTxns(cached.filter((t: any) => t && !t.isDeleted && (!t.source || t.source === 'ay-byay')));
            }
          } catch {}
        }
      } else if (aySnap) {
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

      if (useSheetInv) {
        const items = sheetInvRes?.ok ? sheetInvRes.items : loadCachedSheetInvItems();
        const logs = sheetInvRes?.ok ? sheetInvRes.logs : loadCachedSheetInvLogs();
        if (items.length > 0) {
          setInventoryItems(items);
        } else {
          try {
            const cachedInv = JSON.parse(safeStorage.getItem('isp_cache_inventory') || '[]');
            if (Array.isArray(cachedInv)) setInventoryItems(cachedInv);
          } catch {}
        }
        if (logs.length > 0) {
          setInventoryLogs(logs);
        } else {
          try {
            const cachedLogs = JSON.parse(safeStorage.getItem('isp_cache_inventory_logs') || '[]');
            if (Array.isArray(cachedLogs)) setInventoryLogs(cachedLogs);
          } catch {}
        }
      } else {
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

        if (invLogSnap) {
          const logRows: any[] = [];
          invLogSnap.forEach((d) => logRows.push({ id: d.id, ...d.data() }));
          setInventoryLogs(logRows);
        }
      }

      if (useSheetAtt) {
        const sheetRows = sheetAttRes?.ok ? sheetAttRes.records : loadCachedAttendanceRecords();
        if (sheetRows.length > 0) {
          setAttendanceRecords(sheetRows);
        } else if (attendanceRecordsProp.length > 0) {
          setAttendanceRecords(attendanceRecordsProp);
        }
      } else if (attSnap) {
        const attRows: any[] = [];
        attSnap.forEach((d) => attRows.push({ id: d.id, ...d.data() }));
        setAttendanceRecords(attRows);
      } else if (attendanceRecordsProp.length > 0) {
        setAttendanceRecords(attendanceRecordsProp);
      }

      const prevYM = getPrevMonthKey(currentYM);
      const [netConn, prevDue, netBill, disBill, dueBillCur] = await Promise.all([
        fetchNetConnectionSummary(currentYM, false).catch(() => null),
        fetchPrevMonthDueBillSummary(currentYM, false).catch(() => null),
        fetchBillServiceSummary('নেট বিল', currentYM, false).catch(() => null),
        fetchBillServiceSummary('ডিস বিল', currentYM, false).catch(() => null),
        fetchBillServiceSummary('বকেয়া বিল', currentYM, false).catch(() => null),
      ]);

      if (!isMountedRef.current) return;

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

      const validBills = [netBill, disBill, netConn, prevDue, dueBillCur].filter(Boolean) as BillServiceSummary[];
      setBillSummaries(validBills);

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
      setBillCustomers(list);
      setIsContextLoaded(true);
    } catch {}
  };

  useEffect(() => {
    if (isOpen) {
      void ensureFullContextLoaded();
    }
  }, [isOpen]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, isTypingReply, streamingMsgId]);

  const animateProgressiveReply = async (
    msgId: string,
    fullText: string,
    recordedEntry?: ChatMessage['recordedEntry'],
    sourceLabel?: string
  ) => {
    if (!isMountedRef.current) return;
    setTypingStage('typing');
    setIsTypingReply(true);
    setStreamingMsgId(msgId);

    setMessages((prev) => [
      ...prev,
      {
        id: msgId,
        role: 'assistant',
        text: '',
        timestamp: new Date().toISOString(),
        sourceLabel,
        recordedEntry,
      },
    ]);

    const stepSize = fullText.length > 350 ? 12 : fullText.length > 150 ? 7 : 4;
    for (let i = stepSize; i <= fullText.length + stepSize; i += stepSize) {
      if (!isMountedRef.current) break;
      const slice = fullText.slice(0, i);
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, text: slice } : m)));
      if (i < fullText.length) {
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
    }

    if (isMountedRef.current) {
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, text: fullText } : m)));
      setStreamingMsgId(null);
      setIsTypingReply(false);
    }
  };

  const sendPrompt = async (customText?: string) => {
    const textToSend = (customText ?? inputText).trim();
    if (!textToSend || isSending) return;

    sounds.playTap();
    if (!customText) setInputText('');
    if (isTouchMobileDevice()) {
      dismissKeyboardAndLowerBar();
    }

    // Ensure app context is loaded before answering query
    await ensureFullContextLoaded();

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: textToSend,
      timestamp: new Date().toISOString(),
    };

    const historySnapshot = messages
      .filter((m) => m.id !== 'welcome-ai' && !m.isError)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setIsSending(true);
    setTypingStage('analyzing');

    try {
      const commonEngineInput = {
        lang,
        canWrite,
        userName: user?.name || (user?.role === 'admin' ? 'Admin' : 'User'),
        userRole: user?.role || 'user',
        transactions,
        ayByayTxns,
        autoBillTxns,
        salaries,
        staffAccounts,
        quickHisabOwners,
        quickSummaryDoc,
        inventoryItems,
        inventoryLogs,
        attendanceRecords,
        billSummaries,
        billCustomers,
        supportTickets,
        channels,
        banners,
        popupNotices,
        notifications,
        appUsers,
        presenceRecords,
        ipLogs,
        recycleBinItems,
        auditLogs,
        serviceStatuses,
        currentDistrict,
      };

      await new Promise((resolve) => setTimeout(resolve, 200));

      const resultData = runSmartAccountingAssistant({
        ...commonEngineInput,
        message: textToSend,
      });

      let recordedEntry: ChatMessage['recordedEntry'] | undefined;
      let finalReply = String(resultData.replyText || '');

      // If local engine returned a generic or empty fallback and question asks about app records not found
      const isGenericNoMatch =
        finalReply.includes('কোনো লেনদেন পাওয়া যায়নি') ||
        finalReply.includes('কোনো তথ্য') ||
        finalReply.includes('পাওয়া যায়নি');

      if (resultData.intent === 'create_transaction' || resultData.intent === 'clarify') {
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
            showToast(isBn ? 'লেনদেন সফলভাবে রেকর্ড করা হয়েছে!' : 'Transaction recorded successfully!', 'success');
          } else {
            finalReply = saveResult.message || (isBn ? 'এন্ট্রি সংরক্ষণ করা যায়নি।' : 'Could not save transaction.');
            showToast(finalReply, 'error');
          }
        }

        const aiId = `ai-${Date.now()}`;
        await animateProgressiveReply(aiId, finalReply, recordedEntry, isBn ? 'এন্ট্রি সম্পন্ন' : 'Recorded');
        return;
      }

      const aiMsgId = `ai-${Date.now()}`;
      let streamedFromServer = false;

      // Try Server Gemini AI with whole app snapshot
      if (geminiReady !== false) {
        try {
          abortControllerRef.current?.abort();
          const controller = new AbortController();
          abortControllerRef.current = controller;
          const timeoutId = setTimeout(() => controller.abort(), 18000);

          const appSnapshot = buildWholeAppAiSnapshot(commonEngineInput);
          const resp = await fetch('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              message: textToSend,
              lang,
              history: historySnapshot,
              appContext: appSnapshot,
              localHint: isGenericNoMatch
                ? isBn
                  ? 'অ্যাপের ডাটাবেজে এই বিষয়ে নির্দিষ্ট তথ্য সংরক্ষিত নেই। অনুগ্রহ করে নির্দিষ্ট নাম বা খাতের সঠিক তথ্য দিয়ে আবার চেষ্টা করুন।'
                  : 'Specific information regarding this query is not found in the application records.'
                : finalReply,
              stream: true,
            }),
          });
          clearTimeout(timeoutId);

          if (resp.ok && resp.body) {
            const contentType = resp.headers.get('content-type') || '';
            if (contentType.includes('text/event-stream')) {
              const reader = resp.body.getReader();
              const decoder = new TextDecoder();
              let buffer = '';
              let accumulated = '';
              let messageCreated = false;

              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const rawLine of lines) {
                  const line = rawLine.trim();
                  if (!line.startsWith('data:')) continue;
                  const payloadStr = line.slice(5).trim();
                  if (!payloadStr) continue;
                  try {
                    const evt = JSON.parse(payloadStr);
                    if (evt.delta) {
                      accumulated += String(evt.delta);
                      if (!messageCreated) {
                        messageCreated = true;
                        setTypingStage('typing');
                        setIsTypingReply(true);
                        setStreamingMsgId(aiMsgId);
                        setMessages((prev) => [
                          ...prev,
                          {
                            id: aiMsgId,
                            role: 'assistant',
                            text: accumulated,
                            timestamp: new Date().toISOString(),
                            sourceLabel: 'Gemini AI',
                          },
                        ]);
                      } else {
                        setMessages((prev) =>
                          prev.map((m) => (m.id === aiMsgId ? { ...m, text: accumulated } : m))
                        );
                      }
                    }
                    if (evt.done && accumulated.trim()) {
                      streamedFromServer = true;
                    }
                  } catch {}
                }
              }

              if (accumulated.trim()) {
                streamedFromServer = true;
                setGeminiReady(true);
                setMessages((prev) =>
                  prev.map((m) => (m.id === aiMsgId ? { ...m, text: accumulated.trim() } : m))
                );
              }
            } else {
              const jsonData = await resp.json().catch(() => null);
              if (jsonData?.success && jsonData?.replyText) {
                streamedFromServer = true;
                setGeminiReady(true);
                await animateProgressiveReply(aiMsgId, String(jsonData.replyText), undefined, 'Gemini AI');
              }
            }
          } else if (resp.status === 503 || resp.status === 404) {
            setGeminiReady(false);
          }
        } catch {
          // Fallback to local deterministic engine
        } finally {
          setStreamingMsgId(null);
          setIsTypingReply(false);
        }
      }

      if (!streamedFromServer) {
        const fallbackText = isGenericNoMatch
          ? isBn
            ? '⚠️ আপনার এই প্রশ্ন বা তথ্যের সাথে মিল রেখে অ্যাপের রেকর্ডে কোনো নির্দিষ্ট তথ্য পাওয়া যায়নি। অনুগ্রহ করে সঠিক নাম, তারিখ বা হিসাবের খাত উল্লেখ করে আবার জিজ্ঞেস করুন।'
            : '⚠️ No matching information was found in the application records for this query. Please try asking with more specific details.'
          : finalReply;

        await animateProgressiveReply(
          aiMsgId,
          fallbackText,
          undefined,
          isBn ? 'স্মার্ট অ্যাপ ইঞ্জিন' : 'Smart App Engine'
        );
      }
    } catch (err: any) {
      setStreamingMsgId(null);
      setIsTypingReply(false);
      showToast(isBn ? 'হিসাব প্রক্রিয়াকরণে ত্রুটি হয়েছে।' : 'Processing error occurred.', 'error');
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: isBn
            ? `⚠️ এই বিষয়ে অ্যাপে কোনো তথ্য পাওয়া যায়নি। সঠিক তথ্য দিয়ে আবার চেষ্টা করুন। (${err?.message || ''})`
            : `⚠️ No information found in the app for this query. (${err?.message || ''})`,
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
      setIsTypingReply(false);
      setStreamingMsgId(null);
    }
  };

  const quickSuggestions = isBn
    ? [
        'পুরো অ্যাপের সারসংক্ষেপ দেখাও',
        'বর্তমান ব্যালেন্স কত?',
        'কে কে অনলাইনে ও ব্যবহারের সময় কত?',
        'সাপোর্ট টিকেট কয়টি পেন্ডিং?',
        'এ মাসে নিট লাভ কত?',
        'ইনভেন্টরি স্টক ও নোটিশ দেখাও',
        'অ্যাপ গাইড ও ফিচার দেখাও',
        'চা ২০',
      ]
    : [
        'Full app overview',
        'What is current balance?',
        'Online users & usage minutes?',
        'Pending support tickets?',
        'Monthly net profit?',
        'Inventory stock & notices',
        'App guide & features',
        'Tea 20',
      ];

  const isAgentResponding = isSending || isTypingReply || streamingMsgId !== null;
  const isTouchMobile = isTouchMobileDevice();
  const shouldUseFallbackHeight =
    keyboardFallbackActive && isInputFocused && viewportBox.detectedKeyboardPx < 90;
  const fallbackSpacerPx =
    shouldUseFallbackHeight && viewportBox.height > 0
      ? Math.max(180, Math.round(viewportBox.height * 0.405))
      : shouldUseFallbackHeight
        ? 280
        : 0;

  if (!isOpen) return null;

  const modalContent = (
    <div
      ref={containerRef}
      style={{
        top: `${viewportBox.top}px`,
        height: viewportBox.height > 0 ? `${viewportBox.height}px` : '100dvh',
      }}
      className="fixed left-0 right-0 z-[80] flex flex-col overflow-hidden bg-[#F7F6F2] dark:bg-slate-950"
    >
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#F7F6F2]/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80 px-4 sm:px-6 lg:px-10 py-3 shrink-0">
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

            {/* AI Agent Avatar + Live Green Active Pulse Dot */}
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-md shadow-blue-600/25">
                <Bot className="w-5 h-5" />
              </div>
              <span
                title={isBn ? 'AI এজেন্ট সক্রিয়' : 'AI Agent Active'}
                className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5"
              >
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                    isAgentResponding ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-3.5 w-3.5 border-2 border-[#F7F6F2] dark:border-slate-950 ${
                    isAgentResponding ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                />
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {isBn ? 'হিসাব সহায়ক' : 'Hisab Assistant'}
                </h1>

                {/* Live Agent Status Indicator Pill */}
                {isAgentResponding ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-600/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-extrabold border border-blue-500/25">
                    <span className="flex items-center gap-0.5">
                      <span className="w-1 h-1 rounded-full bg-blue-600 dark:bg-blue-300 animate-bounce [animation-delay:0ms]" />
                      <span className="w-1 h-1 rounded-full bg-blue-600 dark:bg-blue-300 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1 h-1 rounded-full bg-blue-600 dark:bg-blue-300 animate-bounce [animation-delay:300ms]" />
                    </span>
                    <span>
                      {typingStage === 'analyzing'
                        ? isBn
                          ? 'তথ্য খুঁজছি...'
                          : 'Searching...'
                        : isBn
                          ? 'টাইপ করছে...'
                          : 'Typing...'}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold border border-emerald-500/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>{isBn ? 'সক্রিয় • AI এজেন্ট' : 'Active • AI Agent'}</span>
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                <Radio className="w-3 h-3 text-emerald-500 shrink-0" />
                <span>
                  {canWrite
                    ? isBn
                      ? 'প্রশ্ন করুন, অ্যাপ থেকে তথ্য খুঁজে উত্তর দেব'
                      : 'Ask questions, I will find data from app'
                    : isBn
                      ? 'রিড-অনলি মোড • তথ্য অনুসন্ধান'
                      : 'Read-only mode • Data queries'}
                </span>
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
                  ? 'বর্তমান AI কথোপকথনের সব মেসেজ মুছে ফেলা হবে। আপনি কি নিশ্চিত?'
                  : 'All messages in current chat will be cleared. Are you sure?',
                confirmLabel: isBn ? 'হ্যাঁ, মুছুন' : 'Clear Chat',
                cancelLabel: isBn ? 'বাতিল' : 'Cancel',
                destructive: true,
              });
              if (ok) {
                setMessages([welcomeMsg]);
                showToast(isBn ? 'চ্যাট ইতিহাস সফলভাবে মুছে ফেলা হয়েছে।' : 'Chat history cleared successfully.', 'success');
              } else {
                showToast(isBn ? 'চ্যাট মোছা বাতিল করা হয়েছে।' : 'Chat clearing cancelled.', 'info');
              }
            }}
            className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer shrink-0"
            title={isBn ? 'চ্যাট পরিষ্কার করুন' : 'Clear chat'}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Permission Hint if Read-Only */}
      {!canWrite && (
        <div className="w-full px-4 sm:px-6 lg:px-10 pt-2 shrink-0">
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isBn
                ? 'আপনি পুরো অ্যাপের সব তথ্য জানতে পারবেন, তবে নতুন এন্ট্রি লিখতে অ্যাডমিন/এন্ট্রি অনুমতি প্রয়োজন।'
                : 'You can ask questions about the whole app; entry permission is needed to record transactions.'}
            </span>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <main
        ref={mainScrollRef}
        onClick={(e) => {
          if (!isInputFocused && !keyboardFallbackActive) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a, input, textarea, [role="button"]')) return;
          dismissKeyboardAndLowerBar();
        }}
        className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 lg:px-10 py-5 pb-4"
      >
        <div className="w-full space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isCurrentlyStreamingThisMsg = streamingMsgId === msg.id;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} animate-in fade-in slide-in-from-bottom-1 duration-150`}
              >
                {!isUser && (
                  <div className="flex items-center gap-1.5 mb-1 pl-1">
                    <span className="w-4 h-4 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center">
                      <Sparkles className="w-2.5 h-2.5" />
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                      {isBn ? 'হিসাব সহায়ক AI' : 'Hisab AI'}
                    </span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isCurrentlyStreamingThisMsg ? 'bg-blue-500 animate-ping' : 'bg-emerald-500'
                      }`}
                    />
                    {isCurrentlyStreamingThisMsg && (
                      <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                        {isBn ? 'টাইপ করছে...' : 'Typing...'}
                      </span>
                    )}
                  </div>
                )}

                <div
                  className={`max-w-[90%] sm:max-w-[78%] lg:max-w-[64%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-2xs ${
                    isUser
                      ? 'bg-[#1D4ED8] text-white rounded-br-md font-medium'
                      : msg.isError
                        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800 rounded-bl-md'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-800 rounded-bl-md'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">
                    {msg.text}
                    {isCurrentlyStreamingThisMsg && (
                      <span className="inline-block w-1.5 h-4 ml-1 bg-blue-600 dark:bg-blue-400 animate-pulse align-middle rounded-xs" />
                    )}
                  </p>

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
                            showToast(isBn ? 'লেনদেন বাতিল করা হয়েছে।' : 'Transaction undone.', 'info');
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

          {/* Expressive AI Agent Typing / Searching Indicator Bubble */}
          {isSending && !streamingMsgId && (
            <div className="flex flex-col items-start animate-in fade-in slide-in-from-bottom-1 duration-150">
              <div className="flex items-center gap-1.5 mb-1 pl-1">
                <span className="w-4 h-4 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center">
                  <Bot className="w-2.5 h-2.5" />
                </span>
                <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                  {isBn ? 'হিসাব সহায়ক AI তথ্য খুঁজছে...' : 'Hisab AI is searching data...'}
                </span>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-blue-800/70 rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-3 shadow-2xs">
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-blue-600 animate-bounce [animation-delay:0ms]" />
                  <span className="w-2 h-2 rounded-full bg-indigo-500 animate-bounce [animation-delay:160ms]" />
                  <span className="w-2 h-2 rounded-full bg-violet-500 animate-bounce [animation-delay:320ms]" />
                </div>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  {isBn ? 'অ্যাপের রেকর্ড থেকে উত্তর খুঁজে বের করছি...' : 'Searching records for answer...'}
                </span>
              </div>
            </div>
          )}

          <div ref={scrollBottomRef} />
        </div>
      </main>

      {/* Bottom Input Bar */}
      <footer className="shrink-0 bg-[#F7F6F2] dark:bg-slate-950 border-t border-slate-200/80 dark:border-slate-800/90 px-3 sm:px-6 lg:px-10 pt-2 pb-2.5 sm:pt-3 sm:pb-4 shadow-xl">
        <div className="w-full max-w-5xl mx-auto space-y-2">
          {/* Quick Suggestion Pills + Keyboard Lower Pill */}
          <div className="flex items-center lg:flex-wrap gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {isTouchMobile && (isInputFocused || keyboardFallbackActive) && (
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  dismissKeyboardAndLowerBar();
                }}
                className="px-3 py-1 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-extrabold flex items-center gap-1 shrink-0 cursor-pointer shadow-xs active:scale-95 transition-transform"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span>{isBn ? 'কিবোর্ড নামান' : 'Lower bar'}</span>
              </button>
            )}
            {quickSuggestions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isAgentResponding}
                onClick={() => void sendPrompt(prompt)}
                className="px-3 py-1 rounded-full bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer transition-colors disabled:opacity-50"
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
              autoComplete="off"
              enterKeyHint="send"
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                if (mainScrollRef.current) {
                  mainScrollRef.current.scrollTop = mainScrollRef.current.scrollHeight;
                }
              }}
              onFocus={() => {
                isInputFocusedRef.current = true;
                setIsInputFocused(true);
                const activateIfNeeded = () => {
                  if (!isMountedRef.current || !isInputFocusedRef.current) return;
                  const kb = syncViewportMetrics();
                  if (isTouchMobileDevice() && kb < 90) {
                    keyboardFallbackActiveRef.current = true;
                    setKeyboardFallbackActive(true);
                  } else if (kb >= 90) {
                    keyboardFallbackActiveRef.current = false;
                    setKeyboardFallbackActive(false);
                  }
                  if (mainScrollRef.current) {
                    mainScrollRef.current.scrollTop = mainScrollRef.current.scrollHeight;
                  }
                  scrollBottomRef.current?.scrollIntoView({ block: 'end' });
                };
                activateIfNeeded();
                setTimeout(activateIfNeeded, 120);
                setTimeout(activateIfNeeded, 320);
              }}
              onBlur={() => {
                isInputFocusedRef.current = false;
                setIsInputFocused(false);
                keyboardFallbackActiveRef.current = false;
                setKeyboardFallbackActive(false);
                setTimeout(() => {
                  if (!isMountedRef.current || isInputFocusedRef.current) return;
                  syncViewportMetrics();
                }, 80);
              }}
              placeholder={
                isBn
                  ? 'প্রশ্ন করুন বা হিসাব লিখুন (যেমন: "এ মাসে আয় কত?", "চা ২০")...'
                  : 'Ask a question or write an entry...'
              }
              className="flex-1 h-11 sm:h-12 px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-base sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 shadow-2xs"
            />
            <button
              type="submit"
              disabled={isAgentResponding || !inputText.trim()}
              aria-label={isBn ? 'পাঠান' : 'Send'}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#1D4ED8] hover:bg-blue-700 text-white flex items-center justify-center shadow-md shadow-blue-600/25 active:scale-95 transition-all cursor-pointer disabled:opacity-45 shrink-0"
            >
              {isAgentResponding ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            </button>
          </form>
        </div>
      </footer>

      {/* Opaque bottom keyboard spacer: stays hidden behind open keyboard; when Back/Hide closes keyboard without OS resize event, tapping anywhere here immediately lowers the input bar */}
      {fallbackSpacerPx > 0 && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            sounds.playTap();
            dismissKeyboardAndLowerBar();
          }}
          style={{ height: `${fallbackSpacerPx}px` }}
          className="shrink-0 w-full bg-[#EFECE4] dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 flex flex-col items-center justify-center gap-2 px-4 cursor-pointer select-none active:opacity-80 transition-opacity"
        >
          <div className="w-10 h-10 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xs flex items-center justify-center text-slate-700 dark:text-slate-200">
            <ChevronDown className="w-5 h-5" />
          </div>
          <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200 text-center">
            {isBn
              ? 'কিবোর্ড বন্ধ হলে এখানে ট্যাপ করুন — ইনপুট বার নিচে নামবে'
              : 'Tap here to lower input bar'}
          </p>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
