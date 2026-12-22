/* Service Worker for Firebase Cloud Messaging, Live Sehri/Iftar Android Bar & Closed-App Alerts */
const SW_STATE_CACHE = 'pcn_fcm_state_v1';
const SW_STATE_KEY = '/__pcn_sw_state__.json';
const LIVE_BAR_TAG = 'pcn-sehri-iftar-live-bar';
const OFFLINE_SHELL_CACHE = 'pcn_offline_shell_v2';
const OFFLINE_FONTS_CACHE = 'pcn_offline_fonts_v1';
const CORE_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/bill-manager-logo.jpg',
  '/version.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_SHELL_CACHE)
      .then((cache) =>
        Promise.all(
          CORE_SHELL_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
          )
        )
      )
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith('pcn_offline_shell_') && k !== OFFLINE_SHELL_CACHE) ||
                (k.startsWith('pcn_offline_fonts_') && k !== OFFLINE_FONTS_CACHE)
            )
            .map((k) => caches.delete(k).catch(() => {}))
        );
      } catch {}
      await self.clients.claim();
    })()
  );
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
  return {
    shownIds: [],
    scheduledCards: [],
    fastingTargets: null,
    lastRecentCheckMs: 0,
    apiOrigin: '',
  };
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
  if (arr.length > 200) arr.splice(0, arr.length - 200);
  return arr;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnNum(val) {
  return String(val).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] || d);
}

function formatRemainingBn(diffMs) {
  const totalSec = Math.max(0, Math.ceil(diffMs / 1000));
  if (totalSec <= 0) return 'এখনই সময়';
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${toBnNum(h)} ঘণ্টা ${toBnNum(m)} মি.`;
  if (m >= 10) return `${toBnNum(m)} মিনিট`;
  if (m > 0) return `${toBnNum(m)} মি. ${toBnNum(String(s).padStart(2, '0'))} সে.`;
  return `${toBnNum(s)} সেকেন্ড`;
}

async function updateLiveFastingBarFromPayload(payload) {
  if (!payload || !payload.title) return;
  const isUrgent = Boolean(payload.isUrgent || payload.isExactMoment);
  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: LIVE_BAR_TAG,
    renotify: isUrgent,
    silent: !isUrgent,
    requireInteraction: isUrgent,
    ...(isUrgent ? { vibrate: payload.isExactMoment ? [260, 120, 260, 120, 420] : [180, 90, 180] } : {}),
    actions: [
      { action: 'open_fasting', title: 'সময়সূচী দেখুন' },
      ...(isUrgent ? [] : [{ action: 'dismiss_bar', title: 'বন্ধ করুন' }]),
    ],
    data: {
      url: '/#sehri-iftar',
      isFastingAlert: 'true',
      liveBar: 'true',
    },
  };
  try {
    await self.registration.showNotification(payload.title, options);
  } catch {
    try {
      const { actions: _a, vibrate: _v, ...minimal } = options;
      await self.registration.showNotification(payload.title, minimal);
    } catch {}
  }
}

async function cancelLiveFastingBar() {
  try {
    const existing = await self.registration.getNotifications({ tag: LIVE_BAR_TAG });
    for (const n of existing) {
      n.close();
    }
  } catch {}
}

async function tryUpdateBarFromStoredTargets(st, nowMs) {
  const t = st && st.fastingTargets;
  if (!t || !t.liveBarEnabled || !t.sehriEndMs || !t.iftarMs) return false;
  const TWO_MIN_MS = 2 * 60 * 1000;
  const TEN_MIN_MS = 10 * 60 * 1000;
  const city = t.districtBn || 'ঢাকা';
  let title = '';
  let body = '';
  let isUrgent = false;
  let isExactMoment = false;

  if (nowMs >= t.sehriEndMs && nowMs <= t.sehriEndMs + TWO_MIN_MS) {
    title = `⏰ সেহরির সময় শেষ হয়েছে! (${t.sehriEndBn || ''}) — ${city}`;
    body = `ফজর শুরু: ${t.fajrBn || ''} · আজকের ইফতার: ${t.iftarBn || ''}`;
    isUrgent = true;
    isExactMoment = true;
  } else if (nowMs >= t.iftarMs && nowMs <= t.iftarMs + TWO_MIN_MS) {
    title = `🌅 ইফতারের সময় হয়েছে! (${t.iftarBn || ''}) — ${city}`;
    body = `দোয়া: আল্লাহুম্মা লাকা সুমতু ওয়া আলা রিযকিকা আফতারতু`;
    isUrgent = true;
    isExactMoment = true;
  } else if (nowMs < t.sehriEndMs) {
    const rem = t.sehriEndMs - nowMs;
    const isLast10 = rem <= TEN_MIN_MS;
    title = isLast10
      ? `🚨 সেহরির শেষ ${formatRemainingBn(rem)} বাকি! — ${city}`
      : `🌙 সেহরি শেষ হতে ${formatRemainingBn(rem)} বাকি — ${city}`;
    body = `সেহরি শেষ: ${t.sehriEndBn || ''} · ফজর: ${t.fajrBn || ''} · ইফতার: ${t.iftarBn || ''}`;
    isUrgent = isLast10 && Math.ceil(rem / 60000) <= 10;
  } else if (nowMs < t.iftarMs) {
    const rem = t.iftarMs - nowMs;
    const isLast10 = rem <= TEN_MIN_MS;
    title = isLast10
      ? `🚨 ইফতারের শেষ ${formatRemainingBn(rem)} বাকি! — ${city}`
      : `🌅 ইফতার হতে ${formatRemainingBn(rem)} বাকি — ${city}`;
    body = `আজকের ইফতার: ${t.iftarBn || ''} · সেহরি শেষ ছিল: ${t.sehriEndBn || ''}`;
    isUrgent = isLast10 && Math.ceil(rem / 60000) <= 10;
  } else if (t.tomorrowSehriEndMs && nowMs < t.tomorrowSehriEndMs) {
    const rem = t.tomorrowSehriEndMs - nowMs;
    title = `🌙 আগামী সেহরি হতে ${formatRemainingBn(rem)} বাকি — ${city}`;
    body = `ইফতার সম্পন্ন (${t.iftarBn || ''}) · আগামী সেহরি শেষ: ${t.sehriEndBn || ''}`;
  } else {
    return false;
  }

  await updateLiveFastingBarFromPayload({ title, body, isUrgent, isExactMoment });
  return true;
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
          fastingTargets: msg.fastingTargets ? msg.fastingTargets : prev.fastingTargets,
          scheduledCards: Array.isArray(msg.scheduledCards)
            ? msg.scheduledCards
            : prev.scheduledCards || [],
        };
        await writeSwState(next);

        // Support Notification Triggers API (TimestampTrigger) when available on Chromium/Android
        try {
          if (typeof self.TimestampTrigger === 'function' && Array.isArray(next.scheduledCards)) {
            const nowMs = Date.now();
            for (const card of next.scheduledCards) {
              if (!card || !card.id) continue;
              const triggerAt = Number(card.triggerAtMs || 0);
              if (triggerAt > nowMs + 5000 && triggerAt <= nowMs + 36 * 3600 * 1000) {
                await self.registration.showNotification(card.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক', {
                  body: card.body || 'সময়সূচী অ্যালার্ট',
                  icon: '/icon-192.png',
                  badge: '/icon-192.png',
                  tag: card.id,
                  renotify: true,
                  requireInteraction: Boolean(card.urgent),
                  vibrate: card.urgent ? [260, 120, 260, 120, 420] : [180, 90, 180],
                  showTrigger: new self.TimestampTrigger(triggerAt),
                  data: { url: card.link || '/#sehri-iftar', isFastingAlert: 'true' },
                });
              }
            }
          }
        } catch {}
      })()
    );
  } else if (msg && msg.type === 'PCN_SYNC_LIVE_FASTING_BAR') {
    event.waitUntil(
      (async () => {
        if (msg.fastingTargets) {
          const prev = await readSwState();
          await writeSwState({ ...prev, fastingTargets: msg.fastingTargets });
        }
        await updateLiveFastingBarFromPayload(msg.payload);
      })()
    );
  } else if (msg && msg.type === 'PCN_CANCEL_LIVE_FASTING_BAR') {
    event.waitUntil(
      (async () => {
        const prev = await readSwState();
        if (prev.fastingTargets) {
          await writeSwState({
            ...prev,
            fastingTargets: { ...prev.fastingTargets, liveBarEnabled: false },
          });
        }
        await cancelLiveFastingBar();
      })()
    );
  } else if (msg && msg.type === 'PCN_WARM_OFFLINE_CACHE' && Array.isArray(msg.urls)) {
    event.waitUntil(warmOfflineUrls(msg.urls));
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
  const isUrgent = data.isUrgent === 'true' || data.slotType === 'sehri_time' || data.slotType === 'iftar_time';
  const targetUrl =
    data.link ||
    (payload.fcmOptions && payload.fcmOptions.link) ||
    (isFasting ? '/#sehri-iftar' : '/#notifications');
  const tag =
    data.notificationId ||
    data.popupId ||
    data.ticketId ||
    (isFasting ? data.eventKey || 'protyasha-fasting-alert' : 'protyasha-fcm-notif');

  const options = {
    body,
    icon: notif.icon || '/icon-192.png',
    badge: notif.badge || '/icon-192.png',
    ...(image ? { image } : {}),
    tag,
    renotify: true,
    requireInteraction: isUrgent,
    vibrate: isUrgent ? [280, 120, 280, 120, 420] : [180, 90, 180],
    actions: [{ action: 'open', title: isFasting ? 'সময়সূচী দেখুন' : 'বিস্তারিত দেখুন' }],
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
      if (isFasting && st.fastingTargets && st.fastingTargets.liveBarEnabled) {
        await tryUpdateBarFromStoredTargets(st, Date.now());
      }
    })()
  );
});

async function runBackgroundScheduleAndFeedCheck() {
  const st = await readSwState();
  const nowMs = Date.now();
  const shown = new Set(Array.isArray(st.shownIds) ? st.shownIds : []);
  let changed = false;

  // 1. Fire any due pre-synced scheduled Sehri/Iftar cards ONLY within their valid window
  // (prevents a missed night alert from firing in the morning when the phone wakes up)
  const cards = Array.isArray(st.scheduledCards) ? st.scheduledCards : [];
  for (const card of cards) {
    if (!card || !card.id || shown.has(card.id)) continue;
    const triggerAt = Number(card.triggerAtMs || 0);
    const maxLateMs = card.urgent ? 15 * 60 * 1000 : 45 * 60 * 1000;
    if (triggerAt > 0 && triggerAt <= nowMs && nowMs - triggerAt <= maxLateMs) {
      const isUrgent = Boolean(card.urgent);
      await self.registration.showNotification(card.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক', {
        body: card.body || 'নতুন সময়সূচী বার্তা',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        ...(card.imageUrl ? { image: card.imageUrl } : {}),
        tag: card.id,
        renotify: true,
        requireInteraction: isUrgent,
        vibrate: isUrgent ? [260, 120, 260, 120, 420] : [180, 90, 180],
        actions: [{ action: 'open', title: 'সময়সূচী দেখুন' }],
        data: { url: card.link || '/#sehri-iftar', isFastingAlert: 'true' },
      });
      st.shownIds = rememberIdInList(st.shownIds, card.id);
      shown.add(card.id);
      changed = true;
    }
  }

  // 2. Keep Android Notification Bar live countdown refreshed in background
  if (st.fastingTargets && st.fastingTargets.liveBarEnabled) {
    await tryUpdateBarFromStoredTargets(st, nowMs);
  }

  // 3. Poll recent server broadcasts (strictly skipping stale night/expired alerts)
  try {
    const origin = st.apiOrigin || self.location.origin;
    const since = Number(st.lastRecentCheckMs || nowMs - 2 * 3600 * 1000);
    const districtParam = st.districtEn ? `&districtEn=${encodeURIComponent(st.districtEn)}` : '';
    const res = await fetch(`${origin}/api/fcm/recent?since=${encodeURIComponent(since)}${districtParam}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json();
      const items = Array.isArray(json?.items) ? json.items : [];
      for (const item of items.slice(0, 3)) {
        const id = item.id || item.tag;
        if (!id || shown.has(id)) continue;
        const itemTs = Number(item.timestamp || 0);
        const isWeather = String(id).startsWith('weather-');
        const isFasting = String(id).startsWith('fasting_') || String(id).startsWith('prayer_');
        if (itemTs > 0) {
          const ageMs = nowMs - itemTs;
          if (isFasting && ageMs > 45 * 60 * 1000) continue;
          if (isWeather && ageMs > 2 * 60 * 60 * 1000) continue;
          if (ageMs > 6 * 60 * 60 * 1000) continue;
        }
        await self.registration.showNotification(item.title || 'প্রত্যাশা ক্যাবল নেটওয়ার্ক', {
          body: item.body || 'নতুন বার্তা এসেছে',
          icon: '/icon-192.png',
          badge: '/icon-192.png',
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
  if (event.action === 'dismiss_bar') {
    event.notification.close();
    return;
  }
  event.notification.close();
  const notifData = (event.notification && event.notification.data) || {};
  const targetUrl =
    event.action === 'open_fasting'
      ? '/#sehri-iftar'
      : notifData.url ||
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

const BYPASS_HOST_PATTERNS = [
  'firestore.googleapis.com',
  'firebaseio.com',
  'firebasestorage.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'accounts.google.com',
  'sheets.googleapis.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
  'fcm.googleapis.com',
  'fcmregistrations.googleapis.com',
  'open-meteo.com',
  'aladhan.com',
  'ipwho.is',
  'ipapi.co',
];

function shouldBypassOfflineCache(url) {
  if (!url) return true;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return true;
  const host = url.hostname.toLowerCase();
  for (const pat of BYPASS_HOST_PATTERNS) {
    if (host === pat || host.endsWith('.' + pat)) return true;
  }
  const path = url.pathname;
  if (url.origin === self.location.origin) {
    if (path.startsWith('/api/') || path.startsWith('/__') || path.includes('firebase-messaging-sw.js')) {
      return true;
    }
    if (url.searchParams.has('ping') || url.searchParams.has('cb') || url.searchParams.has('ts')) {
      return true;
    }
  }
  return false;
}

function isGoogleFontUrl(url) {
  const host = url.hostname.toLowerCase();
  return host === 'fonts.googleapis.com' || host === 'fonts.gstatic.com';
}

function isCacheableStaticPath(pathname) {
  return (
    pathname === '/manifest.json' ||
    pathname === '/icon-192.png' ||
    pathname === '/icon-512.png' ||
    pathname === '/icon-maskable-512.png' ||
    pathname === '/apple-touch-icon.png' ||
    pathname === '/bill-manager-logo.jpg' ||
    pathname === '/favicon.ico' ||
    pathname.startsWith('/assets/') ||
    /\.(js|mjs|css|png|jpg|jpeg|webp|svg|ico|woff2|woff)$/i.test(pathname)
  );
}

async function warmOfflineUrls(urls) {
  if (!Array.isArray(urls) || !urls.length) return;
  try {
    const shellCache = await caches.open(OFFLINE_SHELL_CACHE);
    const fontsCache = await caches.open(OFFLINE_FONTS_CACHE);
    const limited = urls.slice(0, 80);
    await Promise.all(
      limited.map(async (rawUrl) => {
        try {
          const parsed = new URL(String(rawUrl), self.location.origin);
          if (shouldBypassOfflineCache(parsed)) return;
          const isFont = isGoogleFontUrl(parsed);
          if (!isFont && parsed.origin !== self.location.origin) return;
          const cache = isFont ? fontsCache : shellCache;
          const existing = await cache.match(parsed.href);
          if (existing) return;
          const res = await fetch(parsed.href, isFont ? { mode: 'cors' } : { cache: 'default' });
          if (res && (res.ok || res.type === 'opaque')) {
            await cache.put(parsed.href, res.clone());
          }
        } catch {}
      })
    );
  } catch {}
}

function buildMinimalOfflineHtml() {
  return new Response(
    '<!doctype html><html lang="bn"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>প্রত্যাশা ক্যাবল নেটওয়ার্ক — অফলাইন</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:sans-serif;background:#0f172a;color:#f8fafc;padding:20px;text-align:center}button{margin-top:16px;padding:12px 24px;border:none;border-radius:12px;background:#e52e2e;color:#fff;font-weight:700;font-size:15px;cursor:pointer}</style></head><body><div><h2>নেটওয়ার্ক সংযোগ নেই</h2><p>ইন্টারনেট চালু হলেই অ্যাপ স্বয়ংক্রিয়ভাবে অনলাইন হয়ে যাবে।</p><button onclick="location.reload()">পুনরায় চেষ্টা করুন</button></div></body></html>',
    {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (shouldBypassOfflineCache(url)) return;

  // 1. HTML Navigation requests: Network-First -> fallback to cached app shell
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(OFFLINE_SHELL_CACHE);
        try {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;
          const netRes = await fetch(req, controller ? { signal: controller.signal } : undefined);
          if (timeoutId) clearTimeout(timeoutId);
          if (netRes && netRes.ok && (netRes.headers.get('content-type') || '').includes('text/html')) {
            cache.put('/index.html', netRes.clone()).catch(() => {});
            cache.put('/', netRes.clone()).catch(() => {});
          }
          return netRes;
        } catch {
          const cached =
            (await cache.match(req, { ignoreSearch: true })) ||
            (await cache.match('/index.html')) ||
            (await cache.match('/'));
          return cached || buildMinimalOfflineHtml();
        }
      })()
    );
    return;
  }

  // 2. Google Fonts: Cache-First so Bengali typography stays crisp offline
  if (isGoogleFontUrl(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(OFFLINE_FONTS_CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const netRes = await fetch(req);
          if (netRes && (netRes.ok || netRes.type === 'opaque')) {
            cache.put(req, netRes.clone()).catch(() => {});
          }
          return netRes;
        } catch {
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // 3. Same-origin static assets (JS/CSS/images/icons/manifest): Stale-While-Revalidate
  if (url.origin === self.location.origin && isCacheableStaticPath(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(OFFLINE_SHELL_CACHE);
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((netRes) => {
            if (netRes && netRes.ok) {
              cache.put(req, netRes.clone()).catch(() => {});
            }
            return netRes;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const netRes = await networkPromise;
        return netRes || Response.error();
      })()
    );
    return;
  }

  // 4. Plain version.json (no ping/cb query): Network-First with cache fallback
  if (url.origin === self.location.origin && url.pathname === '/version.json') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(OFFLINE_SHELL_CACHE);
        try {
          const netRes = await fetch(req);
          if (netRes && netRes.ok) {
            cache.put('/version.json', netRes.clone()).catch(() => {});
          }
          return netRes;
        } catch {
          return (await cache.match('/version.json')) || Response.error();
        }
      })()
    );
  }
});

