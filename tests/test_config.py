from decimal import Decimal
from pathlib import Path

from contabilita.config import carica_configurazione


def test_carica_anno_e_categorie(tmp_path):
    (tmp_path / "config.json").write_text(
        '{"anno": 2026, "drive_base": "G:/Il mio Drive", "archivio": "D:/Archivio",'
        ' "limite_fondi_pensione": "5164.57"}', encoding="utf-8")
    (tmp_path / "categorie.json").write_text(
        '[{"chiave": "auto_carburante", "nome": "Carburante", "cartella": "Spese/Auto/Carburante",'
        ' "percentuale_deducibilita": "20", "percentuale_iva_detraibile": "40", "stato": "verificata"}]',
        encoding="utf-8")
    cfg = carica_configurazione(tmp_path)
    assert cfg.anno == 2026
    assert cfg.limite_fondi_pensione == Decimal("5164.57")
    assert cfg.categorie[0].percentuale_deducibilita == Decimal("20")
    assert cfg.cartella_drive == Path("G:/Il mio Drive") / "Spese 2026"
