<?php
// Content-Security-Policy (#199): keine Inline-Handler (onclick= …), keine javascript:-Links und kein Inline-Skript ohne
// Nonce. Sonst blockiert der Browser das Skript, weil die CSP 'unsafe-inline' nicht erlaubt. Handler gehören als
// data-Attribute nach js/aktionen.js.

$wurzel = dirname(__DIR__);
$dateien = [];
foreach (['pages', 'tabs', 'includes'] as $ordner) {
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($wurzel . '/' . $ordner)) as $datei) {
        if ($datei->getExtension() === 'php') {
            $dateien[] = $datei->getPathname();
        }
    }
}
$dateien[] = $wurzel . '/index.php';

$funde = [];
foreach ($dateien as $datei) {
    $relativ = ltrim(substr($datei, strlen($wurzel)), '/');
    foreach (file($datei) as $nr => $zeile) {
        $ort = $relativ . ':' . ($nr + 1) . ': ' . trim($zeile);
        if (preg_match('~\son[a-z]+\s*=\s*["\']~i', $zeile)) {
            $funde[] = 'Inline-Handler ' . $ort;
        }
        if (preg_match('~href\s*=\s*["\']\s*javascript:~i', $zeile) && !str_contains($relativ, 'session.php')) {
            $funde[] = 'javascript:-Link ' . $ort;
        }
        if (preg_match('~<script(?![^>]*\bsrc=)(?![^>]*\bnonce=)~i', $zeile)) {
            $funde[] = 'Inline-Skript ohne Nonce ' . $ort;
        }
    }
}
assert($funde === [], "CSP-Verstöße:\n" . implode("\n", $funde));

// Header: Skripte nur von Biazu und mit Nonce, kein 'unsafe-inline' für Skripte
require_once $wurzel . '/includes/csp.php';
$header = cspHeader();
assert(str_contains($header, "script-src 'self' 'nonce-" . cspNonce() . "'"));
assert(!str_contains($header, 'unsafe-inline') && !str_contains($header, 'unsafe-eval'));
foreach (["object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'", "form-action 'self'"] as $teil) {
    assert(str_contains($header, $teil), $teil);
}
assert(cspNonce() === cspNonce(), 'eine Nonce je Antwort');
assert(strlen(base64_decode(cspNonce(), true)) === 18);

echo "All tests passed\n";
