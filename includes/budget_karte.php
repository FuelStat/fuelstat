<?php
// Budget und Kostenprognose (#80) aus GET /vehicles/:id/budget. Die API rechnet Ist, Budget und Prognose; hier wird nur
// dargestellt. Festlegen darf nur der Besitzer (Formular unten, pages/budget_speichern.php).
// Erwartet: $budgetStand (Antwort der API), $fahrzeug_id, $istBesitzer
$bz = fn($wert, int $stellen = 2) => number_format((float)$wert, $stellen, ',', '.');
$b = $budgetStand['budget'] ?? null;
$m = $budgetStand['month'];
$j = $budgetStand['year'];
$p = $budgetStand['forecast'];
$monatsNamen = [1 => 'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
$monatName = $monatsNamen[(int)substr($m['period'], 5, 2)] ?? $m['period'];
$statusKlasse = fn(?string $s) => match ($s) { 'over' => 'bg-danger', 'near' => 'bg-warning', 'ok' => 'bg-success', default => 'bg-secondary' };
$statusText = fn(?string $s) => match ($s) { 'over' => 'überschritten', 'near' => 'fast erreicht', 'ok' => 'im Rahmen', default => '' };
$balken = function (float $ist, ?float $soll, ?string $status, string $label) use ($statusKlasse, $statusText, $bz) {
    if (!$soll) return '';
    $anteil = (int)min(100, round($ist / $soll * 100));
    return '<div class="progress mt-2" style="height: 6px;" role="progressbar" aria-label="' . htmlspecialchars($label) . '" aria-valuenow="' . $anteil
        . '" aria-valuemin="0" aria-valuemax="100" aria-valuetext="' . $bz($ist) . ' € von ' . $bz($soll) . ' €, ' . $statusText($status) . '">'
        . '<div class="progress-bar ' . $statusKlasse($status) . '" style="width: ' . $anteil . '%"></div></div>';
};
$posten = array_values(array_filter($p['items'] ?? [], fn($x) => $x['amount'] !== null || $x['due_date'] !== null));
$basisText = ['previous_year' => 'wie im Vorjahr', 'average' => 'Ø der letzten Monate', 'average_12_months' => 'Ø der letzten 12 Monate', 'due' => 'fällig', 'overdue' => 'überfällig', 'none' => ''];
?>
<div class="card border-0 shadow-sm mb-4" id="budget">
    <div class="card-header bg-transparent py-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
        <h3 class="h6 mb-0"><i class="fas fa-piggy-bank text-primary me-2" aria-hidden="true"></i>Budget und Prognose <?= (int)$j['period'] ?></h3>
        <?php if ($istBesitzer): ?>
        <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="collapse" data-bs-target="#budgetFormular" aria-expanded="false" aria-controls="budgetFormular">
            <i class="fas fa-pen me-1" aria-hidden="true"></i><?= $b ? 'Budget ändern' : 'Budget festlegen' ?>
        </button>
        <?php endif; ?>
    </div>
    <div class="card-body">
        <div class="kennzahl-raster kennzahl-raster-weit mb-3">
            <?php if ($m['budget'] !== null): ?>
            <div><div class="kennzahl">
                <div class="fs-label"><?= htmlspecialchars($monatName) ?></div>
                <div class="kennzahl-wert"><?= $bz($m['actual']) ?> <small class="fw-normal text-nowrap">von <?= $bz($m['budget'], 0) ?>&nbsp;€</small></div>
                <div class="small <?= $m['status'] === 'over' ? 'text-danger-emphasis fw-semibold' : 'text-body-secondary' ?>"><?= (int)$m['percent'] ?> %, <?= $statusText($m['status']) ?></div>
                <?= $balken((float)$m['actual'], (float)$m['budget'], $m['status'], 'Budget im ' . $monatName) ?>
            </div></div>
            <div><div class="kennzahl">
                <div class="fs-label">Bisher <?= (int)$j['period'] ?></div>
                <div class="kennzahl-wert"><?= $bz($j['actual']) ?> <small class="fw-normal text-nowrap">von <?= $bz($j['budget'], 0) ?>&nbsp;€</small></div>
                <div class="small text-body-secondary"><?= (int)$j['percent'] ?> % des Jahresbudgets</div>
                <?= $balken((float)$j['actual'], (float)$j['budget'], $j['status'], 'Jahresbudget') ?>
            </div></div>
            <?php else: ?>
            <div><div class="kennzahl">
                <div class="fs-label">Bisher <?= (int)$j['period'] ?></div>
                <div class="kennzahl-wert"><?= $bz($j['actual']) ?> <small class="fw-normal">€</small></div>
                <div class="small text-body-secondary">davon <?= $bz($m['actual']) ?> € im <?= htmlspecialchars($monatName) ?></div>
            </div></div>
            <?php endif; ?>
            <div><div class="kennzahl">
                <div class="fs-label">Prognose bis 31.12.</div>
                <div class="kennzahl-wert"><?= $bz($p['total']) ?> <small class="fw-normal">€</small></div>
                <div class="small <?= !empty($p['exceedsBudget']) ? 'text-danger-emphasis fw-semibold' : 'text-body-secondary' ?>">
                    <?php if ($p['exceedsBudget'] === true): ?>voraussichtlich <?= $bz($p['overBy']) ?> € über dem Budget
                    <?php elseif ($p['exceedsBudget'] === false): ?>voraussichtlich im Budget
                    <?php else: ?>noch <?= $bz($p['expected']) ?> € erwartet<?php endif; ?>
                </div>
            </div></div>
        </div>

        <?php $mitGruppe = array_values(array_filter($m['byGroup'], fn($g) => $g['budget'] !== null)); ?>
        <?php if ($mitGruppe): ?>
        <h4 class="h6 small text-body-secondary mb-2">Je Kostengruppe im <?= htmlspecialchars($monatName) ?></h4>
        <ul class="list-unstyled small mb-3">
            <?php foreach ($mitGruppe as $g): ?>
            <li class="mb-2">
                <div class="d-flex justify-content-between gap-2">
                    <span><?= htmlspecialchars($g['name']) ?></span>
                    <span class="text-nowrap<?= $g['status'] === 'over' ? ' text-danger-emphasis fw-semibold' : '' ?>"><?= $bz($g['actual']) ?> von <?= $bz($g['budget'], 0) ?>&nbsp;€<?= $g['status'] === 'over' ? ', überschritten' : '' ?></span>
                </div>
                <?= $balken((float)$g['actual'], (float)$g['budget'], $g['status'], $g['name']) ?>
            </li>
            <?php endforeach; ?>
        </ul>
        <?php endif; ?>

        <?php if (!$b): ?>
        <p class="small text-body-secondary mb-2">Leg ein Budget je Monat fest, dann siehst du hier, ob du im Rahmen bleibst. Der Monatsbericht nennt den Stand.</p>
        <?php endif; ?>

        <?php if ($posten): ?>
        <details class="small">
            <summary class="text-body-secondary">So entsteht die Prognose</summary>
            <ul class="list-unstyled mt-2 mb-1">
                <li class="d-flex justify-content-between gap-2"><span>Bisher in <?= (int)$j['period'] ?></span><span class="text-nowrap"><?= $bz($p['actual']) ?> €</span></li>
                <?php foreach ($posten as $x): ?>
                <li class="d-flex justify-content-between gap-2">
                    <span><?= htmlspecialchars($x['label']) ?><?= $x['due_date'] ? ', ' . date('d.m.', strtotime($x['due_date'])) : '' ?><?= ($basisText[$x['basis']] ?? '') !== '' ? ' <span class="text-body-secondary">(' . $basisText[$x['basis']] . ')</span>' : '' ?></span>
                    <span class="text-nowrap"><?= $x['amount'] !== null ? $bz($x['amount']) . ' €' : '<span class="text-body-secondary">Betrag unbekannt</span>' ?></span>
                </li>
                <?php endforeach; ?>
            </ul>
            <p class="text-body-secondary mb-0">Werkstatt und Reparaturen ohne Termin lassen sich nicht vorhersagen und zählen nicht mit.</p>
        </details>
        <?php endif; ?>

        <?php if ($istBesitzer): ?>
        <div class="collapse mt-3" id="budgetFormular">
            <form method="post" action="../pages/budget_speichern.php" class="border-top pt-3">
                <input type="hidden" name="csrf_token" value="<?= htmlspecialchars(csrfToken()) ?>">
                <input type="hidden" name="fahrzeug_id" value="<?= htmlspecialchars($fahrzeug_id) ?>">
                <label class="form-label" for="budgetGesamt">Budget je Monat, gesamt</label>
                <div class="input-group mb-3" style="max-width: 16rem;">
                    <input type="number" class="form-control" id="budgetGesamt" name="monthly_total" min="0" max="100000" step="1" inputmode="decimal" value="<?= $b && $b['monthlyTotal'] !== null ? htmlspecialchars((string)$b['monthlyTotal']) : '' ?>">
                    <span class="input-group-text">€</span>
                </div>
                <details class="mb-3">
                    <summary class="small">Je Kostengruppe (optional)</summary>
                    <div class="row g-2 mt-1">
                        <?php foreach ($m['byGroup'] as $g): $wert = $b['byGroup'][$g['key']] ?? null; ?>
                        <div class="col-sm-6 col-lg-4">
                            <label class="form-label small" for="budget_<?= htmlspecialchars($g['key']) ?>"><?= htmlspecialchars($g['name']) ?></label>
                            <div class="input-group input-group-sm">
                                <input type="number" class="form-control" id="budget_<?= htmlspecialchars($g['key']) ?>" name="by_group[<?= htmlspecialchars($g['key']) ?>]" min="0" max="100000" step="1" inputmode="decimal" value="<?= $wert !== null ? htmlspecialchars((string)$wert) : '' ?>">
                                <span class="input-group-text">€</span>
                            </div>
                        </div>
                        <?php endforeach; ?>
                    </div>
                </details>
                <div class="d-flex flex-wrap gap-2">
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fas fa-save me-1" aria-hidden="true"></i>Speichern</button>
                    <?php if ($b): ?>
                    <button type="submit" name="entfernen" value="1" class="btn btn-outline-danger btn-sm" data-confirm="Budget für dieses Fahrzeug entfernen?">Budget entfernen</button>
                    <?php endif; ?>
                </div>
            </form>
        </div>
        <?php endif; ?>
    </div>
</div>
