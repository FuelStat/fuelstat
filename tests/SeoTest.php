<?php
// Suche und Link-Vorschau (includes/seo.php): öffentliche Seiten mit Beschreibung, Canonical, Open Graph und X-Card,
// Seiten hinter der Anmeldung mit noindex; sitemap.xml nennt genau die öffentlichen Seiten; Vorschaubild passt.

require_once __DIR__ . '/../includes/seo.php';
$wurzel = dirname(__DIR__);
$base = 'https://biazu.de/';

$seiten = seoOeffentlicheSeiten();
foreach ($seiten as $pfad => [$titel, $beschreibung]) {
    assert($pfad === '' || is_file("$wurzel/$pfad"), "öffentliche Seite fehlt: $pfad");
    $len = mb_strlen($beschreibung);
    assert($len >= 30 && $len <= 170, "Beschreibung von '$pfad' hat $len Zeichen (30 bis 170)");
    $kopf = seoKopf($pfad, true, $base, 'Titel');
    foreach (['name="description"', 'rel="canonical" href="' . $base . $pfad . '"', 'property="og:title"', 'property="og:description"',
              'property="og:image" content="' . $base . 'images/marke/biazu-social.png"', 'property="og:url"',
              'name="twitter:card" content="summary_large_image"', 'name="twitter:image"', 'index, follow'] as $muss) {
        assert(str_contains($kopf, $muss), "'$pfad': $muss fehlt");
    }
}
assert(mb_strlen($seiten[''][0]) <= 60, 'Titel der Startseite länger als 60 Zeichen');

// Hinter der Anmeldung bzw. nicht öffentlich: nur noindex, keine Vorschau-Angaben
foreach ([['', false], ['pages/einstellungen.php', true], ['pages/einstellungen.php', false]] as [$pfad, $oeffentlich]) {
    $kopf = seoKopf($pfad, $oeffentlich, $base, 'Titel');
    assert(str_contains($kopf, 'noindex') && !str_contains($kopf, 'og:'), "'$pfad' muss noindex ohne Vorschau sein");
}

// Sitemap: genau die öffentlichen Seiten
preg_match_all('#<loc>https://biazu\.de/([^<]*)</loc>#', file_get_contents("$wurzel/sitemap.xml"), $m);
$a = $m[1]; $b = array_keys($seiten); sort($a); sort($b);
assert($a === $b, 'sitemap.xml und seoOeffentlicheSeiten() weichen ab');
assert(str_contains(file_get_contents("$wurzel/robots.txt"), 'Sitemap: https://biazu.de/sitemap.xml'));

// Vorschaubild: 1200 × 630, PNG, unter 300 KB (WhatsApp zeigt größere Bilder nicht zuverlässig)
$bild = "$wurzel/images/marke/biazu-social.png";
[$w, $h, $typ] = getimagesize($bild);
assert($w === 1200 && $h === 630 && $typ === IMAGETYPE_PNG, 'Vorschaubild muss 1200 × 630 PNG sein');
assert(filesize($bild) < 300 * 1024, 'Vorschaubild zu groß');

// Strukturierte Daten sind gültiges JSON und nennen den früheren Namen
$ld = seoStrukturDaten($base, 'Test', willkommenFragen());
assert(preg_match('#<script type="application/ld\+json" nonce="[^"]+">(.*)</script>#s', $ld, $j));
$daten = json_decode($j[1], true);
assert(is_array($daten) && $daten[0]['alternateName'] === 'Fuelstat' && $daten[1]['@type'] === 'Organization' && $daten[3]['@type'] === 'FAQPage');
assert($daten[2]['operatingSystem'] === 'Web', 'Nur die Web-App ist öffentlich; Apps erst nennen, wenn es sie gibt');

echo "All tests passed\n";
