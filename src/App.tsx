import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  cloudDelete,
  CloudOperationType,
  cloudSet,
  type CloudWriteOutcome,
  loadDeviceSession,
  loadFirebase,
  loadFirestore,
  reportCloudError,
  warmCloudCore
} from './utils/cloudBridge';
import { 
  Language, 
  Transaction, 
  UserSession, 
  AppUser,
  FooterConfig, 
  AuditLog, 
  NotificationItem, 
  PaymentChannel, 
  BannerAd,
  StaffAccount,
  ServiceStatusConfig,
  QuickHisabOwner,
  SupportTicket,
  StaffAttendanceRecord,
  PopupNotice,
  PopupNoticeAcknowledgement,
  SubAdminPermissionKey,
  SubAdminPermissions,
  RecycleBinItem,
  IpAccessLog,
  AppPresenceRecord,
  SecurityThreatLog,
  SecurityBlocklistConfig,
  SystemLockConfig,
  DEFAULT_SYSTEM_LOCK_CONFIG,
  LoginThemeConfig
} from './types';
import {
  DEFAULT_LOGIN_THEME_CONFIG,
  LOGIN_LOGO_IMAGE_KEY,
  LOGIN_THEME_STORAGE_KEY,
  mergeLoginThemeConfig
} from './data/loginTemplates';
import type { DeviceSessionRecord } from './utils/deviceSession';
import { 
  initialNotifications, 
  initialFooterConfig,
  initialBanners,
  initialPaymentChannels,
  initialQuickHisabOwners,
  initialAppUsers
} from './data/initialData';
import { sounds } from './utils/audio';
import { formatCurrency } from './utils/formatters';
import { savePersistentImage, getPersistentImage, getSyncPersistentImage, deletePersistentImage } from './utils/imageStorage';
import {
  cancelLiveFastingBarNotification,
  registerFcmDevice,
  sendFcmNotification,
  showDeviceBarNotification,
  showNotificationItemInDeviceBar,
  syncBackgroundWorkerSchedule,
  syncLiveFastingBarNotification,
  updateRegisteredFcmDistrictMeta,
} from './utils/fcmClient';
import { buildCardPayloadFromNotificationItem } from './utils/notificationCardRenderer';
import { ArrowLeft, ExternalLink, Lock, RefreshCw, ShieldAlert, Trash2, Wifi, WifiOff, Zap } from 'lucide-react';
import {
  clearOfflineSyncQueue,
  getOfflineQueueCount,
  isDeviceEffectivelyOffline,
  mergePendingCollectionDocs,
  OFFLINE_ENTRY_QUEUED_EVENT,
  OFFLINE_SYNC_COMPLETE_EVENT,
  subscribeOfflineQueue
} from './utils/offlineSyncQueue';
import { probeRealInternetConnectivity, warmOfflineAppShell } from './utils/offlineShellWarmup';
import {
  deleteStaffInSheet,
  deleteStaffTxInSheet,
  fetchStaffFromSheet,
  isStaffSheetFirstReadActive,
  mergeStaffWithSheetPreserveAvatars,
  subscribeStaffSheetConfig,
  syncStaffToSheet
} from './utils/staffSheetSync';
import {
  bulkUpsertAttendanceToSheet,
  deleteAttendanceInSheet,
  fetchAttendanceFromSheet,
  isAttendanceSheetFirstReadActive,
  isAttendanceSheetSyncActive,
  loadCachedAttendanceRecords,
  loadLocalAttendanceSheetConfig,
  subscribeAttendanceSheetConfig,
  upsertAttendanceToSheet
} from './utils/attendanceSheetSync';

// Core initial-screen components
import { Header, HeaderTopBar, ScenicLandscapeBanner } from './components/Header';
import { BalanceCard } from './components/BalanceCard';
import { PrimaryFeatureCards, OperationsHubCards } from './components/PrimaryFeatureCards';
import { PromoCarousel } from './components/PromoCarousel';
import { QuickChannels } from './components/QuickChannels';
import { BottomNav, TabId } from './components/BottomNav';
import { clearTrackFromCurrentUrl, extractTrackTicketIdFromLocation } from './components/TicketTrackingHelpers';
import { showConfirm, showToast } from './utils/uiFeedback';
import {
  APPEARANCE_CHANGED_EVENT,
  initAppearanceSystem,
  loadAppearanceSettings,
  resolveEffectiveDark,
  saveAndApplyAppearance
} from './utils/appTheme';
import {
  applyUiDesignToDom,
  loadUiDesignConfig,
  mergeUiDesignConfig,
  saveAndApplyUiDesign,
  UiDesignConfig
} from './utils/uiDesignPresets';
import { applyCloudSheetOverrides } from './portals/billManager/constants';
import { lazyWithRetry } from './utils/lazyWithRetry';

const TransactionList = lazyWithRetry(() =>
  import('./components/TransactionList').then((m) => ({ default: m.TransactionList }))
);

const LoginView = lazyWithRetry(() =>
  import('./components/LoginView').then((m) => ({ default: m.LoginView }))
);
const PinResetPage = lazyWithRetry(() =>
  import('./components/PinResetPage').then((m) => ({ default: m.PinResetPage }))
);

// Lazy confetti trigger so canvas-confetti is zero bytes on initial boot
const triggerConfetti = (opts: Record<string, any>) => {
  import('canvas-confetti')
    .then((mod) => {
      const fn = mod.default || (mod as any);
      if (typeof fn === 'function') fn(opts);
    })
    .catch(() => {});
};

// On-demand lazy chunks for heavy views, modals, and sub-portals (fast mobile boot with automatic retry)
const TransactionDetailPage = lazyWithRetry(() =>
  import('./components/TransactionDetailPage').then((m) => ({ default: m.TransactionDetailPage }))
);
const ReceiptModal = lazyWithRetry(() =>
  import('./components/ReceiptModal').then((m) => ({ default: m.ReceiptModal }))
);
const EntryModal = lazyWithRetry(() =>
  import('./components/EntryModal').then((m) => ({ default: m.EntryModal }))
);
const NotificationsModal = lazyWithRetry(() =>
  import('./components/NotificationsModal').then((m) => ({ default: m.NotificationsModal }))
);
const NotificationDetailModal = lazyWithRetry(() =>
  import('./components/NotificationDetailModal').then((m) => ({ default: m.NotificationDetailModal }))
);
const ServiceNoticeModal = lazyWithRetry(() =>
  import('./components/ServiceNoticeModal').then((m) => ({ default: m.ServiceNoticeModal }))
);
const ProfileView = lazyWithRetry(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const RecycleBinModal = lazyWithRetry(() =>
  import('./components/RecycleBinModal').then((m) => ({ default: m.RecycleBinModal }))
);
const AuditLogModal = lazyWithRetry(() =>
  import('./components/AuditLogModal').then((m) => ({ default: m.AuditLogModal }))
);
const FooterSettingsModal = lazyWithRetry(() =>
  import('./components/FooterSettingsModal').then((m) => ({ default: m.FooterSettingsModal }))
);
const LoginThemeManagerModal = lazyWithRetry(() =>
  import('./components/LoginThemeManagerModal').then((m) => ({ default: m.LoginThemeManagerModal }))
);
const UiDesignManagerModal = lazyWithRetry(() =>
  import('./components/UiDesignManagerModal').then((m) => ({ default: m.UiDesignManagerModal }))
);
const ChangePinModal = lazyWithRetry(() =>
  import('./components/ChangePinModal').then((m) => ({ default: m.ChangePinModal }))
);
const ReportModal = lazyWithRetry(() =>
  import('./components/ReportModal').then((m) => ({ default: m.ReportModal }))
);
const ComprehensiveReportModal = lazyWithRetry(() =>
  import('./components/ComprehensiveReportModal').then((m) => ({ default: m.ComprehensiveReportModal }))
);
const BannerManagerModal = lazyWithRetry(() =>
  import('./components/BannerManagerModal').then((m) => ({ default: m.BannerManagerModal }))
);
const HeroCoverEditorModal = lazyWithRetry(() =>
  import('./components/HeroCoverEditorModal').then((m) => ({ default: m.HeroCoverEditorModal }))
);
const ChannelManagerModal = lazyWithRetry(() =>
  import('./components/ChannelManagerModal').then((m) => ({ default: m.ChannelManagerModal }))
);
const UserManagementModal = lazyWithRetry(() =>
  import('./components/UserManagementModal').then((m) => ({ default: m.UserManagementModal }))
);
const WeatherModal = lazyWithRetry(() =>
  import('./components/WeatherModal').then((m) => ({ default: m.WeatherModal }))
);
const PrayerTimesModal = lazyWithRetry(() =>
  import('./components/PrayerTimesModal').then((m) => ({ default: m.PrayerTimesModal }))
);
const StaffManagerModal = lazyWithRetry(() =>
  import('./components/StaffManagerModal').then((m) => ({ default: m.StaffManagerModal }))
);
const ServiceManagerModal = lazyWithRetry(() =>
  import('./components/ServiceManagerModal').then((m) => ({ default: m.ServiceManagerModal }))
);
const SystemLockPopup = lazyWithRetry(() =>
  import('./components/SystemLockPopup').then((m) => ({ default: m.SystemLockPopup }))
);
const QuickHisabModal = lazyWithRetry(() =>
  import('./components/QuickHisabModal').then((m) => ({ default: m.QuickHisabModal }))
);
const DriveBackupModal = lazyWithRetry(() =>
  import('./components/DriveBackupModal').then((m) => ({ default: m.DriveBackupModal }))
);
const SupportTicketModal = lazyWithRetry(() =>
  import('./components/SupportTicketModal').then((m) => ({ default: m.SupportTicketModal }))
);
const PublicTicketTracker = lazyWithRetry(() =>
  import('./components/PublicTicketTracker').then((m) => ({ default: m.PublicTicketTracker }))
);
const StaffAttendanceModal = lazyWithRetry(() =>
  import('./components/StaffAttendanceModal').then((m) => ({ default: m.StaffAttendanceModal }))
);
const AdminPopupNoticeModal = lazyWithRetry(() =>
  import('./components/AdminPopupNoticeModal').then((m) => ({ default: m.AdminPopupNoticeModal }))
);
const UserPopupNoticeModal = lazyWithRetry(() =>
  import('./components/UserPopupNoticeModal').then((m) => ({ default: m.UserPopupNoticeModal }))
);
const AiAssistantModal = lazyWithRetry(() =>
  import('./components/AiAssistantModal').then((m) => ({ default: m.AiAssistantModal }))
);
const AppGuideModal = lazyWithRetry(() =>
  import('./components/AppGuideModal').then((m) => ({ default: m.AppGuideModal }))
);
const HelpCenterModal = lazyWithRetry(() =>
  import('./components/HelpCenterModal').then((m) => ({ default: m.HelpCenterModal }))
);
const InAppUpdatePopup = lazyWithRetry(() =>
  import('./components/InAppUpdatePopup').then((m) => ({ default: m.InAppUpdatePopup }))
);
import type { AiEntryPayload } from './components/AiAssistantModal';
const AyByayPortal = lazyWithRetry(() =>
  import('./portals/ayByay/App').then((m) => ({ default: m.AyByayPortal }))
);
const BillManagerPortal = lazyWithRetry(() =>
  import('./portals/billManager/BillManagerPortal').then((m) => ({ default: m.BillManagerPortal }))
);
import type { WeatherData, DistrictInfo } from './utils/weatherService';
import type { PrayerTimings } from './utils/prayerTimeService';
import { PullToRefresh } from './components/PullToRefresh';
import { safeStorage } from './utils/safeStorage';
import {
  canAddTransactions,
  canModifyOwnedRecord,
  canModifySupportTicket,
  canModifyTransaction,
  getActorStamp,
  getStaffAttendanceLockState,
  hasSubAdminPermission,
  isTransactionOwner,
  isLoggedInSession,
  isSupportTicketOwner,
  normalizePhoneNumber
} from './utils/permissions';
import { saveStoredUser, getStoredUsers } from './utils/userStorage';
import {
  sanitizeStaffForFirestore,
  broadcastStaffAccounts,
  broadcastStaffLinks,
  buildAttendanceResolver,
  deduplicateStaffAccounts,
  findMatchedStaffForUser,
  isStaffOrAdminUser,
  normalizeAttendanceRecord,
  readCachedStaffLinks,
  resolveStaffForLoginUser,
  sanitizeAttendanceForRules,
  syncAccountProfileEverywhere,
  syncMainLoginStaffSession,
  syncRemoteDeletedStaffIds,
  syncStaffPinEverywhere,
  syncUsersCollectionToNonStaffRefs,
  reconcileSubAdminsOutOfStaffDirectory,
  getDeletedStaffIds,
  mergeRemoteDeletedStaffIds,
  recordDeletedStaffIds,
  unmarkDeletedStaffId
} from './utils/staffSync';
import {
  archiveToRecycleBin,
  broadcastRecycleBin,
  buildRecycleBinId,
  clearMainTxDeletedAtMap,
  emptyRecycleBinItemsFromCloud,
  getRecycleBinRetentionInfo,
  isRecycleBinItemExpired,
  purgeExpiredRecycleBinEntries,
  readCachedRecycleBin,
  readMainTxDeletedAtMap,
  recordMainTxDeletedAt,
  removeMainTxDeletedAt,
  removeRecycleBinItemFromCloud,
  resolveMainTxDeletedAt,
  restoreRecycleBinItem,
  sanitizeTransactionForFirestore
} from './utils/recycleBin';
import { isActualStaffAccount, isOwnerRoleAccount, isSubAdminOrAdminRoleText } from './utils/ownerDueSync';
import type { UpdateCheckResult } from './utils/appVersion';
import {
  isNotificationWithinRetention,
  MAX_CLOUD_NOTIFICATIONS,
  MAX_LOCAL_NOTIFICATIONS,
  pruneNotificationsLast30Days
} from './utils/notificationRetention';

const DEFAULT_BOOT_DISTRICT: DistrictInfo = {
  nameBn: 'জামালপুর',
  nameEn: 'Jamalpur',
  divisionBn: 'ময়মনসিংহ',
  lat: 24.9375,
  lon: 89.9377
};

// Per-device automated location/system alerts stay strictly local so multi-district users never overwrite each other in Firestore
const isLocalAutoNotification = (n: NotificationItem): boolean => {
  if (!n) return false;
  if (n.isGlobal) return false;
  const id = String(n.id || '');
  return Boolean(
    n.isFastingAlert ||
    n.isPrayerAlert ||
    n.isWeatherAlert ||
    id.startsWith('fasting_') ||
    id.startsWith('prayer_') ||
    id.startsWith('weather-') ||
    id.startsWith('app-update-') ||
    id.startsWith('app-features-')
  );
};

const mergeCloudAndLocalNotifications = (
  cloudList: NotificationItem[],
  existingList: NotificationItem[]
): NotificationItem[] => {
  const localOnly = existingList.filter(isLocalAutoNotification);
  const cloudBroadcasts = cloudList.filter(n => n && !isLocalAutoNotification(n));
  const seen = new Set<string>();
  const merged: NotificationItem[] = [];
  for (const item of [...localOnly, ...cloudBroadcasts]) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return pruneNotificationsLast30Days(merged, MAX_LOCAL_NOTIFICATIONS);
};

const getStablePopupAckUserKey = (u: UserSession | null): string => {
  if (u && u.role !== 'visitor') {
    const raw = String(u.id || u.phone || u.role || 'member');
    const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    if (cleaned) return cleaned;
  }
  try {
    const existing = safeStorage.getItem('protyasha_device_ack_id');
    if (existing && /^[a-zA-Z0-9_-]+$/.test(existing)) return existing;
    const generated = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    safeStorage.setItem('protyasha_device_ack_id', generated);
    return generated;
  } catch {
    return 'guest_device';
  }
};

export default function App() {
  // Language
  const [lang, setLang] = useState<Language>(() => {
    return (safeStorage.getItem('protyasha_lang') as Language) || 'bn';
  });
  const langRef = useRef<Language>(lang);
  langRef.current = lang;

  // Theme (managed by central appTheme engine, mirrored here for legacy child props)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return resolveEffectiveDark(loadAppearanceSettings().style) ? 'dark' : 'light';
  });

  // Active Tab (4 tabs: home, transactions, ledger, profile)
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const tabHistoryRef = useRef<TabId[]>([]);

  // Global month/year filter state
  // Global month/year filter state
  const [currentMonthIndex, setCurrentMonthIndex] = useState(new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());

  // User Session: Persistent from safeStorage
  const [user, setUser] = useState<UserSession | null>(() => {
    const saved = safeStorage.getItem('protyasha_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (isLoggedInSession(parsed)) {
          return parsed;
        }
      } catch {
        return null;
      }
    }
    return null;
  });

  const userRef = useRef<UserSession | null>(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    document.body.classList.add('app-ready');
    setTimeout(() => {
      void registerFcmDevice(
        {
          userId: userRef.current?.id,
          role: userRef.current?.role,
        },
        true
      );
    }, 2500);
    const rafId = typeof requestAnimationFrame !== 'undefined'
      ? requestAnimationFrame(() => setTimeout(warmCloudCore, 0))
      : window.setTimeout(warmCloudCore, 0);
    return () => {
      if (typeof rafId === 'number' && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubDriveAuth: (() => void) | null = null;
    let unsubArchive: (() => void) | null = null;
    const timer = setTimeout(() => {
      Promise.all([import('./utils/googleDrive'), import('./utils/cloudArchiveSync')])
        .then(([{ initDriveAuth }, { initSilentCloudArchiveListener, scheduleSilentCloudArchiveSync }]) => {
          if (!active) return;
          unsubDriveAuth = initDriveAuth(() => {
            scheduleSilentCloudArchiveSync(500);
          });
          unsubArchive = initSilentCloudArchiveListener(() => userRef.current);
        })
        .catch(() => {});
    }, 1200);
    return () => {
      active = false;
      clearTimeout(timer);
      if (unsubDriveAuth) unsubDriveAuth();
      if (unsubArchive) unsubArchive();
    };
  }, [Boolean(user)]);

  // Show Login/Register page: If user is not logged in, show Login page by default!
  const [isLoginOpen, setIsLoginOpen] = useState(() => {
    const savedUser = safeStorage.getItem('protyasha_user');
    if (savedUser) {
      try {
        const u = JSON.parse(savedUser);
        if (isLoggedInSession(u)) return false;
      } catch {}
    }
    return true; // Keep user on login page by default when not logged in
  });

  // Notice shown on Login screen if forced out by single-device lock or admin action
  const [sessionNotice, setSessionNotice] = useState<string>('');
  const [isPinResetOpen, setIsPinResetOpen] = useState(false);
  const [pinResetInitialPhone, setPinResetInitialPhone] = useState('');
  const [loginSuccessNotice, setLoginSuccessNotice] = useState('');

  // Public Online Tracking URL (?track=<ticketId>, #track=<ticketId>, #/track/<ticketId>, /track/<ticketId>)
  const [publicTrackTicketId, setPublicTrackTicketId] = useState<string | null>(() =>
    extractTrackTicketIdFromLocation()
  );
  const isPublicPreviewOverlayRef = useRef(false);

  // Guard: If user is logged out (user === null), enforce login view always
  useEffect(() => {
    if (!user && !isLoginOpen) {
      setIsLoginOpen(true);
    }
  }, [user, isLoginOpen]);

  // App Service & Notice Statuses State
  const [serviceStatuses, setServiceStatuses] = useState<Record<string, ServiceStatusConfig>>(() => {
    const saved = safeStorage.getItem('protyasha_service_statuses');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (!parsed.ayByay?.logoUrl) {
          parsed.ayByay = { ...parsed.ayByay, logoUrl: 'https://i.ibb.co/0jZfwH1s/file-0000000079b4821185e81949d65e68d5.png' };
        }
        if (!parsed.billManager?.logoUrl || String(parsed.billManager.logoUrl).includes('bill-manager.ai.studio')) {
          parsed.billManager = { ...parsed.billManager, logoUrl: './bill-manager-logo.jpg' };
        }
        return parsed;
      } catch {}
    }
    return {
      visitorMode: { isActive: true },
      billManager: { isActive: true, logoUrl: './bill-manager-logo.jpg' },
      ayByay: { isActive: true, logoUrl: 'https://i.ibb.co/0jZfwH1s/file-0000000079b4821185e81949d65e68d5.png' },
      quickHisab: { isActive: true },
      staffManager: { isActive: true },
      supportTickets: { isActive: true },
      staffAttendance: { isActive: true },
      transactions: { isActive: true },
      ledger: { isActive: true }
    };
  });

  const isVisitorModeEnabled =
    serviceStatuses.visitorMode?.isActive !== false &&
    String(serviceStatuses.visitorMode?.isActive) !== 'false';

  // If Admin disables Visitor Mode in real-time while a guest is browsing in visitor mode, return them to Login screen
  useEffect(() => {
    if (user?.role === 'visitor' && !isVisitorModeEnabled) {
      safeStorage.removeItem('protyasha_user');
      sessionStorage.removeItem('protyasha_session_active');
      setUser(null);
      setActivePortal(null);
      setActiveTab('home');
      setIsProfileOpen(false);
      setSelectedTransaction(null);
      setIsLoginOpen(true);
      setSessionNotice(
        lang === 'bn'
          ? 'অ্যাডমিন সরাসরি ভিজিটর মোড বন্ধ করেছেন। অনুগ্রহ করে নতুন একাউন্ট খুলুন অথবা লগইন করুন।'
          : 'Admin has turned off Direct Visitor Mode. Please create an account or sign in.'
      );
    }
  }, [user?.role, isVisitorModeEnabled, lang]);

  const [isServiceManagerOpen, setIsServiceManagerOpen] = useState(false);
  const [systemLock, setSystemLock] = useState<SystemLockConfig>(() => {
    const saved = safeStorage.getItem('protyasha_system_lock');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return { ...DEFAULT_SYSTEM_LOCK_CONFIG, ...parsed };
        }
      } catch {}
    }
    return DEFAULT_SYSTEM_LOCK_CONFIG;
  });
  const [isAdminUnlockLoginOpen, setIsAdminUnlockLoginOpen] = useState(false);
  const [activeServiceNotice, setActiveServiceNotice] = useState<{ name: string; title?: string; message?: string; logoUrl?: string } | null>(null);
  const [serverTotals, setServerTotals] = useState<{ income: number; expense: number; balance: number; totalCount: number } | null>(null);
  const [hasMoreTransactions, setHasMoreTransactions] = useState(false);

  // User Management Modal State
  const [isUserManagementOpen, setIsUserManagementOpen] = useState(false);

  // Real-Time IP Access Logs & Active App Presence State (Admin Monitoring)
  const [ipLogs, setIpLogs] = useState<IpAccessLog[]>([]);
  const [presenceRecords, setPresenceRecords] = useState<AppPresenceRecord[]>([]);
  const [activeDeviceSessions, setActiveDeviceSessions] = useState<Record<string, DeviceSessionRecord>>({});
  const [presenceNowMs, setPresenceNowMs] = useState(() => Date.now());
  const presenceControllerRef = useRef<{
    updateState: (next: { user: UserSession | null; currentScreen: string }) => void;
    stop: () => void;
  } | null>(null);

  // Cyber & Bot Defense State (Admin Security Threat Logs & Persistent Blocklist)
  const [securityThreats, setSecurityThreats] = useState<SecurityThreatLog[]>([]);
  const [pendingOtpCount, setPendingOtpCount] = useState(0);
  const [securityBlocklist, setSecurityBlocklist] = useState<SecurityBlocklistConfig>({
    id: 'security_blocklist',
    blockedIps: [],
    blockedDeviceIds: [],
    updatedAt: ''
  });
  const [clientDeviceAndIp, setClientDeviceAndIp] = useState<{ deviceId: string; ip: string }>({
    deviceId: '',
    ip: ''
  });

  // Centralized Google Drive Backup Modal State
  const [isDriveBackupOpen, setIsDriveBackupOpen] = useState(false);

  // Help / Support Suite Modals (AI Accounting Assistant, App Guide, Help Center)
  const [isAiAssistantOpen, setIsAiAssistantOpen] = useState(false);
  const [isAppGuideOpen, setIsAppGuideOpen] = useState(false);
  const [isHelpCenterOpen, setIsHelpCenterOpen] = useState(false);

  // Dynamic Payment Channels State (Default 5 channels + Admin custom channels)
  const [channels, setChannels] = useState<PaymentChannel[]>(() => {
    const saved = safeStorage.getItem('protyasha_channels');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return cleanChannelLogos(parsed);
      } catch {
        return initialPaymentChannels;
      }
    }
    return initialPaymentChannels;
  });

  // Staff Collection & Company Dues State (Loaded strictly from Database/Cache, never fall back to demo data)
  const [staffAccounts, setStaffAccounts] = useState<StaffAccount[]>(() => {
    try {
      const saved = safeStorage.getItem('protyasha_staff');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const deleted = getDeletedStaffIds();
          return parsed.filter((s) => s && s.id && !deleted.has(String(s.id)));
        }
      }
    } catch {}
    return [];
  });
  const [nonStaffUsersVersion, setNonStaffUsersVersion] = useState(0);
  const staffAccountsRef = useRef<StaffAccount[]>(staffAccounts);
  staffAccountsRef.current = staffAccounts;
  const cloudUsersRef = useRef<Array<{ id?: string; phone?: string; role?: string }>>([]);
  const [loginUsers, setLoginUsers] = useState<AppUser[]>(() => getStoredUsers());
  const [staffLinks, setStaffLinks] = useState<Record<string, string>>(() => readCachedStaffLinks());

  // Quick Hisab Owners State (Admin controllable, synced across devices)
  const [quickHisabOwners, setQuickHisabOwners] = useState<QuickHisabOwner[]>(() => {
    const saved = safeStorage.getItem('protyasha_quick_hisab_owners');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return initialQuickHisabOwners;
  });
  const quickHisabOwnersRef = useRef<QuickHisabOwner[]>(quickHisabOwners);
  quickHisabOwnersRef.current = quickHisabOwners;

  // Transactions State (Loaded strictly from Database, never fall back to mock demo data)
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    let base: Transaction[] = [];
    try {
      const saved = safeStorage.getItem('protyasha_transactions') || safeStorage.getItem('isp_cache_txns');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          base = parsed.filter(t => t && t.id && !String(t.id).startsWith('txn-init-') && t.source !== 'ay-byay');
        }
      }
    } catch {}
    return mergePendingCollectionDocs<Transaction>('transactions', base).filter(
      (t) => t && t.id && !String(t.id).startsWith('txn-init-') && t.source !== 'ay-byay'
    );
  });

  // Unified Recycle Bin Items (all modules + synced via Firestore 'recycle_bin')
  const [recycleBinItems, setRecycleBinItems] = useState<RecycleBinItem[]>(() => readCachedRecycleBin());
  const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);
  const [hasLoadedCloudBin, setHasLoadedCloudBin] = useState(false);
  const backfilledDeletedTxIdsRef = useRef<Set<string>>(new Set());

  // Helper to sanitize banners (removed: cleaning logic was causing unintended data loss)
  const sanitizeBanners = (list: BannerAd[]): BannerAd[] => {
    return Array.isArray(list) ? list : [];
  };

  // Dynamic Homepage Banners (Cloud-first with fallback to initialBanners, sorted sequentially)
  const [banners, setBanners] = useState<BannerAd[]>(() => {
    try {
      const saved = safeStorage.getItem('protyasha_banners');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .filter(b => b && b.id)
            .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
        }
      }
    } catch {}
    return [...initialBanners].sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
  });

  // Customer Support Tickets (Real-time synced with Firestore 'support_tickets')
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(() => {
    try {
      const saved = safeStorage.getItem('protyasha_support_tickets');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter((t: any) => t && t.id);
      }
    } catch {}
    return [];
  });

  // Staff Attendance & Leave Records (Real-time synced with Firestore 'staff_attendance')
  const [attendanceRecords, setAttendanceRecords] = useState<StaffAttendanceRecord[]>(() => {
    let base: StaffAttendanceRecord[] = [];
    try {
      const saved = safeStorage.getItem('protyasha_staff_attendance');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          base = parsed
            .map((r: any) => normalizeAttendanceRecord(r, r?.id))
            .filter((r): r is StaffAttendanceRecord => Boolean(r));
        }
      }
    } catch {}
    return mergePendingCollectionDocs<StaffAttendanceRecord>(
      'staff_attendance',
      base,
      (raw, id) => normalizeAttendanceRecord(raw, id)
    );
  });
  const attendanceRecordsRef = useRef<StaffAttendanceRecord[]>(attendanceRecords);
  attendanceRecordsRef.current = attendanceRecords;

  // Offline-first connectivity & queued writes status
  const [isDeviceOnline, setIsDeviceOnline] = useState<boolean>(() => !isDeviceEffectivelyOffline());
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(() => getOfflineQueueCount());
  const [isManualSyncingQueue, setIsManualSyncingQueue] = useState<boolean>(false);
  const [pendingSyncStalled, setPendingSyncStalled] = useState<boolean>(false);
  const [isProbingReconnect, setIsProbingReconnect] = useState<boolean>(false);
  const [justReconnectedStrip, setJustReconnectedStrip] = useState<boolean>(false);

  // In-App Admin Popup Notices & User Consent Acknowledgements
  const [popupNotices, setPopupNotices] = useState<PopupNotice[]>(() => {
    try {
      const saved = safeStorage.getItem('protyasha_popup_notices');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter((n: any) => n && n.id && n.title);
      }
    } catch {}
    return [];
  });
  const popupAckUserKey = useMemo(() => getStablePopupAckUserKey(user), [user]);
  const [acknowledgedPopupIds, setAcknowledgedPopupIds] = useState<string[]>(() => {
    try {
      const saved = safeStorage.getItem(`protyasha_popup_acks_${getStablePopupAckUserKey(user)}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [popupAcksByNotice, setPopupAcksByNotice] = useState<Record<string, PopupNoticeAcknowledgement[]>>({});
  const [isPopupNoticeManagerOpen, setIsPopupNoticeManagerOpen] = useState(false);
  const [previewPopupNotice, setPreviewPopupNotice] = useState<PopupNotice | null>(null);
  const [isSubmittingPopupAck, setIsSubmittingPopupAck] = useState(false);

  // Helper to filter out legacy dummy/demo notifications and sanitize duplicate weather advice prefixes
  const cleanDemoNotifications = (list: NotificationItem[]): NotificationItem[] => {
    if (!Array.isArray(list)) return [];
    const sanitizeBodyBn = (text?: string) =>
      typeof text === 'string'
        ? text.replace(/পরামর্শ:\s*(পরামর্শ:|সতর্কবার্তা:|সতর্কতা:|সুসংবাদ:|বার্তা:)/g, '$1')
        : text;
    return list
      .filter(n => {
        const id = n.id || '';
        const titleBn = n.titleBn || '';
        const titleEn = n.titleEn || '';
        if (id === 'notif-1' || id === 'notif-2' || id === 'notif-3' || id.startsWith('demo-')) return false;
        if (titleBn.includes('স্বাগতম') || titleEn.toLowerCase().includes('welcome')) return false;
        if (titleBn.includes('ক্যাশব্যাক ৫০') || titleBn.includes('ডেমো')) return false;
        return true;
      })
      .map(n => ({
        ...n,
        bodyBn: sanitizeBodyBn(n.bodyBn) || '',
        ...(n.messageBn !== undefined ? { messageBn: sanitizeBodyBn(n.messageBn) } : {})
      }));
  };

  const cleanChannelLogos = (list: PaymentChannel[]): PaymentChannel[] => {
    if (!Array.isArray(list)) return initialPaymentChannels;
    
    return list.map(ch => {
      // Always preserve custom data-URI uploads
      if (ch.imageUrl?.startsWith('data:image/')) return ch;

      const norm = (ch.name || '').trim();
      const lower = norm.toLowerCase();

      // Auto-apply official logos based on name
      if (norm === 'বিকাশ' || lower.includes('bkash')) return { ...ch, imageUrl: 'https://imagepaste.org/i/nr5kcshj.png' };
      if (norm === 'রকেট' || lower.includes('rocket')) return { ...ch, imageUrl: 'https://imagepaste.org/i/y9dgzfpq.png' };
      if (norm === 'নগদ' || lower.includes('nagad')) return { ...ch, imageUrl: 'https://imagepaste.org/i/t4dassfe.png' };
      if (norm === 'ক্যাশ' || lower.includes('cash')) return { ...ch, imageUrl: 'https://imagepaste.org/i/ejqxwxby.png' };

      return ch;
    });
  };

  // Notifications State (Cloud-first + 30-day rolling retention)
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    try {
      const saved = safeStorage.getItem('protyasha_notifications');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return pruneNotificationsLast30Days(cleanDemoNotifications(parsed), MAX_LOCAL_NOTIFICATIONS);
        }
      }
    } catch {}
    return [];
  });
  const seenBroadcastIdsRef = useRef<Set<string> | null>(null);
  const seenPopupNoticeIdsRef = useRef<Set<string> | null>(null);

  // Per-User Notification Read Tracking
  const userKey = user ? (user.id || user.phone || user.role) : 'visitor';

  const [readNotifIds, setReadNotifIds] = useState<string[]>(() => {
    try {
      const key = `protyasha_read_notifs_${user ? (user.id || user.phone || user.role) : 'visitor'}`;
      const saved = safeStorage.getItem(key);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const key = `protyasha_read_notifs_${userKey}`;
    try {
      const saved = safeStorage.getItem(key);
      setReadNotifIds(saved ? JSON.parse(saved) : []);
    } catch {
      setReadNotifIds([]);
    }

    if (user?.id) {
      const uid = user.id;
      let active = true;
      let unsub: (() => void) | null = null;
      Promise.all([loadFirebase(), loadFirestore()])
        .then(([{ db, handleFirestoreError, OperationType }, { doc, onSnapshot }]) => {
          if (!active) return;
          unsub = onSnapshot(doc(db, 'users', uid), (docSnap) => {
              if (docSnap.exists()) {
                const data = docSnap.data();
                if (data?.status === 'suspended' && uid !== 'admin-master') {
                  setSessionNotice(
                    lang === 'bn'
                      ? 'আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত করা হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন।'
                      : 'Your account has been suspended. Please contact admin.'
                  );
                  safeStorage.removeItem('protyasha_user');
                  sessionStorage.removeItem('protyasha_session_active');
                  setUser(null);
                  setIsLoginOpen(true);
                  return;
                }
                if (Array.isArray(data.readNotifications)) {
                  setReadNotifIds(prev => {
                    const combined = Array.from(new Set([...prev, ...data.readNotifications]));
                    try {
                      safeStorage.setItem(key, JSON.stringify(combined));
                    } catch {}
                    return combined;
                  });
                }

                const remoteAvatar =
                  typeof data.avatarUrl === 'string' && data.avatarUrl && !data.avatarUrl.startsWith('/uploads/')
                    ? data.avatarUrl
                    : '';

                if (remoteAvatar) {
                  savePersistentImage(`avatar_user_${uid}`, remoteAvatar);
                  if (user.role === 'admin') {
                    setAdminAvatar(prev => prev || remoteAvatar);
                  }
                }

                setUser(prev => {
                  if (!prev || prev.id !== uid) return prev;
                  const nextName = data.name || prev.name;
                  const nextPhone = data.phone || prev.phone;
                  const nextAvatar = data.avatarUrl !== undefined ? remoteAvatar : prev.avatarUrl;
                  const nextGmail = data.gmail !== undefined ? (data.gmail || undefined) : prev.gmail;
                  const nextBound = Array.isArray(data.boundMethods) ? data.boundMethods : prev.boundMethods;
                  const nextRole = data.role || prev.role;
                  const nextPermissions =
                    nextRole === 'sub-admin'
                      ? data.permissions && typeof data.permissions === 'object'
                        ? (data.permissions as SubAdminPermissions)
                        : prev.permissions
                      : undefined;

                  if (
                    nextName === prev.name &&
                    nextPhone === prev.phone &&
                    nextAvatar === prev.avatarUrl &&
                    nextGmail === prev.gmail &&
                    nextRole === prev.role &&
                    JSON.stringify(nextPermissions || null) === JSON.stringify(prev.permissions || null) &&
                    JSON.stringify(nextBound || []) === JSON.stringify(prev.boundMethods || [])
                  ) {
                    return prev;
                  }

                  const nextSession: UserSession = {
                    ...prev,
                    name: nextName,
                    phone: nextPhone,
                    avatarUrl: nextAvatar,
                    gmail: nextGmail,
                    boundMethods: nextBound,
                    role: nextRole,
                    permissions: nextPermissions
                  };
                  try {
                    safeStorage.setCriticalItem('protyasha_user', JSON.stringify(nextSession));
                  } catch {}
                  return nextSession;
                });
              }
          }, (err) => {
            handleFirestoreError(err, OperationType.GET, `users/${uid}`);
          });
        })
        .catch(() => {});
      return () => {
        active = false;
        if (unsub) unsub();
      };
    }
  }, [user?.id, userKey, lang]);

  // Real-time Single-Device Session Guard (Enforces 1 device per login ID across admin, sub-admin & user)
  useEffect(() => {
    if (!user || user.role === 'visitor') return;

    let active = true;
    let stopGuard: (() => void) | null = null;
    const timer = setTimeout(() => {
      loadDeviceSession()
        .then(({ startDeviceSessionGuard }) => {
          if (!active) return;
          stopGuard = startDeviceSessionGuard(user, (reason, otherDeviceLabel) => {
            const currentLang = langRef.current;
            const notice =
              reason === 'other_device'
                ? (currentLang === 'bn'
                    ? `এই অ্যাকাউন্টটি ইতিমধ্যে অন্য একটি ডিভাইসে (${otherDeviceLabel || 'অন্য ডিভাইস'}) সক্রিয় থাকায় আপনার সেশন স্বয়ংক্রিয়ভাবে লগআউট হয়েছে। প্রতিটি আইডি একসাথে শুধুমাত্র ১টি ডিভাইসে ব্যবহার করা যাবে।`
                    : `This account is active on another device (${otherDeviceLabel || 'other device'}), so this session was signed out. Only 1 device is allowed per account.`)
                : (currentLang === 'bn'
                    ? 'অ্যাডমিন বা অন্য সেশন থেকে আপনার ডিভাইস লগআউট করা হয়েছে। পুনরায় লগইন করুন।'
                    : 'Your device session was logged out remotely. Please sign in again.');

            setSessionNotice(notice);
            safeStorage.removeItem('protyasha_user');
            sessionStorage.removeItem('protyasha_session_active');
            setUser(null);
            tabHistoryRef.current = [];
            setActiveTab('home');
            setIsProfileOpen(false);
            setSelectedTransaction(null);
            setActivePortal(null);
            setIsNotificationsOpen(false);
            setIsAuditLogOpen(false);
            setIsUserManagementOpen(false);
            setIsBannerManagerOpen(false);
            setIsChannelManagerOpen(false);
            setIsRecycleBinOpen(false);
            setIsChangePinOpen(false);
            setIsFooterSettingsOpen(false);
            setIsLoginThemeManagerOpen(false);
            setIsEntryModalOpen(false);
            setReceiptTransaction(null);
            setSelectedNotificationDetail(null);
            setIsPopupNoticeManagerOpen(false);
            setPreviewPopupNotice(null);
            setIsLoginOpen(true);
            if (!stateRef.current.publicTrackTicketId) {
              window.history.pushState({ screen: 'login' }, '', window.location.pathname);
            }
          });
        })
        .catch(() => {});
    }, 150);

    return () => {
      active = false;
      clearTimeout(timer);
      if (stopGuard) stopGuard();
    };
  }, [user?.id, user?.phone, user?.role]);

  // Real-time synchronization with Cloud Firestore for Staff Accounts, Links & Non-Staff User Role Cross-Check
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubscribeStaff: (() => void) | null = null;
    let unsubscribeUsers: (() => void) | null = null;
    let unsubscribeStaffMeta: (() => void) | null = null;
    let unsubscribeStaffLinks: (() => void) | null = null;
    let cloudStaffSynced = false;
    let latestCloudStaff: StaffAccount[] = [];

    const handleNonStaffUpdated = () => {
      setNonStaffUsersVersion((v) => v + 1);
    };
    const handleStaffLinksEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, string>>).detail;
      if (detail && typeof detail === 'object') {
        setStaffLinks(detail);
      }
    };
    const handleStaffProfileSyncedEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<any>).detail;
      if (!detail) return;
      if (Array.isArray(detail.updatedStaffList)) {
        setStaffAccounts(detail.updatedStaffList);
      }
      if (Array.isArray(detail.updatedAttendanceRecords) && detail.updatedAttendanceRecords.length > 0) {
        setAttendanceRecords(detail.updatedAttendanceRecords);
        try {
          safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(detail.updatedAttendanceRecords));
        } catch {}
      }
      if (Array.isArray(detail.updatedQuickHisabOwners) && detail.updatedQuickHisabOwners.length > 0) {
        setQuickHisabOwners(detail.updatedQuickHisabOwners);
        try {
          safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(detail.updatedQuickHisabOwners));
        } catch {}
      }
      setUser((prev) => {
        if (!prev) return prev;
        const currLinks = readCachedStaffLinks();
        const linkedStaffId = prev.id ? currLinks[prev.id] : undefined;
        const matchesUser =
          (detail.userId && prev.id === detail.userId) ||
          (Array.isArray(detail.staffIds) &&
            ((prev.id && detail.staffIds.includes(prev.id)) ||
              (linkedStaffId && detail.staffIds.includes(linkedStaffId))));
        if (!matchesUser) return prev;
        const nextSession: UserSession = {
          ...prev,
          name: detail.name || prev.name,
          phone: detail.phone || prev.phone,
          avatarUrl: detail.explicitAvatar ? (detail.avatarUrl || '') : (detail.avatarUrl || prev.avatarUrl)
        };
        try {
          safeStorage.setCriticalItem('protyasha_user', JSON.stringify(nextSession));
        } catch {}
        return nextSession;
      });
    };

    window.addEventListener('non-staff-users-updated', handleNonStaffUpdated);
    window.addEventListener('staff-links-updated', handleStaffLinksEvent);
    window.addEventListener('staff-profile-synced', handleStaffProfileSyncedEvent);

    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, staffDb, handleFirestoreError, OperationType }, { collection, doc, onSnapshot, getDoc, getDocs }]) => {
        if (!active) return;

          unsubscribeStaffMeta = onSnapshot(
            doc(db, 'settings', 'staff_meta'),
            (metaSnap) => {
              if (!metaSnap.exists()) return;
              const remoteDeleted = metaSnap.data()?.deletedIds;
              if (Array.isArray(remoteDeleted)) {
                const prevDeletedSize = getDeletedStaffIds().size;
                const deleted = syncRemoteDeletedStaffIds(remoteDeleted);
                setStaffAccounts((prev) => {
                  const next = prev.filter((s) => s && s.id && !deleted.has(String(s.id)));
                  if (next.length !== prev.length) {
                    broadcastStaffAccounts(next);
                    return next;
                  }
                  return prev;
                });
                // If an ID was restored remotely (`deletedIds` shrank), refresh `staff` from Sheet first (or Firestore)
                if (deleted.size < prevDeletedSize) {
                  if (isStaffSheetFirstReadActive()) {
                    void fetchStaffFromSheet().then((res) => {
                      if (!active || !res.ok) return;
                      const merged = mergeStaffWithSheetPreserveAvatars(latestCloudStaff, res.staffList);
                      latestCloudStaff = merged;
                      setStaffAccounts(merged);
                      broadcastStaffAccounts(merged);
                    });
                  } else {
                  getDocs(collection(staffDb, 'staff'))
                    .then((snap) => {
                      if (!active || snap.empty) return;
                      const currentDeleted = getDeletedStaffIds();
                      const refreshed: StaffAccount[] = [];
                      snap.forEach((docSnap) => {
                        const data = docSnap.data() as StaffAccount;
                        const sid = String(data?.id || docSnap.id);
                        if (data && sid && data.name && !currentDeleted.has(sid)) {
                          refreshed.push({
                            ...data,
                            id: sid,
                            phone: data.phone || '',
                            role: data.role || 'লাইন টেকনিশিয়ান',
                            isActive: data.isActive !== false,
                            transactions: Array.isArray(data.transactions) ? data.transactions : []
                          });
                        }
                      });
                      latestCloudStaff = refreshed;
                      setStaffAccounts(refreshed);
                      broadcastStaffAccounts(refreshed);
                    })
                    .catch(() => {});
                  }
                }
              }
            },
            () => {}
          );

          unsubscribeStaffLinks = onSnapshot(
            doc(db, 'settings', 'staff_attendance_links'),
            (linksSnap) => {
              if (!linksSnap.exists()) return;
              const remoteLinks = linksSnap.data()?.links;
              if (remoteLinks && typeof remoteLinks === 'object') {
                const cleaned = broadcastStaffLinks(remoteLinks as Record<string, string>);
                setStaffLinks(cleaned);
              }
            },
            () => {}
          );

          unsubscribeUsers = onSnapshot(
            collection(db, 'users'),
            (snap) => {
              const usersList: AppUser[] = [];
              snap.forEach((dSnap) => {
                const u = dSnap.data() as Partial<AppUser>;
                if (u) {
                  usersList.push({
                    id: String(u.id || dSnap.id),
                    name: u.name || 'সদস্য',
                    phone: u.phone || '',
                    gmail: u.gmail,
                    avatarUrl: u.avatarUrl || '',
                    pin: u.pin || '',
                    role: (u.role || 'user') as AppUser['role'],
                    permissions: u.permissions,
                    createdAt: u.createdAt || new Date().toISOString(),
                    updatedAt: u.updatedAt,
                    status: (u.status || 'active') as AppUser['status'],
                    boundMethods: u.boundMethods,
                    recordedBy: u.recordedBy
                  });
                }
              });
              cloudUsersRef.current = usersList;
              if (usersList.length > 0) {
                setLoginUsers(usersList);
                try {
                  safeStorage.setItem('protyasha_app_users', JSON.stringify(usersList));
                } catch {}
              }
              syncUsersCollectionToNonStaffRefs(usersList);
              setNonStaffUsersVersion((v) => v + 1);
              if (cloudStaffSynced && latestCloudStaff.length > 0) {
                void reconcileSubAdminsOutOfStaffDirectory(usersList, latestCloudStaff);
              }
            },
            () => {}
          );

          let staffPollTimer: number | null = null;
          let unsubStaffCfg: (() => void) | null = null;
          const handleFocusPullStaff = () => {
            if (isStaffSheetFirstReadActive() && document.visibilityState === 'visible') {
              void fetchStaffFromSheet().then((res) => {
                if (!active || !res.ok) return;
                const deleted = getDeletedStaffIds();
                const merged = mergeStaffWithSheetPreserveAvatars(
                  staffAccountsRef.current,
                  res.staffList.filter((s) => s && s.id && !deleted.has(String(s.id)))
                );
                latestCloudStaff = merged;
                cloudStaffSynced = true;
                setStaffAccounts(merged);
                broadcastStaffAccounts(merged);
              });
            }
          };
          window.addEventListener('focus', handleFocusPullStaff);

          const startStaffFirestoreListener = () => {
            if (unsubscribeStaff) return;
            unsubscribeStaff = onSnapshot(collection(staffDb, 'staff'), async (snapshot) => {
              const deleted = getDeletedStaffIds();
              if (snapshot.empty) {
                try {
                  const metaSnap = await getDoc(doc(db, 'settings', 'staff_meta'));
                  if (!snapshot.metadata.fromCache || (metaSnap.exists() && metaSnap.data()?.initialized)) {
                    cloudStaffSynced = true;
                    latestCloudStaff = [];
                    setStaffAccounts([]);
                    broadcastStaffAccounts([]);
                  }
                } catch {
                  if (!snapshot.metadata.fromCache) {
                    cloudStaffSynced = true;
                    latestCloudStaff = [];
                    setStaffAccounts([]);
                    broadcastStaffAccounts([]);
                  }
                }
                return;
              }
              const cloudStaff: StaffAccount[] = [];
              snapshot.forEach(docSnap => {
                const data = docSnap.data() as StaffAccount;
                const sid = String(data?.id || docSnap.id);
                if (data && sid && data.name) {
                  if (deleted.has(sid)) {
                    return;
                  }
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
              cloudStaffSynced = true;
              latestCloudStaff = cloudStaff;
              setStaffAccounts(cloudStaff);
              broadcastStaffAccounts(cloudStaff);
              if (cloudUsersRef.current.length > 0 && cloudStaff.length > 0) {
                void reconcileSubAdminsOutOfStaffDirectory(cloudUsersRef.current, cloudStaff);
              }
            }, (err) => {
              handleFirestoreError(err, OperationType.LIST, 'staff');
            });
          };

          unsubStaffCfg = subscribeStaffSheetConfig((cfg) => {
            if (!active) return;
            if (staffPollTimer) {
              window.clearInterval(staffPollTimer);
              staffPollTimer = null;
            }
            if (isStaffSheetFirstReadActive(cfg)) {
              // Sheet-First Read Mode: tear down Firestore listener to save quota!
              if (unsubscribeStaff) {
                try { unsubscribeStaff(); } catch {}
                unsubscribeStaff = null;
              }
              handleFocusPullStaff();
              staffPollTimer = window.setInterval(handleFocusPullStaff, 35000);
            } else {
              startStaffFirestoreListener();
            }
          });
          // Store cleanup onto unsubscribeStaff pointer wrapper
          const prevUnsubCleanup = () => {
            window.removeEventListener('focus', handleFocusPullStaff);
            if (staffPollTimer) window.clearInterval(staffPollTimer);
            if (unsubStaffCfg) unsubStaffCfg();
          };
          const origUnsubMeta = unsubscribeStaffMeta;
          unsubscribeStaffMeta = () => {
            if (origUnsubMeta) origUnsubMeta();
            prevUnsubCleanup();
          };
      })
      .catch((e) => {
        console.warn('Staff Firestore listener setup notice:', e);
      });
    return () => {
      active = false;
      window.removeEventListener('non-staff-users-updated', handleNonStaffUpdated);
      window.removeEventListener('staff-links-updated', handleStaffLinksEvent);
      window.removeEventListener('staff-profile-synced', handleStaffProfileSyncedEvent);
      if (unsubscribeStaff) unsubscribeStaff();
      if (unsubscribeUsers) unsubscribeUsers();
      if (unsubscribeStaffMeta) unsubscribeStaffMeta();
      if (unsubscribeStaffLinks) unsubscribeStaffLinks();
    };
  }, [Boolean(user)]);

  // Real-time synchronization for Banners (Ads) from dedicated 'banners' collection (deferred after first paint)
  useEffect(() => {
    let active = true;
    let unsubColl: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, doc, onSnapshot, getDoc }]) => {
        if (!active) return;
          unsubColl = onSnapshot(collection(db, 'banners'), async (snapshot) => {
            if (snapshot.empty) {
              try {
                const metaSnap = await getDoc(doc(db, 'settings', 'banners_meta'));
                if (metaSnap.exists() && metaSnap.data()?.initialized) {
                  setBanners([]);
                  safeStorage.setItem('protyasha_banners', JSON.stringify([]));
                }
              } catch {}
              return;
            }
            const cloudBanners: BannerAd[] = [];
            snapshot.forEach(docSnap => {
              const b = docSnap.data() as BannerAd;
              if (b && (b.id || docSnap.id) && b.imageUrl) {
                cloudBanners.push({
                  ...b,
                  id: String(b.id || docSnap.id),
                  isActive: b.isActive !== false
                });
              }
            });
            cloudBanners.sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
            setBanners(cloudBanners);
            try {
              safeStorage.setItem('protyasha_banners', JSON.stringify(cloudBanners));
            } catch {}
          }, (err) => {
            handleFirestoreError(err, OperationType.LIST, 'banners');
          });
      })
      .catch((e) => {
        console.warn('Banners Firestore listener setup notice:', e);
      });
    return () => {
      active = false;
      if (unsubColl) unsubColl();
    };
  }, []);

  // Real-time synchronization for Payment Channels from dedicated 'channels' collection
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubColl: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, doc, onSnapshot, getDoc }]) => {
        if (!active) return;
          unsubColl = onSnapshot(collection(db, 'channels'), async (snapshot) => {
            if (snapshot.empty) {
              try {
                const metaSnap = await getDoc(doc(db, 'settings', 'channels_meta'));
                if (metaSnap.exists() && metaSnap.data()?.initialized) {
                  setChannels([]);
                  safeStorage.setItem('protyasha_channels', JSON.stringify([]));
                }
              } catch {}
              return;
            }
            const cloudChannels: (PaymentChannel & { order?: number })[] = [];
            snapshot.forEach(docSnap => {
              const ch = docSnap.data() as PaymentChannel & { order?: number };
              if (ch && (ch.id || docSnap.id) && ch.name) {
                cloudChannels.push({ ...ch, id: String(ch.id || docSnap.id) });
              }
            });
            cloudChannels.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
            const cleaned = cleanChannelLogos(cloudChannels);
            setChannels(cleaned);
            try {
              safeStorage.setItem('protyasha_channels', JSON.stringify(cleaned));
            } catch {}
          }, (err) => {
            handleFirestoreError(err, OperationType.LIST, 'channels');
          });
      })
      .catch((e) => {
        console.warn('Channels Firestore listener setup notice:', e);
      });
    return () => {
      active = false;
      if (unsubColl) unsubColl();
    };
  }, [Boolean(user)]);

  // Real-time synchronization for Quick Hisab Owners (deferred after login)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubColl: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, doc, onSnapshot, getDoc }]) => {
        if (!active) return;
          unsubColl = onSnapshot(collection(db, 'quick_hisab_owners'), async (snapshot) => {
            if (snapshot.empty) {
              try {
                const metaSnap = await getDoc(doc(db, 'settings', 'owners_meta'));
                if (metaSnap.exists() && metaSnap.data()?.initialized) {
                  setQuickHisabOwners([]);
                  safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify([]));
                }
              } catch {}
              return;
            }
            const cloudOwners: QuickHisabOwner[] = [];
            snapshot.forEach(dSnap => {
              const o = dSnap.data() as QuickHisabOwner;
              if (o && o.name) {
                cloudOwners.push({ ...o, id: String(o.id || dSnap.id) });
              }
            });
            setQuickHisabOwners(cloudOwners);
            try {
              safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(cloudOwners));
            } catch {}
          }, (err) => {
            handleFirestoreError(err, OperationType.LIST, 'quick_hisab_owners');
          });
      })
      .catch((e) => {
        console.warn('Quick Hisab Owners listener setup notice:', e);
      });
    return () => {
      active = false;
      if (unsubColl) unsubColl();
    };
  }, [Boolean(user)]);

  // Real-time synchronization for Customer Support Tickets (deferred after login)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubTickets: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, onSnapshot }]) => {
        if (!active) return;
          unsubTickets = onSnapshot(collection(db, 'support_tickets'), (snapshot) => {
            const list: SupportTicket[] = [];
            snapshot.forEach((dSnap) => {
              const item = dSnap.data() as SupportTicket;
              if (item && (item.id || dSnap.id) && item.customerName) {
                list.push({ ...item, id: String(item.id || dSnap.id) });
              }
            });
            setSupportTickets(list);
            try {
              safeStorage.setItem('protyasha_support_tickets', JSON.stringify(list));
            } catch {}
          }, (err) => {
            handleFirestoreError(err, OperationType.LIST, 'support_tickets');
          });
      })
      .catch((e) => {
        console.warn('Support tickets Firestore listener notice:', e);
      });
    return () => {
      active = false;
      if (unsubTickets) unsubTickets();
    };
  }, [Boolean(user)]);

  // Real-time synchronization for Staff Attendance & Leave (Sheet-First when Google Sheet sync is active)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubAttendance: (() => void) | null = null;
    let pollTimer: number | null = null;

    const tearDown = () => {
      if (unsubAttendance) {
        try {
          unsubAttendance();
        } catch {}
        unsubAttendance = null;
      }
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const pullAttendanceFromSheet = async () => {
      if (!active) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const res = await fetchAttendanceFromSheet();
      if (!active || !res.ok) return;
      const normalizedList = res.records
        .map((r) => normalizeAttendanceRecord(r, r.id))
        .filter((r): r is StaffAttendanceRecord => Boolean(r));
      const mergedList = mergePendingCollectionDocs<StaffAttendanceRecord>(
        'staff_attendance',
        normalizedList,
        (raw, id) => normalizeAttendanceRecord(raw, id)
      );
      setAttendanceRecords(mergedList);
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(mergedList));
      } catch {}
    };

    const handleWindowFocus = () => {
      if (isAttendanceSheetFirstReadActive()) {
        void pullAttendanceFromSheet();
      }
    };
    window.addEventListener('focus', handleWindowFocus);

    const unsubCfg = subscribeAttendanceSheetConfig((cfg) => {
      if (!active) return;
      tearDown();
      if (isAttendanceSheetFirstReadActive(cfg)) {
        const cached = loadCachedAttendanceRecords();
        if (cached.length > 0) setAttendanceRecords(cached);
        void pullAttendanceFromSheet();
        pollTimer = window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void pullAttendanceFromSheet();
          }
        }, 35000);
      } else {
        Promise.all([loadFirebase(), loadFirestore()])
          .then(([{ db, handleFirestoreError, OperationType }, { collection, onSnapshot }]) => {
            if (!active) return;
            unsubAttendance = onSnapshot(collection(db, 'staff_attendance'), (snapshot) => {
              const list: StaffAttendanceRecord[] = [];
              snapshot.forEach((dSnap) => {
                const normalized = normalizeAttendanceRecord(dSnap.data(), dSnap.id);
                if (normalized) {
                  list.push(normalized);
                }
              });
              const mergedList = mergePendingCollectionDocs<StaffAttendanceRecord>(
                'staff_attendance',
                list,
                (raw, id) => normalizeAttendanceRecord(raw, id)
              );
              setAttendanceRecords(mergedList);
              try {
                safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(mergedList));
              } catch {}
            }, (err) => {
              handleFirestoreError(err, OperationType.LIST, 'staff_attendance');
            });
          })
          .catch((e) => {
            console.warn('Staff attendance Firestore listener notice:', e);
          });
      }
    });

    return () => {
      active = false;
      window.removeEventListener('focus', handleWindowFocus);
      unsubCfg();
      tearDown();
    };
  }, [Boolean(user)]);

  // Real-time synchronization for In-App Admin Popup Notices ('popup_notices', deferred after login)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubPopupNotices: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, onSnapshot }]) => {
        if (!active) return;
          unsubPopupNotices = onSnapshot(
            collection(db, 'popup_notices'),
            (snapshot) => {
              const list: PopupNotice[] = [];
              snapshot.forEach((dSnap) => {
                const item = dSnap.data() as PopupNotice;
                if (item && (item.id || dSnap.id) && item.title && item.message) {
                  list.push({ ...item, id: String(item.id || dSnap.id) });
                }
              });
              list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
              if (seenPopupNoticeIdsRef.current === null) {
                seenPopupNoticeIdsRef.current = new Set(list.map((n) => n.id));
              } else {
                const freshPopups = list.filter((n) => n.isActive && n.id && !seenPopupNoticeIdsRef.current!.has(n.id));
                list.forEach((n) => {
                  if (n.id) seenPopupNoticeIdsRef.current!.add(n.id);
                });
                freshPopups.slice(0, 2).forEach((fresh) => {
                  void showDeviceBarNotification(
                    fresh.title || 'জরুরি নোটিশ',
                    fresh.message || 'নতুন নোটিশ প্রকাশিত হয়েছে',
                    {
                      id: fresh.id,
                      link: '/#notifications',
                      image: fresh.imageUrl,
                      requireInteraction: fresh.priority === 'urgent',
                    }
                  );
                });
              }
              setPopupNotices(list);
              try {
                safeStorage.setItem('protyasha_popup_notices', JSON.stringify(list));
              } catch {}
            },
            (err) => {
              handleFirestoreError(err, OperationType.LIST, 'popup_notices');
            }
          );
      })
      .catch((e) => {
        console.warn('Popup notices Firestore listener notice:', e);
      });
    return () => {
      active = false;
      if (unsubPopupNotices) unsubPopupNotices();
    };
  }, [Boolean(user)]);

  // Real-time synchronization for Admin Recycle Bin ('recycle_bin' collection + custom event bridge)
  useEffect(() => {
    const handleLocalBinChange = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (Array.isArray(detail)) {
        setRecycleBinItems(detail);
      }
    };
    window.addEventListener('recycle-bin-changed', handleLocalBinChange);

    if (!user || (user.role !== 'admin' && user.role !== 'sub-admin')) {
      return () => {
        window.removeEventListener('recycle-bin-changed', handleLocalBinChange);
      };
    }

    let active = true;
    let unsubBin: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, onSnapshot }]) => {
        if (!active) return;
          unsubBin = onSnapshot(
            collection(db, 'recycle_bin'),
            (snapshot) => {
              const list: RecycleBinItem[] = [];
              snapshot.forEach((dSnap) => {
                const item = dSnap.data() as RecycleBinItem;
                if (item && item.entityType && item.payload) {
                  list.push({ ...item, id: String(item.id || dSnap.id) });
                }
              });
              list.sort((a, b) => String(b.deletedAt || '').localeCompare(String(a.deletedAt || '')));
              setRecycleBinItems(list);
              setHasLoadedCloudBin(true);
              try {
                safeStorage.setItem('protyasha_recycle_bin', JSON.stringify(list));
              } catch {}
            },
            (err) => {
              handleFirestoreError(err, OperationType.LIST, 'recycle_bin');
            }
          );
      })
      .catch(() => {});

    return () => {
      active = false;
      window.removeEventListener('recycle-bin-changed', handleLocalBinChange);
      if (unsubBin) unsubBin();
    };
  }, [Boolean(user), user?.role]);

  // Ensure every soft-deleted main transaction has an individual deletedAt entry in 'recycle_bin' (after cloud bin loads)
  useEffect(() => {
    if (!hasLoadedCloudBin || !user || (user.role !== 'admin' && user.role !== 'sub-admin')) return;
    const trackedTxIds = new Set(
      recycleBinItems
        .filter((item) => item && item.entityType === 'transaction' && item.originalId)
        .map((item) => String(item.originalId))
    );
    const localMap = readMainTxDeletedAtMap();

    transactions.forEach((trx) => {
      if (!trx || !trx.id) return;
      if (!(trx.isDeleted === true || (trx as any).isDeleted === 'true')) return;
      const txId = String(trx.id);
      if (trackedTxIds.has(txId) || backfilledDeletedTxIdsRef.current.has(txId)) return;

      backfilledDeletedTxIdsRef.current.add(txId);
      const deletedAtIso = recordMainTxDeletedAt(
        txId,
        localMap[txId] || (trx as any).deletedAt || new Date().toISOString()
      );
      void archiveToRecycleBin({
        entityType: 'transaction',
        originalId: txId,
        title: trx.person || 'লেনদেন',
        subtitle: `${trx.method || 'নগদ'} • ${trx.date || ''}${trx.time ? ` ${trx.time}` : ''}`,
        amount: Number(trx.amount) || 0,
        deletedByUser: user,
        recordedBy: trx.recordedBy,
        created: trx.created,
        deletedAt: deletedAtIso,
        payload: trx as unknown as Record<string, any>
      });
    });
  }, [hasLoadedCloudBin, transactions, recycleBinItems, user]);

  // Auto-purge Recycle Bin items whose individual 30-day retention has expired
  useEffect(() => {
    if (!user || (user.role !== 'admin' && user.role !== 'sub-admin')) return;
    let cancelled = false;

    const runAutoPurge = async () => {
      try {
        const res = await purgeExpiredRecycleBinEntries({
          recycleBinItems,
          transactions
        });
        if (cancelled || res.purgedCount === 0) return;

        if (res.purgedBinIds.length > 0) {
          const purgedBinSet = new Set(res.purgedBinIds);
          setRecycleBinItems((prev) => prev.filter((item) => !purgedBinSet.has(item.id)));
        }
        if (res.purgedMainTxIds.length > 0) {
          const purgedTxSet = new Set(res.purgedMainTxIds);
          setTransactions((prev) => prev.filter((t) => !purgedTxSet.has(String(t.id))));
        }

        logAction(
          'Auto-Purged Expired Trash',
          '৩০ দিন পর রিসাইকেল বিন অটো ডিলিট',
          `${res.purgedCount}টি মেয়াদোত্তীর্ণ ডেটা স্বয়ংক্রিয়ভাবে স্থায়ী মুছে ফেলা হয়েছে`
        );

        if (isRecycleBinOpen) {
          showAppToast(
            lang === 'bn'
              ? '৩০ দিন পূর্ণ হওয়ায় মেয়াদোত্তীর্ণ ডেটা অটো মুছে গেছে'
              : 'Expired Recycle Bin items auto-deleted',
            lang === 'bn'
              ? `${res.purgedCount}টি ডেটা ৩০ দিন পর স্থায়ীভাবে মুছে ফেলা হয়েছে`
              : `${res.purgedCount} item(s) permanently removed after 30 days`,
            'amber',
            3200
          );
        }
      } catch {}
    };

    void runAutoPurge();
    const timer = window.setInterval(() => {
      void runAutoPurge();
    }, 5 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [Boolean(user), user?.role, recycleBinItems, transactions, isRecycleBinOpen, lang]);

  // Reload per-user local popup acknowledgements & verify unacknowledged ones against Firestore cross-device
  useEffect(() => {
    const storageKey = `protyasha_popup_acks_${popupAckUserKey}`;
    let localIds: string[] = [];
    try {
      const saved = safeStorage.getItem(storageKey);
      localIds = saved ? JSON.parse(saved) : [];
      setAcknowledgedPopupIds(localIds);
    } catch {
      setAcknowledgedPopupIds([]);
    }

    if (!user || popupNotices.length === 0) return;
    const activeIds = popupNotices
      .filter((n) => n.isActive && !localIds.includes(n.id))
      .map((n) => n.id);
    if (activeIds.length === 0) return;

    let cancelled = false;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db }, { doc, getDoc }]) => {
        if (cancelled) return;
        return Promise.all(
          activeIds.map(async (noticeId) => {
            try {
              const ackSnap = await getDoc(doc(db, 'popup_notices', noticeId, 'acknowledgements', popupAckUserKey));
              return ackSnap.exists() ? noticeId : null;
            } catch {
              return null;
            }
          })
        );
      })
      .then((confirmedIds) => {
        if (cancelled || !confirmedIds) return;
        const validIds = confirmedIds.filter((id): id is string => Boolean(id));
        if (validIds.length > 0) {
          setAcknowledgedPopupIds((prev) => {
            const merged = Array.from(new Set([...prev, ...validIds]));
            if (merged.length !== prev.length) {
              try {
                safeStorage.setItem(storageKey, JSON.stringify(merged));
              } catch {}
            }
            return merged;
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [Boolean(user), popupAckUserKey, popupNotices]);

  // Admin: Live listener on acknowledgements for all popup notices when Admin Popup Manager is open
  useEffect(() => {
    if (user?.role !== 'admin' || !isPopupNoticeManagerOpen || popupNotices.length === 0) return;
    let active = true;
    const unsubs: (() => void)[] = [];
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db }, { collection, onSnapshot }]) => {
        if (!active) return;
        popupNotices.forEach((notice) => {
          try {
            const unsub = onSnapshot(
              collection(db, 'popup_notices', notice.id, 'acknowledgements'),
              (snap) => {
                const list: PopupNoticeAcknowledgement[] = [];
                snap.forEach((d) => {
                  const ack = d.data() as PopupNoticeAcknowledgement;
                  if (ack && ack.userName) {
                    list.push({ ...ack, id: String(ack.id || d.id) });
                  }
                });
                list.sort((a, b) => String(b.acknowledgedAt || '').localeCompare(String(a.acknowledgedAt || '')));
                setPopupAcksByNotice((prev) => ({ ...prev, [notice.id]: list }));
              },
              () => {}
            );
            unsubs.push(unsub);
          } catch {}
        });
      })
      .catch(() => {});
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [user?.role, isPopupNoticeManagerOpen, popupNotices]);

  const isNotifReadForUser = useCallback((notif: NotificationItem) => {
    if (readNotifIds.includes(notif.id)) return true;
    if (userKey && Array.isArray(notif.readBy) && notif.readBy.includes(userKey)) return true;
    return false;
  }, [readNotifIds, userKey]);

  // Notification Detailed View (Opens when notification is clicked)
  const [selectedNotificationDetail, setSelectedNotificationDetail] = useState<NotificationItem | null>(null);

  // Footer Config
  const [footerConfig, setFooterConfig] = useState<FooterConfig>(() => {
    const saved = safeStorage.getItem('protyasha_footer');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return initialFooterConfig;
      }
    }
    return initialFooterConfig;
  });

  const AUDIT_LOG_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
  const pruneAuditLogsLast30Days = (logsList: AuditLog[], nowMs = Date.now()): AuditLog[] => {
    const cutoff = nowMs - AUDIT_LOG_RETENTION_MS;
    return (Array.isArray(logsList) ? logsList : [])
      .filter((l) => l && Number(l.time || 0) >= cutoff)
      .sort((a, b) => Number(b.time || 0) - Number(a.time || 0))
      .slice(0, 800);
  };

  // Audit Logs (Rolling 30-day window)
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => {
    const saved = safeStorage.getItem('protyasha_audit');
    if (saved) {
      try {
        return pruneAuditLogsLast30Days(JSON.parse(saved));
      } catch {
        return [];
      }
    }
    return [
      {
        id: 'log-1',
        action: 'System Initialized',
        actionBn: 'সিস্টেম চালু হয়েছে',
        user: 'System',
        details: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক হিসাব খাতা প্রস্তুত',
        time: Date.now() - 3600000
      }
    ];
  });

  const [adminAvatar, setAdminAvatar] = useState<string>(() => {
    const syncImg = getSyncPersistentImage('avatar_admin', 'protyasha_admin_avatar');
    // If it's a broken /uploads/ URL, discard it
    if (syncImg && !syncImg.startsWith('/uploads/')) return syncImg;
    const legacy = safeStorage.getItem('protyasha_admin_avatar') || '';
    return legacy && !legacy.startsWith('/uploads/') ? legacy : '';
  });

  // Asynchronously retrieve avatar & service logos from IndexedDB after boot only when missing
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!adminAvatar) {
        getPersistentImage('avatar_admin').then((savedImg) => {
          if (savedImg && savedImg.startsWith('data:image/')) {
            setAdminAvatar(prev => prev || savedImg);
          }
        });
      }

      const serviceIds = ['billManager', 'ayByay', 'staffManager', 'transactions', 'ledger'];
      Promise.all(
        serviceIds.map(async (id) => {
          const img = await getPersistentImage(`service_logo_${id}`);
          return img && img.startsWith('data:image/') ? ([id, img] as const) : null;
        })
      ).then((entries) => {
        const updates: Record<string, string> = {};
        for (const entry of entries) {
          if (entry) updates[entry[0]] = entry[1];
        }
        if (Object.keys(updates).length > 0) {
          setServiceStatuses(prev => {
            let changed = false;
            const next = { ...prev };
            Object.keys(updates).forEach(id => {
              if (next[id] && !next[id].logoUrl) {
                next[id] = { ...next[id], logoUrl: updates[id] };
                changed = true;
              }
            });
            return changed ? next : prev;
          });
        }
      });
    }, 250);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (adminAvatar && !adminAvatar.startsWith('/uploads/')) {
      if (adminAvatar.startsWith('data:image/')) {
        savePersistentImage('avatar_admin', adminAvatar);
      }
      try {
        safeStorage.setItem('protyasha_admin_avatar', adminAvatar);
      } catch (e) {
        console.warn('LocalStorage limit reached for admin avatar:', e);
      }
    }
  }, [adminAvatar]);

  // Automated Daily Google Drive Backup Background Checker
  useEffect(() => {
    const checkScheduledBackup = async () => {
      try {
        const isEnabled = safeStorage.getItem('protyasha_scheduled_backup_enabled') === 'true';
        if (!isEnabled) return;

        const scheduledTime = safeStorage.getItem('protyasha_scheduled_backup_time') || '23:00';
        const now = new Date();
        const currentHours = String(now.getHours()).padStart(2, '0');
        const currentMinutes = String(now.getMinutes()).padStart(2, '0');
        const currentTimeStr = `${currentHours}:${currentMinutes}`;

        const todayStr = now.toISOString().split('T')[0];
        const lastBackupDate = safeStorage.getItem('protyasha_last_auto_backup_date');

        if (currentTimeStr >= scheduledTime && lastBackupDate !== todayStr) {
          const [{ getDriveAccessToken, uploadBackupToGoogleDrive }, { collectMasterBackupData }, { syncMasterDataToCloudArchive }] =
            await Promise.all([
              import('./utils/googleDrive'),
              import('./utils/backupCollector'),
              import('./utils/cloudArchiveSync')
            ]);
          const token = getDriveAccessToken();
          if (token) {
            const masterData = await collectMasterBackupData(user);
            await uploadBackupToGoogleDrive(masterData);
            syncMasterDataToCloudArchive(masterData).catch(() => {});
            safeStorage.setItem('protyasha_last_auto_backup_date', todayStr);
            console.log('[AutoBackup] Daily scheduled Google Drive backup completed successfully at', currentTimeStr);
          }
        }
      } catch (e) {
        console.warn('[AutoBackup] Scheduled backup check notice:', e);
      }
    };

    const interval = setInterval(checkScheduledBackup, 60000);
    return () => clearInterval(interval);
  }, [user]);
  useEffect(() => {
    document.body.classList.add('app-ready');
    // Skip redundant 5x Firestore seed reads once this device has confirmed initialization
    if (safeStorage.getItem('protyasha_db_seeded_v1') === '1') return;

    const timer = setTimeout(() => {
      const bootstrapNewDatabase = async () => {
        const nowIso = new Date().toISOString();
        try {
          const [{ db, staffDb, safeSetDoc }, { collection, doc, getDoc, getDocs }] = await Promise.all([
            loadFirebase(),
            loadFirestore()
          ]);
          const ensureCollectionSeeded = async <T extends { id: string | number }>(
            metaDocId: string,
            colName: string,
            targetDb: typeof db,
            items: T[],
            normalize: (item: T, idx: number) => Record<string, any>
          ) => {
            try {
              const metaRef = doc(db, 'settings', metaDocId);
              const metaSnap = await getDoc(metaRef);
              if (metaSnap.exists() && metaSnap.data()?.initialized) return true;

              const existingSnap = await getDocs(collection(targetDb, colName));
              if (existingSnap.empty && items.length > 0) {
                await Promise.all(
                  items.map((item, idx) =>
                    safeSetDoc(doc(targetDb, colName, String(item.id)), normalize(item, idx)).catch(() => {})
                  )
                );
              }
              await safeSetDoc(metaRef, { initialized: true, updatedAt: nowIso }, { merge: true }).catch(() => {});
              return true;
            } catch (e) {
              console.warn(`Seed check notice for ${colName}:`, e);
              return false;
            }
          };

          const results = await Promise.all([
            ensureCollectionSeeded('banners_meta', 'banners', db, initialBanners, (b, idx) => ({
              ...b,
              id: String(b.id),
              isActive: b.isActive !== false,
              priority: b.priority ?? idx + 1,
              updatedAt: nowIso
            })),
            ensureCollectionSeeded('channels_meta', 'channels', db, initialPaymentChannels, (ch, idx) => ({
              ...ch,
              id: String(ch.id),
              order: idx + 1,
              updatedAt: nowIso
            })),
            ensureCollectionSeeded('staff_meta', 'staff', staffDb, [], (stf) => stf),
            ensureCollectionSeeded('owners_meta', 'quick_hisab_owners', db, initialQuickHisabOwners, (owner) => ({
              ...owner,
              id: String(owner.id)
            })),
            ensureCollectionSeeded('users_meta', 'users', db, initialAppUsers, (u) => ({
              ...u,
              id: String(u.id),
              role: u.role || 'user',
              status: u.status || 'active'
            }))
          ]);
          if (results.every(Boolean)) {
            safeStorage.setItem('protyasha_db_seeded_v1', '1');
          }
        } catch (err) {
          console.warn('Initial database bootstrap error:', err);
        }
      };

      void bootstrapNewDatabase();
    }, 1800);

    return () => clearTimeout(timer);
  }, []);

  const refreshAllData = useCallback(async (): Promise<{
    offline?: boolean;
    error?: boolean;
    syncedPendingCount?: number;
  }> => {
    if (isDeviceEffectivelyOffline()) {
      setIsDeviceOnline(false);
      return { offline: true };
    }
    try {
      import('./utils/weatherService')
        .then(({ fetchLiveWeather }) => fetchLiveWeather(true))
        .then((w) => {
          if (w) setWeatherData(w);
        })
        .catch(() => {});

      const [{ db, staffDb, flushOfflineSyncQueue, isOfflineFirestoreError }, { collection, doc, getDoc, getDocs }] = await Promise.all([
        loadFirebase(),
        loadFirestore()
      ]);

      const flushRes = await flushOfflineSyncQueue().catch(() => ({
        flushedCount: 0,
        remainingCount: getOfflineQueueCount(),
        hadQuotaError: false,
        stoppedOffline: false
      }));
      if (flushRes.stoppedOffline || isDeviceEffectivelyOffline()) {
        setIsDeviceOnline(false);
        return { offline: true };
      }
      setIsDeviceOnline(true);
      const [
        txSnap,
        staffSnap,
        channelSnap,
        bannerSnap,
        ownerSnap,
        notifSnap,
        serviceSnap,
        systemLockSnap,
        footerSnap,
        adminSnap,
        auditSnap,
        heroCoverSnap,
        loginThemeSnap,
        uiDesignSnap,
        ticketsSnap,
        attendanceSnap,
        binSnap
      ] = await Promise.all([
        getDocs(collection(db, 'transactions')),
        isStaffSheetFirstReadActive()
          ? fetchStaffFromSheet().then((res) => ({
              docs: (res.ok ? mergeStaffWithSheetPreserveAvatars(staffAccountsRef.current, res.staffList) : staffAccountsRef.current).map((s) => ({
                id: s.id,
                data: () => s
              })),
              forEach: (cb: (d: { id: string; data: () => any }) => void) => {
                (res.ok ? mergeStaffWithSheetPreserveAvatars(staffAccountsRef.current, res.staffList) : staffAccountsRef.current).forEach((s) =>
                  cb({ id: s.id, data: () => s })
                );
              }
            }))
          : getDocs(collection(staffDb, 'staff')),
        getDocs(collection(db, 'channels')),
        getDocs(collection(db, 'banners')),
        getDocs(collection(db, 'quick_hisab_owners')),
        getDoc(doc(db, 'settings', 'broadcast_notifications')),
        getDoc(doc(db, 'settings', 'service_control')),
        getDoc(doc(db, 'settings', 'system_lock')).catch(() => null),
        getDoc(doc(db, 'settings', 'footer_config')),
        getDoc(doc(db, 'settings', 'admin_profile')),
        getDoc(doc(db, 'settings', 'audit_logs')),
        getDoc(doc(db, 'settings', 'hero_cover')),
        getDoc(doc(db, 'settings', 'login_theme_config')),
        getDoc(doc(db, 'settings', 'ui_design_config')),
        getDocs(collection(db, 'support_tickets')),
        isAttendanceSheetFirstReadActive()
          ? fetchAttendanceFromSheet().then((res) => {
              const list = res.ok ? res.records : loadCachedAttendanceRecords();
              return {
                docs: list.map((r) => ({ id: r.id, data: () => r })),
                forEach: (cb: (d: { id: string; data: () => any }) => void) => {
                  list.forEach((r) => cb({ id: r.id, data: () => r }));
                }
              };
            })
          : getDocs(collection(db, 'staff_attendance')),
        getDocs(collection(db, 'recycle_bin')).catch(() => null)
      ]);

      const mainTxs: Transaction[] = [];
      txSnap.forEach(d => {
        const data = d.data() as Transaction;
        if (data && (data.id || d.id) && !String(data.id || d.id).startsWith('txn-init-') && data.source !== 'ay-byay') {
          mainTxs.push({ ...data, id: data.id || d.id });
        }
      });
      const mergedMainTxs = mergePendingCollectionDocs<Transaction>('transactions', mainTxs).filter(
        (t) => t && t.id && !String(t.id).startsWith('txn-init-') && t.source !== 'ay-byay'
      );
      setTransactions(mergedMainTxs);
      try {
        safeStorage.setItem('protyasha_transactions', JSON.stringify(mergedMainTxs));
      } catch {}

      const deletedStaffIds = getDeletedStaffIds();
      const rows: StaffAccount[] = [];
      staffSnap.forEach(d => {
        const item = d.data() as StaffAccount;
        const sid = String(item?.id || d.id);
        if (item && item.name && !deletedStaffIds.has(sid)) {
          rows.push({ ...item, id: sid });
        }
      });
      setStaffAccounts(rows);
      broadcastStaffAccounts(rows);

      if (!channelSnap.empty) {
        const rows: (PaymentChannel & { order?: number })[] = [];
        channelSnap.forEach(d => {
          const item = d.data() as PaymentChannel & { order?: number };
          if (item && item.name) rows.push({ ...item, id: String(item.id || d.id) });
        });
        rows.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        setChannels(cleanChannelLogos(rows));
      }

      if (!bannerSnap.empty) {
        const rows: BannerAd[] = [];
        bannerSnap.forEach(d => {
          const item = d.data() as BannerAd;
          if (item && item.imageUrl) rows.push({ ...item, id: String(item.id || d.id), isActive: item.isActive !== false });
        });
        rows.sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
        setBanners(rows);
      }

      if (!ownerSnap.empty) {
        const rows: QuickHisabOwner[] = [];
        ownerSnap.forEach(d => {
          const item = d.data() as QuickHisabOwner;
          if (item && item.name) rows.push({ ...item, id: String(item.id || d.id) });
        });
        setQuickHisabOwners(rows);
      }

      const ticketRows: SupportTicket[] = [];
      ticketsSnap.forEach(d => {
        const item = d.data() as SupportTicket;
        if (item && item.customerName) ticketRows.push({ ...item, id: String(item.id || d.id) });
      });
      setSupportTickets(ticketRows);

      const attendanceRows: StaffAttendanceRecord[] = [];
      attendanceSnap.forEach(d => {
        const normalized = normalizeAttendanceRecord(d.data(), d.id);
        if (normalized) attendanceRows.push(normalized);
      });
      const mergedAttendanceRows = mergePendingCollectionDocs<StaffAttendanceRecord>(
        'staff_attendance',
        attendanceRows,
        (raw, id) => normalizeAttendanceRecord(raw, id)
      );
      setAttendanceRecords(mergedAttendanceRows);
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(mergedAttendanceRows));
      } catch {}

      if (notifSnap.exists() && Array.isArray(notifSnap.data()?.list)) {
        const rawCloud = notifSnap.data().list as NotificationItem[];
        const cleanedCloud = pruneNotificationsLast30Days(cleanDemoNotifications(rawCloud), MAX_CLOUD_NOTIFICATIONS);
        setNotifications(prev => mergeCloudAndLocalNotifications(cleanedCloud, prev));
        if (cleanedCloud.length < rawCloud.length && user?.role === 'admin') {
          cloudSet(['settings', 'broadcast_notifications'], {
            list: cleanedCloud,
            updatedAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
      if (serviceSnap.exists() && serviceSnap.data()?.statuses) {
        const incomingStatuses = serviceSnap.data().statuses as Record<string, ServiceStatusConfig>;
        setServiceStatuses(prev => {
          const merged: Record<string, ServiceStatusConfig> = { ...prev };
          Object.keys(incomingStatuses).forEach(key => {
            const incoming = incomingStatuses[key];
            const isActiveNormalized = incoming?.isActive !== false && String(incoming?.isActive) !== 'false';
            merged[key] = { ...merged[key], ...incoming, isActive: isActiveNormalized };
          });
          try {
            safeStorage.setItem('protyasha_service_statuses', JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }
      if (systemLockSnap && systemLockSnap.exists() && systemLockSnap.data()?.config) {
        const rawLock = systemLockSnap.data()!.config;
        const mergedLock: SystemLockConfig = {
          ...DEFAULT_SYSTEM_LOCK_CONFIG,
          ...rawLock,
          isLocked: rawLock.isLocked === true || String(rawLock.isLocked) === 'true'
        };
        setSystemLock(mergedLock);
        try {
          safeStorage.setItem('protyasha_system_lock', JSON.stringify(mergedLock));
        } catch {}
      }
      if (footerSnap.exists() && footerSnap.data()?.config) {
        setFooterConfig(footerSnap.data().config);
      }
      if (adminSnap.exists()) {
        const ap = adminSnap.data();
        const serverAvatar =
          typeof ap.avatarUrl === 'string' && ap.avatarUrl && !ap.avatarUrl.startsWith('/uploads/')
            ? ap.avatarUrl
            : '';
        if (serverAvatar) {
          setAdminAvatar(serverAvatar);
        }
        if (ap.name || serverAvatar) {
          setUser(prev => {
            if (!prev || prev.role !== 'admin') return prev;
            return {
              ...prev,
              name: ap.name || prev.name,
              phone: ap.phone || prev.phone,
              avatarUrl: serverAvatar || prev.avatarUrl
            };
          });
        }
      }
      if (auditSnap.exists() && Array.isArray(auditSnap.data()?.logs)) {
        const rawLogs = auditSnap.data().logs as AuditLog[];
        const pruned = pruneAuditLogsLast30Days(rawLogs);
        setAuditLogs(pruned);
        if (pruned.length < rawLogs.length && user?.role === 'admin') {
          cloudSet(['settings', 'audit_logs'], {
            logs: pruned,
            updatedAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
      if (heroCoverSnap?.exists()) {
        const hc = heroCoverSnap.data();
        const remoteUrl = typeof hc?.imageUrl === 'string' ? hc.imageUrl.trim() : '';
        setHeroCoverUrl(remoteUrl);
        try {
          if (remoteUrl && (!remoteUrl.startsWith('data:') || remoteUrl.length <= 60000)) {
            safeStorage.setItem('protyasha_hero_cover_url', remoteUrl);
          } else {
            safeStorage.removeItem('protyasha_hero_cover_url');
          }
        } catch {}
        if (remoteUrl.startsWith('data:image/')) {
          void savePersistentImage('hero_cover', remoteUrl);
        } else {
          void deletePersistentImage('hero_cover');
        }
      }
      if (loginThemeSnap?.exists()) {
        const mergedTheme = mergeLoginThemeConfig(loginThemeSnap.data());
        setLoginThemeConfig(mergedTheme);
        if (mergedTheme.logoUrl.startsWith('data:image/')) {
          void savePersistentImage(LOGIN_LOGO_IMAGE_KEY, mergedTheme.logoUrl);
        } else {
          void deletePersistentImage(LOGIN_LOGO_IMAGE_KEY);
        }
        try {
          const themeForLocal = mergedTheme.logoUrl.startsWith('data:')
            ? { ...mergedTheme, logoUrl: '' }
            : mergedTheme;
          safeStorage.setItem(LOGIN_THEME_STORAGE_KEY, JSON.stringify(themeForLocal));
        } catch {}
      }
      if (uiDesignSnap?.exists()) {
        const mergedUi = saveAndApplyUiDesign(mergeUiDesignConfig(uiDesignSnap.data()));
        setUiDesignConfig(mergedUi);
      }
      if (binSnap) {
        const binRows: RecycleBinItem[] = [];
        binSnap.forEach((d) => {
          const item = d.data() as RecycleBinItem;
          if (item && item.entityType && item.payload) {
            binRows.push({ ...item, id: String(item.id || d.id) });
          }
        });
        binRows.sort((a, b) => String(b.deletedAt || '').localeCompare(String(a.deletedAt || '')));
        setRecycleBinItems(binRows);
        setHasLoadedCloudBin(true);
        broadcastRecycleBin(binRows);
      }
      return { offline: false, syncedPendingCount: flushRes.flushedCount };
    } catch (err) {
      const offlineNow = isDeviceEffectivelyOffline();
      let isNetErr = offlineNow;
      if (!isNetErr) {
        try {
          const { isOfflineFirestoreError } = await loadFirebase();
          isNetErr = isOfflineFirestoreError(err);
        } catch {}
      }
      if (isNetErr) {
        setIsDeviceOnline(false);
        return { offline: true };
      }
      return { offline: false, error: true };
    }
  }, []);

  const handleUpdateAdminProfile = async (name: string, avatarUrl: string) => {
    const cleanAvatar = avatarUrl && !avatarUrl.startsWith('/uploads/') ? avatarUrl : '';
    const nowIso = new Date().toISOString();
    setAdminAvatar(cleanAvatar);
    if (cleanAvatar) {
      if (cleanAvatar.startsWith('data:image/')) {
        savePersistentImage('avatar_admin', cleanAvatar);
      }
      safeStorage.setItem('protyasha_admin_avatar', cleanAvatar);
      safeStorage.setItem('protyasha_last_avatar', cleanAvatar);
    }
    if (user?.role === 'admin') {
      const updatedUser = { ...user, name, avatarUrl: cleanAvatar };
      setUser(updatedUser);
      safeStorage.setCriticalItem('protyasha_user', JSON.stringify(updatedUser));
    }
    const adminProfilePayload = {
      name,
      phone: user?.phone || '01777877207',
      avatarUrl: cleanAvatar,
      updatedAt: nowIso
    };
    await cloudSet(['settings', 'admin_profile'], adminProfilePayload, { merge: true }).catch(() => {});
    if (user?.id) {
      await cloudSet(
        ['users', user.id],
        {
          id: user.id,
          name,
          phone: user.phone || '01777877207',
          ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
          role: 'admin',
          status: 'active',
          updatedAt: nowIso
        },
        { merge: true }
      ).catch(() => {});
    }
  };

  const handleUpdateUserProfile = async (updatedData: {
    name: string;
    phone: string;
    pin?: string;
    avatarUrl?: string;
  }): Promise<{ success: boolean; message?: string }> => {
    if (!user) return { success: false, message: 'অনুগ্রহ করে প্রথমে লগইন করুন' };

    try {
      const nowIso = new Date().toISOString();
      const prevPhone = user.phone || '';
      const prevName = user.name || '';
      const targetId = user.id || (user.role === 'admin' ? 'admin-master' : 'usr_' + Date.now());
      const resolvedAvatar =
        updatedData.avatarUrl !== undefined
          ? updatedData.avatarUrl
          : (user.avatarUrl || (user.role === 'admin' ? adminAvatar : '') || '');
      const cleanAvatar = resolvedAvatar && !resolvedAvatar.startsWith('/uploads/') ? resolvedAvatar : '';

      const userData = {
        id: targetId,
        name: updatedData.name,
        phone: updatedData.phone,
        ...(updatedData.pin ? { pin: updatedData.pin } : {}),
        ...(updatedData.avatarUrl !== undefined || cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
        ...(user.role === 'sub-admin' && user.permissions ? { permissions: user.permissions } : {}),
        role: user.role,
        status: 'active' as const,
        updatedAt: nowIso
      };

      await cloudSet(['users', targetId], userData, { merge: true });

      if (user.role === 'staff' && updatedData.pin) {
        const matchedStaff = findMatchedStaffForUser(user, staffAccounts, staffLinks);
        await syncStaffPinEverywhere({
          staffId: matchedStaff?.id || targetId,
          phone: updatedData.phone || user.phone || '',
          newPin: updatedData.pin
        }).catch(() => {});
      }

      // Critical: For Admin accounts, also persist to settings/admin_profile & admin_security so all devices & logins sync in real time
      if (user.role === 'admin') {
        await cloudSet(
          ['settings', 'admin_profile'],
          {
            name: updatedData.name,
            phone: updatedData.phone || '01777877207',
            avatarUrl: cleanAvatar,
            updatedAt: nowIso
          },
          { merge: true }
        );
        if (updatedData.pin) {
          safeStorage.setItem('protyasha_admin_pin', updatedData.pin);
          await cloudSet(
            ['settings', 'admin_security'],
            {
              pin: updatedData.pin,
              updatedAt: nowIso
            },
            { merge: true }
          ).catch(() => {});
        }
      }

      saveStoredUser(userData as any);

      // Bidirectional sync across staff directory, staff_attendance, linked user docs & Ay-Byay payroll
      if (user.role === 'staff' || user.role === 'sub-admin') {
        const matchedStaff = findMatchedStaffForUser(user, staffAccountsRef.current, staffLinks);
        const syncRes = await syncAccountProfileEverywhere({
          userId: targetId,
          staffId: matchedStaff?.id || staffLinks[targetId] || targetId,
          prevPhone,
          prevName,
          name: updatedData.name,
          phone: updatedData.phone,
          avatarUrl: cleanAvatar,
          explicitAvatar: updatedData.avatarUrl !== undefined,
          pin: updatedData.pin,
          role: user.role,
          attendanceRecords: attendanceRecordsRef.current,
          staffAccounts: staffAccountsRef.current,
          quickHisabOwners: quickHisabOwnersRef.current
        }).catch(() => null);
        if (syncRes) {
          setStaffAccounts(syncRes.updatedStaffList);
          setAttendanceRecords(syncRes.updatedAttendanceRecords);
          if (syncRes.updatedQuickHisabOwners && syncRes.updatedQuickHisabOwners.length > 0) {
            setQuickHisabOwners(syncRes.updatedQuickHisabOwners);
          }
          try {
            safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(syncRes.updatedAttendanceRecords));
          } catch {}
        }
      }

      // Reflect immediately in loginUsers state
      setLoginUsers((prev) =>
        prev.map((u) =>
          u.id === targetId
            ? {
                ...u,
                name: updatedData.name,
                phone: updatedData.phone,
                ...(updatedData.avatarUrl !== undefined ? { avatarUrl: cleanAvatar } : cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
                ...(updatedData.pin ? { pin: updatedData.pin } : {}),
                updatedAt: nowIso
              }
            : u
        )
      );

      // If phone number changed, transfer single-device lock to the new phone number
      if (updatedData.phone && updatedData.phone !== user.phone) {
        const { releaseDeviceSession, claimDeviceSession } = await loadDeviceSession();
        await releaseDeviceSession(user).catch(() => {});
        await claimDeviceSession({
          id: targetId,
          phone: updatedData.phone,
          role: user.role,
          name: updatedData.name
        }).catch(() => {});
      }

      // Update Active Session User State
      const updatedSession: UserSession = {
        ...user,
        id: targetId,
        name: updatedData.name,
        phone: updatedData.phone,
        avatarUrl: updatedData.avatarUrl !== undefined ? cleanAvatar : (cleanAvatar || user.avatarUrl),
        ...(user.role === 'sub-admin' && user.permissions ? { permissions: user.permissions } : {})
      };
      setUser(updatedSession);
      safeStorage.setCriticalItem('protyasha_user', JSON.stringify(updatedSession));
      safeStorage.setItem('protyasha_last_phone', updatedData.phone);

      if (cleanAvatar) {
        safeStorage.setItem('protyasha_last_avatar', cleanAvatar);
        if (user.role === 'admin') {
          setAdminAvatar(cleanAvatar);
          if (cleanAvatar.startsWith('data:image/')) {
            savePersistentImage('avatar_admin', cleanAvatar);
          }
          safeStorage.setItem('protyasha_admin_avatar', cleanAvatar);
        } else {
          if (cleanAvatar.startsWith('data:image/')) {
            savePersistentImage(`avatar_user_${targetId}`, cleanAvatar);
          }
        }
      } else if (updatedData.avatarUrl === '' && user.role !== 'admin') {
        deletePersistentImage(`avatar_user_${targetId}`).catch(() => {});
        safeStorage.removeItem(`protyasha_img_avatar_user_${targetId}`);
      }

      logAction('Updated Profile', 'প্রোফাইল ও পাসওয়ার্ড পরিবর্তন', `${updatedData.name} (${updatedData.phone})`);
      return { success: true };
    } catch (err: any) {
      console.error('Profile update error:', err);
      return { success: false, message: err.message || 'সার্ভারে সংরক্ষণ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।' };
    }
  };

  const handleBindMethods = async (data: { phone?: string; gmail?: string; pin?: string }): Promise<{ success: boolean; message?: string }> => {
    if (!user) return { success: false, message: 'লগইন প্রয়োজন' };
    try {
      const targetId = user.id || (user.role === 'admin' ? 'admin-primary' : 'usr_' + Date.now());
      const boundMethods = Array.from(new Set([...(user.boundMethods || []), ...(data.phone ? ['phone' as const] : []), ...(data.gmail ? ['gmail' as const] : [])]));
      
      const updates: any = {
        id: targetId,
        name: user.name || '',
        role: user.role || 'user',
        status: 'active',
        ...data,
        boundMethods,
        updatedAt: new Date().toISOString()
      };

      await cloudSet(['users', targetId], updates, { merge: true });

      const updatedSession: UserSession = { ...user, ...updates };
      setUser(updatedSession);
      safeStorage.setCriticalItem('protyasha_user', JSON.stringify(updatedSession));
      return { success: true };
    } catch (e: any) {
      return { success: false, message: e.message };
    }
  };

  // Modals & Navigation: selectedTransaction opens full page!
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [receiptTransaction, setReceiptTransaction] = useState<Transaction | null>(null);
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [entryType, setEntryType] = useState<'income' | 'expense'>('income');
  const [initialEntryMethod, setInitialEntryMethod] = useState<string>('নগদ');
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [editingNotification, setEditingNotification] = useState<NotificationItem | null>(null);

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [isAppReportOpen, setIsAppReportOpen] = useState(false);
  const [isFooterSettingsOpen, setIsFooterSettingsOpen] = useState(false);
  const [isLoginThemeManagerOpen, setIsLoginThemeManagerOpen] = useState(false);
  const [isUiDesignManagerOpen, setIsUiDesignManagerOpen] = useState(false);
  const [uiDesignConfig, setUiDesignConfig] = useState<UiDesignConfig>(() => {
    const initial = loadUiDesignConfig();
    applyUiDesignToDom(initial);
    return initial;
  });
  const [loginThemeConfig, setLoginThemeConfig] = useState<LoginThemeConfig>(() => {
    try {
      const saved = safeStorage.getItem(LOGIN_THEME_STORAGE_KEY);
      const parsed = saved ? mergeLoginThemeConfig(JSON.parse(saved)) : DEFAULT_LOGIN_THEME_CONFIG;
      if (!parsed.logoUrl) {
        const syncLogo = getSyncPersistentImage(LOGIN_LOGO_IMAGE_KEY);
        if (syncLogo) {
          return { ...parsed, logoUrl: syncLogo };
        }
      }
      return parsed;
    } catch {
      return DEFAULT_LOGIN_THEME_CONFIG;
    }
  });
  const [isChangePinOpen, setIsChangePinOpen] = useState(false);
  const [isBannerManagerOpen, setIsBannerManagerOpen] = useState(false);
  const [isHeroCoverEditorOpen, setIsHeroCoverEditorOpen] = useState(false);
  const [heroCoverUrl, setHeroCoverUrl] = useState<string>(() => {
    const syncImg = getSyncPersistentImage('hero_cover', 'protyasha_hero_cover_url');
    if (syncImg) return syncImg;
    return safeStorage.getItem('protyasha_hero_cover_url') || '';
  });
  const [isChannelManagerOpen, setIsChannelManagerOpen] = useState(false);
  const [isStaffManagerOpen, setIsStaffManagerOpen] = useState(false);
  const [isWeatherOpen, setIsWeatherOpen] = useState(false);
  const [isPrayerTimesOpen, setIsPrayerTimesOpen] = useState(false);
  const [prayerInitialView, setPrayerInitialView] = useState<'daily' | 'ramadan'>('daily');
  const [isQuickHisabOpen, setIsQuickHisabOpen] = useState(false);
  const [isSupportTicketsOpen, setIsSupportTicketsOpen] = useState(false);
  const [isStaffAttendanceOpen, setIsStaffAttendanceOpen] = useState(false);

  // Instant throttled server sync for Staff Attendance when opening the modal or waking the app from background
  const lastAttendanceServerFetchRef = useRef<number>(0);
  useEffect(() => {
    if (!user) return;
    let active = true;

    const refreshAttendanceNow = (force = false) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (safeStorage.getItem('protyasha_offline_mode') === 'true') return;
      const now = Date.now();
      if (!force && now - lastAttendanceServerFetchRef.current < 5000) return;
      lastAttendanceServerFetchRef.current = now;

      if (isAttendanceSheetFirstReadActive()) {
        fetchAttendanceFromSheet()
          .then((res) => {
            if (!active || !res.ok) return;
            const list = res.records
              .map((r) => normalizeAttendanceRecord(r, r.id))
              .filter((r): r is StaffAttendanceRecord => Boolean(r));
            const mergedList = mergePendingCollectionDocs<StaffAttendanceRecord>(
              'staff_attendance',
              list,
              (raw, id) => normalizeAttendanceRecord(raw, id)
            );
            setAttendanceRecords(mergedList);
            try {
              safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(mergedList));
            } catch {}
          })
          .catch(() => {});
        return;
      }

      Promise.all([loadFirebase(), loadFirestore()])
        .then(async ([{ db, isFirestoreQuotaExceeded }, { collection, getDocsFromServer }]) => {
          if (!active || isFirestoreQuotaExceeded()) return;
          try {
            const snap = await getDocsFromServer(collection(db, 'staff_attendance'));
            if (!active) return;
            const list: StaffAttendanceRecord[] = [];
            snap.forEach((dSnap) => {
              const normalized = normalizeAttendanceRecord(dSnap.data(), dSnap.id);
              if (normalized) list.push(normalized);
            });
            const mergedList = mergePendingCollectionDocs<StaffAttendanceRecord>(
              'staff_attendance',
              list,
              (raw, id) => normalizeAttendanceRecord(raw, id)
            );
            setAttendanceRecords(mergedList);
            try {
              safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(mergedList));
            } catch {}
          } catch {}
        })
        .catch(() => {});
    };

    if (isStaffAttendanceOpen) {
      refreshAttendanceNow(true);
    }

    const handleResumeSync = () => refreshAttendanceNow(false);
    window.addEventListener('protyasha-realtime-sync-resume', handleResumeSync);
    window.addEventListener('online', handleResumeSync);
    return () => {
      active = false;
      window.removeEventListener('protyasha-realtime-sync-resume', handleResumeSync);
      window.removeEventListener('online', handleResumeSync);
    };
  }, [Boolean(user), isStaffAttendanceOpen]);
  const [isLaunchingAyByay, setIsLaunchingAyByay] = useState(false);
  const [isLaunchingBillManager, setIsLaunchingBillManager] = useState(false);

  // Active External / Sub-Portal (Bill Management Pro & Income-Expense Accounts)
  const [activePortal, setActivePortal] = useState<'bill-manager' | 'ay-byay' | null>(null);

  const currentScreenLabel = useMemo(() => {
    if (activePortal === 'ay-byay') return 'আয়-ব্যয় পোর্টাল';
    if (activePortal === 'bill-manager') return 'বিল ম্যানেজার প্রো';
    if (isLoginOpen) return 'লগইন স্ক্রিন';
    if (isAuditLogOpen) return 'অডিট লগ ও আইপি রেকর্ড';
    if (isUserManagementOpen) return 'ইউজার ম্যানেজমেন্ট';
    if (isProfileOpen) return 'প্রোফাইল';
    if (activeTab === 'profile') return 'মেনু ও প্রোফাইল';
    if (activeTab === 'transactions') return 'লেনদেন তালিকা';
    if (activeTab === 'ledger') return 'হিসাব ও চার্ট';
    return 'হোম ড্যাশবোর্ড';
  }, [activePortal, isLoginOpen, isAuditLogOpen, isUserManagementOpen, isProfileOpen, activeTab]);

  const currentScreenLabelRef = useRef(currentScreenLabel);
  currentScreenLabelRef.current = currentScreenLabel;

  // Automatic App-Launch IP Logging & Real-Time Presence Tracker (Every Visitor & Member)
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      import('./utils/presenceAndIpLog')
        .then(({ recordAppLaunchIpLog, startAppPresenceTracker }) => {
          if (cancelled) return;
          recordAppLaunchIpLog({
            user: userRef.current,
            eventType: 'app_open',
            currentScreen: currentScreenLabelRef.current
          }).catch(() => {});

          const controller = startAppPresenceTracker({
            user: userRef.current,
            currentScreen: currentScreenLabelRef.current
          });
          presenceControllerRef.current = controller;
        })
        .catch(() => {});
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (presenceControllerRef.current) {
        presenceControllerRef.current.stop();
        presenceControllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    presenceControllerRef.current?.updateState({
      user,
      currentScreen: currentScreenLabel
    });
  }, [user, currentScreenLabel]);

  // Cyber & Bot Security Boot Check + Real-Time Persistent Blocklist Listener
  useEffect(() => {
    let cancelled = false;
    let unsubBlocklist: (() => void) | null = null;

    const timer = window.setTimeout(() => {
      Promise.all([
        import('./utils/securityShield'),
        import('./utils/deviceSession'),
        import('./utils/presenceAndIpLog')
      ])
        .then(async ([secMod, devMod, presMod]) => {
          if (cancelled) return;
          secMod.inspectBootUrlAndBotThreat().catch(() => {});
          unsubBlocklist = secMod.subscribeSecurityBlocklist((cfg) => {
            if (!cancelled) setSecurityBlocklist(cfg);
          });
          const devId = devMod.getDeviceId();
          const net = presMod.getCachedNetworkInfo() || (await presMod.resolveClientNetworkInfo().catch(() => null));
          if (!cancelled) {
            setClientDeviceAndIp({
              deviceId: devId,
              ip: String(net?.ip || '')
            });
          }
        })
        .catch(() => {});
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (unsubBlocklist) unsubBlocklist();
    };
  }, []);

  const isBlockedByFirewall = useMemo(() => {
    if (user?.role === 'admin') return false;
    const ips = securityBlocklist?.blockedIps || [];
    const devs = securityBlocklist?.blockedDeviceIds || [];
    if (clientDeviceAndIp.deviceId && devs.includes(clientDeviceAndIp.deviceId)) return true;
    if (clientDeviceAndIp.ip && clientDeviceAndIp.ip !== 'unknown' && ips.includes(clientDeviceAndIp.ip)) return true;
    return false;
  }, [user?.role, securityBlocklist, clientDeviceAndIp]);

  // Real-Time Subscriptions for Active Presence, Active Sessions & IP Access Logs (Visible to all users), plus Admin-only Security & OTP
  useEffect(() => {
    if (!user) {
      setPresenceRecords([]);
      setActiveDeviceSessions({});
      setIpLogs([]);
      setSecurityThreats([]);
      setPendingOtpCount(0);
      return;
    }

    const isAdminUser = user.role === 'admin';
    if (!isAdminUser) {
      setSecurityThreats([]);
      setPendingOtpCount(0);
    }

    let cancelled = false;
    let unsubPresence: (() => void) | null = null;
    let unsubSessions: (() => void) | null = null;
    let unsubIpLogs: (() => void) | null = null;
    let unsubThreats: (() => void) | null = null;
    let unsubOtpRequests: (() => void) | null = null;

    setPresenceNowMs(Date.now());
    const ticker = window.setInterval(() => setPresenceNowMs(Date.now()), 10_000);

    import('./utils/presenceAndIpLog')
      .then(({ subscribeAppPresence, subscribeIpAccessLogs, pruneExpiredIpAccessLogs }) => {
        if (cancelled) return;
        unsubPresence = subscribeAppPresence(setPresenceRecords);
        unsubIpLogs = subscribeIpAccessLogs(setIpLogs, 600);
        if (isAdminUser) {
          void pruneExpiredIpAccessLogs();
        }
      })
      .catch(() => {});

    loadDeviceSession()
      .then(({ subscribeActiveDeviceSessions }) => {
        if (cancelled) return;
        unsubSessions = subscribeActiveDeviceSessions(setActiveDeviceSessions);
      })
      .catch(() => {});

    if (isAdminUser) {
      import('./utils/securityShield')
        .then(({ subscribeSecurityThreats, pruneExpiredSecurityThreats }) => {
          if (cancelled) return;
          unsubThreats = subscribeSecurityThreats(setSecurityThreats, 250);
          void pruneExpiredSecurityThreats();
        })
        .catch(() => {});

      import('./utils/pinResetOtp')
        .then(({ subscribePinResetRequests }) => {
          if (cancelled) return;
          unsubOtpRequests = subscribePinResetRequests((items) => {
            const now = Date.now();
            const active = items.filter(
              (r) => (r.status === 'pending' || r.status === 'verified') && (r.expiresAt <= 0 || r.expiresAt > now)
            ).length;
            setPendingOtpCount(active);
          });
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      window.clearInterval(ticker);
      if (unsubPresence) unsubPresence();
      if (unsubSessions) unsubSessions();
      if (unsubIpLogs) unsubIpLogs();
      if (unsubThreats) unsubThreats();
      if (unsubOtpRequests) unsubOtpRequests();
    };
  }, [user?.id, user?.role]);

  const livePresenceStats = useMemo(() => {
    let total = 0;
    let registered = 0;
    let unregistered = 0;
    const seenUserIds = new Set<string>();
    const seenPhones = new Set<string>();
    const seenDevices = new Set<string>();
    const ACTIVE_WINDOW_MS = 300_000;
    const clockOffset = Number((globalThis as any).__PCN_SERVER_CLOCK_OFFSET_MS__ || 0);

    const readServerTsMs = (val: any): number => {
      if (!val) return 0;
      if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
      if (typeof val?.toMillis === 'function') {
        const ms = val.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      }
      if (typeof val?.seconds === 'number') {
        return val.seconds * 1000 + Math.floor((val.nanoseconds || 0) / 1e6);
      }
      return 0;
    };

    const normalizeDigits = (val?: string) => {
      const bnMap: Record<string, string> = {
        '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
        '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9'
      };
      const digits = String(val || '').replace(/[০-৯]/g, (c) => bnMap[c] ?? c).replace(/\D/g, '');
      return digits.length > 11 && digits.startsWith('880') ? '0' + digits.slice(3) : digits;
    };

    for (const rec of presenceRecords) {
      if (rec?.isOnline === true && presenceNowMs - Number(rec.lastActiveAt || 0) <= ACTIVE_WINDOW_MS) {
        total += 1;
        if (rec.deviceId) seenDevices.add(rec.deviceId);
        if (rec.isRegistered || rec.userType === 'registered') {
          registered += 1;
          if (rec.userId) seenUserIds.add(String(rec.userId).trim());
          const ph = normalizeDigits(rec.userPhone);
          if (ph) seenPhones.add(ph);
        } else {
          unregistered += 1;
        }
      }
    }

    for (const sess of Object.values(activeDeviceSessions)) {
      if (!sess || sess.isActive !== true) continue;
      const srvMs = readServerTsMs((sess as any).serverLastActiveAt);
      const isLiveSess = srvMs > 0
        ? (presenceNowMs + clockOffset) - srvMs <= ACTIVE_WINDOW_MS
        : presenceNowMs - Number(sess.lastActiveAt || 0) <= ACTIVE_WINDOW_MS;
      if (!isLiveSess) continue;

      const uid = String(sess.userId || '').trim();
      const ph = normalizeDigits(sess.phone);
      const dev = String(sess.deviceId || '').trim();
      if ((uid && seenUserIds.has(uid)) || (ph && seenPhones.has(ph)) || (dev && seenDevices.has(dev))) {
        continue;
      }
      registered += 1;
      total += 1;
      if (uid) seenUserIds.add(uid);
      if (ph) seenPhones.add(ph);
      if (dev) seenDevices.add(dev);
    }

    if (user && user.role !== 'visitor') {
      const selfUid = String(user.id || '').trim();
      const selfPh = normalizeDigits(user.phone);
      if ((!selfUid || !seenUserIds.has(selfUid)) && (!selfPh || !seenPhones.has(selfPh))) {
        registered += 1;
        total += 1;
      }
    }

    return { total, registered, unregistered };
  }, [presenceRecords, activeDeviceSessions, presenceNowMs, user]);

  // Active Real User District State (Defaults stably to preferred or Jamalpur HQ)
  const [currentDistrict, setCurrentDistrict] = useState<DistrictInfo>(() => {
    try {
      const savedName = safeStorage.getItem('protyasha_weather_district_bn');
      if (savedName && savedName !== DEFAULT_BOOT_DISTRICT.nameBn) {
        return { ...DEFAULT_BOOT_DISTRICT, nameBn: savedName };
      }
    } catch {}
    return DEFAULT_BOOT_DISTRICT;
  });

  useEffect(() => {
    if (!user?.id) return;
    void registerFcmDevice(
      {
        userId: user.id,
        role: user.role,
        districtBn: currentDistrict.nameBn,
        districtEn: currentDistrict.nameEn,
      },
      false
    );
  }, [user?.id, user?.role, currentDistrict.nameEn, currentDistrict.nameBn]);

  // Weather data state
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);

  // Method Filter
  const [selectedMethodFilter, setSelectedMethodFilter] = useState<string | null>(null);

  // Delete Transaction Confirmation State
  const [deleteTrx, setDeleteTrx] = useState<Transaction | null>(null);

  // Cache of live fetched prayer timings per district-day so 30s fasting checks stay instant & accurate
  const liveTimingsCacheRef = useRef<{ key: string; timings: PrayerTimings } | null>(null);

  // In-app toast for Sehri/Iftar reminder or permission notices
  const [inAppUpdatePopup, setInAppUpdatePopup] = useState<UpdateCheckResult | null>(null);
  const dismissedUpdateSigRef = useRef<string>('');

  const showAppToast = useCallback((title: string, body?: string, tone: 'emerald' | 'amber' | 'rose' = 'emerald', _durationMs?: number) => {
    const msg = body ? `${title}\n${body}` : title;
    const mappedTone = tone === 'rose' ? 'error' : tone === 'amber' ? 'warning' : 'success';
    showToast(msg, mappedTone);
  }, []);

  // Real-time offline queue monitoring, offline app-shell caching, auto-recovery probe (ONLY while offline), and online sync
  const wasOnlineRef = useRef<boolean>(!isDeviceEffectivelyOffline());
  const lastQueuedToastAtRef = useRef<number>(0);
  const reconnectedBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const performFullOnlineRecovery = useCallback(
    async (notifyUser = true) => {
      if (safeStorage.getItem('protyasha_offline_mode') === 'true') return false;
      const cameBack = !wasOnlineRef.current;
      wasOnlineRef.current = true;
      setIsDeviceOnline(true);

      if (cameBack) {
        setJustReconnectedStrip(true);
        if (reconnectedBannerTimerRef.current) clearTimeout(reconnectedBannerTimerRef.current);
        reconnectedBannerTimerRef.current = setTimeout(() => setJustReconnectedStrip(false), 4500);
        if (notifyUser) {
          sounds.playSuccess();
          showAppToast(
            lang === 'bn' ? 'ইন্টারনেট সংযোগ ফিরে এসেছে!' : 'Back Online!',
            lang === 'bn'
              ? 'পুরো অ্যাপ এখন অনলাইন — সার্ভারের সাথে লাইভ সিঙ্ক চালু হয়েছে।'
              : 'The whole app is online — live server sync has resumed.',
            'emerald',
            4500
          );
        }
      }

      try {
        const fb = await loadFirebase();
        const flushRes = await fb.reconnectAppOnline();
        if (flushRes && flushRes.remainingCount > 0) {
          setPendingSyncStalled(true);
        } else if (flushRes && flushRes.remainingCount === 0) {
          setPendingSyncStalled(false);
        }
      } catch {
        try {
          window.dispatchEvent(new CustomEvent('protyasha-realtime-sync-resume'));
        } catch {}
      }

      // Catch up optional Google Sheets/Cloud backup mirror silently after reconnect
      if (cameBack) {
        void import('./utils/cloudArchiveSync')
          .then((m) => m.triggerSilentCloudArchiveSync())
          .catch(() => {});
      }

      // Ensure offline app-shell cache stays fresh once online
      void warmOfflineAppShell(false);
      return true;
    },
    [lang, showAppToast]
  );

  const handleRetryReconnectNow = useCallback(async () => {
    if (isProbingReconnect) return;
    setIsProbingReconnect(true);
    try {
      const reachable = await probeRealInternetConnectivity(4000);
      if (reachable && safeStorage.getItem('protyasha_offline_mode') !== 'true') {
        await performFullOnlineRecovery(true);
      } else {
        setIsDeviceOnline(false);
        showAppToast(
          lang === 'bn' ? 'এখনও নেটওয়ার্ক পাওয়া যায়নি' : 'Still Offline',
          lang === 'bn'
            ? 'ডাটা বা ওয়াইফাই সংযোগ চালু করুন। আপনার সব কাজ ডিভাইসে নিরাপদ আছে।'
            : 'Please enable mobile data or Wi-Fi. All your work remains safe on this device.',
          'amber',
          4000
        );
      }
    } finally {
      setIsProbingReconnect(false);
    }
  }, [isProbingReconnect, lang, performFullOnlineRecovery, showAppToast]);

  useEffect(() => {
    const syncOnlineStatus = () => {
      const onlineNow = !isDeviceEffectivelyOffline();
      setIsDeviceOnline(onlineNow);
      return onlineNow;
    };

    // Quietly register Service Worker & warm offline app-shell cache after boot (works for all users even before login)
    const warmTimer = setTimeout(() => {
      if (!isDeviceEffectivelyOffline()) {
        void warmOfflineAppShell(false);
      }
    }, 2200);

    const unsubQueue = subscribeOfflineQueue((count) => {
      setPendingOfflineCount(count);
      if (count === 0) setPendingSyncStalled(false);
    });

    const handleOffline = () => {
      wasOnlineRef.current = false;
      setJustReconnectedStrip(false);
      setIsDeviceOnline(false);
      showAppToast(
        lang === 'bn' ? 'অফলাইন মোডে চলছে' : 'Running Offline',
        lang === 'bn'
          ? 'নেটওয়ার্ক নেই — তবুও অ্যাপ কাজ করবে ও সব এন্ট্রি ডিভাইসে নিরাপদ থাকবে। নেটওয়ার্ক ফিরলেই অটো অনলাইন হবে।'
          : 'No network — the app keeps working offline and saves entries locally. It will reconnect automatically.',
        'amber',
        6500
      );
    };

    const handleOnline = () => {
      void performFullOnlineRecovery(true);
    };

    const handleQueued = () => {
      setPendingOfflineCount(getOfflineQueueCount());
      const now = Date.now();
      if (now - lastQueuedToastAtRef.current > 4000) {
        lastQueuedToastAtRef.current = now;
        showAppToast(
          lang === 'bn' ? 'অফলাইনে নিরাপদে সেভ হয়েছে' : 'Saved Offline Safely',
          lang === 'bn'
            ? 'নেটওয়ার্ক চালু হলেই ডেটা স্বয়ংক্রিয়ভাবে সার্ভারে সেভ হবে।'
            : 'Data will automatically upload to the server once online.',
          'amber',
          5000
        );
      }
    };

    const handleSyncComplete = (e: Event) => {
      const detail = (e as CustomEvent)?.detail || {};
      const flushedCount = Number(detail.flushedCount || 0);
      setPendingOfflineCount(getOfflineQueueCount());
      if (flushedCount > 0) {
        sounds.playSuccess();
        showAppToast(
          lang === 'bn' ? 'অফলাইন ডেটা সফলভাবে সেভ হয়েছে!' : 'Offline Data Synced!',
          lang === 'bn'
            ? `${flushedCount} টি অপেক্ষমাণ এন্ট্রি সার্ভারে সফলভাবে আপলোড হয়েছে।`
            : `${flushedCount} pending entries uploaded to the server.`,
          'emerald',
          5500
        );
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener(OFFLINE_ENTRY_QUEUED_EVENT, handleQueued);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, handleSyncComplete);

    // One-time network check message after page load / app refresh
    const bootCheckKey = '__PCN_BOOT_NET_TOAST_SHOWN__';
    let bootTimer: ReturnType<typeof setTimeout> | null = null;
    if (!(globalThis as any)[bootCheckKey]) {
      (globalThis as any)[bootCheckKey] = true;
      bootTimer = setTimeout(() => {
        const onlineNow = syncOnlineStatus();
        const pending = getOfflineQueueCount();
        if (!onlineNow) {
          wasOnlineRef.current = false;
          showAppToast(
            lang === 'bn' ? 'অফলাইন মোডে চালু হয়েছে' : 'Opened in Offline Mode',
            lang === 'bn'
              ? pending > 0
                ? `নেটওয়ার্ক নেই। ${pending} টি ডেটা ডিভাইসে নিরাপদ আছে ও নেটওয়ার্ক ফিরলে অটো সেভ হবে।`
                : 'নেটওয়ার্ক ছাড়াই অ্যাপ চলছে। দেওয়া ডেটা হারাবে না—নেটওয়ার্ক পেলেই অটো অনলাইন ও সিঙ্ক হবে।'
              : pending > 0
                ? `Offline mode active. ${pending} entries are safe locally and will sync automatically.`
                : 'Running offline. Entries stay safe locally and sync automatically once network returns.',
            'amber',
            7000
          );
        } else {
          void loadFirebase()
            .then(async (m) => {
              const ok = await m.testFirestoreConnection();
              if (pending > 0) {
                const flushRes = await m.flushOfflineSyncQueue();
                setPendingOfflineCount(flushRes.remainingCount);
                setPendingSyncStalled(flushRes.remainingCount > 0);
              }
              if (ok) {
                wasOnlineRef.current = true;
                setIsDeviceOnline(true);
                showAppToast(
                  lang === 'bn' ? 'নেটওয়ার্ক সংযুক্ত আছে!' : 'Network Connected!',
                  lang === 'bn'
                    ? 'সার্ভারের সাথে সফলভাবে সংযুক্ত — সব ডেটা লাইভ সিঙ্ক হচ্ছে।'
                    : 'Connected to server — all data is syncing live.',
                  'emerald',
                  4000
                );
              } else if (isDeviceEffectivelyOffline()) {
                wasOnlineRef.current = false;
                setIsDeviceOnline(false);
                showAppToast(
                  lang === 'bn' ? 'অফলাইন মোডে চলছে' : 'Running Offline',
                  lang === 'bn'
                    ? 'সার্ভারে পৌঁছানো যায়নি। নেটওয়ার্ক পেলেই অ্যাপ স্বয়ংক্রিয়ভাবে অনলাইন হবে।'
                    : 'Could not reach server. The app will reconnect automatically once online.',
                  'amber',
                  6000
                );
              }
            })
            .catch(() => {});
        }
      }, 650);
    }

    return () => {
      clearTimeout(warmTimer);
      if (bootTimer) clearTimeout(bootTimer);
      if (reconnectedBannerTimerRef.current) clearTimeout(reconnectedBannerTimerRef.current);
      unsubQueue();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener(OFFLINE_ENTRY_QUEUED_EVENT, handleQueued);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, handleSyncComplete);
    };
  }, [lang, performFullOnlineRecovery, showAppToast]);

  // Gentle static reachability probe STRICTLY while offline (stops immediately once online — zero polling when online!)
  useEffect(() => {
    if (isDeviceOnline) return;
    if (safeStorage.getItem('protyasha_offline_mode') === 'true') return;
    let cancelled = false;
    let checking = false;

    const tryReconnect = async () => {
      if (cancelled || checking) return;
      if (safeStorage.getItem('protyasha_offline_mode') === 'true') return;
      checking = true;
      try {
        const reachable = await probeRealInternetConnectivity(3500);
        if (!cancelled && reachable && safeStorage.getItem('protyasha_offline_mode') !== 'true') {
          await performFullOnlineRecovery(true);
        }
      } finally {
        checking = false;
      }
    };

    const probeTimer = setInterval(() => {
      void tryReconnect();
    }, 8000);

    return () => {
      cancelled = true;
      clearInterval(probeTimer);
    };
  }, [isDeviceOnline, performFullOnlineRecovery]);

  // Push a device-local notification (e.g., Sehri & Iftar timetable for user's own district) without polluting global cloud broadcasts
  const handlePushLocalNotification = useCallback((notif: NotificationItem) => {
    const stamped: NotificationItem = {
      ...notif,
      timestamp: notif.timestamp || Date.now()
    };
    setNotifications(prev => {
      const filtered = prev.filter(n => n.id !== stamped.id);
      const next = pruneNotificationsLast30Days([stamped, ...filtered], MAX_LOCAL_NOTIFICATIONS);
      try {
        safeStorage.setItem('protyasha_notifications', JSON.stringify(next));
      } catch {}
      return next;
    });
    sounds.playSuccess();
    void showNotificationItemInDeviceBar(notif);
    const firstLine = notif.sehriIftarData
      ? `সেহরি শেষ: ${notif.sehriIftarData.sehriEndBn} · ইফতার: ${notif.sehriIftarData.iftarBn}`
      : (notif.bodyBn || '').split('\n')[0] || notif.titleBn;
    showAppToast(notif.titleBn, firstLine, 'emerald', 8000);
  }, [showAppToast]);

  // Automated Real-Time Weather, Prayer Times & Location-Based Sehri/Iftar Notification Monitoring
  useEffect(() => {
    if (!user) return;
    let isSubscribed = true;

    const runAutomatedMonitoring = async () => {
      try {
        const [{ fetchLiveWeather, detectPreciseLocation, getUserPreferredDistrict }, { checkAndGenerateWeatherNotifications }, prayerMod] =
          await Promise.all([
            import('./utils/weatherService'),
            import('./utils/weatherNotificationService'),
            import('./utils/prayerTimeService')
          ]);
        if (!isSubscribed) return;

        const preferred = getUserPreferredDistrict();
        let activeDistrict = preferred || currentDistrict;

        // Auto-detect user's real district via silent GPS or Bangladesh IP fallback if no manual district is pinned
        if (!preferred) {
          const { district } = await detectPreciseLocation(false);
          if (district && isSubscribed) {
            if (district.nameEn !== currentDistrict.nameEn) {
              setCurrentDistrict(district);
            }
            activeDistrict = district;
          }
        }

        const nowLocal = new Date();
        const localDateStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
        const todayKey = `${activeDistrict.nameEn}_${localDateStr}`;
        let liveTimings: PrayerTimings | undefined =
          liveTimingsCacheRef.current?.key === todayKey ? liveTimingsCacheRef.current.timings : undefined;

        const [w, fetchedTimings] = await Promise.all([
          fetchLiveWeather().catch(() => null),
          liveTimings ? Promise.resolve(liveTimings) : prayerMod.fetchLivePrayerTimes(activeDistrict).catch(() => null)
        ]);

        if (fetchedTimings) {
          liveTimings = fetchedTimings;
          liveTimingsCacheRef.current = { key: todayKey, timings: fetchedTimings };
        }

        if (!isSubscribed) return;
        if (w) setWeatherData(w);

        let toastToTrigger: NotificationItem | null = null;
        const deviceBarQueue: NotificationItem[] = [];
        setNotifications(prevNotifications => {
          let working = prevNotifications;
          let newlyAdded: NotificationItem | null = null;

          // 1. Weather Notifications (user's own district)
          if (w) {
            const weatherRes = checkAndGenerateWeatherNotifications(w, working);
            working = weatherRes.updatedNotifications;
            if (weatherRes.newlyAdded) {
              newlyAdded = weatherRes.newlyAdded;
              deviceBarQueue.push(weatherRes.newlyAdded);
            }
          }

          // 2. Pre-Waqt Prayer Time Notifications (before each waqt starts, user's own district)
          const prayerRes = prayerMod.checkAndGeneratePrayerNotifications(activeDistrict, working, liveTimings);
          working = prayerRes.updatedNotifications;
          if (prayerRes.newlyAdded) {
            newlyAdded = prayerRes.newlyAdded;
            deviceBarQueue.push(prayerRes.newlyAdded);
          }

          // 3. 3x Daily Scheduled (2 AM, 12 PM, 4 PM) & Pre-Time Sehri/Iftar Schedule Notifications
          const fastingEnabled = prayerMod.isFastingReminderEnabled();
          const fastingRes = prayerMod.checkAndGenerateFastingReminders(activeDistrict, working, fastingEnabled, liveTimings);
          working = fastingRes.updatedNotifications;
          if (fastingRes.newlyAdded) {
            newlyAdded = fastingRes.newlyAdded;
            toastToTrigger = fastingRes.newlyAdded;
            deviceBarQueue.push(fastingRes.newlyAdded);
          }

          if (newlyAdded) {
            const trimmed = pruneNotificationsLast30Days(working, MAX_LOCAL_NOTIFICATIONS);
            try {
              safeStorage.setItem('protyasha_notifications', JSON.stringify(trimmed));
            } catch (e) {
              console.warn('LocalStorage limit reached for notifications:', e);
            }
            if (newlyAdded.type === 'alert') {
              sounds.playSuccess();
            }
            return trimmed;
          }
          return prevNotifications;
        });

        deviceBarQueue.slice(-2).forEach((notifItem) => {
          void showNotificationItemInDeviceBar(notifItem);
        });

        // Sync upcoming background schedule slots (3x daily Sehri/Iftar at 2 AM, 12 PM, 4 PM + pre-waqt prayer alerts) to Service Worker
        void (async () => {
          try {
            const fastingEnabled = prayerMod.isFastingReminderEnabled();
            const baseTimings = liveTimings || prayerMod.calculateLocalPrayerTimes(activeDistrict, nowLocal);
            const upcomingCards: Array<{
              id: string;
              triggerAtMs: number;
              title: string;
              body: string;
              imageUrl?: string;
              link: string;
              urgent?: boolean;
            }> = [];
            const nowMs = Date.now();
            const sehriEndMs = baseTimings.raw.sehriEnd.getTime();
            const iftarMs = baseTimings.raw.maghrib.getTime();
            const citySlug = (activeDistrict.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');

            // A) Upcoming Pre-Waqt Prayer alerts (15 mins before each Fard prayer starts)
            const preWaqtList = [
              { key: 'fajr', nameBn: 'ফজর', timeBn: baseTimings.fajr, ms: baseTimings.raw.fajr.getTime() - 15 * 60 * 1000 },
              { key: 'dhuhr', nameBn: 'যোহর', timeBn: baseTimings.dhuhr, ms: baseTimings.raw.dhuhr.getTime() - 15 * 60 * 1000 },
              { key: 'asr', nameBn: 'আসর', timeBn: baseTimings.asr, ms: baseTimings.raw.asr.getTime() - 15 * 60 * 1000 },
              { key: 'maghrib', nameBn: 'মাগরিব', timeBn: baseTimings.maghrib, ms: baseTimings.raw.maghrib.getTime() - 15 * 60 * 1000 },
              { key: 'isha', nameBn: 'ইশা', timeBn: baseTimings.isha, ms: baseTimings.raw.isha.getTime() - 15 * 60 * 1000 },
            ];
            for (const pw of preWaqtList) {
              if (pw.ms > nowMs - 5 * 60 * 1000) {
                upcomingCards.push({
                  id: `prayer_pre_${pw.key}_${citySlug}_${localDateStr}`,
                  triggerAtMs: pw.ms,
                  title: `🕌 আর ১৫ মিনিট পর ${pw.nameBn} ওয়াক্ত শুরু — ${activeDistrict.nameBn}`,
                  body: `${pw.nameBn} ওয়াক্ত শুরু: ${pw.timeBn} | ফজর ${baseTimings.fajr} · যোহর ${baseTimings.dhuhr} · আসর ${baseTimings.asr} · মাগরিব ${baseTimings.maghrib} · ইশা ${baseTimings.isha}`,
                  link: '/#notifications',
                });
              }
            }

            // B) 3x Daily Scheduled Sehri & Iftar timetable cards (2 AM, 12 PM, 4 PM) + urgent 10m alerts
            if (fastingEnabled) {
              const { renderNotificationCardDataUrl } = await import('./utils/notificationCardRenderer');
              const { resolveBarImageUrl } = await import('./utils/fcmClient');

              for (const dayOffset of [0, 1]) {
                const targetDay = new Date(nowLocal);
                targetDay.setDate(targetDay.getDate() + dayOffset);
                const dayYmd = `${targetDay.getFullYear()}-${String(targetDay.getMonth() + 1).padStart(2, '0')}-${String(targetDay.getDate()).padStart(2, '0')}`;
                const dayTimings = dayOffset === 0 ? baseTimings : prayerMod.calculateLocalPrayerTimes(activeDistrict, targetDay);
                for (const schedSlot of prayerMod.SEHRI_IFTAR_DAILY_SLOTS) {
                  const triggerDate = new Date(targetDay);
                  triggerDate.setHours(schedSlot.hour, schedSlot.minute, 0, 0);
                  const triggerMs = triggerDate.getTime();
                  if (triggerMs > nowMs - 10 * 60 * 1000 && triggerMs <= nowMs + 26 * 3600 * 1000) {
                    const cardId = `fasting_sched_${schedSlot.key}_${citySlug}_${dayYmd}`;
                    const notifModel = prayerMod.buildSehriIftarScheduleNotification(
                      activeDistrict,
                      dayTimings,
                      'daily_schedule',
                      {
                        idOverride: cardId,
                        now: triggerDate,
                        scheduleLabelBn: schedSlot.labelBn,
                        scheduleLabelEn: schedSlot.labelEn,
                      }
                    );
                    const rawImg = await renderNotificationCardDataUrl(
                      buildCardPayloadFromNotificationItem(notifModel)
                    ).catch(() => undefined);
                    const imageUrl = rawImg ? await resolveBarImageUrl(rawImg).catch(() => rawImg) : undefined;
                    upcomingCards.push({
                      id: cardId,
                      triggerAtMs: triggerMs,
                      title: notifModel.titleBn,
                      body: `সেহরি শেষ: ${dayTimings.sehriEnd} · ফজর: ${dayTimings.fajr} · ইফতার: ${dayTimings.maghrib}`,
                      imageUrl,
                      link: '/#sehri-iftar',
                    });
                  }
                }
              }

              const defs: Array<{
                dayOffset: number;
                target: 'sehri' | 'iftar';
                offsetMs: number;
                key: string;
                slotType: 'sehri_reminder' | 'sehri_time' | 'iftar_reminder' | 'iftar_time';
                minsLeft?: number;
                urgent: boolean;
              }> = [];

              for (const dayOffset of [0, 1]) {
                defs.push(
                  { dayOffset, target: 'sehri', offsetMs: -10 * 60 * 1000, key: 'sehri_10m', slotType: 'sehri_reminder', minsLeft: 10, urgent: true },
                  { dayOffset, target: 'sehri', offsetMs: -5 * 60 * 1000, key: 'sehri_5m', slotType: 'sehri_reminder', minsLeft: 5, urgent: true },
                  { dayOffset, target: 'sehri', offsetMs: -60 * 1000, key: 'sehri_1m', slotType: 'sehri_reminder', minsLeft: 1, urgent: true },
                  { dayOffset, target: 'sehri', offsetMs: 0, key: 'sehri_now', slotType: 'sehri_time', urgent: true },
                  { dayOffset, target: 'iftar', offsetMs: -10 * 60 * 1000, key: 'iftar_10m', slotType: 'iftar_reminder', minsLeft: 10, urgent: true },
                  { dayOffset, target: 'iftar', offsetMs: -5 * 60 * 1000, key: 'iftar_5m', slotType: 'iftar_reminder', minsLeft: 5, urgent: true },
                  { dayOffset, target: 'iftar', offsetMs: -60 * 1000, key: 'iftar_1m', slotType: 'iftar_reminder', minsLeft: 1, urgent: true },
                  { dayOffset, target: 'iftar', offsetMs: 0, key: 'iftar_now', slotType: 'iftar_time', urgent: true }
                );
              }

              for (const slot of defs) {
                const targetDay = new Date(nowLocal);
                targetDay.setDate(targetDay.getDate() + slot.dayOffset);
                const dayYmd = `${targetDay.getFullYear()}-${String(targetDay.getMonth() + 1).padStart(2, '0')}-${String(targetDay.getDate()).padStart(2, '0')}`;
                const dayTimings = slot.dayOffset === 0 ? baseTimings : prayerMod.calculateLocalPrayerTimes(activeDistrict, targetDay);
                const baseMs = slot.target === 'sehri' ? dayTimings.raw.sehriEnd.getTime() : dayTimings.raw.maghrib.getTime();
                const targetMs = baseMs + slot.offsetMs;
                if (targetMs > nowMs - 10 * 60 * 1000 && targetMs <= nowMs + 36 * 3600 * 1000) {
                  const slotId = `bg_${slot.key}_${citySlug}_${dayYmd}`;
                  const notifModel = prayerMod.buildSehriIftarScheduleNotification(
                    activeDistrict,
                    dayTimings,
                    slot.slotType,
                    { idOverride: slotId, minsLeft: slot.minsLeft, now: new Date(targetMs) }
                  );
                  const isMajorCard = slot.dayOffset === 0 && (slot.key === 'sehri_10m' || slot.key === 'iftar_10m' || slot.key === 'sehri_now' || slot.key === 'iftar_now');
                  const rawImg = isMajorCard
                    ? await renderNotificationCardDataUrl(buildCardPayloadFromNotificationItem(notifModel)).catch(() => undefined)
                    : undefined;
                  const imageUrl = rawImg ? await resolveBarImageUrl(rawImg).catch(() => rawImg) : undefined;
                  const bodyText =
                    slot.target === 'sehri'
                      ? `সেহরি শেষ: ${dayTimings.sehriEnd} · ফজর: ${dayTimings.fajr}`
                      : `ইফতার ও মাগরিব: ${dayTimings.maghrib} · সূর্যাস্ত: ${dayTimings.sunset}`;
                  upcomingCards.push({
                    id: slotId,
                    triggerAtMs: targetMs,
                    title: notifModel.titleBn,
                    body: bodyText,
                    imageUrl,
                    link: '/#sehri-iftar',
                    urgent: slot.urgent,
                  });
                }
              }
            }

            const tomorrowDate = new Date(nowLocal);
            tomorrowDate.setDate(tomorrowDate.getDate() + 1);
            const tomorrowTimings = prayerMod.calculateLocalPrayerTimes(activeDistrict, tomorrowDate);
            const liveBarEnabled = prayerMod.isFastingLiveBarEnabled();

            await syncBackgroundWorkerSchedule({
              districtBn: activeDistrict.nameBn,
              districtEn: activeDistrict.nameEn,
              fastingReminderEnabled: fastingEnabled,
              fastingTargets: {
                sehriEndMs,
                iftarMs,
                tomorrowSehriEndMs: tomorrowTimings.raw.sehriEnd.getTime(),
                districtBn: activeDistrict.nameBn,
                districtEn: activeDistrict.nameEn,
                sehriEndBn: baseTimings.sehriEnd,
                fajrBn: baseTimings.fajr,
                iftarBn: baseTimings.maghrib,
                liveBarEnabled,
              },
              scheduledCards: upcomingCards,
            });

            void updateRegisteredFcmDistrictMeta({
              districtBn: activeDistrict.nameBn,
              districtEn: activeDistrict.nameEn,
              lat: activeDistrict.lat,
              lon: activeDistrict.lon,
              fastingReminderEnabled: fastingEnabled,
            });
          } catch {}
        })();

        if (toastToTrigger) {
          const item = toastToTrigger as NotificationItem;
          const summaryLine = item.sehriIftarData
            ? `সেহরি শেষ: ${item.sehriIftarData.sehriEndBn} · ইফতার: ${item.sehriIftarData.iftarBn}`
            : (item.bodyBn || '').split('\n')[0];
          showAppToast(item.titleBn, summaryLine, 'emerald', 8000);
        }
      } catch (err) {
        console.warn('Automated monitoring background error:', err);
      }
    };

    // Defer initial monitoring so app launch & first paint are instant
    const initialTimer = setTimeout(runAutomatedMonitoring, 2600);
    // Check periodically in background
    const interval = setInterval(runAutomatedMonitoring, 5 * 60 * 1000);
    return () => {
      isSubscribed = false;
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [Boolean(user), currentDistrict.nameEn, showAppToast]);

  // Dedicated 30-second Pre-Waqt Prayer & Scheduled Sehri/Iftar Real-Time Checker
  useEffect(() => {
    if (!user) return;
    const checkPrayerAndFastingSchedule = async () => {
      const [{ getUserPreferredDistrict }, prayerMod] = await Promise.all([
        import('./utils/weatherService'),
        import('./utils/prayerTimeService')
      ]);
      const fastingEnabled = prayerMod.isFastingReminderEnabled();

      const activeDistrict = getUserPreferredDistrict() || currentDistrict;
      const nowLocal = new Date();
      const localDateStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
      const todayKey = `${activeDistrict.nameEn}_${localDateStr}`;
      let liveTimings: PrayerTimings | undefined =
        liveTimingsCacheRef.current?.key === todayKey ? liveTimingsCacheRef.current.timings : undefined;

      if (!liveTimings) {
        try {
          const fetched = await prayerMod.fetchLivePrayerTimes(activeDistrict);
          if (fetched) {
            liveTimings = fetched;
            liveTimingsCacheRef.current = { key: todayKey, timings: fetched };
          }
        } catch {}
      }

      let newestItem: NotificationItem | null = null;
      setNotifications(prev => {
        let working = prev;

        const prayerRes = prayerMod.checkAndGeneratePrayerNotifications(activeDistrict, working, liveTimings);
        working = prayerRes.updatedNotifications;
        if (prayerRes.newlyAdded) {
          newestItem = prayerRes.newlyAdded;
        }

        if (fastingEnabled) {
          const fastingRes = prayerMod.checkAndGenerateFastingReminders(
            activeDistrict,
            working,
            fastingEnabled,
            liveTimings
          );
          working = fastingRes.updatedNotifications;
          if (fastingRes.newlyAdded) {
            newestItem = fastingRes.newlyAdded;
          }
        }

        if (newestItem) {
          const trimmed = pruneNotificationsLast30Days(working, MAX_LOCAL_NOTIFICATIONS);
          try {
            safeStorage.setItem('protyasha_notifications', JSON.stringify(trimmed));
          } catch {}
          return trimmed;
        }
        return prev;
      });

      if (newestItem) {
        const item = newestItem as NotificationItem;
        const slotType = item.sehriIftarData?.slotType;
        if (slotType === 'sehri_time' || slotType === 'iftar_time') {
          sounds.playFastingAlert('time_reached');
        } else if (slotType === 'sehri_reminder' || slotType === 'iftar_reminder') {
          sounds.playFastingAlert('countdown');
        } else {
          sounds.playSuccess();
        }
        void showNotificationItemInDeviceBar(item);
        const summaryLine = item.sehriIftarData
          ? `সেহরি শেষ: ${item.sehriIftarData.sehriEndBn} · ইফতার: ${item.sehriIftarData.iftarBn}`
          : item.bodyBn.split('\n')[0];
        showAppToast(item.titleBn, summaryLine, 'emerald', 9000);
      }
    };

    const initialCheck = setTimeout(() => { void checkPrayerAndFastingSchedule(); }, 1800);
    const interval = setInterval(() => { void checkPrayerAndFastingSchedule(); }, 15 * 1000);
    const handleSettingChange = (e: Event) => {
      const custom = e as CustomEvent<{ enabled: boolean }>;
      if (custom.detail?.enabled) {
        void checkPrayerAndFastingSchedule();
      }
    };
    const handleDistrictChange = () => {
      liveTimingsCacheRef.current = null;
      void checkPrayerAndFastingSchedule();
    };
    window.addEventListener('fasting-reminder-setting-changed', handleSettingChange);
    window.addEventListener('fasting-district-changed', handleDistrictChange);

    return () => {
      clearTimeout(initialCheck);
      clearInterval(interval);
      window.removeEventListener('fasting-reminder-setting-changed', handleSettingChange);
      window.removeEventListener('fasting-district-changed', handleDistrictChange);
    };
  }, [Boolean(user), currentDistrict, showAppToast]);

  // Live Android Notification Bar Countdown (Sehri & Iftar remaining time, exact boundary wake-up for last 10 minutes)
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const TEN_MIN_MS = 10 * 60 * 1000;

    const updateLiveBar = async () => {
      if (cancelled) return;
      let nextDelayMs = 30 * 1000;
      try {
        const [{ getUserPreferredDistrict }, prayerMod] = await Promise.all([
          import('./utils/weatherService'),
          import('./utils/prayerTimeService'),
        ]);
        if (cancelled) return;

        const activeDistrict = getUserPreferredDistrict() || currentDistrict;
        const nowLocal = new Date();
        const localDateStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
        const todayKey = `${activeDistrict.nameEn}_${localDateStr}`;
        const timings =
          liveTimingsCacheRef.current?.key === todayKey
            ? liveTimingsCacheRef.current.timings
            : prayerMod.calculateLocalPrayerTimes(activeDistrict, nowLocal);

        const bar = prayerMod.getLiveFastingBarPayload(activeDistrict, timings, nowLocal);
        const tomorrowDate = new Date(nowLocal);
        tomorrowDate.setDate(tomorrowDate.getDate() + 1);
        const tomorrowTimings = prayerMod.calculateLocalPrayerTimes(activeDistrict, tomorrowDate);

        // Fire persistent in-app chime + toast on 10m / 5m / 1m / exact checkpoints even if device bar is disabled
        let isUrgent = false;
        if (bar.alertCheckpointKey) {
          const gateKey = `pcn_bar_evt_${bar.alertCheckpointKey}`;
          if (safeStorage.getItem(gateKey) !== '1') {
            safeStorage.setItem(gateKey, '1');
            isUrgent = true;
            if (prayerMod.isFastingReminderEnabled()) {
              sounds.playFastingAlert(bar.isExactMoment ? 'time_reached' : 'countdown');
              showAppToast(
                bar.title,
                bar.body,
                bar.isExactMoment ? 'emerald' : 'amber',
                9000
              );
            }
          }
        }

        if (prayerMod.isFastingLiveBarEnabled()) {
          await syncLiveFastingBarNotification(
            {
              title: bar.title,
              body: bar.body,
              isUrgent,
              isExactMoment: bar.isExactMoment,
              remainingMs: bar.remainingMs,
              targetMs: bar.targetMs,
              targetType: bar.targetType,
            },
            {
              sehriEndMs: timings.raw.sehriEnd.getTime(),
              iftarMs: timings.raw.maghrib.getTime(),
              tomorrowSehriEndMs: tomorrowTimings.raw.sehriEnd.getTime(),
              districtBn: activeDistrict.nameBn,
              districtEn: activeDistrict.nameEn,
              sehriEndBn: timings.sehriEnd,
              fajrBn: timings.fajr,
              iftarBn: timings.maghrib,
              liveBarEnabled: true,
            }
          );
        } else {
          await cancelLiveFastingBarNotification();
        }

        // Never sleep past the 10-minute mark! Wake every 5s during last 10m / exact moment,
        // otherwise wake at most 30s or right when entering the last 10 minutes.
        if (bar.isLastTenMinutes || bar.isExactMoment) {
          nextDelayMs = 5 * 1000;
        } else if (bar.remainingMs > TEN_MIN_MS) {
          nextDelayMs = Math.min(30 * 1000, Math.max(1000, bar.remainingMs - TEN_MIN_MS + 250));
        } else {
          nextDelayMs = 5 * 1000;
        }
      } catch {}

      if (!cancelled) {
        timerId = setTimeout(() => { void updateLiveBar(); }, nextDelayMs);
      }
    };

    const startTimer = setTimeout(() => { void updateLiveBar(); }, 1500);
    const handleBarSettingChange = (e: Event) => {
      const custom = e as CustomEvent<{ enabled: boolean }>;
      if (timerId) clearTimeout(timerId);
      if (custom.detail?.enabled) {
        void updateLiveBar();
      } else {
        void cancelLiveFastingBarNotification();
      }
    };
    const handleDistrictChange = () => {
      if (timerId) clearTimeout(timerId);
      void updateLiveBar();
    };
    window.addEventListener('fasting-live-bar-setting-changed', handleBarSettingChange);
    window.addEventListener('fasting-district-changed', handleDistrictChange);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('fasting-live-bar-setting-changed', handleBarSettingChange);
      window.removeEventListener('fasting-district-changed', handleDistrictChange);
    };
  }, [Boolean(user), currentDistrict, showAppToast]);

  // Handle manual or automatic app update check & display in-app update popup
  const handleUpdateCheckResult = useCallback(
    async (res: UpdateCheckResult, isBackgroundCheck: boolean = false) => {
      if (res.status === 'update_available') {
        const {
          buildUpdateNotificationItem,
          getUpdateSignature,
          hasUpdateBeenNotified,
          isUpdateSkipped,
          isUpdateSnoozed,
          markUpdateNotified
        } = await import('./utils/appVersion');

        const sig = getUpdateSignature(res);
        const isSkipped = isUpdateSkipped(res);
        const isSnoozed = isUpdateSnoozed(res);
        const isDismissedThisSession = dismissedUpdateSigRef.current === sig;

        if (!isSkipped && !isSnoozed && !hasUpdateBeenNotified(res)) {
          const updateNotif = buildUpdateNotificationItem(res);
          setNotifications(prev => {
            if (prev.some(n => n.id === updateNotif.id)) return prev;
            const next = pruneNotificationsLast30Days([updateNotif, ...prev], MAX_LOCAL_NOTIFICATIONS);
            try {
              safeStorage.setItem('protyasha_notifications', JSON.stringify(next));
            } catch {}
            return next;
          });

          markUpdateNotified(res);

          if (isBackgroundCheck) {
            void showNotificationItemInDeviceBar(updateNotif);
          }
        }

        if (isSkipped && !isBackgroundCheck) {
          showAppToast(
            lang === 'bn'
              ? `আপনার অ্যাপটি সর্বশেষ ভার্সনে (v${res.currentVersion}) আপডেট করা আছে`
              : `App is up to date on the latest version (v${res.currentVersion})`,
            lang === 'bn' ? 'সকল নতুন ফিচার সক্রিয় রয়েছে।' : 'All latest features are active.',
            'emerald',
            4500
          );
          return;
        }

        if (!isBackgroundCheck || (!isSkipped && !isSnoozed && !isDismissedThisSession)) {
          setInAppUpdatePopup(res);
        }
      } else if (!isBackgroundCheck && res.status === 'up_to_date') {
        showAppToast(
          lang === 'bn'
            ? `অ্যাপটি সর্বশেষ ভার্সনে (v${res.currentVersion}) আপডেট করা আছে`
            : `App is up to date on the latest version (v${res.currentVersion})`,
          lang === 'bn' ? 'সকল নতুন ফিচার সক্রিয় রয়েছে।' : 'All latest features are active.',
          'emerald',
          4500
        );
      }
    },
    [lang, showAppToast]
  );

  // One-time startup check + Real-time Cloud Firestore listener for genuine new app updates (deferred)
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { checkForAppUpdates } = await import('./utils/appVersion');
        const res = await checkForAppUpdates();
        if (active && res.status === 'update_available') {
          void handleUpdateCheckResult(res, true);
        }
      } catch {}
    }, 3500);

    let unsubscribeVersion: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { doc, onSnapshot }]) => {
        if (!active) return;
        unsubscribeVersion = onSnapshot(
          doc(db, 'settings', 'app_version'),
          async (snap) => {
            if (!snap.exists()) return;
            try {
              const { buildCloudUpdateResult } = await import('./utils/appVersion');
              const res = buildCloudUpdateResult(snap.data());
              if (res) {
                void handleUpdateCheckResult(res, true);
              }
            } catch {}
          },
          (err) => {
            handleFirestoreError(err, OperationType.GET, 'settings/app_version');
          }
        );
      })
      .catch(() => {});

    return () => {
      active = false;
      clearTimeout(timer);
      if (unsubscribeVersion) unsubscribeVersion();
    };
  }, [handleUpdateCheckResult]);

  // Listen for iframe portal messages (e.g., in-app back button inside portal)
  useEffect(() => {
    const handlePortalMessage = (event: MessageEvent) => {
      if (event.data?.action === 'close_portal') {
        setActivePortal(null);
      }
    };
    window.addEventListener('message', handlePortalMessage);
    return () => window.removeEventListener('message', handlePortalMessage);
  }, []);

  // Real-time synchronization for staffAccounts from Ay-Byay payroll deductions
  useEffect(() => {
    const handleStaffChanged = (event: any) => {
      if (event.detail && Array.isArray(event.detail)) {
        const deleted = getDeletedStaffIds();
        const filtered = event.detail.filter((s: StaffAccount) => s && s.id && !deleted.has(String(s.id)));
        setStaffAccounts(filtered);
        try {
          safeStorage.setItem('protyasha_staff', JSON.stringify(filtered));
        } catch {}
      }
    };
    window.addEventListener('staff-data-changed', handleStaffChanged);
    return () => window.removeEventListener('staff-data-changed', handleStaffChanged);
  }, []);

  // Real-time Enforcement: Kick users out of services if they are deactivated by admin
  useEffect(() => {
    // Helper to check if a service is explicitly deactivated
    const isDeactivated = (svcId: string) => {
      if (user?.role === 'admin') {
        return false;
      }
      const s = serviceStatuses[svcId];
      if (!s) return false;
      return s.isActive === false || String(s.isActive) === 'false';
    };

    // Force check all entry points
    if (activePortal === 'bill-manager' && isDeactivated('billManager')) {
      setActivePortal(null);
      setActiveServiceNotice({
        name: 'বিল ম্যানেজমেন্ট প্রো',
        title: serviceStatuses.billManager?.title,
        message: serviceStatuses.billManager?.customMessage,
        logoUrl: serviceStatuses.billManager?.logoUrl
      });
    }
    if (activePortal === 'ay-byay' && isDeactivated('ayByay')) {
      setActivePortal(null);
      setActiveServiceNotice({
        name: 'আয়-ব্যয় হিসাব',
        title: serviceStatuses.ayByay?.title,
        message: serviceStatuses.ayByay?.customMessage,
        logoUrl: serviceStatuses.ayByay?.logoUrl
      });
    }
    if (activeTab === 'transactions' && isDeactivated('transactions')) {
      setActiveTab('home');
      setActiveServiceNotice({
        name: 'সকল লেনদেন ও স্টেটমেন্ট',
        title: serviceStatuses.transactions?.title,
        message: serviceStatuses.transactions?.customMessage,
        logoUrl: serviceStatuses.transactions?.logoUrl
      });
    }
    if (activeTab === 'ledger' && isDeactivated('ledger')) {
      setActiveTab('home');
      setActiveServiceNotice({
        name: 'অডিট ও রিপোর্ট খাতা',
        title: serviceStatuses.ledger?.title,
        message: serviceStatuses.ledger?.customMessage,
        logoUrl: serviceStatuses.ledger?.logoUrl
      });
    }
    if (isStaffManagerOpen && isDeactivated('staffManager')) {
      setIsStaffManagerOpen(false);
      setActiveServiceNotice({
        name: 'স্টাফ কালেকশন ও কোম্পানি পাওনা',
        title: serviceStatuses.staffManager?.title,
        message: serviceStatuses.staffManager?.customMessage,
        logoUrl: serviceStatuses.staffManager?.logoUrl
      });
    }
    if (isQuickHisabOpen && isDeactivated('quickHisab')) {
      setIsQuickHisabOpen(false);
      setActiveServiceNotice({
        name: 'কুইক হিসাব ও লভ্যাংশ বণ্টন',
        title: serviceStatuses.quickHisab?.title,
        message: serviceStatuses.quickHisab?.customMessage,
        logoUrl: serviceStatuses.quickHisab?.logoUrl
      });
    }
    if (isSupportTicketsOpen && isDeactivated('supportTickets')) {
      setIsSupportTicketsOpen(false);
      setActiveServiceNotice({
        name: 'সাপোর্ট টিকেট ও কমপ্লেইন',
        title: serviceStatuses.supportTickets?.title,
        message: serviceStatuses.supportTickets?.customMessage,
        logoUrl: serviceStatuses.supportTickets?.logoUrl
      });
    }
    if (isStaffAttendanceOpen && isDeactivated('staffAttendance')) {
      setIsStaffAttendanceOpen(false);
      setActiveServiceNotice({
        name: 'স্টাফ হাজিরা ও ছুটি',
        title: serviceStatuses.staffAttendance?.title,
        message: serviceStatuses.staffAttendance?.customMessage,
        logoUrl: serviceStatuses.staffAttendance?.logoUrl
      });
    }
  }, [user, serviceStatuses, activePortal, activeTab, isStaffManagerOpen, isQuickHisabOpen, isSupportTicketsOpen, isStaffAttendanceOpen]);

  // Real-time RBAC Enforcement: Immediately close restricted views if role or Sub-Admin permissions change
  useEffect(() => {
    if (!user) return;

    if (!canAddTransactions(user) && isEntryModalOpen) {
      setIsEntryModalOpen(false);
      setEditingTransaction(null);
    }

    if (user.role === 'staff') {
      if (isRecycleBinOpen) setIsRecycleBinOpen(false);
      if (isBannerManagerOpen) setIsBannerManagerOpen(false);
      if (isHeroCoverEditorOpen) setIsHeroCoverEditorOpen(false);
      if (isChannelManagerOpen) setIsChannelManagerOpen(false);
      if (isFooterSettingsOpen) setIsFooterSettingsOpen(false);
      if (isLoginThemeManagerOpen) setIsLoginThemeManagerOpen(false);
      if (isUiDesignManagerOpen) setIsUiDesignManagerOpen(false);
      if (isServiceManagerOpen) setIsServiceManagerOpen(false);
      if (isPopupNoticeManagerOpen) setIsPopupNoticeManagerOpen(false);
      if (isDriveBackupOpen) setIsDriveBackupOpen(false);
    } else if (user.role === 'sub-admin') {
      if (isRecycleBinOpen && !canAddTransactions(user)) setIsRecycleBinOpen(false);
      if (isBannerManagerOpen) setIsBannerManagerOpen(false);
      if (isHeroCoverEditorOpen) setIsHeroCoverEditorOpen(false);
      if (isChannelManagerOpen) setIsChannelManagerOpen(false);
      if (isFooterSettingsOpen) setIsFooterSettingsOpen(false);
      if (isLoginThemeManagerOpen) setIsLoginThemeManagerOpen(false);
      if (isUiDesignManagerOpen) setIsUiDesignManagerOpen(false);
      if (isServiceManagerOpen) setIsServiceManagerOpen(false);
      if (isPopupNoticeManagerOpen) setIsPopupNoticeManagerOpen(false);
      if (isDriveBackupOpen) setIsDriveBackupOpen(false);
    } else if (user.role !== 'admin') {
      if (isHeroCoverEditorOpen) setIsHeroCoverEditorOpen(false);
      if (isLoginThemeManagerOpen) setIsLoginThemeManagerOpen(false);
      if (isUiDesignManagerOpen) setIsUiDesignManagerOpen(false);
    }
  }, [
    user,
    activePortal,
    activeTab,
    isStaffManagerOpen,
    isQuickHisabOpen,
    isSupportTicketsOpen,
    isEntryModalOpen,
    isStaffAttendanceOpen,
    isUserManagementOpen,
    isRecycleBinOpen,
    isServiceManagerOpen,
    isPopupNoticeManagerOpen,
    isBannerManagerOpen,
    isHeroCoverEditorOpen,
    isChannelManagerOpen,
    isFooterSettingsOpen,
    isLoginThemeManagerOpen,
    isUiDesignManagerOpen,
    isDriveBackupOpen,
    isChangePinOpen
  ]);

  // -------------------------------------------------------------
  // AUTO-SYNC MAIN-PAGE STAFF SESSION (ZERO EXTRA PIN ANYWHERE)
  // -------------------------------------------------------------
  useEffect(() => {
    syncMainLoginStaffSession(user, staffAccounts);
  }, [user, staffAccounts]);

  // -------------------------------------------------------------
  // UNIVERSAL DEVICE HARDWARE / BROWSER BACK BUTTON SUPPORT
  // -------------------------------------------------------------
  const isNavigatingBackRef = useRef(false);
  const isPrayerSubViewActiveRef = useRef(false);
  const isSupportSubViewActiveRef = useRef(false);
  const isAttendanceSubViewActiveRef = useRef(false);
  const isStaffManagerSubViewActiveRef = useRef(false);
  const isUserMgmtSubViewActiveRef = useRef(false);
  const isQuickHisabSubViewActiveRef = useRef(false);
  const isProfileSubViewActiveRef = useRef(false);
  const isWeatherSubViewActiveRef = useRef(false);
  const isDriveBackupSubViewActiveRef = useRef(false);
  const isAiAssistantSubViewActiveRef = useRef(false);
  const isAppGuideSubViewActiveRef = useRef(false);
  const isHelpCenterSubViewActiveRef = useRef(false);
  const isBannerSubViewActiveRef = useRef(false);
  const isLoginSubViewActiveRef = useRef(false);
  const isPopupManagerSubViewActiveRef = useRef(false);
  const isServiceManagerSubViewActiveRef = useRef(false);
  const isLoginThemeSubViewActiveRef = useRef(false);
  const isUiDesignSubViewActiveRef = useRef(false);

  const pushHistoryStep = useCallback(() => {
    if (!isNavigatingBackRef.current) {
      try {
        window.history.pushState({ appOverlay: true, time: Date.now() }, '');
      } catch {}
    }
  }, []);

  const closeOverlayViaBack = useCallback((fallbackClose: () => void) => {
    if (!isNavigatingBackRef.current) {
      try {
        if (
          window.history.state?.appOverlay ||
          window.history.state?.appSubView ||
          window.history.state?.ayByayPortal ||
          window.history.state?.billManagerPortal
        ) {
          window.history.back();
          return;
        }
      } catch {}
    }
    fallbackClose();
  }, []);

  const navigateToTab = useCallback((nextTab: TabId) => {
    setActiveTab((prevTab) => {
      if (prevTab === nextTab) return prevTab;
      if (nextTab === 'home') {
        tabHistoryRef.current = [];
      } else {
        tabHistoryRef.current = [...tabHistoryRef.current, prevTab];
        pushHistoryStep();
      }
      return nextTab;
    });
  }, [pushHistoryStep]);

  // Initialize browser history on mount
  useEffect(() => {
    try {
      window.history.replaceState({ appRoot: true }, '');
    } catch {}
  }, []);

  // Deep-link handler when tapping a device bar notification (#sehri-iftar or #notifications)
  useEffect(() => {
    if (!user) return;
    const handleNotificationDeepLink = (rawUrl?: string) => {
      const target = String(rawUrl || `${window.location.pathname}${window.location.search}${window.location.hash}`).toLowerCase();
      if (target.includes('sehri-iftar')) {
        setIsNotificationsOpen(false);
        setSelectedNotificationDetail(null);
        setPrayerInitialView('daily');
        setIsPrayerTimesOpen(true);
        pushHistoryStep();
        if (window.location.hash.toLowerCase().includes('sehri-iftar')) {
          try {
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
          } catch {}
        }
      } else if (target.includes('#notifications')) {
        setIsPrayerTimesOpen(false);
        setIsNotificationsOpen(true);
        pushHistoryStep();
        if (window.location.hash.toLowerCase().includes('notifications')) {
          try {
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
          } catch {}
        }
      }
    };

    handleNotificationDeepLink();

    const onHashChange = () => handleNotificationDeepLink();
    const onCustomOpen = (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url;
      if (url) handleNotificationDeepLink(url);
    };
    const onSwMessage = (e: MessageEvent) => {
      const data = e.data || {};
      if (data && data.type === 'PCN_OPEN_URL' && data.url) {
        handleNotificationDeepLink(String(data.url));
      }
    };

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pcn-open-url', onCustomOpen);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pcn-open-url', onCustomOpen);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [Boolean(user), pushHistoryStep]);

  // Use a stateRef to always read live states in popstate without stale closure or missing dependencies
  const stateRef = useRef({
    publicTrackTicketId,
    deleteTrx,
    user,
    activePortal,
    isUserManagementOpen,
    selectedNotificationDetail,
    receiptTransaction,
    isEntryModalOpen,
    isBannerManagerOpen,
    isHeroCoverEditorOpen,
    isChannelManagerOpen,
    isStaffManagerOpen,
    isRecycleBinOpen,
    isAuditLogOpen,
    isAppReportOpen,
    isChangePinOpen,
    isFooterSettingsOpen,
    isLoginThemeManagerOpen,
    isUiDesignManagerOpen,
    isWeatherOpen,
    isPrayerTimesOpen,
    isNotificationsOpen,
    isProfileOpen,
    selectedTransaction,
    isPinResetOpen,
    isAdminUnlockLoginOpen,
    isLoginOpen,
    activeTab,
    activeServiceNotice,
    isQuickHisabOpen,
    isServiceManagerOpen,
    isDriveBackupOpen,
    isAiAssistantOpen,
    isAppGuideOpen,
    isHelpCenterOpen,
    isSupportTicketsOpen,
    isStaffAttendanceOpen,
    isPopupNoticeManagerOpen,
    previewPopupNotice
  });

  stateRef.current = {
    publicTrackTicketId,
    deleteTrx,
    user,
    activePortal,
    isUserManagementOpen,
    selectedNotificationDetail,
    receiptTransaction,
    isEntryModalOpen,
    isBannerManagerOpen,
    isHeroCoverEditorOpen,
    isChannelManagerOpen,
    isStaffManagerOpen,
    isRecycleBinOpen,
    isAuditLogOpen,
    isAppReportOpen,
    isChangePinOpen,
    isFooterSettingsOpen,
    isLoginThemeManagerOpen,
    isUiDesignManagerOpen,
    isWeatherOpen,
    isPrayerTimesOpen,
    isNotificationsOpen,
    isProfileOpen,
    selectedTransaction,
    isPinResetOpen,
    isAdminUnlockLoginOpen,
    isLoginOpen,
    activeTab,
    activeServiceNotice,
    isQuickHisabOpen,
    isServiceManagerOpen,
    isDriveBackupOpen,
    isAiAssistantOpen,
    isAppGuideOpen,
    isHelpCenterOpen,
    isSupportTicketsOpen,
    isStaffAttendanceOpen,
    isPopupNoticeManagerOpen,
    previewPopupNotice
  };

  // Popstate Listener: Handlers respond to device hardware/browser back button in strict LIFO order
  useEffect(() => {
    const releaseBackLock = () => {
      setTimeout(() => {
        isNavigatingBackRef.current = false;
      }, 50);
    };

    const handlePopState = () => {
      isNavigatingBackRef.current = true;
      const s = stateRef.current;

      const hState = window.history.state || {};

      // Close top-most layer first (respecting any active inner sub-view inside modals/portals)
      if (s.publicTrackTicketId) {
        isPublicPreviewOverlayRef.current = false;
        setPublicTrackTicketId(null);
      } else if (s.previewPopupNotice) {
        setPreviewPopupNotice(null);
      } else if (s.deleteTrx) {
        setDeleteTrx(null);
      } else if (s.activeServiceNotice) {
        setActiveServiceNotice(null);
      } else if (s.activePortal) {
        // If we are in AyByay or BillManager native portal and history is still inside portal stack, let portal unwind first
        if (s.activePortal === 'ay-byay' && hState && hState.ayByayPortal) {
          releaseBackLock();
          return;
        }
        if (s.activePortal === 'bill-manager' && hState && hState.billManagerPortal) {
          releaseBackLock();
          return;
        }
        setActivePortal(null);
      } else if (s.isUserManagementOpen) {
        if (isUserMgmtSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsUserManagementOpen(false);
      } else if (s.isAiAssistantOpen) {
        if (isAiAssistantSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsAiAssistantOpen(false);
      } else if (s.isAppGuideOpen) {
        if (isAppGuideSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsAppGuideOpen(false);
      } else if (s.isHelpCenterOpen) {
        if (isHelpCenterSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsHelpCenterOpen(false);
      } else if (s.isDriveBackupOpen) {
        if (isDriveBackupSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsDriveBackupOpen(false);
      } else if (s.selectedNotificationDetail) {
        setSelectedNotificationDetail(null);
      } else if (s.receiptTransaction) {
        setReceiptTransaction(null);
      } else if (s.isEntryModalOpen) {
        setIsEntryModalOpen(false);
        setEditingTransaction(null);
      } else if (s.isBannerManagerOpen) {
        if (isBannerSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsBannerManagerOpen(false);
      } else if (s.isHeroCoverEditorOpen) {
        setIsHeroCoverEditorOpen(false);
      } else if (s.isChannelManagerOpen) {
        setIsChannelManagerOpen(false);
      } else if (s.isStaffManagerOpen) {
        if (isStaffManagerSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsStaffManagerOpen(false);
      } else if (s.isServiceManagerOpen) {
        if (isServiceManagerSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsServiceManagerOpen(false);
      } else if (s.isPopupNoticeManagerOpen) {
        if (isPopupManagerSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsPopupNoticeManagerOpen(false);
      } else if (s.isRecycleBinOpen) {
        setIsRecycleBinOpen(false);
      } else if (s.isAuditLogOpen) {
        setIsAuditLogOpen(false);
      } else if (s.isAppReportOpen) {
        setIsAppReportOpen(false);
      } else if (s.isChangePinOpen) {
        setIsChangePinOpen(false);
      } else if (s.isFooterSettingsOpen) {
        setIsFooterSettingsOpen(false);
      } else if (s.isLoginThemeManagerOpen) {
        if (isLoginThemeSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsLoginThemeManagerOpen(false);
      } else if (s.isUiDesignManagerOpen) {
        if (isUiDesignSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsUiDesignManagerOpen(false);
      } else if (s.isWeatherOpen) {
        if (isWeatherSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsWeatherOpen(false);
      } else if (s.isQuickHisabOpen) {
        if (isQuickHisabSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsQuickHisabOpen(false);
      } else if (s.isSupportTicketsOpen) {
        if (isSupportSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsSupportTicketsOpen(false);
      } else if (s.isStaffAttendanceOpen) {
        if (isAttendanceSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsStaffAttendanceOpen(false);
      } else if (s.isPrayerTimesOpen) {
        if (isPrayerSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsPrayerTimesOpen(false);
      } else if (s.isNotificationsOpen) {
        setIsNotificationsOpen(false);
        setEditingNotification(null);
      } else if (s.isProfileOpen) {
        if (isProfileSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsProfileOpen(false);
      } else if (s.selectedTransaction) {
        setSelectedTransaction(null);
      } else if (s.isPinResetOpen) {
        setIsPinResetOpen(false);
      } else if (s.isAdminUnlockLoginOpen) {
        if (isLoginSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        setIsAdminUnlockLoginOpen(false);
      } else if (s.isLoginOpen) {
        if (isLoginSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        // If user is logged out (!user), DO NOT close login view into visitor mode!
        if (isLoggedInSession(s.user)) {
          setIsLoginOpen(false);
        } else {
          // Keep user locked on the login page
          try {
            window.history.pushState({ screen: 'login' }, '', window.location.pathname);
          } catch {}
        }
      } else if (s.activeTab !== 'home') {
        if (s.activeTab === 'profile' && isProfileSubViewActiveRef.current) {
          releaseBackLock();
          return;
        }
        const prevTab = tabHistoryRef.current.pop() || 'home';
        setActiveTab(prevTab);
      }

      releaseBackLock();
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Universal Scroll-to-Top: Whenever navigating between tabs, opening a transaction card, portals, or full-page modals
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeTab, selectedTransaction, activePortal, isPrayerTimesOpen, isWeatherOpen, isNotificationsOpen, isProfileOpen, publicTrackTicketId]);

  // Apply Appearance System (Theme Style, 16 Accents, Pure Black OLED, Wallpaper Tint)
  useEffect(() => {
    const cleanup = initAppearanceSystem();
    const handleAppearanceChange = () => {
      const latest = loadAppearanceSettings();
      setTheme(resolveEffectiveDark(latest.style) ? 'dark' : 'light');
    };
    window.addEventListener(APPEARANCE_CHANGED_EVENT, handleAppearanceChange);
    return () => {
      cleanup();
      window.removeEventListener(APPEARANCE_CHANGED_EVENT, handleAppearanceChange);
    };
  }, []);

  useEffect(() => {
    document.body.setAttribute('data-lang', lang);
    safeStorage.setItem('protyasha_lang', lang);
  }, [lang]);

  // Real-time Cloud Synchronization with Google Cloud Firestore (active once logged in, non-blocking boot)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubscribeTransactions: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { collection, onSnapshot }]) => {
        if (!active) return;
          const q = collection(db, 'transactions');
          unsubscribeTransactions = onSnapshot(q, (snapshot) => {
            const cloudTxs: Transaction[] = [];
            snapshot.forEach(docSnap => {
              const data = docSnap.data() as Transaction;
              const docId = data?.id || docSnap.id;
              if (data && docId && !String(docId).startsWith('txn-init-')) {
                cloudTxs.push({ ...data, id: String(docId) });
              }
            });

            // Separate main dashboard transactions (preserve isDeleted: true for RecycleBin sync)
            const mergedCloudTxs = mergePendingCollectionDocs<Transaction>('transactions', cloudTxs);
            const mainTxs = mergedCloudTxs.filter(t => t.source !== 'ay-byay');
            const activeMainTxs = mainTxs.filter(t => !t.isDeleted && (t as any).isDeleted !== 'true');
            setTransactions(mainTxs);

            // Compute totals from active non-deleted collection for Dashboard Balance Card
            const income = activeMainTxs.filter(t => t.type === 'income').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
            const expense = activeMainTxs.filter(t => t.type === 'expense').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

            setServerTotals({
              income,
              expense,
              balance: income - expense,
              totalCount: activeMainTxs.length
            });
            setHasMoreTransactions(activeMainTxs.length > 50);

            // Sync to safeStorage
            try {
              safeStorage.setItem('protyasha_transactions', JSON.stringify(mainTxs));
            } catch {}
          }, (err) => {
            handleFirestoreError(err, OperationType.LIST, 'transactions');
          });
      })
      .catch((e) => {
        console.warn('Transaction collection listener error:', e);
      });

    return () => {
      active = false;
      if (unsubscribeTransactions) unsubscribeTransactions();
    };
  }, [Boolean(user), userKey]);

  // Real-time listeners for settings documents (deferred non-blockingly after initial paint)
  useEffect(() => {
    let active = true;
    let unsubServices: (() => void) | null = null;
    let unsubSystemLock: (() => void) | null = null;
    let unsubFooter: (() => void) | null = null;
    let unsubAdminProfile: (() => void) | null = null;
    let unsubHeroCover: (() => void) | null = null;
    let unsubLoginTheme: (() => void) | null = null;
    let unsubUiDesign: (() => void) | null = null;
    let unsubBillSheets: (() => void) | null = null;

    // Hydrate cached IndexedDB hero cover if localStorage lacked space
    void getPersistentImage('hero_cover').then((cachedHero) => {
      if (!active || !cachedHero) return;
      setHeroCoverUrl((prev) => prev || cachedHero);
    });

    // Hydrate cached IndexedDB login logo if localStorage lacked space
    void getPersistentImage(LOGIN_LOGO_IMAGE_KEY).then((cachedLogo) => {
      if (!active || !cachedLogo) return;
      setLoginThemeConfig((prev) => (prev.logoUrl ? prev : { ...prev, logoUrl: cachedLogo }));
    });

    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { doc, onSnapshot }]) => {
        if (!active) return;
          try {
            unsubServices = onSnapshot(
              doc(db, 'settings', 'service_control'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                const data = snapshot.data();
                if (data && typeof data.statuses === 'object' && Object.keys(data.statuses).length > 0) {
                  setServiceStatuses(prev => {
                    const merged: Record<string, ServiceStatusConfig> = { ...prev };
                    Object.keys(data.statuses).forEach(key => {
                      const incoming = data.statuses[key];
                      const fallbackLogo = key === 'ayByay' ? 'https://i.ibb.co/0jZfwH1s/file-0000000079b4821185e81949d65e68d5.png' : key === 'billManager' ? './bill-manager-logo.jpg' : '';
                      const incomingLogo = incoming?.logoUrl && !String(incoming.logoUrl).includes('bill-manager.ai.studio') ? incoming.logoUrl : '';
                      const isActiveNormalized = incoming?.isActive !== false && String(incoming?.isActive) !== 'false';
                      merged[key] = {
                        ...merged[key],
                        ...incoming,
                        isActive: isActiveNormalized,
                        logoUrl: incomingLogo || merged[key]?.logoUrl || fallbackLogo
                      };
                    });
                    try {
                      safeStorage.setItem('protyasha_service_statuses', JSON.stringify(merged));
                    } catch {}
                    return merged;
                  });
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/service_control');
              }
            );
          } catch {}

          try {
            unsubSystemLock = onSnapshot(
              doc(db, 'settings', 'system_lock'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                const data = snapshot.data();
                if (data && data.config && typeof data.config === 'object') {
                  const merged: SystemLockConfig = {
                    ...DEFAULT_SYSTEM_LOCK_CONFIG,
                    ...data.config,
                    isLocked: data.config.isLocked === true || String(data.config.isLocked) === 'true'
                  };
                  setSystemLock(merged);
                  try {
                    safeStorage.setItem('protyasha_system_lock', JSON.stringify(merged));
                  } catch {}
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/system_lock');
              }
            );
          } catch {}

          try {
            unsubFooter = onSnapshot(
              doc(db, 'settings', 'footer_config'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                const data = snapshot.data();
                if (data && data.config && Object.keys(data.config).length > 0) {
                  setFooterConfig(data.config);
                  try {
                    safeStorage.setItem('protyasha_footer', JSON.stringify(data.config));
                  } catch {}
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/footer_config');
              }
            );
          } catch {}

          try {
            unsubAdminProfile = onSnapshot(
              doc(db, 'settings', 'admin_profile'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                const ap = snapshot.data();
                const serverAvatar =
                  typeof ap.avatarUrl === 'string' && ap.avatarUrl && !ap.avatarUrl.startsWith('/uploads/')
                    ? ap.avatarUrl
                    : '';
                if (serverAvatar) {
                  setAdminAvatar(serverAvatar);
                  safeStorage.setItem('protyasha_admin_avatar', serverAvatar);
                  if (serverAvatar.startsWith('data:image/')) {
                    savePersistentImage('avatar_admin', serverAvatar);
                  }
                }
                setUser(prev => {
                  if (!prev || prev.role !== 'admin') return prev;
                  const nextName = ap.name || prev.name;
                  const nextPhone = ap.phone || prev.phone;
                  const nextAvatar = serverAvatar || prev.avatarUrl;
                  if (nextName === prev.name && nextPhone === prev.phone && nextAvatar === prev.avatarUrl) {
                    return prev;
                  }
                  return {
                    ...prev,
                    name: nextName,
                    phone: nextPhone,
                    avatarUrl: nextAvatar
                  };
                });
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/admin_profile');
              }
            );
          } catch {}

          try {
            unsubHeroCover = onSnapshot(
              doc(db, 'settings', 'hero_cover'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                try {
                  const hc = snapshot.data();
                  const nextUrl = typeof hc?.imageUrl === 'string' ? hc.imageUrl.trim() : '';
                  setHeroCoverUrl(nextUrl);
                  try {
                    if (nextUrl && (!nextUrl.startsWith('data:') || nextUrl.length <= 60000)) {
                      safeStorage.setItem('protyasha_hero_cover_url', nextUrl);
                    } else {
                      safeStorage.removeItem('protyasha_hero_cover_url');
                    }
                  } catch {}
                  if (nextUrl.startsWith('data:image/')) {
                    void savePersistentImage('hero_cover', nextUrl);
                  } else {
                    void deletePersistentImage('hero_cover');
                  }
                } catch {}
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/hero_cover');
              }
            );
          } catch {}

          try {
            unsubLoginTheme = onSnapshot(
              doc(db, 'settings', 'login_theme_config'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                try {
                  const mergedTheme = mergeLoginThemeConfig(snapshot.data());
                  setLoginThemeConfig(mergedTheme);
                  if (mergedTheme.logoUrl.startsWith('data:image/')) {
                    void savePersistentImage(LOGIN_LOGO_IMAGE_KEY, mergedTheme.logoUrl);
                  } else {
                    void deletePersistentImage(LOGIN_LOGO_IMAGE_KEY);
                  }
                  try {
                    const themeForLocal = mergedTheme.logoUrl.startsWith('data:')
                      ? { ...mergedTheme, logoUrl: '' }
                      : mergedTheme;
                    safeStorage.setItem(LOGIN_THEME_STORAGE_KEY, JSON.stringify(themeForLocal));
                  } catch {}
                } catch (parseErr) {
                  console.warn('[LoginTheme] Snapshot merge skipped:', parseErr);
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/login_theme_config');
              }
            );
          } catch {}
          try {
            unsubUiDesign = onSnapshot(
              doc(db, 'settings', 'ui_design_config'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                try {
                  const applied = saveAndApplyUiDesign(mergeUiDesignConfig(snapshot.data()));
                  setUiDesignConfig(applied);
                } catch (parseErr) {
                  console.warn('[UiDesign] Snapshot merge skipped:', parseErr);
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/ui_design_config');
              }
            );
          } catch {}
          try {
            unsubBillSheets = onSnapshot(
              doc(db, 'settings', 'bill_manager_sheets'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                try {
                  applyCloudSheetOverrides(snapshot.data());
                } catch (parseErr) {
                  console.warn('[BillManagerSheets] Snapshot merge skipped:', parseErr);
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/bill_manager_sheets');
              }
            );
          } catch {}
      })
      .catch(() => {});

    let lastControlFetchAt = 0;
    const refreshControlsFromServer = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (safeStorage.getItem('protyasha_offline_mode') === 'true') return;
      const now = Date.now();
      if (now - lastControlFetchAt < 3000) return;
      lastControlFetchAt = now;
      Promise.all([loadFirebase(), loadFirestore()])
        .then(async ([{ db, isFirestoreQuotaExceeded }, { doc, getDocFromServer }]) => {
          if (!active || isFirestoreQuotaExceeded()) return;
          const [svcSnap, lockSnap] = await Promise.all([
            getDocFromServer(doc(db, 'settings', 'service_control')).catch(() => null),
            getDocFromServer(doc(db, 'settings', 'system_lock')).catch(() => null)
          ]);
          if (!active) return;
          if (svcSnap && svcSnap.exists() && svcSnap.data()?.statuses) {
            const incomingStatuses = svcSnap.data()!.statuses as Record<string, ServiceStatusConfig>;
            setServiceStatuses(prev => {
              const merged: Record<string, ServiceStatusConfig> = { ...prev };
              Object.keys(incomingStatuses).forEach(key => {
                const incoming = incomingStatuses[key];
                merged[key] = {
                  ...merged[key],
                  ...incoming,
                  isActive: incoming?.isActive !== false && String(incoming?.isActive) !== 'false'
                };
              });
              try {
                safeStorage.setItem('protyasha_service_statuses', JSON.stringify(merged));
              } catch {}
              return merged;
            });
          }
          if (lockSnap && lockSnap.exists() && lockSnap.data()?.config) {
            const rawLock = lockSnap.data()!.config;
            const mergedLock: SystemLockConfig = {
              ...DEFAULT_SYSTEM_LOCK_CONFIG,
              ...rawLock,
              isLocked: rawLock.isLocked === true || String(rawLock.isLocked) === 'true'
            };
            setSystemLock(mergedLock);
            try {
              safeStorage.setItem('protyasha_system_lock', JSON.stringify(mergedLock));
            } catch {}
          }
        })
        .catch(() => {});
    };
    window.addEventListener('protyasha-realtime-sync-resume', refreshControlsFromServer);
    window.addEventListener('online', refreshControlsFromServer);

    return () => {
      active = false;
      window.removeEventListener('protyasha-realtime-sync-resume', refreshControlsFromServer);
      window.removeEventListener('online', refreshControlsFromServer);
      if (unsubServices) unsubServices();
      if (unsubSystemLock) unsubSystemLock();
      if (unsubFooter) unsubFooter();
      if (unsubAdminProfile) unsubAdminProfile();
      if (unsubHeroCover) unsubHeroCover();
      if (unsubLoginTheme) unsubLoginTheme();
      if (unsubUiDesign) unsubUiDesign();
      if (unsubBillSheets) unsubBillSheets();
    };
  }, []);

  // Notifications & Audit Logs listeners (only needed once logged in / browsing)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubNotifs: (() => void) | null = null;
    let unsubAudit: (() => void) | null = null;
    Promise.all([loadFirebase(), loadFirestore()])
      .then(([{ db, handleFirestoreError, OperationType }, { doc, onSnapshot }]) => {
        if (!active) return;
          try {
            unsubNotifs = onSnapshot(
              doc(db, 'settings', 'broadcast_notifications'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                const data = snapshot.data();
                if (Array.isArray(data.list)) {
                  const sorted = [...(data.list as NotificationItem[])].sort((a, b) => {
                    const timeA = typeof a.id === 'string' && a.id.includes('-') ? parseInt(a.id.split('-').pop() || '0', 10) : 0;
                    const timeB = typeof b.id === 'string' && b.id.includes('-') ? parseInt(b.id.split('-').pop() || '0', 10) : 0;
                    return timeB - timeA;
                  });
                  const cleaned = pruneNotificationsLast30Days(cleanDemoNotifications(sorted), MAX_CLOUD_NOTIFICATIONS);
                  if (seenBroadcastIdsRef.current === null) {
                    seenBroadcastIdsRef.current = new Set(cleaned.map((n) => n.id));
                  } else {
                    const freshItems = cleaned.filter((n) => n.id && !seenBroadcastIdsRef.current!.has(n.id));
                    cleaned.forEach((n) => {
                      if (n.id) seenBroadcastIdsRef.current!.add(n.id);
                    });
                    freshItems.slice(0, 2).forEach((fresh) => {
                      void showNotificationItemInDeviceBar(fresh);
                    });
                  }
                  setNotifications(prev => {
                    const merged = mergeCloudAndLocalNotifications(cleaned, prev);
                    try {
                      safeStorage.setItem('protyasha_notifications', JSON.stringify(merged));
                    } catch {}
                    return merged;
                  });
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/broadcast_notifications');
              }
            );
          } catch (e) {
            console.warn('Broadcast notification listener error:', e);
          }

          try {
            unsubAudit = onSnapshot(
              doc(db, 'settings', 'audit_logs'),
              (snapshot) => {
                if (!snapshot.exists()) return;
                const data = snapshot.data();
                if (data && Array.isArray(data.logs)) {
                  const pruned = pruneAuditLogsLast30Days(data.logs);
                  setAuditLogs(pruned);
                  try {
                    safeStorage.setItem('protyasha_audit', JSON.stringify(pruned));
                  } catch {}
                }
              },
              (err) => {
                handleFirestoreError(err, OperationType.GET, 'settings/audit_logs');
              }
            );
          } catch {}
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unsubNotifs) unsubNotifs();
      if (unsubAudit) unsubAudit();
    };
  }, [Boolean(user)]);

  // Sync state to local storage with safety check (skip redundant initial hydration write)
  const isStorageSyncMountedRef = useRef(false);
  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_transactions', JSON.stringify(transactions));
    } catch (e) {
      console.warn('LocalStorage limit reached for transactions:', e);
    }
  }, [transactions]);

  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_staff', JSON.stringify(staffAccounts));
    } catch (e) {
      console.warn('LocalStorage limit reached for staffAccounts:', e);
    }
  }, [staffAccounts]);

  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_channels', JSON.stringify(channels));
    } catch (e) {
      console.warn('LocalStorage limit reached for channels:', e);
    }
  }, [channels]);

  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_banners', JSON.stringify(banners));
    } catch (e) {
      console.warn('LocalStorage limit reached for banners:', e);
    }
  }, [banners]);

  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_notifications', JSON.stringify(notifications));
    } catch (e) {
      console.warn('LocalStorage limit reached for notifications:', e);
    }
  }, [notifications]);

  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_footer', JSON.stringify(footerConfig));
    } catch (e) {
      console.warn('LocalStorage limit reached for footer:', e);
    }
  }, [footerConfig]);

  useEffect(() => {
    if (!isStorageSyncMountedRef.current) return;
    try {
      safeStorage.setItem('protyasha_audit', JSON.stringify(auditLogs));
    } catch (e) {
      console.warn('LocalStorage limit reached for audit logs:', e);
    }
  }, [auditLogs]);

  useEffect(() => {
    isStorageSyncMountedRef.current = true;
  }, []);

  useEffect(() => {
    if (user) {
      try {
        safeStorage.setCriticalItem('protyasha_user', JSON.stringify(user));
      } catch (e) {
        console.warn('LocalStorage limit reached for user session:', e);
      }
    } else {
      safeStorage.removeItem('protyasha_user');
    }
  }, [user]);

  // Accurate balance calculation: always strictly reflects active non-deleted transactions
  const totalBalance = useMemo(() => {
    return transactions
      .filter(t => !t.isDeleted && (t as any).isDeleted !== 'true')
      .reduce((acc, curr) => {
        const amt = Number(curr.amount) || 0;
        const isIncome = curr.type === 'income' || (curr as any).categoryType === 'income';
        return isIncome ? acc + amt : acc - amt;
      }, 0);
  }, [transactions]);

  // Sub-admin and all roles can view the full transaction list (mutation remains restricted)
  const transactionsForList = useMemo(() => {
    return transactions;
  }, [transactions]);

  const recycleBinCount = useMemo(() => {
    const nowMs = Date.now();
    const activeSoftDeletedTxs = transactions.filter((t) => {
      if (!t || !(t.isDeleted === true || (t as any).isDeleted === 'true')) return false;
      const deletedAtIso = resolveMainTxDeletedAt(t.id, recycleBinItems, (t as any).deletedAt);
      return !(getRecycleBinRetentionInfo(deletedAtIso, nowMs)?.isExpired ?? false);
    });
    const softDeletedIds = new Set(activeSoftDeletedTxs.map((t) => String(t.id)));
    const extraBinCount = recycleBinItems.filter((i) => {
      if (!i || isRecycleBinItemExpired(i, nowMs)) return false;
      return !(i.entityType === 'transaction' && softDeletedIds.has(String(i.originalId)));
    }).length;
    return softDeletedIds.size + extraBinCount;
  }, [transactions, recycleBinItems]);

  const userDistrictSlug = (currentDistrict?.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '');
  const userDistrictUnderscoreSlug = (currentDistrict?.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');

  // Map notifications with active user's read status & strictly keep rolling 30-day messages + user's district alerts
  const userNotifications = notifications
    .filter(n => {
      if (!isNotificationWithinRetention(n)) return false;
      // Isolate location-based Sehri/Iftar, prayer & weather alerts by user's real/selected district
      if (
        n.isFastingAlert ||
        n.isPrayerAlert ||
        n.isWeatherAlert ||
        n.id.startsWith('fasting_') ||
        n.id.startsWith('prayer_') ||
        n.id.startsWith('weather-') ||
        n.type === 'weather'
      ) {
        // Global alerts (sent by admin) should be visible to all users regardless of location
        if (n.isGlobal) return true;

        const targetEn = n.districtEn || n.sehriIftarData?.districtEn;
        if (targetEn) {
          const notifDistrictSlug = targetEn.toLowerCase().replace(/[^a-z0-9]/g, '');
          return notifDistrictSlug === userDistrictSlug;
        }
        const targetBn = n.districtBn || n.sehriIftarData?.districtBn;
        if (targetBn) {
          return targetBn === currentDistrict?.nameBn;
        }
        const cleanId = n.id.toLowerCase();
        return (
          cleanId.includes(`_${userDistrictSlug}_`) ||
          cleanId.includes(`_${userDistrictUnderscoreSlug}_`) ||
          cleanId.includes(`-${userDistrictSlug}-`)
        );
      }
      return true;
    })
    .map(n => ({
      ...n,
      isRead: isNotifReadForUser(n)
    }));

  const unreadNotificationsCount = userNotifications.filter(n => !n.isRead).length;

  const existingCustomers = Array.from(
    new Set(transactions.filter(t => !t.isDeleted).map(t => t.person).filter(Boolean))
  );

  // Helper to add audit log (newest prepended, >30 days pruned from back) and persist to Firestore
  const logAction = (action: string, actionBn: string, details: string) => {
    const newLog: AuditLog = {
      id: `log-${Date.now()}`,
      action,
      actionBn,
      user: user?.name || 'Admin',
      details,
      time: Date.now()
    };
    const updatedLogs = pruneAuditLogsLast30Days([newLog, ...auditLogs]);
    setAuditLogs(updatedLogs);
    cloudSet(['settings', 'audit_logs'], {
      logs: updatedLogs,
      updatedAt: new Date().toISOString()
    }).catch(() => {});
  };

  const handleSaveServiceStatuses = async (
    updated: Record<string, ServiceStatusConfig>
  ): Promise<CloudWriteOutcome | false> => {
    const prevStatuses = serviceStatuses;
    const normalizedLocal: Record<string, ServiceStatusConfig> = {};
    const cloudPayload: Record<string, ServiceStatusConfig> = {};

    Object.keys(updated).forEach((svcId) => {
      const entry = updated[svcId] || { isActive: true };
      const isActive = entry.isActive !== false && String(entry.isActive) !== 'false';
      const logoUrl = entry.logoUrl || '';
      normalizedLocal[svcId] = { ...entry, isActive };
      // Prevent oversized inline base64 logos from exceeding Firestore's 1MB document limit
      const safeCloudLogo =
        logoUrl.startsWith('data:image/') && logoUrl.length > 120000 ? '' : logoUrl;
      cloudPayload[svcId] = {
        ...entry,
        isActive,
        ...(safeCloudLogo ? { logoUrl: safeCloudLogo } : { logoUrl: '' })
      };
      if (logoUrl) {
        savePersistentImage(`service_logo_${svcId}`, logoUrl);
      }
    });

    setServiceStatuses(normalizedLocal);
    try {
      safeStorage.setItem('protyasha_service_statuses', JSON.stringify(normalizedLocal));
    } catch {}

    try {
      const outcome = await cloudSet(
        ['settings', 'service_control'],
        {
          id: 'service_control',
          statuses: cloudPayload,
          updatedAt: new Date().toISOString()
        },
        undefined,
        false,
        true
      );
      if (outcome === 'queued') {
        showAppToast(
          lang === 'bn' ? 'অফলাইনে সংরক্ষিত' : 'Saved Offline',
          lang === 'bn'
            ? 'নেটওয়ার্ক চালু হলেই এই সেবা কন্ট্রোল সার্ভারে আপডেট হবে।'
            : 'Service control will sync to server once online.',
          'amber'
        );
      }
      return outcome;
    } catch (err) {
      setServiceStatuses(prevStatuses);
      try {
        safeStorage.setItem('protyasha_service_statuses', JSON.stringify(prevStatuses));
      } catch {}
      showAppToast(
        lang === 'bn' ? 'সার্ভারে সেভ হয়নি' : 'Cloud Save Failed',
        lang === 'bn'
          ? 'সেবা স্ট্যাটাস সার্ভারে সংরক্ষণ করা যায়নি। কোটা বা ইন্টারনেট যাচাই করে পুনরায় চেষ্টা করুন।'
          : 'Could not save service controls to server. Please check connection/quota.',
        'amber'
      );
      void reportCloudError(err, CloudOperationType.WRITE, 'settings/service_control');
      return false;
    }
  };

  const handleSaveSystemLock = async (
    nextLock: SystemLockConfig
  ): Promise<CloudWriteOutcome | false> => {
    const prevLock = systemLock;
    const normalized: SystemLockConfig = {
      ...DEFAULT_SYSTEM_LOCK_CONFIG,
      ...nextLock,
      isLocked: nextLock.isLocked === true || String(nextLock.isLocked) === 'true',
      updatedAt: new Date().toISOString(),
      updatedBy: user?.name || 'Admin'
    };
    setSystemLock(normalized);
    try {
      safeStorage.setItem('protyasha_system_lock', JSON.stringify(normalized));
    } catch {}

    try {
      const outcome = await cloudSet(
        ['settings', 'system_lock'],
        {
          id: 'system_lock',
          config: normalized,
          updatedAt: normalized.updatedAt
        },
        undefined,
        false,
        true
      );
      if (outcome === 'queued') {
        showAppToast(
          lang === 'bn' ? 'অফলাইনে সংরক্ষিত' : 'Saved Offline',
          lang === 'bn'
            ? 'নেটওয়ার্ক চালু হলেই অ্যাপ লক সবার জন্য সার্ভারে আপডেট হবে।'
            : 'App lock will apply server-wide once online.',
          'amber'
        );
      }
      return outcome;
    } catch (err) {
      setSystemLock(prevLock);
      try {
        safeStorage.setItem('protyasha_system_lock', JSON.stringify(prevLock));
      } catch {}
      showAppToast(
        lang === 'bn' ? 'অ্যাপ লক সেভ হয়নি' : 'System Lock Save Failed',
        lang === 'bn'
          ? 'সার্ভারে পুরো অ্যাপ লক সংরক্ষণ করা যায়নি। কোটা বা ইন্টারনেট যাচাই করে পুনরায় চেষ্টা করুন।'
          : 'Could not save system lock to server. Please check connection/quota.',
        'amber'
      );
      void reportCloudError(err, CloudOperationType.WRITE, 'settings/system_lock');
      return false;
    }
  };

  const checkServiceAccess = (serviceId: string, displayName: string): boolean => {
    // Only main Admin bypasses Admin Panel service shutdown controls
    if (user?.role === 'admin') {
      return true;
    }

    const status = serviceStatuses[serviceId];
    if (status && (status.isActive === false || String(status.isActive) === 'false')) {
      setActiveServiceNotice({
        name: displayName,
        title: status.title,
        message: status.customMessage,
        logoUrl: status.logoUrl
      });
      pushHistoryStep();
      return false;
    }
    return true;
  };

  // Launch Ay-Byay with smooth animated branded logo presentation
  const handleLaunchAyByay = () => {
    if (!checkServiceAccess('ayByay', 'আয়-ব্যয় হিসাব')) return;
    sounds.playTap();
    setIsLaunchingAyByay(true);
    setTimeout(() => {
      setActivePortal('ay-byay');
      pushHistoryStep();
      setIsLaunchingAyByay(false);
    }, 950);
  };

  // Launch Bill Manager with smooth animated branded presentation
  const handleLaunchBillManager = () => {
    if (!checkServiceAccess('billManager', 'বিল ম্যানেজমেন্ট প্রো')) return;
    sounds.playTap();
    setIsLaunchingBillManager(true);
    setTimeout(() => {
      try {
        window.history.pushState(
          { appOverlay: true, billManagerPortal: true, appStep: 'bm-root', view: 'dashboard', time: Date.now() },
          ''
        );
      } catch {}
      setActivePortal('bill-manager');
      setIsLaunchingBillManager(false);
    }, 950);
  };

  const saveNotificationsToCloud = (list: NotificationItem[]) => {
    // Only persist global/admin broadcasts (within last 30 days) to Firestore; per-district auto notifications stay strictly on each user's device
    let cloudBroadcasts = pruneNotificationsLast30Days(
      list.filter(n => n && !isLocalAutoNotification(n)),
      MAX_CLOUD_NOTIFICATIONS
    );
    // Keep total document size safely below Firestore's 1 MiB UTF-8 byte limit
    const getUtf8Bytes = (items: NotificationItem[]) => {
      const json = JSON.stringify({ list: items });
      return typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(json).length
        : json.length * 2;
    };
    for (let i = cloudBroadcasts.length - 1; i >= 0; i--) {
      try {
        if (getUtf8Bytes(cloudBroadcasts) <= 720_000) break;
      } catch {
        break;
      }
      if (cloudBroadcasts[i]?.image?.startsWith('data:image/')) {
        const next = [...cloudBroadcasts];
        next[i] = { ...next[i], image: undefined };
        cloudBroadcasts = next;
      }
    }
    cloudSet(['settings', 'broadcast_notifications'], {
      list: cloudBroadcasts,
      updatedAt: new Date().toISOString()
    }).catch((err) => {
      void reportCloudError(err, CloudOperationType.WRITE, 'settings/broadcast_notifications');
    });
  };

  // Notification Broadcast by Admin
  const handleSendNotification = (data: Omit<NotificationItem, 'id' | 'isRead'> & { id?: string }) => {
    if (user?.role !== 'admin') return;
    const isFasting = Boolean(data.sehriIftarData || data.isFastingAlert);
    const nowMs = Date.now();
    const newNotif: NotificationItem = {
      ...data,
      id: data.id || `notif-${nowMs}`,
      timestamp: data.timestamp || nowMs,
      isRead: false,
      readBy: [],
      isGlobal: true
    };
    const updatedNotifications = pruneNotificationsLast30Days([newNotif, ...notifications], MAX_LOCAL_NOTIFICATIONS);
    seenBroadcastIdsRef.current?.add(newNotif.id);
    setNotifications(updatedNotifications);
    logAction('Sent Notification', 'নোটিফিকেশন পাঠানো হয়েছে', `${newNotif.titleBn}`);
    sounds.playSuccess();
    saveNotificationsToCloud(updatedNotifications);

    const fcmBody = newNotif.sehriIftarData
      ? `সেহরি শেষ: ${newNotif.sehriIftarData.sehriEndBn} · ফজর: ${newNotif.sehriIftarData.fajrBn} · ইফতার: ${newNotif.sehriIftarData.iftarBn}`
      : newNotif.bodyBn || newNotif.bodyEn || 'নতুন বার্তা এসেছে';

    void sendFcmNotification(
      newNotif.titleBn || newNotif.titleEn || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
      fcmBody,
      {
        notificationId: newNotif.id,
        type: newNotif.type || 'info',
        isFastingAlert: isFasting ? 'true' : 'false',
        link: isFasting ? '/#sehri-iftar' : '/#notifications'
      },
      true,
      newNotif.image,
      isFasting && !newNotif.image ? buildCardPayloadFromNotificationItem(newNotif) : undefined
    );

    triggerConfetti({
      particleCount: 30,
      spread: 60,
      origin: { y: 0.3 }
    });
  };

  const handleMarkNotificationAsRead = (id: string) => {
    const key = `protyasha_read_notifs_${userKey}`;
    const newRead = Array.from(new Set([...readNotifIds, id]));
    setReadNotifIds(newRead);
    try {
      safeStorage.setItem(key, JSON.stringify(newRead));
    } catch {}

    if (user?.id) {
      cloudSet(
        ['users', user.id],
        {
          id: user.id,
          role: user.role || 'user',
          status: 'active',
          readNotifications: newRead.slice(-450)
        },
        { merge: true }
      ).catch(() => {});
    }

    const updatedNotifications = notifications.map(n => {
      if (n.id === id) {
        const existingReadBy = Array.isArray(n.readBy) ? n.readBy : [];
        if (!existingReadBy.includes(userKey)) {
          return { ...n, readBy: [...existingReadBy, userKey] };
        }
      }
      return n;
    });
    setNotifications(updatedNotifications);
    saveNotificationsToCloud(updatedNotifications);
  };

  const handleMarkAllAsRead = () => {
    const allIds = notifications.map(n => n.id);
    const key = `protyasha_read_notifs_${userKey}`;
    const newRead = Array.from(new Set([...readNotifIds, ...allIds]));
    setReadNotifIds(newRead);
    try {
      safeStorage.setItem(key, JSON.stringify(newRead));
    } catch {}

    if (user?.id) {
      cloudSet(
        ['users', user.id],
        {
          id: user.id,
          role: user.role || 'user',
          status: 'active',
          readNotifications: newRead.slice(-450)
        },
        { merge: true }
      ).catch(() => {});
    }

    const updatedNotifications = notifications.map(n => {
      const existingReadBy = Array.isArray(n.readBy) ? n.readBy : [];
      if (!existingReadBy.includes(userKey)) {
        return { ...n, readBy: [...existingReadBy, userKey] };
      }
      return n;
    });
    setNotifications(updatedNotifications);
    saveNotificationsToCloud(updatedNotifications);
  };

  const handleDeleteNotification = (id: string) => {
    sounds.playTap();
    const target = notifications.find(n => n.id === id);
    if (target) {
      void archiveToRecycleBin({
        entityType: 'notification',
        originalId: target.id,
        title: target.titleBn || target.titleEn || 'নোটিফিকেশন',
        subtitle: (target.bodyBn || target.bodyEn || '').slice(0, 140),
        deletedByUser: user,
        created: Date.now(),
        payload: target as unknown as Record<string, any>
      });
    }
    const updatedNotifications = notifications.filter(n => n.id !== id);
    setNotifications(updatedNotifications);
    logAction('Deleted Notification', 'নোটিফিকেশন রিসাইকেল বিনে পাঠানো হয়েছে', `ID: ${id}`);
    saveNotificationsToCloud(updatedNotifications);
    showAppToast(
      lang === 'bn' ? 'নোটিফিকেশন রিসাইকেল বিনে পাঠানো হয়েছে' : 'Notification moved to Recycle Bin',
      undefined,
      'emerald'
    );
  };

  const handleSaveEntry = (entryData: Omit<Transaction, 'id' | 'trxId' | 'created'> & { id?: string }) => {
    if (entryData.id) {
      const existing = transactions.find(t => t.id === entryData.id);
      if (existing) {
        const perm = canModifyTransaction(existing, user);
        if (!perm.allowed) {
          sounds.playTap();
          showAppToast(
            lang === 'bn' ? 'এডিট করার সময়সীমা বা অনুমতি নেই' : 'Edit Permission Denied',
            perm.expired
              ? (lang === 'bn' ? 'সাব-এডমিন কেবল এন্ট্রির ৩০ মিনিট পর্যন্ত এডিট করতে পারবেন।' : 'Sub-admin can only edit within 30 minutes.')
              : (lang === 'bn' ? 'আপনি অন্য কারো এন্ট্রি এডিট করতে পারবেন না।' : 'You can only edit your own entries.'),
            'amber'
          );
          return;
        }
      }
    } else if (!canAddTransactions(user)) {
      sounds.playTap();
      if (isLoggedInSession(user)) {
        showAppToast(
          lang === 'bn' ? 'রিড-অনলি মোড / অনুমতি নেই' : 'Read-Only / Permission Denied',
          lang === 'bn'
            ? 'আপনার অ্যাকাউন্ট দিয়ে নতুন ডেটা যোগ বা পরিবর্তন করা যাবে না।'
            : 'Your account does not have permission to add or modify records.',
          'amber',
          5000
        );
      } else {
        openLoginView();
      }
      return;
    }

    sounds.playSuccess();
    triggerConfetti({
      particleCount: 35,
      spread: 60,
      origin: { y: 0.6 }
    });

    let updatedTransactions: Transaction[];
    let savedTrx: Transaction;
    if (entryData.id) {
      const existing = transactions.find(t => t.id === entryData.id);
      const randomHex = Math.random().toString(36).substring(2, 7).toUpperCase();
      const prefix = entryData.method === 'ব্যাংক' ? '765B' : '765M';
      savedTrx = {
        ...(existing || {}),
        ...entryData,
        id: entryData.id,
        trxId: existing?.trxId || `${prefix}${randomHex}`,
        recordedBy: existing?.recordedBy || user?.id || user?.phone || 'admin-master',
        recordedByGmail: existing?.recordedByGmail || user?.gmail || undefined,
        source: 'main',
        isDeleted: existing?.isDeleted ?? false,
        created: existing?.created || Date.now()
      };
      updatedTransactions = existing
        ? transactions.map(t => (t.id === entryData.id ? savedTrx : t))
        : [...transactions, savedTrx];
      if (selectedTransaction?.id === entryData.id) {
        setSelectedTransaction(savedTrx);
      }
      logAction('Updated Transaction', 'এন্ট্রি হালনাগাদ', `${entryData.person} (${entryData.method}) - ${entryData.amount} টাকা`);
    } else {
      const randomHex = Math.random().toString(36).substring(2, 7).toUpperCase();
      const prefix = entryData.method === 'ব্যাংক' ? '765B' : '765M';
      savedTrx = {
        ...entryData,
        id: `trx-${Date.now()}`,
        trxId: `${prefix}${randomHex}`,
        recordedBy: user?.id || user?.phone || 'admin-master',
        recordedByGmail: user?.gmail || undefined,
        source: 'main',
        isDeleted: false,
        created: Date.now()
      };
      updatedTransactions = [...transactions, savedTrx];
      logAction('Created Transaction', 'নতুন লেনদেন এন্ট্রি', `${savedTrx.type === 'income' ? 'জমা' : 'খরচ'} [${savedTrx.method}]: ${savedTrx.person} - ${savedTrx.amount} টাকা`);
    }

    setTransactions(updatedTransactions);
    try {
      safeStorage.setItem('protyasha_transactions', JSON.stringify(updatedTransactions));
    } catch {}

    const isUpdate = Boolean(entryData.id);
    // Direct Cloud Firestore Sync (cloudSet strips undefined fields cleanly)
    cloudSet(['transactions', savedTrx.id], savedTrx)
      .then(() => {
        showAppToast(
          isUpdate
            ? (lang === 'bn' ? 'লেনদেন সফলভাবে হালনাগাদ হয়েছে' : 'Transaction Updated')
            : (lang === 'bn' ? 'নতুন লেনদেন সফলভাবে যুক্ত হয়েছে' : 'Transaction Added'),
          `${savedTrx.person} • ${formatCurrency(Number(savedTrx.amount) || 0, lang)}`,
          'emerald'
        );
      })
      .catch((e) => {
        console.warn('Firestore transaction save error:', e);
        showAppToast(
          lang === 'bn' ? 'লেনদেন সার্ভারে সংরক্ষণ ব্যর্থ হয়েছে' : 'Failed to Save Transaction',
          lang === 'bn' ? 'ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।' : 'Please check your connection and try again.',
          'rose'
        );
      });

    // Close form modal immediately
    setIsEntryModalOpen(false);
    setEditingTransaction(null);

    // Automatically navigate to 'transactions' statement view and filter by the selected method
    if (entryData.method) {
      setSelectedMethodFilter(entryData.method);
      setActiveTab('transactions');
    }
  };

  const handleAiCreateTransaction = async (entry: AiEntryPayload): Promise<{ success: boolean; createdId?: string; message?: string }> => {
    if (!canAddTransactions(user) && user?.role !== 'admin') {
      return {
        success: false,
        message: lang === 'bn' ? 'নতুন এন্ট্রি যোগ করার অনুমতি নেই।' : 'Permission denied for adding transactions.'
      };
    }

    const now = new Date();
    const dateStr = entry.date || now.toISOString().split('T')[0];
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    if (entry.portal === 'ay-byay') {
      const newId = `TXN-${Date.now()}`;
      const payload = {
        id: newId,
        type: entry.type,
        description: entry.person || entry.category,
        category: entry.category,
        amount: Number(entry.amount),
        date: dateStr,
        paymentMethod: entry.method,
        note: entry.note,
        recordedBy: user?.id || user?.phone || 'admin-master',
        recordedByGmail: user?.gmail || undefined,
        source: 'ay-byay',
        createdAt: now.toISOString()
      };
      await cloudSet(['ay_byay_transactions', newId], payload).catch(() => {});
      void import('./utils/ayByaySheetSync').then((m) =>
        m.upsertAyByayTransactionToSheet(payload as any)
      ).catch(() => {});
      try {
        const currentList = JSON.parse(safeStorage.getItem('isp_cache_txns') || '[]');
        const updated = [payload, ...(Array.isArray(currentList) ? currentList : [])];
        safeStorage.setItem('isp_cache_txns', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('aybyay-data-changed', { detail: { action: 'add', transaction: payload } }));
      } catch {}
      logAction('AI Ay-Byay Entry', 'AI হিসাব সহায়ক এন্ট্রি (আয়-ব্যয়)', `${entry.type === 'income' ? 'আয়' : 'খরচ'} [${entry.method}]: ${entry.category} - ${entry.amount} টাকা`);
      return { success: true, createdId: newId };
    }

    const randomHex = Math.random().toString(36).substring(2, 7).toUpperCase();
    const prefix = entry.method === 'ব্যাংক' ? '765B' : '765M';
    const newId = `trx-${Date.now()}`;
    const savedTrx: Transaction = {
      id: newId,
      trxId: `${prefix}${randomHex}`,
      type: entry.type,
      method: entry.method,
      bankName: '',
      person: entry.person || entry.category,
      phone: '',
      category: entry.category,
      amount: Number(entry.amount),
      date: dateStr,
      time: timeStr,
      note: entry.note,
      recordedBy: user?.id || user?.phone || 'admin-master',
      recordedByGmail: user?.gmail || undefined,
      source: 'main',
      isDeleted: false,
      created: Date.now()
    };

    setTransactions((prev) => [...prev, savedTrx]);
    await cloudSet(['transactions', savedTrx.id], savedTrx);
    logAction('AI Main Entry', 'AI হিসাব সহায়ক এন্ট্রি', `${savedTrx.type === 'income' ? 'জমা' : 'খরচ'} [${savedTrx.method}]: ${savedTrx.person} - ${savedTrx.amount} টাকা`);
    return { success: true, createdId: newId };
  };

  const handleAiUndoTransaction = async (id: string, portal: 'main' | 'ay-byay') => {
    if (portal === 'ay-byay') {
      await cloudDelete(['ay_byay_transactions', id]).catch(() => {});
      void import('./utils/ayByaySheetSync').then((m) =>
        m.deleteAyByayTransactionInSheet(id)
      ).catch(() => {});
      try {
        const currentList = JSON.parse(safeStorage.getItem('isp_cache_txns') || '[]');
        if (Array.isArray(currentList)) {
          safeStorage.setItem('isp_cache_txns', JSON.stringify(currentList.filter((t: any) => t.id !== id)));
        }
      } catch {}
      return;
    }
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    await cloudDelete(['transactions', id]).catch(() => {});
  };

  const handleDeleteTransaction = (trx: Transaction) => {
    const perm = canModifyTransaction(trx, user);
    if (!perm.allowed) {
      sounds.playTap();
      showAppToast(
        lang === 'bn' ? 'ডিলিট করার সময়সীমা বা অনুমতি নেই' : 'Delete Permission Denied',
        perm.expired
          ? (lang === 'bn' ? 'সাব-এডমিন কেবল এন্ট্রির ৩০ মিনিট পর্যন্ত ডিলিট করতে পারবেন।' : 'Sub-admin can only delete within 30 minutes.')
          : (lang === 'bn' ? 'আপনি কেবল আপনার নিজের এন্ট্রি ডিলিট করতে পারবেন।' : 'You can only delete your own entries.'),
        'amber'
      );
      return;
    }
    sounds.playTap();
    setDeleteTrx(trx);
    pushHistoryStep();
  };

  const confirmDelete = () => {
    if (!deleteTrx) return;
    if (!canModifyTransaction(deleteTrx, user).allowed) {
      setDeleteTrx(null);
      return;
    }
    const softDeletedTrx = sanitizeTransactionForFirestore(
      { ...deleteTrx, isDeleted: true },
      { isDeleted: true, source: 'main' }
    );
    const deletedAtIso = recordMainTxDeletedAt(deleteTrx.id);
    const updatedTransactions = transactions.map(t => (t.id === deleteTrx.id ? softDeletedTrx : t));
    setTransactions(updatedTransactions);
    try {
      safeStorage.setItem('protyasha_transactions', JSON.stringify(updatedTransactions));
    } catch {}
    if (selectedTransaction?.id === deleteTrx.id) {
      setSelectedTransaction(null);
    }
    void archiveToRecycleBin({
      entityType: 'transaction',
      originalId: deleteTrx.id,
      title: deleteTrx.person || 'লেনদেন',
      subtitle: `${deleteTrx.method || 'নগদ'} • ${deleteTrx.date || ''}${deleteTrx.time ? ` ${deleteTrx.time}` : ''}`,
      amount: Number(deleteTrx.amount) || 0,
      deletedByUser: user,
      recordedBy: deleteTrx.recordedBy,
      created: deleteTrx.created,
      deletedAt: deletedAtIso,
      payload: softDeletedTrx
    });
    logAction('Deleted Transaction', 'লেনদেন রিসাইকেল বিনে পাঠানো হয়েছে', `${deleteTrx.person} - #${deleteTrx.trxId}`);
    showAppToast(
      lang === 'bn' ? 'রিসাইকেল বিনে পাঠানো হয়েছে' : 'Moved to Recycle Bin',
      deleteTrx.person,
      'emerald',
      3000
    );

    // Write validated complete document with isDeleted: true to Cloud Firestore
    cloudSet(['transactions', deleteTrx.id], softDeletedTrx).catch((err) => {
      void reportCloudError(err, CloudOperationType.WRITE, `transactions/${deleteTrx.id}`);
      showAppToast(
        lang === 'bn' ? 'সার্ভারে লেনদেন মুছতে সমস্যা হয়েছে' : 'Cloud Delete Failed',
        lang === 'bn' ? 'ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।' : 'Please check your connection and retry.',
        'rose'
      );
    });
    setDeleteTrx(null);
  };

  const handleStartEdit = (trx: Transaction) => {
    const perm = canModifyTransaction(trx, user);
    if (!perm.allowed) {
      sounds.playTap();
      showAppToast(
        lang === 'bn' ? 'এডিট করার সময়সীমা বা অনুমতি নেই' : 'Edit Permission Denied',
        perm.expired
          ? (lang === 'bn' ? 'সাব-এডমিন কেবল এন্ট্রির ৩০ মিনিট পর্যন্ত এডিট করতে পারবেন।' : 'Sub-admin can only edit within 30 minutes.')
          : (lang === 'bn' ? 'আপনি কেবল আপনার নিজের এন্ট্রি এডিট করতে পারবেন।' : 'You can only edit your own entries.'),
        'amber'
      );
      return;
    }
    sounds.playTap();
    setEditingTransaction(trx);
    setEntryType(trx.type);
    setIsEntryModalOpen(true);
    pushHistoryStep();
  };

  const handleRestore = async (id: string) => {
    const targetTrx = transactions.find(t => t.id === id);
    if (!targetTrx || !canModifyTransaction(targetTrx, user).allowed) {
      sounds.playTap();
      showAppToast(
        lang === 'bn' ? 'পুনরুদ্ধারের অনুমতি বা সময়সীমা নেই' : 'Restore Permission Denied',
        lang === 'bn'
          ? 'সাব-অ্যাডমিন কেবল নিজের ডিলিট করা এন্ট্রি ৩০ মিনিটের মধ্যে পুনরুদ্ধার করতে পারবেন।'
          : 'Sub-Admin can only restore their own deleted entries within 30 minutes.',
        'amber'
      );
      return;
    }
    const prevTransactions = transactions;
    const restoredTrx = sanitizeTransactionForFirestore(
      { ...targetTrx, isDeleted: false },
      { isDeleted: false, source: 'main' }
    );
    const updatedTransactions = transactions.map(t => (t.id === id ? restoredTrx : t));
    setTransactions(updatedTransactions);
    try {
      safeStorage.setItem('protyasha_transactions', JSON.stringify(updatedTransactions));
    } catch {}
    try {
      await cloudSet(['transactions', id], restoredTrx);
      removeMainTxDeletedAt(id);
      void removeRecycleBinItemFromCloud(buildRecycleBinId('transaction', id));
      sounds.playSuccess();
      logAction('Restored Transaction', 'লেনদেন পুনরুদ্ধার', `${targetTrx.person} (#${targetTrx.trxId})`);
      showAppToast(
        lang === 'bn' ? 'লেনদেন সফলভাবে রিস্টোর হয়েছে' : 'Transaction Restored',
        targetTrx.person,
        'emerald'
      );
    } catch (err) {
      setTransactions(prevTransactions);
      try {
        safeStorage.setItem('protyasha_transactions', JSON.stringify(prevTransactions));
      } catch {}
      void reportCloudError(err, CloudOperationType.WRITE, `transactions/${id}`);
      showAppToast(
        lang === 'bn' ? 'লেনদেন রিস্টোর ব্যর্থ হয়েছে' : 'Restore Failed',
        lang === 'bn' ? 'ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।' : 'Please check your connection and retry.',
        'rose'
      );
      throw err;
    }
  };

  const handlePermanentDelete = async (id: string) => {
    const targetTrx = transactions.find(t => t.id === id);
    if (!targetTrx || !canModifyTransaction(targetTrx, user).allowed) {
      sounds.playTap();
      showAppToast(
        lang === 'bn' ? 'স্থায়ী ডিলিট করার অনুমতি বা সময়সীমা নেই' : 'Delete Permission Denied',
        lang === 'bn'
          ? 'সাব-অ্যাডমিন কেবল নিজের এন্ট্রি ৩০ মিনিটের মধ্যে স্থায়ীভাবে মুছতে পারবেন।'
          : 'Sub-Admin can only permanently delete their own entries within 30 minutes.',
        'amber'
      );
      return;
    }
    sounds.playTap();
    const prevTransactions = transactions;
    const updatedTransactions = transactions.filter(t => t.id !== id);
    setTransactions(updatedTransactions);
    try {
      safeStorage.setItem('protyasha_transactions', JSON.stringify(updatedTransactions));
    } catch {}
    try {
      await cloudDelete(['transactions', id]);
      removeMainTxDeletedAt(id);
      void removeRecycleBinItemFromCloud(buildRecycleBinId('transaction', id));
      if (selectedTransaction?.id === id) {
        setSelectedTransaction(null);
      }
      logAction('Permanent Delete', 'স্থায়ীভাবে মুছে ফেলা', `${targetTrx.person} (ID: ${id})`);
      showAppToast(
        lang === 'bn' ? 'স্থায়ীভাবে মুছে ফেলা হয়েছে' : 'Permanently Deleted',
        targetTrx.person,
        'amber'
      );
    } catch (err) {
      setTransactions(prevTransactions);
      try {
        safeStorage.setItem('protyasha_transactions', JSON.stringify(prevTransactions));
      } catch {}
      void reportCloudError(err, CloudOperationType.DELETE, `transactions/${id}`);
      showAppToast(
        lang === 'bn' ? 'স্থায়ীভাবে মুছতে ব্যর্থ হয়েছে' : 'Delete Failed',
        lang === 'bn' ? 'ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।' : 'Please check your connection and retry.',
        'rose'
      );
      throw err;
    }
  };

  const handleRestoreBinItem = async (item: RecycleBinItem) => {
    try {
      await restoreRecycleBinItem(item, {
        onMainTransactionRestored: (trx) => {
          setTransactions(prev => {
            const exists = prev.some(t => t.id === trx.id);
            return exists ? prev.map(t => (t.id === trx.id ? trx : t)) : [trx, ...prev];
          });
        },
        onStaffAccountsUpdated: (list) => {
          setStaffAccounts(list);
        },
        onSupportTicketRestored: (ticket) => {
          setSupportTickets(prev => {
            const exists = prev.some(t => t.id === ticket.id);
            return exists ? prev.map(t => (t.id === ticket.id ? ticket : t)) : [ticket, ...prev];
          });
        },
        onAttendanceRestored: (rec) => {
          setAttendanceRecords(prev => {
            const exists = prev.some(r => r.id === rec.id);
            return exists ? prev.map(r => (r.id === rec.id ? rec : r)) : [rec, ...prev];
          });
        },
        onOwnerRestored: (owner) => {
          setQuickHisabOwners(prev => {
            const exists = prev.some(o => String(o.id) === String(owner.id));
            return exists ? prev.map(o => (String(o.id) === String(owner.id) ? owner : o)) : [...prev, owner];
          });
        },
        onBannerRestored: (banner) => {
          setBanners(prev => {
            const exists = prev.some(b => String(b.id) === String(banner.id));
            return exists ? prev.map(b => (String(b.id) === String(banner.id) ? banner : b)) : [...prev, banner];
          });
        },
        onChannelRestored: (channel) => {
          setChannels(prev => {
            const exists = prev.some(c => String(c.id) === String(channel.id));
            return exists ? prev.map(c => (String(c.id) === String(channel.id) ? channel : c)) : [...prev, channel];
          });
        },
        onPopupNoticeRestored: (notice) => {
          setPopupNotices(prev => {
            const exists = prev.some(n => n.id === notice.id);
            return exists ? prev.map(n => (n.id === notice.id ? notice : n)) : [notice, ...prev];
          });
        },
        onNotificationRestored: (notif) => {
          setNotifications(prev =>
            prev.some(n => n.id === notif.id)
              ? prev
              : pruneNotificationsLast30Days([notif, ...prev], MAX_LOCAL_NOTIFICATIONS)
          );
        }
      });
      setRecycleBinItems(prev => prev.filter(i => i.id !== item.id));
      sounds.playSuccess();
      logAction('Restored From Recycle Bin', 'রিসাইকেল বিন থেকে রিস্টোর', `${item.title} (${item.entityType})`);
      showAppToast(
        lang === 'bn' ? 'সফলভাবে রিস্টোর হয়েছে' : 'Restored Successfully',
        item.title,
        'emerald'
      );
    } catch (err) {
      console.error('Failed to restore recycle bin item:', err);
      showAppToast(
        lang === 'bn' ? 'রিস্টোর ব্যর্থ হয়েছে' : 'Restore Failed',
        lang === 'bn' ? 'দয়া করে আবার চেষ্টা করুন।' : 'Please try again.',
        'rose'
      );
    }
  };

  const handlePermanentDeleteBinItem = async (item: RecycleBinItem) => {
    try {
      await removeRecycleBinItemFromCloud(item.id);
      setRecycleBinItems(prev => prev.filter(i => i.id !== item.id));
      logAction('Permanent Delete From Bin', 'রিসাইকেল বিন থেকে স্থায়ী ডিলিট', `${item.title} (${item.entityType})`);
      showAppToast(
        lang === 'bn' ? 'স্থায়ীভাবে মুছে ফেলা হয়েছে' : 'Permanently Deleted',
        item.title,
        'amber'
      );
    } catch (err) {
      console.error('Permanent delete bin item failed:', err);
      showAppToast(
        lang === 'bn' ? 'স্থায়ীভাবে মুছতে ব্যর্থ হয়েছে' : 'Delete Failed',
        lang === 'bn' ? 'দয়া করে আবার চেষ্টা করুন।' : 'Please try again.',
        'rose'
      );
    }
  };

  const handleEmptyTrash = async () => {
    if (user?.role !== 'admin') return;
    sounds.playTap();
    try {
      const deletedItems = transactions.filter(t => t.isDeleted || (t as any).isDeleted === 'true');
      const updatedTransactions = transactions.filter(t => !t.isDeleted && (t as any).isDeleted !== 'true');
      setTransactions(updatedTransactions);
      try {
        safeStorage.setItem('protyasha_transactions', JSON.stringify(updatedTransactions));
      } catch {}
      await Promise.all([
        ...deletedItems.map(t =>
          cloudDelete(['transactions', t.id]).catch((err) => {
            void reportCloudError(err, CloudOperationType.DELETE, `transactions/${t.id}`);
            throw err;
          })
        ),
        emptyRecycleBinItemsFromCloud(recycleBinItems)
      ]);
      clearMainTxDeletedAtMap();
      setRecycleBinItems([]);
      logAction('Emptied Trash', 'রিসাইকেল বিন সম্পূর্ণ খালি', 'All trash cleared');
      showAppToast(
        lang === 'bn' ? 'রিসাইকেল বিন খালি করা হয়েছে' : 'Recycle Bin Emptied',
        undefined,
        'emerald'
      );
    } catch (err) {
      console.error('Empty trash failed:', err);
      showAppToast(
        lang === 'bn' ? 'রিসাইকেল বিন খালি করতে ব্যর্থ হয়েছে' : 'Failed to Empty Recycle Bin',
        lang === 'bn' ? 'ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।' : 'Please check your connection and retry.',
        'rose'
      );
    }
  };

  const handleLoginSuccess = (loggedInUser: UserSession) => {
    setSessionNotice('');
    setUser(loggedInUser);
    safeStorage.setCriticalItem('protyasha_user', JSON.stringify(loggedInUser));
    if (loggedInUser.role !== 'visitor') {
      sessionStorage.setItem('protyasha_session_active', 'true');
    } else {
      sessionStorage.setItem('protyasha_session_active', 'false');
    }
    if (loggedInUser.avatarUrl) {
      safeStorage.setItem('protyasha_last_avatar', loggedInUser.avatarUrl);
    } else {
      safeStorage.removeItem('protyasha_last_avatar');
    }
    setIsLoginOpen(false);
    setIsProfileOpen(false);
    tabHistoryRef.current = [];
    setActiveTab('home');
    presenceControllerRef.current?.updateState({
      user: loggedInUser,
      currentScreen: 'হোম ড্যাশবোর্ড'
    });
    import('./utils/presenceAndIpLog')
      .then(({ recordAppLaunchIpLog }) =>
        recordAppLaunchIpLog({
          user: loggedInUser,
          eventType: loggedInUser.role === 'visitor' ? 'visitor_enter' : 'login',
          currentScreen: 'হোম ড্যাশবোর্ড',
          forceNewId: true
        })
      )
      .catch(() => {});
    logAction(
      'User Login',
      loggedInUser.role === 'admin'
        ? 'এডমিন লগইন'
        : loggedInUser.role === 'sub-admin'
        ? 'সাব-এডমিন লগইন'
        : loggedInUser.role === 'staff'
        ? 'স্টাফ লগইন (পুরো অ্যাপ ও হাজিরা)'
        : loggedInUser.role === 'user'
        ? 'ইউজার লগইন'
        : 'ভিজিটর মোড',
      `${loggedInUser.name} (${loggedInUser.phone || 'N/A'})`
    );
  };

  const handleLogout = async () => {
    sounds.playTap();
    const currentSessionUser = userRef.current;
    if (currentSessionUser?.avatarUrl && currentSessionUser.role !== 'visitor') {
      safeStorage.setItem('protyasha_last_avatar', currentSessionUser.avatarUrl);
    }
    if (currentSessionUser && currentSessionUser.role !== 'visitor') {
      await Promise.race([
        loadDeviceSession().then(({ releaseDeviceSession }) => releaseDeviceSession(currentSessionUser)),
        new Promise<void>((resolve) => setTimeout(resolve, 1500))
      ]).catch(() => {});
    }
    setSessionNotice('');
    safeStorage.removeItem('protyasha_user');
    sessionStorage.removeItem('protyasha_session_active');
    try {
      sessionStorage.removeItem('protyasha_support_staff_session');
    } catch {}
    setUser(null);
    tabHistoryRef.current = [];
    setActiveTab('home');
    setIsProfileOpen(false);
    setSelectedTransaction(null);
    setActivePortal(null);
    setIsNotificationsOpen(false);
    setIsAuditLogOpen(false);
    setIsUserManagementOpen(false);
    setIsBannerManagerOpen(false);
    setIsChannelManagerOpen(false);
    setIsRecycleBinOpen(false);
    setHasLoadedCloudBin(false);
    backfilledDeletedTxIdsRef.current.clear();
    setIsChangePinOpen(false);
    setIsFooterSettingsOpen(false);
    setIsLoginThemeManagerOpen(false);
    setIsEntryModalOpen(false);
    setReceiptTransaction(null);
    setSelectedNotificationDetail(null);
    setIsPopupNoticeManagerOpen(false);
    setPreviewPopupNotice(null);
    setIsServiceManagerOpen(false);
    setIsAdminUnlockLoginOpen(false);
    setIsLoginOpen(true);
    // Push fresh history state so back button cannot navigate back to visitor mode
    window.history.pushState({ screen: 'login' }, '', window.location.pathname);
    logAction('Logout', 'লগআউট', 'সেশন সমাপ্ত ও সরাসরি লগইন পেইজে স্থানান্তর');
  };

  const openLoginView = () => {
    sounds.playTap();
    setIsLoginOpen(true);
    setIsProfileOpen(false);
    pushHistoryStep();
  };

  const handleAyByayAdminLogin = () => {
    setActivePortal(null);
    openLoginView();
  };

  const handleAyByayAdminLogout = () => {
    handleLogout();
  };

  const handleSaveQuickHisabOwners = (updatedOwners: QuickHisabOwner[]) => {
    const nowIso = new Date().toISOString();
    const actor = getActorStamp(user);
    const prevMap = new Map(quickHisabOwners.map(o => [String(o.id), o]));

    if (user?.role !== 'admin') {
      if (user?.role !== 'sub-admin' || !hasSubAdminPermission(user, 'quickHisab')) {
        showAppToast(
          lang === 'bn' ? 'অনুমতি নেই' : 'Permission Denied',
          lang === 'bn' ? 'কুইক হিসাব ডেটা এন্ট্রির অনুমতি নেই।' : 'No Quick Hisab entry permission.',
          'amber'
        );
        return;
      }
      const nextMap = new Map(updatedOwners.map(o => [String(o.id), o]));
      for (const prevOwner of quickHisabOwners) {
        const pid = String(prevOwner.id);
        const nextOwner = nextMap.get(pid);
        if (!nextOwner) {
          if (!canModifyOwnedRecord(prevOwner, user, 'quickHisab').allowed) {
            showAppToast(
              lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
              lang === 'bn' ? 'অন্যের মালিকানা এন্ট্রি বা ৩০ মিনিট অতিক্রান্ত এন্ট্রি মুছতে পারবেন না।' : 'Cannot delete others or expired owner entries.',
              'amber'
            );
            return;
          }
        } else {
          const modified =
            prevOwner.name !== nextOwner.name ||
            (prevOwner.phone || '') !== (nextOwner.phone || '') ||
            (prevOwner.address || '') !== (nextOwner.address || '') ||
            (prevOwner.notes || '') !== (nextOwner.notes || '') ||
            prevOwner.shareUnits !== nextOwner.shareUnits ||
            (prevOwner.avatarUrl || '') !== (nextOwner.avatarUrl || '') ||
            Boolean(prevOwner.isHalf) !== Boolean(nextOwner.isHalf);
          if (modified && !canModifyOwnedRecord(prevOwner, user, 'quickHisab').allowed) {
            showAppToast(
              lang === 'bn' ? 'এডিটের অনুমতি নেই' : 'Edit Denied',
              lang === 'bn' ? 'অন্যের মালিকানা এন্ট্রি বা ৩০ মিনিট অতিক্রান্ত এন্ট্রি এডিট করতে পারবেন না।' : 'Cannot edit others or expired owner entries.',
              'amber'
            );
            return;
          }
        }
      }
    }

    const normalizedOwners = updatedOwners.map(o => {
      const prevOwner = prevMap.get(String(o.id));
      return {
        ...o,
        id: String(o.id),
        recordedBy: prevOwner?.recordedBy || o.recordedBy || actor || undefined,
        createdAt: prevOwner?.createdAt || o.createdAt || nowIso,
        updatedAt: nowIso
      };
    });
    const nextIds = new Set(normalizedOwners.map(o => String(o.id)));
    const removedIds = quickHisabOwners
      .map(o => String(o.id))
      .filter(id => !nextIds.has(id));

    setQuickHisabOwners(normalizedOwners);
    try {
      safeStorage.setItem('protyasha_quick_hisab_owners', JSON.stringify(normalizedOwners));
    } catch {}

    normalizedOwners.forEach(o => {
      cloudSet(['quick_hisab_owners', String(o.id)], o).catch(() => {});
    });
    removedIds.forEach(id => {
      const removedOwner = quickHisabOwners.find(o => String(o.id) === id);
      if (removedOwner) {
        void archiveToRecycleBin({
          entityType: 'owner',
          originalId: String(removedOwner.id),
          title: removedOwner.name,
          subtitle: `${removedOwner.shareUnits} শেয়ার${removedOwner.phone ? ` • ${removedOwner.phone}` : ''}`,
          deletedByUser: user,
          recordedBy: removedOwner.recordedBy,
          created: removedOwner.createdAt ? Date.parse(removedOwner.createdAt) : Date.now(),
          payload: removedOwner as unknown as Record<string, any>
        });
      }
      cloudDelete(['quick_hisab_owners', id]).catch(() => {});
    });
    cloudSet(['settings', 'owners_meta'], { initialized: true, updatedAt: nowIso }).catch(() => {});

    // Propagate owner profile edits (name, phone, address, notes, photo) to matching Staff Directory, AppUsers, Attendance & Session
    normalizedOwners.forEach((owner) => {
      const prevOwner = prevMap.get(String(owner.id));
      const profileChanged =
        !prevOwner ||
        prevOwner.name !== owner.name ||
        (prevOwner.phone || '') !== (owner.phone || '') ||
        (prevOwner.address || '') !== (owner.address || '') ||
        (prevOwner.notes || '') !== (owner.notes || '') ||
        (prevOwner.avatarUrl || '') !== (owner.avatarUrl || '');
      if (profileChanged) {
        void syncAccountProfileEverywhere({
          ownerId: String(owner.id),
          prevPhone: prevOwner?.phone || '',
          prevName: prevOwner?.name || '',
          name: owner.name,
          phone: owner.phone || '',
          address: owner.address || '',
          notes: owner.notes || '',
          avatarUrl: owner.avatarUrl || '',
          explicitAddress: (prevOwner?.address || '') !== (owner.address || ''),
          explicitNotes: (prevOwner?.notes || '') !== (owner.notes || ''),
          explicitAvatar: (prevOwner?.avatarUrl || '') !== (owner.avatarUrl || ''),
          skipQuickHisabOwners: true,
          attendanceRecords: attendanceRecordsRef.current,
          staffAccounts: staffAccountsRef.current,
          quickHisabOwners: normalizedOwners
        });
      }
    });

    logAction('Updated Owners', 'মালিকানা তালিকা হালনাগাদ', `মোট অংশীদার: ${normalizedOwners.length}`);
    showAppToast(
      removedIds.length > 0
        ? (lang === 'bn' ? 'মালিকের তথ্য রিসাইকেল বিনে পাঠানো হয়েছে' : 'Owner moved to Recycle Bin')
        : (lang === 'bn' ? 'মালিকানা তথ্য সফলভাবে সংরক্ষিত হয়েছে' : 'Owner Details Saved'),
      undefined,
      'emerald'
    );
  };

  const handleSaveBanners = (updated: BannerAd[]) => {
    const nowIso = new Date().toISOString();
    const cleanBanners = updated
      .filter(b => b && b.id && b.imageUrl)
      .map((b, idx) => ({
        ...b,
        id: String(b.id),
        isActive: b.isActive !== false,
        priority: idx + 1,
        updatedAt: nowIso
      }));
    const nextIds = new Set(cleanBanners.map(b => b.id));
    const removedIds = banners
      .map(b => String(b.id))
      .filter(id => !nextIds.has(id));

    setBanners(cleanBanners);
    try {
      safeStorage.setItem('protyasha_banners', JSON.stringify(cleanBanners));
    } catch (e) {
      console.error('safeStorage.setItem error:', e);
    }

    cleanBanners.forEach(b => {
      cloudSet(['banners', b.id], b).catch((e) => console.error('Firestore banner update error:', b.id, e));
    });
    removedIds.forEach(id => {
      const removedBanner = banners.find(b => String(b.id) === id);
      if (removedBanner) {
        void archiveToRecycleBin({
          entityType: 'banner',
          originalId: String(removedBanner.id),
          title: removedBanner.titleBn || removedBanner.titleEn || 'বিজ্ঞাপন ব্যানার',
          subtitle: removedBanner.badgeBn || removedBanner.subtitleBn || '',
          deletedByUser: user,
          created: Date.now(),
          payload: removedBanner as unknown as Record<string, any>
        });
      }
      cloudDelete(['banners', id]).catch(() => {});
    });
    cloudSet(['settings', 'banners_meta'], { initialized: true, updatedAt: nowIso }).catch(() => {});

    logAction('Updated Banners', 'বিজ্ঞাপন ব্যানার পরিবর্তন', `মোট বিজ্ঞাপন: ${cleanBanners.length}`);
    showAppToast(
      lang === 'bn' ? 'বিজ্ঞাপন ব্যানার সফলভাবে সংরক্ষিত হয়েছে' : 'Banners Saved Successfully',
      undefined,
      'emerald'
    );
  };

  const handleDeleteBanner = (bannerId: string) => {
    const targetId = String(bannerId);
    const targetBanner = banners.find(b => String(b.id) === targetId);
    if (targetBanner) {
      void archiveToRecycleBin({
        entityType: 'banner',
        originalId: targetId,
        title: targetBanner.titleBn || targetBanner.titleEn || 'বিজ্ঞাপন ব্যানার',
        subtitle: targetBanner.badgeBn || targetBanner.subtitleBn || '',
        deletedByUser: user,
        created: Date.now(),
        payload: targetBanner as unknown as Record<string, any>
      });
    }
    const updated = banners.filter(b => String(b.id) !== targetId);
    const nowIso = new Date().toISOString();
    setBanners(updated);
    try {
      safeStorage.setItem('protyasha_banners', JSON.stringify(updated));
    } catch {}

    cloudDelete(['banners', targetId]).catch(() => {
      showAppToast(
        lang === 'bn' ? 'ব্যানার ডিলিট করতে সমস্যা হয়েছে' : 'Banner Delete Failed',
        undefined,
        'rose'
      );
    });
    cloudSet(['settings', 'banners_meta'], { initialized: true, updatedAt: nowIso }).catch(() => {});

    logAction('Deleted Banner', 'বিজ্ঞাপন ব্যানার রিসাইকেল বিনে পাঠানো হয়েছে', `ব্যানার আইডি: ${bannerId}`);
    showAppToast(
      lang === 'bn' ? 'ব্যানার রিসাইকেল বিনে পাঠানো হয়েছে' : 'Banner moved to Recycle Bin',
      undefined,
      'emerald'
    );
  };

  const handleSaveStaffAccounts = (updated: StaffAccount[]) => {
    const actor = getActorStamp(user);
    const currentList = staffAccountsRef.current;
    const prevMap = new Map(currentList.map(s => [String(s.id), s]));

    if (user?.role !== 'admin') {
      if (user?.role !== 'sub-admin' || !hasSubAdminPermission(user, 'staffManager')) {
        showAppToast(
          lang === 'bn' ? 'অনুমতি নেই' : 'Permission Denied',
          lang === 'bn' ? 'স্টাফ/কোম্পানি পাওনা ডেটা এন্ট্রির অনুমতি নেই।' : 'No Staff Dues entry permission.',
          'amber'
        );
        return;
      }
      const nextMap = new Map(updated.map(s => [String(s.id), s]));
      for (const prevStaff of currentList) {
        const sid = String(prevStaff.id);
        const nextStaff = nextMap.get(sid);
        if (!nextStaff) {
          if (!canModifyOwnedRecord(prevStaff, user, 'staffManager').allowed) {
            showAppToast(
              lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
              lang === 'bn' ? 'অন্যের তৈরি বা ৩০ মিনিট অতিক্রান্ত অ্যাকাউন্ট মোছা যাবে না।' : 'Cannot delete others or expired staff account.',
              'amber'
            );
            return;
          }
          continue;
        }
        const profileChanged =
          prevStaff.name !== nextStaff.name ||
          (prevStaff.phone || '') !== (nextStaff.phone || '') ||
          (prevStaff.role || '') !== (nextStaff.role || '') ||
          (prevStaff.userCode || '') !== (nextStaff.userCode || '') ||
          (prevStaff.address || '') !== (nextStaff.address || '') ||
          (prevStaff.reference || '') !== (nextStaff.reference || '') ||
          (prevStaff.notes || '') !== (nextStaff.notes || '') ||
          (prevStaff.avatarUrl || '') !== (nextStaff.avatarUrl || '') ||
          (prevStaff.baseSalary || 0) !== (nextStaff.baseSalary || 0) ||
          prevStaff.isActive !== nextStaff.isActive;
        if (profileChanged && !canModifyOwnedRecord(prevStaff, user, 'staffManager').allowed) {
          showAppToast(
            lang === 'bn' ? 'এডিটের অনুমতি নেই' : 'Edit Denied',
            lang === 'bn' ? 'অন্যের তৈরি বা ৩০ মিনিট অতিক্রান্ত স্টাফ প্রোফাইল এডিট করা যাবে না।' : 'Cannot edit others or expired staff profile.',
            'amber'
          );
          return;
        }
        const prevTxList = prevStaff.transactions || [];
        const nextTxMap = new Map((nextStaff.transactions || []).map(tx => [String(tx.id), tx]));
        for (const prevTx of prevTxList) {
          const nextTx = nextTxMap.get(String(prevTx.id));
          if (!nextTx) {
            if (!canModifyOwnedRecord(prevTx, user, 'staffManager').allowed) {
              showAppToast(
                lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
                lang === 'bn' ? 'অন্যের এন্ট্রি বা ৩০ মিনিট অতিক্রান্ত লেনদেন মোছা যাবে না।' : 'Cannot delete others or expired transactions.',
                'amber'
              );
              return;
            }
          } else {
            const txChanged =
              prevTx.type !== nextTx.type ||
              prevTx.amount !== nextTx.amount ||
              prevTx.date !== nextTx.date ||
              (prevTx.time || '') !== (nextTx.time || '') ||
              (prevTx.userName || '') !== (nextTx.userName || '') ||
              (prevTx.customerName || '') !== (nextTx.customerName || '') ||
              (prevTx.customerAddress || '') !== (nextTx.customerAddress || '') ||
              (prevTx.reference || '') !== (nextTx.reference || '') ||
              (prevTx.note || '') !== (nextTx.note || '');
            if (txChanged && !canModifyOwnedRecord(prevTx, user, 'staffManager').allowed) {
              showAppToast(
                lang === 'bn' ? 'এডিটের অনুমতি নেই' : 'Edit Denied',
                lang === 'bn' ? 'অন্যের এন্ট্রি বা ৩০ মিনিট অতিক্রান্ত লেনদেন এডিট করা যাবে না।' : 'Cannot edit others or expired transactions.',
                'amber'
              );
              return;
            }
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    const cleanUpdated: StaffAccount[] = JSON.parse(JSON.stringify(updated)).map((s: StaffAccount) => {
      const prevStaff = prevMap.get(String(s.id));
      const prevTxMap = new Map((prevStaff?.transactions || []).map(tx => [String(tx.id), tx]));
      const stampedTxs = (s.transactions || []).map((tx) => {
        const prevTx = prevTxMap.get(String(tx.id));
        return {
          ...tx,
          recordedBy: prevTx?.recordedBy || tx.recordedBy || actor || undefined,
          created: prevTx?.created || tx.created || Date.now()
        };
      });
      const sanitized = sanitizeStaffForFirestore({
        ...s,
        recordedBy: prevStaff?.recordedBy || s.recordedBy || actor || undefined,
        createdAt: prevStaff?.createdAt || s.createdAt || nowIso,
        transactions: stampedTxs
      });
      unmarkDeletedStaffId(sanitized.id);
      return sanitized;
    });

    const nextIds = new Set(cleanUpdated.map(s => String(s.id)));
    const removedIds = currentList
      .map(s => String(s.id))
      .filter(id => !nextIds.has(id));

    const nextDeletedIds = removedIds.length > 0
      ? recordDeletedStaffIds(removedIds)
      : Array.from(getDeletedStaffIds());

    setStaffAccounts(cleanUpdated);
    broadcastStaffAccounts(cleanUpdated);

    cleanUpdated.forEach(staff => {
      cloudSet(['staff', String(staff.id)], staff, undefined, true, true).catch((err) => {
        void reportCloudError(err, CloudOperationType.WRITE, `staff/${staff.id}`);
      });
      const prev = prevMap.get(String(staff.id));
      const changed =
        !prev ||
        prev.name !== staff.name ||
        (prev.phone || '') !== (staff.phone || '') ||
        (prev.role || '') !== (staff.role || '') ||
        (prev.userCode || '') !== (staff.userCode || '') ||
        (prev.address || '') !== (staff.address || '') ||
        (prev.reference || '') !== (staff.reference || '') ||
        (prev.notes || '') !== (staff.notes || '') ||
        (prev.baseSalary || 0) !== (staff.baseSalary || 0) ||
        prev.isActive !== staff.isActive ||
        prev.totalDue !== staff.totalDue ||
        prev.totalCollected !== staff.totalCollected ||
        (prev.transactions?.length || 0) !== (staff.transactions?.length || 0) ||
        JSON.stringify(prev.transactions || []) !== JSON.stringify(staff.transactions || []);
      if (changed) {
        void syncStaffToSheet(staff).catch(() => {});
      }
    });
    removedIds.forEach(id => {
      const removedStaff = prevMap.get(id);
      if (removedStaff) {
        void archiveToRecycleBin({
          entityType: 'staff',
          originalId: String(removedStaff.id),
          title: removedStaff.name,
          subtitle: `${removedStaff.role || 'স্টাফ'}${removedStaff.phone ? ` • ${removedStaff.phone}` : ''}`,
          amount: Number(removedStaff.remainingDue) || undefined,
          deletedByUser: user,
          recordedBy: removedStaff.recordedBy,
          created: removedStaff.createdAt ? Date.parse(removedStaff.createdAt) : Date.now(),
          payload: removedStaff as unknown as Record<string, any>
        });
      }
      cloudDelete(['staff', id], true, true).catch((err) => {
        void reportCloudError(err, CloudOperationType.DELETE, `staff/${id}`);
      });
      void deleteStaffInSheet(id, removedStaff?.name).catch(() => {});
    });
    cloudSet(
      ['settings', 'staff_meta'],
      { initialized: true, updatedAt: nowIso, deletedIds: nextDeletedIds },
      { merge: true },
      false,
      true
    ).catch(() => {});

    // Propagate staff/owner profile edits (name, phone, address, notes, photo) back to linked `users`, `quick_hisab_owners`, `staff_attendance`, & active session
    cleanUpdated.forEach((staff) => {
      const prevStaff = prevMap.get(String(staff.id));
      if (!prevStaff) return;
      const profileChanged =
        prevStaff.name !== staff.name ||
        (prevStaff.phone || '') !== (staff.phone || '') ||
        (prevStaff.address || '') !== (staff.address || '') ||
        (prevStaff.notes || '') !== (staff.notes || '') ||
        (prevStaff.avatarUrl || '') !== (staff.avatarUrl || '');
      if (profileChanged && (isActualStaffAccount(staff) || isOwnerRoleAccount(staff)) && !isSubAdminOrAdminRoleText(staff)) {
        void syncAccountProfileEverywhere({
          staffId: String(staff.id),
          prevPhone: prevStaff.phone || '',
          prevName: prevStaff.name || '',
          name: staff.name,
          phone: staff.phone || '',
          address: staff.address || '',
          notes: staff.notes || '',
          avatarUrl: staff.avatarUrl || '',
          explicitAddress: (prevStaff.address || '') !== (staff.address || ''),
          explicitNotes: (prevStaff.notes || '') !== (staff.notes || ''),
          explicitAvatar: (prevStaff.avatarUrl || '') !== (staff.avatarUrl || ''),
          role: isActualStaffAccount(staff) ? 'staff' : undefined,
          attendanceRecords: attendanceRecordsRef.current,
          staffAccounts: cleanUpdated,
          quickHisabOwners: quickHisabOwnersRef.current
        });
      }
    });

    logAction('Updated Staff Accounts', 'স্টাফ হিসাব হালনাগাদ', `মোট স্টাফ: ${cleanUpdated.length}`);
    showAppToast(
      removedIds.length > 0
        ? (lang === 'bn' ? 'স্টাফ অ্যাকাউন্ট রিসাইকেল বিনে পাঠানো হয়েছে' : 'Staff moved to Recycle Bin')
        : (lang === 'bn' ? 'স্টাফ তথ্য সফলভাবে সংরক্ষিত হয়েছে' : 'Staff Details Saved'),
      undefined,
      'emerald'
    );
  };

  const handleDeleteStaffAccount = (staffId: string) => {
    const cleanId = String(staffId);
    const currentList = staffAccountsRef.current;
    const target = currentList.find(s => String(s.id) === cleanId);
    if (user?.role !== 'admin') {
      if (!target || !canModifyOwnedRecord(target, user, 'staffManager').allowed) {
        showAppToast(
          lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
          lang === 'bn' ? 'অন্যের বা ৩০ মিনিট অতিক্রান্ত স্টাফ অ্যাকাউন্ট মোছা যাবে না।' : 'Cannot delete others or expired staff account.',
          'amber'
        );
        return;
      }
    }
    if (target) {
      void archiveToRecycleBin({
        entityType: 'staff',
        originalId: String(target.id),
        title: target.name,
        subtitle: `${target.role || 'স্টাফ'}${target.phone ? ` • ${target.phone}` : ''}`,
        amount: Number(target.remainingDue) || undefined,
        deletedByUser: user,
        recordedBy: target.recordedBy,
        created: target.createdAt ? Date.parse(target.createdAt) : Date.now(),
        payload: target as unknown as Record<string, any>
      });
    }
    const nextDeletedIds = recordDeletedStaffIds([cleanId]);
    const remaining = currentList.filter(s => String(s.id) !== cleanId);
    const nowIso = new Date().toISOString();
    setStaffAccounts(remaining);
    broadcastStaffAccounts(remaining);

    cloudDelete(['staff', cleanId], true, true).catch((err) => {
      void reportCloudError(err, CloudOperationType.DELETE, `staff/${cleanId}`);
      showAppToast(
        lang === 'bn' ? 'স্টাফ মুছতে সমস্যা হয়েছে' : 'Staff Delete Failed',
        undefined,
        'rose'
      );
    });
    void deleteStaffInSheet(cleanId, target?.name).catch(() => {});
    cloudSet(
      ['settings', 'staff_meta'],
      { initialized: true, updatedAt: nowIso, deletedIds: nextDeletedIds },
      { merge: true },
      false,
      true
    ).catch(() => {});

    logAction('Deleted Staff Account', 'স্টাফ অ্যাকাউন্ট রিসাইকেল বিনে পাঠানো হয়েছে', `স্টাফ আইডি: ${cleanId}`);
    showAppToast(
      lang === 'bn' ? 'স্টাফ অ্যাকাউন্ট রিসাইকেল বিনে পাঠানো হয়েছে' : 'Staff moved to Recycle Bin',
      target?.name,
      'emerald'
    );
  };

  // Support Ticket Handlers (Firestore 'support_tickets')
  const handleSaveSupportTicket = async (ticket: SupportTicket) => {
    const existing = supportTickets.find((t) => t.id === ticket.id);
    if (user?.role === 'sub-admin') {
      if (!hasSubAdminPermission(user, 'supportTickets')) {
        showAppToast(
          lang === 'bn' ? 'অনুমতি নেই' : 'Permission Denied',
          lang === 'bn' ? 'সাপোর্ট টিকেট ডেটা এন্ট্রির অনুমতি নেই।' : 'No support ticket entry permission.',
          'amber'
        );
        return;
      }
      if (existing) {
        const metaChanged =
          existing.customerName !== ticket.customerName ||
          existing.customerPhone !== ticket.customerPhone ||
          (existing.customerCode || '') !== (ticket.customerCode || '') ||
          (existing.area || '') !== (ticket.area || '') ||
          existing.category !== ticket.category ||
          existing.priority !== ticket.priority ||
          existing.status !== ticket.status ||
          (existing.assignedStaffId || '') !== (ticket.assignedStaffId || '') ||
          (existing.assignedStaffName || '') !== (ticket.assignedStaffName || '') ||
          (existing.description || '') !== (ticket.description || '') ||
          (existing.resolutionNote || '') !== (ticket.resolutionNote || '') ||
          Boolean(existing.isPublicTrackingEnabled) !== Boolean(ticket.isPublicTrackingEnabled);
        if (metaChanged && !canModifySupportTicket(existing, user, null).allowed) {
          showAppToast(
            lang === 'bn' ? 'এডিটের অনুমতি নেই' : 'Edit Denied',
            lang === 'bn' ? 'সাব-অ্যাডমিন কেবল নিজের তৈরি টিকেট ৩০ মিনিটের মধ্যে পরিবর্তন করতে পারবেন।' : 'Only own tickets within 30 minutes can be modified.',
            'amber'
          );
          return;
        }
      }
    }

    setSupportTickets((prev) => {
      const exists = prev.some((t) => t.id === ticket.id);
      const next = exists ? prev.map((t) => (t.id === ticket.id ? ticket : t)) : [ticket, ...prev];
      try {
        safeStorage.setItem('protyasha_support_tickets', JSON.stringify(next));
      } catch {}
      return next;
    });

    await cloudSet(['support_tickets', String(ticket.id)], ticket).catch((err) => {
      void reportCloudError(err, CloudOperationType.WRITE, `support_tickets/${ticket.id}`);
      showAppToast(
        lang === 'bn' ? 'টিকেট সংরক্ষণ ব্যর্থ হয়েছে' : 'Ticket Save Failed',
        lang === 'bn' ? 'আবার চেষ্টা করুন।' : 'Please try again.',
        'rose'
      );
      throw err;
    });

    if (!existing) {
      void sendFcmNotification(
        `নতুন অভিযোগ টিকেট #${ticket.ticketNumber || ticket.id}`,
        `${ticket.customerName}${ticket.area ? ` (${ticket.area})` : ''} — ${(ticket.description || ticket.category || 'নতুন অভিযোগ').slice(0, 140)}`,
        {
          ticketId: String(ticket.id),
          ticketNumber: String(ticket.ticketNumber || ''),
          link: '/#notifications'
        },
        true
      );
    }

    logAction(
      'Support Ticket Updated',
      'সাপোর্ট টিকেট হালনাগাদ',
      `#${ticket.ticketNumber} • ${ticket.customerName} (${ticket.status})`
    );
    showAppToast(
      existing
        ? (lang === 'bn' ? 'টিকেট সফলভাবে হালনাগাদ হয়েছে' : 'Ticket Updated')
        : (lang === 'bn' ? 'নতুন সাপোর্ট টিকেট তৈরি হয়েছে' : 'Support Ticket Created'),
      `#${ticket.ticketNumber} • ${ticket.customerName}`,
      'emerald'
    );
  };

  const handleDeleteSupportTicket = async (ticketId: string) => {
    const existing = supportTickets.find((t) => t.id === ticketId);
    if (user?.role === 'sub-admin') {
      if (!existing || !canModifySupportTicket(existing, user, null).allowed) {
        showAppToast(
          lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
          lang === 'bn' ? 'অন্যের বা ৩০ মিনিট অতিক্রান্ত টিকেট মোছা যাবে না।' : 'Cannot delete others or expired support tickets.',
          'amber'
        );
        return;
      }
    }
    if (existing) {
      await archiveToRecycleBin({
        entityType: 'support_ticket',
        originalId: existing.id,
        title: `#${existing.ticketNumber} • ${existing.customerName}`,
        subtitle: `${existing.category} • ${existing.customerPhone}`,
        deletedByUser: user,
        recordedBy: existing.createdById || existing.createdByPhone || existing.createdBy,
        created: existing.createdAt ? Date.parse(existing.createdAt) : Date.now(),
        payload: existing as unknown as Record<string, any>
      });
    }
    setSupportTickets((prev) => {
      const next = prev.filter((t) => t.id !== ticketId);
      try {
        safeStorage.setItem('protyasha_support_tickets', JSON.stringify(next));
      } catch {}
      return next;
    });

    await cloudDelete(['support_tickets', String(ticketId)]).catch((err) => {
      void reportCloudError(err, CloudOperationType.DELETE, `support_tickets/${ticketId}`);
      showAppToast(
        lang === 'bn' ? 'টিকেট ডিলিট করতে সমস্যা হয়েছে' : 'Ticket Delete Failed',
        undefined,
        'rose'
      );
    });

    logAction('Deleted Support Ticket', 'সাপোর্ট টিকেট রিসাইকেল বিনে পাঠানো হয়েছে', `টিকেট আইডি: ${ticketId}`);
    showAppToast(
      lang === 'bn' ? 'সাপোর্ট টিকেট রিসাইকেল বিনে পাঠানো হয়েছে' : 'Ticket moved to Recycle Bin',
      existing ? `#${existing.ticketNumber}` : undefined,
      'emerald'
    );
  };

  // Staff Attendance & Leave Handlers (Firestore 'staff_attendance')
  const handleSaveAttendance = async (record: StaffAttendanceRecord): Promise<CloudWriteOutcome | void> => {
    const existing = attendanceRecords.find((r) => r.id === record.id);
    const nowIso = new Date().toISOString();
    const actor = getActorStamp(user);

    if (user?.role === 'sub-admin') {
      if (!hasSubAdminPermission(user, 'staffAttendance')) {
        showAppToast(
          lang === 'bn' ? 'অনুমতি নেই' : 'Permission Denied',
          lang === 'bn' ? 'স্টাফ হাজিরা এন্ট্রির অনুমতি নেই।' : 'No staff attendance entry permission.',
          'amber'
        );
        return;
      }
      if (existing && !canModifyOwnedRecord(existing, user, 'staffAttendance').allowed) {
        showAppToast(
          lang === 'bn' ? 'এডিটের অনুমতি নেই' : 'Edit Denied',
          lang === 'bn' ? 'অন্যের বা ৩০ মিনিট অতিক্রান্ত হাজিরা এডিট করা যাবে না।' : 'Cannot edit others or expired attendance.',
          'amber'
        );
        return;
      }
    }

    const normalizedInput = normalizeAttendanceRecord(record, record.id) || record;
    const recordToSave: StaffAttendanceRecord = sanitizeAttendanceForRules(
      existing
        ? {
            ...normalizedInput,
            recordedBy: existing.recordedBy || normalizedInput.recordedBy || actor || undefined,
            createdAt: existing.createdAt || normalizedInput.createdAt || existing.updatedAt || nowIso
          }
        : {
            ...normalizedInput,
            recordedBy: normalizedInput.recordedBy || actor || undefined,
            createdAt: normalizedInput.createdAt || nowIso
          }
    );

    const prevRecordsSnapshot = attendanceRecordsRef.current;
    setAttendanceRecords((prev) => {
      const exists = prev.some((r) => r.id === recordToSave.id);
      const next = exists ? prev.map((r) => (r.id === recordToSave.id ? recordToSave : r)) : [recordToSave, ...prev];
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(next));
      } catch {}
      return next;
    });

    const sheetCfg = loadLocalAttendanceSheetConfig();
    const sheetActive = isAttendanceSheetSyncActive(sheetCfg);
    const sheetPromise = sheetActive
      ? upsertAttendanceToSheet(recordToSave, sheetCfg).catch(() => ({ ok: false }))
      : Promise.resolve({ ok: false, skipped: true });

    let outcome: CloudWriteOutcome = 'synced';
    try {
      outcome = await cloudSet(['staff_attendance', String(recordToSave.id)], recordToSave, undefined, false, true);
    } catch (err) {
      const sheetRes = await sheetPromise;
      const { isCloudQuotaError } = await loadFirebase().catch(() => ({ isCloudQuotaError: () => false }));
      const isQuota = isCloudQuotaError(err);
      const errCode = String((err as any)?.code || '').toLowerCase();

      if (sheetActive && sheetRes.ok && isQuota) {
        showAppToast(
          lang === 'bn' ? 'হাজিরা গুগল শিটে সেভ হয়েছে' : 'Saved to Google Sheet',
          lang === 'bn'
            ? 'ফায়ারবেসের দৈনিক কোটা শেষ থাকায় হাজিরা গুগল শিটে সফলভাবে সংরক্ষিত হয়েছে।'
            : 'Firebase quota reached — attendance saved directly to Google Sheet.',
          'emerald'
        );
        logAction(
          'Staff Attendance Marked (Sheet)',
          'স্টাফ হাজিরা গুগল শিটে সেভ হয়েছে',
          `${recordToSave.staffName} • ${recordToSave.date} (${recordToSave.status})`
        );
        return 'synced';
      }

      setAttendanceRecords(prevRecordsSnapshot);
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(prevRecordsSnapshot));
      } catch {}
      showAppToast(
        lang === 'bn' ? 'হাজিরা ক্লাউডে সেভ হয়নি' : 'Attendance Cloud Sync Failed',
        isQuota
          ? (lang === 'bn'
              ? 'ফায়ারবেসের দৈনিক ফ্রি রাইট কোটা শেষ হওয়ায় হাজিরা সার্ভারে সেভ হয়নি (তাই অন্য ইউজার দেখতে পাবেন না)। গুগল শিট চালু করুন অথবা কোটা রিসেট হলে আবার দিন।'
              : 'Daily Firestore write quota exceeded — attendance was not saved to cloud.')
          : errCode === 'permission-denied'
            ? (lang === 'bn'
                ? 'সার্ভার পার্মিশন ত্রুটির কারণে হাজিরা সেভ হয়নি।'
                : 'Server permission denied — attendance could not be saved.')
            : (lang === 'bn'
                ? 'ইন্টারনেট বা সার্ভার সমস্যার কারণে হাজিরা ক্লাউডে সেভ হয়নি। পুনরায় চেষ্টা করুন।'
                : 'Network or server error — attendance could not be saved to cloud.'),
        'amber'
      );
      void reportCloudError(err, CloudOperationType.WRITE, `staff_attendance/${recordToSave.id}`);
      throw err;
    }

    logAction(
      'Staff Attendance Marked',
      'স্টাফ হাজিরা আপডেট',
      `${recordToSave.staffName} • ${recordToSave.date} (${recordToSave.status})`
    );
    return outcome;
  };

  const handleSaveBulkAttendance = async (records: StaffAttendanceRecord[]): Promise<CloudWriteOutcome | void> => {
    if (!records.length) return;
    const nowIso = new Date().toISOString();
    const actor = getActorStamp(user);
    const existingMap = new Map(attendanceRecords.map((r) => [r.id, r]));

    let filteredRecords = records;
    if (user?.role === 'sub-admin') {
      if (!hasSubAdminPermission(user, 'staffAttendance')) {
        showAppToast(
          lang === 'bn' ? 'অনুমতি নেই' : 'Permission Denied',
          lang === 'bn' ? 'স্টাফ হাজিরা ও ছুটি এন্ট্রির অনুমতি নেই।' : 'No staff attendance entry permission.',
          'amber'
        );
        return;
      }
      filteredRecords = records.filter((rec) => {
        const existing = existingMap.get(rec.id);
        return !existing || canModifyOwnedRecord(existing, user, 'staffAttendance').allowed;
      });
      if (filteredRecords.length === 0) {
        showAppToast(
          lang === 'bn' ? 'এডিটের অনুমতি নেই' : 'Edit Denied',
          lang === 'bn' ? 'নির্বাচিত তারিখে অন্যের বা ৩০ মিনিট অতিক্রান্ত রেকর্ড থাকায় আপডেট হয়নি।' : 'Existing records belong to others or passed 30-min window.',
          'amber'
        );
        return;
      }
    }

    const stampedRecords = filteredRecords.map((rec) => {
      const normalizedRec = normalizeAttendanceRecord(rec, rec.id) || rec;
      const existing = existingMap.get(normalizedRec.id);
      return sanitizeAttendanceForRules(
        existing
          ? {
              ...normalizedRec,
              recordedBy: existing.recordedBy || normalizedRec.recordedBy || actor || undefined,
              createdAt: existing.createdAt || normalizedRec.createdAt || existing.updatedAt || nowIso
            }
          : {
              ...normalizedRec,
              recordedBy: normalizedRec.recordedBy || actor || undefined,
              createdAt: normalizedRec.createdAt || nowIso
            }
      );
    });

    const prevRecordsSnapshot = attendanceRecordsRef.current;
    setAttendanceRecords((prev) => {
      const map = new Map(prev.map((r) => [r.id, r]));
      stampedRecords.forEach((r) => map.set(r.id, r));
      const next = Array.from(map.values());
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(next));
      } catch {}
      return next;
    });

    const bulkSheetCfg = loadLocalAttendanceSheetConfig();
    const bulkSheetActive = isAttendanceSheetSyncActive(bulkSheetCfg);
    const bulkSheetPromise = bulkSheetActive
      ? bulkUpsertAttendanceToSheet(stampedRecords, bulkSheetCfg).catch(() => ({ ok: false }))
      : Promise.resolve({ ok: false, skipped: true });

    let outcomes: CloudWriteOutcome[] = [];
    try {
      outcomes = await Promise.all(
        stampedRecords.map((rec) =>
          cloudSet(['staff_attendance', String(rec.id)], rec, undefined, false, true)
        )
      );
    } catch (err) {
      const sheetRes = await bulkSheetPromise;
      const { isCloudQuotaError } = await loadFirebase().catch(() => ({ isCloudQuotaError: () => false }));
      const isQuota = isCloudQuotaError(err);

      if (bulkSheetActive && sheetRes.ok && isQuota) {
        showAppToast(
          lang === 'bn' ? 'হাজিরা গুগল শিটে সেভ হয়েছে' : 'Saved to Google Sheet',
          lang === 'bn'
            ? `ফায়ারবেস কোটা শেষ থাকায় ${stampedRecords.length}টি হাজিরা গুগল শিটে সফলভাবে সংরক্ষিত হয়েছে।`
            : `Firebase quota reached — ${stampedRecords.length} records saved to Google Sheet.`,
          'emerald'
        );
        logAction(
          'Bulk Attendance Updated (Sheet)',
          'স্টাফ হাজিরা/ছুটি গুগল শিটে সেভ',
          `${stampedRecords.length}টি এন্ট্রি শিটে আপডেট করা হয়েছে`
        );
        return 'synced';
      }

      setAttendanceRecords(prevRecordsSnapshot);
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(prevRecordsSnapshot));
      } catch {}
      showAppToast(
        lang === 'bn' ? 'হাজিরা ক্লাউডে সেভ হয়নি' : 'Attendance Cloud Sync Failed',
        isQuota
          ? (lang === 'bn'
              ? 'ফায়ারবেসের দৈনিক ফ্রি রাইট কোটা শেষ হওয়ায় হাজিরা সার্ভারে সেভ হয়নি।'
              : 'Daily Firestore write quota exceeded — attendance was not synced to cloud.')
          : (lang === 'bn'
              ? 'সার্ভার সমস্যার কারণে হাজিরা ক্লাউডে সেভ হয়নি। পুনরায় চেষ্টা করুন।'
              : 'Could not save attendance to cloud. Please retry.'),
        'amber'
      );
      void reportCloudError(err, CloudOperationType.WRITE, 'staff_attendance/bulk');
      throw err;
    }

    logAction(
      'Bulk Attendance Updated',
      'স্টাফ হাজিরা/ছুটি সংরক্ষণ',
      `${stampedRecords.length}টি এন্ট্রি আপডেট করা হয়েছে`
    );
    return outcomes.includes('queued') ? 'queued' : 'synced';
  };

  const handleDeleteAttendance = async (recordId: string) => {
    const existing = attendanceRecords.find((r) => r.id === recordId);
    if (user?.role !== 'admin') {
      if (!existing) {
        return;
      }
      if (user?.role === 'sub-admin') {
        if (!canModifyOwnedRecord(existing, user, 'staffAttendance').allowed) {
          showAppToast(
            lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
            lang === 'bn' ? 'অন্যের বা ৩০ মিনিট অতিক্রান্ত হাজিরা মোছা যাবে না।' : 'Cannot delete others or expired attendance.',
            'amber'
          );
          throw new Error('Permission denied');
        }
      } else {
        // Regular logged-in staff or dedicated staff PIN session: allow clearing own today's record within 5 minutes
        const nowDate = new Date();
        const todayIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
        const activeStaffList = deduplicateStaffAccounts(staffAccounts.filter(isActualStaffAccount), staffLinks);
        let ownStaff = findMatchedStaffForUser(user, activeStaffList, staffLinks);
        if (!ownStaff) {
          try {
            const rawSession = sessionStorage.getItem('protyasha_support_staff_session');
            if (rawSession) {
              const sess = JSON.parse(rawSession) as { staffId?: string; phone?: string; name?: string };
              ownStaff = resolveStaffForLoginUser(
                { id: sess.staffId, phone: sess.phone, name: sess.name },
                activeStaffList,
                staffLinks
              );
            }
          } catch {}
        }
        const resolver = buildAttendanceResolver(activeStaffList, staffAccounts, staffLinks, loginUsers);
        const isOwnRecord = Boolean(ownStaff && resolver.doesRecordBelongToStaff(existing, ownStaff));
        const lockState = getStaffAttendanceLockState(existing, false, Date.now());
        if (!isOwnRecord || existing.date !== todayIso || lockState.locked) {
          showAppToast(
            lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
            lang === 'bn'
              ? 'শুধুমাত্র নিজের আজকের হাজিরা ৫ মিনিটের মধ্যে পরিবর্তন বা মুছতে পারবেন।'
              : 'You can only undo your own today’s attendance within 5 minutes.',
            'amber'
          );
          throw new Error('Permission denied');
        }
      }
    }

    if (existing) {
      await archiveToRecycleBin({
        entityType: 'attendance',
        originalId: existing.id,
        title: `${existing.staffName} (${existing.date})`,
        subtitle: `হাজিরা স্ট্যাটাস: ${existing.status}${existing.note ? ` • ${existing.note}` : ''}`,
        deletedByUser: user,
        recordedBy: existing.recordedBy,
        created: existing.createdAt ? Date.parse(existing.createdAt) : Date.now(),
        payload: existing as unknown as Record<string, any>
      });
    }

    const prevRecordsSnapshot = attendanceRecordsRef.current;
    setAttendanceRecords((prev) => {
      const next = prev.filter((r) => r.id !== recordId);
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(next));
      } catch {}
      return next;
    });

    const delSheetCfg = loadLocalAttendanceSheetConfig();
    const delSheetActive = isAttendanceSheetSyncActive(delSheetCfg);
    const delSheetPromise = delSheetActive
      ? deleteAttendanceInSheet(String(recordId), delSheetCfg).catch(() => ({ ok: false }))
      : Promise.resolve({ ok: false, skipped: true });

    try {
      await cloudDelete(['staff_attendance', String(recordId)], false, true);
    } catch (err) {
      const sheetRes = await delSheetPromise;
      const { isCloudQuotaError } = await loadFirebase().catch(() => ({ isCloudQuotaError: () => false }));
      if (delSheetActive && sheetRes.ok && isCloudQuotaError(err)) {
        logAction('Deleted Attendance Record (Sheet)', 'হাজিরা/ছুটি গুগল শিট থেকে মুছে ফেলা হয়েছে', `আইডি: ${recordId}`);
        return;
      }
      setAttendanceRecords(prevRecordsSnapshot);
      try {
        safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(prevRecordsSnapshot));
      } catch {}
      void reportCloudError(err, CloudOperationType.DELETE, `staff_attendance/${recordId}`);
      throw err;
    }

    logAction('Deleted Attendance Record', 'হাজিরা/ছুটি রেকর্ড রিসাইকেল বিনে পাঠানো হয়েছে', `আইডি: ${recordId}`);
  };

  // In-App Popup Notice & User Consent Handlers
  const pendingUserPopupNotices = useMemo(() => {
    if (!user || isLoginOpen || user.role === 'admin') return [];
    const uPhone = normalizePhoneNumber(user.phone);
    const uName = (user.name || '').trim().toLowerCase();
    const isMatchedStaffUser =
      user.role === 'sub-admin' ||
      user.role === 'staff' ||
      staffAccounts.some((s) => {
        if (s.isActive === false) return false;
        if (user.id && s.id === user.id) return true;
        if (uPhone.length >= 6 && normalizePhoneNumber(s.phone) === uPhone) return true;
        if (uName && (s.name || '').trim().toLowerCase() === uName) return true;
        return false;
      });

    return popupNotices.filter((n) => {
      if (!n.isActive) return false;
      if (acknowledgedPopupIds.includes(n.id)) return false;
      if (n.audience === 'all') return true;
      if (n.audience === 'users') return user.role === 'user' || user.role === 'sub-admin';
      if (n.audience === 'staff') return isMatchedStaffUser;
      return false;
    });
  }, [user, isLoginOpen, popupNotices, acknowledgedPopupIds, staffAccounts]);

  const handleSavePopupNotice = async (notice: PopupNotice, alsoSendToNotifCenter?: boolean) => {
    const cleanId =
      String(notice.id || `popup_${Date.now()}`)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 128) || `popup_${Date.now()}`;
    const { imageUrl: rawImageUrl, ...restNotice } = notice;
    const cleanImageUrl = typeof rawImageUrl === 'string' ? rawImageUrl.trim().slice(0, 880000) : '';
    const cleanNotice: PopupNotice = {
      ...restNotice,
      id: cleanId,
      title: String(notice.title || '').trim().slice(0, 200),
      message: String(notice.message || '').trim().slice(0, 3000),
      consentLabel: String(notice.consentLabel || 'আমি এই নোটিশটি সম্পূর্ণ পড়েছি এবং এতে সম্মতি জানাচ্ছি।').trim().slice(0, 300),
      requiresConsent: notice.requiresConsent !== false,
      isActive: notice.isActive !== false,
      ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
      createdBy: String(notice.createdBy || user?.name || 'Admin').slice(0, 128),
      createdAt: notice.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setPopupNotices((prev) => {
      const exists = prev.some((n) => n.id === cleanNotice.id);
      const next = exists
        ? prev.map((n) => (n.id === cleanNotice.id ? cleanNotice : n))
        : [cleanNotice, ...prev];
      try {
        safeStorage.setItem('protyasha_popup_notices', JSON.stringify(next));
      } catch {}
      return next;
    });

    await cloudSet(['popup_notices', cleanId], cleanNotice).catch((err) => {
      void reportCloudError(err, CloudOperationType.WRITE, `popup_notices/${cleanId}`);
      showAppToast(
        lang === 'bn' ? 'পপ-আপ নোটিশ সংরক্ষণ ব্যর্থ হয়েছে' : 'Popup Notice Save Failed',
        undefined,
        'rose'
      );
      throw err;
    });

    seenPopupNoticeIdsRef.current?.add(cleanNotice.id);

    if (alsoSendToNotifCenter) {
      const now = new Date();
      const monthsBnMap: Record<string, string> = {
        Jan: 'জানুয়ারি', Feb: 'ফেব্রুয়ারি', Mar: 'মার্চ', Apr: 'এপ্রিল', May: 'মে', Jun: 'জুন',
        Jul: 'জুলাই', Aug: 'আগস্ট', Sep: 'সেপ্টেম্বর', Oct: 'অক্টোবর', Nov: 'নভেম্বর', Dec: 'ডিসেম্বর'
      };
      const monthEn = now.toLocaleString('en-US', { month: 'short' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      handleSendNotification({
        titleBn: cleanNotice.title,
        titleEn: cleanNotice.title,
        bodyBn: cleanNotice.message,
        bodyEn: cleanNotice.message,
        timeBn: `${now.getDate()} ${monthsBnMap[monthEn] || monthEn}, ${timeStr}`,
        timeEn: `${monthEn} ${now.getDate()}, ${timeStr}`,
        type: cleanNotice.priority === 'urgent' ? 'alert' : 'info',
        image: cleanNotice.imageUrl
      });
    } else if (cleanNotice.isActive && !popupNotices.some((n) => n.id === cleanNotice.id)) {
      void sendFcmNotification(
        cleanNotice.title || 'জরুরি নোটিশ',
        cleanNotice.message || 'নতুন নোটিশ প্রকাশিত হয়েছে',
        {
          popupId: cleanNotice.id,
          priority: cleanNotice.priority || 'important',
          link: '/#notifications'
        },
        true,
        cleanNotice.imageUrl
      );
    }

    logAction('Popup Notice Published', 'পপ-আপ নোটিশ প্রকাশ', cleanNotice.title);
    showAppToast(
      lang === 'bn' ? 'পপ-আপ নোটিশ সফলভাবে সংরক্ষিত হয়েছে' : 'Popup Notice Saved',
      cleanNotice.title,
      'emerald'
    );
  };

  const handleTogglePopupNoticeActive = async (notice: PopupNotice) => {
    const updated: PopupNotice = {
      ...notice,
      isActive: !notice.isActive,
      updatedAt: new Date().toISOString()
    };
    setPopupNotices((prev) => {
      const next = prev.map((n) => (n.id === updated.id ? updated : n));
      try {
        safeStorage.setItem('protyasha_popup_notices', JSON.stringify(next));
      } catch {}
      return next;
    });
    await cloudSet(['popup_notices', updated.id], updated).catch((err) => {
      void reportCloudError(err, CloudOperationType.WRITE, `popup_notices/${updated.id}`);
      showAppToast(
        lang === 'bn' ? 'নোটিশ স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে' : 'Notice Update Failed',
        undefined,
        'rose'
      );
    });
    logAction(
      'Popup Notice Toggled',
      updated.isActive ? 'পপ-আপ নোটিশ সক্রিয়' : 'পপ-আপ নোটিশ বিরতি',
      updated.title
    );
    showAppToast(
      updated.isActive
        ? (lang === 'bn' ? 'নোটিশটি সক্রিয় করা হয়েছে' : 'Notice Activated')
        : (lang === 'bn' ? 'নোটিশটি বিরতি দেওয়া হয়েছে' : 'Notice Paused'),
      updated.title,
      'emerald'
    );
  };

  const handleDeletePopupNotice = async (noticeId: string) => {
    const existing = popupNotices.find((n) => n.id === noticeId);
    if (existing) {
      await archiveToRecycleBin({
        entityType: 'popup_notice',
        originalId: existing.id,
        title: existing.title,
        subtitle: existing.message.slice(0, 140),
        deletedByUser: user,
        created: existing.createdAt ? Date.parse(existing.createdAt) : Date.now(),
        payload: existing as unknown as Record<string, any>
      });
    }
    setPopupNotices((prev) => {
      const next = prev.filter((n) => n.id !== noticeId);
      try {
        safeStorage.setItem('protyasha_popup_notices', JSON.stringify(next));
      } catch {}
      return next;
    });
    await cloudDelete(['popup_notices', noticeId]).catch((err) => {
      void reportCloudError(err, CloudOperationType.DELETE, `popup_notices/${noticeId}`);
      showAppToast(
        lang === 'bn' ? 'পপ-আপ নোটিশ ডিলিট করতে সমস্যা হয়েছে' : 'Notice Delete Failed',
        undefined,
        'rose'
      );
    });
    logAction('Deleted Popup Notice', 'পপ-আপ নোটিশ রিসাইকেল বিনে পাঠানো হয়েছে', `ID: ${noticeId}`);
    showAppToast(
      lang === 'bn' ? 'পপ-আপ নোটিশ রিসাইকেল বিনে পাঠানো হয়েছে' : 'Notice moved to Recycle Bin',
      existing?.title,
      'emerald'
    );
  };

  const handleAcknowledgePopupNotice = async (notice: PopupNotice) => {
    if (previewPopupNotice) {
      setPreviewPopupNotice(null);
      return;
    }
    setIsSubmittingPopupAck(true);
    try {
      const ackId = popupAckUserKey;
      const nowIso = new Date().toISOString();
      const { getDeviceLabel } = await loadDeviceSession();
      const ackPayload: PopupNoticeAcknowledgement = {
        id: ackId,
        noticeId: notice.id,
        userKey: ackId,
        userName: String(user?.name || (lang === 'bn' ? 'অতিথি / ভিজিটর' : 'Visitor')).slice(0, 150),
        userPhone: String(user?.phone || '').slice(0, 32),
        userRole: String(user?.role || 'visitor').slice(0, 32),
        consentText: String(notice.consentLabel || 'সম্মতি দেওয়া হয়েছে').slice(0, 300),
        deviceLabel: String(getDeviceLabel() || '').slice(0, 150),
        acknowledgedAt: nowIso
      };

      const storageKey = `protyasha_popup_acks_${ackId}`;
      setAcknowledgedPopupIds((prev) => {
        const next = Array.from(new Set([...prev, notice.id]));
        try {
          safeStorage.setItem(storageKey, JSON.stringify(next));
        } catch {}
        return next;
      });

      await cloudSet(
        ['popup_notices', notice.id, 'acknowledgements', ackId],
        ackPayload
      ).catch((err) => {
        void reportCloudError(err, CloudOperationType.WRITE, `popup_notices/${notice.id}/acknowledgements/${ackId}`);
      });

      sounds.playSuccess();
      showAppToast(
        lang === 'bn' ? 'সম্মতি নিশ্চিত হয়েছে' : 'Consent Confirmed',
        notice.title,
        'emerald',
        3500
      );
    } finally {
      setIsSubmittingPopupAck(false);
    }
  };

  const handlePublishQuickPopupFromNotifModal = async (data: {
    title: string;
    message: string;
    priority: 'info' | 'important' | 'urgent' | 'policy';
    imageUrl?: string;
  }) => {
    const nowIso = new Date().toISOString();
    const newNotice: PopupNotice = {
      id: `popup_${Date.now()}`,
      title: data.title,
      message: data.message,
      priority: data.priority,
      audience: 'all',
      consentLabel: 'আমি এই নোটিশটি সম্পূর্ণ পড়েছি এবং এতে সম্মতি জানাচ্ছি।',
      requiresConsent: true,
      isActive: true,
      ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
      createdBy: user?.name || 'Admin',
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await handleSavePopupNotice(newNotice, false);
  };

  const handleDeleteStaffTransaction = (staffId: string, txId: string) => {
    const currentList = staffAccountsRef.current;
    const targetStaff = currentList.find(s => String(s.id) === String(staffId));
    if (!targetStaff) return;
    const targetTx = (targetStaff.transactions || []).find(t => {
      const tid = String(t.id || '').trim();
      const tIdArg = String(txId || '').trim();
      return (tid && tIdArg && tid === tIdArg) || (!tid && String(t.created) === tIdArg);
    });
    if (user?.role !== 'admin') {
      if (!targetTx || !canModifyOwnedRecord(targetTx, user, 'staffManager').allowed) {
        showAppToast(
          lang === 'bn' ? 'মোছার অনুমতি নেই' : 'Delete Denied',
          lang === 'bn' ? 'অন্যের এন্ট্রি বা ৩০ মিনিট অতিক্রান্ত লেনদেন মোছা যাবে না।' : 'Cannot delete others or expired transactions.',
          'amber'
        );
        return;
      }
    }

    if (targetTx) {
      void archiveToRecycleBin({
        entityType: 'staff_tx',
        originalId: String(targetTx.id || txId),
        title: `${targetStaff.name} • ${targetTx.type === 'due' ? 'কোম্পানি পাওনা' : 'কালেকশন জমা'}`,
        subtitle: `${targetTx.date || ''} • ${targetTx.customerName || targetTx.note || ''}`,
        amount: Number(targetTx.amount) || 0,
        deletedByUser: user,
        recordedBy: targetTx.recordedBy,
        created: Number(targetTx.created) || Date.now(),
        payload: {
          staffId: targetStaff.id,
          staffName: targetStaff.name,
          staffPhone: targetStaff.phone,
          staffRole: targetStaff.role,
          transaction: targetTx
        }
      });
    }

    const txs = targetStaff.transactions || [];
    const updatedTxs = txs.filter(t => {
      const tid = String(t.id || '').trim();
      const targetId = String(txId || '').trim();
      if (tid && targetId && tid === targetId) return false;
      if (!tid && String(t.created) === targetId) return false;
      return true;
    });
    const newTotalDue = updatedTxs.filter(t => t.type === 'due').reduce((sum, t) => sum + (t.amount || 0), 0);
    const newTotalCollected = updatedTxs.filter(t => t.type === 'collection').reduce((sum, t) => sum + (t.amount || 0), 0);
    const newRemaining = newTotalDue - newTotalCollected;
    const sanitizedUpdatedStaff = sanitizeStaffForFirestore({
      ...targetStaff,
      phone: targetStaff.phone || '',
      totalDue: newTotalDue,
      totalCollected: newTotalCollected,
      remainingDue: newRemaining,
      transactions: updatedTxs,
      updatedAt: new Date().toISOString()
    });

    const nextList = currentList.map(staff =>
      String(staff.id) === String(staffId) ? sanitizedUpdatedStaff : staff
    );

    setStaffAccounts(nextList);
    broadcastStaffAccounts(nextList);
    void deleteStaffTxInSheet(sanitizedUpdatedStaff.id, txId, sanitizedUpdatedStaff).catch(() => {});

    cloudSet(['staff', String(sanitizedUpdatedStaff.id)], sanitizedUpdatedStaff, undefined, true)
      .then(() => {
        showAppToast(
          lang === 'bn' ? 'স্টাফ লেনদেন রিসাইকেল বিনে পাঠানো হয়েছে' : 'Staff transaction moved to Recycle Bin',
          targetStaff.name,
          'emerald'
        );
      })
      .catch((err) => {
        void reportCloudError(err, CloudOperationType.WRITE, `staff/${sanitizedUpdatedStaff.id}`);
        showAppToast(
          lang === 'bn' ? 'স্টাফ লেনদেন মুছতে সমস্যা হয়েছে' : 'Failed to delete staff transaction',
          undefined,
          'rose'
        );
      });
  };

  const handleExitPublicTracker = () => {
    if (isPublicPreviewOverlayRef.current && window.history.state?.appOverlay) {
      window.history.back();
      return;
    }
    isPublicPreviewOverlayRef.current = false;
    clearTrackFromCurrentUrl();
    setPublicTrackTicketId(null);
  };

  if (publicTrackTicketId) {
    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 p-6">
            <div className="w-10 h-10 rounded-full border-4 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">ট্র্যাকিং তথ্য লোড হচ্ছে...</p>
          </div>
        }
      >
        <PublicTicketTracker
          ticketId={publicTrackTicketId}
          lang={lang}
          onExitToApp={handleExitPublicTracker}
        />
      </React.Suspense>
    );
  }

  if (isBlockedByFirewall) {
    return (
      <div className="min-h-screen app-theme-shell bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="max-w-sm w-full p-6 rounded-3xl bg-slate-900 border border-rose-800/70 shadow-2xl space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-rose-600/20 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-9 h-9" />
          </div>
          <h1 className="text-lg font-black text-white">
            {lang === 'bn' ? 'নিরাপত্তার কারণে অ্যাক্সেস বন্ধ' : 'Access Restricted by Security Firewall'}
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {lang === 'bn'
              ? 'আপনার আইপি (IP) অথবা ডিভাইসটি সন্দেহজনক কার্যক্রমের কারণে অ্যাডমিন ফায়ারওয়াল দ্বারা ব্লক করা হয়েছে। সাহায্যের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন (01777877207)।'
              : 'Your IP address or device has been blocked by the Admin Security Firewall due to suspicious activity.'}
          </p>
          {clientDeviceAndIp.ip && (
            <div className="px-3 py-1.5 rounded-xl bg-slate-800 text-[11px] font-mono text-rose-300 inline-block">
              IP: {clientDeviceAndIp.ip}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (systemLock.isLocked && user?.role !== 'admin') {
    if (isAdminUnlockLoginOpen) {
      return (
        <div className="min-h-screen bg-white dark:bg-slate-900 app-theme-shell relative">
          <div className="fixed top-3 left-3 z-[250]">
            <button
              type="button"
              onClick={() => closeOverlayViaBack(() => setIsAdminUnlockLoginOpen(false))}
              className="px-3.5 py-2 rounded-xl bg-slate-900/90 dark:bg-slate-800 text-white text-xs font-bold shadow-lg border border-white/15 flex items-center gap-1.5 hover:bg-slate-800 active:scale-95 transition-all"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {lang === 'bn' ? 'বিজ্ঞপ্তিতে ফিরে যান' : 'Back to Notice'}
            </button>
          </div>
          <React.Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-white dark:bg-slate-900">
                <div className="w-9 h-9 rounded-full border-4 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
              </div>
            }
          >
            <LoginView
              lang={lang}
              footerConfig={footerConfig}
              banners={banners}
              adminAvatar={adminAvatar}
              loginThemeConfig={loginThemeConfig}
              initialPageMode="login"
              sessionNotice={
                lang === 'bn'
                  ? 'অ্যাপ সাময়িকভাবে লক অবস্থায় আছে। শুধুমাত্র অ্যাডমিন প্রবেশ করে আনলক করতে পারবেন।'
                  : 'System is currently locked. Only Admin can sign in to manage or unlock.'
              }
              isVisitorModeEnabled={false}
              onClearSessionNotice={() => {}}
              onLanguageChange={setLang}
              onSubViewChange={(isSubView) => {
                isLoginSubViewActiveRef.current = isSubView;
              }}
              onLoginSuccess={(loggedInUser) => {
                handleLoginSuccess(loggedInUser);
                setIsAdminUnlockLoginOpen(false);
                if (loggedInUser.role !== 'admin') {
                  showAppToast(
                    lang === 'bn' ? 'অ্যাপ লক চালু আছে' : 'System Lock Active',
                    lang === 'bn'
                      ? 'শুধুমাত্র অ্যাডমিন অ্যাকাউন্ট দিয়ে লক থাকা অবস্থায় প্রবেশ ও আনলক করা যাবে।'
                      : 'Only an Admin account can sign in while System Lock is active.',
                    'amber'
                  );
                }
              }}
              onClose={() => closeOverlayViaBack(() => setIsAdminUnlockLoginOpen(false))}
            />
          </React.Suspense>
        </div>
      );
    }

    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-slate-950">
            <div className="w-9 h-9 rounded-full border-4 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
          </div>
        }
      >
        <SystemLockPopup
          config={systemLock}
          lang={lang}
          previewMode={false}
          onAdminLoginClick={() => {
            setIsAdminUnlockLoginOpen(true);
            pushHistoryStep();
          }}
        />
      </React.Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-white dark:bg-slate-900 app-theme-shell flex flex-col w-full selection:bg-rose-500 selection:text-white">
      {/* Admin Floating Indicator when Global App Lock is Active */}
      {systemLock.isLocked && user?.role === 'admin' && !isLoginOpen && (
        <div className="sticky top-0 z-[85] w-full bg-gradient-to-r from-rose-700 via-red-600 to-rose-700 text-white px-3 py-1.5 shadow-md flex items-center justify-between gap-2 text-[11px] font-bold">
          <div className="flex items-center gap-1.5 truncate">
            <Lock className="w-3.5 h-3.5 shrink-0 animate-pulse" />
            <span className="truncate">
              {lang === 'bn'
                ? 'সতর্কতা: পুরো অ্যাপ লক চালু আছে (সাধারণ ইউজার পপ-আপ দেখছে)'
                : 'Alert: Global App Lock is ACTIVE for all non-admin users'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsServiceManagerOpen(true);
              pushHistoryStep();
            }}
            className="shrink-0 px-2.5 py-0.5 rounded-lg bg-white text-rose-700 font-black text-[10px] hover:bg-rose-50 active:scale-95 transition-all"
          >
            {lang === 'bn' ? 'ম্যানেজ / খুলুন' : 'Manage / Unlock'}
          </button>
        </div>
      )}

      {/* Offline / Pending Sync / Reconnected Status Strip */}
      {(!isDeviceOnline || pendingOfflineCount > 0 || justReconnectedStrip) && (
        <div
          className={`sticky top-0 z-[84] w-full px-3 py-1.5 shadow-sm flex items-center justify-between gap-2 text-[11px] font-bold transition-colors ${
            !isDeviceOnline
              ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white'
              : pendingOfflineCount > 0
                ? 'bg-gradient-to-r from-sky-600 via-teal-600 to-emerald-600 text-white'
                : 'bg-gradient-to-r from-emerald-600 via-green-600 to-teal-600 text-white'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {!isDeviceOnline ? (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            ) : pendingOfflineCount > 0 ? (
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isManualSyncingQueue ? 'animate-spin' : ''}`} />
            ) : (
              <Wifi className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">
              {!isDeviceOnline
                ? lang === 'bn'
                  ? `অফলাইন মোড • অ্যাপ কাজ করছে ও ডেটা নিরাপদ আছে${pendingOfflineCount > 0 ? ` (${pendingOfflineCount} টি অপেক্ষমাণ)` : ''}`
                  : `Offline mode • App works & saves locally${pendingOfflineCount > 0 ? ` (${pendingOfflineCount} pending)` : ''}`
                : pendingOfflineCount > 0
                  ? isManualSyncingQueue
                    ? lang === 'bn'
                      ? `সিঙ্ক হচ্ছে • ${pendingOfflineCount} টি ডেটা সার্ভারে সেভ হচ্ছে...`
                      : `Syncing • Uploading ${pendingOfflineCount} pending entries...`
                    : pendingSyncStalled
                      ? lang === 'bn'
                        ? `${pendingOfflineCount} টি পুরোনো ডেটা সিঙ্ক হয়নি — আবার চেষ্টা বা বাদ দিন`
                        : `${pendingOfflineCount} pending entries couldn't sync — retry or clear`
                      : lang === 'bn'
                        ? `নেটওয়ার্ক ফিরেছে • ${pendingOfflineCount} টি ডেটা সার্ভারে সেভ হচ্ছে...`
                        : `Online • Syncing ${pendingOfflineCount} pending entries...`
                  : lang === 'bn'
                    ? 'অনলাইন হয়েছে • পুরো অ্যাপ এখন সার্ভারের সাথে সিঙ্ক!'
                    : 'Online • Whole app is synced with server!'}
            </span>
          </div>
          {!isDeviceOnline ? (
            <button
              type="button"
              disabled={isProbingReconnect}
              onClick={() => { void handleRetryReconnectNow(); }}
              className="shrink-0 px-2.5 py-0.5 rounded-lg bg-white text-amber-700 font-black text-[10px] hover:bg-amber-50 active:scale-95 transition-all disabled:opacity-60 flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${isProbingReconnect ? 'animate-spin' : ''}`} />
              <span>{lang === 'bn' ? 'আবার চেষ্টা' : 'Retry'}</span>
            </button>
          ) : pendingOfflineCount > 0 ? (
            <div className="shrink-0 flex items-center gap-1.5">
              <button
                type="button"
                disabled={isManualSyncingQueue}
                onClick={() => {
                  setIsManualSyncingQueue(true);
                  void loadFirebase()
                    .then(async (m) => {
                      await m.ensureFirestoreNetworkEnabled(true);
                      const res = await m.flushOfflineSyncQueue();
                      setPendingOfflineCount(res.remainingCount);
                      if (res.remainingCount === 0) {
                        setPendingSyncStalled(false);
                        sounds.playSuccess();
                        showAppToast(
                          lang === 'bn' ? 'সব ডেটা সিঙ্ক সম্পন্ন!' : 'All Entries Synced!',
                          lang === 'bn'
                            ? 'অপেক্ষমাণ সব ডেটা সার্ভারে সফলভাবে আপলোড হয়েছে।'
                            : 'All pending entries have been synced.',
                          'emerald',
                          3500
                        );
                      } else {
                        setPendingSyncStalled(true);
                        showAppToast(
                          lang === 'bn' ? 'সিঙ্ক এখনও সম্পন্ন হয়নি' : 'Sync Incomplete',
                          res.hadQuotaError
                            ? lang === 'bn'
                              ? 'সার্ভারের দৈনিক কোটা পূর্ণ হয়েছে — পরে আবার চেষ্টা করুন বা তালিকা বাদ দিন।'
                              : 'Daily server quota reached — retry later or clear pending list.'
                            : lang === 'bn'
                              ? `${res.remainingCount} টি ডেটা সার্ভারে পাঠানো যায়নি। আবার চেষ্টা করুন অথবা বাদ দিন।`
                              : `${res.remainingCount} entries could not be uploaded. Retry or clear them.`,
                          'amber',
                          4500
                        );
                      }
                    })
                    .catch(() => setPendingSyncStalled(true))
                    .finally(() => setIsManualSyncingQueue(false));
                }}
                className="px-2.5 py-0.5 rounded-lg bg-white text-teal-700 font-black text-[10px] hover:bg-teal-50 active:scale-95 transition-all disabled:opacity-60"
              >
                {isManualSyncingQueue
                  ? (lang === 'bn' ? 'সিঙ্ক...' : 'Sync...')
                  : (lang === 'bn' ? 'এখনই সিঙ্ক' : 'Sync Now')}
              </button>
              <button
                type="button"
                disabled={isManualSyncingQueue}
                title={lang === 'bn' ? 'আটকে থাকা তালিকা বাদ দিন' : 'Clear stuck queue'}
                onClick={() => {
                  clearOfflineSyncQueue();
                  setPendingOfflineCount(0);
                  setPendingSyncStalled(false);
                  showAppToast(
                    lang === 'bn' ? 'অপেক্ষমাণ তালিকা পরিষ্কার করা হয়েছে' : 'Pending Queue Cleared',
                    lang === 'bn'
                      ? 'পুরোনো আটকে থাকা সিঙ্ক তালিকা সরানো হয়েছে।'
                      : 'Stuck offline queue entries were cleared.',
                    'emerald',
                    3500
                  );
                }}
                className="px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-white font-black text-[10px] active:scale-95 transition-all flex items-center gap-0.5 disabled:opacity-50"
              >
                <Trash2 className="w-3 h-3" />
                <span>{lang === 'bn' ? 'বাদ দিন' : 'Clear'}</span>
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Full Screen Responsive App Container for Mobile Native App & Desktop PC Full-Screen */}
      <div className={`relative w-full bg-white dark:bg-slate-900 app-theme-shell min-h-screen flex flex-col transition-all ${activePortal ? 'has-active-portal' : ''}`}>
        
        {/* PIN Reset Dedicated Full Page (NOT POPUP) */}
        {isPinResetOpen ? (
          <React.Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
                <div className="w-9 h-9 rounded-full border-4 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
              </div>
            }
          >
            <PinResetPage
              lang={lang}
              initialPhone={pinResetInitialPhone}
              onBack={() => closeOverlayViaBack(() => setIsPinResetOpen(false))}
              onResetComplete={(resetPhone, msgBn, msgEn) => {
                safeStorage.setItem('protyasha_last_phone', resetPhone);
                setPinResetInitialPhone(resetPhone);
                setLoginSuccessNotice(lang === 'bn' ? msgBn : msgEn);
                closeOverlayViaBack(() => setIsPinResetOpen(false));
              }}
            />
          </React.Suspense>
        ) : isLoginOpen ? (
          <React.Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-white dark:bg-slate-900">
                <div className="w-9 h-9 rounded-full border-4 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
              </div>
            }
          >
            <LoginView
              lang={lang}
              footerConfig={footerConfig}
              banners={banners}
              adminAvatar={adminAvatar}
              loginThemeConfig={loginThemeConfig}
              sessionNotice={sessionNotice}
              externalSuccessMsg={loginSuccessNotice}
              onClearExternalSuccessMsg={() => setLoginSuccessNotice('')}
              isVisitorModeEnabled={isVisitorModeEnabled}
              visitorDisabledTitle={serviceStatuses.visitorMode?.title}
              visitorDisabledMessage={serviceStatuses.visitorMode?.customMessage}
              onClearSessionNotice={() => setSessionNotice('')}
              onLanguageChange={setLang}
              onLoginSuccess={handleLoginSuccess}
              onSubViewChange={(isSubView) => {
                isLoginSubViewActiveRef.current = isSubView;
              }}
              onOpenPinReset={(currentPhone) => {
                setPinResetInitialPhone(currentPhone);
                setLoginSuccessNotice('');
                setIsPinResetOpen(true);
                pushHistoryStep();
              }}
              onClose={() => {
                // Only allow closing login modal if user already has an active session
                if (isLoggedInSession(user)) {
                  sessionStorage.setItem('protyasha_session_active', 'true');
                  closeOverlayViaBack(() => setIsLoginOpen(false));
                }
              }}
            />
          </React.Suspense>
        ) : selectedTransaction ? (
          /* CARD TAP OPENS NEW PAGE (NOT POPUP) */
          <React.Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-white dark:bg-slate-900">
                <div className="w-9 h-9 rounded-full border-4 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
              </div>
            }
          >
            <TransactionDetailPage
              transaction={selectedTransaction}
              lang={lang}
              user={user}
              onBack={() => closeOverlayViaBack(() => setSelectedTransaction(null))}
              onEdit={handleStartEdit}
              onDelete={handleDeleteTransaction}
              onPermanentDelete={handlePermanentDelete}
              onViewReceipt={(trx) => {
                setReceiptTransaction(trx);
                pushHistoryStep();
              }}
              onOpenLogin={openLoginView}
            />
          </React.Suspense>
        ) : (
          <>
            {/* View Switcher by Tab */}
            {activeTab === 'home' && (
              <div className="flex-1 pb-[120px]">
                <HeaderTopBar
                  lang={lang}
                  user={user}
                  adminAvatar={adminAvatar}
                  unreadCount={unreadNotificationsCount}
                  weatherData={weatherData}
                  onOpenWeather={() => {
                    sounds.playTap();
                    setIsWeatherOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenPrayerTimes={() => {
                    sounds.playTap();
                    setIsPrayerTimesOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenNotifications={() => {
                    sounds.playTap();
                    setIsNotificationsOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenProfile={() => {
                    sounds.playTap();
                    setIsProfileOpen(true);
                    pushHistoryStep();
                  }}
                />
                <PullToRefresh onRefresh={refreshAllData} lang={lang}>
                <ScenicLandscapeBanner
                  lang={lang}
                  weatherData={weatherData}
                  customImageUrl={heroCoverUrl}
                  canEditCover={user?.role === 'admin'}
                  onEditCover={() => {
                    if (user?.role !== 'admin') return;
                    setIsHeroCoverEditorOpen(true);
                    pushHistoryStep();
                  }}
                />

                {/* Seamless wrapper so Balance Card blends smoothly with the soft white cover fade */}
                <div className="relative z-20">
                {/* Tap to Check Balance Card */}
                <BalanceCard balance={totalBalance} lang={lang} />

                {/* 2 Primary Feature Cards:
                    1. বিল ম্যানেজমেন্ট প্রো (opens Bill Management Pro portal)
                    2. আয়-ব্যয় হিসাব (opens Income-Expense Smart Management portal) */}
                <PrimaryFeatureCards
                  lang={lang}
                  user={user}
                  serviceStatuses={serviceStatuses}
                  onOpenBillManager={handleLaunchBillManager}
                  onOpenAyByay={handleLaunchAyByay}
                  onOpenQuickHisab={() => {
                    if (!checkServiceAccess('quickHisab', 'কুইক হিসাব ও লভ্যাংশ বণ্টন')) return;
                    sounds.playTap();
                    setIsQuickHisabOpen(true);
                    pushHistoryStep();
                  }}
                />

                {/* Main Page Promotional Ads Carousel (Admin Controllable 5-7 ads) */}
                <PromoCarousel
                  banners={banners}
                  lang={lang}
                  user={user}
                  onExploreOffer={(banner) => {
                    if (!banner) return;
                    sounds.playTap();
                    const link = (banner.linkUrl || '').trim();
                    if (link === '#weather' || link === 'action:weather') {
                      setIsWeatherOpen(true);
                      pushHistoryStep();
                    } else if (link === '#notifications' || link === 'action:notifications') {
                      setIsNotificationsOpen(true);
                      pushHistoryStep();
                    } else if (link === '#home' || link === 'tab:home') {
                      navigateToTab('home');
                      setActivePortal(null);
                    } else if (link === '#transactions' || link === 'tab:transactions') {
                      if (!checkServiceAccess('transactions', 'সকল লেনদেন ও স্টেটমেন্ট')) return;
                      navigateToTab('transactions');
                      setActivePortal(null);
                    } else if (link === '#ledger' || link === 'tab:ledger') {
                      if (!checkServiceAccess('ledger', 'অডিট ও রিপোর্ট খাতা')) return;
                      navigateToTab('ledger');
                      setActivePortal(null);
                    } else if (link === '#profile' || link === 'tab:profile') {
                      navigateToTab('profile');
                      setActivePortal(null);
                    } else if (link.startsWith('#portal:') || link.startsWith('portal:')) {
                      const portal = link.replace(/^#?portal:/, '') as any;
                      if (portal === 'bill-manager') {
                        handleLaunchBillManager();
                        return;
                      }
                      if (portal === 'ay-byay') {
                        handleLaunchAyByay();
                        return;
                      }
                      if (!checkServiceAccess('transactions', 'সকল লেনদেন ও স্টেটমেন্ট')) return;
                      setActivePortal(portal);
                      pushHistoryStep();
                    } else if (link.startsWith('#category:') || link.startsWith('category:')) {
                      if (!checkServiceAccess('transactions', 'সকল লেনদেন ও স্টেটমেন্ট')) return;
                      const cat = link.replace(/^#?category:/, '');
                      setSelectedMethodFilter(cat === 'all' ? '' : cat);
                      navigateToTab('transactions');
                      setActivePortal(null);
                    } else if (link === '#offer' || link === '#store' || link === '#help' || link.startsWith('action:')) {
                      if (user?.role === 'admin') {
                        setIsFooterSettingsOpen(true);
                      } else {
                        setIsNotificationsOpen(true);
                      }
                      pushHistoryStep();
                    } else if (link.startsWith('tel:')) {
                      window.location.href = link;
                    } else if (link.startsWith('http')) {
                      window.open(link, '_blank');
                    } else {
                      if (!checkServiceAccess('transactions', 'সকল লেনদেন ও স্টেটমেন্ট')) return;
                      navigateToTab('transactions');
                    }
                  }}
                  onOpenBannerManager={() => {
                    if (user?.role === 'admin') {
                      setIsBannerManagerOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onSaveBanners={handleSaveBanners}
                />

                {user?.role === 'staff' && (
                  <div className="px-4 mt-4">
                    <div className="rounded-2xl border border-teal-200 dark:border-teal-800/70 bg-gradient-to-r from-teal-50 via-emerald-50 to-white dark:from-teal-950/60 dark:via-emerald-950/30 dark:to-slate-900 p-3.5 shadow-sm flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-black text-teal-800 dark:text-teal-200">
                          {lang === 'bn' ? 'স্টাফ অ্যাকাউন্ট (সাধারণ দর্শন ও হাজিরা)' : 'Staff Mode (View App & Attendance)'}
                        </p>
                        <p className="text-[11px] text-teal-700/90 dark:text-teal-300/90 leading-snug mt-0.5">
                          {lang === 'bn'
                            ? 'আপনি সাধারণ সদস্যদের মতো পুরো অ্যাপ দেখতে পারবেন এবং স্টাফ হাজিরা অপশনে নিজের হাজিরা দিতে পারবেন (৫ মিনিট পর হাজিরা লক হবে)।'
                            : 'You can browse the full app (view-only) and mark your own attendance (locks after 5 minutes).'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!checkServiceAccess('staffAttendance', 'স্টাফ হাজিরা ও ছুটি')) return;
                          sounds.playTap();
                          setIsStaffAttendanceOpen(true);
                          pushHistoryStep();
                        }}
                        className="shrink-0 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
                      >
                        {lang === 'bn' ? 'হাজিরা দিন' : 'Attendance'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Operations Hub Strip: সাপোর্ট টিকেট ও স্টাফ হাজিরা (মেইন পেইজ বিজ্ঞাপনের নিচে) */}
                <OperationsHubCards
                  lang={lang}
                  user={user}
                  serviceStatuses={serviceStatuses}
                  openTicketsCount={
                    supportTickets.filter((t) => {
                      if (t.status === 'resolved') return false;
                      if (
                        user?.role === 'admin' ||
                        user?.role === 'sub-admin' ||
                        user?.role === 'staff'
                      ) {
                        return true;
                      }
                      return isSupportTicketOwner(t, user);
                    }).length
                  }
                  todayPresentCount={(() => {
                    void nonStaffUsersVersion;
                    const d = new Date();
                    const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    const active = deduplicateStaffAccounts(staffAccounts.filter(isActualStaffAccount), staffLinks);
                    const resolver = buildAttendanceResolver(active, staffAccounts, staffLinks, loginUsers);
                    const presentKeys = new Set<string>();
                    attendanceRecords.forEach((rawRec) => {
                      const r = normalizeAttendanceRecord(rawRec, rawRec?.id);
                      if (!r || r.date !== todayKey) return;
                      if (r.status === 'present' || r.status === 'late' || r.status === 'half_day') {
                        const resolved = resolver.resolvePrimaryStaff(r);
                        presentKeys.add(resolved ? String(resolved.id) : String(r.staffId));
                      }
                    });
                    return presentKeys.size;
                  })()}
                  totalStaffCount={(() => {
                    void nonStaffUsersVersion;
                    return deduplicateStaffAccounts(staffAccounts.filter(isActualStaffAccount), staffLinks).length;
                  })()}
                  onOpenSupportTickets={() => {
                    if (!checkServiceAccess('supportTickets', 'সাপোর্ট টিকেট ও কমপ্লেইন')) return;
                    sounds.playTap();
                    setIsSupportTicketsOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenStaffAttendance={() => {
                    if (!checkServiceAccess('staffAttendance', 'স্টাফ হাজিরা ও ছুটি')) return;
                    sounds.playTap();
                    setIsStaffAttendanceOpen(true);
                    pushHistoryStep();
                  }}
                />

                {/* Payment Channels & Control Panel (বিকাশ, নগদ, ব্যাংক, রকেট, ক্যাশ + স্টাফ কালেকশন / কোম্পানি পাওনা) */}
                <QuickChannels
                  transactions={transactions}
                  channels={channels}
                  staffAccounts={staffAccounts}
                  lang={lang}
                  user={user}
                  serviceStatuses={serviceStatuses}
                  currentMonthIndex={currentMonthIndex}
                  currentYear={currentYear}
                  onSelectMethod={(m) => {
                    if (!checkServiceAccess('transactions', 'সকল লেনদেন ও স্টেটমেন্ট')) return;
                    setSelectedMethodFilter(m);
                    navigateToTab('transactions');
                  }}
                  onOpenChannelManager={() => {
                    if (user?.role === 'admin') {
                      setIsChannelManagerOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenIncome={(selectedMethod) => {
                    if (canAddTransactions(user)) {
                      if (!checkServiceAccess('ayByay', 'আয়-ব্যয় হিসাব')) return;
                      setEntryType('income');
                      setEditingTransaction(null);
                      setInitialEntryMethod(selectedMethod || 'নগদ');
                      setIsEntryModalOpen(true);
                      pushHistoryStep();
                    } else if (isLoggedInSession(user)) {
                      sounds.playTap();
                      showAppToast(
                        lang === 'bn' ? 'রিড-অনলি মোড / অনুমতি নেই' : 'Read-Only / Permission Denied',
                        lang === 'bn'
                          ? 'আপনার অ্যাকাউন্ট দিয়ে নতুন জমা বা লেনদেন যোগ করা যাবে না।'
                          : 'Your account cannot add or modify transactions.',
                        'amber',
                        5000
                      );
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenExpense={(selectedMethod) => {
                    if (canAddTransactions(user)) {
                      if (!checkServiceAccess('ayByay', 'আয়-ব্যয় হিসাব')) return;
                      setEntryType('expense');
                      setEditingTransaction(null);
                      setInitialEntryMethod(selectedMethod || 'নগদ');
                      setIsEntryModalOpen(true);
                      pushHistoryStep();
                    } else if (isLoggedInSession(user)) {
                      sounds.playTap();
                      showAppToast(
                        lang === 'bn' ? 'রিড-অনলি মোড / অনুমতি নেই' : 'Read-Only / Permission Denied',
                        lang === 'bn'
                          ? 'আপনার অ্যাকাউন্ট দিয়ে নতুন খরচ বা লেনদেন যোগ করা যাবে না।'
                          : 'Your account cannot add or modify transactions.',
                        'amber',
                        5000
                      );
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenLedger={() => {
                    if (!checkServiceAccess('ledger', 'অডিট ও রিপোর্ট খাতা')) return;
                    navigateToTab('ledger');
                  }}
                  onOpenStaffManager={() => {
                    if (!checkServiceAccess('staffManager', 'স্টাফ কালেকশন ও কোম্পানি পাওনা')) return;
                    setIsStaffManagerOpen(true);
                    pushHistoryStep();
                  }}
                />
                </div>
                </PullToRefresh>
              </div>
            )}

            {activeTab === 'transactions' && (
              <div className="flex-1 pb-[120px]">
                {/* Header for Transactions Screen */}
                <div className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 px-4 h-14 flex items-center justify-between shadow-2xs">
                  <h1 className="text-base font-bold text-slate-900 dark:text-white mx-auto">
                    {lang === 'bn' ? 'সকল লেনদেন ও চ্যানেল স্টেটমেন্ট' : 'All Transactions & Statements'}
                  </h1>
                </div>

                <React.Suspense
                  fallback={
                    <div className="py-20 flex flex-col items-center justify-center gap-2 text-slate-500">
                      <div className="w-8 h-8 rounded-full border-3 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
                      <span className="text-xs font-bold">{lang === 'bn' ? 'লেনদেন তালিকা লোড হচ্ছে...' : 'Loading transactions...'}</span>
                    </div>
                  }
                >
                  <TransactionList
                    transactions={transactionsForList}
                    lang={lang}
                    user={user}
                    onSelectTransaction={(trx) => {
                      setSelectedTransaction(trx);
                      pushHistoryStep();
                    }}
                    onEdit={handleStartEdit}
                    onDelete={handleDeleteTransaction}
                    selectedMethodFilter={selectedMethodFilter}
                    onClearMethodFilter={() => setSelectedMethodFilter(null)}
                    currentMonthIndex={currentMonthIndex}
                    currentYear={currentYear}
                    onPrevMonth={() => {
                      if (currentMonthIndex === 0) {
                        setCurrentMonthIndex(11);
                        setCurrentYear((y) => y - 1);
                      } else {
                        setCurrentMonthIndex((m) => m - 1);
                      }
                    }}
                    onNextMonth={() => {
                      if (currentMonthIndex === 11) {
                        setCurrentMonthIndex(0);
                        setCurrentYear((y) => y + 1);
                      } else {
                        setCurrentMonthIndex((m) => m + 1);
                      }
                    }}
                  />
                </React.Suspense>
              </div>
            )}

            {activeTab === 'ledger' && (
              <div className="flex-1 w-full pb-[120px]">
                <React.Suspense
                  fallback={
                    <div className="py-20 flex flex-col items-center justify-center gap-2 text-slate-500">
                      <div className="w-8 h-8 rounded-full border-3 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
                      <span className="text-xs font-bold">{lang === 'bn' ? 'হিসাব খাতা লোড হচ্ছে...' : 'Loading ledger...'}</span>
                    </div>
                  }
                >
                  <ReportModal
                    isOpen={true}
                    transactions={transactions}
                    channels={channels}
                    lang={lang}
                    user={user}
                    isTabMode={true}
                    currentMonthIndex={currentMonthIndex}
                    currentYear={currentYear}
                    onPrevMonth={() => {
                      if (currentMonthIndex === 0) {
                        setCurrentMonthIndex(11);
                        setCurrentYear((y) => y - 1);
                      } else {
                        setCurrentMonthIndex((m) => m - 1);
                      }
                    }}
                    onNextMonth={() => {
                      if (currentMonthIndex === 11) {
                        setCurrentMonthIndex(0);
                        setCurrentYear((y) => y + 1);
                      } else {
                        setCurrentMonthIndex((m) => m + 1);
                      }
                    }}
                    onClose={() => closeOverlayViaBack(() => setActiveTab('home'))}
                  />
                </React.Suspense>
              </div>
            )}

            {activeTab === 'profile' && (
              <div className="flex-1 w-full pb-[120px]">
                <React.Suspense
                  fallback={
                    <div className="py-20 flex flex-col items-center justify-center gap-2 text-slate-500">
                      <div className="w-8 h-8 rounded-full border-3 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
                      <span className="text-xs font-bold">{lang === 'bn' ? 'মেনু লোড হচ্ছে...' : 'Loading menu...'}</span>
                    </div>
                  }
                >
                <ProfileView
                  user={user}
                  lang={lang}
                  theme={theme}
                  adminAvatar={adminAvatar}
                  isTabMode={true}
                  isSystemLocked={systemLock.isLocked}
                  onToggleTheme={() =>
                    saveAndApplyAppearance((prev) => ({
                      ...prev,
                      style: resolveEffectiveDark(prev.style) ? 'light' : 'dark'
                    }))
                  }
                  onLanguageChange={setLang}
                  onUpdateAdminProfile={handleUpdateAdminProfile}
                  onUpdateUserProfile={handleUpdateUserProfile}
                  onBindMethods={handleBindMethods}
                  onOpenFooterSettings={() => {
                    if (user?.role === 'admin') {
                      setIsFooterSettingsOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenLoginThemeManager={() => {
                    if (user?.role === 'admin') {
                      setIsLoginThemeManagerOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenHeroCoverManager={() => {
                    if (user?.role === 'admin') {
                      setIsHeroCoverEditorOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenUiDesignManager={() => {
                    if (user?.role === 'admin') {
                      setIsUiDesignManagerOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenAppReport={() => {
                    setIsAppReportOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenLogin={openLoginView}
                  onOpenChangePin={() => {
                    if (user?.role === 'admin') {
                      setIsChangePinOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenRecycleBin={() => {
                    if (user?.role === 'admin' || canAddTransactions(user)) {
                      setIsRecycleBinOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenAuditLog={() => {
                    setIsAuditLogOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenServiceManager={() => {
                    setIsServiceManagerOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenPopupNoticeManager={() => {
                    if (user?.role === 'admin') {
                      setIsPopupNoticeManagerOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenBannerManager={() => {
                    if (user?.role === 'admin') {
                      setIsBannerManagerOpen(true);
                      pushHistoryStep();
                    } else {
                      showToast(lang === 'bn' ? 'বিজ্ঞাপন নিয়ন্ত্রণ শুধুমাত্র অ্যাডমিনের জন্য' : 'Admin only access', 'warning');
                      openLoginView();
                    }
                  }}
                  onOpenNotifications={() => {
                    setIsNotificationsOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenUserManagement={() => {
                    setIsUserManagementOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenDriveBackup={() => {
                    if (user?.role === 'admin') {
                      setIsDriveBackupOpen(true);
                      pushHistoryStep();
                    } else {
                      openLoginView();
                    }
                  }}
                  onOpenAiAssistant={() => {
                    setIsAiAssistantOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenAppGuide={() => {
                    setIsAppGuideOpen(true);
                    pushHistoryStep();
                  }}
                  onOpenHelpCenter={() => {
                    setIsHelpCenterOpen(true);
                    pushHistoryStep();
                  }}
                  onUpdateChecked={(res) => handleUpdateCheckResult(res, false)}
                  onSubViewChange={(isSubView) => {
                    isProfileSubViewActiveRef.current = isSubView;
                  }}
                  recycleBinCount={recycleBinCount}
                  liveTotalUsersCount={livePresenceStats.total}
                  liveRegisteredUsersCount={livePresenceStats.registered}
                  liveUnregisteredUsersCount={livePresenceStats.unregistered}
                  ipLogsCount={ipLogs.length}
                  securityThreatCount={user?.role === 'admin' ? securityThreats.length : 0}
                  pendingOtpCount={user?.role === 'admin' ? pendingOtpCount : 0}
                  onLogout={handleLogout}
                  onClose={() => closeOverlayViaBack(() => setActiveTab('home'))}
                />
                </React.Suspense>
              </div>
            )}

            {/* 3D Neumorphic Bottom Navigation with Long Press */}
            <BottomNav
              activeTab={activeTab}
              lang={lang}
              onTabChange={(tab) => {
                if (tab === 'transactions') {
                  if (!checkServiceAccess('transactions', 'সকল লেনদেন ও স্টেটমেন্ট')) return;
                  setSelectedMethodFilter(null);
                } else if (tab === 'ledger') {
                  if (!checkServiceAccess('ledger', 'অডিট ও রিপোর্ট খাতা')) return;
                }
                navigateToTab(tab);
              }}
              onQuickEntry={(type) => {
                if (canAddTransactions(user)) {
                  if (!checkServiceAccess('ayByay', 'আয়-ব্যয় হিসাব')) return;
                  setEntryType(type);
                  setEditingTransaction(null);
                  setInitialEntryMethod('নগদ');
                  setIsEntryModalOpen(true);
                  pushHistoryStep();
                } else if (isLoggedInSession(user)) {
                  sounds.playTap();
                  showAppToast(
                    lang === 'bn' ? 'রিড-অনলি মোড / অনুমতি নেই' : 'Read-Only / Permission Denied',
                    lang === 'bn'
                      ? 'আপনার অ্যাকাউন্ট দিয়ে নতুন লেনদেন যোগ করা যাবে না।'
                      : 'Your account cannot add or modify transactions.',
                    'amber',
                    5000
                  );
                } else {
                  openLoginView();
                }
              }}
            />
          </>
        )}

        {/* ================= MODALS & EDITORS ================= */}

        <React.Suspense
          fallback={
            isUserManagementOpen ||
            isStaffAttendanceOpen ||
            isSupportTicketsOpen ||
            isStaffManagerOpen ||
            isQuickHisabOpen ||
            isAppReportOpen ||
            isServiceManagerOpen ||
            isAuditLogOpen ||
            isRecycleBinOpen ||
            isDriveBackupOpen ? (
              <div className="fixed inset-0 z-[75] flex flex-col items-center justify-center gap-2 bg-slate-50/95 dark:bg-slate-950/95 text-slate-500">
                <div className="w-8 h-8 rounded-full border-3 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
                <span className="text-xs font-bold">
                  {isStaffAttendanceOpen
                    ? lang === 'bn'
                      ? 'স্টাফ হাজিরা লোড হচ্ছে...'
                      : 'Loading staff attendance...'
                    : lang === 'bn'
                      ? 'লোড হচ্ছে...'
                      : 'Loading...'}
                </span>
              </div>
            ) : null
          }
        >
        {/* User Directory & Activity Log Modal (Read-only activity for all users, full control for Admin) */}
        {isUserManagementOpen && (
          <UserManagementModal
            isOpen={isUserManagementOpen}
            lang={lang}
            currentUser={user}
            staffAccounts={staffAccounts}
            staffLinks={staffLinks}
            presenceRecords={
              user?.role === 'admin'
                ? presenceRecords
                : presenceRecords.filter((r) => Boolean(r.isRegistered || r.userType === 'registered'))
            }
            ipLogs={
              user?.role === 'admin'
                ? ipLogs
                : ipLogs.filter((l) => l.userType === 'registered')
            }
            activeSessions={activeDeviceSessions}
            onClose={() => closeOverlayViaBack(() => setIsUserManagementOpen(false))}
            onSubViewChange={(isSubView) => {
              isUserMgmtSubViewActiveRef.current = isSubView;
            }}
            onUserUpdated={(updatedUser) => {
              if (user?.role !== 'admin') return;
              setLoginUsers(prev => {
                const exists = prev.some(u => u.id === updatedUser.id);
                return exists ? prev.map(u => (u.id === updatedUser.id ? updatedUser : u)) : [updatedUser, ...prev];
              });
              if (updatedUser.role === 'admin') {
                if (updatedUser.avatarUrl) {
                  setAdminAvatar(updatedUser.avatarUrl);
                }
                cloudSet(
                  ['settings', 'admin_profile'],
                  {
                    name: updatedUser.name,
                    phone: updatedUser.phone,
                    ...(updatedUser.avatarUrl ? { avatarUrl: updatedUser.avatarUrl } : {}),
                    updatedAt: new Date().toISOString()
                  },
                  { merge: true }
                ).catch(() => {});
              }
              if (user && (user.id === updatedUser.id || user.phone === updatedUser.phone || (updatedUser.role === 'admin' && user.role === 'admin'))) {
                setUser(prev => {
                  if (!prev) return null;
                  const nextSession: UserSession = {
                    ...prev,
                    name: updatedUser.name,
                    phone: updatedUser.phone,
                    avatarUrl: updatedUser.avatarUrl !== undefined ? updatedUser.avatarUrl : prev.avatarUrl,
                    role: updatedUser.role,
                    permissions: updatedUser.role === 'sub-admin' ? updatedUser.permissions : undefined
                  };
                  try {
                    safeStorage.setCriticalItem('protyasha_user', JSON.stringify(nextSession));
                  } catch {}
                  return nextSession;
                });
              }
            }}
          />
        )}

        {/* Centralized Master Google Drive Backup & Restore Modal */}
        {isDriveBackupOpen && (
          <DriveBackupModal
            isOpen={isDriveBackupOpen}
            onClose={() => closeOverlayViaBack(() => setIsDriveBackupOpen(false))}
            onSubViewChange={(isSubView) => {
              isDriveBackupSubViewActiveRef.current = isSubView;
            }}
            lang={lang}
            currentUser={user}
            adminAvatar={adminAvatar}
            onLogAction={logAction}
            onDataRestored={refreshAllData}
          />
        )}

        {/* AI Accounting Assistant Modal ("হিসাব সহায়ক") */}
        {isAiAssistantOpen && (
          <React.Suspense fallback={null}>
            <AiAssistantModal
              isOpen={isAiAssistantOpen}
              lang={lang}
              user={user}
              transactions={transactions}
              staffAccounts={staffAccounts}
              quickHisabOwners={quickHisabOwners}
              onClose={() => closeOverlayViaBack(() => setIsAiAssistantOpen(false))}
              onCreateTransactionFromAi={handleAiCreateTransaction}
              onUndoTransactionFromAi={handleAiUndoTransaction}
              onSubViewChange={(isSubView) => {
                isAiAssistantSubViewActiveRef.current = isSubView;
              }}
            />
          </React.Suspense>
        )}

        {/* Comprehensive App Guide Modal ("অ্যাপ গাইড") */}
        {isAppGuideOpen && (
          <AppGuideModal
            isOpen={isAppGuideOpen}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setIsAppGuideOpen(false))}
            onSubViewChange={(isSubView) => {
              isAppGuideSubViewActiveRef.current = isSubView;
            }}
          />
        )}

        {/* Comprehensive Help Center Modal ("হ্যাল্প সেন্টার") */}
        {isHelpCenterOpen && (
          <HelpCenterModal
            isOpen={isHelpCenterOpen}
            lang={lang}
            user={user}
            onClose={() => closeOverlayViaBack(() => setIsHelpCenterOpen(false))}
            onOpenAiAssistant={() => {
              setIsAiAssistantOpen(true);
              pushHistoryStep();
            }}
            onOpenAppGuide={() => {
              setIsAppGuideOpen(true);
              pushHistoryStep();
            }}
            onOpenDriveBackup={() => {
              if (user?.role === 'admin') {
                setIsDriveBackupOpen(true);
                pushHistoryStep();
              }
            }}
            onOpenSupportTickets={() => {
              if (!checkServiceAccess('supportTickets', 'সাপোর্ট টিকেট ও কমপ্লেইন')) return;
              setIsSupportTicketsOpen(true);
              pushHistoryStep();
            }}
            onSubViewChange={(isSubView) => {
              isHelpCenterSubViewActiveRef.current = isSubView;
            }}
          />
        )}

        {/* Admin Banner & Ads Manager Modal */}
        {user?.role === 'admin' && isBannerManagerOpen && (
          <BannerManagerModal
            isOpen={isBannerManagerOpen}
            banners={banners}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setIsBannerManagerOpen(false))}
            onSubViewChange={(isSubView) => {
              isBannerSubViewActiveRef.current = isSubView;
            }}
            onSaveBanners={handleSaveBanners}
            onDeleteBanner={handleDeleteBanner}
          />
        )}

        {/* Admin Home Hero Cover Editor Modal */}
        {user?.role === 'admin' && isHeroCoverEditorOpen && (
          <HeroCoverEditorModal
            isOpen={isHeroCoverEditorOpen}
            lang={lang}
            currentImageUrl={heroCoverUrl}
            updatedByName={user?.name || 'Admin'}
            onClose={() => closeOverlayViaBack(() => setIsHeroCoverEditorOpen(false))}
            onSave={async (nextUrl) => {
              if (user?.role !== 'admin') return;
              const cleanUrl = (nextUrl || '').trim();
              const prevUrl = heroCoverUrl;
              setHeroCoverUrl(cleanUrl);
              try {
                if (cleanUrl && (!cleanUrl.startsWith('data:') || cleanUrl.length <= 60000)) {
                  safeStorage.setItem('protyasha_hero_cover_url', cleanUrl);
                } else {
                  safeStorage.removeItem('protyasha_hero_cover_url');
                }
              } catch {}
              if (cleanUrl.startsWith('data:image/')) {
                await savePersistentImage('hero_cover', cleanUrl);
              } else {
                await deletePersistentImage('hero_cover');
              }

              try {
                await cloudSet(
                  ['settings', 'hero_cover'],
                  {
                    imageUrl: cleanUrl,
                    isCustom: Boolean(cleanUrl),
                    updatedAt: new Date().toISOString(),
                    updatedBy: String(user?.name || 'Admin').slice(0, 120)
                  },
                  undefined,
                  false,
                  true
                );
              } catch (err) {
                setHeroCoverUrl(prevUrl);
                try {
                  if (prevUrl && (!prevUrl.startsWith('data:') || prevUrl.length <= 60000)) {
                    safeStorage.setItem('protyasha_hero_cover_url', prevUrl);
                  } else {
                    safeStorage.removeItem('protyasha_hero_cover_url');
                  }
                } catch {}
                if (prevUrl.startsWith('data:image/')) {
                  await savePersistentImage('hero_cover', prevUrl);
                } else {
                  await deletePersistentImage('hero_cover');
                }
                void reportCloudError(err, CloudOperationType.WRITE, 'settings/hero_cover');
                throw err;
              }

              logAction(
                'Home Cover Updated',
                cleanUrl ? 'মেইন পেইজের কভার ছবি পরিবর্তন' : 'মেইন পেইজের কভার ডিফল্টে রিসেট',
                cleanUrl ? (cleanUrl.startsWith('data:image/gif') ? 'Animated GIF (Device)' : cleanUrl.startsWith('data:') ? 'Device Image' : cleanUrl.slice(0, 120)) : 'Default Scenic Banner'
              );
              showToast(
                lang === 'bn'
                  ? cleanUrl
                    ? '✅ মেইন পেইজের কভার ছবি সবার জন্য আপডেট হয়েছে'
                    : '✅ ডিফল্ট কভার ছবি ফিরিয়ে আনা হয়েছে'
                  : '✅ Home cover banner updated',
                'success'
              );
            }}
          />
        )}

        {/* Admin Channel Manager Modal */}
        {user?.role === 'admin' && isChannelManagerOpen && (
          <ChannelManagerModal
            isOpen={isChannelManagerOpen}
            channels={channels}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setIsChannelManagerOpen(false))}
            onSaveChannels={(updated) => {
              const nowIso = new Date().toISOString();
              const normalized = updated.map((ch, idx) => ({
                ...ch,
                id: String(ch.id),
                order: idx + 1,
                updatedAt: nowIso
              }));
              const nextIds = new Set(normalized.map(ch => ch.id));
              const removedIds = channels
                .map(ch => String(ch.id))
                .filter(id => !nextIds.has(id));

              setChannels(normalized);
              try {
                safeStorage.setItem('protyasha_channels', JSON.stringify(normalized));
              } catch (e) {
                console.warn('LocalStorage limit reached for channels:', e);
              }

              normalized.forEach(ch => {
                cloudSet(['channels', ch.id], ch).catch((err) => {
                  void reportCloudError(err, CloudOperationType.WRITE, `channels/${ch.id}`);
                });
              });
              removedIds.forEach(id => {
                const removedChannel = channels.find(ch => String(ch.id) === id);
                if (removedChannel) {
                  void archiveToRecycleBin({
                    entityType: 'channel',
                    originalId: String(removedChannel.id),
                    title: removedChannel.labelBn || removedChannel.name,
                    subtitle: removedChannel.labelEn || removedChannel.name,
                    deletedByUser: user,
                    created: Date.now(),
                    payload: removedChannel as unknown as Record<string, any>
                  });
                }
                cloudDelete(['channels', id]).catch(() => {});
              });
              cloudSet(['settings', 'channels_meta'], { initialized: true, updatedAt: nowIso }).catch(() => {});

              logAction('Updated Channels', 'পেমেন্ট চ্যানেল হালনাগাদ', `মোট চ্যানেল সংখ্যা: ${normalized.length}`);
            }}
          />
        )}

        {/* Service Notice Modal */}
        {activeServiceNotice && (
          <ServiceNoticeModal
            isOpen={!!activeServiceNotice}
            serviceName={activeServiceNotice.name}
            customTitle={activeServiceNotice.title}
            customMessage={activeServiceNotice.message}
            logoUrl={activeServiceNotice.logoUrl}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setActiveServiceNotice(null))}
          />
        )}

        {/* Service Manager Modal */}
        {user?.role === 'admin' && isServiceManagerOpen && (
          <ServiceManagerModal
            isOpen={isServiceManagerOpen}
            serviceStatuses={serviceStatuses}
            systemLock={systemLock}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setIsServiceManagerOpen(false))}
            onSubViewChange={(isSubView) => {
              isServiceManagerSubViewActiveRef.current = isSubView;
            }}
            onSaveServiceStatuses={async (updated) => {
              const outcome = await handleSaveServiceStatuses(updated);
              if (outcome !== false) {
                logAction('Updated Services', 'সেবা স্ট্যাটাস পরিবর্তন', 'সেবা সক্রিয়/নিষ্ক্রিয় ও নোটিশ আপডেট');
              }
              return outcome;
            }}
            onSaveSystemLock={async (updated) => {
              const outcome = await handleSaveSystemLock(updated);
              if (outcome !== false) {
                logAction(
                  'Updated System Lock',
                  updated.isLocked ? 'পুরো অ্যাপ সাময়িক লক চালু' : 'পুরো অ্যাপ আনলক',
                  `টেমপ্লেট: ${updated.templateId}`
                );
              }
              return outcome;
            }}
          />
        )}

        {/* Staff Collection & Company Dues Modal */}
        {isStaffManagerOpen && (
          <StaffManagerModal
            isOpen={isStaffManagerOpen}
            staffAccounts={staffAccounts}
            quickHisabOwners={quickHisabOwners}
            lang={lang}
            user={user}
            onClose={() => closeOverlayViaBack(() => setIsStaffManagerOpen(false))}
            onSubViewChange={(isSubView) => {
              isStaffManagerSubViewActiveRef.current = isSubView;
            }}
            onSaveStaffAccounts={handleSaveStaffAccounts}
            onDeleteStaffAccount={handleDeleteStaffAccount}
            onDeleteStaffTransaction={handleDeleteStaffTransaction}
            onLogAction={logAction}
          />
        )}

        {/* Real-Time Customer Support Ticket & Complaint Tracker Modal */}
        {isSupportTicketsOpen && (
          <SupportTicketModal
            isOpen={isSupportTicketsOpen}
            tickets={supportTickets}
            staffAccounts={staffAccounts}
            lang={lang}
            user={user}
            onClose={() => closeOverlayViaBack(() => setIsSupportTicketsOpen(false))}
            onSubViewChange={(isSubView) => {
              isSupportSubViewActiveRef.current = isSubView;
            }}
            onSaveTicket={handleSaveSupportTicket}
            onDeleteTicket={handleDeleteSupportTicket}
            onLogAction={logAction}
            onPreviewPublicLink={(ticketId) => {
              isPublicPreviewOverlayRef.current = true;
              setPublicTrackTicketId(ticketId);
              pushHistoryStep();
            }}
          />
        )}

        {/* Staff Attendance & Leave Management Modal */}
        {isStaffAttendanceOpen && (
          <StaffAttendanceModal
            isOpen={isStaffAttendanceOpen}
            staffAccounts={staffAccounts}
            attendanceRecords={attendanceRecords}
            loginUsers={loginUsers}
            staffLinks={staffLinks}
            lang={lang}
            user={user}
            onClose={() => closeOverlayViaBack(() => setIsStaffAttendanceOpen(false))}
            onSubViewChange={(isSubView) => {
              isAttendanceSubViewActiveRef.current = isSubView;
            }}
            onSaveAttendance={handleSaveAttendance}
            onSaveBulkAttendance={handleSaveBulkAttendance}
            onDeleteAttendance={handleDeleteAttendance}
            onSaveStaffAccounts={handleSaveStaffAccounts}
            onAttendanceRecordsUpdated={(nextRecs) => {
              setAttendanceRecords(nextRecs);
              try {
                safeStorage.setItem('protyasha_staff_attendance', JSON.stringify(nextRecs));
              } catch {}
            }}
            onStaffLinksChange={(nextLinks) => setStaffLinks(nextLinks)}
            onLoginUsersChange={(nextUsers) => setLoginUsers(nextUsers)}
            onLogAction={logAction}
          />
        )}

        {/* Printable Thermal Receipt Modal (lazy-mounted on demand) */}
        {receiptTransaction && (
          <ReceiptModal
            transaction={receiptTransaction}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setReceiptTransaction(null))}
          />
        )}

        {/* Income / Expense Entry & Edit Modal (lazy-mounted on demand) */}
        {isEntryModalOpen && (
          <EntryModal
            isOpen={isEntryModalOpen}
            type={entryType}
            initialMethod={initialEntryMethod}
            editingTransaction={editingTransaction}
            existingCustomers={existingCustomers}
            channels={channels}
            lang={lang}
            onClose={() =>
              closeOverlayViaBack(() => {
                setIsEntryModalOpen(false);
                setEditingTransaction(null);
              })
            }
            onSave={handleSaveEntry}
          />
        )}

        {/* Notifications Modal (Red Bell Click / Broadcast - lazy-mounted on demand) */}
        {isNotificationsOpen && (
          <NotificationsModal
            isOpen={isNotificationsOpen}
            notifications={userNotifications}
            lang={lang}
            user={user}
            onClose={() =>
              closeOverlayViaBack(() => {
                setIsNotificationsOpen(false);
                setEditingNotification(null);
              })
            }
            onSelectNotification={(notif) => {
              handleMarkNotificationAsRead(notif.id);
              setSelectedNotificationDetail(notif);
              try {
                window.history.pushState({ appOverlay: true, notifDetail: true, time: Date.now() }, '');
              } catch {}
            }}
            onMarkAllAsRead={handleMarkAllAsRead}
            onSendNotification={handleSendNotification}
            onEditNotification={(notif) => {
              const updatedNotifications = notifications.map(n => n.id === notif.id ? notif : n);
              setNotifications(updatedNotifications);
              setSelectedNotificationDetail(prev => (prev && prev.id === notif.id ? notif : prev));
              saveNotificationsToCloud(updatedNotifications);
              setEditingNotification(null);
            }}
            onPublishPopupNotice={user?.role === 'admin' ? handlePublishQuickPopupFromNotifModal : undefined}
            initialEditingNotif={editingNotification}
          />
        )}

        {/* Notification Detail View Modal (lazy-mounted on demand) */}
        {selectedNotificationDetail && (
          <NotificationDetailModal
            notification={selectedNotificationDetail}
            lang={lang}
            user={user}
            onClose={() => closeOverlayViaBack(() => setSelectedNotificationDetail(null))}
            onDelete={handleDeleteNotification}
            onMarkAsRead={handleMarkNotificationAsRead}
            onOpenWeather={() => {
              sounds.playTap();
              setSelectedNotificationDetail(null);
              setIsWeatherOpen(true);
              try {
                if (window.history.state?.notifDetail) {
                  window.history.replaceState({ appOverlay: true, time: Date.now() }, '');
                } else {
                  pushHistoryStep();
                }
              } catch {}
            }}
            onOpenPrayerTimes={() => {
              sounds.playTap();
              setSelectedNotificationDetail(null);
              setPrayerInitialView('daily');
              setIsPrayerTimesOpen(true);
              try {
                if (window.history.state?.notifDetail) {
                  window.history.replaceState({ appOverlay: true, time: Date.now() }, '');
                } else {
                  pushHistoryStep();
                }
              } catch {}
            }}
            onOpenRamadanSchedule={() => {
              sounds.playTap();
              setSelectedNotificationDetail(null);
              setPrayerInitialView('ramadan');
              setIsPrayerTimesOpen(true);
              try {
                if (window.history.state?.notifDetail) {
                  window.history.replaceState({ appOverlay: true, time: Date.now() }, '');
                } else {
                  pushHistoryStep();
                }
              } catch {}
            }}
            onEdit={(notif) => {
              setSelectedNotificationDetail(null);
              setEditingNotification(notif);
              setIsNotificationsOpen(true);
              try {
                if (window.history.state?.notifDetail) {
                  window.history.replaceState({ appOverlay: true, time: Date.now() }, '');
                } else {
                  pushHistoryStep();
                }
              } catch {}
            }}
          />
        )}

        {/* Profile-Only Overlay View (From Main Page Top-Left Profile Tap) */}
        {isProfileOpen && (
          <React.Suspense
            fallback={
              <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-slate-100 dark:bg-slate-950 text-slate-500">
                <div className="w-8 h-8 rounded-full border-3 border-rose-500/25 border-t-[#E52E2E] animate-spin" />
                <span className="text-xs font-bold">{lang === 'bn' ? 'প্রোফাইল লোড হচ্ছে...' : 'Loading profile...'}</span>
              </div>
            }
          >
          <ProfileView
            user={user}
            lang={lang}
            theme={theme}
            adminAvatar={adminAvatar}
            isProfileOnly={true}
            isSystemLocked={systemLock.isLocked}
            onToggleTheme={() =>
              saveAndApplyAppearance((prev) => ({
                ...prev,
                style: resolveEffectiveDark(prev.style) ? 'light' : 'dark'
              }))
            }
            onLanguageChange={setLang}
            onUpdateAdminProfile={handleUpdateAdminProfile}
            onUpdateUserProfile={handleUpdateUserProfile}
            onBindMethods={handleBindMethods}
            onOpenLogin={openLoginView}
            onOpenChangePin={() => {
              if (user?.role === 'admin') {
                setIsChangePinOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenRecycleBin={() => {
              if (user?.role === 'admin' || canAddTransactions(user)) {
                setIsRecycleBinOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenAuditLog={() => {
              setIsAuditLogOpen(true);
              pushHistoryStep();
            }}
            onOpenBannerManager={() => {
              if (user?.role === 'admin') {
                setIsBannerManagerOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenFooterSettings={() => {
              if (user?.role === 'admin') {
                setIsFooterSettingsOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenLoginThemeManager={() => {
              if (user?.role === 'admin') {
                setIsLoginThemeManagerOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenHeroCoverManager={() => {
              if (user?.role === 'admin') {
                setIsHeroCoverEditorOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenUiDesignManager={() => {
              if (user?.role === 'admin') {
                setIsUiDesignManagerOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenAppReport={() => {
              setIsAppReportOpen(true);
              pushHistoryStep();
            }}
            onOpenNotifications={() => {
              setIsNotificationsOpen(true);
              pushHistoryStep();
            }}
            onOpenUserManagement={() => {
              setIsUserManagementOpen(true);
              pushHistoryStep();
            }}
            onOpenServiceManager={() => {
              setIsServiceManagerOpen(true);
              pushHistoryStep();
            }}
            onOpenPopupNoticeManager={() => {
              if (user?.role === 'admin') {
                setIsPopupNoticeManagerOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenDriveBackup={() => {
              if (user?.role === 'admin') {
                setIsDriveBackupOpen(true);
                pushHistoryStep();
              } else {
                openLoginView();
              }
            }}
            onOpenAiAssistant={() => {
              setIsAiAssistantOpen(true);
              pushHistoryStep();
            }}
            onOpenAppGuide={() => {
              setIsAppGuideOpen(true);
              pushHistoryStep();
            }}
            onOpenHelpCenter={() => {
              setIsHelpCenterOpen(true);
              pushHistoryStep();
            }}
            onUpdateChecked={(res) => handleUpdateCheckResult(res, false)}
            onSubViewChange={(isSubView) => {
              isProfileSubViewActiveRef.current = isSubView;
            }}
            recycleBinCount={recycleBinCount}
            liveTotalUsersCount={livePresenceStats.total}
            liveRegisteredUsersCount={livePresenceStats.registered}
            liveUnregisteredUsersCount={livePresenceStats.unregistered}
            ipLogsCount={ipLogs.length}
            securityThreatCount={user?.role === 'admin' ? securityThreats.length : 0}
            pendingOtpCount={user?.role === 'admin' ? pendingOtpCount : 0}
            onLogout={handleLogout}
            onClose={() => closeOverlayViaBack(() => setIsProfileOpen(false))}
          />
          </React.Suspense>
        )}

        {/* Recycle Bin Modal */}
        {isRecycleBinOpen && (
          <RecycleBinModal
            isOpen={isRecycleBinOpen}
            transactions={transactions}
            recycleBinItems={recycleBinItems}
            lang={lang}
            user={user}
            onClose={() => closeOverlayViaBack(() => setIsRecycleBinOpen(false))}
            onRestore={handleRestore}
            onPermanentDelete={handlePermanentDelete}
            onRestoreBinItem={handleRestoreBinItem}
            onPermanentDeleteBinItem={handlePermanentDeleteBinItem}
            onEmptyTrash={handleEmptyTrash}
          />
        )}

        {/* Audit Log Modal (Admin Only) */}
        {user?.role === 'admin' && isAuditLogOpen && (
          <AuditLogModal
            isOpen={isAuditLogOpen}
            logs={auditLogs}
            ipLogs={ipLogs}
            presenceRecords={presenceRecords}
            activeSessions={activeDeviceSessions}
            securityThreats={securityThreats}
            securityBlocklist={securityBlocklist}
            isAdmin={user?.role === 'admin'}
            lang={lang}
            onDeleteIpLog={async (logId) => {
              const { deleteIpAccessLog } = await import('./utils/presenceAndIpLog');
              await deleteIpAccessLog(logId);
              setIpLogs((prev) => prev.filter((item) => item.id !== logId));
            }}
            onClearIpLogs={async () => {
              const { clearAllIpAccessLogs } = await import('./utils/presenceAndIpLog');
              await clearAllIpAccessLogs(ipLogs);
              setIpLogs([]);
            }}
            onBlockEntity={async (ip, deviceId, label) => {
              const { blockIpOrDevice } = await import('./utils/securityShield');
              const updated = await blockIpOrDevice({
                ip,
                deviceId,
                adminName: user?.name || 'Admin',
                current: securityBlocklist
              });
              setSecurityBlocklist(updated);
              showToast(
                lang === 'bn'
                  ? `ব্লক করা হয়েছে: ${ip || label || deviceId}`
                  : `Blocked: ${ip || label || deviceId}`,
                'warning'
              );
            }}
            onUnblockEntity={async (ip, deviceId) => {
              const { unblockIpOrDevice } = await import('./utils/securityShield');
              const updated = await unblockIpOrDevice({
                ip,
                deviceId,
                adminName: user?.name || 'Admin',
                current: securityBlocklist
              });
              setSecurityBlocklist(updated);
              showToast(
                lang === 'bn' ? 'ব্লক তালিকা থেকে সরানো হয়েছে' : 'Entity unblocked successfully',
                'success'
              );
            }}
            onDeleteSecurityThreat={async (id) => {
              const { deleteSecurityThreat } = await import('./utils/securityShield');
              await deleteSecurityThreat(id);
              setSecurityThreats((prev) => prev.filter((item) => item.id !== id));
            }}
            onClearSecurityThreats={async () => {
              const { clearAllSecurityThreats } = await import('./utils/securityShield');
              await clearAllSecurityThreats(securityThreats);
              setSecurityThreats([]);
            }}
            onClose={() => closeOverlayViaBack(() => setIsAuditLogOpen(false))}
          />
        )}

        {/* Automated Full App Report Page */}
        {isAppReportOpen && (
          <ComprehensiveReportModal
            isOpen={isAppReportOpen}
            lang={lang}
            user={user}
            mainTransactions={transactions}
            channels={channels}
            supportTickets={supportTickets}
            attendanceRecords={attendanceRecords}
            onClose={() => closeOverlayViaBack(() => setIsAppReportOpen(false))}
          />
        )}

        {/* Footer Settings Modal */}
        {isFooterSettingsOpen && (
          <FooterSettingsModal
            isOpen={isFooterSettingsOpen}
            config={footerConfig}
            banners={banners}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setIsFooterSettingsOpen(false))}
            onSave={(newCfg) => {
              setFooterConfig(newCfg);
              safeStorage.setItem('protyasha_footer', JSON.stringify(newCfg));
              cloudSet(['settings', 'footer_config'], {
                config: newCfg,
                updatedAt: new Date().toISOString()
              }).catch(() => {});
            }}
            onSaveBanners={(newBanners) => {
              handleSaveBanners(newBanners);
            }}
          />
        )}

        {/* Admin Login Page Templates, Logo & Copy Controller */}
        {user?.role === 'admin' && isLoginThemeManagerOpen && (
          <LoginThemeManagerModal
            isOpen={isLoginThemeManagerOpen}
            lang={lang}
            currentConfig={loginThemeConfig}
            footerConfig={footerConfig}
            adminAvatar={adminAvatar}
            onClose={() => closeOverlayViaBack(() => setIsLoginThemeManagerOpen(false))}
            onSubViewChange={(isSubView) => {
              isLoginThemeSubViewActiveRef.current = isSubView;
            }}
            onSave={async (nextCfg) => {
              const prevCfg = loginThemeConfig;
              const payload: LoginThemeConfig = {
                ...mergeLoginThemeConfig(nextCfg),
                updatedAt: new Date().toISOString(),
                updatedBy: user?.name || 'Admin'
              };
              setLoginThemeConfig(payload);
              try {
                const themeForLocal = payload.logoUrl.startsWith('data:')
                  ? { ...payload, logoUrl: '' }
                  : payload;
                safeStorage.setItem(LOGIN_THEME_STORAGE_KEY, JSON.stringify(themeForLocal));
              } catch {}
              if (payload.logoUrl.startsWith('data:image/')) {
                await savePersistentImage(LOGIN_LOGO_IMAGE_KEY, payload.logoUrl);
              } else {
                await deletePersistentImage(LOGIN_LOGO_IMAGE_KEY);
              }
              try {
                await cloudSet(
                  ['settings', 'login_theme_config'],
                  payload as unknown as Record<string, any>,
                  undefined,
                  false,
                  true
                );
                logAction(
                  'Updated Login Design',
                  'লগইন ডিজাইন পরিবর্তন',
                  `Template: ${payload.templateId}`
                );
              } catch (err) {
                setLoginThemeConfig(prevCfg);
                if (prevCfg.logoUrl.startsWith('data:image/')) {
                  await savePersistentImage(LOGIN_LOGO_IMAGE_KEY, prevCfg.logoUrl);
                } else {
                  await deletePersistentImage(LOGIN_LOGO_IMAGE_KEY);
                }
                try {
                  const prevForLocal = prevCfg.logoUrl.startsWith('data:')
                    ? { ...prevCfg, logoUrl: '' }
                    : prevCfg;
                  safeStorage.setItem(LOGIN_THEME_STORAGE_KEY, JSON.stringify(prevForLocal));
                } catch {}
                void reportCloudError(err, CloudOperationType.WRITE, 'settings/login_theme_config');
                throw err;
              }
            }}
          />
        )}

        {/* Admin Full-App UI Design & Card Studio */}
        {user?.role === 'admin' && isUiDesignManagerOpen && (
          <UiDesignManagerModal
            isOpen={isUiDesignManagerOpen}
            lang={lang}
            currentConfig={uiDesignConfig}
            onClose={() => closeOverlayViaBack(() => setIsUiDesignManagerOpen(false))}
            onSubViewChange={(isSubView) => {
              isUiDesignSubViewActiveRef.current = isSubView;
            }}
            onSave={async (nextCfg) => {
              const prevCfg = uiDesignConfig;
              const payload: UiDesignConfig = mergeUiDesignConfig({
                ...nextCfg,
                updatedAt: new Date().toISOString(),
                updatedBy: user?.name || 'Admin'
              });
              const applied = saveAndApplyUiDesign(payload);
              setUiDesignConfig(applied);
              try {
                await cloudSet(
                  ['settings', 'ui_design_config'],
                  payload as unknown as Record<string, any>,
                  undefined,
                  false,
                  true
                );
                logAction(
                  'Updated App UI Design',
                  'অ্যাপের UI ডিজাইন পরিবর্তন',
                  `Preset: ${payload.designId} (${payload.cardCornerStyle})`
                );
              } catch (err) {
                saveAndApplyUiDesign(prevCfg);
                setUiDesignConfig(prevCfg);
                void reportCloudError(err, CloudOperationType.WRITE, 'settings/ui_design_config');
                throw err;
              }
            }}
          />
        )}

        {/* Change PIN Modal */}
        {isChangePinOpen && (
          <ChangePinModal
            isOpen={isChangePinOpen}
            lang={lang}
            onClose={() => closeOverlayViaBack(() => setIsChangePinOpen(false))}
            onPinChanged={(newPin) => {
              safeStorage.setItem('protyasha_admin_pin', newPin);
              cloudSet(
                ['settings', 'admin_security'],
                {
                  pin: newPin,
                  updatedAt: new Date().toISOString()
                },
                undefined,
                false,
                true
              ).catch(() => {});
              logAction('Changed PIN', 'পিন পরিবর্তন', 'Security PIN successfully updated');
            }}
          />
        )}

        {/* 7-Day Weather Forecast Modal with auto-location and animated conditions */}
        {isWeatherOpen && (
          <WeatherModal
            isOpen={isWeatherOpen}
            lang={lang}
            isAdmin={user?.role === 'admin'}
            onClose={() => closeOverlayViaBack(() => setIsWeatherOpen(false))}
            onSubViewChange={(isSubView) => {
              isWeatherSubViewActiveRef.current = isSubView;
            }}
            onSendWeatherNotification={
              user?.role === 'admin'
                ? (notif) => {
                    handleSendNotification(notif);
                  }
                : undefined
            }
            onLocationChanged={() => {
              import('./utils/weatherService').then(({ getUserPreferredDistrict, fetchLiveWeather, detectPreciseLocation }) => {
                const preferred = getUserPreferredDistrict();
                if (preferred) {
                  setCurrentDistrict(preferred);
                  fetchLiveWeather(true).then(w => {
                    if (w) setWeatherData(w);
                  });
                } else {
                  detectPreciseLocation().then(({ district }) => {
                    if (district) setCurrentDistrict(district);
                    fetchLiveWeather(true).then(w => {
                      if (w) setWeatherData(w);
                    });
                  });
                }
              }).catch(() => {});
            }}
          />
        )}

        {/* Location-based Prayer Times, Sehri/Iftar & Sunrise/Sunset Modal */}
        {isPrayerTimesOpen && (
          <PrayerTimesModal
            isOpen={isPrayerTimesOpen}
            lang={lang}
            isAdmin={user?.role === 'admin'}
            initialViewMode={prayerInitialView}
            onClose={() =>
              closeOverlayViaBack(() => {
                setIsPrayerTimesOpen(false);
                setPrayerInitialView('daily');
              })
            }
            onSendNotification={
              user?.role === 'admin'
                ? (notif) => {
                    handleSendNotification(notif);
                  }
                : undefined
            }
            onPushLocalNotification={handlePushLocalNotification}
            onLocationChanged={() => {
              import('./utils/weatherService').then(({ getUserPreferredDistrict, fetchLiveWeather, detectPreciseLocation }) => {
                const preferred = getUserPreferredDistrict();
                if (preferred) {
                  setCurrentDistrict(preferred);
                  fetchLiveWeather(true).then(w => {
                    if (w) setWeatherData(w);
                  });
                } else {
                  detectPreciseLocation().then(({ district }) => {
                    if (district) setCurrentDistrict(district);
                    fetchLiveWeather(true).then(w => {
                      if (w) setWeatherData(w);
                    });
                  });
                }
              }).catch(() => {});
            }}
            onSubViewActiveChange={(isSubView) => {
              isPrayerSubViewActiveRef.current = isSubView;
            }}
          />
        )}

        {/* Quick Hisab Dashboard Modal */}
        {isQuickHisabOpen && (
          <QuickHisabModal
            isOpen={isQuickHisabOpen}
            lang={lang}
            user={user}
            staffAccounts={staffAccounts}
            onSaveStaffAccounts={handleSaveStaffAccounts}
            quickHisabOwners={quickHisabOwners}
            onSaveOwners={handleSaveQuickHisabOwners}
            attendanceRecords={attendanceRecords}
            onClose={() => closeOverlayViaBack(() => setIsQuickHisabOpen(false))}
            onSubViewChange={(isSubView) => {
              isQuickHisabSubViewActiveRef.current = isSubView;
            }}
          />
        )}

        {/* Admin In-App Popup Notice & User Consent Manager Modal */}
        {user?.role === 'admin' && isPopupNoticeManagerOpen && (
          <AdminPopupNoticeModal
            isOpen={isPopupNoticeManagerOpen}
            notices={popupNotices}
            acknowledgementsByNotice={popupAcksByNotice}
            lang={lang}
            currentAdminName={user?.name || 'Admin'}
            onClose={() => closeOverlayViaBack(() => setIsPopupNoticeManagerOpen(false))}
            onSaveNotice={handleSavePopupNotice}
            onToggleNoticeActive={handleTogglePopupNoticeActive}
            onDeleteNotice={handleDeletePopupNotice}
            onPreviewNotice={(notice) => {
              setPreviewPopupNotice(notice);
              pushHistoryStep();
            }}
            onSubViewChange={(hasSubView) => {
              isPopupManagerSubViewActiveRef.current = hasSubView;
            }}
          />
        )}

        {/* User In-App Consent Notice Popup Box (Or Admin Preview) */}
        {!isLoginOpen && (previewPopupNotice || pendingUserPopupNotices.length > 0) && (
          <UserPopupNoticeModal
            notice={previewPopupNotice || pendingUserPopupNotices[0]}
            queueIndex={1}
            queueTotal={previewPopupNotice ? 1 : pendingUserPopupNotices.length}
            isPreviewMode={Boolean(previewPopupNotice)}
            isSubmitting={isSubmittingPopupAck}
            lang={lang}
            onAcknowledge={handleAcknowledgePopupNotice}
            onClosePreview={() => closeOverlayViaBack(() => setPreviewPopupNotice(null))}
          />
        )}
        </React.Suspense>

        {/* Ay-Byay Launching Animation Overlay with Branded Logo */}
        {isLaunchingAyByay && (
          <div className="fixed inset-0 z-[150] bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-200 select-none">
            <div className="relative flex flex-col items-center text-center max-w-xs animate-in zoom-in-90 duration-300">
              <div className="relative mb-5 flex items-center justify-center">
                <div className="absolute w-36 h-36 rounded-3xl bg-gradient-to-tr from-emerald-500/40 via-teal-500/30 to-indigo-500/40 blur-2xl animate-pulse" />
                <div className="absolute w-28 h-28 rounded-3xl border-2 border-emerald-400/50 animate-ping opacity-60" />
                <div className="relative w-24 h-24 rounded-3xl bg-white shadow-2xl p-2.5 border-2 border-emerald-400 flex items-center justify-center overflow-hidden transform animate-bounce">
                  <img 
                    src={serviceStatuses.ayByay?.logoUrl || "https://i.ibb.co/0jZfwH1s/file-0000000079b4821185e81949d65e68d5.png"} 
                    alt="আয়-ব্যয় লোগো" 
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
              <h3 className="text-2xl font-black tracking-tight text-white mb-1 drop-shadow-md">
                <span className="text-emerald-400">আয়</span>
                <span className="text-slate-300">-</span>
                <span className="text-rose-400">ব্যয়</span>
                <span className="text-white ml-2 text-lg font-bold">হিসাব খাতা</span>
              </h3>
              <p className="text-xs text-slate-300 font-medium mb-4">
                স্মার্ট ব্যবস্থাপনা ও দৈনন্দিন খতিয়ান
              </p>
              <div className="w-48 h-2 rounded-full bg-slate-800/90 overflow-hidden relative border border-slate-700/60 shadow-inner">
                <div className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500 rounded-full animate-pulse w-full" />
              </div>
              <p className="text-[11px] text-emerald-400 font-semibold mt-2.5 animate-pulse flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>লোড হচ্ছে, অনুগ্রহ করে অপেক্ষা করুন...</span>
              </p>
            </div>
          </div>
        )}

        {/* Bill Manager Launching Animation Overlay with Branded Logo */}
        {isLaunchingBillManager && (
          <div className="fixed inset-0 z-[150] bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-200 select-none">
            <div className="relative flex flex-col items-center text-center max-w-xs animate-in zoom-in-90 duration-300">
              <div className="relative mb-5 flex items-center justify-center">
                <div className="absolute w-36 h-36 rounded-3xl bg-gradient-to-tr from-orange-500/40 via-amber-500/30 to-rose-500/40 blur-2xl animate-pulse" />
                <div className="absolute w-28 h-28 rounded-3xl border-2 border-orange-400/50 animate-ping opacity-60" />
                <div className="relative w-24 h-24 rounded-3xl bg-white shadow-2xl p-2.5 border-2 border-orange-400 flex items-center justify-center overflow-hidden transform animate-bounce">
                  <img 
                    src={
                      serviceStatuses.billManager?.logoUrl &&
                      !serviceStatuses.billManager.logoUrl.includes('bill-manager.ai.studio')
                        ? serviceStatuses.billManager.logoUrl
                        : ((window as any).__PCN_ASSET_BASE__
                            ? `${(window as any).__PCN_ASSET_BASE__}bill-manager-logo.jpg`
                            : './bill-manager-logo.jpg')
                    } 
                    alt="বিল ম্যানেজার প্রো লগো" 
                    className="w-full h-full object-contain rounded-2xl"
                  />
                </div>
              </div>
              <h3 className="text-2xl font-black tracking-tight text-white mb-1 drop-shadow-md flex items-center gap-2 justify-center">
                <span className="text-orange-400">বিল ম্যানেজমেন্ট</span>
                <span className="text-xs bg-orange-500 text-white px-2 py-0.5 rounded-full font-extrabold uppercase">প্রো</span>
              </h3>
              <p className="text-xs text-slate-300 font-medium mb-4">
                স্মার্ট বিলিং ও কাস্টমার ড্যাশবোর্ড
              </p>
              <div className="w-48 h-2 rounded-full bg-slate-800/90 overflow-hidden relative border border-slate-700/60 shadow-inner">
                <div className="h-full bg-gradient-to-r from-orange-500 via-amber-400 to-rose-500 rounded-full animate-pulse w-full" />
              </div>
              <p className="text-[11px] text-orange-400 font-semibold mt-2.5 animate-pulse flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                <span>ড্যাশবোর্ড লোড হচ্ছে, অনুগ্রহ করে অপেক্ষা করুন...</span>
              </p>
            </div>
          </div>
        )}

        {/* Full-screen in-app portal viewer for Bill Management Pro / Income-Expense accounts */}
        {activePortal && (
          <div id="active-portal-shell" className="fixed inset-0 z-[60] bg-[#f0f4fa] dark:bg-slate-950 overflow-y-auto select-none animate-in fade-in duration-150">
            <React.Suspense
              fallback={
                <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-slate-600 dark:text-slate-300">
                  <div className="w-10 h-10 rounded-full border-4 border-rose-500/30 border-t-rose-600 animate-spin" />
                  <p className="text-sm font-bold">পোর্টাল লোড হচ্ছে...</p>
                </div>
              }
            >
              {activePortal === 'ay-byay' ? (
                <AyByayPortal
                  onExit={() => closeOverlayViaBack(() => setActivePortal(null))}
                  staffAccounts={staffAccounts}
                  onSaveStaffAccounts={handleSaveStaffAccounts}
                  quickHisabOwners={quickHisabOwners}
                  onOpenDriveBackup={() => {
                    setIsDriveBackupOpen(true);
                    pushHistoryStep();
                  }}
                  currentUser={user}
                  onAdminLogin={handleAyByayAdminLogin}
                  onAdminLogout={handleAyByayAdminLogout}
                />
              ) : (
                <BillManagerPortal
                  currentUser={user}
                  onExit={() => closeOverlayViaBack(() => setActivePortal(null))}
                />
              )}
            </React.Suspense>
          </div>
        )}
        {/* Custom Delete Confirmation Modal */}
        {deleteTrx && (
          <div
            onClick={() => closeOverlayViaBack(() => setDeleteTrx(null))}
            className="fixed inset-0 z-[100] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              role="alertdialog"
              aria-modal="true"
              className="relative bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 p-6 w-full max-w-sm text-center shadow-2xl animate-in zoom-in-95 duration-150"
            >
              <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/60 flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-7 h-7 text-[#E52E2E] dark:text-rose-400" />
              </div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mb-2">
                {lang === 'bn' ? 'লেনদেনটি মুছে ফেলতে চান?' : 'Delete This Transaction?'}
              </h3>
              <div className="mb-3 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-left">
                <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {deleteTrx.person || (lang === 'bn' ? 'লেনদেন' : 'Transaction')}
                </p>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {formatCurrency(deleteTrx.amount, lang)} • {deleteTrx.method} • {deleteTrx.date}
                </p>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5">
                {lang === 'bn'
                  ? 'নিশ্চিত করলে এই লেনদেনটি রিসাইকেল বিনে স্থানান্তর করা হবে। প্রয়োজনে পরবর্তীতে পুনরুদ্ধার করা যাবে।'
                  : 'Once confirmed, this transaction will be moved to the Recycle Bin where it can be restored later.'}
              </p>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => closeOverlayViaBack(() => setDeleteTrx(null))}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                >
                  {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-md shadow-rose-600/20 transition-all active:scale-[0.98] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>{lang === 'bn' ? 'হ্যাঁ, মুছুন' : 'Delete'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Toasts are rendered globally by GlobalFeedbackHost (z-[260]) */}

        {/* In-App Update Rocket Modal */}
        {inAppUpdatePopup && (
          <React.Suspense fallback={null}>
            <InAppUpdatePopup
              updateResult={inAppUpdatePopup}
              lang={lang}
              onLater={() => {
                const target = inAppUpdatePopup;
                dismissedUpdateSigRef.current = `${target.latestVersion}_${target.latestBuildNumber}${target.swUpdateReady ? '_sw' : ''}`;
                if (target.status === 'update_available') {
                  void import('./utils/appVersion').then(({ snoozeUpdateVersion }) => {
                    snoozeUpdateVersion(target);
                  });
                }
                setInAppUpdatePopup(null);
              }}
              onSkip={() => {
                const target = inAppUpdatePopup;
                dismissedUpdateSigRef.current = `${target.latestVersion}_${target.latestBuildNumber}${target.swUpdateReady ? '_sw' : ''}`;
                if (target.status === 'update_available') {
                  void import('./utils/appVersion').then(({ skipUpdateVersion }) => {
                    skipUpdateVersion(target);
                  });
                }
                setInAppUpdatePopup(null);
              }}
            />
          </React.Suspense>
        )}

      </div>
    </div>
  );
}
