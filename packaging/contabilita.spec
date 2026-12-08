# Specifica PyInstaller: costruire su Windows con
#   pyinstaller packaging/contabilita.spec
# La cartella config/ NON è inclusa: va copiata accanto a contabilita.exe,
# così puoi modificare anno e percentuali senza ricostruire il programma.

block_cipher = None

a = Analysis(
    ["../contabilita/__main__.py"],
    pathex=[".."],
    binaries=[],
    datas=[],
    hiddenimports=[],
    hookspath=[],
    runtime_hooks=[],
    excludes=[],
    cipher=block_cipher,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)
exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    name="contabilita",
    debug=False,
    strip=False,
    upx=False,
    console=False,
)
