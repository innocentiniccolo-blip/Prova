'use strict';
/**
 * Registro delle email che il sistema prova a inviare: quando, a chi, oggetto ed esito.
 * Non contiene il testo dei messaggi. Lo consulta lo studio dalla pagina «Email».
 */
const db = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS posta_registro (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  quando       TEXT NOT NULL,
  destinatario TEXT,
  oggetto      TEXT,
  esito        TEXT NOT NULL,
  errore       TEXT
)`);

const q = {
  inserisci: db.prepare('INSERT INTO posta_registro (quando, destinatario, oggetto, esito, errore) VALUES (?, ?, ?, ?, ?)'),
  elenco: db.prepare('SELECT * FROM posta_registro ORDER BY id DESC LIMIT ?'),
};

/** esito: 'inviata' | 'non_inviata' | 'errore' */
function registra({ a, oggetto, esito, errore = null }) {
  q.inserisci.run(new Date().toISOString(), String(a || '').slice(0, 200), String(oggetto || '').slice(0, 200), esito, errore ? String(errore).slice(0, 300) : null);
}
const elenco = (limite = 300) => q.elenco.all(limite);

module.exports = { registra, elenco };
