/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Transaction, 
  AppConfig, 
  Staff, 
  SalaryPayment, 
  DashboardCardType,
  InventoryItem,
  InventoryLog,
  AppNavTab
} from './types';
import { isActualStaffAccount, isSubAdminOrAdminAccountMatch } from '../../utils/ownerDueSync';
import { Header } from './components/Header';
import { StatsCards } from './components/StatsCards';
import { DashboardOverview } from './components/DashboardOverview';
import { CardDetailModal } from './components/CardDetailModal';
import { CardDetailPage } from './components/CardDetailPage';
import { StaffSalaryManager } from './components/StaffSalaryManager';
import { SalarySlipModal } from './components/SalarySlipModal';
import { TransactionForm } from './components/TransactionForm';
import { TransactionList } from './components/TransactionList';
import { DetailModal } from './components/DetailModal';
import { MonthlyReportModal } from './components/MonthlyReportModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { AdminLoginModal } from './components/AdminLoginModal';
import { InventoryManager } from './components/InventoryManager';
import { InventoryReportPage } from './components/InventoryReportPage';
import { VisualAnalytics } from './components/VisualAnalytics';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { NewMonthModal } from './components/NewMonthModal';
import { 
  getMonthBengaliName, 
  getNextMonthKey,
  parseNumber, 
  isIncomeTransaction, 
  isExpenseTransaction,
  getTransactionMonth
} from './data/categories';
import {
  fetchNetConnectionSummary,
  fetchPrevMonthDueBillSummary,
  BillServiceSummary
} from './utils/billSyncHelper';
import { ArrowDownToLine, CheckCircle2, AlertCircle, ArrowLeft, Boxes, BarChart3, Sparkles, PlusCircle, FileSpreadsheet } from 'lucide-react';
import { StaffAccount, QuickHisabOwner, UserSession } from '../../types';
import { initialTransactions } from '../../data/initialData';
import {
  sanitizeStaffForFirestore,
  upsertSingleStaffToCloud,
  deleteSingleStaffFromCloud,
  broadcastStaffAccounts,
  syncUsersCollectionToNonStaffRefs,
  reconcileSubAdminsOutOfStaffDirectory,
  getDeletedStaffIds
} from '../../utils/staffSync';
import {
  OwnedRecordLike,
  canModifyOwnedRecord,
  getActorStamp,
  hasSubAdminPermission
} from '../../utils/permissions';
import { db, staffDb, isCloudQuotaError, safeSetDoc, safeDeleteDoc, handleFirestoreError, OperationType } from '../../utils/firebase';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { safeStorage } from '../../utils/safeStorage';
import { showToast } from '../../utils/uiFeedback';
import {
  APPEARANCE_CHANGED_EVENT,
  initAppearanceSystem,
  loadAppearanceSettings,
  resolveEffectiveDark,
  saveAndApplyAppearance
} from '../../utils/appTheme';
import { archiveToRecycleBin } from '../../utils/recycleBin';
import { getLocalYearMonth } from '../../utils/formatters';
import {
  CashReserveRecordLike,
  getCashReserveTxId,
  isCashReserveTxId,
  syncCashReserveToAyByay
} from '../../utils/cashReserveSync';
import { SheetSyncModal } from './components/SheetSyncModal';
import {
  fetchStaffFromSheet,
  isStaffSheetFirstReadActive,
  mergeStaffWithSheetPreserveAvatars,
  subscribeStaffSheetConfig
} from '../../utils/staffSheetSync';
import {
  AyByaySheetSyncConfig,
  DEFAULT_AY_BYAY_SHEET_CONFIG,
  isSheetSyncActive,
  isInventorySheetSyncActive,
  isTxSheetFirstReadActive,
  isInventorySheetFirstReadActive,
  subscribeAyByaySheetConfig,
  fetchAyByayTransactionsFromSheet,
  upsertAyByayTransactionToSheet,
  deleteAyByayTransactionInSheet,
  fetchInventoryFromSheet,
  upsertInventoryItemToSheet,
  deleteInventoryItemInSheet,
  upsertInventoryLogToSheet,
  deleteInventoryLogInSheet,
  flushPendingSheetOps,
  loadCachedSheetTransactions,
  loadSheetDeletedIds,
  loadFallbackTransactions,
  putFallbackTransaction,
  removeFallbackTransaction,
  markLocalDeletedId,
  unmarkLocalDeletedId,
  mergeAyByayTransactions,
  loadCachedSheetInvItems,
  loadCachedSheetInvLogs,
  loadDeletedInvItemIds,
  loadDeletedInvLogIds,
  loadFallbackInvItems,
  loadFallbackInvLogs,
  putFallbackInvItem,
  removeFallbackInvItem,
  putFallbackInvLog,
  removeFallbackInvLog,
  markDeletedInvItemId,
  unmarkDeletedInvItemId,
  markDeletedInvLogId,
  unmarkDeletedInvLogId,
  mergeInventoryItems,
  mergeInventoryLogs
} from '../../utils/ayByaySheetSync';

interface AyByayPortalProps {
  onExit?: () => void;
  staffAccounts?: StaffAccount[];
  onSaveStaffAccounts?: (accounts: StaffAccount[]) => void;
  quickHisabOwners?: QuickHisabOwner[];
  onOpenDriveBackup?: () => void;
  currentUser?: UserSession | null;
  onAdminLogin?: () => void;
  onAdminLogout?: () => void;
}

export function AyByayPortal({ 
  onExit,
  staffAccounts: propStaffAccounts,
  onSaveStaffAccounts: propOnSaveStaffAccounts,
  quickHisabOwners,
  onOpenDriveBackup,
  currentUser,
  onAdminLogin,
  onAdminLogout
}: AyByayPortalProps) {
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    try {
      const saved = safeStorage.getItem('isp_cache_txns') || safeStorage.getItem('protyasha_transactions');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return initialTransactions;
  });
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [salaries, setSalaries] = useState<SalaryPayment[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<InventoryLog[]>([]);

  // User Role State derived from currentUser session
  const userRole = currentUser?.role || 'visitor';
  const isAdmin = userRole === 'admin';
  const isSubAdmin = userRole === 'sub-admin';
  const isVisitor = userRole === 'visitor';


  // Internal staff accounts for company dues deduction
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>(() => {
    const deleted = getDeletedStaffIds();
    if (propStaffAccounts && propStaffAccounts.length > 0) {
      return propStaffAccounts.filter((s) => s && s.id && !deleted.has(String(s.id)));
    }
    try {
      const saved = safeStorage.getItem('protyasha_staff');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((s) => s && s.id && !deleted.has(String(s.id)));
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    if (Array.isArray(propStaffAccounts)) {
      const deleted = getDeletedStaffIds();
      setStaffAccounts(propStaffAccounts.filter((s) => s && s.id && !deleted.has(String(s.id))));
    }
  }, [propStaffAccounts]);

  // Entry creation access strictly granted to Main Admin or Sub-Admin with 'ayByay' permission.
  // Regular users, attendance-only staff, and unpermitted sub-admins are strictly read-only.
  const canCreateAyByay = isAdmin || (isSubAdmin && hasSubAdminPermission(currentUser, 'ayByay'));
  const actorStamp = getActorStamp(currentUser) || (isAdmin ? 'admin-primary' : '');

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!isSubAdmin) return;
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [isSubAdmin]);

  const getModifyState = useCallback(
    (record: OwnedRecordLike | null | undefined, atMs: number = nowMs) => {
      if (isAdmin) {
        return {
          allowed: true,
          isOwner: true,
          expired: false,
          remainingMs: Number.POSITIVE_INFINITY
        };
      }
      return canModifyOwnedRecord(record, currentUser, 'ayByay', atMs);
    },
    [isAdmin, currentUser, nowMs]
  );

  const canModifyRecord = useCallback(
    (record: OwnedRecordLike | null | undefined, atMs: number = nowMs) =>
      getModifyState(record, atMs).allowed,
    [getModifyState]
  );

  const handlePermissionDenied = useCallback(
    (customMsg?: string) => {
      if (isAdmin || isSubAdmin || userRole === 'staff') {
        setSyncToast({
          message: customMsg || 'আপনার এই মডিউলে ডেটা পরিবর্তন করার অনুমতি নেই',
          type: 'error'
        });
        return;
      }
      setIsAdminLoginModalOpen(true);
      setSyncToast({
        message: customMsg || 'নতুন এন্ট্রি করার জন্য প্রথমে এডমিন লগইন করুন',
        type: 'error'
      });
    },
    [isAdmin, isSubAdmin, userRole]
  );

  useEffect(() => {
    const handleStaffChange = (e: any) => {
      const deleted = getDeletedStaffIds();
      if (e.detail && Array.isArray(e.detail)) {
        setStaffAccounts(e.detail.filter((s: StaffAccount) => s && s.id && !deleted.has(String(s.id))));
      } else {
        try {
          const saved = safeStorage.getItem('protyasha_staff');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) {
              setStaffAccounts(parsed.filter((s: StaffAccount) => s && s.id && !deleted.has(String(s.id))));
            }
          }
        } catch {}
      }
    };
    window.addEventListener('staff-data-changed', handleStaffChange);
    return () => window.removeEventListener('staff-data-changed', handleStaffChange);
  }, []);

  const [nonStaffVersion, setNonStaffVersion] = useState(0);
  const ayCloudStaffSyncedRef = useRef(false);
  const ayLatestCloudStaffRef = useRef<StaffAccount[]>([]);
  const ayUsersRef = useRef<Array<{ id?: string; phone?: string; role?: string }>>([]);

  useEffect(() => {
    const handleNonStaffUpdated = () => setNonStaffVersion((v) => v + 1);
    window.addEventListener('non-staff-users-updated', handleNonStaffUpdated);
    let unsubUsers: (() => void) | null = null;
    try {
      unsubUsers = onSnapshot(
        collection(db, 'users'),
        (snapshot) => {
          const usersList: Array<{ id?: string; phone?: string; role?: string }> = [];
          snapshot.forEach((docSnap) => {
            const u = docSnap.data() as { id?: string; phone?: string; role?: string };
            if (u) {
              usersList.push({
                id: String(u.id || docSnap.id),
                phone: u.phone || '',
                role: u.role || ''
              });
            }
          });
          ayUsersRef.current = usersList;
          syncUsersCollectionToNonStaffRefs(usersList);
          setNonStaffVersion((v) => v + 1);
          if (ayCloudStaffSyncedRef.current && ayLatestCloudStaffRef.current.length > 0) {
            void reconcileSubAdminsOutOfStaffDirectory(usersList, ayLatestCloudStaffRef.current);
          }
        },
        () => {}
      );
    } catch {}
    return () => {
      window.removeEventListener('non-staff-users-updated', handleNonStaffUpdated);
      if (unsubUsers) unsubUsers();
    };
  }, []);

  // Real-time synchronization for Staff Accounts (Sheet-First Read Mode skips Firestore reads to preserve quota)
  useEffect(() => {
    let active = true;
    let unsubFirestore: (() => void) | null = null;
    let pollTimer: number | null = null;

    const applyStaffList = (list: StaffAccount[]) => {
      if (!active) return;
      const deleted = getDeletedStaffIds();
      const filtered = list.filter((s) => s && s.id && s.name && !deleted.has(String(s.id)));
      ayCloudStaffSyncedRef.current = true;
      ayLatestCloudStaffRef.current = filtered;
      setStaffAccounts(filtered);
      try { safeStorage.setItem('protyasha_staff', JSON.stringify(filtered)); } catch {}
    };

    const handleLocalStaffChange = (e: Event) => {
      const detail = (e as CustomEvent<StaffAccount[]>)?.detail;
      if (Array.isArray(detail)) {
        applyStaffList(detail);
      }
    };
    window.addEventListener('staff-data-changed', handleLocalStaffChange);

    const unsubCfg = subscribeStaffSheetConfig((cfg) => {
      if (unsubFirestore) {
        try { unsubFirestore(); } catch {}
        unsubFirestore = null;
      }
      if (pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }

      if (isStaffSheetFirstReadActive(cfg)) {
        // Load immediately from cache & pull from Google Sheet (0 Firestore reads!)
        const pullStaff = async () => {
          const res = await fetchStaffFromSheet(cfg);
          if (res.ok && active) {
            const merged = mergeStaffWithSheetPreserveAvatars(ayLatestCloudStaffRef.current, res.staffList);
            applyStaffList(merged);
          }
        };
        void pullStaff();
        pollTimer = window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void pullStaff();
          }
        }, 45000);
        return;
      }

      try {
        const q = collection(staffDb, 'staff');
        unsubFirestore = onSnapshot(q, (snapshot) => {
          const deleted = getDeletedStaffIds();
          const cloudStaff: StaffAccount[] = [];
          snapshot.forEach(docSnap => {
            const data = docSnap.data() as StaffAccount;
            const sid = String(data?.id || docSnap.id);
            if (data && sid && data.name && !deleted.has(sid)) {
              cloudStaff.push({
                ...data,
                id: sid,
                phone: data.phone || '',
                role: data.role || 'লাইন টেকনিশিয়ান',
                isActive: data.isActive !== false,
                transactions: Array.isArray(data.transactions) ? data.transactions : []
              });
            }
          });
          applyStaffList(cloudStaff);
          if (ayUsersRef.current.length > 0) {
            void reconcileSubAdminsOutOfStaffDirectory(ayUsersRef.current, cloudStaff);
          }
        }, (err) => {
          handleFirestoreError(err, OperationType.LIST, 'staff');
        });
      } catch (e) {
        console.warn('AyByay staff listener error:', e);
      }
    });

    return () => {
      active = false;
      window.removeEventListener('staff-data-changed', handleLocalStaffChange);
      unsubCfg();
      if (unsubFirestore) {
        try { unsubFirestore(); } catch {}
      }
      if (pollTimer) {
        window.clearInterval(pollTimer);
      }
    };
  }, []);

  // Real-time synchronization with Google Cloud Firestore for Staff Salaries
  useEffect(() => {
    try {
      const q = collection(staffDb, 'ay_byay_salaries');
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const cloudSalaries: SalaryPayment[] = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data() as SalaryPayment;
          if (data && data.id && data.staffId) {
            cloudSalaries.push(data);
          }
        });
        setSalaries(cloudSalaries);
        safeStorage.setItem('isp_cache_salaries', JSON.stringify(cloudSalaries));
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { type: 'salaries', data: cloudSalaries } }));
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ay_byay_salaries');
      });
      return () => unsubscribe();
    } catch (e) {
      console.warn('Salaries listener error:', e);
    }
  }, []);

  const autoBillIncomeRef = useRef<Record<string, Transaction>>({});
  const cloudTxRef = useRef<Transaction[]>([]);
  const sheetTxRef = useRef<Transaction[]>(loadCachedSheetTransactions());
  const sheetDeletedIdsRef = useRef<Set<string>>(loadSheetDeletedIds());
  const [hasLoadedCloudTxns, setHasLoadedCloudTxns] = useState(false);

  // Google Sheets Apps Script Dual-Sync Config (synced across all admin/sub-admin devices)
  const [sheetSyncConfig, setSheetSyncConfig] = useState<AyByaySheetSyncConfig>(DEFAULT_AY_BYAY_SHEET_CONFIG);
  const sheetSyncConfigRef = useRef<AyByaySheetSyncConfig>(DEFAULT_AY_BYAY_SHEET_CONFIG);
  const [isSheetSyncModalOpen, setIsSheetSyncModalOpen] = useState(false);

  useEffect(() => {
    sheetSyncConfigRef.current = sheetSyncConfig;
  }, [sheetSyncConfig]);

  useEffect(() => {
    return subscribeAyByaySheetConfig((cfg) => {
      sheetSyncConfigRef.current = cfg;
      setSheetSyncConfig(cfg);
    });
  }, []);

  const rebuildMergedTransactions = useCallback(() => {
    const sorted = mergeAyByayTransactions({
      cloudTx: cloudTxRef.current,
      sheetTx: sheetTxRef.current,
      deletedIds: sheetDeletedIdsRef.current,
      autoBillTx: autoBillIncomeRef.current,
      fallbackTx: loadFallbackTransactions()
    });
    setTransactions(sorted);
    try {
      safeStorage.setItem('isp_cache_txns', JSON.stringify(sorted));
      safeStorage.setItem('protyasha_transactions', JSON.stringify(sorted));
    } catch {}
    window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { type: 'transactions', data: sorted } }));
    return sorted;
  }, []);

  const cloudInvItemsRef = useRef<InventoryItem[]>([]);
  const sheetInvItemsRef = useRef<InventoryItem[]>(loadCachedSheetInvItems());
  const deletedInvItemIdsRef = useRef<Set<string>>(loadDeletedInvItemIds());
  const cloudInvLogsRef = useRef<InventoryLog[]>([]);
  const sheetInvLogsRef = useRef<InventoryLog[]>(loadCachedSheetInvLogs());
  const deletedInvLogIdsRef = useRef<Set<string>>(loadDeletedInvLogIds());

  const rebuildMergedInventoryItems = useCallback(() => {
    const merged = mergeInventoryItems({
      cloudItems: cloudInvItemsRef.current,
      sheetItems: sheetInvItemsRef.current,
      deletedIds: deletedInvItemIdsRef.current,
      fallbackItems: loadFallbackInvItems()
    });
    setInventoryItems(merged);
    try { safeStorage.setItem('isp_cache_inventory', JSON.stringify(merged)); } catch {}
    return merged;
  }, []);

  const rebuildMergedInventoryLogs = useCallback(() => {
    const merged = mergeInventoryLogs({
      cloudLogs: cloudInvLogsRef.current,
      sheetLogs: sheetInvLogsRef.current,
      deletedIds: deletedInvLogIdsRef.current,
      fallbackLogs: loadFallbackInvLogs()
    });
    setInventoryLogs(merged);
    try { safeStorage.setItem('isp_cache_inventory_logs', JSON.stringify(merged)); } catch {}
    return merged;
  }, []);

  const pullFromSheetNow = useCallback(async (cfgOverride?: AyByaySheetSyncConfig): Promise<{ ok: boolean; count?: number; invCount?: number; logCount?: number; error?: string }> => {
    const activeCfg = cfgOverride || sheetSyncConfigRef.current;
    const txOn = isSheetSyncActive(activeCfg);
    const invOn = isInventorySheetSyncActive(activeCfg);
    if (!txOn && !invOn) {
      return { ok: false, error: 'গুগল শিট সিঙ্ক চালু নেই' };
    }
    try {
      await flushPendingSheetOps(activeCfg);
      const [txRes, invRes] = await Promise.all([
        txOn ? fetchAyByayTransactionsFromSheet(activeCfg) : Promise.resolve(null),
        invOn ? fetchInventoryFromSheet(activeCfg) : Promise.resolve(null)
      ]);
      let anyOk = false;
      let txCount: number | undefined;
      let invCount: number | undefined;
      let logCount: number | undefined;
      let lastErr = '';

      if (txRes) {
        if (txRes.ok) {
          anyOk = true;
          txCount = txRes.transactions.length;
          sheetTxRef.current = txRes.transactions;
          sheetDeletedIdsRef.current = txRes.deletedIds;
          const sheetIds = new Set(txRes.transactions.map((t) => t.id));
          Object.keys(loadFallbackTransactions()).forEach((fid) => {
            if (sheetIds.has(fid)) removeFallbackTransaction(fid);
          });
          rebuildMergedTransactions();
        } else {
          lastErr = txRes.error || 'লেনদেন সিঙ্ক ব্যর্থ';
        }
      }

      if (invRes) {
        if (invRes.ok) {
          anyOk = true;
          invCount = invRes.items.length;
          logCount = invRes.logs.length;
          sheetInvItemsRef.current = invRes.items;
          sheetInvLogsRef.current = invRes.logs;
          deletedInvItemIdsRef.current = invRes.deletedItemIds;
          deletedInvLogIdsRef.current = invRes.deletedLogIds;
          const itemIds = new Set(invRes.items.map((i) => i.id));
          Object.keys(loadFallbackInvItems()).forEach((fid) => {
            if (itemIds.has(fid)) removeFallbackInvItem(fid);
          });
          const logIds = new Set(invRes.logs.map((l) => l.id));
          Object.keys(loadFallbackInvLogs()).forEach((fid) => {
            if (logIds.has(fid)) removeFallbackInvLog(fid);
          });
          rebuildMergedInventoryItems();
          rebuildMergedInventoryLogs();
        } else if (!lastErr) {
          lastErr = invRes.error || 'মালামাল স্টক সিঙ্ক ব্যর্থ';
        }
      }

      if (anyOk) return { ok: true, count: txCount, invCount, logCount };
      return { ok: false, error: lastErr || 'শিট থেকে ডেটা আনা যায়নি' };
    } catch {
      return { ok: false, error: 'সংযোগে ত্রুটি হয়েছে' };
    }
  }, [rebuildMergedTransactions, rebuildMergedInventoryItems, rebuildMergedInventoryLogs]);

  // Periodically pull & merge Google Sheet entries (transactions + inventory) and flush pending writes
  useEffect(() => {
    if (!isSheetSyncActive(sheetSyncConfig) && !isInventorySheetSyncActive(sheetSyncConfig)) return;
    void pullFromSheetNow(sheetSyncConfig);

    const handleResume = () => {
      if (navigator.onLine) {
        void pullFromSheetNow(sheetSyncConfigRef.current);
      }
    };
    window.addEventListener('online', handleResume);
    window.addEventListener('focus', handleResume);
    window.addEventListener('protyasha-realtime-sync-resume', handleResume);
    const intervalId = setInterval(() => {
      if (navigator.onLine && document.visibilityState === 'visible') {
        void pullFromSheetNow(sheetSyncConfigRef.current);
      }
    }, 60000);

    return () => {
      window.removeEventListener('online', handleResume);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('protyasha-realtime-sync-resume', handleResume);
      clearInterval(intervalId);
    };
  }, [
    sheetSyncConfig.enabled,
    sheetSyncConfig.scriptUrl,
    sheetSyncConfig.secretToken,
    sheetSyncConfig.inventoryEnabled,
    sheetSyncConfig.useSeparateInventorySheet,
    sheetSyncConfig.inventoryScriptUrl,
    sheetSyncConfig.inventorySecretToken,
    pullFromSheetNow
  ]);

  // Real-time synchronization for Ay-Byay Transactions (skips Firestore reads when Sheet-First Read mode is active)
  useEffect(() => {
    const txSheetFirst = isTxSheetFirstReadActive(sheetSyncConfig);
    if (txSheetFirst) {
      cloudTxRef.current = [];
      rebuildMergedTransactions();
      setHasLoadedCloudTxns(true);
      return;
    }
    try {
      const q = collection(staffDb, 'ay_byay_transactions');
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const cloudTx: Transaction[] = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data() as any;
          if (data && (data.id || docSnap.id) && !data.isDeleted && (!data.source || data.source === 'ay-byay')) {
            cloudTx.push({ ...data, id: data.id || docSnap.id });
          }
        });
        cloudTxRef.current = cloudTx;
        // Remove local fallback copies that have now arrived in Firestore
        const cloudIds = new Set(cloudTx.map((t) => t.id));
        Object.keys(loadFallbackTransactions()).forEach((fid) => {
          if (cloudIds.has(fid)) {
            removeFallbackTransaction(fid);
          }
        });
        rebuildMergedTransactions();
        setHasLoadedCloudTxns(true);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ay_byay_transactions');
      });
      return () => unsubscribe();
    } catch (e) {
      console.warn('Transactions listener error:', e);
    }
  }, [
    sheetSyncConfig.enabled,
    sheetSyncConfig.scriptUrl,
    sheetSyncConfig.readFromSheetOnly,
    rebuildMergedTransactions
  ]);

  // Listen for Recycle Bin restoration events from main Admin Panel
  useEffect(() => {
    const handleRestoredEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.action !== 'restored') return;
      if (detail.type === 'transactions') {
        const restoredTx = detail.restoredTx as Transaction | undefined;
        if (restoredTx && restoredTx.id) {
          unmarkLocalDeletedId(restoredTx.id);
          sheetDeletedIdsRef.current.delete(restoredTx.id);
          cloudTxRef.current = [restoredTx, ...cloudTxRef.current.filter((t) => t.id !== restoredTx.id)];
          sheetTxRef.current = [restoredTx, ...sheetTxRef.current.filter((t) => t.id !== restoredTx.id)];
          rebuildMergedTransactions();
        } else if (Array.isArray(detail.data)) {
          setTransactions(detail.data);
        }
      } else if (detail.type === 'salaries' && Array.isArray(detail.data)) {
        setSalaries(detail.data);
      } else if (detail.type === 'inventory_item' && detail.item?.id) {
        const inv = detail.item as InventoryItem;
        unmarkDeletedInvItemId(inv.id);
        deletedInvItemIdsRef.current.delete(inv.id);
        cloudInvItemsRef.current = [inv, ...cloudInvItemsRef.current.filter((i) => i.id !== inv.id)];
        sheetInvItemsRef.current = [inv, ...sheetInvItemsRef.current.filter((i) => i.id !== inv.id)];
        rebuildMergedInventoryItems();
      } else if (detail.type === 'inventory_log' && detail.log?.id) {
        const lg = detail.log as InventoryLog;
        unmarkDeletedInvLogId(lg.id);
        deletedInvLogIdsRef.current.delete(lg.id);
        cloudInvLogsRef.current = [lg, ...cloudInvLogsRef.current.filter((l) => l.id !== lg.id)];
        sheetInvLogsRef.current = [lg, ...sheetInvLogsRef.current.filter((l) => l.id !== lg.id)];
        rebuildMergedInventoryLogs();
      }
    };
    window.addEventListener('aybyay-data-changed', handleRestoredEvent);
    return () => window.removeEventListener('aybyay-data-changed', handleRestoredEvent);
  }, [rebuildMergedTransactions, rebuildMergedInventoryItems, rebuildMergedInventoryLogs]);

  // Real-time synchronization for Inventory Items (skips Firestore reads when Sheet-First Read mode is active)
  useEffect(() => {
    if (isInventorySheetFirstReadActive(sheetSyncConfig)) {
      cloudInvItemsRef.current = [];
      rebuildMergedInventoryItems();
      return;
    }
    try {
      const q = collection(staffDb, 'ay_byay_inventory');
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const items: InventoryItem[] = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data() as InventoryItem;
          if (data && (data.id || docSnap.id)) {
            items.push({ ...data, id: data.id || docSnap.id });
          }
        });
        cloudInvItemsRef.current = items;
        const cloudIds = new Set(items.map((i) => i.id));
        Object.keys(loadFallbackInvItems()).forEach((fid) => {
          if (cloudIds.has(fid)) removeFallbackInvItem(fid);
        });
        rebuildMergedInventoryItems();
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ay_byay_inventory');
      });
      return () => unsubscribe();
    } catch (e) {
      console.warn('Inventory items listener error:', e);
    }
  }, [
    sheetSyncConfig.enabled,
    sheetSyncConfig.scriptUrl,
    sheetSyncConfig.inventoryEnabled,
    sheetSyncConfig.useSeparateInventorySheet,
    sheetSyncConfig.inventoryScriptUrl,
    sheetSyncConfig.readFromSheetOnly,
    rebuildMergedInventoryItems
  ]);

  // Real-time synchronization for Inventory Movement Logs (skips Firestore reads when Sheet-First Read mode is active)
  useEffect(() => {
    if (isInventorySheetFirstReadActive(sheetSyncConfig)) {
      cloudInvLogsRef.current = [];
      rebuildMergedInventoryLogs();
      return;
    }
    try {
      const q = collection(staffDb, 'ay_byay_inventory_logs');
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const logs: InventoryLog[] = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data() as InventoryLog;
          if (data && (data.id || docSnap.id)) {
            logs.push({ ...data, id: data.id || docSnap.id });
          }
        });
        cloudInvLogsRef.current = logs;
        const cloudIds = new Set(logs.map((l) => l.id));
        Object.keys(loadFallbackInvLogs()).forEach((fid) => {
          if (cloudIds.has(fid)) removeFallbackInvLog(fid);
        });
        rebuildMergedInventoryLogs();
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ay_byay_inventory_logs');
      });
      return () => unsubscribe();
    } catch (e) {
      console.warn('Inventory logs listener error:', e);
    }
  }, [
    sheetSyncConfig.enabled,
    sheetSyncConfig.scriptUrl,
    sheetSyncConfig.inventoryEnabled,
    sheetSyncConfig.useSeparateInventorySheet,
    sheetSyncConfig.inventoryScriptUrl,
    sheetSyncConfig.readFromSheetOnly,
    rebuildMergedInventoryLogs
  ]);

  // Real-time synchronization for Ay-Byay Config & Managed Months
  useEffect(() => {
    try {
      const cfgRef = doc(staffDb, 'ay_byay_config', 'main');
      const unsubscribe = onSnapshot(cfgRef, (snap) => {
        if (snap.exists()) {
          const cloudCfg = snap.data() as Partial<AppConfig>;
          setConfig(prev => {
            const rawName = (cloudCfg.companyName ?? prev.companyName ?? '').trim();
            const normalizedName = !rawName || rawName === 'স্মার্ট ব্যবস্থাপনা' ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : rawName;
            const merged = { ...prev, ...cloudCfg, companyName: normalizedName };
            try { safeStorage.setItem('isp_admin_saved_config', JSON.stringify(merged)); } catch {}
            return merged;
          });
          if (Array.isArray(cloudCfg.managedMonths) && cloudCfg.managedMonths.length > 0) {
            setManagedMonths(prev => {
              const mergedMonths = Array.from(new Set([...(cloudCfg.managedMonths || []), ...prev]));
              try { safeStorage.setItem('isp_managed_months', JSON.stringify(mergedMonths)); } catch {}
              return mergedMonths;
            });
          }
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, 'ay_byay_config/main');
      });
      return () => unsubscribe();
    } catch (e) {
      console.warn('AyByay config listener error:', e);
    }
  }, []);

  const handleSaveStaffAccounts = (updated: StaffAccount[]) => {
    if (!canCreateAyByay) return;
    const sanitized = updated.map((s) => sanitizeStaffForFirestore(s));
    setStaffAccounts(sanitized);
    if (propOnSaveStaffAccounts) {
      propOnSaveStaffAccounts(sanitized);
    } else {
      broadcastStaffAccounts(sanitized);
      sanitized.forEach(staff => {
        safeSetDoc(doc(staffDb, 'staff', String(staff.id)), staff).catch(() => {});
      });
    }
  };

  // Unified staff roster derived directly from live Firestore staffAccounts (single source of truth across entire app)
  const effectiveStaffList = useMemo<Staff[]>(() => {
    const list: Staff[] = [];
    const seenIds = new Set<string>();

    (staffAccounts || []).forEach(acc => {
      if (!acc || !acc.id || seenIds.has(String(acc.id))) return;
      if (!isActualStaffAccount(acc)) {
        return;
      }
      seenIds.add(String(acc.id));
      let joinDate = '2026-01-01';
      if (acc.createdAt) {
        const parsed = new Date(acc.createdAt);
        if (!isNaN(parsed.getTime())) {
          joinDate = parsed.toISOString().split('T')[0];
        }
      }
      list.push({
        id: String(acc.id),
        name: acc.name,
        designation: acc.role || 'লাইন টেকনিশিয়ান',
        phone: acc.phone || '',
        joinDate,
        baseSalary: Number(acc.baseSalary) || 0,
        status: acc.isActive !== false ? 'active' : 'inactive',
        notes: acc.notes || '',
        recordedBy: acc.recordedBy,
        createdAt: acc.createdAt || new Date().toISOString()
      });
    });

    // Include any optimistic local entries not yet reflected in staffAccounts
    (staffList || []).forEach(s => {
      if (
        s &&
        s.id &&
        !seenIds.has(String(s.id)) &&
        !isSubAdminOrAdminAccountMatch({ id: s.id, phone: s.phone, role: s.designation })
      ) {
        seenIds.add(String(s.id));
        list.push(s);
      }
    });

    return list;
  }, [staffAccounts, staffList, nonStaffVersion]);

  const [config, setConfig] = useState<AppConfig>(() => {
    let localSaved: any = null;
    try {
      const raw = safeStorage.getItem('isp_admin_saved_config');
      if (raw) localSaved = JSON.parse(raw);
    } catch {}

    return {
      autoSync: false,
      lastSyncTime: null,
      syncStatus: 'connected',
      syncMessage: 'অনলাইন ক্লাউড ডেটাবেস সক্রিয় (১২ মাসের ডেটা ও হিস্টরি চিরতরে সুরক্ষিত)',
      companyName:
        localSaved?.companyName && localSaved.companyName !== 'স্মার্ট ব্যবস্থাপনা'
          ? localSaved.companyName
          : 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
      currencySymbol: '৳',
      activeMonth: localSaved?.activeMonth || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
      managedMonths: localSaved?.managedMonths || [`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`]
    };
  });

  // Route portal notifications through the global z-[260] toast host so they stay visible above every modal
  const setSyncToast = useCallback((toast: { message: string; type: 'success' | 'error' } | null) => {
    if (!toast || !toast.message) return;
    showToast(toast.message, toast.type === 'success' ? 'success' : 'error');
  }, []);

  // Dark / Light Mode State (synced with global appTheme engine)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return resolveEffectiveDark(loadAppearanceSettings().style);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const cleanup = initAppearanceSystem();
    const syncTheme = () => {
      try {
        setIsDarkMode(resolveEffectiveDark(loadAppearanceSettings().style));
      } catch {}
    };
    window.addEventListener(APPEARANCE_CHANGED_EVENT, syncTheme);
    return () => {
      cleanup();
      window.removeEventListener(APPEARANCE_CHANGED_EVENT, syncTheme);
    };
  }, []);

  // Entry Access State for New Entry - Derived from session
  const isAdminLoggedIn = canCreateAyByay;
  const [isAdminLoginModalOpen, setIsAdminLoginModalOpen] = useState<boolean>(false);

  // Current Navigation Tab
  const [activeNav, setActiveNav] = useState<AppNavTab>('dashboard');
  const [inventoryReportInitialTab, setInventoryReportInitialTab] = useState<'stock' | 'issued'>('stock');

  // Month selection for accounts & payroll (always defaults to current running month)
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  // User created / managed months
  const [managedMonths, setManagedMonths] = useState<string[]>(() => {
    try {
      const saved = safeStorage.getItem('isp_managed_months');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    const now = new Date();
    const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return [cur];
  });

  const [isNewMonthModalOpen, setIsNewMonthModalOpen] = useState(false);


  // Available months extracted from managedMonths + transaction dates
  const availableMonths = useMemo(() => {
    const set = new Set<string>(managedMonths);
    const now = new Date();
    const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    set.add(currentYM);

    (transactions || []).forEach(t => {
      if (t && t.date && t.date.length >= 7) {
        set.add(t.date.substring(0, 7));
      }
    });

    return Array.from(set).sort().reverse();
  }, [managedMonths, transactions]);

  const lastServerActiveMonthRef = useRef<string | null>(null);
  const hasUserSetMonthRef = useRef<boolean>(false);

  // Month change handler: Changes month locally for the current user's view
  const handleMonthChange = (newMonth: string) => {
    hasUserSetMonthRef.current = true;
    setSelectedMonth(newMonth);

    const updated = Array.from(new Set([newMonth, ...managedMonths]));
    setManagedMonths(updated);
    safeStorage.setItem('isp_managed_months', JSON.stringify(updated));

    setSyncToast({
      message: `📅 ${getMonthBengaliName(newMonth)} মাসের তথ্য দেখানো হচ্ছে`,
      type: 'success'
    });
  };

  const handleAddNewMonth = (monthKey: string) => {
    if (!isAdmin) {
      handlePermissionDenied('নতুন মাস শুরু করার অনুমতি শুধুমাত্র মূল অ্যাডমিনের জন্য');
      return;
    }
    const updated = Array.from(new Set([monthKey, ...managedMonths]));
    setManagedMonths(updated);
    safeStorage.setItem('isp_managed_months', JSON.stringify(updated));
    hasUserSetMonthRef.current = true;
    setSelectedMonth(monthKey);
    lastServerActiveMonthRef.current = monthKey;

    handleSaveConfig({ activeMonth: monthKey, managedMonths: updated });
    setSyncToast({
      message: `🎉 ${getMonthBengaliName(monthKey)} মাসের নতুন হিসাব সফলভাবে শুরু করা হয়েছে! ড্যাশবোর্ড ০ থেকে শুরু হয়েছে।`,
      type: 'success'
    });
  };

  // Interactive Card Detail Modal
  const [activeCardDetail, setActiveCardDetail] = useState<DashboardCardType | null>(null);
  const [isCardModalOpen, setIsCardModalOpen] = useState(false);

  // Full-page Staff Salary Detail selection
  const [selectedStaffDetailId, setSelectedStaffDetailId] = useState<string | null>(null);

  // Salary Slip Modal
  const [selectedSalarySlip, setSelectedSalarySlip] = useState<SalaryPayment | null>(null);
  const [isSalarySlipOpen, setIsSalarySlipOpen] = useState(false);

  // Transaction Modals
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [initialEditInModal, setInitialEditInModal] = useState(false);
  const [activeTypeFilter, setActiveTypeFilter] = useState<'all' | 'income' | 'expense'>('all');

  // New Transaction Form Preset
  const [formInitialType, setFormInitialType] = useState<'income' | 'expense'>('income');
  const [formInitialCategory, setFormInitialCategory] = useState<string | undefined>(undefined);

  // Monthly Report Modal
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);

  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const stateRef = useRef({
    activeNav,
    selectedStaffDetailId,
    isCardModalOpen,
    isSalarySlipOpen,
    isDetailModalOpen,
    isReportModalOpen,
    isNewMonthModalOpen,
    isMobileDrawerOpen,
    isAdminLoginModalOpen,
    isSheetSyncModalOpen
  });

  useEffect(() => {
    stateRef.current = {
      activeNav,
      selectedStaffDetailId,
      isCardModalOpen,
      isSalarySlipOpen,
      isDetailModalOpen,
      isReportModalOpen,
      isNewMonthModalOpen,
      isMobileDrawerOpen,
      isAdminLoginModalOpen,
      isSheetSyncModalOpen
    };
  }, [
    activeNav,
    selectedStaffDetailId,
    isCardModalOpen, 
    isSalarySlipOpen, 
    isDetailModalOpen, 
    isReportModalOpen, 
    isNewMonthModalOpen, 
    isMobileDrawerOpen,
    isAdminLoginModalOpen,
    isSheetSyncModalOpen
  ]);

  // Push history step when navigation or modal changes so physical back button works
  const pushHistoryStep = useCallback((stepName: string, targetNav?: AppNavTab, extraState?: Record<string, any>) => {
    try {
      const navTag = targetNav || (stepName.startsWith('nav-') ? (stepName.replace('nav-', '') as AppNavTab) : undefined);
      window.history.pushState({ 
        appStep: stepName, 
        ayByayPortal: true, 
        targetNav: navTag,
        timestamp: Date.now(),
        ...(extraState || {})
      }, '');
    } catch {
      // safe fallback in iframe environments
    }
  }, []);

  // Device back button (popstate listener)
  useEffect(() => {
    try {
      if (!window.history.state || !window.history.state.ayByayPortal) {
        window.history.replaceState({ appStep: 'portal-root', ayByayPortal: true, targetNav: 'dashboard' }, '');
      }
    } catch {
      // ignore
    }

    const handlePopState = (e: PopStateEvent) => {
      const s = stateRef.current;
      const hState = e.state || window.history.state || {};

      // 1. Close open top modals (LIFO order, except drawer)
      if (s.isSheetSyncModalOpen) {
        setIsSheetSyncModalOpen(false);
        return;
      }
      if (s.isAdminLoginModalOpen) {
        setIsAdminLoginModalOpen(false);
        return;
      }

      if (s.isNewMonthModalOpen) {
        setIsNewMonthModalOpen(false);
        return;
      }
      if (s.isSalarySlipOpen) {
        setIsSalarySlipOpen(false);
        setSelectedSalarySlip(null);
        return;
      }
      if (s.isDetailModalOpen) {
        setIsDetailModalOpen(false);
        setSelectedTransaction(null);
        return;
      }
      if (s.isCardModalOpen) {
        setIsCardModalOpen(false);
        setActiveCardDetail(null);
        return;
      }
      if (s.isReportModalOpen) {
        setIsReportModalOpen(false);
        return;
      }


      // 2. Check if popped target history state is the Mobile Drawer
      if (hState && (hState.isDrawerOpen || hState.appStep === 'mobile_drawer')) {
        setIsMobileDrawerOpen(true);
        if (hState.targetNav) setActiveNav(hState.targetNav);
        return;
      }

      // 3. If currently the Mobile Drawer is open and we pop past it
      if (s.isMobileDrawerOpen) {
        setIsMobileDrawerOpen(false);
        if (hState && hState.targetNav) {
          setActiveNav(hState.targetNav);
        } else {
          setActiveNav('dashboard');
        }
        return;
      }

      // 4. Staff salary detail full-page unwinding
      if (s.activeNav === 'staff' && s.selectedStaffDetailId) {
        if (!hState || !String(hState.appStep || '').startsWith('staff-detail-')) {
          setSelectedStaffDetailId(null);
          return;
        }
      }

      // 5. Sub-page navigation unwinding step by step
      if (hState && hState.ayByayPortal) {
        const nextTargetNav = (hState.targetNav as AppNavTab) || 'dashboard';
        if (s.activeNav !== nextTargetNav) {
          setActiveNav(nextTargetNav);
          if (nextTargetNav !== 'staff') setSelectedStaffDetailId(null);
          return;
        }
      }

      // 5. If no modals or subpages open and history popped past portal-root
      if (s.activeNav === 'dashboard' && (!hState || !hState.ayByayPortal)) {
        if (onExit) onExit();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [onExit]);

  // Navigation changer with history push
  const handleNavChange = useCallback((newNav: AppNavTab) => {
    setIsMobileDrawerOpen(false);
    if (newNav === 'new_entry' && !canCreateAyByay) {
      handlePermissionDenied('নতুন এন্ট্রি করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      if (!isAdmin && !isSubAdmin && userRole !== 'staff') {
        pushHistoryStep('admin-login');
      }
      return;
    }
    if (newNav === 'transactions') {
      setActiveTypeFilter('all');
      setSelectedMonth(getLocalYearMonth());
    }
    if (newNav !== activeNav) {
      pushHistoryStep(`nav-${newNav}`, newNav);
      setActiveNav(newNav);
      if (newNav !== 'card_detail') {
        setActiveCardDetail(null);
      }
      if (newNav !== 'staff') {
        setSelectedStaffDetailId(null);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeNav, canCreateAyByay, handlePermissionDenied, isAdmin, isSubAdmin, userRole, pushHistoryStep]);

  // Global manual Go Back function
  const handleGoBack = useCallback(() => {
    try {
      if (window.history.state && window.history.state.ayByayPortal && window.history.state.appStep !== 'portal-root') {
        window.history.back();
        return;
      }
    } catch {}

    const s = stateRef.current;
    if (s.isMobileDrawerOpen) {
      setIsMobileDrawerOpen(false);
      return;
    }
    if (s.isSheetSyncModalOpen) {
      setIsSheetSyncModalOpen(false);
      return;
    }
    if (s.isAdminLoginModalOpen) {
      setIsAdminLoginModalOpen(false);
      return;
    }

    if (s.isNewMonthModalOpen) {
      setIsNewMonthModalOpen(false);
      return;
    }
    if (s.isSalarySlipOpen) {
      setIsSalarySlipOpen(false);
      setSelectedSalarySlip(null);
      return;
    }
    if (s.isDetailModalOpen) {
      setIsDetailModalOpen(false);
      setSelectedTransaction(null);
      return;
    }
    if (s.isCardModalOpen) {
      setIsCardModalOpen(false);
      setActiveCardDetail(null);
      return;
    }
    if (s.isReportModalOpen) {
      setIsReportModalOpen(false);
      return;
    }

    if (s.activeNav === 'staff' && s.selectedStaffDetailId) {
      setSelectedStaffDetailId(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (s.activeNav !== 'dashboard') {
      setActiveNav('dashboard');
      setSelectedStaffDetailId(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // If at dashboard (base of portal), close portal
    if (onExit) onExit();
  }, [onExit]);

  // Fetch data silently from Firestore
  const fetchDataSilent = useCallback(async () => {
    // Handled by onSnapshot listeners for real-time reactivity
    console.log('[AyByay] Firestore listeners active for all collections');
  }, []);

  // Inventory Management Handlers
  const handleAddInventoryItem = async (item: Partial<InventoryItem>) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('মালামাল পরিবর্তন করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return;
    }
    const existing = item.id ? inventoryItems.find(i => i.id === item.id) : undefined;
    if (existing) {
      const mod = getModifyState(existing, Date.now());
      if (!mod.allowed) {
        setSyncToast({
          message: mod.isOwner && mod.expired
            ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই মালামাল এডিট করতে পারবেন না'
            : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা মালামাল ৩০ মিনিটের মধ্যে এডিট করতে পারবেন',
          type: 'error'
        });
        return;
      }
    }
    try {
      const nowIso = new Date().toISOString();
      const id = item.id || `INV-${Date.now()}`;
      const payload: InventoryItem = {
        id,
        name: item.name || 'মালামাল',
        category: item.category || 'other',
        unit: item.unit || 'পিস',
        currentStock: Number(item.currentStock) || 0,
        minStockAlert: Number(item.minStockAlert) || 0,
        unitCost: Number(item.unitCost) || 0,
        supplier: item.supplier,
        location: item.location,
        notes: item.notes,
        recordedBy: existing?.recordedBy || actorStamp || 'admin-primary',
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso
      };
      const activeCfg = sheetSyncConfigRef.current;
      const invSheetOn = isInventorySheetSyncActive(activeCfg);

      const [cloudRes, sheetRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_inventory', id), payload)
          .then(() => ({ ok: true as const }))
          .catch(() => ({ ok: false as const })),
        invSheetOn
          ? upsertInventoryItemToSheet(payload, activeCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);
      if (!cloudRes.ok && !sheetRes.ok) {
        setSyncToast({ message: '❌ মালামাল সংরক্ষণ ব্যর্থ হয়েছে', type: 'error' });
        return;
      }
      if (!cloudRes.ok && sheetRes.ok) putFallbackInvItem(payload);
      else unmarkDeletedInvItemId(id);
      if (cloudRes.ok) cloudInvItemsRef.current = [payload, ...cloudInvItemsRef.current.filter((i) => i.id !== id)];
      if (sheetRes.ok) sheetInvItemsRef.current = [payload, ...sheetInvItemsRef.current.filter((i) => i.id !== id)];
      rebuildMergedInventoryItems();
      setSyncToast({
        message: cloudRes.ok && sheetRes.ok
          ? '✅ মালামাল ফায়ারবেস ও গুগল শিটে সংরক্ষিত হয়েছে'
          : !cloudRes.ok && sheetRes.ok
            ? '✅ ফায়ারবেস লিমিট শেষ, তবে গুগল শিটে মালামাল সংরক্ষিত হয়েছে'
            : '✅ মালামাল সফলভাবে সংরক্ষিত হয়েছে',
        type: 'success'
      });
    } catch (err) {
      console.error('Inventory save failed', err);
      setSyncToast({ message: 'মালামাল সংরক্ষণ ব্যর্থ হয়েছে', type: 'error' });
    }
  };

  const handleDeleteInventoryItem = async (id: string) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('মালামাল ডিলিট করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return;
    }
    const existing = inventoryItems.find(i => i.id === id);
    if (existing) {
      const mod = getModifyState(existing, Date.now());
      if (!mod.allowed) {
        setSyncToast({
          message: mod.isOwner && mod.expired
            ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই মালামাল মুছতে পারবেন না'
            : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা মালামাল ৩০ মিনিটের মধ্যে মুছতে পারবেন',
          type: 'error'
        });
        return;
      }
    }
    try {
      if (existing) {
        await archiveToRecycleBin({
          entityType: 'inventory_item',
          originalId: existing.id,
          title: existing.name,
          subtitle: `${existing.category} • স্টক: ${existing.currentStock} ${existing.unit}`,
          amount: (Number(existing.unitCost) || 0) * (Number(existing.currentStock) || 0),
          deletedByUser: currentUser || null,
          recordedBy: existing.recordedBy,
          created: existing.createdAt ? Date.parse(existing.createdAt) : Date.now(),
          payload: existing as unknown as Record<string, any>
        }).catch(() => {});
      }
      const activeCfg = sheetSyncConfigRef.current;
      const invSheetOn = isInventorySheetSyncActive(activeCfg);
      const [cloudRes, sheetRes] = await Promise.all([
        safeDeleteDoc(doc(staffDb, 'ay_byay_inventory', id))
          .then(() => ({ ok: true as const }))
          .catch(() => ({ ok: false as const })),
        invSheetOn
          ? deleteInventoryItemInSheet(id, activeCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);
      if (!cloudRes.ok && !sheetRes.ok) {
        setSyncToast({ message: '❌ মালামাল ডিলিট করতে সমস্যা হয়েছে! আবার চেষ্টা করুন।', type: 'error' });
        return;
      }
      markDeletedInvItemId(id);
      deletedInvItemIdsRef.current.add(id);
      removeFallbackInvItem(id);
      cloudInvItemsRef.current = cloudInvItemsRef.current.filter((i) => i.id !== id);
      sheetInvItemsRef.current = sheetInvItemsRef.current.filter((i) => i.id !== id);
      rebuildMergedInventoryItems();
      setSyncToast({
        message: cloudRes.ok && sheetRes.ok
          ? '🗑️ মালামাল ফায়ারবেস ও গুগল শিট থেকে মুছে ফেলা হয়েছে'
          : '🗑️ মালামাল রিসাইকেল বিনে পাঠানো হয়েছে',
        type: 'success'
      });
    } catch (err) {
      console.error('Inventory delete failed', err);
      setSyncToast({ message: '❌ মালামাল ডিলিট করতে সমস্যা হয়েছে! আবার চেষ্টা করুন।', type: 'error' });
    }
  };

  const handleDeleteInventoryLog = async (id: string) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('মুভমেন্ট লগ ডিলিট করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return;
    }
    try {
      const log = inventoryLogs.find(l => l.id === id);
      if (!log) return;

      const mod = getModifyState(log, Date.now());
      if (!mod.allowed) {
        setSyncToast({
          message: mod.isOwner && mod.expired
            ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই মুভমেন্ট লগ মুছতে পারবেন না'
            : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা মুভমেন্ট লগ ৩০ মিনিটের মধ্যে মুছতে পারবেন',
          type: 'error'
        });
        return;
      }

      await archiveToRecycleBin({
        entityType: 'inventory_log',
        originalId: log.id,
        title: log.itemName || 'স্টক মুভমেন্ট লগ',
        subtitle: `${log.type} • পরিমাণ: ${log.quantity} • ${log.recipientOrSource || ''}`,
        amount: Number(log.totalCost) || undefined,
        deletedByUser: currentUser || null,
        recordedBy: log.recordedBy,
        created: log.createdAt ? Date.parse(log.createdAt) : Date.now(),
        payload: log as unknown as Record<string, any>
      }).catch(() => {});

      const activeCfg = sheetSyncConfigRef.current;
      const invSheetOn = isInventorySheetSyncActive(activeCfg);
      
      // Revert stock (preserve original item createdAt and recordedBy)
      const item = inventoryItems.find(i => i.id === log.itemId);
      if (item) {
        const newStock = (log.type === 'in' || log.type === 'return') 
          ? Math.max(0, item.currentStock - log.quantity) 
          : item.currentStock + log.quantity;
        const revertedItem: InventoryItem = {
          ...item,
          currentStock: newStock,
          updatedAt: new Date().toISOString()
        };
        const [ic, is] = await Promise.all([
          safeSetDoc(doc(staffDb, 'ay_byay_inventory', item.id), revertedItem).then(() => true).catch(() => false),
          invSheetOn ? upsertInventoryItemToSheet(revertedItem, activeCfg).then((r) => r.ok).catch(() => false) : Promise.resolve(false)
        ]);
        if (!ic && is) putFallbackInvItem(revertedItem);
        if (ic) cloudInvItemsRef.current = [revertedItem, ...cloudInvItemsRef.current.filter((i) => i.id !== item.id)];
        if (is) sheetInvItemsRef.current = [revertedItem, ...sheetInvItemsRef.current.filter((i) => i.id !== item.id)];
        rebuildMergedInventoryItems();
      }

      const [cloudDel, sheetDel] = await Promise.all([
        safeDeleteDoc(doc(staffDb, 'ay_byay_inventory_logs', id)).then(() => true).catch(() => false),
        invSheetOn ? deleteInventoryLogInSheet(id, activeCfg).then((r) => r.ok).catch(() => false) : Promise.resolve(false)
      ]);
      if (!cloudDel && !sheetDel) {
        setSyncToast({ message: '❌ মুভমেন্ট লগ ডিলিট করতে সমস্যা হয়েছে! আবার চেষ্টা করুন।', type: 'error' });
        return;
      }
      markDeletedInvLogId(id);
      deletedInvLogIdsRef.current.add(id);
      removeFallbackInvLog(id);
      cloudInvLogsRef.current = cloudInvLogsRef.current.filter((l) => l.id !== id);
      sheetInvLogsRef.current = sheetInvLogsRef.current.filter((l) => l.id !== id);
      rebuildMergedInventoryLogs();
      setSyncToast({
        message: cloudDel && sheetDel
          ? '🗑️ মুভমেন্ট লগ ফায়ারবেস ও গুগল শিট থেকে মুছে ফেলা হয়েছে'
          : '🗑️ মুভমেন্ট লগ রিসাইকেল বিনে পাঠানো হয়েছে',
        type: 'success'
      });
    } catch (err) {
      console.error('Delete log failed', err);
      setSyncToast({ message: '❌ মুভমেন্ট লগ ডিলিট করতে সমস্যা হয়েছে! আবার চেষ্টা করুন।', type: 'error' });
    }
  };

  const handleLogMovement = async (logData: {
    itemId: string;
    type: 'in' | 'out' | 'return' | 'damaged';
    quantity: number;
    date: string;
    recipientOrSource: string;
    costPerUnit?: number;
    addToExpense?: boolean;
    expenseCategory?: string;
    paymentMethod?: string;
    note?: string;
  }) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('স্টক মুভমেন্ট রেকর্ড করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return;
    }
    try {
      const item = inventoryItems.find(i => i.id === logData.itemId);
      if (!item) return;

      const nowIso = new Date().toISOString();
      const logId = `LOG-${Date.now()}`;
      const newLog: InventoryLog = {
        ...logData,
        id: logId,
        itemName: item.name,
        totalCost: (logData.costPerUnit || item.unitCost) * logData.quantity,
        recordedBy: actorStamp || 'admin-primary',
        createdAt: nowIso
      };

      // Adjust item stock (preserve item ownership & creation timestamp)
      const newStock = (logData.type === 'in' || logData.type === 'return')
        ? item.currentStock + logData.quantity
        : Math.max(0, item.currentStock - logData.quantity);

      const updatedItem: InventoryItem = {
        ...item,
        currentStock: newStock,
        updatedAt: nowIso
      };

      const activeCfg = sheetSyncConfigRef.current;
      const invSheetOn = isInventorySheetSyncActive(activeCfg);

      const [cloudItemOk, cloudLogOk, sheetItemRes, sheetLogRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_inventory', item.id), updatedItem).then(() => true).catch(() => false),
        safeSetDoc(doc(staffDb, 'ay_byay_inventory_logs', logId), newLog).then(() => true).catch(() => false),
        invSheetOn ? upsertInventoryItemToSheet(updatedItem, activeCfg) : Promise.resolve({ ok: false, skipped: true as const }),
        invSheetOn ? upsertInventoryLogToSheet(newLog, activeCfg) : Promise.resolve({ ok: false, skipped: true as const })
      ]);

      if (!cloudLogOk && !sheetLogRes.ok) {
        setSyncToast({ message: '❌ স্টক মুভমেন্ট রেকর্ড করতে সমস্যা হয়েছে', type: 'error' });
        return;
      }

      if (!cloudItemOk && sheetItemRes.ok) putFallbackInvItem(updatedItem);
      if (!cloudLogOk && sheetLogRes.ok) putFallbackInvLog(newLog);
      if (cloudItemOk) cloudInvItemsRef.current = [updatedItem, ...cloudInvItemsRef.current.filter((i) => i.id !== item.id)];
      if (sheetItemRes.ok) sheetInvItemsRef.current = [updatedItem, ...sheetInvItemsRef.current.filter((i) => i.id !== item.id)];
      if (cloudLogOk) cloudInvLogsRef.current = [newLog, ...cloudInvLogsRef.current.filter((l) => l.id !== logId)];
      if (sheetLogRes.ok) sheetInvLogsRef.current = [newLog, ...sheetInvLogsRef.current.filter((l) => l.id !== logId)];
      rebuildMergedInventoryItems();
      rebuildMergedInventoryLogs();

      setSyncToast({
        message: cloudLogOk && sheetLogRes.ok
          ? '✅ স্টক রেকর্ড ফায়ারবেস ও গুগল শিটে সংরক্ষিত হয়েছে'
          : !cloudLogOk && sheetLogRes.ok
            ? '✅ ফায়ারবেস লিমিট শেষ, তবে গুগল শিটে স্টক রেকর্ড সংরক্ষিত হয়েছে'
            : '✅ স্টক রেকর্ড সফলভাবে সংরক্ষিত হয়েছে',
        type: 'success'
      });
    } catch (err) {
      console.error('Movement log error', err);
      setSyncToast({ message: 'স্টক মুভমেন্ট রেকর্ড করতে সমস্যা হয়েছে', type: 'error' });
    }
  };

  // Fetch initial data: transactions, config, staff, salaries
  const fetchData = useCallback(async () => {
    try {
      setIsLoading(true);
      // Load local database FIRST so app UI populates instantly on mobile!
      await fetchDataSilent();

      // Background sync pull removed
    } catch (err) {
      console.warn('Initial load notice:', err);
    } finally {
      setIsLoading(false);
    }
  }, [fetchDataSilent, config.activeMonth]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Filter transactions by selected month for month-specific metrics safely
  const monthTransactions = useMemo(() => {
    if (!Array.isArray(transactions)) return [];
    return transactions.filter(t => {
      if (!t || typeof t.date !== 'string') return false;
      return getTransactionMonth(t.date) === selectedMonth;
    });
  }, [transactions, selectedMonth]);

  const transactionsRef = useRef<Transaction[]>(transactions);
  useEffect(() => {
    transactionsRef.current = transactions;
  }, [transactions]);

  const salariesRef = useRef<SalaryPayment[]>(salaries);
  useEffect(() => {
    salariesRef.current = salaries;
  }, [salaries]);

  // Real-time auto-sync of Bill Manager Pro income ('নেট সংযোগ' current month & 'বকেয়া বিল' previous month)
  useEffect(() => {
    let isCancelled = false;

    const getDismissedMap = (): Record<string, number> => {
      try {
        const raw = safeStorage.getItem('ay_byay_dismissed_auto_tx');
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    };

    const setDismissedMap = (map: Record<string, number>) => {
      try {
        safeStorage.setItem('ay_byay_dismissed_auto_tx', JSON.stringify(map));
      } catch {}
    };

    const upsertAutoIncomeTx = async (
      txId: string,
      summary: BillServiceSummary | null,
      category: string,
      descriptionTitle: string
    ) => {
      if (!summary || isCancelled) return;
      const existing = transactionsRef.current.find(t => t.id === txId);
      const dismissedMap = getDismissedMap();

      if (dismissedMap[txId] !== undefined) {
        if (dismissedMap[txId] === summary.totalPay) {
          return;
        }
        delete dismissedMap[txId];
        setDismissedMap(dismissedMap);
      }

      if (summary.totalPay <= 0 && !existing) {
        return;
      }

      const expectedDescription = `${descriptionTitle} (${summary.bnMonth} - ${summary.count} জন গ্রাহক)`;
      const expectedNote = `বিল ম্যানেজার প্রো থেকে রিয়েল-টাইম অটো আপডেট • মাস: ${summary.bnMonth} • মোট আদায়: ৳${summary.totalPay} • বকেয়া: ৳${summary.totalDue}`;
      const nowLocal = new Date();
      const nowYM = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}`;
      const nowYMD = `${nowYM}-${String(nowLocal.getDate()).padStart(2, '0')}`;
      const defaultDate = selectedMonth === nowYM
        ? nowYMD
        : `${selectedMonth}-01`;
      const txDate = existing?.date && getTransactionMonth(existing.date) === selectedMonth
        ? existing.date
        : defaultDate;

      if (
        existing &&
        Math.round(Number(existing.amount) || 0) === summary.totalPay &&
        existing.note === expectedNote &&
        existing.description === expectedDescription &&
        getTransactionMonth(existing.date) === selectedMonth
      ) {
        return;
      }

      const payload: Transaction = {
        id: txId,
        type: 'income',
        description: expectedDescription,
        category,
        amount: summary.totalPay,
        date: txDate,
        paymentMethod: existing?.paymentMethod || 'নগদ (Cash)',
        note: expectedNote,
        source: 'ay-byay',
        recordedBy: existing?.recordedBy || 'system-bill-sync',
        createdAt: existing?.createdAt || new Date().toISOString()
      };

      autoBillIncomeRef.current[txId] = payload;

      setTransactions(prev => {
        const filtered = prev.filter(t => t.id !== txId);
        const updated = [payload, ...filtered].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        try { safeStorage.setItem('isp_cache_txns', JSON.stringify(updated)); } catch {}
        return updated;
      });

      if (isAdmin) {
        void safeSetDoc(doc(staffDb, 'ay_byay_transactions', txId), payload).catch(() => {});
        if (isSheetSyncActive(sheetSyncConfigRef.current)) {
          void upsertAyByayTransactionToSheet(payload, sheetSyncConfigRef.current).catch(() => {});
        }
      }
    };

    const runSync = async (forceFresh = false) => {
      try {
        const [netConnSummary, prevDueSummary] = await Promise.all([
          fetchNetConnectionSummary(selectedMonth, forceFresh),
          fetchPrevMonthDueBillSummary(selectedMonth, forceFresh)
        ]);
        if (isCancelled) return;
        await upsertAutoIncomeTx(
          `tx-bill-net-conn-${selectedMonth}`,
          netConnSummary,
          'নেট সংযোগ',
          'নতুন নেট সংযোগ বিল আদায়'
        );
        await upsertAutoIncomeTx(
          `tx-bill-due-prev-${selectedMonth}`,
          prevDueSummary,
          'বকেয়া বিল',
          'আগের মাসের বকেয়া বিল আদায়'
        );
      } catch (err) {
        console.warn('[AyByay] Bill Manager auto-income sync skipped:', err);
      }
    };

    void runSync(true);

    const handleBillUpdate = () => { void runSync(false); };
    const handleOnline = () => { void runSync(true); };
    window.addEventListener('bill-manager-data-updated', handleBillUpdate);
    window.addEventListener('online', handleOnline);
    window.addEventListener('protyasha-realtime-sync-resume', handleOnline);
    const intervalId = setInterval(() => {
      if (navigator.onLine) void runSync(true);
    }, 90000);

    return () => {
      isCancelled = true;
      window.removeEventListener('bill-manager-data-updated', handleBillUpdate);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('protyasha-realtime-sync-resume', handleOnline);
      clearInterval(intervalId);
    };
  }, [selectedMonth, isAdmin]);

  // Real-time sync of Quick Hisab Admin Cash Reserves into next month Ay-Byay Income
  const lastReserveSyncSigRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!isAdmin || !hasLoadedCloudTxns) return;
    let isCancelled = false;

    const unsub = onSnapshot(
      doc(db, 'settings', 'quick_hisab_summary'),
      async (snap) => {
        if (!snap.exists() || isCancelled) return;
        const data = snap.data();
        const reserves = data?.monthlyCashReserves as Record<string, CashReserveRecordLike> | undefined;
        if (!reserves || typeof reserves !== 'object') return;

        for (const [sourceMonth, entry] of Object.entries(reserves)) {
          if (isCancelled || !/^\d{4}-\d{2}$/.test(sourceMonth)) continue;
          const amt = Math.max(0, Math.round(Number(entry?.amount) || 0));
          const txId = getCashReserveTxId(sourceMonth);
          const existing = transactionsRef.current.find(t => t.id === txId) || null;
          const sig = `${amt}|${entry?.updatedAt || ''}|${existing ? Math.round(Number(existing.amount) || 0) : 'none'}`;
          if (lastReserveSyncSigRef.current[sourceMonth] === sig) continue;
          lastReserveSyncSigRef.current[sourceMonth] = sig;

          const nextMonth = getNextMonthKey(sourceMonth);
          const needsSync =
            amt > 0
              ? !existing ||
                Math.round(Number(existing.amount) || 0) !== amt ||
                getTransactionMonth(existing.date) !== nextMonth
              : Boolean(existing);

          if (!needsSync) continue;

          try {
            const res = await syncCashReserveToAyByay({
              sourceMonthKey: sourceMonth,
              entry: { ...entry, amount: amt },
              existingTx: existing,
              actorGmail: currentUser?.gmail || null,
              clearDismissed: false
            });
            if (isCancelled) return;

            if (res.action === 'upserted' && res.transaction) {
              const syncedTx = res.transaction;
              setTransactions(prev => {
                const filtered = prev.filter(t => t.id !== txId);
                return [syncedTx, ...filtered].sort((a, b) =>
                  (b.createdAt || '').localeCompare(a.createdAt || '')
                );
              });
              setManagedMonths(prev =>
                prev.includes(nextMonth) ? prev : Array.from(new Set([nextMonth, ...prev]))
              );
            } else if (res.action === 'deleted') {
              setTransactions(prev => prev.filter(t => t.id !== txId));
            }
          } catch (err) {
            console.warn('[AyByay] Quick Hisab cash reserve sync skipped:', err);
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/quick_hisab_summary');
      }
    );

    return () => {
      isCancelled = true;
      unsub();
    };
  }, [isAdmin, hasLoadedCloudTxns, currentUser?.gmail]);

  // Compute live dashboard metrics for selected month
  const stats = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    let incomeCount = 0;
    let expenseCount = 0;

    monthTransactions.forEach((t) => {
      if (!t) return;
      const amt = parseNumber(t.amount);
      if (isIncomeTransaction(t)) {
        totalIncome += amt;
        incomeCount++;
      } else {
        totalExpense += amt;
        expenseCount++;
      }
    });

    const netProfit = totalIncome - totalExpense;

    // Staff paid salaries for this month (full gross salary budget expense)
    const monthSal = (salaries || []).filter(s => s && s.month === selectedMonth && s.paymentStatus === 'paid');
    const paidSalaries = monthSal.reduce((acc, s) => acc + (Number(s?.baseSalary) || 0) + (Number(s?.bonusOrAllowance) || 0), 0);

    // Bandwidth & Operations expenses
    const bandwidthCategories = [
      'ব্যান্ডউইথ/আপস্ট্রিম বিল',
      'বিদ্যুৎ বিল',
      'অফিস ভাড়া',
      'অপটিক্যাল ফাইবার ও কেবল',
      'ONU/OLT/Router ক্রয়',
      'স্প্লিটার, জয়েন্ট বক্স ও অন্যান্য যন্ত্রাংশ',
      'কেবল মেরামত ও রক্ষণাবেক্ষণ'
    ];

    const totalBandwidthOps = monthTransactions
      .filter(t => {
        if (!t || !isExpenseTransaction(t)) return false;
        const cat = String(t.category || '');
        return (
          bandwidthCategories.includes(cat) ||
          cat.includes('ব্যান্ডউইথ') ||
          cat.includes('বিদ্যুৎ') ||
          cat.includes('কেবল') ||
          cat.includes('ফাইবার')
        );
      })
      .reduce((acc, t) => acc + parseNumber(t.amount), 0);

    const activeStaffCount = (effectiveStaffList || []).filter(s => s && s.status === 'active').length;

    return {
      totalIncome,
      totalExpense,
      netProfit,
      paidSalaries,
      totalBandwidthOps,
      incomeCount,
      expenseCount,
      staffCount: activeStaffCount
    };
  }, [monthTransactions, salaries, effectiveStaffList, selectedMonth]);

  // Interactive Card Click Handler (Opens Full Page Card Detail View strictly for current month)
  const handleCardClick = (type: DashboardCardType) => {
    setSelectedMonth(getLocalYearMonth());
    setActiveCardDetail(type);
    handleNavChange('card_detail');
    pushHistoryStep(`card-${type}`);
  };

  // Open New Transaction Form from anywhere
  const handleOpenNewTransaction = (type?: 'income' | 'expense', category?: string) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('নতুন এন্ট্রি করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return;
    }
    setFormInitialType(type || 'income');
    setFormInitialCategory(category);
    handleNavChange('new_entry');
  };

  // Open Salary Slip Modal
  const handleViewSalarySlip = (sal: SalaryPayment) => {
    setSelectedSalarySlip(sal);
    setIsSalarySlipOpen(true);
    pushHistoryStep('salary-slip');
  };

  // Open Report Modal / Page
  const handleOpenReportModal = () => {
    setIsMobileDrawerOpen(false);
    handleNavChange('report');
  };



  // Add new transaction (dual-save to Firebase Firestore + Google Sheet with same ID)
  const handleAddTransaction = async (data: {
    type: 'income' | 'expense';
    description: string;
    category: string;
    amount: number;
    date: string;
    paymentMethod: string;
    note?: string;
  }) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('নতুন লেনদেন সংযোজন করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    setIsSubmitting(true);
    try {
      const newId = `TXN-${Date.now()}`;
      const payload: Transaction = {
        ...data,
        id: newId,
        recordedBy: actorStamp || 'admin-primary',
        recordedByGmail: currentUser?.gmail || undefined,
        source: 'ay-byay',
        createdAt: new Date().toISOString()
      };

      const activeSheetCfg = sheetSyncConfigRef.current;
      const sheetActive = isSheetSyncActive(activeSheetCfg);

      const [cloudRes, sheetRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_transactions', newId), payload)
          .then(() => ({ ok: true as const, err: null as unknown }))
          .catch((err) => ({ ok: false as const, err })),
        sheetActive
          ? upsertAyByayTransactionToSheet(payload, activeSheetCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);

      if (!cloudRes.ok && !sheetRes.ok) {
        console.error('Error adding transaction:', cloudRes.err);
        const errCode = String((cloudRes.err as any)?.code || '').toLowerCase();
        setSyncToast({
          message: isCloudQuotaError(cloudRes.err)
            ? '❌ ফায়ারবেস দৈনিক কোটা শেষ! গুগল শিট ডুয়াল-সিঙ্ক চালু করলে শিটে সেভ চালু থাকবে।'
            : errCode === 'permission-denied'
              ? '❌ সার্ভার পার্মিশন সমস্যার কারণে লেনদেন সংরক্ষণ ব্যর্থ হয়েছে!'
              : '❌ লেনদেন সংরক্ষণ ব্যর্থ হয়েছে! ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।',
          type: 'error'
        });
        return false;
      }

      // If Firebase failed (e.g. quota exhausted) but Sheet succeeded, store in local fallback so merged UI stays instant
      if (!cloudRes.ok && sheetRes.ok) {
        putFallbackTransaction(payload);
      } else {
        unmarkLocalDeletedId(newId);
      }
      if (sheetRes.ok) {
        sheetTxRef.current = [payload, ...sheetTxRef.current.filter((t) => t.id !== newId)];
      }
      if (cloudRes.ok) {
        cloudTxRef.current = [payload, ...cloudTxRef.current.filter((t) => t.id !== newId)];
      }
      rebuildMergedTransactions();

      const amountBn = Number(data.amount).toLocaleString('bn-BD');
      const kindBn = data.type === 'income' ? 'আয়' : 'ব্যয়';
      if (cloudRes.ok && sheetRes.ok) {
        setSyncToast({
          message: `✅ নতুন ${kindBn} (৳${amountBn}) ফায়ারবেস ও গুগল শিটে সফলভাবে যুক্ত হয়েছে!`,
          type: 'success'
        });
      } else if (!cloudRes.ok && sheetRes.ok) {
        setSyncToast({
          message: `✅ ফায়ারবেস লিমিট শেষ, তবে গুগল শিটে নতুন ${kindBn} (৳${amountBn}) সফলভাবে সেভ হয়েছে!`,
          type: 'success'
        });
      } else if (cloudRes.ok && sheetActive && !sheetRes.ok) {
        setSyncToast({
          message: `✅ নতুন ${kindBn} (৳${amountBn}) ফায়ারবেসে সেভ হয়েছে (গুগল শিট পেন্ডিং সিঙ্কে রাখা হলো)।`,
          type: 'success'
        });
      } else {
        setSyncToast({
          message: `✅ নতুন ${kindBn} (৳${amountBn}) সফলভাবে যুক্ত হয়েছে!`,
          type: 'success'
        });
      }
      handleNavChange('dashboard');
      return true;
    } catch (err) {
      console.error('Error adding transaction:', err);
      setSyncToast({
        message: '❌ লেনদেন সংরক্ষণ ব্যর্থ হয়েছে! ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।',
        type: 'error'
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  // Update existing transaction (dual-update same ID in Firebase + Google Sheet)
  const handleUpdateTransaction = async (id: string, updatedData: Partial<Transaction>) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('লেনদেন এডিট করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }

    try {
      const existing = transactions.find(t => t.id === id);
      if (!existing) return false;

      const mod = getModifyState(existing, Date.now());
      if (!mod.allowed) {
        setSyncToast({
          message: mod.isOwner && mod.expired
            ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই লেনদেন এডিট করতে পারবেন না'
            : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা লেনদেন ৩০ মিনিটের মধ্যে এডিট করতে পারবেন',
          type: 'error'
        });
        return false;
      }

      const updated: Transaction = {
        ...existing,
        ...updatedData,
        id: existing.id,
        recordedBy: existing.recordedBy,
        recordedByGmail: existing.recordedByGmail,
        source: existing.source,
        createdAt: existing.createdAt
      };

      const activeSheetCfg = sheetSyncConfigRef.current;
      const sheetActive = isSheetSyncActive(activeSheetCfg);

      const [cloudRes, sheetRes] = await Promise.all([
        safeSetDoc(doc(staffDb, 'ay_byay_transactions', id), updated)
          .then(() => ({ ok: true as const }))
          .catch(() => ({ ok: false as const })),
        sheetActive
          ? upsertAyByayTransactionToSheet(updated, activeSheetCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);

      if (!cloudRes.ok && !sheetRes.ok) {
        setSyncToast({ message: '❌ এডিটে ত্রুটি হয়েছে! ইন্টারনেট ও সীমা যাচাই করুন।', type: 'error' });
        return false;
      }

      if (!cloudRes.ok && sheetRes.ok) {
        putFallbackTransaction(updated);
      }
      if (sheetRes.ok) {
        sheetTxRef.current = [updated, ...sheetTxRef.current.filter((t) => t.id !== id)];
      }
      if (cloudRes.ok) {
        cloudTxRef.current = [updated, ...cloudTxRef.current.filter((t) => t.id !== id)];
      }
      rebuildMergedTransactions();

      setSyncToast({
        message: cloudRes.ok && sheetRes.ok
          ? '✅ লেনদেনটি ফায়ারবেস ও গুগল শিটে আপডেট হয়েছে!'
          : !cloudRes.ok && sheetRes.ok
            ? '✅ ফায়ারবেস লিমিট শেষ, তবে গুগল শিটে আপডেট হয়েছে!'
            : '✅ লেনদেনের তথ্য সফলভাবে আপডেট হয়েছে!',
        type: 'success'
      });
      return true;
    } catch (err) {
      console.error('Error updating transaction:', err);
      setSyncToast({ message: '❌ এডিটে ত্রুটি হয়েছে', type: 'error' });
      return false;
    }
  };

  // Delete transaction (dual-delete across Firebase + Google Sheet with tombstone)
  const handleDeleteTransaction = async (id: string) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('লেনদেন ডিলিট করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    try {
      const targetTx = transactionsRef.current.find(t => t.id === id);
      const mod = getModifyState(targetTx, Date.now());
      if (!targetTx || !mod.allowed) {
        setSyncToast({
          message: mod.isOwner && mod.expired
            ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই লেনদেন ডিলিট করতে পারবেন না'
            : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা লেনদেন ৩০ মিনিটের মধ্যে ডিলিট করতে পারবেন',
          type: 'error'
        });
        return false;
      }

      // Archive to Recycle Bin before removing (best-effort so quota exhaustion doesn't block Sheet delete)
      await archiveToRecycleBin({
        entityType: 'ay_byay_tx',
        originalId: targetTx.id,
        title: targetTx.description || targetTx.category || 'আয়-ব্যয় লেনদেন',
        subtitle: `${targetTx.category || ''} • ${targetTx.date} • ${targetTx.paymentMethod || 'নগদ'}`,
        amount: Number(targetTx.amount) || 0,
        deletedByUser: currentUser || null,
        recordedBy: targetTx.recordedBy,
        created: targetTx.createdAt ? Date.parse(targetTx.createdAt) : Date.now(),
        payload: targetTx as unknown as Record<string, any>
      }).catch(() => {});

      if ((id.startsWith('tx-bill-') || isCashReserveTxId(id)) && targetTx) {
        try {
          const dismissedRaw = safeStorage.getItem('ay_byay_dismissed_auto_tx');
          const dismissedMap = dismissedRaw ? JSON.parse(dismissedRaw) : {};
          dismissedMap[id] = Math.round(Number(targetTx.amount) || 0);
          safeStorage.setItem('ay_byay_dismissed_auto_tx', JSON.stringify(dismissedMap));
        } catch {}
      }

      const activeSheetCfg = sheetSyncConfigRef.current;
      const sheetActive = isSheetSyncActive(activeSheetCfg);

      const [cloudRes, sheetRes] = await Promise.all([
        safeDeleteDoc(doc(staffDb, 'ay_byay_transactions', id))
          .then(() => ({ ok: true as const }))
          .catch(() => ({ ok: false as const })),
        sheetActive
          ? deleteAyByayTransactionInSheet(id, activeSheetCfg)
          : Promise.resolve({ ok: false, skipped: true as const })
      ]);

      if (!cloudRes.ok && !sheetRes.ok) {
        setSyncToast({ message: '❌ ডিলিট করার সময় ত্রুটি ঘটেছে', type: 'error' });
        return false;
      }

      markLocalDeletedId(id);
      sheetDeletedIdsRef.current.add(id);
      removeFallbackTransaction(id);
      cloudTxRef.current = cloudTxRef.current.filter((t) => t.id !== id);
      sheetTxRef.current = sheetTxRef.current.filter((t) => t.id !== id);
      rebuildMergedTransactions();

      if (selectedTransaction?.id === id) {
        setIsDetailModalOpen(false);
        setSelectedTransaction(null);
      }
      setSyncToast({
        message: cloudRes.ok && sheetRes.ok
          ? '🗑️ লেনদেনটি ফায়ারবেস ও গুগল শিট থেকে মুছে ফেলা হয়েছে!'
          : !cloudRes.ok && sheetRes.ok
            ? '🗑️ লেনদেনটি গুগল শিট থেকে মুছে ফেলা হয়েছে!'
            : '🗑️ লেনদেনটি রিসাইকেল বিনে পাঠানো হয়েছে!',
        type: 'success'
      });
      return true;
    } catch (err) {
      console.error('Error deleting transaction:', err);
      setSyncToast({ message: '❌ ডিলিট করার সময় ত্রুটি ঘটেছে', type: 'error' });
      return false;
    }
  };

  // STAFF MANAGEMENT HANDLERS (Unified Firestore 'staff' collection + instant app-wide sync)
  const handleAddStaff = async (data: Omit<Staff, 'id' | 'createdAt'>) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('নতুন স্টাফ যোগ করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    try {
      const newStaffId = `stf-${Date.now()}`;
      const nowIso = new Date().toISOString();

      const { updatedList } = await upsertSingleStaffToCloud(
        {
          id: newStaffId,
          name: data.name,
          phone: data.phone || '',
          role: data.designation || 'লাইন টেকনিশিয়ান',
          baseSalary: Number(data.baseSalary) || 0,
          notes: data.notes || '',
          totalDue: 0,
          totalCollected: 0,
          remainingDue: 0,
          transactions: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          isActive: data.status !== 'inactive',
          recordedBy: actorStamp || 'admin-primary'
        },
        staffAccounts
      );

      setStaffAccounts(updatedList);
      setSyncToast({ message: `কর্মী "${data.name}" ক্লাউডে সফলভাবে সংরক্ষিত হয়েছে`, type: 'success' });
      return true;
    } catch (err) {
      console.error('Error adding staff:', err);
      setSyncToast({ message: '❌ কর্মী যোগ করতে ব্যর্থ হয়েছে! আবার চেষ্টা করুন।', type: 'error' });
      return false;
    }
  };

  const handleUpdateStaff = async (id: string, data: Partial<Staff>) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('স্টাফ তথ্য পরিবর্তন করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    const existingAcc = staffAccounts.find(a => String(a.id) === String(id));
    const targetRecord: OwnedRecordLike | undefined = existingAcc || staffList.find(s => String(s.id) === String(id));
    const mod = getModifyState(targetRecord, Date.now());
    if (!mod.allowed) {
      setSyncToast({
        message: mod.isOwner && mod.expired
          ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই কর্মীর তথ্য এডিট করতে পারবেন না'
          : 'আপনি শুধুমাত্র নিজের যোগ করা কর্মীর তথ্য ৩০ মিনিটের মধ্যে এডিট করতে পারবেন',
        type: 'error'
      });
      return false;
    }

    try {
      const { updatedList } = await upsertSingleStaffToCloud(
        {
          ...(existingAcc || {
            id,
            totalDue: 0,
            totalCollected: 0,
            remainingDue: 0,
            transactions: [],
            createdAt: new Date().toISOString()
          }),
          id,
          name: data.name !== undefined ? data.name : existingAcc?.name || 'স্টাফ',
          phone: data.phone !== undefined ? data.phone : existingAcc?.phone || '',
          role: data.designation !== undefined ? data.designation : existingAcc?.role || 'লাইন টেকনিশিয়ান',
          baseSalary:
            data.baseSalary !== undefined
              ? Number(data.baseSalary) || 0
              : existingAcc?.baseSalary || 0,
          notes: data.notes !== undefined ? data.notes : existingAcc?.notes || '',
          isActive:
            data.status !== undefined
              ? data.status === 'active'
              : existingAcc?.isActive !== false,
          recordedBy: existingAcc?.recordedBy || actorStamp || 'admin-primary',
          createdAt: existingAcc?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        },
        staffAccounts
      );

      setStaffAccounts(updatedList);
      setStaffList(prev => prev.filter(s => String(s.id) !== String(id)));

      setSyncToast({ message: 'স্টাফ তথ্য ক্লাউডে সফলভাবে আপডেট হয়েছে', type: 'success' });
      return true;
    } catch (err) {
      console.error('Error updating staff:', err);
      setSyncToast({ message: '❌ কর্মীর তথ্য আপডেট করতে ব্যর্থ হয়েছে!', type: 'error' });
      return false;
    }
  };

  const handleDeleteStaff = async (id: string) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('স্টাফ ডিলিট করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    const targetRecord: OwnedRecordLike | undefined =
      staffAccounts.find(a => String(a.id) === String(id)) ||
      staffList.find(s => String(s.id) === String(id));
    const mod = getModifyState(targetRecord, Date.now());
    if (!mod.allowed) {
      setSyncToast({
        message: mod.isOwner && mod.expired
          ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই কর্মীকে মুছতে পারবেন না'
          : 'আপনি শুধুমাত্র নিজের যোগ করা কর্মীকে ৩০ মিনিটের মধ্যে মুছতে পারবেন',
        type: 'error'
      });
      return false;
    }

    try {
      const staffAccObj = staffAccounts.find(a => String(a.id) === String(id));
      const staffObj = staffList.find(s => String(s.id) === String(id));
      const archivePayload = staffAccObj || (staffObj ? {
        id: staffObj.id,
        name: staffObj.name,
        phone: staffObj.phone || '',
        role: staffObj.designation || 'লাইন টেকনিশিয়ান',
        baseSalary: staffObj.baseSalary || 0,
        notes: staffObj.notes || '',
        totalDue: 0,
        totalCollected: 0,
        remainingDue: 0,
        transactions: [],
        createdAt: staffObj.createdAt,
        isActive: staffObj.status !== 'inactive',
        recordedBy: staffObj.recordedBy
      } : { id });

      await archiveToRecycleBin({
        entityType: 'staff',
        originalId: String(id),
        title: (archivePayload as any).name || 'স্টাফ প্রোফাইল',
        subtitle: `${(archivePayload as any).role || 'স্টাফ'}${(archivePayload as any).phone ? ` • ${(archivePayload as any).phone}` : ''}`,
        amount: Number((archivePayload as any).remainingDue) || undefined,
        deletedByUser: currentUser || null,
        recordedBy: targetRecord?.recordedBy,
        created: targetRecord?.createdAt ? Date.parse(String(targetRecord.createdAt)) : Date.now(),
        payload: archivePayload as unknown as Record<string, any>
      });

      const updatedList = await deleteSingleStaffFromCloud(id, staffAccounts);
      setStaffAccounts(updatedList);
      setStaffList(prev => prev.filter(s => String(s.id) !== String(id)));

      setSyncToast({ message: 'স্টাফ রিসাইকেল বিনে পাঠানো হয়েছে', type: 'success' });
      return true;
    } catch (err) {
      console.error('Error deleting staff:', err);
      setSyncToast({ message: '❌ কর্মী ডিলিট করতে ব্যর্থ হয়েছে!', type: 'error' });
      return false;
    }
  };

  // SALARY DISBURSAL HANDLER (Google Cloud Firestore staff-collection-db + Company Dues auto-settlement)
  const handleDisburseSalary = async (data: {
    staffId: string;
    month: string;
    baseSalary: number;
    bonusOrAllowance: number;
    deductionOrAdvance: number;
    paymentStatus: 'paid' | 'pending';
    paymentDate?: string;
    paymentMethod?: string;
    voucherNumber?: string;
    note?: string;
  }) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('বেতন প্রদান করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    try {
      const recordId = `sal-${data.staffId}-${data.month}`;
      const existingSalary = salariesRef.current.find(
        s => s.id === recordId || (s.staffId === data.staffId && s.month === data.month)
      );
      if (existingSalary) {
        const mod = getModifyState(existingSalary, Date.now());
        if (!mod.allowed) {
          setSyncToast({
            message: mod.isOwner && mod.expired
              ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই বেতন রেকর্ড পরিবর্তন করতে পারবেন না'
              : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা বেতন রেকর্ড ৩০ মিনিটের মধ্যে পরিবর্তন করতে পারবেন',
            type: 'error'
          });
          return false;
        }
      }

      const staffMember = effectiveStaffList.find(s => s.id === data.staffId);
      const baseSalaryNum = Math.max(0, Number(data.baseSalary) || 0);
      const bonusNum = Math.max(0, Number(data.bonusOrAllowance) || 0);
      const requestedDeduction = Math.max(0, Number(data.deductionOrAdvance) || 0);

      // Full salary enters expense ledger even if dues were deducted
      const grossSalary = baseSalaryNum + bonusNum;
      const appliedDeduction = Math.min(grossSalary, requestedDeduction);
      const netSalary = Math.max(0, grossSalary - appliedDeduction);

      const payDate = data.paymentDate || new Date().toISOString().split('T')[0];
      const voucher = data.voucherNumber || `VCH-SAL-${Date.now().toString().slice(-4)}`;

      const record: SalaryPayment = {
        id: recordId,
        staffId: data.staffId,
        staffName: staffMember?.name || 'স্টাফ',
        staffDesignation: staffMember?.designation || 'কর্মচারী',
        month: data.month,
        baseSalary: baseSalaryNum,
        bonusOrAllowance: bonusNum,
        deductionOrAdvance: appliedDeduction,
        netSalary,
        paymentStatus: data.paymentStatus,
        paymentDate: payDate,
        paymentMethod: data.paymentMethod || 'নগদ (Cash)',
        voucherNumber: voucher,
        note: data.note || '',
        recordedBy: existingSalary?.recordedBy || actorStamp || 'admin-primary',
        recordedByGmail: existingSalary ? existingSalary.recordedByGmail : (currentUser?.gmail || undefined),
        createdAt: existingSalary?.createdAt || new Date().toISOString()
      };

      // 1. Permanently save salary record to Google Cloud Firestore staffDb collection 'staff_salaries'
      await safeSetDoc(doc(staffDb, 'staff_salaries', record.id), record).catch(err => {
        handleFirestoreError(err, OperationType.WRITE, `staff_salaries/${record.id}`);
      });

      // 2. Update local salaries state and localStorage cache
      setSalaries(prev => {
        const idx = prev.findIndex(s => s.staffId === data.staffId && s.month === data.month);
        if (idx !== -1) {
          const copy = [...prev];
          copy[idx] = record;
          return copy;
        }
        return [record, ...prev];
      });
      try {
        const updated = [...salariesRef.current.filter(s => !(s.staffId === data.staffId && s.month === data.month)), record];
        safeStorage.setItem('isp_cache_salaries', JSON.stringify(updated));
      } catch {}

      // 3. Settle company dues in "স্টাফ কালেকশন ও কোম্পানি পাওনা" (and compute any remaining due for next month rollover)
      const cleanPhone = (p: string) => (p || '').replace(/[^0-9]/g, '');
      const targetPhone = cleanPhone(staffMember?.phone || '');
      const matchedAcc = staffAccounts.find(a =>
        a.id === data.staffId ||
        (targetPhone.length >= 10 && cleanPhone(a.phone) === targetPhone) ||
        (a.name && staffMember?.name && a.name.trim().toLowerCase() === staffMember.name.trim().toLowerCase())
      );

      let remainingCompanyDueAfter = matchedAcc?.remainingDue || 0;

      if (appliedDeduction > 0 && matchedAcc) {
        const monthTag = `বেতন থেকে কোম্পানি পাওনা কর্তন (${getMonthBengaliName(data.month)})`;
        const cleanedOldTxs = (matchedAcc.transactions || []).filter(
          t => !(t.type === 'collection' && t.note?.includes(monthTag))
        );
        const totalDueBefore = cleanedOldTxs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
        const totalCollBefore = cleanedOldTxs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
        const remBeforeThisSalary = Math.max(0, totalDueBefore - totalCollBefore);

        const settleAmount = Math.min(appliedDeduction, remBeforeThisSalary);
        if (settleAmount > 0) {
          const collectionTx = {
            id: `stx-sal-${Date.now()}`,
            staffId: matchedAcc.id,
            type: 'collection' as const,
            amount: settleAmount,
            date: payDate,
            time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }),
            customerName: `${record.staffName} (${record.staffDesignation})`,
            note: `${monthTag} - ভাউচার: ${voucher}`,
            recordedBy: 'পে-রোল সিস্টেম',
            created: Date.now()
          };

          const newTxs = [...cleanedOldTxs, collectionTx];
          const newTotalDue = newTxs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
          const newTotalCollected = newTxs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
          const newRemaining = Math.max(0, newTotalDue - newTotalCollected);
          remainingCompanyDueAfter = newRemaining;

          const updatedAccount: StaffAccount = {
            ...matchedAcc,
            totalDue: newTotalDue,
            totalCollected: newTotalCollected,
            remainingDue: newRemaining,
            transactions: newTxs
          };

          safeSetDoc(doc(staffDb, 'staff', matchedAcc.id), updatedAccount).catch(() => {});
          const updatedAccounts = staffAccounts.map(a => a.id === matchedAcc.id ? updatedAccount : a);
          handleSaveStaffAccounts(updatedAccounts);
        } else {
          remainingCompanyDueAfter = remBeforeThisSalary;
        }
      }

      // 4. Auto-rollover excess deduction or unpaid remaining company due into next month
      const excessRequested = Math.max(0, requestedDeduction - appliedDeduction);
      const carryForwardAmount = Math.max(
        excessRequested,
        appliedDeduction > 0 || requestedDeduction > 0 ? remainingCompanyDueAfter : 0
      );
      let nextMonthCarried: string | null = null;

      if (carryForwardAmount > 0 && data.paymentStatus === 'paid') {
        const nextMonth = getNextMonthKey(data.month);
        const nextSalId = `sal-${data.staffId}-${nextMonth}`;
        const existingNextSal = salariesRef.current.find(s => s.id === nextSalId || (s.staffId === data.staffId && s.month === nextMonth));
        if (!existingNextSal || (existingNextSal.paymentStatus !== 'paid' && canModifyRecord(existingNextSal, Date.now()))) {
          const nextBase = staffMember?.baseSalary || baseSalaryNum;
          const nextRecord: SalaryPayment = {
            id: nextSalId,
            staffId: data.staffId,
            staffName: record.staffName,
            staffDesignation: record.staffDesignation,
            month: nextMonth,
            baseSalary: nextBase,
            bonusOrAllowance: 0,
            deductionOrAdvance: carryForwardAmount,
            netSalary: Math.max(0, nextBase - carryForwardAmount),
            paymentStatus: 'pending',
            paymentDate: '',
            paymentMethod: record.paymentMethod,
            voucherNumber: `CF-${nextMonth.replace('-', '')}-${Date.now().toString().slice(-4)}`,
            note: `পূর্ববর্তী (${getMonthBengaliName(data.month)}) মাসের বেতন থেকে অবশিষ্ট কোম্পানি পাওনা স্বয়ংক্রিয় স্থানান্তর: ৳${carryForwardAmount}`,
            recordedBy: existingNextSal?.recordedBy || actorStamp || 'admin-primary',
            createdAt: existingNextSal?.createdAt || new Date().toISOString()
          };

          await safeSetDoc(doc(staffDb, 'staff_salaries', nextSalId), nextRecord).catch(() => {});
          await safeSetDoc(doc(staffDb, 'ay_byay_salaries', nextSalId), nextRecord).catch(() => {});

          setSalaries(prev => {
            const filtered = prev.filter(s => s.id !== nextSalId && !(s.staffId === data.staffId && s.month === nextMonth));
            const nextArr = [nextRecord, ...filtered];
            try { safeStorage.setItem('isp_cache_salaries', JSON.stringify(nextArr)); } catch {}
            return nextArr;
          });

          if (!managedMonths.includes(nextMonth)) {
            const nextMonthsList = Array.from(new Set([nextMonth, ...managedMonths]));
            setManagedMonths(nextMonthsList);
            safeStorage.setItem('isp_managed_months', JSON.stringify(nextMonthsList));
            if (isAdmin) {
              handleSaveConfig({ managedMonths: nextMonthsList });
            }
          }
          nextMonthCarried = nextMonth;
        }
      }

      // 5. Save directly to Firestore ay_byay_salaries
      await safeSetDoc(doc(staffDb, 'ay_byay_salaries', record.id), record);

      // 6. Create/update corresponding Expense transaction in Ay-Byay Firestore with FULL gross salary
      if (data.paymentStatus === 'paid') {
        const txnId = `tx-sal-${record.id}`;
        const salaryExpenseTx: Transaction = {
          id: txnId,
          type: 'expense',
          description: `স্টাফ বেতন: ${record.staffName} (${record.staffDesignation})`,
          category: 'বেতন (Salary)',
          amount: grossSalary,
          date: payDate,
          paymentMethod: record.paymentMethod,
          note: `${getMonthBengaliName(data.month)} মাসের পূর্ণ বেতন খরচ এন্ট্রি: ৳${grossSalary} (মূল: ৳${baseSalaryNum}, বোনাস: ৳${bonusNum}, কর্তন: ৳${appliedDeduction}, নিট হাতে প্রদান: ৳${netSalary})${nextMonthCarried ? ` • পরের মাস (${getMonthBengaliName(nextMonthCarried)})-এ স্থানান্তর: ৳${carryForwardAmount}` : ''}। ভাউচার: ${voucher}`,
          source: 'ay-byay',
          createdAt: record.createdAt,
          recordedBy: record.recordedBy
        };
        await safeSetDoc(doc(staffDb, 'ay_byay_transactions', txnId), salaryExpenseTx).catch(() => {});
        if (isSheetSyncActive(sheetSyncConfigRef.current)) {
          void upsertAyByayTransactionToSheet(salaryExpenseTx, sheetSyncConfigRef.current).catch(() => {});
        }
        cloudTxRef.current = [salaryExpenseTx, ...cloudTxRef.current.filter((t) => t.id !== txnId)];
        rebuildMergedTransactions();
      }

      try {
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'salary_disbursed', record } }));
      } catch {}

      setSyncToast({
        message: nextMonthCarried
          ? `✓ ${record.staffName} এর পূর্ণ বেতন ৳${grossSalary} ব্যয়ে এন্ট্রি হয়েছে ও অবশিষ্ট ৳${carryForwardAmount} ${getMonthBengaliName(nextMonthCarried)} মাসে স্থানান্তর হয়েছে`
          : `✓ ${record.staffName} এর পূর্ণ বেতন ৳${grossSalary} ব্যয়ে সফলভাবে সংরক্ষিত হয়েছে`,
        type: 'success'
      });
      return true;
    } catch (err) {
      console.error('Error disbursing salary:', err);
      setSyncToast({ message: 'বেতন সংরক্ষণে সমস্যা হয়েছে', type: 'error' });
      return false;
    }
  };

  const handleDeleteSalary = async (id: string) => {
    if (!canCreateAyByay) {
      handlePermissionDenied('বেতন রেকর্ড ডিলিট করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই');
      return false;
    }
    try {
      const salRecord = salaries.find(s => s.id === id);
      const mod = getModifyState(salRecord, Date.now());
      if (!salRecord || !mod.allowed) {
        setSyncToast({
          message: mod.isOwner && mod.expired
            ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই বেতন রেকর্ড ডিলিট করতে পারবেন না'
            : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা বেতন রেকর্ড ৩০ মিনিটের মধ্যে ডিলিট করতে পারবেন',
          type: 'error'
        });
        return false;
      }

      await archiveToRecycleBin({
        entityType: 'salary',
        originalId: salRecord.id,
        title: `${salRecord.staffName} (${getMonthBengaliName(salRecord.month)})`,
        subtitle: `বেতন • ${salRecord.paymentMethod || 'নগদ'} • ${salRecord.paymentStatus === 'paid' ? 'পরিশোধিত' : 'বকেয়া'}`,
        amount: (Number(salRecord.baseSalary) || 0) + (Number(salRecord.bonusOrAllowance) || 0),
        deletedByUser: currentUser || null,
        recordedBy: salRecord.recordedBy,
        created: salRecord.createdAt ? Date.parse(salRecord.createdAt) : Date.now(),
        payload: salRecord as unknown as Record<string, any>
      });

      // 1. Delete directly from Google Cloud Firestore staffDb collections
      await safeDeleteDoc(doc(staffDb, 'ay_byay_salaries', id)).catch(err => {
        handleFirestoreError(err, OperationType.DELETE, `ay_byay_salaries/${id}`);
      });
      safeDeleteDoc(doc(staffDb, 'staff_salaries', id)).catch(() => {});

      // 2. Remove linked expense transaction from Ay-Byay Firestore & Google Sheet
      const linkedTxId = `tx-sal-${id}`;
      await safeDeleteDoc(doc(staffDb, 'ay_byay_transactions', linkedTxId)).catch(() => {});
      if (isSheetSyncActive(sheetSyncConfigRef.current)) {
        void deleteAyByayTransactionInSheet(linkedTxId, sheetSyncConfigRef.current).catch(() => {});
      }
      markLocalDeletedId(linkedTxId);
      sheetDeletedIdsRef.current.add(linkedTxId);
      cloudTxRef.current = cloudTxRef.current.filter((t) => t.id !== linkedTxId);
      sheetTxRef.current = sheetTxRef.current.filter((t) => t.id !== linkedTxId);

      // 2b. Clean up auto-carried next-month pending record if created from this salary
      let removedCarryId: string | null = null;
      if (salRecord) {
        const nextMonth = getNextMonthKey(salRecord.month);
        const candidateCarryId = `sal-${salRecord.staffId}-${nextMonth}`;
        const carrySal = salaries.find(s => s.id === candidateCarryId);
        if (
          carrySal &&
          carrySal.paymentStatus === 'pending' &&
          (carrySal.note || '').includes(`পূর্ববর্তী (${getMonthBengaliName(salRecord.month)})`)
        ) {
          removedCarryId = candidateCarryId;
          safeDeleteDoc(doc(staffDb, 'ay_byay_salaries', candidateCarryId)).catch(() => {});
          safeDeleteDoc(doc(staffDb, 'staff_salaries', candidateCarryId)).catch(() => {});
        }
      }

      // 3. Revert company due collection in "স্টাফ কালেকশন ও কোম্পানি পাওনা" if deduction was applied
      if (salRecord && (salRecord.deductionOrAdvance || 0) > 0) {
        const cleanPhone = (p: string) => (p || '').replace(/[^0-9]/g, '');
        const staffObj = effectiveStaffList.find(s => s.id === salRecord.staffId);
        const targetPhone = cleanPhone(staffObj?.phone || '');
        const matchedAcc = staffAccounts.find(a => 
          a.id === salRecord.staffId || 
          (targetPhone.length >= 10 && cleanPhone(a.phone) === targetPhone) ||
          (a.name && salRecord.staffName && a.name.trim().toLowerCase() === salRecord.staffName.trim().toLowerCase())
        );

        if (matchedAcc && matchedAcc.transactions) {
          const revertTarget = matchedAcc.transactions.find(t => 
            t.type === 'collection' && 
            t.note?.includes(getMonthBengaliName(salRecord.month)) &&
            t.note?.includes('বেতন থেকে কোম্পানি পাওনা কর্তন')
          );
          if (revertTarget) {
            const filteredTxs = matchedAcc.transactions.filter(t => t.id !== revertTarget.id);
            const newTotalDue = filteredTxs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
            const newTotalCollected = filteredTxs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
            const newRemaining = Math.max(0, newTotalDue - newTotalCollected);

            const updatedAccount: StaffAccount = {
              ...matchedAcc,
              totalDue: newTotalDue,
              totalCollected: newTotalCollected,
              remainingDue: newRemaining,
              transactions: filteredTxs
            };

            safeSetDoc(doc(staffDb, 'staff', matchedAcc.id), updatedAccount).catch(() => {});
            const updatedAccounts = staffAccounts.map(a => a.id === matchedAcc.id ? updatedAccount : a);
            handleSaveStaffAccounts(updatedAccounts);
          }
        }
      }

      // Update local state and caches immediately
      setSalaries(prev => {
        const updated = prev.filter(s => s.id !== id && (!removedCarryId || s.id !== removedCarryId));
        safeStorage.setItem('isp_cache_salaries', JSON.stringify(updated));
        return updated;
      });

      setTransactions(prev => {
        const updated = prev.filter(t => t.id !== linkedTxId);
        safeStorage.setItem('isp_cache_txns', JSON.stringify(updated));
        return updated;
      });

      try {
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'salary_deleted', id } }));
      } catch {}

      setSyncToast({ message: 'বেতন রেকর্ড ক্লাউড ডাটাবেজ থেকে মুছে ফেলা হয়েছে', type: 'success' });
      return true;
    } catch (err) {
      console.error('Error deleting salary record:', err);
      setSyncToast({ message: 'ডিলিট করতে সমস্যা হয়েছে', type: 'error' });
      return false;
    }
  };

  // Save Config to Firestore (Main Admin only)
  const handleSaveConfig = async (newConfig: Partial<AppConfig>) => {
    if (!isAdmin) return false;
    try {
      const merged = { ...config, ...newConfig };
      safeStorage.setItem('isp_admin_saved_config', JSON.stringify(merged));
      
      // Save to Firestore staffDb
      await safeSetDoc(doc(staffDb, 'ay_byay_config', 'main'), merged);
      
      setConfig(merged);
      return true;
    } catch (err) {
      console.error('Error saving config:', err);
      setSyncToast({ message: '❌ সেটিংস সংরক্ষণ ব্যর্থ হয়েছে! আবার চেষ্টা করুন।', type: 'error' });
      return false;
    }
  };

  // Force push removed


  // Auto-sync removed


  // Force pull removed
  const handleForcePull = async () => {
    await fetchDataSilent();
    setSyncToast({ message: '✅ তথ্য সফলভাবে রিফ্রেশ হয়েছে', type: 'success' });
    return { success: true, message: 'রিফ্রেশ সম্পন্ন হয়েছে' };
  };

  // Export CSV (Browser-side implementation)
  const handleExportCsv = () => {
    try {
      const activeTxns = transactions.filter(t => getTransactionMonth(t.date || '') === selectedMonth);
      if (activeTxns.length === 0) {
        setSyncToast({ message: 'এই মাসে কোনো লেনদেন নেই!', type: 'error' });
        return;
      }

      const headers = ['Date', 'Description', 'Category', 'Type', 'Amount', 'Method', 'Note'];
      const rows = activeTxns.map(t => [
        t.date || '',
        t.description || '',
        t.category || '',
        t.type === 'income' ? 'Income' : 'Expense',
        t.amount || 0,
        t.paymentMethod || 'Cash',
        t.note || ''
      ]);

      const csvContent = [
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n');

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', `AyByay_Report_${selectedMonth}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setSyncToast({ message: `✅ ${getMonthBengaliName(selectedMonth)} মাসের CSV রিপোর্ট ডাউনলোড হয়েছে`, type: 'success' });
    } catch (e) {
      console.error('CSV Export error:', e);
      setSyncToast({ message: '❌ এক্সপোর্ট করতে সমস্যা হয়েছে', type: 'error' });
    }
  };

  return (
    <main className={`aybyay-portal-root min-h-screen w-full ${isDarkMode ? 'bg-slate-950 text-slate-100 dark' : 'bg-[#f0f4fa] text-slate-900'} py-3 sm:py-5 px-3 sm:px-6 lg:px-8 font-sans pb-28 sm:pb-12 transition-colors`}>
      {/* Offline Status Indicator for PWA */}
      <OfflineIndicator />

      {/* Notifications are rendered centrally by GlobalFeedbackHost (z-[260]) */}

      {/* Top Header with Branding & Navigation Tabs */}
      <Header
        config={config}
        activeNav={activeNav}
        onNavChange={handleNavChange}
        onOpenReportModal={handleOpenReportModal}
        onExportCsv={handleExportCsv}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
        isAdminLoggedIn={isAdmin}
        canCreateEntry={canCreateAyByay}
        isSubAdmin={isSubAdmin}
        onOpenAdminLogin={() => {
          setIsAdminLoginModalOpen(true);
          pushHistoryStep('admin-login');
        }}
        onAdminLogout={() => {
          if (onAdminLogout) onAdminLogout();
          setSyncToast({
            message: isSubAdmin ? 'সাব-অ্যাডমিন লগআউট সফল হয়েছে' : 'এডমিন লগআউট সফল হয়েছে',
            type: 'success'
          });
        }}
        onOpenNewMonthModal={() => {
          if (!isAdmin) {
            handlePermissionDenied('নতুন মাস শুরু করার অনুমতি শুধুমাত্র মূল অ্যাডমিনের জন্য');
            return;
          }
          setIsNewMonthModalOpen(true);
          pushHistoryStep('new-month');
        }}
        onExit={onExit}
        onOpenDriveBackup={onOpenDriveBackup}
        onOpenSheetSync={() => {
          setIsSheetSyncModalOpen(true);
          pushHistoryStep('sheet-sync');
        }}
        isSheetSyncActive={isSheetSyncActive(sheetSyncConfig)}
      />

      {/* Restricted Access Notice Modal */}
      <AdminLoginModal
        isOpen={isAdminLoginModalOpen}
        onClose={() => setIsAdminLoginModalOpen(false)}
        onOpenMainLogin={() => {
          if (onAdminLogin) onAdminLogin();
        }}
      />

      {/* VIEW 1: DASHBOARD VIEW (NO TRANSACTION LIST AT BOTTOM!) */}
      {activeNav === 'dashboard' && (
        <div className="space-y-4 sm:space-y-5 animate-in fade-in duration-200">
          {/* Online Cloud Database Status Banner */}
          <div className="hidden md:flex bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-indigo-500/10 dark:from-emerald-950/40 dark:via-teal-950/40 dark:to-indigo-950/40 border border-emerald-300/80 dark:border-emerald-800/80 rounded-2xl p-3 sm:px-4 flex-col sm:flex-row items-center justify-between gap-3 text-xs shadow-2xs">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
              <span className="flex h-2.5 w-2.5 relative shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              <span>
                <strong className="text-emerald-950 dark:text-emerald-300 font-bold">অনলাইন ক্লাউড ডেটাবেস সক্রিয়:</strong> আপনার আয়-ব্যয় ও মালামাল স্টকের সমস্ত ডেটা রিয়েল-টাইম নিরাপদ ও সংরক্ষণ করা হচ্ছে।
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  setIsSheetSyncModalOpen(true);
                  pushHistoryStep('sheet-sync');
                }}
                title="গুগল শিট ডুয়াল-সিঙ্ক সেটিংস"
                className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded-xl font-bold flex items-center gap-1.5 transition shadow-2xs active:scale-95 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isSheetSyncActive(sheetSyncConfig) ? 'শিট সিঙ্ক চালু' : 'গুগল শিট যুক্ত করুন'}</span>
              </button>
              <button
                onClick={() => {
                  if (isSheetSyncActive(sheetSyncConfig)) {
                    void pullFromSheetNow().then((r) => {
                      if (r.ok) {
                        setSyncToast({ message: `✅ ফায়ারবেস ও গুগল শিট রিফ্রেশ হয়েছে (${r.count ?? 0} টি শিট রেকর্ড)`, type: 'success' });
                      } else {
                        setSyncToast({ message: `⚠️ শিট রিফ্রেশ হয়নি: ${r.error || 'সংযোগ যাচাই করুন'}`, type: 'error' });
                      }
                    });
                  } else {
                    void fetchDataSilent();
                    setSyncToast({ message: '✅ ডেটা রিফ্রেশ হয়েছে', type: 'success' });
                  }
                }}
                title="তথ্য রিফ্রেশ করুন"
                className="px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded-xl font-bold flex items-center gap-1.5 transition shadow-2xs active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>ডেটা রিফ্রেশ</span>
              </button>
            </div>
          </div>

          {/* 5 Interactive Colorful KPI Cards (2 per line on mobile: grid-cols-2 lg:grid-cols-4) */}
          <StatsCards
            totalIncome={stats.totalIncome}
            totalExpense={stats.totalExpense}
            netProfit={stats.netProfit}
            paidSalaries={stats.paidSalaries}
            totalBandwidthOps={stats.totalBandwidthOps}
            incomeCount={stats.incomeCount}
            expenseCount={stats.expenseCount}
            staffCount={stats.staffCount}
            onCardClick={handleCardClick}
            onNavigateToLedger={() => {
              setSelectedMonth(getLocalYearMonth());
              handleNavChange('transactions');
              setActiveTypeFilter('all');
            }}
            currencySymbol={config.currencySymbol}
          />

          {/* 
            ANIMATED ENTRY FORM TRIGGER ON DASHBOARD:
            "নতুন লেনদেন এন্ট্রি ফরম দেখাবে না লেখা এনিমেশন হবে চাপ দিলে ফর্ম আসবে , ডেটা হারাবে না"
          */}
          <TransactionForm
            onAddTransaction={handleAddTransaction}
            isSubmitting={isSubmitting}
            selectedMonth={selectedMonth}
            initialType={formInitialType}
            initialCategory={formInitialCategory}
            isOpenInitially={false}
            isAdminLoggedIn={canCreateAyByay}
            onRequireLogin={() => handlePermissionDenied('নতুন এন্ট্রি করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই')}
          />

          {/* ISP Revenue/Expense Stream Analysis & Quick Actions (NO TRANSACTION LIST!) */}
          <DashboardOverview
            transactions={transactions}
            salaries={salaries}
            staffList={effectiveStaffList}
            selectedMonth={selectedMonth}
            onMonthChange={handleMonthChange}
            onOpenCardDetail={handleCardClick}
            onOpenNewTransaction={handleOpenNewTransaction}
            onNavigateToStaff={() => handleNavChange('staff')}
            onNavigateToLedger={() => handleNavChange('transactions')}
            config={config}
            availableMonths={availableMonths}
            isAdminLoggedIn={canCreateAyByay}
          />

          {/* Dedicated Internet & Cable Network Business Shortcuts & PWA Banner */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 pt-1">
            {/* 1. Inventory & Equipment Hub Card */}
            <div 
              onClick={() => handleNavChange('inventory')}
              className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-emerald-300 dark:hover:border-emerald-700 transition cursor-pointer flex items-center justify-between group"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Boxes className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      ক্যাবল ও মালামাল স্টক (Inventory)
                    </h3>
                    {inventoryItems.some(i => i.currentStock <= i.minStockAlert) && (
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {inventoryItems.length} টি আইটেম • ড্রপ ক্যাবল, ONU, রাউটার ও স্প্লিটার ট্র্যাকিং
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 shrink-0">
                স্টক দেখুন →
              </span>
            </div>

            {/* 2. Visual Analytics Hub Card */}
            <div 
              onClick={() => handleNavChange('analytics')}
              className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-cyan-300 dark:hover:border-cyan-700 transition cursor-pointer flex items-center justify-between group"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-50 dark:bg-cyan-950/60 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <BarChart3 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    চার্ট ও গ্রাফিক্যাল রিপোর্ট (Analytics)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    মাসিক আয়-ব্যয় তুলনা, লাভ-মার্জিন ও ব্যান্ডউইথ খরচের অনুপাত
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold text-cyan-600 dark:text-cyan-400 px-3 py-1.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 shrink-0">
                চার্ট দেখুন →
              </span>
            </div>
          </div>

          {/* PWA In-App Install Banner */}
          <PWAInstallButton variant="banner" />
        </div>
      )}

      {/* VIEW 2: STAFF & SALARY MANAGEMENT (পে-রোল ও স্টাফ বেতন হিসাব) */}
      {activeNav === 'staff' && (
        <StaffSalaryManager
          staffList={effectiveStaffList}
          salaries={salaries}
          selectedMonth={selectedMonth}
          onMonthChange={handleMonthChange}
          onAddStaff={handleAddStaff}
          onUpdateStaff={handleUpdateStaff}
          onDeleteStaff={handleDeleteStaff}
          onDisburseSalary={handleDisburseSalary}
          onDeleteSalary={handleDeleteSalary}
          onViewSalarySlip={handleViewSalarySlip}
          config={config}
          onBackToDashboard={() => handleNavChange('dashboard')}
          isAdminLoggedIn={canCreateAyByay}
          isSubAdmin={isSubAdmin}
          canModifyStaff={(stf) => canModifyRecord(stf)}
          canModifySalary={(sal) => canModifyRecord(sal)}
          getModifyInfo={(rec) => getModifyState(rec)}
          onRequireLogin={() => handlePermissionDenied('এই মডিউলে ডেটা এন্ট্রি করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই')}
          staffAccounts={staffAccounts}
          onSaveStaffAccounts={handleSaveStaffAccounts}
          quickHisabOwners={quickHisabOwners}
          selectedStaffId={selectedStaffDetailId}
          onSelectStaffDetail={(stf) => {
            if (stf) {
              setSelectedStaffDetailId(stf.id);
              pushHistoryStep(`staff-detail-${stf.id}`, 'staff');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } else {
              try {
                if (window.history.state && String(window.history.state.appStep || '').startsWith('staff-detail-')) {
                  window.history.back();
                  return;
                }
              } catch {}
              setSelectedStaffDetailId(null);
            }
          }}
        />
      )}

      {/* VIEW 3: NEW TRANSACTION ENTRY */}
      {activeNav === 'new_entry' && (
        <div className="max-w-2xl mx-auto animate-in fade-in duration-200">
          <TransactionForm
            onAddTransaction={handleAddTransaction}
            isSubmitting={isSubmitting}
            selectedMonth={selectedMonth}
            initialType={formInitialType}
            initialCategory={formInitialCategory}
            isOpenInitially={true}
            isAdminLoggedIn={canCreateAyByay}
            onRequireLogin={() => handlePermissionDenied('নতুন এন্ট্রি করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই')}
          />
        </div>
      )}

      {/* VIEW 4: COMPLETE TRANSACTION LEDGER (পৃথক লেনদেন খতিয়ান - চলতি মাস) */}
      {activeNav === 'transactions' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-3.5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-xs animate-in fade-in duration-200">
          <div className="flex items-start sm:items-center justify-between gap-2.5 mb-4 pb-3.5 border-b border-slate-100 dark:border-slate-800">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                কোম্পানির লেনদেন খতিয়ান
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {getMonthBengaliName(selectedMonth)} · {monthTransactions.length} টি লেনদেন
              </p>
            </div>
            {canCreateAyByay && (
              <button
                onClick={() => handleOpenNewTransaction()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>+ নতুন এন্ট্রি</span>
              </button>
            )}
          </div>

          <TransactionList
            transactions={transactions}
            selectedMonth={selectedMonth}
            activeTypeFilter={activeTypeFilter}
            onTypeFilterChange={setActiveTypeFilter}
            onSelectTransaction={(txn) => {
              setSelectedTransaction(txn);
              setInitialEditInModal(false);
              setIsDetailModalOpen(true);
              pushHistoryStep('txn-detail');
            }}
            onEditTransaction={(txn) => {
              const mod = getModifyState(txn, Date.now());
              if (!mod.allowed) {
                if (!isAdmin && !isSubAdmin && userRole !== 'staff') {
                  setIsAdminLoginModalOpen(true);
                } else {
                  setSyncToast({
                    message: mod.isOwner && mod.expired
                      ? '৩০ মিনিট সময় অতিক্রান্ত হওয়ায় আপনি আর এই লেনদেন এডিট করতে পারবেন না'
                      : 'আপনি শুধুমাত্র নিজের এন্ট্রি করা লেনদেন ৩০ মিনিটের মধ্যে এডিট করতে পারবেন',
                    type: 'error'
                  });
                }
                return;
              }
              setSelectedTransaction(txn);
              setInitialEditInModal(true);
              setIsDetailModalOpen(true);
              pushHistoryStep('txn-edit');
            }}
            onDeleteTransaction={handleDeleteTransaction}
            currencySymbol={config.currencySymbol}
            companyName={config.companyName}
            isAdminLoggedIn={canCreateAyByay}
            canModifyTransaction={(txn) => canModifyRecord(txn)}
            getModifyInfo={(txn) => getModifyState(txn)}
          />
        </div>
      )}

      {/* VIEW 5: FULL PAGE CARD DETAIL */}
      {activeNav === 'card_detail' && (
        <CardDetailPage
          type={activeCardDetail}
          transactions={transactions}
          salaries={salaries}
          staffList={effectiveStaffList}
          config={config}
          selectedMonth={selectedMonth}
          onMonthChange={handleMonthChange}
          onOpenNewTransaction={handleOpenNewTransaction}
          onNavigateToStaff={() => handleNavChange('staff')}
          onNavigateToLedger={(filterType) => {
            handleNavChange('transactions');
            if (filterType) {
              setActiveTypeFilter(filterType);
            }
          }}
          onSelectTransaction={(txn) => {
            setSelectedTransaction(txn);
            setInitialEditInModal(false);
            setIsDetailModalOpen(true);
            pushHistoryStep('txn-detail');
          }}
          onDeleteTransaction={handleDeleteTransaction}
          onViewSalarySlip={handleViewSalarySlip}
          isAdminLoggedIn={canCreateAyByay}
          canCreateEntry={canCreateAyByay}
          canModifyTransaction={(txn) => canModifyRecord(txn)}
        />
      )}

      {/* VIEW: INVENTORY & EQUIPMENT TRACKING (ক্যাবল ও নেটওয়ার্ক মালামাল স্টক) */}
      {activeNav === 'inventory' && (
        <div className="animate-in fade-in duration-200">
          <InventoryManager
            items={inventoryItems}
            logs={inventoryLogs}
            onAddItem={handleAddInventoryItem}
            onDeleteItem={handleDeleteInventoryItem}
            onDeleteLog={handleDeleteInventoryLog}
            onLogMovement={handleLogMovement}
            currencySymbol={config.currencySymbol}
            onRefresh={fetchDataSilent}
            isAdminLoggedIn={canCreateAyByay}
            isSubAdmin={isSubAdmin}
            canModifyItem={(item) => canModifyRecord(item)}
            canModifyLog={(log) => canModifyRecord(log)}
            getModifyInfo={(rec) => getModifyState(rec)}
            onRequireLogin={() => handlePermissionDenied('মালামাল স্টক পরিবর্তন করার অনুমতি আপনার অ্যাকাউন্টে সক্রিয় নেই')}
            onOpenReportPage={(tab) => {
              setInventoryReportInitialTab(tab);
              handleNavChange('inventory_report');
            }}
            onOpenSheetSync={() => {
              setIsSheetSyncModalOpen(true);
              pushHistoryStep('sheet-sync');
            }}
            isSheetSyncActive={isInventorySheetSyncActive(sheetSyncConfig)}
          />
        </div>
      )}

      {/* VIEW: FULL PAGE INVENTORY REPORT */}
      {activeNav === 'inventory_report' && (
        <div className="animate-in fade-in duration-200">
          <InventoryReportPage
            items={inventoryItems}
            logs={inventoryLogs}
            config={config}
            selectedMonth={selectedMonth}
            onMonthChange={handleMonthChange}
            currencySymbol={config.currencySymbol}
            availableMonths={availableMonths}
            initialTab={inventoryReportInitialTab}
            onBack={() => handleNavChange('inventory')}
          />
        </div>
      )}

      {/* VIEW: FULL PAGE MONTHLY REPORT */}
      {activeNav === 'report' && (
        <div className="animate-in fade-in duration-200">
          <MonthlyReportModal
            isOpen={true}
            isFullPage={true}
            onClose={handleGoBack}
            transactions={transactions}
            config={config}
            currencySymbol={config.currencySymbol}
            availableMonths={availableMonths}
            selectedMonth={selectedMonth}
            onMonthChange={handleMonthChange}
          />
        </div>
      )}


      {/* VIEW: VISUAL ANALYTICS & PROFIT-LOSS CHARTS (চার্ট ও গ্রাফিক্যাল রিপোর্ট) */}
      {activeNav === 'analytics' && (
        <div className="animate-in fade-in duration-200">
          <VisualAnalytics
            transactions={transactions}
            currencySymbol={config.currencySymbol}
            onOpenCardDetail={handleCardClick}
          />
        </div>
      )}



      {/* Bottom Information Tip */}
      <footer className="text-center py-6 text-xs text-slate-500 no-print">
        <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-slate-200/70 border border-slate-300/40 text-slate-600 font-medium">
          💡 ড্যাশবোর্ডের যেকোনো রঙিন কার্ডে ক্লিক করে নির্দিষ্ট তথ্য ও লেনদেন দেখুন | ডিভাইসের ব্যাক বাটন কাজ করবে
        </span>
      </footer>

      {/* Modern Mobile Bottom Navigation Bar with Side Drawer Menu */}
      <MobileBottomNav
        activeNav={activeNav === 'card_detail' ? 'dashboard' : activeNav}
        onNavChange={handleNavChange}
        onOpenReportModal={handleOpenReportModal}
        selectedMonth={selectedMonth}
        onMonthChange={handleMonthChange}
        onOpenNewMonthModal={() => {
          if (!isAdmin) {
            handlePermissionDenied('নতুন মাস শুরু করার অনুমতি শুধুমাত্র মূল অ্যাডমিনের জন্য');
            return;
          }
          setIsNewMonthModalOpen(true);
          pushHistoryStep('new-month');
        }}
        availableMonths={availableMonths}
        stats={stats}
        config={config}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => {
          saveAndApplyAppearance((prev) => ({
            ...prev,
            style: resolveEffectiveDark(prev.style) ? 'light' : 'dark'
          }));
        }}
        isAdminLoggedIn={isAdmin}
        canCreateEntry={canCreateAyByay}
        isSubAdmin={isSubAdmin}
        onOpenAdminLogin={() => {
          setIsAdminLoginModalOpen(true);
          pushHistoryStep('admin-login');
        }}
        onAdminLogout={() => {
          if (onAdminLogout) onAdminLogout();
          setSyncToast({
            message: isSubAdmin ? 'সাব-অ্যাডমিন লগআউট সফল হয়েছে' : 'এডমিন লগআউট সফল হয়েছে',
            type: 'success'
          });
        }}
        isDrawerOpen={isMobileDrawerOpen}
        onToggleDrawer={() => {
          if (!isMobileDrawerOpen) {
            pushHistoryStep('mobile_drawer', activeNav, { isDrawerOpen: true });
            setIsMobileDrawerOpen(true);
          } else {
            try {
              if (window.history.state && (window.history.state.isDrawerOpen || window.history.state.appStep === 'mobile_drawer')) {
                window.history.back();
                return;
              }
            } catch {}
            setIsMobileDrawerOpen(false);
          }
        }}
        onCloseDrawer={() => {
          try {
            if (window.history.state && (window.history.state.isDrawerOpen || window.history.state.appStep === 'mobile_drawer')) {
              window.history.back();
              return;
            }
          } catch {}
          setIsMobileDrawerOpen(false);
        }}
        onOpenSheetSync={() => {
          setIsSheetSyncModalOpen(true);
          pushHistoryStep('sheet-sync');
        }}
        isSheetSyncActive={isSheetSyncActive(sheetSyncConfig)}
      />

      {/* MODAL 1: CARD DETAIL MODAL (Opens when clicking any Dashboard Card!) */}
      <CardDetailModal
        type={activeCardDetail}
        isOpen={isCardModalOpen}
        onClose={() => {
          setIsCardModalOpen(false);
          setActiveCardDetail(null);
        }}
        transactions={transactions}
        salaries={salaries}
        staffList={effectiveStaffList}
        config={config}
        selectedMonth={selectedMonth}
        onMonthChange={handleMonthChange}
        onOpenNewTransaction={handleOpenNewTransaction}
        onNavigateToStaff={() => handleNavChange('staff')}
        onNavigateToLedger={(filterType) => {
          if (filterType) {
            setActiveTypeFilter(filterType);
          }
          setIsCardModalOpen(false);
          setActiveCardDetail(null);
          handleNavChange('transactions');
        }}
        onSelectTransaction={(txn) => {
          setSelectedTransaction(txn);
          setInitialEditInModal(false);
          setIsDetailModalOpen(true);
          pushHistoryStep('txn-detail');
        }}
        onDeleteTransaction={handleDeleteTransaction}
        onViewSalarySlip={handleViewSalarySlip}
        isAdminLoggedIn={canCreateAyByay}
        canModifyTransaction={(txn) => canModifyRecord(txn)}
      />

      {/* MODAL 2: PRINTABLE SALARY SLIP / VOUCHER MODAL */}
      <SalarySlipModal
        salary={selectedSalarySlip}
        isOpen={isSalarySlipOpen}
        onClose={() => {
          setIsSalarySlipOpen(false);
          setSelectedSalarySlip(null);
        }}
        config={config}
      />

      {/* MODAL 3: TRANSACTION DETAIL & EDIT MODAL */}
      <DetailModal
        transaction={selectedTransaction}
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedTransaction(null);
        }}
        onUpdate={handleUpdateTransaction}
        onDelete={handleDeleteTransaction}
        currencySymbol={config.currencySymbol}
        initialEditMode={initialEditInModal}
        isAdminLoggedIn={canCreateAyByay}
        isSubAdmin={isSubAdmin}
        canModifyTransaction={(txn) => canModifyRecord(txn)}
        getModifyInfo={(txn) => getModifyState(txn)}
      />



      {/* MODAL 6: NEW MONTH MODAL (Admin Only for Zero Start Dashboard) */}
      <NewMonthModal
        isOpen={isNewMonthModalOpen}
        onClose={() => setIsNewMonthModalOpen(false)}
        onConfirmMonth={handleAddNewMonth}
        currentSelectedMonth={selectedMonth}
        existingMonths={availableMonths}
        isAdminLoggedIn={isAdmin}
      />

      {/* MODAL 7: GOOGLE SHEETS APPS SCRIPT DUAL-SYNC MODAL */}
      <SheetSyncModal
        isOpen={isSheetSyncModalOpen}
        onClose={() => setIsSheetSyncModalOpen(false)}
        config={sheetSyncConfig}
        transactions={transactions}
        inventoryItems={inventoryItems}
        inventoryLogs={inventoryLogs}
        isAdmin={isAdmin}
        actorName={actorStamp || currentUser?.name || 'admin'}
        onPullNow={() => pullFromSheetNow()}
      />
    </main>
  );
}
