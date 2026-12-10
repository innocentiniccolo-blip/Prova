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
    const id = Number(Utenti.inserisci.run(email, h, nome, null, 'cliente').lastInsertRowid); Utenti.identificazione.run('2026-11-05', 'C.I. n. CA12345XX', id);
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
/** Il firmatario apre tutti i file della richiesta (obbligatorio prima di approvare). */
async function apri(utenteId, rid) {
  for (const f of firme.richiesta(rid).file) {
    const a = await firme.registraApertura(utente(utenteId), rid, f.pratica_id, f.percorso, '198.51.100.4');
    assert.ok(a.ok, a.motivo);
  }
}
async function nuovaRichiesta(lavoroId = ids.A, titolo = 'Richiesta', file = [{ praticaId: ids.cila, percorso: T01 }], { aperta = true } = {}) {
  const r = await firme.creaRichiesta(L(lavoroId), titolo, file);
  assert.ok(r.ok, r.motivo);
  if (aperta) for (const u of firme.richiesta(r.id).firmatari) await apri(u.utente_id, r.id);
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

// ---------- Task 4: registrazione della firma ----------
const pdfFinto = async () => Buffer.from('%PDF-finto');
async function firmaCon(utenteId, rids, sess = `sess-${utenteId}`, extra = {}) {
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(utenteId), sess, rids);
  assert.ok(c.ok, c.motivo);
  return firme.firma({ utente: utente(utenteId), sessionId: sess, richiesteIds: rids, codice: c.codice, ip: '203.0.113.7', userAgent: 'Prova/1.0', ...extra }, { creaPdf: pdfFinto });
}

test('firma di due richieste di due lavori con un codice', async () => {
  const r1 = await nuovaRichiesta(ids.A, 'CILA');
  const r2 = await nuovaRichiesta(ids.B, 'SCIA', [{ praticaId: ids.scia, percorso: 'Presentazione/Relazione.pdf' }]);
  const esito = await firmaCon(ids.anna, [r1, r2]);
  assert.ok(esito.ok, esito.motivo);
  assert.strictEqual(esito.firme.length, 2);
  assert.deepStrictEqual(esito.firme.map((f) => f.lavoro_id).sort(), [ids.A, ids.B].sort());
  for (const f of esito.firme) {
    const firma = firme.firmaPerId(f.id);
    assert.strictEqual(firma.ip, '203.0.113.7');
    assert.strictEqual(firma.user_agent, 'Prova/1.0');
    assert.strictEqual(firma.email, 'anna@esempio.it');
    assert.strictEqual(firma.nome, 'Anna Rossi');
    assert.strictEqual(firma.dichiarazione, firme.DICHIARAZIONE);
    assert.match(firma.codice_rif, /^F-\d{4}-[0-9A-F]{8}$/);
    assert.ok(fs.existsSync(firme.percorsoAttestato(firma)));
    assert.strictEqual(path.dirname(firme.percorsoAttestato(firma)), path.join(process.env.DATI_DIR, 'attestati'));
    assert.strictEqual(firma.attestato_sha256, sha(Buffer.from('%PDF-finto')));
    const ric = firme.richiesta(firma.richieste[0].id);
    assert.deepStrictEqual(firma.file.map((x) => x.sha256), ric.file.map((x) => x.sha256));
  }
});

test('la richiesta è completa solo quando hanno firmato tutti i proprietari', async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Completa?');
  let esito = await firmaCon(ids.anna, [r1]);
  assert.ok(esito.ok);
  assert.strictEqual(firme.richiesta(r1).stato, 'aperta');
  assert.deepStrictEqual(esito.completate, []);
  esito = await firmaCon(ids.carlo, [r1]);
  assert.strictEqual(firme.richiesta(r1).stato, 'completa');
  assert.ok(firme.richiesta(r1).chiuso_il);
  assert.deepStrictEqual(esito.completate, [r1]);
});

test("file modificato dopo l'invio: la richiesta va rifatta, le altre si firmano", async () => {
  const f = scrivi('A-1 Rossi/DOCFA/Presentazione/Da cambiare.pdf', PDF('prima'));
  const r1 = await nuovaRichiesta(ids.A, 'Cambierà', [{ praticaId: ids.docfa, percorso: 'Presentazione/Da cambiare.pdf' }]);
  const r2 = await nuovaRichiesta(ids.A, 'Resta uguale');
  fs.writeFileSync(f, PDF('dopo'));
  const esito = await firmaCon(ids.anna, [r1, r2]);
  assert.ok(esito.ok);
  assert.strictEqual(firme.richiesta(r1).stato, 'da_rifare');
  assert.strictEqual(esito.daRifare.length, 1);
  assert.strictEqual(esito.daRifare[0].id, r1);
  assert.match(esito.daRifare[0].motivo, /modificat/);
  assert.strictEqual(esito.firme.length, 1);
  assert.deepStrictEqual(firme.firmaPerId(esito.firme[0].id).richieste.map((x) => x.id), [r2]);
});

test("file nascosto dopo l'invio", async () => {
  scrivi('A-1 Rossi/DOCFA/Presentazione/Da nascondere.pdf', PDF('nascosto'));
  const rel = 'Presentazione/Da nascondere.pdf';
  const r1 = await nuovaRichiesta(ids.A, 'Sarà nascosto', [{ praticaId: ids.docfa, percorso: rel }]);
  require('../src/pubblicati').nascondi(Pratiche.perId.get(ids.docfa, ids.A), rel);
  const esito = await firmaCon(ids.anna, [r1]);
  assert.strictEqual(firme.richiesta(r1).stato, 'da_rifare');
  assert.match(esito.daRifare[0].motivo, /non più visibile/);
  assert.strictEqual(esito.firme.length, 0);
});

test('doppio invio dello stesso codice: una sola firma', async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Doppio clic');
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(ids.anna), 'sess-dc', [r1]);
  const dati = { utente: utente(ids.anna), sessionId: 'sess-dc', richiesteIds: [r1], codice: c.codice, ip: '1.2.3.4', userAgent: 'x' };
  const esiti = await Promise.all([firme.firma(dati, { creaPdf: pdfFinto }), firme.firma(dati, { creaPdf: pdfFinto })]);
  assert.strictEqual(esiti.filter((e) => e.ok).length, 1);
  const n = db.prepare('SELECT COUNT(*) n FROM firme_richieste WHERE richiesta_id = ?').get(r1).n;
  assert.strictEqual(n, 1);
});

test('identificazione copiata nella firma', async () => {
  Utenti.identificazione.run('2026-11-05', 'C.I. n. CA12345XX', ids.anna);
  Utenti.identificazione.run('2026-11-06', 'C.I. n. CB99999YY', ids.carlo);
  const r1 = await nuovaRichiesta(ids.A, 'Identità');
  const ea = await firmaCon(ids.anna, [r1]);
  const ec = await firmaCon(ids.carlo, [r1]);
  const fa = firme.firmaPerId(ea.firme[0].id);
  const fc = firme.firmaPerId(ec.firme[0].id);
  assert.strictEqual(fa.identificato_il, '2026-11-05');
  assert.strictEqual(fa.documento_identita, 'C.I. n. CA12345XX');
  assert.strictEqual(fc.identificato_il, '2026-11-06');
  assert.strictEqual(fc.documento_identita, 'C.I. n. CB99999YY');
  assert.deepStrictEqual(firme.firmeUtente(ids.carlo).map((x) => x.id).includes(fc.id), true);
  assert.ok(firme.firmeLavoro(ids.A).some((x) => x.id === fa.id));
});

test('codice errato: nessuna firma', async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Errato');
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(ids.anna), 's', [r1]);
  const e = await firme.firma({ utente: utente(ids.anna), sessionId: 's', richiesteIds: [r1], codice: c.codice === '123456' ? '654321' : '123456', ip: 'x', userAgent: 'x' }, { creaPdf: pdfFinto });
  assert.strictEqual(e.ok, false);
  assert.strictEqual(firme.richiesta(r1).firmatari.find((f) => f.utente_id === ids.anna).firma_id, null);
});

// ---------- Correzioni dalla revisione finale ----------
test('richiesta annullata mentre il cliente firma: resta annullata e non viene firmata', async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Annullata durante la firma');
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(ids.anna), 'sess-gap', [r1]);
  const p = firme.firma({ utente: utente(ids.anna), sessionId: 'sess-gap', richiesteIds: [r1], codice: c.codice, ip: 'x', userAgent: 'x' }, { creaPdf: pdfFinto });
  assert.ok(firme.annulla(ids.A, r1)); // lo studio annulla mentre si ricalcolano le impronte
  const e = await p;
  assert.strictEqual(firme.richiesta(r1).stato, 'annullata');
  assert.strictEqual(e.firme.length, 0);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM firme_richieste WHERE richiesta_id = ?').get(r1).n, 0);
});

test("l'attestato riporta l'email a cui è partito il codice, anche se poi cambia", async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Email cambiata');
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(ids.carlo), 'sess-em', [r1]);
  db.prepare('UPDATE utenti SET email = ? WHERE id = ?').run('carlo.nuovo@esempio.it', ids.carlo);
  try {
    const e = await firme.firma({ utente: utente(ids.carlo), sessionId: 'sess-em', richiesteIds: [r1], codice: c.codice, ip: 'x', userAgent: 'x' }, { creaPdf: pdfFinto });
    assert.ok(e.ok, e.motivo);
    assert.strictEqual(firme.firmaPerId(e.firme[0].id).otp_email, 'carlo@esempio.it');
  } finally { db.prepare('UPDATE utenti SET email = ? WHERE id = ?').run('carlo@esempio.it', ids.carlo); }
});

test('le impronte per il confronto si ricalcolano solo se il file cambia', async () => {
  const f = scrivi('A-1 Rossi/CILA/Presentazione/Cache.pdf', PDF('cache'));
  const prima = firme.statistiche.letture;
  assert.strictEqual(await firme.improntaAttuale(f), sha(PDF('cache')));
  assert.strictEqual(await firme.improntaAttuale(f), sha(PDF('cache')));
  assert.strictEqual(firme.statistiche.letture - prima, 1);
  fs.writeFileSync(f, PDF('cache modificata, più lunga'));
  assert.strictEqual(await firme.improntaAttuale(f), sha(PDF('cache modificata, più lunga')));
  assert.strictEqual(firme.statistiche.letture - prima, 2);
});

// ---------- Apertura obbligatoria dei file ----------
test('senza aprire tutti i file niente codice', async () => {
  avanza(2 * MIN);
  const r1 = await nuovaRichiesta(ids.A, 'Da aprire', [{ praticaId: ids.cila, percorso: T01 }, { praticaId: ids.docfa, percorso: ELAB }], { aperta: false });
  let c = firme.creaCodice(utente(ids.anna), 's-ap', [r1]);
  assert.strictEqual(c.ok, false);
  assert.match(c.motivo, /Apri tutti gli elaborati/);
  assert.ok((await firme.registraApertura(utente(ids.anna), r1, ids.cila, T01, '1.2.3.4')).ok);
  assert.deepStrictEqual(firme.daAprire(ids.anna, r1).map((f) => f.percorso), [ELAB]);
  assert.strictEqual(firme.creaCodice(utente(ids.anna), 's-ap', [r1]).ok, false);
  assert.ok((await firme.registraApertura(utente(ids.anna), r1, ids.docfa, ELAB, '1.2.3.4')).ok);
  assert.deepStrictEqual(firme.daAprire(ids.anna, r1), []);
  c = firme.creaCodice(utente(ids.anna), 's-ap', [r1]);
  assert.ok(c.ok, c.motivo);
});

test("l'apertura vale solo per i firmatari e per i file della richiesta", async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Solo firmatari', undefined, { aperta: false });
  assert.strictEqual((await firme.registraApertura(utente(ids.dario), r1, ids.cila, T01, 'x')).ok, false);
  assert.strictEqual((await firme.registraApertura(utente(ids.anna), r1, ids.docfa, ELAB, 'x')).ok, false);
  assert.strictEqual((await firme.registraApertura(utente(ids.anna), r1, ids.cila, '../../etc/passwd', 'x')).ok, false);
  const a = await firme.registraApertura(utente(ids.anna), r1, ids.cila, T01, 'x');
  assert.ok(a.ok);
  assert.ok(fs.existsSync(a.abs));
});

test("se il file cambia dopo l'apertura, la versione aperta non vale per la firma", async () => {
  const f = scrivi('A-1 Rossi/DOCFA/Presentazione/Cambia dopo apertura.pdf', PDF('v1'));
  const rel = 'Presentazione/Cambia dopo apertura.pdf';
  const r1 = await nuovaRichiesta(ids.A, 'Cambia dopo apertura', [{ praticaId: ids.docfa, percorso: rel }]);
  fs.writeFileSync(f, PDF('v2'));
  await firme.registraApertura(utente(ids.anna), r1, ids.docfa, rel, 'x'); // riapre la versione nuova
  avanza(2 * MIN);
  assert.strictEqual(firme.creaCodice(utente(ids.anna), 's-v', [r1]).ok, false);
});

test("la firma riporta quando è stato aperto ogni file", async () => {
  const r1 = await nuovaRichiesta(ids.A, 'Con aperture');
  const e = await firmaCon(ids.carlo, [r1]);
  assert.ok(e.ok, e.motivo);
  const f = firme.firmaPerId(e.firme[0].id);
  assert.match(f.file[0].aperto_il, /^\d{4}-\d{2}-\d{2}T/);
  assert.strictEqual(f.file[0].aperto_ip, '198.51.100.4');
});
