<?php
// Ratgeber (#247): öffentliche Artikel für Suche und KI-Antworten. Aufbau je Artikel: die Antwort in den ersten Sätzen,
// Fragen als Zwischenüberschriften, Rechenbeispiele als Tabelle, Datum „zuletzt geprüft“. Ton nach docs/design.md 7.5.
// Zahlen in Beispielen sind als Beispiel gekennzeichnet; Faktoren stammen aus der API (backend/src/services/fuels.js).
// Neue Artikel: Eintrag hier, eine Seite pages/ratgeber-<slug>.php, Zeile in sitemap.xml (tests/SeoTest.php prüft das).

require_once __DIR__ . '/marke.php';

if (!function_exists('ratgeberArtikel')) {
    /** slug => [titel, beschreibung, geprüft am (JJJJ-MM-TT), kurzantwort (HTML), abschnitte: [[frage, html], …]] */
    function ratgeberArtikel(): array
    {
        $app = appNameHtml();
        return [
            'verbrauch' => [
                'Verbrauch richtig berechnen: die Volltank-Methode',
                'So berechnest du den echten Verbrauch deines Autos in Litern pro 100 km: mit der Volltank-Methode, auch bei Teilbetankungen und vergessenen Tankstopps.',
                '2026-12-25',
                '<p>Tank voll, Kilometerstand notieren, beim nächsten Mal wieder voll tanken. Dann gilt: <strong>Verbrauch in l/100 km = getankte Liter ÷ gefahrene Kilometer × 100</strong>. Die getankten Liter sind die Menge, die beim zweiten Volltanken in den Tank passt; die Kilometer sind die Strecke zwischen den beiden Tankstopps.</p>',
                [
                    ['Wie rechne ich den Verbrauch aus?', '<p>Du brauchst zwei volle Tankfüllungen. Bei der ersten notierst du nur den Kilometerstand. Bei der zweiten notierst du Kilometerstand und Liter. Der Verbrauch ergibt sich aus der zweiten Füllung und der Strecke dazwischen.</p>
<div class="table-responsive"><table class="table table-sm">
<caption>Beispiel</caption>
<thead><tr><th>Schritt</th><th class="text-end">Wert</th></tr></thead>
<tbody>
<tr><td>Kilometerstand beim ersten Volltanken</td><td class="text-end">45.200 km</td></tr>
<tr><td>Kilometerstand beim zweiten Volltanken</td><td class="text-end">45.780 km</td></tr>
<tr><td>Gefahrene Strecke</td><td class="text-end">580 km</td></tr>
<tr><td>Getankt beim zweiten Mal</td><td class="text-end">37,4 l</td></tr>
<tr><td>Verbrauch: 37,4 ÷ 580 × 100</td><td class="text-end"><strong>6,45 l/100 km</strong></td></tr>
</tbody></table></div>'],
                    ['Was mache ich bei Teilbetankungen?', '<p>Tankst du zwischendurch nicht voll, rechnest du alle Liter bis zur nächsten vollen Tankfüllung zusammen und teilst durch die Strecke seit der letzten vollen. Einzeln ausgerechnet wäre eine Teilbetankung wertlos: Du weißt nicht, wie viel noch im Tank war.</p>
<div class="table-responsive"><table class="table table-sm">
<caption>Beispiel mit einer Teilbetankung</caption>
<thead><tr><th>Tankstopp</th><th class="text-end">Kilometerstand</th><th class="text-end">Liter</th></tr></thead>
<tbody>
<tr><td>voll</td><td class="text-end">10.000</td><td class="text-end">(Start)</td></tr>
<tr><td>teilweise</td><td class="text-end">10.350</td><td class="text-end">20,0</td></tr>
<tr><td>voll</td><td class="text-end">10.800</td><td class="text-end">31,0</td></tr>
<tr><td colspan="2">Verbrauch: (20,0 + 31,0) ÷ 800 × 100</td><td class="text-end"><strong>6,38 l/100 km</strong></td></tr>
</tbody></table></div>'],
                    ['Was, wenn ich einen Tankstopp vergessen habe?', '<p>Dann fehlen Liter, und der Abschnitt sieht sparsamer aus, als er war. Beginne in dem Fall neu: Markiere die nächste volle Tankfüllung als neuen Startpunkt, statt mit der Lücke zu rechnen. In ' . $app . ' heißt das „Vorherige Tankfüllungen ignorieren“.</p>'],
                    ['Warum zeigt der Bordcomputer etwas anderes?', '<p>Der Bordcomputer schätzt den Verbrauch aus Messwerten des Motors. Das Tankbuch misst, was tatsächlich in den Tank geflossen ist und was du bezahlt hast. Beide Werte können voneinander abweichen. Für Kosten und Vergleiche über längere Zeit ist das Tankbuch die verlässlichere Quelle.</p>'],
                    ['Wie bekomme ich einen aussagekräftigen Durchschnitt?', '<p>Ein einzelner Abschnitt schwankt stark: Autobahn, Stadt, Winter, Dachbox. Aussagekräftig ist der Durchschnitt über mehrere volle Tankfüllungen. Rechne dafür alle Liter seit der ersten vollen Füllung zusammen und teile durch die gesamte Strecke, statt die einzelnen Werte zu mitteln.</p>'],
                    ['Wie hilft ' . APP_NAME . ' dabei?', '<p>Du trägst Datum, Kilometerstand, Menge und Preis ein und setzt bei vollen Tankfüllungen den Haken „Vollgetankt“. ' . $app . ' rechnet Verbrauch, Kosten pro Kilometer und CO₂ je Abschnitt und im Durchschnitt aus, berücksichtigt Teilbetankungen und Lücken und warnt bei unplausiblen Kilometerständen.</p>'],
                ],
            ],
            'e-auto-kosten' => [
                'E-Auto: Kosten pro 100 km berechnen',
                'So rechnest du die Stromkosten deines Elektroautos pro 100 km aus: mit Verbrauch in kWh, Strompreis und Ladeverlusten, zu Hause und unterwegs.',
                '2026-12-25',
                '<p><strong>Kosten pro 100 km = Verbrauch in kWh/100 km × Strompreis in €/kWh.</strong> Rechne mit der Strommenge, die du bezahlst, also laut Ladesäule, Wallbox-Zähler oder Abrechnung, nicht mit der Anzeige im Auto. Nur so sind die Ladeverluste mit drin.</p>',
                [
                    ['Wie rechne ich die Kosten pro 100 km aus?', '<p>Teile die geladenen kWh durch die gefahrenen Kilometer, multipliziere mit 100 und dann mit dem Preis je kWh. Wer an verschiedenen Orten lädt, rechnet einfacher mit den tatsächlich bezahlten Euro: Kosten ÷ Kilometer × 100.</p>
<div class="table-responsive"><table class="table table-sm">
<caption>Beispiel</caption>
<thead><tr><th>Größe</th><th class="text-end">Wert</th></tr></thead>
<tbody>
<tr><td>Geladen laut Wallbox-Zähler</td><td class="text-end">54 kWh</td></tr>
<tr><td>Gefahrene Strecke</td><td class="text-end">300 km</td></tr>
<tr><td>Verbrauch: 54 ÷ 300 × 100</td><td class="text-end">18 kWh/100 km</td></tr>
<tr><td>Strompreis (Beispiel)</td><td class="text-end">0,35 €/kWh</td></tr>
<tr><td>Kosten: 18 × 0,35</td><td class="text-end"><strong>6,30 € pro 100 km</strong></td></tr>
</tbody></table></div>'],
                    ['Was sind Ladeverluste?', '<p>Beim Laden kommt nicht alles im Akku an, was aus der Steckdose oder Ladesäule fließt: Ein Teil geht als Wärme im Ladegerät, im Kabel und im Akku verloren. Wie viel, hängt unter anderem von Ladeleistung, Temperatur und Fahrzeug ab. Bezahlen musst du die volle Menge. Deshalb gehört in das Ladebuch die Menge laut Zähler oder Abrechnung. Die Anzeige im Auto zeigt meist nur, was im Akku angekommen ist, und der Verbrauch sieht dann niedriger aus, als er dich kostet.</p>'],
                    ['Was kostet Laden zu Hause im Vergleich zum Schnellladen?', '<p>Der Preis je kWh unterscheidet sich je nach Ort und Tarif stark. Für deine eigene Rechnung zählen deine Preise. Ein Rechenbeispiel mit angenommenen Preisen bei gleichem Verbrauch:</p>
<div class="table-responsive"><table class="table table-sm">
<caption>Beispiel bei 18 kWh/100 km, Preise angenommen</caption>
<thead><tr><th>Wo geladen</th><th class="text-end">Preis je kWh</th><th class="text-end">Kosten pro 100 km</th></tr></thead>
<tbody>
<tr><td>Zu Hause</td><td class="text-end">0,30 €</td><td class="text-end">5,40 €</td></tr>
<tr><td>Öffentlich, Wechselstrom</td><td class="text-end">0,50 €</td><td class="text-end">9,00 €</td></tr>
<tr><td>Schnelllader, Gleichstrom</td><td class="text-end">0,65 €</td><td class="text-end">11,70 €</td></tr>
</tbody></table></div>
<p>Wer gemischt lädt, sieht den echten Wert erst im Durchschnitt über alle Ladevorgänge.</p>'],
                    ['Warum verbraucht mein E-Auto im Winter mehr?', '<p>Kälte kostet Reichweite: Heizung und Akku-Heizung brauchen Strom, und ein kalter Akku nimmt Energie schlechter auf. Ein Monatsvergleich über das Jahr zeigt, wie stark das bei deinem Auto ausfällt. Vergleiche deshalb Winter mit Winter und nicht Januar mit Juli.</p>'],
                    ['Wie berechne ich den CO₂-Ausstoß beim Laden?', '<p>Geladene kWh × CO₂-Faktor des Stroms. ' . $app . ' rechnet ohne eigene Angabe mit 0,363 kg CO₂ je kWh für den Strommix. Lädst du Ökostrom oder mit der eigenen Photovoltaikanlage, kannst du für dein Fahrzeug einen eigenen Faktor eintragen.</p>'],
                    ['Wie hilft ' . APP_NAME . ' dabei?', '<p>Im Ladebuch trägst du Datum, Kilometerstand, kWh und Kosten ein, auf Wunsch auch Ladeart (zu Hause, öffentlich, Schnelllader), Ladestand vorher und nachher und Ladedauer. ' . $app . ' zeigt Verbrauch in kWh/100 km, Kosten pro 100 km und Preise je Ladeart, auch als Verlauf über die Monate.</p>'],
                ],
            ],
            'plug-in-hybrid' => [
                'Plug-in-Hybrid: echter Verbrauch und Kosten',
                'Wie du den echten Verbrauch eines Plug-in-Hybrids misst: Liter und kWh getrennt erfassen und Energiekosten pro 100 km über beide Energiearten vergleichen.',
                '2026-12-25',
                '<p>Bei einem Plug-in-Hybrid sagt der Benzinverbrauch allein wenig, weil ein Teil der Strecke elektrisch gefahren wird. Aussagekräftig sind die <strong>Energiekosten pro 100 km = (Kosten für Kraftstoff + Kosten für Strom) ÷ gefahrene Kilometer × 100</strong>. Dafür erfasst du Tankfüllungen und Ladevorgänge getrennt mit Menge und Preis.</p>',
                [
                    ['Warum reicht der Benzinverbrauch nicht?', '<p>Wer viel lädt und kurze Strecken fährt, tankt kaum Benzin, bezahlt dafür Strom. Wer selten lädt, fährt fast nur mit dem Verbrenner. Beide Fälle ergeben ganz unterschiedliche Liter pro 100 km. Erst die Kosten über beide Energiearten machen sie vergleichbar, auch mit einem reinen Verbrenner oder E-Auto.</p>'],
                    ['Wie rechne ich die Energiekosten pro 100 km aus?', '<div class="table-responsive"><table class="table table-sm">
<caption>Beispiel über einen Monat</caption>
<thead><tr><th>Größe</th><th class="text-end">Wert</th></tr></thead>
<tbody>
<tr><td>Gefahrene Strecke</td><td class="text-end">1.200 km</td></tr>
<tr><td>Getankt: 30 l für</td><td class="text-end">54,00 €</td></tr>
<tr><td>Geladen: 120 kWh für</td><td class="text-end">36,00 €</td></tr>
<tr><td>Energiekosten: 90,00 ÷ 1.200 × 100</td><td class="text-end"><strong>7,50 € pro 100 km</strong></td></tr>
<tr><td>Anteil Strom an den Kosten</td><td class="text-end">40 %</td></tr>
</tbody></table></div>'],
                    ['Kann ich den Verbrauch je Energieart trotzdem sehen?', '<p>Ja, aber mit Vorsicht. Liter pro 100 km und kWh pro 100 km beziehen sich jeweils auf die gesamte Strecke, nicht nur auf den Teil, den du mit Benzin bzw. Strom gefahren bist. Sie eignen sich zum Vergleich über die Zeit (lade ich mehr als im Vorjahr?), nicht als Verbrauch des Motors.</p>'],
                    ['Wie hilft ' . APP_NAME . ' dabei?', '<p>' . $app . ' führt Tankfüllungen und Ladevorgänge eines Plug-in-Hybrids im selben Fahrzeug, zeigt Energiekosten pro 100 km als Hauptkennzahl, den Anteil des Stroms und den Verlauf je Monat und Jahr.</p>'],
                ],
            ],
            'kosten-pro-km' => [
                'Was kostet mein Auto wirklich pro Kilometer?',
                'So berechnest du die echten Kosten deines Autos pro Kilometer: Energie, Versicherung, Steuer, Werkstatt und Wertverlust, mit Rechenbeispiel.',
                '2026-12-25',
                '<p><strong>Kosten pro Kilometer = alle Kosten des Autos ÷ gefahrene Kilometer.</strong> Dazu gehören neben Kraftstoff oder Strom auch Versicherung, Steuer, Werkstatt, Reifen, Parken und der Wertverlust. Wer nur die Energie rechnet, unterschätzt die Kosten deutlich.</p>',
                [
                    ['Welche Kosten gehören dazu?', '<ul>
<li><strong>Energie:</strong> Kraftstoff und Strom.</li>
<li><strong>Fixkosten:</strong> Versicherung und Kfz-Steuer, unabhängig davon, wie viel du fährst.</li>
<li><strong>Werkstatt und Wartung:</strong> Inspektion, TÜV, Reparaturen, Reifen.</li>
<li><strong>Unterwegs:</strong> Parken, Maut, Waschen.</li>
<li><strong>Wertverlust:</strong> Kaufpreis minus Restwert oder Verkaufserlös. Oft der größte Posten, weil er nicht auf einer Rechnung steht.</li>
</ul>'],
                    ['Wie rechne ich das aus?', '<div class="table-responsive"><table class="table table-sm">
<caption>Beispiel über ein Jahr mit 12.000 km</caption>
<thead><tr><th>Posten</th><th class="text-end">Kosten im Jahr</th></tr></thead>
<tbody>
<tr><td>Kraftstoff</td><td class="text-end">1.300 €</td></tr>
<tr><td>Versicherung</td><td class="text-end">550 €</td></tr>
<tr><td>Kfz-Steuer</td><td class="text-end">140 €</td></tr>
<tr><td>Werkstatt, TÜV, Reifen</td><td class="text-end">600 €</td></tr>
<tr><td>Parken, Waschen</td><td class="text-end">150 €</td></tr>
<tr><td>Wertverlust</td><td class="text-end">2.000 €</td></tr>
<tr><td><strong>Summe</strong></td><td class="text-end"><strong>4.740 €</strong></td></tr>
<tr><td>Pro Kilometer: 4.740 ÷ 12.000</td><td class="text-end"><strong>0,40 €</strong></td></tr>
<tr><td>Nur Kraftstoff: 1.300 ÷ 12.000</td><td class="text-end">0,11 €</td></tr>
</tbody></table></div>
<p>Im Beispiel macht der Kraftstoff nur gut ein Viertel der Kosten aus.</p>'],
                    ['Wie schätze ich den Wertverlust?', '<p>Kaufpreis minus heutiger Wert, geteilt durch die Monate seit dem Kauf, ergibt den Wertverlust pro Monat. Den heutigen Wert findest du in Gebrauchtwagenbörsen bei vergleichbaren Fahrzeugen. Nach einem Verkauf nimmst du den tatsächlichen Erlös.</p>'],
                    ['Warum sinken die Kosten pro Kilometer, wenn ich mehr fahre?', '<p>Fixkosten und ein großer Teil des Wertverlusts fallen auch an, wenn das Auto steht. Verteilt auf mehr Kilometer wird jeder einzelne günstiger. Wer wenig fährt, zahlt deshalb pro Kilometer oft deutlich mehr, als der Kraftstoffpreis vermuten lässt.</p>'],
                    ['Wie hilft ' . APP_NAME . ' dabei?', '<p>' . $app . ' sammelt Tankfüllungen, Ladevorgänge und Ausgaben je Fahrzeug, ordnet sie Kostengruppen zu und rechnet die Gesamtkosten über die Besitzzeit aus: laufende Kosten plus Wertverlust, pro Monat und pro Kilometer, mit druckbarem Bericht. Mit einem Budget siehst du außerdem, womit bis Jahresende zu rechnen ist.</p>'],
                ],
            ],
            'vergleich' => [
                APP_NAME . ' im Vergleich: Spritmonitor, Fuelio und Excel',
                'Tankbuch und Fahrzeugkosten: Was ' . APP_NAME . ', Spritmonitor, Fuelio und eine Excel-Tabelle jeweils gut können, was sie kosten und wo deine Daten liegen. Ehrlich, mit Tabelle.',
                '2026-12-25',
                '<p>Kurz gesagt: <strong>Spritmonitor</strong> passt, wenn du deinen Verbrauch mit vielen anderen Fahrern desselben Modells vergleichen willst. <strong>Fuelio</strong> passt, wenn alles auf dem Handy bleiben soll. <strong>Excel</strong> passt, wenn du jede Spalte selbst bestimmen willst. ' . $app . ' passt, wenn du die <strong>Gesamtkosten</strong> deines Autos sehen willst, ein <strong>Elektroauto oder einen Plug-in-Hybrid</strong> fährst, an Termine erinnert werden möchtest und weder Werbung noch Tracking willst.</p>',
                [
                    ['Was unterscheidet die vier auf einen Blick?', '<p class="fs-label">Stand Dezember 2026. Angaben zu anderen Apps laut deren App-Store-Einträgen und Websites; Preise und Funktionen können sich ändern. Auf dem Handy lässt sich die Tabelle seitlich verschieben.</p>
<div class="table-responsive"><table class="table table-sm vergleich-tabelle">
<caption class="visually-hidden">' . APP_NAME . ', Spritmonitor, Fuelio und Excel im Vergleich</caption>
<thead><tr><th>Merkmal</th><th>' . $app . '</th><th>Spritmonitor</th><th>Fuelio</th><th>Excel-Tabelle</th></tr></thead>
<tbody>
<tr><th scope="row">Nutzen auf</th><td>Browser auf Computer und Handy, als App installierbar; Android-App (Beta); iPhone-App in Arbeit</td><td>Website, Apps für iPhone und Android</td><td>App für Android und iPhone</td><td>Computer; am Handy mühsam</td></tr>
<tr><th scope="row">Kosten</th><td>In der Beta kostenlos; danach ein kostenloser Tarif und Plus mit mehr Funktionen</td><td>Kostenlos; werbefrei in der App für einmalig 0,99 €</td><td>Kostenlos; Pro als Abo</td><td>Office-Lizenz, oder kostenlos mit LibreOffice bzw. Google Tabellen</td></tr>
<tr><th scope="row">Werbung</th><td>Keine, auch kein Tracking</td><td>Ja, ohne Kauf</td><td>Ja, in der kostenlosen Version</td><td>Keine</td></tr>
<tr><th scope="row">Daten liegen</th><td>In deinem Konto auf dem Server; auf Wunsch auf deinem eigenen Server (Open Source)</td><td>In deinem Konto bei Spritmonitor</td><td>Auf dem Handy, Sicherung in iCloud bzw. Google Drive</td><td>In deiner Datei</td></tr>
<tr><th scope="row">Verbrauch vieler Fahrer vergleichen</th><td>Nein</td><td>Ja, das ist die Stärke</td><td>Nein</td><td>Nein</td></tr>
<tr><th scope="row">Gesamtkosten mit Wertverlust</th><td>Ja, pro Monat und pro Kilometer</td><td>Kosten ja, Wertverlust nein</td><td>Kosten ja, Wertverlust nein</td><td>Wenn du es selbst baust</td></tr>
<tr><th scope="row">Übernahme deiner Daten</th><td>CSV-Import, z. B. aus Spritmonitor oder Excel; Export als CSV</td><td>Export als CSV</td><td>Import und Export als CSV</td><td>Ist schon eine Datei</td></tr>
</tbody></table></div>'],
                    ['Wann ist Spritmonitor die bessere Wahl?', '<p>Spritmonitor gibt es seit vielen Jahren, und sehr viele Fahrer tragen dort ihre Tankfüllungen ein. Daraus entstehen echte Verbrauchswerte je Modell und Motor. Wenn du vor dem Autokauf wissen willst, was ein Modell im Alltag verbraucht, oder deinen Verbrauch mit anderen vergleichen möchtest, ist das unschlagbar. ' . $app . ' hat diese Gemeinschaftsdaten nicht.</p>'],
                    ['Wann ist Fuelio die bessere Wahl?', '<p>Fuelio ist eine ausgereifte Handy-App. Die Daten bleiben auf dem Gerät und werden in deine eigene Cloud gesichert, ein Konto bei einem Anbieter brauchst du nicht. Wer nur am Handy erfasst und keinen Zugriff über den Browser braucht, ist damit gut bedient.</p>'],
                    ['Wann reicht eine Excel-Tabelle?', '<p>Für ein Auto und ein paar Tankfüllungen im Monat reicht eine Tabelle völlig. Du bestimmst jede Spalte und jede Formel. Aufwendig wird es bei Teilbetankungen, mehreren Fahrzeugen, Ladevorgängen und Erinnerungen an TÜV oder Ölwechsel; das musst du alles selbst bauen und pflegen.</p>'],
                    ['Wofür ist ' . APP_NAME . ' gemacht?', '<ul>
<li><strong>Gesamtkosten:</strong> Tanken, Laden, Werkstatt, Versicherung, Steuer und Wertverlust zusammen, pro Monat und pro Kilometer, mit druckbarem Bericht und Budget mit Prognose bis Jahresende.</li>
<li><strong>Elektroauto und Plug-in-Hybrid:</strong> kWh, Ladeart und Ladestand, Verbrauch auch ohne volle Ladung, beim Plug-in-Hybrid Energiekosten pro 100 km über Kraftstoff und Strom.</li>
<li><strong>Termine:</strong> TÜV, Wartung, Versicherung und Steuer mit Erinnerung per Mail oder Push.</li>
<li><strong>Mehr als Tanken:</strong> Fahrtenbuch, Fahrzeuge mit anderen teilen, Tankstellenpreise und Ladestationen in der Nähe.</li>
<li><strong>Ohne Werbung und Tracking,</strong> Open Source; wer will, betreibt ' . $app . ' auf dem eigenen Server.</li>
</ul>'],
                    ['Kann ich meine Daten mitnehmen?', '<p>Ja, in beide Richtungen. Der Import von ' . $app . ' erkennt die Spalten üblicher CSV-Dateien, etwa aus Spritmonitor oder einer Excel-Liste, und zeigt vor dem Übernehmen eine Vorschau. Umgekehrt exportierst du alle Einträge jederzeit als CSV-Datei.</p>'],
                ],
            ],
        ];
    }

    /** Strukturierte Daten (JSON-LD) für einen Artikel */
    function ratgeberStrukturDaten(string $slug, string $baseUrl): string
    {
        require_once __DIR__ . '/csp.php';
        [$titel, $beschreibung, $datum] = ratgeberArtikel()[$slug];
        $daten = [
            '@context' => 'https://schema.org',
            '@type' => 'Article',
            'headline' => $titel,
            'description' => $beschreibung,
            'inLanguage' => 'de',
            'datePublished' => $datum,
            'dateModified' => $datum,
            'url' => $baseUrl . 'pages/ratgeber-' . $slug . '.php',
            'author' => ['@type' => 'Organization', 'name' => APP_NAME, 'url' => $baseUrl],
            'publisher' => ['@type' => 'Organization', 'name' => APP_NAME, 'url' => $baseUrl, 'logo' => ['@type' => 'ImageObject', 'url' => $baseUrl . 'images/marke/icon-512.png']],
            'image' => $baseUrl . 'images/marke/biazu-social.png',
        ];
        $json = json_encode($daten, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG);
        return '<script type="application/ld+json" nonce="' . htmlspecialchars(cspNonce()) . '">' . $json . '</script>' . "\n";
    }
}
