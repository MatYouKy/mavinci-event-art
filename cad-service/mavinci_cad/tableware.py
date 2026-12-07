"""Nakrycie stołów (u402, ``docs/wizualizator.md`` → „Nakrycie stołów”).

Obrus (do ziemi, ze zwisem 30 cm, bez obrusa) i jego kolor, krzesła (bankietowe, chiavari, w pokrowcu — z szarfą albo bez)
i ich kolor oraz przy każdym miejscu: podkładka pod talerz (gładka z rantem albo z kulkami na rancie), talerze (płytki, płytki
i głęboki), serwetka (złożona na talerzu, stojąca, z lewej pod widelcem) i jej kolor, sztućce (srebrne, złote, czarne)
i kieliszki (woda, wino, szampan). Parametry stołu z edytora (``cadScene`` → ``tableDressingCad``): ``cloth``,
``cloth_color``, ``chair``, ``chair_color``, ``sash_color``, ``plates``, ``charger``, ``charger_color``, ``charger_size``,
``napkin``, ``napkin_color``, ``cutlery``, ``glasses`` (lista ``water`` / ``wine`` / ``flute``).

Te same liczby i reguły co edytor w CRM (``src/lib/CRM/visualizations/visualizationTableware.ts``) i na Macu
(``Visualizations/VisualizationTableware.swift``) — zmieniać we wszystkich trzech miejscach. Siatki: krzesło — przodem w +X,
środek siedziska nad (0, 0), podłoga w Z = 0; nakrycie — X od krawędzi stołu w głąb blatu, Y w lewo patrząc z krzesła,
Z = 0 na blacie. Stół z krzesłami i nakryciem to jedna siatka z kolorami ścian (kolor części z jej roli).
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

import numpy as np
import trimesh

from .structures import _Piece, _rgba

CLOTHS = ("floor", "drop", "none")
CHAIRS = ("banquet", "chiavari", "cover")
PLATES = ("none", "flat", "soup")
CHARGERS = ("none", "rim", "beads")
NAPKINS = ("none", "plate", "fan", "side")
CUTLERY = {"silver": "#c9cdd2", "gold": "#c9a227", "black": "#2b2c30"}
GLASSES = ("water", "wine", "flute")

WARE = {
    "cloth_color": "#f4f1ea",
    "chair_color": "#3d3f4a",
    "charger_color": "#c9a227",
    "napkin_color": "#f4f1ea",
    "charger_size": 0.32,
    "charger_min": 0.24,
    "charger_max": 0.4,
    "plate_size": 0.27,
    "plate": "#f7f6f2",
    "glass": "#dde8ee",
    "frame": "#b9bdc2",
    "cushion": "#f4f1ea",
    "top": "#a47d55",
    "legs": "#3a3b3f",
    "drop": 0.3,
    "edge": 0.025,
}

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


@dataclass(frozen=True)
class Dressing:
    cloth: str = "floor"
    cloth_color: str = WARE["cloth_color"]
    chair: str = "banquet"
    chair_color: str = WARE["chair_color"]
    sash: str | None = None
    plates: str = "none"
    charger: str = "none"
    charger_color: str = WARE["charger_color"]
    charger_size: float = WARE["charger_size"]
    napkin: str = "none"
    napkin_color: str = WARE["napkin_color"]
    cutlery: str = "none"
    wine: bool = False
    water: bool = False
    flute: bool = False

    @property
    def has_place(self) -> bool:
        return (self.plates != "none" or self.charger != "none" or self.napkin != "none" or self.cutlery != "none"
                or self.wine or self.water or self.flute)

    @property
    def place_size(self) -> float:
        """Szerokość nakrycia [m]: podkładka albo talerz płytki."""
        return self.charger_size if self.charger != "none" else WARE["plate_size"]

    def key(self) -> tuple:
        """Klucz siatki stołu (te same ustawienia — ta sama siatka)."""
        return (self.cloth, self.cloth_color, self.chair, self.chair_color, self.sash or "-", self.plates, self.charger,
                self.charger_color, f"{self.charger_size:.3f}", self.napkin, self.napkin_color, self.cutlery,
                f"{int(self.water)}{int(self.wine)}{int(self.flute)}")


def _color(value, fallback: str) -> str:
    return value.lower() if isinstance(value, str) and _HEX.match(value) else fallback


def _clamp_size(value: float) -> float:
    return round(min(WARE["charger_max"], max(WARE["charger_min"], value)), 3)


def dressing(params: dict, name: str = "Stół") -> Dressing:
    """Nakrycie z parametrów stołu: wybory z list (inne — błąd), kolory ``#rrggbb`` (inne — domyślne), średnica podkładki
    w zakresie 0,24–0,4 m, kieliszki jako lista."""
    def choice(key: str, allowed, default: str, text: str) -> str:
        value = params.get(key, default)
        if value not in allowed:
            raise ValueError(f"{name}: {text} ({', '.join(allowed)}).")
        return value

    glasses = params.get("glasses", [])
    if not isinstance(glasses, (list, tuple)) or any(g not in GLASSES for g in glasses):
        raise ValueError(f"{name}: kieliszki to lista z {', '.join(GLASSES)}.")
    size = params.get("charger_size", WARE["charger_size"])
    try:
        size = float(size)
    except (TypeError, ValueError):
        raise ValueError(f"{name}: średnica podkładki musi być liczbą.") from None
    sash = params.get("sash_color")
    return Dressing(
        cloth=choice("cloth", CLOTHS, "floor", "obrus musi być jednym z"),
        cloth_color=_color(params.get("cloth_color"), WARE["cloth_color"]),
        chair=choice("chair", CHAIRS, "banquet", "krzesła muszą być jednym z"),
        chair_color=_color(params.get("chair_color"), WARE["chair_color"]),
        sash=sash.lower() if isinstance(sash, str) and _HEX.match(sash) else None,
        plates=choice("plates", PLATES, "none", "talerze muszą być jednym z"),
        charger=choice("charger", CHARGERS, "none", "podkładka musi być jedną z"),
        charger_color=_color(params.get("charger_color"), WARE["charger_color"]),
        charger_size=_clamp_size(size) if math.isfinite(size) else WARE["charger_size"],
        napkin=choice("napkin", NAPKINS, "none", "serwetki muszą być jednym z"),
        napkin_color=_color(params.get("napkin_color"), WARE["napkin_color"]),
        cutlery=choice("cutlery", ("none", *CUTLERY), "none", "sztućce muszą być jednym z"),
        wine="wine" in glasses, water="water" in glasses, flute="flute" in glasses,
    )


def look(d: Dressing, role: str) -> str | None:
    """Kolor części (``#rrggbb``); ``None`` — część niewidoczna (pokrowiec bez szarfy)."""
    if role == "body":
        return d.chair_color
    if role == "trim":
        if d.chair == "cover":
            return d.sash
        return WARE["cushion"] if d.chair == "chiavari" else WARE["frame"]
    return {"charger": d.charger_color, "plate": WARE["plate"], "napkin": d.napkin_color, "cutlery": CUTLERY.get(d.cutlery),
            "glass": WARE["glass"]}.get(role)


# --- siatki ---------------------------------------------------------------------------------------------------------------------

class _Roles:
    """Części według roli, w kolejności pierwszego użycia."""

    def __init__(self) -> None:
        self.items: dict[str, _Piece] = {}

    def of(self, role: str) -> _Piece:
        if role not in self.items:
            self.items[role] = _Piece()
        return self.items[role]

    def done(self) -> list[tuple[str, np.ndarray, np.ndarray]]:
        return [(role, np.asarray(p.pos, dtype=float), np.asarray(p.nrm, dtype=float)) for role, p in self.items.items() if p.pos]


def _prism_x(piece: _Piece, profile, x0: float, x1: float) -> None:
    """Graniastosłup z wielokąta wypukłego w płaszczyźnie Y–Z, od x0 do x1 (serwetka stojąca)."""
    n = len(profile)
    cy = sum(p[0] for p in profile) / n
    cz = sum(p[1] for p in profile) / n
    for i in range(n):
        ay, az = profile[i]
        by, bz = profile[(i + 1) % n]
        ny, nz = (ay + by) / 2 - cy, (az + bz) / 2 - cz
        length = math.hypot(ny, nz) or 1.0
        piece.flat([(x0, ay, az), (x0, by, bz), (x1, by, bz), (x1, ay, az)], (0.0, ny / length, nz / length))
    piece.flat([(x0, y, z) for y, z in profile], (-1.0, 0.0, 0.0))
    piece.flat([(x1, y, z) for y, z in profile], (1.0, 0.0, 0.0))


def _chamfered(hx: float, hy: float, cut: float):
    return [(-hx + cut, -hy), (hx - cut, -hy), (hx, -hy + cut), (hx, hy - cut), (hx - cut, hy), (-hx + cut, hy), (-hx, hy - cut),
            (-hx, -hy + cut)]


_CACHE: dict[str, list] = {}


def _cached(key: str, make):
    if key not in _CACHE:
        if len(_CACHE) > 256:
            _CACHE.clear()
        _CACHE[key] = make()
    return _CACHE[key]


def chair_parts(style: str):
    """Krzesło przodem w +X: ``body`` w kolorze krzesła, ``trim`` — rama krzesła bankietowego, poduszka chiavari albo szarfa
    pokrowca (jak ``chairMeshes`` w CRM)."""
    def make():
        parts = _Roles()
        body = parts.of("body")
        trim = parts.of("trim")
        if style == "banquet":
            body.box(-0.2, 0.2, -0.2, 0.2, 0.4, 0.47)
            body.box(-0.215, -0.17, -0.195, 0.195, 0.53, 0.9)
            for y in (-0.18, 0.18):
                trim.frustum((0.18, y, 0.0), (0.18, y, 0.4), 0.011, 0.011, 8, True)
                trim.frustum((-0.19, y, 0.0), (-0.19, y, 0.92), 0.011, 0.011, 8, True)
            trim.box(-0.2, 0.2, -0.2, 0.2, 0.385, 0.4)
            trim.frustum((-0.19, -0.18, 0.915), (-0.19, 0.18, 0.915), 0.011, 0.011, 8, False)
        elif style == "chiavari":
            for y in (-0.17, 0.17):
                body.frustum((0.17, y, 0.0), (0.17, y, 0.45), 0.012, 0.01, 8, True)
            for y in (-0.165, 0.165):
                body.frustum((-0.18, y, 0.0), (-0.18, y, 0.9), 0.012, 0.009, 8, True)
            body.box(-0.19, 0.19, -0.19, 0.19, 0.43, 0.45)
            for y in (-0.168, 0.168):
                body.frustum((0.17, y, 0.18), (-0.18, y, 0.18), 0.006, 0.006, 6, False)
            body.frustum((0.17, -0.17, 0.18), (0.17, 0.17, 0.18), 0.006, 0.006, 6, False)
            body.frustum((-0.18, -0.165, 0.6), (-0.18, 0.165, 0.6), 0.01, 0.01, 8, False)
            body.frustum((-0.18, -0.165, 0.74), (-0.18, 0.165, 0.74), 0.007, 0.007, 8, False)
            body.frustum((-0.18, -0.165, 0.88), (-0.18, 0.165, 0.88), 0.012, 0.012, 8, False)
            for y in (-0.09, -0.03, 0.03, 0.09):
                body.frustum((-0.18, y, 0.6), (-0.18, y, 0.88), 0.006, 0.006, 6, False)
            trim.box(-0.18, 0.18, -0.18, 0.18, 0.45, 0.49)
        else:
            body.prism_z(_chamfered(0.235, 0.235, 0.03), 0.0, 0.47)
            body.box(-0.235, -0.165, -0.225, 0.225, 0.47, 0.93)
            body.frustum((-0.2, -0.225, 0.93), (-0.2, 0.225, 0.93), 0.035, 0.035, 12, True)
            trim.box(-0.245, -0.155, -0.235, 0.235, 0.63, 0.71)
            trim.box(-0.29, -0.245, -0.09, 0.09, 0.625, 0.715)
            trim.box(-0.3, -0.245, -0.025, 0.025, 0.6, 0.74)
            trim.box(-0.268, -0.252, -0.065, -0.025, 0.38, 0.63)
            trim.box(-0.268, -0.252, 0.025, 0.065, 0.38, 0.63)
        return parts.done()

    return _cached(f"chair:{style}", make)


def place_parts(d: Dressing):
    """Nakrycie jednego miejsca (jak ``placeMeshes`` w CRM); brak nakrycia — pusta lista."""
    if not d.has_place:
        return []
    s = d.place_size
    cut = d.cutlery != "none"
    key = f"place:{d.plates}:{d.charger}:{round(s * 1000)}:{d.napkin}:{int(cut)}:{int(d.wine)}{int(d.water)}{int(d.flute)}"

    def make():
        parts = _Roles()
        edge = WARE["edge"]
        cx = edge + s / 2
        z = 0.0
        if d.charger != "none":
            charger = parts.of("charger")
            charger.frustum((cx, 0.0, 0.0), (cx, 0.0, 0.01), s / 2 - 0.012, s / 2, 40, True)
            if d.charger == "rim":
                charger.frustum((cx, 0.0, 0.01), (cx, 0.0, 0.013), s / 2 - 0.003, s / 2 - 0.011, 40, False)
            else:
                r = s / 2 - 0.009
                n = max(12, math.floor(math.pi * 2 * r / 0.016 + 0.5))
                for k in range(n):
                    a = k / n * math.pi * 2
                    x, y = cx + math.cos(a) * r, math.sin(a) * r
                    charger.frustum((x, y, 0.01), (x, y, 0.016), 0.0035, 0.006, 6, False)
                    charger.frustum((x, y, 0.016), (x, y, 0.022), 0.006, 0.0035, 6, True)
            z = 0.01
        if d.plates != "none":
            dish = parts.of("plate")
            dish.frustum((cx, 0.0, z), (cx, 0.0, z + 0.018), 0.085, 0.135, 40, True)
            z += 0.018
            if d.plates == "soup":
                dish.frustum((cx, 0.0, z), (cx, 0.0, z + 0.04), 0.06, 0.115, 36, True)
                z += 0.04
        if d.napkin != "none":
            napkin = parts.of("napkin")
            if d.napkin == "plate":
                napkin.box(cx - 0.065, cx + 0.065, -0.11, 0.11, z, z + 0.012)
            elif d.napkin == "fan":
                _prism_x(napkin, [(-0.07, z), (0.07, z), (0.07, z + 0.12), (0.0, z + 0.19), (-0.07, z + 0.12)], cx - 0.02, cx + 0.02)
            else:
                napkin.box(0.04, 0.24, s / 2 + 0.03, s / 2 + 0.13, 0.0, 0.012)
        if cut:
            metal = parts.of("cutlery")
            side = d.napkin == "side"
            fy = s / 2 + 0.08 if side else s / 2 + 0.035
            fz = 0.012 if side else 0.0
            metal.box(0.04, 0.2, fy - 0.006, fy + 0.006, fz, fz + 0.004)
            metal.box(0.2, 0.255, fy - 0.013, fy + 0.013, fz, fz + 0.004)
            ky = -(s / 2 + 0.03)
            metal.box(0.04, 0.15, ky - 0.009, ky + 0.009, 0.0, 0.009)
            metal.box(0.15, 0.27, ky - 0.008, ky + 0.008, 0.0, 0.003)
            sy = -(s / 2 + 0.065)
            metal.box(0.04, 0.19, sy - 0.006, sy + 0.006, 0.0, 0.004)
            metal.frustum((0.215, sy, 0.0), (0.215, sy, 0.008), 0.017, 0.021, 12, True)
            xd = edge + s + 0.02
            metal.box(xd - 0.005, xd + 0.005, -0.055, 0.05, 0.0, 0.004)
            metal.frustum((xd, 0.067, 0.0), (xd, 0.067, 0.006), 0.012, 0.016, 10, True)
        if d.wine or d.water or d.flute:
            cups = parts.of("glass")
            xg = edge + s + 0.035
            if d.water:
                x, y = xg, -s / 2 + 0.035
                cups.frustum((x, y, 0.0), (x, y, 0.11), 0.031, 0.037, 16, True)
            if d.wine:
                x, y = xg - 0.045, -s / 2 - 0.035
                cups.frustum((x, y, 0.0), (x, y, 0.004), 0.035, 0.033, 16, True)
                cups.frustum((x, y, 0.004), (x, y, 0.085), 0.004, 0.004, 8, False)
                cups.frustum((x, y, 0.085), (x, y, 0.14), 0.012, 0.042, 16, False)
                cups.frustum((x, y, 0.14), (x, y, 0.2), 0.042, 0.034, 16, True)
            if d.flute:
                x, y = xg + 0.02, -s / 2 + 0.115
                cups.frustum((x, y, 0.0), (x, y, 0.004), 0.032, 0.03, 16, True)
                cups.frustum((x, y, 0.004), (x, y, 0.095), 0.0035, 0.0035, 8, False)
                cups.frustum((x, y, 0.095), (x, y, 0.125), 0.008, 0.026, 16, False)
                cups.frustum((x, y, 0.125), (x, y, 0.215), 0.026, 0.023, 16, True)
        return parts.done()

    return _cached(key, make)


# --- stół z krzesłami i nakryciem ----------------------------------------------------------------------------------------------

def _placed(parts, d: Dressing, x: float, y: float, z: float, rz_deg: float, out: list) -> None:
    """Części (rola, wierzchołki, normalne) obrócone o ``rz_deg`` wokół Z i przesunięte do (x, y, z) — z kolorem roli."""
    c, s = math.cos(math.radians(rz_deg)), math.sin(math.radians(rz_deg))
    rot = np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])
    for role, pos, nrm in parts:
        color = look(d, role)
        if color is None:
            continue
        out.append((color, pos @ rot.T + np.array([x, y, z]), nrm @ rot.T))


def table_mesh(round_table: bool, width: float, length: float, height: float, seats, chair_offset: float, d: Dressing) -> trimesh.Trimesh:
    """Stół (jak ``table`` w ``visualizationSolids.ts``): obrus do ziemi, ze zwisem (nogi stołu pod obrusem) albo blat bez obrusa;
    przy każdym miejscu (``seats`` — położenie krzesła i kierunek przodu, ``layout.Placement``) krzesło i nakrycie od krawędzi
    stołu (od krzesła o ``chair_offset`` w stronę, w którą krzesło patrzy). Jedna siatka z kolorami ścian."""
    out: list = []
    body = _Roles()
    if d.cloth == "floor":
        piece = body.of("cloth")
        if round_table:
            piece.frustum((0.0, 0.0, 0.0), (0.0, 0.0, height), width / 2, width / 2, 48, True)
        else:
            piece.box(-width / 2, width / 2, -length / 2, length / 2, 0.0, height)
    else:
        top = body.of("cloth" if d.cloth == "drop" else "top")
        if d.cloth == "drop":
            z0, z1, w, l = height - WARE["drop"], height + 0.002, width + 0.02, length + 0.02
        else:
            z0, z1, w, l = height - 0.03, height, width, length
        if round_table:
            top.frustum((0.0, 0.0, z0), (0.0, 0.0, z1), w / 2, w / 2, 48, True)
        else:
            top.box(-w / 2, w / 2, -l / 2, l / 2, z0, z1)
        r = max(0.1, min(0.35, width / 2 - 0.15)) / math.sqrt(2)
        ax = r if round_table else max(0.05, width / 2 - 0.06)
        ay = r if round_table else max(0.05, length / 2 - 0.06)
        legs = body.of("legs")
        for a, b in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
            legs.box(a * ax - 0.02, a * ax + 0.02, b * ay - 0.02, b * ay + 0.02, 0.0, height - 0.03)
    colors = {"cloth": d.cloth_color, "top": WARE["top"], "legs": WARE["legs"]}
    for role, pos, nrm in body.done():
        out.append((colors[role], pos, nrm))
    top_z = height + 0.002 if d.cloth == "drop" else height
    chairs = chair_parts(d.chair)
    place = place_parts(d)
    for seat in seats:
        _placed(chairs, d, seat.x, seat.y, 0.0, seat.rz, out)
        if place:
            f = math.radians(seat.rz)
            _placed(place, d, seat.x + math.cos(f) * chair_offset, seat.y + math.sin(f) * chair_offset, top_z, seat.rz, out)
    vertices = np.concatenate([pos for _, pos, _ in out])
    faces = np.arange(len(vertices)).reshape(-1, 3)
    colors_ = np.concatenate([np.tile(np.array(_rgba(color), dtype=np.uint8), (len(pos) // 3, 1)) for color, pos, _ in out])
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=colors_)
    return mesh


def rgba(color: str) -> tuple[float, float, float, float]:
    """Kolor części w eksporcie (MVR, GLB bez kolorów ścian) — kolor obrusa."""
    r, g, b, a = _rgba(color)
    return r / 255, g / 255, b / 255, a / 255
