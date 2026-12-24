"""Nakrycie stołów (u402, ``docs/wizualizator.md`` → „Nakrycie stołów”).

Obrus (do ziemi, ze zwisem 30 cm, bez obrusa) i jego kolor, krzesła (bankietowe, chiavari, w pokrowcu — z szarfą albo bez)
i ich kolor oraz przy każdym miejscu: podkładka pod talerz (gładka z rantem albo z kulkami na rancie), talerze (płytki, płytki
i głęboki), serwetka (złożona na talerzu, stojąca, z lewej pod widelcem) i jej kolor, sztućce (srebrne, złote, czarne)
i kieliszki (woda, wino, szampan). Parametry stołu z edytora (``cadScene`` → ``tableDressingCad``): ``cloth``,
``cloth_color``, ``chair``, ``chair_color``, ``sash_color``, ``plates``, ``charger``, ``charger_color``, ``charger_size``,
od u539 ``charger_clear`` (podkładka transparentna) i ``charger_bead_color`` (kolor kulek na rancie),
``napkin``, ``napkin_color``, ``cutlery``, ``glasses`` (lista ``water`` / ``wine`` / ``flute``), od u473 serweta przewieszona
przez krawędź stołu pod nakryciem (``drape_color``) i wianek na środku stołu (``wreath`` — ``poinsettia`` / ``pine``,
``wreath_color``, ``wreath_candles`` — ``pillars`` / ``lanterns`` / ``all``, ``wreath_size``).

Te same liczby i reguły co edytor w CRM (``src/lib/CRM/visualizations/visualizationTableware.ts``) i na Macu
(``Visualizations/VisualizationTableware.swift``) — zmieniać we wszystkich trzech miejscach. Siatki: krzesło — przodem w +X,
środek siedziska nad (0, 0), podłoga w Z = 0; nakrycie — X od krawędzi stołu w głąb blatu, Y w lewo patrząc z krzesła,
Z = 0 na blacie. Stół, krzesło i nakrycie miejsca to osobne siatki z kolorami ścian (kolor części z jej roli) — krzesła
i nakrycia są wstawiane przy każdym miejscu jako te same bryły (w GLB — instancje).
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

import numpy as np
import trimesh

from .structures import _Piece, _rgba, round_half_up

CLOTHS = ("floor", "drop", "none")
CHAIRS = ("banquet", "chiavari", "cover")
PLATES = ("none", "flat", "soup")
CHARGERS = ("none", "rim", "beads")
NAPKINS = ("none", "plate", "fan", "side")
CUTLERY = {"silver": "#c9cdd2", "gold": "#c9a227", "black": "#2b2c30"}
GLASSES = ("water", "wine", "flute")
WREATHS = ("none", "poinsettia", "pine")
WREATH_CANDLES = ("none", "pillars", "lanterns", "all")

WARE = {
    "cloth_color": "#f4f1ea",
    "chair_color": "#3d3f4a",
    "charger_color": "#c9a227",
    # Kulki na rancie podkładki (u539) — domyślnie czarne; podkładka transparentna — półprzezroczyste szkło akrylowe (krycie 35%).
    "bead_color": "#1f1f22",
    "clear_charger": "#e3ecf059",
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
    "drape_color": "#b3141d",
    "wreath_color": "#c8102e",
    "wreath_size": 0.6,
    "wreath_min": 0.4,
    "wreath_max": 0.9,
    "leaf": "#2c5a34",
    "pine": "#1d3a27",
    "bud": "#cdbb3c",
    "gilt": "#c9a227",
    "wax": "#fbf7ee",
    "wick": "#2b2b2b",
    "flame": "#ffb347",
    "metal": "#c9cdd2",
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
    charger_clear: bool = False
    bead_color: str = WARE["bead_color"]
    napkin: str = "none"
    napkin_color: str = WARE["napkin_color"]
    cutlery: str = "none"
    wine: bool = False
    water: bool = False
    flute: bool = False
    drape: str | None = None
    wreath: str = "none"
    wreath_color: str = WARE["wreath_color"]
    wreath_candles: str = "none"
    wreath_size: float = WARE["wreath_size"]

    @property
    def has_place(self) -> bool:
        return (self.plates != "none" or self.charger != "none" or self.napkin != "none" or self.cutlery != "none"
                or self.wine or self.water or self.flute)

    @property
    def place_size(self) -> float:
        """Szerokość nakrycia [m]: podkładka albo talerz płytki."""
        return self.charger_size if self.charger != "none" else WARE["plate_size"]

    def key(self) -> tuple:
        """Klucz siatki stołu bez krzeseł (obrus, blat, nogi)."""
        return (self.cloth, self.cloth_color)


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
    wreath_size = params.get("wreath_size", WARE["wreath_size"])
    try:
        wreath_size = float(wreath_size)
    except (TypeError, ValueError):
        raise ValueError(f"{name}: średnica wianka musi być liczbą.") from None
    if not math.isfinite(wreath_size) or not WARE["wreath_min"] <= wreath_size <= WARE["wreath_max"]:
        raise ValueError(f"{name}: średnica wianka od {WARE['wreath_min']} do {WARE['wreath_max']} m.")
    sash = params.get("sash_color")
    drape = params.get("drape_color")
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
        charger_clear=params.get("charger_clear") is True,
        bead_color=_color(params.get("charger_bead_color"), WARE["bead_color"]),
        napkin=choice("napkin", NAPKINS, "none", "serwetki muszą być jednym z"),
        napkin_color=_color(params.get("napkin_color"), WARE["napkin_color"]),
        cutlery=choice("cutlery", ("none", *CUTLERY), "none", "sztućce muszą być jednym z"),
        wine="wine" in glasses, water="water" in glasses, flute="flute" in glasses,
        drape=drape.lower() if isinstance(drape, str) and _HEX.match(drape) else None,
        wreath=choice("wreath", WREATHS, "none", "wianek musi być jednym z"),
        wreath_color=_color(params.get("wreath_color"), WARE["wreath_color"]),
        wreath_candles=choice("wreath_candles", WREATH_CANDLES, "none", "świece wianka muszą być jednym z"),
        wreath_size=round(wreath_size, 3),
    )


def look(d: Dressing, role: str) -> str | None:
    """Kolor części (``#rrggbb``); ``None`` — część niewidoczna (pokrowiec bez szarfy)."""
    if role == "body":
        return d.chair_color
    if role == "trim":
        if d.chair == "cover":
            return d.sash
        return WARE["cushion"] if d.chair == "chiavari" else WARE["frame"]
    if role == "drape":
        return d.drape
    return {"charger": WARE["clear_charger"] if d.charger_clear else d.charger_color, "bead": d.bead_color, "plate": WARE["plate"], "napkin": d.napkin_color, "cutlery": CUTLERY.get(d.cutlery),
            "glass": WARE["glass"], "greens": WARE["pine"] if d.wreath == "pine" else WARE["leaf"], "bloom": d.wreath_color,
            "bud": WARE["bud"], "gilt": WARE["gilt"], "wax": WARE["wax"], "wick": WARE["wick"], "flame": WARE["flame"],
            "metal": WARE["metal"], **BUFFET_COLORS}.get(role)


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


# --- nakrycie z wymiarów producentów (u403) ------------------------------------------------------------------------------------

# Wzorce nakrycia — wymiary z kart producentów (jak kratownice i Meyer Sound): sztućce HENDI Profi Line (HoReCa, stal 18/0;
# widelec 205 mm, grubość 2,5 mm, nóż 225 mm, łyżka 205 mm, łyżka deserowa 186 mm), porcelana hotelowa Lubiana (talerz płytki
# Ø 270 mm, głęboki Ø 225 mm), szkło Krosno (kieliszek do wina Krista 250 ml — wys. 181 mm, Ø 87 mm; szklanka Pure 300 ml —
# wys. 95 mm, Ø 80 mm), z magazynu: kieliszek do szampana (wys. 215 mm, Ø 65 mm) i podstawki pod talerz (Ø 320 mm; złoty rant —
# wys. 15 mm, czarne kulki — 30 mm). Te same liczby co ``WARE_MODELS`` w CRM.
WARE_MODELS = {
    "fork": {"length": 0.205, "thickness": 0.0025, "tines": 4},
    "knife": {"length": 0.225},
    "spoon": {"length": 0.205},
    "dessert": {"length": 0.186},
    "plate": {"diameter": 0.27, "height": 0.0233},
    "soup": {"diameter": 0.225, "height": 0.0458},
    "wine": {"height": 0.181, "diameter": 0.087},
    "water": {"height": 0.095, "diameter": 0.08},
    "flute": {"height": 0.215, "diameter": 0.065},
    "charger": {"rim": 0.015, "beads": 0.03},
}

FORK = {
    "width": [(0, 0), (0.001, 0.0096), (0.003, 0.0159), (0.006, 0.0208), (0.009, 0.0232), (0.012, 0.024), (0.06, 0.0195), (0.118, 0.0085),
              (0.135, 0.0105), (0.15, 0.0175), (0.162, 0.0235), (0.168, 0.026)],
    "thick": [(0, 0.0022), (0.1, 0.0025), (0.125, 0.003), (0.148, 0.0022), (0.168, 0.0018)],
    "bottom": [(0, 0), (0.05, 0.002), (0.1, 0.0068), (0.125, 0.0102), (0.145, 0.0082), (0.16, 0.003), (0.172, 0.0012), (0.19, 0.0016),
               (0.205, 0.004)],
    "tine_width": [(0.164, 0.0042), (0.195, 0.0031), (0.205, 0.0027)],
    "pitch": 0.00733,
}
KNIFE = {
    "width": [(0, 0), (0.001, 0.0085), (0.0025, 0.0128), (0.005, 0.0167), (0.0075, 0.0186), (0.0095, 0.019), (0.08, 0.017), (0.112, 0.0128),
              (0.122, 0.0108), (0.135, 0.0148), (0.165, 0.0185), (0.19, 0.0175), (0.205, 0.0145), (0.215, 0.0102), (0.221, 0.0058),
              (0.2245, 0.0016), (0.225, 0)],
    "thick": [(0, 0.0042), (0.06, 0.005), (0.11, 0.0045), (0.12, 0.0028), (0.13, 0.0017), (0.225, 0.0011)],
    "bottom": [(0, 0), (0.11, 0), (0.125, 0.0012), (0.17, 0.0008), (0.225, 0.0002)],
    "blade": 0.122,
    "edge": 0.0054,
}
SPOON = {
    "width": [(0, 0), (0.001, 0.0096), (0.003, 0.0159), (0.006, 0.0208), (0.009, 0.0232), (0.012, 0.024), (0.06, 0.0195), (0.118, 0.0085),
              (0.13, 0.0095), (0.141, 0.0112)],
    "thick": [(0, 0.0022), (0.1, 0.0025), (0.125, 0.003), (0.141, 0.0016)],
    "bottom": [(0, 0), (0.05, 0.002), (0.1, 0.0068), (0.125, 0.0102), (0.141, 0.0083)],
    "bowl": {"cx": 0.1725, "a": 0.0325, "b": 0.021, "egg": 0.1, "depth": 0.0085, "wall": 0.0012},
}
PROFILES = {
    "plate": [(0, 0.004), (0.072, 0.004), (0.074, 0.0006), (0.0765, 0), (0.0835, 0), (0.086, 0.0012), (0.088, 0.004), (0.105, 0.0085),
              (0.125, 0.0137), (0.1333, 0.0168), (0.135, 0.0192), (0.1343, 0.0214), (0.1324, 0.0228), (0.1295, 0.0233), (0.124, 0.0205),
              (0.103, 0.0148), (0.095, 0.0112), (0.088, 0.009), (0.08, 0.008), (0, 0.008)],
    "soup": [(0, 0.004), (0.046, 0.004), (0.048, 0.0006), (0.0505, 0), (0.0555, 0), (0.058, 0.0012), (0.06, 0.004), (0.068, 0.013),
             (0.076, 0.024), (0.083, 0.031), (0.09, 0.0345), (0.104, 0.0385), (0.1105, 0.0405), (0.1125, 0.0428), (0.1119, 0.0448),
             (0.11, 0.0458), (0.105, 0.0452), (0.093, 0.0418), (0.086, 0.0392), (0.081, 0.0355), (0.074, 0.0275), (0.066, 0.018),
             (0.058, 0.011), (0.05, 0.0085), (0.04, 0.008), (0, 0.008)],
    "wine": [(0, 0.0016), (0.02, 0.0009), (0.0335, 0.0002), (0.0352, 0.0008), (0.0353, 0.0018), (0.034, 0.0028), (0.022, 0.0042),
             (0.012, 0.0065), (0.006, 0.0105), (0.0042, 0.016), (0.0037, 0.035), (0.0036, 0.055), (0.0039, 0.068), (0.0055, 0.074),
             (0.0095, 0.079), (0.017, 0.0845), (0.027, 0.0925), (0.0365, 0.104), (0.0425, 0.118), (0.0435, 0.128), (0.0425, 0.141),
             (0.0393, 0.155), (0.0347, 0.169), (0.0313, 0.1797), (0.0306, 0.181), (0.0298, 0.1802), (0.03, 0.179), (0.0333, 0.169),
             (0.0379, 0.155), (0.0412, 0.141), (0.0422, 0.128), (0.0412, 0.118), (0.0352, 0.1045), (0.0258, 0.0935), (0.016, 0.086),
             (0.0085, 0.0812), (0.0035, 0.0795), (0, 0.079)],
    "water": [(0, 0.0012), (0.026, 0.0005), (0.0305, 0), (0.032, 0.001), (0.0325, 0.004), (0.0355, 0.04), (0.0385, 0.075), (0.0398, 0.0935),
              (0.0394, 0.095), (0.0386, 0.0946), (0.0386, 0.0935), (0.0373, 0.075), (0.0343, 0.04), (0.0313, 0.012), (0.028, 0.0085),
              (0, 0.008)],
    "flute": [(0, 0.0014), (0.02, 0.0008), (0.0315, 0.0002), (0.0325, 0.0008), (0.0324, 0.0018), (0.031, 0.0026), (0.02, 0.0038),
              (0.01, 0.006), (0.005, 0.0095), (0.0036, 0.015), (0.0032, 0.05), (0.0033, 0.085), (0.0045, 0.093), (0.008, 0.099),
              (0.0145, 0.108), (0.0215, 0.122), (0.0262, 0.14), (0.0275, 0.16), (0.0272, 0.18), (0.0262, 0.2), (0.0254, 0.2135),
              (0.0248, 0.215), (0.0241, 0.2143), (0.0243, 0.2132), (0.025, 0.2), (0.026, 0.18), (0.0263, 0.16), (0.025, 0.141),
              (0.0203, 0.1235), (0.0134, 0.1095), (0.0068, 0.1005), (0.003, 0.097), (0, 0.0965)],
}
CHARGER_FLOOR = 0.0025
BEAD = {"r": 0.005, "inset": 0.0055, "z": 0.025, "pitch": 0.0105}
PLATE_FLOOR = 0.008
HANDLE_END = [0, 0.0005, 0.001, 0.002, 0.003, 0.0045, 0.006, 0.0075, 0.009, 0.0105]
ORIGIN = (0.0, 0.0, 0.0, 0.0)
# Szczegółowość: ``True`` — jak w edytorze CRM i na Macu (zgodność siatek co do wierzchołka); ``False`` — pliki wizualizatora
# (GLB, USDZ, widoki dla klienta): te same wymiary i kształty z mniejszą liczbą przekrojów i boków, kulki podstawki jako wałek.
_LOD = {
    True: {"ring": 12, "tine_ring": 8, "end": HANDLE_END, "step": 0.006, "bowl": [0, 0.2, 0.4, 0.55, 0.68, 0.79, 0.88, 0.95, 1], "bowl_segs": 24,
           "tines": [0.164, 0.168, 0.173, 0.178, 0.183, 0.188, 0.193, 0.197, 0.2, 0.2025, 0.204, 0.205], "plate": 40, "charger": 48,
           "glass": 32, "napkin": 16},
    False: {"ring": 6, "tine_ring": 4, "end": [0, 0.003, 0.0075], "step": 0.018, "bowl": [0, 0.5, 0.8, 1], "bowl_segs": 12,
            "tines": [0.164, 0.18, 0.195, 0.2025, 0.205], "plate": 16, "charger": 20, "glass": 12, "napkin": 8},
}


def charger_profile(look: str, R: float):
    """Podstawka pod talerz: profil względem promienia ``R`` (rant 15 mm albo ścianka pod kulki — z kulkami 30 mm)."""
    if look == "rim":
        return [(0, 0), (R - 0.03, 0), (R - 0.018, 0.0025), (R - 0.008, 0.0075), (R - 0.0025, 0.0115), (R, 0.0135), (R - 0.0005, 0.0146),
                (R - 0.0025, 0.015), (R - 0.006, 0.0143), (R - 0.012, 0.0105), (R - 0.02, 0.006), (R - 0.028, 0.003), (R - 0.036, 0.0025),
                (0, 0.0025)]
    return [(0, 0), (R - 0.034, 0), (R - 0.02, 0.004), (R - 0.011, 0.012), (R - 0.006, 0.018), (R - 0.0035, 0.0195), (R - 0.0055, 0.0205),
            (R - 0.0095, 0.0205), (R - 0.013, 0.0175), (R - 0.02, 0.01), (R - 0.028, 0.0045), (R - 0.038, 0.0025), (0, 0.0025)]


def _vsub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _vcross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _vdot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _vunit(a):
    length = math.sqrt(_vdot(a, a))
    return (0.0, 0.0, 0.0) if length < 1e-15 else (a[0] / length, a[1] / length, a[2] / length)


def _place_at(f, p):
    c, s = math.cos(f[3]), math.sin(f[3])
    return (f[0] + p[0] * c - p[1] * s, f[1] + p[0] * s + p[1] * c, f[2] + p[2])


def _turn_at(f, n):
    c, s = math.cos(f[3]), math.sin(f[3])
    return (n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2])


def _face(piece: _Piece, a, b, c, na, nb, nc) -> None:
    """Trójkąt przodem w stronę normalnych wierzchołków (zdegenerowany — pomijany)."""
    e = _vcross(_vsub(b, a), _vsub(c, a))
    if _vdot(e, e) < 1e-30:
        return
    n = (na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2])
    if _vdot(e, n) < 0:
        piece.tri(a, c, b, na, nc, nb)
    else:
        piece.tri(a, b, c, na, nb, nc)


def _quads(piece: _Piece, rows, normals, closed: bool, f) -> None:
    P = [[_place_at(f, p) for p in row] for row in rows]
    N = [[_turn_at(f, n) for n in row] for row in normals]
    m = len(rows[0])
    for i in range(len(rows) - 1):
        for j in range(m if closed else m - 1):
            j1 = (j + 1) % m
            _face(piece, P[i][j], P[i + 1][j], P[i + 1][j1], N[i][j], N[i + 1][j], N[i + 1][j1])
            _face(piece, P[i][j], P[i + 1][j1], P[i][j1], N[i][j], N[i + 1][j1], N[i][j1])


def _grid(piece: _Piece, rows, flip: bool, f) -> None:
    """Powierzchnia z pierścieni punktów: normalne z różnic sąsiednich punktów (pierścień zwinięty — z sąsiedniego wiersza)."""
    n, m = len(rows), len(rows[0])

    def at(i, j):
        return rows[i][(j + m) % m]

    normals = []
    for i in range(n):
        out = []
        for j in range(m):
            du = _vsub(at(i, j + 1), at(i, j - 1))
            if _vdot(du, du) < 1e-20:
                k = 1 if i == 0 else n - 2 if i == n - 1 else i
                du = _vsub(at(k, j + 1), at(k, j - 1))
            dv = _vsub(at(min(n - 1, i + 1), j), at(max(0, i - 1), j))
            c = _vunit(_vcross(du, dv))
            out.append((-c[0], -c[1], -c[2]) if flip else c)
        normals.append(out)
    _quads(piece, rows, normals, True, f)


def _cap(piece: _Piece, ring, n, f) -> None:
    k = len(ring)
    c = [0.0, 0.0, 0.0]
    for p in ring:
        for d in range(3):
            c[d] += p[d] / k
    C = _place_at(f, tuple(c))
    N = _turn_at(f, n)
    for j in range(k):
        _face(piece, C, _place_at(f, ring[j]), _place_at(f, ring[(j + 1) % k]), N, N, N)


def _curve(points, x: float) -> float:
    """Wartość z punktów kontrolnych: przejście kosinusowe między punktami, poza zakresem — skrajna."""
    if x <= points[0][0]:
        return points[0][1]
    for i in range(1, len(points)):
        if x <= points[i][0]:
            x0, y0 = points[i - 1]
            x1, y1 = points[i]
            u = (x - x0) / (x1 - x0)
            return y0 + ((y1 - y0) * (1 - math.cos(math.pi * u))) / 2
    return points[-1][1]


def _steps(x0: float, x1: float, step: float):
    n = max(1, round_half_up((x1 - x0) / step))
    return [x0 + ((x1 - x0) * k) / n for k in range(n)]


def _superellipse(v: float, p: float) -> float:
    return (-1 if v < 0 else 1) * abs(v) ** p


def _loft(piece: _Piece, stations, f, ring: int, p: float, caps) -> None:
    """Bryła wzdłuż X: przekroje superelipsy (x, y — środek, z — spód, w — szerokość, t — grubość)."""
    rows = []
    for x, y, z, w, t in stations:
        row = []
        for j in range(ring):
            a = (j / ring) * math.pi * 2
            row.append((x, y + (w / 2) * _superellipse(math.cos(a), p), z + t / 2 + (t / 2) * _superellipse(math.sin(a), p)))
        rows.append(row)
    _grid(piece, rows, False, f)
    if caps[0]:
        _cap(piece, rows[0], (-1.0, 0.0, 0.0), f)
    if caps[1]:
        _cap(piece, rows[-1], (1.0, 0.0, 0.0), f)


def _lathe(piece: _Piece, profile, cx: float, cy: float, z0: float, segs: int, f) -> None:
    """Bryła obrotowa wokół pionu w (cx, cy, z0): profil od środka spodu na zewnątrz, w górę i z powrotem."""
    n = len(profile)
    rows, normals = [], []
    for i in range(n):
        r, z = profile[i]
        a = profile[max(0, i - 1)]
        b = profile[min(n - 1, i + 1)]
        dr, dz = b[0] - a[0], b[1] - a[1]
        row, nrow = [], []
        for j in range(segs):
            t = (j / segs) * math.pi * 2
            c, s = math.cos(t), math.sin(t)
            row.append((cx + r * c, cy + r * s, z0 + z))
            nrow.append(_vunit((dz * c, dz * s, -dr)))
        rows.append(row)
        normals.append(nrow)
    _quads(piece, rows, normals, True, f)


def _fork(piece: _Piece, f, fine: bool = True) -> None:
    lod = _LOD[fine]
    xs = [*lod["end"], *_steps(0.012, 0.168, lod["step"]), 0.168]
    _loft(piece, [(x, 0.0, _curve(FORK["bottom"], x), _curve(FORK["width"], x), _curve(FORK["thick"], x)) for x in xs], f, lod["ring"], 0.5,
          (False, True))
    tx = lod["tines"]
    for k in range(4):
        y = (k - 1.5) * FORK["pitch"]
        stations = []
        for x in tx:
            tip = math.sqrt(max(0.0, 1 - ((x - 0.2015) / 0.0035) ** 2)) if x > 0.2015 else 1.0
            stations.append((x, y, _curve(FORK["bottom"], x), _curve(FORK["tine_width"], x) * tip, 0.0016))
        _loft(piece, stations, f, lod["tine_ring"], 0.6, (False, False))


def _knife(piece: _Piece, f, fine: bool = True) -> None:
    lod = _LOD[fine]
    if fine:
        xs = [*HANDLE_END, *_steps(0.0095, 0.12, 0.006), 0.12, 0.122, 0.126, 0.13, *_steps(0.135, 0.215, 0.006), 0.215, 0.218, 0.221, 0.223,
              0.2245, 0.225]
    else:
        xs = [*lod["end"], *_steps(0.0095, 0.12, lod["step"]), 0.122, 0.13, *_steps(0.135, 0.215, lod["step"]), 0.215, 0.221, 0.2245, 0.225]
    stations = []
    for x in xs:
        w = _curve(KNIFE["width"], x)
        stations.append((x, 0.0 if x <= KNIFE["blade"] else KNIFE["edge"] - w / 2, _curve(KNIFE["bottom"], x), w, _curve(KNIFE["thick"], x)))
    _loft(piece, stations, f, lod["ring"], 0.5, (False, False))


def _spoon(piece: _Piece, f, k: float, fine: bool = True) -> None:
    lod = _LOD[fine]
    xs = [*lod["end"], *_steps(0.012, 0.141, lod["step"]), 0.141]
    _loft(piece, [(x * k, 0.0, _curve(SPOON["bottom"], x), _curve(SPOON["width"], x) * k, _curve(SPOON["thick"], x)) for x in xs], f,
          lod["ring"], 0.5, (False, True))
    bowl = SPOON["bowl"]
    cx, a, b, egg, depth, wall = bowl["cx"], bowl["a"], bowl["b"], bowl["egg"], bowl["depth"], bowl["wall"]
    top = depth + wall
    rings, segs = lod["bowl"], lod["bowl_segs"]

    def at(r, j, z):
        t = (j / segs) * math.pi * 2
        return (k * (cx + a * r * math.cos(t)), k * b * r * math.sin(t) * (1 + egg * math.cos(t)), z)

    inner = [[at(r, j, top - depth * (1 - r * r)) for j in range(segs)] for r in rings]
    outer = [[at(r, j, top - depth * (1 - r * r) - wall) for j in range(segs)] for r in rings]
    _grid(piece, inner, True, f)
    _grid(piece, outer, False, f)
    _grid(piece, [outer[-1], inner[-1]], False, f)


def _napkin_slab(piece: _Piece, x0: float, x1: float, y: float, z: float, w: float, t: float, ring: int = 16) -> None:
    xs = [x0, x0 + 0.002, x1 - 0.002, x1]
    stations = []
    for i, x in enumerate(xs):
        end = i == 0 or i == len(xs) - 1
        stations.append((x, y, z, w - 0.004 if end else w, t * 0.6 if end else t))
    _loft(piece, stations, ORIGIN, ring, 0.25, (True, True))


def _napkin_fan(piece: _Piece, cx: float, z: float) -> None:
    """Serwetka stojąca: wachlarz z 14 zakładek zebrany u dołu, promień 16,5 cm, zakładki ±12 mm (obie strony)."""
    K, R = 14, 0.165

    def ray(k):
        e = -1 if k % 2 == 0 else 1
        al = -1.2 + (2.4 * k) / K
        base = (cx + e * 0.002, -0.022 + (0.044 * k) / K, z)
        out = (cx + e * 0.012, R * math.sin(al), z + R * math.cos(al))
        mid = (cx + e * 0.008, base[1] + 0.55 * (out[1] - base[1]), base[2] + 0.55 * (out[2] - base[2]))
        return [base, mid, out]

    for k in range(K):
        r0, r1 = ray(k), ray(k + 1)
        for s in range(2):
            for a, b, c in ((r0[s], r0[s + 1], r1[s + 1]), (r0[s], r1[s + 1], r1[s])):
                n = _vunit(_vcross(_vsub(b, a), _vsub(c, a)))
                m = (-n[0], -n[1], -n[2])
                piece.tri(a, b, c, n, n, n)
                piece.tri(a, c, b, m, m, m)


def place_parts(d: Dressing, fine: bool = True):
    """Nakrycie jednego miejsca (jak ``placeMeshes`` w CRM); ``fine=False`` — lżejsza wersja do plików (``_LOD``); brak nakrycia —
    pusta lista."""
    if not d.has_place:
        return []
    s = d.place_size
    cut = d.cutlery != "none"
    lod = _LOD[fine]
    key = (f"place:{d.plates}:{d.charger}:{round_half_up(s * 1000)}:{d.napkin}:{int(cut)}:{int(d.wine)}{int(d.water)}{int(d.flute)}"
           f"{'' if fine else ':lod'}")

    def make():
        parts = _Roles()
        edge = WARE["edge"]
        cx = edge + s / 2
        base = 0.0
        if d.charger != "none":
            charger = parts.of("charger")
            R = s / 2
            _lathe(charger, charger_profile(d.charger, R), cx, 0.0, 0.0, lod["charger"], ORIGIN)
            if d.charger == "beads":
                # Kulki osobno (u539) — własny kolor (czarne na złotej, złote na transparentnej).
                beads = parts.of("bead")
                r = R - BEAD["inset"]
                if fine:
                    n = max(12, round_half_up((math.pi * 2 * r) / BEAD["pitch"]))
                    ball = [(BEAD["r"] * math.sin((i * math.pi) / 4), -BEAD["r"] * math.cos((i * math.pi) / 4)) for i in range(5)]
                    for k in range(n):
                        t = (k / n) * math.pi * 2
                        _lathe(beads, ball, cx + r * math.cos(t), r * math.sin(t), BEAD["z"], 6, ORIGIN)
                else:
                    # Kulki jako wałek o tym samym przekroju (w plikach z daleka i tak zlewają się w obwódkę).
                    ring = [(r + BEAD["r"] * math.sin(i * math.pi / 4), BEAD["z"] - BEAD["r"] * math.cos(i * math.pi / 4)) for i in range(9)]
                    _lathe(beads, ring, cx, 0.0, 0.0, 48, ORIGIN)
            base = CHARGER_FLOOR
        top = base
        if d.plates != "none":
            plate = parts.of("plate")
            _lathe(plate, PROFILES["plate"], cx, 0.0, base, lod["plate"], ORIGIN)
            top = base + PLATE_FLOOR
            if d.plates == "soup":
                _lathe(plate, PROFILES["soup"], cx, 0.0, top, lod["plate"], ORIGIN)
                top += PLATE_FLOOR
        if d.napkin != "none":
            napkin = parts.of("napkin")
            if d.napkin == "plate":
                z = base + PLATE_FLOOR + WARE_MODELS["soup"]["height"] if d.plates == "soup" else top
                _napkin_slab(napkin, cx - 0.065, cx + 0.065, 0.0, z, 0.22, 0.004, lod["napkin"])
                _napkin_slab(napkin, cx - 0.06, cx + 0.05, 0.01, z + 0.004, 0.16, 0.003, lod["napkin"])
            elif d.napkin == "fan":
                _napkin_fan(napkin, cx, top)
            else:
                _napkin_slab(napkin, 0.04, 0.24, s / 2 + 0.075, 0.0, 0.1, 0.005, lod["napkin"])
        if cut:
            metal = parts.of("cutlery")
            side = d.napkin == "side"
            _fork(metal, (0.04, s / 2 + 0.075 if side else s / 2 + 0.028, 0.005 if side else 0.0, 0.0), fine)
            _knife(metal, (0.04, -(s / 2 + 0.022), 0.0, 0.0), fine)
            _spoon(metal, (0.04, -(s / 2 + 0.06), 0.0, 0.0), 1.0, fine)
            k = WARE_MODELS["dessert"]["length"] / WARE_MODELS["spoon"]["length"]
            _spoon(metal, (edge + s + 0.02, -WARE_MODELS["dessert"]["length"] / 2, 0.0, math.pi / 2), k, fine)
        if d.wine or d.water or d.flute:
            cups = parts.of("glass")
            xg = edge + s + 0.035
            if d.water:
                _lathe(cups, PROFILES["water"], xg, -s / 2 + 0.02, 0.0, lod["glass"], ORIGIN)
            if d.wine:
                _lathe(cups, PROFILES["wine"], xg - 0.045, -s / 2 - 0.06, 0.0, lod["glass"], ORIGIN)
            if d.flute:
                _lathe(cups, PROFILES["flute"], xg + 0.03, -s / 2 + 0.1, 0.0, lod["glass"], ORIGIN)
        return parts.done()

    return _cached(key, make)


# --- serweta przewieszona i wianek na stół (u473) ---------------------------------------------------------------------------------

DRAPE = {"width": 0.3, "beyond": 0.05, "hang": 0.35, "thickness": 0.0015, "lift": 0.0002, "across": 12, "bend": 3}
WREATH = {
    "head": {"pitch": 0.11, "z": 0.065, "max_r": 0.09, "overlap": 1.5, "stagger": 0.03, "leaf": 0.1},
    "base": {"inset": {"poinsettia": 0.126, "pine": 0.1}, "poinsettia": (0.05, 0.04), "pine": (0.06, 0.045)},
    "sprig": {"pitch": 0.024, "rows": 0.025, "length": 0.085, "r": 0.014},
    "bauble": {"r": 0.028, "gold": 0.02},
    "pillar": {"r": 0.04, "heights": (0.25, 0.2, 0.15), "ring": 0.05, "single": 0.2},
    "lantern": {"size": 0.08, "height": 0.1, "wall": 0.003, "gap": 0.07},
}
FLAME = [(0, 0), (0.0035, 0.004), (0.0048, 0.01), (0.004, 0.017), (0.0022, 0.024), (0, 0.03)]
TEALIGHT = [(0, 0), (0.019, 0), (0.019, 0.016), (0.0185, 0.016), (0.0185, 0.0015), (0, 0.0015)]


def drape_parts(d: Dressing, radius: float | None, extra: float):
    """Serweta przy jednym miejscu (jak ``drapeMeshes`` w CRM): pas 30 cm na blacie od 5 cm za podkładką, przez krawędź i 35 cm
    w dół; ``radius`` — odległość miejsca od środka stołu okrągłego (``None`` — prosta krawędź), ``extra`` — obrus wystaje poza
    blat (ze zwisem 1 cm). Bez serwety — pusta lista."""
    if not d.drape:
        return []
    L = WARE["edge"] + d.place_size + DRAPE["beyond"]
    key = f"drape:{'flat' if radius is None else round_half_up(radius * 1000)}:{round_half_up(extra * 1000)}:{round_half_up(L * 1000)}"

    def make():
        parts = _Roles()
        piece = parts.of("drape")
        t = DRAPE["thickness"]
        r0 = t / 2 + DRAPE["lift"]
        J = 1 if radius is None else DRAPE["across"]
        rc = 0.0 if radius is None else radius + extra
        stations = 3 + DRAPE["bend"]
        centers = [[] for _ in range(stations)]
        outward = [[] for _ in range(stations)]
        for j in range(J + 1):
            v = -DRAPE["width"] / 2 + (DRAPE["width"] * j) / J
            if radius is None:
                corner, n = (-extra, v, 0.0), (-1.0, 0.0, 0.0)
            else:
                th = math.asin(v / rc)
                corner = (radius - rc * math.cos(th), rc * math.sin(th), 0.0)
                n = (-math.cos(th), math.sin(th), 0.0)
            centers[0].append((L, v, r0))
            outward[0].append((0.0, 0.0, 1.0))
            for k in range(DRAPE["bend"] + 1):
                a = (k / DRAPE["bend"]) * (math.pi / 2)
                o = (n[0] * math.sin(a), n[1] * math.sin(a), math.cos(a))
                centers[1 + k].append((corner[0] + r0 * o[0], corner[1] + r0 * o[1], r0 * o[2]))
                outward[1 + k].append(o)
            centers[-1].append((corner[0] + r0 * n[0], corner[1] + r0 * n[1], -DRAPE["hang"]))
            outward[-1].append(n)

        def off(i, j, s):
            c, o = centers[i][j], outward[i][j]
            return (c[0] + (s * t * o[0]) / 2, c[1] + (s * t * o[1]) / 2, c[2] + (s * t * o[2]) / 2)

        def neg(a):
            return (-a[0], -a[1], -a[2])

        def quad(a, b, c, e, na, nb, nc, ne):
            _face(piece, a, b, c, na, nb, nc)
            _face(piece, a, c, e, na, nc, ne)

        for i in range(stations - 1):
            for j in range(J):
                quad(off(i, j, 1), off(i + 1, j, 1), off(i + 1, j + 1, 1), off(i, j + 1, 1),
                     outward[i][j], outward[i + 1][j], outward[i + 1][j + 1], outward[i][j + 1])
                quad(off(i, j, -1), off(i, j + 1, -1), off(i + 1, j + 1, -1), off(i + 1, j, -1),
                     neg(outward[i][j]), neg(outward[i][j + 1]), neg(outward[i + 1][j + 1]), neg(outward[i + 1][j]))
            for j, k in ((0, 1), (J, J - 1)):
                side = _vunit(_vsub(centers[i][j], centers[i][k]))
                side1 = _vunit(_vsub(centers[i + 1][j], centers[i + 1][k]))
                quad(off(i, j, 1), off(i, j, -1), off(i + 1, j, -1), off(i + 1, j, 1), side, side, side1, side1)
        e = stations - 1
        for j in range(J):
            x, down = (1.0, 0.0, 0.0), (0.0, 0.0, -1.0)
            quad(off(0, j, 1), off(0, j + 1, 1), off(0, j + 1, -1), off(0, j, -1), x, x, x, x)
            quad(off(e, j, 1), off(e, j, -1), off(e, j + 1, -1), off(e, j + 1, 1), down, down, down, down)
        return parts.done()

    return _cached(key, make)


def _leaf(piece: _Piece, o, direction, up, L: float, W: float, fold: float, droop: float) -> None:
    """Liść albo przykwiatek (jak ``leaf`` w CRM): lancetowaty płat, nerw środkowy wyżej, koniec opada; obie strony."""
    side = _vunit(_vcross(up, direction))
    n = 6
    rows = []
    for i in range(n + 1):
        u = i / n
        hw = (W / 2) * math.sin(math.pi * u ** 0.75)
        lift = droop * L * u * u
        row = []
        for s in (-1, 0, 1):
            h = lift + (1 - abs(s)) * fold * hw
            row.append(tuple(o[k] + direction[k] * u * L + side[k] * s * hw + up[k] * h for k in range(3)))
        rows.append(row)
    for i in range(n):
        for s in range(2):
            for a, b, c in ((rows[i][s], rows[i + 1][s], rows[i + 1][s + 1]), (rows[i][s], rows[i + 1][s + 1], rows[i][s + 1])):
                e = _vcross(_vsub(b, a), _vsub(c, a))
                if _vdot(e, e) < 1e-20:
                    continue
                nn = _vunit(e)
                m = (-nn[0], -nn[1], -nn[2])
                piece.tri(a, b, c, nn, nn, nn)
                piece.tri(a, c, b, m, m, m)


def _leaf_at(piece: _Piece, o, e1, e2, c, beta: float, elev: float, L: float, W: float, fold: float, droop: float) -> None:
    d = tuple(e1[k] * math.cos(beta) + e2[k] * math.sin(beta) for k in range(3))
    direction = tuple(d[k] * math.cos(elev) + c[k] * math.sin(elev) for k in range(3))
    up = tuple(c[k] * math.cos(elev) - d[k] * math.sin(elev) for k in range(3))
    _leaf(piece, o, direction, up, L, W, fold, droop)


def _ring_base(piece: _Piece, R: float, hw: float, hb: float) -> None:
    profile = [(R - hw, 0.0), (R + hw, 0.0)]
    for k in range(9):
        a = (k / 8) * math.pi
        profile.append((R + hw * math.cos(a), hb * math.sin(a)))
    _lathe(piece, profile, 0.0, 0.0, 0.0, 48, ORIGIN)


def _pillar(parts: _Roles, x: float, y: float, z: float, r: float, h: float) -> None:
    _lathe(parts.of("wax"), [(0, 0), (r, 0), (r, h - 0.006), (r - 0.004, h), (0, h - 0.003)], x, y, z, 24, ORIGIN)
    parts.of("wick").frustum((x, y, z + h - 0.004), (x, y, z + h + 0.008), 0.0012, 0.0008, 5, True)
    _lathe(parts.of("flame"), FLAME, x, y, z + h + 0.004, 10, ORIGIN)


def _lantern(parts: _Roles, x: float, y: float) -> None:
    size, height, wall = WREATH["lantern"]["size"], WREATH["lantern"]["height"], WREATH["lantern"]["wall"]
    h = size / 2
    glass = parts.of("glass")
    glass.box(x - h, x + h, y - h, y + h, 0, 0.004)
    glass.box(x - h, x - h + wall, y - h, y + h, 0.004, height)
    glass.box(x + h - wall, x + h, y - h, y + h, 0.004, height)
    glass.box(x - h + wall, x + h - wall, y - h, y - h + wall, 0.004, height)
    glass.box(x - h + wall, x + h - wall, y + h - wall, y + h, 0.004, height)
    gilt = parts.of("gilt")
    gilt.box(x - h - 0.001, x + h + 0.001, y - h - 0.001, y - h + 0.004, height - 0.006, height)
    gilt.box(x - h - 0.001, x + h + 0.001, y + h - 0.004, y + h + 0.001, height - 0.006, height)
    gilt.box(x - h - 0.001, x - h + 0.004, y - h + 0.004, y + h - 0.004, height - 0.006, height)
    gilt.box(x + h - 0.004, x + h + 0.001, y - h + 0.004, y + h - 0.004, height - 0.006, height)
    _lathe(parts.of("metal"), TEALIGHT, x, y, 0.004, 20, ORIGIN)
    _lathe(parts.of("wax"), [(0, 0), (0.0182, 0), (0.0182, 0.0105), (0, 0.0105)], x, y, 0.0055, 20, ORIGIN)
    parts.of("wick").frustum((x, y, 0.015), (x, y, 0.022), 0.001, 0.0007, 5, True)
    _lathe(parts.of("flame"), [(r * 0.8, z * 0.75) for r, z in FLAME], x, y, 0.019, 10, ORIGIN)


def _poinsettias(parts: _Roles, R: float) -> None:
    H = WREATH["head"]
    greens = parts.of("greens")
    hw, hb = WREATH["base"]["poinsettia"]
    _ring_base(greens, R, hw, hb)
    bloom = parts.of("bloom")
    bud = parts.of("bud")
    N = max(5, round_half_up((math.pi * 2 * R) / H["pitch"]))
    rh = min(H["max_r"], ((math.pi * R) / N) * H["overlap"])
    M = max(8, round_half_up((math.pi * 2 * R) / 0.06))
    up = (0.0, 0.0, 1.0)
    for k in range(M):
        phi = ((k + 0.5) / M) * math.pi * 2
        radial = (math.cos(phi), math.sin(phi), 0.0)
        tangent = (-math.sin(phi), math.cos(phi), 0.0)
        for side in (1, -1):
            r = R + side * hw * 0.6
            _leaf_at(greens, (r * radial[0], r * radial[1], hb * 0.8), (side * radial[0], side * radial[1], 0.0), tangent, up,
                     (k % 2) * 0.3 - 0.15, -0.2, H["leaf"] * (1 if side > 0 else 0.8), H["leaf"] * 0.45, 0.12, -0.06)
    for k in range(N):
        phi = (k / N) * math.pi * 2
        radial = (math.cos(phi), math.sin(phi), 0.0)
        e1 = (-math.sin(phi), math.cos(phi), 0.0)
        out = 1 if k % 2 == 0 else -1
        tilt = out * 0.35
        r = R + out * H["stagger"]
        c = (radial[0] * math.sin(tilt), radial[1] * math.sin(tilt), math.cos(tilt))
        e2 = _vcross(c, e1)
        o = (r * radial[0], r * radial[1], H["z"] + (0.0 if out > 0 else 0.012))
        spin = k * 0.37
        for i in range(6):
            _leaf_at(greens, (o[0] - c[0] * 0.01, o[1] - c[1] * 0.01, o[2] - c[2] * 0.01), e1, e2, c, spin + 0.3 + (i / 6) * math.pi * 2, -0.05,
                     1.25 * rh, 0.5 * rh, 0.12, -0.1)
        for i in range(8):
            _leaf_at(bloom, o, e1, e2, c, spin + (i / 8) * math.pi * 2, 0.1, rh, 0.42 * rh, 0.18, -0.12)
        o2 = (o[0] + c[0] * 0.006, o[1] + c[1] * 0.006, o[2] + c[2] * 0.006)
        for i in range(6):
            _leaf_at(bloom, o2, e1, e2, c, spin + math.pi / 6 + (i / 6) * math.pi * 2, 0.45, 0.62 * rh, 0.28 * rh, 0.15, -0.05)
        center = (o[0] + c[0] * 0.012, o[1] + c[1] * 0.012, o[2] + c[2] * 0.012)
        bud.sphere(center, c, 0.0045, 4, 6)
        for i in range(6):
            b = (i / 6) * math.pi * 2
            p = (center[0] + 0.008 * (e1[0] * math.cos(b) + e2[0] * math.sin(b)), center[1] + 0.008 * (e1[1] * math.cos(b) + e2[1] * math.sin(b)),
                 center[2] + 0.008 * (e1[2] * math.cos(b) + e2[2] * math.sin(b)) - 0.002)
            bud.sphere(p, c, 0.0045, 4, 6)


def _pine_wreath(parts: _Roles, R: float) -> None:
    S = WREATH["sprig"]
    hw, hb = WREATH["base"]["pine"]
    greens = parts.of("greens")
    _ring_base(greens, R, hw, hb)
    for row in (-2, -1, 0, 1, 2):
        r = R + row * S["rows"]
        n = max(8, round_half_up((math.pi * 2 * r) / S["pitch"]))
        z = hb * math.sqrt(max(0.0, 1 - ((row * S["rows"]) / hw) ** 2))
        for j in range(n):
            phi = (j / n) * math.pi * 2 + row * 0.4
            radial = (math.cos(phi), math.sin(phi), 0.0)
            tangent = (-math.sin(phi), math.cos(phi), 0.0)
            d = _vunit((0.75 * tangent[0] + 0.2 * row * radial[0], 0.75 * tangent[1] + 0.2 * row * radial[1], 0.45 - 0.12 * abs(row)))
            b = (r * radial[0], r * radial[1], z)
            greens.frustum((b[0] - d[0] * 0.01, b[1] - d[1] * 0.01, b[2] - d[2] * 0.01),
                           (b[0] + d[0] * S["length"], b[1] + d[1] * S["length"], b[2] + d[2] * S["length"]), S["r"], 0.003, 5, True)
    bloom = parts.of("bloom")
    gilt = parts.of("gilt")
    for k in range(8):
        phi = (k / 8) * math.pi * 2
        r = R + (0.03 if k % 2 == 0 else -0.02)
        c = (r * math.cos(phi), r * math.sin(phi), 0.085)
        bloom.sphere(c, (0.0, 0.0, 1.0), WREATH["bauble"]["r"], 8, 12)
        gilt.frustum((c[0], c[1], c[2] + WREATH["bauble"]["r"] - 0.003), (c[0], c[1], c[2] + WREATH["bauble"]["r"] + 0.007), 0.007, 0.007, 8, True)
        g = phi + math.pi / 8
        gilt.sphere((R * math.cos(g), R * math.sin(g), 0.085), (0.0, 0.0, 1.0), WREATH["bauble"]["gold"], 6, 10)


def wreath_parts(d: Dressing):
    """Wianek na środek stołu (jak ``wreathMeshes`` w CRM): środek w (0, 0), Z = 0 na blacie. Bez wianka — pusta lista."""
    if d.wreath == "none":
        return []
    D = d.wreath_size
    key = f"wreath:{d.wreath}:{round_half_up(D * 1000)}:{d.wreath_candles}"

    def make():
        parts = _Roles()
        R = max(0.06, D / 2 - WREATH["base"]["inset"][d.wreath])
        if d.wreath == "poinsettia":
            _poinsettias(parts, R)
        else:
            _pine_wreath(parts, R)
        if d.wreath_candles in ("pillars", "all"):
            P = WREATH["pillar"]
            if R - 0.07 >= 0.095:
                for k, h in enumerate(P["heights"]):
                    a = math.pi / 2 + (k * math.pi * 2) / 3
                    _pillar(parts, P["ring"] * math.cos(a), P["ring"] * math.sin(a), 0.0, P["r"], h)
            else:
                _pillar(parts, 0.0, 0.0, 0.0, P["r"], P["single"])
        if d.wreath_candles in ("lanterns", "all"):
            r = D / 2 + WREATH["lantern"]["gap"]
            for k in range(4):
                a = math.pi / 4 + (k * math.pi) / 2
                _lantern(parts, r * math.cos(a), r * math.sin(a))
        return parts.done()

    return _cached(key, make)


def wreath_spots(round_table: bool, length: float):
    """Środki wianków na stole (długość wzdłuż Y): okrągły — jeden, prostokątny — co ok. 2 m długości."""
    if round_table:
        return [(0.0, 0.0)]
    n = max(1, round_half_up(length / 2))
    return [(0.0, -length / 2 + ((k + 0.5) * length) / n) for k in range(n)]


# --- stół z krzesłami i nakryciem ----------------------------------------------------------------------------------------------

def _colored(parts) -> trimesh.Trimesh:
    """Części (kolor, wierzchołki trójkątów, normalne) → jedna siatka z kolorami ścian."""
    vertices = np.concatenate([pos for _, pos, _ in parts])
    faces = np.arange(len(vertices)).reshape(-1, 3)
    colors = np.concatenate([np.tile(np.array(_rgba(color), dtype=np.uint8), (len(pos) // 3, 1)) for color, pos, _ in parts])
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=colors)
    return mesh


def _looked(parts, d: Dressing):
    return [(color, pos, nrm) for role, pos, nrm in parts if (color := look(d, role)) is not None]


def table_body_mesh(round_table: bool, width: float, length: float, height: float, d: Dressing) -> trimesh.Trimesh:
    """Stół bez krzeseł (jak ``table`` w ``visualizationSolids.ts``): obrus do ziemi, ze zwisem 30 cm (nogi stołu pod obrusem)
    albo blat bez obrusa na nogach; długość wzdłuż Y."""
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
    return _colored([(colors[role], pos, nrm) for role, pos, nrm in body.done()])


def chair_mesh(d: Dressing) -> trimesh.Trimesh:
    """Krzesło przodem w +X w kolorach stołu (obicie / pokrowiec, rama, poduszka, szarfa)."""
    return _colored(_looked(chair_parts(d.chair), d))


def place_mesh(d: Dressing) -> trimesh.Trimesh | None:
    """Nakrycie jednego miejsca (X od krawędzi stołu w głąb blatu) w kolorach stołu, w wersji do plików (``_LOD``);
    ``None`` — bez nakrycia."""
    parts = _looked(place_parts(d, fine=False), d)
    return _colored(parts) if parts else None


def drape_mesh(d: Dressing, radius: float | None, extra: float) -> trimesh.Trimesh | None:
    """Serweta przy jednym miejscu (u473) w kolorze stołu; ``None`` — bez serwety."""
    parts = _looked(drape_parts(d, radius, extra), d)
    return _colored(parts) if parts else None


def wreath_mesh(d: Dressing) -> trimesh.Trimesh | None:
    """Wianek na środek stołu (u473) w kolorach stołu; ``None`` — bez wianka."""
    parts = _looked(wreath_parts(d), d)
    return _colored(parts) if parts else None


def cloth_extra(d: Dressing) -> float:
    """O ile obrus wystaje poza krawędź blatu (obrus ze zwisem: 1 cm) — zwis serwety na obrusie."""
    return 0.01 if d.cloth == "drop" else 0.0


def place_top(d: Dressing, height: float) -> float:
    """Wysokość blatu pod nakryciem (obrus ze zwisem leży 2 mm nad blatem)."""
    return height + 0.002 if d.cloth == "drop" else height


def chair_key(d: Dressing) -> tuple:
    return ("chair", d.chair, d.chair_color, d.sash or "-")


def place_key(d: Dressing) -> tuple:
    return ("place", d.plates, d.charger, d.charger_color, int(d.charger_clear), d.bead_color, f"{d.charger_size:.3f}", d.napkin, d.napkin_color, d.cutlery,
            f"{int(d.water)}{int(d.wine)}{int(d.flute)}")


def rgba(color: str) -> tuple[float, float, float, float]:
    """Kolor części w eksporcie (MVR, GLB bez kolorów ścian)."""
    r, g, b, a = _rgba(color)
    return r / 255, g / 255, b / 255, a / 255


# --- bufet: bemary, ekspres do kawy, szklanki, patery z ciastem (u540) ---------------------------------------------------------

# Jak ``BUFFET_WARE`` w ``visualizationTableware.ts`` (i ``SceneTableware`` na Macu): bemar prostokątny GN 1/1 630 × 360 × 310 mm,
# okrągły Ø 460 × 310 mm, ekspres automatyczny 320 × 420 × 600 mm (przodem w +X), szklanki (profil ``water``) co 85 mm, patera
# Ø 320 mm z ciastem Ø 220 mm. Bryły — początek na blacie w środku podstawy; w scenie z CRM to ``prop`` z ``params["ware"]``.
BUFFET_WARES = ("chafer-rect", "chafer-round", "coffee", "glasses", "cake")
BUFFET_GLASS_PITCH = 0.085
BUFFET_COLORS = {"steel": "#c9cdd2", "handle": "#2b2c30", "machine": "#26272b", "screen": "#24384d", "cup": "#f7f6f2",
                 "stand": "#f7f6f2", "cake": "#c98f5a", "icing": "#f4ead8"}


def _lid_arch(piece: _Piece, hw: float, h: float, y0: float, y1: float, z0: float, segs: int) -> None:
    """Łuk pokrywy bemara prostokątnego: półelipsa w poprzek (X), wzdłuż Y, z dnami na końcach."""
    pts = []
    for i in range(segs + 1):
        t = math.pi - (i / segs) * math.pi
        pts.append((hw * math.cos(t), z0 + h * math.sin(t), _vunit((math.cos(t) / hw, 0.0, math.sin(t) / h))))
    for i in range(segs):
        xa, za, na = pts[i]
        xb, zb, nb = pts[i + 1]
        _face(piece, (xa, y0, za), (xa, y1, za), (xb, y1, zb), na, na, nb)
        _face(piece, (xa, y0, za), (xb, y1, zb), (xb, y0, zb), na, nb, nb)
    piece.flat([(x, y0, z) for x, z, _ in pts], (0.0, -1.0, 0.0))
    piece.flat([(x, y1, z) for x, z, _ in pts], (0.0, 1.0, 0.0))


def buffet_ware_parts(ware: str, scale: float = 1.0, count: int = 0, cols: int = 1):
    """Części wyposażenia bufetu (rola, wierzchołki, normalne) w skali ``scale`` — jak ``buffetWareMeshes`` w CRM."""
    if ware not in BUFFET_WARES:
        raise ValueError(f"Nieznane wyposażenie bufetu: {ware}.")

    def make():
        parts = _Roles()
        if ware == "chafer-rect":
            steel, dark = parts.of("steel"), parts.of("handle")
            for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
                steel.box(sx * 0.165 - 0.008, sx * 0.165 + 0.008, sy * 0.29 - 0.008, sy * 0.29 + 0.008, 0.0, 0.1)
            for sx in (1, -1):
                steel.box(sx * 0.172 - 0.006, sx * 0.172 + 0.006, -0.3, 0.3, 0.085, 0.1)
            for sy in (1, -1):
                steel.box(-0.178, 0.178, sy * 0.3 - 0.006, sy * 0.3 + 0.006, 0.085, 0.1)
            steel.box(-0.16, 0.16, -0.285, 0.285, 0.1, 0.17)
            steel.box(-0.172, 0.172, -0.297, 0.297, 0.17, 0.178)
            _lid_arch(steel, 0.165, 0.11, -0.283, 0.283, 0.178, 12)
            dark.box(-0.0125, 0.0125, -0.07, 0.07, 0.288, 0.31)
            for y in (-0.14, 0.14):
                dark.frustum((0.0, y, 0.02), (0.0, y, 0.07), 0.033, 0.033, 16)
        elif ware == "chafer-round":
            steel, dark = parts.of("steel"), parts.of("handle")
            for k in range(3):
                a = (k / 3) * math.pi * 2 + math.pi / 6
                x, y = 0.2 * math.cos(a), 0.2 * math.sin(a)
                steel.box(x - 0.008, x + 0.008, y - 0.008, y + 0.008, 0.0, 0.1)
            steel.frustum((0.0, 0.0, 0.085), (0.0, 0.0, 0.1), 0.23, 0.23, 40)
            steel.frustum((0.0, 0.0, 0.1), (0.0, 0.0, 0.17), 0.2, 0.205, 40)
            _lathe(steel, [(0, 0.17), (0.215, 0.17), (0.215, 0.178), (0.2, 0.18), (0.19, 0.215), (0.165, 0.245), (0.12, 0.272), (0.06, 0.286),
                           (0, 0.288)], 0.0, 0.0, 0.0, 40, ORIGIN)
            _lathe(dark, [(0, 0.286), (0.012, 0.286), (0.022, 0.296), (0.02, 0.306), (0.01, 0.31), (0, 0.31)], 0.0, 0.0, 0.0, 16, ORIGIN)
            dark.frustum((0.0, 0.0, 0.02), (0.0, 0.0, 0.07), 0.033, 0.033, 16)
        elif ware == "coffee":
            body, steel = parts.of("machine"), parts.of("steel")
            body.box(-0.21, 0.17, -0.16, 0.16, 0.035, 0.56)
            body.box(-0.21, 0.21, -0.16, 0.16, 0.34, 0.56)
            body.box(-0.21, 0.1, -0.16, 0.16, 0.0, 0.035)
            parts.of("screen").box(0.21, 0.214, -0.07, 0.07, 0.43, 0.52)
            steel.box(0.12, 0.2, -0.045, 0.045, 0.3, 0.34)
            steel.box(0.1, 0.25, -0.14, 0.14, 0.0, 0.025)
            body.frustum((-0.07, 0.0, 0.56), (-0.07, 0.0, 0.6), 0.075, 0.07, 24)
            cup = parts.of("cup")
            profile = [(0, 0), (0.028, 0), (0.034, 0.01), (0.037, 0.055), (0.034, 0.057), (0.031, 0.012), (0, 0.008)]
            for y in (-0.04, 0.04):
                _lathe(cup, profile, 0.17, y, 0.025, 16, ORIGIN)
        elif ware == "glasses":
            glass = parts.of("glass")
            rows = max(1, -(-count // cols))
            for k in range(count):
                r, c = divmod(k, cols)
                _lathe(glass, PROFILES["water"], (c - (cols - 1) / 2) * BUFFET_GLASS_PITCH, (r - (rows - 1) / 2) * BUFFET_GLASS_PITCH,
                       0.0, 12, ORIGIN)
        else:
            _lathe(parts.of("stand"), [(0, 0), (0.085, 0), (0.085, 0.006), (0.03, 0.02), (0.016, 0.05), (0.016, 0.1), (0.03, 0.11), (0.16, 0.112),
                                       (0.162, 0.12), (0.15, 0.12), (0, 0.118)], 0.0, 0.0, 0.0, 40, ORIGIN)
            _lathe(parts.of("cake"), [(0, 0.118), (0.11, 0.118), (0.11, 0.188), (0, 0.188)], 0.0, 0.0, 0.0, 40, ORIGIN)
            _lathe(parts.of("icing"), [(0, 0.186), (0.112, 0.186), (0.113, 0.194), (0.108, 0.2), (0.07, 0.204), (0, 0.205)], 0.0, 0.0, 0.0, 40,
                   ORIGIN)
        return [(role, pos * scale, nrm) for role, pos, nrm in parts.done()]

    return _cached(f"buffet:{ware}:{round_half_up(scale * 1000)}:{count}:{cols}", make)


def buffet_ware_mesh(ware: str, scale: float = 1.0, count: int = 0, cols: int = 1) -> trimesh.Trimesh:
    """Wyposażenie bufetu (u540) w kolorach ról (szklanki półprzezroczyste jak w nakryciu)."""
    colors = {**BUFFET_COLORS, "glass": WARE["glass"]}
    return _colored([(colors[role], pos, nrm) for role, pos, nrm in buffet_ware_parts(ware, scale, count, cols)])

