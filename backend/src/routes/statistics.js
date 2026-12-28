// Routen: /vehicles/:vehicleId/odometer-check, /vehicles/:vehicleId/consumption, /vehicles/:vehicleId/costs, /vehicles/:vehicleId/tco, /vehicles/:vehicleId/reminders, /vehicles/:vehicleId/stats
// Aus backend/src/server.js ausgelagert (#110), Inhalt unverändert.
const express = require('express');
const { pool } = require('../db');
const { UUID_RE, serverError } = require('../lib/http');
const { auth } = require('../middleware/auth');
const { getVehicleConsumption, primaryForStats } = require('../services/consumption');
const { getVehicleCosts } = require('../services/costs');
const { getVehicleTco } = require('../services/tco');
const { getVehicleReminders } = require('../services/reminders');
const { getVehicleStats } = require('../services/stats');
const { vehicleRole } = require('../services/vehicleAccess');
const { loadOdometerPoints, odometerWarnings } = require('../services/odometer');

const router = express.Router();

// Tachostand prüfen, ohne zu speichern: dieselben Warnungen wie beim Speichern (#51), für die Anzeige schon im
// Formular. Query: odometerKm (Pflicht), at (Zeitpunkt oder Datum, Standard jetzt), excludeId (der gerade bearbeitete
// Eintrag, zählt dann nicht mit).
router.get('/vehicles/:vehicleId/odometer-check', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  if (!UUID_RE.test(vehicleId)) return res.status(404).json({ error: 'vehicle_not_found' });
  const km = Number(req.query.odometerKm);
  if (req.query.odometerKm === undefined || req.query.odometerKm === '' || !Number.isFinite(km) || km < 0) {
    return res.status(400).json({ error: 'invalid_odometerKm' });
  }
  const at = req.query.at ? new Date(String(req.query.at).length === 10 ? `${req.query.at}T12:00:00Z` : String(req.query.at)) : new Date();
  if (Number.isNaN(at.getTime())) return res.status(400).json({ error: 'invalid_at' });
  const excludeId = req.query.excludeId ? String(req.query.excludeId) : null;
  if (excludeId !== null && !UUID_RE.test(excludeId)) return res.status(400).json({ error: 'invalid_excludeId' });
  try {
    if (!(await vehicleRole(pool, req.user.sub, vehicleId))) return res.status(404).json({ error: 'vehicle_not_found' });
    const { points, purchaseKm } = await loadOdometerPoints(pool, req.user.sub, vehicleId, excludeId);
    res.json({ warnings: odometerWarnings(points, { date: at.toISOString(), km }, purchaseKm) });
  } catch (e) {
    serverError(res, e);
  }
});

// Fälligkeiten (TÜV, Wartung, Versicherung, Steuer) eines Fahrzeugs
router.get('/vehicles/:vehicleId/reminders', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  try {
    if (!(await vehicleRole(pool, req.user.sub, vehicleId))) return res.status(404).json({ error: 'vehicle_not_found' });
    const s = await pool.query('SELECT reminder_days FROM user_mail_settings WHERE user_id = $1', [req.user.sub]);
    res.json(await getVehicleReminders(pool, req.user.sub, vehicleId, s.rows[0]?.reminder_days ?? 30));
  } catch (e) {
    if (e.code === '22P02') return res.status(404).json({ error: 'vehicle_not_found' });
    serverError(res, e);
  }
});

router.get('/vehicles/:vehicleId/stats', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();

  try {
    const data = await getVehicleStats(pool, req.user.sub, vehicleId);
    if (data?.error === 'vehicle_not_found') return res.status(404).json({ error: 'vehicle_not_found' });
    res.json({ ...data, primary: await primaryForStats(pool, req.user.sub, vehicleId, data) });
  } catch (e) {
    serverError(res, e);
  }
});

// Verbrauch, Mengen und CO₂ je Einheit (#82): Abschnitte, Monate, Jahre, Ø/Min/Max, Stromanteil
router.get('/vehicles/:vehicleId/consumption', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  if (!UUID_RE.test(vehicleId)) return res.status(404).json({ error: 'vehicle_not_found' });
  try {
    const data = await getVehicleConsumption(pool, req.user.sub, vehicleId);
    if (!data) return res.status(404).json({ error: 'vehicle_not_found' });
    res.json(data);
  } catch (e) {
    serverError(res, e);
  }
});

// Kosten je Fahrzeug (#124): Summen, Kosten pro km, laufender Monat, Monatssummen; optional ?year=JJJJ
router.get('/vehicles/:vehicleId/costs', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  let year = null;
  if (req.query.year !== undefined && req.query.year !== '') {
    year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 1900 || year > 2100) return res.status(400).json({ error: 'invalid_year' });
  }
  if (!UUID_RE.test(vehicleId)) return res.status(404).json({ error: 'vehicle_not_found' });
  try {
    const data = await getVehicleCosts(pool, req.user.sub, vehicleId, { year });
    if (!data) return res.status(404).json({ error: 'vehicle_not_found' });
    res.json(data);
  } catch (e) {
    serverError(res, e);
  }
});

// Gesamtkosten (TCO) und Wertverlust (#79): laufende Kosten, Kaufpreis, Verkaufserlös bzw. Restwert, Kennzahlen
router.get('/vehicles/:vehicleId/tco', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  if (!UUID_RE.test(vehicleId)) return res.status(404).json({ error: 'vehicle_not_found' });
  try {
    const data = await getVehicleTco(pool, req.user.sub, vehicleId);
    if (!data) return res.status(404).json({ error: 'vehicle_not_found' });
    res.json(data);
  } catch (e) {
    serverError(res, e);
  }
});

module.exports = router;
