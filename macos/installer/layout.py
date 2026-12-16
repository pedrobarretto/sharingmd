"""Build the Finder window without opening Finder or requesting Automation access."""
import os
import sys
from pathlib import Path

# Only load packaging tools from the temporary, hash-checked installation.
sys.path.insert(0, sys.argv[1])
from dmgbuild import build_dmg
from ds_store import DSStore
from mac_alias import Alias

HERE = Path(__file__).resolve().parent
APP = HERE.parent / "out" / "SharingMD.app"
WINDOW = (680, 396)
# Centers in Finder points, relative to the background, not the title bar.
POSITIONS = {APP.name: (180, 216), "Applications": (500, 216)}
ICON_SIZE = 128


def build(path):
    build_dmg(
        str(path),
        "SharingMD",
        settings={
            "format": "UDZO",
            "filesystem": "HFS+",
            "files": [str(APP)],
            "symlinks": {"Applications": "/Applications"},
            "icon": str(APP / "Contents/Resources/SharingMD.icns"),
            "background": str(HERE / "background.png"),  # also loads @2x via tiffutil
            "window_rect": ((220, 180), WINDOW),
            "default_view": "icon-view",
            "icon_locations": POSITIONS,
            "icon_size": ICON_SIZE,
            "grid_spacing": 96,
            "text_size": 13,
        },
        detach_retries=5,
    )


def check(volume):
    def require(ok, message):
        if not ok:
            raise SystemExit("DMG inválido: " + message)

    items = {f.name for f in volume.iterdir() if not f.name.startswith(".")}
    require(items == set(POSITIONS), f"itens inesperados na janela: {items}")
    require(os.readlink(volume / "Applications") == "/Applications", "atalho de Aplicativos")
    require((volume / ".VolumeIcon.icns").read_bytes() ==
            (APP / "Contents/Resources/SharingMD.icns").read_bytes(), "ícone do volume")
    background = volume / ".background.tiff"
    with DSStore.open(str(volume / ".DS_Store"), "r") as store:
        window = store["."]["bwsp"]
        view = store["."]["icvp"]
        require(store["."]["icvl"][1] == b"icnv", "modo de visualização")
        require(window["WindowBounds"].endswith("{%d, %d}}" % WINDOW), "tamanho da janela")
        for key in ("ShowSidebar", "ShowToolbar", "ShowStatusBar", "ShowPathbar", "ShowTabView"):
            require(not window[key], key)
        require(view["iconSize"] == ICON_SIZE and view["arrangeBy"] == "none", "ícones")
        for item, point in POSITIONS.items():
            require(store[item]["Iloc"] == point, f"posição de {item}")
        require(view["backgroundType"] == 2, "fundo ausente")
        alias = Alias.from_bytes(view["backgroundImageAlias"])
        require(alias.target.filename == background.name and
                alias.target.cnid == background.stat().st_ino, "referência ao fundo Retina")
    print("Janela do Finder, ícones, atalho e fundo do SharingMD verificados.")


if __name__ == "__main__":
    {"build": build, "check": check}[sys.argv[2]](Path(sys.argv[3]))
