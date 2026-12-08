"""Calcolo del reddito nell'ordine: compensi, spese inerenti, deduzioni."""

from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

from contabilita.config import Configurazione
from contabilita.fattura_xml import Fattura

CENT = Decimal("0.01")


def _q(valore: Decimal) -> Decimal:
    return valore.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class RiepilogoAnno:
    compensi: Decimal
    spese_inerenti: Decimal
    iva_detraibile: Decimal
    reddito_professionale: Decimal
    contributi_obbligatori: Decimal
    fondi_pensione: Decimal
    fondi_pensione_deducibili: Decimal
    reddito_netto: Decimal
    dettaglio_spese: dict[str, Decimal] = field(default_factory=dict)


def calcola_anno(cfg: Configurazione, fatture: list[Fattura], spese: list[dict],
                 contributi_obbligatori: Decimal, fondi_pensione: Decimal) -> RiepilogoAnno:
    # 1. Compensi: imponibili delle fatture (note di credito già negative).
    #    Il contributo integrativo è partita di giro: escluso da entrambi i lati.
    compensi = _q(sum((f.imponibile for f in fatture), Decimal("0")))

    # 2. Spese inerenti per categoria. Importo = costo al netto di IVA (vedi Ruling).
    categorie = {c.chiave: c for c in cfg.categorie}
    dettaglio: dict[str, Decimal] = {}
    for s in spese:
        cat = categorie.get(s["categoria_chiave"])
        if cat is None or cat.stato != "verificata":
            continue
        quota = s["importo"] * cat.percentuale_deducibilita / Decimal("100")
        dettaglio[cat.chiave] = _q(dettaglio.get(cat.chiave, Decimal("0")) + quota)
    spese_inerenti = _q(sum(dettaglio.values(), Decimal("0")))
    iva_detraibile = Decimal("0.00")

    reddito_professionale = _q(compensi - spese_inerenti)

    # 3. Deduzioni dal reddito complessivo.
    fondi_deducibili = _q(min(fondi_pensione, cfg.limite_fondi_pensione))
    contributi = _q(contributi_obbligatori)
    reddito_netto = _q(reddito_professionale - contributi - fondi_deducibili)

    return RiepilogoAnno(
        compensi=compensi,
        spese_inerenti=spese_inerenti,
        iva_detraibile=iva_detraibile,
        reddito_professionale=reddito_professionale,
        contributi_obbligatori=contributi,
        fondi_pensione=_q(fondi_pensione),
        fondi_pensione_deducibili=fondi_deducibili,
        reddito_netto=reddito_netto,
        dettaglio_spese=dettaglio,
    )
