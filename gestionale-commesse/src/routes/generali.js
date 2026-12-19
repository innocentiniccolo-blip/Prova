'use strict';
const express = require('express');
const { movimenti, METODI, tondo } = require('../calcoli');
const { leggiImpostazione, transazione } = require('../db');
const { numero, testo, dataONull, id, avvisa, trova } = require('./util');
const { oggi } = require('../formato');

const CATEGORIE = ['Commercialista e consulenti', 'Assicurazioni', 'Automezzi e carburante', 'Affitto e utenze', 'Attrezzatura', 'Telefono e software', 'Banca e interessi', 'Sicurezza e formazione', 'Da fattura', 'Altro'];

/** Ripartizione calcolata di ogni costo generale: Map(costo_id -> Map(commessa_id|null -> euro)). */
function ripartizioni(db) {
  const out = new Map();
  for (const m of movimenti(db)) {
    if (m.categoria !== 'generali') continue;
    const cid = Number(m.fonte.split(':')[1]);
    if (!out.has(cid)) out.set(cid, new Map());
    const r = out.get(cid);
    r.set(m.commessa_id, (r.get(m.commessa_id) || 0) + m.importo);
  }
  return out;
}

module.exports = function rotte(db) {
  const r = express.Router();
  const commesse = () => db.prepare("SELECT id, codice, nome, stato FROM commesse WHERE stato <> 'persa' ORDER BY codice DESC").all();

  r.get('/costi-generali', (req, res) => {
    const anno = Number(req.query.anno) || Number(oggi().slice(0, 4));
    const costi = db.prepare('SELECT * FROM costi_generali WHERE data_da <= ? AND data_a >= ? ORDER BY data_da DESC, id DESC').all(`${anno}-12-31`, `${anno}-01-01`);
    const rip = ripartizioni(db);
    const nomi = new Map(commesse().map((c) => [c.id, `${c.codice} ${c.nome}`]));
    for (const c of costi) {
      const m = rip.get(c.id) || new Map();
      c.quote = [...m].map(([k, v]) => ({ nome: k == null ? 'Non ripartito' : nomi.get(k) || 'Commessa', importo: tondo(v), nonRipartito: k == null })).sort((a, b) => b.importo - a.importo);
    }
    res.render('generali/elenco', { titolo: 'Costi generali', costi, anno, METODI });
  });

  r.get('/costi-generali/nuovo', (req, res) => {
    const anno = oggi().slice(0, 4);
    res.render('generali/modulo', { titolo: 'Nuovo costo generale', g: { data_da: `${anno}-01-01`, data_a: `${anno}-12-31`, metodo: leggiImpostazione(db, 'metodo_generali', 'ore') }, quote: new Map(), commesse: commesse(), METODI, CATEGORIE });
  });

  r.get('/costi-generali/:id', (req, res) => {
    const g = trova(db, 'costi_generali', req.params.id);
    const quote = new Map(db.prepare('SELECT commessa_id, percentuale FROM quote_manuali WHERE costo_id = ?').all(g.id).map((q) => [q.commessa_id, q.percentuale]));
    res.render('generali/modulo', { titolo: g.descrizione, g, quote, commesse: commesse(), METODI, CATEGORIE });
  });

  function salva(req, esistente) {
    const d = {
      descrizione: testo(req.body.descrizione), categoria: testo(req.body.categoria), importo: numero(req.body.importo),
      data_da: dataONull(req.body.data_da), data_a: dataONull(req.body.data_a), metodo: METODI[req.body.metodo] ? req.body.metodo : 'ore', note: testo(req.body.note),
    };
    if (!d.descrizione || !d.data_da || !d.data_a) throw Object.assign(new Error('Servono descrizione, inizio e fine del periodo.'), { utente: true });
    if (d.data_a < d.data_da) [d.data_da, d.data_a] = [d.data_a, d.data_da];
    return transazione(db, () => {
      let gid = esistente?.id;
      if (gid) db.prepare('UPDATE costi_generali SET descrizione = ?, categoria = ?, importo = ?, data_da = ?, data_a = ?, metodo = ?, note = ? WHERE id = ?').run(d.descrizione, d.categoria, d.importo, d.data_da, d.data_a, d.metodo, d.note, gid);
      else gid = Number(db.prepare('INSERT INTO costi_generali (descrizione, categoria, importo, data_da, data_a, metodo, note) VALUES (?, ?, ?, ?, ?, ?, ?)').run(d.descrizione, d.categoria, d.importo, d.data_da, d.data_a, d.metodo, d.note).lastInsertRowid);
      db.prepare('DELETE FROM quote_manuali WHERE costo_id = ?').run(gid);
      if (d.metodo === 'manuale') {
        const ins = db.prepare('INSERT INTO quote_manuali (costo_id, commessa_id, percentuale) VALUES (?, ?, ?)');
        for (const [k, p] of Object.entries(req.body.perc || {})) { const cid = id(String(k).replace(/^c/, '')); const n = numero(p); if (cid && n > 0) ins.run(gid, cid, n); }
      }
      return gid;
    });
  }

  r.post('/costi-generali', (req, res) => {
    try { salva(req); } catch (e) { if (!e.utente) throw e; avvisa(req, e.message); return res.redirect('/costi-generali/nuovo'); }
    avvisa(req, 'Costo generale salvato e ripartito.');
    res.redirect('/costi-generali');
  });
  /** Cambia il metodo di ripartizione di tutti i costi di un anno in un colpo solo. */
  r.post('/costi-generali/metodo-anno', (req, res) => {
    const anno = Number(req.body.anno);
    if (METODI[req.body.metodo] && req.body.metodo !== 'manuale') {
      const n = db.prepare("UPDATE costi_generali SET metodo = ? WHERE metodo <> 'manuale' AND data_da <= ? AND data_a >= ?").run(req.body.metodo, `${anno}-12-31`, `${anno}-01-01`).changes;
      avvisa(req, `Metodo cambiato su ${n} costi del ${anno}.`);
    }
    res.redirect(`/costi-generali?anno=${anno}`);
  });
  r.post('/costi-generali/:id', (req, res) => {
    const g = trova(db, 'costi_generali', req.params.id);
    try { salva(req, g); } catch (e) { if (!e.utente) throw e; avvisa(req, e.message); return res.redirect(`/costi-generali/${g.id}`); }
    avvisa(req, 'Costo generale salvato e ripartito.');
    res.redirect('/costi-generali');
  });
  r.post('/costi-generali/:id/elimina', (req, res) => {
    const g = trova(db, 'costi_generali', req.params.id);
    if (g.riga_id) db.prepare("UPDATE righe SET stato = 'da_assegnare' WHERE id = ?").run(g.riga_id);
    db.prepare('DELETE FROM costi_generali WHERE id = ?').run(g.id);
    avvisa(req, g.riga_id ? 'Costo eliminato: la riga di fattura è tornata tra quelle da assegnare.' : 'Costo eliminato.');
    res.redirect('/costi-generali');
  });

  return r;
};
