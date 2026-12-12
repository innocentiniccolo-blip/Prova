#!/usr/bin/env python3
"""Prepara le foto dei lavori per il sito.

Per ogni foto della cartella indicata:
  - la gira nel verso giusto (come la mostra il telefono);
  - la salva in foto/ larga al massimo 1600 px e in foto/piccole/ larga 640 px;
  - toglie tutti i dati nascosti (EXIF), compresa la posizione GPS del telefono;
  - stampa la riga da incollare in foto/foto.js.

Uso:
  python3 _strumenti/prepara_foto.py CARTELLA_CON_LE_FOTO [servizio]
  servizio: interni, facciate, cappotto o condomini (si può cambiare dopo in foto.js)
"""
import re
import sys
import unicodedata
from pathlib import Path

from PIL import Image, ImageOps

SITO = Path(__file__).resolve().parent.parent
GRANDE, PICCOLA = 1600, 640
ESTENSIONI = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}


def nome_pulito(testo):
    testo = unicodedata.normalize("NFKD", testo).encode("ascii", "ignore").decode()
    testo = re.sub(r"[^a-zA-Z0-9]+", "-", testo).strip("-").lower()
    return testo or "foto"


def salva(img, larghezza, destinazione):
    copia = img.copy()
    copia.thumbnail((larghezza, larghezza * 2), Image.LANCZOS)
    copia.save(destinazione, "JPEG", quality=82, optimize=True, progressive=True)


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    origine = Path(sys.argv[1])
    servizio = sys.argv[2] if len(sys.argv) > 2 else "facciate"
    (SITO / "foto" / "piccole").mkdir(parents=True, exist_ok=True)
    righe = []
    for file in sorted(origine.iterdir()):
        if file.suffix.lower() not in ESTENSIONI:
            continue
        try:
            img = Image.open(file)
        except Exception as errore:  # HEIC senza il modulo adatto, file rovinati, ...
            print(f"salto {file.name}: {errore}")
            continue
        img = ImageOps.exif_transpose(img).convert("RGB")  # verso giusto, poi niente EXIF
        nome = nome_pulito(file.stem) + ".jpg"
        salva(img, GRANDE, SITO / "foto" / nome)
        salva(img, PICCOLA, SITO / "foto" / "piccole" / nome)
        righe.append(f'  {{ file: "{nome}", testo: "", servizio: "{servizio}" }},')
        print("pronta", nome)
    print("\nRighe da aggiungere in foto/foto.js (scrivere la didascalia in testo):\n")
    print("\n".join(righe))


if __name__ == "__main__":
    main()
