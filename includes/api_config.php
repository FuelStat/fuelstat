<?php

if (!function_exists('getApiBaseUrl')) {
    function getApiBaseUrl(): string
    {
        // BIAZU_API_BASE_URL (#207), sonst wie bisher FUELSTAT_API_BASE_URL
        foreach (['BIAZU_API_BASE_URL', 'FUELSTAT_API_BASE_URL'] as $name) {
            $envBase = getenv($name);
            if (is_string($envBase) && trim($envBase) !== '') {
                return rtrim(trim($envBase), '/');
            }
        }

        // Standard: API auf demselben Server (Docker-Port nur auf 127.0.0.1). Nie über die öffentliche Adresse:
        // dann ginge jeder API-Aufruf über das Internet bzw. Cloudflare und kostete je ca. 0,2 s (#89)
        return 'http://127.0.0.1:3000/api/v1';
    }
}

// Das API-Token liegt in der Session und zusätzlich in einem eigenen Cookie. PHP räumt Session-Dateien
// nach session.gc_maxlifetime auf (Debian/Ubuntu per Cronjob, Standard 24 Minuten); ohne das Cookie
// wäre man danach ausgeloggt, obwohl das Token noch gültig ist.
// Seit der Umbenennung (#207) heißt es biazu_auth; das bisherige fuelstat_auth wird noch gelesen und beim ersten Aufruf
// übernommen (migriereAuthCookie() unten), danach gelöscht.
const AUTH_COOKIE = 'biazu_auth';
const AUTH_COOKIE_ALT = 'fuelstat_auth';
// Bisheriger Name der Konstante, falls eigene Erweiterungen sie nutzen
const FUELSTAT_AUTH_COOKIE = AUTH_COOKIE;

if (!function_exists('apiTokenPayload')) {
    /** Payload eines JWT (ohne Signaturprüfung – die macht die API bei jeder Anfrage) */
    function apiTokenPayload(string $token): ?array
    {
        $teile = explode('.', $token);
        if (count($teile) !== 3) {
            return null;
        }
        $json = base64_decode(strtr($teile[1], '-_', '+/'), true);
        $daten = $json !== false ? json_decode($json, true) : null;
        return is_array($daten) ? $daten : null;
    }
}

if (!function_exists('setAuthCookie')) {
    function setAuthCookie(string $wert, int $ablauf): void
    {
        if (headers_sent()) {
            return;
        }
        $https = function_exists('isHttpsRequest') ? isHttpsRequest() : false;
        $optionen = ['path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax'];
        setcookie(AUTH_COOKIE, $wert, ['expires' => $ablauf] + $optionen);
        // Das alte Cookie (vor #207) nie neu setzen, nur löschen: beim Abmelden immer, sonst wenn es noch da ist
        if ($wert === '' || isset($_COOKIE[AUTH_COOKIE_ALT])) {
            setcookie(AUTH_COOKIE_ALT, '', ['expires' => time() - 3600] + $optionen);
        }
    }
}

if (!function_exists('migriereAuthCookie')) {
    /**
     * Umbenennung (#207): Ein noch vorhandenes fuelstat_auth wird als biazu_auth übernommen (falls es das neue noch
     * nicht gibt) und gelöscht. Läuft bei jedem Aufruf, unabhängig davon, ob die Sitzung den Token schon kennt.
     */
    function migriereAuthCookie(): void
    {
        $alt = $_COOKIE[AUTH_COOKIE_ALT] ?? null;
        if (!is_string($alt) || headers_sent()) {
            return;
        }
        unset($_COOKIE[AUTH_COOKIE_ALT]);
        $neu = $_COOKIE[AUTH_COOKIE] ?? null;
        if ((!is_string($neu) || $neu === '') && preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/', $alt)) {
            $ablauf = (int)(apiTokenPayload($alt)['exp'] ?? 0);
            if ($ablauf > time()) {
                $_COOKIE[AUTH_COOKIE] = $alt;
                setAuthCookie($alt, $ablauf);
            }
        }
        $https = function_exists('isHttpsRequest') ? isHttpsRequest() : false;
        setcookie(AUTH_COOKIE_ALT, '', ['expires' => time() - 3600, 'path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
    }
}

if (!function_exists('setApiToken')) {
    function setApiToken(string $token, array $user = []): void
    {
        $_SESSION['api_token'] = $token;
        if (isset($user['id']) && $user['id'] !== null && $user['id'] !== '') {
            $_SESSION['user_id'] = (string)$user['id'];
        }
        if (isset($user['email']) && $user['email'] !== '') {
            $_SESSION['user_email'] = (string)$user['email'];
        }
        // Cookie läuft zusammen mit dem Token ab
        $ablauf = (int)(apiTokenPayload($token)['exp'] ?? 0) ?: time() + 7 * 24 * 3600;
        setAuthCookie($token, $ablauf);
    }
}

if (!function_exists('getApiToken')) {
    function getApiToken(): ?string
    {
        $token = $_SESSION['api_token'] ?? null;
        if (is_string($token) && trim($token) !== '') {
            return $token;
        }
        // Session abgelaufen: aus dem Cookie wiederherstellen, solange das Token nicht abgelaufen ist.
        // Ob es widerrufen wurde, prüft die API (401 → header.php meldet ab und löscht das Cookie).
        $cookie = $_COOKIE[AUTH_COOKIE] ?? ($_COOKIE[AUTH_COOKIE_ALT] ?? null);
        if (!is_string($cookie) || !preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/', $cookie)) {
            return null;
        }
        $payload = apiTokenPayload($cookie);
        if ($payload === null || (int)($payload['exp'] ?? 0) <= time()) {
            setAuthCookie('', time() - 3600);
            return null;
        }
        if (session_status() === PHP_SESSION_ACTIVE) {
            $_SESSION['api_token'] = $cookie;
            if (!empty($payload['sub'])) {
                $_SESSION['user_id'] = (string)$payload['sub'];
            }
            if (!empty($payload['email'])) {
                $_SESSION['user_email'] = (string)$payload['email'];
            }
        }
        return $cookie;
    }
}

if (!function_exists('isApiAuthenticated')) {
    function isApiAuthenticated(): bool
    {
        return getApiToken() !== null;
    }
}

if (!function_exists('clearApiToken')) {
    function clearApiToken(): void
    {
        unset($_SESSION['api_token'], $_SESSION['user_id'], $_SESSION['user_email']);
        unset($_COOKIE[AUTH_COOKIE], $_COOKIE[AUTH_COOKIE_ALT]);
        setAuthCookie('', time() - 3600);
    }
}

if (!function_exists('verlaengereAnmeldung')) {
    /**
     * Anmeldung bei aktiver Nutzung verlängern (#56): Ist das Token älter als einen Tag, wird es gegen ein neues
     * mit wieder 7 Tagen Laufzeit getauscht (Session und Cookie). Höchstens ein Versuch pro Stunde und Session;
     * schlägt er fehl, bleibt das alte Token einfach gültig, bis es abläuft.
     * @return bool true, wenn ein neues Token gesetzt wurde
     */
    function verlaengereAnmeldung(FuelstatApi $api): bool
    {
        $token = getApiToken();
        $payload = $token ? apiTokenPayload($token) : null;
        if ($payload === null || (int)($payload['iat'] ?? 0) > time() - 24 * 3600) {
            return false;
        }
        if ((int)($_SESSION['anmeldung_verlaengert_versuch'] ?? 0) > time() - 3600) {
            return false;
        }
        $_SESSION['anmeldung_verlaengert_versuch'] = time();
        try {
            $neu = (string)($api->postAuthRefresh()['token'] ?? '');
        } catch (Throwable $e) {
            error_log('[Anmeldung] Verlängern nicht möglich: ' . $e->getMessage());
            return false;
        }
        if ($neu === '') {
            return false;
        }
        setApiToken($neu, ['id' => $_SESSION['user_id'] ?? null, 'email' => $_SESSION['user_email'] ?? '']);
        return true;
    }
}

// Umbenennung (#207): altes Anmelde-Cookie einmal je Aufruf übernehmen
migriereAuthCookie();
