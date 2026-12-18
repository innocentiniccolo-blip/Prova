'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { avvia } = require('./helper');

const decodifica = (s) => s.replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Ogni gestore onclick/onsubmit della pagina deve essere JavaScript valido (altrimenti la conferma salta). */
function gestoriValidi(html) {
  for (const m of html.matchAll(/\son(?:click|submit|change|input)="([^"]*)"/g)) {
    assert.doesNotThrow(() => new Function(decodifica(m[1])), `gestore non valido: ${decodifica(m[1])}`);
  }
}

test('nomi con apostrofo non rompono le conferme di eliminazione', async () => {
  const t = await avvia();
  await t.accedi();
  t.db.prepare("INSERT INTO dipendenti (nome, costo_orario) VALUES ('Paolo D''Angelo', 25)").run();
  t.db.prepare("INSERT INTO commesse (id, codice, nome) VALUES (1, 'L''Aquila-01', 'Casa dell''Orto')").run();
  t.db.prepare("INSERT INTO utenti (username, nome, password_hash) VALUES ('d''amico', 'Anna', 'x')").run();
  for (const p of ['/ore/dipendenti', '/commesse/1', '/impostazioni']) gestoriValidi((await t.req('GET', p)).testo);
  await t.chiudi();
});

test('i dati della commessa nel dettaglio fattura sono escapati', async () => {
  const t = await avvia();
  await t.accedi();
  t.db.prepare("INSERT INTO commesse (id, codice, nome) VALUES (1, '<b>x</b>', '\"><img src=x>')").run();
  t.db.prepare("INSERT INTO fatture (id, direzione, piva_controparte, denominazione, numero, data) VALUES (1, 'ricevuta', '1', 'F', '1', '2026-01-01')").run();
  t.db.prepare("INSERT INTO righe (id, fattura_id, descrizione, importo, stato) VALUES (1, 1, 'r', 10, 'assegnata')").run();
  t.db.prepare('INSERT INTO assegnazioni (riga_id, commessa_id, quota) VALUES (1, 1, 1)').run();
  const html = (await t.req('GET', '/fatture/1')).testo;
  assert.doesNotMatch(html, /<b>x<\/b>/);
  assert.doesNotMatch(html, /<img src=x>/);
  await t.chiudi();
});
