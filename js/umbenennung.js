/*
 * Hinweis zur Umbenennung (#207, includes/umbenennung_hinweis.php)
 *
 * Erscheint einmal je Gerät: Gemerkt wird im lokalen Speicher (biazu_umbenennung_gesehen). Geht der nicht (privater
 * Modus), wenigstens für die Sitzung; geht auch das nicht, bleibt der Hinweis weg, statt auf jeder Seite zu erscheinen.
 * Die Schritte für das eigene Gerät stehen oben, die übrigen unter „Andere Geräte“.
 */
(function () {
    'use strict';

    var SCHLUESSEL = 'biazu_umbenennung_gesehen';
    var dialog = document.getElementById('umbenennungHinweis');
    if (!dialog || !window.bootstrap || !bootstrap.Modal) return;

    function speicher() {
        var arten = ['localStorage', 'sessionStorage'];
        for (var i = 0; i < arten.length; i++) {
            try {
                var s = window[arten[i]];
                s.setItem(SCHLUESSEL + '_test', '1');
                s.removeItem(SCHLUESSEL + '_test');
                return s;
            } catch (e) { /* nächster Speicher */ }
        }
        return null;
    }

    var s = speicher();
    if (!s) return;
    try {
        if (s.getItem(SCHLUESSEL) !== null) return;
        // Schon in einem anderen Speicher gemerkt (z. B. erst privat, jetzt nicht mehr)
        if (s !== window.sessionStorage && window.sessionStorage.getItem(SCHLUESSEL) !== null) return;
    } catch (e) { /* weiter mit Anzeigen */ }

    // Plattform grob erkennen (wie der Knopf zur iOS-App, appKnopf() in includes/api_helpers.php)
    var ua = navigator.userAgent || '';
    var plattform = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        ? 'ios' : (/Android/i.test(ua) ? 'android' : 'computer');
    var andere = dialog.querySelector('[data-umbenennung-andere]');
    var liste = dialog.querySelector('[data-umbenennung-andere-liste]');
    dialog.querySelectorAll('[data-umbenennung-schritte] [data-plattform]').forEach(function (schritt) {
        if (schritt.getAttribute('data-plattform') !== plattform && liste) liste.appendChild(schritt);
    });
    if (andere && liste && liste.children.length) andere.hidden = false;

    function gesehen() {
        try { s.setItem(SCHLUESSEL, new Date().toISOString()); } catch (e) { /* dann eben beim nächsten Mal */ }
    }
    // Als gesehen gilt der Hinweis, sobald er offen war: auch wenn man über den Link zu den Passkeys weitergeht
    dialog.addEventListener('shown.bs.modal', gesehen);

    bootstrap.Modal.getOrCreateInstance(dialog).show();
})();
