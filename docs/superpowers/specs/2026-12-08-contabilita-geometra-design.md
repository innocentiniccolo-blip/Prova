# Programma di contabilità per geometra libero professionista (bozza di progetto v2)

Stato: **in attesa di approvazione dell'utente**. Questa versione sostituisce la v1 (che parlava di Inarcassa e non includeva IRPEF, Cassa Geometri né stampa per il commercialista). Nessun codice nuovo va scritto prima dell'approvazione.

## Intento

Un programma desktop per Windows, eseguibile senza server, che:

1. legge automaticamente le fatture elettroniche di entrata (XML FatturaPA esportati da Aruba Fatture);
2. legge le spese dalla cartella Google Drive sincronizzata sul PC, classificate per cartella;
3. calcola il reddito reale, l'IRPEF da versare, il contributo soggettivo alla Cassa Geometri e la pensione stimata;
4. produce una stampa per il commercialista con le spese raggruppate per tipologia.

## Contesto del professionista

- Geometra libero professionista, Valdarno aretino, ambito edilizio.
- Regime fiscale **ordinario**, IRPEF con criterio di **cassa**. Non è forfettario.
- Previdenza: **Cassa Geometri (CIPAG)**. Non si riusano parametri Inarcassa.

## Obiettivi

- Leggere gli XML di entrata dalla cartella Drive sincronizzata.
- Leggere le spese da categorie modificabili dall'utente, con percentuale di deducibilità, eventuale tetto e stato di verifica.
- Leggere tre tipi di ricevuta PDF con un modello dedicato per ciascuno, mostrarne il risultato a video e chiederne conferma prima di salvare.
- Calcolare il reddito nell'ordine fisso (vedi sotto), poi IRPEF, acconti e saldo.
- Calcolare il contributo soggettivo Cassa Geometri per cassa e registrare i versamenti effettuati.
- Archiviare localmente gli allegati per anno e categoria.
- Produrre una stampa per il commercialista (PDF e CSV).
- Cambiare anno con una sola modifica di configurazione.

## Non obiettivi

- Nessuna scrittura su Google Drive: il programma legge soltanto.
- Nessuna API di Google: si usa Google Drive per desktop.
- Nessuna compilazione o invio telematico della dichiarazione.
- Nessuna sostituzione del commercialista.
- Nessun calcolo del montante pensionistico in questa versione (rinviato, vedi sotto).
- Nessun server, nessuna VPS.

## Struttura della cartella Drive

Radice: `Il mio Drive / Spese {anno}` (es. `Spese 2026`). L'anno è nel file `config/config.json`, campo `anno`, da cambiare a mano.

```
Spese 2026/
├── Entrate/                 ← XML FatturaPA da Aruba Fatture
├── Spese/
│   ├── Auto/
│   │   ├── Carburante/
│   │   ├── Assicurazione/
│   │   └── Manutenzione/
│   ├── Telefonia/
│   ├── Studio/              ← cancelleria, software, sede
│   ├── Catasto/             ← visure, estratti di mappa, pagamenti catastali
│   ├── APE/                 ← iscrizione annuale APE
│   ├── Formazione/
│   ├── Rappresentanza/
│   └── Buoni/               ← buoni regalo / buoni spesa (da verificare)
├── Detrazioni/
├── Cassa geometri/          ← ricevute di versamento alla Cassa
└── Fondi pensione/          ← ricevute di versamento
```

Regole:

- Ogni cartella di spesa corrisponde a una categoria in `config/categorie.json`.
- Una cartella non riconosciuta non viene ignorata: finisce nella lista "da classificare".
- Un file segnaposto di Drive (non scaricato) viene segnalato, non letto.
- Se la cartella `Spese {anno}` manca, il programma mostra un errore chiaro senza crash.
- Non esistono nomi o percentuali fissi nel codice: tutto è in `config/`.

## Entrate

- Sorgente: XML FatturaPA. Il parser funziona con namespace `FPR12` e `FPA12`.
- Note di credito `TD04`: importi negativi, sottratti dai compensi.
- Contributo integrativo in fattura (`DatiCassaPrevidenziale`): **partita di giro**, non incide sul reddito.
- Criterio di cassa: i compensi contano nell'anno in cui sono incassati o fatturati, secondo la regola applicata nel calcolo.

## Spese: fonti e trattamento

### Fatture XML di spesa
Caricate dall'utente nelle cartelle di categoria. Lette in automatico.

### Tre tipi di ricevuta PDF
Ciascuno con un **modello di lettura dedicato** sul testo del PDF (non OCR). Il risultato viene mostrato a video e confermato dall'utente prima del salvataggio.

1. **Ricevuta di pagamento catastale** (Agenzia delle Entrate, numero di pratica, tributo 886T). Esempio: quietanza da 140 €.
2. **Quietanza per visura o estratto di mappa** (Agenzia delle Entrate, tributi 886T e 456T bollo). Esempio: quietanza da 58 €.
3. **Ricevuta PagoPA Regione Toscana** per iscrizione annuale APE (IUV, importo). Esempio: 5 €.

### Costi già compresi nelle fatture ai clienti
Catasto e APE sono già inclusi nelle fatture emesse ai clienti. Quindi:

- vanno registrati **solo come costo deducibile al 100%**;
- **non** generano un altro compenso;
- non c'è doppio conteggio, perché i compensi arrivano dagli XML di entrata.

### Esclusioni
- Un atto di aggiornamento di mappa con dati di terzi **non è una spesa**: va escluso.
- Un file il cui nome non corrisponde al contenuto va classificato dal contenuto, non dal nome.

## Categorie di spesa

Ogni categoria ha: nome, cartella, percentuale di deducibilità, eventuale tetto, percentuale di IVA detraibile, stato (`verificata` o `da_verificare`), fonte e data di verifica.

L'utente può **aggiungere, modificare ed eliminare** categorie dall'interfaccia. Le categorie `da_verificare` **non** riducono il reddito finché non vengono verificate o incluse a mano.

| Categoria | Deducibilità | Stato |
|---|---|---|
| Auto (carburante, assicurazione, manutenzione) | 20% | da verificare (riferimento normativo incerto) |
| Telefonia | 80% | da verificare |
| Studio (cancelleria, software, sede) | 100% | inerenza |
| Catasto (visure, ricevute) | 100% | inerenza |
| APE (ricariche) | 100% | inerenza |
| Formazione | 100% | inerenza |
| Rappresentanza | 1% dei compensi (tetto) | da verificare |
| Buoni pasto | 75%, entro il 2% dei compensi | da verificare; esclusi in regime forfettario |
| Buoni regalo / buoni spesa | esclusi | nessuna fonte trovata |

- **Omaggi:** ogni omaggio è conteggiato fino a 50 € netti IVA. Il limite di 50 € è una scelta prudenziale dell'utente: per i professionisti non c'è la franchigia delle imprese. Il totale va nel tetto dell'1%.
- **IVA detraibile:** non è calcolata in questa versione (le spese sono inserite al netto di IVA). Da decidere (vedi verifiche).

## Ordine di calcolo (fisso)

1. **Compensi:** imponibili delle fatture di entrata, note di credito incluse.
2. **Spese inerenti** per categoria: quota deducibile = importo × percentuale, con tetti. Il risultato è il **reddito professionale**.
3. **Deduzioni dal reddito complessivo:**
   - contributo soggettivo Cassa Geometri, deducibile **per cassa** (si deduce nell'anno in cui è pagato, dal registro dei versamenti);
   - fondi pensione versati, entro il limite di **5.300 €** (da confermare sul testo ufficiale).
4. **Reddito imponibile reale.**
5. **IRPEF lorda** (scaglioni del 2026), meno detrazione lavoro autonomo (stima), meno detrazioni per oneri = **IRPEF netta**.
6. **Addizionali** regionale e comunale: aliquote da inserire, oggi 0 perché non verificate.
7. **Acconti IRPEF 2026** = imposta 2025 (40% a giugno, 60% a novembre, da confermare) → **saldo** a fine anno.

## Cassa Geometri (CIPAG) 2026

- **Soggettivo:** 20% del reddito professionale, **minimo 4.240 €** (una fonte riporta 4.205 €: da verificare). Oltre 183.550 € si applica il 3,5% sulla quota eccedente. Dal 2027 un regolamento prevede il 22%.
- **Integrativo:** 5% dei compensi IVA esclusa, **minimo 1.955 €**. Partita di giro.
- Il soggettivo 2026 si calcola sul **reddito 2025**. L'utente può inserire l'importo effettivamente versato.
- **Registro dei versamenti alla Cassa:** data e importo di ogni versamento, per la deduzione per cassa.

## Detrazioni IRPEF

Da inserire e calcolare alla fine:

- spese sanitarie: 19% oltre la franchigia di 129,11 €;
- interessi mutuo prima casa: 19% fino a 4.000 €;
- istruzione: 19% fino a 800 €;
- assicurazioni vita e infortuni: 19% fino a 530 €;
- ristrutturazioni: 50% in 10 anni, tetto 96.000 € (da verificare);
- altre: percentuale libera.

Fonti: siti commerciali. Da confermare con il modello 730 dell'anno.

**Detrazione lavoro autonomo:** stima con struttura da lavoro dipendente (1.265 € fino a 5.500 €, poi decrescente fino a 50.000 €). **Non verificata** con il testo ufficiale.

## Pensione (montante contributivo): rinviata

Decisione dell'utente: il calcolo del montante non entra in questa versione. Da riproporre in seguito.

Riferimenti usati solo come stime quando sarà ripreso: coefficiente di trasformazione 5,608% a 67 anni (periodo 2025–2026), rivalutazione 1,5% (ipotesi). Dal 2027 un decreto abbassa il coefficiente. La Cassa Geometri può avere regole proprie: non confermato.

## Stampa per il commercialista

- Riepilogo spese dell'anno, **raggruppato per tipologia**, con totale per gruppo e totale generale.
- Per ogni spesa: data, numero documento, fornitore (P.IVA), descrizione, importo, IVA, % deducibile, quota deducibile, nome del file allegato.
- **Dati del documento evidenziati:** numero, data, fornitore, P.IVA.
- Formato: **PDF** per la consegna, **CSV** per l'importazione nel gestionale del commercialista.

## Interfaccia desktop (Tkinter)

- Stile: carta da lucido, inchiostro blu-grigio, matita rossa solo per le segnalazioni.
- Font: Bahnschrift (Windows), con ripiego su Segoe UI.
- Cinque passaggi numerati: Configura → Importa entrate → Importa spese → Calcola → Esporta.
- Riepilogo in basso come "cartiglio": compensi, spese, deduzioni, reddito netto.
- Gestione categorie: aggiungi, modifica, elimina, con percentuale, tetto e stato.

## Vincoli

- Eseguibile Windows: la build finale va fatta su Windows (o con una build automatica su GitHub Actions Windows). Codice e test si scrivono su Linux.
- Google Drive per desktop attivo, con la cartella impostata su "Disponi sempre offline".
- Importi sempre come `Decimal` con due decimali, mai `float`.

## Verifiche aperte

Da fare con fonti ufficiali o con il commercialista. Finché non sono verificate, le voci restano `da_verificare` e non riducono il reddito.

1. Riferimento normativo e tetto delle rappresentanze (1% dei compensi); eventuale limite di 50 € per omaggio.
2. Buoni pasto: 75% entro il 2% dei compensi, regime ordinario.
3. Auto: aliquota 20% e riferimento normativo; ammortamento con tetto 18.075,99 €.
4. Detrazione lavoro autonomo: formula reale.
5. Coefficiente di trasformazione e rivalutazione del montante (rinviato).
6. Minimo soggettivo CIPAG 2026: 4.240 € o 4.205 €.
7. Addizionali regionale Toscana e comunale del Comune di riferimento.
8. Acconti IRPEF: percentuali e scadenze.
9. Limite fondi pensione 5.300 € (testo ufficiale).
10. Quota di IVA detraibile sulle spese: come separarla.

## Lasciato al costruttore

- Schema del database SQLite.
- Formato del file di stampa (PDF) e CSV.

## Ordine di lavoro proposto (dopo approvazione)

1. Aggiornare `calcolo.py`: Cassa Geometri, soggettivo per cassa, IRPEF, detrazioni, acconti, saldo.
2. Registro dei versamenti alla Cassa.
3. Trattamento "costo già in fattura" per catasto e APE.
4. Modelli di lettura per le tre ricevute PDF, con conferma a video.
5. Gestione categorie da interfaccia.
6. Stampa per il commercialista (PDF e CSV).
7. Correggere i riferimenti a Inarcassa rimasti nei testi e nell'interfaccia.

Il piano di implementazione verrà riscritto su questa versione dello spec, dopo l'approvazione.
