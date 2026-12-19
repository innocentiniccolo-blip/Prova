'use strict';
/**
 * Abbinamento automatico delle righe di fattura alle commesse tramite parole chiave
 * (es. "via roma", "rossi mario"). Tutto il testo viene normalizzato: minuscole, senza accenti
 * né punteggiatura, e la parola chiave deve comparire come parola intera.
 */

function normalizza(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** "via roma, rossi\nvia dante" -> ['via roma','rossi','via dante'] */
function paroleChiave(testo) {
  return String(testo || '').split(/[\n,;]+/).map(normalizza).filter(Boolean);
}

/** Prepara le commesse per l'abbinamento (esclude quelle perse). */
function commessePerAbbinamento(db) {
  return db.prepare("SELECT id, stato, parole_chiave FROM commesse WHERE stato <> 'persa'").all()
    .map((c) => ({ id: c.id, stato: c.stato, parole: paroleChiave(c.parole_chiave) }));
}

/**
 * Trova la commessa citata nel testo. Vince la parola chiave più lunga; a parità
 * prevale la commessa attiva. Se resta un pareggio la riga non viene assegnata (meglio in coda che sbagliata).
 */
function trovaCommessa(testo, commesse) {
  const t = ` ${normalizza(testo)} `;
  let migliore = 0;
  let candidati = new Map(); // id -> stato
  for (const c of commesse) {
    for (const p of c.parole) {
      if (p.length < migliore || !t.includes(` ${p} `)) continue;
      if (p.length > migliore) { migliore = p.length; candidati = new Map(); }
      candidati.set(c.id, c.stato);
    }
  }
  if (candidati.size === 1) return [...candidati.keys()][0];
  const attive = [...candidati].filter(([, stato]) => stato === 'attiva');
  return attive.length === 1 ? attive[0][0] : null;
}

const RE_INTESTAZIONE = /\b(ddt|d d t|bolla|bolle|documento di trasporto|doc di trasporto|rif doc|d t)\b/;
function eIntestazioneDdt(descrizione) { return RE_INTESTAZIONE.test(normalizza(descrizione)); }

/**
 * Abbina le righe di un documento. Regole, in ordine:
 * 1. la riga cita una commessa → quella (origine "parola");
 * 2. una riga di intestazione bolla ("DDT 45 via Roma") vale per le righe che seguono fino alla bolla successiva ("ddt");
 * 3. righe con lo stesso numero di DDT (dati strutturati della fattura) ereditano la commessa ("ddt");
 * 4. se ancora nulla, la causale del documento ("causale").
 */
function abbinaRighe(righe, causale, commesse) {
  const diretti = righe.map((r) => trovaCommessa(r.descrizione, commesse));
  const out = righe.map(() => ({ commessa_id: null, origine: null }));
  let corrente = null;
  righe.forEach((r, i) => {
    if (eIntestazioneDdt(r.descrizione)) corrente = diretti[i];
    if (diretti[i]) out[i] = { commessa_id: diretti[i], origine: 'parola' };
    else if (corrente) out[i] = { commessa_id: corrente, origine: 'ddt' };
  });
  const perDdt = new Map();
  righe.forEach((r, i) => {
    if (!r.ddt || !out[i].commessa_id) return;
    if (!perDdt.has(r.ddt)) perDdt.set(r.ddt, new Set());
    perDdt.get(r.ddt).add(out[i].commessa_id);
  });
  righe.forEach((r, i) => {
    const s = r.ddt && perDdt.get(r.ddt);
    if (!out[i].commessa_id && s && s.size === 1) out[i] = { commessa_id: [...s][0], origine: 'ddt' };
  });
  const daCausale = causale ? trovaCommessa(causale, commesse) : null;
  if (daCausale) out.forEach((o, i) => { if (!o.commessa_id) out[i] = { commessa_id: daCausale, origine: 'causale' }; });
  return out;
}

module.exports = { normalizza, paroleChiave, commessePerAbbinamento, trovaCommessa, abbinaRighe, eIntestazioneDdt };
