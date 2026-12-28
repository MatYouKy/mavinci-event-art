"""Uproszczone bryły 3D elementów sceny (trimesh, metry, Z w górę).

Scena jest rozbijana na „części” (Part): pojedyncze obiekty, które da się policzyć
w Capture (każdy podest, kabinet LED, segment kratownicy, skrzynia głośnika,
urządzenie). Identyczne bryły mają ten sam ``geom_key`` i są budowane raz.

Urządzenia oświetleniowe mają bryłę w pozycji „wiszącej” (jak w GDTF: korpus pod
punktem montażu, wiązka w −Z). Urządzenie stojące dostaje obrót o 180° wokół X.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import numpy as np
import trimesh

from . import attractions, banner, dancers, dj_desk, falling_star, furniture, meyer, people, rollscreen, scenery, structures, tableware
from .arrays import box_matrices, speaker_array
from .layout import RectTable, RoundTable, rect_table_chairs, round_table_chairs
from .scene import Item, Scene, item_matrix, speaker_cabinets

RGBA = tuple[float, float, float, float]

COLORS: dict[str, RGBA] = {
    "deck": (0.16, 0.16, 0.17, 1.0),
    "skirt": (0.03, 0.03, 0.03, 1.0),
    "led": (0.04, 0.05, 0.07, 1.0),
    "truss": (0.78, 0.79, 0.80, 1.0),
    "truss_black": (0.10, 0.10, 0.10, 1.0),
    "lift": (0.55, 0.57, 0.60, 1.0),
    "fixture": (0.09, 0.09, 0.10, 1.0),
    "speaker": (0.07, 0.07, 0.08, 1.0),
    "dj": (0.12, 0.12, 0.13, 1.0),
    "table": (0.96, 0.96, 0.94, 1.0),
    "chair": (0.78, 0.66, 0.42, 1.0),
    "dance_floor": (0.92, 0.92, 0.95, 1.0),
    "prop": (0.45, 0.45, 0.48, 1.0),
    "mirror": (0.83, 0.85, 0.87, 1.0),
    "stanchion": (0.72, 0.57, 0.23, 1.0),
    "furniture": (0.44, 0.42, 0.39, 1.0),
    "attraction": (0.56, 0.23, 0.27, 1.0),
    "scenery": (0.79, 0.7, 0.46, 1.0),
    "banner": (0.91, 0.9, 0.87, 1.0),
    "dancers": (0.9, 0.29, 0.5, 1.0),
    "person": (0.69, 0.54, 0.43, 1.0),
    "projection_screen": (0.72, 0.74, 0.76, 1.0),
    "tv": (0.09, 0.09, 0.1, 1.0),
    "tv_stand": (0.11, 0.11, 0.12, 1.0),
    "wall": (0.86, 0.85, 0.82, 1.0),
    "column": (0.80, 0.79, 0.76, 1.0),
    "floor": (0.55, 0.45, 0.35, 1.0),
    "plan": (0.35, 0.35, 0.35, 1.0),
}

ROT_X_180 = np.diag([1.0, -1.0, -1.0, 1.0])
# Skrzynia tyłem w stosie (u437): obrót o 180° wokół pionowej osi przez jej środek.
ROT_Z_180 = np.diag([-1.0, -1.0, 1.0, 1.0])
_SAME = object()  # część należy do tej samej pozycji katalogu co element


@dataclass
class Part:
    name: str
    matrix: np.ndarray
    geom_key: str
    mvr_class: str  # SceneObject | Truss | Fixture
    color: RGBA
    item: Item | None = None
    layer: str = "Scena"
    catalog: str | None = None
    fixture: dict | None = None
    outline: str = "box"  # box | circle_table | rect_table | none | segments


@dataclass
class Geometry:
    builders: dict[str, Callable[[], trimesh.Trimesh]] = field(default_factory=dict)
    cache: dict[str, trimesh.Trimesh] = field(default_factory=dict)

    def register(self, key: str, builder: Callable[[], trimesh.Trimesh]) -> str:
        """Buduje siatkę od razu (raz na klucz). Przy budowie „na później” funkcja odczytałaby zmienne
        dopiero przy pierwszym użyciu — zmienna nadpisana w międzyczasie podmieniłaby siatkę pod kluczem."""
        if key not in self.cache:
            mesh = builder()
            mesh.merge_vertices()
            self.builders[key] = builder
            self.cache[key] = mesh
        return key

    def mesh(self, key: str) -> trimesh.Trimesh:
        return self.cache[key]


# Horyzont przy kratownicy poziomej (u448, jak ``TRUSS_HORIZON`` w CRM): odstęp od kratownicy, grubość tkaniny [m], kolor domyślny.
# Od u468: kolor z ``horizon_color``, fałdy z ``horizon_folds`` (na metr, 0 — gładki; zakres i krok jak w CRM), wychylenie fal 7% ich
# szerokości (od 1 do 3,5 cm w każdą stronę); siatka — ``per_wave`` odcinków na falę, najwięcej ``max``.
HORIZON = {"gap": 0.05, "thickness": 0.02, "color": "#ecebe6",
           "folds": {"min": 0.0, "max": 6.0, "step": 0.5, "default": 2.0},
           "depth": {"factor": 0.07, "min": 0.01, "max": 0.035},
           "mesh": {"per_wave": 12, "max": 2400}}


# --- prymitywy -----------------------------------------------------------------------------

def box(size: tuple[float, float, float], center: tuple[float, float, float]) -> trimesh.Trimesh:
    return trimesh.creation.box(extents=size, transform=trimesh.transformations.translation_matrix(center))


def disc(radius: float, z0: float, z1: float, sections: int = 32) -> trimesh.Trimesh:
    return trimesh.creation.cylinder(radius=radius, segment=np.array([[0, 0, z0], [0, 0, z1]]), sections=sections)


def concat(meshes: list[trimesh.Trimesh]) -> trimesh.Trimesh:
    return trimesh.util.concatenate([m for m in meshes if m is not None and len(m.faces)])


# --- bryły elementów ------------------------------------------------------------------------

def _hex_rgba(color: str) -> tuple[int, int, int, int]:
    v = color.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), 255


def _hex(color) -> str | None:
    """Kolor ``#rrggbb`` (małe litery) albo ``None``."""
    ok = isinstance(color, str) and len(color) == 7 and color[0] == "#" and all(c in "0123456789abcdefABCDEF" for c in color[1:])
    return color.lower() if ok else None


def _round_half_up(value: float) -> int:
    """Zaokrąglenie jak ``Math.round`` w CRM (połówki w górę; ``round`` w Pythonie — do parzystej)."""
    return math.floor(value + 0.5)


def horizon_folds(value) -> float:
    """Fałdy horyzontu na metr (u468, jak ``horizonFolds`` w CRM): brak — domyślne 2; krok 0,5; poza 0–6 — błąd."""
    spec = HORIZON["folds"]
    if value is None or value == "":
        return spec["default"]
    folds = _num(value, "horizon_folds")
    if not spec["min"] <= folds <= spec["max"]:
        raise ValueError(f"Fałdy horyzontu od {spec['min']:g} do {spec['max']:g} na metr.")
    return _round_half_up(folds / spec["step"]) * spec["step"]


def horizon_waves(length: float, folds: float) -> tuple[int, float]:
    """Pełne fale horyzontu na długości i ich wychylenie od środka [m] (u468, jak ``trussHorizon`` w CRM); bez fałd — (0, 0)."""
    if folds <= 0:
        return 0, 0.0
    waves = max(1, _round_half_up(folds * length))
    depth = HORIZON["depth"]
    return waves, min(depth["max"], max(depth["min"], depth["factor"] * length / waves))


def horizon_mesh(length: float, top: float, waves: int, amplitude: float, thickness: float = HORIZON["thickness"]) -> trimesh.Trimesh:
    """Tkanina w fałdach (u468, jak ``horizonMeshes`` w CRM): od z = 0 do ``top``, y ±length/2, środek fal w x = 0 —
    x = amplitude·sin(2π·waves·(y + length/2)/length), pełne fale (na końcach w środku); bryła zamknięta, ściany na zewnątrz."""
    spec = HORIZON["mesh"]
    n = min(spec["max"], max(1, waves) * spec["per_wave"])
    ys = np.linspace(-length / 2, length / 2, n + 1)
    cx = amplitude * np.sin(2 * math.pi * waves * (ys + length / 2) / length)
    half = thickness / 2
    floor, roof = np.zeros(n + 1), np.full(n + 1, top)
    # Wierzchołki 4·i + 0…3: przód dół, przód góra, tył dół, tył góra.
    verts = np.stack([np.column_stack([cx + half, ys, floor]), np.column_stack([cx + half, ys, roof]),
                      np.column_stack([cx - half, ys, floor]), np.column_stack([cx - half, ys, roof])], axis=1)
    i = np.arange(n) * 4
    f0, F0, b0, B0 = i, i + 1, i + 2, i + 3
    f1, F1, b1, B1 = i + 4, i + 5, i + 6, i + 7
    faces = [
        (f0, f1, F1), (f0, F1, F0),  # przód (+x)
        (b0, B1, b1), (b0, B0, B1),  # tył (−x)
        (F0, F1, B1), (F0, B1, B0),  # wierzch (+z)
        (f0, b1, f1), (f0, b0, b1),  # spód (−z)
    ]
    last = n * 4
    ends = np.array([[0, 1, 3], [0, 3, 2], [last, last + 2, last + 3], [last, last + 3, last + 1]])
    return trimesh.Trimesh(vertices=verts.reshape(-1, 3), faces=np.concatenate([np.column_stack(f) for f in faces] + [ends]), process=False)


def _painted(mesh: trimesh.Trimesh, color: str) -> trimesh.Trimesh:
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=np.tile(np.array(_hex_rgba(color), dtype=np.uint8), (len(mesh.faces), 1)))
    return mesh


# Podest jak w magazynie (jak `visualizationSolids.ts` w CRM): rama aluminiowa, w niej sklejka antypoślizgowa, nogi pod narożnikami.
DECK_FRAME = "#a7abb1"
DECK_TOP = "#3b2f27"
DECK_GAP = 0.004   # szczelina między podestami [m]
DECK_RIM = 0.03    # widoczny rant ramy wokół sklejki [m]
DECK_LEG = 0.05


def deck_mesh(w: float, d: float, t: float, height: float, leg: float = DECK_LEG) -> trimesh.Trimesh:
    """Podest d×w (d — wzdłuż X) z górą na wysokości ``height``: rama aluminiowa o wysokości ``t``, sklejka antypoślizgowa
    w ramie (rant 3 cm, 2 mm nad ramą), 4 nogi pod narożnikami; kolory ścian. Środek w (0,0,0); podesty stykają się
    ze szczeliną 4 mm (widać podział sceny na podesty)."""
    t = min(t, height)
    rim = min(DECK_RIM, w / 4, d / 4)
    fd, fw = d - DECK_GAP, w - DECK_GAP
    parts = [
        _painted(box((fd, fw, t), (0, 0, height - t / 2)), DECK_FRAME),
        _painted(box((fd - 2 * rim, fw - 2 * rim, 0.022), (0, 0, height - 0.009)), DECK_TOP),
    ]
    leg_h = height - t
    if leg_h > 0.005:
        ix, iy = fd / 2 - 0.05 - leg / 2, fw / 2 - 0.05 - leg / 2
        for sx in (-1, 1):
            for sy in (-1, 1):
                parts.append(_painted(box((leg, leg, leg_h), (sx * ix, sy * iy, leg_h / 2)), DECK_FRAME))
    return trimesh.util.concatenate(parts)


# Obicie boków sceny (`cover`, jak w edytorze): wysłona — tkanina w fałdach, koc — gładki materiał, HIPS — płyty (koc i HIPS
# jednolite, bez łączeń podestów — u401); pokrycie wierzchu (`top_cover`, u401): koc albo HIPS na całym wierzchu.
STAGE_COVERS = {"skirt": ("Wysłona sceny", "#141416"), "molton": ("Koc sceny", "#1d1d20"), "hips": ("HIPS sceny", "#f2f2f0")}
STAGE_TOP_COVERS = {"molton": ("Koc na wierzchu sceny", "#1d1d20"), "hips": ("HIPS na wierzchu sceny", "#f2f2f0")}
STAGE_COVER_SIDES = ("three", "front", "all")
SKIRT_PLEAT = 0.12  # co ile fałda wysłony [m]
STAGE_TOP_COVER = (0.0025, 0.006)  # płyta koca / HIPS na wierzchu: od, do [m] nad wysokością sceny (sklejka kończy się 2 mm wyżej)


def _cover_edges(width: float, depth: float, sides: str, t: float) -> list[tuple[str, float, float, float]]:
    """Krawędzie sceny do obicia: (oś krawędzi, położenie panelu w poprzek, od, do); front x=0, boki y=±width/2, tył x=−depth."""
    out = [("y", t / 2 + 0.001, -width / 2 - t, width / 2 + t)]
    if sides in ("three", "all"):
        out += [("x", width / 2 + t / 2 + 0.001, -depth, 0.0), ("x", -width / 2 - t / 2 - 0.001, -depth, 0.0)]
    if sides == "all":
        out.append(("y", -depth - t / 2 - 0.001, -width / 2 - t, width / 2 + t))
    return out


def stage_cover_mesh(kind: str, width: float, depth: float, height: float, sides: str, top: bool = False,
                     t: float = 0.01) -> trimesh.Trimesh:
    """Obicie boków sceny (front x=0, scena od x=−depth do 0, boki y=±width/2): wysłona — panel od podłogi do ramy podestów
    i fałdy co 12 cm; koc i HIPS (od u401) — jednolity gładki panel na całą długość boku (koc 10 mm, HIPS 6 mm), bez łączeń
    podestów, do wierzchu sceny (``top`` — nad płytą pokrycia wierzchu). Jeden kolor (część „Wysłona / Koc / HIPS sceny”)."""
    panels = kind != "skirt"
    thick = 0.006 if kind == "hips" else t
    z0 = 0.005
    z1 = height + (STAGE_TOP_COVER[1] if top else 0.002) if panels else max(height - 0.002, 0.012)
    zc, zh = (z0 + z1) / 2, z1 - z0
    parts = []

    def panel(axis, at, a, b, th, out=0.0):
        mid, length = (a + b) / 2, b - a
        if length <= 1e-4:
            return
        if axis == "y":  # panel wzdłuż Y (front, tył)
            parts.append(box((th, length, zh), (at + out, mid, zc)))
        else:  # panel wzdłuż X (boki)
            parts.append(box((length, th, zh), (mid, at + out, zc)))

    for axis, at, a, b in _cover_edges(width, depth, sides, t):
        outward = 1.0 if at > 0 else -1.0
        panel(axis, at, a, b, thick)
        if kind == "skirt":
            k = a + SKIRT_PLEAT / 2
            while k < b - 0.02:
                panel(axis, at, k - 0.025, k + 0.025, 0.016, out=outward * (t / 2 + 0.008))
                k += SKIRT_PLEAT
    return concat(parts)


def stage_top_mesh(width: float, depth: float, height: float, side_cover: str, sides: str, t: float = 0.01) -> trimesh.Trimesh:
    """Pokrycie wierzchu sceny kocem albo HIPS-em (``top_cover``, u401): płyta 3,5 mm na całym wierzchu, bez łączeń podestów;
    przy bokach z kocem / HIPS-em sięga do ich zewnętrznej strony, przy wysłonie i bez obicia — do krawędzi podestów."""
    o = 0.0
    if side_cover in ("molton", "hips"):
        o = 0.001 + t / 2 + (0.006 if side_cover == "hips" else t) / 2
    x0 = -depth - (o if sides == "all" else 0.0)
    y = width / 2 + (o if sides != "front" else 0.0)
    bottom, top = STAGE_TOP_COVER
    return box((o - x0, 2 * y, top - bottom), ((x0 + o) / 2, 0.0, height + (bottom + top) / 2))


# Podłoga sali (`venue.floor`, jak w edytorze): rodzaj i kolor; deski i płytki jako wzór kolorów ścian na wierzchu podłogi;
# ze zdjęcia (u407) — próbka powtarzana na całej podłodze jako mozaika kolorowych kratek (też nawierzchnia parkietu).
FLOOR_KINDS = {"wood": "#a47148", "tile": "#d8d4cc", "carpet": "#4b5160", "concrete": "#a9a7a2", "photo": "#b9b4ab"}
TILE_SIZE, TILE_GROUT = 0.6, 0.003
PLANK_WIDTH, PLANK_LENGTH, PLANK_SEAM = 0.15, 1.2, 0.0015
FLOOR_TILE_LIMITS = (0.05, 20.0)   # wymiar próbki na podłodze [m], jak `FLOOR_TILE_LIMITS` w CRM
FLOOR_SAMPLE_CELLS = 40_000        # najwięcej kratek mozaiki na całej podłodze (więcej powtórzeń — kolor średni próbki)
FLOOR_SAMPLE_SIDE = 48             # najwięcej kratek na boku próbki
FLOOR_SAMPLE_COLORS = 32           # kolory mozaiki po redukcji (USDZ i 3DS — materiał na kolor)


def floor_spec(spec) -> tuple[str, str, float] | None:
    """Rodzaj, kolor i kierunek wzoru podłogi z ``venue.floor`` (``{"kind": …, "color": "#rrggbb", "angle": stopnie}`` — kąt osi X
    rzutu w układzie sceny, deski wzdłuż niej jak w edytorze); ``None`` — nieopisana."""
    if not isinstance(spec, dict) or spec.get("kind") not in FLOOR_KINDS:
        return None
    try:
        angle = float(spec.get("angle") or 0.0)
    except (TypeError, ValueError):
        angle = 0.0
    return spec["kind"], _hex(spec.get("color")) or FLOOR_KINDS[spec["kind"]], angle if math.isfinite(angle) else 0.0


def floor_sample(spec) -> tuple[str, float, float] | None:
    """Próbka podłogi ze zdjęcia (u407) z ``{"kind": "photo", "image": plik PNG z paczki, "tile": [x, y]}``: plik i wymiar próbki
    na podłodze [m] — wzdłuż osi X wzoru i w poprzek; ``None`` — bez próbki (podłoga w kolorze średnim próbki)."""
    if not isinstance(spec, dict) or spec.get("kind") != "photo":
        return None
    image = spec.get("image")
    if not isinstance(image, str) or not image or not Path(image).is_file():
        return None
    try:
        x, y = (float(v) for v in spec.get("tile"))
    except (TypeError, ValueError):
        return None
    lo, hi = FLOOR_TILE_LIMITS
    if not (lo <= x <= hi and lo <= y <= hi):
        return None
    return image, x, y


def _sample_grid(path: str, px: float, py: float, area: float) -> tuple[np.ndarray, list[tuple[int, int, int, int]]] | None:
    """Próbka jako siatka kratek (wiersz 0 — góra zdjęcia) i ich kolory: tyle kratek na próbce, by cała podłoga miała najwyżej
    ``FLOOR_SAMPLE_CELLS``, proporcje kratek jak wymiar próbki; ``None`` — powtórzeń więcej niż kratek (wzór drobniejszy niż
    kratka — kolor średni)."""
    from PIL import Image, ImageOps

    tiles = area / (px * py)
    if tiles > FLOOR_SAMPLE_CELLS:
        return None
    budget = FLOOR_SAMPLE_CELLS / max(tiles, 1e-9)
    nu = int(min(FLOOR_SAMPLE_SIDE, max(1, round(math.sqrt(budget * px / py)))))
    nv = int(min(FLOOR_SAMPLE_SIDE, max(1, round(math.sqrt(budget * py / px)))))
    with Image.open(path) as raw:
        if raw.width * raw.height > PICTURE_MAX_PIXELS:
            raise ValueError("Próbka podłogi ma za dużo pikseli (najwyżej 4096 × 4096).")
        image = ImageOps.exif_transpose(raw).convert("RGB")
    small = image.resize((nu, nv), Image.Resampling.BOX)
    small = small.quantize(colors=FLOOR_SAMPLE_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    pixels = np.asarray(small, dtype=np.uint8).reshape(nv * nu, 3)
    colors, index = np.unique(pixels, axis=0, return_inverse=True)
    return index.reshape(nv, nu), [(int(r), int(g), int(b), 255) for r, g, b in colors]


def _sample_rects(grid: np.ndarray, px: float, py: float, x0: float, y0: float, x1: float, y1: float) -> tuple[np.ndarray, np.ndarray]:
    """Kratki mozaiki próbki zachodzące na zakres (x0, y0, x1, y1): (x0, x1, y0, y1) i kolor. Próbka powtarzana co ``px`` wzdłuż X
    i ``py`` wzdłuż Y, prosto patrząc z góry (prawo obrazu w +X, góra w +Y — jak w edytorze)."""
    nv, nu = grid.shape
    cw, ch = px / nu, py / nv
    i = np.arange(int(np.floor(x0 / cw)), int(np.ceil(x1 / cw)))
    j = np.arange(int(np.floor(y0 / ch)), int(np.ceil(y1 / ch)))
    if not len(i) or not len(j):
        return np.empty((0, 4)), np.empty(0, dtype=np.int64)
    ii, jj = np.meshgrid(i, j, indexing="ij")
    ii, jj = ii.ravel(), jj.ravel()
    rects = np.column_stack([ii * cw, (ii + 1) * cw, jj * ch, (jj + 1) * ch])
    # Kratka nad osią X (y od j·ch) — wiersz od dołu obrazu: y rośnie w górę obrazu.
    return rects, grid[(-jj - 1) % nv, ii % nu]


def _tone(color: str, factor: float, toward: tuple[float, float, float] | None = None, mix: float = 0.0) -> tuple[int, int, int, int]:
    r, g, b, _ = _hex_rgba(color)
    out = []
    for i, c in enumerate((r, g, b)):
        v = c * factor
        if toward is not None:
            v = v * (1 - mix) + toward[i] * 255 * mix
        out.append(int(round(min(255, max(0, v)))))
    return out[0], out[1], out[2], 255


def _cell_hash(i: int, j: int, n: int) -> int:
    return (((i * 73856093) ^ (j * 19349663)) & 0x7FFFFFFF) % n


def _floor_rects(kind: str, x0: float, y0: float, x1: float, y1: float) -> list[tuple[float, float, float, float, int]]:
    """Prostokąty wzoru podłogi zachodzące na zakres (x0, y0, x1, y1): (x0, x1, y0, y1, odcień); odcień −1 — fuga / szczelina."""
    out = []
    if kind == "tile":
        g = TILE_GROUT
        for i in range(int(np.floor(x0 / TILE_SIZE)), int(np.ceil(x1 / TILE_SIZE))):
            for j in range(int(np.floor(y0 / TILE_SIZE)), int(np.ceil(y1 / TILE_SIZE))):
                cx0, cy0 = i * TILE_SIZE, j * TILE_SIZE
                cx1, cy1 = cx0 + TILE_SIZE, cy0 + TILE_SIZE
                out += [(cx0, cx1 - g, cy0, cy1 - g, _cell_hash(i, j, 3)), (cx1 - g, cx1, cy0, cy1, -1), (cx0, cx1 - g, cy1 - g, cy1, -1)]
    elif kind == "wood":
        for j in range(int(np.floor(y0 / PLANK_WIDTH)), int(np.ceil(y1 / PLANK_WIDTH))):
            ry0, ry1 = j * PLANK_WIDTH, (j + 1) * PLANK_WIDTH
            offset = ((j * 0.37) % 1.0) * PLANK_LENGTH
            for k in range(int(np.floor((x0 - offset) / PLANK_LENGTH)), int(np.ceil((x1 - offset) / PLANK_LENGTH))):
                px0 = offset + k * PLANK_LENGTH
                px1 = px0 + PLANK_LENGTH
                out += [(px0 + PLANK_SEAM, px1, ry0, ry1 - PLANK_SEAM, _cell_hash(k, j, 5)), (px0, px0 + PLANK_SEAM, ry0, ry1, -1),
                        (px0 + PLANK_SEAM, px1, ry1 - PLANK_SEAM, ry1, -1)]
    return out


def _clip(poly: list[tuple[float, float]], a, b) -> list[tuple[float, float]]:
    """Sutherland–Hodgman: część wielokąta po lewej stronie prostej a→b."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        sp = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
        sq = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])
        if sp >= 0:
            out.append(p)
        if (sp >= 0) != (sq >= 0):
            t = sp / (sp - sq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def floor_pattern_mesh(polygons, kind: str, color: str, angle: float = 0.0, thickness: float = 0.01,
                       sample: tuple[str, float, float] | None = None) -> trimesh.Trimesh:
    """Podłoga z obrysów (jak ``floor_mesh``) z wzorem na wierzchu: płytki 60 × 60 cm z fugą 3 mm albo deski 15 × 120 cm
    przesunięte w rzędach (wzdłuż kierunku ``angle`` [°]) — każdy trójkąt wierzchu przycięty do płytek / desek, odcienie jak
    w edytorze; ze zdjęcia (``sample`` z ``floor_sample``) — próbka powtarzana co jej wymiar jako mozaika kolorowych kratek;
    wykładzina, beton i zdjęcie bez próbki — jeden kolor. Kolory ścian (GLB, USDZ, widoki)."""
    base = floor_mesh(polygons, thickness)
    a = math.radians(angle)
    ca, sa = math.cos(a), math.sin(a)
    top = np.all(np.abs(base.vertices[base.faces][:, :, 2]) < 1e-9, axis=1)
    grid = None
    if kind == "tile":
        palette = [_tone(color, f) for f in (0.965, 1.0, 1.035)] + [_tone(color, 1.0, (0.49, 0.48, 0.455), 0.55)]
    elif kind == "wood":
        palette = [_tone(color, f) for f in (0.86, 0.92, 0.97, 1.02, 1.07)] + [_tone(color, 0.62)]
    elif kind == "photo" and sample is not None:
        image, px, py = sample
        try:
            made = _sample_grid(image, px, py, float(base.area_faces[top].sum()))
        except (OSError, ValueError):  # uszkodzony plik próbki (paczka sprawdza wcześniej) — podłoga w kolorze próbki
            made = None
        if made is None:
            return _painted(base, color)
        grid, palette = made
    else:
        return _painted(base, color)
    quads, quad_cols, tris, cols = [], [], [], []
    for face in base.faces[top]:
        # Trójkąt w układzie wzoru (oś X wzoru wzdłuż kierunku `angle`).
        g = base.vertices[face][:, :2]
        t = np.c_[g[:, 0] * ca + g[:, 1] * sa, -g[:, 0] * sa + g[:, 1] * ca]
        if (t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[1, 1] - t[0, 1]) * (t[2, 0] - t[0, 0]) < 0:
            t = t[::-1]
        edges = [(t[i], t[(i + 1) % 3]) for i in range(3)]
        lo, hi = t.min(axis=0), t.max(axis=0)
        if grid is not None:
            r, tone = _sample_rects(grid, px, py, lo[0], lo[1], hi[0], hi[1])
        else:
            rects = _floor_rects(kind, lo[0], lo[1], hi[0], hi[1])
            # Fuga / szczelina (odcień −1) — ostatni kolor palety.
            r = np.asarray([rc[:4] for rc in rects], dtype=float).reshape(-1, 4)
            tone = np.asarray([rc[4] for rc in rects], dtype=np.int64) % len(palette)
        if not len(r):
            continue
        corners = np.stack([np.c_[r[:, 0], r[:, 2]], np.c_[r[:, 1], r[:, 2]], np.c_[r[:, 1], r[:, 3]], np.c_[r[:, 0], r[:, 3]]], axis=1)
        side = np.stack([(b[0] - a[0]) * (corners[:, :, 1] - a[1]) - (b[1] - a[1]) * (corners[:, :, 0] - a[0]) for a, b in edges], axis=2)
        inside = np.all(side >= -1e-12, axis=(1, 2))
        outside = np.any(np.all(side < 0, axis=1), axis=1) | (r[:, 1] <= lo[0]) | (r[:, 0] >= hi[0]) | (r[:, 3] <= lo[1]) | (r[:, 2] >= hi[1])
        # Prostokąty w całości w trójkącie — bez przycinania (dwa trójkąty każdy).
        quads.append(corners[inside])
        quad_cols.append(tone[inside])
        for k in np.flatnonzero(~inside & ~outside):
            poly = [tuple(c) for c in corners[k]]
            for a, b in edges:
                poly = _clip(poly, a, b)
                if len(poly) < 3:
                    break
            if len(poly) < 3:
                continue
            for i in range(1, len(poly) - 1):
                (ax, ay), (bx, by), (cx, cy) = poly[0], poly[i], poly[i + 1]
                if (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 1e-10:  # trójkąt zdegenerowany po przycięciu
                    continue
                tris.append([(ax, ay), (bx, by), (cx, cy)])
                cols.append(int(tone[k]))
    flat = np.concatenate(quads) if quads else np.empty((0, 4, 2))
    pattern = np.concatenate([flat[:, [0, 1, 2]], flat[:, [0, 2, 3]], np.asarray(tris, dtype=float).reshape(-1, 3, 2)])
    pattern_cols = np.concatenate([np.tile(np.concatenate(quad_cols) if quad_cols else np.empty(0, dtype=np.int64), 2),
                                   np.asarray(cols, dtype=np.int64)])
    # Z układu wzoru z powrotem na rzut (obrót o `angle`), wierzch w z = 0.
    rotated = np.stack([pattern[..., 0] * ca - pattern[..., 1] * sa, pattern[..., 0] * sa + pattern[..., 1] * ca,
                        np.zeros(pattern.shape[:2])], axis=-1)
    rest = base.faces[~top]
    side_tris = base.vertices[rest]
    under = _tone(color, 0.8)
    all_tris = np.concatenate([rotated, side_tris])
    colors = np.concatenate([np.asarray(palette, dtype=np.uint8).reshape(-1, 4)[pattern_cols.astype(np.int64)],
                             np.tile(np.asarray(under, dtype=np.uint8), (len(rest), 1))])
    mesh = trimesh.Trimesh(vertices=all_tris.reshape(-1, 3), faces=np.arange(len(all_tris) * 3).reshape(-1, 3), process=False)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=colors)
    return mesh


def led_cabinet_mesh(w: float, h: float, d: float, gap: float = 0.002) -> trimesh.Trimesh:
    return box((d, w - gap, h - gap), (0, 0, 0))


def cabinet_mesh(w: float, d: float, h: float) -> trimesh.Trimesh:
    """Skrzynia głośnikowa: dół w z=0, przód w +X (lekko wysunięta maskownica)."""
    return concat([
        box((d - 0.01, w, h), (-0.005, 0, h / 2)),
        box((0.01, w * 0.94, h * 0.9), (d / 2 - 0.005, 0, h / 2)),
    ])


def dj_mesh(w: float, d: float, h: float) -> trimesh.Trimesh:
    """Stanowisko DJ: blat i front (przód w +X, w stronę widowni)."""
    return concat([
        box((d, w, 0.04), (0, 0, h - 0.02)),
        box((0.02, w, h - 0.04), (d / 2 - 0.01, 0, (h - 0.04) / 2)),
        box((d - 0.04, 0.04, h - 0.04), (0, w / 2 - 0.02, (h - 0.04) / 2)),
        box((d - 0.04, 0.04, h - 0.04), (0, -w / 2 + 0.02, (h - 0.04) / 2)),
    ])


# --- rozbicie sceny na części ------------------------------------------------------------------

def _num(value, name: str) -> float:
    try:
        out = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Parametr {name} musi być liczbą.") from exc
    if not math.isfinite(out):
        raise ValueError(f"Parametr {name} musi być skończoną liczbą.")
    return out


def speaker_laid(item: Item, entry) -> bool:
    """Subwoofer QSC KS212C na boku (u443, jak ``speakerLaid`` w CRM; ``structures.QSC_KS_SIDE``): stos KS212C zawsze leży
    (nóżki skrzyni wyżej w gniazdach skrzyni niżej), jedna skrzynia — ``params["lay"] == "side"``."""
    if item.kind != "speaker" or entry is None or structures.library_model(entry) != "QSC-KS212C":
        return False
    return int(item.params.get("count", 1)) > 1 or item.params.get("lay") == "side"


def speaker_stack_top(item: Item, entry) -> float | None:
    """Wierzch stosu głośnika na podłodze nad ``item.z`` [m] — gniazdo sztycy na środku wierzchu górnej skrzyni (u438, jak
    ``speakerStackTop`` w CRM); ``None`` — nie stos na podłodze (podwieszony, statyw, grono, LINA na jarzmie albo uchwycie U)."""
    if item.kind != "speaker" or item.params.get("stack", "ground") != "ground":
        return None
    count = int(item.params.get("count", 1))
    r = meyer.rig(item, entry) if entry else None
    if r:
        if r.array or r.hardware:
            return None
        return max(pose.z + r.cabinet.height / 2 for pose in r.cabinets)
    if speaker_array(item, entry):
        return None
    # KS212C na boku (u443): gniazdo M20 prawego boku górnej skrzyni.
    if speaker_laid(item, entry):
        return (count - 1) * structures.QSC_KS_SIDE["pitch"] + structures.QSC_KS_SIDE["height"]
    s = entry.size_m if entry else {"w": 0.5, "d": 0.4, "h": 0.5}
    library = structures.library_model(entry) if entry else None
    if library:
        return (count - 1) * s["h"] + structures.LIBRARY[library]["size"]["h"]
    return count * s["h"]


def speaker_pole(item: Item, entry) -> tuple[float, float, str] | None:
    """Sztyca w gnieździe na wierzchu stosu (u438, ``params["pole"]`` — długość nad wierzchem skrzyni [m]): spód, wierzch nad
    ``item.z`` i rodzaj sztycy Gravity (``sp``/``tls``) po długości; ``None`` — bez sztycy."""
    raw = item.params.get("pole")
    if raw is None:
        return None
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or raw < 0 or raw > 4:
        raise ValueError(f"{item.name}: pole (sztyca) od 0 do 4 m.")
    if raw <= 0:
        return None
    base = speaker_stack_top(item, entry)
    if base is None:
        return None
    length = min(4.0, max(0.1, float(raw)))
    return base, base + length, structures.gravity_pole_for(length)


def _key(*parts) -> str:
    return ":".join(f"{p:.4f}" if isinstance(p, float) else str(p) for p in parts)


def _model_key(geo: Geometry, entry, *, hanging: bool = False) -> str | None:
    """Model 3D z karty sprzętu (``CatalogEntry.model_glb``) zamiast bryły zastępczej — z kolorami ścian modelu."""
    path = getattr(entry, "model_glb", None) if entry is not None else None
    if not path:
        return None
    from .models import device_mesh

    return geo.register(_key("model", str(path), "hanging" if hanging else "base"), lambda: device_mesh(path, hanging=hanging))


def expand_scene(scene: Scene) -> tuple[list[Part], Geometry]:
    geo = Geometry()
    parts: list[Part] = []
    for item in scene.items:
        item_parts = _expand_item(scene, item, geo)
        parts.extend(item_parts)
        picture = _picture_part(scene, item, geo, item_parts)
        if picture is not None:
            parts.append(picture)
    return parts, geo


# --- grafika na froncie ---------------------------------------------------------------------

PICTURE_KINDS = ("led_wall", "tv", "prop", "projection_screen", "banner")
PICTURE_CELLS = 120  # kratki na dłuższym boku frontu
PICTURE_COLORS = 48  # kolory po redukcji (USDZ i 3DS — materiał na kolor)
PICTURE_GAP = 0.003  # m przed frontem (bez migotania z jego ścianą)
PICTURE_MAX_PIXELS = 4096 * 4096


def screen_gain(level: float) -> float:
    """Mnożnik koloru grafiki dla jasności ekranu [%] (u422, jak ``screenGain`` w CRM): obraz w sRGB (gamma ok. 2,2) —
    50% → 0,73, 20% → 0,48, 0% → czarny."""
    return (min(100.0, max(0.0, float(level))) / 100.0) ** (1 / 2.2)


def picture_mesh(path: str | Path, x: float, y0: float, y1: float, z0: float, z1: float, gain: float = 1.0,
                 part: tuple[float, float, float, float] | None = None, canvas: tuple[float, float] | None = None) -> trimesh.Trimesh:
    """Grafika z CRM (ekran LED, telewizor, ścianka — ``params.image``) jako mozaika kolorowych kratek na płaszczyźnie
    x = const (przodem w +X, jak front elementu), y0…y1 (od lewej widza), z0…z1. Obraz przycięty do proporcji frontu
    (bez rozciągania), zmniejszony do ``PICTURE_CELLS`` kratek i ``PICTURE_COLORS`` kolorów — kolory ścian jak w modelach
    z kart sprzętu, więc ta sama grafika jest w GLB, USDZ, widokach i MVR. ``gain`` — jasność ekranu (``screen_gain``).
    Wspólny obraz na kilka ekranów (u461, ``screenSpans`` w CRM): obraz przycięty do proporcji całości ``canvas`` (szerokość,
    wysokość), z niego część ``part`` (od lewej, od dołu, do prawej, do góry — 0–1)."""
    from PIL import Image, ImageOps

    width, height = y1 - y0, z1 - z0
    if not (width > 0 and height > 0):
        raise ValueError("Front bez wymiarów — grafika pominięta.")
    with Image.open(path) as raw:
        if raw.width * raw.height > PICTURE_MAX_PIXELS:
            raise ValueError("Grafika ma za dużo pikseli (najwyżej 4096 × 4096).")
        image = ImageOps.exif_transpose(raw).convert("RGB")
    ratio = canvas[0] / canvas[1] if canvas else width / height
    iw, ih = image.size
    if iw / ih > ratio:
        cut = max(1, int(round(ih * ratio)))
        image = image.crop(((iw - cut) // 2, 0, (iw - cut) // 2 + cut, ih))
    else:
        cut = max(1, int(round(iw / ratio)))
        image = image.crop((0, (ih - cut) // 2, iw, (ih - cut) // 2 + cut))
    if part:
        # Część wspólnego obrazu: wiersz 0 obrazu to góra, więc „od dołu” liczone od dolnej krawędzi.
        iw, ih = image.size
        a0, b0, a1, b1 = part
        left = min(int(round(a0 * iw)), iw - 1)
        top = min(int(round((1 - b1) * ih)), ih - 1)
        right = max(int(round(a1 * iw)), left + 1)
        bottom = max(int(round((1 - b0) * ih)), top + 1)
        image = image.crop((left, top, right, bottom))
    if width >= height:
        nx, ny = PICTURE_CELLS, max(1, int(round(PICTURE_CELLS * height / width)))
    else:
        nx, ny = max(1, int(round(PICTURE_CELLS * width / height))), PICTURE_CELLS
    small = image.resize((nx, ny), Image.Resampling.BOX)
    small = small.quantize(colors=PICTURE_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    pixels = np.asarray(small, dtype=np.uint8).reshape(ny, nx, 3)
    if gain < 0.999:
        pixels = np.clip(np.rint(pixels.astype(float) * max(0.0, gain)), 0, 255).astype(np.uint8)
    ys = np.linspace(y0, y1, nx + 1)
    zs = np.linspace(z1, z0, ny + 1)  # wiersz 0 obrazu — góra frontu
    gz, gy = np.meshgrid(zs, ys, indexing="ij")
    vertices = np.column_stack([np.full(gy.size, float(x)), gy.ravel(), gz.ravel()])
    r, c = np.meshgrid(np.arange(ny), np.arange(nx), indexing="ij")
    top_left = (r * (nx + 1) + c).ravel()
    top_right = top_left + 1
    bottom_left = top_left + nx + 1
    bottom_right = bottom_left + 1
    # Przodem w +X: lewy dół → prawy dół → prawy góra i lewy dół → prawy góra → lewy góra (patrząc na front).
    faces = np.empty((nx * ny * 2, 3), dtype=np.int64)
    faces[0::2] = np.column_stack([bottom_left, bottom_right, top_right])
    faces[1::2] = np.column_stack([bottom_left, top_right, top_left])
    colors = np.repeat(np.column_stack([pixels.reshape(-1, 3), np.full(nx * ny, 255, dtype=np.uint8)]), 2, axis=0)
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=colors)
    return mesh


def _picture_front(scene: Scene, item: Item, geo: Geometry, parts: list[Part]) -> tuple[float, float, float, float, float] | None:
    """Front elementu na grafikę w układzie elementu: x frontu, y0, y1 (od lewej widza), z0, z1."""
    if item.kind == "led_wall":
        entry = scene.entry(item)
        cab = entry.size_m if entry else {"w": 0.5, "h": 0.5, "d": 0.08}
        width = int(item.params["cols"]) * cab["w"]
        return 0.0, -width / 2, width / 2, 0.0, int(item.params["rows"]) * cab["h"]
    if item.kind == "tv":
        # Telewizor (u460): szyba w ramce (gotowy model Sony — szyba z modelu).
        return structures.tv_screen_rect(_tv_spec(item, scene.entry(item)))
    if item.kind == "projection_screen":
        # Ekran zwijany z sufitu (u475): biała powierzchnia obrazu; zwinięty — bez grafiki.
        return rollscreen.image_rect(rollscreen.check_spec(item.params, item.name), item.z)
    if item.kind == "banner":
        # Plakat (u557): cały front tkaniny, ``z`` elementu — górna krawędź.
        spec = banner.check_spec(item.params, item.name)
        return 0.0, -spec["width"] / 2, spec["width"] / 2, -spec["height"], 0.0
    if item.kind == "prop" and parts:
        # Gotowy model z szybą (telewizor Sony, u417): szyba w ramce, nie cały przód.
        entry = scene.entry(item)
        library = None if getattr(entry, "model_glb", None) else structures.library_model(entry, "prop")
        glass = structures.LIBRARY[library].get("screen") if library else None
        if glass:
            lift = structures.LIBRARY[library]["size"]["h"] / 2
            return glass["x"], glass["y0"], glass["y1"], glass["z0"] + lift, glass["z1"] + lift
        # Bryła zastępcza albo model z karty sprzętu (np. telewizor): przednia ściana prostopadłościanu obejmującego.
        (_, y0, z0), (x1, y1, z1) = geo.mesh(parts[0].geom_key).bounds
        return float(x1), float(y0), float(y1), float(z0), float(z1)
    return None


def _tv_spec(item: Item, entry) -> dict:
    """Telewizor z parametrów CRM (u460): przekątna (z karty albo spoza magazynu), ustawienie, stojak, wysokość środka ekranu;
    u578 — na kratownicy środek ekranu pod osią rury (``drop``) i pochył (``tilt``, przód w dół +)."""
    p = item.params
    T = structures.TV
    inches = _num(p.get("diagonal", 65.0), "diagonal")
    if not T["inches"][0] <= inches <= T["inches"][1]:
        raise ValueError(f"{item.name}: przekątna od {T['inches'][0]:g} do {T['inches'][1]:g} cali.")
    height = _num(p.get("height", 1.5), "height")
    if not T["height"][0] <= height <= T["height"][1]:
        raise ValueError(f"{item.name}: wysokość środka ekranu od {T['height'][0]:g} do {T['height'][1]:g} m.")
    tilt = _num(p.get("tilt", 0.0), "tilt")
    if not T["tilt"][0] <= tilt <= T["tilt"][1]:
        raise ValueError(f"{item.name}: pochył od {T['tilt'][0]:g}° (w górę) do {T['tilt'][1]:g}° (w dół).")
    drop = None
    if p.get("drop") is not None:
        D = T["truss"]["drop"]
        drop = _num(p["drop"], "drop")
        if not D["min"] <= drop <= D["max"]:
            raise ValueError(f"{item.name}: środek ekranu pod rurą kratownicy od {D['min']:g} do {D['max']:g} m.")
    stand = p.get("stand", "m1950e" if inches > structures.TV_STANDS["ava1500"]["inches"][1] else "ava1500")
    try:
        return structures.tv_spec(inches, entry.size_m if entry else None, structures.library_model(entry, "prop"),
                                  p.get("mount", "stand"), stand, height, tilt, drop)
    except ValueError as exc:
        raise ValueError(f"{item.name}: {exc}") from exc


def _picture_span(item: Item) -> tuple[tuple[float, float, float, float] | None, tuple[float, float] | None]:
    """Wspólny obraz na kilka ekranów (u461, ``params.image_part`` i ``params.image_canvas`` z CRM): część obrazu na tym froncie
    i wymiary całości; brak — cały obraz na froncie."""
    part, canvas = item.params.get("image_part"), item.params.get("image_canvas")
    if part is None and canvas is None:
        return None, None

    def numbers(value, n):
        ok = isinstance(value, (list, tuple)) and len(value) == n and all(
            isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in value)
        return tuple(float(v) for v in value) if ok else None

    p, c = numbers(part, 4), numbers(canvas, 2)
    if p is None or c is None or not (0 <= p[0] < p[2] <= 1 and 0 <= p[1] < p[3] <= 1) or not (c[0] > 0 and c[1] > 0):
        raise ValueError(f"{item.name}: image_part (0–1, od lewej i od dołu do prawej i do góry) i image_canvas (szerokość, wysokość > 0).")
    return p, c


def _picture_part(scene: Scene, item: Item, geo: Geometry, parts: list[Part]) -> Part | None:
    """Grafika z ``params.image`` (ścieżka pliku PNG z paczki — `package.py`) na froncie elementu; ``None`` — bez grafiki."""
    path = item.params.get("image") if item.kind in PICTURE_KINDS else None
    if not isinstance(path, str) or not path or not Path(path).is_file():
        return None
    front = _picture_front(scene, item, geo, parts)
    if front is None:
        return None
    x, y0, y1, z0, z1 = front
    x += PICTURE_GAP
    # Jasność ekranu LED i telewizora (u422, ``params.screen_level`` 0–100, brak — 100%).
    level = item.params.get("screen_level", 100)
    gain = screen_gain(level) if isinstance(level, (int, float)) and not isinstance(level, bool) else 1.0
    part, canvas = _picture_span(item)
    try:
        key = geo.register(_key("picture", path, x, y0, y1, z0, z1, round(gain, 4), *(part or ()), *(canvas or ())),
                           lambda: picture_mesh(path, x, y0, y1, z0, z1, gain, part, canvas))
    except (ValueError, OSError) as exc:  # uszkodzony albo nieobsługiwany plik — element bez grafiki, reszta sceny dalej
        note = f"{item.name}: grafika pominięta ({exc})."
        if note not in scene.notes:
            scene.notes.append(note)
        return None
    # Telewizor pochylony (u578): grafika na szybie pochyla się razem z nim.
    matrix = item.matrix() @ structures.tv_tilt_matrix(_tv_spec(item, scene.entry(item))) if item.kind == "tv" else item.matrix()
    return Part(name=f"Grafika — {item.name}"[:120], matrix=matrix, geom_key=key, mvr_class="SceneObject",
                color=COLORS["led"], item=item, layer=item.layer, catalog=None, outline="none")


def _expand_item(scene: Scene, item: Item, geo: Geometry) -> list[Part]:
    entry = scene.entry(item)
    base = item.matrix()
    p = item.params
    out: list[Part] = []

    def part(name, local, key, mvr="SceneObject", color=COLORS["prop"], outline="box", fixture=None,
             catalog=_SAME):
        out.append(Part(name=name, matrix=base @ local, geom_key=key, mvr_class=mvr, color=color,
                        item=item, layer=item.layer, catalog=item.catalog if catalog is _SAME else catalog,
                        fixture=fixture, outline=outline))

    def stand_base() -> float:
        # Statyw na podwyższeniu (u445, ``params["stand_base"]`` z CRM — wierzch podestu, sceny albo stołu pod elementem) [m].
        raw = p.get("stand_base", 0.0)
        if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or raw < 0 or raw > max(0.0, item.z):
            raise ValueError(f"{item.name}: stand_base (podwyższenie pod statywem) od 0 do wysokości elementu.")
        return float(raw)

    def stand_part(behind: float = 0.0):
        # Statyw Gravity pod urządzeniem albo skrzynią (u416, structures.py): od podłogi (od u445 — od wierzchu podwyższenia) do spodu
        # elementu, zawsze pionowo; ``behind`` (u533, belka LED pionowo) — oś sztycy za elementem w jego układzie (x) [m].
        base = stand_base()
        top = structures.stand_top(item.z - base)
        turn = math.radians(item.rz)
        matrix = item_matrix(item.x + behind * math.cos(turn), item.y + behind * math.sin(turn), base, item.rz)
        # Urządzenie (u529, jak w CRM): sztyca z panelu (``stand_pole``), drugie urządzenie na płycie innego (``stand_plate: false``)
        # — sama sztyca od gniazda; karty płyty (``stand_catalog``) i sztycy (``stand_pole_catalog``) — płyta i sztyca osobno, z kartą.
        pole = p.get("stand_pole")
        if pole is not None and pole not in structures.STAND_POLES:
            raise ValueError(f"{item.name}: stand_pole musi być 'sat3', 'sp' albo 'tls'.")
        plate = p.get("stand_plate", True)
        if not isinstance(plate, bool):
            raise ValueError(f"{item.name}: stand_plate musi być true albo false.")
        plate_card = p.get("stand_catalog") if p.get("stand_catalog") in scene.catalog else None
        pole_card = p.get("stand_pole_catalog") if p.get("stand_pole_catalog") in scene.catalog else None
        if pole is None and plate and plate_card is None and pole_card is None:
            label = "TLS P 431" if structures.gravity_pole(top) == "tls" else "SP 2332 B"
            key = geo.register(_key("stand", top), lambda: structures.stand_mesh(top))
            out.append(Part(name=f"Statyw Gravity WB 431 B + {label}", matrix=matrix, geom_key=key, mvr_class="SceneObject",
                            color=COLORS["prop"], item=item, layer=item.layer, catalog=None, fixture=None, outline="box"))
            return
        kind = pole or structures.gravity_pole(top)
        if plate:
            key = geo.register(_key("stand_plate"), lambda: structures.stand_mesh(top, kind, True, False))
            out.append(Part(name=scene.catalog[plate_card].label() if plate_card else "Płyta Gravity WB 431 B", matrix=matrix, geom_key=key,
                            mvr_class="SceneObject", color=COLORS["prop"], item=item, layer=item.layer, catalog=plate_card, fixture=None,
                            outline="box"))
        key = geo.register(_key("stand_pole", top, kind), lambda: structures.stand_mesh(top, kind, False, True))
        name = scene.catalog[pole_card].label() if pole_card else f"Sztyca {structures.STAND_POLES[kind]['label']}"
        out.append(Part(name=name, matrix=matrix, geom_key=key, mvr_class="SceneObject", color=COLORS["prop"], item=item, layer=item.layer,
                        catalog=pole_card, fixture=None, outline="box"))

    if item.kind == "stage":
        deck = p.get("deck", {"w": 1.0, "d": 2.0, "t": 0.09})
        dw, dd, dt = _num(deck["w"], "deck.w"), _num(deck["d"], "deck.d"), _num(deck["t"], "deck.t")
        width, depth, height = _num(p["width"], "width"), _num(p["depth"], "depth"), _num(p["height"], "height")
        nw, nd = round(width / dw), round(depth / dd)
        if nw < 1 or nd < 1 or abs(nw * dw - width) > 1e-6 or abs(nd * dd - depth) > 1e-6:
            raise ValueError(f"{item.name}: wymiar sceny {width}×{depth} m nie jest wielokrotnością podestu {dw}×{dd} m.")
        key = geo.register(_key("deck2", dw, dd, dt, height), lambda: deck_mesh(dw, dd, dt, height))
        deck_catalog = p.get("deck_catalog") or item.catalog
        deck_entry = scene.catalog.get(deck_catalog) if deck_catalog else None
        name = deck_entry.label() + " " + f"{dw:g}×{dd:g} m" if deck_entry else f"Podest {dw:g}×{dd:g} m"
        for i in range(nd):
            for j in range(nw):
                local = item_matrix(-dd / 2 - i * dd, -width / 2 + dw / 2 + j * dw, 0.0)
                part(name, local, key, color=COLORS["deck"], catalog=deck_catalog)
        # Obicie: `cover` (od u399) albo dawne `skirt` (wysłona tak / nie); strony — przód i boki, tylko przód albo dookoła.
        cover = p.get("cover") or ("skirt" if p.get("skirt", True) else "none")
        if cover not in ("none", *STAGE_COVERS):
            raise ValueError(f"{item.name}: cover musi być 'none', 'skirt', 'molton' albo 'hips'.")
        sides = p.get("cover_sides", "three")
        if sides not in STAGE_COVER_SIDES:
            raise ValueError(f"{item.name}: cover_sides musi być 'three', 'front' albo 'all'.")
        top_cover = p.get("top_cover") or "none"
        if top_cover not in ("none", *STAGE_TOP_COVERS):
            raise ValueError(f"{item.name}: top_cover musi być 'none', 'molton' albo 'hips'.")
        if cover != "none":
            label, default = STAGE_COVERS[cover]
            rgba = tuple(c / 255 for c in _hex_rgba(_hex(p.get("cover_color")) or default))
            covered = top_cover != "none"
            ckey = geo.register(_key("cover2", cover, sides, width, depth, height, covered),
                                lambda: stage_cover_mesh(cover, width, depth, height, sides, top=covered))
            part(label, np.eye(4), ckey, color=rgba, outline="none", catalog=p.get("skirt_catalog") if cover == "skirt" else None)
        if top_cover != "none":
            label, default = STAGE_TOP_COVERS[top_cover]
            rgba = tuple(c / 255 for c in _hex_rgba(_hex(p.get("top_color")) or default))
            tkey = geo.register(_key("stagetop", cover, sides, width, depth, height),
                                lambda: stage_top_mesh(width, depth, height, cover, sides))
            part(label, np.eye(4), tkey, color=rgba, outline="none")
        return out

    if item.kind == "stairs":
        # Schody Alustage SM-04 (u458, structures.py): moduły z ramy stalowej, stopnie z listwą; obicie jak scena (z CRM).
        w, d, h = (entry.size_m["w"], entry.size_m["d"], entry.size_m["h"]) if entry else (1.0, 0.4, 0.4)
        steps = int(p.get("steps", 2))
        cover = None
        kind, top = p.get("cover") or "none", p.get("top_cover") or "none"
        if kind not in structures.STAIRS_COVERS or top not in structures.STAIRS_TOPS:
            raise ValueError(f"{item.name}: cover musi być 'none', 'skirt', 'molton' albo 'hips', top_cover — 'none', 'molton' albo 'hips'.")
        if kind != "none" or top != "none":
            cover = {"cover": kind, "color": _hex(p.get("cover_color")) or STAGE_COVERS.get(kind, ("", "#141416"))[1],
                     "top": top, "top_color": _hex(p.get("top_color")) or STAGE_TOP_COVERS.get(top, ("", "#3b2f27"))[1]}
        look = f"{kind}:{cover['color']}:{top}:{cover['top_color']}" if cover else "-"
        key = geo.register(_key("stairs2", w, d, h, steps, look), lambda: structures.stairs_mesh(w, d, h, steps, cover))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["deck"])
        return out

    if item.kind == "led_wall":
        cab = entry.size_m if entry else {"w": 0.5, "h": 0.5, "d": 0.08}
        cw, ch, cd = cab["w"], cab["h"], cab["d"]
        cols, rows = int(p["cols"]), int(p["rows"])
        key = geo.register(_key("ledcab", cw, ch, cd), lambda: led_cabinet_mesh(cw, ch, cd))
        label = (entry.label() + f" {cw*100:g}×{ch*100:g} cm") if entry else "Kabinet LED"
        for r in range(rows):
            for c in range(cols):
                local = item_matrix(-cd / 2, -cols * cw / 2 + cw / 2 + c * cw, ch / 2 + r * ch)
                part(label, local, key, color=COLORS["led"])
        return out

    if item.kind == "truss":
        section = _num(p.get("section", 0.29), "section")
        color = COLORS["truss_black"] if p.get("black") else COLORS["truss"]
        corner = p.get("corner")
        if corner is not None:
            # Narożnik (u526, structures.py): Corner Box albo L 90° w ułożeniu ``plane`` — środek węzła w ``item.z``.
            plane = p.get("plane", "flat")
            if corner not in structures.TRUSS_CORNER_KINDS or plane not in structures.TRUSS_CORNER_PLANES:
                raise ValueError(f"{item.name}: corner musi być 'box' albo 'l', plane — 'flat', 'down' albo 'up'.")
            plane = plane if corner == "l" else "flat"
            key = geo.register(_key("truss_corner", corner, plane, bool(p.get("black"))),
                               lambda: structures.truss_corner_mesh(corner, plane, bool(p.get("black"))))
            label = entry.label() if entry else ("Narożnik Corner Box 29 × 29 cm" if corner == "box" else "Narożnik L 90° 50 × 50 cm")
            part(label, np.eye(4), key, mvr="Truss", color=color, catalog=item.catalog)
            return out
        segments = p["segments"]
        if p.get("upright"):
            # Wieża (u430): podstawa w Z = 0 elementu (``item.z`` — podłoga albo scena), odcinki pionowo od dołu, płyta 31 × 31 na górze.
            floor_plate = p.get("base") if p.get("base") in structures.TRUSS_PLATES and p.get("base") != "top" else None
            z = 0.0
            if p.get("base") == "corner":
                # Corner Box na podłodze (u528, jak ``trussTowerMeshes`` w CRM): sześcian 29 cm ze środkiem 14,5 cm nad ``item.z``,
                # z boków trawersy ``foot`` w przód i w tył (wzdłuż osi X elementu, ``structures.truss_foot_parts``).
                foot = _num(p.get("foot", 1.0), "foot")
                if not any(abs(foot - length) < 0.005 for length in structures.TRUSS_SEGMENTS):
                    lengths = " / ".join(f"{length:g}".replace(".", ",") for length in sorted(structures.TRUSS_SEGMENTS))
                    raise ValueError(f"{item.name}: foot musi być długością odcinka Quadro 290 ({lengths} m).")
                h = structures.TRUSS_CORNER["box"] / 2
                key = geo.register(_key("tower_box", bool(p.get("black"))), lambda: structures.tower_box_mesh(bool(p.get("black"))))
                base_key = p.get("base_catalog")
                catalog = base_key if base_key in scene.catalog else None
                part(scene.catalog[catalog].label() if catalog else "Narożnik Corner Box 29 × 29 cm", item_matrix(0, 0, h), key,
                     mvr="Truss", color=color, catalog=catalog)
                foot_key = p.get("foot_catalog")
                foot_catalog = foot_key if foot_key in scene.catalog else None
                fkey = geo.register(_key("truss_foot", foot, section, bool(p.get("black"))),
                                    lambda: structures.truss_foot_mesh(foot, section, bool(p.get("black"))))
                label = (scene.catalog[foot_catalog].label() if foot_catalog else "Kratownica Quadro 290") + f" {foot:g} m"
                for sign in (1.0, -1.0):
                    part(label, item_matrix(sign * (h + foot / 2), 0, h), fkey, mvr="Truss", color=color, catalog=foot_catalog)
                z = structures.TRUSS_CORNER["box"]
            elif p.get("base") not in (None, "none") and not floor_plate:
                raise ValueError(f"{item.name}: base musi być podstawą Quadro (alu60 / steel60 / heavy60 / steel80) albo 'corner'.")
            if floor_plate:
                plate = structures.TRUSS_PLATES[floor_plate]
                key = geo.register(_key("plate", floor_plate), lambda b=floor_plate: structures.plate_mesh(b))
                base_key = p.get("base_catalog")
                catalog = base_key if base_key in scene.catalog else None
                part(scene.catalog[catalog].label() if catalog else plate["label"], np.eye(4), key,
                     color=tuple(c / 255 for c in _hex_rgba(plate["color"])), catalog=catalog)
                z = plate["thickness"]
            for seg_key in segments:
                seg = scene.catalog[seg_key]
                length = seg.size_m["d"]
                key = geo.register(_key("truss_up", length, section, bool(p.get("black"))),
                                   lambda L=length: structures.truss_mesh(L, section, bool(p.get("black")), True))
                part(seg.label() + f" {length:g} m", item_matrix(0, 0, z + length / 2), key, mvr="Truss", color=color, catalog=seg_key)
                z += length
            if p.get("top_plate"):
                plate = structures.TRUSS_PLATES["top"]
                key = geo.register(_key("plate", "top"), lambda: structures.plate_mesh("top"))
                part(plate["label"], item_matrix(0, 0, z), key, color=color, catalog=None)
            return out
        total = sum(scene.catalog[s].size_m["d"] for s in segments)
        y = -total / 2
        for seg_key in segments:
            seg = scene.catalog[seg_key]
            length = seg.size_m["d"]
            # Alustage System Quadro 290 (structures.py): rury, diagonale, złącza stożkowe — kolory części w siatce.
            key = geo.register(_key("truss", length, section, bool(p.get("black"))),
                               lambda L=length: structures.truss_mesh(L, section, bool(p.get("black"))))
            part(seg.label() + f" {length:g} m", item_matrix(0, y + length / 2, 0), key, mvr="Truss",
                 color=color, catalog=seg_key)
            y += length
        # Horyzont (u448, jak ``trussHorizon`` w CRM): tkanina od wierzchu kratownicy do podłogi na całej długości, 5 cm za
        # kratownicą (``back`` — strona przeciwna do przodu elementu) albo przed nią (``front``), 2 cm grubości; od u468 w kolorze
        # ``horizon_color`` i w fałdach (``horizon_folds`` na metr) — najbliższy punkt tkaniny 5 cm od kratownicy.
        side = {"back": -1.0, "front": 1.0}.get(p.get("horizon")) if p.get("horizon") is not None else 0.0
        if side is None:
            raise ValueError(f"{item.name}: horizon musi być 'back' albo 'front'.")
        if side:
            top = item.z + section / 2
            waves, amplitude = horizon_waves(total, horizon_folds(p.get("horizon_folds")))
            depth = HORIZON["thickness"] + 2 * amplitude
            x = side * (section / 2 + HORIZON["gap"] + depth / 2)
            if waves:
                hkey = geo.register(_key("horizon", total, top, waves, amplitude), lambda: horizon_mesh(total, top, waves, amplitude))
            else:
                hkey = geo.register(_key("horizon", total, top), lambda: box((HORIZON["thickness"], total, top), (0.0, 0.0, top / 2)))
            cloth = _hex(p.get("horizon_color")) or HORIZON["color"]
            part("Horyzont", item_matrix(x, 0, -item.z), hkey, color=tuple(c / 255 for c in _hex_rgba(cloth)), catalog=None)
        return out

    if item.kind == "lift":
        height = _num(p["height"], "height")
        # Work Pro LW 265 D (structures.py): podpory 1,8 × 1,8 m, 5 sekcji, korba, widły na wysokości ``height``.
        key = geo.register(_key("lift", height), lambda: structures.lift_mesh(height))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["lift"])
        return out

    if item.kind == "fixture":
        s = entry.size_m
        ftype = p.get("type", "moving_head")
        look = structures.fixture_look(entry)
        # Ustawienie głowicy (u413): [pochylenie, obrót] w stopniach, brak — domyślne (głowica 45° w przód, PAR w górę).
        raw_aim = p.get("aim")
        if raw_aim is not None and (not isinstance(raw_aim, (list, tuple)) or len(raw_aim) != 2):
            raise ValueError(f"{item.name}: aim musi być [pochylenie, obrót].")
        aim = structures.clamp_aim(ftype, [_num(v, "aim") for v in raw_aim] if raw_aim is not None else None)
        # Lampa retro, belka LED, PAR (u414): komórki / sekcje / diody i układ z karty — z edytora w parametrach elementu,
        # z katalogu CRM w ``CatalogEntry.light``.
        light = getattr(entry, "light", None) or {}
        raw_cells = p.get("cells", light.get("cells"))
        cells = None
        if raw_cells is not None:
            value = _num(raw_cells, "cells")
            if value != int(value) or not 1 <= value <= 64:
                raise ValueError(f"{item.name}: cells musi być liczbą całkowitą od 1 do 64.")
            cells = int(value)
        layout = p.get("layout", light.get("layout"))
        if layout is not None and layout not in ("hex", "line"):
            raise ValueError(f"{item.name}: layout musi być 'hex' albo 'line'.")
        # Portman P1 / P2 EVO (u439, structures.py): bryła z rysunków producenta (marka i model karty), nie z wymiarów karty.
        portman = structures.portman_model(entry) if structures.fixture_kind(ftype) == "retro" else None
        # Głowa ruchoma wash (u455): liczba diod z nazwy karty („19x15” — 19 diod w głowicy).
        leds = structures.led_count(entry) if structures.fixture_kind(ftype) == "moving_head" and look == "cells" else None
        # Claypaky A.leda B-EYE K10 (u470, structures.py): bryła z rysunku producenta (marka i model karty), nie z wymiarów karty.
        bee_eye = structures.bee_eye_model(entry) if structures.fixture_kind(ftype) == "moving_head" else None
        # Stairville BSW-350 LED (u498, structures.py): bryła z rysunku producenta (marka i model karty), nie z wymiarów karty.
        bsw = structures.bsw_model(entry) if structures.fixture_kind(ftype) == "moving_head" and not bee_eye else None
        # Głowy ruchome z opisu (u499, structures.py ``HEAD_MODELS``): SHEHDS 19x15, IMRELAX 300 W.
        head = structures.head_model(entry) if structures.fixture_kind(ftype) == "moving_head" and not (bee_eye or bsw) else None
        # Stairville RevueLED 150 Profile (u531, structures.py): projektor z instrukcji i zdjęć producenta, nie z wymiarów karty.
        revue = structures.revue_model(entry) if structures.fixture_kind(ftype) == "gobo" else None
        # Cameo Matrix Panel 3 WW (u532, structures.py): lampa retro z rysunku producenta, nie z wymiarów karty.
        matrix = structures.matrix_model(entry) if structures.fixture_kind(ftype) == "retro" and not portman else None
        # Ściana z paneli Matrix bez pałąków (u534, jak w CRM): panele bez szczelin, rzędami od góry, od lewej patrząc na front — każdy
        # osobno (w MVR urządzenie z kolejnym adresem DMX: ``fixture["panel"]``); stojąca — spód na ``z``, wisząca — wierzch.
        raw_wall = p.get("matrix_wall", False)
        if not isinstance(raw_wall, bool):
            raise ValueError(f"{item.name}: matrix_wall musi być true albo false.")
        if matrix and raw_wall:
            size = {}
            for name, top in (("matrix_cols", structures.MATRIX_WALL["cols"]), ("matrix_rows", structures.MATRIX_WALL["rows"])):
                raw = p.get(name, 1)
                if isinstance(raw, bool) or not isinstance(raw, (int, float)) or raw != int(raw) or not 1 <= raw <= top:
                    raise ValueError(f"{item.name}: {name} od 1 do {top}.")
                size[name] = int(raw)
            mount = p.get("mount", "hanging")
            if mount not in ("hanging", "standing"):
                raise ValueError(f"{item.name}: mount musi być 'hanging' albo 'standing'.")
            key = geo.register(_key("fx", "matrix3ww", "panel"), structures.matrix_panel_mesh)
            panels = structures.matrix_wall_panels(size["matrix_cols"], size["matrix_rows"], mount)
            for k, (py, pz) in enumerate(panels):
                part(entry.label(), item_matrix(0, py, pz), key, mvr="Fixture", color=COLORS["fixture"],
                     fixture={"mount": mount, "type": ftype, "panel": k})
            if p.get("stand") and mount == "standing":
                stand_part()
            return out
        mount = p.get("mount", "hanging")
        if mount not in ("hanging", "standing"):
            raise ValueError(f"{item.name}: mount musi być 'hanging' albo 'standing'.")
        # Belka LED pionowo (u533, jak w CRM): stojąca na końcu albo na statywie (wisi od wierzchu sztycy, sztyca za belką).
        raw_upright = p.get("upright", False)
        if not isinstance(raw_upright, bool):
            raise ValueError(f"{item.name}: upright musi być true albo false.")
        upright = None
        if raw_upright and mount == "standing" and structures.fixture_kind(ftype) == "bar":
            upright = "stand" if p.get("stand") else "upright"
        uploaded = _model_key(geo, entry, hanging=True)
        key = uploaded or geo.register(
            _key("fx", ftype, look, s["w"], s["d"], s["h"], aim[0], aim[1], cells or 0, layout or "", portman or "", leds or 0,
                 *((bee_eye,) if bee_eye else ()), *((bsw,) if bsw else ()), *((head,) if head else ()), *((revue,) if revue else ()),
                 *((matrix,) if matrix else ()), *((upright,) if upright else ())),
            lambda: structures.fixture_mesh(ftype, look, s["w"], s["d"], s["h"], aim, cells, layout, portman, leds, bee_eye, bsw, head,
                                            revue, matrix, upright))
        local = np.eye(4) if mount == "hanging" else ROT_X_180
        # Portman P2 EVO stojąca (nie na statywie): na podstawie z zestawu z gniazdem i przedłużką — lampa 207 mm wyżej.
        on_base = portman == "p2" and mount == "standing" and not p.get("stand") and not uploaded
        if on_base:
            local = item_matrix(0, 0, structures.PORTMAN_P2["lift"]) @ local
        part(entry.label(), local, key, mvr="Fixture", color=COLORS["fixture"], fixture={"mount": mount, "type": ftype})
        if on_base:
            bkey = geo.register(_key("portman-base"), structures.portman_base_mesh)
            part("Podstawa Portman P2 EVO z przedłużką", np.eye(4), bkey, color=COLORS["fixture"], catalog=None)
        if p.get("stand") and mount == "standing":
            stand_part(structures.bar_stand_offset(s["h"]) if upright == "stand" else 0.0)
        return out

    if item.kind == "speaker":
        s = entry.size_m
        count = int(p.get("count", 1))
        stack = p.get("stack", "ground")
        if stack not in ("ground", "stand", "flown"):
            raise ValueError(f"{item.name}: stack musi być 'ground', 'stand' albo 'flown'.")
        if stack == "stand" and item.z - stand_base() > 0.1:
            stand_part()
        # Sztyca w gnieździe na wierzchu stosu (u438, structures.py): Gravity SP 2332 B albo TLS P 431 od wierzchu górnej skrzyni.
        pole = speaker_pole(item, entry)
        if pole:
            z0, z1, pole_kind = pole
            pkey = geo.register(_key("subpole", z0, z1), lambda: structures.pole_mesh(z0, z1))
            out.append(Part(name=f"Sztyca Gravity {structures.GRAVITY_POLE_LABEL[pole_kind]}", matrix=item_matrix(item.x, item.y, item.z, item.rz),
                            geom_key=pkey, mvr_class="SceneObject", color=COLORS["prop"], item=item, layer=item.layer, catalog=None,
                            fixture=None, outline="box"))
        uploaded = _model_key(geo, entry)
        rig = meyer.rig(item, entry)
        if rig:
            # Meyer Sound (meyer.py): skrzynie z plików CAD producenta (albo model z karty), rama MG-MINA/LINA albo MG-LEOPARD/900,
            # wózek MCF-900 i łączniki GuideALinks w położeniach z olinowania — jak w edytorze wizualizacji.
            grouped = speaker_array(item, entry)  # te same błędy parametrów grona co w tabeli MAPP 3D
            model = rig.model
            key = uploaded or geo.register(_key("meyer", model), lambda: meyer.cabinet_mesh(model))
            lift = item_matrix(0, 0, -rig.cabinet.height / 2) if uploaded else np.eye(4)  # model z karty: dół w z = 0
            # Skrzynia tyłem w stosie (u437) — obrócona wokół swojego środka razem z olinowaniem; LINA (system liniowy, od u444 także
            # na jarzmie i uchwycie U) zawsze przodem.
            cabinets = None if rig.array or grouped or model == "LINA" else speaker_cabinets(item, len(rig.cabinets))
            turns = [ROT_Z_180 if cabinets and cabinets[k].rear else np.eye(4) for k in range(len(rig.cabinets))]
            for pose, turn in zip(rig.cabinets, turns):
                part(entry.label(), meyer.pose_matrix(pose) @ turn @ lift, key, color=COLORS["speaker"])
            # Olinowanie MRK-900 na każdej 900-LFC (bez niego skrzynia ma tylko uchwyty) — nie przy modelu z karty sprzętu.
            rigging = meyer.rigging_mesh() if rig.rigging and not uploaded else None
            if rigging is not None:
                rkey = geo.register("meyer:rig-900", lambda: rigging)
                for pose, turn in zip(rig.cabinets, turns):
                    part(meyer.RIGGING_LABEL, meyer.pose_matrix(pose) @ turn, rkey, color=COLORS["speaker"], outline="none", catalog=None)
            if rig.grid and rig.grid_model == meyer.LFC_GRID:
                part(meyer.LFC_GRID_LABEL, meyer.grid_matrix(rig.grid), geo.register("meyer:grid-900", meyer.lfc_grid_mesh),
                     color=COLORS["speaker"], catalog=None)
            elif rig.grid:
                part(meyer.GRID_LABEL, meyer.grid_matrix(rig.grid), geo.register("meyer:grid", meyer.grid_mesh),
                     color=COLORS["speaker"], catalog=None)
            if rig.caster:
                part(meyer.CASTER_LABEL, meyer.pose_matrix(rig.caster), geo.register("meyer:caster-900", meyer.caster_mesh),
                     color=COLORS["speaker"], catalog=None)
            if rig.links:
                links = rig.links
                part(meyer.LINKS_LABEL, np.eye(4), geo.register(meyer.links_key(links), lambda: meyer.links_mesh(links)),
                     color=COLORS["speaker"], outline="none", catalog=None)
            # Jarzmo MYA-MINA/LINA, płytki MPA, uchwyt U MUB-MINA/LINA i adapter na sztycę (u438) — części bez pozycji magazynu.
            if rig.hardware:
                for hw_kind, pose in rig.hardware.parts:
                    hkey = geo.register(f"meyer:{hw_kind}", lambda k=hw_kind: meyer.hardware_mesh(k))
                    part(meyer.HARDWARE_PART_LABELS[hw_kind], meyer.pose_matrix(pose), hkey, color=COLORS["speaker"], catalog=None)
            return out
        library = None if uploaded else structures.library_model(entry)
        # KS212C na boku (u443): bryła położona na lewym boku, skrzynie co szerokość skrzyni (nóżki w gniazdach skrzyni niżej).
        laid = library == "QSC-KS212C" and speaker_laid(item, entry)
        if laid:
            library = "QSC-KS212C-side"
        step = structures.QSC_KS_SIDE["pitch"] if laid else s["h"]
        model_mesh = structures.library_mesh(library) if library else None
        if model_mesh is not None:
            # Gotowy model z pliku CAD producenta (ULTRA-X40, ART 932-A, SUB 8004-AS) w miejscu skrzyni z karty (dół w z = 0):
            # dołem na spodzie skrzyni (nóżki SUB 8004-AS na podłodze), podwieszony — wierzchem pod punktem zawieszenia.
            lib_h = structures.LIBRARY[library]["size"]["h"]
            lift = s["h"] - lib_h / 2 if stack == "flown" else lib_h / 2
            key = geo.register(_key("lib", library, lift), lambda: model_mesh.apply_translation((0.0, 0.0, lift)))
        else:
            key = uploaded or geo.register(_key("cab", s["w"], s["d"], s["h"]), lambda: cabinet_mesh(s["w"], s["d"], s["h"]))
        arr = speaker_array(item, entry)
        if arr:
            # Grono (arrays.py): skrzynie wiszą od ramy z kątami między skrzyniami, jak w MAPP 3D.
            for local in box_matrices(arr, s["d"], s["h"], stack == "flown"):
                part(entry.label(), local, key, color=COLORS["speaker"])
            return out
        # Skrzynia tyłem (u437, kolejność od góry) — obrócona o 180° wokół swojego środka.
        cabinets = speaker_cabinets(item, count)
        for k in range(count):
            z = -(k + 1) * s["h"] if stack == "flown" else k * step
            turn = ROT_Z_180 if cabinets[k if stack == "flown" else count - 1 - k].rear else np.eye(4)
            part(entry.label(), item_matrix(0, 0, z) @ turn, key, color=COLORS["speaker"])
        return out

    if item.kind == "mirror_ball":
        # Kula lustrzana (u452, structures.py): średnica, silnik i łańcuch (u555) z CRM; z — punkt zawieszenia (wierzch silnika), kula
        # pod nim (z łańcuchem — niżej o jego długość).
        d = _num(p.get("diameter", entry.size_m["w"] if entry and entry.size_m else 0.5), "diameter")
        if not 0.1 <= d <= 1.5:
            raise ValueError(f"{item.name}: średnica kuli od 0,1 do 1,5 m.")
        motor = p.get("motor", "small" if d < structures.MIRROR_BALL["large_from"] else "large")
        motor = None if motor in (None, "none") else motor
        if motor not in (None, *structures.MIRROR_BALL["motors"]):
            raise ValueError(f"{item.name}: motor musi być 'small', 'large' albo 'none'.")
        chain = _num(p.get("chain", 0.0), "chain")
        if not 0 <= chain <= structures.MIRROR_BALL["chain"]["max"]:
            raise ValueError(f"{item.name}: łańcuch kuli od 0 do {structures.MIRROR_BALL['chain']['max']:g} m.")
        names = ("mirror-ball", d, motor or "none") + ((chain,) if chain > 0 else ())
        key = geo.register(_key(*names), lambda: structures.mirror_ball_mesh(d, motor, chain))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["mirror"])
        return out
    if item.kind == "stanchion":
        # Słupki z kordonem (u454, structures.py): liczba, rozstaw, kordon i słupki z CRM; podstawa na ``z``.
        S = structures.STANCHION
        count = _num(p.get("count", 4), "count")
        if count != int(count) or not S["count"][0] <= count <= S["count"][1]:
            raise ValueError(f"{item.name}: od {S['count'][0]} do {S['count'][1]} słupków.")
        spacing = _num(p.get("spacing", 1.4), "spacing")
        if not S["spacing"][0] <= spacing <= S["spacing"][1]:
            raise ValueError(f"{item.name}: rozstaw słupków od {S['spacing'][0]} do {S['spacing'][1]} m.")
        rope, post = p.get("rope", "red"), p.get("post", "gold")
        if rope not in S["ropes"] or post not in S["posts"]:
            raise ValueError(f"{item.name}: rope musi być 'red' albo 'gold', post — 'gold' albo 'chrome'.")
        n = int(count)
        key = geo.register(_key("stanchion", n, spacing, rope, post), lambda: structures.stanchion_mesh(n, spacing, rope, post))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["stanchion"])
        return out
    if item.kind == "furniture":
        # Meble i parawany (u471, furniture.py): rodzaj, wymiary i ustawienia rozstrzygnięte w CRM; spód na ``z``.
        spec = furniture.check_spec(p, item.name)
        key = geo.register(_key("furniture", *(spec[k] for k in ("type", "w", "d", "h", "seats", "color", "style", "panels", "fold", "thickness"))),
                           lambda: furniture.furniture_mesh(spec))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["furniture"])
        return out
    if item.kind == "attraction":
        # Atrakcje (u477, attractions.py): stół do gry, koło, fotolustro z lampą albo ścianka; wymiary i ustawienia rozstrzygnięte
        # w CRM; spód na ``z``.
        spec = attractions.check_spec(p, item.name)
        key = geo.register(_key("attraction", *(spec[k] for k in ("type", "w", "d", "h", "color", "wheel", "wheel_d", "chips", "lamp", "side",
                                                                  "curve"))),
                           lambda: attractions.attraction_mesh(spec))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["attraction"])
        return out
    if item.kind == "scenery":
        # Scenografia (u523, scenery.py): płyta z obrysu z nadrukiem Art Deco; kształt, strona, grubość, kolor i nadruk z CRM; spód
        # na ``z``.
        spec = scenery.check_spec(p, item.name)
        look = tuple(spec[k] for k in ("piece", "side", "thickness", "color", "accent", "print"))
        if spec["piece"] == falling_star.PIECE:
            # Spadająca gwiazda (u558): ogon, gwiazda z rowkami i dwie podstawy osobno — części z kartą magazynu (``tail_catalog``,
            # ``star_catalog``, ``base_catalog``); jedna pozycja na cały dekor (``set_catalog``) — na ogonie, reszta bez karty.
            cards = {k: p.get(k) if p.get(k) in scene.catalog else None for k in ("set_catalog", "star_catalog", "tail_catalog", "base_catalog")}
            whole = cards["set_catalog"]
            names = {"tail": "Ogon spadającej gwiazdy", "star": "Gwiazda złota", "base0": "Podstawa gwiazdy", "base1": "Podstawa gwiazdy"}
            for which in scenery.FALLING_STAR_PARTS:
                card = (whole if which == "tail" else None) if whole else cards[f"{which.rstrip('01')}_catalog"]
                key = geo.register(_key("scenery", *look, which), lambda which=which: scenery.scenery_mesh(spec, which))
                label = scene.catalog[card].label() if card else f"{names[which]} — {item.name}"
                part(label[:120], np.eye(4), key, color=COLORS["scenery"], catalog=card)
            return out
        key = geo.register(_key("scenery", *look), lambda: scenery.scenery_mesh(spec))
        part(item.name, np.eye(4), key, color=COLORS["scenery"])
        return out
    if item.kind == "banner":
        # Plakat (u557, banner.py): tkanina (grafika na froncie — ``_picture_front``), tunele z rurkami i obejmy; na statywach — płyta
        # WB 431 B, sztyca TLS P 431 i przedłużka 50 cm w osi sztycy za plakatem (karty ``stand_catalog``, ``stand_pole_catalog``,
        # ``ext_catalog`` — części z kartą, lista sprzętu w raporcie); ``z`` — górna krawędź, spód statywów na ``stand_base``.
        spec = banner.check_spec(p, item.name)
        key = geo.register(_key("banner_fabric", spec["width"], spec["height"]), lambda: banner.fabric_mesh(spec))
        part(item.name, np.eye(4), key, color=COLORS["banner"], catalog=None)
        sides = tuple(side for side, _ in banner.stands(spec))
        key = geo.register(_key("banner", spec["width"], spec["height"], *sides), lambda: banner.banner_mesh(spec, False))
        part(f"Rurki 35 mm i obejmy — {item.name}"[:120], np.eye(4), key, catalog=None)
        if sides:
            base = stand_base()
            top = structures.stand_top(banner.pole_top(item.z) - base)
            cards = [p.get(k) if p.get(k) in scene.catalog else None for k in ("stand_catalog", "stand_pole_catalog", "ext_catalog")]
            names = ["Płyta Gravity WB 431 B", f"Sztyca {structures.STAND_POLES['tls']['label']}", "Przedłużka sztycy 50 cm"]
            keys = [geo.register(_key("stand_plate"), lambda: structures.stand_mesh(top, "tls", True, False)),
                    geo.register(_key("stand_pole", top, "tls"), lambda: structures.stand_mesh(top, "tls", False, True)),
                    geo.register(_key("banner_ext"), banner.extension_mesh)]
            turn = math.radians(item.rz)
            for _side, y in banner.stands(spec):
                wx = item.x + banner.POLE_X * math.cos(turn) - y * math.sin(turn)
                wy = item.y + banner.POLE_X * math.sin(turn) + y * math.cos(turn)
                heights = (base, base, item.z - banner.EXT_DROP)
                for card, label, key, z in zip(cards, names, keys, heights):
                    out.append(Part(name=scene.catalog[card].label() if card else label, matrix=item_matrix(wx, wy, z, item.rz), geom_key=key,
                                    mvr_class="SceneObject", color=COLORS["prop"], item=item, layer=item.layer, catalog=card, fixture=None,
                                    outline="box"))
        return out
    if item.kind == "projection_screen":
        # Ekran zwijany z sufitu (u475, rollscreen.py): kaseta albo maskownica na suficie (``z``), płótno w dół do dolnej krawędzi.
        spec = rollscreen.check_spec(p, item.name)
        bottom = rollscreen.layout(spec, item.z)["bottom"]
        key = geo.register(_key("roll_screen", spec["width"], spec["format"], spec["casing"], spec["rolled"], round(bottom, 4)),
                           lambda: rollscreen.roll_screen_mesh(spec, item.z))
        part(item.name, np.eye(4), key, color=COLORS["projection_screen"])
        return out
    if item.kind == "dancers":
        # Bawiący się goście (u559, dancers.py): obrys parkietu i osoby z gotowej listy CRM — postać w skali wzrostu w miejscu osoby,
        # obrócona o jej kierunek; spód na ``z``.
        spec = dancers.check_spec(p, item.name)
        key = geo.register(_key("dancers_border", spec["length"], spec["width"]), lambda: dancers.border_mesh(spec["length"], spec["width"]))
        part(f"Parkiet — {item.name}"[:120], np.eye(4), key, color=COLORS["dancers"], catalog=None)
        for i, d in enumerate(spec["people"]):
            key = geo.register(_key("dancer", d["pose"], d["body"], int(d["dress"]), d["color"], d["height"]), lambda d=d: dancers.person_mesh(d))
            label = f"{'Kobieta' if d['body'] == 'female' else 'Mężczyzna'} {i + 1} — {item.name}"
            part(label[:120], item_matrix(d["x"], d["y"], 0.0, d["yaw"]), key, color=COLORS["dancers"], catalog=None)
        return out
    if item.kind == "person":
        # Postać na scenie (u472, people.py): rola z instrumentem, wzrost i kolory z CRM; stopy na ``z``.
        spec = people.check_spec(p, item.name)
        key = geo.register(_key("person", *(spec[k] for k in ("role", "body", "height", "color", "accent"))), lambda: people.person_mesh(spec))
        part(item.name, np.eye(4), key, color=COLORS["person"])
        return out
    if item.kind == "tv":
        # Telewizor (u460, structures.py): obudowa z karty (korpus) albo z przekątnej, Sony FW-85BZ40L — gotowy model z pliku
        # producenta (bez pliku — obudowa z wymiarów modelu); osobno stojak, nóżki, uchwyt ścienny albo uchwyt na kratownicę (u578).
        # Pochył (u578): obudowa (gotowy model — macierzą) i szyny VESA wokół osi pochyłu.
        spec = _tv_spec(item, entry)
        library = structures.library_model(entry, "prop") if spec["model"] else None
        model_mesh = structures.library_mesh(library) if library else None
        X, Z, A, PX = spec["x"], spec["center"], spec["tilt"], spec["px"]
        if model_mesh is not None:
            key = geo.register(_key("lib-tv", library, X, Z), lambda: model_mesh.copy().apply_translation((X, 0.0, Z)))
            body_matrix = structures.tv_tilt_matrix(spec)
        else:
            body = _key("tv", spec["inches"], spec["w"], spec["h"], spec["d"], spec["sw"], spec["sh"], spec["sy"], spec["dz"], X, Z, A, PX)
            key = geo.register(body, lambda: structures.tv_body_mesh(spec))
            body_matrix = np.eye(4)
        part(entry.label() if entry else item.name, body_matrix, key, color=COLORS["tv"])
        mount, stand = spec["mount"], spec["stand"]
        mkey = geo.register(_key("tv-mount", mount, stand if mount == "stand" else "", spec["inches"], spec["w"], spec["h"], X, Z, A, PX),
                            lambda: structures.tv_mount_mesh(spec))
        mname = (f"Stojak {structures.TV_STANDS[stand]['label']}" if mount == "stand"
                 else "Nóżki telewizora" if mount == "feet" else "Uchwyt telewizora na kratownicę" if mount == "truss"
                 else "Uchwyt ścienny telewizora")
        part(mname, np.eye(4), mkey, color=COLORS["tv_stand"], catalog=None)
        return out
    if item.kind == "dj_booth":
        s = entry.size_m
        if structures.dj_booth_look(entry) == "gravity":
            # Stół Gravity FDJT 01 (u560, dj_desk.py): stół z półkami (karta stołu), laptop i urządzenia na blacie — części z kartą
            # magazynu (``controller_catalog``, ``mixer_catalog``, ``turntable_catalog`` × 2); laptop i urządzenia od wierzchu blatu.
            spec = dj_desk.check_spec(p, item.name)
            names = {"laptop": "Laptop na półce", "controller": "Pioneer DJ DDJ-FLX10", "mixer": "Pioneer DJM-900NXS",
                     "turntable0": "Reloop RP-8000 MK2", "turntable1": "Reloop RP-8000 MK2"}
            fields = {"controller": "controller_catalog", "mixer": "mixer_catalog", "turntable0": "turntable_catalog", "turntable1": "turntable_catalog"}
            for which in dj_desk.parts_of(spec):
                key = geo.register(_key("dj-gravity", *dj_desk.part_key(spec, which)), lambda which=which: dj_desk.part_mesh(spec, which))
                local = np.eye(4)
                local[2, 3] = dj_desk.part_z(spec, which)
                if which == "desk":
                    part(entry.label(), local, key, color=COLORS["dj"])
                    continue
                card = p.get(fields[which]) if which in fields else None
                card = card if card in scene.catalog else None
                label = scene.catalog[card].label() if card else f"{names[which]} — {item.name}"
                part(label[:120], local, key, color=COLORS["dj"], outline="none", catalog=card)
            return out
        key = _model_key(geo, entry)
        if key is None and structures.dj_booth_look(entry) == "one-leg":
            # Stanowisko „na jednej nodze” (u450, structures.py): blat z kompletem (2 × RP-8000 MK2, DJM-900NXS, DDJ-XP2 na plexi).
            key = geo.register(_key("dj-one-leg", s["w"], s["d"], s["h"]), lambda: structures.dj_booth_mesh(s["w"], s["d"], s["h"]))
        key = key or geo.register(_key("dj", s["w"], s["d"], s["h"]), lambda: dj_mesh(s["w"], s["d"], s["h"]))
        part(entry.label(), np.eye(4), key, color=COLORS["dj"])
        return out

    if item.kind in ("table_round", "table_rect"):
        # Obrus, krzesła i nakrycie (u402–u403, ``tableware.py``): stół, a przy każdym miejscu krzesło i nakrycie — te same bryły
        # z kolorami ścian (w GLB instancje), nakrycie od krawędzi stołu (krzesło przesunięte o ``chair_offset`` w stronę stołu).
        dress = tableware.dressing(p, item.name)
        if item.kind == "table_round":
            table = RoundTable(**{k: v for k, v in p.items() if k in RoundTable.__dataclass_fields__})
            key = geo.register(_key("tround", table.diameter, *dress.key()),
                               lambda: tableware.table_body_mesh(True, table.diameter, table.diameter, table.height, dress))
            part(item.name, np.eye(4), key, color=tableware.rgba(dress.cloth_color), outline="circle_table")
            seats = round_table_chairs(table)
        else:
            table = RectTable(**{k: v for k, v in p.items() if k in RectTable.__dataclass_fields__})
            key = geo.register(_key("trect", table.length, table.width, *dress.key()),
                               lambda: tableware.table_body_mesh(False, table.width, table.length, table.height, dress))
            part(item.name, np.eye(4), key, color=tableware.rgba(dress.cloth_color), outline="rect_table")
            seats = rect_table_chairs(table)
        ckey = geo.register(_key(*tableware.chair_key(dress)), lambda: tableware.chair_mesh(dress))
        place = tableware.place_mesh(dress)
        pkey = geo.register(_key(*tableware.place_key(dress)), lambda: place) if place is not None else None
        top = tableware.place_top(dress, table.height)
        # Serweta przewieszona przez krawędź pod nakryciem i wianek na środku stołu (u473); nazwy „Nakrycie …” — bez nich USDZ
        # i widok sceny z widowni (jak nakrycie).
        round_table = item.kind == "table_round"
        radius = table.diameter / 2 if round_table else None
        drape = tableware.drape_mesh(dress, radius, tableware.cloth_extra(dress))
        dkey = geo.register(_key("drape", "flat" if radius is None else radius, tableware.cloth_extra(dress), dress.place_size, dress.drape),
                            lambda: drape) if drape is not None else None
        for seat in seats:
            part("Krzesło", item_matrix(seat.x, seat.y, 0.0, seat.rz), ckey, color=tableware.rgba(dress.chair_color), outline="none",
                 catalog=None)
            f = math.radians(seat.rz)
            at = item_matrix(seat.x + math.cos(f) * table.chair_offset, seat.y + math.sin(f) * table.chair_offset, top, seat.rz)
            if dkey:
                part("Nakrycie — serweta", at, dkey, color=tableware.rgba(dress.drape), outline="none", catalog=None)
            if pkey:
                part("Nakrycie", at, pkey, color=tableware.rgba(tableware.WARE["plate"]), outline="none", catalog=None)
        wreath = tableware.wreath_mesh(dress)
        if wreath is not None:
            wkey = geo.register(_key("wreath", dress.wreath, dress.wreath_size, dress.wreath_candles, dress.wreath_color), lambda: wreath)
            for sx, sy in tableware.wreath_spots(round_table, table.diameter if round_table else table.length):
                part("Nakrycie — wianek", item_matrix(sx, sy, top, 0.0), wkey, color=tableware.rgba(dress.wreath_color), outline="none",
                     catalog=None)
        return out

    if item.kind == "dance_floor":
        length, width = _num(p["length"], "length"), _num(p["width"], "width")
        surface = floor_spec(p.get("floor"))
        if surface and length > 0 and width > 0:
            # Nawierzchnia z edytora (u407): wzór albo próbka ze zdjęcia na wierzchu płyty 5 mm — próbki od narożnika (0, −szer./2),
            # jak w edytorze; oś X wzoru wzdłuż parkietu.
            sample = floor_sample(p.get("floor"))
            kind, color, _ = surface

            def surfaced() -> trimesh.Trimesh:
                mesh = floor_pattern_mesh([[(0.0, 0.0), (length, 0.0), (length, width), (0.0, width)]], kind, color, 0.0, 0.005, sample)
                mesh.apply_translation((0.0, -width / 2, 0.005))
                return mesh

            key = geo.register(_key("floor", length, width, kind, color, *(sample or ())), surfaced)
            part(item.name, np.eye(4), key, color=tuple(c / 255 for c in _hex_rgba(color)))
            return out
        key = geo.register(_key("floor", length, width), lambda: box((length, width, 0.005), (length / 2, 0, 0.0025)))
        part(item.name, np.eye(4), key, color=COLORS["dance_floor"])
        return out

    # Wyposażenie bufetu z CRM (u540, ``tableware.py``): bemar prostokątny / okrągły, ekspres do kawy, szklanki, patera z ciastem —
    # bryła jak w edytorze, dołem na blacie (wysokość elementu), w skali z CRM (przepełniony bufet — mniejsze naczynia).
    ware = p.get("ware")
    if ware is not None:
        if ware not in tableware.BUFFET_WARES:
            raise ValueError(f"{item.name}: wyposażenie bufetu musi być jednym z {', '.join(tableware.BUFFET_WARES)}.")
        scale = _num(p.get("scale", 1.0), "scale")
        count = int(_num(p.get("count", 0), "count"))
        cols = int(_num(p.get("cols", 1), "cols"))
        if not 0.05 <= scale <= 1.0 or not 0 <= count <= 60 or not 1 <= cols <= 6:
            raise ValueError(f"{item.name}: nieprawidłowe wyposażenie bufetu (skala 0,05–1, szklanki 0–60, kolumny 1–6).")
        key = geo.register(_key("ware", ware, scale, count, cols), lambda: tableware.buffet_ware_mesh(ware, scale, count, cols))
        part(item.name, np.eye(4), key, color=COLORS["prop"])
        return out

    # prop: wymiary z katalogu albo z params["size"] (element bez powiązania z magazynem); model z karty, gotowy model z pliku
    # CAD producenta (telewizor Sony FW-85BZ40L, u417 — dołem na wysokości elementu) albo prostopadłościan
    s = entry.size_m if entry else p.get("size", {"w": 0.5, "d": 0.5, "h": 0.5})
    key = _model_key(geo, entry)
    library = None if key else structures.library_model(entry, "prop")
    model_mesh = structures.library_mesh(library) if library else None
    if model_mesh is not None:
        lift = structures.LIBRARY[library]["size"]["h"] / 2
        key = geo.register(_key("lib", library, lift), lambda: model_mesh.apply_translation((0.0, 0.0, lift)))
    key = key or geo.register(_key("prop", s["w"], s["d"], s["h"]), lambda: box((s["d"], s["w"], s["h"]), (0, 0, s["h"] / 2)))
    part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["prop"])
    return out


# --- sala --------------------------------------------------------------------------------------

def triangulate_polygon(poly) -> list[tuple[int, int, int]]:
    """Trójkąty wielokąta prostego (wypukłego lub nie) metodą obcinania uszu; indeksy wierzchołków."""
    pts = np.asarray(poly, dtype=float)[:, :2]
    n = len(pts)
    if n >= 2 and np.allclose(pts[0], pts[-1]):
        n -= 1
    if n < 3:
        return []
    signed = 0.5 * sum(pts[i, 0] * pts[(i + 1) % n, 1] - pts[(i + 1) % n, 0] * pts[i, 1] for i in range(n))
    idx = list(range(n)) if signed > 0 else list(range(n - 1, -1, -1))

    def cross(o, a, b):
        return (pts[a, 0] - pts[o, 0]) * (pts[b, 1] - pts[o, 1]) - (pts[a, 1] - pts[o, 1]) * (pts[b, 0] - pts[o, 0])

    tris: list[tuple[int, int, int]] = []
    while len(idx) > 3:
        m = len(idx)
        for k in range(m):
            a, b, c = idx[k - 1], idx[k], idx[(k + 1) % m]
            if cross(a, b, c) <= 1e-12:
                continue  # wierzchołek wklęsły albo współliniowy
            if any(cross(a, b, q) >= 0 and cross(b, c, q) >= 0 and cross(c, a, q) >= 0
                   for q in idx if q not in (a, b, c)):
                continue
            tris.append((a, b, c))
            idx.pop(k)
            break
        else:  # wielokąt zdegenerowany — reszta wachlarzem
            tris += [(idx[0], idx[k], idx[k + 1]) for k in range(1, len(idx) - 1)]
            return tris
    tris.append((idx[0], idx[1], idx[2]))
    return tris


def floor_mesh(polygons, thickness: float = 0.01) -> trimesh.Trimesh:
    """Podłoga z obrysów części sali: wierzch w z=0, grubość ``thickness`` w dół."""
    meshes = []
    for poly in polygons:
        pts = np.asarray(poly, dtype=float)[:, :2]
        if len(pts) >= 2 and np.allclose(pts[0], pts[-1]):
            pts = pts[:-1]
        tris = triangulate_polygon(pts)
        if not tris:
            continue
        n = len(pts)
        verts = np.vstack([np.c_[pts, np.zeros(n)], np.c_[pts, np.full(n, -thickness)]])
        faces = [t for t in tris] + [(c + n, b + n, a + n) for a, b, c in tris]
        for i in range(n):
            j = (i + 1) % n
            faces += [(i, j, j + n), (i, j + n, i + n)]
        mesh = trimesh.Trimesh(vertices=verts, faces=np.asarray(faces), process=False)
        mesh.fix_normals()
        meshes.append(mesh)
    return trimesh.util.concatenate(meshes) if meshes else box((0.01, 0.01, 0.01), (0, 0, -0.005))


def venue_parts(scene_segments: dict[str, np.ndarray], wall_layers: list[str], height: float,
                floor_rect: tuple[float, float, float, float] | None, *, max_plan_segments: int = 20000,
                floor_polygons: list | None = None, floor: dict | None = None,
                floor_zones: list | None = None) -> tuple[list[Part], Geometry]:
    """Bryły sali: ściany i słupy (wyciągnięte do wysokości), podłoga, pozostałe linie rzutu.

    ``floor_polygons`` (sale łączone: obrysy części w układzie sceny) zastępują prostokąt ``floor_rect``; ``floor`` — rodzaj
    i kolor podłogi z edytora (``venue.floor``: deski, płytki, wykładzina, beton), bez niego — podłoga jednolita.
    ``floor_zones`` (u411, ``venue.floor_zones``: ``{"ring": [[x, y], …], "floor": {…}}`` w układzie sceny) — strefy podłogi
    z własną nawierzchnią (np. dywan w części sali), płyta 2 mm na podłodze sali; nachodzące strefy — późniejsza z listy
    wyżej (o 0,5 mm, najwyżej do 3,5 mm — pod liniami rzutu), by na wierzchu była ta, którą narysowano później.
    """
    geo = Geometry()
    parts: list[Part] = []
    walls = [scene_segments[n] for n in wall_layers if n in scene_segments and len(scene_segments[n])]
    other = [s for n, s in scene_segments.items() if n not in wall_layers and len(s)]
    if walls:
        wall_segs = np.concatenate(walls)
        geo.register("venue:walls", lambda: _extrude(wall_segs, height, 0.02))
        parts.append(Part("Sala — ściany", np.eye(4), "venue:walls", "SceneObject", COLORS["wall"],
                          layer="Sala", outline="none"))
    if other:
        plan_segs = np.concatenate(other)[:max_plan_segments]
        geo.register("venue:plan", lambda: _extrude(plan_segs, 0.004, 0.03))
        parts.append(Part("Sala — rzut", np.eye(4), "venue:plan", "SceneObject", COLORS["plan"],
                          layer="Sala", outline="none"))
    spec = floor_spec(floor)
    color = tuple(c / 255 for c in _hex_rgba(spec[1])) if spec else COLORS["floor"]
    if floor_polygons is None and floor_rect and spec:
        x0, y0, x1, y1 = floor_rect
        floor_polygons = [[(x0, y0), (x1, y0), (x1, y1), (x0, y1)]]
    if floor_polygons:
        polys = floor_polygons
        sample = floor_sample(floor)
        geo.register("venue:floor", lambda: floor_pattern_mesh(polys, *spec, sample=sample) if spec else floor_mesh(polys))
        parts.append(Part("Sala — podłoga", np.eye(4), "venue:floor", "SceneObject", color, layer="Sala", outline="none"))
    elif floor_rect:
        x0, y0, x1, y1 = floor_rect
        geo.register("venue:floor", lambda: box((x1 - x0, y1 - y0, 0.01), ((x0 + x1) / 2, (y0 + y1) / 2, -0.005)))
        parts.append(Part("Sala — podłoga", np.eye(4), "venue:floor", "SceneObject", color, layer="Sala", outline="none"))
    for index, zone in enumerate(floor_zones or []):
        ring = _zone_ring(zone)
        if ring is None:
            continue
        zone_spec = floor_spec(zone.get("floor")) or ("carpet", FLOOR_KINDS["carpet"], 0.0)
        zone_sample = floor_sample(zone.get("floor"))

        top = FLOOR_ZONE_T + FLOOR_ZONE_STEP * min(index, FLOOR_ZONE_STEPS)

        def zone_mesh(ring=ring, zone_spec=zone_spec, zone_sample=zone_sample, top=top) -> trimesh.Trimesh:
            mesh = floor_pattern_mesh([ring], *zone_spec, thickness=top, sample=zone_sample)
            mesh.apply_translation((0.0, 0.0, top))
            return mesh

        key = geo.register(f"venue:floor_zone:{index}", zone_mesh)
        parts.append(Part(f"Sala — strefa podłogi {index + 1}", np.eye(4), key, "SceneObject",
                          tuple(c / 255 for c in _hex_rgba(zone_spec[1])), layer="Sala", outline="none"))
    return parts, geo


FLOOR_ZONE_T = 0.002  # strefa podłogi: płyta 2 mm na podłodze sali
FLOOR_ZONE_STEP = 0.0005  # każda następna strefa wyżej o 0,5 mm (kolejność nachodzących stref) …
FLOOR_ZONE_STEPS = 3  # … najwyżej 3 kroki (wierzch 3,5 mm — linie rzutu mają 4 mm)


def _zone_ring(zone) -> list[tuple[float, float]] | None:
    """Obrys strefy podłogi (co najmniej 3 punkty, liczby skończone, pole > 1 cm²); inaczej ``None``."""
    if not isinstance(zone, dict) or not isinstance(zone.get("ring"), list):
        return None
    try:
        ring = [(float(p[0]), float(p[1])) for p in zone["ring"]]
    except (TypeError, ValueError, IndexError):
        return None
    if len(ring) < 3 or not all(math.isfinite(v) for p in ring for v in p):
        return None
    area = 0.5 * abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])))
    return ring if area > 1e-4 else None


def _extrude(segs: np.ndarray, height: float, thickness: float) -> trimesh.Trimesh:
    """Każdy odcinek rzutu → cienki prostopadłościan od podłogi do ``height``."""
    a = segs[:, 0, :2]
    b = segs[:, 1, :2]
    d = b - a
    length = np.linalg.norm(d, axis=1)
    keep = length > 1e-6
    a, b, d, length = a[keep], b[keep], d[keep], length[keep]
    n = np.stack([-d[:, 1], d[:, 0]], axis=1) / length[:, None] * (thickness / 2)
    z0 = np.minimum(segs[keep, 0, 2], segs[keep, 1, 2])
    corners2 = np.stack([a - n, b - n, b + n, a + n], axis=1)  # (N,4,2)
    count = len(a)
    verts = np.zeros((count, 8, 3))
    verts[:, :4, :2] = corners2
    verts[:, 4:, :2] = corners2
    verts[:, :4, 2] = z0[:, None]
    verts[:, 4:, 2] = (z0 + height)[:, None]
    faces_one = np.array([
        [0, 2, 1], [0, 3, 2],  # dół
        [4, 5, 6], [4, 6, 7],  # góra
        [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
    ])
    faces = (faces_one[None, :, :] + (np.arange(count) * 8)[:, None, None]).reshape(-1, 3)
    mesh = trimesh.Trimesh(vertices=verts.reshape(-1, 3), faces=faces, process=False)
    mesh.fix_normals()
    return mesh
