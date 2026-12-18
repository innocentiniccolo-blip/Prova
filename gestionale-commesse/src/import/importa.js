'use strict';
const { leggiImpostazione, transazione } = require('../db');
const { leggiFatturaPA } = require('./fatturapa');
const { abbinaRighe, commessePerAbbinamento } = require('./abbina');

const pulisciPiva = (s) => String(s || '').toUpperCase().replace(/^IT/, '').replace(/\s+/g, '');

/**
 * Importa le fatture estratte dai file Aruba.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{nome:string, xml?:string, errore?:string}[]} file
 */
function importaFile(db, file) {
  const piva = pulisciPiva(leggiImpostazione(db, 'piva_ditta'));
  const cf = pulisciPiva(leggiImpostazione(db, 'cf_ditta'));
  if (!piva) throw new Error('Prima di importare inserisci la P.IVA della ditta in Impostazioni: serve a distinguere fatture ricevute ed emesse.');
  const commesse = commessePerAbbinamento(db);
  const esito = { importate: 0, duplicate: 0, scartate: [], righe_assegnate: 0, righe_in_coda: 0 };

  const qEsiste = db.prepare('SELECT id FROM fatture WHERE direzione = ? AND piva_controparte = ? AND numero = ? AND data = ?');
  const qFattura = db.prepare(`INSERT INTO fatture (direzione, piva_controparte, denominazione, tipo_documento, numero, data, causale, imponibile, iva, totale, file_nome)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const qRiga = db.prepare('INSERT INTO righe (fattura_id, numero_linea, descrizione, quantita, prezzo, importo, aliquota, ddt, stato) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const qAss = db.prepare('INSERT INTO assegnazioni (riga_id, commessa_id, quota, origine) VALUES (?, ?, 1, ?)');
  const qForn = db.prepare('INSERT OR IGNORE INTO fornitori (piva, denominazione) VALUES (?, ?)');

  for (const f of file) {
    if (f.errore) { esito.scartate.push({ nome: f.nome, motivo: f.errore }); continue; }
    let fattura;
    try { fattura = leggiFatturaPA(f.xml); } catch (e) { esito.scartate.push({ nome: f.nome, motivo: e.message }); continue; }
    const ced = fattura.cedente, ces = fattura.cessionario;
    const eNostra = (s) => (s.piva && pulisciPiva(s.piva) === piva) || (s.cf && (pulisciPiva(s.cf) === piva || (cf && pulisciPiva(s.cf) === cf)));
    let direzione, contro;
    if (eNostra(ced)) { direzione = 'emessa'; contro = ces; }
    else if (eNostra(ces)) { direzione = 'ricevuta'; contro = ced; }
    else {
      esito.scartate.push({ nome: f.nome, motivo: `la fattura non riguarda la ditta (tra ${ced.denominazione} e ${ces.denominazione})` });
      continue;
    }
    const pivaContro = pulisciPiva(contro.piva || contro.cf);
    transazione(db, () => {
      if (direzione === 'ricevuta') qForn.run(pivaContro, contro.denominazione);
      for (const d of fattura.documenti) {
        if (qEsiste.get(direzione, pivaContro, d.numero, d.data)) { esito.duplicate++; continue; }
        const fid = Number(qFattura.run(direzione, pivaContro, contro.denominazione, d.tipo, d.numero, d.data, d.causale, d.imponibile, d.iva, d.totale, f.nome).lastInsertRowid);
        const abbinate = abbinaRighe(d.righe, d.causale, commesse);
        d.righe.forEach((r, i) => {
          const a = abbinate[i];
          const stato = r.importo === 0 ? 'ignorata' : a.commessa_id ? 'assegnata' : 'da_assegnare';
          const rid = Number(qRiga.run(fid, r.numero, r.descrizione, r.quantita, r.prezzo, r.importo, r.aliquota, r.ddt, stato).lastInsertRowid);
          if (stato === 'assegnata') { qAss.run(rid, a.commessa_id, a.origine); esito.righe_assegnate++; }
          if (stato === 'da_assegnare') esito.righe_in_coda++;
        });
        esito.importate++;
      }
    });
  }
  return esito;
}

/** Riprova l'abbinamento automatico sulle righe ancora in coda. Restituisce quante ne ha assegnate. */
function riabbina(db) {
  const commesse = commessePerAbbinamento(db);
  const fatture = db.prepare("SELECT DISTINCT f.id, f.causale FROM fatture f JOIN righe r ON r.fattura_id = f.id WHERE r.stato = 'da_assegnare'").all();
  const qRighe = db.prepare('SELECT id, descrizione, ddt, importo, stato FROM righe WHERE fattura_id = ? ORDER BY numero_linea, id');
  const qAss = db.prepare('INSERT INTO assegnazioni (riga_id, commessa_id, quota, origine) VALUES (?, ?, 1, ?)');
  const qStato = db.prepare("UPDATE righe SET stato = 'assegnata' WHERE id = ?");
  let n = 0;
  transazione(db, () => {
    for (const f of fatture) {
      const righe = qRighe.all(f.id);
      const abb = abbinaRighe(righe, f.causale, commesse);
      righe.forEach((r, i) => {
        if (r.stato !== 'da_assegnare' || !abb[i].commessa_id) return;
        qAss.run(r.id, abb[i].commessa_id, abb[i].origine);
        qStato.run(r.id);
        n++;
      });
    }
  });
  return n;
}

module.exports = { importaFile, riabbina, pulisciPiva };
