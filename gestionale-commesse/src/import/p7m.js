'use strict';
/**
 * Estrae il contenuto (l'XML della fattura) da un file firmato .p7m (CAdES / CMS SignedData).
 * Parser BER minimale: gestisce lunghezze indefinite e OCTET STRING spezzati in più pezzi,
 * che alcuni software di firma producono.
 */
const OID_DATA = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01]);

function leggiElemento(buf, pos) {
  const inizio = pos;
  let tag = buf[pos++];
  const costruito = (tag & 0x20) !== 0;
  if ((tag & 0x1f) === 0x1f) { while (buf[pos] & 0x80) pos++; pos++; } // tag lunghi (rari)
  let lung = buf[pos++];
  let indefinita = false;
  if (lung === 0x80) indefinita = true;
  else if (lung & 0x80) {
    const nb = lung & 0x7f;
    if (nb > 4) throw new Error('lunghezza non valida');
    lung = 0;
    for (let i = 0; i < nb; i++) lung = lung * 256 + buf[pos++];
  }
  const el = { tag, costruito, inizio, dati: pos, figli: null, fine: 0 };
  if (indefinita) {
    if (!costruito) throw new Error('lunghezza indefinita su elemento semplice');
    el.figli = [];
    while (!(buf[pos] === 0 && buf[pos + 1] === 0)) {
      if (pos >= buf.length) throw new Error('file troncato');
      const f = leggiElemento(buf, pos);
      el.figli.push(f);
      pos = f.fine;
    }
    el.fineDati = pos;
    el.fine = pos + 2;
  } else {
    el.fineDati = pos + lung;
    el.fine = pos + lung;
    if (el.fine > buf.length) throw new Error('file troncato');
    if (costruito) {
      el.figli = [];
      let p = pos;
      while (p < el.fineDati) { const f = leggiElemento(buf, p); el.figli.push(f); p = f.fine; }
    }
  }
  return el;
}

function raccogliOttetti(buf, el, pezzi) {
  if (!el.costruito) pezzi.push(buf.subarray(el.dati, el.fineDati));
  else for (const f of el.figli) raccogliOttetti(buf, f, pezzi);
}

function cercaContenuto(buf, el) {
  if (!el.figli) return null;
  const [a, b] = el.figli;
  if (a && b && a.tag === 0x06 && buf.subarray(a.inizio, a.fine).equals(OID_DATA) && b.tag === 0xa0 && b.figli?.length) {
    const pezzi = [];
    raccogliOttetti(buf, b.figli[0], pezzi);
    return Buffer.concat(pezzi);
  }
  for (const f of el.figli) {
    const r = cercaContenuto(buf, f);
    if (r) return r;
  }
  return null;
}

function forseBase64(buf) {
  if (buf[0] === 0x30) return buf;
  const testo = buf.toString('latin1').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=]+$/.test(testo)) return Buffer.from(testo, 'base64');
  return buf;
}

/** Ripiego: cerca direttamente l'XML dentro i byte (funziona se il contenuto non è spezzato). */
function cercaXmlGrezzo(buf) {
  const s = buf.toString('latin1');
  const i = s.indexOf('<?xml');
  const m = /<\/([A-Za-z0-9_]+:)?FatturaElettronica>/.exec(s);
  if (i >= 0 && m) return buf.subarray(i, m.index + m[0].length);
  return null;
}

function estraiXmlDaP7m(buffer) {
  const buf = forseBase64(buffer);
  try {
    const radice = leggiElemento(buf, 0);
    const c = cercaContenuto(buf, radice);
    if (c && c.length) return c;
  } catch { /* provo il ripiego */ }
  const grezzo = cercaXmlGrezzo(buf);
  if (grezzo) return grezzo;
  throw new Error('file firmato (.p7m) non leggibile');
}

module.exports = { estraiXmlDaP7m };
