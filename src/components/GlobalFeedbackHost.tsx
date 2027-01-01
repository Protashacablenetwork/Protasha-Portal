import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, ShieldAlert, Trash2, X } from 'lucide-react';
import {
  FeedbackConfirmRequest,
  FeedbackToast,
  subscribeFeedbackConfirms,
  subscribeFeedbackToasts,
} from '../utils/uiFeedback';

export const GlobalFeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<FeedbackToast[]>([]);
  const [confirmQueue, setConfirmQueue] = useState<FeedbackConfirmRequest[]>([]);

  useEffect(() => {
    const unsubToast = subscribeFeedbackToasts((toast) => {
      setToasts((prev) => [...prev.filter((t) => t.message !== toast.message).slice(-2), toast]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, 4200);
    });

    const unsubConfirm = subscribeFeedbackConfirms((req) => {
      setConfirmQueue((prev) => [...prev, req]);
    });

    return () => {
      unsubToast();
      unsubConfirm();
    };
  }, []);

  const activeConfirm = confirmQueue[0] || null;

  const handleResolveConfirm = (accepted: boolean) => {
    if (!activeConfirm) return;
    const current = activeConfirm;
    setConfirmQueue((prev) => prev.slice(1));
    current.resolve(accepted);
  };

  useEffect(() => {
    if (!activeConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const current = activeConfirm;
        setConfirmQueue((prev) => prev.slice(1));
        current.resolve(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeConfirm]);

  return (
    <>
      {/* Non-blocking modern floating toasts positioned cleanly below fixed header */}
      {toasts.length > 0 && (
        <div
          className="fixed top-[76px] left-1/2 -translate-x-1/2 z-[260] w-[92%] max-w-sm space-y-2 pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((toast) => {
            const toneStyles =
              toast.tone === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-50'
                : toast.tone === 'error'
                  ? 'bg-rose-950/95 border-rose-500/60 text-rose-50'
                  : toast.tone === 'warning'
                    ? 'bg-amber-950/95 border-amber-500/60 text-amber-50'
                    : 'bg-slate-900/95 border-slate-600/60 text-white';

            const ToneIcon =
              toast.tone === 'success'
                ? CheckCircle2
                : toast.tone === 'error'
                  ? AlertCircle
                  : toast.tone === 'warning'
                    ? AlertTriangle
                    : Info;

            const iconColor =
              toast.tone === 'success'
                ? 'text-emerald-400'
                : toast.tone === 'error'
                  ? 'text-rose-400'
                  : toast.tone === 'warning'
                    ? 'text-amber-300'
                    : 'text-sky-300';

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold animate-in fade-in slide-in-from-top-2 duration-200 ${toneStyles}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ToneIcon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                  <span className="leading-snug whitespace-pre-line">{toast.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="shrink-0 px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Iframe-safe accessible styled confirmation popup modal */}
      {activeConfirm && (
        <div
          onClick={() => handleResolveConfirm(false)}
          className="fixed inset-0 z-[270] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="global-confirm-title"
            aria-describedby="global-confirm-message"
            className="relative w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-6 shadow-2xl text-center animate-in zoom-in-95 duration-150"
          >
            <button
              type="button"
              onClick={() => handleResolveConfirm(false)}
              aria-label="বন্ধ করুন"
              className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div
              className={`mx-auto w-14 h-14 rounded-2xl flex items-center justify-center mb-4 border shadow-xs ${
                activeConfirm.destructive
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-[#E52E2E] dark:text-rose-400 border-rose-200/80 dark:border-rose-900/60'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/60'
              }`}
            >
              {activeConfirm.destructive ? (
                <Trash2 className="w-7 h-7" />
              ) : (
                <AlertTriangle className="w-7 h-7" />
              )}
            </div>

            <h3
              id="global-confirm-title"
              className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight mb-2"
            >
              {activeConfirm.title || 'নিশ্চিতকরণ'}
            </h3>

            {(activeConfirm.itemName || activeConfirm.itemDetail) && (
              <div className="mb-3 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-left">
                {activeConfirm.itemName && (
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {activeConfirm.itemName}
                  </p>
                )}
                {activeConfirm.itemDetail && (
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {activeConfirm.itemDetail}
                  </p>
                )}
              </div>
            )}

            <p
              id="global-confirm-message"
              className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-4 whitespace-pre-line"
            >
              {activeConfirm.message}
            </p>

            {activeConfirm.warningText && (
              <div className="mb-5 p-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-900/50 text-[11px] font-bold text-amber-800 dark:text-amber-300 text-left flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{activeConfirm.warningText}</span>
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleResolveConfirm(false)}
                className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs sm:text-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                {activeConfirm.cancelLabel || 'বাতিল'}
              </button>
              <button
                type="button"
                onClick={() => handleResolveConfirm(true)}
                className={`flex-1 min-h-[44px] py-2.5 px-4 rounded-xl text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-[0.98] cursor-pointer ${
                  activeConfirm.destructive
                    ? 'bg-[#E52E2E] hover:bg-rose-700 shadow-rose-600/20'
                    : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20'
                }`}
              >
                {activeConfirm.destructive && <Trash2 className="w-4 h-4 shrink-0" />}
                <span>{activeConfirm.confirmLabel || 'নিশ্চিত করুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
