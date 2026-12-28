"""Testy konwertera i eksportów (pytest)."""

from __future__ import annotations

import csv
import io
import json
import math
import shutil
import subprocess
import zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET

import ezdxf
import numpy as np
import pytest

from mavinci_cad.arrays import array_reference, box_matrices, speaker_array
from mavinci_cad.build import build_outputs
from mavinci_cad.demo import EXAMPLES, build_test_scene
from mavinci_cad.dwg import DwgError, dwg_to_dxf, sniff_dwg
from mavinci_cad.export_3ds import LIMIT, edge_flags, read_3ds, write_3ds
from mavinci_cad.export_mapp import (MAPP_FLOWN, MAPP_GROUNDSTACK, MAPP_INDIVIDUAL, REF_FRONT_FACE, REF_SYSTEM, _pl,
                                     speaker_rows, validate_mapp_dxf)
from mavinci_cad.export_mapp_project import (STANDING_EAR_M, SEATED_EAR_M, _area, _clean, _convex_parts, _is_convex, assign_outputs,
                                             audience_zones, export_mapp_project, loudspeaker_xml, microphones, output_labels,
                                             validate_mapp_project)
from mavinci_cad.geometry import _picture_front, _tv_spec, expand_scene, venue_parts
from mavinci_cad.layout import RoundTable, layout_round_tables, min_center_distance
from mavinci_cad import meyer
from mavinci_cad.rooms import load_object, venue_for
from mavinci_cad.scene import CatalogEntry, Item, Scene, catalog_from_visual
from mavinci_cad.testhall import HALL_HEIGHT_M, STAGE_REFERENCE, expected_scene_bounds, write_test_hall
from mavinci_cad.validate import validate_glb, validate_mvr
from mavinci_cad.venue import VenueTransform, read_venue


@pytest.fixture(scope="module")
def hall(tmp_path_factory) -> Path:
    return write_test_hall(tmp_path_factory.mktemp("sala") / "sala.dxf", dxfversion="R2000")


@pytest.fixture(scope="module")
def outputs(tmp_path_factory, hall):
    out = tmp_path_factory.mktemp("wynik")
    venue = read_venue(hall, transform=STAGE_REFERENCE)
    scene = build_test_scene()
    scene.venue = {"file": hall.name, "transform": STAGE_REFERENCE.to_json(), "height": HALL_HEIGHT_M,
                   "wall_layers": venue.wall_layers() + venue.column_layers()}
    report = build_outputs(scene, venue, out, "t")
    return out, report, scene


# --- 3DS ----------------------------------------------------------------------------------------

def test_3ds_roundtrip():
    rng = np.random.default_rng(1)
    verts = rng.normal(size=(50, 3)).astype(np.float32) * 1000
    faces = rng.integers(0, 50, size=(80, 3))
    objs = read_3ds(write_3ds([(verts, faces)]))
    assert len(objs) == 1
    assert np.array_equal(objs[0]["vertices"], verts)
    assert np.array_equal(objs[0]["faces"], faces)


def test_3ds_splits_large_meshes():
    n = LIMIT + 500
    verts = np.arange(n * 3, dtype=np.float32).reshape(n, 3)
    faces = np.stack([np.arange(n - 2), np.arange(1, n - 1), np.arange(2, n)], axis=1)
    objs = read_3ds(write_3ds([(verts, faces)]))
    assert len(objs) > 1
    assert sum(len(o["faces"]) for o in objs) == len(faces)
    assert all(len(o["vertices"]) <= LIMIT for o in objs)
    rebuilt = np.concatenate([o["vertices"][o["faces"]] for o in objs])
    assert np.array_equal(rebuilt, verts[faces])


def test_3ds_edge_flags_hide_coplanar_diagonals():
    import trimesh

    # Kwadrat z dwóch trójkątów: przekątna 0–2 to CA w pierwszym i AB w drugim — obie ukryte.
    square = np.array([[0, 0, 0], [1000, 0, 0], [1000, 1000, 0], [0, 1000, 0]], dtype=float)
    assert edge_flags(square, np.array([[0, 1, 2], [0, 2, 3]])).tolist() == [0x6, 0x3]
    # Zagięty kwadrat (90°): wspólna krawędź zostaje widoczna.
    bent = square.copy()
    bent[3] = [0, 0, 1000]
    assert edge_flags(bent, np.array([[0, 1, 2], [0, 2, 3]])).tolist() == [0x7, 0x7]
    # Prostopadłościan: 12 krawędzi bryły widocznych z obu stron, przekątne ukryte.
    box = trimesh.creation.box((1000, 2000, 3000))
    flags = edge_flags(box.vertices, box.faces)
    assert sum(bin(int(x)).count("1") for x in flags) == 24
    # Siatka z powielonymi wierzchołkami daje ten sam wynik.
    soup = box.vertices[box.faces].reshape(-1, 3)
    assert edge_flags(soup, np.arange(len(soup)).reshape(-1, 3)).tolist() == flags.tolist()
    # Płaski okrąg (wachlarz): widoczny tylko obwód.
    disc = trimesh.creation.cylinder(radius=500, height=10, sections=24)
    top = disc.faces[np.isclose(disc.face_normals[:, 2], 1)]
    top_flags = edge_flags(disc.vertices, top)
    assert sum(bin(int(x)).count("1") for x in top_flags) == 24
    # Zapis i odczyt zachowują flagi.
    assert read_3ds(write_3ds([(box.vertices, box.faces)], face_flags=[flags]))[0]["flags"].tolist() == flags.tolist()


# --- plan sali ----------------------------------------------------------------------------------

def test_venue_reads_test_hall(hall):
    venue = read_venue(hall, transform=STAGE_REFERENCE)
    assert venue.unit_name == "mm" and venue.unit_to_m == pytest.approx(0.001)
    assert venue.wall_layers() == ["A-MURY"]
    assert venue.column_layers() == ["A-SLUPY"]
    for kind in ("HATCH", "TEXT", "MTEXT", "DIMENSION", "ukryta warstwa"):
        assert venue.skipped[kind] > 0, kind
    assert "A-MEBLE-ISTNIEJACE" not in venue.segments  # warstwa zamrożona
    walls = venue.scene_segments(["A-MURY"])["A-MURY"].reshape(-1, 3)
    (xmin, xmax), (ymin, ymax) = expected_scene_bounds()
    assert walls[:, 0].min() == pytest.approx(xmin - 0.3)
    assert walls[:, 0].max() == pytest.approx(xmax + 0.3)
    assert walls[:, 1].min() == pytest.approx(ymin - 0.3)
    assert walls[:, 1].max() == pytest.approx(ymax + 0.3)
    columns = venue.scene_segments(["A-SLUPY"])["A-SLUPY"].reshape(-1, 3)
    centers = {(round(x, 2), round(y, 2)) for x, y in zip(columns[:, 0], columns[:, 1])}
    assert (5.25, -4.25) in centers and (11.75, 4.25) in centers
    # Blok drzwi na warstwie 0 dziedziczy warstwę wstawienia.
    assert "0" not in venue.segments and "A-DRZWI" in venue.segments


def test_venue_walls_only_from_wall_layers(hall):
    venue = read_venue(hall, transform=STAGE_REFERENCE)
    segs = venue.scene_segments()
    walls = venue.wall_layers() + venue.column_layers()
    lo, hi = venue.bounds()
    parts, geo = venue_parts(segs, walls, HALL_HEIGHT_M, (float(lo[0]), float(lo[1]), float(hi[0]), float(hi[1])))
    meshes = {p.name: geo.mesh(p.geom_key) for p in parts}

    def boxes(layers):
        s = np.concatenate([segs[n] for n in layers])
        return int((np.linalg.norm(s[:, 1, :2] - s[:, 0, :2], axis=1) > 1e-6).sum())

    other = [n for n in segs if n not in walls]
    # Ściany: tylko warstwy ścian i słupów, do wysokości sali; drzwi, okna i dekoracje — płaski rzut.
    assert len(meshes["Sala — ściany"].faces) == 12 * boxes([n for n in walls if n in segs])
    assert meshes["Sala — ściany"].bounds[1][2] == pytest.approx(HALL_HEIGHT_M)
    assert len(meshes["Sala — rzut"].faces) == 12 * boxes(other)
    assert meshes["Sala — rzut"].bounds[1][2] < 0.01


def test_units_override(hall):
    mm = read_venue(hall)
    cm = read_venue(hall, units="cm")
    # Ściany to same odcinki proste (łuki dzielą się zależnie od przyjętej skali).
    assert np.allclose(cm.segments["A-MURY"], mm.segments["A-MURY"] * 10)
    assert cm.unit_name == "cm"


def test_not_a_dwg(tmp_path):
    bad = tmp_path / "x.dwg"
    bad.write_bytes(b"PK\x03\x04 nie dwg")
    with pytest.raises(DwgError):
        sniff_dwg(bad)


@pytest.mark.skipif(not (shutil.which("dwg2dxf") and shutil.which("dxf2dwg")), reason="brak LibreDWG")
def test_dwg_roundtrip(tmp_path, hall):
    dwg = tmp_path / "sala.dwg"
    subprocess.run(["dxf2dwg", "-y", "-o", str(dwg), str(hall)], check=True, capture_output=True, timeout=120)
    conv = dwg_to_dxf(dwg, tmp_path / "z_dwg.dxf")
    a = read_venue(hall)
    b = read_venue(conv.dxf_path)
    assert a.layers() == b.layers()
    for name in a.layers():
        sa = np.sort(np.round(a.segments[name].reshape(-1, 6), 4), axis=0)
        sb = np.sort(np.round(b.segments[name].reshape(-1, 6), 4), axis=0)
        assert np.allclose(sa, sb, atol=1e-3), name


# --- rozstawienie stołów ---------------------------------------------------------------------------

@pytest.mark.parametrize("pattern", ["grid", "hex"])
def test_layout_spacing(pattern):
    table = RoundTable(diameter=1.8, seats=10, chair_zone=0.55)
    zone = (0.0, 0.0, 20.0, 12.0)
    column = (9.75, 5.75, 10.25, 6.25)
    tables = layout_round_tables(zone, table, aisle=0.6, obstacles=[column], clearance=0.3, pattern=pattern)
    r = table.footprint_radius
    assert tables
    assert min_center_distance(tables) >= 2 * r + 0.6 - 1e-6
    for t in tables:
        assert zone[0] + r - 1e-9 <= t.x <= zone[2] - r + 1e-9
        assert zone[1] + r - 1e-9 <= t.y <= zone[3] - r + 1e-9
        dx = max(column[0] - t.x, 0, t.x - column[2])
        dy = max(column[1] - t.y, 0, t.y - column[3])
        assert np.hypot(dx, dy) >= r + 0.3 - 1e-9
    assert [t.number for t in tables] == list(range(1, len(tables) + 1))


# --- scena i eksporty ------------------------------------------------------------------------------

def test_scene_json_roundtrip(tmp_path):
    scene = build_test_scene()
    scene.save(tmp_path / "s.json")
    again = Scene.load(tmp_path / "s.json")
    assert [i.id for i in again.items] == [i.id for i in scene.items]
    assert again.catalog["lina"].mapp == {"model": "LINA", "array_frame": "MG-MINA forward"}


def test_visual_catalog_from_crm_matches_test_scene():
    """Katalog wizualizatora z CRM (wpisy z migracji 20261212140000, przeliczone modułem CRM) = katalog sceny testowej."""
    data = json.loads((EXAMPLES / "katalog_wizualizatora_testowy.json").read_text(encoding="utf-8"))
    visual = catalog_from_visual(data)
    scene = build_test_scene()
    by_id = {entry.equipment_id: entry for entry in scene.catalog.values()}
    assert visual.skipped == {} and set(visual.entries) == set(by_id)
    for key, entry in visual.entries.items():
        ref = by_id[key]
        assert entry.key == entry.equipment_id == key
        for name in ("name", "brand", "model", "size_m", "weight_kg", "quantity_owned", "capture", "mapp"):
            assert getattr(entry, name) == getattr(ref, name), (ref.key, name)
    # Rodzaj elementu i domyślne mocowanie urządzeń — jak w scenie testowej.
    for item in scene.items:
        if not item.catalog:
            continue
        key = scene.catalog[item.catalog].equipment_id
        assert visual.kinds[key] == item.kind, item.name
        if item.kind == "fixture":
            assert visual.defaults[key] == {"type": item.params["type"], "mount": item.params["mount"]}, item.name


def test_visual_catalog_skips_equipment_without_dimensions():
    data = {"format": "mavinci-visual-catalog", "version": 1, "items": [
        {"equipmentId": "a", "kind": "prop", "defaults": {}, "problems": ["Brak wymiaru „Wysokość” na karcie sprzętu."],
         "catalog": {"key": "a", "name": "Bez wysokości", "equipment_id": "a", "size_m": None}},
        {"equipmentId": "b", "kind": "prop", "defaults": {}, "problems": [],
         "catalog": {"key": "b", "name": "Skrzynia", "equipment_id": "b", "size_m": {"w": 0.5, "d": 0.4, "h": 0.3}}},
    ]}
    with pytest.raises(ValueError, match="Wysokość"):
        catalog_from_visual(data)
    visual = catalog_from_visual(data, strict=False)
    assert list(visual.entries) == ["b"] and list(visual.skipped) == ["a"]
    assert visual.entries["b"].size_m == {"w": 0.5, "d": 0.4, "h": 0.3}
    with pytest.raises(ValueError, match="katalog wizualizatora"):
        catalog_from_visual({"format": "mavinci-wizualizator"})


def test_inventory_matches_warehouse(outputs):
    _, report, _ = outputs
    rows = {r["id_sprzetu"]: r for r in report["magazyn"]}
    assert all(r["wystarczy"] for r in rows.values())
    assert rows["470b908a-272b-447f-9f63-26809efef07b"]["uzyte"] == 12  # podesty 1×2 m
    assert rows["2957dbf1-41aa-4914-a48c-536919a2aa8a"]["uzyte"] == 40  # kabinety LED
    assert rows["278b281c-9ddf-4dc3-80df-1e78c7eadc57"]["uzyte"] == 8   # LINA


def test_mvr_valid(outputs):
    out, _, _ = outputs
    for name in ("t_capture.mvr", "t_capture_glb.mvr"):
        report = validate_mvr(out / name)
        assert report["poprawny"], report["problemy"]
        assert report["wersja_mvr"] == "1.4"
        if "obiekty" in report["pymvr"]:
            assert report["pymvr"]["obiekty"]["Fixture"] == 16
            assert report["pymvr"]["obiekty"]["Truss"] == 4


def test_mvr_geometry_hides_flat_diagonals(outputs):
    out, _, _ = outputs
    with zipfile.ZipFile(out / "t_capture.mvr") as z:
        meshes = [o for name in z.namelist() if name.endswith(".3ds") for o in read_3ds(z.read(name))]
    flags = np.concatenate([o["flags"] for o in meshes])
    assert len(flags) and (flags < 0x7).any()
    for o in meshes:
        assert edge_flags(o["vertices"], o["faces"]).tolist() == o["flags"].tolist()


def test_mvr_matrices_and_ids(outputs):
    out, _, scene = outputs
    with zipfile.ZipFile(out / "t_capture.mvr") as z:
        root = ET.fromstring(z.read("GeneralSceneDescription.xml"))
        assert all(n == n.split("/")[-1] for n in z.namelist())
    fixtures = list(root.iter("Fixture"))
    hanging = [f for f in fixtures if "A.leda B-EYE K10" in f.findtext("GDTFSpec")]
    standing = [f for f in fixtures if "Focus 60 LED Spot" in f.findtext("GDTFSpec")]
    assert len(hanging) == 4 and len(standing) == 4
    assert hanging[0].findtext("Matrix").startswith("{1,0,0}{0,1,0}{0,0,1}")
    assert standing[0].findtext("Matrix").startswith("{1,0,0}{0,-1,0}{0,0,-1}")
    # 3,655 m → 3655 mm
    assert hanging[0].findtext("Matrix").endswith(",3655}")
    ids = [f.findtext("FixtureID") for f in fixtures]
    assert len(set(ids)) == len(ids)


def test_mvr_fixture_modes_match_gdtf(outputs):
    out, _, _ = outputs
    with zipfile.ZipFile(out / "t_capture.mvr") as z:
        root = ET.fromstring(z.read("GeneralSceneDescription.xml"))
        modes = {}
        for f in root.iter("Fixture"):
            spec, mode = f.findtext("GDTFSpec"), f.findtext("GDTFMode")
            with zipfile.ZipFile(io.BytesIO(z.read(spec))) as g:
                ft = ET.fromstring(g.read("description.xml")).find("FixtureType")
            declared = {m.get("Name"): len(m.findall("DMXChannels/DMXChannel")) for m in ft.iter("DMXMode")}
            assert mode in declared, (spec, mode)
            modes[(ft.get("Manufacturer"), ft.get("Name"))] = (mode, declared[mode])
    # Nazwy i tryby jak w bibliotece Capture (dopasowanie z importu 2026-12-05).
    assert modes == {
        ("Clay Paky", "A.leda B-EYE K10"): ("Standard [Control=Dual]", 21),
        ("Light4Me", "Focus 60 LED Spot"): ("Standard", 13),
        ("Shehds", "LED Flat Par 7x18W RGBWA+UV Light"): ("10 Channel", 10),
    }


def test_mvr_dmx_addresses(outputs, tmp_path):
    """Adresy DMX z edytora (u408, ``params.dmx``) w MVR: ``Addresses`` z adresem bezwzględnym (uniwersum − 1) × 512 + adres;
    bez adresu albo z błędnym — urządzenie bez ``Addresses``."""
    import copy

    from mavinci_cad.export_mvr import export_mvr, fixture_dmx

    assert fixture_dmx({"dmx": [1, 1]}) == (1, 1) and fixture_dmx({"dmx": (3, 512)}) == (3, 512)
    for bad in ({}, {"dmx": [0, 5]}, {"dmx": [1, 513]}, {"dmx": [1, 0]}, {"dmx": [1]}, {"dmx": ["1", 5]}, {"dmx": [True, 5]}, {"dmx": "1.5"}):
        assert fixture_dmx(bad) is None, bad
    _, _, base = outputs
    scene = copy.deepcopy(base)
    fixtures = [i for i in scene.items if i.kind == "fixture"]
    patches = [[1, 1], [1, 22], [2, 1], [1, 600]]
    for item, patch in zip(fixtures, patches):
        item.params["dmx"] = patch
    parts, geo = expand_scene(scene)
    export_mvr(scene, parts, geo, tmp_path / "dmx.mvr")
    with zipfile.ZipFile(tmp_path / "dmx.mvr") as z:
        root = ET.fromstring(z.read("GeneralSceneDescription.xml"))
    found = []
    for f in root.iter("Fixture"):
        addresses = f.findall("Addresses/Address")
        if addresses:
            assert len(addresses) == 1 and addresses[0].get("break") == "0"
            assert [c.tag for c in f].index("Addresses") == [c.tag for c in f].index("UnitNumber") + 1
            found.append(int(addresses[0].text))
    assert sorted(found) == [1, 22, 513]
    assert len(list(root.iter("Fixture"))) == len(fixtures)
    assert validate_mvr(tmp_path / "dmx.mvr")["poprawny"]

def test_mvr_is_deterministic(outputs, tmp_path):
    out, _, scene = outputs
    from mavinci_cad.export_mvr import export_mvr

    parts, geo = expand_scene(scene)
    export_mvr(scene, parts, geo, tmp_path / "a.mvr")
    export_mvr(scene, parts, geo, tmp_path / "b.mvr")
    with zipfile.ZipFile(tmp_path / "a.mvr") as a, zipfile.ZipFile(tmp_path / "b.mvr") as b:
        assert a.read("GeneralSceneDescription.xml") == b.read("GeneralSceneDescription.xml")


def test_mapp_dxf_and_table(outputs):
    out, report, _ = outputs
    check = validate_mapp_dxf(out / "t_mapp3d.dxf")
    assert check["wersja"] == "AC1027"
    assert check["jednostki"] == 6
    assert check["tylko_linie"] and check["bledy_audytu"] == 0
    assert check["bloki_uzytkownika"] == []
    with open(out / "t_mapp3d_glosniki.csv", encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh, delimiter=";"))
    # Na stronę: stos 2 × 900-LFC (jeden system), na nim grono 4 × LINA (rama MG-MINA forward — w MAPP 3D LINA
    # stoi w systemie Groundstacked tylko na 750-LFC), dogłośnienie i opóźnienie.
    assert len(rows) == 8
    models = {r["Nazwa w MAPP 3D"]: r for r in rows}
    sub = models["SUB R"]
    assert (sub["Typ w MAPP 3D"], sub["Model w MAPP 3D"], sub["Punkt odniesienia w MAPP 3D"]) == \
        ("Groundstacked Loudspeaker System", "900-LFC", "Front")
    assert sub["Liczba skrzyń"] == "2" and sub["Elementy"] == "podstawa 900-LFC, wyżej 1 × 900-LFC front facing"
    main = models["MAIN L"]
    assert (main["Typ w MAPP 3D"], main["Model w MAPP 3D"], main["Punkt odniesienia w MAPP 3D"]) == \
        ("Flown Loudspeaker System", "LINA", "Front")
    assert main["Liczba skrzyń"] == "4" and main["Elementy"] == \
        "stos na ramie MG-MINA/LINA (dolna LINA 0°, łącznik 5), 4 × LINA; w MAPP 3D rama MG-MINA forward nad gronem"
    assert main["Procesor / wyjście"] == "GALAXY 816 1 / MAIN L"
    # rama: 1,242 m (wierzch 2 × 900-LFC) + 0,076 m (rama MG-MINA/LINA pod stosem) + 4 × 0,22 m (skok LINA w MAPP 3D) + 0,04 m
    assert main["Z [m]"] == "2,238"
    assert models["FF L"]["Model w MAPP 3D"] == "ULTRA-X40 (110 x 50)"
    assert models["FF L"]["Zastępstwo"].startswith("tak")
    assert models["DELAY L"]["z (Pan) [°]"] == "15,0" and models["DELAY L"]["y (Tilt, w dół) [°]"] == "8,0"


def test_mapp_reference_points_checked_in_mapp():
    """Wartości z projektu zapisanego przez MAPP 3D 1.26.1 po wstawieniu głośników na rysunek DXF."""
    scene = build_test_scene()
    for item in scene.items:
        if item.catalog == "lina":
            item.params["array"] = False  # wtedy wstawione na próbę: każda LINA osobno
    rows = {r["nazwa"]: r for r in speaker_rows(scene)}
    checked = {
        "SUB L": (0.666, -3.55, 0.0),          # GroundStackedLSArray, ReferencePoint Front
        "MAIN L 1": (0.665, -3.533, 1.34845),  # IndividualLS LINA, Pan 5° — w pliku środek przedniej ściany
    }
    for name, xyz in checked.items():
        r = rows[name]
        assert (r["x"], r["y"], r["z"]) == pytest.approx(xyz, abs=6e-4), name
    # DELAY L (Pan 15°, Tilt 8°): MAPP 3D przeliczył „Front Center Bottom” na środek przedniej ściany
    # ULTRA-X40 wzdłuż osi skrzyni — ta oś musi się zgadzać z obrotem wizualizatora (Pan, potem Tilt w dół).
    axis = np.array([10.2121, -7.49279, 2.05558]) - np.array([10.174, -7.503, 1.775])
    item = next(i for i in scene.items if i.params.get("mapp_name") == "DELAY L")
    assert item.matrix()[:3, 2] == pytest.approx(axis / np.linalg.norm(axis), abs=3e-3)
    assert rows["DELAY L"]["obrot_z"] == 15.0 and rows["DELAY L"]["pochylenie"] == 8.0


def test_mapp_rows_for_stacks_without_mapp_system():
    entry = {
        "box": CatalogEntry(key="box", name="Skrzynia", size_m={"w": 0.5, "d": 0.4, "h": 0.3}, mapp={"model": "LINA"}),
        "inny": CatalogEntry(key="inny", name="Kolumna", size_m={"w": 0.3, "d": 0.3, "h": 0.5}),
    }
    scene = Scene(name="t", catalog=entry)
    scene.add(Item("speaker", "Wisząca", x=2.0, z=6.0, catalog="box", params={"count": 3, "stack": "flown"}))
    scene.add(Item("speaker", "Stos", x=1.0, y=1.0, rz=90.0, catalog="box", params={"count": 2, "stack": "ground"}))
    scene.add(Item("speaker", "Obca", catalog="inny", params={"count": 1, "stack": "stand"}))
    rows = {r["nazwa"]: r for r in speaker_rows(scene)}
    assert [rows[f"Wisząca {k}"]["z"] for k in (1, 2, 3)] == pytest.approx([5.85, 5.55, 5.25])
    assert {rows[f"Wisząca {k}"]["punkt_odniesienia"] for k in (1, 2, 3)} == {REF_FRONT_FACE}
    assert rows["Wisząca 1"]["x"] == pytest.approx(2.2) and rows["Wisząca 2"]["elementy"] == "skrzynia 2 z 3 (od góry)"
    assert {rows[f"Stos {k}"]["typ_mapp"] for k in (1, 2)} == {MAPP_INDIVIDUAL}
    assert (rows["Stos 2"]["x"], rows["Stos 2"]["y"], rows["Stos 2"]["z"]) == pytest.approx((1.0, 1.2, 0.45))
    assert rows["Stos 2"]["punkt_odniesienia"] == REF_FRONT_FACE and rows["Stos 2"]["liczba"] == 1
    assert rows["Obca"]["model_mapp"] == "ULTRA-X40 (110 x 50)" and rows["Obca"]["zastepstwo"].startswith("tak")
    assert [rows[n]["wyjscie"] for n in ("Wisząca 1", "Stos 1", "Obca")] == \
        ["GALAXY 816 1 / Wisząca", "GALAXY 816 1 / Stos", "GALAXY 816 1 / Obca"]
    scene.catalog["box"].mapp["groundstack"] = "LINA"
    stack = [r for r in speaker_rows(scene) if r["nazwa"] == "Stos"]
    assert len(stack) == 1 and stack[0]["typ_mapp"] == MAPP_GROUNDSTACK and stack[0]["punkt_odniesienia"] == REF_SYSTEM
    assert stack[0]["liczba"] == 2 and (stack[0]["x"], stack[0]["y"], stack[0]["z"]) == pytest.approx((1.0, 1.2, 0.0))


def test_speaker_array_like_mapp():
    """Grono 3 × LINA z ramą MG-MINA forward — liczby z MAPP 3D 1.26.1 („Distance to base” 0,26 / 0,48 / 0,70 m)."""
    lina = CatalogEntry(key="lina", name="LINA", size_m={"w": 0.515, "d": 0.389, "h": 0.213},
                        mapp={"model": "LINA", "array_frame": "MG-MINA forward"})
    scene = Scene(name="t", catalog={"lina": lina})
    for n in (1, 2, 3):
        item = Item("speaker", f"w{n}", catalog="lina", params={"count": n, "stack": "flown"})
        if n > 1:
            arr = speaker_array(item, lina)
            assert array_reference(arr, 0.389, flown=False)[2] == pytest.approx({2: 0.48, 3: 0.70}[n])
    stand = scene.add(Item("speaker", "Na subie", x=1.0, z=0.621, catalog="lina", params={"count": 3, "stack": "ground"}))
    loose = scene.add(Item("speaker", "Bez ramy", x=2.0, z=0.621, catalog="lina",
                           params={"count": 3, "stack": "ground", "ground_frame": False}))
    hang = scene.add(Item("speaker", "Wisi", x=3.0, z=6.0, tilt=4.0, catalog="lina",
                          params={"count": 3, "stack": "flown", "splays": [0, 0.5, 0.5]}))
    rows = {r["nazwa"]: r for r in speaker_rows(scene)}
    assert rows["Na subie"]["typ_mapp"] == MAPP_FLOWN and rows["Na subie"]["liczba"] == 3
    # Stos na ramie MG-MINA/LINA (0,076 m) — rama w MAPP 3D nad gronem; bez ramy — jak „Distance to base” z MAPP 3D.
    assert (rows["Na subie"]["x"], rows["Na subie"]["z"]) == pytest.approx((1.1945, 0.621 + 0.076 + 0.70))
    assert (rows["Bez ramy"]["x"], rows["Bez ramy"]["z"]) == pytest.approx((2.1945, 0.621 + 0.70))
    assert rows["Bez ramy"]["elementy"] == "stos bez ramy, 3 × LINA; w MAPP 3D rama MG-MINA forward nad gronem"
    assert rows["Wisi"]["elementy"] == "rama MG-MINA forward (maksymalny downtilt, górna LINA 0°), 3 × LINA, kąty 0,5° / 0,5°"
    assert rows["Wisi"]["katy"] == [0.0, 0.5, 0.5] and rows["Wisi"]["pochylenie"] == 4.0
    # Skrzynie w 3D: pierwsza pod ramą, każda niżej o skok i obrócona o sumę kątów (dodatni = w dół).
    arr = speaker_array(hang, lina)
    mats = box_matrices(arr, 0.389, 0.213, flown=True)
    fronts = [m @ np.array([0.389 / 2, 0, 0.213, 1.0]) for m in mats]
    assert fronts[0][:3] == pytest.approx((0.1945, 0, 0)) and fronts[1][2] == pytest.approx(-0.22)
    down = [(m[:3, :3] @ np.array([1.0, 0, 0]))[2] for m in mats]
    assert down[0] == pytest.approx(0) and down[2] == pytest.approx(-math.sin(math.radians(1.0)))
    # Bez grona: skrzynie osobno; zła liczba kątów — błąd.
    stand.params["array"] = False
    assert sum(r["zestaw"] == "Na subie" for r in speaker_rows(scene)) == 3
    hang.params["splays"] = [0, 1]
    with pytest.raises(ValueError, match="3 kątów"):
        speaker_rows(scene)
    # Projekt MAPP 3D: rama jako pierwszy element (bez procesora), kąty przy skrzyniach.
    hang.params["splays"] = [0, 0.5, 0.5]
    root = ET.fromstring(loudspeaker_xml([rows["Wisi"]], ["Wisi"], "t")[0])
    array = root.find("FlownLSArray")
    names = [(e.findtext("Name"), e.findtext("ProcessorName") or "", e.findtext("SplayAngle"))
             for e in array.findall("FlownLSElement")]
    assert names == [("MG-MINA forward", "", "0"), ("LINA", "GALAXY 816 1", "0"), ("LINA", "GALAXY 816 1", "0.5"),
                     ("LINA", "GALAXY 816 1", "0.5")]
    assert array.findtext("ReferencePoint") == "Front" and array.findtext("TiltAngle") == "4"
    assert array.findtext("ecTotal_230") == "3.48"


def test_meyer_lina_rig():
    """Olinowanie LINA z rysunków Meyer Sound (meyer.py, jak edytor w CRM): skok 0,22 m, przedni sworzeń jako oś obrotu,
    rama MG-MINA/LINA w obu orientacjach, stos na ramie z etykietą łącznika, kąty tylko z GuideALinks."""
    lina = CatalogEntry(key="lina", name="LINA", brand="Meyer Sound", model="LINA", size_m={"w": 0.515, "d": 0.389, "h": 0.213},
                        mapp={"model": "LINA", "array_frame": "MG-MINA forward"})
    lfc = CatalogEntry(key="lfc", name="Sub", brand="Meyer Sound", model="900 LFC", size_m={"w": 0.698, "d": 0.632, "h": 0.621},
                       mapp={"model": "900-LFC", "groundstack": "900-LFC front facing"})

    def dist(a, b):
        return math.hypot(a[0] - b[0], a[1] - b[1])

    hang = Item("speaker", "Wisi", catalog="lina", params={"count": 3, "stack": "flown"})
    r = meyer.rig(hang, lina)
    assert r.array and r.flown and [round(c.z, 4) for c in r.cabinets] == [-0.1065, -0.3265, -0.5465]
    assert r.grid == pytest.approx((0.1675, 0.0219, False))
    assert dist(*r.links[0]) == pytest.approx(0.0394) and dist(*r.links[1]) == pytest.approx(0.067, abs=1.5e-3)
    assert dist(*r.links[2]) == pytest.approx(0.042)  # przedni łącznik między skrzyniami
    # Maksymalny uptilt, górna LINA −10°: łącznik środkowy ramy ma swoje 67 mm, front skrzyni poniżej spodu ramy.
    r = meyer.rig(Item("speaker", "Up", catalog="lina", params={"count": 2, "stack": "flown", "grid": "up", "splays": [10, 0]}), lina)
    assert r.grid[2] and r.cabinets[0].a == 10 and dist(*r.links[1]) == pytest.approx(0.067, abs=1.5e-3)
    assert meyer.point(r.cabinets[0], 0.1945, 0.1065)[1] < r.grid[1] - 0.0144
    # 11° między skrzyniami: tył skrzyń się nie przenika (zwężenie 5° + 5° i szczelina 7 mm z przodu).
    r = meyer.rig(Item("speaker", "Max", catalog="lina", params={"count": 2, "stack": "flown", "splays": [0, 11]}), lina)
    assert meyer.point(r.cabinets[0], -0.1945, -0.0745)[1] > meyer.point(r.cabinets[1], -0.1945, 0.0745)[1]
    # Stos na ramie: dolna LINA 0,083 m nad podłożem przy etykiecie 5; etykieta 11 (+6°) — tył tuż nad ramą.
    r = meyer.rig(Item("speaker", "Stos", catalog="lina", params={"count": 4, "stack": "ground"}), lina)
    assert r.cabinets[-1].z - 0.1065 == pytest.approx(0.083) and r.cabinets[0].z + 0.1065 == pytest.approx(0.076 + 4 * 0.22)
    r = meyer.rig(Item("speaker", "Stos", catalog="lina", params={"count": 3, "stack": "ground", "base": 11,
                                                                  "splays": [0, 2, 3]}), lina)
    assert [c.a for c in r.cabinets] == [-11, -9, -6]
    assert 0 < meyer.point(r.cabinets[-1], -0.1945, -0.0745)[1] - 0.076 < 0.002
    with pytest.raises(ValueError, match="GuideALinks"):
        meyer.rig(Item("speaker", "Zły", catalog="lina", params={"count": 2, "stack": "flown", "splays": [0, 1.5]}), lina)
    with pytest.raises(ValueError, match="górnej LINA"):
        meyer.rig(Item("speaker", "Zły", catalog="lina", params={"count": 2, "stack": "flown", "grid": "up", "splays": [0, 0]}), lina)
    with pytest.raises(ValueError, match="pierwszy kąt to 0"):
        meyer.rig(Item("speaker", "Zły", catalog="lina", params={"count": 2, "stack": "ground", "splays": [5, 0]}), lina)
    # MAPP 3D: górna LINA −5° pod ramą idzie do pochylenia ramy (kąt przy ramie 0), punkt ramy nad przodem górnej skrzyni.
    scene = Scene(name="t", catalog={"lina": lina, "lfc": lfc})
    scene.add(Item("speaker", "Pięć", x=1.0, z=6.0, tilt=2.0, catalog="lina",
                   params={"count": 2, "stack": "flown", "splays": [5, 1]}))
    row = speaker_rows(scene)[0]
    assert row["pochylenie"] == pytest.approx(7.0) and row["katy"] == [0.0, 1.0]
    top = meyer.rig(scene.items[0], lina).cabinets[0]
    x, z = meyer.point(top, 0.1945, 0.1065 + 0.04)
    expected = scene.items[0].matrix() @ np.array([x, 0.0, z, 1.0])
    assert (row["x"], row["z"]) == pytest.approx((expected[0], expected[2]), abs=1e-4)
    # Bryły: skrzynie z plików CAD Meyer (kolory ścian), rama i łączniki jako osobne części; 900-LFC: front maskownicy 316 mm
    # przed środkiem, spód 310,5 mm pod nim, 698 mm z uchwytami, za tyłem osłona złączy, nad górą łączniki.
    scene.add(Item("speaker", "Sub", x=3.0, catalog="lfc", params={"count": 2, "stack": "ground"}))
    parts, geo = expand_scene(scene)
    names = [p.name for p in parts]
    assert names.count("Meyer Sound LINA") == 2 and names.count(meyer.GRID_LABEL) == 1 and names.count(meyer.LINKS_LABEL) == 1
    assert names.count("Meyer Sound 900 LFC") == 2
    sub = next(p for p in parts if p.name == "Meyer Sound 900 LFC")
    mesh = geo.mesh(sub.geom_key)
    assert mesh.visual.kind == "face" and mesh.extents[1] == pytest.approx(0.698, abs=0.003)
    assert (mesh.bounds[1][0], mesh.bounds[0][2]) == pytest.approx((0.316, -0.3105), abs=0.002)
    assert geo.mesh(parts[0].geom_key).extents == pytest.approx((0.389, 0.515, 0.213), abs=0.003)
    assert next(p for p in parts if p.name == meyer.LINKS_LABEL).outline == "none"


def test_meyer_cad_models():
    """Modele z plików CAD Meyer Sound (data/meyer — te same pliki co public/models/meyer w CRM): układ skrzyni i ramy jak
    w olinowaniu (sworznie LINA, oś łącznika ramy), kolory ścian; bez pliku — bryła z rysunków."""
    root = Path(__file__).resolve().parents[2] / "public" / "models" / "meyer"
    for kind, name in meyer.CAD_FILES.items():
        path = meyer.CAD_DIR / name
        assert path.is_file(), name
        if root.is_dir():
            assert (root / name).read_bytes() == path.read_bytes(), f"{name}: inna kopia w public/models/meyer"
        mesh = meyer.cad_mesh(kind)
        assert mesh.visual.kind == "face" and len(mesh.faces) <= 12000
    lina = meyer.cad_mesh("LINA")
    assert lina.bounds[1][0] == pytest.approx(0.1945, abs=0.002) and lina.extents[2] == pytest.approx(0.213, abs=0.003)
    grid = meyer.cad_mesh("grid")
    assert grid.bounds[0][2] == pytest.approx(-0.0144, abs=0.0015) and grid.bounds[1][0] == pytest.approx(0.057, abs=0.0015)
    assert meyer.cad_mesh("grid-900").bounds[0][2] > 0.3105 and meyer.cad_mesh("caster-900").bounds[0][2] == pytest.approx(
        -0.3105 - meyer.CASTER_LIFT, abs=1e-3)
    # 900-LFC bez olinowania (łączniki MRK-900 w osobnym pliku, w tym samym układzie): łączniki wystają nad skrzynię.
    assert meyer.cad_mesh("900-LFC").bounds[1][2] < 0.312 and meyer.cad_mesh("rig-900").bounds[1][2] > 0.33


def test_meyer_lfc_caster_and_grid():
    """900-LFC (meyer.py, jak edytor w CRM): stos na wózku MCF-900 wyżej o wózek (najwyżej dwie skrzynie), grono pod ramą
    MG-LEOPARD/900 z katalogu — rama i wózek jako osobne części, wózek kołami na podłodze."""
    lfc = CatalogEntry(key="lfc", name="Sub", brand="Meyer Sound", model="900 LFC", size_m={"w": 0.698, "d": 0.632, "h": 0.621},
                       mapp={"model": "900-LFC", "groundstack": "900-LFC front facing"})
    lfc_grid = CatalogEntry(key="lfcg", name="Sub", brand="Meyer Sound", model="900 LFC", size_m={"w": 0.698, "d": 0.632, "h": 0.621},
                            mapp={"model": "900-LFC", "array_frame": "MG-LEOPARD"})
    r = meyer.rig(Item("speaker", "Wózek", catalog="lfc", params={"count": 2, "stack": "ground", "caster": True}), lfc)
    assert r.caster == r.cabinets[-1] and r.cabinets[-1].z - 0.3105 == pytest.approx(meyer.CASTER_LIFT) and not r.warnings
    assert "MCF-900" in meyer.rig(Item("speaker", "Trzy", catalog="lfc", params={"count": 3, "stack": "ground", "caster": True}),
                                  lfc).warnings[0]
    assert meyer.rig(Item("speaker", "Bez", catalog="lfc", params={"count": 2, "stack": "ground"}), lfc).caster is None
    assert meyer.rig(Item("speaker", "Wisi", catalog="lfc", params={"count": 2, "stack": "flown"}), lfc).grid is None
    r = meyer.rig(Item("speaker", "Wisi", catalog="lfcg", params={"count": 2, "stack": "flown"}), lfc_grid)
    assert r.grid == pytest.approx((0.0, -0.3105, False)) and r.grid_model == meyer.LFC_GRID
    scene = Scene(name="t", catalog={"lfc": lfc, "lfcg": lfc_grid})
    scene.add(Item("speaker", "Na wózku", x=1.0, catalog="lfc", params={"count": 2, "stack": "ground", "caster": True}))
    scene.add(Item("speaker", "Grono", x=3.0, z=5.0, catalog="lfcg", params={"count": 2, "stack": "flown"}))
    parts, geo = expand_scene(scene)
    names = [p.name for p in parts]
    assert names.count(meyer.CASTER_LABEL) == 1 and names.count(meyer.LFC_GRID_LABEL) == 1
    caster = next(p for p in parts if p.name == meyer.CASTER_LABEL)
    mesh = geo.mesh(caster.geom_key).copy()
    mesh.apply_transform(caster.matrix)
    assert mesh.bounds[0][2] == pytest.approx(0.0, abs=1e-3)
    frame = next(p for p in parts if p.name == meyer.LFC_GRID_LABEL)
    mesh = geo.mesh(frame.geom_key).copy()
    mesh.apply_transform(frame.matrix)
    assert 5.0 < mesh.bounds[0][2] < mesh.bounds[1][2] < 5.1
    # MAPP 3D: stos na wózku o wózek wyżej.
    row = next(r for r in speaker_rows(scene) if r["zestaw"] == "Na wózku")
    assert row["typ_mapp"] == MAPP_GROUNDSTACK and row["z"] == pytest.approx(meyer.CASTER_LIFT) and "MCF-900" in row["elementy"]


def test_meyer_lfc_rigging():
    """Olinowanie MRK-900 900-LFC (u399): w stosie do wyboru (``rigging``, domyślnie bez), podwieszone zawsze — część
    „Olinowanie MRK-900” na każdej skrzyni, bez pozycji magazynu."""
    lfc = CatalogEntry(key="lfc", name="Sub", brand="Meyer Sound", model="900 LFC", size_m={"w": 0.698, "d": 0.632, "h": 0.621},
                       mapp={"model": "900-LFC", "groundstack": "900-LFC front facing"})
    assert not meyer.rig(Item("speaker", "Stos", catalog="lfc", params={"count": 2, "stack": "ground"}), lfc).rigging
    assert meyer.rig(Item("speaker", "Stos", catalog="lfc", params={"count": 2, "stack": "ground", "rigging": True}), lfc).rigging
    assert meyer.rig(Item("speaker", "Wisi", catalog="lfc", params={"count": 2, "stack": "flown"}), lfc).rigging
    scene = Scene(name="t", catalog={"lfc": lfc})
    scene.add(Item("speaker", "Bez", x=1.0, catalog="lfc", params={"count": 2, "stack": "ground"}))
    scene.add(Item("speaker", "Z olinowaniem", x=3.0, catalog="lfc", params={"count": 3, "stack": "ground", "rigging": True}))
    parts, geo = expand_scene(scene)
    rigging = [p for p in parts if p.name == meyer.RIGGING_LABEL]
    assert len(rigging) == 3 and all(p.item.name == "Z olinowaniem" and p.catalog is None for p in rigging)
    tops = []
    for p in rigging:
        mesh = geo.mesh(p.geom_key).copy()
        mesh.apply_transform(p.matrix)
        tops.append(float(mesh.bounds[1][2]))
    assert max(tops) == pytest.approx(3 * 0.621 + 0.032, abs=0.005)  # łączniki nad górną skrzynią


def test_speaker_stack_cardioid(outputs, tmp_path):
    """Skrzynie w stosie (u437): skrzynia tyłem obrócona o 180° wokół swojego środka (bryły, olinowanie), w MAPP 3D osobny
    Individual Loudspeaker obrócony o 180° z punktem odniesienia na przodzie skrzyni; inne opóźnienie / polaryzacja — osobne
    wyjście procesora i uwaga z ustawieniami; Groundstacked tylko przy skrzyniach przodem z tymi samymi ustawieniami."""
    out, _, _ = outputs
    lfc = CatalogEntry(key="lfc", name="Sub", brand="Meyer Sound", model="900 LFC", size_m={"w": 0.698, "d": 0.632, "h": 0.621},
                       mapp={"model": "900-LFC", "groundstack": "900-LFC front facing"})
    box = CatalogEntry(key="box", name="Sub", size_m={"w": 0.5, "d": 0.6, "h": 0.5})
    cardioid = {"count": 3, "stack": "ground", "rear": [False, True, False], "delays": [0, 3.8, 0], "invert": [False, True, False]}
    scene = Scene(name="t", catalog={"lfc": lfc, "box": box})
    scene.add(Item("speaker", "SUB", x=2.0, y=1.0, rz=30.0, catalog="lfc", params=dict(cardioid, rigging=True)))
    scene.add(Item("speaker", "Wisi", x=5.0, z=4.0, catalog="box", params={"count": 2, "stack": "flown", "rear": [True, False]}))
    parts, geo = expand_scene(scene)
    forward = np.array([math.cos(math.radians(30)), math.sin(math.radians(30)), 0.0])
    cabinets = sorted((p for p in parts if p.item.name == "SUB" and p.catalog), key=lambda p: p.matrix[2, 3])
    assert len(cabinets) == 3
    facing = [float(np.dot(p.matrix[:3, 0], forward)) for p in cabinets]
    assert facing == pytest.approx([1.0, -1.0, 1.0])  # od dołu: środkowa tyłem
    # Obrót wokół środka korpusu (632 mm): przód skrzyni tyłem tam, gdzie tył pozostałych, wystające z tyłu części — z przodu.
    reach = []
    for p in cabinets[:2]:
        mesh = geo.mesh(p.geom_key).copy()
        mesh.apply_transform(p.matrix)
        along = (mesh.vertices[:, :2] - np.array([2.0, 1.0])) @ forward[:2]
        reach.append((float(along.min()), float(along.max())))
    assert reach[1] == pytest.approx((-reach[0][1], -reach[0][0]), abs=1e-3)
    assert reach[0][1] == pytest.approx(0.316, abs=1e-3)
    rigging = sorted((p for p in parts if p.name == meyer.RIGGING_LABEL and p.item.name == "SUB"), key=lambda p: p.matrix[2, 3])
    assert [float(np.dot(p.matrix[:3, 0], forward)) for p in rigging] == pytest.approx([1.0, -1.0, 1.0])
    hung = sorted((p for p in parts if p.item.name == "Wisi"), key=lambda p: -p.matrix[2, 3])
    assert [float(p.matrix[0, 0]) for p in hung] == pytest.approx([-1.0, 1.0])  # podwieszone od góry: górna tyłem
    rows = speaker_rows(scene)
    sub = {r["nazwa"]: r for r in rows if r["zestaw"].startswith("SUB")}
    assert set(sub) == {"SUB 1", "SUB 2", "SUB 3"} and {r["typ_mapp"] for r in sub.values()} == {MAPP_INDIVIDUAL}
    back = sub["SUB 2"]
    assert (back["kierunek"], back["opoznienie_ms"], back["polaryzacja"], back["obrot_z"]) == ("tyłem", 3.8, "−", -150.0)
    assert back["zestaw"] == "SUB TYŁ" and back["elementy"] == "skrzynia 2 z 3 (od dołu), tyłem"
    # punkt odniesienia: przód skrzyni tyłem — z tyłu stosu
    assert (back["x"], back["y"]) == pytest.approx((2.0 - 0.316 * forward[0], 1.0 - 0.316 * forward[1]), abs=1e-3)
    assert sub["SUB 1"]["zestaw"] == "SUB" and sub["SUB 1"]["kierunek"] == "przodem"
    assert sub["SUB 1"]["wyjscie"] != back["wyjscie"]
    # wszystkie przodem, to samo opóźnienie — jeden system Groundstacked na własnym wyjściu
    scene.items[0].params = {"count": 3, "stack": "ground", "delays": [2, 2, 2]}
    same = [r for r in speaker_rows(scene) if r["zestaw"].startswith("SUB")]
    assert len(same) == 1 and same[0]["typ_mapp"] == MAPP_GROUNDSTACK and same[0]["opoznienie_ms"] == 2
    scene.items[0].params = {"count": 3, "stack": "ground", "delays": [0, 0, 1.5]}
    assert {r["typ_mapp"] for r in speaker_rows(scene) if r["zestaw"].startswith("SUB")} == {MAPP_INDIVIDUAL}
    # projekt MAPP 3D: ustawienia wyjścia w raporcie i w uwagach sceny
    scene.items[0].params = dict(cardioid)
    rows = speaker_rows(scene)
    report = export_mapp_project(scene, rows, out / "t_mapp3d.dxf", tmp_path / "k.mapp", zones=[], mics=[],
                                 when=datetime(2026, 12, 8, 20, 0, 0))
    settings = report["ustawienia_wyjsc"]
    assert [(p["etykieta"], p["opoznienie_ms"], p["polaryzacja"]) for p in settings] == [("SUB TYŁ", 3.8, "−")]
    assert any("SUB TYŁ" in n and "3,8 ms" in n and "odwrócona" in n for n in scene.notes)
    assert validate_mapp_project(tmp_path / "k.mapp")["problemy"] == []
    # 900-LFC na podłożu: najwyżej trzy skrzynie (Meyer Sound)
    assert "najwyżej 3" in meyer.rig(Item("speaker", "Cztery", catalog="lfc", params={"count": 4, "stack": "ground"}), lfc).warnings[0]
    assert not meyer.rig(Item("speaker", "Trzy", catalog="lfc", params={"count": 3, "stack": "ground"}), lfc).warnings
    for bad in ({"rear": [True]}, {"delays": [0, 2000, 0]}, {"invert": [0, 1, 0]}):
        scene.items[0].params = {"count": 3, "stack": "ground", **bad}
        with pytest.raises(ValueError):
            speaker_rows(scene)


def test_lina_hardware_and_sub_pole():
    """Uchwyty LINA (u438): jarzmo MYA-MINA/LINA podwieszone (3 LINA, oś 412,4 mm pod punktem, pochylenie wokół sworznia, jarzmo
    pionowo) i na sztycy (odwrócone na adapterze, oś 505,2 mm nad sztycą), uchwyt U MUB-MINA/LINA (spód LINA 18,5 mm nad płytą,
    oś sztycy 14,2 mm przed środkiem skrzyni), limity Meyer Sound; w MAPP 3D skrzynie osobno z kątem. Sztyca Gravity w gnieździe
    subwoofera od wierzchu stosu (SP 2332 B do 1,40 m, dłuższa TLS P 431)."""
    lina = CatalogEntry(key="lina", name="LINA", brand="Meyer Sound", model="LINA", size_m={"w": 0.515, "d": 0.389, "h": 0.213},
                        mapp={"model": "LINA", "array_frame": "MG-MINA forward"})
    lfc = CatalogEntry(key="lfc", name="Sub", brand="Meyer Sound", model="900 LFC", size_m={"w": 0.698, "d": 0.632, "h": 0.621},
                       mapp={"model": "900-LFC", "groundstack": "900-LFC front facing"})
    scene = Scene(name="t", catalog={"lina": lina, "lfc": lfc})
    scene.add(Item("speaker", "MYA", x=1.0, z=6.0, tilt=20.0, catalog="lina", params={"count": 3, "stack": "flown", "hardware": "mya"}))
    scene.add(Item("speaker", "SUB", x=4.0, y=1.0, rz=30.0, catalog="lfc", params={"count": 2, "stack": "ground", "pole": 1.0}))
    scene.add(Item("speaker", "TOP", x=4.0, y=1.0, z=2.242, rz=30.0, tilt=-5.0, catalog="lina",
                   params={"count": 2, "stack": "ground", "hardware": "mub"}))
    r = meyer.rig(scene.items[0], lina)
    assert r.hardware and r.hardware.kind == "mya" and not r.array and r.hardware.pivot == pytest.approx((0.0, -0.4124))
    assert [k for k, _ in r.hardware.parts] == ["yoke", "mpa3"]
    parts, geo = expand_scene(scene)
    mya = [p for p in parts if p.item.name == "MYA"]
    yoke = next(p for p in mya if p.name == "Jarzmo MYA-MINA/LINA")
    # jarzmo pionowo (pochylenie elementu zniesione), wierzch płytki w punkcie zawieszenia
    assert yoke.matrix[:3, :3] == pytest.approx(np.eye(3), abs=1e-9)
    mesh = geo.mesh(yoke.geom_key).copy()
    mesh.apply_transform(yoke.matrix)
    assert float(mesh.vertices[:, 2].max()) == pytest.approx(6.0 + 0.0005, abs=1e-6)
    # środkowa LINA: środek 10,6 mm za osią sworznia, obrócona o 20° wokół niego
    cabs = sorted((p for p in mya if p.catalog), key=lambda p: -p.matrix[2, 3])
    t = math.radians(20)
    assert cabs[1].matrix[:3, 3] == pytest.approx((1.0 - 0.0106 * math.cos(t), 0.0, 6.0 - 0.4124 + 0.0106 * math.sin(t)), abs=1e-6)
    assert float(cabs[1].matrix[2, 0]) == pytest.approx(-math.sin(t), abs=1e-9)
    assert any(p.name == "Płytki MPA-3-MINA/LINA" for p in mya)
    # sztyca w subwooferze od wierzchu stosu (2 × 621 mm)
    pole = next(p for p in parts if p.item.name == "SUB" and p.name.startswith("Sztyca Gravity"))
    assert pole.name == "Sztyca Gravity SP 2332 B"
    pm = geo.mesh(pole.geom_key)
    assert (float(pm.bounds[0][2]), float(pm.bounds[1][2])) == pytest.approx((1.242, 2.242), abs=1e-6)
    scene.items[1].params = {"count": 2, "stack": "ground", "pole": 2.0}
    parts2, _ = expand_scene(scene)
    assert any(p.name == "Sztyca Gravity TLS P 431" for p in parts2)
    # uchwyt U na adapterze: spód dolnej LINA 92,8 + 18,5 mm nad sztycą, oś sztycy 14,2 mm przed środkiem skrzyni
    top = meyer.rig(scene.items[2], lina)
    assert top.hardware.kind == "mub" and top.hardware.adapter and not top.warnings
    assert [k for k, _ in top.hardware.parts] == ["ubracket", "ubolt", "ubolt", "adapter"]
    tb = [p for p in parts if p.item.name == "TOP"]
    assert {p.name for p in tb} >= {"Uchwyt MUB-MINA/LINA", "Adapter na sztycę 35 mm"}
    bracket = next(p for p in tb if p.name == "Uchwyt MUB-MINA/LINA")
    assert bracket.matrix[2, 0] == pytest.approx(0.0, abs=1e-9)  # uchwyt poziomo mimo pochylenia
    # MAPP 3D: skrzynie osobno, kąt skrzyni = pochylenie elementu + 0
    rows = [row for row in speaker_rows(scene) if row["zestaw"] == "TOP"]
    assert len(rows) == 2 and {row["typ_mapp"] for row in rows} == {MAPP_INDIVIDUAL}
    assert [row["pochylenie"] for row in rows] == [-5.0, -5.0]
    assert "uchwyt MUB-MINA/LINA na adapterze 35 mm" in rows[0]["elementy"]
    mrows = [row for row in speaker_rows(scene) if row["zestaw"] == "MYA"]
    assert len(mrows) == 3 and [row["pochylenie"] for row in mrows] == [20.0, 20.0, 20.0]
    # punkt odniesienia środkowej: przód skrzyni (194,5 mm przed środkiem) po obrocie wokół sworznia
    fx = -0.0106 + 0.1945
    assert mrows[1]["x"] == pytest.approx(1.0 + fx * math.cos(t), abs=1e-3)
    assert mrows[1]["z"] == pytest.approx(6.0 - 0.4124 - fx * math.sin(t), abs=1e-3)
    # limity: jarzmo podwieszone do 3, na sztycy do 2; uchwyt U do 2 i pochylenie kilku LINA 0 / +5 / +10
    four = meyer.rig(Item("speaker", "x", catalog="lina", params={"count": 4, "stack": "flown", "hardware": "mya"}), lina)
    assert "najwyżej 3" in four.warnings[0]
    assert meyer.rig(Item("speaker", "x", catalog="lina", tilt=-3.0, params={"count": 2, "stack": "ground", "hardware": "mub"}), lina).warnings
    floor = meyer.rig(Item("speaker", "x", catalog="lina", params={"count": 1, "stack": "ground", "hardware": "mub", "pole_mount": False}), lina)
    assert not floor.hardware.adapter and floor.cabinets[0].z == pytest.approx(0.0185 + 0.1065)
    pole_mya = meyer.rig(Item("speaker", "x", catalog="lina", params={"count": 2, "stack": "ground", "hardware": "mya"}), lina)
    assert pole_mya.hardware.inverted and pole_mya.hardware.pivot[1] == pytest.approx(0.5052)
    assert pole_mya.cabinets[1].z == pytest.approx(0.5052 - 0.1077)
    # MUB podwieszony — bez uchwytu; nieznany uchwyt — błąd
    assert meyer.rig(Item("speaker", "x", catalog="lina", params={"count": 2, "stack": "flown", "hardware": "mub"}), lina).hardware is None
    with pytest.raises(ValueError):
        meyer.rig(Item("speaker", "x", catalog="lina", params={"count": 2, "stack": "flown", "hardware": "x"}), lina)
    with pytest.raises(ValueError):
        scene.items[1].params = {"count": 2, "stack": "ground", "pole": 5}
        expand_scene(scene)
    # siatki uchwytów: wymiary z rysunku LINA 2D
    yb = meyer.hardware_mesh("yoke").bounds
    assert (float(yb[1][2]), float(yb[1][1])) == pytest.approx((0.4129, 0.2861 + 0.025), abs=1e-4)
    ub = meyer.hardware_mesh("ubracket").bounds
    assert (float(ub[0][0]), float(ub[1][2])) == pytest.approx((-0.0762, 0.1087), abs=1e-4)
    assert float(meyer.hardware_mesh("adapter").bounds[1][2]) == pytest.approx(0.0928, abs=1e-6)


def test_mub_reversed_and_splays():
    """u444 (jak `hardwareRig` w CRM): uchwyt U przy pochyleniu w dół obrócony o 180° — przednia śruba skrzyni w przednim otworze osi
    szczeliny, obrót wokół niej; dwie LINA w górę — obrót wokół przedniej śruby (dół szczeliny); śruby w punktach dolnej skrzyni;
    kąty między skrzyniami na tylnych GuideALinks (skrzynia na uchwycie przy pochyleniu); MAPP 3D z kątami skrzyń."""
    lina = CatalogEntry(key="lina", name="LINA", brand="Meyer Sound", model="LINA", size_m={"w": 0.515, "d": 0.389, "h": 0.213},
                        mapp={"model": "LINA", "array_frame": "MG-MINA forward"})
    A = 0.0928

    def rig(params, tilt=0.0):
        return meyer.rig(Item("speaker", "x", catalog="lina", tilt=tilt, params=params), lina)

    up = rig({"count": 1, "stack": "ground", "hardware": "mub"})
    assert not up.hardware.reversed and up.hardware.pivot == pytest.approx((-0.0635, A + 0.0635))
    assert (up.cabinets[0].x, up.cabinets[0].z) == pytest.approx((-0.0142, A + 0.0185 + 0.1065))
    down = rig({"count": 1, "stack": "ground", "hardware": "mub"}, 5.0)
    assert down.hardware.reversed and down.hardware.pivot == pytest.approx((0.0635, A + 0.0635)) and not down.warnings
    assert [k for k, _ in down.hardware.parts] == ["ubracket-back", "ubolt", "ubolt", "adapter"]
    bolts = [pose for k, pose in down.hardware.parts if k == "ubolt"]
    # przednia śruba po pochyleniu w osi obrotu (położenia części bez pochylenia elementu — obrót o −5° wokół początku)
    t = math.radians(5.0)
    fx, fz = bolts[1].x, bolts[1].z
    assert (fx * math.cos(t) + fz * math.sin(t), -fx * math.sin(t) + fz * math.cos(t)) == pytest.approx((0.0635, A + 0.0635), abs=1e-9)
    assert math.hypot(bolts[1].x - bolts[0].x, bolts[1].z - bolts[0].z) == pytest.approx(0.12547, abs=2e-4)
    two = rig({"count": 2, "stack": "ground", "hardware": "mub"}, -10.0)
    assert not two.hardware.reversed and two.hardware.pivot == pytest.approx((0.06149, A + 0.05257)) and not two.warnings
    assert rig({"count": 2, "stack": "ground", "hardware": "mub"}, 5.0).warnings  # dwie w dół — poza Meyer Sound
    assert rig({"count": 1, "stack": "ground", "hardware": "mub"}, 12.0).warnings
    splayed = rig({"count": 2, "stack": "ground", "hardware": "mub", "splays": [0, 5]}, -5.0)
    assert [c.a for c in splayed.cabinets] == pytest.approx([-5.0, 0.0])  # bez pochylenia elementu: górna 5° w górę względem dolnej
    y3 = rig({"count": 3, "stack": "flown", "hardware": "mya", "splays": [0, 2, 3]}, 4.0)
    assert [c.a for c in y3.cabinets] == pytest.approx([-2.0, 0.0, 3.0])
    hb, hbb = meyer.hardware_mesh("ubracket").bounds, meyer.hardware_mesh("ubracket-back").bounds
    assert float(hb[0][0]) == pytest.approx(-float(hbb[1][0])) and float(hb[1][2]) == pytest.approx(float(hbb[1][2]))
    assert meyer.hardware_mesh("ubolt").bounds[1][1] == pytest.approx(0.24025 + 0.008)
    scene = Scene(name="mub", catalog={"lina": lina})
    scene.add(Item("speaker", "M", x=1.0, catalog="lina", tilt=5.0, params={"count": 1, "stack": "ground", "hardware": "mub"}))
    parts, _ = expand_scene(scene)
    assert sum(p.name == "Śruby uchwytu MUB-MINA/LINA" for p in parts) == 2
    assert [r["pochylenie"] for r in speaker_rows(scene)] == [5.0]


def test_stage_decks_and_cover():
    """Scena (u399): podesty 1 × 2 m z ramą aluminiową, sklejką i nogami (kolory ścian, szczeliny między podestami), obicie —
    wysłona w fałdach, koc albo płyty HIPS na wybranych stronach, kolor z edytora; dawne ``skirt`` dalej działa."""
    from mavinci_cad.geometry import DECK_FRAME, DECK_TOP, STAGE_COVERS, STAGE_TOP_COVERS, _hex_rgba

    def stage(params):
        scene = Scene(name="t")
        scene.add(Item("stage", "Scena", params={"width": 6.0, "depth": 4.0, "height": 0.6, "deck": {"w": 1.0, "d": 2.0, "t": 0.09},
                                                  **params}))
        return expand_scene(scene)

    parts, geo = stage({"skirt": True})
    decks = [p for p in parts if p.name.startswith("Podest")]
    assert len(decks) == 12 and [p.name for p in parts if not p.name.startswith("Podest")] == ["Wysłona sceny"]
    deck = geo.mesh(decks[0].geom_key)
    colors = {tuple(c[:3]) for c in deck.visual.face_colors}
    assert colors == {_hex_rgba(DECK_FRAME)[:3], _hex_rgba(DECK_TOP)[:3]}
    assert deck.extents[0] == pytest.approx(2.0 - 0.004) and deck.bounds[1][2] == pytest.approx(0.602)
    assert deck.bounds[0][2] == pytest.approx(0.0)  # nogi do podłogi
    _, plain = stage({"skirt": False})
    assert not [k for k in plain.cache if k.startswith("cover")]
    for cover, sides, count in (("molton", "front", 1), ("hips", "three", 3), ("skirt", "all", None)):
        parts, geo = stage({"cover": cover, "cover_sides": sides, "cover_color": "#aa0000"})
        part = next(p for p in parts if p.name == STAGE_COVERS[cover][0])
        assert part.color == pytest.approx((170 / 255, 0, 0, 1.0))
        mesh = geo.mesh(part.geom_key)
        pieces = mesh.split(only_watertight=False)
        if count:
            # Koc i HIPS (u401) jednolite: jeden panel na każdy obity bok (bez szczelin między podestami), do wierzchu sceny.
            assert len(pieces) == count
            assert mesh.bounds[1][2] == pytest.approx(0.602) and mesh.bounds[0][2] == pytest.approx(0.005)
        else:
            assert len(pieces) > 4 * 10  # wysłona dookoła z fałdami
            assert mesh.bounds[1][2] == pytest.approx(0.598) and mesh.bounds[0][2] == pytest.approx(0.005)
    # Pokrycie wierzchu (u401): płyta na całym wierzchu w swoim kolorze; przy kocu / HIPS-ie na bokach — do ich zewnętrznej strony.
    for cover, sides, top, o in (("hips", "three", "molton", 0.009), ("skirt", "three", "hips", 0.0), ("none", "all", "hips", 0.0),
                                 ("molton", "all", "hips", 0.011)):
        parts, geo = stage({"cover": cover, "cover_sides": sides, "top_cover": top, "top_color": "#00aa00"})
        part = next(p for p in parts if p.name == STAGE_TOP_COVERS[top][0])
        assert part.color == pytest.approx((0, 170 / 255, 0, 1.0))
        mesh = geo.mesh(part.geom_key)
        back = 4.0 + (o if sides == "all" else 0.0)
        assert mesh.bounds[0] == pytest.approx([-back, -3.0 - o, 0.6025]) and mesh.bounds[1] == pytest.approx([o, 3.0 + o, 0.606])
        if cover in ("molton", "hips"):
            side = geo.mesh(next(p for p in parts if p.name == STAGE_COVERS[cover][0]).geom_key)
            assert side.bounds[1][2] == pytest.approx(0.606)  # boki do wierzchu płyty
    parts, _ = stage({"cover": "skirt"})
    assert not [p for p in parts if p.name in ("Koc na wierzchu sceny", "HIPS na wierzchu sceny")]
    with pytest.raises(ValueError, match="top_cover"):
        stage({"top_cover": "dywan"})
    with pytest.raises(ValueError, match="cover"):
        stage({"cover": "brokat"})


def test_floor_pattern():
    """Podłoga sali z edytora (u399, ``venue.floor``): płytki i deski jako wzór kolorów ścian na wierzchu (pole jak obrys), wykładzina
    i beton — jeden kolor; bez opisu — jak dotąd."""
    from mavinci_cad.geometry import FLOOR_KINDS, floor_pattern_mesh, floor_spec

    assert floor_spec(None) is None and floor_spec({"kind": "marmur"}) is None
    assert floor_spec({"kind": "tile"}) == ("tile", FLOOR_KINDS["tile"], 0.0)
    assert floor_spec({"kind": "wood", "color": "#ABCDEF", "angle": -30}) == ("wood", "#abcdef", -30.0)
    ell = [[(0, 0), (6, 0), (6, 2), (2, 2), (2, 5), (0, 5)]]
    for kind, colors, angle in (("tile", 4, 0.0), ("wood", 6, 0.0), ("wood", 6, 37.0), ("carpet", 1, 0.0)):
        mesh = floor_pattern_mesh(ell, kind, FLOOR_KINDS[kind], angle)
        top = mesh.triangles_center[:, 2] > -1e-9
        assert mesh.area_faces[top].sum() == pytest.approx(18.0)
        assert len(np.unique(mesh.visual.face_colors[top], axis=0)) == colors
        assert np.all(mesh.face_normals[top][:, 2] > 0.99)
    parts, geo = venue_parts({}, [], 3.0, (0, 0, 20, 20), floor={"kind": "carpet", "color": "#112233"})
    floor = next(p for p in parts if p.name == "Sala — podłoga")
    assert floor.color == pytest.approx((0x11 / 255, 0x22 / 255, 0x33 / 255, 1.0)) and geo.cache["venue:floor"].bounds[1][0] == pytest.approx(20)



def _floor_sample_png(path: Path) -> Path:
    """Próbka 64 × 64 px w ćwiartkach: lewa góra czerwona, prawa góra zielona, lewy dół niebieski, prawy dół żółty."""
    from PIL import Image

    image = Image.new("RGB", (64, 64), (200, 0, 0))
    image.paste((0, 160, 0), (32, 0, 64, 32))
    image.paste((0, 0, 200), (0, 32, 32, 64))
    image.paste((230, 200, 0), (32, 32, 64, 64))
    image.save(path)
    return path


def test_floor_sample(tmp_path):
    """Podłoga ze zdjęcia (u407): próbka powtarzana co jej wymiar jako mozaika kratek, prosto patrząc z góry (prawo obrazu w +X,
    góra w +Y — jak w edytorze), pole jak obrys; zły wymiar albo brak pliku — bez próbki; wzór drobniejszy niż kratka — kolor
    próbki; nawierzchnia parkietu na płycie 5 mm, próbki od narożnika (0, −szer./2)."""
    from mavinci_cad.geometry import FLOOR_SAMPLE_CELLS, FLOOR_SAMPLE_COLORS, floor_pattern_mesh, floor_sample, floor_spec

    png = str(_floor_sample_png(tmp_path / "probka.png"))
    spec = {"kind": "photo", "color": "#776655", "angle": 0, "image": png, "tile": [1.0, 0.5]}
    assert floor_spec(spec) == ("photo", "#776655", 0.0)
    assert floor_sample(spec) == (png, 1.0, 0.5)
    for bad in ({**spec, "tile": [0.01, 0.5]}, {**spec, "tile": [1.0]}, {**spec, "tile": None}, {**spec, "tile": [float("nan"), 1.0]},
                {**spec, "image": str(tmp_path / "brak.png")}, {**spec, "kind": "tile"}):
        assert floor_sample(bad) is None

    def color_at(mesh, x, y):
        top = np.flatnonzero(mesh.triangles_center[:, 2] > -1e-9)
        c = mesh.triangles_center[top]
        k = top[int(np.argmin((c[:, 0] - x) ** 2 + (c[:, 1] - y) ** 2))]
        return tuple(int(v) for v in mesh.visual.face_colors[k][:3])

    red, green, blue, yellow = (200, 0, 0), (0, 160, 0), (0, 0, 200), (230, 200, 0)
    mesh = floor_pattern_mesh([[(0, 0), (4, 0), (4, 2), (0, 2)]], "photo", "#776655", 0.0, sample=floor_sample(spec))
    top = mesh.triangles_center[:, 2] > -1e-9
    assert mesh.area_faces[top].sum() == pytest.approx(8.0)
    assert np.all(mesh.face_normals[top][:, 2] > 0.99)
    assert 4 <= len(np.unique(mesh.visual.face_colors[top], axis=0)) <= FLOOR_SAMPLE_COLORS
    assert top.sum() < 3 * FLOOR_SAMPLE_CELLS
    # Próbka 1 × 0,5 m: od osi X w górę — dół obrazu, w prawo — lewa strona; powtórzona co 1 m i co 0,5 m.
    assert [color_at(mesh, x, y) for x, y in ((0.25, 0.375), (0.75, 0.375), (0.25, 0.125), (0.75, 0.125))] == [red, green, blue, yellow]
    assert [color_at(mesh, x, y) for x, y in ((3.25, 1.875), (2.75, 1.125))] == [red, yellow]
    # Obrót wzoru o 90°: oś X próbki wzdłuż +Y rzutu.
    turned = floor_pattern_mesh([[(-2, 0), (0, 0), (0, 4), (-2, 4)]], "photo", "#776655", 90.0, sample=floor_sample(spec))
    assert [color_at(turned, -x, y) for y, x in ((0.25, 0.375), (0.75, 0.125))] == [red, yellow]
    # Wzór drobniejszy niż kratka mozaiki na tej podłodze (4 mln próbek) — jeden kolor próbki.
    fine = floor_pattern_mesh([[(0, 0), (100, 0), (100, 100), (0, 100)]], "photo", "#776655", 0.0,
                              sample=floor_sample({**spec, "tile": [0.05, 0.05]}))
    assert np.unique(fine.visual.face_colors[fine.triangles_center[:, 2] > -1e-9], axis=0).tolist() == [[0x77, 0x66, 0x55, 255]]
    # Bez próbki i z uszkodzonym plikiem — kolor próbki.
    (tmp_path / "zla.png").write_bytes(b"nie obraz")
    for sample in (None, (str(tmp_path / "zla.png"), 1.0, 0.5)):
        plain = floor_pattern_mesh([[(0, 0), (4, 0), (4, 2), (0, 2)]], "photo", "#776655", 0.0, sample=sample)
        assert len(np.unique(plain.visual.face_colors, axis=0)) == 1

    # Nawierzchnia parkietu (``params.floor``): na płycie 5 mm, wzdłuż parkietu (obrócony o 90°), próbki od narożnika (0, −szer./2).
    scene = Scene(name="t")
    scene.add(Item("dance_floor", "Parkiet", x=1.0, y=2.0, rz=90.0, params={"length": 4.0, "width": 2.2, "floor": spec}))
    scene.add(Item("dance_floor", "Parkiet bez nawierzchni", params={"length": 4.0, "width": 2.0}))
    parts, geo = expand_scene(scene)
    surfaced = next(p for p in parts if p.name == "Parkiet")
    floor = geo.mesh(surfaced.geom_key)
    assert np.allclose(floor.bounds, [[0.0, -1.1, 0.0], [4.0, 1.1, 0.005]])
    assert surfaced.color == pytest.approx((0x77 / 255, 0x66 / 255, 0x55 / 255, 1.0))
    assert [color_at(floor, x, y) for x, y in ((0.25, -1.1 + 0.375), (0.75, -1.1 + 0.125), (3.75, 1.1 - 0.325))] == [red, yellow, green]
    assert np.allclose(surfaced.matrix[:3, 3], [1.0, 2.0, 0.0])
    plain = next(p for p in parts if p.name == "Parkiet bez nawierzchni")
    assert len(geo.mesh(plain.geom_key).faces) == 12

def test_floor_zones(tmp_path):
    """Strefy podłogi (u411, ``venue.floor_zones``): płyta 2 mm na podłodze sali w obrysie strefy, nawierzchnia jak podłoga sali
    (wzór albo próbka ze zdjęcia), bez opisu — wykładzina; błędny obrys — pominięty."""
    from mavinci_cad.geometry import FLOOR_KINDS

    png = str(_floor_sample_png(tmp_path / "probka.png"))
    zones = [
        {"ring": [[0, 0], [4, 0], [4, 3], [0, 3]], "floor": {"kind": "photo", "color": "#776655", "angle": 0, "image": png, "tile": [1.0, 1.0]}},
        {"ring": [[5, 0], [8, 0], [8, 2]]},
        {"ring": [[0, 0], [1, 0]]},
        {"ring": "zle"},
    ]
    parts, geo = venue_parts({}, [], 3.0, (0, 0, 10, 10), floor={"kind": "wood"}, floor_zones=zones)
    names = [p.name for p in parts if p.name.startswith("Sala — strefa")]
    assert names == ["Sala — strefa podłogi 1", "Sala — strefa podłogi 2"]
    # Kolejność nachodzących stref: następna o 0,5 mm wyżej (od podłogi sali, bez szczeliny).
    assert np.allclose(geo.mesh(next(p.geom_key for p in parts if p.name.endswith("2"))).bounds[:, 2], [0, 0.0025])
    photo = geo.mesh(next(p.geom_key for p in parts if p.name.endswith("1")))
    assert np.allclose(photo.bounds, [[0, 0, 0], [4, 3, 0.002]])
    top = photo.triangles_center[:, 2] > 0.002 - 1e-9
    assert photo.area_faces[top].sum() == pytest.approx(12.0)
    assert len(np.unique(photo.visual.face_colors[top], axis=0)) >= 4
    carpet = next(p for p in parts if p.name.endswith("2"))
    assert carpet.color == pytest.approx(tuple(int(FLOOR_KINDS["carpet"][i:i + 2], 16) / 255 for i in (1, 3, 5)) + (1.0,))
    assert geo.mesh(carpet.geom_key).area_faces.max() > 0

def test_mapp_project(outputs):
    """Projekt .mapp: części jak w zapisie MAPP 3D, wszystkie skrzynie, predykcja na widowni, mikrofony."""
    out, report, _ = outputs
    check = validate_mapp_project(out / "t_mapp3d.mapp")
    assert check["poprawny"], check["problemy"]
    assert (check["glosniki_indywidualne"], check["systemy_groundstacked"], check["grona"], check["skrzynie"]) == (4, 2, 2, 16)
    assert check["powierzchnie_predykcji"] == 4 and check["mikrofony"] == 3
    assert check["rysunek"] == ["t_mapp3d.dxf"]
    info = report["mapp3d"]["projekt"]
    assert list(info["wyjscia"]) == ["SUB L", "MAIN L", "FF L", "DELAY L", "SUB R", "MAIN R", "FF R", "DELAY R"]
    assert info["pobor_pradu_230V_A"] == pytest.approx(2 * 5.0 + 8 * 1.16 + 4 * 1.0 + 0.3)
    assert info["uwagi"] == []
    with zipfile.ZipFile(out / "t_mapp3d.mapp") as z:
        assert z.namelist() == ["compassimport.xml", "deviceconfiguration.xml", "geometry.xml", "loudspeaker.xml",
                                "measurementviewer.xml", "microphone.xml", "project.xml", "t_mapp3d.dxf"]
        assert z.read("t_mapp3d.dxf") == (out / "t_mapp3d.dxf").read_bytes()
        speakers = ET.fromstring(z.read("loudspeaker.xml"))
        project = ET.fromstring(z.read("project.xml"))
        device = ET.fromstring(z.read("deviceconfiguration.xml"))
    main = next(ls for ls in speakers.iter("FlownLSArray") if ls.findtext("Name") == "MAIN L")
    # Rama nad gronem 4 × LINA stojącym na ramie MG-MINA/LINA na 2 × 900-LFC: wierzch subów 1,242 m + rama 0,076 m
    # + 4 × 0,22 m + 0,04 m.
    assert [float(main.findtext(t)) for t in ("X", "Y", "Z")] == pytest.approx([0.665, -3.533, 2.238], abs=6e-4)
    assert (main.findtext("AnchorPoint"), main.findtext("ToeAngle"), main.findtext("ReferencePoint")) == ("0", "5", "Front")
    elements = main.findall("FlownLSElement")
    assert [e.findtext("Name") for e in elements] == ["MG-MINA forward"] + ["LINA"] * 4
    assert elements[0].findtext("OutputChannelName") == "" and elements[1].findtext("OutputChannelName") == "MAIN L"
    sub = next(ls for ls in speakers.iter("GroundStackedLSArray") if ls.findtext("Name") == "SUB L")
    assert sub.findtext("ReferencePoint") == "Front"
    assert [e.findtext("Name") for e in sub.iter("GroundStackedLSElement")] == ["900-LFC", "900-LFC front facing"]
    assert device.find("SignalProcessor").findtext("Output2_Label") == "MAIN L"
    assert device.find("SNAPSHOT").findtext("Output2_Label") == "Output Channel 2"  # nastawy fabryczne bez zmian
    dxf_layer = [layer for layer in project.iter("layer") if layer.findtext("dxfFileName")]
    assert len(dxf_layer) == 1 and dxf_layer[0].findtext("dxfUnits") == "Meters"
    names = [e.findtext("dxfSublayerName") for e in dxf_layer[0].iter("DXFSubLayer")]
    assert "NAGLOSNIENIE" in names and names == sorted(names)
    assert project.findtext("gridLimits/xMax") == "25" and project.findtext("gridLimits/yMin") == "-15"


def test_mapp_project_is_deterministic(outputs, tmp_path):
    out, _, scene = outputs
    rows = speaker_rows(scene)
    when = datetime(2026, 12, 5, 12, 0, 0)
    for name in ("a.mapp", "b.mapp"):
        export_mapp_project(scene, rows, out / "t_mapp3d.dxf", tmp_path / name, zones=[], mics=[], when=when)
    assert (tmp_path / "a.mapp").read_bytes() == (tmp_path / "b.mapp").read_bytes()


def test_audience_zones_cut_out_rotated_dance_floor():
    scene = Scene(name="t")
    scene.add(Item("stage", "Scena"))  # widownia od 1 m przed sceną (u463: tylko ze sceną)
    scene.add(Item("dance_floor", "Parkiet", x=4.0, y=-1.0, rz=30.0, params={"length": 5.0, "width": 4.0}))
    walls = {"MURY": np.array([[[-2.0, -8.5, 0.0], [20.5, -8.5, 0.0]], [[20.5, -8.5, 0.0], [20.5, 8.5, 0.0]],
                               [[20.5, 8.5, 0.0], [-2.0, 8.5, 0.0]]])}
    zones = audience_zones(scene, walls, ["MURY"])
    room = (20.0 - 1.0) * (8.0 - -8.0)
    seated = [z for z in zones if z["wysokosc_uszu"] == SEATED_EAR_M]
    standing = [z for z in zones if z["wysokosc_uszu"] == STANDING_EAR_M]
    # wierzchołki zaokrąglone do 0,1 mm
    assert len(standing) == 1 and _area(standing[0]["punkty"]) == pytest.approx(20.0, abs=5e-3)
    assert sum(_area(z["punkty"]) for z in seated) == pytest.approx(room - 20.0, abs=5e-3)
    assert all(_area(z["punkty"]) > 0 for z in zones)  # przeciwnie do ruchu wskazówek — normalna w górę
    mics = microphones(zones)
    assert [m["nazwa"] for m in mics] == ["Sala — środek", "Sala — tył", "Parkiet"]
    assert mics[-1]["z"] == STANDING_EAR_M


def _vector_plan_pdf(path: Path, with_dimensions: bool = True) -> None:
    """Rzut 1:100 jak z ArchiCAD: sala 10 × 6 m, kreskowanie, linie wymiarowe z kreskami 45° i opisami w cm."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    matplotlib.rcParams["pdf.fonttype"] = 42
    fig = plt.figure(figsize=(160 / 25.4, 110 / 25.4))
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_xlim(0, 160)
    ax.set_ylim(0, 110)
    ax.set_axis_off()
    ax.plot([20, 120, 120, 20, 20], [20, 20, 80, 80, 20], color="black", lw=2.0)  # ściany (mm na papierze)
    for x in range(25, 120, 5):
        ax.plot([x, x], [21, 79], color="0.5", lw=0.3)  # kreskowanie
    if with_dimensions:
        def row(y, ticks, labels):
            ax.plot([ticks[0], ticks[-1]], [y, y], color="black", lw=0.1)
            for t in ticks:
                ax.plot([t - 1, t + 1], [y - 1, y + 1], color="black", lw=0.7)
            for (a, b), text in zip(zip(ticks[:-1], ticks[1:]), labels):
                ax.text((a + b) / 2, y + 0.4, text, ha="center", va="bottom", fontsize=6)
        row(12, [20, 70, 120], ["500", "500"])
        row(6, [20, 120], ["1 000"])
        row(88, [20, 45, 70, 95, 120], ["250", "250", "250", "250"])
    fig.savefig(path)
    plt.close(fig)


def test_pdf_plan_scale_from_dimensions(tmp_path):
    pytest.importorskip("pdfplumber")
    from mavinci_cad.pdf_plan import pdf_to_dxf
    from mavinci_cad.venue import VenueTransform, read_venue

    _vector_plan_pdf(tmp_path / "plan.pdf")
    info = pdf_to_dxf(tmp_path / "plan.pdf", tmp_path / "plan.dxf")
    assert info["skala"]["skala_na_papierze"] == "1:100" and info["skala"]["wymiary_zgodne"] == 7
    assert info["skala"]["m_na_pt"] == pytest.approx(0.1 * 25.4 / 72, rel=1e-3)
    walls = next(r["warstwa"] for r in info["warstwy"] if r["grubosc_pt"] == 2.0)
    hatch = next(r["warstwa"] for r in info["warstwy"] if r["kolor"] == "#808080")
    venue = read_venue(tmp_path / "plan.dxf")
    pts = venue.segments[walls].reshape(-1, 3)
    assert np.ptp(pts[:, 0]) == pytest.approx(10.0, abs=0.01) and np.ptp(pts[:, 1]) == pytest.approx(6.0, abs=0.01)
    skipped = pdf_to_dxf(tmp_path / "plan.pdf", tmp_path / "bez.dxf", skip_layers=[hatch])
    assert hatch not in read_venue(tmp_path / "bez.dxf").segments
    assert next(r for r in skipped["warstwy"] if r["warstwa"] == hatch)["pominieta"] is True


def test_pdf_plan_without_dimensions_needs_scale(tmp_path):
    pytest.importorskip("pdfplumber")
    from mavinci_cad.pdf_plan import PdfPlanError, pdf_to_dxf

    _vector_plan_pdf(tmp_path / "plan.pdf", with_dimensions=False)
    with pytest.raises(PdfPlanError, match=r"podaj skalę ręcznie \(np. 1:100\) albo wgraj rzut w DXF"):
        pdf_to_dxf(tmp_path / "plan.pdf", tmp_path / "plan.dxf")
    # Rzut obiektu (lokalizacja): skala podana w CRM jako 1:N.
    from mavinci_cad.plans import process_plan

    with pytest.raises(PdfPlanError):
        process_plan(tmp_path / "plan.pdf", tmp_path / "rzut", "rzut")
    report = process_plan(tmp_path / "plan.pdf", tmp_path / "rzut", "rzut", scale=100)
    assert any("1:100 podana ręcznie" in w for w in report["ostrzezenia"])
    assert (tmp_path / "rzut" / "rzut.dxf").exists()
    info = pdf_to_dxf(tmp_path / "plan.pdf", tmp_path / "plan.dxf", m_per_pt=0.1 * 25.4 / 72)
    assert info["skala"]["recznie"] is True and info["zakres_m"][2] - info["zakres_m"][0] == pytest.approx(10.0, abs=0.02)


def _matrix_pdf(path, *, shift_door=1.0):
    """Matryca sali jak od hotelu (u420): ściany — szare pasy, drzwi i ściana przesuwna — białe prostokąty z obrysem i podpisem,
    podział — cienki jaśniejszy pas, wymiary — strzałki z opisem „…cm”, legenda (stół) i tytuł poza salą. Skala 4 cm/pt;
    drzwi narysowane o ``shift_door`` pt obok wymiaru (proporcje matrycy są przybliżone — liczą się opisy)."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Polygon, Rectangle

    matplotlib.rcParams["pdf.fonttype"] = 42
    W, H = 400.0, 340.0
    fig = plt.figure(figsize=(W / 72, H / 72))
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_xlim(0, W)
    ax.set_ylim(H, 0)
    ax.set_axis_off()

    def box(x0, y0, x1, y1, face, edge="none", lw=0.0):
        ax.add_patch(Rectangle((x0, y0), x1 - x0, y1 - y0, facecolor=face, edgecolor=edge, linewidth=lw))

    for x0, y0, x1, y1 in ((92, 92, 308, 100), (92, 100, 100, 258), (92, 250, 160, 258), (192, 250, 308, 258), (300, 92, 308, 150)):
        box(x0, y0, x1, y1, "0.651")
    box(160 + shift_door, 249, 192 - 2 + shift_door, 259, "white", "black", 2.0)  # drzwi 120 cm (rysunek o 1 pt obok)
    box(302, 150, 306, 250, "white", "black", 2.0)  # ściana przesuwna do sali „Druga”
    box(199, 100, 201, 250, "0.851")  # podział Sala A | Sala B
    box(20, 20, 60, 40, "none", (0.122, 0.286, 0.49), 2.0)  # legenda: stół (poza salą)
    ax.text(40, 30, "Stół 90x200", fontsize=5, ha="center", va="center")

    def chain(knots, at, axis, labels):
        for (a, b), text in zip(zip(knots[:-1], knots[1:]), labels):
            for tip, sign in ((a, -1), (b, 1)):
                if axis == "x":
                    ax.add_patch(Polygon([(tip, at), (tip - sign * 4, at - 2), (tip - sign * 4, at + 2)], closed=True, facecolor="black"))
                else:
                    ax.add_patch(Polygon([(at, tip), (at - 2, tip - sign * 4), (at + 2, tip - sign * 4)], closed=True, facecolor="black"))
            if axis == "x":
                ax.plot([a, b], [at, at], color="black", lw=0.7)
                ax.text((a + b) / 2, at - 4, text, fontsize=6, ha="center", va="baseline")
            else:
                ax.plot([at, at], [a, b], color="black", lw=0.7)
                ax.text(at - 4, (a + b) / 2, text, fontsize=6, ha="right", va="center", rotation=90)

    chain([100, 160, 190, 300], 275, "x", ["240cm", "120cm", "440cm"])
    chain([100, 200, 300], 75, "x", ["400cm", "400cm"])
    chain([100, 150, 250], 335 - 10, "y", ["200cm", "400cm"])
    chain([100, 250], 75, "y", ["600cm"])
    ax.text(176, 255, "Drzwi Foyer", fontsize=4, ha="center", va="center")
    ax.text(312, 200, "Ściana przesuwna Druga", fontsize=4, ha="left", va="center", rotation=90)
    ax.text(150, 305, "Sala A", fontsize=20, ha="center", va="center", color="0.7")
    ax.text(250, 305, "Sala B", fontsize=20, ha="center", va="center", color="0.7")
    ax.text(200, 40, "Plan - Testowa", fontsize=18, ha="center", va="center")
    fig.savefig(path)
    plt.close(fig)


def test_pdf_matrix(tmp_path):
    """Matryca sali z PDF (u420): wnętrze z szarych ścian, części z podziału i nazw pod salą, drzwi, przejście do innej sali —
    położenia z opisanych wymiarów (nie z proporcji rysunku), legenda pominięta; raport rzutu z przejściami i drzwiami."""
    pytest.importorskip("pdfplumber")
    pytest.importorskip("contourpy")
    from mavinci_cad.pdf_matrix import matrix_to_dxf
    from mavinci_cad.plans import process_plan

    _matrix_pdf(tmp_path / "matryca.pdf")
    info = matrix_to_dxf(tmp_path / "matryca.pdf", tmp_path / "m.dxf")
    assert info["nazwa"] == "Testowa" and info["wspolrzedne_ze_skali"] == 0 and info["skala_cm_na_pt"] == pytest.approx(4.0, rel=0.02)
    parts = {p["nazwa"]: sorted(map(tuple, p["obrys"])) for p in info["czesci"]}
    assert parts == {"Sala A": [(0.0, 0.0), (0.0, 6.0), (4.0, 0.0), (4.0, 6.0)], "Sala B": [(4.0, 0.0), (4.0, 6.0), (8.0, 0.0), (8.0, 6.0)]}
    (door,) = info["drzwi"]
    assert door["opis"] == "Drzwi Foyer" and door["szerokosc_m"] == pytest.approx(1.2) and sorted(door["odcinek"][::2]) == [2.4, 3.6]
    (passage,) = info["przejscia"]
    assert passage["do"] == "Druga" and sorted(passage["odcinek"][1::2]) == [0.0, 4.0] and passage["odcinek"][0] == 8.0
    report = process_plan(tmp_path / "matryca.pdf", tmp_path / "rzut", "rzut")
    assert {p["nazwa"] for p in report["czesci"]} == {"Sala A", "Sala B"} and report["matryca"]["wspolrzedne_ze_skali"] == 0
    assert list(report["sciany_przesuwne"].values()) == [["Sala A", "Sala B"]] or list(report["sciany_przesuwne"].values()) == [["Sala B", "Sala A"]]
    assert list(report["podzialy_odcinki"].values())[0][0::2] == [4.0, 4.0]
    assert report["przejscia"] == [{"do": "Druga", "czesc": "Sala B", "odcinek": passage["odcinek"]}]
    assert report["drzwi"][0]["opis"] == "Drzwi Foyer" and any(w.startswith("Matryca sali:") for w in report["ostrzezenia"])
    lines = json.loads((tmp_path / "rzut" / "rzut_linie.json").read_text())
    xs = lines["linie"]["sciany"][0::2]
    assert min(xs) == 0.0 and max(xs) == 8.0  # legenda (stół) poza rzutem


def test_audience_areas_from_scene():
    """Taras albo sala o nieregularnym kształcie: strefy widowni podane w scenie (wypukłe), parkiet wycięty."""
    scene = Scene(name="t")
    scene.add(Item("stage", "Scena"))  # części sal przycięte do 1 m przed sceną (u463: tylko ze sceną)
    scene.venue = {"audience_areas": [[[0, -3], [10, -3], [10, 3], [0, 3]], [[10, -3], [20, -6], [20, 0], [10, 3]]]}
    scene.add(Item("dance_floor", "Parkiet", x=2.0, params={"length": 4.0, "width": 4.0}))
    zones = audience_zones(scene)
    standing = [z for z in zones if z["wysokosc_uszu"] == STANDING_EAR_M]
    seated = [z for z in zones if z["wysokosc_uszu"] == SEATED_EAR_M]
    assert sum(_area(z["punkty"]) for z in standing) == pytest.approx(16.0)
    # strefy od 1 m przed sceną: 9 × 6 + 10 × 6 − parkiet
    assert sum(_area(z["punkty"]) for z in seated) == pytest.approx(9 * 6 + 60 - 16.0)
    mics = {m["nazwa"]: m for m in microphones(zones)}
    assert all(any(_inside_zone(z["punkty"], (m["x"], m["y"])) for z in zones) for m in mics.values())
    # Strefa niewypukła (u456: część sali z wcięciem) — wypukłe kawałki, razem całe pole od 1 m przed sceną (12 − pas x < 1).
    notched = Scene(name="wcięcie")
    notched.add(Item("stage", "Scena"))
    notched.venue = {"audience_areas": [[[0, 0], [4, 0], [2, 1], [4, 4], [0, 4]]], "audience_names": ["Strefa wewnętrzna"]}
    added = audience_zones(notched)
    assert len(added) >= 2 and all(_is_convex(z["punkty"]) for z in added)
    assert sum(_area(z["punkty"]) for z in added) == pytest.approx(8.0)
    assert [z["nazwa"] for z in added] == [f"Widownia Strefa wewnętrzna {k}" for k in range(1, len(added) + 1)]
    # Łuk (pół koła z rzutu, 200 punktów) — kilka kawałków (obrys uproszczony do 10 cm), pole prawie całe.
    arc = [[6 * math.cos(t), 6 * math.sin(t)] for t in (math.pi / 2 + k * math.pi / 200 for k in range(201))]
    notch = [[0, -6], [0, -1], [2, -1], [2, 1], [0, 1], [0, 6]]
    parts = _convex_parts(_clean([tuple(p) for p in arc + notch]))
    assert 2 <= len(parts) <= 8 and all(_is_convex(p) for p in parts)
    assert sum(_area(p) for p in parts) == pytest.approx(math.pi * 18 + 4, rel=0.01)
    # Obrys przecinający sam siebie — błąd z nazwą.
    scene.venue["audience_areas"] = [[[0, 0], [6, 0], [6, 4], [3, -2], [0, 4]]]
    with pytest.raises(ValueError, match="przecina sam siebie"):
        audience_zones(scene)


def test_audience_areas_from_editor():
    """Powierzchnie predykcji z edytora wizualizacji: nazwy jak w edytorze, strefa stojąca z uszami na 1,7 m."""
    scene = Scene(name="t")
    scene.venue = {
        "audience_areas": [[[2, -4], [12, -4], [12, 4], [2, 4]], [[12, -4], [16, -4], [16, 4], [12, 4]]],
        "audience_names": ["Goście", "Strefa barowa"], "audience_kinds": ["seated", "standing"], "audience_source": "editor",
    }
    zones = {z["nazwa"]: z for z in audience_zones(scene)}
    assert set(zones) == {"Goście", "Strefa barowa"}
    assert zones["Goście"]["wysokosc_uszu"] == SEATED_EAR_M and _area(zones["Goście"]["punkty"]) == pytest.approx(80.0)
    assert zones["Strefa barowa"]["wysokosc_uszu"] == STANDING_EAR_M and _area(zones["Strefa barowa"]["punkty"]) == pytest.approx(32.0)
    mics = microphones(list(zones.values()))
    assert any(m["z"] == STANDING_EAR_M for m in mics) and any(m["z"] == SEATED_EAR_M for m in mics)
    scene.venue["audience_kinds"] = ["seated", "lezaca"]
    with pytest.raises(ValueError, match="nieznany rodzaj"):
        audience_zones(scene)
    scene.venue["audience_kinds"] = ["seated"]
    with pytest.raises(ValueError, match="audience_kinds"):
        audience_zones(scene)


def test_audience_without_stage_and_unique_speaker_names():
    """u463 (Level 27): bez sceny w scenie punkt 0 jest w środku elementów — strefy z rzutu i sala bez przycinania „1 m przed
    sceną”; strefy z edytora — jak narysowane także ze sceną. Głośniki o tej samej nazwie — nazwy z numerem, osobne gUID
    i wyjścia procesora (MAPP 3D wczytywał tylko pierwszy z powtórzonym gUID)."""
    walls = {"MURY": np.array([[[-2.0, -8.5, 0.0], [20.5, -8.5, 0.0]], [[20.5, -8.5, 0.0], [20.5, 8.5, 0.0]],
                               [[20.5, 8.5, 0.0], [-2.0, 8.5, 0.0]]])}
    hall = Scene(name="t")
    hall.add(Item("table_round", "Stół", x=4.0))
    assert sum(_area(z["punkty"]) for z in audience_zones(hall, walls, ["MURY"])) == pytest.approx((20.0 - -1.5) * 16.0)
    plan = Scene(name="t")
    plan.venue = {"audience_areas": [[[-6, -3], [6, -3], [6, 3], [-6, 3]]], "audience_names": ["Strefa wewnętrzna"]}
    assert sum(_area(z["punkty"]) for z in audience_zones(plan)) == pytest.approx(72.0)
    plan.add(Item("stage", "Scena"))
    assert sum(_area(z["punkty"]) for z in audience_zones(plan)) == pytest.approx(5 * 6)
    plan.venue["audience_source"] = "editor"
    assert sum(_area(z["punkty"]) for z in audience_zones(plan)) == pytest.approx(72.0)
    lina = CatalogEntry(key="lina", name="LINA", brand="Meyer Sound", model="LINA", size_m={"w": 0.515, "d": 0.389, "h": 0.213},
                        mapp={"model": "LINA", "array_frame": "MG-MINA forward"})
    scene = Scene(name="t", catalog={"lina": lina})
    for x, y in ((-6.75, -10.2), (-6.6, 10.2), (-8.6, 2.85)):
        scene.add(Item("speaker", "System Liniowy - LINA", x=x, y=y, z=1.8, catalog="lina",
                       params={"count": 2, "stack": "stand", "hardware": "mub", "mapp_name": "System Liniowy - LINA"}))
    scene.add(Item("speaker", "System Liniowy - LINA (2) 1", x=2.0, catalog="lina", params={"count": 1, "stack": "stand"}))
    rows = speaker_rows(scene)
    names = [r["nazwa"] for r in rows]
    assert len(set(names)) == len(names) == 7
    assert names[:6] == [f"System Liniowy - LINA ({k}) {n}" for k in (1, 2, 3) for n in (1, 2)]
    assert names[6] == "System Liniowy - LINA (2) 1 (2)"
    assert {r["model_mapp"] for r in rows} == {"LINA"} and {r["typ_mapp"] for r in rows} == {MAPP_INDIVIDUAL}
    outputs, _ = assign_outputs(rows)
    assert len(set(outputs.values())) == 4
    root = ET.fromstring(loudspeaker_xml(rows, ["x"] * len(rows), "t")[0])
    guids = [el.findtext("gUID") for el in root.findall("IndividualLS")]
    assert len(guids) == 7 and len(set(guids)) == 7


def _inside_zone(poly, point):
    from mavinci_cad.export_mapp_project import _inside

    return _inside(poly, point)


def _joined_rooms() -> dict:
    """Trzy części w rzędzie (jak Nautica I–III i Concordia, mniejsze): A | B | C, ściany przesuwne między nimi."""
    return {
        "format": "mavinci-obiekt", "version": 1, "name": "t", "plan": "t.dxf", "walls": ["SCIANY"],
        "parts": {
            "A": {"area": [[0, 0], [8, 0], [8, 10], [3, 10], [0, 6]], "height_m": None},
            "B": {"area": [[8, 0], [16, 0], [16, 10], [8, 10]], "height_m": 3.5},
            "C": {"area": [[16.15, -4], [40, -4], [40, 8], [16.15, 8]], "height_m": 4.0},
        },
        "partitions": {"PODZIAL_A_B": ["A", "B"], "PODZIAL_B_C": ["B", "C"]},
    }


def test_joined_rooms_open_and_close_partitions():
    """Sale łączone: otwarte ściany przesuwne między wybranymi częściami, zamknięte na granicy wyboru."""
    data = _joined_rooms()
    stage = VenueTransform(origin=(36.0, 2.0), audience_deg=180.0)  # scena przy prawej ścianie C, widownia w lewo
    whole = venue_for(data, None, stage)
    assert whole["wall_layers"] == ["SCIANY"] and whole["open"] == ["PODZIAL_A_B", "PODZIAL_B_C"]
    assert whole["height"] == 4.0 and whole["uwagi"] == ["Brak wysokości: A — przyjęto 4 m."]
    # Strefy w układzie sceny: X od sceny w stronę widowni — prawy dolny róg C (40, −4) jest 4 m za sceną.
    assert whole["audience_areas"][2][1] == pytest.approx([-4.0, 6.0])
    only_c = venue_for(data, ["C"], stage)
    assert only_c["wall_layers"] == ["SCIANY", "PODZIAL_B_C"] and only_c["open"] == []
    two = venue_for(data, ["B", "C"], stage)
    assert two["wall_layers"] == ["SCIANY", "PODZIAL_A_B"] and two["open"] == ["PODZIAL_B_C"] and two["uwagi"] == []
    with pytest.raises(ValueError, match="nie łączą się"):
        venue_for(data, ["A", "C"], stage)
    with pytest.raises(ValueError, match="Nieznane"):
        venue_for(data, ["D"], stage)
    # Predykcja w MAPP 3D: powierzchnie tylko w wybranych częściach (przed sceną — u463: gdy scena jest w scenie).
    scene = Scene(name="t")
    scene.add(Item("stage", "Scena"))
    scene.venue = two
    zones = audience_zones(scene)
    assert [z["nazwa"] for z in zones] == ["Widownia B", "Widownia C"]
    # C: 23,85 × 12 m bez pasa za sceną (4 m) i pierwszego metra przed nią (AUDIENCE_START_M)
    assert [round(_area(z["punkty"]), 2) for z in zones] == pytest.approx([80.0, round(23.85 * 12 - 5 * 12, 2)])
    # Parkiet na granicy B | C dzieli obie strefy; nazwy zostają przy częściach.
    scene.add(Item("dance_floor", "Parkiet", x=20.0, params={"length": 4.0, "width": 4.0}))
    names = [z["nazwa"] for z in audience_zones(scene)]
    assert names[-1] == "Parkiet" and all(n.startswith(("Widownia B", "Widownia C")) for n in names[:-1])
    # Mikrofony: środek i tył całości, środek każdej części (w jej strefie), parkiet.
    zones = audience_zones(scene)
    mics = microphones(zones)
    assert [m["nazwa"] for m in mics] == ["Sala — środek", "Sala — tył", "B — środek", "C — środek", "Parkiet"]
    for m in mics[2:4]:
        part = m["nazwa"].split(" — ")[0]
        assert any(z.get("czesc") == part and _inside_zone(z["punkty"], (m["x"], m["y"])) for z in zones)


def _joined_plan(path, *, partition_x: float = 8.0, stray_label: bool = False):
    """Rzut dwóch części A | B (metry) z opisem obiektu jak w rzutach Hotelu Omega."""
    doc = ezdxf.new("R2013", setup=False, units=6)
    msp = doc.modelspace()
    doc.layers.add("SCIANY")
    doc.layers.add("CZESCI_SAL").off()
    for a, b in (((0, 0), (16, 0)), ((16, 0), (16, 10)), ((16, 10), (0, 10)), ((0, 10), (0, 0))):
        msp.add_line(a, b, dxfattribs={"layer": "SCIANY"})
    msp.add_line((partition_x, 0), (partition_x, 10), dxfattribs={"layer": "PODZIAL_A_B"})
    for name, pts, at in (("A", [(0, 0), (8, 0), (8, 10), (0, 10)], (4, 5)),
                          ("B; 3,5 m", [(8, 0), (16, 0), (16, 10), (8, 10)], (12, 5))):
        msp.add_lwpolyline(pts, close=True, dxfattribs={"layer": "CZESCI_SAL"})
        msp.add_text(name, height=0.3, dxfattribs={"layer": "CZESCI_SAL"}).set_placement(
            at, align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    if stray_label:
        msp.add_text("C", height=0.3, dxfattribs={"layer": "CZESCI_SAL"}).set_placement((30, 5))
    doc.saveas(path)
    return path


def test_joined_rooms_from_dxf(tmp_path):
    """Opis sal łączonych z samego rzutu: obrysy części na CZESCI_SAL, ściany przesuwne na warstwach PODZIAL*."""
    data = load_object(_joined_plan(tmp_path / "plan.dxf"))
    assert data["walls"] == ["SCIANY"] and data["partitions"] == {"PODZIAL_A_B": ["A", "B"]}
    assert data["parts"]["A"]["height_m"] is None and data["parts"]["B"]["height_m"] == 3.5
    assert data["parts"]["B"]["area"] == [[8.0, 0.0], [16.0, 0.0], [16.0, 10.0], [8.0, 10.0]]
    assert "CZESCI_SAL" not in read_venue(tmp_path / "plan.dxf").layers()  # wyłączona — nie rysuje się
    only_a = venue_for(data, ["A"], VenueTransform())
    assert only_a["wall_layers"] == ["SCIANY", "PODZIAL_A_B"] and only_a["height"] == 4.0
    assert only_a["uwagi"] == ["Brak wysokości: A — przyjęto 4 m."]
    assert venue_for(data, None, VenueTransform())["height"] == 3.5
    with pytest.raises(ValueError, match="przylega do 0 części"):
        load_object(_joined_plan(tmp_path / "zla.dxf", partition_x=4.0))
    with pytest.raises(ValueError, match="poza obrysami"):
        load_object(_joined_plan(tmp_path / "opis.dxf", stray_label=True))


def test_processor_outputs_limit():
    rows = [{"zestaw": f"Zestaw {k}"} for k in range(18)]
    outputs, notes = assign_outputs(rows)
    labels = output_labels(outputs)
    assert outputs["Zestaw 15"] == 16 and outputs["Zestaw 17"] == 16 and len(notes) == 1
    assert labels[16] == "Wspólne" and labels[1] == "Zestaw 0"


def test_polish_number_format():
    assert _pl(-0.0004, 3) == "0,000"
    assert _pl(-0.004, 3) == "-0,004"
    assert _pl(1.2424, 3) == "1,242"
    assert _pl(-0.001, 2) == "0,00"


def test_glb(outputs):
    out, _, _ = outputs
    report = validate_glb(out / "t_web.glb")
    assert report["bryly"] < report["wezly"]  # instancje identycznych brył
    assert report["wysokosc_os_y_m"] == pytest.approx(HALL_HEIGHT_M, abs=0.05)


def test_glb_is_deterministic(outputs, tmp_path):
    out, _, scene = outputs
    from mavinci_cad.export_glb import export_glb

    parts, geo = expand_scene(scene)
    export_glb([(parts, geo)], tmp_path / "a.glb")
    parts, geo = expand_scene(scene)
    export_glb([(parts, geo)], tmp_path / "b.glb")
    assert (tmp_path / "a.glb").read_bytes() == (tmp_path / "b.glb").read_bytes()


def test_floor_from_room_outlines():
    """Sale łączone: podłoga w 3D z obrysów części (także wklęsłych), a nie z prostokąta obejmującego."""
    from mavinci_cad.geometry import floor_mesh, triangulate_polygon, venue_parts

    ell = [(0, 0), (6, 0), (6, 2), (2, 2), (2, 5), (0, 5)]  # litera L, 6·2 + 2·3 = 18 m²
    tris = triangulate_polygon(ell)
    pts = np.asarray(ell, dtype=float)
    def tri_area(a, b, c):
        (ux, uy), (vx, vy) = pts[b] - pts[a], pts[c] - pts[a]
        return abs(ux * vy - uy * vx) / 2

    area = sum(tri_area(a, b, c) for a, b, c in tris)
    assert len(tris) == 4 and area == pytest.approx(18.0)
    assert len(triangulate_polygon(list(reversed(ell)) + [ell[-1]])) == 4  # kierunek i domknięcie bez znaczenia
    mesh = floor_mesh([ell, [(6, 0), (9, 0), (9, 5), (6, 5)]])
    assert mesh.is_watertight and mesh.volume == pytest.approx((18.0 + 15.0) * 0.01)
    assert mesh.bounds[1][2] == pytest.approx(0.0)
    parts, geo = venue_parts({}, [], 3.0, (0, 0, 20, 20), floor_polygons=[ell])
    assert [p.name for p in parts] == ["Sala — podłoga"]
    assert geo.cache["venue:floor"].area < 2 * 18.0 + 1.0


def test_speaker_labels_merge_rows():
    """Rząd subów na rzucie: jeden podpis „SUB 1–6”; odległe głośniki osobno, ten sam punkt łączony „+”."""
    from mavinci_cad.preview import speaker_labels

    row = [(k * 0.7, 0.5, f"SUB {k + 1}") for k in range(6)]
    labels = speaker_labels(row + [(10.0, 0.5, "MAIN L"), (10.0, 0.5, "FF L"), (20.0, 3.0, "DELAY")])
    texts = sorted(t for _, _, t in labels)
    assert texts == ["DELAY", "MAIN L + FF L", "SUB 1–6"]
    sub = next(lab for lab in labels if lab[2] == "SUB 1–6")
    assert sub[0] == pytest.approx(1.75) and sub[1] == pytest.approx(0.5)
    assert [t for *_, t in speaker_labels([(0, 0, "A 1"), (0.5, 0, "A 3")])] == ["A 1 + A 3"]


def test_structures_match_editor():
    """Kratownica Alustage Quadro 290, winda Work Pro LW 265 D i urządzenia (structures.py — te same liczby co
    `visualizationStructures.ts` w CRM): zakresy brył, liczba przęseł diagonali, odwrócenie urządzenia wiszącego, wygląd głowicy."""
    from mavinci_cad import structures

    assert [structures.truss_bays(L, 0.29) for L in (0.5, 0.75, 1, 1.5, 2, 3)] == [1, 3, 4, 6, 8, 12]
    truss = structures.truss_parts(2.0, 0.29)
    assert [c for c, _, _ in truss] == ["#1e1f22", "#b8bdc3"] and sum(len(p) for _, p, _ in truss) == 3 * 1088
    pts = np.concatenate([p for _, p, _ in truss])
    assert pts.min(0) == pytest.approx([-0.161, -1.0, -0.149], abs=1e-6) and pts.max(0) == pytest.approx([0.161, 1.0, 0.149], abs=1e-6)
    for _, pos, nrm in truss:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    for height in (1.0, 1.8, 3.35, 6.5):
        pts = np.concatenate([p for _, p, _ in structures.lift_parts(height)])
        assert pts[:, 2].min() == pytest.approx(0.0) and pts[:, 2].max() == pytest.approx(height + 0.14)
        assert abs(pts[:, 0]).max() < 0.93 and abs(pts[:, 1]).max() < 0.93
    standing = np.concatenate([p for _, p, _ in structures.fixture_parts("moving_head", "cells", "standing", 0.22, 0.30, 0.38)])
    hanging = np.concatenate([p for _, p, _ in structures.fixture_parts("moving_head", "cells", "hanging", 0.22, 0.30, 0.38)])
    assert standing[:, 2].min() == pytest.approx(0.0) and standing[:, 2].max() == pytest.approx(0.38, abs=0.005)
    assert np.allclose(hanging, standing * [1, -1, -1])
    par = np.concatenate([p for _, p, _ in structures.fixture_parts("par", "lens", "standing", 0.178, 0.179, 0.113)])
    assert par[:, 2].max() == pytest.approx(0.117) and abs(par[:, 0]).max() <= 0.0895 + 1e-9
    k10 = CatalogEntry(key="k", name="A.LEDA Bee Eyes K10", brand="A.LEDA", model="K10")
    spot = CatalogEntry(key="s", name="Light4Me Spot Focus 60 LED", brand="Light4Me", model="Focus 60")
    assert structures.fixture_look(k10) == "cells" and structures.fixture_look(spot) == "lens" and structures.fixture_look(None) == "lens"


def test_fixture_aim():
    """Ustawienie głowicy (u413, jak `fixtureMeshes` w CRM): domyślne jak przed u413, pochylenie i obrót głowy ruchomej
    (podstawa zostaje), pochylenie PAR na pałąku, zakresy, klucz siatki z ustawieniem."""
    from mavinci_cad import structures

    def glass(parts):
        pts = np.concatenate([p for c, p, _ in parts if c in (structures.FIXTURE["cells"], structures.FIXTURE["lens"])])
        return (pts.min(0) + pts.max(0)) / 2

    def body_base(parts):
        pts = np.concatenate([p for c, p, _ in parts if c == structures.FIXTURE["display"]])
        return pts.min(0), pts.max(0)

    args = ("moving_head", "cells", "standing", 0.22, 0.30, 0.38)
    base = structures.fixture_parts(*args)
    same = structures.fixture_parts(*args, aim=(45, 0))
    for (_, a, _), (_, b, _) in zip(base, same):
        assert np.allclose(a, b)
    up = glass(structures.fixture_parts(*args, aim=(90, 0)))
    level = glass(structures.fixture_parts(*args, aim=(0, 0)))
    left = glass(structures.fixture_parts(*args, aim=(0, 90)))
    assert abs(up[0]) < 1e-6 and up[2] > level[2] and level[0] > 0.03 and abs(level[1]) < 1e-6
    assert left[1] == pytest.approx(level[0]) and abs(left[0]) < 1e-6
    assert all(np.allclose(a, b) for a, b in zip(body_base(structures.fixture_parts(*args, aim=(0, 90))), body_base(base)))
    pts = np.concatenate([p for _, p, _ in structures.fixture_parts(*args, aim=(90, 0))])
    assert pts[:, 2].max() <= 0.38 + 1e-6 and pts[:, 2].min() == pytest.approx(0.0)
    par = ("par", "cells", "standing", 0.25, 0.25, 0.28)
    front = glass(structures.fixture_parts(*par, aim=(90, 0)))
    assert front[0] > 0.1 and front[2] == pytest.approx(0.55 * 0.28, abs=0.01)
    assert structures.clamp_aim("moving_head", (200, -500)) == (90.0, -180.0)
    assert structures.clamp_aim("par", (-120, 30)) == (-90.0, 0.0) and structures.clamp_aim("par", None) == (0.0, 0.0)
    scene = Scene(name="aim", catalog={"mh": CatalogEntry(key="mh", name="Głowa", size_m={"w": 0.22, "d": 0.3, "h": 0.38})})
    scene.add(Item("fixture", "A", catalog="mh", params={"type": "moving_head", "mount": "standing"}))
    scene.add(Item("fixture", "B", catalog="mh", params={"type": "moving_head", "mount": "standing", "aim": [10, 20]}))
    scene.add(Item("fixture", "C", catalog="mh", params={"type": "moving_head", "mount": "standing", "aim": [45, 0]}))
    parts, _ = expand_scene(scene)
    keys = [p.geom_key for p in parts]
    assert keys[0] == keys[2] and keys[0] != keys[1]
    scene.add(Item("fixture", "D", catalog="mh", params={"type": "moving_head", "mount": "standing", "aim": [10]}))
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_gobo_projector():
    """u424: projektor gobo (jak ``projectorMesh`` w CRM) — korpus w obrysie karty (pałąk jak PAR wystaje o pokrętła), soczewka
    na przodzie: 0° — poziomo w przód, 90° — w górę; wiszący — pod punktem montażu."""
    from mavinci_cad import structures

    assert structures.fixture_kind("gobo") == "gobo" and structures.clamp_aim("gobo", (120.0, 30.0)) == (90.0, 0.0)
    flat = structures.fixture_parts("gobo", "lens", "standing", 0.227, 0.236, 0.215)
    pts = np.concatenate([p for _, p, _ in flat])
    assert pts[:, 0].min() == pytest.approx(-0.118, abs=1e-6) and pts[:, 0].max() == pytest.approx(0.121, abs=1e-6)
    assert pts[:, 2].min() == pytest.approx(0.0, abs=1e-9) and pts[:, 2].max() == pytest.approx(0.215, abs=1e-6)
    lens = np.concatenate([p for c, p, _ in flat if c == structures.FIXTURE["lens"]])
    assert lens[:, 0].min() == pytest.approx(0.118, abs=1e-6)
    assert (lens[:, 2].min() + lens[:, 2].max()) / 2 == pytest.approx((0.18 + 1) * 0.215 / 2, abs=1e-6)
    up = structures.fixture_parts("gobo", "lens", "standing", 0.227, 0.236, 0.215, (90.0, 0.0))
    lens_up = np.concatenate([p for c, p, _ in up if c == structures.FIXTURE["lens"]])
    assert lens_up[:, 2].min() > 0.2 and abs(lens_up[:, 0].mean()) < 0.02
    hung = np.concatenate([p for _, p, _ in structures.fixture_parts("gobo", "lens", "hanging", 0.227, 0.236, 0.215)])
    assert hung[:, 2].max() == pytest.approx(0.0, abs=1e-9) and hung[:, 2].min() == pytest.approx(-0.215, abs=1e-6)


def test_retro_and_bar_fixtures():
    """Lampa retro, belka LED i PAR z liczbą diod (u414, jak `retroMesh` / `barMesh` / `parFrame` w CRM): komórki w plastrze
    i w rzędzie w obrysie karty, sekcje belki, diody PAR, pochylenie, komórki z parametrów elementu w kluczu siatki."""
    from mavinci_cad import structures

    def glass_count(parts, per):
        return sum(len(p) for c, p, _ in parts if c == structures.FIXTURE["cells"]) // per

    hexes = structures.hex_points(7)
    assert hexes[0] == (0.0, 0.0) and len(hexes) == 7
    assert sorted(round(z, 6) for _, z in hexes).count(0.0) == 3  # 2 + 3 + 2
    p1 = structures.fixture_parts("retro", "lens", "standing", 0.99, 0.17, 0.85, None, 7, "hex")
    pts = np.concatenate([p for _, p, _ in p1])
    assert abs(pts[:, 1]).max() <= 0.495 + 1e-9 and pts[:, 2].min() >= -1e-9 and pts[:, 2].max() <= 0.85 + 1e-9
    assert abs(pts[:, 0]).max() <= 0.085 + 1e-9
    assert {structures.RETRO["pod"], structures.RETRO["reflector"], structures.RETRO["rim"]} <= {c for c, _, _ in p1}
    centers, _ = structures._retro_frame(0.223, 1.687, 6, "line")
    assert len(centers) == 6 and all(abs(y) < 1e-9 for y, _ in centers)
    auto, _ = structures._retro_frame(0.2, 1.19, None, None)
    assert len(auto) == 6  # wydłużona — w rzędzie, 119 / 20 ≈ 6 komórek
    up = structures.fixture_parts("retro", "lens", "standing", 0.99, 0.17, 0.85, (30, 0), 7, "hex")
    front = np.concatenate([p for c, p, _ in up if c == structures.RETRO["rim"]])
    assert front[:, 2].mean() > 0.85 / 2 + 0.01  # front pochylony w górę
    bar = structures.fixture_parts("bar", "lens", "standing", 1.07, 0.065, 0.088, None, 8)
    lens_verts = 6 * structures.BAR_LENS["sides"] + 6 * (structures.BAR_LENS["sides"] - 2)  # okrągła soczewka (u469): bok i dwa dna
    assert glass_count(bar, lens_verts) == 8
    bpts = np.concatenate([p for _, p, _ in bar])
    assert bpts[:, 2].min() == pytest.approx(0.0)
    assert bpts[:, 2].max() == pytest.approx(structures.BAR_LIFT + 0.088 + 2 * structures.BAR_LENS["rise"])
    # Soczewki okrągłe (u469): punkty szkła w kole wokół środka diody, promień 40% odstępu (1,03 m / 8 diod).
    glass = np.concatenate([p for c, p, _ in bar if c == structures.FIXTURE["cells"]])
    pitch = (1.07 - 0.04) / 8
    centers = np.array([-(1.07 - 0.04) / 2 + (i + 0.5) * pitch for i in range(8)])
    nearest = np.abs(glass[:, 1][:, None] - centers[None, :]).min(axis=1)
    radial = np.hypot(glass[:, 0], nearest)
    assert radial.max() == pytest.approx(min(0.4 * pitch, 0.35 * 0.065), abs=1e-9)
    par18 = structures.fixture_parts("par", "cells", "standing", 0.25, 0.25, 0.28, None, 18)
    par7 = structures.fixture_parts("par", "cells", "standing", 0.25, 0.25, 0.28)
    assert glass_count(par18, glass_count(par7, 1) // 7) == 18
    for _, pos, nrm in p1 + bar + par18:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    scene = Scene(name="retro", catalog={"p1": CatalogEntry(key="p1", name="Portman P1 EVO", size_m={"w": 0.99, "d": 0.17, "h": 0.85},
                                                             light={"cells": 7, "layout": "hex"})})
    scene.add(Item("fixture", "A", catalog="p1", params={"type": "retro", "mount": "standing"}))
    scene.add(Item("fixture", "B", catalog="p1", params={"type": "retro", "mount": "standing", "cells": 7, "layout": "hex"}))
    scene.add(Item("fixture", "C", catalog="p1", params={"type": "retro", "mount": "standing", "cells": 5, "layout": "line"}))
    parts, _ = expand_scene(scene)
    keys = [p.geom_key for p in parts]
    assert keys[0] == keys[1] and keys[0] != keys[2]
    scene.add(Item("fixture", "D", catalog="p1", params={"type": "retro", "mount": "standing", "cells": 0}))
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_furniture():
    """Meble i parawany (u471, jak ``visualizationFurniture.ts`` w CRM): rodzaj, wymiary i ustawienia z CRM — sprawdzone; bryły
    w obrysie na podłodze; parawan w zygzak (panele po ``w / panels``); w scenie warstwa „Meble”, klucz z ustawień."""
    from mavinci_cad import furniture

    def spec(**kw):
        base = {"type": "chair", "w": 0.46, "d": 0.52, "h": 0.88, "seats": 1, "color": "#2a2a2d", "style": "frame", "panels": 1, "fold": 0,
                "thickness": 0}
        base.update(kw)
        return base

    assert furniture.shade("#c9ab74", 0.82) == "#a58c5f"
    hinges = furniture.screen_hinges(2.8, 4, 20)
    assert len(hinges) == 5 and all(math.hypot(hinges[k + 1][0] - hinges[k][0], hinges[k + 1][1] - hinges[k][1]) == pytest.approx(0.7)
                                    for k in range(4))
    for bad in ({"type": "stół"}, {"color": "red"}, {"style": "szkło"}, {"h": 5}, {"fold": 90}, {"type": "screen", "panels": 1}):
        with pytest.raises(ValueError):
            furniture.check_spec(spec(**bad))
    cases = {
        "sofa": spec(type="sofa", w=2.27, d=0.88, h=0.8, seats=3, color="#4f5560"),
        "fotel": spec(type="armchair", w=0.86, d=0.86, h=0.8, color="#4f5560"),
        "krzeslo": spec(),
        "rezyser": spec(type="director", w=0.5, d=0.5, h=0.8, color="#1c1c1e"),
        "hoker": spec(type="bar_stool", w=0.45, d=0.4, h=0.96, color="#1c1c1e"),
        "vonyx": spec(type="screen", w=2.8, d=0.5434, h=1.2, color="#f2f1ec", style="frame", panels=4, fold=20, thickness=0.03),
        "pikowany": spec(type="screen", w=3.5, d=0.23, h=1.2, color="#1a1a1d", style="quilted", panels=7, fold=25, thickness=0.02),
        "trzcina": spec(type="screen", w=5.0, d=0.152, h=1.5, color="#c9ab74", style="reed", panels=17, fold=30, thickness=0.005),
    }
    for name, raw in cases.items():
        s = furniture.check_spec(raw, name)
        parts = furniture.furniture_parts(s)
        pts = np.concatenate([p for _, p, _ in parts])
        assert pts[:, 2].min() > -1e-6 and pts[:, 2].max() <= s["h"] + 0.006, name
        if s["type"] != "screen":
            assert abs(pts[:, 1]).max() <= s["w"] / 2 + 0.03 and abs(pts[:, 0]).max() <= s["d"] / 2 + 0.03, name
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6), name
    reed = furniture.furniture_parts(furniture.check_spec(cases["trzcina"]))
    assert {c for c, _, _ in reed} == {"#c9ab74", "#a58c5f"}  # paski trzciny w dwóch odcieniach

    scene = Scene(name="meble", catalog={})
    scene.add(Item("furniture", "Sofa", x=1.0, z=0.6, params=cases["sofa"]))
    scene.add(Item("furniture", "Sofa 2", x=4.0, z=0.6, params=dict(cases["sofa"])))
    scene.add(Item("furniture", "Parawan", x=-2.0, params=cases["vonyx"]))
    parts, geo = expand_scene(scene)
    by = {p.item.name: p for p in parts}
    assert by["Sofa"].geom_key == by["Sofa 2"].geom_key and by["Sofa"].layer == "Meble"
    mesh = geo.mesh(by["Sofa"].geom_key).copy()
    mesh.apply_transform(by["Sofa"].matrix)
    assert float(mesh.bounds[0][2]) == pytest.approx(0.6, abs=1e-6) and float(mesh.bounds[1][2]) == pytest.approx(1.4, abs=1e-6)
    scene.items[0].params = dict(cases["sofa"], seats=4)
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_projection_screen(tmp_path):
    """Ekran zwijany z sufitu (u475, jak ``visualizationRollScreen.ts`` w CRM): kaseta na suficie (``z``), płótno do dolnej krawędzi
    z CRM (czarny pas u góry tyle, ile trzeba), za nisko zawieszony — dolna krawędź niżej; grafika na białej powierzchni obrazu;
    zwinięty — kaseta i listwa, bez grafiki; złe ustawienia — błąd."""
    from PIL import Image

    from mavinci_cad import rollscreen

    with pytest.raises(ValueError, match="szerokość obrazu"):
        rollscreen.check_spec({"width": 9, "bottom": 1, "format": "16:9"})
    with pytest.raises(ValueError, match="format"):
        rollscreen.check_spec({"width": 3, "bottom": 1, "format": "21:9"})
    with pytest.raises(ValueError, match="casing"):
        rollscreen.check_spec({"width": 3, "bottom": 1, "format": "16:9", "casing": "gold"})
    spec = rollscreen.check_spec({"width": 3, "bottom": 1, "format": "16:9"})
    L = rollscreen.layout(spec, 3.2)
    assert L["top"] == pytest.approx(-0.1) and L["bottom"] == pytest.approx(-2.2) and L["drop"] == pytest.approx(0.3625) and L["fits"]
    low = rollscreen.layout(rollscreen.check_spec({"width": 3, "bottom": 1.2, "format": "16:9"}), 2.5)
    assert not low["fits"] and low["drop"] == pytest.approx(0.05) and low["lowest"] == pytest.approx(0.6125)

    png = tmp_path / "slajd.png"
    Image.new("RGB", (160, 90), (10, 120, 200)).save(png)
    scene = Scene(name="sala", catalog={})
    params = {"width": 3.0, "format": "16:9", "bottom": 1.0, "casing": "white", "image": str(png)}
    scene.add(Item("projection_screen", "Ekran zwijany", x=2.0, z=3.2, params=params))
    scene.add(Item("projection_screen", "Ekran w suficie", x=-2.0, z=3.0, params={**params, "casing": "ceiling", "format": "4:3", "width": 2.4}))
    scene.add(Item("projection_screen", "Ekran zwinięty", x=6.0, z=3.2, params={**params, "rolled": True}))
    parts, geo = expand_scene(scene)
    by = {}
    for p in parts:
        by.setdefault(p.item.name, []).append(p)
    screen, picture = by["Ekran zwijany"]
    assert screen.layer == "Ekran LED" and picture.name == "Grafika — Ekran zwijany"
    mesh = geo.mesh(screen.geom_key).copy()
    mesh.apply_transform(screen.matrix)
    assert mesh.bounds[0][2] == pytest.approx(1.0, abs=1e-6) and mesh.bounds[1][2] == pytest.approx(3.2, abs=1e-6)
    assert mesh.bounds[1][1] - mesh.bounds[0][1] == pytest.approx(3.26, abs=1e-6)
    image = geo.mesh(picture.geom_key).copy()
    image.apply_transform(picture.matrix)
    assert image.bounds[0][2] == pytest.approx(1.05, abs=1e-3) and image.bounds[1][2] == pytest.approx(3.2 - 0.4625, abs=1e-3)
    assert image.bounds[1][1] - image.bounds[0][1] == pytest.approx(3.0, abs=1e-3)
    ceiling = geo.mesh(by["Ekran w suficie"][0].geom_key)
    assert ceiling.bounds[1][2] == pytest.approx(0.0) and ceiling.bounds[0][2] == pytest.approx(1.0 - 3.0)
    assert len(by["Ekran zwinięty"]) == 1
    rolled = geo.mesh(by["Ekran zwinięty"][0].geom_key)
    assert rolled.bounds[0][2] == pytest.approx(-0.125)


def test_people():
    """Postacie na scenie (u472, jak ``visualizationPeople.ts`` w CRM): rola, wzrost i kolory z CRM — sprawdzone; stojąca postać
    178 cm sięga 1,78 m, perkusista siedzi za zestawem; wzrost skaluje postać z instrumentem; w scenie warstwa „Scena”."""
    from mavinci_cad import people

    def spec(**kw):
        base = {"role": "vocalist", "height": 1.78, "color": "#7a1f2b", "accent": "#1d1d21"}
        base.update(kw)
        return base

    for bad in ({"role": "saksofonista"}, {"height": 2.4}, {"height": "x"}, {"color": "red"}, {"accent": None}):
        with pytest.raises(ValueError):
            people.check_spec(spec(**bad))
    tops = {}
    for role in people.ROLES:
        s = people.check_spec(spec(role=role, accent="#8b1e1e"))
        parts = people.person_parts(s)
        pts = np.concatenate([p for _, p, _ in parts])
        assert -1e-6 < pts[:, 2].min() < 0.02, role
        tops[role] = float(pts[:, 2].max())
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6), role
    assert all(tops[r] == pytest.approx(1.778, abs=0.005) for r in people.ROLES if r != "drummer")
    assert 1.3 < tops["drummer"] < 1.5
    small = np.concatenate([p for _, p, _ in people.person_parts(people.check_spec(spec(role="keyboardist", height=1.602)))])
    tall = np.concatenate([p for _, p, _ in people.person_parts(people.check_spec(spec(role="keyboardist")))])
    assert np.allclose(small, tall * (1.602 / 1.78))
    guitar = people.person_parts(people.check_spec(spec(role="guitarist", accent="#00ff00")))
    body = np.concatenate([p for c, p, _ in guitar if c == "#00ff00"])
    assert body[:, 0].max() > 0.15  # korpus gitary przed postacią

    scene = Scene(name="zespół", catalog={})
    scene.add(Item("person", "Wokalista", x=1.0, z=0.6, params=spec()))
    scene.add(Item("person", "Wokalista 2", x=2.0, z=0.6, params=spec()))
    scene.add(Item("person", "Perkusista", x=-1.0, z=0.6, params=spec(role="drummer", color="#1d1d21", accent="#7a1f2b")))
    parts, geo = expand_scene(scene)
    by = {p.item.name: p for p in parts}
    assert by["Wokalista"].geom_key == by["Wokalista 2"].geom_key != by["Perkusista"].geom_key and by["Wokalista"].layer == "Scena"
    mesh = geo.mesh(by["Wokalista"].geom_key).copy()
    mesh.apply_transform(by["Wokalista"].matrix)
    assert float(mesh.bounds[1][2]) == pytest.approx(0.6 + 1.778, abs=0.005)
    scene.items[0].params = spec(role="dj", height=1.2)
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_people_female():
    """Postać kobiety (u476, jak ``visualizationPeople.ts``): ``body`` — mężczyzna albo kobieta; wokalistka w sukience do kolan,
    bez spodni, z długimi włosami; gitarzystka w spodniach; w scenie klucz bryły z postacią."""
    from mavinci_cad import people

    def spec(**kw):
        base = {"role": "vocalist", "body": "female", "height": 1.68, "color": "#7a1f2b", "accent": "#1d1d21"}
        base.update(kw)
        return base

    with pytest.raises(ValueError):
        people.check_spec(spec(body="dziecko"))
    assert people.check_spec({k: v for k, v in spec().items() if k != "body"})["body"] == "male"
    for role in people.ROLES:
        parts = people.person_parts(people.check_spec(spec(role=role)))
        pts = np.concatenate([p for _, p, _ in parts])
        assert -1e-6 < pts[:, 2].min() < 0.02, role
        if role != "drummer":
            assert float(pts[:, 2].max()) == pytest.approx(1.68 * 1.776 / 1.78, abs=0.004), role
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6), role
    singer = people.person_parts(people.check_spec(spec()))
    colors = [c for c, _, _ in singer]
    assert people.P["pants"] not in colors and people.P["hair_female"] in colors and people.P["hair"] not in colors
    dress = np.concatenate([p for c, p, _ in singer if c == "#7a1f2b"])
    assert float(dress[:, 2].min()) == pytest.approx(0.5 * 1.68 / 1.78, abs=1e-4)
    guitarist = people.person_parts(people.check_spec(spec(role="guitarist")))
    assert people.P["pants"] in [c for c, _, _ in guitarist]

    scene = Scene(name="zespół", catalog={})
    scene.add(Item("person", "Wokalistka", x=1.0, z=0.6, params=spec()))
    scene.add(Item("person", "Wokalista", x=2.0, z=0.6, params={**spec(), "body": "male"}))
    parts, geo = expand_scene(scene)
    by = {p.item.name: p for p in parts}
    assert by["Wokalistka"].geom_key != by["Wokalista"].geom_key and by["Wokalistka"].layer == "Scena"


def test_attractions():
    """Atrakcje (u477, jak ``visualizationAttractions.ts``): stoły do kasyna z kołem, fotolustro z lampą, ścianka dmuchana — sprawdzenie
    ustawień, bryły na podłodze z normalnymi jednostkowymi, koło europejskie, warstwa i klucz bryły w scenie."""
    from mavinci_cad import attractions

    def spec(**kw):
        base = {"type": "roulette", "w": 2.45, "d": 1.45, "h": 0.9, "color": "#1f4e8c", "wheel": True, "wheel_d": 0.8, "chips": True, "lamp": False,
                "side": "left", "curve": 0.0}
        base.update(kw)
        return base

    for bad in ({"type": "bingo"}, {"w": 9.0}, {"color": "blue"}, {"side": "up"}, {"wheel": "tak"}, {"curve": 2.0}):
        with pytest.raises(ValueError):
            attractions.check_spec(spec(**bad))
    assert attractions.check_spec(spec(type="wall", w=1.2, d=0.3, h=2.0, curve=1.2, color="#c9cdd2"))["curve"] == pytest.approx(0.45)
    assert len(set(attractions.WHEEL_NUMBERS)) == 37 and sum(n in attractions.RED_NUMBERS for n in attractions.WHEEL_NUMBERS) == 18
    cases = [
        spec(), spec(wheel=False, chips=False), spec(type="blackjack", w=2.0, d=1.0, h=0.78, color="#2f3134"),
        spec(type="poker", w=2.0, d=1.0, h=0.78, color="#2f3134"), spec(type="texas", w=1.2, d=1.2, h=0.78, color="#1f5a30"),
        spec(type="wheel", w=0.8, d=0.8, h=0.372, color=""), spec(type="mirror", w=0.8, d=0.5, h=1.65, color="", lamp=True, chips=False),
        spec(type="wall", w=3.0, d=0.23, h=2.3, color="#c9cdd2", curve=0.6),
    ]
    for case in cases:
        parts = attractions.attraction_parts(attractions.check_spec(case))
        pts = np.concatenate([p for _, p, _ in parts])
        assert -1e-6 < pts[:, 2].min() < 0.011, case["type"]
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6), case["type"]
    # Ruletka: wierzch wieżyczki koła (80 cm) nad blatem przy wałku; lampa fotolustra (od u561) na wierzchu skrzyni z lewej (−y):
    # płytka sztycy na wierzchu, sztyca 12 cm od boku, czasza wystaje za bok skrzyni; wartość ``lamp_height`` ze starszej sceny
    # pomijana.
    table = np.concatenate([p for _, p, _ in attractions.attraction_parts(attractions.check_spec(spec()))])
    assert float(table[:, 2].max()) == pytest.approx(0.85 + attractions.wheel_height(0.8), abs=1e-6)
    booth = np.concatenate([p for _, p, _ in attractions.attraction_parts(attractions.check_spec(cases[6]))])
    lx, ly = attractions.lamp_spot(attractions.check_spec(cases[6]))
    assert ly == pytest.approx(-(0.4 - 0.12)) and -0.25 < lx < 0.0
    assert float(booth[:, 2].min()) == pytest.approx(0.0, abs=1e-6) and 1.65 + 0.24 < float(booth[:, 2].max()) < 1.65 + 0.24 + 0.25
    assert -0.4 - 0.2 < float(booth[:, 1].min()) < -0.4 and float(booth[:, 1].max()) == pytest.approx(0.4 + 0.012, abs=1e-6)
    old = dict(cases[6], lamp_height=2.5)
    assert attractions.attraction_parts(attractions.check_spec(old))[0][1].tolist() == attractions.attraction_parts(attractions.check_spec(cases[6]))[0][1].tolist()

    scene = Scene(name="kasyno", catalog={})
    scene.add(Item("attraction", "Ruletka", x=1.0, params=spec()))
    scene.add(Item("attraction", "Ruletka 2", x=4.0, params=spec()))
    scene.add(Item("attraction", "Fotolustro", x=7.0, params=cases[6]))
    parts, geo = expand_scene(scene)
    by = {p.item.name: p for p in parts}
    assert by["Ruletka"].geom_key == by["Ruletka 2"].geom_key != by["Fotolustro"].geom_key
    assert by["Ruletka"].layer == "Efekty i dodatki"


def test_scenery():
    """Scenografia (u523, jak ``visualizationScenery.ts``): boki B1, B2, B3 i góra nad ekranem Gatsby — sprawdzenie ustawień, obrysy
    z plików DXF (łuk w zewnętrznym narożniku, wyższa część góry od środka), płyta z nadrukiem przed frontem w obrysie, kopia nadruku
    zgodna z CRM, warstwa i klucz bryły w scenie; dekor stojący „wnęka” (u524) — trzy warstwy płyt, wymiary z rysunku."""
    from matplotlib.path import Path as MplPath

    from mavinci_cad import scenery

    def spec(**kw):
        base = {"piece": "gatsby-b2", "side": "right", "thickness": 0.02, "color": "#c9b375", "print": True}
        base.update(kw)
        return base

    for bad in ({"piece": "b9"}, {"side": "middle"}, {"thickness": 0.5}, {"thickness": "gruba"}, {"color": "gold"}, {"print": "tak"},
                {"accent": "zloty"}):
        with pytest.raises(ValueError):
            scenery.check_spec(spec(**bad))
    # Łuk 109,84 × 84,72 cm: prawy B2 — w prawym górnym narożniku, lewy B3 — w lewym, prawa góra — wyższa część z lewej.
    ring = scenery.outline("gatsby-b2", "right")
    assert ring[2] == pytest.approx((1.1, 3.0 - 0.8472)) and ring[-2] == pytest.approx((1.1 - 1.0984, 3.0)) and len(ring) == 28
    left = scenery.outline("gatsby-b2", "left")
    assert sorted(u for u, v in left if v == 3.0) == [pytest.approx(1.0984), pytest.approx(1.1)] and (0.0, pytest.approx(3.0 - 0.8472)) in left
    assert min(u for u, v in scenery.outline("gatsby-b3", "left") if v == 2.1518) == pytest.approx(1.0984)
    assert [p for p in scenery.outline("gatsby-top", "right") if p[1] == 0.7] == [pytest.approx((1.3946, 0.7)), pytest.approx((0.0, 0.7))]
    for piece, (w, h, _, top) in scenery.PIECES.items():
        if piece in ("gatsby-stand", "falling-star"):
            continue
        for side in scenery.SIDES:
            ring = scenery.outline(piece, side)
            area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2
            assert area > 0, (piece, side)
            assert area == pytest.approx(sum(abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2
                                             for p in scenery.convex_parts(piece, side)), rel=1e-9)
            for printed in (True, False):
                s = scenery.check_spec(spec(piece=piece, side=side, print=printed))
                parts = scenery.scenery_parts(s)
                pts = np.concatenate([p for _, p, _ in parts])
                assert pts[:, 2].min() == pytest.approx(0.0) and pts[:, 2].max() == pytest.approx(h), (piece, side)
                assert pts[:, 1].min() == pytest.approx(-w / 2) and pts[:, 1].max() == pytest.approx(w / 2), (piece, side)
                assert pts[:, 0].max() == pytest.approx(0.01 + (0.002 if printed else 0.0)), (piece, side)
                for _, _, nrm in parts:
                    assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-9), (piece, side)
            # Nadruk: trójkąty przeciwnie do ruchu wskazówek zegara patrząc na front, w obrysie (1 mm zapasu na zaokrąglenie).
            path = MplPath(np.array(ring) * 1000)
            layers = scenery.print_layers(piece, side)
            assert layers, (piece, side)
            for color, t in layers:
                assert len(t) % 6 == 0 and color in ("#ffffff", "#c9b375")
                tri = np.array(t, dtype=float).reshape(-1, 3, 2)
                cross = (tri[:, 1, 0] - tri[:, 0, 0]) * (tri[:, 2, 1] - tri[:, 0, 1]) - (tri[:, 1, 1] - tri[:, 0, 1]) * (tri[:, 2, 0] - tri[:, 0, 0])
                assert (cross > 0).all(), (piece, side, color)
                flat = tri.reshape(-1, 2)
                outside = flat[~path.contains_points(flat)]
                a = np.array(ring) * 1000
                b = np.roll(a, -1, axis=0)
                for q in outside:
                    d = b - a
                    k = np.clip(((q - a) * d).sum(axis=1) / (d * d).sum(axis=1), 0, 1)
                    assert np.hypot(*(a + d * k[:, None] - q).T).min() <= 1.0, (piece, side, color, q)
    # Dekor stojący „wnęka”: środek 100 cm w barkach na 200 cm, szczyt 220 cm, całość 211,24 cm; trzy warstwy płyt po 2 cm (skrzydła
    # z tyłu, złote pasy, środek z przodu), bez nadruku; płyty wypukłe, przeciwnie do ruchu wskazówek zegara.
    stand = scenery.check_spec(spec(piece="gatsby-stand", side="left", color="#1d1d1b", accent="#d3bb73"))
    assert stand["print"] is False and scenery.layers("gatsby-stand") == 3
    panels = scenery.panels("gatsby-stand", "left")
    assert [(accent, layer) for accent, layer, _, _ in panels] == [(False, 0), (False, 0), (True, 1), (True, 1), (False, 2)]
    for _, _, convex, ring in panels:
        n = len(ring)
        assert all((ring[(i + 1) % n][0] - ring[i][0]) * (ring[(i + 2) % n][1] - ring[(i + 1) % n][1])
                   - (ring[(i + 1) % n][1] - ring[i][1]) * (ring[(i + 2) % n][0] - ring[(i + 1) % n][0]) > 0 for i in range(n))
    assert sorted(panels[4][3]) == [(-0.5, 2.0), (-0.298, 0.0), (0.0, 2.2), (0.298, 0.0), (0.5, 2.0)]
    parts = scenery.scenery_parts(stand)
    assert [color for color, _, _ in parts] == ["#1d1d1b", "#d3bb73"]
    pts = np.concatenate([p for _, p, _ in parts])
    assert pts.min(axis=0) == pytest.approx((-0.03, -1.0551, 0.0)) and pts.max(axis=0) == pytest.approx((0.03, 1.0573, 2.2))
    gold = parts[1][1]
    assert gold[:, 0].min() == pytest.approx(-0.01) and gold[:, 0].max() == pytest.approx(0.01)

    # Kopia nadruku w wizualizatorze — ta sama co w CRM (w repozytorium).
    crm = Path(__file__).resolve().parents[2] / "src" / "lib" / "CRM" / "visualizations" / "sceneryPrints.json"
    if crm.exists():
        assert json.loads(crm.read_text("utf-8")) == json.loads((Path(scenery.__file__).parent / "data" / "scenery_prints.json").read_text("utf-8"))

    scene = Scene(name="gatsby", catalog={})
    scene.add(Item("scenery", "Gatsby — bok B2 prawy", x=0.0, y=3.35, params=spec()))
    scene.add(Item("scenery", "Gatsby — bok B2 prawy 2", x=0.0, y=-3.35, params=spec()))
    scene.add(Item("scenery", "Gatsby — góra nad ekranem lewa", x=0.0, y=-1.4, z=3.0, params=spec(piece="gatsby-top", side="left", color="#58595b")))
    parts, geo = expand_scene(scene)
    by = {p.item.name: p for p in parts}
    assert by["Gatsby — bok B2 prawy"].geom_key == by["Gatsby — bok B2 prawy 2"].geom_key != by["Gatsby — góra nad ekranem lewa"].geom_key
    assert by["Gatsby — bok B2 prawy"].layer == "Efekty i dodatki"


def test_bsw_350():
    """Stairville BSW-350 LED (u498, jak sekcja „Stairville BSW-350 LED” w `visualizationStructures.ts`): model z marki, modelu
    i nazwy karty, bryła z rysunku Thomann niezależnie od wymiarów karty (głowica w górę 698 mm, poziomo 547 mm, podstawa
    z uchwytami 422 mm, głowica 271 mm przed osią i 229 mm za nią)."""
    from mavinci_cad import structures

    def entry(name, brand, model):
        return CatalogEntry(key="k", name=name, brand=brand, model=model, size_m={"w": 0.4, "d": 0.3, "h": 0.7})

    assert structures.bsw_model(entry("Stairville BSW-350 LED", "Stairville", "BSW-350 LED")) == "bsw350"
    assert structures.bsw_model(entry("Wulkan BSW 350", None, None)) == "bsw350"
    assert structures.bsw_model(entry("Stairville BSW-100 LED", "Stairville", "BSW-100")) is None

    def bounds(tilt):
        parts = structures.fixture_parts("moving_head", "lens", "standing", 0.4, 0.3, 0.7, (tilt, 0.0), None, None, None, None, None, "bsw350")
        pts = np.concatenate([p for _, p, _ in parts])
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
        return pts.min(axis=0), pts.max(axis=0)

    lo, hi = bounds(90)
    assert hi[2] == pytest.approx(0.698 + 0.005, abs=0.002) and lo[2] == pytest.approx(0.0, abs=1e-9)
    assert (lo[1], hi[1]) == pytest.approx((-0.213, 0.213), abs=0.002)
    lo, hi = bounds(0)
    assert hi[2] == pytest.approx(0.547, abs=1e-6) and lo[0] == pytest.approx(-0.231, abs=0.002)
    assert structures.bsw_height(90) == pytest.approx(0.6985) and structures.bsw_height(0) == pytest.approx(0.547)


def test_revue_150():
    """Stairville RevueLED 150 Profile (u531, jak sekcja „Stairville RevueLED 150 Profile” w `visualizationStructures.ts`): model
    z marki, modelu i nazwy karty, projektor z instrukcji i zdjęć Thomann niezależnie od wymiarów karty (360 × 465 × 643 mm — szerokość
    z dźwigniami noży, wysokość do korpusu nad poprzeczką pałąka, od tyłu do czoła ramki filtra); wisząca pod punktem montażu;
    w scenie — klucz bryły z modelem."""
    from mavinci_cad import structures

    def entry(name, brand, model):
        return CatalogEntry(key="k", name=name, brand=brand, model=model, size_m={"w": 0.465, "d": 0.643, "h": 0.36})

    assert structures.revue_model(entry("Stairville RevueLED 150 Profile 3200K 26°", "Stairville", "RevueLED 150 Profile")) == "revue150"
    assert structures.revue_model(entry("Revue LED 150 Profil 19°", None, None)) == "revue150"
    assert structures.revue_model(entry("Stairville RevueLED 120 Profile", "Stairville", None)) is None
    assert structures.revue_model(entry("Stairville RevueLED 150 Fresnel", "Stairville", None)) is None

    def bounds(tilt, mount="standing"):
        parts = structures.fixture_parts("gobo", "lens", mount, 0.465, 0.643, 0.36, (tilt, 0.0), None, None, None, None, None, None,
                                         None, "revue150")
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
        pts = np.concatenate([p for _, p, _ in parts])
        return pts.min(axis=0), pts.max(axis=0)

    k = structures.REVUE_150
    lo, hi = bounds(0)
    assert (lo[0], hi[0]) == pytest.approx((-k["rear"] - 0.002, k["front"]), abs=1e-9)
    assert k["rear"] + k["front"] == pytest.approx(0.643)
    assert (lo[1], hi[1]) == pytest.approx((-0.18, 0.18), abs=1e-9)
    assert lo[2] == pytest.approx(0.0, abs=1e-9) and k["pivot"] + 0.1038 == pytest.approx(0.465)
    for tilt in (-90, -45, 0, 30, 60, 90):
        assert bounds(tilt)[1][2] == pytest.approx(structures.revue_height(tilt), abs=2e-6)
    assert structures.revue_height(90) == pytest.approx(0.738) and structures.revue_height(0) == pytest.approx(0.5412)
    lo, hi = bounds(30, "hanging")
    assert hi[2] == pytest.approx(0.0, abs=1e-9) and lo[2] == pytest.approx(-structures.revue_height(30), abs=2e-6)

    scene = Scene(name="profil", catalog={"k": entry("Stairville RevueLED 150 Profile 3200K 26°", "Stairville", "RevueLED 150 Profile")})
    scene.add(Item("fixture", "Profil", catalog="k", z=3.0, params={"type": "gobo", "mount": "hanging", "aim": [-30, 0]}))
    scene.add(Item("fixture", "PAR", catalog="k", z=0.0, params={"type": "par", "mount": "standing"}))
    out, geo = expand_scene(scene)
    assert out[0].geom_key.endswith("revue150") and not out[1].geom_key.endswith("revue150")


def test_matrix_3ww():
    """Cameo Matrix Panel 3 WW (u532, jak sekcja „Cameo Matrix Panel 3 WW” w `visualizationStructures.ts`): model z karty, panel
    z rysunku producenta niezależnie od wymiarów karty (z pokrętłami 637,7 mm, 65 mm głębokości, 631 mm z pałąkiem), wisząca pod
    punktem montażu; w scenie — klucz bryły z modelem."""
    from mavinci_cad import structures

    def entry(name, brand, model):
        return CatalogEntry(key="k", name=name, brand=brand, model=model, size_m={"w": 0.58, "d": 0.067, "h": 0.58})

    assert structures.matrix_model(entry("Cameo MATRIX PANEL 3 WW", "Cameo ", "MATRIX PANEL 3 WW")) == "matrix3ww"
    assert structures.matrix_model(entry("Panel CLMP3WW", None, None)) == "matrix3ww"
    assert structures.matrix_model(entry("Cameo Matrix Panel 10 W RGB", "Cameo", None)) is None

    def bounds(tilt, mount="standing"):
        parts = structures.fixture_parts("retro", "cells", mount, 0.58, 0.067, 0.58, (tilt, 0.0), None, None, None, None, None, None,
                                         None, None, "matrix3ww")
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
        pts = np.concatenate([p for _, p, _ in parts])
        return pts.min(axis=0), pts.max(axis=0)

    k = structures.MATRIX_3WW
    lo, hi = bounds(0)
    assert (lo[1], hi[1]) == pytest.approx((-0.3188, 0.3188), abs=1e-9)
    assert (lo[0], hi[0]) == pytest.approx((-k["rear"] - 0.018, k["front"]), abs=1e-9)
    assert lo[2] == pytest.approx(0.0, abs=1e-9) and k["pivot"] + k["panel"] / 2 == pytest.approx(0.6311)
    for tilt in (-90, -45, 0, 30, 60, 90):
        assert bounds(tilt)[1][2] == pytest.approx(structures.matrix_height(tilt), abs=2e-6)
    assert structures.matrix_height(0) == pytest.approx(0.6316) and structures.matrix_height(90) == pytest.approx(0.3808)
    lo, hi = bounds(30, "hanging")
    assert hi[2] == pytest.approx(0.0, abs=1e-9) and lo[2] == pytest.approx(-structures.matrix_height(30), abs=2e-6)

    scene = Scene(name="matrix", catalog={"k": entry("Cameo MATRIX PANEL 3 WW", "Cameo ", "MATRIX PANEL 3 WW")})
    scene.add(Item("fixture", "Matrix", catalog="k", z=3.0, params={"type": "retro", "mount": "hanging", "aim": [0, 0]}))
    scene.add(Item("fixture", "PAR", catalog="k", z=0.0, params={"type": "par", "mount": "standing"}))
    out, geo = expand_scene(scene)
    assert out[0].geom_key.endswith("matrix3ww") and not out[1].geom_key.endswith("matrix3ww")


def test_bar_upright():
    """Belka LED pionowo (u533, jak `barMesh` w `visualizationStructures.ts`): stojąca na końcu — od pokrętła na podłodze do
    pokrętła na górze, soczewkami w przód; na statywie Gravity — wisi od wierzchu sztycy, z uchwytem górnego wspornika, sztyca
    za belką; obrót wokół osi belki; w scenie — klucz bryły pionowej i statyw przesunięty za belkę."""
    from mavinci_cad import structures

    w, d, h = 0.98, 0.082, 0.088

    def bounds(mount, tilt=0.0, color=None):
        parts = structures.fixture_parts("bar", "cells", mount, w, d, h, (tilt, 0.0), 18)
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
        pts = np.concatenate([p for c, p, _ in parts if color in (None, c)])
        return pts.min(axis=0), pts.max(axis=0)

    zp = structures.BAR_LIFT + h / 2
    face = h / 2 + 2 * structures.BAR_LENS["rise"]
    foot = max(0.05, d / 2 + 0.02)
    lo, hi = bounds("upright")
    assert tuple(lo) == pytest.approx((-zp, -foot, 0.0), abs=1e-9)
    assert tuple(hi) == pytest.approx((face, foot, structures.bar_upright_height(w)), abs=1e-9)
    assert structures.bar_upright_height(w) == pytest.approx(1.024)
    lo, hi = bounds("stand")
    assert tuple(lo) == pytest.approx((structures.bar_stand_offset(h) - 0.02, -foot, -structures.bar_upright_height(w)), abs=1e-9)
    assert tuple(hi) == pytest.approx((face, foot, 0.0), abs=1e-9)
    assert structures.bar_stand_offset(h) == pytest.approx(-0.104)
    # Obrót o 90° wokół osi belki: soczewki w lewo (+y), wysokość bez zmian.
    lo, hi = bounds("upright", 90, structures.FIXTURE["cells"])
    assert hi[1] == pytest.approx(face, abs=1e-9) and lo[0] == pytest.approx(-hi[0], abs=1e-9)
    assert bounds("upright", 90)[1][2] == pytest.approx(structures.bar_upright_height(w), abs=1e-9)
    # Leżąca — jak przed u533.
    lo, hi = bounds("standing")
    assert lo[2] == pytest.approx(0.0, abs=1e-9) and hi[1] == pytest.approx(w / 2 + 0.022, abs=1e-9)

    scene = Scene(name="belki", catalog={"bar": CatalogEntry(key="bar", name="Pixel Bar RGBWA+UV 18", size_m={"w": w, "d": d, "h": h})})
    scene.add(Item("fixture", "A", catalog="bar", x=1, y=2, z=0.0, rz=90, params={"type": "bar", "mount": "standing", "upright": True}))
    scene.add(Item("fixture", "B", catalog="bar", x=3, y=2, z=1.06, rz=90,
                   params={"type": "bar", "mount": "standing", "upright": True, "stand": True}))
    scene.add(Item("fixture", "C", catalog="bar", x=5, y=2, z=0.0, params={"type": "bar", "mount": "standing"}))
    parts, geo = expand_scene(scene)
    a, b, stand, c = parts
    assert a.geom_key.endswith("upright") and b.geom_key.endswith("stand") and not c.geom_key.endswith(("upright", "stand"))
    placed = geo.mesh(a.geom_key).copy()
    placed.apply_transform(a.matrix)
    assert tuple(placed.bounds[0]) == pytest.approx((1 - foot, 2 - zp, 0.0), abs=1e-6)
    assert tuple(placed.bounds[1]) == pytest.approx((1 + foot, 2 + face, structures.bar_upright_height(w)), abs=1e-6)
    placed = geo.mesh(b.geom_key).copy()
    placed.apply_transform(b.matrix)
    assert placed.bounds[1][2] == pytest.approx(1.06, abs=1e-6) and placed.bounds[0][2] == pytest.approx(1.06 - 1.024, abs=1e-6)
    assert stand.name.startswith("Statyw Gravity") and np.allclose(stand.matrix[:3, 3], (3, 2 + structures.bar_stand_offset(h), 0))
    for bad in ("tak", 1):
        scene.items[0].params = {"type": "bar", "mount": "standing", "upright": bad}
        with pytest.raises(ValueError, match="upright"):
            expand_scene(scene)


def test_matrix_wall(tmp_path):
    """Ściana z paneli Matrix bez pałąków (u534, jak `matrixPanelMeshes` i `matrixWallPanels` w `visualizationStructures.ts`):
    panel bez pałąka ułożony jak wiszący, panele bez szczelin rzędami od góry, od lewej patrząc na front; w scenie — każdy panel
    osobno, z kartą; w MVR kolejne adresy DMX (panel × kanały trybu); złe liczby paneli — błąd."""
    from mavinci_cad import structures
    from mavinci_cad.export_mvr import export_mvr

    k = structures.MATRIX_3WW
    parts = structures.matrix_panel_parts()
    for _, _, nrm in parts:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    pts = np.concatenate([p for _, p, _ in parts])
    lo, hi = pts.min(axis=0), pts.max(axis=0)
    assert (lo[0], hi[0]) == pytest.approx((-k["rear"] - 0.018, k["front"]), abs=1e-9)
    assert (lo[1], hi[1], lo[2], hi[2]) == pytest.approx((-0.2905, 0.2905, -0.2905, 0.2905), abs=1e-9)
    # Ucho do linki (jedyna część koloru pałąka) — jak w wiszącym panelu na pałąku (u532), względem środka panelu.
    eyelet = np.concatenate([p for c, p, _ in parts if c == structures.FIXTURE["yoke"]])
    hung = np.concatenate([p for c, p, _ in structures.matrix_parts("hanging") if c == structures.FIXTURE["yoke"]])
    hung = hung[hung[:, 0] < -k["rear"] + 1e-9] + (0.0, 0.0, k["pivot"])
    assert (eyelet[:, 1].min(), eyelet[:, 1].max()) == pytest.approx((-0.271, -0.249)) and eyelet[:, 2].min() == pytest.approx(0.257)
    assert np.allclose(np.sort(eyelet, axis=0), np.sort(hung, axis=0), atol=1e-9)
    assert np.allclose(structures.matrix_wall_panels(3, 2, "standing"),
                       [(-0.58, 0.87), (0, 0.87), (0.58, 0.87), (-0.58, 0.29), (0, 0.29), (0.58, 0.29)])
    assert np.allclose(structures.matrix_wall_panels(1, 2, "hanging"), [(0, -0.29), (0, -0.87)])

    entry = CatalogEntry(key="m", name="Cameo MATRIX PANEL 3 WW", brand="Cameo", model="MATRIX PANEL 3 WW",
                         size_m={"w": 0.58, "d": 0.067, "h": 0.58}, capture={"dmx_mode": "28 Channel", "dmx_channels": 28})
    scene = Scene(name="matrix-wall", catalog={"m": entry})
    scene.add(Item("fixture", "Ściana", catalog="m", x=1, y=2, z=4.0, params={
        "type": "retro", "mount": "hanging", "matrix_wall": True, "matrix_cols": 3, "matrix_rows": 2, "dmx": [1, 10]}))
    scene.add(Item("fixture", "Panel", catalog="m", x=5, y=2, z=0.0, params={"type": "retro", "mount": "standing"}))
    out, geo = expand_scene(scene)
    wall = [p for p in out if p.item.name == "Ściana"]
    assert len(wall) == 6 and len({p.geom_key for p in wall}) == 1 and all(p.catalog == "m" and p.mvr_class == "Fixture" for p in wall)
    assert [p.fixture["panel"] for p in wall] == list(range(6))
    assert np.allclose(wall[0].matrix[:3, 3], (1, 2 - 0.58, 4 - 0.29)) and np.allclose(wall[5].matrix[:3, 3], (1, 2 + 0.58, 4 - 0.87))
    mesh = geo.mesh(wall[0].geom_key)
    assert mesh.bounds[0][1] == pytest.approx(-0.2905) and mesh.bounds[1][2] == pytest.approx(0.2905)
    single = [p for p in out if p.item.name == "Panel"]
    assert len(single) == 1 and single[0].geom_key.endswith("matrix3ww")
    export_mvr(scene, out, geo, tmp_path / "wall.mvr")
    with zipfile.ZipFile(tmp_path / "wall.mvr") as z:
        root = ET.fromstring(z.read("GeneralSceneDescription.xml"))
    found = sorted(int(a.text) for f in root.iter("Fixture") for a in f.findall("Addresses/Address"))
    assert found == [10 + 28 * n for n in range(6)]
    for bad in ({"matrix_cols": 0}, {"matrix_rows": 6}, {"matrix_cols": 2.5}, {"matrix_wall": "tak"}):
        scene.items[0].params = {"type": "retro", "mount": "hanging", "matrix_wall": True, **bad}
        with pytest.raises(ValueError, match="matrix_"):
            expand_scene(scene)


def test_head_models():
    """Głowy ruchome z opisu (u499, jak sekcja „Głowy ruchome z opisu” w `visualizationStructures.ts`): SHEHDS 19x15 beam/wash
    (400 × 310 × 220 mm z instrukcji SHEHDS, 19 soczewek) i IMRELAX 300 W (590 mm z karty, jedna soczewka) — model z marki, modelu
    i nazwy karty, bryła z opisu niezależnie od wymiarów karty; w scenie — klucz bryły z modelem."""
    from mavinci_cad import structures

    def entry(name, brand, model):
        return CatalogEntry(key="k", name=name, brand=brand, model=model, size_m={"w": 0.38, "d": 0.27, "h": 0.45})

    assert structures.head_model(entry("SHEHDS 19x15 BEAM/WASH", "SHEHDS", "19x15 ")) == "wash1915"
    assert structures.head_model(entry("IMRELAX LED 300W - 3 in 1 ", "IMRELAX", "LED 300W")) == "imrelax300"
    assert structures.head_model(entry("Wash 19x15", "Stairville", None)) is None
    assert structures.head_model(entry("A.LEDA Bee Eyes K10", "A.LEDA", "K10")) is None

    def bounds(key, tilt):
        parts = structures.fixture_parts("moving_head", "cells", "standing", 0.38, 0.27, 0.45, (tilt, 0.0), None, None, None, None, None,
                                         None, key)
        for _, _, nrm in parts:
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
        pts = np.concatenate([p for _, p, _ in parts])
        return pts.min(axis=0), pts.max(axis=0), parts

    lo, hi, parts = bounds("wash1915", 0)
    assert hi[2] == pytest.approx(0.405, abs=1e-9) and lo[2] == pytest.approx(0.0, abs=1e-9)
    assert (lo[1], hi[1]) == pytest.approx((-0.157, 0.157), abs=1e-9)
    lens_verts = 6 * 18 + 6 * (18 - 2)
    assert sum(len(p) for c, p, _ in parts if c == structures.FIXTURE["cells"]) == 19 * lens_verts
    lo, hi, _ = bounds("imrelax300", 90)
    assert hi[2] == pytest.approx(0.59, abs=1e-9)
    assert structures.head_model_height("imrelax300", 90) == pytest.approx(0.59)
    assert structures.head_model_height("wash1915", 0) == pytest.approx(0.405)

    scene = Scene(name="heads", catalog={"k": entry("SHEHDS 19x15 BEAM/WASH", "SHEHDS", "19x15")})
    scene.add(Item("fixture", "Wash", catalog="k", z=0.0, params={"type": "moving_head", "mount": "standing", "aim": [45, 0]}))
    out, geo = expand_scene(scene)
    assert out[0].geom_key.endswith("wash1915")


def test_bee_eye_k10():
    """Claypaky A.leda B-EYE K10 (u470, jak sekcja „A.leda B-EYE K10” w `visualizationStructures.ts`): model z marki, modelu i nazwy
    karty, bryła z rysunku producenta niezależnie od wymiarów karty (głowica w górę 479 mm, poziomo 423 mm, jarzmo 358 mm z pokrywami
    silników 365 mm, od u499 wzorem głów z opisu — podstawa 250 mm, czoło 180 mm przed osią), 19 komórek; wisząca pod punktem
    montażu; w scenie — klucz bryły z modelem."""
    from mavinci_cad import structures

    def entry(name, brand, model):
        return CatalogEntry(key="k", name=name, brand=brand, model=model, size_m={"w": 0.22, "d": 0.3, "h": 0.38})

    assert structures.bee_eye_model(entry("A.LEDA Bee Eyes K10", "A.LEDA", "K10")) == "k10"
    assert structures.bee_eye_model(entry("Clay Paky A.leda B-EYE K10 Easy", "Clay Paky", None)) == "k10"
    assert structures.bee_eye_model(entry("Głowa B-EYE K20", "Clay Paky", "K20")) is None
    assert structures.bee_eye_model(entry("Wash K10", "Stairville", "K10")) is None

    def bounds(tilt, pan=0.0, mount="standing"):
        parts = structures.fixture_parts("moving_head", "cells", mount, 0.22, 0.3, 0.38, (tilt, pan), None, None, None, None, "k10")
        pts = np.concatenate([p for _, p, _ in parts])
        return pts.min(axis=0), pts.max(axis=0), parts

    lo, hi, parts = bounds(90)
    assert hi[2] == pytest.approx(0.479, abs=1e-9) and lo[2] == pytest.approx(0.0, abs=1e-9)
    assert (lo[1], hi[1]) == pytest.approx((-0.1825, 0.1825), abs=1e-9)
    lo, hi, _ = bounds(0)
    assert hi[2] == pytest.approx(0.423, abs=1e-9) and lo[0] == pytest.approx(-0.125, abs=1e-9) and hi[0] == pytest.approx(0.18, abs=1e-9)
    assert structures.bee_eye_height(90) == pytest.approx(0.479) and structures.bee_eye_height(0) == pytest.approx(0.423)
    lens_verts = 6 * 16 + 6 * (16 - 2)
    assert sum(len(p) for c, p, _ in parts if c == structures.FIXTURE["cells"]) == 19 * lens_verts
    for _, _, nrm in parts:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    lo, hi, _ = bounds(45, 0, "hanging")
    assert hi[2] == pytest.approx(0.0, abs=1e-9) and lo[2] < -0.5

    scene = Scene(name="k10", catalog={"k": entry("A.LEDA Bee Eyes K10", "A.LEDA", "K10")})
    scene.add(Item("fixture", "K10", catalog="k", z=3.0, params={"type": "moving_head", "mount": "hanging", "aim": [45, 0]}))
    scene.add(Item("fixture", "K10 b", catalog="k", z=3.0, params={"type": "moving_head", "mount": "hanging", "aim": [45, 0]}))
    out, geo = expand_scene(scene)
    k10 = [p for p in out if p.name.startswith("A.LEDA")]
    assert len(k10) == 2 and k10[0].geom_key == k10[1].geom_key and k10[0].geom_key.endswith("k10")
    mesh = geo.mesh(k10[0].geom_key)
    assert float(mesh.bounds[1][2] - mesh.bounds[0][2]) > 0.5  # bryła K10, nie karta (0,38 m)


def test_portman_fixtures():
    """Portman P1 EVO i P2 EVO (u439, jak sekcja „Portman” w `visualizationStructures.ts`): model z marki i modelu karty, bryły
    z rysunków producenta (P1 1002 × 842 × 168 mm, oś obrotu 446,5 mm nad spodem jarzma, pochylenie głowicy; P2 1687 mm, na
    podstawie z przedłużką 1894 mm, bez pochylenia), 31 soczewek plastra w komórce; P2 stojąca — podstawa jako osobna część."""
    from mavinci_cad import structures

    def entry(name, brand, model):
        return CatalogEntry(key="k", name=name, brand=brand, model=model, size_m={"w": 0.99, "d": 0.17, "h": 0.85})

    assert structures.portman_model(entry("Portman P1 EVO", "Portman", "P1 EVO")) == "p1"
    assert structures.portman_model(entry("Portman Lights P2 EVO lampa retro LED", "Portman Lights", "P2 EVO")) == "p2"
    assert structures.portman_model(entry("Portman P2", None, None)) == "p2"
    assert structures.portman_model(entry("Osłona przeciwdeszczowa z pleksi na portmany p1", "Custom", "Custom")) is None
    assert structures.portman_model(entry("Portman P1 Hexaline", "Portman", "P1 Hexaline")) is None
    assert structures.portman_model(entry("P1", "Ayra", "P1")) is None
    assert len(structures.PORTMAN_HONEY) == 31

    def pts(parts, color=None):
        return np.concatenate([p for c, p, _ in parts if color is None or c == color])

    p1 = structures.fixture_parts("retro", "lens", "standing", 0.99, 0.17, 0.85, None, 7, "hex", "p1")
    a = pts(p1)
    assert a.min(axis=0) == pytest.approx((-0.0835, -0.502, 0.0), abs=1e-3) and a.max(axis=0) == pytest.approx((0.0835, 0.502, 0.8415), abs=1e-3)
    assert a[:, 2].min() == pytest.approx(0.0, abs=1e-9) and a[:, 2].max() == pytest.approx(0.8415, abs=1e-9)
    assert len(pts(p1, structures.PORTMAN["honey"])) == 7 * 31 * 12
    for _, _, nrm in p1:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    up = structures.fixture_parts("retro", "lens", "standing", 0.99, 0.17, 0.85, (30, 0), 7, "hex", "p1")
    assert pts(up, structures.PORTMAN["honey"])[:, 0].mean() < pts(p1, structures.PORTMAN["honey"])[:, 0].mean()  # czoło w górę
    yoke = [p for c, p, _ in up if c == structures.PORTMAN["knob"]][0]
    assert yoke == pytest.approx([p for c, p, _ in p1 if c == structures.PORTMAN["knob"]][0])  # jarzmo nieruchome
    hung = pts(structures.fixture_parts("retro", "lens", "hanging", 0.99, 0.17, 0.85, None, 7, "hex", "p1"))
    assert hung[:, 2].max() == pytest.approx(0.0, abs=1e-9) and hung[:, 2].min() == pytest.approx(-0.8415, abs=1e-9)
    base = structures.fixture_parts("retro", "lens", "standing", 0.223, 0.189, 1.687, (25, 0), 6, "line", "p2")
    b = pts(base)
    assert b[:, 2].min() == pytest.approx(0.0, abs=1e-9) and b[:, 2].max() == pytest.approx(1.894, abs=1e-9)
    assert abs(b[:, 1]).max() == pytest.approx(0.162, abs=1e-9)
    assert b[:, 0].max() - b[:, 0].min() == pytest.approx(0.286, abs=1e-9)
    assert len(pts(base, structures.PORTMAN["honey"])) == 6 * 31 * 12
    flat = structures.fixture_parts("retro", "lens", "standing", 0.223, 0.189, 1.687, None, 6, "line", "p2")
    assert all(np.array_equal(x[1], y[1]) for x, y in zip(base, flat))  # P2 bez pochylenia
    stand = pts(structures.fixture_parts("retro", "lens", "stand", 0.223, 0.189, 1.687, None, 6, "line", "p2"))
    assert stand[:, 2].max() == pytest.approx(1.687, abs=1e-9) and abs(stand[:, 1]).max() == pytest.approx(0.1115, abs=1e-9)
    assert structures.portman_height("p2", "standing") == pytest.approx(1.894) and structures.portman_height("p1", "stand") == pytest.approx(0.8415)
    scene = Scene(name="portman", catalog={
        "p1": CatalogEntry(key="p1", name="Portman P1 EVO", brand="Portman", model="P1 EVO", size_m={"w": 0.99, "d": 0.17, "h": 0.85}),
        "p2": CatalogEntry(key="p2", name="Portman Lights P2 EVO", brand="Portman Lights", model="P2 EVO",
                           size_m={"w": 0.223, "d": 0.189, "h": 1.687}),
    })
    scene.add(Item("fixture", "P2", x=1.0, z=0.4, catalog="p2", params={"type": "retro", "mount": "standing"}))
    scene.add(Item("fixture", "P2S", x=3.0, z=1.5, catalog="p2", params={"type": "retro", "mount": "standing", "stand": True}))
    scene.add(Item("fixture", "P1", x=5.0, z=4.0, catalog="p1", params={"type": "retro", "mount": "hanging", "aim": [20, 0]}))
    parts, geo = expand_scene(scene)
    p2 = [p for p in parts if p.item.name == "P2"]
    assert [p.name for p in p2] == ["Portman Lights P2 EVO", "Podstawa Portman P2 EVO z przedłużką"]
    lamp = geo.mesh(p2[0].geom_key).copy()
    lamp.apply_transform(p2[0].matrix)
    assert (float(lamp.bounds[0][2]), float(lamp.bounds[1][2])) == pytest.approx((0.4 + 0.207, 0.4 + 1.894), abs=1e-6)
    stand_base = geo.mesh(p2[1].geom_key).copy()
    stand_base.apply_transform(p2[1].matrix)
    assert (float(stand_base.bounds[0][2]), float(stand_base.bounds[1][2])) == pytest.approx((0.4, 0.4 + 0.207), abs=1e-6)
    assert p2[0].mvr_class == "Fixture" and p2[1].mvr_class == "SceneObject"
    names = [p.name for p in parts if p.item.name == "P2S"]
    assert "Podstawa Portman P2 EVO z przedłużką" not in names and any(n.startswith("Statyw Gravity") for n in names)
    p1part = next(p for p in parts if p.item.name == "P1")
    m = geo.mesh(p1part.geom_key).copy()
    m.apply_transform(p1part.matrix)
    assert float(m.bounds[1][2]) == pytest.approx(4.0, abs=1e-6) and float(m.bounds[0][2]) < 4.0 - 0.8


def test_gravity_stand():
    """Statyw Gravity (u416, jak ``standMeshes`` w CRM): podstawa WB 431 B 563 × 563 mm, sztyca według wysokości, statyw pod
    urządzeniem na statywie i pod skrzynią ustawioną na statywie — osobna bryła (SceneObject) od podłogi, pionowo."""
    from mavinci_cad import structures

    assert structures.gravity_pole(1.2) == "sp" and structures.gravity_pole(1.8) == "tls"
    for top in (1.2, 1.8, 2.415):
        pts = np.concatenate([p for _, p, _ in structures.stand_parts(top)])
        assert pts[:, 2].min() == pytest.approx(0.0) and pts[:, 2].max() == pytest.approx(top)
        assert abs(pts[:, 0]).max() == pytest.approx(0.2815, abs=1e-9) and abs(pts[:, 1]).max() == pytest.approx(0.2815 + 0.002, abs=1e-9)
    tls = structures.stand_parts(1.8)
    sp = structures.stand_parts(1.2)
    assert {c for c, _, _ in tls} == {structures.GRAVITY[k] for k in ("plate_color", "plastic", "chrome", "feet", "tube")}
    assert sum(len(p) for _, p, _ in tls) > sum(len(p) for _, p, _ in sp)  # tuleja i LockPin
    for _, pos, nrm in tls + sp:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    scene = Scene(name="statyw", catalog={
        "p1": CatalogEntry(key="p1", name="Portman P1 EVO", size_m={"w": 0.99, "d": 0.17, "h": 0.85}),
        "k10": CatalogEntry(key="k10", name="QSC K10.2", size_m={"w": 0.32, "d": 0.3, "h": 0.519}),
    })
    scene.add(Item("fixture", "A", catalog="p1", x=2, y=1, z=1.8, rz=30, params={"type": "retro", "mount": "standing", "stand": True}))
    scene.add(Item("fixture", "B", catalog="p1", x=4, y=1, z=1.8, params={"type": "retro", "mount": "standing"}))
    scene.add(Item("speaker", "C", catalog="k10", x=6, y=1, z=1.2, params={"stack": "stand"}))
    parts, _ = expand_scene(scene)
    stands = [p for p in parts if p.name.startswith("Statyw Gravity")]
    assert [p.name for p in stands] == ["Statyw Gravity WB 431 B + TLS P 431", "Statyw Gravity WB 431 B + SP 2332 B"]
    assert all(p.mvr_class == "SceneObject" and p.catalog is None for p in stands)
    assert np.allclose(stands[0].matrix[:3, 3], (2, 1, 0)) and np.allclose(stands[1].matrix[:3, 3], (6, 1, 0))


def test_banner():
    """Plakat (u557, jak ``bannerMeshes`` w CRM): tkanina 2 × 3 m z górną krawędzią na ``z``, tunele z rurkami 35 mm, na statywach — płyta
    WB 431 B, sztyca TLS P 431 i przedłużka 50 cm w osi sztycy 88,5 mm za frontem, obejma na wierzchu przedłużki; wspólny statyw — bez
    statywu z jednej strony; podwieszony — bez statywów; grafika na całym froncie; zły format i mocowanie — błąd."""
    from mavinci_cad import banner
    from mavinci_cad.geometry import _picture_front

    lo, hi = banner.stand_range()
    assert (lo, hi) == pytest.approx((1.9485, 2.9185), abs=1e-9)
    assert banner.pole_top(hi) - structures_plate_top() == pytest.approx(2.4, abs=1e-9)
    scene = Scene(name="plakaty", catalog={
        "wb": CatalogEntry(key="wb", name="Gravity WB Podstawa do sztyc Gwint m20", brand="Gravity", model="Gravity WB",
                           size_m={"w": 0.563, "d": 0.563, "h": 0.015}),
        "tls": CatalogEntry(key="tls", name="SZTYCA Drążek dystansowy 240cm", brand="Gravity", model="GTLSP431", size_m={"w": 0.04, "d": 0.04, "h": 2.4}),
        "ext": CatalogEntry(key="ext", name="Przedłużka do sztycy dystansowej", brand="Custom", model="Custom", size_m={"w": 0.035, "d": 0.035, "h": 0.5}),
    })
    cards = {"stand_catalog": "wb", "stand_pole_catalog": "tls", "ext_catalog": "ext"}
    scene.add(Item("banner", "Plakat 1", x=0.0, y=0.0, z=2.91, params={"width": 2.0, "height": 3.0, "mount": "stands", **cards}))
    scene.add(Item("banner", "Plakat 2", x=0.0, y=2.0, z=2.91, params={"width": 2.0, "height": 3.0, "mount": "stands", "stand_left": False, **cards}))
    scene.add(Item("banner", "Podwieszony", x=4.0, y=0.0, z=3.2, params={"width": 2.0, "height": 3.0, "mount": "hanging"}))
    parts, geo = expand_scene(scene)
    by_item: dict[str, list] = {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        by_item.setdefault(part.item.name, []).append((part, mesh.bounds))
    fabric = by_item["Plakat 1"][0][1]
    assert (float(fabric[0][2]), float(fabric[1][2])) == pytest.approx((2.91 - 3.0, 2.91), abs=1e-9)
    assert (float(fabric[0][1]), float(fabric[1][1])) == pytest.approx((-1.0, 1.0), abs=1e-9)
    assert float(fabric[1][0]) == pytest.approx(0.0, abs=1e-9)
    counted = [p.catalog for name in ("Plakat 1", "Plakat 2") for p, _ in by_item[name] if p.catalog]
    assert counted.count("wb") == 3 and counted.count("tls") == 3 and counted.count("ext") == 3
    assert not [p for p, _ in by_item["Podwieszony"] if p.catalog]
    # Sztyca TLS do spodu przedłużki, przedłużka do obejmy; oś 88,5 mm za frontem, na krawędziach plakatu.
    pole = [b for p, b in by_item["Plakat 1"] if p.catalog == "tls"]
    ext = [b for p, b in by_item["Plakat 1"] if p.catalog == "ext"]
    assert [float(b[1][2]) for b in pole] == pytest.approx([banner.pole_top(2.91)] * 2, abs=1e-6)
    assert [float(b[1][2]) for b in ext] == pytest.approx([2.91 - banner.EXT_DROP] * 2, abs=1e-6)
    assert sorted(float((b[0][1] + b[1][1]) / 2) for b in ext) == pytest.approx([-1.0, 1.0], abs=1e-6)
    assert float((ext[0][0][0] + ext[0][1][0]) / 2) == pytest.approx(banner.POLE_X, abs=1e-6)
    # Wspólny statyw: drugi plakat bez statywu z lewej (−y, przy pierwszym), obejma 5 mm nad górną krawędzią.
    second = [b for p, b in by_item["Plakat 2"] if p.catalog == "ext"]
    assert len(second) == 1 and float((second[0][0][1] + second[0][1][1]) / 2) == pytest.approx(3.0, abs=1e-6)
    hardware = by_item["Plakat 1"][1][1]
    assert float(hardware[1][2]) == pytest.approx(2.915, abs=1e-6)
    assert _picture_front(scene, scene.items[0], geo, []) == pytest.approx((0.0, -1.0, 1.0, -3.0, 0.0))
    # Części jak w CRM: przedłużki w siatce plakatu = osobne części przedłużek.
    spec = banner.check_spec({"width": 2.0, "height": 3.0})
    whole = sum(len(p) for _, p, _ in banner.banner_parts(spec))
    split = sum(len(p) for _, p, _ in banner.banner_parts(spec, False)) + 2 * sum(len(p) for _, p, _ in banner.extension_parts())
    assert whole == split
    for bad in ({"width": 9.0}, {"mount": "truss"}, {"stand_left": "nie"}):
        with pytest.raises(ValueError):
            banner.check_spec(bad)


def test_falling_star():
    """Spadająca gwiazda (u558, jak ``visualizationFallingStar.ts``): ogon z tyłu i gwiazda przed nim (obrysy przeciwnie do ruchu
    wskazówek zegara, trójkąty ogona pokrywają obrys), rowki 1 mm przed frontem gwiazdy w kolorze przyciemnionym, dwie podstawy
    60 × 11 cm prostopadle do ogona; ogon w prawo — odbicie; części osobno = cała bryła; karty: gwiazda, ogon, dwie podstawy albo cały
    dekor."""
    from mavinci_cad import falling_star, scenery

    F = falling_star.FALLING_STAR

    def area(ring):
        return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2

    spec = scenery.check_spec({"piece": "falling-star", "side": "left", "thickness": 0.01, "color": "#ba9036", "print": True})
    assert spec["print"] is False and scenery.layers("falling-star") == 2
    assert F["h"] == pytest.approx(1.906983, abs=1e-6)
    for side in scenery.SIDES:
        panels = scenery.panels("falling-star", side)
        assert [(accent, layer) for accent, layer, _, _ in panels] == [(False, 0), (False, 1)]
        for _, _, convex, ring in panels:
            assert area(ring) > 0
            assert sum(abs(area(p)) for p in convex) == pytest.approx(area(ring), rel=1e-9)
        tail_ring = panels[0][3]
        assert min(y for y, _ in tail_ring) == pytest.approx(-F["w"] / 2 if side == "left" else F["w"] / 2 - F["tail"]["w"], abs=1e-9)
        assert max(z for _, z in tail_ring) == pytest.approx(F["tail"]["h"], abs=1e-9)
        star = panels[1][3]
        assert max(y for y, _ in star) - min(y for y, _ in star) == pytest.approx(F["star"]["w"], abs=1e-9)
        assert max(z for _, z in star) - min(z for _, z in star) == pytest.approx(F["star"]["h"], abs=1e-9)
    # Rowki: krawędzie równoległe do krawędzi gwiazdy w odległości osi rowka ± 3 mm.
    star = falling_star.star_ring("left")
    for d in (0.039, 0.045, 0.069, 0.075, 0.099, 0.105):
        ring = falling_star.inset(star, d)
        for i in range(10):
            a, b = star[i], star[(i + 1) % 10]
            p = ring[i]
            dist = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / math.hypot(b[0] - a[0], b[1] - a[1])
            assert dist == pytest.approx(d, abs=1e-9)
    assert falling_star.groove_color("#ba9036") == "#664f1e"
    parts = scenery.scenery_parts(spec)
    assert [color for color, _, _ in parts] == ["#ba9036", "#664f1e"]
    pts = np.concatenate([p for _, p, _ in parts])
    assert pts.min(axis=0) == pytest.approx((-0.305, -F["w"] / 2, 0.0), abs=1e-9)
    assert pts.max(axis=0) == pytest.approx((0.295, F["w"] / 2, F["h"]), abs=1e-9)
    assert parts[1][1][:, 0] == pytest.approx(0.011)
    for _, _, nrm in parts:
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-9)
    right = np.concatenate([p for _, p, _ in scenery.scenery_parts({**spec, "side": "right"})])
    assert np.array_equal(np.unique(np.round(right * [1, -1, 1], 9) + 0.0, axis=0), np.unique(np.round(pts, 9) + 0.0, axis=0))
    # Podstawy: 60 cm w głąb (x), 11 cm, w osiach nacięć 14 i 61,6 cm od lewego końca ogona.
    for which, u in (("base0", 0.14), ("base1", 0.616)):
        b = np.concatenate([p for _, p, _ in scenery.scenery_parts(spec, which)])
        assert b.min(axis=0) == pytest.approx((-0.305, u - F["w"] / 2 - 0.005, 0.0), abs=1e-9)
        assert b.max(axis=0) == pytest.approx((0.295, u - F["w"] / 2 + 0.005, 0.11), abs=1e-9)
    whole = sum(len(p) for _, p, _ in parts)
    assert whole == sum(len(p) for which in scenery.FALLING_STAR_PARTS for _, p, _ in scenery.scenery_parts(spec, which))

    # Karty: gwiazda, ogon i dwie podstawy; cały dekor — jedna karta.
    catalog = {k: CatalogEntry(key=k, name=n, brand="Custom", model="Custom", size_m={"w": 1.0, "d": 0.01, "h": 1.0}) for k, n in (
        ("star", "Gwiazda złota – pięcioramienna"), ("tail", "Ogoń spadającej gwiazdy"), ("base", "Podstawa stabilizująca do gwiazdy- złota"),
        ("set", "Spadająca gwiazda"))}
    params = {"piece": "falling-star", "side": "right", "thickness": 0.01, "color": "#ba9036", "accent": "#d3bb73", "print": False}
    scene = Scene(name="gwiazdy", catalog=catalog)
    scene.add(Item("scenery", "Gwiazda 1", x=0.0, y=0.0, params={**params, "star_catalog": "star", "tail_catalog": "tail", "base_catalog": "base"}))
    scene.add(Item("scenery", "Gwiazda 2", x=3.0, y=0.0, params={**params, "set_catalog": "set", "star_catalog": "star"}))
    out, geo = expand_scene(scene)
    first = [p.catalog for p in out if p.item.name == "Gwiazda 1"]
    second = [p.catalog for p in out if p.item.name == "Gwiazda 2"]
    assert first == ["tail", "star", "base", "base"] and second == ["set", None, None, None]
    assert all(p.layer == "Efekty i dodatki" for p in out)


def test_dancers():
    """Bawiący się goście (u559, jak ``visualizationDancers.ts``): lista osób z CRM — obrys parkietu na podłodze, postać w skali
    wzrostu w miejscu osoby, obrócona o jej kierunek, stopy na ``z``; postawy taneczne (solo, pary), kobieta w sukience albo
    w spodniach; zła lista — błąd."""
    from mavinci_cad import dancers, people

    rows = [[1.0, -0.5, 90.0, 1.9, "m", "up", 0, "#9fb8d6"], [-1.0, 0.5, 0.0, 1.62, "f", "closed_woman", 1, "#b3202a"],
            [0.0, 0.0, 180.0, 1.82, "m", "closed_man", 0, "#1d1d21"]]
    spec = dancers.check_spec({"length": 6.0, "width": 4.0, "people": rows})
    assert [d["body"] for d in spec["people"]] == ["male", "female", "male"] and spec["people"][1]["dress"] is True
    for bad in ({"length": 0.5}, {"people": [[0, 0, 0, 1.4, "m", "up", 0, "#000000"]]}, {"people": [[0, 0, 0, 1.8, "x", "up", 0, "#000000"]]},
                {"people": [[0, 0, 0, 1.8, "m", "salsa", 0, "#000000"]]}, {"people": [[9, 0, 0, 1.8, "m", "up", 0, "#000000"]]},
                {"people": [[0, 0, 0, 1.8, "m", "up", True, "#000000"]]}, {"people": [[0, 0, 0, 1.8, "m", "up", 0, "red"]]}):
        with pytest.raises(ValueError):
            dancers.check_spec({"length": 6.0, "width": 4.0, "people": rows, **bad})
    border = dancers.border_mesh(6.0, 4.0)
    assert border.bounds.flatten().tolist() == pytest.approx([-3.0, -2.0, 0.0, 3.0, 2.0, 0.006])
    # Postawy: ręce w górze — dłonie nad głową; sukienka — ubranie do kolan, bez spodni.
    up = np.concatenate([p for _, p, _ in people.dancer_parts("up", "male", False)])
    assert up[:, 2].max() > 2.0
    dressed = {c for c, _, _ in people.dancer_parts("sway", "female", True)}
    assert people.P["pants"] not in dressed and people.DANCER_OUTFIT in dressed
    assert people.P["pants"] in {c for c, _, _ in people.dancer_parts("sway", "female", False)}
    tall = dancers.person_mesh({"pose": "sway", "body": "male", "dress": False, "color": "#9fb8d6", "height": 1.9})
    base = dancers.person_mesh({"pose": "sway", "body": "male", "dress": False, "color": "#9fb8d6", "height": people.BASE})
    assert tall.bounds[1][2] == pytest.approx(base.bounds[1][2] * 1.9 / people.BASE) and tall.bounds[0][2] == pytest.approx(0.0, abs=1e-9)

    scene = Scene(name="parkiet", catalog={})
    scene.add(Item("dancers", "Bawiący się goście", x=2.0, y=1.0, z=0.02, params={"length": 6.0, "width": 4.0, "count": 3, "people": rows}))
    parts, geo = expand_scene(scene)
    assert len(parts) == 4 and all(p.layer == "Parkiet" for p in parts) and not [p for p in parts if p.catalog]
    first = geo.mesh(parts[1].geom_key).copy()
    first.apply_transform(parts[1].matrix)
    # Osoba 1: (1, −0,5) w układzie parkietu w (2, 1), przodem w +y (90°), stopy na 2 cm.
    assert float(first.bounds[0][2]) == pytest.approx(0.02, abs=1e-6)
    center = (first.bounds[0] + first.bounds[1]) / 2
    assert abs(center[0] - 3.0) < 0.35 and abs(center[1] - 0.5) < 0.35
    assert parts[1].geom_key != parts[3].geom_key


def structures_plate_top() -> float:
    from mavinci_cad.structures import GRAVITY_PLATE_TOP
    return GRAVITY_PLATE_TOP


def test_stand_shared_plate():
    """Dwie lampy na jednej płycie Gravity (u529, jak w CRM): przednia na Athletic SAT-3 w środkowym gnieździe, tylna na TLS P 431
    w gnieździe 21 cm za nią — bez własnej płyty (``stand_plate: false``); płyta i sztyce osobno, z kartami; zła sztyca — błąd."""
    from mavinci_cad import structures

    sat = np.concatenate([p for _, p, _ in structures.stand_parts(0.9, "sat3")])
    assert sat[:, 2].max() == pytest.approx(0.9) and abs(sat[:, 0]).max() == pytest.approx(0.2815, abs=1e-9)
    pole = np.concatenate([p for _, p, _ in structures.stand_parts(1.95, "tls", with_plate=False)])
    assert pole[:, 2].min() == pytest.approx(structures.GRAVITY_PLATE_TOP) and pole[:, 2].max() == pytest.approx(1.95)
    assert abs(pole[:, :2]).max() < 0.1
    # Płyta i sztyca osobno = cały statyw (te same trójkąty).
    whole = np.concatenate([p for _, p, _ in structures.stand_parts(1.95, "tls")])
    split = np.concatenate([p for _, p, _ in structures.stand_parts(1.95, "tls", with_pole=False)] + [pole])
    assert len(whole) == len(split) and np.allclose(np.sort(whole, axis=0), np.sort(split, axis=0))
    # SAT-3 — bez zawleczki SP 2332 B.
    assert sum(len(p) for _, p, _ in structures.stand_parts(1.0, "sat3")) < sum(len(p) for _, p, _ in structures.stand_parts(1.0, "sp"))
    scene = Scene(name="dwie", catalog={
        "p1": CatalogEntry(key="p1", name="Portman P1 EVO", size_m={"w": 0.99, "d": 0.17, "h": 0.85}),
        "wb": CatalogEntry(key="wb", name="Gravity WB Podstawa do sztyc Gwint m20", brand="Gravity", model="Gravity WB",
                           size_m={"w": 0.563, "d": 0.563, "h": 0.015}),
        "sat": CatalogEntry(key="sat", name="SZTYCA Z GWINTEM GŁOŚNIKOWA 116cm", brand="ATHLETIC", model="SAT-3", size_m={"w": 0.038, "d": 0.038, "h": 1.16}),
        "tls": CatalogEntry(key="tls", name="SZTYCA Drążek dystansowy 240cm", brand="Gravity", model="GTLSP431", size_m={"w": 0.04, "d": 0.04, "h": 2.4}),
    })
    scene.add(Item("fixture", "Przód", catalog="p1", x=2, y=1, z=0.9, rz=90, params={
        "type": "retro", "mount": "standing", "stand": True, "stand_pole": "sat3", "stand_catalog": "wb", "stand_pole_catalog": "sat"}))
    scene.add(Item("fixture", "Tył", catalog="p1", x=2, y=1 - 0.21, z=1.95, rz=90, params={
        "type": "retro", "mount": "standing", "stand": True, "stand_pole": "tls", "stand_plate": False, "stand_pole_catalog": "tls"}))
    parts, geo = expand_scene(scene)
    stands = [p for p in parts if p.catalog in ("wb", "sat", "tls")]
    assert [(p.item.name, p.catalog, p.name) for p in stands] == [
        ("Przód", "wb", "Gravity Gravity WB"), ("Przód", "sat", "ATHLETIC SAT-3"), ("Tył", "tls", "Gravity GTLSP431")]
    bounds = []
    for part in stands:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bounds.append(mesh.bounds)
    assert bounds[0][1][2] == pytest.approx(structures.GRAVITY_PLATE_TOP + 0.004)  # płyta z gumą uchwytów
    assert bounds[1][1][2] == pytest.approx(0.9) and bounds[2][1][2] == pytest.approx(1.95)
    assert bounds[2][0][2] == pytest.approx(structures.GRAVITY_PLATE_TOP)
    # Gniazdo tylnej sztycy 21 cm za środkiem płyty: przy rz = 90 — w −Y (tuleja TLS Ø 56 mm; pokrętło zacisku w +Y); w obrysie płyty.
    assert (bounds[2][0][0] + bounds[2][1][0]) / 2 == pytest.approx(2, abs=1e-6)
    assert bounds[2][0][1] == pytest.approx(1 - 0.21 - 0.028, abs=1e-6) and bounds[2][0][1] > bounds[0][0][1]
    # Bez kart — płyta i sztyca z nazw.
    scene.items[0].params = {"type": "retro", "mount": "standing", "stand": True, "stand_pole": "sp"}
    parts, _ = expand_scene(scene)
    assert [p.name for p in parts if p.item.name == "Przód" and p.mvr_class == "SceneObject" and p.catalog is None][:2] == [
        "Płyta Gravity WB 431 B", "Sztyca Gravity SP 2332 B"]
    for bad in ({"stand_pole": "x"}, {"stand_plate": "nie"}):
        scene.items[0].params = {"type": "retro", "mount": "standing", "stand": True, **bad}
        with pytest.raises(ValueError):
            expand_scene(scene)


def test_library_speaker_models():
    """Gotowe modele głośników z plików CAD producentów (data/meyer/ULTRA-X40.glb, data/rcf/ART-932-A.glb — te same pliki co
    public/models w CRM): wymiary skrzyń, dopasowanie do karty (bez zastępczego ULTRA-X40 w MAPP), model w scenie na podłodze."""
    from mavinci_cad import structures

    root = Path(__file__).resolve().parents[2] / "public" / "models"
    for model, info in structures.LIBRARY.items():
        if info.get("built"):
            continue  # u441: bryły QSC z rysunków (test_qsc_models)
        path = structures.DATA_DIR / info["file"]
        assert path.is_file(), info["file"]
        if root.is_dir():
            assert (root / info["file"]).read_bytes() == path.read_bytes(), f"{info['file']}: inna kopia w public/models"
        mesh = structures.library_mesh(model)
        assert mesh.visual.kind == "face" and len(mesh.faces) <= 12000
        size = info["size"]
        assert mesh.extents == pytest.approx([size["d"], size["w"], size["h"]], abs=0.003)
        assert np.allclose(mesh.bounds.mean(0), 0.0, atol=0.002)
    art = CatalogEntry(key="art", name="Kolumna RCF ART932-a", brand="RCF", model="ART932-a",
                       size_m={"w": 0.37, "d": 0.363, "h": 0.642}, mapp={"proxy": "ULTRA-X40 (110 x 50)"})
    qsc = CatalogEntry(key="qsc", name="Kolumna Aktywna QSC K10.2", brand="QSC", model="K10.2", mapp={"proxy": "ULTRA-X40 (110 x 50)"})
    ultra = CatalogEntry(key="ux", name="ULTRA-X40", brand="Meyer Sound", model="ULTRA-X40", mapp={"model": "ULTRA-X40 (110 x 50)"})
    assert structures.library_model(art) == "ART-932-A" and structures.library_model(qsc) == "QSC-K10.2"  # u441: bryła z rysunków
    assert structures.library_model(ultra) == "ULTRA-X40"
    assert structures.library_model(CatalogEntry(key="x", name="Top", brand="Meyer Sound", model="ULTRA X40")) == "ULTRA-X40"
    scene = Scene(name="t", catalog={"art": art})
    scene.add(Item("speaker", "ART", x=1.0, catalog="art", params={"count": 2, "stack": "ground"}))
    parts, geo = expand_scene(scene)
    assert [p.name for p in parts] == ["RCF ART932-a", "RCF ART932-a"]
    tops = []
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        assert mesh.visual.kind == "face"
        mesh.apply_transform(part.matrix)
        tops.append(mesh.bounds[:, 2])
    assert tops[0][0] == pytest.approx(0.0, abs=0.002) and tops[1][1] == pytest.approx(2 * 0.642, abs=0.003)


def test_wash_head_leds():
    """Głowa ruchoma wash z liczbą diod z nazwy karty (u455, jak ``ledCount`` / ``headCells`` w CRM): „19x15” — 19 diod w plastrze
    w obrysie głowicy, bez liczby albo 7 — siedem soczewek, spot — jedna soczewka; liczba diod w kluczu siatki."""
    from mavinci_cad import structures

    def entry(name, model=None):
        return CatalogEntry(key=name, name=name, model=model, size_m={"w": 0.38, "d": 0.27, "h": 0.45})

    assert structures.led_count(entry("SHEHDS 19x15 BEAM/WASH", "19x15 ")) == 19
    assert structures.led_count(entry("LED PAR 7×18 W RGBWA+UV")) == 7
    assert structures.led_count(entry("Wash 19 x 15W")) == 19
    for name in ("A.LEDA Bee Eyes K10", "Kratownica 2x3 m", "IMRELAX LED 300W - 3 in 1 ", "Ekran 1920x1080"):
        assert structures.led_count(entry(name)) is None

    def glass(parts):
        return [p for c, p, _ in parts if c == structures.FIXTURE["cells"]]

    led19 = structures.fixture_parts("moving_head", "cells", "standing", 0.38, 0.27, 0.45, None, leds=19)
    led7 = structures.fixture_parts("moving_head", "cells", "standing", 0.38, 0.27, 0.45, None, leds=7)
    plain = structures.fixture_parts("moving_head", "cells", "standing", 0.38, 0.27, 0.45)
    per = sum(len(p) for p in glass(plain)) // 7
    assert sum(len(p) for p in glass(led19)) == 19 * per
    assert sum(len(p) for p in glass(led7)) == 7 * per
    spot = structures.fixture_parts("moving_head", "lens", "standing", 0.38, 0.27, 0.45, None, leds=19)
    assert not glass(spot)
    scene = Scene(name="wash", catalog={"w": entry("SHEHDS 19x15 BEAM/WASH", "19x15 "), "k": entry("A.LEDA Bee Eyes K10")})
    scene.add(Item("fixture", "A", catalog="w", params={"type": "moving_head", "mount": "standing"}))
    scene.add(Item("fixture", "B", catalog="k", params={"type": "moving_head", "mount": "standing"}))
    parts, geo = expand_scene(scene)
    assert parts[0].geom_key != parts[1].geom_key and parts[0].geom_key.endswith(":19")


def test_stairs_sm04_cover():
    """Schody Alustage SM-04 (u458, jak ``stairsMeshes`` w CRM): wymiary z karty, rama, stopnie i listwy aluminiowe na przodach
    stopni; obicie jak scena (z CRM: ``cover``, ``top_cover`` i kolory) — przody i boki stopni, wierzch; zły rodzaj — błąd."""
    from mavinci_cad.structures import STAIRS

    card = CatalogEntry(key="sm04", name="SCHODY MODUŁOWE 40cm", brand="ALUSTAGE", model="SM-04", size_m={"w": 0.99, "d": 0.4, "h": 0.4})
    scene = Scene(name="schody", catalog={"sm04": card})
    scene.add(Item("stairs", "Schody", x=1.0, catalog="sm04", params={"steps": 2}))
    scene.add(Item("stairs", "Schody HIPS", x=3.0, catalog="sm04",
                   params={"steps": 2, "cover": "hips", "cover_color": "#f2f2f0", "top_cover": "hips", "top_color": "#ffffff"}))
    parts, geo = expand_scene(scene)
    plain = geo.mesh(parts[0].geom_key)
    lo, hi = plain.bounds
    assert (float(lo[0]), float(hi[0]), float(hi[1] - lo[1])) == pytest.approx((-0.2, 0.2, 0.99), abs=1e-6)
    assert (float(lo[2]), float(hi[2])) == pytest.approx((0.0, 0.4 + STAIRS["nosing_t"]), abs=1e-6)
    colors = {tuple(c[:3]) for c in plain.visual.face_colors.tolist()}
    assert colors == {(0x1B, 0x1C, 0x1F), (0x2A, 0x2B, 0x2E), (0xC4, 0xC8, 0xCD), (0x8D, 0x93, 0x9A)}
    covered = geo.mesh(parts[1].geom_key)
    colors = {tuple(c[:3]) for c in covered.visual.face_colors.tolist()}
    assert (0xF2, 0xF2, 0xF0) in colors and (0xFF, 0xFF, 0xFF) in colors
    assert float(covered.bounds[1][2]) == pytest.approx(0.4 + STAIRS["cover"]["top"][1], abs=1e-6)
    scene.items[1].params["cover"] = "velvet"
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_stanchions():
    """Słupki z kordonem (u454, jak ``stanchionMeshes`` w CRM): rząd słupków wzdłuż osi Y elementu, wysokość 95 cm, kordon po krzywej
    łańcuchowej o długości 150 cm (najniżej hak − zwis), kolory kordonu i słupków; karta bez wymiarów nie przeszkadza; złe
    parametry — błąd."""
    from mavinci_cad.structures import STANCHION, stanchion_catenary

    span, a, sag = stanchion_catenary(1.4)
    assert 2 * a * math.sinh(span / 2 / a) == pytest.approx(STANCHION["rope_length"], abs=1e-9)
    assert 0.28 < sag < 0.3
    card = CatalogEntry(key="k", name="Kordon Słupek Hotelowy", brand="CUSTOM", model="Kordon", size_m={"w": 0.32, "d": 0.32, "h": 0.95})
    scene = Scene(name="kordon", catalog={"k": card})
    scene.add(Item("stanchion", "Słupki", x=2.0, y=1.0, z=0.0, rz=90.0, catalog="k",
                   params={"count": 4, "spacing": 1.4, "rope": "red", "post": "gold"}))
    scene.add(Item("stanchion", "Słupki 2", x=6.0, y=1.0, z=0.4, params={"count": 3, "spacing": 0.8, "rope": "gold", "post": "chrome"}))
    parts, geo = expand_scene(scene)
    bounds = {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bounds[part.item.name] = (mesh.bounds, mesh)
    (lo, hi), mesh = bounds["Słupki"]
    # Obrót 90°: rząd wzdłuż X sceny.
    assert float(hi[0] - lo[0]) == pytest.approx(3 * 1.4 + 0.32, abs=1e-6)
    assert float(hi[1] - lo[1]) == pytest.approx(0.32, abs=1e-6)
    assert (float(lo[2]), float(hi[2])) == pytest.approx((0.0, 0.95), abs=1e-6)
    colors = {tuple(c[:3]) for c in mesh.visual.face_colors.tolist()}
    assert (0x8E, 0x1B, 0x22) in colors and (0xB8, 0x91, 0x3A) in colors
    (lo, hi), mesh = bounds["Słupki 2"]
    assert (float(lo[2]), float(hi[2])) == pytest.approx((0.4, 1.35), abs=1e-6)
    colors = {tuple(c[:3]) for c in mesh.visual.face_colors.tolist()}
    assert (0xC9, 0xA5, 0x4A) in colors and (0xC4, 0xC9, 0xCF) in colors
    for bad in ({"count": 13}, {"count": 2.5}, {"spacing": 2.0}, {"rope": "blue"}, {"post": "black"}):
        scene.items[1].params = {"count": 3, "spacing": 0.8, "rope": "gold", "post": "chrome", **bad}
        with pytest.raises(ValueError):
            expand_scene(scene)


def test_mirror_ball():
    """Kula lustrzana (u452, jak ``mirrorBallMeshes`` w CRM): punkt zawieszenia na wysokości elementu, kula pod nim; silnik Varytec do kul
    mniejszych niż 40 cm, Stairville MBM40D od 40 cm, bez silnika — ucho; bez karty — średnica z parametru; zły silnik — błąd."""
    from mavinci_cad.structures import MIRROR_BALL, mirror_ball_height

    ball = CatalogEntry(key="b", name="Kula disco 50cm", brand="Show gear", model="Mirror ball", size_m={"w": 0.5, "d": 0.5, "h": 0.5})
    scene = Scene(name="kula", catalog={"b": ball})
    scene.add(Item("mirror_ball", "Kula", x=2.0, y=1.0, z=3.35, catalog="b", params={"diameter": 0.5, "motor": "large"}))
    scene.add(Item("mirror_ball", "Kula mała", x=4.0, y=1.0, z=3.0, params={"diameter": 0.2, "motor": "small"}))
    scene.add(Item("mirror_ball", "Kula bez silnika", x=6.0, y=1.0, z=3.0, params={"diameter": 0.3, "motor": "none"}))
    parts, geo = expand_scene(scene)
    bounds = {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bounds[part.item.name] = mesh.bounds
    lo, hi = bounds["Kula"]
    assert (float(lo[2]), float(hi[2])) == pytest.approx((3.35 - mirror_ball_height(0.5, "large"), 3.35), abs=1e-4)
    assert float(hi[0] - lo[0]) == pytest.approx(0.5, abs=1e-3)
    lo, hi = bounds["Kula mała"]
    assert float(lo[2]) == pytest.approx(3.0 - 0.2 - MIRROR_BALL["rod"] - MIRROR_BALL["motors"]["small"]["h"], abs=1e-4)
    assert float(hi[0] - lo[0]) == pytest.approx(0.2, abs=1e-3)
    lo, hi = bounds["Kula bez silnika"]
    assert float(lo[2]) == pytest.approx(3.0 - 0.3 - MIRROR_BALL["eye"], abs=1e-4)
    scene.items[0].params["motor"] = "big"
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_mirror_ball_chain():
    """Łańcuch kuli (u555, jak ``mirrorBallMeshes`` w CRM): kula niżej o długość łańcucha, silnik na wysokości zawieszenia, ogniwa
    od spodu silnika do pręta kuli; krótszy niż ogniwo — pręt; bez silnika — od punktu zawieszenia; poza 0–5 m — błąd."""
    from mavinci_cad.structures import MIRROR_BALL, mirror_ball_height, mirror_ball_parts

    scene = Scene(name="kula")
    scene.add(Item("mirror_ball", "Na łańcuchu", x=2.0, y=1.0, z=4.0, params={"diameter": 0.5, "motor": "large", "chain": 1.2}))
    scene.add(Item("mirror_ball", "Krótki", x=4.0, y=1.0, z=4.0, params={"diameter": 0.3, "motor": "small", "chain": 0.02}))
    scene.add(Item("mirror_ball", "Bez silnika", x=6.0, y=1.0, z=4.0, params={"diameter": 0.3, "motor": "none", "chain": 0.75}))
    parts, geo = expand_scene(scene)
    bounds = {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bounds[part.item.name] = mesh.bounds
    assert mirror_ball_height(0.5, "large", 1.2) == pytest.approx(mirror_ball_height(0.5, "large") + 1.2)
    for name, d, motor, chain in (("Na łańcuchu", 0.5, "large", 1.2), ("Krótki", 0.3, "small", 0.02), ("Bez silnika", 0.3, None, 0.75)):
        lo, hi = bounds[name]
        assert (float(lo[2]), float(hi[2])) == pytest.approx((4.0 - mirror_ball_height(d, motor, chain), 4.0), abs=1e-4)
    steel = [pos for color, pos, _nrm in mirror_ball_parts(0.5, "large", 1.2) if color == MIRROR_BALL["colors"]["chain"]]
    assert len(steel) == 1
    h = MIRROR_BALL["motors"]["large"]["h"]
    assert (float(steel[0][:, 2].min()), float(steel[0][:, 2].max())) == pytest.approx((-h - 1.2, -h), abs=1e-6)
    assert not [color for color, _pos, _nrm in mirror_ball_parts(0.3, "small", 0.02) if color == MIRROR_BALL["colors"]["chain"]]
    scene.items[0].params["chain"] = 6
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_dj_booth_one_leg():
    """Stanowisko „na jednej nodze” (u450, jak ``djBoothMeshes`` w CRM): blat z karty (wierzch na wysokości karty), w nim 2 × RP-8000
    MK2 i DJM-900NXS wierzchem 3 mm nad blatem, DDJ-XP2 na plexi z tyłu (od widowni), plexi półprzezroczyste; inne stanowisko —
    dawna bryła."""
    from mavinci_cad.structures import DJ_BOOTH

    one = CatalogEntry(key="dj", name="Stanowisko na jednej Nodze", brand="CUSTOM", model="ONE-LEG", size_m={"w": 1.3, "d": 0.6, "h": 1.0})
    other = CatalogEntry(key="o", name="STÓŁ DJ120 MKII", brand="STAND4ME", model="DJ120 MKII", size_m={"w": 1.22, "d": 0.32, "h": 0.93})
    scene = Scene(name="dj", catalog={"dj": one, "o": other})
    scene.add(Item("dj_booth", "DJ", x=3.0, y=1.0, z=0.0, catalog="dj"))
    scene.add(Item("dj_booth", "DJ 2", x=6.0, y=1.0, z=0.0, catalog="o"))
    parts, geo = expand_scene(scene)
    booth = next(p for p in parts if p.item.name == "DJ")
    mesh = geo.mesh(booth.geom_key)
    lo, hi = mesh.bounds
    assert (float(lo[1]), float(hi[1]), float(lo[2])) == pytest.approx((-0.65, 0.65, 0.0), abs=1e-6)
    assert float(hi[2]) > 1.0 + DJ_BOOTH["stand"]["back"]
    alpha = mesh.visual.face_colors[:, 3]
    assert set(alpha.tolist()) == {255, round(DJ_BOOTH["plexi_opacity"] * 255)}
    plain = geo.mesh(next(p for p in parts if p.item.name == "DJ 2").geom_key)
    assert float(plain.bounds[1][2]) == pytest.approx(0.93, abs=1e-6)


def test_dj_gravity_desk():
    """Stół Gravity FDJT 01 (u560, jak ``djDeskPartMeshes`` w CRM): blat 1190 × 560 mm na wysokości z ustawień, półki nad blatem,
    na blacie DDJ-FLX10 (domyślnie) albo DJM-900NXS i 2 × RP-8000 MK2 — części z kartą magazynu; laptop na półce (bez karty)."""
    from mavinci_cad import dj_desk
    from mavinci_cad.structures import DJ_BOOTH

    desk = CatalogEntry(key="g", name="Stół DJ Gravity FDJT 01", brand="Gravity", model="FDJT 01", size_m={"w": 1.19, "d": 0.56, "h": 1.09})
    flx = CatalogEntry(key="f", name="Pioneer DJ DDJ-FLX10", brand="Pioneer", size_m={"w": 0.716, "d": 0.4003, "h": 0.0734})
    mixer = CatalogEntry(key="m", name="Mixer DJM-900 nexus", size_m={"w": 0.331, "d": 0.409, "h": 0.108})
    scene = Scene(name="dj", catalog={"g": desk, "f": flx, "m": mixer})
    scene.add(Item("dj_booth", "DJ", x=2.0, y=1.0, z=0.0, catalog="g", params={"controller_catalog": "f"}))
    scene.add(Item("dj_booth", "DJ 2", x=5.0, y=1.0, z=0.0, catalog="g",
                   params={"gear": "turntables", "height": 0.9, "trays": 0.33, "laptop": False, "mixer_catalog": "m"}))
    parts, geo = expand_scene(scene)
    one = [p for p in parts if p.item.name == "DJ"]
    assert [p.catalog for p in one] == ["g", None, "f"]
    table = geo.mesh(one[0].geom_key)
    lo, hi = table.bounds
    G = dj_desk.GRAVITY_DESK
    assert (float(lo[0]), float(lo[1]), float(hi[1]), float(lo[2])) == pytest.approx((-G["d"] / 2, -G["w"] / 2, G["w"] / 2, 0.0), abs=1e-6)
    assert float(hi[2]) == pytest.approx(0.95 + 0.3 + G["trays"]["stop"]["h"], abs=1e-6)
    controller = geo.mesh(one[2].geom_key).copy()
    controller.apply_transform(one[2].matrix)
    clo, chi = controller.bounds
    assert float(clo[2]) == pytest.approx(0.95, abs=1e-6) and float(chi[2]) == pytest.approx(0.95 + dj_desk.FLX10["h"], abs=1e-6)
    assert float(chi[1] - clo[1]) == pytest.approx(dj_desk.FLX10["w"], abs=1e-6)
    assert float(chi[0] - clo[0]) == pytest.approx(dj_desk.FLX10["d"], abs=1e-6)
    two = [p for p in parts if p.item.name == "DJ 2"]
    assert [p.catalog for p in two] == ["g", "m", None, None]
    decks = [geo.mesh(p.geom_key).copy() for p in two[2:]]
    for deck, p in zip(decks, two[2:]):
        deck.apply_transform(p.matrix)
    T = DJ_BOOTH["rp8000"]
    width = DJ_BOOTH["djm900"]["w"] + 2 * (dj_desk.GEAR_GAP + T["w"])
    assert float(decks[0].bounds[1][1] - decks[1].bounds[0][1]) == pytest.approx(width, abs=1e-6)
    assert float(decks[0].bounds[0][2]) == pytest.approx(0.9, abs=1e-6)
    scene.items[1].params["gear"] = "x"
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_truss_horizon():
    """Horyzont przy kratownicy poziomej (u448, jak ``trussHorizon`` w CRM): biała tkanina od wierzchu kratownicy do podłogi, na całej
    długości, 5 cm za kratownicą (``back`` — przeciwnie do przodu elementu) albo przed nią; inna wartość — błąd."""
    from mavinci_cad.geometry import HORIZON

    scene = Scene(name="horyzont", catalog={"t": CatalogEntry(key="t", name="Kratownica Quadro 290", size_m={"w": 0.29, "d": 2.0, "h": 0.29})})
    scene.add(Item("truss", "Rampa", x=5.0, y=2.0, z=3.5, params={"segments": ["t", "t", "t"], "section": 0.29, "black": True,
                                                                  "horizon": "back", "horizon_folds": 0}))
    parts, geo = expand_scene(scene)
    horizon = next(p for p in parts if p.name == "Horyzont")
    mesh = geo.mesh(horizon.geom_key).copy()
    mesh.apply_transform(horizon.matrix)
    lo, hi = mesh.bounds
    assert (float(lo[2]), float(hi[2])) == pytest.approx((0.0, 3.5 + 0.145), abs=1e-6)
    assert (float(lo[1]), float(hi[1])) == pytest.approx((2.0 - 3.0, 2.0 + 3.0), abs=1e-6)
    assert (float(lo[0]), float(hi[0])) == pytest.approx((5.0 - 0.145 - HORIZON["gap"] - HORIZON["thickness"], 5.0 - 0.145 - HORIZON["gap"]), abs=1e-6)
    scene.items[0].params["horizon"] = "front"
    parts, geo = expand_scene(scene)
    mesh = geo.mesh(next(p for p in parts if p.name == "Horyzont").geom_key).copy()
    mesh.apply_transform(next(p for p in parts if p.name == "Horyzont").matrix)
    assert float(mesh.bounds[0][0]) == pytest.approx(5.0 + 0.145 + HORIZON["gap"], abs=1e-6)
    scene.items[0].params["horizon"] = "x"
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_truss_horizon_folds():
    """Horyzont w fałdach i w kolorze (u468, jak ``trussHorizon`` / ``horizonMeshes`` w CRM): domyślnie 2 fałdy na metr, pełne fale,
    wychylenie 7% szerokości fali (1–3,5 cm), najbliższy punkt 5 cm od kratownicy; siatka zamknięta; kolor z ``horizon_color``;
    fałdy poza 0–6 — błąd."""
    from mavinci_cad.geometry import HORIZON, horizon_folds, horizon_mesh, horizon_waves

    assert horizon_folds(None) == 2.0 and horizon_folds("") == 2.0 and horizon_folds(0) == 0.0 and horizon_folds(1.3) == 1.5
    assert horizon_folds(1.25) == 1.5  # połówki w górę jak Math.round w CRM
    for bad in (-0.5, 6.5, "x"):
        with pytest.raises(ValueError):
            horizon_folds(bad)
    assert horizon_waves(6.0, 2.0) == (12, pytest.approx(0.035))
    assert horizon_waves(6.0, 0.0) == (0, 0.0)
    assert horizon_waves(6.0, 6.0) == (36, pytest.approx(0.07 * 6 / 36))
    assert horizon_waves(5.0, 0.5) == (3, pytest.approx(0.035))  # 2,5 → 3 jak Math.round
    assert horizon_waves(0.25, 6.0) == (2, pytest.approx(0.01))

    for waves, amplitude in ((12, 0.035), (3, 0.035), (36, 0.07 * 6 / 36)):
        mesh = horizon_mesh(6.0, 3.645, waves, amplitude)
        assert mesh.is_watertight and mesh.is_winding_consistent
        assert float(mesh.volume) == pytest.approx(HORIZON["thickness"] * 6.0 * 3.645, rel=1e-6)
        lo, hi = mesh.bounds
        assert (float(lo[0]), float(hi[0])) == pytest.approx((-amplitude - 0.01, amplitude + 0.01), abs=1e-9)
        assert (float(lo[1]), float(hi[1]), float(lo[2]), float(hi[2])) == pytest.approx((-3.0, 3.0, 0.0, 3.645), abs=1e-9)

    scene = Scene(name="horyzont", catalog={"t": CatalogEntry(key="t", name="Kratownica Quadro 290", size_m={"w": 0.29, "d": 2.0, "h": 0.29})})
    scene.add(Item("truss", "Rampa", x=5.0, y=2.0, z=3.5, params={"segments": ["t", "t", "t"], "section": 0.29, "black": True,
                                                                  "horizon": "front", "horizon_color": "#203040"}))
    parts, geo = expand_scene(scene)
    horizon = next(p for p in parts if p.name == "Horyzont")
    mesh = geo.mesh(horizon.geom_key).copy()
    mesh.apply_transform(horizon.matrix)
    lo, hi = mesh.bounds
    assert (float(lo[0]), float(hi[0])) == pytest.approx((5.0 + 0.145 + HORIZON["gap"], 5.0 + 0.145 + HORIZON["gap"] + 0.09), abs=1e-6)
    assert (float(lo[2]), float(hi[2])) == pytest.approx((0.0, 3.645), abs=1e-6)
    assert len(mesh.faces) == 12 * 12 * 8 + 4
    assert tuple(round(c * 255) for c in horizon.color[:3]) == (0x20, 0x30, 0x40)
    scene.items[0].params["horizon_folds"] = 6
    parts, geo = expand_scene(scene)
    horizon = next(p for p in parts if p.name == "Horyzont")
    assert len(geo.mesh(horizon.geom_key).faces) == 36 * 12 * 8 + 4
    scene.items[0].params["horizon_color"] = "czerwony"
    parts, _ = expand_scene(scene)
    assert tuple(round(c * 255) for c in next(p for p in parts if p.name == "Horyzont").color[:3]) == (0xec, 0xeb, 0xe6)
    scene.items[0].params["horizon_folds"] = 7
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_stand_on_platform():
    """Statyw na podwyższeniu (u445, jak ``standSupport`` w CRM): ``stand_base`` — wierzch podestu pod elementem; statyw od niego
    (sztyca dobrana do wysokości nad podestem), nie od podłogi; poza zakresem — błąd."""
    scene = Scene(name="podest", catalog={
        "p1": CatalogEntry(key="p1", name="Portman P1 EVO", size_m={"w": 0.99, "d": 0.17, "h": 0.85}),
        "k10": CatalogEntry(key="k10", name="QSC K10.2", size_m={"w": 0.32, "d": 0.3, "h": 0.519}),
    })
    scene.add(Item("fixture", "A", catalog="p1", x=2, y=1, z=1.56, params={"type": "retro", "mount": "standing", "stand": True,
                                                                          "stand_base": 0.12}))
    scene.add(Item("speaker", "C", catalog="k10", x=6, y=1, z=1.62, params={"stack": "stand", "stand_base": 0.12}))
    parts, geo = expand_scene(scene)
    stands = [p for p in parts if p.name.startswith("Statyw Gravity")]
    assert [p.name for p in stands] == ["Statyw Gravity WB 431 B + TLS P 431", "Statyw Gravity WB 431 B + TLS P 431"]
    for part, top in zip(stands, (1.56, 1.62)):
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        assert (float(mesh.bounds[0][2]), float(mesh.bounds[1][2])) == pytest.approx((0.12, top), abs=1e-6)
    scene.items[0].params["stand_base"] = 2.0
    with pytest.raises(ValueError):
        expand_scene(scene)


def test_qsc_models():
    """Głośniki QSC (u441, jak `visualizationQsc.ts`): K10.2, K12.2 i KS212C z rysunków producenta — model z marki i modelu karty,
    wymiary jak w tabelach QSC (KS212C z kółkami), wysokość od środka, oś gniazda sztycy w (0, 0); w scenie K10.2 na statywie
    spodem na wysokości elementu, KS212C na podłodze ze sztycą od wierzchu (622 mm)."""
    from mavinci_cad import structures

    k10 = CatalogEntry(key="k10", name="Kolumna Aktywna QSC K10.2", brand="QSC", model="K10.2", size_m={"w": 0.32, "d": 0.3, "h": 0.519},
                       mapp={"proxy": "ULTRA-X40 (110 x 50)"})
    k12 = CatalogEntry(key="k12", name="Kolumna Aktywna QSC K12.2", brand="QSC", model="K12.2", size_m={"w": 0.356, "d": 0.35, "h": 0.602},
                       mapp={"proxy": "ULTRA-X40 (110 x 50)"})
    ks = CatalogEntry(key="ks", name="Subwoofer Aktywny Kardioidalny QSC KS212C", brand="QSC", model="KS212C",
                      size_m={"w": 0.394, "d": 0.851, "h": 0.622}, mapp={"proxy": "900-LFC"})
    assert [structures.library_model(e) for e in (k10, k12, ks)] == ["QSC-K10.2", "QSC-K12.2", "QSC-KS212C"]
    assert structures.library_model(k10, "prop") is None
    assert structures.library_model(CatalogEntry(key="x", name="Subwoofer QSC KS112", brand="QSC", model="KS112")) is None
    assert structures.qsc_model("RCF K10.2") is None and structures.qsc_model("QSC KW122") is None
    for model in ("QSC-K10.2", "QSC-K12.2", "QSC-KS212C"):
        mesh = structures.library_mesh(model)
        size = structures.LIBRARY[model]["size"]
        assert mesh.visual.kind == "face" and len(mesh.faces) < 5000
        assert mesh.extents == pytest.approx([size["d"], size["w"], size["h"]], abs=0.003)
        assert mesh.bounds[:, 2] == pytest.approx([-size["h"] / 2, size["h"] / 2], abs=0.002)
        for _, _, nrm in structures.qsc_parts(model):
            assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    k10_mesh = structures.library_mesh("QSC-K10.2")
    assert k10_mesh.bounds[:, 0] == pytest.approx([0.174 - 0.3014, 0.1741], abs=0.001)  # gniazdo 174 mm od frontu
    scene = Scene(name="qsc", catalog={"k10": k10, "ks": ks})
    scene.add(Item("speaker", "K10", x=1.0, z=1.4, catalog="k10", params={"count": 1, "stack": "stand"}))
    scene.add(Item("speaker", "KS", x=3.0, catalog="ks", params={"count": 1, "stack": "ground", "pole": 1.1}))
    parts, geo = expand_scene(scene)
    bounds = {}
    for part in parts:
        if part.name not in ("QSC K10.2", "QSC KS212C"):
            continue
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bounds[part.item.name] = mesh.bounds
    assert bounds["K10"][0][2] == pytest.approx(1.4, abs=1e-6) and bounds["K10"][1][2] == pytest.approx(1.4 + 0.5186, abs=1e-4)
    assert bounds["KS"][0][2] == pytest.approx(0.0, abs=1e-6) and bounds["KS"][1][2] == pytest.approx(0.6213, abs=1e-4)  # płyty na wierzchu
    assert structures.LIBRARY["QSC-KS212C"]["size"]["h"] == pytest.approx(0.622)


def test_qsc_ks_laid():
    """KS212C na boku (u443, jak `speakerLaid` w CRM): bryła położona na lewym boku (nóżki w dół), oś gniazda M20 prawego boku
    w (0, 0), wysokość 394,3 mm od środka; stos KS212C zawsze na boku (skok 386,2 mm — nóżki w gniazdach), jedna skrzynia —
    `lay: side`; sztyca od gniazda na boku górnej skrzyni, w MAPP 3D skrzynie w środkach na boku."""
    from mavinci_cad import structures
    from mavinci_cad.export_mapp import speaker_rows
    from mavinci_cad.geometry import speaker_laid, speaker_stack_top

    side = structures.QSC_KS_SIDE
    assert side["height"] == pytest.approx(0.3943) and side["pitch"] == pytest.approx(0.3862) and side["max"] == 2
    up = structures.library_mesh("QSC-KS212C")
    laid = structures.library_mesh("QSC-KS212C-side")
    assert len(laid.faces) == len(up.faces)
    assert laid.bounds[0][2] == pytest.approx(-side["height"] / 2, abs=1e-6)  # spód nóżek
    assert laid.bounds[1][2] == pytest.approx(side["height"] / 2 + 0.0018, abs=1e-4)  # płyta M20 na boku
    assert laid.bounds[:, 1] == pytest.approx([-0.3178, 0.3035], abs=1e-4)  # w poprzek — wysokość stojącej skrzyni
    assert laid.bounds[:, 0] == pytest.approx(up.bounds[:, 0] - 0.0025, abs=1e-6)
    for _, _, nrm in structures.qsc_parts("QSC-KS212C-side"):
        assert np.allclose(np.linalg.norm(nrm, axis=1), 1.0, atol=1e-6)
    ks = CatalogEntry(key="ks", name="Subwoofer Aktywny Kardioidalny QSC KS212C", brand="QSC", model="KS212C",
                      size_m={"w": 0.394, "d": 0.851, "h": 0.622}, mapp={"proxy": "900-LFC"})
    scene = Scene(name="ks", catalog={"ks": ks})
    one = scene.add(Item("speaker", "KS1", x=1.0, catalog="ks", params={"count": 1, "stack": "ground"}))
    lying = scene.add(Item("speaker", "KS2", x=3.0, catalog="ks", params={"count": 1, "stack": "ground", "lay": "side"}))
    pair = scene.add(Item("speaker", "KS3", x=5.0, catalog="ks", params={"count": 2, "stack": "ground", "pole": 1.0}))
    assert [speaker_laid(i, ks) for i in (one, lying, pair)] == [False, True, True]
    assert speaker_stack_top(one, ks) == pytest.approx(0.622)
    assert speaker_stack_top(pair, ks) == pytest.approx(side["pitch"] + side["height"])
    parts, geo = expand_scene(scene)
    bottoms = {}
    for part in parts:
        if part.name != "QSC KS212C":
            continue
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bottoms.setdefault(part.item.name, []).append(round(float(mesh.bounds[0][2]), 4))
    assert bottoms == {"KS1": [0.0], "KS2": [0.0], "KS3": [0.0, round(side["pitch"], 4)]}
    pole = next(p for p in parts if p.name.startswith("Sztyca Gravity") and p.item.name == "KS3")
    pm = geo.mesh(pole.geom_key).copy()
    pm.apply_transform(pole.matrix)
    assert pm.bounds[0][2] == pytest.approx(side["pitch"] + side["height"], abs=1e-3)
    rows = {r["nazwa"]: r for r in speaker_rows(scene)}
    assert rows["KS2"]["z"] == pytest.approx(side["height"] - side["pitch"] / 2, abs=1e-4)
    assert rows["KS3 2"]["z"] == pytest.approx(side["height"] + side["pitch"] / 2, abs=1e-4)
    assert "na boku" in rows["KS3 1"]["elementy"]


def test_library_sub_and_tv():
    """u417: RCF SUB 8004-AS (plik „LINE ART 3D” RCF) — głośnik dołem na podłodze (nóżki 15 mm w z = 0), podwieszony wierzchem
    pod punktem; Sony FW-85BZ40L (plik FBX Sony) — inny sprzęt dołem na wysokości elementu, grafika na szybie w ramce."""
    from mavinci_cad import structures

    sub = CatalogEntry(key="sub", name="SUBWOOFER PASSYWNY - RCF SUB8004as", brand="RCF", model="SUB 8004-AS",
                       size_m={"w": 0.558, "d": 0.7, "h": 0.7})
    tv = CatalogEntry(key="tv", name='Telewizor TV SONY BRAVIA 85"', brand="SONY", model="FW-85BZ40L",
                      size_m={"w": 2.036, "d": 0.258, "h": 1.239})
    assert structures.library_model(sub) == "SUB-8004-AS" and structures.library_model(sub, "prop") is None
    assert structures.library_model(tv) is None and structures.library_model(tv, "prop") == "FW-85BZ40L"
    assert structures.library_model(CatalogEntry(key="x", name="TV", brand="Sony", model="KD-65X85J"), "prop") is None
    scene = Scene(name="t", catalog={"sub": sub, "tv": tv})
    scene.add(Item("speaker", "SUB", x=1.0, catalog="sub", params={"count": 2, "stack": "ground"}))
    scene.add(Item("speaker", "SUB nad", x=3.0, z=5.0, catalog="sub", params={"count": 1, "stack": "flown"}))
    scene.add(Item("prop", "TV", x=5.0, z=0.8, rz=90, catalog="tv"))
    parts, geo = expand_scene(scene)
    bounds = {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        bounds.setdefault(part.item.name, []).append(mesh.bounds)
    lo, hi = bounds["SUB"][0], bounds["SUB"][1]
    assert lo[0][2] == pytest.approx(0.0, abs=1e-6) and lo[1][2] == pytest.approx(0.715, abs=1e-6)
    assert hi[0][2] == pytest.approx(0.7, abs=1e-6)  # druga skrzynia co 0,70 m (wysokość z karty)
    assert bounds["SUB nad"][0][1][2] == pytest.approx(5.0, abs=1e-6)
    (t0, t1) = bounds["TV"][0]
    assert t0[2] == pytest.approx(0.8, abs=1e-4) and t1[2] == pytest.approx(0.8 + 1.0886, abs=1e-4)  # wymiary modelu co 0,1 mm
    assert t1[1] - t0[1] == pytest.approx(0.0717, abs=1e-3) and t1[0] - t0[0] == pytest.approx(1.8986, abs=1e-3)
    front = _picture_front(scene, scene.items[2], geo, [p for p in parts if p.item.name == "TV"])
    assert front == pytest.approx((0.03373, -0.9413, 0.94129, 0.5443 - 0.52668, 0.5443 + 0.53632), abs=1e-4)  # od spodu elementu


def test_tv():
    """Telewizor (u460, jak ``tvMeshes`` w CRM): Toshiba 65" z karty (korpus 1462 × 843 × 74 mm) na stojaku North Bayou AVA1500-60-1P
    — środek ekranu 1,5 m, podstawa 848 × 577 mm; Sony FW-85BZ40L — gotowy model na stojaku Neomounts PLASMA-M1950E (środek ekranu
    przycięty do 1,66 m), grafika na szybie; telewizory spoza magazynu: 98" na ścianie (tył 3 cm od ściany) i 43" na nóżkach na
    stole; złe parametry — błąd."""
    from mavinci_cad import structures

    T, S = structures.TV, structures.TV_STANDS
    toshiba = CatalogEntry(key="t", name='Telewizor TV TOSHIBA 65"', brand="TOSHIBA", model='65"',
                           size_m={"w": 1.462, "d": 0.074, "h": 0.843})
    sony = CatalogEntry(key="s", name='Telewizor TV SONY BRAVIA 85"', brand="SONY", model="FW-85BZ40L",
                        size_m={"w": 2.036, "d": 0.258, "h": 1.239})
    scene = Scene(name="tv", catalog={"t": toshiba, "s": sony})
    scene.add(Item("tv", "Toshiba", x=1.0, catalog="t", params={"diagonal": 65, "mount": "stand", "stand": "ava1500", "height": 1.5}))
    scene.add(Item("tv", "Sony", x=4.0, rz=90.0, catalog="s", params={"diagonal": 85, "mount": "stand", "stand": "m1950e", "height": 2.0}))
    scene.add(Item("tv", "Ściana", x=8.0, params={"diagonal": 98, "mount": "wall", "height": 1.8}))
    scene.add(Item("tv", "Stół", x=10.0, z=0.76, params={"diagonal": 43, "mount": "feet"}))
    parts, geo = expand_scene(scene)
    boxes, names = {}, {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        boxes.setdefault(part.item.name, []).append(mesh.bounds)
        names.setdefault(part.item.name, []).append(part.name)
    assert names["Toshiba"] == ['TOSHIBA 65"', "Stojak North Bayou AVA1500-60-1P"]
    assert names["Stół"] == ["Stół", "Nóżki telewizora"] and names["Ściana"][1] == "Uchwyt ścienny telewizora"
    a = S["ava1500"]
    front = a["pole"]["upper"][1] / 2 + a["plate"]["t"] + a["rails"]["t"]
    (b0, b1), (m0, m1) = boxes["Toshiba"]
    assert b0 == pytest.approx((1.0 + front, -0.731, 1.5 - 0.4215), abs=1e-6)
    assert b1 == pytest.approx((1.0 + front + 0.074, 0.731, 1.5 + 0.4215), abs=1e-6)
    assert (m1[1] - m0[1], m1[0] - m0[0]) == pytest.approx((0.848, 0.577), abs=1e-6)  # podstawa z karty North Bayou
    assert m0[2] == pytest.approx(0.0, abs=1e-9) and m1[2] == pytest.approx(1.5 + a["rails"]["h"] / 2, abs=1e-6)
    # Sony: model z pliku (obrócony o 90°), środek ekranu 2 m — od u467 dowolna wysokość na stojaku (ponad zakresem z karty).
    (b0, b1), (m0, m1) = boxes["Sony"]
    assert (b0[2] + b1[2]) / 2 == pytest.approx(2.0, abs=1e-3)
    assert b1[0] - b0[0] == pytest.approx(1.8986, abs=1e-3) and b1[1] - b0[1] == pytest.approx(0.0717, abs=1e-3)
    assert (m1[0] - m0[0], m1[1] - m0[1]) == pytest.approx((1.22, 0.71), abs=1e-6)
    sony_parts = [p for p in parts if p.item.name == "Sony"]
    n = S["m1950e"]
    x = n["pole"]["upper"][1] / 2 + n["plate"]["t"] + n["rails"]["t"] + 0.0717 / 2
    assert _picture_front(scene, scene.items[1], geo, sony_parts) == pytest.approx(
        (x + 0.03373, -0.9413, 0.94129, 2.0 - 0.52668, 2.0 + 0.53632), abs=1e-4)
    # Ściana: 98", tył 3 cm od ściany (punkt elementu), środek ekranu 1,8 m; ramka 12 mm, dół 22 mm.
    w98, h98 = structures.tv_screen_size(98)
    (b0, b1), (m0, m1) = boxes["Ściana"]
    assert b0 == pytest.approx((8.0 + T["wall"], -(w98 / 2 + 0.012), 1.8 - (h98 + 0.034) / 2), abs=1e-6)
    assert b1[0] == pytest.approx(8.0 + T["wall"] + T["depth"], abs=1e-6) and m0[0] == pytest.approx(8.0, abs=1e-9)
    front = _picture_front(scene, scene.items[2], geo, [])
    assert front[1:3] == pytest.approx((-w98 / 2, w98 / 2), abs=1e-9) and front[0] == pytest.approx(T["wall"] + T["depth"] - 0.002)
    # Stół: nóżki od blatu (0,76 m), spód telewizora 7 cm wyżej.
    (b0, b1), (m0, m1) = boxes["Stół"]
    assert m0[2] == pytest.approx(0.76, abs=1e-9) and b0[2] == pytest.approx(0.76 + T["feet"]["h"], abs=1e-9)
    for bad in ({"diagonal": 9}, {"mount": "ceiling"}, {"stand": "x"}, {"height": 6}):
        scene.items[3].params = {"diagonal": 43, "mount": "feet", **bad}
        with pytest.raises(ValueError):
            expand_scene(scene)


def test_tv_tilt_truss():
    """Telewizor na kratownicy i pochył (u578, jak ``tvSpec`` / ``tvMeshes`` w CRM): Toshiba 65" na uchwycie z półzłączami na dolnej
    rurze (punkt elementu — spód rury), domyślnie wierzch telewizora 5 cm pod rurą, pochylony 10° w dół wokół osi za szynami VESA —
    nic nie wchodzi za ramiona uchwytu; Sony na stojaku pochylony 8° w górę (gotowy model i grafika macierzą); złe wartości — błąd."""
    from mavinci_cad import structures

    T = structures.TV
    R = structures.TRUSS["chord"]
    toshiba = CatalogEntry(key="t", name='Telewizor TV TOSHIBA 65"', brand="TOSHIBA", model='65"',
                           size_m={"w": 1.462, "d": 0.074, "h": 0.843})
    sony = CatalogEntry(key="s", name='Telewizor TV SONY BRAVIA 85"', brand="SONY", model="FW-85BZ40L",
                        size_m={"w": 2.036, "d": 0.258, "h": 1.239})
    assert structures.tv_truss_drop(0.843) == 0.5  # 2,5 + 42,15 + 5 cm → 50 cm
    scene = Scene(name="tv", catalog={"t": toshiba, "s": sony})
    scene.add(Item("tv", "Rura", x=1.0, z=2.855, catalog="t", params={"mount": "truss"}))
    scene.add(Item("tv", "Pochył", x=4.0, z=2.855, catalog="t", params={"mount": "truss", "tilt": 10, "drop": 0.6}))
    scene.add(Item("tv", "Sony", x=8.0, catalog="s", params={"mount": "stand", "stand": "m1950e", "height": 1.6, "tilt": -8}))
    parts, geo = expand_scene(scene)
    boxes, names = {}, {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        boxes.setdefault(part.item.name, []).append(mesh)
        names.setdefault(part.item.name, []).append(part.name)
    assert names["Rura"] == ['TOSHIBA 65"', "Uchwyt telewizora na kratownicę"]
    face = R + T["truss"]["coupler"]["front"] + T["truss"]["arm"]["t"]
    rt = T["truss"]["rails"]["t"]
    body, mount = (m.bounds for m in boxes["Rura"])
    assert body[0] == pytest.approx((1.0 + face + rt, -0.731, 2.855 + R - 0.5 - 0.4215), abs=1e-6)
    assert body[1] == pytest.approx((1.0 + face + rt + 0.074, 0.731, 2.855 + R - 0.5 + 0.4215), abs=1e-6)
    assert 0.05 <= 2.855 - body[1][2] < 0.055  # wierzch ok. 5 cm pod spodem rury (środek co 1 cm)
    ring = R + T["truss"]["coupler"]["ring"]
    assert mount[0][0] == pytest.approx(1.0 - ring, abs=1e-6) and mount[1][2] == pytest.approx(2.855 + R + ring, abs=1e-6)
    # Pochył 10° w dół: obudowa i szyny obrócone wokół osi za szynami, odsuniętej od ramion tak, by nic nie weszło za nie.
    spec = structures.tv_spec(65, toshiba.size_m, None, "truss", "ava1500", 1.5, 10.0, 0.6)
    a = math.radians(10)
    shift = max(0.25 * math.sin(a), 0.4215 * math.sin(a) - rt * math.cos(a))
    assert spec["px"] == pytest.approx(face + shift) and spec["pz"] == pytest.approx(R - 0.6)
    tilted, holder = boxes["Pochył"]
    assert tilted.vertices[:, 0].min() >= 4.0 + face - 1e-9
    rails = holder.vertices[holder.vertices[:, 0] > 4.0 + face + 1e-6]
    assert rails[:, 0].min() >= 4.0 + face - 1e-9 and (holder.vertices[:, 0] >= 4.0 - ring - 1e-9).all()
    corners = [structures.tv_tilt_matrix(spec) @ (x, 0.0, z, 1.0) for x in (spec["x"] - 0.037, spec["x"] + 0.037)
               for z in (spec["center"] - 0.4215, spec["center"] + 0.4215)]
    assert tilted.bounds[1][0] == pytest.approx(4.0 + max(c[0] for c in corners), abs=1e-6)
    assert tilted.bounds[0][2] == pytest.approx(2.855 + min(c[2] for c in corners), abs=1e-6)
    # Szyba pochylona: normalna przodu w dół o 10°.
    glass = [f for f, c in zip(tilted.face_normals, tilted.visual.face_colors) if tuple(c[:3]) == (10, 11, 13)]
    assert tuple(max(glass, key=lambda n: n[0])) == pytest.approx((math.cos(a), 0.0, -math.sin(a)), abs=1e-6)
    # Sony: gotowy model pochylony 8° w górę na stojaku Neomounts (szyny i model razem, środek obudowy wokół osi pochyłu).
    sony_spec = _tv_spec(scene.items[2], sony)
    assert sony_spec["tilt"] == -8.0 and sony_spec["px"] > sony_spec["x"] - sony_spec["d"] / 2 - 0.02
    model = boxes["Sony"][0]
    cx, _, cz, _ = structures.tv_tilt_matrix(sony_spec) @ (sony_spec["x"], 0.0, sony_spec["center"], 1.0)
    assert (model.bounds[0][0] + model.bounds[1][0]) / 2 == pytest.approx(8.0 + cx, abs=0.02)
    assert (model.bounds[0][2] + model.bounds[1][2]) / 2 == pytest.approx(cz, abs=0.02)
    for bad in ({"tilt": 25}, {"tilt": -11}, {"drop": 3.5}, {"drop": -0.1}):
        scene.items[1].params = {"mount": "truss", **bad}
        with pytest.raises(ValueError):
            expand_scene(scene)


def test_tv_stand_height():
    """Stojak telewizora (u467): dowolna wysokość od najniżej opuszczonej belki uchwytu do 5 m (jak ``tvStandRange`` w CRM);
    półka 5 cm pod telewizorem, przy nisko opuszczonym niżej, bez miejsca — bez półki."""
    from mavinci_cad import structures

    S = structures.TV_STANDS
    assert structures.tv_stand_range(S["ava1500"]) == (1.065, 5.0)
    assert structures.tv_stand_range(S["m1950e"]) == (1.18, 5.0)
    spec = structures.tv_spec(55, None, None, "stand", "ava1500", 0.5)
    assert spec["center"] == pytest.approx(1.065)
    assert structures.tv_spec(98, None, None, "stand", "m1950e", 2.4)["center"] == pytest.approx(2.4)
    a = S["ava1500"]
    assert structures.tv_stand_shelf(a, 1.5, 0.84) == a["shelf"]["z"]
    assert structures.tv_stand_shelf(a, 1.1, 0.84) == pytest.approx(1.1 - 0.42 - 0.05)
    assert structures.tv_stand_shelf(a, 1.065, 1.5) is None
    # Kolumny do belki uchwytu na 2,4 m; półka na karcie (telewizor wysoko).
    high = structures.tv_spec(98, None, None, "stand", "m1950e", 2.4)
    mesh = structures.tv_mount_mesh(high)
    n = S["m1950e"]
    assert mesh.bounds[1][2] == pytest.approx(2.4 + max(n["plate"]["h"], min(n["rails"]["h"], high["h"] - 0.04)) / 2, abs=1e-6)
    low = structures.tv_spec(65, None, None, "stand", "ava1500", 1.065)
    shelf = structures.tv_stand_shelf(a, low["center"], low["h"])
    assert shelf is not None and shelf < a["shelf"]["z"]


def test_picture_span(tmp_path):
    """Wspólny obraz na kilka ekranów (u461, ``screenSpans`` w CRM): obraz przycięty do proporcji całości (``image_canvas``),
    na każdym froncie jego część (``image_part`` — od lewej, od dołu); zła część — błąd."""
    from PIL import Image

    from mavinci_cad.geometry import picture_mesh

    png = tmp_path / "pas.png"
    image = Image.new("RGB", (80, 20), (200, 0, 0))  # lewa połowa czerwona, prawa niebieska; obraz 4 : 1
    image.paste((0, 0, 200), (40, 0, 80, 20))
    image.save(png)

    def colors(mesh):
        return {tuple(int(v) for v in c[:3]) for c in mesh.visual.face_colors}

    # Dwa ekrany 1 × 1 m obok siebie: całość 2 × 1 m — obraz przycięty do 2 : 1 (środek: czerwony | niebieski).
    left = picture_mesh(str(png), 0.0, -0.5, 0.5, 0.0, 1.0, 1.0, (0.0, 0.0, 0.5, 1.0), (2.0, 1.0))
    right = picture_mesh(str(png), 0.0, -0.5, 0.5, 0.0, 1.0, 1.0, (0.5, 0.0, 1.0, 1.0), (2.0, 1.0))
    assert colors(left) == {(200, 0, 0)} and colors(right) == {(0, 0, 200)}
    whole = picture_mesh(str(png), 0.0, -0.5, 0.5, 0.0, 1.0)  # jeden ekran 1 : 1 — środek obrazu, oba kolory
    assert colors(whole) == {(200, 0, 0), (0, 0, 200)}
    card = CatalogEntry(key="e", name="Ekran", size_m={"w": 1.0, "d": 0.1, "h": 1.0})
    scene = Scene(name="ekrany", catalog={"e": card})
    scene.add(Item("prop", "Lewy", x=0.0, y=0.5, catalog="e",
                   params={"image": str(png), "image_part": [0, 0, 0.5, 1], "image_canvas": [2, 1]}))
    scene.add(Item("prop", "Prawy", x=0.0, y=-0.5, catalog="e",
                   params={"image": str(png), "image_part": [0.5, 0, 1, 1], "image_canvas": [2, 1]}))
    parts, geo = expand_scene(scene)
    pictures = {p.item.name: geo.mesh(p.geom_key) for p in parts if p.name.startswith("Grafika")}
    assert colors(pictures["Lewy"]) == {(200, 0, 0)} and colors(pictures["Prawy"]) == {(0, 0, 200)}
    for bad in ({"image_part": [0.5, 0, 0.5, 1], "image_canvas": [2, 1]}, {"image_part": [0, 0, 1, 1]},
                {"image_part": [0, 0, 1, 1], "image_canvas": [0, 1]}):
        scene.items[1].params = {"image": str(png), **bad}
        with pytest.raises(ValueError):
            expand_scene(scene)


def test_truss_line_segments():
    """Kratownica pozioma z odcinków różnej długości (u535, jak `trussLine` w CRM): odcinki w kolejności listy od końca −Y
    elementu, bez szczelin, środek kratownicy w punkcie elementu; odcinek 0,5 m (bez karty — wpis `quadro290-500` z CRM); trawersy
    Corner Boksa także 0,5 m."""
    from mavinci_cad import structures

    assert structures.TRUSS_SEGMENTS == (2.0, 1.5, 1.0, 0.75, 0.5)
    seg2 = CatalogEntry(key="s2", name="TRAWERS 2m System Quadro 290 Black", size_m={"w": 0.29, "d": 2.0, "h": 0.29})
    half = CatalogEntry(key="quadro290-500", name="Kratownica Quadro 290", size_m={"w": 0.29, "d": 0.5, "h": 0.29})
    scene = Scene(name="t", catalog={"s2": seg2, "quadro290-500": half})
    scene.add(Item("truss", "Kratownica", x=1.0, y=2.0, z=3.5, catalog="s2", params={
        "segments": ["s2", "s2", "quadro290-500"], "section": 0.29, "black": True}))
    parts, geo = expand_scene(scene)
    assert [p.catalog for p in parts] == ["s2", "s2", "quadro290-500"]
    assert [p.name for p in parts][-1] == "Kratownica Quadro 290 0.5 m"
    boxes = []
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        boxes.append(mesh.bounds)
    boxes = np.array(boxes)
    assert [(b[0, 1], b[1, 1]) for b in boxes] == [pytest.approx((-0.25, 1.75), abs=2e-3), pytest.approx((1.75, 3.75), abs=2e-3),
                                                   pytest.approx((3.75, 4.25), abs=2e-3)]
    assert np.allclose(boxes[:, 0, 2], boxes[0, 0, 2]) and np.allclose(boxes[:, 1, 2], boxes[0, 1, 2])
    assert (boxes[0, 0, 2] + boxes[0, 1, 2]) / 2 == pytest.approx(3.5, abs=1e-6)
    tower = Scene(name="w", catalog={"s2": seg2})
    tower.add(Item("truss", "Wieża", catalog="s2", params={"upright": True, "segments": ["s2"], "section": 0.29, "black": True,
                                                         "base": "corner", "foot": 0.5}))
    parts, _ = expand_scene(tower)
    assert sum(1 for p in parts if p.name.endswith("0.5 m")) == 2


def test_truss_tower():
    """Wieża z kratownicy (u430): odcinki z magazynu pionowo od dołu na podstawie, płyta 31 × 31 cm na górze — jak w CRM
    (podstawa aluminiowa 5 mm + 2 m + 1 m + płyta 8 mm = 3,013 m); obrót elementu nie przesuwa wieży; karty w częściach."""
    from mavinci_cad import structures

    flat = np.concatenate([p for _, p, _ in structures.truss_parts(1.0, 0.29)])
    up = np.concatenate([p for _, p, _ in structures.truss_parts(1.0, 0.29, upright=True)])
    assert len(up) == len(flat) and up.min(0) == pytest.approx(flat.min(0)[[0, 2, 1]], abs=1e-6)  # ten sam odcinek, oś Y → Z
    assert up.max(0) == pytest.approx(flat.max(0)[[0, 2, 1]], abs=1e-6) and up[:, 2].max() == pytest.approx(0.5)
    assert structures.tower_height([2.0, 1.0], "alu60", True) == pytest.approx(3.013)
    assert structures.tower_height([0.75], None, False) == pytest.approx(0.75)
    seg2 = CatalogEntry(key="s2", name="TRAWERS 2m System Quadro 290 Black", size_m={"w": 0.29, "d": 2.0, "h": 0.29})
    seg1 = CatalogEntry(key="s1", name="TRAWERS 1m System Quadro 290 Black", size_m={"w": 0.29, "d": 1.0, "h": 0.29})
    alu = CatalogEntry(key="b", name="Podstawa Aluminiowa System Quadro 60cm x 60cm Silver", size_m={"w": 0.6, "d": 0.6, "h": 0.005})
    scene = Scene(name="t", catalog={"s2": seg2, "s1": seg1, "b": alu})
    scene.add(Item("truss", "Wieża", x=1.0, y=2.0, z=0.4, rz=30.0, catalog="s2", params={
        "upright": True, "segments": ["s2", "s1"], "section": 0.29, "black": True, "base": "alu60", "base_catalog": "b", "top_plate": True}))
    parts, geo = expand_scene(scene)
    assert [p.catalog for p in parts] == ["b", "s2", "s1", None]
    assert [p.mvr_class for p in parts] == ["SceneObject", "Truss", "Truss", "SceneObject"]
    boxes = []
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        boxes.append(mesh.bounds)
    boxes = np.array(boxes)
    assert boxes[0, 0, 2] == pytest.approx(0.4) and boxes[0, 1, 2] == pytest.approx(0.405)
    assert boxes[1, 0, 2] == pytest.approx(0.405) and boxes[1, 1, 2] == pytest.approx(2.405)
    assert boxes[2, 0, 2] == pytest.approx(2.405) and boxes[2, 1, 2] == pytest.approx(3.405)
    assert boxes[3, 0, 2] == pytest.approx(3.405) and boxes[3, 1, 2] == pytest.approx(3.413)
    centers = (boxes[:, 0, :2] + boxes[:, 1, :2]) / 2
    assert np.allclose(centers, [1.0, 2.0], atol=1e-6)
    side = 0.6 * (math.cos(math.radians(30)) + math.sin(math.radians(30)))  # obrócony kwadrat 60 × 60 cm w rzucie
    assert boxes[0, 1, 0] - boxes[0, 0, 0] == pytest.approx(side)


def test_truss_tower_corner_base():
    """Wieża na Corner Boksie (u528, jak ``trussTowerMeshes`` w CRM): sześcian 29 cm na podłodze (``item.z``), trawersy 1 m w przód
    i w tył wzdłuż osi X elementu (rury na podłodze), odcinki od wierzchu boksu; karty boksu i trawersów w częściach; zły trawers
    albo podstawa — błąd."""
    from mavinci_cad import structures

    assert structures.tower_height([2.0, 1.0], "corner", False) == pytest.approx(3.29)
    seg2 = CatalogEntry(key="s2", name="TRAWERS 2m System Quadro 290 Black", size_m={"w": 0.29, "d": 2.0, "h": 0.29})
    seg1 = CatalogEntry(key="s1", name="TRAWERS 1m System Quadro 290 Black", size_m={"w": 0.29, "d": 1.0, "h": 0.29})
    box = CatalogEntry(key="c", name="Corner Box", brand="STAGEWORX", model="ST34B-Box", size_m={"w": 0.29, "d": 0.29, "h": 0.29})
    scene = Scene(name="t", catalog={"s2": seg2, "s1": seg1, "c": box})
    scene.add(Item("truss", "Wieża", x=1.0, y=2.0, z=0.4, catalog="s2", params={
        "upright": True, "segments": ["s2"], "section": 0.29, "black": True, "base": "corner", "base_catalog": "c",
        "foot": 1.0, "foot_catalog": "s1", "top_plate": False}))
    parts, geo = expand_scene(scene)
    assert [(p.catalog, p.mvr_class) for p in parts] == [("c", "Truss"), ("s1", "Truss"), ("s1", "Truss"), ("s2", "Truss")]
    boxes = []
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        mesh.apply_transform(part.matrix)
        boxes.append(mesh.bounds)
    boxes = np.array(boxes)
    # Boks: środek 14,5 cm nad podłogą; sworznie tylko w ścianach z trawersami i odcinkiem — pod podłogę wystają jedynie gniazda
    # złączy (4 mm za rurami), w poprzek sworznie trawersów (16,1 cm od środka).
    assert boxes[0].mean(0) == pytest.approx([1.0, 2.0, 0.545], abs=1e-6)
    assert boxes[0, 0, 2] == pytest.approx(0.4 - 0.004, abs=1e-6) and boxes[0, 1, 1] == pytest.approx(2.161, abs=1e-6)
    full = np.concatenate([p for _, p, _ in structures.truss_corner_parts("box")])
    based = np.concatenate([p for _, p, _ in structures.tower_box_parts()])
    assert full[:, 2].min() == pytest.approx(-0.161) and based[:, 2].min() == pytest.approx(-0.149)
    # Trawersy: od ścian boksu (±14,5 cm) na 1 m w ±X, w poprzek ±16,1 cm (sworznie), w pionie gniazda złączy 4 mm za rurami.
    assert boxes[1, 0, 0] == pytest.approx(1.145, abs=1e-6) and boxes[1, 1, 0] == pytest.approx(2.145, abs=1e-6)
    assert boxes[2, 0, 0] == pytest.approx(-0.145, abs=1e-6) and boxes[2, 1, 0] == pytest.approx(0.855, abs=1e-6)
    for k in (1, 2):
        assert boxes[k, 0, 1] == pytest.approx(2.0 - 0.161, abs=1e-6) and boxes[k, 1, 1] == pytest.approx(2.0 + 0.161, abs=1e-6)
        assert boxes[k, 0, 2] == pytest.approx(0.4 - 0.004, abs=1e-6) and boxes[k, 1, 2] == pytest.approx(0.69 + 0.004, abs=1e-6)
    # Odcinek 2 m od wierzchu boksu.
    assert boxes[3, 0, 2] == pytest.approx(0.69) and boxes[3, 1, 2] == pytest.approx(2.69)
    for bad in ({"foot": 1.2}, {"base": "x"}):
        scene.items[0].params = {**scene.items[0].params, **bad}
        with pytest.raises(ValueError):
            expand_scene(scene)
        scene.items[0].params = {**scene.items[0].params, "foot": 1.0, "base": "corner"}


def test_truss_corners():
    """Narożniki kratownicy (u526, jak ``trussCornerMeshes`` w CRM): Corner Box — sześcian 29 cm ze środkiem węzła w ``item.z``
    (gniazda złączy wystają 4 mm, sworznie 16 mm — jak w odcinkach); L 90° — ramiona do 35,5 cm od węzła, ułożenie pionowe (ramię
    w dół) w części ``Truss`` z kartą; zła nazwa narożnika — błąd."""
    from mavinci_cad import structures

    box = np.concatenate([p for _, p, _ in structures.truss_corner_parts("box")])
    assert np.abs(box).max() == pytest.approx(0.161) and np.abs(box[:, 0]).max() == pytest.approx(0.161)
    flat = np.concatenate([p for _, p, _ in structures.truss_corner_parts("l", "flat")])
    down = np.concatenate([p for _, p, _ in structures.truss_corner_parts("l", "down")])
    assert len(flat) == len(down) and flat.max(0)[:2] == pytest.approx([0.355, 0.355])
    assert down[:, 2].min() == pytest.approx(-0.355) and down[:, 0].max() == pytest.approx(0.355)
    # Obrót wokół X: (x, y, z) → (x, z, −y) — ten sam obrys (ścianki walców z innym początkiem obwodu — do 2 mm).
    assert down.min(0) == pytest.approx([flat.min(0)[0], flat.min(0)[2], -flat.max(0)[1]], abs=0.002)
    assert down.max(0) == pytest.approx([flat.max(0)[0], flat.max(0)[2], -flat.min(0)[1]], abs=0.002)
    with pytest.raises(ValueError):
        structures.truss_corner_parts("t")
    ell = CatalogEntry(key="l", name="L CORNER (500x500MM) - BLACK", brand="ALUSTAGE", model="AL34C21", size_m={"w": 0.5, "d": 0.5, "h": 0.29})
    scene = Scene(name="t", catalog={"l": ell})
    scene.add(Item("truss", "Narożnik", x=1.0, y=2.0, z=4.36, rz=90.0, catalog="l", params={
        "corner": "l", "plane": "down", "section": 0.29, "black": True}))
    scene.add(Item("truss", "Box", x=-1.0, z=4.15, params={"corner": "box", "plane": "down", "section": 0.29, "black": True}))
    parts, geo = expand_scene(scene)
    assert [(p.name, p.catalog, p.mvr_class) for p in parts] == [
        ("ALUSTAGE AL34C21", "l", "Truss"), ("Narożnik Corner Box 29 × 29 cm", None, "Truss")]
    mesh = geo.mesh(parts[0].geom_key).copy()
    mesh.apply_transform(parts[0].matrix)
    assert mesh.bounds[0][2] == pytest.approx(4.36 - 0.355) and mesh.bounds[1][2] == pytest.approx(4.36 + 0.161)
    assert mesh.bounds[0][1] == pytest.approx(2.0 - 0.161) and mesh.bounds[1][1] == pytest.approx(2.0 + 0.355)  # ramię A wzdłuż +Y
    assert mesh.bounds[0][0] == pytest.approx(1.0 - 0.149) and mesh.bounds[1][0] == pytest.approx(1.0 + 0.149)
    box_mesh = geo.mesh(parts[1].geom_key).copy()
    box_mesh.apply_transform(parts[1].matrix)
    assert box_mesh.bounds[0][2] == pytest.approx(4.15 - 0.161) and box_mesh.bounds[1][2] == pytest.approx(4.15 + 0.161)
    bad = Scene(name="t", catalog={})
    bad.add(Item("truss", "Zły", params={"corner": "x", "section": 0.29}))
    with pytest.raises(ValueError):
        expand_scene(bad)


def test_structures_in_scene():
    """Kratownica, winda i urządzenia w scenie (expand_scene): segmenty z kolorami części, winda z widłami na wysokości,
    urządzenie wiszące pod punktem montażu, stojące na nim."""
    seg = CatalogEntry(key="t", name="TRAWERS 2m System Quadro 290 Black", brand="ALUSTAGE", model="AL34200",
                       size_m={"w": 0.29, "d": 2.0, "h": 0.29})
    lift = CatalogEntry(key="l", name="Winda", brand="Work Pro", model="LW 265 D", size_m={"w": 0.4, "d": 0.4, "h": 1.8})
    k10 = CatalogEntry(key="k", name="A.LEDA Bee Eyes K10", brand="A.LEDA", model="K10", size_m={"w": 0.22, "d": 0.30, "h": 0.38},
                       capture={"gdtf_manufacturer": "Clay Paky", "gdtf_name": "A.leda B-EYE K10"})
    scene = Scene(name="t", catalog={"t": seg, "l": lift, "k": k10})
    scene.add(Item("truss", "Trawers", z=3.5, catalog="t", params={"segments": ["t", "t"], "section": 0.29, "black": True}))
    scene.add(Item("lift", "Winda", x=-2.0, catalog="l", params={"height": 3.35}))
    scene.add(Item("fixture", "Wisząca", x=0.5, z=3.35, catalog="k", params={"type": "moving_head", "mount": "hanging"}))
    scene.add(Item("fixture", "Stojąca", x=2.0, z=0.4, catalog="k", params={"type": "moving_head", "mount": "standing"}))
    parts, geo = expand_scene(scene)
    bounds = {}
    for part in parts:
        mesh = geo.mesh(part.geom_key).copy()
        assert mesh.visual.kind == "face", part.name
        mesh.apply_transform(part.matrix)
        bounds.setdefault(part.item.name, []).append(mesh.bounds)
    truss = np.array(bounds["Trawers"])
    assert len(truss) == 2 and truss[:, 0, 1].min() == pytest.approx(-2.0) and truss[:, 1, 1].max() == pytest.approx(2.0)
    assert truss[:, 0, 2].min() == pytest.approx(3.5 - 0.149) and truss[:, 1, 2].max() == pytest.approx(3.5 + 0.149)
    assert bounds["Winda"][0][1][2] == pytest.approx(3.35 + 0.14) and bounds["Winda"][0][0][2] == pytest.approx(0.0)
    # A.leda B-EYE K10 (u470): bryła z rysunku Claypaky, głowica 45° — wysokość z rysunku, nie z karty (0,38 m).
    from mavinci_cad.structures import bee_eye_height
    assert bounds["Wisząca"][0][1][2] == pytest.approx(3.35)
    assert bounds["Wisząca"][0][0][2] == pytest.approx(3.35 - bee_eye_height(45), abs=0.005)
    assert bounds["Stojąca"][0][0][2] == pytest.approx(0.4)
    assert 0.4 + bee_eye_height(45) - 0.005 < bounds["Stojąca"][0][1][2] <= 0.4 + bee_eye_height(45) + 1e-9


def test_mub_hung():
    """u537 (jak `hardwareRig` w CRM): uchwyt U podwieszony — płyta na górze w punkcie elementu, skrzynie pod nią (układ z podłoża
    odbity w pionie), śruby w punktach górnej skrzyni; szczelina z przodu przy pochyleniu w dół, z tyłu (obrócony) — w górę;
    do 5 LINA (z kratownicy 2), jedna od +10° do −20°, kilka — +10°, 0°, −5°, −10°, −20°."""
    lina = CatalogEntry(key="lina", name="LINA", brand="Meyer Sound", model="LINA", size_m={"w": 0.515, "d": 0.389, "h": 0.213},
                        mapp={"model": "LINA", "array_frame": "MG-MINA forward"})

    def rig(params, tilt=0.0):
        return meyer.rig(Item("speaker", "x", catalog="lina", tilt=tilt, params=params), lina)

    flat = rig({"count": 1, "stack": "flown", "hardware": "mub"})
    assert flat.hardware and flat.hardware.kind == "mub" and not flat.hardware.adapter and not flat.hardware.reversed
    assert (flat.cabinets[0].x, flat.cabinets[0].z) == pytest.approx((-0.0142, -(0.0185 + 0.1065)))
    assert flat.hardware.pivot == pytest.approx((-0.0635, -0.0635)) and not flat.warnings
    assert [k for k, _ in flat.hardware.parts] == ["ubracket-hung", "ubolt", "ubolt"]
    # Odbicie układu z podłoża: podwieszony w dół o 15° = na podłożu w górę o 15° z z → −z.
    down = rig({"count": 1, "stack": "flown", "hardware": "mub"}, 15.0)
    ground = rig({"count": 1, "stack": "ground", "hardware": "mub", "pole_mount": False}, -15.0)
    assert not down.hardware.reversed and not down.warnings
    assert (down.cabinets[0].x, down.cabinets[0].z) == pytest.approx((ground.cabinets[0].x, -ground.cabinets[0].z))
    up = rig({"count": 1, "stack": "flown", "hardware": "mub"}, -8.0)
    assert up.hardware.reversed and [k for k, _ in up.hardware.parts][0] == "ubracket-hung-back" and not up.warnings
    assert rig({"count": 1, "stack": "flown", "hardware": "mub"}, -12.0).warnings
    two = rig({"count": 2, "stack": "flown", "hardware": "mub"}, 20.0)
    assert two.cabinets[0].z > two.cabinets[1].z and not two.warnings
    assert rig({"count": 2, "stack": "flown", "hardware": "mub"}, 7.0).warnings
    assert any("kratownicy" in w for w in rig({"count": 4, "stack": "flown", "hardware": "mub"}, 0.0).warnings)
    assert any("najwyżej 5" in w for w in rig({"count": 6, "stack": "flown", "hardware": "mub"}, 0.0).warnings)
    hb, hh = meyer.hardware_mesh("ubracket").bounds, meyer.hardware_mesh("ubracket-hung").bounds
    assert float(hh[1][2]) == pytest.approx(0.0) and float(hh[0][2]) == pytest.approx(-float(hb[1][2]))


def test_charger_beads_and_clear():
    """u539 (jak `visualizationTableware.ts`): kulki na rancie podkładki osobną częścią z własnym kolorem (domyślnie czarne),
    podkładka transparentna — półprzezroczysta (np. ze złotymi kulkami)."""
    from mavinci_cad import tableware
    clear = tableware.dressing({"charger": "beads", "charger_clear": True, "charger_bead_color": "#C9A227", "plates": "flat"})
    assert tableware.look(clear, "charger") == "#e3ecf059" and tableware.look(clear, "bead") == "#c9a227"
    assert [role for role, _, _ in tableware.place_parts(clear, fine=True)] == ["charger", "bead", "plate"]
    plain = tableware.dressing({"charger": "beads"})
    assert tableware.look(plain, "charger") == "#c9a227" and tableware.look(plain, "bead") == "#1f1f22"
    assert tableware.place_key(clear) != tableware.place_key(tableware.dressing({"charger": "beads", "plates": "flat"}))


def test_buffet_ware():
    """u540 (jak `buffetWareMeshes` w CRM): bemar prostokątny GN 1/1 i okrągły, ekspres do kawy, szklanki, patera z ciastem — wymiary,
    role części i skala (przepełniony bufet)."""
    from mavinci_cad import tableware

    def bounds(ware, scale=1.0, count=0, cols=1):
        pos = np.concatenate([p for _, p, _ in tableware.buffet_ware_parts(ware, scale, count, cols)])
        return pos.min(0), pos.max(0)

    lo, hi = bounds("chafer-rect")
    assert tuple(hi - lo) == pytest.approx((0.356, 0.612, 0.31), abs=1e-6)
    assert [r for r, _, _ in tableware.buffet_ware_parts("chafer-rect")] == ["steel", "handle"]
    assert float(bounds("chafer-round")[1][2]) == pytest.approx(0.31) and float(bounds("coffee")[1][2]) == pytest.approx(0.6)
    assert [r for r, _, _ in tableware.buffet_ware_parts("cake")] == ["stand", "cake", "icing"]
    glasses = tableware.buffet_ware_parts("glasses", 1.0, 14, 6)
    assert len(glasses) == 1 and glasses[0][0] == "glass"
    assert tuple(bounds("chafer-rect", 0.8)[1]) == pytest.approx(tuple(bounds("chafer-rect")[1] * 0.8))
    with pytest.raises(ValueError):
        tableware.buffet_ware_parts("tort")
