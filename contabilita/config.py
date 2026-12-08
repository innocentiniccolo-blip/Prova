"""Caricamento della configurazione: anno, cartelle e categorie di spesa."""

import json
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path

STATI_VALIDI = {"verificata", "da_verificare"}


@dataclass(frozen=True)
class Categoria:
    chiave: str
    nome: str
    percentuale_deducibilita: Decimal
    percentuale_iva_detraibile: Decimal
    stato: str
    cartella: str


@dataclass(frozen=True)
class Configurazione:
    anno: int
    cartella_drive: Path
    archivio: Path
    limite_fondi_pensione: Decimal
    categorie: list[Categoria]


def carica_configurazione(cartella_config: Path, cartella_drive_base: Path | None = None) -> Configurazione:
    cartella_config = Path(cartella_config)
    dati = json.loads((cartella_config / "config.json").read_text(encoding="utf-8"))
    voci = json.loads((cartella_config / "categorie.json").read_text(encoding="utf-8"))

    anno = int(dati["anno"])
    drive_base = Path(cartella_drive_base) if cartella_drive_base else Path(dati["drive_base"])

    categorie = []
    for v in voci:
        stato = v["stato"]
        if stato not in STATI_VALIDI:
            raise ValueError(f"Stato non valido per {v['chiave']}: {stato}")
        categorie.append(Categoria(
            chiave=v["chiave"],
            nome=v["nome"],
            percentuale_deducibilita=Decimal(str(v["percentuale_deducibilita"])),
            percentuale_iva_detraibile=Decimal(str(v["percentuale_iva_detraibile"])),
            stato=stato,
            cartella=v["cartella"],
        ))

    return Configurazione(
        anno=anno,
        cartella_drive=drive_base / f"Spese {anno}",
        archivio=Path(dati["archivio"]),
        limite_fondi_pensione=Decimal(str(dati["limite_fondi_pensione"])),
        categorie=categorie,
    )
