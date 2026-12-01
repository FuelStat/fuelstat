<?php
// Umbenennung in Biazu (#207): Der Produktname kommt aus includes/marke.php (APP_NAME), sichtbar steht nirgends mehr
// „Fuelstat“. Erlaubt bleiben Bezeichner im Code (Klassen, Funktionen, Umgebungsvariablen, Dateinamen), das
// Adress-Schema der iOS-App (fuelstat://), Links auf das GitHub-Repository, die alten Cookie- und Speicher-Namen in der
// Übernahme und der alte Name in UMBENENNUNG_ALTER_NAME für den Hinweis „Fuelstat heißt jetzt Biazu“. Kommentare zählen
// nicht. Dazu: Übernahme des Anmelde-Cookies und wer den Hinweis bekommt.

// Altes Anmelde-Cookie vor dem Laden: api_config.php übernimmt es beim Einbinden
$token = implode('.', [
    rtrim(strtr(base64_encode('{"alg":"HS256"}'), '+/', '-_'), '='),
    rtrim(strtr(base64_encode(json_encode(['sub' => 'u1', 'exp' => time() + 3600])), '+/', '-_'), '='),
    'signatur',
]);
$_COOKIE['fuelstat_auth'] = $token;
require_once __DIR__ . '/../includes/api_helpers.php';

assert(($_COOKIE[AUTH_COOKIE] ?? null) === $token, 'altes Cookie fuelstat_auth nicht als biazu_auth übernommen');
assert(!isset($_COOKIE[AUTH_COOKIE_ALT]), 'altes Cookie fuelstat_auth bleibt stehen');
assert(AUTH_COOKIE === 'biazu_auth' && AUTH_COOKIE_ALT === 'fuelstat_auth');
// Neues Cookie gewinnt, abgelaufenes altes wird nicht übernommen
$_COOKIE = ['biazu_auth' => 'neu', 'fuelstat_auth' => $token];
migriereAuthCookie();
assert($_COOKIE === ['biazu_auth' => 'neu']);
$abgelaufen = preg_replace('/^([^.]+)\.[^.]+/', '$1.' . rtrim(strtr(base64_encode(json_encode(['exp' => time() - 10])), '+/', '-_'), '='), $token);
$_COOKIE = ['fuelstat_auth' => $abgelaufen];
migriereAuthCookie();
assert($_COOKIE === []);

// Name
if (getenv('APP_NAME') === false) {
    assert(APP_NAME === 'Biazu' && appName() === 'Biazu');
}
assert(UMBENENNUNG_ALTER_NAME === 'Fuelstat');

// Hinweis für Bestandskonten: angelegt vor dem 1. 12. 2026, 0 Uhr in Berlin
assert(umbenennungHinweisFuer(null) === false, 'nicht angemeldet: kein Hinweis');
assert(umbenennungHinweisFuer(['created_at' => '2025-03-01T10:00:00.000Z']) === true);
assert(umbenennungHinweisFuer(['created_at' => '2026-11-30T22:59:59.000Z']) === true, '23:59 Uhr in Berlin');
assert(umbenennungHinweisFuer(['created_at' => '2026-11-30T23:00:00.000Z']) === false, '0 Uhr in Berlin');
assert(umbenennungHinweisFuer(['created_at' => '2026-12-05T08:00:00.000Z']) === false);
assert(umbenennungHinweisFuer(['id' => 'u1']) === true, 'ohne Anlagedatum im Zweifel zeigen');
assert(umbenennungHinweisFuer(['created_at' => 'kein Datum']) === true);

// Kein sichtbares „Fuelstat“ mehr in Oberfläche, Skripten und statischen Dateien
$wurzel = dirname(__DIR__);
$dateien = array_merge(
    [$wurzel . '/index.php', $wurzel . '/manifest.json', $wurzel . '/service-worker.js', $wurzel . '/fehler.html'],
    glob($wurzel . '/js/*.js'),
    [$wurzel . '/css/style.css'],
    ...array_map(fn($ordner) => glob($wurzel . '/' . $ordner . '/*.php'), ['pages', 'includes', 'tabs', 'api'])
);
$erlaubt = [
    '~\bFuelstat[A-Z]\w*~',             // Klassen: FuelstatApi, FuelstatApiException …
    '~\bfuelstat[A-Z]\w*~',             // Funktionen und JS-Namen: fuelstatVersion, fuelstatEinwilligung …
    '~\bFUELSTAT_\w+~',                 // Konstanten und Umgebungsvariablen
    '~fuelstat_api\.php~',
    '~fuelstat://~',                    // Adress-Schema der iOS-App, wird dort erst später umbenannt
    '~fuelstat\.conf~',
    '~github\.com/FuelStat/fuelstat~',
    "~'fuelstat_auth'~",                // altes Anmelde-Cookie (Übernahme in api_config.php)
    "~'fuelstat_fahrzeug'~",            // früheres Fahrzeug-Cookie, wird nur gelöscht
    "~'fuelstat-' \+ name~",            // Übernahme der alten Schlüssel im lokalen Speicher (header.php)
    "~UMBENENNUNG_ALTER_NAME = 'Fuelstat'~",
];
$ohneKommentar = function (string $zeile): string {
    if (preg_match('~^\s*(//|\*|/\*|#|--|<!--)~', $zeile)) {
        return '';
    }
    $zeile = preg_replace('~<!--.*?-->|/\*.*?\*/~', '', $zeile);
    return preg_replace('~(^|\s)//\s.*$~', '', $zeile);
};
$funde = [];
foreach ($dateien as $datei) {
    $relativ = ltrim(substr($datei, strlen($wurzel)), '/');
    foreach (file($datei) as $nr => $zeile) {
        $code = preg_replace($erlaubt, '', $ohneKommentar($zeile));
        if (preg_match('~fuelstat~i', $code)) {
            $funde[] = $relativ . ':' . ($nr + 1) . ': ' . trim($zeile);
        }
    }
}
assert($funde === [], "Sichtbarer alter Name gefunden (APP_NAME bzw. appNameHtml() verwenden):\n" . implode("\n", $funde));

// Der Hinweis selbst: Überschrift aus altem und neuem Namen, Knopf „Verstanden“, Schlüssel im Speicher
$hinweis = file_get_contents($wurzel . '/includes/umbenennung_hinweis.php');
assert(str_contains($hinweis, 'UMBENENNUNG_ALTER_NAME) ?> heißt jetzt <?= $umbenennungName ?>'));
assert(str_contains($hinweis, '>Verstanden</button>') && str_contains($hinweis, 'aria-labelledby="umbenennungTitel"'));
assert(str_contains(file_get_contents($wurzel . '/js/umbenennung.js'), "'biazu_umbenennung_gesehen'"));
assert(str_contains(file_get_contents($wurzel . '/includes/footer.php'), "include __DIR__ . '/umbenennung_hinweis.php'"));
// manifest.json: neuer Name und Symbole aus images/marke/, die es gibt
$manifest = json_decode(file_get_contents($wurzel . '/manifest.json'), true);
assert($manifest['name'] === 'Biazu' && $manifest['short_name'] === 'Biazu');
foreach ($manifest['icons'] as $icon) {
    assert(str_starts_with($icon['src'], 'images/marke/') && is_file($wurzel . '/' . $icon['src']), $icon['src']);
}

echo "All tests passed\n";
