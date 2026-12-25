"""Scenografia (u523, rodzaj ``scenery``) — te same liczby i bryły co ``visualizationScenery.ts`` w CRM
i ``VisualizationScenery.swift`` na Macu: płyty wycinane według projektu 2D — scenografia Gatsby (Art Deco) wokół ekranu:
bok B1 (110 × 300 cm), bok B2 (110 × 300 cm z łukiem w górnym narożniku), bok B3 (110 × 215,18 cm z tym samym łukiem) i góra
nad ekranem (280 cm: 139,46 cm o wysokości 70 cm, dalej 50,27 cm), od u524 także dekor stojący „wnęka” (211,24 × 220 cm: czarne
skrzydła z tyłu, złote pasy, czarny środek z przodu — trzy warstwy płyt). Łuk — krzywa Béziera 109,84 × 84,72 cm z ramionami 60,66 cm
(z plików DXF projektu). Lewy i prawy element: łuk w zewnętrznym narożniku, wyższa część góry od środka; nadruk Art Deco (białe
pasy, na B3 też złote) z projektu SCENA-BACKDROP-1.ai — trójkąty w ``data/scenery_prints.json`` (kopia ``sceneryPrints.json``
z CRM) [mm], u od lewej krawędzi patrząc na front, v od dołu.

Spadająca gwiazda (u558, ``falling-star``): gwiazda na ogonie z dwiema podstawami — kształty i liczby w ``falling_star.py``; dwie
warstwy płyt (ogon z tyłu, gwiazda przed nim), rowki na froncie gwiazdy, podstawy prostopadle do ogona; strona — ogon w lewo albo
w prawo. ``scenery_parts(spec, only)`` — też osobno ogon, gwiazda z rowkami i każda podstawa (części z kartą magazynu).

Bryła przodem w +x, środek obrysu w (0, 0), spód w z = 0: płyta grubości ``thickness`` (przód, tył, boki; dekor stojący — płyty
warstw jedna przed drugą), nadruk 2 mm przed frontem. Kształt, strona, grubość, kolory i nadruk przychodzą z CRM już
rozstrzygnięte; tu tylko sprawdzenie i siatka.
"""

from __future__ import annotations

import json
import math
import re
from functools import lru_cache
from pathlib import Path

import trimesh

from . import falling_star
from .structures import _Pieces, to_mesh

# Kształt → (szerokość, wysokość, kolor płyty w projekcie, góra nad ekranem).
PIECES = {
    "gatsby-b1": (1.1, 3.0, "#c9b375", False),
    "gatsby-b2": (1.1, 3.0, "#c9b375", False),
    "gatsby-b3": (1.1, 2.1518, "#404041", False),
    "gatsby-top": (2.8, 0.7, "#58595b", True),
    "gatsby-stand": (2.1124, 2.2, "#1d1d1b", False),
    # Spadająca gwiazda (u558): strona — ogon w lewo albo w prawo.
    falling_star.PIECE: (falling_star.FALLING_STAR["w"], falling_star.FALLING_STAR["h"], falling_star.FALLING_STAR["color"], False),
}
SIDES = ("left", "right")

SCENERY = {
    "corner": {"w": 1.0984, "h": 0.8472, "handle": 0.6066, "segments": 24},
    "top": {"full": 1.3946, "low": 0.5027},
    "thickness": (0.003, 0.3),
    "print_gap": 0.002,
    # Dekor stojący „wnęka” (u524): płyty patrząc na front — y od osi środka, z od podłogi [m], przeciwnie do ruchu wskazówek
    # zegara; warstwa 0 — z tyłu; ``True`` — płyta złota (``accent``). Jak ``SCENERY.stand`` w CRM.
    "stand": {
        "accent": "#d3bb73",
        "layers": 3,
        "panels": (
            (0, False, ((-0.7323, 0.0), (-0.3181, 0.0), (-0.42, 1.253), (-1.0551, 1.0548))),
            (0, False, ((0.3181, 0.0), (0.7324, 0.0), (1.0573, 1.0799), (0.4225, 1.2813))),
            (1, True, ((-0.5266, 0.0), (-0.2286, 0.0), (-0.2286, 1.786), (-0.7714, 1.6017))),
            (1, True, ((0.2286, 0.0), (0.5266, 0.0), (0.7714, 1.6004), (0.2286, 1.7846))),
            (2, False, ((-0.298, 0.0), (0.298, 0.0), (0.5, 2.0), (0.0, 2.2), (-0.5, 2.0))),
        ),
    },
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
    accent = p.get("accent", SCENERY["stand"]["accent"])
    if not isinstance(accent, str) or not _HEX.match(accent):
        raise ValueError(f"{name}: accent w zapisie #rrggbb.")
    printed = p.get("print")
    if not isinstance(printed, bool):
        raise ValueError(f"{name}: print musi być true albo false.")
    w, h, _, top = PIECES[piece]
    return {"piece": piece, "side": side, "thickness": thickness, "color": color.lower(), "accent": accent.lower(),
            "print": printed and piece not in ("gatsby-stand", falling_star.PIECE), "w": w, "h": h, "top": top}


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


def layers(piece: str) -> int:
    """Liczba warstw płyt (dekor stojący — trzy, jedna za drugą; spadająca gwiazda — ogon i gwiazda przed nim)."""
    return SCENERY["stand"]["layers"] if piece == "gatsby-stand" else 2 if piece == falling_star.PIECE else 1


def panels(piece: str, side: str):
    """Płyty w układzie elementu (y w poprzek, z od spodu): (złota, warstwa, wielokąty wypukłe, obrys) — jak ``sceneryPanels``."""
    if piece == "gatsby-stand":
        return [(accent, layer, [list(points)], list(points)) for layer, accent, points in SCENERY["stand"]["panels"]]
    if piece == falling_star.PIECE:
        ring, tris = falling_star.tail(side)
        star = falling_star.star_ring(side)
        centre = (falling_star.y_of(side, falling_star.FALLING_STAR["star"]["center"][0]), falling_star.FALLING_STAR["star"]["center"][1])
        return [(False, 0, tris, ring), (False, 1, [[centre, p, star[(i + 1) % len(star)]] for i, p in enumerate(star)], star)]
    hw = PIECES[piece][0] / 2

    def shift(poly):
        return [(u - hw, v) for u, v in poly]

    return [(False, 0, [shift(poly) for poly in convex_parts(piece, side)], shift(outline(piece, side)))]


@lru_cache(maxsize=1)
def _prints() -> dict:
    return json.loads((Path(__file__).parent / "data" / "scenery_prints.json").read_text("utf-8"))


def print_layers(piece: str, side: str):
    """Nadruk elementu: (kolor, trójkąty u, v w mm) — jak ``sceneryPrint``."""
    return [(layer["color"], layer["tris"]) for layer in _prints().get(piece, {}).get(side, [])]


def _falling_star_extras(parts, spec: dict, front: float, only: str | None) -> None:
    """Spadająca gwiazda (u558, jak ``fallingStarExtras`` w CRM): rowki przed frontem gwiazdy (kolor płyty przyciemniony) i podstawy
    prostopadle do ogona — płyty w płaszczyźnie (x, z) w osi ogona, grubości płyty, w osiach nacięć; ``only`` — ``star`` (same rowki)
    albo ``base0`` / ``base1`` (jedna podstawa)."""
    F = falling_star.FALLING_STAR
    if only in (None, "star"):
        groove = parts.of(falling_star.groove_color(spec["color"]))
        x = front + F["star"]["gap"]
        for quad in falling_star.grooves(spec["side"]):
            groove.flat([(x, y, z) for y, z in quad], (1.0, 0.0, 0.0))
    body = parts.of(spec["color"])
    t = spec["thickness"]
    axis = -t / 2
    ring = falling_star.base_ring()
    for index, u in enumerate(F["base"]["at"]):
        if only not in (None, f"base{index}"):
            continue
        y = falling_star.y_of(spec["side"], u)
        y0 = y - t / 2
        y1 = y + t / 2
        body.flat([(axis + bx, y1, z) for bx, z in ring], (0.0, 1.0, 0.0))
        body.flat([(axis + bx, y0, z) for bx, z in ring], (0.0, -1.0, 0.0))
        for i, a in enumerate(ring):
            b = ring[(i + 1) % len(ring)]
            dx = b[0] - a[0]
            dz = b[1] - a[1]
            length = math.hypot(dx, dz)
            if length < 1e-9:
                continue
            body.flat([(axis + a[0], y0, a[1]), (axis + b[0], y0, b[1]), (axis + b[0], y1, b[1]), (axis + a[0], y1, a[1])],
                      (dz / length, 0.0, -dx / length))


# Części spadającej gwiazdy osobno (u558, ``only``): płyta ogona (warstwa 0), gwiazda z rowkami (warstwa 1), podstawy.
FALLING_STAR_PARTS = ("tail", "star", "base0", "base1")


def scenery_parts(spec: dict, only: str | None = None):
    """Części elementu (kolor, wierzchołki trójkątów, normalne) — jak ``sceneryMeshes`` w CRM; ``spec`` z ``check_spec``; spadająca
    gwiazda (u558) — ``only`` z ``FALLING_STAR_PARTS``: sama ta część (cała bryła — ``None``)."""
    parts = _Pieces()
    t = spec["thickness"]
    count = layers(spec["piece"])
    star = spec["piece"] == falling_star.PIECE

    def at(y, z, x):
        return (x, y, z)

    front = 0.0
    for accent, layer, convex, ring in panels(spec["piece"], spec["side"]):
        x0 = (-count * t) / 2 + layer * t
        x1 = x0 + t
        front = max(front, x1)
        if star and only is not None and only != ("tail", "star")[layer]:
            continue
        body = parts.of(spec["accent"] if accent else spec["color"])
        for poly in convex:
            body.flat([at(y, z, x1) for y, z in poly], (1.0, 0.0, 0.0))
            body.flat([at(y, z, x0) for y, z in poly], (-1.0, 0.0, 0.0))
        for i, a in enumerate(ring):
            b = ring[(i + 1) % len(ring)]
            dy = b[0] - a[0]
            dz = b[1] - a[1]
            length = math.hypot(dy, dz)
            if length < 1e-9:
                continue
            body.flat([at(a[0], a[1], x0), at(b[0], b[1], x0), at(b[0], b[1], x1), at(a[0], a[1], x1)], (0.0, dz / length, -dy / length))
    if star and only != "tail":
        _falling_star_extras(parts, spec, front, only)
    if spec["print"]:
        x = front + SCENERY["print_gap"]
        hw = spec["w"] / 2
        n = (1.0, 0.0, 0.0)
        for color, tr in print_layers(spec["piece"], spec["side"]):
            piece = parts.of(color, "print")
            for k in range(0, len(tr) - 5, 6):
                piece.tri(at(tr[k] / 1000 - hw, tr[k + 1] / 1000, x), at(tr[k + 2] / 1000 - hw, tr[k + 3] / 1000, x),
                          at(tr[k + 4] / 1000 - hw, tr[k + 5] / 1000, x), n, n, n)
    return parts.done()


def scenery_mesh(spec: dict, only: str | None = None) -> trimesh.Trimesh:
    return to_mesh(scenery_parts(spec, only))


__all__ = ["PIECES", "SIDES", "SCENERY", "FALLING_STAR_PARTS", "check_spec", "outline", "convex_parts", "layers", "panels", "print_layers",
           "scenery_parts", "scenery_mesh"]
