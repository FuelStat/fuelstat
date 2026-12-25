<?php
include '../includes/session.php';
require_once __DIR__ . '/../includes/api_helpers.php';
require_once __DIR__ . '/../includes/functions.php';
if (!isApiAuthenticated()) {
    header('Location: login.php');
    exit;
}

$api = getApiClient();
try {
    $ich = $api->getWhoAmI();
} catch (Throwable $e) {
    $ich = [];
}
if (empty($ich['is_admin'])) {
    http_response_code(403);
    die('Kein Zugriff. Admins werden über ADMIN_USER_IDS in der Backend-.env festgelegt.');
}

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $zielId = trim($_POST['user_id'] ?? '');
    $aktion = $_POST['aktion'] ?? '';
    try {
        // Beta-Status und Feedback betreffen auch das eigene Konto
        if ($aktion === 'beta') {
            $api->putUserBeta($zielId, !empty($_POST['wert']));
            header('Location: admin.php');
            exit;
        }
        if ($aktion === 'tarif') {
            $bis = trim($_POST['plan_until'] ?? '');
            $api->putUserPlan($zielId, (string)($_POST['plan'] ?? 'free'), $bis !== '' ? $bis . 'T23:59:59' : null);
            header('Location: admin.php');
            exit;
        }
        // Tarif für mehrere ausgewählte Benutzer auf einmal
        if ($aktion === 'tarif_sammel') {
            $ids = array_values(array_filter(array_map('strval', (array)($_POST['user_ids'] ?? []))));
            if (!$ids) {
                throw new RuntimeException('Bitte mindestens einen Benutzer auswählen.');
            }
            $bis = trim($_POST['plan_until'] ?? '');
            $plan = (string)($_POST['plan'] ?? 'plus');
            $ergebnis = $api->putPlans($ids, $plan, $bis !== '' ? $bis . 'T23:59:59' : null);
            $_SESSION['success_message'] = sprintf('Tarif %s für %d Benutzer gesetzt.', tarifNamen()[$plan] ?? $plan, (int)($ergebnis['updated'] ?? 0));
            header('Location: admin.php');
            exit;
        }
        if ($aktion === 'feedback') {
            $api->patchFeedback(trim($_POST['feedback_id'] ?? ''), !empty($_POST['wert']));
            header('Location: admin.php#feedback');
            exit;
        }
        if ($zielId === ($ich['id'] ?? '')) {
            throw new RuntimeException('Das eigene Konto bitte über die Einstellungen verwalten.');
        }
        if (($_POST['aktion'] ?? '') === 'abmelden') {
            $api->revokeAllTokens($zielId);
            $_SESSION['success_message'] = 'Benutzer wurde auf allen Geräten abgemeldet.';
        } elseif (($_POST['aktion'] ?? '') === 'loeschen') {
            $api->deleteUser($zielId);
            $_SESSION['success_message'] = 'Benutzer gelöscht.';
        }
        header('Location: admin.php');
        exit;
    } catch (Throwable $e) {
        $error = fehlerText($e);
    }
}

// Filter „aktiv in den letzten n Tagen“ (Anmeldung oder Nutzung der App); die API filtert und zählt
$aktivTage = filter_input(INPUT_GET, 'aktiv', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 365]]) ?: null;
try {
    $benutzer = $api->getUsers();
    $angezeigt = $aktivTage ? $api->getUsers($aktivTage) : $benutzer;
} catch (Throwable $e) {
    $benutzer = $angezeigt = [];
    $error = fehlerText($e);
}
$zeitraumTage = (int)($angezeigt[0]['entries_recent_days'] ?? ($aktivTage ?? 30));
$zeitraumText = $zeitraumTage === 1 ? 'den letzten 24 Stunden' : 'den letzten ' . $zeitraumTage . ' Tagen';
// Registrierungen (#198): Hinweis, wenn die Grenze je Stunde Mails zurückgehalten hat
try {
    $registrierung = $api->getRegistrationStatus();
} catch (Throwable $e) {
    $registrierung = null;
}
// Betrieb (#126): Anfragen, Fehler, Antwortzeiten, Tankerkönig und Open Charge Map
try {
    $betrieb = $api->getMetrics();
} catch (Throwable $e) {
    $betrieb = null;
}
try {
    $feedback = $api->getFeedback();
} catch (Throwable $e) {
    $feedback = [];
}
$betaAnzahl = count(array_filter($benutzer, fn($u) => !empty($u['beta_tester'])));
// Aktiv = in den letzten 7 Tagen angemeldet oder etwas eingetragen
$zuletzt = fn($u) => max(strtotime($u['last_seen_at'] ?? '') ?: 0, strtotime($u['last_entry_at'] ?? '') ?: 0);
$aktivAnzahl = count(array_filter($benutzer, fn($u) => $zuletzt($u) >= strtotime('-7 days')));

/** Zeitpunkt kurz und lesbar: "heute 14:05", "gestern", "vor 5 Tagen", sonst Datum; Tooltip mit genauer Zeit */
function zeitpunkt(?string $wert): string
{
    $ts = $wert ? strtotime($wert) : false;
    if (!$ts) {
        return '<span class="text-body-secondary">' . leerWert() . '</span>';
    }
    $tage = (int)floor((strtotime('today') - strtotime(date('Y-m-d', $ts))) / 86400);
    $text = match (true) {
        $tage <= 0 => 'heute ' . date('H:i', $ts),
        $tage === 1 => 'gestern',
        $tage < 30 => 'vor ' . $tage . ' Tagen',
        default => date('d.m.Y', $ts),
    };
    $farbe = $tage < 7 ? '' : ($tage < 30 ? ' text-body-secondary' : ' text-danger-emphasis');
    return '<span class="text-nowrap' . $farbe . '" title="' . date('d.m.Y H:i', $ts) . '">' . $text . '</span>';
}
$offenAnzahl = count(array_filter($feedback, fn($f) => empty($f['done'])));
$artInfo = [
    'fehler' => ['fa-bug', 'danger', 'Fehler'],
    'idee' => ['fa-lightbulb', 'warning', 'Idee'],
    'lob' => ['fa-heart', 'success', 'Lob'],
    'sonstiges' => ['fa-comment', 'secondary', 'Sonstiges'],
];

include '../includes/header.php';
?>
<div class="container mt-5">
    <h2><i class="fas fa-users-cog me-2"></i>Benutzerverwaltung</h2>
    <?php $heute = $betrieb['periods']['today'] ?? null; ?>
    <div class="kennzahl-raster kennzahl-raster-4 my-3">
        <div><div class="kennzahl auf-seite"><div>Benutzer</div><div class="kennzahl-wert"><?= count($benutzer) ?></div><div><?= $betaAnzahl ?> Beta-Tester</div></div></div>
        <div><a class="kennzahl auf-seite text-decoration-none" href="?aktiv=7"><div>Aktiv in 7 Tagen</div><div class="kennzahl-wert"><?= $aktivAnzahl ?></div><div>angemeldet oder eingetragen</div></a></div>
        <div><a class="kennzahl auf-seite text-decoration-none" href="#feedback"><div>Offenes Feedback</div><div class="kennzahl-wert"><?= $offenAnzahl ?></div><div><?= count($feedback) ?> insgesamt</div></a></div>
        <div><a class="kennzahl auf-seite text-decoration-none" href="#betrieb"><div>Anfragen heute</div><div class="kennzahl-wert"><?= $heute ? number_format((int)$heute['requests'], 0, ',', '.') : leerWert() ?></div><div class="<?= !empty($heute['server_errors']) ? 'text-danger-emphasis fw-semibold' : '' ?>"><?= $heute ? (int)$heute['server_errors'] . ' Serverfehler' : 'Statistik nicht erreichbar' ?></div></a></div>
    </div>
    <?php if ($error): ?>
        <div class="alert alert-danger"><?= htmlspecialchars($error) ?></div>
    <?php endif; ?>
    <?php if ($registrierung): ?>
        <p class="small text-body-secondary">Registrierungen: <?= (int)$registrierung['pendingRegistrations'] ?> offen (Link noch nicht geöffnet), <?= (int)$registrierung['unverifiedAccounts'] ?> unbestätigte Konten · <?= (int)$registrierung['mailsLastHour'] ?> von höchstens <?= (int)$registrierung['mailsPerHourLimit'] ?> Registrierungsmails in der letzten Stunde</p>
        <?php if (!empty($registrierung['blockedLast24h'])): ?>
            <div class="alert alert-warning" role="status">
                <strong>Registrierungsmails zurückgehalten.</strong> In den letzten 24 Stunden wurde die Grenze von <?= (int)$registrierung['mailsPerHourLimit'] ?> Mails je Stunde erreicht. Zurückgehaltene Mails: <?= (int)$registrierung['blockedLast24h'] ?>, zuletzt <?= zeitpunkt($registrierung['lastBlockedAt'] ?? null) ?>. Das kann ein Angriff auf den Mailserver sein. Die Grenze steht in <code>REGISTER_MAILS_PER_HOUR</code> in <code>infra/.env</code>.
            </div>
        <?php endif; ?>
    <?php endif; ?>
    <!-- Tarif für mehrere Benutzer: Häkchen in der Tabelle setzen, dann hier Tarif wählen -->
    <form method="post" id="tarifSammel" class="d-flex flex-wrap gap-2 align-items-center mb-3 p-2 rounded bg-body-tertiary"
          data-confirm="Tarif für {anzahl} Benutzer setzen?" data-confirm-anzahl=".tarif-auswahl:checked">
        <input type="hidden" name="aktion" value="tarif_sammel">
        <span class="small text-body-secondary">Tarif für <strong id="tarifAnzahl">0</strong> ausgewählte Benutzer:</span>
        <select name="plan" class="form-select form-select-sm w-auto" aria-label="Tarif für ausgewählte Benutzer">
            <?php foreach (tarifNamen() as $wert => $name): ?>
                <option value="<?= $wert ?>" <?= $wert === 'plus' ? 'selected' : '' ?>><?= $name ?></option>
            <?php endforeach; ?>
        </select>
        <input type="date" name="plan_until" class="form-control form-control-sm w-auto" aria-label="Gültig bis (leer = unbefristet)" title="Gültig bis (leer = unbefristet)">
        <button class="btn btn-sm btn-primary" id="tarifSammelKnopf" disabled>Tarif setzen</button>
        <?php if (empty($ich['limitsEnabled'])): ?>
            <span class="small text-body-secondary">Grenzen sind noch nicht aktiv (<code>PLAN_LIMITS_ENABLED</code>), bis dahin haben alle den vollen Umfang.</span>
        <?php endif; ?>
    </form>
    <form method="get" class="d-flex flex-wrap gap-2 align-items-center mb-2" role="search" aria-label="Benutzer filtern">
        <label class="small" for="aktivFilter">Aktiv in den letzten</label>
        <select id="aktivFilter" name="aktiv" class="form-select form-select-sm w-auto" data-auto-submit>
            <option value="">allen Zeiten</option>
            <?php foreach ([1, 3, 7, 14, 30, 90] as $t): ?>
                <option value="<?= $t ?>" <?= $aktivTage === $t ? 'selected' : '' ?>><?= $t === 1 ? '24 Stunden' : $t . ' Tagen' ?></option>
            <?php endforeach; ?>
            <?php if ($aktivTage && !in_array($aktivTage, [1, 3, 7, 14, 30, 90], true)): ?>
                <option value="<?= $aktivTage ?>" selected><?= $aktivTage ?> Tagen</option>
            <?php endif; ?>
        </select>
        <noscript><button class="btn btn-sm btn-outline-secondary">Filtern</button></noscript>
        <span class="small text-body-secondary" role="status"><?= $aktivTage ? count($angezeigt) . ' von ' . count($benutzer) . ' Benutzern' : count($benutzer) . ' Benutzer' ?></span>
    </form>
    <?php if ($aktivTage && !$angezeigt && !$error): ?>
        <p class="text-body-secondary">In den letzten <?= $aktivTage === 1 ? '24 Stunden' : $aktivTage . ' Tagen' ?> war niemand angemeldet. <a href="admin.php">Filter zurücksetzen</a></p>
    <?php endif; ?>
    <div class="table-responsive">
        <table class="table align-middle tabelle-als-liste">
            <thead>
                <tr>
                    <th><input class="form-check-input" type="checkbox" id="tarifAlle" aria-label="Alle Benutzer auswählen" title="Alle auswählen"></th>
                    <th>E-Mail</th><th>Benutzername</th>
                    <th class="text-end">Fahrzeuge</th>
                    <th class="text-end" title="Selbst erfasste Tank- und Ladevorgänge, Fahrten und Ausgaben (auch per Import); darunter die Anzahl aus <?= $zeitraumText ?>">Einträge</th>
                    <th title="Zuletzt die App benutzt (wird höchstens stündlich aktualisiert)">Zuletzt aktiv</th>
                    <th>Letzter Login</th>
                    <th title="Wann zuletzt eine Tankfüllung, Ladung oder Ausgabe erfasst wurde (auch per Import)">Letzter Eintrag</th>
                    <th>Zwei-Faktor</th><th>Beta-Tester</th>
                    <th title="Tarif und optionales Ablaufdatum<?= empty($ich['limitsEnabled']) ? '. Grenzen sind noch nicht aktiv (PLAN_LIMITS_ENABLED), alle haben den vollen Umfang.' : '' ?>">Tarif</th>
                    <th>Registriert</th><th></th>
                </tr>
            </thead>
            <tbody>
            <?php foreach ($angezeigt as $u): $istIch = ($u['id'] ?? '') === ($ich['id'] ?? ''); ?>
                <tr>
                    <td class="liste-ohne-titel"><input class="form-check-input tarif-auswahl" type="checkbox" name="user_ids[]" form="tarifSammel" value="<?= htmlspecialchars($u['id']) ?>" aria-label="<?= htmlspecialchars($u['email'] ?? '') ?> auswählen"></td>
                    <td data-label="E-Mail" class="liste-titel"><?= htmlspecialchars($u['email'] ?? '') ?><?= $istIch ? ' <span class="badge text-bg-primary">Du</span>' : '' ?></td>
                    <td data-label="Benutzername"><?= htmlspecialchars($u['username'] ?? '') ?></td>
                    <td data-label="Fahrzeuge" class="text-end"><?= (int)($u['vehicle_count'] ?? 0) ?></td>
                    <?php $tl = (int)($u['fillup_count'] ?? 0); $fa = (int)($u['trip_count'] ?? 0); $au = (int)($u['expense_count'] ?? 0); $neu = (int)($u['entries_recent'] ?? 0); ?>
                    <td data-label="Einträge" class="text-end text-nowrap" title="<?= $tl ?> Tank- und Ladevorgänge, <?= $fa ?> Fahrten, <?= $au ?> Ausgaben; <?= $neu ?> in <?= $zeitraumText ?>">
                        <span><?= number_format($tl + $fa + $au, 0, ',', '.') ?>
                        <span class="d-block small <?= $neu ? 'text-success-emphasis' : 'text-body-secondary' ?>"><?= $neu ? '+' . $neu : leerWert() ?> <span class="visually-hidden">in <?= $zeitraumText ?></span></span></span>
                    </td>
                    <td data-label="Zuletzt aktiv"><?= zeitpunkt($u['last_seen_at'] ?? null) ?></td>
                    <td data-label="Letzter Login"><?= zeitpunkt($u['last_login_at'] ?? null) ?></td>
                    <td data-label="Letzter Eintrag"><?= zeitpunkt($u['last_entry_at'] ?? null) ?></td>
                    <td data-label="Zwei-Faktor"><?= !empty($u['mfa_enabled']) ? '<i class="fas fa-check text-success"></i>' : leerWert() ?></td>
                    <td data-label="Beta-Tester">
                        <form method="post" class="form-check form-switch mb-0">
                            <input type="hidden" name="aktion" value="beta">
                            <input type="hidden" name="user_id" value="<?= htmlspecialchars($u['id']) ?>">
                            <input type="hidden" name="wert" value="<?= empty($u['beta_tester']) ? '1' : '' ?>">
                            <input class="form-check-input" type="checkbox" role="switch" aria-label="Beta-Tester" data-auto-submit <?= !empty($u['beta_tester']) ? 'checked' : '' ?>>
                        </form>
                    </td>
                    <td data-label="Tarif">
                        <form method="post" class="d-flex gap-1 align-items-center mb-0">
                            <input type="hidden" name="aktion" value="tarif">
                            <input type="hidden" name="user_id" value="<?= htmlspecialchars($u['id']) ?>">
                            <!-- Speichert direkt beim Ändern -->
                            <select name="plan" class="form-select form-select-sm w-auto" aria-label="Tarif" data-auto-submit>
                                <?php foreach (tarifNamen() as $wert => $name): ?>
                                    <option value="<?= $wert ?>" <?= ($u['plan'] ?? 'free') === $wert ? 'selected' : '' ?>><?= $name ?></option>
                                <?php endforeach; ?>
                            </select>
                            <input type="date" name="plan_until" class="form-control form-control-sm w-auto" aria-label="Tarif gültig bis (leer = unbefristet)" title="Gültig bis (leer = unbefristet)"
                                   value="<?= !empty($u['plan_until']) ? htmlspecialchars(date('Y-m-d', strtotime($u['plan_until']))) : '' ?>" data-auto-submit>
                        </form>
                    </td>
                    <td data-label="Registriert"><?= isset($u['created_at']) ? date('d.m.Y', strtotime($u['created_at'])) : '' ?></td>
                    <td class="text-end liste-ohne-titel liste-aktionen">
                        <?php if (!$istIch): ?>
                        <form method="post" class="d-inline" data-confirm="Diesen Benutzer auf allen Geräten abmelden?">
                            <input type="hidden" name="user_id" value="<?= htmlspecialchars($u['id']) ?>">
                            <button name="aktion" value="abmelden" class="btn btn-sm btn-outline-secondary" title="Abmelden"><i class="fas fa-sign-out-alt"></i></button>
                        </form>
                        <form method="post" class="d-inline" data-confirm="Benutzer <?= htmlspecialchars($u['email'] ?? '') ?> mit allen Daten löschen?">
                            <input type="hidden" name="user_id" value="<?= htmlspecialchars($u['id']) ?>">
                            <button name="aktion" value="loeschen" class="btn btn-sm btn-outline-danger" title="Löschen"><i class="fas fa-trash"></i></button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>

    <h3 class="h4 mt-5 mb-3" id="betrieb"><i class="fas fa-gauge-high me-2"></i>Betrieb</h3>
    <?php if (!$betrieb): ?>
        <p class="text-body-secondary">Die Statistik ist gerade nicht erreichbar. Lade die Seite in einer Minute neu.</p>
    <?php else:
        $zahl = fn($n) => number_format((int)$n, 0, ',', '.');
        $ms = fn($v) => $v === null ? leerWert() : $zahl($v) . ' ms';
        $zeitraeume = ['today' => 'Heute', 'week' => 'Diese Woche', 'month' => 'Dieser Monat', 'total' => 'Insgesamt'];
        $dienste = ['tankerkoenig' => 'Tankerkönig', 'openchargemap' => 'Open Charge Map'];
    ?>
        <div class="table-responsive">
            <table class="table table-sm align-middle">
                <caption class="small">Anfragen an die API (Tage in Europe/Berlin). p95: 95 % der Anfragen waren höchstens so langsam.</caption>
                <thead><tr><th>Zeitraum</th><th class="text-end">Anfragen</th><th class="text-end">Erfolgreich</th><th class="text-end">4xx</th><th class="text-end">429</th><th class="text-end">5xx</th><th class="text-end">Mittel</th><th class="text-end">p95</th></tr></thead>
                <tbody>
                <?php foreach ($zeitraeume as $k => $name): $z = $betrieb['periods'][$k] ?? []; ?>
                    <tr>
                        <th scope="row" class="fw-normal"><?= $name ?></th>
                        <td class="text-end"><?= $zahl($z['requests'] ?? 0) ?></td>
                        <td class="text-end"><?= $zahl($z['success'] ?? 0) ?></td>
                        <td class="text-end"><?= $zahl($z['client_errors'] ?? 0) ?></td>
                        <td class="text-end"><?= $zahl($z['rate_limited'] ?? 0) ?></td>
                        <td class="text-end<?= !empty($z['server_errors']) ? ' text-danger-emphasis fw-semibold' : '' ?>"><?= $zahl($z['server_errors'] ?? 0) ?></td>
                        <td class="text-end"><?= $ms($z['avg_ms'] ?? null) ?></td>
                        <td class="text-end"><?= $ms($z['p95_ms'] ?? null) ?></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <p class="small text-body-secondary">
            Letzte erfolgreiche Anfrage: <?= zeitpunkt($betrieb['last_success']['at'] ?? null) ?>.
            Letzter Fehler: <?php if (!empty($betrieb['last_error'])): $f = $betrieb['last_error']; ?>
                <?= zeitpunkt($f['at']) ?>, <code><?= htmlspecialchars($f['route'] ?? '') ?></code>, Status <?= (int)$f['status'] ?><?= !empty($f['error']) ? ', <code>' . htmlspecialchars($f['error']) . '</code>' : '' ?>.
            <?php else: ?><?= leerWert() ?>.<?php endif; ?>
        </p>
        <div class="row g-4">
            <div class="col-lg-7">
                <h4 class="h6">Häufigste Routen (dieser Monat)</h4>
                <div class="table-responsive">
                    <table class="table table-sm align-middle small">
                        <thead><tr><th>Route</th><th class="text-end">Heute</th><th class="text-end">Monat</th><th class="text-end">Fehler</th><th class="text-end">p95</th></tr></thead>
                        <tbody>
                        <?php foreach (array_slice($betrieb['routes'] ?? [], 0, 15) as $r): $fehler = (int)$r['client_errors'] + (int)$r['rate_limited'] + (int)$r['server_errors']; ?>
                            <tr>
                                <td><code><?= htmlspecialchars($r['route']) ?></code></td>
                                <td class="text-end"><?= $zahl($r['today']) ?></td>
                                <td class="text-end"><?= $zahl($r['requests']) ?></td>
                                <td class="text-end<?= !empty($r['server_errors']) ? ' text-danger-emphasis' : '' ?>"><?= $fehler ? $zahl($fehler) : leerWert() ?></td>
                                <td class="text-end"><?= $ms($r['p95_ms']) ?></td>
                            </tr>
                        <?php endforeach; ?>
                        <?php if (empty($betrieb['routes'])): ?><tr><td colspan="5" class="text-body-secondary">Noch keine Anfragen gezählt.</td></tr><?php endif; ?>
                        </tbody>
                    </table>
                </div>
            </div>
            <div class="col-lg-5">
                <h4 class="h6">Clients (dieser Monat)</h4>
                <ul class="list-unstyled small">
                    <?php foreach ($betrieb['clients'] ?? [] as $c): ?>
                        <li><?= htmlspecialchars(['web' => 'Web-App', 'sonstige' => 'Sonstige'][$c['client']] ?? $c['client']) ?>: <?= $zahl($c['requests']) ?> (heute <?= $zahl($c['today']) ?>)</li>
                    <?php endforeach; ?>
                </ul>
                <h4 class="h6">Meiste Anfragen heute</h4>
                <ol class="small ps-3">
                    <?php foreach ($betrieb['top_accounts'] ?? [] as $a): ?>
                        <li><?= htmlspecialchars($a['email']) ?>: <?= $zahl($a['requests']) ?></li>
                    <?php endforeach; ?>
                    <?php if (empty($betrieb['top_accounts'])): ?><li class="list-unstyled text-body-secondary">Heute noch keine Anfragen angemeldeter Konten.</li><?php endif; ?>
                </ol>
            </div>
        </div>
        <h4 class="h6 mt-3">Externe Dienste</h4>
        <div class="table-responsive">
            <table class="table table-sm align-middle small">
                <caption>Aufrufe zählen ohne Cache-Treffer. Das Tages-Kontingent steht in <code>TANKERKOENIG_DAILY_LIMIT</code> und <code>OCM_DAILY_LIMIT</code> in <code>infra/.env</code>.</caption>
                <thead><tr><th>Dienst</th><th class="text-end">Heute</th><th class="text-end">Kontingent</th><th class="text-end">Cache</th><th class="text-end">Fehler heute</th><th class="text-end">Monat</th><th class="text-end">p95</th><th>Zuletzt ok</th><th>Letzter Fehler</th></tr></thead>
                <tbody>
                <?php foreach ($betrieb['external'] ?? [] as $d): $h = $d['today']; $fehlerHeute = (int)$h['timeout'] + (int)$h['http_error'] + (int)$h['invalid'] + (int)$h['quota_exhausted']; $prozent = $d['quota_used_percent']; ?>
                    <tr>
                        <th scope="row" class="fw-normal"><?= $dienste[$d['service']] ?? htmlspecialchars($d['service']) ?></th>
                        <td class="text-end"><?= $zahl($h['calls']) ?></td>
                        <td class="text-end<?= $prozent !== null && $prozent >= 80 ? ' text-danger-emphasis fw-semibold' : '' ?>"><?= $d['daily_limit'] ? $prozent . ' % von ' . $zahl($d['daily_limit']) : leerWert() ?></td>
                        <td class="text-end"><?= $zahl($h['cache_hits']) ?></td>
                        <td class="text-end<?= $fehlerHeute ? ' text-danger-emphasis' : '' ?>" title="Zeitüberschreitung <?= (int)$h['timeout'] ?>, HTTP-Fehler <?= (int)$h['http_error'] ?>, ungültige Antwort <?= (int)$h['invalid'] ?>, Kontingent des Dienstes erschöpft <?= (int)$h['quota_exhausted'] ?>, wegen eigenem Kontingent nicht gefragt <?= (int)$h['blocked_by_limit'] ?>"><?= $fehlerHeute ? $zahl($fehlerHeute) : leerWert() ?></td>
                        <td class="text-end"><?= $zahl($d['month']['calls']) ?></td>
                        <td class="text-end"><?= $ms($d['month']['p95_ms']) ?></td>
                        <td><?= zeitpunkt($d['last_success']['at'] ?? null) ?></td>
                        <td><?= !empty($d['last_error']) ? zeitpunkt($d['last_error']['at']) . ' <code>' . htmlspecialchars($d['last_error']['error'] ?? '') . '</code>' : leerWert() ?></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
    <?php endif; ?>

    <h3 class="h4 mt-5 mb-3" id="feedback"><i class="fas fa-comment-dots me-2"></i>Feedback</h3>
    <?php if (!$feedback): ?>
        <p class="text-body-secondary">Noch kein Feedback eingegangen.</p>
    <?php endif; ?>
    <div class="d-flex flex-column gap-3 mb-5">
        <?php foreach ($feedback as $f): [$icon, $farbe, $artName] = $artInfo[$f['category']] ?? $artInfo['sonstiges']; ?>
        <div class="card border-0 shadow-sm<?= !empty($f['done']) ? ' opacity-50' : '' ?>">
            <div class="card-body">
                <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                    <div>
                        <span class="badge text-bg-<?= $farbe ?> me-2"><i class="fas <?= $icon ?> me-1"></i><?= $artName ?></span>
                        <?php if (!empty($f['username'])): ?><strong class="me-1"><?= htmlspecialchars($f['username']) ?></strong><?php endif; ?>
                        <?php if (!empty($f['user_email'])): ?>
                            <a href="mailto:<?= htmlspecialchars($f['user_email']) ?>?subject=<?= rawurlencode('Dein ' . APP_NAME . '-Feedback') ?>" title="Antworten"><?= htmlspecialchars($f['user_email']) ?></a>
                        <?php else: ?>
                            <span class="text-body-secondary">gelöschtes Konto</span>
                        <?php endif; ?>
                        <?php if (!empty($f['beta_tester'])): ?><span class="badge rounded-pill text-bg-warning ms-1">Beta</span><?php endif; ?>
                        <div class="small text-body-secondary"><?= date('d.m.Y H:i', strtotime($f['created_at'])) ?><?= !empty($f['page']) ? ' · ' . htmlspecialchars($f['page']) : '' ?></div>
                    </div>
                    <form method="post">
                        <input type="hidden" name="aktion" value="feedback">
                        <input type="hidden" name="feedback_id" value="<?= htmlspecialchars($f['id']) ?>">
                        <input type="hidden" name="wert" value="<?= empty($f['done']) ? '1' : '' ?>">
                        <button class="btn btn-sm <?= empty($f['done']) ? 'btn-outline-success' : 'btn-outline-secondary' ?>">
                            <i class="fas <?= empty($f['done']) ? 'fa-check' : 'fa-rotate-left' ?> me-1"></i><?= empty($f['done']) ? 'Erledigt' : 'Wieder öffnen' ?>
                        </button>
                    </form>
                </div>
                <p class="mb-1" style="white-space: pre-wrap;"><?= htmlspecialchars($f['message']) ?></p>
                <?php if (!empty($f['user_agent'])): ?>
                    <div class="small text-body-secondary text-truncate" title="<?= htmlspecialchars($f['user_agent']) ?>"><i class="fas fa-mobile-screen me-1"></i><?= htmlspecialchars($f['user_agent']) ?></div>
                <?php endif; ?>
            </div>
        </div>
        <?php endforeach; ?>
    </div>
</div>
<script nonce="<?= cspNonce() ?>">
// Auswahl für "Tarif setzen": Zähler, Knopf und "Alle auswählen"
(function () {
  var alle = document.getElementById('tarifAlle');
  var boxen = Array.prototype.slice.call(document.querySelectorAll('.tarif-auswahl'));
  var anzahl = document.getElementById('tarifAnzahl');
  var knopf = document.getElementById('tarifSammelKnopf');
  function aktualisiere() {
    var n = boxen.filter(function (b) { return b.checked; }).length;
    anzahl.textContent = n;
    knopf.disabled = n === 0;
    alle.checked = n > 0 && n === boxen.length;
    alle.indeterminate = n > 0 && n < boxen.length;
  }
  alle.addEventListener('change', function () { boxen.forEach(function (b) { b.checked = alle.checked; }); aktualisiere(); });
  boxen.forEach(function (b) { b.addEventListener('change', aktualisiere); });
  aktualisiere();
})();
</script>
<?php include '../includes/footer.php'; ?>
