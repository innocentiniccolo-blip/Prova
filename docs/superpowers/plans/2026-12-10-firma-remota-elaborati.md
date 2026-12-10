# Firma remota degli elaborati: piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** I proprietari di un lavoro approvano online, con un codice via email, le richieste di approvazione degli elaborati preparate dallo studio. Lo studio ottiene un attestato PDF con impronte SHA-256, IP, email, data e ora.

**Architecture:** Un nuovo modulo `src/firme.js` (tabelle, impronte, richieste, codici OTP, registrazione firme, conservazione), costruito sul modello di `src/richieste.js`. Un modulo `src/attestatoPdf.js` genera l'attestato con pdfkit, sulla falsariga di `src/fascicoloPdf.js`. Le rotte vanno in `src/routes/studio.js` e `src/routes/area.js`, con parziali EJS dedicati inclusi nelle pagine esistenti.

**Tech Stack:** Node ≥ 22.13, Express 5, `node:sqlite` (via `src/db.js`), EJS, pdfkit, pdfjs-dist (solo nei test, per leggere il testo del PDF), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-10-firma-remota-elaborati-design.md`

## Global Constraints

- Branch di lavoro: `claude/jolly-einstein-61rzmj`. **Mai** push su `pratiche-per-sottocartella` (va in produzione la notte stessa).
- Nessuna nuova dipendenza npm.
- Testi dell'interfaccia e commenti in italiano, nello stile del resto del codice.
- Codice OTP: 6 cifre da `crypto.randomInt`, valido **10 minuti**, monouso, al massimo **5** errori per codice, nuovo codice al massimo **1 al minuto**. Nel database si salva solo l'hash del codice.
- Firmatari: solo collegati con ruolo `proprietario` e account attivo, fissati all'invio della richiesta.
- Approvazione **tutto o niente** per richiesta. Più richieste, anche di lavori diversi, si firmano insieme con un solo codice.
- Un attestato per ogni firmatario, invio di firma e lavoro. Nessuna pagina pubblica di verifica.
- Conservazione: **10 anni** dalla firma. Niente `ON DELETE CASCADE` dalle tabelle delle firme verso lavori, utenti e pratiche.
- Eliminare un lavoro o un cliente che ha firme è bloccato. Disattivare un cliente resta possibile.
- Attestati salvati in `path.join(config.datiDir, 'attestati')`, mai nell'archivio (sola lettura da Drive).
- Testo della dichiarazione (costante `DICHIARAZIONE`, da far rivedere al geometra): *"Dichiaro di aver preso visione degli elaborati sotto elencati e di approvarli, autorizzando lo studio a presentarli agli enti competenti in mio nome, in forza della procura conferita."*
- Funzione **attivabile per lavoro**, spenta di serie (colonna `lavori.firme`). Spenta: niente nuove richieste, il cliente non vede né firma quelle del lavoro; firme e attestati già fatti restano scaricabili.
- `npm test` deve passare prima di ogni commit.

## Review Focus

1. **Due schede aperte sullo stesso cliente**: chiede il codice in una scheda e lo inserisce nell'altra (stessa sessione). Deve funzionare, perché il codice è legato alla sessione e non alla scheda. Con un'altra sessione (altro browser) deve fallire. → test nel Task 3.
2. **Richiesta di un lavoro da cui il cliente è stato poi scollegato, o cliente disattivato tra invio e firma**: non deve poter firmare né vedere la richiesta. → test nel Task 6.
3. **Doppio invio del modulo di conferma** (doppio clic): una sola firma e un solo attestato; il secondo invio trova il codice già usato. → test nel Task 4.
4. **Nomi di file con accenti, apostrofi, spazi e sottocartelle** (`Presentazione/Tavola 01 - Pianta d'insieme.pdf`): impronta, link, attestato e confronto devono funzionare. → usati nei dati di prova del Task 2 e controllati nel Task 5.
5. **File grande** (decine di MB): l'impronta si calcola in streaming senza caricare tutto in memoria. → test nel Task 2 con un file da 30 MB generato al volo.

---

### Task 1: Identificazione del cliente nella scheda

**Files:**
- Modify: `src/db.js` (migrazioni in coda, come le altre `ALTER TABLE`)
- Modify: `src/modelli.js` (`Utenti.aggiorna`, nuova `Utenti.identificazione`)
- Modify: `src/routes/studio.js:729-742` (`POST /clienti/:id`)
- Modify: `views/admin/cliente-form.ejs`
- Test: `test/firme-identificazione.test.js`

**Interfaces:**
- Produces: colonne `utenti.identificato_il TEXT` (AAAA-MM-GG o NULL) e `utenti.documento_identita TEXT` (max 200 caratteri o NULL), lette da `Utenti.perId`.

- [ ] **Step 1: Write the failing test.** Usa lo stesso schema di `test/richieste.test.js` (tmp dir, `browser()`, admin e un cliente). `test('lo studio registra data e documento di identificazione del cliente')`: POST `/studio/clienti/:id` con i campi esistenti più `identificato_il=2026-11-05` e `documento_identita=C.I. n. CA12345XX`. Poi `Utenti.perId.get(id)` deve avere quei due valori e GET `/studio/clienti/:id` deve contenere `CA12345XX`. Secondo caso: `identificato_il=05/11/2026` (formato non valido) → salvato come NULL; un valore vuoto → NULL.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/firme-identificazione.test.js`. Expected: FAIL (colonna inesistente).
- [ ] **Step 3: Implement.** Due `ALTER TABLE utenti ADD COLUMN`, protetti da `colonne('utenti').includes(...)` come in `src/db.js:174`. Si accetta solo `/^\d{4}-\d{2}-\d{2}$/`. Nel form due campi (`<input type="date">` e testo) sotto il titolo "Identificazione (per le firme online)", con una nota: "Il documento resta nel tuo archivio: qui scrivi solo tipo e numero."
- [ ] **Step 4: Run** il test, poi `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Scheda cliente: data e documento di identificazione per le firme online"`

### Task 1b: Interruttore per lavoro

**Files:**
- Modify: `src/db.js` (migrazione `lavori.firme INTEGER NOT NULL DEFAULT 0`, accanto a `sicurezza` a riga 171)
- Modify: `src/routes/studio.js` (rotta accanto a `POST /lavori/:id/sicurezza`, riga 983)
- Modify: `views/admin/lavoro.ejs` (sezione `#firme` con pulsante Attiva/Disattiva, come la sezione sicurezza a riga 299)
- Test: `test/firme-studio.test.js`

**Interfaces:**
- Produces: colonna `lavori.firme` (0/1, letta da `Lavori.perId`); rotta `POST /studio/lavori/:id/firme/attiva` (CSRF, `attiva=1|0`) → redirect `#firme`. Task 2, 6 e 7 la usano: `creaRichiesta` rifiuta con `motivo` /non attiva/ se `!lavoro.firme`; `daApprovare` e `creaCodice`/`firma` ignorano le richieste di lavori con `firme = 0`. Gli attestati restano scaricabili.

- [ ] **Step 1: Write the failing test** `test('lo studio attiva e disattiva le firme online per un lavoro')`: di serie `Lavori.perId.get(id).firme === 0` e la pagina del lavoro mostra "Attiva per questo lavoro" nella sezione `#firme`; POST `attiva=1` → `firme === 1`; POST `attiva=0` → `firme === 0`; senza CSRF → 403 e valore invariato.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/firme-studio.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** Testo della sezione spenta: "Non attiva. Attivala per chiedere ai proprietari di approvare online gli elaborati della cartella Presentazione, con un codice via email al posto della firma su carta." Conferma alla disattivazione: "Disattivare le firme online? Il cliente non vedrà più le richieste aperte; firme e attestati già fatti restano salvati."
- [ ] **Step 4: Run** il test, poi `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Firme online attivabili per lavoro (spente di serie)"`

### Task 2: Richieste di approvazione (modulo `src/firme.js`, parte 1)

**Files:**
- Create: `src/firme.js`
- Test: `test/firme.test.js`

**Interfaces:**
- Consumes: `pubblicati.visibile(lavoro, pratica, rel)`, `pubblicati.sembraSensibile(rel)`, `ruoli.perRuolo(pratica, 'proprietario')`, `archivio.fileDocumento(lavoro, cartella, rel)`, `Pratiche.perId`, `Lavori.clienti`.
- Produces (export di `src/firme.js`):
  - `impronta(abs: string) => Promise<string>`: SHA-256 esadecimale, in streaming (`fs.createReadStream` + `crypto.createHash`).
  - `creaRichiesta(lavoro, titolo: string, file: Array<{ praticaId: number, percorso: string }>) => Promise<{ ok: true, id: number } | { ok: false, motivo: string }>`
  - `richiesteLavoro(lavoroId: number) => Array<Richiesta>`, dove `Richiesta = { id, lavoro_id, titolo, stato, nota_problema, creato_il, chiuso_il, file: Array<{ pratica_id, pratica_cartella, percorso, nome, sha256 }>, firmatari: Array<{ utente_id, nome, email, firma_id }> }`
  - `annulla(lavoroId: number, richiestaId: number) => boolean`: solo se lo stato non è `completa`.
  - `STATI = ['aperta', 'completa', 'problema', 'da_rifare', 'annullata']`
  - `DICHIARAZIONE` (testo in Global Constraints)
- Tabelle (tutte con `CREATE TABLE IF NOT EXISTS` in testa al modulo, **senza** FK in cascata verso `lavori`, `utenti`, `pratiche`; i campi descrittivi sono copiati):
  - `richieste_firma(id, lavoro_id, lavoro_codice, lavoro_titolo, lavoro_indirizzo, titolo, stato CHECK IN STATI DEFAULT 'aperta', nota_problema, creato_il DEFAULT datetime('now'), chiuso_il)`
  - `richieste_firma_file(richiesta_id REFERENCES richieste_firma(id), pratica_id, pratica_cartella, percorso, nome, sha256, PRIMARY KEY (richiesta_id, pratica_id, percorso))`
  - `richieste_firma_firmatari(richiesta_id REFERENCES richieste_firma(id), utente_id, nome, email, firma_id, PRIMARY KEY (richiesta_id, utente_id))`

- [ ] **Step 1: Write the failing tests** in `test/firme.test.js` (stesso schema di avvio di `test/richieste.test.js`). Lavoro `A-1` con pratiche `CILA` e `DOCFA` visibili, file `CILA/Presentazione/Tavola 01 - Pianta d'insieme.pdf`, `DOCFA/Presentazione/Elaborato planimetrico.pdf`, `CILA/Presentazione/Procura.pdf`, `CILA/privato.pdf` (fuori da Presentazione e non pubblicato). Clienti: Anna e Carlo `proprietario`, Dario `agenzia`, Elena `proprietario` ma `attivo=0`.
  - `impronta di un file noto`: `await firme.impronta(f)` è uguale a `crypto.createHash('sha256').update(buf).digest('hex')`.
  - `impronta di un file da 30 MB senza leggerlo tutto in memoria`: file generato con `fs.writeFileSync(f, Buffer.alloc(30*1024*1024, 7))`; il risultato è corretto (il controllo sullo streaming è in revisione del codice).
  - `richiesta con file di due pratiche: impronte salvate e firmatari solo proprietari attivi`: `creaRichiesta` con Tavola 01 ed Elaborato → `ok`. `richiesteLavoro` → `stato === 'aperta'`, 2 file con `sha256` corretto e `nome` = nome del file, firmatari esattamente `[Anna, Carlo]` con `firma_id === null`.
  - `file non firmabili rifiutati`: `Procura.pdf` → `{ ok: false }` con `motivo` che contiene "procura"; `privato.pdf` → `motivo` "non è visibile al cliente"; percorso `../../etc/passwd` → `ok: false`; lista vuota → `ok: false`; file di una pratica di un altro lavoro → `ok: false`.
  - `lavoro senza proprietari attivi`: `{ ok: false, motivo: /nessun proprietario/i }`.
  - `funzione spenta sul lavoro`: con `lavori.firme = 0` → `{ ok: false, motivo: /non attiva/i }` (negli altri test di questo file A-1 e B-1 hanno `firme = 1`).
  - `annulla`: su una richiesta aperta → `true` e `stato === 'annullata'`, `chiuso_il` valorizzato.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/firme.test.js`. Expected: FAIL (`Cannot find module '../src/firme'`).
- [ ] **Step 3: Implement** le funzioni sopra in `src/firme.js`. Validazione di ogni file in `creaRichiesta`, nell'ordine: pratica dello stesso lavoro → `sembraSensibile` → `visibile` con `perRuolo(pratica, 'proprietario')` → `fileDocumento`. Inserimenti dentro una transazione (`db.exec('BEGIN')` / `COMMIT` / `ROLLBACK`, come negli altri moduli). Titolo massimo 120 caratteri, obbligatorio.
- [ ] **Step 4: Run** il test, poi `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Firme: richieste di approvazione con impronte dei file e firmatari proprietari"`

### Task 3: Codice OTP

**Files:**
- Modify: `src/firme.js`
- Test: `test/firme.test.js`

**Interfaces:**
- Produces:
  - `creaCodice(utente, sessionId: string, richiesteIds: number[]) => { ok: true, codice: string, otpId: number } | { ok: false, motivo: string }`. Rifiuta se `richiesteIds` è vuoto o contiene richieste non `aperta` o dove l'utente non è firmatario o ha già firmato. Rifiuta con `motivo` "attendi un minuto" se l'ultimo codice di quell'utente ha meno di 60 s. Un nuovo codice annulla i precedenti non usati dello stesso utente.
  - `verificaCodice(utente, sessionId: string, richiesteIds: number[], codice: string) => { ok: true, otp } | { ok: false, motivo: string }`. Non consuma il codice: lo consuma `firma()` nel Task 4.
- Tabella `otp_firma(id, utente_id, sessione_hash, richieste TEXT /* JSON degli id ordinati */, codice_hash, creato INTEGER /* ms */, scade INTEGER, errori INTEGER DEFAULT 0, usato INTEGER DEFAULT 0)`. `codice_hash = HMAC-SHA256(config.sessionSecret, otpId + ':' + codice)`, `sessione_hash = SHA-256(sessionId)`. Confronto con `crypto.timingSafeEqual`.

- [ ] **Step 1: Write the failing tests.** Il tempo si controlla con `firme._ora = () => t` (funzione esportata solo per i test, di serie `Date.now`).
  - `codice di 6 cifre, valido una volta`: `creaCodice` → `codice` corrisponde a `/^\d{6}$/`; `verificaCodice` con lo stesso codice → `ok`.
  - `codice scaduto dopo 10 minuti`: `_ora` + 10 min + 1 s → `ok: false`, `motivo` /scaduto/.
  - `cinque errori annullano il codice`: 5 codici sbagliati → `ok: false`; al sesto tentativo anche il codice giusto → `ok: false`, `motivo` /richiedine uno nuovo/.
  - `un nuovo codice al massimo ogni minuto`: secondo `creaCodice` dopo 30 s → `ok: false`; dopo 61 s → `ok` e il primo codice non vale più.
  - `codice legato a sessione e richieste`: stesso codice con un altro `sessionId` → `ok: false`; con un insieme di richieste diverso → `ok: false`; con le stesse richieste in ordine diverso → `ok`.
  - `solo i firmatari`: Dario (agenzia) su una richiesta di A-1 → `creaCodice` `ok: false`.
  - `nessun codice in chiaro nel database`: `SELECT * FROM otp_firma` non contiene il codice in nessuna colonna.
- [ ] **Step 2: Run** il test. Expected: FAIL.
- [ ] **Step 3: Implement** in `src/firme.js`.
- [ ] **Step 4: Run** il test e `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Firme: codice di conferma via email (6 cifre, 10 minuti, 5 tentativi)"`

### Task 4: Registrazione della firma

**Files:**
- Modify: `src/firme.js`
- Test: `test/firme.test.js`

**Interfaces:**
- Consumes: `verificaCodice` (Task 3), `creaAttestato` (Task 5): fino al Task 5, `firma()` riceve la funzione per l'attestato come parametro, così i test possono passarne una finta.
- Produces:
  - `firma({ utente, sessionId, richiesteIds, codice, ip, userAgent }, { creaPdf = attestatoPdf.creaAttestato } = {}) => Promise<{ ok: true, firme: Array<{ id, lavoro_id, codice_rif }>, daRifare: Array<{ id, titolo, motivo }>, completate: number[] } | { ok: false, motivo }>`
  - `firmeLavoro(lavoroId) => Array<Firma>`, `firmeUtente(utenteId) => Array<Firma>`, `firmaPerId(id) => Firma | null`, `percorsoAttestato(firma) => string`
  - `Firma = { id, codice_rif, utente_id, nome, email, identificato_il, documento_identita, lavoro_id, lavoro_codice, lavoro_titolo, lavoro_indirizzo, dichiarazione, ip, user_agent, otp_id, otp_inviato_il, firmato_il, attestato_file, attestato_sha256, richieste: Array<{ id, titolo }>, file: Array<{ richiesta_id, pratica_cartella, percorso, nome, sha256 }> }`
- Tabelle: `firme(...)` con i campi di `Firma` tranne gli array, `codice_rif TEXT UNIQUE`; `firme_richieste(firma_id, richiesta_id)`; `firme_file(firma_id, richiesta_id, pratica_cartella, percorso, nome, sha256)`.
- Comportamento:
  1. `verificaCodice`; se fallisce, registra l'errore e restituisce `ok: false`.
  2. Segna il codice come usato **prima** di ogni altra cosa: `UPDATE ... SET usato=1 WHERE id=? AND usato=0`, e se `changes === 0` restituisce `ok: false` (doppio invio).
  3. Per ogni richiesta ricontrolla ogni file: pratica ancora visibile al proprietario (`pubblicati.visibile`) e `impronta` uguale a quella salvata. Al primo file che non torna, la richiesta passa a `da_rifare` e va in `daRifare` con il motivo ("non più visibile" o "modificato dopo l'invio").
  4. Le richieste valide si raggruppano per `lavoro_id`. Per ogni lavoro: una riga in `firme` con `codice_rif` = `'F-' + anno + '-' + 8 caratteri esadecimali casuali` in maiuscolo; `firmato_il` = `new Date(_ora()).toISOString()`; i dati di identificazione copiati da `utenti`. Poi le righe in `firme_richieste` e `firme_file` e `firma_id` impostato nei firmatari. Infine `creaPdf(firma)` scrive `attestati/<codice_rif>.pdf` e salva `attestato_sha256`.
  5. Le richieste in cui tutti i firmatari hanno ora `firma_id` passano a `completa` (con `chiuso_il`) e vanno in `completate`.

- [ ] **Step 1: Write the failing tests** (con `creaPdf` finto che restituisce `Buffer.from('%PDF-finto')`).
  - `firma di due richieste di due lavori con un codice`: Anna firma una richiesta di A-1 e una di B-1 → 2 firme, 2 attestati su disco in `DATI_DIR/attestati/`, ogni firma con il suo `lavoro_id`, `ip`, `user_agent`, `email` e `DICHIARAZIONE` esatta; `firme_file` contiene impronte uguali a quelle della richiesta.
  - `la richiesta è completa solo quando hanno firmato tutti i proprietari`: dopo Anna lo stato resta `aperta`; dopo Carlo diventa `completa` ed è in `completate`.
  - `file modificato dopo l'invio: la richiesta va rifatta, le altre si firmano`: sovrascrivi il contenuto di un file di una richiesta → quella passa a `da_rifare` ed è in `daRifare` con motivo /modificato/; l'altra richiesta dello stesso invio è firmata.
  - `file nascosto dopo l'invio`: `pubblicati.nascondi(pratica, rel)` sul file → `da_rifare`, motivo /non più visibile/.
  - `doppio invio dello stesso codice`: due `firma()` in parallelo con `Promise.all` → esattamente una `ok: true`, e una sola riga in `firme` per quel lavoro.
  - `identificazione copiata`: Anna con `identificato_il` e `documento_identita` impostati → la firma li contiene; Carlo senza → `null`.
- [ ] **Step 2: Run** il test. Expected: FAIL.
- [ ] **Step 3: Implement** in `src/firme.js`.
- [ ] **Step 4: Run** il test e `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Firme: registrazione della firma con controllo delle impronte e richieste da rifare"`

### Task 5: Attestato PDF

**Files:**
- Create: `src/attestatoPdf.js`
- Modify: `src/fascicoloPdf.js` (esporta `intestazione` e i colori per riusarli, senza cambiarne il comportamento)
- Test: `test/attestato.test.js`

**Interfaces:**
- Produces: `creaAttestato(firma: Firma) => Promise<Buffer>` (Firma come nel Task 4). Diventa il valore di serie di `creaPdf` in `firme.firma()`.
- Contenuto, nell'ordine: intestazione dello studio; titolo "Attestato di approvazione degli elaborati"; riferimento `codice_rif`; lavoro (codice, titolo, indirizzo); firmatario (nome, email); identificazione: *"Firmatario identificato dallo studio in data GG/MM/AAAA mediante <documento_identita>, conservato agli atti."* oppure *"Identificazione non registrata nella scheda del cliente."*; dichiarazione accettata (testo esatto); tabella per richiesta → pratica, nome del file, SHA-256 (in carattere monospazio, anche su due righe); "Firmato il GG/MM/AAAA alle HH:MM:SS (ora italiana)" (`Europe/Rome`); IP; "Codice di conferma inviato a <email> il GG/MM/AAAA HH:MM"; User-Agent; nota a piè di pagina: "Firma elettronica semplice (art. 20 D.Lgs. 82/2005). Le impronte SHA-256 identificano in modo univoco il contenuto dei file approvati."

- [ ] **Step 1: Write the failing test** `test('l’attestato riporta firmatario, dichiarazione, file con impronte, IP e ora italiana')`: costruisci una `Firma` a mano con `firmato_il: '2026-12-10T09:30:05.000Z'`, due file (uno con nome `Tavola 01 - Pianta d'insieme.pdf`), `ip: '203.0.113.7'`. Estrai il testo con `pdfjs-dist/legacy/build/pdf.mjs` (come in `src/ricevute.js:19`) e controlla: `Mario Rossi`, `Pianta d'insieme`, le due impronte complete (anche spezzate: confronta dopo aver tolto gli spazi), `203.0.113.7`, `10/12/2026 alle 10:30:05`, `F-2026-`, la dichiarazione, "Identificazione non registrata" quando `identificato_il` è null. Il buffer inizia con `%PDF`.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/attestato.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** con pdfkit, riusando `intestazione` di `fascicoloPdf.js`. Formato A4, margini come il fascicolo.
- [ ] **Step 4: Run** il test, poi `npm test` (anche i test del fascicolo, invariati). Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Firme: attestato PDF di approvazione su carta intestata"`

### Task 6: Area clienti: "Da approvare", codice, firma, segnalazione

**Files:**
- Modify: `src/firme.js` (`daApprovare`, `segnalaProblema`)
- Modify: `src/routes/area.js`
- Create: `views/area/firme.ejs` (pagina "Da approvare"), `views/partials/da-approvare.ejs` (riquadro)
- Modify: `views/area/lavori.ejs` (riquadro in cima se ci sono richieste), `views/area/lavoro.ejs` (attestati del lavoro per il proprietario)
- Test: `test/firme-area.test.js`

**Interfaces:**
- Consumes: `creaCodice`, `firma`, `firmeUtente`, `percorsoAttestato` (Task 3-5); `posta.invia`; `notifiche.avvisaStudio(oggetto, testo)`; `notifiche.avvisaBlocco`; `tentativi` (Task 3 non li usa: qui si conta un errore per `firma|<utenteId>` con `auth.registraErrore` e si blocca con `auth.loginBloccato`, come in `area.js:278`).
- Produces:
  - `daApprovare(utenteId) => Array<Richiesta & { lavoro_titolo }>`: richieste `aperta` dove l'utente è firmatario senza `firma_id`, **e** l'utente è ancora attivo e ancora collegato al lavoro come `proprietario`.
  - `segnalaProblema(utenteId, richiestaId, nota: string) => Richiesta | null`: stato `problema`, `nota_problema` = "<nome>: <nota>" (max 2000 caratteri).
  - Rotte (tutte già dietro login cliente e informativa, come le altre di `/area`):
    - `GET /area/firme`: pagina con le richieste da approvare raggruppate per lavoro → pratica → file. Ogni file ha il link `/area/lavori/:id/file?p=&f=`. Una casella per richiesta (di serie non spuntata), la dichiarazione e il pulsante "Ricevi il codice via email".
    - `POST /area/firme/codice` (CSRF, `richieste[]`): `creaCodice`, email a `utente.email` con oggetto "Codice per approvare gli elaborati" e testo con codice, validità 10 minuti, titoli delle richieste. Salva in `req.session.firmaInCorso = richiesteIds`. Redirect a `GET /area/firme/conferma`.
    - `GET /area/firme/conferma`: elenco riepilogativo e campo codice (`inputmode="numeric" autocomplete="one-time-code" maxlength="6"`).
    - `POST /area/firme/conferma` (CSRF, `codice`): `firma({ ..., ip: req.ip, userAgent: req.get('user-agent') })`. Con esito positivo: messaggio "Approvazione registrata", link agli attestati, email allo studio (`avvisaStudio`) per ogni firma, e una in più "Richiesta completa: <titolo>" per ogni richiesta in `completate`. Se ci sono richieste in `daRifare`: messaggio al cliente "Alcuni elaborati sono cambiati: lo studio ti invierà una nuova richiesta" ed email allo studio. Con codice errato: un errore conteggiato; al blocco, `avvisaBlocco(req, { email, dove: 'firma' })`.
    - `POST /area/firme/:rid/problema` (CSRF, `nota` obbligatoria): `segnalaProblema` + `avvisaStudio`.
    - `GET /area/firme/attestati/:fid`: solo se `firma.utente_id === req.utente.id`; `inviaFile` con `scarica: true`.

- [ ] **Step 1: Write the failing tests** (schema di `test/richieste.test.js`, `posta.invia` catturata; il codice si legge dall'email catturata).
  - `il proprietario vede il riquadro, chiede il codice, lo inserisce e scarica l'attestato`: GET `/area` contiene "Da approvare"; POST codice con due richieste → email con `/\b\d{6}\b/`; POST conferma → pagina con "Approvazione registrata"; GET dell'attestato → 200 e il corpo inizia con `%PDF`; lo studio ha ricevuto un'email.
  - `l'agenzia non vede e non firma`: Dario non ha "Da approvare"; POST `/area/firme/codice` con l'id → nessuna email e messaggio di errore.
  - `cliente scollegato o disattivato dopo l'invio`: togli Carlo dal lavoro (`DELETE FROM lavori_clienti`) → `/area/firme` non mostra la richiesta e `creaCodice` fallisce.
  - `un cliente non scarica l'attestato di un altro`: Carlo su `/area/firme/attestati/<id di Anna>` → 404.
  - `codice sbagliato 5 volte: blocco e avviso allo studio`.
  - `senza CSRF niente codice né firma`: POST senza `_csrf` → 403 e nessuna email.
  - `funzione disattivata dopo l'invio`: `UPDATE lavori SET firme = 0` → la richiesta sparisce da `/area/firme`, `creaCodice` fallisce, ma l'attestato già fatto si scarica ancora (200).
  - `segnala un problema`: POST con nota → stato `problema`, email allo studio con la nota, la richiesta sparisce da "Da approvare".
  - `doppio clic su conferma`: due POST in parallelo → una sola firma.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/firme-area.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** rotte, viste e funzioni. Grafica coerente con lo stile "a tavola tecnica" già presente in `views/area/*.ejs` e `public/css`.
- [ ] **Step 4: Run** il test, poi `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Area clienti: elaborati da approvare, codice via email, attestati e segnalazione di problemi"`

### Task 7: Pannello dello studio: richieste, stato, attestati, file cambiati

**Files:**
- Modify: `src/firme.js` (`controllaFile`)
- Modify: `src/routes/studio.js` (rotte in coda alla sezione "richieste", campo `firme` nella vista del lavoro e in `cosaFareLavoro`)
- Create: `views/partials/firme-studio.ejs`, incluso in `views/admin/lavoro.ejs` come sezione `#firme`
- Test: `test/firme-studio.test.js`

**Interfaces:**
- Consumes: Task 2-5.
- Produces:
  - `controllaFile(lavoro, firma) => Promise<Array<{ ...file, cambiato: boolean }>>`: impronta attuale contro quella firmata. Un file sparito vale come `cambiato: true`.
  - Rotte:
    - `POST /studio/lavori/:id/firme` (CSRF, `titolo`, `file[]` con valori `"<praticaId>|<percorso>"`, `email` facoltativa): `creaRichiesta`; se `email`, invia a ogni firmatario "Elaborati da approvare: <titolo>" con il link `<baseUrl>/area/firme`.
    - `POST /studio/lavori/:id/firme/:rid/annulla` (CSRF).
    - `POST /studio/lavori/:id/firme/:fid/rifai` (CSRF): nuova richiesta con i soli file `cambiato` ancora firmabili, titolo "<titolo originale> (aggiornati)".
    - `GET /studio/lavori/:id/firme/attestati/:fid`: scarica l'attestato se `firma.lavoro_id` coincide.
  - Vista: modulo "Chiedi approvazione" con caselle per i soli file visibili al proprietario e non sensibili (dai dati `pratiche` già passati alla vista, con `p.file[].pubblicato`), raggruppati per pratica. Elenco richieste con stato, firmatari (✓ firmato il … / in attesa), nota del problema, pulsante "Annulla". Elenco firme con attestato e, per le firme con file cambiati, l'avviso "modificato dopo l'approvazione" e il pulsante "Chiedi di nuovo".
  - `cosaFareLavoro`: voce "N richieste di approvazione da rifare o con problema segnalato" → `#firme`.

- [ ] **Step 1: Write the failing tests.**
  - `lo studio crea una richiesta da due pratiche e i proprietari ricevono l'email`: POST → redirect `#firme`; email ad Anna e Carlo con il link `/area/firme`; GET della pagina del lavoro contiene il titolo e "in attesa".
  - `il modulo non propone file privati o sensibili`: la pagina del lavoro non contiene `Procura.pdf` né `privato.pdf` tra le caselle di `#firme`.
  - `file cambiato dopo la firma: avviso e nuova richiesta solo per quel file`: dopo una firma (via `firme.firma` con `creaPdf` finto), modifica un file → la pagina mostra "modificato dopo l'approvazione"; POST `rifai` → nuova richiesta con 1 file.
  - `attestato scaricabile solo dal lavoro giusto`: GET con un `lavoro.id` diverso → 404.
  - `richiesta da rifare compare in "Da fare"`.
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/firme-studio.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** il test, poi `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Pannello: richieste di approvazione, stato delle firme, attestati e file modificati"`

### Task 8: Conservazione, eliminazioni bloccate, informativa, guida

**Files:**
- Modify: `src/firme.js` (`haFirme`, `pulisci`)
- Modify: `src/pulizia.js` (chiama `require('./firme').pulisci()`)
- Modify: `src/routes/studio.js:340` (`POST /lavori/:id/elimina`) e `:756` (`POST /clienti/:id/elimina`)
- Modify: `src/informativa.js` (`AGGIORNATA` = data del rilascio) e la vista dell'informativa (`views/area/informativa.ejs` e la pagina pubblica `/privacy`)
- Modify: `views/admin/guida.ejs` (paragrafo "Firme online degli elaborati")
- Modify: `README.md` (una riga in "Già funzionante" dell'elenco funzioni, se presente)
- Test: `test/firme-conservazione.test.js`

**Interfaces:**
- Produces:
  - `haFirme.lavoro(lavoroId) => boolean`, `haFirme.utente(utenteId) => boolean`
  - `pulisci() => number`: cancella le firme con `firmato_il` più vecchio di 10 anni, le loro righe collegate e i PDF; poi le richieste chiuse da più di 10 anni senza firme.
  - `ANNI_CONSERVAZIONE = 10`

- [ ] **Step 1: Write the failing tests.**
  - `non si elimina un lavoro con firme`: POST `/studio/lavori/:id/elimina` → il lavoro esiste ancora; il messaggio contiene "attestati".
  - `non si elimina un cliente con firme, ma si può disattivare`: POST elimina → l'utente esiste ancora; POST con `attivo` non spuntato → `attivo === 0` e la firma è intatta.
  - `lavoro e cliente senza firme si eliminano come prima`.
  - `pulizia dopo 10 anni`: una firma con `firmato_il` di 10 anni e 1 giorno fa sparisce, insieme al suo PDF; una di 9 anni resta; `require('../src/pulizia').esegui()` non tocca le firme recenti.
  - `informativa aggiornata`: il testo di `/privacy` contiene "firma" e "10 anni"; un cliente che aveva letto la versione precedente deve rileggerla (`informativa.daLeggere`).
- [ ] **Step 2: Run** `node --disable-warning=ExperimentalWarning --test test/firme-conservazione.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** Testo da aggiungere all'informativa, come bozza da far rivedere al geometra: *"Approvazione online degli elaborati. Quando approvi gli elaborati con il codice inviato alla tua email, registriamo nome, email, indirizzo IP, browser utilizzato, data e ora e l'impronta dei file approvati. Servono a provare l'approvazione (art. 6.1.b e 6.1.f GDPR) e sono conservati per 10 anni dalla firma, il termine di prescrizione ordinaria."*
- [ ] **Step 4: Run** il test, poi `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Firme: conservazione 10 anni, eliminazioni bloccate, informativa e guida aggiornate"`

### Task 9: Prova completa in locale e consegna

- [ ] **Step 1:** `npm test`. Expected: tutte le prove PASS, nessun file temporaneo rimasto.
- [ ] **Step 2:** Avvia con `POSTA_CARTELLA=./dati/posta npm run dev` e i dati di `scripts/demo.js`. Percorri il flusso: richiesta dallo studio → email salvata → firma del cliente con il codice letto dal file → attestato. Fai uno screenshot con Playwright della pagina "Da approvare" e dell'attestato, da mostrare al geometra.
- [ ] **Step 3:** `git push -u origin claude/jolly-einstein-61rzmj`. **Non** unire in `pratiche-per-sottocartella`: lo fa il geometra dopo averlo provato.
