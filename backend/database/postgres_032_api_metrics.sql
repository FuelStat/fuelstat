-- 032: Statistik der API und der ausgehenden Dienste, gemeinsame Zähler für Rate-Limits (#126)
-- Nur Summen je Tag, keine einzelnen Anfragen. Mehrfach ausführbar.
BEGIN;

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

COMMIT;
