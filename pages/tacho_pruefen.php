<?php
// Tachostand prüfen, ohne zu speichern: fragt GET /vehicles/:id/odometer-check (dieselben Regeln wie beim Speichern)
// und gibt die Warnungen als JSON zurück. Aufgerufen von includes/tacho_pruefung.php, während jemand das Formular ausfüllt.
include '../includes/session.php';
require_once __DIR__ . '/../includes/api_helpers.php';

header('Content-Type: application/json; charset=utf-8');
if (!isApiAuthenticated()) {
    http_response_code(401);
    echo json_encode(['warnings' => []]);
    exit;
}

$fahrzeugId = (string)($_GET['fahrzeug_id'] ?? '');
$km = (string)($_GET['km'] ?? '');
$datum = (string)($_GET['datum'] ?? '');
$ausnahme = (string)($_GET['ausnahme'] ?? '');
if ($fahrzeugId === '' || !ctype_digit($km) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $datum)) {
    echo json_encode(['warnings' => []]);
    exit;
}

try {
    $antwort = getApiClient()->checkOdometer($fahrzeugId, (int)$km, $datum, $ausnahme !== '' ? $ausnahme : null);
    echo json_encode(['warnings' => $antwort['warnings'] ?? []], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    // Prüfung nicht möglich (z. B. API nicht erreichbar): keine Warnung, Speichern bleibt möglich
    http_response_code(502);
    echo json_encode(['warnings' => []]);
}
