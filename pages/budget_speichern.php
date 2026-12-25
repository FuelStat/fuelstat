<?php
// Budget eines Fahrzeugs speichern oder entfernen (#80); Anzeige in includes/budget_karte.php (Statistik → Kosten)
include '../includes/session.php';
require_once __DIR__ . '/../includes/api_helpers.php';
require_once __DIR__ . '/../includes/functions.php';

if (!isApiAuthenticated()) {
    header('Location: login.php');
    exit;
}
$fahrzeug_id = trim((string)($_POST['fahrzeug_id'] ?? ''));
$zurueck = '../' . fahrzeugSeite('kosten', $fahrzeug_id) . '#budget';
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || $fahrzeug_id === '') {
    header('Location: ' . $zurueck);
    exit;
}
$betrag = function ($v) {
    $v = trim(str_replace(',', '.', (string)$v));
    return $v === '' ? null : (float)$v;
};
$daten = ['monthlyTotal' => null, 'byGroup' => (object)[]];
if (empty($_POST['entfernen'])) {
    $daten['monthlyTotal'] = $betrag($_POST['monthly_total'] ?? '');
    $gruppen = [];
    foreach ((array)($_POST['by_group'] ?? []) as $k => $v) {
        $w = $betrag($v);
        if ($w !== null) {
            $gruppen[(string)$k] = $w;
        }
    }
    $daten['byGroup'] = (object)$gruppen;
}
try {
    getApiClient()->putVehicleBudget($fahrzeug_id, $daten);
    $_SESSION['success_message'] = empty($_POST['entfernen']) ? 'Budget gespeichert.' : 'Budget entfernt.';
} catch (Throwable $e) {
    $_SESSION['error_message'] = fehlerText($e);
}
header('Location: ' . $zurueck);
exit;
