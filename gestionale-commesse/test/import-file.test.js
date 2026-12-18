'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const AdmZip = require('adm-zip');
const { generaXml } = require('../src/import/genera-xml');
const { estraiXmlDaP7m } = require('../src/import/p7m');
const { leggiFatturaPA } = require('../src/import/fatturapa');
const { estraiFile } = require('../src/import/zip');

const DITTA = { piva: '01234567890', denominazione: 'Edil Pittura Srl' };
const FORN = { piva: '09876543210', denominazione: 'Colorificio Valdarno Spa' };
const base = {
  cedente: FORN, cessionario: DITTA, numero: 'A/123', data: '2026-03-10',
  righe: [
    { descrizione: 'DDT 45 del 02/03/2026 cantiere Via Roma', importo: 0 },
    { descrizione: 'Idropittura bianca 14 lt', quantita: 4, importo: 180 },
    { descrizione: 'Stucco in polvere', importo: 20.5 },
  ],
  ddt: [{ numero: '45', data: '2026-03-02', linee: [1, 2, 3] }],
  causale: 'Materiale cantiere',
};

test('legge cedente, cessionario, righe e DDT collegati alle linee', () => {
  const f = leggiFatturaPA(generaXml(base));
  assert.equal(f.cedente.piva, '09876543210');
  assert.equal(f.cedente.denominazione, 'Colorificio Valdarno Spa');
  assert.equal(f.cessionario.piva, '01234567890');
  assert.equal(f.documenti.length, 1);
  const d = f.documenti[0];
  assert.equal(d.tipo, 'TD01');
  assert.equal(d.numero, 'A/123');
  assert.equal(d.data, '2026-03-10');
  assert.equal(d.causale, 'Materiale cantiere');
  assert.equal(d.imponibile, 200.5);
  assert.equal(d.righe.length, 3);
  assert.equal(d.righe[1].descrizione, 'Idropittura bianca 14 lt');
  assert.equal(d.righe[1].importo, 180);
  assert.equal(d.righe[1].quantita, 4);
  assert.equal(d.righe[2].ddt, '45');
});

test('nota di credito TD04: importi negativi', () => {
  const f = leggiFatturaPA(generaXml({ ...base, tipo: 'TD04', righe: [{ descrizione: 'Reso', importo: 50 }], ddt: [] }));
  assert.equal(f.documenti[0].righe[0].importo, -50);
  assert.equal(f.documenti[0].imponibile, -50);
});

test('XML che non è una fattura: errore chiaro', () => {
  assert.throws(() => leggiFatturaPA('<?xml version="1.0"?><Altro/>'), /non è una fattura elettronica/i);
});

function firma(xml, opzioni) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p7m-'));
  const k = path.join(dir, 'k.pem'), c = path.join(dir, 'c.pem'), i = path.join(dir, 'f.xml'), o = path.join(dir, 'f.p7m');
  fs.writeFileSync(i, xml);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', k, '-out', c, '-subj', '/CN=Test', '-days', '1'], { stdio: 'ignore' });
  execFileSync('openssl', ['cms', '-sign', '-binary', '-nodetach', '-in', i, '-signer', c, '-inkey', k, '-outform', 'DER', '-out', o, ...opzioni], { stdio: 'ignore' });
  return fs.readFileSync(o);
}

test('p7m DER: estrae l\'XML intero', () => {
  const xml = generaXml(base);
  assert.equal(estraiXmlDaP7m(firma(xml, [])).toString('utf8'), xml);
});

test('p7m BER a lunghezza indefinita e contenuto spezzato (-stream)', () => {
  const xml = generaXml({ ...base, righe: Array.from({ length: 60 }, (_, i) => ({ descrizione: `Articolo numero ${i} con descrizione lunga`, importo: i })) });
  assert.ok(xml.length > 4000);
  assert.equal(estraiXmlDaP7m(firma(xml, ['-stream'])).toString('utf8'), xml);
});

test('p7m codificato in base64', () => {
  const xml = generaXml(base);
  const b64 = Buffer.from(firma(xml, []).toString('base64').replace(/(.{64})/g, '$1\r\n'));
  assert.equal(estraiXmlDaP7m(b64).toString('utf8'), xml);
});

test('zip annidato: prende xml e p7m, ignora metadati e pdf', () => {
  const xml = generaXml(base);
  const interno = new AdmZip();
  interno.addFile('IT09876543210_00002.xml', Buffer.from(generaXml({ ...base, numero: 'A/124' })));
  const esterno = new AdmZip();
  esterno.addFile('IT09876543210_00001.xml.p7m', firma(xml, []));
  esterno.addFile('IT09876543210_00001_MT_001.xml', Buffer.from('<?xml version="1.0"?><FileMetadati/>'));
  esterno.addFile('stampa.pdf', Buffer.from('%PDF-1.4'));
  esterno.addFile('marzo/altre.zip', interno.toBuffer());
  const file = estraiFile('export.zip', esterno.toBuffer());
  assert.deepEqual(file.map((x) => x.nome).sort(), ['IT09876543210_00001.xml.p7m', 'marzo/altre.zip/IT09876543210_00002.xml']);
  assert.ok(file.every((x) => x.xml.includes('FatturaElettronica')));
});

test('xml con BOM e codifica ISO-8859-1 dichiarata', () => {
  const xml = generaXml({ ...base, righe: [{ descrizione: 'Pittura però più bella', importo: 10 }], ddt: [] })
    .replace('encoding="UTF-8"', 'encoding="ISO-8859-1"');
  const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(xml, 'latin1')]);
  const [f] = estraiFile('f.xml', buf);
  assert.equal(leggiFatturaPA(f.xml).documenti[0].righe[0].descrizione, 'Pittura però più bella');
});
