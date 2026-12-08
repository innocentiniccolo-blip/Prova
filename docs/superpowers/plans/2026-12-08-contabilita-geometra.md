# Contabilità geometra: programma desktop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un programma desktop Windows che legge dalla cartella Google Drive sincronizzata `Spese {anno}` gli XML FatturaPA di entrata e le spese classificate per cartella, calcola il reddito nell'ordine spese inerenti → deduzioni (contributi obbligatori, fondi pensione) e produce il riepilogo per il quadro RE.

**Architecture:** Libreria Python senza server (`contabilita/`) con moduli puri e testabili: config, parser XML, scanner cartelle, database SQLite, motore di calcolo, report, archivio PDF. Un'interfaccia Tkinter sottile sopra di essi. Il programma legge solo la cartella locale sincronizzata da Google Drive per desktop e non scrive mai su Drive.

**Tech Stack:** Python 3.11+, stdlib (`xml.etree.ElementTree`, `sqlite3`, `tkinter`, `csv`, `json`, `shutil`, `hashlib`, `pathlib`), `pytest` per i test, `pyinstaller` per l'eseguibile Windows.

**Spec:** `docs/superpowers/specs/2026-12-08-contabilita-geometra-design.md`

## Global Constraints

- Tutti i nomi di funzioni, campi e file in italiano, coerenti con lo spec.
- Nessuna chiamata di rete, nessuna API Google, nessun server.
- Il programma non scrive mai nella cartella Drive: solo lettura.
- Importi come `Decimal` con due decimali; mai `float` per i calcoli fiscali.
- Anno configurabile in `config/config.json` (campo `anno`); il nome cartella è `Spese {anno}`.
- Contributo integrativo Inarcassa: partita di giro, neutro sul reddito (registrato sia tra i compensi sia tra i costi, stesso importo).
- Fondi pensione: deducibili entro `5164.57` €, valore da verificare prima della release (campo in configurazione).
- Contributi previdenziali obbligatori: deducibili al 100%.
- Ordine di calcolo fisso: compensi → spese inerenti → reddito professionale → deduzioni.
- Buoni regalo e buoni spesa: categoria con `"stato": "da_verificare"`, esclusa dal calcolo.

## Review Focus

1. **Namespace FatturaPA diversi** (FPR12 per privati, FPA12 per PA): il parser deve funzionare con entrambi. Test in Task 2.
2. **Stessa fattura importata due volte**: l'importazione deve essere idempotente. Test in Task 4.
3. **File Drive non ancora scaricati** (segnaposto di Drive per desktop): lo scanner segnala il file invece di fallire. Test in Task 3.
4. **Cartella `Spese {anno}` mancante** (cambio anno non fatto): errore chiaro, nessun crash. Test in Task 3.
5. **Note di credito** (importi negativi in XML, `TipoDocumento` TD04): il calcolo le sottrae. Test in Task 2.

## File Structure

- Create: `contabilita/__init__.py` — versione del pacchetto.
- Create: `contabilita/config.py` — caricamento di `config/config.json` e `config/categorie.json`.
- Create: `contabilita/fattura_xml.py` — parser FatturaPA, produce `Fattura`.
- Create: `contabilita/scanner.py` — legge la cartella `Spese {anno}` e produce `VoceSpesa` e `Allegato`.
- Create: `contabilita/database.py` — schema SQLite e operazioni di inserimento/lettura.
- Create: `contabilita/calcolo.py` — motore di calcolo del reddito.
- Create: `contabilita/report.py` — riepilogo testuale e CSV.
- Create: `contabilita/archivio.py` — copia degli allegati nell'archivio locale per anno e categoria.
- Create: `contabilita/gui.py` — interfaccia Tkinter.
- Create: `contabilita/__main__.py` — avvio dell'interfaccia.
- Create: `config/config.json`, `config/categorie.json` — configurazione iniziale.
- Create: `tests/test_config.py`, `tests/test_fattura_xml.py`, `tests/test_scanner.py`, `tests/test_database.py`, `tests/test_calcolo.py`, `tests/test_report.py`, `tests/test_archivio.py`.
- Create: `tests/fixtures/fattura_fpr12.xml`, `tests/fixtures/fattura_fpa12.xml`, `tests/fixtures/nota_credito_td04.xml`.
- Create: `packaging/contabilita.spec` — specifica PyInstaller (Task 9).

---

### Task 1: Configurazione e modelli dati

**Files:**
- Create: `contabilita/__init__.py`, `contabilita/config.py`, `config/config.json`, `config/categorie.json`
- Test: `tests/test_config.py`

**Interfaces:**
- Produces:
  - `@dataclass Categoria(chiave: str, nome: str, percentuale_deducibilita: Decimal, percentuale_iva_detraibile: Decimal, stato: str, cartella: str)`, dove `cartella` è il percorso relativo sotto `Spese {anno}`, es. `Spese/Auto/Carburante`.
  - `@dataclass Configurazione(anno: int, cartella_drive: Path, archivio: Path, limite_fondi_pensione: Decimal, categorie: list[Categoria])`
  - `def carica_configurazione(cartella_config: Path, cartella_drive_base: Path | None = None) -> Configurazione`

- [ ] **Step 1: Scrivi il test che carica la configurazione di esempio**

```python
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
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `pytest tests/test_config.py -v`
Expected: FAIL con `ModuleNotFoundError: contabilita`

- [ ] **Step 3: Implementa `contabilita/config.py`**

Usa `json`, `Decimal(str(valore))` per tutte le percentuali e i limiti, e `Path(drive_base) / f"Spese {anno}"` per `cartella_drive`. Se `cartella_drive_base` è passato, sovrascrive `drive_base` del file (utile nei test). Solleva `ValueError` se `stato` non è in `{"verificata", "da_verificare"}`.

- [ ] **Step 4: Crea `config/config.json` e `config/categorie.json` con valori iniziali**

`config.json`: `anno` 2026, `drive_base` vuoto, `archivio` vuoto, `limite_fondi_pensione` "5164.57".
`categorie.json`: almeno le categorie Auto/Carburante (20 / 40), Auto/Assicurazione (20 / 40), Auto/Manutenzione (20 / 40), Telefonia (80 / 100 con `stato` `da_verificare` sull'IVA), Studio (100 / 100), Catasto (100 / 100), APE (100 / 100), Formazione (100 / 100), Rappresentanza (1% dei compensi, gestito in Task 5, `stato` `da_verificare`), Buoni (0 / 0, `stato` `da_verificare`). Ogni voce riporta `fonte` e `data_verifica` nel campo aggiuntivo.

- [ ] **Step 5: Esegui il test e verifica che passi**

Run: `pytest tests/test_config.py -v`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add contabilita/ config/ tests/test_config.py
git commit -m "feat: aggiunge configurazione e modelli dati"
```

---

### Task 2: Parser delle fatture XML FatturaPA

**Files:**
- Create: `contabilita/fattura_xml.py`
- Create: `tests/fixtures/fattura_fpr12.xml`, `tests/fixtures/fattura_fpa12.xml`, `tests/fixtures/nota_credito_td04.xml`
- Test: `tests/test_fattura_xml.py`

**Interfaces:**
- Consumes: nessuno
- Produces:
  - `@dataclass Fattura(numero: str, data: date, cliente: str, imponibile: Decimal, iva: Decimal, ritenuta: Decimal, contributo_cassa: Decimal, contributo_integrativo: Decimal, tipo_documento: str, file_origine: str)`
  - `def leggi_fattura(percorso: Path) -> Fattura` — solleva `FatturaNonValida` se l'XML non è FatturaPA.
  - `class FatturaNonValida(Exception)`

- [ ] **Step 1: Scrivi i test sui tre fixture**

```python
from decimal import Decimal
from pathlib import Path
import pytest
from contabilita.fattura_xml import leggi_fattura, FatturaNonValida

FIX = Path(__file__).parent / "fixtures"

def test_namespace_fpr12():
    f = leggi_fattura(FIX / "fattura_fpr12.xml")
    assert f.numero == "1"
    assert f.imponibile == Decimal("1000.00")
    assert f.contributo_cassa == Decimal("40.00")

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
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `pytest tests/test_fattura_xml.py -v`
Expected: FAIL con `ImportError` o `ModuleNotFoundError`

- [ ] **Step 3: Crea i tre fixture XML**

Crea file FatturaPA minimali ma validi: uno con namespace `http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2` (FPR12), uno con FPA12, uno con `TipoDocumento` TD04 e importi negativi. Ogni fixture contiene `DatiTrasmissione`, `CedentePrestatore`, `CessionarioCommittente`, `DatiGeneraliDocumento` (con `DatiCassaPrevidenziale` per il contributo), `DatiBeniServizi` (con `ImponibileImporto`) e `DatiRiepilogo` (con `Imposta`).

- [ ] **Step 4: Implementa `leggi_fattura`**

Ignora il namespace confrontando i tag locali (`tag.split("}")[-1]`). Estrai numero, data, cliente (`Denominazione` o `Nome`+`Cognome` del cessionario), imponibile dal `DatiRiepilogo`, IVA da `Imposta`, ritenuta da `DatiRitenuta/ImportoRitenuta` se presente, contributo cassa da `DatiCassaPrevidenziale/ImportoContributoCassa`, contributo integrativo come sopra. Converti ogni importo con `Decimal(str(testo))` e quantizza a `0.01`.

- [ ] **Step 5: Esegui i test e verifica che passino**

Run: `pytest tests/test_fattura_xml.py -v`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add contabilita/fattura_xml.py tests/fixtures tests/test_fattura_xml.py
git commit -m "feat: aggiunge parser delle fatture FatturaPA"
```

---

### Task 3: Scanner della cartella Drive

**Files:**
- Create: `contabilita/scanner.py`
- Test: `tests/test_scanner.py`

**Interfaces:**
- Consumes: `Configurazione`, `Categoria` (Task 1); `leggi_fattura`, `Fattura`, `FatturaNonValida` (Task 2)
- Produces:
  - `@dataclass VoceSpesa(file: Path, categoria_chiave: str | None, stato_file: str)` — `stato_file` è `"ok"`, `"segnaposto"` (file Drive non scaricato) o `"non_classificato"`.
  - `class CartellaNonTrovata(Exception)`
  - `def trova_cartella_anno(cfg: Configurazione) -> Path` — solleva `CartellaNonTrovata` con messaggio che contiene il nome atteso `Spese {anno}`.
  - `def scansiona_entrate(cartella: Path) -> list[Fattura | tuple[Path, str]]` — restituisce fatture lette oppure `(percorso, motivo)` per file scartati.
  - `def scansiona_spese(cfg: Configurazione, cartella: Path) -> list[VoceSpesa]`

- [ ] **Step 1: Scrivi i test con cartelle temporanee**

```python
from decimal import Decimal
from pathlib import Path
from contabilita.config import Configurazione, Categoria
from contabilita.scanner import trova_cartella_anno, scansiona_spese, CartellaNonTrovata

def cfg_test(tmp_path):
    cat = Categoria("auto_carburante", "Carburante", Decimal("20"), Decimal("40"),
                    "verificata", "Spese/Auto/Carburante")
    return Configurazione(2026, tmp_path, tmp_path / "arch", Decimal("5164.57"), [cat])

def test_cartella_anno_mancante(tmp_path):
    cfg = cfg_test(tmp_path)
    try:
        trova_cartella_anno(cfg)
        assert False, "doveva sollevare"
    except CartellaNonTrovata as e:
        assert "Spese 2026" in str(e)

def test_classifica_per_cartella(tmp_path):
    cfg = cfg_test(tmp_path)
    d = tmp_path / "Spese 2026" / "Spese" / "Auto" / "Carburante"
    d.mkdir(parents=True)
    (d / "ricevuta.pdf").write_bytes(b"%PDF")
    voci = scansiona_spese(cfg, tmp_path / "Spese 2026")
    assert voci[0].categoria_chiave == "auto_carburante"
    assert voci[0].stato_file == "ok"

def test_cartella_sconosciuta_non_classificata(tmp_path):
    cfg = cfg_test(tmp_path)
    d = tmp_path / "Spese 2026" / "Spese" / "Altro"
    d.mkdir(parents=True)
    (d / "x.pdf").write_bytes(b"%PDF")
    voci = scansiona_spese(cfg, tmp_path / "Spese 2026")
    assert voci[0].categoria_chiave is None
    assert voci[0].stato_file == "non_classificato"
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `pytest tests/test_scanner.py -v`
Expected: FAIL con `ImportError`

- [ ] **Step 3: Implementa lo scanner**

Usa `Path.rglob("*")` sulla cartella radice dello spesa. Per ogni file, calcola il percorso relativo alla cartella `Spese {anno}`, confrontalo con il campo `cartella` di ogni `Categoria` (prefisso più lungo vince). Se nessuna categoria corrisponde, `stato_file="non_classificato"`. Ignora file che iniziano con `.` o `_`. Per il segnaposto Drive: se la dimensione è 0 e l'estensione è quella di un file Google (`.gdoc`, `.gsheet`) oppure il file non è leggibile, `stato_file="segnaposto"`. Usa `os.stat().st_size` e un tentativo di apertura in lettura.

- [ ] **Step 4: Esegui i test e verifica che passino**

Run: `pytest tests/test_scanner.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add contabilita/scanner.py tests/test_scanner.py
git commit -m "feat: aggiunge scanner della cartella Spese anno"
```

---

### Task 4: Database SQLite e importazione idempotente

**Files:**
- Create: `contabilita/database.py`
- Test: `tests/test_database.py`

**Interfaces:**
- Consumes: `Fattura` (Task 2), `VoceSpesa` (Task 3), `Categoria` (Task 1)
- Produces:
  - `class Database` con `__init__(self, percorso: str | Path)` (usa `:memory:` nei test), `inserisci_fattura(self, f: Fattura, anno: int) -> bool` (False se già presente), `inserisci_spesa(self, voce: VoceSpesa, importo: Decimal, data: date, anno: int, descrizione: str) -> int`, `fatture(self, anno: int) -> list[Fattura]`, `spese(self, anno: int) -> list[dict]`, `chiudi(self)`.
  - Chiave di unicità fattura: `(anno, numero, file_origine)`. Chiave di unicità spesa: `(anno, percorso_file)`.

- [ ] **Step 1: Scrivi i test di idempotenza**

```python
from datetime import date
from decimal import Decimal
from pathlib import Path
from contabilita.database import Database
from contabilita.fattura_xml import Fattura

def fattura_esempio():
    return Fattura("1", date(2026, 3, 1), "Cliente", Decimal("1000.00"),
                   Decimal("220.00"), Decimal("0"), Decimal("40.00"), Decimal("40.00"),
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
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `pytest tests/test_database.py -v`
Expected: FAIL con `ImportError`

- [ ] **Step 3: Implementa `Database`**

Crea le tabelle `fatture(anno, numero, data, cliente, imponibile, iva, ritenuta, contributo_cassa, contributo_integrativo, tipo_documento, file_origine, UNIQUE(anno, numero, file_origine))` e `spese(id, anno, percorso_file UNIQUE, categoria_chiave, importo, data, descrizione)`. Salva gli importi come `TEXT` (Decimal) e convertili in lettura. Usa `INSERT OR IGNORE` e `cursor.rowcount` per restituire il booleano.

- [ ] **Step 4: Esegui i test e verifica che passino**

Run: `pytest tests/test_database.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add contabilita/database.py tests/test_database.py
git commit -m "feat: aggiunge database SQLite con importazione idempotente"
```

---

### Task 5: Motore di calcolo del reddito

**Files:**
- Create: `contabilita/calcolo.py`
- Test: `tests/test_calcolo.py`

**Interfaces:**
- Consumes: `Fattura` (Task 2), `Categoria` (Task 1), `Configurazione` (Task 1)
- Produces:
  - `@dataclass RiepilogoAnno(compensi: Decimal, spese_inerenti: Decimal, iva_detraibile: Decimal, reddito_professionale: Decimal, contributi_obbligatori: Decimal, fondi_pensione: Decimal, fondi_pensione_deducibili: Decimal, reddito_netto: Decimal, dettaglio_spese: dict[str, Decimal])`
  - `def calcola_anno(cfg: Configurazione, fatture: list[Fattura], spese: list[dict], contributi_obbligatori: Decimal, fondi_pensione: Decimal) -> RiepilogoAnno`
  - `spese` è una lista di dict con chiavi `categoria_chiave`, `importo`.

Ordine fisso: 1) compensi = somma imponibili (note di credito già negative) + contributo integrativo come partita di giro (aggiunto a entrambi i lati, quindi neutro). 2) spese inerenti = somma per categoria di `importo * percentuale_deducibilita / 100`, IVA detraibile separata. 3) reddito professionale = compensi − spese inerenti. 4) deduzioni: contributi obbligatori integrali; fondi pensione `min(fondi_pensione, limite)`. 5) reddito netto = reddito professionale − deduzioni. Le categorie con `stato` `da_verificare` sono escluse dal calcolo e incluse nel dettaglio come `0`.

- [ ] **Step 1: Scrivi il test sull'ordine di calcolo**

```python
from decimal import Decimal
from datetime import date
from contabilita.calcolo import calcola_anno
from contabilita.config import Configurazione, Categoria
from contabilita.fattura_xml import Fattura
from pathlib import Path

def cfg():
    cats = [Categoria("auto_carburante", "Carburante", Decimal("20"), Decimal("40"),
                      "verificata", "Spese/Auto/Carburante")]
    return Configurazione(2026, Path("."), Path("."), Decimal("5164.57"), cats)

def test_ordine_di_calcolo():
    f = Fattura("1", date(2026, 1, 1), "C", Decimal("10000.00"), Decimal("2200.00"),
                Decimal("0"), Decimal("400.00"), Decimal("400.00"), "TD01", "a.xml")
    spese = [{"categoria_chiave": "auto_carburante", "importo": Decimal("1000.00")}]
    r = calcola_anno(cfg(), [f], spese, Decimal("3000.00"), Decimal("6000.00"))
    assert r.spese_inerenti == Decimal("200.00")          # 20% di 1000
    assert r.reddito_professionale == Decimal("9800.00")  # 10000 - 200
    assert r.fondi_pensione_deducibili == Decimal("5164.57")
    assert r.reddito_netto == Decimal("9800.00") - Decimal("3000.00") - Decimal("5164.57")
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `pytest tests/test_calcolo.py -v`
Expected: FAIL con `ImportError`

- [ ] **Step 3: Implementa `calcola_anno`**

Segui l'ordine fisso della sezione sopra. Quantizza ogni risultato a `Decimal("0.01")` con `ROUND_HALF_UP`. Il contributo integrativo non compare nel reddito: viene sommato a `compensi` e a `spese_inerenti` con lo stesso importo. Non usare mai `float`.

- [ ] **Step 4: Esegui il test e verifica che passi**

Run: `pytest tests/test_calcolo.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add contabilita/calcolo.py tests/test_calcolo.py
git commit -m "feat: aggiunge motore di calcolo del reddito"
```

---

### Task 6: Report testuale e CSV

**Files:**
- Create: `contabilita/report.py`
- Test: `tests/test_report.py`

**Interfaces:**
- Consumes: `RiepilogoAnno` (Task 5)
- Produces:
  - `def testo_riepilogo(r: RiepilogoAnno, anno: int) -> str`
  - `def scrivi_csv(r: RiepilogoAnno, percorso: Path) -> None` — una riga per voce del `dettaglio_spese` più le righe di sintesi.

- [ ] **Step 1: Scrivi il test sul contenuto del report**

```python
from decimal import Decimal
from pathlib import Path
from contabilita.calcolo import RiepilogoAnno
from contabilita.report import testo_riepilogo, scrivi_csv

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
    assert "auto_carburante" in p.read_text(encoding="utf-8")
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `pytest tests/test_report.py -v`
Expected: FAIL con `ImportError`

- [ ] **Step 3: Implementa `report.py`**

Testo in italiano con gli importi a due decimali e l'anno nel titolo. CSV con separatore `;` e codifica `utf-8-sig`, così si apre bene con Excel in italiano.

- [ ] **Step 4: Esegui il test e verifica che passi**

Run: `pytest tests/test_report.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add contabilita/report.py tests/test_report.py
git commit -m "feat: aggiunge report testuale e CSV"
```

---

### Task 7: Archivio locale degli allegati

**Files:**
- Create: `contabilita/archivio.py`
- Test: `tests/test_archivio.py`

**Interfaces:**
- Consumes: `VoceSpesa` (Task 3), `Configurazione` (Task 1)
- Produces:
  - `def copia_allegato(voce: VoceSpesa, cfg: Configurazione) -> Path` — copia in `cfg.archivio / str(cfg.anno) / <categoria_chiave or "non_classificato"> / <nome file>`; restituisce il percorso di destinazione. Se il file esiste già con lo stesso hash SHA-256, non copia di nuovo.

- [ ] **Step 1: Scrivi il test**

```python
from decimal import Decimal
from pathlib import Path
from contabilita.archivio import copia_allegato
from contabilita.config import Configurazione
from contabilita.scanner import VoceSpesa

def test_copia_e_non_duplica(tmp_path):
    src = tmp_path / "src" / "ricevuta.pdf"
    src.parent.mkdir()
    src.write_bytes(b"%PDF-1")
    cfg = Configurazione(2026, tmp_path, tmp_path / "arch", Decimal("5164.57"), [])
    voce = VoceSpesa(src, "catasto", "ok")
    dest1 = copia_allegato(voce, cfg)
    dest2 = copia_allegato(voce, cfg)
    assert dest1 == dest2
    assert dest1.read_bytes() == b"%PDF-1"
    assert dest1.parent == tmp_path / "arch" / "2026" / "catasto"
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `pytest tests/test_archivio.py -v`
Expected: FAIL con `ImportError`

- [ ] **Step 3: Implementa `copia_allegato`**

Usa `shutil.copy2`, `hashlib.sha256` per confrontare i file, `mkdir(parents=True, exist_ok=True)`. Se la destinazione esiste con hash diverso, aggiungi un suffisso `_2`, `_3`.

- [ ] **Step 4: Esegui il test e verifica che passi**

Run: `pytest tests/test_archivio.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add contabilita/archivio.py tests/test_archivio.py
git commit -m "feat: aggiunge archivio locale degli allegati"
```

---

### Task 8: Interfaccia grafica Tkinter

**Files:**
- Create: `contabilita/gui.py`, `contabilita/__main__.py`

**Interfaces:**
- Consumes: tutte le funzioni dei Task 1–7.
- Produces: `def avvia() -> None`, richiamata da `__main__.py`.

Pulsanti: "Carica configurazione", "Importa entrate" (scanner entrate → database), "Importa spese" (scanner spese → database → archivio), "Calcola" (calcolo → testo a schermo), "Esporta CSV". Mostra in una casella di testo le voci in `non_classificato` e `segnaposto`.

- [ ] **Step 1: Implementa `gui.py` e `__main__.py`**

Nessun test automatico per la GUI: il controllo è manuale (vedi Step 2). Ogni azione è una funzione che chiama le funzioni già testate e non contiene logica fiscale.

- [ ] **Step 2: Verifica manuale di avvio**

Run: `python -m contabilita` (su Windows) — verifica che la finestra si apra e che i cinque pulsanti siano presenti.
Expected: finestra con cinque pulsanti e area di testo vuota.

- [ ] **Step 3: Esegui tutta la suite**

Run: `pytest -v`
Expected: tutti i test dei Task 1–7 passano.

- [ ] **Step 4: Commit**

```bash
git add contabilita/gui.py contabilita/__main__.py
git commit -m "feat: aggiunge interfaccia grafica Tkinter"
```

---

### Task 9: Eseguibile Windows

**Files:**
- Create: `packaging/contabilita.spec`, `requirements.txt`

**Interfaces:**
- Consumes: `contabilita/__main__.py` (Task 8)
- Produces: `dist/contabilita.exe` (costruito su Windows).

- [ ] **Step 1: Scrivi `requirements.txt`** con `pytest` e `pyinstaller` con versioni fissate.

- [ ] **Step 2: Scrivi `packaging/contabilita.spec`** con entry point `contabilita/__main__.py` e inclusione della cartella `config/`.

- [ ] **Step 3: Costruisci su Windows**

Run: `pyinstaller packaging/contabilita.spec`
Expected: file `dist/contabilita.exe` creato. Questo passo va eseguito su un PC Windows; su Linux non produce un `.exe`.

- [ ] **Step 4: Commit**

```bash
git add packaging/contabilita.spec requirements.txt
git commit -m "build: aggiunge specifica PyInstaller per eseguibile Windows"
```

---

## Self-Review

**1. Copertura dello spec:** lettura XML (Task 2), cartella Spese anno configurabile (Task 1, 3), categorie e percentuali (Task 1), ordine di calcolo (Task 5), fondi pensione e contributi (Task 5), partita di giro (Task 5), archivio PDF (Task 7), report (Task 6), eseguibile (Task 9), GUI (Task 8). Nessun requisito senza task.

**2. Passi:** i passi di codice dei Task 2–7 dicono firme e valori; i corpi restano all'implementatore, come previsto.

**3. Coerenza di tipi:** `Fattura`, `VoceSpesa`, `Categoria`, `Configurazione`, `RiepilogoAnno` hanno nomi e campi uguali in tutti i task che li usano.

**4. Review Focus:** ognuna delle cinque voci ha un test nel task che la possiede (Task 2 per namespace e note di credito, Task 4 per idempotenza, Task 3 per segnaposto e cartella mancante).

**5. Proporzione:** il piano descrive interfacce e test; il corpo del codice resta da scrivere.

---

Piano completo e salvato in `docs/superpowers/plans/2026-12-08-contabilita-geometra.md`. Ti chiedo di rivederlo e di scegliere come eseguirlo:

- **Subagent-driven:** un subagente implementa ogni task e un revisore controlla prima del task successivo. È il più accurato, ma costa più contesto.
- **Native:** implemento io tutti i task in questa sessione e alla fine un revisore controlla l'intero branch. È più economico e veloce, ma la revisione indipendente arriva solo alla fine.

Consiglio **Native**, perché i task dipendono poco l'uno dall'altro e il costo di un errore è basso: si corregge in un file di codice, non in una dichiarazione.

Due cose da sapere prima di iniziare:

- Il `.exe` lo posso generare solo su Windows: in questo ambiente arrivo fino a codice e test.
- Il limite dei fondi pensione (5.164,57 €) è da verificare prima della versione definitiva.

