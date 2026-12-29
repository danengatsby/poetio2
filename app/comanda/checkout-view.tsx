'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SiteLanguage } from '@/lib/poem-types';
import { clearOrderedCart, useCart, type CartItem } from '@/lib/cart';
import { CONFIRM_HOURS, checkoutIdentity, formatMoney, paymentLabel, type PaymentMethod } from '@/lib/shop';
import { pick, withSiteLanguage } from '@/lib/site-language';
import ShopFrame, { useShopLanguage } from '../shop-frame';
import { ShopLine, ShopTotals } from '../shop-lines';
import { useInBrowser, useQuote } from '../use-quote';

const FIELDS = ['name', 'phone', 'email', 'address', 'city', 'county', 'postal_code', 'note'] as const;
type Field = (typeof FIELDS)[number];

export default function CheckoutView({
  initialLanguage,
  direct,
}: {
  initialLanguage: SiteLanguage;
  direct: CartItem | null;
}) {
  const [language, changeLanguage] = useShopLanguage(initialLanguage);
  const cart = useCart();
  const directKey = JSON.stringify(direct);
  const items = useMemo(() => (directKey !== 'null' ? [JSON.parse(directKey) as CartItem] : cart), [directKey, cart]);
  const inBrowser = useInBrowser();
  const [quoteRevision, setQuoteRevision] = useState(0);
  const state = useQuote(items, quoteRevision);
  const [previousTotal, setPreviousTotal] = useState('');
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const receiptPending = useRef(false);
  const [values, setValues] = useState<Record<Field, string>>(
    () => Object.fromEntries(FIELDS.map(field => [field, ''])) as Record<Field, string>,
  );
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [accepted, setAccepted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  // The address the confirmation email went to, once the request is sent (db/shop.ts requestOrder).
  const [sentTo, setSentTo] = useState('');

  const [notice, setNotice] = useState('');
  const [reminded, setReminded] = useState(false);
  const expiredText = pick(
    language,
    'Linkul a expirat. Trimite o cerere nouă.',
    'Link expired. Submit a new request.',
    'Lien expiré. Envoyez une nouvelle demande.',
    'Link abgelaufen. Bitte erneut anfordern.',
    'Enlace caducado. Envía otra solicitud.',
    'Link scaduto. Invia una nuova richiesta.',
  );
  function resetAttempt() {
    attempt.current = null;
    try {
      sessionStorage.removeItem('poetio-checkout-attempt');
    } catch {}
    setSentTo('');
    setReminded(false);
    setNotice('');
    setAccepted(false);
  }

  async function manage(action: 'resend' | 'change') {
    if (!attempt.current || sending) return;
    const { key, signature } = attempt.current;
    setSending(true);
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, attempt_key: key, signature }),
      });
      const data = await response.json();
      if (data.order?.key) {
        window.location.reload();
        return;
      }
      if (response.status === 410) {
        resetAttempt();
        setError(expiredText);
        return;
      }
      if (response.status === 429) {
        setNotice(
          pick(
            language,
            'Retrimiterea este posibilă o singură dată, după două minute.',
            'You can resend once, after two minutes.',
            'Un seul renvoi après deux minutes.',
            'Einmaliges erneutes Senden nach zwei Minuten.',
            'Puedes reenviar una vez tras dos minutos.',
            'Puoi inviare di nuovo una volta dopo due minuti.',
          ),
        );
        return;
      }
      if (!response.ok) throw Error();
      if (action === 'change') {
        resetAttempt();
        setQuoteRevision(v => v + 1);
        return;
      }
      setReminded(true);
      setNotice(
        pick(
          language,
          'Am înregistrat retrimiterea. Termenul inițial rămâne valabil.',
          'Resend requested. The original deadline still applies.',
          'Renvoi demandé. Le délai initial reste inchangé.',
          'Erneuter Versand angefragt. Die Frist bleibt gleich.',
          'Reenvío solicitado. Se mantiene el plazo original.',
          'Nuovo invio richiesto. Resta la scadenza iniziale.',
        ),
      );
    } catch {
      setNotice(
        pick(
          language,
          'Reîncearcă.',
          'Please retry.',
          'Réessayez.',
          'Bitte erneut versuchen.',
          'Reintenta.',
          'Riprova.',
        ),
      );
    } finally {
      setSending(false);
    }
  }
  useEffect(() => {
    let pending;
    try {
      pending = JSON.parse(sessionStorage.getItem('poetio-checkout-attempt') || 'null');
    } catch {
      return;
    }
    if (!pending || pending.direct !== Boolean(direct) || pending.cart !== JSON.stringify(items) || !items.length)
      return;
    const controller = new AbortController();
    void fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'receipt', attempt_key: pending.key, signature: pending.signature }),
      signal: controller.signal,
    })
      .then(r => r.json())
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.order?.key) {
          sessionStorage.removeItem('poetio-checkout-attempt');
          if (!direct) clearOrderedCart(items);
          window.location.replace(withSiteLanguage(`/comanda/${data.order.id}?cheie=${data.order.key}`, language));
        } else if (data.expired) {
          resetAttempt();
          setError(expiredText);
        } else if (data.request?.id && typeof pending.email === 'string') {
          attempt.current = { key: pending.key, signature: pending.signature };
          setSentTo(pending.email);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [direct, items, language, expiredText]);

  const shop = state.status === 'ready' ? state.shop : null;
  const chosen = method || shop?.payment_methods[0] || '';
  const update = (field: Field) => (event: { target: { value: string } }) =>
    setValues(current => ({ ...current, [field]: event.target.value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || receiptPending.current || state.status !== 'ready' || !accepted) return;
    receiptPending.current = true;
    setError('');
    setSending(true);
    const form = new FormData(event.currentTarget);
    try {
      const payload = {
        ...values,
        payment_method: chosen,
        accept_terms: accepted,
        website: form.get('website') ?? '',
        items,
        language,
        offer_token: state.quote.token,
        direct: Boolean(direct),
      };
      const bytes = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(JSON.stringify(checkoutIdentity(payload))),
      );
      const signature = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
      if (attempt.current?.signature !== signature) {
        let key = crypto.randomUUID() as string;
        try {
          const old = JSON.parse(sessionStorage.getItem('poetio-checkout-attempt') || 'null');
          if (old?.signature === signature && typeof old.key === 'string') key = old.key;
          sessionStorage.setItem(
            'poetio-checkout-attempt',
            JSON.stringify({
              key,
              signature,
              direct: Boolean(direct),
              cart: JSON.stringify(items),
              email: values.email.trim(),
            }),
          );
        } catch {
          /* Memory still covers retries on this page. */
        }
        attempt.current = { key, signature };
      }
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, attempt_key: attempt.current.key }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 410) {
        resetAttempt();
        throw Error(expiredText);
      }
      if (response.status === 409) {
        setPreviousTotal(formatMoney(state.quote.total_cents, state.quote.currency, language));
        setMethod('');
        setAccepted(false);
        setQuoteRevision(value => value + 1);
      }
      if (!response.ok)
        throw new Error(
          response.status === 429 && !data.error
            ? pick(
                language,
                'Prea multe încercări. Așteaptă un minut și trimite din nou.',
                'Too many attempts. Wait a minute and try again.',
                'Trop de tentatives. Attendez une minute et réessayez.',
                'Zu viele Versuche. Warten Sie eine Minute und versuchen Sie es erneut.',
                'Demasiados intentos. Espera un minuto y vuelve a intentarlo.',
                'Troppi tentativi. Attendi un minuto e riprova.',
              )
            : data.error ||
                pick(
                  language,
                  'Comanda nu a putut fi trimisă.',
                  'The order could not be sent.',
                  'La commande n’a pas pu être envoyée.',
                  'Die Bestellung konnte nicht gesendet werden.',
                  'No se pudo enviar el pedido.',
                  'Non è stato possibile inviare l’ordine.',
                ),
        );
      if (data.request?.id) {
        // The order is placed from the link in the email; the cart stays until then.
        setSentTo(values.email.trim());
        receiptPending.current = false;
        setSending(false);
        return;
      }
      if (!data.order?.key || !data.order?.id)
        throw new Error(
          pick(
            language,
            'Confirmarea nu a sosit. Reîncearcă.',
            'Confirmation missing. Try again.',
            'Confirmation manquante. Réessayez.',
            'Bestätigung fehlt. Erneut versuchen.',
            'Falta la confirmación. Reintenta.',
            'Conferma mancante. Riprova.',
          ),
        );
      try {
        sessionStorage.removeItem('poetio-checkout-attempt');
      } catch {
        /* Storage is optional. */
      }
      if (!direct) clearOrderedCart(items);
      window.location.assign(withSiteLanguage(`/comanda/${data.order.id}?cheie=${data.order.key}`, language));
    } catch (failure) {
      setError((failure as Error).message);
      receiptPending.current = false;
      setSending(false);
    }
  }

  const field = (
    name: Field,
    label: string,
    options: { type?: string; autoComplete?: string; required?: boolean; wide?: boolean; hint?: string; max?: number },
  ) => (
    <label className={`shop-field${options.wide ? ' shop-field-wide' : ''}`}>
      <span>
        {label}
        {options.required === false &&
          ` (${pick(language, 'opțional', 'optional', 'facultatif', 'optional', 'opcional', 'facoltativo')})`}
      </span>
      <input
        name={name}
        type={options.type ?? 'text'}
        autoComplete={options.autoComplete}
        required={options.required !== false}
        maxLength={options.max}
        value={values[name]}
        onChange={update(name)}
      />
      {options.hint && <small>{options.hint}</small>}
    </label>
  );

  let content;
  if (!inBrowser)
    content = (
      <p>{pick(language, 'Se încarcă…', 'Loading…', 'Chargement…', 'Wird geladen…', 'Cargando…', 'Caricamento…')}</p>
    );
  else if (!items.length)
    content = (
      <div className="shop-empty shop-panel">
        <p>
          {pick(
            language,
            'Coșul tău este gol.',
            'Your cart is empty.',
            'Votre panier est vide.',
            'Ihr Warenkorb ist leer.',
            'Tu carrito está vacío.',
            'Il tuo carrello è vuoto.',
          )}
        </p>
        <a className="shop-button" href={withSiteLanguage('/carti', language)}>
          {pick(
            language,
            'Vezi cărțile',
            'Browse the books',
            'Voir les livres',
            'Bücher ansehen',
            'Ver los libros',
            'Sfoglia i libri',
          )}
        </a>
      </div>
    );
  else if (sentTo)
    content = (
      <section className="shop-panel shop-document" aria-labelledby="sent-title">
        <h2 id="sent-title">
          {pick(
            language,
            'Verifică emailul',
            'Check your email',
            'Consultez votre messagerie',
            'Bitte prüfen Sie Ihre E-Mails',
            'Revisa tu correo',
            'Controlla la tua email',
          )}
        </h2>
        <p role="status">
          {pick(
            language,
            `Am înregistrat cererea. Verifică mesajul de la Poetio la ${sentTo} și confirmă comanda în ${CONFIRM_HOURS} de ore de la cerere.`,
            `Request received. Check ${sentTo} for the link and confirm within ${CONFIRM_HOURS} hours of your request.`,
            `Demande reçue. Consultez ${sentTo} et confirmez dans les ${CONFIRM_HOURS} heures suivant la demande.`,
            `Anfrage erhalten. Prüfen Sie ${sentTo} und bestätigen Sie innerhalb von ${CONFIRM_HOURS} Stunden ab Anfrage.`,
            `Solicitud recibida. Revisa ${sentTo} y confirma en las ${CONFIRM_HOURS} horas siguientes a la solicitud.`,
            `Richiesta ricevuta. Controlla ${sentTo} e conferma entro ${CONFIRM_HOURS} ore dalla richiesta.`,
          )}
        </p>
        <p>
          {pick(
            language,
            'Până atunci comanda nu este trimisă și cărțile nu sunt rezervate. Dacă emailul nu sosește în câteva minute, verifică dosarul Spam.',
            'Until then the order is not sent and the books are not reserved. If the email does not arrive within a few minutes, check your spam folder.',
            'D’ici là, la commande n’est pas transmise et les livres ne sont pas réservés. Si l’e-mail n’arrive pas d’ici quelques minutes, vérifiez vos courriers indésirables.',
            'Bis dahin ist die Bestellung nicht abgeschickt und die Bücher sind nicht reserviert. Wenn die E-Mail nicht in wenigen Minuten ankommt, sehen Sie im Spam-Ordner nach.',
            'Hasta entonces el pedido no se envía y los libros no quedan reservados. Si el correo no llega en unos minutos, revisa la carpeta de spam.',
            'Fino ad allora l’ordine non viene inviato e i libri non sono riservati. Se l’email non arriva entro qualche minuto, controlla la cartella spam.',
          )}
        </p>
        <p>
          <button
            type="button"
            className="shop-button"
            disabled={sending || reminded}
            onClick={() => void manage('resend')}
          >
            {pick(
              language,
              'Retrimite emailul',
              'Resend email',
              'Renvoyer le message',
              'E-Mail erneut senden',
              'Reenviar correo',
              'Invia di nuovo',
            )}
          </button>
        </p>
        {notice && <p role="status">{notice}</p>}
        <p className="shop-note">
          {pick(
            language,
            'Modificarea datelor anulează linkul anterior.',
            'Changing your details cancels the previous link.',
            'Modifier les données annule le lien précédent.',
            'Bei Änderungen verfällt der bisherige Link.',
            'Modificar los datos cancela el enlace anterior.',
            'La modifica annulla il link precedente.',
          )}
        </p>
        <button type="button" className="shop-button" disabled={sending} onClick={() => void manage('change')}>
          {pick(
            language,
            'Modifică datele comenzii',
            'Change the order details',
            'Modifier la commande',
            'Bestelldaten ändern',
            'Cambiar los datos del pedido',
            'Modifica i dati dell’ordine',
          )}
        </button>
      </section>
    );
  else if (state.status === 'error')
    content = (
      <p className="shop-alert" role="alert">
        {state.message}
      </p>
    );
  else if (state.status === 'loading')
    content = (
      <p>
        {pick(
          language,
          'Se verifică prețurile…',
          'Checking prices…',
          'Vérification des prix…',
          'Preise werden geprüft…',
          'Comprobando precios…',
          'Verifica dei prezzi…',
        )}
      </p>
    );
  else if (!state.shop.ready)
    content = (
      <p className="shop-alert">
        {pick(
          language,
          'Comenzile online se deschid în curând.',
          'Online orders open soon.',
          'Les commandes en ligne ouvrent bientôt.',
          'Online-Bestellungen sind bald möglich.',
          'Los pedidos en línea abrirán pronto.',
          'Gli ordini online apriranno presto.',
        )}
      </p>
    );
  else {
    const { quote } = state;
    content = (
      <form className="shop-layout" onSubmit={event => void submit(event)}>
        <div className="shop-form">
          <fieldset>
            <legend>
              {pick(
                language,
                '1. Adresa de livrare',
                '1. Delivery address',
                '1. Adresse de livraison',
                '1. Lieferadresse',
                '1. Dirección de entrega',
                '1. Indirizzo di consegna',
              )}
            </legend>
            {field(
              'name',
              pick(
                language,
                'Nume și prenume',
                'Full name',
                'Nom et prénom',
                'Vor- und Nachname',
                'Nombre y apellidos',
                'Nome e cognome',
              ),
              {
                autoComplete: 'name',
                wide: true,
                max: 120,
              },
            )}
            {field('phone', pick(language, 'Telefon', 'Phone', 'Téléphone', 'Telefon', 'Teléfono', 'Telefono'), {
              type: 'tel',
              autoComplete: 'tel',
              max: 30,
              hint: pick(
                language,
                'Pentru curier.',
                'For the courier.',
                'Pour le livreur.',
                'Für den Kurier.',
                'Para el mensajero.',
                'Per il corriere.',
              ),
            })}
            {field('email', 'Email', {
              type: 'email',
              autoComplete: 'email',
              max: 200,
              hint: pick(
                language,
                'Aici îți trimitem linkul de confirmare a comenzii.',
                'We send the link to confirm your order here.',
                'Nous y envoyons le lien de confirmation de la commande.',
                'Hierher senden wir den Link zur Bestätigung der Bestellung.',
                'Aquí te enviamos el enlace para confirmar el pedido.',
                'Qui ti inviamo il link per confermare l’ordine.',
              ),
            })}
            {field(
              'address',
              pick(
                language,
                'Adresa (stradă, număr, bloc, scară, apartament)',
                'Street address',
                'Adresse',
                'Straße und Hausnummer',
                'Dirección',
                'Indirizzo',
              ),
              {
                autoComplete: 'street-address',
                wide: true,
                max: 300,
              },
            )}
            {field('city', pick(language, 'Localitatea', 'City', 'Localité', 'Ort', 'Localidad', 'Località'), {
              autoComplete: 'address-level2',
              max: 100,
            })}
            {field(
              'county',
              pick(
                language,
                'Județul / sectorul',
                'County',
                'Département (județ)',
                'Kreis (județ)',
                'Distrito (județ)',
                'Distretto (județ)',
              ),
              {
                autoComplete: 'address-level1',
                max: 100,
              },
            )}
            {field(
              'postal_code',
              pick(
                language,
                'Cod poștal',
                'Postal code',
                'Code postal',
                'Postleitzahl',
                'Código postal',
                'Codice postale',
              ),
              {
                autoComplete: 'postal-code',
                required: false,
                max: 12,
              },
            )}
            <label className="shop-field shop-field-wide">
              <span>
                {pick(
                  language,
                  'Observații pentru vânzător',
                  'Note for the seller',
                  'Note pour le vendeur',
                  'Hinweis für den Verkäufer',
                  'Nota para el vendedor',
                  'Nota per il venditore',
                )}{' '}
                ({pick(language, 'opțional', 'optional', 'facultatif', 'optional', 'opcional', 'facoltativo')})
              </span>
              <textarea name="note" maxLength={1000} value={values.note} onChange={update('note')} />
            </label>
            <label className="shop-trap" aria-hidden="true">
              Website
              <input name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          </fieldset>
          <fieldset>
            <legend>
              {pick(
                language,
                '2. Metoda de plată',
                '2. Payment method',
                '2. Mode de paiement',
                '2. Zahlungsart',
                '2. Forma de pago',
                '2. Metodo di pagamento',
              )}
            </legend>
            {state.shop.payment_methods.map(item => (
              <label key={item} className="shop-choice">
                <input
                  type="radio"
                  name="payment_method"
                  value={item}
                  checked={chosen === item}
                  onChange={() => setMethod(item)}
                />
                <span>
                  {paymentLabel(item, language)}
                  <small>
                    {item === 'cod'
                      ? pick(
                          language,
                          'Plătești curierului când primești coletul.',
                          'Pay the courier when the parcel arrives.',
                          'Vous payez le livreur à la réception du colis.',
                          'Sie zahlen bei Lieferung an den Kurier.',
                          'Pagas al mensajero cuando llega el paquete.',
                          'Paghi il corriere quando arriva il pacco.',
                        )
                      : pick(
                          language,
                          'Primești datele contului după plasarea comenzii; expediem după ce plata ajunge.',
                          'You get the account details after ordering; we ship once the payment arrives.',
                          'Vous recevez les coordonnées bancaires après la commande\u00a0; nous expédions dès réception du paiement.',
                          'Die Kontodaten erhalten Sie nach der Bestellung; wir versenden nach Zahlungseingang.',
                          'Recibes los datos de la cuenta tras el pedido; enviamos en cuanto llega el pago.',
                          'Ricevi i dati del conto dopo l’ordine; spediamo appena arriva il pagamento.',
                        )}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>
              {pick(
                language,
                '3. Verifică produsele',
                '3. Review items',
                '3. Vérifiez les articles',
                '3. Artikel prüfen',
                '3. Revisa los artículos',
                '3. Controlla gli articoli',
              )}
            </legend>
            <ul className="shop-lines shop-field-wide">
              {quote.lines.map(line => (
                <ShopLine key={`${line.book_id}:${line.cover}`} line={line} language={language} heading="h3" />
              ))}
            </ul>
            {!direct && (
              <a className="shop-field-wide" href={withSiteLanguage('/cos', language)}>
                {pick(
                  language,
                  'Modifică coșul',
                  'Change the cart',
                  'Modifier le panier',
                  'Warenkorb ändern',
                  'Cambiar el carrito',
                  'Modifica il carrello',
                )}
              </a>
            )}
          </fieldset>
        </div>
        <aside
          className="shop-panel shop-summary"
          aria-label={pick(
            language,
            'Sumarul comenzii',
            'Order summary',
            'Récapitulatif de la commande',
            'Bestellübersicht',
            'Resumen del pedido',
            'Riepilogo dell’ordine',
          )}
        >
          {previousTotal && (
            <p role="status">
              {pick(
                language,
                'Totalul afișat anterior',
                'Previously displayed total',
                'Total précédent',
                'Vorheriger Gesamtbetrag',
                'Total anterior',
                'Totale precedente',
              )}{' '}
              · {previousTotal}
            </p>
          )}
          <ShopTotals quote={quote} language={language} />
          <label className="shop-choice">
            <input type="checkbox" required checked={accepted} onChange={event => setAccepted(event.target.checked)} />
            <span>
              {pick(
                language,
                'Am citit și accept ',
                'I have read and accept the ',
                'J’ai lu et j’accepte les ',
                'Ich habe die ',
                'He leído y acepto los ',
                'Ho letto e accetto i ',
              )}
              <a href={withSiteLanguage('/termeni', language)} target="_blank" rel="noopener">
                {pick(
                  language,
                  'termenii și condițiile',
                  'terms and conditions',
                  'conditions générales de vente',
                  'Allgemeinen Geschäftsbedingungen',
                  'términos y condiciones',
                  'termini e condizioni',
                )}
              </a>
              {pick(
                language,
                ', inclusiv dreptul de retragere în 14 zile.',
                ', including the 14-day right of withdrawal.',
                ', y compris le droit de rétractation de 14\u00a0jours.',
                ' gelesen und akzeptiere sie, einschließlich des 14-tägigen Widerrufsrechts.',
                ', incluido el derecho de desistimiento de 14 días.',
                ', compreso il diritto di recesso di 14 giorni.',
              )}
            </span>
          </label>
          {error && (
            <p className="shop-alert" role="alert">
              {error}
            </p>
          )}
          <p className="shop-hint">
            {pick(
              language,
              `După trimitere, confirmă comanda prin email în ${CONFIRM_HOURS} de ore.`,
              `Confirm your order by email within ${CONFIRM_HOURS} hours.`,
              `Confirmez votre commande par e-mail sous ${CONFIRM_HOURS} heures.`,
              `Bestätige die Bestellung per E-Mail innerhalb von ${CONFIRM_HOURS} Stunden.`,
              `Confirma el pedido por correo en ${CONFIRM_HOURS} horas.`,
              `Conferma l’ordine via email entro ${CONFIRM_HOURS} ore.`,
            )}
          </p>
          <button type="submit" className="shop-button shop-button-orange" disabled={sending || !quote.ok}>
            {sending
              ? pick(language, 'Se trimite…', 'Sending…', 'Envoi…', 'Wird gesendet…', 'Enviando…', 'Invio in corso…')
              : pick(
                  language,
                  'Comandă cu obligație de plată',
                  'Order with obligation to pay',
                  'Commande avec obligation de paiement',
                  'Zahlungspflichtig bestellen',
                  'Pedido con obligación de pago',
                  'Ordine con obbligo di pagamento',
                )}
          </button>
          <p className="shop-note">
            {pick(
              language,
              'Comanda te obligă la plată. Datele tale sunt folosite doar pentru livrarea cărților (',
              'Placing the order means you agree to pay. Your details are used only to deliver the books (',
              'Passer la commande vous engage à payer. Vos données servent uniquement à livrer les livres (',
              'Mit der Bestellung verpflichten Sie sich zur Zahlung. Ihre Daten werden nur für die Lieferung der Bücher verwendet (',
              'Al hacer el pedido te comprometes a pagar. Tus datos solo se usan para entregar los libros (',
              'Effettuando l’ordine ti impegni a pagare. I tuoi dati sono usati solo per consegnare i libri (',
            )}
            <a href={withSiteLanguage('/confidentialitate', language)} target="_blank" rel="noopener">
              {pick(
                language,
                'confidențialitate',
                'privacy',
                'confidentialité',
                'Datenschutz',
                'privacidad',
                'privacy',
              )}
            </a>
            ).
          </p>
        </aside>
      </form>
    );
  }

  return (
    <ShopFrame
      language={language}
      onLanguageChange={changeLanguage}
      back={
        direct
          ? undefined
          : {
              href: withSiteLanguage('/cos', language),
              label: pick(
                language,
                'Înapoi la coș',
                'Back to the cart',
                'Retour au panier',
                'Zurück zum Warenkorb',
                'Volver al carrito',
                'Torna al carrello',
              ),
            }
      }
    >
      <h1 className="shop-title">
        {pick(language, 'Finalizează comanda', 'Checkout', 'Commande', 'Kasse', 'Finalizar pedido', 'Cassa')}
      </h1>
      {content}
    </ShopFrame>
  );
}
