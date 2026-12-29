import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { BrandLogo } from '@/components/shell/BrandLogo';
import { useApp } from '@/store/appStore';
import { ApiError } from './core/client';
import { changePassword, signIn, signOut, useSession } from './core/store';
import { LanguageButtons } from './Shell';
import { switchWorkspace } from './workspace';
import { Btn, useL } from './ui/kit';

export function SignIn() {
  const l = useL(); const { t } = useApp(); const mustChange = useSession((s) => s.phase === 'password');
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [again, setAgain] = useState(''); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setError(null);
    if (mustChange && b !== again) { setError(t('c.passwordsDiffer')); return; }
    setBusy(true);
    try { if (mustChange) await changePassword(a, b); else await signIn(a.trim(), b); } catch (e) { setError(e instanceof ApiError ? l.error(e) : t('oerr.UNEXPECTED')); } finally { setBusy(false); }
    if (!mustChange) setB('');
  };
  const field = 'input min-h-[3rem]';
  const box = (id: string, label: string, value: string, set: (v: string) => void, type: string, auto: string) => (
    <div><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label><input id={id} className={field} type={type} value={value} autoComplete={auto} autoCapitalize="none" dir="ltr" required onChange={(e) => set(e.target.value)} /></div>
  );
  return (
    <div className="flex min-h-screen flex-col bg-ink-50 text-ink-900 dark:bg-ink-950 dark:text-ink-100">
      <div className="flex justify-end p-4"><LanguageButtons /></div>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-5 pb-16">
        <BrandLogo size={148} className="mx-auto" />
        <h1 className="mt-6 text-center text-2xl font-bold">{t('appShort')}</h1>
        <p className="mt-1 text-center text-sm text-ink-600 dark:text-ink-300">{t('appName')}</p>
        <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          {mustChange && <p className="text-sm leading-relaxed text-ink-600 dark:text-ink-300">{t('c.mustChange')}</p>}
          {error && <p role="alert" className="rounded-xl bg-danger-50 px-3.5 py-3 text-sm text-danger-700 dark:bg-danger-600/15 dark:text-danger-300">{error}</p>}
          {mustChange ? <>{box('cur', t('c.currentPassword'), a, setA, 'password', 'current-password')}{box('new', t('c.newPassword'), b, setB, 'password', 'new-password')}{box('rep', t('c.repeatPassword'), again, setAgain, 'password', 'new-password')}</>
            : <>{box('user', t('username'), a, setA, 'text', 'username')}{box('pass', t('password'), b, setB, 'password', 'current-password')}</>}
          <Btn type="submit" kind="primary" busy={busy} className="min-h-[3rem] w-full">{mustChange ? t('c.setPassword') : t('signIn')}</Btn>
          {mustChange && <Btn kind="ghost" className="w-full" onClick={() => void signOut().catch(() => undefined)}>{t('logout')}</Btn>}
        </form>
        {!mustChange && <button type="button" onClick={() => switchWorkspace('demo')} className="mt-8 flex min-h-[2.75rem] items-center justify-center gap-2 text-sm text-ink-600 underline-offset-4 hover:underline dark:text-ink-300"><FlaskConical className="h-4 w-4" aria-hidden="true" />{t('c.openDemo')}</button>}
      </main>
    </div>
  );
}
