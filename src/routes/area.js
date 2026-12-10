'use strict';
/** Area riservata del cliente: vede solo i lavori a cui è associato. */
const express = require('express');
const auth = require('../auth');
const archivio = require('../archivio');
const pratiche = require('../pratiche');
const pubblicati = require('../pubblicati');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const config = require('../config');
const imprese = require('../imprese');
const richieste = require('../richieste');
const notifiche = require('../notifiche');
const { Lavori, Pratiche, Aggiornamenti, Accessi, Utenti } = require('../modelli');
const { inviaFile, anteprimaPossibile } = require('../invio-file');
const ruoli = require('../ruoli');
const scheda = require('../scheda');
const firme = require('../firme');
const posta = require('../posta');
const tentativi = require('../tentativi');
const invii = require('../invii');

const router = express.Router();
router.use(auth.richiediLogin);

// Primo accesso, e primo accesso dopo ogni aggiornamento dell'informativa: il cliente deve leggerla
// fino in fondo e confermare prima di vedere il resto dell'area
const informativa = require('../informativa');
function richiediInformativa(req, res, next) {
  if (req.utente.ruolo === 'admin' || !informativa.daLeggere(req.utente)) return next();
  if (req.path === '/informativa') return next();
  res.redirect('/area/informativa');
}
router.use(richiediInformativa);

const paginaInformativa = (req, errore) => ({
  titolo: 'Informativa sulla privacy', errore,
  rilettura: Boolean(req.utente.informativa_il), // l'aveva già letta: è cambiata
});

router.get('/informativa', (req, res) => {
  if (req.utente.ruolo === 'admin' || !informativa.daLeggere(req.utente)) return res.redirect('/area');
  res.render('area/informativa', paginaInformativa(req, null));
});

router.post('/informativa', auth.verificaCsrf, (req, res) => {
  if (req.utente.ruolo === 'admin') return res.redirect('/studio');
  if (req.body.accetto !== 'on') {
    return res.status(400).render('area/informativa', paginaInformativa(req, 'Per continuare devi leggere l\'informativa fino in fondo e spuntare la casella.'));
  }
  Utenti.segnaInformativa.run(req.utente.id); // registra data e ora della presa visione
  req.session.flash = { tipo: 'ok', msg: 'Presa visione registrata. Grazie.' };
  res.redirect('/area');
});

// Caricamenti dei clienti: limiti più stretti di quelli dello studio
const tmpDir = path.join(config.datiDir, 'tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const caricaCliente = multer({
  dest: tmpDir,
  limits: { fileSize: richieste.LIMITI.fileMb * 1024 * 1024, files: richieste.LIMITI.filePerInvio, fields: 10, fieldSize: 2000 },
}).array('file', richieste.LIMITI.filePerInvio);
/** Lo staff può vedere l'area come la vedrebbe un cliente (anteprima). */
function lavoroAccessibile(req) {
  const id = Number(req.params.id);
  const lavoro = req.utente.ruolo === 'admin' ? Lavori.perId.get(id) : Lavori.delCliente.get({ l: id, u: req.utente.id });
  if (!lavoro) return null;
  // Ruolo con cui si vede il lavoro: quello del collegamento; lo studio in anteprima può scegliere (?come=agenzia)
  const come = req.query.come || req.body?.come;
  lavoro.ruoloVista = req.utente.ruolo === 'admin'
    ? ruoli.ruoloValido(come)
    : ruoli.ruoloValido(Lavori.ruoloCliente.get({ l: id, u: req.utente.id })?.ruolo);
  return lavoro;
}

router.get('/', (req, res) => {
  if (req.utente.ruolo === 'admin') return res.redirect('/studio');
  const lavori = Lavori.perCliente.all({ u: req.utente.id });
  res.render('area/lavori', { titolo: 'I miei lavori', lavori, daApprovare: firme.daApprovare(req.utente.id) });
});

router.get('/lavori/:id', async (req, res, next) => {
  try {
    const lavoro = lavoroAccessibile(req);
    if (!lavoro) return res.status(404).render('errore', { titolo: 'Lavoro non trovato', messaggio: 'Il lavoro richiesto non esiste o non è associato al tuo account.' });
    // Anche lo studio, in anteprima, vede solo ciò che vede il cliente
    const R = ruoli.RUOLI[lavoro.ruoloVista];
    const elenco = await pratiche.conDocumenti(lavoro, { soloVisibili: true, ruolo: lavoro.ruoloVista });
    const aggiornamenti = R.aggiornamenti ? Aggiornamenti.perLavoro.all(lavoro.id) : [];
    // Al cliente solo visura, DURC e patente: gli altri documenti delle imprese (POS, attestati, idoneità…) restano allo studio
    const conSicurezza = lavoro.sicurezza && R.sicurezza;
    const impreseCantiere = (conSicurezza ? imprese.impreseDelLavoro(lavoro.id, { soloVisibili: true }) : [])
      .map((i) => ({ ...i, nota: undefined, riepilogo: { ...i.riepilogo, altri: [] } }));
    const verbali = conSicurezza ? imprese.Q.verbali.all(lavoro.id).filter((v) => v.visibile) : [];
    // Scheda immobile e fascicolo: per proprietario e agenzia, se lo studio l'ha attivata
    const tutteLePratiche = Pratiche.perLavoro.all(lavoro.id);
    const sch = scheda.righe(lavoro, tutteLePratiche, req.app.locals.data);
    const conScheda = sch.attiva && ['proprietario', 'agenzia'].includes(lavoro.ruoloVista);
    res.locals.schedaImmobile = conScheda ? sch : null;
    res.locals.fascicoloDisponibile = conScheda && elenco.some((p) => p.file.length);
    res.render('area/lavoro', { titolo: lavoro.titolo, lavoro: { ...lavoro, sicurezza: conSicurezza ? 1 : 0 }, nomeRuolo: R.nome, ruoloVista: lavoro.ruoloVista, richieste: (lavoro.ruoloVista === 'proprietario' ? richieste.elenco(lavoro.id) : []).map((r) => {
      // Ogni cliente vede solo i nomi dei file che ha inviato lui; degli altri solo il numero
      const miei = req.utente.ruolo === 'admin' ? r.file : r.file.filter((f) => f.utente_id === req.utente.id);
      return { ...r, file: miei, altriFile: r.file.length - miei.length };
    }), limitiRichieste: richieste.LIMITI, estensioni: richieste.ESTENSIONI, pratiche: elenco, tappe: require('../tappe').perPratica(Pratiche.tappeLavoro.all(lavoro.id)), aggiornamenti, anteprimaPossibile, descriviStato: pratiche.descriviStato, impreseCantiere, verbali, tipiDoc: imprese.TIPI,
      attestati: req.utente.ruolo === 'admin' ? [] : firme.firmeUtente(req.utente.id).filter((f) => f.lavoro_id === lavoro.id),
      daApprovareLavoro: req.utente.ruolo === 'admin' ? 0 : firme.daApprovare(req.utente.id).filter((r) => r.lavoro_id === lavoro.id).length });
  } catch (e) { next(e); }
});

// Fascicolo: tutti i documenti visibili a questo ruolo in un unico ZIP (es. per il notaio)
router.get('/lavori/:id/fascicolo.zip', async (req, res, next) => {
  try {
    const lavoro = lavoroAccessibile(req);
    if (!lavoro || !scheda.leggi(lavoro).attiva || !['proprietario', 'agenzia'].includes(lavoro.ruoloVista)) {
      return res.status(404).render('errore', { titolo: 'Fascicolo non disponibile', messaggio: '' });
    }
    const voci = [];
    let totale = 0;
    for (const p of await pratiche.conDocumenti(lavoro, { soloVisibili: true, ruolo: lavoro.ruoloVista })) {
      for (const f of p.file) {
        const abs = pubblicati.visibile(lavoro, p, f.percorso) && archivio.fileDocumento(lavoro, p.cartella, f.percorso);
        if (!abs) continue;
        totale += fs.statSync(abs).size;
        if (totale > 300 * 1024 * 1024) return res.status(413).render('errore', { titolo: 'Fascicolo troppo grande', messaggio: 'Scarica i documenti uno per uno.' });
        voci.push({ nome: `${archivio.nomeSicuro(p.nome) || 'Pratica'}/${f.percorso}`, percorso: abs });
      }
    }
    if (!voci.length) return res.status(404).render('errore', { titolo: 'Fascicolo vuoto', messaggio: 'Non ci sono ancora documenti da scaricare.' });
    const buf = require('../zip').creaZip(voci);
    Accessi.registra.run(lavoro.id, req.utente.id, `Fascicolo (${voci.length} documenti)`);
    const nome = `Fascicolo ${archivio.nomeSicuro(lavoro.titolo) || lavoro.codice}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(nome)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buf);
  } catch (e) { next(e); }
});

// Fascicolo del fabbricato in PDF su carta intestata: dati letti dai documenti e dalla scheda immobile
router.get('/lavori/:id/fabbricato.pdf', async (req, res, next) => {
  try {
    const lavoro = lavoroAccessibile(req);
    const admin = req.utente.ruolo === 'admin';
    if (!lavoro || !['proprietario', 'agenzia'].includes(lavoro.ruoloVista) || (!admin && !scheda.leggi(lavoro).attiva)) {
      return res.status(404).render('errore', { titolo: 'Fascicolo non disponibile', messaggio: '' });
    }
    const dati = await require('../fabbricato').fascicolo(lavoro, Pratiche.perLavoro.all(lavoro.id), req.app.locals.data);
    const buf = await require('../fascicoloPdf').creaPdf(dati, req.app.locals.data);
    if (!admin) Accessi.registra.run(lavoro.id, req.utente.id, 'Fascicolo del fabbricato (PDF)');
    const nome = `Fascicolo del fabbricato ${archivio.nomeSicuro(dati.indirizzo || lavoro.titolo) || lavoro.codice}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.scarica === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(nome)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buf);
  } catch (e) { next(e); }
});

router.get('/lavori/:id/file', (req, res) => {
  const lavoro = lavoroAccessibile(req);
  const pratica = lavoro && ruoli.perRuolo(Pratiche.perId.get(Number(req.query.p), lavoro.id), lavoro.ruoloVista);
  const rel = String(req.query.f || '');
  // Solo documenti pubblicati dallo studio: tutto il resto della cartella non è raggiungibile
  const abs = pratica && pubblicati.visibile(lavoro, pratica, rel) && archivio.fileDocumento(lavoro, pratica.cartella, rel);
  if (!abs) return res.status(404).render('errore', { titolo: 'File non trovato', messaggio: 'Il documento richiesto non è disponibile.' });
  Accessi.registra.run(lavoro.id, req.utente.id, `${pratica.cartella}/${rel}`);
  inviaFile(res, abs, { scarica: req.query.scarica === '1' });
});

// Documenti delle imprese del cantiere: solo se l'impresa è collegata al lavoro e visibile al cliente
router.get('/lavori/:id/imprese/:iid/documenti/:did', (req, res) => {
  const lavoro = lavoroAccessibile(req);
  const iid = Number(req.params.iid);
  const link = lavoro && lavoro.sicurezza && ruoli.RUOLI[lavoro.ruoloVista].sicurezza && imprese.Q.collegamento.get(lavoro.id, iid);
  const doc = link && link.visibile && imprese.Q.documento.get(Number(req.params.did), iid);
  if (doc && doc.tipo === 'altro') return res.status(404).render('errore', { titolo: 'File non trovato', messaggio: 'Il documento richiesto non è disponibile.' });
  const abs = doc && imprese.percorsoFile(doc);
  if (!abs) return res.status(404).render('errore', { titolo: 'File non trovato', messaggio: 'Il documento richiesto non è disponibile.' });
  const imp = imprese.Q.perId.get(iid);
  Accessi.registra.run(lavoro.id, req.utente.id, `Sicurezza cantiere/${imp.ragione_sociale}/${imprese.TIPI[doc.tipo]}`);
  inviaFile(res, abs, { scarica: req.query.scarica === '1' });
});

router.get('/lavori/:id/verbali/:vid', (req, res) => {
  const lavoro = lavoroAccessibile(req);
  const v = lavoro && lavoro.sicurezza && ruoli.RUOLI[lavoro.ruoloVista].sicurezza && imprese.Q.verbale.get(Number(req.params.vid), lavoro.id);
  const abs = v && v.visibile && imprese.percorsoVerbale(v);
  if (!abs) return res.status(404).render('errore', { titolo: 'File non trovato', messaggio: 'Il documento richiesto non è disponibile.' });
  Accessi.registra.run(lavoro.id, req.utente.id, `Sicurezza cantiere/Verbale ${v.tipo} del ${v.data}`);
  inviaFile(res, abs, { scarica: req.query.scarica === '1' });
});

// ---------- Documenti richiesti: il cliente carica i file ----------
function richiestaAperta(req, res, next) {
  const lavoro = lavoroAccessibile(req);
  // I documenti richiesti riguardano il proprietario/committente: agenzie e imprese non li vedono
  const r = lavoro && lavoro.ruoloVista === 'proprietario' && richieste.Q.perId.get(Number(req.params.rid), lavoro.id);
  if (!r) return res.status(404).render('errore', { titolo: 'Richiesta non trovata', messaggio: 'La richiesta non esiste o non è associata al tuo account.' });
  req.lavoro = lavoro; req.richiesta = r;
  next();
}
const tornaAlLavoro = (req, res, tipo, msg) => {
  req.session.flash = { tipo, msg };
  res.redirect(`/area/lavori/${req.lavoro.id}#richieste`);
};

router.post('/lavori/:id/richieste/:rid/file', richiestaAperta, (req, res, next) => {
  // Controlli prima di accettare qualsiasi dato: richiesta ancora aperta e numero di invii
  if (req.richiesta.stato === 'completa') return tornaAlLavoro(req, res, 'errore', 'Questa richiesta è già stata chiusa dallo studio.');
  if (richieste.troppiInvii(req.utente.id)) return tornaAlLavoro(req, res, 'errore', 'Troppi invii in poco tempo. Riprova più tardi.');
  res.on('close', () => { for (const f of req.files || []) if (f && f.path) fs.rm(f.path, { force: true }, () => {}); });
  caricaCliente(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `Un file supera il limite di ${richieste.LIMITI.fileMb} MB.`
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `Puoi inviare al massimo ${richieste.LIMITI.filePerInvio} file per volta.`
        : 'Caricamento non riuscito. Riprova.';
      return tornaAlLavoro(req, res, 'errore', msg);
    }
    next();
  });
}, auth.verificaCsrf, async (req, res, next) => {
  try {
    const files = req.files || [];
    if (!files.length) return tornaAlLavoro(req, res, 'errore', 'Scegli almeno un file da inviare.');
    const esito = await richieste.ricevi(req.lavoro, req.richiesta, files, req.utente.id);
    if (esito.salvati.length && req.utente.ruolo !== 'admin') {
      notifiche.avvisaStudio(`Documenti ricevuti: ${req.richiesta.titolo} – ${req.lavoro.codice}`,
        `${req.utente.nome} ha caricato ${esito.salvati.length} file per la richiesta «${req.richiesta.titolo}».\n\n`
        + `Lavoro: ${req.lavoro.codice} – ${req.lavoro.titolo}\nFile:\n${esito.salvati.map((n) => '  - ' + n).join('\n')}\n\n`
        + `Li trovi nella cartella del lavoro, in «${richieste.CARTELLA}/${req.richiesta.cartella}», e nel pannello:\n${notifiche.baseUrl(req)}/studio/lavori/${req.lavoro.id}#richieste`);
    }
    const scarti = esito.rifiutati.map((x) => `${x.nome} (${x.motivo})`).join('; ');
    if (!esito.salvati.length) return tornaAlLavoro(req, res, 'errore', `Nessun file inviato: ${scarti}.`);
    tornaAlLavoro(req, res, 'ok', `Inviat${esito.salvati.length === 1 ? 'o 1 file' : 'i ' + esito.salvati.length + ' file'} allo studio.${scarti ? ' Non accettati: ' + scarti + '.' : ''}`);
  } catch (e) { next(e); }
});

// Il cliente può togliere un file inviato per errore finché lo studio non chiude la richiesta
router.post('/lavori/:id/richieste/:rid/file/:fid/elimina', richiestaAperta, auth.verificaCsrf, async (req, res, next) => {
  try {
    const f = richieste.Q.fileId.get(Number(req.params.fid), req.richiesta.id);
    if (!f || req.richiesta.stato === 'completa') return tornaAlLavoro(req, res, 'errore', 'Il file non può più essere tolto: contatta lo studio.');
    if (req.utente.ruolo !== 'admin' && f.utente_id !== req.utente.id) return tornaAlLavoro(req, res, 'errore', 'Puoi togliere solo i file che hai inviato tu.');
    await richieste.eliminaFile(req.lavoro, req.richiesta, f);
    tornaAlLavoro(req, res, 'ok', 'File tolto.');
  } catch (e) { next(e); }
});

// Copia dei propri dati (diritto di accesso e portabilità, artt. 15 e 20 GDPR)
router.get('/profilo/dati', (req, res) => {
  const u = Utenti.perId.get(req.utente.id);
  const lavori = Utenti.lavori.all(u.id);
  const dati = {
    generato_il: new Date().toISOString(),
    titolare: { nome: config.studio.nomeBreve, indirizzo: config.studio.indirizzo, email: config.studio.email },
    account: { nome: u.nome, email: u.email, telefono: u.telefono, creato_il: u.creato_il, ultimo_accesso: u.ultimo_accesso, informativa_vista_il: u.informativa_il },
    lavori: lavori.map((l) => ({
      codice: l.codice, titolo: l.titolo, stato: l.stato,
      documenti_richiesti: richieste.elenco(l.id).map((r) => ({ richiesta: r.titolo, stato: r.stato, chiesto_il: r.creato_il,
        file_inviati: r.file.filter((f) => f.utente_id === u.id).map((f) => ({ nome: f.nome, dimensione: f.dimensione, inviato_il: f.caricato_il })) })),
    })),
    documenti_consultati: Accessi.perUtente.all(u.id),
    nota: 'I documenti delle pratiche sono scaricabili dall\'area clienti. Per rettifiche, cancellazione o altre richieste scrivi al titolare.',
  };
  res.setHeader('Content-Disposition', 'attachment; filename="i-miei-dati-area-clienti.json"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.type('application/json').send(JSON.stringify(dati, null, 2));
});

router.get('/profilo', (req, res) => {
  res.render('area/profilo', { titolo: 'Il mio profilo', messaggio: null, errore: null });
});

router.post('/profilo/password', auth.verificaCsrf, (req, res, next) => auth.inFila(`profilo|${req.utente.id}`, async () => {
  try {
    const [attuale, nuova, conferma] = ['attuale', 'nuova', 'conferma'].map((k) => (typeof req.body[k] === 'string' ? req.body[k] : ''));
    const u = Utenti.perId.get(req.utente.id);
    const render = (errore, messaggio = null) => res.render('area/profilo', { titolo: 'Il mio profilo', errore, messaggio });
    if (auth.loginBloccato(req, `profilo|${u.id}`)) return render('Troppi tentativi. Riprova tra un\'ora.');
    if (attuale.length > 200 || !(await auth.verificaPassword(attuale, u.password_hash))) {
      if (auth.registraErrore(req, `profilo|${u.id}`)) require('../notifiche').avvisaBlocco(req, { email: u.email, dove: 'profilo' });
      return render('La password attuale non è corretta.');
    }
    if (nuova.length < 10 || nuova.length > 200) return render('La nuova password deve avere tra 10 e 200 caratteri.');
    if (nuova !== conferma) return render('Le due password non coincidono.');
    Utenti.impostaPassword.run(await auth.hashPassword(nuova), u.id);
    // Chiude le altre sessioni aperte con la vecchia password (resta valida solo questa)
    Utenti.terminaAltreSessioni.run(u.id, req.sessionID);
    render(null, 'Password aggiornata correttamente.');
  } catch (e) { next(e); }
}));

// ---------- Firme online degli elaborati ----------
const flash = (req, tipo, msg) => { req.session.flash = { tipo, msg }; };
const listaIds = (v) => [].concat(v || []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
const fuso = (ms) => new Date(ms).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });

/** Richieste raggruppate per lavoro e poi per pratica, per le pagine del cliente, con lo stato delle aperture. */
function perLavoro(richieste, utenteId) {
  const gruppi = new Map();
  for (const r of richieste) {
    if (!gruppi.has(r.lavoro_id)) gruppi.set(r.lavoro_id, { id: r.lavoro_id, codice: r.lavoro_codice, titolo: r.lavoro_titolo, richieste: [] });
    const mancanti = new Set(firme.daAprire(utenteId, r.id).map((f) => `${f.pratica_id}|${f.percorso}`));
    const aperture = new Map(firme.Q.aperture.all(r.id, utenteId).map((a) => [`${a.pratica_id}|${a.percorso}`, a.aperto_il]));
    const pratiche = new Map();
    for (const f0 of r.file) {
      const k = `${f0.pratica_id}|${f0.percorso}`;
      const f = { ...f0, aperto: !mancanti.has(k), aperto_il: mancanti.has(k) ? null : aperture.get(k) };
      pratiche.set(f.pratica_cartella, [...(pratiche.get(f.pratica_cartella) || []), f]);
    }
    gruppi.get(r.lavoro_id).richieste.push({ ...r, tuttiAperti: !mancanti.size, pratiche: [...pratiche].map(([cartella, file]) => ({ nome: require('../pratiche').nomeVisibile(cartella), file })) });
  }
  return [...gruppi.values()];
}

router.get('/firme', (req, res) => {
  if (req.utente.ruolo === 'admin') return res.redirect('/studio');
  res.render('area/firme', { titolo: 'Elaborati da approvare', gruppi: perLavoro(firme.daApprovare(req.utente.id), req.utente.id), dichiarazione: firme.DICHIARAZIONE, attestati: firme.firmeUtente(req.utente.id) });
});

router.post('/firme/codice', auth.verificaCsrf, async (req, res, next) => {
  try {
    const u = Utenti.perId.get(req.utente.id);
    if (tentativi.firmaBloccata(u.id)) { flash(req, 'errore', 'Troppi codici errati: riprova tra un\'ora o contatta lo studio.'); return res.redirect('/area/firme'); }
    if (!req.body.accetto) { flash(req, 'errore', 'Per approvare devi confermare la dichiarazione.'); return res.redirect('/area/firme'); }
    const ids = listaIds(req.body.richieste);
    const c = firme.creaCodice(u, req.sessionID, ids);
    if (!c.ok) { flash(req, 'errore', c.motivo); return res.redirect('/area/firme'); }
    const titoli = firme.daApprovare(u.id).filter((r) => ids.includes(r.id)).map((r) => `- ${r.titolo} (${r.lavoro_titolo})`).join('\n');
    const inviata = await posta.invia({ a: u.email, oggetto: 'Codice per approvare gli elaborati',
      testo: `Gentile ${u.nome},\n\nil codice per approvare gli elaborati è:\n\n${c.codice}\n\nÈ valido 10 minuti (fino alle ${fuso(c.scade)}) e si può usare una sola volta. Riguarda:\n${titoli}\n\nSe non hai chiesto tu questo codice, ignora questa email e avvisa lo studio.` }).catch((e) => { console.error('Codice firma non inviato:', e.message); return false; });
    if (!inviata) { firme.annullaCodice(u.id); flash(req, 'errore', 'Non è stato possibile inviare l\'email con il codice. Riprova tra qualche minuto o contatta lo studio.'); return res.redirect('/area/firme'); }
    req.session.firmaInCorso = ids;
    res.redirect('/area/firme/conferma');
  } catch (e) { next(e); }
});

router.get('/firme/conferma', (req, res) => {
  const ids = req.session.firmaInCorso || [];
  const scelte = firme.daApprovare(req.utente.id).filter((r) => ids.includes(r.id));
  if (!scelte.length) return res.redirect('/area/firme');
  res.render('area/firme-conferma', { titolo: 'Conferma con il codice', gruppi: perLavoro(scelte, req.utente.id), email: req.utente.email, errore: null });
});

router.post('/firme/conferma', auth.verificaCsrf, (req, res, next) => auth.inFila(`firma|${req.utente.id}`, async () => {
  try {
    const u = Utenti.perId.get(req.utente.id);
    const ids = req.session.firmaInCorso || [];
    const errore = (msg) => {
      const scelte = firme.daApprovare(u.id).filter((r) => ids.includes(r.id));
      if (!scelte.length) { flash(req, 'errore', msg); return res.redirect('/area/firme'); }
      return res.status(400).render('area/firme-conferma', { titolo: 'Conferma con il codice', gruppi: perLavoro(scelte, req.utente.id), email: u.email, errore: msg });
    };
    if (tentativi.firmaBloccata(u.id)) return errore('Troppi codici errati: riprova tra un\'ora o contatta lo studio.');
    // Il modulo dice quali richieste mostrava: se nel frattempo ne è stato chiesto un altro insieme (altra scheda), non si firma
    const mostrate = listaIds(req.body.mostrate).sort((a, b) => a - b).join(',');
    if (mostrate !== [...ids].sort((a, b) => a - b).join(',')) {
      flash(req, 'errore', 'Questa pagina non era aggiornata: controlla le richieste scelte e inserisci il codice dalla pagina appena aperta.');
      return res.redirect(ids.length ? '/area/firme/conferma' : '/area/firme');
    }
    const esito = await firme.firma({ utente: u, sessionId: req.sessionID, richiesteIds: ids, codice: String(req.body.codice || '').slice(0, 20), ip: req.ip, userAgent: req.get('user-agent') });
    if (!esito.ok) {
      if (/errat/i.test(esito.motivo) && tentativi.registraErroreFirma(u.id)) notifiche.avvisaBlocco(req, { email: u.email, dove: 'firma online' });
      return errore(esito.motivo);
    }
    tentativi.azzeraFirma(u.id);
    delete req.session.firmaInCorso;
    for (const f of esito.firme) {
      const firma = firme.firmaPerId(f.id);
      notifiche.avvisaStudio(`Elaborati approvati: ${firma.lavoro_codice} – ${u.nome}`,
        `${u.nome} (${u.email}) ha approvato online:\n${firma.richieste.map((r) => `- ${r.titolo}`).join('\n')}\n\nLavoro: ${firma.lavoro_codice} – ${firma.lavoro_titolo}\nRiferimento attestato: ${firma.codice_rif}\nL'attestato si scarica dalla pagina del lavoro, sezione "Firme online".`);
    }
    for (const id of esito.completate) {
      const r = firme.richiesta(id);
      notifiche.avvisaStudio(`Approvazione completa: ${r.titolo}`, `Tutti i proprietari hanno approvato «${r.titolo}» (${r.lavoro_codice} – ${r.lavoro_titolo}). Puoi procedere con la presentazione.`);
    }
    for (const r of esito.daRifare) {
      notifiche.avvisaStudio(`Richiesta da rifare: ${r.titolo}`, `${u.nome} non ha potuto approvare «${r.titolo}»: ${r.motivo}.\nAnnulla la richiesta e inviane una nuova dalla pagina del lavoro, sezione "Firme online".`);
    }
    // Copia per email al firmatario: attestato e tavole approvate, archiviate con il messaggio
    let copie = 0;
    for (const f of esito.firme) {
      const e = await invii.inviaConferma(f.id).catch((err) => { console.error('Email di conferma non inviata:', err.message); return null; });
      if (e && e.inviata) copie++;
    }
    let msg = esito.firme.length ? 'Approvazione registrata. Trovi l\'attestato qui sotto.' : '';
    if (esito.firme.length) msg += copie ? ' Ti abbiamo inviato una copia per email.' : ' Non è stato possibile inviare la copia per email: lo studio te la invierà.';
    if (esito.daRifare.length) msg += `${msg ? ' ' : ''}Alcuni elaborati sono cambiati nel frattempo: lo studio ti invierà una nuova richiesta.`;
    flash(req, esito.firme.length ? 'ok' : 'errore', msg);
    res.redirect('/area/firme');
  } catch (e) { next(e); }
}));

// Apertura di un file dalla pagina di approvazione: obbligatoria prima di firmare, registrata con data, IP e impronta
router.get('/firme/:rid/file', async (req, res, next) => {
  try {
    const u = Utenti.perId.get(req.utente.id);
    const a = await firme.registraApertura(u, req.params.rid, req.query.p, String(req.query.f || ''), req.ip);
    if (!a.ok) return res.status(404).render('errore', { titolo: 'File non trovato', messaggio: 'Il documento richiesto non è disponibile.' });
    const r = firme.richiesta(req.params.rid);
    Accessi.registra.run(r.lavoro_id, u.id, `${r.file.find((f) => f.pratica_id === Number(req.query.p) && f.percorso === String(req.query.f)).pratica_cartella}/${req.query.f}`);
    inviaFile(res, a.abs);
  } catch (e) { next(e); }
});

router.post('/firme/:rid/problema', auth.verificaCsrf, (req, res) => {
  const u = Utenti.perId.get(req.utente.id);
  const r = firme.segnalaProblema(u, req.params.rid, req.body.nota);
  if (!r) { flash(req, 'errore', 'Scrivi cosa non va negli elaborati.'); return res.redirect('/area/firme'); }
  notifiche.avvisaStudio(`Problema segnalato: ${r.titolo}`, `${u.nome} (${u.email}) ha segnalato un problema sugli elaborati «${r.titolo}» (${r.lavoro_codice} – ${r.lavoro_titolo}):\n\n${String(req.body.nota).trim().slice(0, 2000)}\n\nLa richiesta è sospesa: correggi gli elaborati e inviane una nuova dalla pagina del lavoro.`);
  flash(req, 'ok', 'Grazie, la segnalazione è arrivata allo studio: riceverai una nuova richiesta con gli elaborati corretti.');
  res.redirect('/area/firme');
});

router.get('/firme/attestati/:fid', async (req, res, next) => {
  try {
    const f = firme.firmaPerId(req.params.fid);
    if (!f || f.utente_id !== req.utente.id) return res.status(404).render('errore', { titolo: 'Attestato non trovato', messaggio: '' });
    inviaFile(res, await firme.garantisciAttestato(f.id), { scarica: true });
  } catch (e) { next(e); }
});

module.exports = router;
