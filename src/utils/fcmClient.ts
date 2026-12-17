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

export async function syncBackgroundWorkerSchedule(payload: {
  districtBn?: string;
  districtEn?: string;
  fastingReminderEnabled?: boolean;
  scheduledCards?: Array<{
    id: string;
    triggerAtMs: number;
    title: string;
    body: string;
    imageUrl?: string;
    link?: string;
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

export async function showNotificationItemInDeviceBar(item: NotificationItem): Promise<boolean> {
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
