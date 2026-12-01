<?php
// Produktname und Umbenennung (#207, docs/design.md 7.5: der Name steht in Texten als {App} und wird nur hier gesetzt).
// Eigene Installationen können ihn mit der Umgebungsvariable APP_NAME überschreiben. Statische Dateien (fehler.html,
// manifest.json, service-worker.js, js/*.js) nennen den Namen fest, dort wirkt APP_NAME nicht.

if (!defined('APP_NAME')) {
    $appNameEnv = getenv('APP_NAME');
    define('APP_NAME', is_string($appNameEnv) && trim($appNameEnv) !== '' ? trim($appNameEnv) : 'Biazu');
    unset($appNameEnv);
}

// Bisheriger Name und Stichtag: Konten, die vor diesem Tag angelegt wurden, sehen einmal je Gerät den Hinweis zur
// Umbenennung (includes/umbenennung_hinweis.php)
const UMBENENNUNG_ALTER_NAME = 'Fuelstat';
const UMBENENNUNG_DATUM = '2026-12-01';
const UMBENENNUNG_ADRESSE = 'biazu.de';

if (!function_exists('appName')) {
    function appName(): string
    {
        return APP_NAME;
    }
}

if (!function_exists('umbenennungHinweisFuer')) {
    /**
     * Ob das Konto den Hinweis zur Umbenennung bekommt: angelegt vor UMBENENNUNG_DATUM (Mitternacht in Berlin).
     * Ohne lesbares Anlagedatum im Zweifel ja (der Hinweis erscheint ohnehin nur einmal je Gerät).
     */
    function umbenennungHinweisFuer(?array $user): bool
    {
        if ($user === null) {
            return false;
        }
        $angelegt = $user['created_at'] ?? null;
        if (!is_string($angelegt) || $angelegt === '') {
            return true;
        }
        try {
            $zeit = new DateTimeImmutable($angelegt);
            $stichtag = new DateTimeImmutable(UMBENENNUNG_DATUM . ' 00:00:00', new DateTimeZone('Europe/Berlin'));
        } catch (Exception $e) {
            return true;
        }
        return $zeit < $stichtag;
    }
}

if (!function_exists('appNameHtml')) {
    /** Produktname für HTML */
    function appNameHtml(): string
    {
        return htmlspecialchars(APP_NAME);
    }
}
