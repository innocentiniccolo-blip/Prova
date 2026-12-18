'use strict';
const { leggiNumero } = require('../formato');

const numero = (v) => leggiNumero(v) ?? 0;
const testo = (v) => (v == null ? '' : String(v).trim());
const dataONull = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null);
const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
function avvisa(req, msg) { req.session.messaggio = msg; }

/** Commesse da proporre nei menu a tendina: prima le attive. */
function commesseSelezionabili(db, { ancheChiuse = true } = {}) {
  return db.prepare(`SELECT id, codice, nome, stato FROM commesse WHERE stato <> 'persa' ${ancheChiuse ? '' : "AND stato <> 'chiusa'"}
    ORDER BY CASE stato WHEN 'attiva' THEN 0 WHEN 'preventivo' THEN 1 ELSE 2 END, codice DESC`).all();
}

/** Restituisce 404 se l'oggetto non esiste. */
function trova(db, tabella, valore) {
  const n = id(valore);
  const r = n && db.prepare(`SELECT * FROM ${tabella} WHERE id = ?`).get(n);
  if (!r) { const e = new Error('Elemento non trovato'); e.status = 404; throw e; }
  return r;
}

module.exports = { numero, testo, dataONull, id, avvisa, commesseSelezionabili, trova };
