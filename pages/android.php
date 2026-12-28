<?php
// Android-App installieren (Beta, APK von GitHub). Nur für Android-Geräte: alle anderen landen auf der Startseite.
// Nicht für die Suche (noindex, steht nicht in seoOeffentlicheSeiten und nicht in der Sitemap).
include '../includes/session.php';
require_once __DIR__ . '/../includes/android_app.php';

header('Vary: User-Agent');
header('X-Robots-Tag: noindex, nofollow');
if (!androidGeraet()) {
    header('Location: ../index.php', true, 302);
    exit;
}

include '../includes/header.php';
$download = androidAppDownload();
$name = appNameHtml();
$adresse = htmlspecialchars(umbenennungAdresse());
$eigenerServer = umbenennungAdresse() !== 'biazu.de';
?>
<div class="container mt-4 mb-5 rechtstext">
  <h1 class="mb-3"><?= $name ?> für Android</h1>
  <p class="lead">Tanken, Laden und Ausgaben erfassen, Verbrauch, Kosten und Termine im Blick, dazu Widgets, Kurzbefehle und Erinnerungen auf dem Handy. Kostenlos und noch in der Beta.</p>

  <p>
    <a class="btn btn-primary" href="<?= htmlspecialchars($download['url']) ?>" rel="noopener">
      <i class="fas fa-download" aria-hidden="true"></i>
      <?= $download['version'] !== null ? 'App herunterladen (Version ' . htmlspecialchars($download['version']) . ')' : 'App herunterladen' ?>
    </a>
  </p>

  <h2 class="h5 mt-4">So installierst du sie</h2>
  <ol>
    <li><strong>Herunterladen:</strong> Tippe auf „App herunterladen“. Android lädt eine Datei <code>biazu-…apk</code>.</li>
    <li><strong>Öffnen:</strong> Tippe auf die heruntergeladene Datei, z. B. in der Meldung des Browsers oder unter „Downloads“.</li>
    <li><strong>Erlauben:</strong> Fragt Android, ob dein Browser Apps installieren darf, tippe auf „Einstellungen“ und schalte „Aus dieser Quelle zulassen“ ein. Danach zurück und „Installieren“.</li>
    <li><strong>Anmelden:</strong> Öffne <?= $name ?> und melde dich mit deinem bisherigen Konto an. Deine Fahrzeuge und Einträge sind sofort da.<?php if ($eigenerServer): ?> Tippe vorher unten auf „Server“ und trage <strong><?= $adresse ?></strong> ein.<?php endif; ?></li>
  </ol>

  <h2 class="h5 mt-4">Warum nicht aus dem Play Store?</h2>
  <p><?= $name ?> kommt in den Play Store, sobald die Beta weit genug ist. Bis dahin gibt es sie direkt vom Entwickler auf GitHub. Neue Versionen meldet die App selbst; sie installieren sich über die alte, deine Anmeldung bleibt.</p>

  <h2 class="h5 mt-4">Gut zu wissen</h2>
  <ul>
    <li>Nötig ist Android 11 oder neuer.</li>
    <li>Hast du eine ältere Version der App aus dem Dezember 2026 (0.2.0), installiere die neue zusätzlich, melde dich an und lösche danach die alte.</li>
    <li>Alle Versionen und Änderungen stehen auf <a href="<?= htmlspecialchars(ANDROID_APP_RELEASES) ?>" rel="noopener">GitHub</a>.</li>
  </ul>
</div>
<?php include '../includes/footer.php'; ?>
