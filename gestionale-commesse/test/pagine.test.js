'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const AdmZip = require('adm-zip');
const { avvia } = require('./helper');
const { generaXml } = require('../src/import/genera-xml');
const { assegnaRiga } = require('../src/assegnazioni');

const PAGINE = ['/', '/?vista=commesse', '/?vista=anno&anno=2025', '/commesse', '/commesse/nuova', '/fatture', '/fatture/coda', '/fatture/archivio',
  '/ore', '/ore/dipendenti', '/ore/conguagli', '/costi-generali', '/costi-generali/nuovo', '/subappaltatori', '/subappaltatori/fornitori',
  '/crediti', '/impostazioni', '/guida'];

test('tutte le pagine rispondono da loggato', async () => {
  const t = await avvia();
  await t.accedi();
  for (const p of PAGINE) {
    const r = await t.req('GET', p);
    assert.equal(r.status, 200, `${p} → ${r.status}\n${r.testo.slice(0, 500)}`);
  }
  await t.chiudi();
});

test('tutte le pagine rispondono anche con i dati di esempio', async () => {
  const t = await avvia();
  await t.accedi();
  const r = await t.req('POST', '/impostazioni/esempio', {});
  assert.equal(r.status, 302);
  assert.ok(t.db.prepare('SELECT COUNT(*) n FROM commesse').get().n >= 4);
  const pagine = [...PAGINE];
  for (const tab of ['commesse', 'fatture', 'subappaltatori/fornitori', 'crediti', 'costi-generali']) {
    for (const m of (await t.req('GET', `/${tab}`)).testo.matchAll(new RegExp(`href="(/${tab.split('/')[0]}/\\d+)"`, 'g'))) pagine.push(m[1]);
  }
  const fid = t.db.prepare('SELECT id FROM fatture LIMIT 1').get().id;
  pagine.push(`/fatture/${fid}`);
  const sid = t.db.prepare("SELECT id FROM fornitori WHERE tipo = 'subappaltatore' LIMIT 1").get().id;
  pagine.push(`/subappaltatori/${sid}`);
  for (const p of new Set(pagine)) {
    const x = await t.req('GET', p);
    assert.equal(x.status, 200, `${p} → ${x.status}\n${x.testo.slice(0, 500)}`);
  }
  await t.chiudi();
});

test('crea commessa: codice automatico e parole chiave dall\'indirizzo', async () => {
  const t = await avvia();
  await t.accedi();
  const r = await t.req('POST', '/commesse', { nome: 'Tinteggiatura condominio', cliente: 'Cond. Le Querce', indirizzo: 'Via Roma 12, Montevarchi', parole_chiave: '', stato: 'attiva', preventivo: '12.500,00', data_inizio: '2026-03-01' });
  assert.equal(r.status, 302);
  const c = t.db.prepare('SELECT * FROM commesse').get();
  assert.match(c.codice, /^\d{4}-001$/);
  assert.equal(c.preventivo, 12500);
  assert.equal(c.parole_chiave, 'via roma');
  await t.chiudi();
});

test('upload zip Aruba: fatture importate e righe senza cantiere in coda', async () => {
  const t = await avvia();
  await t.accedi();
  await t.req('POST', '/impostazioni', { ragione_sociale: 'Edil Pittura Srl', piva_ditta: '01234567890', cf_ditta: '', metodo_generali: 'ore' });
  await t.req('POST', '/commesse', { nome: 'Rossi', indirizzo: 'Via Roma 12', parole_chiave: 'via roma', stato: 'attiva', preventivo: '1000' });
  const zip = new AdmZip();
  zip.addFile('IT1_001.xml', Buffer.from(generaXml({ cedente: { piva: '09876543210', denominazione: 'Colorificio' }, cessionario: { piva: '01234567890', denominazione: 'Edil' },
    numero: '7', data: '2026-04-02', righe: [{ descrizione: 'Pittura via Roma', importo: 100 }, { descrizione: 'Pennelli', importo: 12 }] })));
  const fd = new FormData();
  fd.append('file', new Blob([zip.toBuffer()]), 'export.zip');
  const r = await t.req('POST', '/fatture/importa', fd);
  assert.equal(r.status, 302);
  const pag = await t.req('GET', '/fatture');
  assert.match(pag.testo, /1 fattur/);
  const coda = await t.req('GET', '/fatture/coda');
  assert.match(coda.testo, /Pennelli/);
  assert.doesNotMatch(coda.testo, /Pittura via Roma/);
  await t.chiudi();
});

test('assegnaRiga: divisione su due commesse, poi costi generali', async () => {
  const t = await avvia();
  const db = t.db;
  db.prepare("INSERT INTO commesse (id, codice, nome) VALUES (1, 'A', 'A'), (2, 'B', 'B')").run();
  db.prepare("INSERT INTO fatture (id, direzione, piva_controparte, denominazione, numero, data) VALUES (1, 'ricevuta', '1', 'Forn', '1', '2026-05-20')").run();
  db.prepare("INSERT INTO righe (id, fattura_id, descrizione, importo) VALUES (1, 1, 'Gasolio furgone', 200)").run();
  assegnaRiga(db, 1, { stato: 'assegnata', quote: [{ commessa_id: 1, quota: 0.6 }, { commessa_id: 2, quota: 0.4 }] });
  assert.deepEqual(db.prepare('SELECT commessa_id, quota FROM assegnazioni ORDER BY commessa_id').all().map((x) => [x.commessa_id, x.quota]), [[1, 0.6], [2, 0.4]]);
  assegnaRiga(db, 1, { stato: 'generale', metodo: 'ore' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM assegnazioni').get().n, 0);
  const g = db.prepare('SELECT * FROM costi_generali').get();
  assert.equal(g.importo, 200);
  assert.equal(g.data_da, '2026-05-01');
  assert.equal(g.data_a, '2026-05-31');
  assert.equal(db.prepare('SELECT stato FROM righe').get().stato, 'generale');
  assegnaRiga(db, 1, { stato: 'da_assegnare' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM costi_generali').get().n, 0);
  await t.chiudi();
});

test('griglia ore: salva, aggiorna e cancella con zero', async () => {
  const t = await avvia();
  await t.accedi();
  t.db.prepare("INSERT INTO commesse (id, codice, nome, stato) VALUES (1, 'A', 'A', 'attiva')").run();
  t.db.prepare("INSERT INTO dipendenti (id, nome, costo_orario) VALUES (1, 'Marco', 28)").run();
  await t.req('POST', '/ore?settimana=2026-03-02&dipendente=1', { 'ore[c1][2026-03-02]': '8', 'ore[c1][2026-03-03]': '7,5' });
  assert.equal(t.db.prepare('SELECT SUM(ore) s FROM ore').get().s, 15.5);
  await t.req('POST', '/ore?settimana=2026-03-02&dipendente=1', { 'ore[c1][2026-03-02]': '6', 'ore[c1][2026-03-03]': '' });
  assert.equal(t.db.prepare('SELECT SUM(ore) s FROM ore').get().s, 6);
  await t.chiudi();
});

test('costo generale con percentuali manuali salvato per commessa giusta', async () => {
  const t = await avvia();
  await t.accedi();
  t.db.prepare("INSERT INTO commesse (id, codice, nome, stato) VALUES (5, 'A', 'A', 'attiva'), (9, 'B', 'B', 'attiva')").run();
  await t.req('POST', '/costi-generali', { descrizione: 'Furgone', importo: '1000', data_da: '2026-01-01', data_a: '2026-12-31', metodo: 'manuale', 'perc[c9]': '75', 'perc[c5]': '25' });
  assert.deepEqual(t.db.prepare('SELECT commessa_id, percentuale FROM quote_manuali ORDER BY commessa_id').all().map((x) => [x.commessa_id, x.percentuale]), [[5, 25], [9, 75]]);
  await t.chiudi();
});

test('conguaglio cedolino salvato sul dipendente giusto', async () => {
  const t = await avvia();
  await t.accedi();
  t.db.prepare("INSERT INTO dipendenti (id, nome, costo_orario) VALUES (3, 'Ion', 28)").run();
  await t.req('POST', '/ore/conguagli', { anno: '2026', 'costo[d3][2026-03]': '2.150,50' });
  assert.deepEqual({ ...t.db.prepare('SELECT dipendente_id, mese, costo_reale FROM conguagli').get() }, { dipendente_id: 3, mese: '2026-03', costo_reale: 2150.5 });
  await t.chiudi();
});

test('una riga di fattura emessa non può finire nei costi generali', async () => {
  const t = await avvia();
  await t.accedi();
  t.db.prepare("INSERT INTO fatture (id, direzione, piva_controparte, denominazione, numero, data) VALUES (1, 'emessa', '9', 'Cliente', '1', '2026-05-20')").run();
  t.db.prepare("INSERT INTO righe (id, fattura_id, descrizione, importo) VALUES (1, 1, 'SAL 1', 5000)").run();
  await t.req('POST', '/fatture/coda', { righe: '1', azione: 'generale' });
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM costi_generali').get().n, 0);
  assert.equal(t.db.prepare('SELECT stato FROM righe').get().stato, 'da_assegnare');
  assert.match((await t.req('GET', '/fatture/coda')).testo, /ricav/);
  await t.chiudi();
});
