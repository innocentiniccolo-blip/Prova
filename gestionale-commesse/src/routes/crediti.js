'use strict';
const express = require('express');
const { statoCrediti } = require('../calcoli');
const { numero, testo, dataONull, id, avvisa, commesseSelezionabili, trova } = require('./util');
const { oggi } = require('../formato');

/** Tipi più comuni con il numero di rate previsto dalla norma (modificabile). */
const TIPI = [
  ['Superbonus 110%/90%/70%', 4], ['Bonus casa 50% (ristrutturazioni)', 10], ['Ecobonus 50-65%', 10], ['Sismabonus', 5],
  ['Bonus barriere architettoniche 75%', 5], ['Bonus facciate', 10], ['Altro', 1],
];

module.exports = function rotte(db) {
  const r = express.Router();

  r.get('/crediti', (req, res) => {
    const anno = Number(req.query.anno) || Number(oggi().slice(0, 4));
    res.render('crediti/elenco', { titolo: 'Crediti edilizi', anno, ...statoCrediti(db, anno), TIPI, commesse: commesseSelezionabili(db) });
  });

  r.post('/crediti', (req, res) => {
    const anno = Number(req.body.anno_prima_rata);
    if (!testo(req.body.tipo) || !anno || !numero(req.body.importo)) { avvisa(req, 'Servono tipo, anno della prima rata e importo.'); return res.redirect('/crediti'); }
    const cid = db.prepare('INSERT INTO crediti (tipo, descrizione, commessa_id, cliente, anno_prima_rata, importo, num_rate, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(testo(req.body.tipo), testo(req.body.descrizione), id(req.body.commessa_id), testo(req.body.cliente), anno, numero(req.body.importo), Math.max(1, Math.round(numero(req.body.num_rate)) || 1), testo(req.body.note)).lastInsertRowid;
    avvisa(req, 'Credito aggiunto.');
    res.redirect(`/crediti/${cid}`);
  });

  r.get('/crediti/:id', (req, res) => {
    const c0 = trova(db, 'crediti', req.params.id);
    const anno = Number(oggi().slice(0, 4));
    const c = statoCrediti(db, anno).crediti.find((x) => x.id === c0.id);
    const utilizzi = db.prepare('SELECT * FROM utilizzi_f24 WHERE credito_id = ? ORDER BY data DESC').all(c.id);
    const piano = [];
    for (let y = c.anno_prima_rata; y <= c.ultimo_anno; y++) {
      const usato = utilizzi.filter((u) => u.data.startsWith(String(y))).reduce((s, u) => s + u.importo, 0);
      piano.push({ anno: y, rata: c.rata, usato, perso: y < anno ? Math.max(0, c.rata - usato) : 0, daUsare: y >= anno ? Math.max(0, c.rata - usato) : 0 });
    }
    res.render('crediti/dettaglio', { titolo: c.tipo, c, utilizzi, piano, anno, TIPI, commesse: commesseSelezionabili(db) });
  });

  r.post('/crediti/:id', (req, res) => {
    const c = trova(db, 'crediti', req.params.id);
    db.prepare('UPDATE crediti SET tipo = ?, descrizione = ?, commessa_id = ?, cliente = ?, anno_prima_rata = ?, importo = ?, num_rate = ?, note = ? WHERE id = ?')
      .run(testo(req.body.tipo) || c.tipo, testo(req.body.descrizione), id(req.body.commessa_id), testo(req.body.cliente), Number(req.body.anno_prima_rata) || c.anno_prima_rata,
        numero(req.body.importo), Math.max(1, Math.round(numero(req.body.num_rate)) || 1), testo(req.body.note), c.id);
    avvisa(req, 'Credito salvato.');
    res.redirect(`/crediti/${c.id}`);
  });
  r.post('/crediti/:id/elimina', (req, res) => {
    const c = trova(db, 'crediti', req.params.id);
    db.prepare('DELETE FROM crediti WHERE id = ?').run(c.id);
    avvisa(req, 'Credito eliminato.');
    res.redirect('/crediti');
  });
  r.post('/crediti/:id/utilizzi', (req, res) => {
    const c = trova(db, 'crediti', req.params.id);
    if (numero(req.body.importo) > 0) {
      db.prepare('INSERT INTO utilizzi_f24 (credito_id, data, importo, codice_tributo, note) VALUES (?, ?, ?, ?, ?)')
        .run(c.id, dataONull(req.body.data) || oggi(), numero(req.body.importo), testo(req.body.codice_tributo), testo(req.body.note));
      avvisa(req, 'Utilizzo in F24 registrato.');
    }
    res.redirect(`/crediti/${c.id}`);
  });
  r.post('/crediti/:id/utilizzi/:uid/elimina', (req, res) => {
    db.prepare('DELETE FROM utilizzi_f24 WHERE id = ? AND credito_id = ?').run(Number(req.params.uid), Number(req.params.id));
    res.redirect(`/crediti/${req.params.id}`);
  });
  return r;
};
