"""Meble sceniczne i parawany (u471, rodzaj ``furniture``) — te same liczby i bryły co ``visualizationFurniture.ts`` w CRM
i ``VisualizationFurniture.swift`` na Macu: sofa (2- albo 3-osobowa), fotel, krzesło, krzesło reżyserskie, hoker barowy składany
i parawan (rama z tkaniną jak Vonyx DJ Screen, pikowany albo trzcinowy). Bryła przodem w +x, środek w (0, 0), podłoga w z = 0.

Wymiary i ustawienia przychodzą z CRM już rozstrzygnięte (``w``, ``d``, ``h`` — z karty albo typowe; ``seats``, ``color``,
``style``, ``panels``, ``fold``, ``thickness``); tu tylko sprawdzenie zakresów i budowa siatki.
"""

from __future__ import annotations

import math
import re

import trimesh

from .structures import _Pieces, to_mesh

TYPES = ("sofa", "armchair", "chair", "director", "bar_stool", "screen")
STYLES = ("frame", "quilted", "reed")

FURNITURE = {
    "metal": "#1c1c1e",
    "legs": "#2b2622",
    "sofa": {"seat": 0.65, "arm": 0.16, "d": 0.88, "h": 0.8, "legs": 0.1, "base": 0.36, "seat_top": 0.45, "arm_top": 0.63, "back": 0.2,
             "recline": 12.0},
    "armchair": {"arm": 0.17},
    "chair": {"seat": 0.46},
    "director": {"seat": 0.53, "arm": 0.76},
    "bar_stool": {"seat": 0.77, "tube": 0.011, "footrest": 0.3},
    "screen": {
        "panels": (2, 12), "fold": (0.0, 80.0),
        "frame": {"tube": 0.0125, "foot": 0.14},
        "quilted": {"tuft": 0.15},
        "reed": {"strip": 0.012, "shade": 0.82},
    },
}

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def shade(color: str, k: float) -> str:
    """Kolor przyciemniony (kanały × ``k``, zaokrąglone jak ``Math.round`` w CRM)."""
    c = [math.floor(int(color[i:i + 2], 16) * k + 0.5) for i in (1, 3, 5)]
    return "#" + "".join(f"{min(255, max(0, v)):02x}" for v in c)


def screen_hinges(w: float, panels: int, fold: float) -> list[tuple[float, float]]:
    """Zawiasy parawanu (x, y) od lewej do prawej, środek obrysu w (0, 0) — jak ``screenHinges`` w CRM."""
    pw = w / panels
    a = math.radians(fold)
    pts = [(0.0, 0.0)]
    for k in range(panels):
        s = 1 if k % 2 == 0 else -1
        x, y = pts[k]
        pts.append((x + s * math.sin(a) * pw, y + math.cos(a) * pw))
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    return [(x - cx, y - cy) for x, y in pts]


def check_spec(p: dict, name: str = "Mebel") -> dict:
    """Ustawienia mebla z CRM (``params`` elementu ``furniture``) — sprawdzone; błąd — ``ValueError``."""
    kind = p.get("type")
    if kind not in TYPES:
        raise ValueError(f"{name}: type musi być jednym z {', '.join(TYPES)}.")

    def number(key, lo, hi):
        try:
            v = float(p.get(key))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{name}: {key} musi być liczbą.") from exc
        if not math.isfinite(v) or not lo <= v <= hi:
            raise ValueError(f"{name}: {key} od {lo:g} do {hi:g}.")
        return v

    color = p.get("color")
    if not isinstance(color, str) or not _HEX.match(color):
        raise ValueError(f"{name}: color musi być w zapisie #rrggbb.")
    style = p.get("style", "frame")
    if style not in STYLES:
        raise ValueError(f"{name}: style musi być 'frame', 'quilted' albo 'reed'.")
    spec = {"type": kind, "w": number("w", 0.2, 12.0), "d": number("d", 0.0, 12.0), "h": number("h", 0.2, 3.0),
            "seats": int(number("seats", 1, 3)), "color": color.lower(), "style": style, "panels": int(number("panels", 1, 60)),
            "fold": number("fold", 0.0, 80.0), "thickness": number("thickness", 0.0, 0.06)}
    if kind == "screen" and spec["panels"] < 2:
        raise ValueError(f"{name}: parawan ma co najmniej 2 panele.")
    return spec


def _rect(x0: float, x1: float, y0: float, y1: float, cut: float):
    c = min(cut, (x1 - x0) / 3, (y1 - y0) / 3)
    return [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)]


def _sofa(parts: _Pieces, s: dict) -> None:
    S = FURNITURE["sofa"]
    arm = FURNITURE["armchair"]["arm"] if s["type"] == "armchair" else S["arm"]
    fabric = parts.of(s["color"])
    legs = parts.of(FURNITURE["legs"])
    hw, hd = s["w"] / 2, s["d"] / 2
    inner = hw - arm
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        c = (sx * (hd - 0.06), sy * (hw - 0.06))
        legs.frustum((c[0], c[1], 0.0), (c[0], c[1], S["legs"]), 0.022, 0.018, 12, True)
    fabric.prism_z(_rect(-hd, hd, -inner, inner, 0.02), S["legs"], S["base"])
    for side in (-1, 1):
        y0, y1 = (-hw, -inner) if side < 0 else (inner, hw)
        fabric.box(-hd, hd, y0, y1, S["legs"], S["arm_top"] - arm / 2)
        fabric.frustum((-hd, (y0 + y1) / 2, S["arm_top"] - arm / 2), (hd, (y0 + y1) / 2, S["arm_top"] - arm / 2), arm / 2, arm / 2, 16, True)
    fabric.box(-hd, -hd + S["back"], -inner, inner, S["legs"], s["h"] - S["back"] / 2)
    fabric.frustum((-hd + S["back"] / 2, -inner, s["h"] - S["back"] / 2), (-hd + S["back"] / 2, inner, s["h"] - S["back"] / 2),
                   S["back"] / 2, S["back"] / 2, 16, True)
    n = 1 if s["type"] == "armchair" else s["seats"]
    cw = 2 * inner / n
    for k in range(n):
        y0 = -inner + k * cw + 0.006
        y1 = y0 + cw - 0.012
        fabric.prism_z(_rect(-hd + S["back"], hd - 0.01, y0, y1, 0.04), S["base"], S["seat_top"])
        mark = parts.mark()
        fabric.prism_z(_rect(-hd + S["back"], -hd + S["back"] + 0.15, y0, y1, 0.04), S["seat_top"], s["h"] - 0.04)
        parts.rotate_since(mark, (-hd + S["back"] + 0.15, 0.0, S["seat_top"]), (0.0, 1.0, 0.0), math.radians(-S["recline"]))


def _chair(parts: _Pieces, s: dict) -> None:
    frame = parts.of(FURNITURE["metal"])
    pad = parts.of(s["color"])
    hw, hd = s["w"] / 2, s["d"] / 2
    seat = min(FURNITURE["chair"]["seat"], 0.52 * s["h"])
    t = 0.0125
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        x, y = sx * (hd - 0.03), sy * (hw - 0.03)
        frame.box(x - t, x + t, y - t, y + t, 0.0, s["h"] if sx < 0 else seat - 0.04)
    pad.prism_z(_rect(-hd, hd, -hw, hw, 0.03), seat - 0.04, seat)
    pad.box(-hd + 0.03 - t, -hd + 0.03 + t, -hw + 0.03, hw - 0.03, seat + 0.2, s["h"] - 0.01)


def _director(parts: _Pieces, s: dict) -> None:
    D = FURNITURE["director"]
    frame = parts.of(FURNITURE["metal"])
    canvas = parts.of(s["color"])
    hw, hd = s["w"] / 2, s["d"] / 2
    seat, arm_h = D["seat"] * s["h"], D["arm"] * s["h"]
    t = 0.015
    for sy in (-1, 1):
        y = sy * (hw - 0.02)
        frame.box(hd - 0.03 - t, hd - 0.03 + t, y - t, y + t, 0.0, arm_h)
        frame.box(-hd + 0.03 - t, -hd + 0.03 + t, y - t, y + t, 0.0, s["h"])
        frame.box(-hd + 0.03, hd - 0.03, y - t, y + t, seat - 0.03, seat)
        frame.box(-hd + 0.01, hd + 0.02, y - 0.025, y + 0.025, arm_h, arm_h + 0.02)
    for x in (hd - 0.03, -hd + 0.03):
        frame.beam((x, -(hw - 0.04), 0.04), (x, hw - 0.04, seat - 0.04), 0.012, 0.012, (1.0, 0.0, 0.0))
        frame.beam((x, hw - 0.04, 0.04), (x, -(hw - 0.04), seat - 0.04), 0.012, 0.012, (1.0, 0.0, 0.0))
    canvas.box(-hd + 0.03, hd - 0.03, -(hw - 0.035), hw - 0.035, seat - 0.012, seat - 0.004)
    canvas.box(-hd + 0.03 + t, -hd + 0.03 + t + 0.008, -(hw - 0.02), hw - 0.02, 0.7 * s["h"], s["h"] - 0.03)


def _bar_stool(parts: _Pieces, s: dict) -> None:
    B = FURNITURE["bar_stool"]
    metal = parts.of(FURNITURE["metal"])
    pad = parts.of(s["color"])
    hw, hd, h = s["w"] / 2, s["d"] / 2, s["h"]
    seat = B["seat"] * h
    r = B["tube"]
    a0, a1 = (hd - 0.02, r), (-hd + 0.05, h - 0.02)
    b0, b1 = (-hd + 0.02, r), (hd - 0.04, seat - 0.03)

    def ax(z):
        return a0[0] + (z - a0[1]) / (a1[1] - a0[1]) * (a1[0] - a0[0])

    ys = (-(hw - 0.03), hw - 0.03)
    for y in ys:
        metal.frustum((a0[0], y, a0[1]), (a1[0], y, a1[1]), r, r, 10, True)
        metal.frustum((b0[0], y, b0[1]), (b1[0], y, b1[1]), r, r, 10, True)
    metal.frustum((a0[0], ys[0], 0.02), (a0[0], ys[1], 0.02), r, r, 10, True)
    metal.frustum((b0[0], ys[0], 0.02), (b0[0], ys[1], 0.02), r, r, 10, True)
    metal.frustum((ax(B["footrest"]), ys[0], B["footrest"]), (ax(B["footrest"]), ys[1], B["footrest"]), r, r, 10, True)
    metal.frustum((b1[0], ys[0], b1[1]), (b1[0], ys[1], b1[1]), r, r, 10, True)
    pad.prism_z(_rect(-hd + 0.02, hd - 0.02, -(hw - 0.01), hw - 0.01, 0.03), seat - 0.03, seat + 0.02)
    xb = ax(0.9 * h)
    pad.box(xb + 0.012, xb + 0.052, -(hw - 0.03), hw - 0.03, 0.8 * h, h - 0.005)


def _screen(parts: _Pieces, s: dict) -> None:
    S = FURNITURE["screen"]
    pts = screen_hinges(s["w"], s["panels"], s["fold"])
    pw = s["w"] / s["panels"]
    H, T = s["h"], s["thickness"]

    def panel(k):
        (x0, y0), (x1, y1) = pts[k], pts[k + 1]
        u = ((x1 - x0) / pw, (y1 - y0) / pw, 0.0)
        n = (u[1], -u[0], 0.0)

        def at(sv, z, off=0.0):
            return (x0 + u[0] * sv + n[0] * off, y0 + u[1] * sv + n[1] * off, z)

        return u, n, at

    if s["style"] == "frame":
        F = S["frame"]
        fabric = parts.of(s["color"])
        metal = parts.of(FURNITURE["metal"])
        r = F["tube"]
        for k in range(s["panels"]):
            u, _, at = panel(k)
            for sv in (r, pw - r):
                metal.frustum(at(sv, 0.024), at(sv, H), r, r, 10, True)
                metal.beam(at(sv, 0.012, -F["foot"]), at(sv, 0.012, F["foot"]), 0.012, 0.012, (0.0, 0.0, 1.0))
            metal.frustum(at(r, H - r), at(pw - r, H - r), r, r, 10, True)
            metal.frustum(at(r, 0.024 + r), at(pw - r, 0.024 + r), r, r, 10, True)
            fabric.beam(at(pw / 2, 0.024 + 2 * r), at(pw / 2, H - 2 * r), pw / 2 - 2 * r, 0.002, u)
        return
    if s["style"] == "quilted":
        tuft = S["quilted"]["tuft"]
        fabric = parts.of(s["color"])
        tufts = parts.of(shade(s["color"], 0.8))
        for k in range(s["panels"]):
            u, _, at = panel(k)
            fabric.beam(at(pw / 2, 0.0), at(pw / 2, H), pw / 2 - 0.003, T / 2, u)
            rows = max(1, math.floor((H - 0.1) / tuft))
            cols = max(1, math.floor(pw / tuft))
            for i in range(rows):
                z = 0.05 + (i + 0.5) * ((H - 0.1) / rows)
                shift = 0.0 if i % 2 == 0 else 0.5
                for j in range(cols):
                    sv = (j + 0.5 + shift) * pw / (cols + 0.5)
                    for side in (1, -1):
                        tufts.frustum(at(sv, z, side * (T / 2 - 0.002)), at(sv, z, side * (T / 2 + 0.005)), 0.011, 0.008, 8, True)
        return
    R = S["reed"]
    light = parts.of(s["color"])
    dark = parts.of(shade(s["color"], R["shade"]))
    for k in range(s["panels"]):
        _, n, at = panel(k)
        strips = max(1, math.floor(pw / R["strip"] + 0.5))
        for j in range(strips):
            s0, s1 = j * pw / strips, (j + 1) * pw / strips
            piece = light if j % 2 == 0 else dark
            for side in (1, -1):
                off = side * T / 2
                piece.flat([at(s0, 0.0, off), at(s1, 0.0, off), at(s1, H, off), at(s0, H, off)], (n[0] * side, n[1] * side, 0.0))
        light.flat([at(0.0, H, T / 2), at(pw, H, T / 2), at(pw, H, -T / 2), at(0.0, H, -T / 2)], (0.0, 0.0, 1.0))


def furniture_parts(spec: dict):
    """Części mebla (kolor, wierzchołki trójkątów, normalne) — jak ``furnitureMeshes`` w CRM; ``spec`` z ``check_spec``."""
    parts = _Pieces()
    kind = spec["type"]
    if kind in ("sofa", "armchair"):
        _sofa(parts, spec)
    elif kind == "chair":
        _chair(parts, spec)
    elif kind == "director":
        _director(parts, spec)
    elif kind == "bar_stool":
        _bar_stool(parts, spec)
    else:
        _screen(parts, spec)
    return parts.done()


def furniture_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(furniture_parts(spec))
