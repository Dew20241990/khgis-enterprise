/**
 * Toast notification system — success, warning, error, info toasts with auto-dismiss.
 */

import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useApp } from '@/store/appStore';
import { useToastStore, type ToastType } from './toastStore';


const config: Record<ToastType, { icon: React.ReactNode; bg: string; text: string; border: string }> = {
  success: { icon: <CheckCircle2 className="w-5 h-5" />, bg: 'bg-success-50 dark:bg-success-600/15', text: 'text-success-700 dark:text-success-300', border: 'border-success-200 dark:border-success-600/30' },
  warning: { icon: <AlertTriangle className="w-5 h-5" />, bg: 'bg-warning-50 dark:bg-warning-600/15', text: 'text-warning-700 dark:text-warning-300', border: 'border-warning-200 dark:border-warning-600/30' },
  error: { icon: <XCircle className="w-5 h-5" />, bg: 'bg-danger-50 dark:bg-danger-600/15', text: 'text-danger-700 dark:text-danger-300', border: 'border-danger-200 dark:border-danger-600/30' },
  info: { icon: <Info className="w-5 h-5" />, bg: 'bg-sky-50 dark:bg-sky-600/15', text: 'text-sky-700 dark:text-sky-300', border: 'border-sky-200 dark:border-sky-600/30' },
};

export function ToastContainer() {
  const { toasts, remove } = useToastStore(); const { t } = useApp();
  return (
    <div className="fixed inset-x-0 top-2 mx-auto z-[9999] flex flex-col gap-2 w-full max-w-sm px-4">
      <AnimatePresence>
        {toasts.map((x) => {
          const c = config[x.type];
          return (
            <motion.div
              key={x.id}
              role={x.type === 'error' || x.type === 'warning' ? 'alert' : 'status'}
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              className={cn('flex items-start gap-3 p-3.5 rounded-xl border shadow-lifted glass-strong', c.bg, c.border)}
            >
              <span className={cn('shrink-0', c.text)}>{c.icon}</span>
              <div className="flex-1 min-w-0">
                <p className={cn('text-sm font-semibold', c.text)}>{x.title}</p>
                {x.message && <p className="text-xs text-ink-500 dark:text-ink-400 mt-0.5">{x.message}</p>}
              </div>
              <button onClick={() => remove(x.id)} aria-label={t('ui.dialog.close')} className="grid h-7 w-7 place-items-center rounded text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800 transition shrink-0">
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
