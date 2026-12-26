'use client';
import { useEffect, useState } from 'react';
import type { Library } from '@/db/membership';
type Data = {
  stats: { readers: number; paid: number; customers: number };
  sums: { gross: number; refunds: number; alerts: number };
  funnel: Record<
    | 'comment_gate'
    | 'signup_start'
    | 'signup'
    | 'paid_start'
    | 'checkout_started'
    | 'checkout_abandoned'
    | 'payment_confirmed'
    | 'paid_accounts'
    | 'duplicate_payments'
    | 'payment_refunded',
    { total: number; last30: number }
  >;
  pending: { email: string; state: string; created: number }[];
  works: Library['works'];
};
export default function MembershipAdmin({ refresh }: { refresh: () => void }) {
  const [data, setData] = useState<Data>();
  const [revision, load] = useState(0);
  const [code, setCode] = useState('');
  const [busy, wait] = useState(false);
  const [error, setError] = useState('');
  const [text, show] = useState('');
  const path = '/api/admin/membership';
  useEffect(() => {
    let alive = true;
    void fetch(path, { cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(v => {
        if (alive) setData(v);
      })
      .catch(() => {
        if (alive) setError('Date indisponibile.');
      });
    return () => {
      alive = false;
    };
  }, [revision]);
  async function act(action: string, fields: Record<string, unknown> = {}, form?: HTMLFormElement) {
    wait(true);
    setError('');
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...fields }),
      });
      if (!res.ok) throw new Error();
      const v = await res.json();
      if (v.code) setCode(v.code);
      if (action === 'read') show(v.body);
      if (action === 'withdraw') show('');
      form?.reset();
      load(n => n + 1);
    } catch {
      setError('Verifică datele și reîncearcă.');
    } finally {
      wait(false);
    }
  }
  return (
    <section className="stripe-panel">
      <h2>Abonări și încasări</h2>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p>
            {data.stats.readers} conturi · {data.stats.paid} Paid · {data.stats.readers - data.stats.paid} Free
          </p>
          <p>
            Conversie la plata taxei · {data.stats.customers} din {data.stats.readers} (
            {((100 * data.stats.customers) / Math.max(data.stats.readers, 1)).toFixed(1)}%)
          </p>
          <small>Conturi existente cu plată nerambursată, fără accesul gratuit și simulări.</small>
          <details>
            <summary>Conversie în ultimele 30 de zile</summary>
            <p>
              Sesiuni cu poarta de comentarii afișată {data.funnel.comment_gate.last30} → clickuri pentru cont Free{' '}
              {data.funnel.signup_start.last30} → înscrieri {data.funnel.signup.last30}
            </p>
            <p>
              Clickuri pentru activarea Paid {data.funnel.paid_start.last30} → checkout-uri pornite{' '}
              {data.funnel.checkout_started.last30} → sesiuni plătite {data.funnel.payment_confirmed.last30}
            </p>
            <p>
              Conturi distincte cu plată Stripe inițială {data.funnel.paid_accounts.last30} · plăți duplicate{' '}
              {data.funnel.duplicate_payments.last30}
            </p>
            <p>
              Checkout-uri abandonate sau eșuate {data.funnel.checkout_abandoned.last30} · plăți rambursate, parțial sau
              integral {data.funnel.payment_refunded.last30}
            </p>
            <small>
              Acțiunile din conținut sunt numărate per sesiune; înscrierile și plățile sunt agregate separat, fără
              asociere prin email sau cont. Istoricul începe odată cu activarea măsurării.
            </small>
          </details>
          <p>
            Încasări brute {(data.sums.gross / 100).toFixed(2)} RON · Rambursări {data.sums.refunds / 100} RON · Sold
            înainte de comisioane {(data.sums.gross - data.sums.refunds) / 100} RON
          </p>
          {!!data.sums.alerts && (
            <p role="alert">{data.sums.alerts} plăți posibil duble. Verifică istoricul LIVE și Stripe.</p>
          )}
          <details>
            <summary>În așteptare ({data.pending.length})</summary>
            {data.pending.map(item => (
              <p key={item.email}>
                {item.email} · {item.state} · {new Date(item.created).toLocaleString('ro-RO')}
              </p>
            ))}
          </details>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              load(n => n + 1);
              refresh();
            }}
          >
            Actualizează datele
          </button>
          <details>
            <summary>Coduri promoționale</summary>
            <p>Reducere de 100%, o utilizare în 30 de zile. Copiază codul înainte de a închide pagina.</p>
            <button className="secondary-button" disabled={busy} onClick={() => void act('gift')}>
              Generează cod
            </button>
            {code && (
              <p role="status">
                <code>{code}</code>
              </p>
            )}
          </details>
          <details>
            <summary>Biblioteca exclusivă ({data.works.length})</summary>
            <p>Publică texte integrale pentru membrii Paid. Colecția publică rămâne separată.</p>
            {data.works.map(w => (
              <article key={w.id}>
                <button className="secondary-button" onClick={() => void act('read', { id: w.id })}>
                  {w.title} · {w.author}
                </button>{' '}
                <button
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('Ștergi textul din bibliotecă?')) void act('withdraw', { id: w.id });
                  }}
                >
                  Șterge
                </button>
              </article>
            ))}
            {text && <pre>{text}</pre>}
            <form
              className="editor-fields shop-admin-settings"
              method="post"
              onSubmit={e => {
                e.preventDefault();
                void act('publish', Object.fromEntries(new FormData(e.currentTarget)), e.currentTarget);
              }}
            >
              <label>
                Tip
                <select name="kind">
                  <option value="poem">Poem</option>
                  <option value="book">Carte integrală</option>
                </select>
              </label>
              <label>
                Titlu
                <input name="title" maxLength={200} required />
              </label>
              <label>
                Autor
                <input name="author" maxLength={160} required />
              </label>
              <label>
                Text integral
                <textarea name="body" maxLength={1500000} required />
              </label>
              <button className="primary-button" disabled={busy}>
                Publică în biblioteca Paid
              </button>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
