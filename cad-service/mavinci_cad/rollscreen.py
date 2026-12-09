"""Ekran projekcyjny zwijany z sufitu (u475, rodzaj ``projection_screen``) — te same bryły i liczby co ``visualizationRollScreen.ts``
w CRM i ``VisualizationRollScreen.swift`` na Macu: kaseta pod sufitem (biała albo czarna) albo maskownica ze szczeliną w suficie,
płótno z czarną ramką (5 cm po bokach i na dole) i czarnym pasem u góry (tyle, ile trzeba do dolnej krawędzi z CRM), biała
powierzchnia obrazu, listwa obciążająca. Punkt montażu (Z elementu) — sufit, środek kasety; X — przód ekranu, w dół Z ujemne.
"""

from __future__ import annotations

import math

import trimesh

from .structures import _Pieces, to_mesh

FORMATS = {"16:9": 16 / 9, "16:10": 16 / 10, "4:3": 4 / 3}
CASINGS = ("white", "black", "ceiling")
ROLL = {
    "width": (1.0, 8.0),
    "bottom": (0.2, 6.0),
    "border": 0.05,
    "min_drop": 0.05,
    "casing": 0.1,
    "cap": 0.08,
    "trim": {"width": 0.07, "thickness": 0.004, "slot": 0.012, "reach": 0.04},
    "bar": {"height": 0.025, "depth": 0.018},
    "fabric": 0.001,
    "colors": {"white": "#efefec", "black": "#1c1c1e", "cap": "#2b2c2f", "border": "#111113", "surface": "#f4f4f1", "slot": "#151516"},
}


def check_spec(p: dict, name: str = "Ekran zwijany") -> dict:
    """Ustawienia ekranu z CRM (``params`` elementu ``projection_screen``) — sprawdzone; błąd — ``ValueError``."""
    out = {}
    for key, label in (("width", "szerokość obrazu"), ("bottom", "dolna krawędź")):
        try:
            value = float(p.get(key))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{name}: {key} musi być liczbą.") from exc
        lo, hi = ROLL[key]
        if not math.isfinite(value) or not lo <= value <= hi:
            raise ValueError(f"{name}: {label} od {lo:g} do {hi:g} m.")
        out[key] = value
    if p.get("format") not in FORMATS:
        raise ValueError(f"{name}: format musi być jednym z {', '.join(FORMATS)}.")
    if p.get("casing", "white") not in CASINGS:
        raise ValueError(f"{name}: casing musi być jednym z {', '.join(CASINGS)}.")
    out.update(format=p["format"], ratio=FORMATS[p["format"]], casing=p.get("casing", "white"), rolled=p.get("rolled") is True)
    return out


def layout(spec: dict, mount: float) -> dict:
    """Układ ekranu zamontowanego na wysokości ``mount`` (jak ``rollScreenLayout`` w CRM); Z względem sufitu."""
    image_w = spec["width"]
    image_h = spec["width"] / spec["ratio"]
    fabric_w = image_w + 2 * ROLL["border"]
    ceiling = spec["casing"] == "ceiling"
    top = -ROLL["trim"]["thickness"] if ceiling else -ROLL["casing"]
    highest = top - ROLL["min_drop"] - image_h - ROLL["border"]
    wanted = spec["bottom"] - mount
    bottom = min(wanted, highest)
    z0 = bottom + ROLL["border"]
    return {
        "image_w": image_w, "image_h": image_h, "fabric_w": fabric_w,
        "length": fabric_w + 2 * ROLL["trim"]["reach"] if ceiling else fabric_w + 2 * ROLL["cap"],
        "depth": ROLL["trim"]["width"] if ceiling else ROLL["casing"],
        "top": top, "bottom": bottom, "z0": z0, "z1": z0 + image_h, "drop": top - (z0 + image_h),
        "fits": wanted <= highest + 1e-9, "lowest": bottom + mount,
    }


def image_rect(spec: dict, mount: float):
    """Biała powierzchnia obrazu w układzie elementu: x frontu, y0, y1, z0, z1 (Z względem sufitu); ``None`` — zwinięty."""
    if spec["rolled"]:
        return None
    L = layout(spec, mount)
    return ROLL["fabric"] / 2 + 0.0004, -L["image_w"] / 2, L["image_w"] / 2, L["z0"], L["z1"]


def roll_screen_parts(spec: dict, mount: float):
    """Części ekranu (kolor, wierzchołki, normalne) — jak ``rollScreenMeshes`` w CRM."""
    L = layout(spec, mount)
    C = ROLL["colors"]
    parts = _Pieces()
    shell = C["black"] if spec["casing"] == "black" else C["white"]
    if spec["casing"] == "ceiling":
        hy, hx = L["length"] / 2, ROLL["trim"]["width"] / 2
        s, t = ROLL["trim"]["slot"] / 2, ROLL["trim"]["thickness"]
        trim = parts.of(C["white"])
        trim.box(-hx, -s, -hy, hy, -t, 0)
        trim.box(s, hx, -hy, hy, -t, 0)
        trim.box(-s, s, -hy, -L["fabric_w"] / 2 - 0.005, -t, 0)
        trim.box(-s, s, L["fabric_w"] / 2 + 0.005, hy, -t, 0)
        parts.of(C["slot"]).box(-s, s, -L["fabric_w"] / 2 - 0.005, L["fabric_w"] / 2 + 0.005, -t, -t + 0.0005)
    else:
        hy, h, cap = L["length"] / 2, ROLL["casing"] / 2, ROLL["cap"]
        parts.of(shell).box(-h, h, -hy + cap / 4, hy - cap / 4, -ROLL["casing"], 0)
        ends = parts.of(C["cap"])
        ends.box(-h - 0.002, h + 0.002, -hy, -hy + cap / 4, -ROLL["casing"] - 0.002, 0)
        ends.box(-h - 0.002, h + 0.002, hy - cap / 4, hy, -ROLL["casing"] - 0.002, 0)
    f = ROLL["fabric"] / 2
    half = L["fabric_w"] / 2
    bar = parts.of(shell)
    bh, bd = ROLL["bar"]["height"], ROLL["bar"]["depth"]
    if spec["rolled"]:
        bar.box(-bd / 2, bd / 2, -half - 0.005, half + 0.005, L["top"] - bh, L["top"])
    else:
        parts.of(C["border"]).box(-f, f, -half, half, L["bottom"], L["top"])
        parts.of(C["surface"]).box(f, f + 0.0004, -L["image_w"] / 2, L["image_w"] / 2, L["z0"], L["z1"])
        bar.box(-bd / 2, bd / 2, -half - 0.005, half + 0.005, L["bottom"], L["bottom"] + bh)
    return parts.done()


def roll_screen_mesh(spec: dict, mount: float) -> trimesh.Trimesh:
    return to_mesh(roll_screen_parts(spec, mount))


__all__ = ["FORMATS", "CASINGS", "ROLL", "check_spec", "layout", "image_rect", "roll_screen_parts", "roll_screen_mesh"]
