'use strict';
/** Registro delle email: ogni invio viene annotato, senza il testo del messaggio. */
const test = require('node:test');
const assert = require('node:assert');
const { PW, prepara, avvia, browser } = require('./firme-aiuto');

prepara('posta-registro');
const auth = require('../src/auth');
const { Utenti } = require('../src/modelli');
const posta = require('../src/posta');
const registro = require('../src/postaRegistro');

test('email non inviata perché la posta non è configurata: registrata come tale', async () => {
  assert.strictEqual(posta.attiva, false);
  const ok = await posta.invia({ a: 'anna@esempio.it', oggetto: 'Prova', testo: 'testo riservato' });
  assert.strictEqual(ok, false);
  const [r] = registro.elenco(1);
  assert.strictEqual(r.destinatario, 'anna@esempio.it');
  assert.strictEqual(r.oggetto, 'Prova');
  assert.strictEqual(r.esito, 'non_inviata');
  assert.strictEqual(r.errore, 'posta non configurata');
  assert.ok(!JSON.stringify(r).includes('testo riservato'), 'il testo non va nel registro');
});

test('il registro mostra le email dalla più recente', async () => {
  await posta.invia({ a: 'a@esempio.it', oggetto: 'Uno', testo: 'x' });
  await posta.invia({ a: 'b@esempio.it', oggetto: 'Due', testo: 'x' });
  assert.deepStrictEqual(registro.elenco(2).map((x) => x.oggetto), ['Due', 'Uno']);
});

test('lo studio consulta il registro dalla pagina Email', async () => {
  const h = await auth.hashPassword(PW);
  Utenti.inserisci.run('studio@esempio.it', h, 'Studio', null, 'admin');
  const { server, base } = await avvia();
  try {
    const b = browser(base);
    await b.post('/accedi', { email: 'studio@esempio.it', password: PW });
    const pagina = await b.go('/studio/posta');
    assert.strictEqual(pagina.status, 200);
    assert.match(pagina.text, /Email inviate/);
    assert.match(pagina.text, /b@esempio\.it/);
    assert.match(pagina.text, /posta non configurata/);
  } finally { server.close(); }
});
