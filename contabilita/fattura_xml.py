"""Lettura delle fatture elettroniche FatturaPA (XML di Aruba Fatture)."""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
import xml.etree.ElementTree as ET


class FatturaNonValida(Exception):
    pass


@dataclass(frozen=True)
class Fattura:
    numero: str
    data: date
    cliente: str
    imponibile: Decimal
    iva: Decimal
    ritenuta: Decimal
    contributo_cassa: Decimal
    contributo_integrativo: Decimal
    tipo_documento: str
    file_origine: str


def _locale(tag: str) -> str:
    return tag.split("}")[-1]


def _trova(radice: ET.Element, *percorso: str) -> ET.Element | None:
    nodo = radice
    for nome in percorso:
        nodo = next((c for c in nodo if _locale(c.tag) == nome), None)
        if nodo is None:
            return None
    return nodo


def _testo(radice: ET.Element, *percorso: str, default: str | None = None) -> str | None:
    nodo = _trova(radice, *percorso)
    if nodo is None or nodo.text is None:
        return default
    return nodo.text.strip()


def _importo(valore: str | None) -> Decimal:
    if valore is None:
        return Decimal("0.00")
    return Decimal(valore).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def leggi_fattura(percorso: Path) -> Fattura:
    percorso = Path(percorso)
    try:
        radice = ET.parse(percorso).getroot()
    except ET.ParseError as e:
        raise FatturaNonValida(f"XML non leggibile: {percorso.name}") from e

    if _locale(radice.tag) != "FatturaElettronica":
        raise FatturaNonValida(f"Non è una fattura FatturaPA: {percorso.name}")

    doc = ("FatturaElettronicaBody", "DatiGenerali", "DatiGeneraliDocumento")
    riepilogo = ("FatturaElettronicaBody", "DatiBeniServizi", "DatiRiepilogo")

    cliente = _testo(radice, "FatturaElettronicaHeader", "CessionarioCommittente",
                     "DatiAnagrafici", "Anagrafica", "Denominazione", default="")

    return Fattura(
        numero=_testo(radice, *doc, "Numero", default=""),
        data=date.fromisoformat(_testo(radice, *doc, "Data")),
        cliente=cliente,
        imponibile=_importo(_testo(radice, *riepilogo, "ImponibileImporto")),
        iva=_importo(_testo(radice, *riepilogo, "Imposta")),
        ritenuta=_importo(_testo(radice, "FatturaElettronicaBody", "DatiGenerali",
                                 "DatiGeneraliDocumento", "DatiRitenuta", "ImportoRitenuta")),
        contributo_cassa=Decimal("0.00"),
        contributo_integrativo=_importo(_testo(radice, *doc, "DatiCassaPrevidenziale",
                                               "ImportoContributoCassa")),
        tipo_documento=_testo(radice, *doc, "TipoDocumento", default=""),
        file_origine=percorso.name,
    )
