import React, { useEffect, useState } from 'react';
import {
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  ExternalLink,
  ShieldCheck,
  Users,
  Code2,
  ChevronDown,
  ChevronUp,
  Layers
} from 'lucide-react';
import type { StaffAccount } from '../types';
import {
  StaffSheetSyncConfig,
  bulkSyncStaffToSheet,
  fetchStaffFromSheet,
  generateStaffAppsScriptCode,
  getPendingStaffSheetOpsCount,
  isStaffSheetSyncActive,
  isValidStaffScriptUrl,
  saveStaffSheetConfig,
  testStaffSheetConnection
} from '../utils/staffSheetSync';
import { showToast } from '../utils/uiFeedback';
import { toBengaliNumber } from '../utils/formatters';

const notifySuccess = (title: string, detail?: string) => showToast(detail ? `${title} — ${detail}` : title, 'success');
const notifyError = (title: string, detail?: string) => showToast(detail ? `${title} — ${detail}` : title, 'error');
const notifyWarning = (title: string, detail?: string) => showToast(detail ? `${title} — ${detail}` : title, 'warning');

interface StaffSheetSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: StaffSheetSyncConfig;
  staffAccounts: StaffAccount[];
  isAdmin: boolean;
  actorName?: string;
  onPulledFromSheet?: (sheetStaff: StaffAccount[]) => void;
}

export const StaffSheetSyncModal: React.FC<StaffSheetSyncModalProps> = ({
  isOpen,
  onClose,
  config,
  staffAccounts,
  isAdmin,
  actorName,
  onPulledFromSheet
}) => {
  const [enabled, setEnabled] = useState(config.enabled);
  const [scriptUrl, setScriptUrl] = useState(config.scriptUrl);
  const [sheetUrl, setSheetUrl] = useState(config.sheetUrl || '');
  const [secretToken, setSecretToken] = useState(config.secretToken || '');
  const [readFromSheetOnly, setReadFromSheetOnly] = useState(config.readFromSheetOnly !== false);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bulkSyncing, setBulkSyncing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showGuide, setShowGuide] = useState(!isStaffSheetSyncActive(config));
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setEnabled(config.enabled);
    setScriptUrl(config.scriptUrl);
    setSheetUrl(config.sheetUrl || '');
    setSecretToken(config.secretToken || '');
    setReadFromSheetOnly(config.readFromSheetOnly !== false);
    setStatusMsg(null);
  }, [isOpen, config.enabled, config.scriptUrl, config.sheetUrl, config.secretToken, config.readFromSheetOnly]);

  if (!isOpen) return null;

  const pendingCount = getPendingStaffSheetOpsCount();
  const totalLocalPeople = staffAccounts.length;
  const totalLocalTxs = staffAccounts.reduce((s, acc) => s + (Array.isArray(acc.transactions) ? acc.transactions.length : 0), 0);
  const active = isStaffSheetSyncActive({ ...config, enabled, scriptUrl, secretToken });

  const handleCopyScript = async () => {
    const code = generateStaffAppsScriptCode(secretToken);
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      notifySuccess('কোম্পানি পাওনা Apps Script কোড কপি হয়েছে', 'নতুন Google Sheet-এ Apps Script খুলে পেস্ট করুন।');
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      notifyWarning('কপি করা যায়নি', 'অনুগ্রহ করে ব্রাউজারের কপি অনুমতি দিন।');
    }
  };

  const handleTest = async () => {
    const url = scriptUrl.trim();
    if (!isValidStaffScriptUrl(url)) {
      const msg = 'সঠিক Google Apps Script Web App URL দিন (https://script.google.com/macros/s/.../exec)';
      setStatusMsg({ type: 'err', text: msg });
      notifyError('URL সঠিক নয়', msg);
      return;
    }
    setTesting(true);
    setStatusMsg(null);
    const res = await testStaffSheetConnection(url, secretToken.trim());
    setTesting(false);
    if (res.ok) {
      const msg = `সংযোগ সফল! শিটে ${toBengaliNumber(res.totalPeople || 0)} জন ব্যক্তি (${toBengaliNumber(res.totalTabs || 0)}টি আলাদা ট্যাব) ও ${toBengaliNumber(res.totalTransactions || 0)}টি লেনদেন রয়েছে।`;
      setStatusMsg({ type: 'ok', text: msg });
      notifySuccess('গুগল শিট সংযোগ সফল', msg);
    } else {
      setStatusMsg({ type: 'err', text: res.error || 'সংযোগ ব্যর্থ হয়েছে' });
      notifyError('সংযোগ ব্যর্থ', res.error || 'URL ও Deploy সেটিংস যাচাই করুন।');
    }
  };

  const handleSave = async () => {
    if (!isAdmin) return;
    setSaving(true);
    setStatusMsg(null);
    const res = await saveStaffSheetConfig(
      {
        enabled,
        scriptUrl: scriptUrl.trim(),
        sheetUrl: sheetUrl.trim(),
        secretToken: secretToken.trim(),
        readFromSheetOnly
      },
      actorName
    );
    setSaving(false);
    if (!res.ok) {
      setStatusMsg({ type: 'err', text: res.error || 'সেভ করা যায়নি' });
      notifyError('সেভ ব্যর্থ', res.error || 'তথ্য যাচাই করুন।');
      return;
    }
    const msg = res.savedToCloud
      ? 'সেটিংস ফায়ারবেস ও এই ডিভাইসে সফলভাবে সেভ হয়েছে।'
      : 'সেটিংস এই ডিভাইসে সেভ হয়েছে (ফায়ারবেস কোটা শেষ থাকায় ক্লাউড আপডেট হয়নি)।';
    setStatusMsg({ type: 'ok', text: msg });
    notifySuccess('সেটিংস সংরক্ষিত', msg);
  };

  const handleBulkSync = async () => {
    if (!isAdmin) return;
    const url = scriptUrl.trim();
    if (!isValidStaffScriptUrl(url)) {
      notifyError('URL সঠিক নয়', 'প্রথমে সঠিক Apps Script Web App URL দিয়ে চালু করুন।');
      return;
    }
    if (staffAccounts.length === 0) {
      notifyWarning('কোনো ব্যক্তি নেই', 'কোম্পানি পাওনা তালিকায় পাঠানোর মতো কোনো হিসাব পাওয়া যায়নি।');
      return;
    }
    setBulkSyncing(true);
    setStatusMsg(null);
    // Ensure config is active for this call
    const tempCfg: StaffSheetSyncConfig = {
      ...config,
      enabled: true,
      scriptUrl: url,
      sheetUrl: sheetUrl.trim(),
      secretToken: secretToken.trim(),
      readFromSheetOnly,
      updatedAt: new Date().toISOString()
    };
    await saveStaffSheetConfig(
      {
        enabled: true,
        scriptUrl: url,
        sheetUrl: sheetUrl.trim(),
        secretToken: secretToken.trim(),
        readFromSheetOnly
      },
      actorName
    );
    const res = await bulkSyncStaffToSheet(staffAccounts, tempCfg);
    setBulkSyncing(false);
    if (res.ok) {
      const msg = `সফল! ${toBengaliNumber(res.totalPeople || 0)} জন ব্যক্তির হিসাব ${toBengaliNumber(res.totalTabs || 0)}টি আলাদা ট্যাবে ও মোট ${toBengaliNumber(res.totalTransactions || 0)}টি লেনদেন গুগল শিটে পাঠানো হয়েছে।`;
      setStatusMsg({ type: 'ok', text: msg });
      notifySuccess('সবাইকে আলাদা ট্যাবে পাঠানো হয়েছে', msg);
    } else {
      setStatusMsg({ type: 'err', text: res.error || 'পাঠানো যায়নি' });
      notifyError('সিঙ্ক ব্যর্থ', res.error || 'আবার চেষ্টা করুন।');
    }
  };

  const handlePull = async () => {
    if (!isAdmin) return;
    const url = scriptUrl.trim();
    if (!isValidStaffScriptUrl(url)) {
      notifyError('URL সঠিক নয়', 'প্রথমে সঠিক Apps Script Web App URL দিন।');
      return;
    }
    setPulling(true);
    setStatusMsg(null);
    const tempCfg: StaffSheetSyncConfig = {
      ...config,
      enabled: true,
      scriptUrl: url,
      secretToken: secretToken.trim(),
      updatedAt: new Date().toISOString()
    };
    const res = await fetchStaffFromSheet(tempCfg);
    setPulling(false);
    if (res.ok) {
      onPulledFromSheet?.(res.staffList);
      const totalTxs = res.staffList.reduce((s, a) => s + (a.transactions?.length || 0), 0);
      const msg = `শিট থেকে ${toBengaliNumber(res.staffList.length)} জন ব্যক্তি ও ${toBengaliNumber(totalTxs)}টি লেনদেন সফলভাবে আনা হয়েছে।`;
      setStatusMsg({ type: 'ok', text: msg });
      notifySuccess('গুগল শিট থেকে সিঙ্ক সফল', msg);
    } else {
      setStatusMsg({ type: 'err', text: res.error || 'ডেটা আনা যায়নি' });
      notifyError('শিট থেকে আনা ব্যর্থ', res.error || 'সংযোগ যাচাই করুন।');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-rose-50/80 via-white to-emerald-50/60 dark:from-rose-950/30 dark:via-slate-900 dark:to-emerald-950/20">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                কোম্পানি পাওনা গুগল শিট সিঙ্ক
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                প্রতিটি ব্যক্তির নামে আলাদা ট্যাব + সারসংক্ষেপ ট্যাব
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Quick stats */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/40 p-2.5 text-center">
              <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                <Users className="w-3 h-3" /> ব্যক্তি / ট্যাব
              </div>
              <div className="text-base font-black text-rose-900 dark:text-rose-100 mt-0.5">
                {toBengaliNumber(totalLocalPeople)}
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40 p-2.5 text-center">
              <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                <Layers className="w-3 h-3" /> মোট লেনদেন
              </div>
              <div className="text-base font-black text-emerald-900 dark:text-emerald-100 mt-0.5">
                {toBengaliNumber(totalLocalTxs)}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-2.5 text-center">
              <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300">সিঙ্ক স্ট্যাটাস</div>
              <div className={`text-xs font-extrabold mt-1 ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                {active ? 'সক্রিয়' : 'বন্ধ'}
              </div>
            </div>
          </div>

          {pendingCount > 0 && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 p-3 text-xs text-amber-800 dark:text-amber-200 font-medium">
              {toBengaliNumber(pendingCount)}টি পরিবর্তন শিটে পাঠানোর অপেক্ষায় রয়েছে। ইন্টারনেট ঠিক থাকলে বা "সবাইকে আলাদা ট্যাবে পাঠান" চাপলে সিঙ্ক হয়ে যাবে।
            </div>
          )}

          {/* Enable Toggle */}
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                স্বয়ংক্রিয় ডুয়াল-সিঙ্ক চালু করুন
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                ফায়ারবেসে সেভ, এডিট, ডিলিট ও রিস্টোর করলে গুগল শিটেও একই সাথে আপডেট হবে
              </div>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!isAdmin}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-5 h-5 accent-rose-600 shrink-0 cursor-pointer"
            />
          </label>

          {/* Sheet-First Read Mode Toggle */}
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                শিট থেকে ডেটা পড়ুন — ফায়ারবেস রিড লিমিট বাঁচান
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                চালু থাকলে কোম্পানি পাওনা ও কালেকশনের সব হিসাব সরাসরি গুগল শিট থেকে পড়া হবে। সেভ/এডিট/ডিলিট আগের মতোই ফায়ারবেস ও শিট দুই জায়গাতেই হবে।
              </div>
            </div>
            <input
              type="checkbox"
              checked={readFromSheetOnly}
              disabled={!isAdmin}
              onChange={(e) => setReadFromSheetOnly(e.target.checked)}
              className="w-5 h-5 accent-sky-600 shrink-0 cursor-pointer"
            />
          </label>

          {/* Script URL */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Google Apps Script Web App URL *
              </label>
              <input
                type="url"
                value={scriptUrl}
                disabled={!isAdmin}
                onChange={(e) => setScriptUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/40"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Google Sheet লিংক (ঐচ্ছিক)
                </label>
                <input
                  type="url"
                  value={sheetUrl}
                  disabled={!isAdmin}
                  onChange={(e) => setSheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> সিক্রেট টোকেন (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={secretToken}
                  disabled={!isAdmin}
                  onChange={(e) => setSecretToken(e.target.value)}
                  placeholder="খালি রাখলেও কাজ করবে"
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                />
              </div>
            </div>
          </div>

          {config.lastSyncedAt && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between px-1">
              <span>সর্বশেষ সিঙ্ক: {new Date(config.lastSyncedAt).toLocaleString('bn-BD')}</span>
              {config.totalTabs !== undefined && (
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  শিটে ট্যাব: {toBengaliNumber(config.totalTabs)}টি
                </span>
              )}
            </div>
          )}

          {statusMsg && (
            <div
              className={`rounded-2xl p-3 text-xs font-semibold flex items-start gap-2 border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-800 dark:text-rose-200'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <span className="leading-relaxed">{statusMsg.text}</span>
            </div>
          )}

          {/* Action Buttons */}
          {isAdmin && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || !scriptUrl.trim()}
                  className="h-10 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                  {testing ? 'যাচাই হচ্ছে...' : 'সংযোগ যাচাই'}
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving ? 'সেভ হচ্ছে...' : 'সেটিংস সেভ করুন'}
                </button>
              </div>

              <button
                type="button"
                onClick={handleBulkSync}
                disabled={bulkSyncing || !scriptUrl.trim()}
                className="w-full h-11 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <UploadCloud className={`w-4 h-4 ${bulkSyncing ? 'animate-bounce' : ''}`} />
                {bulkSyncing ? 'প্রতিটি ব্যক্তির আলাদা ট্যাব তৈরি হচ্ছে...' : 'সবাইকে আলাদা ট্যাবে পাঠান (ফুল সিঙ্ক)'}
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePull}
                  disabled={pulling || !scriptUrl.trim()}
                  className="h-10 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <DownloadCloud className={`w-3.5 h-3.5 ${pulling ? 'animate-bounce' : ''}`} />
                  {pulling ? 'আনা হচ্ছে...' : 'শিট থেকে ডেটা আনুন'}
                </button>
                {sheetUrl.trim() && (
                  <a
                    href={sheetUrl.trim()}
                    target="_blank"
                    rel="noreferrer"
                    className="h-10 px-3 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    গুগল শিট খুলুন
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Setup Guide & Script Copy */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-rose-600" />
                Apps Script কোড ও সেটআপ গাইড
              </span>
              {showGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showGuide && (
              <div className="p-3.5 space-y-3 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900">
                <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                  <li>একটি <strong>নতুন Google Sheet</strong> তৈরি করুন (যেমন: <em>কোম্পানি পাওনা ও কালেকশন</em>)।</li>
                  <li>শিটের মেনু থেকে <strong>Extensions → Apps Script</strong> খুলুন।</li>
                  <li>নিচের বাটনে ক্লিক করে কোড কপি করুন এবং পুরনো কোড মুছে পেস্ট করে সেভ করুন।</li>
                  <li><strong>Deploy → New deployment → Web app</strong> সিলেক্ট করুন।</li>
                  <li><strong>Execute as: Me</strong> এবং <strong>Who has access: Anyone</strong> দিয়ে Deploy করে পাওয়া URL-টি উপরে পেস্ট করুন।</li>
                </ol>
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 p-2.5 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
                  <strong>নোট:</strong> এই স্ক্রিপ্টটি স্বয়ংক্রিয়ভাবে একটি <strong>সারসংক্ষেপ</strong> ট্যাব এবং প্রতিটি ব্যক্তির নামে আলাদা আলাদা ট্যাব তৈরি করে। কারো নাম পরিবর্তন করলে নতুন ট্যাব না বানিয়ে আগের ট্যাবটিই রিনেম করে নেয়।
                </div>
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="w-full h-10 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedCode ? 'কোড কপি হয়েছে!' : 'কোম্পানি পাওনা Apps Script কোড কপি করুন'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
