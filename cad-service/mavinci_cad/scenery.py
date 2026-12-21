"""Scenografia (u523, rodzaj ``scenery``) — te same liczby i bryły co ``visualizationScenery.ts`` w CRM
i ``VisualizationScenery.swift`` na Macu: płyty wycinane według projektu 2D — scenografia Gatsby (Art Deco) wokół ekranu:
bok B1 (110 × 300 cm), bok B2 (110 × 300 cm z łukiem w górnym narożniku), bok B3 (110 × 215,18 cm z tym samym łukiem) i góra
nad ekranem (280 cm: 139,46 cm o wysokości 70 cm, dalej 50,27 cm). Łuk — krzywa Béziera 109,84 × 84,72 cm z ramionami 60,66 cm
(z plików DXF projektu). Lewy i prawy element: łuk w zewnętrznym narożniku, wyższa część góry od środka; nadruk Art Deco (białe
pasy, na B3 też złote) z projektu SCENA-BACKDROP-1.ai — trójkąty w ``data/scenery_prints.json`` (kopia ``sceneryPrints.json``
z CRM) [mm], u od lewej krawędzi patrząc na front, v od dołu.

Bryła przodem w +x, środek obrysu w (0, 0), spód w z = 0: płyta grubości ``thickness`` (przód, tył, boki), nadruk 2 mm przed
frontem. Kształt, strona, grubość, kolor płyty i nadruk przychodzą z CRM już rozstrzygnięte; tu tylko sprawdzenie i siatka.
"""

from __future__ import annotations

import json
import math
import re
from functools import lru_cache
from pathlib import Path

import trimesh

from .structures import _Pieces, to_mesh

# Kształt → (szerokość, wysokość, kolor płyty w projekcie, góra nad ekranem).
PIECES = {
    "gatsby-b1": (1.1, 3.0, "#c9b375", False),
    "gatsby-b2": (1.1, 3.0, "#c9b375", False),
    "gatsby-b3": (1.1, 2.1518, "#404041", False),
    "gatsby-top": (2.8, 0.7, "#58595b", True),
}
SIDES = ("left", "right")

SCENERY = {
    "corner": {"w": 1.0984, "h": 0.8472, "handle": 0.6066, "segments": 24},
    "top": {"full": 1.3946, "low": 0.5027},
    "thickness": (0.003, 0.3),
    "print_gap": 0.002,
}

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def check_spec(p: dict, name: str = "Scenografia") -> dict:
    """Ustawienia elementu scenografii z CRM (``params`` elementu ``scenery``) — sprawdzone; błąd — ``ValueError``."""
    piece = p.get("piece")
    if piece not in PIECES:
        raise ValueError(f"{name}: piece musi być jednym z {', '.join(PIECES)}.")
    side = p.get("side")
    if side not in SIDES:
        raise ValueError(f"{name}: side musi być 'left' albo 'right'.")
    try:
        thickness = float(p.get("thickness"))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name}: thickness musi być liczbą.") from exc
    lo, hi = SCENERY["thickness"]
    if not math.isfinite(thickness) or not lo <= thickness <= hi:
        raise ValueError(f"{name}: thickness od {lo:g} do {hi:g} m.")
    color = p.get("color")
    if not isinstance(color, str) or not _HEX.match(color):
        raise ValueError(f"{name}: color w zapisie #rrggbb.")
    printed = p.get("print")
    if not isinstance(printed, bool):
        raise ValueError(f"{name}: print musi być true albo false.")
    w, h, _, top = PIECES[piece]
    return {"piece": piece, "side": side, "thickness": thickness, "color": color.lower(), "print": printed, "w": w, "h": h, "top": top}


def _bezier(p0, p1, p2, p3, n: int):
    out = []
    for k in range(1, n + 1):
        t = k / n
        s = 1 - t
        a = s * s * s
        b = 3 * s * s * t
        c = 3 * s * t * t
        d = t * t * t
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return out


def outline(piece: str, side: str):
    """Obrys patrząc na front [m] (u od lewej krawędzi, v od dołu, przeciwnie do ruchu wskazówek zegara) — jak ``sceneryOutline``."""
    C = SCENERY["corner"]
    W, H, _, _ = PIECES[piece]
    if piece == "gatsby-b2":
        p0 = (W, H - C["h"])
        p3 = (W - C["w"], H)
        ring = [(0.0, 0.0), (W, 0.0), p0, *_bezier(p0, (W, H - C["h"] + C["handle"]), (W - C["w"] + C["handle"], H), p3, C["segments"]), (0.0, H)]
    elif piece == "gatsby-b3":
        p0 = (C["w"], H)
        p3 = (0.0, H - C["h"])
        ring = [(0.0, 0.0), (W, 0.0), (W, H), p0, *_bezier(p0, (C["w"] - C["handle"], H), (0.0, H - C["h"] + C["handle"]), p3, C["segments"])]
    elif piece == "gatsby-top":
        T = SCENERY["top"]
        ring = [(0.0, 0.0), (W, 0.0), (W, H), (W - T["full"], H), (W - T["full"], T["low"]), (0.0, T["low"])]
    else:
        ring = [(0.0, 0.0), (W, 0.0), (W, H), (0.0, H)]
    mirrored = (piece == "gatsby-b2" and side == "left") or (piece not in ("gatsby-b1", "gatsby-b2") and side == "right")
    return [(W - u, v) for u, v in reversed(ring)] if mirrored else ring


def convex_parts(piece: str, side: str):
    """Obrys jako wielokąty wypukłe (przód i tył płyty): góra — dwa prostokąty, reszta — cały obrys."""
    if piece != "gatsby-top":
        return [outline(piece, side)]
    W, H, _, _ = PIECES[piece]
    T = SCENERY["top"]
    low = (0.0, W - T["full"]) if side == "left" else (T["full"], W)
    full = (W - T["full"], W) if side == "left" else (0.0, T["full"])
    return [
        [(low[0], 0.0), (low[1], 0.0), (low[1], T["low"]), (low[0], T["low"])],
        [(full[0], 0.0), (full[1], 0.0), (full[1], H), (full[0], H)],
    ]


@lru_cache(maxsize=1)
def _prints() -> dict:
    return json.loads((Path(__file__).parent / "data" / "scenery_prints.json").read_text("utf-8"))


def print_layers(piece: str, side: str):
    """Nadruk elementu: (kolor, trójkąty u, v w mm) — jak ``sceneryPrint``."""
    return [(layer["color"], layer["tris"]) for layer in _prints().get(piece, {}).get(side, [])]


def scenery_parts(spec: dict):
    """Części elementu (kolor, wierzchołki trójkątów, normalne) — jak ``sceneryMeshes`` w CRM; ``spec`` z ``check_spec``."""
    parts = _Pieces()
    body = parts.of(spec["color"])
    hw = spec["w"] / 2
    x0 = -spec["thickness"] / 2
    x1 = spec["thickness"] / 2

    def at(u, v, x):
        return (x, u - hw, v)

    for poly in convex_parts(spec["piece"], spec["side"]):
        body.flat([at(u, v, x1) for u, v in poly], (1.0, 0.0, 0.0))
        body.flat([at(u, v, x0) for u, v in poly], (-1.0, 0.0, 0.0))
    ring = outline(spec["piece"], spec["side"])
    for i, a in enumerate(ring):
        b = ring[(i + 1) % len(ring)]
        du = b[0] - a[0]
        dv = b[1] - a[1]
        length = math.hypot(du, dv)
        if length < 1e-9:
            continue
        body.flat([at(a[0], a[1], x0), at(b[0], b[1], x0), at(b[0], b[1], x1), at(a[0], a[1], x1)], (0.0, dv / length, -du / length))
    if spec["print"]:
        x = x1 + SCENERY["print_gap"]
        n = (1.0, 0.0, 0.0)
        for color, t in print_layers(spec["piece"], spec["side"]):
            piece = parts.of(color, "print")
            for k in range(0, len(t) - 5, 6):
                piece.tri(at(t[k] / 1000, t[k + 1] / 1000, x), at(t[k + 2] / 1000, t[k + 3] / 1000, x), at(t[k + 4] / 1000, t[k + 5] / 1000, x), n, n, n)
    return parts.done()


def scenery_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(scenery_parts(spec))


__all__ = ["PIECES", "SIDES", "SCENERY", "check_spec", "outline", "convex_parts", "print_layers", "scenery_parts", "scenery_mesh"]
