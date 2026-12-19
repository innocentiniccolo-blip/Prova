'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { apriDb } = require('../src/db');
const { caricaEsempio } = require('../src/esempio');
const { estraiFile } = require('../src/import/zip');
const { importaFile } = require('../src/import/importa');

test('lo zip di esempio, sui dati di esempio, assegna tre righe e ne lascia una in coda', () => {
  const db = apriDb(':memory:');
  caricaEsempio(db, 2026);
  const file = estraiFile('fatture-esempio.zip', fs.readFileSync(path.join(__dirname, '..', 'esempi', 'fatture-esempio.zip')));
  const e = importaFile(db, file);
  assert.deepEqual([e.importate, e.righe_assegnate, e.righe_in_coda], [1, 3, 1]);
});
