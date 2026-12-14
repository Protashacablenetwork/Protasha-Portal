import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  ArrowLeft, 
  MapPin, 
  RefreshCw, 
  Sun, 
  Moon,
  CloudMoon,
  CloudFog,
  CloudRain, 
  Cloud, 
  CloudLightning, 
  Wind, 
  Droplets, 
  Sunrise, 
  Sunset, 
  Umbrella,
  ShieldAlert,
  Sparkles,
  Search,
  Check,
  Navigation,
  BellRing,
  X,
  Clock,
  Wifi,
  WifiOff,
  AlertTriangle
} from 'lucide-react';
import { Language, NotificationItem } from '../types';
import { 
  WeatherData, 
  DailyForecast, 
  fetchLiveWeather, 
  ALL_BANGLADESH_DISTRICTS, 
  BANGLADESH_DIVISIONS,
  setUserPreferredDistrict,
  clearUserPreferredDistrict,
  getUserPreferredDistrict,
  resolveIsDayNow,
  getBangladeshMinutesNow,
  DistrictInfo
} from '../utils/weatherService';
import { buildWeatherNotification, getCurrentSlot } from '../utils/weatherNotificationService';
import { toBengaliNumber } from '../utils/formatters';
import { sounds } from '../utils/audio';
import { useSubViewBack } from '../utils/useSubViewBack';
import { applyAppearanceToDom, loadAppearanceSettings } from '../utils/appTheme';

interface WeatherModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  isAdmin?: boolean;
  onSendWeatherNotification?: (notif: NotificationItem) => void;
  onLocationChanged?: () => void;
  onSubViewChange?: (isSubView: boolean) => void;
}

export const WeatherModal: React.FC<WeatherModalProps> = ({ 
  isOpen, 
  lang, 
  onClose,
  isAdmin = false,
  onSendWeatherNotification,
  onLocationChanged,
  onSubViewChange
}) => {
  const isBn = lang === 'bn';
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isAutoLocating, setIsAutoLocating] = useState(false);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  
  // District Switcher Modal State
  const [isDistrictPickerOpen, setIsDistrictPickerOpen] = useState(false);
  const [districtSearch, setDistrictSearch] = useState('');
  const [selectedDivision, setSelectedDivision] = useState<string>('সব');
  const [notificationSentToast, setNotificationSentToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  useSubViewBack(
    isOpen,
    isDistrictPickerOpen ? 1 : 0,
    () => setIsDistrictPickerOpen(false),
    onSubViewChange,
    'weather'
  );

  // Live real-time clock ticking every second
  const [currentTime, setCurrentTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadWeather = async (force = false, ignorePreferred = false) => {
    setIsLoading(true);
    try {
      const data = await fetchLiveWeather(force, ignorePreferred);
      setWeather(data);
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
    }
  };

  const weatherContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      loadWeather(false, false);
      if (weatherContainerRef.current) {
        weatherContainerRef.current.scrollTop = 0;
      }
    }
  }, [isOpen]);

  // Filter 64 districts by search and division with exact matching
  const filteredDistricts = useMemo(() => {
    const q = districtSearch.trim().toLowerCase();
    return ALL_BANGLADESH_DISTRICTS.filter(d => {
      const matchDivision = selectedDivision === 'সব' || d.divisionBn === selectedDivision;
      const matchSearch = !q || 
        d.nameBn.toLowerCase().includes(q) || 
        d.nameEn.toLowerCase().includes(q) || 
        d.divisionBn.toLowerCase().includes(q);
      return matchDivision && matchSearch;
    });
  }, [districtSearch, selectedDivision]);

  const handleSelectDistrict = (district: DistrictInfo) => {
    sounds.playTap();
    setUserPreferredDistrict(district.nameBn);
    setIsDistrictPickerOpen(false);
    loadWeather(true, false);
    if (onLocationChanged) onLocationChanged();
  };

  const handleAutoDetect = async () => {
    sounds.playTap();
    setIsAutoLocating(true);
    setIsDistrictPickerOpen(false);
    setIsLoading(true);
    setToastMsg(isBn ? 'ডিভাইসের লাইভ GPS সনাক্ত করা হচ্ছে...' : 'Detecting live GPS...');
    try {
      const data = await fetchLiveWeather(true, true);
      setWeather(data);
      setUserPreferredDistrict(data.cityBn);
      setToastMsg(isBn ? `সফলভাবে ডিভাইস GPS সনাক্ত হয়েছে: ${data.cityBn} (${data.divisionBn})` : `Location detected: ${data.cityEn}`);
      setTimeout(() => setToastMsg(''), 4000);
      if (onLocationChanged) onLocationChanged();
    } catch {
      setToastMsg(isBn ? 'GPS সনাক্ত করতে সমস্যা হয়েছে' : 'GPS detection failed');
      setTimeout(() => setToastMsg(''), 3000);
    } finally {
      setIsLoading(false);
      setIsAutoLocating(false);
    }
  };

  const handleBroadcastWeatherBulletin = () => {
    if (!isAdmin || !weather || !onSendWeatherNotification) return;
    sounds.playSuccess();
    const nowHour = new Date().getHours();
    const slot = getCurrentSlot(nowHour);
    const isStormAlert = weather.conditionType === 'thunder' || 
      (weather.conditionType === 'rain' && weather.rainProbability >= 50) || 
      weather.windSpeed >= 25;
    const notif = buildWeatherNotification(weather, slot, isStormAlert, true);
    onSendWeatherNotification(notif);
    setNotificationSentToast(true);
    setTimeout(() => setNotificationSentToast(false), 3500);
  };

  // Handle hardware device/browser back button & Escape key inside WeatherModal
  useEffect(() => {
    if (!isOpen) return;

    const handleModalPopState = (e: PopStateEvent) => {
      if (isDistrictPickerOpen) {
        e.stopImmediatePropagation();
        setIsDistrictPickerOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isDistrictPickerOpen) {
          setIsDistrictPickerOpen(false);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('popstate', handleModalPopState, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handleModalPopState, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isDistrictPickerOpen, onClose]);

  const currentCondition = weather?.conditionType || 'sun';
  const activeDay: DailyForecast | undefined = weather?.daily[selectedDayIndex] || weather?.daily[0];
  const preferred = getUserPreferredDistrict();
  const isDayNow = weather
    ? (weather.isDay !== undefined ? weather.isDay : resolveIsDayNow(weather.daily?.[0]))
    : resolveIsDayNow(undefined);
  const bdHour = Math.floor(getBangladeshMinutesNow() / 60);
  const isFog = weather?.weatherCode === 45 || weather?.weatherCode === 48;
  const currentTemp = weather?.currentTemp ?? 28;

  const weatherTheme = (() => {
    if (currentCondition === 'thunder') {
      return !isDayNow
        ? {
            bgGradient: 'bg-gradient-to-b from-[#090817] via-[#1b1035] to-[#080d1c]',
            statusHex: '#090817',
            headerBg: 'bg-slate-950/60',
            heroCard: 'bg-indigo-950/35 border-violet-400/20',
            accentText: 'text-violet-300',
            pinText: 'text-amber-300',
            clockText: 'text-amber-200',
            broadcastBtn: 'from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500',
            badgeLabelBn: 'রাতের বজ্রঝড়',
            badgeLabelEn: 'Stormy Night'
          }
        : {
            bgGradient: 'bg-gradient-to-b from-[#1a1c38] via-[#2b2248] to-[#0f172a]',
            statusHex: '#1a1c38',
            headerBg: 'bg-slate-950/55',
            heroCard: 'bg-slate-900/40 border-violet-400/25',
            accentText: 'text-amber-300',
            pinText: 'text-amber-300',
            clockText: 'text-amber-200',
            broadcastBtn: 'from-violet-600 to-amber-600 hover:from-violet-500 hover:to-amber-500',
            badgeLabelBn: 'বজ্রসহ ঝড়',
            badgeLabelEn: 'Thunderstorm'
          };
    }

    if (currentCondition === 'rain') {
      return !isDayNow
        ? {
            bgGradient: 'bg-gradient-to-b from-[#061121] via-[#0b2342] to-[#071326]',
            statusHex: '#061121',
            headerBg: 'bg-slate-950/55',
            heroCard: 'bg-sky-950/35 border-sky-400/20',
            accentText: 'text-cyan-300',
            pinText: 'text-sky-300',
            clockText: 'text-sky-200',
            broadcastBtn: 'from-sky-600 to-cyan-600 hover:from-sky-500 hover:to-cyan-500',
            badgeLabelBn: 'বৃষ্টিমুখর রাত',
            badgeLabelEn: 'Rainy Night'
          }
        : {
            bgGradient: 'bg-gradient-to-b from-[#16324d] via-[#1c4b6e] to-[#0e2338]',
            statusHex: '#16324d',
            headerBg: 'bg-slate-950/45',
            heroCard: 'bg-sky-950/30 border-sky-300/25',
            accentText: 'text-cyan-200',
            pinText: 'text-sky-300',
            clockText: 'text-sky-100',
            broadcastBtn: 'from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500',
            badgeLabelBn: 'বৃষ্টিমুখর দিন',
            badgeLabelEn: 'Rainy Day'
          };
    }

    if (isFog) {
      return !isDayNow
        ? {
            bgGradient: 'bg-gradient-to-b from-[#0b1320] via-[#182436] to-[#0e1726]',
            statusHex: '#0b1320',
            headerBg: 'bg-slate-950/55',
            heroCard: 'bg-slate-900/45 border-slate-400/20',
            accentText: 'text-teal-300',
            pinText: 'text-teal-300',
            clockText: 'text-slate-200',
            broadcastBtn: 'from-teal-600 to-slate-600 hover:from-teal-500 hover:to-slate-500',
            badgeLabelBn: 'কুয়াশাচ্ছন্ন রাত',
            badgeLabelEn: 'Foggy Night'
          }
        : {
            bgGradient: 'bg-gradient-to-b from-[#334155] via-[#475569] to-[#1e293b]',
            statusHex: '#334155',
            headerBg: 'bg-slate-900/45',
            heroCard: 'bg-white/10 border-white/20',
            accentText: 'text-teal-200',
            pinText: 'text-teal-200',
            clockText: 'text-slate-100',
            broadcastBtn: 'from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500',
            badgeLabelBn: 'কুয়াশাচ্ছন্ন পরিবেশ',
            badgeLabelEn: 'Foggy'
          };
    }

    if (currentCondition === 'cloud') {
      return !isDayNow
        ? {
            bgGradient: 'bg-gradient-to-b from-[#091229] via-[#152242] to-[#0c1428]',
            statusHex: '#091229',
            headerBg: 'bg-slate-950/55',
            heroCard: 'bg-indigo-950/35 border-indigo-300/20',
            accentText: 'text-sky-300',
            pinText: 'text-indigo-300',
            clockText: 'text-indigo-200',
            broadcastBtn: 'from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500',
            badgeLabelBn: 'মেঘলা রাত',
            badgeLabelEn: 'Cloudy Night'
          }
        : {
            bgGradient: 'bg-gradient-to-b from-[#29486b] via-[#375c82] to-[#1a314d]',
            statusHex: '#29486b',
            headerBg: 'bg-slate-950/35',
            heroCard: 'bg-white/12 border-white/20',
            accentText: 'text-sky-200',
            pinText: 'text-sky-200',
            clockText: 'text-sky-100',
            broadcastBtn: 'from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500',
            badgeLabelBn: 'মেঘলা আকাশ',
            badgeLabelEn: 'Cloudy Sky'
          };
    }

    // Clear / Mainly Clear sky (distinguish Night vs Cool/Morning Day vs Dusk vs Hot Sun)
    if (!isDayNow) {
      return {
        bgGradient: 'bg-gradient-to-b from-[#050b1f] via-[#0c193b] to-[#09122a]',
        statusHex: '#050b1f',
        headerBg: 'bg-[#04091a]/70',
        heroCard: 'bg-indigo-950/35 border-indigo-300/20',
        accentText: 'text-sky-300',
        pinText: 'text-indigo-300',
        clockText: 'text-sky-200',
        broadcastBtn: 'from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500',
        badgeLabelBn: 'পরিষ্কার রাত',
        badgeLabelEn: 'Clear Night'
      };
    }

    if (currentTemp >= 34) {
      return {
        bgGradient: 'bg-gradient-to-b from-[#b45309] via-[#c2410c] to-[#1e3a5f]',
        statusHex: '#b45309',
        headerBg: 'bg-black/30',
        heroCard: 'bg-white/12 border-white/25',
        accentText: 'text-amber-200',
        pinText: 'text-amber-200',
        clockText: 'text-amber-100',
        broadcastBtn: 'from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500',
        badgeLabelBn: 'উষ্ণ রৌদ্রোজ্জ্বল',
        badgeLabelEn: 'Hot & Sunny'
      };
    }

    if (bdHour >= 16) {
      return {
        bgGradient: 'bg-gradient-to-b from-[#1e3a5f] via-[#3b4275] to-[#1a2847]',
        statusHex: '#1e3a5f',
        headerBg: 'bg-slate-950/40',
        heroCard: 'bg-white/12 border-white/20',
        accentText: 'text-amber-200',
        pinText: 'text-sky-200',
        clockText: 'text-amber-100',
        broadcastBtn: 'from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500',
        badgeLabelBn: 'গোধূলি ও বিকাল',
        badgeLabelEn: 'Late Afternoon'
      };
    }

    return {
      bgGradient: 'bg-gradient-to-b from-[#0369a1] via-[#0284c7] to-[#1e3a8a]',
      statusHex: '#0369a1',
      headerBg: 'bg-sky-950/35',
      heroCard: 'bg-white/12 border-white/25',
      accentText: 'text-amber-200',
      pinText: 'text-sky-200',
      clockText: 'text-amber-100',
      broadcastBtn: 'from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500',
      badgeLabelBn: 'রৌদ্রোজ্জ্বল দিন',
      badgeLabelEn: 'Clear Day'
    };
  })();

  // Sync browser/Android status bar theme-color while WeatherModal is open
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', weatherTheme.statusHex);
    return () => {
      applyAppearanceToDom(loadAppearanceSettings());
    };
  }, [isOpen, weatherTheme.statusHex]);

  if (!isOpen) return null;

  // Real-time Bengali date & 12-hour clock string
  const daysBnFull = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  const monthsBn = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  const dayNameBn = daysBnFull[currentTime.getDay()];
  const dateBn = toBengaliNumber(currentTime.getDate());
  const monthNameBn = monthsBn[currentTime.getMonth()];
  const yearBn = toBengaliNumber(currentTime.getFullYear());
  
  const h = currentTime.getHours();
  const m = currentTime.getMinutes();
  const s = currentTime.getSeconds();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  const time12Str = `${toBengaliNumber(h12 < 10 ? '0' + h12 : h12)}:${toBengaliNumber(m < 10 ? '0' + m : m)}:${toBengaliNumber(s < 10 ? '0' + s : s)} ${ampm}`;

  return (
    <div ref={weatherContainerRef} className="fixed inset-0 z-50 bg-slate-950 text-white select-none flex flex-col overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
      {/* Dynamic Animated Atmospheric Background matching Day/Night & Live Condition */}
      <div className={`fixed inset-0 pointer-events-none transition-all duration-700 ${weatherTheme.bgGradient}`}>
        {/* Starry Night & Moonlight Halo when Night */}
        {!isDayNow && (
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute -top-16 -right-16 w-80 h-80 rounded-full bg-indigo-400/20 blur-3xl animate-pulse" />
            <div className="absolute top-14 right-14 w-32 h-32 rounded-full bg-sky-300/15 blur-2xl" />
            {currentCondition !== 'rain' && currentCondition !== 'thunder' && !isFog && (
              <>
                <span className="absolute top-16 left-[12%] w-1 h-1 rounded-full bg-white/80 animate-pulse" />
                <span className="absolute top-24 left-[36%] w-1.5 h-1.5 rounded-full bg-sky-200/70 animate-pulse [animation-delay:0.8s]" />
                <span className="absolute top-14 left-[64%] w-1 h-1 rounded-full bg-indigo-200/80 animate-pulse [animation-delay:1.4s]" />
                <span className="absolute top-36 left-[82%] w-1.5 h-1.5 rounded-full bg-white/60 animate-pulse [animation-delay:0.4s]" />
                <span className="absolute top-44 left-[20%] w-1 h-1 rounded-full bg-sky-100/60 animate-pulse [animation-delay:1.9s]" />
                <span className="absolute top-28 left-[52%] w-1 h-1 rounded-full bg-white/75 animate-pulse [animation-delay:1.1s]" />
                <span className="absolute top-60 left-[74%] w-1 h-1 rounded-full bg-indigo-100/65 animate-pulse [animation-delay:2.2s]" />
                <span className="absolute top-52 left-[9%] w-1.5 h-1.5 rounded-full bg-sky-200/55 animate-pulse [animation-delay:1.6s]" />
              </>
            )}
          </div>
        )}

        {/* Animated Sunbeam ONLY during Sunny / Clear Daytime */}
        {isDayNow && currentCondition === 'sun' && !isFog && (
          <div className="absolute inset-0 overflow-hidden opacity-30">
            <div className={`absolute -top-20 -right-20 w-96 h-96 rounded-full blur-3xl animate-pulse ${currentTemp >= 34 ? 'bg-amber-400' : 'bg-sky-300'}`} />
            <div className="absolute top-10 right-10 w-40 h-40 rounded-full bg-yellow-300/40 blur-2xl animate-spin [animation-duration:35s]" />
          </div>
        )}

        {/* Drifting Clouds or Fog */}
        {(currentCondition === 'cloud' || isFog) && (
          <div className={`absolute inset-0 overflow-hidden pointer-events-none ${isDayNow ? 'opacity-40' : 'opacity-20'}`}>
            <div className="absolute top-12 left-[-20%] w-72 h-24 bg-white/20 rounded-full blur-xl animate-[cloudDrift_25s_linear_infinite]" />
            <div className="absolute top-36 left-[-30%] w-96 h-28 bg-white/15 rounded-full blur-2xl animate-[cloudDrift_40s_linear_infinite]" />
          </div>
        )}

        {/* CSS Raindrops & Lightning */}
        {(currentCondition === 'rain' || currentCondition === 'thunder') && (
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="rain-container">
              {Array.from({ length: 32 }).map((_, i) => (
                <div
                  key={i}
                  className="raindrop"
                  style={{
                    left: `${(i * 3.1).toFixed(1)}%`,
                    animationDelay: `${(i * 0.11).toFixed(2)}s`,
                    animationDuration: `${0.8 + (i % 5) * 0.1}s`
                  }}
                />
              ))}
            </div>
            {currentCondition === 'thunder' && (
              <div className="absolute inset-0 bg-white/10 animate-[lightning_5s_infinite] pointer-events-none" />
            )}
          </div>
        )}
      </div>



      {/* Top Header Bar with Widescreen Desktop Container */}
      <div className={`relative z-10 border-b border-white/10 backdrop-blur-md transition-colors duration-700 ${weatherTheme.headerBg}`}>
        <div className="w-full px-4 sm:px-6 lg:px-8 pt-4 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                sounds.playTap();
                onClose();
              }}
              className="hidden sm:flex w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 transition-all items-center justify-center text-white backdrop-blur-md border border-white/20 cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <MapPin className={`w-4 h-4 shrink-0 ${weatherTheme.pinText}`} />
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white drop-shadow-sm">
                  {weather?.cityBn || 'ঢাকা'}
                </h2>
                {weather?.divisionBn && (
                  <span className="text-xs text-white/70 font-semibold">
                    ({weather.divisionBn} বিভাগ)
                  </span>
                )}
              </div>

              {/* Real-Time Date & Ticking 12-Hour Clock */}
              <div className={`flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${weatherTheme.clockText}`}>
                <Clock className="w-3 h-3 animate-pulse shrink-0 opacity-90" />
                <span>{dayNameBn}, {dateBn} {monthNameBn} {yearBn} • {time12Str}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Auto GPS Location Refresh Button */}
            <button
              onClick={handleAutoDetect}
              disabled={isAutoLocating || isLoading}
              className="px-3 py-2 rounded-xl bg-emerald-600/30 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-400/40 text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
              title={isBn ? 'রিয়েল-টাইম লোকেশন অটো সনাক্ত করুন' : 'Auto Detect Location'}
            >
              <Navigation className={`w-3.5 h-3.5 ${isAutoLocating ? 'animate-spin text-amber-300' : ''}`} />
              <span className="hidden sm:inline">{isBn ? 'অটো লোকেশন' : 'Auto GPS'}</span>
            </button>

            {/* Refresh Button */}
            <button
              onClick={() => {
                sounds.playTap();
                loadWeather(true, false);
              }}
              disabled={isLoading}
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 transition-all flex items-center justify-center text-white backdrop-blur-md border border-white/20 cursor-pointer"
              title={isBn ? 'রিফ্রেশ করুন' : 'Refresh'}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? `animate-spin ${weatherTheme.accentText}` : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Notification Broadcast Success Toast */}
      {notificationSentToast && (
        <div className="fixed top-20 left-4 right-4 z-50 mx-auto max-w-md p-3.5 rounded-2xl bg-emerald-600 text-white shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-4 duration-200">
          <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <Check className="w-5 h-5" />
          </div>
          <div className="text-xs">
            <p className="font-bold">{isBn ? 'আবহাওয়া বার্তা অ্যাপ নোটিফিকেশনে পাঠানো হয়েছে!' : 'Weather bulletin sent to notifications!'}</p>
            <p className="text-emerald-100 text-[11px]">{isBn ? 'সকল ব্যবহারকারী ও নোটিফিকেশন সেন্টারে প্রদর্শিত হচ্ছে।' : 'Visible to all users in the notifications center.'}</p>
          </div>
        </div>
      )}

      {/* Location Toast */}
      {toastMsg && (
        <div className="fixed top-20 left-4 right-4 z-50 mx-auto max-w-md p-3.5 rounded-2xl bg-emerald-600 text-white shadow-2xl flex items-center gap-2 animate-in slide-in-from-top duration-200">
          <Check className="w-5 h-5" />
          <span className="text-xs font-bold">{toastMsg}</span>
        </div>
      )}

      {/* Main Content Container - Full Screen PC Responsive 2-Column Grid */}
      <div className="relative z-10 flex-1 px-4 sm:px-6 lg:px-8 py-6 w-full space-y-6 pb-20">
        
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Column: Today's Hero Card & Metrics & Advisories (LG 5 Cols) */}
          <div className="lg:col-span-5 space-y-4">
            
            {/* Hero Today Weather Card */}
            <div className={`relative overflow-hidden rounded-3xl p-6 backdrop-blur-xl border shadow-2xl transition-colors duration-700 ${weatherTheme.heroCard}`}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white/90 uppercase tracking-wider bg-white/15 px-3 py-1 rounded-full border border-white/15">
                      {isBn ? weatherTheme.badgeLabelBn : weatherTheme.badgeLabelEn}
                    </span>
                    <button
                      onClick={() => {
                        sounds.playTap();
                        setIsDistrictPickerOpen(true);
                      }}
                      className={`text-[11px] font-bold hover:text-white flex items-center gap-1 bg-black/25 px-2.5 py-1 rounded-full border border-white/15 active:scale-95 transition-all cursor-pointer ${weatherTheme.pinText}`}
                    >
                      <MapPin className="w-3 h-3" />
                      <span>{weather?.cityBn || 'জেলা পরিবর্তন'}</span>
                    </button>
                  </div>

                  {/* Temperature */}
                  <div className="flex items-baseline gap-1 mt-4">
                    <span className="text-6xl sm:text-7xl font-black tracking-tighter text-white drop-shadow-lg">
                      {toBengaliNumber(weather?.currentTemp ?? 29)}
                    </span>
                    <span className={`text-3xl sm:text-4xl font-bold ${weatherTheme.accentText}`}>°C</span>
                  </div>

                  {/* Condition Title */}
                  <p className="text-xl sm:text-2xl font-bold text-white mt-1 drop-shadow-md">
                    {weather?.conditionBn || (isDayNow ? 'পরিষ্কার আকাশ' : 'পরিষ্কার রাতের আকাশ')}
                  </p>
                  <p className="text-xs text-white/80 mt-1 font-medium leading-relaxed">
                    {isBn
                      ? `অনুভূত তাপমাত্রা ${toBengaliNumber(weather?.apparentTemp ?? 31)}°C • সর্বোচ্চ ${toBengaliNumber(weather?.daily[0]?.tempMax ?? 33)}° / সর্বনিম্ন ${toBengaliNumber(weather?.daily[0]?.tempMin ?? 23)}°`
                      : `Feels like ${weather?.apparentTemp ?? 31}°C • High ${weather?.daily[0]?.tempMax ?? 33}° / Low ${weather?.daily[0]?.tempMin ?? 23}°`}
                  </p>
                </div>

                {/* Weather Condition Icon (Day/Night & Condition Aware) */}
                <div className="relative flex items-center justify-center p-3 shrink-0">
                  {currentCondition === 'thunder' ? (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute w-24 h-24 rounded-full bg-purple-400/30 blur-xl animate-pulse" />
                      <CloudLightning className="w-20 h-20 text-yellow-300 animate-pulse drop-shadow-lg" />
                    </div>
                  ) : currentCondition === 'rain' ? (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute w-24 h-24 rounded-full bg-sky-400/30 blur-xl" />
                      <CloudRain className="w-20 h-20 text-sky-200 animate-bounce [animation-duration:3s] drop-shadow-lg" />
                    </div>
                  ) : isFog ? (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute w-24 h-24 rounded-full bg-teal-300/20 blur-xl animate-pulse" />
                      <CloudFog className="w-20 h-20 text-slate-200 animate-pulse drop-shadow-lg" />
                    </div>
                  ) : currentCondition === 'cloud' ? (
                    <div className="relative flex items-center justify-center">
                      <div className={`absolute w-24 h-24 rounded-full blur-xl ${isDayNow ? 'bg-white/20' : 'bg-indigo-400/25'}`} />
                      {!isDayNow && weather?.weatherCode === 2 ? (
                        <CloudMoon className="w-20 h-20 text-indigo-100 animate-pulse drop-shadow-[0_0_20px_rgba(165,180,252,0.5)]" />
                      ) : (
                        <Cloud className="w-20 h-20 text-sky-100 animate-pulse drop-shadow-lg" />
                      )}
                    </div>
                  ) : !isDayNow ? (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute w-24 h-24 rounded-full bg-indigo-400/30 blur-xl animate-pulse" />
                      <Moon className="w-20 h-20 text-indigo-100 drop-shadow-[0_0_24px_rgba(199,210,254,0.65)]" />
                    </div>
                  ) : (
                    <div className="relative flex items-center justify-center">
                      <div className="absolute w-24 h-24 rounded-full bg-amber-400/30 blur-xl animate-pulse" />
                      <Sun className="w-20 h-20 text-amber-300 animate-[spinSlow_20s_linear_infinite] drop-shadow-lg" />
                    </div>
                  )}
                </div>
              </div>

              {/* Key Metrics Grid (4 items) */}
              <div className="grid grid-cols-2 gap-3 mt-6 pt-4 border-t border-white/15">
                <div className="p-3 rounded-2xl bg-black/25 backdrop-blur-md border border-white/10 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">
                    <Droplets className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-[10px] text-white/70 font-semibold">{isBn ? 'বাতাসে আর্দ্রতা' : 'Humidity'}</p>
                    <p className="text-xs font-extrabold text-white">{toBengaliNumber(weather?.humidity ?? 68)}%</p>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-black/25 backdrop-blur-md border border-white/10 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">
                    <Wind className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-[10px] text-white/70 font-semibold">{isBn ? 'বাতাসের গতি' : 'Wind Speed'}</p>
                    <p className="text-xs font-extrabold text-white">{toBengaliNumber(weather?.windSpeed ?? 11)} কিমি/ঘণ্টা</p>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-black/25 backdrop-blur-md border border-white/10 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center shrink-0">
                    <Umbrella className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-[10px] text-white/70 font-semibold">{isBn ? 'বৃষ্টির সম্ভাবনা' : 'Rain Chance'}</p>
                    <p className="text-xs font-extrabold text-white">{toBengaliNumber(weather?.rainProbability ?? 15)}%</p>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-black/25 backdrop-blur-md border border-white/10 flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDayNow ? 'bg-amber-500/20 text-amber-300' : 'bg-indigo-500/20 text-indigo-300'}`}>
                    {isDayNow ? <Sunset className="w-4 h-4" /> : <Sunrise className="w-4 h-4" />}
                  </div>
                  <div>
                    <p className="text-[10px] text-white/70 font-semibold">
                      {isDayNow
                        ? (isBn ? 'আজকের সূর্যাস্ত' : 'Sunset Today')
                        : (isBn ? 'সূর্যোদয়' : 'Sunrise')}
                    </p>
                    <p className="text-[10px] font-extrabold text-white">
                      {isDayNow
                        ? (weather?.daily[0]?.sunset || '০৫:২৩ PM')
                        : (weather?.daily[0]?.sunrise || '০৫:৫৬ AM')}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Field Officers Weather & Technical Operational Advisory Banner */}
            {(() => {
              const cond = currentCondition;
              const wind = weather?.windSpeed ?? 0;
              const rainP = weather?.rainProbability ?? 0;
              const temp = weather?.currentTemp ?? 28;
              const isDay = isDayNow;

              const isSevereStorm = cond === 'thunder' || wind >= 25 || rainP >= 70;
              const isRainy = cond === 'rain' || rainP >= 40;
              const isExtremeHeat = temp >= 34;
              const isNight = !isDay;

              let bannerBg = 'bg-gradient-to-r from-[#0d3b2e] via-[#0f4d3d] to-[#0a2e24] border-emerald-500/40 shadow-xl shadow-emerald-950/40';
              let badgeBg = 'bg-emerald-500/25 text-emerald-300 border-emerald-400/40';
              let badgeText = '✅ কাজের জন্য ১০০% অনুকূল';
              let titleText = '🌿 মাঠ কর্মকর্তা ও টেকনিক্যাল টিম আবহাওয়া নির্দেশিকা';
              let summaryText = `আজ ${weather?.cityBn || 'আপনার জেলায়'} আবহাওয়া সম্পূর্ণ অনুকূলে রয়েছে। মাঠ কর্মকর্তা ও টেকনিক্যাল লাইন টিম নিরাপদে অপটিক্যাল ফাইবার নেটওয়ার্ক রক্ষণাবেক্ষণ, নতুন ইন্টারনেট সংযোগ প্রদান এবং ওভারহেড পোল ওয়ার্ক সম্পন্ন করতে পারবেন।`;
              let tips: string[] = [
                'আজ ফাইবার ড্রপ ক্যাবল টানানো, ক্লিভিং, ফিউশন স্লাইসিং ও স্প্লিটার মেরামতের কাজ নির্বিঘ্নে সম্পন্ন করা যাবে।',
                'টেকনিক্যাল টিমকে পোল ওয়ার্কের সময় স্ট্যান্ডার্ড সেফটি বেল্ট, হেলমেট ও ইনসুলেটেড গ্লাভস ব্যবহারের অনুরোধ রইলো।',
                'ফাইবার অপটিক ব্যাকবোন ব্যান্ডউইথ ও সিগন্যাল কোয়ালিটি সম্পূর্ণ স্বাভাবিক ও নিখুঁত রয়েছে।'
              ];
              let icon = <Wifi className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />;

              if (isSevereStorm) {
                bannerBg = 'bg-gradient-to-r from-rose-950/90 via-amber-950/80 to-red-950/90 border-rose-500/50 shadow-2xl shadow-rose-950/60 animate-pulse';
                badgeBg = 'bg-rose-500/30 text-rose-200 border-rose-400/50';
                badgeText = '⚠️ পোল কাজ স্থগিত রাখুন';
                titleText = '⚡ কালবৈশাখী, তীব্র বাতাস ও বজ্রপাত সতর্কবার্তা';
                summaryText = 'মাঠ পর্যায় ও ওভারহেড ফাইবারে নিয়োজিত সকল মাঠ কর্মকর্তা ও লাইন টেকনিশিয়ানদের সতর্ক করা হচ্ছে। কালবৈশাখী, অতিরিক্ত বাতাসের বেগ ও বজ্রপাতের আশঙ্কায় উঁচুতে পোল বা ধাতব টাওয়ারের কাজ সাময়িকভাবে স্থগিত রাখুন।';
                tips = [
                  'উঁচুতে (পোল বা টাওয়ারে) ফাইবার স্প্লাইসিং ও ড্রপ ক্যাবল টানানোর ঝুঁকি এড়িয়ে নিরাপদ ছায়ায় অবস্থান নিন।',
                  'বজ্রপাতের সময় ফাইবার ফিউশন স্প্লাইসার ও ওটিডিআর মেজারিং কিট শুষ্ক ব্যাগে পাওয়ার অফ করে রাখুন।',
                  'জরুরি গ্রাহক সংযোগ ও বিদ্যুৎ সুরক্ষায় ইনসুলেটেড গ্লাভস ও পাওয়ার ব্রেকার নিরাপত্তা নিশ্চিত করুন।'
                ];
                icon = <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5 animate-bounce" />;
              } else if (isRainy) {
                bannerBg = 'bg-gradient-to-r from-sky-950/90 via-blue-950/80 to-slate-950/90 border-sky-500/40 shadow-xl shadow-sky-950/40';
                badgeBg = 'bg-sky-500/25 text-sky-200 border-sky-400/40';
                badgeText = '🌧️ রেইনকোট ও সেফটি গিয়ার পরিধান করুন';
                titleText = '🌧️ বৃষ্টি ও আর্দ্র আবহাওয়া নির্দেশিকা (ফিল্ড অফিসার)';
                summaryText = 'মাঝারি বা ভারী বৃষ্টির সম্ভাবনায় মাঠ কর্মকর্তা ও ফিল্ড ইঞ্জিনিয়ারদের ওয়াটারপ্রুফ রেইনকোট, ইনসুলেটেড গামবুট ও প্রোটেক্টিভ টুলস কিট সাথে রাখার নির্দেশ দেওয়া হচ্ছে।';
                tips = [
                  'ফাইবার জয়েন্ট ক্লোজার ও ফিউশন স্প্লাইসিং ট্রের ভেতরে পানি ও আর্দ্রতা প্রবেশ থেকে রক্ষা করুন।',
                  'পিচ্ছিল পোল বা গাছে ওঠার পূর্বে গ্রিপিং নিরাপত্তা ও সেফটি লক গ্রিপ শতভাগ নিশ্চিত করুন।',
                  'গ্রাহক প্রান্তে রাউটার ও অনইউ (ONU) পাওয়ার এডাপ্টার যেন সিক্ত না হয় সেদিকে খেয়াল রাখুন।'
                ];
                icon = <CloudRain className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />;
              } else if (isExtremeHeat) {
                bannerBg = 'bg-gradient-to-r from-amber-950/90 via-orange-950/80 to-amber-900/90 border-amber-500/40 shadow-xl';
                badgeBg = 'bg-amber-500/25 text-amber-200 border-amber-400/40';
                badgeText = '☀️ তাপদাহ ও পর্যাপ্ত বিশ্রাম';
                titleText = '☀️ তীব্র তাপদাহ ও রোদ সেফটি নির্দেশিকা';
                summaryText = 'মাঠ পর্যায়ে কড়া রোদে কাজ করার সময় টেকনিক্যাল অফিসার ও লাইনম্যানদের পর্যাপ্ত খাবার পানি পান করা ও ছায়ায় সংক্ষিপ্ত বিরতি নিয়ে কাজ করার পরামর্শ দেওয়া হচ্ছে।';
                tips = [
                  'ওটিডিআর (OTDR), অপটিক্যাল পাওয়ার মিটার ও লেজার স্প্লাইসার অতিরিক্ত উত্তাপ থেকে ছায়ায় রাখুন।',
                  'মাঠ কর্মকর্তারা তীব্র দুপুরে কাজের মাঝে ছায়াযুক্ত স্থানে পর্যাপ্ত হাইড্রেশন ও স্যালাইন গ্রহণ করুন।'
                ];
                icon = <Sun className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />;
              } else if (isNight) {
                bannerBg = 'bg-gradient-to-r from-indigo-950/90 via-slate-900 to-purple-950/90 border-indigo-500/40 shadow-xl';
                badgeBg = 'bg-indigo-500/25 text-indigo-200 border-indigo-400/40';
                badgeText = '🌙 হেডল্যাম্প ও রিফ্লেক্টিভ জ্যাকেট ব্যবহার করুন';
                titleText = '🌙 রাতের ফিল্ড কাজ ও অন-কল নাইট শিফটিং গাইড';
                summaryText = 'রাতের বেলায় ফাইবার নেটওয়ার্ক মেরামত বা জরুরি লিঙ্ক ডাউন হলে অন-কল নাইট শিফটে রিফ্লেক্টিভ সেফটি জ্যাকেট ও শক্তিশালী হেডল্যাম্প ব্যবহার করে কাজ পরিচালনা করুন।';
                tips = [
                  'সড়কের পাশে কাজ করার সময় ট্রাফিক সংকেত আলো ও উজ্জ্বল রিফ্লেক্টিভ মার্কিং ফিতা ব্যবহার করুন।',
                  'নাইট শিফটের টেকনিক্যাল অফিসাররা সেন্ট্রাল কন্ট্রোল রুম ও হেল্পলাইনের সাথে সার্বক্ষণিক সমন্বয়ে থাকুন।'
                ];
                icon = <Clock className="w-5 h-5 text-indigo-300 shrink-0 mt-0.5" />;
              }

              return (
                <div className={`p-5 rounded-[28px] backdrop-blur-xl border space-y-3 transition-all ${bannerBg}`}>
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      {icon}
                      <h4 className="font-black text-white text-[15px] sm:text-base tracking-tight drop-shadow-md">
                        {titleText}
                      </h4>
                    </div>
                    <span className={`text-[11px] font-black px-3 py-1 rounded-full border shadow-sm ${badgeBg}`}>
                      {badgeText}
                    </span>
                  </div>

                  <p className="text-xs sm:text-[13px] text-white/95 font-medium leading-relaxed">
                    {summaryText}
                  </p>

                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <p className="text-[11px] font-black text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                      <span>🛠️ মাঠ কর্মকর্তাদের সেফটি ও ফিল্ড ওয়ার্ক নির্দেশিকা:</span>
                    </p>
                    <ul className="space-y-1.5 pl-1">
                      {tips.map((tip, idx) => (
                        <li key={idx} className="text-[11.5px] text-emerald-100/95 font-semibold flex items-start gap-2">
                          <span className="text-amber-400 shrink-0 font-bold">•</span>
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })()}

            {/* Action: Weather Notification Broadcast - STRICTLY ADMIN CONTROLLED */}
            <div className="p-4 rounded-3xl bg-white/10 backdrop-blur-md border border-white/20 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <div className={`w-10 h-10 rounded-2xl bg-gradient-to-tr ${weatherTheme.broadcastBtn} flex items-center justify-center text-white shrink-0 shadow-md`}>
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-bold text-white">{isBn ? 'স্বয়ংক্রিয় আবহাওয়া বুলেটিন' : 'Automated Weather Alerts'}</p>
                    {isAdmin ? (
                      <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/30 text-emerald-300 border border-emerald-400/30">
                        {isBn ? 'অ্যাডমিন নিয়ন্ত্রণ' : 'Admin Control'}
                      </span>
                    ) : (
                      <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-white/80">
                        {isBn ? 'অটো বার্তা সক্রিয়' : 'Auto Alert Active'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-white/70 font-normal mt-0.5">
                    {isAdmin
                      ? (isBn ? 'দিনে ৭-৯ বার ও দুর্যোগে বার্তা পাঠায়। আপনি এখনই ম্যানুয়াল ব্রডকাস্ট করতে পারেন।' : 'Auto updates sent 7-9 times daily & during severe weather. Admin can broadcast manually.')
                      : (isBn ? 'প্রতিদিন লোকেশন অনুসারে সিস্টেম স্বয়ংক্রিয়ভাবে আবহাওয়া বার্তা পাঠায়।' : 'The system automatically broadcasts updates daily.')}
                  </p>
                </div>
              </div>

              {isAdmin && (
                <button
                  onClick={handleBroadcastWeatherBulletin}
                  className={`w-full sm:w-auto px-4 py-2.5 rounded-2xl bg-gradient-to-r ${weatherTheme.broadcastBtn} text-white font-bold text-xs shadow-md active:scale-95 transition-all shrink-0 cursor-pointer flex items-center justify-center gap-2`}
                >
                  <BellRing className="w-4 h-4" />
                  <span>{isBn ? 'আবহাওয়া বার্তা পাঠান' : 'Broadcast Now'}</span>
                </button>
              )}
            </div>

          </div>

          {/* Right Column: 7-Day Forecast & Expanded Details (LG 7 Cols) */}
          <div className="lg:col-span-7 space-y-4">
            
            {/* 7-Day Forecast Section Header */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Sparkles className={`w-4 h-4 ${weatherTheme.accentText}`} />
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  {isBn ? `৭ দিনের আবহাওয়া পূর্বাভাস (${weather?.cityBn})` : '7-Day Forecast'}
                </h3>
              </div>
              <span className="text-xs text-white/65 font-semibold">
                {isBn ? 'ক্লিক করে প্রতিদিনের তথ্য দেখুন' : 'Click day for details'}
              </span>
            </div>

            {/* 7-Day Cards List */}
            <div className="space-y-2.5">
              {weather?.daily.map((day, idx) => {
                const isSelected = selectedDayIndex === idx;
                return (
                  <div
                    key={day.date}
                    onClick={() => {
                      sounds.playTap();
                      setSelectedDayIndex(idx);
                    }}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? 'bg-white/20 border-white/40 shadow-xl scale-[1.01]'
                        : 'bg-black/30 hover:bg-black/40 border-white/10'
                    }`}
                  >
                    {/* Day & Condition */}
                    <div className="flex items-center gap-3.5 min-w-[140px]">
                      <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
                        {day.conditionType === 'sun' ? (
                          <Sun className="w-5 h-5 text-amber-300" />
                        ) : day.conditionType === 'rain' ? (
                          <CloudRain className="w-5 h-5 text-sky-300" />
                        ) : day.conditionType === 'thunder' ? (
                          <CloudLightning className="w-5 h-5 text-yellow-300" />
                        ) : (
                          <Cloud className="w-5 h-5 text-slate-200" />
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white leading-tight">
                          {isBn ? day.dayNameBn : day.dayNameEn}
                        </p>
                        <p className="text-xs text-white/70 mt-0.5">
                          {day.conditionBn}
                        </p>
                      </div>
                    </div>

                    {/* Rain Probability Pill */}
                    <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/20 border border-sky-400/30 text-xs font-bold text-sky-200">
                      <Droplets className="w-3.5 h-3.5 text-sky-300" />
                      <span>{toBengaliNumber(day.precipitationProb)}%</span>
                    </div>

                    {/* Temperature Range */}
                    <div className="text-right">
                      <span className="font-black text-white text-base">
                        {toBengaliNumber(day.tempMax)}°
                      </span>
                      <span className="text-white/50 ml-1.5 text-xs font-semibold">
                        / {toBengaliNumber(day.tempMin)}°C
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Selected Day Expanded Detail Card */}
            {activeDay && (
              <div className="p-5 rounded-3xl bg-black/40 backdrop-blur-md border border-white/15 space-y-3 shadow-xl">
                <div className="flex items-center justify-between pb-2 border-b border-white/10 text-xs sm:text-sm">
                  <span className={`font-bold ${weatherTheme.accentText}`}>
                    {isBn ? `${activeDay.dayNameBn} বিস্তারিত পূর্বাভাস (${activeDay.conditionBn})` : `${activeDay.dayNameEn} Details`}
                  </span>
                  <span className="text-white/60 font-mono text-xs">
                    {activeDay.date}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center pt-1 text-xs">
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <span className="text-[11px] text-white/60 block font-medium">{isBn ? 'সর্বোচ্চ তাপমাত্রা' : 'Max Temp'}</span>
                    <span className="font-black text-amber-300 text-base mt-0.5 block">{toBengaliNumber(activeDay.tempMax)}°C</span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <span className="text-[11px] text-white/60 block font-medium">{isBn ? 'বৃষ্টির পরিমাণ' : 'Rain Sum'}</span>
                    <span className="font-black text-sky-300 text-base mt-0.5 block">{toBengaliNumber(activeDay.precipitationSum)} মিমি</span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <span className="text-[11px] text-white/60 block font-medium">{isBn ? 'সূর্যাস্তের সময়' : 'Sunset'}</span>
                    <span className={`font-black text-base mt-0.5 block ${weatherTheme.accentText}`}>{activeDay.sunset}</span>
                  </div>
                </div>
              </div>
            )}

          </div>

        </div>

      </div>

      {/* 64 Districts Picker Modal */}
      {isDistrictPickerOpen && (
        <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
            {/* Header */}
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-rose-500" />
                <div>
                  <h3 className="text-sm font-bold text-white">{isBn ? 'বাংলাদেশের জেলা নির্বাচন করুন' : 'Select District'}</h3>
                  <p className="text-[11px] text-slate-400">{isBn ? '৬৪ জেলার রিয়েল-টাইম আবহাওয়া ও পূর্বাভাস' : '64 Districts of Bangladesh'}</p>
                </div>
              </div>
              <button
                onClick={() => setIsDistrictPickerOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Auto-detect button */}
            <div className="p-3 bg-slate-800/50 border-b border-slate-800 flex gap-2">
              <button
                onClick={handleAutoDetect}
                className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
              >
                <Navigation className="w-4 h-4" />
                <span>{isBn ? 'আমার বর্তমান স্থান অটো সনাক্ত করুন (GPS/IP)' : 'Auto Detect My Location'}</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="px-4 pt-3 pb-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder={isBn ? 'জেলার নাম দিয়ে খুঁজুন (যেমন: বগুড়া, রাজশাহী, ঢাকা)...' : 'Search district...'}
                  value={districtSearch}
                  onChange={(e) => setDistrictSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            {/* Division Filter Pills */}
            <div className="px-4 py-1.5 flex gap-1.5 overflow-x-auto scrollbar-none text-xs">
              {BANGLADESH_DIVISIONS.map(div => (
                <button
                  key={div}
                  onClick={() => setSelectedDivision(div)}
                  className={`px-3 py-1 rounded-full whitespace-nowrap font-bold text-[11px] transition-all cursor-pointer ${
                    selectedDivision === div
                      ? 'bg-rose-600 text-white shadow-md'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {div}
                </button>
              ))}
            </div>

            {/* Districts Grid */}
            <div className="p-4 overflow-y-auto flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2">
              {filteredDistricts.map(d => {
                const isCurrent = weather?.cityBn === d.nameBn;
                return (
                  <button
                    key={d.nameEn}
                    onClick={() => handleSelectDistrict(d)}
                    className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all active:scale-95 cursor-pointer ${
                      isCurrent
                        ? 'bg-rose-500/20 border-rose-500 text-white font-bold'
                        : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700/60 text-slate-200'
                    }`}
                  >
                    <div>
                      <p className="text-xs font-bold">{d.nameBn}</p>
                      <p className="text-[10px] text-slate-400">{d.nameEn} • {d.divisionBn}</p>
                    </div>
                    {isCurrent && <Check className="w-4 h-4 text-rose-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
