import { useEffect, useRef, useState } from 'react';

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeOtpDigits(raw: string, maxLen = 6): string {
  return String(raw || '')
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] ?? d)
    .replace(/\D/g, '')
    .slice(0, maxLen);
}

export function isWebOtpSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return 'OTPCredential' in window && typeof navigator.credentials?.get === 'function';
}

interface UseWebOtpAutoReadOptions {
  enabled: boolean;
  resetKey?: number;
  maxLength?: number;
  onCodeReceived: (code: string) => void;
}

/**
 * Listens for an incoming SMS OTP via the browser WebOTP API
 * (requires SMS ending with `@<domain> #<code>`).
 * Silently falls back to OS keyboard/notification `one-time-code` autofill
 * on unsupported browsers or restricted iframes.
 */
export function useWebOtpAutoRead({
  enabled,
  resetKey = 0,
  maxLength = 6,
  onCodeReceived,
}: UseWebOtpAutoReadOptions) {
  const onCodeRef = useRef(onCodeReceived);
  onCodeRef.current = onCodeReceived;

  const [isSupported] = useState<boolean>(() => isWebOtpSupported());
  const [isListening, setIsListening] = useState<boolean>(false);

  useEffect(() => {
    if (!enabled || !isSupported) {
      setIsListening(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setIsListening(true);

    const listen = async () => {
      try {
        const credential = (await (navigator.credentials as any).get({
          otp: { transport: ['sms'] },
          signal: controller.signal,
        })) as { code?: string } | null;

        if (cancelled) return;
        setIsListening(false);

        const code = normalizeOtpDigits(credential?.code || '', maxLength);
        if (code.length >= 4) {
          onCodeRef.current(code);
        }
      } catch {
        if (!cancelled) {
          setIsListening(false);
        }
      }
    };

    void listen();

    return () => {
      cancelled = true;
      setIsListening(false);
      try {
        controller.abort();
      } catch {
        // ignore abort errors
      }
    };
  }, [enabled, isSupported, resetKey, maxLength]);

  return { isSupported, isListening };
}
