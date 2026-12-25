<?php
// Content-Security-Policy (#199): Inline-Skripte laufen nur mit der Nonce dieser Antwort. Fremde Skripte, eingeschleuste
// Skript-Tags und Inline-Handler (onclick= …) blockiert der Browser. Handler stehen deshalb als data-Attribute im HTML
// und werden in js/aktionen.js ausgewertet (data-confirm, data-auto-submit, data-set-aktion, data-print).
if (!function_exists('cspNonce')) {
    /** Zufällige Nonce, für alle Inline-Skripte einer Antwort dieselbe */
    function cspNonce(): string
    {
        static $nonce = null;
        return $nonce ??= base64_encode(random_bytes(18));
    }

    /** Wert des Headers Content-Security-Policy */
    function cspHeader(): string
    {
        return "script-src 'self' 'nonce-" . cspNonce() . "'; object-src 'none'; base-uri 'self'; "
            . "frame-ancestors 'self'; form-action 'self'";
    }
}
