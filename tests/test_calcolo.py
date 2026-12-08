from datetime import date
from decimal import Decimal
from pathlib import Path

from contabilita.calcolo import calcola_anno
from contabilita.config import Categoria, Configurazione
from contabilita.fattura_xml import Fattura


def cfg():
    cats = [Categoria("auto_carburante", "Carburante", Decimal("20"), Decimal("40"),
                      "verificata", "Spese/Auto/Carburante")]
    return Configurazione(2026, Path("."), Path("."), Decimal("5164.57"), cats)


def test_ordine_di_calcolo():
    f = Fattura("1", date(2026, 1, 1), "C", Decimal("10000.00"), Decimal("2200.00"),
                Decimal("0"), Decimal("0.00"), Decimal("400.00"), "TD01", "a.xml")
    spese = [{"categoria_chiave": "auto_carburante", "importo": Decimal("1000.00")}]
    r = calcola_anno(cfg(), [f], spese, Decimal("3000.00"), Decimal("6000.00"))
    assert r.spese_inerenti == Decimal("200.00")          # 20% di 1000
    assert r.reddito_professionale == Decimal("9800.00")  # 10000 - 200
    assert r.fondi_pensione_deducibili == Decimal("5164.57")
    assert r.reddito_netto == Decimal("9800.00") - Decimal("3000.00") - Decimal("5164.57")
