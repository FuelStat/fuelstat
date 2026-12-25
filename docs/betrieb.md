# Betrieb und Wartung

Updates, Datenbank-Migrationen, Datensicherung und Sicherheitsdetails einer laufenden Installation. Ersteinrichtung: [Installation](installation.md).

## Versionen und Releases

Biazu folgt [Semantic Versioning](https://semver.org/lang/de/) (`MAJOR.MINOR.PATCH`); während der Beta bleibt die Hauptversion 0. Die **einzige Quelle** der Versionsnummer ist die Datei `VERSION`. Das Frontend zeigt sie im Footer und unter „Neuigkeiten“, die API unter `GET /api/v1/health` (`version`, aus `backend/package.json`). Die CI prüft, dass alle Stellen übereinstimmen (`tests/VersionTest.php`).

- **Laufend:** Jeder PR mit sichtbarer Änderung trägt sie in `CHANGELOG.md` unter `## [Unreleased]` ein. Der CHANGELOG ist die Release-Note für Nutzer (auch in der App unter „Neuigkeiten“, GitHub-Release): **ohne SQL, Migrationen und Server-Einstellungen**. Was Betreiber beim Ausrollen tun müssen (einmalige Befehle, `.env`, nginx), steht in [`update-hinweise.md`](update-hinweise.md) unter `## [Unreleased]`.
- **Mindest-App-Version prüfen** (vor jedem Release): Versteht die zuletzt veröffentlichte App-Version alles, was sich an der API ändert (Felder, Fehlercodes wie `409 vehicle_archived`, Enums, Verhalten)? Wenn nicht, `minimum` bzw. `recommended` in `backend/src/lib/appVersions.js` anheben (die App-Version muss in `FuelStat/fuelstat-ios` schon getaggt sein) und in [`update-hinweise.md`](update-hinweise.md) vermerken: erst ausrollen, wenn die App auf den genutzten Geräten installiert ist. Das Ergebnis steht im Text des Release-PRs, auch wenn nichts zu tun ist. Ein veröffentlichtes Tag wird nicht verschoben; eine nachträgliche Anhebung ist ein Patch-Release.
- **Release vorbereiten** (setzt `VERSION`, `backend/package.json` und schließt `[Unreleased]` in `CHANGELOG.md` und `update-hinweise.md` als neue Version ab):

  ```bash
  node backend/scripts/neue-version.js 0.10.0
  ```

  Dann committen und als PR mergen.
- **Veröffentlichen und ausrollen**, erst wenn der Release-PR gemergt ist, auf dem Server im Projektordner:

  ```bash
  sudo infra/veroeffentlichen.sh 0.10.0
  ```

  Das Skript
  1. prüft, dass `main` den Release-PR enthält (`VERSION`, `backend/package.json`, Abschnitt `## [0.10.0]` im CHANGELOG) und das Tag noch frei ist oder schon auf genau diesem Commit steht, und zeigt die Mindest-App-Version aus `backend/src/lib/appVersions.js` neben der neuesten iOS-App;
  2. wartet, bis alle Checks der CI von `main` grün sind;
  3. setzt nach einer Rückfrage das Tag `v0.10.0` auf diesen Commit und pusht es (Git als Besitzer des Projektordners, braucht Push-Rechte);
  4. wartet auf den Workflow `.github/workflows/release.yml`: Er prüft Tag, `VERSION` und `CHANGELOG.md`, legt das GitHub-Release mit dem Text der Version an (0.x und Vorabversionen als „Pre-release“) und veröffentlicht das API-Image `ghcr.io/fuelstat/fuelstat-api:X.Y.Z` (#134);
  5. sichert (`fuelstat-backup.service`) und
  6. ruft `infra/ausrollen.sh 0.10.0` auf (siehe „Aktualisieren“).

  Nur prüfen, ohne Tag und Ausrollen: `sudo infra/veroeffentlichen.sh 0.10.0 --pruefen`. GitHub wird ohne Anmeldung abgefragt (öffentliches Repository); bei erreichtem Limit mit `sudo --preserve-env=GITHUB_TOKEN …`. Braucht `curl` und `python3`.

  **Ein Tag nie vor dem Merge des Release-PRs setzen:** Es stünde auf dem alten `VERSION`, der Workflow bricht ab, und es gibt weder Release noch Image (`ausrollen.sh` meldet das jetzt). Ist dabei kein GitHub-Release entstanden, das falsche Tag löschen (`git push origin :refs/tags/vX.Y.Z`, auf dem Server zusätzlich `sudo -u <besitzer> -H git tag -d vX.Y.Z`) und das Skript erneut starten. Ein veröffentlichtes Release wird nie verschoben, dann folgt ein Patch-Release.
- **Changelog-Prüfung:** Die CI (`.github/workflows/changelog.yml`) verlangt in jedem PR einen Eintrag unter `## [Unreleased]`. Für PRs ohne sichtbare Änderung das Label `kein changelog` setzen.
- **Ausrollen:** wie unter „Aktualisieren“. Unter „Neuigkeiten“ sehen Admins eine Warnung, wenn API und Frontend unterschiedliche Versionen melden (API-Image nicht neu gebaut).
- **Welche Version?** PATCH für Fehlerbehebungen, MINOR für neue Funktionen, MAJOR für Brüche (z. B. API-Änderungen, die Apps anpassen müssen). Vorabversionen: `1.0.0-rc.1`.

## Aktualisieren

Live läuft immer genau eine **veröffentlichte Version** (Tag `vX.Y.Z`) mit dem fertigen API-Image dieser Version aus der GitHub Container Registry (#134). Reihenfolge einhalten: **Migrationen vor dem Neustart der API**, sonst startet neuer API-Code gegen ein altes Schema.

### Mit dem Skript (empfohlen)

Für ein **neues Release** übernimmt `sudo infra/veroeffentlichen.sh X.Y.Z` die Schritte 1 und 2 (siehe „Versionen und Releases“). Die Schritte hier gelten für ein schon veröffentlichtes Tag, zum Zurückrollen und für Zwischenstände von `main`.

1. **Sichern** (empfohlen, vor allem wenn Migrationen anstehen), falls die Datensicherung eingerichtet ist:

   ```bash
   sudo systemctl start fuelstat-backup.service
   ```

2. **Ausrollen**, im Projektordner:

   ```bash
   sudo infra/ausrollen.sh 0.11.0
   ```

   Das Skript
   - holt die Tags und zeigt die Hinweise der Version aus [`update-hinweise.md`](update-hinweise.md), die neuen Migrationen und geänderte Beispiel-Konfigurationen (`infra/.env.example`, nginx, Backup) an und fragt, ob es weitergehen soll;
   - lädt das API-Image der Version (die alte API läuft dabei weiter);
   - stellt den Code auf das Tag um (Git läuft als Besitzer des Projektordners);
   - spielt die neuen Migrationen der Reihe nach ein – **vor** dem Neustart der API;
   - fragt bei geänderter Beispiel-Konfiguration, ob `.env` bzw. nginx nachgezogen sind (sonst Abbruch an dieser Stelle; erneut aufrufen, sobald es erledigt ist);
   - setzt `FUELSTAT_VERSION` in `infra/.env`, startet die API mit dem neuen Image, lädt PHP-FPM neu und wartet, bis `/api/v1/health` die neue Version meldet.

3. **Kontrollieren:** unter „Neuigkeiten“ erscheint für Admins keine Warnung zu unterschiedlichen Versionen.

**Zurückrollen** auf die vorige Version: `sudo infra/ausrollen.sh 0.10.0`. Migrationen bleiben eingespielt; sie sind mit dem alten API-Code verträglich.

Der Code steht danach auf dem Tag (detached HEAD). Ein bloßes `git pull` geht dort nicht und würde auch nur das PHP-Frontend aktualisieren, nicht API und Datenbank.

**Zwischenstand ausrollen** (neuester `main`, noch nicht veröffentlicht – etwa um Ergebnisse vor dem nächsten Release auf dem eigenen Server zu sehen):

```bash
sudo infra/ausrollen.sh main
```

Gleiche Reihenfolge wie oben: zeigt die neuen Commits, die Hinweise unter `[Unreleased]` in [`update-hinweise.md`](update-hinweise.md), neue Migrationen und geänderte Beispiel-Konfiguration, stellt den Code auf `main`, **baut** das API-Image aus dem Code (`FUELSTAT_VERSION=main`), spielt die Migrationen vor dem Neustart ein, startet die API und lädt PHP-FPM neu. Nachgefragt wird nur, wenn Migrationen oder Konfigurationsänderungen anstehen; ist `main` schon ausgerollt, tut das Skript nichts. Zurück auf ein Release: `sudo infra/ausrollen.sh X.Y.Z`. Ein Zwischenstand ist nicht durch ein Release geprüft – Datensicherung vorher wie oben.

**Das Image ist öffentlich?** Beim ersten Release legt GitHub das Paket `fuelstat-api` an. Unter GitHub → Organisation → Packages → `fuelstat-api` → Package settings die Sichtbarkeit auf „Public“ stellen. Bleibt es privat, braucht der Server einmalig `sudo docker login ghcr.io` mit einem Token (Recht `read:packages`).

### Von Hand oder ohne Registry

Wer einen eigenen Stand betreibt (Fork, Entwicklung) oder kein Image laden kann, baut die API wie bisher selbst. `FUELSTAT_VERSION` in `infra/.env` dann leer lassen bzw. entfernen.

1. **Sichern** (siehe oben).
2. **Code holen:** `git fetch --tags && git checkout vX.Y.Z` (oder `git pull` für den neuesten Stand von `main`).
3. **Prüfen, was zu tun ist:** die Hinweise der neuen Version(en) in [`update-hinweise.md`](update-hinweise.md) lesen und nachsehen, ob Migrationen, Beispiel-Konfigurationen oder nginx-Beispiele dazugekommen sind:

   ```bash
   git diff --stat ORIG_HEAD -- backend/database infra/.env.example infra/nginx-sicherheit.conf.example infra/nginx/fuelstat.conf.example infra/backup/backup.env.example
   ```

4. **Neue Migrationen einspielen**, der Reihe nach (siehe [Datenbank-Migrationen](#datenbank-migrationen)); die Datenbank läuft dabei weiter, die API noch mit dem alten Code:

   ```bash
   cd infra
   sudo docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ../backend/database/postgres_0NN_name.sql
   ```

5. **Konfiguration nachziehen**, falls die Hinweise es verlangen: neue Variablen aus `infra/.env.example` in `infra/.env` übernehmen, nginx-Änderungen einspielen (`sudo nginx -t && sudo systemctl reload nginx`).

6. **API neu bauen und starten, Frontend neu laden:**

   ```bash
   cd infra && sudo docker compose up -d --build   # API: neues Image mit aktuellem Code und aktuellen Paketen
   sudo systemctl reload php8.6-fpm                 # Frontend; laufende Version: systemctl list-units 'php*-fpm*'
   ```

7. **Kontrollieren:** `curl -s http://127.0.0.1:3000/api/v1/health` meldet die neue Version; unter „Neuigkeiten“ erscheint für Admins keine Warnung zu unterschiedlichen Versionen.

Hinweis: Das PHP-Frontend liegt im Repository und nutzt den neuen Code schon ab Schritt 2. Zwischen Schritt 2 und 6 also zügig arbeiten oder bei größeren Updates kurz in Kauf nehmen, dass Frontend und API nicht zusammenpassen.

## Datenbank-Migrationen

Neue Installationen brauchen keine Migrationen: `postgres_init.sql` enthält bereits alles bis einschließlich 034. Bestehende Installationen spielen alle noch fehlenden Migrationen der Reihe nach ein.

Migrationen werden entfernt, sobald alle bekannten Installationen sie eingespielt haben (während der Beta: biazu.de). Zuletzt entfernt: 002 bis 020, enthalten in `postgres_init.sql`. Eine Installation vor Version 0.11.0 lässt sich deshalb nicht mehr direkt aktualisieren; sie spielt zuerst Version 0.11.0 ein (`sudo infra/ausrollen.sh 0.11.0`, die Migrationen stehen im Tag).

| Datei | Inhalt |
|---|---|
| `postgres_021_fuels.sql` | Mehrere Kraftstoffe je Fahrzeug: Sorten am Fahrzeug und je Tank-/Ladevorgang, Bestandsdaten aus Antriebsart und Einheit (#140) |
| `postgres_022_device_sessions.sql` | Gerätesitzungen der Apps: Refresh-Tokens je Gerät (nur als Hash), Geräteliste (#117) |
| `postgres_023_push.sql` | Push-Benachrichtigungen: Geräte (`push_devices`), Kanäle je Anlass, Versandprotokoll für Push (#136) |
| `postgres_024_passkeys.sql` | Passkeys (WebAuthn): öffentliche Schlüssel je Benutzer (`user_passkeys`, #2) |
| `postgres_025_charging.sql` | Ladevorgänge: Ladeart, Ladestand vorher/nachher, Ladedauer an `fillups` (#25) |
| `postgres_026_parts.sql` | Service-Historie je Bauteil: `vehicle_parts` (eigene Bauteile), `expense_parts` (Bauteile an Einträgen), `vehicle_part_intervals` (#78) |
| `postgres_027_vehicle_status.sql` | Fahrzeug-Lebenszyklus: `vehicles.status` (aktiv, verkauft, stillgelegt), `sale_odometer_km`, `decommissioned_from`, `decommissioned_until` (#79); alle bestehenden Fahrzeuge bleiben aktiv |
| `postgres_028_residual_value.sql` | Gesamtkosten: `vehicles.residual_value` (geschätzter Restwert für den Wertverlust, #79) |
| `postgres_029_electricity_co2.sql` | CO₂ beim Laden: `vehicles.electricity_co2_factor` (eigener Faktor für Strom in kg/kWh, z. B. Ökostrom oder PV, #25) |
| `postgres_030_image_urls.sql` | Bildadressen: leert Fahrzeug- und Profilbilder, die auf fremde Server oder `javascript:`/`data:` zeigen (nur Daten, kein Schema; #196) |
| `postgres_031_registrations.sql` | Registrierung: offene Registrierungen bis zum Klick auf den Mail-Link, Protokoll der Registrierungsmails für die Grenzen, Erinnerung an unbestätigte Konten (#141, #198) |
| `postgres_032_api_metrics.sql` | Betrieb: Statistik der Anfragen und der externen Dienste als Summen je Tag, Zähler der Rate-Limits in der Datenbank (#126) |
| `postgres_033_sync.sql` | Offline-Sync: `updated_at` für Tank- und Ladevorgänge und Ausgaben (Trigger setzt es bei jeder Änderung), Protokoll gelöschter Datensätze (90 Tage), gespeicherte Antworten zum Idempotency-Key (30 Tage) (#119) |
| `postgres_034_budget.sql` | Budget je Fahrzeug: Betrag je Monat, gesamt und je Kostengruppe (#80) |

Alle Migrationen laufen in einer Transaktion und lassen sich gefahrlos ein zweites Mal ausführen. Mit `infra/ausrollen.sh` passiert das automatisch; von Hand wie unter [Aktualisieren](#von-hand-oder-ohne-registry), Schritt 4, z. B. `< ../backend/database/postgres_021_fuels.sql`.

## Tarife verwalten

Den Tarif eines Kontos ändert nur der Betreiber (#102): in der Benutzerverwaltung (Admins aus `ADMIN_USER_IDS`) oder direkt auf dem Server, auch ohne Web-Oberfläche:

```bash
cd infra
sudo docker compose exec api node scripts/tarif-setzen.js nutzer@example.org                                  # Tarif und Verlauf anzeigen
sudo docker compose exec api node scripts/tarif-setzen.js nutzer@example.org plus --bis 2027-06-30 --notiz "Tester"
sudo docker compose exec api node scripts/tarif-setzen.js nutzer@example.org free                             # zurücksetzen
```

Statt der E-Mail geht auch die Konto-ID. Jede Änderung wird mit Quelle, Zeitpunkt und Notiz in `plan_changes` protokolliert; der Verlauf steht auch unter `GET /api/v1/auth/users/:userId/plan-history`. Abgewiesene Zugriffe auf Admin-Funktionen erscheinen im API-Log (`sudo docker compose logs api | grep abgewiesen`).

## Datensicherung

`infra/backup/` enthält Sicherung und Wiederherstellung (Datenbank per `pg_dump` und hochgeladene Bilder):

1. `cp infra/backup/backup.env.example infra/backup/backup.env` und Pfade eintragen
2. Verschlüsselung (empfohlen): `age-keygen -o fuelstat-backup-key.txt`. Den **privaten** Schlüssel offline aufbewahren (z. B. im Passwortmanager), auf dem Server nur den öffentlichen Schlüssel als `BACKUP_AGE_RECIPIENT` eintragen.
3. Optional externe Kopie per `rsync`, z. B. auf eine Hetzner Storage Box (`BACKUP_REMOTE`)
4. Täglich automatisch:

   ```bash
   sudo cp infra/backup/fuelstat-backup.service infra/backup/fuelstat-backup.timer /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now fuelstat-backup.timer
   ```

   Aufbewahrung: 14 tägliche und 12 wöchentliche Sicherungen (einstellbar). Danach sind gelöschte Daten auch aus den Sicherungen verschwunden; die Datenschutzerklärung nennt dafür 90 Tage (`backup_tage` in `includes/betreiber.php`).
5. **Wiederherstellung regelmäßig testen** (spielt in eine eigene Testdatenbank ein und zählt Zeilen, ohne die echten Daten anzufassen):

   ```bash
   sudo AGE_IDENTITY=/pfad/zu/fuelstat-backup-key.txt infra/backup/fuelstat-restore.sh --test /var/backups/fuelstat/daily/fuelstat-db-….dump.age
   ```

   Im Ernstfall `--echt` statt `--test` (überschreibt die Datenbank nach Rückfrage, optional mit dem Uploads-Archiv als drittem Argument).

## Domain wechseln

Beispiel: der Umzug von `tanken.1emc.de` nach `biazu.de` (#207). Die genauen Schritte für diese Installation stehen in
[`update-hinweise.md`](update-hinweise.md) (Abschnitt der Version mit der Umbenennung). Allgemein:

1. Zertifikat für die neue Domain holen (die alte bleibt darin, solange sie weiterleitet), DNS einrichten.
2. Sichern, dann in `infra/.env` `APP_URL` auf die neue Adresse stellen; `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS` und
   `CORS_ORIGINS` nur anpassen, wenn sie ausdrücklich gesetzt sind. API neu starten (`cd infra && sudo docker compose up -d`)
   und PHP-FPM neu laden (`sudo systemctl reload php8.6-fpm`, Version wie auf dem Server).
3. nginx: `server_name` des Hauptblocks auf die neue Domain, für die alte Domain den Weiterleitungsblock aus
   `infra/nginx/fuelstat.conf.example` (Seiten 301, `/api/` 308). `sudo nginx -t && sudo systemctl reload nginx`.
4. Folgen für Nutzer: Anmeldung und Cookies gelten je Domain (einmal neu anmelden), Passkeys sind an die Domain
   gebunden und müssen neu eingerichtet werden, eine installierte Web-App (PWA) wird unter der neuen Adresse neu
   angelegt. Apps mit der alten Adresse folgen der 308-Weiterleitung der API.

## Sicherheit

- Sicherheitslücken bitte vertraulich melden, siehe [`SECURITY.md`](../SECURITY.md). Die Kontaktdaten stehen auch in `/.well-known/security.txt` (RFC 9116); deren `Expires`-Datum spätestens nach einem Jahr verlängern.
- Uploads werden anhand ihres Inhalts geprüft (nur JPEG, PNG, GIF, WebP) und unter einem zufälligen Namen mit passender Endung gespeichert.
- Rate Limiting in der API: angemeldet 600 Anfragen pro Minute je Konto, ohne Anmeldung 300 je IP, Uploads 30 und Importe 60 je 10 Minuten (Antwort `429 too_many_requests`). Die API vertraut `X-Forwarded-For` nur von lokalen bzw. privaten Adressen (nginx, Docker-Netz).
- Code-Scanning mit CodeQL über `.github/workflows/codeql.yml` (erweiterte Einrichtung, ohne `vendor/`); in den Repository-Einstellungen muss dafür die Standard-Einrichtung von CodeQL aus sein.
- Login, 2FA-Code und Passwortänderung werden nach 10 bzw. 5 Fehlversuchen für 15 Minuten gesperrt (je E-Mail-Adresse bzw. Benutzer, im Speicher der API).
- Alle Formulare sind per CSRF-Token geschützt; die Session-Cookies sind `HttpOnly` und `SameSite=Lax`.
- Öffentliche Registrierung abschalten: `REGISTRATION_ENABLED=false` in der Backend-`.env` (Admins legen Konten dann z. B. über die Datenbank an).
