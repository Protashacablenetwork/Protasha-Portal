import React, { useEffect, useRef, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);
  const wasOfflineRef = useRef(!isOnline);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setJustReconnected(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setJustReconnected(false), 3500);
      }
    };
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setJustReconnected(false);
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('protyasha-realtime-sync-resume', handleOnline);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('protyasha-realtime-sync-resume', handleOnline);
    };
  }, []);

  if (isOnline && !justReconnected) return null;

  if (isOnline && justReconnected) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-2xl bg-emerald-600/95 text-white px-4 py-2 text-xs font-bold shadow-xl backdrop-blur-xs animate-in slide-in-from-top-4 duration-300 no-print border border-emerald-400">
        <Wifi className="w-4 h-4" />
        <span>অনলাইন হয়েছে — লাইভ ডেটা সিংক হচ্ছে</span>
      </div>
    );
  }

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-2xl bg-amber-500/95 text-white px-4 py-2 text-xs font-bold shadow-xl backdrop-blur-xs animate-in slide-in-from-top-4 duration-300 no-print border border-amber-400">
      <span className="h-2 w-2 rounded-full bg-white animate-ping" />
      <WifiOff className="w-4 h-4" />
      <span>ইন্টারনেট সংযোগ নেই — ক্যাশড ডাটা প্রদর্শিত হচ্ছে</span>
    </div>
  );
};

