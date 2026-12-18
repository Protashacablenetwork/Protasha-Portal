import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  SecurityBlocklistConfig,
  SecurityThreatLog,
  SecurityThreatSeverity,
  SecurityThreatType
} from '../types';
import {
  db,
  handleFirestoreError,
  isFirestoreQuotaExceeded,
  OperationType,
  safeDeleteDoc,
  safeSetDoc
} from './firebase';
import { getDeviceId, getDeviceLabel } from './deviceSession';
import {
  SESSION_LOG_RETENTION_DAYS,
  getCachedNetworkInfo,
  resolveClientNetworkInfo
} from './presenceAndIpLog';
import { safeStorage } from './safeStorage';

const LOCAL_THREATS_KEY = 'protyasha_security_threats_v1';
const LAST_THREAT_PRUNE_KEY = 'protyasha_last_threat_prune_at_v1';
const LOCAL_BLOCKLIST_KEY = 'protyasha_security_blocklist_v1';
const AUTH_LOCKOUT_KEY = 'protyasha_auth_guard_v1';
const SESSION_REPORTED_TYPES_KEY = 'protyasha_reported_threats_v1';

const burstBucketMap = new Map<string, number[]>();

function cleanText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strips potentially dangerous HTML/script markers while keeping normal Bengali/English text intact.
 */
export function sanitizeSafeInput(value: string, maxLen = 500): string {
  return String(value ?? '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Inspects user/request input for XSS, SQLi/NoSQLi, Path Traversal, or Prototype Pollution payloads.
 */
export function detectAttackPayload(input: string): {
  detected: boolean;
  threatType?: SecurityThreatType;
  matchedPattern?: string;
} {
  const raw = String(input || '').trim();
  if (!raw) return { detected: false };

  const xssPatterns: Array<{ re: RegExp; label: string }> = [
    { re: /<\s*script\b/i, label: '<script> tag' },
    { re: /<\/\s*script\s*>/i, label: '</script> tag' },
    { re: /javascript\s*:/i, label: 'javascript: URI' },
    { re: /\bon(error|load|click|mouseover|focus|mouseenter)\s*=/i, label: 'HTML event handler' },
    { re: /<\s*(iframe|object|embed|svg)\b[^>]*on/i, label: 'embedded active tag' },
    { re: /document\.(cookie|write|location)\b/i, label: 'DOM script probe' }
  ];

  for (const p of xssPatterns) {
    if (p.re.test(raw)) {
      return { detected: true, threatType: 'xss_injection', matchedPattern: p.label };
    }
  }

  const sqliPatterns: Array<{ re: RegExp; label: string }> = [
    { re: /('\s*or\s*'?\d+'\s*=\s*'?\d+|"\s*or\s*"?\d+"\s*=\s*"?\d+)/i, label: 'SQL tautology injection' },
    { re: /\bunion\s+(all\s+)?select\b/i, label: 'UNION SELECT payload' },
    { re: /;\s*(drop|delete|truncate|alter)\s+(table|database)\b/i, label: 'SQL DDL/DML injection' },
    { re: /\$(gt|gte|lt|lte|ne|where|regex)\b/i, label: 'NoSQL operator injection' },
    { re: /\b(sleep|benchmark|waitfor\s+delay)\s*\(/i, label: 'Time-based injection' }
  ];

  for (const p of sqliPatterns) {
    if (p.re.test(raw)) {
      return { detected: true, threatType: 'sqli_nosql_injection', matchedPattern: p.label };
    }
  }

  const traversalPatterns: Array<{ re: RegExp; label: string }> = [
    { re: /(\.\.[/\\]){2,}/, label: 'Path traversal sequence' },
    { re: /\/etc\/passwd/i, label: 'System file probe' },
    { re: /(__proto__|constructor\.prototype)/i, label: 'Prototype pollution' },
    { re: /169\.254\.169\.254/, label: 'Metadata SSRF probe' }
  ];

  for (const p of traversalPatterns) {
    if (p.re.test(raw)) {
      return { detected: true, threatType: 'path_traversal_probe', matchedPattern: p.label };
    }
  }

  return { detected: false };
}

/**
 * Checks whether the current browser environment exhibits headless/automation bot signatures.
 */
export function detectAutomatedClientBot(): { isBot: boolean; indicators: string[] } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isBot: false, indicators: [] };
  }

  const indicators: string[] = [];
  const win = window as any;
  const ua = String(navigator.userAgent || '');

  if ((navigator as any).webdriver === true) {
    indicators.push('navigator.webdriver');
  }
  if (win._phantom || win.callPhantom || win.__nightmare) {
    indicators.push('Phantom/Nightmare global');
  }
  if (win.Cypress || win.__playwright || win.__puppeteer_evaluation_script__) {
    indicators.push('Browser automation runtime');
  }
  if (
    /(HeadlessChrome|PhantomJS|Selenium|Puppeteer|Playwright|sqlmap|nikto|acunetix|python-requests|curl\/|wget\/|Scrapy)/i.test(
      ua
    )
  ) {
    indicators.push(`Bot User-Agent (${ua.slice(0, 48)})`);
  }

  return {
    isBot: indicators.length > 0,
    indicators
  };
}

/**
 * Sliding-window client burst rate limiter to block rapid flood attacks.
 */
export function checkBurstRateLimit(
  actionKey: string,
  maxAttempts = 12,
  windowMs = 20_000
): { allowed: boolean; count: number; retryAfterSec: number } {
  const now = Date.now();
  const prev = burstBucketMap.get(actionKey) || [];
  const recent = prev.filter((ts) => now - ts < windowMs);
  recent.push(now);
  burstBucketMap.set(actionKey, recent);

  if (recent.length > maxAttempts) {
    const oldest = recent[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    return { allowed: false, count: recent.length, retryAfterSec };
  }

  return { allowed: true, count: recent.length, retryAfterSec: 0 };
}

interface AuthAttemptRecord {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

function readAuthGuardMap(): Record<string, AuthAttemptRecord> {
  try {
    const raw = safeStorage.getItem(AUTH_LOCKOUT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAuthGuardMap(map: Record<string, AuthAttemptRecord>): void {
  try {
    safeStorage.setItem(AUTH_LOCKOUT_KEY, JSON.stringify(map));
  } catch {}
}

export function checkAuthLockout(accountId: string): {
  locked: boolean;
  remainingSec: number;
  failures: number;
} {
  const key = (accountId || 'global').trim().toLowerCase() || 'global';
  const map = readAuthGuardMap();
  const globalRec = map.__device__;
  const accountRec = map[key];
  const now = Date.now();

  const effectiveUntil = Math.max(globalRec?.lockedUntil || 0, accountRec?.lockedUntil || 0);
  const failures = Math.max(globalRec?.failures || 0, accountRec?.failures || 0);

  if (effectiveUntil > now) {
    return {
      locked: true,
      remainingSec: Math.max(1, Math.ceil((effectiveUntil - now) / 1000)),
      failures
    };
  }

  return { locked: false, remainingSec: 0, failures };
}

export function clearFailedAuthAttempts(accountId: string): void {
  const key = (accountId || 'global').trim().toLowerCase() || 'global';
  const map = readAuthGuardMap();
  delete map[key];
  delete map.__device__;
  writeAuthGuardMap(map);
}

export async function recordFailedAuthAttempt(
  accountId: string,
  reasonLabel?: string
): Promise<{ locked: boolean; remainingSec: number; failures: number }> {
  const key = (accountId || 'global').trim().toLowerCase() || 'global';
  const map = readAuthGuardMap();
  const now = Date.now();
  const resetWindowMs = 10 * 60 * 1000;

  const updateRec = (existing?: AuthAttemptRecord): AuthAttemptRecord => {
    if (!existing || now - existing.firstFailureAt > resetWindowMs) {
      return { failures: 1, firstFailureAt: now, lockedUntil: 0 };
    }
    const nextFailures = existing.failures + 1;
    let lockedUntil = existing.lockedUntil;
    if (nextFailures >= 8) {
      lockedUntil = Math.max(lockedUntil, now + 10 * 60 * 1000);
    } else if (nextFailures >= 4) {
      lockedUntil = Math.max(lockedUntil, now + 2 * 60 * 1000);
    }
    return {
      failures: nextFailures,
      firstFailureAt: existing.firstFailureAt,
      lockedUntil
    };
  };

  map[key] = updateRec(map[key]);
  map.__device__ = updateRec(map.__device__);
  writeAuthGuardMap(map);

  const lockState = checkAuthLockout(key);

  if (lockState.locked || lockState.failures >= 4) {
    await recordSecurityThreat({
      threatType: 'brute_force_pin',
      severity: lockState.failures >= 8 ? 'critical' : 'high',
      titleBn: 'পিন ব্রুট-ফোর্স হামলা প্রতিরোধ করা হয়েছে',
      titleEn: 'PIN Brute-Force Attack Blocked',
      details: `একাধিকবার (${lockState.failures} বার) ভুল পিন দিয়ে অনুপ্রবেশের চেষ্টা (${reasonLabel || key})। ${lockState.remainingSec} সেকেন্ডের জন্য অস্থায়ীভাবে ব্লক করা হয়েছে।`,
      target: cleanText(accountId || 'login', 120),
      blocked: true,
      actionTaken: `অটো লকআউট (${lockState.remainingSec} সেকেন্ড)`,
      userPhone: cleanText(accountId, 32)
    });
  }

  return lockState;
}

export function isSecurityThreatWithinRetention(
  entry: Partial<SecurityThreatLog> | null | undefined,
  nowMs = Date.now(),
  retentionDays = SESSION_LOG_RETENTION_DAYS
): boolean {
  if (!entry) return false;
  const cutoff = nowMs - retentionDays * 24 * 60 * 60 * 1000;
  const ts = Number(entry.timestamp || 0);
  const created = Date.parse(entry.createdAt || '');
  const eff = Math.max(ts, Number.isFinite(created) ? created : 0);
  return eff >= cutoff;
}

export function readLocalSecurityThreats(): SecurityThreatLog[] {
  try {
    const raw = safeStorage.getItem(LOCAL_THREATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const nowMs = Date.now();
    return parsed.filter((t) => isSecurityThreatWithinRetention(t, nowMs));
  } catch {
    return [];
  }
}

function writeLocalSecurityThreat(entry: SecurityThreatLog): void {
  try {
    const nowMs = Date.now();
    const existing = readLocalSecurityThreats().filter(
      (t) => t.id !== entry.id && isSecurityThreatWithinRetention(t, nowMs)
    );
    const updated = [entry, ...existing]
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
      .slice(0, 300);
    safeStorage.setItem(LOCAL_THREATS_KEY, JSON.stringify(updated));
  } catch {}
}

export function readLocalSecurityBlocklist(): SecurityBlocklistConfig {
  try {
    const raw = safeStorage.getItem(LOCAL_BLOCKLIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        id: 'security_blocklist',
        blockedIps: Array.isArray(parsed.blockedIps) ? parsed.blockedIps : [],
        blockedDeviceIds: Array.isArray(parsed.blockedDeviceIds) ? parsed.blockedDeviceIds : [],
        updatedAt: String(parsed.updatedAt || '')
      };
    }
  } catch {}
  return {
    id: 'security_blocklist',
    blockedIps: [],
    blockedDeviceIds: [],
    updatedAt: ''
  };
}

function writeLocalSecurityBlocklist(cfg: SecurityBlocklistConfig): void {
  try {
    safeStorage.setItem(LOCAL_BLOCKLIST_KEY, JSON.stringify(cfg));
  } catch {}
}

export async function recordSecurityThreat(params: {
  threatType: SecurityThreatType;
  severity?: SecurityThreatSeverity;
  titleBn: string;
  titleEn: string;
  details: string;
  target?: string;
  blocked?: boolean;
  actionTaken: string;
  userName?: string;
  userPhone?: string;
  dedupeKey?: string;
}): Promise<SecurityThreatLog | null> {
  try {
    if (params.dedupeKey) {
      const seenRaw = sessionStorage.getItem(SESSION_REPORTED_TYPES_KEY);
      const seen: Record<string, number> = seenRaw ? JSON.parse(seenRaw) : {};
      const lastTs = seen[params.dedupeKey] || 0;
      if (Date.now() - lastTs < 60_000) {
        return null;
      }
      seen[params.dedupeKey] = Date.now();
      sessionStorage.setItem(SESSION_REPORTED_TYPES_KEY, JSON.stringify(seen));
    }
  } catch {}

  const net = getCachedNetworkInfo() || (await resolveClientNetworkInfo().catch(() => null));
  const now = Date.now();
  const id = `sec_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const payload: SecurityThreatLog = {
    id,
    threatType: params.threatType,
    severity: params.severity || 'high',
    titleBn: cleanText(params.titleBn, 160) || 'সিকিউরিটি সতর্কতা',
    titleEn: cleanText(params.titleEn, 160) || 'Security Alert',
    details: cleanText(params.details, 500),
    ip: cleanText(net?.ip || 'unknown', 64) || 'unknown',
    deviceId: cleanText(getDeviceId(), 128) || 'unknown-device',
    deviceLabel: cleanText(getDeviceLabel(), 150) || 'Unknown Browser',
    userAgent:
      typeof navigator !== 'undefined'
        ? cleanText(navigator.userAgent || '', 200)
        : '',
    target: cleanText(params.target || '', 160),
    blocked: params.blocked !== false,
    actionTaken: cleanText(params.actionTaken, 160) || 'প্রতিরোধকৃত (Blocked)',
    userName: cleanText(params.userName || '', 120),
    userPhone: cleanText(params.userPhone || '', 32),
    source: 'client',
    createdAt: new Date(now).toISOString(),
    timestamp: now
  };

  writeLocalSecurityThreat(payload);

  // Sync to Firestore & Express backend best-effort
  safeSetDoc(doc(db, 'security_threats', id), payload).catch(() => {});
  try {
    fetch('/api/security/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).catch(() => {});
  } catch {}

  return payload;
}

export async function inspectBootUrlAndBotThreat(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    const fullUrlPart = decodeURIComponent(
      `${window.location.pathname || ''}${window.location.search || ''}`
    );
    const payloadCheck = detectAttackPayload(fullUrlPart);
    if (payloadCheck.detected && payloadCheck.threatType) {
      await recordSecurityThreat({
        threatType: payloadCheck.threatType,
        severity: 'critical',
        titleBn: 'ক্ষতিকর ইউআরএল/কোড ইনজেকশন প্রোব ব্লক করা হয়েছে',
        titleEn: 'Malicious URL / Injection Probe Blocked',
        details: `অস্বাভাবিক প্যারামিটার শনাক্ত হয়েছে (${payloadCheck.matchedPattern}): ${fullUrlPart.slice(0, 120)}`,
        target: cleanText(window.location.pathname, 120),
        blocked: true,
        actionTaken: 'পেলোড অকার্যকর ও লগ সংরক্ষিত',
        dedupeKey: `boot_payload_${payloadCheck.threatType}`
      });
    }
  } catch {}

  const botCheck = detectAutomatedClientBot();
  if (botCheck.isBot) {
    await recordSecurityThreat({
      threatType: 'bot_detected',
      severity: 'high',
      titleBn: 'স্বয়ংক্রিয় বট / হেডলেস স্ক্রিপ্ট শনাক্ত হয়েছে',
      titleEn: 'Automated Bot / Headless Script Detected',
      details: `বট সিগনেচার শনাক্ত: ${botCheck.indicators.join(', ')}`,
      target: cleanText(window.location.pathname, 120),
      blocked: true,
      actionTaken: 'বট সুরক্ষা সক্রিয় ও লগ সংরক্ষিত',
      dedupeKey: 'boot_bot_detected'
    });
  }
}

export function subscribeSecurityThreats(
  onChange: (threats: SecurityThreatLog[]) => void,
  maxCount = 250,
  retentionDays = SESSION_LOG_RETENTION_DAYS
): () => void {
  const localInitial = readLocalSecurityThreats();
  onChange(localInitial);

  let latestFirestore: SecurityThreatLog[] = [...localInitial];
  let latestServer: SecurityThreatLog[] = [];

  const emitMerged = () => {
    const nowMs = Date.now();
    const map = new Map<string, SecurityThreatLog>();
    [...latestFirestore, ...latestServer, ...readLocalSecurityThreats()].forEach((item) => {
      if (item && item.id && isSecurityThreatWithinRetention(item, nowMs, retentionDays)) {
        map.set(item.id, item);
      }
    });
    const sorted = Array.from(map.values())
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
      .slice(0, maxCount);
    onChange(sorted);
  };

  // Also poll Express backend threat log when available (captures curl/python/scanner hits!)
  fetch('/api/security/threats')
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data && Array.isArray(data.threats)) {
        const nowMs = Date.now();
        latestServer = data.threats.filter((t: SecurityThreatLog) =>
          isSecurityThreatWithinRetention(t, nowMs, retentionDays)
        );
        emitMerged();
      }
    })
    .catch(() => {});

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const q = query(
    collection(db, 'security_threats'),
    where('timestamp', '>=', cutoffMs),
    orderBy('timestamp', 'desc'),
    limit(maxCount)
  );

  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const nowMs = Date.now();
      const list: SecurityThreatLog[] = [];
      snapshot.forEach((snap) => {
        const data = snap.data() as SecurityThreatLog;
        if (data && (data.id || snap.id)) {
          const item = { ...data, id: data.id || snap.id };
          if (isSecurityThreatWithinRetention(item, nowMs, retentionDays)) {
            list.push(item);
          }
        }
      });
      latestFirestore = list;
      try {
        safeStorage.setItem(LOCAL_THREATS_KEY, JSON.stringify(list.slice(0, 300)));
      } catch {}
      emitMerged();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'security_threats');
      emitMerged();
    }
  );

  return unsub;
}

export async function pruneExpiredSecurityThreats(
  retentionDays = SESSION_LOG_RETENTION_DAYS
): Promise<number> {
  if (isFirestoreQuotaExceeded()) return 0;
  try {
    const lastPrune = Number(safeStorage.getItem(LAST_THREAT_PRUNE_KEY) || 0);
    if (lastPrune > 0 && Date.now() - lastPrune < 12 * 60 * 60 * 1000) {
      return 0;
    }
    safeStorage.setItem(LAST_THREAT_PRUNE_KEY, String(Date.now()));
  } catch {}

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  try {
    const q = query(
      collection(db, 'security_threats'),
      where('timestamp', '<', cutoffMs),
      limit(200)
    );
    const snap = await getDocs(q);
    if (snap.empty) return 0;

    let deleted = 0;
    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      docs.slice(i, i + 400).forEach((d) => {
        batch.delete(d.ref);
        deleted += 1;
      });
      await batch.commit();
    }
    return deleted;
  } catch {
    return 0;
  }
}

export function subscribeSecurityBlocklist(
  onChange: (cfg: SecurityBlocklistConfig) => void
): () => void {
  onChange(readLocalSecurityBlocklist());

  const unsub = onSnapshot(
    doc(db, 'settings', 'security_blocklist'),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<SecurityBlocklistConfig>;
        const cfg: SecurityBlocklistConfig = {
          id: 'security_blocklist',
          blockedIps: Array.isArray(data.blockedIps) ? data.blockedIps : [],
          blockedDeviceIds: Array.isArray(data.blockedDeviceIds) ? data.blockedDeviceIds : [],
          updatedAt: String(data.updatedAt || ''),
          updatedBy: data.updatedBy
        };
        writeLocalSecurityBlocklist(cfg);
        onChange(cfg);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, 'settings/security_blocklist');
    }
  );

  return unsub;
}

export async function blockIpOrDevice(params: {
  ip?: string;
  deviceId?: string;
  adminName?: string;
  current: SecurityBlocklistConfig;
}): Promise<SecurityBlocklistConfig> {
  const nextIps = new Set(params.current.blockedIps || []);
  const nextDevices = new Set(params.current.blockedDeviceIds || []);

  const cleanIp = cleanText(params.ip, 64);
  const cleanDev = cleanText(params.deviceId, 128);

  if (cleanIp && cleanIp !== 'unknown') nextIps.add(cleanIp);
  if (cleanDev && cleanDev !== 'unknown-device') nextDevices.add(cleanDev);

  const nextCfg: SecurityBlocklistConfig = {
    id: 'security_blocklist',
    blockedIps: Array.from(nextIps).slice(0, 200),
    blockedDeviceIds: Array.from(nextDevices).slice(0, 200),
    updatedAt: new Date().toISOString(),
    updatedBy: cleanText(params.adminName || 'Admin', 120)
  };

  writeLocalSecurityBlocklist(nextCfg);
  await safeSetDoc(doc(db, 'settings', 'security_blocklist'), nextCfg);

  if (cleanIp && cleanIp !== 'unknown') {
    fetch('/api/security/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'block', ip: cleanIp })
    }).catch(() => {});
  }

  return nextCfg;
}

export async function unblockIpOrDevice(params: {
  ip?: string;
  deviceId?: string;
  adminName?: string;
  current: SecurityBlocklistConfig;
}): Promise<SecurityBlocklistConfig> {
  const cleanIp = cleanText(params.ip, 64);
  const cleanDev = cleanText(params.deviceId, 128);

  const nextCfg: SecurityBlocklistConfig = {
    id: 'security_blocklist',
    blockedIps: (params.current.blockedIps || []).filter((i) => i !== cleanIp),
    blockedDeviceIds: (params.current.blockedDeviceIds || []).filter((d) => d !== cleanDev),
    updatedAt: new Date().toISOString(),
    updatedBy: cleanText(params.adminName || 'Admin', 120)
  };

  writeLocalSecurityBlocklist(nextCfg);
  await safeSetDoc(doc(db, 'settings', 'security_blocklist'), nextCfg);

  if (cleanIp && cleanIp !== 'unknown') {
    fetch('/api/security/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'unblock', ip: cleanIp })
    }).catch(() => {});
  }

  return nextCfg;
}

export async function deleteSecurityThreat(threatId: string): Promise<void> {
  if (!threatId) return;
  try {
    const remaining = readLocalSecurityThreats().filter((t) => t.id !== threatId);
    safeStorage.setItem(LOCAL_THREATS_KEY, JSON.stringify(remaining));
  } catch {}
  await safeDeleteDoc(doc(db, 'security_threats', threatId));
}

export async function clearAllSecurityThreats(
  currentList: SecurityThreatLog[]
): Promise<void> {
  try {
    safeStorage.removeItem(LOCAL_THREATS_KEY);
  } catch {}
  if (isFirestoreQuotaExceeded()) {
    fetch('/api/security/clear', { method: 'POST' }).catch(() => {});
    return;
  }
  const list = (currentList || []).filter((t) => t?.id && t.source !== 'server');
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    list.slice(i, i + 400).forEach((item) => {
      batch.delete(doc(db, 'security_threats', item.id));
    });
    try {
      await batch.commit();
    } catch {}
  }
  fetch('/api/security/clear', { method: 'POST' }).catch(() => {});
}
