-- 034: Budget je Fahrzeug (#80): Betrag je Monat, gesamt und optional je Kostengruppe. Mehrfach ausführbar.
BEGIN;

CREATE TABLE IF NOT EXISTS vehicle_budgets (
  vehicle_id uuid PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  monthly_total numeric(10,2) NULL CHECK (monthly_total IS NULL OR monthly_total >= 0),
  -- Je Kostengruppe (kraftstoff, fix, wartung, unterwegs, sonstiges): Betrag je Monat
  by_group jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
