import {
  LoginTemplateColorOverride,
  LoginTemplateId,
  LoginTemplateLocaleCopy,
  LoginTemplateStartPage,
  LoginThemeConfig
} from '../types';
import bgFiberAuroraRouter from '../assets/images/bg_fiber_aurora_router_1797184804567.jpg';
import bgOnuPrismLounge from '../assets/images/bg_onu_prism_lounge_1797184803849.jpg';
import bgCrimsonFtthCore from '../assets/images/bg_ftth_crimson_core_1797184805841.jpg';
import bgEmeraldGponLink from '../assets/images/bg_emerald_gpon_link_1797184805351.jpg';
import bgSolarAmberMesh from '../assets/images/bg_solar_mesh_router_1797184806316.jpg';
import bgMidnightNocHub from '../assets/images/bg_midnight_noc_hub_1797184806930.jpg';

export const LOGIN_THEME_STORAGE_KEY = 'protyasha_login_theme_config';
export const LOGIN_LOGO_IMAGE_KEY = 'login_logo';

export interface LoginTemplateMeta {
  id: LoginTemplateId;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  tagBn: string;
  tagEn: string;
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  isDark?: boolean;
  hasAnimatedBackdrop?: boolean;
  backgroundImage?: string;
  defaultStartsWithWelcome: boolean;
}

export interface LoginColorPreset {
  id: string;
  labelBn: string;
  labelEn: string;
  mode: 'solid' | 'gradient';
  primary: string;
  secondary: string;
  gradientAngle: number;
}

export const LOGIN_COLOR_PRESETS: LoginColorPreset[] = [
  {
    id: 'solid_crimson',
    labelBn: 'লাল সলিড',
    labelEn: 'Crimson Solid',
    mode: 'solid',
    primary: '#E52E2E',
    secondary: '#991B1B',
    gradientAngle: 135
  },
  {
    id: 'solid_cobalt',
    labelBn: 'নীল সলিড',
    labelEn: 'Cobalt Solid',
    mode: 'solid',
    primary: '#0284C7',
    secondary: '#1D4ED8',
    gradientAngle: 135
  },
  {
    id: 'solid_emerald',
    labelBn: 'সবুজ সলিড',
    labelEn: 'Emerald Solid',
    mode: 'solid',
    primary: '#059669',
    secondary: '#065F46',
    gradientAngle: 135
  },
  {
    id: 'solid_violet',
    labelBn: 'বেগুনি সলিড',
    labelEn: 'Indigo Solid',
    mode: 'solid',
    primary: '#6D28D9',
    secondary: '#4C1D95',
    gradientAngle: 135
  },
  {
    id: 'grad_fiber_cyan',
    labelBn: 'ফাইবার সায়ান',
    labelEn: 'Fiber Cyan',
    mode: 'gradient',
    primary: '#06B6D4',
    secondary: '#1D4ED8',
    gradientAngle: 135
  },
  {
    id: 'grad_crimson_gold',
    labelBn: 'রয়্যাল রেড-অ্যাম্বার',
    labelEn: 'Crimson Amber',
    mode: 'gradient',
    primary: '#DC2626',
    secondary: '#F59E0B',
    gradientAngle: 135
  },
  {
    id: 'grad_emerald_teal',
    labelBn: 'জিপন পান্না',
    labelEn: 'GPON Jade',
    mode: 'gradient',
    primary: '#10B981',
    secondary: '#0F766E',
    gradientAngle: 135
  },
  {
    id: 'grad_sunset_magenta',
    labelBn: 'সানসেট রোজ',
    labelEn: 'Sunset Rose',
    mode: 'gradient',
    primary: '#F97316',
    secondary: '#DB2777',
    gradientAngle: 135
  },
  {
    id: 'grad_royal_purple',
    labelBn: 'ইন্ডিগো গ্লো',
    labelEn: 'Royal Glow',
    mode: 'gradient',
    primary: '#4F46E5',
    secondary: '#9333EA',
    gradientAngle: 135
  },
  {
    id: 'grad_midnight_slate',
    labelBn: 'নাইট গোল্ড',
    labelEn: 'Night Gold',
    mode: 'gradient',
    primary: '#F59E0B',
    secondary: '#1E293B',
    gradientAngle: 135
  }
];

export const LOGIN_TEMPLATES_META: LoginTemplateMeta[] = [
  {
    id: 'classic',
    titleBn: 'ক্লাসিক ডিফল্ট (বর্তমান ডিজাইন)',
    titleEn: 'Classic Default (Original)',
    subtitleBn: 'প্রত্যাশার আসল লাল-সাদা ২ কলাম ও ট্যাব লগইন ডিজাইন',
    subtitleEn: 'Original Protasha 2-column & tabbed login layout',
    tagBn: 'অফিসিয়াল ডিফল্ট',
    tagEn: 'Classic',
    primaryColor: '#E52E2E',
    secondaryColor: '#991B1B',
    surfaceColor: '#F8FAFC',
    defaultStartsWithWelcome: true
  },
  {
    id: 'fiber_aurora_router',
    titleBn: 'ফাইবার অরোরা রাউটার (অ্যানিমেটেড)',
    titleEn: 'Fiber Aurora Router (Animated)',
    subtitleBn: 'ব্লু-সায়ান অ্যানিমেটেড ফাইবার সিগন্যাল ও ওয়াইফাই রাউটার ব্যাকগ্রাউন্ড',
    subtitleEn: 'Animated dual-antenna WiFi router & glowing cyan fiber optic backdrop',
    tagBn: 'নতুন • রাউটার + ফাইবার',
    tagEn: 'New • Fiber Animated',
    primaryColor: '#0EA5E9',
    secondaryColor: '#1E40AF',
    surfaceColor: '#071529',
    isDark: true,
    hasAnimatedBackdrop: true,
    backgroundImage: bgFiberAuroraRouter,
    defaultStartsWithWelcome: true
  },
  {
    id: 'onu_prism_lounge',
    titleBn: 'অণু প্রিজম ফাইবার লাউঞ্জ (অ্যানিমেটেড)',
    titleEn: 'ONU Prism Fiber Lounge',
    subtitleBn: 'সাদা-সোনালি আর্কিটেকচারাল অণু ডিভাইস, ফাইবার ক্যাবল ও ক্লিন কার্ড',
    subtitleEn: 'Daylight minimalist GPON ONU terminal with coiled fiber cord',
    tagBn: 'নতুন • অণু + ক্যাবল',
    tagEn: 'New • ONU Clean',
    primaryColor: '#0284C7',
    secondaryColor: '#0F766E',
    surfaceColor: '#F8FAFC',
    hasAnimatedBackdrop: true,
    backgroundImage: bgOnuPrismLounge,
    defaultStartsWithWelcome: true
  },
  {
    id: 'crimson_ftth_core',
    titleBn: 'ক্রিমসন FTTH রাউটার কোর (অ্যানিমেটেড)',
    titleEn: 'Crimson FTTH Core Router',
    subtitleBn: 'রাউটার ও অণু ডিভাইস সংযুক্ত লাল ফাইবার ক্যাবল ও ডায়াগোনাল শোকেস',
    subtitleEn: 'Diagonal animated showcase with bridged router, ONU & crimson fiber',
    tagBn: 'নতুন • FTTH অ্যানিমেটেড',
    tagEn: 'New • FTTH Core',
    primaryColor: '#E11D48',
    secondaryColor: '#F59E0B',
    surfaceColor: '#FFFFFF',
    hasAnimatedBackdrop: true,
    backgroundImage: bgCrimsonFtthCore,
    defaultStartsWithWelcome: true
  },
  {
    id: 'emerald_gpon_link',
    titleBn: 'এমেরাল্ড GPON অণু লিংক (অ্যানিমেটেড)',
    titleEn: 'Emerald GPON ONU Link',
    subtitleBn: 'পান্না-সবুজ ফাইবার অপটিক স্ট্র্যান্ড, GPON অণু মডেম ও স্মার্ট প্যানেল',
    subtitleEn: 'Luminous emerald fiber strands & compact GPON ONU glass card',
    tagBn: 'নতুন • GPON ফাইবার',
    tagEn: 'New • GPON Link',
    primaryColor: '#059669',
    secondaryColor: '#064E3B',
    surfaceColor: '#ECFDF5',
    hasAnimatedBackdrop: true,
    backgroundImage: bgEmeraldGponLink,
    defaultStartsWithWelcome: true
  },
  {
    id: 'solar_amber_mesh',
    titleBn: 'সোলার অ্যাম্বার মেশ রাউটার (অ্যানিমেটেড)',
    titleEn: 'Solar Amber Mesh Router',
    subtitleBn: 'মেশ ওয়াইফাই রাউটার, দেয়াল ফাইবার বক্স ও উষ্ণ গোল্ডেন অ্যানিমেশন',
    subtitleEn: 'Warm architectural mesh WiFi router + fiber wall ONU outlet',
    tagBn: 'নতুন • মেশ ওয়াইফাই',
    tagEn: 'New • Mesh WiFi',
    primaryColor: '#D97706',
    secondaryColor: '#B45309',
    surfaceColor: '#FFFBEB',
    hasAnimatedBackdrop: true,
    backgroundImage: bgSolarAmberMesh,
    defaultStartsWithWelcome: true
  },
  {
    id: 'midnight_noc_hub',
    titleBn: 'মিডনাইট NOC রাউটার-অণু হাব (অ্যানিমেটেড)',
    titleEn: 'Midnight NOC Router & ONU',
    subtitleBn: 'ম্যাট ব্ল্যাক ৪-অ্যান্টেনা রাউটার, অণু ও কোবাল্ট-গোল্ড ফাইবার ব্যাকগ্রাউন্ড',
    subtitleEn: 'Executive dark NOC hub featuring 4-antenna router, ONU & fiber strands',
    tagBn: 'নতুন • NOC ডার্ক',
    tagEn: 'New • Dark NOC',
    primaryColor: '#F59E0B',
    secondaryColor: '#1D4ED8',
    surfaceColor: '#070B14',
    isDark: true,
    hasAnimatedBackdrop: true,
    backgroundImage: bgMidnightNocHub,
    defaultStartsWithWelcome: true
  },
  {
    id: 'sunset_coral',
    titleBn: 'কোরাল ইলাস্ট্রেশন স্টুডিও',
    titleEn: 'Sunset Coral Minimal',
    subtitleBn: 'সাদাসিধে কমলা-কোরাল থিম, ল্যাপটপ ইলাস্ট্রেশন ও ক্লিন ফর্ম',
    subtitleEn: 'Warm coral accents, seated character art & airy inputs',
    tagBn: 'মিনিমাল আর্ট',
    tagEn: 'Illustration',
    primaryColor: '#F15A24',
    secondaryColor: '#C2410C',
    surfaceColor: '#FFF5EF',
    defaultStartsWithWelcome: true
  },
  {
    id: 'crimson_fitness',
    titleBn: 'ক্রিমসন মেরুন স্প্লিট',
    titleEn: 'Crimson Burgundy Split',
    subtitleBn: 'গাঢ় মেরুন-লাল গ্রেডিয়েন্ট হেডার ও সাদা রাউন্ডেড কার্ড',
    subtitleEn: 'Deep burgundy split gradient hero & crisp sheet card',
    tagBn: 'প্রিমিয়াম স্প্লিট',
    tagEn: 'Split Card',
    primaryColor: '#9D0D27',
    secondaryColor: '#2A0815',
    surfaceColor: '#FFFFFF',
    defaultStartsWithWelcome: true
  },
  {
    id: 'sky_neumorphic',
    titleBn: 'স্কাই ব্লু নিউমরফিক',
    titleEn: 'Soft Sky Neumorphic',
    subtitleBn: 'থ্রিডি এমবসড হালকা নীল বাটন ও সফট শ্যাডো ডিজাইন',
    subtitleEn: 'Tactile embossed sky surfaces & glowing crest',
    tagBn: 'নিউমরফিজম',
    tagEn: 'Neumorphic',
    primaryColor: '#0284C7',
    secondaryColor: '#2563EB',
    surfaceColor: '#EAF2FA',
    defaultStartsWithWelcome: true
  },
  {
    id: 'blush_character',
    titleBn: 'ব্লাশ রোজ লাল হিরো',
    titleEn: 'Blush Rose Red Hero',
    subtitleBn: 'হালকা গোলাপি আভায় আধুনিক লাল ক্রেস্ট ও পিল বাটন',
    subtitleEn: 'Soft rose backdrop with vibrant crimson pill actions',
    tagBn: 'মডার্ন রোজ',
    tagEn: 'Rose Playful',
    primaryColor: '#EE0000',
    secondaryColor: '#B91C1C',
    surfaceColor: '#FFF1F3',
    defaultStartsWithWelcome: true
  },
  {
    id: 'cyan_wave',
    titleBn: 'আকাশী ফ্লুইড ওয়েভ',
    titleEn: 'Ocean Cyan Wave',
    subtitleBn: 'বাঁকানো আকাশী-সায়ান ওয়েভ হেডার ও লাইন-ইনপুট স্টাইল',
    subtitleEn: 'Curved fluid cyan wave header with sleek underlined fields',
    tagBn: 'ওয়েভ কার্ড',
    tagEn: 'Fluid Wave',
    primaryColor: '#0EA5E9',
    secondaryColor: '#0284C7',
    surfaceColor: '#F0F9FF',
    defaultStartsWithWelcome: true
  },
  {
    id: 'pcn_telecom_red',
    titleBn: 'টেলিকম ফাইবার রেড',
    titleEn: 'Crimson Fiber Telecom',
    subtitleBn: 'ফাইবার-অপটিক রেড গ্লো, গোল্ড ব্যাজ ও রাউন্ড আইকন কার্ড',
    subtitleEn: 'High-energy fiber optic crimson backdrop with gold trims',
    tagBn: 'ফাইবার রেড',
    tagEn: 'Telecom ISP',
    primaryColor: '#DC0000',
    secondaryColor: '#7F1D1D',
    surfaceColor: '#FFF5F5',
    defaultStartsWithWelcome: true
  },
  {
    id: 'pcn_portal_showcase',
    titleBn: 'প্রত্যাশা পোর্টাল শোকেস',
    titleEn: 'Portal Fiber Showcase',
    subtitleBn: 'ওয়েলকাম শোকেস ব্যানার, ৪টি সেবা ফিচার ও স্মার্ট লগইন কার্ড',
    subtitleEn: 'Hero telecom showcase welcome page + 4 service pillars',
    tagBn: 'ব্র্যান্ড শোকেস',
    tagEn: 'Showcase',
    primaryColor: '#DC0000',
    secondaryColor: '#991B1B',
    surfaceColor: '#FFF8F6',
    defaultStartsWithWelcome: true
  },
  {
    id: 'ice_frost_3d',
    titleBn: 'আইস ফ্লোটিং ক্রেস্ট',
    titleEn: 'Frosted Ice 3D Crest',
    subtitleBn: 'বরফ-সাদা ফ্রস্টেড গ্লাস লুক, ফ্লোটিং ক্রেস্ট ও ব্লু বাটন',
    subtitleEn: 'Atmospheric ice-blue backdrop with frosted 3D medallion',
    tagBn: 'ফ্রস্টেড গ্লাস',
    tagEn: '3D Frost',
    primaryColor: '#2563EB',
    secondaryColor: '#1D4ED8',
    surfaceColor: '#EDF3FF',
    defaultStartsWithWelcome: true
  },
  {
    id: 'emerald_fintech',
    titleBn: 'এমেরাল্ড ট্রাস্ট ফিনটেক',
    titleEn: 'Emerald Trust Fintech',
    subtitleBn: 'গাঢ় সবুজ আর্থিক হিসাব স্টাইল ও নির্ভরযোগ্য পেমেন্ট লুক',
    subtitleEn: 'Deep forest emerald trust card built for clean ledgers',
    tagBn: 'হিসাব ফিনটেক',
    tagEn: 'Fintech',
    primaryColor: '#047857',
    secondaryColor: '#064E3B',
    surfaceColor: '#ECFDF5',
    defaultStartsWithWelcome: true
  },
  {
    id: 'midnight_glass',
    titleBn: 'মিডনাইট গোল্ড গ্লাস',
    titleEn: 'Midnight Obsidian Gold',
    subtitleBn: 'ডার্ক নাইট মোড, গোল্ড অ্যাক্সেন্ট ও গ্লাসমরফিজম ডিজাইন',
    subtitleEn: 'Sleek dark obsidian canvas with warm gold highlights',
    tagBn: 'ডার্ক লাক্সারি',
    tagEn: 'Dark Glass',
    primaryColor: '#F59E0B',
    secondaryColor: '#0F172A',
    surfaceColor: '#090D16',
    isDark: true,
    defaultStartsWithWelcome: true
  },
  {
    id: 'royal_violet_split',
    titleBn: 'রয়্যাল ইন্ডিগো স্প্লিট',
    titleEn: 'Royal Indigo Split',
    subtitleBn: 'ইন্ডিগো-ভায়োলেট স্প্লিট ডিজাইন ও স্মুথ এলিভেটেড ফর্ম',
    subtitleEn: 'Crisp indigo architectural header & elevated white sheet',
    tagBn: 'রয়্যাল ইন্ডিগো',
    tagEn: 'Indigo Pro',
    primaryColor: '#4338CA',
    secondaryColor: '#312E81',
    surfaceColor: '#EEF2FF',
    defaultStartsWithWelcome: true
  },
  {
    id: 'bengal_heritage',
    titleBn: 'বাংলার লাল-সবুজ ঐতিহ্য',
    titleEn: 'Bengal Crimson & Emerald',
    subtitleBn: 'গাঢ় সবুজ ও লাল সমন্বয়ে দেশীয় ঐতিহ্যবাহী পোর্টাল থিম',
    subtitleEn: 'Rich emerald & crimson heritage palette for local trust',
    tagBn: 'লাল-সবুজ',
    tagEn: 'Heritage',
    primaryColor: '#006A4E',
    secondaryColor: '#F42A41',
    surfaceColor: '#F0FDF9',
    defaultStartsWithWelcome: true
  }
];

export const VALID_LOGIN_TEMPLATE_IDS = new Set<LoginTemplateId>(
  LOGIN_TEMPLATES_META.map((item) => item.id)
);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && HEX_COLOR_RE.test(val.trim());
}

export function darkenHex(hex: string, factor = 0.24): string {
  if (!isValidHexColor(hex)) return '#0F172A';
  const clean = hex.trim().slice(1);
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - factor)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - factor)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function hexToRgba(hex: string, alpha = 1): string {
  if (!isValidHexColor(hex)) return `rgba(229, 46, 46, ${alpha})`;
  const clean = hex.trim().slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildColorBackground(override: LoginTemplateColorOverride): string {
  if (override.mode === 'solid') {
    return override.primary;
  }
  const angle = Number.isFinite(override.gradientAngle)
    ? Math.max(0, Math.min(360, Number(override.gradientAngle)))
    : 135;
  return `linear-gradient(${angle}deg, ${override.primary}, ${override.secondary})`;
}

export function sanitizeTemplateColors(
  rawColors: unknown
): Partial<Record<LoginTemplateId, LoginTemplateColorOverride>> {
  const result: Partial<Record<LoginTemplateId, LoginTemplateColorOverride>> = {};
  if (!rawColors || typeof rawColors !== 'object') return result;

  Object.entries(rawColors as Record<string, unknown>).forEach(([key, val]) => {
    const id = key as LoginTemplateId;
    if (!VALID_LOGIN_TEMPLATE_IDS.has(id) || !val || typeof val !== 'object') return;
    const obj = val as Record<string, unknown>;
    const mode = obj.mode === 'solid' || obj.mode === 'gradient' ? obj.mode : null;
    if (!mode || !isValidHexColor(obj.primary)) return;
    const primary = obj.primary.trim().toUpperCase();
    const secondary = isValidHexColor(obj.secondary)
      ? obj.secondary.trim().toUpperCase()
      : darkenHex(primary, 0.25).toUpperCase();
    const gradientAngle =
      typeof obj.gradientAngle === 'number' && Number.isFinite(obj.gradientAngle)
        ? Math.max(0, Math.min(360, Math.round(obj.gradientAngle)))
        : 135;

    result[id] = {
      mode,
      primary,
      secondary,
      gradientAngle
    };
  });

  return result;
}

export const DEFAULT_LOGIN_COPY_BN: LoginTemplateLocaleCopy = {
  brandTitle: 'প্রত্যাশা ক্যাবল নেটওয়ার্ক',
  brandSubtitle: 'স্মার্ট নেটওয়ার্ক ও হিসাব খাতা',
  portalBadge: 'প্রত্যাশা ডিজিটাল পোর্টাল',
  welcomeBadge: 'স্বাগতম পোর্টালে',
  welcomeTitle: 'প্রত্যাশা ডিজিটাল পোর্টাল',
  welcomeSubtitle:
    'হাই-স্পিড অপটিক্যাল ফাইবার ইন্টারনেট, ক্যাবল বিল ও স্মার্ট হিসাব ব্যবস্থাপনা এক জায়গায়।',
  welcomeLoginBtn: 'লগইন করুন',
  welcomeRegisterBtn: 'নতুন একাউন্ট',
  loginTitle: 'স্বাগতম! লগইন করুন',
  loginSubtitle: 'আপনার মোবাইল নাম্বার ও গোপনীয় পিন দিয়ে প্রবেশ করুন',
  phoneLabel: 'মোবাইল নাম্বার বা এডমিন আইডি',
  phonePlaceholder: '০১XXXXXXXXX অথবা admin',
  pinLabel: 'গোপনীয় পিন নম্বর',
  loginBtn: 'লগইন করুন',
  resetPinLink: 'পাসওয়ার্ড / পিন রিসেট',
  noAccountPrompt: 'নতুন ব্যবহারকারী?',
  goToRegisterLink: 'নতুন একাউন্ট খুলুন',
  registerTitle: 'নতুন একাউন্ট তৈরি করুন',
  registerSubtitle: 'মাত্র ৩০ সেকেন্ডে আপনার মোবাইল নাম্বার দিয়ে রেজিস্ট্রেশন সম্পন্ন করুন',
  nameLabel: 'আপনার পূর্ণ নাম',
  namePlaceholder: 'যেমন: মো: সুমন হোসেন',
  regPhoneLabel: 'মোবাইল নাম্বার',
  regPhonePlaceholder: '01XXXXXXXXX',
  setPinLabel: 'গোপন পিন',
  confirmPinLabel: 'পিন নিশ্চিত করুন',
  registerBtn: 'অ্যাকাউন্ট তৈরি করুন',
  hasAccountPrompt: 'আগে থেকেই একাউন্ট আছে?',
  goToLoginLink: 'লগইন করুন',
  visitorBtn: 'সরাসরি ভিজিটর হিসেবে দেখুন (লগইন ছাড়া)',
  noticeTag: 'জরুরি নোটিশ',
  noticeText:
    '⚠️ রক্ষণাবেক্ষণ বা বিশেষ কারণে কিছু সেবা সাময়িকভাবে বন্ধ বা সীমিত থাকতে পারে। যে কোনো প্রয়োজনে বা সহযোগিতায় ০১৭৭৭৮৭৭২০৭ নাম্বারে যোগাযোগ করুন।',
  sidebarTagline: 'ডিজিটাল সেবার স্মার্ট মাধ্যম',
  featureOne: '২৪/৭ অটোমেটেড ক্যাবল বিল বুকিং',
  featureTwo: 'স্মার্ট ও বাফারিংহীন ইন্টারনেট প্যাকেজ',
  copyright: '© ২০২৬ প্রত্যাশা ডিজিটাল পোর্টাল'
};

export const DEFAULT_LOGIN_COPY_EN: LoginTemplateLocaleCopy = {
  brandTitle: 'Protasha Cable Network',
  brandSubtitle: 'Smart Network & Ledger',
  portalBadge: 'Protasha Digital Portal',
  welcomeBadge: 'Welcome Portal',
  welcomeTitle: 'Protasha Digital Portal',
  welcomeSubtitle:
    'High-speed optical fiber internet, automated cable billing, and smart ledger management in one portal.',
  welcomeLoginBtn: 'Sign In',
  welcomeRegisterBtn: 'Create Account',
  loginTitle: 'Welcome Back!',
  loginSubtitle: 'Sign in with your mobile number and security PIN',
  phoneLabel: 'Mobile Number or Admin ID',
  phonePlaceholder: '01XXXXXXXXX or admin',
  pinLabel: 'Security PIN',
  loginBtn: 'Log In',
  resetPinLink: 'Reset PIN / Password',
  noAccountPrompt: 'New to Protasha?',
  goToRegisterLink: 'Create Account',
  registerTitle: 'Create Your Account',
  registerSubtitle: 'Register in seconds using your mobile number and a private PIN',
  nameLabel: 'Full Name',
  namePlaceholder: 'e.g. Md. Sumon Hossain',
  regPhoneLabel: 'Mobile Number',
  regPhonePlaceholder: '01XXXXXXXXX',
  setPinLabel: 'Set PIN',
  confirmPinLabel: 'Confirm PIN',
  registerBtn: 'Create Account',
  hasAccountPrompt: 'Already have an account?',
  goToLoginLink: 'Sign In',
  visitorBtn: 'Browse as Guest Visitor (No login needed)',
  noticeTag: 'Notice',
  noticeText:
    '⚠️ Emergency Notice: Some services may be temporarily limited or under maintenance. For assistance, contact 01777877207.',
  sidebarTagline: 'Smart Digital Portal',
  featureOne: '24/7 Automated Cable Billing',
  featureTwo: 'Smart Bufferless Internet Packs',
  copyright: '© 2026 Protasha Digital Portal'
};

export const DEFAULT_LOGIN_THEME_CONFIG: LoginThemeConfig = {
  templateId: 'classic',
  startPage: 'auto',
  logoUrl: '',
  showNoticeBar: true,
  showFooterLinks: true,
  templateColors: {},
  copy: {
    bn: { ...DEFAULT_LOGIN_COPY_BN },
    en: { ...DEFAULT_LOGIN_COPY_EN }
  },
  updatedAt: ''
};

function mergeCopyLocale(
  rawLocale: unknown,
  fallback: LoginTemplateLocaleCopy
): LoginTemplateLocaleCopy {
  const src = rawLocale && typeof rawLocale === 'object' ? (rawLocale as Record<string, unknown>) : {};
  const result: LoginTemplateLocaleCopy = { ...fallback };
  (Object.keys(fallback) as (keyof LoginTemplateLocaleCopy)[]).forEach((key) => {
    const val = src[key];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed.length > 0) {
        result[key] = trimmed;
      }
    }
  });
  return result;
}

export function getLoginTemplateMeta(templateId?: string | null): LoginTemplateMeta {
  const match = LOGIN_TEMPLATES_META.find((t) => t.id === templateId);
  return match || LOGIN_TEMPLATES_META[0];
}

export function mergeLoginThemeConfig(raw: unknown): LoginThemeConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawTemplateId = typeof src.templateId === 'string' ? (src.templateId as LoginTemplateId) : 'classic';
  const templateId: LoginTemplateId = VALID_LOGIN_TEMPLATE_IDS.has(rawTemplateId)
    ? rawTemplateId
    : 'classic';

  const rawStartPage = typeof src.startPage === 'string' ? src.startPage : 'auto';
  const startPage: LoginTemplateStartPage =
    rawStartPage === 'welcome' || rawStartPage === 'login' || rawStartPage === 'auto'
      ? rawStartPage
      : 'auto';

  const logoUrl = typeof src.logoUrl === 'string' ? src.logoUrl.trim() : '';
  const showNoticeBar = typeof src.showNoticeBar === 'boolean' ? src.showNoticeBar : true;
  const showFooterLinks = typeof src.showFooterLinks === 'boolean' ? src.showFooterLinks : true;

  const rawCopy = src.copy && typeof src.copy === 'object' ? (src.copy as Record<string, unknown>) : {};
  const templateColors = sanitizeTemplateColors(src.templateColors);

  return {
    templateId,
    startPage,
    logoUrl,
    showNoticeBar,
    showFooterLinks,
    templateColors,
    copy: {
      bn: mergeCopyLocale(rawCopy.bn, DEFAULT_LOGIN_COPY_BN),
      en: mergeCopyLocale(rawCopy.en, DEFAULT_LOGIN_COPY_EN)
    },
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : '',
    updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy : undefined
  };
}
