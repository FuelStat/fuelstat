<?php
require_once __DIR__ . '/zeitzone.php';
require_once __DIR__ . '/csp.php';
/**
 * Hilfsfunktionen für die Ausgabe von API-Daten im bisherigen Anzeigeformat.
 * Stellt z.B. zusammengeführte Einträge (Fillups + Entries) und Stats bereit.
 */

require_once __DIR__ . '/api_config.php';
require_once __DIR__ . '/marke.php';
require_once __DIR__ . '/fuelstat_api.php';
require_once __DIR__ . '/kategorien.php';

if (!function_exists('getApiClient')) {
    function getApiClient(?string $token = null): FuelstatApi
    {
        return new FuelstatApi($token ?? getApiToken());
    }
}

/**
 * URL einer mitgelieferten Datei mit ?v=<Änderungszeit>, damit nach einem Deploy nie eine alte Version aus dem Cache kommt
 * @param string $praefix $baseUrl oder ein relativer Pfad wie '../'
 * @param string $pfad Pfad ab dem App-Verzeichnis, z. B. 'vendor/bootstrap/bootstrap.min.css'
 */
function assetUrl(string $praefix, string $pfad): string
{
    return $praefix . $pfad . '?v=' . (@filemtime(__DIR__ . '/../' . $pfad) ?: 1);
}

/**
 * Läuft die Beta-Phase? (aus /health der API, 10 Minuten in der Session zwischengespeichert)
 */
function istBetaPhase(): bool
{
    $cache = $_SESSION['beta_phase_cache'] ?? null;
    if (is_array($cache) && $cache['bis'] > time()) {
        return $cache['wert'];
    }
    try {
        $wert = (getApiClient(null)->getHealth()['beta_phase'] ?? false) === true;
    } catch (Throwable $e) {
        return false;
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        $_SESSION['beta_phase_cache'] = ['wert' => $wert, 'bis' => time() + 600];
    }
    return $wert;
}

/**
 * Gültige Fassung der Nutzungsbedingungen (#135) aus /health (TERMS_VERSION der API), 10 Minuten zwischengespeichert;
 * null = keine Zustimmung nötig.
 */
function nutzungsbedingungenVersion(): ?string
{
    $cache = $_SESSION['terms_version_cache'] ?? null;
    if (is_array($cache) && $cache['bis'] > time()) {
        return $cache['wert'];
    }
    try {
        $wert = getApiClient(null)->getHealth()['terms_version'] ?? null;
        $wert = is_string($wert) && $wert !== '' ? $wert : null;
    } catch (Throwable $e) {
        return null;
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        $_SESSION['terms_version_cache'] = ['wert' => $wert, 'bis' => time() + 600];
    }
    return $wert;
}

/**
 * Geht auf diesem Server die Anmeldung mit Passkey (#2)? (passkeys_enabled aus /health, 10 Minuten zwischengespeichert)
 */
function passkeysAktiv(): bool
{
    $cache = $_SESSION['passkeys_cache'] ?? null;
    if (is_array($cache) && $cache['bis'] > time()) {
        return $cache['wert'];
    }
    try {
        $wert = (getApiClient(null)->getHealth()['passkeys_enabled'] ?? false) === true;
    } catch (Throwable $e) {
        return false;
    }
    if (session_status() === PHP_SESSION_ACTIVE) {
        $_SESSION['passkeys_cache'] = ['wert' => $wert, 'bis' => time() + 600];
    }
    return $wert;
}

/**
 * Hauptkennzahl des Fahrzeugs (#156) aus /stats: Die API legt fest, ob €/100 km (Plug-in-Hybrid) oder der Verbrauch
 * zuerst kommt. Gibt bei €/100 km "13,68 <small>€/100 km</small>" zurück, sonst null (dann Verbrauch zeigen).
 */
function kostenKennzahlHtml(array $stats): ?string
{
    $p = $stats['primary'] ?? [];
    if (($p['metric'] ?? '') !== 'costPer100km' || !isset($p['value'])) {
        return null;
    }
    return htmlspecialchars(number_format((float)$p['value'], 2, ',', '.')) . ' <small>€/100 km</small>';
}

/** "Stand" der Nutzungsbedingungen: Version im Format JJJJ-MM-TT als Datum, sonst die Version selbst */
function nutzungsbedingungenStand(?string $version): string
{
    if ($version !== null && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $version, $m)) {
        $monate = [1 => 'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
        return (int)$m[3] . '. ' . $monate[(int)$m[2]] . ' ' . $m[1];
    }
    return $version ?? 'Entwurf';
}

/**
 * Fillups und Entries einer Fahrzeug-ID holen und zu einer einheitlichen Liste
 * mit Keys (id, datum, kategorie, menge, kosten, tachostand, vollgetankt, …) zusammenführen.
 * @return array [ 'eintraege' => [ 'Y-m' => [ ... ] ], 'jahrListe' => [ Jahre ] ]
 */
function getMergedEintraegeFromApi($api, string $vehicleId): array
{
    // Die Fahrzeugseite braucht die Einträge in mehreren Reitern: einmal pro Seitenaufruf laden (#89)
    // WeakMap: der Zwischenspeicher hängt am API-Objekt und verschwindet mit ihm (keine veralteten Daten)
    static $zwischenspeicher = null;
    $zwischenspeicher ??= new WeakMap();
    $jeFahrzeug = $zwischenspeicher[$api] ?? [];
    if (!isset($jeFahrzeug[$vehicleId])) {
        $jeFahrzeug[$vehicleId] = ladeMergedEintraegeFromApi($api, $vehicleId);
        $zwischenspeicher[$api] = $jeFahrzeug;
    }
    return $jeFahrzeug[$vehicleId];
}

function ladeMergedEintraegeFromApi($api, string $vehicleId): array
{
    $fillups = [];
    $entries = [];
    $fahrten = [];
    try {
        $fillups = $api->getAllVehicleFillups($vehicleId);
        $entries = $api->getAllVehicleEntries($vehicleId);
    } catch (Throwable $e) {
        return ['eintraege' => [], 'jahrListe' => []];
    }
    try {
        $fahrten = $api->getVehicleTrips($vehicleId);
    } catch (Throwable $e) {
        error_log('[Einträge] Fahrten nicht geladen: ' . $e->getMessage());
    }

    $stats = null;
    try {
        $stats = $api->getVehicleStats($vehicleId);
    } catch (Throwable $e) {
    }

    $lPer100ByFillupId = [];
    if ($stats && !empty($stats['segments'])) {
        foreach ($stats['segments'] as $seg) {
            // Nebenbei getankte Energieart (#140, z. B. Benzin beim Autogas-Auto): kein Verbrauch je Eintrag
            if (!empty($stats['energies'][$seg['energy'] ?? '']['minor'])) {
                continue;
            }
            if (isset($seg['full_id'], $seg['l_per_100km'])) {
                $lPer100ByFillupId[$seg['full_id']] = $seg['l_per_100km'];
            }
        }
    }

    $list = [];

    foreach ($fillups as $f) {
        $datum = isset($f['filled_at']) ? date('Y-m-d', strtotime($f['filled_at'])) : '';
        $list[] = [
            'id' => $f['id'],
            'type' => 'fillup',
            'datum' => $datum,
            'kategorie' => 'Tankfuellung',
            'menge' => $f['amount'] ?? 0,
            'kosten' => $f['total_cost_eur'] ?? 0,
            // null = Tachostand fehlt (#41), kann nachgetragen werden
            'tachostand' => isset($f['odometer_km']) ? (int)$f['odometer_km'] : null,
            'tachostand_geschaetzt' => !empty($f['odometer_estimated']),
            'vollgetankt' => $f['is_full'] ?? true,
            'skip_previous' => $f['skip_previous'] ?? false,
            'standort' => $f['station'] ?? '',
            'einheit' => $f['unit'] ?? 'l',
            'sorte' => $f['fuel'] ?? null,
            // Ladeangaben (#25), nur Ladevorgänge
            'ladeart' => $f['charge_type'] ?? null,
            'soc_vorher' => $f['soc_before_pct'] ?? null,
            'soc_nachher' => $f['soc_after_pct'] ?? null,
            'ladedauer' => $f['charge_minutes'] ?? null,
            'l_per_100km' => $lPer100ByFillupId[$f['id']] ?? null,
            // Geteilte Fahrzeuge (#53): wer den Eintrag erfasst hat
            'erfasst_von' => $f['created_by'] ?? null,
            'erfasst_von_name' => $f['created_by_name'] ?? null,
        ];
    }

    foreach ($entries as $e) {
        $datum = isset($e['occurred_at']) ? date('Y-m-d', strtotime($e['occurred_at'])) : '';
        $list[] = [
            'id' => $e['id'],
            'type' => 'entry',
            'datum' => $datum,
            'kategorie' => $e['category'] ?? 'Sonstige',
            'kosten' => $e['amount_eur'] ?? 0,
            'tachostand' => $e['odometer_km'] ?? null,
            'beschreibung' => $e['description'] ?? '',
            'standort' => $e['vendor'] ?? '',
            'bauteile' => $e['parts'] ?? [], // (#78)
            'menge' => null,
            'vollgetankt' => false,
            'erfasst_von' => $e['created_by'] ?? null,
            'erfasst_von_name' => $e['created_by_name'] ?? null,
        ];
    }

    // Fahrtenbuch (#52): Fahrten als eigene Einträge, Bearbeiten über pages/fahrt.php
    foreach ($fahrten as $t) {
        $list[] = [
            'id' => $t['id'],
            'type' => 'trip',
            'datum' => isset($t['started_at']) ? date('Y-m-d', strtotime($t['started_at'])) : '',
            'kategorie' => 'Fahrt',
            'kosten' => 0,
            'tachostand' => $t['odometer_end'] ?? null,
            'beschreibung' => fahrtText($t),
            'standort' => '',
            'menge' => null,
            'vollgetankt' => false,
            'zweck' => $t['purpose'] ?? 'private',
            'erfasst_von' => $t['created_by'] ?? null,
            'erfasst_von_name' => $t['created_by_name'] ?? null,
        ];
    }

    usort($list, function ($a, $b) {
        $d = strcmp($b['datum'], $a['datum']);
        if ($d !== 0) return $d;
        // Ohne Tachostand bei gleichem Datum oben (= nach den Einträgen mit Tachostand, wie in der Statistik)
        $ta = $a['tachostand'] ?? PHP_INT_MAX;
        $tb = $b['tachostand'] ?? PHP_INT_MAX;
        return $tb <=> $ta;
    });

    $eintraege = [];
    $jahre = [];
    foreach ($list as $row) {
        $monat = $row['datum'] ? substr($row['datum'], 0, 7) : '';
        if ($monat) {
            $eintraege[$monat][] = $row;
            $y = (int)substr($row['datum'], 0, 4);
            if ($y && !in_array($y, $jahre, true)) {
                $jahre[] = $y;
            }
        }
    }
    rsort($jahre);

    return ['eintraege' => $eintraege, 'jahrListe' => $jahre];
}

/**
 * Stats für Anzeige (Tachostand, Verbrauch, Trend) aus API.
 */
function getVehicleStatsForDisplay($api, string $vehicleId): array
{
    try {
        return $api->getVehicleStats($vehicleId);
    } catch (Throwable $e) {
        return [];
    }
}

/**
 * Gefahrene Kilometer aus der API (/stats → distance, #82): seit Anschaffung, sonst seit dem ersten Eintrag.
 * @param array $stats Antwort von getVehicleStatsForDisplay()
 * @return array|null [ 'km' => int, 'basis' => string ]
 */
function getFahrleistungFromApi(array $stats): ?array
{
    $d = $stats['distance'] ?? null;
    if (!is_array($d) || !isset($d['km'])) {
        return null;
    }
    return ['km' => (int)$d['km'], 'basis' => ($d['since'] ?? '') === 'purchase' ? 'seit Anschaffung' : 'seit dem ersten Eintrag'];
}

/** Tachostand vorhanden und nicht nur geschätzt (#41)? */
function hatEchtenTachostand(array $row): bool
{
    return isset($row['tachostand']) && $row['tachostand'] !== '' && empty($row['tachostand_geschaetzt']);
}

/**
 * Statistik- und Ausgabendaten für Statistik, Übersicht und Bericht. Alle Werte rechnet die API (#82):
 * Verbrauch, Mengen und CO₂ aus /vehicles/:id/consumption, Kosten aus /vehicles/:id/costs.
 * Diese Funktion bringt sie nur in die Form, die die Seiten erwarten.
 *
 * @param int|null $jahr Kosten (Kategorien, Monate) nur für dieses Jahr; Verbrauch immer gesamt
 */
function getStatistikDatenFromApi($api, string $vehicleId, ?int $jahr = null): array
{
    $leer = ['verbrauchswerte' => [], 'verbrauchProMonat' => [], 'kostenProMonat' => [], 'jahresdaten' => [],
        'ausgabenDaten' => [], 'detailAusgabenDaten' => [], 'verfuegbareJahre' => [], 'einheiten' => [],
        'verbrauch' => null, 'kosten' => null];
    $pfad = '/vehicles/' . rawurlencode($vehicleId);
    $api->vorladen([$pfad . '/consumption', $pfad . '/costs' . ($jahr !== null ? '?year=' . $jahr : '')]);
    try {
        $verbrauch = $api->getVehicleConsumption($vehicleId);
        $kosten = $api->getVehicleCosts($vehicleId, $jahr);
    } catch (Throwable $e) {
        return $leer;
    }

    $jahre = $kosten['years'] ?? [];
    $einheiten = [];
    // Je Energieart (#140: Benzin und Autogas getrennt, E5/E10 zusammen)
    foreach ($verbrauch['energies'] ?? [] as $u) {
        $ud = $verbrauch['byEnergy'][$u];
        // Verbrauch je Abschnitt: Datum der abschließenden vollen Füllung; weitere am selben Tag mit " #2", " #3" …
        $werte = [];
        foreach ($ud['segments'] as $seg) {
            if ($seg['consumption'] === null) continue;
            $schluessel = $seg['date'];
            for ($n = 2; isset($werte[$schluessel]); $n++) {
                $schluessel = $seg['date'] . ' #' . $n;
            }
            $werte[$schluessel] = (float)$seg['consumption'];
        }
        $monate = [];
        foreach ($ud['months'] as $m) {
            $monate[$m['month']] = (float)($m['consumption'] ?? 0);
        }
        // Jahresübersicht mit allen Jahren, in denen es Kosten gab (auch ohne Tank-/Ladevorgang)
        $jahresdaten = [];
        foreach (array_unique(array_merge($jahre, array_column($ud['years'], 'year'))) as $y) {
            $jahresdaten[(int)$y] = ['anzahl_tankstops' => 0, 'gekauft_menge' => 0.0, 'gekauft_ausgaben' => 0.0,
                'verbrauch_menge' => 0.0, 'verbrauch_km' => 0.0, 'verbrauch_l100km' => 0.0, 'co2_kg' => null];
        }
        foreach ($ud['years'] as $y) {
            $jahresdaten[(int)$y['year']] = [
                'anzahl_tankstops' => (int)$y['fillCount'],
                'gekauft_menge' => (float)$y['amountBought'],
                'gekauft_ausgaben' => (float)$y['cost'],
                'verbrauch_menge' => (float)$y['amountConsumed'],
                'verbrauch_km' => (float)$y['kmConsumed'],
                'verbrauch_l100km' => (float)($y['consumption'] ?? 0),
                'co2_kg' => $y['co2Kg'],
            ];
        }
        krsort($jahresdaten);
        $einheiten[$u] = ['verbrauchswerte' => $werte, 'verbrauchProMonat' => $monate, 'jahresdaten' => $jahresdaten, 'api' => $ud,
            'einheit' => $ud['unit'] ?? $u, 'energie' => $ud['energy'] ?? null, 'name' => $ud['name'] ?? null,
            // Nebenbei getankt (z. B. Benzin beim Autogas-Auto): kein aussagekräftiger Verbrauch
            'nebenbei' => !empty($ud['minor'])];
    }

    // Kosten je Kategorie; Tank- und Ladevorgänge zusammen als "Tankfuellung" (Plug-in-Hybrid getrennt siehe 'kosten')
    $detail = [];
    foreach ($kosten['categories'] ?? [] as $c) {
        $k = str_starts_with($c['key'], 'Tankfuellung:') ? 'Tankfuellung' : $c['key'];
        $detail[$k] ??= ['summe' => 0.0, 'anzahl' => 0];
        $detail[$k]['summe'] += (float)$c['total'];
        $detail[$k]['anzahl'] += (int)$c['count'];
    }
    $kostenProMonat = [];
    foreach ($kosten['months'] ?? [] as $m) {
        if ($m['total'] > 0) {
            $kostenProMonat[$m['month']] = (float)$m['total'];
        }
    }
    ksort($kostenProMonat);

    $haupt = $einheiten ? reset($einheiten) : ['verbrauchswerte' => [], 'verbrauchProMonat' => [], 'jahresdaten' => array_fill_keys($jahre, [])];
    return [
        'verbrauchswerte' => $haupt['verbrauchswerte'],
        'verbrauchProMonat' => $haupt['verbrauchProMonat'],
        'kostenProMonat' => $kostenProMonat,
        'jahresdaten' => $haupt['jahresdaten'],
        'ausgabenDaten' => array_map(fn($x) => $x['summe'], $detail),
        'detailAusgabenDaten' => $detail,
        'verfuegbareJahre' => $jahre,
        'einheiten' => $einheiten,
        'gesamtKosten' => (float)($kosten['total']['total'] ?? 0),
        // Rohdaten der API für Kennzahlen (Ø, Min, Max, CO₂, Stromanteil, Kosten pro km)
        'verbrauch' => $verbrauch,
        'kosten' => $kosten,
    ];
}

/**
 * Fahrzeugdaten aus dem Formular (includes/form_fahrzeug.php) für die API aufbereiten.
 * Leere optionale Felder werden als null gesendet, damit sie beim Bearbeiten gelöscht werden.
 */
/**
 * Kraftstoffsorten und Energiearten aus der API (#140), je Sitzung eine Stunde zwischengespeichert.
 * @return array{sorten: array<string, array>, energien: array<string, array>, standards: array<string, string[]>}
 */
function sortenKatalog(): array
{
    static $katalog = null;
    if ($katalog !== null) {
        return $katalog;
    }
    $cache = $_SESSION['sorten_katalog'] ?? null;
    if (!is_array($cache) || ($cache['zeit'] ?? 0) < time() - 3600 || empty($cache['daten']['fuels'])) {
        try {
            $cache = ['zeit' => time(), 'daten' => getApiClient()->getFuels()];
            $_SESSION['sorten_katalog'] = $cache;
        } catch (Throwable $e) {
            $cache = ['zeit' => 0, 'daten' => []];
        }
    }
    $d = $cache['daten'];
    return $katalog = [
        'sorten' => array_column($d['fuels'] ?? [], null, 'key'),
        'energien' => array_column($d['energies'] ?? [], null, 'key'),
        'standards' => $d['fuelTypeDefaults'] ?? [],
    ];
}

/** Sorten eines Fahrzeugs (Standard zuerst); ohne Sortenliste (Katalog nicht erreichbar): aus der Antriebsart */
function sortenDesFahrzeugs(array $fahrzeug): array
{
    $sorten = array_values(array_filter((array)($fahrzeug['fuels'] ?? []), 'is_string'));
    if (!$sorten) {
        $sorten = sortenKatalog()['standards'][$fahrzeug['fuel_type'] ?? ''] ?? [];
    }
    $standard = standardSorte($fahrzeug, $sorten);
    if ($standard !== null) {
        $sorten = array_values(array_unique(array_merge([$standard], $sorten)));
    }
    return $sorten;
}

function standardSorte(array $fahrzeug, ?array $sorten = null): ?string
{
    $sorten ??= array_values((array)($fahrzeug['fuels'] ?? []));
    $standard = $fahrzeug['default_fuel'] ?? null;
    return in_array($standard, $sorten, true) ? $standard : ($sorten[0] ?? null);
}

/** Anzeigename einer Sorte, z. B. „Super E10“ */
function sortenName(?string $sorte): string
{
    return (string)(sortenKatalog()['sorten'][$sorte]['name'] ?? $sorte ?? '');
}

function fahrzeugDatenAusPost(array $post): array
{
    $optionalInt = function (string $key) use ($post) {
        $v = trim((string)($post[$key] ?? ''));
        return $v === '' ? null : (int)$v;
    };
    $optionalText = function (string $key) use ($post) {
        $v = trim((string)($post[$key] ?? ''));
        return $v === '' ? null : $v;
    };
    $tank = trim(str_replace(',', '.', (string)($post['tankCapacity'] ?? '')));
    // Akku nur beim Plug-in-Hybrid (Elektroautos tragen ihren Akku im Feld für den Tank ein)
    $akku = ($post['fuelType'] ?? '') === 'phev' ? trim(str_replace(',', '.', (string)($post['batteryCapacity'] ?? ''))) : '';
    // Kraftstoffsorten (#140): Mehrfachauswahl, einer davon Standard
    $sorten = array_values(array_unique(array_filter(array_map('strval', (array)($post['fuels'] ?? [])), fn($s) => $s !== '')));
    $standard = (string)($post['defaultFuel'] ?? '');

    return [
        'name' => trim((string)($post['name'] ?? '')),
        'fuelType' => (string)($post['fuelType'] ?? ''),
        'brand' => $optionalText('brand'),
        'model' => $optionalText('model'),
        'year' => $optionalInt('year'),
        'odometerKm' => $optionalInt('odometerKm'),
        'tankCapacity' => $tank === '' ? null : (float)$tank,
        'batteryCapacity' => $akku === '' ? null : (float)$akku,
    ] + ($sorten ? ['fuels' => $sorten, 'defaultFuel' => in_array($standard, $sorten, true) ? $standard : $sorten[0]] : [])
      + fahrzeugZusatzAusPost($post);
}

/** Zusatzangaben zum Fahrzeug (#45): Formularfeld => [API-Name, Typ, Beschriftung für Fehlermeldungen] */
function fahrzeugZusatzFelder(): array
{
    return [
        'licensePlate' => ['text', 'Kennzeichen'],
        'vin' => ['text', 'FIN'],
        'firstRegistration' => ['datum', 'Erstzulassung'],
        'purchaseDate' => ['datum', 'Kaufdatum'],
        'purchasePrice' => ['zahl', 'Kaufpreis'],
        'residualValue' => ['zahl', 'Restwert'],
        'electricityCo2Factor' => ['zahl', 'CO₂-Wert für Strom'],
        'serviceIntervalMonths' => ['ganzzahl', 'Wartungsintervall (Monate)'],
        'serviceIntervalKm' => ['ganzzahl', 'Wartungsintervall (km)'],
        'oilIntervalMonths' => ['ganzzahl', 'Ölwechsel (Monate)'],
        'oilIntervalKm' => ['ganzzahl', 'Ölwechsel (km)'],
        'insuranceCompany' => ['text', 'Versicherung'],
        'insurancePremium' => ['zahl', 'Versicherungsbeitrag'],
        'insuranceDueMonth' => ['ganzzahl', 'Fälligkeit Versicherung'],
        'taxAmount' => ['zahl', 'Kfz-Steuer'],
        'taxDueMonth' => ['ganzzahl', 'Fälligkeit Kfz-Steuer'],
        'tireSizeSummer' => ['text', 'Reifengröße Sommer'],
        'tireSizeWinter' => ['text', 'Reifengröße Winter'],
    ];
}

/** Zusatzangaben aus dem Formular; leere Felder werden als null gesendet (= löschen). */
function fahrzeugZusatzAusPost(array $post): array
{
    $daten = [];
    foreach (fahrzeugZusatzFelder() as $feld => [$typ]) {
        $wert = trim((string)($post[$feld] ?? ''));
        if ($wert === '') {
            $daten[$feld] = null;
        } elseif ($typ === 'zahl') {
            $daten[$feld] = is_numeric(str_replace(',', '.', $wert)) ? (float)str_replace(',', '.', $wert) : $wert;
        } elseif ($typ === 'ganzzahl') {
            $daten[$feld] = ctype_digit($wert) ? (int)$wert : $wert;
        } else {
            $daten[$feld] = $wert;
        }
    }
    return $daten;
}

/** Verständliche Meldung für Fehler der Fahrzeug-API (z. B. invalid_taxDueMonth) */
function fahrzeugFehlerText(Throwable $e): string
{
    $code = $e->getMessage();
    if ($code === 'conflict') {
        return KONFLIKT_TEXT;
    }
    if (str_starts_with($code, 'invalid_')) {
        $feld = substr($code, 8);
        $namen = array_map(fn($f) => $f[1], fahrzeugZusatzFelder()) + ['saleDate' => 'Verkaufsdatum', 'salePrice' => 'Verkaufspreis', 'saleOdometerKm' => 'Tachostand beim Verkauf', 'decommissionedFrom' => 'Stilllegung ab', 'decommissionedUntil' => 'Stilllegung bis', 'status' => 'Status', 'year' => 'Baujahr', 'odometerKm' => 'Tachostand', 'tankCapacity' => 'Tank-/Akkugröße', 'batteryCapacity' => 'Akkugröße', 'name' => 'Name', 'brand' => 'Marke', 'model' => 'Modell'];
        // Zu langer Text (#197): die API nennt die Grenze in max
        $max = $e instanceof FuelstatApiException && is_int($e->data['max'] ?? null) ? $e->data['max'] : null;
        if (isset($namen[$feld])) {
            return 'Bitte prüfen: ' . $namen[$feld] . ($max !== null ? ' (höchstens ' . number_format($max, 0, ',', '.') . ' Zeichen)' : '') . '.';
        }
    }
    return fehlerText($e);
}

/**
 * Hochgeladenes Fahrzeugbild speichern bzw. Bild entfernen (Feld "bild" / Checkbox "bild_entfernen").
 * Ältere Bilder des Fahrzeugs werden dabei gelöscht.
 * @return string|null Fehlermeldung oder null bei Erfolg/keiner Änderung
 */
function speichereFahrzeugBild($api, string $vehicleId, array $files, array $post): ?string
{
    $datei = $files['bild'] ?? null;
    $hatDatei = $datei && ($datei['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;
    $entfernen = !empty($post['bild_entfernen']);

    if (!$hatDatei && !$entfernen) {
        return null;
    }

    try {
        $alteMedien = $api->getVehicleMedia($vehicleId);
    } catch (Throwable $e) {
        $alteMedien = [];
    }

    $neueMediaId = null;
    if ($hatDatei) {
        if ($datei['error'] !== UPLOAD_ERR_OK) {
            return $datei['error'] === UPLOAD_ERR_INI_SIZE || $datei['error'] === UPLOAD_ERR_FORM_SIZE
                ? 'Das Bild ist zu groß.'
                : 'Das Bild konnte nicht hochgeladen werden.';
        }
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($datei['tmp_name']) ?: '';
        if (!in_array($mime, ['image/jpeg', 'image/png', 'image/gif', 'image/webp'], true)) {
            return 'Nur JPEG, PNG, GIF und WebP sind als Bild erlaubt.';
        }
        try {
            $media = $api->uploadVehicleMedia($vehicleId, $datei['tmp_name'], $mime, basename((string)$datei['name']));
            $api->patchVehicle($vehicleId, ['imageUrl' => $media['url']]);
            $neueMediaId = $media['id'] ?? null;
        } catch (Throwable $e) {
            return $e instanceof FuelstatApiException && $e->getMessage() === 'invalid_image'
                ? 'Die Datei ist kein lesbares Bild. Bitte ein JPEG, PNG, GIF oder WebP wählen.'
                : 'Das Bild wurde nicht gespeichert. ' . fehlerText($e);
        }
    } else {
        try {
            $api->patchVehicle($vehicleId, ['imageUrl' => null]);
        } catch (Throwable $e) {
            return 'Das Bild wurde nicht entfernt. ' . fehlerText($e);
        }
    }

    foreach ($alteMedien as $m) {
        if (isset($m['id']) && $m['id'] !== $neueMediaId) {
            try {
                $api->deleteVehicleMedia($vehicleId, $m['id']);
            } catch (Throwable $e) {
                error_log('[Fahrzeugbild] Altes Bild nicht gelöscht: ' . $e->getMessage());
            }
        }
    }
    return null;
}

/**
 * Adresse einer Ansicht eines Fahrzeugs (#206, docs/design.md 7.2), relativ zum Projektordner. Seiten in pages/ setzen
 * '../' davor, Seiten im Projektordner nichts. Ansichten: uebersicht (Start mit diesem Fahrzeug), eintraege, statistik,
 * kosten (Statistik, Teil Kosten), service, fahrten, fahrzeugdaten.
 */
if (!function_exists('fahrzeugSeite')) {
function fahrzeugSeite(string $ansicht, string $fahrzeugId, array $query = []): string
{
    $id = rawurlencode($fahrzeugId);
    $extra = $query ? '&' . http_build_query($query) : '';
    return match ($ansicht) {
        'uebersicht' => 'index.php?fahrzeug=' . $id . $extra,
        'kosten' => 'pages/statistik.php?id=' . $id . '&teil=kosten' . $extra,
        'eintraege', 'statistik', 'service', 'fahrten', 'fahrzeugdaten' => 'pages/' . $ansicht . '.php?id=' . $id . $extra,
        default => throw new InvalidArgumentException('Unbekannte Ansicht: ' . $ansicht),
    };
}
}

/**
 * Fälligkeiten (TÜV, Wartung, Versicherung, Steuer) aus der API (Regeln in backend/src/services/reminders.js).
 * @return array Liste mit titel, kategorie, letzte, faellig_datum, faellig_km, status (ok|bald|ueberfaellig|unbekannt), tage
 */
function getFaelligkeitenFromApi($api, string $vehicleId): array
{
    try {
        $liste = $api->getVehicleReminders($vehicleId);
    } catch (Throwable $e) {
        return [];
    }
    return array_map(fn($r) => [
        'titel' => $r['title'],
        'kategorie' => $r['category'],
        'letzte' => $r['last'],
        'faellig_datum' => $r['due_date'],
        'faellig_km' => $r['due_km'],
        'status' => $r['status'],
        'tage' => $r['days'],
        'quelle' => $r['source'] ?? null, // eintrag | erstzulassung | faelligkeitsmonat (#45) | bauteil | lebensdauer (#78)
        'teil' => $r['part_key'] ?? null, // nur bei Bauteil-Terminen (#78)
        'symbol' => $r['icon'] ?? null,
        'art' => $r['kind'] ?? 'due', // due: Termin mit Fälligkeit, info: nur letzter Eintrag (Reifen)
        'gruppe' => $r['group'] ?? null, // deadline | part | estimate | info (#206), Reihenfolge kommt aus der API
        'letzte_km' => $r['last_odometer_km'] ?? null,
        'letzte_beschreibung' => $r['last_description'] ?? null,
    ], $liste);
}

/**
 * Menge und Gesamtpreis eines Tank- bzw. Ladevorgangs aus dem Formular. Fehlt einer der beiden Werte,
 * wird er aus dem Preis pro Einheit berechnet. Leer ist nicht 0: ohne Angabe gibt es eine Fehlermeldung,
 * eine bewusst eingetragene 0 (z. B. kostenloses Laden) bleibt erlaubt.
 * @return array ['menge' => float|null, 'kosten' => float|null, 'fehler' => string|null]
 */
function mengeUndKostenAusFormular(array $post): array
{
    $zahl = function (string $key) use ($post): ?float {
        $v = trim(str_replace(',', '.', (string)($post[$key] ?? '')));
        return $v === '' || !is_numeric($v) ? null : (float)$v;
    };
    $menge = $zahl('menge');
    $preis = $zahl('preis_pro_einheit');
    $kosten = $zahl('kosten');

    if ($kosten === null && $menge !== null && $preis !== null) {
        $kosten = round($menge * $preis, 2);
    }
    if ($menge === null && $kosten !== null && $preis !== null && $preis > 0) {
        $menge = round($kosten / $preis, 2);
    }

    $fehler = null;
    if ($menge === null || $menge <= 0) {
        $fehler = 'Bitte die Menge angeben (oder Gesamtpreis und Preis pro Einheit).';
    } elseif ($kosten === null || $kosten < 0) {
        $fehler = 'Bitte den Gesamtpreis angeben (oder den Preis pro Einheit). Für kostenloses Laden 0 eintragen.';
    }
    return ['menge' => $menge, 'kosten' => $kosten, 'fehler' => $fehler];
}

/** Fahrtenbuch (#52): Anzeigenamen der Zwecke */
function fahrtZwecke(): array
{
    return ['private' => 'Privat', 'business' => 'Dienstlich', 'commute' => 'Arbeitsweg'];
}

/** Kurztext einer Fahrt aus dem Fahrtenbuch, z. B. "Bolbingen → Aalen · Dienstlich · 42 km" */
/**
 * Zeile der Eintragsliste aus der API (GET /vehicles/:id/timeline, #160) im Format der Einträge-Liste
 * (wie getMergedEintraegeFromApi), damit Darstellung und Bearbeiten gleich bleiben.
 */
function eintragAusTimeline(array $x): array
{
    $istFahrt = ($x['type'] ?? '') === 'trip';
    $datum = (new DateTimeImmutable((string)$x['at']))->setTimezone(new DateTimeZone('Europe/Berlin'))->format('Y-m-d');
    return [
        'id' => $x['id'],
        'type' => $x['type'],
        'datum' => $datum,
        'kategorie' => $x['category'] ?? 'Sonstige',
        'kosten' => $x['cost'] ?? 0,
        'menge' => $x['amount'] ?? null,
        // null = Tachostand fehlt (#41), kann nachgetragen werden
        'tachostand' => isset($x['odometer_km']) ? (int)$x['odometer_km'] : null,
        'tachostand_geschaetzt' => !empty($x['odometer_estimated']),
        'vollgetankt' => $x['is_full'] ?? false,
        'skip_previous' => $x['skip_previous'] ?? false,
        'standort' => $istFahrt ? '' : (string)($x['place'] ?? ''),
        'beschreibung' => $istFahrt
            ? fahrtText(['start_place' => $x['start_place'] ?? null, 'end_place' => $x['end_place'] ?? null, 'purpose' => $x['purpose'] ?? null,
                'distance_km' => $x['distance_km'] ?? null, 'note' => $x['description'] ?? null])
            : (string)($x['description'] ?? ''),
        'einheit' => $x['unit'] ?? null,
        'sorte' => $x['fuel'] ?? null,
        'bauteile' => $x['parts'] ?? [], // (#78)
        'ladeart' => $x['charge_type'] ?? null,
        'soc_vorher' => $x['soc_before_pct'] ?? null,
        'soc_nachher' => $x['soc_after_pct'] ?? null,
        'ladedauer' => $x['charge_minutes'] ?? null,
        'l_per_100km' => $x['consumption'] ?? null,
        'zweck' => $x['purpose'] ?? null,
        'erfasst_von' => $x['created_by'] ?? null,
        'erfasst_von_name' => $x['created_by_name'] ?? null,
    ];
}

function fahrtText(array $t): string
{
    $strecke = implode(' → ', array_filter([(string)($t['start_place'] ?? ''), (string)($t['end_place'] ?? '')], fn($x) => $x !== ''));
    $km = (float)($t['distance_km'] ?? 0);
    return implode(' · ', array_filter([
        $strecke,
        fahrtZwecke()[$t['purpose'] ?? ''] ?? '',
        $km > 0 ? number_format($km, fmod($km, 1) ? 1 : 0, ',', '.') . ' km' : '',
        (string)($t['note'] ?? ''),
    ], fn($x) => $x !== ''));
}

/**
 * Beschreibung einer Fahrt aus dem Formular, z. B. "Bolbingen → Aalen – Arbeit (42 km)".
 * Bis zum neuen Fahrtenbuch (#52) stehen die gefahrenen Kilometer in der Beschreibung (#43).
 */
function fahrtBeschreibung(array $post): string
{
    $start = trim((string)($post['startort'] ?? ''));
    $ziel = trim((string)($post['zielort'] ?? ''));
    $zweck = trim((string)($post['zweck'] ?? ''));
    $km = trim(str_replace(',', '.', (string)($post['gefahrene_km'] ?? '')));

    $strecke = implode(' → ', array_filter([$start, $ziel], fn($t) => $t !== ''));
    // Trenner „ · “ (#209: keine Gedankenstriche in Texten); ältere Einträge mit „ – “ liest fahrtAusBeschreibung() weiter
    $text = implode(' · ', array_filter([$strecke, $zweck], fn($t) => $t !== ''));
    if (is_numeric($km) && (float)$km > 0) {
        $text .= ($text !== '' ? ' ' : '') . '(' . number_format((float)$km, fmod((float)$km, 1) ? 1 : 0, ',', '.') . ' km)';
    }
    return $text !== '' ? $text : 'Fahrt';
}

/**
 * Gegenstück zu fahrtBeschreibung(): Von, Nach, Zweck und km aus der gespeicherten Beschreibung (zum Bearbeiten).
 * Freier Text, der nicht dem Muster folgt, landet vollständig im Zweck.
 */
function fahrtAusBeschreibung(?string $text): array
{
    $text = trim((string)$text);
    $ergebnis = ['startort' => '', 'zielort' => '', 'zweck' => '', 'gefahrene_km' => ''];
    if ($text === '' || $text === 'Fahrt') {
        return $ergebnis;
    }
    if (preg_match('/^(.*?)\s*\(([\d.]+(?:,\d+)?) km\)$/u', $text, $m)) {
        $ergebnis['gefahrene_km'] = str_replace(',', '.', str_replace('.', '', $m[2]));
        $text = $m[1];
    }
    $teile = preg_split('/ [·–] /u', $text, 2);
    $strecke = $teile[0];
    $zweck = $teile[1] ?? '';
    if (str_contains($strecke, ' → ')) {
        [$ergebnis['startort'], $ergebnis['zielort']] = array_map('trim', explode(' → ', $strecke, 2));
        $ergebnis['zweck'] = trim($zweck);
    } elseif ($zweck === '' && $strecke !== '' && $ergebnis['gefahrene_km'] !== '') {
        // "Ulm (12 km)": nur ein Ort
        $ergebnis['zielort'] = trim($strecke);
    } else {
        $ergebnis['zweck'] = trim($text);
    }
    return $ergebnis;
}

/**
 * Verständlicher Text für einen Fehler (#211, docs/design.md 8.1): sagt, was passiert ist und was man tun kann; nie
 * Statuscodes, Fehlercodes der API oder technische Meldungen. Seiten übersetzen ihre bekannten Codes vorher selbst und
 * nehmen diesen Helfer als Rückfall. Eigene Meldungen der Seiten (RuntimeException mit ganzem deutschem Satz, z. B.
 * „Nur JPEG, PNG, GIF und WebP sind als Bild erlaubt.“) bleiben, wie sie sind.
 */
function fehlerText(Throwable $e): string
{
    $hinweis = tarifHinweis($e);
    if ($hinweis !== null) {
        return $hinweis;
    }
    $spaeter = 'Das hat gerade nicht geklappt. Versuche es gleich noch einmal.';
    if ($e instanceof FuelstatVerbindungsException) {
        return $spaeter;
    }
    if ($e instanceof FuelstatApiException) {
        $code = (int)$e->getCode();
        $abgemeldet = ['missing_token', 'invalid_token', 'token_revoked', 'session_revoked', 'session_expired', 'account_not_found'];
        return match (true) {
            $code === 401 && in_array($e->getMessage(), $abgemeldet, true) => 'Du bist abgemeldet. Melde dich bitte neu an.',
            $code === 403, $code === 404 => 'Das gibt es nicht oder du hast keinen Zugriff darauf.',
            $code === 426 => 'Bitte aktualisiere die App, um weiterzumachen.',
            $code === 429 => 'Zu viele Versuche. Warte kurz und versuche es dann noch einmal.',
            // Zu langer Freitext (#197): Grenze aus der Antwort
            $code === 400 && is_int($e->data['max'] ?? null) && str_starts_with($e->getMessage(), 'invalid_')
                => 'Ein Text ist zu lang. Erlaubt sind höchstens ' . number_format($e->data['max'], 0, ',', '.') . ' Zeichen.',
            $code >= 500 || $code === 0 => $spaeter,
            // Lesbarer Hinweis der API (Deutsch), sonst ein allgemeiner Satz statt des Codes
            is_string($e->data['message'] ?? null) && trim($e->data['message']) !== '' => trim($e->data['message']),
            default => 'Das hat nicht geklappt. Prüfe deine Angaben und versuche es noch einmal.',
        };
    }
    $text = trim($e->getMessage());
    if ($e instanceof RuntimeException && preg_match('/^\p{Lu}.*\s.*[.!?)]$/su', $text)) {
        return $text;
    }
    return $spaeter;
}

/** Verständliche Meldung für Fehler der Ausgaben-API (Kategorie, Tarif) */
/** Gelesener Stand für die Konfliktprüfung (#266): verstecktes Feld im Bearbeiten-Formular (leer beim Anlegen) */
function standFeld(?array $datensatz): string
{
    $stand = (string)($datensatz['updated_at'] ?? '');
    return $stand === '' ? '' : '<input type="hidden" name="expected_updated_at" value="' . htmlspecialchars($stand) . '">';
}

/** Den gelesenen Stand aus dem Formular mitschicken; die API antwortet bei einer Änderung dazwischen mit 409 conflict */
function mitStand(array $daten, array $post): array
{
    $stand = trim((string)($post['expected_updated_at'] ?? ''));
    if ($stand !== '' && strtotime($stand) !== false) {
        $daten['expectedUpdatedAt'] = $stand;
    }
    return $daten;
}

const KONFLIKT_TEXT = 'Das wurde inzwischen an anderer Stelle geändert, zum Beispiel in der App oder in einem anderen Fenster. Deine Eingaben stehen noch im Formular, sind aber nicht gespeichert. Speichern übernimmt sie und ersetzt die andere Änderung; Abbrechen verwirft sie.';

/** Konflikt (#266): Eingaben des Formulars merken, damit sie nach dem Neuladen mit dem aktuellen Stand wieder dastehen */
function konfliktEingabenMerken(string $formular, array $post): void
{
    $_SESSION['konflikt_eingaben'] = [
        'formular' => $formular,
        'werte' => array_diff_key($post, array_flip(['csrf_token', 'expected_updated_at', 'id', 'fahrzeug_id', 'type'])),
    ];
}

/** Gemerkte Eingaben als Skript wieder ins Formular setzen (einmalig); leer, wenn nichts gemerkt ist */
function konfliktEingabenSkript(string $formular): string
{
    $gemerkt = $_SESSION['konflikt_eingaben'] ?? null;
    if (!is_array($gemerkt) || ($gemerkt['formular'] ?? '') !== $formular) {
        return '';
    }
    unset($_SESSION['konflikt_eingaben']);
    // Verschachtelte Namen (a[b][c]) wieder flach machen, wie sie im Formular stehen
    $flach = [];
    $gehe = function ($wert, string $name) use (&$gehe, &$flach) {
        if (is_array($wert)) {
            foreach ($wert as $k => $v) {
                $gehe($v, is_int($k) ? $name . '[]' : $name . '[' . $k . ']');
            }
            return;
        }
        $flach[] = [$name, (string)$wert];
    };
    foreach ($gemerkt['werte'] as $k => $v) {
        $gehe($v, (string)$k);
    }
    $json = json_encode($flach, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
    return '<script nonce="' . htmlspecialchars(cspNonce()) . '">(function () {
  var f = document.getElementById(' . json_encode($formular) . ');
  if (!f) return;
  var werte = ' . $json . ';
  var gesetzt = {};
  werte.forEach(function (p) { (gesetzt[p[0]] = gesetzt[p[0]] || []).push(p[1]); });
  Array.prototype.forEach.call(f.elements, function (el) {
    if (!el.name || el.type === "hidden" || el.type === "file" || el.type === "submit" || el.type === "button") return;
    var v = gesetzt[el.name];
    if (el.type === "checkbox" || el.type === "radio") { el.checked = !!v && v.indexOf(el.value) !== -1; }
    else if (v) { el.value = v.length > 1 && /\[\]$/.test(el.name) ? v.shift() : v[0]; }
    else if (el.type !== "radio") { return; }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
})();</script>';
}

function eintragFehlerText(Throwable $e): string
{
    if ($e->getMessage() === 'conflict') {
        return KONFLIKT_TEXT;
    }
    $hinweis = tarifHinweis($e);
    if ($hinweis !== null) {
        return $hinweis;
    }
    return [
        'unknown_category' => 'Diese Kategorie gibt es nicht (mehr). Bitte eine andere wählen.',
        'invalid_category' => 'Bitte eine Kategorie wählen.',
        'missing_category' => 'Bitte eine Kategorie wählen.',
        'invalid_amountEur' => 'Bitte einen gültigen Betrag eingeben.',
        'invalid_odometerKm' => 'Bitte einen gültigen Tachostand eingeben.',
        'invalid_chargeType' => 'Bitte eine gültige Ladeart wählen.',
        'invalid_socBeforePct' => 'Der Ladestand vorher muss eine ganze Zahl von 0 bis 100 sein.',
        'invalid_socAfterPct' => 'Der Ladestand nachher muss eine ganze Zahl von 0 bis 100 sein.',
        'invalid_soc' => 'Der Ladestand nachher darf nicht unter dem Ladestand vorher liegen.',
        'invalid_chargeMinutes' => 'Die Ladedauer muss eine ganze Zahl von Minuten sein (höchstens 4320).',
    ][$e->getMessage()] ?? fehlerText($e);
}

/**
 * Ladeangaben (#25) aus dem Formular für die API: Ladeart, Ladestand vorher/nachher in %, Ladedauer in Minuten.
 * Nur beim Laden (kWh); sonst nichts senden (die API entfernt sie beim Wechsel zu Tanken selbst).
 * Leere Felder werden als null gesendet, damit sie beim Bearbeiten gelöscht werden.
 */
function ladeangabenAusFormular(array $post, string $einheit): array
{
    if ($einheit !== 'kwh') {
        return [];
    }
    $zahl = function (string $name) use ($post): ?int {
        $wert = trim((string)($post[$name] ?? ''));
        return $wert === '' ? null : (is_numeric($wert) ? (int)round((float)str_replace(',', '.', $wert)) : -1);
    };
    $art = (string)($post['ladeart'] ?? '');
    return [
        'chargeType' => $art !== '' ? $art : null,
        'socBeforePct' => $zahl('soc_vorher'),
        'socAfterPct' => $zahl('soc_nachher'),
        'chargeMinutes' => $zahl('ladedauer'),
    ];
}

/**
 * Bauteile (#78) aus dem Formular für die API: angehakte Bauteile (bauteil[]), Kostenanteile (anteil[<key>]) und ein
 * neues eigenes Bauteil (bauteil_neu, wird bei Bedarf angelegt). Nur bei Kategorien mit allowsParts; sonst null
 * (nichts senden, die API entfernt Bauteile beim Wechsel der Kategorie selbst).
 * @return array|null Liste für `parts` oder null
 */
function bauteileAusFormular($api, string $fahrzeugId, array $post, string $kategorie): ?array
{
    if (!kategorieErlaubtBauteile($kategorie)) {
        return null;
    }
    $keys = array_values(array_filter((array)($post['bauteil'] ?? []), fn($k) => is_string($k) && $k !== ''));
    $neu = trim((string)($post['bauteil_neu'] ?? ''));
    if ($neu !== '') {
        try {
            $keys[] = $api->postVehiclePart($fahrzeugId, $neu)['key'];
        } catch (FuelstatApiException $e) {
            // Gibt es schon (auch ein eingebautes mit diesem Namen): das vorhandene nehmen
            if ($e->getMessage() !== 'part_exists') {
                throw $e;
            }
            foreach ($api->getVehicleParts($fahrzeugId)['parts'] ?? [] as $p) {
                if (mb_strtolower($p['name']) === mb_strtolower($neu)) {
                    $keys[] = $p['key'];
                }
            }
        }
    }
    $teile = [];
    foreach (array_unique($keys) as $key) {
        $anteil = trim(str_replace(',', '.', (string)(($post['anteil'] ?? [])[$key] ?? '')));
        $teile[] = ['key' => $key, 'costShare' => is_numeric($anteil) ? (float)$anteil : null];
    }
    return $teile;
}

/** Kurztext der Ladeangaben (#25) für die Eintragsliste, z. B. "Schnelllader, DC · 20 → 80 % · 35 min"; ohne Angaben leer */
function ladeangabenText(array $e): string
{
    $soc = ($e['soc_vorher'] ?? null) !== null && ($e['soc_nachher'] ?? null) !== null ? $e['soc_vorher'] . ' → ' . $e['soc_nachher'] . ' %'
        : (($e['soc_nachher'] ?? null) !== null ? 'auf ' . $e['soc_nachher'] . ' %' : (($e['soc_vorher'] ?? null) !== null ? 'ab ' . $e['soc_vorher'] . ' %' : ''));
    return implode(' · ', array_filter([
        ladearten()[$e['ladeart'] ?? ''] ?? '',
        $soc,
        isset($e['ladedauer']) ? (int)$e['ladedauer'] . ' min' : '',
    ]));
}

/** Ladearten (#25) für Auswahl und Anzeige: Schlüssel der API => Beschriftung */
function ladearten(): array
{
    return ['home' => 'Zu Hause (Wallbox)', 'ac_public' => 'Öffentlich, AC', 'dc' => 'Schnelllader, DC'];
}

/**
 * Tarife (Issue #44): Text für die API-Antwort 403 plan_required, sonst null.
 * Solange PLAN_LIMITS_ENABLED in der API aus ist, kommt diese Antwort nie.
 */
function tarifHinweis(Throwable $e): ?string
{
    if ($e instanceof FuelstatApiException && $e->getMessage() === 'email_not_verified') {
        return emailBestaetigenHinweis($e);
    }
    // Geteilte Fahrzeuge (#53)
    $zugriff = [
        'vehicle_archived' => 'Dieses Fahrzeug ist verkauft oder stillgelegt und nur lesbar. Aktiviere es wieder, um etwas zu ändern.',
        'read_only' => 'Dieses Fahrzeug ist mit dir nur zum Ansehen geteilt.',
        'owner_only' => 'Das darf nur der Besitzer des Fahrzeugs.',
        'entry_not_editable' => 'Diesen Eintrag hat jemand anderes erfasst. Ändern kann ihn nur der Besitzer des Fahrzeugs.',
    ];
    if ($e instanceof FuelstatApiException && isset($zugriff[$e->getMessage()])) {
        return $zugriff[$e->getMessage()];
    }
    if (!($e instanceof FuelstatApiException) || $e->getMessage() !== 'plan_required') {
        return null;
    }
    $texte = [
        'maxVehicles' => 'Dein Tarif umfasst %s. Weitere Fahrzeuge sind eine Premium-Funktion.',
        'maxArchivedVehicles' => 'Dein Tarif umfasst %s im Archiv. Weitere verkaufte oder stillgelegte Fahrzeuge sind eine Premium-Funktion.',
        'sharing' => 'Fahrzeuge teilen ist eine Premium-Funktion.',
        'comparison' => 'Der Fahrzeugvergleich ist eine Premium-Funktion.',
        'pdfReport' => 'Der PDF-Bericht ist eine Premium-Funktion.',
        'tripCategories' => 'Weitere Fahrtenbuch-Kategorien sind eine Premium-Funktion.',
        'premiumCategories' => 'Diese Kategorie gibt es mit Plus. Wähle z. B. „Sonstiges“.',
        'customCategories' => 'Eigene Kategorien sind eine Plus-Funktion.',
    ];
    $feature = (string)($e->data['feature'] ?? '');
    $limit = (int)($e->data['limit'] ?? 1);
    return sprintf($texte[$feature] ?? 'Das ist eine Premium-Funktion.', $limit === 1 ? 'ein Fahrzeug' : $limit . ' Fahrzeuge');
}

/**
 * Status eines archivierten Fahrzeugs (#79) als Text, z. B. „Verkauft am 12.03.2026“ oder „Stillgelegt bis 01.04.2026“.
 */
function fahrzeugStatusText(array $fahrzeug): string
{
    $datum = fn($d) => $d ? date('d.m.Y', strtotime((string)$d)) : null;
    if (($fahrzeug['status'] ?? 'active') === 'sold') {
        $am = $datum($fahrzeug['sale_date'] ?? null);
        return $am ? 'Verkauft am ' . $am : 'Verkauft';
    }
    if (($fahrzeug['status'] ?? 'active') === 'decommissioned') {
        $bis = $datum($fahrzeug['decommissioned_until'] ?? null);
        $ab = $datum($fahrzeug['decommissioned_from'] ?? null);
        return 'Stillgelegt' . ($bis ? ' bis ' . $bis : ($ab ? ' seit ' . $ab : ''));
    }
    return '';
}

/**
 * E-Mail-Bestätigung (#135): Text für die API-Antwort 403 email_not_verified.
 * Bis zur Bestätigung erlaubt die API ein Fahrzeug und einen Eintrag; alles Weitere erst danach.
 */
function emailBestaetigenHinweis(?Throwable $e = null): string
{
    $feature = $e instanceof FuelstatApiException ? (string)($e->data['feature'] ?? '') : '';
    $was = [
        'maxVehicles' => 'Weitere Fahrzeuge kannst du anlegen',
        'maxEntries' => 'Weitere Einträge kannst du erfassen',
        'upload' => 'Bilder kannst du hochladen',
        'import' => 'Der Import ist möglich',
        'mail' => 'Benachrichtigungen kannst du einrichten',
        'push' => 'Push-Benachrichtigungen kannst du aktivieren',
        'feedback' => 'Feedback kannst du senden',
        'stations' => 'Die Tankstellen- und Ladestationssuche ist verfügbar',
        'customCategories' => 'Eigene Kategorien kannst du anlegen',
        'sharing' => 'Fahrzeuge kannst du teilen',
    ][$feature] ?? 'Diese Funktion ist verfügbar';
    return $was . ', sobald du deine E-Mail-Adresse bestätigt hast. Den Link dazu haben wir dir per Mail geschickt (Profil → „E-Mail bestätigen“).';
}

/** Anzeigenamen der Tarife */
function tarifNamen(): array
{
    return ['free' => 'Free', 'plus' => 'Plus', 'fleet' => 'Flotte'];
}

/**
 * Knopf zurück in die App (#175, Android #194), nur wenn der Link aus einer Mail mit quelle=app kommt. Er erscheint per
 * Skript nur auf iPhone/iPad und Android (eine Webseite kann nicht prüfen, ob die App installiert ist; ein
 * fuelstat://-Link ohne App ergäbe eine Fehlermeldung). Auf Android öffnet biazu.de Mail-Links über App Links
 * (assetlinks.json) meist schon selbst in der App; der Knopf hilft bei selbst gehosteten Servern. $pfad z. B. 'email-bestaetigt' oder 'reset-password', $query zusätzliche Werte.
 */
function appKnopf(string $pfad, string $text, array $query = [], string $klassen = 'btn btn-primary w-100'): string
{
    if (($_GET['quelle'] ?? '') !== 'app') {
        return '';
    }
    global $baseUrl;
    $ziel = 'fuelstat://' . $pfad . '?' . http_build_query($query + ['server' => rtrim((string)$baseUrl, '/')]);
    return '<a class="' . htmlspecialchars($klassen) . ' d-none" data-nur-app href="' . htmlspecialchars($ziel) . '">'
        . '<i class="fas fa-mobile-screen" aria-hidden="true"></i>' . htmlspecialchars($text) . '</a>'
        . '<script nonce="' . htmlspecialchars(cspNonce()) . '">(function(){var ua=navigator.userAgent,app=/iPad|iPhone|iPod|Android/.test(ua)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);'
        . 'if(!app)return;var zeigen=function(){document.querySelectorAll("[data-nur-app]").forEach(function(a){a.classList.remove("d-none");});};'
        . 'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",zeigen);else zeigen();})();</script>';
}
