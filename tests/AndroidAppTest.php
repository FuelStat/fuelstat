<?php
// Android-App (Beta): Geräteerkennung und Download-Adresse aus /health
require __DIR__ . '/../includes/android_app.php';

assert(androidGeraet('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36'));
assert(androidGeraet('Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0'));
assert(!androidGeraet('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'));
assert(!androidGeraet('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36'));
assert(!androidGeraet(''));

$d = androidAppDownload(['apps' => ['android' => ['minimum_version' => '0.2.0', 'recommended_version' => '0.2.1']]]);
assert($d === ['version' => '0.2.1', 'url' => 'https://github.com/FuelStat/fuelstat-android/releases/download/v0.2.1/biazu-0.2.1.apk']);
// Ohne oder mit seltsamer Version: Liste der Releases
foreach ([[], ['apps' => ['android' => ['recommended_version' => null]]], ['apps' => ['android' => ['recommended_version' => '0.2"/><script>']]]] as $h) {
    assert(androidAppDownload($h) === ['version' => null, 'url' => 'https://github.com/FuelStat/fuelstat-android/releases']);
}

// Hinweis: nur auf Android, nicht auf der Installationsseite
$_SERVER['HTTP_USER_AGENT'] = 'Mozilla/5.0 (Linux; Android 14)';
assert(str_contains(androidHinweis('/', 'index.php'), 'pages/android.php'));
assert(androidHinweis('/', 'android.php') === '');
$_SERVER['HTTP_USER_AGENT'] = 'Mozilla/5.0 (iPhone)';
assert(androidHinweis('/', 'index.php') === '');
echo "All tests passed\n";
