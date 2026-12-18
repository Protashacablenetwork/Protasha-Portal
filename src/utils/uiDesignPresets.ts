import { useEffect, useState } from 'react';
import { safeStorage } from './safeStorage';

export type UiDesignId =
  | 'classic_protyasha'
  | 'pastel_bento'
  | 'sky_glass'
  | 'indigo_cloud'
  | 'widget_orange'
  | 'violet_storage'
  | 'azure_telemetry'
  | 'emerald_islamic'
  | 'obsidian_luxe'
  | 'minimal_nordic';

export type UiCornerStyle = 'auto' | 'rounded' | 'sharp' | 'pill';

export interface UiDesignCustomColors {
  primaryHex?: string;
  secondaryHex?: string;
  accentHex?: string;
  canvasLightHex?: string;
  canvasDarkHex?: string;
}

export interface UiDesignConfig {
  id: 'ui_design_config';
  designId: UiDesignId;
  showHeroBanner: boolean;
  cardCornerStyle: UiCornerStyle;
  customColors?: Partial<Record<UiDesignId, UiDesignCustomColors>>;
  updatedAt: string;
  updatedBy?: string;
}

export interface UiDesignMeta {
  id: UiDesignId;
  number: number;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  tagBn: string;
  tagEn: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  canvasLightHex: string;
  canvasDarkHex: string;
  cardRadiusClass: string;
  layoutSummaryBn: string;
  layoutSummaryEn: string;
  navStyle: 'curved' | 'floating_pill' | 'glass_pill' | 'minimal_bar' | 'docked_clean';
}

export const UI_DESIGN_STORAGE_KEY = 'protyasha_ui_design_v1';
export const UI_DESIGN_CHANGED_EVENT = 'protyasha-ui-design-changed';

export const UI_DESIGN_PRESETS: UiDesignMeta[] = [
  {
    id: 'classic_protyasha',
    number: 1,
    titleBn: 'ক্লাসিক প্রত্যাশা (অফিসিয়াল)',
    titleEn: 'Classic Protasha (Default)',
    subtitleBn: 'আসল সিনিক ব্যানার, ফ্লোটিং ব্যালেন্স পিল, ২-কলাম পোর্টাল ও কার্ভড বটম নেভ',
    subtitleEn: 'Original scenic hero cover, overlapping balance pill & curved notch dock',
    tagBn: 'অরিজিনাল',
    tagEn: 'Classic',
    primaryHex: '#E52E2E',
    secondaryHex: '#0F172A',
    accentHex: '#F97316',
    canvasLightHex: '#FFFFFF',
    canvasDarkHex: '#0F172A',
    cardRadiusClass: 'rounded-3xl',
    layoutSummaryBn: 'সিনিক কভার · ২+১ ফিচার · কার্ভড নেভ',
    layoutSummaryEn: 'Scenic Cover · 2+1 Grid · Curved Dock',
    navStyle: 'curved'
  },
  {
    id: 'pastel_bento',
    number: 2,
    titleBn: 'প্যাস্টেল বেন্টো বিজনেস',
    titleEn: 'Pastel Bento Business',
    subtitleBn: 'পার্পল আর্নিংস ব্যালেন্স, রঙিন প্যাস্টেল স্ট্রিপ ও ২×২ বেন্টো ইনসাইট গ্রিড',
    subtitleEn: 'Lavender canvas, violet hero balance, pastel order rows & 2x2 insight tiles',
    tagBn: 'বেন্টো প্রো',
    tagEn: 'Bento',
    primaryHex: '#6D28D9',
    secondaryHex: '#A855F7',
    accentHex: '#10B981',
    canvasLightHex: '#F5F4FB',
    canvasDarkHex: '#0E0C1D',
    cardRadiusClass: 'rounded-3xl',
    layoutSummaryBn: 'ল্যাভেন্ডার হেডার · প্যাস্টেল রো · ২×২ বেন্টো',
    layoutSummaryEn: 'Clean Greeting · Pastel Rows · 2x2 Grid',
    navStyle: 'floating_pill'
  },
  {
    id: 'sky_glass',
    number: 3,
    titleBn: 'স্কাই গ্লাসমরফিজম',
    titleEn: 'Sky Glassmorphism',
    subtitleBn: 'আকাশী নীল ব্লার-গ্লাস ক্যানভাস, সেন্টার্ড গ্লোয়িং ব্যালেন্স অর্ব ও গ্লাস ডক',
    subtitleEn: 'Ice-blue atmospheric backdrop, glowing circular balance ring & frosted glass cards',
    tagBn: 'গ্লাস UI',
    tagEn: 'Glass',
    primaryHex: '#0EA5E9',
    secondaryHex: '#38BDF8',
    accentHex: '#0284C7',
    canvasLightHex: '#E0F2FE',
    canvasDarkHex: '#07172A',
    cardRadiusClass: 'rounded-[28px]',
    layoutSummaryBn: 'গ্লোয়িং ব্যালেন্স রিং · ফ্রস্টেড গ্লাস · ফ্লোটিং পিল',
    layoutSummaryEn: 'Glowing Orb · Frosted Tiles · Glass Pill',
    navStyle: 'glass_pill'
  },
  {
    id: 'indigo_cloud',
    number: 4,
    titleBn: 'ইন্ডিগো ক্লাউড স্টুডিও',
    titleEn: 'Indigo Cloud Studio',
    subtitleBn: 'ইলেকট্রিক ইন্ডিগো ব্যালেন্স কার্ড, ৩-কলাম আইকন টাইল ও স্লিক লিস্ট স্টাইল',
    subtitleEn: 'Crisp white studio with vibrant indigo hero banner, 3-col folder shortcuts & sleek rows',
    tagBn: 'মডার্ন SaaS',
    tagEn: 'SaaS',
    primaryHex: '#4F46E5',
    secondaryHex: '#6366F1',
    accentHex: '#06B6D4',
    canvasLightHex: '#F8FAFC',
    canvasDarkHex: '#0B1021',
    cardRadiusClass: 'rounded-2xl',
    layoutSummaryBn: 'ইন্ডিগো হিরো · ৩-কলাম শর্টকাট · লিস্ট রো',
    layoutSummaryEn: 'Indigo Banner · 3-Col Tiles · Clean Rows',
    navStyle: 'floating_pill'
  },
  {
    id: 'widget_orange',
    number: 5,
    titleBn: 'অরেঞ্জ উইজেট বোর্ড',
    titleEn: 'Orange Widget Board',
    subtitleBn: 'স্প্লিট অ্যাজুর+KPI বোর্ড, অরেঞ্জ আর্চ ব্যালেন্স উইজেট ও রঙিন ২×৩ বক্স',
    subtitleEn: 'Split hero + stacked metrics, bright orange arc balance widget & vivid icon box',
    tagBn: 'উইজেট বোর্ড',
    tagEn: 'Widgets',
    primaryHex: '#FF6D00',
    secondaryHex: '#0284C7',
    accentHex: '#F59E0B',
    canvasLightHex: '#F1F5F9',
    canvasDarkHex: '#0D1117',
    cardRadiusClass: 'rounded-3xl',
    layoutSummaryBn: 'স্প্লিট KPI বোর্ড · অরেঞ্জ মিটার · ২×৩ আইকন বক্স',
    layoutSummaryEn: 'Split Hero + KPI · Orange Arc · 2x3 Box',
    navStyle: 'floating_pill'
  },
  {
    id: 'violet_storage',
    number: 6,
    titleBn: 'ভায়োলেট স্মার্ট প্যানেল',
    titleEn: 'Violet Smart Panel',
    subtitleBn: '৩-কলাম অ্যাম্বার-পিংক-টিল স্ট্যাট কার্ড, ডুয়াল গ্র্যাডিয়েন্ট ও স্লাইডার মিটার',
    subtitleEn: 'Violet header bar, saturated 3-col metric trio (amber/pink/teal) & split gradient cards',
    tagBn: 'স্মার্ট ৩ডি',
    tagEn: 'Smart 3D',
    primaryHex: '#7C3AED',
    secondaryHex: '#EC4899',
    accentHex: '#14B8A6',
    canvasLightHex: '#F3F0FF',
    canvasDarkHex: '#120B24',
    cardRadiusClass: 'rounded-[26px]',
    layoutSummaryBn: 'ভায়োলেট বার · ৩ রঙা স্ট্যাটস · ডুয়াল কার্ড',
    layoutSummaryEn: 'Violet Slider · 3-Color Trio · Split Duo',
    navStyle: 'floating_pill'
  },
  {
    id: 'azure_telemetry',
    number: 7,
    titleBn: 'অ্যাজুর সিস্টেম টেলিমেট্রি',
    titleEn: 'Azure System Telemetry',
    subtitleBn: 'ব্লু ডোম হেডার, সেগমেন্টেড আর্ক ব্যালেন্স গেজ ও স্ট্রাইপড প্রগ্রেস কার্ড',
    subtitleEn: 'Azure blue top dome, segmented radial arc meter & striped horizontal telemetry bars',
    tagBn: 'টেলিমেট্রি',
    tagEn: 'Telemetry',
    primaryHex: '#0284C7',
    secondaryHex: '#2563EB',
    accentHex: '#F97316',
    canvasLightHex: '#F4F7FB',
    canvasDarkHex: '#08111E',
    cardRadiusClass: 'rounded-2xl',
    layoutSummaryBn: 'অ্যাজুর ডোম · আর্ক মিটার · স্ট্রাইপড বার',
    layoutSummaryEn: 'Azure Dome · Arc Gauge · Progress Strips',
    navStyle: 'docked_clean'
  },
  {
    id: 'emerald_islamic',
    number: 8,
    titleBn: 'এমেরাল্ড ব্যাংকিং সুইট',
    titleEn: 'Emerald Banking Suite',
    subtitleBn: 'অভিজাত সবুজ-সোনালি ফিনটেক, স্মার্ট ভিসা কার্ড ব্যালেন্স ও ৩-কলাম পোর্টাল',
    subtitleEn: 'Forest emerald & warm gold fintech, embossed debit-style balance card & 3-col deck',
    tagBn: 'প্রিমিয়াম ব্যাংকিং',
    tagEn: 'Fintech',
    primaryHex: '#059669',
    secondaryHex: '#064E3B',
    accentHex: '#D97706',
    canvasLightHex: '#F0FDF9',
    canvasDarkHex: '#041712',
    cardRadiusClass: 'rounded-2xl',
    layoutSummaryBn: 'এমেরাল্ড কার্ড · গোল্ড অ্যাক্সেন্ট · ৩-কলাম ডেক',
    layoutSummaryEn: 'Debit Balance · Gold Trim · 3-Col Deck',
    navStyle: 'docked_clean'
  },
  {
    id: 'obsidian_luxe',
    number: 9,
    titleBn: 'অবসিডিয়ান এক্সিকিউটিভ লাক্সারি',
    titleEn: 'Obsidian Executive Luxe',
    subtitleBn: 'রয়্যাল কার্বন-গোল্ড লেআউট, ওয়াইড এডিটোরিয়াল কার্ড ও শ্যাম্পেন অ্যাক্সেন্ট',
    subtitleEn: 'Carbon obsidian & brushed champagne gold architectural dashboard with wide executive cards',
    tagBn: 'লাক্সারি VIP',
    tagEn: 'Executive',
    primaryHex: '#D97706',
    secondaryHex: '#111827',
    accentHex: '#F59E0B',
    canvasLightHex: '#F5F4F0',
    canvasDarkHex: '#09090B',
    cardRadiusClass: 'rounded-2xl',
    layoutSummaryBn: 'কার্বন-গোল্ড হিরো · ওয়াইড স্ট্যাক · স্লিক ডক',
    layoutSummaryEn: 'Carbon Hero · Wide Stack · Luxe Dock',
    navStyle: 'floating_pill'
  },
  {
    id: 'minimal_nordic',
    number: 10,
    titleBn: 'নর্ডিক মিনিমাল সুইস',
    titleEn: 'Nordic Minimal Swiss',
    subtitleBn: 'হাই-হোয়াইটস্পেস, তীক্ষ্ণ হেয়ারলাইন বর্ডার, বোল্ড টাইপোগ্রাফি ও ১+২ গ্রিড',
    subtitleEn: 'Architectural Swiss minimalism with crisp 1px borders, bold tabular type & 1+2 grid',
    tagBn: 'মিনিমালিস্ট',
    tagEn: 'Swiss',
    primaryHex: '#18181B',
    secondaryHex: '#3F3F46',
    accentHex: '#E52E2E',
    canvasLightHex: '#FAFAFA',
    canvasDarkHex: '#09090B',
    cardRadiusClass: 'rounded-xl',
    layoutSummaryBn: 'সুইস হেয়ারলাইন · ১+২ বেন্টো · মিনিমাল বার',
    layoutSummaryEn: 'Crisp 1px Grid · 1+2 Hero · Hairline Nav',
    navStyle: 'minimal_bar'
  }
];

export const DEFAULT_UI_DESIGN_CONFIG: UiDesignConfig = {
  id: 'ui_design_config',
  designId: 'classic_protyasha',
  showHeroBanner: true,
  cardCornerStyle: 'auto',
  updatedAt: ''
};

export function getUiDesignMeta(designId?: string | null): UiDesignMeta {
  return (
    UI_DESIGN_PRESETS.find((item) => item.id === designId) ||
    UI_DESIGN_PRESETS[0]
  );
}

export function mergeUiDesignConfig(raw?: Partial<UiDesignConfig> | null): UiDesignConfig {
  const matched = getUiDesignMeta(raw?.designId);
  const corner: UiCornerStyle =
    raw?.cardCornerStyle === 'rounded' ||
    raw?.cardCornerStyle === 'sharp' ||
    raw?.cardCornerStyle === 'pill'
      ? raw.cardCornerStyle
      : 'auto';

  return {
    id: 'ui_design_config',
    designId: matched.id,
    showHeroBanner: raw?.showHeroBanner !== false,
    cardCornerStyle: corner,
    customColors: raw?.customColors && typeof raw.customColors === 'object' ? raw.customColors : {},
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
    ...(typeof raw?.updatedBy === 'string' && raw.updatedBy
      ? { updatedBy: raw.updatedBy }
      : {})
  };
}

export function loadUiDesignConfig(): UiDesignConfig {
  try {
    const raw = safeStorage.getItem(UI_DESIGN_STORAGE_KEY);
    if (raw) {
      return mergeUiDesignConfig(JSON.parse(raw));
    }
  } catch {}
  return { ...DEFAULT_UI_DESIGN_CONFIG };
}

export function applyUiDesignToDom(config: UiDesignConfig): UiDesignMeta {
  const merged = mergeUiDesignConfig(config);
  const meta = getUiDesignMeta(merged.designId);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-ui-design', merged.designId);
    root.setAttribute('data-ui-corner', merged.cardCornerStyle);
    root.setAttribute('data-ui-hero', merged.showHeroBanner ? 'show' : 'hide');

    const custom = merged.customColors?.[merged.designId];
    if (custom) {
      if (custom.primaryHex) root.style.setProperty('--ui-custom-primary', custom.primaryHex);
      else root.style.removeProperty('--ui-custom-primary');

      if (custom.secondaryHex) root.style.setProperty('--ui-custom-secondary', custom.secondaryHex);
      else root.style.removeProperty('--ui-custom-secondary');

      if (custom.accentHex) root.style.setProperty('--ui-custom-accent', custom.accentHex);
      else root.style.removeProperty('--ui-custom-accent');

      if (custom.canvasLightHex) {
        root.style.setProperty('--ui-custom-canvas-light', custom.canvasLightHex);
        if (!root.classList.contains('dark')) {
          root.style.setProperty('--ui-page-bg', custom.canvasLightHex);
        }
      } else {
        root.style.removeProperty('--ui-custom-canvas-light');
      }

      if (custom.canvasDarkHex) {
        root.style.setProperty('--ui-custom-canvas-dark', custom.canvasDarkHex);
        if (root.classList.contains('dark')) {
          root.style.setProperty('--ui-page-bg', custom.canvasDarkHex);
        }
      } else {
        root.style.removeProperty('--ui-custom-canvas-dark');
      }
    } else {
      root.style.removeProperty('--ui-custom-primary');
      root.style.removeProperty('--ui-custom-secondary');
      root.style.removeProperty('--ui-custom-accent');
      root.style.removeProperty('--ui-custom-canvas-light');
      root.style.removeProperty('--ui-custom-canvas-dark');
    }
  }

  return meta;
}

export function saveAndApplyUiDesign(
  config: UiDesignConfig | ((prev: UiDesignConfig) => UiDesignConfig)
): UiDesignConfig {
  const prev = loadUiDesignConfig();
  const next = mergeUiDesignConfig(
    typeof config === 'function' ? config(prev) : config
  );

  try {
    safeStorage.setItem(UI_DESIGN_STORAGE_KEY, JSON.stringify(next));
  } catch {}

  applyUiDesignToDom(next);

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(UI_DESIGN_CHANGED_EVENT, { detail: next }));
    } catch {}
  }

  return next;
}

export function initUiDesignSystem(): void {
  applyUiDesignToDom(loadUiDesignConfig());
}

export function useUiDesign(): {
  config: UiDesignConfig;
  designId: UiDesignId;
  meta: UiDesignMeta;
  isClassic: boolean;
} {
  const [config, setConfig] = useState<UiDesignConfig>(() => {
    const initial = loadUiDesignConfig();
    applyUiDesignToDom(initial);
    return initial;
  });

  useEffect(() => {
    const handleEvent = (e: Event) => {
      const detail = (e as CustomEvent<UiDesignConfig>).detail;
      if (detail) {
        setConfig(mergeUiDesignConfig(detail));
      } else {
        setConfig(loadUiDesignConfig());
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === UI_DESIGN_STORAGE_KEY) {
        const latest = loadUiDesignConfig();
        applyUiDesignToDom(latest);
        setConfig(latest);
      }
    };

    window.addEventListener(UI_DESIGN_CHANGED_EVENT, handleEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(UI_DESIGN_CHANGED_EVENT, handleEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const meta = getUiDesignMeta(config.designId);
  return {
    config,
    designId: config.designId,
    meta,
    isClassic: config.designId === 'classic_protyasha'
  };
}
