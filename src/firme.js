'use strict';
/**
 * Firme online degli elaborati.
 *
 * Lo studio chiede ai proprietari di un lavoro di approvare alcuni file visibili (di solito quelli della
 * cartella "Presentazione"), anche di più pratiche. Ogni proprietario approva per conto suo, con un codice
 * ricevuto via email: è una firma elettronica semplice, che prova la presa visione e l'approvazione.
 * La firma è legata al contenuto esatto dei file tramite impronta SHA-256.
 *
 * Le tabelle non sono collegate in cascata a lavori, utenti e pratiche: sono prove da conservare
 * (10 anni), quindi copiano i dati che servono a leggerle da sole.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');
const archivio = require('./archivio');
const pubblicati = require('./pubblicati');
const ruoli = require('./ruoli');
const { Lavori, Pratiche } = require('./modelli');

const STATI = ['aperta', 'completa', 'problema', 'da_rifare', 'annullata'];
const DICHIARAZIONE = 'Dichiaro di aver preso visione degli elaborati sotto elencati e di approvarli, autorizzando lo studio a presentarli agli enti competenti in mio nome, in forza della procura conferita.';

db.exec(`
CREATE TABLE IF NOT EXISTS richieste_firma (
  id               INTEGER PRIMARY KEY,
  lavoro_id        INTEGER NOT NULL,
  lavoro_codice    TEXT NOT NULL,
  lavoro_titolo    TEXT NOT NULL,
  lavoro_indirizzo TEXT,
  titolo           TEXT NOT NULL,
  stato            TEXT NOT NULL DEFAULT 'aperta' CHECK (stato IN (${STATI.map((s) => `'${s}'`).join(',')})),
  nota_problema    TEXT,
  creato_il        TEXT NOT NULL DEFAULT (datetime('now')),
  chiuso_il        TEXT
);
CREATE INDEX IF NOT EXISTS richieste_firma_lavoro ON richieste_firma (lavoro_id);
CREATE TABLE IF NOT EXISTS richieste_firma_file (
  richiesta_id     INTEGER NOT NULL REFERENCES richieste_firma(id),
  pratica_id       INTEGER NOT NULL,
  pratica_cartella TEXT NOT NULL,
  percorso         TEXT NOT NULL,
  nome             TEXT NOT NULL,
  sha256           TEXT NOT NULL,
  PRIMARY KEY (richiesta_id, pratica_id, percorso)
);
CREATE TABLE IF NOT EXISTS richieste_firma_firmatari (
  richiesta_id INTEGER NOT NULL REFERENCES richieste_firma(id),
  utente_id    INTEGER NOT NULL,
  nome         TEXT NOT NULL,
  email        TEXT NOT NULL,
  firma_id     INTEGER,
  PRIMARY KEY (richiesta_id, utente_id)
);
`);

const q = {
  inserisci: db.prepare('INSERT INTO richieste_firma (lavoro_id, lavoro_codice, lavoro_titolo, lavoro_indirizzo, titolo) VALUES (?, ?, ?, ?, ?)'),
  inserisciFile: db.prepare('INSERT INTO richieste_firma_file (richiesta_id, pratica_id, pratica_cartella, percorso, nome, sha256) VALUES (?, ?, ?, ?, ?, ?)'),
  inserisciFirmatario: db.prepare('INSERT INTO richieste_firma_firmatari (richiesta_id, utente_id, nome, email) VALUES (?, ?, ?, ?)'),
  perLavoro: db.prepare('SELECT * FROM richieste_firma WHERE lavoro_id = ? ORDER BY id DESC'),
  perId: db.prepare('SELECT * FROM richieste_firma WHERE id = ?'),
  file: db.prepare('SELECT * FROM richieste_firma_file WHERE richiesta_id = ? ORDER BY pratica_cartella, percorso'),
  firmatari: db.prepare('SELECT * FROM richieste_firma_firmatari WHERE richiesta_id = ? ORDER BY nome'),
  chiudi: db.prepare("UPDATE richieste_firma SET stato = ?, chiuso_il = datetime('now') WHERE id = ?"),
  stato: db.prepare('UPDATE richieste_firma SET stato = ? WHERE id = ?'),
};

/** Impronta SHA-256 (esadecimale) del contenuto del file, letta a pezzi per i file grandi. */
function impronta(abs) {
  return new Promise((ok, ko) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(abs).on('error', ko).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex')));
  });
}

/** Proprietari attivi del lavoro: sono loro a firmare. */
const proprietariAttivi = (lavoroId) => Lavori.clienti.all(lavoroId).filter((c) => c.ruolo === 'proprietario' && c.attivo);

/**
 * Il file si può far firmare? Restituisce { abs, pratica } oppure { motivo }.
 * Solo file di una pratica del lavoro, non sensibili e visibili al proprietario in questo momento.
 */
function controllaFile(lavoro, praticaId, percorso) {
  const p = Pratiche.perId.get(Number(praticaId), lavoro.id);
  if (!p) return { motivo: 'la pratica non appartiene a questo lavoro' };
  const rel = String(percorso || '');
  const sensibile = pubblicati.sembraSensibile(rel);
  if (sensibile) return { motivo: `«${path.basename(rel)}»: il nome indica ${sensibile}, non si può far firmare` };
  const pratica = ruoli.perRuolo(p, 'proprietario');
  if (!pubblicati.visibile(lavoro, pratica, rel)) return { motivo: `«${path.basename(rel)}» non è visibile al cliente` };
  const abs = archivio.fileDocumento(lavoro, pratica.cartella, rel);
  if (!abs) return { motivo: `«${path.basename(rel)}» non trovato` };
  return { abs, pratica };
}

/** Crea una richiesta di approvazione. file: [{ praticaId, percorso }]. */
async function creaRichiesta(lavoro, titolo, file) {
  titolo = String(titolo || '').trim().slice(0, 120);
  if (!lavoro || !lavoro.firme) return { ok: false, motivo: 'Firme online non attive per questo lavoro.' };
  if (!titolo) return { ok: false, motivo: 'Indica un titolo per la richiesta.' };
  if (!Array.isArray(file) || !file.length) return { ok: false, motivo: 'Scegli almeno un file da far approvare.' };
  const firmatari = proprietariAttivi(lavoro.id);
  if (!firmatari.length) return { ok: false, motivo: 'Nessun proprietario con accesso attivo collegato al lavoro: non c\'è chi possa firmare.' };
  const righe = [];
  const visti = new Set();
  for (const f of file) {
    const c = controllaFile(lavoro, f.praticaId, f.percorso);
    if (c.motivo) return { ok: false, motivo: c.motivo };
    const chiave = `${c.pratica.id}|${f.percorso}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    righe.push({ pratica: c.pratica, percorso: String(f.percorso), sha256: await impronta(c.abs) });
  }
  db.exec('BEGIN');
  try {
    const id = Number(q.inserisci.run(lavoro.id, lavoro.codice, lavoro.titolo, lavoro.indirizzo || null, titolo).lastInsertRowid);
    for (const r of righe) q.inserisciFile.run(id, r.pratica.id, r.pratica.cartella, r.percorso, path.basename(r.percorso), r.sha256);
    for (const u of firmatari) q.inserisciFirmatario.run(id, u.id, u.nome, u.email);
    db.exec('COMMIT');
    return { ok: true, id };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const completa = (r) => r && { ...r, file: q.file.all(r.id), firmatari: q.firmatari.all(r.id) };

/** Richieste di un lavoro, dalla più recente, con file e firmatari. */
const richiesteLavoro = (lavoroId) => q.perLavoro.all(lavoroId).map(completa);
const richiesta = (id) => completa(q.perId.get(Number(id)));

/** Annulla una richiesta non ancora completa. */
function annulla(lavoroId, richiestaId) {
  const r = q.perId.get(Number(richiestaId));
  if (!r || r.lavoro_id !== Number(lavoroId) || ['completa', 'annullata'].includes(r.stato)) return false;
  q.chiudi.run('annullata', r.id);
  return true;
}

module.exports = { STATI, DICHIARAZIONE, impronta, controllaFile, creaRichiesta, richiesteLavoro, richiesta, annulla, proprietariAttivi, Q: q };
