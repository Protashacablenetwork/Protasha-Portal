export type SmsOtpPurpose = 'signup' | 'reset' | 'device';

let cachedApiBasePromise: Promise<string> | null = null;

function normalizeApiBaseUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  try {
    const parsed = new URL(val);
    const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
      return '';
    }
    return parsed.href.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

async function resolveApiBaseUrl(): Promise<string> {
  if (!cachedApiBasePromise) {
    cachedApiBasePromise = (async () => {
      const envUrl =
        normalizeApiBaseUrl((import.meta as any)?.env?.VITE_API_BASE_URL) ||
        normalizeApiBaseUrl(typeof window !== 'undefined' ? (window as any).__PCN_API_BASE__ : '');
      if (envUrl) return envUrl;

      for (const cfgPath of ['./api-config.json', '/api-config.json']) {
        try {
          const r = await fetch(cfgPath, { cache: 'no-store' });
          if (!r.ok) continue;
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) continue;
          const parsed = await r.json().catch(() => null);
          const candidate = normalizeApiBaseUrl(parsed?.apiBaseUrl);
          if (candidate) return candidate;
          if (parsed && typeof parsed === 'object') return '';
        } catch {}
      }
      return '';
    })();
  }
  return cachedApiBasePromise;
}

function buildApiCandidateUrls(restPath: string, phpAction: string, apiBase: string): string[] {
  const encodedAction = encodeURIComponent(phpAction);
  if (apiBase) {
    if (/\.php(\?.*)?$/i.test(apiBase)) {
      const sep = apiBase.includes('?') ? '&' : '?';
      return [`${apiBase}${sep}action=${encodedAction}`];
    }
    const cleanRest = restPath.startsWith('/') ? restPath : `/${restPath}`;
    return [
      `${apiBase}${cleanRest}`,
      `${apiBase}/api/otp_api.php?action=${encodedAction}`,
    ];
  }
  return [
    restPath,
    `./api/otp_api.php?action=${encodedAction}`,
    `/api/otp_api.php?action=${encodedAction}`,
  ];
}

async function requestApiJson(
  restPath: string,
  phpAction: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: Record<string, any> }> {
  const apiBase = await resolveApiBaseUrl();
  const candidates = buildApiCandidateUrls(restPath, phpAction, apiBase);

  let lastResult: { ok: boolean; status: number; data: Record<string, any> } = {
    ok: false,
    status: 0,
    data: {},
  };

  for (let i = 0; i < candidates.length; i++) {
    const url = candidates[i];
    try {
      const res = await fetch(url, init);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        lastResult = { ok: false, status: res.status, data: {} };
        continue;
      }
      const data = await res.json().catch(() => null);
      if (!data || typeof data !== 'object') {
        if ((res.status === 404 || res.status === 405 || res.status === 501) && i < candidates.length - 1) {
          lastResult = { ok: false, status: res.status, data: {} };
          continue;
        }
        lastResult = { ok: res.ok, status: res.status, data: {} };
        continue;
      }
      if ((res.status === 404 || res.status === 405 || res.status === 501) && data.code !== 'session_not_found' && i < candidates.length - 1) {
        lastResult = { ok: false, status: res.status, data };
        continue;
      }
      return { ok: res.ok, status: res.status, data };
    } catch {
      lastResult = { ok: false, status: 0, data: {} };
    }
  }

  return lastResult;
}

export async function isSmsGatewayConfigured(): Promise<boolean> {
  try {
    const { ok, data } = await requestApiJson('/api/sms/status', 'status', {
      method: 'GET',
      cache: 'no-store',
    });
    return Boolean(ok && data?.success && data?.configured);
  } catch {
    return false;
  }
}

export async function verifyAdminPinViaServer(pin: string): Promise<boolean> {
  try {
    const { ok, data } = await requestApiJson('/api/auth/verify-admin-pin', 'verify-admin-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    return Boolean(ok && data?.success && data?.matched === true);
  } catch {
    return false;
  }
}

export interface SendSmsOtpResult {
  success: boolean;
  code?: string;
  cooldownSec?: number;
  retryAfterSec?: number;
  expiresInSec?: number;
  maskedPhone?: string;
  messageBn: string;
  messageEn: string;
}

export interface VerifySmsOtpResult {
  success: boolean;
  verified?: boolean;
  verifiedToken?: string;
  code?: string;
  remainingAttempts?: number;
  messageBn: string;
  messageEn: string;
}

function mapSmsErrorMessage(code: string | undefined, retryAfterSec?: number): { bn: string; en: string } {
  switch (code) {
    case 'sms_not_configured':
      return {
        bn: 'সার্ভারে SMS গেটওয়ে কনফিগার করা হয়নি। Secrets-এ API Key ও Sender ID যোগ করুন।',
        en: 'SMS gateway is not configured on the server yet. Add API Key and Sender ID in Secrets.',
      };
    case 'cors_origin_denied':
      return {
        bn: 'API সার্ভারের CORS তালিকায় এই ডোমেইনটি অনুমোদিত নয়। সার্ভার কনফিগে ডোমেইনটি যোগ করুন।',
        en: 'This domain is not in the API server CORS allowlist.',
      };
    case 'cooldown':
      return {
        bn: `অনুগ্রহ করে ${retryAfterSec || 30} সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন।`,
        en: `Please wait ${retryAfterSec || 30}s before requesting another OTP.`,
      };
    case 'phone_rate_limit':
      return {
        bn: 'এই নাম্বারে ঘণ্টার সর্বোচ্চ OTP সীমা পূর্ণ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        en: 'Hourly OTP limit reached for this number. Please try again later.',
      };
    case 'ip_rate_limit':
      return {
        bn: 'অতিরিক্ত অনুরোধের কারণে সাময়িকভাবে ব্লক করা হয়েছে। কিছুক্ষণ পর চেষ্টা করুন।',
        en: 'Too many OTP requests from this network. Please try again later.',
      };
    case 'invalid_phone':
      return {
        bn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নাম্বার (01XXXXXXXXX) লিখুন।',
        en: 'Please enter a valid 11-digit Bangladesh mobile number (01XXXXXXXXX).',
      };
    case 'mram_1002':
      return {
        bn: 'MRAM Sender ID ভুল বা অনুমোদিত নয় (Code: 1002)।',
        en: 'MRAM Sender ID not found or not approved (Code: 1002).',
      };
    case 'mram_1003':
      return {
        bn: 'MRAM API পাওয়া যায়নি বা API Key ভুল (Code: 1003)। Secrets-এ API Key পুনরায় চেক করুন।',
        en: 'MRAM API not found or invalid API Key (Code: 1003). Check Secrets.',
      };
    case 'mram_1004':
      return {
        bn: 'মেসেজটি MRAM স্প্যাম ফিল্টারে ব্লক হয়েছে (Code: 1004)।',
        en: 'Message flagged as SPAM by MRAM gateway (Code: 1004).',
      };
    case 'mram_1005':
    case 'mram_1006':
      return {
        bn: `MRAM SMS সার্ভারে সাময়িক সমস্যা হয়েছে (Code: ${code.replace('mram_', '')})। কিছুক্ষণ পর চেষ্টা করুন।`,
        en: `MRAM SMS gateway internal error (Code: ${code.replace('mram_', '')}).`,
      };
    case 'mram_1007':
      return {
        bn: 'MRAM SMS অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই (Code: 1007)। ব্যালেন্স রিচার্জ করুন।',
        en: 'Insufficient MRAM SMS balance (Code: 1007). Please recharge.',
      };
    case 'mram_1010':
    case 'mram_1011':
      return {
        bn: `MRAM অ্যাকাউন্ট তথ্য বা API Key সঠিক নয় (Code: ${code.replace('mram_', '')})।`,
        en: `Invalid MRAM credentials (Code: ${code.replace('mram_', '')}).`,
      };
    case 'mram_1012':
      return {
        bn: 'প্রাপকের মোবাইল নাম্বারটি MRAM গ্রহণ করেনি (Code: 1012)।',
        en: 'Invalid recipient mobile number (Code: 1012).',
      };
    case 'mram_1013':
      return {
        bn: 'MRAM দৈনিক/API সীমা পূর্ণ হয়েছে (Code: 1013)।',
        en: 'MRAM API limit reached (Code: 1013).',
      };
    case 'mram_1014':
      return {
        bn: 'MRAM প্যানেলে মেসেজ টেমপ্লেট অনুমোদিত নেই (Code: 1014)।',
        en: 'No matching approved SMS template in MRAM panel (Code: 1014).',
      };
    case 'mram_1015':
      return {
        bn: 'মেসেজের ফরম্যাট MRAM ভ্যালিডেশনে বাতিল হয়েছে (Code: 1015)।',
        en: 'SMS content validation failed on MRAM gateway (Code: 1015).',
      };
    case 'mram_1016':
      return {
        bn: 'MRAM প্যানেলে সার্ভার IP হোয়াইটলিস্ট করা নেই (Code: 1016)। MRAM সাপোর্টে IP অনুমতি নিন।',
        en: 'Server IP is not whitelisted in MRAM panel (Code: 1016).',
      };
    case 'sms_timeout':
    case 'sms_network_error':
      return {
        bn: 'SMS সার্ভারে সংযোগ করা যায়নি। ইন্টারনেট চেক করে পুনরায় চেষ্টা করুন।',
        en: 'Could not reach SMS server. Check connection and retry.',
      };
    default:
      return {
        bn: code
          ? `SMS OTP পাঠানো যায়নি (${code})। অনুগ্রহ করে আবার চেষ্টা করুন।`
          : 'SMS OTP পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
        en: code
          ? `Failed to send SMS OTP (${code}). Please try again.`
          : 'Failed to send SMS OTP. Please try again.',
      };
  }
}

export async function sendSmsOtp(
  purpose: SmsOtpPurpose,
  phone: string,
  deviceId: string
): Promise<SendSmsOtpResult> {
  try {
    const { ok, data } = await requestApiJson('/api/sms/send-otp', 'send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose, phone, deviceId }),
    });
    if (ok && data?.success) {
      return {
        success: true,
        cooldownSec: Number(data.cooldownSec || 30),
        expiresInSec: Number(data.expiresInSec || 300),
        maskedPhone: String(data.maskedPhone || phone),
        messageBn:
          purpose === 'device'
            ? `নতুন ডিভাইস যাচাইয়ের জন্য (${data.maskedPhone || phone}) নম্বরে ৬ সংখ্যার OTP পাঠানো হয়েছে।`
            : `আপনার মোবাইলে (${data.maskedPhone || phone}) SMS-এর মাধ্যমে ৬ সংখ্যার OTP পাঠানো হয়েছে।`,
        messageEn:
          purpose === 'device'
            ? `A 6-digit OTP has been sent to ${data.maskedPhone || phone} to verify this new device.`
            : `A 6-digit OTP has been sent via SMS to ${data.maskedPhone || phone}.`,
      };
    }
    const mapped = mapSmsErrorMessage(data?.code, data?.retryAfterSec);
    return {
      success: false,
      code: data?.code || 'sms_failed',
      retryAfterSec: data?.retryAfterSec,
      messageBn: mapped.bn,
      messageEn: mapped.en,
    };
  } catch {
    const mapped = mapSmsErrorMessage('sms_network_error');
    return {
      success: false,
      code: 'sms_network_error',
      messageBn: mapped.bn,
      messageEn: mapped.en,
    };
  }
}

export async function verifySmsOtp(
  purpose: SmsOtpPurpose,
  phone: string,
  deviceId: string,
  otp: string
): Promise<VerifySmsOtpResult> {
  try {
    const { ok, data } = await requestApiJson('/api/sms/verify-otp', 'verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose, phone, deviceId, otp }),
    });
    if (ok && data?.success && data?.verified && data?.verifiedToken) {
      return {
        success: true,
        verified: true,
        verifiedToken: String(data.verifiedToken),
        messageBn: 'OTP যাচাই সফল হয়েছে!',
        messageEn: 'OTP verified successfully!',
      };
    }
    const code = String(data?.code || 'invalid_otp');
    const rem = typeof data?.remainingAttempts === 'number' ? data.remainingAttempts : undefined;
    if (code === 'expired') {
      return {
        success: false,
        code,
        messageBn: 'OTP-এর মেয়াদ শেষ হয়ে গেছে। নতুন OTP পাঠান।',
        messageEn: 'OTP expired. Please request a new OTP.',
      };
    }
    if (code === 'session_not_found') {
      return {
        success: false,
        code,
        messageBn: 'সক্রিয় OTP সেশন পাওয়া যায়নি। নতুন OTP পাঠান।',
        messageEn: 'No active OTP session found. Please resend OTP.',
      };
    }
    if (code === 'too_many_attempts') {
      return {
        success: false,
        code,
        messageBn: 'অতিরিক্ত ভুল চেষ্টার কারণে OTP বাতিল হয়েছে। নতুন OTP নিন।',
        messageEn: 'Too many wrong attempts. Please request a new OTP.',
      };
    }
    return {
      success: false,
      code,
      remainingAttempts: rem,
      messageBn:
        rem !== undefined && rem > 0
          ? `ভুল OTP কোড! সঠিক ৬ সংখ্যার কোড দিন (আর ${rem} বার চেষ্টা বাকি)।`
          : 'ভুল OTP কোড! অনুগ্রহ করে সঠিক ৬ সংখ্যার কোড দিন।',
      messageEn:
        rem !== undefined && rem > 0
          ? `Invalid OTP code! (${rem} attempt(s) remaining).`
          : 'Invalid OTP code. Please enter the correct 6-digit code.',
    };
  } catch {
    return {
      success: false,
      code: 'network_error',
      messageBn: 'OTP যাচাই করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।',
      messageEn: 'Failed to verify OTP due to connection error.',
    };
  }
}

export async function consumeSmsVerifiedToken(
  purpose: SmsOtpPurpose,
  phone: string,
  deviceId: string,
  token: string
): Promise<boolean> {
  try {
    const { ok, data } = await requestApiJson('/api/sms/consume-token', 'consume-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose, phone, deviceId, token }),
    });
    return Boolean(ok && data?.success && data?.consumed);
  } catch {
    return false;
  }
}
