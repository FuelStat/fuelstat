<?php
// Zeitzone der Web-App (Europe/Berlin), unabhängig von der php.ini
date_default_timezone_set('UTC');
require __DIR__ . '/../includes/zeitzone.php';
assert(date_default_timezone_get() === 'Europe/Berlin');
// Fahrt um 12:00 im Winter: 12:00 deutscher Zeit = 11:00 UTC (pages/fahrt.php)
assert(date('c', strtotime('2026-12-25 12:00')) === '2026-12-25T12:00:00+01:00');
// Sommerzeit
assert(gmdate('H:i', strtotime('2026-07-01 12:00')) === '10:00');
// Zeitpunkt aus der API (UTC) wird deutsch angezeigt
assert(date('H:i', strtotime('2026-12-25T21:09:00.000Z')) === '22:09');
// Session und API-Helfer laden die Zeitzone als Erstes
foreach (['session.php', 'api_helpers.php'] as $f) {
    $kopf = implode("\n", array_slice(file(__DIR__ . '/../includes/' . $f), 0, 4));
    assert(str_contains($kopf, "zeitzone.php"), "$f lädt zeitzone.php nicht am Anfang");
}
echo "All tests passed\n";
