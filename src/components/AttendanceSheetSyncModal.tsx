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
  Calendar,
  Code2,
  ChevronDown,
  ChevronUp,
  Layers
} from 'lucide-react';
import type { StaffAttendanceRecord } from '../types';
import {
  AttendanceSheetSyncConfig,
  bulkUpsertAttendanceToSheet,
  fetchAttendanceFromSheet,
  generateAttendanceAppsScriptCode,
  getPendingAttendanceSheetOpsCount,
  isAttendanceSheetSyncActive,
  isValidAttendanceScriptUrl,
  saveAttendanceSheetConfig,
  testAttendanceSheetConnection
} from '../utils/attendanceSheetSync';
import { showToast } from '../utils/uiFeedback';
import { toBengaliNumber } from '../utils/formatters';

interface AttendanceSheetSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AttendanceSheetSyncConfig;
  attendanceRecords: StaffAttendanceRecord[];
  isAdmin: boolean;
  actorName?: string;
  onPulledFromSheet?: (records: StaffAttendanceRecord[]) => void;
}

export const AttendanceSheetSyncModal: React.FC<AttendanceSheetSyncModalProps> = ({
  isOpen,
  onClose,
  config,
  attendanceRecords,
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
  const [showGuide, setShowGuide] = useState(!isAttendanceSheetSyncActive(config));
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

  const pendingCount = getPendingAttendanceSheetOpsCount();
  const totalLocalRecords = attendanceRecords.length;
  const totalLocalMonths = new Set(attendanceRecords.map((r) => r.month).filter(Boolean)).size;
  const totalLocalStaff = new Set(attendanceRecords.map((r) => r.staffId).filter(Boolean)).size;
  const active = isAttendanceSheetSyncActive({ ...config, enabled, scriptUrl, secretToken });

  const handleCopyScript = async () => {
    const code = generateAttendanceAppsScriptCode(secretToken);
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      showToast('স্টাফ হাজিরা Apps Script কোড কপি হয়েছে — Google Sheet-এ পেস্ট করুন।', 'success');
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      showToast('কপি করা যায়নি — অনুগ্রহ করে ব্রাউজারের কপি অনুমতি দিন।', 'warning');
    }
  };

  const handleTest = async () => {
    const url = scriptUrl.trim();
    if (!isValidAttendanceScriptUrl(url)) {
      const msg = 'সঠিক Google Apps Script Web App URL দিন (https://script.google.com/macros/s/.../exec)';
      setStatusMsg({ type: 'err', text: msg });
      showToast(msg, 'error');
      return;
    }
    setTesting(true);
    setStatusMsg(null);
    const res = await testAttendanceSheetConnection(url, secretToken.trim());
    setTesting(false);
    if (res.ok) {
      const msg = `সংযোগ সফল! শিটে ${toBengaliNumber(res.totalRecords || 0)}টি হাজিরা রেকর্ড (${toBengaliNumber(res.totalStaff || 0)} জন স্টাফ, ${toBengaliNumber(res.totalMonths || 0)} মাস) রয়েছে।`;
      setStatusMsg({ type: 'ok', text: msg });
      showToast(msg, 'success');
    } else {
      setStatusMsg({ type: 'err', text: res.error || res.message || 'সংযোগ ব্যর্থ হয়েছে' });
      showToast(res.error || res.message || 'সংযোগ ব্যর্থ হয়েছে', 'error');
    }
  };

  const handleSave = async () => {
    if (!isAdmin) return;
    setSaving(true);
    setStatusMsg(null);
    const res = await saveAttendanceSheetConfig(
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
      showToast(res.error || 'সেভ করা যায়নি', 'error');
      return;
    }
    const msg = res.savedToCloud
      ? 'হাজিরা গুগল শিট সেটিংস ক্লাউড ও এই ডিভাইসে সেভ হয়েছে।'
      : 'সেটিংস এই ডিভাইসে সেভ হয়েছে (ফায়ারবেস কোটা শেষ থাকায় ক্লাউড আপডেট হয়নি)।';
    setStatusMsg({ type: 'ok', text: msg });
    showToast(msg, 'success');
  };

  const handleBulkSync = async () => {
    if (!isAdmin) return;
    const url = scriptUrl.trim();
    if (!isValidAttendanceScriptUrl(url)) {
      showToast('প্রথমে সঠিক Apps Script Web App URL দিয়ে চালু করুন।', 'error');
      return;
    }
    if (attendanceRecords.length === 0) {
      showToast('শিটে পাঠানোর মতো কোনো হাজিরা রেকর্ড পাওয়া যায়নি।', 'warning');
      return;
    }
    setBulkSyncing(true);
    setStatusMsg(null);
    const tempCfg: AttendanceSheetSyncConfig = {
      ...config,
      enabled: true,
      scriptUrl: url,
      sheetUrl: sheetUrl.trim(),
      secretToken: secretToken.trim(),
      readFromSheetOnly,
      updatedAt: new Date().toISOString()
    };
    await saveAttendanceSheetConfig(
      {
        enabled: true,
        scriptUrl: url,
        sheetUrl: sheetUrl.trim(),
        secretToken: secretToken.trim(),
        readFromSheetOnly
      },
      actorName
    );
    const res = await bulkUpsertAttendanceToSheet(attendanceRecords, tempCfg);
    setBulkSyncing(false);
    if (res.ok) {
      const msg = `সফল! মোট ${toBengaliNumber(res.totalRecords || 0)}টি হাজিরা রেকর্ড (${toBengaliNumber(res.totalMonths || 0)}টি মাসের ট্যাব + মাসিক সারসংক্ষেপ) গুগল শিটে পাঠানো হয়েছে।`;
      setStatusMsg({ type: 'ok', text: msg });
      showToast(msg, 'success');
    } else {
      setStatusMsg({ type: 'err', text: res.error || 'পাঠানো যায়নি' });
      showToast(res.error || 'পাঠানো যায়নি', 'error');
    }
  };

  const handlePull = async () => {
    if (!isAdmin) return;
    const url = scriptUrl.trim();
    if (!isValidAttendanceScriptUrl(url)) {
      showToast('প্রথমে সঠিক Apps Script Web App URL দিন।', 'error');
      return;
    }
    setPulling(true);
    setStatusMsg(null);
    const tempCfg: AttendanceSheetSyncConfig = {
      ...config,
      enabled: true,
      scriptUrl: url,
      secretToken: secretToken.trim(),
      readFromSheetOnly,
      updatedAt: new Date().toISOString()
    };
    const res = await fetchAttendanceFromSheet(tempCfg);
    setPulling(false);
    if (res.ok) {
      onPulledFromSheet?.(res.records);
      const msg = `শিট থেকে ${toBengaliNumber(res.records.length)}টি হাজিরা রেকর্ড সফলভাবে আনা হয়েছে।`;
      setStatusMsg({ type: 'ok', text: msg });
      showToast(msg, 'success');
    } else {
      setStatusMsg({ type: 'err', text: res.error || 'ডেটা আনা যায়নি' });
      showToast(res.error || 'ডেটা আনা যায়নি', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-teal-50/90 via-white to-emerald-50/70 dark:from-teal-950/30 dark:via-slate-900 dark:to-emerald-950/20">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                স্টাফ হাজিরা গুগল শিট সিঙ্ক
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                ফায়ারবেসের মতোই হাজিরা রেকর্ড + মাসিক সারসংক্ষেপ + মাসভিত্তিক ট্যাব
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
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-2xl bg-teal-50/80 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-800/40 p-2 text-center">
              <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                <Layers className="w-3 h-3" /> রেকর্ড
              </div>
              <div className="text-sm sm:text-base font-black text-teal-900 dark:text-teal-100 mt-0.5 tabular-nums">
                {toBengaliNumber(totalLocalRecords)}
              </div>
            </div>
            <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40 p-2 text-center">
              <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                <Users className="w-3 h-3" /> স্টাফ
              </div>
              <div className="text-sm sm:text-base font-black text-emerald-900 dark:text-emerald-100 mt-0.5 tabular-nums">
                {toBengaliNumber(totalLocalStaff)}
              </div>
            </div>
            <div className="rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/40 p-2 text-center">
              <div className="flex items-center justify-center gap-1 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                <Calendar className="w-3 h-3" /> মাস
              </div>
              <div className="text-sm sm:text-base font-black text-sky-900 dark:text-sky-100 mt-0.5 tabular-nums">
                {toBengaliNumber(totalLocalMonths)}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-2 text-center">
              <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300">স্ট্যাটাস</div>
              <div className={`text-xs font-extrabold mt-1 ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                {active ? 'সক্রিয়' : 'বন্ধ'}
              </div>
            </div>
          </div>

          {pendingCount > 0 && (
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 p-3 text-xs text-amber-800 dark:text-amber-200 font-medium">
              {toBengaliNumber(pendingCount)}টি হাজিরা পরিবর্তন গুগল শিটে পাঠানোর অপেক্ষায় রয়েছে। ইন্টারনেট ঠিক থাকলে বা "সব হাজিরা শিটে পাঠান" চাপলে সিঙ্ক হয়ে যাবে।
            </div>
          )}

          {/* Dual-Sync Toggle */}
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                স্বয়ংক্রিয় ডুয়াল-সিঙ্ক চালু করুন
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                হাজিরা দিলে, এডিট, ডিলিট বা রিস্টোর করলে ফায়ারবেস ও গুগল শিট দুই জায়গাতেই একসাথে সেভ হবে
              </div>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!isAdmin}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-5 h-5 accent-teal-600 shrink-0 cursor-pointer"
            />
          </label>

          {/* Sheet-First Read Mode Toggle */}
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                শিট থেকে হাজিরা পড়ুন — ফায়ারবেস রিড লিমিট বাঁচান
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                চালু থাকলে স্টাফ হাজিরা সরাসরি গুগল শিট থেকে পড়া হবে। ফায়ারবেসের কোটা শেষ থাকলেও হাজিরা গুগল শিটে সেভ হয়ে যাবে।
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

          {/* Inputs */}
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
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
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
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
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
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                />
              </div>
            </div>
          </div>

          {config.lastSyncedAt && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between px-1">
              <span>সর্বশেষ সিঙ্ক: {new Date(config.lastSyncedAt).toLocaleString('bn-BD')}</span>
              {config.totalRecords !== undefined && (
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  শিটে রেকর্ড: {toBengaliNumber(config.totalRecords)}টি
                </span>
              )}
            </div>
          )}

          {statusMsg && (
            <div
              className={`rounded-2xl p-3 text-xs font-semibold flex items-start gap-2 border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              টেস্ট করুন
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={!isAdmin || saving}
              className="h-10 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              সেভ করুন
            </button>

            <button
              type="button"
              onClick={handlePull}
              disabled={!isAdmin || pulling}
              className="h-10 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <DownloadCloud className={`w-3.5 h-3.5 ${pulling ? 'animate-pulse' : ''}`} />
              শিট থেকে আনুন
            </button>

            {sheetUrl.trim() ? (
              <a
                href={sheetUrl.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                শিট খুলুন
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                className="h-10 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                সেটআপ গাইড
              </button>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={handleBulkSync}
              disabled={bulkSyncing}
              className="w-full h-11 rounded-2xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
            >
              {bulkSyncing ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <UploadCloud className="w-4 h-4" />
              )}
              {bulkSyncing ? 'সব হাজিরা শিটে পাঠানো হচ্ছে...' : 'সব হাজিরা এখনই গুগল শিটে পাঠান'}
            </button>
          )}

          {/* Setup Guide & Apps Script Copy */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Code2 className="w-4 h-4 text-teal-600" />
                গুগল শিট সেটআপ গাইড ও Apps Script কোড (৫ ধাপ)
              </span>
              {showGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showGuide && (
              <div className="p-3.5 space-y-3 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900">
                <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                  <li>Google Sheets-এ একটি নতুন স্প্রেডশিট খুলুন (যেমন: <b>“প্রত্যাশা স্টাফ হাজিরা”</b>)।</li>
                  <li>উপরের মেনু থেকে <b>Extensions → Apps Script</b> খুলুন এবং আগের কোড মুছে নিচের কোডটি পেস্ট করুন।</li>
                  <li><b>Save</b> চাপুন, তারপর <b>Deploy → New deployment → Web app</b> নির্বাচন করুন।</li>
                  <li><b>Execute as: Me</b> এবং <b>Who has access: Anyone</b> দিয়ে Deploy করুন ও অনুমতি (Authorize) দিন।</li>
                  <li>প্রাপ্ত <b>Web app URL</b> কপি করে উপরের ঘরে বসিয়ে <b>সেভ করুন</b> ও <b>সব হাজিরা পাঠান</b> চাপুন।</li>
                </ol>

                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  {copiedCode ? 'Apps Script কোড কপি হয়েছে!' : 'হাজিরা Apps Script কোড কপি করুন'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
