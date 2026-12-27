// Konflikte erkennen, wenn zwei Geräte denselben Datensatz ändern (#266).
// PATCH auf Fahrzeuge, Tank- und Ladevorgänge, Ausgaben und Fahrten nimmt optional "expectedUpdatedAt" an: den Wert
// von updated_at, den das Gerät zuletzt gelesen hat. Weicht der gespeicherte Wert ab, antwortet die API mit
// 409 conflict und dem aktuellen updated_at; gespeichert wird nichts. Ohne die Angabe gilt wie bisher: wer zuletzt
// speichert, gewinnt. Verglichen wird auf Millisekunden, so genau wie updated_at in den Antworten steht.

const CONFLICT_MESSAGE = 'Das wurde inzwischen an anderer Stelle geändert. Bitte neu laden und dann noch einmal ändern.';

/** { value: Date | null } oder { error } für die Antwort 400 */
function parseExpectedUpdatedAt(body) {
  const raw = body?.expectedUpdatedAt;
  if (raw === undefined || raw === null || raw === '') return { value: null };
  if (typeof raw !== 'string') return { error: 'invalid_expectedUpdatedAt' };
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { error: 'invalid_expectedUpdatedAt' };
  return { value: d };
}

/** true, wenn nichts erwartet wird oder der gespeicherte Stand dem erwarteten entspricht */
function isUnchanged(current, expected) {
  if (!expected) return true;
  if (!current) return false;
  return new Date(current).getTime() === expected.getTime();
}

function conflict(res, current) {
  return res.status(409).json({
    error: 'conflict',
    message: CONFLICT_MESSAGE,
    updated_at: current ? new Date(current).toISOString() : null
  });
}

/**
 * Bedingung für das UPDATE, damit auch zwei gleichzeitige Anfragen erkannt werden. $n ist der erwartete Zeitpunkt
 * oder null (dann ohne Prüfung).
 */
function guardSql(n, column = 'updated_at') {
  return `($${n}::timestamptz IS NULL OR date_trunc('milliseconds', ${column}) = $${n}::timestamptz)`;
}

module.exports = { CONFLICT_MESSAGE, parseExpectedUpdatedAt, isUnchanged, conflict, guardSql };
