'use strict';
const express = require('express');
const { numero, testo, id, avvisa, trova } = require('./util');
const { leggiNumero, oggi } = require('../formato');
const { transazione } = require('../db');

const GIORNI = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
function lunedi(iso) {
  const d = new Date(`${/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso : oggi()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function piuGiorni(iso, n) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

module.exports = function rotte(db) {
  const r = express.Router();

  r.get('/ore', (req, res) => {
    const settimana = lunedi(req.query.settimana);
    const giorni = Array.from({ length: 7 }, (_, i) => piuGiorni(settimana, i));
    const dipendenti = db.prepare('SELECT * FROM dipendenti WHERE attivo = 1 ORDER BY nome').all();
    const dip = dipendenti.find((d) => d.id === id(req.query.dipendente)) || dipendenti[0];
    let righe = [], valori = {};
    if (dip) {
      const ore = db.prepare('SELECT commessa_id, data, ore FROM ore WHERE dipendente_id = ? AND data BETWEEN ? AND ?').all(dip.id, giorni[0], giorni[6]);
      for (const o of ore) valori[`${o.commessa_id}|${o.data}`] = o.ore;
      const conOre = new Set(ore.map((o) => o.commessa_id));
      righe = db.prepare("SELECT id, codice, nome, stato FROM commesse WHERE stato = 'attiva' OR id IN (SELECT value FROM json_each(?)) ORDER BY codice DESC").all(JSON.stringify([...conOre]));
    }
    // Riepilogo della settimana per tutti i dipendenti
    const totali = db.prepare('SELECT dipendente_id, SUM(ore) ore FROM ore WHERE data BETWEEN ? AND ? GROUP BY dipendente_id').all(giorni[0], giorni[6]);
    res.render('ore/settimana', {
      titolo: 'Ore di lavoro', settimana, giorni, GIORNI, dipendenti, dip, righe, valori,
      totali: new Map(totali.map((t) => [t.dipendente_id, t.ore])), prec: piuGiorni(settimana, -7), succ: piuGiorni(settimana, 7),
    });
  });

  r.post('/ore', (req, res) => {
    const settimana = lunedi(req.query.settimana);
    const dip = trova(db, 'dipendenti', req.query.dipendente);
    const fine = piuGiorni(settimana, 6);
    const ore = req.body.ore || {};
    const del = db.prepare('DELETE FROM ore WHERE dipendente_id = ? AND commessa_id = ? AND data = ?');
    const ins = db.prepare('INSERT INTO ore (dipendente_id, commessa_id, data, ore) VALUES (?, ?, ?, ?) ON CONFLICT(dipendente_id, commessa_id, data) DO UPDATE SET ore = excluded.ore');
    transazione(db, () => {
      for (const [cid, perGiorno] of Object.entries(ore)) {
        const commessa = id(String(cid).replace(/^c/, ''));
        if (!commessa || typeof perGiorno !== 'object') continue;
        for (const [data, valore] of Object.entries(perGiorno)) {
          if (!(data >= settimana && data <= fine)) continue;
          const h = leggiNumero(valore);
          if (!h || h <= 0) del.run(dip.id, commessa, data);
          else ins.run(dip.id, commessa, data, Math.min(h, 24));
        }
      }
    });
    avvisa(req, `Ore di ${dip.nome} salvate.`);
    res.redirect(`/ore?settimana=${settimana}&dipendente=${dip.id}`);
  });

  r.get('/ore/dipendenti', (req, res) => {
    const dipendenti = db.prepare(`SELECT d.*, (SELECT SUM(ore) FROM ore o WHERE o.dipendente_id = d.id AND substr(o.data, 1, 4) = ?) AS ore_anno
      FROM dipendenti d ORDER BY d.attivo DESC, d.nome`).all(oggi().slice(0, 4));
    res.render('ore/dipendenti', { titolo: 'Dipendenti', dipendenti, anno: oggi().slice(0, 4) });
  });
  r.post('/ore/dipendenti', (req, res) => {
    if (!testo(req.body.nome)) { avvisa(req, 'Inserisci il nome del dipendente.'); return res.redirect('/ore/dipendenti'); }
    db.prepare('INSERT INTO dipendenti (nome, mansione, costo_orario) VALUES (?, ?, ?)').run(testo(req.body.nome), testo(req.body.mansione), numero(req.body.costo_orario));
    avvisa(req, 'Dipendente aggiunto.');
    res.redirect('/ore/dipendenti');
  });
  r.post('/ore/dipendenti/:id', (req, res) => {
    const d = trova(db, 'dipendenti', req.params.id);
    db.prepare('UPDATE dipendenti SET nome = ?, mansione = ?, costo_orario = ?, attivo = ? WHERE id = ?')
      .run(testo(req.body.nome) || d.nome, testo(req.body.mansione), numero(req.body.costo_orario), req.body.attivo ? 1 : 0, d.id);
    avvisa(req, `${d.nome}: dati salvati.`);
    res.redirect('/ore/dipendenti');
  });
  r.post('/ore/dipendenti/:id/elimina', (req, res) => {
    const d = trova(db, 'dipendenti', req.params.id);
    db.prepare('DELETE FROM dipendenti WHERE id = ?').run(d.id);
    avvisa(req, `${d.nome} eliminato insieme alle sue ore.`);
    res.redirect('/ore/dipendenti');
  });

  r.get('/ore/conguagli', (req, res) => {
    const anno = Number(req.query.anno) || Number(oggi().slice(0, 4));
    const dipendenti = db.prepare('SELECT * FROM dipendenti ORDER BY attivo DESC, nome').all();
    const ore = db.prepare('SELECT dipendente_id, substr(data, 1, 7) mese, SUM(ore) ore FROM ore WHERE substr(data, 1, 4) = ? GROUP BY dipendente_id, mese').all(String(anno));
    const cong = db.prepare('SELECT * FROM conguagli WHERE substr(mese, 1, 4) = ?').all(String(anno));
    const mesi = Array.from({ length: 12 }, (_, i) => `${anno}-${String(i + 1).padStart(2, '0')}`);
    const cella = (d, m) => ({
      ore: ore.find((o) => o.dipendente_id === d && o.mese === m)?.ore || 0,
      reale: cong.find((c) => c.dipendente_id === d && c.mese === m)?.costo_reale,
    });
    res.render('ore/conguagli', { titolo: 'Conguaglio cedolini', anno, dipendenti, mesi, cella });
  });
  r.post('/ore/conguagli', (req, res) => {
    const anno = Number(req.body.anno);
    const valori = req.body.costo || {};
    const del = db.prepare('DELETE FROM conguagli WHERE dipendente_id = ? AND mese = ?');
    const ins = db.prepare('INSERT INTO conguagli (dipendente_id, mese, costo_reale) VALUES (?, ?, ?) ON CONFLICT(dipendente_id, mese) DO UPDATE SET costo_reale = excluded.costo_reale');
    transazione(db, () => {
      for (const [did, perMese] of Object.entries(valori)) {
        const dipId = id(String(did).replace(/^d/, ''));
        if (!dipId || typeof perMese !== 'object') continue;
        for (const [mese, v] of Object.entries(perMese)) {
          if (!/^\d{4}-\d{2}$/.test(mese)) continue;
          const n = leggiNumero(v);
          if (n == null) del.run(dipId, mese); else ins.run(dipId, mese, n);
        }
      }
    });
    avvisa(req, 'Conguagli salvati: i costi della manodopera sulle commesse sono stati ricalcolati.');
    res.redirect(`/ore/conguagli?anno=${anno}`);
  });
  return r;
};
