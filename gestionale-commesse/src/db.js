'use strict';
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS utenti (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nome TEXT NOT NULL,
  password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessioni (sid TEXT PRIMARY KEY, dati TEXT NOT NULL, scade INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS impostazioni (chiave TEXT PRIMARY KEY, valore TEXT);

CREATE TABLE IF NOT EXISTS commesse (
  id INTEGER PRIMARY KEY,
  codice TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  cliente TEXT,
  indirizzo TEXT,
  parole_chiave TEXT NOT NULL DEFAULT '',
  stato TEXT NOT NULL DEFAULT 'attiva' CHECK (stato IN ('preventivo','attiva','chiusa','persa')),
  preventivo REAL NOT NULL DEFAULT 0,
  costi_previsti REAL,
  data_approvazione TEXT,
  data_inizio TEXT,
  data_fine TEXT,
  note TEXT
);
CREATE TABLE IF NOT EXISTS varianti (
  id INTEGER PRIMARY KEY,
  commessa_id INTEGER NOT NULL REFERENCES commesse(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  descrizione TEXT NOT NULL,
  importo REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS spese (
  id INTEGER PRIMARY KEY,
  commessa_id INTEGER NOT NULL REFERENCES commesse(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  descrizione TEXT NOT NULL,
  importo REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS fornitori (
  id INTEGER PRIMARY KEY,
  piva TEXT UNIQUE,
  denominazione TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'fornitore' CHECK (tipo IN ('fornitore','subappaltatore')),
  durc_scadenza TEXT,
  telefono TEXT,
  email TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS fatture (
  id INTEGER PRIMARY KEY,
  direzione TEXT NOT NULL CHECK (direzione IN ('ricevuta','emessa')),
  piva_controparte TEXT NOT NULL,
  denominazione TEXT NOT NULL,
  tipo_documento TEXT,
  numero TEXT NOT NULL,
  data TEXT NOT NULL,
  causale TEXT,
  imponibile REAL NOT NULL DEFAULT 0,
  iva REAL NOT NULL DEFAULT 0,
  totale REAL NOT NULL DEFAULT 0,
  file_nome TEXT,
  importata_il TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (direzione, piva_controparte, numero, data)
);
CREATE TABLE IF NOT EXISTS righe (
  id INTEGER PRIMARY KEY,
  fattura_id INTEGER NOT NULL REFERENCES fatture(id) ON DELETE CASCADE,
  numero_linea INTEGER,
  descrizione TEXT NOT NULL DEFAULT '',
  quantita REAL,
  prezzo REAL,
  importo REAL NOT NULL DEFAULT 0,
  aliquota REAL,
  ddt TEXT,
  stato TEXT NOT NULL DEFAULT 'da_assegnare' CHECK (stato IN ('da_assegnare','assegnata','generale','ignorata'))
);
CREATE INDEX IF NOT EXISTS righe_stato ON righe(stato);
-- Una riga può essere divisa su più commesse (quota = frazione 0..1)
CREATE TABLE IF NOT EXISTS assegnazioni (
  id INTEGER PRIMARY KEY,
  riga_id INTEGER NOT NULL REFERENCES righe(id) ON DELETE CASCADE,
  commessa_id INTEGER NOT NULL REFERENCES commesse(id) ON DELETE CASCADE,
  quota REAL NOT NULL DEFAULT 1,
  origine TEXT NOT NULL DEFAULT 'manuale'
);
CREATE INDEX IF NOT EXISTS assegnazioni_riga ON assegnazioni(riga_id);

CREATE TABLE IF NOT EXISTS dipendenti (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  mansione TEXT,
  costo_orario REAL NOT NULL DEFAULT 0,
  attivo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ore (
  id INTEGER PRIMARY KEY,
  dipendente_id INTEGER NOT NULL REFERENCES dipendenti(id) ON DELETE CASCADE,
  commessa_id INTEGER NOT NULL REFERENCES commesse(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  ore REAL NOT NULL,
  UNIQUE (dipendente_id, commessa_id, data)
);
CREATE TABLE IF NOT EXISTS conguagli (
  id INTEGER PRIMARY KEY,
  dipendente_id INTEGER NOT NULL REFERENCES dipendenti(id) ON DELETE CASCADE,
  mese TEXT NOT NULL,
  costo_reale REAL NOT NULL,
  UNIQUE (dipendente_id, mese)
);

CREATE TABLE IF NOT EXISTS costi_generali (
  id INTEGER PRIMARY KEY,
  descrizione TEXT NOT NULL,
  categoria TEXT,
  importo REAL NOT NULL,
  data_da TEXT NOT NULL,
  data_a TEXT NOT NULL,
  metodo TEXT NOT NULL DEFAULT 'ore' CHECK (metodo IN ('ore','ricavi','costi_diretti','parti_uguali','manuale')),
  riga_id INTEGER REFERENCES righe(id) ON DELETE CASCADE,
  note TEXT
);
CREATE TABLE IF NOT EXISTS quote_manuali (
  costo_id INTEGER NOT NULL REFERENCES costi_generali(id) ON DELETE CASCADE,
  commessa_id INTEGER NOT NULL REFERENCES commesse(id) ON DELETE CASCADE,
  percentuale REAL NOT NULL,
  PRIMARY KEY (costo_id, commessa_id)
);

CREATE TABLE IF NOT EXISTS contratti_sub (
  id INTEGER PRIMARY KEY,
  fornitore_id INTEGER NOT NULL REFERENCES fornitori(id) ON DELETE CASCADE,
  commessa_id INTEGER NOT NULL REFERENCES commesse(id) ON DELETE CASCADE,
  descrizione TEXT,
  importo REAL NOT NULL DEFAULT 0,
  data TEXT
);
CREATE TABLE IF NOT EXISTS pagamenti_sub (
  id INTEGER PRIMARY KEY,
  fornitore_id INTEGER NOT NULL REFERENCES fornitori(id) ON DELETE CASCADE,
  commessa_id INTEGER REFERENCES commesse(id) ON DELETE SET NULL,
  data TEXT NOT NULL,
  importo REAL NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS crediti (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL,
  descrizione TEXT,
  commessa_id INTEGER REFERENCES commesse(id) ON DELETE SET NULL,
  cliente TEXT,
  anno_prima_rata INTEGER NOT NULL,
  importo REAL NOT NULL,
  num_rate INTEGER NOT NULL DEFAULT 1,
  note TEXT
);
CREATE TABLE IF NOT EXISTS utilizzi_f24 (
  id INTEGER PRIMARY KEY,
  credito_id INTEGER NOT NULL REFERENCES crediti(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  importo REAL NOT NULL,
  codice_tributo TEXT,
  note TEXT
);
`;

/** Apre (o crea) il database e applica lo schema. Accetta ':memory:' per i test. */
function apriDb(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

function leggiImpostazione(db, chiave, predefinito = '') {
  const r = db.prepare('SELECT valore FROM impostazioni WHERE chiave = ?').get(chiave);
  return r?.valore ?? predefinito;
}

function scriviImpostazione(db, chiave, valore) {
  db.prepare('INSERT INTO impostazioni (chiave, valore) VALUES (?, ?) ON CONFLICT(chiave) DO UPDATE SET valore = excluded.valore').run(chiave, valore);
}

/** Esegue fn dentro una transazione. */
function transazione(db, fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { apriDb, leggiImpostazione, scriviImpostazione, transazione };
