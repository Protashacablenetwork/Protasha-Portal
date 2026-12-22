import { safeStorage } from './safeStorage';

export const OFFLINE_SYNC_QUEUE_KEY = 'protyasha_offline_sync_queue';
export const OFFLINE_QUEUE_CHANGED_EVENT = 'protyasha-offline-queue-changed';
export const OFFLINE_ENTRY_QUEUED_EVENT = 'protyasha-offline-entry-queued';
export const OFFLINE_SYNC_COMPLETE_EVENT = 'protyasha-offline-sync-complete';

export interface OfflineQueuedMutation {
  key: string;
  op: 'set' | 'delete';
  path: string;
  segments: string[];
  useStaffDb: boolean;
  data?: any;
  merge?: boolean;
  createdAt: number;
  attempts: number;
}

export interface OfflineFlushResult {
  flushedCount: number;
  remainingCount: number;
  hadQuotaError: boolean;
  stoppedOffline: boolean;
}

export function isDeviceEffectivelyOffline(): boolean {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return true;
    }
    if (safeStorage.getItem('protyasha_offline_mode') === 'true') {
      return true;
    }
  } catch {}
  return false;
}

function readQueue(): OfflineQueuedMutation[] {
  try {
    const raw = safeStorage.getItem(OFFLINE_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OfflineQueuedMutation =>
        Boolean(item && typeof item.path === 'string' && Array.isArray(item.segments) && item.segments.length >= 2)
    );
  } catch {
    return [];
  }
}

function writeQueue(items: OfflineQueuedMutation[]): void {
  try {
    if (items.length === 0) {
      safeStorage.removeItem(OFFLINE_SYNC_QUEUE_KEY);
    } else {
      // Keep the most recent 250 queued writes safely bounded
      const bounded = items.slice(-250);
      safeStorage.setCriticalItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(bounded));
    }
  } catch {}
  emitQueueChanged(items.length);
}

function emitQueueChanged(count: number): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_CHANGED_EVENT, { detail: { count } }));
    }
  } catch {}
}

export function getOfflineQueueItems(): OfflineQueuedMutation[] {
  return readQueue();
}

export function getOfflineQueueCount(): number {
  return readQueue().length;
}

export function clearOfflineSyncQueue(): void {
  writeQueue([]);
}

export function enqueueOfflineWrite(params: {
  op: 'set' | 'delete';
  path: string;
  useStaffDb: boolean;
  data?: any;
  merge?: boolean;
}): number {
  const cleanPath = String(params.path || '').replace(/^\/+|\/+$/g, '');
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length < 2) return getOfflineQueueCount();

  const key = `${params.useStaffDb ? 'staff' : 'main'}:${cleanPath}`;
  const current = readQueue();
  const nextItem: OfflineQueuedMutation = {
    key,
    op: params.op,
    path: cleanPath,
    segments,
    useStaffDb: params.useStaffDb,
    data: params.op === 'set' ? params.data : undefined,
    merge: params.op === 'set' ? Boolean(params.merge) : undefined,
    createdAt: Date.now(),
    attempts: 0
  };

  // Deduplicate by document path so repeated offline edits keep the latest state
  const existingIdx = current.findIndex((i) => i.key === key);
  let next: OfflineQueuedMutation[];
  if (existingIdx >= 0) {
    const prev = current[existingIdx];
    const mergedData =
      nextItem.op === 'set' && nextItem.merge && prev.op === 'set' && prev.data && typeof prev.data === 'object'
        ? { ...prev.data, ...nextItem.data }
        : nextItem.data;
    next = [...current];
    next[existingIdx] = {
      ...nextItem,
      data: mergedData
    };
  } else {
    next = [...current, nextItem];
  }

  writeQueue(next);

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(OFFLINE_ENTRY_QUEUED_EVENT, {
          detail: { path: cleanPath, op: params.op, count: next.length }
        })
      );
    }
  } catch {}

  return next.length;
}

export function subscribeOfflineQueue(listener: (count: number) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => {
    const count = Number((e as CustomEvent)?.detail?.count);
    listener(Number.isFinite(count) ? count : getOfflineQueueCount());
  };
  window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, handler);
}

/**
 * Merges pending offline queued writes for a specific top-level collection
 * into an incoming snapshot array so entries made offline never temporarily disappear
 * before the reconnect queue finishes uploading.
 */
export function mergePendingCollectionDocs<T extends { id: string }>(
  collectionName: string,
  incomingDocs: T[],
  normalize?: (raw: any, id: string) => T | null
): T[] {
  const pending = readQueue().filter(
    (item) => item.segments.length === 2 && item.segments[0] === collectionName
  );
  if (pending.length === 0) return incomingDocs;

  const map = new Map<string, T>();
  for (const item of incomingDocs) {
    if (item?.id) map.set(String(item.id), item);
  }

  for (const mut of pending) {
    const docId = String(mut.segments[1]);
    if (mut.op === 'delete') {
      map.delete(docId);
    } else if (mut.op === 'set' && mut.data) {
      const normalized = normalize ? normalize(mut.data, docId) : ({ ...mut.data, id: docId } as T);
      if (normalized) {
        const existing = map.get(docId);
        map.set(docId, mut.merge && existing ? { ...existing, ...normalized } : normalized);
      }
    }
  }

  return Array.from(map.values());
}

export async function flushOfflineQueueWithExecutor(
  execute: (item: OfflineQueuedMutation) => Promise<void>,
  classifyError: (err: unknown) => 'offline' | 'quota' | 'fatal'
): Promise<OfflineFlushResult> {
  if (isDeviceEffectivelyOffline()) {
    return {
      flushedCount: 0,
      remainingCount: getOfflineQueueCount(),
      hadQuotaError: false,
      stoppedOffline: true
    };
  }

  const snapshot = readQueue();
  if (snapshot.length === 0) {
    return {
      flushedCount: 0,
      remainingCount: 0,
      hadQuotaError: false,
      stoppedOffline: false
    };
  }

  let flushedCount = 0;
  let hadQuotaError = false;
  let stoppedOffline = false;
  const succeededKeys = new Set<string>();
  const succeededTimestamps = new Map<string, number>();

  for (const item of snapshot) {
    if (isDeviceEffectivelyOffline()) {
      stoppedOffline = true;
      break;
    }
    try {
      await execute(item);
      succeededKeys.add(item.key);
      succeededTimestamps.set(item.key, item.createdAt);
      flushedCount += 1;
    } catch (err) {
      const kind = classifyError(err);
      if (kind === 'offline') {
        stoppedOffline = true;
        break;
      }
      if (kind === 'quota') {
        hadQuotaError = true;
        break;
      }
      // Drop permanently rejected/malformed mutations after 3 online attempts so they don't block the queue forever
      if (item.attempts >= 2 && !isDeviceEffectivelyOffline()) {
        succeededKeys.add(item.key);
        succeededTimestamps.set(item.key, item.createdAt);
      }
    }
  }

  // Re-read queue in case new mutations arrived during async flush
  const latest = readQueue();
  const deviceOfflineNow = isDeviceEffectivelyOffline();
  const remaining = latest
    .filter((item) => {
      if (!succeededKeys.has(item.key)) return true;
      const flushedTs = succeededTimestamps.get(item.key) || 0;
      return item.createdAt > flushedTs;
    })
    .map((item) =>
      hadQuotaError || deviceOfflineNow ? item : { ...item, attempts: item.attempts + 1 }
    );

  writeQueue(remaining);

  if (flushedCount > 0 && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, {
          detail: { flushedCount, remainingCount: remaining.length }
        })
      );
    } catch {}
  }

  return {
    flushedCount,
    remainingCount: remaining.length,
    hadQuotaError,
    stoppedOffline
  };
}
