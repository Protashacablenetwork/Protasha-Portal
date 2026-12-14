/* Service Worker for Firebase Cloud Messaging & Background Push Notifications */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    try {
      payload = { notification: { title: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক', body: event.data.text() } };
    } catch {
      payload = {};
    }
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক';
  const body = notif.body || data.body || 'নতুন বার্তা এসেছে';
  const image =
    notif.image ||
    data.image ||
    data.imageUrl ||
    (payload.fcmOptions && payload.fcmOptions.image) ||
    undefined;
  const targetUrl = data.link || (payload.fcmOptions && payload.fcmOptions.link) || '/#notifications';
  const tag = data.notificationId || data.popupId || data.ticketId || 'protyasha-fcm-notif';

  const options = {
    body,
    icon: notif.icon || '/favicon.ico',
    badge: notif.badge || '/favicon.ico',
    ...(image ? { image } : {}),
    tag,
    renotify: true,
    vibrate: [180, 90, 180],
    data: {
      url: targetUrl,
      ...data,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/#notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client && typeof client.navigate === 'function') {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
