// Konflikte bei zwei Geräten (#266): PATCH mit expectedUpdatedAt speichert nur, wenn sich seit dem Lesen nichts
// geändert hat; sonst 409 conflict mit dem aktuellen updated_at. Ohne die Angabe bleibt alles wie bisher.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-0123456789abcdef';
process.env.NOTIFICATIONS_ENABLED = 'false';

const { parseExpectedUpdatedAt, isUnchanged } = require('../src/lib/concurrency');

test('expectedUpdatedAt lesen und vergleichen', () => {
  assert.deepEqual(parseExpectedUpdatedAt({}), { value: null });
  assert.deepEqual(parseExpectedUpdatedAt({ expectedUpdatedAt: null }), { value: null });
  assert.equal(parseExpectedUpdatedAt({ expectedUpdatedAt: 'gestern' }).error, 'invalid_expectedUpdatedAt');
  assert.equal(parseExpectedUpdatedAt({ expectedUpdatedAt: 12345 }).error, 'invalid_expectedUpdatedAt');
  const { value } = parseExpectedUpdatedAt({ expectedUpdatedAt: '2026-12-27T10:00:00.123Z' });
  assert.equal(isUnchanged(new Date('2026-12-27T10:00:00.123Z'), value), true);
  assert.equal(isUnchanged(new Date('2026-12-27T10:00:00.124Z'), value), false);
  assert.equal(isUnchanged(new Date(), null), true);
});

if (!process.env.DATABASE_URL) {
  test('Konflikt-Tests mit Datenbank übersprungen: DATABASE_URL fehlt', { skip: true }, () => {});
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
  const r = await api('POST', '/auth/register', { body: { email: `konflikt-${crypto.randomBytes(5).toString('hex')}@example.test`, password: 'Passwort123' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [r.body.user.id]);
  return { token: r.body.token };
}

// Zwei Geräte lesen denselben Stand; das erste speichert, das zweite bekommt 409 und speichert nichts
async function pruefeKonflikt(token, pfad, stand, aenderung1, aenderung2, feld) {
  const erstes = await api('PATCH', pfad, { token, body: { ...aenderung1, expectedUpdatedAt: stand } });
  assert.equal(erstes.status, 200, `${pfad}: ${JSON.stringify(erstes.body)}`);
  assert.notEqual(erstes.body.updated_at, stand, `${pfad}: updated_at muss sich ändern`);

  const zweites = await api('PATCH', pfad, { token, body: { ...aenderung2, expectedUpdatedAt: stand } });
  assert.equal(zweites.status, 409, `${pfad}: ${JSON.stringify(zweites.body)}`);
  assert.equal(zweites.body.error, 'conflict');
  assert.ok(zweites.body.message);
  assert.equal(new Date(zweites.body.updated_at).getTime(), new Date(erstes.body.updated_at).getTime());

  // Mit dem neuen Stand klappt es; ohne Angabe wie bisher immer
  const drittes = await api('PATCH', pfad, { token, body: { ...aenderung2, expectedUpdatedAt: zweites.body.updated_at } });
  assert.equal(drittes.status, 200, `${pfad}: ${JSON.stringify(drittes.body)}`);
  assert.equal(drittes.body[feld], aenderung2[Object.keys(aenderung2)[0]]);
  const ohne = await api('PATCH', pfad, { token, body: aenderung1 });
  assert.equal(ohne.status, 200);

  const kaputt = await api('PATCH', pfad, { token, body: { ...aenderung1, expectedUpdatedAt: 'irgendwann' } });
  assert.equal(kaputt.status, 400);
  assert.equal(kaputt.body.error, 'invalid_expectedUpdatedAt');
}

test('Konflikt bei Fahrzeug, Tankfüllung, Ausgabe und Fahrt (#266)', async () => {
  const { token } = await konto();
  const fz = await api('POST', '/vehicles', { token, body: { name: 'Konflikt', fuelType: 'diesel' } });
  assert.equal(fz.status, 201, JSON.stringify(fz.body));
  await pruefeKonflikt(token, `/vehicles/${fz.body.id}`, fz.body.updated_at, { brand: 'Erstes Gerät' }, { brand: 'Zweites Gerät' }, 'brand');

  const f = await api('POST', '/fillups', { token, body: { vehicleId: fz.body.id, odometerKm: 1000, amount: 40, totalCostEur: 70, filledAt: new Date().toISOString() } });
  assert.equal(f.status, 201, JSON.stringify(f.body));
  await pruefeKonflikt(token, `/fillups/${f.body.id}`, f.body.updated_at, { station: 'Aral' }, { station: 'Shell' }, 'station');

  const e = await api('POST', '/entries', { token, body: { vehicleId: fz.body.id, category: 'Werkstatt', amountEur: 100, occurredAt: new Date().toISOString() } });
  assert.equal(e.status, 201, JSON.stringify(e.body));
  await pruefeKonflikt(token, `/entries/${e.body.id}`, e.body.updated_at, { description: 'Erstes Gerät' }, { description: 'Zweites Gerät' }, 'description');

  const t = await api('POST', '/trips', { token, body: { vehicleId: fz.body.id, startedAt: new Date().toISOString(), odometerEnd: 1012, distanceKm: 12, purpose: 'private' } });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  await pruefeKonflikt(token, `/trips/${t.body.id}`, t.body.updated_at, { note: 'Erstes Gerät' }, { note: 'Zweites Gerät' }, 'note');
});

test('Gleichzeitige Änderungen mit demselben Stand: genau eine gewinnt (#266)', async () => {
  const { token } = await konto();
  const fz = await api('POST', '/vehicles', { token, body: { name: 'Gleichzeitig', fuelType: 'e10' } });
  const f = await api('POST', '/fillups', { token, body: { vehicleId: fz.body.id, odometerKm: 500, amount: 30, totalCostEur: 50, filledAt: new Date().toISOString() } });
  const stand = f.body.updated_at;
  const antworten = await Promise.all(['A', 'B', 'C', 'D'].map((s) =>
    api('PATCH', `/fillups/${f.body.id}`, { token, body: { station: `Station ${s}`, expectedUpdatedAt: stand } })));
  const status = antworten.map((a) => a.status).sort();
  assert.deepEqual(status, [200, 409, 409, 409], JSON.stringify(antworten.map((a) => a.body)));
});
