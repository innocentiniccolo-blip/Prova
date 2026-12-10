'use strict';
/** Firme online: conservazione per 10 anni, eliminazioni bloccate, informativa aggiornata. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { PW, PDF, prepara, avvia, browser, scrivi } = require('./firme-aiuto');

prepara('firme-conservazione');
const auth = require('../src/auth');
const db = require('../src/db');
const firme = require('../src/firme');
const informativa = require('../src/informativa');
const { Utenti, Lavori, Pratiche } = require('../src/modelli');

let server; let base; const ids = {};
const T = 'Presentazione/Tavola.pdf';

async function firmaDi(utenteId, lavoroId, praticaId) {
  const r = await firme.creaRichiesta(Lavori.perId.get(lavoroId), 'Elaborati', [{ praticaId, percorso: T }]);
  assert.ok(r.ok, r.motivo);
  const u = Utenti.perId.get(utenteId);
  for (const f of firme.richiesta(r.id).file) await firme.registraApertura(u, r.id, f.pratica_id, f.percorso, '1.1.1.1');
  const c = firme.creaCodice(u, `s${utenteId}-${r.id}`, [r.id]);
  db.prepare('UPDATE otp_firma SET creato = creato - 120000').run(); // per i codici successivi dello stesso utente
  const e = await firme.firma({ utente: u, sessionId: `s${utenteId}-${r.id}`, richiesteIds: [r.id], codice: c.codice, ip: '1.1.1.1', userAgent: 'x' }, { creaPdf: async () => Buffer.from('%PDF-prova') });
  assert.ok(e.ok, e.motivo);
  return firme.firmaPerId(e.firme[0].id);
}

test.before(async () => {
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  const u = (email, nome) => { const id = Number(Utenti.inserisci.run(email, h, nome, null, 'cliente').lastInsertRowid); Utenti.segnaInformativa.run(id); Utenti.identificazione.run('2026-11-05', 'C.I. n. CA12345XX', id); return id; };
  ids.anna = u('anna@esempio.it', 'Anna'); ids.bruno = u('bruno@esempio.it', 'Bruno'); ids.zoe = u('zoe@esempio.it', 'Zoe');
  const lav = (codice) => { const id = Number(Lavori.inserisci.run({ codice, titolo: codice, descrizione: null, indirizzo: 'Via Roma 1', stato: 'In corso', cartella: codice, data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid); Lavori.impostaFirme.run(1, id); return id; };
  ids.A = lav('A-1'); ids.Z = lav('Z-1');
  Lavori.aggiungiCliente.run(ids.A, ids.anna); Lavori.aggiungiCliente.run(ids.A, ids.bruno);
  Pratiche.inserisci.run(ids.A, 'CILA', 'In preparazione', 1, 0);
  ids.cila = Pratiche.perLavoro.all(ids.A)[0].id;
  scrivi(`A-1/CILA/${T}`, PDF('t'));
  ids.firma = await firmaDi(ids.anna, ids.A, ids.cila);
  ({ server, base } = await avvia());
});
test.after(() => server && server.close());
async function studio() { const b = browser(base); await b.accedi('studio@esempio.it'); return b; }

test('non si elimina un lavoro con firme', async () => {
  const b = await studio();
  const r = await b.invia(`/studio/lavori/${ids.A}/elimina`, {}, `/studio/lavori/${ids.A}`);
  assert.ok(Lavori.perId.get(ids.A), 'il lavoro esiste ancora');
  assert.match(r.pagina, /attestati/);
});

test('non si elimina un cliente con firme, ma si può disattivare', async () => {
  const b = await studio();
  await b.post(`/studio/clienti/${ids.anna}/elimina`, {}, `/studio/clienti/${ids.anna}`);
  assert.ok(Utenti.perId.get(ids.anna), 'il cliente esiste ancora');
  await b.post(`/studio/clienti/${ids.anna}`, { nome: 'Anna', email: 'anna@esempio.it', telefono: '' }, `/studio/clienti/${ids.anna}`);
  assert.strictEqual(Utenti.perId.get(ids.anna).attivo, 0);
  assert.ok(firme.firmaPerId(ids.firma.id));
});

test('lavoro e cliente senza firme si eliminano come prima', async () => {
  const b = await studio();
  await b.post(`/studio/lavori/${ids.Z}/elimina`, {}, `/studio/lavori/${ids.Z}`);
  assert.strictEqual(Lavori.perId.get(ids.Z), undefined);
  await b.post(`/studio/clienti/${ids.zoe}/elimina`, {}, `/studio/clienti/${ids.zoe}`);
  assert.strictEqual(Utenti.perId.get(ids.zoe), undefined);
});

test('pulizia dopo 10 anni: le firme più vecchie spariscono con il loro attestato', async () => {
  const vecchia = await firmaDi(ids.bruno, ids.A, ids.cila);
  const recente = await firmaDi(ids.bruno, ids.A, ids.cila);
  const giorno = 24 * 60 * 60 * 1000;
  const anni = (n, extra = 0) => new Date(Date.now() - n * 365.25 * giorno - extra).toISOString();
  db.prepare('UPDATE firme SET firmato_il = ? WHERE id = ?').run(anni(10, 2 * giorno), vecchia.id);
  db.prepare('UPDATE firme SET firmato_il = ? WHERE id = ?').run(anni(9), recente.id);
  const fileVecchio = firme.percorsoAttestato(vecchia);
  assert.ok(fs.existsSync(fileVecchio));
  require('../src/pulizia').esegui();
  assert.strictEqual(firme.firmaPerId(vecchia.id), undefined);
  assert.ok(!fs.existsSync(fileVecchio));
  assert.ok(firme.firmaPerId(recente.id));
  assert.ok(fs.existsSync(firme.percorsoAttestato(recente)));
  assert.ok(firme.firmaPerId(ids.firma.id));
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM firme_file WHERE firma_id = ?').get(vecchia.id).n, 0);
});

test('informativa aggiornata con le firme online', async () => {
  const t = (await browser(base).go('/privacy')).text;
  assert.match(t, /firma/i);
  assert.match(t, /10 anni dalla firma/);
  assert.ok(informativa.daLeggere({ informativa_il: '2026-12-09 08:00:00' }), 'chi aveva letto la versione precedente deve rileggerla');
});

test('eliminando un lavoro senza firme si cancellano anche le sue richieste', async () => {
  const id = Number(Lavori.inserisci.run({ codice: 'R-1', titolo: 'R-1', descrizione: null, indirizzo: 'Via Roma 1', stato: 'In corso', cartella: 'R-1', data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid);
  Lavori.impostaFirme.run(1, id); Lavori.aggiungiCliente.run(id, ids.bruno);
  Pratiche.inserisci.run(id, 'CILA', 'In preparazione', 1, 0);
  scrivi(`R-1/CILA/${T}`, PDF('r'));
  const r = await firme.creaRichiesta(Lavori.perId.get(id), 'Da cancellare', [{ praticaId: Pratiche.perLavoro.all(id)[0].id, percorso: T }]);
  assert.ok(r.ok, r.motivo);
  const b = await studio();
  await b.post(`/studio/lavori/${id}/elimina`, {}, `/studio/lavori/${id}`);
  assert.strictEqual(Lavori.perId.get(id), undefined);
  assert.strictEqual(firme.richiesta(r.id), undefined);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM richieste_firma_file WHERE richiesta_id = ?').get(r.id).n, 0);
});
