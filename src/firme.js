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
const { Lavori, Pratiche, Utenti } = require('./modelli');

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

db.exec(`
CREATE TABLE IF NOT EXISTS otp_firma (
  id            INTEGER PRIMARY KEY,
  utente_id     INTEGER NOT NULL,
  sessione_hash TEXT NOT NULL,
  richieste     TEXT NOT NULL,
  codice_hash   TEXT NOT NULL DEFAULT '',
  email         TEXT NOT NULL,
  creato        INTEGER NOT NULL,
  scade         INTEGER NOT NULL,
  errori        INTEGER NOT NULL DEFAULT 0,
  usato         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS otp_firma_utente ON otp_firma (utente_id);
CREATE TABLE IF NOT EXISTS firme (
  id                 INTEGER PRIMARY KEY,
  codice_rif         TEXT NOT NULL UNIQUE,
  utente_id          INTEGER NOT NULL,
  nome               TEXT NOT NULL,
  email              TEXT NOT NULL,
  identificato_il    TEXT,
  documento_identita TEXT,
  lavoro_id          INTEGER NOT NULL,
  lavoro_codice      TEXT NOT NULL,
  lavoro_titolo      TEXT NOT NULL,
  lavoro_indirizzo   TEXT,
  dichiarazione      TEXT NOT NULL,
  ip                 TEXT,
  user_agent         TEXT,
  otp_id             INTEGER NOT NULL,
  otp_inviato_il     TEXT NOT NULL,
  otp_email          TEXT,
  firmato_il         TEXT NOT NULL,
  attestato_file     TEXT,
  attestato_sha256   TEXT
);
CREATE INDEX IF NOT EXISTS firme_lavoro ON firme (lavoro_id);
CREATE INDEX IF NOT EXISTS firme_utente ON firme (utente_id);
CREATE TABLE IF NOT EXISTS firme_richieste (
  firma_id     INTEGER NOT NULL REFERENCES firme(id),
  richiesta_id INTEGER NOT NULL REFERENCES richieste_firma(id),
  PRIMARY KEY (firma_id, richiesta_id)
);
CREATE TABLE IF NOT EXISTS firme_file (
  firma_id         INTEGER NOT NULL REFERENCES firme(id),
  richiesta_id     INTEGER NOT NULL,
  pratica_cartella TEXT NOT NULL,
  percorso         TEXT NOT NULL,
  nome             TEXT NOT NULL,
  sha256           TEXT NOT NULL,
  aperto_il        TEXT,
  aperto_ip        TEXT
);
-- Aperture dei file dalla pagina di approvazione: prima di firmare il proprietario deve aprirli tutti
CREATE TABLE IF NOT EXISTS firme_aperture (
  richiesta_id INTEGER NOT NULL REFERENCES richieste_firma(id),
  utente_id    INTEGER NOT NULL,
  pratica_id   INTEGER NOT NULL,
  percorso     TEXT NOT NULL,
  sha256       TEXT NOT NULL,
  aperto_il    TEXT NOT NULL,
  ip           TEXT,
  PRIMARY KEY (richiesta_id, utente_id, pratica_id, percorso)
);
`);

// Database creati con la prima versione di queste tabelle
if (!db.prepare('PRAGMA table_info(firme)').all().some((c) => c.name === 'otp_email')) db.exec('ALTER TABLE firme ADD COLUMN otp_email TEXT');
if (!db.prepare('PRAGMA table_info(firme)').all().some((c) => c.name === 'invio_il')) db.exec('ALTER TABLE firme ADD COLUMN invio_il TEXT; ALTER TABLE firme ADD COLUMN invio_stato TEXT');
if (!db.prepare('PRAGMA table_info(firme_file)').all().some((c) => c.name === 'aperto_il')) db.exec('ALTER TABLE firme_file ADD COLUMN aperto_il TEXT; ALTER TABLE firme_file ADD COLUMN aperto_ip TEXT');

const q = {
  inserisci: db.prepare('INSERT INTO richieste_firma (lavoro_id, lavoro_codice, lavoro_titolo, lavoro_indirizzo, titolo) VALUES (?, ?, ?, ?, ?)'),
  inserisciFile: db.prepare('INSERT INTO richieste_firma_file (richiesta_id, pratica_id, pratica_cartella, percorso, nome, sha256) VALUES (?, ?, ?, ?, ?, ?)'),
  inserisciFirmatario: db.prepare('INSERT INTO richieste_firma_firmatari (richiesta_id, utente_id, nome, email) VALUES (?, ?, ?, ?)'),
  perLavoro: db.prepare('SELECT * FROM richieste_firma WHERE lavoro_id = ? ORDER BY id DESC'),
  perId: db.prepare('SELECT * FROM richieste_firma WHERE id = ?'),
  file: db.prepare('SELECT * FROM richieste_firma_file WHERE richiesta_id = ? ORDER BY pratica_cartella, percorso'),
  firmatari: db.prepare('SELECT * FROM richieste_firma_firmatari WHERE richiesta_id = ? ORDER BY nome'),
  chiudi: db.prepare("UPDATE richieste_firma SET stato = ?, chiuso_il = datetime('now') WHERE id = ?"),
  invio: db.prepare('UPDATE firme SET invio_il = ?, invio_stato = ? WHERE id = ?'),
  annullaInvio: db.prepare('UPDATE otp_firma SET usato = 1, creato = 0 WHERE utente_id = ? AND usato = 0'),
  stato: db.prepare("UPDATE richieste_firma SET stato = ? WHERE id = ? AND stato = 'aperta'"),
  completa: db.prepare("UPDATE richieste_firma SET stato = 'completa', chiuso_il = datetime('now') WHERE id = ? AND stato = 'aperta'"),
  firmatario: db.prepare('SELECT * FROM richieste_firma_firmatari WHERE richiesta_id = ? AND utente_id = ?'),
  collegamento: db.prepare('SELECT ruolo FROM lavori_clienti WHERE lavoro_id = ? AND utente_id = ?'),
  // Codici
  ultimoOtp: db.prepare('SELECT * FROM otp_firma WHERE utente_id = ? ORDER BY id DESC LIMIT 1'),
  nuovoOtp: db.prepare('INSERT INTO otp_firma (utente_id, sessione_hash, richieste, email, creato, scade) VALUES (?, ?, ?, ?, ?, ?)'),
  hashOtp: db.prepare('UPDATE otp_firma SET codice_hash = ? WHERE id = ?'),
  annullaOtp: db.prepare('UPDATE otp_firma SET usato = 1 WHERE utente_id = ? AND usato = 0'),
  erroreOtp: db.prepare('UPDATE otp_firma SET errori = errori + 1 WHERE id = ?'),
  usaOtp: db.prepare('UPDATE otp_firma SET usato = 1 WHERE id = ? AND usato = 0'),
  // Firme
  nuovaFirma: db.prepare(`INSERT INTO firme (codice_rif, utente_id, nome, email, identificato_il, documento_identita, lavoro_id, lavoro_codice,
    lavoro_titolo, lavoro_indirizzo, dichiarazione, ip, user_agent, otp_id, otp_inviato_il, otp_email, firmato_il)
    VALUES (:codice_rif, :utente_id, :nome, :email, :identificato_il, :documento_identita, :lavoro_id, :lavoro_codice,
    :lavoro_titolo, :lavoro_indirizzo, :dichiarazione, :ip, :user_agent, :otp_id, :otp_inviato_il, :otp_email, :firmato_il)`),
  firmaRichiesta: db.prepare('INSERT INTO firme_richieste (firma_id, richiesta_id) VALUES (?, ?)'),
  firmaFile: db.prepare('INSERT INTO firme_file (firma_id, richiesta_id, pratica_cartella, percorso, nome, sha256, aperto_il, aperto_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  apertura: db.prepare(`INSERT INTO firme_aperture (richiesta_id, utente_id, pratica_id, percorso, sha256, aperto_il, ip) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (richiesta_id, utente_id, pratica_id, percorso) DO UPDATE SET sha256 = excluded.sha256, aperto_il = excluded.aperto_il, ip = excluded.ip`),
  aperture: db.prepare('SELECT * FROM firme_aperture WHERE richiesta_id = ? AND utente_id = ?'),
  segnaFirmatario: db.prepare('UPDATE richieste_firma_firmatari SET firma_id = ? WHERE richiesta_id = ? AND utente_id = ? AND firma_id IS NULL'),
  mancanti: db.prepare('SELECT COUNT(*) AS n FROM richieste_firma_firmatari WHERE richiesta_id = ? AND firma_id IS NULL'),
  attestato: db.prepare('UPDATE firme SET attestato_file = ?, attestato_sha256 = ? WHERE id = ?'),
  firmaPerId: db.prepare('SELECT * FROM firme WHERE id = ?'),
  firmeLavoro: db.prepare('SELECT * FROM firme WHERE lavoro_id = ? ORDER BY id DESC'),
  firmeUtente: db.prepare('SELECT * FROM firme WHERE utente_id = ? ORDER BY id DESC'),
  richiesteDellaFirma: db.prepare('SELECT r.id, r.titolo FROM firme_richieste fr JOIN richieste_firma r ON r.id = fr.richiesta_id WHERE fr.firma_id = ? ORDER BY r.id'),
  apertePerUtente: db.prepare(`SELECT r.* FROM richieste_firma r
    JOIN richieste_firma_firmatari f ON f.richiesta_id = r.id AND f.utente_id = :u AND f.firma_id IS NULL
    JOIN lavori l ON l.id = r.lavoro_id AND l.firme = 1
    JOIN lavori_clienti lc ON lc.lavoro_id = r.lavoro_id AND lc.utente_id = :u AND lc.ruolo = 'proprietario'
    JOIN utenti u ON u.id = :u AND u.attivo = 1
    WHERE r.stato = 'aperta' ORDER BY r.lavoro_id, r.id`),
  segnala: db.prepare("UPDATE richieste_firma SET stato = 'problema', nota_problema = ? WHERE id = ? AND stato = 'aperta'"),
  fileDellaFirma: db.prepare('SELECT * FROM firme_file WHERE firma_id = ? ORDER BY richiesta_id, pratica_cartella, percorso'),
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

/** Il firmatario è identificato dallo studio: data e documento agli atti compilati nella scheda cliente. */
const identificato = (utenteId) => { const a = Utenti.perId.get(Number(utenteId)); return Boolean(a && a.identificato_il && a.documento_identita); };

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
  if (!String(lavoro.indirizzo || '').trim()) return { ok: false, motivo: 'Indica l\'indirizzo del lavoro prima di chiedere l\'approvazione: compare nell\'attestato.' };
  if (!titolo) return { ok: false, motivo: 'Indica un titolo per la richiesta.' };
  if (!Array.isArray(file) || !file.length) return { ok: false, motivo: 'Scegli almeno un file da far approvare.' };
  const firmatari = proprietariAttivi(lavoro.id);
  if (!firmatari.length) return { ok: false, motivo: 'Nessun proprietario con accesso attivo collegato al lavoro: non c\'è chi possa firmare.' };
  const senzaIdentita = firmatari.filter((u) => !identificato(u.id));
  if (senzaIdentita.length) return { ok: false, motivo: `Prima di chiedere l\'approvazione registra l\'identificazione di ${senzaIdentita.map((u) => u.nome).join(', ')} nella scheda cliente (data e documento agli atti).` };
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

// ---------- Codice di conferma ----------
const OTP_VALIDO_MS = 10 * 60 * 1000;
const OTP_MAX_ERRORI = 5;
const OTP_INTERVALLO_MS = 60 * 1000;
const sha256 = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const hashCodice = (otpId, codice) => crypto.createHmac('sha256', require('./config').sessionSecret).update(`${otpId}:${codice}`).digest('hex');
const elencoIds = (richiesteIds) => [...new Set((richiesteIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);

/**
 * Richieste che l'utente può firmare adesso: aperte, di un lavoro con le firme attive, dove è firmatario,
 * non ha ancora firmato ed è ancora proprietario attivo del lavoro. Restituisce { righe } oppure { motivo }.
 */
function firmabili(utente, richiesteIds) {
  const elenco = elencoIds(richiesteIds);
  if (!utente || !utente.attivo || !elenco.length) return { motivo: 'Scegli almeno una richiesta da approvare.' };
  if (!identificato(utente.id)) return { motivo: 'Non puoi ancora approvare online: lo studio deve registrare la tua identificazione (data e documento agli atti).' };
  const righe = [];
  for (const id of elenco) {
    const r = q.perId.get(id);
    const lavoro = r && Lavori.perId.get(r.lavoro_id);
    const f = r && q.firmatario.get(r.id, utente.id);
    const legame = r && q.collegamento.get(r.lavoro_id, utente.id);
    if (!r || r.stato !== 'aperta' || !lavoro || !lavoro.firme || !f || f.firma_id || !legame || legame.ruolo !== 'proprietario') {
      return { motivo: 'Una delle richieste scelte non è più da approvare: ricarica la pagina.' };
    }
    if (daAprire(utente.id, r.id).length) return { motivo: `Apri tutti gli elaborati di «${r.titolo}» prima di approvarli.` };
    righe.push(r);
  }
  return { righe, elenco };
}

/**
 * File della richiesta che l'utente non ha ancora aperto, o che ha aperto in una versione diversa
 * da quella inviata (impronta diversa): vanno aperti prima di approvare.
 */
function daAprire(utenteId, richiestaId) {
  const aperti = new Map(q.aperture.all(Number(richiestaId), Number(utenteId)).map((a) => [`${a.pratica_id}|${a.percorso}`, a]));
  return q.file.all(Number(richiestaId)).filter((f) => { const a = aperti.get(`${f.pratica_id}|${f.percorso}`); return !a || a.sha256 !== f.sha256; });
}

/**
 * Il firmatario apre un file dalla pagina di approvazione: si registra quando, da quale IP e quale versione
 * (impronta) ha aperto. Restituisce { ok, abs } con il percorso da inviare, oppure { ok: false, motivo }.
 */
async function registraApertura(utente, richiestaId, praticaId, percorso, ip) {
  const r = q.perId.get(Number(richiestaId));
  const f = r && q.file.all(r.id).find((x) => x.pratica_id === Number(praticaId) && x.percorso === String(percorso));
  const lavoro = r && Lavori.perId.get(r.lavoro_id);
  const firmatario = r && utente && q.firmatario.get(r.id, utente.id);
  const legame = r && utente && q.collegamento.get(r.lavoro_id, utente.id);
  if (!f || !lavoro || !lavoro.firme || r.stato !== 'aperta' || !firmatario || firmatario.firma_id || !legame || legame.ruolo !== 'proprietario' || !utente.attivo) {
    return { ok: false, motivo: 'Documento non disponibile.' };
  }
  const c = controllaFile(lavoro, f.pratica_id, f.percorso);
  if (c.motivo) return { ok: false, motivo: c.motivo };
  const sha = await impronta(c.abs);
  q.apertura.run(r.id, utente.id, f.pratica_id, f.percorso, sha, new Date(modulo._ora()).toISOString(), ip ? String(ip).slice(0, 100) : null);
  return { ok: true, abs: c.abs, nome: f.nome };
}

/** Crea un codice di 6 cifre per firmare le richieste scelte. Il codice si invia all'email dell'utente. */
function creaCodice(utente, sessionId, richiesteIds) {
  const f = firmabili(utente, richiesteIds);
  if (f.motivo) return { ok: false, motivo: f.motivo };
  const ora = modulo._ora();
  const ultimo = q.ultimoOtp.get(utente.id);
  if (ultimo && ora - ultimo.creato < OTP_INTERVALLO_MS) return { ok: false, motivo: 'Hai appena chiesto un codice: attendi un minuto prima di chiederne un altro.' };
  q.annullaOtp.run(utente.id);
  const codice = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const otpId = Number(q.nuovoOtp.run(utente.id, sha256(sessionId), JSON.stringify(f.elenco), utente.email, ora, ora + OTP_VALIDO_MS).lastInsertRowid);
  q.hashOtp.run(hashCodice(otpId, codice), otpId);
  return { ok: true, codice, otpId, scade: ora + OTP_VALIDO_MS };
}

/** Annulla il codice appena inviato (ad esempio se l'email non è partita): il cliente può chiederne subito un altro. */
const annullaCodice = (utenteId) => q.annullaInvio.run(Number(utenteId));

/** Controlla il codice senza consumarlo. Ogni codice sbagliato conta come errore; al quinto il codice non vale più. */
function verificaCodice(utente, sessionId, richiesteIds, codice) {
  const otp = utente && q.ultimoOtp.get(utente.id);
  if (!otp || otp.usato) return { ok: false, motivo: 'Codice non valido: richiedine uno nuovo.' };
  if (otp.errori >= OTP_MAX_ERRORI) return { ok: false, motivo: 'Troppi codici errati: richiedine uno nuovo.' };
  if (modulo._ora() > otp.scade) return { ok: false, motivo: 'Il codice è scaduto: richiedine uno nuovo.' };
  const stesse = otp.sessione_hash === sha256(sessionId) && otp.richieste === JSON.stringify(elencoIds(richiesteIds));
  const atteso = Buffer.from(otp.codice_hash, 'hex');
  const dato = Buffer.from(hashCodice(otp.id, String(codice || '').replace(/\s+/g, '')), 'hex');
  if (!stesse || atteso.length !== dato.length || !crypto.timingSafeEqual(atteso, dato)) {
    q.erroreOtp.run(otp.id);
    return { ok: false, motivo: otp.errori + 1 >= OTP_MAX_ERRORI ? 'Troppi codici errati: richiedine uno nuovo.' : 'Codice errato.' };
  }
  return { ok: true, otp };
}

// ---------- Firma ----------
const cartellaAttestati = () => path.join(require('./config').datiDir, 'attestati');
const percorsoAttestato = (firma) => path.join(cartellaAttestati(), path.basename(firma.attestato_file || `${firma.codice_rif}.pdf`));
/** Restituisce il percorso dell'attestato; se il PDF manca (creazione fallita o cartella persa) lo rigenera dai dati in archivio. */
async function garantisciAttestato(firmaId, { creaPdf = (f) => require('./attestatoPdf').creaAttestato(f) } = {}) {
  const f = firmaPerId(firmaId);
  if (!f) return null;
  const abs = percorsoAttestato(f);
  if (f.attestato_file && fs.existsSync(abs)) return abs;
  // Prima copia: quella archiviata con l'email di conferma, identica a quella inviata al cliente
  const copia = path.join(require('./config').datiDir, 'invii', f.codice_rif, 'allegati', `Attestato ${f.codice_rif}.pdf`);
  const dalArchivio = fs.existsSync(copia) ? fs.readFileSync(copia) : null;
  const buona = dalArchivio && (!f.attestato_sha256 || crypto.createHash('sha256').update(dalArchivio).digest('hex') === f.attestato_sha256) ? dalArchivio : null;
  // Altrimenti si rifà il PDF dai dati: può non essere identico all'originale, quindi l'impronta salvata non si tocca
  const pdf = buona || await creaPdf(f);
  const impronta = crypto.createHash('sha256').update(pdf).digest('hex');
  if (!buona && f.attestato_sha256 && impronta !== f.attestato_sha256) console.warn(`Attestato ${f.codice_rif} rifatto: non identico all'originale`);
  fs.mkdirSync(cartellaAttestati(), { recursive: true });
  const nome = path.basename(f.attestato_file || `${f.codice_rif}.pdf`);
  fs.writeFileSync(path.join(cartellaAttestati(), nome), pdf);
  q.attestato.run(nome, f.attestato_sha256 || impronta, f.id);
  return path.join(cartellaAttestati(), nome);
}
/** Firma per riferimento (es. F-2026-4BA5C641), per la verifica pubblica. */
const firmaPerCodice = (codice) => db.prepare('SELECT id FROM firme WHERE codice_rif = ?').get(String(codice || '').trim().toUpperCase());
/** Il cliente eliminato non deve restare firmatario di richieste ancora aperte. Senza firme: la richiesta si annulla. */
function rimuoviFirmatarioAperto(utenteId) {
  const righe = db.prepare('SELECT DISTINCT richiesta_id FROM richieste_firma_firmatari WHERE utente_id = ? AND firma_id IS NULL').all(Number(utenteId));
  db.prepare('DELETE FROM richieste_firma_firmatari WHERE utente_id = ? AND firma_id IS NULL').run(Number(utenteId));
  for (const { richiesta_id: id } of righe) {
    const r = q.perId.get(id);
    if (!r || r.stato !== 'aperta') continue;
    const rimasti = db.prepare('SELECT COUNT(*) AS n FROM richieste_firma_firmatari WHERE richiesta_id = ? AND firma_id IS NULL').get(id).n;
    if (rimasti === 0) db.prepare("UPDATE richieste_firma SET stato = 'annullata' WHERE id = ? AND stato = 'aperta'").run(id);
  }
  return righe.length;
}
const conDettagli = (f) => f && { ...f, richieste: q.richiesteDellaFirma.all(f.id), file: q.fileDellaFirma.all(f.id) };
const firmaPerId = (id) => conDettagli(q.firmaPerId.get(Number(id)));
const firmeLavoro = (lavoroId) => q.firmeLavoro.all(lavoroId).map(conDettagli);
const firmeUtente = (utenteId) => q.firmeUtente.all(utenteId).map(conDettagli);

/** Ricontrolla i file di una richiesta: devono essere ancora visibili e identici a quando è stata inviata. */
async function richiestaAncoraValida(r) {
  const lavoro = Lavori.perId.get(r.lavoro_id);
  for (const f of q.file.all(r.id)) {
    const c = lavoro && controllaFile(lavoro, f.pratica_id, f.percorso);
    if (!c || c.motivo) return `«${f.nome}» non più visibile al cliente`;
    if (await impronta(c.abs) !== f.sha256) return `«${f.nome}» modificato dopo l'invio della richiesta`;
  }
  return null;
}

/**
 * Registra la firma delle richieste scelte, dopo aver controllato il codice.
 * Le richieste con file cambiati o non più visibili passano a "da rifare"; le altre si firmano.
 * Una firma (e un attestato) per ogni lavoro coinvolto.
 */
async function firma({ utente, sessionId, richiesteIds, codice, ip, userAgent }, { creaPdf = (f) => require('./attestatoPdf').creaAttestato(f) } = {}) {
  const v = verificaCodice(utente, sessionId, richiesteIds, codice);
  if (!v.ok) return v;
  const f = firmabili(utente, richiesteIds);
  if (f.motivo) return { ok: false, motivo: f.motivo };
  // Il codice si consuma subito: un secondo invio dello stesso modulo non firma due volte
  if (q.usaOtp.run(v.otp.id).changes !== 1) return { ok: false, motivo: 'Codice già usato: richiedine uno nuovo.' };

  const daRifare = [];
  const valide = [];
  for (const r of f.righe) {
    const motivo = await richiestaAncoraValida(r);
    if (motivo) { if (q.stato.run('da_rifare', r.id).changes === 1) daRifare.push({ id: r.id, titolo: r.titolo, lavoro_id: r.lavoro_id, motivo }); } else valide.push(r);
  }
  const perLavoro = new Map();
  for (const r of valide) perLavoro.set(r.lavoro_id, [...(perLavoro.get(r.lavoro_id) || []), r]);

  const quando = new Date(modulo._ora());
  const fatte = [];
  const completate = [];
  const u = require('./modelli').Utenti.perId.get(utente.id);
  if (!u) return { ok: false, motivo: 'Utente non trovato.' };
  db.exec('BEGIN');
  try {
    for (const [lavoroId, tutte] of perLavoro) {
      // Durante il ricalcolo delle impronte lo studio può aver annullato la richiesta o scollegato il cliente:
      // dentro la transazione si ricontrolla tutto, così una richiesta annullata non risulta mai firmata
      const richieste = tutte.filter((r) => !firmabili(u, [r.id]).motivo);
      if (!richieste.length) continue;
      const r0 = richieste[0];
      const codiceRif = `F-${quando.getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const id = Number(q.nuovaFirma.run({
        codice_rif: codiceRif, utente_id: u.id, nome: u.nome, email: u.email,
        identificato_il: u.identificato_il || null, documento_identita: u.documento_identita || null,
        lavoro_id: lavoroId, lavoro_codice: r0.lavoro_codice, lavoro_titolo: r0.lavoro_titolo, lavoro_indirizzo: r0.lavoro_indirizzo,
        dichiarazione: DICHIARAZIONE, ip: ip ? String(ip).slice(0, 100) : null, user_agent: userAgent ? String(userAgent).slice(0, 500) : null,
        otp_id: v.otp.id, otp_inviato_il: new Date(v.otp.creato).toISOString(), otp_email: v.otp.email, firmato_il: quando.toISOString(),
      }).lastInsertRowid);
      for (const r of richieste) {
        q.firmaRichiesta.run(id, r.id);
        const aperti = new Map(q.aperture.all(r.id, u.id).map((a) => [`${a.pratica_id}|${a.percorso}`, a]));
        for (const x of q.file.all(r.id)) {
          const a = aperti.get(`${x.pratica_id}|${x.percorso}`);
          q.firmaFile.run(id, r.id, x.pratica_cartella, x.percorso, x.nome, x.sha256, a ? a.aperto_il : null, a ? a.ip : null);
        }
        q.segnaFirmatario.run(id, r.id, u.id);
        if (q.mancanti.get(r.id).n === 0 && q.completa.run(r.id).changes === 1) completate.push(r.id);
      }
      fatte.push({ id, lavoro_id: lavoroId, codice_rif: codiceRif });
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  // Attestati: generati una volta sola e mai più modificati
  fs.mkdirSync(cartellaAttestati(), { recursive: true });
  for (const x of fatte) {
    try {
      const pdf = await creaPdf(firmaPerId(x.id));
      const nome = `${x.codice_rif}.pdf`;
      fs.writeFileSync(path.join(cartellaAttestati(), nome), pdf, { flag: 'wx' });
      q.attestato.run(nome, crypto.createHash('sha256').update(pdf).digest('hex'), x.id);
    } catch (e) { console.error(`Attestato ${x.codice_rif} non creato:`, e); }
  }
  return { ok: true, firme: fatte, daRifare, completate };
}

/** Richieste che l'utente deve ancora approvare (aperte, firme attive, è ancora proprietario attivo). */
const daApprovare = (utenteId) => q.apertePerUtente.all({ u: utenteId }).map(completa);

/** Il proprietario segnala un problema: la richiesta si ferma finché lo studio non ne invia una nuova. */
function segnalaProblema(utente, richiestaId, nota) {
  nota = String(nota || '').trim().slice(0, 2000);
  if (!nota) return null;
  const r = daApprovare(utente.id).find((x) => x.id === Number(richiestaId));
  if (!r || q.segnala.run(`${utente.nome}: ${nota}`, r.id).changes !== 1) return null;
  return richiesta(r.id);
}

// Impronte dei file attuali per il confronto nel pannello: ricalcolate solo se cambiano dimensione o data
const cacheImpronte = new Map();
const statistiche = { letture: 0 };
async function improntaAttuale(abs) {
  const st = fs.statSync(abs);
  const c = cacheImpronte.get(abs);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.sha256;
  statistiche.letture++;
  const sha = await impronta(abs);
  cacheImpronte.set(abs, { size: st.size, mtimeMs: st.mtimeMs, sha256: sha });
  return sha;
}

/** Confronta i file firmati con quelli attuali: cambiato = impronta diversa o file non più presente. */
async function confrontaFirma(lavoro, firma) {
  const out = [];
  for (const f of firma.file) {
    const r = q.file.all(f.richiesta_id).find((x) => x.percorso === f.percorso && x.pratica_cartella === f.pratica_cartella);
    const abs = archivio.fileDocumento(lavoro, f.pratica_cartella, f.percorso);
    out.push({ ...f, pratica_id: r ? r.pratica_id : null, cambiato: !abs || await improntaAttuale(abs) !== f.sha256 });
  }
  return out;
}

/** Lavoro eliminato (senza firme): le sue richieste non servono più e non devono riaffiorare se l'id viene riusato. */
function eliminaRichiesteLavoro(lavoroId) {
  const righe = db.prepare('SELECT id FROM richieste_firma r WHERE lavoro_id = ? AND NOT EXISTS (SELECT 1 FROM firme_richieste fr WHERE fr.richiesta_id = r.id)').all(Number(lavoroId));
  for (const r of righe) {
    db.prepare('DELETE FROM firme_aperture WHERE richiesta_id = ?').run(r.id);
    db.prepare('DELETE FROM richieste_firma_file WHERE richiesta_id = ?').run(r.id);
    db.prepare('DELETE FROM richieste_firma_firmatari WHERE richiesta_id = ?').run(r.id);
    db.prepare('DELETE FROM richieste_firma WHERE id = ?').run(r.id);
  }
  return righe.length;
}

// ---------- Conservazione ----------
const ANNI_CONSERVAZIONE = 10;
const haFirme = {
  lavoro: (lavoroId) => Boolean(db.prepare('SELECT 1 FROM firme WHERE lavoro_id = ? LIMIT 1').get(Number(lavoroId))),
  utente: (utenteId) => Boolean(db.prepare('SELECT 1 FROM firme WHERE utente_id = ? LIMIT 1').get(Number(utenteId))),
};

/** Cancella firme e attestati più vecchi di 10 anni, poi le richieste chiuse da più di 10 anni rimaste senza firme. */
function pulisci() {
  const limite = new Date(modulo._ora());
  limite.setFullYear(limite.getFullYear() - ANNI_CONSERVAZIONE);
  const vecchie = db.prepare('SELECT * FROM firme WHERE firmato_il < ?').all(limite.toISOString());
  db.exec('BEGIN');
  try {
    for (const f of vecchie) {
      db.prepare('DELETE FROM firme_file WHERE firma_id = ?').run(f.id);
      db.prepare('DELETE FROM firme_richieste WHERE firma_id = ?').run(f.id);
      db.prepare('DELETE FROM firme_aperture WHERE utente_id = ? AND richiesta_id IN (SELECT richiesta_id FROM richieste_firma_firmatari WHERE firma_id = ?)').run(f.utente_id, f.id);
      db.prepare('UPDATE richieste_firma_firmatari SET firma_id = NULL WHERE firma_id = ?').run(f.id);
      db.prepare('DELETE FROM firme WHERE id = ?').run(f.id);
    }
    const sqlLimite = limite.toISOString().slice(0, 19).replace('T', ' ');
    const richieste = db.prepare(`SELECT id FROM richieste_firma r WHERE COALESCE(chiuso_il, creato_il) < ?
      AND NOT EXISTS (SELECT 1 FROM firme_richieste fr WHERE fr.richiesta_id = r.id)`).all(sqlLimite);
    for (const r of richieste) {
      db.prepare('DELETE FROM firme_aperture WHERE richiesta_id = ?').run(r.id);
      db.prepare('DELETE FROM richieste_firma_file WHERE richiesta_id = ?').run(r.id);
      db.prepare('DELETE FROM richieste_firma_firmatari WHERE richiesta_id = ?').run(r.id);
      db.prepare('DELETE FROM richieste_firma WHERE id = ?').run(r.id);
    }
    db.prepare('DELETE FROM otp_firma WHERE scade < ?').run(modulo._ora() - 24 * 60 * 60 * 1000);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  for (const f of vecchie) fs.rmSync(percorsoAttestato(f), { force: true });
  if (vecchie.length) console.log(`[privacy] Cancellate ${vecchie.length} firme online più vecchie di ${ANNI_CONSERVAZIONE} anni`);
  return vecchie.length;
}

const modulo = module.exports = { STATI, DICHIARAZIONE, impronta, controllaFile, creaRichiesta, richiesteLavoro, richiesta, annulla, proprietariAttivi, identificato, firmabili, creaCodice, annullaCodice, verificaCodice, OTP_VALIDO_MS, Q: q, garantisciAttestato, firmaPerCodice, rimuoviFirmatarioAperto, cartellaAttestati,
  daApprovare, segnalaProblema, daAprire, registraApertura, confrontaFirma, improntaAttuale, statistiche, eliminaRichiesteLavoro, haFirme, pulisci, ANNI_CONSERVAZIONE,
  firma, firmaPerId, firmeLavoro, firmeUtente, percorsoAttestato,
  _ora: () => Date.now(), // sostituibile nelle prove
};
