-- 033: Offline-Sync (#119): updated_at für Tank- und Ladevorgänge und Ausgaben, gelöschte Datensätze für den
-- Änderungsfeed, gespeicherte Antworten für Idempotency-Key. Mehrfach ausführbar.
BEGIN;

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

COMMIT;
