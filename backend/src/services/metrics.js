// Statistik der API (#126): eingehende Anfragen und Aufrufe externer Dienste (Tankerkönig, Open Charge Map).
//
// Gezählt wird im Speicher und einmal je Minute als Summe in PostgreSQL geschrieben (flush). So übersteht die
// Statistik Neustarts, und die Datenbank wird nicht bei jeder Anfrage belastet. Gespeichert werden nur Summen je Tag
// (Europe/Berlin), Route als Muster (/vehicles/:vehicleId/stats), Statusklasse und Client: keine einzelnen
// Anfragen, keine Inhalte, keine IP-Adressen, keine Standorte, keine Tokens oder Keys. Kontobezogene Zähler (für
// die Top-Liste) löscht cleanup() nach 30 Tagen.
// Datenbank erst bei Bedarf laden: die Dienste für Tankstellen sind auch ohne DATABASE_URL testbar
const pool = () => require('../db').pool;
const { parseClient } = require('../lib/appVersions');

// Obergrenzen der Antwortzeit-Klassen in ms; die letzte Klasse nimmt alles darüber auf
const BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const BUCKET_COUNT = BUCKETS_MS.length + 1;
const ACCOUNT_DAYS = 30;
const FLUSH_MS = 60 * 1000;

const tag = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Kalendertag in Europe/Berlin als 'JJJJ-MM-TT' */
const dayOf = (date = new Date()) => tag.format(date);

function bucketIndex(ms) {
  const i = BUCKETS_MS.findIndex((grenze) => ms <= grenze);
  return i === -1 ? BUCKETS_MS.length : i;
}

/** Client aus X-Biazu-Client bzw. X-Fuelstat-Client: „ios 0.2.2“, „android 0.1.0“, „web“ oder „sonstige“ */
function clientLabel(req) {
  const header = req.header('X-Biazu-Client') || req.header('X-Fuelstat-Client') || '';
  const app = parseClient(header);
  if (app) return `${app.platform} ${app.version}`;
  return /^web(\/|$)/i.test(header.trim()) ? 'web' : 'sonstige';
}

function statusClass(status) {
  if (status === 429) return '429';
  if (status >= 500) return '5xx';
  if (status >= 400) return '4xx';
  if (status >= 300) return '3xx';
  return '2xx';
}

// Gesammelte, noch nicht geschriebene Werte
let requests = new Map(); // Schlüssel: day|method|route|klasse|client
let accounts = new Map(); // day|userId → Anzahl
let externals = new Map(); // day|service|outcome|client
let last = new Map(); // kind → { at, route, status, error }
// Externe Aufrufe heute je Dienst (für Tages-Kontingente): im Speicher seit dem letzten Flush plus Stand der Datenbank
const quotaBase = new Map(); // day|service → Anzahl laut Datenbank
const quotaLoaded = new Set();

function add(map, key, ms) {
  const e = map.get(key) || { count: 0, totalMs: 0, buckets: new Array(BUCKET_COUNT).fill(0) };
  e.count += 1;
  e.totalMs += Math.round(ms);
  e.buckets[bucketIndex(ms)] += 1;
  map.set(key, e);
}

/** Eine Anfrage zählen (aus der Middleware) */
function recordRequest({ method, route, status, ms, client, userId, error, at = new Date() }) {
  const day = dayOf(at);
  const klasse = statusClass(status);
  add(requests, [day, method, route, klasse, client].join('|'), ms);
  if (userId) accounts.set(`${day}|${userId}`, (accounts.get(`${day}|${userId}`) || 0) + 1);
  if (status >= 400) last.set('request_error', { at, route: `${method} ${route}`, status, error: error || null });
  else last.set('request_ok', { at, route: `${method} ${route}`, status, error: null });
}

/**
 * Einen Aufruf eines externen Dienstes zählen.
 * outcome: ok | cache (aus dem Zwischenspeicher, kein Aufruf) | timeout | http | invalid | quota (Kontingent des
 * Dienstes erschöpft) | limit (eigenes Tages-Kontingent erreicht, kein Aufruf)
 */
function recordExternal({ service, outcome, ms = 0, status = null, client = 'sonstige', at = new Date() }) {
  add(externals, [dayOf(at), service, outcome, client].join('|'), ms);
  if (outcome === 'ok') last.set(`external_ok:${service}`, { at, route: service, status, error: null });
  else if (!['cache', 'limit'].includes(outcome)) last.set(`external_error:${service}`, { at, route: service, status, error: outcome });
}

/** Tatsächliche Aufrufe (ohne Cache-Treffer und eigene Sperre) eines Dienstes heute */
async function externalCallsToday(service, db = pool(), at = new Date()) {
  const day = dayOf(at);
  const key = `${day}|${service}`;
  if (!quotaLoaded.has(key)) {
    const r = await db.query(
      `SELECT COALESCE(SUM(calls), 0)::int AS n FROM external_api_stats
        WHERE day = $1 AND service = $2 AND outcome NOT IN ('cache', 'limit')`, [day, service]);
    quotaBase.set(key, r.rows[0].n);
    quotaLoaded.add(key);
  }
  let pending = 0;
  for (const [k, e] of externals) {
    const [d, s, outcome] = k.split('|');
    if (d === day && s === service && outcome !== 'cache' && outcome !== 'limit') pending += e.count;
  }
  return quotaBase.get(key) + pending;
}

/** Tages-Kontingent aus der Umgebung (z. B. TANKERKOENIG_DAILY_LIMIT); 0 = keins */
function dailyLimit(service) {
  const name = { tankerkoenig: 'TANKERKOENIG_DAILY_LIMIT', openchargemap: 'OCM_DAILY_LIMIT' }[service];
  const n = Number.parseInt(String(process.env[name] ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Ist das eigene Tages-Kontingent des Dienstes erreicht? */
async function quotaReached(service, db = null) {
  const limit = dailyLimit(service);
  return limit > 0 && (await externalCallsToday(service, db || pool())) >= limit;
}

/** Sekunden bis Mitternacht in Europe/Berlin (für Retry-After beim Tages-Kontingent) */
function secondsUntilBerlinMidnight(now = new Date()) {
  const heute = dayOf(now);
  for (let s = 60; s <= 26 * 3600; s += 60) {
    if (dayOf(new Date(now.getTime() + s * 1000)) !== heute) return s;
  }
  return 3600;
}

const ADD_BUCKETS = `(SELECT array_agg(a + b ORDER BY i) FROM unnest(t.buckets, EXCLUDED.buckets) WITH ORDINALITY AS x(a, b, i))`;

/** Gesammelte Werte in die Datenbank schreiben; bei einem Fehler bleiben sie für den nächsten Versuch im Speicher */
async function flush(db = pool()) {
  if (!requests.size && !accounts.size && !externals.size && !last.size) return;
  const r = requests; const a = accounts; const e = externals; const l = last;
  requests = new Map(); accounts = new Map(); externals = new Map(); last = new Map();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const [key, v] of r) {
      const [day, method, route, klasse, c] = key.split('|');
      await client.query(
        `INSERT INTO api_request_stats AS t (day, method, route, status_class, client, requests, total_ms, buckets)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (day, method, route, status_class, client) DO UPDATE SET
           requests = t.requests + EXCLUDED.requests, total_ms = t.total_ms + EXCLUDED.total_ms, buckets = ${ADD_BUCKETS}`,
        [day, method, route, klasse, c, v.count, v.totalMs, v.buckets]);
    }
    for (const [key, n] of a) {
      const [day, userId] = key.split('|');
      // Konto inzwischen gelöscht: nichts schreiben
      await client.query(
        `INSERT INTO api_account_stats AS t (day, user_id, requests)
         SELECT $1, id, $3 FROM users WHERE id = $2
         ON CONFLICT (day, user_id) DO UPDATE SET requests = t.requests + EXCLUDED.requests`, [day, userId, n]);
    }
    for (const [key, v] of e) {
      const [day, service, outcome, c] = key.split('|');
      await client.query(
        `INSERT INTO external_api_stats AS t (day, service, outcome, client, calls, total_ms, buckets)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (day, service, outcome, client) DO UPDATE SET
           calls = t.calls + EXCLUDED.calls, total_ms = t.total_ms + EXCLUDED.total_ms, buckets = ${ADD_BUCKETS}`,
        [day, service, outcome, c, v.count, v.totalMs, v.buckets]);
      if (outcome !== 'cache' && outcome !== 'limit' && quotaLoaded.has(`${day}|${service}`)) {
        quotaBase.set(`${day}|${service}`, quotaBase.get(`${day}|${service}`) + v.count);
      }
    }
    for (const [kind, v] of l) {
      await client.query(
        `INSERT INTO api_stats_last (kind, at, route, status, error) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (kind) DO UPDATE SET at = EXCLUDED.at, route = EXCLUDED.route, status = EXCLUDED.status, error = EXCLUDED.error
         WHERE api_stats_last.at <= EXCLUDED.at`,
        [kind, v.at, v.route, v.status, v.error]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    // Zurück in den Speicher, damit nichts verloren geht
    for (const [k, v] of r) mergeInto(requests, k, v);
    for (const [k, n] of a) accounts.set(k, (accounts.get(k) || 0) + n);
    for (const [k, v] of e) mergeInto(externals, k, v);
    for (const [k, v] of l) if (!last.has(k)) last.set(k, v);
    console.error('[metrics] Schreiben fehlgeschlagen:', err.code || err.message);
  } finally {
    client.release();
  }
}

function mergeInto(map, key, v) {
  const e = map.get(key);
  if (!e) return map.set(key, v);
  e.count += v.count;
  e.totalMs += v.totalMs;
  v.buckets.forEach((n, i) => { e.buckets[i] += n; });
}

/** Kontobezogene Zähler nach 30 Tagen löschen, abgelaufene Rate-Limit-Zähler, alte Löschungen und Idempotency-Antworten entfernen */
async function cleanup(db = pool()) {
  await db.query(`DELETE FROM api_account_stats WHERE day < (now() AT TIME ZONE 'Europe/Berlin')::date - $1::int`, [ACCOUNT_DAYS]);
  await db.query('DELETE FROM rate_limit_counters WHERE reset_at < now()');
  // Offline-Sync (#119): gelöschte Datensätze 90 Tage, gespeicherte Antworten zum Idempotency-Key 30 Tage
  await db.query("DELETE FROM deleted_records WHERE deleted_at < now() - interval '90 days'");
  await db.query("DELETE FROM idempotency_keys WHERE created_at < now() - interval '30 days'");
}

let timer = null;
/** Flush jede Minute, Aufräumen einmal am Tag (aus server.js) */
function start(db = pool()) {
  if (timer) return;
  let zuletztAufgeraeumt = 0;
  timer = setInterval(async () => {
    await flush(db);
    if (Date.now() - zuletztAufgeraeumt > 24 * 3600 * 1000) {
      zuletztAufgeraeumt = Date.now();
      await cleanup(db).catch((err) => console.error('[metrics] Aufräumen fehlgeschlagen:', err.code || err.message));
    }
  }, FLUSH_MS);
  timer.unref();
}

/** p95 aus der Verteilung: Obergrenze der Klasse, in der 95 % der Werte liegen (null = darüber hinaus) */
function p95(buckets) {
  const total = buckets.reduce((s, n) => s + n, 0);
  if (!total) return null;
  let sum = 0;
  for (let i = 0; i < buckets.length; i++) {
    sum += buckets[i];
    if (sum >= total * 0.95) return i < BUCKETS_MS.length ? BUCKETS_MS[i] : null;
  }
  return null;
}

function sumBuckets(rows) {
  const b = new Array(BUCKET_COUNT).fill(0);
  for (const row of rows) row.buckets.forEach((n, i) => { b[i] += Number(n); });
  return b;
}

/** Kennzahlen für Admins (GET /admin/metrics); schreibt vorher den Stand aus dem Speicher */
async function report(db = pool(), now = new Date()) {
  await flush(db);
  const heute = dayOf(now);
  const [req, acc, ext, lastRows] = await Promise.all([
    db.query(`SELECT day::text AS day, method, route, status_class, client, requests, total_ms::float8 AS total_ms, buckets
                FROM api_request_stats`),
    db.query(`SELECT a.user_id, u.email, a.requests FROM api_account_stats a JOIN users u ON u.id = a.user_id
               WHERE a.day = $1 ORDER BY a.requests DESC LIMIT 10`, [heute]),
    db.query(`SELECT day::text AS day, service, outcome, client, calls, total_ms::float8 AS total_ms, buckets FROM external_api_stats`),
    db.query('SELECT kind, at, route, status, error FROM api_stats_last')
  ]);

  // Zeiträume in Europe/Berlin: heute, diese Woche (ab Montag), dieser Monat, insgesamt
  const d = new Date(`${heute}T12:00:00Z`);
  const wochenStart = dayOf(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000));
  const monatStart = `${heute.slice(0, 8)}01`;
  const zeitraeume = { today: (x) => x === heute, week: (x) => x >= wochenStart, month: (x) => x >= monatStart, total: () => true };

  const kennzahlen = (rows, countField) => {
    const n = rows.reduce((s, r) => s + Number(r[countField]), 0);
    const ms = rows.reduce((s, r) => s + Number(r.total_ms), 0);
    return { n, avg_ms: n ? Math.round(ms / n) : null, p95_ms: p95(sumBuckets(rows)) };
  };
  const requestSummary = (rows) => {
    const k = kennzahlen(rows, 'requests');
    const by = (klasse) => rows.filter((r) => klasse.includes(r.status_class)).reduce((s, r) => s + r.requests, 0);
    return { requests: k.n, success: by(['2xx', '3xx']), client_errors: by(['4xx']), rate_limited: by(['429']), server_errors: by(['5xx']), avg_ms: k.avg_ms, p95_ms: k.p95_ms };
  };

  const periods = {};
  for (const [name, filter] of Object.entries(zeitraeume)) periods[name] = requestSummary(req.rows.filter((r) => filter(r.day)));

  const gruppe = (rows, keyFn) => {
    const m = new Map();
    for (const r of rows) {
      const k = keyFn(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };
  const routes = [...gruppe(req.rows.filter((r) => zeitraeume.month(r.day)), (r) => `${r.method} ${r.route}`)]
    .map(([route, rows]) => ({ route, ...requestSummary(rows), today: rows.filter((r) => r.day === heute).reduce((s, r) => s + r.requests, 0) }))
    .sort((x, y) => y.requests - x.requests);
  const clients = [...gruppe(req.rows.filter((r) => zeitraeume.month(r.day)), (r) => r.client)]
    .map(([client, rows]) => ({ client, requests: rows.reduce((s, r) => s + r.requests, 0), today: rows.filter((r) => r.day === heute).reduce((s, r) => s + r.requests, 0) }))
    .sort((x, y) => y.requests - x.requests);

  const lastOf = (kind) => {
    const r = lastRows.rows.find((x) => x.kind === kind);
    return r ? { at: r.at.toISOString(), route: r.route, status: r.status, error: r.error } : null;
  };

  const services = ['tankerkoenig', 'openchargemap'].map((service) => {
    const rows = ext.rows.filter((r) => r.service === service);
    const out = { service, daily_limit: dailyLimit(service) || null };
    for (const [name, filter] of Object.entries(zeitraeume)) {
      const p = rows.filter((r) => filter(r.day));
      const sum = (outcomes) => p.filter((r) => outcomes.includes(r.outcome)).reduce((s, r) => s + r.calls, 0);
      const echte = p.filter((r) => !['cache', 'limit'].includes(r.outcome));
      const k = kennzahlen(echte, 'calls');
      out[name] = {
        calls: k.n, cache_hits: sum(['cache']), ok: sum(['ok']), timeout: sum(['timeout']), http_error: sum(['http']),
        invalid: sum(['invalid']), quota_exhausted: sum(['quota']), blocked_by_limit: sum(['limit']), avg_ms: k.avg_ms, p95_ms: k.p95_ms
      };
    }
    out.today.by_client = [...gruppe(rows.filter((r) => r.day === heute && r.outcome !== 'limit'), (r) => r.client)]
      .map(([client, x]) => ({ client, calls: x.reduce((s, r) => s + r.calls, 0) }));
    out.quota_used_percent = out.daily_limit ? Math.round((out.today.calls / out.daily_limit) * 100) : null;
    out.last_success = lastOf(`external_ok:${service}`);
    out.last_error = lastOf(`external_error:${service}`);
    return out;
  });

  return {
    timezone: 'Europe/Berlin',
    day: heute,
    periods,
    last_success: lastOf('request_ok'),
    last_error: lastOf('request_error'),
    routes,
    clients,
    top_accounts: acc.rows.map((r) => ({ user_id: r.user_id, email: r.email, requests: r.requests })),
    external: services,
    rate_limits: {
      store: 'postgres',
      global_per_minute: globalLimitPerMinute()
    }
  };
}

/** Globale Obergrenze der API je Minute (RATE_LIMIT_GLOBAL_PER_MINUTE, Standard 3000) */
function globalLimitPerMinute() {
  const n = Number.parseInt(String(process.env.RATE_LIMIT_GLOBAL_PER_MINUTE ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 3000;
}

/** Nur für Tests: Speicher leeren */
function resetForTests() {
  requests = new Map(); accounts = new Map(); externals = new Map(); last = new Map();
  quotaBase.clear(); quotaLoaded.clear();
}

module.exports = {
  BUCKETS_MS, bucketIndex, cleanup, clientLabel, dailyLimit, dayOf, externalCallsToday, flush, globalLimitPerMinute,
  p95, quotaReached, recordExternal, recordRequest, report, resetForTests, secondsUntilBerlinMidnight, start, statusClass
};
