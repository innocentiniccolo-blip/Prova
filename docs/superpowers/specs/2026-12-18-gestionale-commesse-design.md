# Gestionale commesse – ditta di imbiancatura e muratura (design)

## Perché
Una ditta edile (cliente dello studio) vuole sapere quanto guadagna su ogni cantiere e nell'anno:
oggi i costi (bolle/fatture fornitori, ore operai, subappalti, costi generali) non sono attribuiti alle commesse.

## Utenti e ambiente
- 1-2 persone in ufficio, con login. Gli operai non accedono.
- Gira su un PC Windows (Node ≥ 22.13, `avvia.bat`); il secondo PC lo apre via browser in rete LAN.
- Cartella separata `gestionale-commesse/` nel repository: non tocca il sito dello studio.

## Approcci considerati
1. **Web app locale Node + Express + EJS + SQLite (`node:sqlite`)** – scelto: stesso stack del sito esistente, multiutente in LAN, un solo file DB da salvare.
2. Electron desktop – scartato: condivisione in rete scomoda.
3. Foglio Excel con macro – scartato: non regge l'abbinamento automatico righe → cantiere.

## Funzioni
- **Dashboard**: selettore "anno in corso / commesse in corso". Commesse attive, preventivi approvati, costi mensili raggruppati (barre impilate per tipo), utile previsto commesse attive, utile reale da inizio anno (fatturato − costi). Torte: costi per tipo e per commessa.
- **Commesse**: codice, cliente, indirizzo, parole chiave di abbinamento, preventivo + varianti, stato (preventivo, attiva, chiusa, persa), date. Dettaglio con costi per voce, fatture emesse, margine.
- **Import Aruba**: ZIP (anche annidati) con XML FatturaPA e `.p7m` (firma CAdES estratta). Ricevute ed emesse riconosciute confrontando la P.IVA della ditta. Abbinamento riga per riga sulle parole chiave; un riferimento DDT/bolla vale anche per le righe successive senza match; righe senza match → coda "Da assegnare" (assegnazione manuale, divisione o a costi generali). Deduplica per P.IVA emittente + numero + data. Fatture emesse: abbinate alla commessa come le bolle (anche a livello documento).
- **Dipendenti e ore**: costo orario per dipendente; griglia settimanale ore × commessa; conguaglio mensile col costo reale del cedolino ripartito in proporzione alle ore.
- **Costi generali**: voce, importo, periodo (da-a), metodo scelto e modificabile in qualsiasi momento: ore, ricavi, costi diretti, parti uguali tra commesse attive nel periodo, percentuali manuali. Anche righe di fattura possono diventare costi generali.
- **Subappaltatori**: anagrafica (P.IVA per abbinare le loro fatture), scadenza DURC con avviso; contratti per commessa (pattuito, fatturato, residuo); registro pagamenti e da pagare.
- **Crediti edilizi**: tipo (Superbonus, 50%, 65%, sismabonus, barriere 75%, altro), anno di prima rata, importo, numero rate, commessa/cliente; utilizzi F24 per anno; residuo e avviso rata dell'anno non ancora usata.
- **Guida** in-app + istruzioni installazione/backup Windows nel README.

## Regole
- Importi al netto IVA (imponibile). IVA visibile solo nel dettaglio fattura.
- Dati di esempio caricabili/cancellabili.

## Lasciato al costruttore
Struttura del codice, grafici (Chart.js locale, niente CDN), stile grafico, test.
