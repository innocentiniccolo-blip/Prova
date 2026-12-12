# Sito Impresa Lorenzo Innocenti

Sito statico, senza database: basta caricare i file su un hosting qualsiasi.

## Pagine

| File | Contenuto |
|---|---|
| `index.html` | Home: logo animato, lavori, cappotto, foto, domande frequenti, chi siamo, contatti e mappa |
| `imbiancatura-interni.html` | Imbiancatura di interni |
| `tinteggiatura-facciate.html` | Tinteggiatura di facciate |
| `tinteggiatura-condomini.html` | Lavori per condomìni |
| `cappotto-termico.html` | Cappotto termico e certificazione UNI 11716 |
| `privacy.html` | Informativa privacy e cookie (esclusa da Google) |

Le altre cartelle e file:
- `stile.css` e `script.js` sono lo stile e il codice comuni;
- in `font/` ci sono i caratteri, ospitati sul sito con le loro licenze OFL;
- in `logo-parti/` ci sono i pezzi del logo animato;
- in `foto/` vanno le foto dei lavori.

## Cose da completare prima di pubblicare

- [ ] **Certificato UNI 11716**: numero e ente che l'ha rilasciato. Sono in `_strumenti/pagine/index.html` e `_strumenti/pagine/cappotto-termico.html`, dove c'è scritto "da inserire".
- [ ] **Foto dei lavori**: vedi sotto. Finché mancano, al loro posto compaiono dei riquadri "Foto in arrivo".
- [ ] **Dominio**: scriverlo in `_strumenti/genera.py` (riga `DOMINIO = ""`), poi rigenerare. Così si completano il link canonico, la sitemap e `robots.txt`.
- [ ] **Controllo dei testi tecnici**: le domande frequenti su pratiche edilizie, ponteggio, cappotto e detrazioni sono scritte in modo prudente, ma vanno lette da un tecnico.
- [ ] **Privacy**: la pagina dice che le richieste che non diventano un lavoro si cancellano entro due anni. Lorenzo deve confermare che è così, oppure si cambia il testo.

## Come aggiungere le foto

Il modo più semplice è mandarle a Claude. Se vuoi farlo da te:

1. Metti le foto in una cartella, per esempio `nuove/`.
2. Lancia `python3 _strumenti/prepara_foto.py nuove facciate`, dove l'ultima parola è il servizio: `interni`, `facciate`, `cappotto` o `condomini`. Lo script:
   - le gira nel verso giusto;
   - le rimpicciolisce;
   - toglie i dati GPS del telefono;
   - le salva in `foto/` e `foto/piccole/`.
3. Copia in `foto/foto.js` le righe che lo script stampa e scrivi in `testo` una didascalia breve, per esempio "Facciata di un condominio a Cavriglia".

Una foto può stare in più servizi: `servizio: ["facciate", "condomini"]`. La home le mostra tutte, con i filtri. Ogni pagina di servizio mostra solo le sue.

Prima di mettere una foto, chiedi al proprietario dell'edificio, soprattutto se si riconoscono la casa, persone o targhe.

## Come modificare i testi

I testi delle pagine sono in `_strumenti/pagine/`. Intestazione, menu, piè di pagina e pulsante WhatsApp sono in `_strumenti/genera.py`, scritti una volta sola per tutte le pagine. Dopo una modifica:

```
python3 _strumenti/genera.py
```

Il comando riscrive gli `.html` nella cartella principale, quindi non modificare direttamente quei file: la modifica andrebbe persa alla generazione successiva.

## Pubblicazione

1. Carica sull'hosting tutto il contenuto di questa cartella, tranne `_strumenti/` e `LEGGIMI.md`.
2. Attiva HTTPS: con Aruba e gli hosting comuni è un'opzione del pannello.
3. In [Google Search Console](https://search.google.com/search-console) aggiungi il dominio e invia `sitemap.xml`.
4. Nella scheda Google Maps dell'impresa ([link](https://maps.app.goo.gl/6QGHj2XqttyinbXr7)) inserisci l'indirizzo del sito. Controlla che nome, indirizzo e telefono siano identici a quelli del sito.
