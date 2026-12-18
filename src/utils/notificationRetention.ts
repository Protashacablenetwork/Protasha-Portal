import { NotificationItem } from '../types';

export const NOTIFICATION_RETENTION_DAYS = 30;
export const NOTIFICATION_RETENTION_MS = NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const MAX_CLOUD_NOTIFICATIONS = 300;
export const MAX_LOCAL_NOTIFICATIONS = 400;

const EN_MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const BN_MONTHS: Array<[string, number]> = [
  ['জানুয়ারি', 0],
  ['জানুয়ারি', 0],
  ['ফেব্রুয়ারি', 1],
  ['ফেব্রুয়ারি', 1],
  ['মার্চ', 2],
  ['এপ্রিল', 3],
  ['মে', 4],
  ['জুন', 5],
  ['জুলাই', 6],
  ['জুলৈ', 6],
  ['আগস্ট', 7],
  ['সেপ্টেম্বর', 8],
  ['অক্টোবর', 9],
  ['নভেম্বর', 10],
  ['ডিসেম্বর', 11],
];

const BN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeDigits(text: string): string {
  return text.replace(/[০-৯]/g, (ch) => BN_DIGITS[ch] ?? ch);
}

function parseYmdEndOfDay(ymd: string): number {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return 0;
  const dt = new Date(year, month, day, 23, 59, 59, 999);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function inferRecentYearEndOfDay(month: number, day: number, nowMs: number): number {
  if (month < 0 || month > 11 || day < 1 || day > 31) return 0;
  const nowDate = new Date(nowMs);
  let year = nowDate.getFullYear();
  let candidate = new Date(year, month, day, 23, 59, 59, 999).getTime();
  if (!Number.isFinite(candidate)) return 0;
  // Handle December notifications viewed in January
  if (candidate - nowMs > 3 * 24 * 60 * 60 * 1000) {
    year -= 1;
    candidate = new Date(year, month, day, 23, 59, 59, 999).getTime();
  }
  return Number.isFinite(candidate) ? candidate : 0;
}

/**
 * Resolves a reliable epoch timestamp (ms) for any NotificationItem,
 * supporting explicit timestamp/createdAt, ID-embedded timestamps or dates,
 * and English/Bengali formatted date strings.
 */
export function resolveNotificationTimestampMs(
  n: NotificationItem | null | undefined,
  nowMs = Date.now()
): number {
  if (!n) return 0;

  if (typeof n.timestamp === 'number' && Number.isFinite(n.timestamp) && n.timestamp > 0) {
    return n.timestamp;
  }

  if (typeof n.createdAt === 'number' && Number.isFinite(n.createdAt) && n.createdAt > 0) {
    return n.createdAt;
  }

  if (typeof n.createdAt === 'string' && n.createdAt.trim()) {
    const parsed = Date.parse(n.createdAt);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const idStr = String(n.id || '');
  // 1) Embedded YYYY-MM-DD in ID (e.g. fasting_sched_..., prayer_pre_..., weather-slot-...)
  const idYmdMatch = idStr.match(/(\d{4}-\d{2}-\d{2})(?!.*\d{4}-\d{2}-\d{2})/);
  if (idYmdMatch) {
    const ymdMs = parseYmdEndOfDay(idYmdMatch[1]);
    if (ymdMs > 0) return ymdMs;
  }

  // 2) Embedded 13-digit epoch ms in ID (e.g. notif-176598..., notif_update_176598..., weather-alert-176598...)
  const epochMatch = idStr.match(/(?:^|[-_])(1\d{12})(?:$|[-_])/);
  if (epochMatch) {
    const epochMs = Number(epochMatch[1]);
    if (Number.isFinite(epochMs) && epochMs > 0) return epochMs;
  }

  // 3) Explicit ISO date field (e.g. "2026-12-17")
  if (typeof n.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.date.trim())) {
    const ymdMs = parseYmdEndOfDay(n.date.trim());
    if (ymdMs > 0) return ymdMs;
  }

  // 4) English date string in timeEn (e.g. "Dec 17, 09:15 AM")
  const timeEn = String(n.timeEn || '');
  const enMatch = timeEn.match(/\b([A-Za-z]+)\s+(\d{1,2})\b/);
  if (enMatch) {
    const month = EN_MONTHS[enMatch[1].toLowerCase()];
    const day = Number(enMatch[2]);
    if (month !== undefined) {
      const ms = inferRecentYearEndOfDay(month, day, nowMs);
      if (ms > 0) return ms;
    }
  }

  // 5) Bengali date string in date or timeBn (e.g. "১৭ ডিসেম্বর, ০৯:১৫ AM")
  const bnSource = normalizeDigits(`${n.date || ''} ${n.timeBn || ''}`);
  for (const [bnMonth, monthIdx] of BN_MONTHS) {
    if (bnSource.includes(bnMonth)) {
      const dayMatch = bnSource.match(new RegExp(`(\\d{1,2})\\s*${bnMonth}`));
      if (dayMatch) {
        const ms = inferRecentYearEndOfDay(monthIdx, Number(dayMatch[1]), nowMs);
        if (ms > 0) return ms;
      }
    }
  }

  return 0;
}

export function isNotificationWithinRetention(
  n: NotificationItem | null | undefined,
  retentionDays = NOTIFICATION_RETENTION_DAYS,
  nowMs = Date.now()
): boolean {
  if (!n) return false;
  const ts = resolveNotificationTimestampMs(n, nowMs);
  if (ts <= 0) return false;
  const cutoffMs = nowMs - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  return ts >= cutoffMs;
}

/**
 * Keeps only notifications from the last 30 days (rolling window: newest prepended at front,
 * entries older than 30 days dropped from the back), deduplicated by ID.
 */
export function pruneNotificationsLast30Days(
  list: NotificationItem[],
  maxCount = MAX_LOCAL_NOTIFICATIONS,
  nowMs = Date.now()
): NotificationItem[] {
  if (!Array.isArray(list)) return [];
  const cutoffMs = nowMs - NOTIFICATION_RETENTION_MS;
  const seenIds = new Set<string>();
  const retained: Array<{ item: NotificationItem; ts: number }> = [];

  for (const item of list) {
    if (!item || !item.id || seenIds.has(item.id)) continue;
    const ts = resolveNotificationTimestampMs(item, nowMs);
    if (ts <= 0 || ts < cutoffMs) continue;
    seenIds.add(item.id);
    retained.push({ item, ts });
  }

  retained.sort((a, b) => b.ts - a.ts);
  return retained.slice(0, maxCount).map((entry) => entry.item);
}
