// Rundgang durch die Web-App im Browser (#230, Testkatalog 1.0.0). Legt über die API Testdaten an (Besitzer mit
// Benziner, E-Auto, Plug-in-Hybrid, Autogas und einem verkauften Fahrzeug, Mitfahrer, Nur-Ansehen, Konto ohne Fahrzeug,
// Admin) und prüft dann jede Seite in mehreren Rollen, Breiten und Farbschemata:
//   - Status 200 (bzw. erwartete Weiterleitung), <title>, genau ein <main>, eine <h1> oder ein Seitentitel
//   - keine Fehler in der Konsole, kein Verstoß gegen die Content-Security-Policy
//   - kein waagerechtes Scrollen (320, 390, 430 px, Desktop)
//   - axe: keine Verstöße gegen WCAG 2 A/AA (hell und dunkel)
// Dazu einige Abläufe: Tanken erfassen, bearbeiten, löschen mit Rückfrage; Budget festlegen; Abmelden.
//
// Start: tests/e2e/rundgang.sh (startet API und PHP, legt den Admin an). Direkt: BASE=http://127.0.0.1:8100/
// API=http://127.0.0.1:3100/api/v1 ADMIN_EMAIL=… node tests/e2e/rundgang.js
// Braucht playwright und axe-core (in der CI per npm, lokal vorinstalliert).
const { chromium, devices } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.BASE || 'http://127.0.0.1:8100/';
const API = process.env.API || 'http://127.0.0.1:3100/api/v1';
const PASSWORT = 'Passwort123';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BILDER = process.env.BILDER || ''; // Ordner für Screenshots bei Fehlern (CI-Artefakt)

const befunde = [];
const geprueft = [];
const melde = (wo, was) => befunde.push(`${wo}: ${was}`);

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
const zufall = () => Math.random().toString(16).slice(2, 10);

async function konto(name, email = `${name}-${zufall()}@example.test`) {
  let r;
  try {
    r = await api('POST', '/auth/register', { body: { email, password: PASSWORT, acceptTerms: true } });
  } catch (e) {
    if (!/409/.test(e.message)) throw e;
  }
  const login = await api('POST', '/auth/login', { body: { email, password: PASSWORT } });
  return { email, token: login.token, id: r?.user?.id ?? login.user?.id };
}

const tageZurueck = (n) => new Date(Date.now() - n * 86400000).toISOString();

async function testdaten() {
  const admin = await konto('admin', process.env.ADMIN_EMAIL || undefined);
  const besitzer = admin; // Admin ist zugleich Besitzer (Profil-Gruppe „Betrieb“ sichtbar)
  const fz = async (body) => api('POST', '/vehicles', { token: besitzer.token, body });
  const benziner = await fz({ name: 'Benziner', fuelType: 'e10', brand: 'VW', model: 'Golf', year: 2019, insurancePremium: 480, insuranceDueMonth: 6, taxAmount: 140, taxDueMonth: 3 });
  const eauto = await fz({ name: 'E-Auto', fuelType: 'electric', brand: 'Hyundai', model: 'Kona', batteryCapacity: 64 });
  const phev = await fz({ name: 'Hybrid', fuelType: 'phev' });
  const gas = await fz({ name: 'Autogas', fuelType: 'lpg' });
  const verkauft = await fz({ name: 'Verkauft', fuelType: 'diesel' });
  const tanken = (v, i, extra = {}) => api('POST', '/fillups', { token: besitzer.token, body: { vehicleId: v.id, odometerKm: 10000 + i * 550, amount: 40, totalCostEur: 70, filledAt: tageZurueck(200 - i * 25), ...extra } });
  for (let i = 0; i < 8; i++) {
    await tanken(benziner, i, { station: i === 3 ? 'Aral Hauptstraße' : null, isFull: i !== 4 });
    await tanken(eauto, i, { amount: 50, totalCostEur: 20, unit: 'kwh', chargeType: i % 2 ? 'home' : 'dc', socBeforePct: 20, socAfterPct: 80 });
    await tanken(phev, i, i % 2 ? { amount: 10, totalCostEur: 4, unit: 'kwh' } : { amount: 25, totalCostEur: 45 });
    if (i < 4) await tanken(gas, i, { amount: 45, totalCostEur: 45 });
  }
  await tanken(verkauft, 0);
  await tanken(verkauft, 1);
  for (const [kat, betrag, tage] of [['Versicherung', 480, 180], ['Werkstatt', 320, 90], ['TUV', 130, 60], ['Parken', 12, 20]]) {
    await api('POST', '/entries', { token: besitzer.token, body: { vehicleId: benziner.id, category: kat, amountEur: betrag, occurredAt: tageZurueck(tage), odometerKm: kat === 'Parken' ? null : 13000 } });
  }
  await api('POST', '/trips', { token: besitzer.token, body: { vehicleId: benziner.id, startedAt: tageZurueck(10), odometerStart: 14000, odometerEnd: 14080, purpose: 'business', startPlace: 'Zuhause', endPlace: 'Büro' } });
  await api('PUT', `/vehicles/${benziner.id}/budget`, { token: besitzer.token, body: { monthlyTotal: 250, byGroup: { kraftstoff: 150 } } });
  await api('PATCH', `/vehicles/${verkauft.id}`, { token: besitzer.token, body: { status: 'sold', salePrice: 8000 } });

  const mitfahrer = await konto('mitfahrer');
  const ansehen = await konto('ansehen');
  for (const [k, v, role] of [[mitfahrer, benziner, 'editor'], [ansehen, eauto, 'viewer']]) {
    const inv = await api('POST', `/vehicles/${v.id}/invitations`, { token: besitzer.token, body: { email: k.email, role } });
    await api('POST', `/invitations/${inv.id ?? inv.invitation?.id}/accept`, { token: k.token });
  }
  const leer = await konto('leer');
  const fillups = await api('GET', `/vehicles/${benziner.id}/fillups?per_page=1&page=1`, { token: besitzer.token });
  return { admin, besitzer, mitfahrer, ansehen, leer, benziner, eauto, phev, gas, verkauft, fillupId: fillups.data[0].id };
}

async function anmelden(page, k) {
  await page.goto(BASE + 'pages/login.php');
  await page.fill('#email', k.email);
  await page.fill('#password', PASSWORT);
  await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
  if (page.url().includes('login.php')) throw new Error(`Anmeldung fehlgeschlagen: ${k.email}`);
}

async function pruefeSeite(page, wo, { axe = true, breite = true } = {}) {
  const r = { titel: await page.title() };
  if (!r.titel) melde(wo, 'kein <title>');
  const mains = await page.locator('main').count();
  if (mains !== 1 && !/bericht/.test(wo)) melde(wo, `${mains} <main> statt 1`);
  if (breite) {
    const zuBreit = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (zuBreit > 1) melde(wo, `waagerecht ${zuBreit} px zu breit`);
  }
  if (axe) {
    await page.addScriptTag({ content: AXE });
    const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] }))
      .violations.map((x) => `${x.id} (${x.nodes.length}× ${x.nodes[0]?.target?.join(' ')})`));
    for (const x of v) melde(wo, 'axe ' + x);
  }
  geprueft.push(wo);
}

function beobachte(page, wo) {
  page.on('console', (m) => {
    const t = m.text();
    // Offline antwortet der Service Worker für Bilder und Nachladen absichtlich mit 503
    if (/offline/.test(wo()) && /status of 503|ERR_INTERNET_DISCONNECTED/.test(t)) return;
    if (m.type() === 'error' && !/favicon|ERR_INTERNET_DISCONNECTED|net::ERR_ABORTED/.test(t) && !/status of 404/.test(t)) melde(wo(), 'Konsole: ' + t.slice(0, 200));
  });
  page.on('pageerror', (e) => melde(wo(), 'JS-Fehler: ' + e.message.slice(0, 200)));
}

async function rundgang(browser, d) {
  const id = d.benziner.id;
  const seitenBesitzer = [
    'index.php', `pages/eintraege.php?id=${id}`, `pages/statistik.php?id=${id}`, `pages/statistik.php?id=${id}&teil=kosten`,
    `pages/service.php?id=${id}`, `pages/fahrten.php?id=${id}`, `pages/fahrzeugdaten.php?id=${id}`, `pages/eintrag_hinzufuegen.php?fahrzeug_id=${id}`,
    `pages/statistik.php?id=${d.eauto.id}`, `pages/statistik.php?id=${d.phev.id}`, `pages/statistik.php?id=${d.gas.id}`, `pages/fahrzeugdaten.php?id=${d.verkauft.id}`,
    `pages/eintrag_bearbeiten.php?type=fillup&id=${d.fillupId}&fahrzeug_id=${id}`, `pages/fahrzeug_bearbeiten.php?id=${id}`,
    'pages/fahrzeuge.php', 'pages/fahrzeug_hinzufuegen.php', 'pages/einstellungen.php', 'pages/benachrichtigungen.php', 'pages/kategorien.php',
    'pages/passkeys.php', 'pages/mfa_einrichten.php', 'pages/passwort_aendern.php', 'pages/einladungen.php', 'pages/neuigkeiten.php',
    'pages/feedback.php', 'pages/admin.php', `pages/import.php?id=${id}`, `pages/tachostand_nachtragen.php?id=${id}`,
    `pages/bericht.php?id=${id}`, `pages/bericht_gesamtkosten.php?id=${id}`, 'pages/ratgeber.php', 'pages/ratgeber-verbrauch.php', 'pages/ueber.php'
  ];
  const abgemeldet = ['index.php', 'pages/login.php', 'pages/register.php', 'pages/passwort_vergessen.php', 'pages/datenschutz.php',
    'pages/impressum.php', 'pages/nutzungsbedingungen.php', 'pages/neuigkeiten.php', 'pages/ratgeber.php', 'pages/ratgeber-verbrauch.php',
    'pages/ratgeber-e-auto-kosten.php', 'pages/ratgeber-plug-in-hybrid.php', 'pages/ratgeber-kosten-pro-km.php', 'pages/ratgeber-vergleich.php', 'pages/ueber.php', 'pages/gibt-es-nicht.php'];

  const laeufe = [
    { name: 'Besitzer 390 hell', konto: d.besitzer, seiten: seitenBesitzer, ctx: { ...devices['iPhone 13'], colorScheme: 'light' } },
    { name: 'Besitzer 390 dunkel', konto: d.besitzer, seiten: seitenBesitzer, ctx: { ...devices['iPhone 13'], colorScheme: 'dark' } },
    // 320 px mit breiter Schrift (DejaVu Sans wie auf Linux ohne eigene Schriften): fängt Wörter, die nicht in Kacheln passen
    { name: 'Besitzer 320', konto: d.besitzer, seiten: seitenBesitzer, axe: false, breiteSchrift: true, ctx: { viewport: { width: 320, height: 640 } } },
    { name: 'Besitzer Desktop', konto: d.besitzer, seiten: seitenBesitzer, axe: false, ctx: { viewport: { width: 1280, height: 900 } } },
    { name: 'Mitfahrer 430', konto: d.mitfahrer, seiten: ['index.php', `pages/eintraege.php?id=${id}`, `pages/fahrzeugdaten.php?id=${id}`, `pages/statistik.php?id=${id}&teil=kosten`, 'pages/einladungen.php'], ctx: { viewport: { width: 430, height: 900 } } },
    { name: 'Nur ansehen 360', konto: d.ansehen, seiten: ['index.php', `pages/eintraege.php?id=${d.eauto.id}`, `pages/statistik.php?id=${d.eauto.id}`, `pages/fahrzeugdaten.php?id=${d.eauto.id}`], ctx: { viewport: { width: 360, height: 800 } } },
    { name: 'Ohne Fahrzeug 390', konto: d.leer, seiten: ['index.php', 'pages/einstellungen.php', 'pages/fahrzeuge.php'], ctx: { viewport: { width: 390, height: 844 } } },
    { name: 'Abgemeldet 390', konto: null, seiten: abgemeldet, ctx: { viewport: { width: 390, height: 844 } } },
    { name: 'Abgemeldet Desktop dunkel', konto: null, seiten: abgemeldet.slice(0, 4), axe: true, ctx: { viewport: { width: 1280, height: 900 }, colorScheme: 'dark' } }
  ];

  for (const lauf of laeufe) {
    // bypassCSP nur für axe; die CSP selbst prüft der Lauf ohne axe (Desktop) über die Konsole
    const ctx = await browser.newContext({ ...lauf.ctx, bypassCSP: lauf.axe !== false });
    await ctx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
    if (lauf.breiteSchrift) {
      await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = '* { font-family: "DejaVu Sans", Verdana, sans-serif !important; }';
        document.head.append(s);
      }));
    }
    const page = await ctx.newPage();
    let aktuell = lauf.name;
    beobachte(page, () => aktuell);
    if (lauf.konto) await anmelden(page, lauf.konto);
    for (const s of lauf.seiten) {
      aktuell = `${lauf.name} ${s}`;
      const res = await page.goto(BASE + s, { waitUntil: 'load' });
      const erwartet = s.includes('gibt-es-nicht') ? 404 : 200;
      if (!res || res.status() !== erwartet) melde(aktuell, `Status ${res?.status()} statt ${erwartet}`);
      if (!lauf.konto && page.url().includes('login.php') && !s.includes('login.php')) melde(aktuell, 'leitet ohne Anmeldung auf login.php um');
      await page.waitForTimeout(150);
      // 404 liefert unter php -S dessen eigene Seite (auf dem Server die von nginx, siehe docs/installation.md): nur der Status zählt
      if (erwartet === 404) { geprueft.push(aktuell); continue; }
      await pruefeSeite(page, aktuell, { axe: lauf.axe !== false });
      if (BILDER && befunde.some((b) => b.startsWith(aktuell))) {
        await page.screenshot({ path: path.join(BILDER, aktuell.replace(/[^a-z0-9]+/gi, '_') + '.png'), fullPage: true }).catch(() => {});
      }
    }
    await ctx.close();
  }
}

async function ablaeufe(browser, d) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
  const page = await ctx.newPage();
  let wo = 'Ablauf';
  beobachte(page, () => wo);
  await anmelden(page, d.besitzer);

  // Ausgabe erfassen, Rückfrage beim Löschen abbrechen, dann löschen
  wo = 'Ablauf Ausgabe erfassen und löschen';
  const vorher = (await api('GET', `/vehicles/${d.benziner.id}/entries?per_page=100&page=1`, { token: d.besitzer.token })).pagination.total;
  await api('POST', '/entries', { token: d.besitzer.token, body: { vehicleId: d.benziner.id, category: 'Sonstiges', amountEur: 9.99, description: 'Rundgang' } });
  const neu = (await api('GET', `/vehicles/${d.benziner.id}/entries?per_page=100&page=1`, { token: d.besitzer.token })).data.find((e) => e.description === 'Rundgang');
  await page.goto(BASE + `pages/eintrag_bearbeiten.php?type=entry&id=${neu.id}&fahrzeug_id=${d.benziner.id}`);
  let frage = null;
  page.once('dialog', async (dlg) => { frage = dlg.message(); await dlg.dismiss(); });
  await page.locator('form[data-confirm] button[type=submit]').first().click();
  await page.waitForTimeout(300);
  if (!frage) melde(wo, 'keine Rückfrage vor dem Löschen');
  page.once('dialog', (dlg) => dlg.accept());
  await Promise.all([page.waitForNavigation(), page.locator('form[data-confirm] button[type=submit]').first().click()]);
  const nachher = (await api('GET', `/vehicles/${d.benziner.id}/entries?per_page=100&page=1`, { token: d.besitzer.token })).pagination.total;
  if (nachher !== vorher) melde(wo, `Eintrag nicht gelöscht (${vorher} → ${nachher})`);
  geprueft.push(wo);

  // Budget ändern über das Formular
  wo = 'Ablauf Budget ändern';
  await page.goto(BASE + `pages/statistik.php?id=${d.benziner.id}&teil=kosten`);
  await page.click('[data-bs-target="#budgetFormular"]');
  await page.waitForTimeout(400);
  await page.fill('#budgetGesamt', '300');
  await Promise.all([page.waitForNavigation(), page.click('#budgetFormular button[type=submit]:not([name])')]);
  const b = await api('GET', `/vehicles/${d.benziner.id}/budget`, { token: d.besitzer.token });
  if (b.budget?.monthlyTotal !== 300) melde(wo, `Budget ${b.budget?.monthlyTotal} statt 300`);
  geprueft.push(wo);

  // Abmelden: danach keine Daten, auch nicht über „Zurück“
  wo = 'Ablauf Abmelden';
  await page.goto(BASE + `pages/eintraege.php?id=${d.benziner.id}`);
  await page.goto(BASE + 'pages/logout.php');
  await page.goBack().catch(() => {});
  await page.reload();
  if ((await page.content()).includes('Aral Hauptstraße')) melde(wo, 'nach dem Abmelden noch Einträge sichtbar');
  geprueft.push(wo);
  await ctx.close();
}

// Weitere Abläufe aus dem Testkatalog (#230)
async function ablaeufe2(browser, d) {
  const neu = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...opts });
    if (!opts.mitCookieHinweis) await ctx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
    const page = await ctx.newPage();
    return { ctx, page };
  };
  const pruefe = (wo, ok, was) => { if (!ok) melde(wo, was); geprueft.push(wo); };
  let { ctx, page } = await neu();
  let wo = 'Ablauf';
  beobachte(page, () => wo);
  await anmelden(page, d.besitzer);

  // Fahrzeugwahl gilt für die Sitzung (design.md 7.2), nach dem Abmelden wieder das Standardfahrzeug
  wo = 'Ablauf Fahrzeugwahl';
  await page.goto(BASE + `index.php?fahrzeug=${d.eauto.id}`);
  await page.goto(BASE + 'index.php');
  const startNach = await page.locator('h1').first().textContent();
  pruefe(wo, /E-Auto/.test(startNach || ''), `Start zeigt „${startNach}“ statt E-Auto`);
  await page.goto(BASE + 'pages/logout.php');
  await anmelden(page, d.besitzer);
  await page.goto(BASE + 'index.php');
  const startNeu = await page.locator('h1').first().textContent();
  // Standardfahrzeug = erstes aktives Fahrzeug der Reihenfolge (Liste der API)
  const standard = (await api('GET', '/vehicles?status=active&per_page=1&page=1', { token: d.besitzer.token })).data[0].name;
  pruefe(wo + ' nach Abmelden', (startNeu || '').includes(standard) && standard !== 'E-Auto', `nach neuer Anmeldung „${startNeu}“ statt Standardfahrzeug „${standard}“`);

  // Alte Links mit Reiter leiten weiter
  wo = 'Ablauf alte Links';
  await page.goto(BASE + `pages/fahrzeug_detail.php?id=${d.benziner.id}#einstellungen`);
  await page.waitForURL(/fahrzeugdaten\.php/, { timeout: 5000 }).catch(() => {});
  pruefe(wo, /fahrzeugdaten\.php/.test(page.url()), `landet auf ${page.url()}`);

  // Warnung zum Tachostand: kommt aus der API (odometer-check) schon im Formular; Abbrechen speichert nichts
  wo = 'Ablauf Warnung Tachostand';
  const vorWarnung = (await api('GET', `/vehicles/${d.benziner.id}/fillups?per_page=1&page=1`, { token: d.besitzer.token })).pagination.total;
  await page.goto(BASE + `pages/eintrag_hinzufuegen.php?fahrzeug_id=${d.benziner.id}`);
  await page.fill('#tachostand', '5000');
  await page.locator('#tachostand').press('Tab');
  const warnung = await page.waitForFunction(() => {
    const h = [...document.querySelectorAll('#tachostand ~ .form-text.text-warning-emphasis')].find((e) => e.textContent.trim());
    return h ? h.textContent : null;
  }, null, { timeout: 5000 }).then((h) => h.jsonValue()).catch(() => '');
  pruefe(wo, /Niedriger als der Tachostand/.test(warnung || ''), `Warnung „${warnung}“`);
  await page.fill('#menge', '30');
  await page.fill('#kosten', '50');
  let gefragt = '';
  page.once('dialog', (dlg) => { gefragt = dlg.message(); dlg.dismiss(); });
  await page.click('#btnSpeichern');
  await page.waitForTimeout(1500);
  const nachWarnung = (await api('GET', `/vehicles/${d.benziner.id}/fillups?per_page=1&page=1`, { token: d.besitzer.token })).pagination.total;
  pruefe(wo + ' Rückfrage', /unplausibel/.test(gefragt) && nachWarnung === vorWarnung, `Rückfrage „${gefragt}“, ${nachWarnung - vorWarnung} gespeichert`);

  // Tanken über das Formular erfassen
  wo = 'Ablauf Tanken erfassen';
  const vorher = (await api('GET', `/vehicles/${d.benziner.id}/fillups?per_page=1&page=1`, { token: d.besitzer.token })).pagination.total;
  await page.goto(BASE + `pages/eintrag_hinzufuegen.php?fahrzeug_id=${d.benziner.id}`);
  await page.fill('#tachostand', '15200');
  await page.fill('#menge', '41.5');
  await page.fill('#kosten', '72.10');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  const nachher = (await api('GET', `/vehicles/${d.benziner.id}/fillups?per_page=1&page=1`, { token: d.besitzer.token }));
  pruefe(wo, nachher.pagination.total === vorher + 1 && Number(nachher.data[0].amount) === 41.5, `Tankfüllung nicht gespeichert (${vorher} → ${nachher.pagination.total})`);

  // CSRF: Formular ohne Token wird abgelehnt
  wo = 'Ablauf CSRF';
  const csrf = await page.request.post(BASE + 'pages/eintrag_speichern.php', { form: { fahrzeug_id: d.benziner.id, eintragstyp: 'Tankfuellung', menge: '1', kosten: '1', tachostand: '15300' } });
  pruefe(wo, csrf.status() === 403, `ohne Token Status ${csrf.status()} statt 403`);

  // Druck im Bericht
  wo = 'Ablauf Bericht drucken';
  await page.goto(BASE + `pages/bericht.php?id=${d.benziner.id}`);
  await page.evaluate(() => { window.__gedruckt = false; window.print = () => { window.__gedruckt = true; }; });
  await page.click('[data-print]');
  pruefe(wo, await page.evaluate(() => window.__gedruckt), 'Drucken nicht ausgelöst');

  // Leere Zustände: neues Fahrzeug ohne Einträge
  wo = 'Ablauf leere Zustände';
  const leer = await api('POST', '/vehicles', { token: d.besitzer.token, body: { name: 'Neu ohne Einträge', fuelType: 'diesel' } });
  await page.goto(BASE + `pages/eintraege.php?id=${leer.id}`);
  pruefe(wo + ' Einträge', await page.locator('.leer-zustand').count() > 0, 'kein leerer Zustand in Einträge');
  await page.goto(BASE + `pages/statistik.php?id=${leer.id}`);
  pruefe(wo + ' Statistik', await page.locator('.leer-zustand').count() > 0, 'kein leerer Zustand in Statistik');
  await api('DELETE', `/vehicles/${leer.id}`, { token: d.besitzer.token });

  // Darstellung umschalten
  wo = 'Ablauf Darstellung';
  // Am PC steht der Umschalter in der Kopfleiste, mobil im Profil-Menü
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(BASE + 'pages/einstellungen.php');
  const vorTheme = await page.evaluate(() => document.documentElement.getAttribute('data-bs-theme'));
  await page.locator('.theme-umschalter:visible').first().click();
  const nachTheme = await page.evaluate(() => document.documentElement.getAttribute('data-bs-theme'));
  await page.reload();
  const gemerkt = await page.evaluate(() => document.documentElement.getAttribute('data-bs-theme'));
  pruefe(wo, vorTheme !== nachTheme && gemerkt === nachTheme, `Darstellung vorher „${vorTheme}“, nachher „${nachTheme}“, nach Neuladen „${gemerkt}“`);
  await page.setViewportSize({ width: 390, height: 844 });

  // Feedback senden, Admin sieht es
  wo = 'Ablauf Feedback';
  const text = 'Rundgang-Feedback ' + zufall();
  await page.goto(BASE + 'pages/feedback.php');
  await page.fill('#nachricht', text);
  await Promise.all([page.waitForNavigation(), page.click('button[type=submit]:has-text("Feedback senden")')]);
  await page.goto(BASE + 'pages/admin.php');
  pruefe(wo, (await page.content()).includes(text), 'Feedback nicht im Admin-Bereich');

  // Flotte: ab zwei aktiven Fahrzeugen im Flotten-Tarif Karten auf Start
  wo = 'Ablauf Flotte';
  await api('PUT', `/auth/users/${d.besitzer.id}/plan`, { token: d.besitzer.token, body: { plan: 'fleet' } });
  await page.goto(BASE + 'index.php');
  const karten = await page.locator('.fahrzeug-karte').count();
  pruefe(wo + ' Karten', karten >= 2, `${karten} Fahrzeugkarten`);
  // Die Karte ist über einen Link mit stretched-link anklickbar (das <a> selbst ist leer): dessen Ziel öffnen
  await page.goto(new URL(await page.locator('.fahrzeug-karte .karten-link').first().getAttribute('href'), page.url()).href);
  pruefe(wo + ' Übersicht', await page.locator('a:has-text("Alle Fahrzeuge")').count() > 0, 'kein „Alle Fahrzeuge“ in der Übersicht');
  await api('PUT', `/auth/users/${d.besitzer.id}/plan`, { token: d.besitzer.token, body: { plan: 'plus' } });

  // Abgelaufene Sitzung führt zur Anmeldung
  wo = 'Ablauf abgelaufene Sitzung';
  await ctx.clearCookies();
  await page.goto(BASE + `pages/eintraege.php?id=${d.benziner.id}`);
  pruefe(wo, page.url().includes('login.php'), `landet auf ${page.url()}`);
  await ctx.close();

  // Rechte je Rolle: Nur-Ansehen erfasst nichts, Mitfahrer löscht kein Fahrzeug
  ({ ctx, page } = await neu());
  beobachte(page, () => wo);
  wo = 'Ablauf Rechte Nur-Ansehen';
  await anmelden(page, d.ansehen);
  await page.goto(BASE + `pages/eintrag_hinzufuegen.php?fahrzeug_id=${d.eauto.id}`);
  const formular = await page.locator('#btnSpeichern').count();
  const zielAuto = await page.locator('select[name=fahrzeug_id] option, input[name=fahrzeug_id]').evaluateAll((els) => els.map((e) => e.value));
  pruefe(wo + ' Erfassen', formular === 0 || !zielAuto.includes(d.eauto.id), 'Nur-Ansehen kann für das Fahrzeug erfassen');
  await page.goto(BASE + `pages/import.php?id=${d.eauto.id}`);
  pruefe(wo + ' Import', await page.locator('input[type=file]').count() === 0, 'Nur-Ansehen sieht das Import-Formular');
  await page.goto(BASE + `pages/fahrzeugdaten.php?id=${d.eauto.id}`);
  pruefe(wo + ' Fahrzeugdaten', !(await page.content()).includes('Fahrzeug löschen'), 'Nur-Ansehen sieht „Fahrzeug löschen“');
  await page.goto(BASE + 'pages/logout.php');
  wo = 'Ablauf Rechte Mitfahrer';
  await anmelden(page, d.mitfahrer);
  await page.goto(BASE + `pages/fahrzeugdaten.php?id=${d.benziner.id}`);
  pruefe(wo, !(await page.content()).includes('Fahrzeug löschen'), 'Mitfahrer sieht „Fahrzeug löschen“');
  await ctx.close();

  // Cookie-Hinweis: erscheint beim ersten Besuch, „Verstanden“ blendet ihn dauerhaft aus
  ({ ctx, page } = await neu({ mitCookieHinweis: true }));
  beobachte(page, () => wo);
  wo = 'Ablauf Cookie-Hinweis';
  await page.goto(BASE);
  const sichtbar = await page.locator('#cookieHinweis').isVisible();
  await page.click('#cookieHinweisOk');
  await page.reload();
  pruefe(wo, sichtbar && !(await page.locator('#cookieHinweis').isVisible()), `sichtbar ${sichtbar}, danach noch sichtbar`);
  await ctx.close();
}

// Formulare, Import, Export, Filter und offline (#230)
async function ablaeufe3(browser, d) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
  const page = await ctx.newPage();
  let wo = 'Ablauf';
  beobachte(page, () => wo);
  const pruefe = (w, ok, was) => { if (!ok) melde(w, was); geprueft.push(w); };
  const t = d.besitzer.token;
  await anmelden(page, d.besitzer);

  // Fahrzeug mit dem Assistenten anlegen
  wo = 'Ablauf Fahrzeug anlegen';
  const name = 'Assistent ' + zufall();
  await page.goto(BASE + 'pages/fahrzeug_hinzufuegen.php');
  await page.fill('#name', name);
  await page.click('#btnWeiter'); // Schritt 2: Technik
  await page.selectOption('#fuelType', 'diesel');
  await page.click('#btnWeiter'); // Schritt 3: Kauf und Termine
  await page.click('#btnWeiter'); // Schritt 4: Bild
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  const fz = (await api('GET', '/vehicles?per_page=100&page=1', { token: t })).data.find((v) => v.name === name);
  pruefe(wo, fz && fz.fuel_type === 'diesel', `Fahrzeug „${name}“ nicht angelegt`);
  if (!fz) { await ctx.close(); return; }

  // Bearbeiten
  wo = 'Ablauf Fahrzeug bearbeiten';
  await page.goto(BASE + `pages/fahrzeug_bearbeiten.php?id=${fz.id}`);
  await page.fill('#brand', 'Testmarke');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  pruefe(wo, (await api('GET', `/vehicles/${fz.id}`, { token: t })).brand === 'Testmarke', 'Marke nicht gespeichert');

  // Konflikt (#266): Formular offen, dazwischen ändert ein anderes Gerät; Speichern überschreibt das nicht
  wo = 'Ablauf Konflikt zwei Geräte';
  await page.goto(BASE + `pages/fahrzeug_bearbeiten.php?id=${fz.id}`);
  await api('PATCH', `/vehicles/${fz.id}`, { token: t, body: { brand: 'Anderes Gerät' } });
  await page.fill('#brand', 'Veraltet');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  const nachKonflikt = (await api('GET', `/vehicles/${fz.id}`, { token: t })).brand;
  pruefe(wo, nachKonflikt === 'Anderes Gerät', `Marke ist „${nachKonflikt}“, die Änderung des anderen Geräts wurde überschrieben`);
  pruefe(wo + ' Hinweis', /inzwischen an anderer Stelle geändert/.test(await page.content()), 'kein Hinweis auf den Konflikt');
  pruefe(wo + ' eigene Eingabe', (await page.inputValue('#brand', { timeout: 3000 }).catch(() => '')) === 'Veraltet', 'die eigene Eingabe steht nach dem Konflikt nicht mehr im Formular');
  if (!page.url().includes('fahrzeug_bearbeiten')) await page.goto(BASE + `pages/fahrzeug_bearbeiten.php?id=${fz.id}`);
  // Speichern übernimmt die eigene Eingabe bewusst (neuer Stand im Formular)
  await page.fill('#brand', 'Testmarke');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  pruefe(wo + ' danach', (await api('GET', `/vehicles/${fz.id}`, { token: t })).brand === 'Testmarke', 'Speichern nach dem Konflikt klappt nicht');

  const anzahl = async (pfad) => (await api('GET', `/vehicles/${fz.id}/${pfad}?per_page=1&page=1`, { token: t })).pagination.total;

  // Ausgabe, Fahrt, Kilometerstand über das Formular
  wo = 'Ablauf Ausgabe erfassen';
  let vorher = await anzahl('entries');
  await page.goto(BASE + `pages/eintrag_hinzufuegen.php?fahrzeug_id=${fz.id}&art=ausgabe`);
  await page.selectOption('#kategorie', 'Werkstatt');
  await page.fill('#kosten_other', '99.90');
  await page.fill('#beschreibung', 'Ölwechsel im Rundgang');
  // Langsames Netz: Ein zweites Absenden, während die Seite noch lädt, blockt js/aktionen.js (sonst doppelter Eintrag).
  // Geprüft mit zwei Absende-Ereignissen ohne Navigation; Chromium selbst schickt bei Doppelklick nicht immer zweimal.
  const geschuetzt = await page.evaluate(() => {
    const f = document.getElementById('eintragFormular');
    const erstes = new Event('submit', { bubbles: true, cancelable: true });
    const zweites = new Event('submit', { bubbles: true, cancelable: true });
    f.dispatchEvent(erstes); f.dispatchEvent(zweites);
    delete f.dataset.gesendet;
    return !erstes.defaultPrevented && zweites.defaultPrevented;
  });
  pruefe(wo + ' nicht doppelt absenden', geschuetzt, 'zweites Absenden wird nicht verhindert');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  pruefe(wo, (await anzahl('entries')) === vorher + 1, 'Ausgabe nicht gespeichert');

  wo = 'Ablauf Fahrt erfassen';
  vorher = await anzahl('trips');
  await page.goto(BASE + `pages/eintrag_hinzufuegen.php?fahrzeug_id=${fz.id}&art=fahrt`);
  await page.fill('#tachostand', '1025');
  await page.fill('#startort', 'Zuhause');
  await page.fill('#zielort', 'Werkstatt');
  await page.fill('#gefahrene_km', '25');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  pruefe(wo, (await anzahl('trips')) === vorher + 1, 'Fahrt nicht gespeichert');

  wo = 'Ablauf Kilometerstand erfassen';
  vorher = await anzahl('entries');
  await page.goto(BASE + `pages/eintrag_hinzufuegen.php?fahrzeug_id=${fz.id}&art=km`);
  await page.fill('#tachostand', '1100');
  await Promise.all([page.waitForNavigation(), page.click('#btnSpeichern')]);
  pruefe(wo, (await anzahl('entries')) === vorher + 1, 'Kilometerstand nicht gespeichert');

  // Import im Browser: Datei, Zuordnung mit Vorschau, importieren
  wo = 'Ablauf CSV-Import';
  vorher = await anzahl('fillups');
  const csv = '\ufeffDatum;Kategorie;Tachostand (km);Menge (l);Kosten (EUR);Vollgetankt;Ort/Anbieter;Beschreibung\r\n'
    + '01.10.2026;Tankfüllung;2000;45,00;76,50;ja;Aral;\r\n02.11.2026;Tankfüllung;2650;42,00;71,40;ja;Shell;\r\n';
  await page.goto(BASE + `pages/import.php?id=${fz.id}`);
  await page.setInputFiles('#csv', { name: 'rundgang.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await Promise.all([page.waitForNavigation(), page.click('form[enctype] button[type=submit]')]);
  const vorschau = await page.locator('button[value=importieren]').count();
  pruefe(wo + ' Vorschau', vorschau === 1, 'keine Vorschau mit „Importieren“');
  if (vorschau) {
    await Promise.all([page.waitForNavigation(), page.click('button[value=importieren]')]);
    pruefe(wo, (await anzahl('fillups')) === vorher + 2, `nach dem Import ${await anzahl('fillups')} statt ${vorher + 2} Tankfüllungen`);
  }

  // Export: CSV mit Kopfzeile und den importierten Zeilen
  wo = 'Ablauf CSV-Export';
  const exp = await page.request.get(BASE + `pages/export.php?id=${fz.id}`);
  const text = await exp.text();
  pruefe(wo, exp.status() === 200 && /csv/.test(exp.headers()['content-type'] || '') && text.includes('Datum') && text.includes('Aral'), `Status ${exp.status()}, ${exp.headers()['content-type']}`);

  // Filter nach Art in Einträge
  wo = 'Ablauf Filter Einträge';
  await page.goto(BASE + `pages/eintraege.php?id=${fz.id}`);
  const chips = page.locator('#artFilter .chip[data-art]:not([data-art=""])');
  if (await chips.count()) {
    const art = await chips.first().getAttribute('data-art');
    await chips.first().click();
    await page.waitForTimeout(800);
    const arten = await page.locator('#eintragListe .eintrag-zeile').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.dataset.art));
    pruefe(wo, arten.length > 0 && arten.every((a) => a === art), `Filter „${art}“ zeigt ${JSON.stringify(arten)}`);
  } else pruefe(wo, false, 'keine Filter-Chips');

  // Offline: gemerkte Seite mit Hinweis, andere Seite „Keine Verbindung“
  wo = 'Ablauf offline';
  await page.goto(BASE + `pages/eintraege.php?id=${fz.id}`);
  await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForTimeout(500);
  await ctx.setOffline(true);
  await page.reload().catch(() => {});
  const stand = await page.evaluate(() => document.documentElement.getAttribute('data-offline-stand')).catch(() => null);
  pruefe(wo + ' gemerkte Seite', !!stand, 'Einträge offline nicht aus dem Speicher');
  await page.goto(BASE + 'pages/kategorien.php').catch(() => {});
  pruefe(wo + ' andere Seite', /Keine Verbindung/.test(await page.content()), 'keine Offline-Seite');
  await ctx.setOffline(false);

  await api('DELETE', `/vehicles/${fz.id}`, { token: t });
  await ctx.close();
}

// Letzte automatisierbare Punkte des Katalogs (#230)
async function ablaeufe4(browser, d) {
  const pruefe = (w, ok, was) => { if (!ok) melde(w, was); geprueft.push(w); };
  const neu = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
    return { ctx, page: await ctx.newPage() };
  };
  let wo = 'Ablauf';
  let { ctx, page } = await neu();
  beobachte(page, () => wo);
  await anmelden(page, d.besitzer);

  // Start: höchstens drei Termine, „Alle anzeigen“ führt zu Service
  wo = 'Ablauf Start Termine';
  await page.goto(BASE + `index.php?fahrzeug=${d.benziner.id}`);
  const termine = await page.locator('section[aria-labelledby="startTermine"] .termin-zeile').count();
  const alle = await page.locator('section[aria-labelledby="startTermine"] a:has-text("Alle anzeigen")').getAttribute('href');
  pruefe(wo, termine >= 1 && termine <= 3 && /service\.php/.test(alle || ''), `${termine} Termine, „Alle anzeigen“ → ${alle}`);

  // Profil-Menü: Gruppe „Betrieb“ nur für Admins
  wo = 'Ablauf Profil-Menü Admin';
  pruefe(wo, (await page.content()).includes('Benutzerverwaltung und Feedback'), 'Admin sieht „Betrieb“ nicht');

  // Bearbeiten: Tank- und Ladevorgänge nur 14 Tage
  wo = 'Ablauf Bearbeiten nach 14 Tagen';
  const alt = (await api('GET', `/vehicles/${d.benziner.id}/fillups?per_page=100&page=1`, { token: d.besitzer.token })).data
    .find((f) => new Date(f.filled_at) < new Date(Date.now() - 20 * 86400000));
  await page.goto(BASE + `pages/eintrag_bearbeiten.php?type=fillup&id=${alt.id}&fahrzeug_id=${d.benziner.id}`);
  const gesperrt = await page.locator('fieldset[disabled]').count();
  pruefe(wo, gesperrt > 0 && (await page.content()).includes('älter als 14 Tage'), 'alter Eintrag lässt sich bearbeiten');

  // Den Tachostand darf man auch nach 14 Tagen korrigieren (wie in der API und der Android-App)
  wo = 'Ablauf Tachostand korrigieren nach 14 Tagen';
  const korrigieren = page.locator('a:has-text("Tachostand korrigieren"), a:has-text("Tachostand nachtragen")');
  pruefe(wo + ' Link', await korrigieren.count() === 1, 'kein Link zum Korrigieren des Tachostands');
  if (await korrigieren.count()) {
    await Promise.all([page.waitForNavigation(), korrigieren.first().click()]);
    const neu = Number(alt.odometer_km) + 1;
    await page.fill('#tachostand', String(neu));
    await Promise.all([page.waitForNavigation(), page.click('form button[type=submit]')]);
    const nachher = (await api('GET', `/fillups/${alt.id}`, { token: d.besitzer.token })).odometer_km;
    pruefe(wo, Number(nachher) === neu, `Tachostand ${nachher} statt ${neu}`);
    await api('PATCH', `/fillups/${alt.id}`, { token: d.besitzer.token, body: { odometerKm: Number(alt.odometer_km) } });
  }

  // „Nur geschätzt“ beim Bearbeiten (wie in der Android-App)
  wo = 'Ablauf Nur geschätzt';
  const frisch = (await api('GET', `/vehicles/${d.benziner.id}/fillups?per_page=100&page=1`, { token: d.besitzer.token })).data
    .find((f) => new Date(f.filled_at) > new Date(Date.now() - 10 * 86400000) && f.odometer_km !== null);
  if (frisch) {
    await page.goto(BASE + `pages/eintrag_bearbeiten.php?type=fillup&id=${frisch.id}&fahrzeug_id=${d.benziner.id}`);
    await page.check('#tachostand_geschaetzt');
    await Promise.all([page.waitForNavigation(), page.click('form#eintragFormular button[type=submit]')]);
    const g = await api('GET', `/fillups/${frisch.id}`, { token: d.besitzer.token });
    pruefe(wo, g.odometer_estimated === true, 'Markierung „geschätzt“ nicht gespeichert');
    await api('PATCH', `/fillups/${frisch.id}`, { token: d.besitzer.token, body: { odometerEstimated: false } });
  } else pruefe(wo, false, 'keine Tankfüllung der letzten 10 Tage mit Tachostand');

  // Kosten: Kategorie öffnet die passenden Einträge
  wo = 'Ablauf Kategorie zu Einträgen';
  await page.goto(BASE + `pages/statistik.php?id=${d.benziner.id}&teil=kosten`);
  const werkstatt = page.locator('a[title="Einträge dieser Kategorie anzeigen"]:has-text("Werkstatt")').first();
  if (await werkstatt.count()) {
    await Promise.all([page.waitForNavigation(), werkstatt.click()]);
    const texte = await page.locator('#eintragListe .eintrag-zeile').allTextContents();
    pruefe(wo, texte.length > 0 && texte.every((x) => /Werkstatt/.test(x)), `${texte.length} Zeilen: ${texte.slice(0, 2).join(' | ')}`);
  } else pruefe(wo, false, 'kein Link bei der Kategorie Werkstatt');

  // Hinweis „Tachostand fehlt“ führt zur gefilterten Liste (#187)
  wo = 'Ablauf Filter ohne Tachostand';
  const ohne = await api('POST', '/fillups', { token: d.besitzer.token, body: { vehicleId: d.benziner.id, odometerKm: null, amount: 30, totalCostEur: 52, filledAt: tageZurueck(1) } });
  await page.goto(BASE + `index.php?fahrzeug=${d.benziner.id}`);
  const hinweisKm = page.locator('a.badge:has-text("Tachostand fehlt"), a.badge:has-text("Tachostände fehlen")');
  pruefe(wo + ' Hinweis', await hinweisKm.count() === 1, 'kein Hinweis „Tachostand fehlt“ auf Start');
  if (await hinweisKm.count()) {
    await Promise.all([page.waitForNavigation(), hinweisKm.first().click()]);
    const zeilen = await page.locator('#eintragListe .eintrag-zeile').count();
    const knopf = page.locator('#artFilter [data-ohne-km]');
    pruefe(wo, zeilen === 1 && (await knopf.getAttribute('aria-pressed')) === 'true', `${zeilen} Zeilen, Filter ${await knopf.getAttribute('aria-pressed').catch(() => 'fehlt')}`);
    // Filter ausschalten zeigt wieder alle
    await knopf.click();
    await page.waitForTimeout(800);
    pruefe(wo + ' aus', (await page.locator('#eintragListe .eintrag-zeile').count()) > 1, 'nach dem Ausschalten nicht wieder alle Einträge');
  }
  await api('DELETE', `/fillups/${ohne.id}`, { token: d.besitzer.token });
  await ctx.close();

  // Mitfahrer: kein „Betrieb“; Einladungs-Hinweis für ein eingeladenes Konto
  ({ ctx, page } = await neu());
  beobachte(page, () => wo);
  wo = 'Ablauf Profil-Menü ohne Admin';
  await anmelden(page, d.mitfahrer);
  pruefe(wo, !(await page.content()).includes('Benutzerverwaltung und Feedback'), 'Mitfahrer sieht „Betrieb“');
  await ctx.close();

  ({ ctx, page } = await neu());
  beobachte(page, () => wo);
  wo = 'Ablauf Einladungs-Hinweis';
  await api('POST', `/vehicles/${d.gas.id}/invitations`, { token: d.besitzer.token, body: { email: d.leer.email, role: 'viewer' } });
  await anmelden(page, d.leer);
  await page.goto(BASE + 'index.php');
  const hinweis = page.locator('.alert:has-text("Fahrzeug mit dir teilen")');
  pruefe(wo, await hinweis.count() === 1, 'kein Hinweis auf die offene Einladung');
  if (await hinweis.count()) {
    await Promise.all([page.waitForNavigation(), hinweis.locator('a').first().click()]);
    pruefe(wo + ' Seite', /einladungen\.php/.test(page.url()), `Hinweis führt zu ${page.url()}`);
  }
  await ctx.close();
}

// Android-App (Beta): Hinweis nur auf Android, wegklickbar, nie mit dem Cookie-Hinweis; Installationsseite nur für Android
async function android(browser, d) {
  const pruefe = (w, ok, was) => { if (!ok) melde(w, was); geprueft.push(w); };
  const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  let wo = 'Android';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA });
  const page = await ctx.newPage();
  beobachte(page, () => wo);

  wo = 'Android Hinweis mit offenem Cookie-Hinweis';
  await page.goto(BASE + 'index.php');
  pruefe(wo, !(await page.locator('#androidHinweis').isVisible()), 'Hinweis steht neben dem Cookie-Hinweis');
  await page.locator('#cookieHinweisOk').click();

  wo = 'Android Hinweis';
  await page.goto(BASE + 'index.php');
  pruefe(wo, await page.locator('#androidHinweis').isVisible(), 'Hinweis fehlt auf Android');
  // Hier mit Content-Security-Policy (Nonce des Hinweis-Skripts); axe läuft unten in einem eigenen Kontext
  await pruefeSeite(page, wo, { axe: false });
  await page.locator('#androidHinweis a:has-text("Installieren")').click();
  await page.waitForLoadState('load');

  wo = 'Android Installationsseite';
  pruefe(wo, /pages\/android\.php$/.test(page.url()), `Installieren führt zu ${page.url()}`);
  const robots = await page.locator('meta[name="robots"]').getAttribute('content');
  pruefe(wo + ' noindex', /noindex/.test(robots || ''), `robots: ${robots}`);
  const href = await page.locator('a:has-text("App herunterladen")').getAttribute('href');
  pruefe(wo + ' Download', /releases\/download\/v\d+\.\d+\.\d+\/biazu-\d+\.\d+\.\d+\.apk$/.test(href || ''), `Download-Link ${href}`);
  pruefe(wo + ' ohne Hinweis', !(await page.locator('#androidHinweis').count()), 'Hinweis steht auf der Installationsseite');
  await pruefeSeite(page, wo, { axe: false });

  wo = 'Android Hinweis schließen';
  await page.goto(BASE + 'index.php');
  await page.locator('#androidHinweisZu').click();
  await page.reload();
  pruefe(wo, !(await page.locator('#androidHinweis').isVisible()), 'Hinweis kommt nach dem Schließen wieder');

  wo = 'Android angemeldet';
  await page.evaluate(() => localStorage.removeItem('biazu-android-hinweis'));
  await anmelden(page, d.besitzer);
  pruefe(wo, await page.locator('#androidHinweis').isVisible(), 'Hinweis fehlt nach der Anmeldung');
  await ctx.close();

  // Barrierefreiheit (axe braucht bypassCSP)
  const axeCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: UA, bypassCSP: true });
  await axeCtx.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
  const axePage = await axeCtx.newPage();
  for (const pfad of ['index.php', 'pages/android.php']) {
    wo = 'Android axe ' + pfad;
    await axePage.goto(BASE + pfad);
    await pruefeSeite(axePage, wo);
  }
  await axeCtx.close();

  // Andere Geräte: kein Hinweis, die Installationsseite leitet auf den Start
  for (const [name, ua] of [['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'], ['Computer', undefined]]) {
    wo = `Android-Seite auf ${name}`;
    const c = await browser.newContext({ userAgent: ua });
    await c.addInitScript(() => { try { localStorage.setItem('biazu-cookie-hinweis', '1'); } catch (e) {} });
    const p = await c.newPage();
    await p.goto(BASE + 'pages/android.php');
    pruefe(wo, !/android\.php/.test(p.url()) && !(await p.locator('#androidHinweis').count()), `bleibt auf ${p.url()} bzw. zeigt den Hinweis`);
    await c.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    const d = await testdaten();
    // NUR=ablaeufe3 (kommagetrennt) führt nur einzelne Teile aus, zum schnellen Prüfen beim Entwickeln
    const nur = (process.env.NUR || '').split(',').filter(Boolean);
    for (const [n, f] of Object.entries({ rundgang, ablaeufe, ablaeufe2, ablaeufe3, ablaeufe4, android })) {
      if (!nur.length || nur.includes(n)) await f(browser, d);
    }
  } catch (e) {
    melde('Rundgang', 'abgebrochen: ' + (e.stack || e.message).slice(0, 500));
  } finally {
    await browser.close();
  }
  console.log(`Geprüft: ${geprueft.length} Seiten bzw. Abläufe`);
  if (befunde.length) {
    console.log(`\n${befunde.length} Befunde:\n` + befunde.map((b) => '  - ' + b).join('\n'));
    process.exit(1);
  }
  console.log('Keine Befunde.');
})();
