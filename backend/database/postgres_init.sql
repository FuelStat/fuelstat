-- backend/database/postgres_init.sql
-- Vollständiges Schema für eine NEUE Installation (Stand: Migration 021).
-- Beim ersten Start der Datenbank spielt Docker diese Datei automatisch ein (siehe infra/docker-compose.yml).
-- Bestehende Installationen nutzen stattdessen die Migrationen postgres_0XX_*.sql.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Benutzer
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,             -- bcrypt
  username text NULL UNIQUE,
  mfa_secret text NULL,                    -- TOTP-Secret, nur bei aktiver 2FA genutzt
  mfa_last_counter bigint NULL,            -- zuletzt akzeptierter TOTP-Zähler: jeder 2FA-Code gilt nur einmal
  mfa_enabled boolean NOT NULL DEFAULT false,
  profile_image_url text NULL,
  beta_tester boolean NOT NULL DEFAULT false,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'plus', 'fleet')), -- siehe backend/src/services/plans.js
  plan_until timestamptz NULL,             -- Ende des Tarifs, NULL = unbefristet
  last_login_at timestamptz NULL,
  last_seen_at timestamptz NULL,           -- höchstens stündlich aktualisiert
  email_verified_at timestamptz NULL,      -- Adresse bestätigt (#135); NULL = noch nicht, Funktionen begrenzt
  pending_email text NULL,                 -- neue Adresse, bis sie bestätigt ist
  terms_version text NULL,                 -- zugestimmte Fassung der Nutzungsbedingungen (TERMS_VERSION, #135)
  terms_accepted_at timestamptz NULL,
  unverified_reminder_sent_at timestamptz NULL, -- Erinnerung vor dem Löschen eines unbestätigten Kontos (#141)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- E-Mail-Bestätigung (#135): nur der Hash des Tokens, das Token steht nur in der Mail
CREATE TABLE IF NOT EXISTS email_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_user ON email_verifications(user_id, created_at DESC);

-- Registrierung mit Mailserver (#141): Das Konto entsteht erst mit dem Link aus der Mail. Bis dahin nur Hashes von
-- Passwort und Tokens; verfällt nach 7 Tagen, nach 5 Tagen kommt eine Erinnerung mit einem zweiten Link.
CREATE TABLE IF NOT EXISTS pending_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,                     -- nicht eindeutig: jede Anfrage behält ihr Passwort (#141)
  password_hash text NOT NULL,
  terms_version text NULL,
  terms_accepted_at timestamptz NULL,
  token_hash text NOT NULL UNIQUE,
  reminder_token_hash text NULL UNIQUE,
  from_app boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  reminder_sent_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_registrations_expires ON pending_registrations(expires_at);
CREATE INDEX IF NOT EXISTS idx_pending_registrations_email ON pending_registrations(email);

-- Mails, die eine Registrierung auslöst (#198): Grenzen je Adresse (nur ihr Hash) und je Stunde; nach 2 Tagen gelöscht
CREATE TABLE IF NOT EXISTS registration_mails (
  id bigserial PRIMARY KEY,
  address_hash text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('verify', 'exists', 'reminder', 'blocked')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_registration_mails_address ON registration_mails(address_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_registration_mails_created ON registration_mails(created_at);

-- Fahrzeuge
CREATE TABLE IF NOT EXISTS vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  -- hybrid = Vollhybrid (tankt nur), phev = Plug-in-Hybrid (tankt und lädt)
  fuel_type text NOT NULL CHECK (fuel_type = ANY (ARRAY['diesel','e5','e10','lpg','cng','electric','hybrid','phev','hydrogen','other'])),
  -- Kraftstoffsorten des Fahrzeugs (#140, Schlüssel aus backend/src/services/fuels.js) und Standard für neue Einträge
  fuels text[] NOT NULL DEFAULT '{}',
  default_fuel text NULL,
  brand text NULL,
  model text NULL,
  year smallint NULL CHECK (year IS NULL OR (year >= 1886 AND year <= 2100)),
  image_url text NULL,
  odometer_km integer NULL,                -- Tachostand bei Anschaffung
  mileage_km integer NULL,
  tank_capacity numeric(10,3) NULL,        -- l bzw. kg, bei Elektroautos kWh
  battery_capacity numeric(10,3) NULL,     -- kWh, nur Plug-in-Hybride
  -- Zusatzangaben (#45), alle optional
  license_plate text NULL,
  vin text NULL,
  first_registration date NULL,            -- erster TÜV nach 36 Monaten
  purchase_date date NULL,
  purchase_price numeric(10,2) NULL CHECK (purchase_price IS NULL OR purchase_price >= 0),
  sale_date date NULL,
  sale_price numeric(10,2) NULL CHECK (sale_price IS NULL OR sale_price >= 0),
  residual_value numeric(10,2) NULL CHECK (residual_value IS NULL OR residual_value >= 0),
  -- Eigener CO₂-Faktor für Strom in kg/kWh (#25), NULL = deutscher Strommix
  electricity_co2_factor numeric(5,3) NULL CHECK (electricity_co2_factor IS NULL OR (electricity_co2_factor >= 0 AND electricity_co2_factor <= 2)),
  service_interval_months smallint NULL CHECK (service_interval_months IS NULL OR service_interval_months BETWEEN 1 AND 60),
  service_interval_km integer NULL CHECK (service_interval_km IS NULL OR service_interval_km BETWEEN 1000 AND 100000),
  oil_interval_months smallint NULL CHECK (oil_interval_months IS NULL OR oil_interval_months BETWEEN 1 AND 60),
  oil_interval_km integer NULL CHECK (oil_interval_km IS NULL OR oil_interval_km BETWEEN 1000 AND 100000),
  insurance_company text NULL,
  insurance_premium numeric(10,2) NULL CHECK (insurance_premium IS NULL OR insurance_premium >= 0),
  insurance_due_month smallint NULL CHECK (insurance_due_month IS NULL OR insurance_due_month BETWEEN 1 AND 12),
  tax_amount numeric(10,2) NULL CHECK (tax_amount IS NULL OR tax_amount >= 0),
  tax_due_month smallint NULL CHECK (tax_due_month IS NULL OR tax_due_month BETWEEN 1 AND 12),
  tire_size_summer text NULL,
  tire_size_winter text NULL,
  sort_order integer NOT NULL DEFAULT 0,
  -- Lebenszyklus (#79, Migration 027): verkaufte und stillgelegte Fahrzeuge sind archiviert (nur lesbar)
  status text NOT NULL DEFAULT 'active',
  sale_odometer_km integer NULL,
  decommissioned_from date NULL,
  decommissioned_until date NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vehicles_status_check CHECK (
    status IN ('active', 'sold', 'decommissioned')
    AND (sale_odometer_km IS NULL OR sale_odometer_km >= 0)
    AND (decommissioned_until IS NULL OR decommissioned_from IS NULL OR decommissioned_until >= decommissioned_from)
  )
);

CREATE INDEX IF NOT EXISTS idx_vehicles_user_status ON vehicles(user_id, status);
CREATE INDEX IF NOT EXISTS idx_vehicles_user_created ON vehicles(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vehicles_user_sort ON vehicles(user_id, sort_order ASC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vehicles_user_brand_model ON vehicles(user_id, brand, model);

-- Tankfüllungen und Ladevorgänge; die Einheit gilt je Eintrag (Plug-in-Hybrid: l beim Tanken, kWh beim Laden)
CREATE TABLE IF NOT EXISTS fillups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  odometer_km integer NULL CHECK (odometer_km >= 0), -- darf fehlen und später nachgetragen werden
  odometer_estimated boolean NOT NULL DEFAULT false, -- nur geschätzt: zählt nicht für Verbrauch und Tachostand
  amount numeric(10,3) NOT NULL CHECK (amount >= 0),
  unit text NOT NULL DEFAULT 'l' CHECK (unit IN ('l','kwh','kg')),
  fuel text NOT NULL,                      -- Sorte (#140); die Einheit ergibt sich daraus
  total_cost_eur numeric(10,2) NOT NULL CHECK (total_cost_eur >= 0),
  price_per_unit numeric(10,4),
  station text NULL,
  filled_at timestamptz NOT NULL DEFAULT now(),
  is_full boolean NOT NULL DEFAULT true,
  skip_previous boolean NOT NULL DEFAULT false, -- Lücke davor: Vollbetankung ist nur neuer Startpunkt
  -- Ladevorgänge (#25, Migration 025), alles optional und nur für kWh-Einträge
  charge_type text NULL,                   -- home (zu Hause/Wallbox), ac_public, dc
  soc_before_pct smallint NULL,            -- Ladestand vorher in %
  soc_after_pct smallint NULL,             -- Ladestand nachher in %
  charge_minutes integer NULL,             -- Ladedauer in Minuten
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fillups_charge_check CHECK (
    (charge_type IS NULL OR charge_type IN ('home', 'ac_public', 'dc'))
    AND (soc_before_pct IS NULL OR soc_before_pct BETWEEN 0 AND 100)
    AND (soc_after_pct IS NULL OR soc_after_pct BETWEEN 0 AND 100)
    AND (soc_before_pct IS NULL OR soc_after_pct IS NULL OR soc_after_pct >= soc_before_pct)
    AND (charge_minutes IS NULL OR charge_minutes BETWEEN 1 AND 4320)
    AND (unit = 'kwh' OR (charge_type IS NULL AND soc_before_pct IS NULL AND soc_after_pct IS NULL AND charge_minutes IS NULL))
  )
);

CREATE INDEX IF NOT EXISTS idx_fillups_user_vehicle_filled ON fillups(user_id, vehicle_id, filled_at DESC);
CREATE INDEX IF NOT EXISTS idx_fillups_vehicle_odo ON fillups(vehicle_id, odometer_km);

-- Andere Ausgaben (Versicherung, Werkstatt, TÜV …) und Fahrten
CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  category text NOT NULL,
  amount_eur numeric(10,2) NOT NULL CHECK (amount_eur >= 0),
  odometer_km integer NULL CHECK (odometer_km >= 0),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  vendor text NULL,
  description text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_user_vehicle_date ON expenses(user_id, vehicle_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle_odo ON expenses(vehicle_id, odometer_km);
CREATE INDEX IF NOT EXISTS idx_expenses_user_category ON expenses(user_id, category);

-- Eigene Kategorien für Ausgaben (#95); feste Kategorien stehen im Code (backend/src/services/categories.js).
-- Ausgaben mit eigener Kategorie speichern in expenses.category den Schlüssel "custom:<id>".
CREATE TABLE IF NOT EXISTS expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  icon text NOT NULL DEFAULT 'fa-tag',
  color text NOT NULL DEFAULT '#6c757d',
  group_key text NOT NULL DEFAULT 'sonstiges',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_expense_categories_user_name ON expense_categories(user_id, lower(name));

-- Hochgeladene Bilder (Profil und Fahrzeuge)
CREATE TABLE IF NOT EXISTS user_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_type text NOT NULL DEFAULT 'image',
  url text NOT NULL,
  mime_type text NULL,
  bytes integer NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_media_user_created ON user_media(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vehicle_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_type text NOT NULL DEFAULT 'image',
  url text NOT NULL,
  mime_type text NULL,
  bytes integer NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_media_vehicle_created ON vehicle_media(vehicle_id, created_at DESC);

-- Abgemeldete Einzel-Tokens (JWT jti)
CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revoked_at timestamptz NOT NULL DEFAULT now(),
  reason text NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_user ON revoked_tokens(user_id, revoked_at DESC);

-- "Auf allen Geräten abmelden": alle Tokens vor revoked_after sind ungültig
CREATE TABLE IF NOT EXISTS user_token_revocations (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revoked_after timestamptz NOT NULL DEFAULT now(),
  reason text NULL
);

-- Gerätesitzungen für native Apps (#117): Refresh-Token je Gerät, nur als SHA-256-Hash gespeichert
CREATE TABLE IF NOT EXISTS device_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'other')),
  app_version text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL,
  revoked_reason text NULL
);

CREATE INDEX IF NOT EXISTS idx_device_sessions_user ON device_sessions(user_id, last_used_at DESC);

-- Ausgegebene Refresh-Tokens; used_at gesetzt = schon getauscht (Wiederverwendung beendet die Sitzung)
CREATE TABLE IF NOT EXISTS device_refresh_tokens (
  token_hash text PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES device_sessions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_device_refresh_tokens_session ON device_refresh_tokens(session_id);

-- E-Mail-Benachrichtigungen: eigener SMTP-Zugang (optional) und Einstellungen je Benutzer
CREATE TABLE IF NOT EXISTS user_mail_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  smtp_host text NULL,
  smtp_port integer NULL CHECK (smtp_port IN (25, 465, 587, 2525)),
  smtp_security text NOT NULL DEFAULT 'starttls' CHECK (smtp_security IN ('tls', 'starttls', 'none')),
  smtp_user text NULL,
  smtp_password_enc text NULL,             -- AES-256-GCM verschlüsselt, siehe backend/src/services/mail.js
  from_address text NULL,
  to_address text NULL,                    -- leer = E-Mail-Adresse des Kontos
  reminders_enabled boolean NOT NULL DEFAULT false,
  reminder_days integer NOT NULL DEFAULT 30 CHECK (reminder_days BETWEEN 1 AND 180),
  monthly_report boolean NOT NULL DEFAULT false,
  -- Kanäle je Anlass (#136); E-Mail für Termine und Monatsbericht: reminders_enabled bzw. monthly_report
  odometer_mail boolean NOT NULL DEFAULT false,
  inactive_mail boolean NOT NULL DEFAULT false,
  push_reminders boolean NOT NULL DEFAULT false,
  push_odometer boolean NOT NULL DEFAULT false,
  push_report boolean NOT NULL DEFAULT false,
  push_inactive boolean NOT NULL DEFAULT false,
  last_sent_at timestamptz NULL,
  last_error text NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Jede Erinnerung bzw. jeder Monatsbericht wird nur einmal verschickt
CREATE TABLE IF NOT EXISTS mail_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT mail_log_kind_check CHECK (kind IN (
    'reminder', 'report', 'odometer', 'inactive', 'push:reminder', 'push:report', 'push:odometer', 'push:inactive')),
  ref text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, ref)
);

-- Geräte für Push (#136): Web Push (PWA) heute, APNs/FCM für native Apps später
CREATE TABLE IF NOT EXISTS push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('webpush', 'apns', 'fcm')),
  endpoint text NOT NULL UNIQUE,           -- Web Push: Adresse des Push-Dienstes; APNs/FCM: Geräte-Token
  p256dh text NULL,                        -- Web Push: öffentlicher Schlüssel des Browsers
  auth text NULL,                          -- Web Push: Auth-Geheimnis des Browsers
  name text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  last_error text NULL
);

CREATE INDEX IF NOT EXISTS idx_push_devices_user ON push_devices(user_id);

-- Service-Historie je Bauteil (#78, Migration 026): Bauteile an Einträgen, eigene Bauteile, Intervalle
-- Eigene Bauteile eines Fahrzeugs (Schlüssel in der API: custom:<id>)
CREATE TABLE IF NOT EXISTS vehicle_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicle_parts_name ON vehicle_parts(vehicle_id, lower(name));

-- Welche Bauteile ein Eintrag (Rechnung) umfasst, optional mit Kostenanteil. part_key: eingebauter Schlüssel
-- (oil, brake_pads_front …) oder custom:<id>
CREATE TABLE IF NOT EXISTS expense_parts (
  expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  part_key text NOT NULL,
  cost_share numeric(10,2) NULL CHECK (cost_share >= 0),
  PRIMARY KEY (expense_id, part_key)
);
CREATE INDEX IF NOT EXISTS idx_expense_parts_key ON expense_parts(part_key);

-- Wechselintervall je Fahrzeug und Bauteil (Zeit und/oder km, was zuerst kommt). Motoröl nutzt weiter
-- vehicles.oil_interval_months/km, dort steht der Wert nur einmal.
CREATE TABLE IF NOT EXISTS vehicle_part_intervals (
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  part_key text NOT NULL,
  interval_months integer NULL CHECK (interval_months BETWEEN 1 AND 240),
  interval_km integer NULL CHECK (interval_km BETWEEN 1000 AND 1000000),
  PRIMARY KEY (vehicle_id, part_key),
  CHECK (interval_months IS NOT NULL OR interval_km IS NOT NULL)
);


-- Passkeys (WebAuthn, #2, Migration 024): nur der öffentliche Schlüssel wird gespeichert
CREATE TABLE IF NOT EXISTS user_passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  device_type text NULL,
  backed_up boolean NOT NULL DEFAULT false,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(user_id);

-- Feedback der Benutzer (bleibt beim Löschen des Kontos erhalten)
CREATE TABLE IF NOT EXISTS feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  user_email text NULL,
  category text NOT NULL CHECK (category IN ('fehler', 'idee', 'lob', 'sonstiges')),
  message text NOT NULL,
  page text NULL,
  user_agent text NULL,
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at DESC);

-- Protokoll der Tarifänderungen (#102)
CREATE TABLE IF NOT EXISTS plan_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  old_plan text NOT NULL,
  old_plan_until timestamptz NULL,
  new_plan text NOT NULL,
  new_plan_until timestamptz NULL,
  source text NOT NULL CHECK (source IN ('admin', 'cli', 'webhook')),
  changed_by uuid NULL,  -- Admin-Konto bei source = 'admin'; bewusst ohne Fremdschlüssel, damit das Protokoll bleibt
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plan_changes_user ON plan_changes(user_id, created_at DESC);


-- Fahrzeuge teilen (#53): Mitglieder mit Rolle und Einladungen; der Besitzer ist vehicles.user_id
CREATE TABLE IF NOT EXISTS vehicle_members (
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('editor', 'viewer')), -- editor = Mitfahrer (erfassen), viewer = nur ansehen
  invited_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vehicle_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_vehicle_members_user ON vehicle_members(user_id);

-- Einladungen gelten für eine E-Mail-Adresse: Annehmen kann nur, wer mit genau dieser (bestätigten) Adresse angemeldet ist
CREATE TABLE IF NOT EXISTS vehicle_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  invited_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'viewer')),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz NULL,
  declined_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_invitations_email ON vehicle_invitations(lower(email)) WHERE accepted_at IS NULL AND declined_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_vehicle_invitations_vehicle ON vehicle_invitations(vehicle_id);

-- Fahrtenbuch (#52)
CREATE TABLE IF NOT EXISTS trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- Fahrer bzw. wer die Fahrt erfasst hat (#53)
  started_at timestamptz NOT NULL,
  ended_at timestamptz NULL,
  odometer_start integer NULL CHECK (odometer_start IS NULL OR odometer_start >= 0),
  odometer_end integer NOT NULL CHECK (odometer_end >= 0),
  distance_km numeric(9,1) NOT NULL CHECK (distance_km >= 0),
  start_place text NULL,
  end_place text NULL,
  purpose text NOT NULL DEFAULT 'private' CHECK (purpose IN ('private', 'business', 'commute')),
  note text NULL,
  legacy_expense_id uuid NULL UNIQUE,      -- übernommene alte "Fahrt"-Ausgabe
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (odometer_start IS NULL OR odometer_start <= odometer_end)
);
CREATE INDEX IF NOT EXISTS idx_trips_vehicle_started ON trips(vehicle_id, started_at DESC);


-- Passwort vergessen (#141): nur der Hash des Tokens, 1 Stunde gültig, einmalig
CREATE TABLE IF NOT EXISTS password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id, created_at DESC);


-- Kraftstoffsorten (#140): Zuordnung für Clients ohne Sorte, wie in Migration 021
-- Antriebsart → Sorten des Fahrzeugs (die erste ist der Standard)
CREATE OR REPLACE FUNCTION fuelstat_standard_sorten(fuel_type text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE lower(coalesce(fuel_type, ''))
    WHEN 'e5' THEN ARRAY['super_e5']
    WHEN 'e10' THEN ARRAY['super_e10']
    WHEN 'diesel' THEN ARRAY['diesel']
    WHEN 'lpg' THEN ARRAY['lpg']
    WHEN 'cng' THEN ARRAY['cng']
    WHEN 'electric' THEN ARRAY['electricity']
    WHEN 'hybrid' THEN ARRAY['super_e5']
    WHEN 'phev' THEN ARRAY['super_e5', 'electricity']
    WHEN 'hydrogen' THEN ARRAY['hydrogen']
    WHEN 'other' THEN ARRAY['other']
    ELSE ARRAY['super_e5']
  END
$$;

-- Antriebsart + Einheit → Sorte eines Eintrags (wie bisher gerechnet)
CREATE OR REPLACE FUNCTION fuelstat_sorte_aus_altdaten(fuel_type text, unit text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN lower(coalesce(unit, 'l')) = 'kwh' THEN 'electricity'
    WHEN lower(coalesce(unit, 'l')) = 'kg' THEN CASE WHEN lower(coalesce(fuel_type, '')) = 'hydrogen' THEN 'hydrogen' ELSE 'cng' END
    WHEN lower(coalesce(fuel_type, '')) = 'diesel' THEN 'diesel'
    WHEN lower(coalesce(fuel_type, '')) = 'e10' THEN 'super_e10'
    WHEN lower(coalesce(fuel_type, '')) = 'lpg' THEN 'lpg'
    WHEN lower(coalesce(fuel_type, '')) = 'other' THEN 'other'
    ELSE 'super_e5'
  END
$$;

-- Neue Fahrzeuge ohne Sorten (alter API-Code): Sorten aus der Antriebsart
CREATE OR REPLACE FUNCTION fuelstat_fahrzeug_sorten() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fuels IS NULL OR cardinality(NEW.fuels) = 0 THEN
    NEW.fuels := fuelstat_standard_sorten(NEW.fuel_type);
  END IF;
  IF NEW.default_fuel IS NULL OR NOT (NEW.default_fuel = ANY (NEW.fuels)) THEN
    NEW.default_fuel := NEW.fuels[1];
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS trg_vehicles_fuels ON vehicles;
CREATE TRIGGER trg_vehicles_fuels BEFORE INSERT OR UPDATE OF fuels, default_fuel ON vehicles
  FOR EACH ROW EXECUTE FUNCTION fuelstat_fahrzeug_sorten();

-- Einträge ohne Sorte (alter API-Code, Clients ohne Sorte): aus Antriebsart und Einheit. Ändert jemand nur die
-- Einheit (alter API-Code), passt die Sorte sich an.
CREATE OR REPLACE FUNCTION fuelstat_eintrag_sorte() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fuel IS NULL OR (TG_OP = 'UPDATE' AND NEW.unit IS DISTINCT FROM OLD.unit AND NEW.fuel IS NOT DISTINCT FROM OLD.fuel) THEN
    NEW.fuel := fuelstat_sorte_aus_altdaten((SELECT fuel_type FROM vehicles WHERE id = NEW.vehicle_id), NEW.unit);
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS trg_fillups_fuel ON fillups;
CREATE TRIGGER trg_fillups_fuel BEFORE INSERT OR UPDATE ON fillups
  FOR EACH ROW EXECUTE FUNCTION fuelstat_eintrag_sorte();

CREATE INDEX IF NOT EXISTS idx_fillups_vehicle_fuel ON fillups(vehicle_id, fuel);

-- Statistik der API und der ausgehenden Dienste, Zähler der Rate-Limits (#126, Migration 032)
-- Anfragen je Tag (Europe/Berlin), Methode, Routen-Muster, Statusklasse und Client
CREATE TABLE IF NOT EXISTS api_request_stats (
  day date NOT NULL,
  method text NOT NULL,
  route text NOT NULL,
  status_class text NOT NULL,          -- 2xx, 3xx, 4xx, 429, 5xx
  client text NOT NULL,                -- web, ios 0.2.2, android 0.1.0, sonstige
  requests integer NOT NULL DEFAULT 0,
  total_ms bigint NOT NULL DEFAULT 0,
  buckets integer[] NOT NULL,          -- Verteilung der Antwortzeiten (Grenzen in services/metrics.js)
  PRIMARY KEY (day, method, route, status_class, client)
);

-- Anfragen je Konto und Tag, für die Top-Liste; nach 30 Tagen gelöscht
CREATE TABLE IF NOT EXISTS api_account_stats (
  day date NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requests integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);

-- Aufrufe externer Dienste (Tankerkönig, Open Charge Map) je Tag, Ergebnis und Client
CREATE TABLE IF NOT EXISTS external_api_stats (
  day date NOT NULL,
  service text NOT NULL,
  outcome text NOT NULL,               -- ok, cache, timeout, http, invalid, quota, limit
  client text NOT NULL,
  calls integer NOT NULL DEFAULT 0,
  total_ms bigint NOT NULL DEFAULT 0,
  buckets integer[] NOT NULL,
  PRIMARY KEY (day, service, outcome, client)
);

-- Letzter Erfolg und letzter Fehler (ohne Inhalte, Tokens, Keys oder personenbezogene Daten)
CREATE TABLE IF NOT EXISTS api_stats_last (
  kind text PRIMARY KEY,               -- request_ok, request_error, external_ok:<dienst>, external_error:<dienst>
  at timestamptz NOT NULL,
  route text,
  status integer,
  error text
);

-- Zähler der Rate-Limits: überstehen Neustarts und gelten für alle API-Instanzen
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  key text PRIMARY KEY,
  hits integer NOT NULL,
  reset_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_reset ON rate_limit_counters (reset_at);

-- Offline-Sync (#119, Migration 033): updated_at, gelöschte Datensätze, Idempotency-Key
ALTER TABLE fillups ADD COLUMN IF NOT EXISTS updated_at timestamptz;
UPDATE fillups SET updated_at = created_at WHERE updated_at IS NULL;
ALTER TABLE fillups ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE fillups ALTER COLUMN updated_at SET NOT NULL;

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS updated_at timestamptz;
UPDATE expenses SET updated_at = created_at WHERE updated_at IS NULL;
ALTER TABLE expenses ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE expenses ALTER COLUMN updated_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fillups_vehicle_updated ON fillups(vehicle_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle_updated ON expenses(vehicle_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_trips_vehicle_updated ON trips(vehicle_id, updated_at);

-- Jede Änderung setzt updated_at, auch wenn der Code es vergisst
CREATE OR REPLACE FUNCTION fuelstat_set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fillups_updated_at ON fillups;
CREATE TRIGGER trg_fillups_updated_at BEFORE UPDATE ON fillups FOR EACH ROW EXECUTE FUNCTION fuelstat_set_updated_at();
DROP TRIGGER IF EXISTS trg_expenses_updated_at ON expenses;
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION fuelstat_set_updated_at();
DROP TRIGGER IF EXISTS trg_trips_updated_at ON trips;
CREATE TRIGGER trg_trips_updated_at BEFORE UPDATE ON trips FOR EACH ROW EXECUTE FUNCTION fuelstat_set_updated_at();
DROP TRIGGER IF EXISTS trg_vehicles_updated_at ON vehicles;
CREATE TRIGGER trg_vehicles_updated_at BEFORE UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION fuelstat_set_updated_at();

-- Gelöschte Datensätze, 90 Tage lang (Aufräumen: services/metrics.js cleanup). visible_to: wer davon erfahren soll,
-- wenn das Fahrzeug selbst weg ist oder der Zugriff entzogen wurde; sonst entscheidet der Zugriff auf vehicle_id.
CREATE TABLE IF NOT EXISTS deleted_records (
  id bigserial PRIMARY KEY,
  entity text NOT NULL CHECK (entity IN ('vehicle', 'fillup', 'entry', 'trip')),
  record_id uuid NOT NULL,
  vehicle_id uuid NOT NULL,
  visible_to uuid[] NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_deleted_records_at ON deleted_records(deleted_at);
CREATE INDEX IF NOT EXISTS idx_deleted_records_record ON deleted_records(record_id);

CREATE OR REPLACE FUNCTION fuelstat_record_deleted() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'vehicles' THEN
    INSERT INTO deleted_records (entity, record_id, vehicle_id, visible_to)
    VALUES ('vehicle', OLD.id, OLD.id,
            ARRAY[OLD.user_id] || COALESCE((SELECT array_agg(user_id) FROM vehicle_members WHERE vehicle_id = OLD.id), '{}'));
  ELSIF TG_TABLE_NAME = 'vehicle_members' THEN
    -- Zugriff entzogen bzw. Fahrzeug verlassen: für dieses Konto ist das Fahrzeug weg
    INSERT INTO deleted_records (entity, record_id, vehicle_id, visible_to)
    VALUES ('vehicle', OLD.vehicle_id, OLD.vehicle_id, ARRAY[OLD.user_id]);
  ELSE
    INSERT INTO deleted_records (entity, record_id, vehicle_id)
    VALUES (CASE TG_TABLE_NAME WHEN 'fillups' THEN 'fillup' WHEN 'expenses' THEN 'entry' ELSE 'trip' END, OLD.id, OLD.vehicle_id);
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fillups_deleted ON fillups;
CREATE TRIGGER trg_fillups_deleted AFTER DELETE ON fillups FOR EACH ROW EXECUTE FUNCTION fuelstat_record_deleted();
DROP TRIGGER IF EXISTS trg_expenses_deleted ON expenses;
CREATE TRIGGER trg_expenses_deleted AFTER DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION fuelstat_record_deleted();
DROP TRIGGER IF EXISTS trg_trips_deleted ON trips;
CREATE TRIGGER trg_trips_deleted AFTER DELETE ON trips FOR EACH ROW EXECUTE FUNCTION fuelstat_record_deleted();
-- BEFORE: die Mitglieder stehen dann noch in vehicle_members
DROP TRIGGER IF EXISTS trg_vehicles_deleted ON vehicles;
CREATE TRIGGER trg_vehicles_deleted BEFORE DELETE ON vehicles FOR EACH ROW EXECUTE FUNCTION fuelstat_record_deleted();
DROP TRIGGER IF EXISTS trg_vehicle_members_deleted ON vehicle_members;
CREATE TRIGGER trg_vehicle_members_deleted AFTER DELETE ON vehicle_members FOR EACH ROW EXECUTE FUNCTION fuelstat_record_deleted();

-- Idempotency-Key (#119): Antwort einer anlegenden Anfrage, 30 Tage lang; status NULL = läuft noch
CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key text NOT NULL,
  request_hash text NOT NULL,
  status integer NULL,
  body jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created ON idempotency_keys(created_at);

-- Budget je Fahrzeug (#80, Migration 034)
CREATE TABLE IF NOT EXISTS vehicle_budgets (
  vehicle_id uuid PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  monthly_total numeric(10,2) NULL CHECK (monthly_total IS NULL OR monthly_total >= 0),
  -- Je Kostengruppe (kraftstoff, fix, wartung, unterwegs, sonstiges): Betrag je Monat
  by_group jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
