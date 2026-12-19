'use strict';
const express = require('express');
const { dashboard, statoCrediti, ETICHETTE, CATEGORIE_COSTO } = require('../calcoli');
const { oggi } = require('../formato');

/** Avvisi da mostrare in cima al cruscotto. */
function avvisi(db, anno) {
  const out = [];
  const coda = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(importo), 0) s FROM righe WHERE stato = 'da_assegnare'").get();
  if (coda.n) out.push({ testo: `${coda.n} righe di fattura aspettano di essere assegnate a un cantiere.`, link: '/fatture/coda', azione: 'Assegna' });
  const tra30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  for (const s of db.prepare("SELECT id, denominazione, durc_scadenza FROM fornitori WHERE tipo = 'subappaltatore' AND durc_scadenza IS NOT NULL AND durc_scadenza <= ? ORDER BY durc_scadenza").all(tra30)) {
    const scaduto = s.durc_scadenza < oggi();
    out.push({ testo: `DURC di ${s.denominazione} ${scaduto ? 'scaduto' : 'in scadenza'} il ${s.durc_scadenza.split('-').reverse().join('/')}.`, link: `/subappaltatori/${s.id}`, azione: 'Apri' });
  }
  const cr = statoCrediti(db, anno).totali;
  if (cr.da_usare_anno > 0.005) out.push({ testo: `Crediti edilizi: ${new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cr.da_usare_anno)} di rate ${anno} ancora da compensare in F24. Quello che non usi entro l'anno si perde.`, link: '/crediti', azione: 'Vedi' });
  return out;
}

module.exports = function rotte(db) {
  const r = express.Router();
  r.get('/', (req, res) => {
    const annoOggi = Number(oggi().slice(0, 4));
    const vista = req.query.vista === 'commesse' ? 'commesse' : 'anno';
    const anno = Number(req.query.anno) || annoOggi;
    const d = dashboard(db, { vista, anno, oggi: oggi() });
    const anni = db.prepare("SELECT DISTINCT substr(data, 1, 4) a FROM fatture UNION SELECT DISTINCT substr(data, 1, 4) FROM ore UNION SELECT DISTINCT substr(data, 1, 4) FROM spese ORDER BY a DESC").all().map((x) => Number(x.a));
    if (!anni.includes(annoOggi)) anni.unshift(annoOggi);
    const nonRipartiti = d.torte.commesse.find((x) => x.etichetta === 'Non ripartiti');
    res.render('dashboard', {
      titolo: 'Cruscotto', d, anni: [...new Set(anni)].sort((a, b) => b - a), avvisi: avvisi(db, annoOggi),
      ETICHETTE, CATEGORIE_COSTO, nonRipartiti,
    });
  });
  return r;
};
