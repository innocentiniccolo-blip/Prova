'use strict';
const AdmZip = require('adm-zip');
const { estraiXmlDaP7m } = require('./p7m');

/** Decodifica rispettando la codifica dichiarata nell'XML (UTF-8 o ISO-8859-1/Windows-1252). */
function decodifica(buf) {
  let b = buf;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  const testa = b.subarray(0, 200).toString('latin1');
  const m = /encoding=["']([^"']+)["']/i.exec(testa);
  const cod = (m?.[1] || 'utf-8').toLowerCase();
  const latino = /8859-1|latin|1252/.test(cod);
  return new TextDecoder(latino ? 'windows-1252' : 'utf-8').decode(b);
}

/**
 * Da un file caricato (zip, xml o p7m) restituisce l'elenco delle fatture trovate:
 * [{ nome, xml }] oppure [{ nome, errore }] per i file illeggibili.
 * I file di metadati SdI (_MT_) e gli altri formati (pdf, html...) vengono ignorati.
 */
function estraiFile(nome, buf, prefisso = '', annidato = false) {
  const basso = nome.toLowerCase();
  const pieno = prefisso + nome;
  if (basso.endsWith('.zip')) {
    let zip;
    try { zip = new AdmZip(buf); } catch { return [{ nome: pieno, errore: 'archivio zip danneggiato' }]; }
    const out = [];
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      out.push(...estraiFile(e.entryName, e.getData(), annidato ? pieno + '/' : '', true));
    }
    return out;
  }
  if (/_mt_\d+/i.test(basso)) return [];
  try {
    if (basso.endsWith('.p7m')) return [{ nome: pieno, xml: decodifica(estraiXmlDaP7m(buf)) }];
    if (basso.endsWith('.xml')) {
      const xml = decodifica(buf);
      return /FatturaElettronica[\s>]/.test(xml) ? [{ nome: pieno, xml }] : [];
    }
  } catch (e) {
    return [{ nome: pieno, errore: e.message }];
  }
  return [];
}

module.exports = { estraiFile, decodifica };
