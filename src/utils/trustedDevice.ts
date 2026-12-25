import { safeStorage } from './safeStorage';

const TRUSTED_DEVICES_KEY = 'pcn_trusted_devices_v1';
const BN_TO_EN: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

export function normalizeBdLocalPhone(raw: unknown): string | null {
  const ascii = String(raw ?? '').replace(/[০-৯]/g, (d) => BN_TO_EN[d] ?? d);
  const digits = ascii.replace(/\D/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) return digits;
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits.slice(2);
  if (/^1[3-9]\d{8}$/.test(digits)) return `0${digits}`;
  return null;
}

function readTrustedMap(): Record<string, number> {
  try {
    const raw = safeStorage.getItem(TRUSTED_DEVICES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function isDeviceTrustedForAccount(deviceId: string, phone: string): boolean {
  const localPhone = normalizeBdLocalPhone(phone);
  if (!localPhone || !deviceId) return false;
  const map = readTrustedMap();
  return Boolean(map[`${deviceId}:${localPhone}`]);
}

export function markDeviceTrustedForAccount(deviceId: string, phone: string): void {
  const localPhone = normalizeBdLocalPhone(phone);
  if (!localPhone || !deviceId) return;
  try {
    const map = readTrustedMap();
    map[`${deviceId}:${localPhone}`] = Date.now();
    safeStorage.setItem(TRUSTED_DEVICES_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}
