"""Lettura delle cartelle Drive sincronizzate: entrate XML e spese per categoria."""

from dataclasses import dataclass
from pathlib import Path

from contabilita.config import Configurazione
from contabilita.fattura_xml import Fattura, FatturaNonValida, leggi_fattura


class CartellaNonTrovata(Exception):
    pass


@dataclass(frozen=True)
class VoceSpesa:
    file: Path
    categoria_chiave: str | None
    stato_file: str  # "ok", "segnaposto" oppure "non_classificato"


def trova_cartella_anno(cfg: Configurazione) -> Path:
    if not cfg.cartella_drive.is_dir():
        raise CartellaNonTrovata(
            f"Cartella '{cfg.cartella_drive.name}' non trovata in {cfg.cartella_drive.parent}. "
            "Controlla l'anno nel file di configurazione."
        )
    return cfg.cartella_drive


def _visibile(percorso: Path) -> bool:
    return not any(parte.startswith((".", "_")) for parte in percorso.parts)


def scansiona_entrate(cartella: Path) -> list[Fattura | tuple[Path, str]]:
    risultati: list[Fattura | tuple[Path, str]] = []
    for file in sorted(Path(cartella).rglob("*.xml")):
        if not _visibile(file.relative_to(cartella)):
            continue
        try:
            risultati.append(leggi_fattura(file))
        except FatturaNonValida as e:
            risultati.append((file, str(e)))
    return risultati


def _categoria_per_percorso(cfg: Configurazione, relativo: Path) -> str | None:
    migliore, lunghezza = None, -1
    for cat in cfg.categorie:
        prefisso = Path(cat.cartella)
        if relativo.parts[: len(prefisso.parts)] == prefisso.parts and len(prefisso.parts) > lunghezza:
            migliore, lunghezza = cat.chiave, len(prefisso.parts)
    return migliore


def scansiona_spese(cfg: Configurazione, cartella: Path) -> list[VoceSpesa]:
    cartella = Path(cartella)
    voci = []
    for file in sorted(cartella.rglob("*")):
        if not file.is_file():
            continue
        relativo = file.relative_to(cartella)
        if not _visibile(relativo):
            continue
        chiave = _categoria_per_percorso(cfg, relativo)
        if chiave is None:
            stato = "non_classificato"
        elif file.stat().st_size == 0:
            stato = "segnaposto"
        else:
            stato = "ok"
        voci.append(VoceSpesa(file, chiave, stato))
    return voci
