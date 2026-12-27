// Screenshots der App für die Startseite (#247): legt ein Demokonto mit einem Jahr Daten an und nimmt Start, Erfassen,
// Statistik und Kosten auf, je hell und dunkel, 390 × 844 px bei doppelter Auflösung. Ergebnis: images/startseite/*.webp.
// Aufruf (frische Datenbank wie beim Rundgang):  SKRIPT=tests/e2e/startseite-bilder.js tests/e2e/rundgang.sh
// Braucht zusätzlich ImageMagick (convert) für WebP.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE;
const API = process.env.API;
const ZIEL = path.join(__dirname, '../../images/startseite');
const PASSWORT = 'Passwort123';

async function api(method, pfad, { token, body } = {}) {
  const res = await fetch(API + pfad, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => null);
  if (res.status >= 400) throw new Error(`${method} ${pfad}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

// Gleichbleibende „Zufallszahlen“, damit die Bilder bei jedem Lauf gleich aussehen
let saat = 7;
const zufall = () => ((saat = (saat * 16807) % 2147483647) - 1) / 2147483646;
const tageZurueck = (n) => new Date(Date.now() - n * 86400000);
const iso = (d) => d.toISOString();

// Fahrzeugbild: eigene Illustration (tests/e2e/demo-fahrzeug.svg), im Browser gerendert und hochgeladen
async function fahrzeugbild(browser, token, vehicleId) {
  const seite = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await seite.setContent(`<body style="margin:0">${fs.readFileSync(path.join(__dirname, 'demo-fahrzeug.svg'), 'utf8')}</body>`);
  const jpg = await seite.screenshot({ type: 'jpeg', quality: 90 });
  await seite.close();
  const form = new FormData();
  form.append('file', new Blob([jpg], { type: 'image/jpeg' }), 'fahrzeug.jpg');
  const res = await fetch(`${API}/vehicles/${vehicleId}/media/upload`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  const json = await res.json();
  if (!res.ok) throw new Error('Upload: ' + JSON.stringify(json));
  await api('PATCH', `/vehicles/${vehicleId}`, { token, body: { imageUrl: json.url ?? json.media?.url } });
}

async function demodaten() {
  const email = `demo-${Date.now()}@example.test`;
  await api('POST', '/auth/register', { body: { email, password: PASSWORT, acceptTerms: true, username: 'Alex' } });
  const { token } = await api('POST', '/auth/login', { body: { email, password: PASSWORT } });
  const kauf = tageZurueck(640);
  const golf = await api('POST', '/vehicles', { token, body: {
    name: 'Golf Variant', fuelType: 'e10', brand: 'VW', model: 'Golf Variant', year: 2020,
    purchaseDate: iso(kauf).slice(0, 10), purchasePrice: 21500, residualValue: 18200, insurancePremium: 512, insuranceDueMonth: 1, taxAmount: 148, taxDueMonth: 9
  } });
  // Gut ein Jahr Tanken: alle 14 bis 22 Tage, 36 bis 46 Liter, Preis um 1,75 €, Verbrauch um 6,4 l/100 km
  let km = 48200;
  let tage = 400;
  await api('POST', '/fillups', { token, body: { vehicleId: golf.id, odometerKm: km, amount: 40, totalCostEur: 69.6, filledAt: iso(tageZurueck(tage)), isFull: true, station: 'Aral' } });
  const stationen = ['Aral', 'Shell', 'Jet', 'Esso', 'Aral', 'Total'];
  let i = 0;
  // Letzte Tankfüllung vor wenigen Tagen, nie in der Zukunft
  while (tage > 24) {
    tage -= 14 + Math.round(zufall() * 8);
    const liter = 36 + zufall() * 10;
    const verbrauch = 6.0 + zufall() * 0.9 + (new Date(tageZurueck(tage)).getMonth() < 2 || new Date(tageZurueck(tage)).getMonth() > 9 ? 0.4 : 0);
    km += Math.round(liter / verbrauch * 100);
    const preis = 1.69 + zufall() * 0.14;
    await api('POST', '/fillups', { token, body: {
      vehicleId: golf.id, odometerKm: km, amount: Math.round(liter * 100) / 100, totalCostEur: Math.round(liter * preis * 100) / 100,
      filledAt: iso(tageZurueck(tage)), isFull: true, station: stationen[i++ % stationen.length]
    } });
  }
  const ausgabe = (category, amountEur, tageVorher, extra = {}) =>
    api('POST', '/entries', { token, body: { vehicleId: golf.id, category, amountEur, occurredAt: iso(tageZurueck(tageVorher)), ...extra } });
  await ausgabe('TUV', 139, 700, { description: 'Hauptuntersuchung' });
  await ausgabe('Inspektion', 389, 330, { odometerKm: 52100, description: 'Inspektion mit Ölwechsel' });
  await ausgabe('Versicherung', 512, 360);
  await ausgabe('Steuer', 148, 110);
  await ausgabe('Reifen', 64, 75, { description: 'Winterreifen montiert' });
  await ausgabe('Parken', 9, 12);
  await api('PUT', `/vehicles/${golf.id}/budget`, { token, body: { monthlyTotal: 260 } });
  golf.km = km;
  return { email, token, golf };
}

async function bild(page, name, schema) {
  const png = path.join(ZIEL, `${name}-${schema}.png`);
  await page.screenshot({ path: png });
  execFileSync('convert', [png, '-quality', '82', '-define', 'webp:method=6', png.replace(/\.png$/, '.webp')]);
  fs.unlinkSync(png);
}

(async () => {
  fs.mkdirSync(ZIEL, { recursive: true });
  const { email, token, golf } = await demodaten();
  // --lang: Datumsfelder im deutschen Format (TT.MM.JJJJ) statt der englischen Vorgabe
  const browser = await chromium.launch({ args: ['--lang=de-DE'], env: { ...process.env, LANG: 'de_DE.UTF-8', LANGUAGE: 'de' } });
  await fahrzeugbild(browser, token, golf.id);
  for (const schema of ['hell', 'dunkel']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: schema === 'hell' ? 'light' : 'dark', locale: 'de-DE', timezoneId: 'Europe/Berlin' });
    await ctx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
    // Bilder (/api/v1/files/…) liefert im Betrieb nginx von der API aus; hier direkt von der API holen
    await ctx.route('**/api/v1/files/**', async (route) => {
      const u = new URL(route.request().url());
      route.fulfill({ response: await ctx.request.get(new URL(API).origin + u.pathname + u.search) });
    });
    const page = await ctx.newPage();
    await page.goto(BASE + 'pages/login.php');
    await page.fill('#email', email);
    await page.fill('#password', PASSWORT);
    await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
    const seiten = [
      ['start', `index.php?fahrzeug=${golf.id}`],
      ['erfassen', `pages/eintrag_hinzufuegen.php?fahrzeug_id=${golf.id}&art=tanken`],
      ['statistik', `pages/statistik.php?id=${golf.id}`],
      ['kosten', `pages/statistik.php?id=${golf.id}&teil=kosten`]
    ];
    for (const [name, url] of seiten) {
      await page.goto(BASE + url);
      await page.waitForLoadState('networkidle');
      if (name === 'erfassen') {
        // Beispiel ausfüllen: zwei Werte genügen, den Gesamtpreis rechnet das Formular
        await page.fill('#tachostand', String(golf.km + 640));
        await page.fill('#standort', 'Aral');
        // Tippen statt fill: so zeigt das Feld das deutsche Komma
        await page.locator('#menge').pressSequentially('41,2');
        await page.locator('#preis_pro_einheit').pressSequentially('1,759');
        await page.locator('#preis_pro_einheit').blur();
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await page.waitForTimeout(800); // Diagramme zeichnen
      await bild(page, name, schema);
    }
    await ctx.close();
  }
  await browser.close();
  console.log('Bilder in', ZIEL);
})().catch((e) => { console.error(e); process.exit(1); });
