import React, { useState, useEffect } from 'react';
import {
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Upload,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Save,
  Zap,
  Clock,
  Boxes
} from 'lucide-react';
import {
  AyByaySheetSyncConfig,
  generateAyByayAppsScriptCode,
  isValidAppsScriptUrl,
  isInventorySheetSyncActive,
  resolveInventorySheetTarget,
  pingAyByaySheetScript,
  saveAyByaySheetConfig,
  bulkSyncAyByayTransactionsToSheet,
  bulkSyncInventoryToSheet,
  getSheetPendingCount
} from '../../../utils/ayByaySheetSync';
import type { Transaction, InventoryItem, InventoryLog } from '../types';
import { showToast } from '../../../utils/uiFeedback';

interface SheetSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AyByaySheetSyncConfig;
  transactions: Transaction[];
  inventoryItems?: InventoryItem[];
  inventoryLogs?: InventoryLog[];
  isAdmin: boolean;
  actorName?: string;
  onPullNow: () => Promise<{ ok: boolean; count?: number; invCount?: number; logCount?: number; error?: string }>;
}

export const SheetSyncModal: React.FC<SheetSyncModalProps> = ({
  isOpen,
  onClose,
  config,
  transactions,
  inventoryItems = [],
  inventoryLogs = [],
  isAdmin,
  actorName,
  onPullNow
}) => {
  const [enabled, setEnabled] = useState(config.enabled);
  const [scriptUrl, setScriptUrl] = useState(config.scriptUrl || '');
  const [sheetUrl, setSheetUrl] = useState(config.sheetUrl || '');
  const [secretToken, setSecretToken] = useState(config.secretToken || '');

  // Inventory Google Sheet state
  const [inventoryEnabled, setInventoryEnabled] = useState(config.inventoryEnabled !== false);
  const [useSeparateInv, setUseSeparateInv] = useState(Boolean(config.useSeparateInventorySheet));
  const [invScriptUrl, setInvScriptUrl] = useState(config.inventoryScriptUrl || '');
  const [invSheetUrl, setInvSheetUrl] = useState(config.inventorySheetUrl || '');
  const [invSecretToken, setInvSecretToken] = useState(config.inventorySecretToken || '');
  const [readFromSheetOnly, setReadFromSheetOnly] = useState(config.readFromSheetOnly !== false);

  const [isTesting, setIsTesting] = useState(false);
  const [isTestingInv, setIsTestingInv] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [isBulkSyncing, setIsBulkSyncing] = useState(false);
  const [isBulkSyncingInv, setIsBulkSyncingInv] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [invTestResult, setInvTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [showGuide, setShowGuide] = useState(!config.scriptUrl && !config.inventoryScriptUrl);
  const [copiedScript, setCopiedScript] = useState(false);
  const [pendingCount, setPendingCount] = useState(() => getSheetPendingCount());

  useEffect(() => {
    if (isOpen) {
      setEnabled(config.enabled);
      setScriptUrl(config.scriptUrl || '');
      setSheetUrl(config.sheetUrl || '');
      setSecretToken(config.secretToken || '');
      setInventoryEnabled(config.inventoryEnabled !== false);
      setUseSeparateInv(Boolean(config.useSeparateInventorySheet));
      setInvScriptUrl(config.inventoryScriptUrl || '');
      setInvSheetUrl(config.inventorySheetUrl || '');
      setInvSecretToken(config.inventorySecretToken || '');
      setReadFromSheetOnly(config.readFromSheetOnly !== false);
      setTestResult(null);
      setInvTestResult(null);
      setPendingCount(getSheetPendingCount());
      if (!config.scriptUrl && !config.inventoryScriptUrl) setShowGuide(true);
    }
  }, [isOpen, config]);

  if (!isOpen) return null;

  const isConnected = config.enabled && isValidAppsScriptUrl(config.scriptUrl);
  const invTarget = resolveInventorySheetTarget(config);
  const isInvConnected = isInventorySheetSyncActive(config);

  const handleTest = async () => {
    if (!scriptUrl.trim()) {
      showToast('প্রথমে Apps Script Web App URL পেস্ট করুন', 'error');
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    const res = await pingAyByaySheetScript(scriptUrl.trim(), secretToken.trim());
    setIsTesting(false);
    setTestResult({ ok: res.ok, message: res.message });
    showToast(res.ok ? `✅ ${res.message}` : `❌ ${res.message}`, res.ok ? 'success' : 'error');
  };

  const handleTestInv = async () => {
    if (!invScriptUrl.trim()) {
      showToast('প্রথমে মালামাল স্টকের Apps Script URL পেস্ট করুন', 'error');
      return;
    }
    setIsTestingInv(true);
    setInvTestResult(null);
    const res = await pingAyByaySheetScript(invScriptUrl.trim(), invSecretToken.trim());
    setIsTestingInv(false);
    setInvTestResult({ ok: res.ok, message: res.message });
    showToast(res.ok ? `✅ ${res.message}` : `❌ ${res.message}`, res.ok ? 'success' : 'error');
  };

  const handleSave = async () => {
    if (enabled && !isValidAppsScriptUrl(scriptUrl.trim())) {
      showToast('আয়-ব্যয়ের জন্য সঠিক Google Apps Script Web App URL দিন', 'error');
      return;
    }
    if (inventoryEnabled && useSeparateInv && !isValidAppsScriptUrl(invScriptUrl.trim())) {
      showToast('মালামাল স্টকের জন্য সঠিক আলাদা Google Apps Script Web App URL দিন', 'error');
      return;
    }
    setIsSaving(true);
    const res = await saveAyByaySheetConfig(
      {
        enabled,
        scriptUrl: scriptUrl.trim(),
        sheetUrl: sheetUrl.trim(),
        secretToken: secretToken.trim(),
        inventoryEnabled,
        useSeparateInventorySheet: useSeparateInv,
        inventoryScriptUrl: invScriptUrl.trim(),
        inventorySheetUrl: invSheetUrl.trim(),
        inventorySecretToken: invSecretToken.trim(),
        readFromSheetOnly
      },
      actorName
    );
    setIsSaving(false);
    if (!res.ok) {
      showToast(res.error || 'সংরক্ষণ ব্যর্থ হয়েছে', 'error');
      return;
    }
    if (res.savedToCloud) {
      showToast(
        enabled || (inventoryEnabled && useSeparateInv)
          ? '✅ গুগল শিট সেটিংস ক্লাউডে সংরক্ষিত হয়েছে! সব অ্যাডমিন/সাব-অ্যাডমিন ডিভাইসে কাজ করবে।'
          : '✅ গুগল শিট সেটিংস সংরক্ষিত হয়েছে।',
        'success'
      );
    } else {
      showToast(
        '⚠️ ফায়ারবেস লিমিট থাকায় কেবল এই ডিভাইসে সংরক্ষিত হয়েছে। পরে আবার সেভ করলে সব ডিভাইসে চলে যাবে।',
        'success'
      );
    }
  };

  const handlePull = async () => {
    setIsPulling(true);
    const res = await onPullNow();
    setIsPulling(false);
    setPendingCount(getSheetPendingCount());
    if (res.ok) {
      const invMsg =
        typeof res.invCount === 'number'
          ? ` ও মালামাল ${res.invCount} টি (লগ ${res.logCount ?? 0} টি)`
          : '';
      showToast(`✅ গুগল শিট থেকে লেনদেন ${res.count ?? 0} টি${invMsg} সিঙ্ক ও মার্জ হয়েছে!`, 'success');
    } else {
      showToast(`❌ গুগল শিট সিঙ্ক ব্যর্থ: ${res.error || 'সংযোগ যাচাই করুন'}`, 'error');
    }
  };

  const handleBulkSyncTx = async () => {
    if (!isValidAppsScriptUrl(scriptUrl.trim())) {
      showToast('প্রথমে সঠিক আয়-ব্যয় Apps Script URL দিন', 'error');
      return;
    }
    setIsBulkSyncing(true);
    const res = await bulkSyncAyByayTransactionsToSheet(transactions, {
      ...config,
      enabled: true,
      scriptUrl: scriptUrl.trim(),
      secretToken: secretToken.trim()
    });
    setIsBulkSyncing(false);
    setPendingCount(getSheetPendingCount());
    if (res.ok) {
      showToast(
        `✅ আয়-ব্যয় সিঙ্ক সফল! নতুন: ${res.added ?? 0}, আপডেট: ${res.updated ?? 0}, মোট: ${res.total ?? 0}`,
        'success'
      );
    } else {
      showToast(`❌ বাল্ক সিঙ্ক ব্যর্থ: ${res.error || 'আবার চেষ্টা করুন'}`, 'error');
    }
  };

  const handleBulkSyncInventory = async () => {
    const targetUrl = useSeparateInv ? invScriptUrl.trim() : scriptUrl.trim();
    const targetToken = useSeparateInv ? invSecretToken.trim() : secretToken.trim();
    if (!isValidAppsScriptUrl(targetUrl)) {
      showToast('মালামাল স্টকের জন্য প্রথমে সঠিক Apps Script URL দিন', 'error');
      return;
    }
    setIsBulkSyncingInv(true);
    const res = await bulkSyncInventoryToSheet(inventoryItems, inventoryLogs, {
      ...config,
      enabled: true,
      scriptUrl: scriptUrl.trim(),
      secretToken: secretToken.trim(),
      inventoryEnabled: true,
      useSeparateInventorySheet: useSeparateInv,
      inventoryScriptUrl: invScriptUrl.trim(),
      inventorySecretToken: invSecretToken.trim()
    });
    setIsBulkSyncingInv(false);
    setPendingCount(getSheetPendingCount());
    if (res.ok) {
      showToast(
        `✅ মালামাল স্টক সিঙ্ক সফল! পণ্য: ${res.itemsTotal ?? 0} টি, লগ: ${res.logsTotal ?? 0} টি`,
        'success'
      );
    } else {
      showToast(
        `❌ মালামাল সিঙ্ক ব্যর্থ: ${res.error || 'Apps Script-এ নতুন কোড পেস্ট করে Deploy করুন'}`,
        'error'
      );
    }
  };

  const handleCopyScript = async () => {
    const tokenForCopy = (useSeparateInv ? invSecretToken : secretToken).trim() || secretToken.trim();
    const code = generateAyByayAppsScriptCode(tokenForCopy);
    try {
      await navigator.clipboard.writeText(code);
      setCopiedScript(true);
      showToast('✅ ৩-ট্যাব Apps Script কোড কপি হয়েছে (আয়-ব্যয় + মালামাল স্টক + লগ)!', 'success');
      window.setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedScript(true);
        showToast('✅ ৩-ট্যাব Apps Script কোড কপি হয়েছে!', 'success');
        window.setTimeout(() => setCopiedScript(false), 3000);
      } catch {
        showToast('❌ কপি করা যায়নি, অনুগ্রহ করে ম্যানুয়ালি কপি করুন', 'error');
      }
    }
  };

  const formattedLastSync = (() => {
    const ts = config.lastSyncedAt || config.inventoryLastSyncedAt;
    if (!ts) return 'এখনও হয়নি';
    try {
      return new Date(ts).toLocaleString('bn-BD', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return ts;
    }
  })();

  const invCanBulk = useSeparateInv
    ? isValidAppsScriptUrl(invScriptUrl.trim())
    : isValidAppsScriptUrl(scriptUrl.trim());

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight truncate">
                গুগল শিট সিঙ্ক (আয়-ব্যয় ও মালামাল স্টক)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Firebase + Google Sheet একই ID-তে সেভ, ডিলিট ও রিস্টোর (ডাবল হবে না)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Status Summary */}
          <div
            className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isConnected || isInvConnected
                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70'
                : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {isConnected || isInvConnected ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="text-xs">
                <p className="font-bold text-slate-900 dark:text-white">
                  {isConnected || isInvConnected
                    ? `ডুয়াল-সিঙ্ক সক্রিয় (${isConnected ? 'আয়-ব্যয়' : ''}${isConnected && isInvConnected ? ' + ' : ''}${isInvConnected ? 'মালামাল স্টক' : ''})`
                    : 'গুগল শিট সংযোগ এখনও চালু করা হয়নি'}
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> শেষ সিঙ্ক: {formattedLastSync}
                  </span>
                  {typeof config.totalSheetRows === 'number' && (
                    <span>আয়-ব্যয়: {config.totalSheetRows} টি</span>
                  )}
                  {typeof config.totalInventoryRows === 'number' && (
                    <span>মালামাল: {config.totalInventoryRows} টি</span>
                  )}
                  {typeof config.totalInventoryLogRows === 'number' && (
                    <span>লগ: {config.totalInventoryLogRows} টি</span>
                  )}
                  {pendingCount > 0 && (
                    <span className="font-bold text-amber-700 dark:text-amber-300">
                      পেন্ডিং: {pendingCount} টি
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {config.sheetUrl && (
                <a
                  href={config.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-700 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  শিট
                </a>
              )}
              {invTarget.isSeparate && invTarget.sheetUrl && (
                <a
                  href={invTarget.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-sky-200 dark:border-sky-800 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-700 transition"
                >
                  <Boxes className="w-3.5 h-3.5" />
                  স্টক শিট
                </a>
              )}
              {(isConnected || isInvConnected) && (
                <button
                  type="button"
                  onClick={handlePull}
                  disabled={isPulling}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isPulling ? 'animate-spin' : ''}`} />
                  {isPulling ? 'সিঙ্ক হচ্ছে...' : 'এখনই সিঙ্ক'}
                </button>
              )}
            </div>
          </div>

          {isAdmin ? (
            <>
              {/* Sheet-First Read Mode Toggle (Saves Firebase read quota) */}
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    শিট থেকে ডেটা পড়ুন — ফায়ারবেস রিড লিমিট বাঁচান
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    চালু থাকলে আয়-ব্যয়, মালামাল স্টক, রিপোর্ট, ব্যালেন্স কার্ড ও কুইক হিসাব সরাসরি গুগল শিট থেকে ডেটা পড়বে। সেভ/এডিট/ডিলিট/রিস্টোর আগের মতোই ফায়ারবেস ও শিট দুই জায়গাতেই হবে।
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={readFromSheetOnly}
                  onChange={(e) => setReadFromSheetOnly(e.target.checked)}
                  className="w-5 h-5 accent-sky-600 shrink-0 cursor-pointer"
                />
              </label>

              {/* Section 1: Ay-Byay Transactions Google Sheet */}
              <div className="space-y-3 bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      ১. আয়-ব্যয় হিসাব গুগল শিট
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600 rounded"
                    />
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {enabled ? 'চালু' : 'বন্ধ'}
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Apps Script Web App URL
                  </label>
                  <input
                    type="url"
                    value={scriptUrl}
                    onChange={(e) => setScriptUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      গুগল শিট লিংক (ঐচ্ছিক)
                    </label>
                    <input
                      type="url"
                      value={sheetUrl}
                      onChange={(e) => setSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      সিক্রেট টোকেন (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={secretToken}
                      onChange={(e) => setSecretToken(e.target.value)}
                      placeholder="ফাঁকা রাখলেও কাজ করবে"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {testResult && (
                  <div
                    className={`p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                      testResult.ok
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                    <span>{testResult.message}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTest}
                    disabled={isTesting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-800 dark:text-slate-100 transition disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
                    {isTesting ? 'যাচাই হচ্ছে...' : 'টেস্ট কানেকশন'}
                  </button>
                  {isValidAppsScriptUrl(scriptUrl.trim()) && (
                    <button
                      type="button"
                      onClick={handleBulkSyncTx}
                      disabled={isBulkSyncing}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className={`w-3.5 h-3.5 ${isBulkSyncing ? 'animate-bounce' : ''}`} />
                      {isBulkSyncing ? 'পাঠানো হচ্ছে...' : `আয়-ব্যয় পাঠান (${transactions.length})`}
                    </button>
                  )}
                </div>
              </div>

              {/* Section 2: Inventory / Material Stock Google Sheet */}
              <div className="space-y-3 bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200/80 dark:border-sky-800/70 rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Boxes className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      ২. মালামাল স্টক ও লগ গুগল শিট
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={inventoryEnabled}
                      onChange={(e) => setInventoryEnabled(e.target.checked)}
                      className="w-4 h-4 accent-sky-600 rounded"
                    />
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {inventoryEnabled ? 'চালু' : 'বন্ধ'}
                    </span>
                  </label>
                </div>

                {inventoryEnabled && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setUseSeparateInv(false)}
                        className={`p-2.5 rounded-xl border font-bold text-left transition cursor-pointer ${
                          !useSeparateInv
                            ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        একই গুগল শিট ব্যবহার করুন
                        <span className={`block text-[10px] font-normal mt-0.5 ${!useSeparateInv ? 'text-sky-100' : 'text-slate-500'}`}>
                          নতুন ট্যাব: মালামাল স্টক ও লগ
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseSeparateInv(true)}
                        className={`p-2.5 rounded-xl border font-bold text-left transition cursor-pointer ${
                          useSeparateInv
                            ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        আলাদা স্টক গুগল শিট দিন
                        <span className={`block text-[10px] font-normal mt-0.5 ${useSeparateInv ? 'text-sky-100' : 'text-slate-500'}`}>
                          পৃথক Apps Script Web App URL
                        </span>
                      </button>
                    </div>

                    {useSeparateInv && (
                      <div className="space-y-2.5 pt-1">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                            স্টক Apps Script Web App URL <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="url"
                            value={invScriptUrl}
                            onChange={(e) => setInvScriptUrl(e.target.value)}
                            placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                            className="w-full px-3.5 py-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="url"
                            value={invSheetUrl}
                            onChange={(e) => setInvSheetUrl(e.target.value)}
                            placeholder="স্টক শিট লিংক (ঐচ্ছিক)"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                          <input
                            type="text"
                            value={invSecretToken}
                            onChange={(e) => setInvSecretToken(e.target.value)}
                            placeholder="সিক্রেট টোকেন (ঐচ্ছিক)"
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                          />
                        </div>

                        {invTestResult && (
                          <div
                            className={`p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                              invTestResult.ok
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                                : 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200'
                            }`}
                          >
                            {invTestResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                            <span>{invTestResult.message}</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {useSeparateInv && (
                        <button
                          type="button"
                          onClick={handleTestInv}
                          disabled={isTestingInv}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 border border-sky-300 dark:border-sky-700 text-xs font-bold text-sky-800 dark:text-sky-200 transition disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isTestingInv ? 'animate-spin' : ''}`} />
                          {isTestingInv ? 'যাচাই হচ্ছে...' : 'স্টক টেস্ট'}
                        </button>
                      )}
                      {invCanBulk && (
                        <button
                          type="button"
                          onClick={handleBulkSyncInventory}
                          disabled={isBulkSyncingInv}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
                        >
                          <Upload className={`w-3.5 h-3.5 ${isBulkSyncingInv ? 'animate-bounce' : ''}`} />
                          {isBulkSyncingInv
                            ? 'পাঠানো হচ্ছে...'
                            : `মালামাল ও লগ পাঠান (${inventoryItems.length}/${inventoryLogs.length})`}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Save All Button */}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-md transition disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? 'সেভ হচ্ছে...' : 'সব সেটিংস সেভ করুন'}
                </button>
              </div>
            </>
          ) : (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <ShieldCheck className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>
                মূল অ্যাডমিন প্যানেল থেকে একবার গুগল শিট লিংক সেট করে দিলে আপনার ডিভাইস থেকেও স্বয়ংক্রিয়ভাবে আয়-ব্যয় ও মালামাল স্টক ফায়ারবেস ও গুগল শিটে একসাথে সেভ, ডিলিট ও রিস্টোর হবে।
              </span>
            </div>
          )}

          {/* Setup Guide & One-Click Script Copy */}
          {isAdmin && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                className="w-full px-4 py-3 bg-slate-100/80 dark:bg-slate-800/80 flex items-center justify-between text-left cursor-pointer"
              >
                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  সেটআপ গাইড ও ৩-ট্যাব Apps Script কোড (আয়-ব্যয় + মালামাল + লগ)
                </span>
                {showGuide ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </button>

              {showGuide && (
                <div className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900">
                  <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                    <li>Google Sheet খুলে <strong>Extensions → Apps Script</strong>-এ যান।</li>
                    <li>নিচের বাটন থেকে নতুন ৩-ট্যাব কোডটি কপি করে আগের কোডের জায়গায় পেস্ট ও Save করুন। (এটি স্বয়ংক্রিয়ভাবে <strong>আয়-ব্যয় হিসাব</strong>, <strong>মালামাল স্টক</strong> এবং <strong>মালামাল মুভমেন্ট লগ</strong>—তিনটি ট্যাব তৈরি করবে।)</li>
                    <li><strong>Deploy → Manage deployments → Edit → New version → Deploy</strong> (প্রথমবার হলে <em>New deployment → Web app → Execute as: Me → Who has access: Anyone</em>) করুন।</li>
                    <li>Web App URL-টি উপরের ঘরে বসিয়ে টেস্ট ও সেভ করুন। চাইলে মালামাল স্টকের জন্য আলাদা শিটেও একই কোড পেস্ট করে <strong>আলাদা স্টক গুগল শিট</strong> বেছে নিতে পারেন।</li>
                  </ol>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCopyScript}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedScript ? 'কোড কপি হয়েছে!' : '৩-ট্যাব Apps Script কোড কপি করুন'}
                    </button>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      নোট: কোনো ট্যাবের হাইড করা প্রথম <code>id</code> কলামটি মুছবেন না।
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
