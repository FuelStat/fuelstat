// Hinweise zu neuen Passwörtern (#199): sehr verbreitete Passwörter und die Grenze von 72 Byte (bcrypt). Nur ein Hinweis,
// kein Zwang; die API prüft Länge und Grenze selbst. Gilt für alle Felder mit autocomplete="new-password".
(function () {
  var haeufig = ['passwort', 'passwort1', 'passwort123', 'password', 'password1', 'password123', 'passw0rt', 'p@ssw0rt',
    '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', '123123123', 'qwertz123', 'qwertzui',
    'qwerty123', 'qwertyui', 'asdfghjk', 'abc12345', 'hallo123', 'geheim123', 'willkommen', 'willkommen1', 'iloveyou',
    'letmein1', 'admin123', 'test1234', 'fussball', 'schalke04', 'sommer2026', 'winter2026', 'biazu123', 'biazu2026'];
  var bytes = function (s) { return window.TextEncoder ? new TextEncoder().encode(s).length : s.length; };
  document.querySelectorAll('input[type="password"][autocomplete="new-password"]').forEach(function (feld, i) {
    if (feld.id && feld.id.indexOf('confirm') !== -1) return; // nicht beim Wiederholen
    var hinweis = document.createElement('div');
    hinweis.className = 'form-text text-warning-emphasis';
    hinweis.id = 'passwortHinweis' + i;
    hinweis.setAttribute('aria-live', 'polite');
    // Unter die Eingabegruppe bzw. das Feld
    (feld.parentElement.classList.contains('input-group') ? feld.parentElement : feld).insertAdjacentElement('afterend', hinweis);
    feld.setAttribute('aria-describedby', ((feld.getAttribute('aria-describedby') || '') + ' ' + hinweis.id).trim());
    feld.addEventListener('input', function () {
      var wert = feld.value;
      hinweis.textContent = bytes(wert) > 72
        ? 'Das Passwort ist zu lang. Erlaubt sind höchstens 72 Byte, das sind 72 Zeichen ohne Umlaute und Sonderzeichen.'
        : (haeufig.indexOf(wert.toLowerCase()) !== -1
          ? 'Dieses Passwort ist sehr verbreitet und leicht zu erraten. Wähle besser ein eigenes.'
          : '');
    });
  });
})();
