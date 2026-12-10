'use strict';
/** Scheda cliente: dati di identificazione riportati negli attestati delle firme online. */
const test = require('node:test');
const assert = require('node:assert');
const { PW, prepara, avvia, browser } = require('./firme-aiuto');

prepara('firme-identificazione');
const auth = require('../src/auth');
const { Utenti } = require('../src/modelli');

let server; let base; let id;
test.before(async () => {
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  id = Number(Utenti.inserisci.run('anna@esempio.it', h, 'Anna Rossi', null, 'cliente').lastInsertRowid);
  ({ server, base } = await avvia());
});
test.after(() => server && server.close());

const campi = (extra) => ({ nome: 'Anna Rossi', email: 'anna@esempio.it', telefono: '', attivo: '1', ...extra });

test('lo studio registra data e documento di identificazione del cliente', async () => {
  const b = browser(base);
  await b.accedi('studio@esempio.it');
  const r = await b.post(`/studio/clienti/${id}`, campi({ identificato_il: '2026-11-05', documento_identita: 'C.I. n. CA12345XX' }), `/studio/clienti/${id}`);
  assert.strictEqual(r.status, 302);
  const u = Utenti.perId.get(id);
  assert.strictEqual(u.identificato_il, '2026-11-05');
  assert.strictEqual(u.documento_identita, 'C.I. n. CA12345XX');
  assert.match((await b.go(`/studio/clienti/${id}`)).text, /CA12345XX/);
});

test('data in formato non valido o campi vuoti: salvati come vuoti', async () => {
  const b = browser(base);
  await b.accedi('studio@esempio.it');
  await b.post(`/studio/clienti/${id}`, campi({ identificato_il: '05/11/2026', documento_identita: '' }), `/studio/clienti/${id}`);
  const u = Utenti.perId.get(id);
  assert.strictEqual(u.identificato_il, null);
  assert.strictEqual(u.documento_identita, null);
});
