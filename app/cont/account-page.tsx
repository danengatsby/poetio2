'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { roleLabel, personalName, readerName, validPassword } from '@/lib/reader';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, withSiteLanguage } from '@/lib/site-language';
import { useReader, sendAccount } from '../reader-account';
import SiteHeader from '../site-header';
import LegalLinks from '../legal-links';
import { readerCopy } from './copy';
import PaymentOptions from './payment-options';
import './account.css';

type GuestMode = 'login' | 'register' | 'recover';
type Mode = GuestMode | 'payment' | 'change' | 'delete' | 'profile';

export default function AccountPage({
  initialLanguage,
  initialMode,
  paymentUrl,
}: {
  initialLanguage: SiteLanguage;
  initialMode: GuestMode | 'payment';
  paymentUrl: string;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const { reader, update } = useReader();
  const [mode, setMode] = useState<Mode>(reader && initialMode !== 'payment' ? 'profile' : initialMode);
  const [busy, setBusy] = useState(false);
  const [visible, show] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<'signedOut' | 'removed'>();
  const [code, setCode] = useState('');
  const t = readerCopy(language);
  const creating = mode === 'recover' || mode === 'register' || mode === 'change';
  const title = mode === 'payment' ? t.payment : t.title;
  useEffect(() => {
    document.title = title + ' · Poetio';
  }, [title]);
  function move(next: Mode) {
    setError('');
    setNotice(undefined);
    show(false);
    setMode(next);
    const url = new URL(location.href);
    // Keep the one-time recovery code in memory across the two pages, never in the URL or browser storage.
    url.pathname = next === 'payment' ? '/cont/plata' : '/cont';
    url.searchParams.set('lang', language);
    if (next === 'payment' || mode === 'payment') {
      window.scrollTo(0, 0);
      requestAnimationFrame(() => document.getElementById('account-title')?.focus({ preventScroll: true }));
    }
    if (next === 'register' || next === 'recover') url.searchParams.set('mode', next);
    else url.searchParams.delete('mode');
    history.replaceState(history.state, '', url);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || mode === 'payment') return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const username = reader?.username ?? String(fields.get('username') ?? '');
    const password = String(fields.get('password') ?? '');
    const familyName = personalName(fields.get('familyName'));
    const givenName = personalName(fields.get('givenName'));
    if (mode === 'register' && (!familyName || !givenName)) return setError(t.errors.personal);
    if (!readerName(username)) return setError(t.errors.name);
    if (creating && !validPassword(password)) return setError(t.errors.weak);
    if (creating && password !== fields.get('repeat')) return setError(t.errors.mismatch);
    setBusy(true);
    setError('');
    setNotice(undefined);
    try {
      const result = await sendAccount(mode === 'profile' ? 'logout' : mode, {
        username,
        ...(mode === 'register' && { familyName, givenName }),
        password,
        current: fields.get('current'),
        code: fields.get('code'),
      });
      form.reset();
      update(result.reader);
      setCode(result.recovery || '');
      move(mode === 'register' ? 'payment' : result.reader ? 'profile' : 'login');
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
        type={!visible && complete.endsWith('-password') ? 'password' : 'text'}
        required
        maxLength={name === 'username' ? 64 : name === 'familyName' || name === 'givenName' ? 80 : 256}
        autoComplete={complete}
        autoCapitalize={name === 'familyName' || name === 'givenName' ? 'words' : 'none'}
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
          {mode === 'payment' && reader && <p className="registration-step">{t.finalStep}</p>}
          <h1 id="account-title" tabIndex={-1}>
            {title}
          </h1>
          {!reader && mode !== 'payment' && (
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
          {reader && (
            <p className="reader-role">
              {t.role} · <strong>{roleLabel[reader.role]}</strong>
            </p>
          )}
          {mode === 'payment' && (
            <PaymentOptions
              t={t}
              url={paymentUrl}
              reader={reader}
              onFree={() => move('profile')}
              onRegister={() => move('register')}
            />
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
          {mode !== 'payment' && (
            <form key={mode} method="post" onSubmit={submit} aria-busy={busy}>
              {mode === 'profile' && reader ? (
                <>
                  <p>
                    {t.saved} · {reader.favorites.length}
                  </p>
                  <a className="primary-button" href={withSiteLanguage('/#collection', language)}>
                    {t.read} →
                  </a>
                  {reader.role === 'free' && paymentUrl && (
                    <button className="secondary-button" type="button" onClick={() => move('payment')} disabled={busy}>
                      {t.payment}
                    </button>
                  )}
                  {reader.role === 'paid' && <p>{t.paid}</p>}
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
                  {mode === 'register' && (
                    <>
                      <p className="registration-step">{t.step}</p>
                      <div className="registration-names">
                        {field('familyName', t.familyName, 'family-name')}
                        {field('givenName', t.givenName, 'given-name')}
                      </div>
                    </>
                  )}
                  {!reader &&
                    field('username', t.username, 'username', mode === 'register' ? t.errors.name : undefined)}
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
                  {mode === 'register' && <small>{t.hint}</small>}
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
          )}
          {mode !== 'payment' && <small>{t.note}</small>}
          {(mode === 'login' || mode === 'profile') && (
            <p className="admin-login">
              <a href="/admin/conturi">{roleLabel.admin}</a>
            </p>
          )}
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
