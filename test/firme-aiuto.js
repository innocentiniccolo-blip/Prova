'use strict';
/** Supporto comune alle prove delle firme online: cartelle temporanee, server, browser con cookie. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PW = 'PasswordSicura123';
const PDF = (testo = '') => Buffer.from(`%PDF-1.4\n% ${testo}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);

/** Da chiamare prima di qualsiasi require di src/: imposta le cartelle di prova. */
function prepara(nome) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `studio-${nome}-`));
  process.env.ARCHIVIO_DIR = path.join(tmp, 'lavori');
  process.env.DATI_DIR = path.join(tmp, 'app');
  fs.mkdirSync(process.env.ARCHIVIO_DIR, { recursive: true });
  return tmp;
}

/** Avvia il server su una porta libera. */
async function avvia() {
  const app = require('../src/server');
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

function browser(base) {
  let cookie = '';
  return {
    async go(p, opt = {}) {
      const r = await fetch(base + p, { redirect: 'manual', ...opt, headers: { ...(opt.headers || {}), cookie } });
      const sc = r.headers.getSetCookie();
      if (sc.length) cookie = sc.map((s) => s.split(';')[0]).join('; ');
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, loc: r.headers.get('location'), text: buf.toString('utf8'), buf };
    },
    async csrf(p) { return ((await this.go(p)).text.match(/name="_csrf" value="([^"]+)"/) || [])[1] || ''; },
    async post(p, dati, da = '/accedi') {
      const body = new URLSearchParams();
      for (const [k, v] of Object.entries(dati)) for (const x of [].concat(v)) body.append(k, x);
      if (!('_csrf' in dati)) body.append('_csrf', await this.csrf(da));
      return this.go(p, { method: 'POST', body });
    },
    /** POST e poi segue il redirect, restituendo anche il testo della pagina di arrivo. */
    async invia(p, dati, da) {
      const r = await this.post(p, dati, da);
      return r.status === 302 && r.loc ? { ...r, pagina: (await this.go(r.loc.split('#')[0])).text } : r;
    },
    accedi(email) { return this.post('/accedi', { email, password: PW }); },
  };
}

/** Scrive un file nell'archivio dei lavori. */
function scrivi(rel, contenuto) {
  const abs = path.join(process.env.ARCHIVIO_DIR, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, contenuto);
  return abs;
}

module.exports = { PW, PDF, prepara, avvia, browser, scrivi };
