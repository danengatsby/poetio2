'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { roleLabel, personalName, readerEmail, emailLimit, validPassword } from '@/lib/reader';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, withSiteLanguage } from '@/lib/site-language';
import { useReader, sendAccount } from '../reader-account';
import SiteHeader from '../site-header';
import LegalLinks from '../legal-links';
import { readerCopy } from './copy';
import { MemberTools, accountRequest } from './member-tools';
import { removeGuestFavorites, MAX_IMPORTED_FAVORITES } from '../local-favorites';
import { useFavorites } from '../reading-tools';
import type { membership } from '@/db/membership';
import './account.css';

type GuestMode = 'login' | 'register' | 'recover';
type Mode = GuestMode | 'change' | 'changeemail' | 'delete' | 'profile';

export default function AccountPage({
  initialLanguage,
  initialMode,
  paymentAvailable,
  paymentResult,
}: {
  initialLanguage: SiteLanguage;
  initialMode: GuestMode;
  paymentAvailable: boolean;
  paymentResult?: 'success' | 'cancel';
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const { reader, update } = useReader();
  const guestFavorites = useFavorites();
  const importBatch = guestFavorites.slice(0, MAX_IMPORTED_FAVORITES);
  const [mode, setMode] = useState<Mode>(reader ? 'profile' : initialMode);
  const [revision, reload] = useState(0);
  const refreshMember = () => reload(n => n + 1);
  const [sent, setSent] = useState('');
  const [history, setHistory] = useState<{
    reference: string;
    member: Awaited<ReturnType<typeof membership>>;
    payments: {
      source: string;
      refunded: number;
      duplicate: number;
      amount: number;
      currency: string;
      confirmedAt: number;
    }[];
  }>();
  const reference = reader?.reference;
  const role = reader?.role;
  const member = history && history.reference === reference ? history.member : undefined;
  useEffect(() => {
    if (!reference || mode !== 'profile') return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const res = await fetch('/api/account?payments=1', { cache: 'no-store', signal: controller.signal });
        if (!res.ok) return;
        const next = await res.json();
        if (!controller.signal.aborted && next.reader?.reference === reference) {
          if (role !== next.reader.role) update(next.reader);
          setHistory({ reference: next.reader.reference, payments: next.payments, member: next.member });
        }
      } catch {
        /* Keep the recovery code visible while offline. */
      }
    }
    void refresh();
    const timer =
      role === 'free' && (member?.state === undefined || ['pending', 'processing', 'creating'].includes(member.state))
        ? window.setInterval(() => {
            if (!document.hidden) void refresh();
          }, 8000)
        : undefined;
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [mode, reference, role, update, revision, member?.state]);
  const awaitingPayment = role === 'free' && (member?.state === 'pending' || member?.state === 'processing');
  useEffect(() => {
    if (!reference || mode !== 'profile' || !awaitingPayment) return;
    let active = true;
    let running = false;
    const verify = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        const result = await accountRequest('checkPayment', reference);
        if (active && result.checked) reload(n => n + 1);
      } catch {
        // Local polling still picks up signed events if Stripe is unavailable.
      } finally {
        running = false;
      }
    };
    void verify();
    const retries = [16000, 48000].map(delay => window.setTimeout(verify, delay));
    window.addEventListener('focus', verify);
    document.addEventListener('visibilitychange', verify);
    return () => {
      active = false;
      retries.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener('focus', verify);
      document.removeEventListener('visibilitychange', verify);
    };
  }, [mode, reference, awaitingPayment]);
  const [verification, setVerification] = useState<'waiting' | 'offline'>();
  const [busy, setBusy] = useState(false);
  const [visible, show] = useState(false);
  const [importFavorites, setImportFavorites] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<'signedOut' | 'removed'>();
  const [code, setCode] = useState('');
  const t = readerCopy(language);
  const creating = mode === 'recover' || mode === 'register' || mode === 'change';
  const title = t.title;
  useEffect(() => {
    document.title = title + ' · Poetio';
  }, [title]);
  function move(next: Mode) {
    setError('');
    setNotice(undefined);
    setSent('');
    show(false);
    setMode(next);
    const url = new URL(location.href);
    url.pathname = '/cont';
    url.searchParams.set('lang', language);
    if (next === 'profile' || mode === 'profile') {
      window.scrollTo(0, 0);
      requestAnimationFrame(() => document.getElementById('account-title')?.focus({ preventScroll: true }));
    }
    if (next === 'register' || next === 'recover') url.searchParams.set('mode', next);
    else url.searchParams.delete('mode');
    window.history.replaceState(window.history.state, '', url);
  }
  async function payFromProfile() {
    if (!reader || busy) return;
    if (['pending', 'processing'].includes(member?.state || '')) return;
    setVerification(undefined);
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    setBusy(true);
    setError('');
    try {
      const result = await accountRequest('buy', reader.reference);
      if (result.confirmed) {
        tab?.close();
        return;
      }
      if (!result.url) throw new Error('offline');
      if (tab) tab.location.replace(result.url);
      else location.assign(result.url);
    } catch (e) {
      tab?.close();
      setError(
        e instanceof Error && e.message === 'pending'
          ? t.pending
          : e instanceof Error && e.message === 'payment_unavailable'
            ? t.paymentUnavailable
            : t.errors.offline,
      );
    } finally {
      refreshMember();
      setBusy(false);
    }
  }
  async function verifyPayment() {
    if (!reference || busy || !awaitingPayment) return;
    setBusy(true);
    setError('');
    setVerification(undefined);
    try {
      await accountRequest('checkPayment', reference);
      setVerification('waiting');
    } catch {
      setVerification('offline');
    } finally {
      refreshMember();
      setBusy(false);
    }
  }
  async function cancelCheckout() {
    if (!reader || busy || !window.confirm(t.warn)) return;
    setBusy(true);
    setError('');
    try {
      await accountRequest('cancel', reader.reference);
    } catch (e) {
      setError(e instanceof Error && e.message === 'pending' ? t.pending : t.errors.offline);
    } finally {
      refreshMember();
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = reader?.email ?? readerEmail(fields.get('email'));
    const repeatEmail = readerEmail(fields.get('repeatEmail'));
    const newEmail = readerEmail(fields.get('newEmail'));
    const password = String(fields.get('password') ?? '');
    const familyName = personalName(fields.get('familyName'));
    const givenName = personalName(fields.get('givenName'));
    if (mode === 'register' && (!familyName || !givenName)) return setError(t.errors.personal);
    if (!email) return setError(t.errors.email);
    if (mode === 'register' && email.toLowerCase() !== repeatEmail.toLowerCase())
      return setError(t.errors.emailMismatch);
    if (mode === 'changeemail' && !newEmail) return setError(t.errors.email);
    if (mode === 'changeemail' && newEmail.toLowerCase() !== readerEmail(fields.get('repeatEmail')).toLowerCase())
      return setError(t.errors.emailMismatch);
    if (creating && !validPassword(password)) return setError(t.errors.weak);
    if (creating && password !== fields.get('repeat')) return setError(t.errors.mismatch);
    setBusy(true);
    setError('');
    setNotice(undefined);
    try {
      const result = await sendAccount(mode === 'profile' ? 'logout' : mode, {
        email,
        ...(mode === 'register' && {
          familyName,
          givenName,
          repeatEmail,
          ...(importFavorites ? { favoritesToImport: importBatch } : {}),
        }),
        ...(mode === 'changeemail' && { newEmail }),
        password,
        current: fields.get('current'),
        code: fields.get('code'),
      });
      form.reset();
      if (mode === 'register' && importFavorites && result.reader?.favorites.length)
        removeGuestFavorites(result.reader.favorites);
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
  const field = (name: string, label: string, complete: string, hint?: string) => {
    const isEmail = ['email', 'newEmail', 'repeatEmail'].includes(name);
    return (
      <label className="account-field">
        {label}
        <input
          name={name}
          type={isEmail ? 'email' : !visible && complete.endsWith('-password') ? 'password' : 'text'}
          required
          maxLength={isEmail ? emailLimit : name === 'familyName' || name === 'givenName' ? 80 : 256}
          autoComplete={complete}
          autoCapitalize={name === 'familyName' || name === 'givenName' ? 'words' : 'none'}
          spellCheck={false}
          readOnly={busy}
        />
        {hint && <small>{hint}</small>}
      </label>
    );
  };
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
          <h1 id="account-title" tabIndex={-1}>
            {title}
          </h1>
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
              {reader.email}
            </h2>
          )}
          {reader && (
            <p className="reader-role">
              {t.role} · <strong>{roleLabel[reader.role]}</strong>
            </p>
          )}
          {paymentResult === 'success' && reader?.role === 'free' && <p role="status">{t.paymentReturn}</p>}
          {paymentResult === 'cancel' && reader?.role === 'free' && <p role="status">{t.paymentReturnCancel}</p>}
          {awaitingPayment && (
            <section className="member-check">
              <p role="status">{verification === 'waiting' ? t.awaitConfirmation : t.pending}</p>
              {verification === 'offline' && <p role="alert">{t.errors.offline}</p>}
              <button className="secondary-button" type="button" disabled={busy} onClick={() => void verifyPayment()}>
                {t.check}
              </button>
              {member?.state === 'pending' && (
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy}
                  onClick={() => void cancelCheckout()}
                >
                  {t.stop}
                </button>
              )}
            </section>
          )}
          {reader?.role === 'free' && member?.state === 'creating' && paymentAvailable && (
            <section className="member-check">
              <p role="status">{t.resume}</p>
              {member.canCancel && (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => void cancelCheckout()}
                >
                  {t.stop}
                </button>
              )}
            </section>
          )}
          {reader?.role === 'free' && member?.state === 'cancelled' && <p role="status">{t.cancelled}</p>}
          {reader?.role === 'free' && member?.state === 'failed' && <p role="status">{t.failed}</p>}
          {reader?.role === 'free' && member?.state === 'refunded' && <p role="status">{t.refund} · 50 RON</p>}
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
                {reader.role === 'free' && <p>{t.active}</p>}
                {reader.role === 'free' && (
                  <>
                    <div id="paid-option" className="account-paid-option">
                      <p>{t.paidOffer}</p>
                      <p>{t.benefits}</p>
                      {paymentAvailable ? (
                        <button
                          className="secondary-button"
                          type="button"
                          onClick={() => void payFromProfile()}
                          disabled={busy || !member || awaitingPayment}
                        >
                          {member?.state === 'creating' ? t.resumeButton : t.payment}
                        </button>
                      ) : (
                        <p role="status">{t.paymentUnavailable}</p>
                      )}
                    </div>
                  </>
                )}
                {reader.role === 'paid' && <p>{member?.gift ? t.gift : t.paid}</p>}
                {history?.reference === reader.reference && history.payments.length > 0 && (
                  <details>
                    <summary>{t.history}</summary>
                    {history.payments.map((item, index) => (
                      <p key={index}>
                        {new Date(item.confirmedAt).toLocaleDateString(language)} ·{' '}
                        {item.amount === 0 ? t.gift : item.source === 'manual' ? t.manual : 'Stripe'} ·{' '}
                        {item.amount / 100} {item.currency.toUpperCase()}{' '}
                        {item.refunded > 0 && (
                          <span>
                            {' '}
                            · {t.refund} {item.refunded / 100} RON
                          </span>
                        )}
                      </p>
                    ))}
                  </details>
                )}
                <button type="submit" className="secondary-button" disabled={busy}>
                  {t.logout}
                </button>
                {!code && (
                  <div className="account-links">
                    <button type="button" disabled={busy} onClick={() => move('changeemail')}>
                      {t.changeemail}
                    </button>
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
                    <div className="registration-names">
                      {field('familyName', t.familyName, 'family-name')}
                      {field('givenName', t.givenName, 'given-name')}
                    </div>
                    <div className="account-plan-compare" aria-label={t.planCompare}>
                      <section>
                        <strong>{t.freePlan}</strong>
                        <p>{t.freeFeatures}</p>
                      </section>
                      <section id="paid-option">
                        <strong>{t.paidPlan} · 50 RON</strong>
                        <p>{t.paidOffer}</p>
                        <p>{t.benefits}</p>
                        <small>{t.paidScope}</small>
                      </section>
                    </div>
                    {!reader && guestFavorites.length > 0 && (
                      <div className="guest-favorites-import">
                        <label>
                          <input
                            type="checkbox"
                            checked={importFavorites}
                            onChange={event => setImportFavorites(event.target.checked)}
                          />
                          {t.importPrompt(importBatch.length, guestFavorites.length)}
                        </label>
                      </div>
                    )}
                  </>
                )}
                {!reader && field('email', t.email, 'email')}
                {mode === 'register' && field('repeatEmail', t.repeatEmail, 'off')}
                {mode === 'changeemail' && (
                  <>
                    {field('newEmail', t.newEmail, 'email')}
                    {field('repeatEmail', t.repeatEmail, 'email')}
                  </>
                )}
                {mode === 'recover' && (
                  <>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy}
                      onClick={async e => {
                        const email = readerEmail(new FormData(e.currentTarget.form!).get('email'));
                        if (!email) return setError(t.errors.email);
                        setBusy(true);
                        setError('');
                        setSent('');
                        try {
                          await accountRequest('resetemail', '', { email });
                          setSent(t.sent);
                        } catch {
                          setError(t.errors.offline);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {t.resend}
                    </button>
                    {sent && <p role="status">{sent}</p>}
                    {field('code', t.code + ' / ' + t.recovery, 'one-time-code')}
                  </>
                )}
                {mode === 'change' && field('current', t.current, 'current-password')}
                {field(
                  'password',
                  mode === 'recover' || mode === 'change' ? t.next : mode === 'changeemail' ? t.current : t.password,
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
          {mode === 'profile' && reader?.role === 'paid' && (
            <MemberTools key={reader.reference} id={reader.reference} t={t} />
          )}
          <small>{mode === 'register' && guestFavorites.length > 0 && importFavorites ? t.importDone : t.note}</small>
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
