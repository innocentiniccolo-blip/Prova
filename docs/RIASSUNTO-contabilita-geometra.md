# Riassunto del progetto: contabilità per geometra (per un nuovo ambiente)

Documento da leggere per primo in una nuova sessione. Riassume decisioni, stato del codice e cose ancora da fare.

## 1. Chi lo usa e perché

- Utente: Geom. Niccolò Innocenti, libero professionista, Valdarno aretino, edilizia.
- Regime fiscale: **ordinario**, IRPEF con criterio di **cassa**. Non è forfettario.
- Previdenza: **Cassa Geometri (CIPAG)**, non Inarcassa. Chi scrive il codice non deve riusare i parametri Inarcassa.
- Obiettivo: un programma **desktop Windows** (`.exe`, senza server, senza VPS) che:
  1. legge automaticamente le fatture elettroniche (XML FatturaPA) di entrata esportate da Aruba Fatture;
  2. legge le spese da una cartella Google Drive sincronizzata sul PC, classificate per capitolo;
  3. calcola il **reddito reale**, l'**IRPEF da versare**, il **contributo soggettivo** della Cassa, la **pensione stimata** (montante);
  4. produce una **stampa per il commercialista** con le spese raggruppate per tipologia e i dati del documento evidenziati.

## 2. Decisioni prese (non rimetterle in discussione senza motivo)

### Accesso ai dati
- **Nessuna API di Google.** Si usa Google Drive per desktop: la cartella è sincronizzata sul PC e il programma legge file locali. Il programma **non scrive mai** su Drive.
- Cartella radice: `Il mio Drive / Spese {anno}` (es. `Spese 2026`). Il cambio anno è **manuale**, nel file `config/config.json` (campo `anno`).
- Sottocartelle: `Entrate/` (XML), `Spese/<Categoria>/` (PDF e XML di spesa), `Detrazioni/`, `Cassa geometri/`, `Fondi pensione/`.
- Una cartella non riconosciuta va in una lista "da classificare", non viene ignorata.
- Se un file è un segnaposto di Drive (non scaricato), va segnalato.

### Entrate
- Sorgente: XML FatturaPA (Aruba Fatture). Parser unico, con e senza namespace `FPR12`/`FPA12`.
- Note di credito `TD04` con importi negativi: vanno sottratte.
- Il contributo integrativo in fattura (`DatiCassaPrevidenziale`) è **partita di giro**: non incide sul reddito.
- Il criterio è di **cassa**: i compensi contano quando sono incassati/fatturati nell'anno.

### Spese: fonti e trattamento
- **Fatture XML di spesa** caricate dall'utente: lette in automatico.
- **Tre tipi di ricevuta PDF**, ciascuno con un **modello di lettura dedicato** (testo del PDF, non OCR). Vanno mostrate a video e confermate prima di salvarle:
  1. ricevuta di pagamento catastale (Agenzia delle Entrate, con numero di pratica, tributo 886T, es. quietanza 37290 da 140 €);
  2. quietanza per visura/estratto di mappa (Agenzia delle Entrate, tributi 886T e 456T bollo, es. quietanza 2099856 da 58 €);
  3. ricevuta PagoPA Regione Toscana per iscrizione annuale APE (es. IUV 01753000004167506, 5 €).
- **Queste spese (catasto, APE) sono già comprese nelle fatture emesse ai clienti.** Quindi vanno registrate **solo come costo deducibile al 100%**, **senza** creare un altro compenso. Non c'è doppio conteggio, perché i compensi arrivano dagli XML di entrata.
- Il file "Pratica Antonella Schipani" (atto di aggiornamento di mappa, con dati di terzi) **non è una spesa**: va escluso dal programma.
- I dati del file "Telecom-Cetona" non corrispondono al nome: è una quietanza catastale.

### Categorie di spesa (modificabili dall'utente)
Ogni categoria ha nome, cartella, percentuale di deducibilità, eventuale tetto, stato (`verificata` / `da_verificare`). L'utente può **aggiungere, modificare, eliminare** categorie. Le categorie `da_verificare` **non** riducono il reddito finché non vengono verificate o incluse a mano.

| Categoria | Deducibilità | Stato |
|---|---|---|
| Auto (carburante, assicurazione, manutenzione) | 20% | da verificare (riferimento normativo incerto) |
| Telefonia | 80% | da verificare |
| Studio (cancelleria, software, sede) | 100% | inerenza |
| Catasto (visure, ricevute) | 100% | inerenza |
| APE (ricariche) | 100% | inerenza |
| Formazione | 100% | inerenza |
| Rappresentanza | 1% dei compensi (tetto) | da verificare |
| Buoni pasto | 75%, entro il 2% dei compensi | da verificare; regime forfettario = nessuna deduzione |
| Buoni regalo / buoni spesa | esclusi | nessuna fonte trovata |

- **Omaggi:** ogni omaggio conta fino a 50 € netti IVA. Il 50 € è una scelta prudenziale dell'utente: per i professionisti non c'è la franchigia delle imprese. Il totale va nel tetto dell'1%.
- **IVA detraibile:** non calcolata nella versione attuale (le spese sono inserite al netto di IVA). Da decidere.

### Ordine di calcolo (fisso)
1. Compensi (imponibili delle fatture di entrata, note di credito incluse).
2. Spese inerenti per categoria (quota deducibile = importo × %, con tetti) → **reddito professionale**.
3. Deduzioni dal reddito complessivo:
   - **contributo soggettivo Cassa Geometri**, deducibile **per cassa** (si deduce l'anno in cui è pagato);
   - **fondi pensione** versati, entro **5.300 €** (limite dal 2026, da confermare sul testo ufficiale).
4. → **reddito imponibile reale**.
5. IRPEF lorda (scaglioni 2026), meno detrazione lavoro autonomo (stima), meno detrazioni per oneri → **IRPEF netta**.
6. Addizionali regionale e comunale (aliquote da inserire, oggi 0: non verificate).
7. Acconti IRPEF 2026 = imposta 2025 (40% giugno, 60% novembre, da confermare) → **saldo a fine anno**.

### Cassa Geometri (CIPAG) 2026
- Soggettivo: **20%** del reddito professionale, **minimo 4.240 €** (una fonte dice 4.205 €: da verificare). Oltre **183.550 €** si applica il 3,5% sulla quota eccedente. Dal 2027 un regolamento prevede il 22%.
- Integrativo: **5%** dei compensi IVA esclusa, **minimo 1.955 €**. Partita di giro.
- Il soggettivo 2026 si calcola sul **reddito 2025** (e l'utente può inserire l'importo effettivamente versato).

### Detrazioni IRPEF (da inserire e calcolare alla fine)
- Spese sanitarie: 19% oltre la franchigia di 129,11 €.
- Interessi mutuo prima casa: 19% fino a 4.000 €.
- Istruzione: 19% fino a 800 €.
- Assicurazioni vita/infortuni: 19% fino a 530 €.
- Ristrutturazioni: 50% in 10 anni, tetto 96.000 € (da verificare).
- Altre: percentuale libera.
- Fonti: siti commerciali. Da confermare con il modello 730 dell'anno.
- **Detrazione lavoro autonomo:** stima con struttura da lavoro dipendente (1.265 € fino a 5.500 €; decrescente fino a 50.000 €). **Non verificata** con il testo ufficiale.

### Pensione (montante contributivo) — rinviata
- Metodo contributivo: montante = contributi rivalutati; pensione annua = montante × coefficiente di trasformazione.
- Valori usati nel calcolatore (solo stime): coefficiente **5,608%** a 67 anni (periodo 2025-2026); rivalutazione **1,5%** (ipotesi). Dal 2027 un decreto abbassa il coefficiente.
- La Cassa Geometri può avere regole proprie: non confermato.
- **Decisione dell'utente:** lasciare il calcolo del montante per ora. Da riproporre (promemoria impostato per il giorno dopo).

### Stampa per il commercialista
- Riepilogo spese dell'anno, **raggruppato per tipologia**, con totale per gruppo e totale generale.
- Per ogni spesa: data, numero documento, fornitore (P.IVA), descrizione, importo, IVA, % deducibile, quota deducibile, nome file allegato.
- **Dati del documento evidenziati** (numero, data, fornitore, P.IVA).
- Formato: PDF per la consegna, CSV per importazione nel gestionale del commercialista.
- Esempio già prodotto con dati fittizi (vedi allegato in chat, o rigenerarlo dal template HTML con Playwright).

### Interfaccia desktop (Tkinter)
- Stile: carta da lucido, inchiostro blu-grigio, matita rossa solo per segnalazioni.
- Font: Bahnschrift (Windows) con ripiego su Segoe UI.
- Cinque passaggi numerati: Configura → Importa entrate → Importa spese → Calcola → Esporta CSV.
- Riepilogo in basso come "cartiglio" (compensi, spese, deduzioni, reddito netto).

## 3. Stato del codice

Repository: `innocentiniccolo-blip/Prova`, branch di lavoro **`ccr-a973074b-fuuiqa`**. Non creare PR senza richiesta esplicita.

Già implementato e testato (19 test passano con `pytest`):
- `contabilita/config.py` — configurazione (anno, cartelle, categorie).
- `contabilita/fattura_xml.py` — parser FatturaPA.
- `contabilita/scanner.py` — scanner delle cartelle Drive (segnaposto, non classificati, file nascosti ignorati).
- `contabilita/database.py` — SQLite con importazione idempotente.
- `contabilita/calcolo.py` — motore di calcolo (versione precedente: deduzione contributi forfettaria, IRPEF **non** ancora integrata).
- `contabilita/report.py` — riepilogo testuale e CSV.
- `contabilita/archivio.py` — copia degli allegati per anno e categoria, senza duplicati.
- `contabilita/gui.py`, `contabilita/__main__.py` — interfaccia Tkinter (**non avviata**: tkinter non disponibile nell'ambiente di sviluppo).
- `packaging/contabilita.spec`, `requirements.txt` — build PyInstaller (**non eseguita**: serve Windows).
- `config/config.json`, `config/categorie.json` — configurazione iniziale (fondi 5.300 €; categorie ancora in parte da verificare).

**Da fare (non ancora scritto):**
- Aggiornare `calcolo.py`: Cassa Geometri (non Inarcassa), soggettivo per cassa, IRPEF, detrazioni, acconti, saldo.
- Modelli di lettura per le tre ricevute PDF (con conferma a video).
- Gestione categorie da interfaccia (aggiungi / modifica / elimina, con %, tetto e stato).
- Trattamento "costo già in fattura" per catasto e APE (solo costo, nessun compenso).
- Stampa per il commercialista (PDF + CSV) con dati del documento evidenziati.
- Registro dei versamenti alla Cassa (data e importo, per la deduzione per cassa).
- Correzioni: nella bozza di progetto e nei testi dell'interfaccia compaiono ancora riferimenti a **Inarcassa** (vanno sostituiti con Cassa Geometri).
- Il documento di progetto `docs/superpowers/specs/2026-12-08-contabilita-geometra-design.md` **non è ancora aggiornato** con le decisioni più recenti. Va aggiornato e approvato dall'utente prima di scrivere il codice nuovo.

## 4. Pagine e artefatti già pubblicati (solo per consultazione)

- **Calcolatore del reddito** (https://claude.ai/artifact/P3g5o27YmHNWYcwJiTAVsp): simulazione interattiva con spese, Cassa, detrazioni, acconti e saldo, pensione stimata, confronto attuale/ipotetico. Non ancora provato nel browser.
- **Dashboard contabilità** (https://claude.ai/artifact/XSTfGQC1a5EoWSuksoE8vk): riepilogo anno in corso e totale di tutti gli anni, con dati di esempio.
- Esiste anche un artefatto vuoto creato dal tipo "Dashboard" (https://claude.ai/artifact/CdBzmYUzqRmMbtgpwQ7krc): da eliminare solo su richiesta esplicita dell'utente.

## 5. Verifiche ancora aperte (da fare con fonti ufficiali o con il commercialista)

1. Riferimento normativo e tetto delle rappresentanze (1% compensi); eventuale 50 € per omaggio.
2. Buoni pasto: 75% entro il 2% dei compensi, regime ordinario.
3. Auto: aliquota 20% e riferimento normativo; ammortamento con tetto 18.075,99 €.
4. Detrazione lavoro autonomo: formula reale.
5. Coefficiente di trasformazione e rivalutazione del montante, per la Cassa Geometri.
6. Minimo soggettivo CIPAG 2026 (4.240 € o 4.205 €).
7. Addizionali regionale Toscana e comunale del Comune dell'utente.
8. Acconti IRPEF: percentuali e scadenze.
9. Limite fondi pensione 5.300 € (testo ufficiale).
10. Quota di IVA detraibile sulle spese: come separarla.

## 6. Regole di lavoro

- Lingua delle risposte e dei documenti per l'utente: **italiano**.
- Commit e push solo su `ccr-a973074b-fuuiqa`. Nessuna PR senza richiesta.
- Nei messaggi di commit: includere le righe di attribuzione richieste dall'ambiente; non citare il modello.
- Nessun dato personale di terzi (codici fiscali, nomi di clienti) nei file del repository.
- Ogni decisione presa al posto dell'utente va registrata come "Ruling" con costo se sbagliata.
- Il programma deve restare **eseguibile desktop**, nessun server o VPS.
