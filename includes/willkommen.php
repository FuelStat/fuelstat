<?php
// Startseite für nicht angemeldete Besucher (eingebunden von index.php nach header.php)

// Registrierung kann in der API abgeschaltet sein (REGISTRATION_ENABLED=false)
$registrierungOffen = true;
try {
    $registrierungOffen = (getApiClient(null)->getHealth()['registration_enabled'] ?? true) !== false;
} catch (Throwable $e) {
    // API nicht erreichbar: Links trotzdem anzeigen, die Seiten melden den Fehler selbst
}

$beta = istBetaPhase();

$funktionen = [
    ['fa-gas-pump', 'Tanken & Laden', 'Tankfüllungen und Ladevorgänge in Sekunden erfassen, beim Tanken mit Tankstellen in der Nähe und aktuellen Spritpreisen.'],
    ['fa-chart-line', 'Verbrauch & Statistiken', 'Verbrauch pro Tank- oder Ladevorgang, Monat und Jahr, Trends und Diagramme für jedes Fahrzeug.'],
    ['fa-euro-sign', 'Alle Kosten im Blick', 'Versicherung, Werkstatt, Steuer, Reifen: alle Ausgaben, Kosten pro Kilometer und Fixkosten.'],
    ['fa-bell', 'Erinnerungen', 'Rechtzeitig an TÜV, Wartung, Versicherung und Steuer denken, auf Wunsch per E-Mail.'],
    ['fa-leaf', 'CO₂-Bilanz', 'Wie viel CO₂ dein Fahrzeug ausstößt, insgesamt, pro Kilometer und pro Jahr.'],
    ['fa-file-import', 'Import & Export', 'Daten aus Excel oder anderen Apps übernehmen und jederzeit als CSV oder PDF-Bericht mitnehmen.'],
];
?>

<!-- Willkommensfläche: Navy wie das App-Icon in beiden Modi, weiße Schrift, Teal-Akzente (docs/design.md 2) -->
<section class="willkommen-hero mb-5 text-center">
    <img src="<?= htmlspecialchars($baseUrl) ?>images/marke/biazu-icon.svg?v=<?= @filemtime(__DIR__ . '/../images/marke/biazu-icon.svg') ?: 1 ?>" alt="<?= htmlspecialchars(APP_NAME) ?>" class="willkommen-logo mb-4" width="96" height="96">
    <?php if ($beta): ?>
        <div class="mb-3"><span class="willkommen-beta"><i class="fas fa-flask" aria-hidden="true"></i>Offene Beta · kostenlos</span></div>
    <?php endif; ?>
    <h1 class="mb-3">Tankbuch und Ladebuch für dein Auto</h1>
    <p class="willkommen-text mx-auto mb-4">
        Mit <?= appNameHtml() ?> behältst du Verbrauch, Kosten und Termine deiner Fahrzeuge im Blick. Für Benzin, Diesel, Gas und Elektro.
    </p>
    <div class="d-flex flex-column flex-sm-row justify-content-center gap-2">
        <?php if ($registrierungOffen): ?>
            <a href="<?= htmlspecialchars($baseUrl) ?>pages/register.php" class="btn btn-lg px-4 willkommen-knopf">
                <i class="fas fa-user-plus" aria-hidden="true"></i><?= $beta ? 'Beta-Tester werden' : 'Kostenlos registrieren' ?>
            </a>
        <?php endif; ?>
        <a href="<?= htmlspecialchars($baseUrl) ?>pages/login.php" class="btn btn-lg px-4 <?= $registrierungOffen ? 'willkommen-knopf-rahmen' : 'willkommen-knopf' ?>">
            <i class="fas fa-sign-in-alt" aria-hidden="true"></i>Anmelden
        </a>
    </div>
    <?php if (!$registrierungOffen): ?>
        <p class="willkommen-text small mt-3 mb-0">Neue Konten werden auf dieser Installation vom Betreiber angelegt.</p>
    <?php endif; ?>
</section>

<?php
// Screenshots der App (#247), erzeugt mit tests/e2e/startseite-bilder.js; je hell und dunkel, passend zur Darstellung
$bilder = [
    ['start', 'Start', 'Start mit Fahrzeugbild, den Kennzahlen Verbrauch, Kosten je Kilometer und Kosten in diesem Monat sowie den nächsten Terminen: Versicherung, TÜV und Inspektion.'],
    ['erfassen', 'Tanken erfassen', 'Formular zum Tanken: Tachostand, Datum, Tankstelle, Liter und Preis pro Liter; den Gesamtpreis rechnet das Formular aus.'],
    ['statistik', 'Verbrauch', 'Statistik mit Durchschnittsverbrauch, Kraftstoffkosten pro 100 km, CO₂, sparsamstem und durstigstem Monat und einem Diagramm des Verbrauchs je Tankfüllung.'],
    ['kosten', 'Gesamtkosten und Budget', 'Gesamtkosten mit Wertverlust, pro Monat und pro Kilometer, darunter Budget und Prognose für das laufende Jahr.'],
];
$bildUrl = fn(string $name, string $schema) => $baseUrl . 'images/startseite/' . $name . '-' . $schema . '.webp?v=' . (@filemtime(__DIR__ . '/../images/startseite/' . $name . '-' . $schema . '.webp') ?: 1);
?>
<section class="mb-5" aria-labelledby="bilderTitel">
    <h2 class="text-center mb-3" id="bilderTitel">So sieht <?= appNameHtml() ?> aus</h2>
    <div class="startseite-bilder" tabindex="0" role="region" aria-label="Bilder der App, seitlich verschiebbar">
        <?php foreach ($bilder as [$name, $titel, $alt]): ?>
        <figure class="startseite-bild">
            <img class="bild-hell" src="<?= htmlspecialchars($bildUrl($name, 'hell')) ?>" alt="<?= htmlspecialchars($alt) ?>" width="390" height="844" loading="lazy" decoding="async">
            <img class="bild-dunkel" src="<?= htmlspecialchars($bildUrl($name, 'dunkel')) ?>" alt="<?= htmlspecialchars($alt) ?>" width="390" height="844" loading="lazy" decoding="async">
            <figcaption><?= htmlspecialchars($titel) ?></figcaption>
        </figure>
        <?php endforeach; ?>
    </div>
    <p class="text-center text-body-secondary small mt-2 mb-0">Beispieldaten. Auf dem Handy im Browser oder als installierte App.</p>
</section>

<section class="mb-5">
    <h2 class="text-center mb-3">Was <?= appNameHtml() ?> für dich erledigt</h2>
    <div class="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-3">
        <?php foreach ($funktionen as [$icon, $titel, $text]): ?>
        <div class="col">
            <div class="card h-100">
                <div class="card-body">
                    <span class="symbol-kreis symbol-kreis-token mb-3" style="--farbe: var(--fs-brand)" aria-hidden="true"><i class="fas <?= $icon ?>"></i></span>
                    <h3><?= htmlspecialchars($titel) ?></h3>
                    <p class="text-body-secondary mb-0"><?= htmlspecialchars($text) ?></p>
                </div>
            </div>
        </div>
        <?php endforeach; ?>
    </div>
</section>

<section class="mb-5">
    <h2 class="text-center mb-3">In drei Schritten startklar</h2>
    <div class="row g-4 justify-content-center">
        <?php foreach ([
            $registrierungOffen
                ? ['Konto anlegen', 'Mit E-Mail und Passwort, auf Wunsch zusätzlich mit Zwei-Faktor-Schutz.']
                : ['Zugang erhalten', 'Mit den Zugangsdaten anmelden, die du vom Betreiber bekommen hast.'],
            ['Fahrzeug hinzufügen', 'Name, Antriebsart und gern ein Foto. Bisherige Daten lassen sich per CSV übernehmen.'],
            ['Losfahren & erfassen', 'Nach jedem Tank- oder Ladestopp kurz eintragen, den Rest rechnet ' . APP_NAME . ' für dich aus.'],
        ] as $nr => [$titel, $text]): ?>
        <div class="col-md-4">
            <div class="d-flex gap-3">
                <div class="willkommen-schritt"><?= $nr + 1 ?></div>
                <div>
                    <h3 class="h6 mb-1"><?= htmlspecialchars($titel) ?></h3>
                    <p class="text-body-secondary small mb-0"><?= htmlspecialchars($text) ?></p>
                </div>
            </div>
        </div>
        <?php endforeach; ?>
    </div>
</section>

<?php if ($beta): ?>
<section class="mb-5">
    <div class="card">
        <div class="card-body p-4">
            <div class="d-flex flex-column flex-md-row gap-3 align-items-md-center">
                <span class="symbol-kreis symbol-kreis-token symbol-kreis-gross" style="--farbe: var(--fs-brand)" aria-hidden="true"><i class="fas fa-flask"></i></span>
                <div>
                    <h2 class="h4 mb-2"><?= appNameHtml() ?> ist in der Beta-Phase</h2>
                    <p class="text-body-secondary mb-3">Alle Funktionen sind schon nutzbar, und du kannst mitbestimmen, wie es weitergeht. Als Beta-Tester hilfst du, <?= appNameHtml() ?> besser zu machen.</p>
                    <ul class="list-unstyled mb-0 small">
                        <li class="mb-2"><i class="fas fa-check text-success me-2"></i>Kostenlos während der gesamten Beta</li>
                        <li class="mb-2"><i class="fas fa-check text-success me-2"></i>Feedback direkt aus der App senden: Fehler, Ideen, Lob</li>
                        <li class="mb-2"><i class="fas fa-check text-success me-2"></i>Deine Daten kannst du jederzeit als CSV exportieren</li>
                        <li><i class="fas fa-info-circle text-body-secondary me-2"></i>Einzelne Funktionen können sich noch ändern</li>
                    </ul>
                </div>
            </div>
        </div>
    </div>
</section>
<?php endif; ?>

<!-- Häufige Fragen: derselbe Text steht als FAQPage in den strukturierten Daten (includes/seo.php) -->
<section class="mb-5" aria-labelledby="fragenTitel">
    <h2 class="text-center mb-3" id="fragenTitel">Häufige Fragen</h2>
    <div class="willkommen-fragen mx-auto">
        <?php foreach (willkommenFragen() as [$frage, $antwort]): ?>
        <details class="card mb-2">
            <summary class="card-body fw-semibold"><?= htmlspecialchars($frage) ?></summary>
            <p class="px-3 pb-3 mb-0 text-body-secondary"><?= htmlspecialchars($antwort) ?></p>
        </details>
        <?php endforeach; ?>
        <p class="text-center mt-3 mb-0">Mehr im <a href="<?= htmlspecialchars($baseUrl) ?>pages/ratgeber.php">Ratgeber</a>: Verbrauch berechnen, Stromkosten des E-Autos, Kosten pro Kilometer.</p>
    </div>
</section>

<?= seoStrukturDaten($baseUrl, seoOeffentlicheSeiten()[''][1], willkommenFragen()) ?>

<section class="text-center bg-body-tertiary rounded-4 px-4 py-5 mb-4">
    <h2 class="h4 mb-3">Bereit für den ersten Tank- oder Ladestopp?</h2>
    <p class="text-body-secondary mb-4"><?= appNameHtml() ?> läuft im Browser und lässt sich auf dem Handy wie eine App installieren. Für Android gibt es außerdem eine <a href="https://github.com/FuelStat/fuelstat-android/releases/latest" rel="noopener">eigene App als Beta</a>.</p>
    <div class="d-flex flex-column flex-sm-row justify-content-center gap-2">
        <?php if ($registrierungOffen): ?>
            <a href="<?= htmlspecialchars($baseUrl) ?>pages/register.php" class="btn btn-primary px-4">Jetzt registrieren</a>
        <?php endif; ?>
        <a href="<?= htmlspecialchars($baseUrl) ?>pages/login.php" class="btn btn-<?= $registrierungOffen ? 'outline-secondary' : 'primary' ?> px-4"><?= $registrierungOffen ? 'Ich habe schon ein Konto' : 'Anmelden' ?></a>
    </div>
</section>
