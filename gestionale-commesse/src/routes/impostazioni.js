'use strict';
const express = require('express');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { leggiImpostazione, scriviImpostazione } = require('../db');
const { METODI } = require('../calcoli');
const { caricaEsempio, cancellaTutto } = require('../esempio');
const { pulisciPiva } = require('../import/importa');
const { testo, avvisa, trova } = require('./util');
const { oggi } = require('../formato');

module.exports = function rotte(db) {
  const r = express.Router();

  r.get('/impostazioni', (req, res) => {
    res.render('impostazioni', {
      titolo: 'Impostazioni', METODI,
      ditta: { ragione_sociale: leggiImpostazione(db, 'ragione_sociale'), piva_ditta: leggiImpostazione(db, 'piva_ditta'), cf_ditta: leggiImpostazione(db, 'cf_ditta'), metodo_generali: leggiImpostazione(db, 'metodo_generali', 'ore') },
      utenti: db.prepare('SELECT id, username, nome FROM utenti ORDER BY nome').all(),
      vuoto: db.prepare('SELECT COUNT(*) n FROM commesse').get().n === 0,
    });
  });

  r.post('/impostazioni', (req, res) => {
    scriviImpostazione(db, 'ragione_sociale', testo(req.body.ragione_sociale));
    scriviImpostazione(db, 'piva_ditta', pulisciPiva(req.body.piva_ditta));
    scriviImpostazione(db, 'cf_ditta', pulisciPiva(req.body.cf_ditta));
    if (METODI[req.body.metodo_generali]) scriviImpostazione(db, 'metodo_generali', req.body.metodo_generali);
    avvisa(req, 'Impostazioni salvate.');
    res.redirect('/impostazioni');
  });

  r.post('/impostazioni/utenti', (req, res) => {
    const { username, nome, password } = req.body;
    if (!testo(username) || !testo(nome) || !password || password.length < 8) { avvisa(req, 'Per il nuovo utente servono nome, nome utente e una password di almeno 8 caratteri.'); return res.redirect('/impostazioni#utenti'); }
    if (db.prepare('SELECT 1 FROM utenti WHERE username = ?').get(testo(username))) { avvisa(req, 'Questo nome utente esiste già.'); return res.redirect('/impostazioni#utenti'); }
    db.prepare('INSERT INTO utenti (username, nome, password_hash) VALUES (?, ?, ?)').run(testo(username), testo(nome), bcrypt.hashSync(password, 10));
    avvisa(req, `Utente ${testo(username)} creato.`);
    res.redirect('/impostazioni#utenti');
  });
  r.post('/impostazioni/password', (req, res) => {
    const u = db.prepare('SELECT * FROM utenti WHERE id = ?').get(req.session.utente.id);
    if (!bcrypt.compareSync(String(req.body.attuale || ''), u.password_hash)) { avvisa(req, 'La password attuale non è corretta.'); return res.redirect('/impostazioni#utenti'); }
    if (String(req.body.nuova || '').length < 8) { avvisa(req, 'La nuova password deve avere almeno 8 caratteri.'); return res.redirect('/impostazioni#utenti'); }
    db.prepare('UPDATE utenti SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(req.body.nuova, 10), u.id);
    avvisa(req, 'Password cambiata.');
    res.redirect('/impostazioni#utenti');
  });
  r.post('/impostazioni/utenti/:id/elimina', (req, res) => {
    const u = trova(db, 'utenti', req.params.id);
    if (u.id === req.session.utente.id) { avvisa(req, 'Non puoi eliminare l\'utente con cui sei collegato.'); return res.redirect('/impostazioni#utenti'); }
    db.prepare('DELETE FROM utenti WHERE id = ?').run(u.id);
    avvisa(req, `Utente ${u.username} eliminato.`);
    res.redirect('/impostazioni#utenti');
  });

  r.get('/impostazioni/backup', (req, res, next) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'backup-')), 'gestionale.sqlite');
    try { db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); } catch (e) { return next(e); }
    res.download(file, `gestionale-backup-${oggi()}.sqlite`, () => fs.rm(path.dirname(file), { recursive: true, force: true }, () => {}));
  });

  r.post('/impostazioni/esempio', (req, res) => {
    if (db.prepare('SELECT COUNT(*) n FROM commesse').get().n > 0) { avvisa(req, 'I dati di esempio si caricano solo su un archivio vuoto.'); return res.redirect('/impostazioni'); }
    caricaEsempio(db, Number(oggi().slice(0, 4)));
    avvisa(req, 'Dati di esempio caricati. Guarda il cruscotto, poi cancellali da qui quando vuoi iniziare davvero.');
    res.redirect('/');
  });
  r.post('/impostazioni/cancella', (req, res) => {
    if (testo(req.body.conferma).toUpperCase() !== 'CANCELLA') { avvisa(req, 'Per cancellare tutto scrivi CANCELLA nel campo di conferma.'); return res.redirect('/impostazioni'); }
    cancellaTutto(db);
    avvisa(req, 'Tutti i dati sono stati cancellati. Utenti e impostazioni sono rimasti.');
    res.redirect('/impostazioni');
  });
  return r;
};
