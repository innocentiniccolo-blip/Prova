from decimal import Decimal
from pathlib import Path

from contabilita.archivio import copia_allegato
from contabilita.config import Configurazione
from contabilita.scanner import VoceSpesa


def test_copia_e_non_duplica(tmp_path):
    src = tmp_path / "src" / "ricevuta.pdf"
    src.parent.mkdir()
    src.write_bytes(b"%PDF-1")
    cfg = Configurazione(2026, tmp_path, tmp_path / "arch", Decimal("5164.57"), [])
    voce = VoceSpesa(src, "catasto", "ok")
    dest1 = copia_allegato(voce, cfg)
    dest2 = copia_allegato(voce, cfg)
    assert dest1 == dest2
    assert dest1.read_bytes() == b"%PDF-1"
    assert dest1.parent == tmp_path / "arch" / "2026" / "catasto"


def test_nome_uguale_contenuto_diverso_non_sovrascrive(tmp_path):
    cfg = Configurazione(2026, tmp_path, tmp_path / "arch", Decimal("5164.57"), [])
    a = tmp_path / "a" / "ricevuta.pdf"
    b = tmp_path / "b" / "ricevuta.pdf"
    a.parent.mkdir()
    b.parent.mkdir()
    a.write_bytes(b"uno")
    b.write_bytes(b"due")
    dest_a = copia_allegato(VoceSpesa(a, "catasto", "ok"), cfg)
    dest_b = copia_allegato(VoceSpesa(b, "catasto", "ok"), cfg)
    assert dest_a != dest_b
    assert dest_a.read_bytes() == b"uno"
    assert dest_b.read_bytes() == b"due"


def test_non_classificato_va_in_cartella_dedicata(tmp_path):
    src = tmp_path / "x.pdf"
    src.write_bytes(b"%PDF")
    cfg = Configurazione(2026, tmp_path, tmp_path / "arch", Decimal("5164.57"), [])
    dest = copia_allegato(VoceSpesa(src, None, "non_classificato"), cfg)
    assert dest.parent == tmp_path / "arch" / "2026" / "non_classificato"
