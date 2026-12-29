import { Database, FlaskConical } from 'lucide-react';
import { switchWorkspace } from '@/institution/workspace';
import { useApp } from '@/store/appStore';

/** Always-visible label of the data environment, next to the way back to the institutional one. */
export function EnvironmentBadge() {
  const { t } = useApp();
  return (
    <div className="flex items-center gap-1.5" role="status">
      <span className="chip bg-warning-100 text-warning-800 ring-1 ring-warning-300 dark:bg-warning-600/20 dark:text-warning-200 dark:ring-warning-600/40 whitespace-nowrap">
        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />{t('env.demo')}
      </span>
      <button type="button" title={t('env.openHint')} onClick={() => switchWorkspace('operational')} className="chip bg-ink-100 text-ink-700 ring-1 ring-ink-200 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-200 dark:ring-ink-700 whitespace-nowrap">
        <Database className="h-3.5 w-3.5" aria-hidden="true" />{t('env.institutional')}
      </button>
    </div>
  );
}

/** Shown above every screen fed by the bundled sample data. */
export function DemoDataBanner() {
  const { t } = useApp();
  return (
    <div role="note" className="mb-5 flex items-start gap-3 rounded-xl border border-warning-300 bg-warning-50 px-4 py-3 text-sm text-warning-800 dark:border-warning-600/40 dark:bg-warning-600/10 dark:text-warning-200">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="leading-relaxed"><strong className="font-semibold">{t('env.demoTitle')}.</strong> {t('env.demoBody')}</p>
    </div>
  );
}
