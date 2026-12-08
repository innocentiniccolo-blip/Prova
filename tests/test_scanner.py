from decimal import Decimal
from pathlib import Path

from contabilita.config import Categoria, Configurazione
from contabilita.scanner import CartellaNonTrovata, scansiona_spese, trova_cartella_anno


def cfg_test(cartella_drive):
    cat = Categoria("auto_carburante", "Carburante", Decimal("20"), Decimal("40"),
                    "verificata", "Spese/Auto/Carburante")
    return Configurazione(2026, cartella_drive, cartella_drive.parent / "arch", Decimal("5164.57"), [cat])


def test_cartella_anno_mancante(tmp_path):
    cfg = cfg_test(tmp_path / "Spese 2026")
    try:
        trova_cartella_anno(cfg)
        assert False, "doveva sollevare"
    except CartellaNonTrovata as e:
        assert "Spese 2026" in str(e)


def test_classifica_per_cartella(tmp_path):
    cfg = cfg_test(tmp_path / "Spese 2026")
    d = tmp_path / "Spese 2026" / "Spese" / "Auto" / "Carburante"
    d.mkdir(parents=True)
    (d / "ricevuta.pdf").write_bytes(b"%PDF")
    voci = scansiona_spese(cfg, tmp_path / "Spese 2026")
    assert voci[0].categoria_chiave == "auto_carburante"
    assert voci[0].stato_file == "ok"


def test_cartella_sconosciuta_non_classificata(tmp_path):
    cfg = cfg_test(tmp_path / "Spese 2026")
    d = tmp_path / "Spese 2026" / "Spese" / "Altro"
    d.mkdir(parents=True)
    (d / "x.pdf").write_bytes(b"%PDF")
    voci = scansiona_spese(cfg, tmp_path / "Spese 2026")
    assert voci[0].categoria_chiave is None
    assert voci[0].stato_file == "non_classificato"


def test_file_vuoto_segnalato_come_segnaposto(tmp_path):
    cfg = cfg_test(tmp_path / "Spese 2026")
    d = tmp_path / "Spese 2026" / "Spese" / "Auto" / "Carburante"
    d.mkdir(parents=True)
    (d / "ricevuta.pdf").write_bytes(b"")
    voci = scansiona_spese(cfg, tmp_path / "Spese 2026")
    assert voci[0].stato_file == "segnaposto"


def test_file_nascosti_ignorati(tmp_path):
    cfg = cfg_test(tmp_path / "Spese 2026")
    d = tmp_path / "Spese 2026" / "Spese" / "Auto" / "Carburante"
    d.mkdir(parents=True)
    (d / "_bozza.pdf").write_bytes(b"%PDF")
    (d / ".nascosto.pdf").write_bytes(b"%PDF")
    assert scansiona_spese(cfg, tmp_path / "Spese 2026") == []
