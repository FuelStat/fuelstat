// Anlegende Anfragen sicher wiederholen (#119, Offline-Sync). Schickt die App eine POST-Anfrage zweimal (Funkloch,
// Neustart vor der Antwort), legt die zweite nichts doppelt an, sondern bekommt die Antwort der ersten.
//
// Schlüssel: Header Idempotency-Key (1–200 Zeichen) oder, bei den Endpunkten zum Anlegen von Einträgen und
// Fahrzeugen, die vom Gerät erzeugte id im Body. Gespeichert je Konto, 30 Tage lang (Aufräumen in services/metrics.js).
// Gespeichert werden nur erfolgreiche Antworten (2xx); nach einem Fehler läuft die Wiederholung neu.
//   - gleicher Schlüssel, gleiche Anfrage, erste fertig  → gespeicherte Antwort, Header Idempotent-Replayed: true
//   - gleicher Schlüssel, erste läuft noch               → 409 idempotency_in_progress mit Retry-After
//   - gleicher Schlüssel, andere Anfrage (Pfad oder Body) → 422 idempotency_key_reused
const crypto = require('node:crypto');
const { pool } = require('../db');
const { verifiedAccount } = require('./rateLimits');

// Endpunkte, bei denen eine id im Body als Schlüssel dient
const MIT_CLIENT_ID = new Set(['/api/v1/fillups', '/api/v1/entries', '/api/v1/trips', '/api/v1/vehicles']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function schluessel(req) {
  const header = req.header('Idempotency-Key');
  if (header !== undefined) return { key: String(header).trim(), header: true };
  const id = req.body?.id;
  if (MIT_CLIENT_ID.has(req.path) && typeof id === 'string' && UUID_RE.test(id)) return { key: 'id:' + id.toLowerCase(), header: false };
  return null;
}

function idempotency(db = pool) {
  return async (req, res, next) => {
    if (req.method !== 'POST') return next();
    const s = schluessel(req);
    if (!s) return next();
    if (s.header && (s.key.length < 1 || s.key.length > 200)) {
      return res.status(400).json({ error: 'invalid_idempotency_key', message: 'Idempotency-Key muss 1 bis 200 Zeichen lang sein.' });
    }
    const userId = verifiedAccount(req);
    if (!userId) return next(); // ohne gültige Anmeldung entscheidet die Route (401)

    const hash = crypto.createHash('sha256').update(req.path + '\n' + JSON.stringify(req.body ?? null)).digest('hex');
    try {
      const neu = await db.query(
        `INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, key) DO NOTHING RETURNING key`, [userId, s.key, hash]);
      if (!neu.rowCount) {
        const r = await db.query('SELECT request_hash, status, body FROM idempotency_keys WHERE user_id = $1 AND key = $2', [userId, s.key]);
        const alt = r.rows[0];
        if (alt && alt.request_hash !== hash) {
          return res.status(422).json({ error: 'idempotency_key_reused', message: 'Dieser Schlüssel gehört zu einer anderen Anfrage.' });
        }
        if (alt && alt.status === null) {
          res.set('Retry-After', '2');
          return res.status(409).json({ error: 'idempotency_in_progress', message: 'Die erste Anfrage läuft noch.' });
        }
        if (alt) {
          res.set('Idempotent-Replayed', 'true');
          return res.status(alt.status).json(alt.body);
        }
      }
    } catch (e) {
      // Ohne Speicher (Datenbank weg) nicht blockieren: die Route meldet den Fehler selbst
      console.error('[idempotency]', e.code || e.message);
      return next();
    }

    // Antwort merken: 2xx speichern, sonst Schlüssel wieder freigeben
    const json = res.json.bind(res);
    let gespeichert = false;
    res.json = (body) => {
      gespeichert = true;
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      const q = ok
        ? db.query('UPDATE idempotency_keys SET status = $3, body = $4 WHERE user_id = $1 AND key = $2', [userId, s.key, res.statusCode, JSON.stringify(body)])
        : db.query('DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND status IS NULL', [userId, s.key]);
      q.catch((e) => console.error('[idempotency] speichern', e.code || e.message)).finally(() => json(body));
      return res;
    };
    res.on('finish', () => {
      if (!gespeichert) db.query('DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND status IS NULL', [userId, s.key]).catch(() => {});
    });
    next();
  };
}

module.exports = { idempotency };
