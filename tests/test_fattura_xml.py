from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from contabilita.fattura_xml import FatturaNonValida, leggi_fattura

FIX = Path(__file__).parent / "fixtures"


def test_namespace_fpr12():
    f = leggi_fattura(FIX / "fattura_fpr12.xml")
    assert f.numero == "1"
    assert f.data == date(2026, 3, 1)
    assert f.imponibile == Decimal("1000.00")
    assert f.contributo_integrativo == Decimal("40.00")
    assert f.contributo_cassa == Decimal("0.00")


def test_namespace_fpa12():
    f = leggi_fattura(FIX / "fattura_fpa12.xml")
    assert f.cliente == "Comune di Esempio"
    assert f.iva == Decimal("220.00")


def test_nota_credito_negativa():
    f = leggi_fattura(FIX / "nota_credito_td04.xml")
    assert f.tipo_documento == "TD04"
    assert f.imponibile == Decimal("-200.00")


def test_xml_non_fatturapa(tmp_path):
    p = tmp_path / "x.xml"
    p.write_text("<altro/>", encoding="utf-8")
    with pytest.raises(FatturaNonValida):
        leggi_fattura(p)
