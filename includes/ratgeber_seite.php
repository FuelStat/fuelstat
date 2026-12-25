<?php
// Darstellung eines Ratgeber-Artikels (#247). Erwartet: $ratgeberSlug (Schlüssel aus ratgeberArtikel())
require_once __DIR__ . '/ratgeber.php';
$artikel = ratgeberArtikel()[$ratgeberSlug];
[$rTitel, , $rDatum, $rAntwort, $rAbschnitte] = $artikel;
include __DIR__ . '/header.php';
echo ratgeberStrukturDaten($ratgeberSlug, $baseUrl);
?>
<div class="container mt-4 mb-5 ratgeber">
    <nav aria-label="Brotkrümel" class="small mb-3"><a href="<?= htmlspecialchars($baseUrl) ?>pages/ratgeber.php">Ratgeber</a></nav>
    <article>
        <h1 class="mb-2"><?= htmlspecialchars($rTitel) ?></h1>
        <p class="small text-body-secondary mb-4">Zuletzt geprüft am <time datetime="<?= htmlspecialchars($rDatum) ?>"><?= date('d.m.Y', strtotime($rDatum)) ?></time></p>
        <div class="ratgeber-antwort mb-4"><?= $rAntwort ?></div>
        <?php foreach ($rAbschnitte as [$frage, $html]): ?>
        <section class="mb-4">
            <h2 class="h4"><?= htmlspecialchars($frage) ?></h2>
            <?= $html ?>
        </section>
        <?php endforeach; ?>
    </article>
    <aside class="ratgeber-weiter mt-5" aria-label="Weitere Ratgeber">
        <h2 class="h5">Weitere Ratgeber</h2>
        <ul>
            <?php foreach (ratgeberArtikel() as $slug => $a): if ($slug === $ratgeberSlug) continue; ?>
            <li><a href="<?= htmlspecialchars($baseUrl . 'pages/ratgeber-' . $slug . '.php') ?>"><?= htmlspecialchars($a[0]) ?></a></li>
            <?php endforeach; ?>
        </ul>
        <?php if (!isApiAuthenticated()): ?>
        <p class="mt-3"><a class="btn btn-primary" href="<?= htmlspecialchars($baseUrl) ?>pages/register.php">Kostenlos registrieren</a></p>
        <?php endif; ?>
    </aside>
</div>
<?php include __DIR__ . '/footer.php';
