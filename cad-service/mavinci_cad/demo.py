"""Scena testowa: sprzęt z magazynu CRM w syntetycznej sali.

Cel: sprawdzić zgodność plików z Capture i MAPP 3D. To nie jest projekt
nagłośnienia ani oświetlenia — ustawienia są przykładowe.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import uuid
from pathlib import Path

from .dwg import DwgError, dwg_to_dxf
from .layout import RectTable, RoundTable, layout_round_tables
from .scene import Item, Scene, catalog_from_crm
from .testhall import HALL_HEIGHT_M, LABEL, STAGE_REFERENCE, write_test_hall
from .venue import read_venue

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"
DEMO_NAMESPACE = uuid.UUID("0b8f6a52-3f1d-4c3e-8a77-5d2b9c1e7f40")

# Jak wymiary z CRM (width / height / length [cm]) przechodzą na w / d / h wizualizatora.
STANDARD = {"w": "width", "d": "length", "h": "height"}
CATALOG = {
    "podest": {"equipment_id": "470b908a-272b-447f-9f63-26809efef07b", "axes": STANDARD},
    "schody": {"equipment_id": "decaa66a-7f2b-4b7a-9b66-926688631067", "axes": STANDARD},
    "led": {"equipment_id": "2957dbf1-41aa-4914-a48c-536919a2aa8a",
            "axes": {"w": "width", "h": "length", "d": "height"},
            "note": "Kabinet 50 × 50 cm; w CRM „height” 8,2 cm to grubość kabinetu."},
    "truss2": {"equipment_id": "2290e482-0bf4-4e89-ac22-c3b6c402ccb0", "axes": STANDARD},
    "wieza": {"equipment_id": "8fe80664-954d-4783-b881-d592ab8af9e8", "axes": STANDARD},
    "k10": {"equipment_id": "1fdfe18f-c1fd-4eb4-8f7c-fd8ffc526142", "axes": STANDARD,
            "capture": {"gdtf_manufacturer": "Clay Paky", "gdtf_name": "A.leda B-EYE K10",
                        "dmx_mode": "Standard [Control=Dual]", "dmx_channels": 21}},
    "focus60": {"equipment_id": "e28be140-25d2-4a99-8138-a815776aef6a", "axes": STANDARD,
                "capture": {"gdtf_manufacturer": "Light4Me", "gdtf_name": "Focus 60 LED Spot",
                            "dmx_mode": "Standard", "dmx_channels": 13}},
    "par": {"equipment_id": "34ce539e-7a97-4479-8bbc-62a47e14465a", "axes": STANDARD,
            "capture": {"gdtf_manufacturer": "Shehds", "gdtf_name": "LED Flat Par 7x18W RGBWA+UV Light",
                        "dmx_mode": "10 Channel", "dmx_channels": 10}},
    "lina": {"equipment_id": "278b281c-9ddf-4dc3-80df-1e78c7eadc57", "axes": STANDARD,
             "mapp": {"model": "LINA", "array_frame": "MG-MINA forward"}},
    "lfc900": {"equipment_id": "2f90d735-9e51-49a2-b4d3-fb2f0f22b0aa", "axes": STANDARD,
               "mapp": {"model": "900-LFC", "groundstack": "900-LFC front facing"}},
    "k102": {"equipment_id": "b3ad5957-b855-4cd8-b4d1-66221e10bcbb", "axes": STANDARD,
             "mapp": {"proxy": "ULTRA-X40 (110 x 50)"}},
    "art932": {"equipment_id": "6be5c33b-6f0c-4c3e-98d7-fdbbde714565", "axes": STANDARD,
               "mapp": {"proxy": "ULTRA-X40 (110 x 50)"}},
    "dj120": {"equipment_id": "7728fd07-2db3-4359-8350-e72908bceb89", "axes": STANDARD},
    "hazer": {"equipment_id": "bd744b17-3574-4f67-a7be-d1ed68596f6d", "axes": STANDARD},
}


def load_catalog() -> dict:
    data = json.loads((EXAMPLES / "crm_sprzet_testowy.json").read_text(encoding="utf-8"))
    return catalog_from_crm(data["sprzet"], CATALOG)


def build_test_scene() -> Scene:
    scene = Scene(name="Scena testowa — sala syntetyczna", catalog=load_catalog())
    scene.notes = [
        "Sala jest syntetyczna (wygenerowana do testu) — nie jest to rzut istniejącego obiektu.",
        "Ustawienia sprzętu są przykładowe, do sprawdzenia zgodności plików z Capture i MAPP 3D.",
    ]
    add = scene.add
    # Scena 6 × 4 m z 12 podestów 1 × 2 m, wysokość 40 cm (schody SM-04 40 cm).
    add(Item("stage", "Scena 6 × 4 m", catalog="podest",
             params={"width": 6.0, "depth": 4.0, "height": 0.4, "deck": {"w": 1.0, "d": 2.0, "t": 0.09},
                     "skirt": True}))
    add(Item("stairs", "Schody na scenę", x=0.2, y=-2.3, catalog="schody", params={"steps": 2}))
    add(Item("led_wall", "Ekran LED 4 × 2,5 m", x=-3.55, z=0.4, catalog="led", params={"cols": 8, "rows": 5}))
    add(Item("dj_booth", "Stanowisko DJ", x=-1.6, z=0.4, catalog="dj120"))
    add(Item("prop", "Wytwornica mgły", x=-3.5, y=-3.6, catalog="hazer"))

    # Kratownica 8 m nad sceną na dwóch wieżach, 4 ruchome głowy pod spodem.
    add(Item("truss", "Kratownica nad sceną 8 m", x=-1.0, z=3.8, catalog="truss2",
             params={"segments": ["truss2"] * 4, "section": 0.29, "black": True}))
    for side, y in (("lewa", -4.15), ("prawa", 4.15)):
        add(Item("lift", f"Wieża {side}", x=-1.0, y=y, catalog="wieza", params={"height": 3.8 - 0.145}))
    for y in (-2.25, -0.75, 0.75, 2.25):
        add(Item("fixture", "Ruchoma głowa nad sceną", x=-1.0, y=y, z=3.8 - 0.145, catalog="k10",
                 params={"type": "moving_head", "mount": "hanging"}))
    for y in (-2.6, -1.2, 1.2, 2.6):
        add(Item("fixture", "Ruchoma głowa na scenie", x=-3.1, y=y, z=0.4, catalog="focus60",
                 params={"type": "moving_head", "mount": "standing"}))
    for x in (2.0, 6.0, 10.5, 12.5):
        add(Item("fixture", "Podświetlenie ściany", x=x, y=-7.75, rz=-90, catalog="par",
                 params={"type": "par", "mount": "standing"}))
    for x in (3.5, 8.0, 12.5, 17.5):
        add(Item("fixture", "Podświetlenie ściany", x=x, y=7.75, rz=90, catalog="par",
                 params={"type": "par", "mount": "standing"}))

    # Nagłośnienie: stosy 2 × 900-LFC, na nich grona 4 × LINA (rama MG-MINA), dogłośnienie z przodu sceny, opóźnienia na statywach.
    lfc = scene.catalog["lfc900"].size_m
    lina = scene.catalog["lina"].size_m
    front = 0.35 + lfc["d"] / 2
    for side, sign in (("L", -1), ("R", 1)):
        add(Item("speaker", f"Sub {side}", x=0.35, y=sign * 3.55, catalog="lfc900",
                 params={"count": 2, "stack": "ground", "placement": "na podłodze", "role": "subbas",
                         "mapp_name": f"SUB {side}"}))
        add(Item("speaker", f"LINA {side}", x=front - lina["d"] / 2, y=sign * 3.55, z=2 * lfc["h"],
                 rz=-sign * 5.0, catalog="lina",
                 params={"count": 4, "stack": "ground", "placement": "na subbasach", "role": "system główny",
                         "mapp_name": f"MAIN {side}"}))
        add(Item("speaker", f"Front fill {side}", x=-0.3, y=sign * 1.5, z=0.4, catalog="k102",
                 params={"count": 1, "stack": "ground", "placement": "na krawędzi sceny",
                         "role": "dogłośnienie przodu", "mapp_name": f"FF {side}"}))
        add(Item("prop", f"Statyw opóźnienia {side}", x=10.0, y=sign * 7.55,
                 params={"size": {"w": 0.05, "d": 0.05, "h": 1.8}}))
        add(Item("speaker", f"Opóźnienie {side}", x=10.0, y=sign * 7.55, z=1.8, rz=-sign * 15.0, tilt=8.0,
                 catalog="art932",
                 params={"count": 1, "stack": "stand", "role": "opóźnienie", "mapp_name": f"DELAY {side}"}))

    add(Item("dance_floor", "Parkiet 5 × 7 m", x=0.8, params={"length": 5.0, "width": 7.0}))

    # Stoły okrągłe Ø180 cm po 10 krzeseł (rozstawione automatycznie) + stół prostokątny 9 m.
    round_table = RoundTable(diameter=1.8, seats=10)
    columns = [(cx - 0.25, cy - 0.25, cx + 0.25, cy + 0.25) for cx in (5.5, 11.5) for cy in (-4.0, 4.0)]
    bar = (13.0, -8.0, 18.0, -5.9)
    stands = [(9.85, -7.75, 10.15, -7.35), (9.85, 7.35, 10.15, 7.75)]
    tables = layout_round_tables((6.6, -7.7, 18.3, 3.6), round_table, aisle=0.6,
                                 obstacles=columns + [bar] + stands, clearance=0.3)
    for t in tables:
        add(Item("table_round", f"Stół {t.number} (Ø180, 10 os.)", x=t.x, y=t.y,
                 params={"diameter": 1.8, "seats": 10, "number": t.number}))
    rect = RectTable(length=1.8, width=0.8, seats_per_side=3, sides=2)
    for k in range(5):
        add(Item("table_rect", "Stół prostokątny 180 × 80", x=7.9 + k * rect.length, y=6.0, rz=90,
                 params={"length": rect.length, "width": rect.width, "seats_per_side": 3, "sides": 2}))
    # Stałe identyfikatory: kolejne eksporty sceny testowej dają te same UUID w MVR
    # (ponowny import w Capture aktualizuje te same obiekty).
    for idx, item in enumerate(scene.items):
        item.id = str(uuid.uuid5(DEMO_NAMESPACE, f"{idx}/{item.kind}/{item.name}"))
    return scene


def run_demo(out_dir: str | Path, *, via_dwg: bool = True) -> dict:
    """Generuje salę (DXF → DWG przez LibreDWG → DXF), scenę i wszystkie eksporty."""
    from .build import build_outputs
    from .validate import validate_file

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    dxf_src = write_test_hall(out / "sala_testowa_syntetyczna.dxf", dxfversion="R2000")
    steps = [f"Wygenerowano {dxf_src.name}: {LABEL}"]
    venue_file = dxf_src
    if via_dwg:
        dxf2dwg = os.environ.get("MAVINCI_DXF2DWG") or shutil.which("dxf2dwg")
        if dxf2dwg:
            dwg = out / "sala_testowa_syntetyczna.dwg"
            proc = subprocess.run([dxf2dwg, "-y", "-o", str(dwg), str(dxf_src)], capture_output=True, timeout=120,
                                  check=False)
            if proc.returncode == 0 and dwg.exists():
                steps.append(f"LibreDWG dxf2dwg zapisał {dwg.name} ({dwg.stat().st_size} B).")
                try:
                    conv = dwg_to_dxf(dwg, out / "sala_testowa_z_dwg.dxf")
                    venue_file = conv.dxf_path
                    steps.append(f"LibreDWG dwg2dxf odczytał {dwg.name} ({conv.version_name}) → {conv.dxf_path.name}.")
                except DwgError as exc:
                    steps.append(f"Odczyt DWG nie powiódł się: {exc} — używam DXF.")
            else:
                steps.append("dxf2dwg nie zapisał DWG — używam DXF.")
        else:
            steps.append("Brak dxf2dwg — test bez DWG.")

    venue = read_venue(venue_file, transform=STAGE_REFERENCE)
    scene = build_test_scene()
    scene.venue = {"file": Path(venue_file).name, "transform": STAGE_REFERENCE.to_json(), "height": HALL_HEIGHT_M,
                   "wall_layers": venue.wall_layers() + venue.column_layers(), "synthetic": True}
    report = build_outputs(scene, venue, out, "test", title="Rzut z góry — scena testowa (sala syntetyczna)",
                           footer="Sala syntetyczna wygenerowana do testu konwertera — nie jest to rzut istniejącego obiektu.")
    report["kroki"] = steps
    report["kontrola"] = {name: validate_file(out / name) for name in
                          ("test_capture.mvr", "test_capture_glb.mvr", "test_mapp3d.dxf", "test_mapp3d.mapp",
                           "test_web.glb")}
    (out / "test_raport.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str) + "\n",
                                          encoding="utf-8")
    return report
