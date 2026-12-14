import { useState } from 'react';
import { registrationFee, type Reader } from '@/lib/reader';
import type { readerCopy } from './copy';
import { ExternalLink } from 'lucide-react';
import { accountRequest } from './member-tools';
import type { membership } from '@/db/membership';
export default function PaymentOptions({
  t,
  url,
  automatic,
  onFree,
  reader,
  onRegister,
  member,
  refresh,
}: {
  t: ReturnType<typeof readerCopy>;
  url: string;
  automatic: boolean;
  onFree: () => void;
  reader: Reader | null;
  onRegister: () => void;
  member?: Awaited<ReturnType<typeof membership>>;
  refresh: () => void;
}) {
  const [busy, wait] = useState(false),
    [error, setError] = useState('');
  const state = member?.state || '';
  const pending = ['pending', 'processing', 'creating'].includes(state);
  async function act(action: string, code?: FormDataEntryValue | null) {
    if (!reader || busy) return;
    if (action === 'cancel' && !window.confirm(t.warn)) return;
    const tab = action === 'buy' ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    wait(true);
    setError('');
    try {
      const result = await accountRequest(action, reader.reference, { code });
      if (result.url) {
        if (tab) tab.location.replace(result.url);
        else location.assign(result.url);
      }
    } catch (e) {
      tab?.close();
      setError(
        action === 'promo'
          ? t.invalidCode
          : e instanceof Error && e.message === 'pending'
            ? t.pending
            : t.errors.offline,
      );
    } finally {
      refresh();
      wait(false);
    }
  }
  if (reader?.role === 'paid')
    return (
      <>
        <p role="status">{member?.gift ? t.gift : t.paid}</p>
        <button type="button" className="primary-button" onClick={onFree}>
          {t.account}
        </button>
      </>
    );
  return (
    <>
      <p>{reader ? t.active : t.preview}</p>
      <div className="registration-options">
        <section>
          <h2>{t.free}</h2>
          <strong>0 RON</strong>
          <small>{t.freeFeatures}</small>
          {reader && (
            <button type="button" className="primary-button" onClick={onFree}>
              {t.proceed}
            </button>
          )}
        </section>
        <section>
          <h2>Paid · {t.fee}</h2>
          <strong>{registrationFee}</strong>
          <small>{t.once}</small>
          <small>{t.benefits}</small>
          {!url ? (
            <small>{t.unavailable}</small>
          ) : (
            reader &&
            member?.verified &&
            !pending && (
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void act('buy')}>
                {t.pay}
                <ExternalLink size={16} aria-hidden="true" />
              </button>
            )
          )}
        </section>
      </div>
      {pending && (
        <div className="member-check">
          <p role="status">{t.pending}</p>
          <button className="secondary-button" type="button" disabled={busy} onClick={refresh}>
            {t.check}
          </button>
          {state === 'pending' && (
            <button className="secondary-button" disabled={busy} type="button" onClick={() => void act('cancel')}>
              {t.stop}
            </button>
          )}
          {state === 'creating' && (
            <button className="secondary-button" type="button" disabled={busy} onClick={() => void act('buy')}>
              {t.pay}
            </button>
          )}
        </div>
      )}
      {state === 'cancelled' && <p role="status">{t.cancelled}</p>}
      {state === 'failed' && <p role="status">{t.failed}</p>}
      {state === 'refunded' && <p role="status">{t.refund} · 50 RON</p>}
      {reader && url && (
        <p className="payment-note">
          <small>{automatic ? t.automatic : t.verification}</small>
        </p>
      )}
      <a href="/termeni#paid" target="_blank" rel="noopener noreferrer">
        {t.terms} ↗
      </a>
      {reader && member?.verified && !pending && (
        <details>
          <summary>{t.promo}</summary>
          <form
            method="post"
            onSubmit={e => {
              e.preventDefault();
              void act('promo', new FormData(e.currentTarget).get('promo'));
            }}
          >
            <label className="account-field">
              {t.promo}
              <input name="promo" autoComplete="off" maxLength={40} required />
            </label>
            <button className="secondary-button" disabled={busy}>
              {t.redeem}
            </button>
          </form>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      {!reader && (
        <>
          <button type="button" className="primary-button" onClick={onRegister}>
            {t.register}
          </button>
          <a className="secondary-button" href="/cont">
            {t.login}
          </a>
        </>
      )}
    </>
  );
}
