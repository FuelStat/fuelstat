# Marke: Logo und App-Icon

Logo und App-Icon von **Biazu** (Umbenennung siehe #207). Beschrieben ist die Marke in
[`docs/design.md`](../../docs/design.md#2-marke). Diese Dateien sind die gemeinsame Quelle für Web/PWA, iOS und
Android; die Apps kopieren die Größen, die sie brauchen.

**Stand:** Die Dateien sind aus dem Screenshot des Entwurfs als Vektor nachgebaut (Geometrie und Farben
gemessen, Abweichung unter 1 % der Pixel). Liegt das Original als Vektor oder PDF vor, ersetzt es die
`.svg`-Dateien, die PNGs werden daraus neu erzeugt.

## Dateien

| Datei | Zweck |
|---|---|
| `biazu-icon.svg` | Master, quadratische Vollfläche ohne Rundung (Quelle für iOS und PWA) |
| `biazu-logo-rounded.svg` | Mit gerundeten Ecken, für README, Stores, Vorschau |
| `biazu-glyph.svg` | Nur das Zeichen (B mit Tachonadel), transparent |
| `icon-1024.png` | iOS (Xcode, App Store): 1024 × 1024, Vollfläche, ohne Alpha-Kanal |
| `icon-512.png`, `icon-192.png` | PWA `purpose: any` |
| `icon-maskable-512.png` | PWA `purpose: maskable`: Zeichen in der Sicherheitszone, Rand bleibt Navy |
| `icon-rounded-512.png` | Vorschau mit Rundung |
| `apple-touch-icon.png` | 180 × 180, Vollfläche (Safari/iOS-Startbildschirm) |
| `favicon.ico`, `favicon-16.png`, `favicon-32.png`, `favicon-48.png` | Browser-Tab |
| `biazu-social.png` | Link-Vorschau (Open Graph, X, WhatsApp, Signal …): 1200 × 630, unter 300 KB, Text mittig, damit quadratische Zuschnitte das Logo behalten (`includes/seo.php`) |

## Farben

| Element | Wert |
|---|---|
| Hintergrund (Navy) | `#101C32` |
| Zeichen „B“ (Türkis) | `#7ED0CC` |
| Tachonadel (Orange) | `#F09166` |

Kontrast auf Navy: Türkis 9,5 : 1, Orange 7,2 : 1.

## Wo eingebaut

**Web/PWA (#207, Phase 1):** Die Web-App nutzt die Dateien direkt aus diesem Ordner, die früheren Dateien
`images/icon-*.png`, `images/new-icon*` und `images/apple-touch-icon.png` sind entfernt.

- `<head>` (`includes/header.php`): `favicon.ico`, `favicon-16/32/48.png`, `apple-touch-icon.png`
- `manifest.json`: `icon-192.png`, `icon-512.png` (`any`), `icon-maskable-512.png` (`maskable`), Kurzbefehle mit
  `icon-192.png`
- `service-worker.js`: Vorab-Cache und Symbol der Push-Nachrichten (`icon-192.png`)
- Logo in Kopfleiste, Anmeldung, Registrierung, Willkommensseite und im Hinweis zur Umbenennung: `biazu-icon.svg`

Alle Adressen tragen `?v=` (Änderungszeit der Datei) bzw. stehen in einem neuen Cache des Service Workers, damit
Browser die neuen Symbole laden. Ersetzt eine neue Fassung eine Datei hier, ändert sich `?v=` von selbst; nur
`manifest.json` und `service-worker.js` nennen die Dateien ohne `?v=` (dort bei Bedarf den Cache-Namen erhöhen).

**Noch offen:** iOS (Phase 4) und Android (Phase 5) übernehmen die Icons mit ihrem Namenswechsel.
