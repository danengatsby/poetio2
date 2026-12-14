'use client';
import { useEffect, useState } from 'react';
import { roleLabel, registrationFee, emailLimit } from '@/lib/reader';
import type { AccountSummary } from '@/db/reader-admin';
import ShopAdminFrame from '../shop-admin-frame';

const when = (value: number) =>
  new Date(value).toLocaleString('ro-RO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bucharest' });
type Results = { readers: AccountSummary[]; hasMore: boolean };
export default function ReaderAdmin({ email }: { email: string }) {
  const [query, setQuery] = useState({ q: '', offset: 0 });
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const res = await fetch('/api/admin/readers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(query),
          cache: 'no-store',
          signal: abort.signal,
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!abort.signal.aborted) setResults(data);
      } catch {
        if (!abort.signal.aborted) setError('Nu s-au putut încărca cititorii. Reîncearcă.');
      }
    })();
    return () => abort.abort();
  }, [query]);
  function load(q: string, offset = 0) {
    setResults(null);
    setError('');
    setStatus('');
    setConfirm(undefined);
    setQuery({ q, offset });
  }
  async function change(row: AccountSummary) {
    if (busy) return;
    const role = row.role === 'paid' ? 'free' : 'paid';
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const res = await fetch('/api/admin/readers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, role, paidAt: row.paidAt }),
      });
      if (!res.ok)
        throw new Error(res.status === 409 ? 'Contul s-a schimbat. Reîncarcă lista.' : 'Modificarea nu s-a salvat.');
      load(query.q, query.offset);
      setStatus(`Contul ${row.email} este acum ${roleLabel[role]}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verifică conexiunea.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ShopAdminFrame current="/admin/conturi" skip="Mergi la conturi">
      <div className="admin-heading">
        <div>
          <h1>Conturi</h1>
          <p>
            <strong>{roleLabel.admin}</strong> · {email}
          </p>
        </div>
      </div>
      <p>
        Cititorii încep cu un cont Free. În{' '}
        <a href="https://dashboard.stripe.com/payments" target="_blank" rel="noopener noreferrer">
          Stripe ↗
        </a>
        , verifică încasarea de {registrationFee} și referința cititorului din sesiunea de plată înainte de activarea
        Paid.
      </p>
      <form
        method="post"
        className="shop-admin-book-form"
        onSubmit={event => {
          event.preventDefault();
          load(String(new FormData(event.currentTarget).get('q') ?? '').trim());
        }}
      >
        <label>
          Caută după email sau referință
          <input name="q" maxLength={emailLimit} type="search" autoComplete="off" className="account-query" />
        </label>
        <button className="secondary-button" disabled={busy}>
          Caută
        </button>
      </form>
      <div className="shop-admin-feedback">
        <p role="status" className="success-text">
          {status}
        </p>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
      </div>
      {!results && !error && <p>Se încarcă…</p>}
      {results && (
        <>
          {!results.readers.length && <p>{query.q ? 'Niciun cont găsit.' : 'Niciun cititor înscris.'}</p>}
          <ul className="shop-admin-orders">
            {results.readers.map(row => (
              <li key={row.id} className="shop-admin-card">
                <div className="shop-admin-card-top">
                  <h2 dir="auto">{row.email}</h2>
                  <strong className="shop-admin-badge">{roleLabel[row.role]}</strong>
                </div>
                <p dir="auto">{[row.givenName, row.familyName].filter(Boolean).join(' ')}</p>
                <p className="shop-admin-meta">
                  Înscris la {when(row.createdAt)}
                  {row.paidAt !== null && ' · Paid din ' + when(row.paidAt)}
                </p>
                <p>
                  Referință Stripe · <code>{row.id}</code>
                </p>
                {confirm === row.id ? (
                  <>
                    <p>
                      {row.role === 'free'
                        ? `Ai verificat încasarea de ${registrationFee} pentru ${row.email}?`
                        : `Treci contul ${row.email} la Free? Această schimbare nu rambursează plata.`}
                    </p>
                    <div className="shop-admin-filters">
                      <button className="primary-button" disabled={busy} onClick={() => void change(row)}>
                        {row.role === 'free' ? 'Confirmă plata' : 'Confirmă schimbarea'}
                      </button>
                      <button className="secondary-button" disabled={busy} onClick={() => setConfirm(undefined)}>
                        Renunță
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="shop-admin-filters">
                    <button disabled={busy} className="secondary-button" onClick={() => setConfirm(row.id)}>
                      {row.role === 'free' ? 'Activează Paid' : 'Treci la Free'}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="shop-admin-filters">
            {query.offset > 0 && (
              <button className="secondary-button" disabled={busy} onClick={() => load(query.q, query.offset - 25)}>
                Înapoi
              </button>
            )}
            {results.hasMore && (
              <button className="secondary-button" disabled={busy} onClick={() => load(query.q, query.offset + 25)}>
                Următorii cititori
              </button>
            )}
          </div>
        </>
      )}
    </ShopAdminFrame>
  );
}
