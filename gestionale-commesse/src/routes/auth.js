'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');

module.exports = function auth(db) {
  const r = express.Router();
  const nUtenti = () => db.prepare('SELECT COUNT(*) n FROM utenti').get().n;

  r.get('/primo-avvio', (req, res) => {
    if (nUtenti() > 0) return res.redirect('/accedi');
    res.render('primo-avvio', { errore: null });
  });
  r.post('/primo-avvio', (req, res) => {
    if (nUtenti() > 0) return res.redirect('/accedi');
    const { username, nome, password } = req.body;
    if (!username?.trim() || !nome?.trim() || !password || password.length < 8) {
      return res.status(400).render('primo-avvio', { errore: 'Compila tutti i campi. La password deve avere almeno 8 caratteri.' });
    }
    db.prepare('INSERT INTO utenti (username, nome, password_hash) VALUES (?, ?, ?)').run(username.trim(), nome.trim(), bcrypt.hashSync(password, 10));
    res.redirect('/accedi');
  });

  r.get('/accedi', (req, res) => {
    if (nUtenti() === 0) return res.redirect('/primo-avvio');
    res.render('accedi', { errore: null });
  });
  r.post('/accedi', (req, res) => {
    const u = db.prepare('SELECT * FROM utenti WHERE username = ?').get(String(req.body.username || '').trim());
    if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) {
      return res.status(401).render('accedi', { errore: 'Nome utente o password non corretti.' });
    }
    req.session.regenerate(() => {
      req.session.utente = { id: u.id, nome: u.nome, username: u.username };
      res.redirect('/');
    });
  });
  r.post('/esci', (req, res) => req.session.destroy(() => res.redirect('/accedi')));

  // Tutto il resto richiede il login
  r.use((req, res, next) => {
    if (req.session.utente) return next();
    if (nUtenti() === 0) return res.redirect('/primo-avvio');
    res.redirect('/accedi');
  });
  return r;
};
