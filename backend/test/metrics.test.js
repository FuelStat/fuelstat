// Statistik der API, externe Dienste, Rate-Limits in PostgreSQL und Tages-Kontingente (#126)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-0123456789abcdef';
process.env.NOTIFICATIONS_ENABLED = 'false';

const metrics = require('../src/services/metrics');

test('Statistik: Statusklassen, Antwortzeit-Klassen, p95, Client, Tag in Europe/Berlin', () => {
  assert.equal(metrics.statusClass(201), '2xx');
  assert.equal(metrics.statusClass(304), '3xx');
  assert.equal(metrics.statusClass(404), '4xx');
  assert.equal(metrics.statusClass(429), '429');
  assert.equal(metrics.statusClass(503), '5xx');
  assert.equal(metrics.bucketIndex(3), 0);
  assert.equal(metrics.bucketIndex(10), 1);
  assert.equal(metrics.bucketIndex(99999), metrics.BUCKETS_MS.length);
  // 100 Werte: 94 schnell, 6 langsam → p95 in der langsamen Klasse
  const b = new Array(metrics.BUCKETS_MS.length + 1).fill(0);
  b[0] = 94; b[6] = 6;
  assert.equal(metrics.p95(b), metrics.BUCKETS_MS[6]);
  assert.equal(metrics.p95(new Array(12).fill(0)), null);
  const req = (h) => ({ header: (n) => h[n.toLowerCase()] });
  assert.equal(metrics.clientLabel(req({ 'x-biazu-client': 'ios/0.2.2' })), 'ios 0.2.2');
  assert.equal(metrics.clientLabel(req({ 'x-fuelstat-client': 'android/0.1.0 (Pixel)' })), 'android 0.1.0');
  assert.equal(metrics.clientLabel(req({ 'x-biazu-client': 'web' })), 'web');
  assert.equal(metrics.clientLabel(req({})), 'sonstige');
  // 23:30 UTC am 31.12. ist in Berlin schon der 1.1.
  assert.equal(metrics.dayOf(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  const s = metrics.secondsUntilBerlinMidnight(new Date('2026-12-25T22:00:00Z'));
  assert.ok(s > 3500 && s <= 3600, String(s));
});

if (!process.env.DATABASE_URL) {
  test('API-Tests (Statistik) übersprungen: DATABASE_URL fehlt', { skip: true }, () => {});
  return;
}

const { app, pool } = require('../src/server');
const stations = require('../src/services/stations');
const { PostgresStore } = require('../src/lib/rateLimitStore');
let server;
let base;

test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  await pool.query("DELETE FROM external_api_stats WHERE day = (now() AT TIME ZONE 'Europe/Berlin')::date");
  metrics.resetForTests();
});
test.after(async () => {
  await new Promise((r) => server.close(r));
  await pool.end();
});

async function api(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
}

test('Statistik: Anfragen werden gezählt, geschrieben und Admins angezeigt (ohne Inhalte)', async () => {
  const email = `metrik-${crypto.randomBytes(5).toString('hex')}@example.test`;
  const reg = await api('POST', '/auth/register', { body: { email, password: 'Passwort123' } });
  assert.equal(reg.status, 201);
  const token = reg.body.token;
  const id = reg.body.user.id;
  const ios = { 'X-Biazu-Client': 'ios/9.9.9' };
  await api('GET', '/vehicles', { token, headers: ios });
  await api('GET', '/vehicles/00000000-0000-0000-0000-000000000000/stats', { token, headers: ios });
  await api('GET', '/gibt-es-nicht', { token });

  // Nicht-Admin: 403
  assert.equal((await api('GET', '/admin/metrics', { token })).status, 403);

  const vorher = process.env.ADMIN_USER_IDS;
  process.env.ADMIN_USER_IDS = id;
  try {
    const r = await api('GET', '/admin/metrics', { token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const m = r.body;
    assert.equal(m.timezone, 'Europe/Berlin');
    assert.ok(m.periods.today.requests >= 3);
    assert.ok(m.periods.total.requests >= m.periods.month.requests);
    // Routen als Muster, nicht mit der konkreten ID
    assert.ok(m.routes.some((x) => x.route === 'GET /vehicles/:vehicleId/stats'), m.routes.map((x) => x.route).join(', '));
    assert.ok(!JSON.stringify(m.routes).includes('00000000-0000'));
    assert.ok(m.routes.some((x) => x.route === 'GET (keine Route)'));
    assert.ok(m.clients.some((c) => c.client === 'ios 9.9.9'));
    // Top-Liste: höchstens 10 (in der Testdatenbank haben andere Konten heute mehr Anfragen); das Konto zählt mit
    assert.ok(Array.isArray(m.top_accounts) && m.top_accounts.length <= 10);
    const zaehler = await pool.query("SELECT requests FROM api_account_stats WHERE user_id = $1 AND day = (now() AT TIME ZONE 'Europe/Berlin')::date", [id]);
    assert.ok(zaehler.rows[0]?.requests >= 3);
    assert.deepEqual([m.last_error.status, m.last_error.route, m.last_error.error], [403, 'GET /admin/metrics', 'forbidden']);
    assert.equal(m.external.length, 2);
    // Im Speicher ist nach dem Bericht nichts mehr offen, in der Datenbank steht die Route
    const db = await pool.query("SELECT SUM(requests)::int AS n FROM api_request_stats WHERE route = '/vehicles/:vehicleId/stats' AND client = 'ios 9.9.9'");
    assert.ok(db.rows[0].n >= 1);
  } finally {
    process.env.ADMIN_USER_IDS = vorher;
  }
});

test('Admin-Benutzerliste: Anzahl der Einträge und Filter „aktiv in den letzten n Tagen“', async () => {
  const neu = async () => {
    const r = await api('POST', '/auth/register', { body: { email: `liste-${crypto.randomBytes(5).toString('hex')}@example.test`, password: 'Passwort123' } });
    return { token: r.body.token, id: r.body.user.id };
  };
  const admin = await neu();
  const aktiv = await neu();
  const alt = await neu();
  await pool.query("UPDATE users SET last_seen_at = now() - interval '40 days', last_login_at = now() - interval '40 days' WHERE id = $1", [alt.id]);
  const v = await api('POST', '/vehicles', { token: aktiv.token, body: { name: 'Testauto', fuelType: 'e10' } });
  assert.equal((await api('POST', '/fillups', { token: aktiv.token, body: { vehicleId: v.body.id, amount: 40, totalCostEur: 70, odometerKm: 1000, date: '2026-12-01' } })).status, 201);
  const vorher = process.env.ADMIN_USER_IDS;
  process.env.ADMIN_USER_IDS = admin.id;
  try {
    // Testdatenbank hat viele Konten: alle Seiten holen
    const alleSeiten = async (query) => {
      const liste = [];
      for (let page = 1; ; page++) {
        const r = await api('GET', `/auth/users?${query}per_page=100&page=${page}`, { token: admin.token });
        assert.equal(r.status, 200);
        liste.push(...r.body.data);
        if (!r.body.pagination.has_more) return { liste, total: r.body.pagination.total, tage: r.body.data[0]?.entries_recent_days };
      }
    };
    const alle = await alleSeiten('');
    assert.equal(alle.tage, 30);
    const a = alle.liste.find((u) => u.id === aktiv.id);
    assert.deepEqual([a.fillup_count, a.trip_count, a.expense_count, a.entries_recent], [1, 0, 0, 1]);
    assert.ok(alle.liste.some((u) => u.id === alt.id));
    const gefiltert = await alleSeiten('active_days=7&');
    assert.equal(gefiltert.tage, 7);
    assert.ok(gefiltert.liste.some((u) => u.id === aktiv.id));
    assert.ok(!gefiltert.liste.some((u) => u.id === alt.id), 'vor 40 Tagen zuletzt aktiv');
    assert.equal((await api('GET', '/auth/users?active_days=0', { token: admin.token })).body.error, 'invalid_active_days');
    assert.equal((await api('GET', '/auth/users?active_days=abc', { token: admin.token })).status, 400);
  } finally {
    process.env.ADMIN_USER_IDS = vorher;
  }
});

test('Externe Dienste: Ergebnis, Cache-Treffer und Tages-Kontingent ohne Key in der Statistik', async () => {
  stations.clearCache();
  metrics.resetForTests();
  const p = { lat: 48.5, lng: 8.7, radius: 5, type: 'all' };
  const okFetch = async () => ({ ok: true, json: async () => ({ ok: true, stations: [{ id: 'a', name: 'A', lat: 48.5, lng: 8.7, dist: 1, e5: 1.8 }] }) });
  assert.equal((await stations.nearbyStations(p, { apiKey: 'geheimer-key', fetchImpl: okFetch, client: 'web' })).length, 1);
  await stations.nearbyStations(p, { apiKey: 'geheimer-key', fetchImpl: okFetch, client: 'web' }); // Cache
  const quota = async () => ({ ok: true, json: async () => ({ ok: false, message: 'Rate limit exceeded' }) });
  assert.equal(await stations.nearbyStations({ ...p, lat: 49 }, { apiKey: 'geheimer-key', fetchImpl: quota }), null);
  const timeout = async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); };
  assert.equal(await stations.nearbyStations({ ...p, lat: 50 }, { apiKey: 'geheimer-key', fetchImpl: timeout }), null);

  assert.equal(await metrics.externalCallsToday('tankerkoenig', pool), 3, 'Cache-Treffer zählt nicht');
  process.env.TANKERKOENIG_DAILY_LIMIT = '3';
  try {
    let gerufen = false;
    const r = await stations.nearbyStations({ ...p, lat: 51 }, { apiKey: 'k', fetchImpl: async () => { gerufen = true; return okFetch(); } });
    assert.equal(r, stations.LIMIT_REACHED);
    assert.equal(gerufen, false, 'nach Erreichen des Kontingents kein Aufruf mehr');
    await metrics.flush(pool);
    const rep = await metrics.report(pool);
    const tk = rep.external.find((s) => s.service === 'tankerkoenig');
    assert.equal(tk.daily_limit, 3);
    assert.equal(tk.today.calls, 3);
    assert.equal(tk.today.cache_hits, 1);
    assert.equal(tk.today.quota_exhausted, 1);
    assert.equal(tk.today.timeout, 1);
    assert.equal(tk.today.blocked_by_limit, 1);
    assert.equal(tk.quota_used_percent, 100);
    assert.equal(tk.last_error.error, 'timeout');
    assert.ok(!JSON.stringify(rep).includes('geheimer-key'));
  } finally {
    delete process.env.TANKERKOENIG_DAILY_LIMIT;
  }
});

test('Rate-Limit-Speicher in PostgreSQL: zählt, setzt nach dem Fenster zurück, übersteht neue Instanzen', async () => {
  const key = `test-${crypto.randomBytes(4).toString('hex')}`;
  const a = new PostgresStore({ prefix: 'rl:test:', db: pool });
  a.init({ windowMs: 300 });
  assert.equal((await a.increment(key)).totalHits, 1);
  assert.equal((await a.increment(key)).totalHits, 2);
  // Neue Instanz (Neustart, zweiter Prozess) sieht denselben Stand
  const b = new PostgresStore({ prefix: 'rl:test:', db: pool });
  b.init({ windowMs: 300 });
  assert.equal((await b.increment(key)).totalHits, 3);
  await b.decrement(key);
  assert.equal((await b.get(key)).totalHits, 2);
  await new Promise((r) => setTimeout(r, 350));
  assert.equal((await b.increment(key)).totalHits, 1, 'neues Fenster');
  await b.resetKey(key);
  assert.equal(await b.get(key), undefined);
});

test('Globale Grenze: 503 server_busy mit Retry-After', async () => {
  process.env.RATE_LIMIT_GLOBAL_PER_MINUTE = '1';
  try {
    // Das globale Fenster hat in diesem Test schon Anfragen gesehen: die nächste ist zu viel
    const r = await api('GET', '/health');
    assert.equal(r.status, 503);
    assert.equal(r.body.error, 'server_busy');
    assert.ok(Number(r.headers.get('retry-after')) > 0);
  } finally {
    delete process.env.RATE_LIMIT_GLOBAL_PER_MINUTE;
  }
});
