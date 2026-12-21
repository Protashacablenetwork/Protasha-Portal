/**
 * Authentic End-to-End Encryption (E2EE) Engine using Web Crypto API.
 * - Cipher: AES-256-GCM (authenticated encryption with 128-bit auth tag)
 * - KDF: PBKDF2-SHA256 (120,000 iterations, random 16-byte salt)
 * - Nonce/IV: Fresh CSPRNG 12-byte IV on every single write
 * - Integrity: SHA-256 hex digest verified after decryption
 *
 * Passphrases and secret keys are NEVER sent to Firebase or any backend server.
 */

export const E2EE_MAGIC = 'PCN_E2EE_V1' as const;
export const E2EE_ALGO = 'AES-256-GCM' as const;
export const E2EE_KDF = 'PBKDF2-SHA256' as const;
export const E2EE_PBKDF2_ITERATIONS = 120_000;

const E2EE_IDB_NAME = 'pcn_e2ee_keystore_v1';
const E2EE_IDB_STORE = 'keys';
const DEVICE_BACKUP_KEY_ID = 'portable_backup_key_v1';
const DEVICE_NON_EXTRACTABLE_KEY_ID = 'device_local_nonextractable_v1';

const MASTER_VERIFIER_STORAGE_KEY = 'pcn_e2ee_master_verifier_v1';
const DEVICE_KEY_FINGERPRINT_KEY = 'pcn_e2ee_device_key_id_v1';

export interface E2eeEnvelope {
  magic: typeof E2EE_MAGIC;
  alg: typeof E2EE_ALGO;
  kdf: typeof E2EE_KDF | 'RAW-AES-256';
  iterations?: number;
  mode: 'master' | 'device';
  iv: string;
  salt?: string;
  ct: string;
  sha256: string;
  keyId: string;
  createdAt: string;
}

export interface E2eeStatus {
  supported: boolean;
  hasMasterPassphrase: boolean;
  isMasterUnlocked: boolean;
  masterKeyId: string | null;
  deviceKeyId: string | null;
  activeMode: 'master' | 'device';
  algo: string;
  kdf: string;
  iterations: number;
}

export interface E2eeSelfTestResult {
  ok: boolean;
  algo: string;
  ivSample: string;
  ciphertextSample: string;
  sha256: string;
  durationMs: number;
  mode: 'master' | 'device';
}

interface StoredMasterVerifier {
  version: 1;
  salt: string;
  verifierHash: string;
  keyId: string;
  iterations: number;
  updatedAt: string;
}

// Memory-only unlocked master key (never persisted to localStorage or server)
let unlockedMasterKey: CryptoKey | null = null;
let unlockedMasterKeyId: string | null = null;

function requireSubtle(): SubtleCrypto {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error('এই ব্রাউজারে Web Crypto এনক্রিপশন সমর্থিত নয়');
  }
  return globalThis.crypto.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function isE2eeSupported(): boolean {
  return typeof globalThis !== 'undefined' && Boolean(globalThis.crypto?.subtle);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = requireSubtle();
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await subtle.digest('SHA-256', toArrayBuffer(data));
  return bytesToHex(new Uint8Array(digest));
}

function openKeyStoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(E2EE_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(E2EE_IDB_STORE)) {
        idb.createObjectStore(E2EE_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open E2EE keystore'));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const idb = await openKeyStoreDb();
    return await new Promise<T | null>((resolve) => {
      const tx = idb.transaction(E2EE_IDB_STORE, 'readonly');
      const req = tx.objectStore(E2EE_IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => idb.close();
    });
  } catch {
    return null;
  }
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const idb = await openKeyStoreDb();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(E2EE_IDB_STORE, 'readwrite');
    tx.objectStore(E2EE_IDB_STORE).put(value, key);
    tx.oncomplete = () => {
      idb.close();
      resolve();
    };
    tx.onerror = () => {
      idb.close();
      reject(tx.error || new Error('Failed to save E2EE key'));
    };
  });
}

async function deriveAesKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = E2EE_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const subtle = requireSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function deriveKeyBitsForVerifier(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = E2EE_PBKDF2_ITERATIONS
): Promise<string> {
  const subtle = requireSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256'
    },
    baseKey,
    256
  );
  return sha256Hex(new Uint8Array(bits));
}

function readStoredMasterVerifier(): StoredMasterVerifier | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MASTER_VERIFIER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMasterVerifier;
    if (parsed && parsed.salt && parsed.verifierHash && parsed.keyId) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeStoredMasterVerifier(v: StoredMasterVerifier | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!v) {
      window.localStorage.removeItem(MASTER_VERIFIER_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MASTER_VERIFIER_STORAGE_KEY, JSON.stringify(v));
    }
    window.dispatchEvent(new CustomEvent('pcn-e2ee-status-changed'));
  } catch {}
}

/**
 * Non-extractable device-bound key stored in IndexedDB for local-only secret sealing.
 */
export async function getOrCreateDeviceLocalKey(): Promise<CryptoKey> {
  const existing = await idbGet<CryptoKey>(DEVICE_NON_EXTRACTABLE_KEY_ID);
  if (existing) return existing;
  const subtle = requireSubtle();
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await idbSet(DEVICE_NON_EXTRACTABLE_KEY_ID, key);
  return key;
}

/**
 * Portable 256-bit AES-GCM backup key stored in IndexedDB (never localStorage/Firestore).
 * Exportable only when Admin explicitly copies/exports the Recovery Key.
 */
async function getOrCreatePortableBackupKeyBytes(): Promise<{ bytes: Uint8Array; keyId: string }> {
  const stored = await idbGet<string>(DEVICE_BACKUP_KEY_ID);
  if (stored && typeof stored === 'string') {
    const bytes = base64ToBytes(stored);
    if (bytes.length === 32) {
      const keyId = (await sha256Hex(bytes)).slice(0, 12).toUpperCase();
      return { bytes, keyId };
    }
  }
  const bytes = randomBytes(32);
  const b64 = bytesToBase64(bytes);
  await idbSet(DEVICE_BACKUP_KEY_ID, b64);
  const keyId = (await sha256Hex(bytes)).slice(0, 12).toUpperCase();
  try {
    window.localStorage.setItem(DEVICE_KEY_FINGERPRINT_KEY, keyId);
  } catch {}
  return { bytes, keyId };
}

async function importRawAesKey(bytes: Uint8Array): Promise<CryptoKey> {
  const subtle = requireSubtle();
  return subtle.importKey('raw', toArrayBuffer(bytes), { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt'
  ]);
}

export function isE2eeEnvelope(value: unknown): value is E2eeEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<E2eeEnvelope>;
  return (
    v.magic === E2EE_MAGIC &&
    v.alg === E2EE_ALGO &&
    typeof v.iv === 'string' &&
    typeof v.ct === 'string' &&
    typeof v.sha256 === 'string'
  );
}

export function hasMasterPassphraseConfigured(): boolean {
  return readStoredMasterVerifier() !== null;
}

export function isMasterVaultUnlocked(): boolean {
  return unlockedMasterKey !== null;
}

export async function setMasterVaultPassphrase(passphrase: string): Promise<{ keyId: string }> {
  const clean = String(passphrase || '').trim();
  if (clean.length < 6) {
    throw new Error('মাস্টার পাসফ্রেজ কমপক্ষে ৬ অক্ষরের হতে হবে');
  }
  const salt = randomBytes(16);
  const key = await deriveAesKeyFromPassphrase(clean, salt, E2EE_PBKDF2_ITERATIONS);
  const verifierHash = await deriveKeyBitsForVerifier(clean, salt, E2EE_PBKDF2_ITERATIONS);
  const keyId = verifierHash.slice(0, 12).toUpperCase();

  writeStoredMasterVerifier({
    version: 1,
    salt: bytesToBase64(salt),
    verifierHash,
    keyId,
    iterations: E2EE_PBKDF2_ITERATIONS,
    updatedAt: new Date().toISOString()
  });

  unlockedMasterKey = key;
  unlockedMasterKeyId = keyId;
  return { keyId };
}

export async function unlockMasterVault(passphrase: string): Promise<boolean> {
  const verifier = readStoredMasterVerifier();
  if (!verifier) return false;
  const clean = String(passphrase || '').trim();
  if (!clean) return false;
  const salt = base64ToBytes(verifier.salt);
  const computed = await deriveKeyBitsForVerifier(clean, salt, verifier.iterations || E2EE_PBKDF2_ITERATIONS);
  if (computed !== verifier.verifierHash) {
    return false;
  }
  unlockedMasterKey = await deriveAesKeyFromPassphrase(clean, salt, verifier.iterations || E2EE_PBKDF2_ITERATIONS);
  unlockedMasterKeyId = verifier.keyId;
  try {
    window.dispatchEvent(new CustomEvent('pcn-e2ee-status-changed'));
  } catch {}
  return true;
}

export function lockMasterVault(): void {
  unlockedMasterKey = null;
  unlockedMasterKeyId = null;
  try {
    window.dispatchEvent(new CustomEvent('pcn-e2ee-status-changed'));
  } catch {}
}

export function clearMasterVaultPassphrase(): void {
  unlockedMasterKey = null;
  unlockedMasterKeyId = null;
  writeStoredMasterVerifier(null);
}

export async function exportRecoveryKeyCode(): Promise<string> {
  const { bytes } = await getOrCreatePortableBackupKeyBytes();
  const rawHex = bytesToHex(bytes).toUpperCase();
  const check = (await sha256Hex(bytes)).slice(0, 4).toUpperCase();
  const grouped = (rawHex + check).match(/.{1,4}/g)?.join('-') || rawHex;
  return `PCNKEY-${grouped}`;
}

export async function importRecoveryKeyCode(code: string): Promise<{ keyId: string }> {
  const stripped = String(code || '')
    .trim()
    .toUpperCase()
    .replace(/^PCNKEY-/, '')
    .replace(/[^0-9A-F]/g, '');
  if (stripped.length !== 68) {
    throw new Error('অবৈধ রিকভারি কি ফরম্যাট (PCNKEY-... সঠিক কিনা যাচাই করুন)');
  }
  const keyHex = stripped.slice(0, 64);
  const checkHex = stripped.slice(64, 68);
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(keyHex.slice(i * 2, i * 2 + 2), 16);
  }
  const expectedCheck = (await sha256Hex(bytes)).slice(0, 4).toUpperCase();
  if (checkHex !== expectedCheck) {
    throw new Error('রিকভারি কি-এর চেকসাম মেলেনি — কি-টি অসম্পূর্ণ বা ভুল');
  }
  await idbSet(DEVICE_BACKUP_KEY_ID, bytesToBase64(bytes));
  const keyId = (await sha256Hex(bytes)).slice(0, 12).toUpperCase();
  try {
    window.localStorage.setItem(DEVICE_KEY_FINGERPRINT_KEY, keyId);
    window.dispatchEvent(new CustomEvent('pcn-e2ee-status-changed'));
  } catch {}
  return { keyId };
}

export async function getE2eeStatusSnapshot(): Promise<E2eeStatus> {
  const supported = isE2eeSupported();
  const verifier = readStoredMasterVerifier();
  let deviceKeyId: string | null = null;
  if (supported) {
    try {
      const info = await getOrCreatePortableBackupKeyBytes();
      deviceKeyId = info.keyId;
    } catch {}
  }
  return {
    supported,
    hasMasterPassphrase: Boolean(verifier),
    isMasterUnlocked: Boolean(unlockedMasterKey),
    masterKeyId: verifier?.keyId || null,
    deviceKeyId,
    activeMode: verifier ? 'master' : 'device',
    algo: E2EE_ALGO,
    kdf: E2EE_KDF,
    iterations: E2EE_PBKDF2_ITERATIONS
  };
}

export async function encryptTextWithPassphrase(plainText: string, passphrase: string): Promise<E2eeEnvelope> {
  const cleanPass = String(passphrase || '').trim();
  if (cleanPass.length < 4) {
    throw new Error('কমপক্ষে ৪ অক্ষরের পাসফ্রেজ দিন');
  }
  const subtle = requireSubtle();
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const plainBytes = new TextEncoder().encode(plainText);
  const sha256 = await sha256Hex(plainBytes);
  const key = await deriveAesKeyFromPassphrase(cleanPass, salt, E2EE_PBKDF2_ITERATIONS);
  const ctBuf = await subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(plainBytes));
  const keyId = (await sha256Hex(salt)).slice(0, 12).toUpperCase();

  return {
    magic: E2EE_MAGIC,
    alg: E2EE_ALGO,
    kdf: E2EE_KDF,
    iterations: E2EE_PBKDF2_ITERATIONS,
    mode: 'master',
    iv: bytesToBase64(iv),
    salt: bytesToBase64(salt),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
    sha256,
    keyId,
    createdAt: new Date().toISOString()
  };
}

export async function decryptTextWithPassphrase(envelope: E2eeEnvelope, passphrase: string): Promise<string> {
  if (!isE2eeEnvelope(envelope) || !envelope.salt) {
    throw new Error('অবৈধ এনক্রিপ্টেড প্যাকেট ফরম্যাট');
  }
  const cleanPass = String(passphrase || '').trim();
  if (!cleanPass) {
    throw new Error('ডিক্রিপ্ট করতে পাসফ্রেজ দিন');
  }
  const subtle = requireSubtle();
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ctBytes = base64ToBytes(envelope.ct);
  const key = await deriveAesKeyFromPassphrase(
    cleanPass,
    salt,
    envelope.iterations || E2EE_PBKDF2_ITERATIONS
  );

  let ptBuf: ArrayBuffer;
  try {
    ptBuf = await subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(ctBytes));
  } catch {
    throw new Error('ভুল পাসফ্রেজ অথবা এনক্রিপ্টেড ডেটা পরিবর্তিত হয়েছে');
  }

  const ptBytes = new Uint8Array(ptBuf);
  const computedHash = await sha256Hex(ptBytes);
  if (computedHash !== envelope.sha256) {
    throw new Error('ডেটা অখণ্ডতা (SHA-256) যাচাই ব্যর্থ হয়েছে');
  }
  return new TextDecoder().decode(ptBytes);
}

/**
 * Encrypts a cloud backup object end-to-end with AES-256-GCM before upload to Firestore.
 * Uses the Admin's Master Passphrase if unlocked; otherwise falls back to the portable IndexedDB AES-256 key.
 */
export async function sealCloudBackupPayload(data: unknown): Promise<{
  serializedEnvelope: string;
  mode: 'master' | 'device';
  integritySha256: string;
  keyId: string;
  algo: typeof E2EE_ALGO;
}> {
  const subtle = requireSubtle();
  const plainText = JSON.stringify(data);
  const plainBytes = new TextEncoder().encode(plainText);
  const sha256 = await sha256Hex(plainBytes);
  const iv = randomBytes(12);
  const verifier = readStoredMasterVerifier();

  if (verifier && unlockedMasterKey && unlockedMasterKeyId) {
    const ctBuf = await subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      unlockedMasterKey,
      toArrayBuffer(plainBytes)
    );
    const env: E2eeEnvelope = {
      magic: E2EE_MAGIC,
      alg: E2EE_ALGO,
      kdf: E2EE_KDF,
      iterations: verifier.iterations || E2EE_PBKDF2_ITERATIONS,
      mode: 'master',
      iv: bytesToBase64(iv),
      salt: verifier.salt,
      ct: bytesToBase64(new Uint8Array(ctBuf)),
      sha256,
      keyId: unlockedMasterKeyId,
      createdAt: new Date().toISOString()
    };
    return {
      serializedEnvelope: JSON.stringify(env),
      mode: 'master',
      integritySha256: sha256,
      keyId: unlockedMasterKeyId,
      algo: E2EE_ALGO
    };
  }

  const { bytes, keyId } = await getOrCreatePortableBackupKeyBytes();
  const key = await importRawAesKey(bytes);
  const ctBuf = await subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(plainBytes));
  const env: E2eeEnvelope = {
    magic: E2EE_MAGIC,
    alg: E2EE_ALGO,
    kdf: 'RAW-AES-256',
    mode: 'device',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
    sha256,
    keyId,
    createdAt: new Date().toISOString()
  };

  return {
    serializedEnvelope: JSON.stringify(env),
    mode: 'device',
    integritySha256: sha256,
    keyId,
    algo: E2EE_ALGO
  };
}

/**
 * Opens & verifies a cloud backup payload (transparently decrypts PCN_E2EE_V1 envelopes;
 * remains backwards-compatible with legacy unencrypted JSON snapshots).
 */
export async function openCloudBackupPayload(
  rawText: string,
  overridePassphrase?: string
): Promise<any> {
  const parsed = JSON.parse(rawText);
  if (!isE2eeEnvelope(parsed)) {
    return parsed;
  }

  const subtle = requireSubtle();
  const iv = base64ToBytes(parsed.iv);
  const ctBytes = base64ToBytes(parsed.ct);

  if (parsed.mode === 'master') {
    let ptText: string;
    if (overridePassphrase && overridePassphrase.trim()) {
      ptText = await decryptTextWithPassphrase(parsed, overridePassphrase);
      return JSON.parse(ptText);
    }
    if (!unlockedMasterKey) {
      const err = new Error('E2EE_LOCKED: এই ব্যাকআপটি মাস্টার পাসফ্রেজ দিয়ে লক করা। রিস্টোর করতে পাসফ্রেজ দিন।');
      (err as any).code = 'E2EE_LOCKED';
      throw err;
    }
    try {
      const ptBuf = await subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv) },
        unlockedMasterKey,
        toArrayBuffer(ctBytes)
      );
      const ptBytes = new Uint8Array(ptBuf);
      const computedHash = await sha256Hex(ptBytes);
      if (computedHash !== parsed.sha256) {
        throw new Error('ডেটা অখণ্ডতা (SHA-256) যাচাই ব্যর্থ হয়েছে');
      }
      return JSON.parse(new TextDecoder().decode(ptBytes));
    } catch {
      const err = new Error('E2EE_LOCKED: মাস্টার পাসফ্রেজ মেলেনি অথবা ব্যাকআপ ডেটা পরিবর্তিত হয়েছে।');
      (err as any).code = 'E2EE_LOCKED';
      throw err;
    }
  }

  // Device/portable backup key mode
  const { bytes, keyId } = await getOrCreatePortableBackupKeyBytes();
  if (parsed.keyId && parsed.keyId !== keyId) {
    const err = new Error(
      `E2EE_KEY_MISSING: এই ব্যাকআপটি অন্য ডিভাইসের কি (${parsed.keyId}) দিয়ে এনক্রিপ্ট করা। সাইবার সুরক্ষা প্যানেল থেকে রিকভারি কি ইমপোর্ট করুন।`
    );
    (err as any).code = 'E2EE_KEY_MISSING';
    throw err;
  }
  const key = await importRawAesKey(bytes);
  let ptBuf: ArrayBuffer;
  try {
    ptBuf = await subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(ctBytes));
  } catch {
    throw new Error('ডিক্রিপশন ব্যর্থ হয়েছে — সঠিক রিকভারি কি ব্যবহার করুন');
  }
  const ptBytes = new Uint8Array(ptBuf);
  const computedHash = await sha256Hex(ptBytes);
  if (computedHash !== parsed.sha256) {
    throw new Error('ডেটা অখণ্ডতা (SHA-256) যাচাই ব্যর্থ হয়েছে');
  }
  return JSON.parse(new TextDecoder().decode(ptBytes));
}

export async function runE2eeSelfTest(): Promise<E2eeSelfTestResult> {
  const start = performance.now();
  const samplePayload = {
    app: 'Protyasha Cable Network',
    ts: Date.now(),
    check: 'E2EE-AES-256-GCM-VERIFICATION',
    bn: 'ডেটা সম্পূর্ণ এনক্রিপ্টেড ও সুরক্ষিত'
  };
  const sealed = await sealCloudBackupPayload(samplePayload);
  const env = JSON.parse(sealed.serializedEnvelope) as E2eeEnvelope;
  const opened = await openCloudBackupPayload(sealed.serializedEnvelope);
  const ok =
    opened?.check === samplePayload.check &&
    opened?.bn === samplePayload.bn &&
    opened?.ts === samplePayload.ts;
  return {
    ok,
    algo: env.alg,
    ivSample: env.iv.slice(0, 16),
    ciphertextSample: `${env.ct.slice(0, 24)}…`,
    sha256: env.sha256.slice(0, 20),
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    mode: sealed.mode
  };
}
