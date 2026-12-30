import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useApp } from '@/store/appStore';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const sizes = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: ModalProps) {
  const { t } = useApp(); const box = useRef<HTMLDivElement>(null); const id = useId();
  // Focus enters the dialog, stays inside it, and goes back to the control that opened it.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null; box.current?.focus();
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (!all.length) return; const at = document.activeElement;
      if (e.shiftKey && (at === all[0] || at === box.current)) { e.preventDefault(); all[all.length - 1].focus(); } else if (!e.shiftKey && at === all[all.length - 1]) { e.preventDefault(); all[0].focus(); }
    };
    const el = box.current; el?.addEventListener('keydown', onTab);
    return () => { el?.removeEventListener('keydown', onTab); if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 bg-ink-950/60"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2 }}
            ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} aria-describedby={subtitle ? id : undefined}
            className={cn('relative w-full bg-white dark:bg-ink-900 rounded-xl outline-none shadow-lifted max-h-[90vh] flex flex-col', sizes[size])}
          >
            {(title || subtitle) && (
              <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-ink-200/70 dark:border-ink-800/70">
                <div>
                  {title && <h2 className="text-lg font-semibold text-ink-900 dark:text-white">{title}</h2>}
                  {subtitle && <p id={id} className="text-sm text-ink-500 dark:text-ink-400 mt-0.5">{subtitle}</p>}
                </div>
                <button onClick={onClose} aria-label={t('ui.dialog.close')} className="-me-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800 transition">
                  <X className="w-5 h-5" />
                </button>
              </div>
            )}
            <div className="overflow-y-auto px-6 py-5 flex-1">{children}</div>
            {footer && <div className="px-6 py-4 border-t border-ink-200/70 dark:border-ink-800/70 flex items-center justify-end gap-2">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
