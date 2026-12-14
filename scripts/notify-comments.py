#!/usr/bin/env python3
"""Send comment moderation notices, shop order confirmations and order confirmation requests via SMTP."""
import argparse
import hmac
from contextlib import closing
import datetime as dt
from email.headerregistry import Address
from email.errors import MessageError
from email.message import EmailMessage
import fcntl
import json
import os
from pathlib import Path
import smtplib
import sqlite3
import ssl
import sys
import tempfile
import time
from zoneinfo import ZoneInfo

# Comment table, parent table and foreign key; identifiers come only from here.
SOURCES = (
    ("poem", "poem_comments", "poems", "poem_id"),
    ("video", "video_comments", "videos", "video_id"),
    ("book", "book_comments", "books", "book_id"),
    ("about", "about_comments", None, None),
)
LABELS = {"poem": "Poem", "video": "Video", "book": "Carte", "about": "Pagina autorului"}
EXCERPT = 600
LIMIT = 50


def settings(env):
    """SMTP settings from the environment, or None while the notice is not configured."""
    host, recipient = env.get("POETIO_SMTP_HOST", "").strip(), env.get("POETIO_NOTIFY_TO", "").strip()
    if not host or not recipient:
        return None
    port = int(env.get("POETIO_SMTP_PORT", "587"))
    user = env.get("POETIO_SMTP_USER", "").strip()
    mode = env.get("POETIO_SMTP_TLS", "ssl" if port == 465 else "starttls").strip().lower()
    if mode not in ("ssl", "starttls"):
        raise ValueError("POETIO_SMTP_TLS must be ssl or starttls")
    return {
        "host": host, "port": port, "user": user, "password": env.get("POETIO_SMTP_PASSWORD", ""), "mode": mode,
        "sender": env.get("POETIO_NOTIFY_FROM", "").strip() or user or recipient, "recipient": recipient,
        "site": env.get("POETIO_SITE_URL", "https://poetio.cloud").rstrip("/"),
    }


def pending(database, after):
    """Comments still awaiting moderation that arrived after the last notice."""
    rows = []
    with closing(sqlite3.connect(Path(database).resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        for kind, table, parent, key in SOURCES:
            query = (f"SELECT c.id, c.name, c.content, c.created_at, p.title AS title FROM {table} c JOIN {parent} p ON p.id = c.{key}"
                     if parent else f"SELECT c.id, c.name, c.content, c.created_at, NULL AS title FROM {table} c")
            for row in db.execute(query + " WHERE c.status = 'pending' AND c.created_at > ? ORDER BY c.created_at, c.id", (after,)):
                rows.append({"kind": kind, **dict(row)})
    return sorted(rows, key=lambda row: (row["created_at"], row["id"]))


def mailbox(value, whose):
    """Exactly one mailbox, so a list of addresses cannot redirect a message."""
    address = Address(addr_spec=value)
    if not address.username or not address.domain:
        raise ValueError(f"Missing {whose} mailbox")
    return address


def order_recipient(source, env, has_shop):
    """Who hears about new orders: POETIO_ORDER_TO, else the shop's contact email, else POETIO_NOTIFY_TO."""
    chosen = env.get("POETIO_ORDER_TO", "").strip()
    if not chosen and has_shop:
        row = source.execute("SELECT value FROM shop_settings WHERE key = 'contact_email'").fetchone()
        chosen = row[0].strip() if row else ""
    return chosen or env.get("POETIO_NOTIFY_TO", "").strip()


SELLER_KEYS = ("seller_name", "seller_address", "contact_email", "contact_phone")


def seller_details(source, has_shop):
    """The seller's name, address and contacts from /admin/magazin, each on one line."""
    if not has_shop:
        return {}
    rows = source.execute(f"SELECT key, value FROM shop_settings WHERE key IN ({', '.join('?' * len(SELLER_KEYS))})", SELLER_KEYS)
    return {row[0]: ", ".join(" ".join(line.split()) for line in row[1].splitlines() if line.strip()) for row in rows}


BUYER_COPY = {
    'ro': {
        'subject': 'Am primit comanda nr.',
        'greeting': 'Bună, {name}! Îți mulțumim pentru comandă.',
        'order': 'Comanda nr.',
        'cover': 'coperta',
        'total': 'Total cu livrare',
        'payment': 'Plată',
        'cod': 'ramburs',
        'transfer': 'transfer bancar',
        'link': 'Detaliile comenzii tale',
        'seller': 'Vânzător',
        'contact': 'Contact',
        'terms': 'Poți renunța la cumpărare în 14 zile de la primirea cărților, fără să explici motivul. Cărțile au garanția legală de conformitate de 2 ani. Termenii, formularul de retragere și garanția',
    },
    'en-US': {
        'subject': 'We received order',
        'greeting': 'Thank you for your order, {name}.',
        'order': 'Order',
        'cover': 'cover',
        'total': 'Total including shipping',
        'payment': 'Payment',
        'cod': 'cash on delivery',
        'transfer': 'bank transfer',
        'link': 'View your order',
        'seller': 'Seller',
        'contact': 'Contact',
        'terms': 'You can withdraw within 14 days of receiving the books without giving a reason. The books carry a two-year legal guarantee of conformity. Terms, withdrawal form and guarantee',
    },
    'fr': {
        'subject': 'Nous avons reçu la commande',
        'greeting': 'Merci pour votre commande, {name}.',
        'order': 'Commande',
        'cover': 'couverture',
        'total': 'Total avec livraison',
        'payment': 'Paiement',
        'cod': 'à la livraison',
        'transfer': 'virement bancaire',
        'link': 'Votre commande',
        'seller': 'Vendeur',
        'contact': 'Contact',
        'terms': 'Vous pouvez vous rétracter sans motif dans les 14 jours suivant la réception des livres. Les livres bénéficient de la garantie légale de conformité de deux ans. Conditions, formulaire de rétractation et garantie',
    },
    'de': {
        'subject': 'Wir haben Ihre Bestellung erhalten',
        'greeting': 'Vielen Dank für Ihre Bestellung, {name}.',
        'order': 'Bestellung',
        'cover': 'Umschlag',
        'total': 'Gesamtbetrag einschließlich Versand',
        'payment': 'Zahlung',
        'cod': 'Nachnahme',
        'transfer': 'Überweisung',
        'link': 'Ihre Bestellung',
        'seller': 'Verkäufer',
        'contact': 'Kontakt',
        'terms': 'Sie können den Kauf innerhalb von 14 Tagen nach Erhalt der Bücher ohne Angabe von Gründen widerrufen. Für die Bücher gilt die zweijährige gesetzliche Gewährleistung. Bedingungen, Widerrufsformular und Gewährleistung',
    },
    'es': {
        'subject': 'Hemos recibido el pedido',
        'greeting': 'Gracias por tu pedido, {name}.',
        'order': 'Pedido',
        'cover': 'cubierta',
        'total': 'Total con envío',
        'payment': 'Pago',
        'cod': 'contra reembolso',
        'transfer': 'transferencia bancaria',
        'link': 'Ver tu pedido',
        'seller': 'Vendedor',
        'contact': 'Contacto',
        'terms': 'Puedes desistir sin indicar el motivo en los 14 días siguientes a la recepción de los libros. Los libros tienen una garantía legal de conformidad de dos años. Condiciones, formulario de desistimiento y garantía',
    },
    'it': {
        'subject': 'Abbiamo ricevuto il tuo ordine',
        'greeting': 'Grazie per il tuo ordine, {name}.',
        'order': 'Ordine',
        'cover': 'copertina',
        'total': 'Totale con spedizione',
        'payment': 'Pagamento',
        'cod': 'contrassegno',
        'transfer': 'bonifico bancario',
        'link': 'Dettagli del tuo ordine',
        'seller': 'Venditore',
        'contact': 'Contatti',
        'terms': 'Puoi recedere senza indicare il motivo entro 14 giorni dal ricevimento dei libri. I libri hanno una garanzia legale di conformità di due anni. Condizioni, modulo di recesso e garanzia',
    },
}


# The email that turns a checkout into an order (db/shop.ts requestOrder). It goes to an address
# nobody has proven yet, so it carries nothing the visitor typed: only the shop's own book titles,
# the total and the link. Kept in step with CONFIRM_HOURS in lib/shop.ts.
CONFIRM_HOURS = 24
CONFIRM_COPY = {
    'ro': {
        'subject': 'Confirmă comanda de cărți',
        'intro': 'Cineva, probabil tu, a cerut pe poetio.cloud o comandă de cărți cu această adresă de email.',
        'books': 'Cărțile',
        'cover': 'coperta',
        'total': 'Total cu livrare',
        'ignore': 'Dacă nu ai cerut tu această comandă, ignoră mesajul: nu se trimite nimic și nu mai primești alte emailuri despre ea.',
    },
    'en-US': {
        'subject': 'Confirm your book order',
        'intro': 'Someone, probably you, asked for a book order on poetio.cloud with this email address.',
        'books': 'Books',
        'cover': 'cover',
        'total': 'Total including shipping',
        'ignore': 'If you did not ask for this order, ignore this message: nothing is sent and you will get no more emails about it.',
    },
    'fr': {
        'subject': 'Confirmez votre commande de livres',
        'intro': 'Quelqu’un, sans doute vous, a demandé une commande de livres sur poetio.cloud avec cette adresse e-mail.',
        'books': 'Livres',
        'cover': 'couverture',
        'total': 'Total avec livraison',
        'ignore': 'Si vous n’avez pas demandé cette commande, ignorez ce message : rien n’est transmis et vous ne recevrez plus d’e-mail à ce sujet.',
    },
    'de': {
        'subject': 'Bitte bestätigen Sie Ihre Buchbestellung',
        'intro': 'Jemand, vermutlich Sie, hat auf poetio.cloud mit dieser E-Mail-Adresse eine Buchbestellung angefordert.',
        'books': 'Bücher',
        'cover': 'Umschlag',
        'total': 'Gesamtbetrag einschließlich Versand',
        'ignore': 'Wenn Sie diese Bestellung nicht angefordert haben, ignorieren Sie diese Nachricht: Es wird nichts abgeschickt, und Sie erhalten dazu keine weiteren E-Mails.',
    },
    'es': {
        'subject': 'Confirma tu pedido de libros',
        'intro': 'Alguien, probablemente tú, ha solicitado un pedido de libros en poetio.cloud con esta dirección de correo.',
        'books': 'Libros',
        'cover': 'cubierta',
        'total': 'Total con envío',
        'ignore': 'Si no has solicitado este pedido, ignora este mensaje: no se envía nada y no recibirás más correos sobre él.',
    },
    'it': {
        'subject': 'Conferma il tuo ordine di libri',
        'intro': 'Qualcuno, probabilmente tu, ha richiesto su poetio.cloud un ordine di libri con questo indirizzo email.',
        'books': 'Libri',
        'cover': 'copertina',
        'total': 'Totale con spedizione',
        'ignore': 'Se non hai richiesto tu questo ordine, ignora questo messaggio: non viene inviato nulla e non riceverai altre email al riguardo.',
    },
}


def money(cents, currency, language):
    separator = '.' if language == 'en-US' else ','
    return f"{cents // 100}{separator}{cents % 100:02d} {currency}"


def compose_confirm(request, config):
    """The confirmation request for an unconfirmed order: books, total and link, nothing typed by the visitor."""
    language = request["language"] if request["language"] in CONFIRM_COPY else 'ro'
    copy = CONFIRM_COPY[language]
    summary = json.loads(request["summary"])
    books = "\n".join(f"  {line['quantity']} × {' '.join(str(line['title']).split())} ({copy['cover']} {line['cover']})"
                      for line in summary["lines"])
    message = EmailMessage()
    message["From"] = config["sender"]
    # Reject address lists, so a request cannot reach a second mailbox.
    message["To"] = mailbox(request["email"], "customer")
    message["Subject"] = f"Poetio: {copy['subject']}"
    suffix = "-reminder" if "resend_at" in request.keys() and request["resend_at"] else ""
    message["Message-ID"] = f"<order-request-{request['id']}{suffix}@poetio.cloud>"
    link = f"{config['site']}/comanda/confirmare/{request['id']}?cod={request['confirm_key']}&lang={language}"
    expires = dt.datetime.fromtimestamp(request["created_at"] / 1000 + CONFIRM_HOURS * 3600, dt.timezone.utc)
    deadline = expires.strftime("%Y-%m-%d %H:%M UTC")
    action = {
        "ro": "Deschide linkul și confirmă comanda până la",
        "en-US": "Open the link and confirm your order by",
        "fr": "Ouvrez le lien et confirmez votre commande avant le",
        "de": "Öffnen Sie den Link und klicken Sie auf „Bestellung bestätigen“ bis",
        "es": "Abre el enlace y confirma el pedido antes del",
        "it": "Apri il link e conferma l’ordine entro il",
    }[language]
    message.set_content(f"{copy['intro']}\n\n{copy['books']}:\n{books}\n"
                        f"{copy['total']}: {money(summary['total_cents'], summary['currency'], language)}\n\n"
                        f"{action} {deadline}\n{link}\n\n{copy['ignore']}\n")
    return message


def buyer_terms(config, copy, language):
    seller = config.get("seller") or {}
    who = ", ".join(seller[key] for key in ("seller_name", "seller_address") if seller.get(key))
    contact = " · ".join(seller[key] for key in ("contact_email", "contact_phone") if seller.get(key))
    lines = [f"{copy['seller']}: {who}"] if who else []
    if contact:
        lines.append(f"{copy['contact']}: {contact}")
    query = '' if language == 'ro' else f'?lang={language}'
    lines.extend(['', f"{copy['terms']}: {config['site']}/termeni{query}#retur"])
    return "\n".join(lines).strip("\n")


def compose_order(order, items, role, config):
    number = order["number"]
    language = order["language"] if role == 'buyer' and 'language' in order.keys() else 'ro'
    if language not in BUYER_COPY:
        language = 'ro'
    copy = BUYER_COPY[language]
    total = money(order['total_cents'], order['currency'], language)
    books = "\n".join(f"  {item['quantity']} × {' '.join(item['title'].split())} ({copy['cover']} {item['cover']})" for item in items)
    message = EmailMessage()
    message["From"] = config["sender"]
    message["Message-ID"] = f"<order-{order['id']}-{role}@poetio.cloud>"
    if role == "admin":
        message["To"] = mailbox(config["recipient"], "seller")
        message["Subject"] = f"Poetio: comandă nouă nr. {number} ({total})"
        place = ", ".join(order[key] for key in ("address", "city", "county", "postal_code") if order[key])
        intro = f"Ai o comandă nouă.\nClient: {order['customer_name']} · {order['phone']} · {order['email']}\nLivrare: {place}"
        if order["note"]:
            intro += f"\nObservații: {order['note']}"
        link = f"Gestionează comanda: {config['site']}/admin/comenzi"
    else:
        # Reject address lists even in legacy order data.
        message["To"] = mailbox(order["email"], "customer")
        message["Subject"] = f"Poetio: {copy['subject']} {number}"
        intro = copy['greeting'].format(name=order['customer_name'])
        link = f"{copy['link']}: {config['site']}/comanda/{order['id']}?cheie={order['access_key']}&lang={language}"
    terms = f"\n{buyer_terms(config, copy, language)}\n" if role == "buyer" else ""
    message.set_content(f"{intro}\n\n{copy['order']} {number}\n{books}\n{copy['total']}: {total}\n"
                        f"{copy['payment']}: {copy[order['payment_method']]}\n\n{link}\n{terms}")
    return message


def queue_orders(source, queue, has_shop):
    """Record both deliveries and advance the order number in the same local transaction."""
    with queue:
        queue.execute("CREATE TABLE IF NOT EXISTS cursor (last_number INTEGER NOT NULL)")
        queue.execute("""CREATE TABLE IF NOT EXISTS deliveries (order_id TEXT, role TEXT, retry_at INTEGER DEFAULT 0,
                         PRIMARY KEY (order_id, role))""")
        last = queue.execute("SELECT last_number FROM cursor").fetchone()
        if last is None:
            # Activate for future purchases only. The first timer tick initializes this even without SMTP.
            high = source.execute("SELECT COALESCE(MAX(number), 0) FROM orders").fetchone()[0] if has_shop else 0
            queue.execute("INSERT INTO cursor VALUES (?)", (high,))
            return
        if not has_shop:
            return
        for order in source.execute("SELECT id, number FROM orders WHERE number > ? ORDER BY number LIMIT 200", last):
            queue.executemany("INSERT INTO deliveries(order_id, role) VALUES (?, ?)", [(order["id"], role) for role in ("admin", "buyer")])
            queue.execute("UPDATE cursor SET last_number = ?", (order["number"],))


def queue_requests(source, queue):
    """One confirmation email per order request, in the order they arrived (seq never goes back)."""
    with queue:
        queue.execute("CREATE TABLE IF NOT EXISTS request_cursor (last_seq INTEGER NOT NULL)")
        if not source.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'order_requests'").fetchone():
            return
        if queue.execute("SELECT last_seq FROM request_cursor").fetchone() is None:
            # Expired requests are skipped when delivered, so starting from the first one is safe.
            queue.execute("INSERT INTO request_cursor VALUES (0)")
        last = queue.execute("SELECT last_seq FROM request_cursor").fetchone()
        for request in source.execute("SELECT seq, id FROM order_requests WHERE seq > ? ORDER BY seq LIMIT 200", last):
            queue.execute("INSERT OR IGNORE INTO deliveries(order_id, role) VALUES (?, 'confirm')", (request["id"],))
            queue.execute("UPDATE request_cursor SET last_seq = ?", (request["seq"],))

        # A reminder reuses the same link, with a single durable delivery per request.
        if "resend_at" in {row[1] for row in source.execute("PRAGMA table_info(order_requests)")}:
            queue.execute("CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, at INTEGER NOT NULL)")
            queue.execute("DELETE FROM reminders WHERE at <= ?", (int((time.time() - 48 * 3600) * 1000),))
            for row in source.execute("SELECT id, resend_at FROM order_requests WHERE resend_at IS NOT NULL AND order_id IS NULL AND created_at > ?", (int((time.time() - CONFIRM_HOURS * 3600) * 1000),)):
                if queue.execute("INSERT OR IGNORE INTO reminders VALUES (?, ?)", tuple(row)).rowcount:
                    queue.execute("INSERT OR IGNORE INTO deliveries(order_id, role) VALUES (?, 'confirm')", (row["id"],))


def queue_codes(source, queue):
    if not source.execute("SELECT 1 FROM sqlite_master WHERE name='reader_codes'").fetchone():
        return
    with queue:
        queue.execute("CREATE TABLE IF NOT EXISTS code_cursor (last_seq INTEGER NOT NULL)")
        if not queue.execute("SELECT 1 FROM code_cursor").fetchone():
            queue.execute("INSERT INTO code_cursor VALUES (0)")
        last = queue.execute("SELECT last_seq FROM code_cursor").fetchone()
        for row in source.execute("SELECT seq,id FROM reader_codes WHERE seq>? AND purpose='reset' ORDER BY seq LIMIT 200", last):
            queue.execute("INSERT OR IGNORE INTO deliveries(order_id,role) VALUES (?,'code')", (row["id"],))
            queue.execute("UPDATE code_cursor SET last_seq=?", (row["seq"],))


def code_job(source, uid):
    return source.execute("""SELECT r.username,c.purpose,c.id FROM reader_codes c JOIN readers r ON r.id=c.reader_id
       WHERE c.id=? AND c.purpose='reset' AND c.created>? AND c.attempts<5 AND c.seq=(SELECT max(seq) FROM reader_codes
       WHERE reader_id=c.reader_id AND purpose=c.purpose)""", (uid, int((time.time()-900)*1000))).fetchone()


def compose_code(row, config):
    key = config.get("code_key", "")
    if len(key) != 64:
        raise ValueError("Missing email key")
    code = hmac.new(key.encode(), row["id"].encode(), "sha256").hexdigest()[:10].upper()
    message = EmailMessage()
    message["From"] = config["sender"]
    message["To"] = mailbox(row["username"], "reader")
    message["Subject"] = "Poetio · Recuperarea parolei"
    action = "resetarea parolei"
    link = "/cont?mode=recover"
    message.set_content(f"Codul tău pentru {action} este {code}. Este valabil 15 minute de la solicitare.\n"
                        f"Introdu codul pe {config['site']}{link}. Nu îl comunica nimănui. "
                        "Dacă nu ai solicitat acest cod, ignoră mesajul.")
    return message


def queue_payments(source, queue):
    # The source ledger is written in the same transaction as the Paid role.
    if not source.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stripe_payments'").fetchone():
        return
    with queue:
        queue.execute("CREATE TABLE IF NOT EXISTS payment_cursor (last_seq INTEGER NOT NULL)")
        if not queue.execute("SELECT 1 FROM payment_cursor").fetchone():
            queue.execute("INSERT INTO payment_cursor VALUES (0)")
        last = queue.execute("SELECT last_seq FROM payment_cursor").fetchone()
        for row in source.execute("SELECT seq,session_id FROM stripe_payments WHERE mode='live' AND seq>? ORDER BY seq LIMIT 200", last):
            queue.execute("INSERT OR IGNORE INTO deliveries(order_id,role) VALUES (?,'payment')", ("seq_"+str(row["seq"]),))
            queue.execute("UPDATE payment_cursor SET last_seq=?", (row["seq"],))


def payment_job(source, session):
    current = any(col[1] == "duplicate" for col in source.execute("PRAGMA table_info(stripe_payments)"))
    condition = " AND p.duplicate=0 AND p.refunded=0" if current else ""
    return source.execute("""SELECT r.username,p.confirmed_at FROM stripe_payments p JOIN readers r ON r.id=p.reader_id
                             WHERE p.mode='live' AND p.amount=5000 AND p.currency='ron'
                             AND (p.session_id=? OR 'seq_'||p.seq=?)""" + condition, (session, session)).fetchone()


def compose_payment(row, config):
    message = EmailMessage()
    message["From"] = config["sender"]
    message["To"] = mailbox(row["username"], "reader")
    message["Subject"] = "Poetio · Plata de 50 RON a fost confirmată"
    confirmed = dt.datetime.fromtimestamp(row["confirmed_at"] / 1000, ZoneInfo("Europe/Bucharest"))
    message.set_content(
        "Plata ta a fost confirmată.\n"
        "Sumă: 50 RON (plată unică)\n"
        f"Data confirmării: {confirmed:%d.%m.%Y %H:%M} (ora României)\n"
        "Statut cont: Paid\n\n"
        f"Verifică accesul la {config['site']}/cont"
    )
    return message


def confirmation_job(source, request_id):
    """The request to email, or None once it is confirmed, expired or deleted."""
    request = source.execute(
        "SELECT * FROM order_requests WHERE id = ?",
        (request_id,)).fetchone()
    if request is None or not request["confirm_key"] or request["order_id"] or request["created_at"] <= (time.time() - CONFIRM_HOURS * 3600) * 1000:
        return None
    return request


def deliver_orders(source, queue, config, send, orders=True):
    """Sends what is due; without the seller's address only buyer and reader confirmations are sent."""
    delivered = failed = 0
    jobs = queue.execute(
        "SELECT order_id, role FROM deliveries WHERE retry_at <= ? AND (role IN ('confirm','payment','code') OR ?) ORDER BY retry_at, rowid LIMIT 50",
        (time.time(), orders),
    ).fetchall()
    for order_id, role in jobs:
        if role in ("confirm", "payment", "code"):
            job, compose_notice = {"confirm": (confirmation_job, compose_confirm), "payment": (payment_job, compose_payment), "code": (code_job, compose_code)}[role]
            request = job(source, order_id)
            if request is None:
                with queue:
                    queue.execute("DELETE FROM deliveries WHERE order_id = ? AND role = ?", (order_id, role))
                continue
            try:
                send(compose_notice(request, config), config)
            except (ValueError, MessageError, smtplib.SMTPException, OSError) as error:
                print(f"Order request ({role}): {type(error).__name__}", file=sys.stderr)
                with queue:
                    queue.execute("UPDATE deliveries SET retry_at = ? WHERE order_id = ? AND role = ?", (int(time.time()) + 300, order_id, role))
                failed += 1
            else:
                with queue:
                    queue.execute("DELETE FROM deliveries WHERE order_id = ? AND role = ?", (order_id, role))
                delivered += 1
            continue
        order = source.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            # An order removed by a database restore can no longer be announced.
            with queue:
                queue.execute("DELETE FROM deliveries WHERE order_id = ?", (order_id,))
            continue
        items = source.execute("SELECT title, quantity, cover FROM order_items WHERE order_id = ? ORDER BY title", (order_id,))
        try:
            send(compose_order(order, items, role, config), config)
        except (ValueError, MessageError, smtplib.SMTPException, OSError) as error:
            print(f"Order {order['number']} ({role}): {type(error).__name__}", file=sys.stderr)
            with queue:
                queue.execute("UPDATE deliveries SET retry_at = ? WHERE order_id = ? AND role = ?", (int(time.time()) + 300, order_id, role))
            failed += 1
        else:
            with queue:
                queue.execute("DELETE FROM deliveries WHERE order_id = ? AND role = ?", (order_id, role))
            delivered += 1
    return delivered, failed


def confirmation_status(source, queue, configured):
    now = int(time.time() * 1000)
    waiting = []
    for order_id, retry in queue.execute("SELECT order_id, retry_at FROM deliveries WHERE role='confirm'"):
        row = confirmation_job(source, order_id)
        if row:
            reminder = row["resend_at"] if "resend_at" in row.keys() else None
            waiting.append((reminder or row["created_at"], retry))
    return {"at": now, "configured": configured, "pending": len(waiting),
            "oldest": min((item[0] for item in waiting), default=None),
            "retrying": sum(retry > 0 for _, retry in waiting)}


def order_notices(database, state, env, send):
    directory = Path(state).parent
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (directory / "order-mail.lock").open("a") as lock, closing(sqlite3.connect(
        Path(database).resolve().as_uri() + "?mode=ro", uri=True
    )) as source, closing(sqlite3.connect(directory / "order-mail.sqlite3")) as queue:
        fcntl.flock(lock, fcntl.LOCK_EX)
        source.row_factory = sqlite3.Row
        has_shop = source.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'orders'").fetchone()
        # Read on every run, so a contact email changed in /admin/magazin applies to the next order.
        config = settings({**env, "POETIO_NOTIFY_TO": order_recipient(source, env, has_shop)})
        if config:
            config["seller"] = seller_details(source, has_shop)
        queue_orders(source, queue, has_shop)
        queue_requests(source, queue)
        queue_codes(source, queue)
        queue_payments(source, queue)
        # Confirmation requests go to the buyer: they need the mail server, not the seller's address.
        mail = config or settings({**env, "POETIO_NOTIFY_TO": "-"})
        if mail:
            mail["code_key"] = env.get("POETIO_EMAIL_CODE_KEY", "")
        delivered, failed = deliver_orders(source, queue, mail, send, orders=bool(config)) if mail and has_shop else (0, 0)
        status = confirmation_status(source, queue, bool(mail and mail["sender"] != "-"))
        save_json(directory / "confirmations.json", status)
        return {"configured": bool(config), "delivered": delivered, "failed": failed,
                "pending": queue.execute("SELECT COUNT(*) FROM deliveries").fetchone()[0]}


def compose(rows, config):
    count = len(rows)
    message = EmailMessage()
    message["Subject"] = "Poetio: un comentariu nou așteaptă moderare" if count == 1 else f"Poetio: {count} comentarii noi așteaptă moderare"
    message["From"], message["To"] = config["sender"], config["recipient"]
    parts = []
    for row in rows[:LIMIT]:
        when = dt.datetime.fromtimestamp(row["created_at"] / 1000, dt.timezone.utc).strftime("%d.%m.%Y, %H:%M UTC")
        where = LABELS[row["kind"]] + (f" „{row['title']}”" if row["title"] else "")
        text = " ".join(row["content"].split())
        parts.append(f"{where}\nDe la: {' '.join(row['name'].split())} · {when}\n{text[:EXCERPT]}{'…' if len(text) > EXCERPT else ''}")
    if count > LIMIT:
        parts.append(f"… și încă {count - LIMIT}.")
    intro = "Un comentariu nou așteaptă aprobarea ta." if count == 1 else f"{count} comentarii noi așteaptă aprobarea ta."
    message.set_content(f"{intro}\n\n" + "\n\n".join(parts) + f"\n\nModerare: {config['site']}/admin/comentarii\n\nComentariile nu apar pe site până nu le aprobi.\n")
    return message


def deliver(message, config, plain=smtplib.SMTP, secure=smtplib.SMTP_SSL):
    context = ssl.create_default_context()
    if config["mode"] == "ssl":
        server = secure(config["host"], config["port"], timeout=30, context=context)
    else:
        server = plain(config["host"], config["port"], timeout=30)
    with server:
        if config["mode"] == "starttls":
            server.starttls(context=context)
        if config["user"]:
            server.login(config["user"], config["password"])
        server.send_message(message)


def load(path):
    try:
        value = json.loads(Path(path).read_text())["notified_until"]
        return value if type(value) is int and value >= 0 else 0
    except (OSError, ValueError, KeyError, TypeError):
        return 0


def save_json(path, value):
    path = Path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "w") as output:
            json.dump(value, output)
            output.write("\n")
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def run(database, state, env, send=deliver):
    config = settings(env)
    if config is None:
        return {"configured": False, "sent": 0}
    rows = pending(database, load(state))
    # Report only after the server accepted the message; a failure is retried.
    if rows:
        send(compose(rows, config), config)
        save_json(state, {"notified_until": max(row["created_at"] for row in rows)})
    return {"configured": True, "sent": len(rows)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=Path("/var/lib/poetio/poetio.sqlite3"))
    parser.add_argument("--state", type=Path, default=Path("/var/lib/poetio-notify/comments.json"))
    parser.add_argument("--check", action="store_true", help="Count pending comments and queued orders without sending any email.")
    parser.add_argument("--orders-only", action="store_true", help="Queue and deliver confirmations for new orders.")
    args = parser.parse_args()
    os.umask(0o077)
    if args.check:
        ledger = args.state.with_name("order-mail.sqlite3")
        orders = confirmations = 0
        if ledger.exists():
            with closing(sqlite3.connect(ledger.resolve().as_uri() + "?mode=ro", uri=True)) as db:
                orders = db.execute("SELECT COUNT(DISTINCT order_id) FROM deliveries WHERE role IN ('admin','buyer')").fetchone()[0]
                confirmations = db.execute("SELECT COUNT(*) FROM deliveries WHERE role='confirm'").fetchone()[0]
        print(json.dumps({"pending": len(pending(args.database, load(args.state))), "orders": orders, "confirmations": confirmations}))
        return
    if args.orders_only:
        result = order_notices(args.database, args.state, os.environ, deliver)
        # Quiet while idle so a frequent timer does not fill the journal.
        if result["delivered"] or result.get("failed"):
            print(json.dumps(result))
        if result.get("failed"):
            sys.exit(1)
        return
    print(json.dumps(run(args.database, args.state, os.environ)))


if __name__ == "__main__":
    try:
        main()
    except (smtplib.SMTPException, OSError, sqlite3.Error, ValueError) as error:
        # Never print message contents or credentials; the error class is enough to diagnose.
        print(f"Comment notice failed: {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
