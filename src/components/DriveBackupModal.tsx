import React, { useState, useEffect, useCallback } from 'react';
import { safeStorage } from '../utils/safeStorage';
import { showToast } from '../utils/uiFeedback';
import {
  ArrowLeft,
  X,
  Cloud,
  Database,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  ShieldCheck,
  FileText,
  Clock,
  HardDrive,
  Lock,
  ExternalLink,
  Download,
  AlertCircle,
  ChevronRight,
  Settings,
  Mail,
  LogOut,
  RotateCcw,
  Smartphone,
  Table2,
  Link2,
  PlusCircle,
  Unlink,
} from 'lucide-react';
import { sounds } from '../utils/audio';
import {
  signInWithGoogleDrive,
  disconnectGoogleDrive,
  getDriveAccessToken,
  getConnectedGoogleUser,
  uploadBackupToGoogleDrive,
  listGoogleDriveBackups,
  downloadGoogleDriveBackup,
  deleteGoogleDriveBackup,
  DriveBackupFile,
} from '../utils/googleDrive';
import { staffDb, db, safeSetDoc } from '../utils/firebase';
import { doc } from 'firebase/firestore';
import { bulkSyncStaffToSheet, isStaffSheetSyncActive, loadLocalStaffSheetConfig } from '../utils/staffSheetSync';
import {
  bulkUpsertAttendanceToSheet,
  isAttendanceSheetSyncActive,
  loadLocalAttendanceSheetConfig
} from '../utils/attendanceSheetSync';
import { AppUser, UserSession } from '../types';
import {
  CloudBackupMeta,
  collectMasterBackupData,
  computeBackupStats,
  downloadCloudBackupSnapshot,
  fetchCloudBackupMeta,
  getAutoBackupEnabled,
  getStoredBackupMeta,
  saveCloudBackupSnapshot,
  saveStoredBackupMeta,
  setAutoBackupEnabled as persistAutoBackupEnabled,
} from '../utils/backupCollector';
import {
  ARCHIVE_TAB_LABELS,
  createAndLinkNewBackupSheet,
  fetchSheetBackupMeta,
  getCachedSheetBackupMeta,
  setCustomBackupSheetLink,
  setSheetAutoBackupEnabled,
  SHEET_BACKUP_META_UPDATED_EVENT,
  SheetBackupMeta,
  syncMasterDataToCloudArchive,
  syncNowToLinkedSheet,
  unlinkBackupSheet,
} from '../utils/cloudArchiveSync';
import { useSubViewBack } from '../utils/useSubViewBack';
import { toBengaliNumber } from '../utils/formatters';

interface DriveBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: 'bn' | 'en';
  currentUser?: UserSession | AppUser | null;
  adminAvatar?: string;
  onLogAction?: (action: string, actionBn: string, details: string) => void;
  onDataRestored?: () => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

function formatByteSize(bytes: number, isBn: boolean): string {
  if (!bytes || bytes <= 0) return isBn ? '০ বাইট' : '0 B';
  if (bytes < 1024) {
    return isBn ? `${toBengaliNumber(bytes)} বাইট` : `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    const kb = (bytes / 1024).toFixed(1);
    return isBn ? `${toBengaliNumber(kb)} কেবি` : `${kb} KB`;
  }
  const mb = (bytes / (1024 * 1024)).toFixed(2);
  return isBn ? `${toBengaliNumber(mb)} মেগাবাইট` : `${mb} MB`;
}

function formatLastBackupLabel(iso: string | undefined, isBn: boolean): string {
  if (!iso) return isBn ? 'এখনো নেওয়া হয়নি' : 'Not backed up yet';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const now = new Date();
    const sameDay =
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate();
    const timeStr = dt.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    if (sameDay) {
      return isBn ? `আজ, ${timeStr}` : `Today, ${timeStr}`;
    }
    const datePart = dt.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
      day: 'numeric',
      month: 'short',
    });
    return `${datePart}, ${timeStr}`;
  } catch {
    return iso;
  }
}

export const DriveBackupModal: React.FC<DriveBackupModalProps> = ({
  isOpen,
  onClose,
  lang,
  currentUser,
  onLogAction,
  onDataRestored,
  onSubViewChange,
}) => {
  const isBn = lang === 'bn';

  // Auth state
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [googleUser, setGoogleUser] = useState<any>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(false);
  const [isAccountOptionsOpen, setIsAccountOptionsOpen] = useState<boolean>(false);

  // Backup & Restore states
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [isLoadingBackups, setIsLoadingBackups] = useState<boolean>(false);
  const [isLoadingMeta, setIsLoadingMeta] = useState<boolean>(false);
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [backupMeta, setBackupMeta] = useState<CloudBackupMeta | null>(() => getStoredBackupMeta());
  const [liveStats, setLiveStats] = useState<{
    transactionsCount: number;
    notesAndRecordsCount: number;
    sizeBytes: number;
  } | null>(null);
  const [statusMessage, setStatusMessageState] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const setStatusMessage = useCallback(
    (
      next:
        | { type: 'success' | 'error' | 'info'; text: string }
        | null
    ) => {
      setStatusMessageState(next);
      if (next && next.text) {
        showToast(next.text, next.type);
      }
    },
    []
  );

  const isAdmin = currentUser?.role === 'admin';
  const [sheetMeta, setSheetMeta] = useState<SheetBackupMeta | null>(() => getCachedSheetBackupMeta());
  const [sheetLinkInput, setSheetLinkInput] = useState<string>(() => getCachedSheetBackupMeta()?.sheetUrl || '');
  const [isSheetBusy, setIsSheetBusy] = useState<boolean>(false);

  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    actionType: 'restore' | 'delete' | 'unlink_sheet';
    restoreSource?: 'cloud' | 'drive' | 'local';
    targetFile?: DriveBackupFile;
    targetJsonData?: any;
  }>({
    isOpen: false,
    title: '',
    message: '',
    actionType: 'restore',
  });

  useSubViewBack(
    isOpen,
    (confirmDialog.isOpen ? 1 : 0) + (isAccountOptionsOpen ? 1 : 0),
    () => {
      if (confirmDialog.isOpen) {
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      } else if (isAccountOptionsOpen) {
        setIsAccountOptionsOpen(false);
      }
    },
    onSubViewChange,
    'driveBackup'
  );

  const [activeTab, setActiveTab] = useState<'overview' | 'sheets' | 'drive' | 'local' | 'security'>('overview');
  const [autoBackupEnabled, setAutoBackupEnabled] = useState<boolean>(() => getAutoBackupEnabled());

  const [scheduledBackupEnabled, setScheduledBackupEnabled] = useState<boolean>(() => {
    try {
      return safeStorage.getItem('protyasha_scheduled_backup_enabled') === 'true';
    } catch {
      return false;
    }
  });

  const [scheduledBackupTime, setScheduledBackupTime] = useState<string>(() => {
    try {
      return safeStorage.getItem('protyasha_scheduled_backup_time') || '23:00';
    } catch {
      return '23:00';
    }
  });

  const loadBackupList = useCallback(async () => {
    setIsLoadingBackups(true);
    try {
      const files = await listGoogleDriveBackups();
      setDriveBackups(files);
    } catch (err: any) {
      console.warn('Failed to load drive backups:', err);
    } finally {
      setIsLoadingBackups(false);
    }
  }, []);

  const refreshOverviewMetrics = useCallback(async () => {
    setIsLoadingMeta(true);
    try {
      const [remoteMeta, masterData] = await Promise.all([
        fetchCloudBackupMeta().catch(() => null),
        collectMasterBackupData(currentUser).catch(() => null),
      ]);
      if (remoteMeta) {
        setBackupMeta(remoteMeta);
      }
      if (masterData) {
        const computed = computeBackupStats(masterData, 'cloud');
        setLiveStats({
          transactionsCount: computed.transactionsCount,
          notesAndRecordsCount: computed.notesAndRecordsCount,
          sizeBytes: computed.sizeBytes,
        });
      }
    } finally {
      setIsLoadingMeta(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!isOpen) return;
    const token = getDriveAccessToken();
    const gUser = getConnectedGoogleUser();
    if (token && gUser) {
      setIsConnected(true);
      setGoogleUser(gUser);
      void loadBackupList();
    } else {
      setIsConnected(false);
      setGoogleUser(null);
    }
    void refreshOverviewMetrics();
  }, [isOpen, loadBackupList, refreshOverviewMetrics]);

  useEffect(() => {
    if (!isOpen) return;
    void fetchSheetBackupMeta().then((meta) => {
      if (meta) {
        setSheetMeta(meta);
        setSheetLinkInput(meta.sheetUrl || '');
      }
    });
  }, [isOpen]);

  useEffect(() => {
    const onMetaUpdated = (e: Event) => {
      const detail = (e as CustomEvent<CloudBackupMeta>)?.detail;
      if (detail) setBackupMeta(detail);
    };
    const onSheetMetaUpdated = (e: Event) => {
      const detail = (e as CustomEvent<SheetBackupMeta>)?.detail;
      if (detail) {
        setSheetMeta(detail);
        setSheetLinkInput(detail.sheetUrl || '');
      }
    };
    window.addEventListener('protyasha-backup-meta-updated', onMetaUpdated);
    window.addEventListener(SHEET_BACKUP_META_UPDATED_EVENT, onSheetMetaUpdated);
    return () => {
      window.removeEventListener('protyasha-backup-meta-updated', onMetaUpdated);
      window.removeEventListener(SHEET_BACKUP_META_UPDATED_EVENT, onSheetMetaUpdated);
    };
  }, []);

  const handleToggleScheduledBackup = (enabled: boolean) => {
    setScheduledBackupEnabled(enabled);
    try {
      safeStorage.setItem('protyasha_scheduled_backup_enabled', enabled ? 'true' : 'false');
    } catch {}
    setStatusMessage({
      type: 'info',
      text: enabled
        ? isBn
          ? `প্রতিদিন ${scheduledBackupTime} টায় স্বয়ংক্রিয় ব্যাকআপ শিডিউল সক্রিয় করা হয়েছে`
          : `Auto backup scheduled for ${scheduledBackupTime} daily`
        : isBn
          ? 'স্বয়ংক্রিয় ব্যাকআপ শিডিউল নিষ্ক্রিয় করা হয়েছে'
          : 'Automated backup schedule disabled',
    });
  };

  const handleTimeChange = (timeStr: string) => {
    setScheduledBackupTime(timeStr);
    try {
      safeStorage.setItem('protyasha_scheduled_backup_time', timeStr);
    } catch {}
  };

  const handleConnectDrive = async () => {
    setIsAuthLoading(true);
    setStatusMessage(null);
    try {
      const { user } = await signInWithGoogleDrive();
      setIsConnected(true);
      setGoogleUser(user);
      setStatusMessage({
        type: 'success',
        text: isBn
          ? `গুগল ড্রাইভ সফলভাবে সংযুক্ত হয়েছে (${user.email || 'সক্রিয়'})`
          : `Connected to Google Drive (${user.email || 'Active'})`,
      });
      await loadBackupList();
    } catch (err: any) {
      console.error('Drive connection failed:', err);
      let errMsg = err?.message || (isBn ? 'অনুমতি পাওয়া যায়নি' : 'Permission denied');
      if (errMsg.includes('popup-closed-by-user') || errMsg.includes('popup_closed_by_user')) {
        errMsg = isBn
          ? 'ব্রাউজার পপআপ বন্ধ করা হয়েছে। তবে ক্লাউড ব্যাকআপ ও লোকাল JSON ব্যাকআপ ১০০% সচল আছে।'
          : 'Popup closed. Cloud Snapshot & Local JSON Backup remain 100% active.';
      } else if (errMsg.includes('unauthorized-domain')) {
        errMsg = isBn
          ? 'এই ডোমেইনে ড্রাইভ পপআপ অনুমোদিত নয়। ক্লাউড ব্যাকআপ ও লোকাল JSON ব্যবহার করুন।'
          : 'Domain not authorized for Drive popup. Use Cloud Snapshot & Local JSON Backup.';
      }
      setStatusMessage({
        type: 'error',
        text: isBn ? `গুগল ড্রাইভ সংযোগ ব্যর্থ: ${errMsg}` : `Drive connection failed: ${errMsg}`,
      });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleDisconnectDrive = async () => {
    try {
      await disconnectGoogleDrive();
      setIsConnected(false);
      setGoogleUser(null);
      setDriveBackups([]);
      setStatusMessage({
        type: 'info',
        text: isBn ? 'গুগল ড্রাইভ সংযোগ বিচ্ছিন্ন করা হয়েছে' : 'Google Drive disconnected',
      });
    } catch (e: any) {
      console.error('Disconnect error:', e);
    }
  };

  // Master Backup Now: saves Cross-Device Cloud Snapshot ALWAYS + Google Drive + Google Sheets if connected
  const handleBackupNow = async () => {
    sounds.playTap();
    setIsBackingUp(true);
    setStatusMessage(null);
    try {
      const masterData = await collectMasterBackupData(currentUser);
      const token = getDriveAccessToken();
      const accountEmail = googleUser?.email || (currentUser as any)?.gmail || undefined;

      const meta = await saveCloudBackupSnapshot(masterData, {
        source: token ? 'drive' : 'cloud',
        accountEmail,
      });
      setBackupMeta(meta);
      setLiveStats({
        transactionsCount: meta.transactionsCount,
        notesAndRecordsCount: meta.notesAndRecordsCount,
        sizeBytes: meta.sizeBytes,
      });

      let driveUploadedName = '';
      if (token) {
        try {
          const uploadedFile = await uploadBackupToGoogleDrive(masterData);
          driveUploadedName = uploadedFile.name;
          syncMasterDataToCloudArchive(masterData).catch(() => {});
          await loadBackupList();
        } catch (driveErr) {
          console.warn('Drive upload fallback notice (cloud snapshot saved):', driveErr);
        }
      }

      sounds.playSuccess();
      setStatusMessage({
        type: 'success',
        text: driveUploadedName
          ? isBn
            ? `সবকিছু সফলভাবে ক্লাউড ও গুগল ড্রাইভে ব্যাকআপ হয়েছে! (${driveUploadedName})`
            : `Master backup saved to Cloud & Google Drive (${driveUploadedName})`
          : isBn
            ? 'সবকিছু সফলভাবে ক্লাউডে ব্যাকআপ হয়ে গেছে! নতুন মোবাইলে লগইন করলেই ডেটা ফিরে পাবেন।'
            : 'Everything backed up to Cross-Device Cloud! You can restore anytime on any phone.',
      });

      if (onLogAction) {
        onLogAction(
          'Master Cloud Backup',
          'মাস্টার ক্লাউড ব্যাকআপ সম্পন্ন',
          `${meta.transactionsCount} লেনদেন, ${meta.notesAndRecordsCount} রেকর্ড (${formatByteSize(meta.sizeBytes, true)})${driveUploadedName ? ` + Drive: ${driveUploadedName}` : ''}`
        );
      }
    } catch (err: any) {
      console.error('Master backup failed:', err);
      setStatusMessage({
        type: 'error',
        text: isBn
          ? `ব্যাকআপ নিতে সমস্যা হয়েছে: ${err?.message || 'আবার চেষ্টা করুন'}`
          : `Backup failed: ${err?.message || 'Try again'}`,
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handlePromptRestoreFromCloud = () => {
    sounds.playTap();
    setConfirmDialog({
      isOpen: true,
      title: isBn ? 'ডেটা ফিরিয়ে আনুন নিশ্চিতকরণ' : 'Confirm Restore Data',
      message: isBn
        ? 'সর্বশেষ ক্লাউড ব্যাকআপ থেকে এই ডিভাইসের বর্তমান ডেটাবেসে সমস্ত লেনদেন, স্টাফ হিসাব, বেতন ও সেটিংস পুনরুদ্ধার করা হবে। আপনি কি এগোতে চান?'
        : 'All transactions, staff ledgers, payrolls, and settings will be restored from your latest cloud backup snapshot. Continue?',
      actionType: 'restore',
      restoreSource: 'cloud',
    });
  };

  const handlePromptRestoreFromDrive = (file: DriveBackupFile) => {
    setConfirmDialog({
      isOpen: true,
      title: isBn ? 'গুগল ড্রাইভ থেকে রিস্টোর নিশ্চিতকরণ' : 'Confirm Restore from Google Drive',
      message: isBn
        ? `আপনি কি নিশ্চিত যে "${file.name}" ফাইলটি থেকে সম্পূর্ণ ডেটাবেস রিস্টোর করতে চান?`
        : `Are you sure you want to restore the entire database from "${file.name}"?`,
      actionType: 'restore',
      restoreSource: 'drive',
      targetFile: file,
    });
  };

  const handlePromptDeleteDriveFile = (file: DriveBackupFile) => {
    setConfirmDialog({
      isOpen: true,
      title: isBn ? 'ড্রাইভ থেকে ব্যাকআপ মুছে ফেলা' : 'Delete Backup from Google Drive',
      message: isBn
        ? `আপনি কি নিশ্চিত যে গুগল ড্রাইভ থেকে "${file.name}" ব্যাকআপ ফাইলটি মুছে ফেলতে চান?`
        : `Are you sure you want to permanently delete "${file.name}" from Google Drive?`,
      actionType: 'delete',
      targetFile: file,
    });
  };

  const executeRestore = async (backupJson: any, sourceName: string) => {
    setIsRestoring(true);
    setStatusMessage(null);
    try {
      const fs = backupJson?.firestore || {};
      const legacyServer = backupJson?.serverData || {};
      const legacyAy = backupJson?.ayByayData || {};
      const nowIso = new Date().toISOString();

      // 1. Staff accounts
      const staffList = fs.staff || legacyAy.staff || legacyServer.staffAccounts || [];
      if (Array.isArray(staffList) && staffList.length > 0) {
        for (const stf of staffList) {
          if (stf && stf.id) {
            await safeSetDoc(doc(staffDb, 'staff', String(stf.id)), {
              ...stf,
              id: String(stf.id),
              phone: stf.phone || '',
            });
          }
        }
        await safeSetDoc(doc(db, 'settings', 'staff_meta'), { initialized: true, updatedAt: nowIso });
      }

      // 2. Salaries
      const salariesList = fs.ay_byay_salaries || fs.staff_salaries || legacyAy.salaries || [];
      if (Array.isArray(salariesList)) {
        for (const sal of salariesList) {
          if (sal && sal.id) {
            await safeSetDoc(doc(staffDb, 'ay_byay_salaries', String(sal.id)), sal);
          }
        }
      }

      // 3. Ay-Byay Transactions
      const isV3 = Number(backupJson?.backupVersion || 0) >= 3;
      const ayTransactions = isV3
        ? fs.ay_byay_transactions || legacyAy.transactions || []
        : fs.ay_byay_transactions || fs.transactions || legacyAy.transactions || [];
      if (Array.isArray(ayTransactions)) {
        const normalizedAyRestore: any[] = [];
        for (const tx of ayTransactions) {
          if (tx && tx.id) {
            const clean = {
              ...tx,
              id: String(tx.id),
              source: tx.source || 'ay-byay',
            };
            normalizedAyRestore.push(clean);
            await safeSetDoc(doc(staffDb, 'ay_byay_transactions', String(tx.id)), clean).catch(() => {});
          }
        }
        if (normalizedAyRestore.length > 0) {
          try {
            const sheetMod = await import('../utils/ayByaySheetSync');
            normalizedAyRestore.forEach((tx) => sheetMod.unmarkLocalDeletedId(String(tx.id)));
            const sheetCfg = await sheetMod.resolveActiveSheetConfig();
            if (sheetMod.isSheetSyncActive(sheetCfg)) {
              await sheetMod.bulkSyncAyByayTransactionsToSheet(normalizedAyRestore, sheetCfg);
            }
          } catch {}
        }
      }

      // 4. Main Portal Transactions
      const mainTransactions = isV3 ? fs.transactions || [] : legacyServer.transactions || [];
      if (Array.isArray(mainTransactions)) {
        for (const tx of mainTransactions) {
          if (tx && tx.id) {
            await safeSetDoc(doc(db, 'transactions', String(tx.id)), {
              ...tx,
              id: String(tx.id),
            });
          }
        }
      }

      // 5. Banners
      const bannersList = fs.banners || legacyServer.banners || [];
      if (Array.isArray(bannersList) && bannersList.length > 0) {
        for (const b of bannersList) {
          if (b && b.id) {
            await safeSetDoc(doc(db, 'banners', String(b.id)), {
              ...b,
              id: String(b.id),
              isActive: b.isActive !== false,
            });
          }
        }
        await safeSetDoc(doc(db, 'settings', 'banners_meta'), { initialized: true, updatedAt: nowIso });
      }

      // 6. Channels
      const channelsList = fs.channels || legacyServer.channels || [];
      if (Array.isArray(channelsList) && channelsList.length > 0) {
        for (const ch of channelsList) {
          if (ch && ch.id) {
            await safeSetDoc(doc(db, 'channels', String(ch.id)), {
              ...ch,
              id: String(ch.id),
            });
          }
        }
        await safeSetDoc(doc(db, 'settings', 'channels_meta'), { initialized: true, updatedAt: nowIso });
      }

      // 7. Quick Hisab Owners
      const ownersList = fs.quick_hisab_owners || legacyServer.quickHisabOwners || [];
      if (Array.isArray(ownersList) && ownersList.length > 0) {
        for (const owner of ownersList) {
          if (owner && owner.id) {
            await safeSetDoc(doc(db, 'quick_hisab_owners', String(owner.id)), {
              ...owner,
              id: String(owner.id),
            });
          }
        }
        await safeSetDoc(doc(db, 'settings', 'owners_meta'), { initialized: true, updatedAt: nowIso });
      }

      // 8. Users
      const usersList = fs.users || legacyServer.users || [];
      if (Array.isArray(usersList) && usersList.length > 0) {
        for (const u of usersList) {
          if (u && u.id) {
            await safeSetDoc(doc(db, 'users', String(u.id)), {
              ...u,
              id: String(u.id),
              role: u.role || 'user',
              status: u.status || 'active',
            });
          }
        }
        await safeSetDoc(doc(db, 'settings', 'users_meta'), { initialized: true, updatedAt: nowIso });
      }

      // 9. Support Tickets, Staff Attendance, Popup Notices
      if (Array.isArray(fs.support_tickets)) {
        for (const tk of fs.support_tickets) {
          if (tk && tk.id) {
            await safeSetDoc(doc(db, 'support_tickets', String(tk.id)), tk);
          }
        }
      }
      if (Array.isArray(fs.staff_attendance)) {
        const restoredAttendance: any[] = [];
        for (const att of fs.staff_attendance) {
          if (att && att.id) {
            const cleanAtt = { ...att, id: String(att.id) };
            restoredAttendance.push(cleanAtt);
            await safeSetDoc(doc(db, 'staff_attendance', String(att.id)), cleanAtt).catch(() => {});
          }
        }
        if (restoredAttendance.length > 0 && isAttendanceSheetSyncActive(loadLocalAttendanceSheetConfig())) {
          void bulkUpsertAttendanceToSheet(restoredAttendance).catch(() => {});
        }
      }
      if (Array.isArray(fs.popup_notices)) {
        for (const p of fs.popup_notices) {
          if (p && p.id) {
            await safeSetDoc(doc(db, 'popup_notices', String(p.id)), p);
          }
        }
      }

      // 10. Inventory & Logs & Config
      const invItems = fs.ay_byay_inventory || legacyAy.inventory || [];
      const restoredInvItems: any[] = [];
      if (Array.isArray(invItems)) {
        for (const item of invItems) {
          if (item && item.id) {
            const cleanItem = { ...item, id: String(item.id) };
            restoredInvItems.push(cleanItem);
            await safeSetDoc(doc(staffDb, 'ay_byay_inventory', String(item.id)), cleanItem).catch(() => {});
          }
        }
      }
      const invLogs = fs.ay_byay_inventory_logs || legacyAy.inventoryLogs || [];
      const restoredInvLogs: any[] = [];
      if (Array.isArray(invLogs)) {
        for (const logItem of invLogs) {
          if (logItem && logItem.id) {
            const cleanLog = { ...logItem, id: String(logItem.id) };
            restoredInvLogs.push(cleanLog);
            await safeSetDoc(doc(staffDb, 'ay_byay_inventory_logs', String(logItem.id)), cleanLog).catch(() => {});
          }
        }
      }
      if (restoredInvItems.length > 0 || restoredInvLogs.length > 0) {
        try {
          const sheetMod = await import('../utils/ayByaySheetSync');
          restoredInvItems.forEach((i) => sheetMod.unmarkDeletedInvItemId(String(i.id)));
          restoredInvLogs.forEach((l) => sheetMod.unmarkDeletedInvLogId(String(l.id)));
          const sheetCfg = await sheetMod.resolveActiveSheetConfig();
          if (sheetMod.isInventorySheetSyncActive(sheetCfg)) {
            await sheetMod.bulkSyncInventoryToSheet(restoredInvItems, restoredInvLogs, sheetCfg);
          }
        } catch {}
      }
      const ayConfig = fs.ay_byay_config || legacyAy.config;
      if (ayConfig && ayConfig.companyName && ayConfig.currencySymbol) {
        await safeSetDoc(doc(staffDb, 'ay_byay_config', 'main'), ayConfig);
      }

      // 11. Settings documents
      const settingsObj = backupJson?.settings || {};
      const settingsKeys = [
        'service_control',
        'broadcast_notifications',
        'footer_config',
        'admin_profile',
        'audit_logs',
        'quick_hisab_summary',
        'system_lock',
        'security_blocklist',
      ];
      for (const sk of settingsKeys) {
        if (settingsObj[sk]) {
          await safeSetDoc(doc(db, 'settings', sk), settingsObj[sk]).catch(() => {});
        }
      }

      // 12. Refresh local caches
      if (Array.isArray(staffList) && staffList.length > 0) {
        try {
          safeStorage.setItem('protyasha_staff', JSON.stringify(staffList));
        } catch {}
        window.dispatchEvent(new CustomEvent('staff-data-changed', { detail: staffList }));
        const staffSheetCfg = loadLocalStaffSheetConfig();
        if (isStaffSheetSyncActive(staffSheetCfg)) {
          void bulkSyncStaffToSheet(staffList, staffSheetCfg).catch(() => {});
        }
      }
      if (Array.isArray(salariesList)) {
        try {
          safeStorage.setItem('isp_cache_salaries', JSON.stringify(salariesList));
        } catch {}
      }
      if (Array.isArray(ayTransactions)) {
        try {
          safeStorage.setItem('isp_cache_txns', JSON.stringify(ayTransactions));
        } catch {}
      }
      if (Array.isArray(mainTransactions)) {
        try {
          safeStorage.setItem('protyasha_transactions', JSON.stringify(mainTransactions));
        } catch {}
      }

      const restoredMeta = computeBackupStats(backupJson, 'cloud', googleUser?.email || undefined);
      saveStoredBackupMeta(restoredMeta);
      setBackupMeta(restoredMeta);
      sounds.playSuccess();

      setStatusMessage({
        type: 'success',
        text: isBn
          ? `রিস্টোর সফল! ${staffList.length} জন স্টাফ, ${mainTransactions.length + ayTransactions.length} টি লেনদেন ও সমস্ত তথ্য পুনরুদ্ধার হয়েছে।`
          : `Restore successful! ${staffList.length} staff, ${mainTransactions.length + ayTransactions.length} transactions & all records restored.`,
      });

      if (onLogAction) {
        onLogAction(
          'Database Restored',
          'ডেটাবেস রিস্টোর সম্পন্ন',
          `উৎস: ${sourceName} (${staffList.length} স্টাফ, ${mainTransactions.length + ayTransactions.length} লেনদেন)`
        );
      }

      if (onDataRestored) {
        onDataRestored();
      }
    } catch (err: any) {
      console.error('Restore error:', err);
      setStatusMessage({
        type: 'error',
        text: isBn ? `রিস্টোর ব্যর্থ হয়েছে: ${err?.message}` : `Restore failed: ${err?.message}`,
      });
    } finally {
      setIsRestoring(false);
      setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
    }
  };

  const handleConfirmAction = async () => {
    if (confirmDialog.actionType === 'restore') {
      if (confirmDialog.restoreSource === 'cloud') {
        setIsRestoring(true);
        try {
          const cloudData = await downloadCloudBackupSnapshot();
          if (cloudData) {
            await executeRestore(cloudData, isBn ? 'ক্লাউড মাস্টার ব্যাকআপ' : 'Cloud Master Snapshot');
            return;
          }
          // Fallback to latest Google Drive backup if connected and cloud snapshot is empty
          if (isConnected && driveBackups.length > 0) {
            const latestDrive = driveBackups[0];
            const driveData = await downloadGoogleDriveBackup(latestDrive.id);
            await executeRestore(driveData, latestDrive.name);
            return;
          }
          setStatusMessage({
            type: 'info',
            text: isBn
              ? 'ক্লাউডে এখনো কোনো ব্যাকআপ সংরক্ষিত নেই। প্রথমে "এখনই ব্যাকআপ করুন" চাপুন অথবা লোকাল JSON ফাইল আপলোড করুন।'
              : 'No cloud backup found yet. Tap "Backup Now" first or upload a Local JSON backup.',
          });
          setIsRestoring(false);
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        } catch (err: any) {
          setStatusMessage({
            type: 'error',
            text: isBn ? `ক্লাউড থেকে রিস্টোর ব্যর্থ: ${err?.message}` : `Cloud restore failed: ${err?.message}`,
          });
          setIsRestoring(false);
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        }
      } else if (confirmDialog.targetFile) {
        setIsRestoring(true);
        try {
          const fileData = await downloadGoogleDriveBackup(confirmDialog.targetFile.id);
          await executeRestore(fileData, confirmDialog.targetFile.name);
        } catch (err: any) {
          setStatusMessage({
            type: 'error',
            text: isBn ? `ফাইল ডাউনলোড ও রিস্টোর ব্যর্থ: ${err?.message}` : `Failed: ${err?.message}`,
          });
          setIsRestoring(false);
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        }
      } else if (confirmDialog.targetJsonData) {
        await executeRestore(confirmDialog.targetJsonData, isBn ? 'লোকাল ফাইল' : 'Local File');
      }
    } else if (confirmDialog.actionType === 'delete' && confirmDialog.targetFile) {
      try {
        await deleteGoogleDriveBackup(confirmDialog.targetFile.id);
        setStatusMessage({
          type: 'success',
          text: isBn ? 'ব্যাকআপ ফাইলটি গুগল ড্রাইভ থেকে মুছে ফেলা হয়েছে' : 'Backup deleted from Drive',
        });
        setDriveBackups((prev) => prev.filter((f) => f.id !== confirmDialog.targetFile?.id));
      } catch (err: any) {
        setStatusMessage({
          type: 'error',
          text: isBn ? `ফাইল মুছতে সমস্যা হয়েছে: ${err?.message}` : `Failed to delete: ${err?.message}`,
        });
      } finally {
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      }
    } else if (confirmDialog.actionType === 'unlink_sheet') {
      setIsSheetBusy(true);
      try {
        const res = await unlinkBackupSheet(currentUser);
        if (res.ok) {
          setSheetMeta(res.meta || null);
          setSheetLinkInput('');
          sounds.playSuccess();
          setStatusMessage({
            type: 'info',
            text: isBn
              ? 'ব্যাকআপ Google Sheet লিংকটি অ্যাপ থেকে ডিলিট (আনলিঙ্ক) করা হয়েছে। Google Drive-এর মূল ফাইলটি অক্ষত আছে।'
              : 'Backup Google Sheet link removed from the app. The file in your Drive remains intact.',
          });
          if (onLogAction) {
            onLogAction(
              'Unlinked Backup Google Sheet',
              'ব্যাকআপ গুগল শিট লিংক ডিলিট',
              'অ্যাডমিন প্যানেল থেকে শিট ব্যাকআপ লিংক বিচ্ছিন্ন করা হয়েছে'
            );
          }
        } else {
          setStatusMessage({
            type: 'error',
            text: res.error || (isBn ? 'শিট লিংক ডিলিট করা যায়নি' : 'Failed to unlink sheet'),
          });
        }
      } finally {
        setIsSheetBusy(false);
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      }
    }
  };

  const handleCreateAndLinkSheet = async () => {
    if (!isAdmin) return;
    sounds.playTap();
    setIsSheetBusy(true);
    setStatusMessage(null);
    try {
      const res = await createAndLinkNewBackupSheet(currentUser);
      if (res.ok && res.meta) {
        setSheetMeta(res.meta);
        setSheetLinkInput(res.meta.sheetUrl);
        sounds.playSuccess();
        setStatusMessage({
          type: 'success',
          text: isBn
            ? `নতুন ব্যাকআপ Google Sheet তৈরি ও যুক্ত হয়েছে! (${res.meta.totalRowsSynced || 0} টি সারি সিঙ্ক হয়েছে)`
            : `New backup Google Sheet created and linked! (${res.meta.totalRowsSynced || 0} rows synced)`,
        });
        if (onLogAction) {
          onLogAction(
            'Created Backup Google Sheet',
            'নতুন ব্যাকআপ গুগল শিট তৈরি ও যুক্ত',
            res.meta.sheetUrl
          );
        }
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || (isBn ? 'নতুন শিট তৈরি ব্যর্থ হয়েছে' : 'Failed to create sheet'),
        });
      }
    } finally {
      setIsSheetBusy(false);
    }
  };

  const handleSaveCustomSheetLink = async () => {
    if (!isAdmin) return;
    sounds.playTap();
    setIsSheetBusy(true);
    setStatusMessage(null);
    try {
      const res = await setCustomBackupSheetLink(sheetLinkInput, currentUser);
      if (res.ok && res.meta) {
        setSheetMeta(res.meta);
        setSheetLinkInput(res.meta.sheetUrl);
        sounds.playSuccess();
        setStatusMessage({
          type: 'success',
          text: isConnected
            ? isBn
              ? 'Google Sheet লিংক সংরক্ষণ ও সম্পূর্ণ ব্যাকআপ সিঙ্ক সফল হয়েছে!'
              : 'Google Sheet link saved and full backup synced!'
            : isBn
              ? 'Google Sheet লিংক সংরক্ষিত হয়েছে। অটো-ব্যাকআপ চালু করতে উপরে Google অ্যাকাউন্ট যুক্ত করুন।'
              : 'Google Sheet link saved. Sign in with Google to enable auto-sync.',
        });
        if (onLogAction) {
          onLogAction(
            'Updated Backup Google Sheet Link',
            'ব্যাকআপ গুগল শিট লিংক পরিবর্তন',
            res.meta.sheetUrl
          );
        }
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || (isBn ? 'সঠিক Google Sheet লিংক দিন' : 'Please enter a valid Google Sheet link'),
        });
      }
    } finally {
      setIsSheetBusy(false);
    }
  };

  const handleSyncSheetNow = async () => {
    sounds.playTap();
    setIsSheetBusy(true);
    setStatusMessage(null);
    try {
      const res = await syncNowToLinkedSheet(currentUser);
      if (res.meta) setSheetMeta(res.meta);
      if (res.ok) {
        sounds.playSuccess();
        setStatusMessage({
          type: 'success',
          text: isBn
            ? `Firebase-এর সব ডেটার হুবহু কপি Google Sheet-এ সফলভাবে সেভ হয়েছে! (${res.meta?.totalRowsSynced || 0} টি সারি)`
            : `Exact copy of all Firebase data synced to Google Sheet! (${res.meta?.totalRowsSynced || 0} rows)`,
        });
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || (isBn ? 'শিটে সিঙ্ক করতে সমস্যা হয়েছে' : 'Failed to sync sheet'),
        });
      }
    } finally {
      setIsSheetBusy(false);
    }
  };

  const handleToggleSheetAutoSync = async (enabled: boolean) => {
    if (!isAdmin) return;
    sounds.playTap();
    const res = await setSheetAutoBackupEnabled(enabled, currentUser);
    if (res.meta) setSheetMeta(res.meta);
    if (res.ok) {
      setStatusMessage({
        type: 'info',
        text: enabled
          ? isBn
            ? 'Google Sheet অটো-ব্যাকআপ চালু করা হয়েছে।'
            : 'Google Sheet auto-backup enabled.'
          : isBn
            ? 'Google Sheet অটো-ব্যাকআপ বন্ধ করা হয়েছে।'
            : 'Google Sheet auto-backup paused.',
      });
    }
  };

  const handlePromptUnlinkSheet = () => {
    if (!isAdmin) return;
    sounds.playTap();
    setConfirmDialog({
      isOpen: true,
      title: isBn ? 'ব্যাকআপ Google Sheet লিংক ডিলিট করবেন?' : 'Remove Backup Sheet Link?',
      message: isBn
        ? 'অ্যাডমিন প্যানেল থেকে এই Google Sheet লিংকটি ডিলিট করলে অটো-ব্যাকআপ বন্ধ হবে। Google Drive-এর মূল শিট ফাইলটি মুছে যাবে না।'
        : 'Removing this link stops auto-backup to this Google Sheet. Your spreadsheet file in Google Drive will not be deleted.',
      actionType: 'unlink_sheet',
    });
  };

  const handleDownloadLocalJson = async () => {
    setIsBackingUp(true);
    try {
      const masterData = await collectMasterBackupData(currentUser);
      const jsonStr = JSON.stringify(masterData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().split('T')[0];
      a.href = url;
      a.download = `Protyasha_Local_Backup_${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const meta = computeBackupStats(masterData, 'local', googleUser?.email || undefined);
      saveStoredBackupMeta(meta);
      setBackupMeta(meta);

      sounds.playSuccess();
      setStatusMessage({
        type: 'success',
        text: isBn ? 'লোকাল ব্যাকআপ JSON ফাইল ডাউনলোড সম্পন্ন হয়েছে' : 'Local backup JSON downloaded',
      });
    } catch (e: any) {
      setStatusMessage({
        type: 'error',
        text: isBn ? `ডাউনলোড ব্যর্থ: ${e?.message}` : `Download failed: ${e?.message}`,
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleLocalFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error(isBn ? 'অকার্যকর ফাইল ফরম্যাট' : 'Invalid file format');
        }
        setConfirmDialog({
          isOpen: true,
          title: isBn ? 'লোকাল ফাইল থেকে রিস্টোর' : 'Restore from Local File',
          message: isBn
            ? `আপনি "${file.name}" নির্বাচন করেছেন। এই ফাইল থেকে সমস্ত ডেটাবেস ও হিসাব ফিরিয়ে আনতে চান?`
            : `You selected "${file.name}". Restore the complete database from this file?`,
          actionType: 'restore',
          restoreSource: 'local',
          targetJsonData: parsed,
        });
      } catch (err: any) {
        setStatusMessage({
          type: 'error',
          text: isBn ? `ফাইল পড়তে সমস্যা হয়েছে: ${err?.message}` : `Error parsing JSON: ${err?.message}`,
        });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const toggleAutoBackup = (enabled: boolean) => {
    sounds.playTap();
    setAutoBackupEnabled(enabled);
    persistAutoBackupEnabled(enabled);
    setStatusMessage({
      type: 'info',
      text: enabled
        ? isBn
          ? 'স্বয়ংক্রিয় ক্লাউড ব্যাকআপ চালু করা হয়েছে — প্রতিটি নতুন হিসাব স্বয়ংক্রিয়ভাবে সংরক্ষিত হবে।'
          : 'Auto backup enabled — changes will automatically sync to Cloud.'
        : isBn
          ? 'স্বয়ংক্রিয় ক্লাউড ব্যাকআপ বন্ধ করা হয়েছে।'
          : 'Auto backup disabled.',
    });
  };

  if (!isOpen) return null;

  const displayTxCount = liveStats?.transactionsCount ?? backupMeta?.transactionsCount ?? 0;
  const displayNotesCount = liveStats?.notesAndRecordsCount ?? backupMeta?.notesAndRecordsCount ?? 0;
  const displaySizeBytes = backupMeta?.sizeBytes || liveStats?.sizeBytes || 0;
  const isBackedUp = !!backupMeta?.lastBackupAt;
  const accountLabel =
    googleUser?.email ||
    backupMeta?.accountEmail ||
    (currentUser as any)?.gmail ||
    (isBn ? 'ক্লাউড সিংক সক্রিয় (সব ডিভাইস)' : 'Cross-Device Cloud Active');

  return (
    <div className="fixed inset-0 z-[75] bg-slate-50 dark:bg-slate-950 overflow-y-auto animate-in fade-in duration-150">
      {/* Sticky Minimal Top Header */}
      <header className="sticky top-0 z-20 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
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
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                {isBn ? 'ব্যাকআপ ও ফিরিয়ে আনা' : 'Backup & Restore'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isBn ? 'আপনার ব্যাকআপ দেখুন ও পরিচালনা করুন' : 'View and manage your backups'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              void refreshOverviewMetrics();
            }}
            disabled={isLoadingMeta}
            className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer active:scale-95"
            title={isBn ? 'রিফ্রেশ করুন' : 'Refresh'}
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingMeta ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Compact Navigation Tabs */}
        <div className="w-full px-4 sm:px-6 lg:px-10 pb-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: 'overview', labelBn: 'সারাংশ', labelEn: 'Overview', icon: Cloud },
            { id: 'sheets', labelBn: 'গুগল শিট', labelEn: 'Google Sheet', icon: Table2 },
            { id: 'drive', labelBn: 'গুগল ড্রাইভ', labelEn: 'Google Drive', icon: UploadCloud },
            { id: 'local', labelBn: 'লোকাল JSON', labelEn: 'Local JSON', icon: HardDrive },
            { id: 'security', labelBn: '২-লেয়ার সুরক্ষা', labelEn: '2-Layer Safety', icon: ShieldCheck },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setActiveTab(tab.id as any);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/25'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200/80 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isBn ? tab.labelBn : tab.labelEn}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-20 space-y-5">
        {/* Status Toast Alert */}
        {statusMessage && (
          <div
            className={`p-3.5 rounded-2xl text-xs flex items-center justify-between gap-2 animate-in fade-in duration-200 border ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : statusMessage.type === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                  : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : statusMessage.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              ) : (
                <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              )}
              <span className="font-semibold leading-relaxed">{statusMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW (Full-Screen 2-Column PC Layout + Real Cross-Device Cloud Snapshot) */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
            {/* Primary Backup Status Summary Card */}
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4">
              {/* Top Cloud + Account Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Cloud className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {isConnected ? 'Google Drive + Cloud' : isBn ? 'ক্লাউড সিংক ও ড্রাইভ' : 'Cloud Sync & Drive'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setIsAccountOptionsOpen(true);
                      }}
                      className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer mt-0.5 truncate max-w-full"
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isConnected ? 'bg-emerald-500' : 'bg-emerald-400 animate-pulse'}`} />
                      <span className="truncate">{accountLabel}</span>
                    </button>
                  </div>
                </div>

                {!isConnected && (
                  <button
                    type="button"
                    onClick={handleConnectDrive}
                    disabled={isAuthLoading}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer shrink-0 transition-colors"
                  >
                    {isAuthLoading ? (isBn ? 'যুক্ত হচ্ছে...' : 'Linking...') : isBn ? 'ড্রাইভ যুক্ত করুন' : 'Link Drive'}
                  </button>
                )}
              </div>

              {/* Status Pill Badge matching Screenshot 1 */}
              <div>
                <span
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-extrabold ${
                    isBackedUp
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {isBackedUp
                      ? isBn
                        ? 'সবকিছু ব্যাকআপ হয়ে গেছে'
                        : 'Everything is backed up'
                      : isBn
                        ? 'প্রথম ব্যাকআপ নেওয়ার জন্য প্রস্তুত'
                        : 'Ready for first backup'}
                  </span>
                </span>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800" />

              {/* Metrics List */}
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isBn ? 'সর্বশেষ ব্যাকআপ' : 'Last backup'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatLastBackupLabel(backupMeta?.lastBackupAt, isBn)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isBn ? 'ব্যাকআপের আকার' : 'Backup size'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatByteSize(displaySizeBytes, isBn)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isBn ? 'লেনদেন' : 'Transactions'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {isBn ? `${toBengaliNumber(displayTxCount)}টি রেকর্ড` : `${displayTxCount} records`}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isBn ? 'নোট, স্টাফ ও বেতন' : 'Notes, Staff & Payroll'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {isBn ? `${toBengaliNumber(displayNotesCount)}টি রেকর্ড` : `${displayNotesCount} records`}
                  </span>
                </div>

                <div className="pt-1 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <span>
                      {isBn
                        ? `স্বয়ংক্রিয় ব্যাকআপ · ${autoBackupEnabled ? 'চালু' : 'বন্ধ'}`
                        : `Auto backup · ${autoBackupEnabled ? 'On' : 'Off'}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoBackupEnabled}
                    onClick={() => toggleAutoBackup(!autoBackupEnabled)}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      autoBackupEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                        autoBackupEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Vibrant Green Primary CTA Button matching Screenshot 1 */}
            <button
              type="button"
              onClick={handleBackupNow}
              disabled={isBackingUp}
              className="w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-extrabold text-sm sm:text-base shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2.5 cursor-pointer active:scale-[0.99] transition-all disabled:opacity-60"
            >
              {isBackingUp ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>{isBn ? 'ব্যাকআপ সংরক্ষিত হচ্ছে...' : 'Backing up everything...'}</span>
                </>
              ) : (
                <>
                  <Cloud className="w-5 h-5" />
                  <span>{isBn ? 'এখনই ব্যাকআপ করুন' : 'Backup Now'}</span>
                </>
              )}
            </button>
            </div>

            {/* Right Column on PC: Restore & Transfer Assurance */}
            <div className="lg:col-span-5 space-y-4">
            {/* Bottom Card: ডেটা ফিরিয়ে আনুন */}
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isBn ? 'ডেটা ফিরিয়ে আনুন' : 'Restore Data'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {isBn
                    ? 'এই ডিভাইসের বা নতুন মোবাইলের বর্তমান ডেটা সমন্বয় করে সর্বশেষ ক্লাউড ব্যাকআপ থেকে সব হিসাব ফিরিয়ে আনা হবে'
                    : 'Restore all accounts and records to this or a new phone from the latest cloud backup snapshot'}
                </p>
              </div>

              <button
                type="button"
                onClick={handlePromptRestoreFromCloud}
                disabled={isRestoring}
                className="w-full py-3.5 px-4 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 dark:bg-rose-950/50 dark:hover:bg-rose-950/80 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition-all disabled:opacity-60"
              >
                {isRestoring ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{isBn ? 'ডেটা ফিরিয়ে আনা হচ্ছে...' : 'Restoring...'}</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>{isBn ? 'ডেটা ফিরিয়ে আনুন' : 'Restore Data'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Cross-Device Mobile Transfer Assurance Banner */}
            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4.5 h-4.5" />
              </div>
              <div className="text-xs space-y-1">
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  {isBn ? 'মোবাইল পরিবর্তন করলেও ডেটা হারাবে না' : 'Zero Data Loss When Changing Phones'}
                </p>
                <p className="text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed">
                  {isBn
                    ? 'আপনার সব লেনদেন রিয়েল-টাইম ক্লাউড ডেটাবেস + মাস্টার স্ন্যাপশটে থাকে। নতুন ফোনে লগইন করলেই ডেটা চলে আসবে, আর যেকোনো সময় "ডেটা ফিরিয়ে আনুন" দিয়ে সম্পূর্ণ অবস্থা রিস্টোর করতে পারবেন।'
                    : 'All records are synced to Firebase Cloud + Master Snapshot. Sign in on any new device to get your data or use Restore Data anytime.'}
                </p>
              </div>
            </div>

            {/* Quick Google Sheet Backup Mirror Summary Card */}
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/60 p-4 shadow-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Table2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {isBn ? 'গুগল শিট অটো-ব্যাকআপ' : 'Google Sheet Auto-Backup'}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {sheetMeta?.archiveId
                      ? isBn
                        ? `সংযুক্ত • সর্বশেষ: ${formatLastBackupLabel(sheetMeta.lastSyncedAt, true)}`
                        : `Linked • Last: ${formatLastBackupLabel(sheetMeta.lastSyncedAt, false)}`
                      : isBn
                        ? 'এখনো কোনো শিট যুক্ত নেই (অ্যাডমিন প্যানেল থেকে যুক্ত করুন)'
                        : 'Not linked yet (Admin only)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setActiveTab('sheets');
                }}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
              >
                {isBn ? 'ম্যানেজ' : 'Manage'}
              </button>
            </div>
            </div>
          </div>
        )}

        {/* TAB: GOOGLE SHEETS EXACT MIRROR BACKUP (ADMIN-ONLY LINK MANAGEMENT) */}
        {activeTab === 'sheets' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              {/* Main Google Sheet Connection Card */}
              <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-700 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <Table2 className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                        {isBn ? 'গুগল শিট মাস্টার ব্যাকআপ' : 'Google Sheet Master Backup'}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {isBn
                          ? 'Firebase-এর সব ডেটার হুবহু কপি শুধু ব্যাকআপ হিসেবে শিটে জমা থাকবে (পেইজ রিফ্রেশে শিট থেকে ডেটা দেখাবে না)।'
                          : 'Exact one-way copy of all Firebase data saved strictly for backup (never read back on page refresh).'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Google Sign-in Connect Prompt (Official GSI Style) */}
                {!isConnected ? (
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {isBn ? 'গুগল অ্যাকাউন্ট সংযুক্ত করুন' : 'Connect Google Account'}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {isBn
                          ? 'আপনার অনুমতি নিয়ে শিট তৈরি ও অটো-ব্যাকআপ আপডেট করতে Sign in with Google করুন।'
                          : 'Sign in with Google to grant permission to create and auto-update your backup sheet.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleConnectDrive}
                      disabled={isAuthLoading}
                      className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 font-bold text-xs shadow-xs hover:bg-slate-50 dark:hover:bg-slate-900 active:scale-[0.99] transition-all cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                      </svg>
                      <span>{isAuthLoading ? (isBn ? 'সংযুক্ত হচ্ছে...' : 'Signing in...') : 'Sign in with Google'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="font-bold text-emerald-900 dark:text-emerald-200 truncate">
                        {googleUser?.email || (isBn ? 'Google অ্যাকাউন্ট সংযুক্ত' : 'Google Account Connected')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleConnectDrive}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer shrink-0"
                    >
                      {isBn ? 'অ্যাকাউন্ট বদল' : 'Switch'}
                    </button>
                  </div>
                )}

                {/* Linked Sheet Status Summary */}
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      {isBn ? 'সংযুক্ত শিটের অবস্থা' : 'Linked Sheet Status'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        sheetMeta?.archiveId && sheetMeta.lastSyncStatus === 'success'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : sheetMeta?.archiveId && sheetMeta.lastSyncStatus === 'error'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : sheetMeta?.archiveId
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          sheetMeta?.archiveId && sheetMeta.lastSyncStatus === 'success'
                            ? 'bg-emerald-500'
                            : sheetMeta?.archiveId && sheetMeta.lastSyncStatus === 'error'
                              ? 'bg-rose-500'
                              : sheetMeta?.archiveId
                                ? 'bg-sky-500'
                                : 'bg-amber-500'
                        }`}
                      />
                      <span>
                        {sheetMeta?.archiveId
                          ? sheetMeta.lastSyncStatus === 'success'
                            ? isBn
                              ? 'সিঙ্ক সক্রিয়'
                              : 'Synced'
                            : sheetMeta.lastSyncStatus === 'error'
                              ? isBn
                                ? 'সিঙ্ক ত্রুটি'
                                : 'Sync Error'
                              : isBn
                                ? 'সংযুক্ত (সিঙ্ক অপেক্ষমাণ)'
                                : 'Linked (Pending)'
                          : isBn
                            ? 'কোনো শিট যুক্ত নেই'
                            : 'Not Linked'}
                      </span>
                    </span>
                  </div>

                  {sheetMeta?.archiveId ? (
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">{isBn ? 'শিটের নাম:' : 'Sheet Title:'}</span>
                        <span className="font-bold text-slate-900 dark:text-white truncate max-w-[220px]">
                          {sheetMeta.title || 'Protyasha Archive'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">{isBn ? 'সর্বশেষ অটো-ব্যাকআপ:' : 'Last Auto-Backup:'}</span>
                        <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatLastBackupLabel(sheetMeta.lastSyncedAt, isBn)}
                        </span>
                      </div>
                      {typeof sheetMeta.totalRowsSynced === 'number' && sheetMeta.totalRowsSynced > 0 && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">{isBn ? 'মোট সংরক্ষিত সারি:' : 'Total Rows Saved:'}</span>
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {isBn ? `${toBengaliNumber(sheetMeta.totalRowsSynced)} টি` : sheetMeta.totalRowsSynced}
                          </span>
                        </div>
                      )}
                      {sheetMeta.lastSyncError && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-2">
                          {sheetMeta.lastSyncError}
                        </p>
                      )}
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <a
                          href={sheetMeta.sheetUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-bold text-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{isBn ? 'Google Sheet খুলুন' : 'Open Google Sheet'}</span>
                        </a>
                        {isConnected && (
                          <button
                            type="button"
                            onClick={handleSyncSheetNow}
                            disabled={isSheetBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isSheetBusy ? 'animate-spin' : ''}`} />
                            <span>{isBn ? 'এখনই শিটে ব্যাকআপ নিন' : 'Sync Sheet Now'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? 'এখনো কোনো ব্যাকআপ Google Sheet যুক্ত করা হয়নি। নিচে অ্যাডমিন অপশন থেকে নতুন শিট তৈরি করুন অথবা লিংক যোগ করুন।'
                        : 'No backup Google Sheet is linked yet. Create a new sheet or paste a link below.'}
                    </p>
                  )}
                </div>

                {/* Admin-Only Sheet Link Management */}
                {isAdmin ? (
                  <div className="space-y-4 pt-1">
                    {/* Auto-backup toggle */}
                    <div className="flex items-center justify-between gap-3 py-2 border-y border-slate-100 dark:border-slate-800">
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {isBn ? 'গুগল শিট অটো-ব্যাকআপ' : 'Automatic Sheet Backup'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isBn
                            ? 'Firebase-এ যেকোনো ডেটা যোগ/পরিবর্তন হলেই স্বয়ংক্রিয়ভাবে শিটে হুবহু কপি হবে'
                            : 'Automatically mirrors every Firebase change into the linked sheet'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={sheetMeta?.autoSyncEnabled !== false}
                        onClick={() => handleToggleSheetAutoSync(!(sheetMeta?.autoSyncEnabled !== false))}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                          sheetMeta?.autoSyncEnabled !== false ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                            sheetMeta?.autoSyncEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* 1-Click Auto Create & Link New Sheet */}
                    <button
                      type="button"
                      onClick={handleCreateAndLinkSheet}
                      disabled={isSheetBusy || !isConnected}
                      className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
                    >
                      <PlusCircle className="w-4.5 h-4.5" />
                      <span>
                        {isSheetBusy
                          ? isBn
                            ? 'প্রসেস হচ্ছে...'
                            : 'Processing...'
                          : isBn
                            ? 'নতুন Google Sheet বানিয়ে অটো-ব্যাকআপ যুক্ত করুন'
                            : 'Create New Google Sheet & Link Auto-Backup'}
                      </span>
                    </button>

                    {/* Change / Paste Custom Sheet Link */}
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                        {isBn ? 'শিট লিংক পরিবর্তন বা যোগ করুন (শুধু অ্যাডমিন)' : 'Change or Add Sheet Link (Admin Only)'}
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="url"
                            value={sheetLinkInput}
                            onChange={(e) => setSheetLinkInput(e.target.value)}
                            placeholder="https://docs.google.com/spreadsheets/d/..."
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleSaveCustomSheetLink}
                          disabled={isSheetBusy || !sheetLinkInput.trim()}
                          className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer hover:opacity-90 disabled:opacity-50 shrink-0"
                        >
                          {isBn ? 'লিংক সেভ করুন' : 'Save Link'}
                        </button>
                      </div>
                    </div>

                    {/* Delete / Unlink Sheet Link Button */}
                    {sheetMeta?.archiveId && (
                      <button
                        type="button"
                        onClick={handlePromptUnlinkSheet}
                        disabled={isSheetBusy}
                        className="w-full py-2.5 px-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Unlink className="w-4 h-4" />
                        <span>{isBn ? 'শিট লিংক ডিলিট করুন (আনলিঙ্ক)' : 'Remove Sheet Link'}</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span className="font-semibold">
                      {isBn
                        ? 'Google Sheet ব্যাকআপ লিংক তৈরি, পরিবর্তন বা ডিলিট করার অনুমতি শুধু প্রধান অ্যাডমিনের আছে।'
                        : 'Only the primary admin can create, change, or remove the backup Google Sheet link.'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Exact 17-Tab Mirror Info */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 shadow-sm space-y-3">
                <div className="flex items-center gap-2.5">
                  <Database className="w-5 h-5 text-emerald-600" />
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? `যে ${toBengaliNumber(ARCHIVE_TAB_LABELS.length)}টি পেজে হুবহু কপি জমা হয়` : `${ARCHIVE_TAB_LABELS.length} Mirrored Sheet Tabs`}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {isBn
                    ? 'Firebase-এর প্রতিটি কালেকশন আলাদা ট্যাবে সাজানো থাকে এবং শেষ ট্যাবটিতে (ফায়ারবেস মিরর) প্রতিটি ডকুমেন্টের হুবহু JSON কপি সংরক্ষিত থাকে।'
                    : 'Every Firestore collection is written to its own organized tab, plus a complete raw JSON mirror tab.'}
                </p>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {ARCHIVE_TAB_LABELS.map((label) => (
                    <div
                      key={label}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60 text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate"
                    >
                      {label}
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 p-4 text-xs text-sky-900 dark:text-sky-200 space-y-1">
                <p className="font-extrabold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>{isBn ? 'একমুখী ব্যাকআপ নিশ্চয়তা' : 'Strict One-Way Backup'}</span>
                </p>
                <p className="leading-relaxed opacity-90">
                  {isBn
                    ? 'সাইট বা অ্যাপ রিফ্রেশ করলে কখনোই Google Sheet থেকে ডেটা লোড হবে না। লাইভ অ্যাপ চলে Firebase থেকে, আর Google Sheet-এ শুধু হুবহু ব্যাকআপ জমা থাকবে।'
                    : 'Refreshing the app never reads data from Google Sheets. Live data comes strictly from Firebase while Google Sheets acts purely as a backup mirror.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: GOOGLE DRIVE BACKUP & RESTORE */}
        {activeTab === 'drive' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <UploadCloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-slate-900 dark:text-white">
                      {isBn ? 'গুগল ড্রাইভ মাস্টার ব্যাকআপ' : 'Google Drive Master Backup'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isConnected
                        ? googleUser?.email
                        : isBn
                          ? 'ড্রাইভে আলাদা JSON কপি রাখতে জিমেইল যুক্ত করুন'
                          : 'Link Gmail to store Drive JSON snapshots'}
                    </p>
                  </div>
                </div>

                {isConnected ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAccountOptionsOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs cursor-pointer flex items-center gap-1"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>{isBn ? 'অপশন' : 'Options'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDisconnectDrive}
                      className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs cursor-pointer"
                    >
                      {isBn ? 'বিচ্ছিন্ন' : 'Disconnect'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleConnectDrive}
                    disabled={isAuthLoading}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {isAuthLoading ? (isBn ? 'কানেক্ট হচ্ছে...' : 'Connecting...') : isBn ? 'গুগল ড্রাইভ কানেক্ট' : 'Connect Google Drive'}
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-sky-600 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {isBn ? 'দৈনিক নির্দিষ্ট সময়ে ড্রাইভ শিডিউল' : 'Daily Scheduled Backup'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {isBn ? 'প্রতিদিন নির্দিষ্ট সময়ে স্বয়ংক্রিয় ব্যাকআপ' : 'Automatic daily snapshot time'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {scheduledBackupEnabled && (
                    <input
                      type="time"
                      value={scheduledBackupTime}
                      onChange={(e) => handleTimeChange(e.target.value)}
                      className="px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-900 dark:text-white"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => handleToggleScheduledBackup(!scheduledBackupEnabled)}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                      scheduledBackupEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                        scheduledBackupEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Drive File History List */}
            <div className="lg:col-span-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{isBn ? 'গুগল ড্রাইভে সংরক্ষিত ব্যাকআপসমূহ' : 'Saved Google Drive Backups'}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    {isBn ? `${toBengaliNumber(driveBackups.length)} টি` : driveBackups.length}
                  </span>
                </h4>
                {isConnected && (
                  <button
                    type="button"
                    onClick={loadBackupList}
                    disabled={isLoadingBackups}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoadingBackups ? 'animate-spin' : ''}`} />
                  </button>
                )}
              </div>

              {!isConnected ? (
                <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                  <Cloud className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'ড্রাইভ ফাইল দেখতে উপরে "গুগল ড্রাইভ কানেক্ট" করুন। (Firebase ক্লাউড স্ন্যাপশট কানেক্ট ছাড়াও "সারাংশ" ট্যাবে সচল আছে)'
                      : 'Connect Google Drive to browse files. Cloud Snapshot works automatically in Overview.'}
                  </p>
                </div>
              ) : isLoadingBackups ? (
                <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
                  <span>{isBn ? 'ড্রাইভ ফাইল স্ক্যান হচ্ছে...' : 'Scanning Drive files...'}</span>
                </div>
              ) : driveBackups.length === 0 ? (
                <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40 text-center text-xs text-slate-500">
                  {isBn ? 'এখনো কোনো ড্রাইভ ফাইল পাওয়া যায়নি' : 'No Drive backup files found yet'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {driveBackups.map((file) => {
                    const createdDate = file.createdTime
                      ? new Date(file.createdTime).toLocaleString(isBn ? 'bn-BD' : 'en-US', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—';
                    const sizeKb = file.size ? `${(Number(file.size) / 1024).toFixed(1)} KB` : '—';
                    return (
                      <div key={file.id} className="p-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h5 className="font-bold text-slate-900 dark:text-white truncate text-xs">{file.name}</h5>
                            <p className="text-[10px] text-slate-500">
                              {createdDate} · {sizeKb}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePromptRestoreFromDrive(file)}
                            disabled={isRestoring}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{isBn ? 'রিস্টোর' : 'Restore'}</span>
                          </button>
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handlePromptDeleteDriveFile(file)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: LOCAL OFFLINE JSON BACKUP & RESTORE */}
        {activeTab === 'local' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-4 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 flex items-center justify-center shrink-0">
                  <Download className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                    {isBn ? 'অফলাইন JSON ফাইল ডাউনলোড' : 'Download Offline JSON File'}
                  </h4>
                  <p className="text-slate-500 dark:text-slate-400 text-xs mt-0.5 leading-relaxed">
                    {isBn
                      ? 'সব লেনদেন, স্টাফ, বেতন ও সেটিংসের একটি পূর্ণাঙ্গ JSON ফাইল সরাসরি ফোনে বা কম্পিউটারে সংরক্ষণ করুন।'
                      : 'Download a full master JSON copy directly to your phone or computer storage.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDownloadLocalJson}
                disabled={isBackingUp}
                className="w-full py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>{isBn ? 'ফোনে ব্যাকআপ JSON ডাউনলোড করুন' : 'Download Backup File (.json)'}</span>
              </button>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-4 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                    {isBn ? 'JSON ফাইল থেকে রিস্টোর' : 'Upload JSON & Restore'}
                  </h4>
                  <p className="text-slate-500 dark:text-slate-400 text-xs mt-0.5 leading-relaxed">
                    {isBn
                      ? 'আগের ডাউনলোড করা ব্যাকআপ ফাইল নির্বাচন করে যেকোনো নতুন ফোনে সব ডেটা ফিরিয়ে আনুন।'
                      : 'Select any saved JSON backup file to restore everything onto this or a new phone.'}
                  </p>
                </div>
              </div>

              <label className="w-full py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors">
                <FileText className="w-4 h-4 text-amber-600" />
                <span>{isBn ? 'JSON ব্যাকআপ ফাইল নির্বাচন করুন' : 'Choose JSON Backup File'}</span>
                <input type="file" accept=".json" onChange={handleLocalFileUpload} className="hidden" />
              </label>
            </div>
          </div>
        )}

        {/* TAB 4: 2-LAYER SECURITY */}
        {activeTab === 'security' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
            <div className="p-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 flex items-start gap-3 shadow-sm">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 font-bold">
                ১
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  {isBn ? 'লেয়ার ১: রিয়েল-টাইম ক্লাউড ডাটাবেস + স্ন্যাপশট' : 'Layer 1: Real-Time Cloud DB + Snapshot'}
                </h4>
                <p className="text-slate-600 dark:text-slate-300 text-xs mt-1 leading-relaxed">
                  {isBn
                    ? 'প্রতিটি এন্ট্রি সাথে সাথে ফায়ারবেস ক্লাউডে সংরক্ষিত হয় এবং স্বয়ংক্রিয় ব্যাকআপ চালু থাকলে মাস্টার স্ন্যাপশট আপডেট হয়। তাই মোবাইল হারালেও বা বদলালেও কোনো তথ্য হারায় না।'
                    : 'Every entry syncs instantly to Firebase Cloud + Master Snapshot so switching devices never loses data.'}
                </p>
              </div>
            </div>

            <div className="p-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 flex items-start gap-3 shadow-sm">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 font-bold">
                ২
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  {isBn ? 'লেয়ার ২: গুগল ড্রাইভ + অফলাইন JSON' : 'Layer 2: Google Drive + Offline JSON'}
                </h4>
                <p className="text-slate-600 dark:text-slate-300 text-xs mt-1 leading-relaxed">
                  {isBn
                    ? 'অতিরিক্ত নিরাপত্তার জন্য আপনার ব্যক্তিগত গুগল ড্রাইভের Admin_Backups ফোল্ডারে ও লোকাল ফাইলে আলাদা কপি রাখতে পারবেন।'
                    : 'Keep redundant JSON copies in your Google Drive Admin_Backups folder and local device storage.'}
                </p>
              </div>
            </div>

            <div className="p-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-2 shadow-sm">
              <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-bold">
                <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{isBn ? 'গোপনীয়তা ও প্রাইভেসির নিশ্চয়তা' : 'Privacy Guarantee'}</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {isBn
                  ? 'ড্রাইভে শুধুমাত্র এই অ্যাপের তৈরি ব্যাকআপ ফাইলের অ্যাক্সেস নেওয়া হয়; আপনার ব্যক্তিগত অন্য কোনো ফাইলে অ্যাপের কোনো প্রবেশাধিকার নেই।'
                  : 'Uses minimal drive.file scope so only backups created by this app are accessed.'}
              </p>
            </div>
          </div>
        )}
      </main>

      {/* CONFIRMATION DIALOG */}
      {confirmDialog.isOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4">
            <div
              className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
                confirmDialog.actionType === 'restore'
                  ? 'bg-amber-100 text-amber-600 dark:bg-amber-950/60'
                  : 'bg-rose-100 text-rose-600 dark:bg-rose-950/60'
              }`}
            >
              {confirmDialog.actionType === 'restore' ? (
                <AlertTriangle className="w-7 h-7" />
              ) : (
                <Trash2 className="w-7 h-7" />
              )}
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">{confirmDialog.title}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                {confirmDialog.message}
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
                disabled={isRestoring || isSheetBusy}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmAction}
                disabled={isRestoring || isSheetBusy}
                className={`flex-1 py-2.5 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                  confirmDialog.actionType === 'restore'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isRestoring || isSheetBusy ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      {confirmDialog.actionType === 'unlink_sheet'
                        ? isBn
                          ? 'ডিলিট হচ্ছে...'
                          : 'Removing...'
                        : isBn
                          ? 'রিস্টোর হচ্ছে...'
                          : 'Processing...'}
                    </span>
                  </>
                ) : (
                  <span>
                    {confirmDialog.actionType === 'restore'
                      ? isBn
                        ? 'হ্যাঁ, ফিরিয়ে আনুন'
                        : 'Confirm Restore'
                      : confirmDialog.actionType === 'unlink_sheet'
                        ? isBn
                          ? 'হ্যাঁ, লিংক ডিলিট করুন'
                          : 'Remove Link'
                        : isBn
                          ? 'হ্যাঁ, মুছে ফেলুন'
                          : 'Confirm Delete'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GMAIL ACCOUNT OPTIONS POPUP */}
      {isAccountOptionsOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isBn ? 'জিমেইল ও ক্লাউড একাউন্ট' : 'Gmail & Cloud Account'}
                  </h3>
                  <p className="text-[11px] text-slate-500">{isBn ? 'প্রত্যাশা ডিজিটাল পোর্টাল' : 'Protyasha Digital Portal'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAccountOptionsOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isConnected ? (
              <div className="space-y-2.5">
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0">
                    {googleUser?.email ? googleUser.email.charAt(0).toUpperCase() : 'G'}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                      {googleUser?.displayName || 'Google Drive Account'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                      {googleUser?.email}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setIsAccountOptionsOpen(false);
                    await handleConnectDrive();
                  }}
                  className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <span>{isBn ? 'অন্য জিমেইল পরিবর্তন করুন' : 'Switch Gmail Account'}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setIsAccountOptionsOpen(false);
                    await handleDisconnectDrive();
                  }}
                  className="w-full p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 flex items-center justify-between text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                >
                  <span>{isBn ? 'ড্রাইভ সংযোগ বিচ্ছিন্ন করুন' : 'Disconnect Drive'}</span>
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-center">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isBn
                    ? 'গুগল ড্রাইভে আলাদা ফাইল কপি সংরক্ষণ করতে জিমেইল কানেক্ট করুন।'
                    : 'Connect Gmail to also mirror backups into your Google Drive.'}
                </p>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 text-left">
                  <p className="font-bold mb-0.5">⚠️ লক্ষ্য করুন:</p>
                  <p>{isBn ? 'গুগল সাইন-ইন করার সময় "Google hasn\'t verified this app" বা কোনো ওয়ার্নিং দেখালে ভয়ের কিছু নেই। এগিয়ে যেতে কেবল Continue (অথবা Advanced -> Go to...) এ ক্লিক করুন।' : 'If Google shows "Google hasn\'t verified this app", simply click Continue or Advanced to proceed safely.'}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setIsAccountOptionsOpen(false);
                    await handleConnectDrive();
                  }}
                  className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
                >
                  {isBn ? 'গুগল দিয়ে জিমেইল কানেক্ট করুন' : 'Sign in with Google'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
