# Gestionale commesse – ditta di imbiancatura e muratura

Programma per sapere **quanto si guadagna su ogni cantiere e nell'anno**. Raccoglie i costi da:

- **fatture di Aruba** (ZIP con XML/P7M): ogni riga viene assegnata da sola al cantiere giusto grazie alle parole chiave (es. "via roma") e alle bolle (DDT);
- **ore dei dipendenti**, con costo orario e conguaglio mensile sul cedolino reale;
- **subappaltatori**: contratti per commessa, pagamenti, scadenza DURC;
- **costi generali** (commercialista, assicurazione, furgone…), ripartiti sulle commesse con un metodo che si sceglie e si cambia quando si vuole;

e tiene il registro dei **crediti edilizi** nel cassetto fiscale con gli utilizzi in F24.

Il cruscotto mostra l'utile dell'anno fino a oggi oppure l'utile previsto delle commesse in corso, con grafici mensili e a torta. Dentro il programma c'è la **Guida** completa (menu a sinistra).

## Installazione su Windows

1. Installa **Node.js LTS** (versione 22 o successiva) da <https://nodejs.org>, con le opzioni predefinite.
2. Copia la cartella `gestionale-commesse` sul PC, per esempio in `C:\Gestionale`.
3. Fai **doppio clic su `avvia.bat`**. Al primo avvio scarica i componenti (serve internet per qualche minuto), poi apre il browser da solo.
4. Crea il tuo utente nella pagina di benvenuto.
5. In **Impostazioni** inserisci ragione sociale e partita IVA della ditta. Se vuoi provare, carica i dati di esempio.

La finestra nera deve restare aperta mentre usi il programma: chiudendola, il programma si ferma.
Per farlo partire all'accensione del PC: tasto Windows + R, scrivi `shell:startup`, invio, e mettici un collegamento ad `avvia.bat`.

### Dagli altri PC dell'ufficio

All'avvio la finestra mostra un indirizzo del tipo `http://192.168.1.20:3100`: aprilo dal browser dell'altro PC. La prima volta Windows può chiedere se consentire a Node.js l'accesso alla rete: rispondi **Consenti** per le reti private. Gli utenti si creano in Impostazioni.

Conviene dare al PC principale un indirizzo IP fisso (dal router), così l'indirizzo non cambia.

## Dati e backup

Tutto sta in un unico file: `dati\gestionale.sqlite`. Da **Impostazioni → Scarica backup** ottieni una copia da salvare su chiavetta o NAS (almeno una volta a settimana).
Per ripristinare: chiudi il programma, sostituisci `dati\gestionale.sqlite` con il backup rinominato allo stesso modo, riavvia.

## Provare l'import

In `esempi\fatture-esempio.zip` c'è un finto export Aruba. Funziona con i dati di esempio caricati (P.IVA ditta `01234567890`): le righe delle due bolle vanno da sole ai cantieri di via Garibaldi e via dei Mille, i guanti per il magazzino (prima riga, senza bolla) restano da assegnare.

## Per lo sviluppo

```sh
npm install
npm test          # test automatici
npm start         # http://localhost:3100
```

Variabili facoltative: `PORTA` (default 3100), `CARTELLA_DATI` (default `./dati`).

Struttura:

- `src/import/` lettura ZIP, P7M e FatturaPA, abbinamento righe → commesse, import nel database
- `src/calcoli.js` registro dei movimenti: manodopera, ripartizione costi generali, utili, crediti
- `src/routes/`, `views/` pagine
- `src/esempio.js` dati di esempio
