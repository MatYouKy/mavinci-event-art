"""Pełny eksport sceny: Capture (MVR), MAPP 3D (projekt .mapp, DXF + CSV), przeglądarka (GLB), rzut (PNG)."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import numpy as np

from .export_glb import export_glb
from .export_mapp import export_mapp
from .export_mvr import export_mvr
from .geometry import expand_scene, venue_parts
from .preview import render_top_view
from .scene import Scene
from .venue import Venue


def inventory_check(scene: Scene, parts) -> list[dict]:
    """Porównuje liczbę użytych sztuk z liczbą sztuk w magazynie CRM."""
    used: Counter = Counter(p.catalog for p in parts if p.catalog)
    rows = []
    for key, n in sorted(used.items()):
        entry = scene.catalog.get(key)
        if entry is None:
            continue
        owned = entry.quantity_owned
        rows.append({
            "sprzet": entry.label(),
            "nazwa_w_crm": entry.name,
            "id_sprzetu": entry.equipment_id,
            "uzyte": n,
            "w_magazynie": owned,
            "wystarczy": owned is None or n <= owned,
        })
    return rows


def build_outputs(scene: Scene, venue: Venue | None, out_dir: str | Path, basename: str, *,
                  glb_variant: bool = True, title: str | None = None, footer: str | None = None,
                  when=None) -> dict:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    parts, geo = expand_scene(scene)
    extra = []
    venue_segments = None
    walls: list[str] = []
    height = float((scene.venue or {}).get("height", 4.0))
    if venue is not None:
        # `venue.layers` — warstwy planu do użycia (np. z PDF bez kreskowania i osi); bez listy — wszystkie.
        venue_segments = venue.scene_segments((scene.venue or {}).get("layers") or None)
        walls = list((scene.venue or {}).get("wall_layers") or (venue.wall_layers() + venue.column_layers()))
        if (scene.venue or {}).get("layers"):
            pts = np.concatenate([seg.reshape(-1, 3) for seg in venue_segments.values()])[:, :2] \
                if venue_segments else np.zeros((1, 2))
            lo, hi = pts.min(axis=0), pts.max(axis=0)
        else:
            lo, hi = venue.bounds()
        vparts, vgeo = venue_parts(venue_segments, walls, height,
                                   (float(lo[0]) - 0.3, float(lo[1]) - 0.3, float(hi[0]) + 0.3, float(hi[1]) + 0.3),
                                   floor_polygons=(scene.venue or {}).get("floor_areas") or None,
                                   floor=(scene.venue or {}).get("floor"),
                                   floor_zones=(scene.venue or {}).get("floor_zones") or None)
        extra.append((vparts, vgeo))

    report: dict = {"scena": scene.name}
    report["capture_mvr"] = export_mvr(scene, parts, geo, out / f"{basename}_capture.mvr",
                                       geometry_format="3ds", extra=extra)
    if glb_variant:
        report["capture_mvr_glb"] = export_mvr(scene, parts, geo, out / f"{basename}_capture_glb.mvr",
                                               geometry_format="glb", extra=extra)
    report["mapp3d"] = export_mapp(scene, parts, geo, venue_segments, walls, height,
                                   out / f"{basename}_mapp3d.dxf", out / f"{basename}_mapp3d_glosniki.csv",
                                   out / f"{basename}_mapp3d.mapp", when=when)
    report["web_glb"] = export_glb([(parts, geo)] + extra, out / f"{basename}_web.glb")
    render_top_view(scene, parts, geo, venue_segments, walls, out / f"{basename}_rzut.png",
                    title=title or scene.name, footer=footer)
    report["rzut_png"] = f"{basename}_rzut.png"
    scene.save(out / f"{basename}_scena.json")
    report["scena_json"] = f"{basename}_scena.json"
    report["magazyn"] = inventory_check(scene, parts)
    if venue is not None:
        report["sala"] = venue.summary()
    if (scene.venue or {}).get("parts"):  # sale łączone (rooms.venue_for)
        report["sale_laczone"] = {"czesci": scene.venue["parts"], "otwarte_sciany": scene.venue.get("open", []),
                                  "zamkniete_sciany": scene.venue.get("closed", []), "uwagi": scene.venue.get("uwagi", [])}
    (out / f"{basename}_raport.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str) + "\n",
                                                 encoding="utf-8")
    return report
