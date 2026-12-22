import defaultScenicLandscape from '../assets/images/scenic_river_bridge_landscape_1792226647109.jpg';
import { safeStorage } from './safeStorage';
import { loadFirebase, loadFirestore } from './cloudBridge';

export interface HeroCoverTemplate {
  id: string;
  titleBn: string;
  titleEn: string;
  tagBn: string;
  tagEn: string;
  accentHex: string;
  imageUrl: string; // '' for default built-in scenic banner, or './hero-templates/<name>.jpg'
  previewUrl: string;
  isDefault?: boolean;
}

export interface HeroCoverHistoryItem {
  id: string;
  imageUrl: string;
  label: string;
  sourceType: 'upload' | 'gif' | 'url';
  createdAt: string;
  createdBy?: string;
}

export const HERO_COVER_TEMPLATES: HeroCoverTemplate[] = [
  {
    id: 'default_river_bridge',
    titleBn: 'নদী ও সেতু (ডিফল্ট)',
    titleEn: 'River & Bridge (Default)',
    tagBn: 'মূল দৃশ্য',
    tagEn: 'Original',
    accentHex: '#E52E2E',
    imageUrl: '',
    previewUrl: defaultScenicLandscape,
    isDefault: true
  },
  {
    id: 'fiber_red',
    titleBn: 'ফাইবার রেড ওয়েভ',
    titleEn: 'Fiber Red Wave',
    tagBn: 'ব্র্যান্ড ম্যাচ',
    tagEn: 'Brand Match',
    accentHex: '#E52E2E',
    imageUrl: './hero-templates/fiber-red.jpg',
    previewUrl: './hero-templates/fiber-red.jpg'
  },
  {
    id: 'bd_sunset',
    titleBn: 'সোনালি নদীর গোধূলি',
    titleEn: 'Golden River Sunset',
    tagBn: 'বাংলাদেশ',
    tagEn: 'Scenic BD',
    accentHex: '#D97706',
    imageUrl: './hero-templates/bd-sunset.jpg',
    previewUrl: './hero-templates/bd-sunset.jpg'
  },
  {
    id: 'tea_garden',
    titleBn: 'সবুজ চা বাগান সকাল',
    titleEn: 'Misty Tea Garden',
    tagBn: 'প্রকৃতি',
    tagEn: 'Nature',
    accentHex: '#16A34A',
    imageUrl: './hero-templates/tea-garden.jpg',
    previewUrl: './hero-templates/tea-garden.jpg'
  },
  {
    id: 'night_skyline',
    titleBn: 'ডিজিটাল সিটি নাইট',
    titleEn: 'Digital City Night',
    tagBn: 'টেকনোলজি',
    tagEn: 'Smart City',
    accentHex: '#0284C7',
    imageUrl: './hero-templates/night-skyline.jpg',
    previewUrl: './hero-templates/night-skyline.jpg'
  },
  {
    id: 'emerald_mosque',
    titleBn: 'শান্তির মসজিদ ও চাঁদ',
    titleEn: 'Serene Mosque Twilight',
    tagBn: 'ইসলামিক',
    tagEn: 'Islamic',
    accentHex: '#059669',
    imageUrl: './hero-templates/emerald-mosque.jpg',
    previewUrl: './hero-templates/emerald-mosque.jpg'
  },
  {
    id: 'blue_cloud',
    titleBn: 'অ্যাজুর ক্লাউড নেটওয়ার্ক',
    titleEn: 'Azure Cloud Network',
    tagBn: 'ক্লাউড প্রো',
    tagEn: 'Cloud Pro',
    accentHex: '#2563EB',
    imageUrl: './hero-templates/blue-cloud.jpg',
    previewUrl: './hero-templates/blue-cloud.jpg'
  },
  {
    id: 'royal_gold',
    titleBn: 'ব্ল্যাক ও গোল্ড প্রিমিয়াম',
    titleEn: 'Obsidian & Gold',
    tagBn: 'প্রিমিয়াম',
    tagEn: 'Executive',
    accentHex: '#CA8A04',
    imageUrl: './hero-templates/royal-gold.jpg',
    previewUrl: './hero-templates/royal-gold.jpg'
  },
  {
    id: 'village_morning',
    titleBn: 'গ্রাম বাংলার ভোর',
    titleEn: 'Countryside Morning',
    tagBn: 'শান্ত স্নিগ্ধ',
    tagEn: 'Pastel BD',
    accentHex: '#0D9488',
    imageUrl: './hero-templates/village-morning.jpg',
    previewUrl: './hero-templates/village-morning.jpg'
  }
];

const BUILT_IN_URLS = new Set(
  HERO_COVER_TEMPLATES.map((t) => t.imageUrl.trim()).filter(Boolean)
);

const HISTORY_DOC_PREFIX = 'hero_cover_hist_';
const HISTORY_TYPE = 'hero_cover_history';
const MAX_HISTORY_ITEMS = 15;
const HISTORY_CACHE_KEY = 'protyasha_hero_cover_history_v1';
const HISTORY_IDB_DB = 'protyasha_hero_history_db';
const HISTORY_IDB_STORE = 'items';

export function isBuiltInHeroTemplate(url?: string): boolean {
  const clean = (url || '').trim();
  if (!clean) return true;
  return BUILT_IN_URLS.has(clean);
}

export function detectCoverSourceType(url: string): 'upload' | 'gif' | 'url' {
  const clean = (url || '').trim().toLowerCase();
  if (clean.startsWith('data:image/gif') || /\.gif([?#].*)?$/i.test(clean)) {
    return 'gif';
  }
  if (clean.startsWith('data:')) {
    return 'upload';
  }
  return 'url';
}

function getFingerprint(url: string): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (clean.length <= 220) return clean;
  return `${clean.length}:${clean.slice(0, 96)}:${clean.slice(Math.floor(clean.length / 2), Math.floor(clean.length / 2) + 48)}:${clean.slice(-64)}`;
}

function openHistoryIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(HISTORY_IDB_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HISTORY_IDB_STORE)) {
          db.createObjectStore(HISTORY_IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbHistory(): Promise<HeroCoverHistoryItem[]> {
  const idb = await openHistoryIdb();
  if (!idb) return [];
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(HISTORY_IDB_STORE, 'readonly');
      const store = tx.objectStore(HISTORY_IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as HeroCoverHistoryItem[]) : [];
        rows.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
        resolve(rows);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function writeIdbHistory(items: HeroCoverHistoryItem[]): Promise<void> {
  const idb = await openHistoryIdb();
  if (!idb) return;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(HISTORY_IDB_STORE, 'readwrite');
      const store = tx.objectStore(HISTORY_IDB_STORE);
      store.clear();
      items.slice(0, MAX_HISTORY_ITEMS).forEach((item) => {
        store.put(item);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function writeLocalMetaCache(items: HeroCoverHistoryItem[]): void {
  try {
    // Only keep lightweight URL items in localStorage so quota is never pressured
    const compact = items
      .filter((item) => item.imageUrl && (!item.imageUrl.startsWith('data:') || item.imageUrl.length <= 45000))
      .slice(0, MAX_HISTORY_ITEMS);
    safeStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify(compact));
  } catch {}
}

export function readCachedHeroCoverHistoryMeta(): HeroCoverHistoryItem[] {
  try {
    const raw = safeStorage.getItem(HISTORY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function dedupeAndSort(items: HeroCoverHistoryItem[]): HeroCoverHistoryItem[] {
  const sorted = [...items].sort(
    (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
  );
  const seen = new Set<string>();
  const out: HeroCoverHistoryItem[] = [];
  for (const item of sorted) {
    if (!item || !item.id || !item.imageUrl) continue;
    if (isBuiltInHeroTemplate(item.imageUrl)) continue;
    const fp = getFingerprint(item.imageUrl);
    if (!fp || seen.has(fp)) continue;
    seen.add(fp);
    out.push(item);
    if (out.length >= MAX_HISTORY_ITEMS) break;
  }
  return out;
}

export async function loadHeroCoverHistory(): Promise<HeroCoverHistoryItem[]> {
  const localItems = await readIdbHistory();
  const metaItems = readCachedHeroCoverHistoryMeta();
  let merged = dedupeAndSort([...localItems, ...metaItems]);

  try {
    const [{ db }, { collection, query, where, limit, getDocs }] = await Promise.all([
      loadFirebase(),
      loadFirestore()
    ]);
    const q = query(
      collection(db, 'settings'),
      where('type', '==', HISTORY_TYPE),
      limit(24)
    );
    const snap = await Promise.race([
      getDocs(q),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
    ]);
    if (snap && !snap.empty) {
      const cloudItems: HeroCoverHistoryItem[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d && typeof d.imageUrl === 'string' && d.imageUrl.trim()) {
          cloudItems.push({
            id: String(d.id || docSnap.id),
            imageUrl: d.imageUrl.trim(),
            label: typeof d.label === 'string' ? d.label : '',
            sourceType:
              d.sourceType === 'gif' || d.sourceType === 'url' || d.sourceType === 'upload'
                ? d.sourceType
                : detectCoverSourceType(d.imageUrl),
            createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString(),
            createdBy: typeof d.createdBy === 'string' ? d.createdBy : undefined
          });
        }
      });
      merged = dedupeAndSort([...cloudItems, ...localItems]);
      await writeIdbHistory(merged);
      writeLocalMetaCache(merged);
    }
  } catch (err) {
    console.warn('[HeroCoverHistory] Cloud fetch skipped, using local cache:', err);
  }

  return merged;
}

export async function recordHeroCoverInHistory(params: {
  imageUrl: string;
  label?: string;
  createdBy?: string;
  existingHistory?: HeroCoverHistoryItem[];
}): Promise<HeroCoverHistoryItem[]> {
  const cleanUrl = (params.imageUrl || '').trim();
  if (!cleanUrl || isBuiltInHeroTemplate(cleanUrl)) {
    return params.existingHistory || (await readIdbHistory());
  }

  const currentList = params.existingHistory
    ? [...params.existingHistory]
    : await readIdbHistory();
  const fp = getFingerprint(cleanUrl);
  const existingMatch = currentList.find((it) => getFingerprint(it.imageUrl) === fp);

  const nowIso = new Date().toISOString();
  const entry: HeroCoverHistoryItem = existingMatch
    ? {
        ...existingMatch,
        label: params.label?.trim() || existingMatch.label,
        createdAt: nowIso
      }
    : {
        id: `${HISTORY_DOC_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        imageUrl: cleanUrl,
        label: (params.label || '').trim().slice(0, 80),
        sourceType: detectCoverSourceType(cleanUrl),
        createdAt: nowIso,
        createdBy: String(params.createdBy || 'Admin').slice(0, 64)
      };

  const nextAll = dedupeAndSort([entry, ...currentList.filter((it) => it.id !== entry.id)]);
  const overflow = currentList.filter(
    (it) => !nextAll.some((kept) => kept.id === it.id)
  );

  await writeIdbHistory(nextAll);
  writeLocalMetaCache(nextAll);

  // Persist to Firestore as its own compact document (never hits 1MB single-doc ceiling)
  if (!existingMatch && cleanUrl.length <= 880000) {
    try {
      const [{ db, safeSetDoc }, { doc }] = await Promise.all([
        loadFirebase(),
        loadFirestore()
      ]);
      await safeSetDoc(
        doc(db, 'settings', entry.id),
        {
          id: entry.id,
          type: HISTORY_TYPE,
          imageUrl: entry.imageUrl,
          label: entry.label,
          sourceType: entry.sourceType,
          createdAt: entry.createdAt,
          updatedAt: entry.createdAt,
          createdBy: entry.createdBy || 'Admin'
        },
        {},
        { critical: true, timeoutMs: 8000 }
      );
    } catch (err) {
      console.warn('[HeroCoverHistory] Cloud save notice:', err);
    }
  } else if (existingMatch) {
    try {
      const [{ db, safeSetDoc }, { doc }] = await Promise.all([
        loadFirebase(),
        loadFirestore()
      ]);
      await safeSetDoc(
        doc(db, 'settings', entry.id),
        {
          id: entry.id,
          type: HISTORY_TYPE,
          imageUrl: entry.imageUrl,
          label: entry.label,
          sourceType: entry.sourceType,
          createdAt: entry.createdAt,
          updatedAt: entry.createdAt,
          createdBy: entry.createdBy || 'Admin'
        },
        { merge: true },
        { critical: true, timeoutMs: 6000 }
      );
    } catch {}
  }

  // Clean up oldest overflow docs beyond MAX_HISTORY_ITEMS
  if (overflow.length > 0) {
    try {
      const [{ db }, { doc, deleteDoc }] = await Promise.all([
        loadFirebase(),
        loadFirestore()
      ]);
      await Promise.all(
        overflow.map((old) =>
          deleteDoc(doc(db, 'settings', old.id)).catch(() => {})
        )
      );
    } catch {}
  }

  return nextAll;
}

export async function deleteHeroCoverHistoryItem(id: string): Promise<HeroCoverHistoryItem[]> {
  const current = await readIdbHistory();
  const next = current.filter((item) => item.id !== id);
  await writeIdbHistory(next);
  writeLocalMetaCache(next);

  try {
    const [{ db }, { doc, deleteDoc }] = await Promise.all([
      loadFirebase(),
      loadFirestore()
    ]);
    await deleteDoc(doc(db, 'settings', id));
  } catch (err) {
    console.warn('[HeroCoverHistory] Cloud delete notice:', err);
  }

  return next;
}
