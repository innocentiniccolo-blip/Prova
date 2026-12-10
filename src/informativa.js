'use strict';
/**
 * Versione dell'informativa sulla privacy.
 * Quando il testo cambia in modo sostanziale, aggiorna AGGIORNATA (AAAA-MM-GG): al primo accesso successivo
 * ogni cliente che l'aveva letta prima di quella data deve rileggerla e confermare di nuovo.
 */
const AGGIORNATA = '2026-12-10';

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const [a, m, g] = AGGIORNATA.split('-').map(Number);

/** Il cliente deve (ri)leggere l'informativa? informativa_il è "AAAA-MM-GG HH:MM:SS" (UTC, da SQLite). */
function daLeggere(utente) {
  return !utente.informativa_il || String(utente.informativa_il).slice(0, 10) < AGGIORNATA;
}

module.exports = { AGGIORNATA, dataEstesa: `${g} ${MESI[m - 1]} ${a}`, daLeggere };
