<?php
// Druckansicht / PDF-Bericht für ein Fahrzeug (über den Browser als PDF speichern)
include '../includes/session.php';
require_once __DIR__ . '/../includes/api_helpers.php';
require_once __DIR__ . '/../includes/functions.php';

if (!isApiAuthenticated()) {
    header('Location: login.php');
    exit;
}
$fahrzeug_id = trim($_GET['id'] ?? '');
$jahr = isset($_GET['jahr']) && $_GET['jahr'] !== '' ? (int)$_GET['jahr'] : null;

$api = getApiClient();
try {
    $fahrzeug = $api->getVehicle($fahrzeug_id);
} catch (Throwable $e) {
    http_response_code(404);
    exit('Fahrzeug nicht gefunden.');
}
$einheit = einheitKurz(getEinheitFuerKraftstoff($fahrzeug['fuel_type'] ?? null));
$fuelType = (string)($fahrzeug['fuel_type'] ?? 'other');
$begriffe = verbrauchsBegriffe($fuelType);
$daten = getStatistikDatenFromApi($api, $fahrzeug_id, $jahr);
$jahresdaten = $jahr === null ? $daten['jahresdaten'] : array_intersect_key($daten['jahresdaten'], [$jahr => true]);
$kategorien = $daten['detailAusgabenDaten'];
uasort($kategorien, fn($a, $b) => $b['summe'] <=> $a['summe']);
$gesamt = array_sum(array_column($kategorien, 'summe'));

$eintraege = [];
foreach (getMergedEintraegeFromApi($api, $fahrzeug_id)['eintraege'] as $monatsEintraege) {
    foreach ($monatsEintraege as $e) {
        if ($jahr === null || (int)substr($e['datum'], 0, 4) === $jahr) {
            $eintraege[] = $e;
        }
    }
}
usort($eintraege, fn($a, $b) => strcmp($a['datum'], $b['datum']));
// Jahresübersicht je Einheit (Plug-in-Hybrid: eine Tabelle für Kraftstoff, eine für Strom)
$tabellen = [];
foreach ($daten['einheiten'] ?: [getEinheitFuerKraftstoff($fuelType) => ['jahresdaten' => $daten['jahresdaten']]] as $u => $ud) {
    $tabellen[$u] = [
        'kurz' => einheitKurz($u),
        'begriffe' => begriffeFuerEinheit($fuelType, $u),
        'faktor' => $ud['api']['co2']['factor'] ?? null,
        'jahre' => $jahr === null ? $ud['jahresdaten'] : array_intersect_key($ud['jahresdaten'], [$jahr => true]),
    ];
}
$details = array_filter([
    trim(($fahrzeug['brand'] ?? '') . ' ' . ($fahrzeug['model'] ?? '')),
    !empty($fahrzeug['year']) ? 'Baujahr ' . (int)$fahrzeug['year'] : '',
    (getKraftstoffOptionen()[$fahrzeug['fuel_type'] ?? ''] ?? ''),
]);
$f2 = fn($v) => number_format((float)$v, 2, ',', '.');

// Kopf (#49): Kennzahlen aus der API (Verbrauch je Energieart, CO₂), Gesamtsumme der Kosten im Zeitraum
$kacheln = [['Kosten im Zeitraum', $f2($gesamt) . ' <small>€</small>', count($eintraege) . ' Einträge']];
foreach ($tabellen as $u => $t) {
    $ud = $daten['einheiten'][$u]['api'] ?? [];
    if ($jahr !== null) {
        $jd = $t['jahre'][$jahr] ?? null;
        $wert = $jd && $jd['verbrauch_l100km'] > 0 ? $jd['verbrauch_l100km'] : null;
    } else {
        $wert = isset($ud['avg']) ? (float)$ud['avg'] : null;
    }
    $kacheln[] = ['Ø ' . (count($tabellen) > 1 ? $t['begriffe']['energie'] : 'Verbrauch'), $wert !== null ? $f2($wert) . ' <small>' . $t['kurz'] . '/100 km</small>' : leerWert(), ''];
}
$co2 = $jahr === null
    ? ($daten['verbrauch']['co2']['totalKg'] ?? null)
    : array_sum(array_map(fn($t) => (float)($t['jahre'][$jahr]['co2_kg'] ?? 0), $tabellen));
if ($co2) {
    $kacheln[] = ['CO₂', number_format((float)$co2, 0, ',', '.') . ' <small>kg</small>', ''];
}
// Diagramm: Kosten je Monat (aus der API), ab zwei Monaten
$monate = $daten['kostenProMonat'];
if ($jahr !== null) {
    $monate = array_filter($monate, fn($m) => str_starts_with((string)$m, $jahr . '-'), ARRAY_FILTER_USE_KEY);
}
$monatsNamen = ['01' => 'Jan', '02' => 'Feb', '03' => 'Mär', '04' => 'Apr', '05' => 'Mai', '06' => 'Jun', '07' => 'Jul', '08' => 'Aug', '09' => 'Sep', '10' => 'Okt', '11' => 'Nov', '12' => 'Dez'];
$monatsLabels = array_map(fn($m) => ($monatsNamen[substr($m, 5, 2)] ?? $m) . ' ' . substr($m, 2, 2), array_keys($monate));
?>
<!doctype html>
<html lang="de">
<head>
    <meta charset="utf-8">
    <title><?= appNameHtml() ?>-Bericht <?= htmlspecialchars($fahrzeug['name'] ?? '') ?><?= $jahr ? ' ' . $jahr : '' ?></title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link href="<?= htmlspecialchars(assetUrl('../', 'vendor/bootstrap/bootstrap.min.css')) ?>" rel="stylesheet">
    <link href="<?= htmlspecialchars(assetUrl('../', 'css/style.css')) ?>" rel="stylesheet">
</head>
<body class="bericht-seite">
    <div class="no-print mb-4 d-flex flex-wrap gap-2">
        <button class="btn btn-primary" data-print>Drucken / als PDF speichern</button>
        <a class="btn btn-outline-secondary" href="../<?= htmlspecialchars(fahrzeugSeite('eintraege', (string)($fahrzeug_id))) ?>">Zurück</a>
    </div>

    <header class="bericht-kopf mb-4">
        <img class="bericht-bild" src="<?= htmlspecialchars(fahrzeugBildUrl($fahrzeug, '../')) ?>" alt="">
        <div class="min-w-0">
            <p class="bericht-marke mb-1"><?= appNameHtml() ?> · Fahrzeugbericht</p>
            <h1 class="h3 mb-1"><?= htmlspecialchars($fahrzeug['name'] ?? 'Fahrzeug') ?></h1>
            <p class="text-body-secondary mb-0"><?= htmlspecialchars(implode(' · ', $details)) ?> · Zeitraum: <?= $jahr ?: 'gesamt' ?> · erstellt am <?= date('d.m.Y') ?></p>
        </div>
    </header>

    <div class="kennzahl-raster kennzahl-raster-4 mb-4">
        <?php foreach ($kacheln as [$titel, $wert, $zusatz]): ?>
        <div>
            <div class="kennzahl">
                <div><?= htmlspecialchars($titel) ?></div>
                <div class="kennzahl-wert"><?= $wert ?></div>
                <?php if ($zusatz !== ''): ?><div><?= htmlspecialchars($zusatz) ?></div><?php endif; ?>
            </div>
        </div>
        <?php endforeach; ?>
    </div>

    <?php if (count($monate) >= 2): ?>
    <h2 class="h5">Kosten je Monat</h2>
    <div class="bericht-diagramm mb-4"><canvas id="kostenDiagramm" role="img" aria-label="Kosten je Monat, Summe <?= $f2(array_sum($monate)) ?> €"></canvas></div>
    <?php endif; ?>

    <?php
    // Plug-in-Hybrid (#156): Energiekosten je 100 km über Kraftstoff und Strom zuerst, der Verbrauch folgt je Energieart
    $rateJahre = array_filter($daten['verbrauch']['costPer100kmPeriods']['years'] ?? [], fn($r) => $r['costPer100km'] !== null && ($jahr === null || (int)$r['period'] === $jahr));
    if (kostenKennzahlHtml($daten['verbrauch'] ?? []) !== null && $rateJahre): ?>
    <h2 class="h5">Energiekosten je 100 km</h2>
    <div class="table-responsive">
    <table class="table table-sm table-bordered mb-4">
        <thead><tr><th>Jahr</th><th>Energiekosten</th><th>Strecke</th><th>€/100 km</th></tr></thead>
        <tbody>
        <?php foreach ($rateJahre as $r): ?>
            <tr><td><?= htmlspecialchars($r['period']) ?></td><td><?= $f2($r['cost']) ?> €</td><td><?= number_format((float)$r['distanceKm'], 0, ',', '.') ?> km</td><td><?= $f2($r['costPer100km']) ?> €</td></tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <?php endif; ?>

    <?php foreach ($tabellen as $t): ?>
    <h2 class="h5">Jahresübersicht<?= count($tabellen) > 1 ? ' ' . $t['begriffe']['energie'] : '' ?></h2>
    <div class="table-responsive">
    <table class="table table-sm table-bordered mb-4">
        <thead><tr><th>Jahr</th><th><?= $t['begriffe']['vorgaenge'] ?></th><th><?= $t['begriffe']['menge'] ?> (<?= $t['kurz'] ?>)</th><th><?= $t['begriffe']['kosten'] ?></th><th>Ø <?= $t['kurz'] ?>/100km</th><?php if ($t['faktor'] !== null): ?><th>CO₂</th><?php endif; ?></tr></thead>
        <tbody>
        <?php foreach ($t['jahre'] as $y => $d): ?>
            <tr>
                <td><?= $y ?></td>
                <td><?= $d['anzahl_tankstops'] ?></td>
                <td><?= $f2($d['gekauft_menge']) ?></td>
                <td><?= $f2($d['gekauft_ausgaben']) ?> €</td>
                <td><?= $d['verbrauch_l100km'] > 0 ? $f2($d['verbrauch_l100km']) : leerWert() ?></td>
                <?php if ($t['faktor'] !== null): ?><td><?= number_format((float)($d['co2_kg'] ?? 0), 0, ',', '.') ?> kg</td><?php endif; ?>
            </tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <?php endforeach; ?>

    <?php
    // Serviceheft (#78): Wechsel je Bauteil mit Datum, Tachostand, Kosten und Anbieter; Lebensdauer und nächster Wechsel aus der API
    $serviceTeile = [];
    try {
        $serviceTeile = $api->getVehicleService($fahrzeug_id)['parts'] ?? [];
    } catch (Throwable $e) {
    }
    $wechsel = [];
    foreach ($serviceTeile as $st) {
        foreach ($st['history'] ?? [] as $h) {
            if ($jahr === null || (int)substr($h['date'], 0, 4) === $jahr) {
                $wechsel[] = $h + ['name' => $st['name']];
            }
        }
    }
    usort($wechsel, fn($a, $b) => strcmp($a['date'], $b['date']));
    if ($wechsel): ?>
    <h2 class="h5">Service je Bauteil</h2>
    <div class="table-responsive">
    <table class="table table-sm table-bordered mb-3">
        <thead><tr><th>Bauteil</th><th>Wechsel</th><th>Ø Lebensdauer</th><th>Nächster Wechsel</th></tr></thead>
        <tbody>
        <?php foreach ($serviceTeile as $st): $n = $st['next'] ?? null; $l = $st['lifetime'] ?? null; ?>
            <tr>
                <td><?= htmlspecialchars($st['name']) ?></td>
                <td><?= (int)$st['changes'] ?></td>
                <td><?= $l && $l['avgKm'] !== null ? number_format($l['avgKm'], 0, ',', '.') . ' km' : leerWert() ?><?= $l && $l['avgMonths'] !== null ? ' / ' . $f2($l['avgMonths']) . ' Monate' : '' ?></td>
                <td><?php if ($n): ?><?= $n['source'] === 'lifetime' ? 'ca. ' : '' ?><?= $n['due_date'] ? date('d.m.Y', strtotime($n['due_date'])) : '' ?><?= $n['due_date'] && $n['due_km'] !== null ? ' oder ' : '' ?><?= $n['due_km'] !== null ? 'bei ' . number_format($n['due_km'], 0, ',', '.') . ' km' : '' ?><?php else: ?><?= leerWert() ?><?php endif; ?></td>
            </tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <div class="table-responsive">
    <table class="table table-sm table-striped mb-4">
        <thead><tr><th>Datum</th><th>Bauteil</th><th>km</th><th>Kosten</th><th>Anbieter</th></tr></thead>
        <tbody>
        <?php foreach ($wechsel as $h): ?>
            <tr>
                <td><?= date('d.m.Y', strtotime($h['date'])) ?></td>
                <td><?= htmlspecialchars($h['name']) ?></td>
                <td><?= $h['odometer_km'] !== null ? number_format($h['odometer_km'], 0, ',', '.') : '' ?></td>
                <td><?= $h['cost'] !== null ? $f2($h['cost']) . ' €' : 'unbekannt' ?></td>
                <td><?= htmlspecialchars((string)($h['vendor'] ?? '')) ?></td>
            </tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <?php endif; ?>

    <h2 class="h5">Kosten nach Kategorie</h2>
    <div class="table-responsive">
    <table class="table table-sm table-bordered mb-4">
        <thead><tr><th>Kategorie</th><th>Einträge</th><th>Anteil</th><th>Summe</th></tr></thead>
        <tbody>
        <?php foreach ($kategorien as $kat => $d): ?>
            <tr>
                <td><?= htmlspecialchars(getKategorieName($kat, $fuelType)) ?></td>
                <td><?= $d['anzahl'] ?></td>
                <td><?= $gesamt > 0 ? $f2($d['summe'] / $gesamt * 100) : '0,00' ?> %</td>
                <td><?= $f2($d['summe']) ?> €</td>
            </tr>
        <?php endforeach; ?>
        </tbody>
        <tfoot><tr><th colspan="3">Gesamt</th><th><?= $f2($gesamt) ?> €</th></tr></tfoot>
    </table>
    </div>

    <h2 class="h5">Alle Einträge</h2>
    <div class="table-responsive">
    <table class="table table-sm table-striped">
        <thead><tr><th>Datum</th><th>Kategorie</th><th>km</th><th>Menge</th><th><?= count($tabellen) > 1 ? 'pro 100 km' : $einheit . '/100km' ?></th><th>Kosten</th><th>Ort / Beschreibung</th></tr></thead>
        <tbody>
        <?php foreach ($eintraege as $e):
            $istTank = $e['kategorie'] === 'Tankfuellung';
            $eEinheit = $e['einheit'] ?? null;
            $eKurz = $eEinheit !== null ? einheitKurz($eEinheit) : $einheit; ?>
            <tr>
                <td><?= date('d.m.Y', strtotime($e['datum'])) ?></td>
                <td><?= htmlspecialchars(getKategorieName($e['kategorie'], $fuelType, $eEinheit)) ?><?= $istTank && empty($e['vollgetankt']) ? ' (' . begriffeFuerEinheit($fuelType, $eEinheit)['teil'] . ')' : '' ?></td>
                <td><?= $e['tachostand'] !== null ? number_format((int)$e['tachostand'], 0, ',', '.') : '' ?></td>
                <td><?= $istTank ? $f2($e['menge']) . ' ' . $eKurz : '' ?></td>
                <td><?= $istTank && isset($e['l_per_100km']) ? $f2($e['l_per_100km']) . (count($tabellen) > 1 ? ' ' . $eKurz : '') : '' ?></td>
                <td><?= $f2($e['kosten']) ?> €</td>
                <td><?= htmlspecialchars(trim(($e['standort'] ?? '') . ' ' . ($e['beschreibung'] ?? ''))) ?></td>
            </tr>
        <?php endforeach; ?>
        </tbody>
    </table>
    </div>
<script src="../js/aktionen.js?v=<?= @filemtime(__DIR__ . '/../js/aktionen.js') ?: 1 ?>"></script>
<?php if (count($monate) >= 2): ?>
<script src="<?= htmlspecialchars(assetUrl('../', 'vendor/chartjs/chart.umd.min.js')) ?>"></script>
<script nonce="<?= cspNonce() ?>">
  (function () {
    var farbe = getComputedStyle(document.documentElement).getPropertyValue('--fs-brand').trim();
    new Chart(document.getElementById('kostenDiagramm'), {
      type: 'bar',
      data: { labels: <?= json_encode($monatsLabels, JSON_UNESCAPED_UNICODE) ?>, datasets: [{ label: 'Kosten (€)', data: <?= json_encode(array_values($monate)) ?>, backgroundColor: farbe, borderRadius: 4 }] },
      options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { callback: function (v) { return v.toLocaleString('de-DE') + ' €'; } } } } }
    });
    // Beim Drucken die Größe an die Seite anpassen
    window.addEventListener('beforeprint', function () { Object.values(Chart.instances).forEach(function (c) { c.resize(); }); });
  })();
</script>
<?php endif; ?>
</body>
</html>
