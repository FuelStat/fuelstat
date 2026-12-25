// Gemeinsamer Speicher der Rate-Limit-Zähler in PostgreSQL (#126): Die Zähler überstehen Neustarts und gelten für
// alle API-Instanzen. Ein Zähler je Schlüssel (Präfix des Limits + Konto bzw. IP) mit festem Zeitfenster.
// Fällt die Datenbank aus, lässt der Store die Anfrage durch (passOnStoreError), statt die ganze API zu sperren.

class PostgresStore {
  constructor({ prefix, db = null }) {
    this.prefix = prefix;
    this._db = db;
    this.localKeys = false;
  }

  get db() {
    return this._db || require('../db').pool;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async get(key) {
    const r = await this.db.query('SELECT hits, reset_at FROM rate_limit_counters WHERE key = $1 AND reset_at > now()', [this.prefix + key]);
    return r.rowCount ? { totalHits: r.rows[0].hits, resetTime: r.rows[0].reset_at } : undefined;
  }

  async increment(key) {
    const r = await this.db.query(
      `INSERT INTO rate_limit_counters AS c (key, hits, reset_at)
       VALUES ($1, 1, now() + make_interval(secs => $2::float8 / 1000))
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN c.reset_at <= now() THEN 1 ELSE c.hits + 1 END,
         reset_at = CASE WHEN c.reset_at <= now() THEN EXCLUDED.reset_at ELSE c.reset_at END
       RETURNING hits, reset_at`,
      [this.prefix + key, this.windowMs]);
    return { totalHits: r.rows[0].hits, resetTime: r.rows[0].reset_at };
  }

  async decrement(key) {
    await this.db.query('UPDATE rate_limit_counters SET hits = GREATEST(hits - 1, 0) WHERE key = $1', [this.prefix + key]);
  }

  async resetKey(key) {
    await this.db.query('DELETE FROM rate_limit_counters WHERE key = $1', [this.prefix + key]);
  }

  async resetAll() {
    await this.db.query("DELETE FROM rate_limit_counters WHERE key LIKE $1 || '%'", [this.prefix]);
  }
}

module.exports = { PostgresStore };
