# Analiza aplicației Poetio

Analiză finalizată la 1 decembrie 2026, pe sursele din `/var/www/Poetio/sursa` (commit `99e87aa`) și pe versiunea publicată pe VPS din aceeași zi (`20261201T175112Z-cautare-404-adrese`). Nu au fost modificate sursele aplicației, datele sau configurația serverului. Această analiză înlocuiește raportul din 10 septembrie 2026, care descria varianta Worker cu D1 și R2, retrasă la 23 noiembrie 2026.

**Evaluare:** Poetio este într-o stare bună pentru producție. Verificarea de tipuri, lintul și testele VPS trec integral. Securitatea la margine se confirmă pe serverul live. Nu au fost găsite defecte funcționale sau vulnerabilități. Observațiile de mai jos privesc întreținerea și au prioritate mică.

**Structură și funcționalități**

| Zonă | Implementare |
| --- | --- |
| Interfață | React 19, TypeScript, vinext/Vite, Tailwind și componente Radix/shadcn |
| Conținut | Poeme cu adrese proprii, lectură audio, galerie video cu subtitrări, cărți cu text și pagini |
| Limbi | Română, engleză, franceză, germană, spaniolă și italiană; traducere automată opțională prin API-ul Claude |
| Magazin | Coș, ofertă calculată pe server, comenzi, notificări prin email |
| Administrare | `/admin`: poeme, cărți, video, comentarii, comenzi, vizite, recuperare, stare operațională |
| Date | SQLite (WAL) în `/var/lib/poetio`; schema și migrările folosesc Drizzle |
| Găzduire | Node 24 pe `127.0.0.1:4106`, nginx cu TLS pe `poetio.cloud`, serviciu systemd izolat |
| Operare | Timere pentru backup local criptat, copie externă, heartbeat, stare, notificări, emailuri pentru comenzi, GeoIP |

**Verificări efectuate**

| Verificare | Rezultat |
| --- | --- |
| TypeScript `tsc --noEmit --incremental false` | Fără erori |
| ESLint (`npm run lint`) | Fără erori și avertismente |
| `npm run test:vps` | 168/168 trecute |
| Serviciul `poetio` | Activ; pornit în 1,19 s după publicare; nicio repornire; aproximativ 100 MB memorie |
| Timere `poetio-*` | Toate cele 7 sunt programate; nicio unitate systemd căzută |
| Backup și copie externă | Arhiva din 1 decembrie (502 MiB, criptată) există la destinația externă și corespunde copiei locale; 10 arhive păstrate |
| Interfața de ascultare a aplicației | Doar `127.0.0.1:4106`; portul nu răspunde de pe IP-ul public |
| `/admin`, `/api/poems` fără parolă | 401 |
| Cerere cu `X-Poetio-Owner` falsificat | Ignorată, 401 |
| Pagină inexistentă | 404 |
| Headere pe pagina principală | CSP cu nonce nou la fiecare cerere, HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy` |
| Erori sau avertismente în jurnalul serviciului (24 h) | Niciuna |

**Aspecte bine implementate**

- **Autentificare.** nginx verifică parola și abia apoi adaugă identitatea proprietarului. Headerul este suprascris pe orice altă cerere, deci un vizitator nu îl poate trimite. Fără `POETIO_OWNER_EMAIL`, administrarea rămâne închisă. Referințe: [poetio-app.conf](deploy/poetio-app.conf), [poetio-proxy.conf](deploy/poetio-proxy.conf), [access.ts](lib/access.ts).
- **Cereri care modifică date.** Se verifică originea, `Sec-Fetch-Site` și tipul conținutului. Corpul cererii are o limită de dimensiune. nginx refuză Server Actions și POST pe pagini înainte ca cererea să ajungă la Node.
- **Comenzi.**
  - Prețurile și stocul se recalculează pe server, iar oferta este legată de un token.
  - Stocul nu poate deveni negativ, datorită unei constrângeri SQL.
  - Retrimiterea aceleiași comenzi nu o dublează.
  - Comenzile sunt limitate pe IP, pe email sau telefon, pe oră și pe zi.
  - Cheia de acces a clientului este comparată în timp constant.
  - Referință: [shop.ts](db/shop.ts).
- **Injecții.** Interogările SQL sunt parametrizate. Programele externe (ffmpeg, pdftoppm, tesseract) sunt apelate cu `execFile`, fără shell. Datele structurate JSON-LD sunt escapate prin `safeJsonLd`.
- **Media.** Imaginile sunt validate pe server: se citesc metadatele, apoi se decodează cu limită de pixeli și timp. Audio, video și PDF au validatoare dedicate. Fișierele autorizate sunt servite de nginx.
- **Izolarea serviciului.** Unitatea systemd folosește `ProtectSystem=strict`, nu are capabilități și are filtru de apeluri de sistem. Scrierea este permisă doar în directorul de date.
- **Publicare.** Fiecare versiune este construită și testată în CI și are hash verificat. Versiunea anterioară rămâne disponibilă pentru revenire. Rezultatele activării se păstrează în `publicari/`.

**Constatările din septembrie 2026 sunt rezolvate**

1. **Traducerea rămasă asociată unui original schimbat.** Fiecare traducere are acum proveniență, cu originea și hash-ul originalului, deci o traducere veche este marcată ca depășită. Referință: [translation-provenance.ts](lib/translation-provenance.ts).
2. **Compilarea eșua din cauza permisiunilor.** Scripturile de compilare Sites nu mai există. `build:vps` rulează prin Node.
3. **Copia media era incompletă.** Fișierele media sunt locale și incluse în backupul criptat verificat.
4. **Autentificarea depindea de Sites.** Acum o face nginx, cu parolă, iar aplicația ascultă doar local.
5. **Lintul nu trecea.** Acum trece fără erori.
6. **Validarea imaginilor pe server era parțială.** Serverul decodează imaginea și aplică limită de pixeli. Referințe: [image-decoder.mjs](server/image-decoder.mjs), [image-renderer.mjs](server/image-renderer.mjs).

**Observații pentru întreținere (prioritate mică)**

1. **Headerul vechi de identitate.** [poetio-proxy.conf](deploy/poetio-proxy.conf) trimite identitatea și sub numele vechi, `oai-authenticated-user-email`, pentru revenirea la versiuni de dinainte de decembrie 2026. Linia trebuie scoasă când `releases/` nu mai conține astfel de versiuni. La data analizei, toate cele cinci versiuni păstrate sunt din 1 decembrie. Nu s-a putut verifica dacă cea mai veche (`20261201T014427Z-fara-bold`) mai folosește numele vechi.
2. **Portul 8096.** [poetio.nginx.conf](deploy/poetio.nginx.conf) definește accesul prin IP pe portul 8096, dar pe server nu ascultă nimic pe acest port. Fie configurația a fost scoasă intenționat și fișierul poate fi retras, fie trebuie reactivată.
3. **Memoria la backup.** Backupul din 1 decembrie a folosit la vârf 1,9 GB de memorie, pe un server cu 7,6 GB. Valoarea trebuie urmărită pe măsură ce crește colecția media.
4. **Limita de comenzi pe IP.** Limita din aplicație este păstrată în memorie și se resetează la repornire. Expunerea este mică, deoarece nginx și limitele din baza de date rămân active.
5. **Fișiere mari.** [poem-admin.tsx](app/admin/poem-admin.tsx) are 1.422 de linii, iar [book-admin.tsx](app/admin/carti/book-admin.tsx) are 980. Împărțirea lor pe secțiuni ar ușura modificările ulterioare.
6. **Documentația.** La rădăcina proiectului sunt 22 de fișiere Markdown. Un folder `docs/` și un index în README ar face mai ușor de găsit documentul potrivit.

**Ce nu a fost verificat**

- Conținutul directorului `/var/lib/poetio` (fără drept de citire pentru utilizatorul analizei).
- Testele Playwright (`npm run test:e2e`) și aspectul în browser.
- Un flux complet de administrare sau de comandă pe site-ul publicat.
- Performanța pe dispozitive reale. Timpul de răspuns măsurat pe server pentru pagina principală a fost de aproximativ 34 ms.
