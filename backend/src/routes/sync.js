// Offline-Sync (#119): Änderungen seit einem Zeitpunkt für die Apps.
//
// GET /sync/changes?since=<ISO-Zeitpunkt>  →  alles, was sich seit `since` an Fahrzeugen, Tank- und Ladevorgängen,
// Ausgaben/Kilometerständen und Fahrten geändert hat, dazu die gelöschten Datensätze. Ohne `since` (erster Abgleich)
// oder mit einem `since` älter als 90 Tage kommt der vollständige Stand (full: true); gelöschte Datensätze werden
// nur 90 Tage aufbewahrt.
//
// Den nächsten Abgleich startet die App mit `next_since` aus der Antwort. `next_since` liegt zwei Minuten vor der
// Serverzeit: Änderungen aus Transaktionen, die beim Abfragen noch liefen, gehen so nicht verloren. Die App bekommt
// dadurch manche Datensätze doppelt und überschreibt sie nach `id` (gleiche id = derselbe Datensatz).
//
// Konflikte: Es gilt die letzte Änderung, die den Server erreicht (last write wins, `updated_at`). Ist ein Datensatz
// inzwischen gelöscht, antworten GET, PATCH und DELETE mit 404 und `deleted: true`, `deleted_at`.
const express = require('express');
const { pool } = require('../db');
const { auth } = require('../middleware/auth');
const { serverError } = require('../lib/http');
const { accessibleVehicles } = require('../services/vehicleAccess');
const { CHARGE_COLUMNS } = require('../services/charging');
const trips = require('../services/trips');
const vehicles = require('./vehicles');

const router = express.Router();

const AUFBEWAHRUNG_TAGE = 90;
const UEBERLAPPUNG_MS = 2 * 60 * 1000;

const FILLUP_COLUMNS = `id, vehicle_id, odometer_km, amount, unit, fuel, total_cost_eur, price_per_unit, station, filled_at,
  created_at, updated_at, is_full, skip_previous, odometer_estimated, ${CHARGE_COLUMNS}, user_id AS created_by`;
const ENTRY_COLUMNS = `id, user_id, vehicle_id, category, amount_eur, odometer_km, occurred_at, vendor, description,
  created_at, updated_at`;

router.get('/sync/changes', auth, async (req, res) => {
  const roh = req.query.since;
  let since = null;
  if (roh !== undefined && roh !== '') {
    since = new Date(String(roh));
    if (Number.isNaN(since.getTime())) {
      return res.status(400).json({ error: 'invalid_since', message: 'since muss ein Zeitpunkt nach ISO 8601 sein.' });
    }
  }
  const client = await pool.connect();
  try {
    // Ein Schnappschuss für alle Abfragen: Fahrzeuge, Einträge und Löschungen passen zueinander
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const jetzt = (await client.query('SELECT now() AS t')).rows[0].t;
    const full = since === null || jetzt.getTime() - since.getTime() > AUFBEWAHRUNG_TAGE * 86400000;
    const ab = full ? new Date(0) : since;
    const userId = req.user.sub;

    // Fahrzeuge mit Zugriff; „neu“ = seit `since` geteilt bekommen: dann alle Einträge, nicht nur die geänderten
    const fz = await client.query(
      `SELECT ${vehicles.VEHICLE_SELECT},
              (v.user_id <> $1 AND (SELECT m.created_at FROM vehicle_members m WHERE m.vehicle_id = v.id AND m.user_id = $1) > $2) AS neu_geteilt
         FROM vehicles v JOIN users o ON o.id = v.user_id
        WHERE ${accessibleVehicles('v', 1)}`, [userId, ab]);
    const alle = fz.rows.map((v) => v.id);
    const neu = fz.rows.filter((v) => v.neu_geteilt).map((v) => v.id);
    const geaenderteFahrzeuge = fz.rows
      .filter((v) => full || v.neu_geteilt || v.updated_at > ab || v.created_at > ab)
      .map(({ neu_geteilt, ...v }) => v);

    // Einträge: geändert seit `since` oder zu einem neu geteilten Fahrzeug
    const geaendert = (tabelle, spalten) => client.query(
      `SELECT ${spalten} FROM ${tabelle}
        WHERE vehicle_id = ANY($1::uuid[]) AND (updated_at > $2 OR vehicle_id = ANY($3::uuid[]))
        ORDER BY updated_at, id`, [alle, ab, neu]);
    const [fillups, entries, fahrten, geloescht] = await Promise.all([
      geaendert('fillups', FILLUP_COLUMNS),
      // Alte „Fahrt“-Ausgaben, die ins Fahrtenbuch übernommen wurden (Migration 019), nicht doppelt
      client.query(
        `SELECT ${ENTRY_COLUMNS} FROM expenses
          WHERE vehicle_id = ANY($1::uuid[]) AND (updated_at > $2 OR vehicle_id = ANY($3::uuid[]))
            AND NOT (category = 'Fahrt' AND EXISTS (SELECT 1 FROM trips t WHERE t.legacy_expense_id = expenses.id))
          ORDER BY updated_at, id`, [alle, ab, neu]),
      geaendert('trips', trips.COLUMNS),
      // Gelöscht: Einträge zu Fahrzeugen mit Zugriff; Fahrzeuge, wenn das Konto sie sehen durfte (visible_to)
      full ? Promise.resolve({ rows: [] }) : client.query(
        `SELECT DISTINCT ON (entity, record_id) entity, record_id, vehicle_id, deleted_at
           FROM deleted_records
          WHERE deleted_at > $2
            AND ((entity <> 'vehicle' AND vehicle_id = ANY($3::uuid[]))
                 OR (entity = 'vehicle' AND $1 = ANY(visible_to) AND NOT (record_id = ANY($3::uuid[]))))
          ORDER BY entity, record_id, deleted_at DESC`, [userId, ab, alle])
    ]);
    await client.query('COMMIT');

    res.json({
      server_time: jetzt.toISOString(),
      next_since: new Date(jetzt.getTime() - UEBERLAPPUNG_MS).toISOString(),
      since: full ? null : since.toISOString(),
      full,
      vehicles: geaenderteFahrzeuge,
      fillups: fillups.rows,
      entries: entries.rows,
      trips: fahrten.rows,
      deleted: geloescht.rows.map((d) => ({ type: d.entity, id: d.record_id, vehicle_id: d.vehicle_id, deleted_at: d.deleted_at }))
    });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    serverError(res, e);
  } finally {
    client.release();
  }
});

/**
 * 404 für Einträge um `deleted` ergänzen (#119): Wurde der Datensatz gelöscht und durfte das Konto ihn sehen,
 * kommt `deleted: true` und `deleted_at` dazu. Fehlercode und Status bleiben gleich (ältere Apps verstehen das).
 */
const ENTITAETEN = { fillup_not_found: ['fillup', 'fillupId'], entry_not_found: ['entry', 'entryId'], trip_not_found: ['trip', 'tripId'] };
function deletedHint(db = pool) {
  return (req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body) => {
      const e = res.statusCode === 404 && body && ENTITAETEN[body.error];
      const id = e && req.params?.[e[1]];
      if (!e || !id || !req.user?.sub) return json(body);
      db.query(
        `SELECT d.deleted_at FROM deleted_records d
          WHERE d.entity = $1 AND d.record_id::text = $2
            AND EXISTS (SELECT 1 FROM vehicles v WHERE v.id = d.vehicle_id AND ${accessibleVehicles('v', 3)})
          ORDER BY d.deleted_at DESC LIMIT 1`, [e[0], String(id), req.user.sub])
        .then((r) => json(r.rowCount ? { ...body, deleted: true, deleted_at: r.rows[0].deleted_at } : body))
        .catch(() => json(body));
      return res;
    };
    next();
  };
}

router.deletedHint = deletedHint;
module.exports = router;
