// Routen: /vehicles, /vehicles/:vehicleId
// Aus backend/src/server.js ausgelagert (#110), Inhalt unverändert.
const express = require('express');
const { pageOrReply, queryPage, pageOfArray } = require('../lib/pagination');
const media = require('../services/media');
const plans = require('../services/plans');
const { pool } = require('../db');
const { parseExpectedUpdatedAt, isUnchanged, conflict, guardSql } = require('../lib/concurrency');
const { clientId, optionalNumber, optionalText, serverError } = require('../lib/http');
const { tooLongText } = require('../lib/textLimits');
const { auth } = require('../middleware/auth');
const { FUEL_TYPES } = require('../services/stats');
const { parseFuelList, defaultFuelsFor, fuelTypeFor, catalog } = require('../services/fuels');
const { VEHICLE_EXTRA_COLUMNS, parseVehicleExtras } = require('../services/vehicleFields');
const { checkUnverifiedLimit } = require('../middleware/verified');
const { accessibleVehicles, vehicleRole } = require('../services/vehicleAccess');
const vehicleStatus = require('../services/vehicleStatus');

const router = express.Router();

// Spalten eines Fahrzeugs für Liste und Einzelabruf (Alias v = vehicles, o = Besitzer, $1 = angemeldetes Konto).
// role: owner | editor | viewer (#53); owner_name nur bei geteilten Fahrzeugen (Benutzername oder E-Mail des Besitzers).
const VEHICLE_SELECT = `
  v.id, v.name, v.fuel_type, v.fuels, v.default_fuel, v.brand, v.model, v.year, v.image_url,
  v.odometer_km, v.mileage_km, v.tank_capacity, v.battery_capacity, v.sort_order,
  ${VEHICLE_EXTRA_COLUMNS.split(',').map((c) => 'v.' + c.trim()).join(', ')},
  v.status, v.sale_odometer_km, v.decommissioned_from, v.decommissioned_until,
  v.created_at, v.updated_at,
  CASE WHEN v.user_id = $1 THEN 'owner'
       ELSE (SELECT m.role FROM vehicle_members m WHERE m.vehicle_id = v.id AND m.user_id = $1) END AS role,
  v.user_id AS owner_id,
  CASE WHEN v.user_id = $1 THEN NULL ELSE COALESCE(o.username, o.email) END AS owner_name`;

// Kraftstoffsorten und Energiearten (#140): eine Liste für Web-App und Apps; ohne Anmeldung, ändert sich nur mit
// neuen Versionen
router.get('/fuels', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(catalog());
});

// Create vehicle
router.post('/vehicles', auth, async (req, res) => {
  // Ohne bestätigte E-Mail-Adresse nur ein Fahrzeug (#135)
  try {
    if (await checkUnverifiedLimit(res, req.user.sub, 'vehicle')) return;
  } catch (e) {
    return serverError(res, e);
  }
  const name = String(req.body?.name || '').trim();
  let fuelType = String(req.body?.fuelType || '').trim().toLowerCase();

  if (!name) return res.status(400).json({ error: 'missing_name' });
  const neueId = clientId(req.body); // #119
  if (neueId.error) return res.status(400).json({ error: neueId.error });
  const zuLang = tooLongText(req.body, ['name', 'brand', 'model']); // #197
  if (zuLang) return res.status(400).json(zuLang);

  // Kraftstoffsorten (#140): fuels optional; ohne fuels aus der Antriebsart, ohne fuelType aus den Sorten
  let fuels = null;
  if (req.body?.fuels !== undefined && req.body.fuels !== null) {
    const parsed = parseFuelList(req.body.fuels);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    fuels = parsed.fuels;
  }
  const defaultFuelRaw = req.body?.defaultFuel ? String(req.body.defaultFuel).trim().toLowerCase() : null;
  if (!fuelType && fuels) fuelType = fuelTypeFor(fuels, defaultFuelRaw && fuels.includes(defaultFuelRaw) ? defaultFuelRaw : fuels[0]);
  if (!FUEL_TYPES.has(fuelType)) return res.status(400).json({ error: 'invalid_fuelType' });
  if (!fuels) fuels = defaultFuelsFor(fuelType);
  if (defaultFuelRaw && !fuels.includes(defaultFuelRaw)) return res.status(400).json({ error: 'invalid_defaultFuel' });
  const defaultFuel = defaultFuelRaw ?? fuels[0];

  const brand = req.body?.brand ? String(req.body.brand).trim() : null;
  const model = req.body?.model ? String(req.body.model).trim() : null;
  const year = optionalNumber(req.body?.year) ?? null;
  const odometerKm = optionalNumber(req.body?.odometerKm) ?? null;
  const mileageKm = optionalNumber(req.body?.mileageKm) ?? null;
  const tankCapacity = optionalNumber(req.body?.tankCapacity) ?? null;
  const batteryCapacity = optionalNumber(req.body?.batteryCapacity) ?? null;
  const sortOrder = req.body?.sortOrder !== undefined ? Number(req.body.sortOrder) : 0;

  if (year !== null && (!Number.isFinite(year) || year < 1886 || year > 2100)) {
    return res.status(400).json({ error: 'invalid_year' });
  }
  if (odometerKm !== null && (!Number.isFinite(odometerKm) || odometerKm < 0)) {
    return res.status(400).json({ error: 'invalid_odometerKm' });
  }
  if (mileageKm !== null && (!Number.isFinite(mileageKm) || mileageKm < 0)) {
    return res.status(400).json({ error: 'invalid_mileageKm' });
  }
  if (tankCapacity !== null && (!Number.isFinite(tankCapacity) || tankCapacity <= 0)) {
    return res.status(400).json({ error: 'invalid_tankCapacity' });
  }
  if (batteryCapacity !== null && (!Number.isFinite(batteryCapacity) || batteryCapacity <= 0)) {
    return res.status(400).json({ error: 'invalid_batteryCapacity' });
  }
  if (!Number.isFinite(sortOrder)) {
    return res.status(400).json({ error: 'invalid_sortOrder' });
  }
  // Zusatzangaben (#45): Kennzeichen, Erstzulassung, Kauf, Intervalle, Versicherung, Steuer, Reifen
  const extras = parseVehicleExtras(req.body);
  if (extras.error) return res.status(400).json({ error: extras.error });

  try {
    // Bild nur aus eigenen Uploads (#196), z. B. vorher mit POST /media/upload hochgeladen
    const bild = await media.checkOwnUpload(pool, req.body?.imageUrl, { accountId: req.user.sub });
    if (!bild.ok) return res.status(400).json({ error: 'invalid_imageUrl' });
    const imageUrl = bild.value ?? null;

    // Tarifgrenze (nur aktiv mit PLAN_LIMITS_ENABLED=true) für aktive Fahrzeuge; archivierte zählen nicht (#79).
    // Herabstufen löscht nichts, es verhindert nur neue Fahrzeuge.
    const u = await pool.query(
      `SELECT plan, plan_until, (SELECT COUNT(*)::int FROM vehicles WHERE user_id = $1 AND status = 'active') AS vehicle_count
       FROM users WHERE id = $1`,
      [req.user.sub]
    );
    const konto = u.rows[0] || { plan: 'free', vehicle_count: 0 };
    const maxVehicles = plans.limitOf(konto, 'maxVehicles');
    if (maxVehicles !== null && konto.vehicle_count >= maxVehicles) {
      return plans.planRequired(res, 'maxVehicles', { limit: maxVehicles, plan: plans.effectivePlan(konto) });
    }

    const r = await pool.query(
      `INSERT INTO vehicles (
         id, user_id, name, fuel_type, brand, model, year, image_url,
         odometer_km, mileage_km, tank_capacity, battery_capacity, sort_order, fuels, default_fuel
       )
       VALUES (COALESCE($15::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id, name, fuel_type, fuels, default_fuel, brand, model, year, image_url,
                 odometer_km, mileage_km, tank_capacity, battery_capacity, sort_order, ${VEHICLE_EXTRA_COLUMNS}, ${vehicleStatus.STATUS_COLUMNS},
                 created_at, updated_at`,
      [req.user.sub, name, fuelType, brand, model, year, imageUrl, odometerKm, mileageKm, tankCapacity, batteryCapacity, sortOrder, fuels, defaultFuel, neueId.id]
    );
    const cols = Object.keys(extras.values);
    if (cols.length) {
      const u2 = await pool.query(
        `UPDATE vehicles SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')} WHERE id = $1 AND user_id = $2
         RETURNING id, name, fuel_type, fuels, default_fuel, brand, model, year, image_url,
                   odometer_km, mileage_km, tank_capacity, battery_capacity, sort_order, ${VEHICLE_EXTRA_COLUMNS}, ${vehicleStatus.STATUS_COLUMNS},
                   created_at, updated_at`,
        [r.rows[0].id, req.user.sub, ...cols.map((c) => extras.values[c])]
      );
      return res.status(201).json({ ...u2.rows[0], role: 'owner', owner_id: req.user.sub, owner_name: null });
    }
    res.status(201).json({ ...r.rows[0], role: 'owner', owner_id: req.user.sub, owner_name: null });
  } catch (e) {
    serverError(res, e);
  }
});

// List vehicles
router.get('/vehicles', auth, async (req, res) => {
  try {
    // Eigene und mit dem Konto geteilte Fahrzeuge (#53); geteilte stehen hinter den eigenen
    // Seitenweise (#160)
    const p = pageOrReply(req, res);
    if (!p) return;
    // ?status=active | archived | all (Standard all): archivierte Fahrzeuge (#79) bleiben in der Liste, Clients filtern
    const filter = String(req.query.status ?? 'all');
    if (!['active', 'archived', 'all'].includes(filter)) return res.status(400).json({ error: 'invalid_status' });
    const statusSql = filter === 'active' ? "AND v.status = 'active'" : filter === 'archived' ? "AND v.status <> 'active'" : '';
    res.json(await queryPage(pool, {
      sql: `SELECT ${VEHICLE_SELECT}
            FROM vehicles v JOIN users o ON o.id = v.user_id
            WHERE ${accessibleVehicles('v', 1)} ${statusSql}
            ORDER BY (v.user_id <> $1), v.sort_order ASC, v.created_at DESC, v.id`,
      countSql: `SELECT COUNT(*)::int AS total FROM vehicles v WHERE ${accessibleVehicles('v', 1)} ${statusSql}`,
      params: [req.user.sub]
    }, p));
  } catch (e) {
    serverError(res, e);
  }
});

// Get single vehicle with details
router.get('/vehicles/:vehicleId', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();

  if (!vehicleId) return res.status(400).json({ error: 'missing_vehicleId' });

  try {
    const r = await pool.query(
      `SELECT ${VEHICLE_SELECT}
       FROM vehicles v JOIN users o ON o.id = v.user_id
       WHERE v.id = $2 AND ${accessibleVehicles('v', 1)}`,
      [req.user.sub, vehicleId]
    );

    if (r.rowCount === 0) {
      return res.status(404).json({ error: 'vehicle_not_found' });
    }

    res.json(r.rows[0]);
  } catch (e) {
    serverError(res, e);
  }
});

// Update vehicle (partial)
router.patch('/vehicles/:vehicleId', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  if (!vehicleId) return res.status(400).json({ error: 'missing_vehicleId' });

  // Freitexte begrenzt (#197)
  const zuLang = tooLongText(req.body, ['name', 'brand', 'model']);
  if (zuLang) return res.status(400).json(zuLang);
  let name =
    req.body?.name !== undefined ? String(req.body.name).trim() : undefined;
  let fuelType =
    req.body?.fuelType !== undefined
      ? String(req.body.fuelType).trim().toLowerCase()
      : undefined;
  const brand = optionalText(req.body?.brand);
  const model = optionalText(req.body?.model);
  const year = optionalNumber(req.body?.year);
  let imageUrl = req.body?.imageUrl === undefined ? undefined : optionalText(req.body.imageUrl);
  const odometerKm = optionalNumber(req.body?.odometerKm);
  const mileageKm = optionalNumber(req.body?.mileageKm);
  const tankCapacity = optionalNumber(req.body?.tankCapacity);
  const batteryCapacity = optionalNumber(req.body?.batteryCapacity);
  const sortOrder =
    req.body?.sortOrder !== undefined ? Number(req.body.sortOrder) : undefined;
  // Kraftstoffsorten (#140)
  let fuelsPatch;
  if (req.body?.fuels !== undefined && req.body.fuels !== null) {
    const parsed = parseFuelList(req.body.fuels);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    fuelsPatch = parsed.fuels;
  }
  const defaultFuelPatch = req.body?.defaultFuel ? String(req.body.defaultFuel).trim().toLowerCase() : undefined;

  if (name !== undefined && !name) {
    return res.status(400).json({ error: 'invalid_name' });
  }
  if (fuelType !== undefined && !FUEL_TYPES.has(fuelType)) {
    return res.status(400).json({ error: 'invalid_fuelType' });
  }
  if (year !== undefined && year !== null && (!Number.isFinite(year) || year < 1886 || year > 2100)) {
    return res.status(400).json({ error: 'invalid_year' });
  }
  if (odometerKm !== undefined && odometerKm !== null && (!Number.isFinite(odometerKm) || odometerKm < 0)) {
    return res.status(400).json({ error: 'invalid_odometerKm' });
  }
  if (mileageKm !== undefined && mileageKm !== null && (!Number.isFinite(mileageKm) || mileageKm < 0)) {
    return res.status(400).json({ error: 'invalid_mileageKm' });
  }
  if (tankCapacity !== undefined && tankCapacity !== null && (!Number.isFinite(tankCapacity) || tankCapacity <= 0)) {
    return res.status(400).json({ error: 'invalid_tankCapacity' });
  }
  if (batteryCapacity !== undefined && batteryCapacity !== null && (!Number.isFinite(batteryCapacity) || batteryCapacity <= 0)) {
    return res.status(400).json({ error: 'invalid_batteryCapacity' });
  }
  if (sortOrder !== undefined && !Number.isFinite(sortOrder)) {
    return res.status(400).json({ error: 'invalid_sortOrder' });
  }
  const extras = parseVehicleExtras(req.body);
  if (extras.error) return res.status(400).json({ error: extras.error });
  // Lebenszyklus (#79): status, Tachostand beim Verkauf, Zeitraum der Stilllegung
  const statusInput = vehicleStatus.parseStatusInput(req.body);
  if (statusInput.error) return res.status(400).json({ error: statusInput.error });

  if (
    Object.keys(extras.values).length === 0 &&
    Object.keys(statusInput.values).length === 0 &&
    name === undefined &&
    fuelType === undefined &&
    fuelsPatch === undefined &&
    defaultFuelPatch === undefined &&
    brand === undefined &&
    model === undefined &&
    year === undefined &&
    imageUrl === undefined &&
    odometerKm === undefined &&
    mileageKm === undefined &&
    tankCapacity === undefined &&
    batteryCapacity === undefined &&
    sortOrder === undefined
  ) {
    return res.status(400).json({ error: 'nothing_to_update' });
  }

  try {
    // Fahrzeugdaten ändert nur der Besitzer (#53)
    const role = await vehicleRole(pool, req.user.sub, vehicleId);
    if (!role) return res.status(404).json({ error: 'vehicle_not_found' });
    if (role !== 'owner') return res.status(403).json({ error: 'owner_only' });

    // Sorten (#140): geänderte Antriebsart ohne Sortenliste setzt die Sorten der neuen Antriebsart; der Standard
    // bleibt, solange er in der Liste ist
    const cur = (await pool.query(
      'SELECT fuel_type, fuels, default_fuel, status, sale_date, decommissioned_from, decommissioned_until, image_url, updated_at FROM vehicles WHERE id = $1', [vehicleId]
    )).rows[0];
    // Konflikt (#266): seit dem Lesen auf einem anderen Gerät geändert?
    const erwartet = parseExpectedUpdatedAt(req.body);
    if (erwartet.error) return res.status(400).json({ error: erwartet.error });
    if (!isUnchanged(cur.updated_at, erwartet.value)) return conflict(res, cur.updated_at);
    // Bild nur aus eigenen Uploads des Besitzers (#196); der bisherige Wert darf unverändert zurückkommen
    if (imageUrl !== undefined) {
      const bild = await media.checkOwnUpload(pool, imageUrl, { accountId: req.user.sub, current: cur.image_url });
      if (!bild.ok) return res.status(400).json({ error: 'invalid_imageUrl' });
      imageUrl = bild.value;
    }
    // Archivierte Fahrzeuge (#79) sind nur lesbar: erlaubt sind der Status, die Angaben zu Verkauf und Stilllegung und die
    // Reihenfolge; alles andere erst nach dem Wiederaktivieren (auch zusammen mit dem Statuswechsel in einer Anfrage)
    if (vehicleStatus.isArchived(cur.status)) {
      const erlaubt = new Set(['sale_date', 'sale_price']);
      const sonstiges = Object.keys(extras.values).some((c) => !erlaubt.has(c)) ||
        [name, fuelType, fuelsPatch, defaultFuelPatch, brand, model, year, imageUrl, odometerKm, mileageKm, tankCapacity, batteryCapacity].some((v) => v !== undefined);
      if (sonstiges && statusInput.values.status !== 'active') {
        return res.status(409).json({ error: 'vehicle_archived', message: 'Dieses Fahrzeug ist archiviert (verkauft oder stillgelegt) und nur lesbar. Aktiviere es wieder, um etwas zu ändern.', status: cur.status });
      }
    }
    const wechsel = await vehicleStatus.planTransition(pool, req.user.sub, cur, { ...statusInput.values, ...(extras.values.sale_date !== undefined ? { sale_date: extras.values.sale_date } : {}) });
    if (wechsel.error) return res.status(400).json({ error: wechsel.error });
    if (wechsel.limit) return plans.planRequired(res, wechsel.limit.feature, { limit: wechsel.limit.limit, plan: wechsel.limit.plan });
    // Standarddatum beim Verkauf (heute) in die Zusatzangaben übernehmen
    if (wechsel.values.sale_date !== undefined && extras.values.sale_date === undefined) extras.values.sale_date = wechsel.values.sale_date;
    let newFuels = fuelsPatch;
    if (newFuels === undefined && fuelType !== undefined && fuelType !== cur.fuel_type) newFuels = defaultFuelsFor(fuelType);
    const finalFuels = newFuels ?? (cur.fuels?.length ? cur.fuels : defaultFuelsFor(cur.fuel_type));
    if (defaultFuelPatch !== undefined && !finalFuels.includes(defaultFuelPatch)) {
      return res.status(400).json({ error: 'invalid_defaultFuel' });
    }
    const newDefault = defaultFuelPatch ?? (finalFuels.includes(cur.default_fuel) ? cur.default_fuel : finalFuels[0]);

    // Dynamisches Update je nach gesendeten Feldern
    const fields = [];
    const values = [];
    let idx = 1;

    if (name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(name);
    }
    if (fuelType !== undefined) {
      fields.push(`fuel_type = $${idx++}`);
      values.push(fuelType);
    }
    if (newFuels !== undefined) {
      fields.push(`fuels = $${idx++}`);
      values.push(newFuels);
    }
    if (newFuels !== undefined || defaultFuelPatch !== undefined) {
      fields.push(`default_fuel = $${idx++}`);
      values.push(newDefault);
    }
    if (brand !== undefined) {
      fields.push(`brand = $${idx++}`);
      values.push(brand);
    }
    if (model !== undefined) {
      fields.push(`model = $${idx++}`);
      values.push(model);
    }
    if (year !== undefined) {
      fields.push(`year = $${idx++}`);
      values.push(year);
    }
    if (imageUrl !== undefined) {
      fields.push(`image_url = $${idx++}`);
      values.push(imageUrl);
    }
    if (odometerKm !== undefined) {
      fields.push(`odometer_km = $${idx++}`);
      values.push(odometerKm);
    }
    if (mileageKm !== undefined) {
      fields.push(`mileage_km = $${idx++}`);
      values.push(mileageKm);
    }
    if (tankCapacity !== undefined) {
      fields.push(`tank_capacity = $${idx++}`);
      values.push(tankCapacity);
    }
    if (batteryCapacity !== undefined) {
      fields.push(`battery_capacity = $${idx++}`);
      values.push(batteryCapacity);
    }
    if (sortOrder !== undefined) {
      fields.push(`sort_order = $${idx++}`);
      values.push(sortOrder);
    }
    for (const [col, value] of Object.entries(extras.values)) {
      fields.push(`${col} = $${idx++}`);
      values.push(value);
    }
    // Status und Angaben zu Verkauf bzw. Stilllegung (sale_date steht schon bei den Zusatzangaben)
    for (const [col, value] of Object.entries(wechsel.values)) {
      if (col === 'sale_date') continue;
      fields.push(`${col} = $${idx++}`);
      values.push(value);
    }

    fields.push(`updated_at = now()`);
    values.push(vehicleId);
    values.push(req.user.sub);
    values.push(erwartet.value);

    const r = await pool.query(
      `UPDATE vehicles
       SET ${fields.join(', ')}
       WHERE id = $${idx++} AND user_id = $${idx++} AND ${guardSql(idx)}
       RETURNING id, name, fuel_type, fuels, default_fuel, brand, model, year, image_url,
                 odometer_km, mileage_km, tank_capacity, battery_capacity, sort_order, ${VEHICLE_EXTRA_COLUMNS}, ${vehicleStatus.STATUS_COLUMNS},
                 created_at, updated_at`,
      values
    );
    // Zwischen Prüfung und Speichern geändert (zwei gleichzeitige Anfragen)
    if (r.rowCount === 0) {
      const jetzt = await pool.query('SELECT updated_at FROM vehicles WHERE id = $1', [vehicleId]);
      return jetzt.rowCount ? conflict(res, jetzt.rows[0].updated_at) : res.status(404).json({ error: 'vehicle_not_found' });
    }

    res.json({ ...r.rows[0], role: 'owner', owner_id: req.user.sub, owner_name: null });
  } catch (e) {
    serverError(res, e);
  }
});

// Delete vehicle
router.delete('/vehicles/:vehicleId', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  if (!vehicleId) return res.status(400).json({ error: 'missing_vehicleId' });

  try {
    // Löschen nur durch den Besitzer; Mitglieder verlassen ein Fahrzeug über DELETE /vehicles/:id/members/me (#53)
    const role = await vehicleRole(pool, req.user.sub, vehicleId);
    if (role && role !== 'owner') return res.status(403).json({ error: 'owner_only' });
    const r = await pool.query(
      'DELETE FROM vehicles WHERE id = $1 AND user_id = $2 RETURNING id',
      [vehicleId, req.user.sub]
    );

    if (r.rowCount === 0) {
      return res.status(404).json({ error: 'vehicle_not_found' });
    }

    // 204 No Content, keine Response-Payload nötig
    return res.status(204).send();
  } catch (e) {
    serverError(res, e);
  }
});

// Spalten auch für den Änderungsfeed (routes/sync.js, #119)
router.VEHICLE_SELECT = VEHICLE_SELECT;

module.exports = router;
