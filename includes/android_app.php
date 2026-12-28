<?php
// Android-App während der Beta (APK von GitHub): Hinweis oben auf Android-Geräten und Installationsseite pages/android.php.
// Sobald die App im Play Store ist, ändert sich nur androidAppDownload() (und der Text der Seite).
require_once __DIR__ . '/marke.php';
require_once __DIR__ . '/csp.php';

if (!defined('ANDROID_APP_RELEASES')) {
    define('ANDROID_APP_RELEASES', 'https://github.com/FuelStat/fuelstat-android/releases');
}

if (!function_exists('androidGeraet')) {
    /** Android-Gerät laut User-Agent (Chrome, Firefox, Samsung Internet …) */
    function androidGeraet(?string $userAgent = null): bool
    {
        return stripos($userAgent ?? (string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 'android') !== false;
    }

    /**
     * Download der empfohlenen App-Version: ['version' => '0.2.1', 'url' => APK] oder ['version' => null, 'url' => Releases].
     * Die Version kommt aus /health (apps.android.recommended_version); die APK heißt im Release biazu-X.Y.Z.apk.
     * @param array|null $health Antwort von /health (für Tests), sonst wird sie geholt
     */
    function androidAppDownload(?array $health = null): array
    {
        if ($health === null) {
            try {
                require_once __DIR__ . '/fuelstat_api.php';
                $health = (new FuelstatApi())->getHealth();
            } catch (Throwable $e) {
                $health = [];
            }
        }
        $v = $health['apps']['android']['recommended_version'] ?? null;
        if (!is_string($v) || !preg_match('/^\d+\.\d+\.\d+$/', $v)) {
            return ['version' => null, 'url' => ANDROID_APP_RELEASES];
        }
        return ['version' => $v, 'url' => ANDROID_APP_RELEASES . "/download/v$v/biazu-$v.apk"];
    }

    /**
     * Hinweis oben auf Android-Geräten (Muster „Meldung“, docs/design.md 8.2). Wegklicken merkt sich der Browser;
     * solange der Cookie-Hinweis noch offen ist, bleibt er verborgen (nie zwei Hinweise auf einmal).
     */
    function androidHinweis(string $baseUrl, string $skript): string
    {
        $ausgenommen = ['android.php', 'onboarding.php', 'fehler.php', 'passwort_zuruecksetzen.php', 'email_bestaetigen.php'];
        if (!androidGeraet() || in_array($skript, $ausgenommen, true)) {
            return '';
        }
        $name = htmlspecialchars(APP_NAME);
        $ziel = htmlspecialchars($baseUrl . 'pages/android.php');
        return <<<HTML
<div class="container mt-3 mt-lg-4" id="androidHinweis" hidden>
  <div class="alert alert-info alert-dismissible d-flex align-items-start gap-2 mb-0" role="region" aria-label="{$name} als Android-App">
    <i class="fab fa-android mt-1" aria-hidden="true"></i>
    <span>{$name} gibt es als Android-App (Beta). <a class="alert-link" href="{$ziel}">Installieren</a></span>
    <button type="button" class="btn-close" id="androidHinweisZu" aria-label="Hinweis zur Android-App schließen"></button>
  </div>
</div>
HTML
            . '<script nonce="' . htmlspecialchars(cspNonce()) . '">(function(){var h=document.getElementById("androidHinweis");'
            . 'try{if(localStorage.getItem("biazu-android-hinweis")==="1"||localStorage.getItem("biazu-cookie-hinweis")!=="1")return;}catch(e){return;}'
            . 'h.hidden=false;document.getElementById("androidHinweisZu").addEventListener("click",function(){h.hidden=true;'
            . 'try{localStorage.setItem("biazu-android-hinweis","1");}catch(e){}});})();</script>' . "\n";
    }
}
