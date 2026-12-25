// Budget und Kostenprognose je Fahrzeug (#80).
//
// Budget: Betrag je Monat, gesamt und optional je Kostengruppe (Tanken & Laden, Fixkosten, Werkstatt & Wartung,
// Parken & Maut, Sonstiges). Das Jahresbudget ist das Zwölffache.
//
// Prognose für das laufende Kalenderjahr (Europe/Berlin) = bisherige Kosten + erwartete Kosten bis zum 31.12.:
// - Energie: je verbleibendem Monat die Kosten desselben Monats im Vorjahr (saisonal, z. B. Winter beim E-Auto);
//   fehlt der Vorjahresmonat, der Ø der letzten sechs Monate mit Daten. Im laufenden Monat nur, was über das schon
//   Getankte hinaus noch zu erwarten ist.
// - Termine bis Jahresende aus /reminders: Versicherung und Steuer mit dem Betrag aus den Fahrzeugdaten (#45), sonst
//   dem letzten Eintrag; TÜV und Wartung mit dem letzten Betrag; Bauteile mit dem Ø ihrer bisherigen Kosten. Ohne
//   bekannten Betrag steht der Termin in der Liste, zählt aber nicht mit.
// - Parken & Maut und Sonstiges: Ø je Monat der letzten zwölf Monate, anteilig für den Rest des Jahres.
// - Werkstatt und Reparaturen ohne Termin lassen sich nicht vorhersagen und zählen nicht mit.
const { GROUPS } = require('./categories');
const { loadRows, round2, TZ } = require('./costs');
const { getVehicleReminders } = require('./reminders');
const { loadChanges } = require('./parts');

const GROUP_KEYS = GROUPS.map((g) => g.key);
const MAX_BETRAG = 100000;

const datumBerlin = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const heuteBerlin = (now) => datumBerlin.format(now); // 'JJJJ-MM-TT'
const tageImMonat = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Eingaben für PUT prüfen: { monthlyTotal, byGroup } */
function parseBudget(body) {
  const b = body || {};
  const betrag = (v, feld) => {
    if (v === undefined || v === null || v === '') return { wert: null };
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > MAX_BETRAG) return { error: `invalid_${feld}` };
    return { wert: Math.round(n * 100) / 100 };
  };
  const total = betrag(b.monthlyTotal, 'monthlyTotal');
  if (total.error) return { error: total.error };
  const byGroup = {};
  if (b.byGroup !== undefined && b.byGroup !== null) {
    if (typeof b.byGroup !== 'object' || Array.isArray(b.byGroup)) return { error: 'invalid_byGroup' };
    for (const [k, v] of Object.entries(b.byGroup)) {
      if (!GROUP_KEYS.includes(k)) return { error: 'invalid_byGroup', key: k };
      const g = betrag(v, 'byGroup');
      if (g.error) return { error: 'invalid_byGroup', key: k };
      if (g.wert !== null) byGroup[k] = g.wert;
    }
  }
  return { monthlyTotal: total.wert, byGroup };
}

async function loadBudget(db, vehicleId) {
  const r = await db.query('SELECT monthly_total::float8 AS monthly_total, by_group, updated_at FROM vehicle_budgets WHERE vehicle_id = $1', [vehicleId]);
  const row = r.rows[0];
  if (!row || (row.monthly_total === null && !Object.keys(row.by_group || {}).length)) return null;
  const byGroup = {};
  for (const [k, v] of Object.entries(row.by_group || {})) if (GROUP_KEYS.includes(k)) byGroup[k] = Number(v);
  return { monthlyTotal: row.monthly_total, byGroup, updatedAt: row.updated_at };
}

async function saveBudget(db, vehicleId, userId, { monthlyTotal, byGroup }) {
  if (monthlyTotal === null && !Object.keys(byGroup).length) {
    await db.query('DELETE FROM vehicle_budgets WHERE vehicle_id = $1', [vehicleId]);
    return;
  }
  await db.query(
    `INSERT INTO vehicle_budgets (vehicle_id, monthly_total, by_group, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (vehicle_id) DO UPDATE SET monthly_total = EXCLUDED.monthly_total, by_group = EXCLUDED.by_group,
       updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [vehicleId, monthlyTotal, JSON.stringify(byGroup), userId]);
}

/** Summe je Kostengruppe über Kostenzeilen */
function jeGruppe(rows) {
  const out = Object.fromEntries(GROUP_KEYS.map((k) => [k, 0]));
  for (const r of rows) out[r.group in out ? r.group : 'sonstiges'] += r.cost;
  for (const k of GROUP_KEYS) out[k] = round2(out[k]);
  return out;
}

/** Erwartete Energiekosten je Monat 'JJJJ-MM' (Vorjahresmonat, sonst Ø der letzten sechs Monate mit Daten) */
function energieSchaetzer(energie, aktuellerMonat) {
  const jeMonat = new Map();
  for (const r of energie) jeMonat.set(r.month, (jeMonat.get(r.month) || 0) + r.cost);
  const frueher = [...jeMonat.keys()].filter((m) => m < aktuellerMonat).sort().slice(-6);
  const schnitt = frueher.length ? frueher.reduce((s, m) => s + jeMonat.get(m), 0) / frueher.length : null;
  return (monat) => {
    const vorjahr = `${Number(monat.slice(0, 4)) - 1}${monat.slice(4)}`;
    if (jeMonat.has(vorjahr)) return { betrag: jeMonat.get(vorjahr), basis: 'previous_year' };
    return schnitt !== null ? { betrag: schnitt, basis: 'average' } : { betrag: 0, basis: 'none' };
  };
}

/**
 * Stand und Prognose eines Fahrzeugs.
 * @returns {{ budget, month, year, forecast }}
 */
async function getBudgetStatus(db, userId, vehicleId, now = new Date()) {
  const heute = heuteBerlin(now);
  const jahr = Number(heute.slice(0, 4));
  const monatNr = Number(heute.slice(5, 7));
  const monat = heute.slice(0, 7);
  const tag = Number(heute.slice(8, 10));

  const [budget, alleZeilen, termine, fz, wechsel] = await Promise.all([
    loadBudget(db, vehicleId),
    loadRows(db, userId, vehicleId),
    getVehicleReminders(db, userId, vehicleId, 30, now),
    db.query('SELECT insurance_premium::float8 AS insurance_premium, tax_amount::float8 AS tax_amount FROM vehicles WHERE id = $1', [vehicleId]),
    loadChanges(db, vehicleId)
  ]);
  const zeilen = (alleZeilen || []).filter((r) => r.countsAsCost);
  const imJahr = zeilen.filter((r) => r.year === jahr);
  const imMonat = imJahr.filter((r) => r.month === monat);

  // --- Prognose ---
  const posten = [];
  // Energie
  const energie = zeilen.filter((r) => r.group === 'kraftstoff');
  const schaetze = energieSchaetzer(energie, monat);
  let energieRest = 0;
  for (let m = monatNr; m <= 12; m++) {
    const key = `${jahr}-${String(m).padStart(2, '0')}`;
    const s = schaetze(key);
    let betrag = s.betrag;
    if (m === monatNr) {
      // Laufender Monat: anteilig erwartet, abzüglich des schon Getankten
      const schon = energie.filter((r) => r.month === key).reduce((a, r) => a + r.cost, 0);
      betrag = Math.max(0, s.betrag - schon);
    }
    energieRest += betrag;
  }
  energieRest = round2(energieRest);
  const energieBasis = schaetze(`${jahr}-12`).basis;
  if (energieRest > 0) posten.push({ group: 'kraftstoff', label: 'Tanken & Laden', amount: energieRest, due_date: null, basis: energieBasis });

  // Termine bis Jahresende (auch überfällige aus diesem Jahr: die stehen noch aus)
  const letzterBetrag = (kategorien) => {
    const r = zeilen.filter((x) => x.type === 'expense' && kategorien.includes(x.category)).sort((a, b) => b.at - a.at)[0];
    return r ? round2(r.cost) : null;
  };
  const teilKosten = (partKey) => {
    const k = wechsel.filter((c) => c.part_key === partKey && c.cost !== null && Number.isFinite(c.cost)).map((c) => c.cost);
    return k.length ? round2(k.reduce((a, b) => a + b, 0) / k.length) : null;
  };
  const f = fz.rows[0] || {};
  const jahresende = `${jahr}-12-31`;
  for (const t of termine) {
    if (t.kind !== 'due' || !t.due_date || t.due_date > jahresende || t.due_date < `${jahr}-01-01`) continue;
    if (t.due_date < heute && t.status !== 'ueberfaellig') continue;
    let betrag = null;
    let gruppe = 'wartung';
    if (t.category === 'Versicherung') { betrag = f.insurance_premium ?? letzterBetrag(['Versicherung']); gruppe = 'fix'; }
    else if (t.category === 'Steuer') { betrag = f.tax_amount ?? letzterBetrag(['Steuer']); gruppe = 'fix'; }
    else if (t.category === 'TUV') betrag = letzterBetrag(['TUV']);
    else if (t.category === 'Wartung') betrag = letzterBetrag(['Wartung', 'Inspektion']);
    else if (t.part_key) betrag = teilKosten(t.part_key);
    posten.push({ group: gruppe, label: t.title, amount: betrag, due_date: t.due_date, basis: t.status === 'ueberfaellig' ? 'overdue' : 'due' });
  }

  // Laufende Kosten ohne Termin: Ø der letzten zwölf Monate, anteilig bis Jahresende
  const vor12 = `${jahr - 1}-${String(monatNr).padStart(2, '0')}`;
  const restMonate = (12 - monatNr) + (tageImMonat(jahr, monatNr) - tag + 1) / tageImMonat(jahr, monatNr);
  for (const g of ['unterwegs', 'sonstiges']) {
    const summe = zeilen.filter((r) => r.group === g && r.month >= vor12 && r.month < monat).reduce((a, r) => a + r.cost, 0);
    const betrag = round2((summe / 12) * restMonate);
    if (betrag > 0) posten.push({ group: g, label: GROUPS.find((x) => x.key === g).name, amount: betrag, due_date: null, basis: 'average_12_months' });
  }

  const bisher = round2(imJahr.reduce((a, r) => a + r.cost, 0));
  const erwartet = round2(posten.reduce((a, p) => a + (p.amount ?? 0), 0));
  const prognoseJeGruppe = jeGruppe(imJahr);
  for (const p of posten) if (p.amount) prognoseJeGruppe[p.group] = round2(prognoseJeGruppe[p.group] + p.amount);

  // --- Ist gegenüber Budget ---
  const monatJeGruppe = jeGruppe(imMonat);
  const monatIst = round2(imMonat.reduce((a, r) => a + r.cost, 0));
  const jahresBudget = budget?.monthlyTotal != null ? round2(budget.monthlyTotal * 12) : null;
  const prozent = (ist, soll) => (soll ? Math.round((ist / soll) * 100) : null);
  const status = (ist, soll) => (soll == null ? null : ist > soll ? 'over' : ist >= soll * 0.8 ? 'near' : 'ok');
  const gruppen = (ist, faktor) => GROUPS.map((g) => {
    const soll = budget?.byGroup?.[g.key] != null ? round2(budget.byGroup[g.key] * faktor) : null;
    return { key: g.key, name: g.name, actual: ist[g.key], budget: soll, percent: prozent(ist[g.key], soll), status: status(ist[g.key], soll) };
  });
  const prognose = round2(bisher + erwartet);

  return {
    budget: budget ? { monthlyTotal: budget.monthlyTotal, byGroup: budget.byGroup, updatedAt: budget.updatedAt } : null,
    month: {
      period: monat,
      actual: monatIst,
      budget: budget?.monthlyTotal ?? null,
      percent: prozent(monatIst, budget?.monthlyTotal),
      status: status(monatIst, budget?.monthlyTotal),
      byGroup: gruppen(monatJeGruppe, 1)
    },
    year: {
      period: jahr,
      actual: bisher,
      budget: jahresBudget,
      percent: prozent(bisher, jahresBudget),
      status: status(bisher, jahresBudget),
      byGroup: gruppen(jeGruppe(imJahr), 12)
    },
    forecast: {
      total: prognose,
      actual: bisher,
      expected: erwartet,
      byGroup: GROUPS.map((g) => ({ key: g.key, name: g.name, total: prognoseJeGruppe[g.key] })),
      items: posten,
      exceedsBudget: jahresBudget !== null ? prognose > jahresBudget : null,
      overBy: jahresBudget !== null && prognose > jahresBudget ? round2(prognose - jahresBudget) : null
    }
  };
}

module.exports = { GROUP_KEYS, MAX_BETRAG, parseBudget, loadBudget, saveBudget, getBudgetStatus, energieSchaetzer };
