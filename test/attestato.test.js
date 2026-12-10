'use strict';
/** Attestato PDF di approvazione degli elaborati. */
const test = require('node:test');
const assert = require('node:assert');
const { prepara } = require('./firme-aiuto');

prepara('attestato');
const { creaAttestato } = require('../src/attestatoPdf');
const { testoPdf } = require('../src/ricevute');
const firme = require('../src/firme');

const H1 = 'a'.repeat(32) + '0123456789abcdef'.repeat(2);
const H2 = 'f'.repeat(64);
const firma = (extra = {}) => ({
  id: 1, codice_rif: 'F-2026-0A1B2C3D', utente_id: 5, nome: 'Mario Rossi', email: 'mario@esempio.it',
  identificato_il: null, documento_identita: null,
  lavoro_id: 1, lavoro_codice: '2026-014', lavoro_titolo: 'Ristrutturazione abitazione', lavoro_indirizzo: 'Via Roma 1, Montevarchi',
  dichiarazione: firme.DICHIARAZIONE, ip: '203.0.113.7', user_agent: 'Mozilla/5.0 (prova)',
  otp_id: 9, otp_inviato_il: '2026-12-10T09:27:40.000Z', firmato_il: '2026-12-10T09:30:05.000Z',
  richieste: [{ id: 3, titolo: 'Elaborati CILA' }],
  file: [
    { richiesta_id: 3, pratica_cartella: '003 - CILA', percorso: "Presentazione/Tavola 01 - Pianta d'insieme.pdf", nome: "Tavola 01 - Pianta d'insieme.pdf", sha256: H1, aperto_il: '2026-12-10T09:28:00.000Z', aperto_ip: '203.0.113.7' },
    { richiesta_id: 3, pratica_cartella: '003 - CILA', percorso: 'Presentazione/Relazione tecnica.pdf', nome: 'Relazione tecnica.pdf', sha256: H2, aperto_il: '2026-12-10T09:29:10.000Z', aperto_ip: '203.0.113.7' },
  ],
  ...extra,
});
const senzaSpazi = (t) => t.replace(/\s+/g, '');

test("l'attestato riporta firmatario, dichiarazione, file con impronte, IP e ora italiana", async () => {
  const buf = await creaAttestato(firma());
  assert.strictEqual(buf.subarray(0, 4).toString(), '%PDF');
  const t = await testoPdf(null, { dati: buf, pagine: 5 });
  assert.match(t, /Mario Rossi/);
  assert.match(t, /mario@esempio\.it/);
  assert.match(t, /Pianta d.insieme/);
  assert.ok(senzaSpazi(t).includes(H1), 'impronta 1');
  assert.ok(senzaSpazi(t).includes(H2), 'impronta 2');
  assert.match(t, /203\.0\.113\.7/);
  assert.match(t, /10\/12\/2026 alle 10:30:05/);
  assert.match(t, /F-2026-0A1B2C3D/);
  assert.ok(senzaSpazi(t).includes(senzaSpazi(firme.DICHIARAZIONE)), 'dichiarazione');
  assert.match(t, /Identificazione non registrata/);
  assert.match(t, /Via Roma 1, Montevarchi/);
});

test("con l'identificazione registrata l'attestato la riporta", async () => {
  const t = await testoPdf(null, { dati: await creaAttestato(firma({ identificato_il: '2026-11-05', documento_identita: 'C.I. n. CA12345XX' })), pagine: 5 });
  assert.match(t, /identificato dallo studio in data 05\/11\/2026/);
  assert.match(t, /CA12345XX/);
});

test('un attestato con pochi file sta in una pagina (il piè di pagina non aggiunge pagine vuote)', async () => {
  const buf = await creaAttestato(firma());
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false }).promise;
  assert.strictEqual(doc.numPages, 1);
});

test("l'attestato riporta quando il firmatario ha aperto ogni file", async () => {
  const t = await testoPdf(null, { dati: await creaAttestato(firma()), pagine: 5 });
  assert.match(t, /Aperto dal firmatario il 10\/12\/2026 alle 10:28:00/);
  assert.match(t, /Aperto dal firmatario il 10\/12\/2026 alle 10:29:10/);
  assert.match(t, /ha aperto ciascun elaborato prima di approvarlo/);
});
