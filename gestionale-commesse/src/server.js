'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { apriDb, leggiImpostazione, scriviImpostazione } = require('./db');
const { creaApp } = require('./app');

const DATI = process.env.CARTELLA_DATI || path.join(__dirname, '..', 'dati');
fs.mkdirSync(DATI, { recursive: true });
const db = apriDb(path.join(DATI, 'gestionale.sqlite'));

// Chiave delle sessioni: generata al primo avvio e conservata nel database
let segreto = leggiImpostazione(db, 'segreto_sessioni');
if (!segreto) { segreto = crypto.randomBytes(32).toString('hex'); scriviImpostazione(db, 'segreto_sessioni', segreto); }

const PORTA = Number(process.env.PORTA) || 3100;
creaApp({ db, segreto }).listen(PORTA, '0.0.0.0', () => {
  console.log('\n  Gestionale commesse avviato.\n');
  console.log(`  Su questo PC:        http://localhost:${PORTA}`);
  for (const reti of Object.values(os.networkInterfaces())) {
    for (const r of reti || []) {
      if (r.family === 'IPv4' && !r.internal) console.log(`  Dagli altri PC:      http://${r.address}:${PORTA}`);
    }
  }
  console.log(`\n  Dati salvati in:     ${DATI}`);
  console.log('  Per chiudere il programma chiudi questa finestra.\n');
  if (process.env.APRI_BROWSER === '1' && process.platform === 'win32') {
    require('node:child_process').exec(`start "" http://localhost:${PORTA}`);
  }
});
