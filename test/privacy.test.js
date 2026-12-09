'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-privacy-'));
process.env.ARCHIVIO_DIR = path.join(tmp, 'lavori');
process.env.DATI_DIR = path.join(tmp, 'app');
process.env.SESSION_SECRET = 'test-segreto';

const app = require('../src/server');
const auth = require('../src/auth');
const { Utenti, Lavori } = require('../src/modelli');

const EMAIL = 'cliente@example.it';
const PASSWORD = 'password-di-prova-1';

let base;
let server;
let cookie = '';

const grezzo = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const estraiCsrf = (html) => html.match(/name="_csrf" value="([^"]+)"/)[1];

async function richiesta(percorso, opzioni = {}) {
  const res = await fetch(base + percorso, { redirect: 'manual', ...opzioni, headers: { cookie, ...(opzioni.headers || {}) } });
  const nuovi = grezzo(res);
  if (nuovi) cookie = nuovi;
  return res;
}

test.before(async () => {
  const hash = await auth.hashPassword(PASSWORD);
  const { lastInsertRowid } = Utenti.inserisci.run(EMAIL, hash, 'Cliente Prova', null, 'cliente');
  const lavoro = Lavori.inserisci.run({
    codice: '2026-001', titolo: 'Ristrutturazione prova', descrizione: null, indirizzo: null,
    stato: 'In corso', cartella: '2026-001 Prova', data_inizio: null, data_fine: null, visibile: 1,
  });
  Lavori.aggiungiCliente.run(lavoro.lastInsertRowid, lastInsertRowid);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

test('il cliente deve accettare l\'informativa prima di vedere i lavori', async () => {
  const login = await richiesta('/accedi');
  const csrfLogin = estraiCsrf(await login.text());
  const esito = await richiesta('/accedi', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrfLogin, email: EMAIL, password: PASSWORD }),
  });
  assert.strictEqual(esito.status, 302);

  const area = await richiesta('/area');
  assert.strictEqual(area.status, 302);
  assert.strictEqual(area.headers.get('location'), '/area/privacy');

  const file = await richiesta('/area/lavori/1');
  assert.strictEqual(file.headers.get('location'), '/area/privacy');

  const pagina = await richiesta('/area/privacy');
  assert.strictEqual(pagina.status, 200);
  const html = await pagina.text();
  assert.match(html, /id="accetto"[^>]*disabled/);
  assert.match(html, /Informativa sul trattamento/);
  const csrf = estraiCsrf(html);

  const senzaSpunta = await richiesta('/area/privacy', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf }),
  });
  assert.strictEqual(senzaSpunta.status, 400);
  assert.strictEqual(Utenti.perEmail.get(EMAIL).privacy_versione, null);

  const accettata = await richiesta('/area/privacy', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, accetto: 'on' }),
  });
  assert.strictEqual(accettata.status, 302);
  assert.strictEqual(accettata.headers.get('location'), '/area');
  assert.ok(Utenti.perEmail.get(EMAIL).privacy_accettata_il);

  const dopo = await richiesta('/area');
  assert.strictEqual(dopo.status, 200);
  assert.match(await dopo.text(), /Ristrutturazione prova/);
});
