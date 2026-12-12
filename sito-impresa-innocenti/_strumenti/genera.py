#!/usr/bin/env python3
"""Genera le pagine del sito dalla cartella _strumenti/pagine.

Ogni file in pagine/ contiene:
  - in cima un commento con titolo, descrizione e voce di menu attiva;
  - eventuali blocchi <script type="application/ld+json"> (finiscono nell'<head>);
  - il contenuto della pagina (quello che va dentro <main>).

Intestazione, menu, piè di pagina, pulsante WhatsApp e visore delle foto
sono scritti qui una volta sola, così sono uguali in tutte le pagine.

Uso:  python3 _strumenti/genera.py
"""
import re
from pathlib import Path

SITO = Path(__file__).resolve().parent.parent
PAGINE = Path(__file__).resolve().parent / "pagine"

# Quando il sito avrà un dominio, scriverlo qui (es. "https://www.imbiancatureinnocenti.it")
DOMINIO = ""

MENU = [
    ("imbiancatura-interni.html", "Interni"),
    ("tinteggiatura-facciate.html", "Facciate"),
    ("tinteggiatura-condomini.html", "Condomìni"),
    ("cappotto-termico.html", "Cappotto termico"),
    ("index.html#foto", "Foto"),
    ("index.html#contatti", "Contatti"),
]

WHATSAPP_ICONA = (
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.04 2a9.9 9.9 0 0 0-8.5 15'
    '.02L2 22l5.12-1.5A9.93 9.93 0 1 0 12.04 2Zm0 18.13a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.04.89.9-2.96-.2-.'
    '31a8.2 8.2 0 1 1 6.83 3.71Zm4.5-6.14c-.25-.12-1.46-.72-1.69-.8-.23-.08-.39-.12-.56.12-.16.25-.64.8-.78.'
    '97-.14.16-.29.18-.53.06a6.7 6.7 0 0 1-3.32-2.9c-.25-.43.25-.4.71-1.33.08-.16.04-.3-.02-.43-.06-.12-.56-'
    '1.34-.76-1.84-.2-.48-.4-.41-.56-.42h-.47a.9.9 0 0 0-.66.31 2.77 2.77 0 0 0-.86 2.06 4.8 4.8 0 0 0 1.01 '
    '2.56 11 11 0 0 0 4.21 3.72c1.57.68 2.19.74 2.97.62.48-.07 1.46-.6 1.67-1.18.2-.58.2-1.07.14-1.18-.06-.1'
    '-.22-.16-.47-.28Z"/></svg>'
)


def intestazione(attiva):
    voci = []
    for href, nome in MENU:
        corrente = ' aria-current="page"' if href == attiva else ""
        voci.append(f'        <li><a href="{href}"{corrente}>{nome}</a></li>')
    voci = "\n".join(voci)
    return f'''<header class="top">
  <div class="wrap">
    <a class="brand" href="index.html">
      <img src="marchio-piccolo.png" alt="" width="28" height="52">
      <div><b>Impresa Lorenzo Innocenti</b><span>Colore e isolamento in edilizia</span></div>
    </a>
    <button type="button" class="menu-btn" aria-expanded="false" aria-controls="menu">Menu</button>
    <nav id="menu" aria-label="Pagine del sito">
      <ul>
{voci}
      </ul>
    </nav>
    <a class="tel-top" href="tel:+393356305679">335 630 5679</a>
  </div>
</header>'''


PIEDE = f'''<footer>
  <div class="wrap">
    <div>
      <h2>Impresa Lorenzo Innocenti</h2>
      <p>Colore e isolamento in edilizia, dal 1987</p>
      <p>Via delle Case Nuove 20<br>52026 Castelfranco Piandiscò (AR)</p>
      <p><a href="https://maps.app.goo.gl/6QGHj2XqttyinbXr7" target="_blank" rel="noopener">Come arrivare (Google Maps)</a></p>
    </div>
    <div>
      <h2>Lavori</h2>
      <ul>
        <li><a href="imbiancatura-interni.html">Imbiancatura interni</a></li>
        <li><a href="tinteggiatura-facciate.html">Tinteggiatura facciate</a></li>
        <li><a href="tinteggiatura-condomini.html">Lavori per condomìni</a></li>
        <li><a href="cappotto-termico.html">Cappotto termico</a></li>
      </ul>
    </div>
    <div>
      <h2>Contatti</h2>
      <ul>
        <li><a href="tel:+393356305679">335 630 5679</a></li>
        <li><a href="https://wa.me/393356305679">WhatsApp</a></li>
        <li><a href="mailto:lorenzo-innocenti@hotmail.it">lorenzo-innocenti@hotmail.it</a></li>
      </ul>
    </div>
    <div class="legale">
      <p>Lorenzo Innocenti, P.IVA 04082430481</p>
      <p><a href="privacy.html">Privacy e cookie</a></p>
    </div>
  </div>
</footer>

<a class="whatsapp" href="https://wa.me/393356305679?text=Buongiorno%2C%20vorrei%20un%20preventivo%20per%20" aria-label="Scrivi su WhatsApp al 335 630 5679">{WHATSAPP_ICONA}<span>WhatsApp</span></a>

<dialog class="lightbox" id="lightbox" aria-label="Foto ingrandita">
  <figure><img src="" alt=""><figcaption></figcaption></figure>
  <div class="comandi">
    <button type="button" class="prec">Precedente</button>
    <button type="button" class="chiudi">Chiudi</button>
    <button type="button" class="succ">Successiva</button>
  </div>
</dialog>

<script src="foto/foto.js"></script>
<script src="script.js"></script>'''


def leggi(file):
    testo = file.read_text(encoding="utf-8")
    m = re.match(r"\s*<!--(.*?)-->\s*", testo, re.S)
    meta = {}
    for riga in m.group(1).strip().splitlines():
        chiave, valore = riga.split(":", 1)
        meta[chiave.strip()] = valore.strip()
    resto = testo[m.end():]
    blocchi = re.findall(r'<script type="application/ld\+json">.*?</script>\n?', resto, re.S)
    for b in blocchi:
        resto = resto.replace(b, "", 1)
    return meta, "".join(blocchi).strip(), resto.strip("\n")


def pagina(nome, meta, ld, corpo):
    url = f"{DOMINIO}/{'' if nome == 'index.html' else nome}" if DOMINIO else ""
    canonico = (
        f'<link rel="canonical" href="{url}">\n<meta property="og:url" content="{url}">\n'
        if url
        else "<!-- Quando c'è il dominio, scriverlo in _strumenti/genera.py (DOMINIO) e rigenerare: qui comparirà il link canonico. -->\n"
    )
    immagine = f"{DOMINIO}/logo-condivisione.jpg" if DOMINIO else "logo-condivisione.jpg"
    robots = meta.get("robots", "index, follow")
    return f'''<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{meta["titolo"]}</title>
<meta name="description" content="{meta["descrizione"]}">
<meta name="robots" content="{robots}">
<meta name="geo.region" content="IT-AR">
<meta name="geo.placename" content="Castelfranco Piandiscò">
{canonico}<link rel="icon" href="marchio-piccolo.png">
<link rel="apple-touch-icon" href="marchio-piccolo.png">
<meta name="theme-color" content="#0E7B3F">
<meta property="og:type" content="website">
<meta property="og:locale" content="it_IT">
<meta property="og:site_name" content="Impresa Lorenzo Innocenti">
<meta property="og:title" content="{meta.get("og", meta["titolo"])}">
<meta property="og:description" content="{meta["descrizione"]}">
<meta property="og:image" content="{immagine}">
<meta name="twitter:card" content="summary">
<link rel="preload" href="font/fraunces-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="font/nunito-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="stile.css">
{ld}
</head>
<body>

{intestazione(meta.get("menu", ""))}

<main>
{corpo}
</main>

{PIEDE}
</body>
</html>
'''


def main():
    nomi = []
    for file in sorted(PAGINE.glob("*.html")):
        meta, ld, corpo = leggi(file)
        (SITO / file.name).write_text(pagina(file.name, meta, ld, corpo), encoding="utf-8")
        if meta.get("robots", "index") .startswith("index"):
            nomi.append(file.name)
        print("scritta", file.name)
    # sitemap
    base = DOMINIO or "https://www.DOMINIO.it"
    righe = "\n".join(
        f"  <url><loc>{base}/{'' if n == 'index.html' else n}</loc></url>" for n in sorted(nomi, key=lambda n: n != "index.html")
    )
    avviso = "" if DOMINIO else "<!-- Scrivere il dominio in _strumenti/genera.py (DOMINIO) e rigenerare prima di inviarla a Google Search Console -->\n"
    (SITO / "sitemap.xml").write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n{avviso}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{righe}\n</urlset>\n',
        encoding="utf-8",
    )
    riga_sitemap = f"Sitemap: {DOMINIO}/sitemap.xml" if DOMINIO else "# Quando il sito ha un dominio, scriverlo in _strumenti/genera.py e rigenerare.\n# Sitemap: https://www.DOMINIO.it/sitemap.xml"
    (SITO / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /_strumenti/\n\n{riga_sitemap}\n", encoding="utf-8")
    print("scritte sitemap.xml e robots.txt")


if __name__ == "__main__":
    main()
