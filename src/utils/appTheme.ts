import { useEffect, useState } from 'react';
import { safeStorage } from './safeStorage';

export type ThemeStyleMode = 'system' | 'light' | 'dark' | 'real_black';

export type AccentColorId =
  | 'orange'
  | 'mint'
  | 'ocean'
  | 'violet'
  | 'sunset'
  | 'rose'
  | 'lime'
  | 'gold'
  | 'crimson'
  | 'cyber'
  | 'emerald'
  | 'royal'
  | 'berry'
  | 'aurora'
  | 'coral'
  | 'titanium';

export interface AccentPreset {
  id: AccentColorId;
  nameEn: string;
  nameBn: string;
  primary: string;
  primaryDark: string;
  primaryLight: string;
  accent: string;
  gradientFrom: string;
  gradientTo: string;
  textLight: string;
  textDark: string;
  onPrimary: string;
  onGradient: string;
  softBgLight: string;
  softBgDark: string;
  borderLight: string;
  borderDark: string;
  ringRgb: string;
  surfaceTintLight: string;
  surfaceTintDark: string;
}

export interface AppearanceSettings {
  style: ThemeStyleMode;
  accent: AccentColorId;
  pureBlackOled: boolean;
  wallpaperColours: boolean;
}

const APPEARANCE_STORAGE_KEY = 'protyasha_appearance_v1';
export const APPEARANCE_CHANGED_EVENT = 'protyasha-appearance-changed';

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'orange',
    nameEn: 'Orange',
    nameBn: 'অরেঞ্জ',
    primary: '#D97706',
    primaryDark: '#B45309',
    primaryLight: '#FEF3C7',
    accent: '#F59E0B',
    gradientFrom: '#F59E0B',
    gradientTo: '#EA580C',
    textLight: '#B45309',
    textDark: '#FBBF24',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FFFBEB',
    softBgDark: '#1F1406',
    borderLight: '#FDE68A',
    borderDark: '#78350F',
    ringRgb: '217, 119, 6',
    surfaceTintLight: '#FFFDF7',
    surfaceTintDark: '#120E06',
  },
  {
    id: 'mint',
    nameEn: 'Mint',
    nameBn: 'মিন্ট',
    primary: '#0891B2',
    primaryDark: '#0E7490',
    primaryLight: '#CFFAFE',
    accent: '#06B6D4',
    gradientFrom: '#06B6D4',
    gradientTo: '#0284C7',
    textLight: '#0E7490',
    textDark: '#22D3EE',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#ECFEFF',
    softBgDark: '#082026',
    borderLight: '#A5F3FC',
    borderDark: '#155E75',
    ringRgb: '8, 145, 178',
    surfaceTintLight: '#F4FEFF',
    surfaceTintDark: '#051217',
  },
  {
    id: 'ocean',
    nameEn: 'Ocean',
    nameBn: 'ওশান',
    primary: '#0284C7',
    primaryDark: '#0369A1',
    primaryLight: '#E0F2FE',
    accent: '#0EA5E9',
    gradientFrom: '#0EA5E9',
    gradientTo: '#0369A1',
    textLight: '#0369A1',
    textDark: '#38BDF8',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#F0F9FF',
    softBgDark: '#081C2E',
    borderLight: '#BAE6FD',
    borderDark: '#075985',
    ringRgb: '2, 132, 199',
    surfaceTintLight: '#F4FAFF',
    surfaceTintDark: '#05101A',
  },
  {
    id: 'violet',
    nameEn: 'Violet',
    nameBn: 'ভায়োলেট',
    primary: '#9333EA',
    primaryDark: '#7E22CE',
    primaryLight: '#F3E8FF',
    accent: '#C026D3',
    gradientFrom: '#A855F7',
    gradientTo: '#C026D3',
    textLight: '#7E22CE',
    textDark: '#C084FC',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FAF5FF',
    softBgDark: '#1B0C29',
    borderLight: '#E9D5FF',
    borderDark: '#581C87',
    ringRgb: '147, 51, 234',
    surfaceTintLight: '#FCF7FF',
    surfaceTintDark: '#13081B',
  },
  {
    id: 'sunset',
    nameEn: 'Sunset',
    nameBn: 'সানসেট',
    primary: '#E11D48',
    primaryDark: '#BE123C',
    primaryLight: '#FFE4E6',
    accent: '#F43F5E',
    gradientFrom: '#FB7185',
    gradientTo: '#E11D48',
    textLight: '#BE123C',
    textDark: '#FB7185',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FFF1F2',
    softBgDark: '#260A13',
    borderLight: '#FECDD3',
    borderDark: '#881337',
    ringRgb: '225, 29, 72',
    surfaceTintLight: '#FFF7F8',
    surfaceTintDark: '#1A070C',
  },
  {
    id: 'rose',
    nameEn: 'Rose',
    nameBn: 'রোজ',
    primary: '#A21CAF',
    primaryDark: '#86198F',
    primaryLight: '#FAE8FF',
    accent: '#C084FC',
    gradientFrom: '#EC4899',
    gradientTo: '#6366F1',
    textLight: '#86198F',
    textDark: '#E879F9',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FDF4FF',
    softBgDark: '#210A26',
    borderLight: '#F5D0FE',
    borderDark: '#701A75',
    ringRgb: '162, 28, 175',
    surfaceTintLight: '#FDF7FD',
    surfaceTintDark: '#150919',
  },
  {
    id: 'lime',
    nameEn: 'Lime',
    nameBn: 'লাইম',
    primary: '#16A34A',
    primaryDark: '#15803D',
    primaryLight: '#DCFCE7',
    accent: '#22C55E',
    gradientFrom: '#65A30D',
    gradientTo: '#16A34A',
    textLight: '#15803D',
    textDark: '#4ADE80',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#F0FDF4',
    softBgDark: '#072412',
    borderLight: '#BBF7D0',
    borderDark: '#14532D',
    ringRgb: '22, 163, 74',
    surfaceTintLight: '#F5FEF7',
    surfaceTintDark: '#06150B',
  },
  {
    id: 'gold',
    nameEn: 'Gold',
    nameBn: 'গোল্ড',
    primary: '#CA8A04',
    primaryDark: '#A16207',
    primaryLight: '#FEF9C3',
    accent: '#EA580C',
    gradientFrom: '#EAB308',
    gradientTo: '#EA580C',
    textLight: '#A16207',
    textDark: '#FACC15',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FEFCE8',
    softBgDark: '#241806',
    borderLight: '#FDE047',
    borderDark: '#713F12',
    ringRgb: '202, 138, 4',
    surfaceTintLight: '#FFFDF3',
    surfaceTintDark: '#190F04',
  },
  {
    id: 'crimson',
    nameEn: 'Crimson',
    nameBn: 'ক্রিমসন',
    primary: '#E52E2E',
    primaryDark: '#B71C1C',
    primaryLight: '#FDE8E8',
    accent: '#FF9800',
    gradientFrom: '#FF5840',
    gradientTo: '#E52E2E',
    textLight: '#C62828',
    textDark: '#FB7185',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FFF1F2',
    softBgDark: '#26080B',
    borderLight: '#FECACA',
    borderDark: '#7F1D1D',
    ringRgb: '229, 46, 46',
    surfaceTintLight: '#FFF8F8',
    surfaceTintDark: '#170608',
  },
  {
    id: 'cyber',
    nameEn: 'Cyber',
    nameBn: 'সাইবার',
    primary: '#2563EB',
    primaryDark: '#1D4ED8',
    primaryLight: '#DBEAFE',
    accent: '#38BDF8',
    gradientFrom: '#0284C7',
    gradientTo: '#2563EB',
    textLight: '#1D4ED8',
    textDark: '#60A5FA',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#EFF6FF',
    softBgDark: '#0A1936',
    borderLight: '#BFDBFE',
    borderDark: '#1E3A8A',
    ringRgb: '37, 99, 235',
    surfaceTintLight: '#F4F8FF',
    surfaceTintDark: '#060E1F',
  },
  {
    id: 'emerald',
    nameEn: 'Emerald',
    nameBn: 'এমেরাল্ড',
    primary: '#059669',
    primaryDark: '#047857',
    primaryLight: '#D1FAE5',
    accent: '#14B8A6',
    gradientFrom: '#10B981',
    gradientTo: '#047857',
    textLight: '#047857',
    textDark: '#34D399',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#ECFDF5',
    softBgDark: '#06261B',
    borderLight: '#A7F3D0',
    borderDark: '#064E3B',
    ringRgb: '5, 150, 105',
    surfaceTintLight: '#F3FCF9',
    surfaceTintDark: '#051510',
  },
  {
    id: 'royal',
    nameEn: 'Royal',
    nameBn: 'রয়্যাল',
    primary: '#7C3AED',
    primaryDark: '#6D28D9',
    primaryLight: '#EDE9FE',
    accent: '#EC4899',
    gradientFrom: '#6366F1',
    gradientTo: '#9333EA',
    textLight: '#6D28D9',
    textDark: '#A78BFA',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#F5F3FF',
    softBgDark: '#190C33',
    borderLight: '#DDD6FE',
    borderDark: '#4C1D95',
    ringRgb: '124, 58, 237',
    surfaceTintLight: '#F8F5FF',
    surfaceTintDark: '#10081E',
  },
  {
    id: 'berry',
    nameEn: 'Berry',
    nameBn: 'বেরি',
    primary: '#DB2777',
    primaryDark: '#BE185D',
    primaryLight: '#FCE7F3',
    accent: '#A855F7',
    gradientFrom: '#EC4899',
    gradientTo: '#BE185D',
    textLight: '#BE185D',
    textDark: '#F472B6',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FDF2F8',
    softBgDark: '#290A1E',
    borderLight: '#FBCFE8',
    borderDark: '#831843',
    ringRgb: '219, 39, 119',
    surfaceTintLight: '#FFF5FA',
    surfaceTintDark: '#1A0713',
  },
  {
    id: 'aurora',
    nameEn: 'Aurora',
    nameBn: 'অরোরা',
    primary: '#0D9488',
    primaryDark: '#0F766E',
    primaryLight: '#CCFBF1',
    accent: '#6366F1',
    gradientFrom: '#0D9488',
    gradientTo: '#4F46E5',
    textLight: '#0F766E',
    textDark: '#2DD4BF',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#F0FDFA',
    softBgDark: '#072424',
    borderLight: '#99F6E4',
    borderDark: '#134E4A',
    ringRgb: '13, 148, 136',
    surfaceTintLight: '#F4FCFB',
    surfaceTintDark: '#061414',
  },
  {
    id: 'coral',
    nameEn: 'Coral',
    nameBn: 'কোরাল',
    primary: '#EA580C',
    primaryDark: '#C2410C',
    primaryLight: '#FFEDD5',
    accent: '#FB7185',
    gradientFrom: '#F43F5E',
    gradientTo: '#EA580C',
    textLight: '#C2410C',
    textDark: '#FB923C',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#FFF7ED',
    softBgDark: '#291208',
    borderLight: '#FED7AA',
    borderDark: '#7C2D12',
    ringRgb: '234, 88, 12',
    surfaceTintLight: '#FFF8F4',
    surfaceTintDark: '#1A0C06',
  },
  {
    id: 'titanium',
    nameEn: 'Titanium',
    nameBn: 'টাইটানিয়াম',
    primary: '#475569',
    primaryDark: '#334155',
    primaryLight: '#E2E8F0',
    accent: '#64748B',
    gradientFrom: '#475569',
    gradientTo: '#334155',
    textLight: '#334155',
    textDark: '#E2E8F0',
    onPrimary: '#FFFFFF',
    onGradient: '#FFFFFF',
    softBgLight: '#F1F5F9',
    softBgDark: '#161B24',
    borderLight: '#CBD5E1',
    borderDark: '#334155',
    ringRgb: '71, 85, 105',
    surfaceTintLight: '#F6F8FB',
    surfaceTintDark: '#0B0E14',
  },
];

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  style: 'light',
  accent: 'crimson',
  pureBlackOled: false,
  wallpaperColours: false,
};

export function getAccentPreset(id?: AccentColorId | string | null): AccentPreset {
  return ACCENT_PRESETS.find((p) => p.id === id) || ACCENT_PRESETS.find((p) => p.id === 'crimson')!;
}

export function loadAppearanceSettings(): AppearanceSettings {
  try {
    const raw = safeStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
      const validStyle: ThemeStyleMode =
        parsed.style === 'system' ||
        parsed.style === 'light' ||
        parsed.style === 'dark' ||
        parsed.style === 'real_black'
          ? parsed.style
          : DEFAULT_APPEARANCE_SETTINGS.style;
      const validAccent = getAccentPreset(parsed.accent).id;
      return {
        style: validStyle,
        accent: validAccent,
        pureBlackOled: Boolean(parsed.pureBlackOled),
        wallpaperColours: Boolean(parsed.wallpaperColours),
      };
    }

    const legacyMain = safeStorage.getItem('protyasha_theme');
    const legacyAyByay = safeStorage.getItem('isp_dark_mode');
    const isDark = legacyMain === 'dark' || (legacyMain !== 'light' && legacyAyByay === 'true');
    return {
      ...DEFAULT_APPEARANCE_SETTINGS,
      style: isDark ? 'dark' : 'light',
    };
  } catch {
    return { ...DEFAULT_APPEARANCE_SETTINGS };
  }
}

export function resolveEffectiveDark(style: ThemeStyleMode): boolean {
  if (style === 'dark' || style === 'real_black') return true;
  if (style === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function resolveEffectiveRealBlack(settings: AppearanceSettings): boolean {
  const isDark = resolveEffectiveDark(settings.style);
  if (!isDark) return false;
  return settings.style === 'real_black' || settings.pureBlackOled;
}

export function applyAppearanceToDom(settings: AppearanceSettings): {
  isDark: boolean;
  isRealBlack: boolean;
  preset: AccentPreset;
} {
  const isDark = resolveEffectiveDark(settings.style);
  const isRealBlack = resolveEffectiveRealBlack(settings);
  const preset = getAccentPreset(settings.accent);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.classList.toggle('theme-oled-black', isRealBlack);
    root.classList.toggle('theme-wallpaper-tint', settings.wallpaperColours);

    root.setAttribute('data-theme-style', settings.style);
    root.setAttribute('data-accent', preset.id);

    const surfaceTint = isDark ? preset.surfaceTintDark : preset.surfaceTintLight;
    const pageBg = isRealBlack
      ? '#000000'
      : settings.wallpaperColours
        ? surfaceTint
        : isDark
          ? '#0f172a'
          : '#ffffff';
    const navBg = isRealBlack
      ? '#09090b'
      : settings.wallpaperColours
        ? (isDark ? '#111827' : '#ffffff')
        : isDark
          ? '#1e293b'
          : '#ffffff';

    root.style.setProperty('--brand-primary', preset.primary);
    root.style.setProperty('--brand-primary-dark', preset.primaryDark);
    root.style.setProperty('--brand-primary-light', preset.primaryLight);
    root.style.setProperty('--brand-accent', preset.accent);
    root.style.setProperty('--brand-grad-from', preset.gradientFrom);
    root.style.setProperty('--brand-grad-to', preset.gradientTo);
    root.style.setProperty('--brand-text', isDark ? preset.textDark : preset.textLight);
    root.style.setProperty('--brand-on-primary', preset.onPrimary);
    root.style.setProperty('--brand-on-gradient', preset.onGradient);
    root.style.setProperty('--brand-soft-bg', isDark ? preset.softBgDark : preset.softBgLight);
    root.style.setProperty('--brand-border', isDark ? preset.borderDark : preset.borderLight);
    root.style.setProperty('--brand-ring-rgb', preset.ringRgb);
    root.style.setProperty('--brand-surface-tint', surfaceTint);
    root.style.setProperty('--brand-page-bg', pageBg);
    root.style.setProperty('--brand-nav-bg', navBg);

    try {
      const metaThemeColor = document.querySelector('meta[name="theme-color"]');
      if (metaThemeColor) {
        metaThemeColor.setAttribute(
          'content',
          isRealBlack ? '#000000' : isDark ? '#0f172a' : preset.primary
        );
      }
    } catch {}
  }

  return { isDark, isRealBlack, preset };
}

export function saveAndApplyAppearance(
  updater: AppearanceSettings | ((prev: AppearanceSettings) => AppearanceSettings)
): AppearanceSettings {
  const prev = loadAppearanceSettings();
  const next = typeof updater === 'function' ? updater(prev) : updater;

  try {
    safeStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
    const isDark = resolveEffectiveDark(next.style);
    safeStorage.setItem('protyasha_theme', isDark ? 'dark' : 'light');
    safeStorage.setItem('isp_dark_mode', String(isDark));
    safeStorage.setItem('bill_theme', isDark ? 'dark' : 'light');
  } catch {}

  applyAppearanceToDom(next);

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED_EVENT, { detail: next }));
    } catch {}
  }

  return next;
}

export function initAppearanceSystem(): () => void {
  const current = loadAppearanceSettings();
  applyAppearanceToDom(current);

  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemChange = () => {
    const latest = loadAppearanceSettings();
    if (latest.style === 'system') {
      applyAppearanceToDom(latest);
      try {
        window.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED_EVENT, { detail: latest }));
      } catch {}
    }
  };

  try {
    mql.addEventListener('change', onSystemChange);
    return () => mql.removeEventListener('change', onSystemChange);
  } catch {
    mql.addListener(onSystemChange);
    return () => mql.removeListener(onSystemChange);
  }
}

export function useAppearanceSettings(): {
  settings: AppearanceSettings;
  isDark: boolean;
  isRealBlack: boolean;
  preset: AccentPreset;
  updateSettings: (
    updater: Partial<AppearanceSettings> | ((prev: AppearanceSettings) => AppearanceSettings)
  ) => void;
} {
  const [settings, setSettings] = useState<AppearanceSettings>(() => {
    const initial = loadAppearanceSettings();
    applyAppearanceToDom(initial);
    return initial;
  });

  useEffect(() => {
    const syncFromStorage = () => {
      const latest = loadAppearanceSettings();
      setSettings(latest);
    };

    const handleCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<AppearanceSettings>).detail;
      if (detail) {
        setSettings(detail);
      } else {
        syncFromStorage();
      }
    };

    window.addEventListener(APPEARANCE_CHANGED_EVENT, handleCustomEvent);
    return () => {
      window.removeEventListener(APPEARANCE_CHANGED_EVENT, handleCustomEvent);
    };
  }, []);

  const updateSettings = (
    updater: Partial<AppearanceSettings> | ((prev: AppearanceSettings) => AppearanceSettings)
  ) => {
    const updated = saveAndApplyAppearance((prev) =>
      typeof updater === 'function' ? updater(prev) : { ...prev, ...updater }
    );
    setSettings(updated);
  };

  return {
    settings,
    isDark: resolveEffectiveDark(settings.style),
    isRealBlack: resolveEffectiveRealBlack(settings),
    preset: getAccentPreset(settings.accent),
    updateSettings,
  };
}
