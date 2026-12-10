'use strict';
/** Pannello dello studio: firme online del lavoro (interruttore, richieste, stato, attestati). */
const test = require('node:test');
const assert = require('node:assert');
const { PW, prepara, avvia, browser } = require('./firme-aiuto');

prepara('firme-studio');
const auth = require('../src/auth');
const posta = require('../src/posta');
const { Utenti, Lavori } = require('../src/modelli');

let server; let base; let lavoroA;
const inviate = [];
test.before(async () => {
  posta.invia = async (m) => { inviate.push(m); return true; };
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  lavoroA = Number(Lavori.inserisci.run({ codice: 'A-1', titolo: 'Lavoro di Anna', descrizione: null, indirizzo: 'Via Roma 1, Montevarchi', stato: 'In corso', cartella: 'A-1 Anna', data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid);
  ({ server, base } = await avvia());
});
test.after(() => server && server.close());

test('lo studio attiva e disattiva le firme online per un lavoro', async () => {
  const b = browser(base);
  await b.accedi('studio@esempio.it');
  const pagina = `/studio/lavori/${lavoroA}`;
  assert.strictEqual(Lavori.perId.get(lavoroA).firme, 0);
  const t = (await b.go(pagina)).text;
  assert.match(t, /id="firme"[\s\S]*Attiva per questo lavoro/);
  await b.post(`${pagina}/firme/attiva`, { attiva: '1' }, pagina);
  assert.strictEqual(Lavori.perId.get(lavoroA).firme, 1);
  await b.post(`${pagina}/firme/attiva`, { attiva: '0' }, pagina);
  assert.strictEqual(Lavori.perId.get(lavoroA).firme, 0);
  const r = await b.post(`${pagina}/firme/attiva`, { attiva: '1', _csrf: 'sbagliato' });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(Lavori.perId.get(lavoroA).firme, 0);
});
