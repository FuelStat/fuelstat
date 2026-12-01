// E-Mail-Adresse bestätigen (#135).
// Neue Konten bekommen eine Mail mit einem Link, der 24 Stunden und nur einmal gilt. In der Datenbank liegt nur der
// SHA-256-Hash des Tokens. Bis zur Bestätigung sind die Funktionen begrenzt (middleware/verified.js).
// Eine neue Adresse (PATCH /auth/users/:id mit email) gilt erst nach Bestätigung; bis dahin bleibt die alte.
//
// Abschaltbar mit EMAIL_VERIFICATION=false. Ohne Standard-Mailserver (services/mail.js) lässt sich keine Mail
// verschicken: Dann gelten neue Konten sofort als bestätigt, damit niemand ausgesperrt wird.
const crypto = require('crypto');
const { sendUserMail, loadDefaultSmtp, withDefaultSmtp } = require('./mail');
const { APP_NAME, APP_NAME_HTML } = require('../lib/appName');

const TOKEN_HOURS = 24;
const RESEND_SECONDS = 60;
const MAX_MAILS_PER_DAY = 5;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function enabled() {
  return String(process.env.EMAIL_VERIFICATION || '').toLowerCase() !== 'false';
}

/** Muss ein neues Konto seine Adresse bestätigen? Nur wenn eingeschaltet und ein Mailserver da ist. */
async function required(pool) {
  return enabled() && Boolean(await loadDefaultSmtp(pool));
}

// app: Anlass kam aus einer App (#175): der https-Link bekommt quelle=app (Knopf „Zurück zur App“)
// hours: Gültigkeit des Links; deleteOn: Erinnerung vor dem Löschen eines unbestätigten Kontos (#141)
function verificationMail(email, token, { change = false, appUrl = process.env.APP_URL, app = false, hours = TOKEN_HOURS, deleteOn = null } = {}) {
  const base = appUrl ? String(appUrl).replace(/\/+$/, '') : null;
  const link = base ? `${base}/pages/email_bestaetigen.php?token=${encodeURIComponent(token)}${app ? '&quelle=app' : ''}` : null;
  const loeschDatum = deleteOn
    ? new Date(deleteOn).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' })
    : null;
  const subject = change ? `${APP_NAME}: neue E-Mail-Adresse bestätigen`
    : loeschDatum ? `${APP_NAME}: Konto bestätigen, sonst wird es gelöscht` : `${APP_NAME}: E-Mail-Adresse bestätigen`;
  const anlass = change
    ? `du möchtest die E-Mail-Adresse deines ${APP_NAME}-Kontos auf ${email} ändern.`
    : loeschDatum
      ? `deine E-Mail-Adresse ${email} ist noch nicht bestätigt. Ohne Bestätigung löschen wir dein ${APP_NAME}-Konto samt Fahrzeugen und Einträgen am ${loeschDatum}.`
      : `willkommen bei ${APP_NAME}! Bitte bestätige noch deine E-Mail-Adresse ${email}.`;
  const weg = link
    ? `Zum Bestätigen diesen Link öffnen (gültig ${hours} Stunden):\n${link}`
    : `Zum Bestätigen in ${APP_NAME} unter Profil → „E-Mail bestätigen“ diesen Code eingeben (gültig ${hours} Stunden):\n${token}`;
  const text = `Hallo,\n\n${anlass}\n\n${weg}\n\nWenn du das nicht warst, kannst du diese Mail ignorieren.\n\nDeine ${APP_NAME}-App`;
  const html = `<p>Hallo,</p><p>${esc(anlass)}</p>${link
    ? `<p><a href="${esc(link)}">E-Mail-Adresse bestätigen</a> (gültig ${hours} Stunden)</p>`
    : `<p>Zum Bestätigen in ${APP_NAME_HTML} unter Profil → „E-Mail bestätigen“ diesen Code eingeben (gültig ${hours} Stunden):</p><p><code>${esc(token)}</code></p>`
  }<p>Wenn du das nicht warst, kannst du diese Mail ignorieren.</p><p>Deine ${APP_NAME_HTML}-App</p>`;
  return { subject, text, html };
}

/**
 * Darf jetzt eine weitere Mail raus? null = ja, sonst Fehlerschlüssel:
 * 'too_soon' (letzte vor weniger als RESEND_SECONDS), 'too_many' (MAX_MAILS_PER_DAY in 24 Stunden erreicht).
 */
async function resendBlocked(pool, userId) {
  const r = await pool.query(
    `SELECT COUNT(*)::int AS anzahl, MAX(created_at) AS zuletzt
     FROM email_verifications WHERE user_id = $1 AND created_at > now() - interval '24 hours'`,
    [userId]
  );
  const { anzahl, zuletzt } = r.rows[0];
  if (zuletzt && Date.now() - new Date(zuletzt).getTime() < RESEND_SECONDS * 1000) return 'too_soon';
  if (anzahl >= MAX_MAILS_PER_DAY) return 'too_many';
  return null;
}

/**
 * Token anlegen und die Bestätigungsmail an `email` schicken (Standard-Mailserver).
 * Ältere, noch nicht benutzte Tokens des Kontos verfallen dabei.
 * @throws Error mit code 'mail_not_configured', wenn kein Standard-Mailserver eingerichtet ist
 */
async function sendVerification(pool, userId, email, { change = false, sender = sendUserMail, app = false, hours = TOKEN_HOURS, deleteOn = null } = {}) {
  const defaults = await loadDefaultSmtp(pool);
  if (!defaults) {
    const e = new Error('mail_not_configured');
    e.code = 'mail_not_configured';
    throw e;
  }
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query('UPDATE email_verifications SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
  await pool.query(
    `INSERT INTO email_verifications (user_id, email, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [userId, email, hashToken(token), hours]
  );
  // Empfänger ist immer die zu bestätigende Adresse (withDefaultSmtp setzt to_address = account_email)
  const settings = withDefaultSmtp({ user_id: userId, account_email: email }, defaults);
  await sender(settings, verificationMail(email, token, { change, app, hours, deleteOn }));
  return token;
}

/**
 * Token einlösen. Bestätigt die Konto-Adresse bzw. übernimmt die neue Adresse.
 * @returns {{ userId, email }} oder { error: 'invalid_token' | 'token_expired' | 'email_already_exists' }
 */
async function verify(pool, token) {
  const t = String(token || '').trim();
  if (!t || t.length > 200) return { error: 'invalid_token' };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `SELECT v.id, v.user_id, v.email, v.expires_at, v.used_at, u.email AS account_email, u.pending_email
       FROM email_verifications v JOIN users u ON u.id = v.user_id
       WHERE v.token_hash = $1 FOR UPDATE OF v`,
      [hashToken(t)]
    );
    const row = r.rows[0];
    if (!row || row.used_at) {
      await client.query('ROLLBACK');
      return { error: 'invalid_token' };
    }
    if (new Date(row.expires_at) <= new Date()) {
      await client.query('ROLLBACK');
      return { error: 'token_expired' };
    }
    await client.query('UPDATE email_verifications SET used_at = now() WHERE id = $1', [row.id]);
    if (row.pending_email && row.email === row.pending_email) {
      await client.query(
        `UPDATE users SET email = pending_email, pending_email = NULL, email_verified_at = now(), updated_at = now()
         WHERE id = $1`,
        [row.user_id]
      );
    } else if (row.email === row.account_email) {
      await client.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [row.user_id]);
    } else {
      // Adresse wurde inzwischen erneut geändert: dieses Token passt zu keiner Adresse mehr
      await client.query('ROLLBACK');
      return { error: 'invalid_token' };
    }
    await client.query('COMMIT');
    return { userId: row.user_id, email: row.email };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') return { error: 'email_already_exists' };
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  TOKEN_HOURS, RESEND_SECONDS, MAX_MAILS_PER_DAY,
  enabled, required, verificationMail, resendBlocked, sendVerification, verify, hashToken
};
