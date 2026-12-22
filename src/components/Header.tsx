import React, { useState, useEffect, useRef } from 'react';
import { Bell, Camera, ShieldCheck, Sun, Moon, CloudMoon, CloudRain, Cloud, CloudLightning, Sparkles } from 'lucide-react';
import { Language, UserSession } from '../types';
import { getGreeting, toBengaliNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { safeStorage } from '../utils/safeStorage';
import { useUiDesign, UiDesignId } from '../utils/uiDesignPresets';
import type { WeatherData } from '../utils/weatherService';
import scenicLandscape from '../assets/images/scenic_river_bridge_landscape_1792226647109.jpg';

interface HeaderProps {
  lang: Language;
  user: UserSession | null;
  adminAvatar?: string;
  unreadCount: number;
  onOpenNotifications: () => void;
  onOpenProfile: () => void;
  onOpenWeather: () => void;
  onOpenPrayerTimes?: () => void;
  onOpenLogin?: () => void;
  onLogout?: () => void;
  weatherData?: WeatherData | null;
}

const DARK_HERO_DESIGNS = new Set<UiDesignId>([
  'classic_protyasha',
  'sky_glass',
  'azure_telemetry',
  'emerald_islamic',
  'obsidian_luxe'
]);

export const HeaderTopBar: React.FC<HeaderProps> = ({
  lang,
  user,
  adminAvatar,
  unreadCount,
  onOpenNotifications,
  onOpenProfile,
  onOpenWeather,
  onOpenPrayerTimes,
  weatherData: propWeatherData
}) => {
  const { config, designId } = useUiDesign();
  const greeting = getGreeting(lang);
  const isAdmin = user?.role === 'admin';
  const isSubAdmin = user?.role === 'sub-admin';
  const isStaff = user?.role === 'staff';
  const rawAvatar =
    user?.avatarUrl ||
    (isAdmin
      ? adminAvatar ||
        (typeof window !== 'undefined'
          ? safeStorage.getItem('protyasha_admin_avatar') ||
            safeStorage.getItem('protyasha_img_avatar_admin') ||
            ''
          : '')
      : typeof window !== 'undefined' && user?.id
        ? safeStorage.getItem(`protyasha_img_avatar_user_${user.id}`) || ''
        : '');
  const displayAvatar = rawAvatar ? String(rawAvatar).trim() : '';

  const [internalWeather, setInternalWeather] = useState<WeatherData | null>(null);
  const [isInkScrolled, setIsInkScrolled] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const headerBackdropRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [displayAvatar]);

  const loadWeather = () => {
    import('../utils/weatherService')
      .then(({ fetchLiveWeather }) => fetchLiveWeather())
      .then((data) => {
        if (data) setInternalWeather(data);
      })
      .catch(() => {});
  };

  const hasDarkHeroBehind = config.showHeroBanner && DARK_HERO_DESIGNS.has(designId);

  useEffect(() => {
    const initialWeatherTimer = propWeatherData ? undefined : setTimeout(loadWeather, 4500);
    const interval = setInterval(loadWeather, 10 * 60 * 1000);

    const supportsScrollTimeline =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('animation-timeline', 'scroll()');
    const isAlwaysSolidHeader = !hasDarkHeroBehind && designId === 'minimal_nordic';

    let lastScrolledState = false;
    const updateScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const next = Math.min(1, Math.max(0, y / 140));

      // Fallback only when CSS scroll-driven animation is unavailable; update synchronously so it shows while dragging
      if (!supportsScrollTimeline && headerBackdropRef.current) {
        headerBackdropRef.current.style.opacity = isAlwaysSolidHeader ? '1' : next.toFixed(3);
      }

      if (hasDarkHeroBehind) {
        const nextScrolled = next > 0.35;
        if (nextScrolled !== lastScrolledState) {
          lastScrolledState = nextScrolled;
          setIsInkScrolled(nextScrolled);
        }
      }
    };

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        updateScroll();
      }
    };

    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    if (!supportsScrollTimeline) {
      window.addEventListener('touchmove', updateScroll, { passive: true });
    }
    window.addEventListener('pageshow', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      clearTimeout(initialWeatherTimer);
      clearInterval(interval);
      window.removeEventListener('scroll', updateScroll);
      window.removeEventListener('touchmove', updateScroll);
      window.removeEventListener('pageshow', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [propWeatherData, hasDarkHeroBehind, designId]);

  const weatherData = propWeatherData || internalWeather;
  const useLightInkOverHero = hasDarkHeroBehind && !isInkScrolled;
  const roleLabel = isAdmin
    ? lang === 'bn'
      ? 'এডমিন'
      : 'Admin'
    : isSubAdmin
      ? lang === 'bn'
        ? 'সাব-এডমিন'
        : 'Sub-Admin'
      : isStaff
        ? lang === 'bn'
          ? 'স্টাফ'
          : 'Staff'
        : user?.role === 'user'
          ? lang === 'bn'
            ? 'সদস্য'
            : 'Member'
          : lang === 'bn'
            ? 'ভিজিটর'
            : 'Visitor';

  const getHeaderBackdropClass = () => {
    if (designId === 'pastel_bento') {
      return 'bg-[#F5F4FB] dark:bg-[#0E0C1D] border-violet-200/80 dark:border-violet-800/50 rounded-b-[20px] shadow-[0_8px_22px_-12px_rgba(109,40,217,0.2)]';
    }
    if (designId === 'sky_glass') {
      return 'bg-[#F0F9FF] dark:bg-[#07172A] border-sky-200/80 dark:border-sky-800/50 rounded-b-[20px] shadow-[0_8px_22px_-12px_rgba(14,165,233,0.2)]';
    }
    if (designId === 'minimal_nordic') {
      return 'bg-[#FAFAFA] dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800';
    }
    return 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700/75 rounded-b-[20px] shadow-[0_8px_22px_-12px_rgba(15,23,42,0.18)] dark:shadow-[0_10px_24px_-10px_rgba(0,0,0,0.55)]';
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 pointer-events-none select-none">
      <div className="pointer-events-auto relative w-full py-2.5">
        {/* Live compositor-thread Nagad-style tinted backing — grows gently 0→1 across 0→140px scroll */}
        <div
          ref={headerBackdropRef}
          aria-hidden="true"
          style={{
            opacity: !hasDarkHeroBehind && designId === 'minimal_nordic' ? 1 : 0,
            transform: 'translateZ(0)'
          }}
          className={`pointer-events-none absolute inset-0 border-b ${
            !hasDarkHeroBehind && designId === 'minimal_nordic' ? '' : 'pcn-scroll-header-backdrop'
          } ${getHeaderBackdropClass()}`}
        >
          {/* Subtle top highlight & soft brand tint */}
          <div
            style={{
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(var(--brand-ring-rgb), 0.055) 100%)'
            }}
            className="absolute inset-0 dark:opacity-20 rounded-b-[inherit]"
          />
        </div>

        <div className="relative z-10 flex items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onOpenProfile}
            className="flex items-center gap-2.5 min-w-0 min-h-[44px] text-left cursor-pointer group active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 rounded-2xl pr-1"
          >
            <div
              style={{
                background: 'linear-gradient(135deg, var(--brand-grad-from), var(--brand-grad-to))'
              }}
              className={`relative w-10 h-10 shrink-0 p-0.5 flex items-center justify-center overflow-hidden transition-shadow duration-300 ${
                designId === 'minimal_nordic' ? 'rounded-xl' : 'rounded-full'
              } ${useLightInkOverHero ? 'shadow-md shadow-black/25' : 'shadow-sm'}`}
            >
              {displayAvatar && !avatarFailed ? (
                <img
                  src={displayAvatar}
                  alt="Profile"
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover bg-white ${designId === 'minimal_nordic' ? 'rounded-[10px]' : 'rounded-full'}`}
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <div className={`w-full h-full bg-white dark:bg-slate-900 flex items-center justify-center ${designId === 'minimal_nordic' ? 'rounded-[10px]' : 'rounded-full'}`}>
                  <span className="text-[#E52E2E] font-bold text-lg leading-none">
                    {lang === 'bn' ? 'প্র' : 'P'}
                  </span>
                </div>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] leading-tight">
                <span
                  className={`font-semibold truncate transition-colors duration-300 ${
                    useLightInkOverHero
                      ? 'text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {greeting}
                </span>
                <span
                  aria-hidden="true"
                  className={useLightInkOverHero ? 'text-white/75' : 'text-slate-400 dark:text-slate-500'}
                >
                  ·
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 font-bold whitespace-nowrap shrink-0 transition-colors duration-300 ${
                    !useLightInkOverHero
                      ? isAdmin
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : isSubAdmin
                          ? 'text-amber-700 dark:text-amber-400'
                          : isStaff
                            ? 'text-teal-700 dark:text-teal-400'
                            : user?.role === 'user'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-slate-600 dark:text-slate-400'
                      : isAdmin
                        ? 'text-emerald-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                        : isSubAdmin
                          ? 'text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                          : isStaff
                            ? 'text-teal-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                            : user?.role === 'user'
                              ? 'text-sky-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                              : 'text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                  }`}
                >
                  {(isAdmin || isSubAdmin || isStaff || user?.role === 'user') && (
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                  )}
                  <span>{roleLabel}</span>
                </span>
              </div>
              <h2
                className={`text-[13px] sm:text-base font-extrabold tracking-tight truncate leading-snug transition-colors duration-300 ${
                  useLightInkOverHero
                    ? 'text-white drop-shadow-[0_1.5px_4px_rgba(0,0,0,0.9)]'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {lang === 'bn' ? 'প্রত্যাশা ক্যাবল নেটওয়ার্ক' : 'Protasha Cable Network'}
              </h2>
            </div>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onOpenPrayerTimes && (
              <button
                type="button"
                onClick={() => {
                  sounds.playTap();
                  onOpenPrayerTimes();
                }}
                aria-label={lang === 'bn' ? 'নামাজের সময়সূচী ও ক্যালেন্ডার' : 'Prayer Times & Calendar'}
                title={lang === 'bn' ? 'নামাজের সময়সূচী ও ক্যালেন্ডার' : 'Prayer Times & Calendar'}
                className={`min-w-[40px] h-10 border flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                  designId === 'minimal_nordic' ? 'rounded-xl' : 'rounded-full'
                } ${
                  !useLightInkOverHero
                    ? 'bg-emerald-50/90 hover:bg-emerald-100/90 dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200 shadow-xs'
                    : 'bg-black/25 hover:bg-black/35 border-white/35 text-white shadow-md'
                }`}
              >
                <span className="text-base leading-none select-none">🕌</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onOpenWeather();
              }}
              aria-label={lang === 'bn' ? 'আবহাওয়ার তথ্য' : 'Weather Info'}
              className={`h-10 px-2.5 border flex items-center gap-1.5 transition-all duration-200 active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 ${
                designId === 'minimal_nordic' ? 'rounded-xl' : 'rounded-full'
              } ${
                !useLightInkOverHero
                  ? 'bg-white/90 hover:bg-slate-100 dark:bg-slate-800/90 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-xs'
                  : 'bg-black/25 hover:bg-black/35 border-white/35 text-white shadow-md'
              }`}
            >
              <span className="flex items-center justify-center shrink-0">
                {(() => {
                  const hr = new Date().getHours();
                  const isDayNow = weatherData?.isDay !== undefined ? weatherData.isDay : (hr >= 6 && hr < 18);
                  if (weatherData?.conditionType === 'rain') {
                    return <CloudRain className={`w-4 h-4 ${!useLightInkOverHero ? 'text-sky-600 dark:text-sky-400' : 'text-sky-300'}`} />;
                  }
                  if (weatherData?.conditionType === 'thunder') {
                    return <CloudLightning className={`w-4 h-4 ${!useLightInkOverHero ? 'text-amber-600 dark:text-amber-400' : 'text-amber-300'}`} />;
                  }
                  if (weatherData?.conditionType === 'cloud') {
                    if (!isDayNow) {
                      return <CloudMoon className={`w-4 h-4 ${!useLightInkOverHero ? 'text-indigo-600 dark:text-indigo-300' : 'text-indigo-200'}`} />;
                    }
                    return <Cloud className={`w-4 h-4 ${!useLightInkOverHero ? 'text-slate-600 dark:text-slate-300' : 'text-slate-100'}`} />;
                  }
                  if (!isDayNow) {
                    return <Moon className={`w-4 h-4 ${!useLightInkOverHero ? 'text-indigo-600 dark:text-indigo-300' : 'text-indigo-200'}`} />;
                  }
                  return <Sun className={`w-4 h-4 ${!useLightInkOverHero ? 'text-amber-500 dark:text-amber-400' : 'text-amber-300'}`} />;
                })()}
              </span>
              <div className="flex flex-col text-left leading-none">
                <span className="text-[11px] font-black tabular-nums whitespace-nowrap">
                  {weatherData ? `${toBengaliNumber(weatherData.currentTemp)}°C` : '২৮°C'}
                </span>
                <span
                  style={!useLightInkOverHero ? { color: 'var(--brand-text)' } : undefined}
                  className={`text-[9px] font-bold truncate max-w-[72px] whitespace-nowrap transition-colors ${
                    !useLightInkOverHero ? '' : 'text-white/95'
                  }`}
                >
                  {weatherData?.cityBn || 'জামালপুর'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={lang === 'bn' ? 'নোটিফিকেশন' : 'Notifications'}
              className={`relative min-w-[40px] h-10 border flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 ${
                designId === 'minimal_nordic' ? 'rounded-xl' : 'rounded-full'
              } ${
                !useLightInkOverHero
                  ? 'bg-white/90 hover:bg-slate-100 dark:bg-slate-800/90 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-xs'
                  : 'bg-black/25 hover:bg-black/35 border-white/35 text-white shadow-md'
              }`}
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-4.5 px-1 bg-[#E52E2E] text-white text-[9px] font-black tabular-nums rounded-full flex items-center justify-center shadow-md ring-2 ring-white dark:ring-slate-900">
                  {lang === 'bn' ? toBengaliNumber(unreadCount) : unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};

export const ScenicLandscapeBanner: React.FC<{
  lang: Language;
  weatherData?: WeatherData | null;
  customImageUrl?: string;
  canEditCover?: boolean;
  onEditCover?: () => void;
}> = ({ lang, weatherData, customImageUrl, canEditCover, onEditCover }) => {
  const { config, designId, meta } = useUiDesign();
  const cleanCustomUrl = (customImageUrl || '').trim();
  const [imgFailed, setImgFailed] = useState(false);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const coverScrimRef = useRef<HTMLDivElement | null>(null);
  const editBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [cleanCustomUrl]);

  // Smooth 60fps cover-first scroll: banner scrolls straight up behind the pinned header
  // (no sticky pinning that freezes the photo on screen), while the inner image glides
  // slightly faster upward with zero bottom gap and the edit button fades away early.
  useEffect(() => {
    if (designId !== 'classic_protyasha' || !config.showHeroBanner) return;
    if (typeof window === 'undefined') return;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const supportsScrollTimeline =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('animation-timeline', 'scroll()');

    // When CSS scroll-driven animation is available, compositor thread handles glide at native fps;
    // only toggle edit-button pointer-events at the fade threshold.
    const applyScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const maxRange = 200;
      const p = Math.min(1, Math.max(0, y) / maxRange);

      if (!supportsScrollTimeline) {
        if (coverImgRef.current) {
          if (prefersReducedMotion || y <= 0) {
            coverImgRef.current.style.transform = '';
            coverImgRef.current.style.opacity = '1';
          } else {
            // Total upward travel ≈ 1.57x faster than cards (1x scroll + 0.57x extra glide)
            const extraShiftY = -Math.round(Math.min(y, maxRange) * 0.575);
            const scale = (1 + p * 0.03).toFixed(4);
            coverImgRef.current.style.transform = `translate3d(0, ${extraShiftY}px, 0) scale(${scale})`;
            coverImgRef.current.style.opacity = Math.max(0.25, 1 - p * 0.75).toFixed(3);
          }
        }

        if (editBtnRef.current) {
          if (y <= 0) {
            editBtnRef.current.style.opacity = '1';
            editBtnRef.current.style.transform = '';
          } else {
            editBtnRef.current.style.opacity = Math.max(0, 1 - p * 3.0).toFixed(3);
            editBtnRef.current.style.transform = prefersReducedMotion
              ? ''
              : `translate3d(0, ${-Math.round(Math.min(y, 70) * 0.57)}px, 0)`;
          }
        }
      }

      if (editBtnRef.current) {
        editBtnRef.current.style.pointerEvents = p > 0.28 ? 'none' : 'auto';
      }
    };

    const onResume = () => {
      if (document.visibilityState === 'visible') {
        applyScroll();
      }
    };

    applyScroll();
    window.addEventListener('scroll', applyScroll, { passive: true });
    if (!supportsScrollTimeline) {
      window.addEventListener('touchmove', applyScroll, { passive: true });
    }
    window.addEventListener('pageshow', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.removeEventListener('scroll', applyScroll);
      window.removeEventListener('touchmove', applyScroll);
      window.removeEventListener('pageshow', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [designId, config.showHeroBanner]);

  const effectiveSrc = !imgFailed && cleanCustomUrl ? cleanCustomUrl : scenicLandscape;

  // When Admin disables top cover photo, preserve safe top clearance below fixed HeaderTopBar
  if (!config.showHeroBanner) {
    return <div className="h-[68px] sm:h-[72px] w-full" aria-hidden="true" />;
  }

  // Sky Glass atmospheric backdrop
  if (designId === 'sky_glass') {
    return (
      <div className="relative w-full h-36 sm:h-40 overflow-hidden bg-gradient-to-b from-sky-500 via-sky-400/85 to-transparent dark:from-sky-950 dark:via-sky-900/75 dark:to-transparent select-none">
        <div className="absolute -top-10 -left-10 w-52 h-52 rounded-full bg-white/30 blur-3xl pointer-events-none" />
        <div className="absolute top-6 right-0 w-44 h-44 rounded-full bg-cyan-200/40 dark:bg-sky-400/20 blur-2xl pointer-events-none" />
        <div className="pt-[66px] px-4 text-center relative z-10">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/25 dark:bg-white/10 backdrop-blur-md border border-white/40 text-white text-[11px] font-bold">
            <Sparkles className="w-3 h-3" />
            <span>{lang === 'bn' ? 'স্মার্ট ক্লাউড ও বিলিং ড্যাশবোর্ড' : 'Smart Cloud & Billing Dashboard'}</span>
          </span>
        </div>
      </div>
    );
  }

  // Azure Telemetry curved top dome
  if (designId === 'azure_telemetry') {
    return (
      <div className="relative w-full h-36 sm:h-40 overflow-hidden bg-gradient-to-br from-[#0284C7] via-[#1D4ED8] to-[#2563EB] rounded-b-[38px] shadow-md select-none">
        <div
          className="absolute inset-0 opacity-15 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(circle at 2px 2px, rgba(255,255,255,0.7) 1px, transparent 0)',
            backgroundSize: '20px 20px'
          }}
        />
        <div className="pt-[64px] px-5 flex items-center justify-between text-white/90 text-[11px] font-bold">
          <span>{lang === 'bn' ? 'লাইভ সিস্টেম টেলিমেট্রি' : 'Live System Telemetry'}</span>
          <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px]">
            {lang === 'bn' ? 'অ্যাজুর প্রো' : 'Azure Pro'}
          </span>
        </div>
      </div>
    );
  }

  // Emerald Banking embossed top arc
  if (designId === 'emerald_islamic') {
    return (
      <div className="relative w-full h-36 sm:h-40 overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#065F46] rounded-b-[34px] border-b-2 border-amber-400/45 shadow-md select-none">
        <div className="absolute -right-8 -top-8 w-44 h-44 rounded-full bg-amber-400/15 blur-2xl pointer-events-none" />
        <div className="pt-[64px] px-5 flex items-center justify-between text-emerald-50 text-[11px] font-bold">
          <span>{lang === 'bn' ? 'প্রত্যাশা ট্রেজারি ও ক্যাশ স্যুইট' : 'Protasha Treasury & Cash Suite'}</span>
          <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[10px]">
            {lang === 'bn' ? 'প্রিমিয়াম' : 'Treasury'}
          </span>
        </div>
      </div>
    );
  }

  // Obsidian Executive top frame
  if (designId === 'obsidian_luxe') {
    return (
      <div className="relative w-full h-36 sm:h-40 overflow-hidden bg-gradient-to-r from-[#09090B] via-[#18181B] to-[#111827] rounded-b-[30px] border-b border-amber-400/40 shadow-lg select-none">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(245,158,11,0.16),transparent_60%)] pointer-events-none" />
        <div className="pt-[66px] px-5 flex items-center justify-between text-amber-200/90 text-[11px] font-bold">
          <span>{lang === 'bn' ? 'এক্সিকিউটিভ ফাইন্যান্স কন্ট্রোল' : 'Executive Finance Control'}</span>
          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] tracking-wider uppercase">
            VIP
          </span>
        </div>
      </div>
    );
  }

  // Clean Canvas / Card-First Presets (Pastel Bento, Indigo Cloud, Orange Widget, Violet Panel, Minimal Swiss)
  if (designId !== 'classic_protyasha') {
    return (
      <div className="pt-[66px] sm:pt-[70px] px-4 pb-1 select-none">
        <div className="flex items-center justify-between gap-2 py-1">
          <div className="min-w-0">
            <span
              style={{ color: meta.primaryHex }}
              className="text-[10px] font-extrabold uppercase tracking-wider block"
            >
              {lang === 'bn' ? meta.tagBn : meta.tagEn}
            </span>
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
              {lang === 'bn' ? 'ড্যাশবোর্ড ওভারভিউ' : 'Dashboard Overview'}
            </h3>
          </div>
          {canEditCover && onEditCover && (
            <button
              type="button"
              onClick={() => {
                sounds.playTap();
                onEditCover();
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 transition-transform"
            >
              <Camera className="w-3.5 h-3.5 text-amber-500" />
              <span>{lang === 'bn' ? 'কভার' : 'Cover'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Classic Protasha Scenic Landscape Hero (scrolls upward immediately behind pinned header)
  return (
    <div className="relative z-10 w-full overflow-hidden select-none bg-[var(--brand-page-bg)]">
      <div className="relative h-56 sm:h-64 w-full overflow-hidden">
        <img
          ref={coverImgRef}
          src={effectiveSrc}
          alt="Scenic Bangladeshi Landscape"
          decoding="sync"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          onError={() => {
            if (cleanCustomUrl) setImgFailed(true);
          }}
          className="pcn-scroll-hero-img absolute inset-x-0 top-0 w-full h-[146%] object-cover object-center origin-center"
        />

        <div
          className={`absolute inset-0 transition-opacity duration-1000 pointer-events-none ${
            (weatherData?.isDay !== undefined ? !weatherData.isDay : (new Date().getHours() >= 18 || new Date().getHours() < 6))
              ? 'bg-slate-950/45 opacity-100'
              : 'bg-transparent opacity-0'
          }`}
        />

        {/* Progressive header-tuck scrim controlled gently with scroll */}
        <div
          ref={coverScrimRef}
          style={{ opacity: 0 }}
          className="absolute inset-0 bg-gradient-to-b from-slate-950/70 via-slate-950/45 to-slate-950/30 pointer-events-none"
        />

        {/* Soft white/page-bg bottom veil so cover and balance card blend seamlessly without a hard seam */}
        <div
          style={{
            background:
              'linear-gradient(to top, var(--brand-page-bg) 0%, var(--brand-page-bg) 16%, transparent 100%)'
          }}
          className="absolute inset-x-0 bottom-0 h-28 sm:h-32 pointer-events-none"
        />

        {canEditCover && onEditCover && (
          <button
            ref={editBtnRef}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              sounds.playTap();
              onEditCover();
            }}
            aria-label={lang === 'bn' ? 'মেইন পেইজের কভার ছবি পরিবর্তন' : 'Edit Home Cover Banner'}
            className="pcn-scroll-hero-edit absolute bottom-8 right-3 sm:bottom-9 sm:right-6 z-10 min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-950/82 hover:bg-slate-950/92 text-white border border-white/25 shadow-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Camera className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>{lang === 'bn' ? 'ছবি পরিবর্তন' : 'Edit Cover'}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const Header: React.FC<HeaderProps & { customImageUrl?: string; canEditCover?: boolean; onEditCover?: () => void }> = (props) => {
  return (
    <div className="relative w-full select-none">
      <HeaderTopBar {...props} />
      <ScenicLandscapeBanner
        lang={props.lang}
        weatherData={props.weatherData}
        customImageUrl={props.customImageUrl}
        canEditCover={props.canEditCover}
        onEditCover={props.onEditCover}
      />
    </div>
  );
};
