import React, { useState, useEffect } from 'react';
import { 
  X, 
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
  Activity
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
  DEFAULT_SUB_ADMIN_PERMISSIONS
} from '../types';
import { sounds } from '../utils/audio';
import { safeStorage } from '../utils/safeStorage';
import { compressImage } from '../utils/imageCompressor';
import { savePersistentImage, getPersistentImage } from '../utils/imageStorage';
import { getStoredUsers, saveStoredUser, deleteStoredUser, findStoredUserByPhone } from '../utils/userStorage';
import { archiveToRecycleBin } from '../utils/recycleBin';
import {
  subscribeActiveDeviceSessions,
  getSessionAccountKey,
  adminForceReleaseSession,
  DeviceSessionRecord
} from '../utils/deviceSession';
import {
  isPresenceLive,
  matchPresenceForUser
} from '../utils/presenceAndIpLog';
import { formatTransactionDate, toBengaliNumber } from '../utils/formatters';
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
  const [activeSessions, setActiveSessions] = useState<Record<string, DeviceSessionRecord>>({});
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

  useSubViewBack(
    isOpen,
    editingUser || isAddingNew ? 1 : 0,
    () => {
      setEditingUser(null);
      setIsAddingNew(false);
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

    const ticker = window.setInterval(() => setNowMs(Date.now()), 10_000);

    return () => {
      window.clearInterval(ticker);
      if (unsub) unsub();
      if (unsubSessions) unsubSessions();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const liveAll = presenceRecords.filter((r) => isPresenceLive(r, nowMs));
  const liveRegisteredCount = liveAll.filter((r) => r.isRegistered || r.userType === 'registered').length;
  const liveUnregisteredCount = liveAll.filter((r) => !r.isRegistered && r.userType !== 'registered').length;

  const isUserCurrentlyOnline = (u: AppUser): boolean => {
    const matched = matchPresenceForUser(u, presenceRecords, nowMs);
    if (matched && isPresenceLive(matched, nowMs)) return true;
    const sk = getSessionAccountKey({ id: u.id, phone: u.phone, role: u.role });
    const sess = activeSessions[sk];
    return Boolean(sess && nowMs - Number(sess.lastActiveAt || 0) <= 95_000);
  };

  // Filtered users
  const filteredUsers = users.filter(u => {
    const matchesSearch = u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.phone.includes(searchQuery);
    const matchesRole =
      roleFilter === 'all'
        ? true
        : roleFilter === 'online'
        ? isUserCurrentlyOnline(u)
        : u.role === roleFilter;
    return matchesSearch && matchesRole;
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
      setUsers(prev => prev.map(u => u.id === editingUser.id ? updatedUser : u));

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

    const targetUser = users.find(u => u.id === id);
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
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 lg:p-6 select-none animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden">
        
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-900/80">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200/60 flex items-center justify-center text-[#E52E2E]">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                {isBn ? 'ব্যবহারকারী ও একাউন্ট নিয়ন্ত্রণ' : 'User Account Control'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isBn ? `মোট নিবন্ধিত ব্যবহারকারী: ${users.length} জন` : `Total Registered: ${users.length} users`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!editingUser && !isAddingNew && (
              <button
                onClick={handleStartAdd}
                className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs active:scale-95 transition-all"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isBn ? 'নতুন যোগ' : '+ Add'}</span>
              </button>
            )}
            <button
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              className="w-8 h-8 rounded-full bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 flex items-center justify-center text-slate-700 dark:text-slate-300 active:scale-95 transition-all"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Feedback Alert */}
        {errorMsg && (
          <div className="px-5 py-2 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-1.5 border-b border-rose-100">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="px-5 py-2 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 border-b border-emerald-100">
            <Check className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-4">
          {editingUser || isAddingNew ? (
            /* ================= EDIT / ADD FORM ================= */
            <form onSubmit={editingUser ? handleSaveEdit : handleSaveNew} className="space-y-3.5">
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
                    {isBn ? `${toBengaliNumber(liveAll.length)} জন` : liveAll.length}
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

              {/* Search Bar */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isBn ? 'নাম বা মোবাইল নাম্বার দিয়ে খুঁজুন...' : 'Search by name or mobile...'}
                  className="w-full h-10 pl-9 pr-3 text-xs bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border-none focus:outline-none focus:ring-2 focus:ring-[#E52E2E]"
                />
              </div>

              {/* Role & Online Filter Tabs */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {[
                  { id: 'all', bn: 'সব', en: 'All' },
                  { id: 'online', bn: `অনলাইন (${toBengaliNumber(users.filter(isUserCurrentlyOnline).length)})`, en: `Online (${users.filter(isUserCurrentlyOnline).length})` },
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
                    className={`py-1.5 rounded-lg text-[10px] font-bold transition-all cursor-pointer truncate px-1 ${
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

              {/* Users Cards */}
              {isLoading ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  {isBn ? 'লোড হচ্ছে...' : 'Loading users...'}
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  {isBn ? 'কোনো ব্যবহারকারী পাওয়া যায়নি' : 'No users found'}
                </div>
              ) : (
                filteredUsers.map((u) => {
                  const isAdmin = u.role === 'admin';
                  const isSuspended = u.status === 'suspended';
                  const sessionKey = getSessionAccountKey({
                    id: u.id,
                    phone: u.phone,
                    role: u.role
                  });
                  const activeSession = activeSessions[sessionKey];
                  const matchedPresence = matchPresenceForUser(u, presenceRecords, nowMs);
                  const isLiveOnline =
                    (matchedPresence && isPresenceLive(matchedPresence, nowMs)) ||
                    Boolean(activeSession && nowMs - Number(activeSession.lastActiveAt || 0) <= 95_000);
                  const lastSeenMs = Number(matchedPresence?.lastActiveAt || activeSession?.lastActiveAt || 0);
                  const lastSeenText = lastSeenMs
                    ? (() => {
                        const d = new Date(lastSeenMs);
                        const tStr = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
                        const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                        return formatTransactionDate(dStr, tStr, lang);
                      })()
                    : '';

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
                })
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-right">
          <button
            onClick={() => {
              sounds.playTap();
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-xs font-bold text-slate-700 dark:text-slate-300 active:scale-95 transition-all"
          >
            {isBn ? 'বন্ধ করুন' : 'Close'}
          </button>
        </div>

      </div>
    </div>
  );
};
