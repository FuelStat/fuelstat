<?php
// Über Biazu (#247): wer dahintersteht, warum es Biazu gibt, offener Quellcode, Datenschutz
include '../includes/session.php';
include '../includes/header.php';
$b = require __DIR__ . '/../includes/betreiber.php';
?>
<div class="container mt-4 mb-5 rechtstext">
    <h1 class="mb-3">Über <?= appNameHtml() ?></h1>
    <p class="lead"><?= appNameHtml() ?> ist ein Tankbuch, Ladebuch und Kostenbuch für dein Auto: Tankfüllungen, Ladevorgänge und Ausgaben erfassen, Verbrauch, Kosten pro Kilometer und CO₂ ausrechnen, an TÜV, Wartung, Versicherung und Steuer erinnern. Für Benziner, Diesel, Gas, Elektroautos und Plug-in-Hybride.</p>

    <h2 class="h5 mt-4">Wer steckt dahinter?</h2>
    <p><?= appNameHtml() ?> entwickelt und betreibt <?= htmlspecialchars((string)($b['name'] ?? '')) ?> privat, ohne Investoren und ohne Werbung. Während der Beta nutzen es Beta-Testerinnen und Beta-Tester mit Verbrennern, E-Autos und Plug-in-Hybriden und bestimmen mit, wie es weitergeht. Kontakt und Anbieterangaben stehen im <a href="impressum.php">Impressum</a>.</p>

    <h2 class="h5 mt-4">Was ist anders?</h2>
    <ul>
        <li><strong>Kein Tracking, keine Werbung:</strong> <?= appNameHtml() ?> speichert nur, was du einträgst und was für den Betrieb nötig ist. Einzelheiten in der <a href="datenschutz.php">Datenschutzerklärung</a>.</li>
        <li><strong>Verbrenner und E-Auto gleichwertig:</strong> Liter, Kilowattstunden und Kilogramm, Ladeart und Ladestand, beim Plug-in-Hybrid die Energiekosten über beide Energiearten.</li>
        <li><strong>Alle Kosten, nicht nur die Energie:</strong> Versicherung, Steuer, Werkstatt, Wertverlust, Gesamtkosten über die Besitzzeit und ein Budget mit Prognose.</li>
        <li><strong>Deine Daten gehören dir:</strong> Export als CSV jederzeit, Import aus Tabellen und anderen Apps.</li>
    </ul>

    <h2 class="h5 mt-4">Offener Quellcode</h2>
    <p>Der Quellcode von Web-App und Schnittstelle ist offen (Lizenz AGPL 3.0) und liegt auf <a href="https://github.com/FuelStat/fuelstat" rel="noopener">GitHub</a>. Wer mag, kann <?= appNameHtml() ?> auch auf dem eigenen Server betreiben. Die <a href="https://github.com/FuelStat/fuelstat-android/releases/latest" rel="noopener">Android-App</a> gibt es als Beta zum Installieren von GitHub, die App fürs iPhone ist in Arbeit.</p>

    <h2 class="h5 mt-4">Was kostet <?= appNameHtml() ?>?</h2>
    <p>Während der Beta ist <?= appNameHtml() ?> kostenlos, mit allen Funktionen. Was danach gilt, steht rechtzeitig vorher in den <a href="neuigkeiten.php">Neuigkeiten</a>.</p>

    <h2 class="h5 mt-4">Mehr erfahren</h2>
    <p>Kurz erklärt im <a href="ratgeber.php">Ratgeber</a>: Verbrauch richtig berechnen, Stromkosten des E-Autos, Plug-in-Hybrid und die echten Kosten pro Kilometer.</p>
</div>
<?php include '../includes/footer.php';
