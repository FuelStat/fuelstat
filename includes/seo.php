<?php
// Suchmaschinen und Link-Vorschau (Open Graph, Twitter/X-Card): Facebook, LinkedIn, Threads, X, WhatsApp, Signal,
// Teamwire u. a. lesen dieselben Angaben. Öffentlich und auffindbar sind nur die Seiten ohne Anmeldung unten; alles
// hinter der Anmeldung bekommt noindex. Vorschaubild: images/marke/biazu-social.png (1200 × 630, unter 300 KB für
// WhatsApp). Eingebunden von includes/header.php.

require_once __DIR__ . '/marke.php';

if (!function_exists('seoRatgeberSeiten')) {
    /** Ratgeber-Artikel (#247) als öffentliche Seiten: Titel des Dokuments aus Artikel und App wie in <title> üblich */
    function seoRatgeberSeiten(): array
    {
        require_once __DIR__ . '/ratgeber.php';
        $seiten = [];
        foreach (ratgeberArtikel() as $slug => [$titel, $beschreibung]) {
            $seiten['pages/ratgeber-' . $slug . '.php'] = [$titel . " \u{2013} " . APP_NAME, $beschreibung];
        }
        return $seiten;
    }
}

if (!function_exists('seoOeffentlicheSeiten')) {
    /**
     * Öffentliche Seiten: Pfad relativ zur Basis => [Titel des Dokuments oder null für den Standard, Beschreibung].
     * Beschreibungen um 150 Zeichen, damit Google sie nicht kürzt. Auch Quelle für sitemap.xml.
     */
    function seoOeffentlicheSeiten(): array
    {
        $app = APP_NAME;
        return [
            '' => [
                "$app: Tankbuch, Ladebuch und Fahrzeugkosten",
                "$app erfasst Tankfüllungen und Ladevorgänge, rechnet Verbrauch, Kosten pro Kilometer und CO₂ aus und erinnert an TÜV und Wartung. Für Verbrenner und E-Autos.",
            ],
            'pages/register.php' => [
                null,
                "Kostenloses Konto bei $app anlegen: Tankfüllungen und Ladevorgänge erfassen, Verbrauch und Kosten deines Autos im Blick behalten.",
            ],
            'pages/login.php' => [
                null,
                "Bei $app anmelden: Tankbuch, Ladebuch, Kosten und Termine deiner Fahrzeuge.",
            ],
            'pages/neuigkeiten.php' => [
                null,
                "Neuigkeiten in $app: was sich mit jeder Version ändert, neue Funktionen und Verbesserungen.",
            ],
            'pages/ueber.php' => ["Über $app", "Über $app: wer dahintersteht, was $app anders macht, offener Quellcode (AGPL) und was es kostet."],
            'pages/ratgeber.php' => [null, "Ratgeber von $app: Verbrauch richtig berechnen, Stromkosten des E-Autos, Plug-in-Hybrid und die echten Kosten pro Kilometer."],
            'pages/datenschutz.php' => [null, "Wie $app mit deinen Daten umgeht: kein Tracking, keine Werbung, Daten nur für dein Konto."],
            'pages/impressum.php' => [null, "Impressum von $app: Anbieter, Kontakt und Verantwortlicher für die Inhalte."],
            'pages/nutzungsbedingungen.php' => [null, "Nutzungsbedingungen von $app: was gilt, wenn du die App nutzt."],
        ] + seoRatgeberSeiten();
    }
}

if (!function_exists('seoKopf')) {
    /**
     * Meta-Angaben für <head>.
     * @param string  $pfad          Pfad der Seite relativ zur Basis ('' = Start, 'pages/login.php' …)
     * @param bool    $oeffentlich   Seite ohne Anmeldung (sonst noindex)
     * @param string  $baseUrl       absolute Basis-URL mit Schrägstrich am Ende
     * @param string  $titel         Titel des Dokuments, wie er in <title> steht
     */
    function seoKopf(string $pfad, bool $oeffentlich, string $baseUrl, string $titel): string
    {
        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES);
        $seiten = seoOeffentlicheSeiten();
        if (!$oeffentlich || !isset($seiten[$pfad])) {
            // Hinter der Anmeldung oder unbekannt: nicht in die Suche, Links nicht verfolgen
            return '<meta name="robots" content="noindex, nofollow">' . "\n";
        }
        [, $beschreibung] = $seiten[$pfad];
        $url = $baseUrl . $pfad;
        $bild = $baseUrl . 'images/marke/biazu-social.png';
        $bildText = APP_NAME . ': Tanken, Laden, Kosten. Alles zu deinem Auto.';
        $zeilen = [
            '<meta name="description" content="' . $e($beschreibung) . '">',
            '<meta name="robots" content="index, follow, max-image-preview:large">',
            '<link rel="canonical" href="' . $e($url) . '">',
            // Open Graph: Facebook, LinkedIn, Threads, WhatsApp, Signal, Teamwire, Slack, Telegram …
            '<meta property="og:type" content="website">',
            '<meta property="og:site_name" content="' . $e(APP_NAME) . '">',
            '<meta property="og:locale" content="de_DE">',
            '<meta property="og:title" content="' . $e($titel) . '">',
            '<meta property="og:description" content="' . $e($beschreibung) . '">',
            '<meta property="og:url" content="' . $e($url) . '">',
            '<meta property="og:image" content="' . $e($bild) . '">',
            '<meta property="og:image:secure_url" content="' . $e($bild) . '">',
            '<meta property="og:image:type" content="image/png">',
            '<meta property="og:image:width" content="1200">',
            '<meta property="og:image:height" content="630">',
            '<meta property="og:image:alt" content="' . $e($bildText) . '">',
            // X (Twitter): großes Bild
            '<meta name="twitter:card" content="summary_large_image">',
            '<meta name="twitter:title" content="' . $e($titel) . '">',
            '<meta name="twitter:description" content="' . $e($beschreibung) . '">',
            '<meta name="twitter:image" content="' . $e($bild) . '">',
            '<meta name="twitter:image:alt" content="' . $e($bildText) . '">',
        ];
        return implode("\n    ", $zeilen) . "\n";
    }
}

if (!function_exists('seoStrukturDaten')) {
    /** Strukturierte Daten (schema.org, JSON-LD) für die Startseite: Website und Web-App, früherer Name als alternateName */
    function seoStrukturDaten(string $baseUrl, string $beschreibung, array $fragen = []): string
    {
        $daten = [
            [
                '@context' => 'https://schema.org',
                '@type' => 'WebSite',
                'name' => APP_NAME,
                'alternateName' => UMBENENNUNG_ALTER_NAME,
                'url' => $baseUrl,
                'inLanguage' => 'de',
            ],
            [
                // Anbieter als Organisation: verknüpft Marke, Logo und Quellcode für Suche und KI-Antworten
                '@context' => 'https://schema.org',
                '@type' => 'Organization',
                'name' => APP_NAME,
                'alternateName' => UMBENENNUNG_ALTER_NAME,
                'url' => $baseUrl,
                'logo' => $baseUrl . 'images/marke/icon-512.png',
                'sameAs' => ['https://github.com/FuelStat/fuelstat'],
            ],
            [
                '@context' => 'https://schema.org',
                '@type' => 'WebApplication',
                'name' => APP_NAME,
                'url' => $baseUrl,
                'description' => $beschreibung,
                'applicationCategory' => 'UtilitiesApplication',
                'operatingSystem' => 'Web',
                'browserRequirements' => 'Aktueller Browser mit JavaScript',
                'inLanguage' => 'de',
                'image' => $baseUrl . 'images/marke/biazu-social.png',
                'screenshot' => [$baseUrl . 'images/startseite/start-hell.webp', $baseUrl . 'images/startseite/statistik-hell.webp', $baseUrl . 'images/startseite/kosten-hell.webp'],
                'offers' => ['@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'EUR'],
                'isAccessibleForFree' => true,
                'publisher' => ['@type' => 'Organization', 'name' => APP_NAME, 'url' => $baseUrl],
            ],
        ];
        if ($fragen) {
            $daten[] = [
                '@context' => 'https://schema.org',
                '@type' => 'FAQPage',
                'mainEntity' => array_map(fn($f) => [
                    '@type' => 'Question',
                    'name' => $f[0],
                    'acceptedAnswer' => ['@type' => 'Answer', 'text' => $f[1]],
                ], $fragen),
            ];
        }
        $json = json_encode($daten, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP);
        require_once __DIR__ . '/csp.php';
        return '<script type="application/ld+json" nonce="' . htmlspecialchars(cspNonce()) . '">' . $json . '</script>' . "\n";
    }
}

if (!function_exists('willkommenFragen')) {
    /** Häufige Fragen auf der Startseite (sichtbar und als FAQPage für die Suche, gleicher Text) */
    function willkommenFragen(): array
    {
        $app = APP_NAME;
        return [
            ["Was kostet $app?", "$app ist während der Beta kostenlos. Alle Funktionen sind nutzbar, ohne Werbung und ohne Tracking."],
            ["Für welche Fahrzeuge eignet sich $app?", "Für Benziner, Diesel, Gas, Elektroautos und Plug-in-Hybride. Bei Hybriden erfasst du Tanken und Laden am selben Fahrzeug, $app rechnet den Verbrauch je Energieart."],
            ["Gibt es eine App fürs Handy?", "Ja. Für Android gibt es eine eigene App als Beta, zum Installieren von GitHub (https://github.com/FuelStat/fuelstat-android/releases/latest). Auf dem iPhone läuft $app im Browser und lässt sich wie eine App auf den Home-Bildschirm legen; eine eigene iPhone-App ist in Arbeit."],
            ["Kann ich meine Daten aus einer anderen App übernehmen?", "Ja. Tankfüllungen und Ausgaben lassen sich per CSV importieren, zum Beispiel aus Excel oder Spritmonitor. Exportieren kannst du jederzeit als CSV oder PDF-Bericht."],
            ["Wer sieht meine Daten?", "Nur du. $app zeigt keine Werbung, verfolgt dich nicht über andere Seiten hinweg und gibt nichts an fremde Analysedienste weiter. Andere sehen ein Fahrzeug nur, wenn du es bewusst mit ihnen teilst."],
            ["Hieß $app früher anders?", "Ja, bis Dezember 2026 hieß $app " . UMBENENNUNG_ALTER_NAME . ". Konten und Daten sind gleich geblieben."],
        ];
    }
}
