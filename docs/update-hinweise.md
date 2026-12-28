# Update-Hinweise für Betreiber

Was beim Ausrollen einer Version zu tun ist, soweit es über `sudo infra/ausrollen.sh X.Y.Z` hinausgeht: einmalige Befehle, Einstellungen in `infra/.env`, nginx. Das ist Sache der Betreiber und steht deshalb **nicht** in den Release-Notes (`CHANGELOG.md`), die auch Nutzer lesen.

- Das Skript `infra/ausrollen.sh` zeigt vor dem Ausrollen den Abschnitt der Version (bzw. `[Unreleased]` bei `main`) aus dieser Datei, spielt **neue Migrationen selbst ein** (vor dem API-Neustart) und weist auf geänderte Beispiel-Konfiguration hin. Migrationen und ihr manuelles Einspielen stehen in [`betrieb.md`](betrieb.md#datenbank-migrationen); hier gehören sie nur hin, wenn zusätzlich etwas zu beachten ist.
- Neue Einträge in einem PR kommen unter `## [Unreleased]`. `node backend/scripts/neue-version.js X.Y.Z` schließt den Abschnitt beim Release ab (wie im CHANGELOG).
- Vor jedem Ausrollen: sichern (`sudo systemctl start fuelstat-backup.service`).

## [Unreleased]

## [0.17.0] - 2026-12-28

- **Android-App: `assetlinks.json` (#194).** Die API liefert `/.well-known/assetlinks.json` aus; nginx muss die Datei an
  die API weiterleiten. Im `server`-Block der App, vor `location ^~ /api/v1/`, ergänzen (Beispiel in
  `infra/nginx/fuelstat.conf.example`):

  ```nginx
  location = /.well-known/assetlinks.json {
      proxy_pass http://127.0.0.1:3000;
      proxy_set_header Host $host;
  }
  ```

  Danach prüfen, neu laden und testen (erwartet: JSON mit `de.biazu.app`, ohne Weiterleitung):

  ```bash
  sudo nginx -t && sudo systemctl reload nginx
  curl -si https://biazu.de/.well-known/assetlinks.json | head -20
  ```

  Ohne Eintrag in `infra/.env` gilt die offizielle App. Eigene Builds (z. B. Debug) zusätzlich über `ANDROID_APPS`
  (siehe `infra/.env.example`), dann die API neu starten.

- **Besucherzählung (optional).** Wer eine eigene GoatCounter-Instanz hat, trägt ihre Zähladresse im PHP-Block der
  nginx-Konfiguration ein (Beispiel in `infra/nginx/fuelstat.conf.example`):

  ```nginx
  fastcgi_param FUELSTAT_GOATCOUNTER https://statistik.example.de/count;
  ```

  Danach prüfen und neu laden:

  ```bash
  sudo nginx -t && sudo systemctl reload nginx
  ```

  Gezählt werden nur öffentliche Seiten; die Datenschutzerklärung zeigt den Absatz „Besucherzählung“ von selbst. In
  GoatCounter unter Settings die eigene Adresse (biazu.de) als erlaubte Herkunft eintragen, falls die Instanz das prüft.

- **Mindest-App-Version Android 0.2.0.** Erst ausrollen, wenn auf allen eigenen Android-Geräten die App 0.2.0 oder neuer installiert ist; ältere Entwicklungsstände bekommen danach 426 und zeigen den Hinweis zum Aktualisieren. Empfohlen ist 0.2.1 (neue App-ID `de.biazu.app`): 0.2.0 zeigt nach dem Ausrollen „Update verfügbar“; die neue Version wird zusätzlich installiert, danach die alte entfernen.

## [0.16.2] - 2026-12-28

## [0.16.1] - 2026-12-25

## [0.16.0] - 2026-12-25

- **nginx: Komprimierung und Zeichensatz (#247).** Im Beispiel `infra/nginx/fuelstat.conf.example` stehen neu
  `gzip`-Zeilen (CSS, JS, JSON, SVG, Texte), im Snippet `infra/nginx-sicherheit.conf.example` `charset utf-8` für
  `/llms.txt` und `/robots.txt`. In die eigene Konfiguration übernehmen, dann prüfen und neu laden:

  ```bash
  sudo nginx -t
  ```
  ```bash
  sudo systemctl reload nginx
  ```

- **Betrieb und Rate-Limits (#126):** Optional in `infra/.env` Tages-Kontingente für die Suchen setzen,
  `TANKERKOENIG_DAILY_LIMIT` und `OCM_DAILY_LIMIT` (ohne Wert unbegrenzt), danach API neu starten. Die Zähler der
  Rate-Limits liegen jetzt in der Datenbank (Migration 032); `RATE_LIMIT_GLOBAL_PER_MINUTE` (Standard 3000) begrenzt
  die ganze API. Die Statistik steht im Admin-Bereich unter „Betrieb“. Neu einstellbar sind auch die Grenzen je Konto bzw. je IP und Minute:
  `RATE_LIMIT_API_PER_MINUTE` (Standard 600) und `RATE_LIMIT_API_ANON_PER_MINUTE` (Standard 300).

- **Adminer läuft nicht mehr dauerhaft (#199).** Er steht jetzt im Compose-Profil `tools`. Der laufende Container bleibt
  nach dem Ausrollen stehen, bis er entfernt wird. Im Ordner `infra`:

  ```bash
  sudo docker compose --profile tools rm -sf adminer
  ```

  Bei Bedarf starten und danach wieder stoppen:

  ```bash
  sudo docker compose --profile tools up -d adminer
  ```
  ```bash
  sudo docker compose --profile tools stop adminer
  ```

- **`POSTGRES_PASSWORD` ist Pflicht (#199).** Das Beispiel enthält keinen Platzhalter mehr; ohne Wert startet die
  Datenbank nicht. `ausrollen.sh` warnt, wenn in `infra/.env` noch `ein-starkes-passwort` steht. Dann das Passwort in
  der Datenbank und in `infra/.env` (auch `DATABASE_URL`) gemeinsam ändern und die API neu starten.
- **PostgreSQL-Image fest auf `15.20-alpine` (#199).** Das ist dieselbe Hauptversion, nur ohne gleitendes Tag; das
  Ausrollen lädt das Image einmal neu.
- **`/health` antwortet mit 503, wenn die Datenbank nicht erreichbar ist (#236).** Externe Überwachung (z. B. Uptime
  Kuma) meldet dann auch einen Ausfall der Datenbank.

## [0.15.0] - 2026-12-01

- **Umbenennung in Biazu, neue Adresse biazu.de (#207), nur tanken.1emc.de:** `biazu.de` und `www.biazu.de` zeigen
  schon auf den Server, das Zertifikat `tanken.1emc.de` enthält beide Namen (DNS-Prüfung über Cloudflare). Danach
  leitet `tanken.1emc.de` dauerhaft weiter: Seiten mit 301, die API mit 308 (POST und PATCH behalten ihren Inhalt).
  Im Projektordner `/srv/www/tanken.1emc.de/public`, in dieser Reihenfolge:

  1. Sichern: `sudo systemctl start fuelstat-backup.service`
  2. Ausrollen: `sudo infra/veroeffentlichen.sh X.Y.Z` (bzw. `sudo infra/ausrollen.sh X.Y.Z`). Die Frage, ob `.env`
     und nginx nachgezogen sind, mit Ja beantworten; das folgt in den Schritten 3 bis 6.
  3. `infra/.env` anpassen. Wo die alte Adresse vorkommt: `sudo grep -n "1emc" infra/.env`
     - `APP_URL=https://biazu.de` (Links in Mails und Push, Passkeys).
     - `WEBAUTHN_RP_ID` und `WEBAUTHN_ORIGINS` nur, wenn sie gesetzt sind: am besten löschen (dann gilt `APP_URL`) oder
       `WEBAUTHN_RP_ID=biazu.de` und `WEBAUTHN_ORIGINS=https://biazu.de` setzen.
     - `CORS_ORIGINS`, `VAPID_SUBJECT` und `FEEDBACK_EMAIL`, falls sie `tanken.1emc.de` enthalten.
     - Mail-Absender: Er steht nicht in `.env`, sondern beim Konto mit dem Standard-Mailserver unter Profil →
       Benachrichtigungen → „Absender“. Nur ändern, wenn er die alte Domain enthält.
     - `APP_NAME` nicht setzen (Standard Biazu).
  4. API neu starten und PHP-FPM neu laden:

     ```bash
     (cd infra && sudo docker compose up -d)
     sudo systemctl reload php8.6-fpm   # Version wie auf dem Server: systemctl list-units 'php*-fpm*'
     ```

  5. nginx (`/etc/nginx/sites-enabled/tanken.1emc.de.conf`, vorher sichern:
     `sudo cp -a /etc/nginx/sites-available /root/nginx-sites-backup-$(date +%F)`):
     - Im `server`-Block für 443 der App `server_name biazu.de;` (statt `tanken.1emc.de biazu.de`). Der Block für
       Port 80 und die Weiterleitung `www.biazu.de` → `https://biazu.de$request_uri` bleiben, wie sie sind.
     - Neuer Block für die alte Domain (`listen`-Zeilen wie im Block der App, ohne `http2`, siehe #231):

       ```nginx
       server {
           listen 443 ssl;
           server_name tanken.1emc.de;

           ssl_certificate     /etc/letsencrypt/live/tanken.1emc.de/fullchain.pem;
           ssl_certificate_key /etc/letsencrypt/live/tanken.1emc.de/privkey.pem;
           client_max_body_size 20m;

           location /api/ { return 308 https://biazu.de$request_uri; }
           location /     { return 301 https://biazu.de$request_uri; }
       }
       ```

  6. Prüfen und laden: `sudo nginx -t && sudo systemctl reload nginx`
  7. Prüfen:

     ```bash
     curl -sI https://tanken.1emc.de/ | head -3                     # 301, location: https://biazu.de/
     curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -X POST https://tanken.1emc.de/api/v1/auth/login   # 308 https://biazu.de/api/v1/auth/login
     curl -s https://biazu.de/api/v1/health                         # {"status":"healthy",…} mit dem neuen Namen
     ```

  **Was Nutzer merken:** Alle werden einmal abgemeldet (Cookies gelten je Domain). Passkeys sind an die Domain
  gebunden und müssen unter biazu.de neu eingerichtet werden; die Anmeldung mit Passwort geht weiter. Eine auf dem
  Home-Bildschirm installierte Web-App muss neu angelegt werden (ein Hinweis nach der Anmeldung erklärt es), dort
  ist auch Push neu einzuschalten. Die iOS-App 0.2.x spricht weiter mit `tanken.1emc.de` und folgt der 308-Weiterleitung.
  **Schlägt in der App das Speichern fehl,** die API unter der alten Domain vorerst nicht umleiten, sondern weiter
  bedienen, bis die iOS-App auf biazu.de umgestellt ist (FuelStat/fuelstat-ios#85). Dazu im Block oben
  `location /api/ { return 308 … }` ersetzen durch:

  ```nginx
  location ^~ /api/v1/ {
      proxy_pass http://127.0.0.1:3000;
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $remote_addr;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
      proxy_hide_header X-Content-Type-Options;
      proxy_hide_header X-Frame-Options;
      proxy_hide_header Strict-Transport-Security;
      proxy_hide_header Referrer-Policy;
  }
  ```

  Danach wieder `sudo nginx -t && sudo systemctl reload nginx`; die zweite `curl`-Prüfung zeigt dann keine 308 mehr.
- **Andere Installationen (selbst gehostet):** Nur der Name ändert sich, Adresse und Passkeys bleiben. Nichts zu tun.
  Wer einen anderen Namen als „Biazu“ zeigen will, setzt `APP_NAME` in `infra/.env` (API) und
  `fastcgi_param APP_NAME …;` im PHP-Block von nginx (Oberfläche), siehe `infra/.env.example` und
  `infra/nginx/fuelstat.conf.example`. Wer selbst die Domain wechselt: `docs/betrieb.md`, „Domain wechseln“.
- **nginx, HTTP/2 abschalten (CVE-2026-123007, #231):** Ein Fehler in nginx mit HTTP/2 kann den Server abstürzen lassen
  oder Schlimmeres. Behoben ist er ab dem Paket **nginx 1.30.6-4**. Ältere Debian-Versionen bekommen den Fix als
  Sicherheitsupdate ihrer eigenen Version (z. B. `1.22.1-9+deb12uN`); ob es das schon gibt, zeigt der
  [Debian Security Tracker](https://security-tracker.debian.org/tracker/CVE-2026-123007). Welche Version läuft:
  `dpkg-query -W -f='${Version}\n' nginx`. Ohne Fix HTTP/2 auf dem Server abschalten (hinter Cloudflare merkt das
  niemand). Vorher sichern, dann `http2` aus den `listen`-Zeilen entfernen bzw. `http2 on;` auskommentieren:

  ```bash
  sudo cp -a /etc/nginx/sites-available /root/nginx-sites-backup-$(date +%F)
  sudo sed -i -E 's/(listen [^;]*) http2;/\1;/; s/^(\s*)http2 on;/\1# http2 on;/' /etc/nginx/sites-available/*
  sudo grep -rn "http2" /etc/nginx/sites-enabled/ /etc/nginx/nginx.conf
  sudo nginx -t && sudo systemctl reload nginx
  ```

  `grep` darf danach nur auskommentierte Zeilen zeigen. Liefert `apt` den Fix:
  `sudo apt update && sudo apt install --only-upgrade nginx nginx-common && sudo nginx -t && sudo systemctl restart nginx`.
  Hinter Cloudflare zusätzlich die Firewall auf die Cloudflare-Adressen beschränken (`docs/installation.md`,
  „Hinter Cloudflare“).
- **Registrierung (#141, #198):** Mit Mailserver entsteht ein neues Konto erst mit dem Link aus der Mail. Unbestätigte
  Konten von früher bekommen beim ersten stündlichen Lauf nach dem Ausrollen eine Erinnerung und werden frühestens
  2 Tage danach gelöscht (Admins aus `ADMIN_USER_IDS` nie). Wie viele das betrifft:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) AS unbestaetigt, count(*) FILTER (WHERE created_at < now() - interval '"'"'5 days'"'"') AS werden_erinnert FROM users WHERE email_verified_at IS NULL"'
  ```

  Wer das nicht will: `ACCOUNT_CLEANUP_ENABLED=false` in `infra/.env`. Neue Grenzen (Standardwerte passen meist):
  `REGISTER_LIMIT_PER_HOUR`, `REGISTER_LIMIT_PER_DAY`, `REGISTER_MAILS_PER_ADDRESS_PER_DAY`, `REGISTER_MAILS_PER_HOUR`
  (siehe `infra/.env.example`). **Hinter Cloudflare vorher prüfen**, dass nginx die echte Besucher-IP weitergibt
  (`real_ip`, siehe `docs/installation.md`), sonst teilen sich alle Besucher die Grenze je IP:
  `sudo grep -rn "real_ip_header\|set_real_ip_from" /etc/nginx/ | head -3` muss Treffer zeigen.
- **iOS-App:** Apps vor 0.2.3 bekommen bei der Registrierung bis auf Weiteres die alte Antwort. Sobald iOS 0.2.3
  installiert ist, hebt ein späteres Release die Mindest-App-Version an (FuelStat/fuelstat-ios#89).

## [0.14.0] - 2026-11-18

- **Textgrenzen (#197):** Die API nimmt Freitexte nur noch bis zu einer Länge an (Fahrzeugname, Marke, Modell, Benutzername 100; Tankstelle/Ort/Anbieter 200; Beschreibung 2000). Vorhandene längere Werte bleiben lesbar, lassen sich aber erst nach dem Kürzen wieder speichern. Ob es solche Werte gibt (erwartet: überall 0):

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT (SELECT count(*) FROM vehicles WHERE length(name) > 100 OR length(brand) > 100 OR length(model) > 100) AS fahrzeuge, (SELECT count(*) FROM users WHERE length(username) > 100) AS konten, (SELECT count(*) FROM fillups WHERE length(station) > 200) AS tanken, (SELECT count(*) FROM expenses WHERE length(vendor) > 200 OR length(description) > 2000) AS ausgaben"'
  ```

- **Eigene Fehlerseiten (#211), nginx anpassen:** Damit statt „404 Not Found – nginx“ die Seite im Aussehen der App
  erscheint, im `server`-Block für 443 (vor `location / {`) diese Zeilen ergänzen, wie in
  `infra/nginx/fuelstat.conf.example`:

  ```nginx
  error_page 403 /pages/fehler.php?code=403;
  error_page 404 /pages/fehler.php?code=404;
  error_page 500 502 503 504 /fehler.html;
  location = /fehler.html { internal; }
  ```

  Danach prüfen und neu laden: `sudo nginx -t && sudo systemctl reload nginx`. Test: `https://<domain>/gibtsnicht.php`
  zeigt „Seite nicht gefunden“ mit Status 404 (`curl -sI https://<domain>/gibtsnicht.php | head -1`). Fehler, die die API
  unter `/api/v1/` meldet, bleiben JSON.

- Migration `030_image_urls` (spielt `infra/ausrollen.sh` vor dem Neustart der API ein) leert Fahrzeug- und Profilbilder, die auf fremde Server oder `javascript:`/`data:` zeigen (#196). Wer vorher sehen will, ob es solche Einträge gibt (erwartet: 0):

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT (SELECT count(*) FROM vehicles WHERE image_url ~ '"'"'^\s*([A-Za-z][A-Za-z0-9+.-]*:|//)'"'"') AS fahrzeuge, (SELECT count(*) FROM users WHERE profile_image_url ~ '"'"'^\s*([A-Za-z][A-Za-z0-9+.-]*:|//)'"'"') AS profile"'
  ```

## [0.13.1] - 2026-11-17

- Nichts Besonderes: sichern (`sudo systemctl start fuelstat-backup.service`), dann `sudo infra/ausrollen.sh 0.13.1`. Das Skript spielt die neue Migration `029_electricity_co2` vor dem Neustart der API ein (eine neue, leere Spalte; mit dem alten API-Code verträglich). Die Mindest-App-Version bleibt bei iOS 0.2.2.

## [0.13.0] - 2026-11-15

- **Erst ausrollen, wenn die iOS-App 0.2.2 auf allen genutzten Geräten installiert ist:** Die Mindestversion für iOS steigt von 0.2.0 auf 0.2.2 (`backend/src/lib/appVersions.js`); Apps darunter bekommen danach nur noch „Update nötig“ (426). Prüfen nach dem Ausrollen: `curl -s https://<domain>/api/v1/health` zeigt `"minimum_version":"0.2.2"` bei `ios`.

- Sichern (`sudo systemctl start fuelstat-backup.service`), dann ausrollen.

- Einmalig Orte „null“ aufräumen, die das Bearbeiten ohne Ort früher geschrieben hat:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE fillups SET station = NULL WHERE station = '"'"'null'"'"'"'
  ```

- Migration `024_passkeys` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich). Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_024_passkeys.sql
  ```

- Migration `025_charging` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich, bestehende Einträge bleiben unverändert). Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_025_charging.sql
  ```

- Migration `026_parts` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich, bestehende Einträge bleiben unverändert). Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_026_parts.sql
  ```

- Migration `027_vehicle_status` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich, alle Fahrzeuge bleiben aktiv). Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_027_vehicle_status.sql
  ```

- Migration `028_residual_value` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich). Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_028_residual_value.sql
  ```

- Die neuen Grenzen für aktive und archivierte Fahrzeuge (Free 1+1, Plus 5+5, Flotte 25+25) gelten erst mit `PLAN_LIMITS_ENABLED=true`; bis dahin ändert sich beim Ausrollen nichts.

- Passkeys brauchen `APP_URL` mit `https://` in `infra/.env` (oder `WEBAUTHN_RP_ID`/`WEBAUTHN_ORIGINS`, siehe `infra/.env.example`). Prüfen: `curl -s https://<domain>/api/v1/health` zeigt `"passkeys_enabled":true`.

## [0.12.2] - 2026-11-13

- Erst ausrollen, wenn die iOS-App 0.2.0 auf allen genutzten Geräten installiert ist: App-Versionen darunter erhalten danach nur noch „Update nötig“.

## [0.12.1] - 2026-11-13

- Migration `022_device_sessions` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich). Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_022_device_sessions.sql
  ```

- Migration `023_push` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst; mit dem alten API-Code verträglich). „Kilometerstand nachtragen“ per E-Mail übernimmt die bisherige Einstellung der Termin-Erinnerungen. Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_023_push.sql
  ```

- **Für Push** (optional) einmal VAPID-Schlüssel erzeugen, die drei Zeilen in `infra/.env` eintragen (`VAPID_SUBJECT` mit eigener Kontaktadresse) und die API neu starten. Ohne Schlüssel bleibt Push aus:

  ```bash
  cd infra
  sudo docker compose exec api node scripts/vapid-schluessel.js
  sudo docker compose up -d
  ```

## [0.12.0] - 2026-11-12

- **iOS-App mitaktualisieren** (#160): Die Listen der API haben ein neues Format; ältere Builds der App zeigen danach keine Fahrzeuge und Einträge mehr. Die App aus `main` von FuelStat/fuelstat-ios neu auf das Gerät spielen.
- **Nur von 0.11.0 aus:** Die Migrationen bis 020 sind entfernt. Ältere Installationen spielen zuerst 0.11.0 ein.
- Vor dem Update prüfen, dass alle 2FA-Schlüssel verschlüsselt sind (die Umwandlung beim Start entfällt); das Ergebnis muss `0` sein:

  ```bash
  cd infra
  echo "SELECT COUNT(*) FROM users WHERE mfa_secret IS NOT NULL AND mfa_secret NOT LIKE 'v1:%';" | sudo docker compose exec -T db sh -c 'psql -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
  ```

- Migration `021_fuels` einspielen, **bevor** die API neu startet (macht `infra/ausrollen.sh` selbst). Sie ist mit dem alten API-Code verträglich: Trigger setzen die Sorte für Einträge, die der alte Code bis zum Neustart noch anlegt. Von Hand:

  ```bash
  cd infra
  sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_021_fuels.sql
  ```

## [0.11.0] - 2026-11-09

- **Ab dieser Version mit dem Skript ausrollen** (#134): `sudo infra/ausrollen.sh 0.11.0` im Projektordner. Es spielt die Migrationen 017, 018, 019 und 020 selbst vor dem Neustart der API ein. Beim ersten Mal steht das Skript erst nach `git pull` bzw. `git fetch --tags && git checkout v0.11.0` zur Verfügung. Von Hand: Migrationen einspielen, **bevor** die API neu startet:
  `cd infra && for m in 017_email_verification 018_vehicle_sharing 019_trips 020_password_resets; do sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_$m.sql; done`
- **Image öffentlich stellen:** Nach dem ersten Release unter GitHub → FuelStat → Packages → `fuelstat-api` → Package settings die Sichtbarkeit auf „Public“ stellen (sonst `sudo docker login ghcr.io` auf dem Server).
- **Nutzungsbedingungen einschalten:** in `infra/.env` `TERMS_VERSION=2026-11-09` setzen (Text: `includes/nutzungsbedingungen_text.php`, Betreiberangaben aus `includes/betreiber.php`). Ohne den Eintrag gibt es keine Zustimmung.
- **Links in Mails:** Bestätigungs- und Einladungsmails verlinken auf `APP_URL` (in `infra/.env`, z. B. `APP_URL=https://tanken.1emc.de`); ohne `APP_URL` enthalten sie nur den Code bzw. den Hinweis auf die Anmeldung. E-Mail-Bestätigung abschalten: `EMAIL_VERIFICATION=false`.
- Im Repository einmal das Label `kein changelog` anlegen (für PRs ohne sichtbare Änderung).

## [0.10.0] - 2026-11-08

- **Vor dem `git pull`** die API-Keys umziehen, sonst bricht der Pull wegen `api/ocm.key` ab: Tankerkönig-Key (aus `api/key.key`) als `TANKERKOENIG_API_KEY` und Open-Charge-Map-Key (aus `api/ocm.key`) als `OCM_API_KEY` in `infra/.env` eintragen; danach `git update-index --no-skip-worktree api/ocm.key && git checkout -- api/ocm.key`. Nach dem Ausrollen `api/key.key` löschen.
- Migration einspielen, **bevor** die API neu startet: `cd infra && sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_015_plan_changes.sql`
- Migration einspielen, **bevor** die API neu startet: `cd infra && sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_016_mfa_last_counter.sql`
- Läuft die Seite hinter Cloudflare: in nginx `real_ip` für die Cloudflare-Adressen einrichten (siehe `docs/installation.md`, „Hinter Cloudflare“), damit Login-Sperren je IP nicht viele Nutzer gemeinsam treffen. Ohne Cloudflare ist nichts zu tun.

## [0.9.1] - 2026-11-06

- Für die Tankstellensuche in den Apps den Tankerkönig-Key als `TANKERKOENIG_API_KEY` in `infra/.env` eintragen (derselbe wie in `api/key.key`) und die API neu starten.
- Auf bestehenden Installationen die Git-Adresse umstellen: `git remote set-url origin https://github.com/FuelStat/fuelstat.git` (die alte Adresse leitet GitHub vorerst weiter).

## [0.9.0] - 2026-11-06

- Datenbank auf Stand Migration 014 bringen (`docs/betrieb.md`)
- Einmalig vorhandene Bilder umstellen: `sudo docker compose exec api node scripts/bilder-optimieren.js`
- nginx: `/uploads/` sperren, `FUELSTAT_API_BASE_URL` direkt auf `127.0.0.1:3000` setzen (`docs/installation.md`)
