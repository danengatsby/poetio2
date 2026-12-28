# Publicarea pe poetio.cloud

Serverul de producție nu mai compilează și nu mai rulează verificările grele. GitHub Actions face asta la fiecare push. Pe server, `deploy/release.py` instalează doar un build deja testat.

## Fluxul

1. **Push pe `main`.** Workflow-ul [CI](../.github/workflows/ci.yml) rulează formatarea, ESLint, TypeScript și buildul VPS. Apoi verifică dacă imaginile generate coincid cu cele din Git și rulează testele VPS, de componente, Python și de browser. Dacă toate trec, atașează buildul la un pre-release numit `build-<commit>`. Pe GitHub se păstrează ultimele zece builduri.
2. **Pregătire pe server**, fără efect asupra site-ului:

   ```sh
   cd /var/www/Poetio/sursa && git pull
   sudo python3 deploy/release.py prepare --name <nume-scurt>
   ```

   Comanda ia commitul din `origin/main` (altul se alege cu `--commit`) și descarcă buildul. Verifică suma SHA-256, commitul, lockfile-ul și fiecare fișier din `dist/`. Construiește apoi directorul din `releases/`, aplică migrările pe o copie privată a datelor și pornește copia ca utilizator `poetio` pe portul 4203. Verificările acoperă pagina principală, sitemap-ul, un poem, căutarea în trei forme Unicode, imaginile, posterele, subtitrările și cărțile.

3. **Activare**, care oprește serviciul aproximativ o secundă:

   ```sh
   sudo python3 deploy/release.py activate
   ```

   Înainte de oprire, comanda verifică ultimul backup automat. Apoi face un snapshot al bazei în `/var/backups/poetio/before-<release>/`, aplică migrările, comută `current`, pornește serviciul și verifică site-ul local și public. La orice eroare revine singură la release-ul anterior.

4. **Revenire manuală**, dacă e nevoie: `sudo python3 deploy/release.py rollback`. Starea curentă se vede cu `sudo python3 deploy/release.py status`.

5. **Curățenie.** După o activare reușită, `activate` șterge singur versiunile din `releases/` mai vechi decât ultimele cinci și instantaneele `before-*` din `/var/backups/poetio` mai vechi de 30 de zile. Versiunea activă, ținta ei de revenire și instantaneul versiunii active rămân întotdeauna. `--no-prune` sare curățenia o dată. Lista se vede fără să se șteargă nimic cu `sudo python3 deploy/release.py prune`, iar `prune --apply` o aplică. Copiile zilnice din `/var/backups/poetio/automatic` au propria regulă (ultimele 7).

Dovezile fiecărei publicări (arhiva, manifestele, rezultatul migrării, jurnalul preview-ului, activarea) se scriu în `/var/www/Poetio/publicari/<release>/`.

## Versiunea Node

`release.py` folosește primul Node cel puțin la fel de nou ca versiunea majoră din `.nvmrc`, în ordinea: `POETIO_NODE`, `/opt/poetio-node/bin/node` (cel din `poetio.service`), `/usr/local/bin/node`, apoi `node` din PATH. Dacă niciunul nu e potrivit, se oprește înainte de orice modificare.

## Dependențe

Dacă `package-lock.json` e identic cu cel din release-ul activ, `node_modules` se partajează prin legături fizice. Fișierele astfel legate nu se modifică și nu li se schimbă proprietarul. Dacă lockfile-ul s-a schimbat, rulează mai întâi `npm ci` în `sursa/`. Scriptul verifică pachet cu pachet că arborele instalat corespunde lockfile-ului, apoi îl copiază.

## Migrări

Schimbările de schemă se adaugă ca fișiere `drizzle/NNNN_nume.sql` (cu `npm run db:generate`). Le aplică runner-ul `scripts/migrate.mjs`, care le înregistrează cu suma SHA-256 în tabelul `schema_migrations`:

```sh
npm run migrate -- status /cale/poetio.sqlite3
npm run migrate -- apply /cale/poetio.sqlite3
```

Dacă o migrare are nevoie și de un pas de date (de exemplu reconstruirea unui index), acesta stă în `scripts/migrations/NNNN_nume.mjs` și trebuie să poată fi repetat. Un fișier SQL deja aplicat nu se mai modifică: runner-ul refuză baza dacă suma nu mai corespunde. La publicare, numărul de rânduri din tabelele editoriale trebuie să rămână același. Tabelele de căutare, `collection_meta` și registrul migrărilor sunt exceptate.

La fiecare rulare, runner-ul compară schema cu cea pe care o produc migrările înregistrate și se oprește dacă ea a fost modificată de mână. Curățarea codurilor de confirmare a emailului prin migrare este permisă explicit; celelalte schimbări neașteptate de rânduri opresc publicarea. `--target <nume>` aplică migrările doar până la cea indicată. Scripturile `scripts/migrate-*-vps.mjs`, pomenite în documentele mai vechi, au fost înlocuite de runner, care aplică aceleași fișiere SQL.

O bază creată înainte de runner primește registrul la prima rulare. Schema ei se compară cu schema fiecărui prefix al migrărilor, iar dacă nu corespunde exact niciunuia, runner-ul se oprește fără să scrie.

## Testele de browser

```sh
npm run build:vps
npm run test:e2e
```

Testele pornesc buildul pe o bază temporară, creată de runner. Poemele de test sunt adăugate prin API-ul serverului. Pentru alt build se setează `POETIO_E2E_BUILD_DIR`. Pe acest server, Chromium-ul din Playwright are nevoie de bibliotecile din `LD_LIBRARY_PATH`. În CI sunt instalate cu `npx playwright install --with-deps --only-shell chromium`.

## Fără GitHub

Dacă GitHub nu e disponibil, poți construi și împacheta local, într-un checkout curat al commitului: `npm ci && python3 scripts/verify-local-build.py /tmp/poetio-build`. Arhiva se publică apoi cu `prepare --artifact /tmp/poetio-build/poetio-build-<commit>.tar.gz`. Scriptul salvează lângă arhivă un fișier `.checks.json` cu rezultatele, commitul și suma arhivei. Comanda `prepare` îl verifică și îl copiază lângă manifest ca `local-checks.json`. Dovezile notează `tested_by_ci: false` pentru compilarea locală. Pe acest server, buildul local are nevoie de swap și de `choom`; vezi notele despre memorie.

## Vânzarea unei cărți

Migrarea `0040_book_sale_control` păstrează vânzarea dezactivată pentru „Pentru tine, femeie”. Celelalte cărți păstrează regulile de preț și stoc. În **Magazin → Cărțile de vânzare**, alege **Activată** sau **Dezactivată** la **Vânzare pe site** și apasă **Salvează**. Setarea se aplică ambelor coperți. Prețurile, stocul, lectura și comenzile deja confirmate se păstrează. Cât timp vânzarea este dezactivată, un link primit anterior prin email nu poate confirma o comandă nouă.

## Confirmările de comandă prin email

O comandă are doi pași. Checkout-ul trimite o cerere, care nu rezervă stoc și nu apare în `/admin/comenzi`. Cumpărătorul primește un email cu un link de confirmare valabil 24 de ore. Emailul conține doar titlurile cărților, totalul și linkul, nimic din ce a scris vizitatorul. Comanda se plasează când cumpărătorul apasă „Confirmă comanda” pe pagina deschisă din link. Atunci se verifică din nou stocul, prețul și limitele. Cererile neconfirmate se șterg după 48 de ore. Astfel, nimeni nu poate bloca stocul sau limitele magazinului cu adrese inventate sau ale altora, iar emailurile către adrese nedovedite nu pot transporta text străin. Limitele sunt în `REQUEST_LIMITS` și `ORDER_LIMITS`, în [lib/shop.ts](../lib/shop.ts).

Pe VPS, `poetio-order-mail.timer` verifică cererile și comenzile noi la fiecare 15 secunde. Pentru fiecare cerere trimite emailul de confirmare la adresa scrisă în checkout. Acest email are nevoie doar de SMTP, nu și de adresa vânzătorului. Pentru fiecare comandă confirmată trimite câte un mesaj vânzătorului și la adresa cumpărătorului din comandă. Vânzătorul primește mesajul la `POETIO_ORDER_TO`, dacă e setat în `/etc/poetio/notify.env`; altfel la emailul de contact din `/admin/magazin`, iar în lipsa lui la `POETIO_NOTIFY_TO`. La prima pornire ia drept punct de plecare ultima comandă existentă. Păstrează directorul privat `/var/lib/poetio-notify` la mutarea serviciului pe alt server.

Instalează scriptul și unitățile din checkout pentru a activa serviciul pe un VPS nou.

`release.py` nu actualizează scriptul instalat în `/usr/local/sbin`. Când [notify-comments.py](../scripts/notify-comments.py) se schimbă, instalează-l din nou cu prima linie de mai jos înainte de a publica versiunea. Scriptul funcționează și cu baza de dinaintea migrării, așa că această ordine este sigură. Fără scriptul nou, cererile de comandă ar aștepta un email de confirmare care nu pleacă.

```sh
sudo install -m 0755 scripts/notify-comments.py /usr/local/sbin/poetio-notify-comments
sudo install -m 0644 deploy/poetio-order-mail.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now poetio-order-mail.timer
```

Serviciul citește expeditorul și datele SMTP din `/etc/poetio/notify.env` la fiecare rulare. Folosește modelul [poetio-notify.env.example](poetio-notify.env.example) și salvează configurația cu proprietarul root și permisiuni 0600. Pentru un cont Gmail, `sudo python3 -I deploy/configure-order-gmail.py` cere adresa contului și parola de aplicație, verifică autentificarea și scrie datele SMTP în acest fișier. Mesajele așteaptă până la configurarea SMTP. După un refuz SMTP, serviciul reîncearcă livrarea pentru destinatarul respectiv după cinci minute. Poți verifica numărul de comenzi în așteptare cu `sudo -u poetio /usr/local/sbin/poetio-notify-comments --check`. Câmpul `confirmations` raportează separat emailurile de confirmare. Panoul Funcționare citește starea din `/var/lib/poetio-notify/confirmations.json`. Verifică după publicare că fișierul se actualizează și că panoul indică o citire recentă.

## Statistica vizitelor

Paginile publice raportează fiecare vizită la `/api/visits`, iar statistica se vede în `/admin/vizite`. Tabelul `visits` vine din migrarea 0023. Adresa IP și datele browserului se șterg după 90 de zile (`VISIT_IP_RETENTION_DAYS` din `lib/visits.ts`). Paragraful despre vizite din `/termeni` trebuie păstrat în acord cu această durată.

Localitatea se deduce pe server din baza gratuită DB-IP City Lite (CC BY 4.0, atribuirea apare în `/admin/vizite`). IP-urile vizitatorilor nu sunt trimise nicăieri. Instalează o dată baza și actualizarea lunară:

```sh
sudo install -d -o poetio -g poetio -m 0750 /var/lib/poetio/geoip
sudo install -m 0755 scripts/update-geoip.py /usr/local/sbin/poetio-update-geoip
sudo install -m 0644 deploy/poetio-geoip.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now poetio-geoip.timer
sudo systemctl start poetio-geoip.service
```

Prima descărcare are aproximativ 60 MB (127 MB după dezarhivare). Site-ul preia noul fișier în cel mult 10 minute, fără repornire. Fără bază, vizitele se înregistrează fără localitate. Backupul nu include baza de localizare, care se poate descărca din nou oricând.

## Content Security Policy și Permissions-Policy

Aplicația trimite pe fiecare răspuns `Content-Security-Policy` și `Permissions-Policy` (`lib/security-headers.ts`, aplicate din `next.config.ts`). Politica este aplicată din 28 noiembrie 2026, după șase zile în care a doar raportat (`Content-Security-Policy-Report-Only`) fără nicio încălcare de la o pagină reală. Browserele blochează ce nu e permis și trimit la `/api/csp-report` ce au blocat. Serverul scrie fiecare raport în jurnal, fără parametrii adresei, cel mult 200 pe oră:

```sh
journalctl -u poetio --since "-7 days" | grep "CSP violation"
```

Testele de browser verifică pe fiecare pagină deschisă că nu apare nicio încălcare (`tests/e2e/test.mjs`). Dacă apar rapoarte, verifică dacă sunt reale (o resursă nouă a site-ului, care trebuie adăugată în politică) sau zgomot (extensii de browser, de obicei `chrome-extension:` sau scripturi injectate). O resursă nouă de pe alt domeniu (fonturi, analiză, plăți) nu se încarcă până nu e adăugată în `lib/security-headers.ts`. Ca soluție temporară, redenumirea antetului înapoi în `Content-Security-Policy-Report-Only` din `next.config.ts` oprește blocarea.

## Adresa administratorului

Adresa de email a administratorului nu stă în repository. Aplicația o citește din `POETIO_OWNER_EMAIL` în `/etc/poetio/runtime.env` (root, 0600), iar nginx o adaugă la cerere, după parola de administrator, din `/etc/nginx/conf.d/poetio-owner.conf` (modelul [poetio-owner.conf.example](poetio-owner.conf.example)). Cele două trebuie să conțină aceeași adresă. La schimbarea adresei, actualizează și identificatorul din fișierul nginx de autentificare și câmpul `owner_email` al fișierelor existente din `poem_images`, `poem_audio`, `video_files` și `book_files`. Verifică aceeași asociere după restaurarea unei copii mai vechi. Fără `POETIO_OWNER_EMAIL`, administrarea rămâne închisă și serviciul scrie un avertisment la pornire. Fără `poetio-owner.conf`, `nginx -t` refuză configurația. Pe un server nou, ambele fișiere se scriu înainte de `app.conf` și de prima pornire.

## Jurnalul nginx

Cererile pentru poetio.cloud se scriu în `/var/log/nginx/poetio.access.log`, cu numele site-ului la început și timpii de răspuns la sfârșit (`log_format poetio_vhost` din [poetio-http.conf](poetio-http.conf)). Celelalte site-uri de pe server rămân în `access.log`. Rotația zilnică din `/etc/logrotate.d/nginx` acoperă ambele fișiere.

Aplicația nu are Server Actions, așa că `app.conf` refuză orice cerere cu antetul `Next-Action` sau `x-rsc-action` (403) și orice POST pe o pagină, adică în afara `/api/` (405), înainte să ajungă la Node.

## Alerte

Joburile serverului trimit email când eșuează: backupul, copia de pe Google Drive, verificarea site-ului la 5 minute, localizarea, emailurile de comenzi și notificările. Unitatea lor pornește `poetio-alert@<job>.service` prin `OnFailure=`. Scriptul [alert-mail.py](../scripts/alert-mail.py) trimite ultimele rânduri din jurnal prin contul SMTP din `/etc/poetio/notify.env`, la `POETIO_ALERT_TO` sau, în lipsa ei, la `POETIO_NOTIFY_TO`. Aceeași problemă se anunță din nou cel mult o dată la 6 ore (`POETIO_ALERT_REPEAT_HOURS`). Primele patru joburi trimit și un mesaj când funcționează din nou (`OnSuccess=`).

```sh
sudo install -m 0755 scripts/alert-mail.py /usr/local/sbin/poetio-alert
sudo install -m 0644 deploy/poetio-alert@.service deploy/poetio-{backup,offsite,heartbeat,geoip,order-mail,notify}.service /etc/systemd/system/
sudo systemctl daemon-reload
```

Verificarea de pe server nu poate anunța un server oprit de tot. Pentru asta, [uptime.yml](../.github/workflows/uptime.yml) verifică din GitHub, la fiecare 30 de minute, pagina principală, fluxul RSS și certificatul. O rulare eșuată trimite email de la GitHub contului care a făcut ultimul push pe `main`. GitHub suspendă programările dintr-un repository public după 60 de zile fără commituri și anunță înainte. Programarea se reia din tabul Actions („Enable workflow”) sau la următorul push.

De la migrarea 0028, serviciul aplicației curăță vizitele vechi la pornire și zilnic. Pentru confirmările multilingve, actualizează și scriptul folosit de serviciile de email la activarea versiunii:

```sh
sudo install -m 0755 /var/www/Poetio/current/scripts/notify-comments.py /usr/local/sbin/poetio-notify-comments
```

## Conturile cititorilor

În `/admin/conturi`, administratorul caută după adresa de email sau referința cititorului. Fiecare cont nou este Free. Linkul către Stripe include referința în `client_reference_id`. După verificarea unei plăți reușite pentru înscrierea Poetio de 50 RON și a referinței din sesiunea Stripe, alege „Activează Paid” și confirmă. Reîncărcarea profilului arată noul statut. Deschiderea linkului nu schimbă tipul de cont. Revenirea la Free se face tot manual și nu rambursează tranzacția. Drepturile Admin sunt rezervate identității autentificate de nginx.

## Plăți Stripe pentru conturile de cititor

Serviciul citește `POETIO_STRIPE_CONFIG_KEY` din `/etc/poetio/runtime.env` (root, 0600). La prima instalare generează local 32 de octeți aleatori în format hexazecimal pentru această variabilă. Păstrează cheia separat de baza de date. Dacă se pierde, reintrodu secretele webhook după instalarea cheii noi. Scriptul de notificări trebuie actualizat conform secțiunii de mai sus.

În [/admin/conturi](https://poetio.cloud/admin/conturi#stripe), TEST folosește conturi de probă. Simularea locală semnează un eveniment sintetic și arată o previzualizare a mesajului. Nu face solicitări către Stripe. Linkul public de pe site rămâne LIVE.

În [Stripe Workbench](https://dashboard.stripe.com/webhooks), pentru fiecare mediu, creează separat o destinație webhook pentru evenimentele contului propriu, cu obiect complet, pentru `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `refund.created`, `refund.updated` și `refund.failed`.

- TEST folosește `https://poetio.cloud/api/stripe/webhook/test` și un link Stripe de test.
- LIVE folosește `https://poetio.cloud/api/stripe/webhook/live` și linkul public din Magazin.

În panou completează ID-ul Payment Link (`plink_…`) pentru taxa fixă de 50 RON și secretul de semnare (`whsec_…`) al destinației corespunzătoare. Nu folosi cheia API. Verifică mai întâi în TEST cu un cont de probă nou și butonul Stripe TEST. Un eveniment demonstrativ generic din Workbench nu conține referința contului. Verifică în Stripe livrarea cu succes, apoi în Poetio istoricul și trecerea la Paid. Schimbarea linkului LIVE suspendă automatizarea până la verificarea setărilor. Pentru trecerea la activare manuală, oprește webhook-ul în panou și dezactivează destinația în Stripe.

Istoricul înregistrează sesiunile confirmate prin webhook. Evenimentele duplicate nu reactivează un cont retrogradat. Pentru LIVE, serviciul de email citește adresa din cont și reîncearcă după cinci minute la o eroare SMTP. La actualizare aplică migrarea `0039_stripe_refunds` și adaugă evenimentele `refund.*` enumerate mai sus la destinația LIVE existentă. Verifică separat în Stripe rambursările înregistrate înainte de migrare. Totalurile vechi se păstrează pentru că nu conțin starea fiecărei operațiuni.

Cheia restricționată LIVE folosită pentru sesiuni individuale trebuie să permită citirea și crearea sesiunilor Checkout, expirarea unei sesiuni și citirea și crearea rambursărilor. După o întrerupere, în primele 24 de ore se refolosește cheia de idempotență. După 24 de ore, „Reia plata” verifică sesiunile în Stripe după referința cititorului și `metadata.poetio_checkout`. Dacă verificarea dă eroare, verifică permisiunile și istoricul Stripe înainte de reluare.

Doar rambursările cu starea `succeeded` intră în total. Un eveniment `charge.refunded` fără detalii individuale nu confirmă singur o rambursare. Pentru Payment Links fără cheie API, confirmarea se bazează pe evenimentele semnate ale rambursării. La contestații verifică plata în Stripe și actualizează manual accesul dacă este cazul.

Codurile de recuperare a parolei și confirmările LIVE de plată folosesc poetio-order-mail.timer. Mesajul de plată include suma, data confirmării și statutul Paid. Configurează aceeași cheie aleatorie de 32 de octeți în POETIO_EMAIL_CODE_KEY din /etc/poetio/runtime.env și /etc/poetio/notify.env, cu permisiuni 0600. Păstrează POETIO_STRIPE_CONFIG_KEY numai în runtime.env. Cheile sunt diferite. Nu le introduce în GitHub sau în chat.

## Continuitate la activare și resurse pe VPS

Instalează împreună fișierele Nginx și unitățile de așteptare. Verifică mai întâi că portul aplicației este 4106, că Nginx rulează cu grupul www-data și că există systemd-socket-proxyd în /usr/lib/systemd. Păstrează configurația anterioară pentru revenire.

```sh
sudo install -m0644 deploy/poetio-wait.{socket,service} /etc/systemd/system/
sudo install -d /etc/systemd/system/poetio.service.d
sudo install -m0644 deploy/poetio-resources.conf /etc/systemd/system/poetio.service.d/60-resources.conf
sudo systemctl daemon-reload
sudo systemctl enable --now poetio-wait.socket
sudo install -m0644 deploy/poetio-http.conf /etc/nginx/conf.d/poetio-http.conf
sudo install -m0644 deploy/poetio-proxy.conf /etc/poetio/proxy.conf
sudo nginx -t && sudo systemctl reload nginx
sudo install -m0755 scripts/backup-vps.py /usr/local/sbin/poetio-backup
```

Nginx încearcă direct aplicația. Când conexiunea este refuzată în timpul migrării, socketul Unix local ține conexiunile până la 20 de secunde, în limita cozii. După răspunsul aplicației la /robots.txt, systemd-socket-proxyd transmite fluxurile către portul local. Nu activa reîncercarea cererilor ne-idempotente deja transmise. Pentru revenire restaurează ambele fișiere Nginx, validează și reîncarcă Nginx înainte de a dezactiva socketul.

Pentru ca protecția memoriei să fie efectivă în ierarhia cgroup, verifică valorile MemoryLow ale serviciilor din system.slice. Pe această gazdă doar Poetio a solicitat protecție, deci s-a aplicat și `sudo systemctl set-property system.slice MemoryLow=512M`. La restaurare pe alt server ține cont și de celelalte servicii.

Pe VPS-ul cu 8 GiB, serviciul opțional poetio-zram adaugă 3 GiB de swap comprimat prioritar. Verifică mai întâi cu `swapon --show` că nu există alt administrator de zram. Instalează unitatea din deploy în /etc/systemd/system, execută `sudo systemctl daemon-reload` și `sudo systemctl enable --now poetio-zram.service`. Verifică rezultatul cu `zramctl`. Pentru retragere dezactivează pornirea automată și programează repornirea gazdei. Evită golirea swapului când memoria disponibilă este redusă.

## Traduceri în loturi

Inventarul citește baza în mod read-only și raportează numărul de poeme, versiuni și caractere de intrare, fără textul poemelor și fără cereri externe.

```sh
sudo -u poetio /opt/poetio-node/bin/node /var/www/Poetio/current/scripts/translation-batch.mjs /var/lib/poetio/poetio.sqlite3
```

Pentru generare, rulează scriptul cu mediul privat de traducere al aplicației și cu opțiunea `--drafts N`, unde N este între 1 și 25 de poeme. Această opțiune implică transmiterea originalelor către furnizor și costuri API. Scriptul pregătește până la patru limbi per poem și păstrează versiunile existente sau parțiale. Omite poemele cu schițe și verifică din nou revizia înaintea scrierii. La o eroare completă de furnizor se oprește. Schițele salvate rămân disponibile pentru verificare în Administrare. Numai editorul publică.
