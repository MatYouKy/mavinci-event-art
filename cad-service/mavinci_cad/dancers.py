"""Bawiący się goście (u559, rodzaj ``dancers``) — parkiet z osobami jak ``visualizationDancers.ts`` w CRM i
``VisualizationDancers.swift`` na Macu. Układ osób (pary, grupy, solo, wzrost, postawy, kolory) liczy CRM i przysyła gotową
listę ``people``: ``[x, y, kierunek °, wzrost m, "m" / "f", postawa, sukienka 0 / 1, kolor]`` w układzie elementu (x wzdłuż
``length``, y w poprzek ``width``, środek parkietu w (0, 0)). Tu tylko sprawdzenie i siatki: obrys parkietu na podłodze (pasy 3 cm,
wysokość 6 mm) i postacie z ``people.dancer_parts`` w skali wzrostu (siatka postawy wspólna dla postawy, postaci, sukienki i koloru,
kopia w skali wzrostu — macierz części bez skali).
"""

from __future__ import annotations

import math
import re
from functools import lru_cache

import trimesh

from . import people
from .structures import to_mesh

COUNT = (1, 600)
SIZE = (1.0, 40.0)
BORDER = {"width": 0.03, "height": 0.006, "color": "#d3bb73"}
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def _number(value, name: str, what: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{name}: {what} musi być liczbą.")
    return float(value)


def check_spec(p: dict, name: str = "Bawiący się goście") -> dict:
    """Parkiet i lista osób z CRM (``params`` elementu ``dancers``) — sprawdzone; błąd — ``ValueError``."""
    length = _number(p.get("length"), name, "length")
    width = _number(p.get("width"), name, "width")
    for value, what in ((length, "długość"), (width, "szerokość")):
        if not SIZE[0] <= value <= SIZE[1]:
            raise ValueError(f"{name}: {what} parkietu od {SIZE[0]:g} do {SIZE[1]:g} m.")
    rows = p.get("people", [])
    if not isinstance(rows, list) or len(rows) > COUNT[1]:
        raise ValueError(f"{name}: people — lista najwyżej {COUNT[1]} osób.")
    out = []
    for i, row in enumerate(rows):
        if not isinstance(row, (list, tuple)) or len(row) != 8:
            raise ValueError(f"{name}: osoba {i + 1} — [x, y, kierunek, wzrost, postać, postawa, sukienka, kolor].")
        x, y, yaw, height = (_number(v, name, f"osoba {i + 1}") for v in row[:4])
        body, pose, dress, color = row[4:]
        if abs(x) > length / 2 + 0.5 or abs(y) > width / 2 + 0.5:
            raise ValueError(f"{name}: osoba {i + 1} poza parkietem.")
        if not people.HEIGHT[0] <= height <= people.HEIGHT[1]:
            raise ValueError(f"{name}: wzrost od {people.HEIGHT[0]:g} do {people.HEIGHT[1]:g} m.")
        if body not in ("m", "f"):
            raise ValueError(f"{name}: postać osoby {i + 1} — 'm' albo 'f'.")
        if pose not in people.DANCE_POSES:
            raise ValueError(f"{name}: nieznana postawa osoby {i + 1}.")
        if dress not in (0, 1) or isinstance(dress, bool):
            raise ValueError(f"{name}: sukienka osoby {i + 1} — 0 albo 1.")
        if not isinstance(color, str) or not _HEX.match(color):
            raise ValueError(f"{name}: kolor osoby {i + 1} w zapisie #rrggbb.")
        out.append({"x": x, "y": y, "yaw": yaw % 360.0, "height": height, "body": "female" if body == "f" else "male", "pose": pose,
                    "dress": dress == 1 and body == "f", "color": color.lower()})
    return {"length": length, "width": width, "people": out}


def border_parts(length: float, width: float):
    """Obrys parkietu na podłodze (cztery pasy) — jak w CRM (``sceneItemSolids``, rodzaj ``dancers``)."""
    w, h = BORDER["width"], BORDER["height"]
    boxes = (
        ((0.0, (width - w) / 2), (length, w)), ((0.0, -(width - w) / 2), (length, w)),
        (((length - w) / 2, 0.0), (w, width - 2 * w)), ((-(length - w) / 2, 0.0), (w, width - 2 * w)),
    )
    return [trimesh.creation.box(extents=(sx, sy, h), transform=trimesh.transformations.translation_matrix((cx, cy, h / 2)))
            for (cx, cy), (sx, sy) in boxes]


def border_mesh(length: float, width: float) -> trimesh.Trimesh:
    mesh = trimesh.util.concatenate(border_parts(length, width))
    rgba = [int(BORDER["color"][k:k + 2], 16) for k in (1, 3, 5)] + [255]
    mesh.visual.face_colors = rgba
    return mesh


@lru_cache(maxsize=64)
def _figure_mesh(pose: str, body: str, dress: bool, color: str) -> trimesh.Trimesh:
    return to_mesh(people.dancer_parts(pose, body, dress, color))


def person_mesh(d: dict) -> trimesh.Trimesh:
    """Postać osoby z listy w skali wzrostu (siatka 178 cm), stopy na z = 0, przodem w +x."""
    mesh = _figure_mesh(d["pose"], d["body"], bool(d["dress"]), d["color"]).copy()
    mesh.apply_scale(d["height"] / people.BASE)
    return mesh


__all__ = ["COUNT", "SIZE", "BORDER", "check_spec", "border_parts", "border_mesh", "person_mesh"]
