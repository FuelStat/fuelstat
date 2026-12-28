# Biazu V2 API

Base URL: https://biazu.de/api/v1 (früher https://tanken.1emc.de/api/v1, leitet mit 308 weiter)  
Content-Type: application/json (Uploads: multipart/form-data)  
Auth: Bearer JWT (Authorization Header), Token gilt 7 Tage

Maschinenlesbare Beschreibung: `docs/openapi.1.0.0.yaml`.

## Übersicht aller Endpunkte

Pfade relativ zu `/api/v1`. „Auth“: ohne = öffentlich, ✓ = angemeldet, Admin = nur `ADMIN_USER_IDS`, Selbst/Admin = eigenes Konto oder Admin.

**Listen kommen seitenweise** (#160) als `{ "data": [...], "pagination": {...} }` mit `?page=` und `?per_page=` (Standard 25, höchstens 100), siehe [Listen seitenweise laden](#listen-seitenweise-laden).

| Methode | Pfad | Auth | Zweck |
|---|---|---|---|
| GET | `/health` | – | Healthcheck mit Prüfung der Datenbank (503, wenn sie nicht antwortet, #236), enthält `database`, `version`, `registration_enabled`, `beta_phase`, `terms_version`, `apps` (Mindest-App-Version, #118) und `passkeys_enabled` (#2) |
| GET | `/db-ping` | – | Datenbank erreichbar? |
| GET | `/whoami` | ✓ | Eigenes Konto inkl. `is_admin`, `beta_tester`, Tarif und Rechte, `email_verified`, `pending_invitations`, `terms` |
| POST | `/auth/register` | – | Registrieren: mit Mailserver 202 (Konto erst mit dem Link aus der Mail, #141), sonst Konto anlegen mit Token |
| POST | `/auth/login` | – | Anmelden (bei 2FA: `mfa_required` + `mfaToken`) |
| POST | `/auth/login/mfa` | – | Zweiter Schritt mit 2FA-Code |
| POST | `/auth/passkeys/login/options` | – | Anmelden mit Passkey, Schritt 1: WebAuthn-Optionen (#2) |
| POST | `/auth/passkeys/login` | – | Anmelden mit Passkey, Schritt 2: liefert Token wie `/auth/login` |
| GET | `/auth/passkeys` | ✓ | Eigene Passkeys |
| POST | `/auth/passkeys/register/options` | ✓ | Passkey anlegen, Schritt 1 (aktuelles Passwort nötig) |
| POST | `/auth/passkeys/register` | ✓ | Passkey anlegen, Schritt 2 |
| PATCH · DELETE | `/auth/passkeys/:passkeyId` | ✓ | Passkey umbenennen bzw. entfernen |
| POST | `/auth/verify-email` | – | E-Mail-Adresse mit dem Token aus der Mail bestätigen (#135), legt bei einer offenen Registrierung das Konto an (#141) |
| POST | `/auth/resend-verification` | ✓ | Bestätigungsmail erneut senden |
| POST | `/auth/accept-terms` | ✓ | Nutzungsbedingungen zustimmen (`version`) |
| POST | `/auth/forgot-password` | – | Link zum Zurücksetzen des Passworts anfordern (#141) |
| POST | `/auth/reset-password` | – | Neues Passwort mit dem Token aus der Mail setzen |
| POST | `/auth/refresh` | ✓ | Anmeldung verlängern (Web-App): neues Token (7 Tage), höchstens 90 Tage nach dem letzten Login |
| POST | `/auth/session/refresh` | – | Apps: Refresh-Token gegen neues Token-Paar tauschen (#117) |
| GET | `/auth/sessions` | ✓ | Angemeldete Apps (Gerätesitzungen) des eigenen Kontos |
| DELETE | `/auth/sessions/:sessionId` | ✓ | Ein Gerät abmelden; `current` = dieses Gerät |
| POST | `/auth/password` | ✓ | Passwort ändern, widerruft alle Tokens und Gerätesitzungen |
| POST | `/auth/mfa/setup` · `/enable` · `/disable` | ✓ | 2FA einrichten, aktivieren, abschalten |
| GET | `/auth/users` | Admin | Alle Benutzer mit Aktivität und Anzahl der Einträge, Filter `active_days` |
| GET · PATCH · DELETE | `/auth/users/:userId` | Selbst/Admin | Konto lesen, `email`/`username`/`profileImageUrl` ändern, löschen |
| PUT | `/auth/users/:userId/beta` | Admin | Beta-Tester setzen |
| PUT | `/auth/users/:userId/plan` | Admin | Tarif setzen (`plan`, optional `planUntil`) |
| PUT | `/auth/plans` | Admin | Tarif für mehrere Konten (`userIds`, `plan`, optional `planUntil`) |
| GET | `/auth/users/:userId/plan-history` | Admin | Verlauf der Tarifänderungen eines Kontos |
| POST | `/auth/users/:userId/revoke-all` | Selbst/Admin | Auf allen Geräten abmelden |
| GET | `/auth/tokens` | ✓ | Gesperrte Tokens (Admin: alle) |
| POST | `/auth/tokens/revoke` | ✓ | Ein Token sperren (Abmelden) |
| GET · PUT | `/auth/mail-settings` | ✓ | E-Mail-Einstellungen |
| POST | `/auth/mail-settings/test` · `/send-now` | ✓ | Test-Mail, Erinnerungen bzw. Bericht sofort |
| GET · PUT | `/notifications/preferences` | ✓ | Kanäle je Anlass (E-Mail, Push), Vorlauf für Termine (#136) |
| GET | `/push/config` | ✓ | Push auf diesem Server aktiv? Öffentlicher VAPID-Schlüssel |
| GET · POST · DELETE | `/push/devices` | ✓ | Geräte für Push: auflisten, anmelden, per Adresse abmelden |
| DELETE | `/push/devices/:deviceId` | ✓ | Gerät abmelden |
| POST | `/push/test` | ✓ | Testnachricht an die eigenen Geräte |
| GET · POST | `/vehicles` | ✓ | Fahrzeuge auflisten, anlegen |
| GET | `/fuels` | – | Kraftstoffsorten und Energiearten, Vorschlag je Antriebsart (#140) |
| GET | `/sync/changes` | ✓ | Offline-Sync: Änderungen und Löschungen seit `since` (#119) |
| GET · PATCH · DELETE | `/vehicles/:vehicleId` | ✓ | Fahrzeug lesen, ändern, löschen (samt Einträgen) |
| GET | `/vehicles/:vehicleId/stats` | ✓ | Tachostand, Ø Preis, Verbrauchsabschnitte, Trend je Einheit und je Energieart |
| GET | `/vehicles/:vehicleId/costs?year=` | ✓ | Kosten: Summen, Kosten pro km, laufender Monat, Monats- und Kategoriesummen |
| GET | `/vehicles/:vehicleId/tco` | ✓ | Gesamtkosten (TCO): laufende Kosten, Wertverlust, pro Monat, pro km, Anteile (#79) |
| GET · PUT | `/vehicles/:vehicleId/budget` | ✓ | Budget je Monat, Ist gegenüber Budget, Prognose bis Jahresende (#80); PUT nur Besitzer |
| GET | `/vehicles/:vehicleId/consumption` | ✓ | Verbrauch je Energieart (und je Einheit): Abschnitte, Monate, Jahre, Ø/Min/Max, Mengen, CO₂, Stromanteil; Preise je Sorte |
| GET | `/stations?lat=&lng=&radius=&type=` | ✓ | Tankstellen in der Nähe mit aktuellen Preisen (Tankerkönig) |
| GET | `/charging-stations?lat=&lng=&radius=` | ✓ | Ladestationen in der Nähe (Open Charge Map) |
| GET | `/vehicles/:vehicleId/odometer-check` | ✓ | Tachostand prüfen, ohne zu speichern (Warnungen wie beim Speichern) |
| GET | `/vehicles/:vehicleId/reminders` | ✓ | Fälligkeiten TÜV, Wartung, Versicherung, Steuer; letzter Reifenwechsel |
| GET · POST | `/vehicles/:vehicleId/parts` | ✓ | Bauteile für Einträge: Auswahl (eingebaut und eigene), eigenes Bauteil anlegen (#78) |
| PATCH · DELETE | `/vehicles/:vehicleId/parts/:partId` | ✓ | Eigenes Bauteil umbenennen bzw. löschen |
| PUT | `/vehicles/:vehicleId/part-intervals/:partKey` | ✓ (Besitzer) | Wechselintervall eines Bauteils setzen oder löschen |
| GET | `/vehicles/:vehicleId/service` | ✓ | Service-Historie je Bauteil: Wechsel, Lebensdauer, nächster Wechsel |
| GET | `/vehicles/:vehicleId/members` | ✓ | Wer Zugriff hat (Besitzer, Mitglieder, für den Besitzer offene Einladungen) (#53) |
| POST | `/vehicles/:vehicleId/invitations` | Besitzer | E-Mail-Adresse einladen (`role`: `editor` oder `viewer`) |
| DELETE | `/vehicles/:vehicleId/invitations/:invitationId` | Besitzer | Einladung zurückziehen |
| PATCH · DELETE | `/vehicles/:vehicleId/members/:userId` | Besitzer bzw. selbst | Rolle ändern, Mitglied entfernen bzw. mit `me` verlassen |
| GET | `/invitations` | ✓ | Offene Einladungen an die eigene (bestätigte) Adresse |
| POST | `/invitations/:invitationId/accept` · `/decline` | ✓ | Einladung annehmen bzw. ablehnen |
| GET | `/vehicles/:vehicleId/trips?year=&purpose=` | ✓ | Fahrtenbuch: Fahrten eines Fahrzeugs (#52) |
| GET | `/vehicles/:vehicleId/trips/summary?year=` | ✓ | km je Zweck und Monat, Anteil dienstlich, geschätzte Kosten |
| GET | `/vehicles/:vehicleId/export?year=` | ✓ | Einträge (Tanken/Laden, Ausgaben, Kilometerstände) als CSV (#184) |
| GET | `/vehicles/:vehicleId/trips/export?year=` | ✓ (Plus) | Fahrtenbuch als CSV |
| POST | `/trips` | ✓ | Fahrt anlegen |
| GET · PATCH · DELETE | `/trips/:tripId` | ✓ | Fahrt lesen, ändern, löschen |
| POST | `/vehicles/:vehicleId/import` | ✓ | Massenimport (CSV) |
| GET | `/vehicles/:vehicleId/fillups` | ✓ | Tank- und Ladevorgänge, seitenweise |
| POST | `/fillups` | ✓ | Tank- bzw. Ladevorgang anlegen |
| GET · PATCH · DELETE | `/fillups/:fillupId` | ✓ | Lesen, ändern (nur 14 Tage), löschen |
| GET | `/vehicles/:vehicleId/entries` | ✓ | Ausgaben, seitenweise; ins Fahrtenbuch übernommene alte Fahrten erscheinen nicht mehr |
| GET | `/vehicles/:vehicleId/timeline` | ✓ | Eintragsliste: Tank-/Ladevorgänge, Ausgaben und Fahrten gemischt, seitenweise, mit Filter, Suche und Monatssummen (#160) |
| POST | `/entries` | ✓ | Ausgabe anlegen |
| GET · PATCH · DELETE | `/entries/:entryId` | ✓ | Ausgabe lesen, ändern, löschen |
| GET | `/categories` | ✓ | Kategorien für Ausgaben (fest, Premium, eigene) |
| POST | `/categories` | ✓ | Eigene Kategorie anlegen (Plus) |
| PATCH · DELETE | `/categories/:categoryId` | ✓ | Eigene Kategorie ändern, löschen (`?moveTo=`) |
| POST | `/media/upload` | ✓ | Profilbild hochladen (Feld `file`) |
| GET | `/media` · `/media/:mediaId` | ✓ | Eigene Bilder |
| DELETE | `/media/:mediaId` | ✓ | Bild löschen |
| POST | `/vehicles/:vehicleId/media/upload` | ✓ | Fahrzeugbild hochladen (Feld `file`) |
| GET | `/vehicles/:vehicleId/media` | ✓ | Bilder eines Fahrzeugs |
| DELETE | `/vehicles/:vehicleId/media/:mediaId` | ✓ | Fahrzeugbild löschen |
| POST | `/feedback` | ✓ | Feedback senden |
| GET | `/auth/registrations` | Admin | Offene Registrierungen, unbestätigte Konten, Registrierungsmails und Notbremse (#198) |
| GET | `/feedback` | Admin | Feedback-Eingang |
| PATCH | `/feedback/:id` | Admin | Feedback als erledigt markieren |

## Auth

### POST /auth/register

**Body**
```json
{
  "email": "mario@test.local",
  "password": "SuperSecret123!",
  "acceptTerms": true,
  "termsVersion": "2026-11-01"
}
```

**Mit Mailserver** (Standard-Mailserver eingerichtet, `EMAIL_VERIFICATION` nicht `false`, #141): Die Antwort ist für jede
Adresse gleich und verrät nicht, ob es schon ein Konto gibt.

* 202

```json
{ "verificationRequired": true, "email": "mario@test.local" }
```

Es gibt **kein Token** und noch **kein Konto**. Die Mail enthält einen Link (`{APP_URL}/pages/email_bestaetigen.php?token=…`),
der 7 Tage gilt. Erst `POST /auth/verify-email` mit diesem Token **und dem Passwort der Registrierung** legt das Konto an
(Adresse bestätigt), siehe „E-Mail-Adresse bestätigen“. Bis dahin antwortet `/auth/login` mit 401 `invalid_credentials`
wie bei einer unbekannten Adresse. Nach 5 Tagen kommt eine Erinnerung mit einem zweiten Link, nach 7 Tagen verfällt die
Anfrage. Wer sich erneut mit derselben Adresse registriert, stellt eine weitere Anfrage mit eigenem Passwort; jeder Link
dieser Adresse legt das Konto mit dem Passwort an, das beim Bestätigen eingegeben wird und zu einer der Anfragen passt.
So kann niemand die Anfrage eines anderen übernehmen. Gibt es die Adresse schon, bekommt ihr Inhaber statt des Links eine
Mail mit dem Weg zur Anmeldung und zu „Passwort vergessen?“; am bestehenden Konto ändert sich nichts.

**Ohne Mailserver** bzw. mit `EMAIL_VERIFICATION=false` gibt es keinen Nachweis per Mail. Dann entsteht das Konto wie
bisher sofort:

* 201

```json
{
  "token": "<jwt>",
  "user": {
    "id": "<uuid>",
    "email": "mario@test.local",
    "email_verified": true,
    "created_at": "2025-12-23T08:34:47.135Z"
  }
}
```

* 409: `email_already_exists` (nur ohne Mailserver)

**Übergang für ältere Apps:** iOS-Apps vor 0.2.3 (Header `X-Biazu-Client` bzw. `X-Fuelstat-Client`, siehe `REGISTRATION_WITHOUT_TOKEN` in
`backend/src/lib/appVersions.js`) bekommen auch mit Mailserver noch die alte Antwort: Konto sofort (unbestätigt), 201 mit
Token, 409 bei vorhandener Adresse. Sobald `ios.minimum` mindestens 0.2.3 ist, entfällt dieser Weg.

**Grenzen (#198):** höchstens 10 Registrierungen je Stunde und 30 je Tag und IP (`REGISTER_LIMIT_PER_HOUR`,
`REGISTER_LIMIT_PER_DAY`), darüber 429 `too_many_requests` mit `Retry-After`. Mails, die eine Registrierung auslöst:
höchstens 3 je Zieladresse und Tag (`REGISTER_MAILS_PER_ADDRESS_PER_DAY`) und 100 je Stunde insgesamt
(`REGISTER_MAILS_PER_HOUR`, Notbremse für den Mailserver). Über diesen Grenzen geht keine Mail raus, die Antwort bleibt
trotzdem 202; die Admin-Seite zeigt einen Hinweis (`GET /auth/registrations`).

* 400: `invalid_email` | `password_too_short` | `password_too_long` (Passwörter: mindestens 8 Zeichen ohne Leerzeichen am Anfang und Ende gezählt, höchstens 72 Byte in UTF-8, weil bcrypt nur so viel auswertet; Antwort mit `message` auf Deutsch und `min` bzw. `max`, #199)
* 403: `registration_disabled`
* 429: `too_many_requests`
* 500: `server_error`

### POST /auth/login

Gibt bei gültigen Credentials ein JWT zurück.

**Body**

```json
{
  "email": "mario@test.local",
  "password": "SuperSecret123!"
}
```

**Responses**

* 200 wie Register (token + user)
* 400: `missing_credentials`, mit `device`: `invalid_device`, `invalid_device_name`, `invalid_device_platform`
* 401: `invalid_credentials`
* 500: `server_error`

### Gerätesitzungen für Apps (#117)

Apps schicken bei `POST /auth/register`, `/auth/login` (und bei 2FA wahlweise erst bei `/auth/login/mfa`) ihr Gerät mit:

```json
{ "email": "…", "password": "…", "device": { "name": "iPhone von Mario", "platform": "ios", "appVersion": "0.2.0" } }
```

`platform`: `ios`, `android` oder `other`. Die Antwort enthält dann zusätzlich zum `token` (Zugriffstoken, **30 Minuten**) ein `refreshToken`, `expiresIn` (Sekunden) und `session` (`id`, `name`, `platform`, `app_version`, `created_at`, `last_used_at`). Ohne `device` – so arbeitet die Web-App – bleibt alles wie bisher (7-Tage-Token, `/auth/refresh`).

* **Verlängern:** `POST /auth/session/refresh` `{ "refreshToken", "appVersion"? }` ohne Bearer-Token liefert `{ token, refreshToken, expiresIn }`. Jedes Refresh-Token gilt **genau einmal**; das neue sofort sicher speichern (Keychain) und das alte verwerfen. Eine Sitzung hält, solange die App sie mindestens alle 180 Tage nutzt – ohne erneute Anmeldung und ohne 2FA.
* **Diebstahlschutz:** Kommt ein schon getauschtes Refresh-Token später noch einmal, beendet die API die ganze Sitzung (401 `refresh_token_reused`). Zwei gleichzeitige Anfragen derselben App (innerhalb von 30 Sekunden) ergeben nur 401 `refresh_token_already_used`, die Sitzung bleibt. Clients tauschen deshalb nie parallel, sondern warten auf den laufenden Tausch.
* **Fehler beim Tausch:** 401 `invalid_refresh_token`, `refresh_token_reused`, `session_revoked`, `session_expired` → neu anmelden; `refresh_token_already_used` → mit dem zuletzt erhaltenen Token weiterarbeiten. Zugriffstokens einer beendeten Sitzung lehnt jede Anfrage mit 401 `session_revoked` ab.
* **Geräteliste:** `GET /auth/sessions` (seitenweise) zeigt die aktiven Gerätesitzungen, `current: true` markiert die eigene. `DELETE /auth/sessions/:id` meldet ein Gerät ab, `DELETE /auth/sessions/current` das eigene (Abmelden in der App). Die Web-App zeigt die Liste unter Einstellungen → Sicherheit.
* **Alle Geräte:** Passwortänderung, Passwort-Reset und `POST /auth/users/:id/revoke-all` („Auf allen Geräten abmelden“) beenden auch alle Gerätesitzungen. Ändert eine App das Passwort, bekommt sie selbst eine neue Gerätesitzung (`refreshToken`, `session` in der Antwort).
* `/auth/refresh` lehnt Tokens einer Gerätesitzung mit 400 `use_session_refresh` ab.

## Benutzer & Admin-Rechte

Die Endpunkte unter `/auth/users` und `/auth/tokens` sind auf den eigenen Account beschränkt:

* `GET /auth/users` (alle User auflisten): nur Admins
* `GET|PATCH|DELETE /auth/users/:userId` und `POST /auth/users/:userId/revoke-all`: nur der eigene User oder Admins
* `POST /auth/tokens/revoke`: eigene Tokens jeder, fremde nur Admins
* `GET /auth/tokens`: Admins sehen alle (optional `?userId=`), alle anderen nur ihre eigenen

Admins werden über die Umgebungsvariable `ADMIN_USER_IDS` (kommagetrennte User-UUIDs) in der `.env` des Backends festgelegt. Ohne diese Variable gibt es keine Admins.

Gelöschte Konten: Tokens eines inzwischen gelöschten Kontos werden mit **401** `{ "error": "account_not_found" }` abgelehnt – auch wenn die ID noch in `ADMIN_USER_IDS` steht.

Fehlende Rechte: **403** `{ "error": "forbidden" }`

### Tarife (Free / Plus / Flotte)

Grundgerüst für ein späteres Premium-Modell. Was ein Tarif darf, steht an einer Stelle: `backend/src/services/plans.js`.

* `users.plan` (`free`, `plus`, `fleet`) und `users.plan_until` (Ende, `null` = unbefristet; danach gilt `free`). Admins setzen beides mit `PUT /auth/users/:userId/plan`, für mehrere Konten auf einmal mit `PUT /auth/plans` `{ "userIds": [...], "plan": "plus", "planUntil": null }` (Antwort `{ updated, changed, plan, planUntil }`: `updated` = gefundene Konten, `changed` = davon tatsächlich geändert; max. 1000 IDs, sonst 400 `invalid_userIds`), oder in der Benutzerverwaltung (Häkchen, „Alle auswählen“, „Tarif setzen“). Optional `note` (bis 200 Zeichen) fürs Protokoll, z. B. „Tester“.
* `PLAN_LIMITS_ENABLED=true` in der `.env` schaltet die Grenzen ein. **Standard: aus**, dann haben alle Konten mindestens die Rechte von `plus`.
* `GET /whoami` liefert `plan`, `planUntil`, `effectivePlan` (gerade geltender Tarif), `limitsEnabled` und `features` (z. B. `maxVehicles: 1`, `maxArchivedVehicles: 1`, `sharing: false`; `null` = unbegrenzt).
* **Fahrzeugzahlen (#79):** Free 1 aktives + 1 archiviertes Fahrzeug, Plus 5 + 5, Flotte 25 + 25. Beide Zahlen zählen nur Fahrzeuge des Kontos (nicht die mit ihm geteilten) und **gelten erst mit `PLAN_LIMITS_ENABLED=true`**; bis dahin sind sie `null` (unbegrenzt), auch für Plus.
* Verbietet der Tarif etwas, antwortet die API mit **403** `{ "error": "plan_required", "feature": "maxVehicles", "limit": 1, "plan": "free" }`. Derzeit geprüft: Anzahl Fahrzeuge beim Anlegen, Premium- und eigene Kategorien (siehe Kategorien). Herabstufen löscht nichts.
* Datenexport ist nie an einen Tarif gebunden (DSGVO Art. 20).

**Wer darf den Tarif ändern (#102)?** Nur der Betreiber: Admins über die beiden Endpunkte oben oder auf dem Server mit `backend/scripts/tarif-setzen.js` (siehe `docs/betrieb.md`), später zusätzlich ein verifizierter Webhook des Zahlungsanbieters (#59). Kein anderer Endpunkt nimmt `plan`, `plan_until` oder `beta_tester` an – Profil-Updates (`PATCH /auth/users/:userId`) und die Registrierung ignorieren solche Felder. Ein Client kann den Tarif lesen (`/whoami`), aber nie ändern; die API prüft Rechte immer anhand des gespeicherten Tarifs.

* Jede tatsächliche Änderung landet in `plan_changes` (Konto, alter und neuer Tarif samt Laufzeit, Quelle `admin`/`cli`/`webhook`, ändernder Admin, Notiz, Zeitpunkt; keine Tokens oder Zahlungsdaten). `GET /auth/users/:userId/plan-history` (Admin) → `{ changes: [{ oldPlan, oldPlanUntil, newPlan, newPlanUntil, source, changedBy, note, createdAt }] }`, neueste zuerst, höchstens 50.
* Abgewiesene Zugriffe auf Admin-Funktionen schreibt die API ins Log: `[admin] abgewiesen: <Methode> <Pfad> von Konto <id>`.

### Anmeldung verlängern

`POST /auth/refresh` tauscht ein gültiges Token gegen ein neues mit wieder 7 Tagen Laufzeit (neue `jti`). Das Token trägt `auth_time`, den Zeitpunkt des letzten Logins mit Passwort; er wird übernommen. Liegt er mehr als 90 Tage zurück, antwortet die API mit **401** `{ "error": "reauth_required" }`. Widerrufene Tokens („Auf allen Geräten abmelden“, Passwortwechsel) werden wie bei jedem Aufruf abgelehnt. Das PHP-Frontend verlängert bei aktiver Nutzung, sobald das Token älter als einen Tag ist (höchstens ein Versuch pro Stunde).

## E-Mail-Adresse bestätigen (#135)

Neue Konten bekommen nach der Registrierung eine Mail mit einem Link (`{APP_URL}/pages/email_bestaetigen.php?token=…`, ohne `APP_URL` steht nur der Code in der Mail). Das Token gilt 24 Stunden und nur einmal; in der Datenbank liegt nur sein SHA-256-Hash. Eingelöst wird es mit `POST /auth/verify-email` `{ "token" }` – ohne Anmeldung, das Token selbst ist der Nachweis. Antworten: 200 `{ verified, email }`, 400 `invalid_token` bzw. `token_expired`, 409 `email_already_exists`. **Offene Registrierung (#141):** Das Token einer Registrierung braucht zusätzlich `password` (das Passwort der Registrierung). Ohne antwortet die API mit 400 `{ "error": "password_required", "email" }`, mit falschem mit 400 `invalid_password` (nach 10 Fehlversuchen je Adresse 429 `too_many_attempts` für 15 Minuten); der Link bleibt dabei gültig. Mit passendem Passwort: 200 `{ verified, email, accountCreated: true }`. `POST /auth/resend-verification` schickt eine neue Mail (frühestens nach 60 s: 429 `resend_too_soon`; höchstens 5 je Tag: 429 `too_many_attempts`; schon bestätigt: 409 `already_verified`).

**Unbestätigte Konten** gibt es nur noch aus der Zeit vor #141 und von iOS-Apps vor 0.2.3. Sie bekommen nach 5 Tagen eine Erinnerung und werden frühestens 2 Tage danach samt Fahrzeugen und Einträgen gelöscht (nie ohne Erinnerung, Admins ausgenommen; stündlicher Lauf, abschaltbar mit `ACCOUNT_CLEANUP_ENABLED=false`).

**Solange die Adresse unbestätigt ist** (`email_verified: false` in Login, Registrierung und `/whoami`), erlaubt die API **ein Fahrzeug und einen Eintrag** (Tank-/Ladevorgang, Ausgabe oder Fahrt). Gesperrt sind weitere Fahrzeuge und Einträge, Bilder hochladen, Import, E-Mail-Einstellungen, Feedback, Stationssuchen, eigene Kategorien und Teilen – Antwort 403 `{ "error": "email_not_verified", "feature": "maxVehicles" | "maxEntries" | "upload" | "import" | "mail" | "feedback" | "stations" | "customCategories" | "sharing", "limit"? }`. Lesen, Profil, Passwort, 2FA und Konto löschen gehen immer. `/whoami` liefert die Grenzen als `unverified_limits` (`null`, wenn bestätigt). An unbestätigte Adressen gehen keine Erinnerungen oder Berichte.

**Neue E-Mail-Adresse:** `PATCH /auth/users/:userId` mit `email` ändert die eigene Adresse erst nach Bestätigung. Bis dahin steht sie in `pending_email`, Anmelden geht weiter mit der alten. Admins ändern fremde Adressen direkt.

Ohne Standard-Mailserver (siehe E-Mail-Benachrichtigungen) oder mit `EMAIL_VERIFICATION=false` gelten neue Konten sofort als bestätigt. Konten, die es beim Einspielen der Migration 017 schon gab, gelten als bestätigt.

## Passwort vergessen (#141)

`POST /auth/forgot-password` `{ "email" }` antwortet **immer** sofort mit 202 `{ "accepted": true }` – auch wenn es kein Konto mit dieser Adresse gibt, damit weder Antwort noch Antwortzeit Konten verraten. Gibt es das Konto, geht eine Mail mit einem Link an die Konto-Adresse (`{APP_URL}/pages/passwort_zuruecksetzen.php?token=…`, ohne `APP_URL` nur der Code). Der Link gilt eine Stunde und nur einmal; ein neuer Link entwertet den alten; in der Datenbank liegt nur der Hash. Höchstens 3 Mails je Konto und Stunde, 10 Anfragen je IP in 15 Minuten. Ohne Standard-Mailserver: 503 `mail_not_configured`.

`POST /auth/reset-password` `{ "token", "password" }` setzt das neue Passwort (mindestens 8 Zeichen), meldet das betroffene Konto auf **allen Geräten** ab (bisherige Tokens: 401) und bestätigt die E-Mail-Adresse, weil der Link das Postfach beweist. Eine aktive 2FA bleibt aktiv. Antwort `{ "reset": true, "email": "…" }` – `email` ist das zurückgesetzte Konto, damit Web und App es mit dem angemeldeten vergleichen können (eine Sitzung eines anderen Kontos bleibt bestehen, #175). Fehler: 400 `invalid_token`, `token_expired`, `password_too_short`, `password_too_long`.

**Links in Mails aus der App (#175):** Kommt die auslösende Anfrage (`/auth/register`, `/auth/resend-verification`, `/auth/forgot-password`, E-Mail-Änderung über `PATCH /auth/users/:id`) mit dem Header `X-Biazu-Client` (oder dem alten `X-Fuelstat-Client`) aus einer App, bekommt der `https://`-Link in der Mail zusätzlich `&quelle=app`. Die Web-Seite bietet dann auf iPhone/iPad einen Knopf zurück zur App (`fuelstat://email-bestaetigt?server=…`) bzw. zum Fortsetzen in der App (`fuelstat://reset-password?token=…&server=…`) an; ohne `quelle=app` bleibt alles wie im Web.

## Nutzungsbedingungen (#135)

Ist in der API `TERMS_VERSION` gesetzt (z. B. `2026-11-09`), liefert `/health` sie als `terms_version`. Die Registrierung nimmt die Zustimmung als `acceptTerms: true` und `termsVersion` an. Ältere Clients ohne diese Felder legen das Konto trotzdem an; `/whoami` meldet dann `terms: { version, accepted_version, accepted_at, required: true }`, und der Client fragt nach. Zustimmen: `POST /auth/accept-terms` `{ "version" }` (falsche Fassung: 400 `invalid_terms_version`). Bei einer neuen `TERMS_VERSION` gilt `required` wieder für alle Konten. Für die Datenschutzerklärung gibt es bewusst keine Zustimmung (Verarbeitung zur Vertragserfüllung, Art. 6 Abs. 1 lit. b DSGVO).

## Fahrzeuge teilen (#53)

Ein Fahrzeug gehört einem Konto (Besitzer) und kann mit anderen geteilt werden. Rollen:

| Rolle | `role` | Darf |
|---|---|---|
| Besitzer | `owner` | alles: Fahrzeugdaten, Bilder, Import, Teilen, Löschen, alle Einträge ändern |
| Mitfahrer | `editor` | alles sehen, Tank-/Ladevorgänge, Ausgaben und Fahrten erfassen, **eigene** Einträge ändern und löschen |
| Nur ansehen | `viewer` | alles sehen |

- `GET /vehicles` liefert eigene und geteilte Fahrzeuge (geteilte dahinter) mit `role`, `owner_id` und `owner_name`.
- Listen (`/fillups`, `/entries`, `/trips` je Fahrzeug) enthalten alle Einträge des Fahrzeugs mit `created_by` und `created_by_name`. Statistik, Kosten, Verbrauch, Termine und Monatsbericht rechnen über alle Einträge.
- Fremde ohne Mitgliedschaft bekommen bei allem 404 – auch die Existenz des Fahrzeugs bleibt verborgen. Fehlende Rechte: 403 `read_only` (nur ansehen), `entry_not_editable` (fremder Eintrag), `owner_only`.
- **Einladen:** `POST /vehicles/:vehicleId/invitations` `{ "email", "role" }` (Besitzer, bestätigte Adresse, Tarif mit `sharing` = Plus; eingeladene Mitglieder brauchen keinen Tarif). Die Einladung gilt 14 Tage, mit Standard-Mailserver kommt eine Mail. Angenommen werden kann sie nur von einem Konto mit genau dieser, bestätigten Adresse: `GET /invitations`, `POST /invitations/:id/accept` bzw. `/decline`. Höchstens 10 Mitglieder je Fahrzeug, 20 Einladungen je Tag.
- **Verwalten:** `GET /vehicles/:vehicleId/members`, Rolle ändern mit `PATCH /vehicles/:vehicleId/members/:userId` `{ "role" }`, entfernen bzw. verlassen mit `DELETE …/members/:userId` (`me` = selbst). Einträge bleiben beim Fahrzeug.
- **Konto löschen:** Einträge eines Mitglieds an fremden Fahrzeugen gehen an den Besitzer über; eigene Fahrzeuge werden mit allen Einträgen gelöscht.
- `/whoami` zählt offene Einladungen in `pending_invitations`.

## Fahrtenbuch (#52)

Fahrten mit Tachostand am Ende (Pflicht), Start bzw. Strecke, Von/Nach, Zweck und Notiz. Ein „Fahrtenbuch zur eigenen Übersicht“ – kein vom Finanzamt anerkanntes Fahrtenbuch.

```json
POST /trips
{ "vehicleId": "…", "startedAt": "2026-03-02T07:30:00Z", "odometerStart": 10000, "odometerEnd": 10042,
  "startPlace": "Bolbingen", "endPlace": "Aalen", "purpose": "business", "note": "Kunde" }
```

- Strecke `distance_km` = Ende − Start; ohne Start aus `distanceKm` (bei ganzen km wird der Start daraus berechnet).
- `purpose`: `private` und `business` im Free-Tarif, `commute` (Arbeitsweg) ab Plus (403 `plan_required`, `feature: tripCategories`). Ein bisheriger Zweck bleibt beim Ändern erlaubt.
- `GET /vehicles/:vehicleId/trips?year=&purpose=&page=&per_page=`: seitenweise (`{ data, pagination }`), dazu `months` (Anzahl und km der Monate auf dieser Seite, über den ganzen Monat und mit denselben Filtern) und `years` (alle Jahre mit Fahrten, ohne Filter) (#160).
- `GET/PATCH/DELETE /trips/:tripId`; Rechte wie bei Einträgen (siehe Teilen).
- `GET /vehicles/:vehicleId/trips/summary?year=`: `totalKm`, `byPurpose` (km, Anzahl, geschätzte Kosten), `businessShare` (%), `months` (km je Zweck), `costPerKm`, `allowedPurposes`, `canExport`. Geschätzte Kosten = Kosten pro km aus `/costs` × Strecke.
- `GET /vehicles/:vehicleId/trips/export?year=`: CSV (Semikolon, deutsches Zahlenformat, mit BOM), ab Plus (`tripExport`).
- Fahrten liefern Tachostände für die Tachostand-Prüfung, den aktuellen Stand in `/stats` und die Fälligkeiten.
- Alte Fahrten (Ausgaben der Kategorie `Fahrt`) übernimmt Migration 019 ins Fahrtenbuch; sie erscheinen nicht mehr in der Ausgabenliste. `POST /entries` mit `category: "Fahrt"` funktioniert für ältere Clients weiter, landet aber nicht im Fahrtenbuch – neue Clients nutzen `/trips`.

## Kraftstoffsorten (#140)

Ein Fahrzeug hat eine oder mehrere **Sorten** (`fuels`), eine davon ist der **Standard** (`default_fuel`, bei neuen Einträgen vorausgewählt). Jeder Tank- bzw. Ladevorgang hat eine Sorte (`fuel`); die Einheit ergibt sich daraus. So gehen bivalente Fahrzeuge (Benzin + Autogas/Erdgas), Plug-in-Hybride (Benzin + Strom) und wechselnde Sorten (E5/E10, Diesel/Premium-Diesel).

`GET /fuels` (ohne Anmeldung) liefert die Liste, damit Web-App und Apps keine eigene pflegen:

| Sorte (`key`) | Energieart | Einheit |
|---|---|---|
| `super_e5`, `super_e10`, `super_plus`, `premium_petrol` | `petrol` (Benzin) | l |
| `diesel`, `premium_diesel`, `hvo100` | `diesel` | l |
| `lpg` | `lpg` (Autogas) | l |
| `cng`, `bio_cng` | `cng` (Erdgas) | kg |
| `electricity` | `electricity` (Strom) | kWh |
| `hydrogen` | `hydrogen` | kg |
| `other` | `other` | l |

Dazu je Sorte `premium` (Mehrpreis wird gezeigt) und `tankerkoenig` (`e5`, `e10`, `diesel` für die Preise aus `/stations`, sonst `null`), je Energieart der CO₂-Faktor und `fuelTypeDefaults` (Vorschlag je Antriebsart, z. B. `phev` → `["super_e5", "electricity"]`).

**Abwärtskompatibel:**

- Fahrzeuge: `fuels` und `defaultFuel` sind optional. Ohne `fuels` gelten die Sorten der Antriebsart (`fuelType`); ohne `fuelType` wird die Antriebsart aus den Sorten bestimmt. Ändert ein PATCH die Antriebsart ohne `fuels`, bekommt das Fahrzeug die Sorten der neuen Antriebsart; dieselbe Antriebsart lässt die Sorten in Ruhe. Fehler: 400 `invalid_fuels`, `invalid_defaultFuel`.
- Tank-/Ladevorgänge: `fuel` ist optional. Ohne `fuel` gilt der Standard des Fahrzeugs für die gesendete (oder abgeleitete) Einheit – Clients, die nur `unit` schicken, funktionieren unverändert. Mit `fuel` muss die Sorte zum Fahrzeug gehören (400 `invalid_fuel`), eine abweichende `unit` ergibt 400 `invalid_unit`.
- **Statistik:** Verbrauch wird **je Energieart** gerechnet (Abschnitte von voller zu voller Füllung derselben Energieart): E5, E10 und Super Plus zusammen als Benzin, Benzin und Autogas getrennt. Die bisherigen Felder je Einheit (`units`, `byUnit`) zeigen je Einheit die Hauptenergieart (die des Standards) – bei Fahrzeugen mit einer Sorte je Einheit genau wie bisher. Neu sind `energies`/`byEnergy` (je Energieart) und `byFuel` (Preise je Sorte).
- Energiearten mit weniger als 10 % der Energiekosten (z. B. Benzin beim Autogas-Auto, das nur zum Starten getankt wird) haben `minor: true`: ihr Verbrauch über die Gesamtstrecke sagt wenig aus, Clients zeigen ihn nicht als Wert.

## Health & Diagnostics

### GET /admin/metrics

Statistik für Admins (#126): Anfragen an die API heute, diese Woche, diesen Monat und insgesamt (Tage in Europe/Berlin), getrennt nach Erfolg, 4xx, 429 und 5xx, mit mittlerer Antwortzeit und p95; letzter Erfolg und letzter Fehler (Route als Muster wie `GET /vehicles/:vehicleId/stats`, Status, Fehlercode); Routen und Clients (`web`, `ios 0.2.2`, `sonstige`) des Monats; die zehn Konten mit den meisten Anfragen heute; Tankerkönig und Open Charge Map mit Aufrufen, Cache-Treffern, Fehlerarten (`timeout`, `http_error`, `invalid`, `quota_exhausted`, `blocked_by_limit`), Antwortzeiten, Tages-Kontingent und Verbrauch in Prozent.

Gezählt wird im Speicher, jede Minute als Summe in die Datenbank geschrieben (Tabellen `api_request_stats`, `api_account_stats`, `external_api_stats`, `api_stats_last`). Keine Inhalte, IP-Adressen, Standorte, Tokens oder Keys. Kontobezogene Zahlen werden nach 30 Tagen gelöscht. Die Web-App sendet dafür `X-Biazu-Client: web`.

**Rate-Limits (#126):** Die Zähler je Konto bzw. IP liegen in PostgreSQL (`rate_limit_counters`): Sie überstehen Neustarts und gelten für alle Instanzen. Antwort einheitlich 429 `too_many_requests` mit `message` und `Retry-After`. Zusätzlich eine globale Grenze für die ganze API (`RATE_LIMIT_GLOBAL_PER_MINUTE`, Standard 3000, je Instanz): darüber 503 `server_busy` mit `Retry-After`. Tages-Kontingente für Tankerkönig (`TANKERKOENIG_DAILY_LIMIT`) und Open Charge Map (`OCM_DAILY_LIMIT`), ohne Wert unbegrenzt: ist es erreicht, antworten `/stations` und `/charging-stations` mit 429 `external_quota_exceeded` und `Retry-After` bis Mitternacht; Cache-Treffer zählen nicht.

### GET /health

Healthcheck, ohne Auth. Prüft auch die Datenbank mit `SELECT 1`, höchstens 2 Sekunden (#236).

**Response 200**

```json
{
  "status": "healthy",
  "database": { "status": "ok", "latency_ms": 3 },
  "timestamp": "2025-12-23T09:00:00.000Z",
  "service": "biazu-api",
  "name": "Biazu",
  "version": "0.12.0",
  "registration_enabled": true,
  "beta_phase": true,
  "terms_version": "2026-11-09",
  "apps": {
    "ios": { "minimum_version": "0.2.2", "recommended_version": "0.2.2" },
    "android": { "minimum_version": "0.2.0", "recommended_version": "0.2.1" }
  },
  "passkeys_enabled": true
}
```

**Response 503:** Die Datenbank antwortet nicht. Gleiche Felder, aber `"status": "unhealthy"` und `"database": { "status": "error" }`. Details zum Fehler (Host, Benutzer, Ursache) stehen nur im Log der API. Docker-Healthcheck, `infra/ausrollen.sh` und externe Überwachung erkennen den Ausfall am Statuscode; Apps behandeln 503 wie einen Ausfall des Servers.

`service` ist die Kennung der API (`biazu-api`, bisher `fuelstat-api-v2`; kein Client wertet sie aus). `name` ist der Produktname für Anzeigen (#207): Standard `Biazu`, auf eigenen Servern über `APP_NAME` in `infra/.env` änderbar. Er steht auch in Absender und Betreff der Mails, in Push-Mitteilungen, beim Passkey und im 2FA-Eintrag der Authenticator-App.

`apps` siehe [Mindest-App-Version](#mindest-app-version), `passkeys_enabled` siehe [Passkeys](#passkeys-2).

### GET /db-ping

DB Ping, ohne Auth.

**Response 200**

```json
{ "ok": true, "result": { "ok": 1 } }
```

## Vehicles (Auth required)

### POST /vehicles

Legt ein Fahrzeug für den eingeloggten User an.

**Header**
Authorization: Bearer <jwt>

**Body** (nur `name` und `fuelType` sind Pflicht)

```json
{
  "name": "Mazda CX-60",
  "fuelType": "phev",
  "brand": "Mazda",
  "model": "CX-60 e-Skyactiv PHEV",
  "year": 2023,
  "odometerKm": 12,
  "tankCapacity": 50,
  "batteryCapacity": 17.8,
  "sortOrder": 0
}
```

* `odometerKm`: Tachostand bei Anschaffung (Basis für die Fahrleistung)
* `sortOrder` (Zahl, Standard 0): Reihenfolge in der Fahrzeugübersicht, aufsteigend. `GET /vehicles` sortiert **eigene Fahrzeuge vor geteilten**, dann nach `sortOrder`, dann neueste zuerst. Der Wert gehört zum Fahrzeug, nicht zum Konto: Ändern darf ihn nur der Besitzer, Mitglieder sehen die Reihenfolge des Besitzers. Zum Umordnen die neuen Werte je Fahrzeug per `PATCH` setzen (z. B. 0, 1, 2 …); die Web-App ordnet so (#181)
* `brand`, `model` (Text), `year` (Baujahr), `imageUrl` (Bildadresse, nur eigene Uploads, siehe [Bilder](#bilder-auth-required)), `mileageKm` (wird gespeichert, nicht ausgewertet) sind ebenfalls Felder von `POST`/`PATCH`
* `tankCapacity`: Tank in l bzw. kg, bei Elektroautos der Akku in kWh
* `batteryCapacity`: Akku in kWh, nur für Plug-in-Hybride
* `PATCH /vehicles/:vehicleId` nimmt dieselben Felder (alle optional, `null` leert optionale Felder)

**fuelType erlaubt**
`diesel`, `e5`, `e10`, `lpg`, `cng`, `electric`, `hybrid` (Vollhybrid, tankt nur), `phev` (Plug-in-Hybrid, tankt und lädt), `hydrogen`, `other`

**Response 201**

```json
{
  "id": "<uuid>",
  "name": "Mazda CX-60",
  "fuel_type": "phev",
  "brand": "Mazda",
  "model": "CX-60 e-Skyactiv PHEV",
  "year": 2023,
  "image_url": null,
  "odometer_km": 12,
  "mileage_km": null,
  "tank_capacity": "50.000",
  "battery_capacity": "17.800",
  "sort_order": 0,
  "created_at": "2026-10-29T08:38:47.952Z",
  "updated_at": "2026-10-29T08:38:47.952Z"
}
```

**Errors**

* 400: `missing_name` | `invalid_fuelType` | `invalid_year` | `invalid_odometerKm` | `invalid_sortOrder` | `invalid_tankCapacity` | `invalid_batteryCapacity` | `invalid_imageUrl`
* 401: `missing_token` | `invalid_token`
* 500: `server_error`


**Zusatzangaben (#45, alle optional, auch bei `PATCH /vehicles/:vehicleId`)**

| Feld | Typ | Hinweis |
|---|---|---|
| `licensePlate` | Text, max. 15 | wird in Großbuchstaben gespeichert |
| `vin` | Text, max. 17 | Fahrgestellnummer, ohne Leerzeichen |
| `firstRegistration` | Datum `YYYY-MM-DD` | ohne TÜV-Eintrag: erster TÜV nach 36 Monaten |
| `purchaseDate`, `saleDate` | Datum | |
| `purchasePrice`, `salePrice` | Betrag ≥ 0 | |
| `serviceIntervalMonths` (1–60), `serviceIntervalKm` (1.000–100.000) | Ganzzahl | ersetzt 12 Monate / 15.000 km bei den Fälligkeiten |
| `oilIntervalMonths`, `oilIntervalKm` | Ganzzahl | |
| `insuranceCompany`, `insurancePremium`, `insuranceDueMonth` (1–12) | | mit Monat: Erinnerung auch ohne Eintrag |
| `taxAmount`, `taxDueMonth` (1–12) | | mit Monat: Erinnerung auch ohne Eintrag |
| `tireSizeSummer`, `tireSizeWinter` | Text, max. 30 | |
| `electricityCo2Factor` | Zahl 0–2, drei Nachkommastellen | eigener CO₂-Wert für Strom in kg/kWh (#25), z. B. Ökostrom oder PV; ohne Wert gilt der deutsche Strommix (0,363). Wirkt auf alle Ladevorgänge des Fahrzeugs (`/consumption`, Berichte) |

`null` bzw. leer löscht einen Wert, **ein nicht gesendetes Feld bleibt unverändert**; ungültige Werte liefern 400 `invalid_<feld>` (z. B. `invalid_taxDueMonth`). Antworten enthalten die Felder als Spalten (`license_plate`, `first_registration`, …); Datumsfelder als `YYYY-MM-DD`.

### GET /vehicles

Listet die Fahrzeuge des Users (eigene zuerst), sortiert nach `sort_order`, danach neueste zuerst; seitenweise wie alle Listen (`{ data, pagination }`). Felder wie bei `POST /vehicles`.

## Fillups (Auth required)

### POST /fillups

Legt eine Tankfüllung bzw. einen Ladevorgang an. Prüft, ob `vehicleId` dem User gehört.

**Header**
Authorization: Bearer <jwt>

**Body**

```json
{
  "vehicleId": "<vehicle-uuid>",
  "odometerKm": 12845,
  "amount": 47.2,
  "unit": "l",
  "totalCostEur": 86.3,
  "station": "Aral",
  "filledAt": "2025-12-23T09:16:08.998Z",
  "isFull": true,
  "skipPrevious": false
}
```

**Notes**

* **Ladeangaben (#25), optional und nur bei `kwh`:** `chargeType` (`home` = zu Hause/Wallbox, `ac_public` = AC öffentlich, `dc` = Schnelllader), `socBeforePct` und `socAfterPct` (Ladestand vorher/nachher in %, ganze Zahlen 0–100, nachher nicht unter vorher), `chargeMinutes` (Ladedauer, 1–4320). Antworten enthalten sie als `charge_type`, `soc_before_pct`, `soc_after_pct`, `charge_minutes` (auch in `/vehicles/:id/fillups` und der Eintragsliste). Fehler: 400 `invalid_chargeType`, `invalid_socBeforePct`, `invalid_socAfterPct`, `invalid_soc`, `invalid_chargeMinutes`, `charge_fields_kwh_only` (bei Tankfüllungen). Beim `PATCH` lässt ein fehlender Schlüssel den Wert stehen, `null` löscht ihn; wechselt ein Eintrag von Laden zu Tanken, entfallen die Angaben. Den Ladestand nutzt die API für den Verbrauch ohne „voll geladen“, siehe `/consumption`.
* `unit` optional: Ohne Angabe gilt die Einheit des Fahrzeugs (`electric` → `kwh`, `cng`/`hydrogen` → `kg`, sonst `l`). Plug-in-Hybride (`phev`) erlauben `l` (getankt) und `kwh` (geladen), Standard `l`.
* `station` optional, `filledAt` optional (Standard `now()`).
* `odometerKm` optional: Wer den Tachostand an der Tankstelle vergessen hat, lässt ihn weg und trägt ihn später per `PATCH` nach. `odometerEstimated: true` markiert einen nur geschätzten Wert.
* Einträge ohne echten Tachostand (fehlt oder geschätzt) zählen bei Kosten und Menge, schließen aber keinen Verbrauchsabschnitt ab: Ihre Menge fließt wie bei einer Teilbetankung in den nächsten vollen Abschnitt mit Tachostand. Bei gleichem Zeitpunkt stehen sie hinter den Einträgen mit Tachostand.
* `price_per_unit` berechnet die API selbst.

**Response 201**: der angelegte Eintrag mit `amount`, `unit`, `total_cost_eur`, `price_per_unit`, `is_full`, `skip_previous`, `odometer_estimated` und `warnings` (siehe „Tachostand-Prüfung“) (Felder wie bei der Liste unten).

**Errors**

* 400: `missing_vehicleId` | `invalid_odometerKm` | `invalid_amount` | `invalid_totalCostEur` | `invalid_filledAt` | `invalid_unit`
* 401: `missing_token` | `invalid_token`
* 404: `vehicle_not_found`
* 500: `server_error`

### GET /vehicles/:vehicleId/fillups?page=1&per_page=50

Listet die Tank- und Ladevorgänge eines Fahrzeugs (Besitzer und Mitglieder), neueste zuerst.

**Header**
Authorization: Bearer <jwt>

**Query**

* `page`, `per_page` optional (Standard 1 und 25, höchstens 100), siehe [Listen seitenweise laden](#listen-seitenweise-laden)

**Response 200**

```json
{
  "data": [
  {
    "id": "<uuid>",
    "odometer_km": 12845,
    "amount": "47.200",
    "unit": "l",
    "total_cost_eur": "86.30",
    "price_per_unit": "1.8284",
    "station": "Aral",
    "filled_at": "2025-12-23T09:16:08.998Z",
    "created_at": "2025-12-23T09:16:08.998Z",
    "is_full": true,
    "skip_previous": false,
    "odometer_estimated": false
  }
  ],
  "pagination": { "current_page": 1, "per_page": 50, "total": 148, "total_pages": 3, "has_more": true }
}
```

**Errors**

* 401: `missing_token` | `invalid_token`
* 404: `vehicle_not_found`
* 500: `server_error`

### GET · PATCH · DELETE /fillups/:fillupId

* `GET` liefert einen Eintrag.
* `PATCH` nimmt `odometerKm` (`null` = fehlt), `odometerEstimated`, `amount`, `unit`, `totalCostEur`, `station`, `filledAt`, `isFull`, `skipPrevious` (alle optional). Nur innerhalb von 14 Tagen nach `filled_at`, sonst 409 `fillup_edit_window_expired`. **Ausnahme:** Enthält der Body nur `odometerKm` (und ggf. `odometerEstimated`), geht es immer – so lässt sich der Tachostand nachtragen. Ein neu gesetzter Tachostand gilt als echt, wenn `odometerEstimated` fehlt.
* `DELETE` löscht immer. War der Eintrag älter als 14 Tage, bekommt der nächste Eintrag `skip_previous = true`, damit über die Lücke kein falscher Verbrauch entsteht. Antwort: `{ "deletedId", "olderThan14Days", "nextUpdated", "message" }`.

Fremde oder ungültige IDs liefern 404 `fillup_not_found`.

## Stats (Auth required)

### GET /vehicles/:vehicleId/stats

Gibt aktuelle Kennzahlen und Full-to-Full-Abschnitte zurück. Abschnitte laufen je Einheit von einer vollen Füllung zur nächsten; beim Plug-in-Hybrid also getrennt für Liter und kWh.

`primary` (#156) ist die Hauptkennzahl des Fahrzeugs, die Clients zuerst zeigen: beim Plug-in-Hybrid `{ "metric": "costPer100km", "unit": "eur_per_100km", "value": 13.68 }`, sonst `{ "metric": "consumption", "unit": "l", "value": 6.4 }`. Erklärung bei [/consumption](#get-vehiclesvehicleidconsumption).

**Header**
Authorization: Bearer <jwt>

**Response 200 (Beispiel Plug-in-Hybrid)**

```json
{
  "currentOdo": 68831,
  "avgPricePerLiter": "1.774",
  "avgConsumption": 2.7,
  "segments": [
    {
      "full_id": "<fillup-uuid>",
      "full_at": "2026-10-26T12:00:00.000Z",
      "unit": "kwh",
      "km": 92,
      "liters_segment": "16.590",
      "l_per_100km": "18.03"
    }
  ],
  "trend": { "current": 1.4, "avgPrev": 2.31, "diff": -0.91 },
  "units": {
    "l":   { "avgPrice": "1.774", "avgConsumption": 2.7,  "trend": { "current": 1.4,   "avgPrev": 2.31,  "diff": -0.91 } },
    "kwh": { "avgPrice": "0.273", "avgConsumption": 20.01, "trend": { "current": 18.03, "avgPrev": 22.4, "diff": -4.37 } }
  }
}
```

* `avgPricePerLiter`, `avgConsumption` und `trend` gelten für die Einheit des Fahrzeugs (beim Plug-in-Hybrid Liter); `units` enthält die Werte für jede vorhandene Einheit.
* `missingOdometer`: Anzahl Tank-/Ladevorgänge ohne echten Tachostand (fehlt oder geschätzt). `currentOdo` berücksichtigt nur echte Werte.
* `avgConsumption`: Ø Verbrauch pro 100 km über alle Abschnitte, nach km gewichtet. Abschnitte ohne Strecke (zwei volle Einträge beim selben Tachostand) zählen nicht. `trend.current` ist nur der letzte Abschnitt.
* `l_per_100km` ist je nach Einheit l, kWh oder kg pro 100 km.
* `distance`: gefahrene km `{ "km": 9400, "since": "purchase" }` – seit Anschaffung (Tachostand beim Anlegen des Fahrzeugs), sonst seit dem ersten echten Tachostand eines Tank-/Ladevorgangs (`"since": "firstEntry"`); `null` ohne Tachostand (#82).

**Errors**

* 401: `missing_token` | `invalid_token`
* 404: `vehicle_not_found`
* 500: `server_error`

### GET /vehicles/:vehicleId/export?year=2026

CSV der Einträge eines Fahrzeugs (#184): Tank-/Ladevorgänge, Ausgaben und Kilometerstände, **ohne Fahrten** (die stehen im Export des Fahrtenbuchs, `/trips/export`). Web-App (`pages/export.php`) und Apps bekommen dieselbe Datei aus der API. Ohne `year` alle Jahre. Nie an einen Tarif gebunden, auch für archivierte Fahrzeuge und für Mitglieder mit „Nur ansehen“.

* **Format:** `Content-Type: text/csv; charset=utf-8`, UTF-8 **mit BOM** (Excel), Trennzeichen `;`, deutsches Zahlenformat (Komma, ohne Tausendertrennung, Preise und Mengen mit zwei Nachkommastellen), Datum `TT.MM.JJJJ` in Europe/Berlin, Zeilen aufsteigend nach Datum (dann nach Erfassung), Zeilenende `\n`. Felder werden wie bei PHP `fputcsv` mit `"` eingefasst, wenn sie `;`, `"`, `\`, Leerzeichen, Tab oder Zeilenumbruch enthalten. Texte, die mit `=`, `+`, `-`, `@`, Tab oder Zeilenumbruch beginnen, bekommen ein `'` vorangestellt (Schutz vor Formeln).
* **Dateiname** im `Content-Disposition`: Fahrzeugname (nur `A–Z a–z 0–9 _ -`, Rest `_`), bei `year` mit `_JJJJ`, z. B. `Mein_Auto_2026.csv`.
* **Spalten:** `Datum`, `Kategorie` (Anzeigename, Tank-/Ladevorgänge je nach Antriebsart „Tankfüllung“ oder „Ladevorgang“), `Tachostand (km)`, `Menge (l|kWh|kg)`, bei mehreren Sorten `Sorte`, beim Plug-in-Hybrid `Einheit` (statt der Einheit in der Überschrift steht dort `Menge`), `Kosten (EUR)`, `Vollgetankt`/`Vollgeladen`/`Voll getankt/geladen`/`Voll` (je Antriebsart; `ja`/`nein`), `Lücke davor` (`ja`/`nein`), bei Elektro und Plug-in-Hybrid `Ladeart`, `Ladestand vorher (%)`, `Ladestand nachher (%)`, `Ladedauer (min)`, `Verbrauch (l/100km)` (je Abschnitt aus `/stats`, leer ohne Wert), `Ort/Anbieter`, `Beschreibung` und, wenn mindestens ein Eintrag Bauteile hat, `Bauteile` (Namen mit ` | ` getrennt). Der CSV-Import der Web-App erkennt diese Spalten wieder.
* Antworten: 200, 400 `invalid_year`, 401, 404 `vehicle_not_found`.

### GET /vehicles/:vehicleId/tco

Gesamtkosten und Wertverlust eines Fahrzeugs (#79), für **alle Tarife** (ein Tarif dafür ist später möglich, #59). Alles wird in der API gerechnet.

* **Laufende Kosten** (`running`): alle gebuchten Tank-/Ladevorgänge und Ausgaben, die als Kosten zählen, mit `groups` (Kostengruppen wie in `/costs`) und `categories`. Es gibt keine eigenen Raten- oder Laufzeitfelder: **Leasing- und Finanzierungsraten** (Kategorie „Leasing“), Anzahlung und Schlussrate zählen mit, wenn sie als Ausgabe gebucht sind. Wer ein finanziertes Fahrzeug so erfasst, trägt den Kaufpreis nur ein, wenn er nicht zugleich als Raten gebucht ist, sonst zählt er doppelt.
* **Wertverlust** (`valueLoss`) = Kaufpreis (`purchasePrice`, #45) minus Verkaufserlös (`salePrice`, verkauftes Fahrzeug, `valueBasis: "sale"`) bzw. minus geschätztem Restwert (`residualValue`, `valueBasis: "residual"`). **Fehlt eine der Angaben, ist `valueLoss` `null`** (nie 0, nie geschätzt: es gibt keine Wertverlust-Kurve) und `complete` ist `false`; `total` enthält dann nur die laufenden Kosten. Der Restwert ist ein Fahrzeugfeld (`residualValue` bei `POST`/`PATCH /vehicles`), bei verkauften Fahrzeugen zählt nur der Erlös. Ein negativer Wertverlust (Gewinn) ist möglich.
* **Gesamtkosten** `total` = `running.total` + `valueLoss` (falls bekannt). `perMonth`, `perKm` und `valueLossPerYear` teilen durch die Besitzzeit bzw. die Strecke (null ohne Besitzzeit/Strecke, `valueLossPerYear` erst ab 30 Tagen).
* **Besitzzeit** (`from`, `to`, `ownershipDays`, `ownershipMonths`): vom Kaufdatum (sonst vom ersten Eintrag) bis zum Verkaufsdatum (sonst heute), Europe/Berlin. Auch `/costs` zählt „Ø je Monat“ bei einem Fahrzeug mit Verkaufsdatum nur bis zum Verkaufsmonat.
* `shares`: Anteile an den Gesamtkosten je Kostengruppe und `wertverlust` (nur ein Verlust), größte zuerst; `categories`: Summe, Anzahl und Anteil je Kategorie.
* Antworten: 200, 401, 404 `vehicle_not_found`. Archivierte Fahrzeuge bleiben lesbar.

### GET /vehicles/:vehicleId/costs?year=2026

Kosten eines Fahrzeugs (#124), gerechnet in der API, damit Web-App und Apps dieselben Zahlen zeigen. Ohne `year` gesamter Zeitraum, mit `year` ein Kalenderjahr. Monate und Jahre in **Europe/Berlin**.

```json
{
  "year": null,
  "currency": "EUR",
  "total": { "energy": 165, "expenses": 300, "total": 465 },
  "distanceKm": 1000,
  "costPerKm": { "energy": 0.105, "total": 0.465 },
  "perMonth": 93,
  "monthCount": 5,
  "currentMonth": { "month": "2026-03", "energy": 0, "expenses": 0, "total": 0 },
  "previousMonth": { "month": "2026-02", "energy": 55, "expenses": 0, "total": 55 },
  "months": [
    { "month": "2026-02", "energy": 55, "expenses": 0, "total": 55, "count": 2,
      "counts": { "fuel": 1, "charge": 0, "expense": 0, "trip": 1, "odometer": 0 },
      "byType": { "fuel": 55, "charge": 0, "expense": 0 } }
  ]
}
```

* **Kosten:** `energy` = Tank- und Ladevorgänge, `expenses` = Ausgaben, deren Kategorie als Kosten zählt (nicht Fahrt, Kilometerstand). Beträge in EUR, auf Cent gerundet.
* **`distanceKm`:** Strecke im Zeitraum aus echten Tachoständen (Tank-/Ladevorgänge ohne Schätzung und Ausgaben mit Tachostand, auch „Kilometerstand notieren“). Kilometer zählen erst ab dem ersten erfassten Tachostand; im Jahr vom letzten Stand vor Jahresbeginn (sonst dem ersten im Jahr) bis zum letzten im Jahr.
* **`costPerKm.total`:** alle Kosten im Zeitraum ÷ `distanceKm`. **`costPerKm.energy`:** Kosten der Tank-/Ladevorgänge mit echtem Tachostand nach dem ersten ÷ Strecke vom ersten bis zum letzten (die erste Füllung bezahlt die Strecke davor). Beide in €/km auf 4 Stellen, `null` ohne Strecke (nie 0).
* **`perMonth`:** Kosten ÷ `monthCount`, gezählt vom ersten Monat mit Kosten (im Jahr: frühestens Januar) bis zum laufenden Monat bzw. Dezember; Monate ohne Kosten zählen mit.
* **`currentMonth`, `previousMonth`:** laufender Monat und Vormonat, unabhängig von `year`.
* **`months`:** nur Monate mit Einträgen, neueste zuerst. `counts` je Eintragsart (`fuel`, `charge`, `expense`, `trip`, `odometer`), `byType` (Kosten je Art) und `byCategory` (Kosten je Kategorie) – so kann eine gefilterte Eintragsliste ihre Monatssumme bilden und ein Diagramm nach Kostengruppen stapeln, ohne zu rechnen.
* **`categories`:** Summe und Anzahl je Kategorie im Zeitraum, größte zuerst: `[{ "key": "Versicherung", "total": 300, "count": 1 }]`. Tank- und Ladevorgänge heißen `Tankfuellung:<Einheit>` (`Tankfuellung:l`, `Tankfuellung:kwh`, `Tankfuellung:kg`), damit Plug-in-Hybride Kraftstoff und Strom getrennt zeigen können; Namen, Farben und Gruppen liefert `GET /categories`.
* **`years`:** Jahre mit Kosten (gesamter Zeitraum, unabhängig von `year`), neueste zuerst – für eine Jahresauswahl.
* **`groups` (#180):** Summe, Anzahl und Anteil (`share`, % der Gesamtkosten) je Kostengruppe im Zeitraum: `[{ "key": "wartung", "total": 189, "count": 2, "share": 40.6 }]`. Es kommen immer alle Gruppen aus `GET /categories` in deren Reihenfolge (`kraftstoff` = Tanken und Laden, `fix`, `wartung`, `unterwegs`, `sonstiges`), auch ohne Kosten. Eigene Kategorien zählen zu ihrer Gruppe, freie Texte aus alten Importen zu `sonstiges`; Fahrten und Kilometerstand zählen nicht. Dieselbe Aufteilung steht je Monat in `months[].byGroup` und je Jahr in **`byYear`** (`[{ year, total, count, byGroup }]`, gesamter Zeitraum, neueste zuerst, unabhängig von `year`; für den Jahresvergleich).
* **`maintenancePer10000Km` (#180):** Summe der Gruppe `wartung` im Zeitraum ÷ `distanceKm` × 10.000, auf Cent gerundet; `null` ohne Strecke (nie 0).
* **`largestExpenses` (#180):** die fünf größten Einzelausgaben im Zeitraum, größte zuerst, ohne Tank-/Ladevorgänge, Fahrten und Kilometerstand: `[{ id, at, category, cost, vendor, description }]` (`id` wie in `GET /entries/:entryId`). Die Web-App muss dafür nicht mehr die ganze Eintragsliste laden.

Fehler: 400 `invalid_year`, 404 `vehicle_not_found` (auch für fremde Fahrzeuge).

### GET /vehicles/:vehicleId/consumption

Verbrauch, Mengen und CO₂ je Einheit (#82). Grundlage sind dieselben Full-to-Full-Abschnitte wie bei `/stats`; die Clients rechnen nichts nach.

```json
{
  "fuelType": "phev",
  "units": ["l", "kwh"],
  "byUnit": {
    "l": {
      "unit": "l", "avg": 4, "min": 4, "max": 4,
      "kmConsumed": 1000, "amountConsumed": 40, "amountBought": 70, "cost": 122.5, "avgPrice": 1.75, "fillCount": 2,
      "co2": { "factor": 2.37, "source": "default", "totalKg": 165.9, "gPerKm": 94.8 },
      "segments": [{ "fullId": "<fillup-uuid>", "date": "2026-01-20", "month": "2026-01", "km": 1000, "amount": 40, "consumption": 4 }],
      "months": [{ "month": "2026-01", "km": 1000, "amount": 40, "consumption": 4 }],
      "years": [{ "year": 2026, "fillCount": 2, "amountBought": 70, "cost": 122.5, "amountConsumed": 40, "kmConsumed": 1000, "consumption": 4, "co2Kg": 165.9 }]
    },
    "kwh": { "unit": "kwh", "...": "…" }
  },
  "energyCost": 140.7,
  "electricShare": 12.9,
  "co2": { "totalKg": 189.5, "gPerKm": 167.4 }
}
```

* `units`: vorhandene Einheiten, die zur Antriebsart passende zuerst (Plug-in-Hybrid: Liter, dann kWh); ohne Einträge die Standardeinheit
* `consumption`, `avg`, `min`, `max`: Einheit pro 100 km (l, kWh oder kg). Ein Abschnitt gehört zu Tag, Monat und Jahr der vollen Füllung, die ihn abschließt (Europe/Berlin). Monats-, Jahres- und Ø-Werte sind Menge ÷ Strecke aller Abschnitte im Zeitraum (nach km gewichtet), nicht der Mittelwert der Einzelwerte
* `amountBought`, `cost`, `fillCount`: alle Tank-/Ladevorgänge, auch ohne Tachostand; `amountConsumed`, `kmConsumed`: nur abgeschlossene Abschnitte
* CO₂: gekaufte Menge × Faktor (`factor` in kg je Einheit: Benzin 2,37, Diesel 2,65, Autogas 1,64, Erdgas 2,79, Strom 0,363 deutscher Strommix, Wasserstoff 0; Plug-in-Hybrid: Liter wie Benzin, kWh wie Strom); `gPerKm` aus dem Ø-Verbrauch. `null`, wenn kein Faktor bekannt ist. Hat das Fahrzeug einen eigenen Wert für Strom (`electricityCo2Factor`, #25), gilt dieser für die kWh; `co2.source` sagt, woher der Faktor stammt (`vehicle` oder `default`, `null` ohne Faktor)
* `electricShare`: Anteil der Ladekosten an den Energiekosten in %, nur bei mehreren Einheiten
* **Je Energieart (#140):** `energies` (Energiearten mit Einträgen, die des Standards zuerst) und `byEnergy` mit denselben Feldern wie `byUnit`, dazu `name`, `costShare` (% der Energiekosten) und `minor` (unter 10 %: Verbrauch nicht als Wert zeigen). `byUnit[u].energy` sagt, welche Energieart dort steht. CO₂-Faktor je Energieart.
* `byFuel` je Sorte: `fillCount`, `amount`, `cost`, `avgPrice`, `shareOfEnergy` (% der Menge der Energieart, z. B. 80 % Premium-Diesel) und bei Premium-Sorten `markup` (`perUnit`, `percent`, `basePrice`): Mehrpreis gegenüber dem mengengewichteten Ø Preis der übrigen Sorten derselben Energieart
* `costPer100km`: Energiekosten pro 100 km über alle Energiearten (wie `costPerKm.energy` in `/costs`); `fuels`, `defaultFuel`: Sorten des Fahrzeugs
* **Verbrauch ohne „voll geladen“ (#25):** Abschnitte begrenzt weiterhin eine volle Füllung (gilt als 100 %) **oder eine Ladung mit bekanntem `soc_after_pct`**. Die verbrauchte Menge im Abschnitt ist die geladene Menge minus die Änderung des Ladestands, in kWh umgerechnet mit dem Verhältnis kWh je Prozent aus den eigenen Ladungen des Fahrzeugs (Summe kWh ÷ Summe Prozentpunkte aller Ladungen mit Stand vorher **und** nachher). Das sind Wallbox-kWh inklusive Ladeverlusten, passend zur erfassten Menge; die Batteriegröße spielt keine Rolle. Zwischen zwei Ladungen mit gleichem Stand (z. B. immer auf 80 %) braucht es keine Umrechnung. Unterscheiden sich die Stände und lässt sich kWh je Prozent noch nicht bestimmen (keine Ladung mit Stand vorher und nachher), entfällt der Abschnitt; Abschnitte mit unstimmigen Ständen (Verbrauch unter 0) entfallen ebenfalls. Ohne Ladestände ist die Rechnung genau die bisherige von voll bis voll. Jeder Abschnitt trägt `method`: `full` oder `level`.
* **Summenmethode (#25):** `sumConsumption` = Menge aller Einträge nach dem ersten ÷ Strecke vom ersten bis zum letzten Eintrag mit echtem Tachostand (je Energieart). `coverage` (0–1) ist der Anteil dieser Strecke, den Abschnitte abdecken. Gibt es **keinen** Abschnitt, ist `avg` die Summenmethode (`avgMethod: "sum"`), sonst bleibt `avg` der Wert aus den Abschnitten (`avgMethod: "segments"`). Die Summenmethode ersetzt also nur fehlende Werte; bestehende Werte ändern sich nicht. Dasselbe gilt für `avgConsumption` und `avgMethod` je Energieart in `/stats`.
* **`chargeTypes` (#25):** Auswertung der Ladevorgänge (kWh) nach Ladeart, `null` ohne Ladevorgänge. `types` je Ladeart (`home`, `ac_public`, `dc`) und eine Gruppe **ohne Angabe** (`type: null`) mit `count`, `amount` (kWh), `cost`, `avgPrice` (€/kWh), `share` (% der kWh) und `avgPowerKw` (kWh ÷ Ladedauer, nur über Ladevorgänge mit Dauer). `homeShare` ist der Anteil zu Hause an den kWh **mit** Angabe (der Rest ist unterwegs), `typedShare` der Anteil der kWh mit Angabe. Ladevorgänge ohne Ladeart zählen also weder als „zu Hause“ noch als „unterwegs“.
* **Hauptkennzahl (#156):** `primary` `{ metric, unit, value }` legt die API fest, Clients zeigen sie nur an. Bei **Plug-in-Hybriden** ist es `costPer100km` (Einheit `eur_per_100km`) über Benzin **und** Strom, denn der Verbrauch in l allein unterschätzt die Energiekosten. Alle anderen Antriebsarten (Benziner, Diesel, Elektro, Vollhybrid …) bleiben bei `consumption` (Einheit `l`, `kwh` oder `kg` je 100 km der Hauptenergieart). Gibt es noch keine Strecke, bleibt auch ein Plug-in-Hybrid beim Verbrauch. Verbrauch je Einheit (`byUnit`, `byEnergy`) bleibt immer daneben verfügbar.
* `costPer100kmPeriods` (#156): `months` und `years`, neueste zuerst, je `{ period, cost, distanceKm, costPer100km }`. Energiekosten aller Tank-/Ladevorgänge im Zeitraum ÷ Strecke im Zeitraum aus echten Tachoständen (kostenlos geladen zählt als 0 €; `null` ohne Strecke, nie 0). Der Gesamtwert `costPer100km` lässt die erste Füllung außen vor (sie hat die Strecke davor bezahlt), Monats- und Jahreswerte zählen alle Füllungen im Zeitraum; sie weichen deshalb leicht ab. Einzelne Monate schwanken, wenn selten getankt wird; Jahreswerte sind stabiler. `best` und `worst` sind der günstigste und teuerste Monat mit mindestens `minPeriodKm` (100) km Strecke, `null` bei weniger als zwei solchen Monaten.

`/stats` liefert zusätzlich `energies` (je Energieart `avgPrice`, `avgConsumption`, `trend`, `minor`), jeder Abschnitt in `segments` hat `energy`. `/costs` liefert `energies` (Energiekosten je Energieart im Zeitraum mit Anteil).

Fehler: 404 `vehicle_not_found` (auch für fremde Fahrzeuge).

## Ausgaben (Entries) (Auth required)

`POST /entries` `{ "vehicleId", "category", "amountEur", "odometerKm", "occurredAt", "vendor", "description" }`. Pflicht sind `vehicleId`, `category` und `amountEur`. `category` ist ein Schlüssel aus `GET /categories` (siehe unten); unbekannte Kategorien lehnt die API mit 400 `unknown_category` ab, Premium- bzw. eigene Kategorien ohne passenden Tarif mit 403 `plan_required` (`feature`: `premiumCategories` bzw. `customCategories`).

* `GET /entries/:entryId` – einzelne Ausgabe
* `PATCH /entries/:entryId` – Felder `category`, `amountEur`, `odometerKm`, `occurredAt`, `vendor`, `description` (alle optional; `null` löscht optionale Felder)
* `DELETE /entries/:entryId` – 204

Beim Ändern bleibt die bisherige Kategorie immer erlaubt, auch nach dem Herabstufen oder bei alten Freitext-Kategorien aus früheren Importen.

## Kategorien (Auth required)

Die einzige Quelle für Kategorien ist `backend/src/services/categories.js`; Web-Frontend und Apps holen sie über die API.

`GET /categories` → `{ groups, categories, custom }`

* `groups`: Gruppen für Auswertungen `{ key, name, icon, color }` (`kraftstoff`, `fix`, `wartung`, `unterwegs`, `sonstiges`)
* `categories`: je Kategorie `{ key, name, icon, color, group, form, countsAsCost, plan, custom, selectable, available }`
  * `key` ist fest und steht so in `expenses.category`; `name`, `icon` (Font Awesome 6), `color` und `group` immer aus der API anzeigen
  * `form`: `expense` (Ausgabe), `trip` (Fahrt), `odometer` (nur Kilometerstand) oder `fillup` (Tank-/Ladevorgang, nur für Name und Icon)
  * `countsAsCost: false` (Fahrt, Kilometerstand) zählt in keiner Kostensumme
  * `plan`: `free` oder `plus`; `available` sagt, ob der Benutzer sie für neue Einträge wählen kann. Gesperrte mit Hinweis „mit Plus“ anzeigen statt weglassen
  * `selectable: false` für Tankfüllung, Fahrt und Kilometerstand (eigene Formulare)
  * eigene Kategorien: `custom: true`, `id`, `key` = `custom:<id>`
  * alte Freitext-Kategorien aus früheren Importen: `legacy: true`, nicht wählbar
* `custom`: `{ max, used, canCreate, icons, colors, nameMaxLength }` – erlaubte Symbole und Farben für eigene Kategorien
* Antwort mit `Cache-Control: private, max-age=300` und `ETag` (`If-None-Match` → 304)

Feste Kategorien: Free – `Versicherung`, `Steuer`, `TUV`, `Werkstatt`, `Reparatur`, `Wartung`, `Inspektion`, `Reifen`, `Sonstiges` (plus `Fahrt`, `Kilometerstand`); Plus – `Dekor` (Zubehör & Dekor), `Pflege`, `Parken`, `Maut`, `Leasing`.

Eigene Kategorien (Tarif-Recht `customCategories`, Plus: 10 je Benutzer):

* `POST /categories` `{ "name", "icon", "color", "group" }` → 201 Kategorie. Fehler: 400 `missing_name`, `name_too_long`, `invalid_icon`, `invalid_color`, `invalid_group`, `name_taken` (Name einer festen Kategorie); 409 `name_taken`; 403 `plan_required` oder `category_limit_reached`
* `PATCH /categories/:categoryId` – dieselben Felder, alle optional (auch nach dem Herabstufen erlaubt)
* `DELETE /categories/:categoryId?moveTo=<key>` → `{ deleted, moved, moveTo }`. Hängen Ausgaben daran, ist `moveTo` Pflicht (sonst 409 `category_in_use` mit `entries`); Ziel muss eine wählbare Ausgaben-Kategorie sein (400 `invalid_moveTo`)

Fremde oder ungültige IDs liefern 404 `entry_not_found`.

## Offline-Sync (#119)

Die Apps erfassen auch ohne Netz und übertragen später. Dafür gibt es vier Bausteine.

**1. ID vom Gerät.** `POST /vehicles`, `/fillups`, `/entries` und `/trips` nehmen eine optionale `id` (UUID) an. Fehlt sie, vergibt der Server eine. Eine zweite Übertragung mit derselben `id` und demselben Inhalt legt nichts doppelt an, sondern liefert die erste Antwort, mit dem Header `Idempotent-Replayed: true`. Mit anderem Inhalt: 422 `idempotency_key_reused`. Ist die `id` schon anderweitig vergeben (anderes Konto oder nach Ablauf der 30 Tage): 409 `duplicate_id`. Keine UUID: 400 `invalid_id`.

**2. Header `Idempotency-Key`** (1 bis 200 Zeichen) für jede anlegende `POST`-Anfrage, gleiches Verhalten. Läuft die erste Anfrage noch, kommt 409 `idempotency_in_progress` mit `Retry-After: 2`. Gespeichert werden nur erfolgreiche Antworten (2xx), 30 Tage lang je Konto; nach einem Fehler läuft die Wiederholung neu. Tarifgrenzen und alle Prüfungen gelten wie beim ersten Versuch, nachgereichte Einträge werden also genauso geprüft.

**3. `GET /sync/changes?since=…`** liefert alles, was sich seit `since` (ISO 8601) geändert hat:

```json
{
  "server_time": "2026-12-25T12:00:00.000Z",
  "next_since": "2026-12-25T11:58:00.000Z",
  "since": "2026-12-24T08:00:00.000Z",
  "full": false,
  "vehicles": [ { "id": "…", "role": "owner", "updated_at": "…", "...": "wie GET /vehicles" } ],
  "fillups": [ { "id": "…", "vehicle_id": "…", "filled_at": "…", "created_at": "…", "updated_at": "…" } ],
  "entries": [ "… wie GET /vehicles/:id/entries" ],
  "trips": [ "… wie GET /vehicles/:id/trips" ],
  "deleted": [ { "type": "fillup", "id": "…", "vehicle_id": "…", "deleted_at": "…" } ]
}
```

- Ohne `since` oder mit einem `since` älter als 90 Tage kommt der vollständige Stand mit `full: true` und leerem `deleted`. Gelöschte Datensätze bewahrt der Server 90 Tage auf.
- Den nächsten Abgleich startet die App mit `next_since`. Es liegt zwei Minuten vor `server_time`, damit Änderungen aus gleichzeitig laufenden Anfragen nicht verloren gehen. Einzelne Datensätze kommen dadurch doppelt; die App überschreibt nach `id`.
- Neu geteilte Fahrzeuge kommen mit allen Einträgen. Entzogener Zugriff, verlassene und gelöschte Fahrzeuge stehen in `deleted` mit `type: "vehicle"`; ihre Einträge stehen dann nicht einzeln dort.
- `filled_at` bzw. `occurred_at` bzw. `started_at` ist der Zeitpunkt des Tankens, der Ausgabe oder der Fahrt. `created_at` ist der Zeitpunkt der Übertragung, `updated_at` der der letzten Änderung. Bei Fahrzeugen, Tank- und Ladevorgängen, Ausgaben und Fahrten setzt die Datenbank `updated_at` bei jeder Änderung selbst.

**4. Konflikte und Löschungen.** Ohne weitere Angabe gilt die letzte Änderung, die den Server erreicht (last write wins). Wer das verhindern will, schickt beim `PATCH` den zuletzt gelesenen Stand mit, siehe **5.** Ist ein Eintrag inzwischen gelöscht, antworten `GET`, `PATCH` und `DELETE` wie bisher mit 404 (`fillup_not_found`, `entry_not_found`, `trip_not_found`), zusätzlich mit `deleted: true` und `deleted_at`. So kann die App den lokalen Eintrag verwerfen, statt erneut zu senden.

**5. Konflikte erkennen (#266).** `PATCH` auf `/vehicles/:id`, `/fillups/:id`, `/entries/:id` und `/trips/:id` nimmt optional `expectedUpdatedAt` an: `updated_at`, wie das Gerät es zuletzt gelesen hat (ISO 8601, so genau wie in der Antwort, also auf Millisekunden).

- **Stand passt:** Die Änderung wird gespeichert, die Antwort enthält das neue `updated_at` für die nächste Änderung.
- **Stand passt nicht**, weil ein anderes Gerät oder die Web-App den Datensatz inzwischen geändert hat: `409 conflict` mit `message` und dem aktuellen `updated_at`; gespeichert wird nichts. Die App lädt den Datensatz neu (`GET` bzw. `/sync/changes`), zeigt beide Fassungen oder wendet ihre Änderung erneut an und schickt dann den neuen Stand mit.
- Die Prüfung läuft auch bei gleichzeitigen Anfragen sicher: Von mehreren `PATCH` mit demselben Stand gewinnt genau eine.
- Kein Zeitpunkt: 400 `invalid_expectedUpdatedAt`. Ohne die Angabe bleibt alles wie bisher.

```json
{ "error": "conflict", "message": "Das wurde inzwischen an anderer Stelle geändert. Bitte neu laden und dann noch einmal ändern.", "updated_at": "2026-12-27T10:15:00.123Z" }
```

## Listen seitenweise laden

Alle Endpunkte, die eine Liste von Datensätzen liefern, kommen seitenweise (#160) – auch ohne Angabe:

```json
{
  "data": [ ... ],
  "pagination": { "current_page": 1, "per_page": 25, "total": 148, "total_pages": 6, "has_more": true }
}
```

* `page` (ab 1, Standard 1) und `per_page` (Standard 25, höchstens 100; mehr wird begrenzt, `pagination.per_page` nennt die tatsächliche Größe). `limit` ist ein Alias für `per_page`. Ungültige Werte: 400 `invalid_page` bzw. `invalid_per_page`.
* Die Reihenfolge ist eindeutig (zuletzt nach `id`), damit beim Blättern nichts doppelt kommt oder fehlt. Hinter der letzten Seite kommt `data: []` mit der Gesamtzahl.
* Betroffen: `GET /vehicles`, `/vehicles/:id/fillups`, `/vehicles/:id/entries`, `/vehicles/:id/trips`, `/vehicles/:id/timeline`, `/vehicles/:id/media`, `/media`, `/invitations`, `/auth/tokens`, `/auth/users`, `/feedback`.
* Nicht betroffen (keine Liste von Datensätzen bzw. berechnet und kurz): Einzelabrufe, `/stats`, `/consumption`, `/costs`, `/reminders`, `/categories`, `/vehicles/:id/members`, `/stations`, `/charging-stations`, `/trips/summary`, Plan-Verlauf.

### GET /vehicles/:vehicleId/timeline

Die **Eintragsliste** eines Fahrzeugs: Tank-/Ladevorgänge, Ausgaben und Fahrten gemischt, neueste zuerst – damit Clients für die Liste nicht alle Einträge laden und selbst zusammenführen.

* Query: `page`, `per_page`, `type` (kommagetrennt: `fuel`, `charge`, `expense`, `trip`, `odometer`), `year` (Europe/Berlin), `q` (Suche in Ort, Beschreibung, Kategorie, Start und Ziel; `%` und `_` gelten wörtlich), `missing_odometer` (`1`/`true`: nur Tank-/Ladevorgänge ohne echten Tachostand, also fehlend oder nur geschätzt; mit den anderen Filtern kombinierbar, #187)
* `data[]`: `type` (`fillup`, `entry`, `trip` – zum Bearbeiten über den jeweiligen Endpunkt), `kind`, `id`, `at`, `category`, `cost`, `countsAsCost`, `amount`, `unit`, `fuel`, `odometer_km`, `odometer_estimated`, `is_full`, `skip_previous`, `place`, `description`, Fahrten zusätzlich `purpose`, `distance_km`, `start_place`, `end_place`; `consumption` (Verbrauch pro 100 km des Abschnitts, den eine volle Füllung abschließt; `null` bei nebenbei getankten Energiearten, #140); `created_by`, `created_by_name`
* `months`: Summen der Monate auf dieser Seite – über den **ganzen** Monat und mit denselben Filtern (`{ month, count, total }`; Fahrten und km-Notizen zählen nicht als Kosten)
* `years`, `kinds`: Jahre und Anzahl je Art **ohne** Filter, für Jahresauswahl und Filter-Chips
* `missingOdometer`: Anzahl der Tank-/Ladevorgänge ohne echten Tachostand, **ohne** Filter (gleiche Zählung wie in `/stats`), für einen Hinweis wie „3 Tankfüllungen ohne Kilometerstand“ (#187)
* Fehler: 400 `invalid_type`, `invalid_year`, `invalid_missing_odometer`, `invalid_page`, `invalid_per_page`; 404 `vehicle_not_found`

## Budget und Kostenprognose (#80)

`GET /vehicles/:vehicleId/budget` (alle mit Zugriff) liefert:
- **`budget`:** `{ monthlyTotal, byGroup, updatedAt }`, ohne Budget `null`.
- **`month` und `year`:** Ist gegenüber Budget im laufenden Monat bzw. Jahr (Europe/Berlin), auch je Kostengruppe. Das Jahresbudget ist das Zwölffache. `status`: `ok`, `near` (ab 80 %), `over`; ohne Budget `null`.
- **`forecast`:** Prognose bis 31.12. mit `total` = `actual` (bisher) + `expected` (Posten in `items`).
  - **Energie:** je verbleibendem Monat die Kosten des Vorjahresmonats, sonst der Ø der letzten sechs Monate mit Daten; im laufenden Monat abzüglich des schon Getankten (`basis`: `previous_year`, `average`).
  - **Termine bis Jahresende** aus den Fristen und Bauteilen, auch überfällige aus diesem Jahr (`due`, `overdue`): Versicherung und Steuer mit `insurancePremium` bzw. `taxAmount` aus den Fahrzeugdaten, sonst dem letzten Betrag; TÜV und Wartung mit dem letzten Betrag; Bauteile mit dem Ø ihrer Kosten. Ohne bekannten Betrag ist `amount` `null` und zählt nicht mit.
  - **Parken & Maut und Sonstiges:** Ø je Monat der letzten zwölf Monate, anteilig (`average_12_months`).
  - Werkstatt und Reparaturen ohne Termin zählen nicht.
  - `exceedsBudget` und `overBy`, wenn ein Jahresbudget besteht.

`PUT /vehicles/:vehicleId/budget` `{ "monthlyTotal": 150, "byGroup": { "kraftstoff": 100 } }` legt das Budget fest; Antwort wie GET. Nur der Besitzer (403 `owner_only`); Festlegen braucht die Tariffunktion `budget` (403 `plan_required`). Alles leer bzw. `null` entfernt das Budget. Fehler: 400 `invalid_monthlyTotal`, `invalid_byGroup` (unbekannte Gruppe oder Betrag außerhalb von 0 bis 100.000).

Der Monatsbericht nennt für Fahrzeuge mit Budget den Stand im Monat und die Prognose fürs Jahr, mit Hinweis, wenn sie das Budget voraussichtlich überschreitet.

## Fahrzeug archivieren: verkauft oder stillgelegt (#79)

Ein Fahrzeug hat einen **Status**: `active`, `sold` (verkauft) oder `decommissioned` (stillgelegt). Verkaufte und stillgelegte Fahrzeuge sind **archiviert**.

* **Setzen:** `PATCH /vehicles/:vehicleId` `{ "status": "sold", "saleDate", "saleOdometerKm", "salePrice" }` bzw. `{ "status": "decommissioned", "decommissionedFrom", "decommissionedUntil" }`. Ohne `saleDate` gilt heute (oder ein schon gespeichertes Verkaufsdatum), ohne `decommissionedFrom` heute. Die Antworten und `GET /vehicles` enthalten `status`, `sale_date`, `sale_price`, `sale_odometer_km`, `decommissioned_from`, `decommissioned_until`. **Der Status wird nie geraten:** Ein Fahrzeug mit Verkaufsdatum (#45) bleibt aktiv, bis der Besitzer es archiviert. „Abgemeldet bis“ ist nur eine Angabe, das Fahrzeug wird nie automatisch wieder aktiv.
* **Nur lesbar:** Alle Daten und Statistiken bleiben abrufbar (auch Export und Service-Ansicht). Jede schreibende Anfrage zum Fahrzeug (Einträge, Tanken/Laden, Fahrten, Import, Bilder, Bauteile und Intervalle, Teilen, Fahrzeugdaten) antwortet mit **409** `{ "error": "vehicle_archived", "message": "…", "status": "sold" }`. Erlaubt bleiben: Reihenfolge (`sortOrder`), die Angaben zu Verkauf und Stilllegung, Wiederaktivieren, das Fahrzeug löschen sowie Mitglieder und offene Einladungen entfernen. Eine Anfrage, die zugleich `status: "active"` setzt, darf auch andere Felder ändern.
* **Wieder aktivieren:** `PATCH /vehicles/:vehicleId` `{ "status": "active" }`. Verkauf in Stilllegung ändern (und umgekehrt) braucht keinen weiteren Platz.
* **Grenzen** (nur mit `PLAN_LIMITS_ENABLED`, siehe Tarife): Anlegen und Wiederaktivieren zählen die aktiven Fahrzeuge des Kontos (`maxVehicles`), Archivieren die archivierten (`maxArchivedVehicles`); sonst 403 `plan_required` mit dem jeweiligen `feature`. Herabstufen löscht nichts.
* **Liste:** `GET /vehicles?status=active|archived|all` (Standard `all`; archivierte bleiben in der Liste, damit Apps sie nicht verlieren; sonst 400 `invalid_status`).
* **Erinnerungen und Mails:** Für archivierte Fahrzeuge liefert `/reminders` eine leere Liste, und es gibt weder Termin-, „Kilometerstand nachtragen“- und „lange kein Eintrag“-Mails/Pushes noch Monatsbericht.
* Fehler beim Setzen: 400 `invalid_status`, `invalid_saleOdometerKm`, `invalid_decommissionedFrom`, `invalid_decommissionedUntil`.

## Passwort und 2FA (Auth required)

* `POST /auth/password` `{ "currentPassword", "newPassword" }` – widerruft alle bestehenden Tokens und Gerätesitzungen und gibt `{ "token" }` zurück (aus einer App zusätzlich `refreshToken`, `expiresIn`, `session`). Fehler: 401 `invalid_current_password`, 400 `password_too_short` | `password_too_long`
* `POST /auth/mfa/setup` – erzeugt ein TOTP-Secret `{ "secret", "otpauthUrl" }` (noch nicht aktiv)
* `POST /auth/mfa/enable` `{ "code" }` – aktiviert 2FA nach korrektem Code
* `POST /auth/mfa/disable` `{ "password", "code" }` – deaktiviert 2FA

Bei aktivem 2FA antwortet `POST /auth/login` ohne `code` mit 401 `{ "error": "mfa_required", "mfaToken": "…" }`. Das `mfaToken` ist 5 Minuten gültig und wird mit dem Code an `POST /auth/login/mfa` `{ "mfaToken", "code" }` geschickt; die Antwort enthält dann das Zugangstoken. Ein falscher Code liefert 401 `invalid_mfa_code`, ein abgelaufenes `mfaToken` 401 `invalid_mfa_token`. Alternativ kann `code` direkt bei `/auth/login` mitgeschickt werden. Ist 2FA beim Konto nicht aktiv, wird ein mitgeschickter `code` ignoriert – Clients dürfen ein optionales Code-Feld also immer mitsenden; geprüft wird dann nur das Passwort. **Jeder Code gilt nur einmal** (RFC 6238, 5.2): ein bereits verwendeter oder ein älterer Code als der zuletzt akzeptierte liefert ebenfalls `invalid_mfa_code` – auch beim Aktivieren und Abschalten der 2FA. Clients sollten nach einem erfolgreichen Login also nicht denselben Code erneut senden.

**Fehlversuche:** Login: nach 10 falschen Versuchen je Kombination aus IP-Adresse und E-Mail sowie nach 50 falschen Versuchen je IP-Adresse über alle Konten antwortet `/auth/login` dieser IP 15 Minuten lang mit 429 `too_many_attempts`; andere IP-Adressen sind nicht betroffen, ein Konto lässt sich also nicht von Fremden aussperren. Eine erfolgreiche Anmeldung hebt nur die Sperre dieser IP für dieses Konto auf. 2FA und Passwortänderung: nach 5 falschen 2FA-Codes bzw. 10 falschen Passwörtern je Konto 429 `too_many_attempts` (setzt jeweils ein korrektes Passwort bzw. eine Anmeldung voraus). Die IP-Adresse kommt über `X-Forwarded-For` von nginx bzw. dem PHP-Frontend; die API übernimmt den Header nur von lokalen bzw. privaten Adressen.

**Registrierung:** Mit `REGISTRATION_ENABLED=false` antwortet `POST /auth/register` mit 403 `registration_disabled`. TOTP: 30 Sekunden, 6 Stellen, SHA1 (kompatibel mit Google Authenticator, Aegis, 1Password usw.).

`GET /whoami` liefert zusätzlich `is_admin`.

## Passkeys (#2)

Anmelden mit Face ID, Fingerabdruck, Windows Hello oder Sicherheitsschlüssel (WebAuthn) – ohne E-Mail, Passwort und 2FA-Code. Die API speichert nur den öffentlichen Schlüssel; Nutzerprüfung am Gerät ist Pflicht, deshalb ersetzt ein Passkey Passwort **und** 2FA. Das Passwort bleibt als Rückfallweg. Ein externer Dienst ist nicht beteiligt (`@simplewebauthn/server`).

**Einrichtung:** Ein Passkey gehört zu einer Domain (Relying Party ID). Standard ist der Host aus `APP_URL`, erlaubte Herkunft dessen Origin. Abweichend `WEBAUTHN_RP_ID` und `WEBAUTHN_ORIGINS` (kommagetrennt) in `infra/.env`. Nur über HTTPS (Ausnahme `http://localhost`), keine IP-Adressen. Ohne gültige Angaben ist `passkeys_enabled` in `/health` `false`, und alle Passkey-Endpunkte antworten mit 400 `passkeys_not_configured`. **Ändert sich die Domain, funktionieren vorhandene Passkeys nicht mehr.**

**Anlegen** (angemeldet):

1. `POST /auth/passkeys/register/options` `{ "currentPassword" }` → `{ "options", "challengeId" }`. `options` ist `PublicKeyCredentialCreationOptionsJSON` für `navigator.credentials.create()` (auffindbarer Passkey, `userVerification: required`, bereits eingerichtete Passkeys in `excludeCredentials`). Das Passwort ist nötig, damit ein entwendetes Token allein keinen dauerhaften Zugang schafft. Fehler: 401 `invalid_current_password`, 409 `too_many_passkeys` (höchstens 20), 429 `too_many_attempts`.
2. `POST /auth/passkeys/register` `{ "challengeId", "response", "name" }` → 201 Passkey. `response` ist `RegistrationResponseJSON` (z. B. `PublicKeyCredential.toJSON()`). Ohne `name` heißt er „Passkey N“. Fehler: 400 `invalid_challenge` (unbekannt, abgelaufen oder schon verwendet; 5 Minuten gültig), `invalid_passkey_response`, 409 `passkey_exists`.

**Anmelden** (öffentlich):

1. `POST /auth/passkeys/login/options` → `{ "options", "challengeId" }` für `navigator.credentials.get()`, ohne `allowCredentials`: Der Browser bietet alle Passkeys für diese Domain an. Für Autofill im E-Mail-Feld (`autocomplete="username webauthn"`) mit `mediation: "conditional"`.
2. `POST /auth/passkeys/login` `{ "challengeId", "response", "device" }` → wie `POST /auth/login` (`token`, `user`; mit `device` aus einer App zusätzlich Gerätesitzung, #117). Fehler: 400 `invalid_challenge`, 401 `unknown_passkey` (auf dem Server gelöscht), 401 `invalid_passkey_response`. Fehlversuche zählen wie beim Login je IP-Adresse (429 nach 50).

**Verwalten:** `GET /auth/passkeys` (seitenweise; `id`, `name`, `device_type`, `backed_up` = synchronisiert, `transports`, `created_at`, `last_used_at`; kein Schlüssel), `PATCH /auth/passkeys/:passkeyId` `{ "name" }`, `DELETE /auth/passkeys/:passkeyId` (204). Fehler: 404 `passkey_not_found`, 400 `invalid_name`.

**Apps:** Native Passkeys auf iOS brauchen Associated Domains (`webcredentials:`), also das kostenpflichtige Apple-Programm; bis dahin nutzt die iOS-App Passwort und 2FA.

**Android (#194):** Der Credential Manager prüft `/.well-known/assetlinks.json` auf der Domain der Relying Party und meldet als Herkunft `android:apk-key-hash:<base64url des SHA-256-Fingerabdrucks>` statt einer https-Adresse. Beides entsteht aus `ANDROID_APPS` in `infra/.env` (`paket=fingerabdruck`, kommagetrennt; Standard: die offizielle App `de.biazu.app`). Die API erlaubt diese Herkünfte zusätzlich zu `WEBAUTHN_ORIGINS`, sodass die offizielle App auch mit selbst gehosteten Servern Passkeys nutzen kann (nginx muss die Datei an die API weiterleiten, siehe `infra/nginx/fuelstat.conf.example`).

`GET /.well-known/assetlinks.json` (außerhalb von `/api/v1`, öffentlich) liefert je Paket eine Aussage mit `delegate_permission/common.handle_all_urls` (App Links: Mail-Links auf `/pages/email_bestaetigen.php` und `/pages/passwort_zuruecksetzen.php` öffnen die App, wenn sie diese Domain kennt; die offizielle App kennt nur biazu.de) und `delegate_permission/common.get_login_creds` (Passkeys und gespeicherte Anmeldedaten). Mit `ANDROID_APPS=aus` 404.

## Tachostand-Prüfung

`POST`/`PATCH` auf `/fillups` und `/entries` speichern immer, liefern aber `warnings` mit, wenn der Tachostand unplausibel wirkt (z. B. nach einem Tippfehler; ein Tachotausch bleibt möglich):

```json
"warnings": [{ "code": "lower_than_previous", "refDate": "2026-02-01", "refKm": 11000, "message": "Niedriger als der Tachostand vom 01.02.2026 (11.000 km)." }]
```

| `code` | Bedeutung |
|---|---|
| `lower_than_previous` | kleiner als ein Eintrag an einem früheren Tag |
| `higher_than_next` | größer als ein Eintrag an einem späteren Tag |
| `jump` | mehr als 2.000 km und mehr als 800 km pro Tag seit dem letzten Eintrag |
| `below_purchase` | kleiner als der Tachostand bei Anschaffung (nur ohne früheren Eintrag) |

Verglichen wird mit allen echten Tachoständen des Fahrzeugs (Tankfüllungen, Ladungen, Ausgaben, Fahrten); fehlende und geschätzte Werte zählen nicht.

**Vor dem Speichern prüfen:** `GET /vehicles/:vehicleId/odometer-check?odometerKm=61000&at=2026-12-27&excludeId=…` liefert `{ "warnings": [ … ] }` mit denselben Regeln, speichert aber nichts. `at` ist ein Zeitpunkt oder ein Datum (Standard: jetzt), `excludeId` der gerade bearbeitete Eintrag. Lesezugriff aufs Fahrzeug genügt. Fehler: 400 `invalid_odometerKm`, `invalid_at`, `invalid_excludeId`; 404 `vehicle_not_found`. Die Web-App zeigt so die Warnung schon beim Tippen (`includes/tacho_pruefung.php`), die Apps können es genauso nutzen.

## Tankfüllungen: vollgetankt und Lücken

`POST /fillups` übernimmt `isFull` (Standard `true`) und `skipPrevious` (Standard `false`). Eine Vollbetankung mit `skipPrevious = true` ist ein neuer Startpunkt für die Verbrauchsberechnung: Über die Lücke davor wird kein Verbrauch berechnet.

## CSV-Import (Auth required)

`POST /vehicles/:vehicleId/import`

```json
{
  "fillups": [{ "filledAt": "2026-01-05", "odometerKm": 38337, "amount": 33.5, "totalCostEur": 61.2, "station": "Aral", "isFull": true, "skipPrevious": false, "unit": "l" }],
  "entries": [{ "occurredAt": "2026-01-02", "category": "Versicherung", "amountEur": 420, "odometerKm": null, "vendor": "HUK", "description": "Jahresbeitrag" }]
}
```

* max. 1000 Zeilen pro Anfrage, alles in einer Transaktion
* bei ungültigen Zeilen 400 `invalid_rows` mit `rows: [{ type, index, error }]`, es wird nichts importiert
* `unit` je Zeile gilt nur bei Plug-in-Hybriden (`l` oder `kwh`), sonst immer die Einheit des Fahrzeugs
* `odometerKm` darf bei Tank- und Ladevorgängen fehlen (später nachtragen)
* Ausgaben dürfen `parts` mitbringen (#78, Regeln wie bei `POST /entries`; nur bei Kategorien mit Bauteilen, sonst `parts_not_allowed`). Das Web-Frontend erkennt die CSV-Spalte „Bauteile“ (Namen oder Schlüssel, getrennt mit `|` oder Komma, der Export schreibt sie); unbekannte Namen werden ausgelassen
* Ladevorgänge dürfen `chargeType`, `socBeforePct`, `socAfterPct` und `chargeMinutes` mitbringen (#25, Regeln wie bei `POST /fillups`); bei Tankzeilen sind sie ein Fehler (`charge_fields_kwh_only`). Das Web-Frontend erkennt die CSV-Spalten „Ladeart“, „Ladestand vorher (%)“, „Ladestand nachher (%)“ und „Ladedauer (min)“ (der Export schreibt sie bei Fahrzeugen, die laden); Dateien ohne diese Spalten bleiben gültig
* Duplikate werden übersprungen: Tank- bzw. Ladevorgang mit gleichem Datum, Tachostand und gleicher Einheit (ohne Tachostand: zusätzlich gleiche Menge), Ausgabe mit gleichem Datum, Kategorie und Betrag
* Antwort 201: `{ "imported": { "fillups", "entries" }, "skipped": { "fillups", "entries" }, "duplicates": [{ type, index }], "warnings": [{ type, index, code, message, … }] }`; `index` bezieht sich auf die Position in `fillups` bzw. `entries`, `warnings` wie bei der Tachostand-Prüfung
* `"dryRun": true`: alles prüfen, aber nichts speichern (Antwort 200 mit `dryRun: true`); die Import-Vorschau im Frontend markiert damit doppelte Zeilen und unplausible Tachostände
* Ungültige IDs in der URL (keine UUID) liefern 404 wie unbekannte Einträge

## Service-Historie je Bauteil (#78)

An Einträgen der Kategorien **Werkstatt, Reparatur, Wartung, Inspektion und Reifen** (`allowsParts: true` in `GET /categories`) lassen sich Bauteile angeben. Aus den Einträgen entsteht je Bauteil eine Historie mit Lebensdauer und nächstem Wechsel.

* **Bauteile:** `GET /vehicles/:vehicleId/parts` liefert die eingebauten Bauteile mit festen Schlüsseln (`oil` Motoröl & Filter, `spark_plugs`, `timing_belt`, `brake_pads_front`, `brake_pads_rear`, `brake_discs`, `brake_fluid`, `tires_summer`, `tires_winter`, `battery_12v`, `cabin_filter`, `ac_service`) und die **eigenen Bauteile des Fahrzeugs** (Schlüssel `custom:<id>`, höchstens 30, 1–40 Zeichen). Eigene Bauteile anlegen und umbenennen darf, wer Einträge erfassen darf; Löschen entfernt es von allen Einträgen (die Einträge bleiben). Es gibt **keine Standardintervalle**: Fälligkeiten kommen nur aus dem eigenen Intervall oder der eigenen Historie.
* **An Einträgen:** `POST`/`PATCH /entries` nehmen `parts` an, jedes Element ein Schlüssel oder `{ "key", "costShare" }`. Antworten, `GET /entries/:id`, `GET /vehicles/:id/entries` und die Eintragsliste (`/timeline`, nur Ausgaben) liefern `parts` als `[{ key, name, cost_share }]`. Fehler: 400 `parts_not_allowed` (Kategorie ohne Bauteile), `unknown_part`, `duplicate_part`, `invalid_parts`, `too_many_parts` (höchstens 12), `invalid_costShare`, `cost_share_exceeds_amount` (die Anteile dürfen den Betrag nicht übersteigen, auch nicht nach einer Änderung des Betrags). **Beim `PATCH` lässt ein fehlendes `parts` die Bauteile stehen**, `[]` oder `null` löscht sie, ein Wechsel auf eine Kategorie ohne Bauteile entfernt sie (ältere Clients ohne Bauteile löschen also nichts). Bestehende Einträge bekommen keine Bauteile geraten.
* **Kosten je Bauteil:** der Kostenanteil, wenn angegeben; der ganze Betrag nur bei genau **einem** Bauteil im Eintrag; sonst unbekannt (`null`). Der Betrag wird nie gleichmäßig verteilt.
* **Intervall:** `PUT /vehicles/:vehicleId/part-intervals/:partKey` `{ "intervalMonths", "intervalKm" }` (Besitzer; Zeit und/oder km, was zuerst kommt; beide `null` löscht). Für `oil` gelten weiter `oilIntervalMonths`/`oilIntervalKm` der Fahrzeugangaben, dort steht der Wert nur einmal.
* **Übersicht:** `GET /vehicles/:vehicleId/service` liefert je Bauteil mit Wechseln oder Intervall: `changes`, `last` (Datum, Tachostand, Kosten, Anbieter), `history` (neueste zuerst, höchstens `history_limit` = 20), `total_cost`, `interval`, `lifetime` und `next`. **`lifetime`** (`avgKm`, `avgMonths`, `lastKm`, `lastMonths`) braucht mindestens zwei Wechsel; km zählen nur, wenn beide Wechsel einen Tachostand haben. **`next`** (`due_date`, `due_km`, `days`, `status`, `source`) kommt aus dem eigenen Intervall (`source: "interval"`, `status` `ok`, `bald` oder `ueberfaellig`) oder, ohne Intervall, aus der Ø-Lebensdauer (`source: "lifetime"`): Das ist nur eine Schätzung und heißt nie `ueberfaellig`, höchstens `bald`. Ohne Intervall und mit nur einem Wechsel ist `next` `null`. Die dringendsten Bauteile stehen zuerst.

## Fälligkeiten (Auth required)

`GET /vehicles/:vehicleId/reminders` – Liste mit `title`, `category`, `kind` (`due` = Termin mit Fälligkeit, `info` = nur letzter Eintrag), `last`, `last_odometer_km` und `last_description` (letzter Eintrag der Kategorie), `due_date`, `due_km`, `status` (`ok`, `bald`, `ueberfaellig`, `unbekannt`), `days` und `source` (`eintrag`, `erstzulassung`, `faelligkeitsmonat`, bei Bauteilen `bauteil` und `lebensdauer`). Regeln: TÜV alle 24 Monate, Wartung/Inspektion alle 12 Monate oder 15.000 km (bzw. das Intervall des Fahrzeugs), Versicherung und Steuer jährlich, jeweils ab dem letzten Eintrag. Ohne TÜV-Eintrag zählt die Erstzulassung nur für den ersten TÜV (+36 Monate), solange er bevorsteht; liegt er zurück, ist der TÜV ohne Eintrag `unbekannt`. Ist für Versicherung oder Steuer ein Fälligkeitsmonat hinterlegt, gilt der nächste 1. dieses Monats. Die Zeile `Reifen` (`kind: info`) zeigt nur den letzten Wechsel, ohne Fälligkeit (Status `unbekannt`); sie entfällt, sobald Sommer- oder Winterreifen als Bauteil einen Termin haben (#206), weil sie denselben Wechsel wiederholen würde. **Gruppen (#206):** Jede Zeile hat `group`, die Liste ist danach geordnet: `deadline` (Fristen: TÜV, Wartung/Inspektion, Versicherung, Steuer), `part` (Bauteile mit eigenem Intervall), `estimate` (Schätzungen aus der Ø-Lebensdauer), `info` (letzter Reifenwechsel). Clients zeigen die Gruppen in dieser Reihenfolge, z. B. mit Zwischenüberschriften „Fristen“ und „Bauteile“. „bald“ = innerhalb der Vorlaufzeit (Standard 30 Tage) oder weniger als 1.000 km. Für km-Fälligkeiten zählt der aktuelle Tachostand = der jüngste echte Wert (nicht der höchste).

**Bauteile (#78):** Hinter diesen festen Terminen folgen Zeilen zu Bauteilen mit Wechseln, für die es einen nächsten Wechsel gibt: `category` ist `part:<key>`, dazu `part_key` und `icon`, `kind: "due"`. `source: "bauteil"` heißt, das eigene Intervall des Fahrzeugs bestimmt den Termin (Status wie oben, auch `ueberfaellig`); `source: "lebensdauer"` ist eine Schätzung aus der bisherigen Ø-Lebensdauer (ab zwei Wechseln) und heißt **nie** `ueberfaellig`, höchstens `bald`. Für Schätzungen verschickt die API weder Mail noch Push. Wartung/Inspektion und Reifen bleiben unverändert; für `oil` gilt das Ölintervall der Fahrzeugangaben. Ohne Bauteile ändert sich die Antwort nicht. Clients, die `category` in einer festen Liste nachschlagen, sollten unbekannte Werte allgemein darstellen.

## E-Mail-Benachrichtigungen (Auth required)

* `GET /auth/mail-settings` – Einstellungen; das Passwort wird nie zurückgegeben, nur `has_password`
* `PUT /auth/mail-settings` – `smtpHost`, `smtpPort` (25, 465, 587, 2525), `smtpSecurity` (`tls`, `starttls`, `none`), `smtpUser`, `smtpPassword` (nur senden, wenn es sich ändert), `clearPassword`, `fromAddress`, `toAddress`; optional `remindersEnabled`, `reminderDays` (1–180), `monthlyReport` – fehlen sie, bleiben sie unverändert (Kanäle je Anlass über `/notifications/preferences`, #136)
* `POST /auth/mail-settings/test` – Test-Mail
* `POST /auth/mail-settings/send-now` `{ "type": "reminders" | "report" }` – sofort senden (Bericht für den Vormonat)

Die Erinnerung „Kilometerstand nachtragen“ kommt einmal je Eintrag: für Tank- und Ladevorgänge der letzten 14 Tage ohne echten Tachostand, frühestens 3 Stunden nach dem Erfassen (`mail_log.kind = 'odometer'`). Ist `APP_URL` gesetzt, enthält die Mail einen Link direkt zum Nachtragen. Ob sie per E-Mail und/oder Push kommt, steht seit #136 in `/notifications/preferences` (bisher hing sie an `remindersEnabled`; bestehende Einstellungen wurden übernommen).

Ohne eigenen `smtpHost` wird der Standard-Mailserver verwendet (SMTP-Zugang von `MAIL_DEFAULT_USER_ID` bzw. des ersten Admins). Die Mails gehen dann immer an die Konto-Adresse; `to_address` wird ignoriert. `GET` liefert dazu `default_available`, `default_from` und `uses_default`. Test-Mail und Sofortversand über den Standard-Server: höchstens 5 in 15 Minuten (`429 too_many_attempts`).

### Beta und Feedback

* `GET /health` enthält `beta_phase` (aus `BETA_PHASE`, Standard `true`)
* `GET /auth/users` (Admin) enthält zusätzlich `vehicle_count`, `last_login_at`, `last_seen_at` (letzte Nutzung, höchstens stündlich aktualisiert) und `last_entry_at` (letzte Erfassung einer Tankfüllung oder Ausgabe), dazu die Anzahl der selbst erfassten Einträge `fillup_count`, `trip_count`, `expense_count` und `entries_recent` (alle drei Arten in den letzten `entries_recent_days` Tagen). `?active_days=7` zeigt nur Konten, die in den letzten 7 Tagen angemeldet oder aktiv waren (1 bis 365, sonst 400 `invalid_active_days`)
* `GET /whoami` und `GET /auth/users` enthalten `beta_tester`; neue Konten werden während der Beta-Phase als Beta-Tester angelegt
* `PUT /auth/users/:userId/beta` `{ "betaTester": true|false }` – nur Admin
* `POST /feedback` `{ "category": "fehler"|"idee"|"lob"|"sonstiges", "message": "…" (3–5000 Zeichen), "page": "/pfad" }` → `201 { id, saved, mailed }`. Wird gespeichert und über den Standard-Mailserver an `FEEDBACK_EMAIL` bzw. den Empfänger des Standard-Servers geschickt (Reply-To = Absender). Höchstens 10 je 15 Minuten.
* `GET /feedback` – Liste (nur Admin), offene zuerst
* `PATCH /feedback/:id` `{ "done": true|false }` – nur Admin

Fehler: 400 `mail_not_configured`, 400 `smtp_host_not_allowed` (interne Adresse), 400 `smtp_host_not_found`, 502 `smtp_failed` mit `detail` (Meldung des Mailservers).

Ein Job im Backend prüft stündlich: Erinnerungs-Mails, sobald ein Termin bald fällig ist und noch einmal, wenn er überfällig ist; der Monatsbericht des Vormonats geht am Monatsanfang raus. Jede Mail wird nur einmal verschickt (`mail_log`).

Umgebungsvariablen des Backends:

* `MAIL_ENCRYPTION_KEY` – Schlüssel für die SMTP-Passwörter (Standard: aus `JWT_SECRET` abgeleitet; wer `JWT_SECRET` ändert, muss dann die SMTP-Passwörter neu eingeben)
* `ALLOW_PRIVATE_SMTP=true` – Mailserver mit internen Adressen erlauben (z. B. eigener Server im selben Netz)
* `NOTIFICATIONS_ENABLED=false` – automatischen Versand abschalten

## Benachrichtigungen und Push (#136)

**Anlässe:** `reminders` (Termine bald fällig bzw. überfällig), `odometer` (Kilometerstand nachtragen), `report` (Monatsbericht des Vormonats), `inactive` (für ein Fahrzeug 30 Tage nichts erfasst; je Pause nur einmal). Je Anlass gibt es die Kanäle `email` und `push`; beide, einer oder keiner.

* `GET /notifications/preferences` → `{ occasions: { reminders: { email, push }, odometer: {…}, report: {…}, inactive: {…} }, reminder_days, email_available, push_available, push_devices }`
* `PUT /notifications/preferences` `{ "occasions": { "reminders": { "push": true } }, "reminder_days": 21 }` – nur, was mitkommt, ändert sich. Fehler: 400 `invalid_occasions`, `invalid_reminderDays`, `mail_not_configured` (E-Mail ohne Mailserver), `push_not_configured` (Push ohne VAPID-Schlüssel auf dem Server)
* `GET /push/config` → `{ enabled, vapidPublicKey }` – Schlüssel für `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`
* `POST /push/devices` `{ "kind": "webpush", "endpoint", "keys": { "p256dh", "auth" }, "name": "iPhone (App)" }` – das Ergebnis von `PushSubscription.toJSON()` plus Name. Dieselbe Adresse aktualisiert das Gerät (auch nach einem Kontowechsel). Nur Adressen der Push-Dienste von Google, Apple, Mozilla und Microsoft (`https`), höchstens 20 Geräte je Konto. Fehler: 400 `push_not_configured`, `invalid_endpoint`, `invalid_keys`, `unsupported_kind` (APNs/FCM folgen mit den nativen Apps), 409 `too_many_devices`
* `GET /push/devices` (seitenweise) → `id`, `kind`, `name`, `created_at`, `last_used_at` (letzte Zustellung), `last_error` (z. B. `HTTP 403 BadJwtToken`); Adresse und Schlüssel kommen nie zurück
* `DELETE /push/devices/:deviceId` bzw. `DELETE /push/devices` `{ "endpoint" }` (aus dem Browser, der seine id nicht kennt) → 204, sonst 404 `device_not_found`
* `POST /push/test` → `{ sent, failed, removed }`; 409 `no_push_devices`, höchstens 5 in 15 Minuten

**Nachricht** (Payload, Ende-zu-Ende verschlüsselt nach RFC 8291): `{ title, body, url, tag, badge? }`. `url` ist relativ zur Web-App (z. B. `pages/service.php?id=…`), `tag` fasst Nachrichten desselben Anlasses zusammen, `badge` ist die Zahl fürs App-Symbol (Termine). Der Service Worker zeigt die Nachricht und öffnet beim Tippen die Seite.

**Versand** (wie die Mails stündlich, `services/notifier.js` mit `services/push.js`): je Anlass eigenes Versandprotokoll (`mail_log.kind` mit `push:` davor), damit E-Mail und Push unabhängig genau einmal kommen. Je Anlass `TTL` (Termine 3 Tage, Kilometerstand 2, Monatsbericht 7, lange kein Eintrag 3, Test 1 Stunde), `Urgency` (überfällige Termine `high`, Bericht und „lange kein Eintrag“ `low`, sonst `normal`) und `Topic` (= `tag`). Der VAPID-JWT wird je Push-Dienst höchstens alle 6 Stunden neu signiert (gültig 12 Stunden; Apple: nicht öfter als stündlich). 404/410 löschen das Gerät; 403 (z. B. `BadJwtToken`, `VapidPkHashMismatch`), 413 und andere Fehler stehen in `last_error`. Kommt bei keinem Gerät etwas an (z. B. 429/503), wird der Anlass beim nächsten Lauf wiederholt.

**Konfiguration:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto: oder https, Standard `APP_URL`) in `infra/.env`; erzeugen mit `docker compose exec api node scripts/vapid-schluessel.js`. Ohne Schlüssel ist Push aus (`push_available: false`).

**Native Apps:** `push_devices.kind` kennt schon `apns` und `fcm`; die Apps melden ihr Geräte-Token später über denselben Endpunkt an.

## Bilder (Auth required)

Upload als `multipart/form-data` mit dem Feld `file`, höchstens 20 MB. Erlaubt sind nur JPEG, PNG, GIF und WebP; geprüft wird der Inhalt, nicht die Dateiendung.

Verarbeitung (#103): Das Bild wird nach EXIF gedreht, verkleinert (Fahrzeugbild höchstens 1600 px, Profilbild 800 px lange Kante, nie vergrößert) und als **WebP ohne Metadaten** (kein GPS) unter zufälligem Namen in `UPLOAD_DIR` gespeichert. Das Original wird nicht aufbewahrt. Animierte GIFs werden zum ersten Bild.

Abruf nur signiert: In allen Antworten (`url`, `image_url`, `profile_image_url`) stehen Adressen der Form `/api/v1/files/<datei>.webp?exp=<Unix-Zeit>&sig=<Signatur>`. Sie gelten bis zum Ende des nächsten Tages (UTC) und bleiben einen Tag lang gleich, damit Browser und Apps sie zwischenspeichern können (`Cache-Control: private`). Ohne gültige Signatur oder nach Ablauf: 404. Öffentlich unter `/uploads/` liegt nichts mehr. Signierte Adressen, die ein Client als `imageUrl`/`profileImageUrl` zurückschickt, speichert die API wieder als interne Adresse `/uploads/<datei>`. Schlüssel: `MEDIA_SIGNING_KEY` (optional, sonst aus `JWT_SECRET` abgeleitet).

* `POST /media/upload` → Profilbild; danach `PATCH /auth/users/:userId { "profileImageUrl": url }`
* `POST /vehicles/:vehicleId/media/upload` → Fahrzeugbild; danach `PATCH /vehicles/:vehicleId { "imageUrl": url }`
* Fehler: 400 `missing_file`, 400 `invalid_image`, 404 `vehicle_not_found` bzw. `media_not_found`

**Nur eigene Dateien (#196):** `imageUrl` (Fahrzeug) und `profileImageUrl` (Konto) nehmen nur Dateien an, die das Konto selbst hochgeladen hat (Profil- oder Fahrzeugbild, signiert wie aus der Upload-Antwort oder als `/uploads/<datei>`), dazu den bisherigen Wert unverändert und `null` bzw. leer zum Entfernen. Beim Profilbild zählt das Konto aus dem Pfad, auch wenn ein Admin es ändert. Adressen fremder Server, `javascript:`/`data:` und Dateien anderer Konten ergeben 400 `invalid_imageUrl` bzw. `invalid_profileImageUrl`; gespeichert wird dann nichts. So kann ein geteiltes Fahrzeug kein Bild von einem fremden Server nachladen lassen (Tracking).

## Tankstellen und Ladestationen (Auth required)

Fremddienste fragt ausschließlich die API (#123): Web-App und Apps nutzen dieselben Endpunkte, die Keys liegen nur in `infra/.env`.

### GET /stations?lat=52.52&lng=13.40&radius=5&type=e10

Tankstellen im Umkreis mit aktuellen Preisen von [Tankerkönig](https://www.tankerkoenig.de) (Lizenz CC BY 4.0, die Quelle muss angezeigt werden). Für die Erfassung in Web-App und Apps; der API-Key bleibt auf dem Server (`TANKERKOENIG_API_KEY`).

* `lat`, `lng`: Standort (Pflicht), als Dezimalzahl wie `52.52` (bis 20 Nachkommastellen; `0x10`, `5e1` o. Ä. ergeben 400)
* `radius`: 1–25 km, Standard 5
* `type`: `e5`, `e10`, `diesel` oder `all` (Standard). Andere Werte (z. B. Elektro) gelten als `all`.
* Sortiert nach Entfernung. Ergebnisse werden 2 Minuten zwischengespeichert (Standort auf etwa 100 m gerundet), höchstens 30 Abfragen pro Minute und Konto.

```json
{
  "stations": [
    { "id": "51d4b55e-a095-1aa0-e100-80009459e03a", "name": "JET BERLIN", "brand": "JET",
      "street": "Mustergasse", "houseNumber": "1", "postCode": "10115", "place": "Berlin",
      "lat": 52.52, "lng": 13.40, "distanceKm": 0.8, "isOpen": true,
      "prices": { "e10": 1.719 } }
  ],
  "source": "Tankerkönig", "license": "CC BY 4.0", "sourceUrl": "https://www.tankerkoenig.de"
}
```

Bei `type=all` enthält `prices` die Felder `e5`, `e10` und `diesel`; fehlt eine Sorte, ist der Wert `null`.

Fehler: 400 `invalid_coordinates` bzw. `invalid_radius`, 429 `too_many_requests`, 502 `stations_unavailable` (Tankerkönig nicht erreichbar), 503 `stations_not_configured` (kein Key gesetzt).

### GET /charging-stations?lat=48.96&lng=10.13&radius=15

Ladestationen im Umkreis von [Open Charge Map](https://openchargemap.org) (Lizenz CC BY 4.0 bzw. die des jeweiligen Datenanbieters, die Quelle muss angezeigt werden). Key auf dem Server: `OCM_API_KEY`.

* `lat`, `lng`, `radius` wie bei `/stations`; höchstens 30 Treffer, nach Entfernung sortiert
* Ergebnisse werden 6 Stunden zwischengespeichert (Standort auf etwa 100 m gerundet), höchstens 30 Abfragen pro Minute und Konto

```json
{
  "stations": [
    { "id": "123456", "name": "EnBW HPC Ellwangen", "operator": "EnBW mobility+",
      "street": "Rotenbacher Str. 1", "place": "Ellwangen", "postCode": "73479",
      "lat": 48.96, "lng": 10.13, "distanceKm": 12.3,
      "points": 4, "maxKw": 300, "connectors": ["CCS", "Typ 2"],
      "usageCost": "0,59 €/kWh", "isOperational": true }
  ],
  "source": "Open Charge Map", "license": "CC BY 4.0", "sourceUrl": "https://openchargemap.org"
}
```

* `operator`: `null`, wenn unbekannt; `connectors`: Steckertypen kurz und deutsch (`CCS`, `Typ 2`, `CHAdeMO`, `Schuko` …); `usageCost`: Freitext des Betreibers oder `null`; `isOperational: false` = außer Betrieb

Fehler: 400 `invalid_coordinates` bzw. `invalid_radius`, 429 `too_many_requests`, 502 `charging_stations_unavailable` (Open Charge Map nicht erreichbar), 503 `charging_stations_not_configured` (kein Key gesetzt).

## API-Vertrag (#118)

Ab der ersten App-Version laufen Clients bei Nutzern, die nicht sofort aktualisieren. `/api/v1` ist deshalb ein Versprechen.

**Erlaubt unter `/api/v1`** (abwärtskompatibel):

* neue Endpunkte, neue Felder in Antworten, neue optionale Parameter und Felder in Anfragen
* neue Fehlercodes; Clients behandeln unbekannte Codes wie einen allgemeinen Fehler und zeigen `message`, falls vorhanden
* neue Werte in Aufzählungen, wo die Doku es ankündigt (z. B. Kategorien, Sorten); Clients zeigen Unbekanntes neutral an

**Nicht erlaubt** – nur über eine neue Version (`/api/v2`), die `/api/v1` eine Weile parallel weiterlaufen lässt:

* Felder oder Endpunkte entfernen oder umbenennen, Typen ändern (z. B. Zahl ↔ Text), optionale Felder zu Pflichtfeldern machen
* die Bedeutung eines Felds oder Statuscodes ändern

**Pflichten der Clients:** unbekannte Felder ignorieren, mit `null` bei als `nullable` beschriebenen Feldern rechnen, Listen über `pagination.has_more` blättern statt Längen anzunehmen.

**Während der Beta (bis 1.0.0)** dürfen veraltete Felder und Endpunkte entfallen, wenn Web-App und iOS-App sie nicht mehr nutzen oder im selben Zug angepasst werden. Dann wird die **Mindest-App-Version** angehoben (siehe unten), und [`update-hinweise.md`](update-hinweise.md) nennt es für Betreiber (der CHANGELOG unter „Technik“).

**Prüfung:** `backend/test/contract.test.js` spielt den Ablauf der App durch (Registrieren, Anmelden mit Gerät, Fahrzeug, Einträge, Statistik, Listen …) und prüft jede Antwort gegen `docs/openapi.1.0.0.yaml`. Wer einen Endpunkt ändert, den Apps nutzen, ergänzt ihn dort. `tests/openapi_abgleich.py` stellt sicher, dass jede Route in der OpenAPI steht.

### Fehlerformat

Jede Fehlerantwort (Status 400–599) ist JSON mit einem festen Code in `error`, je nach Fehler mit weiteren Feldern:

```json
{ "error": "plan_required", "message": "…", "feature": "maxVehicles", "limit": 1, "plan": "free" }
```

* `error`: fester Schlüssel für Clients (englisch, `snake_case`); er ändert sich nicht.
* `message`: lesbarer Hinweis auf Deutsch, wo vorhanden – zum Anzeigen, nicht zum Auswerten.
* `detail`: technischer Zusatz, wo vorhanden.
* **Freitexte (#197):** Ist ein Text nach dem Trimmen länger als erlaubt, antwortet die API mit 400 `invalid_<feld>` und der Grenze in `max`, z. B. `{ "error": "invalid_station", "max": 200 }`. Es wird nichts gekürzt und nichts gespeichert. Grenzen: Fahrzeug `name`, `brand`, `model` und Konto `username` je 100 Zeichen; Tank-/Ladevorgang `station`, Ausgabe `vendor`, Fahrt `startPlace` und `endPlace` je 200; Ausgabe `description` und Fahrt `note` je 2000; `mediaType` beim Upload 50. Geprüft wird nur, was gesendet wird: Vorhandene längere Werte bleiben lesbar, ein PATCH ohne das Feld ändert sie nicht. Der Import meldet zu lange Texte je Zeile (`rows[].error` mit `max`). Eigene Grenzen haben Kennzeichen (15), VIN (17), Versicherung (100), Reifengrößen (30), Kategorie- und Bauteilnamen, Feedback und Einladungen.
* Allgemein: 400 `invalid_json` (Anfragekörper kein JSON), 413 `payload_too_large`, 401 `missing_token` / `invalid_token` / `token_revoked` / `session_revoked`, 404 `not_found` (auch unbekannte Pfade), 426 `app_update_required`, 429 `too_many_requests` bzw. `too_many_attempts`, 500 `server_error` (ohne Details, die stehen nur im Log der API).

### Mindest-App-Version

Apps schicken bei jeder Anfrage `X-Biazu-Client: ios/0.2.0` (Plattform `ios` oder `android`, Version `x.y.z`, optional dahinter die Build-Nummer, z. B. `ios/0.2.3 (5)`).

**Veraltet:** der alte Name `X-Fuelstat-Client` (gleiches Format, #207). Die API wertet ihn weiter aus, solange Apps ihn schicken; kommen beide, gilt `X-Biazu-Client`. Ersatz ist `X-Biazu-Client`. Er entfällt erst, wenn die Mindest-App-Version jede Plattform auf eine Version hebt, die den neuen Header schickt.

`GET /health` liefert je Plattform:

```json
{ "apps": { "ios": { "minimum_version": "0.2.0", "recommended_version": "0.3.0" }, "android": { "minimum_version": null, "recommended_version": null } } }
```

* `minimum_version`: Ältere Apps verstehen diese API nicht mehr. Sie bekommen auf jede Anfrage außer `/health` 426 `app_update_required` (mit `minimum_version` und `recommended_version`) und sollten zum Update auffordern.
* `recommended_version`: Diese App-Version nutzt alle Funktionen dieser API-Version. Ältere Apps funktionieren, können aber auf ein Update hinweisen.
* `null`: keine Vorgabe. Die Werte stehen im Code (`backend/src/lib/appVersions.js`), weil die API ihre Brüche kennt; sie werden mit dem Release angehoben, das ältere Apps bricht.

### Abkündigen (Deprecation)

1. Feld oder Endpunkt in der OpenAPI mit `deprecated: true` und in dieser Doku als „veraltet“ markieren, mit dem Ersatz.
2. Im CHANGELOG unter **Abgekündigt** eintragen, mit der Version, ab der es entfallen darf.
3. Entfernen frühestens, wenn Web-App und aktuelle App es nicht mehr nutzen und die Mindest-App-Version das abdeckt – während der Beta im nächsten Minor-Release, ab 1.0.0 erst mit `/api/v2`.

## Quick curl examples

### Register

```bash
curl -s https://biazu.de/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"mario@test.local","password":"SuperSecret123!"}'
```

### Create vehicle

```bash
curl -s https://biazu.de/api/v1/vehicles \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Mein Auto","fuelType":"diesel"}'
```

### Create fillup

```bash
curl -s https://biazu.de/api/v1/fillups \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"vehicleId":"<uuid>","odometerKm":12845,"amount":47.2,"totalCostEur":86.3,"station":"Aral"}'
```

