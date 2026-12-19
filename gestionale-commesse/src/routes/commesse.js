'use strict';
const express = require('express');
const { riepilogoCommesse, movimenti, ETICHETTE, CATEGORIE_COSTO, tondo } = require('../calcoli');
const { numero, testo, dataONull, avvisa, trova } = require('./util');
const { paroleChiave } = require('../import/abbina');
const { oggi } = require('../formato');

const STATI = { preventivo: 'Preventivo (da approvare)', attiva: 'Attiva (cantiere in corso)', chiusa: 'Chiusa', persa: 'Persa / non approvata' };

/** Dall'indirizzo "Via Roma 12, Montevarchi" ricava la parola chiave "via roma". */
function paroleDaIndirizzo(indirizzo) {
  const via = String(indirizzo || '').split(',')[0].replace(/\b\d+[a-z]?\b/gi, '').replace(/\s+/g, ' ').trim();
  return via ? paroleChiave(via).join('\n') : '';
}

function prossimoCodice(db) {
  const anno = oggi().slice(0, 4);
  const ultimo = db.prepare('SELECT codice FROM commesse WHERE codice LIKE ? ORDER BY codice DESC LIMIT 1').get(`${anno}-%`);
  const n = ultimo ? Number(ultimo.codice.split('-')[1]) + 1 : 1;
  return `${anno}-${String(n || 1).padStart(3, '0')}`;
}

function datiDaModulo(body) {
  return {
    nome: testo(body.nome), cliente: testo(body.cliente), indirizzo: testo(body.indirizzo),
    parole_chiave: testo(body.parole_chiave) ? paroleChiave(body.parole_chiave).join('\n') : paroleDaIndirizzo(body.indirizzo),
    stato: STATI[body.stato] ? body.stato : 'attiva',
    preventivo: numero(body.preventivo),
    costi_previsti: testo(body.costi_previsti) ? numero(body.costi_previsti) : null,
    data_approvazione: dataONull(body.data_approvazione), data_inizio: dataONull(body.data_inizio), data_fine: dataONull(body.data_fine),
    note: testo(body.note),
  };
}

module.exports = function rotte(db) {
  const r = express.Router();

  r.get('/commesse', (req, res) => {
    const filtro = STATI[req.query.stato] ? req.query.stato : '';
    const tutte = riepilogoCommesse(db);
    const elenco = filtro ? tutte.filter((c) => c.stato === filtro) : tutte.filter((c) => c.stato !== 'persa');
    res.render('commesse/elenco', { titolo: 'Commesse', elenco, filtro, STATI });
  });

  r.get('/commesse/nuova', (req, res) => {
    res.render('commesse/modulo', { titolo: 'Nuova commessa', c: { stato: 'attiva', codice: prossimoCodice(db) }, STATI });
  });

  r.post('/commesse', (req, res) => {
    const d = datiDaModulo(req.body);
    if (!d.nome) return res.status(400).render('commesse/modulo', { titolo: 'Nuova commessa', c: { ...d, codice: testo(req.body.codice) }, STATI, errore: 'Il nome della commessa è obbligatorio.' });
    let codice = testo(req.body.codice) || prossimoCodice(db);
    if (db.prepare('SELECT 1 FROM commesse WHERE codice = ?').get(codice)) codice = prossimoCodice(db);
    if (d.stato === 'attiva' && !d.data_approvazione) d.data_approvazione = oggi();
    const info = db.prepare(`INSERT INTO commesse (codice, nome, cliente, indirizzo, parole_chiave, stato, preventivo, costi_previsti, data_approvazione, data_inizio, data_fine, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(codice, d.nome, d.cliente, d.indirizzo, d.parole_chiave, d.stato, d.preventivo, d.costi_previsti, d.data_approvazione, d.data_inizio, d.data_fine, d.note);
    avvisa(req, `Commessa ${codice} creata.`);
    res.redirect(`/commesse/${info.lastInsertRowid}`);
  });

  r.get('/commesse/:id', (req, res) => {
    const c0 = trova(db, 'commesse', req.params.id);
    const movs = movimenti(db);
    const c = riepilogoCommesse(db, { movs }).find((x) => x.id === c0.id);
    const varianti = db.prepare('SELECT * FROM varianti WHERE commessa_id = ? ORDER BY data').all(c.id);
    const spese = db.prepare('SELECT * FROM spese WHERE commessa_id = ? ORDER BY data DESC').all(c.id);
    const righe = db.prepare(`SELECT r.id, r.descrizione, r.importo * a.quota AS importo, a.quota, a.origine, f.id AS fattura_id, f.numero, f.data, f.denominazione, f.direzione, fo.tipo AS tipo_fornitore
      FROM assegnazioni a JOIN righe r ON r.id = a.riga_id JOIN fatture f ON f.id = r.fattura_id
      LEFT JOIN fornitori fo ON fo.piva = f.piva_controparte AND f.direzione = 'ricevuta'
      WHERE a.commessa_id = ? AND r.stato = 'assegnata' ORDER BY f.data DESC, r.numero_linea`).all(c.id);
    const ore = db.prepare(`SELECT d.nome, SUM(o.ore) AS ore, MIN(o.data) AS dal, MAX(o.data) AS al FROM ore o JOIN dipendenti d ON d.id = o.dipendente_id
      WHERE o.commessa_id = ? GROUP BY d.id ORDER BY ore DESC`).all(c.id);
    const manodopera = new Map();
    for (const m of movs) if (m.commessa_id === c.id && m.categoria === 'manodopera') manodopera.set(m.fonte, (manodopera.get(m.fonte) || 0) + m.importo);
    const generali = new Map();
    for (const m of movs) if (m.commessa_id === c.id && m.categoria === 'generali') generali.set(m.fonte, (generali.get(m.fonte) || 0) + m.importo);
    const descrGenerali = db.prepare('SELECT id, descrizione, metodo FROM costi_generali').all();
    const quoteGenerali = descrGenerali.filter((g) => generali.has(`generale:${g.id}`)).map((g) => ({ ...g, importo: tondo(generali.get(`generale:${g.id}`)) }));
    const contratti = db.prepare('SELECT cs.*, fo.denominazione FROM contratti_sub cs JOIN fornitori fo ON fo.id = cs.fornitore_id WHERE cs.commessa_id = ?').all(c.id);
    const crediti = db.prepare('SELECT * FROM crediti WHERE commessa_id = ?').all(c.id);
    res.render('commesse/dettaglio', {
      titolo: `${c.codice} ${c.nome}`, c, varianti, spese, righe, ore, quoteGenerali, contratti, crediti, STATI, ETICHETTE, CATEGORIE_COSTO,
      totOre: ore.reduce((s, o) => s + o.ore, 0), costoManodopera: tondo([...manodopera.values()].reduce((s, v) => s + v, 0)),
    });
  });

  r.get('/commesse/:id/modifica', (req, res) => {
    const c = trova(db, 'commesse', req.params.id);
    res.render('commesse/modulo', { titolo: `Modifica ${c.codice}`, c, STATI });
  });

  r.post('/commesse/:id', (req, res) => {
    const c = trova(db, 'commesse', req.params.id);
    const d = datiDaModulo(req.body);
    if (!d.nome) return res.status(400).render('commesse/modulo', { titolo: `Modifica ${c.codice}`, c: { ...c, ...d }, STATI, errore: 'Il nome della commessa è obbligatorio.' });
    if (d.stato === 'attiva' && !d.data_approvazione) d.data_approvazione = c.data_approvazione || oggi();
    db.prepare(`UPDATE commesse SET nome = ?, cliente = ?, indirizzo = ?, parole_chiave = ?, stato = ?, preventivo = ?, costi_previsti = ?, data_approvazione = ?, data_inizio = ?, data_fine = ?, note = ? WHERE id = ?`)
      .run(d.nome, d.cliente, d.indirizzo, d.parole_chiave, d.stato, d.preventivo, d.costi_previsti, d.data_approvazione, d.data_inizio, d.data_fine, d.note, c.id);
    avvisa(req, 'Commessa salvata.');
    res.redirect(`/commesse/${c.id}`);
  });

  r.post('/commesse/:id/elimina', (req, res) => {
    const c = trova(db, 'commesse', req.params.id);
    // Le righe di fattura assegnate tornano in coda
    db.prepare("UPDATE righe SET stato = 'da_assegnare' WHERE id IN (SELECT riga_id FROM assegnazioni WHERE commessa_id = ?) AND (SELECT COUNT(*) FROM assegnazioni a2 WHERE a2.riga_id = righe.id) = 1").run(c.id);
    db.prepare('DELETE FROM commesse WHERE id = ?').run(c.id);
    avvisa(req, `Commessa ${c.codice} eliminata. Le sue righe di fattura sono tornate tra quelle da assegnare.`);
    res.redirect('/commesse');
  });

  r.post('/commesse/:id/varianti', (req, res) => {
    const c = trova(db, 'commesse', req.params.id);
    if (testo(req.body.descrizione)) {
      db.prepare('INSERT INTO varianti (commessa_id, data, descrizione, importo) VALUES (?, ?, ?, ?)').run(c.id, dataONull(req.body.data) || oggi(), testo(req.body.descrizione), numero(req.body.importo));
    }
    res.redirect(`/commesse/${c.id}#varianti`);
  });
  r.post('/commesse/:id/varianti/:vid/elimina', (req, res) => {
    db.prepare('DELETE FROM varianti WHERE id = ? AND commessa_id = ?').run(Number(req.params.vid), Number(req.params.id));
    res.redirect(`/commesse/${req.params.id}#varianti`);
  });
  r.post('/commesse/:id/spese', (req, res) => {
    const c = trova(db, 'commesse', req.params.id);
    if (testo(req.body.descrizione)) {
      db.prepare('INSERT INTO spese (commessa_id, data, descrizione, importo) VALUES (?, ?, ?, ?)').run(c.id, dataONull(req.body.data) || oggi(), testo(req.body.descrizione), numero(req.body.importo));
    }
    res.redirect(`/commesse/${c.id}#spese`);
  });
  r.post('/commesse/:id/spese/:sid/elimina', (req, res) => {
    db.prepare('DELETE FROM spese WHERE id = ? AND commessa_id = ?').run(Number(req.params.sid), Number(req.params.id));
    res.redirect(`/commesse/${req.params.id}#spese`);
  });
  return r;
};
module.exports.paroleDaIndirizzo = paroleDaIndirizzo;
