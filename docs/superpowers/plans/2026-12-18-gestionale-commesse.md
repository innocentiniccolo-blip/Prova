# Gestionale commesse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web app locale (Windows, LAN) per una ditta edile: commesse, import fatture Aruba con abbinamento riga→cantiere, ore e costo dipendenti, costi generali ripartiti, subappaltatori, crediti edilizi, dashboard con grafici, guida.

**Architecture:** Express 5 + EJS server-rendered, SQLite via `node:sqlite` in `gestionale-commesse/dati/gestionale.sqlite`. Tutti i numeri economici passano da un unico "registro movimenti" (`src/calcoli.js`) che genera voci `{data, mese, commessa_id|null, categoria, importo}` da fatture, ore, spese, costi generali ripartiti; dashboard e schede commessa sono raggruppamenti di quel registro.

**Tech Stack:** Node ≥ 22.13, express, ejs, express-session (store SQLite), multer (upload in memoria), bcryptjs, adm-zip, fast-xml-parser, chart.js (servito in locale). Test: `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-18-gestionale-commesse-design.md`

## Global Constraints
- Cartella `gestionale-commesse/`, indipendente dal sito dello studio.
- Importi al netto IVA (imponibile); note di credito (TD04, TD08) con segno negativo.
- Nessuna risorsa da CDN: tutto servito in locale (funziona senza internet).
- Server in ascolto su `0.0.0.0`, porta default 3100 (`PORTA`), stampa gli indirizzi LAN all'avvio.
- Interfaccia e testi in italiano; formati `€ 1.234,56` e date `gg/mm/aaaa`.
- `avvia.bat` installa le dipendenze al primo avvio e apre il browser.

## Review Focus
- ZIP Aruba con zip annidati, file non-fattura (metadati `_MT_`, PDF) → ignorati senza bloccare l'import (test in Task 2).
- P7M codificati base64 o con contenuto BER a lunghezza indefinita/spezzato → XML estratto intero (test Task 2).
- Parola chiave che compare in due commesse ("roma" vs "via roma") → vince la più lunga; parità → riga in coda, non assegnata a caso (test Task 3).
- Stesso zip importato due volte → nessun duplicato, conteggio "già presenti" (test Task 3).
- Costo generale con base zero (nessuna ora nel periodo) → ripiego su parti uguali; nessuna commessa nel periodo → resta "non ripartito" visibile in dashboard (test Task 4).

---

### Task 1: Scheletro app, DB, login
**Files:** Create `gestionale-commesse/{package.json,avvia.bat,.gitignore,src/server.js,src/app.js,src/db.js,src/session-store.js,src/formato.js,src/routes/auth.js,views/partials/*,views/login.ejs,views/primo-avvio.ejs,public/css/app.css}`; Test `test/auth.test.js`
**Interfaces:** Produces `apriDb(file: string) -> DatabaseSync` (schema completo, `:memory:` ok); `creaApp({db}) -> express.App`; `formato.euro(n)`, `formato.data(iso)`, `formato.num(n)`.
- [ ] Test: GET `/` senza utenti → redirect `/primo-avvio`; dopo creazione utente, login errato → 401, corretto → redirect `/`.
- [ ] Implementare schema (tabelle: utenti, sessioni, impostazioni, commesse, varianti, spese, fornitori, fatture, righe, assegnazioni, dipendenti, ore, conguagli, costi_generali, quote_manuali, contratti_sub, pagamenti_sub, crediti, utilizzi_f24) e auth.
- [ ] Test verdi, commit.

### Task 2: Lettura file Aruba
**Files:** Create `src/import/p7m.js`, `src/import/fatturapa.js`, `src/import/zip.js`; Test `test/import-file.test.js`
**Interfaces:** `estraiXmlDaP7m(buf: Buffer) -> Buffer`; `leggiFatturaPA(xml: string) -> {cedente:{piva,cf,denominazione}, cessionario:{...}, documenti:[{tipo,numero,data,causale,imponibile,iva,totale,righe:[{numero,descrizione,quantita,prezzo,importo,aliquota,ddt}]}]}`; `estraiFile(nome, buf) -> [{nome, xml}]` (zip ricorsivi, .xml, .p7m; ignora `_MT_` e altri).
- [ ] Test: p7m firmato con openssl (DER e `-stream`), p7m base64; XML con 2 righe e DatiDDT con RiferimentoNumeroLinea → `ddt` valorizzato; TD04 → importi negativi; zip annidato con PDF e metadato → solo fatture.
- [ ] Implementare (parser DER minimale con lunghezza indefinita; fast-xml-parser con removeNSPrefix, array forzati per DettaglioLinee/FatturaElettronicaBody/DatiDDT).
- [ ] Test verdi, commit.

### Task 3: Import nel DB e abbinamento
**Files:** Create `src/import/abbina.js`, `src/import/importa.js`; Test `test/abbina.test.js`
**Interfaces:** `normalizza(s)`; `trovaCommessa(testo, commesse:[{id,stato,parole}]) -> id|null`; `abbinaRighe(righe, causale, commesse) -> [{commessa_id|null, origine:'parola'|'ddt'|'causale'|null}]`; `importaFile(db, [{nome,xml}]) -> {importate, duplicate, scartate:[{nome,motivo}], righe_assegnate, righe_in_coda}`; `riabbina(db) -> n`.
- [ ] Test: parola più lunga vince; parità tra commesse → null; propagazione dopo intestazione DDT; nuova DDT senza match interrompe propagazione; righe con stesso ddt ereditano; fallback causale; doppio import → duplicate=1; direzione da P.IVA ditta; fornitore creato automaticamente.
- [ ] Implementare; commit.

### Task 4: Registro movimenti e calcoli
**Files:** Create `src/calcoli.js`; Test `test/calcoli.test.js`
**Interfaces:** `movimenti(db) -> [{data, mese, commessa_id, categoria:'materiali'|'subappalti'|'manodopera'|'spese'|'generali'|'ricavi', importo, fonte}]`; `riepilogoCommesse(db, {anno?}) -> [{...commessa, ricavo_previsto, fatturato, costi:{per categoria}, costi_totali, utile_previsto, utile_reale, avanzamento}]`; `dashboard(db, {vista:'anno'|'commesse', anno}) -> {kpi, mensile, torte}`; `statoCrediti(db, anno) -> [...]`; `spalmaSuMesi(importo, da, a) -> {mese: importo}`.
- [ ] Test: manodopera ore×tariffa; con conguaglio il costo reale si divide per ore; generali per ore/ricavi/costi_diretti/parti_uguali/manuale; base zero → parti uguali; nessuna commessa → commessa_id null; spalmatura su mesi; crediti: rata, usato, perso, residuo.
- [ ] Implementare; commit.

### Task 5: Pagine (UI) e dashboard
**Files:** Create `src/routes/{dashboard,commesse,fatture,ore,generali,subappalti,crediti,impostazioni,guida}.js`, viste corrispondenti, `public/js/grafici.js`; Test `test/pagine.test.js`
- [ ] Test smoke: ogni pagina risponde 200 da loggato; creazione commessa via POST; upload zip esempio → coda.
- [ ] Implementare; commit.

### Task 6: Dati di esempio, guida, README, verifica visiva
**Files:** Create `src/esempio.js`, `esempi/fatture-esempio.zip` (generato da script), `views/guida.ejs`, `gestionale-commesse/README.md`
- [ ] Carica/cancella dati di esempio da Impostazioni; screenshot Playwright della dashboard; push.
