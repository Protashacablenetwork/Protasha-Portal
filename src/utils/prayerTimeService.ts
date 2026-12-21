import { DistrictInfo, detectPreciseLocation, ALL_BANGLADESH_DISTRICTS, getLocationSourceType, LocationSourceType } from './weatherService';
import { toBengaliNumber } from './formatters';
import { safeStorage } from './safeStorage';
import { NotificationItem } from '../types';
import { getHijriDate, getDaysUntilNextRamadan } from './hijriDate';

export interface PrayerTimings {
  dateStr: string;
  cityBn: string;
  cityEn: string;
  tahajjud: string;   // তাহাজ্জুদ ও সাহরীর শেষ সময়
  sehriEnd: string;   // সাহরীর শেষ সময় (ফজরের ৬ মিনিট পূর্বে সতর্কতা)
  fajr: string;       // ফজর
  sunrise: string;    // সূর্যোদয়
  ishraq: string;     // ইশরাক
  chasht: string;     // চাশত / দুহা
  dhuhr: string;      // যোহর
  asr: string;        // আসর
  sunset: string;     // সূর্যাস্ত
  maghrib: string;    // মাগরিব
  awwabin: string;    // আউয়াবীন
  isha: string;       // ইশা
  nextPrayerNameBn: string;
  nextPrayerTimeBn: string;
  timeRemainingBn: string;
  raw: {
    sehriEnd: Date;
    fajr: Date;
    sunrise: Date;
    dhuhr: Date;
    asr: Date;
    sunset: Date;
    maghrib: Date;
    isha: Date;
  };
}

// Convert 24h string e.g. "05:12" to 12h Bengali string e.g. "০৫:১২ AM" or "০৫:১২"
function format12hBn(timeStr24: string): string {
  if (!timeStr24) return '';
  const [hStr, mStr] = timeStr24.split(':');
  let h = parseInt(hStr, 10);
  const m = mStr ? parseInt(mStr, 10) : 0;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const hFormatted = h < 10 ? `0${h}` : `${h}`;
  const mFormatted = m < 10 ? `0${m}` : `${m}`;
  return `${toBengaliNumber(hFormatted)}:${toBengaliNumber(mFormatted)} ${ampm}`;
}

/**
 * Astronomical formula approximation for Bangladesh Prayer Times (Karachi / ISNA method)
 */
// Helper to parse "HH:MM" string into a Date on a given base date
function parseTimeToDate(timeStr: string, baseDate: Date): Date {
  const d = new Date(baseDate);
  d.setSeconds(0, 0);
  if (!timeStr) return d;
  const cleanStr = timeStr.split(' ')[0];
  const [hStr, mStr] = cleanStr.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!isNaN(h) && !isNaN(m)) {
    d.setHours(h, m, 0, 0);
  }
  return d;
}

/**
 * Astronomical formula approximation for Bangladesh Prayer Times (Karachi / ISNA method)
 */
export function calculateLocalPrayerTimes(district: DistrictInfo, date: Date = new Date()): PrayerTimings {
  const lat = district.lat;
  const lon = district.lon;

  // Day of year
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  const oneDay = 1000 * 60 * 60 * 24;
  const dayOfYear = Math.floor(diff / oneDay);

  // Approximate Solar Declination
  const declination = -23.44 * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));

  // Equation of Time in minutes
  const b = (2 * Math.PI / 365) * (dayOfYear - 81);
  const eqTime = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);

  // Longitude correction for Bangladesh (UTC+6, meridian 90° E)
  const timeOffsetMin = (90 - lon) * 4 - eqTime;

  // Solar noon in UTC+6 minutes from midnight
  const solarNoonMin = 12 * 60 + timeOffsetMin;

  // Latitude and Declination in radians
  const latRad = (lat * Math.PI) / 180;
  const decRad = (declination * Math.PI) / 180;

  // Helper for Hour Angle
  const hourAngle = (angleDeg: number) => {
    const angleRad = (angleDeg * Math.PI) / 180;
    const cosHA = (Math.sin(angleRad) - Math.sin(latRad) * Math.sin(decRad)) / (Math.cos(latRad) * Math.cos(decRad));
    const clampedCos = Math.max(-1, Math.min(1, cosHA));
    return (Math.acos(clampedCos) * 180) / Math.PI;
  };

  // Standard angles for Karachi method
  const fajrHA = hourAngle(-18.0); // 18 deg below horizon
  const sunriseHA = hourAngle(-0.833); // Sunrise
  const sunsetHA = hourAngle(-0.833); // Sunset

  // Asr (Hanafi shadow factor = 2 for Bangladesh Islamic Foundation standard)
  const shadowFactor = 2; 
  const acotVal = Math.atan(1 / (shadowFactor + Math.tan(Math.abs(latRad - decRad))));
  const asrAngleDeg = (acotVal * 180) / Math.PI;
  const asrHA = hourAngle(asrAngleDeg);

  const ishaHA = hourAngle(-18.0);

  // Minutes from midnight
  const fajrMin = solarNoonMin - (fajrHA * 4);
  const sunriseMin = solarNoonMin - (sunriseHA * 4);
  const dhuhrMin = solarNoonMin + 2; // 2 min safety margin after solar noon
  const asrMin = solarNoonMin + (asrHA * 4);
  const sunsetMin = solarNoonMin + (sunsetHA * 4);
  const maghribMin = sunsetMin + 3; // 3 min after sunset
  const ishaMin = solarNoonMin + (ishaHA * 4);

  const minToDate = (min: number) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setMinutes(Math.round(min));
    return d;
  };

  const fajrDate = minToDate(fajrMin);
  const sunriseDate = minToDate(sunriseMin);
  const dhuhrDate = minToDate(dhuhrMin);
  const asrDate = minToDate(asrMin);
  const sunsetDate = minToDate(sunsetMin);
  const maghribDate = minToDate(maghribMin);
  const ishaDate = minToDate(ishaMin);

  const formatMin = (min: number) => {
    const h = Math.floor(min / 60) % 24;
    const m = Math.floor(min % 60);
    const hStr = h < 10 ? `0${h}` : `${h}`;
    const mStr = m < 10 ? `0${m}` : `${m}`;
    return format12hBn(`${hStr}:${mStr}`);
  };

  // Determine Next Prayer & Remaining Time
  const now = date.getTime();
  let nextPrayerNameBn = 'ফজর';
  let nextPrayerTimeBn = formatMin(fajrMin);
  let nextPrayerDate = minToDate(fajrMin + 24 * 60); // tomorrow Fajr

  if (now < fajrDate.getTime()) {
    nextPrayerNameBn = 'ফজর';
    nextPrayerTimeBn = formatMin(fajrMin);
    nextPrayerDate = fajrDate;
  } else if (now < dhuhrDate.getTime()) {
    nextPrayerNameBn = 'যোহর';
    nextPrayerTimeBn = formatMin(dhuhrMin);
    nextPrayerDate = dhuhrDate;
  } else if (now < asrDate.getTime()) {
    nextPrayerNameBn = 'আসর';
    nextPrayerTimeBn = formatMin(asrMin);
    nextPrayerDate = asrDate;
  } else if (now < maghribDate.getTime()) {
    nextPrayerNameBn = 'মাগরিব';
    nextPrayerTimeBn = formatMin(maghribMin);
    nextPrayerDate = maghribDate;
  } else if (now < ishaDate.getTime()) {
    nextPrayerNameBn = 'ইশা';
    nextPrayerTimeBn = formatMin(ishaMin);
    nextPrayerDate = ishaDate;
  }

  const diffMs = Math.max(0, nextPrayerDate.getTime() - now);
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  let remainingStr = '';
  if (diffHours > 0) {
    remainingStr += `${toBengaliNumber(diffHours)} ঘণ্টা `;
  }
  remainingStr += `${toBengaliNumber(diffMins)} মিনিট বাকি`;

  const sehriEndMin = Math.max(0, fajrMin - 6); // Islamic Foundation BD standard 6 min precaution before Fajr
  const tahajjudMin = Math.max(0, fajrMin - 25);
  const ishraqMin = sunriseMin + 15;
  const chashtMin = sunriseMin + 120;
  const awwabinMin = maghribMin + 15;
  const sehriEndDate = minToDate(sehriEndMin);

  const dateStr = date.toISOString().split('T')[0];

  return {
    dateStr,
    cityBn: district.nameBn,
    cityEn: district.nameEn,
    tahajjud: formatMin(tahajjudMin),
    sehriEnd: formatMin(sehriEndMin),
    fajr: formatMin(fajrMin),
    sunrise: formatMin(sunriseMin),
    ishraq: formatMin(ishraqMin),
    chasht: formatMin(chashtMin),
    dhuhr: formatMin(dhuhrMin),
    asr: formatMin(asrMin),
    sunset: formatMin(sunsetMin),
    maghrib: formatMin(maghribMin),
    awwabin: formatMin(awwabinMin),
    isha: formatMin(ishaMin),
    nextPrayerNameBn,
    nextPrayerTimeBn,
    timeRemainingBn: remainingStr,
    raw: {
      sehriEnd: sehriEndDate,
      fajr: fajrDate,
      sunrise: sunriseDate,
      dhuhr: dhuhrDate,
      asr: asrDate,
      sunset: sunsetDate,
      maghrib: maghribDate,
      isha: ishaDate
    }
  };
}

/**
 * Fetch online prayer timings via Aladhan API with offline calculation fallback
 */
export async function fetchLivePrayerTimes(district: DistrictInfo, date: Date = new Date()): Promise<PrayerTimings> {
  try {
    const day = date.getDate();
    const month = date.getMonth() + 1;
    const year = date.getFullYear();

    const url = `https://api.aladhan.com/v1/timings/${day}-${month}-${year}?latitude=${district.lat.toFixed(4)}&longitude=${district.lon.toFixed(4)}&method=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });

    if (res.ok) {
      const data = await res.json();
      const t = data.data?.timings;
      if (t) {
        const localCalc = calculateLocalPrayerTimes(district, date);

        const rawFajr = parseTimeToDate(t.Fajr, date);
        const rawSehriEnd = new Date(rawFajr.getTime() - 6 * 60 * 1000);
        const rawSunrise = parseTimeToDate(t.Sunrise, date);
        const rawDhuhr = parseTimeToDate(t.Dhuhr, date);
        const rawAsr = parseTimeToDate(t.Asr, date);
        const rawSunset = parseTimeToDate(t.Sunset, date);
        const rawMaghrib = parseTimeToDate(t.Maghrib, date);
        const rawIsha = parseTimeToDate(t.Isha, date);

        const sehriHH = String(rawSehriEnd.getHours()).padStart(2, '0');
        const sehriMM = String(rawSehriEnd.getMinutes()).padStart(2, '0');

        return {
          ...localCalc,
          sehriEnd: format12hBn(`${sehriHH}:${sehriMM}`),
          fajr: format12hBn(t.Fajr),
          sunrise: format12hBn(t.Sunrise),
          dhuhr: format12hBn(t.Dhuhr),
          asr: format12hBn(t.Asr),
          sunset: format12hBn(t.Sunset),
          maghrib: format12hBn(t.Maghrib),
          isha: format12hBn(t.Isha),
          raw: {
            sehriEnd: rawSehriEnd,
            fajr: rawFajr,
            sunrise: rawSunrise,
            dhuhr: rawDhuhr,
            asr: rawAsr,
            sunset: rawSunset,
            maghrib: rawMaghrib,
            isha: rawIsha
          }
        };
      }
    }
  } catch (e) {
    console.warn('Aladhan Prayer Times API error, fallback to calculation:', e);
  }

  return calculateLocalPrayerTimes(district, date);
}

function formatLocalYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Generate location-based automated prayer time notifications BEFORE each waqt starts
 * (triggers within 20 minutes prior to each of the 5 Fard prayer start times, once per waqt per day)
 */
export function checkAndGeneratePrayerNotifications(
  district: DistrictInfo,
  currentNotifications: NotificationItem[],
  timingsOverride?: PrayerTimings
): { updatedNotifications: NotificationItem[]; newlyAdded: NotificationItem | null } {
  const now = new Date();
  const nowMs = now.getTime();
  const todayStr = formatLocalYMD(now);
  const citySlug = (district.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');

  const prayerTimes = timingsOverride || calculateLocalPrayerTimes(district, now);
  const PRE_WAQT_WINDOW_MS = 20 * 60 * 1000; // 20 minutes before waqt starts

  const waqtDefs: Array<{
    key: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
    startDate: Date;
    timeBn: string;
    nameBn: string;
    nameEn: string;
    nextInfoBn: string;
  }> = [
    {
      key: 'fajr',
      startDate: prayerTimes.raw.fajr,
      timeBn: prayerTimes.fajr,
      nameBn: 'ফজর',
      nameEn: 'Fajr',
      nextInfoBn: `সূর্যোদয়: ${prayerTimes.sunrise}`
    },
    {
      key: 'dhuhr',
      startDate: prayerTimes.raw.dhuhr,
      timeBn: prayerTimes.dhuhr,
      nameBn: 'যোহর',
      nameEn: 'Dhuhr',
      nextInfoBn: `আসর: ${prayerTimes.asr}`
    },
    {
      key: 'asr',
      startDate: prayerTimes.raw.asr,
      timeBn: prayerTimes.asr,
      nameBn: 'আসর',
      nameEn: 'Asr',
      nextInfoBn: `সূর্যাস্ত: ${prayerTimes.sunset}`
    },
    {
      key: 'maghrib',
      startDate: prayerTimes.raw.maghrib,
      timeBn: prayerTimes.maghrib,
      nameBn: 'মাগরিব',
      nameEn: 'Maghrib',
      nextInfoBn: `ইশা: ${prayerTimes.isha}`
    },
    {
      key: 'isha',
      startDate: prayerTimes.raw.isha,
      timeBn: prayerTimes.isha,
      nameBn: 'ইশা',
      nameEn: 'Isha',
      nextInfoBn: `তাহাজ্জুদ ও সেহরির শেষ: ${prayerTimes.sehriEnd}`
    }
  ];

  let targetWaqt: (typeof waqtDefs)[number] | null = null;
  let minsLeft = 0;

  for (const w of waqtDefs) {
    const diffMs = w.startDate.getTime() - nowMs;
    if (diffMs > 0 && diffMs <= PRE_WAQT_WINDOW_MS) {
      targetWaqt = w;
      minsLeft = Math.max(1, Math.ceil(diffMs / 60000));
      break;
    }
  }

  if (!targetWaqt) {
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  // Strictly gate once per waqt per day across the device so app reopen/GPS switch never duplicates
  const dailyGateKey = `notif_prayer_pre_${targetWaqt.key}_${todayStr}`;
  if (safeStorage.getItem(dailyGateKey) === '1') {
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const notifId = `prayer_pre_${targetWaqt.key}_${citySlug}_${todayStr}`;
  if (currentNotifications.some(n => n.id === notifId)) {
    try { safeStorage.setItem(dailyGateKey, '1'); } catch {}
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const titleBn = `🕌 আর ${toBengaliNumber(minsLeft)} মিনিট পর ${targetWaqt.nameBn} ওয়াক্ত শুরু — ${district.nameBn}`;
  const titleEn = `🕌 ${targetWaqt.nameEn} starts in ${minsLeft} min — ${district.nameEn}`;
  const bodyBn = `【${district.nameBn} নামাজের ওয়াক্ত পূর্ব সতর্কতা】\n• ${targetWaqt.nameBn} ওয়াক্ত শুরু: ${targetWaqt.timeBn} (${toBengaliNumber(minsLeft)} মিনিট বাকি)\n• ${targetWaqt.nextInfoBn}\n\nআজকের ৫ ওয়াক্ত: ফজর ${prayerTimes.fajr} | যোহর ${prayerTimes.dhuhr} | আসর ${prayerTimes.asr} | মাগরিব ${prayerTimes.maghrib} | ইশা ${prayerTimes.isha}`;
  const bodyEn = `【${district.nameEn} Prayer Alert】\n${targetWaqt.nameEn} starts at ${targetWaqt.timeBn} (in ${minsLeft} min).\nFajr: ${prayerTimes.fajr} | Dhuhr: ${prayerTimes.dhuhr} | Asr: ${prayerTimes.asr} | Maghrib: ${prayerTimes.maghrib} | Isha: ${prayerTimes.isha}`;

  const formattedDate = `${toBengaliNumber(now.getDate())} ${BENGALI_MONTHS[now.getMonth()]}`;
  const formattedTime = now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true });

  const notifItem: NotificationItem = {
    id: notifId,
    titleBn,
    titleEn,
    bodyBn,
    bodyEn,
    messageBn: bodyBn,
    messageEn: bodyEn,
    date: formattedDate,
    timeBn: `${formattedDate}, ${toBengaliNumber(formattedTime)}`,
    timeEn: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }),
    timestamp: nowMs,
    type: 'info',
    isRead: false,
    districtBn: district.nameBn,
    districtEn: district.nameEn,
    isPrayerAlert: true
  };

  try {
    safeStorage.setItem(dailyGateKey, '1');
  } catch {}

  return {
    updatedNotifications: [notifItem, ...currentNotifications],
    newlyAdded: notifItem
  };
}

export const FASTING_REMINDER_STORAGE_KEY = 'protyasha_fasting_reminder_enabled';
export const FASTING_LIVE_BAR_STORAGE_KEY = 'protyasha_fasting_live_bar_enabled';

export function isFastingReminderEnabled(): boolean {
  const val = safeStorage.getItem(FASTING_REMINDER_STORAGE_KEY);
  return val !== 'false';
}

export function setFastingReminderEnabled(enabled: boolean): void {
  safeStorage.setItem(FASTING_REMINDER_STORAGE_KEY, enabled ? 'true' : 'false');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fasting-reminder-setting-changed', { detail: { enabled } }));
  }
}

export function isFastingLiveBarEnabled(): boolean {
  const val = safeStorage.getItem(FASTING_LIVE_BAR_STORAGE_KEY);
  return val !== 'false';
}

export function setFastingLiveBarEnabled(enabled: boolean): void {
  safeStorage.setItem(FASTING_LIVE_BAR_STORAGE_KEY, enabled ? 'true' : 'false');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fasting-live-bar-setting-changed', { detail: { enabled } }));
  }
}

export function formatRemainingShortBn(diffMs: number): string {
  const totalSec = Math.max(0, Math.ceil(diffMs / 1000));
  if (totalSec <= 0) return 'এখনই সময়';
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${toBengaliNumber(h)} ঘণ্টা ${toBengaliNumber(m)} মি.`;
  }
  if (m >= 10) {
    return `${toBengaliNumber(m)} মিনিট`;
  }
  if (m > 0) {
    return `${toBengaliNumber(m)} মি. ${toBengaliNumber(String(s).padStart(2, '0'))} সে.`;
  }
  return `${toBengaliNumber(s)} সেকেন্ড`;
}

export interface LiveFastingBarPayload {
  title: string;
  body: string;
  phase: 'sehri' | 'fasting' | 'after_iftar';
  targetType: 'sehri' | 'iftar';
  targetMs: number;
  remainingMs: number;
  minsLeft: number;
  isLastTenMinutes: boolean;
  isExactMoment: boolean;
  alertCheckpointKey: string | null;
  progressPercent: number;
  districtBn: string;
  districtEn: string;
  sehriEndBn: string;
  fajrBn: string;
  iftarBn: string;
}

/**
 * Generates live Android Notification Bar content showing remaining time
 * for Sehri / Iftar and flags the last 10 minutes & exact time arrival.
 */
export function getLiveFastingBarPayload(
  district: DistrictInfo,
  timings: PrayerTimings,
  now: Date = new Date()
): LiveFastingBarPayload {
  const nowMs = now.getTime();
  const sehriMs = timings.raw.sehriEnd.getTime();
  const iftarMs = timings.raw.maghrib.getTime();
  const todayStr = formatLocalYMD(now);
  const citySlug = (district.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');

  const tomorrowSehri = new Date(timings.raw.sehriEnd);
  tomorrowSehri.setDate(tomorrowSehri.getDate() + 1);
  const tomorrowSehriMs = tomorrowSehri.getTime();

  const yesterdayIftar = new Date(timings.raw.maghrib);
  yesterdayIftar.setDate(yesterdayIftar.getDate() - 1);
  const yesterdayIftarMs = yesterdayIftar.getTime();

  const TWO_MIN_MS = 2 * 60 * 1000;
  const TEN_MIN_MS = 10 * 60 * 1000;

  let phase: LiveFastingBarPayload['phase'] = 'fasting';
  let targetType: LiveFastingBarPayload['targetType'] = 'iftar';
  let targetMs = iftarMs;
  let remainingMs = Math.max(0, iftarMs - nowMs);
  let isExactMoment = false;
  let progressPercent = 50;
  let title = '';
  let body = '';
  let alertCheckpointKey: string | null = null;

  if (nowMs >= sehriMs && nowMs <= sehriMs + TWO_MIN_MS) {
    phase = 'fasting';
    targetType = 'sehri';
    targetMs = sehriMs;
    remainingMs = 0;
    isExactMoment = true;
    progressPercent = 100;
    title = `⏰ সেহরির সময় শেষ হয়েছে! (${timings.sehriEnd}) — ${district.nameBn}`;
    body = `ফজর শুরু: ${timings.fajr} · আজকের ইফতার: ${timings.maghrib} · রোজার নিয়ত সম্পন্ন করুন`;
    alertCheckpointKey = `sehri_now_${citySlug}_${todayStr}`;
  } else if (nowMs >= iftarMs && nowMs <= iftarMs + TWO_MIN_MS) {
    phase = 'after_iftar';
    targetType = 'iftar';
    targetMs = iftarMs;
    remainingMs = 0;
    isExactMoment = true;
    progressPercent = 100;
    title = `🌅 ইফতারের সময় হয়েছে! (${timings.maghrib}) — ${district.nameBn}`;
    body = `দোয়া: আল্লাহুম্মা লাকা সুমতু ওয়া আলা রিযকিকা আফতারতু · মাগরিব শুরু`;
    alertCheckpointKey = `iftar_now_${citySlug}_${todayStr}`;
  } else if (nowMs < sehriMs) {
    phase = 'sehri';
    targetType = 'sehri';
    targetMs = sehriMs;
    remainingMs = sehriMs - nowMs;
    progressPercent = Math.min(100, Math.max(4, ((nowMs - yesterdayIftarMs) / Math.max(1, sehriMs - yesterdayIftarMs)) * 100));
    const remStr = formatRemainingShortBn(remainingMs);
    const isLast10 = remainingMs <= TEN_MIN_MS;
    title = isLast10
      ? `🚨 সেহরির শেষ ${remStr} বাকি! — ${district.nameBn}`
      : `🌙 সেহরি শেষ হতে ${remStr} বাকি — ${district.nameBn}`;
    body = `সেহরি শেষ: ${timings.sehriEnd} · ফজর: ${timings.fajr} · ইফতার: ${timings.maghrib}`;
  } else if (nowMs < iftarMs) {
    phase = 'fasting';
    targetType = 'iftar';
    targetMs = iftarMs;
    remainingMs = iftarMs - nowMs;
    progressPercent = Math.min(100, Math.max(4, ((nowMs - sehriMs) / Math.max(1, iftarMs - sehriMs)) * 100));
    const remStr = formatRemainingShortBn(remainingMs);
    const isLast10 = remainingMs <= TEN_MIN_MS;
    title = isLast10
      ? `🚨 ইফতারের শেষ ${remStr} বাকি! — ${district.nameBn}`
      : `🌅 ইফতার হতে ${remStr} বাকি — ${district.nameBn}`;
    body = `আজকের ইফতার: ${timings.maghrib} · সূর্যাস্ত: ${timings.sunset} · সেহরি শেষ ছিল: ${timings.sehriEnd}`;
  } else {
    phase = 'after_iftar';
    targetType = 'sehri';
    targetMs = tomorrowSehriMs;
    remainingMs = tomorrowSehriMs - nowMs;
    progressPercent = Math.min(100, Math.max(4, ((nowMs - iftarMs) / Math.max(1, tomorrowSehriMs - iftarMs)) * 100));
    const remStr = formatRemainingShortBn(remainingMs);
    const isLast10 = remainingMs <= TEN_MIN_MS;
    title = isLast10
      ? `🚨 আগামী সেহরির শেষ ${remStr} বাকি! — ${district.nameBn}`
      : `🌙 আগামী সেহরি হতে ${remStr} বাকি — ${district.nameBn}`;
    body = `আজকের ইফতার সম্পন্ন (${timings.maghrib}) · আগামী সেহরি শেষ: ${timings.sehriEnd}`;
  }

  const minsLeft = Math.max(0, Math.ceil(remainingMs / 60000));
  const isLastTenMinutes = !isExactMoment && remainingMs > 0 && remainingMs <= TEN_MIN_MS;

  if (!alertCheckpointKey && isLastTenMinutes) {
    const keyDate = phase === 'after_iftar' ? formatLocalYMD(tomorrowSehri) : todayStr;
    if (minsLeft <= 1) {
      alertCheckpointKey = `${targetType}_1m_${citySlug}_${keyDate}`;
    } else if (minsLeft <= 5) {
      alertCheckpointKey = `${targetType}_5m_${citySlug}_${keyDate}`;
    } else if (minsLeft <= 10) {
      alertCheckpointKey = `${targetType}_10m_${citySlug}_${keyDate}`;
    }
  }

  return {
    title,
    body,
    phase,
    targetType,
    targetMs,
    remainingMs,
    minsLeft,
    isLastTenMinutes,
    isExactMoment,
    alertCheckpointKey,
    progressPercent,
    districtBn: district.nameBn,
    districtEn: district.nameEn,
    sehriEndBn: timings.sehriEnd,
    fajrBn: timings.fajr,
    iftarBn: timings.maghrib,
  };
}

/**
 * Helper to construct a richly structured Sehri & Iftar timetable NotificationItem
 * strictly tailored to the user's real/selected district.
 */
export function buildSehriIftarScheduleNotification(
  district: DistrictInfo,
  prayerTimes: PrayerTimings,
  slotType: 'daily_schedule' | 'sehri_reminder' | 'sehri_time' | 'iftar_reminder' | 'iftar_time',
  options?: {
    idOverride?: string;
    minsLeft?: number;
    now?: Date;
    locationSource?: LocationSourceType;
    scheduleLabelBn?: string;
    scheduleLabelEn?: string;
  }
): NotificationItem {
  const now = options?.now || new Date();
  const todayStr = formatLocalYMD(now);
  const citySlug = (district.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');
  const hijri = getHijriDate(now);
  const daysBnFull = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  const dateStrBn = `${daysBnFull[now.getDay()]}, ${toBengaliNumber(now.getDate())} ${BENGALI_MONTHS[now.getMonth()]} ${toBengaliNumber(now.getFullYear())}`;

  const durMins = Math.max(0, Math.round((prayerTimes.raw.maghrib.getTime() - prayerTimes.raw.sehriEnd.getTime()) / 60000));
  const durH = Math.floor(durMins / 60);
  const durM = durMins % 60;
  const fastDurationBn = `${toBengaliNumber(durH)} ঘণ্টা ${toBengaliNumber(durM)} মিনিট`;
  const locSource = options?.locationSource || getLocationSourceType();

  const id = options?.idOverride || `fasting_${slotType}_${citySlug}_${todayStr}`;
  let titleBn = '';
  let titleEn = '';
  let bodyBn = '';
  let bodyEn = '';
  let type: NotificationItem['type'] = 'info';

  if (slotType === 'sehri_reminder') {
    const mins = Math.max(1, options?.minsLeft || 10);
    type = 'alert';
    titleBn = `🚨 সেহরির আর মাত্র ${toBengaliNumber(mins)} মিনিট বাকি — ${district.nameBn}`;
    titleEn = `Only ${mins} min left for Sehri — ${district.nameEn}`;
    bodyBn = `【${district.nameBn} জেলার শেষ ১০ মিনিটের সেহরি কাউন্টডাউন】\n• সেহরির শেষ সময়: ${prayerTimes.sehriEnd}\n• ফজর ওয়াক্ত শুরু: ${prayerTimes.fajr}\n• আজকের ইফতার (মাগরিব): ${prayerTimes.maghrib}\n\nআর মাত্র ${toBengaliNumber(mins)} মিনিট পর সেহরির সময় শেষ হবে। দ্রুত সেহরি সম্পন্ন করে রোজার নিয়ত করুন।`;
    bodyEn = `【${district.nameEn} Sehri Countdown】\nSehri End: ${prayerTimes.sehriEnd} (${mins} min left) | Fajr: ${prayerTimes.fajr} | Iftar: ${prayerTimes.maghrib}`;
  } else if (slotType === 'sehri_time') {
    type = 'alert';
    titleBn = `⏰ সেহরির সময় শেষ হয়েছে (${prayerTimes.sehriEnd}) — ${district.nameBn}`;
    titleEn = `Sehri Time Ended (${prayerTimes.sehriEnd}) — ${district.nameEn}`;
    bodyBn = `【${district.nameBn} জেলার সেহরি সমাপ্তি অ্যালার্ট】\n• সেহরি শেষ: ${prayerTimes.sehriEnd}\n• ফজর ওয়াক্ত শুরু: ${prayerTimes.fajr}\n• আজকের ইফতার (মাগরিব): ${prayerTimes.maghrib}\n\nখাবার গ্রহণ বন্ধ করুন এবং রোজার নিয়ত সম্পন্ন করুন: নাওয়াইতু আন আছুমা গাদাম মিন শাহরি রামাদ্বানাল মুবারাক...`;
    bodyEn = `【${district.nameEn} Sehri Ended】\nStop eating now. Fajr starts at ${prayerTimes.fajr}. Today's Iftar: ${prayerTimes.maghrib}.`;
  } else if (slotType === 'iftar_reminder') {
    const mins = Math.max(1, options?.minsLeft || 10);
    type = 'alert';
    titleBn = `🚨 ইফতারের আর মাত্র ${toBengaliNumber(mins)} মিনিট বাকি — ${district.nameBn}`;
    titleEn = `Only ${mins} min left for Iftar — ${district.nameEn}`;
    bodyBn = `【${district.nameBn} জেলার শেষ ১০ মিনিটের ইফতার কাউন্টডাউন】\n• আজকের ইফতার (মাগরিব): ${prayerTimes.maghrib}\n• সূর্যাস্ত: ${prayerTimes.sunset}\n• সেহরির শেষ সময় ছিল: ${prayerTimes.sehriEnd}\n\nআর মাত্র ${toBengaliNumber(mins)} মিনিট পর ইফতারের সময় হবে। ইফতার সামনে নিয়ে বেশি বেশি দোয়া ও ইস্তিগফার করুন।`;
    bodyEn = `【${district.nameEn} Iftar Countdown】\nIftar is at ${prayerTimes.maghrib} (${mins} min left). Prepare for Iftar and make Dua.`;
  } else if (slotType === 'iftar_time') {
    type = 'alert';
    titleBn = `🌅 ইফতারের সময় হয়েছে (${prayerTimes.maghrib}) — ${district.nameBn}`;
    titleEn = `It's Iftar Time (${prayerTimes.maghrib}) — ${district.nameEn}`;
    bodyBn = `【${district.nameBn} জেলার ইফতার অ্যালার্ট】\n• ইফতার ও মাগরিব: ${prayerTimes.maghrib}\n• ইফতারের দোয়া: আল্লাহুম্মা লাকা সুমতু ওয়া আলা রিযকিকা আফতারতু।\n\nআল্লাহ আপনার আজকের রোজা ও ইবাদত কবুল করুন।`;
    bodyEn = `【${district.nameEn} Iftar Time】\nIftar & Maghrib starts at ${prayerTimes.maghrib}. May Allah accept your fast.`;
  } else {
    type = 'info';
    const labelPrefixBn = options?.scheduleLabelBn ? `${options.scheduleLabelBn}: ` : '';
    const labelPrefixEn = options?.scheduleLabelEn ? `${options.scheduleLabelEn}: ` : '';
    titleBn = `${labelPrefixBn}সেহরি ও ইফতারের সময়সূচী — ${district.nameBn}`;
    titleEn = `${labelPrefixEn}Sehri & Iftar Timetable — ${district.nameEn}`;
    bodyBn = `【${district.nameBn} (${district.divisionBn} বিভাগ) • ${hijri.formattedBn}】\n• সেহরির শেষ সময়: ${prayerTimes.sehriEnd}\n• ফজরের ওয়াক্ত শুরু: ${prayerTimes.fajr}\n• সূর্যোদয়: ${prayerTimes.sunrise}\n• আজকের ইফতার (মাগরিব): ${prayerTimes.maghrib}\n• রোজার ব্যাপ্তি: ${fastDurationBn}\n\nনির্ধারিত দৈনিক সময়সূচী অনুযায়ী প্রদর্শিত (ভোর ২টা, দুপুর ১২টা ও বিকাল ৪টা)।`;
    bodyEn = `【${district.nameEn} • ${hijri.formattedBn}】\nSehri End: ${prayerTimes.sehriEnd} | Fajr: ${prayerTimes.fajr} | Iftar: ${prayerTimes.maghrib}`;
  }

  const formattedDate = `${toBengaliNumber(now.getDate())} ${BENGALI_MONTHS[now.getMonth()]}`;
  const formattedTime = now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit', hour12: true });

  return {
    id,
    titleBn,
    titleEn,
    bodyBn,
    bodyEn,
    messageBn: bodyBn,
    messageEn: bodyEn,
    date: formattedDate,
    timeBn: `${formattedDate}, ${toBengaliNumber(formattedTime)}`,
    timeEn: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }),
    timestamp: now.getTime(),
    type,
    isRead: false,
    districtBn: district.nameBn,
    districtEn: district.nameEn,
    isPrayerAlert: true,
    isFastingAlert: true,
    sehriIftarData: {
      districtBn: district.nameBn,
      districtEn: district.nameEn,
      divisionBn: district.divisionBn,
      dateStrBn,
      hijriDateBn: hijri.formattedBn,
      sehriEndBn: prayerTimes.sehriEnd,
      fajrBn: prayerTimes.fajr,
      sunriseBn: prayerTimes.sunrise,
      iftarBn: prayerTimes.maghrib,
      fastDurationBn,
      slotType,
      locationSource: locSource
    }
  };
}

export const SEHRI_IFTAR_DAILY_SLOTS = [
  { key: '02am', hour: 2, minute: 0, labelBn: 'ভোর ২টার', labelEn: '2:00 AM' },
  { key: '12pm', hour: 12, minute: 0, labelBn: 'দুপুর ১২টার', labelEn: '12:00 PM' },
  { key: '04pm', hour: 16, minute: 0, labelBn: 'বিকাল ৪টার', labelEn: '4:00 PM' },
] as const;

/**
 * Fires Sehri & Iftar timetable notifications STRICTLY at 3 scheduled times per day:
 * 2:00 AM (ভোর ২টা), 12:00 PM (দুপুর ১২টা), and 4:00 PM (বিকাল ৪টা).
 * Never fires repeatedly upon every app launch outside those 3 scheduled slots.
 */
export function checkAndGenerateDailySehriIftarNotification(
  district: DistrictInfo,
  currentNotifications: NotificationItem[],
  isEnabled: boolean = isFastingReminderEnabled(),
  timingsOverride?: PrayerTimings
): { updatedNotifications: NotificationItem[]; newlyAdded: NotificationItem | null } {
  if (!isEnabled) {
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const now = new Date();
  const totalMins = now.getHours() * 60 + now.getMinutes();
  const WINDOW_MINUTES = 30; // Fires within 30 mins starting at 02:00, 12:00, or 16:00

  const matchedSlot = SEHRI_IFTAR_DAILY_SLOTS.find((s) => {
    const startMins = s.hour * 60 + s.minute;
    return totalMins >= startMins && totalMins < startMins + WINDOW_MINUTES;
  });

  if (!matchedSlot) {
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const todayStr = formatLocalYMD(now);
  const dailyGateKey = `notif_fasting_sched_${matchedSlot.key}_${todayStr}`;

  // Never repeat if already sent in this slot today (even if notification list changed/cleared)
  if (safeStorage.getItem(dailyGateKey) === '1') {
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const citySlug = (district.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');
  const dailyId = `fasting_sched_${matchedSlot.key}_${citySlug}_${todayStr}`;

  if (currentNotifications.some(n => n.id === dailyId)) {
    try { safeStorage.setItem(dailyGateKey, '1'); } catch {}
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const prayerTimes = timingsOverride || calculateLocalPrayerTimes(district, now);
  const notifItem = buildSehriIftarScheduleNotification(district, prayerTimes, 'daily_schedule', {
    idOverride: dailyId,
    now,
    scheduleLabelBn: matchedSlot.labelBn,
    scheduleLabelEn: matchedSlot.labelEn,
  });

  try {
    safeStorage.setItem(dailyGateKey, '1');
  } catch {}

  return {
    updatedNotifications: [notifItem, ...currentNotifications],
    newlyAdded: notifItem
  };
}

/**
 * Checks if current time matches one of the 3 scheduled Sehri/Iftar timetable slots (2 AM, 12 PM, 4 PM)
 * OR the critical last-10-min countdown checkpoints (10m, 5m, 1m) and exact arrival times for BOTH Sehri & Iftar.
 */
export function checkAndGenerateFastingReminders(
  district: DistrictInfo,
  currentNotifications: NotificationItem[],
  isEnabled: boolean = isFastingReminderEnabled(),
  timingsOverride?: PrayerTimings
): { updatedNotifications: NotificationItem[]; newlyAdded: NotificationItem | null } {
  if (!isEnabled) {
    return { updatedNotifications: currentNotifications, newlyAdded: null };
  }

  const now = new Date();
  const todayStr = formatLocalYMD(now);
  const citySlug = (district.nameEn || 'dhaka').toLowerCase().replace(/[^a-z0-9]/g, '_');
  const prayerTimes = timingsOverride || calculateLocalPrayerTimes(district, now);

  // 1. Check the 3 scheduled daily timetable slots (2:00 AM, 12:00 PM, 4:00 PM)
  const dailyResult = checkAndGenerateDailySehriIftarNotification(
    district,
    currentNotifications,
    isEnabled,
    prayerTimes
  );
  let workingList = dailyResult.updatedNotifications;
  let newest: NotificationItem | null = dailyResult.newlyAdded;

  // 2. Check last-10-min countdown checkpoints (10m, 5m, 1m) & exact Sehri end / Iftar time
  const TEN_MIN_MS = 10 * 60 * 1000;
  const FIVE_MIN_MS = 5 * 60 * 1000;
  const ONE_MIN_MS = 60 * 1000;
  const EXACT_WINDOW_MS = 3 * 60 * 1000;

  const sehriDiffMs = prayerTimes.raw.sehriEnd.getTime() - now.getTime();
  const iftarDiffMs = prayerTimes.raw.maghrib.getTime() - now.getTime();

  let slot: {
    eventKey: string;
    id: string;
    slotType: 'sehri_reminder' | 'sehri_time' | 'iftar_reminder' | 'iftar_time';
    minsLeft?: number;
  } | null = null;

  if (sehriDiffMs <= 0 && sehriDiffMs >= -EXACT_WINDOW_MS) {
    slot = {
      eventKey: 'sehri_now',
      id: `fasting_sehri_now_${citySlug}_${todayStr}`,
      slotType: 'sehri_time',
    };
  } else if (sehriDiffMs > 0 && sehriDiffMs <= ONE_MIN_MS) {
    slot = {
      eventKey: 'sehri_1m',
      id: `fasting_sehri_1m_${citySlug}_${todayStr}`,
      slotType: 'sehri_reminder',
      minsLeft: 1,
    };
  } else if (sehriDiffMs > ONE_MIN_MS && sehriDiffMs <= FIVE_MIN_MS) {
    slot = {
      eventKey: 'sehri_5m',
      id: `fasting_sehri_5m_${citySlug}_${todayStr}`,
      slotType: 'sehri_reminder',
      minsLeft: Math.max(2, Math.ceil(sehriDiffMs / 60000)),
    };
  } else if (sehriDiffMs > FIVE_MIN_MS && sehriDiffMs <= TEN_MIN_MS) {
    slot = {
      eventKey: 'sehri_10m',
      id: `fasting_sehri_10m_${citySlug}_${todayStr}`,
      slotType: 'sehri_reminder',
      minsLeft: Math.max(6, Math.ceil(sehriDiffMs / 60000)),
    };
  } else if (iftarDiffMs <= 0 && iftarDiffMs >= -EXACT_WINDOW_MS) {
    slot = {
      eventKey: 'iftar_now',
      id: `fasting_iftar_now_${citySlug}_${todayStr}`,
      slotType: 'iftar_time',
    };
  } else if (iftarDiffMs > 0 && iftarDiffMs <= ONE_MIN_MS) {
    slot = {
      eventKey: 'iftar_1m',
      id: `fasting_iftar_1m_${citySlug}_${todayStr}`,
      slotType: 'iftar_reminder',
      minsLeft: 1,
    };
  } else if (iftarDiffMs > ONE_MIN_MS && iftarDiffMs <= FIVE_MIN_MS) {
    slot = {
      eventKey: 'iftar_5m',
      id: `fasting_iftar_5m_${citySlug}_${todayStr}`,
      slotType: 'iftar_reminder',
      minsLeft: Math.max(2, Math.ceil(iftarDiffMs / 60000)),
    };
  } else if (iftarDiffMs > FIVE_MIN_MS && iftarDiffMs <= TEN_MIN_MS) {
    slot = {
      eventKey: 'iftar_10m',
      id: `fasting_iftar_10m_${citySlug}_${todayStr}`,
      slotType: 'iftar_reminder',
      minsLeft: Math.max(6, Math.ceil(iftarDiffMs / 60000)),
    };
  }

  if (slot) {
    const eventGateKey = `notif_fasting_evt_${slot.eventKey}_${citySlug}_${todayStr}`;
    if (safeStorage.getItem(eventGateKey) !== '1' && !workingList.some(n => n.id === slot!.id)) {
      const notifItem = buildSehriIftarScheduleNotification(district, prayerTimes, slot.slotType, {
        idOverride: slot.id,
        minsLeft: slot.minsLeft,
        now
      });

      try {
        safeStorage.setItem(eventGateKey, '1');
      } catch {}

      workingList = [notifItem, ...workingList];
      newest = notifItem;
    }
  }

  return { updatedNotifications: workingList, newlyAdded: newest };
}

export const BENGALI_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর'
];

export const BENGALI_DAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

export interface MonthlyPrayerDay {
  dayNumber: number;
  dateStrBn: string; // e.g. "০১ নভেম্বর"
  dayNameBn: string; // e.g. "রবিবার"
  fajr: string;
  sunrise: string;
  dhuhr: string;
  asr: string;
  sunset: string;
  maghrib: string;
  isha: string;
  isToday: boolean;
}

/**
 * Calculates accurate month-long prayer calendar according to Islamic Foundation Bangladesh standards
 */
export function getMonthlyPrayerCalendar(
  district: DistrictInfo,
  year: number,
  monthIndex: number // 0-indexed (0 = Jan, 10 = Nov)
): MonthlyPrayerDay[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const today = new Date();
  const isCurrentYearMonth = today.getFullYear() === year && today.getMonth() === monthIndex;
  const todayDate = today.getDate();

  const days: MonthlyPrayerDay[] = [];
  const daysBnFull = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, monthIndex, d, 12, 0, 0);
    const timings = calculateLocalPrayerTimes(district, dateObj);
    const dayStr = d < 10 ? `0${d}` : `${d}`;
    const dateStrBn = `${toBengaliNumber(dayStr)} ${BENGALI_MONTHS[monthIndex]}`;
    const dayNameBn = daysBnFull[dateObj.getDay()];

    days.push({
      dayNumber: d,
      dateStrBn,
      dayNameBn,
      fajr: timings.fajr,
      sunrise: timings.sunrise,
      dhuhr: timings.dhuhr,
      asr: timings.asr,
      sunset: timings.sunset,
      maghrib: timings.maghrib,
      isha: timings.isha,
      isToday: isCurrentYearMonth && d === todayDate
    });
  }

  return days;
}

export interface ActivePrayerCardData {
  activeKey: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha' | 'sunrise' | 'forbidden';
  activeNameBn: string;
  statusBadgeBn: string;
  rangeBn: string;
  nextNameBn: string;
  countdownTimeBn: string;
  countdownLabelBn: string;
  progressPercent: number;
  times5: {
    fajr: string;
    dhuhr: string;
    asr: string;
    maghrib: string;
    isha: string;
  };
}

export function formatTimeHMOnlyBn(date: Date): string {
  let h = date.getHours();
  const m = date.getMinutes();
  h = h % 12 || 12;
  const hFormatted = h < 10 ? `0${h}` : `${h}`;
  const mFormatted = m < 10 ? `0${m}` : `${m}`;
  return `${toBengaliNumber(hFormatted)}:${toBengaliNumber(mFormatted)}`;
}

export function formatCountdownHMSBn(diffSec: number): string {
  const safeSec = Math.max(0, Math.floor(diffSec));
  const h = Math.floor(safeSec / 3600);
  const m = Math.floor((safeSec % 3600) / 60);
  const s = safeSec % 60;
  const hStr = h < 10 ? `0${h}` : `${h}`;
  const mStr = m < 10 ? `0${m}` : `${m}`;
  const sStr = s < 10 ? `0${s}` : `${s}`;
  return `${toBengaliNumber(hStr)}:${toBengaliNumber(mStr)}:${toBengaliNumber(sStr)}`;
}

export function getActivePrayerCardData(timings: PrayerTimings, now: Date = new Date()): ActivePrayerCardData {
  const raw = timings.raw;
  const nowMs = now.getTime();

  const fajrMs = raw.fajr.getTime();
  const sunriseMs = raw.sunrise.getTime();
  const dhuhrMs = raw.dhuhr.getTime();
  const asrMs = raw.asr.getTime();
  const sunsetMs = raw.sunset.getTime();
  const maghribMs = raw.maghrib.getTime();
  const ishaMs = raw.isha.getTime();

  const tomorrowFajr = new Date(raw.fajr);
  tomorrowFajr.setDate(tomorrowFajr.getDate() + 1);
  const tomorrowFajrMs = tomorrowFajr.getTime();

  const yesterdayIsha = new Date(raw.isha);
  yesterdayIsha.setDate(yesterdayIsha.getDate() - 1);
  const yesterdayIshaMs = yesterdayIsha.getTime();

  // Forbidden Times (Makruh / Makrooh prayer times):
  // 1. Sunrise forbidden time: Sunrise to Sunrise + 15 mins
  const sunriseEndMs = sunriseMs + 15 * 60 * 1000;
  // 2. Zenith / Zawal forbidden time: Exactly solar noon (approx dhuhrMs - 10 mins to dhuhrMs)
  const zawalStartMs = dhuhrMs - 12 * 60 * 1000;
  const zawalEndMs = dhuhrMs;
  // 3. Sunset forbidden time: Sunset (or maghribMs - 15 mins) to Maghrib
  const sunsetStartMs = maghribMs - 15 * 60 * 1000;

  const t5 = {
    fajr: formatTimeHMOnlyBn(raw.fajr),
    dhuhr: formatTimeHMOnlyBn(raw.dhuhr),
    asr: formatTimeHMOnlyBn(raw.asr),
    maghrib: formatTimeHMOnlyBn(raw.maghrib),
    isha: formatTimeHMOnlyBn(raw.isha)
  };

  let activeKey: ActivePrayerCardData['activeKey'] = 'dhuhr';
  let activeNameBn = 'যুহর';
  let statusBadgeBn = '• এখন চলছে';
  let rangeBn = `${t5.dhuhr} - ${t5.asr}`;
  let nextNameBn = 'আসর';
  let diffSec = 0;
  let countdownLabelBn = 'শেষ হতে বাকি >';
  let progressPercent = 50;

  if (nowMs >= fajrMs && nowMs < sunriseMs) {
    activeKey = 'fajr';
    activeNameBn = 'ফজর';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${t5.fajr} - ${formatTimeHMOnlyBn(raw.sunrise)}`;
    nextNameBn = 'সূর্যোদয় / নিষিদ্ধ সময়';
    diffSec = (sunriseMs - nowMs) / 1000;
    countdownLabelBn = 'ফজর শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - fajrMs) / (sunriseMs - fajrMs)) * 100));
  } else if (nowMs >= sunriseMs && nowMs < sunriseEndMs) {
    activeKey = 'forbidden';
    activeNameBn = 'নামাজের নিষিদ্ধ সময়';
    statusBadgeBn = '• সূর্যোদয়ের নিষিদ্ধ সময়';
    rangeBn = `${formatTimeHMOnlyBn(raw.sunrise)} - ${formatTimeHMOnlyBn(new Date(sunriseEndMs))}`;
    nextNameBn = 'যুহর';
    diffSec = (sunriseEndMs - nowMs) / 1000;
    countdownLabelBn = 'নিষিদ্ধ সময় শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - sunriseMs) / (sunriseEndMs - sunriseMs)) * 100));
  } else if (nowMs >= sunriseEndMs && nowMs < zawalStartMs) {
    activeKey = 'sunrise';
    activeNameBn = 'ইশরাক ও চাশত (সকাল)';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${formatTimeHMOnlyBn(new Date(sunriseEndMs))} - ${t5.dhuhr}`;
    nextNameBn = 'যুহর';
    diffSec = (dhuhrMs - nowMs) / 1000;
    countdownLabelBn = 'যুহর শুরু হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - sunriseEndMs) / (dhuhrMs - sunriseEndMs)) * 100));
  } else if (nowMs >= zawalStartMs && nowMs < zawalEndMs) {
    activeKey = 'forbidden';
    activeNameBn = 'নামাজের নিষিদ্ধ সময়';
    statusBadgeBn = '• দ্বিপ্রহর (যাওয়াল) নিষিদ্ধ সময়';
    rangeBn = `${formatTimeHMOnlyBn(new Date(zawalStartMs))} - ${t5.dhuhr}`;
    nextNameBn = 'যুহর';
    diffSec = (zawalEndMs - nowMs) / 1000;
    countdownLabelBn = 'নিষিদ্ধ সময় শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - zawalStartMs) / (zawalEndMs - zawalStartMs)) * 100));
  } else if (nowMs >= dhuhrMs && nowMs < asrMs) {
    activeKey = 'dhuhr';
    activeNameBn = 'যুহর';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${t5.dhuhr} - ${t5.asr}`;
    nextNameBn = 'আসর';
    diffSec = (asrMs - nowMs) / 1000;
    countdownLabelBn = 'যুহর শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - dhuhrMs) / (asrMs - dhuhrMs)) * 100));
  } else if (nowMs >= asrMs && nowMs < sunsetStartMs) {
    activeKey = 'asr';
    activeNameBn = 'আসর';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${t5.asr} - ${t5.maghrib}`;
    nextNameBn = 'সূর্যাস্তের নিষিদ্ধ সময়';
    diffSec = (sunsetStartMs - nowMs) / 1000;
    countdownLabelBn = 'আসর শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - asrMs) / (sunsetStartMs - asrMs)) * 100));
  } else if (nowMs >= sunsetStartMs && nowMs < maghribMs) {
    activeKey = 'forbidden';
    activeNameBn = 'নামাজের নিষিদ্ধ সময়';
    statusBadgeBn = '• সূর্যাস্তের নিষিদ্ধ সময়';
    rangeBn = `${formatTimeHMOnlyBn(new Date(sunsetStartMs))} - ${t5.maghrib}`;
    nextNameBn = 'মাগরিব';
    diffSec = (maghribMs - nowMs) / 1000;
    countdownLabelBn = 'নিষিদ্ধ সময় শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - sunsetStartMs) / (maghribMs - sunsetStartMs)) * 100));
  } else if (nowMs >= maghribMs && nowMs < ishaMs) {
    activeKey = 'maghrib';
    activeNameBn = 'মাগরিব';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${t5.maghrib} - ${t5.isha}`;
    nextNameBn = 'ইশা';
    diffSec = (ishaMs - nowMs) / 1000;
    countdownLabelBn = 'মাগরিব শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - maghribMs) / (ishaMs - maghribMs)) * 100));
  } else if (nowMs >= ishaMs && nowMs < tomorrowFajrMs) {
    activeKey = 'isha';
    activeNameBn = 'ইশা';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${t5.isha} - ${formatTimeHMOnlyBn(tomorrowFajr)}`;
    nextNameBn = 'ফজর';
    diffSec = (tomorrowFajrMs - nowMs) / 1000;
    countdownLabelBn = 'ইশা শেষ হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - ishaMs) / (tomorrowFajrMs - ishaMs)) * 100));
  } else {
    // Before Fajr (e.g. 12:00 AM to Fajr)
    activeKey = 'fajr';
    activeNameBn = 'তাহাজ্জুদ ও সাহরী';
    statusBadgeBn = '• এখন চলছে';
    rangeBn = `${formatTimeHMOnlyBn(raw.isha)} - ${t5.fajr}`;
    nextNameBn = 'ফজর';
    diffSec = (fajrMs - nowMs) / 1000;
    countdownLabelBn = 'ফজর শুরু হতে বাকি >';
    progressPercent = Math.min(100, Math.max(0, ((nowMs - yesterdayIshaMs) / (fajrMs - yesterdayIshaMs)) * 100));
  }

  return {
    activeKey,
    activeNameBn,
    statusBadgeBn,
    rangeBn,
    nextNameBn,
    countdownTimeBn: formatCountdownHMSBn(diffSec),
    countdownLabelBn,
    progressPercent,
    times5: t5
  };
}

export interface PerpetualFastingDay {
  dayNumber: number;
  dateStrBn: string;
  dayShortBn: string;
  hijriShortBn: string;
  hijriDay: number;
  hijriMonth: number;
  isRamadan: boolean;
  isAyyamAlBidh: boolean; // 13, 14, 15 Hijri
  isSunnahWeekDay: boolean; // Monday (1) or Thursday (4)
  sehriEnd: string;
  fajr: string;
  sunrise: string;
  iftar: string;
  durationBn: string;
  isToday: boolean;
}

/**
 * Generates year-round perpetual month-by-month Sehri & Iftar timetable for any Bangladesh district
 */
export function getPerpetualFastingCalendar(
  district: DistrictInfo,
  year: number,
  monthIndex: number // 0-indexed
): PerpetualFastingDay[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const today = new Date();
  const isCurrentYearMonth = today.getFullYear() === year && today.getMonth() === monthIndex;
  const todayDate = today.getDate();

  const days: PerpetualFastingDay[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, monthIndex, d, 12, 0, 0);
    const timings = calculateLocalPrayerTimes(district, dateObj);
    const hijri = getHijriDate(dateObj);
    const dayStr = d < 10 ? `0${d}` : `${d}`;
    const dateStrBn = `${toBengaliNumber(dayStr)} ${BENGALI_MONTHS[monthIndex]}`;
    const dow = dateObj.getDay();
    const dayShortBn = BENGALI_DAYS_SHORT[dow];

    const diffMs = Math.max(0, timings.raw.maghrib.getTime() - timings.raw.sehriEnd.getTime());
    const totalMins = Math.round(diffMs / 60000);
    const durH = Math.floor(totalMins / 60);
    const durM = totalMins % 60;
    const durationBn = `${toBengaliNumber(durH)} ঘঃ ${toBengaliNumber(durM)} মিঃ`;

    days.push({
      dayNumber: d,
      dateStrBn,
      dayShortBn,
      hijriShortBn: hijri.shortBn,
      hijriDay: hijri.day,
      hijriMonth: hijri.month,
      isRamadan: hijri.isRamadan,
      isAyyamAlBidh: hijri.day >= 13 && hijri.day <= 15,
      isSunnahWeekDay: dow === 1 || dow === 4,
      sehriEnd: timings.sehriEnd,
      fajr: timings.fajr,
      sunrise: timings.sunrise,
      iftar: timings.maghrib,
      durationBn,
      isToday: isCurrentYearMonth && d === todayDate
    });
  }

  return days;
}

export interface ActiveFastingCardData {
  phase: 'sehri' | 'fasting' | 'after_iftar';
  targetType: 'sehri' | 'iftar';
  phaseTitleBn: string;
  phaseSubtitleBn: string;
  countdownTimeBn: string;
  countdownLabelBn: string;
  progressPercent: number;
  remainingMs: number;
  minsLeft: number;
  isLastTenMinutes: boolean;
  isExactMoment: boolean;
  alertCheckpointKey: string | null;
  sehriEndBn: string;
  fajrBn: string;
  sunriseBn: string;
  iftarBn: string;
  fastDurationBn: string;
  hijriFormattedBn: string;
  ramadanStatusBn: string;
  isRamadanNow: boolean;
}

/**
 * Live countdown and daily Sehri/Iftar dashboard metrics for selected district
 */
export function getActiveFastingCardData(
  timings: PrayerTimings,
  now: Date = new Date()
): ActiveFastingCardData {
  const nowMs = now.getTime();
  const sehriMs = timings.raw.sehriEnd.getTime();
  const fajrMs = timings.raw.fajr.getTime();
  const iftarMs = timings.raw.maghrib.getTime();
  const todayStr = formatLocalYMD(now);

  const tomorrowSehri = new Date(timings.raw.sehriEnd);
  tomorrowSehri.setDate(tomorrowSehri.getDate() + 1);
  const tomorrowSehriMs = tomorrowSehri.getTime();

  const yesterdayIftar = new Date(timings.raw.maghrib);
  yesterdayIftar.setDate(yesterdayIftar.getDate() - 1);
  const yesterdayIftarMs = yesterdayIftar.getTime();

  const hijri = getHijriDate(now);
  const daysToRamadan = getDaysUntilNextRamadan(now);

  const durMins = Math.max(0, Math.round((iftarMs - sehriMs) / 60000));
  const durH = Math.floor(durMins / 60);
  const durM = durMins % 60;
  const fastDurationBn = `${toBengaliNumber(durH)} ঘণ্টা ${toBengaliNumber(durM)} মিনিট`;

  const TWO_MIN_MS = 2 * 60 * 1000;
  const TEN_MIN_MS = 10 * 60 * 1000;

  let phase: ActiveFastingCardData['phase'] = 'fasting';
  let targetType: ActiveFastingCardData['targetType'] = 'iftar';
  let phaseTitleBn = 'রোজার সময় চলছে';
  let phaseSubtitleBn = `সাহরী শেষ: ${timings.sehriEnd} · ইফতার: ${timings.maghrib}`;
  let remainingMs = 0;
  let countdownLabelBn = 'ইফতার হতে বাকি';
  let progressPercent = 50;
  let isExactMoment = false;
  let alertCheckpointKey: string | null = null;

  if (nowMs >= sehriMs && nowMs <= sehriMs + TWO_MIN_MS) {
    phase = 'fasting';
    targetType = 'sehri';
    isExactMoment = true;
    remainingMs = 0;
    phaseTitleBn = 'সেহরির সময় শেষ হয়েছে!';
    phaseSubtitleBn = `ফজর শুরু: ${timings.fajr} · রোজার নিয়ত সম্পন্ন করুন`;
    countdownLabelBn = 'এখনই ফজরের ওয়াক্ত আসন্ন';
    progressPercent = 100;
    alertCheckpointKey = `sehri_now_${todayStr}`;
  } else if (nowMs >= iftarMs && nowMs <= iftarMs + TWO_MIN_MS) {
    phase = 'after_iftar';
    targetType = 'iftar';
    isExactMoment = true;
    remainingMs = 0;
    phaseTitleBn = 'ইফতারের সময় হয়েছে!';
    phaseSubtitleBn = `আজকের ইফতার: ${timings.maghrib} · মাগরিব শুরু`;
    countdownLabelBn = 'বিসমিল্লাহ বলে ইফতার করুন';
    progressPercent = 100;
    alertCheckpointKey = `iftar_now_${todayStr}`;
  } else if (nowMs < sehriMs) {
    phase = 'sehri';
    targetType = 'sehri';
    remainingMs = Math.max(0, sehriMs - nowMs);
    const isLast10 = remainingMs <= TEN_MIN_MS;
    phaseTitleBn = isLast10 ? 'সেহরির শেষ ১০ মিনিটের কাউন্টডাউন!' : 'সাহরীর সময় চলছে';
    phaseSubtitleBn = `ফজর শুরু: ${timings.fajr} · আজকের ইফতার: ${timings.maghrib}`;
    countdownLabelBn = isLast10 ? 'দ্রুত সেহরি সম্পন্ন করুন' : 'সাহরী শেষ হতে বাকি';
    progressPercent = Math.min(100, Math.max(4, ((nowMs - yesterdayIftarMs) / Math.max(1, sehriMs - yesterdayIftarMs)) * 100));
  } else if (nowMs >= sehriMs && nowMs < iftarMs) {
    phase = 'fasting';
    targetType = 'iftar';
    remainingMs = Math.max(0, iftarMs - nowMs);
    const isLast10 = remainingMs <= TEN_MIN_MS;
    phaseTitleBn = isLast10
      ? 'ইফতারের শেষ ১০ মিনিটের কাউন্টডাউন!'
      : nowMs < fajrMs
        ? 'সতর্কতা বিরতি · ফজর আসন্ন'
        : 'রোজার সময় চলছে';
    phaseSubtitleBn = `আজকের সাহরী: ${timings.sehriEnd} · ইফতার: ${timings.maghrib}`;
    countdownLabelBn = isLast10 ? 'ইফতার সামনে নিয়ে দোয়া করুন' : 'ইফতার হতে বাকি';
    progressPercent = Math.min(100, Math.max(4, ((nowMs - sehriMs) / Math.max(1, iftarMs - sehriMs)) * 100));
  } else {
    phase = 'after_iftar';
    targetType = 'sehri';
    remainingMs = Math.max(0, tomorrowSehriMs - nowMs);
    const isLast10 = remainingMs <= TEN_MIN_MS;
    phaseTitleBn = isLast10 ? 'আগামী সেহরির শেষ ১০ মিনিট!' : 'ইফতার সম্পন্ন হয়েছে';
    phaseSubtitleBn = `আজকের ইফতার: ${timings.maghrib} · পরবর্তী সাহরী প্রস্তুতি`;
    countdownLabelBn = isLast10 ? 'দ্রুত সেহরি সম্পন্ন করুন' : 'আগামী সাহরী শেষ হতে বাকি';
    progressPercent = Math.min(100, Math.max(4, ((nowMs - iftarMs) / Math.max(1, tomorrowSehriMs - iftarMs)) * 100));
  }

  const diffSec = remainingMs / 1000;
  const minsLeft = Math.max(0, Math.ceil(remainingMs / 60000));
  const isLastTenMinutes = !isExactMoment && remainingMs > 0 && remainingMs <= TEN_MIN_MS;

  if (!alertCheckpointKey && isLastTenMinutes) {
    const keyDate = phase === 'after_iftar' ? formatLocalYMD(tomorrowSehri) : todayStr;
    if (minsLeft <= 1) {
      alertCheckpointKey = `${targetType}_1m_${keyDate}`;
    } else if (minsLeft <= 5) {
      alertCheckpointKey = `${targetType}_5m_${keyDate}`;
    } else if (minsLeft <= 10) {
      alertCheckpointKey = `${targetType}_10m_${keyDate}`;
    }
  }

  const ramadanStatusBn = hijri.isRamadan
    ? `পবিত্র রমজান মাস · ${hijri.dayBn}তম রোজা`
    : `আসন্ন পবিত্র রমজান হতে প্রায় ${toBengaliNumber(daysToRamadan)} দিন বাকি`;

  return {
    phase,
    targetType,
    phaseTitleBn,
    phaseSubtitleBn,
    countdownTimeBn: isExactMoment ? '০০:০০:০০' : formatCountdownHMSBn(diffSec),
    countdownLabelBn,
    progressPercent,
    remainingMs,
    minsLeft,
    isLastTenMinutes,
    isExactMoment,
    alertCheckpointKey,
    sehriEndBn: timings.sehriEnd,
    fajrBn: timings.fajr,
    sunriseBn: timings.sunrise,
    iftarBn: timings.maghrib,
    fastDurationBn,
    hijriFormattedBn: hijri.formattedBn,
    ramadanStatusBn,
    isRamadanNow: hijri.isRamadan
  };
}



