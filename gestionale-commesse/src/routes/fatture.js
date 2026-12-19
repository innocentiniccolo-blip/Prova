'use strict';
const express = require('express');
const multer = require('multer');
const { estraiFile } = require('../import/zip');
const { importaFile, riabbina } = require('../import/importa');
const { assegnaRiga } = require('../assegnazioni');
const { leggiImpostazione } = require('../db');
const { METODI } = require('../calcoli');
const { numero, testo, id, avvisa, commesseSelezionabili, trova } = require('./util');

const carica = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024, files: 500 } });

module.exports = function rotte(db) {
  const r = express.Router();

  r.get('/fatture', (req, res) => {
    const esito = req.session.esitoImport || null;
    delete req.session.esitoImport;
    const conteggi = db.prepare(`SELECT direzione, COUNT(*) n, MAX(data) ultima, MAX(importata_il) importata FROM fatture GROUP BY direzione`).all();
    res.render('fatture/importa', { titolo: 'Fatture e bolle', esito, conteggi, haPiva: !!leggiImpostazione(db, 'piva_ditta') });
  });

  r.post('/fatture/importa', carica.array('file'), (req, res) => {
    const file = (req.files || []).flatMap((x) => estraiFile(Buffer.from(x.originalname, 'latin1').toString('utf8'), x.buffer));
    try {
      req.session.esitoImport = { ...importaFile(db, file), trovati: file.length };
    } catch (e) {
      req.session.esitoImport = { errore: e.message };
    }
    res.redirect('/fatture');
  });

  r.post('/fatture/riabbina', (req, res) => {
    const n = riabbina(db);
    avvisa(req, n ? `${n} righe assegnate automaticamente.` : 'Nessuna nuova riga riconosciuta. Controlla le parole chiave delle commesse.');
    res.redirect('/fatture/coda');
  });

  r.get('/fatture/coda', (req, res) => {
    const righe = db.prepare(`SELECT r.*, f.id AS fattura_id, f.numero, f.data, f.denominazione, f.direzione, f.causale
      FROM righe r JOIN fatture f ON f.id = r.fattura_id WHERE r.stato = 'da_assegnare' ORDER BY f.data DESC, f.id, r.numero_linea`).all();
    res.render('fatture/coda', { titolo: 'Da assegnare', righe, commesse: commesseSelezionabili(db) });
  });

  /** Azione su più righe della coda: assegna a commessa, sposta nei costi generali, ignora. */
  r.post('/fatture/coda', (req, res) => {
    const ids = [].concat(req.body.righe || []).map(id).filter(Boolean);
    const azione = req.body.azione;
    const commessa = id(req.body.commessa_id);
    if (!ids.length) { avvisa(req, 'Seleziona almeno una riga.'); return res.redirect('/fatture/coda'); }
    if (azione === 'assegna' && !commessa) { avvisa(req, 'Scegli la commessa a cui assegnare le righe.'); return res.redirect('/fatture/coda'); }
    let fatte = 0;
    const saltate = new Set();
    for (const rid of ids) {
      try {
        if (azione === 'assegna') assegnaRiga(db, rid, { stato: 'assegnata', quote: [{ commessa_id: commessa, quota: 1 }] });
        else if (azione === 'generale') assegnaRiga(db, rid, { stato: 'generale' });
        else if (azione === 'ignora') assegnaRiga(db, rid, { stato: 'ignorata' });
        fatte++;
      } catch (e) { if (!e.utente) throw e; saltate.add(e.message); }
    }
    avvisa(req, `${fatte} righe aggiornate.${saltate.size ? ` ${[...saltate].join(' ')}` : ''}`);
    res.redirect('/fatture/coda');
  });

  r.get('/fatture/archivio', (req, res) => {
    const direzione = ['ricevuta', 'emessa'].includes(req.query.direzione) ? req.query.direzione : '';
    const cerca = testo(req.query.cerca);
    const where = [];
    const par = [];
    if (direzione) { where.push('f.direzione = ?'); par.push(direzione); }
    if (cerca) { where.push('(f.denominazione LIKE ? OR f.numero LIKE ? OR EXISTS (SELECT 1 FROM righe r WHERE r.fattura_id = f.id AND r.descrizione LIKE ?))'); par.push(`%${cerca}%`, `%${cerca}%`, `%${cerca}%`); }
    const fatture = db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM righe r WHERE r.fattura_id = f.id AND r.stato = 'da_assegnare') AS in_coda
      FROM fatture f ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY f.data DESC, f.id DESC LIMIT 500`).all(...par);
    res.render('fatture/archivio', { titolo: 'Archivio fatture', fatture, direzione, cerca });
  });

  r.get('/fatture/:id', (req, res) => {
    const fattura = trova(db, 'fatture', req.params.id);
    const righe = db.prepare('SELECT * FROM righe WHERE fattura_id = ? ORDER BY numero_linea, id').all(fattura.id);
    const ass = db.prepare('SELECT a.*, c.codice, c.nome FROM assegnazioni a JOIN commesse c ON c.id = a.commessa_id WHERE a.riga_id IN (SELECT id FROM righe WHERE fattura_id = ?)').all(fattura.id);
    for (const x of righe) x.assegnazioni = ass.filter((a) => a.riga_id === x.id);
    const fornitore = db.prepare('SELECT * FROM fornitori WHERE piva = ?').get(fattura.piva_controparte);
    res.render('fatture/dettaglio', { titolo: `Fattura ${fattura.numero}`, fattura, righe, fornitore, commesse: commesseSelezionabili(db), METODI });
  });

  /** Assegnazione di una singola riga, anche divisa su più commesse (percentuali). */
  r.post('/righe/:id/assegna', (req, res) => {
    const riga = trova(db, 'righe', req.params.id);
    const stato = ['assegnata', 'generale', 'ignorata', 'da_assegnare'].includes(req.body.stato) ? req.body.stato : 'da_assegnare';
    const commesse = [].concat(req.body.commessa_id || []);
    const perc = [].concat(req.body.percentuale || []);
    const scelte = commesse.map((c, i) => ({ commessa_id: id(c), p: testo(perc[i]) })).filter((q) => q.commessa_id);
    // Una sola commessa senza percentuale = 100%; più commesse senza percentuali = parti uguali
    const senzaPerc = scelte.every((q) => !q.p);
    const quote = scelte.map((q) => ({ commessa_id: q.commessa_id, quota: senzaPerc ? 1 : numero(q.p) })).filter((q) => q.quota > 0);
    try {
      assegnaRiga(db, riga.id, { stato, quote, metodo: METODI[req.body.metodo] ? req.body.metodo : undefined });
      avvisa(req, 'Riga aggiornata.');
    } catch (e) { if (!e.utente) throw e; avvisa(req, e.message); }
    res.redirect(`/fatture/${riga.fattura_id}#riga-${riga.id}`);
  });

  r.post('/fatture/:id/elimina', (req, res) => {
    const f = trova(db, 'fatture', req.params.id);
    db.prepare('DELETE FROM fatture WHERE id = ?').run(f.id);
    avvisa(req, `Fattura ${f.numero} di ${f.denominazione} eliminata. Puoi reimportarla quando vuoi.`);
    res.redirect('/fatture/archivio');
  });
  return r;
};
