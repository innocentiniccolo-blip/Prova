from decimal import Decimal
from pathlib import Path

from contabilita.calcolo import RiepilogoAnno
from contabilita.report import scrivi_csv, testo_riepilogo


def riepilogo():
    return RiepilogoAnno(Decimal("10000.00"), Decimal("200.00"), Decimal("80.00"),
                         Decimal("9800.00"), Decimal("3000.00"), Decimal("6000.00"),
                         Decimal("5164.57"), Decimal("1635.43"),
                         {"auto_carburante": Decimal("200.00")})


def test_testo_contiene_reddito_netto():
    assert "1635.43" in testo_riepilogo(riepilogo(), 2026)


def test_csv_scritto(tmp_path):
    p = tmp_path / "r.csv"
    scrivi_csv(riepilogo(), p)
    assert "auto_carburante" in p.read_text(encoding="utf-8-sig")
