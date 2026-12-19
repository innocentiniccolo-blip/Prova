'use strict';
const { transazione, leggiImpostazione } = require('./db');

function ultimoGiorno(mese) {
  const [a, m] = mese.split('-').map(Number);
  return `${mese}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/**
 * Cambia la destinazione di una riga di fattura.
 * stato 'assegnata' + quote [{commessa_id, quota 0..1}] | 'generale' (+metodo) | 'ignorata' | 'da_assegnare'
 * Passare a "generale" crea un costo generale sul mese della fattura; uscirne lo elimina.
 */
function assegnaRiga(db, rigaId, { stato, quote = [], metodo }) {
  const dir = db.prepare('SELECT f.direzione FROM righe r JOIN fatture f ON f.id = r.fattura_id WHERE r.id = ?').get(rigaId)?.direzione;
  if (stato === 'generale' && dir === 'emessa') {
    throw Object.assign(new Error('Le righe delle fatture emesse sono ricavi: non possono andare nei costi generali.'), { utente: true });
  }
  transazione(db, () => {
    db.prepare('DELETE FROM assegnazioni WHERE riga_id = ?').run(rigaId);
    db.prepare('DELETE FROM costi_generali WHERE riga_id = ?').run(rigaId);
    const valide = quote.filter((q) => q.commessa_id && q.quota > 0);
    if (stato === 'assegnata' && !valide.length) stato = 'da_assegnare';
    db.prepare('UPDATE righe SET stato = ? WHERE id = ?').run(stato, rigaId);
    if (stato === 'assegnata') {
      const totale = valide.reduce((s, q) => s + q.quota, 0);
      const q = db.prepare("INSERT INTO assegnazioni (riga_id, commessa_id, quota, origine) VALUES (?, ?, ?, 'manuale')");
      for (const v of valide) q.run(rigaId, v.commessa_id, v.quota / totale);
    }
    if (stato === 'generale') {
      const r = db.prepare('SELECT r.descrizione, r.importo, f.data, f.denominazione FROM righe r JOIN fatture f ON f.id = r.fattura_id WHERE r.id = ?').get(rigaId);
      const mese = r.data.slice(0, 7);
      db.prepare('INSERT INTO costi_generali (descrizione, categoria, importo, data_da, data_a, metodo, riga_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(`${r.denominazione}: ${r.descrizione}`.slice(0, 200), 'Da fattura', r.importo, `${mese}-01`, ultimoGiorno(mese),
          metodo || leggiImpostazione(db, 'metodo_generali', 'ore'), rigaId);
    }
  });
}

module.exports = { assegnaRiga, ultimoGiorno };
