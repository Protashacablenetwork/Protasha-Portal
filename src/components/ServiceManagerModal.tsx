import React, { useState, useEffect } from 'react';
import {
  DEFAULT_SYSTEM_LOCK_CONFIG,
  Language,
  ServiceStatusConfig,
  SystemLockConfig,
  SystemLockTemplateId
} from '../types';
import { ArrowLeft, Check, Sparkles, Power, Edit3, Trash2, Upload, Lock, Eye, Unlock, Palette } from 'lucide-react';
import { sounds } from '../utils/audio';
import { compressImageFile, savePersistentImage, deletePersistentImage } from '../utils/imageStorage';
import { showConfirm } from '../utils/uiFeedback';
import { SYSTEM_LOCK_TEMPLATES, SystemLockPopup } from './SystemLockPopup';
import { useSubViewBack } from '../utils/useSubViewBack';

interface ServiceManagerModalProps {
  isOpen: boolean;
  serviceStatuses: Record<string, ServiceStatusConfig>;
  systemLock?: SystemLockConfig;
  lang: Language;
  onClose: () => void;
  onSaveServiceStatuses: (updated: Record<string, ServiceStatusConfig>) => Promise<'synced' | 'queued' | false | void> | void;
  onSaveSystemLock?: (updated: SystemLockConfig) => Promise<'synced' | 'queued' | false | void> | void;
  onSubViewChange?: (isSubView: boolean) => void;
}

const AVAILABLE_SERVICES = [
  { id: 'visitorMode', nameBn: 'সরাসরি ভিজিটর মোড (লগইন পেইজ)', nameEn: 'Direct Visitor Mode (Login Page)', icon: '👤' },
  { id: 'billManager', nameBn: 'বিল ম্যানেজমেন্ট প্রো', nameEn: 'Bill Management Pro', icon: '📄', defaultLogo: './bill-manager-logo.jpg' },
  { id: 'ayByay', nameBn: 'আয়-ব্যয় হিসাব খাতা', nameEn: 'Income & Expense Manager', icon: '💰', defaultLogo: 'https://i.ibb.co/0jZfwH1s/file-0000000079b4821185e81949d65e68d5.png' },
  { id: 'quickHisab', nameBn: 'কুইক হিসাব ও লভ্যাংশ বণ্টন', nameEn: 'Quick Hisab & Profit Share', icon: '🧮', defaultLogo: '' },
  { id: 'staffManager', nameBn: 'স্টাফ কালেকশন ও কোম্পানি পাওনা', nameEn: 'Staff Collection & Dues', icon: '👥' },
  { id: 'supportTickets', nameBn: 'সাপোর্ট টিকেট ও কমপ্লেইন', nameEn: 'Support Tickets & Complaints', icon: '🎧' },
  { id: 'staffAttendance', nameBn: 'স্টাফ হাজিরা ও ছুটি', nameEn: 'Staff Attendance & Leave', icon: '📋' },
  { id: 'transactions', nameBn: 'সকল লেনদেন ও স্টেটমেন্ট', nameEn: 'Transactions Statement', icon: '📊' },
  { id: 'ledger', nameBn: 'অডিট ও রিপোর্ট খাতা', nameEn: 'Ledger & Reports', icon: '📁' },
];

export const ServiceManagerModal: React.FC<ServiceManagerModalProps> = ({
  isOpen,
  serviceStatuses,
  systemLock = DEFAULT_SYSTEM_LOCK_CONFIG,
  lang,
  onClose,
  onSaveServiceStatuses,
  onSaveSystemLock,
  onSubViewChange
}) => {
  const [activeSection, setActiveSection] = useState<'services' | 'system_lock'>(
    systemLock?.isLocked ? 'system_lock' : 'services'
  );
  const [statuses, setStatuses] = useState<Record<string, ServiceStatusConfig>>(() => {
    const initial: Record<string, ServiceStatusConfig> = { ...serviceStatuses };
    AVAILABLE_SERVICES.forEach(svc => {
      if (!initial[svc.id]) {
        initial[svc.id] = { isActive: true, logoUrl: svc.defaultLogo };
      } else if (!initial[svc.id].logoUrl && svc.defaultLogo) {
        initial[svc.id].logoUrl = svc.defaultLogo;
      }
    });
    return initial;
  });
  const [lockDraft, setLockDraft] = useState<SystemLockConfig>(() => ({
    ...DEFAULT_SYSTEM_LOCK_CONFIG,
    ...systemLock
  }));
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customMsg, setCustomMsg] = useState('');
  const [customLogoUrl, setCustomLogoUrl] = useState('');
  const [isCompressingLogo, setIsCompressingLogo] = useState(false);
  const [isSavingControl, setIsSavingControl] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Sync statuses & systemLock state with incoming props
  useEffect(() => {
    setStatuses(prev => {
      const merged: Record<string, ServiceStatusConfig> = { ...serviceStatuses };
      AVAILABLE_SERVICES.forEach(svc => {
        if (!merged[svc.id]) {
          merged[svc.id] = { isActive: true, logoUrl: prev[svc.id]?.logoUrl || svc.defaultLogo };
        } else if (!merged[svc.id].logoUrl) {
          merged[svc.id] = { ...merged[svc.id], logoUrl: prev[svc.id]?.logoUrl || svc.defaultLogo };
        }
      });
      return merged;
    });
  }, [serviceStatuses]);

  useEffect(() => {
    if (systemLock) {
      setLockDraft({ ...DEFAULT_SYSTEM_LOCK_CONFIG, ...systemLock });
    }
  }, [systemLock]);

  useSubViewBack(
    isOpen,
    (isPreviewOpen ? 1 : 0) + (editingServiceId ? 1 : 0),
    () => {
      if (isPreviewOpen) {
        setIsPreviewOpen(false);
      } else if (editingServiceId) {
        setEditingServiceId(null);
      }
    },
    onSubViewChange,
    'serviceMgr'
  );

  if (!isOpen) return null;
  const isBn = lang === 'bn';

  const SUGGESTED_TITLES =
    editingServiceId === 'visitorMode'
      ? [
          { bn: 'নতুন একাউন্ট তৈরি করুন', en: 'Create an Account' },
          { bn: 'ভিজিটর মোড বন্ধ রয়েছে', en: 'Visitor Mode Disabled' },
          { bn: 'একাউন্ট খুলে প্রবেশ করুন', en: 'Register to Continue' }
        ]
      : [
          { bn: 'সার্ভার আপগ্রেড চলছে', en: 'Server Upgrade in Progress' },
          { bn: 'রক্ষণাবেক্ষণ কাজ চলছে', en: 'Maintenance Work Underway' },
          { bn: 'সেবা সাময়িকভাবে বন্ধ', en: 'Service Temporarily Offline' }
        ];

  const SUGGESTED_MESSAGES =
    editingServiceId === 'visitorMode'
      ? [
          {
            bn: 'অ্যাডমিন বর্তমানে সরাসরি ভিজিটর মোড বন্ধ রেখেছেন। অ্যাপের তথ্য দেখতে ও সেবা ব্যবহার করতে অনুগ্রহ করে নতুন একাউন্ট তৈরি করুন অথবা লগইন করুন।',
            en: 'Direct Visitor Mode is currently disabled by admin. Please create an account or sign in to continue.'
          },
          {
            bn: 'নিরাপত্তার স্বার্থে লগইন ছাড়া প্রবেশ বন্ধ করা হয়েছে। অনুগ্রহ করে আপনার মোবাইল নাম্বার দিয়ে একাউন্ট খুলুন।',
            en: 'Guest access is disabled for security. Please create an account with your mobile number.'
          }
        ]
      : [
          { bn: 'আমাদের এই সেবাটিকে আরও উন্নত ও গতিশীল করার লক্ষ্যে রক্ষণাবেক্ষণ কাজ চলছে। খুব শীঘ্রই আমরা নতুন ফিচার নিয়ে ফিরে আসছি।', en: 'System maintenance and upgrades are underway to deliver a better experience.' },
          { bn: 'সিস্টেমের নিরাপত্তার স্বার্থে বর্তমানে এই সেবাটি বন্ধ রাখা হয়েছে। শীঘ্রই চালু করা হবে।', en: 'This service is temporarily disabled for security maintenance. We will be back soon.' },
          { bn: 'সার্ভারে যান্ত্রিক ত্রুটির কারণে সেবাটি সাময়িকভাবে ব্যাহত হচ্ছে। দুঃখিত।', en: 'Service is temporarily interrupted due to a server error. We apologize for the inconvenience.' }
        ];

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const handleToggleActive = async (serviceId: string) => {
    if (isSavingControl) return;
    sounds.playTap();
    const prevStatuses = statuses;
    const current = statuses[serviceId] || { isActive: true, customMessage: '', title: '', logoUrl: '' };
    const nextIsActive = !(current.isActive !== false && String(current.isActive) !== 'false');
    const updated = {
      ...statuses,
      [serviceId]: { ...current, isActive: nextIsActive }
    };
    setStatuses(updated);
    setIsSavingControl(true);
    try {
      const outcome = await onSaveServiceStatuses(updated);
      if (outcome === false) {
        setStatuses(prevStatuses);
        showToast(isBn ? 'সার্ভারে সেভ হয়নি — পুনরায় চেষ্টা করুন!' : 'Failed to save to server!');
      } else if (outcome === 'queued') {
        showToast(isBn ? 'অফলাইনে সংরক্ষিত — নেট পেলেই সবার অ্যাপে আপডেট হবে' : 'Saved offline — will sync when online');
      } else {
        showToast(
          nextIsActive
            ? (isBn ? 'সেবাটি চালু করা হয়েছে ও সার্ভারে সেভ হয়েছে' : 'Service enabled & saved to server')
            : (isBn ? 'সেবাটি বন্ধ করা হয়েছে ও সবার জন্য কার্যকর' : 'Service disabled for non-admin users')
        );
      }
    } catch {
      setStatuses(prevStatuses);
      showToast(isBn ? 'সার্ভারে সেভ হয়নি — ইন্টারনেট যাচাই করুন!' : 'Failed to sync service status!');
    } finally {
      setIsSavingControl(false);
    }
  };

  const handleOpenEdit = (serviceId: string) => {
    sounds.playTap();
    const current = statuses[serviceId] || { isActive: true, customMessage: '', title: '', logoUrl: '' };
    const svc = AVAILABLE_SERVICES.find(s => s.id === serviceId);
    setEditingServiceId(serviceId);
    setCustomTitle(current.title || (isBn ? svc?.nameBn : svc?.nameEn) || '');
    setCustomMsg(current.customMessage || '');
    setCustomLogoUrl(current.logoUrl || '');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressingLogo(true);
    try {
      // Compress to max 280px webp/jpeg (15-25KB) so it permanently fits Firestore & safeStorage
      const compressedDataUrl = await compressImageFile(file, 280, 0.85);
      if (compressedDataUrl) {
        setCustomLogoUrl(compressedDataUrl);
        if (editingServiceId) {
          await savePersistentImage(`service_logo_${editingServiceId}`, compressedDataUrl);
        }
        showToast(isBn ? 'লগো প্রস্তুত ও যুক্ত করা হয়েছে' : 'Logo compressed and attached');
      }
    } catch (err) {
      console.warn('Error compressing logo:', err);
    } finally {
      setIsCompressingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    sounds.playTap();
    const ok = await showConfirm({
      title: isBn ? 'কাস্টম লগো মুছে ফেলবেন?' : 'Remove Custom Logo?',
      message: isBn
        ? 'এই সেবার সংরক্ষিত কাস্টম লগোটি মুছে ফেলা হবে।'
        : 'The saved custom logo for this service will be removed.',
      confirmLabel: isBn ? 'হ্যাঁ, মুছুন' : 'Remove',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      destructive: true,
    });
    if (!ok) return;
    setCustomLogoUrl('');
    if (editingServiceId) {
      await deletePersistentImage(`service_logo_${editingServiceId}`);
    }
    showToast(isBn ? 'লগো সরানো হয়েছে' : 'Logo removed');
  };

  const handleSaveCustomNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingServiceId || isSavingControl) return;
    sounds.playTap();

    const prevStatuses = statuses;
    const current = statuses[editingServiceId] || { isActive: true };
    const updated = {
      ...statuses,
      [editingServiceId]: {
        ...current,
        title: customTitle.trim(),
        customMessage: customMsg.trim(),
        logoUrl: customLogoUrl
      }
    };
    setStatuses(updated);
    setIsSavingControl(true);
    try {
      const outcome = await onSaveServiceStatuses(updated);
      if (outcome === false) {
        setStatuses(prevStatuses);
        showToast(isBn ? 'সার্ভারে নোটিশ সেভ হয়নি!' : 'Failed to save notice to server!');
        return;
      }
      // Save to permanent IndexedDB
      if (customLogoUrl) {
        savePersistentImage(`service_logo_${editingServiceId}`, customLogoUrl);
      } else {
        deletePersistentImage(`service_logo_${editingServiceId}`);
      }
      sounds.playSuccess();
      setEditingServiceId(null);
      showToast(
        outcome === 'queued'
          ? (isBn ? 'নোটিশ অফলাইনে সংরক্ষিত — নেট পেলেই সিঙ্ক হবে' : 'Notice saved offline — will sync when online')
          : (isBn ? 'সেবার নোটিশ ও লগো সার্ভারে সংরক্ষিত হয়েছে' : 'Service notice & logo saved successfully')
      );
    } catch {
      setStatuses(prevStatuses);
      showToast(isBn ? 'সার্ভারে নোটিশ সেভ হয়নি!' : 'Failed to save notice!');
    } finally {
      setIsSavingControl(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden select-none animate-in fade-in duration-150">
      {/* Sticky Full-Screen Page Header */}
      <header className="sticky top-0 z-20 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                if (editingServiceId) {
                  setEditingServiceId(null);
                } else {
                  onClose();
                }
              }}
              aria-label={isBn ? 'ফিরে যান' : 'Go back'}
              className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-2xs shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 text-indigo-600 hidden sm:flex items-center justify-center font-bold shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
                {editingServiceId
                  ? isBn ? 'সেবার কাস্টম নোটিশ সম্পাদনা' : 'Edit Service Notice'
                  : isBn ? 'অ্যাপ সেবা ও নোটিশ কন্ট্রোল' : 'App Services & Notice Control'}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium truncate">
                {isBn ? 'সেবা চালু/বন্ধ রাখুন, লক স্ক্রিন ও কাস্টম নোটিশ বার্তা সেট করুন' : 'Enable/disable services, system lock & custom notices'}
              </p>
            </div>
          </div>

          {editingServiceId && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setEditingServiceId(null);
              }}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              {isBn ? 'সব সেবায় ফিরুন' : 'All Services'}
            </button>
          )}
        </div>

        {/* Section Tabs: Individual Services vs Full App Lock (7 Templates) */}
        <div className="w-full px-4 sm:px-6 lg:px-10 pb-3">
          <div className="max-w-lg grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setActiveSection('services');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'services'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isBn ? 'আলাদা সেবা কন্ট্রোল' : 'Service Controls'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                setEditingServiceId(null);
                setActiveSection('system_lock');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'system_lock'
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isBn ? 'পুরো অ্যাপ লক (৭ ডিজাইন)' : 'Full App Lock (7 Styles)'}</span>
              {lockDraft.isLocked && (
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-5 pb-16 space-y-5">
        {/* Editing Custom Notice Sub-modal */}
        {activeSection === 'system_lock' ? (
          <div className="space-y-4">
            {/* Master Full-App Lock Switch Card */}
            <div
              className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                lockDraft.isLocked
                  ? 'bg-rose-50/90 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    lockDraft.isLocked ? 'bg-rose-600 text-white shadow-sm' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {lockDraft.isLocked ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>{isBn ? 'পুরো অ্যাপ সাময়িক বন্ধ (System Lockdown)' : 'Full App Maintenance Lock'}</span>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                        lockDraft.isLocked
                          ? 'bg-rose-600 text-white'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {lockDraft.isLocked ? (isBn ? 'অ্যাপ বন্ধ আছে' : 'LOCKED') : (isBn ? 'স্বাভাবিক চালু' : 'OPEN')}
                    </span>
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {isBn
                      ? 'চালু করলে সাধারণ ইউজার, স্টাফ, সাব-অ্যাডমিন ও ভিজিটররা অ্যাপ খুললেই নিচের নির্ধারিত পপ-আপ বার্তা দেখবে। অ্যাডমিন সবসময় প্রবেশ ও পরিবর্তন করতে পারবেন।'
                      : 'When enabled, non-admin users see this full-screen notice and cannot enter the app until unlocked.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 justify-end">
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setIsPreviewOpen(true);
                  }}
                  className="h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Eye className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{isBn ? 'প্রিভিউ' : 'Preview'}</span>
                </button>

                <button
                  type="button"
                  disabled={isSavingControl}
                  onClick={async () => {
                    if (isSavingControl) return;
                    sounds.playTap();
                    const prevLock = lockDraft;
                    const next = { ...lockDraft, isLocked: !lockDraft.isLocked, updatedAt: new Date().toISOString() };
                    setLockDraft(next);
                    setIsSavingControl(true);
                    try {
                      const outcome = await onSaveSystemLock?.(next);
                      if (outcome === false) {
                        setLockDraft(prevLock);
                        showToast(isBn ? 'সার্ভারে অ্যাপ লক সেভ হয়নি — পুনরায় চেষ্টা করুন!' : 'Failed to save app lock to server!');
                      } else if (outcome === 'queued') {
                        showToast(isBn ? 'অফলাইনে সংরক্ষিত — নেট পেলেই সবার অ্যাপে কার্যকর হবে' : 'Saved offline — will apply when online');
                      } else {
                        showToast(
                          next.isLocked
                            ? isBn
                              ? 'পুরো অ্যাপ লক করে সার্ভারে সেভ করা হয়েছে!'
                              : 'Full App Lock enabled & saved!'
                            : isBn
                            ? 'পুরো অ্যাপ পুনরায় সবার জন্য চালু হয়েছে!'
                            : 'App unlocked for all users!'
                        );
                      }
                    } catch {
                      setLockDraft(prevLock);
                      showToast(isBn ? 'সার্ভারে অ্যাপ লক সেভ হয়নি!' : 'Failed to save app lock!');
                    } finally {
                      setIsSavingControl(false);
                    }
                  }}
                  className={`h-9 px-3.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 text-white shadow-sm cursor-pointer active:scale-95 transition-all disabled:opacity-60 ${
                    lockDraft.isLocked ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{isSavingControl ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : lockDraft.isLocked ? (isBn ? 'অ্যাপ চালু করুন' : 'Unlock Now') : (isBn ? 'এখনই বন্ধ করুন' : 'Lock App')}</span>
                </button>
              </div>
            </div>

            {/* Quick Content Presets */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                {isBn ? 'দ্রুত বার্তা টেমপ্লেট (১ ক্লিকে সেট করুন):' : 'Quick Notice Presets:'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    labelBn: '🚀 সফটওয়্যার আপডেট',
                    patch: {
                      badgeText: 'জরুরি বিজ্ঞপ্তি',
                      headlinePrefix: 'সফটওয়্যার আপডেট',
                      headlineHighlight: 'চলমান',
                      headlineSuffix: 'রয়েছে',
                      message: 'সিস্টেমে নতুন ফিচার ও পারফরম্যান্স বৃদ্ধির জন্য {highlight} কাজ চলছে। আপডেট শেষ হলেই অ্যাপ চালু হবে।',
                      messageHighlight: 'সফটওয়্যার আপগ্রেড',
                      leftBoxTitle: 'নতুন ভার্সন',
                      leftBoxSubtitle: 'আপডেট ও নিরাপত্তা উন্নয়ন',
                      rightBoxTitle: 'প্রত্যাশা টিম',
                      rightBoxSubtitle: 'বিষয়টি নিয়ে কাজ করছে',
                      footerTitle: 'আপডেট সম্পন্ন না হওয়া পর্যন্ত অ্যাপ সাময়িকভাবে বন্ধ থাকবে',
                      footerSubtitle: 'সমাধান হলে আপনাদের জানানো হবে। অনুগ্রহ করে ধৈর্য ধরুন।'
                    }
                  },
                  {
                    labelBn: '🛡️ সাইবার / বট অ্যাটাক সতর্কতা',
                    patch: {
                      badgeText: 'জরুরি বিজ্ঞপ্তি',
                      headlinePrefix: 'সিস্টেম সাময়িকভাবে',
                      headlineHighlight: 'ধীরগতির/বন্ধ',
                      headlineSuffix: 'রয়েছে',
                      message: 'সফটওয়্যার ও সার্ভার সিস্টেমে {highlight} প্রতিরোধে নিরাপত্তা রক্ষণাবেক্ষণ চলছে। সুরক্ষা নিশ্চিত করতে অস্থায়ী লক চালু আছে।',
                      messageHighlight: 'বট অ্যাটাক (সাইবার হামলা)',
                      leftBoxTitle: 'শিল্ড সক্রিয়',
                      leftBoxSubtitle: 'সকল ডেটা সুরক্ষিত রয়েছে',
                      rightBoxTitle: 'প্রত্যাশা টিম',
                      rightBoxSubtitle: 'বিষয়টি নিয়ে কাজ করছে',
                      footerTitle: 'সমস্যা সমাধান না হওয়া পর্যন্ত সিস্টেম সুরক্ষা মোডে থাকবে',
                      footerSubtitle: 'সমাধান হলে আপনাদের জানানো হবে। অনুগ্রহ করে ধৈর্য ধরুন।'
                    }
                  },
                  {
                    labelBn: '🔧 সার্ভার ও নেটওয়ার্ক রক্ষণাবেক্ষণ',
                    patch: {
                      badgeText: 'রক্ষণাবেক্ষণ নোটিশ',
                      headlinePrefix: 'অ্যাপ সেবা সাময়িক',
                      headlineHighlight: 'বন্ধ',
                      headlineSuffix: 'আছে',
                      message: 'সার্ভার স্পিড ও বিলিং সিস্টেম আরও উন্নত করতে জরুরি {highlight} চলছে। সাময়িক অসুবিধার জন্য আমরা দুঃখিত।',
                      messageHighlight: 'সার্ভার মেইনটেন্যান্স কাজ',
                      leftBoxTitle: 'সার্ভার কাজ',
                      leftBoxSubtitle: 'গতি ও ব্যাকআপ আপডেট',
                      rightBoxTitle: 'সাপোর্ট টিম',
                      rightBoxSubtitle: '২৪/৭ পর্যবেক্ষণ করছে',
                      footerTitle: 'কাজ সম্পন্ন হলেই অ্যাপটি স্বয়ংক্রিয়ভাবে চালু হয়ে যাবে',
                      footerSubtitle: 'যেকোনো জরুরি প্রয়োজনে কল করুন: 01777877207'
                    }
                  }
                ].map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setLockDraft((prev) => ({ ...prev, ...preset.patch }));
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {preset.labelBn}
                  </button>
                ))}
              </div>
            </div>

            {/* 7 Design Templates Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-indigo-500" />
                  <span>{isBn ? 'ডিজাইন বা টেমপ্লেট নির্বাচন করুন (৭টি স্টাইল):' : 'Choose Design Template (7 Styles):'}</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {SYSTEM_LOCK_TEMPLATES.map((tpl) => {
                  const selected = lockDraft.templateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        setLockDraft((prev) => ({ ...prev, templateId: tpl.id as SystemLockTemplateId }));
                      }}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                        selected
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-500 ring-2 ring-indigo-500/20'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {/* Miniature Two-Tone Swatch */}
                      <div
                        className="w-10 h-10 rounded-xl shrink-0 overflow-hidden border border-white/20 shadow-xs flex flex-col"
                        style={{ backgroundColor: tpl.backdropPreview }}
                      >
                        <div className="h-3 w-full" style={{ backgroundColor: tpl.headerPreview }} />
                        <div className="flex-1 flex items-center justify-center">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tpl.accentHex }} />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-extrabold text-slate-900 dark:text-white truncate">
                          {isBn ? tpl.nameBn : tpl.nameEn}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {isBn ? tpl.descBn : tpl.descEn}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notice Customization Form */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {isBn ? 'টপ ব্যাজ / হেডার শিরোনাম' : 'Top Badge Title'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.badgeText}
                    onChange={(e) => setLockDraft({ ...lockDraft, badgeText: e.target.value })}
                    className="w-full h-9 px-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {isBn ? 'সম্ভাব্য চালুর সময় / স্ট্যাটাস' : 'Estimated Time'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.estimatedTime || ''}
                    onChange={(e) => setLockDraft({ ...lockDraft, estimatedTime: e.target.value })}
                    placeholder={isBn ? 'যেমন: রাত ১২টার মধ্যে চালু হবে' : 'e.g. Back in 30 mins'}
                    className="w-full h-9 px-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {isBn ? 'মূল শিরোনাম ১' : 'Headline Start'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.headlinePrefix}
                    onChange={(e) => setLockDraft({ ...lockDraft, headlinePrefix: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-rose-600 dark:text-rose-400 block mb-1">
                    {isBn ? 'রঙিন হাইলাইট শব্দ' : 'Highlight Word'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.headlineHighlight}
                    onChange={(e) => setLockDraft({ ...lockDraft, headlineHighlight: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300 font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {isBn ? 'মূল শিরোনাম শেষ' : 'Headline End'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.headlineSuffix}
                    onChange={(e) => setLockDraft({ ...lockDraft, headlineSuffix: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {isBn ? 'বিস্তারিত বার্তা ({highlight} লিখলে নিচের হাইলাইট অংশ রঙিন হয়ে বসবে)' : 'Notice Message (use {highlight} for colored phrase)'}
                </label>
                <textarea
                  rows={2}
                  value={lockDraft.message}
                  onChange={(e) => setLockDraft({ ...lockDraft, message: e.target.value })}
                  className="w-full p-2.5 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={lockDraft.messageHighlight}
                  onChange={(e) => setLockDraft({ ...lockDraft, messageHighlight: e.target.value })}
                  placeholder={isBn ? 'বার্তার রঙিন হাইলাইট অংশ (যেমন: সফটওয়্যার আপডেট)' : 'Highlighted phrase'}
                  className="mt-1.5 w-full h-8 px-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 font-bold"
                />
              </div>

              {/* 2 Info Boxes Toggle & Inputs */}
              <div className="space-y-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lockDraft.showBoxes}
                    onChange={(e) => setLockDraft({ ...lockDraft, showBoxes: e.target.checked })}
                    className="w-4 h-4 rounded accent-indigo-600"
                  />
                  <span>{isBn ? 'নিচের ২টি হাইলাইট তথ্য কার্ড প্রদর্শন করুন' : 'Show 2 highlight stat boxes'}</span>
                </label>

                {lockDraft.showBoxes && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1.5">
                      <span className="text-[10px] font-bold text-slate-500 block">{isBn ? 'বাম কার্ড' : 'Left Box'}</span>
                      <input
                        type="text"
                        value={lockDraft.leftBoxTitle}
                        onChange={(e) => setLockDraft({ ...lockDraft, leftBoxTitle: e.target.value })}
                        placeholder={isBn ? 'শিরোনাম (যেমন: v2.7.0)' : 'Title'}
                        className="w-full h-8 px-2.5 text-xs font-bold rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                      <input
                        type="text"
                        value={lockDraft.leftBoxSubtitle}
                        onChange={(e) => setLockDraft({ ...lockDraft, leftBoxSubtitle: e.target.value })}
                        placeholder={isBn ? 'বিবরণ' : 'Subtitle'}
                        className="w-full h-8 px-2.5 text-[11px] rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                      />
                    </div>
                    <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1.5">
                      <span className="text-[10px] font-bold text-slate-500 block">{isBn ? 'ডান কার্ড' : 'Right Box'}</span>
                      <input
                        type="text"
                        value={lockDraft.rightBoxTitle}
                        onChange={(e) => setLockDraft({ ...lockDraft, rightBoxTitle: e.target.value })}
                        placeholder={isBn ? 'শিরোনাম (যেমন: প্রত্যাশা টিম)' : 'Title'}
                        className="w-full h-8 px-2.5 text-xs font-bold rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                      <input
                        type="text"
                        value={lockDraft.rightBoxSubtitle}
                        onChange={(e) => setLockDraft({ ...lockDraft, rightBoxSubtitle: e.target.value })}
                        placeholder={isBn ? 'বিবরণ' : 'Subtitle'}
                        className="w-full h-8 px-2.5 text-[11px] rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {isBn ? 'ফুটার প্রধান লাইন' : 'Footer Headline'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.footerTitle}
                    onChange={(e) => setLockDraft({ ...lockDraft, footerTitle: e.target.value })}
                    className="w-full h-9 px-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {isBn ? 'ফুটার দ্বিতীয় লাইন ও হেল্পলাইন' : 'Footer Subtitle'}
                  </label>
                  <input
                    type="text"
                    value={lockDraft.footerSubtitle}
                    onChange={(e) => setLockDraft({ ...lockDraft, footerSubtitle: e.target.value })}
                    className="w-full h-9 px-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setIsPreviewOpen(true);
                  }}
                  className="sm:w-44 h-10 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer hover:bg-indigo-50"
                >
                  <Eye className="w-4 h-4" />
                  <span>{isBn ? 'লাইভ প্রিভিউ দেখুন' : 'Live Preview'}</span>
                </button>

                <button
                  type="button"
                  disabled={isSavingControl}
                  onClick={async () => {
                    if (isSavingControl) return;
                    const saved: SystemLockConfig = {
                      ...lockDraft,
                      updatedAt: new Date().toISOString()
                    };
                    setLockDraft(saved);
                    setIsSavingControl(true);
                    try {
                      const outcome = await onSaveSystemLock?.(saved);
                      if (outcome === false) {
                        showToast(isBn ? 'সার্ভারে সেভ হয়নি — পুনরায় চেষ্টা করুন!' : 'Failed to save to server!');
                      } else if (outcome === 'queued') {
                        showToast(isBn ? 'অফলাইনে সংরক্ষিত — নেট পেলেই সিঙ্ক হবে' : 'Saved offline — will sync when online');
                      } else {
                        sounds.playSuccess();
                        showToast(
                          saved.isLocked
                            ? isBn
                              ? 'ডিজাইন সার্ভারে সংরক্ষিত ও পুরো অ্যাপে কার্যকর হয়েছে!'
                              : 'System notice saved & active app-wide!'
                            : isBn
                            ? 'সিস্টেম নোটিশ টেমপ্লেট সংরক্ষিত হয়েছে (বর্তমানে আনলক মোডে)'
                            : 'Notice template saved (currently unlocked)'
                        );
                      }
                    } catch {
                      showToast(isBn ? 'সার্ভারে সেভ হয়নি!' : 'Failed to save!');
                    } finally {
                      setIsSavingControl(false);
                    }
                  }}
                  className="flex-1 h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-rose-600 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSavingControl
                      ? isBn
                        ? 'সার্ভারে সেভ হচ্ছে...'
                        : 'Saving...'
                      : lockDraft.isLocked
                      ? isBn
                        ? 'সেভ করুন ও লক পপ-আপ আপডেট করুন'
                        : 'Save & Update Live Lock Popup'
                      : isBn
                      ? 'ডিজাইন ও বার্তা সংরক্ষণ করুন'
                      : 'Save Template & Message'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : editingServiceId ? (
          <form onSubmit={handleSaveCustomNotice} className="max-w-3xl mx-auto bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase">
                {isBn ? 'কাস্টম নোটিশ ও শিরোনাম সম্পাদনা' : 'Edit Custom Notice & Title'}
              </h4>
              <button
                type="button"
                onClick={() => setEditingServiceId(null)}
                className="text-xs text-slate-500 hover:text-slate-700 font-bold cursor-pointer"
              >
                বাতিল
              </button>
            </div>

             <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                সেবা / ক্যাটাগরি শিরোনাম
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                className="w-full h-10 px-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {SUGGESTED_TITLES.map((t, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCustomTitle(isBn ? t.bn : t.en)}
                    className="px-2.5 py-1 text-[10px] bg-slate-200 dark:bg-slate-700 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 cursor-pointer"
                  >
                    {isBn ? t.bn : t.en}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                কাস্টম নোটিশ বার্তা (পপ আপে প্রদর্শিত হবে)
              </label>
              <textarea
                rows={3}
                value={customMsg}
                onChange={(e) => setCustomMsg(e.target.value)}
                placeholder="যেমন: এই সেবাটি বর্তমানে আপডেট করা হচ্ছে..."
                className="w-full p-3 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {SUGGESTED_MESSAGES.map((m, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCustomMsg(isBn ? m.bn : m.en)}
                    className="px-2.5 py-1 text-[10px] bg-slate-200 dark:bg-slate-700 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 cursor-pointer"
                  >
                    {isBn ? m.bn.substring(0, 15) + '...' : m.en.substring(0, 15) + '...'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                নোটিশ লগো বা ইমেজ আপলোড (স্বয়ংক্রিয় কম্প্রেসড ও স্থায়ী)
              </label>
              
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <label className="flex-1 flex items-center justify-center gap-2 h-10 px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80 cursor-pointer transition-all">
                    <Upload className="w-4 h-4 text-indigo-500" />
                    <span className="truncate">{isCompressingLogo ? 'কম্প্রেস হচ্ছে...' : (customLogoUrl ? 'নতুন লগো বাছাই করুন' : 'লগো বা ছবি নির্বাচন করুন')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      disabled={isCompressingLogo}
                      className="hidden"
                    />
                  </label>

                  {customLogoUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="h-10 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/40 text-xs font-bold flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                      title="লগো বাদ দিন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>বাদ দিন</span>
                    </button>
                  )}
                </div>

                {/* Logo Preview Card */}
                {customLogoUrl ? (
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <img 
                      src={customLogoUrl} 
                      alt="Service Logo" 
                      className="w-12 h-12 rounded-xl object-contain bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700" 
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">সংরক্ষিত কাস্টম লগো</p>
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">✓ পার্মানেন্ট ক্লাউড ও ডিভাইসে সংরক্ষিত থাকবে</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400">কোনো লগো যুক্ত না থাকলে নোটিশ পেইজে ডিফল্ট গিয়ার অ্যানিমেশন দেখানো হবে।</p>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>নোটিশ সংরক্ষণ করুন</span>
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60 px-3.5 py-2 rounded-2xl">
              {isBn
                ? 'কোনো সেবা বন্ধ করলে অ্যাডমিন বাদে সকল সাধারণ ইউজার, স্টাফ, সাব-অ্যাডমিন ও ভিজিটরের জন্য তা তাৎক্ষণিক বন্ধ হয়ে নোটিশ দেখাবে।'
                : 'Disabling a service immediately blocks all non-admin users (members, staff, sub-admins & visitors) with a notice screen.'}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {AVAILABLE_SERVICES.map(svc => {
              const status = statuses[svc.id] || { isActive: true, customMessage: '', title: '' };
              const isActive = status.isActive !== false;

              return (
                <div
                  key={svc.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-colors shadow-2xs ${
                    isActive 
                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800' 
                      : 'bg-slate-100/90 dark:bg-slate-800/90 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-100 dark:bg-slate-700/60 flex items-center justify-center shrink-0 border border-slate-200/60 dark:border-slate-700/60 mt-0.5 sm:mt-0">
                      {status.logoUrl ? (
                        <img src={status.logoUrl} alt={svc.nameBn} className="w-6 h-6 sm:w-7 sm:h-7 object-contain rounded-md" />
                      ) : (
                        <span className="text-xl">{svc.icon}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                          {isBn ? svc.nameBn : svc.nameEn}
                        </h4>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                          isActive 
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' 
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                        }`}>
                          {isActive ? (isBn ? 'সক্রিয় (চালু)' : 'Active') : (isBn ? 'নিষ্ক্রিয় (বন্ধ)' : 'Inactive')}
                        </span>
                      </div>
                      {svc.id === 'visitorMode' && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                          {isActive
                            ? (isBn
                                ? 'লগইন পেইজে লগইন ছাড়া ভিজিটর হিসেবে প্রবেশ চালু আছে'
                                : 'Guests can browse directly from Login page without account')
                            : (isBn
                                ? 'বন্ধ আছে — ভিজিটর অপশনে চাপ দিলে একাউন্ট খুলতে বলবে'
                                : 'Disabled — tapping Visitor Mode prompts users to create an account')}
                        </p>
                      )}
                      {status.customMessage && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 break-words leading-relaxed">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">নোটিশ: </span>
                          {status.customMessage}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 shrink-0 pt-2.5 border-t border-slate-100 dark:border-slate-800 w-full">
                    <button
                      onClick={() => handleOpenEdit(svc.id)}
                      className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 cursor-pointer"
                      title="নোটিশ কাস্টমাইজ করুন"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-indigo-500" />
                      <span>{isBn ? 'নোটিশ' : 'Notice'}</span>
                    </button>

                    <button
                      disabled={isSavingControl}
                      onClick={() => { void handleToggleActive(svc.id); }}
                      className={`h-8 sm:h-9 px-3 sm:px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all shadow-xs cursor-pointer disabled:opacity-60 ${
                        isActive
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                          : 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isActive ? (isBn ? 'চালু আছে' : 'Active') : (isBn ? 'বন্ধ আছে' : 'Inactive')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        )}

        {toast && (
          <div className="p-3 rounded-2xl bg-slate-900 text-white text-xs font-bold text-center">
            {toast}
          </div>
        )}
        </div>
      </main>

      {/* Live Preview Overlay for any of the 7 System Lock Templates */}
      {isPreviewOpen && (
        <SystemLockPopup
          config={lockDraft}
          lang={lang}
          previewMode={true}
          onClosePreview={() => setIsPreviewOpen(false)}
        />
      )}
    </div>
  );
};
