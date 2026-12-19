'use strict';
/**
 * Dati di esempio realistici per una ditta di imbiancatura e muratura del Valdarno.
 * Le fatture passano dallo stesso import usato per i file Aruba, così si vede
 * l'abbinamento automatico (e qualche riga finisce in coda, come succede davvero).
 */
const { leggiImpostazione, scriviImpostazione, transazione } = require('./db');
const { generaXml } = require('./import/genera-xml');
const { importaFile, pulisciPiva } = require('./import/importa');

const TABELLE_DATI = ['utilizzi_f24', 'crediti', 'pagamenti_sub', 'contratti_sub', 'quote_manuali', 'costi_generali', 'conguagli', 'ore', 'dipendenti',
  'assegnazioni', 'righe', 'fatture', 'fornitori', 'spese', 'varianti', 'commesse'];

function cancellaTutto(db) {
  transazione(db, () => { for (const t of TABELLE_DATI) db.exec(`DELETE FROM ${t}`); });
}

/** Generatore pseudo-casuale ripetibile. */
function casuale(seme) { let s = seme; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

function caricaEsempio(db, anno = new Date().getFullYear()) {
  if (!leggiImpostazione(db, 'piva_ditta')) {
    scriviImpostazione(db, 'piva_ditta', '01234567890');
    scriviImpostazione(db, 'ragione_sociale', 'Edil Pittura Valdarno Srl (esempio)');
  }
  const ditta = { piva: pulisciPiva(leggiImpostazione(db, 'piva_ditta')), denominazione: leggiImpostazione(db, 'ragione_sociale', 'Ditta') };
  const A = anno, P = anno - 1;
  const rnd = casuale(42);

  transazione(db, () => {
    const ins = db.prepare(`INSERT INTO commesse (codice, nome, cliente, indirizzo, parole_chiave, stato, preventivo, costi_previsti, data_approvazione, data_inizio, data_fine, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const C = [
      [`${P}-014`, 'Facciata condominio Le Querce', 'Condominio Le Querce', 'Via Roma 41, Montevarchi', 'via roma\nle querce', 'chiusa', 38500, 29000, `${P}-09-10`, `${P}-10-01`, `${A}-02-28`, 'Ponteggio a carico del condominio'],
      [`${A}-001`, 'Tinteggiatura interni villa Bianchi', 'Luca Bianchi', 'Via Dante Alighieri 8, San Giovanni Valdarno', 'via dante\nbianchi luca', 'attiva', 14200, 9800, `${A}-01-15`, `${A}-02-01`, null, ''],
      [`${A}-002`, 'Ristrutturazione bagno e cucina Rossi', 'Mario Rossi', 'Via Garibaldi 22, Terranuova Bracciolini', 'via garibaldi\nrossi mario', 'attiva', 27600, 21000, `${A}-02-20`, `${A}-03-10`, null, 'Bonus casa 50%'],
      [`${A}-003`, 'Rasatura e pittura uffici Valdarno Tech', 'Valdarno Tech Srl', 'Viale Diaz 3, Figline', 'viale diaz\nvaldarno tech', 'attiva', 18900, null, `${A}-05-02`, `${A}-06-03`, null, ''],
      [`${A}-004`, 'Cappotto termico casa Neri', 'Giulia Neri', 'Via dei Mille 5, Cavriglia', 'via dei mille\nneri giulia', 'attiva', 46300, 37000, `${A}-07-01`, `${A}-09-01`, null, 'Ecobonus, sconto in fattura'],
      [`${A}-005`, 'Muretto di recinzione Verdi', 'Paolo Verdi', 'Via Petrarca 17, Montevarchi', 'via petrarca\nverdi paolo', 'chiusa', 6400, 4600, `${A}-03-01`, `${A}-04-01`, `${A}-05-15`, ''],
      [`${A}-006`, 'Tinteggiatura vano scale cond. Arno', 'Condominio Arno', 'Lungarno Matteotti 9, Montevarchi', 'lungarno matteotti\ncondominio arno', 'preventivo', 7800, null, null, null, null, 'In attesa di assemblea'],
    ];
    for (const c of C) ins.run(...c);
    const idDi = (codice) => db.prepare('SELECT id FROM commesse WHERE codice = ?').get(codice).id;
    const K = Object.fromEntries(C.map((c) => [c[0], idDi(c[0])]));

    db.prepare("INSERT INTO varianti (commessa_id, data, descrizione, importo) VALUES (?, ?, 'Rifacimento intonaco parete nord', 2300), (?, ?, 'Spostamento sanitari', 1850)")
      .run(K[`${A}-001`], `${A}-04-10`, K[`${A}-002`], `${A}-05-20`);
    const sp = db.prepare('INSERT INTO spese (commessa_id, data, descrizione, importo) VALUES (?, ?, ?, ?)');
    sp.run(K[`${A}-002`], `${A}-04-18`, 'Conferimento macerie in discarica', 380);
    sp.run(K[`${A}-004`], `${A}-09-03`, 'Noleggio ponteggio (carta di credito)', 2150);
    sp.run(K[`${A}-003`], `${A}-06-10`, 'Pulizia finale uffici', 260);

    // Dipendenti e ore
    const dip = db.prepare('INSERT INTO dipendenti (nome, mansione, costo_orario) VALUES (?, ?, ?)');
    const D = [['Marco Bindi', 'Capo squadra imbianchino', 31.5], ['Andrea Fabbri', 'Imbianchino', 27], ['Ion Popescu', 'Muratore', 28.5], ['Luca Sereni', 'Apprendista', 19]]
      .map((d) => Number(dip.run(...d).lastInsertRowid));
    const ore = db.prepare('INSERT OR IGNORE INTO ore (dipendente_id, commessa_id, data, ore) VALUES (?, ?, ?, ?)');
    const periodi = [
      [`${P}-014`, `${P}-10-01`, `${A}-02-27`, [0, 1, 3], 0.17], [`${A}-001`, `${A}-02-02`, `${A}-11-27`, [1, 3], 0.07], [`${A}-002`, `${A}-03-10`, `${A}-12-12`, [2, 0], 0.13],
      [`${A}-003`, `${A}-06-03`, `${A}-10-31`, [0, 3], 0.15], [`${A}-004`, `${A}-09-01`, `${A}-12-12`, [2, 1, 3], 0.33], [`${A}-005`, `${A}-04-01`, `${A}-05-15`, [2], 0.35],
    ];
    const oggi = new Date().toISOString().slice(0, 10);
    for (const [cod, da, a, squadra, prob] of periodi) {
      for (let d = new Date(`${da}T00:00:00Z`); d <= new Date(`${a}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
        const g = d.getUTCDay();
        const iso = d.toISOString().slice(0, 10);
        if (g === 0 || g === 6 || iso > oggi) continue;
        for (const i of squadra) if (rnd() < prob) ore.run(D[i], K[cod], iso, rnd() < 0.8 ? 8 : 4);
      }
    }
    db.prepare("INSERT INTO conguagli (dipendente_id, mese, costo_reale) VALUES (?, ?, 1890), (?, ?, 1640)").run(D[0], `${A}-07`, D[0], `${A}-08`);

    // Fornitori segnati come subappaltatori prima dell'import
    db.prepare("INSERT INTO fornitori (piva, denominazione, tipo, durc_scadenza, telefono) VALUES ('03322110987', 'Cartongessi Toscana Srl', 'subappaltatore', ?, '055 1234567'), ('04455667788', 'Elettrica Sereni & C. snc', 'subappaltatore', ?, '055 7654321')")
      .run(`${A + 1}-03-31`, new Date(Date.now() + 18 * 864e5).toISOString().slice(0, 10));

    // Costi generali
    const gen = db.prepare('INSERT INTO costi_generali (descrizione, categoria, importo, data_da, data_a, metodo) VALUES (?, ?, ?, ?, ?, ?)');
    gen.run(`Parcella commercialista ${A}`, 'Commercialista e consulenti', 4800, `${A}-01-01`, `${A}-12-31`, 'ricavi');
    gen.run(`Consulente del lavoro ${A}`, 'Commercialista e consulenti', 2160, `${A}-01-01`, `${A}-12-31`, 'ore');
    gen.run(`Assicurazione RC ditta ${A}`, 'Assicurazioni', 2650, `${A}-01-01`, `${A}-12-31`, 'parti_uguali');
    gen.run(`Leasing furgone Ducato ${A}`, 'Automezzi e carburante', 5400, `${A}-01-01`, `${A}-12-31`, 'ore');
    gen.run('Corso sicurezza ponteggi', 'Sicurezza e formazione', 900, `${A}-03-01`, `${A}-03-31`, 'costi_diretti');
    gen.run(`Commercialista ${P}`, 'Commercialista e consulenti', 4500, `${P}-01-01`, `${P}-12-31`, 'ricavi');

    // Crediti edilizi
    const cr = db.prepare('INSERT INTO crediti (tipo, descrizione, commessa_id, cliente, anno_prima_rata, importo, num_rate) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const cr1 = Number(cr.run('Superbonus 110%/90%/70%', 'Sconto in fattura facciata 2023', null, 'Condominio Il Poggio', A - 2, 24000, 4).lastInsertRowid);
    const cr2 = Number(cr.run('Bonus casa 50% (ristrutturazioni)', 'Sconto in fattura bagno Rossi', K[`${A}-002`], 'Mario Rossi', A, 9000, 10).lastInsertRowid);
    const uso = db.prepare('INSERT INTO utilizzi_f24 (credito_id, data, importo, codice_tributo, note) VALUES (?, ?, ?, ?, ?)');
    uso.run(cr1, `${A - 2}-06-16`, 6000, '7701', 'F24 giugno');
    uso.run(cr1, `${P}-06-16`, 3500, '7701', 'F24 giugno');
    uso.run(cr1, `${P}-11-16`, 2500, '7701', 'F24 novembre');
    uso.run(cr1, `${A}-06-16`, 4000, '7701', 'F24 giugno');
    uso.run(cr2, `${A}-09-16`, 300, '7704', '');
  });

  // Fatture: generate come XML Aruba e importate con le regole vere
  const F = {
    colorificio: { piva: '09876543210', denominazione: 'Colorificio Valdarno Spa' },
    edile: { piva: '01122334455', denominazione: 'Edilmarket Arezzo Srl' },
    cartongessi: { piva: '03322110987', denominazione: 'Cartongessi Toscana Srl' },
    elettrica: { piva: '04455667788', denominazione: 'Elettrica Sereni & C. snc' },
    gasolio: { piva: '05566778899', denominazione: 'Carburanti Valdarno Srl' },
  };
  const file = [];
  let n = 1;
  const ric = (forn, data, righe, extra = {}) => file.push({ nome: `IT${forn.piva}_${String(n).padStart(5, '0')}.xml`,
    xml: generaXml({ cedente: forn, cessionario: ditta, numero: `${forn.piva.slice(-3)}/${n++}`, data, righe, ...extra }) });
  const em = (cliente, data, righe, causale) => file.push({ nome: `IT${ditta.piva}_E${n}.xml`,
    xml: generaXml({ cedente: ditta, cessionario: cliente, numero: `${n++}/FE`, data, righe, causale }) });

  ric(F.colorificio, `${P}-11-30`, [{ descrizione: 'DDT 812 del 14/11 cantiere Via Roma 41', importo: 0 }, { descrizione: 'Pittura silossanica bianca 14 lt', quantita: 18, prezzo: 89, importo: 1602 }, { descrizione: 'Fissativo acrilico 10 lt', quantita: 8, prezzo: 41.5, importo: 332 }]);
  ric(F.colorificio, `${A}-01-31`, [{ descrizione: 'DDT 33 cantiere Via Roma', importo: 0 }, { descrizione: 'Pittura silossanica colore 14 lt', quantita: 12, prezzo: 96, importo: 1152 }, { descrizione: 'Rete in fibra di vetro', quantita: 4, prezzo: 38, importo: 152 }]);
  ric(F.colorificio, `${A}-02-28`, [
    { descrizione: 'DDT 120 del 05/02 - Via Dante', importo: 0 }, { descrizione: 'Idropittura traspirante bianca 14 lt', quantita: 10, prezzo: 52, importo: 520 }, { descrizione: 'Nastro carta 50mm', quantita: 24, prezzo: 3.2, importo: 76.8 },
    { descrizione: 'DDT 131 del 19/02 - Via Roma 41', importo: 0 }, { descrizione: 'Pittura silossanica bianca 14 lt', quantita: 4, prezzo: 89, importo: 356 },
    { descrizione: 'Rulli e pennelli assortiti', importo: 148 }]);
  ric(F.edile, `${A}-03-31`, [{ descrizione: 'Bolla 2201 cantiere via Garibaldi', importo: 0 }, { descrizione: 'Cemento 325 sacchi 25 kg', quantita: 40, prezzo: 6.9, importo: 276 }, { descrizione: 'Sabbia lavata big bag', quantita: 3, prezzo: 68, importo: 204 },
    { descrizione: 'Mattoni forati 8x25x25', quantita: 300, prezzo: 0.62, importo: 186 }]);
  ric(F.edile, `${A}-04-30`, [{ descrizione: 'Bolla 2290 via Petrarca', importo: 0 }, { descrizione: 'Blocchi cemento 20x20x50', quantita: 220, prezzo: 1.45, importo: 319 }, { descrizione: 'Ferro tondino 8 mm', quantita: 60, prezzo: 4.1, importo: 246 },
    { descrizione: 'Bolla 2297 via Garibaldi', importo: 0 }, { descrizione: 'Piastrelle gres 60x60', quantita: 32, prezzo: 24, importo: 768 }, { descrizione: 'Colla per piastrelle C2TE', quantita: 20, prezzo: 13.5, importo: 270 }]);
  ric(F.colorificio, `${A}-06-30`, [{ descrizione: 'DDT 455 Valdarno Tech viale Diaz', importo: 0 }, { descrizione: 'Rasante in polvere 25 kg', quantita: 30, prezzo: 16.4, importo: 492 }, { descrizione: 'Idropittura lavabile 14 lt', quantita: 14, prezzo: 61, importo: 854 }]);
  ric(F.cartongessi, `${A}-05-31`, [{ descrizione: 'Controsoffitto in cartongesso bagno e cucina - cantiere Rossi Mario via Garibaldi', importo: 3400, aliquota: 0 }]);
  ric(F.elettrica, `${A}-06-15`, [{ descrizione: 'Rifacimento impianto elettrico cucina - SAL 1 via Garibaldi', importo: 2800, aliquota: 0 }]);
  ric(F.cartongessi, `${A}-07-31`, [{ descrizione: 'Pareti divisorie uffici Valdarno Tech', importo: 4100, aliquota: 0 }]);
  ric(F.edile, `${A}-09-30`, [{ descrizione: 'DDT 3110 via dei Mille Cavriglia', importo: 0 }, { descrizione: 'Pannelli EPS grafite 10 cm', quantita: 260, prezzo: 14.8, importo: 3848 }, { descrizione: 'Collante rasante per cappotto', quantita: 90, prezzo: 11.2, importo: 1008 },
    { descrizione: 'Tasselli a percussione', quantita: 1500, prezzo: 0.21, importo: 315 }]);
  ric(F.colorificio, `${A}-10-31`, [{ descrizione: 'DDT 702 via dei Mille', importo: 0 }, { descrizione: 'Intonachino silossanico 1,2 mm', quantita: 40, prezzo: 47, importo: 1880 },
    { descrizione: 'DDT 715 via Dante', importo: 0 }, { descrizione: 'Smalto all\'acqua ringhiere', quantita: 6, prezzo: 34, importo: 204 },
    { descrizione: 'DDT 729', importo: 0 }, { descrizione: 'Teli di protezione', quantita: 10, prezzo: 9.5, importo: 95 }]);
  ric(F.edile, `${A}-11-30`, [{ descrizione: 'Bolla 3390 via Garibaldi', importo: 0 }, { descrizione: 'Sanitari sospesi serie Easy', quantita: 2, prezzo: 245, importo: 490 }, { descrizione: 'Guaina liquida impermeabilizzante', quantita: 4, prezzo: 52, importo: 208 }]);
  for (const m of ['01', '03', '05', '07', '09', '11']) ric(F.gasolio, `${A}-${m}-28`, [{ descrizione: 'Gasolio autotrazione furgone', quantita: 380, prezzo: 1.42, importo: 539.6 }]);
  ric(F.colorificio, `${A}-03-15`, [{ descrizione: 'Reso pittura cantiere via Roma', importo: 178 }], { tipo: 'TD04' });

  const cliente = (nome, piva) => ({ piva, denominazione: nome });
  em(cliente('Condominio Le Querce', '90011223344'), `${P}-12-20`, [{ descrizione: 'SAL 1 rifacimento facciata via Roma 41', importo: 20000, aliquota: 10 }], '');
  em(cliente('Condominio Le Querce', '90011223344'), `${A}-03-05`, [{ descrizione: 'Saldo lavori facciata', importo: 18500, aliquota: 10 }], 'Saldo lavori condominio Le Querce');
  em(cliente('Luca Bianchi', 'BNCLCU70A01D612X'), `${A}-04-30`, [{ descrizione: 'Acconto tinteggiatura interni via Dante 8', importo: 7000, aliquota: 10 }], '');
  em(cliente('Paolo Verdi', 'VRDPLA65B02F656Y'), `${A}-05-20`, [{ descrizione: 'Realizzazione muretto di recinzione via Petrarca', importo: 6400, aliquota: 22 }], '');
  em(cliente('Mario Rossi', 'RSSMRA60C03L123Z'), `${A}-06-30`, [{ descrizione: 'SAL 1 ristrutturazione bagno e cucina', importo: 12000, aliquota: 10 }], 'Lavori via Garibaldi 22');
  em(cliente('Valdarno Tech Srl', '06677889900'), `${A}-10-31`, [{ descrizione: 'Rasatura e tinteggiatura uffici viale Diaz', importo: 18900, aliquota: 22 }], '');
  em(cliente('Giulia Neri', 'NREGLI80D44A390W'), `${A}-11-15`, [{ descrizione: 'SAL 1 cappotto termico via dei Mille', importo: 22000, aliquota: 10 }], '');
  em(cliente('Mario Rossi', 'RSSMRA60C03L123Z'), `${A}-11-30`, [{ descrizione: 'SAL 2 ristrutturazione', importo: 9000, aliquota: 10 }], '');
  em(cliente('Luca Bianchi', 'BNCLCU70A01D612X'), `${A}-12-05`, [{ descrizione: 'SAL 2 tinteggiatura villa via Dante', importo: 6500, aliquota: 10 }], '');

  importaFile(db, file);

  // Subappalti: contratti e pagamenti
  const sub = (piva) => db.prepare('SELECT id FROM fornitori WHERE piva = ?').get(piva).id;
  const K2 = (c) => db.prepare('SELECT id FROM commesse WHERE codice = ?').get(c).id;
  db.prepare('INSERT INTO contratti_sub (fornitore_id, commessa_id, descrizione, importo, data) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)').run(
    sub('03322110987'), K2(`${A}-002`), 'Controsoffitti bagno e cucina', 3400, `${A}-04-02`,
    sub('04455667788'), K2(`${A}-002`), 'Impianto elettrico cucina', 4600, `${A}-04-02`,
    sub('03322110987'), K2(`${A}-003`), 'Pareti divisorie uffici', 4500, `${A}-06-01`);
  db.prepare('INSERT INTO pagamenti_sub (fornitore_id, commessa_id, data, importo, note) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)').run(
    sub('03322110987'), K2(`${A}-002`), `${A}-07-10`, 3400, 'Bonifico', sub('04455667788'), K2(`${A}-002`), `${A}-07-31`, 1500, 'Acconto');
}

module.exports = { caricaEsempio, cancellaTutto };
