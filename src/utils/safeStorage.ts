/**
 * Safe LocalStorage wrapper that prevents SecurityError, DOMException, or quota errors
 * from crashing the app in XAMPP, private browsing, or restricted iframe environments.
 */

export const safeStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(key);
    } catch (e) {
      console.warn(`[SafeStorage] Could not read '${key}':`, e);
      return null;
    }
  },

  setItem(key: string, value: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      console.warn(`[SafeStorage] Could not write '${key}':`, e);
      return false;
    }
  },

  setCriticalItem(key: string, value: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      try {
        const disposablePrefixes = ['protyasha_img_'];
        const disposableKeys = [
          'protyasha_hero_cover_url',
          'protyasha_local_ip_logs_v1',
          'protyasha_local_threats_v1',
          'protyasha_audit',
          'protyasha_banners',
          'protyasha_staff_attendance',
          'protyasha_app_users',
          'protyasha_transactions'
        ];
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && disposablePrefixes.some((p) => k.startsWith(p))) {
            localStorage.removeItem(k);
          }
        }
        for (const dk of disposableKeys) {
          if (dk !== key) {
            localStorage.removeItem(dk);
          }
        }
        localStorage.setItem(key, value);
        return true;
      } catch (e) {
        console.warn(`[SafeStorage] Could not write critical '${key}':`, e);
        return false;
      }
    }
  },

  removeItem(key: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
      localStorage.removeItem(key);
      return true;
    } catch (e) {
      console.warn(`[SafeStorage] Could not remove '${key}':`, e);
      return false;
    }
  }
};
