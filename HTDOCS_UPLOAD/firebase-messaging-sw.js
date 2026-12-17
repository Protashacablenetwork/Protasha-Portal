/* Service Worker for Firebase Cloud Messaging & Background Push Notifications */
const SW_STATE_CACHE = 'pcn_fcm_state_v1';
const SW_STATE_KEY = '/__pcn_sw_state__.json';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function readSwState() {
  try {
    const cache = await caches.open(SW_STATE_CACHE);
    const res = await cache.match(SW_STATE_KEY);
    if (res) {
      const json = await res.json();
      if (json && typeof json === 'object') return json;
    }
  } catch {}
  return { shownIds: [], scheduledCards: [], lastRecentCheckMs: 0, apiOrigin: '' };
}

async function writeSwState(state) {
  try {
    const cache = await caches.open(SW_STATE_CACHE);
    const payload = JSON.stringify(state || {});
    await cache.put(
      SW_STATE_KEY,
      new Response(payload, { headers: { 'Content-Type': 'application/json' } })
    );
  } catch {}
}

function rememberIdInList(list, id) {
  const arr = Array.isArray(list) ? list : [];
  if (!id || arr.includes(id)) return arr;
  arr.push(id);
  if (arr.length > 160) arr.splice(0, arr.length - 160);
  return arr;
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg && msg.type === 'PCN_SYNC_SCHEDULE') {
    event.waitUntil(
      (async () => {
        const prev = await readSwState();
        const next = {
          ...prev,
          apiOrigin: msg.apiOrigin || prev.apiOrigin || self.location.origin,
          districtBn: msg.districtBn || prev.districtBn,
          districtEn: msg.districtEn || prev.districtEn,
          fastingReminderEnabled:
            typeof msg.fastingReminderEnabled === 'boolean'
              ? msg.fastingReminderEnabled
              : prev.fastingReminderEnabled,
          scheduledCards: Array.isArray(msg.scheduledCards)
            ? msg.scheduledCards
            : prev.scheduledCards || [],
        };
        await writeSwState(next);
      })()
    );
  }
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
  const isFasting = data.isFastingAlert === 'true';
  const targetUrl = data.link || (payload.fcmOptions && payload.fcmOptions.link) || (isFasting ? '/#sehri-iftar' : '/#notifications');
  const tag = data.notificationId || data.popupId || data.ticketId || 'protyasha-fcm-notif';

  const options = {
    body,
    icon: notif.icon || '/bill-manager-logo.jpg',
    badge: notif.badge || '/bill-manager-logo.jpg',
    ...(image ? { image } : {}),
    tag,
    renotify: true,
    vibrate: [180, 90, 180],
    actions: [{ action: 'open', title: 'বিস্তারিত দেখুন' }],
    data: {
      url: targetUrl,
      ...data,
    },
  };

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      const st = await readSwState();
      st.shownIds = rememberIdInList(st.shownIds, tag);
      st.lastRecentCheckMs = Date.now();
      await writeSwState(st);
    })()
  );
});

async function runBackgroundScheduleAndFeedCheck() {
  const st = await readSwState();
  const nowMs = Date.now();
  const shown = new Set(Array.isArray(st.shownIds) ? st.shownIds : []);
  let changed = false;

  // 1. Fire any due pre-synced scheduled Sehri/Iftar cards when app is closed
  const cards = Array.isArray(st.scheduledCards) ? st.scheduledCards : [];
  for (const card of cards) {
    if (!card || !card.id || shown.has(card.id)) continue;
    const triggerAt = Number(card.triggerAtMs || 0);
    if (triggerAt > 0 && triggerAt <= nowMs && nowMs - triggerAt <= 6 * 3600 * 1000) {
      await self.registration.showNotification(card.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক', {
        body: card.body || 'নতুন সময়সূচী বার্তা',
        icon: '/bill-manager-logo.jpg',
        badge: '/bill-manager-logo.jpg',
        ...(card.imageUrl ? { image: card.imageUrl } : {}),
        tag: card.id,
        renotify: true,
        vibrate: [180, 90, 180],
        actions: [{ action: 'open', title: 'বিস্তারিত দেখুন' }],
        data: { url: card.link || '/#sehri-iftar' },
      });
      st.shownIds = rememberIdInList(st.shownIds, card.id);
      shown.add(card.id);
      changed = true;
    }
  }

  // 2. Poll recent server broadcasts if any missed while offline/closed
  try {
    const origin = st.apiOrigin || self.location.origin;
    const since = Number(st.lastRecentCheckMs || nowMs - 12 * 3600 * 1000);
    const res = await fetch(`${origin}/api/fcm/recent?since=${encodeURIComponent(since)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json();
      const items = Array.isArray(json?.items) ? json.items : [];
      for (const item of items.slice(0, 3)) {
        const id = item.id || item.tag;
        if (!id || shown.has(id)) continue;
        await self.registration.showNotification(item.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক', {
          body: item.body || 'নতুন বার্তা এসেছে',
          icon: '/bill-manager-logo.jpg',
          badge: '/bill-manager-logo.jpg',
          ...(item.imageUrl ? { image: item.imageUrl } : {}),
          tag: id,
          renotify: true,
          vibrate: [180, 90, 180],
          actions: [{ action: 'open', title: 'বিস্তারিত দেখুন' }],
          data: { url: item.link || '/#notifications' },
        });
        st.shownIds = rememberIdInList(st.shownIds, id);
        shown.add(id);
        changed = true;
      }
      st.lastRecentCheckMs = nowMs;
      changed = true;
    }
  } catch {}

  if (changed) {
    await writeSwState(st);
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'pcn-background-schedule-check') {
    event.waitUntil(runBackgroundScheduleAndFeedCheck());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'pcn-background-schedule-check') {
    event.waitUntil(runBackgroundScheduleAndFeedCheck());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = (event.notification && event.notification.data) || {};
  const targetUrl =
    notifData.url ||
    notifData.link ||
    (notifData.isFastingAlert === 'true' ? '/#sehri-iftar' : '/#notifications');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          try {
            client.postMessage({ type: 'PCN_OPEN_URL', url: targetUrl });
          } catch {}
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
