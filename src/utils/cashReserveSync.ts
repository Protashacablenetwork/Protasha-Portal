import { doc } from 'firebase/firestore';
import { Transaction } from '../portals/ayByay/types';
import {
  getMonthBengaliName,
  getNextMonthKey,
  getTransactionMonth
} from '../portals/ayByay/data/categories';
import { safeDeleteDoc, safeSetDoc, staffDb } from './firebase';
import { safeStorage } from './safeStorage';

export const CASH_RESERVE_INCOME_CATEGORY = 'ক্যাশ রিজার্ভ (পূর্ববর্তী মাস)';
const DISMISSED_AUTO_TX_STORAGE_KEY = 'ay_byay_dismissed_auto_tx';

export interface CashReserveRecordLike {
  amount: number;
  note?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export function getCashReserveTxId(sourceMonthKey: string): string {
  const clean = String(sourceMonthKey || '').replace(/[^a-zA-Z0-9_-]/g, '-');
  return `tx-cash-reserve-${clean}`;
}

export function isCashReserveTxId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith('tx-cash-reserve-');
}

export function readDismissedAutoTxMap(): Record<string, number> {
  try {
    const raw = safeStorage.getItem(DISMISSED_AUTO_TX_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeDismissedAutoTxMap(map: Record<string, number>): void {
  try {
    safeStorage.setItem(DISMISSED_AUTO_TX_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

export function clearDismissedAutoTx(txId: string): void {
  const map = readDismissedAutoTxMap();
  if (txId in map) {
    delete map[txId];
    writeDismissedAutoTxMap(map);
  }
}

export function buildCashReserveIncomeTransaction(
  sourceMonthKey: string,
  entry: CashReserveRecordLike,
  existingTx?: Partial<Transaction> | null,
  actorGmail?: string | null
): Transaction {
  const nextMonthKey = getNextMonthKey(sourceMonthKey);
  const amount = Math.max(0, Math.round(Number(entry.amount) || 0));
  const sourceMonthBn = getMonthBengaliName(sourceMonthKey);
  const nextMonthBn = getMonthBengaliName(nextMonthKey);
  const noteTrimmed = (entry.note || '').trim();
  const txId = getCashReserveTxId(sourceMonthKey);

  const note = `কুইক হিসাব ও লভ্যাংশ ড্যাশবোর্ড (${sourceMonthBn}) থেকে রাখা এডমিন ক্যাশ রিজার্ভ পরবর্তী মাস ${nextMonthBn}-এ আয় হিসেবে স্বয়ংক্রিয় এন্ট্রি${noteTrimmed ? ` • কারণ: ${noteTrimmed}` : ''}`.slice(0, 4900);

  const recordedBy = String(entry.updatedBy || existingTx?.recordedBy || 'এডমিন').slice(0, 128);
  const gmailCandidate = actorGmail || existingTx?.recordedByGmail || undefined;
  const recordedByGmail = gmailCandidate ? String(gmailCandidate).slice(0, 200) : undefined;

  const existingDateValid =
    existingTx?.date && getTransactionMonth(existingTx.date) === nextMonthKey;

  return {
    id: txId,
    type: 'income',
    description: `${sourceMonthBn} মাসের এডমিন ক্যাশ রিজার্ভ`.slice(0, 490),
    category: CASH_RESERVE_INCOME_CATEGORY,
    amount,
    date: existingDateValid ? String(existingTx?.date) : `${nextMonthKey}-01`,
    paymentMethod: existingTx?.paymentMethod || 'নগদ (Cash)',
    note,
    recordedBy,
    ...(recordedByGmail ? { recordedByGmail } : {}),
    source: 'ay-byay',
    createdAt: existingTx?.createdAt || new Date().toISOString()
  };
}

function updateCachedAyByayTransactions(
  updater: (prev: Transaction[]) => Transaction[]
): Transaction[] {
  let nextList: Transaction[] = [];
  try {
    const raw = safeStorage.getItem('isp_cache_txns');
    const prevList: Transaction[] = raw ? JSON.parse(raw) : [];
    const safePrev = Array.isArray(prevList) ? prevList : [];
    nextList = updater(safePrev);
    safeStorage.setItem('isp_cache_txns', JSON.stringify(nextList));
  } catch {}
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aybyay-data-changed', {
          detail: { action: 'cash_reserve_sync', data: nextList }
        })
      );
    }
  } catch {}
  return nextList;
}

export function ensureNextMonthInManagedStorage(nextMonthKey: string): string[] {
  try {
    const raw = safeStorage.getItem('isp_managed_months');
    const existing: string[] = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existing) ? existing : [];
    if (!list.includes(nextMonthKey)) {
      const updated = Array.from(new Set([nextMonthKey, ...list]));
      safeStorage.setItem('isp_managed_months', JSON.stringify(updated));
      return updated;
    }
    return list;
  } catch {
    return [nextMonthKey];
  }
}

export async function syncCashReserveToAyByay(params: {
  sourceMonthKey: string;
  entry: CashReserveRecordLike;
  existingTx?: Partial<Transaction> | null;
  actorGmail?: string | null;
  clearDismissed?: boolean;
}): Promise<{ action: 'upserted' | 'deleted' | 'skipped'; transaction?: Transaction; nextMonthKey: string }> {
  const { sourceMonthKey, entry, existingTx, actorGmail, clearDismissed = false } = params;
  const nextMonthKey = getNextMonthKey(sourceMonthKey);
  const txId = getCashReserveTxId(sourceMonthKey);
  const amount = Math.max(0, Math.round(Number(entry.amount) || 0));

  if (clearDismissed) {
    clearDismissedAutoTx(txId);
  } else {
    const dismissedMap = readDismissedAutoTxMap();
    if (dismissedMap[txId] !== undefined && dismissedMap[txId] === amount) {
      return { action: 'skipped', nextMonthKey };
    }
  }

  if (amount <= 0) {
    updateCachedAyByayTransactions((prev) => prev.filter((t) => t && t.id !== txId));
    try {
      await safeDeleteDoc(doc(staffDb, 'ay_byay_transactions', txId));
    } catch (err) {
      console.warn('Could not delete cleared cash reserve transaction:', err);
    }
    void import('./ayByaySheetSync').then((m) => {
      m.markLocalDeletedId(txId);
      return m.deleteAyByayTransactionInSheet(txId);
    }).catch(() => {});
    return { action: 'deleted', nextMonthKey };
  }

  const payload = buildCashReserveIncomeTransaction(
    sourceMonthKey,
    { ...entry, amount },
    existingTx,
    actorGmail
  );

  ensureNextMonthInManagedStorage(nextMonthKey);
  updateCachedAyByayTransactions((prev) => {
    const filtered = prev.filter((t) => t && t.id !== txId);
    return [payload, ...filtered].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  });

  await safeSetDoc(doc(staffDb, 'ay_byay_transactions', txId), payload).catch(() => {});
  void import('./ayByaySheetSync').then((m) => {
    m.unmarkLocalDeletedId(txId);
    return m.upsertAyByayTransactionToSheet(payload as any);
  }).catch(() => {});
  return { action: 'upserted', transaction: payload, nextMonthKey };
}
