// Budget und Kostenprognose je Fahrzeug (#80): GET für alle mit Zugriff, PUT für den Besitzer (Tarif: budget)
const express = require('express');
const { pool } = require('../db');
const { auth } = require('../middleware/auth');
const { serverError } = require('../lib/http');
const { vehicleRole } = require('../services/vehicleAccess');
const plans = require('../services/plans');
const { loadPlanUser } = require('../lib/planUser');
const budget = require('../services/budget');

const router = express.Router();

router.get('/vehicles/:vehicleId/budget', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  try {
    if (!(await vehicleRole(pool, req.user.sub, vehicleId))) return res.status(404).json({ error: 'vehicle_not_found' });
    res.json(await budget.getBudgetStatus(pool, req.user.sub, vehicleId));
  } catch (e) {
    serverError(res, e);
  }
});

router.put('/vehicles/:vehicleId/budget', auth, async (req, res) => {
  const vehicleId = String(req.params.vehicleId || '').trim();
  const p = budget.parseBudget(req.body);
  if (p.error) return res.status(400).json(p);
  try {
    const role = await vehicleRole(pool, req.user.sub, vehicleId);
    if (!role) return res.status(404).json({ error: 'vehicle_not_found' });
    if (role !== 'owner') return res.status(403).json({ error: 'owner_only' });
    // Festlegen ist eine Tariffunktion; Löschen (alles leer) geht immer
    const leer = p.monthlyTotal === null && !Object.keys(p.byGroup).length;
    const user = await loadPlanUser(pool, req.user.sub);
    if (!leer && !plans.hasFeature(user, 'budget')) return plans.planRequired(res, 'budget', { plan: plans.effectivePlan(user) });
    await budget.saveBudget(pool, vehicleId, req.user.sub, p);
    res.json(await budget.getBudgetStatus(pool, req.user.sub, vehicleId));
  } catch (e) {
    serverError(res, e);
  }
});

module.exports = router;
