'use client';
import { useEffect, useState } from 'react';
import type { StripeAdmin } from '@/db/stripe';

type Mode = StripeAdmin['mode'];
export default function StripePanel() {
  const [mode, setMode] = useState<Mode>('live');
  const [offset, setOffset] = useState(0);
  const [revision, reload] = useState(0);
  const [data, setData] = useState<StripeAdmin>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const test = mode === 'test';
  const view = data?.mode === mode ? data : undefined;
  const trial = view?.trial;
  const waiting = trial?.paidAt === null && view?.active;
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const res = await fetch(`/api/admin/stripe?mode=${mode}&offset=${offset}`, {
          cache: 'no-store',
          signal: abort.signal,
        });
        if (!res.ok) throw new Error();
        const info = await res.json();
        if (!abort.signal.aborted) setData(info);
      } catch {
        if (!abort.signal.aborted) setError('Nu s-au putut încărca plățile. Reîncearcă.');
      }
    }
    void load();
    const timer = waiting
      ? window.setInterval(() => {
          if (!document.hidden) void load();
        }, 5000)
      : undefined;
    window.addEventListener('focus', load);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, [mode, offset, revision, waiting]);
  async function submit(action: string, fields: Record<string, unknown> = {}) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/stripe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, mode, ...fields }),
      });
      if (!res.ok) {
        setError((await res.json()).error);
        return;
      }
      setOffset(0);
      reload(n => n + 1);
      setNotice(
        action === 'verify'
          ? 'Citirea sesiunilor Stripe a reușit la ' +
              new Date().toLocaleString('ro-RO') +
              '. Livrarea webhook se verifică separat în Stripe.'
          : action === 'simulate'
            ? 'Simulare reușită. Nu s-au încasat bani și nu s-a trimis email.'
            : action === 'start'
              ? 'Contul de probă este gata.'
              : action === 'disable'
                ? 'Confirmarea automată este oprită.'
                : 'Setări salvate. Verifică livrarea evenimentului în Stripe.',
      );
    } catch {
      setError('Verifică conexiunea și reîncearcă.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="stripe-panel" id="stripe" aria-label="Plăți Stripe">
      <div className="shop-admin-card-top">
        <h2>Plăți Stripe</h2>
        <div className="shop-admin-filters">
          {(['test', 'live'] as const).map(item => (
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              key={item}
              aria-pressed={mode === item}
              onClick={() => {
                setMode(item);
                setOffset(0);
                setError('');
                setNotice('');
              }}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <div role="status">{notice}</div>
      {view && (
        <div key={mode}>
          <p>
            <strong>{test ? 'TEST · Conturi de probă' : 'LIVE · Plăți reale'}</strong> ·{' '}
            {view.active ? 'Webhook activ' : test ? 'Stripe neconectat' : 'Activare manuală'}
          </p>
          {!test && view.active && (
            <p>
              <strong>
                {view.checkoutMode === 'direct'
                  ? 'Sesiuni individuale'
                  : view.checkoutMode === 'link'
                    ? 'Payment Link'
                    : 'Plată oprită. Verifică cheia pentru sesiuni.'}
              </strong>
              {' · '}
              {!view.canVerify
                ? 'Citirea nu este disponibilă. Anularea unui link rămâne blocată până la verificare.'
                : view.verification
                  ? 'Cheie de verificare salvată.'
                  : view.direct
                    ? 'Verificarea folosește cheia pentru sesiunile individuale.'
                    : 'Confirmarea depinde de webhook. Adaugă cheia de citire pentru verificarea directă în Stripe.'}
            </p>
          )}
          {!test && view.canVerify && (
            <button type="button" className="secondary-button" disabled={busy} onClick={() => void submit('verify')}>
              Verifică citirea sesiunilor LIVE
            </button>
          )}
          {test && (
            <div className="stripe-trial">
              <p>
                Testezi aici, separat de site-ul public. Cititorii continuă să vadă plata reală. Nu trimitem emailuri de
                test.
              </p>
              {trial && (
                <p aria-live="polite">
                  Cont de probă #{trial.seq} · <strong>{trial.paidAt ? 'Paid' : 'Free'}</strong>
                </p>
              )}
              <div className="shop-admin-filters">
                {trial && trial.paidAt === null && (
                  <>
                    <button
                      type="button"
                      className="primary-button"
                      disabled={busy}
                      onClick={() => void submit('simulate', { reference: trial.reference })}
                    >
                      Simulează local 50 RON
                    </button>
                    {view.active && (
                      <a
                        className="secondary-button"
                        href={view.url + '?client_reference_id=' + trial.reference}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Plătește în Stripe TEST ↗
                      </a>
                    )}
                  </>
                )}
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void submit('start')}>
                  Începe un test nou
                </button>
              </div>
              {trial?.paidAt && (
                <details>
                  <summary>Previzualizare email de confirmare</summary>
                  <p>Poetio · Plata de 50 RON a fost confirmată</p>
                  <p>
                    Am primit plata de 50 RON pentru contul tău Poetio. Îți poți verifica accesul la
                    https://poetio.cloud/cont
                  </p>
                </details>
              )}
            </div>
          )}
          {view.changed && <p role="alert">Linkul LIVE s-a schimbat. Verifică ID-ul înainte de reactivare.</p>}
          <details>
            <summary>Configurează Stripe {mode.toUpperCase()}</summary>
            <p>
              În{' '}
              <a href="https://dashboard.stripe.com/webhooks" target="_blank" rel="noopener noreferrer">
                Stripe Workbench ↗
              </a>{' '}
              alege mediul {mode.toUpperCase()} și creează o destinație webhook pentru evenimentele de mai jos.
              Folosește o plată unică de 50 RON, fără modificarea cantității.
            </p>
            <code>checkout.session.completed</code>
            <br />
            <code>checkout.session.async_payment_succeeded</code>
            <br />
            <code>checkout.session.expired</code>
            <br />
            <code>checkout.session.async_payment_failed</code>
            <br />
            <code>charge.refunded</code>
            <br />
            <code>refund.created</code>
            <br />
            <code>refund.updated</code>
            <br />
            <code>refund.failed</code>
            <form
              method="post"
              className="editor-fields shop-admin-settings"
              autoComplete="off"
              onSubmit={event => {
                event.preventDefault();
                const form = event.currentTarget;
                const fields = Object.fromEntries(new FormData(form));
                (form.elements.namedItem('secret') as HTMLInputElement).value = '';
                for (const field of ['apiKey', 'verificationKey']) {
                  const input = form.elements.namedItem(field) as HTMLInputElement | null;
                  if (input) input.value = '';
                }
                void submit('enable', {
                  ...fields,
                  removeKey: fields.removeKey === 'on',
                  removeVerificationKey: fields.removeVerificationKey === 'on',
                });
              }}
            >
              <label>
                Adresă webhook
                <input
                  readOnly
                  value={'https://poetio.cloud/api/stripe/webhook/' + mode}
                  onFocus={e => e.target.select()}
                />
              </label>
              {test ? (
                <label>
                  Link de plată TEST
                  <input
                    name="url"
                    type="url"
                    required
                    defaultValue={view.url}
                    placeholder="https://buy.stripe.com/test_…"
                  />
                </label>
              ) : (
                <label>
                  Link LIVE din <a href="/admin/magazin#inscriere">setările magazinului</a>
                  <input name="url" readOnly value={view.url} />
                </label>
              )}
              <label>
                ID Payment Link
                <input key={view.linkId} name="linkId" required defaultValue={view.linkId} placeholder="plink_…" />
              </label>
              <label>
                Secret de semnare {view.configured ? '· Lasă gol pentru a-l păstra' : ''}
                <input
                  name="secret"
                  type="password"
                  autoComplete="new-password"
                  required={!view.configured}
                  placeholder="whsec_…"
                />
              </label>
              {!test && (
                <>
                  <label>
                    Verificarea plăților întârziate · cheie LIVE pentru citire
                    <input type="password" autoComplete="new-password" name="verificationKey" placeholder="rk_live_…" />
                  </label>
                  <small>
                    Pentru a păstra Payment Link, folosește o cheie restricționată cu acces de citire la Checkout
                    Sessions. Această cheie se folosește doar la verificare. Lasă câmpul gol pentru a păstra cheia
                    salvată.
                  </small>
                  {view.verification && (
                    <label className="shop-admin-check">
                      <input type="checkbox" name="removeVerificationKey" />
                      Elimină cheia de verificare
                    </label>
                  )}
                  <label>
                    Cheie restricționată LIVE pentru crearea Checkout Sessions și rambursări (opțional)
                    <input type="password" autoComplete="new-password" name="apiKey" placeholder="rk_live_…" />
                  </label>
                  <small>
                    Cu această cheie Poetio creează sesiuni individuale pentru 50 RON. Fără cheie, linkul public poate
                    fi reutilizat în afara site-ului.
                  </small>
                  {view.direct && (
                    <label className="shop-admin-check">
                      <input type="checkbox" name="removeKey" />
                      Renunță la sesiunile individuale
                    </label>
                  )}
                </>
              )}
              <div className="shop-admin-filters">
                <button type="submit" className="primary-button" disabled={busy || (!test && !view.url)}>
                  Salvează și activează {mode.toUpperCase()}
                </button>
                {view.active && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => void submit('disable')}
                  >
                    Oprește webhook-ul
                  </button>
                )}
              </div>
            </form>
          </details>
          <details open={test}>
            <summary>Istoricul plăților confirmate · {mode.toUpperCase()}</summary>
            {!view.rows.length && <p>Nu există plăți confirmate în acest mod.</p>}
            {view.rows.map(row => (
              <article key={row.seq}>
                <strong>{row.email || (row.trial ? 'Cont de probă #' + row.trial : 'Cont șters')}</strong> ·{' '}
                {row.amount / 100} {row.currency.toUpperCase()} ·{' '}
                {row.source === 'manual'
                  ? 'Confirmare manuală'
                  : row.source === 'grant'
                    ? 'Acces gratuit'
                    : row.source === 'promo'
                      ? 'Cod promoțional'
                      : row.mode === 'simulation'
                        ? 'Simulare locală'
                        : 'Stripe ' + row.mode.toUpperCase()}
                <br />
                <small>
                  {new Date(row.confirmedAt).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' })} ·{' '}
                  {row.refunded === row.amount && row.amount
                    ? 'Rambursată'
                    : row.duplicate
                      ? 'Posibilă plată dublă'
                      : 'Confirmată'}
                </small>
                {(row.refundStatus === 'failed' || row.refundStatus === 'canceled') && row.refunded < row.amount && (
                  <p>Rambursarea a eșuat sau a fost anulată. Verifică plata în Stripe.</p>
                )}
                {row.refunded > 0 && <p>Rambursat · {row.refunded / 100} RON</p>}
                {row.refundStatus === 'pending' || row.refundStatus === 'requires_action' ? (
                  <p role="status">
                    {row.refundStatus === 'pending'
                      ? 'Rambursare în procesare.'
                      : 'Rambursarea necesită o acțiune în Stripe.'}{' '}
                    Accesul rămâne neschimbat.
                  </p>
                ) : (
                  !test &&
                  view.direct &&
                  !row.duplicate &&
                  row.amount > row.refunded && (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy}
                      onClick={async () => {
                        const intent = row.intent || window.prompt('Introdu PaymentIntent (pi_…) din Stripe.');
                        if (
                          !intent ||
                          !/^pi_[a-zA-Z0-9]{1,200}$/.test(intent) ||
                          !window.confirm(
                            'Stripe va rambursa suma rămasă și va actualiza accesul după confirmare. Continui?',
                          )
                        )
                          return;
                        setBusy(true);
                        setError('');
                        try {
                          const r = await fetch('/api/admin/membership', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'refund', seq: row.seq, intent }),
                          });
                          const result = await r.json();
                          if (!r.ok) setError(result.error || 'Verifică rambursarea în Stripe.');
                          if (r.ok && result.status === 'succeeded') location.reload();
                          else reload(n => n + 1);
                        } catch {
                          setError('Nu s-a salvat rambursarea.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Procesează rambursarea prin Stripe
                    </button>
                  )
                )}
                {row.mode !== 'simulation' && row.amount > 0 && (
                  <div>
                    <code>{row.session}</code>
                    {row.intent && (
                      <p>
                        <code>{row.intent}</code>
                      </p>
                    )}
                  </div>
                )}
              </article>
            ))}
            <div className="shop-admin-filters">
              {offset > 0 && (
                <button className="secondary-button" onClick={() => setOffset(offset - 20)}>
                  Mai noi
                </button>
              )}
              <button className="secondary-button" onClick={() => reload(n => n + 1)}>
                Actualizează istoricul
              </button>
              {view.more && (
                <button className="secondary-button" onClick={() => setOffset(offset + 20)}>
                  Mai vechi
                </button>
              )}
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
