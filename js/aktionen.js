// Kleine Aktionen ohne Inline-Handler (#199, Content-Security-Policy ohne 'unsafe-inline'). Per Ereignis-Delegation, gilt
// also auch für nachgeladene Zeilen (Einträge, Fahrten):
//   data-confirm="Frage?"          an <form> (beim Absenden) oder an einem Absende-Knopf (beim Klick): erst nachfragen
//   data-confirm-anzahl="Selektor" ersetzt {anzahl} in der Frage durch die Anzahl passender Elemente
//   data-auto-submit               an <select>/<input>: Formular bei Änderung absenden
//   data-set-aktion="wert"         setzt vor dem Absenden das Feld „aktion“ des Formulars
//   data-print                     druckt die Seite
//   data-passwort-umschalten="id"   zeigt bzw. verbirgt das Passwort im Feld mit dieser id
// Außerdem: waagerecht scrollbare Tabellen (.table-responsive) per Tastatur erreichbar (WCAG 2.1.1, #230)
(function () {
  function frage(el) {
    var text = el.getAttribute('data-confirm');
    var sel = el.getAttribute('data-confirm-anzahl');
    if (sel) text = text.replace('{anzahl}', String(document.querySelectorAll(sel).length));
    return window.confirm(text);
  }
  function setzeAktion(el) {
    var wert = el.getAttribute('data-set-aktion');
    if (wert !== null && el.form && el.form.elements.aktion) el.form.elements.aktion.value = wert;
  }

  document.addEventListener('click', function (e) {
    var knopf = e.target.closest('[data-print]');
    if (knopf) { e.preventDefault(); window.print(); return; }
    var auge = e.target.closest('[data-passwort-umschalten]');
    if (auge) {
      var feld = document.getElementById(auge.getAttribute('data-passwort-umschalten'));
      if (!feld) return;
      var zeigen = feld.type === 'password';
      feld.type = zeigen ? 'text' : 'password';
      auge.setAttribute('aria-pressed', zeigen ? 'true' : 'false');
      auge.setAttribute('aria-label', zeigen ? 'Passwort verbergen' : 'Passwort anzeigen');
      auge.title = auge.getAttribute('aria-label');
      var symbol = auge.querySelector('i');
      if (symbol) symbol.className = zeigen ? 'fas fa-eye-slash' : 'fas fa-eye';
      return;
    }
    var absenden = e.target.closest('button[data-confirm], input[type="submit"][data-confirm], button[data-set-aktion]');
    if (!absenden) return;
    if (absenden.hasAttribute('data-confirm') && !frage(absenden)) { e.preventDefault(); return; }
    setzeAktion(absenden);
    // Formular fragt nicht noch einmal nach
    if (absenden.form && absenden.hasAttribute('data-confirm')) absenden.form.dataset.confirmBestaetigt = '1';
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute || !form.hasAttribute('data-confirm')) return;
    if (form.dataset.confirmBestaetigt === '1') { delete form.dataset.confirmBestaetigt; return; }
    if (!frage(form)) e.preventDefault();
  }, true);

  // Nicht doppelt absenden: Ein zweiter Tipp auf „Speichern“, während die Seite bei langsamem Netz noch lädt, würde
  // den Eintrag zweimal anlegen. Downloads (data-download) und Formulare mit eigenem Skript (preventDefault) sind
  // ausgenommen. Nach 15 Sekunden oder beim Zurückkehren auf die Seite geht es wieder.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented || !form.getAttribute || (form.getAttribute('method') || 'get').toLowerCase() !== 'post') return;
    if (form.hasAttribute('data-download') || (form.target && form.target !== '_self')) return;
    if (form.dataset.gesendet) { e.preventDefault(); return; }
    form.dataset.gesendet = '1';
    setTimeout(function () { delete form.dataset.gesendet; }, 15000);
  });
  window.addEventListener('pageshow', function () {
    document.querySelectorAll('form[data-gesendet]').forEach(function (f) { delete f.dataset.gesendet; });
  });

  document.addEventListener('change', function (e) {
    var feld = e.target.closest('[data-auto-submit]');
    if (!feld || !feld.form) return;
    setzeAktion(feld);
    // submit() wie vorher: löst kein submit-Ereignis aus, also auch keine Rückfrage
    feld.form.submit();
  });

  // Tabellen, die breiter als der Bildschirm sind, bekommen einen Tabstopp und einen Namen, damit man sie mit den
  // Pfeiltasten scrollen kann
  function tabellenErreichbar() {
    document.querySelectorAll('.table-responsive').forEach(function (box) {
      var scrollbar = box.scrollWidth > box.clientWidth + 1;
      if (scrollbar && !box.hasAttribute('tabindex')) {
        var tabelle = box.querySelector('table');
        var titel = (tabelle && tabelle.caption && tabelle.caption.textContent.trim())
          || (box.previousElementSibling && /^H[1-6]$/.test(box.previousElementSibling.tagName) && box.previousElementSibling.textContent.trim())
          || 'Tabelle';
        box.setAttribute('tabindex', '0');
        box.setAttribute('role', 'region');
        box.setAttribute('aria-label', titel + ', waagerecht scrollbar');
        box.dataset.tabstopp = '1';
      } else if (!scrollbar && box.dataset.tabstopp === '1') {
        box.removeAttribute('tabindex');
        box.removeAttribute('role');
        box.removeAttribute('aria-label');
        delete box.dataset.tabstopp;
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tabellenErreichbar);
  else tabellenErreichbar();
  window.addEventListener('resize', tabellenErreichbar);
})();
