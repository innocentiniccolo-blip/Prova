'use strict';
/** Area clienti: elaborati da approvare, codice via email, attestati, segnalazione di problemi. */
const test = require('node:test');
const assert = require('node:assert');
const { PW, PDF, prepara, avvia, browser, scrivi } = require('./firme-aiuto');

prepara('firme-area');
const auth = require('../src/auth');
const db = require('../src/db');
const posta = require('../src/posta');
const firme = require('../src/firme');
const { Utenti, Lavori, Pratiche } = require('../src/modelli');

const T01 = "Presentazione/Tavola 01 - Pianta d'insieme.pdf";
let server; let base; const ids = {};
const inviate = [];
const ultimoCodice = (email) => {
  const m = [...inviate].reverse().find((x) => x.a === email && /Codice per approvare/.test(x.oggetto));
  return m && (m.testo.match(/\b(\d{6})\b/) || [])[1];
};
/** Dati del modulo di conferma come li invia il browser: token e richieste mostrate. */
async function moduloConferma(b) {
  const t = (await b.go('/area/firme/conferma')).text;
  return { _csrf: (t.match(/name="_csrf" value="([^"]+)"/) || [])[1], mostrate: [...t.matchAll(/name="mostrate" value="(\d+)"/g)].map((m) => m[1]) };
}
const attendi = () => new Promise((r) => setTimeout(r, 30));

test.before(async () => {
  posta.invia = async (m) => { inviate.push(m); return true; };
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  const u = (email, nome) => { const id = Number(Utenti.inserisci.run(email, h, nome, null, 'cliente').lastInsertRowid); Utenti.segnaInformativa.run(id); Utenti.identificazione.run('2026-11-05', 'C.I. n. CA12345XX', id); return id; };
  ids.anna = u('anna@esempio.it', 'Anna Rossi'); ids.carlo = u('carlo@esempio.it', 'Carlo Rossi'); ids.dario = u('dario@agenzia.it', 'Dario Agenzia');
  const lav = (codice, cartella) => { const id = Number(Lavori.inserisci.run({ codice, titolo: `Lavoro ${codice}`, descrizione: null, indirizzo: 'Via Roma 1', stato: 'In corso', cartella, data_inizio: null, data_fine: null, visibile: 1 }).lastInsertRowid); Lavori.impostaFirme.run(1, id); return id; };
  ids.A = lav('A-1', 'A-1 Rossi'); ids.B = lav('B-1', 'B-1 Rossi');
  const col = (l, uid, ruolo = 'proprietario') => { Lavori.aggiungiCliente.run(l, uid); db.prepare('UPDATE lavori_clienti SET ruolo = ? WHERE lavoro_id = ? AND utente_id = ?').run(ruolo, l, uid); };
  col(ids.A, ids.anna); col(ids.A, ids.carlo); col(ids.A, ids.dario, 'agenzia'); col(ids.B, ids.anna);
  Pratiche.inserisci.run(ids.A, 'CILA', 'In preparazione', 1, 0);
  Pratiche.inserisci.run(ids.B, 'SCIA', 'In preparazione', 1, 0);
  db.prepare('UPDATE pratiche SET visibile_agenzia = 1').run();
  ids.cila = Pratiche.perLavoro.all(ids.A)[0].id; ids.scia = Pratiche.perLavoro.all(ids.B)[0].id;
  scrivi(`A-1 Rossi/CILA/${T01}`, PDF('t01'));
  scrivi('B-1 Rossi/SCIA/Presentazione/Relazione.pdf', PDF('rel'));
  ({ server, base } = await avvia());
});
test.after(() => server && server.close());

async function richiesta(titolo, lavoro = ids.A) {
  const file = lavoro === ids.A ? [{ praticaId: ids.cila, percorso: T01 }] : [{ praticaId: ids.scia, percorso: 'Presentazione/Relazione.pdf' }];
  const r = await firme.creaRichiesta(Lavori.perId.get(lavoro), titolo, file);
  assert.ok(r.ok, r.motivo);
  return r.id;
}
let orologio = Date.now();
firme._ora = () => orologio;
/** Apre dalla pagina di approvazione tutti i file delle richieste (obbligatorio prima di chiedere il codice). */
async function apriTutto(b, rids) {
  const t = (await b.go('/area/firme')).text;
  for (const rid of rids) {
    for (const m of t.matchAll(new RegExp(`href="(/area/firme/${rid}/file\\?[^"]+)"`, 'g'))) {
      const r = await b.go(m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
      assert.strictEqual(r.status, 200);
    }
  }
}
async function chiediCodice(b, email, rids, { apri = true } = {}) {
  if (apri) await apriTutto(b, rids);
  orologio += 2 * 60 * 1000; // un nuovo codice è ammesso dopo un minuto
  const prima = inviate.length;
  const r = await b.post('/area/firme/codice', { richieste: rids.map(String), accetto: '1' }, '/area/firme');
  await attendi();
  return { r, codice: inviate.length > prima ? ultimoCodice(email) : undefined };
}

test("il proprietario vede il riquadro, chiede il codice, firma due lavori insieme e scarica l'attestato", async () => {
  const r1 = await richiesta('Elaborati CILA'); const r2 = await richiesta('Elaborati SCIA', ids.B);
  const b = browser(base);
  await b.accedi('anna@esempio.it');
  const home = (await b.go('/area')).text;
  assert.match(home, /Da approvare/);
  const pagina = (await b.go('/area/firme')).text;
  assert.match(pagina, /Elaborati CILA/); assert.match(pagina, /Elaborati SCIA/);
  assert.match(pagina, /Pianta d&#39;insieme/);
  assert.match(pagina, /Dichiaro di aver preso visione/);
  const { r, codice } = await chiediCodice(b, 'anna@esempio.it', [r1, r2]);
  assert.strictEqual(r.loc, '/area/firme/conferma');
  assert.match(codice, /^\d{6}$/);
  const studioPrima = inviate.filter((x) => x.a === 'studio@esempio.it').length;
  const fine = await b.invia('/area/firme/conferma', { codice, ...(await moduloConferma(b)) });
  assert.match(fine.pagina, /Approvazione registrata/);
  await attendi();
  assert.ok(inviate.filter((x) => x.a === 'studio@esempio.it').length > studioPrima, 'avviso allo studio');
  const mie = firme.firmeUtente(ids.anna);
  assert.strictEqual(mie.length, 2);
  const pdf = await b.go(`/area/firme/attestati/${mie[0].id}`);
  assert.strictEqual(pdf.status, 200);
  assert.strictEqual(pdf.buf.subarray(0, 4).toString(), '%PDF');
  assert.match((await b.go(`/area/lavori/${ids.A}`)).text, /Attestat/);
  assert.doesNotMatch((await b.go('/area/firme')).text, new RegExp(`name="richieste" value="${r1}"`));
});

test("l'agenzia non vede e non firma", async () => {
  const r1 = await richiesta('Per i proprietari');
  const b = browser(base);
  await b.accedi('dario@agenzia.it');
  assert.doesNotMatch((await b.go('/area')).text, /Da approvare/);
  const { r, codice } = await chiediCodice(b, 'dario@agenzia.it', [r1]);
  assert.strictEqual(codice, undefined);
  assert.notStrictEqual(r.loc, '/area/firme/conferma');
});

test('cliente scollegato dopo l\'invio: niente richiesta e niente codice', async () => {
  const r1 = await richiesta('Carlo scollegato');
  db.prepare('DELETE FROM lavori_clienti WHERE lavoro_id = ? AND utente_id = ?').run(ids.A, ids.carlo);
  try {
    const b = browser(base);
    await b.accedi('carlo@esempio.it');
    assert.doesNotMatch((await b.go('/area/firme')).text, /Carlo scollegato/);
    const { codice } = await chiediCodice(b, 'carlo@esempio.it', [r1]);
    assert.strictEqual(codice, undefined);
  } finally { Lavori.aggiungiCliente.run(ids.A, ids.carlo); }
});

test("un cliente non scarica l'attestato di un altro", async () => {
  const f = firme.firmeUtente(ids.anna)[0];
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  assert.strictEqual((await b.go(`/area/firme/attestati/${f.id}`)).status, 404);
});

test('codice sbagliato 5 volte: blocco e avviso allo studio', async () => {
  const r1 = await richiesta('Errori');
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  const { codice } = await chiediCodice(b, 'carlo@esempio.it', [r1]);
  const sbagliato = codice === '000000' ? '111111' : '000000';
  const modulo = await moduloConferma(b);
  for (let i = 0; i < 5; i++) await b.post('/area/firme/conferma', { codice: sbagliato, ...modulo });
  await attendi();
  try {
    const r = await b.invia('/area/firme/conferma', { codice, ...modulo });
    const t = r.pagina || r.text;
    assert.doesNotMatch(t, /Approvazione registrata/);
    assert.match(t, /Troppi/);
    assert.ok(inviate.some((x) => x.a === 'studio@esempio.it' && /blocc/i.test(x.oggetto + x.testo)), 'avviso di blocco');
    assert.strictEqual(firme.richiesta(r1).firmatari.find((f) => f.utente_id === ids.carlo).firma_id, null);
  } finally { db.prepare('DELETE FROM tentativi_accesso').run(); }
});

test('senza CSRF niente codice né firma', async () => {
  const r1 = await richiesta('CSRF');
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  const prima = inviate.length;
  const r = await b.post('/area/firme/codice', { richieste: String(r1), _csrf: 'x' });
  assert.strictEqual(r.status, 403);
  await attendi();
  assert.strictEqual(inviate.length, prima);
  assert.strictEqual((await b.post('/area/firme/conferma', { codice: '123456', _csrf: 'x' })).status, 403);
});

test('funzione disattivata dopo l\'invio: richiesta nascosta, attestati ancora scaricabili', async () => {
  const r1 = await richiesta('Disattivata');
  Lavori.impostaFirme.run(0, ids.A);
  try {
    const b = browser(base);
    await b.accedi('anna@esempio.it');
    assert.doesNotMatch((await b.go('/area/firme')).text, /Disattivata/);
    const { codice } = await chiediCodice(b, 'anna@esempio.it', [r1]);
    assert.strictEqual(codice, undefined);
    const f = firme.firmeUtente(ids.anna).find((x) => x.lavoro_id === ids.A);
    assert.strictEqual((await b.go(`/area/firme/attestati/${f.id}`)).status, 200);
  } finally { Lavori.impostaFirme.run(1, ids.A); }
});

test('segnala un problema', async () => {
  const r1 = await richiesta('Con errore');
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  const r = await b.invia(`/area/firme/${r1}/problema`, { nota: 'Manca la finestra del bagno' }, '/area/firme');
  assert.match(r.pagina, /segnalazione/i);
  assert.strictEqual(firme.richiesta(r1).stato, 'problema');
  assert.match(firme.richiesta(r1).nota_problema, /Carlo Rossi: Manca la finestra del bagno/);
  await attendi();
  assert.ok(inviate.some((x) => x.a === 'studio@esempio.it' && /Manca la finestra/.test(x.testo)));
  assert.doesNotMatch((await b.go('/area/firme')).text, new RegExp(`name="richieste" value="${r1}"`));
});

test('doppio clic su conferma: una sola firma', async () => {
  const r1 = await richiesta('Doppio clic');
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  const { codice } = await chiediCodice(b, 'carlo@esempio.it', [r1]);
  const modulo = await moduloConferma(b);
  await Promise.all([b.post('/area/firme/conferma', { codice, ...modulo }), b.post('/area/firme/conferma', { codice, ...modulo })]);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM firme_richieste WHERE richiesta_id = ?').get(r1).n, 1);
});

test('il modulo di conferma firma solo le richieste che mostra (scheda vecchia)', async () => {
  const r1 = await richiesta('Scheda vecchia 1'); const r2 = await richiesta('Scheda vecchia 2');
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  await chiediCodice(b, 'carlo@esempio.it', [r1]);
  const vecchia = (await b.go('/area/firme/conferma')).text; // scheda rimasta aperta su {r1}
  const csrf = (vecchia.match(/name="_csrf" value="([^"]+)"/) || [])[1];
  const ids1 = [...vecchia.matchAll(/name="mostrate" value="(\d+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(ids1, [String(r1)]);
  const { codice } = await chiediCodice(b, 'carlo@esempio.it', [r1, r2]); // in un'altra scheda chiede {r1, r2}
  const r = await b.post('/area/firme/conferma', { codice, mostrate: ids1, _csrf: csrf });
  const t = r.loc ? (await b.go(r.loc)).text : r.text;
  assert.doesNotMatch(t, /Approvazione registrata/);
  assert.strictEqual(firme.richiesta(r2).firmatari.find((f) => f.utente_id === ids.carlo).firma_id, null);
});

test('prima di approvare bisogna aprire tutti i file dalla pagina di approvazione', async () => {
  const r1 = await richiesta('Apertura obbligatoria');
  const b = browser(base);
  await b.accedi('carlo@esempio.it');
  let t = (await b.go('/area/firme')).text;
  assert.match(t, new RegExp(`name="richieste" value="${r1}"[^>]*disabled`));
  assert.match(t, /da aprire/);
  const { codice } = await chiediCodice(b, 'carlo@esempio.it', [r1], { apri: false });
  assert.strictEqual(codice, undefined, 'niente codice senza aprire i file');
  const link = t.match(new RegExp(`href="(/area/firme/${r1}/file\\?[^"]+)"`))[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'");
  const f = await b.go(link);
  assert.strictEqual(f.status, 200);
  assert.strictEqual(f.buf.subarray(0, 4).toString(), '%PDF');
  t = (await b.go('/area/firme')).text;
  assert.doesNotMatch(t, new RegExp(`name="richieste" value="${r1}"[^>]*disabled`));
  assert.match(t, /aperto il/);
  const ok = await chiediCodice(b, 'carlo@esempio.it', [r1], { apri: false });
  assert.match(ok.codice, /^\d{6}$/);
});

test("l'agenzia non può aprire i file dalla pagina di approvazione", async () => {
  const r1 = await richiesta('Apertura agenzia');
  const f = firme.richiesta(r1).file[0];
  const b = browser(base);
  await b.accedi('dario@agenzia.it');
  const r = await b.go(`/area/firme/${r1}/file?p=${f.pratica_id}&f=${encodeURIComponent(f.percorso)}`);
  assert.strictEqual(r.status, 404);
});
