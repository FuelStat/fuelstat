// Produktname in Mails, Push, Passkeys, 2FA und /health (#207). Eigene Datei ohne Nebenwirkungen, damit Dienste ihn
// laden können, ohne dass config.js beim Start DATABASE_URL und JWT_SECRET verlangt. Abweichend: APP_NAME in infra/.env.
const APP_NAME = String(process.env.APP_NAME || '').trim().slice(0, 60) || 'Biazu';

/** Für HTML-Teile von Mails */
const APP_NAME_HTML = APP_NAME.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

module.exports = { APP_NAME, APP_NAME_HTML };
