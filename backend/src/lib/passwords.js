// Passwortregeln (#199) für Registrierung, Passwort ändern und Passwort zurücksetzen.
// Mindestens 8 Zeichen, ohne Leerzeichen am Anfang und Ende gezählt (sonst ginge ein Passwort aus acht Leerzeichen
// durch); gespeichert wird das Passwort unverändert. Höchstens 72 Byte (UTF-8): bcrypt wertet nur die ersten 72 Byte aus und würde längere
// Passwörter stillschweigend kürzen. Wir lehnen sie deshalb ab, statt einen Teil zu ignorieren.
const MIN_PASSWORD_CHARS = 8;
const MAX_PASSWORD_BYTES = 72;

const MESSAGES = {
  password_too_short: `Das Passwort muss mindestens ${MIN_PASSWORD_CHARS} Zeichen lang sein. Leerzeichen am Anfang und Ende zählen nicht mit.`,
  password_too_long: `Das Passwort ist zu lang. Erlaubt sind höchstens ${MAX_PASSWORD_BYTES} Byte, das sind ${MAX_PASSWORD_BYTES} Zeichen ohne Umlaute und Sonderzeichen.`
};

/** null = in Ordnung, sonst { error, message, min?, max? } für die Antwort (400) */
function passwordProblem(password) {
  const pw = String(password ?? '');
  if (pw.trim().length < MIN_PASSWORD_CHARS) return { error: 'password_too_short', message: MESSAGES.password_too_short, min: MIN_PASSWORD_CHARS };
  if (Buffer.byteLength(pw, 'utf8') > MAX_PASSWORD_BYTES) return { error: 'password_too_long', message: MESSAGES.password_too_long, max: MAX_PASSWORD_BYTES };
  return null;
}

module.exports = { MAX_PASSWORD_BYTES, MIN_PASSWORD_CHARS, passwordProblem };
