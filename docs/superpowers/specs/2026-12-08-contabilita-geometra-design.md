# Programma di contabilità per geometra libero professionista (bozza di progetto)

Stato: **in attesa di approvazione**. Nessun codice è ancora stato scritto.

## Intento

Un programma desktop per Windows, eseguibile senza server, che legge automaticamente dalla cartella Google Drive le fatture elettroniche di entrata (XML FatturaPA esportati da Aruba Fatture) e le spese da classificare, e produce i totali per il quadro RE e per il commercialista.

## Obiettivi

- Leggere gli XML di entrata dalla cartella Drive sincronizzata sul PC.
- Classificare le spese per capitolo e sottocapitolo, con la percentuale di deducibilità di ciascuna categoria.
- Calcolare il reddito in ordine corretto (vedi sotto).
- Archiviare localmente i PDF allegati (ricevute catastali, ricariche APE, fatture di spesa).
- Cambiare anno facilmente: il 2027 si attiva con una sola modifica di configurazione.

## Non obiettivi

- Nessuna scrittura su Google Drive: il programma legge soltanto.
- Nessuna API di Google: si usa la sincronizzazione locale di Google Drive per desktop.
- Nessuna compilazione o invio telematico della dichiarazione.
- Nessuna sostituzione del commercialista.

## Struttura della cartella Drive

La cartella radice è `Il mio Drive / Spese {anno}`. Il nome dell'anno non è fisso nel codice: si cambia in un file di configurazione.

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
│   ├── Catasto/             ← visure e ricevute catastali
│   ├── APE/                 ← ricariche APE
│   ├── Formazione/
│   ├── Rappresentanza/
│   └── Buoni/               ← buoni regalo / spesa (da verificare)
├── Contributi/              ← ricevute Inarcassa, contributi versati
└── Fondi pensione/          ← ricevute versamenti
```

Regole:

- Il programma legge l'albero di cartelle. Ogni cartella di spesa corrisponde a una categoria definita nella configurazione.
- Cartelle non riconosciute non vengono ignorate: finiscono in una lista "da classificare" da mostrare all'utente.
- Il cambio di anno: si modifica `anno` nel file di configurazione (es. `2027`) e il programma cerca `Spese 2027`. Se la cartella non esiste, lo segnala senza crash.
- Nessuna struttura è hardcoded: nomi e percentuali sono in `config/`.

## Ordine di calcolo (richiesto)

1. **Compensi incassati** (XML di entrata, criterio di cassa).
2. **Spese inerenti** all'attività, per categoria, con la quota deducibile e la quota di IVA detraibile. Il risultato è il **reddito professionale** lordo.
3. **Deduzioni dal reddito complessivo**, applicate dopo il punto 2:
   - contributi previdenziali obbligatori versati alla cassa (Inarcassa): deducibili integralmente;
   - contributi a fondi pensione complementari: deducibili entro il limite di legge (5.164,57 € da verificare).
4. Il risultato dei punti 1-3 alimenta il quadro RE e il riepilogo per il commercialista.

## Percentuali (da verificare con fonte e data per ogni voce)

Vedi il messaggio precedente per le fonti. Ogni voce in `config/categorie.json` riporta fonte, data di verifica e stato ("da verificare" oppure "verificata").

## Approcci considerati

1. **Applicazione Python con interfaccia grafica, dati in SQLite locale, Drive per desktop (scelta).** Eseguibile Windows con PyInstaller. Nessun server.
2. Foglio di calcolo con script: più semplice, ma meno robusto per gli XML e per i PDF.
3. Google Drive API: escluso, non necessario con la sincronizzazione locale.

## Decisioni confermate

- **Fondi pensione:** il titolare li versa. Il programma prevede la categoria "Fondi pensione" con l'importo annuo versato, deducibile entro il limite di legge.
- **Contributo integrativo Inarcassa:** partita di giro. Viene registrato sia tra i compensi sia tra i costi con lo stesso importo, quindi non incide sul reddito. Va comunque incluso nei totali per la fatturazione.

## Da decidere

- Anno: cambio manuale nel file di configurazione (proposta) oppure il programma propone l'ultima cartella `Spese AAAA` trovata.
- Buoni regalo e buoni spesa: categoria "da verificare", esclusa dal calcolo finché non c'è una fonte certa.

## Vincoli

- Eseguibile Windows: la build finale va fatta su Windows (o con una build automatica su GitHub Actions Windows). Il codice e i test si scrivono su Linux.
- Google Drive per desktop deve essere attivo e la cartella impostata su "Disponi sempre offline".

## Lasciato al costruttore

- Scelta della libreria GUI (Tkinter o PySide).
- Schema del database SQLite.
- Formato dei report (Excel e/o PDF).
