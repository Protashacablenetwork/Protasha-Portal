import { getMessagingServiceWorker } from './fcmClient';

const MAX_WARM_URLS = 80;
let warmInFlight = false;
let lastWarmAtMs = 0;

function collectAppStaticUrls(): string[] {
  if (typeof window === 'undefined') return [];
  const origin = window.location.origin;
  const urls = new Set<string>([
    '/',
    '/index.html',
    '/manifest.json',
    '/icon-192.png',
    '/icon-512.png',
    '/apple-touch-icon.png',
    '/bill-manager-logo.jpg',
  ]);

  const addIfEligible = (raw: string | null | undefined) => {
    if (!raw || urls.size >= MAX_WARM_URLS) return;
    try {
      const parsed = new URL(raw, origin);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
      const isSameOrigin = parsed.origin === origin;
      const isGoogleFont =
        parsed.hostname === 'fonts.googleapis.com' || parsed.hostname === 'fonts.gstatic.com';
      if (!isSameOrigin && !isGoogleFont) return;
      if (isSameOrigin) {
        const p = parsed.pathname;
        if (p.startsWith('/api/') || p.startsWith('/__') || p.includes('firebase-messaging-sw.js')) {
          return;
        }
        if (
          p.includes('/version.json') ||
          parsed.searchParams.has('ping') ||
          parsed.searchParams.has('cb')
        ) {
          return;
        }
        const isStatic =
          p === '/' ||
          p.endsWith('.html') ||
          p.endsWith('.js') ||
          p.endsWith('.mjs') ||
          p.endsWith('.css') ||
          p.endsWith('.json') ||
          p.endsWith('.png') ||
          p.endsWith('.jpg') ||
          p.endsWith('.jpeg') ||
          p.endsWith('.webp') ||
          p.endsWith('.svg') ||
          p.endsWith('.ico') ||
          p.endsWith('.woff2') ||
          p.endsWith('.woff');
        if (!isStatic) return;
      }
      urls.add(parsed.href);
    } catch {}
  };

  try {
    document
      .querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="modulepreload"][href], link[rel="icon"][href], link[rel="apple-touch-icon"][href]')
      .forEach((el) => {
        const attr = el.getAttribute('src') || el.getAttribute('href');
        addIfEligible(attr);
      });
  } catch {}

  try {
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      for (const entry of entries) {
        if (urls.size >= MAX_WARM_URLS) break;
        if (
          entry.initiatorType === 'script' ||
          entry.initiatorType === 'link' ||
          entry.initiatorType === 'css' ||
          entry.initiatorType === 'img'
        ) {
          addIfEligible(entry.name);
        }
      }
    }
  } catch {}

  return Array.from(urls);
}

/**
 * Registers the existing Service Worker and warms its offline shell cache with
 * the active JS/CSS/font/image bundles so reloads work smoothly offline.
 */
export async function warmOfflineAppShell(force = false): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  if (!force && (warmInFlight || now - lastWarmAtMs < 60_000)) return;
  warmInFlight = true;
  lastWarmAtMs = now;
  try {
    const reg = await getMessagingServiceWorker();
    const sw = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
    if (sw) {
      const urls = collectAppStaticUrls();
      if (urls.length > 0) {
        sw.postMessage({ type: 'PCN_WARM_OFFLINE_CACHE', urls });
      }
    }
  } catch {
  } finally {
    warmInFlight = false;
  }
}

/**
 * Performs a real lightweight network reachability check against a static endpoint
 * that the Service Worker strictly bypasses (due to the ?ping= query param).
 * Should ONLY be called when offline or explicitly retrying — never on a timer while online.
 */
export async function probeRealInternetConnectivity(timeoutMs = 3500): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`./version.json?ping=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
    });
    return res.ok || res.status === 304 || (res.status >= 200 && res.status < 500);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
