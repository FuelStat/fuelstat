// Offline-Sync (#119): IDs vom Gerät, Idempotency-Key, Änderungen seit einem Zeitpunkt, gelöschte Datensätze
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-0123456789abcdef';
process.env.NOTIFICATIONS_ENABLED = 'false';

if (!process.env.DATABASE_URL) {
  test('Sync-Tests übersprungen: DATABASE_URL fehlt', { skip: true }, () => {});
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

async function api(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
}
async function konto() {
  const r = await api('POST', '/auth/register', { body: { email: `sync-${crypto.randomBytes(5).toString('hex')}@example.test`, password: 'Passwort123' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [r.body.user.id]);
  return { token: r.body.token, id: r.body.user.id };
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test('Eintrag mit ID vom Gerät: zweite Übertragung liefert denselben Eintrag, kein Doppel', async () => {
  const u = await konto();
  const vId = crypto.randomUUID();
  const v = await api('POST', '/vehicles', { token: u.token, body: { id: vId, name: 'Offline-Auto', fuelType: 'e10' } });
  assert.equal(v.status, 201);
  assert.equal(v.body.id, vId);

  const fId = crypto.randomUUID();
  const daten = { id: fId, vehicleId: vId, amount: 40, totalCostEur: 70, odometerKm: 1000, filledAt: '2026-12-01T10:00:00Z' };
  const erst = await api('POST', '/fillups', { token: u.token, body: daten });
  assert.equal(erst.status, 201);
  assert.equal(erst.body.id, fId);
  assert.ok(erst.body.updated_at);
  const nochmal = await api('POST', '/fillups', { token: u.token, body: daten });
  assert.equal(nochmal.status, 201);
  assert.equal(nochmal.headers.get('idempotent-replayed'), 'true');
  assert.equal(nochmal.body.id, fId);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM fillups WHERE vehicle_id = $1', [vId])).rows[0].n, 1);

  // Gleiche ID, anderer Inhalt: 422
  assert.equal((await api('POST', '/fillups', { token: u.token, body: { ...daten, amount: 41 } })).body.error, 'idempotency_key_reused');
  // Gleiche ID von einem anderen Konto: 409 duplicate_id (die ID ist vergeben)
  const fremd = await konto();
  const fv = await api('POST', '/vehicles', { token: fremd.token, body: { name: 'Fremd', fuelType: 'e10' } });
  const dup = await api('POST', '/fillups', { token: fremd.token, body: { ...daten, vehicleId: fv.body.id } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'duplicate_id');
  // Keine UUID: 400
  assert.equal((await api('POST', '/entries', { token: u.token, body: { id: 'abc', vehicleId: vId, category: 'Versicherung', amountEur: 10 } })).body.error, 'invalid_id');

  // Ausgabe und Fahrt mit ID vom Gerät
  const eId = crypto.randomUUID();
  const e = await api('POST', '/entries', { token: u.token, body: { id: eId, vehicleId: vId, category: 'Versicherung', amountEur: 300 } });
  assert.equal(e.status, 201);
  assert.equal(e.body.id, eId);
  const tId = crypto.randomUUID();
  const t = await api('POST', '/trips', { token: u.token, body: { id: tId, vehicleId: vId, startedAt: '2026-12-02T08:00:00Z', odometerStart: 1000, odometerEnd: 1030 } });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  assert.equal(t.body.id, tId);
});

test('Idempotency-Key: Wiederholung liefert die gespeicherte Antwort, Fehler werden nicht gespeichert', async () => {
  const u = await konto();
  const v = await api('POST', '/vehicles', { token: u.token, body: { name: 'Key-Auto', fuelType: 'e10' } });
  const key = crypto.randomUUID();
  const body = { vehicleId: v.body.id, category: 'Versicherung', amountEur: 99 };
  const a = await api('POST', '/entries', { token: u.token, body, headers: { 'Idempotency-Key': key } });
  const b = await api('POST', '/entries', { token: u.token, body, headers: { 'Idempotency-Key': key } });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(b.body.id, a.body.id);
  assert.equal(b.headers.get('idempotent-replayed'), 'true');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM expenses WHERE vehicle_id = $1', [v.body.id])).rows[0].n, 1);

  // Fehler (400) wird nicht gespeichert: korrigierte Anfrage mit neuem Inhalt läuft mit neuem Schlüssel
  const k2 = crypto.randomUUID();
  assert.equal((await api('POST', '/entries', { token: u.token, body: { vehicleId: v.body.id, amountEur: 1 }, headers: { 'Idempotency-Key': k2 } })).status, 400);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM idempotency_keys WHERE key = $1', [k2])).rows[0].n, 0);
  // Zu langer Schlüssel
  assert.equal((await api('POST', '/entries', { token: u.token, body, headers: { 'Idempotency-Key': 'x'.repeat(201) } })).body.error, 'invalid_idempotency_key');
  // Läuft die erste noch: 409 mit Retry-After
  const k3 = crypto.randomUUID();
  const hash = crypto.createHash('sha256').update('/api/v1/entries\n' + JSON.stringify(body)).digest('hex');
  await pool.query('INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3)', [u.id, k3, hash]);
  const laeuft = await api('POST', '/entries', { token: u.token, body, headers: { 'Idempotency-Key': k3 } });
  assert.equal(laeuft.status, 409);
  assert.equal(laeuft.body.error, 'idempotency_in_progress');
  assert.equal(laeuft.headers.get('retry-after'), '2');
});

test('Änderungen seit: neu, geändert, gelöscht; voller Stand ohne since; next_since mit Überlappung', async () => {
  const u = await konto();
  const v = await api('POST', '/vehicles', { token: u.token, body: { name: 'Sync-Auto', fuelType: 'e10' } });
  const vId = v.body.id;
  const f1 = await api('POST', '/fillups', { token: u.token, body: { vehicleId: vId, amount: 40, totalCostEur: 70, odometerKm: 1000 } });
  const f2 = await api('POST', '/fillups', { token: u.token, body: { vehicleId: vId, amount: 30, totalCostEur: 50, odometerKm: 1500 } });

  const voll = await api('GET', '/sync/changes', { token: u.token });
  assert.equal(voll.status, 200);
  assert.equal(voll.body.full, true);
  assert.equal(voll.body.since, null);
  assert.ok(voll.body.vehicles.some((x) => x.id === vId && x.role === 'owner'));
  assert.deepEqual(voll.body.fillups.map((x) => x.id).sort(), [f1.body.id, f2.body.id].sort());
  assert.ok(new Date(voll.body.server_time) - new Date(voll.body.next_since) === 120000);

  // Stichtag nach dem vollen Abgleich (ohne Überlappung, damit der Test eindeutig ist)
  await warte(20);
  const stichtag = new Date().toISOString();
  await warte(20);
  assert.equal((await api('PATCH', `/fillups/${f1.body.id}`, { token: u.token, body: { station: 'Aral' } })).status, 200);
  assert.equal((await api('DELETE', `/fillups/${f2.body.id}`, { token: u.token })).status, 200);
  const e = await api('POST', '/entries', { token: u.token, body: { vehicleId: vId, category: 'Versicherung', amountEur: 300 } });

  const d = await api('GET', `/sync/changes?since=${encodeURIComponent(stichtag)}`, { token: u.token });
  assert.equal(d.status, 200);
  assert.equal(d.body.full, false);
  assert.deepEqual(d.body.fillups.map((x) => x.id), [f1.body.id], 'nur der geänderte');
  assert.equal(d.body.fillups[0].station, 'Aral');
  assert.ok(new Date(d.body.fillups[0].updated_at) > new Date(stichtag), 'updated_at gesetzt');
  assert.deepEqual(d.body.entries.map((x) => x.id), [e.body.id]);
  assert.deepEqual(d.body.deleted, [{ type: 'fillup', id: f2.body.id, vehicle_id: vId, deleted_at: d.body.deleted[0].deleted_at }]);
  assert.equal(d.body.vehicles.length, 0, 'Fahrzeug unverändert');

  // Gelöschter Eintrag: 404 mit deleted
  const weg = await api('PATCH', `/fillups/${f2.body.id}`, { token: u.token, body: { station: 'x' } });
  assert.equal(weg.status, 404);
  assert.equal(weg.body.error, 'fillup_not_found');
  assert.equal(weg.body.deleted, true);
  assert.ok(weg.body.deleted_at);
  // Nie vorhanden: 404 ohne deleted
  const nie = await api('GET', `/fillups/${crypto.randomUUID()}`, { token: u.token });
  assert.equal(nie.status, 404);
  assert.equal(nie.body.deleted, undefined);

  // Ungültiges since
  assert.equal((await api('GET', '/sync/changes?since=gestern', { token: u.token })).body.error, 'invalid_since');
  // Uralt: voller Stand
  assert.equal((await api('GET', '/sync/changes?since=2020-01-01T00:00:00Z', { token: u.token })).body.full, true);
});

test('Änderungen seit: geteiltes Fahrzeug kommt mit allen Einträgen, entzogener Zugriff und gelöschtes Fahrzeug als gelöscht', async () => {
  const besitzer = await konto();
  const mitfahrer = await konto();
  const v = await api('POST', '/vehicles', { token: besitzer.token, body: { name: 'Geteilt', fuelType: 'e10' } });
  const f = await api('POST', '/fillups', { token: besitzer.token, body: { vehicleId: v.body.id, amount: 40, totalCostEur: 70, odometerKm: 1000 } });
  await warte(20);
  const stichtag = new Date().toISOString();
  await warte(20);
  await pool.query("INSERT INTO vehicle_members (vehicle_id, user_id, role) VALUES ($1, $2, 'editor')", [v.body.id, mitfahrer.id]);

  const d = await api('GET', `/sync/changes?since=${encodeURIComponent(stichtag)}`, { token: mitfahrer.token });
  assert.ok(d.body.vehicles.some((x) => x.id === v.body.id && x.role === 'editor'), 'neu geteilt');
  assert.ok(d.body.fillups.some((x) => x.id === f.body.id), 'alter Eintrag des neu geteilten Fahrzeugs');

  await warte(20);
  const stichtag2 = new Date().toISOString();
  await warte(20);
  await pool.query('DELETE FROM vehicle_members WHERE vehicle_id = $1 AND user_id = $2', [v.body.id, mitfahrer.id]);
  const d2 = await api('GET', `/sync/changes?since=${encodeURIComponent(stichtag2)}`, { token: mitfahrer.token });
  assert.deepEqual(d2.body.deleted.map((x) => [x.type, x.id]), [['vehicle', v.body.id]], 'Zugriff entzogen');
  assert.equal(d2.body.fillups.length, 0);

  // Besitzer löscht das Fahrzeug: für ihn als gelöscht, die Einträge nicht einzeln (das Fahrzeug genügt)
  assert.equal((await api('DELETE', `/vehicles/${v.body.id}`, { token: besitzer.token })).status, 204);
  const d3 = await api('GET', `/sync/changes?since=${encodeURIComponent(stichtag2)}`, { token: besitzer.token });
  assert.ok(d3.body.deleted.some((x) => x.type === 'vehicle' && x.id === v.body.id));
  assert.ok(!d3.body.deleted.some((x) => x.type === 'fillup'));
  // Fremde sehen nichts davon
  const fremd = await konto();
  assert.equal((await api('GET', `/sync/changes?since=${encodeURIComponent(stichtag2)}`, { token: fremd.token })).body.deleted.length, 0);
});
