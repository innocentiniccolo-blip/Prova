'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { apriDb } = require('../src/db');
const { movimenti, spalmaSuMesi, riepilogoCommesse, dashboard, statoCrediti } = require('../src/calcoli');

function db0() {
  const db = apriDb(':memory:');
  db.prepare(`INSERT INTO commesse (id, codice, nome, stato, preventivo, data_inizio, data_fine, costi_previsti, data_approvazione) VALUES
    (1, 'C1', 'Rossi', 'attiva', 10000, '2026-01-10', NULL, 6000, '2026-01-05'),
    (2, 'C2', 'Bianchi', 'attiva', 20000, '2026-02-01', NULL, NULL, '2026-01-20')`).run();
  db.prepare("INSERT INTO dipendenti (id, nome, costo_orario) VALUES (1, 'Marco', 30)").run();
  return db;
}
const somma = (mov, filtro) => Math.round(mov.filter(filtro).reduce((s, m) => s + m.importo, 0) * 100) / 100;
const ore = (db, c, data, h) => db.prepare('INSERT INTO ore (dipendente_id, commessa_id, data, ore) VALUES (1, ?, ?, ?)').run(c, data, h);

test('spalmaSuMesi divide per giorni', () => {
  assert.deepEqual(spalmaSuMesi(590, '2026-01-01', '2026-02-28'), { '2026-01': 310, '2026-02': 280 });
  assert.deepEqual(spalmaSuMesi(100, '2026-03-05', '2026-03-05'), { '2026-03': 100 });
});

test('manodopera: ore × costo orario', () => {
  const db = db0(); ore(db, 1, '2026-03-02', 10); ore(db, 2, '2026-03-03', 30);
  const m = movimenti(db);
  assert.equal(somma(m, (x) => x.categoria === 'manodopera' && x.commessa_id === 1), 300);
  assert.equal(somma(m, (x) => x.categoria === 'manodopera' && x.commessa_id === 2), 900);
});

test('manodopera: il conguaglio mensile divide il costo reale in proporzione alle ore', () => {
  const db = db0(); ore(db, 1, '2026-03-02', 10); ore(db, 2, '2026-03-03', 30);
  db.prepare("INSERT INTO conguagli (dipendente_id, mese, costo_reale) VALUES (1, '2026-03', 2000)").run();
  const m = movimenti(db);
  assert.equal(somma(m, (x) => x.categoria === 'manodopera' && x.commessa_id === 1), 500);
  assert.equal(somma(m, (x) => x.categoria === 'manodopera' && x.commessa_id === 2), 1500);
});

function generale(db, metodo, importo = 1200, da = '2026-01-01', a = '2026-12-31') {
  return Number(db.prepare('INSERT INTO costi_generali (descrizione, importo, data_da, data_a, metodo) VALUES (?, ?, ?, ?, ?)').run('Commercialista', importo, da, a, metodo).lastInsertRowid);
}
const gen = (m, c) => somma(m, (x) => x.categoria === 'generali' && x.commessa_id === c);

test('costi generali per ore', () => {
  const db = db0(); ore(db, 1, '2026-03-02', 10); ore(db, 2, '2026-03-03', 30); generale(db, 'ore');
  const m = movimenti(db);
  assert.equal(gen(m, 1), 300); assert.equal(gen(m, 2), 900);
});

test('costi generali per ricavi (preventivo + varianti)', () => {
  const db = db0(); generale(db, 'ricavi');
  db.prepare("INSERT INTO varianti (commessa_id, data, descrizione, importo) VALUES (1, '2026-02-01', 'Extra', 10000)").run();
  const m = movimenti(db);
  assert.equal(gen(m, 1), 600); assert.equal(gen(m, 2), 600);
});

test('costi generali per costi diretti del periodo', () => {
  const db = db0(); generale(db, 'costi_diretti');
  db.prepare("INSERT INTO spese (commessa_id, data, descrizione, importo) VALUES (1, '2026-04-01', 'Noleggio', 100), (2, '2026-04-01', 'Noleggio', 300), (2, '2025-04-01', 'Fuori periodo', 9999)").run();
  const m = movimenti(db);
  assert.equal(gen(m, 1), 300); assert.equal(gen(m, 2), 900);
});

test('costi generali in parti uguali: solo commesse attive o chiuse nel periodo', () => {
  const db = db0(); generale(db, 'parti_uguali', 900);
  db.prepare(`INSERT INTO commesse (id, codice, nome, stato, data_inizio, data_fine) VALUES
    (3, 'C3', 'Verdi', 'chiusa', '2026-01-01', '2026-03-31'), (4, 'C4', 'Neri', 'preventivo', NULL, NULL), (5, 'C5', 'Vecchia', 'chiusa', '2025-01-01', '2025-06-30')`).run();
  const m = movimenti(db);
  assert.deepEqual([gen(m, 1), gen(m, 2), gen(m, 3), gen(m, 4), gen(m, 5)], [300, 300, 300, 0, 0]);
});

test('costi generali con quote manuali; la parte non assegnata resta non ripartita', () => {
  const db = db0(); const id = generale(db, 'manuale', 1000);
  db.prepare('INSERT INTO quote_manuali (costo_id, commessa_id, percentuale) VALUES (?, 1, 70), (?, 2, 20)').run(id, id);
  const m = movimenti(db);
  assert.equal(gen(m, 1), 700); assert.equal(gen(m, 2), 200); assert.equal(gen(m, null), 100);
});

test('base zero (nessuna ora) → parti uguali', () => {
  const db = db0(); generale(db, 'ore', 1000);
  const m = movimenti(db);
  assert.equal(gen(m, 1), 500); assert.equal(gen(m, 2), 500);
});

test('nessuna commessa nel periodo → costo non ripartito', () => {
  const db = db0(); generale(db, 'ore', 1000, '2020-01-01', '2020-12-31');
  assert.equal(gen(movimenti(db), null), 1000);
});

test('fatture: righe ricevute (materiali/subappalti) ed emesse (ricavi) con quote', () => {
  const db = db0();
  db.prepare("INSERT INTO fornitori (id, piva, denominazione, tipo) VALUES (1, '111', 'Colorificio', 'fornitore'), (2, '222', 'Cartongessi Srl', 'subappaltatore')").run();
  db.prepare(`INSERT INTO fatture (id, direzione, piva_controparte, denominazione, numero, data) VALUES
    (1, 'ricevuta', '111', 'Colorificio', '1', '2026-03-10'), (2, 'ricevuta', '222', 'Cartongessi', '1', '2026-03-12'), (3, 'emessa', '999', 'Rossi', '1', '2026-03-31')`).run();
  db.prepare(`INSERT INTO righe (id, fattura_id, descrizione, importo, stato) VALUES
    (1, 1, 'Pittura', 200, 'assegnata'), (2, 2, 'Controsoffitto', 1000, 'assegnata'), (3, 3, 'SAL 1', 5000, 'assegnata'), (4, 1, 'Coda', 50, 'da_assegnare')`).run();
  db.prepare("INSERT INTO assegnazioni (riga_id, commessa_id, quota) VALUES (1, 1, 0.5), (1, 2, 0.5), (2, 1, 1), (3, 1, 1)").run();
  const m = movimenti(db);
  assert.equal(somma(m, (x) => x.categoria === 'materiali' && x.commessa_id === 1), 100);
  assert.equal(somma(m, (x) => x.categoria === 'subappalti' && x.commessa_id === 1), 1000);
  assert.equal(somma(m, (x) => x.categoria === 'ricavi' && x.commessa_id === 1), 5000);
  assert.equal(somma(m, (x) => x.importo === 50), 0);
});

test('riepilogo commessa: utile previsto usa i costi previsti se più alti dei sostenuti', () => {
  const db = db0();
  db.prepare("INSERT INTO spese (commessa_id, data, descrizione, importo) VALUES (1, '2026-03-01', 'Materiale', 1000), (2, '2026-03-01', 'Materiale', 1000)").run();
  const r = riepilogoCommesse(db);
  const c1 = r.find((x) => x.id === 1), c2 = r.find((x) => x.id === 2);
  assert.equal(c1.ricavo_previsto, 10000);
  assert.equal(c1.costi_totali, 1000);
  assert.equal(c1.utile_previsto, 4000);      // 10000 − 6000 previsti
  assert.equal(c1.avanzamento, 1000 / 6000);
  assert.equal(c2.utile_previsto, 19000);     // nessuna stima: 20000 − 1000 sostenuti
  assert.equal(c2.utile_reale, -1000);        // niente fatturato
});

test('dashboard anno: utile fino al mese indicato, esclusi i mesi successivi', () => {
  const db = db0();
  db.prepare("INSERT INTO spese (commessa_id, data, descrizione, importo) VALUES (1, '2026-03-01', 'A', 1000), (1, '2026-11-01', 'Futuro', 500), (1, '2025-12-01', 'Anno prima', 700)").run();
  db.prepare("INSERT INTO fatture (id, direzione, piva_controparte, denominazione, numero, data) VALUES (1, 'emessa', '9', 'Rossi', '1', '2026-04-30')").run();
  db.prepare("INSERT INTO righe (id, fattura_id, descrizione, importo, stato) VALUES (1, 1, 'SAL', 4000, 'assegnata')").run();
  db.prepare('INSERT INTO assegnazioni (riga_id, commessa_id, quota) VALUES (1, 1, 1)').run();
  const d = dashboard(db, { vista: 'anno', anno: 2026, oggi: '2026-06-15' });
  assert.equal(d.kpi.fatturato, 4000);
  assert.equal(d.kpi.costi, 1000);
  assert.equal(d.kpi.utile, 3000);
  assert.equal(d.kpi.preventivi_approvati, 30000);
  assert.equal(d.mensile.mesi.length, 12);
  assert.equal(d.mensile.serie.spese[10], 500);
});

test('dashboard commesse in corso: solo commesse attive, tutti gli anni', () => {
  const db = db0();
  db.prepare("INSERT INTO commesse (id, codice, nome, stato, preventivo) VALUES (3, 'C3', 'Chiusa', 'chiusa', 99999)").run();
  db.prepare("INSERT INTO spese (commessa_id, data, descrizione, importo) VALUES (1, '2025-12-01', 'A', 700), (3, '2026-01-01', 'B', 5)").run();
  const d = dashboard(db, { vista: 'commesse', anno: 2026, oggi: '2026-06-15' });
  assert.equal(d.kpi.preventivi_approvati, 30000);
  assert.equal(d.kpi.costi, 700);
});

test('crediti: rata annua, quota persa negli anni passati, residuo e da usare', () => {
  const db = db0();
  db.prepare("INSERT INTO crediti (id, tipo, anno_prima_rata, importo, num_rate) VALUES (1, 'Bonus casa 50%', 2024, 10000, 4)").run();
  db.prepare("INSERT INTO utilizzi_f24 (credito_id, data, importo) VALUES (1, '2024-06-16', 2500), (1, '2025-06-16', 1000)").run();
  const [c] = statoCrediti(db, 2026).crediti;
  assert.equal(c.rata, 2500);
  assert.equal(c.usato, 3500);
  assert.equal(c.perso, 1500);
  assert.equal(c.residuo, 5000);
  assert.equal(c.da_usare_anno, 2500);
  assert.equal(c.ultimo_anno, 2027);
});
