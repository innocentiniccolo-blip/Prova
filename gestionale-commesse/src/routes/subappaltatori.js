'use strict';
const express = require('express');
const { numero, testo, dataONull, id, avvisa, commesseSelezionabili, trova } = require('./util');
const { pulisciPiva } = require('../import/importa');
const { oggi } = require('../formato');

/** Numeri di un subappaltatore: contratti, fatturato per commessa, pagato, da pagare. */
function situazione(db, fornitore) {
  const contratti = db.prepare('SELECT cs.*, c.codice, c.nome FROM contratti_sub cs JOIN commesse c ON c.id = cs.commessa_id WHERE cs.fornitore_id = ? ORDER BY c.codice DESC').all(fornitore.id);
  const fatturatoCommessa = new Map(db.prepare(`SELECT a.commessa_id, SUM(r.importo * a.quota) AS importo FROM fatture f JOIN righe r ON r.fattura_id = f.id
    JOIN assegnazioni a ON a.riga_id = r.id WHERE f.direzione = 'ricevuta' AND f.piva_controparte = ? AND r.stato = 'assegnata' GROUP BY a.commessa_id`).all(fornitore.piva || '').map((x) => [x.commessa_id, x.importo]));
  for (const c of contratti) { c.fatturato = fatturatoCommessa.get(c.commessa_id) || 0; c.residuo = c.importo - c.fatturato; }
  const fatture = db.prepare("SELECT * FROM fatture WHERE direzione = 'ricevuta' AND piva_controparte = ? ORDER BY data DESC").all(fornitore.piva || '');
  const pagamenti = db.prepare('SELECT p.*, c.codice, c.nome FROM pagamenti_sub p LEFT JOIN commesse c ON c.id = p.commessa_id WHERE p.fornitore_id = ? ORDER BY p.data DESC').all(fornitore.id);
  const fatturato_totale = fatture.reduce((s, f) => s + f.totale, 0);
  const pagato = pagamenti.reduce((s, p) => s + p.importo, 0);
  return {
    contratti, fatture, pagamenti, fatturato_totale, pagato, da_pagare: fatturato_totale - pagato,
    pattuito: contratti.reduce((s, c) => s + c.importo, 0), fatturato_contratti: contratti.reduce((s, c) => s + c.fatturato, 0),
  };
}

function statoDurc(scadenza) {
  if (!scadenza) return { classe: 'stato-chiusa', testo: 'DURC non inserito' };
  const tra30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  if (scadenza < oggi()) return { classe: 'stato-persa', testo: `DURC scaduto il ${scadenza.split('-').reverse().join('/')}` };
  if (scadenza <= tra30) return { classe: 'stato-preventivo', testo: `DURC in scadenza il ${scadenza.split('-').reverse().join('/')}` };
  return { classe: 'stato-attiva', testo: `DURC valido fino al ${scadenza.split('-').reverse().join('/')}` };
}

module.exports = function rotte(db) {
  const r = express.Router();

  r.get('/subappaltatori', (req, res) => {
    const subs = db.prepare("SELECT * FROM fornitori WHERE tipo = 'subappaltatore' ORDER BY denominazione").all()
      .map((s) => ({ ...s, ...situazione(db, s), durc: statoDurc(s.durc_scadenza) }));
    res.render('subappaltatori/elenco', { titolo: 'Subappaltatori', subs });
  });

  r.post('/subappaltatori', (req, res) => {
    const nome = testo(req.body.denominazione);
    if (!nome) { avvisa(req, 'Inserisci il nome del subappaltatore.'); return res.redirect('/subappaltatori'); }
    const piva = pulisciPiva(req.body.piva) || null;
    const esiste = piva && db.prepare('SELECT id FROM fornitori WHERE piva = ?').get(piva);
    let fid;
    if (esiste) { db.prepare("UPDATE fornitori SET tipo = 'subappaltatore' WHERE id = ?").run(esiste.id); fid = esiste.id; }
    else fid = db.prepare("INSERT INTO fornitori (piva, denominazione, tipo) VALUES (?, ?, 'subappaltatore')").run(piva, nome).lastInsertRowid;
    res.redirect(`/subappaltatori/${fid}`);
  });

  r.get('/subappaltatori/fornitori', (req, res) => {
    const fornitori = db.prepare(`SELECT fo.*, (SELECT COUNT(*) FROM fatture f WHERE f.direzione = 'ricevuta' AND f.piva_controparte = fo.piva) AS n_fatture,
      (SELECT COALESCE(SUM(imponibile), 0) FROM fatture f WHERE f.direzione = 'ricevuta' AND f.piva_controparte = fo.piva) AS imponibile
      FROM fornitori fo ORDER BY fo.denominazione`).all();
    res.render('subappaltatori/fornitori', { titolo: 'Fornitori', fornitori });
  });
  r.post('/subappaltatori/fornitori/:id/tipo', (req, res) => {
    const fo = trova(db, 'fornitori', req.params.id);
    const tipo = req.body.tipo === 'subappaltatore' ? 'subappaltatore' : 'fornitore';
    db.prepare('UPDATE fornitori SET tipo = ? WHERE id = ?').run(tipo, fo.id);
    avvisa(req, `${fo.denominazione}: ora è ${tipo === 'subappaltatore' ? 'un subappaltatore (i suoi costi vanno in Subappalti)' : 'un fornitore di materiali'}.`);
    res.redirect(`/subappaltatori/fornitori#f${fo.id}`);
  });

  r.get('/subappaltatori/:id', (req, res) => {
    const s = trova(db, 'fornitori', req.params.id);
    res.render('subappaltatori/dettaglio', { titolo: s.denominazione, s, x: situazione(db, s), durc: statoDurc(s.durc_scadenza), commesse: commesseSelezionabili(db) });
  });
  r.post('/subappaltatori/:id', (req, res) => {
    const s = trova(db, 'fornitori', req.params.id);
    const piva = pulisciPiva(req.body.piva) || null;
    if (piva && piva !== s.piva && db.prepare('SELECT 1 FROM fornitori WHERE piva = ? AND id <> ?').get(piva, s.id)) {
      avvisa(req, 'Esiste già un fornitore con questa P.IVA: rendilo subappaltatore dalla pagina Fornitori.');
      return res.redirect(`/subappaltatori/${s.id}`);
    }
    db.prepare('UPDATE fornitori SET denominazione = ?, piva = ?, durc_scadenza = ?, telefono = ?, email = ?, note = ? WHERE id = ?')
      .run(testo(req.body.denominazione) || s.denominazione, piva, dataONull(req.body.durc_scadenza), testo(req.body.telefono), testo(req.body.email), testo(req.body.note), s.id);
    avvisa(req, 'Dati salvati.');
    res.redirect(`/subappaltatori/${s.id}`);
  });
  r.post('/subappaltatori/:id/contratti', (req, res) => {
    const s = trova(db, 'fornitori', req.params.id);
    if (id(req.body.commessa_id)) {
      db.prepare('INSERT INTO contratti_sub (fornitore_id, commessa_id, descrizione, importo, data) VALUES (?, ?, ?, ?, ?)')
        .run(s.id, id(req.body.commessa_id), testo(req.body.descrizione), numero(req.body.importo), dataONull(req.body.data));
    }
    res.redirect(`/subappaltatori/${s.id}#contratti`);
  });
  r.post('/subappaltatori/:id/contratti/:cid/elimina', (req, res) => {
    db.prepare('DELETE FROM contratti_sub WHERE id = ? AND fornitore_id = ?').run(Number(req.params.cid), Number(req.params.id));
    res.redirect(`/subappaltatori/${req.params.id}#contratti`);
  });
  r.post('/subappaltatori/:id/pagamenti', (req, res) => {
    const s = trova(db, 'fornitori', req.params.id);
    if (numero(req.body.importo)) {
      db.prepare('INSERT INTO pagamenti_sub (fornitore_id, commessa_id, data, importo, note) VALUES (?, ?, ?, ?, ?)')
        .run(s.id, id(req.body.commessa_id), dataONull(req.body.data) || oggi(), numero(req.body.importo), testo(req.body.note));
    }
    res.redirect(`/subappaltatori/${s.id}#pagamenti`);
  });
  r.post('/subappaltatori/:id/pagamenti/:pid/elimina', (req, res) => {
    db.prepare('DELETE FROM pagamenti_sub WHERE id = ? AND fornitore_id = ?').run(Number(req.params.pid), Number(req.params.id));
    res.redirect(`/subappaltatori/${req.params.id}#pagamenti`);
  });
  return r;
};
