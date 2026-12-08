"""Rzut obiektu (plans.py), paczka wizualizacji (package.py), model sprzętu w scenie i usługa HTTP dla tych zadań."""

from __future__ import annotations

import base64
import io
import json
import threading
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

import ezdxf
import numpy as np
import pytest
import trimesh
from trimesh.visual.material import PBRMaterial

from mavinci_cad.models import convert_model, device_mesh
from mavinci_cad.package import build_package
from mavinci_cad.plans import process_plan
from mavinci_cad.server import JOB_THREAD_ENV, job_failure, make_server
from mavinci_cad.validate import validate_file

EXAMPLE = Path(__file__).resolve().parent.parent / "examples" / "scena_testowa.json"


def _plan(path: Path) -> Path:
    """Dwie części sal (A | B) ze ścianą przesuwną, metry — jak rzuty Hotelu Omega."""
    doc = ezdxf.new("R2013", setup=False, units=6)
    msp = doc.modelspace()
    doc.layers.add("SCIANY")
    doc.layers.add("CZESCI_SAL").off()
    for a, b in (((0, 0), (24, 0)), ((24, 0), (24, 16)), ((24, 16), (0, 16)), ((0, 16), (0, 0))):
        msp.add_line(a, b, dxfattribs={"layer": "SCIANY"})
    msp.add_line((12, 0), (12, 16), dxfattribs={"layer": "PODZIAL_A_B"})
    for name, pts in (("Sala A; 4 m", [(0, 0), (12, 0), (12, 16), (0, 16)]), ("Sala B", [(12, 0), (24, 0), (24, 16), (12, 16)])):
        msp.add_lwpolyline(pts, close=True, dxfattribs={"layer": "CZESCI_SAL"})
        c = np.mean(pts, axis=0)
        msp.add_text(name, height=0.3, dxfattribs={"layer": "CZESCI_SAL"}).set_placement(
            tuple(c), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    doc.saveas(path)
    return path


def _layout(tmp_path: Path) -> Path:
    """Paczka układu sal (u412): rzut obiektu bez przesunięcia i dwie sale z wymiarów obok, ze ścianą przesuwną."""
    spec = {"format": "mavinci-uklad", "version": 1, "nazwa": "Układ",
            "rzuty": [{"plik": "rzuty/0.dxf", "obrot": 0, "srodek": [0, 0], "przesuniecie": [0, 0]}],
            "sale": [{"nazwa": "C", "obrys": [[24, 0], [30, 0], [30, 8], [24, 8]], "sciany": True},
                     {"nazwa": "D", "obrys": [[30, 0], [36, 0], [36, 8], [30, 8]], "wysokosc_m": 3, "sciany": True}],
            "sciany_przesuwne": [{"miedzy": ["C", "D"], "odcinek": [30, 0, 30, 8], "pas_m": 0.1}]}
    path = tmp_path / "uklad.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("uklad.json", json.dumps(spec))
        zf.write(_plan(tmp_path / "uklad_rzut.dxf"), "rzuty/0.dxf")
    return path


def _speaker_glb(path: Path) -> Path:
    """Skrzynia z maskownicą z przodu (+Z) i znaczkiem po lewej stronie urządzenia (+X w glTF)."""
    scene = trimesh.Scene()
    cab = trimesh.creation.box((0.515, 0.213, 0.389))
    cab.apply_translation((0, 0.1065, 0))
    cab.visual = trimesh.visual.TextureVisuals(material=PBRMaterial(baseColorFactor=[20, 20, 22, 255]))
    grille = trimesh.creation.box((0.49, 0.19, 0.01))
    grille.apply_translation((0, 0.1065, 0.1995))
    grille.visual = trimesh.visual.TextureVisuals(material=PBRMaterial(baseColorFactor=[200, 200, 200, 255]))
    mark = trimesh.creation.box((0.05, 0.05, 0.05))
    mark.apply_translation((0.3, 0.1, 0))
    mark.visual = trimesh.visual.TextureVisuals(material=PBRMaterial(baseColorFactor=[255, 0, 0, 255]))
    for name, mesh in (("obudowa", cab), ("maskownica", grille), ("znak", mark)):
        scene.add_geometry(mesh, node_name=name)
    scene.export(path)
    return path


def test_device_mesh_in_scene_axes(tmp_path):
    """glTF (Y w górę, przód +Z) → element sceny (Z w górę, przód +X do widowni, lewa strona urządzenia +Y)."""
    mesh = device_mesh(_speaker_glb(tmp_path / "g.glb"))
    lo, hi = mesh.bounds
    assert lo[2] == pytest.approx(0.0) and hi[2] == pytest.approx(0.213)
    colors = np.asarray(mesh.visual.face_colors)
    grille = mesh.triangles_center[(colors[:, 0] == 200)]
    red = mesh.triangles_center[(colors[:, 0] == 255) & (colors[:, 1] == 0)]
    assert grille[:, 0].min() > 0.19  # maskownica z przodu (+X)
    assert red[:, 1].min() > 0.25  # znak po lewej stronie urządzenia (+Y)
    hanging = device_mesh(tmp_path / "g.glb", hanging=True)
    assert hanging.bounds[1][2] == pytest.approx(0.0) and hanging.bounds[0][2] == pytest.approx(-0.213)


def test_plan_parts_and_preview(tmp_path):
    report = process_plan(_plan(tmp_path / "omega.dxf"), tmp_path / "out", "rzut")
    assert [p["nazwa"] for p in report["czesci"]] == ["Sala A", "Sala B"]
    assert report["czesci"][0]["wysokosc_m"] == 4.0 and report["czesci"][0]["pole_m2"] == 192.0
    assert report["sciany_przesuwne"] == {"PODZIAL_A_B": ["Sala A", "Sala B"]} and report["sciany"] == ["SCIANY"]
    assert report["pliki"] == {"podglad": "rzut_podglad.png", "linie": "rzut_linie.json"} and report["ostrzezenia"] == []
    assert (tmp_path / "out" / "rzut_podglad.png").read_bytes()[:4] == b"\x89PNG"
    # Linie dla edytora wizualizacji: metry w układzie rysunku, płaskie listy x1,y1,x2,y2.
    lines = json.loads((tmp_path / "out" / "rzut_linie.json").read_text(encoding="utf-8"))
    assert lines["format"] == "mavinci-rzut-linie" and lines["uciete"] is False
    assert set(lines["linie"]) == {"sciany", "podzialy", "drzwi", "inne"}
    assert all(len(v) % 4 == 0 for v in lines["linie"].values())
    assert len(lines["linie"]["sciany"]) >= 16 and len(lines["linie"]["podzialy"]) == 4
    x0, y0, x1, y1 = lines["zakres"]
    assert x1 > x0 and y1 > y0
    bare = tmp_path / "bez.dxf"
    doc = ezdxf.new("R2013", setup=False, units=6)
    doc.modelspace().add_line((0, 0), (10, 0), dxfattribs={"layer": "SCIANY"})
    doc.saveas(bare)
    assert process_plan(bare, tmp_path / "out2", "rzut")["czesci"] == []


def _package(tmp_path: Path, *, parts: list[str] | None = None) -> Path:
    scene = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    lina = scene["catalog"]["lina"]["size_m"]
    convert_model(_speaker_glb(tmp_path / "zrodlo.glb"), tmp_path / "m", "lina", dims_m=(lina["w"], lina["d"], lina["h"]))
    scene["catalog"]["lina"]["model_glb"] = "modele/lina.glb"
    if parts is not None:
        scene["venue"] = {"transform": {"origin": [12.0, 8.0], "audience_deg": 0.0}, "parts": parts}
    path = tmp_path / "paczka.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("scena.json", json.dumps(scene))
        zf.write(tmp_path / "m" / "lina.glb", "modele/lina.glb")
        if parts is not None:
            zf.write(_plan(tmp_path / "rzut.dxf"), "rzut.dxf")
    return path


def test_package_builds_files_with_models(tmp_path):
    report = build_package(_package(tmp_path, parts=["Sala B"]), tmp_path / "out", "w")
    out = tmp_path / "out"
    views = {f"obrot_{k}" for k in range(8)} | {"widok_calosc", "widok_scena", "scena_usdz"}
    marked = {f"{key}_znak" for key in views - {"scena_usdz"} | {"rzut_png"}}  # kopie ze znakiem wodnym (u410)
    assert set(report["pliki"]) == {"capture_mvr", "capture_mvr_glb", "mapp3d", "mapp3d_dxf", "mapp3d_glosniki",
                                    "web_glb", "rzut_png", "scena"} | views | marked
    from PIL import Image

    assert Image.open(out / report["pliki"]["obrot_0"]).size == (1200, 720)
    assert Image.open(out / report["pliki"]["widok_scena"]).size == (1500, 900)
    with zipfile.ZipFile(out / report["pliki"]["scena_usdz"]) as zf:
        assert zf.namelist()[0].endswith(".usda")
    for key in ("capture_mvr", "capture_mvr_glb", "mapp3d"):
        assert validate_file(out / report["pliki"][key])["poprawny"], key
    web = trimesh.load(out / report["pliki"]["web_glb"], force="scene")
    assert any(getattr(m.visual, "kind", None) == "vertex" for m in web.geometry.values())  # model LINA z kolorami
    assert report["sale_laczone"]["czesci"] == ["Sala B"] and report["sale_laczone"]["zamkniete_sciany"] == ["PODZIAL_A_B"]
    saved = json.loads((out / report["pliki"]["scena"]).read_text(encoding="utf-8"))
    assert saved["catalog"]["lina"]["model_glb"] == "modele/lina.glb"


def _graphic(path: Path) -> Path:
    """Grafika 400 × 200 px: lewa połowa czerwona, prawa niebieska, górny pasek biały (orientacja na froncie)."""
    from PIL import Image

    image = Image.new("RGB", (400, 200), (220, 0, 0))
    image.paste((0, 0, 220), (200, 0, 400, 200))
    image.paste((255, 255, 255), (0, 0, 400, 20))
    image.save(path)
    return path


def test_picture_mesh_orientation_and_colors(tmp_path):
    """Mozaika grafiki: przodem w +X, lewa strona widza (−Y) czerwona, prawa niebieska, góra biała; przycięta do frontu."""
    from mavinci_cad.geometry import PICTURE_CELLS, PICTURE_COLORS, picture_mesh

    mesh = picture_mesh(_graphic(tmp_path / "g.png"), 0.003, -2.0, 2.0, 0.4, 2.9)
    assert np.allclose(mesh.vertices[:, 0], 0.003)
    assert np.allclose(mesh.bounds, [[0.003, -2.0, 0.4], [0.003, 2.0, 2.9]])
    assert np.all(mesh.face_normals[:, 0] > 0.99)
    nx, ny = PICTURE_CELLS, round(PICTURE_CELLS * 2.5 / 4.0)
    assert len(mesh.faces) == nx * ny * 2
    colors = np.asarray(mesh.visual.face_colors)
    assert len(np.unique(colors, axis=0)) <= PICTURE_COLORS
    centers = mesh.triangles_center
    def color_at(y, z):
        k = int(np.argmin((centers[:, 1] - y) ** 2 + (centers[:, 2] - z) ** 2))
        return tuple(int(v) for v in colors[k][:3])
    assert color_at(-1.5, 1.0) == (220, 0, 0)
    assert color_at(1.5, 1.0) == (0, 0, 220)
    assert color_at(0.0, 2.88) == (255, 255, 255)
    # Front 4 × 2,5 m (1,6:1) — obraz 2:1 przycięty po bokach, pasek u góry zostaje w całości.
    tall = picture_mesh(tmp_path / "g.png", 0.0, -0.5, 0.5, 0.0, 2.0)
    assert len(tall.faces) == round(PICTURE_CELLS * 0.5) * PICTURE_CELLS * 2


def test_picture_screen_level(tmp_path):
    """u422: jasność ekranu (``params.screen_level``) — kolory grafiki × (jasność)^(1/2,2): 50% → 0,73, 0% → czarny."""
    from mavinci_cad.geometry import picture_mesh, screen_gain

    assert screen_gain(100) == pytest.approx(1.0) and screen_gain(50) == pytest.approx(0.7297, abs=1e-4)
    assert screen_gain(0) == 0.0 and screen_gain(150) == pytest.approx(1.0)
    full = np.asarray(picture_mesh(_graphic(tmp_path / "g.png"), 0.0, -2.0, 2.0, 0.0, 2.5).visual.face_colors)
    half = np.asarray(picture_mesh(tmp_path / "g.png", 0.0, -2.0, 2.0, 0.0, 2.5, screen_gain(50)).visual.face_colors)
    assert np.array_equal(half[:, :3], np.rint(full[:, :3] * screen_gain(50)).astype(np.uint8))
    assert {(161, 0, 0), (0, 0, 161), (186, 186, 186)} <= {tuple(int(v) for v in c[:3]) for c in half}
    dark = picture_mesh(tmp_path / "g.png", 0.0, -2.0, 2.0, 0.0, 2.5, screen_gain(0))
    assert not np.asarray(dark.visual.face_colors)[:, :3].any()


def test_package_graphics_on_screens(tmp_path):
    """Grafika z CRM (``params.image``) na froncie ekranu LED w GLB i scenie; brak pliku — ostrzeżenie, bez błędu."""
    scene = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    led = next(i for i in scene["items"] if i["kind"] == "led_wall")
    led["params"]["image"] = "grafika/0123456789abcdef.png"
    hazer = next(i for i in scene["items"] if i["kind"] == "prop")
    hazer["params"]["image"] = "grafika/fedcba9876543210.png"
    path = tmp_path / "paczka.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("scena.json", json.dumps(scene))
        zf.write(_graphic(tmp_path / "g.png"), "grafika/0123456789abcdef.png")
    report = build_package(path, tmp_path / "out", "g")
    out = tmp_path / "out"
    assert [w for w in report["ostrzezenia"] if "grafik" in w] == [
        "Wytwornica mgły: brak grafiki grafika/fedcba9876543210.png w paczce — element bez grafiki."]
    web = trimesh.load(out / report["pliki"]["web_glb"], force="scene")
    pictures = [name for name in web.graph.nodes_geometry if name.startswith("Grafika — Ekran LED")]
    assert len(pictures) == 1
    saved = json.loads((out / report["pliki"]["scena"]).read_text(encoding="utf-8"))
    saved_led = next(i for i in saved["items"] if i["kind"] == "led_wall")
    assert saved_led["params"]["image"] == "grafika/0123456789abcdef.png"
    assert "image" not in next(i for i in saved["items"] if i["name"] == "Wytwornica mgły")["params"]
    for key in ("capture_mvr", "capture_mvr_glb"):
        assert validate_file(out / report["pliki"][key])["poprawny"], key
    # Grafika na wierzchu frontu ekranu (LED od z = 0,4 m, kabinety 0,5 m): środek mozaiki ~0,003 m przed frontem.
    transform, geom = web.graph[pictures[0]]
    bounds = trimesh.transform_points(web.geometry[geom].bounds, transform)
    assert bounds[:, 1].min() == pytest.approx(0.4, abs=1e-3) and bounds[:, 1].max() == pytest.approx(2.9, abs=1e-3)


def test_package_floor_samples(tmp_path):
    """Próbki podłogi ze zdjęcia (u407): nawierzchnia parkietu i podłoga sali z plików paczki (jak grafiki), w zapisanej scenie
    ścieżki z paczki; brak pliku — ostrzeżenie, podłoga w kolorze próbki."""
    scene = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    sample = {"kind": "photo", "color": "#776655", "angle": 0, "tile": [0.6, 0.6]}
    scene["venue"]["floor"] = {**sample, "image": "grafika/00112233445566ff.png"}
    # Strefa podłogi (u411) z tą samą próbką co parkiet.
    scene["venue"]["floor_zones"] = [{"ring": [[2, -3], [6, -3], [6, 3], [2, 3]], "floor": {**sample, "image": "grafika/0123456789abcdef.png"}}]
    parkiet = next(i for i in scene["items"] if i["kind"] == "dance_floor")
    parkiet["params"]["floor"] = {**sample, "image": "grafika/0123456789abcdef.png"}
    path = tmp_path / "paczka.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("scena.json", json.dumps(scene))
        zf.write(_graphic(tmp_path / "g.png"), "grafika/0123456789abcdef.png")
    report = build_package(path, tmp_path / "out", "p")
    out = tmp_path / "out"
    assert [w for w in report["ostrzezenia"] if "próbki" in w] == [
        "Podłoga sali: brak próbki podłogi grafika/00112233445566ff.png w paczce — podłoga w kolorze próbki."]
    saved = json.loads((out / report["pliki"]["scena"]).read_text(encoding="utf-8"))
    saved_floor = next(i for i in saved["items"] if i["kind"] == "dance_floor")["params"]["floor"]
    assert saved_floor["image"] == "grafika/0123456789abcdef.png" and saved_floor["tile"] == [0.6, 0.6]
    assert "image" not in saved["venue"]["floor"] and saved["venue"]["floor"]["kind"] == "photo"
    assert saved["venue"]["floor_zones"][0]["floor"]["image"] == "grafika/0123456789abcdef.png"
    web = trimesh.load(out / report["pliki"]["web_glb"], force="scene")
    node = next(name for name in web.graph.nodes_geometry if name.startswith(parkiet["name"]))
    mesh = web.geometry[web.graph[node][1]]
    colors = {tuple(int(v) for v in c[:3]) for c in np.asarray(mesh.visual.vertex_colors)}
    assert {(220, 0, 0), (0, 0, 220), (255, 255, 255)} <= colors
    for key in ("capture_mvr", "capture_mvr_glb"):
        assert validate_file(out / report["pliki"][key])["poprawny"], key

def test_watermark_image(tmp_path):
    """Znak wodny (u410, wygląd u427, od u433 sam napis 10% krycia, bez linii): adres bez „https://”, napisy na całym obrazie
    (w każdej ćwiartce, ale delikatne — scena zostaje czytelna), logo na środku (12% krycia), JPEG; logo nie-obraz — same napisy;
    czcionka marki (TTF) zmienia napis, plik nie-czcionka — odrzucony."""
    import matplotlib
    from PIL import Image

    from mavinci_cad.watermark import DEFAULT_TEXT, clean_text, read_font, watermark

    assert clean_text("https://www.eventrulers.pl/") == "www.eventrulers.pl" and clean_text("") == DEFAULT_TEXT and clean_text(None) == DEFAULT_TEXT
    source = tmp_path / "widok.png"
    Image.new("RGB", (900, 540), (120, 130, 140)).save(source)
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (400, 160), (211, 187, 115, 255)).save(logo)
    plain = watermark(source, tmp_path / "a.jpg", "www.mavinci.pl")
    with_logo = watermark(source, tmp_path / "b.jpg", "www.mavinci.pl", logo)
    (tmp_path / "zly.png").write_bytes(b"nie obraz")
    broken = watermark(source, tmp_path / "c.jpg", "www.mavinci.pl", tmp_path / "zly.png")
    a, b, c = (np.asarray(Image.open(p).convert("RGB"), dtype=int) for p in (plain, with_logo, broken))
    assert Image.open(plain).format == "JPEG" and a.shape == (540, 900, 3)
    for y0, x0 in ((0, 0), (0, 450), (270, 0), (270, 450)):
        diff = np.abs(a[y0:y0 + 270, x0:x0 + 450] - [120, 130, 140]).max(axis=2)
        assert diff.max() > 8 and 0.0005 < (diff > 6).mean() < 0.02 and diff.max() < 30  # napisy w każdej ćwiartce, delikatne
    center = (slice(230, 310), slice(400, 500))
    assert 3 < np.abs(b[center] - a[center]).mean() < 12  # logo na środku, delikatne
    assert np.abs(c - a).mean() < 1  # zły plik logo — jak bez logo
    serif = read_font(Path(matplotlib.get_data_path()) / "fonts" / "ttf" / "DejaVuSerif.ttf")
    assert serif is not None and read_font(tmp_path / "zly.png") is None
    d = np.asarray(Image.open(watermark(source, tmp_path / "d.jpg", "www.mavinci.pl", None, serif)).convert("RGB"), dtype=int)
    assert np.abs(d - a).mean() > 0.05  # napis czcionką marki


def test_package_watermarked_views(tmp_path):
    """Kopie ze znakiem wodnym dla linku klienta (u410): obrót, widoki i rzut jako `<klucz>_znak` (JPEG), logo z paczki;
    pliki zespołu bez zmian."""
    from PIL import Image

    scene = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    scene["znak"] = {"tekst": "https://www.mavinci.pl", "logo": "znak/logo.png", "font": "znak/font.ttf"}
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (400, 160), (211, 187, 115, 255)).save(logo)
    import matplotlib

    path = tmp_path / "paczka.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("scena.json", json.dumps(scene))
        zf.write(logo, "znak/logo.png")
        zf.write(Path(matplotlib.get_data_path()) / "fonts" / "ttf" / "DejaVuSerif.ttf", "znak/font.ttf")  # czcionka marki (u432)
    report = build_package(path, tmp_path / "out", "z")
    out, files = tmp_path / "out", report["pliki"]
    keys = [f"obrot_{k}" for k in range(8)] + ["widok_scena", "widok_calosc", "rzut_png"]
    for key in keys:
        assert files[f"{key}_znak"] == f"z_{key}_znak.jpg", key
        marked = Image.open(out / files[f"{key}_znak"])
        clean = Image.open(out / files[key])
        assert marked.format == "JPEG" and marked.size == clean.size
    clean = np.asarray(Image.open(out / files["widok_calosc"]).convert("RGB"), dtype=int)
    marked = np.asarray(Image.open(out / files["widok_calosc_znak"]).convert("RGB"), dtype=int)
    assert np.abs(marked - clean).mean() > 0.3

def test_package_rejects_bad_content(tmp_path):
    path = tmp_path / "zla.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("../scena.json", "{}")
    with pytest.raises(ValueError, match="Niedozwolona ścieżka"):
        build_package(path, tmp_path / "o", "w")
    with zipfile.ZipFile(path, "w") as zf:
        scene = json.loads(EXAMPLE.read_text(encoding="utf-8"))
        scene["catalog"]["lina"]["model_glb"] = "../../etc/passwd"
        zf.writestr("scena.json", json.dumps(scene))
    with pytest.raises(ValueError, match="brak modelu 3D"):
        build_package(path, tmp_path / "o", "w")


@pytest.fixture()
def cad_server():
    server = make_server("127.0.0.1", 0, "sekret")
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def _post(url, data, name):
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Authorization": "Bearer sekret", "X-Filename": name})
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read())


SERVER_REQUIREMENTS = Path(__file__).resolve().parent.parent / "requirements-server.txt"

# Zadania jak na serwerze, w osobnym procesie, w którym moduły spoza requirements-server.txt (i ich zależności) „nie istnieją”.
_SERVER_RUN = r"""
import importlib.abc, json, sys
blocked = set(json.loads(sys.argv[1]))
class Missing(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        if name.split(".")[0] in blocked:
            raise ModuleNotFoundError(f"No module named {name.split('.')[0]!r}", name=name)
        return None
sys.meta_path.insert(0, Missing())
from pathlib import Path
from mavinci_cad.models import convert_model
from mavinci_cad.package import build_package
from mavinci_cad.plans import process_plan
from mavinci_cad.room_layout import compose_layout
package, plan, model, photo, out, layout = (Path(a) for a in sys.argv[2:8])
build_package(package, out / "paczka", "w")
process_plan(plan, out / "rzut", "rzut")
compose_layout(layout, out / "uklad", "rzut")
convert_model(model, out / "model", "model", dims_m=(0.389, 0.515, 0.213))
convert_model(photo, out / "zdjecie", "zdjecie", dims_m=(0.32, 0.30, 0.52))
print("OK")
"""


def _server_distributions() -> set[str]:
    """Pakiety z requirements-server.txt z ich zależnościami (bez dodatków „extra”) — to, co `deploy/install.sh` stawia na serwerze."""
    from importlib import metadata

    requirements = pytest.importorskip("packaging.requirements")
    utils = pytest.importorskip("packaging.utils")
    lines = [line.split("#")[0].strip() for line in SERVER_REQUIREMENTS.read_text(encoding="utf-8").splitlines()]
    todo = [requirements.Requirement(line) for line in lines if line]
    seen: set[str] = set()
    while todo:
        req = todo.pop()
        name = utils.canonicalize_name(req.name)
        if name in seen or (req.marker is not None and not req.marker.evaluate({"extra": ""})):
            continue
        seen.add(name)
        try:
            todo += [requirements.Requirement(r) for r in metadata.requires(req.name) or []]
        except metadata.PackageNotFoundError:
            pytest.skip(f"{req.name} nie jest tu zainstalowany z opisem pakietu — nie da się sprawdzić jego zależności")
    return seen


def test_jobs_need_only_server_requirements(tmp_path):
    """Paczka, rzut i model sprzętu liczą się z samymi bibliotekami z requirements-server.txt. Tutaj jest ich więcej — trimesh
    po cichu korzystał ze scipy (kopie siatek z kolorami ścian, porządkowanie normalnych), a na serwerze scipy nie było
    i „Przelicz” kończył się błędem „No module named 'scipy'” (u405)."""
    import subprocess
    import sys
    from importlib import metadata

    from PIL import Image
    from packaging.utils import canonicalize_name

    allowed = _server_distributions()
    blocked = sorted(module for module, dists in metadata.packages_distributions().items()
                     if module != "mavinci_cad" and not any(canonicalize_name(d) in allowed for d in dists))
    assert "pytest" in blocked  # sprawdzenie samego testu: narzędzia testowe nie są na serwerze
    photo = tmp_path / "przod.jpg"
    Image.new("RGB", (200, 400), (30, 30, 30)).save(photo)
    args = [json.dumps(blocked), str(_package(tmp_path, parts=["Sala B"])), str(_plan(tmp_path / "plan.dxf")),
            str(_speaker_glb(tmp_path / "glosnik.glb")), str(photo), str(tmp_path / "wynik"), str(_layout(tmp_path))]
    root = Path(__file__).resolve().parent.parent
    run = subprocess.run([sys.executable, "-c", _SERVER_RUN, *args], cwd=root, capture_output=True, text=True, timeout=600,
                         env={**__import__("os").environ, "PYTHONPATH": str(root)})
    assert run.returncode == 0 and run.stdout.strip().endswith("OK"), (run.stderr or run.stdout)[-1500:]


def test_health_lists_server_requirements():
    """``GET /v1/zdrowie`` sprawdza każdą bibliotekę z requirements-server.txt."""
    from mavinci_cad.server import SERVER_MODULES, missing_modules

    names = {line.split("#")[0].strip().split(">")[0].split("=")[0].strip().lower()
             for line in SERVER_REQUIREMENTS.read_text(encoding="utf-8").splitlines() if line.split("#")[0].strip()}
    assert {"pillow" if m == "PIL" else m.lower() for m in SERVER_MODULES} == names
    assert missing_modules() == []


def test_server_plan_and_package(cad_server, tmp_path):
    code, body = _post(cad_server + "/v1/rzut", _plan(tmp_path / "o.dxf").read_bytes(), "Hotel%20Omega.dxf")
    assert code == 200 and body["raport"]["zrodlo"] == "Hotel Omega.dxf" and len(body["raport"]["czesci"]) == 2
    assert base64.b64decode(body["pliki"]["podglad"])[:4] == b"\x89PNG"
    code, body = _post(cad_server + "/v1/pakiet", _package(tmp_path).read_bytes(), "wizualizacja.zip")
    assert code == 200 and set(body["pliki"]) >= {"capture_mvr", "mapp3d", "web_glb", "rzut_png"}
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(body["pliki"]["mapp3d"]))) as zf:
        assert any(n.endswith(".xml") for n in zf.namelist())
    code, body = _post(cad_server + "/v1/uklad", _layout(tmp_path).read_bytes(), "uklad.zip")
    assert code == 200 and [p["nazwa"] for p in body["raport"]["czesci"]] == ["C", "D"], body
    assert body["raport"]["sciany_przesuwne"] == {"PODZIAL_1": ["C", "D"]} and set(body["pliki"]) == {"dxf", "podglad", "linie"}
    assert base64.b64decode(body["pliki"]["dxf"]).lstrip()[:1] == b"0"
    assert _post(cad_server + "/v1/uklad", b"x", "uklad.dxf")[0] == 400
    assert _post(cad_server + "/v1/rzut", b"x", "plan.skp")[0] == 400
    assert _post(cad_server + "/v1/inne", b"x", "a.zip")[0] == 404


def test_plan_job_scale_parameter():
    """Rzut z PDF bez opisanych wymiarów: skala z CRM jako N albo 1:N, poza zakresem — błąd."""
    from mavinci_cad.server import _job_args

    assert _job_args("rzut", {}) == []
    assert _job_args("rzut", {"skala": ["100"]}) == ["--skala", "100"]
    assert _job_args("rzut", {"skala": ["1:50"], "jednostki": ["cm"]}) == ["--jednostki", "cm", "--skala", "50"]
    assert _job_args("rzut", {"skala": ["1 : 200"]}) == ["--skala", "200"]
    for bad in ("0", "1:2", "abc", "1:99999"):
        with pytest.raises(ValueError, match="Parametr skala"):
            _job_args("rzut", {"skala": [bad]})


def test_job_failure_reason():
    """Zadanie przerwane bez „Błąd: …” podaje przyczynę (sygnał albo ostatni wiersz błędu), a liczy w jednym wątku."""
    assert job_failure(-9, [], "wizualizacji") == \
        "Nie udało się przetworzyć wizualizacji: zatrzymane przez system — najczęściej brak pamięci serwera."
    assert "limit czasu procesora" in job_failure(-24, [], "modelu")
    trace = ["Traceback (most recent call last):", '  File "x.py", line 1, in <module>', "TypeError: zły typ", ""]
    assert job_failure(1, trace, "rzutu") == "Nie udało się przetworzyć rzutu: TypeError: zły typ."
    assert job_failure(1, ["MemoryError"], "wizualizacji").endswith("brak pamięci w zadaniu.")
    assert job_failure(1, ["numpy._core._exceptions._ArrayMemoryError: Unable to allocate 2.00 GiB"], "wizualizacji") \
        .endswith("brak pamięci w zadaniu.")
    assert JOB_THREAD_ENV["OPENBLAS_NUM_THREADS"] == "1" and JOB_THREAD_ENV["MALLOC_ARENA_MAX"] == "2"
