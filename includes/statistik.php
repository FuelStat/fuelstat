<?php
// Anonyme Besucherzählung mit GoatCounter (selbst betrieben), nur auf öffentlichen Seiten und nur, wenn eingerichtet.
// Einstellung: BIAZU_GOATCOUNTER bzw. FUELSTAT_GOATCOUNTER = Zähladresse der eigenen Instanz, z. B.
// https://statistik.example.de/count (PHP-FPM-Pool: env[FUELSTAT_GOATCOUNTER] = …). Ohne Wert wird nichts gezählt.
// GoatCounter setzt keine Cookies, speichert keine IP-Adressen und nichts im Browser; deshalb ohne Einwilligung
// (§ 25 TDDDG greift nicht), Rechtsgrundlage berechtigtes Interesse. Beschrieben in pages/datenschutz.php.
require_once __DIR__ . '/csp.php';

if (!function_exists('statistikZaehlUrl')) {
    /** Zähladresse der GoatCounter-Instanz oder null (nicht eingerichtet bzw. ungültig) */
    function statistikZaehlUrl(): ?string
    {
        foreach (['BIAZU_GOATCOUNTER', 'FUELSTAT_GOATCOUNTER'] as $name) {
            $wert = getenv($name);
            if (is_string($wert) && trim($wert) !== '') {
                $url = rtrim(trim($wert), '/');
                return preg_match('#^https://[A-Za-z0-9.-]+(:\d+)?(/[A-Za-z0-9._~/-]*)?/count$#', $url) ? $url : null;
            }
        }
        return null;
    }

    /**
     * Zählskript für eine öffentliche Seite. Gezählt wird nur der Pfad ohne Abfrageteil: Links aus Mails
     * (z. B. ?token= beim Zurücksetzen des Passworts) landen so nie in der Statistik.
     * Vor dem Pfad steht der Seitenname (biazu.de/index.php), damit sich mehrere Seiten eine GoatCounter-Site teilen
     * können, wie es GoatCounter für mehrere Domains vorsieht.
     */
    function statistikSkript(): string
    {
        $url = statistikZaehlUrl();
        if ($url === null) {
            return '';
        }
        $nonce = htmlspecialchars(cspNonce());
        $skript = substr($url, 0, -strlen('/count')) . '/count.js';
        return '<script nonce="' . $nonce . '">window.goatcounter = { path: function () { return location.host + location.pathname; } };</script>' . "\n"
            . '<script nonce="' . $nonce . '" data-goatcounter="' . htmlspecialchars($url) . '" async src="' . htmlspecialchars($skript) . '"></script>' . "\n";
    }
}
