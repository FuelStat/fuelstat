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
     * count.js schickt den Abfrageteil der Seite immer mit (für Kampagnen-Parameter). Gezählt wird deshalb nur, wenn er
     * leer ist oder nur Kampagnen-Parameter enthält; Seiten aus Mail-Links (?token=…) zählen nicht.
     */
    function statistikAbfrageUnbedenklich(string $abfrage): bool
    {
        if ($abfrage === '') {
            return true;
        }
        parse_str($abfrage, $werte);
        $erlaubt = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'source', 'campaign'];
        return array_diff(array_keys($werte), $erlaubt) === [];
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
        if ($url === null || !statistikAbfrageUnbedenklich($_SERVER['QUERY_STRING'] ?? '')) {
            return '';
        }
        $nonce = htmlspecialchars(cspNonce());
        $skript = substr($url, 0, -strlen('/count')) . '/count.js';
        // Referrer: fremde Seiten ohne Abfrageteil, eigene Seiten gar nicht (sie könnten ein Token aus einem Mail-Link tragen)
        $konfig = 'window.goatcounter = { path: function () { return location.host + location.pathname; }, '
            . 'referrer: function (r) { try { var u = new URL(r); return u.host === location.host ? "" : u.origin + u.pathname; } '
            . 'catch (e) { return ""; } } };';
        return '<script nonce="' . $nonce . '">' . $konfig . '</script>' . "\n"
            . '<script nonce="' . $nonce . '" data-goatcounter="' . htmlspecialchars($url) . '" async src="' . htmlspecialchars($skript) . '"></script>' . "\n";
    }
}
