// Rate-Limits je Konto bzw. IP für die API, Uploads, Import, Stationssuchen und Bilder.
// Aus backend/src/server.js ausgelagert (#110); limitKey entscheidet nur noch über das geprüfte Token.
const jwt = require('jsonwebtoken');
const { ipKeyGenerator, rateLimit } = require('express-rate-limit');
const { bearerToken } = require('./auth');
const { PostgresStore } = require('../lib/rateLimitStore');

// Zähler in PostgreSQL (#126): überstehen Neustarts und gelten für alle API-Instanzen. RATE_LIMIT_STORE=memory
// zählt wie früher im Prozess (z. B. für Tests oder ohne Datenbank-Last). Jedes Limit braucht einen eigenen Präfix.
const store = (prefix) => (process.env.RATE_LIMIT_STORE === 'memory' ? undefined : new PostgresStore({ prefix: `rl:${prefix}:` }));
// 429 einheitlich: Fehlercode, Retry-After setzt express-rate-limit selbst (Sekunden bis zum Ende des Zeitfensters)
const tooMany = (req, res) => res.status(429).json({ error: 'too_many_requests', message: 'Zu viele Anfragen. Warte kurz und versuche es dann noch einmal.' });

// Rate Limiting. Das PHP-Frontend ruft die API über den Server selbst auf, alle Nutzer kämen also von
// derselben IP: angemeldete Anfragen zählen deshalb je Konto, nur anonyme je IP.
// Nur ein gültig signiertes Token zählt als Konto; fehlendes oder ungültiges Token ergibt null (= anonym).
// Entschieden wird über das geprüfte Ergebnis, nicht darüber, ob der Client ein Token mitschickt (Code-Scanning).
function verifiedAccount(req) {
  try {
    const sub = jwt.verify(String(bearerToken(req) || ''), process.env.JWT_SECRET, { algorithms: ['HS256'] }).sub;
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}
function limitKey(req) {
  const account = verifiedAccount(req);
  return account !== null ? 'u:' + account : 'ip:' + ipKeyGenerator(req.ip || '');
}
const limiter = (name, windowMs, angemeldet, anonym) => rateLimit({
  windowMs,
  limit: (req) => {
    const v = limitKey(req).startsWith('u:') ? angemeldet : anonym;
    return typeof v === 'function' ? v() : v;
  },
  keyGenerator: limitKey,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store(name),
  passOnStoreError: true,
  handler: tooMany
});
// Eine Seite im Frontend braucht höchstens etwa 20 API-Aufrufe
// Einstellbar (z. B. für den Rundgang im Browser, tests/e2e): RATE_LIMIT_API_PER_MINUTE, RATE_LIMIT_API_ANON_PER_MINUTE
const apiLimiter = limiter('api', 60 * 1000, () => zahl(process.env.RATE_LIMIT_API_PER_MINUTE, 600), () => zahl(process.env.RATE_LIMIT_API_ANON_PER_MINUTE, 300));
// Nach auth eingehängt, zählen also immer je Konto
const uploadLimiter = limiter('upload', 10 * 60 * 1000, 30, 30);
const importLimiter = limiter('import', 10 * 60 * 1000, 60, 60);
// Tankstellensuche: schont das Kontingent des Tankerkönig-Keys (Ergebnisse sind zusätzlich 2 Minuten gecacht)
const stationsLimiter = limiter('stations', 60 * 1000, 30, 30);
// Ladestationssuche (#123): schont das Open-Charge-Map-Kontingent (Ergebnisse sind zusätzlich 6 Stunden gecacht)
const chargingStationsLimiter = limiter('charging', 60 * 1000, 30, 30);
// Passwort vergessen (#141): ohne Anmeldung, je IP; schützt Postfächer vor Mail-Fluten (zusätzlich 3 je Konto und Stunde)
const passwordResetLimiter = limiter('reset', 15 * 60 * 1000, 10, 10);
// Registrierung (#198): immer je IP (auch mit Token), Stunden- und Tagesgrenze, per .env einstellbar (bei jeder
// Anfrage gelesen). Die Client-IP setzt das PHP-Frontend per X-Forwarded-For (nur von lokalen/privaten Adressen
// übernommen, app.js „trust proxy“); hinter Cloudflare braucht nginx dafür real_ip (docs/installation.md).
// Die Zähler liegen in der Datenbank (#126), ebenso die Grenzen für Mails (services/registration.js).
const zahl = (wert, standard) => {
  const n = Number.parseInt(String(wert ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : standard;
};
const ipLimiter = (name, windowMs, limit) => rateLimit({
  windowMs,
  limit,
  keyGenerator: (req) => 'ip:' + ipKeyGenerator(req.ip || ''),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store(name),
  passOnStoreError: true,
  handler: tooMany
});
const registerLimiter = [
  ipLimiter('register-h', 60 * 60 * 1000, () => zahl(process.env.REGISTER_LIMIT_PER_HOUR, 10)),
  ipLimiter('register-d', 24 * 60 * 60 * 1000, () => zahl(process.env.REGISTER_LIMIT_PER_DAY, 30))
];
// Signierte Bilder (#103): ohne Anmeldung, zählen je IP; großzügig, eine Seite lädt mehrere Bilder
const fileLimiter = limiter('files', 60 * 1000, 2000, 2000);

// Globale Obergrenze für die gesamte API (#126): Schutz vor Überlast, zusätzlich zu den Grenzen je Konto und IP.
// Bewusst im Speicher des Prozesses (ein gemeinsamer Zähler in der Datenbank wäre bei jeder Anfrage derselbe
// Datensatz); bei mehreren Instanzen gilt die Grenze je Instanz. RATE_LIMIT_GLOBAL_PER_MINUTE, Standard 3000.
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => zahl(process.env.RATE_LIMIT_GLOBAL_PER_MINUTE, 3000),
  keyGenerator: () => 'global',
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  handler: (req, res) => res.status(503).json({ error: 'server_busy', message: 'Biazu ist gerade überlastet. Versuche es in einer Minute noch einmal.' })
});

module.exports = { verifiedAccount, apiLimiter, chargingStationsLimiter, fileLimiter, globalLimiter, importLimiter, limitKey, limiter, passwordResetLimiter, registerLimiter, stationsLimiter, uploadLimiter };
