import { doc, getDoc } from 'firebase/firestore';
import { db, safeSetDoc } from './firebase';
import { safeStorage } from './safeStorage';
import { getDriveAccessToken, getOrCreateBackupFolder } from './googleDrive';
import {
  collectMasterBackupData,
  getAutoBackupEnabled,
  saveCloudBackupSnapshot,
} from './backupCollector';

const ARCHIVE_TITLE = 'প্রত্যাশা ক্যাবল নেটওয়ার্ক - মাস্টার আর্কাইভ';
const ARCHIVE_STORAGE_KEY = 'protyasha_archive_ref';
const ARCHIVE_META_CACHE_KEY = 'protyasha_sheet_backup_meta';
const ARCHIVE_META_DOC_ID = 'cloud_archive_meta';
const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SHEET_BACKUP_META_UPDATED_EVENT = 'protyasha-sheet-backup-meta-updated';

export interface SheetBackupMeta {
  archiveId: string;
  sheetUrl: string;
  title: string;
  autoSyncEnabled: boolean;
  lastSyncedAt?: string;
  lastSyncStatus?: 'success' | 'error' | 'unlinked' | 'pending';
  lastSyncError?: string;
  totalRowsSynced?: number;
  updatedAt: string;
  updatedBy?: string;
}

export function extractSpreadsheetId(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const urlMatch = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,})/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  if (/^[a-zA-Z0-9_-]{20,100}$/.test(raw)) {
    return raw;
  }
  return null;
}

export function buildSpreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
}

interface TabSpec {
  key: string;
  title: string;
  bannerText: string;
  headers: string[];
  colWidths: number[];
  numericCols: number[];
  tabColor: { red: number; green: number; blue: number };
}

const TAB_SPECS: TabSpec[] = [
  {
    key: 'dashboard',
    title: 'ড্যাশবোর্ড সারসংক্ষেপ',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — সম্পূর্ণ ডিজিটাল হিসাব ও ডেটাবেস সারসংক্ষেপ',
    headers: ['বিভাগ / সূচক', 'বিবরণ', 'পরিমাণ / সংখ্যা', 'মন্তব্য ও অবস্থা'],
    colWidths: [250, 260, 170, 280],
    numericCols: [2],
    tabColor: { red: 0.72, green: 0.11, blue: 0.11 }
  },
  {
    key: 'main_txns',
    title: 'মূল লেনদেন',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — মূল ড্যাশবোর্ড লেনদেন খতিয়ান',
    headers: ['ক্রমিক', 'তারিখ', 'সময়', 'ধরন', 'পরিমাণ (৳)', 'মাধ্যম', 'ব্যাংকের নাম', 'ব্যক্তি / গ্রাহক', 'মোবাইল', 'ক্যাটাগরি', 'বিবরণ / নোট', 'অবস্থা'],
    colWidths: [65, 110, 95, 85, 125, 110, 140, 170, 125, 140, 260, 105],
    numericCols: [0, 4],
    tabColor: { red: 0.02, green: 0.47, blue: 0.34 }
  },
  {
    key: 'ay_byay_txns',
    title: 'আয়-ব্যয় হিসাব',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — আয়-ব্যয় ও মাসিক হিসাব খতিয়ান',
    headers: ['ক্রমিক', 'তারিখ', 'সময়', 'ধরন', 'পরিমাণ (৳)', 'মাধ্যম', 'ব্যাংকের নাম', 'ব্যক্তি / গ্রাহক', 'মোবাইল', 'ক্যাটাগরি / উদ্দেশ্য', 'বিবরণ / নোট', 'এন্ট্রিকারী'],
    colWidths: [65, 110, 95, 85, 125, 110, 140, 170, 125, 160, 260, 160],
    numericCols: [0, 4],
    tabColor: { red: 0.06, green: 0.46, blue: 0.43 }
  },
  {
    key: 'staff',
    title: 'স্টাফ ও বকেয়া',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — স্টাফ তালিকা ও কোম্পানি বকেয়া হিসাব',
    headers: ['ক্রমিক', 'স্টাফের নাম', 'পদবি / ভূমিকা', 'মোবাইল', 'ইউজার কোড', 'মূল বেতন (৳)', 'মোট কোম্পানি পাওনা (৳)', 'মোট জমা (৳)', 'অবশিষ্ট বকেয়া (৳)', 'ঠিকানা', 'অবস্থা'],
    colWidths: [65, 180, 150, 125, 110, 120, 145, 125, 135, 220, 95],
    numericCols: [0, 5, 6, 7, 8],
    tabColor: { red: 0.26, green: 0.22, blue: 0.79 }
  },
  {
    key: 'staff_ledger',
    title: 'স্টাফ লেনদেন',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — স্টাফ কালেকশন ও কোম্পানি পাওনা লেনদেন লগ',
    headers: ['ক্রমিক', 'তারিখ', 'সময়', 'স্টাফের নাম', 'স্টাফ মোবাইল', 'লেনদেনের ধরন', 'পরিমাণ (৳)', 'গ্রাহক আইডি', 'গ্রাহকের নাম', 'ঠিকানা', 'রেফারেন্স ও নোট'],
    colWidths: [65, 110, 95, 160, 125, 130, 125, 115, 165, 190, 240],
    numericCols: [0, 6],
    tabColor: { red: 0.43, green: 0.16, blue: 0.85 }
  },
  {
    key: 'salaries',
    title: 'বেতন খাতা',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — মাসিক স্টাফ বেতন ও ভাউচার রেজিস্টার',
    headers: ['ক্রমিক', 'মাস', 'স্টাফের নাম', 'পদবি', 'মূল বেতন (৳)', 'বোনাস / ভাতা (৳)', 'কর্তন / অগ্রিম (৳)', 'নিট বেতন (৳)', 'অবস্থা', 'পরিশোধ তারিখ', 'মাধ্যম', 'ভাউচার ও নোট'],
    colWidths: [65, 95, 170, 145, 120, 120, 120, 125, 105, 115, 110, 220],
    numericCols: [0, 4, 5, 6, 7],
    tabColor: { red: 0.71, green: 0.33, blue: 0.04 }
  },
  {
    key: 'inventory',
    title: 'ইনভেন্টরি স্টক',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — মালামাল ও হার্ডওয়্যার স্টক রেজিস্টার',
    headers: ['ক্রমিক', 'পণ্যের নাম', 'ক্যাটাগরি', 'একক', 'বর্তমান স্টক', 'ন্যূনতম সতর্কতা', 'একক মূল্য (৳)', 'মোট স্টক মূল্য (৳)', 'সরবরাহকারী', 'অবস্থান ও নোট'],
    colWidths: [65, 190, 140, 85, 110, 115, 120, 135, 160, 230],
    numericCols: [0, 4, 5, 6, 7],
    tabColor: { red: 0.01, green: 0.41, blue: 0.63 }
  },
  {
    key: 'inventory_logs',
    title: 'ইনভেন্টরি লগ',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — মালামাল গ্রহণ ও বিতরণের বিস্তারিত লগ',
    headers: ['ক্রমিক', 'তারিখ', 'পণ্যের নাম', 'ধরন', 'পরিমাণ', 'প্রতি একক দর (৳)', 'মোট মূল্য (৳)', 'প্রাপক / উৎস', 'খরচে যুক্ত?', 'নোট'],
    colWidths: [65, 110, 185, 110, 95, 120, 125, 170, 105, 240],
    numericCols: [0, 4, 5, 6],
    tabColor: { red: 0.05, green: 0.45, blue: 0.56 }
  },
  {
    key: 'owners',
    title: 'মালিকানা হিসাব',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — দ্রুত হিসাব ও শেয়ার অংশীদার তালিকা',
    headers: ['ক্রমিক', 'অংশীদারের নাম', 'শেয়ার ইউনিট', 'হাফ শেয়ার?', 'মোবাইল', 'ঠিকানা', 'মন্তব্য / নোট', 'হালনাগাদ'],
    colWidths: [65, 185, 110, 105, 125, 200, 260, 160],
    numericCols: [0, 2],
    tabColor: { red: 0.75, green: 0.07, blue: 0.24 }
  },
  {
    key: 'users',
    title: 'ব্যবহারকারী',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — নিবন্ধিত ব্যবহারকারী ও অ্যাডমিন অ্যাকাউন্ট',
    headers: ['ক্রমিক', 'নাম', 'মোবাইল', 'জিমেইল', 'ভূমিকা (Role)', 'অবস্থা', 'বাইন্ডিং মাধ্যম', 'ভার্চুয়াল কার্ড নং', 'তৈরির তারিখ'],
    colWidths: [65, 175, 125, 200, 115, 95, 140, 165, 160],
    numericCols: [0],
    tabColor: { red: 0.20, green: 0.25, blue: 0.33 }
  },
  {
    key: 'config_ads',
    title: 'চ্যানেল ও ব্যানার',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — পেমেন্ট চ্যানেল, অফার ব্যানার ও অ্যাপ সেবা সেটিংস',
    headers: ['বিভাগ', 'আইডি', 'নাম / শিরোনাম', 'উপ-শিরোনাম / বিবরণ', 'অবস্থা / ব্যাজ', 'লিঙ্ক / আইকন', 'ক্রম'],
    colWidths: [130, 130, 200, 280, 140, 220, 80],
    numericCols: [6],
    tabColor: { red: 0.76, green: 0.25, blue: 0.05 }
  },
  {
    key: 'notices_audit',
    title: 'নোটিশ ও অডিট লগ',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — ব্রডকাস্ট নোটিশ ও অ্যাডমিন অডিট হিস্ট্রি',
    headers: ['বিভাগ', 'তারিখ ও সময়', 'শিরোনাম / অ্যাকশন', 'ধরন / ব্যবহারকারী', 'বিস্তারিত বিবরণ', 'আইডি'],
    colWidths: [120, 165, 210, 140, 340, 140],
    numericCols: [],
    tabColor: { red: 0.27, green: 0.25, blue: 0.24 }
  },
  {
    key: 'staff_attendance',
    title: 'স্টাফ হাজিরা',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — স্টাফ হাজিরা ও ছুটির সম্পূর্ণ রেকর্ড',
    headers: ['ক্রমিক', 'তারিখ', 'মাস', 'স্টাফের নাম', 'পদবি', 'অবস্থা', 'চেক-ইন সময়', 'ছুটির ধরন', 'মন্তব্য', 'হালনাগাদ'],
    colWidths: [65, 110, 90, 175, 130, 115, 110, 115, 240, 160],
    numericCols: [0],
    tabColor: { red: 0.08, green: 0.50, blue: 0.38 }
  },
  {
    key: 'support_tickets',
    title: 'সাপোর্ট টিকেট',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — গ্রাহক অভিযোগ ও সাপোর্ট টিকেট রেজিস্টার',
    headers: ['ক্রমিক', 'টিকেট নং', 'গ্রাহকের নাম', 'মোবাইল', 'এলাকা', 'সমস্যার ধরন', 'অগ্রাধিকার', 'অবস্থা', 'দায়িত্বপ্রাপ্ত স্টাফ', 'বিবরণ', 'সমাধান নোট', 'তারিখ'],
    colWidths: [65, 115, 165, 125, 140, 125, 100, 110, 150, 240, 220, 155],
    numericCols: [0],
    tabColor: { red: 0.85, green: 0.47, blue: 0.02 }
  },
  {
    key: 'popup_notices',
    title: 'পপ-আপ নোটিশ',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — অ্যাডমিন পপ-আপ নোটিশ ও সম্মতি বিজ্ঞপ্তি',
    headers: ['ক্রমিক', 'শিরোনাম', 'বার্তা', 'গুরুত্ব', 'দর্শক', 'সম্মতি প্রয়োজন?', 'অবস্থা', 'তৈরির সময়'],
    colWidths: [65, 200, 340, 100, 100, 110, 95, 160],
    numericCols: [0],
    tabColor: { red: 0.58, green: 0.20, blue: 0.92 }
  },
  {
    key: 'recycle_bin',
    title: 'রিসাইকেল বিন',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — মুছে ফেলা ডেটার রিসাইকেল বিন ব্যাকআপ',
    headers: ['ক্রমিক', 'ধরন', 'শিরোনাম', 'উপ-শিরোনাম', 'পরিমাণ (৳)', 'মুছেছেন', 'মোছার সময়', 'মূল আইডি'],
    colWidths: [65, 120, 200, 240, 120, 150, 160, 150],
    numericCols: [0, 4],
    tabColor: { red: 0.62, green: 0.07, blue: 0.22 }
  },
  {
    key: 'raw_mirror',
    title: 'ফায়ারবেস মিরর',
    bannerText: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক — Firebase Firestore-এর হুবহু ব্যাকআপ কপি (শুধু ব্যাকআপ, রিফ্রেশে এখান থেকে লোড হয় না)',
    headers: ['কালেকশন / সেটিংস', 'ডকুমেন্ট আইডি', 'খণ্ড', 'সম্পূর্ণ ডেটা (JSON কপি)'],
    colWidths: [190, 210, 65, 580],
    numericCols: [2],
    tabColor: { red: 0.15, green: 0.23, blue: 0.35 }
  }
];

export const ARCHIVE_TAB_LABELS: string[] = TAB_SPECS.map((t) => t.title);

let cachedArchiveId: string | null = null;
let cachedSheetMeta: SheetBackupMeta | null = null;
let isSyncing = false;
let needsAnotherPass = false;
let hasPendingOfflineOrAuthSync = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let listenerInitialized = false;
let userGetterRef: (() => any) | null = null;

function emitSheetMetaUpdated(meta: SheetBackupMeta): void {
  cachedSheetMeta = meta;
  cachedArchiveId = meta.archiveId || null;
  try {
    safeStorage.setItem(ARCHIVE_META_CACHE_KEY, JSON.stringify(meta));
    if (meta.archiveId) {
      safeStorage.setItem(ARCHIVE_STORAGE_KEY, meta.archiveId);
    } else {
      safeStorage.removeItem(ARCHIVE_STORAGE_KEY);
    }
  } catch {}
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SHEET_BACKUP_META_UPDATED_EVENT, { detail: meta }));
    }
  } catch {}
}

export function getCachedSheetBackupMeta(): SheetBackupMeta | null {
  if (cachedSheetMeta) return cachedSheetMeta;
  try {
    const raw = safeStorage.getItem(ARCHIVE_META_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        cachedSheetMeta = parsed as SheetBackupMeta;
        cachedArchiveId = parsed.archiveId || null;
        return cachedSheetMeta;
      }
    }
    const legacyId = safeStorage.getItem(ARCHIVE_STORAGE_KEY);
    if (legacyId) {
      cachedSheetMeta = {
        archiveId: legacyId,
        sheetUrl: buildSpreadsheetUrl(legacyId),
        title: ARCHIVE_TITLE,
        autoSyncEnabled: true,
        lastSyncStatus: 'pending',
        updatedAt: new Date().toISOString()
      };
      cachedArchiveId = legacyId;
      return cachedSheetMeta;
    }
  } catch {}
  return null;
}

export async function fetchSheetBackupMeta(): Promise<SheetBackupMeta | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', ARCHIVE_META_DOC_ID));
    if (!snap.exists()) {
      return getCachedSheetBackupMeta();
    }
    const d = snap.data() as any;
    const archiveId = typeof d.archiveId === 'string' ? d.archiveId.trim() : '';
    const meta: SheetBackupMeta = {
      archiveId,
      sheetUrl: archiveId ? (d.sheetUrl || buildSpreadsheetUrl(archiveId)) : '',
      title: d.title || ARCHIVE_TITLE,
      autoSyncEnabled: d.autoSyncEnabled !== false,
      lastSyncedAt: d.lastSyncedAt || undefined,
      lastSyncStatus: d.lastSyncStatus || (archiveId ? 'pending' : 'unlinked'),
      lastSyncError: d.lastSyncError || undefined,
      totalRowsSynced: typeof d.totalRowsSynced === 'number' ? d.totalRowsSynced : undefined,
      updatedAt: d.updatedAt || new Date().toISOString(),
      updatedBy: d.updatedBy || undefined
    };
    emitSheetMetaUpdated(meta);
    return meta;
  } catch {
    return getCachedSheetBackupMeta();
  }
}

async function saveSheetBackupMetaToCloud(patch: Partial<SheetBackupMeta>): Promise<SheetBackupMeta> {
  const existing = getCachedSheetBackupMeta();
  const nextArchiveId =
    patch.archiveId !== undefined ? patch.archiveId : existing?.archiveId || '';
  const merged: SheetBackupMeta = {
    archiveId: nextArchiveId,
    sheetUrl: nextArchiveId ? (patch.sheetUrl ?? buildSpreadsheetUrl(nextArchiveId)) : '',
    title: patch.title ?? existing?.title ?? ARCHIVE_TITLE,
    autoSyncEnabled: patch.autoSyncEnabled ?? existing?.autoSyncEnabled ?? true,
    lastSyncedAt: patch.lastSyncedAt ?? existing?.lastSyncedAt,
    lastSyncStatus: patch.lastSyncStatus ?? existing?.lastSyncStatus ?? (nextArchiveId ? 'pending' : 'unlinked'),
    lastSyncError: patch.lastSyncError,
    totalRowsSynced: patch.totalRowsSynced ?? existing?.totalRowsSynced,
    updatedAt: new Date().toISOString(),
    updatedBy: patch.updatedBy ?? existing?.updatedBy
  };

  emitSheetMetaUpdated(merged);

  try {
    await safeSetDoc(doc(db, 'settings', ARCHIVE_META_DOC_ID), {
      id: ARCHIVE_META_DOC_ID,
      archiveId: merged.archiveId,
      sheetUrl: merged.sheetUrl,
      title: merged.title,
      autoSyncEnabled: merged.autoSyncEnabled,
      lastSyncedAt: merged.lastSyncedAt || '',
      lastSyncStatus: merged.lastSyncStatus || 'pending',
      lastSyncError: merged.lastSyncError || '',
      totalRowsSynced: merged.totalRowsSynced || 0,
      updatedAt: merged.updatedAt,
      updatedBy: merged.updatedBy || ''
    });
  } catch {}

  return merged;
}

function sanitizeCell(val: unknown): string | number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.startsWith('data:image/')) return '[ছবি সংযুক্ত]';
  if (str.length > 45000) return `${str.slice(0, 45000)}...`;
  return str;
}

function toNumber(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

function formatBdTime(input?: string | number | null): string {
  try {
    const dt = input ? new Date(input) : new Date();
    if (Number.isNaN(dt.getTime())) return String(input || '');
    return dt.toLocaleString('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return String(input || '');
  }
}

function buildFormattingRequests(tabSpec: TabSpec, sheetId: number): any[] {
  const colCount = tabSpec.headers.length;
  const maxRows = 2500;
  const requests: any[] = [
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          tabColor: tabSpec.tabColor,
          gridProperties: {
            rowCount: maxRows,
            columnCount: Math.max(colCount + 2, 12),
            frozenRowCount: 2
          }
        },
        fields: 'tabColor,gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount'
      }
    },
    {
      mergeCells: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount
        },
        mergeType: 'MERGE_ALL'
      }
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: tabSpec.tabColor,
            horizontalAlignment: 'LEFT',
            verticalAlignment: 'MIDDLE',
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              fontSize: 12,
              bold: true
            }
          }
        },
        fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)'
      }
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 1,
          endRowIndex: 2,
          startColumnIndex: 0,
          endColumnIndex: colCount
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.12, green: 0.16, blue: 0.23 },
            horizontalAlignment: 'CENTER',
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              fontSize: 10,
              bold: true
            }
          }
        },
        fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)'
      }
    },
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 2,
          endRowIndex: maxRows,
          startColumnIndex: 0,
          endColumnIndex: colCount
        },
        cell: {
          userEnteredFormat: {
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            textFormat: {
              fontSize: 10
            }
          }
        },
        fields: 'userEnteredFormat(verticalAlignment,wrapStrategy,textFormat)'
      }
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: 0,
          endIndex: 1
        },
        properties: { pixelSize: 40 },
        fields: 'pixelSize'
      }
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: 1,
          endIndex: 2
        },
        properties: { pixelSize: 34 },
        fields: 'pixelSize'
      }
    },
    {
      addBanding: {
        bandedRange: {
          range: {
            sheetId,
            startRowIndex: 2,
            endRowIndex: maxRows,
            startColumnIndex: 0,
            endColumnIndex: colCount
          },
          rowProperties: {
            firstBandColor: { red: 1, green: 1, blue: 1 },
            secondBandColor: { red: 0.97, green: 0.98, blue: 0.99 }
          }
        }
      }
    },
    {
      updateBorders: {
        range: {
          sheetId,
          startRowIndex: 1,
          endRowIndex: 500,
          startColumnIndex: 0,
          endColumnIndex: colCount
        },
        top: { style: 'SOLID', width: 1, color: { red: 0.89, green: 0.91, blue: 0.94 } },
        bottom: { style: 'SOLID', width: 1, color: { red: 0.89, green: 0.91, blue: 0.94 } },
        left: { style: 'SOLID', width: 1, color: { red: 0.89, green: 0.91, blue: 0.94 } },
        right: { style: 'SOLID', width: 1, color: { red: 0.89, green: 0.91, blue: 0.94 } },
        innerHorizontal: { style: 'SOLID', width: 1, color: { red: 0.91, green: 0.93, blue: 0.96 } },
        innerVertical: { style: 'SOLID', width: 1, color: { red: 0.91, green: 0.93, blue: 0.96 } }
      }
    }
  ];

  tabSpec.colWidths.forEach((width, idx) => {
    requests.push({
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: 'COLUMNS',
          startIndex: idx,
          endIndex: idx + 1
        },
        properties: { pixelSize: width },
        fields: 'pixelSize'
      }
    });
  });

  tabSpec.numericCols.forEach((colIdx) => {
    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: 2,
          endRowIndex: maxRows,
          startColumnIndex: colIdx,
          endColumnIndex: colIdx + 1
        },
        cell: {
          userEnteredFormat: {
            horizontalAlignment: 'RIGHT',
            numberFormat: {
              type: 'NUMBER',
              pattern: colIdx === 0 ? '#,##0' : '#,##0.##'
            }
          }
        },
        fields: 'userEnteredFormat(horizontalAlignment,numberFormat)'
      }
    });
  });

  return requests;
}

async function persistArchiveId(spreadsheetId: string, title?: string): Promise<void> {
  await saveSheetBackupMetaToCloud({
    archiveId: spreadsheetId,
    sheetUrl: buildSpreadsheetUrl(spreadsheetId),
    title: title || ARCHIVE_TITLE,
    autoSyncEnabled: true,
    lastSyncStatus: getCachedSheetBackupMeta()?.lastSyncStatus === 'success' ? 'success' : 'pending'
  });
}

async function verifySpreadsheetAccess(
  accessToken: string,
  spreadsheetId: string
): Promise<{ title: string; sheetMap: Map<string, number> } | null> {
  try {
    const res = await fetch(
      `${SHEETS_API_BASE}/${spreadsheetId}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const sheetMap = new Map<string, number>();
    (data.sheets || []).forEach((s: any) => {
      if (s?.properties?.title && typeof s.properties.sheetId === 'number') {
        sheetMap.set(s.properties.title, s.properties.sheetId);
      }
    });
    return {
      title: data?.properties?.title || ARCHIVE_TITLE,
      sheetMap
    };
  } catch {
    return null;
  }
}

async function findExistingArchiveInDrive(accessToken: string): Promise<string | null> {
  try {
    const query = encodeURIComponent(
      `name = '${ARCHIVE_TITLE}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
    );
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&orderBy=modifiedTime desc&pageSize=5`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data.files) && data.files.length > 0) {
      return data.files[0].id || null;
    }
    return null;
  } catch {
    return null;
  }
}

async function ensureTabsAndFormat(
  accessToken: string,
  spreadsheetId: string,
  existingTabs: Map<string, number>
): Promise<void> {
  const missingSpecs = TAB_SPECS.filter((spec) => !existingTabs.has(spec.title));
  if (missingSpecs.length === 0) return;

  const addRequests = missingSpecs.map((spec, idx) => ({
    addSheet: {
      properties: {
        sheetId: Math.floor(Date.now() % 1000000) + idx + 50,
        title: spec.title,
        tabColor: spec.tabColor,
        gridProperties: {
          rowCount: 2500,
          columnCount: Math.max(spec.headers.length + 2, 12),
          frozenRowCount: 2
        }
      }
    }
  }));

  const addRes = await fetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ requests: addRequests })
  });

  if (addRes.ok) {
    const addData = await addRes.json();
    const formatMissingReqs: any[] = [];
    (addData.replies || []).forEach((reply: any) => {
      const addedProps = reply?.addSheet?.properties;
      if (addedProps?.title && typeof addedProps.sheetId === 'number') {
        const matchedSpec = missingSpecs.find((s) => s.title === addedProps.title);
        if (matchedSpec) {
          formatMissingReqs.push(...buildFormattingRequests(matchedSpec, addedProps.sheetId));
        }
      }
    });

    if (formatMissingReqs.length > 0) {
      await fetch(`${SHEETS_API_BASE}/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ requests: formatMissingReqs })
      }).catch(() => {});
    }
  }
}

async function createFormattedMasterSpreadsheet(
  accessToken: string
): Promise<{ spreadsheetId: string; title: string } | null> {
  const createPayload = {
    properties: {
      title: ARCHIVE_TITLE,
      locale: 'bn_BD',
      timeZone: 'Asia/Dhaka'
    },
    sheets: TAB_SPECS.map((spec, index) => ({
      properties: {
        sheetId: 1000 + index,
        title: spec.title,
        tabColor: spec.tabColor,
        gridProperties: {
          rowCount: 2500,
          columnCount: Math.max(spec.headers.length + 2, 12),
          frozenRowCount: 2
        }
      }
    }))
  };

  const createRes = await fetch(SHEETS_API_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(createPayload)
  });

  if (!createRes.ok) return null;
  const created = await createRes.json();
  const activeId = created.spreadsheetId;
  if (!activeId) return null;

  const createdTabMap = new Map<string, number>();
  (created.sheets || []).forEach((s: any) => {
    if (s?.properties?.title && typeof s.properties.sheetId === 'number') {
      createdTabMap.set(s.properties.title, s.properties.sheetId);
    }
  });

  const formatRequests: any[] = [];
  TAB_SPECS.forEach((spec) => {
    const sid = createdTabMap.get(spec.title);
    if (sid !== undefined) {
      formatRequests.push(...buildFormattingRequests(spec, sid));
    }
  });

  if (formatRequests.length > 0) {
    await fetch(`${SHEETS_API_BASE}/${activeId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests: formatRequests })
    }).catch(() => {});
  }

  try {
    const folderId = await getOrCreateBackupFolder(accessToken);
    if (folderId) {
      await fetch(
        `https://www.googleapis.com/drive/v3/files/${activeId}?addParents=${encodeURIComponent(folderId)}&fields=id`,
        {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${accessToken}` }
        }
      );
    }
  } catch {}

  return {
    spreadsheetId: activeId,
    title: created?.properties?.title || ARCHIVE_TITLE
  };
}

async function ensureMasterArchive(
  accessToken: string,
  options?: { allowAutoCreate?: boolean }
): Promise<string | null> {
  const meta = await fetchSheetBackupMeta();

  // Respect explicit admin unlink or pause during silent auto-sync
  if (!options?.allowAutoCreate && meta?.lastSyncStatus === 'unlinked' && !meta.archiveId) {
    return null;
  }

  const candidateIds: string[] = [];
  if (meta?.archiveId) candidateIds.push(meta.archiveId);
  if (cachedArchiveId && !candidateIds.includes(cachedArchiveId)) candidateIds.push(cachedArchiveId);

  const storedId = safeStorage.getItem(ARCHIVE_STORAGE_KEY);
  if (storedId && meta?.lastSyncStatus !== 'unlinked' && !candidateIds.includes(storedId)) {
    candidateIds.push(storedId);
  }

  let activeId: string | null = null;
  let activeTitle = meta?.title || ARCHIVE_TITLE;
  let existingTabs = new Map<string, number>();

  for (const id of candidateIds) {
    const verified = await verifySpreadsheetAccess(accessToken, id);
    if (verified) {
      activeId = id;
      activeTitle = verified.title;
      existingTabs = verified.sheetMap;
      break;
    }
  }

  if (!activeId && options?.allowAutoCreate) {
    const driveFoundId = await findExistingArchiveInDrive(accessToken);
    if (driveFoundId) {
      const verified = await verifySpreadsheetAccess(accessToken, driveFoundId);
      if (verified) {
        activeId = driveFoundId;
        activeTitle = verified.title;
        existingTabs = verified.sheetMap;
        await persistArchiveId(activeId, activeTitle);
      }
    }
  }

  if (!activeId) {
    if (!options?.allowAutoCreate) return null;
    const created = await createFormattedMasterSpreadsheet(accessToken);
    if (!created) return null;
    await persistArchiveId(created.spreadsheetId, created.title);
    return created.spreadsheetId;
  }

  await ensureTabsAndFormat(accessToken, activeId, existingTabs);
  if (meta?.archiveId !== activeId || meta?.title !== activeTitle) {
    await persistArchiveId(activeId, activeTitle);
  }
  return activeId;
}

function buildArchiveTabsPayload(masterData: any): { range: string; values: (string | number)[][] }[] {
  const fs = masterData?.firestore || {};
  const settings = masterData?.settings || {};
  const nowStr = formatBdTime(new Date().toISOString());

  const mainTxns: any[] = Array.isArray(fs.transactions) ? [...fs.transactions] : [];
  const ayTxns: any[] = Array.isArray(fs.ay_byay_transactions) ? [...fs.ay_byay_transactions] : [];
  const staffList: any[] = Array.isArray(fs.staff) ? [...fs.staff] : [];
  const salariesList: any[] = Array.isArray(fs.ay_byay_salaries) ? [...fs.ay_byay_salaries] : [];
  const invItems: any[] = Array.isArray(fs.ay_byay_inventory) ? [...fs.ay_byay_inventory] : [];
  const invLogs: any[] = Array.isArray(fs.ay_byay_inventory_logs) ? [...fs.ay_byay_inventory_logs] : [];
  const ownersList: any[] = Array.isArray(fs.quick_hisab_owners) ? [...fs.quick_hisab_owners] : [];
  const usersList: any[] = Array.isArray(fs.users) ? [...fs.users] : [];
  const bannersList: any[] = Array.isArray(fs.banners) ? [...fs.banners] : [];
  const channelsList: any[] = Array.isArray(fs.channels) ? [...fs.channels] : [];
  const attendanceList: any[] = Array.isArray(fs.staff_attendance) ? [...fs.staff_attendance] : [];
  const ticketsList: any[] = Array.isArray(fs.support_tickets) ? [...fs.support_tickets] : [];
  const popupNoticesList: any[] = Array.isArray(fs.popup_notices) ? [...fs.popup_notices] : [];
  const recycleBinList: any[] = Array.isArray(fs.recycle_bin) ? [...fs.recycle_bin] : [];

  // Sort collections newest-first cleanly
  mainTxns.sort((a, b) => (toNumber(b.created) || 0) - (toNumber(a.created) || 0) || String(b.date || '').localeCompare(String(a.date || '')));
  ayTxns.sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')));
  salariesList.sort((a, b) => String(b.month || '').localeCompare(String(a.month || '')) || String(b.paymentDate || '').localeCompare(String(a.paymentDate || '')));
  invLogs.sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')));

  // Compute summary metrics
  const activeMainTxns = mainTxns.filter(t => !t.isDeleted);
  const mainIncome = activeMainTxns.filter(t => t.type === 'income').reduce((s, t) => s + toNumber(t.amount), 0);
  const mainExpense = activeMainTxns.filter(t => t.type === 'expense').reduce((s, t) => s + toNumber(t.amount), 0);

  const activeAyTxns = ayTxns.filter(t => !t.isDeleted);
  const ayIncome = activeAyTxns.filter(t => t.type === 'income').reduce((s, t) => s + toNumber(t.amount), 0);
  const ayExpense = activeAyTxns.filter(t => t.type === 'expense').reduce((s, t) => s + toNumber(t.amount), 0);

  const totalStaffDue = staffList.reduce((s, st) => s + toNumber(st.remainingDue), 0);
  const totalPaidSalary = salariesList.filter(s => s.paymentStatus === 'paid').reduce((s, sal) => s + toNumber(sal.netSalary), 0);
  const totalInvValue = invItems.reduce((s, item) => s + toNumber(item.currentStock) * toNumber(item.unitCost), 0);
  const totalShareUnits = ownersList.reduce((s, o) => s + toNumber(o.shareUnits), 0);

  const staffTxnRows: any[] = [];
  staffList.forEach(st => {
    const txs = Array.isArray(st.transactions) ? st.transactions : [];
    txs.forEach((tx: any) => {
      staffTxnRows.push({
        ...tx,
        staffName: st.name || '',
        staffPhone: st.phone || ''
      });
    });
  });
  staffTxnRows.sort((a, b) => (toNumber(b.created) || 0) - (toNumber(a.created) || 0) || String(b.date || '').localeCompare(String(a.date || '')));

  // 1. Dashboard Summary Rows
  const dashboardRows: (string | number)[][] = [
    ['সর্বশেষ অটো-আপডেট', 'ক্লাউড আর্কাইভ হালনাগাদের সময়', nowStr, 'স্বয়ংক্রিয়ভাবে সিংক করা'],
    ['মূল পোর্টাল — মোট আয়', 'সচল সকল আয় লেনদেনের যোগফল', mainIncome, `মোট সচল লেনদেন: ${activeMainTxns.length} টি`],
    ['মূল পোর্টাল — মোট ব্যয়', 'সচল সকল ব্যয় লেনদেনের যোগফল', mainExpense, `রিসাইকেল বিনে: ${mainTxns.length - activeMainTxns.length} টি`],
    ['মূল পোর্টাল — নিট ব্যালেন্স', 'মোট আয় বিয়োগ মোট ব্যয়', mainIncome - mainExpense, 'বর্তমান স্থিতি (টাকা)'],
    ['আয়-ব্যয় হিসাব — মোট আয়', 'আয়-ব্যয় পোর্টালের সকল আয়', ayIncome, `মোট এন্ট্রি: ${activeAyTxns.length} টি`],
    ['আয়-ব্যয় হিসাব — মোট ব্যয়', 'আয়-ব্যয় পোর্টালের সকল ব্যয়', ayExpense, 'আয়-ব্যয় পোর্টাল'],
    ['আয়-ব্যয় হিসাব — নিট ব্যালেন্স', 'আয়-ব্যয় নিট ফলাফল', ayIncome - ayExpense, 'বর্তমান স্থিতি (টাকা)'],
    ['স্টাফ ও কোম্পানি বকেয়া', 'নিবন্ধিত মোট স্টাফ', staffList.length, `মোট অবশিষ্ট পাওনা: ${totalStaffDue.toLocaleString('en-US')} টাকা`],
    ['স্টাফ কালেকশন লগ', 'সকল স্টাফ পাওনা ও জমা লেনদেন', staffTxnRows.length, 'বিস্তারিত স্টাফ লেনদেন পেজে'],
    ['বেতন খাতা', 'পরিশোধিত মোট বেতন (টাকা)', totalPaidSalary, `মোট বেতন রেকর্ড: ${salariesList.length} টি`],
    ['ইনভেন্টরি ও স্টক', 'মোট মালামাল আইটেম সংখ্যা', invItems.length, `মোট স্টক মূল্য: ${totalInvValue.toLocaleString('en-US')} টাকা`],
    ['ইনভেন্টরি মুভমেন্ট লগ', 'স্টক ইন/আউট রেকর্ড সংখ্যা', invLogs.length, 'বিস্তারিত ইনভেন্টরি লগ পেজে'],
    ['মালিকানা / দ্রুত হিসাব', 'মোট অংশীদার সংখ্যা', ownersList.length, `মোট শেয়ার ইউনিট: ${totalShareUnits}`],
    ['ব্যবহারকারী অ্যাকাউন্ট', 'মোট নিবন্ধিত অ্যাকাউন্ট', usersList.length, `সক্রিয়: ${usersList.filter(u => u.status !== 'suspended').length} জন`]
  ];

  // 2. Main Transactions
  const mainTxnRows: (string | number)[][] = mainTxns.map((t, idx) => [
    idx + 1,
    sanitizeCell(t.date || ''),
    sanitizeCell(t.time || ''),
    t.type === 'income' ? 'আয়' : 'ব্যয়',
    toNumber(t.amount),
    sanitizeCell(t.method || t.paymentMethod || ''),
    sanitizeCell(t.bankName || ''),
    sanitizeCell(t.person || ''),
    sanitizeCell(t.phone || ''),
    sanitizeCell(t.category || ''),
    sanitizeCell(t.note || t.description || ''),
    t.isDeleted ? 'রিসাইকেল বিন' : 'সচল'
  ]);

  // 3. Ay-Byay Transactions
  const ayByayRows: (string | number)[][] = ayTxns.map((t, idx) => [
    idx + 1,
    sanitizeCell(t.date || ''),
    sanitizeCell(t.time || ''),
    t.type === 'income' ? 'আয়' : 'ব্যয়',
    toNumber(t.amount),
    sanitizeCell(t.paymentMethod || t.method || ''),
    sanitizeCell(t.bankName || ''),
    sanitizeCell(t.person || ''),
    sanitizeCell(t.phone || ''),
    sanitizeCell(t.category || t.purpose || ''),
    sanitizeCell(t.note || t.description || ''),
    sanitizeCell(t.recordedByGmail || t.recordedBy || 'Admin')
  ]);

  // 4. Staff Accounts
  const staffRows: (string | number)[][] = staffList.map((st, idx) => [
    idx + 1,
    sanitizeCell(st.name || ''),
    sanitizeCell(st.designation || st.role || ''),
    sanitizeCell(st.phone || ''),
    sanitizeCell(st.userCode || ''),
    toNumber(st.baseSalary),
    toNumber(st.totalDue),
    toNumber(st.totalCollected),
    toNumber(st.remainingDue),
    sanitizeCell(st.address || ''),
    st.isActive === false ? 'নিষ্ক্রিয়' : 'সক্রিয়'
  ]);

  // 5. Staff Ledger Transactions
  const staffLedgerRows: (string | number)[][] = staffTxnRows.map((tx, idx) => [
    idx + 1,
    sanitizeCell(tx.date || ''),
    sanitizeCell(tx.time || ''),
    sanitizeCell(tx.staffName || ''),
    sanitizeCell(tx.staffPhone || ''),
    tx.type === 'collection' ? 'কালেকশন জমা' : 'কোম্পানি পাওনা',
    toNumber(tx.amount),
    sanitizeCell(tx.userName || ''),
    sanitizeCell(tx.customerName || ''),
    sanitizeCell(tx.customerAddress || ''),
    sanitizeCell([tx.reference, tx.note].filter(Boolean).join(' — '))
  ]);

  // 6. Staff Salaries
  const salaryRows: (string | number)[][] = salariesList.map((sal, idx) => [
    idx + 1,
    sanitizeCell(sal.month || ''),
    sanitizeCell(sal.staffName || ''),
    sanitizeCell(sal.staffDesignation || ''),
    toNumber(sal.baseSalary),
    toNumber(sal.bonusOrAllowance),
    toNumber(sal.deductionOrAdvance),
    toNumber(sal.netSalary),
    sal.paymentStatus === 'paid' ? 'পরিশোধিত' : 'বকেয়া',
    sanitizeCell(sal.paymentDate || ''),
    sanitizeCell(sal.paymentMethod || ''),
    sanitizeCell([sal.voucherNumber ? `ভাউচার: ${sal.voucherNumber}` : '', sal.note].filter(Boolean).join(' | '))
  ]);

  // 7. Inventory Items
  const inventoryRows: (string | number)[][] = invItems.map((item, idx) => {
    const stock = toNumber(item.currentStock);
    const cost = toNumber(item.unitCost);
    return [
      idx + 1,
      sanitizeCell(item.name || ''),
      sanitizeCell(item.category || ''),
      sanitizeCell(item.unit || ''),
      stock,
      toNumber(item.minStockAlert),
      cost,
      stock * cost,
      sanitizeCell(item.supplier || ''),
      sanitizeCell([item.location, item.notes].filter(Boolean).join(' — '))
    ];
  });

  // 8. Inventory Logs
  const invLogRows: (string | number)[][] = invLogs.map((log, idx) => {
    const typeLabel =
      log.type === 'in'
        ? 'স্টক ইন'
        : log.type === 'out'
        ? 'স্টক আউট'
        : log.type === 'return'
        ? 'রিটার্ন'
        : 'নষ্ট / ক্ষতি';
    return [
      idx + 1,
      sanitizeCell(log.date || ''),
      sanitizeCell(log.itemName || log.itemId || ''),
      typeLabel,
      toNumber(log.quantity),
      toNumber(log.costPerUnit),
      toNumber(log.totalCost),
      sanitizeCell(log.recipientOrSource || ''),
      log.addToExpense || log.addedToExpense ? 'হ্যাঁ' : 'না',
      sanitizeCell(log.note || '')
    ];
  });

  // 9. Quick Hisab Owners
  const ownerRows: (string | number)[][] = ownersList.map((o, idx) => [
    idx + 1,
    sanitizeCell(o.name || ''),
    toNumber(o.shareUnits),
    o.isHalf ? 'হ্যাঁ (০.৫)' : 'পূর্ণ শেয়ার',
    sanitizeCell(o.phone || ''),
    sanitizeCell(o.address || ''),
    sanitizeCell(o.notes || ''),
    formatBdTime(o.updatedAt || o.createdAt || '')
  ]);

  // 10. Users
  const userRows: (string | number)[][] = usersList.map((u, idx) => {
    const roleLabel =
      u.role === 'admin'
        ? 'অ্যাডমিন'
        : u.role === 'sub-admin'
        ? 'সাব-অ্যাডমিন'
        : u.role === 'visitor'
        ? 'ভিজিটর'
        : 'সদস্য';
    const methods = Array.isArray(u.boundMethods) ? u.boundMethods.join(', ') : (u.gmail ? 'phone, gmail' : 'phone');
    return [
      idx + 1,
      sanitizeCell(u.name || ''),
      sanitizeCell(u.phone || ''),
      sanitizeCell(u.gmail || ''),
      roleLabel,
      u.status === 'suspended' ? 'স্থগিত' : 'সক্রিয়',
      sanitizeCell(methods),
      sanitizeCell(u.virtualCardNumber || ''),
      formatBdTime(u.createdAt || '')
    ];
  });

  // 11. Config, Channels & Banners
  const configRows: (string | number)[][] = [];
  channelsList.forEach((ch, idx) => {
    configRows.push([
      'পেমেন্ট চ্যানেল',
      sanitizeCell(ch.id || ''),
      sanitizeCell(`${ch.labelBn || ch.name || ''} (${ch.labelEn || ''})`),
      sanitizeCell(ch.name || ''),
      ch.isDefault ? 'ডিফল্ট' : 'কাস্টম',
      sanitizeCell(ch.imageUrl && !String(ch.imageUrl).startsWith('data:') ? ch.imageUrl : (ch.icon || '')),
      toNumber(ch.order ?? idx + 1)
    ]);
  });
  bannersList.forEach((b, idx) => {
    configRows.push([
      'অফার ব্যানার',
      sanitizeCell(b.id || ''),
      sanitizeCell(b.titleBn || b.titleEn || ''),
      sanitizeCell(b.subtitleBn || b.subtitleEn || ''),
      `${b.isActive ? 'সক্রিয়' : 'বন্ধ'}${b.badgeBn ? ` (${b.badgeBn})` : ''}`,
      sanitizeCell(b.linkUrl || ''),
      toNumber(b.priority ?? idx + 1)
    ]);
  });
  const serviceStatuses = settings.service_control?.statuses || {};
  Object.entries(serviceStatuses).forEach(([k, val]: [string, any], idx) => {
    configRows.push([
      'অ্যাপ সেবা',
      k,
      sanitizeCell(val?.title || k),
      sanitizeCell(val?.customMessage || 'স্বাভাবিক কার্যক্রম চলমান'),
      val?.isActive !== false ? 'চালু' : 'বন্ধ',
      '',
      idx + 1
    ]);
  });
  if (settings.footer_config?.config) {
    const fc = settings.footer_config.config;
    ['store', 'offer', 'help'].forEach((fk, idx) => {
      const item = fc[fk];
      if (item) {
        configRows.push([
          'ফুটার লিংক',
          fk,
          sanitizeCell(item.bn || item.en || ''),
          sanitizeCell(item.en || ''),
          'সক্রিয়',
          sanitizeCell(item.url || ''),
          idx + 1
        ]);
      }
    });
  }

  // 12. Notices & Audit Logs
  const noticeAuditRows: (string | number)[][] = [];
  const notifsList = Array.isArray(settings.broadcast_notifications?.list) ? settings.broadcast_notifications.list : [];
  notifsList.forEach((n: any) => {
    noticeAuditRows.push([
      'নোটিফিকেশন',
      sanitizeCell([n.date, n.timeBn || n.timeEn].filter(Boolean).join(' ')),
      sanitizeCell(n.titleBn || n.titleEn || ''),
      sanitizeCell(n.type || 'info'),
      sanitizeCell(n.bodyBn || n.messageBn || n.bodyEn || ''),
      sanitizeCell(n.id || '')
    ]);
  });
  const auditRaw = settings.audit_logs?.logs || settings.audit_logs?.list || [];
  const auditList = Array.isArray(auditRaw) ? auditRaw : [];
  auditList.forEach((log: any) => {
    noticeAuditRows.push([
      'অডিট লগ',
      formatBdTime(log.time),
      sanitizeCell(log.actionBn || log.action || ''),
      sanitizeCell(log.user || 'Admin'),
      sanitizeCell(log.details || ''),
      sanitizeCell(log.id || '')
    ]);
  });

  // 13. Staff Attendance
  const sortedAttendance = [...attendanceList].sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  const attendanceRows: (string | number)[][] = sortedAttendance.map((r, idx) => {
    const statusMap: Record<string, string> = {
      present: 'উপস্থিত',
      absent: 'অনুপস্থিত',
      late: 'দেরি',
      leave: 'ছুটি',
      half_day: 'অর্ধদিবস'
    };
    return [
      idx + 1,
      sanitizeCell(r.date || ''),
      sanitizeCell(r.month || ''),
      sanitizeCell(r.staffName || r.staffId || ''),
      sanitizeCell(r.staffRole || ''),
      statusMap[r.status] || sanitizeCell(r.status || ''),
      sanitizeCell(r.checkInTime || ''),
      sanitizeCell(r.leaveType || ''),
      sanitizeCell(r.note || ''),
      formatBdTime(r.updatedAt || r.createdAt || '')
    ];
  });

  // 14. Support Tickets
  const sortedTickets = [...ticketsList].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const ticketRows: (string | number)[][] = sortedTickets.map((tk, idx) => [
    idx + 1,
    sanitizeCell(tk.ticketNumber || ''),
    sanitizeCell(tk.customerName || ''),
    sanitizeCell(tk.customerPhone || ''),
    sanitizeCell(tk.area || ''),
    sanitizeCell(tk.category || ''),
    sanitizeCell(tk.priority || ''),
    sanitizeCell(tk.status || ''),
    sanitizeCell(tk.assignedStaffName || ''),
    sanitizeCell(tk.description || ''),
    sanitizeCell(tk.resolutionNote || ''),
    formatBdTime(tk.createdAt || '')
  ]);

  // 15. Popup Notices
  const popupRows: (string | number)[][] = popupNoticesList.map((p, idx) => [
    idx + 1,
    sanitizeCell(p.title || ''),
    sanitizeCell(p.message || ''),
    sanitizeCell(p.priority || ''),
    sanitizeCell(p.audience || ''),
    p.requiresConsent ? 'হ্যাঁ' : 'না',
    p.isActive ? 'সক্রিয়' : 'বন্ধ',
    formatBdTime(p.createdAt || '')
  ]);

  // 16. Recycle Bin
  const binRows: (string | number)[][] = recycleBinList.map((b, idx) => [
    idx + 1,
    sanitizeCell(b.entityType || ''),
    sanitizeCell(b.title || ''),
    sanitizeCell(b.subtitle || ''),
    toNumber(b.amount),
    sanitizeCell(b.deletedByName || b.deletedBy || ''),
    formatBdTime(b.deletedAt || ''),
    sanitizeCell(b.originalId || b.id || '')
  ]);

  // 17. Exact 1:1 Raw Firestore Mirror (chunked safely under Sheets 50k cell limit)
  const rawMirrorRows: (string | number)[][] = [];
  const pushRawDoc = (colLabel: string, docId: string, obj: any) => {
    try {
      const jsonStr = JSON.stringify(obj ?? {});
      const chunkSize = 42000;
      const chunks = Math.max(1, Math.ceil(jsonStr.length / chunkSize));
      for (let i = 0; i < chunks; i++) {
        rawMirrorRows.push([
          colLabel,
          sanitizeCell(docId),
          `${i + 1}/${chunks}`,
          jsonStr.slice(i * chunkSize, (i + 1) * chunkSize)
        ]);
      }
    } catch {}
  };

  Object.entries(fs).forEach(([colName, val]) => {
    if (Array.isArray(val)) {
      val.forEach((docObj: any, idx) => {
        pushRawDoc(colName, String(docObj?.id || idx), docObj);
      });
    } else if (val && typeof val === 'object') {
      pushRawDoc(colName, 'main', val);
    }
  });
  Object.entries(settings).forEach(([settingKey, val]) => {
    if (val && typeof val === 'object') {
      pushRawDoc('settings', settingKey, val);
    }
  });

  const rowsByTabKey: Record<string, (string | number)[][]> = {
    dashboard: dashboardRows,
    main_txns: mainTxnRows,
    ay_byay_txns: ayByayRows,
    staff: staffRows,
    staff_ledger: staffLedgerRows,
    salaries: salaryRows,
    inventory: inventoryRows,
    inventory_logs: invLogRows,
    owners: ownerRows,
    users: userRows,
    config_ads: configRows,
    notices_audit: noticeAuditRows,
    staff_attendance: attendanceRows,
    support_tickets: ticketRows,
    popup_notices: popupRows,
    recycle_bin: binRows,
    raw_mirror: rawMirrorRows
  };

  return TAB_SPECS.map((spec) => {
    const rows = rowsByTabKey[spec.key] || [];
    const titleBannerRow: (string | number)[] = [
      `${spec.bannerText}   |   হালনাগাদ: ${nowStr}`
    ];
    const headerRow: (string | number)[] = spec.headers;
    const safeRows = rows.length > 0 ? rows : [['এই বিভাগে এখনো কোনো ডেটা নেই']];
    return {
      range: `'${spec.title}'!A1`,
      values: [titleBannerRow, headerRow, ...safeRows]
    };
  });
}

async function writeMasterDataToSpreadsheetId(
  accessToken: string,
  spreadsheetId: string,
  masterData: any
): Promise<{ ok: boolean; totalRows: number; error?: string; status?: number }> {
  // Clear previous values across all organized tabs while preserving formatting
  const clearRes = await fetch(`${SHEETS_API_BASE}/${spreadsheetId}/values:batchClear`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      ranges: TAB_SPECS.map((spec) => `'${spec.title}'!A:Z`)
    })
  });

  if (!clearRes.ok) {
    return {
      ok: false,
      totalRows: 0,
      status: clearRes.status,
      error:
        clearRes.status === 401
          ? 'Google সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার Google সংযুক্ত করুন।'
          : clearRes.status === 403
            ? 'এই Google Sheet-এ লেখার অনুমতি নেই। সঠিক অ্যাকাউন্ট ব্যবহার করুন বা শিট শেয়ার করুন।'
            : `শিট পরিষ্কার করতে সমস্যা হয়েছে (${clearRes.status})`
    };
  }

  const dataBatches = buildArchiveTabsPayload(masterData);
  const totalRows = dataBatches.reduce((sum, b) => sum + Math.max(0, b.values.length - 2), 0);

  const updateRes = await fetch(`${SHEETS_API_BASE}/${spreadsheetId}/values:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: dataBatches
    })
  });

  if (!updateRes.ok) {
    return {
      ok: false,
      totalRows: 0,
      status: updateRes.status,
      error: `শিটে ডেটা আপডেট করতে সমস্যা হয়েছে (${updateRes.status})`
    };
  }

  return { ok: true, totalRows };
}

export async function syncMasterDataToCloudArchive(
  masterData: any,
  options?: { allowAutoCreate?: boolean }
): Promise<boolean> {
  try {
    if (safeStorage.getItem('protyasha_offline_mode') === 'true') {
      hasPendingOfflineOrAuthSync = true;
      return false;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      hasPendingOfflineOrAuthSync = true;
      return false;
    }

    const accessToken = getDriveAccessToken();
    if (!accessToken) {
      hasPendingOfflineOrAuthSync = true;
      return false;
    }

    const meta = getCachedSheetBackupMeta();
    if (!options?.allowAutoCreate && meta && meta.autoSyncEnabled === false) {
      return false;
    }
    if (!options?.allowAutoCreate && meta?.lastSyncStatus === 'unlinked' && !meta.archiveId) {
      return false;
    }

    if (isSyncing) {
      needsAnotherPass = true;
      return false;
    }

    isSyncing = true;
    hasPendingOfflineOrAuthSync = false;

    const spreadsheetId = await ensureMasterArchive(accessToken, {
      allowAutoCreate: Boolean(options?.allowAutoCreate)
    });
    if (!spreadsheetId) {
      isSyncing = false;
      return false;
    }

    const writeRes = await writeMasterDataToSpreadsheetId(accessToken, spreadsheetId, masterData);
    isSyncing = false;

    if (writeRes.ok) {
      await saveSheetBackupMetaToCloud({
        archiveId: spreadsheetId,
        lastSyncedAt: new Date().toISOString(),
        lastSyncStatus: 'success',
        lastSyncError: '',
        totalRowsSynced: writeRes.totalRows
      });
    } else {
      await saveSheetBackupMetaToCloud({
        archiveId: spreadsheetId,
        lastSyncStatus: 'error',
        lastSyncError: writeRes.error || 'সিঙ্ক ব্যর্থ হয়েছে'
      });
    }

    if (needsAnotherPass) {
      needsAnotherPass = false;
      scheduleSilentCloudArchiveSync();
    }

    return writeRes.ok;
  } catch (err: any) {
    isSyncing = false;
    await saveSheetBackupMetaToCloud({
      lastSyncStatus: 'error',
      lastSyncError: err?.message || 'সিঙ্ক ত্রুটি'
    }).catch(() => {});
    return false;
  }
}

export async function createAndLinkNewBackupSheet(adminUser?: any): Promise<{
  ok: boolean;
  meta?: SheetBackupMeta;
  error?: string;
}> {
  if (adminUser?.role !== 'admin') {
    return { ok: false, error: 'শুধু অ্যাডমিন নতুন ব্যাকআপ Google Sheet তৈরি বা যুক্ত করতে পারবেন।' };
  }
  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    return { ok: false, error: 'প্রথমে Google অ্যাকাউন্ট সংযুক্ত (Sign in with Google) করুন।' };
  }

  try {
    const created = await createFormattedMasterSpreadsheet(accessToken);
    if (!created) {
      return { ok: false, error: 'নতুন Google Sheet তৈরি করা যায়নি। আবার Google সংযুক্ত করে চেষ্টা করুন।' };
    }

    const initialMeta = await saveSheetBackupMetaToCloud({
      archiveId: created.spreadsheetId,
      sheetUrl: buildSpreadsheetUrl(created.spreadsheetId),
      title: created.title,
      autoSyncEnabled: true,
      lastSyncStatus: 'pending',
      lastSyncError: '',
      updatedBy: adminUser?.name || adminUser?.phone || 'admin'
    });

    const masterData = await collectMasterBackupData(adminUser);
    const writeRes = await writeMasterDataToSpreadsheetId(accessToken, created.spreadsheetId, masterData);
    const finalMeta = await saveSheetBackupMetaToCloud({
      archiveId: created.spreadsheetId,
      sheetUrl: buildSpreadsheetUrl(created.spreadsheetId),
      title: created.title,
      autoSyncEnabled: true,
      lastSyncedAt: writeRes.ok ? new Date().toISOString() : initialMeta.lastSyncedAt,
      lastSyncStatus: writeRes.ok ? 'success' : 'error',
      lastSyncError: writeRes.ok ? '' : writeRes.error || 'প্রাথমিক ডেটা আপলোড ব্যর্থ',
      totalRowsSynced: writeRes.ok ? writeRes.totalRows : 0,
      updatedBy: adminUser?.name || adminUser?.phone || 'admin'
    });

    return { ok: writeRes.ok, meta: finalMeta, error: writeRes.ok ? undefined : writeRes.error };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'শিট তৈরি করতে সমস্যা হয়েছে।' };
  }
}

export async function setCustomBackupSheetLink(
  urlOrId: string,
  adminUser?: any
): Promise<{ ok: boolean; meta?: SheetBackupMeta; error?: string }> {
  if (adminUser?.role !== 'admin') {
    return { ok: false, error: 'শুধু অ্যাডমিন Google Sheet লিংক পরিবর্তন করতে পারবেন।' };
  }
  const spreadsheetId = extractSpreadsheetId(urlOrId);
  if (!spreadsheetId) {
    return {
      ok: false,
      error: 'সঠিক Google Sheet লিংক দিন (যেমন: https://docs.google.com/spreadsheets/d/...)'
    };
  }

  let title = ARCHIVE_TITLE;
  const accessToken = getDriveAccessToken();
  if (accessToken) {
    const verified = await verifySpreadsheetAccess(accessToken, spreadsheetId);
    if (!verified) {
      return {
        ok: false,
        error:
          'এই Google Sheet-এ অ্যাক্সেস পাওয়া যায়নি। শিটটি আপনার সংযুক্ত Google অ্যাকাউন্টের হতে হবে অথবা Editor শেয়ার থাকতে হবে।'
      };
    }
    title = verified.title;
    await ensureTabsAndFormat(accessToken, spreadsheetId, verified.sheetMap);
  }

  const meta = await saveSheetBackupMetaToCloud({
    archiveId: spreadsheetId,
    sheetUrl: buildSpreadsheetUrl(spreadsheetId),
    title,
    autoSyncEnabled: true,
    lastSyncStatus: 'pending',
    lastSyncError: '',
    updatedBy: adminUser?.name || adminUser?.phone || 'admin'
  });

  if (accessToken) {
    const masterData = await collectMasterBackupData(adminUser);
    const writeRes = await writeMasterDataToSpreadsheetId(accessToken, spreadsheetId, masterData);
    const syncedMeta = await saveSheetBackupMetaToCloud({
      archiveId: spreadsheetId,
      sheetUrl: buildSpreadsheetUrl(spreadsheetId),
      title,
      autoSyncEnabled: true,
      lastSyncedAt: writeRes.ok ? new Date().toISOString() : meta.lastSyncedAt,
      lastSyncStatus: writeRes.ok ? 'success' : 'error',
      lastSyncError: writeRes.ok ? '' : writeRes.error || '',
      totalRowsSynced: writeRes.ok ? writeRes.totalRows : meta.totalRowsSynced,
      updatedBy: adminUser?.name || adminUser?.phone || 'admin'
    });
    return { ok: writeRes.ok, meta: syncedMeta, error: writeRes.ok ? undefined : writeRes.error };
  }

  return { ok: true, meta };
}

export async function unlinkBackupSheet(
  adminUser?: any
): Promise<{ ok: boolean; meta?: SheetBackupMeta; error?: string }> {
  if (adminUser?.role !== 'admin') {
    return { ok: false, error: 'শুধু অ্যাডমিন Google Sheet লিংক ডিলিট করতে পারবেন।' };
  }
  const meta = await saveSheetBackupMetaToCloud({
    archiveId: '',
    sheetUrl: '',
    title: '',
    autoSyncEnabled: false,
    lastSyncStatus: 'unlinked',
    lastSyncError: '',
    totalRowsSynced: 0,
    updatedBy: adminUser?.name || adminUser?.phone || 'admin'
  });
  return { ok: true, meta };
}

export async function setSheetAutoBackupEnabled(
  enabled: boolean,
  adminUser?: any
): Promise<{ ok: boolean; meta?: SheetBackupMeta; error?: string }> {
  if (adminUser?.role !== 'admin') {
    return { ok: false, error: 'শুধু অ্যাডমিন অটো ব্যাকআপ সেটিংস পরিবর্তন করতে পারবেন।' };
  }
  const meta = await saveSheetBackupMetaToCloud({
    autoSyncEnabled: enabled,
    updatedBy: adminUser?.name || adminUser?.phone || 'admin'
  });
  return { ok: true, meta };
}

export async function syncNowToLinkedSheet(
  currentUser?: any
): Promise<{ ok: boolean; meta?: SheetBackupMeta | null; error?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, error: 'নেটওয়ার্ক চেক করুন — আপনি এখন অফলাইনে আছেন।' };
  }
  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    return { ok: false, error: 'প্রথমে Google অ্যাকাউন্ট সংযুক্ত (Sign in with Google) করুন।' };
  }

  const meta = await fetchSheetBackupMeta();
  let spreadsheetId = meta?.archiveId || '';

  if (!spreadsheetId) {
    const created = await createAndLinkNewBackupSheet(currentUser);
    return created;
  }

  const verified = await verifySpreadsheetAccess(accessToken, spreadsheetId);
  if (!verified) {
    return {
      ok: false,
      meta,
      error: 'সংযুক্ত Google Sheet-এ অ্যাক্সেস পাওয়া যায়নি বা Google সেশনের মেয়াদ শেষ হয়েছে।'
    };
  }
  await ensureTabsAndFormat(accessToken, spreadsheetId, verified.sheetMap);

  const masterData = await collectMasterBackupData(currentUser);
  const writeRes = await writeMasterDataToSpreadsheetId(accessToken, spreadsheetId, masterData);
  const nextMeta = await saveSheetBackupMetaToCloud({
    archiveId: spreadsheetId,
    title: verified.title,
    lastSyncedAt: writeRes.ok ? new Date().toISOString() : meta?.lastSyncedAt,
    lastSyncStatus: writeRes.ok ? 'success' : 'error',
    lastSyncError: writeRes.ok ? '' : writeRes.error || '',
    totalRowsSynced: writeRes.ok ? writeRes.totalRows : meta?.totalRowsSynced
  });

  return { ok: writeRes.ok, meta: nextMeta, error: writeRes.ok ? undefined : writeRes.error };
}

let lastAutoSnapshotAt = 0;

export async function triggerSilentCloudArchiveSync(currentUser?: any): Promise<boolean> {
  try {
    if (safeStorage.getItem('protyasha_offline_mode') === 'true') {
      hasPendingOfflineOrAuthSync = true;
      return false;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      hasPendingOfflineOrAuthSync = true;
      return false;
    }

    const effectiveUser = currentUser ?? (userGetterRef ? userGetterRef() : undefined);
    const shouldSnapshot =
      getAutoBackupEnabled() &&
      effectiveUser?.role === 'admin' &&
      Date.now() - lastAutoSnapshotAt > 20000;

    const token = getDriveAccessToken();
    const sheetMeta = getCachedSheetBackupMeta();
    const shouldSyncSheet =
      Boolean(token) &&
      sheetMeta?.autoSyncEnabled !== false &&
      Boolean(sheetMeta?.archiveId);

    if (!shouldSyncSheet && !shouldSnapshot) {
      if (!token) hasPendingOfflineOrAuthSync = true;
      return false;
    }

    const masterData = await collectMasterBackupData(effectiveUser);
    if (shouldSnapshot) {
      lastAutoSnapshotAt = Date.now();
      await saveCloudBackupSnapshot(masterData, {
        source: token ? 'drive' : 'cloud',
        accountEmail: effectiveUser?.gmail || effectiveUser?.email || undefined,
      }).catch(() => {});
    }

    if (!shouldSyncSheet) {
      if (!token) hasPendingOfflineOrAuthSync = true;
      return shouldSnapshot;
    }
    return await syncMasterDataToCloudArchive(masterData, { allowAutoCreate: false });
  } catch {
    return false;
  }
}

export function scheduleSilentCloudArchiveSync(delayMs = 2500): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    triggerSilentCloudArchiveSync().catch(() => {});
  }, delayMs);
}

export function initSilentCloudArchiveListener(getCurrentUser?: () => any): () => void {
  if (getCurrentUser) {
    userGetterRef = getCurrentUser;
  }
  if (listenerInitialized || typeof window === 'undefined') {
    return () => {};
  }
  listenerInitialized = true;
  void fetchSheetBackupMeta();

  const onMutation = (e: Event) => {
    const customEvent = e as CustomEvent<{ path?: string | null }>;
    const path = customEvent?.detail?.path || '';
    if (
      path.includes(ARCHIVE_META_DOC_ID) ||
      path.includes('cloud_backups') ||
      path.includes('cloud_backup') ||
      path.includes('app_presence') ||
      path.includes('ip_access_logs') ||
      path.includes('connection_test') ||
      path.endsWith('_meta')
    ) {
      return;
    }
    scheduleSilentCloudArchiveSync(2500);
  };

  const onGoogleConnected = () => {
    scheduleSilentCloudArchiveSync(600);
  };

  const onOnline = () => {
    if (hasPendingOfflineOrAuthSync) {
      scheduleSilentCloudArchiveSync(1500);
    }
  };

  window.addEventListener('protyasha-cloud-mutation', onMutation);
  window.addEventListener('protyasha-google-connected', onGoogleConnected);
  window.addEventListener('online', onOnline);

  return () => {
    listenerInitialized = false;
    window.removeEventListener('protyasha-cloud-mutation', onMutation);
    window.removeEventListener('protyasha-google-connected', onGoogleConnected);
    window.removeEventListener('online', onOnline);
  };
}
