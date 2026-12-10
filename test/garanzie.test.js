'use strict';
/** Garanzie delle firme online: identificazione obbligatoria, email con attestato e tavole archiviate, verifica pubblica. */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PW, PDF, prepara, scrivi, avvia, browser } = require('./firme-aiuto');

const tmp = prepara('garanzie');
const auth = require('../src/auth');
const db = require('../src/db');
const firme = require('../src/firme');
const invii = require('../src/invii');
const tentativi = require('../src/tentativi');
const { Utenti, Lavori, Pratiche } = require('../src/modelli');

const T01 = "Presentazione/Tavola 01 - Pianta d'insieme.pdf";
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const ids = {};
const utente = (id) => Utenti.perId.get(id);
const L = (id) => Lavori.perId.get(id);
const MIN = 60 * 1000;
let orologio = Date.now();
firme._ora = () => orologio;
const avanza = (ms) => { orologio += ms; };
const pdfFinto = async (f) => PDF(`attestato ${f.codice_rif}`);

function lavoro(codice, { indirizzo = 'Via Roma 1' } = {}) {
  const id = Number(Lavori.inserisci.run({ codice, titolo: `Lavoro ${codice}`, descrizione: null, indirizzo, stato: 'In corso', cartella: codice, data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid);
  Lavori.impostaFirme.run(1, id);
  return id;
}
function pratica(lavoroId, cartella) {
  Pratiche.inserisci.run(lavoroId, cartella, 'In preparazione', 1, 0);
  return Pratiche.perLavoro.all(lavoroId).find((p) => p.cartella === cartella).id;
}
function collega(lavoroId, utenteId, ruolo = 'proprietario') {
  Lavori.aggiungiCliente.run(lavoroId, utenteId);
  db.prepare('UPDATE lavori_clienti SET ruolo = ? WHERE lavoro_id = ? AND utente_id = ?').run(ruolo, lavoroId, utenteId);
}
const identifica = (id) => Utenti.identificazione.run('2026-11-05', 'C.I. n. CA12345XX', id);

async function apri(utenteId, rid) {
  for (const f of firme.richiesta(rid).file) {
    const a = await firme.registraApertura(utente(utenteId), rid, f.pratica_id, f.percorso, '198.51.100.4');
    assert.ok(a.ok, a.motivo);
  }
}
async function nuovaRichiesta(lavoroId, titolo = 'Tavola', { file = null } = {}) {
  const predefinito = lavoroId === ids.B ? [{ praticaId: ids.cilaB, percorso: 'Presentazione/Tavola 01.pdf' }] : [{ praticaId: ids.cila, percorso: T01 }];
  const r = await firme.creaRichiesta(L(lavoroId), titolo, file || predefinito);
  assert.ok(r.ok, r.motivo);
  for (const u of firme.richiesta(r.id).firmatari) await apri(u.utente_id, r.id);
  return r.id;
}

test.before(async () => {
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  const crea = (email, nome) => Number(Utenti.inserisci.run(email, h, nome, null, 'cliente').lastInsertRowid);
  ids.anna = crea('anna@esempio.it', 'Anna Rossi'); Utenti.segnaInformativa.run(ids.anna); identifica(ids.anna);
  ids.carlo = crea('carlo@esempio.it', 'Carlo Rossi'); Utenti.segnaInformativa.run(ids.carlo); identifica(ids.carlo);
  ids.dario = crea('dario@esempio.it', 'Dario Bianchi'); Utenti.segnaInformativa.run(ids.dario); identifica(ids.dario);
  ids.A = lavoro('A-1');
  ids.cila = pratica(ids.A, 'CILA');
  collega(ids.A, ids.anna); collega(ids.A, ids.carlo);
  scrivi(`A-1/CILA/${T01}`, PDF('tavola 01'));
  scrivi('A-1/CILA/Presentazione/Tavola 02.pdf', PDF('tavola 02'));
  ids.B = lavoro('B-1');
  ids.cilaB = pratica(ids.B, 'CILA');
  collega(ids.B, ids.dario);
  scrivi('B-1/CILA/Presentazione/Tavola 01.pdf', PDF('tavola B'));
  ids.senzaIndirizzo = lavoro('C-1', { indirizzo: null });
  pratica(ids.senzaIndirizzo, 'CILA');
  collega(ids.senzaIndirizzo, ids.anna);
  scrivi('C-1/CILA/Presentazione/Tavola 01.pdf', PDF('tavola C'));
});

test('senza indirizzo del lavoro non si chiede l\'approvazione', async () => {
  const r = await firme.creaRichiesta(L(ids.senzaIndirizzo), 'Tavola', [{ praticaId: pratica(ids.senzaIndirizzo, 'CILA'), percorso: 'Presentazione/Tavola 01.pdf' }]);
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /indirizzo/);
});

test('un proprietario non identificato blocca la richiesta e viene nominato', async () => {
  Utenti.identificazione.run(null, null, ids.carlo);
  const r = await firme.creaRichiesta(L(ids.A), 'Tavola', [{ praticaId: ids.cila, percorso: T01 }]);
  assert.strictEqual(r.ok, false);
  assert.match(r.motivo, /Carlo Rossi/);
  identifica(ids.carlo);
  const ok = await firme.creaRichiesta(L(ids.A), 'Tavola', [{ praticaId: ids.cila, percorso: T01 }]);
  assert.ok(ok.ok, ok.motivo);
});

test('senza identificazione non si riceve il codice, nemmeno per una richiesta già inviata', async () => {
  const rid = await nuovaRichiesta(ids.A, 'Già inviata');
  Utenti.identificazione.run(null, null, ids.anna);
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(ids.anna), 'sess-id', [rid]);
  assert.strictEqual(c.ok, false);
  assert.match(c.motivo, /identificazione/);
  identifica(ids.anna);
});

test('email non partita: il cliente può chiedere subito un altro codice', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.B, 'Email');
  const primo = firme.creaCodice(utente(ids.dario), 'sess-mail', [rid]);
  assert.ok(primo.ok, primo.motivo);
  firme.annullaCodice(ids.dario);
  const secondo = firme.creaCodice(utente(ids.dario), 'sess-mail', [rid]);
  assert.ok(secondo.ok, secondo.motivo);
});

test('utente eliminato: resta firmatario solo delle richieste già firmate, le altre si annullano se non ha nessuno', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.A, 'Due proprietari');
  const eliminati = firme.rimuoviFirmatarioAperto(ids.carlo);
  assert.ok(eliminati >= 1);
  assert.strictEqual(firme.richiesta(rid).stato, 'aperta');
  assert.strictEqual(firme.richiesta(rid).firmatari.some((f) => f.utente_id === ids.carlo), false);
  const solo = await nuovaRichiesta(ids.B, 'Solo Dario');
  firme.rimuoviFirmatarioAperto(ids.dario);
  assert.strictEqual(firme.richiesta(solo).stato, 'annullata');
});

test('tentativi di codice contati per account, non per indirizzo IP', () => {
  for (let i = 0; i < tentativi.MAX_ERRORI; i++) tentativi.registraErroreFirma(ids.anna);
  assert.strictEqual(tentativi.firmaBloccata(ids.anna), true);
  assert.strictEqual(tentativi.firmaBloccata(ids.dario), false);
  tentativi.azzeraFirma(ids.anna);
  assert.strictEqual(tentativi.firmaBloccata(ids.anna), false);
});

test('firma per riferimento, anche in minuscolo', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.B, 'Riferimento');
  const e = await firmaCon(ids.dario, [rid]);
  const codice = e.firme[0].codice_rif;
  assert.strictEqual(firme.firmaPerCodice(codice.toLowerCase()).id, e.firme[0].id);
  assert.strictEqual(firme.firmaPerCodice('F-0000-00000000'), undefined);
});

async function firmaCon(utenteId, rids, sess = `sess-g-${utenteId}`) {
  avanza(2 * MIN);
  const c = firme.creaCodice(utente(utenteId), sess, rids);
  assert.ok(c.ok, c.motivo);
  return firme.firma({ utente: utente(utenteId), sessionId: sess, richiesteIds: rids, codice: c.codice, ip: '203.0.113.7', userAgent: 'Prova/1.0' }, { creaPdf: pdfFinto });
}

test('attestato mancante: si ripristina dalla copia archiviata, identica a quella inviata', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.B, 'Ripristino');
  const e = await firmaCon(ids.dario, [rid]);
  const firma = firme.firmaPerId(e.firme[0].id);
  const inviata = await invii.inviaConferma(firma.id, { invia: async () => true });
  assert.strictEqual(inviata.inviata, true);
  const abs = firme.percorsoAttestato(firma);
  const originale = fs.readFileSync(abs);
  fs.unlinkSync(abs);
  await firme.garantisciAttestato(firma.id, { creaPdf: async () => { throw new Error('non doveva rifarlo'); } });
  assert.ok(fs.readFileSync(abs).equals(originale));
  assert.strictEqual(sha(fs.readFileSync(abs)), firme.firmaPerId(firma.id).attestato_sha256);
});

test('email di conferma: attestato e tavole approvate in allegato, tutto archiviato con le impronte', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.A, 'Tavole da inviare', { file: [{ praticaId: ids.cila, percorso: T01 }, { praticaId: ids.cila, percorso: 'Presentazione/Tavola 02.pdf' }] });
  const e = await firmaCon(ids.anna, [rid]);
  const firma = firme.firmaPerId(e.firme[0].id);
  let inviato = null;
  const r = await invii.inviaConferma(firma.id, { invia: async (m) => { inviato = m; return true; } });
  assert.strictEqual(r.inviata, true);
  assert.strictEqual(inviato.a, 'anna@esempio.it');
  const nomi = inviato.allegati.map((a) => a.filename);
  assert.ok(nomi.includes(`Attestato ${firma.codice_rif}.pdf`));
  assert.strictEqual(nomi.length, 3);
  assert.match(inviato.testo, /Conserva questi documenti/);
  const dir = path.join(tmp, 'app', 'invii', firma.codice_rif);
  const manifesto = JSON.parse(fs.readFileSync(path.join(dir, 'manifesto.json'), 'utf8'));
  assert.strictEqual(manifesto.stato, 'inviata');
  assert.strictEqual(manifesto.destinatario, 'anna@esempio.it');
  for (const a of manifesto.allegati) {
    assert.strictEqual(sha(fs.readFileSync(path.join(dir, 'allegati', a.nome))), a.sha256);
  }
  assert.ok(fs.existsSync(path.join(dir, 'messaggio.txt')));
  assert.strictEqual(firme.firmaPerId(firma.id).invio_stato, 'inviata');
});

test('file modificato dopo l\'approvazione non viene allegato', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.B, 'Modificato');
  const e = await firmaCon(ids.dario, [rid]);
  const firma = firme.firmaPerId(e.firme[0].id);
  scrivi('B-1/CILA/Presentazione/Tavola 01.pdf', PDF('tavola B cambiata'));
  const r = await invii.inviaConferma(firma.id, { invia: async () => true });
  assert.ok(r.saltati.some((s) => /modificato/.test(s.motivo)));
  assert.strictEqual(r.allegati, 0);
  scrivi('B-1/CILA/Presentazione/Tavola 01.pdf', PDF('tavola B'));
});

test('posta non configurata: il messaggio resta archiviato come non inviato', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.B, 'Non inviata');
  const e = await firmaCon(ids.dario, [rid]);
  const firma = firme.firmaPerId(e.firme[0].id);
  const r = await invii.inviaConferma(firma.id, { invia: async () => false });
  assert.strictEqual(r.inviata, false);
  assert.strictEqual(firme.firmaPerId(firma.id).invio_stato, 'non_inviata');
  const manifesto = JSON.parse(fs.readFileSync(path.join(tmp, 'app', 'invii', firma.codice_rif, 'manifesto.json'), 'utf8'));
  assert.strictEqual(manifesto.stato, 'non_inviata');
});

test('verifica pubblica: il PDF corrisponde, oppure no', async () => {
  avanza(2 * MIN);
  const rid = await nuovaRichiesta(ids.B, 'Verifica');
  const e = await firmaCon(ids.dario, [rid]);
  const firma = firme.firmaPerId(e.firme[0].id);
  const pdf = fs.readFileSync(firme.percorsoAttestato(firma));
  const { server, base } = await avvia();
  try {
    const b = browser(base);
    const invia = async (riferimento, buf) => {
      const csrf = await b.csrf('/verifica');
      const fd = new FormData();
      fd.append('_csrf', csrf);
      fd.append('riferimento', riferimento);
      if (buf) fd.append('attestato', new Blob([buf], { type: 'application/pdf' }), 'attestato.pdf');
      return (await b.go('/verifica', { method: 'POST', body: fd })).text;
    };
    assert.match(await invia(firma.codice_rif, pdf), /autentico/);
    assert.match(await invia(firma.codice_rif, PDF('modificato')), /non corrisponde/);
    assert.match(await invia('F-0000-00000000', pdf), /Nessun attestato/);
  } finally { server.close(); }
});
