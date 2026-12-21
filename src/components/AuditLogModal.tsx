import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Globe,
  History,
  Lock,
  MapPin,
  MonitorSmartphone,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  UserCheck,
  UserX,
  Users,
  Wifi
} from 'lucide-react';
import {
  AppPresenceRecord,
  AuditLog,
  IpAccessLog,
  Language,
  SecurityBlocklistConfig,
  SecurityThreatLog
} from '../types';
import { formatTime12HourFromMs, formatTransactionDate, toBengaliNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import {
  SESSION_LOG_RETENTION_DAYS,
  SESSION_LOG_RETENTION_MS,
  formatUsageMinutesText,
  getIpLogSessionDurationMs,
  isIpLogWithinRetention,
  isPresenceLive,
  normalizePhoneDigits
} from '../utils/presenceAndIpLog';
import { isSecurityThreatWithinRetention } from '../utils/securityShield';
import { DeviceSessionRecord, getSessionLastActiveMs, isDeviceSessionLive } from '../utils/deviceSession';
import { showConfirm } from '../utils/uiFeedback';
import { E2eeVaultPanel } from './E2eeVaultPanel';

interface AuditLogModalProps {
  isOpen: boolean;
  logs: AuditLog[];
  ipLogs?: IpAccessLog[];
  presenceRecords?: AppPresenceRecord[];
  activeSessions?: Record<string, DeviceSessionRecord>;
  securityThreats?: SecurityThreatLog[];
  securityBlocklist?: SecurityBlocklistConfig;
  isAdmin?: boolean;
  lang: Language;
  initialTab?: 'ip' | 'live' | 'security' | 'audit';
  onDeleteIpLog?: (logId: string) => Promise<void> | void;
  onClearIpLogs?: () => Promise<void> | void;
  onBlockEntity?: (ip?: string, deviceId?: string, label?: string) => Promise<void> | void;
  onUnblockEntity?: (ip?: string, deviceId?: string) => Promise<void> | void;
  onDeleteSecurityThreat?: (id: string) => Promise<void> | void;
  onClearSecurityThreats?: () => Promise<void> | void;
  onClose: () => void;
}

function formatDateTimeFromMs(ms: number, lang: Language): string {
  if (!ms || Number.isNaN(ms)) return lang === 'bn' ? 'অজানা' : 'Unknown';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return lang === 'bn' ? 'অজানা' : 'Unknown';
  const timeStr = formatTime12HourFromMs(d, 'en');
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return formatTransactionDate(dateStr, timeStr, lang);
}

function formatRelativeSeconds(ms: number, nowMs: number, lang: Language): string {
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) {
    return lang === 'bn' ? `${toBengaliNumber(diffSec)} সেকেন্ড আগে` : `${diffSec}s ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'bn' ? `${toBengaliNumber(diffMin)} মিনিট আগে` : `${diffMin}m ago`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return lang === 'bn' ? `${toBengaliNumber(diffHour)} ঘণ্টা আগে` : `${diffHour}h ago`;
  }
  return formatDateTimeFromMs(ms, lang);
}

function formatDuration(startedAt: number, nowMs: number, lang: Language): string {
  const totalSec = Math.max(0, Math.floor((nowMs - (startedAt || nowMs)) / 1000));
  const mins = Math.floor(totalSec / 60);
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) {
    const remMins = mins % 60;
    return lang === 'bn'
      ? `${toBengaliNumber(hrs)} ঘণ্টা ${toBengaliNumber(remMins)} মি.`
      : `${hrs}h ${remMins}m`;
  }
  if (mins > 0) {
    return lang === 'bn' ? `${toBengaliNumber(mins)} মিনিট` : `${mins}m`;
  }
  return lang === 'bn' ? `${toBengaliNumber(totalSec)} সেকেন্ড` : `${totalSec}s`;
}

function getRoleBadgeMeta(role: string, userType: string, lang: Language) {
  const isBn = lang === 'bn';
  if (role === 'admin') {
    return {
      label: isBn ? 'অ্যাডমিন' : 'Admin',
      cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200/80 dark:border-rose-900/60'
    };
  }
  if (role === 'sub-admin') {
    return {
      label: isBn ? 'সাব-অ্যাডমিন' : 'Sub-Admin',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200/80 dark:border-amber-900/60'
    };
  }
  if (role === 'staff') {
    return {
      label: isBn ? 'স্টাফ' : 'Staff',
      cls: 'bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 border-teal-200/80 dark:border-teal-900/60'
    };
  }
  if (userType === 'registered' || role === 'user') {
    return {
      label: isBn ? 'নিবন্ধিত ইউজার' : 'Registered User',
      cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200/80 dark:border-blue-900/60'
    };
  }
  if (role === 'visitor' || userType === 'visitor') {
    return {
      label: isBn ? 'ভিজিটর মোড' : 'Visitor',
      cls: 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200/80 dark:border-purple-900/60'
    };
  }
  return {
    label: isBn ? 'অনিবন্ধিত' : 'Unregistered',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700'
  };
}

function getThreatSeverityMeta(severity: SecurityThreatLog['severity'], lang: Language) {
  const isBn = lang === 'bn';
  if (severity === 'critical') {
    return {
      label: isBn ? 'গুরুতর হামলা' : 'CRITICAL',
      cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200 border-rose-300 dark:border-rose-800'
    };
  }
  if (severity === 'high') {
    return {
      label: isBn ? 'উচ্চ ঝুঁকি' : 'HIGH',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200 border-amber-300 dark:border-amber-800'
    };
  }
  return {
    label: isBn ? 'সন্দেহজনক' : 'MEDIUM',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-200 border-sky-300 dark:border-sky-800'
  };
}

function getThreatTypeLabel(type: SecurityThreatLog['threatType'], lang: Language): string {
  const isBn = lang === 'bn';
  const map: Record<string, { bn: string; en: string }> = {
    bot_detected: { bn: 'অটোমেটেড বট', en: 'Automated Bot' },
    honeypot_triggered: { bn: 'বট হানিপট ফাঁদ', en: 'Honeypot Bot' },
    brute_force_pin: { bn: 'পিন ব্রুট-ফোর্স', en: 'Brute-Force PIN' },
    xss_injection: { bn: 'XSS / স্ক্রিপ্ট হামলা', en: 'XSS Injection' },
    sqli_nosql_injection: { bn: 'SQL / NoSQL ইনজেকশন', en: 'SQL / NoSQL Probe' },
    automated_scanner: { bn: 'ভালনারেবিলিটি স্ক্যানার', en: 'Scanner Probe' },
    path_traversal_probe: { bn: 'পাথ ট্রাভার্সাল', en: 'Path Traversal' },
    rate_limit_flood: { bn: 'ফ্লাডিং / DDoS', en: 'Flood / Rate Limit' },
    blocked_ip_access: { bn: 'ব্লকড আইপি চেষ্টা', en: 'Blocked IP Attempt' }
  };
  const found = map[type] || { bn: 'সাইবার হুমকি', en: 'Security Threat' };
  return isBn ? found.bn : found.en;
}

export const AuditLogModal: React.FC<AuditLogModalProps> = ({
  isOpen,
  logs,
  ipLogs = [],
  presenceRecords = [],
  activeSessions = {},
  securityThreats = [],
  securityBlocklist = { blockedIps: [], blockedDeviceIds: [], updatedAt: '' },
  isAdmin = false,
  lang,
  initialTab = 'ip',
  onDeleteIpLog,
  onClearIpLogs,
  onBlockEntity,
  onUnblockEntity,
  onDeleteSecurityThreat,
  onClearSecurityThreats,
  onClose
}) => {
  const isBn = lang === 'bn';
  const [activeTab, setActiveTab] = useState<'ip' | 'live' | 'security' | 'audit'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [ipFilter, setIpFilter] = useState<'all' | 'registered' | 'unregistered'>('all');
  const [liveFilter, setLiveFilter] = useState<'all' | 'registered' | 'unregistered'>('all');
  const [threatFilter, setThreatFilter] = useState<'all' | 'critical' | 'bot'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isClearing, setIsClearing] = useState(false);
  const [isClearingThreats, setIsClearingThreats] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, [isOpen, initialTab]);

  const {
    liveRecords,
    liveRegistered,
    liveUnregistered,
    recentOffline,
    liveDeviceIdSet,
    liveUserIdSet,
    livePhoneSet
  } = useMemo(() => {
    const liveFromPresence = presenceRecords.filter((rec) => isPresenceLive(rec, nowMs));
    const deviceIds = new Set<string>();
    const userIds = new Set<string>();
    const phones = new Set<string>();

    for (const rec of liveFromPresence) {
      if (rec.deviceId) deviceIds.add(rec.deviceId);
      if (rec.userId) userIds.add(String(rec.userId).trim());
      const norm = normalizePhoneDigits(rec.userPhone);
      if (norm) phones.add(norm);
    }

    const synthesizedFromSessions: AppPresenceRecord[] = [];
    for (const sess of Object.values(activeSessions)) {
      if (!isDeviceSessionLive(sess, nowMs)) continue;
      const uid = String(sess.userId || '').trim();
      const ph = normalizePhoneDigits(sess.phone);
      const dev = String(sess.deviceId || '').trim();
      if ((dev && deviceIds.has(dev)) || (uid && userIds.has(uid)) || (ph && phones.has(ph))) {
        continue;
      }
      if (dev) deviceIds.add(dev);
      if (uid) userIds.add(uid);
      if (ph) phones.add(ph);
      const activeMs = getSessionLastActiveMs(sess) || nowMs;
      synthesizedFromSessions.push({
        id: `sess_${sess.accountKey}`,
        deviceId: dev || sess.accountKey,
        deviceLabel: sess.deviceLabel || (isBn ? 'সক্রিয় ডিভাইস' : 'Active Device'),
        ip: '',
        location: '',
        isRegistered: true,
        userType: 'registered',
        role: sess.role || 'user',
        userId: uid,
        userName: sess.name || sess.phone || (isBn ? 'নিবন্ধিত সদস্য' : 'Member'),
        userPhone: sess.phone || '',
        currentScreen: isBn ? 'সক্রিয় সেশন' : 'Active Session',
        isOnline: true,
        startedAt: Number(sess.loginAt || activeMs),
        lastActiveAt: activeMs,
        updatedAt: sess.updatedAt || new Date(activeMs).toISOString()
      });
    }

    const live = [...liveFromPresence, ...synthesizedFromSessions].sort(
      (a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0)
    );
    const reg = live.filter((rec) => rec.isRegistered || rec.userType === 'registered');
    const unreg = live.filter((rec) => !rec.isRegistered && rec.userType !== 'registered');
    const offline = presenceRecords
      .filter((rec) => !isPresenceLive(rec, nowMs) && !(rec.deviceId && deviceIds.has(rec.deviceId)))
      .sort((a, b) => Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0))
      .slice(0, 25);

    return {
      liveRecords: live,
      liveRegistered: reg,
      liveUnregistered: unreg,
      recentOffline: offline,
      liveDeviceIdSet: deviceIds,
      liveUserIdSet: userIds,
      livePhoneSet: phones
    };
  }, [presenceRecords, activeSessions, nowMs, isBn]);

  const recentIpLogs = useMemo(
    () => ipLogs.filter((entry) => isIpLogWithinRetention(entry, nowMs)),
    [ipLogs, nowMs]
  );

  const filteredIpLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recentIpLogs.filter((entry) => {
      if (ipFilter === 'registered' && entry.userType !== 'registered') return false;
      if (ipFilter === 'unregistered' && entry.userType === 'registered') return false;
      if (!q) return true;
      return (
        String(entry.ip || '').toLowerCase().includes(q) ||
        String(entry.userName || '').toLowerCase().includes(q) ||
        String(entry.userPhone || '').toLowerCase().includes(q) ||
        String(entry.deviceLabel || '').toLowerCase().includes(q) ||
        String(entry.location || '').toLowerCase().includes(q) ||
        String(entry.isp || '').toLowerCase().includes(q) ||
        String(entry.currentScreen || '').toLowerCase().includes(q)
      );
    });
  }, [recentIpLogs, ipFilter, searchQuery]);

  const filteredLiveRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveRecords.filter((rec) => {
      const isReg = rec.isRegistered || rec.userType === 'registered';
      if (liveFilter === 'registered' && !isReg) return false;
      if (liveFilter === 'unregistered' && isReg) return false;
      if (!q) return true;
      return (
        String(rec.userName || '').toLowerCase().includes(q) ||
        String(rec.userPhone || '').toLowerCase().includes(q) ||
        String(rec.ip || '').toLowerCase().includes(q) ||
        String(rec.deviceLabel || '').toLowerCase().includes(q) ||
        String(rec.currentScreen || '').toLowerCase().includes(q)
      );
    });
  }, [liveRecords, liveFilter, searchQuery]);

  const recentAuditLogs = useMemo(() => {
    const cutoff = nowMs - SESSION_LOG_RETENTION_MS;
    return logs
      .filter((log) => Number(log.time || 0) >= cutoff)
      .sort((a, b) => Number(b.time || 0) - Number(a.time || 0));
  }, [logs, nowMs]);

  const filteredAuditLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentAuditLogs;
    return recentAuditLogs.filter(
      (log) =>
        String(log.actionBn || '').toLowerCase().includes(q) ||
        String(log.action || '').toLowerCase().includes(q) ||
        String(log.details || '').toLowerCase().includes(q) ||
        String(log.user || '').toLowerCase().includes(q)
    );
  }, [recentAuditLogs, searchQuery]);

  const recentSecurityThreats = useMemo(
    () => securityThreats.filter((item) => isSecurityThreatWithinRetention(item, nowMs)),
    [securityThreats, nowMs]
  );

  const filteredThreats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recentSecurityThreats.filter((item) => {
      if (threatFilter === 'critical' && item.severity !== 'critical') return false;
      if (
        threatFilter === 'bot' &&
        item.threatType !== 'bot_detected' &&
        item.threatType !== 'honeypot_triggered' &&
        item.threatType !== 'automated_scanner'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        String(item.titleBn || '').toLowerCase().includes(q) ||
        String(item.titleEn || '').toLowerCase().includes(q) ||
        String(item.details || '').toLowerCase().includes(q) ||
        String(item.ip || '').toLowerCase().includes(q) ||
        String(item.deviceLabel || '').toLowerCase().includes(q) ||
        String(item.target || '').toLowerCase().includes(q) ||
        String(item.threatType || '').toLowerCase().includes(q)
      );
    });
  }, [recentSecurityThreats, threatFilter, searchQuery]);

  const blockedIpSet = useMemo(
    () => new Set((securityBlocklist?.blockedIps || []).map((ip) => String(ip).trim())),
    [securityBlocklist]
  );
  const blockedDeviceSet = useMemo(
    () => new Set((securityBlocklist?.blockedDeviceIds || []).map((d) => String(d).trim())),
    [securityBlocklist]
  );

  if (!isOpen) return null;

  const handleClearAll = async () => {
    if (!onClearIpLogs || ipLogs.length === 0) return;
    const confirmed = await showConfirm({
      message: isBn
        ? 'আপনি কি সকল আইপি (IP) অ্যাক্সেস লগ মুছে ফেলতে চান?'
        : 'Clear all recorded IP access logs?',
      confirmLabel: isBn ? 'সব মুছুন' : 'Clear All',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (!confirmed) return;
    setIsClearing(true);
    sounds.playTap();
    try {
      await onClearIpLogs();
    } finally {
      setIsClearing(false);
    }
  };

  const handleClearAllThreats = async () => {
    if (!onClearSecurityThreats || securityThreats.length === 0) return;
    const confirmed = await showConfirm({
      message: isBn
        ? 'আপনি কি সকল সাইবার হামলা ও বট ডিফেন্স লগ মুছে ফেলতে চান? (ব্লক করা IP তালিকা অপরিবর্তিত থাকবে)'
        : 'Clear all security threat logs? (Blocked IPs remain protected)',
      confirmLabel: isBn ? 'সব লগ মুছুন' : 'Clear Logs',
      cancelLabel: isBn ? 'বাতিল' : 'Cancel',
      danger: true
    });
    if (!confirmed) return;
    setIsClearingThreats(true);
    sounds.playTap();
    try {
      await onClearSecurityThreats();
    } finally {
      setIsClearingThreats(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950 app-theme-shell flex flex-col select-none animate-in slide-in-from-right duration-200">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 app-theme-card border-b border-slate-200 dark:border-slate-800 px-4 pt-3 pb-3 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
            </button>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
                <span className="truncate">
                  {isBn ? 'অডিট লগ ও সিস্টেম রেকর্ড' : 'Audit Log & System Records'}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isBn
                  ? `সর্বশেষ ${toBengaliNumber(SESSION_LOG_RETENTION_DAYS)} দিনের রোলিং লগ (নতুন যোগ হবে, পুরোনো বাদ যাবে)`
                  : `Rolling ${SESSION_LOG_RETENTION_DAYS}-day IP logs, live users & audit history`}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>
              {isBn
                ? `${toBengaliNumber(liveRecords.length)} জন লাইভ`
                : `${liveRecords.length} Live`}
            </span>
          </span>
        </div>

        {/* Real-Time Active Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('live');
              setLiveFilter('all');
            }}
            className="p-2.5 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white text-left shadow-sm active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold opacity-90 truncate">
                {isBn ? 'এখন চালাচ্ছে' : 'Active Now'}
              </span>
              <Activity className="w-3.5 h-3.5 opacity-90 shrink-0" />
            </div>
            <p className="text-lg font-black leading-tight mt-0.5 tabular-nums">
              {isBn ? `${toBengaliNumber(liveRecords.length)} জন` : liveRecords.length}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('live');
              setLiveFilter('registered');
            }}
            className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-blue-200/80 dark:border-blue-900/50 text-left shadow-2xs active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 truncate">
                {isBn ? 'নিবন্ধিত' : 'Registered'}
              </span>
              <UserCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            </div>
            <p className="text-lg font-black text-blue-600 dark:text-blue-400 leading-tight mt-0.5 tabular-nums">
              {isBn ? `${toBengaliNumber(liveRegistered.length)} জন` : liveRegistered.length}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('live');
              setLiveFilter('unregistered');
            }}
            className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-purple-200/80 dark:border-purple-900/50 text-left shadow-2xs active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 truncate">
                {isBn ? 'অনিবন্ধিত' : 'Visitor/Guest'}
              </span>
              <UserX className="w-3.5 h-3.5 text-purple-500 shrink-0" />
            </div>
            <p className="text-lg font-black text-purple-600 dark:text-purple-400 leading-tight mt-0.5 tabular-nums">
              {isBn ? `${toBengaliNumber(liveUnregistered.length)} জন` : liveUnregistered.length}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('security');
            }}
            className={`p-2.5 rounded-2xl text-left shadow-2xs active:scale-[0.98] transition-transform cursor-pointer border ${
              recentSecurityThreats.length > 0
                ? 'bg-gradient-to-br from-rose-600 to-orange-600 text-white border-rose-500'
                : 'bg-white dark:bg-slate-800 border-emerald-200/80 dark:border-emerald-900/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-[10px] font-bold truncate ${
                  recentSecurityThreats.length > 0 ? 'text-white/90' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {isBn ? 'হামলা প্রতিরোধ' : 'Threats Blocked'}
              </span>
              <ShieldAlert
                className={`w-3.5 h-3.5 shrink-0 ${
                  recentSecurityThreats.length > 0 ? 'text-white' : 'text-emerald-500'
                }`}
              />
            </div>
            <p
              className={`text-lg font-black leading-tight mt-0.5 tabular-nums ${
                recentSecurityThreats.length > 0 ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isBn ? `${toBengaliNumber(recentSecurityThreats.length)} টি` : recentSecurityThreats.length}
            </p>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('ip');
            }}
            className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              activeTab === 'ip'
                ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isBn ? `আইপি (${toBengaliNumber(recentIpLogs.length)})` : `IP (${recentIpLogs.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('live');
            }}
            className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              activeTab === 'live'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isBn
                ? `লাইভ (${toBengaliNumber(liveRecords.length)})`
                : `Live (${liveRecords.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('security');
            }}
            className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              activeTab === 'security'
                ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isBn
                ? `হামলা (${toBengaliNumber(recentSecurityThreats.length)})`
                : `Shield (${recentSecurityThreats.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              sounds.playTap();
              setActiveTab('audit');
            }}
            className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {isBn
                ? `অডিট (${toBengaliNumber(recentAuditLogs.length)})`
                : `Audit (${recentAuditLogs.length})`}
            </span>
          </button>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'ip'
                ? isBn
                  ? 'আইপি (IP), নাম, মোবাইল বা ডিভাইস দিয়ে খুঁজুন...'
                  : 'Search IP, name, phone, or device...'
                : activeTab === 'live'
                ? isBn
                  ? 'সক্রিয় ইউজারের নাম, ফোন, আইপি বা পেজ খুঁজুন...'
                  : 'Search live user name, phone, IP, screen...'
                : activeTab === 'security'
                ? isBn
                  ? 'হামলার ধরন, আইপি (IP), ডিভাইস বা বিবরণ খুঁজুন...'
                  : 'Search attack type, IP, device or details...'
                : isBn
                ? 'অডিট অ্যাক্টিভিটি খুঁজুন...'
                : 'Search audit activity...'
            }
            className="w-full h-10 pl-9 pr-3 text-xs bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border-none focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {/* Body Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 pb-24">
        {/* ================= TAB 1: IP LOGS ================= */}
        {activeTab === 'ip' && (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'all', bn: 'সবাই', en: 'All' },
                  { id: 'registered', bn: 'নিবন্ধিত', en: 'Registered' },
                  { id: 'unregistered', bn: 'ভিজিটর / অনিবন্ধিত', en: 'Unregistered' }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setIpFilter(f.id as any);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      ipFilter === f.id
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {isBn ? f.bn : f.en}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {isBn
                    ? `সর্বশেষ ${toBengaliNumber(SESSION_LOG_RETENTION_DAYS)} দিনের লগ`
                    : `Last ${SESSION_LOG_RETENTION_DAYS} days`}
                </span>
                {isAdmin && onClearIpLogs && recentIpLogs.length > 0 && (
                  <button
                    type="button"
                    disabled={isClearing}
                    onClick={handleClearAll}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isClearing ? (isBn ? 'মুছছে...' : 'Clearing...') : isBn ? 'সব লগ মুছুন' : 'Clear All'}</span>
                  </button>
                )}
              </div>
            </div>

            {filteredIpLogs.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <Globe className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {isBn
                    ? `গত ${toBengaliNumber(SESSION_LOG_RETENTION_DAYS)} দিনে কোনো আইপি (IP) লগ পাওয়া যায়নি`
                    : `No IP access logs recorded in the last ${SESSION_LOG_RETENTION_DAYS} days`}
                </p>
              </div>
            ) : (
              filteredIpLogs.map((entry) => {
                const badge = getRoleBadgeMeta(entry.role, entry.userType, lang);
                const entryPhone = normalizePhoneDigits(entry.userPhone);
                const isLive =
                  liveDeviceIdSet.has(entry.deviceId) ||
                  Boolean(entry.userId && liveUserIdSet.has(String(entry.userId).trim())) ||
                  Boolean(entryPhone && livePhoneSet.has(entryPhone));
                const eventLabel =
                  entry.eventType === 'login'
                    ? isBn
                      ? 'লগইন প্রবেশ'
                      : 'Login'
                    : entry.eventType === 'visitor_enter'
                    ? isBn
                      ? 'ভিজিটর প্রবেশ'
                      : 'Visitor Entry'
                    : isBn
                    ? 'অ্যাপ চালু'
                    : 'App Launch';

                return (
                  <div
                    key={entry.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 dark:bg-slate-800 text-white font-mono text-xs font-bold tabular-nums">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isLive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
                            }`}
                          />
                          <span>{entry.ip || 'unknown'}</span>
                        </span>

                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>

                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {eventLabel}
                        </span>

                        {(() => {
                          const durMs = getIpLogSessionDurationMs(entry, nowMs, isLive);
                          const durLabel = formatUsageMinutesText(durMs / 60_000, lang, {
                            showSecondsUnderOneMin: true,
                            durationMs: durMs,
                            compact: true
                          });
                          return (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                isLive
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60'
                                  : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60'
                              }`}
                            >
                              <Clock className="w-2.5 h-2.5 shrink-0" />
                              <span>{isBn ? `সেশন: ${durLabel}` : `Session: ${durLabel}`}</span>
                            </span>
                          );
                        })()}
                      </div>

                      {isAdmin && onDeleteIpLog && (
                        <button
                          type="button"
                          onClick={async () => {
                            sounds.playTap();
                            const ok = await showConfirm({
                              title: isBn ? 'IP অ্যাক্সেস লগ মুছে ফেলবেন?' : 'Delete IP Access Log?',
                              itemName: entry.ip || 'unknown',
                              itemDetail: `${entry.userName}${entry.deviceLabel ? ` • ${entry.deviceLabel}` : ''}`,
                              message: isBn
                                ? 'এই IP অ্যাক্সেস লগ এন্ট্রিটি স্থায়ীভাবে মুছে ফেলা হবে।'
                                : 'This IP access log entry will be permanently deleted.',
                              confirmLabel: isBn ? 'হ্যাঁ, মুছুন' : 'Delete',
                              cancelLabel: isBn ? 'বাতিল' : 'Cancel',
                              destructive: true,
                            });
                            if (ok) {
                              await onDeleteIpLog(entry.id);
                            }
                          }}
                          className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center text-slate-400 shrink-0 cursor-pointer"
                          title={isBn ? 'মুছুন' : 'Delete'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                        <span>{entry.userName}</span>
                        {entry.userPhone && (
                          <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <Smartphone className="w-3 h-3" />
                            {entry.userPhone}
                          </span>
                        )}
                      </div>

                      <span className="text-[10px] text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDateTimeFromMs(Number(entry.timestamp || 0), lang)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                      <span className="flex items-center gap-1">
                        <MonitorSmartphone className="w-3.5 h-3.5 text-slate-400" />
                        {entry.deviceLabel}
                      </span>
                      {entry.location && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                          {entry.location}
                        </span>
                      )}
                      {entry.isp && (
                        <span className="truncate max-w-[200px]">
                          ISP: {entry.isp}
                        </span>
                      )}
                      {entry.currentScreen && (
                        <span className="text-blue-600 dark:text-blue-400 font-semibold">
                          • {entry.currentScreen}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {/* ================= TAB 2: LIVE ACTIVE USERS ================= */}
        {activeTab === 'live' && (
          <>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'all', bn: `সকল লাইভ (${toBengaliNumber(liveRecords.length)})`, en: `All Live (${liveRecords.length})` },
                { id: 'registered', bn: `নিবন্ধিত (${toBengaliNumber(liveRegistered.length)})`, en: `Registered (${liveRegistered.length})` },
                { id: 'unregistered', bn: `অনিবন্ধিত / ভিজিটর (${toBengaliNumber(liveUnregistered.length)})`, en: `Unregistered (${liveUnregistered.length})` }
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    sounds.playTap();
                    setLiveFilter(f.id as any);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                    liveFilter === f.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {isBn ? f.bn : f.en}
                </button>
              ))}
            </div>

            {filteredLiveRecords.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'এই মুহূর্তে কোনো সক্রিয় ব্যবহারকারী পাওয়া যায়নি'
                    : 'No active users online right now'}
                </p>
              </div>
            ) : (
              filteredLiveRecords.map((rec) => {
                const badge = getRoleBadgeMeta(rec.role, rec.userType, lang);
                return (
                  <div
                    key={rec.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 shadow-2xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                            <span>{isBn ? 'এখন সক্রিয়' : 'Online Now'}</span>
                          </span>
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {rec.userName}
                          </span>
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 flex-wrap mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {rec.userPhone && (
                            <span className="font-mono flex items-center gap-1">
                              <Smartphone className="w-3 h-3 text-slate-400" />
                              {rec.userPhone}
                            </span>
                          )}
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg">
                            IP: {rec.ip || 'unknown'}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block">
                          {formatDuration(rec.startedAt, nowMs, lang)}
                        </span>
                        <span className="text-[9px] text-slate-400">
                          {formatRelativeSeconds(rec.lastActiveAt, nowMs, lang)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
                      <span className="flex items-center gap-1">
                        <MonitorSmartphone className="w-3.5 h-3.5 text-slate-400" />
                        {rec.deviceLabel}
                      </span>
                      {rec.currentScreen && (
                        <span className="text-blue-600 dark:text-blue-400 font-bold">
                          • {isBn ? `পেইজ: ${rec.currentScreen}` : `Screen: ${rec.currentScreen}`}
                        </span>
                      )}
                      {rec.location && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                          {rec.location}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Recent Offline Devices */}
            {recentOffline.length > 0 && (
              <div className="pt-3 space-y-2">
                <h3 className="text-xs font-extrabold text-slate-500 dark:text-slate-400 px-1 uppercase tracking-wide">
                  {isBn ? 'সাম্প্রতিক অফলাইন (শেষ দেখা)' : 'Recently Offline'}
                </h3>
                {recentOffline.map((rec) => {
                  const badge = getRoleBadgeMeta(rec.role, rec.userType, lang);
                  return (
                    <div
                      key={`offline_${rec.id}`}
                      className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0" />
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                            {rec.userName}
                          </span>
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap mt-0.5">
                          <span className="font-mono">{rec.ip}</span>
                          <span>• {rec.deviceLabel}</span>
                          {rec.userPhone && <span className="font-mono">• {rec.userPhone}</span>}
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                        {formatRelativeSeconds(rec.lastActiveAt, nowMs, lang)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ================= TAB 3: SECURITY THREATS & BOT DEFENSE ================= */}
        {activeTab === 'security' && (
          <>
            {/* Active Defense Status Banner */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-extrabold truncate">
                    {isBn ? 'অটোমেটিক সাইবার ও বট শিল্ড সক্রিয়' : 'Active Cyber & Bot Firewall Enabled'}
                  </h4>
                  <p className="text-[10px] text-white/90 truncate">
                    {isBn
                      ? 'বট ট্র্যাপ, XSS/SQL ইনজেকশন, ব্রুট-ফোর্স পিন লক ও রেট-লিমিট চালু আছে'
                      : 'Honeypot trap, XSS/SQLi filter, brute-force lockout & API rate limits active'}
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-black shrink-0">
                {isBn ? 'সুরক্ষিত' : 'ACTIVE'}
              </span>
            </div>

            {/* End-to-End Encryption (AES-256-GCM) Vault & Secret Tool */}
            <E2eeVaultPanel lang={lang} isAdmin={Boolean(isAdmin)} />

            {/* Active Blocklist Summary (One-tap Unblock) */}
            {(securityBlocklist.blockedIps.length > 0 || securityBlocklist.blockedDeviceIds.length > 0) && (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                    <Ban className="w-4 h-4 shrink-0" />
                    <span>
                      {isBn
                        ? `স্থায়ীভাবে ব্লকড (${toBengaliNumber(
                            securityBlocklist.blockedIps.length + securityBlocklist.blockedDeviceIds.length
                          )})`
                        : `Blocked Entities (${
                            securityBlocklist.blockedIps.length + securityBlocklist.blockedDeviceIds.length
                          })`}
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {securityBlocklist.blockedIps.map((ip) => (
                    <button
                      key={`blk_ip_${ip}`}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        onUnblockEntity?.(ip, undefined);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-[11px] font-mono font-bold text-rose-700 dark:text-rose-300 cursor-pointer hover:bg-rose-100/60"
                    >
                      <span>IP: {ip}</span>
                      <Unlock className="w-3 h-3" />
                    </button>
                  ))}
                  {securityBlocklist.blockedDeviceIds.map((devId) => (
                    <button
                      key={`blk_dev_${devId}`}
                      type="button"
                      onClick={() => {
                        sounds.playTap();
                        onUnblockEntity?.(undefined, devId);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-[11px] font-mono font-bold text-rose-700 dark:text-rose-300 cursor-pointer hover:bg-rose-100/60"
                    >
                      <span>Device: {devId.slice(0, 12)}…</span>
                      <Unlock className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Filters + Clear Button */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'all', bn: 'সকল হুমকি', en: 'All' },
                  { id: 'critical', bn: 'গুরুতর হামলা', en: 'Critical' },
                  { id: 'bot', bn: 'বট / স্ক্যানার', en: 'Bots / Scanners' }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      sounds.playTap();
                      setThreatFilter(f.id as any);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      threatFilter === f.id
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {isBn ? f.bn : f.en}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {isBn
                    ? `সর্বশেষ ${toBengaliNumber(SESSION_LOG_RETENTION_DAYS)} দিন`
                    : `Last ${SESSION_LOG_RETENTION_DAYS} days`}
                </span>
                {isAdmin && onClearSecurityThreats && recentSecurityThreats.length > 0 && (
                  <button
                    type="button"
                    disabled={isClearingThreats}
                    onClick={handleClearAllThreats}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {isClearingThreats ? (isBn ? 'মুছছে...' : 'Clearing...') : isBn ? 'সব লগ মুছুন' : 'Clear All'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {filteredThreats.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 app-theme-card border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'কোনো সাইবার হামলা বা বট অ্যাটাক পাওয়া যায়নি' : 'No cyber attacks or bot intrusions detected'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'সিস্টেম সার্বক্ষণিক স্ক্যান করছে — সন্দেহজনক চেষ্টা হলেই তা স্বয়ংক্রিয়ভাবে ব্লক হয়ে এখানে দেখাবে।'
                    : 'All automated attempts, brute-force PIN attacks, and payload probes are logged & blocked here.'}
                </p>
              </div>
            ) : (
              filteredThreats.map((threat) => {
                const sev = getThreatSeverityMeta(threat.severity, lang);
                const typeLabel = getThreatTypeLabel(threat.threatType, lang);
                const ipValid = Boolean(threat.ip && threat.ip !== 'unknown' && threat.ip !== '0.0.0.0');
                const devValid = Boolean(threat.deviceId && threat.deviceId !== 'server');
                const isEntityBlocked =
                  (ipValid && blockedIpSet.has(String(threat.ip).trim())) ||
                  (devValid && blockedDeviceSet.has(String(threat.deviceId).trim()));

                return (
                  <div
                    key={threat.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 app-theme-card border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${sev.cls}`}>
                          {sev.label}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          {typeLabel}
                        </span>
                        {threat.blocked && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                            <Lock className="w-2.5 h-2.5" />
                            <span>{threat.actionTaken || (isBn ? 'প্রতিরোধকৃত' : 'Blocked')}</span>
                          </span>
                        )}
                      </div>

                      {isAdmin && onDeleteSecurityThreat && (
                        <button
                          type="button"
                          onClick={async () => {
                            sounds.playTap();
                            const ok = await showConfirm({
                              title: isBn ? 'নিরাপত্তা লগ মুছে ফেলবেন?' : 'Delete Security Threat Log?',
                              itemName: isBn ? threat.titleBn : threat.titleEn,
                              itemDetail: `IP: ${threat.ip || 'unknown'}${threat.deviceLabel ? ` • ${threat.deviceLabel}` : ''}`,
                              message: isBn
                                ? 'এই নিরাপত্তা হুমকির লগ এন্ট্রিটি স্থায়ীভাবে মুছে ফেলা হবে।'
                                : 'This security threat log entry will be permanently deleted.',
                              confirmLabel: isBn ? 'হ্যাঁ, মুছুন' : 'Delete',
                              cancelLabel: isBn ? 'বাতিল' : 'Cancel',
                              destructive: true,
                            });
                            if (ok) {
                              await onDeleteSecurityThreat(threat.id);
                            }
                          }}
                          className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center text-slate-400 shrink-0 cursor-pointer"
                          title={isBn ? 'মুছুন' : 'Delete'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div>
                      <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>{isBn ? threat.titleBn : threat.titleEn}</span>
                      </h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        {threat.details}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg">
                          IP: {threat.ip || 'unknown'}
                        </span>
                        <span className="flex items-center gap-1">
                          <MonitorSmartphone className="w-3.5 h-3.5 text-slate-400" />
                          {threat.deviceLabel}
                        </span>
                        <span className="text-[10px] flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDateTimeFromMs(Number(threat.timestamp || 0), lang)}
                        </span>
                      </div>

                      {isAdmin && (ipValid || devValid) && (
                        <button
                          type="button"
                          onClick={() => {
                            sounds.playTap();
                            if (isEntityBlocked) {
                              onUnblockEntity?.(ipValid ? threat.ip : undefined, devValid ? threat.deviceId : undefined);
                            } else {
                              onBlockEntity?.(
                                ipValid ? threat.ip : undefined,
                                devValid ? threat.deviceId : undefined,
                                threat.deviceLabel
                              );
                            }
                          }}
                          className={`px-2.5 py-1 rounded-xl text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            isEntityBlocked
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                              : 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
                          }`}
                        >
                          {isEntityBlocked ? (
                            <>
                              <Unlock className="w-3 h-3" />
                              <span>{isBn ? 'আনব্লক করুন' : 'Unblock'}</span>
                            </>
                          ) : (
                            <>
                              <Ban className="w-3 h-3" />
                              <span>{isBn ? 'IP/ডিভাইস ব্লক' : 'Block IP/Device'}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {/* ================= TAB 4: AUDIT ACTIVITY LOGS (ROLLING 30 DAYS) ================= */}
        {activeTab === 'audit' && (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {isBn
                  ? `সর্বশেষ ${toBengaliNumber(SESSION_LOG_RETENTION_DAYS)} দিনের সিস্টেম ও কার্যক্রম রেকর্ড (${toBengaliNumber(filteredAuditLogs.length)} টি)`
                  : `Last ${SESSION_LOG_RETENTION_DAYS} days audit records (${filteredAuditLogs.length})`}
              </span>
              <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {isBn ? '৩০ দিনের রোলিং লগ' : '30-Day Rolling'}
              </span>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <History className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {isBn
                    ? `গত ${toBengaliNumber(SESSION_LOG_RETENTION_DAYS)} দিনে কোনো অডিট লগ পাওয়া যায়নি`
                    : `No audit logs found in the last ${SESSION_LOG_RETENTION_DAYS} days`}
                </p>
              </div>
            ) : (
              filteredAuditLogs.map((log) => {
                const d = new Date(log.time);
                const timeStr = !Number.isNaN(d.getTime()) ? formatTime12HourFromMs(d, 'en') : '';
                const dateStr = !Number.isNaN(d.getTime())
                  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
                  : '';

                return (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs"
                  >
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {isBn ? log.actionBn : log.action}
                      </span>
                      <span className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        {formatTransactionDate(dateStr, timeStr, lang)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{log.details}</p>
                    <div className="mt-2 text-[10px] font-semibold text-slate-400">
                      {isBn ? `কর্তৃপক্ষ: ${log.user}` : `User: ${log.user}`}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>
    </div>
  );
};
