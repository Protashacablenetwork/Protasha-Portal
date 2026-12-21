import { getMessaging, getToken, onMessage, isSupported } from 'firebase/messaging';
import { getApps, getApp, initializeApp } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';
import { NotificationItem } from '../types';
import {
  buildCardPayloadFromNotificationItem,
  NotificationCardPayload,
  renderNotificationCardDataUrl,
} from './notificationCardRenderer';

const DEFAULT_WEB_PUSH_VAPID_KEY =
  'BLopj0YWwmlqsRDQJLgHOWHAHxAWqTT9DnlmUHG_C3DBmfDjvAKj0MRjtl1c6zSRtw8osxF95CwEjZ16zJhkTIo';

const FCM_TOKEN_STORAGE_KEY = 'protyasha_fcm_device_token';

export interface FcmDeviceMeta {
  userId?: string;
  role?: string;
  platform?: 'web' | 'android' | 'ios';
  districtBn?: string;
  districtEn?: string;
  lat?: number;
  lon?: number;
  fastingReminderEnabled?: boolean;
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let foregroundListenerBound = false;
let lastMetaRef: FcmDeviceMeta = {};
const recentlyShownBarIds = new Set<string>();

function rememberShownBarId(id?: string): boolean {
  if (!id) return false;
  if (recentlyShownBarIds.has(id)) return true;
  recentlyShownBarIds.add(id);
  if (recentlyShownBarIds.size > 120) {
    const oldest = recentlyShownBarIds.values().next().value;
    if (oldest) recentlyShownBarIds.delete(oldest);
  }
  return false;
}

async function ensureActiveServiceWorker(reg: ServiceWorkerRegistration | null): Promise<ServiceWorkerRegistration | null> {
  if (!reg) return null;
  if (reg.active) return reg;
  try {
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration | null>((resolve) => setTimeout(() => resolve(reg), 2500)),
    ]);
    if (readyReg?.active) return readyReg;
  } catch {}
  return reg;
}

export async function getMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (
    window.location.protocol !== 'https:' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/firebase-messaging-sw.js', { scope: '/' })
      .then(async (reg) => {
        reg.update().catch(() => {});
        try {
          const periodicSync = (reg as unknown as {
            periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
          }).periodicSync;
          if (periodicSync && typeof periodicSync.register === 'function') {
            await periodicSync.register('pcn-background-schedule-check', {
              minInterval: 15 * 60 * 1000,
            });
          }
        } catch {}
        return ensureActiveServiceWorker(reg);
      })
      .catch((err) => {
        console.warn('FCM Service Worker registration failed:', err);
        swRegistrationPromise = null;
        return null;
      });
  }
  const resolved = await swRegistrationPromise;
  return ensureActiveServiceWorker(resolved);
}

export interface SwFastingTargets {
  sehriEndMs: number;
  iftarMs: number;
  tomorrowSehriEndMs: number;
  districtBn: string;
  districtEn: string;
  sehriEndBn: string;
  fajrBn: string;
  iftarBn: string;
  liveBarEnabled: boolean;
}

export async function syncBackgroundWorkerSchedule(payload: {
  districtBn?: string;
  districtEn?: string;
  fastingReminderEnabled?: boolean;
  fastingTargets?: SwFastingTargets;
  scheduledCards?: Array<{
    id: string;
    triggerAtMs: number;
    title: string;
    body: string;
    imageUrl?: string;
    link?: string;
    urgent?: boolean;
  }>;
}): Promise<void> {
  try {
    const reg = await getMessagingServiceWorker();
    const sw = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
    if (sw) {
      sw.postMessage({
        type: 'PCN_SYNC_SCHEDULE',
        apiOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        ...payload,
      });
    }
    // Optional native Android WebView / Capacitor bridge hook
    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (win && typeof win.__PCN_SYNC_NATIVE_FASTING_SCHEDULE__ === 'function') {
      try {
        win.__PCN_SYNC_NATIVE_FASTING_SCHEDULE__(payload);
      } catch {}
    }
  } catch {}
}

export async function syncLiveFastingBarNotification(
  payload: {
    title: string;
    body: string;
    isUrgent?: boolean;
    isExactMoment?: boolean;
    remainingMs?: number;
    targetMs?: number;
    targetType?: 'sehri' | 'iftar';
  },
  fastingTargets?: SwFastingTargets
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  // Native Android bridge (if app runs inside an Android WebView/APK wrapper)
  const win = window as any;
  if (typeof win.__PCN_SYNC_NATIVE_FASTING_BAR__ === 'function') {
    try {
      win.__PCN_SYNC_NATIVE_FASTING_BAR__({ ...payload, fastingTargets });
    } catch {}
  } else if (win.AndroidNotificationBridge && typeof win.AndroidNotificationBridge.updateFastingBar === 'function') {
    try {
      win.AndroidNotificationBridge.updateFastingBar(JSON.stringify({ ...payload, fastingTargets }));
    } catch {}
  }

  if (!('Notification' in window) || Notification.permission !== 'granted') return false;

  try {
    const reg = await getMessagingServiceWorker();
    const sw = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
    if (sw) {
      sw.postMessage({
        type: 'PCN_SYNC_LIVE_FASTING_BAR',
        payload,
        fastingTargets,
      });
      return true;
    }
    if (reg && typeof reg.showNotification === 'function') {
      const isUrgent = Boolean(payload.isUrgent || payload.isExactMoment);
      await reg.showNotification(payload.title, {
        body: payload.body,
        icon: '/bill-manager-logo.jpg',
        badge: '/bill-manager-logo.jpg',
        tag: 'pcn-sehri-iftar-live-bar',
        silent: !isUrgent,
        renotify: isUrgent,
        requireInteraction: isUrgent,
        data: { url: '/#sehri-iftar', isFastingAlert: 'true' },
      } as NotificationOptions);
      return true;
    }
  } catch {}
  return false;
}

export async function cancelLiveFastingBarNotification(): Promise<void> {
  if (typeof window === 'undefined') return;
  const win = window as any;
  if (typeof win.__PCN_CANCEL_NATIVE_FASTING_BAR__ === 'function') {
    try {
      win.__PCN_CANCEL_NATIVE_FASTING_BAR__();
    } catch {}
  }
  try {
    const reg = await getMessagingServiceWorker();
    const sw = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
    if (sw) {
      sw.postMessage({ type: 'PCN_CANCEL_LIVE_FASTING_BAR' });
    }
    if (reg && typeof reg.getNotifications === 'function') {
      const existing = await reg.getNotifications({ tag: 'pcn-sehri-iftar-live-bar' });
      existing.forEach((n) => n.close());
    }
  } catch {}
}

export async function updateRegisteredFcmDistrictMeta(meta: FcmDeviceMeta): Promise<void> {
  lastMetaRef = { ...lastMetaRef, ...meta };
  try {
    const storedToken = localStorage.getItem(FCM_TOKEN_STORAGE_KEY);
    if (storedToken && storedToken.length > 10) {
      await syncTokenWithServer(storedToken, lastMetaRef);
    }
  } catch {}
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

const uploadedMediaUrlCache = new Map<string, string>();

export async function resolveBarImageUrl(rawImage?: string): Promise<string | undefined> {
  const clean = typeof rawImage === 'string' ? rawImage.trim() : '';
  if (!clean) return undefined;
  if (/^(https?:\/\/|\/)/i.test(clean)) return clean;
  if (!/^data:image\//i.test(clean)) return undefined;

  const cached = uploadedMediaUrlCache.get(clean);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch('/api/fcm/upload-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: clean }),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => ({}));
      if (json?.success && typeof json.url === 'string') {
        uploadedMediaUrlCache.set(clean, json.url);
        return json.url;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {}

  return clean;
}

export async function showDeviceBarNotification(
  title: string,
  body: string,
  options?: {
    id?: string;
    link?: string;
    image?: string;
    autoCard?: boolean;
    cardPayload?: NotificationCardPayload;
    requireInteraction?: boolean;
  }
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  if (options?.id && rememberShownBarId(options.id)) return false;

  const cleanTitle = (title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক').slice(0, 140);
  const cleanBody = (body || 'নতুন বার্তা এসেছে').slice(0, 400);
  const tag = options?.id || `pcn-${Date.now()}`;

  let candidateImage = options?.image;
  if (!candidateImage && options?.cardPayload) {
    candidateImage = await renderNotificationCardDataUrl(options.cardPayload).catch(() => undefined);
  }

  const resolvedImage = await resolveBarImageUrl(candidateImage);

  try {
    const swReg = await getMessagingServiceWorker();
    if (swReg && typeof swReg.showNotification === 'function') {
      const notifOptions: NotificationOptions & {
        image?: string;
        vibrate?: number[];
        renotify?: boolean;
        actions?: Array<{ action: string; title: string }>;
      } = {
        body: cleanBody,
        icon: '/bill-manager-logo.jpg',
        badge: '/bill-manager-logo.jpg',
        ...(resolvedImage ? { image: resolvedImage } : {}),
        tag,
        renotify: true,
        requireInteraction: Boolean(options?.requireInteraction),
        vibrate: [180, 90, 180],
        actions: [{ action: 'open', title: 'বিস্তারিত দেখুন' }],
        data: { url: options?.link || '/#notifications' },
      };
      try {
        await swReg.showNotification(cleanTitle, notifOptions);
        return true;
      } catch {
        const { actions: _dropActions, vibrate: _dropVib, ...minimalSwOptions } = notifOptions;
        await swReg.showNotification(cleanTitle, minimalSwOptions);
        return true;
      }
    }
  } catch {}

  try {
    const fallbackOptions: NotificationOptions & { image?: string } = {
      body: cleanBody,
      icon: '/bill-manager-logo.jpg',
      ...(resolvedImage ? { image: resolvedImage } : {}),
      tag,
    };
    const notif = new Notification(cleanTitle, fallbackOptions);
    notif.onclick = () => {
      try {
        window.focus();
        const target = options?.link || '/#notifications';
        window.dispatchEvent(new CustomEvent('pcn-open-url', { detail: { url: target } }));
        if (target.startsWith('/#')) {
          window.location.hash = target.slice(1);
        }
      } catch {}
    };
    return true;
  } catch {
    return false;
  }
}

const WEATHER_SLOT_HOUR_RANGES: Record<string, [number, number]> = {
  late_night: [0, 5],
  morning_dawn: [5, 8],
  mid_morning: [8, 12],
  noon: [12, 15],
  afternoon: [15, 18],
  evening: [18, 21],
  night: [21, 24],
};

function parseLocalYMD(dateStr: string): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === dateStr
    ? dateStr
    : '';
}

export function isNotificationFreshForDeviceBar(item: NotificationItem): boolean {
  const now = new Date();
  const nowMs = now.getTime();
  const id = String(item.id || '');
  const isWeather = Boolean(item.isWeatherAlert || item.type === 'weather' || id.startsWith('weather-'));
  const isFasting = Boolean(
    item.sehriIftarData ||
      item.isFastingAlert ||
      id.startsWith('fasting_') ||
      id.startsWith('bg_sehri_') ||
      id.startsWith('bg_iftar_')
  );
  const isPrayer = Boolean(item.isPrayerAlert || id.startsWith('prayer_'));

  // 1. Check embedded weather slot time window (e.g., never show 'night' / 'late_night' weather in the morning)
  if (isWeather) {
    const slotMatch = id.match(/^weather-slot-(late_night|morning_dawn|mid_morning|noon|afternoon|evening|night)-/);
    if (slotMatch) {
      const slotId = slotMatch[1];
      const range = WEATHER_SLOT_HOUR_RANGES[slotId];
      if (range) {
        const h = now.getHours();
        if (h < range[0] || h >= range[1]) {
          return false;
        }
      }
    }
    // Also reject weather alerts from a previous calendar day
    const dateMatch = id.match(/(\d{4}-\d{2}-\d{2})$/);
    if (dateMatch && !parseLocalYMD(dateMatch[1])) {
      return false;
    }
  }

  // 2. Check timestamp age limits so missed night/old alerts never fire late in the morning
  const ts =
    typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) && item.timestamp > 0
      ? item.timestamp
      : (() => {
          const msMatch = id.match(/(\d{13})/);
          return msMatch ? Number(msMatch[1]) : 0;
        })();

  if (ts > 0) {
    const ageMs = nowMs - ts;
    if (isFasting || isPrayer) {
      if (ageMs > 45 * 60 * 1000) return false;
    } else if (isWeather) {
      if (ageMs > 2 * 60 * 60 * 1000) return false;
    } else if (ageMs > 6 * 60 * 60 * 1000) {
      return false;
    }
  }

  return true;
}

export async function showNotificationItemInDeviceBar(item: NotificationItem): Promise<boolean> {
  if (!isNotificationFreshForDeviceBar(item)) {
    return false;
  }
  const title = item.titleBn || item.titleEn || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক';
  const isFasting = Boolean(
    item.sehriIftarData ||
      item.isFastingAlert ||
      String(item.id || '').startsWith('fasting_')
  );
  const summaryBody = item.sehriIftarData
    ? `সেহরি শেষ: ${item.sehriIftarData.sehriEndBn} · ফজর: ${item.sehriIftarData.fajrBn} · ইফতার: ${item.sehriIftarData.iftarBn}`
    : (item.bodyBn || item.messageBn || item.bodyEn || 'নতুন বার্তা এসেছে').replace(/\n+/g, ' ');
  const cardPayload = isFasting && !item.image ? buildCardPayloadFromNotificationItem(item) : undefined;
  return showDeviceBarNotification(title, summaryBody, {
    id: item.id,
    link: isFasting ? '/#sehri-iftar' : '/#notifications',
    image: item.image,
    autoCard: false,
    cardPayload,
    requireInteraction: item.type === 'alert',
  });
}

export async function syncTokenWithServer(token: string, meta?: FcmDeviceMeta): Promise<boolean> {
  const cleanToken = String(token || '').trim();
  if (cleanToken.length < 10) return false;
  if (meta) {
    lastMetaRef = { ...lastMetaRef, ...meta };
  }
  try {
    try {
      localStorage.setItem(FCM_TOKEN_STORAGE_KEY, cleanToken);
    } catch {}
    const res = await fetch('/api/fcm/register-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: cleanToken,
        userId: lastMetaRef.userId || undefined,
        role: lastMetaRef.role || undefined,
        platform: lastMetaRef.platform || 'web',
        districtBn: lastMetaRef.districtBn || undefined,
        districtEn: lastMetaRef.districtEn || undefined,
        lat: typeof lastMetaRef.lat === 'number' ? lastMetaRef.lat : undefined,
        lon: typeof lastMetaRef.lon === 'number' ? lastMetaRef.lon : undefined,
        fastingReminderEnabled: lastMetaRef.fastingReminderEnabled,
      }),
    });
    const json = await res.json().catch(() => ({}));
    return Boolean(json?.success);
  } catch (e) {
    console.warn('Failed to register FCM token with server:', e);
    return false;
  }
}

export async function registerNativeFcmToken(token: string, meta?: FcmDeviceMeta): Promise<boolean> {
  return syncTokenWithServer(token, { ...meta, platform: meta?.platform || 'android' });
}

if (typeof window !== 'undefined') {
  (window as any).__PCN_REGISTER_NATIVE_FCM_TOKEN__ = (token: string, meta?: FcmDeviceMeta) =>
    registerNativeFcmToken(token, meta);
}

export async function registerFcmDevice(
  meta?: FcmDeviceMeta,
  requestIfDefault = true
): Promise<string | null> {
  if (meta) {
    lastMetaRef = { ...lastMetaRef, ...meta };
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return null;
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default' && requestIfDefault) {
      try {
        permission = await Notification.requestPermission();
      } catch {
        return null;
      }
    }
    if (permission !== 'granted') {
      return null;
    }

    const supported = await isSupported().catch(() => false);
    const swRegistration = await getMessagingServiceWorker();
    if (!supported) {
      return null;
    }

    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    const messaging = getMessaging(app);

    const vapidKey =
      (import.meta as any).env?.VITE_FIREBASE_VAPID_KEY ||
      (firebaseConfig as any).messagingVapidKey ||
      DEFAULT_WEB_PUSH_VAPID_KEY;

    const token = await getToken(messaging, {
      vapidKey,
      ...(swRegistration ? { serviceWorkerRegistration: swRegistration } : {}),
    });

    if (token) {
      await syncTokenWithServer(token, { ...lastMetaRef, platform: lastMetaRef.platform || 'web' });

      if (!foregroundListenerBound) {
        foregroundListenerBound = true;
        onMessage(messaging, (payload) => {
          const title = payload.notification?.title || payload.data?.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক';
          const body = payload.notification?.body || payload.data?.body || 'নতুন বার্তা এসেছে';
          const image = payload.notification?.image || payload.data?.image || payload.data?.imageUrl;
          const notifId = payload.data?.notificationId || payload.data?.popupId || payload.messageId;
          const isFasting = payload.data?.isFastingAlert === 'true';
          const link = payload.data?.link || (isFasting ? '/#sehri-iftar' : '/#notifications');
          void showDeviceBarNotification(title, body, { id: notifId, link, image });
        });
      }

      return token;
    }
  } catch (err) {
    console.warn('FCM client registration notice:', err);
  }
  return null;
}

export async function requestPushPermission(meta?: FcmDeviceMeta): Promise<{
  permission: NotificationPermission | 'unsupported';
  token: string | null;
}> {
  const token = await registerFcmDevice(meta, true);
  return {
    permission: getNotificationPermissionState(),
    token,
  };
}

export async function sendFcmNotification(
  title: string,
  body: string,
  data?: Record<string, any>,
  broadcast = true,
  image?: string,
  cardPayload?: NotificationCardPayload
): Promise<{ success: boolean; sentCount?: number; permissionError?: boolean; imageUrl?: string }> {
  try {
    let resolvedImage: string | undefined =
      (typeof image === 'string' && image.trim()) ||
      (typeof data?.image === 'string' && data.image.trim()) ||
      undefined;

    if (!resolvedImage && cardPayload) {
      resolvedImage = await renderNotificationCardDataUrl(cardPayload).catch(() => undefined);
    }

    const res = await fetch('/api/fcm/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body, image: resolvedImage, data, broadcast }),
    });
    const json = await res.json().catch(() => ({}));
    return {
      success: Boolean(json?.success),
      sentCount: typeof json?.sentCount === 'number' ? json.sentCount : undefined,
      permissionError: Boolean(json?.permissionError),
      imageUrl: typeof json?.imageUrl === 'string' ? json.imageUrl : undefined,
    };
  } catch (err) {
    console.warn('Failed to dispatch FCM notification:', err);
    return { success: false };
  }
}
