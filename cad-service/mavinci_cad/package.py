"""Paczka wizualizacji z CRM → pliki dla magazynu i klienta (Capture, MAPP 3D, GLB, rzut PNG).

Paczka to ZIP:

* ``scena.json`` — scena (format ``mavinci-wizualizator``); w katalogu ``model_glb`` może wskazywać plik
  z paczki (``modele/<klucz>.glb`` — model 3D z karty sprzętu);
* ``rzut.dxf`` / ``rzut.dwg`` / ``rzut.pdf`` — rzut obiektu (opcjonalnie); gdy scena wybiera części sal
  (``venue.parts``), a rzut ma warstwę ``CZESCI_SAL`` — sale łączone liczone od nowa (``rooms.venue_for``).

Wynik jak ``build.build_outputs``: MVR dla Capture (3DS i wariant GLB), projekt MAPP 3D z rysunkiem i tabelą
głośników, GLB dla przeglądarki, rzut PNG i scena JSON.
"""

from __future__ import annotations

import json
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

from .build import build_outputs
from .plans import PLAN_FORMATS, plan_to_dxf
from .rooms import load_object, venue_for
from .scene import Scene
from .venue import VenueTransform

MAX_FILES = 400
MAX_BYTES = 1024 * 1024 * 1024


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
        scene = Scene.from_json(json.loads(scene_file.read_text(encoding="utf-8")))
        root = work.resolve()
        for entry in scene.catalog.values():
            if entry.model_glb:
                model = (work / entry.model_glb).resolve()
                if root not in model.parents or not model.is_file():
                    raise ValueError(f"{entry.name}: brak modelu 3D {entry.model_glb} w paczce.")
                entry.model_glb = str(model)
        plans = sorted(p for p in work.iterdir() if p.is_file() and p.stem == "rzut" and p.suffix.lower() in PLAN_FORMATS)
        venue, notes = None, []
        if plans:
            transform = VenueTransform.from_json((scene.venue or {}).get("transform"))
            dxf, venue, notes = plan_to_dxf(plans[0], Path(tmp))
            venue.transform = transform
            chosen = (scene.venue or {}).get("parts")
            if chosen:
                obj = load_object(dxf)
                scene.venue = {**(scene.venue or {}), **venue_for(obj, list(chosen), transform, plan_file=plans[0].name)}
        report = build_outputs(scene, venue, out, name, title=scene.name)
    # Ścieżki modeli w zapisanej scenie — jak w paczce, nie z katalogu tymczasowego.
    saved = json.loads((out / f"{name}_scena.json").read_text(encoding="utf-8"))
    for key, entry in saved.get("catalog", {}).items():
        if entry.get("model_glb"):
            entry["model_glb"] = f"modele/{Path(entry['model_glb']).name}"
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
