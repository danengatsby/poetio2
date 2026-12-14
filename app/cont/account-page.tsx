'use client';
import { useState, type FormEvent } from 'react';
import { readerName, validPassword } from '@/lib/reader';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, withSiteLanguage } from '@/lib/site-language';
import { useReader, sendAccount } from '../reader-account';
import SiteHeader from '../site-header';
import LegalLinks from '../legal-links';
import { readerCopy } from './copy';
import './account.css';

type GuestMode = 'login' | 'register' | 'recover';
type Mode = GuestMode | 'change' | 'delete' | 'profile';

export default function AccountPage({
  initialLanguage,
  initialMode,
}: {
  initialLanguage: SiteLanguage;
  initialMode: GuestMode;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const { reader, update } = useReader();
  const [mode, setMode] = useState<Mode>(reader ? 'profile' : initialMode);
  const [busy, setBusy] = useState(false);
  const [visible, show] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<'signedOut' | 'removed'>();
  const [code, setCode] = useState('');
  const t = readerCopy(language);
  const creating = mode === 'recover' || mode === 'register' || mode === 'change';
  function move(next: Mode) {
    setError('');
    setNotice(undefined);
    show(false);
    setMode(next);
    const url = new URL(location.href);
    if (next === 'register' || next === 'recover') url.searchParams.set('mode', next);
    else url.searchParams.delete('mode');
    history.replaceState(history.state, '', url);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const username = reader?.username ?? String(fields.get('username') ?? '');
    const password = String(fields.get('password') ?? '');
    if (!readerName(username)) return setError(t.errors.name);
    if (creating && !validPassword(password)) return setError(t.errors.weak);
    if (creating && password !== fields.get('repeat')) return setError(t.errors.mismatch);
    setBusy(true);
    setError('');
    setNotice(undefined);
    try {
      const result = await sendAccount(mode === 'profile' ? 'logout' : mode, {
        username,
        password,
        current: fields.get('current'),
        code: fields.get('code'),
      });
      form.reset();
      update(result.reader);
      setCode(result.recovery || '');
      move(result.reader ? 'profile' : 'login');
      if (!result.reader) setNotice(mode === 'delete' ? 'removed' : 'signedOut');
    } catch (e) {
      const reason = e instanceof Error ? e.message : 'offline';
      setError(Object.hasOwn(t.errors, reason) ? t.errors[reason as keyof typeof t.errors] : t.errors.offline);
    } finally {
      setBusy(false);
    }
  }
  const field = (name: string, label: string, complete: string, hint?: string) => (
    <label className="account-field">
      {label}
      <input
        name={name}
        type={visible || name === 'username' || name === 'code' ? 'text' : 'password'}
        required
        maxLength={name === 'username' ? 64 : 256}
        autoComplete={complete}
        autoCapitalize="none"
        spellCheck={false}
        readOnly={busy}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
  return (
    <>
      <a className="skip-link" href="#main">
        {pick(
          language,
          'Mergi la cont',
          'Skip to account',
          'Aller au compte',
          'Zum Konto',
          'Ir a la cuenta',
          'Vai all’account',
        )}
      </a>
      <SiteHeader
        otherPage
        language={language}
        onLanguageChange={value => {
          rememberSiteLanguage(value);
          setLanguage(value);
          setError('');
        }}
      />
      <main className="account-main shell" id="main" lang={language}>
        <section className="reader-account" aria-labelledby="account-title">
          <h1 id="account-title">{t.title}</h1>
          {!reader && (
            <>
              <p>{t.intro}</p>
              <div className="account-modes">
                {(['login', 'register'] as const).map(item => (
                  <button
                    type="button"
                    disabled={busy}
                    key={item}
                    aria-pressed={mode === item}
                    onClick={() => move(item)}
                  >
                    {t[item]}
                  </button>
                ))}
              </div>
            </>
          )}
          {reader && (
            <h2 className="reader-name" dir="auto">
              {reader.username}
            </h2>
          )}
          {notice && <p role="status">{t[notice]}</p>}
          {code && (
            <section className="reader-code" aria-live="polite">
              <strong>{t.recovery}</strong>
              <p>{t.keep}</p>
              <code dir="ltr">{code}</code>
              <button type="button" className="secondary-button" onClick={() => setCode('')}>
                {t.confirm}
              </button>
            </section>
          )}
          <form key={mode} method="post" onSubmit={submit} aria-busy={busy}>
            {mode === 'profile' && reader ? (
              <>
                <p>
                  {t.saved} · {reader.favorites.length}
                </p>
                <a className="primary-button" href={withSiteLanguage('/#collection', language)}>
                  {t.read} →
                </a>
                <button type="submit" className="secondary-button" disabled={busy}>
                  {t.logout}
                </button>
                {!code && (
                  <div className="account-links">
                    <button type="button" disabled={busy} onClick={() => move('change')}>
                      {t.change}
                    </button>
                    <button type="button" disabled={busy} onClick={() => move('delete')}>
                      {t.delete}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                {mode !== 'register' && mode !== 'login' && <h2>{t[mode === 'profile' ? 'login' : mode]}</h2>}
                {mode === 'delete' && <p>{t.caution}</p>}
                {!reader && field('username', t.username, 'username', mode === 'register' ? t.errors.name : undefined)}
                {mode === 'recover' && field('code', t.recovery, 'off')}
                {mode === 'change' && field('current', t.current, 'current-password')}
                {field(
                  'password',
                  mode === 'recover' || mode === 'change' ? t.next : t.password,
                  creating ? 'new-password' : 'current-password',
                  creating ? t.errors.weak : undefined,
                )}
                {creating && field('repeat', t.again, 'new-password')}
                <label className="account-show">
                  <input type="checkbox" checked={visible} onChange={event => show(event.target.checked)} />
                  {t.show}
                </label>
                <button type="submit" className="primary-button" disabled={busy}>
                  {busy ? '…' : t[mode === 'profile' ? 'login' : mode]}
                </button>
                <div className="account-links">
                  {mode === 'login' && (
                    <button type="button" disabled={busy} onClick={() => move('recover')}>
                      {t.forgot}
                    </button>
                  )}
                  {mode !== 'login' && mode !== 'register' && (
                    <button type="button" disabled={busy} onClick={() => move(reader ? 'profile' : 'login')}>
                      {t.cancel}
                    </button>
                  )}
                </div>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </form>
          <small>{t.note}</small>
        </section>
      </main>
      <footer className="site-footer shell">
        <a className="wordmark" href={withSiteLanguage('/', language)}>
          Poetio
        </a>
        <LegalLinks language={language} />
      </footer>
    </>
  );
}
