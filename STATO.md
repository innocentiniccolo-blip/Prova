# Stato dell'area clienti

Aggiornato: 2026-12-08

Questo file riassume a che punto è il progetto. Il repository è **pubblico**: non inserire qui dati di clienti, pratiche, indirizzi di cantiere o documenti.

## Infrastruttura

- Codice: repository GitHub `Prova` (questo).
- Hosting previsto: VPS Aruba (Ubuntu Server 24.04), attivo dal 16/11/2026. Il `README.md` descrive ancora l'installazione sul QNAP: va aggiornato quando il VPS sarà operativo.
- Archivio dei lavori: cartella condivisa sul NAS QNAP, accessibile solo dallo studio.
- Sviluppo: copia locale su PC (C:) con Claude Code, pubblicazione tramite `git push` e `git pull` sul server.

## Già implementato (dal codice)

- Sito pubblico di presentazione dello studio.
- Area clienti: login con email e password, elenco dei lavori, documenti per categoria, stato e diario degli aggiornamenti.
- Pannello dello studio (`/studio`): gestione clienti e lavori, caricamento documenti, pubblicazione aggiornamenti, log di apertura dei file.
- Sicurezza di base: password con bcrypt, limite ai tentativi di login, sessioni su SQLite, protezione CSRF, controlli sui percorsi dei file.
- Test automatici sulla gestione dell'archivio.

## Da fare (dalle note di progetto, non ancora verificato nel codice)

- Cartella "Presentazione" per ogni pratica: i file in essa contenuti compaiono automaticamente nell'area clienti.
- Esclusione permanente dei documenti d'identità e di file come "CI…", "Documento…" e le procure.
- Stato della pratica con numero di protocollo e data; email al cliente solo per gli aggiornamenti di stato.
- Sezione "documenti richiesti", in cui il cliente carica i documenti richiesti.
- Sezione "sicurezza cantiere", attivabile per singolo lavoro, con dati delle imprese e date dei verbali.
- Gestione da pannello: scarto di cartelle non pubblicabili, pulsanti "Pubblica tutto" e "Nascondi tutto".
- Integrazione con il programma SAL: stato di avanzamento delle spese rispetto al computo e prospetto delle detrazioni.
- Blocco dell'account dopo 5 errori di password per un'ora, con email di avviso allo studio.
- Verifica di conformità del sito e dell'area clienti a GDPR e normativa privacy.
- Automazione della creazione di cliente e lavoro e dell'aggiornamento di stato dalle ricevute (protocolli comunali, catasto, ENEA, APE Regione).
