import React, { useState, useEffect } from 'react';
import { 
  ArrowLeft, 
  Users, 
  Search, 
  Edit2, 
  Trash2, 
  UserPlus, 
  Lock, 
  Smartphone, 
  User, 
  Camera, 
  Check, 
  AlertCircle,
  Eye,
  EyeOff,
  Shield,
  ShieldAlert,
  Loader2,
  MonitorSmartphone,
  LogOut as LogOutIcon,
  Wifi,
  Activity,
  KeyRound,
  Copy,
  Unlock,
  Clock,
  Ban
} from 'lucide-react';
import { db, safeSetDoc, safeDeleteDoc, handleFirestoreError, OperationType } from '../utils/firebase';
import { collection, getDocs, onSnapshot, doc, query, where } from 'firebase/firestore';
import {
  Language,
  AppUser,
  AppPresenceRecord,
  StaffAccount,
  UserRole,
  UserSession,
  SubAdminPermissionKey,
  SubAdminPermissions,
  SUB_ADMIN_PERMISSION_ITEMS,
  DEFAULT_SUB_ADMIN_PERMISSIONS,
  PinResetRequest,
  OtpDeviceBlock
} from '../types';
import {
  subscribePinResetRequests,
  subscribeOtpDeviceBlocks,
  adminCancelPinResetRequest,
  adminDeletePinResetRequest,
  adminUnblockOtpDevice,
  formatRemainingDuration
} from '../utils/pinResetOtp';
import { sounds } from '../utils/audio';
import { safeStorage } from '../utils/safeStorage';
import { compressImage } from '../utils/imageCompressor';
import { savePersistentImage, getPersistentImage } from '../utils/imageStorage';
import { getStoredUsers, saveStoredUser, deleteStoredUser, findStoredUserByPhone } from '../utils/userStorage';
import { archiveToRecycleBin } from '../utils/recycleBin';
import {
  subscribeActiveDeviceSessions,
  getSessionAccountKey,
  getSessionLastActiveMs,
  adminForceReleaseSession,
  isDeviceSessionLive,
  matchActiveSessionForUser,
  DeviceSessionRecord
} from '../utils/deviceSession';
import {
  isPresenceLive,
  matchPresenceForUser,
  normalizePhoneDigits
} from '../utils/presenceAndIpLog';
import { formatTime12HourFromMs, formatTransactionDate, toBengaliNumber } from '../utils/formatters';
import { initialAppUsers } from '../data/initialData';
import {
  deduplicateStaffAccounts,
  readCachedStaffAccounts,
  readCachedStaffLinks,
  resolveStaffForLoginUser,
  syncAccountProfileEverywhere,
  syncStaffOrSubAdminUserToDirectory,
  syncStaffPinEverywhere,
  syncUsersCollectionToNonStaffRefs
} from '../utils/staffSync';
import { isActualStaffAccount } from '../utils/ownerDueSync';
import { useSubViewBack } from '../utils/useSubViewBack';
import { showConfirm } from '../utils/uiFeedback';

interface UserManagementModalProps {
  isOpen: boolean;
  lang: Language;
  currentUser?: UserSession | null;
  staffAccounts?: StaffAccount[];
  staffLinks?: Record<string, string>;
  presenceRecords?: AppPresenceRecord[];
  activeSessions?: Record<string, DeviceSessionRecord>;
  onClose: () => void;
  onUserUpdated?: (user: AppUser) => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

export const UserManagementModal: React.FC<UserManagementModalProps> = ({
  isOpen,
  lang,
  currentUser,
  staffAccounts: propStaffAccounts,
  staffLinks: propStaffLinks,
  presenceRecords = [],
  activeSessions: propActiveSessions,
  onClose,
  onUserUpdated,
  onSubViewChange
}) => {
  const isBn = lang === 'bn';

  const effectiveStaffList = React.useMemo(() => {
    const raw = Array.isArray(propStaffAccounts) && propStaffAccounts.length > 0
      ? propStaffAccounts
      : readCachedStaffAccounts();
    const links = propStaffLinks || readCachedStaffLinks();
    return deduplicateStaffAccounts(raw.filter(isActualStaffAccount), links);
  }, [propStaffAccounts, propStaffLinks, isOpen]);

  const [users, setUsers] = useState<AppUser[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'online' | 'sub-admin' | 'staff' | 'user' | 'admin'>('all');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [activeSessions, setActiveSessions] = useState<Record<string, DeviceSessionRecord>>(
    () => propActiveSessions || {}
  );
  const [unlockingUserId, setUnlockingUserId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Editing User State
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPin, setEditPin] = useState('');
  const [editAvatar, setEditAvatar] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'suspended'>('active');
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editPermissions, setEditPermissions] = useState<SubAdminPermissions>({ ...DEFAULT_SUB_ADMIN_PERMISSIONS });
  const [editLinkedStaffId, setEditLinkedStaffId] = useState<string>('');
  const [showEditPin, setShowEditPin] = useState(false);

  // New User State
  const [isAddingNew, setIsAddingNew] = useState(false);

  // OTP Requests & Device Blocks Tab State
  const [activeMgmtTab, setActiveMgmtTab] = useState<'users' | 'otp'>('users');
  const [otpRequests, setOtpRequests] = useState<PinResetRequest[]>([]);
  const [otpBlocks, setOtpBlocks] = useState<OtpDeviceBlock[]>([]);
  const [copiedOtpId, setCopiedOtpId] = useState<string | null>(null);
  const [unblockingDeviceId, setUnblockingDeviceId] = useState<string | null>(null);

  useSubViewBack(
    isOpen,
    editingUser || isAddingNew ? 1 : activeMgmtTab === 'otp' ? 1 : 0,
    () => {
      if (editingUser || isAddingNew) {
        setEditingUser(null);
        setIsAddingNew(false);
      } else if (activeMgmtTab === 'otp') {
        setActiveMgmtTab('users');
      }
    },
    onSubViewChange,
    'userMgmt'
  );

  // Fetch users from server and merge with persistent image storage
  const loadUsers = async () => {
    setIsLoading(true);
    try {
      const stored = getStoredUsers();
      let fetchedUsers: AppUser[] = [...stored];

      try {
        const querySnapshot = await getDocs(collection(db, 'users'));
        if (!querySnapshot.empty) {
          const cloudUsers: AppUser[] = [];
          querySnapshot.forEach((docSnap) => {
            const u = docSnap.data() as AppUser;
            if (u && u.id && u.name) cloudUsers.push(u);
          });
          if (cloudUsers.length > 0) {
            const mergedMap = new Map<string, AppUser>();
            stored.forEach(u => mergedMap.set(u.id, u));
            cloudUsers.forEach(u => mergedMap.set(u.id, u));
            fetchedUsers = Array.from(mergedMap.values());
          }
        }
      } catch (e) {
        console.warn('Cloud user fetch skipped, using local store:', e);
      }

      // Check for cached avatars
      const enhanced = await Promise.all(
        fetchedUsers.map(async (u: AppUser) => {
          if (!u.avatarUrl || u.avatarUrl.startsWith('/uploads/')) {
            const cached = await getPersistentImage(`avatar_user_${u.id}`);
            if (cached) return { ...u, avatarUrl: cached };
            if (u.role === 'admin' || u.id === 'admin-primary') {
              const adminCached = await getPersistentImage('avatar_admin');
              if (adminCached) return { ...u, avatarUrl: adminCached };
            }
          }
          return u;
        })
      );
      setUsers(enhanced);
      syncUsersCollectionToNonStaffRefs(enhanced);
    } catch (e) {
      console.error(e);
      setErrorMsg(isBn ? 'ইউজার তালিকা লোড করা যায়নি' : 'Failed to load user list');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadUsers();
    setErrorMsg('');
    setSuccessMsg('');

    let unsub: (() => void) | null = null;
    try {
      unsub = onSnapshot(collection(db, 'users'), (snap) => {
        const cloudUsers: AppUser[] = [];
        snap.forEach((docSnap) => {
          const u = docSnap.data() as AppUser;
          if (u && (u.id || docSnap.id) && u.name) {
            cloudUsers.push({ ...u, id: u.id || docSnap.id });
          }
        });
        if (cloudUsers.length > 0) {
          cloudUsers.forEach(u => saveStoredUser(u));
          setUsers(cloudUsers);
          syncUsersCollectionToNonStaffRefs(cloudUsers);
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'users');
      });
    } catch {}

    let unsubSessions: (() => void) | null = null;
    try {
      unsubSessions = subscribeActiveDeviceSessions((sessionsMap) => {
        setActiveSessions(sessionsMap);
      });
    } catch {}

    let unsubOtpRequests: (() => void) | null = null;
    try {
      unsubOtpRequests = subscribePinResetRequests((items) => {
        setOtpRequests(items);
      });
    } catch {}

    let unsubOtpBlocks: (() => void) | null = null;
    try {
      unsubOtpBlocks = subscribeOtpDeviceBlocks((items) => {
        setOtpBlocks(items);
      });
    } catch {}

    const ticker = window.setInterval(() => setNowMs(Date.now()), 10_000);

    return () => {
      window.clearInterval(ticker);
      if (unsub) unsub();
      if (unsubSessions) unsubSessions();
      if (unsubOtpRequests) unsubOtpRequests();
      if (unsubOtpBlocks) unsubOtpBlocks();
    };
  }, [isOpen]);

  useEffect(() => {
    if (propActiveSessions && Object.keys(propActiveSessions).length > 0) {
      setActiveSessions((prev) => ({ ...prev, ...propActiveSessions }));
    }
  }, [propActiveSessions]);

  const directoryUsers = React.useMemo(() => {
    const merged: AppUser[] = [...users];
    const seenIds = new Set(merged.map((u) => String(u.id || '').trim()).filter(Boolean));
    const seenPhones = new Set(merged.map((u) => normalizePhoneDigits(u.phone)).filter(Boolean));
    const links = propStaffLinks || readCachedStaffLinks();
    const linkedStaffIds = new Set(
      merged
        .map((u) => links[u.id])
        .filter(Boolean)
    );

    // Ensure default admin account is represented if missing from users collection
    for (const defUser of initialAppUsers) {
      if (defUser.role !== 'admin') continue;
      const ph = normalizePhoneDigits(defUser.phone);
      if (!seenIds.has(defUser.id) && (!ph || !seenPhones.has(ph))) {
        merged.unshift(defUser);
        seenIds.add(defUser.id);
        if (ph) seenPhones.add(ph);
      }
    }

    // Include active staff accounts from Staff directory so all staff show live online/offline status
    for (const staff of effectiveStaffList) {
      if (!staff || staff.isActive === false) continue;
      const ph = normalizePhoneDigits(staff.phone);
      if (seenIds.has(staff.id) || linkedStaffIds.has(staff.id) || (ph && seenPhones.has(ph))) {
        continue;
      }
      const syntheticStaff: AppUser = {
        id: staff.id,
        name: staff.name || (isBn ? 'স্টাফ সদস্য' : 'Staff Member'),
        phone: staff.phone || '',
        pin: String((staff as unknown as { pin?: string }).pin || '1234'),
        avatarUrl: staff.avatarUrl,
        role: 'staff',
        status: 'active',
        createdAt: staff.createdAt
      };
      merged.push(syntheticStaff);
      seenIds.add(syntheticStaff.id);
      if (ph) seenPhones.add(ph);
    }

    return merged;
  }, [users, effectiveStaffList, propStaffLinks, isBn]);

  if (!isOpen) return null;

  const isCurrentLoggedInUser = (u: AppUser): boolean => {
    if (!currentUser || currentUser.role === 'visitor') return false;
    if (currentUser.id && u.id && currentUser.id === u.id) return true;
    const cuDigits = normalizePhoneDigits(currentUser.phone);
    const uDigits = normalizePhoneDigits(u.phone);
    return Boolean(cuDigits && uDigits && cuDigits === uDigits);
  };

  const isUserCurrentlyOnline = (u: AppUser): boolean => {
    if (isCurrentLoggedInUser(u)) return true;
    const matched = matchPresenceForUser(u, presenceRecords, nowMs);
    if (matched && isPresenceLive(matched, nowMs)) return true;
    const sess = matchActiveSessionForUser({ id: u.id, phone: u.phone, role: u.role }, activeSessions);
    return isDeviceSessionLive(sess, nowMs);
  };

  const getUserLastActivityMs = (u: AppUser): number => {
    if (isCurrentLoggedInUser(u)) return nowMs;
    const matched = matchPresenceForUser(u, presenceRecords, nowMs);
    const sess = matchActiveSessionForUser({ id: u.id, phone: u.phone, role: u.role }, activeSessions);
    return Math.max(Number(matched?.lastActiveAt || 0), getSessionLastActiveMs(sess));
  };

  const liveAll = presenceRecords.filter((r) => isPresenceLive(r, nowMs));
  const liveUnregisteredCount = liveAll.filter((r) => !r.isRegistered && r.userType !== 'registered').length;
  const seenLiveUserIds = new Set<string>();
  const seenLivePhones = new Set<string>();
  const seenLiveDevices = new Set<string>();
  let liveRegisteredCount = 0;

  interface LiveDeviceChip {
    key: string;
    name: string;
    role: string;
    isRegistered: boolean;
    deviceLabel: string;
    currentScreen: string;
    lastActiveAt: number;
  }
  const liveDeviceChips: LiveDeviceChip[] = [];

  for (const r of liveAll) {
    if (r.deviceId) seenLiveDevices.add(r.deviceId);
    const isReg = Boolean(r.isRegistered || r.userType === 'registered');
    if (isReg) {
      liveRegisteredCount += 1;
      if (r.userId) seenLiveUserIds.add(String(r.userId).trim());
      const ph = normalizePhoneDigits(r.userPhone);
      if (ph) seenLivePhones.add(ph);
    }
    liveDeviceChips.push({
      key: `pres_${r.deviceId || r.id}`,
      name: r.userName || r.userPhone || (isBn ? 'ব্যবহারকারী' : 'User'),
      role: r.role || (isReg ? 'user' : 'visitor'),
      isRegistered: isReg,
      deviceLabel: r.deviceLabel || (isBn ? 'সক্রিয় ডিভাইস' : 'Active Device'),
      currentScreen: r.currentScreen || '',
      lastActiveAt: Number(r.lastActiveAt || nowMs)
    });
  }
  for (const sess of Object.values(activeSessions)) {
    if (!isDeviceSessionLive(sess, nowMs)) continue;
    const uid = String(sess.userId || '').trim();
    const ph = normalizePhoneDigits(sess.phone);
    const dev = String(sess.deviceId || '').trim();
    if ((uid && seenLiveUserIds.has(uid)) || (ph && seenLivePhones.has(ph)) || (dev && seenLiveDevices.has(dev))) {
      continue;
    }
    liveRegisteredCount += 1;
    if (uid) seenLiveUserIds.add(uid);
    if (ph) seenLivePhones.add(ph);
    if (dev) seenLiveDevices.add(dev);
    liveDeviceChips.push({
      key: `sess_${sess.accountKey}`,
      name: sess.name || sess.phone || (isBn ? 'সদস্য' : 'Member'),
      role: sess.role || 'user',
      isRegistered: true,
      deviceLabel: sess.deviceLabel || (isBn ? 'সক্রিয় ডিভাইস' : 'Active Device'),
      currentScreen: '',
      lastActiveAt: getSessionLastActiveMs(sess) || nowMs
    });
  }
  if (currentUser && currentUser.role !== 'visitor') {
    const cuId = String(currentUser.id || '').trim();
    const cuPh = normalizePhoneDigits(currentUser.phone);
    if ((!cuId || !seenLiveUserIds.has(cuId)) && (!cuPh || !seenLivePhones.has(cuPh))) {
      liveRegisteredCount += 1;
      liveDeviceChips.unshift({
        key: `self_${cuId || cuPh || 'admin'}`,
        name: currentUser.name || currentUser.phone || (isBn ? 'আপনি' : 'You'),
        role: currentUser.role,
        isRegistered: true,
        deviceLabel: isBn ? 'এই ডিভাইস' : 'This Device',
        currentScreen: '',
        lastActiveAt: nowMs
      });
    }
  }
  const liveTotalCount = liveRegisteredCount + liveUnregisteredCount;

  // Filtered and live-sorted users
  const filteredUsers = directoryUsers
    .filter((u) => {
      const matchesSearch =
        u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        u.phone.includes(searchQuery);
      const matchesRole =
        roleFilter === 'all'
          ? true
          : roleFilter === 'online'
          ? isUserCurrentlyOnline(u)
          : u.role === roleFilter;
      return matchesSearch && matchesRole;
    })
    .sort((a, b) => {
      const aOnline = isUserCurrentlyOnline(a) ? 1 : 0;
      const bOnline = isUserCurrentlyOnline(b) ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      const aTs = getUserLastActivityMs(a);
      const bTs = getUserLastActivityMs(b);
      if (aTs !== bTs) return bTs - aTs;
      return 0;
    });

  // Open Edit Form
  const handleStartEdit = async (user: AppUser) => {
    sounds.playTap();
    setEditingUser(user);
    setEditName(user.name);
    setEditPhone(user.phone);
    setEditPin(user.pin);
    
    // Check cached avatar if user.avatarUrl is missing or /uploads/
    let initialAvatar = user.avatarUrl && !user.avatarUrl.startsWith('/uploads/') ? user.avatarUrl : '';
    setEditAvatar(initialAvatar);
    if (!initialAvatar) {
      const cached = await getPersistentImage(`avatar_user_${user.id}`);
      if (cached) setEditAvatar(cached);
    }

    setEditStatus(user.status);
    setEditRole(user.role);
    const links = propStaffLinks || readCachedStaffLinks();
    const matchedStaff = resolveStaffForLoginUser(user, effectiveStaffList, links);
    setEditLinkedStaffId(matchedStaff?.id || links[user.id] || '');
    setEditPermissions(
      user.permissions && Object.keys(user.permissions).length > 0
        ? { ...DEFAULT_SUB_ADMIN_PERMISSIONS, ...user.permissions }
        : { ...DEFAULT_SUB_ADMIN_PERMISSIONS }
    );
    setIsAddingNew(false);
    setErrorMsg('');
  };

  // Open Add Form
  const handleStartAdd = () => {
    sounds.playTap();
    setIsAddingNew(true);
    setEditingUser(null);
    setEditName('');
    setEditPhone('');
    setEditPin('1234');
    setEditAvatar('');
    setEditStatus('active');
    setEditRole('user');
    setEditLinkedStaffId('');
    setEditPermissions({ ...DEFAULT_SUB_ADMIN_PERMISSIONS });
    setErrorMsg('');
  };

  const toggleSubAdminPermission = (key: SubAdminPermissionKey) => {
    sounds.playTap();
    setEditPermissions((prev) => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const buildSanitizedPermissions = (): SubAdminPermissions => {
    const clean: SubAdminPermissions = {};
    SUB_ADMIN_PERMISSION_ITEMS.forEach((item) => {
      clean[item.key] = Boolean(editPermissions[item.key]);
    });
    return clean;
  };

  // Save Edit to Server
  const handleSaveEdit = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();
    if (!editingUser) return;

    if (!editName.trim()) {
      setErrorMsg(isBn ? 'ব্যবহারকারীর নাম আবশ্যক' : 'Name is required');
      sounds.playTap();
      return;
    }
    if (!editPhone.trim()) {
      setErrorMsg(isBn ? 'মোবাইল নাম্বার আবশ্যক' : 'Mobile number is required');
      sounds.playTap();
      return;
    }
    if (!/^\d{4,8}$/.test(editPin.trim())) {
      setErrorMsg(isBn ? 'লগইন পিন অবশ্যই ৪ থেকে ৮ সংখ্যার হতে হবে' : 'PIN must be 4 to 8 digits');
      sounds.playTap();
      return;
    }

    setIsSaving(true);
    setErrorMsg('');
    sounds.playTap();

    try {
      const cleanAvatar = editAvatar && !editAvatar.startsWith('/uploads/') ? editAvatar : '';
      const resolvedPermissions = editRole === 'sub-admin' ? buildSanitizedPermissions() : undefined;
      const updatedUser: AppUser = {
        ...editingUser,
        name: editName.trim(),
        phone: editPhone.trim(),
        pin: editPin.trim(),
        avatarUrl: cleanAvatar,
        status: editStatus,
        role: editRole,
        ...(resolvedPermissions ? { permissions: resolvedPermissions } : { permissions: {} }),
        updatedAt: new Date().toISOString()
      };

      const rawUser = editingUser as Record<string, any>;
      const firestorePayload: Record<string, any> = {
        id: updatedUser.id,
        name: updatedUser.name,
        phone: updatedUser.phone,
        pin: updatedUser.pin,
        avatarUrl: cleanAvatar,
        role: updatedUser.role,
        permissions: resolvedPermissions || {},
        status: updatedUser.status,
        updatedAt: updatedUser.updatedAt,
        ...(updatedUser.createdAt ? { createdAt: updatedUser.createdAt } : {}),
        ...(rawUser.gmail !== undefined ? { gmail: rawUser.gmail } : {}),
        ...(rawUser.boundMethods !== undefined ? { boundMethods: rawUser.boundMethods } : {}),
        ...(rawUser.readNotifications !== undefined ? { readNotifications: rawUser.readNotifications } : {}),
        ...(rawUser.virtualCardNumber !== undefined ? { virtualCardNumber: rawUser.virtualCardNumber } : {}),
        ...(rawUser.recordedBy !== undefined ? { recordedBy: rawUser.recordedBy } : {})
      };

      saveStoredUser(updatedUser);
      await safeSetDoc(doc(db, 'users', editingUser.id), firestorePayload, { merge: true });

      // Sync only Staff accounts into unified staff directory (linking existing staff profile if chosen to prevent duplicates)
      let syncedStaffId = editLinkedStaffId || updatedUser.id;
      if (
        updatedUser.role === 'staff' ||
        editingUser.role === 'staff' ||
        updatedUser.role === 'sub-admin' ||
        editingUser.role === 'sub-admin'
      ) {
        const dirRes = await syncStaffOrSubAdminUserToDirectory(updatedUser, {
          preferredStaffId: editLinkedStaffId || undefined,
          prevPhone: editingUser.phone
        }).catch(() => null);
        if (dirRes?.linkedStaffId) syncedStaffId = dirRes.linkedStaffId;
      }

      if (updatedUser.role === 'staff') {
        await syncStaffPinEverywhere({
          staffId: syncedStaffId,
          phone: updatedUser.phone,
          newPin: updatedUser.pin
        }).catch(() => {});

        await syncAccountProfileEverywhere({
          userId: updatedUser.id,
          staffId: syncedStaffId,
          prevPhone: editingUser.phone,
          prevName: editingUser.name,
          name: updatedUser.name,
          phone: updatedUser.phone,
          avatarUrl: cleanAvatar,
          explicitAvatar: true,
          pin: updatedUser.pin,
          role: 'staff'
        }).catch(() => {});
      }

      if (editStatus === 'suspended') {
        await adminForceReleaseSession({
          id: editingUser.id,
          phone: editPhone.trim(),
          role: editRole,
          name: editName.trim()
        }).catch(() => {});
      }

      sounds.playSuccess();
      setSuccessMsg(isBn ? 'ব্যবহারকারীর তথ্য সফলভাবে সংরক্ষিত হয়েছে!' : 'User updated successfully!');
      
      // Update local users array immediately
      setUsers(prev =>
        prev.some(u => u.id === editingUser.id)
          ? prev.map(u => u.id === editingUser.id ? updatedUser : u)
          : [updatedUser, ...prev]
      );

      // Sync local storage if active session matches
      const saved = safeStorage.getItem('protyasha_user');
      if (saved) {
        try {
          const cur = JSON.parse(saved);
          if (cur.id === editingUser.id || cur.phone === editingUser.phone || cur.phone === editPhone.trim()) {
            const updatedSession = {
              ...cur,
              name: editName.trim(),
              phone: editPhone.trim(),
              avatarUrl: cleanAvatar,
              role: editRole,
              ...(resolvedPermissions ? { permissions: resolvedPermissions } : { permissions: undefined })
            };
            safeStorage.setItem('protyasha_user', JSON.stringify(updatedSession));
            if (editRole === 'admin') {
              safeStorage.setItem('protyasha_admin_name', editName.trim());
              safeStorage.setItem('protyasha_admin_phone', editPhone.trim());
              if (cleanAvatar) {
                safeStorage.setItem('protyasha_admin_avatar', cleanAvatar);
              }
            }
          }
        } catch {}
      }

      // Save avatar permanently in IndexedDB
      if (editAvatar && editAvatar.startsWith('data:image/')) {
        savePersistentImage(`avatar_user_${editingUser.id}`, editAvatar);
        if (editingUser.id === 'admin-primary' || editRole === 'admin') {
          savePersistentImage('avatar_admin', editAvatar);
        }
      }

      if (onUserUpdated) {
        onUserUpdated(updatedUser);
      }

      setTimeout(() => {
        setEditingUser(null);
        setSuccessMsg('');
      }, 900);
    } catch (err) {
      console.error('Update user error:', err);
      setErrorMsg(isBn ? 'আপডেট ব্যর্থ হয়েছে' : 'Update failed');
    } finally {
      setIsSaving(false);
    }
  };

  // Create User on Server
  const handleSaveNew = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();

    if (!editName.trim()) {
      setErrorMsg(isBn ? 'ব্যবহারকারীর নাম আবশ্যক' : 'Name is required');
      sounds.playTap();
      return;
    }
    if (!editPhone.trim()) {
      setErrorMsg(isBn ? 'মোবাইল নাম্বার আবশ্যক' : 'Mobile number is required');
      sounds.playTap();
      return;
    }
    if (!/^\d{4,8}$/.test(editPin.trim())) {
      setErrorMsg(isBn ? 'লগইন পিন অবশ্যই ৪ থেকে ৮ সংখ্যার হতে হবে' : 'PIN must be 4 to 8 digits');
      sounds.playTap();
      return;
    }

    setIsSaving(true);
    setErrorMsg('');
    sounds.playTap();

    try {
      const cleanPhone = editPhone.trim();
      
      // Check duplicate locally first
      const existingLocal = findStoredUserByPhone(cleanPhone);
      if (existingLocal) {
        setErrorMsg(isBn ? 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে' : 'Phone already exists');
        setIsSaving(false);
        return;
      }

      // Check duplicate in Firestore
      try {
        const q = query(collection(db, 'users'), where('phone', '==', cleanPhone));
        const qSnap = await getDocs(q);
        if (!qSnap.empty) {
          setErrorMsg(isBn ? 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে' : 'Phone already exists');
          setIsSaving(false);
          return;
        }
      } catch (e) {
        console.warn('Firestore phone duplicate check skipped:', e);
      }

      const newId = 'usr_' + Date.now();
      const resolvedPermissions = editRole === 'sub-admin' ? buildSanitizedPermissions() : undefined;
      const newUser: AppUser = {
        id: newId,
        name: editName.trim(),
        phone: cleanPhone,
        avatarUrl: editAvatar || '',
        pin: editPin.trim(),
        role: editRole,
        ...(resolvedPermissions ? { permissions: resolvedPermissions } : { permissions: {} }),
        createdAt: new Date().toISOString(),
        status: editStatus
      };

      // 1. Save locally
      saveStoredUser(newUser);

      // 2. Save in Firestore
      await safeSetDoc(doc(db, 'users', newId), newUser);

      // 3. Auto-sync only Staff role accounts into unified staff directory (never Sub-Admins)
      if (newUser.role === 'staff') {
        const dirRes = await syncStaffOrSubAdminUserToDirectory(newUser, {
          preferredStaffId: editLinkedStaffId || undefined
        }).catch(() => null);
        await syncStaffPinEverywhere({
          staffId: dirRes?.linkedStaffId || newUser.id,
          phone: newUser.phone,
          newPin: newUser.pin
        }).catch(() => {});
      }

      sounds.playSuccess();
      setSuccessMsg(isBn ? 'নতুন ব্যবহারকারী সফলভাবে তৈরি হয়েছে!' : 'User created successfully!');
      setUsers(prev => [newUser, ...prev]);

      setTimeout(() => {
        setIsAddingNew(false);
        setSuccessMsg('');
      }, 900);
    } catch (err) {
      console.error('Create user error:', err);
      setErrorMsg(isBn ? 'তৈরি করা যায়নি' : 'Creation failed');
    } finally {
      setIsSaving(false);
    }
  };

  // Delete User from Server (archives to Recycle Bin first)
  const handleDeleteUser = async (id: string, name: string) => {
    const confirmDelete = await showConfirm({
      message: isBn
        ? `আপনি কি নিশ্চিত যে "${name}" ব্যবহারকারীকে মুছে রিসাইকেল বিনে পাঠাতে চান?`
        : `Are you sure you want to delete user "${name}" and move to Recycle Bin?`,
      confirmLabel: isBn ? 'মুছে ফেলুন' : 'Delete',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (!confirmDelete) return;

    const targetUser = directoryUsers.find(u => u.id === id);
    sounds.playTap();
    try {
      if (targetUser) {
        await archiveToRecycleBin({
          entityType: 'user',
          originalId: targetUser.id,
          title: targetUser.name || name,
          subtitle: `${targetUser.role || 'user'} • ${targetUser.phone || ''}`,
          deletedByUser: currentUser || null,
          created: Date.now(),
          payload: targetUser as unknown as Record<string, any>
        });
      }
      deleteStoredUser(id);
      await safeDeleteDoc(doc(db, 'users', id));
      if (targetUser) {
        if (targetUser.role === 'sub-admin' || targetUser.role === 'staff') {
          await syncStaffOrSubAdminUserToDirectory({ ...targetUser, role: 'user' }).catch(() => {});
        }
        await adminForceReleaseSession({
          id: targetUser.id,
          phone: targetUser.phone,
          role: targetUser.role,
          name: targetUser.name
        }).catch(() => {});
      }
      sounds.playSuccess();
      setSuccessMsg(isBn ? 'ব্যবহারকারী মুছে রিসাইকেল বিনে পাঠানো হয়েছে!' : 'User moved to Recycle Bin!');
      setUsers(prev => prev.filter(u => u.id !== id));
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      console.error('Delete user error:', err);
      setErrorMsg(isBn ? 'ডিলিট করা যায়নি' : 'Delete failed');
    }
  };

  const handleForceUnlockDevice = async (targetUser: AppUser, deviceLabel: string) => {
    const confirmed = await showConfirm({
      message: isBn
        ? `"${targetUser.name}"-এর বর্তমান ডিভাইস (${deviceLabel}) থেকে লগআউট করে ডিভাইস লক আনলক করতে চান?`
        : `Force logout "${targetUser.name}" from (${deviceLabel}) and unlock device?`,
      confirmLabel: isBn ? 'আনলক করুন' : 'Unlock',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (!confirmed) return;

    sounds.playTap();
    setUnlockingUserId(targetUser.id);
    setErrorMsg('');
    try {
      await adminForceReleaseSession({
        id: targetUser.id,
        phone: targetUser.phone,
        role: targetUser.role,
        name: targetUser.name
      });
      sounds.playSuccess();
      setSuccessMsg(
        isBn
          ? `"${targetUser.name}"-এর ডিভাইস লক আনলক করা হয়েছে। এখন নতুন ডিভাইস থেকে লগইন করা যাবে।`
          : `Device lock cleared for "${targetUser.name}". They can now log in on a new device.`
      );
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err) {
      console.error('Device unlock error:', err);
      setErrorMsg(isBn ? 'ডিভাইস আনলক করা যায়নি' : 'Failed to unlock device');
    } finally {
      setUnlockingUserId(null);
    }
  };

  // Avatar Upload Handler with Automatic Compression & Server Disk Storage
  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingAvatar(true);
      sounds.playTap();
      // Compress to crisp 400x400 JPEG (~40KB)
      const compressedDataUrl = await compressImage(file, 400, 400, 0.85);
      // Keep the self-contained dataUrl permanently
      setEditAvatar(compressedDataUrl);
      sounds.playSuccess();
    } catch (err) {
      console.error('Error compressing user avatar:', err);
      setErrorMsg(isBn ? 'ছবি প্রসেস করা সম্ভব হয়নি' : 'Failed to process image');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden select-none animate-in fade-in duration-150">
      {/* Top Sticky Page Header */}
      <header className="sticky top-0 z-20 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                if (editingUser || isAddingNew) {
                  setEditingUser(null);
                  setIsAddingNew(false);
                } else {
                  onClose();
                }
              }}
              aria-label={isBn ? 'ফিরে যান' : 'Go back'}
              className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-2xs shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200/60 dark:border-rose-900/50 hidden sm:flex items-center justify-center text-[#E52E2E] shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                {editingUser
                  ? isBn ? 'ব্যবহারকারীর তথ্য সম্পাদনা' : 'Edit User Profile'
                  : isAddingNew
                  ? isBn ? 'নতুন ব্যবহারকারী যোগ করুন' : 'Add New User'
                  : isBn ? 'ব্যবহারকারী ও একাউন্ট নিয়ন্ত্রণ' : 'User Account Control'}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {isBn ? `মোট নিবন্ধিত ব্যবহারকারী: ${toBengaliNumber(users.length)} জন` : `Total Registered: ${users.length} users`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!editingUser && !isAddingNew ? (
              <button
                type="button"
                onClick={handleStartAdd}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isBn ? 'নতুন যোগ' : '+ Add User'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setEditingUser(null);
                  setIsAddingNew(false);
                }}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isBn ? 'তালিকায় ফিরুন' : 'Back to List'}
              </button>
            )}
          </div>
        </div>

        {/* Top Navigation Tabs: Users vs OTP Requests */}
        {!editingUser && !isAddingNew && (
          <div className="w-full px-4 sm:px-6 lg:px-10 pb-3">
            <div className="max-w-md grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setActiveMgmtTab('users');
                }}
                className={`h-9 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeMgmtTab === 'users'
                    ? 'bg-[#E52E2E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{isBn ? 'ব্যবহারকারী তালিকা' : 'User Directory'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  setActiveMgmtTab('otp');
                }}
                className={`h-9 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeMgmtTab === 'otp'
                    ? 'bg-[#E52E2E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{isBn ? 'OTP রিকোয়েস্ট' : 'OTP Requests'}</span>
                {(() => {
                  const pendingCount = otpRequests.filter(
                    (r) => (r.status === 'pending' || r.status === 'verified') && (r.expiresAt <= 0 || r.expiresAt > nowMs)
                  ).length;
                  const activeBlocksCount = otpBlocks.filter((b) => b.isBlocked && b.blockedUntil > nowMs).length;
                  const badgeTotal = pendingCount + activeBlocksCount;
                  if (badgeTotal <= 0) return null;
                  return (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                        activeMgmtTab === 'otp'
                          ? 'bg-white text-[#E52E2E]'
                          : 'bg-amber-500 text-white animate-pulse'
                      }`}
                    >
                      {isBn ? toBengaliNumber(badgeTotal) : badgeTotal}
                    </span>
                  );
                })()}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Feedback Alert */}
      {errorMsg && (
        <div className="w-full px-4 sm:px-6 lg:px-10 py-2.5 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-1.5 border-b border-rose-100 dark:border-rose-900/50 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="w-full px-4 sm:px-6 lg:px-10 py-2.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 border-b border-emerald-100 dark:border-emerald-900/50 shrink-0">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Full-Screen Page Body */}
      <main className="flex-1 overflow-y-auto">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-16">
          {editingUser || isAddingNew ? (
            /* ================= EDIT / ADD FORM ================= */
            <form onSubmit={editingUser ? handleSaveEdit : handleSaveNew} className="max-w-3xl mx-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {editingUser ? (isBn ? 'ব্যবহারকারীর তথ্য পরিবর্তন করুন' : 'Edit User Profile') : (isBn ? 'নতুন ব্যবহারকারী যোগ করুন' : 'Add New User')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUser(null);
                    setIsAddingNew(false);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 underline"
                >
                  {isBn ? 'তালিকায় ফিরুন' : 'Back to list'}
                </button>
              </div>

              {/* Avatar Upload */}
              <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                <div className="relative w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center overflow-hidden border-2 border-rose-400 shrink-0 shadow-xs">
                  {isUploadingAvatar ? (
                    <Loader2 className="w-6 h-6 text-rose-500 animate-spin" />
                  ) : editAvatar ? (
                    <img src={editAvatar} alt="User" className="w-full h-full object-cover" />
                  ) : (
                    <User className="w-7 h-7 text-slate-400" />
                  )}
                  <label className="absolute inset-0 bg-black/30 hover:bg-black/40 flex items-center justify-center cursor-pointer transition-colors">
                    <Camera className="w-4 h-4 text-white drop-shadow-xs" />
                    <input type="file" accept="image/*" onChange={handleAvatarFile} className="hidden" />
                  </label>
                </div>
                <div className="flex-1">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {isBn ? 'ব্যবহারকারীর ছবি' : 'User Photo'}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {isUploadingAvatar 
                      ? (isBn ? 'ছবি কমপ্রেস ও আপলোড হচ্ছে...' : 'Uploading photo...')
                      : (isBn ? 'ছবি পরিবর্তন করতে উপরে ট্যাপ করুন' : 'Tap photo to upload image')}
                  </span>
                </div>
              </div>

              {/* Name */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isBn ? 'নাম' : 'Name'} *
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 text-xs font-semibold bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs focus:outline-none focus:border-[#E52E2E]"
                />
              </div>

              {/* Mobile Phone */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isBn ? 'মোবাইল নাম্বার' : 'Mobile Number'} *
                </label>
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
                  required
                  className="w-full h-11 px-3.5 text-xs font-semibold bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs focus:outline-none focus:border-[#E52E2E]"
                />
              </div>

              {/* PIN with reveal */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isBn ? 'লগইন পিন (PIN)' : 'Login PIN'} *
                </label>
                <div className="relative">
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
                    style={{ WebkitTextSecurity: showEditPin ? 'none' : 'disc' } as any}
                    value={editPin}
                    onChange={(e) => setEditPin(e.target.value)}
                    required
                    className="w-full h-11 pl-3.5 pr-10 text-xs font-bold tracking-widest bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs focus:outline-none focus:border-[#E52E2E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPin(!showEditPin)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400"
                  >
                    {showEditPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Status & Role Selectors */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isBn ? 'স্ট্যাটাস' : 'Status'}
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as any)}
                    className="w-full h-11 px-3 text-xs font-bold bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700"
                  >
                    <option value="active">{isBn ? 'সক্রিয় (Active)' : 'Active'}</option>
                    <option value="suspended">{isBn ? 'স্থগিত (Suspended)' : 'Suspended'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isBn ? 'রোল' : 'Role'}
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as any)}
                    className="w-full h-11 px-3 text-xs font-bold bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700"
                  >
                    <option value="user">{isBn ? 'সাধারণ ইউজার (শুধু দেখা)' : 'Regular User (Read-Only)'}</option>
                    <option value="staff">{isBn ? 'স্টাফ (পুরো অ্যাপ দেখা ও হাজিরা)' : 'Staff (Full App View & Attendance)'}</option>
                    <option value="sub-admin">{isBn ? 'সাব-অ্যাডমিন (পুরো অ্যাপ ভিউ ও নির্দিষ্ট এন্ট্রি)' : 'Sub-Admin (Full View & Custom Entry)'}</option>
                    <option value="admin">{isBn ? 'অ্যাডমিন' : 'Admin'}</option>
                  </select>
                </div>
              </div>

              {editRole === 'staff' && (
                <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900/50 text-[11px] text-teal-900 dark:text-teal-200 space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-extrabold text-teal-950 dark:text-teal-100 mb-1">
                      {isBn
                        ? 'হাজিরা ও স্টাফ ডিরেক্টরি প্রোফাইল সিলেক্ট / লিংক করুন (ডাবল হবে না):'
                        : 'Link Existing Staff Directory Profile (Prevents Duplicates):'}
                    </label>
                    <select
                      value={editLinkedStaffId}
                      onChange={(e) => {
                        const chosenId = e.target.value;
                        setEditLinkedStaffId(chosenId);
                        const chosen = effectiveStaffList.find((s) => String(s.id) === chosenId);
                        if (chosen) {
                          if (!editAvatar && chosen.avatarUrl) setEditAvatar(chosen.avatarUrl);
                          if (!editName.trim() && chosen.name) setEditName(chosen.name);
                          if (!editPhone.trim() && chosen.phone) setEditPhone(chosen.phone);
                        }
                      }}
                      className="w-full h-10 px-3 text-xs font-bold bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-xl border border-teal-300 dark:border-teal-800"
                    >
                      <option value="">
                        {isBn
                          ? 'স্বয়ংক্রিয় ম্যাচ / নতুন স্টাফ প্রোফাইল (ফোন বা নাম মিললে লিংক হবে)'
                          : 'Auto-match by phone/name or create new staff card'}
                      </option>
                      {effectiveStaffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} {st.phone ? `(${st.phone})` : ''} • {st.role || 'স্টাফ'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <p className="font-bold">
                      {isBn ? 'স্টাফ অ্যাকাউন্ট সুবিধা (পুরো অ্যাপ দেখা ও হাজিরা):' : 'Staff Account Access (Full App View & Attendance):'}
                    </p>
                    <p>
                      {isBn
                        ? '• পুরো অ্যাপ দেখার পাশাপাশি "স্টাফ হাজিরা ও ছুটি" অপশনে নিজের হাজিরা দিতে (৫ মিনিট পর অটো-লক) ও প্রোফাইল থেকে নিজের ছবি, নাম বা পিন পরিবর্তন করলে সব জায়গায় সিংক হবে।'
                        : '• Full read-only access plus self-attendance (auto-locks after 5 mins). Profile photo/name/PIN edits sync everywhere.'}
                    </p>
                  </div>
                </div>
              )}

              {editRole === 'user' && (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-[11px] text-blue-900 dark:text-blue-200 space-y-1">
                  <p className="font-bold">
                    {isBn ? 'সাধারণ ইউজার (রিড-অনলি):' : 'Regular User (Read-Only):'}
                  </p>
                  <p>
                    {isBn
                      ? '• মোবাইল নাম্বার ও পিন দিয়ে লগইন করতে ও তথ্য দেখতে পারবেন, তবে অ্যাপের কোনো ডেটা যোগ, এডিট বা ডিলিট করতে পারবেন না।'
                      : '• Can sign in and view permitted pages, but cannot add, edit, or delete any records.'}
                  </p>
                </div>
              )}

              {editRole === 'sub-admin' && (
                <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <p className="text-xs font-extrabold text-amber-950 dark:text-amber-200">
                        {isBn ? 'সাব-অ্যাডমিন ডেটা এন্ট্রি পারমিশন' : 'Sub-Admin Data Entry Permissions'}
                      </p>
                      <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                        {isBn
                          ? 'পুরো অ্যাপ দেখা যাবে; শুধু চালু অপশনে ডেটা এন্ট্রি এবং নিজ এন্ট্রি ৩০ মিনিটে এডিট/ডিলিট/স্থায়ী মুছে ফেলা যাবে।'
                          : 'Full app is viewable; entry allowed only in enabled options, own edit/delete within 30 mins.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          setEditPermissions({ ...DEFAULT_SUB_ADMIN_PERMISSIONS });
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        {isBn ? 'সব চালু' : 'All On'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sounds.playTap();
                          const allOff: SubAdminPermissions = {};
                          SUB_ADMIN_PERMISSION_ITEMS.forEach((it) => {
                            allOff[it.key] = false;
                          });
                          setEditPermissions(allOff);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold cursor-pointer"
                      >
                        {isBn ? 'সব বন্ধ' : 'All Off'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SUB_ADMIN_PERMISSION_ITEMS.map((item) => {
                      const enabled = Boolean(editPermissions[item.key]);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => toggleSubAdminPermission(item.key)}
                          className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            enabled
                              ? 'bg-white dark:bg-slate-900 border-emerald-400 dark:border-emerald-700 shadow-2xs'
                              : 'bg-slate-100/80 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-70'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-extrabold text-slate-900 dark:text-white truncate">
                              {isBn ? item.labelBn : item.labelEn}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1">
                              {isBn ? item.descBn : item.descEn}
                            </p>
                          </div>
                          <span
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                              enabled ? 'bg-emerald-600 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setEditingUser(null);
                    setIsAddingNew(false);
                  }}
                  className="flex-1 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold active:scale-95 transition-all"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  onClick={editingUser ? (e) => handleSaveEdit(e) : (e) => handleSaveNew(e)}
                  className="flex-1 h-11 rounded-xl bg-[#E52E2E] hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/30 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'}</span>
                    </>
                  ) : (
                    <span>{isBn ? 'সংরক্ষণ করুন' : 'Save Changes'}</span>
                  )}
                </button>
              </div>
            </form>
          ) : activeMgmtTab === 'otp' ? (
            /* ================= OTP REQUESTS & BLOCKED DEVICES PANEL ================= */
            <div className="space-y-4">
              {/* Header Info Strip */}
              <div className="p-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-[#E52E2E] shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold">
                    {isBn
                      ? 'ইউজার পিন/পাসওয়ার্ড রিসেট OTP ব্যবস্থাপনা'
                      : 'User PIN Reset OTP Requests'}
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                    {isBn
                      ? 'লগইন পেইজ থেকে ইউজার রিসেট চাইলে এখানে রেনডম OTP দেখা যাবে। কল রিসিভ করে ইউজারকে OTP দিলে সে নিজেই নতুন পিন সেট করতে পারবে।'
                      : 'Random OTPs requested from the Login PIN Reset screen appear here in real time.'}
                  </p>
                </div>
              </div>

              {/* Active 8-Hour Blocked Devices Section */}
              {(() => {
                const activeBlocks = otpBlocks.filter((b) => b.isBlocked && b.blockedUntil > nowMs);
                if (activeBlocks.length === 0) return null;
                return (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                      <Ban className="w-4 h-4" />
                      <span>
                        {isBn
                          ? `৮ ঘণ্টার জন্য ব্লককৃত ডিভাইস (${toBengaliNumber(activeBlocks.length)}টি)`
                          : `8-Hour Blocked Devices (${activeBlocks.length})`}
                      </span>
                    </h4>
                    {activeBlocks.map((blk) => (
                      <div
                        key={blk.id}
                        className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {blk.userName || blk.phone || blk.deviceLabel}
                          </p>
                          <p className="text-[11px] text-rose-700 dark:text-rose-300 font-semibold mt-0.5">
                            {blk.deviceLabel} {blk.ip && blk.ip !== 'unknown' ? `• IP: ${blk.ip}` : ''}
                          </p>
                          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-rose-500" />
                            <span>
                              {isBn
                                ? `বাকি সময়: ${formatRemainingDuration(blk.blockedUntil - nowMs, true)}`
                                : `Remaining: ${formatRemainingDuration(blk.blockedUntil - nowMs, false)}`}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={unblockingDeviceId === blk.id}
                          onClick={async () => {
                            sounds.playTap();
                            setUnblockingDeviceId(blk.id);
                            try {
                              await adminUnblockOtpDevice(blk);
                              sounds.playSuccess();
                              setSuccessMsg(
                                isBn ? 'ডিভাইসের ৮ ঘণ্টার OTP ব্লক খোলা হয়েছে!' : 'Device OTP block cleared!'
                              );
                              setTimeout(() => setSuccessMsg(''), 3000);
                            } catch {
                              setErrorMsg(isBn ? 'ব্লক খোলা যায়নি' : 'Failed to unblock device');
                            } finally {
                              setUnblockingDeviceId(null);
                            }
                          }}
                          className="shrink-0 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>
                            {unblockingDeviceId === blk.id
                              ? isBn
                                ? 'খুলছে...'
                                : 'Unblocking...'
                              : isBn
                              ? 'ব্লক খুলুন'
                              : 'Unblock'}
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* OTP Requests List */}
              {otpRequests.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
                    <KeyRound className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    {isBn ? 'এখনো কোনো OTP রিকোয়েস্ট আসেনি' : 'No OTP reset requests yet'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {otpRequests.map((req) => {
                    const isExpired = req.status === 'pending' && req.expiresAt > 0 && req.expiresAt < nowMs;
                    const effectiveStatus = isExpired ? 'expired' : req.status;
                    const statusMeta =
                      effectiveStatus === 'pending'
                        ? {
                            label: isBn ? 'অপেক্ষমাণ' : 'Pending',
                            cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }
                        : effectiveStatus === 'verified'
                        ? {
                            label: isBn ? 'OTP যাচাইকৃত' : 'Verified',
                            cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                          }
                        : effectiveStatus === 'completed'
                        ? {
                            label: isBn ? 'রিসেট সম্পন্ন' : 'Completed',
                            cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }
                        : effectiveStatus === 'cancelled'
                        ? {
                            label: isBn ? 'বাতিল' : 'Cancelled',
                            cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400'
                          }
                        : {
                            label: isBn ? 'মেয়াদোত্তীর্ণ' : 'Expired',
                            cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          };

                    const reqDate = req.updatedAt ? new Date(req.updatedAt) : null;
                    const formattedTime =
                      reqDate && !Number.isNaN(reqDate.getTime())
                        ? formatTransactionDate(
                            `${reqDate.getFullYear()}-${String(reqDate.getMonth() + 1).padStart(2, '0')}-${String(reqDate.getDate()).padStart(2, '0')}`,
                            formatTime12HourFromMs(reqDate, 'en'),
                            lang
                          )
                        : '';

                    return (
                      <div
                        key={req.id}
                        className={`p-3.5 rounded-2xl border shadow-2xs transition-all space-y-2.5 ${
                          effectiveStatus === 'pending'
                            ? 'bg-amber-50/40 dark:bg-amber-950/10 border-amber-300 dark:border-amber-800'
                            : 'bg-white dark:bg-slate-850 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {req.userName}
                              </h4>
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${statusMeta.cls}`}>
                                {statusMeta.label}
                              </span>
                            </div>
                            <p className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                              {req.phone} • {req.role}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {(effectiveStatus === 'pending' || effectiveStatus === 'verified') && (
                              <button
                                type="button"
                                onClick={async () => {
                                  sounds.playTap();
                                  await adminCancelPinResetRequest(req).catch(() => {});
                                }}
                                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                {isBn ? 'বাতিল' : 'Cancel'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await showConfirm({
                                  message: isBn
                                    ? `"${req.userName}"-এর এই OTP রিকোয়েস্টটি মুছে ফেলতে চান?`
                                    : `Delete OTP request for "${req.userName}"?`,
                                  confirmLabel: isBn ? 'মুছুন' : 'Delete',
                                  cancelLabel: isBn ? 'না' : 'No',
                                  danger: true
                                });
                                if (!ok) return;
                                sounds.playTap();
                                await adminDeletePinResetRequest(req.id).catch(() => {});
                              }}
                              className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                              title={isBn ? 'ডিলিট' : 'Delete'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Big Readable OTP Code Box */}
                        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900 dark:bg-slate-950 text-white">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                              {isBn ? 'রেনডম OTP কোড' : 'Random OTP Code'}
                            </span>
                            <span className="text-2xl font-black tracking-[0.28em] text-amber-300 font-mono">
                              {req.otpCode}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              sounds.playTap();
                              try {
                                await navigator.clipboard.writeText(req.otpCode);
                                setCopiedOtpId(req.id);
                                setTimeout(() => setCopiedOtpId(null), 2000);
                              } catch {}
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                          >
                            {copiedOtpId === req.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{isBn ? 'কপি করুন' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400 flex-wrap gap-1.5">
                          <span>
                            {req.deviceLabel}
                            {req.ip && req.ip !== 'unknown' ? ` • IP: ${req.ip}` : ''}
                          </span>
                          <span>
                            {isBn
                              ? `চেষ্টা: ${toBengaliNumber(req.attemptCount)} বার`
                              : `Tries: ${req.attemptCount}`}
                            {formattedTime ? ` • ${formattedTime}` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* ================= USERS LIST ================= */
            <div className="space-y-3">
              {/* Real-Time Live User Presence Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold opacity-90">
                      {isBn ? 'মোট সক্রিয়' : 'Total Live'}
                    </span>
                    <Activity className="w-3.5 h-3.5 opacity-90" />
                  </div>
                  <p className="text-base font-black mt-0.5 tabular-nums">
                    {isBn ? `${toBengaliNumber(liveTotalCount)} জন` : liveTotalCount}
                  </p>
                </div>

                <div className="p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/50">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      {isBn ? 'নিবন্ধিত অনলাইন' : 'Reg. Online'}
                    </span>
                    <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="text-base font-black text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                    {isBn ? `${toBengaliNumber(liveRegisteredCount)} জন` : liveRegisteredCount}
                  </p>
                </div>

                <div className="p-2.5 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200/80 dark:border-purple-900/50">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300">
                      {isBn ? 'অনিবন্ধিত / ভিজিটর' : 'Unregistered'}
                    </span>
                    <Users className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  </div>
                  <p className="text-base font-black text-purple-700 dark:text-purple-300 mt-0.5 tabular-nums">
                    {isBn ? `${toBengaliNumber(liveUnregisteredCount)} জন` : liveUnregisteredCount}
                  </p>
                </div>
              </div>

              {/* Real-Time Active Devices Live Strip */}
              {liveDeviceChips.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/50 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span>{isBn ? 'এখন অনলাইনে আছেন (লাইভ)' : 'Currently Online (Live)'}</span>
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700/80 dark:text-emerald-300/80">
                      {isBn ? `${toBengaliNumber(liveDeviceChips.length)}টি ডিভাইস` : `${liveDeviceChips.length} active`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {liveDeviceChips.slice(0, 12).map((chip) => (
                      <span
                        key={chip.key}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 text-[10px] font-bold text-slate-800 dark:text-slate-100 shadow-2xs"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                        <span className="truncate max-w-[110px]">{chip.name}</span>
                        <span className="text-[9px] text-slate-400">•</span>
                        <span className="text-[9px] text-emerald-700 dark:text-emerald-300 font-semibold">
                          {formatTime12HourFromMs(chip.lastActiveAt, lang)}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Search Bar & Role Filter Toolbar */}
              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={isBn ? 'নাম বা মোবাইল নাম্বার দিয়ে খুঁজুন...' : 'Search by name or mobile...'}
                    className="w-full h-10 pl-9 pr-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-xl border border-slate-200/80 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-[#E52E2E]"
                  />
                </div>

                {/* Role & Online Filter Tabs */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 lg:w-auto lg:min-w-[520px]">
                  {[
                    { id: 'all', bn: 'সব', en: 'All' },
                    { id: 'online', bn: `অনলাইন (${toBengaliNumber(directoryUsers.filter(isUserCurrentlyOnline).length)})`, en: `Online (${directoryUsers.filter(isUserCurrentlyOnline).length})` },
                    { id: 'sub-admin', bn: 'সাব-অ্যাডমিন', en: 'Sub-Admin' },
                    { id: 'staff', bn: 'স্টাফ', en: 'Staff' },
                    { id: 'user', bn: 'ইউজার', en: 'User' },
                    { id: 'admin', bn: 'অ্যাডমিন', en: 'Admin' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setRoleFilter(tab.id as any);
                      }}
                      className={`py-1.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer truncate px-1.5 ${
                        roleFilter === tab.id
                          ? tab.id === 'online'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-[#E52E2E] text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isBn ? tab.bn : tab.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Users Cards */}
              {isLoading ? (
                <div className="py-12 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                  {isBn ? 'লোড হচ্ছে...' : 'Loading users...'}
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                  {isBn ? 'কোনো ব্যবহারকারী পাওয়া যায়নি' : 'No users found'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {filteredUsers.map((u) => {
                  const isAdmin = u.role === 'admin';
                  const isSuspended = u.status === 'suspended';
                  const activeSession = matchActiveSessionForUser(
                    { id: u.id, phone: u.phone, role: u.role },
                    activeSessions
                  );
                  const matchedPresence = matchPresenceForUser(u, presenceRecords, nowMs);
                  const isLiveOnline =
                    isCurrentLoggedInUser(u) ||
                    (matchedPresence && isPresenceLive(matchedPresence, nowMs)) ||
                    isDeviceSessionLive(activeSession, nowMs);
                  const lastSeenMs = Math.max(
                    Number(matchedPresence?.lastActiveAt || 0),
                    getSessionLastActiveMs(activeSession),
                    isCurrentLoggedInUser(u) ? nowMs : 0
                  );
                  const lastSeenText = lastSeenMs
                    ? (() => {
                        const d = new Date(lastSeenMs);
                        if (Number.isNaN(d.getTime())) return '';
                        const tStr = formatTime12HourFromMs(d, 'en');
                        const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                        return formatTransactionDate(dStr, tStr, lang);
                      })()
                    : '';
                  const activeTime12h = lastSeenMs ? formatTime12HourFromMs(lastSeenMs, lang) : '';

                  return (
                    <div
                      key={u.id}
                      className={`p-3 rounded-2xl bg-white dark:bg-slate-850 border shadow-2xs hover:shadow-xs transition-all flex items-center justify-between gap-3 group ${
                        isLiveOnline
                          ? 'border-emerald-300/90 dark:border-emerald-800/70'
                          : 'border-slate-200/90 dark:border-slate-800'
                      }`}
                    >
                      {/* Left: Avatar & Info */}
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-700 border-2 border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden">
                            {u.avatarUrl ? (
                              <img
                                src={u.avatarUrl}
                                alt={u.name}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            ) : (
                              <div className="w-full h-full bg-gradient-to-tr from-rose-500 to-amber-500 flex items-center justify-center text-white font-bold text-sm">
                                {u.name.charAt(0) || 'U'}
                              </div>
                            )}
                          </div>
                          <span
                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${
                              isLiveOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                            title={isLiveOnline ? (isBn ? 'অনলাইন' : 'Online') : (isBn ? 'অফলাইন' : 'Offline')}
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {u.name}
                            </h4>
                            <span className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded-full uppercase ${
                              isAdmin 
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' 
                                : u.role === 'sub-admin'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : u.role === 'staff'
                                ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                                : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                            }`}>
                              {isAdmin
                                ? (isBn ? 'অ্যাডমিন' : 'Admin')
                                : u.role === 'sub-admin'
                                ? (isBn ? 'সাব-অ্যাডমিন' : 'Sub-Admin')
                                : u.role === 'staff'
                                ? (isBn ? 'স্টাফ' : 'Staff')
                                : (isBn ? 'ইউজার' : 'User')}
                            </span>
                            <span className={`inline-flex items-center gap-1 text-[9px] font-extrabold px-1.5 py-0.2 rounded-full ${
                              isLiveOnline
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${isLiveOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                              <span>{isLiveOnline ? (isBn ? 'অনলাইন' : 'Online') : (isBn ? 'অফলাইন' : 'Offline')}</span>
                            </span>
                            {isSuspended && (
                              <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-red-100 text-red-700">
                                {isBn ? 'স্থগিত' : 'Suspended'}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="flex items-center gap-1 font-mono">
                              <Smartphone className="w-3 h-3 text-slate-400" />
                              {u.phone}
                            </span>
                            <span className="flex items-center gap-1 font-mono text-slate-600 dark:text-slate-300 font-bold">
                              <Lock className="w-3 h-3 text-slate-400" />
                              {u.pin}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            {isLiveOnline ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50">
                                <MonitorSmartphone className="w-3 h-3" />
                                <span>
                                  {matchedPresence?.deviceLabel || activeSession?.deviceLabel || (isBn ? 'সক্রিয় ডিভাইস' : 'Active Device')}
                                  {matchedPresence?.currentScreen ? ` • ${matchedPresence.currentScreen}` : ''}
                                  {activeTime12h ? ` • ${activeTime12h}` : ''}
                                  {matchedPresence?.ip && matchedPresence.ip !== 'unknown' ? ` • IP: ${matchedPresence.ip}` : ''}
                                </span>
                              </span>
                            ) : lastSeenText ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                {isBn ? `শেষ দেখা: ${lastSeenText}` : `Last seen: ${lastSeenText}`}
                              </span>
                            ) : null}

                            {activeSession && (
                              <button
                                type="button"
                                disabled={unlockingUserId === u.id}
                                onClick={() => handleForceUnlockDevice(u, activeSession.deviceLabel)}
                                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800 transition-colors cursor-pointer disabled:opacity-50"
                                title={isBn ? 'ডিভাইস থেকে লগআউট ও আনলক করুন' : 'Force logout & unlock device'}
                              >
                                <LogOutIcon className="w-2.5 h-2.5" />
                                <span>{unlockingUserId === u.id ? (isBn ? 'আনলক হচ্ছে...' : 'Unlocking...') : (isBn ? 'ডিভাইস আনলক' : 'Unlock Device')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Actions (Edit & Delete) */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => handleStartEdit(u)}
                          className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
                          title={isBn ? 'এডিট করুন' : 'Edit User'}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        
                        {u.id !== 'admin-primary' && (
                          <button
                            onClick={() => handleDeleteUser(u.id, u.name)}
                            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-600 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors"
                            title={isBn ? 'ডিলিট করুন' : 'Delete User'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
