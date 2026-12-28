<?php
// Warnung bei unplausiblem Tachostand (Formulare „Eintrag erfassen“ und „Eintrag bearbeiten“).
// Erwartet: $fahrzeug_id; optional $tachoAusnahmeId (der gerade bearbeitete Eintrag).
// Die Regeln stehen nur in der API (#51): Das Formular fragt GET /vehicles/:id/odometer-check über
// pages/tacho_pruefen.php und zeigt deren Warnung. Sie blockiert nicht: Beim Speichern wird einmal nachgefragt
// (z. B. nach einem Tachotausch). Ist die Prüfung nicht erreichbar, wird ohne Warnung gespeichert.
?>
<script nonce="<?= cspNonce() ?>">
(function () {
  var pruefUrl = <?= json_encode(rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/pages/x.php'), '/') . '/tacho_pruefen.php') ?>;
  var fahrzeug = <?= json_encode((string)($fahrzeug_id ?? '')) ?>;
  var ausnahme = <?= json_encode((string)($tachoAusnahmeId ?? '')) ?>;
  var feld = document.querySelector('input[name="tachostand"]');
  var datumFeld = feld && feld.form ? feld.form.querySelector('input[name="datum"]') : null;
  if (!feld || !datumFeld || !fahrzeug) return;

  var hinweis = document.createElement('div');
  hinweis.className = 'form-text text-warning-emphasis d-none';
  hinweis.setAttribute('role', 'status');
  feld.insertAdjacentElement('afterend', hinweis);

  // Zusatz je Warnung, wie bisher: bei „zu hoch“ ist eher das Datum falsch
  var zusatz = { higher_than_next: ' Stimmt das Datum?' };
  var ergebnisse = {}; // Schlüssel "km|datum" → Warntext oder ''
  var laufend = {};

  function schluessel() {
    var wert = parseInt(feld.value, 10);
    return wert >= 0 && datumFeld.value ? wert + '|' + datumFeld.value : null;
  }
  function holen(k) {
    if (k in ergebnisse) return Promise.resolve(ergebnisse[k]);
    if (laufend[k]) return laufend[k];
    var teile = k.split('|');
    var p = new URLSearchParams({ fahrzeug_id: fahrzeug, km: teile[0], datum: teile[1] });
    if (ausnahme) p.set('ausnahme', ausnahme);
    laufend[k] = fetch(pruefUrl + '?' + p.toString(), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var w = (d && d.warnings && d.warnings[0]) || null;
        ergebnisse[k] = w ? w.message + (zusatz[w.code] || ' Tippfehler?') : '';
        return ergebnisse[k];
      })
      .catch(function () { return ''; }) // nicht erreichbar: keine Warnung, nicht merken
      .finally(function () { delete laufend[k]; });
    return laufend[k];
  }
  function zeige(text) {
    hinweis.textContent = text ? '⚠ ' + text : '';
    hinweis.classList.toggle('d-none', !text);
    feld.classList.toggle('border-warning', !!text);
  }
  function pruefen() {
    var k = schluessel();
    if (!k) { zeige(''); return Promise.resolve(''); }
    return holen(k).then(function (text) { if (schluessel() === k) zeige(text); return text; });
  }

  // Während des Tippens keine neue Warnung einblenden (jede Zwischenzahl wäre "zu niedrig" und das Layout
  // würde springen, #90); eine angezeigte Warnung verschwindet aber, sobald der Wert passt.
  var warten;
  feld.addEventListener('input', function () {
    if (hinweis.classList.contains('d-none')) return;
    clearTimeout(warten);
    warten = setTimeout(pruefen, 300);
  });
  feld.addEventListener('change', pruefen);
  datumFeld.addEventListener('change', pruefen);

  var bestaetigt = null;
  feld.form.addEventListener('submit', function (e) {
    var k = schluessel();
    if (!k || bestaetigt === k) return;
    // Ergebnis schon da: sofort entscheiden; sonst erst prüfen und danach erneut absenden
    if (k in ergebnisse) {
      var text = ergebnisse[k];
      zeige(text);
      if (text && !confirm('Der Tachostand wirkt unplausibel:\n\n' + text + '\n\nTrotzdem speichern?')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        feld.focus();
      }
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    var formular = feld.form;
    var knopf = e.submitter || null;
    pruefen().then(function (text) {
      if (text && !confirm('Der Tachostand wirkt unplausibel:\n\n' + text + '\n\nTrotzdem speichern?')) {
        feld.focus();
        return;
      }
      bestaetigt = k;
      if (!formular.requestSubmit) formular.submit();
      else if (knopf) formular.requestSubmit(knopf);
      else formular.requestSubmit();
    });
  });
})();
</script>
