import React from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import type { ToastItem } from '../types';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-3 sm:px-0">
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'warning'
            ? AlertTriangle
            : t.tone === 'error'
            ? XCircle
            : Info;
        const iconColor =
          t.tone === 'success'
            ? 'text-emerald-500'
            : t.tone === 'warning'
            ? 'text-amber-500'
            : t.tone === 'error'
            ? 'text-red-500'
            : 'text-blue-500';
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 p-3 rounded-xl bg-white dark:bg-[#181e2a] border border-slate-200 dark:border-slate-700 shadow-xl text-slate-900 dark:text-slate-100"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold leading-tight">{t.title}</div>
              {t.description && (
                <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                  {t.description}
                </div>
              )}
              {t.actionLabel && t.onAction && (
                <button
                  onClick={() => {
                    t.onAction?.();
                    onDismiss(t.id);
                  }}
                  className="mt-1.5 text-[11.5px] font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                >
                  {t.actionLabel} →
                </button>
              )}
            </div>
            <button
              onClick={() => onDismiss(t.id)}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
