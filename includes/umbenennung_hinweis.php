<?php
// Hinweis zur Umbenennung (#207): Konten von vor UMBENENNUNG_DATUM sehen ihn einmal je Gerät (js/umbenennung.js merkt
// sich das im Browser). Eingebunden aus includes/footer.php, nur angemeldet und nicht auf Anmelde-, Rechts- und
// Fehlerseiten. Passkeys stehen nicht in /whoami, deshalb steht der Abschnitt dazu immer da (kein Aufruf je Seite).
require_once __DIR__ . '/marke.php';

$umbenennungSkript = basename($_SERVER['SCRIPT_NAME'] ?? '');
$umbenennungZeigen = !empty($angemeldet)
    && is_array($currentUser ?? null)
    && empty($currentUser['terms']['required'])
    && umbenennungHinweisFuer($currentUser)
    && !in_array($umbenennungSkript, [
        'login.php', 'register.php', 'logout.php', 'passwort_vergessen.php', 'passwort_zuruecksetzen.php',
        'email_bestaetigen.php', 'datenschutz.php', 'impressum.php', 'nutzungsbedingungen.php', 'fehler.php',
        'onboarding.php',
    ], true);
if (!$umbenennungZeigen) {
    return;
}
$umbenennungName = htmlspecialchars(APP_NAME);
$umbenennungAdresse = htmlspecialchars(umbenennungAdresse());
// Neue Adresse nur beim gehosteten Dienst (biazu.de); eigene Installationen behalten ihre Adresse
$umbenennungNeueAdresse = umbenennungAdresse() === 'biazu.de';
?>
<div class="modal fade umbenennung" id="umbenennungHinweis" tabindex="-1" aria-labelledby="umbenennungTitel" aria-describedby="umbenennungText">
  <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
    <div class="modal-content">
      <div class="modal-header gap-2">
        <img src="<?= htmlspecialchars($baseUrl) ?>images/marke/biazu-icon.svg?v=<?= @filemtime(__DIR__ . '/../images/marke/biazu-icon.svg') ?: 1 ?>" alt="" class="umbenennung-logo" width="40" height="40">
        <h2 class="modal-title fs-section-title" id="umbenennungTitel"><?= htmlspecialchars(UMBENENNUNG_ALTER_NAME) ?> heißt jetzt <?= $umbenennungName ?></h2>
        <button type="button" class="btn-close ms-auto" data-bs-dismiss="modal" aria-label="Schließen"></button>
      </div>
      <div class="modal-body">
        <?php if ($umbenennungNeueAdresse): ?>
        <p id="umbenennungText">Neuer Name, neue Adresse: <strong><?= $umbenennungAdresse ?></strong>. Deine Daten und deine Anmeldung bleiben gleich.</p>
        <?php else: ?>
        <p id="umbenennungText">Neuer Name, sonst bleibt alles gleich: Adresse, Daten und Anmeldung.</p>
        <?php endif; ?>

        <h3 class="fs-headline mt-4 mb-2">App auf dem Home-Bildschirm</h3>
        <p>Das alte Symbol behält den alten Namen<?= $umbenennungNeueAdresse ? ' und die alte Adresse' : '' ?>. Entferne es und füge <?= $umbenennungName ?> neu hinzu.</p>
        <div data-umbenennung-schritte>
          <div class="umbenennung-schritt" data-plattform="ios">
            <p class="fw-semibold mb-1">iPhone und iPad</p>
            <p>Öffne <?= $umbenennungAdresse ?> in Safari, tippe auf „Teilen“ und wähle „Zum Home-Bildschirm“.</p>
          </div>
          <div class="umbenennung-schritt" data-plattform="android">
            <p class="fw-semibold mb-1">Android</p>
            <p>Öffne <?= $umbenennungAdresse ?> in Chrome, tippe auf das Menü und wähle „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.</p>
          </div>
          <div class="umbenennung-schritt" data-plattform="computer">
            <p class="fw-semibold mb-1">Computer</p>
            <p>Öffne <?= $umbenennungAdresse ?> in Chrome oder Edge und klicke in der Adressleiste auf das Symbol „Installieren“.</p>
          </div>
        </div>
        <details class="umbenennung-andere mb-3" data-umbenennung-andere hidden>
          <summary>Andere Geräte</summary>
          <div class="mt-2" data-umbenennung-andere-liste></div>
        </details>

        <?php if ($umbenennungNeueAdresse): ?>
        <h3 class="fs-headline mt-4 mb-2">Passkeys</h3>
        <p class="mb-0">Hast du dich mit einem Passkey angemeldet? Lege ihn unter <a href="<?= htmlspecialchars($baseUrl) ?>pages/passkeys.php">Profil → Passkeys</a> neu an, der alte gilt nur für die alte Adresse.</p>
        <?php endif; ?>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-primary" data-bs-dismiss="modal">Verstanden</button>
      </div>
    </div>
  </div>
</div>
<script src="<?= htmlspecialchars($baseUrl) ?>js/umbenennung.js?v=<?= @filemtime(__DIR__ . '/../js/umbenennung.js') ?: 1 ?>" defer></script>
