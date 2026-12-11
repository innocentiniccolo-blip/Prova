'use strict';
/** Pannello dello studio: firme online del lavoro (interruttore, richieste, stato, attestati). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { PW, PDF, prepara, avvia, browser, scrivi } = require('./firme-aiuto');

prepara('firme-studio');
const auth = require('../src/auth');
const posta = require('../src/posta');
const db = require('../src/db');
const firme = require('../src/firme');
const { Utenti, Lavori, Pratiche } = require('../src/modelli');

let server; let base; let lavoroA; let lavoroB; const ids = {};
const T01 = "Presentazione/Tavola 01 - Pianta d'insieme.pdf";
const ELAB = 'Presentazione/Elaborato planimetrico.pdf';
const inviate = [];
test.before(async () => {
  posta.invia = async (m) => { inviate.push(m); return true; };
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  lavoroA = Number(Lavori.inserisci.run({ codice: 'A-1', titolo: 'Lavoro di Anna', descrizione: null, indirizzo: 'Via Roma 1, Montevarchi', stato: 'In corso', cartella: 'A-1 Anna', data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid);
  lavoroB = Number(Lavori.inserisci.run({ codice: 'B-1', titolo: 'Altro lavoro', descrizione: null, indirizzo: 'Via Roma 1', stato: 'In corso', cartella: 'B-1 Altro', data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid);
  for (const [email, nome] of [['anna@esempio.it', 'Anna Rossi'], ['carlo@esempio.it', 'Carlo Rossi']]) {
    const id = Number(Utenti.inserisci.run(email, h, nome, null, 'cliente').lastInsertRowid); Utenti.identificazione.run('2026-11-05', 'C.I. n. CA12345XX', id);
    Utenti.segnaInformativa.run(id);
    Lavori.aggiungiCliente.run(lavoroA, id);
    ids[nome.split(' ')[0].toLowerCase()] = id;
  }
  Pratiche.inserisci.run(lavoroA, 'CILA', 'In preparazione', 1, 0);
  Pratiche.inserisci.run(lavoroA, 'DOCFA', 'In preparazione', 1, 0);
  for (const p of Pratiche.perLavoro.all(lavoroA)) ids[p.cartella] = p.id;
  scrivi(`A-1 Anna/CILA/${T01}`, PDF('t01'));
  scrivi(`A-1 Anna/DOCFA/${ELAB}`, PDF('elab'));
  scrivi('A-1 Anna/CILA/Presentazione/Procura speciale.pdf', PDF('procura'));
  scrivi('A-1 Anna/CILA/privato.pdf', PDF('privato'));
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

const pagina = () => `/studio/lavori/${lavoroA}`;
async function studio() { const b = browser(base); await b.accedi('studio@esempio.it'); return b; }

test("lo studio crea una richiesta da due pratiche e i proprietari ricevono l'email", async () => {
  Lavori.impostaFirme.run(1, lavoroA);
  const b = await studio();
  const prima = inviate.length;
  const r = await b.post(`${pagina()}/firme`, { titolo: 'Elaborati CILA e DOCFA', file: [`${ids.CILA}|${T01}`, `${ids.DOCFA}|${ELAB}`], email: '1' }, pagina());
  assert.strictEqual(r.status, 302);
  assert.strictEqual(r.loc, pagina());
  await new Promise((x) => setTimeout(x, 30));
  const nuove = inviate.slice(prima);
  assert.deepStrictEqual(nuove.map((m) => m.a).sort(), ['anna@esempio.it', 'carlo@esempio.it']);
  for (const m of nuove) assert.match(m.testo, /\/area\/firme/);
  const t = (await b.go(pagina())).text;
  assert.match(t, /Elaborati CILA e DOCFA/);
  assert.match(t, /in attesa/);
});

test('il modulo non propone file privati o sensibili', async () => {
  const b = await studio();
  const t = (await b.go(pagina())).text;
  const sezione = t.slice(t.indexOf('id="firme"'), t.indexOf('id="sicurezza"'));
  assert.match(sezione, /Tavola 01/);
  assert.doesNotMatch(sezione, /name="file" value="[^"]*Procura/);
  assert.doesNotMatch(sezione, /name="file" value="[^"]*privato/);
});

test("file cambiato dopo la firma: avviso e nuova richiesta solo per quel file", async () => {
  const r = await firme.creaRichiesta(Lavori.perId.get(lavoroA), 'Da firmare', [{ praticaId: ids.CILA, percorso: T01 }, { praticaId: ids.DOCFA, percorso: ELAB }]);
  for (const f of firme.richiesta(r.id).file) await firme.registraApertura(Utenti.perId.get(ids.anna), r.id, f.pratica_id, f.percorso, '1.1.1.1');
  const c = firme.creaCodice(Utenti.perId.get(ids.anna), 's', [r.id]);
  const e = await firme.firma({ utente: Utenti.perId.get(ids.anna), sessionId: 's', richiesteIds: [r.id], codice: c.codice, ip: '1.1.1.1', userAgent: 'x' }, { creaPdf: async () => Buffer.from('%PDF') });
  assert.ok(e.ok, e.motivo);
  ids.firma = e.firme[0].id;
  scrivi(`A-1 Anna/DOCFA/${ELAB}`, PDF('elab modificato'));
  const b = await studio();
  assert.match((await b.go(pagina())).text, /modificato dopo l&#39;approvazione|modificato dopo l'approvazione/);
  const prima = firme.richiesteLavoro(lavoroA).length;
  await b.post(`${pagina()}/firme/${ids.firma}/rifai`, {}, pagina());
  const tutte = firme.richiesteLavoro(lavoroA);
  assert.strictEqual(tutte.length, prima + 1);
  assert.strictEqual(tutte[0].titolo, 'Da firmare (aggiornati)');
  assert.deepStrictEqual(tutte[0].file.map((f) => f.percorso), [ELAB]);
});

test('attestato scaricabile solo dal lavoro giusto', async () => {
  fs.mkdirSync(require('node:path').dirname(firme.percorsoAttestato(firme.firmaPerId(ids.firma))), { recursive: true });
  const b = await studio();
  assert.strictEqual((await b.go(`${pagina()}/firme/attestati/${ids.firma}`)).status, 200);
  assert.strictEqual((await b.go(`/studio/lavori/${lavoroB}/firme/attestati/${ids.firma}`)).status, 404);
});

test('richiesta annullata e richiesta da rifare compare in "Da fare"', async () => {
  const r = await firme.creaRichiesta(Lavori.perId.get(lavoroA), 'Con problema', [{ praticaId: ids.CILA, percorso: T01 }]);
  firme.segnalaProblema(Utenti.perId.get(ids.carlo), r.id, 'Manca una quota');
  const b = await studio();
  const t = (await b.go(pagina())).text;
  assert.match(t, /Manca una quota/);
  assert.match(t, /richiesta di approvazione da rifare o con problema segnalato|richieste di approvazione da rifare/);
  await b.post(`${pagina()}/firme/${r.id}/annulla`, {}, pagina());
  assert.strictEqual(firme.richiesta(r.id).stato, 'annullata');
});

test("richiesta non creata: il motivo appare in cima alla pagina del lavoro", async () => {
  Lavori.impostaFirme.run(1, lavoroA);
  const b = await studio();
  const r = await b.post(`${pagina()}/firme`, { titolo: '', file: [`${ids.CILA}|${T01}`], email: '1' }, pagina());
  assert.strictEqual(r.status, 302);
  const dopo = await b.go(r.loc);
  assert.match(dopo.text, /Indica un titolo per la richiesta/);
});
