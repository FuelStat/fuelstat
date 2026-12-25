// Budget und Kostenprognose je Fahrzeug (#80)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-0123456789abcdef';
process.env.NOTIFICATIONS_ENABLED = 'false';

const budget = require('../src/services/budget');

test('Budget: Eingaben prüfen', () => {
  assert.deepEqual(budget.parseBudget({ monthlyTotal: '150.456', byGroup: { kraftstoff: 100, fix: '' } }), { monthlyTotal: 150.46, byGroup: { kraftstoff: 100 } });
  assert.deepEqual(budget.parseBudget({}), { monthlyTotal: null, byGroup: {} });
  assert.equal(budget.parseBudget({ monthlyTotal: -1 }).error, 'invalid_monthlyTotal');
  assert.equal(budget.parseBudget({ monthlyTotal: 100001 }).error, 'invalid_monthlyTotal');
  assert.equal(budget.parseBudget({ byGroup: { urlaub: 5 } }).error, 'invalid_byGroup');
  assert.equal(budget.parseBudget({ byGroup: [1] }).error, 'invalid_byGroup');
});

test('Prognose Energie: Vorjahresmonat, sonst Ø der letzten sechs Monate mit Daten', () => {
  const z = (month, cost) => ({ month, cost });
  const s = budget.energieSchaetzer([z('2025-04', 100), z('2025-05', 120), z('2026-01', 90), z('2026-02', 80), z('2026-03', 30)], '2026-03');
  assert.deepEqual(s('2026-04'), { betrag: 100, basis: 'previous_year' });
  assert.deepEqual(s('2026-07'), { betrag: 97.5, basis: 'average' });
  assert.deepEqual(budget.energieSchaetzer([], '2026-03')('2026-04'), { betrag: 0, basis: 'none' });
});

if (!process.env.DATABASE_URL) {
  test('Budget-API übersprungen: DATABASE_URL fehlt', { skip: true }, () => {});
  return;
}

const { app, pool } = require('../src/server');
let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
test.after(async () => {
  await new Promise((r) => server.close(r));
  await pool.end();
});

async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function konto() {
  const r = await api('POST', '/auth/register', { body: { email: `budget-${crypto.randomBytes(5).toString('hex')}@example.test`, password: 'Passwort123' } });
  await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [r.body.user.id]);
  return { token: r.body.token, id: r.body.user.id };
}

test('Prognose: Ist im Jahr, Energie saisonal, Versicherung aus den Fahrzeugdaten, Parken anteilig', async () => {
  const u = await konto();
  const v = await api('POST', '/vehicles', { token: u.token, body: { name: 'Budgetauto', fuelType: 'e10' } });
  const vId = v.body.id;
  await api('PATCH', `/vehicles/${vId}`, { token: u.token, body: { insurancePremium: 480, insuranceDueMonth: 9, taxAmount: 200, taxDueMonth: 2 } });
  const tanken = (at, cost) => pool.query(
    "INSERT INTO fillups (user_id, vehicle_id, amount, unit, fuel, total_cost_eur, filled_at) VALUES ($1, $2, 40, 'l', 'e10', $3, $4)", [u.id, vId, cost, at]);
  await tanken('2025-04-10T10:00:00Z', 100);
  await tanken('2025-05-10T10:00:00Z', 120);
  await tanken('2026-01-10T10:00:00Z', 90);
  await tanken('2026-02-10T10:00:00Z', 80);
  await tanken('2026-03-10T10:00:00Z', 30);
  await pool.query("INSERT INTO expenses (user_id, vehicle_id, category, amount_eur, occurred_at) VALUES ($1, $2, 'Parken', 60, '2025-06-01T10:00:00Z')", [u.id, vId]);

  const s = await budget.getBudgetStatus(pool, u.id, vId, new Date('2026-03-15T12:00:00Z'));
  assert.equal(s.budget, null);
  assert.equal(s.year.actual, 200);
  assert.equal(s.month.actual, 30);
  const energie = s.forecast.items.find((p) => p.group === 'kraftstoff');
  // März: 97,50 − 30 schon getankt; April 100 und Mai 120 aus dem Vorjahr; Juni bis Dezember je 97,50
  assert.equal(energie.amount, 67.5 + 100 + 120 + 7 * 97.5);
  const versicherung = s.forecast.items.find((p) => p.label === 'Versicherung');
  assert.deepEqual([versicherung.amount, versicherung.due_date, versicherung.group], [480, '2026-09-01', 'fix']);
  assert.ok(!s.forecast.items.some((p) => p.label === 'Kfz-Steuer'), 'Steuer erst wieder im Februar 2027');
  const parken = s.forecast.items.find((p) => p.group === 'unterwegs');
  assert.ok(Math.abs(parken.amount - 5 * (9 + 17 / 31)) < 0.01, String(parken.amount));
  assert.ok(Math.abs(s.forecast.total - (200 + energie.amount + 480 + parken.amount)) < 0.01);
  assert.equal(s.forecast.exceedsBudget, null);
  // Je Gruppe: Tanken = bisher 200 + erwartet
  assert.equal(s.forecast.byGroup.find((g) => g.key === 'kraftstoff').total, 200 + energie.amount);
  // Monatsbericht März 2026 mit Budget: Stand und Prognose stehen drin
  await budget.saveBudget(pool, vId, u.id, { monthlyTotal: 100, byGroup: {} });
  const { buildMonthlyReport, reportMail } = require('../src/services/notifier');
  const text = reportMail(await buildMonthlyReport(pool, { user_id: u.id, reminder_days: 30 }, 2026, 3)).text;
  assert.match(text, /Budget im Monat: 30,00 € von 100,00 € \(30 %\)/);
  assert.match(text, /Prognose 2026: [\d.,]+ € bei 1\.200,00 € Budget, voraussichtlich [\d.,]+ € darüber/);
});

test('Budget festlegen: Besitzer ja, Mitfahrer nein; Stand und Überschreitung; Löschen', async () => {
  const u = await konto();
  const v = await api('POST', '/vehicles', { token: u.token, body: { name: 'Budget 2', fuelType: 'e10' } });
  const vId = v.body.id;
  await api('POST', '/fillups', { token: u.token, body: { vehicleId: vId, amount: 50, totalCostEur: 90, odometerKm: 1000 } });

  assert.equal((await api('PUT', `/vehicles/${vId}/budget`, { token: u.token, body: { monthlyTotal: -5 } })).body.error, 'invalid_monthlyTotal');
  const r = await api('PUT', `/vehicles/${vId}/budget`, { token: u.token, body: { monthlyTotal: 100, byGroup: { kraftstoff: 50 } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.budget.byGroup, { kraftstoff: 50 });
  assert.equal(r.body.month.budget, 100);
  assert.equal(r.body.month.actual, 90);
  assert.equal(r.body.month.status, 'near');
  const tanken = r.body.month.byGroup.find((g) => g.key === 'kraftstoff');
  assert.deepEqual([tanken.actual, tanken.budget, tanken.status], [90, 50, 'over']);
  assert.equal(r.body.year.budget, 1200);
  assert.equal(typeof r.body.forecast.exceedsBudget, 'boolean');

  // Mitfahrer sieht den Stand, darf ihn nicht ändern
  const m = await konto();
  await pool.query("INSERT INTO vehicle_members (vehicle_id, user_id, role) VALUES ($1, $2, 'editor')", [vId, m.id]);
  assert.equal((await api('GET', `/vehicles/${vId}/budget`, { token: m.token })).body.budget.monthlyTotal, 100);
  assert.equal((await api('PUT', `/vehicles/${vId}/budget`, { token: m.token, body: { monthlyTotal: 1 } })).body.error, 'owner_only');
  // Fremde: 404
  const fremd = await konto();
  assert.equal((await api('GET', `/vehicles/${vId}/budget`, { token: fremd.token })).status, 404);

  // Alles leer = Budget entfernen
  const weg = await api('PUT', `/vehicles/${vId}/budget`, { token: u.token, body: { monthlyTotal: null, byGroup: {} } });
  assert.equal(weg.body.budget, null);
  assert.equal(weg.body.month.status, null);
});
