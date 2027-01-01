import React, { useState, useEffect } from 'react';
import { 
  ArrowLeft, 
  Globe, 
  Lock, 
  Trash2, 
  History, 
  LogOut,
  Moon,
  Sun,
  Pencil,
  ChevronRight,
  Sparkles,
  Bell,
  BellRing,
  ShieldCheck,
  Check,
  Camera,
  Users,
  Store,
  LogIn,
  Eye,
  EyeOff,
  Smartphone,
  User,
  AlertCircle,
  X,
  Loader2,
  CheckCircle2,
  KeyRound,
  Shield,
  Cloud,
  UploadCloud,
  Layers,
  Clock,
  RefreshCw,
  Download,
  BarChart3,
  Palette,
  Info,
  BookOpen,
  LifeBuoy,
  Share2,
  Copy,
  FileSpreadsheet
} from 'lucide-react';
import { SheetSyncModal } from '../portals/ayByay/components/SheetSyncModal';
import {
  AyByaySheetSyncConfig,
  DEFAULT_AY_BYAY_SHEET_CONFIG,
  isSheetSyncActive,
  isInventorySheetSyncActive,
  subscribeAyByaySheetConfig,
  fetchAyByayTransactionsFromSheet,
  fetchInventoryFromSheet
} from '../utils/ayByaySheetSync';
import { StaffSheetSyncModal } from './StaffSheetSyncModal';
import {
  DEFAULT_STAFF_SHEET_CONFIG,
  StaffSheetSyncConfig,
  isStaffSheetSyncActive,
  subscribeStaffSheetConfig
} from '../utils/staffSheetSync';
import { broadcastStaffAccounts, sanitizeStaffForFirestore } from '../utils/staffSync';
import confetti from 'canvas-confetti';
import { Language, SUB_ADMIN_PERMISSION_ITEMS, UserSession } from '../types';
import { canAddTransactions, hasSubAdminPermission } from '../utils/permissions';
import { toBengaliNumber, translations } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { safeStorage } from '../utils/safeStorage';
import { compressImage } from '../utils/imageCompressor';
import { db, safeSetDoc, ensureFirestoreNetworkEnabled, pauseFirestoreNetwork } from '../utils/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { signInWithGoogleDrive } from '../utils/googleDrive';
import { isFastingReminderEnabled, setFastingReminderEnabled } from '../utils/prayerTimeService';
import { getDeviceLabel } from '../utils/deviceSession';
import { sendFcmNotification } from '../utils/fcmClient';
import { MAX_CLOUD_NOTIFICATIONS, pruneNotificationsLast30Days } from '../utils/notificationRetention';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  CURRENT_RELEASE_INFO,
  checkForAppUpdates,
  applyAppUpdateAndReload,
  getSuggestedNextVersion,
  isUpdateSkipped,
  markVersionFeaturesAcknowledged,
  skipUpdateVersion,
  snoozeUpdateVersion,
  parseUpdatePackageFile,
  ParsedUpdatePackageInfo,
  UpdateCheckResult
} from '../utils/appVersion';
import {
  downloadApkFile,
  formatApkSize,
  saveApkFileLocally
} from '../utils/apkStorage';
import { useSubViewBack } from '../utils/useSubViewBack';
import { useAppearanceSettings } from '../utils/appTheme';
import { AppearanceModal } from './AppearanceModal';
import { AboutAppModal } from './AboutAppModal';
import { InAppUpdatePopup } from './InAppUpdatePopup';
import { LOGIN_TEMPLATES_META } from '../data/loginTemplates';
import { UI_DESIGN_PRESETS, useUiDesign } from '../utils/uiDesignPresets';

interface ProfileViewProps {
  user: UserSession | null;
  lang: Language;
  theme: 'light' | 'dark';
  adminAvatar?: string;
  onToggleTheme: () => void;
  onLanguageChange: (lang: Language) => void;
  onOpenChangePin: () => void;
  onOpenRecycleBin: () => void;
  onOpenAuditLog: () => void;
  onOpenBannerManager: () => void;
  onOpenNotifications: () => void;
  onOpenUserManagement?: () => void;
  onOpenServiceManager?: () => void;
  onOpenPopupNoticeManager?: () => void;
  onOpenDriveBackup?: () => void;
  onOpenAiAssistant?: () => void;
  onOpenAppGuide?: () => void;
  onOpenHelpCenter?: () => void;
  onLogout: () => void;
  onClose: () => void;
  onUpdateAdminProfile?: (name: string, avatarUrl: string) => void;
  onUpdateUserProfile?: (data: { name: string; phone: string; pin?: string; avatarUrl?: string }) => Promise<{ success: boolean; message?: string }>;
  onBindMethods?: (data: { phone?: string; gmail?: string; pin?: string }) => Promise<{ success: boolean; message?: string }>;
  onOpenLogin?: () => void;
  onOpenFooterSettings?: () => void;
  onOpenLoginThemeManager?: () => void;
  onOpenHeroCoverManager?: () => void;
  onOpenUiDesignManager?: () => void;
  onOpenAppReport?: () => void;
  onUpdateChecked?: (result: UpdateCheckResult) => void;
  onSubViewChange?: (isSubView: boolean) => void;
  recycleBinCount?: number;
  liveTotalUsersCount?: number;
  liveRegisteredUsersCount?: number;
  liveUnregisteredUsersCount?: number;
  ipLogsCount?: number;
  securityThreatCount?: number;
  pendingOtpCount?: number;
  isSystemLocked?: boolean;
  isTabMode?: boolean;
  isProfileOnly?: boolean;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  lang,
  theme,
  adminAvatar,
  onToggleTheme,
  onLanguageChange,
  onOpenChangePin,
  onOpenRecycleBin,
  onOpenAuditLog,
  onOpenBannerManager,
  onOpenNotifications,
  onOpenUserManagement,
  onOpenServiceManager,
  onOpenPopupNoticeManager,
  onOpenDriveBackup,
  onOpenAiAssistant,
  onOpenAppGuide,
  onOpenHelpCenter,
  onLogout,
  onClose,
  onUpdateAdminProfile,
  onUpdateUserProfile,
  onBindMethods,
  onOpenLogin,
  onOpenFooterSettings,
  onOpenLoginThemeManager,
  onOpenHeroCoverManager,
  onOpenUiDesignManager,
  onOpenAppReport,
  onUpdateChecked,
  onSubViewChange,
  recycleBinCount = 0,
  liveTotalUsersCount = 0,
  liveRegisteredUsersCount = 0,
  liveUnregisteredUsersCount = 0,
  ipLogsCount = 0,
  securityThreatCount = 0,
  pendingOtpCount = 0,
  isSystemLocked = false,
  isTabMode = false,
  isProfileOnly = false
}) => {
  const t = translations[lang];
  const isBn = lang === 'bn';
  const { meta: activeUiMeta } = useUiDesign();
  const isAdmin = user?.role === 'admin';
  const isSubAdmin = user?.role === 'sub-admin';
  const isStaff = user?.role === 'staff';
  const isRegisteredUser = user?.role === 'user' || isSubAdmin || isStaff;
  const isLoggedIn = !!user && (isAdmin || isRegisteredUser);

  // Ay-Byay & Inventory Google Sheet Dual-Sync (Admin Panel direct access)
  const [sheetSyncCfg, setSheetSyncCfg] = useState<AyByaySheetSyncConfig>(DEFAULT_AY_BYAY_SHEET_CONFIG);
  const [isSheetSyncOpen, setIsSheetSyncOpen] = useState(false);

  // Company Dues & Collection (per-person tabs) Google Sheet Sync
  const [staffSheetCfg, setStaffSheetCfg] = useState<StaffSheetSyncConfig>(DEFAULT_STAFF_SHEET_CONFIG);
  const [isStaffSheetOpen, setIsStaffSheetOpen] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubAy = subscribeAyByaySheetConfig(setSheetSyncCfg);
    const unsubStaff = subscribeStaffSheetConfig(setStaffSheetCfg);
    return () => {
      unsubAy();
      unsubStaff();
    };
  }, [isAdmin]);

  const readCachedList = <T,>(key: string): T[] => {
    try {
      const raw = safeStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  // Active display values
  const [userName, setUserName] = useState(
    user?.name || (isAdmin ? (isBn ? 'প্রত্যাশা অ্যাডমিন' : 'Protyasha Admin') : (isBn ? 'সম্মানিত সদস্য' : 'Valued Member'))
  );
  const [avatarUrl, setAvatarUrl] = useState(() =>
    user?.avatarUrl ||
    (isAdmin
      ? adminAvatar || (typeof window !== 'undefined' ? safeStorage.getItem('protyasha_admin_avatar') || '' : '')
      : typeof window !== 'undefined' && user?.id
        ? safeStorage.getItem(`protyasha_img_avatar_user_${user.id}`) || ''
        : '')
  );

  // Edit Modal States with 3 Distinct Options: 'info', 'security' vs 'binding'
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editTab, setEditTab] = useState<'info' | 'security' | 'binding'>('info');

  // Fields for Option 1: Info (Name, Photo, Phone)
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAvatar, setEditAvatar] = useState('');

  // Fields for Option 2: Security (PIN / Password)
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);

  // Loading & Feedback States
  const [isSaving, setIsSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [modalSuccessMsg, setModalSuccessMsg] = useState('');

  // Persistent Toast State on Profile Page
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [successToastMessage, setSuccessToastMessage] = useState('');

  // Sehri & Iftar 10-Min Auto-Reminder Toggle State
  const [fastingReminderEnabled, setFastingReminderState] = useState(() => isFastingReminderEnabled());

  const handleToggleFastingReminder = async (enabled: boolean) => {
    sounds.playTap();
    setFastingReminderState(enabled);
    setFastingReminderEnabled(enabled);

    if (enabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {}
    }

    setSuccessToastMessage(
      enabled
        ? (isBn ? 'সেহরি ও ইফতারের ১০ মিনিট আগের অটো রিমাইন্ডার চালু হয়েছে।' : '10-minute Sehri & Iftar reminder enabled.')
        : (isBn ? 'সেহরি ও ইফতারের অটো রিমাইন্ডার বন্ধ করা হয়েছে।' : 'Sehri & Iftar reminder turned off.')
    );
    setShowSuccessToast(true);
    setTimeout(() => setShowSuccessToast(false), 3500);
  };

  // Offline Mode & Auto-Sync State
  const [offlineMode, setOfflineMode] = useState(() => {
    return safeStorage.getItem('protyasha_offline_mode') === 'true';
  });
  const [isSyncing, setIsSyncing] = useState(false);

  // App Version & Check for Update State
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const [adminNewVersion, setAdminNewVersion] = useState(() => getSuggestedNextVersion(CURRENT_APP_VERSION));
  const [adminNewFeatures, setAdminNewFeatures] = useState('');
  const [isPublishingUpdate, setIsPublishingUpdate] = useState(false);
  const [selectedUpdatePackage, setSelectedUpdatePackage] = useState<ParsedUpdatePackageInfo | null>(null);
  const [updatePackageError, setUpdatePackageError] = useState('');
  const [isReadingUpdatePackage, setIsReadingUpdatePackage] = useState(false);
  const [adminApkUrl, setAdminApkUrl] = useState('');
  const [adminApkFileName, setAdminApkFileName] = useState('');
  const [adminApkSizeBytes, setAdminApkSizeBytes] = useState<number>(0);
  const [isDownloadingApk, setIsDownloadingApk] = useState(false);

  const [isAppearanceModalOpen, setIsAppearanceModalOpen] = useState(false);
  const [isAboutAppModalOpen, setIsAboutAppModalOpen] = useState(false);
  const [isPreviewUpdateOpen, setIsPreviewUpdateOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareLinkCopied, setShareLinkCopied] = useState(false);
  const { settings: appearanceSettings, preset: activeAccentPreset } = useAppearanceSettings();

  useSubViewBack(
    true,
    (isEditModalOpen ? 1 : 0) +
      (isUpdateModalOpen ? 1 : 0) +
      (isAppearanceModalOpen ? 1 : 0) +
      (isAboutAppModalOpen ? 1 : 0) +
      (isShareModalOpen ? 1 : 0),
    () => {
      if (isShareModalOpen) {
        setIsShareModalOpen(false);
      } else if (isAboutAppModalOpen) {
        setIsAboutAppModalOpen(false);
      } else if (isAppearanceModalOpen) {
        setIsAppearanceModalOpen(false);
      } else if (isUpdateModalOpen) {
        setIsUpdateModalOpen(false);
      } else if (isEditModalOpen) {
        setIsEditModalOpen(false);
      }
    },
    onSubViewChange,
    'profileView'
  );

  const APP_SHARE_URL = 'https://protasha-protal-download.site.je/';

  const copyShareUrlToClipboard = async (): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(APP_SHARE_URL);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = APP_SHARE_URL;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleShareApp = async () => {
    sounds.playTap();
    const shareTitle = isBn ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক অ্যাপ' : 'Protasha Cable Network App';
    const shareText = isBn
      ? 'প্রত্যাশা ক্যাবল নেটওয়ার্কের অ্যাপ ডাউনলোড ও ব্যবহার করতে এই লিংকে ভিজিট করুন:'
      : 'Download & use the Protasha Cable Network app:';

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: APP_SHARE_URL
        });
        sounds.playSuccess();
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    const copied = await copyShareUrlToClipboard();
    setShareLinkCopied(copied);
    setIsShareModalOpen(true);
    if (copied) {
      sounds.playSuccess();
    }
  };

  const handleCheckForUpdate = async () => {
    sounds.playTap();
    setIsCheckingUpdate(true);
    try {
      const res = await checkForAppUpdates();
      setUpdateResult(res);

      if (res.releaseInfo.apkUrl) {
        setAdminApkUrl(res.releaseInfo.apkUrl);
      }
      if (res.releaseInfo.apkFileName) {
        setAdminApkFileName(res.releaseInfo.apkFileName);
      }
      if (res.releaseInfo.apkSizeBytes) {
        setAdminApkSizeBytes(res.releaseInfo.apkSizeBytes);
      }

      if (res.status === 'update_available') {
        if (!isAdmin && onUpdateChecked) {
          onUpdateChecked(res);
        } else {
          setIsUpdateModalOpen(true);
        }
        sounds.playSuccess();
      } else {
        setIsUpdateModalOpen(true);
        if (res.status === 'up_to_date') {
          sounds.playSuccess();
          setSuccessToastMessage(
            isBn
              ? `আপনার অ্যাপটি সর্বশেষ ভার্সনে (v${res.currentVersion}) আপডেট করা আছে!`
              : `App is up to date on the latest version (v${res.currentVersion})!`
          );
          setShowSuccessToast(true);
          setTimeout(() => setShowSuccessToast(false), 3800);
        }
      }
    } catch (err) {
      console.error('Update check failed:', err);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleToggleOfflineMode = async (val: boolean) => {
    sounds.playTap();
    setOfflineMode(val);
    safeStorage.setItem('protyasha_offline_mode', String(val));
    try {
      if (val) {
        await pauseFirestoreNetwork(true);
        setSuccessToastMessage(isBn ? 'অফলাইন মোড চালু হয়েছে। অ্যাপ এখন লোকাল ক্যাশ থেকে চলবে।' : 'Offline mode enabled. App running from local cache.');
      } else {
        await ensureFirestoreNetworkEnabled(true);
        setSuccessToastMessage(isBn ? 'অনলাইন মোড চালু হয়েছে। রিয়েলটাইম সিংক সক্রিয়।' : 'Online mode enabled. Real-time sync active.');
      }
      setShowSuccessToast(true);
      setTimeout(() => setShowSuccessToast(false), 4000);
    } catch (err) {
      console.error('Error toggling offline mode:', err);
    }
  };

  const handleManualSyncNow = async () => {
    sounds.playTap();
    setIsSyncing(true);
    try {
      setOfflineMode(false);
      safeStorage.setItem('protyasha_offline_mode', 'false');
      await ensureFirestoreNetworkEnabled();
      sounds.playSuccess();
      setSuccessToastMessage(isBn ? 'রিয়েলটাইম ক্লাউড ডেটা সফলভাবে সিংক হয়েছে!' : 'Cloud data successfully synchronized!');
      setShowSuccessToast(true);
      setTimeout(() => setShowSuccessToast(false), 4000);
    } catch (err) {
      setSuccessToastMessage(isBn ? 'সিংক করতে নেটওয়ার্ক কানেকশন প্রয়োজন' : 'Network connection required to sync');
      setShowSuccessToast(true);
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    if (user?.name) setUserName(user.name);
    if (user?.avatarUrl) {
      setAvatarUrl(user.avatarUrl);
    } else if (isAdmin) {
      const storedAdmin =
        adminAvatar || (typeof window !== 'undefined' ? safeStorage.getItem('protyasha_admin_avatar') || '' : '');
      setAvatarUrl(storedAdmin);
    } else if (user?.id && typeof window !== 'undefined') {
      setAvatarUrl(safeStorage.getItem(`protyasha_img_avatar_user_${user.id}`) || '');
    } else {
      setAvatarUrl('');
    }
  }, [user?.id, user?.name, user?.avatarUrl, adminAvatar, isAdmin]);

  // Open Edit Profile Modal with selected tab
  const handleOpenEditModal = (initialTab: 'info' | 'security' | 'binding' = 'info') => {
    sounds.playTap();
    setEditTab(initialTab);
    setEditName(user?.name || userName);
    setEditPhone(user?.phone || '');
    setEditAvatar(avatarUrl);
    setNewPin('');
    setConfirmPin('');
    setShowNewPin(false);
    setShowConfirmPin(false);
    setEditError('');
    setModalSuccessMsg('');
    setIsEditModalOpen(true);
  };

  // Image Upload with client compression
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      setEditError('');
      const compressedDataUrl = await compressImage(file, 400, 400, 0.85);
      if (!compressedDataUrl || !compressedDataUrl.startsWith('data:image/')) {
        throw new Error('Invalid compressed image');
      }
      setEditAvatar(compressedDataUrl);
      sounds.playSuccess();
    } catch (err) {
      console.error('Error uploading avatar:', err);
      setEditError(isBn ? 'ছবি প্রক্রিয়াকরণ করা সম্ভব হয়নি' : 'Failed to process image');
    }
  };

  // 1. Save Personal Info (Name, Photo, Phone)
  const handleSavePersonalInfo = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editName.trim()) {
      sounds.playTap();
      setEditError(isBn ? 'দয়া করে আপনার পূর্ণ নাম লিখুন' : 'Please enter your full name');
      return;
    }
    if (!editPhone.trim() || editPhone.trim().length < 10) {
      sounds.playTap();
      setEditError(isBn ? 'সঠিক মোবাইল নাম্বার দিন (কমপক্ষে ১১ ডিজিট)' : 'Enter valid phone number (at least 11 digits)');
      return;
    }

    setIsSaving(true);
    setEditError('');
    setModalSuccessMsg('');
    sounds.playTap();

    try {
      if (onUpdateUserProfile) {
        const result = await onUpdateUserProfile({
          name: editName.trim(),
          phone: editPhone.trim(),
          avatarUrl: editAvatar
        });

        if (result && !result.success) {
          setEditError(result.message || (isBn ? 'প্রোফাইল আপডেট ব্যর্থ হয়েছে' : 'Profile update failed'));
          setIsSaving(false);
          return;
        }
      } else if (isAdmin && onUpdateAdminProfile) {
        onUpdateAdminProfile(editName.trim(), editAvatar);
      }

      setUserName(editName.trim());
      setAvatarUrl(editAvatar);
      setIsSaving(false);

      // Play success celebration
      sounds.playSuccess();
      try {
        confetti({ particleCount: 40, spread: 60, origin: { y: 0.5 } });
      } catch {
        // ignore
      }

      const successMsg = isBn 
        ? 'আপনার নাম, ছবি ও মোবাইল নাম্বার সফলভাবে সংরক্ষিত হয়েছে!'
        : 'Name, photo and mobile number updated successfully!';

      setModalSuccessMsg(successMsg);
      setSuccessToastMessage(successMsg);
      setShowSuccessToast(true);

      setTimeout(() => {
        setIsEditModalOpen(false);
      }, 1400);

      setTimeout(() => setShowSuccessToast(false), 5000);
    } catch (err: any) {
      console.error('Error saving profile info:', err);
      setIsSaving(false);
      setEditError(err.message || (isBn ? 'সংরক্ষণ ব্যর্থ হয়েছে' : 'Failed to save changes'));
    }
  };

  // 2. Save Security PIN / Password
  const handleSaveSecurityPin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newPin.trim()) {
      sounds.playTap();
      setEditError(isBn ? 'দয়া করে নতুন পাসওয়ার্ড বা পিন লিখুন' : 'Please enter your new PIN');
      return;
    }
    if (newPin.trim().length < 4) {
      sounds.playTap();
      setEditError(isBn ? 'পাসওয়ার্ড বা পিন কমপক্ষে ৪ সংখ্যার হতে হবে' : 'PIN must be at least 4 digits');
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      sounds.playTap();
      setEditError(isBn ? 'নতুন পিন এবং নিশ্চিতকরণ পিন মিলছে না!' : 'New PIN and confirm PIN do not match!');
      return;
    }

    setIsSaving(true);
    setEditError('');
    setModalSuccessMsg('');
    sounds.playTap();

    try {
      if (onUpdateUserProfile) {
        const result = await onUpdateUserProfile({
          name: userName,
          phone: user?.phone || editPhone.trim() || '01884542812',
          pin: newPin.trim(),
          avatarUrl: avatarUrl
        });

        if (result && !result.success) {
          setEditError(result.message || (isBn ? 'পিন পরিবর্তন ব্যর্থ হয়েছে' : 'PIN update failed'));
          setIsSaving(false);
          return;
        }
      }

      setIsSaving(false);
      sounds.playSuccess();
      try {
        confetti({ particleCount: 50, spread: 70, origin: { y: 0.5 } });
      } catch {
        // ignore
      }

      const successMsg = isBn 
        ? 'আপনার নতুন পাসওয়ার্ড / পিন সফলভাবে পরিবর্তন ও সংরক্ষিত হয়েছে!'
        : 'Your login PIN has been updated successfully!';

      setModalSuccessMsg(successMsg);
      setSuccessToastMessage(successMsg);
      setShowSuccessToast(true);
      setNewPin('');
      setConfirmPin('');

      setTimeout(() => {
        setIsEditModalOpen(false);
      }, 1400);

      setTimeout(() => setShowSuccessToast(false), 5000);
    } catch (err: any) {
      console.error('Error saving security pin:', err);
      setIsSaving(false);
      setEditError(err.message || (isBn ? 'পিন সংরক্ষণ ব্যর্থ হয়েছে' : 'Failed to update PIN'));
    }
  };

  const displayAvatar = avatarUrl && !avatarUrl.startsWith('/uploads/') ? avatarUrl : (avatarUrl.startsWith('data:image/') ? avatarUrl : '');

  return (
    <div className={isTabMode ? "w-full bg-slate-100 dark:bg-slate-950 app-theme-shell flex flex-col select-none" : "fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950 app-theme-shell flex flex-col select-none animate-in slide-in-from-right duration-200"}>
      {/* Top Header */}
      <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 app-theme-card border-b border-slate-200 dark:border-slate-800 px-4 h-14 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] -ml-1.5 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all cursor-pointer"
            aria-label={isBn ? 'ফিরে যান' : 'Back'}
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
          </button>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isProfileOnly
              ? (isBn ? 'আমার প্রোফাইল' : 'My Profile')
              : (isBn ? 'মেনু ও প্রোফাইল' : 'Menu & Profile')}
          </h2>
        </div>

        {/* Dark Mode Quick Toggle (Only in full Menu & Profile view) */}
        {!isProfileOnly && (
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              onToggleTheme();
            }}
            className="min-w-[44px] min-h-[44px] rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:scale-105 active:scale-95 transition-all cursor-pointer"
            title={isBn ? 'থিম পরিবর্তন' : 'Toggle Theme'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>
        )}
      </div>

      {/* Success Notification Alert Toast */}
      {showSuccessToast && (
        <div className="mx-4 mt-3 p-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xl shadow-emerald-600/30 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-3 duration-300 max-w-2xl sm:mx-auto w-auto">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-xs font-bold">{isBn ? 'প্রোফাইল আপডেট সফল!' : 'Profile Updated Successfully!'}</p>
              <p className="text-[11px] text-white/90 font-medium">{successToastMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSuccessToast(false)}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>
      )}

      {isProfileOnly ? (
        <>
          {/* Dedicated Profile-Only Body (No Menu Clutter) */}
          <div className="flex-1 overflow-y-auto px-4 py-5 pb-8">
            <div className="w-full max-w-2xl mx-auto space-y-4">
              {isLoggedIn ? (
                <>
                  {/* Profile Identity & Account Binding Card */}
                  <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
                    <div className="flex items-center gap-3.5 sm:gap-4">
                      <div className="relative group shrink-0">
                        <div className={`w-16 h-16 sm:w-18 sm:h-18 rounded-full p-0.5 shadow-md overflow-hidden flex items-center justify-center ${
                          isAdmin
                            ? 'bg-gradient-to-tr from-[#D32F2F] to-[#FF9800] shadow-rose-500/20'
                            : 'bg-gradient-to-tr from-blue-600 to-indigo-600 shadow-blue-500/20'
                        }`}>
                          {displayAvatar ? (
                            <img src={displayAvatar} alt="Profile" referrerPolicy="no-referrer" className="w-full h-full object-cover rounded-full" />
                          ) : (
                            <div className="w-full h-full rounded-full bg-white dark:bg-slate-900 flex items-center justify-center text-2xl font-black text-[#E52E2E]">
                              {userName.slice(0, 1) || (isAdmin ? (isBn ? 'প্র' : 'P') : 'U')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                          {userName}
                        </h3>

                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex items-center gap-1.5 font-mono">
                          <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                          <span>{user?.phone || '০১৭৭৭৮৭৭২০৭'}</span>
                        </p>

                        <div className="flex items-center gap-2 mt-1.5 flex-wrap text-[11px] font-semibold">
                          <span className={`inline-flex items-center gap-1 ${
                            isAdmin
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isSubAdmin
                                ? 'text-amber-700 dark:text-amber-300'
                                : isStaff
                                  ? 'text-teal-700 dark:text-teal-300'
                                  : 'text-blue-700 dark:text-blue-400'
                          }`}>
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isAdmin
                                ? (isBn ? 'ভেরিফায়েড অ্যাডমিন' : 'Verified Admin')
                                : isSubAdmin
                                  ? (isBn ? 'ভেরিফায়েড সাব-অ্যাডমিন' : 'Verified Sub-Admin')
                                  : isStaff
                                    ? (isBn ? 'স্টাফ অ্যাকাউন্ট' : 'Staff Account')
                                    : (isBn ? 'নিবন্ধিত সদস্য' : 'Registered Member')}
                            </span>
                          </span>
                          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                            <Lock className="w-3 h-3 text-emerald-600" />
                            <span>{isBn ? `১ ডিভাইস (${getDeviceLabel()})` : `1-Device (${getDeviceLabel()})`}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Account Binding Status (Read-only summary; managed via single row below) */}
                    <div className="mt-4 p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800/60">
                      <div className="flex items-center justify-between mb-2.5">
                        <h4 className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5" />
                          <span>{isBn ? 'একাউন্ট বাইন্ডিং স্ট্যাটাস' : 'Account Binding Status'}</span>
                        </h4>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${user?.phone ? 'bg-emerald-50/40 border-emerald-200/70 dark:bg-emerald-950/20 dark:border-emerald-900/50' : 'bg-rose-50/40 border-rose-200/70 dark:bg-rose-950/20 dark:border-rose-900/50'}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <Smartphone className={`w-4 h-4 shrink-0 ${user?.phone ? 'text-emerald-600' : 'text-rose-500'}`} />
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{isBn ? 'মোবাইল নাম্বার' : 'Mobile Number'}</p>
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 font-mono truncate">{user?.phone || (isBn ? 'সংযুক্ত নেই' : 'Not set')}</p>
                            </div>
                          </div>
                          {user?.phone ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />}
                        </div>
                        <div className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${user?.gmail ? 'bg-blue-50/40 border-blue-200/70 dark:bg-blue-950/20 dark:border-blue-900/50' : 'bg-amber-50/40 border-amber-200/70 dark:bg-amber-950/20 dark:border-amber-900/50'}`}>
                          <div className="flex items-center gap-2 min-w-0">
                            <Cloud className={`w-4 h-4 shrink-0 ${user?.gmail ? 'text-blue-600' : 'text-amber-500'}`} />
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{isBn ? 'জিমেইল রিকভারি' : 'Gmail Recovery'}</p>
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 font-mono truncate">{user?.gmail || (isBn ? 'সংযুক্ত নেই' : 'Not linked')}</p>
                            </div>
                          </div>
                          {user?.gmail ? (
                            <CheckCircle2 className="w-4 h-4 text-blue-500 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Pure Profile Options Card */}
                  <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {/* Option 1: Edit Name, Photo & Mobile */}
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal('info')}
                      className="w-full p-4 min-h-[64px] flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-[#E52E2E] dark:text-rose-400 flex items-center justify-center shrink-0">
                          <User className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn ? 'নাম, ছবি ও মোবাইল নাম্বার পরিবর্তন' : 'Edit Name, Photo & Phone'}
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {isBn ? 'আপনার প্রোফাইল নাম, প্রোফাইল ছবি ও যোগাযোগের নম্বর আপডেট করুন' : 'Update your display name, profile photo & phone number'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                    </button>

                    {/* Option 2: Change Password / PIN */}
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal('security')}
                      className="w-full p-4 min-h-[64px] flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                          <KeyRound className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn ? 'পাসওয়ার্ড / পিন পরিবর্তন' : 'Change Password / PIN'}
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {isBn ? 'একাউন্টের গোপন লগইন পিন পরিবর্তন ও সুরক্ষা নিশ্চিত করুন' : 'Update your secret login PIN and security'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                    </button>

                    {/* Option 3: Account Binding & Recovery */}
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal('binding')}
                      className="w-full p-4 min-h-[64px] flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                          <Layers className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn ? 'একাউন্ট বাইন্ডিং ও রিকভারি (ফোন ও জিমেইল)' : 'Account Binding & Recovery (Phone & Gmail)'}
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {isBn ? 'মোবাইল ও জিমেইল সংযুক্ত করুন যেন ডিভাইস হারালেও তথ্য ফিরে পাওয়া যায়' : 'Link phone & Gmail to recover your account anytime'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                    </button>
                  </div>

                  {/* Role-specific Profile Info */}
                  {isStaff && (
                    <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-teal-200/80 dark:border-teal-900/60 shadow-sm space-y-1.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-2xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                          <Shield className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                            {isBn ? 'স্টাফ অ্যাকাউন্ট সুবিধা (পুরো অ্যাপ ও হাজিরা)' : 'Staff Account (Full App View & Attendance)'}
                          </h4>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {isBn
                              ? 'নিজের হাজিরা দেওয়া (৫ মিনিট পর অটো-লক) এবং প্রোফাইল থেকে নাম, ছবি ও পিন পরিবর্তন করলে সব জায়গায় সিংক হবে।'
                              : 'Submit daily attendance and update your profile photo, name, or PIN seamlessly.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {isSubAdmin && (
                    <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/60 shadow-sm space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                            <Shield className="w-4.5 h-4.5" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                              {isBn ? 'সাব-অ্যাডমিন অনুমোদিত অনুমতি' : 'Sub-Admin Approved Permissions'}
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {isBn ? 'অ্যাডমিন প্রদত্ত সক্রিয় দায়িত্বসমূহ' : 'Active permissions assigned by Admin'}
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs pt-1">
                        {SUB_ADMIN_PERMISSION_ITEMS.map((item) => {
                          const allowed = hasSubAdminPermission(user, item.key);
                          return (
                            <div
                              key={item.key}
                              className={`flex items-center gap-1.5 ${
                                allowed ? 'text-slate-800 dark:text-slate-200 font-semibold' : 'text-slate-400 dark:text-slate-500 line-through'
                              }`}
                            >
                              {allowed ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              ) : (
                                <X className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                              )}
                              <span>{isBn ? item.labelBn : item.labelEn}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* Visitor Profile Card */
                <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm text-center space-y-4">
                  <div className="w-20 h-20 mx-auto rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center border-2 border-rose-400">
                    <User className="w-9 h-9 text-slate-500 dark:text-slate-300" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {isBn ? 'সম্মানিত ভিজিটর' : 'Visitor Mode'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isBn
                        ? 'আপনি বর্তমানে ভিজিটর হিসেবে অ্যাপটি দেখছেন। আপনার প্রোফাইলের নাম, ছবি, পাসওয়ার্ড / পিন এবং একাউন্ট বাইন্ডিং ব্যবহার করতে অনুগ্রহ করে লগইন অথবা রেজিস্ট্রেশন করুন।'
                        : 'You are viewing the app as a visitor. Please login or register to customize your profile, photo, PIN, and account recovery binding.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sticky Bottom Login / Logout Button */}
          <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 py-3.5">
            <div className="w-full max-w-2xl mx-auto">
              {isLoggedIn ? (
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    onLogout();
                  }}
                  className="w-full min-h-[48px] py-3 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-rose-600/25 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{isBn ? 'লগআউট করুন' : 'Logout'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    if (onOpenLogin) onOpenLogin();
                  }}
                  className="w-full min-h-[48px] py-3 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-rose-600/25 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{isBn ? 'লগইন / রেজিস্ট্রেশন করুন' : 'Login / Register'}</span>
                </button>
              )}
            </div>
          </div>
        </>
      ) : (
        /* Full Menu & Profile Content */
        <div className={isTabMode ? "px-4 py-4 space-y-4 pb-3" : "flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-8"}>
        {/* User Card: Clean, High-Contrast with One Distinct Edit Button */}
        {isLoggedIn ? (
          <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <div className="flex items-center gap-3.5">
              {/* Profile Avatar */}
              <div className="relative group shrink-0">
                <div className={`w-16 h-16 rounded-full p-0.5 shadow-md overflow-hidden flex items-center justify-center ${
                  isAdmin 
                    ? 'bg-gradient-to-tr from-[#D32F2F] to-[#FF9800] shadow-rose-500/20' 
                    : 'bg-gradient-to-tr from-blue-600 to-indigo-600 shadow-blue-500/20'
                }`}>
                  {displayAvatar ? (
                    <img src={displayAvatar} alt="Profile" className="w-full h-full object-cover rounded-full" />
                  ) : (
                    <div className="w-full h-full rounded-full bg-white dark:bg-slate-900 flex items-center justify-center text-2xl font-black text-[#E52E2E]">
                      {userName.slice(0, 1) || (isAdmin ? (isBn ? 'প্র' : 'P') : 'U')}
                    </div>
                  )}
                </div>
              </div>

              {/* Info & Badges */}
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {userName}
                </h3>

                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex items-center gap-1 font-mono">
                  <Smartphone className="w-3 h-3 text-slate-400" />
                  <span>{user?.phone || '০১৭৭৭৮৭৭২০৭'}</span>
                </p>

                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                  {isAdmin ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/50">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{isBn ? 'ভেরিফায়েড অ্যাডমিন' : 'Verified Admin'}</span>
                    </span>
                  ) : isSubAdmin ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/60">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{isBn ? 'ভেরিফায়েড সাব-অ্যাডমিন' : 'Verified Sub-Admin'}</span>
                    </span>
                  ) : isStaff ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300 border border-teal-200/60">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{isBn ? 'স্টাফ (পুরো অ্যাপ ও হাজিরা)' : 'Staff (Full App & Attendance)'}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200/50">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{isBn ? 'নিবন্ধিত সম্মানিত সদস্য (শুধু দেখা)' : 'Registered Member (Read-Only)'}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
                    <Lock className="w-2.5 h-2.5 text-emerald-600" />
                    <span>{isBn ? `১ ডিভাইস (${getDeviceLabel()})` : `1-Device (${getDeviceLabel()})`}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Account Binding Status (New) */}
            <div className="mt-4 p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800/60">
              <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2.5 flex items-center gap-1.5">
                <Layers className="w-3 h-3" />
                <span>{isBn ? 'একাউন্ট বাইন্ডিং' : 'Account Binding'}</span>
              </h4>
              <div className="grid grid-cols-2 gap-2">
                {/* Phone status */}
                <div className={`p-2 rounded-xl border flex flex-col gap-1 ${user?.phone ? 'bg-emerald-50/30 border-emerald-100 dark:bg-emerald-900/10' : 'bg-rose-50/30 border-rose-100 dark:bg-rose-900/10'}`}>
                   <div className="flex items-center gap-1.5">
                     <Smartphone className={`w-3 h-3 ${user?.phone ? 'text-emerald-500' : 'text-rose-500'}`} />
                     <span className="text-[9px] font-bold text-slate-500">{isBn ? 'মোবাইল' : 'Phone'}</span>
                   </div>
                   <div className="flex items-center justify-between">
                     <span className="text-[10px] font-black truncate">{user?.phone || '...'}</span>
                     {user?.phone ? <CheckCircle2 className="w-3 h-3 text-emerald-500" /> : <AlertCircle className="w-3 h-3 text-rose-500" />}
                   </div>
                </div>
                {/* Gmail status */}
                <div className={`p-2 rounded-xl border flex flex-col gap-1 ${user?.gmail ? 'bg-blue-50/30 border-blue-100 dark:bg-blue-900/10' : 'bg-amber-50/30 border-amber-100 dark:bg-amber-900/10'}`}>
                   <div className="flex items-center gap-1.5">
                     <Cloud className={`w-3 h-3 ${user?.gmail ? 'text-blue-500' : 'text-amber-500'}`} />
                     <span className="text-[9px] font-bold text-slate-500">{isBn ? 'জিমেইল' : 'Gmail'}</span>
                   </div>
                   <div className="flex items-center justify-between">
                     <span className="text-[10px] font-black truncate max-w-[90px]">{user?.gmail || (isBn ? 'সংযুক্ত নেই' : 'None')}</span>
                      {user?.gmail ? <CheckCircle2 className="w-3 h-3 text-blue-500" /> : <AlertCircle className="w-3 h-3 text-amber-500" />}
                   </div>
                </div>
              </div>
            </div>

            {/* SINGLE CLEAN EDIT BUTTON: Opens the 2-option modal (No duplicate rows!) */}
            <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => handleOpenEditModal('info')}
                className="w-full py-2.5 px-3 rounded-2xl bg-gradient-to-r from-rose-500/10 via-orange-500/10 to-amber-500/10 hover:from-rose-500/20 hover:to-orange-500/20 text-[#E52E2E] dark:text-rose-400 border border-rose-200/70 dark:border-rose-900/50 text-xs font-bold flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer shadow-xs"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{isBn ? 'প্রোফাইল তথ্য ও পিন পরিবর্তন করুন' : 'Edit Profile Info & PIN'}</span>
              </button>
            </div>
          </div>
        ) : (
          /* Visitor Mode Card */
          <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden border-2 border-rose-400 shrink-0">
                <span className="text-2xl">👤</span>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isBn ? 'সম্মানিত ভিজিটর' : 'Visitor Mode'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isBn ? 'সকল ফিচারের জন্য লগইন বা রেজিস্ট্রেশন করুন' : 'Login or register for full features'}
                </p>
              </div>
            </div>

            <button
              onClick={() => {
                sounds.playTap();
                if (onOpenLogin) onOpenLogin();
              }}
              className="px-3.5 py-2 rounded-xl bg-[#E52E2E] text-white text-xs font-bold flex items-center gap-1 shadow-sm active:scale-95 transition-all cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{isBn ? 'লগইন' : 'Login'}</span>
            </button>
          </div>
        )}

        {/* Clean Settings and Tools Menu */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          
          {/* Language Switcher Row */}
          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {t.language}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isBn ? 'ভাষা পরিবর্তন করুন (বাংলা/English)' : 'Switch app language'}
                </p>
              </div>
            </div>

            <div className="flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <button
                onClick={() => {
                  sounds.playTap();
                  onLanguageChange('bn');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-[#E52E2E] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                বাংলা
              </button>
              <button
                onClick={() => {
                  sounds.playTap();
                  onLanguageChange('en');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  lang === 'en'
                    ? 'bg-[#E52E2E] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                ENG
              </button>
            </div>
          </div>

          {/* Automated App Report Row (Monthly & Annual Full App Report) */}
          {onOpenAppReport && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onOpenAppReport();
              }}
              className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-[#E52E2E] dark:text-rose-400 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {isBn ? 'রিপোর্ট' : 'Report'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isBn
                      ? 'পুরো অ্যাপের মাসিক ও বাৎসরিক পূর্ণাঙ্গ হিসাব ও ডাউনলোড'
                      : 'Full app monthly & annual automated report & export'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          )}

          {/* Universal User Directory & Activity Log Row (For General Users, Staff, Sub-Admins & Visitors; Admin has full control row below) */}
          {!isAdmin && onOpenUserManagement && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onOpenUserManagement();
              }}
              className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                    <span>{isBn ? 'ব্যবহারকারী তালিকা ও অ্যাক্টিভিটি' : 'User List & Activity'}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>
                        {isBn
                          ? `${toBengaliNumber(liveRegisteredUsersCount)} জন সক্রিয়`
                          : `${liveRegisteredUsersCount} Active`}
                      </span>
                    </span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {isBn
                      ? 'অ্যাপ চালুর সময়, IP এড্রেস ও সর্বশেষ ব্যবহারের লগ দেখুন'
                      : 'View app launch time, IP address & last active logs'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          )}

          {/* Staff Role Full-View + Attendance Notice Card */}
          {isStaff && (
            <div className="p-4 bg-gradient-to-r from-teal-50/70 to-emerald-50/40 dark:from-teal-950/20 dark:to-emerald-950/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
                    <Shield className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {isBn ? 'স্টাফ অ্যাকাউন্ট সুবিধা (পুরো অ্যাপ ও হাজিরা)' : 'Staff Account (Full App View & Attendance)'}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {isBn
                        ? 'সাধারণ ইউজারদের মতো পুরো অ্যাপের সব অপশন ভিজিট ও দেখতে পারবেন এবং "স্টাফ হাজিরা ও ছুটি" অপশনে নিজের হাজিরা দিতে (৫ মিনিট পর অটো-লক) ও প্রোফাইল থেকে নিজের পিন পরিবর্তন করতে পারবেন।'
                        : 'Browse and view the entire app freely like regular users, submit your own attendance (auto-locks after 5 minutes), and change your own PIN.'}
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-teal-200/80 text-teal-900 dark:bg-teal-900/60 dark:text-teal-200 shrink-0">
                  {isBn ? 'পুরো অ্যাপ ও হাজিরা' : 'Full View & Attendance'}
                </span>
              </div>
            </div>
          )}

          {/* Sub-Admin Control & Permissions Info Card (Dynamically driven by Admin permissions) */}
          {isSubAdmin && (
            <div className="p-4 bg-gradient-to-r from-amber-50/70 to-orange-50/40 dark:from-amber-950/20 dark:to-orange-950/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                    <Shield className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {isBn ? 'সাব-অ্যাডমিন অনুমোদিত ডেটা এন্ট্রি' : 'Sub-Admin Entry Permissions'}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {isBn
                        ? 'পুরো অ্যাপ ভিউ করা যাবে; চালু থাকা অপশনে ডেটা এন্ট্রি ও নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট/স্থায়ী মুছে ফেলা যাবে।'
                        : 'Full app view enabled; add entries in permitted modules and edit/delete/permanently remove own entries within 30 mins.'}
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                  {isBn ? 'সক্রিয়' : 'Active'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] pt-1">
                {SUB_ADMIN_PERMISSION_ITEMS.map((item) => {
                  const allowed = hasSubAdminPermission(user, item.key);
                  return (
                    <div
                      key={item.key}
                      className={`flex items-center gap-1.5 ${
                        allowed ? 'text-slate-800 dark:text-slate-200 font-semibold' : 'text-slate-400 dark:text-slate-500 line-through'
                      }`}
                    >
                      {allowed ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <X className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      )}
                      <span>{isBn ? item.labelBn : item.labelEn}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recycle Bin Row (Main Admin + Sub-Admin with addTransactions permission for 30m own entries) */}
          {(isAdmin || (isSubAdmin && canAddTransactions(user))) && (
            <button
              onClick={() => {
                sounds.playTap();
                onOpenRecycleBin();
              }}
              className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 flex items-center justify-center">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <span>{isBn ? 'রিসাইকেল বিন' : 'Recycle Bin'}</span>
                    {recycleBinCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 tabular-nums">
                        {isBn ? toBengaliNumber(recycleBinCount) : recycleBinCount}
                      </span>
                    )}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAdmin
                      ? (isBn ? 'ডিলিট হওয়া এন্ট্রি পুনরুদ্ধার ও স্থায়ীভাবে মুছুন' : 'Restore or permanently delete items')
                      : (isBn ? 'নিজের ডিলিট করা এন্ট্রি (৩০ মিনিটে) পুনরুদ্ধার ও স্থায়ীভাবে মুছুন' : 'Restore or permanently delete own entries (30m)')}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400" />
            </button>
          )}

          {/* Admin Control Tools (Strictly for Admin) */}
          {isAdmin && (
            <>
              {/* Centralized Cloud + Google Drive Backup & Restore Row (Visible on Both Mobile & Desktop) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  if (onOpenDriveBackup) onOpenDriveBackup();
                }}
                className="flex w-full p-4 items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-emerald-50/50 to-teal-50/40 dark:from-emerald-950/20 dark:to-teal-950/20"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <Cloud className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{isBn ? 'ব্যাকআপ ও ফিরিয়ে আনা' : 'Backup & Restore'}</span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                        {isBn ? 'ক্লাউড + ড্রাইভ' : 'Cloud & Drive'}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'মোবাইল বদলালেও সব ডেটা নিরাপদে ব্যাকআপ ও রিস্টোর করুন' : 'Cross-device cloud & Google Drive backup/restore'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>
              {/* Ay-Byay & Inventory Google Sheet Dual-Sync Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  setIsSheetSyncOpen(true);
                }}
                className="flex w-full p-4 items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-sky-50/50 to-emerald-50/40 dark:from-sky-950/20 dark:to-emerald-950/20"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-xs">
                    <FileSpreadsheet className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{isBn ? 'গুগল শিট সিঙ্ক (আয়-ব্যয় ও মালামাল)' : 'Google Sheet Sync (Ay-Byay & Stock)'}</span>
                      {(isSheetSyncActive(sheetSyncCfg) || isInventorySheetSyncActive(sheetSyncCfg)) && (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                          {isBn ? 'সক্রিয়' : 'Active'}
                        </span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'আয়-ব্যয় লেনদেন ও মালামাল স্টকের গুগল শিট যুক্ত ও সিঙ্ক করুন' : 'Connect Google Sheets for Ay-Byay and inventory stock'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>
              {/* Company Dues & Collection Per-Person Google Sheet Sync Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  setIsStaffSheetOpen(true);
                }}
                className="flex w-full p-4 items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-rose-50/50 to-sky-50/40 dark:from-rose-950/20 dark:to-sky-950/20"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-xs">
                    <FileSpreadsheet className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{isBn ? 'কোম্পানি পাওনা গুগল শিট (আলাদা ট্যাব)' : 'Company Dues Sheet (Per-Person Tabs)'}</span>
                      {isStaffSheetSyncActive(staffSheetCfg) && (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                          {isBn ? 'সক্রিয়' : 'Active'}
                        </span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'প্রতিটি ব্যক্তির নামে আলাদা ট্যাবে পাওনা ও কালেকশন সিঙ্ক করুন' : 'Sync every person ledger to a separate named sheet tab'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>
              {/* User Management Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  if (onOpenUserManagement) onOpenUserManagement();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                      <span>{isBn ? 'ব্যবহারকারী ও একাউন্ট নিয়ন্ত্রণ' : 'User & Account Management'}</span>
                      <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                        {isBn ? 'এডমিন' : 'Admin'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>
                          {isBn
                            ? `${toBengaliNumber(liveRegisteredUsersCount)} জন অনলাইন`
                            : `${liveRegisteredUsersCount} Online`}
                        </span>
                      </span>
                      {pendingOtpCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500 text-white animate-pulse">
                          OTP: {isBn ? toBengaliNumber(pendingOtpCount) : pendingOtpCount}
                        </span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? `সদস্যদের রিয়েল-টাইম স্ট্যাটাস ও নিয়ন্ত্রণ (মোট ${toBengaliNumber(liveTotalUsersCount)} জন চালাচ্ছে)`
                        : `Manage members & real-time status (${liveTotalUsersCount} active total)`}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Notifications Manager Row */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenNotifications();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-[#E52E2E] flex items-center justify-center">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn ? 'নোটিফিকেশন ও বার্তা নিয়ন্ত্রণ' : 'Notifications & Broadcast'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'নতুন বার্তা পাঠান ও পরিচালনা' : 'Send notifications to customers'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* In-App Popup Notice & User Consent Manager Row */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenPopupNoticeManager?.();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                    <BellRing className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <span>{isBn ? 'পপ-আপ নোটিশ ও ইউজার সম্মতি' : 'Popup Notice & User Consent'}</span>
                      <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300">
                        {isBn ? 'নতুন' : 'New'}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? 'ইউজারদের অ্যাপে পপ-আপ নোটিশ দিন ও সম্মতি (Acknowledgement) দেখুন'
                        : 'Publish popup notices and track user acknowledgements'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Banner Ads Manager Row */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenBannerManager();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn ? 'বিজ্ঞাপন ব্যানার কন্ট্রোল (ব্রডব্যান্ড ইন্টারনেট ব্যানার)' : 'Banner Ads Control'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'মেইন পেইজের অফার ব্যানার যোগ/পরিবর্তন' : 'Manage promo carousel banners'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Footer Settings & Store/Offer/Help Customization Row */}
              <button
                onClick={() => {
                  sounds.playTap();
                  if (onOpenFooterSettings) onOpenFooterSettings();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-teal-50 dark:bg-teal-950/40 text-teal-600 flex items-center justify-center">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn ? 'স্টোর, অফার ও সাহায্য তথ্য সম্পাদনা (ফুটার)' : 'Edit Store, Offer & Help Info'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'সাইটের পেজ, ক্যাটাগরি ও অ্যাকশন লিংক পরিবর্তন করুন' : 'Customize login page store, offer & help info'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Home Hero Cover Photo, Templates & History Manager Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenHeroCoverManager?.();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{isBn ? 'মেইন পেইজের কভার ছবি ও টেমপ্লেট' : 'Home Cover Photo & Templates'}</span>
                      <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                        {isBn ? '৯টি টেমপ্লেট' : '9 Templates'}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? 'নতুন ছবি আপলোড, ৯টি টেমপ্লেট ও পুরনো ছবি তালিকা'
                        : 'Upload cover, 9 presets & saved cover history'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>

              {/* Full-App UI Design & Card Layout Studio Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenUiDesignManager?.();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div
                    style={{ backgroundColor: `${activeUiMeta.primaryHex}18`, color: activeUiMeta.primaryHex }}
                    className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                  >
                    <Layers className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{isBn ? 'পুরো অ্যাপের UI ডিজাইন ও কার্ড লেআউট' : 'Full-App UI Design & Card Studio'}</span>
                      <span
                        style={{ backgroundColor: `${activeUiMeta.primaryHex}1A`, color: activeUiMeta.primaryHex }}
                        className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full"
                      >
                        {isBn
                          ? `${toBengaliNumber(UI_DESIGN_PRESETS.length)}টি ডিজাইন`
                          : `${UI_DESIGN_PRESETS.length} Designs`}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? `সক্রিয়: ${activeUiMeta.titleBn} · ড্যাশবোর্ড কার্ড ও নেভ পরিবর্তন`
                        : `Active: ${activeUiMeta.titleEn} · Transform cards & layout`}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Login Page Templates, Logo & Bilingual Text Controller Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenLoginThemeManager?.();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-[#E52E2E] flex items-center justify-center">
                    <Palette className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                      <span>{isBn ? 'লগইন পেইজ ডিজাইন ও লোগো নিয়ন্ত্রণ' : 'Login Templates, Logo & Text'}</span>
                      <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/60 text-[#E52E2E] dark:text-rose-300">
                        {isBn
                          ? `${toBengaliNumber(LOGIN_TEMPLATES_META.length)}টি ডিজাইন`
                          : `${LOGIN_TEMPLATES_META.length} Themes`}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? 'লগইন টেমপ্লেট, কাস্টম লোগো/GIF ও বাংলা-ইংরেজি লেখা পরিবর্তন'
                        : 'Control login templates, logo/GIF & bilingual copy across devices'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Service & Notice Control Row (Admin Only) */}
              <button
                onClick={() => {
                  sounds.playTap();
                  if (onOpenServiceManager) onOpenServiceManager();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer border-b border-slate-100 dark:border-slate-800"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                      <span>{isBn ? 'অ্যাপ সেবা ও নোটিশ কন্ট্রোল' : 'App Services & Notice Control'}</span>
                      {isSystemLocked && (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white animate-pulse">
                          {isBn ? 'অ্যাপ লক চালু' : 'LOCKED'}
                        </span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn ? 'পুরো অ্যাপ লক (৭ ডিজাইন), সেবা চালু/বন্ধ ও নোটিশ' : 'Full app lock (7 styles), service toggle & notices'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>

              {/* Audit Log Row */}
              <button
                onClick={() => {
                  sounds.playTap();
                  onOpenAuditLog();
                }}
                className="w-full p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                      <span>{isBn ? 'অডিট লগ ও সিস্টেম রেকর্ড' : 'Audit Log & System Records'}</span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>
                          {isBn
                            ? `${toBengaliNumber(liveTotalUsersCount)} জন সক্রিয়`
                            : `${liveTotalUsersCount} Active`}
                        </span>
                      </span>
                      {securityThreatCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                          <span>
                            {isBn
                              ? `${toBengaliNumber(securityThreatCount)} হামলা রোধ`
                              : `${securityThreatCount} Blocked`}
                          </span>
                        </span>
                      )}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isBn
                        ? `IP লগ (${toBengaliNumber(ipLogsCount)}), হামলা সুরক্ষা (${toBengaliNumber(securityThreatCount)}) ও হিস্ট্রি`
                        : `IP Logs (${ipLogsCount}), threat shield (${securityThreatCount}) & history`}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </button>
            </>
          )}

          {/* Offline Mode & Auto-Sync Toggle Row */}
          <div className="p-4 flex items-center justify-between bg-gradient-to-r from-amber-50/40 to-orange-50/30 dark:from-amber-950/20 dark:to-orange-950/10">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${offlineMode ? 'bg-amber-500 text-white shadow-md' : 'bg-emerald-500 text-white shadow-md'}`}>
                {offlineMode ? <Cloud className="w-5 h-5" /> : <UploadCloud className="w-5 h-5" />}
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <span>{isBn ? 'অফলাইন মোড ও অটো-সিংক' : 'Offline Mode & Auto-Sync'}</span>
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${offlineMode ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'}`}>
                    {offlineMode ? (isBn ? 'অফলাইন' : 'Offline') : (isBn ? 'অনলাইন' : 'Online')}
                  </span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {offlineMode 
                    ? (isBn ? 'লোকাল ক্যাশ থেকে চলছে (নেট সংযোগ ছাড়া কাজ করুন)' : 'Running offline from local cache')
                    : (isBn ? 'নেট সংযোগ পেলেই রিয়েল ডেটা সিংক হবে' : 'Auto-syncing real data when connected')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {offlineMode && (
                <button
                  onClick={handleManualSyncNow}
                  disabled={isSyncing}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold active:scale-95 transition-all flex items-center gap-1 shadow-sm"
                >
                  {isSyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <UploadCloud className="w-3 h-3" />}
                  <span>{isBn ? 'সিংক' : 'Sync'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleToggleOfflineMode(!offlineMode)}
                className={`w-12 h-7 rounded-full transition-colors relative p-1 cursor-pointer ${
                  offlineMode ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
              >
                <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                  offlineMode ? 'translate-x-0' : 'translate-x-5'
                }`} />
              </button>
            </div>
          </div>

          {/* Sehri & Iftar 10-Min Auto-Reminder Setting Row */}
          <div className="p-4 flex items-center justify-between gap-3 bg-gradient-to-r from-emerald-50/40 to-teal-50/30 dark:from-emerald-950/15 dark:to-teal-950/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                fastingReminderEnabled
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
              }`}>
                <Bell className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                  <span>{isBn ? 'সেহরি ও ইফতার রিমাইন্ডার' : 'Sehri & Iftar Reminder'}</span>
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                    fastingReminderEnabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}>
                    {fastingReminderEnabled ? (isBn ? 'চালু' : 'ON') : (isBn ? 'বন্ধ' : 'OFF')}
                  </span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'সেহরি শেষ ও ইফতারের ১০ মিনিট আগে স্বয়ংক্রিয় নোটিফিকেশন পাঠাবে'
                    : 'Auto-notify 10 minutes before Sehri ends and Iftar'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleToggleFastingReminder(!fastingReminderEnabled)}
              aria-label={isBn ? 'সেহরি ও ইফতার রিমাইন্ডার চালু বা বন্ধ করুন' : 'Toggle Sehri & Iftar reminder'}
              className={`w-12 h-7 rounded-full transition-colors relative p-1 cursor-pointer shrink-0 ${
                fastingReminderEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                fastingReminderEnabled ? 'translate-x-5' : 'translate-x-0'
              }`} />
            </button>
          </div>

          {/* Check for Update Row (Placed at the very bottom of the list) */}
          <button
            type="button"
            onClick={handleCheckForUpdate}
            disabled={isCheckingUpdate}
            className="w-full p-4 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer bg-gradient-to-r from-sky-50/40 to-indigo-50/30 dark:from-sky-950/15 dark:to-indigo-950/10 disabled:opacity-75"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <RefreshCw className={`w-5 h-5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                  <span>{isBn ? 'চেক ফর আপডেট' : 'Check for Update'}</span>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-300 font-mono">
                    v{CURRENT_APP_VERSION}
                  </span>
                  {updateResult?.status === 'update_available' && !isUpdateSkipped(updateResult) && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300">
                      {isBn ? 'নতুন আপডেট!' : 'Update Ready'}
                    </span>
                  )}
                  {(updateResult?.status === 'up_to_date' || (updateResult?.status === 'update_available' && isUpdateSkipped(updateResult))) && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                      {isBn ? 'সর্বশেষ' : 'Latest'}
                    </span>
                  )}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isCheckingUpdate
                    ? (isBn ? 'সর্বশেষ ভার্সন যাচাই করা হচ্ছে...' : 'Checking for latest version...')
                    : (isBn ? 'অ্যাপের বর্তমান ভার্সন ও নতুন ফিচার যাচাই করুন' : 'Verify latest version and view new features')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
          </button>

          {/* Support / সহায়তা Section (AI Accounting Assistant, App Guide & Help Center) */}
          <div className="bg-slate-50/80 dark:bg-slate-950/60 px-4 pt-4 pb-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <h3 className="text-sm font-black text-slate-900 dark:text-white tracking-tight px-1">
              {isBn ? 'সহায়তা' : 'Support & Help'}
            </h3>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  onOpenAiAssistant?.();
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Sparkles className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <span>{isBn ? 'AI হিসাব সহায়ক' : 'AI Accounting Assistant'}</span>
                      <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                        AI
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {isBn ? 'সব হিসাব জানতে প্রশ্ন করুন ও নতুন এন্ট্রি লিখুন' : 'Ask ledger questions & record new entries'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  onOpenAppGuide?.();
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <BookOpen className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn ? 'অ্যাপ গাইড' : 'App Guide'}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {isBn ? 'পুরো অ্যাপের প্রতিটি ফিচারের ব্যবহারবিধি' : 'Complete guide to all app modules'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  onOpenHelpCenter?.();
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <LifeBuoy className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn ? 'হ্যাল্প সেন্টার' : 'Help Center'}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {isBn ? 'প্রশ্নোত্তর (FAQ), সমস্যা সমাধান ও হেল্পলাইন' : 'FAQs, troubleshooting & direct helpline'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleShareApp}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#0095FF] text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <Share2 className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      {isBn ? 'অ্যাপ শেয়ার' : 'Share App'}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {isBn ? 'বন্ধুদের সাথে অ্যাপ শেয়ার করুন' : 'Recommend to friends'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>
          </div>

          {/* Theme & Colour (Appearance) Row — Bottom Section */}
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setIsAppearanceModalOpen(true);
            }}
            className="w-full p-4 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-10 h-10 rounded-2xl text-white flex items-center justify-center shrink-0 shadow-xs"
                style={{
                  background: `linear-gradient(135deg, ${activeAccentPreset.gradientFrom}, ${activeAccentPreset.gradientTo})`
                }}
              >
                <Palette className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {isBn ? 'থিম ও কালার' : 'Theme & Colour'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {isBn
                    ? `মোড: ${
                        appearanceSettings.style === 'system'
                          ? 'সিস্টেম'
                          : appearanceSettings.style === 'dark'
                            ? 'ডার্ক'
                            : appearanceSettings.style === 'real_black'
                              ? 'রিয়েল ব্ল্যাক'
                              : 'লাইট'
                      } · কালার: ${activeAccentPreset.nameBn}`
                    : `Style: ${
                        appearanceSettings.style === 'real_black'
                          ? 'Real Black'
                          : appearanceSettings.style
                      } · ${activeAccentPreset.nameEn}`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="w-4 h-4 rounded-full border border-white dark:border-slate-800 shadow-xs"
                style={{ backgroundColor: activeAccentPreset.primary }}
              />
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </div>
          </button>

          {/* About Software Row — Very Bottom below Theme & Colour */}
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setIsAboutAppModalOpen(true);
            }}
            className="w-full p-4 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Info className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {isBn ? 'অ্যাপ সম্পর্কে (About)' : 'About App'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {isBn
                    ? 'সফটওয়্যারের বিবরণ · ডেভেলপার: Md Riad Mia'
                    : 'Software overview · Dev: Md Riad Mia'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
          </button>
        </div>

        {/* Login / Logout Button */}
        <div className="pt-2">
          {isLoggedIn ? (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onLogout();
              }}
              className="w-full min-h-[46px] py-3.5 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-rose-600/30 hover:opacity-95 active:scale-98 transition-all cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{isBn ? 'লগআউট' : 'Logout'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                if (onOpenLogin) onOpenLogin();
              }}
              className="w-full min-h-[46px] py-3.5 rounded-2xl bg-[#E52E2E] hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-rose-600/30 hover:opacity-95 active:scale-98 transition-all cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{isBn ? 'লগইন / রেজিস্ট্রেশন করুন' : 'Login / Register'}</span>
            </button>
          )}
        </div>
      </div>
      )}

      {/* ============================================================== */}
      {/* 2-OPTION PROFILE EDIT MODAL:                                   */}
      {/* 1. নাম, ছবি ও নাম্বার পরিবর্তন                                    */}
      {/* 2. পাসওয়ার্ড / পিন পরিবর্তন                                       */}
      {/* ============================================================== */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
            
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-rose-500 to-orange-500 flex items-center justify-center text-white shadow-md">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBn ? 'প্রোফাইল সেটিংস ও সম্পাদনা' : 'Profile Settings & Edit'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isBn ? 'নিচের ৩ টি অপশন থেকে নির্বাচন করুন' : 'Select one of the 3 options below'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* THREE CLEAR OPTIONS (TABS) */}
            <div className="px-5 pt-3 pb-2 bg-slate-50/80 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-3 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {/* Option A: Name, Photo, Phone */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setEditTab('info');
                    setEditError('');
                    setModalSuccessMsg('');
                  }}
                  className={`py-2 px-1.5 rounded-xl text-[10px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    editTab === 'info'
                      ? 'bg-[#E52E2E] text-white shadow-md shadow-rose-600/30'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span className="truncate">{isBn ? '১. প্রোফাইল' : '1. Profile'}</span>
                </button>

                {/* Option B: PIN & Password */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setEditTab('security');
                    setEditError('');
                    setModalSuccessMsg('');
                  }}
                  className={`py-2 px-1.5 rounded-xl text-[10px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    editTab === 'security'
                      ? 'bg-[#E52E2E] text-white shadow-md shadow-rose-600/30'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span className="truncate">{isBn ? '২. পিন' : '2. PIN'}</span>
                </button>

                {/* Option C: Account Binding */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setEditTab('binding');
                    setEditError('');
                    setModalSuccessMsg('');
                  }}
                  className={`py-2 px-1.5 rounded-xl text-[10px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    editTab === 'binding'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span className="truncate">{isBn ? '৩. বাইন্ডিং' : '3. Binding'}</span>
                </button>
              </div>
            </div>

            {/* Modal Body Container */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Error Alert Box */}
              {editError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300 font-semibold animate-in shake duration-200">
                  <AlertCircle className="w-4 h-4 shrink-0 text-[#E52E2E]" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Success Alert Box */}
              {modalSuccessMsg && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300 font-semibold animate-in zoom-in-95 duration-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{modalSuccessMsg}</span>
                </div>
              )}

              {/* ==================================================== */}
              {/* TAB 1: নাম, ছবি ও মোবাইল নাম্বার পরিবর্তন               */}
              {/* ==================================================== */}
              {editTab === 'info' && (
                <form onSubmit={handleSavePersonalInfo} className="space-y-4">
                  {/* Photo Upload Section */}
                  <div className="flex flex-col items-center justify-center pb-1">
                    <div className="relative group">
                      <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-rose-500 to-orange-500 p-0.5 shadow-lg overflow-hidden flex items-center justify-center">
                        {editAvatar ? (
                          <img src={editAvatar} alt="Avatar preview" className="w-full h-full object-cover rounded-full" />
                        ) : (
                          <div className="w-full h-full rounded-full bg-white dark:bg-slate-800 flex items-center justify-center text-3xl font-black text-[#E52E2E]">
                            {editName.slice(0, 1) || '👤'}
                          </div>
                        )}
                      </div>

                      <label className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white cursor-pointer transition-opacity">
                        <Camera className="w-6 h-6 mb-0.5" />
                        <span className="text-[10px] font-bold">{isBn ? 'ছবি পরিবর্তন' : 'Change'}</span>
                        <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                      </label>
                    </div>

                    <label className="mt-2 text-xs font-bold text-[#E52E2E] dark:text-rose-400 flex items-center gap-1.5 cursor-pointer hover:underline">
                      <Camera className="w-3.5 h-3.5" />
                      <span>{isBn ? 'নতুন ছবি আপলোড করুন' : 'Upload New Photo'}</span>
                      <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                    </label>
                  </div>

                  {/* Full Name Input */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      {isBn ? 'পূর্ণ নাম (সদস্য বা এডমিন নাম)' : 'Full Name'}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder={isBn ? 'যেমন: মো: রিয়াদ মিয়া' : 'e.g. John Doe'}
                        className="w-full pl-10 pr-3 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#E52E2E] font-medium"
                        required
                      />
                    </div>
                  </div>

                  {/* Mobile Number Input */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      {isBn ? 'মোবাইল নাম্বার' : 'Mobile Number'}
                    </label>
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        data-1password-type="off"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className="w-full pl-10 pr-3 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#E52E2E] font-mono"
                        required
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {isBn ? 'লগইন করার জন্য আপনার এই মোবাইল নাম্বারটি ব্যবহার করা হবে' : 'This phone number is used for logging into your account'}
                    </p>
                  </div>

                  {/* Action Buttons for Tab 1 */}
                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(false)}
                      className="flex-1 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 cursor-pointer"
                    >
                      {isBn ? 'বাতিল' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="flex-1 py-3 rounded-xl bg-gradient-to-r from-rose-600 to-orange-600 hover:from-rose-500 hover:to-orange-500 text-white text-xs font-bold shadow-md shadow-rose-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'}</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>{isBn ? 'তথ্য সংরক্ষণ করুন' : 'Save Personal Info'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* ==================================================== */}
              {/* TAB 2: পাসওয়ার্ড / পিন পরিবর্তন                           */}
              {/* ==================================================== */}
              {editTab === 'security' && (
                <form onSubmit={handleSaveSecurityPin} className="space-y-4">
                  {/* Security Banner Notice */}
                  <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/40 flex items-start gap-2.5">
                    <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                        {isBn ? 'লগইন সিকিউরিটি ও পিন কোড' : 'Secure Login PIN'}
                      </p>
                      <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 mt-0.5 leading-relaxed">
                        {isBn 
                          ? 'একাউন্টের নিরাপত্তা নিশ্চিত করতে ৪ বা ততোধিক সংখ্যার নতুন পিন কোড লিখুন এবং নিশ্চিত করুন।' 
                          : 'Set a new secure 4+ digit PIN to protect your account.'}
                      </p>
                    </div>
                  </div>

                  {/* Registered Phone Badge */}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {isBn ? 'যে একাউন্টের পিন পরিবর্তন হচ্ছে:' : 'Account ID:'}
                    </span>
                    <span className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                      {user?.phone || '০১৭৭৭৮৭৭২০৭'}
                    </span>
                  </div>

                  {/* New PIN Input */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      {isBn ? 'নতুন পাসওয়ার্ড বা পিন কোড *' : 'New PIN Code *'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        data-1password-type="off"
                        style={{ WebkitTextSecurity: showNewPin ? 'none' : 'disc' } as any}
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value)}
                        placeholder={isBn ? 'নতুন পিন লিখুন (৪-৮ সংখ্যা)' : 'Enter new PIN (4-8 digits)'}
                        className="w-full pl-10 pr-10 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#E52E2E] font-mono tracking-widest"
                        required
                        minLength={4}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPin(!showNewPin)}
                        className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showNewPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {isBn ? 'কমপক্ষে ৪ সংখ্যার গোপনীয় পিন দিন' : 'Minimum 4 digits required'}
                    </p>
                  </div>

                  {/* Confirm New PIN Input */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      {isBn ? 'নতুন পিন পুনরায় লিখুন (নিশ্চিতকরণ) *' : 'Confirm New PIN *'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        data-1password-type="off"
                        style={{ WebkitTextSecurity: showConfirmPin ? 'none' : 'disc' } as any}
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value)}
                        placeholder={isBn ? 'পুনরায় নতুন পিনটি লিখুন' : 'Re-type new PIN'}
                        className="w-full pl-10 pr-10 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-[#E52E2E] font-mono tracking-widest"
                        required
                        minLength={4}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPin(!showConfirmPin)}
                        className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showConfirmPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {newPin && confirmPin && newPin !== confirmPin && (
                      <p className="text-[10px] text-rose-500 font-bold mt-1">
                        {isBn ? 'পিন দুটি মিলছে না!' : 'PINs do not match!'}
                      </p>
                    )}
                    {newPin && confirmPin && newPin === confirmPin && (
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mt-1 flex items-center gap-1">
                        <Check className="w-3 h-3" />
                        <span>{isBn ? 'পিন মিলেছে' : 'PIN matches'}</span>
                      </p>
                    )}
                  </div>

                  {/* Action Buttons for Tab 2 */}
                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(false)}
                      className="flex-1 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 cursor-pointer"
                    >
                      {isBn ? 'বাতিল' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="flex-1 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-rose-600 hover:from-indigo-500 hover:to-rose-500 text-white text-xs font-bold shadow-md shadow-indigo-600/30 flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isBn ? 'সংরক্ষণ হচ্ছে...' : 'Updating...'}</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>{isBn ? 'নতুন পিন সংরক্ষণ করুন' : 'Save New PIN'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* ==================================================== */}
              {/* TAB 3: Account Binding (New)                           */}
              {/* ==================================================== */}
              {editTab === 'binding' && (
                <div className="space-y-5">
                  {/* Binding Info Banner */}
                  <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/40 flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/60 flex items-center justify-center shrink-0">
                      <Layers className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-blue-900 dark:text-blue-200">
                        {isBn ? 'একাউন্ট বাইন্ডিং ও রিকভারি' : 'Account Binding & Recovery'}
                      </p>
                      <p className="text-[11px] text-blue-700/80 dark:text-blue-300/80 mt-1 leading-relaxed">
                        {isBn 
                          ? 'আপনার একাউন্টের সাথে জিমেইল এবং মোবাইল নাম্বার বাইন্ড (সংযুক্ত) করে রাখুন। এতে মোবাইল হারালে বা অ্যাপ ডিলেট হলেও ডাটা রিকভারি সহজ হবে।' 
                          : 'Bind your Gmail and Mobile number to your account for easy data recovery across devices.'}
                      </p>
                    </div>
                  </div>

                  {/* Binding Status List */}
                  <div className="space-y-3">
                    {/* Phone Binding Row */}
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${user?.phone ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                          <Smartphone className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">{isBn ? 'মোবাইল নাম্বার' : 'Mobile Phone'}</p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">{user?.phone || (isBn ? 'সংযুক্ত নেই' : 'Not Linked')}</p>
                        </div>
                      </div>
                      {user?.phone ? (
                        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60">
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">{isBn ? 'সংযুক্ত' : 'Bound'}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            sounds.playTap();
                            setEditTab('info');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-[10px] font-bold active:scale-95 transition-all cursor-pointer"
                        >
                          {isBn ? 'সংযুক্ত করুন' : 'Bind Phone'}
                        </button>
                      )}
                    </div>

                    {/* Gmail Binding Row */}
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${user?.gmail ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400'}`}>
                          <Cloud className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">{isBn ? 'গুগল (জিমেইল)' : 'Google (Gmail)'}</p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[120px]">{user?.gmail || (isBn ? 'সংযুক্ত নেই' : 'Not Linked')}</p>
                        </div>
                      </div>
                      {user?.gmail ? (
                        <div className="flex flex-col items-end gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                setIsSaving(true);
                                const result = await signInWithGoogleDrive();
                                if (result.user.email && onBindMethods) {
                                  await onBindMethods({ gmail: result.user.email });
                                  setModalSuccessMsg(isBn ? `জিমেইল সফলভাবে পরিবর্তন করা হয়েছে (${result.user.email})` : `Gmail changed to ${result.user.email}`);
                                  sounds.playSuccess();
                                }
                              } catch (err: any) {
                                setEditError(err.message || (isBn ? 'জিমেইল সংযোগ ব্যর্থ হয়েছে' : 'Gmail linking failed'));
                              } finally {
                                setIsSaving(false);
                              }
                            }}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-900/60 cursor-pointer active:scale-95 transition-all text-left shadow-2xs"
                            title={isBn ? 'অন্য জিমেইল পরিবর্তন করতে ক্লিক করুন' : 'Click to change Gmail account'}
                          >
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                              {isBn ? 'প্রত্যাশা ডিজিটাল পোর্টালে সংযুক্ত' : 'Linked to Protyasha Digital Portal'}
                            </span>
                            <RefreshCw className="w-2.5 h-2.5 text-emerald-600" />
                          </button>
                          <span className="text-[9px] text-slate-500 font-mono truncate max-w-[150px]">{user.gmail}</span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-end gap-1.5">
                          <button 
                            onClick={async () => {
                              try {
                                setIsSaving(true);
                                const result = await signInWithGoogleDrive();
                                if (result.user.email && onBindMethods) {
                                  await onBindMethods({ gmail: result.user.email });
                                  setModalSuccessMsg(isBn ? 'জিমেইল সফলভাবে সংযুক্ত হয়েছে!' : 'Gmail linked successfully!');
                                  sounds.playSuccess();
                                }
                              } catch (err: any) {
                                setEditError(err.message || (isBn ? 'জিমেইল সংযোগ ব্যর্থ হয়েছে' : 'Gmail linking failed'));
                              } finally {
                                setIsSaving(false);
                              }
                            }}
                            disabled={isSaving}
                            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold active:scale-95 transition-all flex items-center gap-1 disabled:opacity-50"
                          >
                            {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <UploadCloud className="w-3 h-3" />}
                            <span>{isBn ? 'কানেক্ট জিমেইল' : 'Connect Gmail'}</span>
                          </button>
                          <span className="text-[9px] text-amber-600 dark:text-amber-400 font-medium max-w-[150px] text-right">
                            {isBn ? 'ওয়ার্নিং আসলে Continue ক্লিক করুন' : 'Click Continue if warning shows'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      onClick={() => setIsEditModalOpen(false)}
                      className="w-full py-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 cursor-pointer transition-colors"
                    >
                      {isBn ? 'বন্ধ করুন' : 'Close Settings'}
                    </button>
                  </div>
                </div>
              )}

            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* APP UPDATE CHECK & NEW FEATURES MODAL                          */}
      {/* ============================================================== */}
      {isUpdateModalOpen && updateResult && (
        <div className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-md ${
                  updateResult.status === 'update_available'
                    ? 'bg-gradient-to-tr from-rose-500 to-amber-500'
                    : updateResult.status === 'offline'
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-tr from-emerald-500 to-teal-600'
                }`}>
                  {updateResult.status === 'update_available' ? (
                    <Download className="w-5 h-5" />
                  ) : updateResult.status === 'offline' ? (
                    <AlertCircle className="w-5 h-5" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'অ্যাপ আপডেট ও ভার্সন তথ্য' : 'App Update & Version Info'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {isBn ? `বর্তমান ভার্সন: v${updateResult.currentVersion}` : `Current: v${updateResult.currentVersion}`}
                    {updateResult.latestVersion !== updateResult.currentVersion && (
                      <span> → v{updateResult.latestVersion}</span>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsUpdateModalOpen(false);
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 overflow-y-auto">
              {isAdmin && (
                <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/65 space-y-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-600" />
                    <h4 className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                      {isBn ? 'অ্যাডমিন ইন-অ্যাপ আপডেট প্রকাশ প্যানেল' : 'Admin In-App Update Publishing Panel'}
                    </h4>
                  </div>
                  {(updateResult.cloudAheadVersion || updateResult.status === 'update_available') && (
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-amber-300 dark:border-amber-700 space-y-2">
                      <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                        {isBn
                          ? `ক্লাউডে v${updateResult.cloudAheadVersion || updateResult.latestVersion} (বিল্ড ${updateResult.cloudAheadBuildNumber ?? updateResult.latestBuildNumber}) সেট আছে, কিন্তু এই অ্যাপের কোড বিল্ড v${CURRENT_APP_VERSION}। সব ডিভাইসে "সর্বশেষ ভার্সন" দেখাতে নিচের বাটনে চাপুন।`
                          : `Cloud has v${updateResult.cloudAheadVersion || updateResult.latestVersion} (build ${updateResult.cloudAheadBuildNumber ?? updateResult.latestBuildNumber}), while running code is v${CURRENT_APP_VERSION}. Sync cloud to match this build.`}
                      </p>
                      <button
                        type="button"
                        disabled={isPublishingUpdate}
                        onClick={async () => {
                          setIsPublishingUpdate(true);
                          sounds.playTap();
                          try {
                            await safeSetDoc(doc(db, 'settings', 'app_version'), {
                              ...CURRENT_RELEASE_INFO,
                              updatedAt: new Date().toISOString()
                            });
                            setUpdateResult({
                              status: 'up_to_date',
                              currentVersion: CURRENT_APP_VERSION,
                              latestVersion: CURRENT_APP_VERSION,
                              currentBuildNumber: CURRENT_BUILD_NUMBER,
                              latestBuildNumber: CURRENT_BUILD_NUMBER,
                              hasNewFeatures: false,
                              releaseInfo: CURRENT_RELEASE_INFO,
                              checkedAt: Date.now()
                            });
                            setSuccessToastMessage(
                              isBn
                                ? `ক্লাউড ভার্সন সফলভাবে v${CURRENT_APP_VERSION}-এ সিংক হয়েছে!`
                                : `Cloud version synced to v${CURRENT_APP_VERSION}!`
                            );
                            setShowSuccessToast(true);
                            sounds.playSuccess();
                          } catch {
                            setSuccessToastMessage(isBn ? 'ক্লাউড ভার্সন সিংক ব্যর্থ হয়েছে' : 'Failed to sync cloud version');
                            setShowSuccessToast(true);
                          } finally {
                            setIsPublishingUpdate(false);
                          }
                        }}
                        className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isBn ? `বর্তমান ভার্সনে সিংক করুন (v${CURRENT_APP_VERSION})` : `Sync Cloud to v${CURRENT_APP_VERSION}`}</span>
                      </button>
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isBn ? 'নতুন ভার্সন নম্বর (যেমন: 2.6.4)' : 'New Version (e.g. 2.6.4)'}
                    </label>
                    <input
                      type="text"
                      value={adminNewVersion}
                      onChange={(e) => setAdminNewVersion(e.target.value)}
                      placeholder="2.6.4"
                      className="w-full h-9 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isBn ? 'আপডেটের বিবরণ / ফিচারসমূহ (প্রতি লাইনে একটি)' : 'Release Features (one per line)'}
                    </label>
                    <textarea
                      rows={2}
                      value={adminNewFeatures}
                      onChange={(e) => setAdminNewFeatures(e.target.value)}
                      placeholder={isBn ? 'নতুন ফিচার, স্পিড অপ্টিমাইজেশন ও বাগ ফিক্স...' : 'New features, speed optimizations & bug fixes...'}
                      className="w-full p-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {isBn ? 'সরাসরি APK ফাইল বা কোড প্যাকেজ (.apk / .zip / .json)' : 'Direct APK File or Code Package (.apk / .zip / .json)'}
                    </label>
                    <input
                      type="file"
                      accept=".apk,.zip,.json"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setIsReadingUpdatePackage(true);
                        setUpdatePackageError('');
                        try {
                          const parsed = await parseUpdatePackageFile(file);
                          setSelectedUpdatePackage(parsed);
                          if (parsed.isApk) {
                            setAdminApkFileName(file.name);
                            setAdminApkSizeBytes(file.size);
                            const vMatch = file.name.match(/v?(\d+\.\d+\.\d+)/i);
                            if (vMatch && vMatch[1]) {
                              setAdminNewVersion(vMatch[1]);
                            }
                            await saveApkFileLocally(file, file.name, adminNewVersion, adminApkUrl);
                            setSuccessToastMessage(
                              isBn
                                ? `APK প্যাকেজ লোড হয়েছে: ${file.name} (${formatApkSize(file.size)})`
                                : `APK package loaded: ${file.name} (${formatApkSize(file.size)})`
                            );
                          } else if (parsed.manifest) {
                            setAdminNewVersion(parsed.manifest.version);
                            const feats = isBn ? parsed.manifest.featuresBn : parsed.manifest.featuresEn;
                            if (feats.length > 0) {
                              setAdminNewFeatures(feats.join('\n'));
                            }
                            if (parsed.manifest.apkUrl) {
                              setAdminApkUrl(parsed.manifest.apkUrl);
                            }
                            setSuccessToastMessage(
                              isBn
                                ? `${parsed.isZip ? 'জিপ প্যাকেজ' : 'JSON'} লোড হয়েছে: ${file.name}${parsed.manifest ? ` (v${parsed.manifest.version})` : ''}`
                                : `Package loaded: ${file.name}${parsed.manifest ? ` (v${parsed.manifest.version})` : ''}`
                            );
                          } else {
                            setSuccessToastMessage(
                              isBn ? `প্যাকেজ ফাইল লোড হয়েছে: ${file.name}` : `Package loaded: ${file.name}`
                            );
                          }
                          setShowSuccessToast(true);
                          sounds.playSuccess();
                        } catch (err: any) {
                          setSelectedUpdatePackage(null);
                          const errMsg = err?.message || (isBn ? 'ফাইল পড়া যায়নি' : 'Could not read file');
                          setUpdatePackageError(errMsg);
                          setSuccessToastMessage(errMsg);
                          setShowSuccessToast(true);
                        } finally {
                          setIsReadingUpdatePackage(false);
                        }
                      }}
                      className="w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-amber-100 file:text-amber-800 dark:file:bg-amber-900 dark:file:text-amber-200 cursor-pointer"
                    />
                    {isReadingUpdatePackage && (
                      <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{isBn ? 'ফাইল যাচাই করা হচ্ছে...' : 'Inspecting package...'}</span>
                      </p>
                    )}
                    {updatePackageError && (
                      <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                        {updatePackageError}
                      </p>
                    )}

                    {/* Direct APK Download URL Input (Optional hosting) */}
                    <div className="mt-2.5">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {isBn ? 'APK সরাসরি ডাউনলোড লিঙ্ক (ঐচ্ছিক হোস্টিং URL)' : 'Direct APK Download URL (Optional)'}
                      </label>
                      <input
                        type="url"
                        value={adminApkUrl}
                        onChange={(e) => setAdminApkUrl(e.target.value)}
                        placeholder={isBn ? 'যেমন: https://.../app.apk বা ./protyasha.apk' : 'e.g. https://.../app.apk or ./protyasha.apk'}
                        className="w-full h-8 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono placeholder:text-slate-400"
                      />
                    </div>

                    {/* Active Selected Package / APK status */}
                    {(selectedUpdatePackage || adminApkFileName || adminApkUrl) && (
                      <div className="mt-2 p-2.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-amber-300 dark:border-amber-700 text-[11px] text-slate-700 dark:text-slate-200 space-y-1 shadow-xs">
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span className="truncate flex items-center gap-1.5">
                            {selectedUpdatePackage?.isApk || adminApkFileName ? (
                              <Smartphone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : null}
                            <span>{adminApkFileName || selectedUpdatePackage?.fileName || 'Update package'}</span>
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {formatApkSize(adminApkSizeBytes || selectedUpdatePackage?.fileSizeBytes)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {adminApkUrl ? `URL: ${adminApkUrl.slice(0, 28)}...` : (isBn ? 'ডিভাইস লোকাল স্টোরেজ ও সরাসরি ডাউনলোডে প্রস্তুত' : 'Ready for direct device download')}
                          </p>
                          <div className="flex items-center gap-1 shrink-0">
                            {(adminApkUrl || adminApkFileName || selectedUpdatePackage?.isApk) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  sounds.playTap();
                                  await downloadApkFile({
                                    url: adminApkUrl,
                                    fileName: adminApkFileName || selectedUpdatePackage?.fileName || `Protyasha_v${adminNewVersion.trim()}.apk`
                                  });
                                }}
                                className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer flex items-center gap-1 shadow-xs"
                              >
                                <Download className="w-3 h-3" />
                                <span>{isBn ? 'টেস্ট' : 'Test'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUpdatePackage(null);
                                setAdminApkFileName('');
                                setAdminApkSizeBytes(0);
                                setAdminApkUrl('');
                              }}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-500 cursor-pointer"
                              title={isBn ? 'বাতিল' : 'Clear'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setIsPreviewUpdateOpen(true);
                      }}
                      className="px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-bold shadow-xs hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                    >
                      {isBn ? 'প্রিভিউ' : 'Preview'}
                    </button>
                    <button
                      type="button"
                      disabled={isPublishingUpdate}
                      onClick={async () => {
                        if (!adminNewVersion.trim()) {
                          setSuccessToastMessage(isBn ? 'দয়া করে নতুন ভার্সন নম্বর লিখুন' : 'Please enter new version number');
                          setShowSuccessToast(true);
                          return;
                        }
                        setIsPublishingUpdate(true);
                        sounds.playTap();
                        try {
                          const newBuild = Math.max(
                            Math.max(updateResult?.latestBuildNumber || CURRENT_BUILD_NUMBER, CURRENT_BUILD_NUMBER) + 1,
                            selectedUpdatePackage?.manifest?.buildNumber || 0
                          );
                          const hasApkPackage = Boolean(adminApkUrl.trim() || adminApkFileName || selectedUpdatePackage?.isApk);
                          const releaseData = {
                            version: adminNewVersion.trim(),
                            buildNumber: newBuild,
                            releaseDate: new Date().toISOString().split('T')[0],
                            titleBn: selectedUpdatePackage?.manifest?.titleBn || (isBn ? 'নতুন ইন-অ্যাপ আপডেট ও ফিচারসমূহ' : 'New In-App Update & Features'),
                            titleEn: selectedUpdatePackage?.manifest?.titleEn || 'New In-App Update & Features',
                            featuresBn: adminNewFeatures.trim() ? adminNewFeatures.split('\n').filter(Boolean) : ['সকল ইউজার ও এডমিন প্যানেলের জন্য নতুন আপডেট ও সিকিউরিটি প্যাচ।'],
                            featuresEn: selectedUpdatePackage?.manifest?.featuresEn?.length
                              ? selectedUpdatePackage.manifest.featuresEn
                              : ['New update & security patch for all users and admin panels.'],
                            ...(hasApkPackage
                              ? {
                                  apkUrl: adminApkUrl.trim() || undefined,
                                  apkFileName: adminApkFileName || selectedUpdatePackage?.fileName || `Protyasha_v${adminNewVersion.trim()}.apk`,
                                  apkSizeBytes: adminApkSizeBytes || (selectedUpdatePackage?.isApk ? selectedUpdatePackage.fileSizeBytes : undefined)
                                }
                              : {}),
                            ...(selectedUpdatePackage && !selectedUpdatePackage.isApk
                              ? {
                                  packageFileName: selectedUpdatePackage.fileName,
                                  packageSizeBytes: selectedUpdatePackage.fileSizeBytes,
                                  packageFileCount: selectedUpdatePackage.totalFiles
                                }
                              : {}),
                            updatedAt: new Date().toISOString()
                          };

                          if (selectedUpdatePackage?.apkBlob) {
                            await saveApkFileLocally(
                              selectedUpdatePackage.apkBlob,
                              adminApkFileName || selectedUpdatePackage.fileName,
                              adminNewVersion.trim(),
                              adminApkUrl.trim()
                            );
                          }

                          await safeSetDoc(doc(db, 'settings', 'app_version'), releaseData);

                          const broadcastRef = doc(db, 'settings', 'broadcast_notifications');
                          const bSnap = await getDoc(broadcastRef);
                          const existingList = bSnap.exists() && Array.isArray(bSnap.data()?.list) ? bSnap.data().list : [];
                          const newNotif = {
                            id: `notif_update_${Date.now()}`,
                            titleBn: `নতুন অ্যাপ আপডেট প্রকাশিত হয়েছে (v${adminNewVersion.trim()})${hasApkPackage ? ' [APK সহ]' : ''}`,
                            titleEn: `New App Update Published (v${adminNewVersion.trim()})${hasApkPackage ? ' [with APK]' : ''}`,
                            bodyBn: adminNewFeatures.trim() || 'নতুন সংস্করণ এবং উন্নত ফিচারসমূহ ইনস্টল করতে আপডেট করুন।',
                            bodyEn: releaseData.titleEn,
                            date: new Date().toISOString().split('T')[0],
                            timeBn: new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true }),
                            timeEn: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }),
                            timestamp: Date.now(),
                            type: 'info',
                            isGlobal: true
                          };
                          const nextBroadcasts = pruneNotificationsLast30Days([newNotif, ...existingList], MAX_CLOUD_NOTIFICATIONS);
                          await safeSetDoc(broadcastRef, { list: nextBroadcasts, updatedAt: new Date().toISOString() }, { merge: true });

                          void sendFcmNotification(
                            newNotif.titleBn,
                            newNotif.bodyBn,
                            {
                              notificationId: newNotif.id,
                              type: 'update',
                              link: '/#notifications'
                            },
                            true
                          );

                          setSelectedUpdatePackage(null);
                          setUpdatePackageError('');
                          setSuccessToastMessage(
                            isBn
                              ? `নতুন আপডেট সফলভাবে প্রকাশিত হয়েছে!${hasApkPackage ? ' (সরাসরি APK ডাউনলোড সচল)' : ''}`
                              : `New update successfully published!${hasApkPackage ? ' (Direct APK download active)' : ''}`
                          );
                          setShowSuccessToast(true);
                          setIsUpdateModalOpen(false);
                          sounds.playSuccess();
                        } catch (err) {
                          console.error('Publish update error:', err);
                          setSuccessToastMessage(isBn ? 'আপডেট প্রকাশ ব্যর্থ হয়েছে' : 'Failed to publish update');
                          setShowSuccessToast(true);
                        } finally {
                          setIsPublishingUpdate(false);
                        }
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-tr from-amber-600 to-rose-600 text-white text-xs font-bold shadow-md shadow-amber-600/30 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {isPublishingUpdate ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                      <span>{isBn ? 'নতুন আপডেট ক্লাউডে প্রকাশ করুন' : 'Publish Update to Cloud'}</span>
                    </button>
                  </div>
                </div>
              )}

              {updateResult.status === 'update_available' ? (
                <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60">
                  <p className="text-xs font-extrabold text-rose-800 dark:text-rose-200">
                    {isBn
                      ? `নতুন আপডেট (v${updateResult.latestVersion}) পাওয়া গেছে!`
                      : `New update (v${updateResult.latestVersion}) is available!`}
                  </p>
                  <p className="text-[11px] text-rose-700/90 dark:text-rose-300 mt-1">
                    {isBn
                      ? 'নতুন ফিচার ও উন্নতি পেতে নিচের বাটনে ট্যাপ করে অ্যাপটি আপডেট করুন।'
                      : 'Tap the update button below to load the latest version and new features.'}
                  </p>
                </div>
              ) : updateResult.status === 'offline' ? (
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60">
                  <p className="text-xs font-extrabold text-amber-800 dark:text-amber-200">
                    {isBn ? 'আপনি এখন অফলাইন মোডে আছেন' : 'You are currently offline'}
                  </p>
                  <p className="text-[11px] text-amber-700/90 dark:text-amber-300 mt-1">
                    {isBn
                      ? 'নতুন আপডেট যাচাই করতে ইন্টারনেট সংযোগ ও অনলাইন মোড চালু করুন।'
                      : 'Connect to the internet and turn off offline mode to check for updates.'}
                  </p>
                </div>
              ) : (
                <div className="relative overflow-hidden p-5 rounded-3xl bg-gradient-to-br from-emerald-50 via-teal-50/80 to-white dark:from-emerald-950/55 dark:via-teal-950/35 dark:to-slate-900 border border-emerald-200 dark:border-emerald-800/80 text-center shadow-sm">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/30 ring-4 ring-emerald-100 dark:ring-emerald-900/50">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h4 className="mt-3 text-base font-extrabold text-emerald-950 dark:text-emerald-100">
                    {isBn
                      ? 'আপনার অ্যাপটি সর্বশেষ ভার্সনে আপডেট করা আছে!'
                      : 'You are on the latest version!'}
                  </h4>
                  <div className="inline-flex items-center gap-1.5 mt-2 px-3 py-1 rounded-full bg-white/90 dark:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold font-mono">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>v{updateResult.currentVersion}</span>
                    <span className="opacity-50">•</span>
                    <span>{isBn ? `বিল্ড ${toBengaliNumber(updateResult.currentBuildNumber)}` : `Build ${updateResult.currentBuildNumber}`}</span>
                  </div>
                  <p className="text-[12px] leading-relaxed text-emerald-800/90 dark:text-emerald-200/85 mt-2.5">
                    {isBn
                      ? 'সব নতুন ফিচার, গতি উন্নতি ও নিরাপত্তা আপডেট সঠিকভাবে চালু আছে। ভবিষ্যতে নতুন আপডেট এলে আপনাকে জানানো হবে।'
                      : 'All new features, speed enhancements, and security patches are active. We will notify you when a new update arrives.'}
                  </p>
                  <p className="text-[10px] text-emerald-700/70 dark:text-emerald-400/70 mt-2 font-medium">
                    {isBn
                      ? `সর্বশেষ যাচাই: ${new Date(updateResult.checkedAt).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true })}`
                      : `Last checked: ${new Date(updateResult.checkedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}`}
                  </p>
                </div>
              )}

              {/* Dedicated Android APK Download Card (when APK is available) */}
              {(updateResult.releaseInfo.apkUrl || updateResult.releaseInfo.apkFileName) && (
                <div className="p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50 via-teal-50 to-emerald-100/70 dark:from-emerald-950/40 dark:via-teal-950/30 dark:to-emerald-900/30 border border-emerald-300 dark:border-emerald-800 shadow-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                        <Smartphone className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h5 className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5 flex-wrap">
                          <span>{isBn ? 'অ্যান্ড্রয়েড APK সরাসরি আপডেট' : 'Android APK Direct Update'}</span>
                          <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-200 dark:bg-emerald-800 text-emerald-900 dark:text-emerald-100 font-extrabold uppercase">
                            APK
                          </span>
                        </h5>
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-mono truncate">
                          {updateResult.releaseInfo.apkFileName || `Protyasha_v${updateResult.latestVersion}.apk`}
                          {updateResult.releaseInfo.apkSizeBytes ? ` • ${formatApkSize(updateResult.releaseInfo.apkSizeBytes)}` : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 leading-relaxed">
                    {isBn
                      ? 'অ্যান্ড্রয়েড অ্যাপ সরাসরি মোবাইলে আপডেট ও ইনস্টল করতে নিচের বাটনে ট্যাপ করে .apk ফাইল ডাউনলোড করুন।'
                      : 'Download the .apk installation file directly to your Android device to install and update the app.'}
                  </p>
                  <button
                    type="button"
                    disabled={isDownloadingApk}
                    onClick={async () => {
                      sounds.playTap();
                      setIsDownloadingApk(true);
                      try {
                        const success = await downloadApkFile({
                          url: updateResult.releaseInfo.apkUrl,
                          fileName: updateResult.releaseInfo.apkFileName || `Protyasha_v${updateResult.latestVersion}.apk`
                        });
                        if (success) {
                          sounds.playSuccess();
                          setSuccessToastMessage(isBn ? 'APK ফাইল ডাউনলোড শুরু হয়েছে!' : 'APK download started!');
                          setShowSuccessToast(true);
                        } else {
                          setSuccessToastMessage(isBn ? 'APK ফাইল ডাউনলোড লিংক পাওয়া যায়নি' : 'APK download unavailable');
                          setShowSuccessToast(true);
                        }
                      } catch {
                        setSuccessToastMessage(isBn ? 'APK ফাইল ডাউনলোডে সমস্যা হয়েছে' : 'Failed to download APK file');
                        setShowSuccessToast(true);
                      } finally {
                        setIsDownloadingApk(false);
                      }
                    }}
                    className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white text-xs font-bold shadow-md shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-75"
                  >
                    {isDownloadingApk ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isBn ? 'APK ডাউনলোড হচ্ছে...' : 'Downloading APK...'}</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        <span>{isBn ? 'সরাসরি APK ডাউনলোড করুন (.apk)' : 'Direct APK Download (.apk)'}</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Release Features List */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {isBn
                        ? `নতুন ফিচারসমূহ (v${updateResult.releaseInfo.version})`
                        : `New Features (v${updateResult.releaseInfo.version})`}
                    </span>
                  </h4>
                  <span className="text-[10px] font-mono text-slate-400">
                    {updateResult.releaseInfo.releaseDate}
                  </span>
                </div>
                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {isBn ? updateResult.releaseInfo.titleBn : updateResult.releaseInfo.titleEn}
                </p>
                <ul className="space-y-1.5 pt-1">
                  {(isBn ? updateResult.releaseInfo.featuresBn : updateResult.releaseInfo.featuresEn).map((feat, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
              {updateResult.status === 'update_available' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      snoozeUpdateVersion(updateResult);
                      setIsUpdateModalOpen(false);
                      setSuccessToastMessage(isBn ? 'আপডেট রিমাইন্ডার পরে দেখানো হবে' : 'Update reminder saved for later');
                      setShowSuccessToast(true);
                      setTimeout(() => setShowSuccessToast(false), 3000);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
                  >
                    {isBn ? 'পরে' : 'Later'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      skipUpdateVersion(updateResult);
                      setIsUpdateModalOpen(false);
                      setSuccessToastMessage(
                        isBn
                          ? `v${updateResult.latestVersion} আপডেট নোটিশ বাদ দেওয়া হয়েছে`
                          : `Skipped update notice for v${updateResult.latestVersion}`
                      );
                      setShowSuccessToast(true);
                      setTimeout(() => setShowSuccessToast(false), 3000);
                    }}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white text-xs font-bold cursor-pointer"
                  >
                    {isBn ? 'বাদ দিন' : 'Skip'}
                  </button>
                  <button
                    type="button"
                    disabled={isApplyingUpdate}
                    onClick={async () => {
                      sounds.playTap();
                      setIsApplyingUpdate(true);
                      skipUpdateVersion(updateResult);
                      await applyAppUpdateAndReload();
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/30 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {isApplyingUpdate ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>{isBn ? 'এখনই আপডেট করুন' : 'Update Now'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleCheckForUpdate}
                    disabled={isCheckingUpdate}
                    className="flex-1 py-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                    <span>{isBn ? 'পুনরায় যাচাই' : 'Re-check'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      markVersionFeaturesAcknowledged(updateResult.releaseInfo);
                      setIsUpdateModalOpen(false);
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                  >
                    {isBn ? 'ঠিক আছে' : 'Got it'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Theme Style & Accent Colour Settings */}
      <AppearanceModal
        isOpen={isAppearanceModalOpen}
        lang={lang}
        onClose={() => setIsAppearanceModalOpen(false)}
      />

      {/* About Software & Developer Credit (Md Riad Mia) */}
      <AboutAppModal
        isOpen={isAboutAppModalOpen}
        lang={lang}
        onClose={() => setIsAboutAppModalOpen(false)}
      />

      {/* Share App Modal (Fallback when native share sheet is unavailable) */}
      {isShareModalOpen && (
        <div
          onClick={() => setIsShareModalOpen(false)}
          className="fixed inset-0 z-[90] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 animate-in slide-in-from-bottom-6 duration-200"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#0095FF] text-white flex items-center justify-center shadow-sm">
                  <Share2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {isBn ? 'অ্যাপ শেয়ার' : 'Share App'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isBn ? 'বন্ধুদের সাথে অ্যাপ ডাউনলোড লিংক শেয়ার করুন' : 'Share app link with friends'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
              <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200 truncate">
                {APP_SHARE_URL}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyShareUrlToClipboard();
                  if (ok) {
                    sounds.playSuccess();
                    setShareLinkCopied(true);
                  }
                }}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
              >
                {shareLinkCopied ? <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{shareLinkCopied ? (isBn ? 'কপি হয়েছে' : 'Copied') : (isBn ? 'কপি করুন' : 'Copy')}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  (isBn
                    ? 'প্রত্যাশা ক্যাবল নেটওয়ার্কের অ্যাপ ডাউনলোড ও ব্যবহার করতে এই লিংকে ভিজিট করুন: '
                    : 'Download & use the Protasha Cable Network app: ') + APP_SHARE_URL
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => sounds.playTap()}
                className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{isBn ? 'WhatsApp শেয়ার' : 'WhatsApp'}</span>
              </a>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(false)}
                className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Preview of In-App Update Rocket Modal */}
      {isPreviewUpdateOpen && (
        <InAppUpdatePopup
          isPreview
          lang={lang}
          updateResult={{
            status: 'update_available',
            currentVersion: CURRENT_APP_VERSION,
            latestVersion: adminNewVersion.trim() || CURRENT_APP_VERSION,
            currentBuildNumber: CURRENT_BUILD_NUMBER,
            latestBuildNumber: CURRENT_BUILD_NUMBER + 1,
            hasNewFeatures: true,
            checkedAt: Date.now(),
            releaseInfo: {
              version: adminNewVersion.trim() || CURRENT_APP_VERSION,
              buildNumber: CURRENT_BUILD_NUMBER + 1,
              releaseDate: new Date().toISOString().split('T')[0],
              titleBn: 'নতুন ইন-অ্যাপ আপডেট',
              titleEn: 'New In-App Update',
              featuresBn: adminNewFeatures.trim()
                ? adminNewFeatures.split('\n').filter(Boolean)
                : [
                    'আরও দ্রুত ও মসৃণ ডাউনলোড ও লোডিং',
                    'উন্নত স্থায়িত্ব ও স্মার্ট পারফরম্যান্স',
                    'সেরা অভিজ্ঞতার জন্য বাগ ফিক্স'
                  ],
              featuresEn: adminNewFeatures.trim()
                ? adminNewFeatures.split('\n').filter(Boolean)
                : [
                    'Faster & smoother downloads',
                    'Better stability & performance',
                    'Bug fixes for best experience'
                  ]
            }
          }}
          onLater={() => setIsPreviewUpdateOpen(false)}
          onSkip={() => setIsPreviewUpdateOpen(false)}
        />
      )}
      {isAdmin && (
        <SheetSyncModal
          isOpen={isSheetSyncOpen}
          onClose={() => setIsSheetSyncOpen(false)}
          config={sheetSyncCfg}
          transactions={readCachedList('isp_cache_txns')}
          inventoryItems={readCachedList('isp_cache_inventory')}
          inventoryLogs={readCachedList('isp_cache_inventory_logs')}
          isAdmin={isAdmin}
          actorName={user?.name || 'admin'}
          onPullNow={async () => {
            const txOn = isSheetSyncActive(sheetSyncCfg);
            const invOn = isInventorySheetSyncActive(sheetSyncCfg);
            const [txRes, invRes] = await Promise.all([
              txOn ? fetchAyByayTransactionsFromSheet(sheetSyncCfg) : Promise.resolve(null),
              invOn ? fetchInventoryFromSheet(sheetSyncCfg) : Promise.resolve(null)
            ]);
            const ok = Boolean((txRes && txRes.ok) || (invRes && invRes.ok));
            if (ok) {
              return {
                ok: true,
                count: txRes?.ok ? txRes.transactions.length : undefined,
                invCount: invRes?.ok ? invRes.items.length : undefined,
                logCount: invRes?.ok ? invRes.logs.length : undefined
              };
            }
            return {
              ok: false,
              error: txRes?.error || invRes?.error || 'সংযোগ যাচাই করুন'
            };
          }}
        />
      )}
      {isAdmin && (
        <StaffSheetSyncModal
          isOpen={isStaffSheetOpen}
          onClose={() => setIsStaffSheetOpen(false)}
          config={staffSheetCfg}
          staffAccounts={readCachedList('protyasha_staff')}
          isAdmin={isAdmin}
          actorName={user?.name || 'admin'}
          onPulledFromSheet={(sheetStaff) => {
            if (!Array.isArray(sheetStaff) || sheetStaff.length === 0) return;
            const localList = readCachedList<any>('protyasha_staff');
            const map = new Map<string, any>();
            localList.forEach((a) => { if (a?.id) map.set(String(a.id), a); });
            sheetStaff.forEach((s) => {
              const sid = String(s.id);
              const ex = map.get(sid);
              if (!ex) {
                map.set(sid, sanitizeStaffForFirestore(s));
              } else {
                const txMap = new Map<string, any>();
                (s.transactions || []).forEach((t) => { if (t?.id) txMap.set(String(t.id), t); });
                (ex.transactions || []).forEach((t: any) => { if (t?.id) txMap.set(String(t.id), t); });
                const mergedTxs = Array.from(txMap.values()).sort((a, b) => (Number(b.created) || 0) - (Number(a.created) || 0));
                const totalDue = mergedTxs.filter((t) => t.type === 'due').reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
                const totalCollected = mergedTxs.filter((t) => t.type === 'collection').reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
                map.set(sid, sanitizeStaffForFirestore({
                  ...s,
                  ...ex,
                  avatarUrl: ex.avatarUrl || s.avatarUrl || '',
                  transactions: mergedTxs,
                  totalDue: mergedTxs.length > 0 ? totalDue : ex.totalDue,
                  totalCollected: mergedTxs.length > 0 ? totalCollected : ex.totalCollected,
                  remainingDue: mergedTxs.length > 0 ? totalDue - totalCollected : ex.remainingDue
                }));
              }
            });
            broadcastStaffAccounts(Array.from(map.values()));
          }}
        />
      )}
    </div>
  );
};
