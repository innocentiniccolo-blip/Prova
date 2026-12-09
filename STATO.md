# Stato dell'area clienti

Aggiornato: 2026-12-09

Questo file riassume a che punto è il progetto. Il repository è **pubblico**: non inserire qui dati di clienti, pratiche, indirizzi di cantiere, password o documenti.

## Dove gira

- **Branch in produzione: `pratiche-per-sottocartella`.** A ogni push su questo branch GitHub Actions costruisce l'immagine `ghcr.io/innocentiniccolo-blip/prova:latest` (`.github/workflows/immagine-docker.yml`).
- **Server:** VPS Aruba "Area-clienti" (Ubuntu 24.04), installata con `scripts/installa-server.sh`. Ogni notte scarica da sola l'immagine `latest` e riavvia l'app: un push su questo branch arriva in produzione entro la notte successiva.
- **Container sul server:** `area-clienti` (app, porta 3000), `area-clienti-https` (Caddy, certificato HTTPS automatico), `area-clienti-antivirus` (ClamAV per i file caricati).
- **Verifica del 09/12/2026:** il codice dentro il container (`src`, `views`, `public`) è identico all'ultimo commit di questo branch (`d801bce`, 27/11/2026).
- **Dati riservati** (database SQLite, `.env`, password email) restano solo sul server e non vanno mai su GitHub.

## Sviluppo

- Copia locale su PC (C:) aperta con Claude Code, sul branch `pratiche-per-sottocartella`.
- Prima di pubblicare: `npm test`. Poi `git push`; l'aggiornamento sul server è automatico.
- Gli altri branch del repository (`claude/...`, `ccr-...`) sono vecchi o riguardano altri progetti e **non** sono in produzione. Attenzione: `ccr-64653ff0-5ae7k8` contiene un'informativa privacy al primo accesso, scritta però sul codice vecchio del 14/11: va riportata qui a mano se serve.

## Già funzionante

**Area clienti**
- Accesso con email e password, password dimenticata, email di benvenuto; blocco di 1 ora dopo 5 errori con avviso allo studio e sblocco dal pannello; chiusura della sessione dopo 30 minuti di inattività.
- Pratiche per sottocartella del lavoro, con stato, data, protocollo, tappe e documenti.
- Cartella **Presentazione**: i file compaiono da soli; documenti d'identità, procure e file con nomi sensibili sempre esclusi; i file modificati tornano privati.
- Visibilità delle cartelle decisa dallo studio (cartelle nuove private), "Nascondi tutti" per pratica, filtro "Non pubblicare", sottocartelle scartabili e ripristinabili.
- Email al cliente solo per i cambi di stato (stato, data, protocollo).
- **Documenti richiesti**: il cliente carica i file, che passano dall'antivirus e finiscono nella cartella del lavoro, con avviso email allo studio.
- Ruoli sul lavoro: proprietario, agenzia (con consenso del proprietario), impresa.
- Modelli 3D (.html) aperti in una sandbox sicura.
- Visure e planimetrie catastali più recenti pubblicate in automatico.
- Informativa privacy con riferimenti normativi, copia dei propri dati, cancellazione delle consultazioni dopo 12 mesi, niente indicizzazione.

**Pannello dello studio**
- Cruscotto con riepilogo del giorno e riquadro "Da fare" per lavoro.
- Lettura automatica delle ricevute (Comuni, SUAP/STAR, DOCFA, APE Toscana, ENEA, ASL, Genio Civile/PORTOS) con proposte di stato.
- Collegamento in sola lettura a Google Drive ("Studio Innocenti"): le nuove cartelle diventano lavori da confermare.
- **Sicurezza cantiere** attivabile per lavoro: imprese create dalla visura camerale, DURC, patente a crediti (anche via OCR), verbali, promemoria via email e WhatsApp per documenti in scadenza.
- Contabilità dello studio (notule e proforma, visibili solo allo studio).
- Fascicolo del fabbricato in PDF su carta intestata, scheda immobile, fascicolo ZIP per il rogito.
- Pulsanti Chiama e WhatsApp per clienti e imprese; guida dello studio stampabile.
- Prove automatiche, comprese le prove di attacco e di sicurezza in configurazione di produzione.

## Da fare

- Integrazione con il programma SAL: avanzamento delle spese rispetto al computo e prospetto delle detrazioni fiscali per il committente.
- Riportare su questo branch l'informativa privacy al primo accesso (vedi sopra) e completare la verifica GDPR del sito pubblico.
- Aggiornare il `README.md`, che descrive ancora soprattutto l'installazione sul QNAP.
- Sul server: applicare gli aggiornamenti di sicurezza di Ubuntu e passare all'accesso SSH con chiave invece che con password.
