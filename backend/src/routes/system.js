// Routen: /db-ping, /health, /whoami
// Aus backend/src/server.js ausgelagert (#110), Inhalt unverändert.
const express = require('express');
const { UNVERIFIED_LIMITS } = require('../middleware/verified');
const sharing = require('../services/sharing');
const plans = require('../services/plans');
const { API_VERSION, APP_NAME, isBetaPhase, termsVersion } = require('../config');
const { pool } = require('../db');
const { serverError } = require('../lib/http');
const { auth, isAdmin, requireAdmin } = require('../middleware/auth');
const metrics = require('../services/metrics');
const { appVersionsForHealth } = require('../lib/appVersions');
const passkeys = require('../services/passkeys');

const router = express.Router();
router.checkDatabase = checkDatabase;

// Datenbank für den Healthcheck (#236): SELECT 1 mit kurzer Frist, damit /health bei einer langsamen Datenbank nicht hängt
const DB_CHECK_TIMEOUT_MS = 2000;
async function checkDatabase(db = pool, timeoutMs = DB_CHECK_TIMEOUT_MS) {
  const start = Date.now();
  let timer;
  try {
    await Promise.race([
      db.query('SELECT 1'),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); })
    ]);
    return { status: 'ok', latency_ms: Date.now() - start };
  } catch (e) {
    // Details nur ins Log, nie in die Antwort (Host, Benutzer, Passwortfehler)
    console.error('[health] Datenbank nicht erreichbar:', e.code || e.message);
    return { status: 'error' };
  } finally {
    clearTimeout(timer);
  }
}

// Healthcheck: 200 nur, wenn auch die Datenbank antwortet, sonst 503 (Docker-Healthcheck, ausrollen.sh und externe
// Überwachung prüfen nur den Statuscode)
router.get('/health', async (req, res) => {
  const database = await checkDatabase();
  const gesund = database.status === 'ok';
  res.status(gesund ? 200 : 503).json({
    status: gesund ? 'healthy' : 'unhealthy',
    database,
    timestamp: new Date().toISOString(),
    service: 'biazu-api',
    // Produktname für Anzeigen in Web und Apps (#207), z. B. bei selbst gehosteten Servern
    name: APP_NAME,
    version: API_VERSION,
    registration_enabled: process.env.REGISTRATION_ENABLED !== 'false',
    beta_phase: isBetaPhase(),
    // Gültige Fassung der Nutzungsbedingungen (#135); null = keine Zustimmung nötig
    terms_version: termsVersion(),
    // Mindest- und empfohlene App-Version je Plattform (#118); null = keine Vorgabe
    apps: appVersionsForHealth(),
    // Anmelden mit Passkey möglich (#2): WebAuthn braucht eine HTTPS-Adresse (APP_URL bzw. WEBAUTHN_*)
    passkeys_enabled: Boolean(passkeys.config())
  });
});

// Whoami - zeigt aktuell angemeldeten User
router.get('/whoami', auth, async (req, res) => {
  try {
    // Zusätzlich User-Daten aus DB holen für vollständige Info
    const r = await pool.query(
      `SELECT id, email, username, mfa_enabled, profile_image_url, beta_tester, plan, plan_until, created_at, updated_at,
              (email_verified_at IS NOT NULL) AS email_verified, pending_email, terms_version, terms_accepted_at
       FROM users WHERE id = $1`,
      [req.user.sub]
    );

    if (r.rowCount === 0) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    res.json({
      id: r.rows[0].id,
      email: r.rows[0].email,
      username: r.rows[0].username,
      mfa_enabled: r.rows[0].mfa_enabled,
      profile_image_url: r.rows[0].profile_image_url,
      beta_tester: r.rows[0].beta_tester,
      email_verified: r.rows[0].email_verified,
      pending_email: r.rows[0].pending_email,
      // Grenzen ohne bestätigte Adresse (#135); null, wenn bestätigt
      unverified_limits: r.rows[0].email_verified ? null : UNVERIFIED_LIMITS,
      // Offene Einladungen zu geteilten Fahrzeugen (#53), für einen Hinweis in den Clients
      pending_invitations: (await sharing.invitationsFor(pool, req.user.sub)).length,
      // Nutzungsbedingungen (#135): required = der gültigen Fassung noch nicht zugestimmt (Clients fragen dann nach)
      terms: {
        version: termsVersion(),
        accepted_version: r.rows[0].terms_version,
        accepted_at: r.rows[0].terms_accepted_at,
        required: termsVersion() !== null && r.rows[0].terms_version !== termsVersion()
      },
      created_at: r.rows[0].created_at,
      updated_at: r.rows[0].updated_at,
      is_admin: isAdmin(req),
      // Tarif und Rechte (plan, planUntil, effectivePlan, limitsEnabled, features)
      ...plans.planInfo(r.rows[0]),
      token: {
        jti: req.user.jti || null,
        iat: req.user.iat ? new Date(req.user.iat * 1000).toISOString() : null,
        exp: req.user.exp ? new Date(req.user.exp * 1000).toISOString() : null
      }
    });
  } catch (e) {
    serverError(res, e);
  }
});

// DB Ping
router.get('/db-ping', async (req, res) => {
  try {
    const r = await pool.query('SELECT 1 AS ok');
    res.json({ ok: true, result: r.rows[0] });
  } catch (e) {
    console.error('[db-ping]', e);
    res.status(500).json({ ok: false });
  }
});

// Statistik der API und der externen Dienste (#126), nur für Admins
router.get('/admin/metrics', auth, requireAdmin, async (req, res) => {
  try {
    res.json(await metrics.report(pool));
  } catch (e) {
    serverError(res, e);
  }
});

module.exports = router;
