"""Copia degli allegati nell'archivio locale, per anno e categoria."""

import hashlib
import shutil
from pathlib import Path

from contabilita.config import Configurazione
from contabilita.scanner import VoceSpesa


def _sha256(percorso: Path) -> str:
    return hashlib.sha256(percorso.read_bytes()).hexdigest()


def copia_allegato(voce: VoceSpesa, cfg: Configurazione) -> Path:
    cartella = cfg.archivio / str(cfg.anno) / (voce.categoria_chiave or "non_classificato")
    cartella.mkdir(parents=True, exist_ok=True)
    origine_hash = _sha256(voce.file)

    destinazione = cartella / voce.file.name
    contatore = 2
    while destinazione.exists():
        if _sha256(destinazione) == origine_hash:
            return destinazione
        destinazione = cartella / f"{voce.file.stem}_{contatore}{voce.file.suffix}"
        contatore += 1

    shutil.copy2(voce.file, destinazione)
    return destinazione
