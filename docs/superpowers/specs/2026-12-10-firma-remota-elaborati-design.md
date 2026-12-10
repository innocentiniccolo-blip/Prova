# Firma remota degli elaborati da parte del cliente

Data: 2026-12-10
Base di codice: branch `pratiche-per-sottocartella` (quello in produzione sul VPS Aruba).

## Perché

Prima di depositare una pratica in Comune, oggi il geometra fa firmare su carta al cliente le tavole e i documenti, come presa visione e approvazione. Il deposito vero e proprio lo fa poi il geometra con la **propria firma digitale**, in forza di una **procura** del committente.

Lo scopo è eliminare quella carta: il cliente approva gli elaborati dall'area clienti, anche di più pratiche in un solo passaggio, confermando con un codice ricevuto via email. Lo studio conserva un attestato che prova chi ha approvato cosa, quando, da quale IP e con quale email.

Valore legale: firma elettronica semplice (art. 20 CAD, eIDAS). Il giudice ne valuta liberamente il valore come prova. Basta per l'uso previsto, perché non sostituisce nessuna firma richiesta dalla legge: la firma che conta per il Comune resta quella digitale del geometra.

## Obiettivi

- Lo studio sceglie quali file far approvare, anche di pratiche diverse dello stesso lavoro, e invia la richiesta.
- Ogni **proprietario** del lavoro approva per conto proprio, con la propria email e il proprio codice.
- La firma è legata al contenuto esatto di ogni file tramite impronta SHA-256.
- Per ogni firma viene creato un **attestato PDF** su carta intestata, scaricabile dallo studio e dal firmatario.
- Lo studio vede lo stato di ogni richiesta (chi ha firmato, chi manca) e si accorge se un file è cambiato dopo la firma.

## Fuori dal progetto

- Firma della **procura**: resta autografa con copia del documento d'identità, come chiedono gli Sportelli Unici. I file con "procura" o "delega" nel nome sono già esclusi dalla pubblicazione e restano esclusi anche dalla firma.
- Firma elettronica avanzata o qualificata, servizi esterni di firma.
- Timbri o modifiche sui PDF originali.
- Caricamento del documento d'identità a ogni firma.
- Firma da parte di agenzia o impresa.

## Cosa sarebbe un fallimento anche se "funziona"

- Una firma che si può attribuire a un file diverso da quello visto dal cliente (impronta mancante o calcolata sul file sbagliato).
- Una firma valida per sempre anche dopo che il file è stato sostituito.
- File privati o sensibili resi visibili al cliente attraverso la richiesta di firma.
- Un codice indovinabile o riutilizzabile, o tentativi illimitati.
- Una funzione pubblicata in produzione prima che lo studio l'abbia provata: un push su `pratiche-per-sottocartella` arriva ai clienti la notte stessa.

## Vincoli dal codice esistente

- **Archivio in sola lettura.** I lavori arrivano da Google Drive con rclone ogni 5 minuti (`scripts/configura-drive.sh`, `ARCHIVIO_SOLA_LETTURA`). L'app non scrive su Drive, quindi gli attestati si salvano sul server, nella cartella dati (accanto al database, quindi coperti dal backup notturno), e lo studio li archivia su Drive a mano.
- **Visibilità ai clienti** (`src/pubblicati.js`): il cliente vede i file della sottocartella "Presentazione" di una pratica e quelli pubblicati uno per uno. Esclude i file sensibili (`sembraSensibile`) e i file pubblicati e poi modificati.
- **Ruoli** (`src/ruoli.js`, `lavori_clienti.ruolo`): proprietario, agenzia, impresa.
- **Email** (`src/posta.js`): SMTP Aruba dalla casella dello studio. In prova le email si salvano come file (`POSTA_CARTELLA`).
- **Limite ai tentativi** (`src/tentativi.js`): contatori salvati nel database, blocchi di 1 ora.
- **PDF** con `pdfkit` e `qrcode` su carta intestata (`src/fascicoloPdf.js`).
- **Modello simile già presente:** "Documenti richiesti" (`src/richieste.js`), cioè lo studio che apre una richiesta e il cliente che risponde dall'area. La firma segue lo stesso schema.
- Sessione chiusa dopo 30 minuti di inattività. Token CSRF su tutti i moduli.

## Approcci considerati

1. **Funzione interna all'area clienti (scelta).** Codice OTP inviato dalla casella dello studio, attestato PDF generato dall'app. Nessun costo per firma, nessun dato a terzi, il cliente resta nella sua area. Il valore legale è quello della firma elettronica semplice, sufficiente per lo scopo.
2. **Servizio esterno (Yousign, Namirial, InfoCert).** Permette la firma elettronica avanzata. Ha però un costo per firma o mensile, porta i documenti a un terzo (va aggiornata l'informativa), fa uscire il cliente dall'area e richiede un'integrazione apposita. Scartato: è più del necessario.
3. **Approvazione con una spunta, senza codice.** Basta il login. Scartato: in caso di contestazione la prova è debole.

Il geometra ha scelto l'approccio 1.

## Cosa è stato deciso

### Attivazione per lavoro

- La funzione si **attiva lavoro per lavoro** dal pannello, come "Sicurezza cantiere", ed è **spenta di serie** (richiesta del geometra: poterla attivare o no; la scelta "per lavoro" è di chi scrive, sul modello di Sicurezza cantiere).
- Spenta: nel pannello non si possono creare richieste; il cliente non vede le richieste di quel lavoro e non le può firmare. Le firme già fatte e i loro attestati restano conservati e scaricabili, sia dallo studio sia dal firmatario.

### Identificazione del firmatario

- Nella scheda del cliente (pannello) si aggiungono due campi compilati dallo studio: **identificato il** (data) e **documento agli atti** (testo libero, es. "C.I. n. CA12345XX").
- L'attestato li riporta: *"Firmatario identificato dallo studio in data … mediante … conservato agli atti."* Se i campi sono vuoti, l'attestato lo scrive in modo esplicito ("identificazione non registrata"). Si può firmare lo stesso.
- Nessun documento d'identità viene caricato o conservato sul server.

### Richiesta di approvazione (lato studio)

- Dalla pagina del lavoro lo studio crea una richiesta: un titolo (es. "Elaborati CILA e DOCFA") e i file da approvare, scelti tra quelli **visibili al cliente** (cartella "Presentazione" o pubblicati) di **una o più pratiche dello stesso lavoro**. I file sensibili non sono selezionabili.
- **Firmatari**: tutti i collegati al lavoro con ruolo `proprietario` e account attivo, fissati al momento dell'invio.
- **Impronte**: all'invio si calcola e si salva lo SHA-256 di ogni file. Il cliente firma quelle impronte.
- All'invio parte un'email a ogni firmatario con il link all'area.
- La richiesta è **completa** quando hanno firmato tutti i firmatari. Lo studio riceve un'email a ogni firma e una alla firma completa.
- Stati di una richiesta: aperta → completa; oppure problema segnalato / da rifare → annullata dallo studio. Lo studio può **annullare** una richiesta non ancora completa.

### Firma (lato cliente)

- Nell'area clienti compare un riquadro **"Da approvare"** con le richieste aperte di tutti i lavori del cliente.
- Ogni richiesta elenca i file, raggruppati per pratica, con il link per aprirli.
- **Tutto o niente** (deciso dal geometra): una richiesta si approva per intero. Se un elaborato non va, il cliente preme **"Segnala un problema"** e scrive una nota. Lo studio riceve un'email, la richiesta passa a "problema segnalato" e lo studio la annulla e ne invia una nuova corretta. Niente firme parziali.
- Il cliente spunta le **richieste** che vuole approvare (di serie nessuna) e le firma insieme con un solo codice, anche se sono di lavori diversi. Requisito chiave: **"più pratiche insieme"**.
- Possono firmare solo i firmatari fissati all'invio: proprietari con account attivo.
- Il cliente accetta la dichiarazione, preme "Ricevi il codice" e riceve un codice di 6 cifre alla propria email. Lo inserisce e la firma è registrata.
- Testo della dichiarazione (bozza, da far rivedere al geometra): *"Dichiaro di aver preso visione degli elaborati sotto elencati e di approvarli, autorizzando lo studio a presentarli agli enti competenti in mio nome, in forza della procura conferita."*
- Prima di registrare la firma l'app controlla che ogni file sia **ancora visibile al cliente** (`pubblicati.visibile()`) e ne **ricalcola l'impronta**. Se un file non è più visibile (nascosto, spostato, rinominato) o è cambiato dopo l'invio, la richiesta non si può firmare. Passa a "da rifare" e lo studio riceve un avviso, poi la annulla e ne invia una nuova. Le altre richieste firmate nello stesso invio si registrano normalmente. *(scelta di chi scrive)*

### Apertura obbligatoria dei file (aggiunta del geometra)

- Il proprietario deve **aprire tutti i file** di una richiesta, dalla pagina "Da approvare", prima di poterla spuntare. Il server lo verifica anche quando si chiede il codice e quando si firma.
- Ogni apertura registra data e ora, IP e impronta del file aperto. Vale solo se l'impronta coincide con quella della richiesta, cioè se è stata aperta proprio la versione che si approva.
- Le aperture dalla normale pagina del lavoro non contano: sono legate alla richiesta.
- L'attestato riporta, per ogni file, "Aperto dal firmatario il … alle … (IP …)", più una frase che conferma che il contenuto aperto coincide con quello approvato.
- Limite: la registrazione prova che il file è stato aperto o scaricato, non che è stato letto.

### Codice OTP

- 6 cifre casuali (`crypto.randomInt`). Valido 10 minuti, monouso, legato a utente, sessione e insieme di richieste scelte. Un codice per ogni invio di firma, anche se comprende più lavori. *(scelta di chi scrive)*
- Nel database si salva solo l'hash del codice, mai il codice in chiaro.
- Al massimo 5 inserimenti sbagliati, poi il codice è annullato. Si riusa `src/tentativi.js` per bloccare dopo troppi errori ripetuti, con avviso allo studio come per il login.
- Un nuovo codice si può chiedere al massimo una volta al minuto.

### Cosa si registra per ogni firma

Utente (nome ed email al momento della firma), richiesta, per ogni file: pratica, percorso, nome e SHA-256. Poi data e ora (UTC salvata, mostrata in ora italiana), IP (`req.ip`, con `TRUST_PROXY` già configurato dietro Caddy), User-Agent, testo esatto della dichiarazione accettata, ID del codice usato e data di invio del codice.

### Attestato PDF

- Uno per ogni firmatario, per ogni invio di firma e per ogni lavoro. Se il cliente firma insieme richieste di due lavori, nascono due attestati, ognuno con il suo blocco lavoro e le sue richieste. Ognuno compare nella pagina del proprio lavoro. *(scelta di chi scrive)* Su carta intestata come il fascicolo del fabbricato.
- Contiene:
  - intestazione dello studio;
  - lavoro (codice, titolo, indirizzo);
  - firmatario e dati di identificazione;
  - dichiarazione accettata;
  - tabella dei file (pratica, nome, impronta SHA-256);
  - data e ora, IP, email a cui è stato inviato il codice, User-Agent;
  - un codice di riferimento: solo un identificativo interno, **senza** pagina pubblica di verifica né QR, per non aprire nuove rotte senza login. *(scelta di chi scrive)*
- Generato al momento della firma e salvato sul server, in modo che non cambi più. Si salva anche il suo SHA-256.
- Scaricabile dallo studio (pagina del lavoro) e dal firmatario (area clienti).

### Controllo delle modifiche dopo la firma

- Nella pagina del lavoro, per ogni richiesta: chi ha firmato, chi manca, e per ogni file firmato se l'impronta attuale coincide ancora.
- Se un file è cambiato compare "modificato dopo l'approvazione", con un pulsante che apre una nuova richiesta solo per i file cambiati.
- Il confronto dell'impronta si fa quando lo studio apre la pagina, non in sottofondo.

### Privacy

- Aggiornare l'informativa (`src/informativa.js`, nuova data di versione) con: dati raccolti per la firma (IP, User-Agent, data e ora, email), finalità (prova dell'approvazione degli elaborati), conservazione. Il testo resta da rivedere.
- Le firme e gli attestati **non** rientrano nella cancellazione automatica delle consultazioni dopo 12 mesi.
- **Conservazione: 10 anni** dalla firma (prescrizione ordinaria, responsabilità professionale). Deciso dal geometra. Da scrivere nell'informativa. Scaduti i 10 anni la pulizia automatica (`src/pulizia.js`) li cancella.

### Le prove non si perdono

- Le tabelle delle firme **non** usano `ON DELETE CASCADE` verso lavori, utenti e pratiche. Ogni firma contiene una copia di nome ed email del firmatario, dei dati del lavoro e dei percorsi dei file, così resta leggibile da sola.
- Nel pannello, **eliminare un lavoro o un cliente che ha firme è bloccato**. Un messaggio spiega di scaricare prima gli attestati, che restano comunque conservati per 10 anni. Disattivare un cliente resta possibile e non tocca le firme. *(deciso dal geometra: conservare e bloccare)*

### Rilascio

- Sviluppo sul branch `claude/jolly-einstein-61rzmj`, che parte da `pratiche-per-sottocartella`. Unione nel branch di produzione solo dopo che il geometra ha provato la funzione in locale (con `POSTA_CARTELLA`) e l'ha approvata.
- `npm test` deve passare. Servono nuove prove su: codice (scadenza, tentativi, riuso), file cambiato o non più visibile tra invio e firma, eliminazione bloccata di lavori e clienti con firme, "Segnala un problema", file non visibile o sensibile non firmabile, solo i proprietari possono firmare, un cliente non vede le richieste di altri lavori, CSRF.

## Lasciato a chi costruisce

- Nomi di tabelle, moduli e rotte. Si suggerisce `src/firme.js` sul modello di `src/richieste.js`.
- Calcolo dell'impronta in streaming per i file grandi.
- Layout esatto dell'attestato e del riquadro "Da approvare", coerente con la grafica "a tavola tecnica".
- Formato del codice di verifica dell'attestato.
- Testi delle email.
