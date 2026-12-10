'use strict';
/** Firme online: richieste di approvazione, codici, registrazione delle firme (modulo src/firme.js). */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PW, PDF, prepara, scrivi } = require('./firme-aiuto');

prepara('firme');
const auth = require('../src/auth');
const db = require('../src/db');
const firme = require('../src/firme');
const { Utenti, Lavori, Pratiche } = require('../src/modelli');

const T01 = "Presentazione/Tavola 01 - Pianta d'insieme.pdf";
const ELAB = 'Presentazione/Elaborato planimetrico.pdf';
const ids = {};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function lavoro(codice, cartella) {
  const id = Number(Lavori.inserisci.run({ codice, titolo: `Lavoro ${codice}`, descrizione: null, indirizzo: 'Via Roma 1', stato: 'In corso', cartella, data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid);
  Lavori.impostaFirme.run(1, id);
  return id;
}
function pratica(lavoroId, cartella) {
  Pratiche.inserisci.run(lavoroId, cartella, 'In preparazione', 1, 0);
  return Pratiche.perLavoro.all(lavoroId).find((p) => p.cartella === cartella).id;
}
const L = (id) => Lavori.perId.get(id);
function collega(lavoroId, utenteId, ruolo = 'proprietario') {
  Lavori.aggiungiCliente.run(lavoroId, utenteId);
  db.prepare('UPDATE lavori_clienti SET ruolo = ? WHERE lavoro_id = ? AND utente_id = ?').run(ruolo, lavoroId, utenteId);
}

test.before(async () => {
  const h = await auth.hashPassword(PW);
  const u = (email, nome, attivo = 1) => {
    const id = Number(Utenti.inserisci.run(email, h, nome, null, 'cliente').lastInsertRowid);
    if (!attivo) db.prepare('UPDATE utenti SET attivo = 0 WHERE id = ?').run(id);
    return id;
  };
  ids.anna = u('anna@esempio.it', 'Anna Rossi');
  ids.carlo = u('carlo@esempio.it', 'Carlo Rossi');
  ids.dario = u('dario@agenzia.it', 'Dario Agenzia');
  ids.elena = u('elena@esempio.it', 'Elena Rossi', 0);
  ids.A = lavoro('A-1', 'A-1 Rossi');
  ids.B = lavoro('B-1', 'B-1 Rossi');
  ids.vuoto = lavoro('V-1', 'V-1 Vuoto');
  for (const [l, c] of [[ids.A, 'CILA'], [ids.A, 'DOCFA'], [ids.B, 'SCIA'], [ids.vuoto, 'CILA']]) ids[`${l}|${c}`] = pratica(l, c);
  ids.cila = ids[`${ids.A}|CILA`]; ids.docfa = ids[`${ids.A}|DOCFA`]; ids.scia = ids[`${ids.B}|SCIA`];
  collega(ids.A, ids.anna); collega(ids.A, ids.carlo); collega(ids.A, ids.dario, 'agenzia'); collega(ids.A, ids.elena);
  collega(ids.B, ids.anna);
  scrivi(`A-1 Rossi/CILA/${T01}`, PDF('tavola 01'));
  scrivi(`A-1 Rossi/DOCFA/${ELAB}`, PDF('elaborato'));
  scrivi('A-1 Rossi/CILA/Presentazione/Procura.pdf', PDF('procura'));
  scrivi('A-1 Rossi/CILA/privato.pdf', PDF('privato'));
  scrivi('B-1 Rossi/SCIA/Presentazione/Relazione.pdf', PDF('relazione'));
  scrivi('V-1 Vuoto/CILA/Presentazione/Tavola.pdf', PDF('v'));
});

// ---------- Task 2: richieste ----------
test('impronta di un file noto', async () => {
  const buf = PDF('noto');
  const f = scrivi('prove/noto.pdf', buf);
  assert.strictEqual(await firme.impronta(f), sha(buf));
});

test('impronta di un file da 30 MB', async () => {
  const buf = Buffer.alloc(30 * 1024 * 1024, 7);
  const f = scrivi('prove/grande.bin', buf);
  assert.strictEqual(await firme.impronta(f), sha(buf));
  fs.rmSync(f);
});

test('richiesta con file di due pratiche: impronte salvate e firmatari solo proprietari attivi', async () => {
  const r = await firme.creaRichiesta(L(ids.A), 'Elaborati CILA e DOCFA', [{ praticaId: ids.cila, percorso: T01 }, { praticaId: ids.docfa, percorso: ELAB }]);
  assert.ok(r.ok, r.motivo);
  const ric = firme.richiesteLavoro(ids.A).find((x) => x.id === r.id);
  assert.strictEqual(ric.stato, 'aperta');
  assert.strictEqual(ric.titolo, 'Elaborati CILA e DOCFA');
  assert.deepStrictEqual(ric.file.map((f) => [f.pratica_cartella, f.percorso, f.nome, f.sha256]), [
    ['CILA', T01, "Tavola 01 - Pianta d'insieme.pdf", sha(PDF('tavola 01'))],
    ['DOCFA', ELAB, 'Elaborato planimetrico.pdf', sha(PDF('elaborato'))],
  ]);
  assert.deepStrictEqual(ric.firmatari.map((f) => [f.nome, f.email, f.firma_id]), [['Anna Rossi', 'anna@esempio.it', null], ['Carlo Rossi', 'carlo@esempio.it', null]]);
});

test('file non firmabili rifiutati', async () => {
  const prova = (file) => firme.creaRichiesta(L(ids.A), 'Prova', file);
  let r = await prova([{ praticaId: ids.cila, percorso: 'Presentazione/Procura.pdf' }]);
  assert.strictEqual(r.ok, false); assert.match(r.motivo, /procura/i);
  r = await prova([{ praticaId: ids.cila, percorso: 'privato.pdf' }]);
  assert.strictEqual(r.ok, false); assert.match(r.motivo, /non è visibile al cliente/);
  r = await prova([{ praticaId: ids.cila, percorso: '../../etc/passwd' }]);
  assert.strictEqual(r.ok, false);
  r = await prova([]);
  assert.strictEqual(r.ok, false);
  r = await prova([{ praticaId: ids.scia, percorso: 'Presentazione/Relazione.pdf' }]);
  assert.strictEqual(r.ok, false);
  r = await firme.creaRichiesta(L(ids.A), '', [{ praticaId: ids.cila, percorso: T01 }]);
  assert.strictEqual(r.ok, false);
});

test('lavoro senza proprietari attivi', async () => {
  const r = await firme.creaRichiesta(L(ids.vuoto), 'Prova', [{ praticaId: ids[`${ids.vuoto}|CILA`], percorso: 'Presentazione/Tavola.pdf' }]);
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /nessun proprietario/i);
});

test('funzione spenta sul lavoro', async () => {
  Lavori.impostaFirme.run(0, ids.A);
  try {
    const r = await firme.creaRichiesta(L(ids.A), 'Prova', [{ praticaId: ids.cila, percorso: T01 }]);
    assert.strictEqual(r.ok, false);
    assert.match(r.motivo, /non attiv/i);
  } finally { Lavori.impostaFirme.run(1, ids.A); }
});

test('annulla una richiesta aperta', async () => {
  const r = await firme.creaRichiesta(L(ids.A), 'Da annullare', [{ praticaId: ids.cila, percorso: T01 }]);
  assert.strictEqual(firme.annulla(ids.A, r.id), true);
  const ric = firme.richiesteLavoro(ids.A).find((x) => x.id === r.id);
  assert.strictEqual(ric.stato, 'annullata');
  assert.ok(ric.chiuso_il);
  assert.strictEqual(firme.annulla(ids.B, r.id), false, 'non si annulla dal lavoro sbagliato');
});


// ---------- Task 3: codice OTP ----------
const utente = (id) => Utenti.perId.get(id);
async function nuovaRichiesta(lavoroId = ids.A, titolo = 'Richiesta', file = [{ praticaId: ids.cila, percorso: T01 }]) {
  const r = await firme.creaRichiesta(L(lavoroId), titolo, file);
  assert.ok(r.ok, r.motivo);
  return r.id;
}
let orologio = Date.now();
firme._ora = () => orologio;
const avanza = (ms) => { orologio += ms; };
const MIN = 60 * 1000;

test('codice di 6 cifre, valido', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  const c = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  assert.ok(c.ok, c.motivo);
  assert.match(c.codice, /^\d{6}$/);
  assert.ok(firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], c.codice).ok);
});

test('codice scaduto dopo 10 minuti', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  const c = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  avanza(10 * MIN + 1000);
  const v = firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], c.codice);
  assert.strictEqual(v.ok, false);
  assert.match(v.motivo, /scadut/);
});

test('cinque errori annullano il codice', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  const c = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  const sbagliato = c.codice === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.strictEqual(firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], sbagliato).ok, false);
  const v = firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], c.codice);
  assert.strictEqual(v.ok, false);
  assert.match(v.motivo, /richiedine uno nuovo/);
});

test('un nuovo codice al massimo ogni minuto', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  const c1 = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  avanza(30 * 1000);
  const c2 = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  assert.strictEqual(c2.ok, false);
  assert.match(c2.motivo, /attendi un minuto/);
  avanza(31 * 1000);
  const c3 = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  assert.ok(c3.ok);
  if (c1.codice !== c3.codice) assert.strictEqual(firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], c1.codice).ok, false);
  assert.ok(firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], c3.codice).ok);
});

test('codice legato a sessione e richieste', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  const r2 = await nuovaRichiesta(ids.B, 'SCIA', [{ praticaId: ids.scia, percorso: 'Presentazione/Relazione.pdf' }]);
  const c = firme.creaCodice(utente(ids.anna), 'sess-1', [r1, r2]);
  assert.ok(c.ok, c.motivo);
  assert.strictEqual(firme.verificaCodice(utente(ids.anna), 'sess-2', [r1, r2], c.codice).ok, false);
  assert.strictEqual(firme.verificaCodice(utente(ids.anna), 'sess-1', [r1], c.codice).ok, false);
  assert.ok(firme.verificaCodice(utente(ids.anna), 'sess-1', [r2, r1], c.codice).ok);
});

test('solo i firmatari ricevono un codice', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  assert.strictEqual(firme.creaCodice(utente(ids.dario), 'sess-d', [r1]).ok, false);
  assert.strictEqual(firme.creaCodice(utente(ids.anna), 'sess-1', []).ok, false);
  firme.annulla(ids.A, r1);
  assert.strictEqual(firme.creaCodice(utente(ids.anna), 'sess-1', [r1]).ok, false, 'richiesta annullata');
});

test('nessun codice in chiaro nel database', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta();
  const c = firme.creaCodice(utente(ids.anna), 'sess-1', [r1]);
  const righe = db.prepare('SELECT * FROM otp_firma').all();
  assert.ok(righe.length);
  for (const r of righe) for (const v of Object.values(r)) assert.notStrictEqual(String(v), c.codice, 'codice in chiaro');
});
