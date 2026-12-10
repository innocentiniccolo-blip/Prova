'use strict';
/**
 * Email di conferma al cliente dopo la firma online: attestato in PDF e copia degli elaborati approvati.
 * Ogni messaggio viene archiviato in dati/invii/<riferimento>/: il testo, gli allegati esatti
 * e un manifesto con le impronte SHA-256, così si può dimostrare che cosa è stato inviato e quando.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');
const posta = require('./posta');
const archivio = require('./archivio');
const firme = require('./firme');
const { Lavori } = require('./modelli');

/** Sopra questo peso la posta del cliente spesso rifiuta il messaggio: in quel caso non si allegano le tavole. */
const LIMITE_ALLEGATI_BYTE = 18 * 1024 * 1024;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const pulisci = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 150);
const cartellaInvii = () => path.join(config.datiDir, 'invii');

/** Legge i file approvati così come sono nell'archivio. Quelli cambiati o spariti non si allegano. */
function fileApprovati(firma) {
  const lavoro = Lavori.perId.get(firma.lavoro_id);
  const ok = [];
  const saltati = [];
  const nomi = new Set();
  for (const f of firma.file) {
    const etichetta = `${f.pratica_cartella} - ${f.nome}`;
    const abs = lavoro && archivio.fileDocumento(lavoro, f.pratica_cartella, f.percorso);
    if (!abs) { saltati.push({ nome: etichetta, motivo: 'non più disponibile nell\'archivio' }); continue; }
    const buf = fs.readFileSync(abs);
    if (sha(buf) !== f.sha256) { saltati.push({ nome: etichetta, motivo: 'modificato dopo l\'approvazione' }); continue; }
    let nome = pulisci(etichetta);
    for (let n = 2; nomi.has(nome); n++) nome = pulisci(`${etichetta} (${n})`);
    nomi.add(nome);
    ok.push({ nome, buf });
  }
  return { ok, saltati };
}

/**
 * Invia al firmatario l'attestato e la copia delle tavole approvate, poi archivia il messaggio.
 * `invia` è sostituibile nelle prove. Restituisce { inviata, allegati, saltati, cartella }.
 */
async function inviaConferma(firmaId, { invia = posta.invia, ora = () => new Date() } = {}) {
  const firma = firme.firmaPerId(firmaId);
  if (!firma) return { inviata: false, motivo: 'firma non trovata' };
  const attestato = await firme.garantisciAttestato(firma.id);
  const quando = ora();
  const { ok, saltati } = fileApprovati(firma);
  const peso = fs.statSync(attestato).size + ok.reduce((s, f) => s + f.buf.length, 0);
  const tavole = peso <= LIMITE_ALLEGATI_BYTE ? ok : [];
  if (tavole !== ok) saltati.push(...ok.map((f) => ({ nome: f.nome, motivo: 'troppo pesante per l\'email: chiedilo allo studio' })));
  const allegati = [{ nome: `Attestato ${firma.codice_rif}.pdf`, buf: fs.readFileSync(attestato) }, ...tavole];

  const oggetto = `Approvazione elaborati – ${firma.lavoro_codice} – attestato ${firma.codice_rif}`;
  const testo = `Gentile ${firma.nome},\n\nhai approvato online gli elaborati del lavoro ${firma.lavoro_codice} – ${firma.lavoro_titolo}.\n\n`
    + `In allegato trovi:\n- l'attestato di approvazione (riferimento ${firma.codice_rif});\n- la copia degli elaborati approvati (${tavole.length} file).\n`
    + (saltati.length ? `\nNon sono allegati: ${saltati.map((s) => `«${s.nome}» (${s.motivo})`).join('; ')}.\n` : '')
    + `\nConserva questi documenti: lo studio li archivia per 10 anni.`;

  const dir = path.join(cartellaInvii(), firma.codice_rif);
  fs.mkdirSync(path.join(dir, 'allegati'), { recursive: true });
  for (const a of allegati) fs.writeFileSync(path.join(dir, 'allegati', a.nome), a.buf);

  let inviata = false;
  let errore = null;
  try {
    inviata = await invia({ a: firma.email, oggetto, testo, allegati: allegati.map((a) => ({ filename: a.nome, content: a.buf })) });
  } catch (e) { errore = e.message; }

  const manifesto = {
    riferimento: firma.codice_rif, lavoro: firma.lavoro_codice, destinatario: firma.email,
    stato: inviata ? 'inviata' : 'non_inviata', errore, quando: quando.toISOString(),
    allegati: allegati.map((a) => ({ nome: a.nome, byte: a.buf.length, sha256: sha(a.buf) })),
    non_allegati: saltati,
  };
  fs.writeFileSync(path.join(dir, 'messaggio.txt'), `A: ${firma.email}\nOggetto: ${oggetto}\nData: ${quando.toISOString()}\n\n${testo}\n\nAllegati:\n${allegati.map((a) => `- ${a.nome}`).join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'manifesto.json'), JSON.stringify(manifesto, null, 2));
  firme.Q.invio.run(quando.toISOString(), inviata ? 'inviata' : 'non_inviata', firma.id);
  return { inviata, allegati: tavole.length, saltati, cartella: dir };
}

module.exports = { inviaConferma, fileApprovati, LIMITE_ALLEGATI_BYTE };
