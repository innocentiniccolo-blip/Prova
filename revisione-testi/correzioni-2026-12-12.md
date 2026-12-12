# Modifiche del 12/12/2026: testi e animazioni del sito

Cartella pronta da caricare: `sito-geometrainnocenti-2026-12-12.zip`. Parte dalla versione del 10/12, che **non era ancora online**: il sito pubblicato oggi corrisponde alla versione del 09/12. Caricando questa versione vanno online anche le modifiche del 10/12 su privacy, cookie e banner del consenso.

## Modifiche

| # | Modifica | Perché | File |
|---|---|---|---|
| 1 | Riscritti i 7 articoli delle Notizie: stessi fatti, date, numeri e fonti, scritti in modo più diretto. Un'unica voce (io e tu) al posto del passaggio tra "tu", "voi" e "noi". Tolte le frasi che annunciano invece di dire ("Ecco le novità", "Facciamo chiarezza", "La vera novità"), le contrapposizioni costruite e le etichette in testa a ogni voce. | Revisione con la skill Humanizer. | tutti i `notizia-*.html` |
| 2 | Aree idonee: la legge è pubblicata. Riquadro di aggiornamento con L.R. 3 dicembre 2026, n. 35 e BURT n. 69 del 9 dicembre; nuova fonte Rinnovabili.it. | Il testo diceva che non era ancora pubblicata. | `notizia-aree-idonee-rinnovabili-toscana.html` |
| 3 | Docfa: proroga delle credenziali Sister al 31 luglio 2027 per alcune categorie di utenti; nuova fonte Edotto. | Il testo dava il 31 dicembre 2026 per tutti. | `notizia-docfa-pregeo-web-catasto-online.html` |
| 4 | Case Green e cappotto: "detrazioni confermate" diventa "previste dal disegno di legge di Bilancio". | La Legge di Bilancio 2027 non è ancora approvata. | `notizia-direttiva-case-green-a-che-punto-siamo.html`, `notizia-cappotto-termico-etics-uni-11716.html` |
| 5 | Cambi d'uso: aggiunto che i cambi d'uso verticali del Salva Casa sono ammessi nelle zone A, B e C del D.M. 1444/1968. | Limite importante per chi vuole comprare un fondo da trasformare. | `notizia-cambi-destinazione-uso-toscana-sentenza-61-2026.html` |
| 6 | Nuovo titolo dell'articolo sul cappotto: "perché scegliere un sistema certificato e posatori qualificati". Cambiano titolo nella pagina, dati strutturati, briciole di pane ed elenco Notizie; indirizzo e `<title>` restano uguali. | "Fanno la differenza" è un'espressione fatta. | `notizia-cappotto-termico-etics-uni-11716.html`, `notizie.html` |
| 7 | Homepage: sottotitolo senza "Competenza e rigore tecnico"; primo punto dello studio "Rilievi in proprio" al posto del terzo "unico referente"; introduzione dei servizi in prima persona; sezione area clienti con occhiello "Area clienti" e titolo "Le tue pratiche, consultabili online"; tolto "ogni due settimane". | Frasi generiche e ripetizioni; promessa non confermata dalle date degli articoli. | `index.html` |
| 8 | Servizi: CILA solo per la manutenzione straordinaria non strutturale; tolleranze attribuite solo al Salva Casa; ristrutturazioni in seconda persona; catasto senza lineetta, con Docfa e Pregeo; SIERT per l'APE; paragrafo sui rilievi riscritto. | Precisione tecnica e voce unica. | `servizi.html` |
| 9 | Notizie: tolto "ogni due settimane"; anteprime di aree idonee, cappotto e Case Green allineate agli articoli; "guida ai bonus edilizi" al posto di "guida alle detrazioni fiscali". | Coerenza con gli articoli e con il menu. | `notizie.html` |
| 10 | Normativa: introduzione più precisa; Salva Casa con "convertito con L. 105/2024" e senza etichetta "Importante"; descrizione del D.P.R. 380/2001 più asciutta; riferimento alla L.R. 35/2026. | Precisione e coerenza con gli articoli. | `normativa.html` |
| 11 | Bonus edilizi: "così da garantire il corretto accesso alle detrazioni" diventa "così la pratica è completa e rispetta le scadenze"; introduzione più asciutta. | Un tecnico non può garantire la detrazione. | `detrazioni.html` |
| 12 | Privacy: "forma cifrata (hash)" diventa "forma non reversibile (hash)"; ultimo aggiornamento 12 dicembre 2026. | L'hash non è una cifratura. | `privacy-policy.html` |
| 13 | `lastmod` 2026-12-12 in sitemap per le 13 pagine cambiate; `dateModified` e "Articolo aggiornato al" al 12 dicembre negli articoli con correzioni di contenuto o nuovo titolo (aree idonee, Docfa, cappotto, cambi d'uso, Case Green). | Coerenza con le modifiche. | `sitemap.xml`, articoli |

| 14 | Pulsante WhatsApp: tolta l'onda che si ripeteva all'infinito intorno al pulsante; al passaggio del mouse il pulsante si alza di 2 px con un'ombra più marcata invece di ingrandirsi. | Un'animazione continua distrae dalla lettura e fa sembrare il sito un modello preconfezionato. | `stile.css` |
| 15 | Logo: il punto cade senza rimbalzo, con la stessa curva di movimento delle altre parti del logo. | Movimento più sobrio e coerente. | `stile.css` |

`stile.css` è cambiato, quindi in tutte le 15 pagine `stile.css?v=20261210` diventa `stile.css?v=20261212`, così i browser scaricano il foglio di stile nuovo. I file JavaScript non sono cambiati e restano a `?v=20261210`.

## Da verificare prima della pubblicazione

- **Credenziali Sister:** le fonti non concordano su chi rientri nella proroga al 31 luglio 2027 (professionisti, privati o consultazione con profilo B). Il testo rimanda al sito dell'Agenzia; se vuoi essere più preciso, controlla il provvedimento.
- **Aree idonee:** estremi della legge (L.R. 35/2026, BURT n. 69 del 9/12) presi da fonti di settore; conviene un controllo sul BURT.
- **Primo punto della sezione "Lo studio" in homepage:** "Rilievi in proprio, con strumentazione laser" è preso dalla pagina Servizi. Se preferisci un altro punto, va cambiato in `index.html`.
- Restano valide le verifiche della versione del 10/12 (cookie di sessione dell'area clienti, conservazione GA4, pixel nelle email, misure di sicurezza dichiarate).

## Dopo il caricamento

1. Carica tutta la cartella: sono cambiati il foglio di stile, tutte le pagine e la sitemap, più i file della versione del 10/12 non ancora pubblicati.
2. Apri il sito in incognito e controlla homepage, un articolo e il banner dei cookie.
3. Quando la Legge di Bilancio 2027 sarà in Gazzetta, vanno aggiornati la tabella di `detrazioni.html` e gli articoli sui bonus, sul cappotto, sulle aree idonee e su Case Green.
