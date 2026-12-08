"""Paczka wizualizacji z CRM → pliki dla magazynu i klienta (Capture, MAPP 3D, GLB, rzut PNG).

Paczka to ZIP:

* ``scena.json`` — scena (format ``mavinci-wizualizator``); w katalogu ``model_glb`` może wskazywać plik
  z paczki (``modele/<klucz>.glb`` — model 3D z karty sprzętu);
* ``rzut.dxf`` / ``rzut.dwg`` / ``rzut.pdf`` — rzut obiektu (opcjonalnie); gdy scena wybiera części sal
  (``venue.parts``), a rzut ma warstwę ``CZESCI_SAL`` — sale łączone liczone od nowa (``rooms.venue_for``);
* ``grafika/<skrót>.png`` — grafiki na frontach ekranów LED, telewizorów i ścianek (``params.image`` elementu,
  mozaika kolorów — ``geometry.picture_mesh``); brakująca albo uszkodzona grafika — ostrzeżenie, element bez niej.

Wynik jak ``build.build_outputs``: MVR dla Capture (3DS i wariant GLB), projekt MAPP 3D z rysunkiem i tabelą
głośników, GLB dla przeglądarki, rzut PNG i scena JSON. Do tego (``render_views``): widok sceny z widowni, widok całości
z góry, 8 widoków dookoła (obracany podgląd w linku dla klienta) i USDZ całości (Quick Look na Macu, AR na iPhonie).
"""

from __future__ import annotations

import json
import re
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

from .build import build_outputs
from .geometry import COLORS, floor_spec
from .plans import PLAN_FORMATS, plan_to_dxf
from .rooms import load_object, venue_for
from .scene import Scene
from .venue import VenueTransform
from .watermark import clean_text, read_font, watermark

MAX_FILES = 400
MAX_BYTES = 1024 * 1024 * 1024
TURNTABLE_VIEWS = 8
VENUE_NODES = ("Sala — ściany", "Sala — rzut", "Sala — podłoga")
GRAPHIC_PATH = re.compile(r"grafika/[0-9a-f]{16}\.png")
# Znak wodny dla klienta (u410): logo marki w paczce i obrazy z linku dla klienta, które dostają kopię ze znakiem (`<klucz>_znak`).
WATERMARK_LOGO = re.compile(r"znak/logo\.(png|jpe?g|webp)")
# Czcionka nagłówków z księgi znaku (u432) — napis na znaku wodnym.
WATERMARK_FONT = re.compile(r"znak/font\.(ttf|otf)")
WATERMARKED = ("widok_scena", "widok_calosc", "rzut_png")


def _pick(scene, keep):
    import trimesh

    out = trimesh.Scene()
    for node in scene.graph.nodes_geometry:
        matrix, geom = scene.graph[node]
        mesh = scene.geometry[geom]
        centre = trimesh.transform_points(mesh.bounds.mean(axis=0, keepdims=True), matrix)[0]
        if keep(str(node), centre):
            out.add_geometry(mesh, node_name=str(node), transform=matrix)
    return out


def _slab(scene, x0, x1, z0, z1, height, thickness, rgba, name):
    """Prostopadłościan w układzie GLB (x — X sceny, y — wysokość, z — −Y sceny)."""
    import numpy as np
    import trimesh

    mesh = trimesh.creation.box(extents=(x1 - x0, thickness, z1 - z0))
    mesh.apply_translation(((x0 + x1) / 2, height - thickness / 2, (z0 + z1) / 2))
    mesh.visual.face_colors = np.tile(np.array([round(c * 255) for c in rgba], dtype=np.uint8), (len(mesh.faces), 1))
    scene.add_geometry(mesh, node_name=name)


def render_views(glb_path: Path, out: Path, name: str, floor: dict | None = None) -> dict[str, str]:
    """Widoki 3D z GLB sceny (bez ścian sali): scena z widowni, całość z góry, obrót dookoła; USDZ całości. ``floor`` — podłoga
    sali z edytora (``venue.floor``): jej kolor pod sprzętem w widoku sceny z widowni."""
    import trimesh

    from .models import render_preview, to_usdz

    src = trimesh.load(glb_path, force="scene")
    files: dict[str, str] = {}
    whole = _pick(src, lambda n, c: not n.startswith("Sala — ściany"))
    if not whole.geometry:
        return files
    # AR (USDZ) bez nakrycia stołów (u403): sztućce, talerze i szkło przy każdym miejscu — plik do telefonu byłby za duży.
    (out / f"{name}_scena.usdz").write_bytes(to_usdz(_pick(whole, lambda n, c: not n.startswith("Nakrycie"))))
    files["scena_usdz"] = f"{name}_scena.usdz"
    render_preview(whole, out / f"{name}_widok_calosc.png", size_px=900, width_px=1500, azimuth_deg=62.0,
                   elevation_deg=40.0)
    files["widok_calosc"] = f"{name}_widok_calosc.png"
    # Scena z widowni: sprzęt do 4 m przed sceną (bez stołów, krzeseł i nakrycia), podłoga pod nim.
    near = _pick(src, lambda n, c: not n.startswith(VENUE_NODES) and not n.startswith(("Stół", "Krzes", "Nakrycie"))
                 and c[0] <= 4.0)
    if near.geometry:
        lo, hi = near.bounds
        spec = floor_spec(floor)
        rgba = tuple(int(spec[1][i:i + 2], 16) / 255 for i in (1, 3, 5)) + (1.0,) if spec else COLORS["floor"]
        _slab(near, lo[0] - 1.0, hi[0] + 1.0, lo[2] - 1.0, hi[2] + 1.0, 0.0, 0.02, rgba, "Podłoga")
        render_preview(near, out / f"{name}_widok_scena.png", size_px=900, width_px=1500, azimuth_deg=72.0,
                       elevation_deg=9.0)
        files["widok_scena"] = f"{name}_widok_scena.png"
    for k in range(TURNTABLE_VIEWS):
        key = f"obrot_{k}"
        render_preview(whole, out / f"{name}_{key}.png", size_px=720, width_px=1200, supersample=1,
                       azimuth_deg=90.0 + k * 360.0 / TURNTABLE_VIEWS, elevation_deg=28.0)
        files[key] = f"{name}_{key}.png"
    return files


def _watermark_logo(work: Path, root: Path, value):
    """Logo marki do znaku wodnego z paczki (``znak/logo.png|jpg|webp``) wczytane do pamięci — katalog paczki znika przed
    widokami; ``None`` — brak albo plik nie jest obrazem (znak bez logo)."""
    if not isinstance(value, str) or not WATERMARK_LOGO.fullmatch(value):
        return None
    path = (work / value).resolve()
    if root not in path.parents or not path.is_file() or not _readable_image(path):
        return None
    from PIL import Image

    with Image.open(path) as raw:
        raw.load()
        return raw.copy()


def _watermark_font(work: Path, root: Path, value):
    """Czcionka marki do znaku wodnego z paczki (``znak/font.ttf|otf``) wczytana do pamięci (katalog paczki znika przed
    widokami); ``None`` — brak albo plik nie jest czcionką (napis czcionką domyślną)."""
    if not isinstance(value, str) or not WATERMARK_FONT.fullmatch(value):
        return None
    path = (work / value).resolve()
    if root not in path.parents or not path.is_file():
        return None
    return read_font(path)


def _readable_image(path: Path) -> bool:
    """Plik jest obrazem do odczytu (próbka podłogi): nagłówek i wymiary w granicach jak grafiki na ekranach."""
    from PIL import Image

    from .geometry import PICTURE_MAX_PIXELS

    try:
        with Image.open(path) as image:
            return image.width * image.height <= PICTURE_MAX_PIXELS
    except (OSError, ValueError):
        return False


def _extract(path: Path, work: Path) -> None:
    with zipfile.ZipFile(path) as zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        if len(infos) > MAX_FILES or sum(i.file_size for i in infos) > MAX_BYTES:
            raise ValueError("Paczka wizualizacji jest za duża.")
        for info in infos:
            name = PurePosixPath(info.filename.replace("\\", "/"))
            if name.is_absolute() or ".." in name.parts or not name.parts:
                raise ValueError(f"Niedozwolona ścieżka w paczce: {info.filename}")
            target = work.joinpath(*name.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, open(target, "wb") as dst:
                dst.write(src.read())


def build_package(src: str | Path, out_dir: str | Path, name: str) -> dict:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mavinci-package-") as tmp:
        work = Path(tmp) / "paczka"
        work.mkdir()
        _extract(Path(src), work)
        scene_file = work / "scena.json"
        if not scene_file.is_file():
            raise ValueError("W paczce nie ma pliku scena.json.")
        data = json.loads(scene_file.read_text(encoding="utf-8"))
        scene = Scene.from_json(data)
        root = work.resolve()
        mark = data.get("znak") if isinstance(data, dict) and isinstance(data.get("znak"), dict) else {}
        mark_text = clean_text(mark.get("tekst"))
        mark_logo = _watermark_logo(work, root, mark.get("logo"))
        mark_font = _watermark_font(work, root, mark.get("font"))
        for entry in scene.catalog.values():
            if entry.model_glb:
                model = (work / entry.model_glb).resolve()
                if root not in model.parents or not model.is_file():
                    raise ValueError(f"{entry.name}: brak modelu 3D {entry.model_glb} w paczce.")
                entry.model_glb = str(model)
        notes: list[str] = []
        for item in scene.items:
            image = item.params.get("image")
            if image is None:
                continue
            picture = (work / str(image)).resolve() if isinstance(image, str) and GRAPHIC_PATH.fullmatch(image) else None
            if picture is None or root not in picture.parents or not picture.is_file():
                item.params.pop("image", None)
                notes.append(f"{item.name}: brak grafiki {image} w paczce — element bez grafiki.")
                continue
            item.params["image"] = str(picture)
        # Podłoga sali i nawierzchnie parkietów ze zdjęcia (u407): próbka z paczki — jak grafiki; bez pliku — kolor średni próbki.
        floors = [("Podłoga sali", (scene.venue or {}).get("floor"))]
        floors += [(f"Strefa podłogi {k + 1}", zone.get("floor")) for k, zone in enumerate((scene.venue or {}).get("floor_zones") or [])
                   if isinstance(zone, dict)]
        floors += [(item.name, item.params.get("floor")) for item in scene.items if item.kind == "dance_floor"]
        for label, floor in floors:
            if not isinstance(floor, dict) or "image" not in floor:
                continue
            image = floor.get("image")
            sample = (work / str(image)).resolve() if isinstance(image, str) and GRAPHIC_PATH.fullmatch(image) else None
            if sample is None or root not in sample.parents or not sample.is_file() or not _readable_image(sample):
                floor.pop("image", None)
                notes.append(f"{label}: brak próbki podłogi {image} w paczce — podłoga w kolorze próbki.")
                continue
            floor["image"] = str(sample)
        plans = sorted(p for p in work.iterdir() if p.is_file() and p.stem == "rzut" and p.suffix.lower() in PLAN_FORMATS)
        venue = None
        if plans:
            transform = VenueTransform.from_json((scene.venue or {}).get("transform"))
            dxf, venue, plan_notes = plan_to_dxf(plans[0], Path(tmp))
            notes += plan_notes
            venue.transform = transform
            chosen = (scene.venue or {}).get("parts")
            if chosen:
                obj = load_object(dxf)
                # Powierzchnie predykcji z edytora wizualizacji mają pierwszeństwo przed obrysami części sal.
                editor = {key: value for key, value in (scene.venue or {}).items()
                          if key.startswith("audience_") and (scene.venue or {}).get("audience_source") == "editor"}
                scene.venue = {**(scene.venue or {}), **venue_for(obj, list(chosen), transform, plan_file=plans[0].name), **editor}
        known = len(scene.notes)
        report = build_outputs(scene, venue, out, name, title=scene.name)
        # Ostrzeżenia dopisane przy budowie (np. pominięta grafika) — opis sceny z CRM to nie ostrzeżenie.
        notes += scene.notes[known:]
    # Ścieżki modeli w zapisanej scenie — jak w paczce, nie z katalogu tymczasowego.
    saved = json.loads((out / f"{name}_scena.json").read_text(encoding="utf-8"))
    for key, entry in saved.get("catalog", {}).items():
        if entry.get("model_glb"):
            entry["model_glb"] = f"modele/{Path(entry['model_glb']).name}"
    for item in saved.get("items", []):
        if isinstance((item.get("params") or {}).get("image"), str):
            item["params"]["image"] = f"grafika/{Path(item['params']['image']).name}"
        floor = (item.get("params") or {}).get("floor")
        if isinstance(floor, dict) and isinstance(floor.get("image"), str):
            floor["image"] = f"grafika/{Path(floor['image']).name}"
    venue_floor = (saved.get("venue") or {}).get("floor")
    if isinstance(venue_floor, dict) and isinstance(venue_floor.get("image"), str):
        venue_floor["image"] = f"grafika/{Path(venue_floor['image']).name}"
    for zone in (saved.get("venue") or {}).get("floor_zones") or []:
        zone_floor = zone.get("floor") if isinstance(zone, dict) else None
        if isinstance(zone_floor, dict) and isinstance(zone_floor.get("image"), str):
            zone_floor["image"] = f"grafika/{Path(zone_floor['image']).name}"
    (out / f"{name}_scena.json").write_text(json.dumps(saved, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    files = {
        "capture_mvr": f"{name}_capture.mvr",
        "capture_mvr_glb": f"{name}_capture_glb.mvr",
        "mapp3d": f"{name}_mapp3d.mapp",
        "mapp3d_dxf": f"{name}_mapp3d.dxf",
        "mapp3d_glosniki": f"{name}_mapp3d_glosniki.csv",
        "web_glb": f"{name}_web.glb",
        "rzut_png": f"{name}_rzut.png",
        "scena": f"{name}_scena.json",
    }
    files = {key: file for key, file in files.items() if (out / file).is_file()}
    if "web_glb" in files:
        files.update(render_views(out / files["web_glb"], out, name, (scene.venue or {}).get("floor")))
    # Kopie ze znakiem wodnym (adres strony czcionką marki i logo marki) dla linku klienta; pliki zespołu bez znaku.
    for key in [k for k in files if k in WATERMARKED or k.startswith("obrot_")]:
        target = f"{name}_{key}_znak.jpg"
        watermark(out / files[key], out / target, mark_text, mark_logo, mark_font)
        files[f"{key}_znak"] = target
    summary = {
        "scena": scene.name,
        "pliki": files,
        "mapp3d": report.get("mapp3d", {}).get("projekt"),
        "magazyn": report.get("magazyn"),
        "sale_laczone": report.get("sale_laczone"),
        "ostrzezenia": notes + list((report.get("sala") or {}).get("ostrzezenia") or []),
    }
    (out / f"{name}_paczka.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2, default=str) + "\n",
                                             encoding="utf-8")
    return summary
