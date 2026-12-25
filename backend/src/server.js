// Startpunkt der Biazu-API (#110): Anwendung laden, Port öffnen, Hintergrundaufgaben starten.
// Aufbau: app.js (Middleware, Routen) · routes/ (Endpunkte je Fachbereich) · middleware/ (Anmeldung, Limits,
// Uploads) · services/ (Fachlogik) · lib/ (kleine Hilfen) · config.js · db.js – siehe docs/backend.md.
const { app } = require('./app');
const { pool } = require('./db');
const { PORT } = require('./config');
const notifier = require('./services/notifier');
const registration = require('./services/registration');
const metrics = require('./services/metrics');

// Direkt gestartet (node src/server.js, nodemon, Docker): Port öffnen und Hintergrundaufgaben starten.
// Von den Tests importiert (backend/test): nur die App exportieren, die Tests starten sie selbst.
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Backend V2 läuft auf Port ${PORT}`);
    notifier.startNotifier(pool);
    // Offene Registrierungen und unbestätigte Konten aufräumen (#141)
    registration.startCleanup(pool);
    // Statistik jede Minute in die Datenbank schreiben (#126)
    metrics.start(pool);
  });
  // Beim Beenden (Docker stop, Ausrollen) den letzten Stand der Statistik noch schreiben
  process.once('SIGTERM', async () => {
    await metrics.flush(pool).catch(() => {});
    process.exit(0);
  });
}

module.exports = { app, pool };
