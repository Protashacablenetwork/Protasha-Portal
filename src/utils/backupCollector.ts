import { db, staffDb, safeSetDoc, safeDeleteDoc } from './firebase';
import { collection, doc, getDocs, getDoc } from 'firebase/firestore';
import { safeStorage } from './safeStorage';
import {
  isE2eeSupported,
  openCloudBackupPayload,
  sealCloudBackupPayload
} from './e2eeCrypto';

export interface CloudBackupMeta {
  lastBackupAt: string;
  sizeBytes: number;
  transactionsCount: number;
  notesAndRecordsCount: number;
  staffCount: number;
  totalRecords: number;
  chunkCount: number;
  accountEmail?: string;
  source: 'cloud' | 'drive' | 'local';
  exportedBy?: string;
  isEncrypted?: boolean;
  encryptionAlgo?: string;
  encryptionMode?: 'master' | 'device';
  encryptionKeyId?: string;
  integritySha256?: string;
}

export const LAST_BACKUP_META_KEY = 'protyasha_last_backup_meta';
export const AUTO_BACKUP_ENABLED_KEY = 'protyasha_auto_backup_enabled';
const CLOUD_CHUNK_SIZE = 450000;

export function getAutoBackupEnabled(): boolean {
  try {
    const val = safeStorage.getItem(AUTO_BACKUP_ENABLED_KEY);
    if (val === null || val === undefined || val === '') return true;
    return val === 'true';
  } catch {
    return true;
  }
}

export function setAutoBackupEnabled(enabled: boolean): void {
  try {
    safeStorage.setItem(AUTO_BACKUP_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {}
}

export function getStoredBackupMeta(): CloudBackupMeta | null {
  try {
    const raw = safeStorage.getItem(LAST_BACKUP_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CloudBackupMeta) : null;
  } catch {
    return null;
  }
}

export function saveStoredBackupMeta(meta: CloudBackupMeta): void {
  try {
    safeStorage.setItem(LAST_BACKUP_META_KEY, JSON.stringify(meta));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('protyasha-backup-meta-updated', { detail: meta }));
    }
  } catch {}
}

export async function collectMasterBackupData(currentUser?: any) {
  const readCollection = async (colName: string): Promise<any[]> => {
    try {
      const snap = await getDocs(collection(db, colName));
      const rows: any[] = [];
      snap.forEach((d) => {
        const item = d.data();
        if (item) rows.push({ ...item, id: item.id || d.id });
      });
      return rows;
    } catch (e) {
      console.warn(`Firestore ${colName} read notice:`, e);
      return [];
    }
  };

  const readSettingsDoc = async (docId: string): Promise<any | null> => {
    try {
      const snap = await getDoc(doc(db, 'settings', docId));
      return snap.exists() ? snap.data() : null;
    } catch (e) {
      console.warn(`Firestore settings/${docId} read notice:`, e);
      return null;
    }
  };

  const isSubAdmin = currentUser?.role === 'sub-admin';
  const currentUserId = currentUser?.id || '';

  const [
    cloudStaff,
    cloudSalaries,
    cloudStaffSalaries,
    ayTransactions,
    mainTransactions,
    cloudBanners,
    cloudChannels,
    cloudOwners,
    cloudUsers,
    cloudInventory,
    cloudInventoryLogs,
    cloudTickets,
    cloudAttendance,
    cloudPopupNotices,
    cloudRecycleBin,
    cloudIpLogs,
    cloudPresence,
    cloudSecurityThreats,
    ayConfigSnap,
    serviceControl,
    broadcastNotifications,
    footerConfigDoc,
    adminProfile,
    auditLogsDoc,
    quickHisabSummary,
    systemLockDoc,
    securityBlocklistDoc,
    billManagerSheetsDoc,
    heroCoverDoc,
    loginThemeDoc,
    uiDesignDoc,
    staffAttendanceLinksDoc,
    appVersionDoc,
  ] = await Promise.all([
    readCollection('staff'),
    readCollection('ay_byay_salaries'),
    readCollection('staff_salaries'),
    readCollection('ay_byay_transactions'),
    readCollection('transactions'),
    readCollection('banners'),
    readCollection('channels'),
    readCollection('quick_hisab_owners'),
    isSubAdmin ? Promise.resolve([]) : readCollection('users'),
    readCollection('ay_byay_inventory'),
    readCollection('ay_byay_inventory_logs'),
    readCollection('support_tickets'),
    readCollection('staff_attendance'),
    readCollection('popup_notices'),
    readCollection('recycle_bin'),
    isSubAdmin ? Promise.resolve([]) : readCollection('ip_access_logs'),
    isSubAdmin ? Promise.resolve([]) : readCollection('app_presence'),
    isSubAdmin ? Promise.resolve([]) : readCollection('security_threats'),
    getDoc(doc(staffDb, 'ay_byay_config', 'main'))
      .then((s) => (s.exists() ? s.data() : null))
      .catch(() => null),
    readSettingsDoc('service_control'),
    readSettingsDoc('broadcast_notifications'),
    readSettingsDoc('footer_config'),
    readSettingsDoc('admin_profile'),
    readSettingsDoc('audit_logs'),
    readSettingsDoc('quick_hisab_summary'),
    readSettingsDoc('system_lock'),
    readSettingsDoc('security_blocklist'),
    readSettingsDoc('bill_manager_sheets'),
    readSettingsDoc('hero_cover'),
    readSettingsDoc('login_theme_config'),
    readSettingsDoc('ui_design_config'),
    readSettingsDoc('staff_attendance_links'),
    readSettingsDoc('app_version'),
  ]);

  const filteredStaff = isSubAdmin
    ? cloudStaff.filter((s: any) => s.recordedBy === currentUserId)
    : cloudStaff;

  const salaryMap = new Map<string, any>();
  [...cloudSalaries, ...cloudStaffSalaries].forEach((sal: any) => {
    if (sal && sal.id) {
      if (!isSubAdmin || sal.recordedBy === currentUserId) {
        salaryMap.set(String(sal.id), sal);
      }
    }
  });
  const filteredSalaries = Array.from(salaryMap.values());

  const filteredAyTxns = isSubAdmin
    ? ayTransactions.filter((t: any) => t.recordedBy === currentUserId)
    : ayTransactions;

  const filteredMainTxns = isSubAdmin
    ? mainTransactions.filter((t: any) => t.recordedBy === currentUserId)
    : mainTransactions;

  const filteredInventory = isSubAdmin
    ? cloudInventory.filter((i: any) => i.recordedBy === currentUserId)
    : cloudInventory;

  const filteredInventoryLogs = isSubAdmin
    ? cloudInventoryLogs.filter((l: any) => l.recordedBy === currentUserId)
    : cloudInventoryLogs;

  const notesAndRecordsCount =
    filteredStaff.length +
    filteredSalaries.length +
    cloudOwners.length +
    filteredInventory.length +
    cloudTickets.length +
    cloudAttendance.length +
    cloudPopupNotices.length +
    cloudRecycleBin.length;

  const masterPackage = {
    appName: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক - ক্লাউড মাস্টার ব্যাকআপ',
    backupVersion: '3.2',
    exportedAt: new Date().toISOString(),
    exportedBy: currentUser?.email || currentUser?.gmail || currentUser?.phone || 'admin',
    isPartial: isSubAdmin,
    stats: {
      staffCount: filteredStaff.length,
      salariesCount: filteredSalaries.length,
      transactionsCount: filteredMainTxns.length + filteredAyTxns.length,
      notesAndRecordsCount,
      usersCount: isSubAdmin ? 0 : cloudUsers.length,
      recycleBinCount: cloudRecycleBin.length,
    },
    firestore: {
      staff: filteredStaff,
      ay_byay_salaries: filteredSalaries,
      staff_salaries: cloudStaffSalaries,
      ay_byay_transactions: filteredAyTxns,
      transactions: filteredMainTxns,
      banners: cloudBanners,
      channels: cloudChannels,
      quick_hisab_owners: cloudOwners,
      users: cloudUsers,
      ay_byay_inventory: filteredInventory,
      ay_byay_inventory_logs: filteredInventoryLogs,
      support_tickets: cloudTickets,
      staff_attendance: cloudAttendance,
      popup_notices: cloudPopupNotices,
      recycle_bin: cloudRecycleBin,
      ip_access_logs: cloudIpLogs,
      app_presence: cloudPresence,
      security_threats: cloudSecurityThreats,
      ay_byay_config: ayConfigSnap,
    },
    settings: {
      service_control: serviceControl,
      broadcast_notifications: broadcastNotifications,
      footer_config: footerConfigDoc,
      admin_profile: adminProfile,
      audit_logs: auditLogsDoc,
      quick_hisab_summary: quickHisabSummary,
      system_lock: systemLockDoc,
      security_blocklist: securityBlocklistDoc,
      bill_manager_sheets: billManagerSheetsDoc,
      hero_cover: heroCoverDoc,
      login_theme_config: loginThemeDoc,
      ui_design_config: uiDesignDoc,
      staff_attendance_links: staffAttendanceLinksDoc,
      app_version: appVersionDoc,
    },
    ayByayData: {
      transactions: filteredAyTxns,
      salaries: filteredSalaries,
      staff: filteredStaff,
      inventory: filteredInventory,
      inventoryLogs: filteredInventoryLogs,
      config: ayConfigSnap,
    },
  };

  return masterPackage;
}

export function computeBackupStats(masterData: any, source: 'cloud' | 'drive' | 'local' = 'cloud', accountEmail?: string): CloudBackupMeta {
  const json = JSON.stringify(masterData);
  const sizeBytes = new Blob([json]).size;
  const fs = masterData?.firestore || {};
  const mainCount = Array.isArray(fs.transactions) ? fs.transactions.length : 0;
  const ayCount = Array.isArray(fs.ay_byay_transactions) ? fs.ay_byay_transactions.length : 0;
  const staffCount = Array.isArray(fs.staff) ? fs.staff.length : 0;
  const salariesCount = Array.isArray(fs.ay_byay_salaries) ? fs.ay_byay_salaries.length : 0;
  const ownersCount = Array.isArray(fs.quick_hisab_owners) ? fs.quick_hisab_owners.length : 0;
  const invCount = Array.isArray(fs.ay_byay_inventory) ? fs.ay_byay_inventory.length : 0;
  const ticketCount = Array.isArray(fs.support_tickets) ? fs.support_tickets.length : 0;
  const attCount = Array.isArray(fs.staff_attendance) ? fs.staff_attendance.length : 0;
  const popupCount = Array.isArray(fs.popup_notices) ? fs.popup_notices.length : 0;
  const binCount = Array.isArray(fs.recycle_bin) ? fs.recycle_bin.length : 0;
  const transactionsCount = mainCount + ayCount;
  const notesAndRecordsCount =
    staffCount + salariesCount + ownersCount + invCount + ticketCount + attCount + popupCount + binCount;

  return {
    lastBackupAt: masterData?.exportedAt || new Date().toISOString(),
    sizeBytes,
    transactionsCount,
    notesAndRecordsCount,
    staffCount,
    totalRecords: transactionsCount + notesAndRecordsCount,
    chunkCount: Math.max(1, Math.ceil(json.length / CLOUD_CHUNK_SIZE)),
    accountEmail,
    source,
    exportedBy: masterData?.exportedBy || accountEmail || 'admin',
  };
}

/**
 * Saves the complete master snapshot into Firestore `cloud_backups` chunks so that
 * switching mobile phones or browsers can 1-click restore even without Drive tokens.
 */
export async function saveCloudBackupSnapshot(
  masterData: any,
  options?: { accountEmail?: string; source?: 'cloud' | 'drive' | 'local' }
): Promise<CloudBackupMeta> {
  let serialized = JSON.stringify(masterData);
  let encryptionMeta: {
    isEncrypted: boolean;
    encryptionAlgo?: string;
    encryptionMode?: 'master' | 'device';
    encryptionKeyId?: string;
    integritySha256?: string;
  } = { isEncrypted: false };

  if (isE2eeSupported()) {
    const sealed = await sealCloudBackupPayload(masterData);
    serialized = sealed.serializedEnvelope;
    encryptionMeta = {
      isEncrypted: true,
      encryptionAlgo: sealed.algo,
      encryptionMode: sealed.mode,
      encryptionKeyId: sealed.keyId,
      integritySha256: sealed.integritySha256,
    };
  }

  const chunks: string[] = [];
  for (let i = 0; i < serialized.length; i += CLOUD_CHUNK_SIZE) {
    chunks.push(serialized.slice(i, i + CLOUD_CHUNK_SIZE));
  }
  if (chunks.length === 0) chunks.push('{}');

  const meta: CloudBackupMeta = {
    ...computeBackupStats(masterData, options?.source || 'cloud', options?.accountEmail),
    chunkCount: chunks.length,
    ...encryptionMeta,
  };

  // Read old chunk count to clean up stale tail chunks if backup shrank
  let prevChunkCount = 0;
  try {
    const prevSnap = await getDoc(doc(db, 'cloud_backups', 'latest_meta'));
    if (prevSnap.exists()) {
      prevChunkCount = Number(prevSnap.data()?.chunkCount || 0);
    }
  } catch {}

  for (let idx = 0; idx < chunks.length; idx++) {
    await safeSetDoc(doc(db, 'cloud_backups', `latest_chunk_${idx}`), {
      id: `latest_chunk_${idx}`,
      chunkIndex: idx,
      totalChunks: chunks.length,
      payload: chunks[idx],
      isEncrypted: encryptionMeta.isEncrypted,
      updatedAt: meta.lastBackupAt,
    });
  }

  for (let oldIdx = chunks.length; oldIdx < prevChunkCount; oldIdx++) {
    await safeDeleteDoc(doc(db, 'cloud_backups', `latest_chunk_${oldIdx}`)).catch(() => {});
  }

  await safeSetDoc(doc(db, 'cloud_backups', 'latest_meta'), {
    id: 'latest_meta',
    lastBackupAt: meta.lastBackupAt,
    sizeBytes: meta.sizeBytes,
    transactionsCount: meta.transactionsCount,
    notesAndRecordsCount: meta.notesAndRecordsCount,
    staffCount: meta.staffCount,
    totalRecords: meta.totalRecords,
    chunkCount: chunks.length,
    accountEmail: meta.accountEmail || '',
    source: meta.source,
    exportedBy: meta.exportedBy || 'admin',
    isEncrypted: Boolean(encryptionMeta.isEncrypted),
    encryptionAlgo: encryptionMeta.encryptionAlgo || '',
    encryptionMode: encryptionMeta.encryptionMode || '',
    encryptionKeyId: encryptionMeta.encryptionKeyId || '',
    integritySha256: encryptionMeta.integritySha256 || '',
    updatedAt: meta.lastBackupAt,
  });

  saveStoredBackupMeta(meta);
  return meta;
}

export async function fetchCloudBackupMeta(): Promise<CloudBackupMeta | null> {
  try {
    const snap = await getDoc(doc(db, 'cloud_backups', 'latest_meta'));
    if (!snap.exists()) return getStoredBackupMeta();
    const d = snap.data() as any;
    const meta: CloudBackupMeta = {
      lastBackupAt: String(d.lastBackupAt || d.updatedAt || ''),
      sizeBytes: Number(d.sizeBytes || 0),
      transactionsCount: Number(d.transactionsCount || 0),
      notesAndRecordsCount: Number(d.notesAndRecordsCount || 0),
      staffCount: Number(d.staffCount || 0),
      totalRecords: Number(d.totalRecords || 0),
      chunkCount: Number(d.chunkCount || 1),
      accountEmail: d.accountEmail || undefined,
      source: d.source || 'cloud',
      exportedBy: d.exportedBy || undefined,
      isEncrypted: Boolean(d.isEncrypted),
      encryptionAlgo: d.encryptionAlgo || undefined,
      encryptionMode: d.encryptionMode || undefined,
      encryptionKeyId: d.encryptionKeyId || undefined,
      integritySha256: d.integritySha256 || undefined,
    };
    saveStoredBackupMeta(meta);
    return meta;
  } catch {
    return getStoredBackupMeta();
  }
}

export async function downloadCloudBackupSnapshot(overridePassphrase?: string): Promise<any | null> {
  const metaSnap = await getDoc(doc(db, 'cloud_backups', 'latest_meta'));
  if (!metaSnap.exists()) return null;
  const meta = metaSnap.data() as any;
  const chunkCount = Math.max(1, Number(meta.chunkCount || 1));
  const parts: string[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const chunkSnap = await getDoc(doc(db, 'cloud_backups', `latest_chunk_${i}`));
    if (!chunkSnap.exists()) {
      throw new Error(`ক্লাউড ব্যাকআপ খণ্ড #${i + 1} পাওয়া যায়নি`);
    }
    parts.push(String(chunkSnap.data()?.payload || ''));
  }
  const fullJson = parts.join('');
  return openCloudBackupPayload(fullJson, overridePassphrase);
}
