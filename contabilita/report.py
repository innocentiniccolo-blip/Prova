"""Riepilogo testuale e CSV del reddito dell'anno."""

import csv
from pathlib import Path

from contabilita.calcolo import RiepilogoAnno


def testo_riepilogo(r: RiepilogoAnno, anno: int) -> str:
    righe = [
        f"Riepilogo {anno}",
        "",
        f"Compensi                    {r.compensi:>14}",
        f"Spese inerenti              {r.spese_inerenti:>14}",
        f"Reddito professionale       {r.reddito_professionale:>14}",
        f"Contributi obbligatori      {r.contributi_obbligatori:>14}",
        f"Fondi pensione deducibili   {r.fondi_pensione_deducibili:>14}",
        f"Reddito netto               {r.reddito_netto:>14}",
        "",
        "Dettaglio spese per categoria:",
    ]
    for chiave, importo in sorted(r.dettaglio_spese.items()):
        righe.append(f"  {chiave:<26}{importo:>14}")
    return "\n".join(righe)


def scrivi_csv(r: RiepilogoAnno, percorso: Path) -> None:
    with open(percorso, "w", newline="", encoding="utf-8-sig") as f:
        scrittore = csv.writer(f, delimiter=";")
        scrittore.writerow(["voce", "importo"])
        scrittore.writerow(["compensi", r.compensi])
        scrittore.writerow(["spese_inerenti", r.spese_inerenti])
        scrittore.writerow(["reddito_professionale", r.reddito_professionale])
        scrittore.writerow(["contributi_obbligatori", r.contributi_obbligatori])
        scrittore.writerow(["fondi_pensione_deducibili", r.fondi_pensione_deducibili])
        scrittore.writerow(["reddito_netto", r.reddito_netto])
        for chiave, importo in sorted(r.dettaglio_spese.items()):
            scrittore.writerow([chiave, importo])
