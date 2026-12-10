'use strict';
/**
 * Attestato di approvazione degli elaborati (firme online), su carta intestata dello studio.
 * Riceve una firma completa (firme.firmaPerId) e restituisce il PDF in un Buffer.
 * Viene generato una volta sola, al momento della firma, e conservato senza modifiche.
 */
const PDFDocument = require('pdfkit');
const config = require('./config');
const { intestazione, COLORI, M } = require('./fascicoloPdf');

const { BLU, AZZURRO, GRIGIO, LINEA } = COLORI;
const NERO = '#1d2733';

const fuso = (opzioni) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', ...opzioni });
const dataIt = (iso) => fuso({ day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
const oraIt = (iso, secondi = true) => fuso({ hour: '2-digit', minute: '2-digit', ...(secondi ? { second: '2-digit' } : {}), hourCycle: 'h23' }).format(new Date(iso));
const dataSola = (aaaammgg) => aaaammgg.split('-').reverse().join('/');

function spazio(doc, h) {
  if (doc.y + h > doc.page.height - 80) doc.addPage();
}

function sezione(doc, titolo) {
  spazio(doc, 70);
  doc.y += 12;
  const y = doc.y;
  doc.rect(M, y + 1, 3, 12).fill(AZZURRO);
  doc.fillColor(BLU).font('Helvetica-Bold').fontSize(10).text(titolo.toUpperCase(), M + 10, y, { characterSpacing: 0.6, lineBreak: false });
  doc.moveTo(M, y + 18).lineTo(doc.page.width - M, y + 18).lineWidth(0.6).strokeColor(LINEA).stroke();
  doc.x = M; doc.y = y + 26;
}

function riga(doc, etichetta, valore) {
  const w = doc.page.width - 2 * M;
  const le = 150;
  const testo = valore || '—';
  doc.font('Helvetica').fontSize(10);
  const h = Math.max(14, doc.heightOfString(testo, { width: w - le }) + 4);
  spazio(doc, h);
  const y = doc.y;
  doc.fillColor(GRIGIO).fontSize(9).text(etichetta, M, y + 1, { width: le - 8 });
  doc.fillColor(NERO).fontSize(10).text(testo, M + le, y, { width: w - le });
  doc.x = M; doc.y = y + h;
}

function identificazione(f) {
  if (f.identificato_il && f.documento_identita) return `Firmatario identificato dallo studio in data ${dataSola(f.identificato_il)} mediante ${f.documento_identita}, conservato agli atti.`;
  if (f.identificato_il) return `Firmatario identificato dallo studio in data ${dataSola(f.identificato_il)}.`;
  if (f.documento_identita) return `Firmatario identificato dallo studio mediante ${f.documento_identita}, conservato agli atti.`;
  return 'Identificazione non registrata nella scheda del cliente.';
}

/** Elenco dei file approvati: per ogni file pratica, nome e impronta SHA-256 (su una riga a parte, a spaziatura fissa). */
function elencoFile(doc, f) {
  const w = doc.page.width - 2 * M;
  for (const r of f.richieste) {
    spazio(doc, 40);
    doc.fillColor(BLU).font('Helvetica-Bold').fontSize(9.5).text(`Richiesta: ${r.titolo}`, M, doc.y, { width: w });
    doc.y += 4;
    for (const x of f.file.filter((y) => y.richiesta_id === r.id)) {
      spazio(doc, 46);
      const y = doc.y;
      doc.fillColor(NERO).font('Helvetica').fontSize(9.5).text(`${x.pratica_cartella} › ${x.percorso}`, M + 8, y, { width: w - 8 });
      doc.fillColor(GRIGIO).font('Courier').fontSize(8).text(`SHA-256 ${x.sha256}`, M + 8, doc.y + 1, { width: w - 8 });
      doc.fillColor(GRIGIO).font('Helvetica').fontSize(8).text(x.aperto_il ? `Aperto dal firmatario il ${dataIt(x.aperto_il)} alle ${oraIt(x.aperto_il)}${x.aperto_ip ? ` (IP ${x.aperto_ip})` : ''}` : 'Apertura non registrata', M + 8, doc.y + 1, { width: w - 8 });
      doc.moveTo(M + 8, doc.y + 4).lineTo(M + w, doc.y + 4).lineWidth(0.3).strokeColor(LINEA).stroke();
      doc.x = M; doc.y += 8;
    }
  }
}

function piede(doc, i, n, codice) {
  // Il piè di pagina sta sotto il margine inferiore: senza azzerarlo pdfkit aprirebbe una pagina nuova
  const margine = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  const y = doc.page.height - 46;
  doc.moveTo(M, y - 6).lineTo(doc.page.width - M, y - 6).lineWidth(0.5).strokeColor(LINEA).stroke();
  doc.fillColor(GRIGIO).font('Helvetica').fontSize(7)
    .text('Firma elettronica semplice (art. 20 D.Lgs. 82/2005). Le impronte SHA-256 identificano in modo univoco il contenuto dei file approvati: un file modificato ha un\'impronta diversa.', M, y, { width: doc.page.width - 2 * M - 90, lineGap: 1 })
    .text(`${codice} · Pagina ${i} di ${n}`, doc.page.width - M - 90, y, { width: 90, align: 'right', lineBreak: false });
  doc.page.margins.bottom = margine;
}

async function creaAttestato(f) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 100, bottom: 70, left: M, right: M }, bufferPages: true,
    info: { Title: `Attestato di approvazione ${f.codice_rif}`, Author: config.studio.nome, Subject: `Approvazione elaborati – ${f.lavoro_codice}` } });
  const parti = [];
  doc.on('data', (b) => parti.push(b));
  const fine = new Promise((ok) => doc.on('end', ok));
  doc.on('pageAdded', () => intestazione(doc));
  intestazione(doc);

  doc.fillColor(BLU).font('Helvetica-Bold').fontSize(16).text('Attestato di approvazione degli elaborati', M, doc.y);
  doc.fillColor(GRIGIO).font('Helvetica').fontSize(9).text(`Riferimento ${f.codice_rif}`, M, doc.y + 2);

  sezione(doc, 'Lavoro');
  riga(doc, 'Codice', f.lavoro_codice);
  riga(doc, 'Titolo', f.lavoro_titolo);
  riga(doc, 'Indirizzo', f.lavoro_indirizzo);

  sezione(doc, 'Firmatario');
  riga(doc, 'Nome', f.nome);
  riga(doc, 'Email', f.email);
  riga(doc, 'Identificazione', identificazione(f));

  sezione(doc, 'Dichiarazione accettata');
  doc.fillColor(NERO).font('Helvetica-Oblique').fontSize(10).text(`«${f.dichiarazione}»`, M, doc.y, { width: doc.page.width - 2 * M, lineGap: 2 });

  sezione(doc, 'Elaborati approvati');
  elencoFile(doc, f);

  sezione(doc, 'Dati della firma');
  riga(doc, 'Firmato il', `${dataIt(f.firmato_il)} alle ${oraIt(f.firmato_il)} (ora italiana)`);
  riga(doc, 'Indirizzo IP', f.ip);
  riga(doc, 'Codice di conferma', `inviato a ${f.otp_email || f.email} il ${dataIt(f.otp_inviato_il)} alle ${oraIt(f.otp_inviato_il, false)}, valido 10 minuti, inserito correttamente`);
  riga(doc, 'Browser', f.user_agent);
  if (f.file.length && f.file.every((x) => x.aperto_il)) {
    doc.y += 6;
    doc.fillColor(NERO).font('Helvetica').fontSize(9).text('Il firmatario ha aperto ciascun elaborato prima di approvarlo, dalla pagina di approvazione dell\'area clienti. Il contenuto aperto coincide con quello approvato: l\'approvazione è consentita solo se l\'impronta del file aperto è uguale a quella sopra indicata.', M, doc.y, { width: doc.page.width - 2 * M, lineGap: 1 });
  }

  const pagine = doc.bufferedPageRange();
  for (let i = 0; i < pagine.count; i++) {
    doc.switchToPage(pagine.start + i);
    piede(doc, i + 1, pagine.count, f.codice_rif);
  }
  doc.end();
  await fine;
  return Buffer.concat(parti);
}

module.exports = { creaAttestato };
