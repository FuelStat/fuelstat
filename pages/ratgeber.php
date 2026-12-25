<?php
// Ratgeber (#247): Übersicht der Artikel aus includes/ratgeber.php
include '../includes/session.php';
require_once __DIR__ . '/../includes/ratgeber.php';
include '../includes/header.php';
?>
<div class="container mt-4 mb-5 ratgeber">
    <h1 class="mb-2">Ratgeber</h1>
    <p class="lead mb-4">Verbrauch, Ladekosten und echte Kosten pro Kilometer: kurz erklärt, mit Rechenbeispielen.</p>
    <div class="row g-3">
        <?php foreach (ratgeberArtikel() as $slug => [$titel, $beschreibung]): ?>
        <div class="col-md-6">
            <a class="card h-100 border-0 shadow-sm text-decoration-none" href="<?= htmlspecialchars($baseUrl . 'pages/ratgeber-' . $slug . '.php') ?>">
                <div class="card-body">
                    <h2 class="h5"><?= htmlspecialchars($titel) ?></h2>
                    <p class="text-body-secondary mb-0"><?= htmlspecialchars($beschreibung) ?></p>
                </div>
            </a>
        </div>
        <?php endforeach; ?>
    </div>
</div>
<?php include '../includes/footer.php';
