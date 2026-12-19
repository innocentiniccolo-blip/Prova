'use strict';
/**
 * Crea esempi/fatture-esempio.zip: un finto export Aruba per provare l'import
 * (P.IVA della ditta di esempio 01234567890). Uso: node scripts/genera-zip-esempio.js
 */
const path = require('node:path');
const AdmZip = require('adm-zip');
const { generaXml } = require('../src/import/genera-xml');

const ditta = { piva: '01234567890', denominazione: 'Edil Pittura Valdarno Srl (esempio)' };
const forn = { piva: '07788990011', denominazione: 'Ferramenta del Valdarno Snc' };
const zip = new AdmZip();
zip.addFile('IT07788990011_A0001.xml', Buffer.from(generaXml({ cedente: forn, cessionario: ditta, numero: 'FV/901', data: '2026-12-01', righe: [
  { descrizione: 'Guanti da lavoro (magazzino)', quantita: 20, prezzo: 2.1, importo: 42 },
  { descrizione: 'DDT 501 del 25/11 cantiere via Garibaldi', importo: 0 },
  { descrizione: 'Paraspigoli in alluminio', quantita: 30, prezzo: 2.4, importo: 72 },
  { descrizione: 'Silicone sanitario trasparente', quantita: 12, prezzo: 5.9, importo: 70.8 },
  { descrizione: 'DDT 509 del 28/11 via dei Mille', importo: 0 },
  { descrizione: 'Tasselli prolungati cappotto', quantita: 400, prezzo: 0.32, importo: 128 },
] })));
zip.addFile('IT07788990011_A0001_MT_001.xml', Buffer.from('<?xml version="1.0"?><FileMetadati/>'));
const out = path.join(__dirname, '..', 'esempi', 'fatture-esempio.zip');
zip.writeZip(out);
console.log('Creato', out);
