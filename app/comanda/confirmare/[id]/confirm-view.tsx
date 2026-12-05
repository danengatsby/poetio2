'use client';
import { useEffect, useState } from 'react';
import type { OrderRequestView } from '@/db/shop';
import { clearOrderedCart } from '@/lib/cart';
import type { SiteLanguage } from '@/lib/poem-types';
import { paymentLabel } from '@/lib/shop';
import { pick, withSiteLanguage } from '@/lib/site-language';
import ShopFrame, { useShopLanguage } from '../../../shop-frame';
import { ShopLine, ShopTotals } from '../../../shop-lines';

const orderPath = (order: { id: string; key: string }) => `/comanda/${order.id}?cheie=${order.key}`;

export default function ConfirmView({
  initialLanguage,
  request,
  code,
}: {
  initialLanguage: SiteLanguage;
  request: OrderRequestView;
  code: string;
}) {
  const [language, changeLanguage] = useShopLanguage(initialLanguage);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ text: string; again: boolean } | null>(null);
  const { summary, customer } = request;
  const lines = summary.lines.map(line => ({ ...line, currency: summary.currency }));

  // Confirmed already, from this link or another tab: show the order itself.
  useEffect(() => {
    if (request.order) window.location.replace(withSiteLanguage(orderPath(request.order), language));
  }, [request.order, language]);

  async function confirm() {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm', request_id: request.id, code }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.order?.id && data.order?.key) {
        if (summary.from_cart)
          clearOrderedCart(summary.lines.map(({ book_id, cover, quantity }) => ({ book_id, cover, quantity })));
        try {
          sessionStorage.removeItem('poetio-checkout-attempt');
        } catch {
          /* Storage is optional. */
        }
        window.location.replace(withSiteLanguage(orderPath(data.order), language));
        return;
      }
      // The server explains in Romanian; other languages get the same explanation here.
      const own = language === 'ro' && typeof data.error === 'string' ? data.error : '';
      if (response.status === 410 || response.status === 404)
        setError({
          again: true,
          text:
            own ||
            pick(
              language,
              'Linkul de confirmare a expirat. Comanda nu a fost trimisă; o poți face din nou.',
              'The confirmation link has expired. The order was not sent; you can place it again.',
              'Le lien de confirmation a expiré. La commande n’a pas été transmise ; vous pouvez la refaire.',
              'Der Bestätigungslink ist abgelaufen. Die Bestellung wurde nicht abgeschickt; Sie können sie erneut aufgeben.',
              'El enlace de confirmación ha caducado. El pedido no se ha enviado; puedes hacerlo de nuevo.',
              'Il link di conferma è scaduto. L’ordine non è stato inviato; puoi effettuarlo di nuovo.',
            ),
        });
      else if (response.status === 409)
        setError({
          again: true,
          text:
            own ||
            pick(
              language,
              'Prețul sau stocul unei cărți s-a schimbat între timp. Comanda nu a fost trimisă; refă-o din coș.',
              'The price or stock of a book has changed in the meantime. The order was not sent; place it again from the cart.',
              'Le prix ou le stock d’un livre a changé entre-temps. La commande n’a pas été transmise ; refaites-la depuis le panier.',
              'Preis oder Bestand eines Buches haben sich inzwischen geändert. Die Bestellung wurde nicht abgeschickt; geben Sie sie über den Warenkorb erneut auf.',
              'El precio o las existencias de un libro han cambiado. El pedido no se ha enviado; vuelve a hacerlo desde el carrito.',
              'Il prezzo o la disponibilità di un libro sono cambiati. L’ordine non è stato inviato; rifallo dal carrello.',
            ),
        });
      else
        setError({
          again: false,
          text:
            own ||
            (response.status === 429
              ? pick(
                  language,
                  'Magazinul primește acum prea multe comenzi. Încearcă din nou mai târziu.',
                  'The shop is receiving too many orders right now. Please try again later.',
                  'La boutique reçoit trop de commandes en ce moment. Réessayez plus tard.',
                  'Der Shop erhält gerade zu viele Bestellungen. Bitte versuchen Sie es später erneut.',
                  'La tienda recibe demasiados pedidos ahora mismo. Inténtalo más tarde.',
                  'Il negozio riceve troppi ordini in questo momento. Riprova più tardi.',
                )
              : pick(
                  language,
                  'Comanda nu a putut fi confirmată. Reîncearcă.',
                  'The order could not be confirmed. Try again.',
                  'La commande n’a pas pu être confirmée. Réessayez.',
                  'Die Bestellung konnte nicht bestätigt werden. Bitte erneut versuchen.',
                  'No se pudo confirmar el pedido. Reintenta.',
                  'Non è stato possibile confermare l’ordine. Riprova.',
                )),
        });
    } catch {
      setError({
        again: false,
        text: pick(
          language,
          'Conexiunea s-a întrerupt. Reîncearcă.',
          'The connection was interrupted. Try again.',
          'La connexion a été interrompue. Réessayez.',
          'Die Verbindung wurde unterbrochen. Bitte erneut versuchen.',
          'Se ha interrumpido la conexión. Reintenta.',
          'La connessione si è interrotta. Riprova.',
        ),
      });
    }
    setSending(false);
  }

  const startAgain = (
    <a className="shop-button" href={withSiteLanguage('/cos', language)}>
      {pick(
        language,
        'Deschide coșul',
        'Open the cart',
        'Ouvrir le panier',
        'Warenkorb öffnen',
        'Abrir el carrito',
        'Apri il carrello',
      )}
    </a>
  );

  return (
    <ShopFrame language={language} onLanguageChange={changeLanguage}>
      <div className="shop-document">
        <h1 className="shop-title">
          {pick(
            language,
            'Confirmă comanda',
            'Confirm your order',
            'Confirmez votre commande',
            'Bestellung bestätigen',
            'Confirma tu pedido',
            'Conferma l’ordine',
          )}
        </h1>
        {request.order ? (
          <p role="status">
            {pick(language, 'Se încarcă…', 'Loading…', 'Chargement…', 'Wird geladen…', 'Cargando…', 'Caricamento…')}
          </p>
        ) : request.expired ? (
          <>
            <p className="shop-alert" role="alert">
              {pick(
                language,
                'Linkul de confirmare a expirat. Comanda nu a fost trimisă; o poți face din nou.',
                'The confirmation link has expired. The order was not sent; you can place it again.',
                'Le lien de confirmation a expiré. La commande n’a pas été transmise ; vous pouvez la refaire.',
                'Der Bestätigungslink ist abgelaufen. Die Bestellung wurde nicht abgeschickt; Sie können sie erneut aufgeben.',
                'El enlace de confirmación ha caducado. El pedido no se ha enviado; puedes hacerlo de nuevo.',
                'Il link di conferma è scaduto. L’ordine non è stato inviato; puoi effettuarlo di nuovo.',
              )}
            </p>
            <p>{startAgain}</p>
          </>
        ) : (
          <>
            <p>
              {pick(
                language,
                'Verifică datele de mai jos și apasă „Confirmă comanda”. Abia atunci comanda ajunge la vânzător și cărțile sunt rezervate pentru tine.',
                'Check the details below and press “Confirm order”. Only then does the order reach the seller and the books are reserved for you.',
                'Vérifiez les informations ci-dessous et cliquez sur « Confirmer la commande ». C’est seulement alors que la commande parvient au vendeur et que les livres vous sont réservés.',
                'Prüfen Sie die Angaben unten und klicken Sie auf „Bestellung bestätigen“. Erst dann erreicht die Bestellung den Verkäufer und die Bücher werden für Sie reserviert.',
                'Revisa los datos de abajo y pulsa «Confirmar el pedido». Solo entonces el pedido llega al vendedor y los libros quedan reservados para ti.',
                'Controlla i dati qui sotto e premi «Conferma l’ordine». Solo allora l’ordine arriva al venditore e i libri vengono riservati per te.',
              )}
            </p>
            <h2>{pick(language, 'Produse', 'Items', 'Articles', 'Artikel', 'Artículos', 'Articoli')}</h2>
            <ul className="shop-lines">
              {lines.map(line => (
                <ShopLine key={`${line.book_id}:${line.cover}`} line={line} language={language} heading="h3" />
              ))}
            </ul>
            <div className="shop-summary shop-panel">
              <ShopTotals quote={{ ...summary, lines }} language={language} />
            </div>
            <dl className="shop-details">
              <dt>{pick(language, 'Plată', 'Payment', 'Paiement', 'Zahlung', 'Pago', 'Pagamento')}</dt>
              <dd>{paymentLabel(summary.payment_method, language)}</dd>
            </dl>
            <h2>
              {pick(language, 'Livrare la', 'Delivery to', 'Livraison à', 'Lieferung an', 'Entrega en', 'Consegna a')}
            </h2>
            <p>
              {customer.name}
              <br />
              {customer.address}
              <br />
              {[customer.city, customer.county, customer.postal_code].filter(Boolean).join(', ')}
              <br />
              {customer.phone} · {customer.email}
            </p>
            {customer.note && (
              <p>
                {pick(language, 'Observații', 'Note', 'Note', 'Hinweis', 'Nota', 'Nota')}: {customer.note}
              </p>
            )}
            {error && (
              <>
                <p className="shop-alert" role="alert">
                  {error.text}
                </p>
                {error.again && <p>{startAgain}</p>}
              </>
            )}
            {!error?.again && (
              <p>
                <button
                  type="button"
                  className="shop-button shop-button-orange"
                  disabled={sending}
                  onClick={() => void confirm()}
                >
                  {sending
                    ? pick(
                        language,
                        'Se trimite…',
                        'Sending…',
                        'Envoi…',
                        'Wird gesendet…',
                        'Enviando…',
                        'Invio in corso…',
                      )
                    : pick(
                        language,
                        'Confirmă comanda',
                        'Confirm order',
                        'Confirmer la commande',
                        'Bestellung bestätigen',
                        'Confirmar el pedido',
                        'Conferma l’ordine',
                      )}
                </button>
              </p>
            )}
            <p className="shop-note">
              {pick(
                language,
                'Confirmarea trimite comanda cu obligație de plată, în condițiile pe care le-ai acceptat la comandă. Dacă nu ai cerut tu această comandă, închide pagina: nu se trimite nimic.',
                'Confirming sends the order with an obligation to pay, on the terms you accepted when ordering. If you did not ask for this order, close the page: nothing is sent.',
                'La confirmation transmet la commande avec obligation de paiement, aux conditions acceptées lors de la commande. Si vous n’avez pas demandé cette commande, fermez la page : rien n’est transmis.',
                'Mit der Bestätigung wird die Bestellung zahlungspflichtig abgeschickt, zu den Bedingungen, die Sie bei der Bestellung akzeptiert haben. Wenn Sie diese Bestellung nicht angefordert haben, schließen Sie die Seite: Es wird nichts abgeschickt.',
                'Al confirmar, el pedido se envía con obligación de pago, en las condiciones que aceptaste al hacerlo. Si no has pedido tú este pedido, cierra la página: no se envía nada.',
                'La conferma invia l’ordine con obbligo di pagamento, alle condizioni accettate al momento dell’ordine. Se non hai richiesto tu questo ordine, chiudi la pagina: non viene inviato nulla.',
              )}
            </p>
          </>
        )}
      </div>
    </ShopFrame>
  );
}
