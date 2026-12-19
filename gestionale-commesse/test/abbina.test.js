'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { apriDb, scriviImpostazione } = require('../src/db');
const { generaXml } = require('../src/import/genera-xml');
const { normalizza, trovaCommessa, abbinaRighe } = require('../src/import/abbina');
const { importaFile, riabbina } = require('../src/import/importa');

const C = [
  { id: 1, stato: 'attiva', parole: ['via roma'] },
  { id: 2, stato: 'attiva', parole: ['roma', 'rossi mario'] },
  { id: 3, stato: 'attiva', parole: ['via dante'] },
  { id: 4, stato: 'chiusa', parole: ['via dante'] },
  { id: 5, stato: 'attiva', parole: ['piazza garibaldi'] },
  { id: 6, stato: 'attiva', parole: ['piazza garibaldi'] },
];
const r = (descrizione, extra = {}) => ({ descrizione, importo: 10, ddt: null, ...extra });

test('normalizza toglie accenti, punteggiatura e maiuscole', () => {
  assert.equal(normalizza('  Via  ROMA, 12 – Cantiere più bello! '), 'via roma 12 cantiere piu bello');
});

test('vince la parola chiave più lunga', () => {
  assert.equal(trovaCommessa('Consegna cantiere VIA ROMA 12', C), 1);
  assert.equal(trovaCommessa('Lavori a Roma', C), 2);
});

test('la parola chiave deve essere intera, non un pezzo di parola', () => {
  assert.equal(trovaCommessa('Romano srl consegna', C), null);
});

test('a parità tra commessa attiva e chiusa vince l\'attiva', () => {
  assert.equal(trovaCommessa('ddt via dante', C), 3);
});

test('parità tra due commesse attive: nessuna assegnazione', () => {
  assert.equal(trovaCommessa('materiale piazza garibaldi', C), null);
});

test('la bolla vale anche per le righe successive, fino alla bolla seguente', () => {
  const out = abbinaRighe([
    r('DDT 45 del 02/03 cantiere Via Roma', { importo: 0 }),
    r('Idropittura bianca'),
    r('Stucco'),
    r('DDT 46 del 03/03', { importo: 0 }),
    r('Nastro carta'),
    r('Bolla 47 Via Dante', { importo: 0 }),
    r('Rasante'),
  ], '', C);
  assert.deepEqual(out.map((x) => x.commessa_id), [1, 1, 1, null, null, 3, 3]);
  assert.deepEqual(out.map((x) => x.origine), ['parola', 'ddt', 'ddt', null, null, 'parola', 'ddt']);
});

test('righe con lo stesso numero DDT ereditano la commessa', () => {
  const out = abbinaRighe([r('Cemento', { ddt: '9' }), r('Sabbia via dante', { ddt: '9' }), r('Altro', { ddt: '10' })], '', C);
  assert.deepEqual(out.map((x) => x.commessa_id), [3, 3, null]);
});

test('se nessuna riga corrisponde si usa la causale', () => {
  const out = abbinaRighe([r('Pittura'), r('Rulli')], 'Lavori cantiere Rossi Mario', C);
  assert.deepEqual(out.map((x) => [x.commessa_id, x.origine]), [[2, 'causale'], [2, 'causale']]);
});

function preparaDb() {
  const db = apriDb(':memory:');
  scriviImpostazione(db, 'piva_ditta', 'IT01234567890');
  db.prepare("INSERT INTO commesse (id, codice, nome, parole_chiave, stato) VALUES (1,'C1','Rossi','via roma','attiva'), (2,'C2','Bianchi','via dante\nbianchi','attiva')").run();
  return db;
}
const DITTA = { piva: '01234567890', denominazione: 'Edil Pittura Srl' };
const FORN = { piva: '09876543210', denominazione: 'Colorificio Valdarno Spa' };
const ricevuta = generaXml({ cedente: FORN, cessionario: DITTA, numero: '12', data: '2026-03-10', righe: [
  { descrizione: 'Spese trasporto', importo: 15 }, { descrizione: 'DDT 45 cantiere via Roma', importo: 0 },
  { descrizione: 'Idropittura', importo: 100 }, { descrizione: 'Rasante via Dante', importo: 40 }] });
const emessa = generaXml({ cedente: DITTA, cessionario: { piva: '11122233344', denominazione: 'Bianchi Luca' }, numero: '3', data: '2026-03-31',
  causale: 'SAL 1 lavori via Dante', righe: [{ descrizione: 'Tinteggiatura interni', importo: 5000, aliquota: 10 }] });

test('import: direzione, fornitore creato, righe assegnate e coda', () => {
  const db = preparaDb();
  const esito = importaFile(db, [{ nome: 'a.xml', xml: ricevuta }, { nome: 'b.xml', xml: emessa }]);
  assert.equal(esito.importate, 2);
  assert.equal(esito.duplicate, 0);
  assert.equal(esito.righe_assegnate, 3);
  assert.equal(esito.righe_in_coda, 1);
  const f = db.prepare('SELECT direzione, denominazione FROM fatture ORDER BY id').all();
  assert.deepEqual(f.map((x) => x.direzione), ['ricevuta', 'emessa']);
  assert.equal(db.prepare('SELECT denominazione FROM fornitori WHERE piva = ?').get('09876543210').denominazione, 'Colorificio Valdarno Spa');
  const stati = db.prepare('SELECT descrizione, stato FROM righe ORDER BY id').all().map((x) => x.stato);
  assert.deepEqual(stati, ['da_assegnare', 'ignorata', 'assegnata', 'assegnata', 'assegnata']);
  const emRiga = db.prepare("SELECT a.commessa_id FROM assegnazioni a JOIN righe r ON r.id = a.riga_id JOIN fatture f ON f.id = r.fattura_id WHERE f.direzione = 'emessa'").get();
  assert.equal(emRiga.commessa_id, 2);
});

test('import doppio: nessun duplicato', () => {
  const db = preparaDb();
  importaFile(db, [{ nome: 'a.xml', xml: ricevuta }]);
  const esito = importaFile(db, [{ nome: 'a.xml', xml: ricevuta }]);
  assert.equal(esito.importate, 0);
  assert.equal(esito.duplicate, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM fatture').get().n, 1);
});

test('import: fattura di un\'altra ditta e file illeggibile vengono scartati con motivo', () => {
  const db = preparaDb();
  const altra = generaXml({ cedente: FORN, cessionario: { piva: '55555555555', denominazione: 'Altri' }, numero: '1', data: '2026-01-01', righe: [{ descrizione: 'x', importo: 1 }] });
  const esito = importaFile(db, [{ nome: 'x.xml', xml: altra }, { nome: 'rotto.p7m', errore: 'file firmato (.p7m) non leggibile' }]);
  assert.equal(esito.importate, 0);
  assert.equal(esito.scartate.length, 2);
  assert.match(esito.scartate[0].motivo, /non riguarda la ditta/);
});

test('import senza P.IVA ditta: errore chiaro', () => {
  const db = apriDb(':memory:');
  assert.throws(() => importaFile(db, []), /P\.IVA della ditta/);
});

test('riabbina: dopo aver aggiunto una parola chiave la riga in coda si assegna', () => {
  const db = preparaDb();
  importaFile(db, [{ nome: 'a.xml', xml: ricevuta }]);
  db.prepare("UPDATE commesse SET parole_chiave = 'via roma\ntrasporto' WHERE id = 1").run();
  assert.equal(riabbina(db), 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM righe WHERE stato = 'da_assegnare'").get().n, 0);
});
