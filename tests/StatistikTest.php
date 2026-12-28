<?php
// Besucherzählung (GoatCounter): nur mit gültiger Einstellung, Skript mit Nonce, Pfad ohne Abfrageteil
require __DIR__ . '/../includes/statistik.php';

putenv('BIAZU_GOATCOUNTER');
putenv('FUELSTAT_GOATCOUNTER');
assert(statistikZaehlUrl() === null);
assert(statistikSkript() === '');

putenv('FUELSTAT_GOATCOUNTER=https://statistik.example.de/count');
assert(statistikZaehlUrl() === 'https://statistik.example.de/count');
$s = statistikSkript();
assert(str_contains($s, 'data-goatcounter="https://statistik.example.de/count"'));
assert(str_contains($s, 'src="https://statistik.example.de/count.js"'));
assert(substr_count($s, 'nonce="' . cspNonce() . '"') === 2);
assert(str_contains($s, 'location.host + location.pathname'));
assert(!str_contains($s, 'location.search'));

// Neuer Name hat Vorrang; ungültige Werte zählen nicht (kein https, falscher Pfad, eingeschleuster Text)
putenv('BIAZU_GOATCOUNTER=https://zaehler.example.de/count/');
assert(statistikZaehlUrl() === 'https://zaehler.example.de/count');
foreach (['http://x.de/count', 'https://x.de/zaehlen', 'https://x.de/count"><script>', 'javascript:alert(1)//count'] as $falsch) {
    putenv('BIAZU_GOATCOUNTER=' . $falsch);
    assert(statistikZaehlUrl() === null, $falsch);
}
echo "All tests passed\n";
