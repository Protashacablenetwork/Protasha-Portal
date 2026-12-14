import { getMessaging, getToken, onMessage, isSupported } from 'firebase/messaging';
import { getApps, getApp, initializeApp } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';

const DEFAULT_WEB_PUSH_VAPID_KEY =
  'BLopj0YWwmlqsRDQJLgHOWHAHxAWqTT9DnlmUHG_C3DBmfDjvAKj0MRjtl1c6zSRtw8osxF95CwEjZ16zJhkTIo';

const FCM_TOKEN_STORAGE_KEY = 'protyasha_fcm_device_token';

export interface FcmDeviceMeta {
  userId?: string;
  role?: string;
  platform?: 'web' | 'android' | 'ios';
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let foregroundListenerBound = false;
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

async function getMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/firebase-messaging-sw.js', { scope: '/' })
      .then((reg) => {
        reg.update().catch(() => {});
        return reg;
      })
      .catch((err) => {
        console.warn('FCM Service Worker registration failed:', err);
        swRegistrationPromise = null;
        return null;
      });
  }
  return swRegistrationPromise;
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

const uploadedMediaUrlCache = new Map<string, string>();

async function resolveBarImageUrl(rawImage?: string): Promise<string | undefined> {
  const clean = typeof rawImage === 'string' ? rawImage.trim() : '';
  if (!clean) return undefined;
  if (/^(https?:\/\/|\/)/i.test(clean)) return clean;
  if (!/^data:image\//i.test(clean)) return undefined;

  const cached = uploadedMediaUrlCache.get(clean);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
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
  options?: { id?: string; link?: string; image?: string }
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  if (options?.id && rememberShownBarId(options.id)) return false;

  const cleanTitle = (title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক').slice(0, 140);
  const cleanBody = (body || 'নতুন বার্তা এসেছে').slice(0, 400);
  const tag = options?.id || `pcn-${Date.now()}`;
  const resolvedImage = await resolveBarImageUrl(options?.image);

  try {
    const swReg = await getMessagingServiceWorker();
    if (swReg && typeof swReg.showNotification === 'function') {
      const notifOptions: NotificationOptions & { image?: string } = {
        body: cleanBody,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        ...(resolvedImage ? { image: resolvedImage } : {}),
        tag,
        data: { url: options?.link || '/#notifications' },
      };
      await swReg.showNotification(cleanTitle, notifOptions);
      return true;
    }
  } catch {}

  try {
    const fallbackOptions: NotificationOptions & { image?: string } = {
      body: cleanBody,
      icon: '/favicon.ico',
      ...(resolvedImage ? { image: resolvedImage } : {}),
      tag,
    };
    const notif = new Notification(cleanTitle, fallbackOptions);
    notif.onclick = () => {
      try {
        window.focus();
        if (options?.link && options.link.startsWith('/#')) {
          window.location.hash = options.link.slice(1);
        }
      } catch {}
    };
    return true;
  } catch {
    return false;
  }
}

export async function syncTokenWithServer(token: string, meta?: FcmDeviceMeta): Promise<boolean> {
  const cleanToken = String(token || '').trim();
  if (cleanToken.length < 10) return false;
  try {
    try {
      localStorage.setItem(FCM_TOKEN_STORAGE_KEY, cleanToken);
    } catch {}
    const res = await fetch('/api/fcm/register-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: cleanToken,
        userId: meta?.userId || undefined,
        role: meta?.role || undefined,
        platform: meta?.platform || 'web',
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
      await syncTokenWithServer(token, { ...meta, platform: meta?.platform || 'web' });

      if (!foregroundListenerBound) {
        foregroundListenerBound = true;
        onMessage(messaging, (payload) => {
          const title = payload.notification?.title || payload.data?.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক';
          const body = payload.notification?.body || payload.data?.body || 'নতুন বার্তা এসেছে';
          const image = payload.notification?.image || payload.data?.image || payload.data?.imageUrl;
          const notifId = payload.data?.notificationId || payload.data?.popupId || payload.messageId;
          const link = payload.data?.link || '/#notifications';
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
  image?: string
): Promise<{ success: boolean; sentCount?: number; permissionError?: boolean; imageUrl?: string }> {
  try {
    const resolvedImage = (typeof image === 'string' && image.trim()) ||
      (typeof data?.image === 'string' && data.image.trim()) ||
      undefined;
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
