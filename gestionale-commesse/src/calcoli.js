'use strict';
/**
 * Motore dei conti. Ogni numero economico del programma nasce da un unico "registro movimenti":
 * voci { data, mese, commessa_id (null = non ripartito), categoria, importo, fonte }.
 * Dashboard, schede commessa e grafici sono solo raggruppamenti di questo registro.
 */

const CATEGORIE_COSTO = ['materiali', 'subappalti', 'manodopera', 'spese', 'generali'];
const ETICHETTE = {
  materiali: 'Materiali', subappalti: 'Subappalti', manodopera: 'Manodopera',
  spese: 'Spese varie', generali: 'Costi generali', ricavi: 'Fatturato',
};
const METODI = {
  ore: 'In base alle ore lavorate',
  ricavi: 'In base al valore delle commesse (preventivo + varianti)',
  costi_diretti: 'In base ai costi diretti (materiali, manodopera, subappalti, spese)',
  parti_uguali: 'In parti uguali tra le commesse del periodo',
  manuale: 'Percentuali scelte a mano',
};

const tondo = (n) => Math.round(n * 100) / 100;
const meseDi = (data) => String(data).slice(0, 7);

/** Divide un importo sui mesi del periodo in proporzione ai giorni. */
function spalmaSuMesi(importo, da, a) {
  const inizio = new Date(`${da}T00:00:00Z`);
  const fine = new Date(`${a}T00:00:00Z`);
  if (!(fine >= inizio)) return { [meseDi(da)]: tondo(importo) };
  const giorni = {};
  let totale = 0;
  for (let d = new Date(inizio); d <= fine; d.setUTCDate(d.getUTCDate() + 1)) {
    const m = d.toISOString().slice(0, 7);
    giorni[m] = (giorni[m] || 0) + 1;
    totale++;
  }
  const out = {};
  const mesi = Object.keys(giorni);
  let assegnato = 0;
  mesi.forEach((m, i) => {
    out[m] = i === mesi.length - 1 ? tondo(importo - assegnato) : tondo(importo * giorni[m] / totale);
    assegnato += out[m];
  });
  return out;
}

function ricaviPrevisti(db) {
  const map = new Map();
  for (const c of db.prepare('SELECT c.id, c.preventivo + COALESCE((SELECT SUM(importo) FROM varianti v WHERE v.commessa_id = c.id), 0) AS valore FROM commesse c').all()) {
    map.set(c.id, c.valore);
  }
  return map;
}

/** Costi diretti: fatture assegnate, spese, manodopera. */
function movimentiDiretti(db) {
  const out = [];
  const righe = db.prepare(`
    SELECT f.data, f.direzione, a.commessa_id, r.importo * a.quota AS importo, fo.tipo AS tipo_fornitore, f.id AS fattura_id
    FROM righe r JOIN fatture f ON f.id = r.fattura_id JOIN assegnazioni a ON a.riga_id = r.id
    LEFT JOIN fornitori fo ON fo.piva = f.piva_controparte AND f.direzione = 'ricevuta'
    WHERE r.stato = 'assegnata'`).all();
  for (const r of righe) {
    const categoria = r.direzione === 'emessa' ? 'ricavi' : r.tipo_fornitore === 'subappaltatore' ? 'subappalti' : 'materiali';
    out.push({ data: r.data, mese: meseDi(r.data), commessa_id: r.commessa_id, categoria, importo: r.importo, fonte: `fattura:${r.fattura_id}` });
  }
  for (const s of db.prepare('SELECT id, commessa_id, data, importo FROM spese').all()) {
    out.push({ data: s.data, mese: meseDi(s.data), commessa_id: s.commessa_id, categoria: 'spese', importo: s.importo, fonte: `spesa:${s.id}` });
  }
  // Manodopera: per dipendente e mese. Con il conguaglio il costo reale si divide in proporzione alle ore.
  const ore = db.prepare(`
    SELECT o.dipendente_id, substr(o.data, 1, 7) AS mese, o.commessa_id, SUM(o.ore) AS ore, d.costo_orario
    FROM ore o JOIN dipendenti d ON d.id = o.dipendente_id GROUP BY o.dipendente_id, mese, o.commessa_id`).all();
  const conguagli = new Map(db.prepare('SELECT dipendente_id, mese, costo_reale FROM conguagli').all().map((c) => [`${c.dipendente_id}|${c.mese}`, c.costo_reale]));
  const totOre = new Map();
  for (const o of ore) totOre.set(`${o.dipendente_id}|${o.mese}`, (totOre.get(`${o.dipendente_id}|${o.mese}`) || 0) + o.ore);
  for (const o of ore) {
    const k = `${o.dipendente_id}|${o.mese}`;
    const importo = conguagli.has(k) ? conguagli.get(k) * o.ore / totOre.get(k) : o.ore * o.costo_orario;
    out.push({ data: `${o.mese}-01`, mese: o.mese, commessa_id: o.commessa_id, categoria: 'manodopera', importo, fonte: `ore:${o.dipendente_id}` });
  }
  return out;
}

/** Commesse che partecipano ai costi generali di un periodo: attive o chiuse, con date che si sovrappongono. */
function commesseNelPeriodo(commesse, da, a) {
  return commesse.filter((c) => (c.stato === 'attiva' || c.stato === 'chiusa')
    && (!c.data_inizio || c.data_inizio <= a) && (!c.data_fine || c.data_fine >= da));
}

/** Calcola le quote (in euro) di un costo generale per commessa. Chiave null = non ripartito. */
function ripartisci(costo, ctx) {
  const quote = new Map();
  if (costo.metodo === 'manuale') {
    let perc = 0;
    for (const q of ctx.quoteManuali.filter((x) => x.costo_id === costo.id)) {
      quote.set(q.commessa_id, costo.importo * q.percentuale / 100);
      perc += q.percentuale;
    }
    if (perc < 100) quote.set(null, costo.importo * (100 - perc) / 100);
    return quote;
  }
  const elegibili = commesseNelPeriodo(ctx.commesse, costo.data_da, costo.data_a);
  if (!elegibili.length) { quote.set(null, costo.importo); return quote; }
  const base = new Map();
  for (const c of elegibili) {
    let b = 1;
    if (costo.metodo === 'ore') b = ctx.ore.filter((o) => o.commessa_id === c.id && o.data >= costo.data_da && o.data <= costo.data_a).reduce((s, o) => s + o.ore, 0);
    else if (costo.metodo === 'ricavi') b = ctx.ricavi.get(c.id) || 0;
    else if (costo.metodo === 'costi_diretti') b = ctx.diretti.filter((m) => m.commessa_id === c.id && m.categoria !== 'ricavi' && m.data >= costo.data_da && m.data <= costo.data_a).reduce((s, m) => s + m.importo, 0);
    base.set(c.id, Math.max(0, b));
  }
  let totale = [...base.values()].reduce((s, b) => s + b, 0);
  if (totale <= 0) { for (const k of base.keys()) base.set(k, 1); totale = base.size; }
  for (const [id, b] of base) quote.set(id, costo.importo * b / totale);
  return quote;
}

/** Il registro completo dei movimenti economici. */
function movimenti(db) {
  const diretti = movimentiDiretti(db);
  const ctx = {
    diretti,
    commesse: db.prepare('SELECT id, stato, data_inizio, data_fine FROM commesse').all(),
    ore: db.prepare('SELECT commessa_id, data, ore FROM ore').all(),
    ricavi: ricaviPrevisti(db),
    quoteManuali: db.prepare('SELECT * FROM quote_manuali').all(),
  };
  const generali = [];
  for (const costo of db.prepare('SELECT * FROM costi_generali').all()) {
    for (const [commessa_id, importo] of ripartisci(costo, ctx)) {
      for (const [mese, parte] of Object.entries(spalmaSuMesi(importo, costo.data_da, costo.data_a))) {
        generali.push({ data: `${mese}-01`, mese, commessa_id, categoria: 'generali', importo: parte, fonte: `generale:${costo.id}` });
      }
    }
  }
  return diretti.concat(generali);
}

function vuotoCategorie() { return Object.fromEntries(CATEGORIE_COSTO.map((c) => [c, 0])); }

/** Totali per commessa: costi per categoria, fatturato, utile previsto e reale. */
function riepilogoCommesse(db, { anno, movs } = {}) {
  const m = movs || movimenti(db);
  const ricavi = ricaviPrevisti(db);
  const commesse = db.prepare('SELECT * FROM commesse ORDER BY codice DESC').all();
  const per = new Map(commesse.map((c) => [c.id, { costi: vuotoCategorie(), fatturato: 0, costi_anno: 0, fatturato_anno: 0 }]));
  for (const x of m) {
    const p = per.get(x.commessa_id);
    if (!p) continue;
    const nellAnno = anno && x.mese.startsWith(String(anno));
    if (x.categoria === 'ricavi') { p.fatturato += x.importo; if (nellAnno) p.fatturato_anno += x.importo; }
    else { p.costi[x.categoria] += x.importo; if (nellAnno) p.costi_anno += x.importo; }
  }
  return commesse.map((c) => {
    const p = per.get(c.id);
    for (const k of CATEGORIE_COSTO) p.costi[k] = tondo(p.costi[k]);
    const costi_totali = tondo(CATEGORIE_COSTO.reduce((s, k) => s + p.costi[k], 0));
    const ricavo_previsto = tondo(ricavi.get(c.id) || 0);
    const stima = c.costi_previsti != null ? Math.max(c.costi_previsti, costi_totali) : costi_totali;
    const utile_previsto = tondo(ricavo_previsto - stima);
    return {
      ...c,
      ricavo_previsto,
      costi: p.costi,
      costi_totali,
      fatturato: tondo(p.fatturato),
      da_fatturare: tondo(ricavo_previsto - p.fatturato),
      utile_previsto,
      margine_previsto: ricavo_previsto ? utile_previsto / ricavo_previsto : null,
      utile_reale: tondo(p.fatturato - costi_totali),
      avanzamento: c.costi_previsti ? costi_totali / c.costi_previsti : null,
      costi_anno: tondo(p.costi_anno),
      fatturato_anno: tondo(p.fatturato_anno),
    };
  });
}

function elencoMesi(da, a) {
  const out = [];
  let [y, m] = da.split('-').map(Number);
  const [y2, m2] = a.split('-').map(Number);
  while (y < y2 || (y === y2 && m <= m2)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/**
 * Dati del cruscotto.
 * vista 'anno': tutto ciò che cade nell'anno; KPI calcolati fino al mese di oggi se è l'anno in corso.
 * vista 'commesse': solo le commesse attive, su tutta la loro durata.
 */
function dashboard(db, { vista = 'anno', anno, oggi }) {
  const movs = movimenti(db);
  const riepilogo = riepilogoCommesse(db, { anno, movs });
  const meseOggi = oggi.slice(0, 7);
  let filtrati, mesi, commesseVista, limite = null;
  if (vista === 'commesse') {
    commesseVista = riepilogo.filter((c) => c.stato === 'attiva');
    const ids = new Set(commesseVista.map((c) => c.id));
    filtrati = movs.filter((x) => ids.has(x.commessa_id));
    const tutti = filtrati.map((x) => x.mese).sort();
    const primo = tutti[0] || meseOggi;
    const ultimo = tutti.length && tutti[tutti.length - 1] > meseOggi ? tutti[tutti.length - 1] : meseOggi;
    mesi = elencoMesi(primo, ultimo).slice(-24);
  } else {
    limite = String(anno) === oggi.slice(0, 4) ? meseOggi : `${anno}-12`;
    mesi = elencoMesi(`${anno}-01`, `${anno}-12`);
    filtrati = movs.filter((x) => x.mese.startsWith(String(anno)));
    commesseVista = riepilogo.filter((c) => c.stato !== 'persa' && (c.stato === 'attiva' || c.costi_anno || c.fatturato_anno));
  }

  // Grafico mensile
  const serie = Object.fromEntries([...CATEGORIE_COSTO, 'ricavi'].map((k) => [k, mesi.map(() => 0)]));
  const indice = new Map(mesi.map((m, i) => [m, i]));
  for (const x of filtrati) {
    const i = indice.get(x.mese);
    if (i != null) serie[x.categoria][i] += x.importo;
  }
  for (const k of Object.keys(serie)) serie[k] = serie[k].map(tondo);

  // KPI
  const daContare = vista === 'anno' ? filtrati.filter((x) => x.mese <= limite) : filtrati;
  const fatturato = tondo(daContare.filter((x) => x.categoria === 'ricavi').reduce((s, x) => s + x.importo, 0));
  const costi = tondo(daContare.filter((x) => x.categoria !== 'ricavi').reduce((s, x) => s + x.importo, 0));
  const attive = riepilogo.filter((c) => c.stato === 'attiva');
  const preventivi_approvati = vista === 'anno'
    ? tondo(riepilogo.filter((c) => (c.stato === 'attiva' || c.stato === 'chiusa') && String(c.data_approvazione || '').startsWith(String(anno))).reduce((s, c) => s + c.ricavo_previsto, 0))
    : tondo(attive.reduce((s, c) => s + c.ricavo_previsto, 0));
  const kpi = {
    fatturato, costi, utile: tondo(fatturato - costi),
    preventivi_approvati,
    commesse_attive: attive.length,
    utile_previsto_attive: tondo(attive.reduce((s, c) => s + c.utile_previsto, 0)),
    da_fatturare_attive: tondo(attive.reduce((s, c) => s + Math.max(0, c.da_fatturare), 0)),
    fino_a: limite,
  };

  // Torte
  const perCategoria = vuotoCategorie();
  for (const x of daContare) if (x.categoria !== 'ricavi') perCategoria[x.categoria] += x.importo;
  const perCommessa = new Map();
  for (const x of daContare) {
    if (x.categoria === 'ricavi') continue;
    perCommessa.set(x.commessa_id, (perCommessa.get(x.commessa_id) || 0) + x.importo);
  }
  const nomi = new Map(riepilogo.map((c) => [c.id, `${c.codice} ${c.nome}`]));
  const ordinate = [...perCommessa].filter(([, v]) => Math.abs(v) > 0.005).sort((a, b) => b[1] - a[1]);
  const principali = ordinate.slice(0, 7);
  const altre = ordinate.slice(7).reduce((s, [, v]) => s + v, 0);
  const torte = {
    categorie: CATEGORIE_COSTO.map((k) => ({ etichetta: ETICHETTE[k], chiave: k, valore: tondo(perCategoria[k]) })).filter((x) => x.valore),
    commesse: principali.map(([id, v]) => ({ etichetta: id == null ? 'Non ripartiti' : nomi.get(id), valore: tondo(v) }))
      .concat(altre ? [{ etichetta: 'Altre commesse', valore: tondo(altre) }] : []),
  };

  return { vista, anno, kpi, mensile: { mesi, serie }, torte, commesse: commesseVista };
}

/** Stato dei crediti edilizi nell'anno indicato. */
function statoCrediti(db, anno) {
  const utilizzi = db.prepare('SELECT credito_id, substr(data, 1, 4) AS anno, SUM(importo) AS importo FROM utilizzi_f24 GROUP BY credito_id, anno').all();
  const crediti = db.prepare(`SELECT cr.*, c.codice AS commessa_codice, c.nome AS commessa_nome FROM crediti cr
    LEFT JOIN commesse c ON c.id = cr.commessa_id ORDER BY cr.anno_prima_rata, cr.id`).all().map((c) => {
    const rata = tondo(c.importo / c.num_rate);
    const ultimo_anno = c.anno_prima_rata + c.num_rate - 1;
    const usatoIn = (y) => utilizzi.filter((u) => u.credito_id === c.id && Number(u.anno) === y).reduce((s, u) => s + u.importo, 0);
    const usato = tondo(utilizzi.filter((u) => u.credito_id === c.id).reduce((s, u) => s + u.importo, 0));
    let perso = 0;
    for (let y = c.anno_prima_rata; y < Math.min(anno, ultimo_anno + 1); y++) perso += Math.max(0, rata - usatoIn(y));
    perso = tondo(perso);
    const inCorso = anno >= c.anno_prima_rata && anno <= ultimo_anno;
    const usato_anno = tondo(usatoIn(anno));
    const residuo = tondo(Math.max(0, c.importo - usato - perso));
    return {
      ...c, rata, ultimo_anno, usato, perso, residuo, usato_anno,
      da_usare_anno: inCorso ? tondo(Math.max(0, rata - usato_anno)) : 0,
      stato: residuo <= 0.005 ? 'esaurito' : anno > ultimo_anno ? 'scaduto' : anno < c.anno_prima_rata ? 'futuro' : 'in corso',
    };
  });
  const tot = (k) => tondo(crediti.reduce((s, c) => s + c[k], 0));
  return { crediti, totali: { importo: tot('importo'), usato: tot('usato'), perso: tot('perso'), residuo: tot('residuo'), da_usare_anno: tot('da_usare_anno') } };
}

module.exports = { movimenti, spalmaSuMesi, riepilogoCommesse, dashboard, statoCrediti, elencoMesi, CATEGORIE_COSTO, ETICHETTE, METODI, tondo };
