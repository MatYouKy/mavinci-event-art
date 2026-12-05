"""Kontrola wygenerowanych plików (MVR, DXF i projekt dla MAPP 3D, GLB)."""

from __future__ import annotations

import io
import zipfile
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET

import trimesh

from .export_3ds import read_3ds
from .export_mapp import validate_mapp_dxf
from .export_mapp_project import validate_mapp_project

GEOMETRY_TAGS = ("SceneObject", "Truss", "Support", "VideoScreen", "Projector", "Fixture", "GroupObject")


def validate_mvr(path: str | Path) -> dict:
    problems: list[str] = []
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        bad = [n for n in names if "/" in n or "\\" in n]
        if bad:
            problems.append(f"Pliki w podkatalogach: {bad[:3]}")
        lower = Counter(n.lower() for n in names)
        if any(v > 1 for v in lower.values()):
            problems.append("Nazwy plików różnią się tylko wielkością liter.")
        if "GeneralSceneDescription.xml" not in names:
            return {"poprawny": False, "problemy": ["Brak GeneralSceneDescription.xml"]}
        root = ET.fromstring(z.read("GeneralSceneDescription.xml"))
        version = f"{root.get('verMajor')}.{root.get('verMinor')}"
        referenced: set[str] = set()
        for el in root.iter("Geometry3D"):
            referenced.add(el.get("fileName"))
        for el in root.iter("GDTFSpec"):
            referenced.add(el.text)
        missing = sorted(r for r in referenced if r not in names)
        if missing:
            problems.append(f"Brak plików: {missing[:5]}")
        scene_el = root.find("Scene")
        uuids = [el.get("uuid") for el in (scene_el.iter() if scene_el is not None else []) if el.get("uuid")]
        dup = [u for u, n in Counter(uuids).items() if n > 1]
        if dup:
            problems.append(f"Powtórzone UUID: {dup[:3]}")
        symdefs = {el.get("uuid") for el in root.iter("Symdef")}
        broken = [el.get("symdef") for el in root.iter("Symbol") if el.get("symdef") not in symdefs]
        if broken:
            problems.append(f"Symbol wskazuje nieistniejący Symdef: {broken[:3]}")
        geometry_ok = 0
        for name in sorted(r for r in referenced if r and r in names):
            data = z.read(name)
            try:
                if name.endswith(".3ds"):
                    meshes = read_3ds(data)
                    if not meshes or any(len(m["faces"]) == 0 for m in meshes):
                        raise ValueError("pusta siatka")
                    for m in meshes:
                        if int(m["faces"].max()) >= len(m["vertices"]):
                            raise ValueError("indeks ściany poza listą wierzchołków")
                elif name.endswith(".glb"):
                    loaded = trimesh.load(io.BytesIO(data), file_type="glb", force="scene")
                    if not len(loaded.geometry):
                        raise ValueError("pusty GLB")
                elif name.endswith(".gdtf"):
                    with zipfile.ZipFile(io.BytesIO(data)) as g:
                        ET.fromstring(g.read("description.xml"))
                geometry_ok += 1
            except Exception as exc:  # noqa: BLE001
                problems.append(f"{name}: {exc}")
        layers = {}
        for layer in root.iter("Layer"):
            child_list = layer.find("ChildList")
            layers[layer.get("name")] = Counter(c.tag for c in (list(child_list) if child_list is not None else []))
    report = {
        "wersja_mvr": version,
        "warstwy": {k: dict(v) for k, v in layers.items()},
        "obiekty": sum(sum(v.values()) for v in layers.values()),
        "pliki_sprawdzone": geometry_ok,
        "problemy": problems,
        "poprawny": not problems,
    }
    report["pymvr"] = _pymvr_check(path)
    if report["pymvr"].get("blad"):
        report["poprawny"] = False
    return report


def _pymvr_check(path) -> dict:
    """Niezależny odczyt biblioteką pymvr (MIT, używana m.in. przez dodatek MVR do Blendera)."""
    try:
        import pymvr  # type: ignore
    except ImportError:
        return {"pominieto": "brak pakietu pymvr"}
    try:
        with pymvr.GeneralSceneDescription(str(path)) as mvr:
            counts: Counter = Counter()
            for layer in mvr.scene.layers:
                cl = layer.child_list
                if cl is None:
                    continue
                counts["Fixture"] += len(cl.fixtures)
                counts["SceneObject"] += len(cl.scene_objects)
                counts["Truss"] += len(cl.trusses)
            symdefs = len(mvr.scene.aux_data.symdefs) if mvr.scene.aux_data else 0
            return {"wersja": f"{mvr.version_major}.{mvr.version_minor}", "warstwy": len(mvr.scene.layers),
                    "obiekty": dict(counts), "symdef": symdefs}
    except Exception as exc:  # noqa: BLE001
        return {"blad": str(exc)}


def validate_glb(path: str | Path) -> dict:
    loaded = trimesh.load(str(path), force="scene")
    lo, hi = loaded.bounds
    return {"wezly": len(loaded.graph.nodes_geometry), "bryly": len(loaded.geometry),
            "zakres_xyz_m": [round(float(v), 3) for v in (hi - lo)], "wysokosc_os_y_m": round(float(hi[1] - lo[1]), 3)}


def validate_file(path: str | Path) -> dict:
    path = Path(path)
    suffix = path.suffix.lower()
    if suffix == ".mvr":
        return validate_mvr(path)
    if suffix == ".dxf":
        return validate_mapp_dxf(path)
    if suffix == ".glb":
        return validate_glb(path)
    if suffix == ".mapp":
        return validate_mapp_project(path)
    raise ValueError("Sprawdzam pliki .mvr, .dxf, .mapp i .glb.")
