'use strict';
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const SqliteStore = require('./session-store');
const formato = require('./formato');

const RADICE = path.join(__dirname, '..');

function creaApp({ db, segreto }) {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(RADICE, 'views'));
  app.disable('x-powered-by');
  app.locals.f = formato;

  app.use('/static', express.static(path.join(RADICE, 'public'), { maxAge: '1h' }));
  app.use('/static/chart.js', express.static(path.join(RADICE, 'node_modules/chart.js/dist/chart.umd.js')));
  app.use('/static/fonts', express.static(path.join(RADICE, 'node_modules/@fontsource/barlow/files')));
  app.use('/static/fonts', express.static(path.join(RADICE, 'node_modules/@fontsource/barlow-semi-condensed/files')));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(session({
    store: new SqliteStore(db), secret: segreto, resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 },
  }));
  app.use((req, res, next) => {
    res.locals.utente = req.session.utente || null;
    res.locals.percorso = req.path;
    res.locals.messaggio = req.session.messaggio || null;
    delete req.session.messaggio;
    next();
  });

  app.use(require('./routes/auth')(db));
  app.use((req, res, next) => {
    res.locals.inCoda = db.prepare("SELECT COUNT(*) n FROM righe WHERE stato = 'da_assegnare'").get().n;
    next();
  });
  for (const nome of ROTTE) app.use(require(`./routes/${nome}`)(db));

  app.use((req, res) => res.status(404).render('errore', { titolo: 'Pagina non trovata', testo: 'L\'indirizzo che hai aperto non esiste.' }));
  app.use((err, req, res, _next) => {
    if (err.status === 404) return res.status(404).render('errore', { titolo: 'Non trovato', testo: 'L\'elemento che cerchi non esiste o è stato eliminato.' });
    console.error(err);
    res.status(500).render('errore', { titolo: 'Qualcosa non ha funzionato', testo: err.message });
  });
  return app;
}
const ROTTE = ['dashboard', 'commesse', 'fatture', 'ore', 'generali', 'subappaltatori', 'crediti', 'impostazioni', 'guida'];
module.exports = { creaApp };
