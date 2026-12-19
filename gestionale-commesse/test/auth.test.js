'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { avvia } = require('./helper');

test('senza utenti la home porta al primo avvio', async () => {
  const t = await avvia();
  const r = await t.req('GET', '/');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/primo-avvio');
  await t.chiudi();
});

test('login errato 401, corretto porta alla dashboard', async () => {
  const t = await avvia();
  await t.req('POST', '/primo-avvio', { username: 'admin', nome: 'Admin', password: 'password123' });
  const no = await t.req('POST', '/accedi', { username: 'admin', password: 'sbagliata' });
  assert.equal(no.status, 401);
  const si = await t.req('POST', '/accedi', { username: 'admin', password: 'password123' });
  assert.equal(si.status, 302);
  assert.equal(si.headers.get('location'), '/');
  const home = await t.req('GET', '/');
  assert.equal(home.status, 200);
  await t.chiudi();
});

test('primo avvio non è più disponibile dopo il primo utente', async () => {
  const t = await avvia();
  await t.req('POST', '/primo-avvio', { username: 'admin', nome: 'Admin', password: 'password123' });
  const r = await t.req('POST', '/primo-avvio', { username: 'intruso', nome: 'X', password: 'password123' });
  assert.equal(r.status, 302);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM utenti').get().n, 1);
  await t.chiudi();
});
