'use strict';
/**
 * Genera un XML FatturaPA semplificato ma valido nella struttura.
 * Usato dai test e per creare lo zip di esempio.
 */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n2 = (n) => Number(n).toFixed(2);

function anagrafica(tag, p) {
  return `<${tag}><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>${p.piva}</IdCodice></IdFiscaleIVA>` +
    (p.cf ? `<CodiceFiscale>${p.cf}</CodiceFiscale>` : '') +
    `<Anagrafica><Denominazione>${esc(p.denominazione)}</Denominazione></Anagrafica></DatiAnagrafici>` +
    `<Sede><Indirizzo>Via Esempio 1</Indirizzo><CAP>52025</CAP><Comune>Montevarchi</Comune><Provincia>AR</Provincia><Nazione>IT</Nazione></Sede></${tag}>`;
}

/**
 * @param {{cedente:{piva,denominazione,cf?}, cessionario:{piva,denominazione,cf?}, tipo?:string, numero:string, data:string,
 *   causale?:string, righe:{descrizione:string, quantita?:number, prezzo?:number, importo:number, aliquota?:number}[],
 *   ddt?:{numero:string, data:string, linee:number[]}[]}} f
 */
function generaXml(f) {
  const righe = f.righe.map((r, i) => {
    const q = r.quantita ?? 1;
    const p = r.prezzo ?? (q ? r.importo / q : 0);
    return `<DettaglioLinee><NumeroLinea>${i + 1}</NumeroLinea><Descrizione>${esc(r.descrizione)}</Descrizione>` +
      `<Quantita>${n2(q)}</Quantita><PrezzoUnitario>${p.toFixed(4)}</PrezzoUnitario><PrezzoTotale>${n2(r.importo)}</PrezzoTotale>` +
      `<AliquotaIVA>${n2(r.aliquota ?? 22)}</AliquotaIVA></DettaglioLinee>`;
  }).join('');
  const imponibile = f.righe.reduce((s, r) => s + r.importo, 0);
  const iva = f.righe.reduce((s, r) => s + r.importo * (r.aliquota ?? 22) / 100, 0);
  const ddt = (f.ddt || []).map((d) => `<DatiDDT><NumeroDDT>${esc(d.numero)}</NumeroDDT><DataDDT>${d.data}</DataDDT>` +
    d.linee.map((l) => `<RiferimentoNumeroLinea>${l}</RiferimentoNumeroLinea>`).join('') + '</DatiDDT>').join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" versione="FPR12">
<FatturaElettronicaHeader>
<DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>${f.cedente.piva}</IdCodice></IdTrasmittente><ProgressivoInvio>1</ProgressivoInvio><FormatoTrasmissione>FPR12</FormatoTrasmissione><CodiceDestinatario>KRRH6B9</CodiceDestinatario></DatiTrasmissione>
${anagrafica('CedentePrestatore', f.cedente)}
${anagrafica('CessionarioCommittente', f.cessionario)}
</FatturaElettronicaHeader>
<FatturaElettronicaBody>
<DatiGenerali><DatiGeneraliDocumento><TipoDocumento>${f.tipo || 'TD01'}</TipoDocumento><Divisa>EUR</Divisa><Data>${f.data}</Data><Numero>${esc(f.numero)}</Numero>
<ImportoTotaleDocumento>${n2(imponibile + iva)}</ImportoTotaleDocumento>${f.causale ? `<Causale>${esc(f.causale)}</Causale>` : ''}</DatiGeneraliDocumento>${ddt}</DatiGenerali>
<DatiBeniServizi>${righe}<DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>${n2(imponibile)}</ImponibileImporto><Imposta>${n2(iva)}</Imposta></DatiRiepilogo></DatiBeniServizi>
</FatturaElettronicaBody>
</p:FatturaElettronica>`;
}
module.exports = { generaXml };
