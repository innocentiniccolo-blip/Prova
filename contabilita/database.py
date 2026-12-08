"""Archivio SQLite locale: fatture di entrata e spese classificate, con importazione idempotente."""

import sqlite3
from datetime import date
from decimal import Decimal
from pathlib import Path

from contabilita.fattura_xml import Fattura
from contabilita.scanner import VoceSpesa

SCHEMA = """
CREATE TABLE IF NOT EXISTS fatture (
    anno INTEGER NOT NULL,
    numero TEXT NOT NULL,
    data TEXT NOT NULL,
    cliente TEXT NOT NULL,
    imponibile TEXT NOT NULL,
    iva TEXT NOT NULL,
    ritenuta TEXT NOT NULL,
    contributo_cassa TEXT NOT NULL,
    contributo_integrativo TEXT NOT NULL,
    tipo_documento TEXT NOT NULL,
    file_origine TEXT NOT NULL,
    UNIQUE (anno, numero, file_origine)
);
CREATE TABLE IF NOT EXISTS spese (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    anno INTEGER NOT NULL,
    percorso_file TEXT NOT NULL UNIQUE,
    categoria_chiave TEXT,
    importo TEXT NOT NULL,
    data TEXT NOT NULL,
    descrizione TEXT NOT NULL
);
"""


class Database:
    def __init__(self, percorso: str | Path):
        self._con = sqlite3.connect(str(percorso))
        self._con.row_factory = sqlite3.Row
        self._con.executescript(SCHEMA)

    def inserisci_fattura(self, f: Fattura, anno: int) -> bool:
        cur = self._con.execute(
            """INSERT OR IGNORE INTO fatture
               (anno, numero, data, cliente, imponibile, iva, ritenuta,
                contributo_cassa, contributo_integrativo, tipo_documento, file_origine)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
            (anno, f.numero, f.data.isoformat(), f.cliente, str(f.imponibile), str(f.iva),
             str(f.ritenuta), str(f.contributo_cassa), str(f.contributo_integrativo),
             f.tipo_documento, f.file_origine),
        )
        self._con.commit()
        return cur.rowcount == 1

    def inserisci_spesa(self, voce: VoceSpesa, importo: Decimal, data: date, anno: int,
                        descrizione: str) -> bool:
        cur = self._con.execute(
            """INSERT OR IGNORE INTO spese
               (anno, percorso_file, categoria_chiave, importo, data, descrizione)
               VALUES (?,?,?,?,?,?)""",
            (anno, str(voce.file), voce.categoria_chiave, str(importo), data.isoformat(),
             descrizione),
        )
        self._con.commit()
        return cur.rowcount == 1

    def fatture(self, anno: int) -> list[Fattura]:
        righe = self._con.execute(
            "SELECT * FROM fatture WHERE anno = ? ORDER BY data, numero, file_origine", (anno,)
        ).fetchall()
        return [
            Fattura(
                numero=r["numero"],
                data=date.fromisoformat(r["data"]),
                cliente=r["cliente"],
                imponibile=Decimal(r["imponibile"]),
                iva=Decimal(r["iva"]),
                ritenuta=Decimal(r["ritenuta"]),
                contributo_cassa=Decimal(r["contributo_cassa"]),
                contributo_integrativo=Decimal(r["contributo_integrativo"]),
                tipo_documento=r["tipo_documento"],
                file_origine=r["file_origine"],
            )
            for r in righe
        ]

    def spese(self, anno: int) -> list[dict]:
        righe = self._con.execute(
            "SELECT * FROM spese WHERE anno = ? ORDER BY data, id", (anno,)
        ).fetchall()
        return [
            {
                "percorso_file": r["percorso_file"],
                "categoria_chiave": r["categoria_chiave"],
                "importo": Decimal(r["importo"]),
                "data": date.fromisoformat(r["data"]),
                "descrizione": r["descrizione"],
            }
            for r in righe
        ]

    def chiudi(self) -> None:
        self._con.close()
