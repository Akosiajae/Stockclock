import { AlertOctagon, Bell, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastNotification } from '../types.ts';

interface ToastStackProps {
  toasts: ToastNotification[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Desktop Notifications"
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 w-[360px] max-w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'danger'
            ? AlertOctagon
            : toast.tone === 'warning'
            ? Bell
            : toast.tone === 'success'
            ? CheckCircle2
            : Info;

        const iconColor =
          toast.tone === 'danger'
            ? 'text-red-600 dark:text-red-400'
            : toast.tone === 'warning'
            ? 'text-orange-600 dark:text-orange-400'
            : toast.tone === 'success'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-sky-600 dark:text-sky-400';

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto glass-modal rounded-xl p-3.5 transition-all duration-200"
          >
            <div className="flex items-start gap-3">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                    StockClock · {toast.category || 'Windows Alert'}
                  </p>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                    {toast.timestamp}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                  {toast.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {toast.body}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label={`Dismiss notification ${toast.title}`}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
