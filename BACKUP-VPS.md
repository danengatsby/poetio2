**Backup local automat și restaurare**

Pe VPS, `poetio-backup.service` pornește întâi `poetio-history.service`. Acesta exportă istoricul local în `/run/poetio-history/history.bundle` sub utilizatorul surselor (aici `ubuntu`), fără acces la rețea. Serviciul principal preia fișierul privat după reușita exportului. Dacă unul din servicii eșuează, verifică ambele jurnale și rulează din nou serviciul de backup. Ultima copie verificată se păstrează.

La instalare, adaptează `User=` în serviciul de istoric la proprietarul surselor. Instalează Git, pachetul acl și Node în calea din unitate. Din rădăcina surselor, actualizează împreună scriptul și ambele unități.

```sh
sudo install -m 0755 scripts/backup-vps.py /usr/local/sbin/poetio-backup
sudo install -m 0644 deploy/poetio-history.service deploy/poetio-backup.service /etc/systemd/system/
sudo systemctl daemon-reload
```

Serviciul `poetio-backup.timer` programează zilnic backupul între 03:15 și 03:25 UTC. `Persistent=true` recuperează o rulare omisă cât timp serverul a fost oprit. Sunt păstrate ultimele 7 copii finalizate și verificate (`--keep 7` în unitate; până pe 20 noiembrie 2026 erau 14), exclusiv în `/var/backups/poetio/automatic`, accesibil root. Copiile mai vechi rămân în copia externă. Backupurile manuale existente nu sunt șterse de această retenție.

Arhivele sunt criptate AES-256 cu GnuPG. Cheia este `/etc/poetio/backup.key`, cu permisiuni 0600; nu este inclusă în arhive. Păstrarea unei copii a cheii separat de VPS este necesară pentru recuperare după pierderea serverului. Copia externă folosește destinația rclone configurată în `/etc/poetio/external.env`.

Fiecare rulare:

1. Fixează un instantaneu SQLite, inclusiv datele confirmate în WAL. Pentru baza din producție, așteaptă terminarea lotului de emailuri, blochează temporar livrarea cu `order-mail.lock` și salvează și `notify/order-mail.sqlite3`, inclusiv pozițiile de procesare și reîncercările. Copiază `notify/comments.json` dacă există. Eliberează blocarea înainte să copieze baza principală și fișierele media. Pentru o altă bază se indică explicit `--notify-dir` dacă există această coadă.
2. Copiază toate obiectele media înregistrate în snapshot, inclusiv fișierele detașate, și le compară dimensiunea/hashul cu baza. Fișierele încărcate după snapshot vor intra în backupul următor.
3. Dacă sursele au istoric Git, păstrează commitul HEAD și istoricul accesibil din el în `history.bundle`. Modificările necomise rămân separat în `source/`. Include versiunea activă completă din `current` cu build și `node_modules`, sursele editabile și configurația Poetio. Include certificatul domeniului Poetio; certificatul comun al adresei IP trebuie administrat separat. Cache-ul regenerabil al paginilor PDF este omis.
4. Verifică prezența configurației `config/nginx/poetio-owner.conf` dacă este folosită de aplicație. Comprimă și criptează în flux, elimină snapshotul intermediar, restaurează într-un director temporar și verifică manifestul SHA-256, integritatea SQLite, cheile externe și conținutul media.
5. Pornește aplicația restaurată pe un port local temporar, cu baza restaurată și fără cheile API din producție. Verifică paginile și prezența înregistrărilor, refuzul administrării anonime, randarea primei pagini de carte și protecția PDF-ului original.
6. Confirmă integritatea cozii și numărul de rânduri din fiecare tabel de notificări în `notify_tables`. Publică arhiva și `last-success.json` numai după reușită; abia apoi aplică retenția. La eșec, copiile valide anterioare rămân disponibile, iar serviciul raportează eroarea în journal/systemd.

Verificare operațională, ca root:

```sh
systemctl list-timers poetio-backup.timer
systemctl status poetio-backup.service
cat /var/backups/poetio/automatic/last-success.json
journalctl -u poetio-backup.service -n 30
```

Rulare manuală prin același serviciu:

```sh
systemctl start poetio-backup.service
```

Restaurare de probă, într-un director care **nu există încă**:

```sh
PATH=/opt/poetio-node/bin:$PATH /usr/local/sbin/poetio-backup verify \
  --archive /var/backups/poetio/automatic/poetio-YYYYMMDDTHHMMSSZ.tar.gz.gpg \
  --restore-dir /var/backups/poetio/restaurare-verificata
```

Comanda verifică integritatea și pornește temporar aplicația restaurată; nu modifică serviciul sau baza activă. Directorul rezultat conține date sensibile decriptate și trebuie să rămână privat. Necesită Python cu suport `tarfile` pentru filtrul `data`, GnuPG, Node compatibil cu versiunea arhivată, `pdfinfo` și `pdftoppm`. Necesarul de spațiu pentru creare este calculat înaintea copierii și include o rezervă implicită de 512 MiB; la restaurarea separată trebuie asigurat spațiul pentru conținutul extras.

## Recuperarea pe un server nou

Restaurează întâi într-un director privat, fără să pornești serviciile de email. Păstrează arhiva criptată și o copie separată a directoarelor existente până la validarea completă. Comanda `verify` verifică aplicația Node izolată. Verificările Nginx urmează după reinstalarea configurației.

1. Inspectează manifestul și rezultatul verificării. Instalează pachetul `acl` și creează conturile `poetio` și `www-data`. Dintr-o copie de încredere a surselor, validează directorul de restaurare și aplică permisiunile înainte să muți datele.

   ```sh
   stage=/var/backups/poetio/restaurare-verificata
   sudo python3 -I deploy/restore-permissions.py "$stage"
   sudo python3 -I deploy/restore-permissions.py "$stage" --apply
   ```

   Directorul de lucru rămâne privat, deținut de root cu modul 0700. Utilizatorul `poetio` primește control asupra datelor. Nginx poate traversa directorul de date și poate citi doar fișierele din `audio/` și `videos/`. ACL-urile implicite acoperă încărcările viitoare. Nu aplica recursiv chmod după acest pas.

2. La comutare, oprește temporizatoarele `poetio-order-mail.timer` și `poetio-notify.timer`, așteaptă încheierea serviciilor asociate, apoi oprește aplicația. Păstrează vechile directoare întregi, inclusiv fișierele WAL. Mută împreună directoarele pregătite `data/` și `notify/` în locațiile libere `/var/lib/poetio` și `/var/lib/poetio-notify`. Pe sisteme de fișiere diferite, folosește o copiere care păstrează ACL-urile, de exemplu `rsync -aA`. Nu amesteca fișierele între două instantanee.
3. Copiază `runtime/` într-o versiune nouă în `/var/www/Poetio/releases/`. Folosește `root:poetio`, directoare 0750, fișiere 0640 și modul 0750 pentru executabilele din `manifest.json` aferente runtime-ului. Păstrează legăturile simbolice. Restaurează configurațiile Poetio, certificatele, unitățile systemd și scripturile aferente din sursele verificate. Cheia backupului se recuperează separat. Verifică fișierele specifice gazdei înainte de instalare.
4. Instalează `config/nginx/poetio-owner.conf` în `/etc/nginx/conf.d/poetio-owner.conf` cu proprietar root și modul 0600. Dacă arhiva este veche și fișierul lipsește, folosește modelul `deploy/poetio-owner.conf.example` și identitatea din `runtime.env`. Verifică și configurația pentru media, autentificare și certificatul domeniului. Rulează `sudo nginx -t` înainte de reîncărcare.
5. După actualizarea atomică a legăturii `current`, pornește aplicația și Nginx. Verifică adresa publică și administrarea. Cere intervalul `bytes=0-99` pentru un fișier audio și unul video public prin HTTPS. Ambele trebuie să răspundă cu HTTP 206 și 100 de octeți. Verifică și că utilizatorul `www-data` nu poate citi niciuna dintre bazele SQLite.
6. Înainte de reactivarea emailurilor, reconciliază mesajele trimise după ora copiei cu livrările rămase în coadă. La arhivele fără `notify/`, recuperează separat starea notificărilor și verifică comenzile și plățile înainte de reluare. O coadă nouă poate sări peste comenzile vechi și să reprogrameze notificări pentru plăți. După reactivare, serviciile regenerează `order-mail.lock` și `confirmations.json`.

## Recuperarea Git și revenirea la versiunea precedentă

Într-un director separat, ca proprietar al surselor, inițializează un depozit gol, importă istoricul cu `git fetch /cale/privată/history.bundle HEAD`, creează ramura cu `git switch -c main FETCH_HEAD` și verifică `git fsck --full`. Pentru o arhivă fără istoric, clonează depozitul original. Configurează `origin` pentru depozitul verificat, compară cu `source/` și recuperează separat modificările locale. Nu suprascrie o copie de lucru existentă.

Arhiva păstrează în `publicari/` manifestele și înregistrările versiunii active și ale destinației de revenire, dacă există. Include arhiva CI a destinației și fișierul SHA-256 dacă sunt disponibile local. Consultă aceste dovezi înainte de a alege commitul. Evidența veche poate conține căile serverului anterior. Reconstruiește și validează versiunea de rezervă pe noua gazdă înainte de a o înregistra. Nu trata o comutare veche ca pe o activare nouă.

Comanda `sudo python3 deploy/release.py prepare --rollback-only --name revenire --commit <commit>` pregătește o versiune de rezervă pe date izolate. Dacă versiunea a ieșit din retenția GitHub, adaugă `--artifact /cale/poetio-build-<commit>.tar.gz` și pune alături fișierul `.sha256` restaurat. Pregătirea produce `fallback.json` și nu intră în lista publicărilor în așteptare. Pentru o gazdă migrată fără `activation.json`, păstrează o evidență separată în `publicari/<versiunea-activă>/recovery.json` cu `commit`, `fallback` (cale absolută) și `fallback_commit` după validarea surselor și a buildului. Controlează destinația cu `sudo python3 deploy/release.py rollback --check`. Comanda simplă `rollback` schimbă versiunea și repornește serviciul. Dacă verificarea de după comutare eșuează, scriptul restabilește legătura inițială și repornește versiunea inițială.

**Remedierea consumului temporar de spațiu — 5 noiembrie 2026**

Crearea arhivei comprimă și criptează într-un flux, fără un fișier tar.gz necriptat pe disc. Snapshotul temporar este eliminat după criptare, înaintea restaurării de verificare. Restaurarea decriptează și extrage în flux și verifică finalizarea autentificată GPG, manifestul, SQLite, media și răspunsurile HTTP înaintea publicării arhivei și a indicatorului `last-success.json`. Arhivele existente rămân compatibile.

Înaintea snapshotului, scriptul estimează spațiul pentru date, surse, runtime, antetele arhivei și o rezervă de 512 MiB. Dacă spațiul nu ajunge, operația se oprește înaintea copierii și păstrează ultima reușită. Rezerva poate fi configurată prin `--reserve-mib`; rotația arhivelor verificate rămâne după noua verificare reușită. Estimarea nu rezervă fizic spațiul împotriva altor procese.

Instalează scriptul actualizat ca `/usr/local/sbin/poetio-backup` și rulează serviciul `poetio-backup.service`. Confirmă starea finală și o arhivă nouă verificată prin restaurare; un timer activ singur nu confirmă reușita. Testele Python includ lipsa spațiului, compatibilitatea arhivelor, fluxul fără copii intermediare, text cifrat trunchiat și păstrarea ultimei reușite la eșec.

**Copie externă și alerte — 20 noiembrie 2026**

Arhivele de mai sus stau pe același disc ca site-ul. Două timere completează backupul local, cu scriptul `scripts/external-checks.py`, instalat ca `/usr/local/sbin/poetio-external`:

- **`poetio-offsite.timer`**, zilnic la 04:30 UTC. Ia ultima arhivă verificată din `last-success.json` și refuză o arhivă mai veche de 26 de ore sau una care nu mai corespunde SHA-256-ului înregistrat la verificare. Urcă arhiva, `.sha256` și `.verified.json` cu rclone, apoi compară copia de la distanță cu cea locală (dimensiune și o sumă de control comună). Arhivele sunt deja criptate cu GnuPG înainte să plece de pe server.
- **`poetio-heartbeat.timer`**, la fiecare 5 minute. Verifică `https://poetio.cloud/` și zilele rămase până expiră certificatul TLS (minimum 14).

Fiecare raportează la un serviciu extern de semnale (Healthchecks.io). Un eșec trimite imediat motivul, iar lipsa semnalului, de exemplu când serverul e căzut, declanșează un email după perioada de grație. Fără `/etc/poetio/external.env`, ambele timere nu fac nimic.

Destinația aleasă este Google Drive. rclone primește doar scope-ul `drive.file`, deci vede numai fișierele create de el, nu restul Drive-ului. Retenția externă este dată de `POETIO_OFFSITE_KEEP` (30 de arhive pe serverul migrat). La rularea cu retenție activă, arhivele mai vechi sunt eliminate conform configurației rclone. Verificarea raportează eșec dacă spațiul liber din Drive scade sub cel necesar pentru încă două arhive. Pentru o destinație compatibilă S3, vezi varianta comentată din `deploy/poetio-external.env.example`.

Configurare, o singură dată:

1. **Cheia arhivelor:** păstrează conținutul `/etc/poetio/backup.key` în afara serverului, de exemplu într-un manager de parole. Fără ea, nicio copie nu poate fi decriptată după pierderea serverului.
2. **Google Drive:** în terminalul VS Code conectat la server, rulează:

   ```sh
   sudo install -d -m 0700 /var/lib/poetio-offsite
   sudo rclone config create poetio-offsite drive scope=drive.file --config /var/lib/poetio-offsite/rclone.conf
   ```

   Deschide linkul `http://127.0.0.1:53682/auth?...` afișat; VS Code redirecționează portul către browserul tău. Autentifică-te cu contul Google dorit și acceptă accesul. Comanda se încheie singură când primește autorizarea. Dacă linkul nu se deschide, rulează `rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ"` pe un calculator cu browser și rclone instalat, apoi adaugă pe server `token '<rezultatul JSON>'` la comanda de mai sus.
3. **Alertele:** în Healthchecks.io creează două verificări: „Poetio backup” (perioadă 1 zi, grație 3 ore) și „Poetio site” (perioadă 5 minute, grație 10 minute). Adaugă adresa de email pentru alerte.
4. **Configurația:** copiază `deploy/poetio-external.env.example` în `/etc/poetio/external.env` (root:root, 0600) și completează cele două adrese de ping.
5. **Instalarea**, ca root (făcută pe 20 noiembrie 2026; se repetă doar după modificarea scriptului sau a unităților):

   ```sh
   install -m 0755 scripts/external-checks.py /usr/local/sbin/poetio-external
   install -m 0644 deploy/poetio-offsite.{service,timer} deploy/poetio-heartbeat.{service,timer} /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now poetio-offsite.timer poetio-heartbeat.timer
   ```

6. **Prima rulare și verificarea:** `systemctl start poetio-offsite.service poetio-heartbeat.service`, apoi `journalctl -u poetio-offsite -n 20` și `poetio-external status`. Cele două verificări trebuie să apară „up” în Healthchecks.io.

Restaurare din copia externă: descarcă arhiva și fișierul ei `.sha256` din dosarul `poetio-backups` de pe drive.google.com, sau cu rclone, autorizat pentru același cont Google (aplicația rclone vede fișierele create de ea):

```sh
rclone copy poetio-offsite:poetio-backups/ ./copii --include 'poetio-YYYYMMDDTHHMMSSZ.tar.gz.gpg*'
cd copii && sha256sum -c poetio-YYYYMMDDTHHMMSSZ.tar.gz.gpg.sha256
```

Apoi urmează procedura de restaurare de mai sus, cu cheia păstrată separat în `/etc/poetio/backup.key`.

Testele `npm run test:external` acoperă copierea într-un director și prin protocolul S3 (cu `rclone serve s3` și încărcare în mai multe părți), backupul vechi, arhiva modificată, destinația inaccesibilă, păstrarea ultimelor N copii, spațiul insuficient la destinație și verificarea site-ului.
