// Kleine HTTP-Hilfen: einheitliche 500-Antwort, Eingaben in Zahl/Text wandeln, UUID-Prüfung.
// Aus backend/src/server.js ausgelagert (#110), Inhalt unverändert.

// Interne Fehler nur ins Log schreiben, nicht an den Client (verrät sonst Tabellen/Spalten)
function serverError(res, e) {
  // Ungültige UUID in der URL (z. B. /fillups/xyz): wie ein unbekannter Eintrag behandeln, kein Serverfehler
  if (e && e.code === '22P02') return res.status(404).json({ error: 'not_found' });
  // Vom Gerät vergebene ID (#119) gibt es schon, aber nicht als Wiederholung derselben Anfrage (anderes Konto,
  // anderer Inhalt oder nach Ablauf des Idempotency-Speichers)
  if (e && e.code === '23505' && /_pkey$/.test(String(e.constraint || ''))) {
    return res.status(409).json({ error: 'duplicate_id', message: 'Diese ID ist schon vergeben.' });
  }
  console.error('[server_error]', e);
  return res.status(500).json({ error: 'server_error' });
}

// Optionale Zahl aus dem Request: undefined bleibt undefined, null/'' wird null
function optionalNumber(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return Number(value);
}

// Optionaler Text aus dem Request: undefined bleibt undefined, null/leer wird null
function optionalText(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return String(value).trim() || null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Vom Gerät erzeugte ID beim Anlegen (#119, Offline-Sync): fehlt sie, vergibt die Datenbank eine.
 * @returns {{ id: string | null } | { error: 'invalid_id' }}
 */
function clientId(body) {
  const v = body?.id;
  if (v === undefined || v === null) return { id: null };
  return typeof v === 'string' && UUID_RE.test(v) ? { id: v.toLowerCase() } : { error: 'invalid_id' };
}

module.exports = { UUID_RE, clientId, optionalNumber, optionalText, serverError };
