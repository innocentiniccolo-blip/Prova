"""Interfaccia grafica Tkinter: cinque passaggi in sequenza e cartiglio con il reddito netto.

Stile: carta da lucido, inchiostro blu-grigio, matita rossa solo per le segnalazioni.
Bahnschrift per titoli e numeri su Windows, con ripiego su Segoe UI.
"""

import sys
import tkinter as tk
from datetime import date
from decimal import Decimal
from pathlib import Path
from tkinter import filedialog, messagebox

from contabilita.archivio import copia_allegato
from contabilita.calcolo import calcola_anno
from contabilita.config import Configurazione, carica_configurazione
from contabilita.database import Database
from contabilita.fattura_xml import Fattura
from contabilita.report import scrivi_csv, testo_riepilogo
from contabilita.scanner import (CartellaNonTrovata, scansiona_entrate, scansiona_spese,
                                 trova_cartella_anno)

CARTA = "#E9ECE6"
INCHIOSTRO = "#1E2B38"
LINEA = "#9AA5AE"
GRAFITE = "#5E6A75"
MATITA = "#B23A2A"
FONT_TITOLO = ("Bahnschrift", 16, "bold")
FONT_TESTO = ("Segoe UI", 10)
FONT_NUMERI = ("Bahnschrift", 13)


def _cartella_config() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent / "config"
    return Path(__file__).resolve().parent.parent / "config"


def _cartella_dati() -> Path:
    base = Path(sys.executable).parent if getattr(sys, "frozen", False) else Path.cwd()
    cartella = base / "dati"
    cartella.mkdir(exist_ok=True)
    return cartella


class App(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("Contabilità geometra")
        self.configure(bg=CARTA)
        self.geometry("1000x640")
        self.minsize(860, 520)

        self.cfg: Configurazione = carica_configurazione(_cartella_config())
        self.db = Database(_cartella_dati() / "contabilita.sqlite")

        self._costruisci()
        self._mostra_messaggio("Scegli un passaggio a sinistra. Inizia dalla configurazione.")

    def _costruisci(self) -> None:
        intestazione = tk.Frame(self, bg=CARTA)
        intestazione.pack(fill="x", padx=28, pady=(18, 10))
        tk.Label(intestazione, text="Contabilità geometra", font=FONT_TITOLO,
                 bg=CARTA, fg=INCHIOSTRO).pack(side="left")
        self.etichetta_anno = tk.Label(intestazione, text=f"Anno {self.cfg.anno}",
                                       font=FONT_TESTO, bg=CARTA, fg=GRAFITE)
        self.etichetta_anno.pack(side="right")
        tk.Frame(self, bg=LINEA, height=1).pack(fill="x")

        corpo = tk.Frame(self, bg=CARTA)
        corpo.pack(fill="both", expand=True)

        colonna = tk.Frame(corpo, bg=CARTA, width=230)
        colonna.pack(side="left", fill="y", padx=(0, 1))
        colonna.pack_propagate(False)
        tk.Frame(corpo, bg=LINEA, width=1).pack(side="left", fill="y")

        passi = [
            ("Configura", self.configura),
            ("Importa entrate", self.importa_entrate),
            ("Importa spese", self.importa_spese),
            ("Calcola", self.calcola),
            ("Esporta CSV", self.esporta),
        ]
        for n, (testo, comando) in enumerate(passi, start=1):
            riga = tk.Frame(colonna, bg=CARTA)
            riga.pack(fill="x", pady=2)
            tk.Label(riga, text=str(n), width=2, font=FONT_NUMERI,
                     bg=CARTA, fg=GRAFITE).pack(side="left", padx=(18, 6), pady=8)
            tk.Button(riga, text=testo, command=comando, relief="flat", bd=0,
                      bg=CARTA, fg=INCHIOSTRO, activebackground="#DCE1DA",
                      activeforeground=INCHIOSTRO, anchor="w", font=FONT_TESTO,
                      cursor="hand2").pack(side="left", fill="x", expand=True, padx=(0, 12))

        self.area = tk.Text(corpo, wrap="word", bg=CARTA, fg=INCHIOSTRO, font=FONT_TESTO,
                            relief="flat", bd=0, padx=28, pady=22, highlightthickness=0)
        self.area.pack(side="left", fill="both", expand=True)
        self.area.tag_configure("segnalazione", foreground=MATITA)
        self.area.configure(state="disabled")

        versamenti = tk.Frame(self, bg=CARTA)
        versamenti.pack(fill="x", padx=28, pady=(6, 0))
        tk.Label(versamenti, text="Contributi obbligatori (Inarcassa)", font=FONT_TESTO,
                 bg=CARTA, fg=INCHIOSTRO).pack(side="left")
        self.campo_contributi = tk.Entry(versamenti, width=12, justify="right", font=FONT_TESTO,
                                         relief="flat", highlightthickness=1,
                                         highlightbackground=LINEA)
        self.campo_contributi.insert(0, "0,00")
        self.campo_contributi.pack(side="left", padx=(8, 28))
        tk.Label(versamenti, text="Fondi pensione versati", font=FONT_TESTO,
                 bg=CARTA, fg=INCHIOSTRO).pack(side="left")
        self.campo_fondi = tk.Entry(versamenti, width=12, justify="right", font=FONT_TESTO,
                                    relief="flat", highlightthickness=1,
                                    highlightbackground=LINEA)
        self.campo_fondi.insert(0, "0,00")
        self.campo_fondi.pack(side="left", padx=8)

        cartiglio = tk.Frame(self, bg=CARTA)
        cartiglio.pack(fill="x")
        tk.Frame(cartiglio, bg=INCHIOSTRO, height=2).pack(fill="x")
        self.valori = {}
        for chiave, etichetta in [("compensi", "Compensi"), ("spese", "Spese inerenti"),
                                  ("deduzioni", "Deduzioni"), ("netto", "Reddito netto")]:
            blocco = tk.Frame(cartiglio, bg=CARTA)
            blocco.pack(side="left", fill="x", expand=True, padx=20, pady=10)
            tk.Label(blocco, text=etichetta, font=FONT_TESTO, bg=CARTA, fg=GRAFITE).pack(anchor="w")
            colore = MATITA if chiave == "netto" else INCHIOSTRO
            etichetta_valore = tk.Label(blocco, text="0,00", font=FONT_NUMERI, bg=CARTA, fg=colore)
            etichetta_valore.pack(anchor="e")
            self.valori[chiave] = etichetta_valore

    def _scrivi(self, testo: str, segnalazione: bool = False) -> None:
        self.area.configure(state="normal")
        self.area.delete("1.0", "end")
        self.area.insert("end", testo, ("segnalazione",) if segnalazione else ())
        self.area.configure(state="disabled")

    def _mostra_messaggio(self, testo: str, segnalazione: bool = False) -> None:
        self._scrivi(testo, segnalazione)

    def _aggiorna_cartiglio(self, r) -> None:
        self.valori["compensi"].configure(text=f"{r.compensi:,.2f}")
        self.valori["spese"].configure(text=f"{r.spese_inerenti:,.2f}")
        self.valori["deduzioni"].configure(
            text=f"{r.contributi_obbligatori + r.fondi_pensione_deducibili:,.2f}")
        self.valori["netto"].configure(text=f"{r.reddito_netto:,.2f}")

    def configura(self) -> None:
        try:
            trova_cartella_anno(self.cfg)
            self._mostra_messaggio(
                f"Cartella Spese {self.cfg.anno} trovata.\n"
                f"Archivio: {self.cfg.archivio}\n"
                "Per cambiare anno, modifica config/config.json e riavvia il programma.")
        except CartellaNonTrovata as e:
            self._mostra_messaggio(str(e), segnalazione=True)

    def importa_entrate(self) -> None:
        try:
            cartella = trova_cartella_anno(self.cfg) / "Entrate"
        except CartellaNonTrovata as e:
            self._mostra_messaggio(str(e), segnalazione=True)
            return
        risultati = scansiona_entrate(cartella)
        nuove, scartate = 0, []
        for r in risultati:
            if isinstance(r, Fattura):
                if self.db.inserisci_fattura(r, self.cfg.anno):
                    nuove += 1
            else:
                scartate.append(f"{r[0].name}: {r[1]}")
        testo = f"Entrate importate: {nuove} nuove su {len(risultati)} file letti."
        if scartate:
            testo += "\n\nDa controllare:\n" + "\n".join(scartate)
        self._mostra_messaggio(testo, segnalazione=bool(scartate))

    def importa_spese(self) -> None:
        try:
            cartella = trova_cartella_anno(self.cfg)
        except CartellaNonTrovata as e:
            self._mostra_messaggio(str(e), segnalazione=True)
            return
        voci = scansiona_spese(self.cfg, cartella)
        da_controllare = [v for v in voci if v.stato_file != "ok"]
        copiate = 0
        for v in voci:
            if v.stato_file != "ok":
                continue
            copia_allegato(v, self.cfg)
            copiate += 1
        testo = f"Allegati archiviati: {copiate} su {len(voci)} file trovati."
        if da_controllare:
            testo += "\n\nDa controllare:\n" + "\n".join(
                f"{v.file.name} ({v.stato_file})" for v in da_controllare)
        self._mostra_messaggio(testo, segnalazione=bool(da_controllare))

    def _importi_versamenti(self) -> tuple[Decimal, Decimal]:
        def leggi(campo: tk.Entry) -> Decimal:
            return Decimal(campo.get().replace(".", "").replace(",", ".") or "0")
        return leggi(self.campo_contributi), leggi(self.campo_fondi)

    def calcola(self) -> None:
        try:
            contributi, fondi = self._importi_versamenti()
        except Exception:
            self._mostra_messaggio("Controlla gli importi dei versamenti: usa solo numeri, "
                                   "con la virgola per i decimali.", segnalazione=True)
            return
        fatture = self.db.fatture(self.cfg.anno)
        spese = self.db.spese(self.cfg.anno)
        r = calcola_anno(self.cfg, fatture, spese, contributi, fondi)
        self._aggiorna_cartiglio(r)
        self._mostra_messaggio(testo_riepilogo(r, self.cfg.anno))

    def esporta(self) -> None:
        try:
            contributi, fondi = self._importi_versamenti()
        except Exception:
            self._mostra_messaggio("Controlla gli importi dei versamenti.", segnalazione=True)
            return
        fatture = self.db.fatture(self.cfg.anno)
        spese = self.db.spese(self.cfg.anno)
        r = calcola_anno(self.cfg, fatture, spese, contributi, fondi)
        percorso = filedialog.asksaveasfilename(
            defaultextension=".csv", initialfile=f"riepilogo_{self.cfg.anno}.csv",
            filetypes=[("CSV", "*.csv")])
        if not percorso:
            return
        scrivi_csv(r, Path(percorso))
        messagebox.showinfo("Esportazione", f"Riepilogo salvato:\n{percorso}")


def avvia() -> None:
    App().mainloop()
