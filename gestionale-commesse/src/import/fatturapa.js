'use strict';
const { XMLParser } = require('fast-xml-parser');

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  processEntities: true,
  isArray: (nome) => ['FatturaElettronicaBody', 'DettaglioLinee', 'DatiDDT', 'RiferimentoNumeroLinea', 'DatiRiepilogo', 'Causale'].includes(nome),
});

const numero = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const tondo = (n) => Math.round(n * 100) / 100;
/** Note di credito (TD04) e autofatture di storno (TD08) riducono costi o ricavi */
const TIPI_NEGATIVI = new Set(['TD04', 'TD08']);

function soggetto(nodo) {
  const da = nodo?.DatiAnagrafici || {};
  const id = da.IdFiscaleIVA || {};
  const an = da.Anagrafica || {};
  const denominazione = an.Denominazione || [an.Nome, an.Cognome].filter(Boolean).join(' ') || 'Senza nome';
  return {
    piva: String(id.IdCodice || '').trim(),
    paese: String(id.IdPaese || 'IT').trim(),
    cf: String(da.CodiceFiscale || '').trim(),
    denominazione: String(denominazione).trim(),
  };
}

/**
 * Legge l'XML di una fattura elettronica (FatturaPA).
 * Restituisce cedente, cessionario e uno o più documenti (un file può contenere un "lotto" di fatture).
 */
function leggiFatturaPA(xml) {
  let obj;
  try { obj = parser.parse(xml); } catch (e) { throw new Error(`XML non valido: ${e.message}`); }
  const radice = obj.FatturaElettronica;
  if (!radice?.FatturaElettronicaHeader || !radice.FatturaElettronicaBody) {
    throw new Error('Il file non è una fattura elettronica');
  }
  const h = radice.FatturaElettronicaHeader;
  const documenti = radice.FatturaElettronicaBody.map((corpo) => {
    const dg = corpo.DatiGenerali?.DatiGeneraliDocumento || {};
    const tipo = String(dg.TipoDocumento || 'TD01');
    const segno = TIPI_NEGATIVI.has(tipo) ? -1 : 1;
    const linee = corpo.DatiBeniServizi?.DettaglioLinee || [];
    const ddt = corpo.DatiGenerali?.DatiDDT || [];
    const ddtPerLinea = new Map();
    for (const d of ddt) {
      const rif = d.RiferimentoNumeroLinea || [];
      if (rif.length) for (const n of rif) ddtPerLinea.set(Number(n), String(d.NumeroDDT));
      else if (ddt.length === 1) for (const l of linee) ddtPerLinea.set(Number(l.NumeroLinea), String(d.NumeroDDT));
    }
    const righe = linee.map((l) => ({
      numero: Number(l.NumeroLinea),
      descrizione: String(l.Descrizione || '').replace(/\s+/g, ' ').trim(),
      quantita: l.Quantita != null ? numero(l.Quantita) : null,
      prezzo: l.PrezzoUnitario != null ? numero(l.PrezzoUnitario) : null,
      importo: tondo(segno * numero(l.PrezzoTotale)),
      aliquota: numero(l.AliquotaIVA),
      ddt: ddtPerLinea.get(Number(l.NumeroLinea)) || null,
    }));
    const riep = corpo.DatiBeniServizi?.DatiRiepilogo || [];
    const imponibile = riep.length ? riep.reduce((s, r) => s + numero(r.ImponibileImporto), 0) * segno : righe.reduce((s, r) => s + r.importo, 0);
    const iva = riep.reduce((s, r) => s + numero(r.Imposta), 0) * segno;
    const totale = dg.ImportoTotaleDocumento != null ? numero(dg.ImportoTotaleDocumento) * segno : imponibile + iva;
    return {
      tipo,
      numero: String(dg.Numero || '').trim(),
      data: String(dg.Data || '').slice(0, 10),
      causale: (dg.Causale || []).join(' ').trim(),
      imponibile: tondo(imponibile),
      iva: tondo(iva),
      totale: tondo(totale),
      righe,
    };
  });
  return { cedente: soggetto(h.CedentePrestatore), cessionario: soggetto(h.CessionarioCommittente), documenti };
}

module.exports = { leggiFatturaPA };
