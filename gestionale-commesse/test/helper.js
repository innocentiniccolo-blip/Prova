'use strict';
const { apriDb } = require('../src/db');
const { creaApp } = require('../src/app');

/** Avvia l'app su porta casuale con DB in memoria. Restituisce un piccolo client con cookie. */
async function avvia() {
  const db = apriDb(':memory:');
  const app = creaApp({ db, segreto: 'test' });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  server.unref(); // se un test fallisce il processo termina comunque
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function req(metodo, path, corpo) {
    const opz = { method: metodo, redirect: 'manual', headers: {} };
    if (cookie) opz.headers.cookie = cookie;
    if (corpo instanceof FormData) opz.body = corpo;
    else if (corpo) {
      opz.headers['content-type'] = 'application/x-www-form-urlencoded';
      opz.body = new URLSearchParams(corpo).toString();
    }
    const r = await fetch(base + path, opz);
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    r.testo = await r.text();
    return r;
  }
  async function accedi() {
    await req('POST', '/primo-avvio', { username: 'admin', nome: 'Admin', password: 'password123' });
    return req('POST', '/accedi', { username: 'admin', password: 'password123' });
  }
  return { db, base, req, accedi, chiudi: () => new Promise((r) => server.close(r)) };
}
module.exports = { avvia };
