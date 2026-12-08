from datetime import date
from decimal import Decimal
from pathlib import Path

from contabilita.database import Database
from contabilita.fattura_xml import Fattura
from contabilita.scanner import VoceSpesa


def fattura_esempio():
    return Fattura("1", date(2026, 3, 1), "Cliente", Decimal("1000.00"),
                   Decimal("220.00"), Decimal("0"), Decimal("0.00"), Decimal("40.00"),
                   "TD01", "f1.xml")


def test_fattura_non_duplicata():
    db = Database(":memory:")
    assert db.inserisci_fattura(fattura_esempio(), 2026) is True
    assert db.inserisci_fattura(fattura_esempio(), 2026) is False
    assert len(db.fatture(2026)) == 1


def test_importi_come_decimal():
    db = Database(":memory:")
    db.inserisci_fattura(fattura_esempio(), 2026)
    assert db.fatture(2026)[0].imponibile == Decimal("1000.00")


def test_spesa_non_duplicata_per_percorso():
    db = Database(":memory:")
    voce = VoceSpesa(Path("/x/ricevuta.pdf"), "telefonia", "ok")
    db.inserisci_spesa(voce, Decimal("50.00"), date(2026, 4, 1), 2026, "ricarica")
    db.inserisci_spesa(voce, Decimal("50.00"), date(2026, 4, 1), 2026, "ricarica")
    assert len(db.spese(2026)) == 1
    assert db.spese(2026)[0]["importo"] == Decimal("50.00")
