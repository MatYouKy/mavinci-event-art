"""Meyer Sound: bryły LINA, 900-LFC i ramy MG-MINA/LINA/750-LFC z rysunków producenta oraz olinowanie QuickFly.

Wygląd: modele z plików CAD Meyer Sound (``data/meyer/*.glb`` — LINA, MG-MINA/LINA, 900-LFC, olinowanie MRK-900, MG-LEOPARD/900,
MCF-900; te same pliki co ``public/models/meyer/`` w CRM i zasoby aplikacji na Maca, ``docs/wizualizator.md`` → „Meyer Sound —
modele z plików CAD”); bez pliku — bryły z rysunków poniżej. 900-LFC: stos na wózku MCF-900 (``caster``), olinowanie MRK-900
(łączniki GuideALinks i sworznie; ``rigging`` — w stosie do wyboru, podwieszone zawsze) i grono pod ramą MG-LEOPARD/900
(w katalogu ``array_frame`` od MG-LEOPARD) — położenia z pliku CAD 900-LFC_3D.

Te same wymiary i reguły co edytor wizualizacji w CRM (``src/lib/CRM/visualizations/visualizationMeyer.ts``) i na Macu
(``Visualizations/VisualizationMeyer.swift``) — liczby zmieniać we wszystkich trzech miejscach.

Źródła (docs.meyersound.com): LINA — karta katalogowa (515 × 213 × 389 mm, korpus 471 mm, profil boczny zwężony o 10°,
tył 149 mm), instrukcja obsługi (przedni GuideALink — oś obrotu między skrzyniami, tylny — kąty 0; 0,5; 1–11°; rama
„Maximum Downtilt” — górna LINA 0° i −5°, „Maximum Uptilt” — −5° i −10°; groundstack na ramie — etykiety tylnego łącznika
0–11 = −5°…+6°, najwyżej 6 skrzyń), instrukcja ramy MG-MINA/LINA/750-LFC (PN 05.207.101.02: 610 × 524 × 76 mm, 15,74 kg,
11 otworów środkowych co 51 mm, do 16 LINA przy 5:1); 900-LFC — karta katalogowa (698 × 621 × 632 mm, korpus 622 mm,
61,7 kg bez olinowania). Położenia sworzni i łączników zmierzone na rysunkach w skali (±1 mm); skok skrzyń 0,22 m i punkt
ramy 0,04 m nad górną skrzynią — z MAPP 3D 1.26.1 (``arrays.py``).

Układ skrzyni: środek bryły w (0, 0, 0), X — w przód, Y — w lewo, Z — w górę [m]. Położenia skrzyń w układzie elementu
bez jego pochylenia (pochylenie dodaje macierz elementu, ``Item.matrix``). Kąty: dodatnie — przód w dół.
"""

from __future__ import annotations

import hashlib
import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import trimesh


@dataclass(frozen=True)
class Cabinet:
    model: str
    depth: float
    width: float
    overall: float
    height: float
    weight: float


CABINETS = {
    "LINA": Cabinet("LINA", 0.389, 0.471, 0.515, 0.213, 19.5),
    "900-LFC": Cabinet("900-LFC", 0.632, 0.622, 0.698, 0.621, 61.7),
}
GRID_LABEL = "Rama MG-MINA/LINA"
GRID_WEIGHT = 15.74
GRID_HEIGHT = 0.076
LINKS_LABEL = "Łączniki GuideALinks"
LFC_GRID = "MG-LEOPARD/900"
LFC_GRID_LABEL = "Rama MG-LEOPARD/900"
CASTER_LABEL = "Wózek MCF-900"
RIGGING_LABEL = "Olinowanie MRK-900"
# 900-LFC z pliku CAD Meyer Sound (900-LFC_3D): rama MG-LEOPARD/900 nad górną skrzynią i wózek MCF-900 pod dolną — obrys w układzie
# tej skrzyni [m] (x0, x1, z0, z1, pół szerokości); wózek podnosi spód dolnej skrzyni o CASTER_LIFT; MCF-900 — najwyżej dwie skrzynie.
LFC_GRID_BOX = (-0.4555, 0.3965, 0.3144, 0.3906, 0.3381)
CASTER_BOX = (-0.3537, 0.3535, -0.4685, -0.2763, 0.3781)
CASTER_LIFT = 0.158
CASTER_MAX = 2
# 900-LFC na podłożu (u437, instrukcja Meyer Sound „QuickFly Rigging”): najwyżej trzy skrzynie w stosie — ryzyko przewrócenia.
LFC_GROUND_MAX = 3
CAD_DIR = Path(__file__).resolve().parent / "data" / "meyer"
CAD_FILES = {"LINA": "LINA.glb", "900-LFC": "900-LFC.glb", "grid": "MG-MINA-LINA.glb", "grid-900": "MG-LEOPARD-900.glb",
             "caster-900": "MCF-900.glb", "rig-900": "MRK-900.glb"}

LINA_SPLAYS = (0.0, 0.5, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0)
LINA_GRID_TOP = {"down": (0.0, 5.0), "up": (5.0, 10.0)}
LINA_BASE_LEVEL = 5.0
LINA_FLOWN_MAX = 16
LINA_GROUND_MAX = 6
MAPP_FRAME_OFFSET = 0.04

# LINA: profil boczny — przód pełnej wysokości na 23 mm, dalej zwężenie o 5° z góry i z dołu; tył 149 mm.
_HD, _HH, _HW, _TAPER, _SLOPE, _PITCH = 0.1945, 0.1065, 0.2355, 0.1715, 0.032 / 0.366, 0.22
# Sworznie GuideALinks: przednie 27 mm za frontem, 17,5 mm od góry i dołu; tylne 52,5 mm przed tyłem, 16,5 mm od krawędzi.
_FX, _FZ, _RX, _RZ = 0.1675, 0.089, -0.142, 0.0626
# Łączniki w kanale olinowania między korpusem a płytą boczną (plik CAD Meyer: 227–233 mm od osi skrzyni).
_LINK_Y, _GAP = 0.23, 0.007
# Rama: łącznik przy końcu ramy — oś 57 mm od końca, 14,4 mm nad spodem, sworznie łącznika co 39,4 mm; łącznik środkowy
# 309,5 mm dalej. Groundstack: przedni otwór 50,7 mm od końca ramy, tylny 311,7 mm za nim.
_G_END, _G_BACK, _G_UP, _G_TOP, _G_HALF, _G_INNER = 0.057, 0.553, 0.0144, 0.0616, 0.262, 0.2395
_G_END_LINK, _G_MIDDLE, _G_STACK_FRONT, _G_STACK_SPAN = 0.0394, 0.3095, 0.0507, 0.3117
_LINK_WIDTH, _LINK_THICKNESS = 0.025, 0.006

# Uchwyty LINA bez ramy (u438, ``params["hardware"]``; jak ``MEYER_HARDWARE`` w ``visualizationMeyer.ts``): jarzmo MYA-MINA/LINA
# (PN 40.207.104.01, 5,85 kg) — podwieszone do 3 LINA (uptilt do 30°, downtilt do 90°), na sztycy do 2 (downtilt do 30°, uptilt do 90°);
# płytka MPA-2 przy dwóch skrzyniach (na dolnej), MPA-3 przy jednej i trzech (na środkowej). Uchwyt U MUB-MINA/LINA (PN 40.207.030.01,
# 2,63 kg) — na podłożu albo na sztycy do 2 LINA; jedna LINA w ustawieniu maksymalnego uptiltu (szczelina z przodu) płynnie od 0°
# do +20°, w ustawieniu maksymalnego downtiltu (uchwyt obrócony o 180°, szczelina z tyłu) od +10° do −10°; dwie — tylko 0°, +5°, +10°
# w obu ustawieniach. Na sztycę — adapter 35 mm. Od u537 uchwyt U także podwieszony (odbity w pionie, płyta na górze): do 5 LINA
# (z kratownicy na obejmie 2), jedna od +10° do −20°, kilka — +10°, 0°, −5°, −10°, −20°. Źródła: Meyer Sound „QuickFly Rigging” i rysunek „LINA 2D” (lina_2d.dwg): wymiary, położenie osi obrotu względem skrzyń.
HARDWARE = {
    "mya": {"label": "Jarzmo MYA-MINA/LINA", "weight": 5.85, "flown_max": 3, "pole_max": 2, "flown_tilt": (-30.0, 90.0), "pole_tilt": (-90.0, 30.0)},
    "mub": {"label": "Uchwyt MUB-MINA/LINA", "weight": 2.63, "max": 2, "single_tilt": (-20.0, 10.0), "multi_tilt": (0.0, -5.0, -10.0),
            "flown_max": 5, "truss_max": 2, "flown_single_tilt": (-10.0, 20.0), "flown_multi_tilt": (-10.0, 0.0, 5.0, 10.0, 20.0)},
}
POLE_ADAPTER = {"label": "Adapter na sztycę 35 mm", "height": 0.0928, "half_x": 0.055, "half_y": 0.0895}
# Jarzmo (początek w osi obrotu, z w górę — podwieszone): rura 25,4 × 50,8 mm, płytka górna 158,75 × 101,6 × 4,75 mm (wierzch —
# punkt zawieszenia, 412,4 mm nad osią), płytki ramion 63,5 mm z dołem po łuku; oś 10,6 mm przed środkiem LINA, przy dwóch skrzyniach
# 107,7 mm nad środkiem dolnej; na sztycy — odwrócone na adapterze (oś 505,2 mm nad wierzchem sztycy).
_YOKE = {"top": 0.4124, "bar_top": 0.4077, "bar_bottom": 0.3823, "outer": 0.2861, "inner": 0.2607, "tube": 0.0254, "arm_end": 0.0203,
         "plate_in": 0.256, "plate_half": 0.03175, "plate_top": 0.0635, "top_x": 0.0508, "top_y": 0.079375, "knob": 0.0155,
         "knob_out": 0.025, "pivot_x": 0.0106, "pivot_two": 0.1077}
# Uchwyt U (początek pod osią sztycy na spodzie płyty): płyta 152,4 × 480,5 × 3,8 mm, boki 3 mm do 108,7 mm, tylna śruba (oś pochylenia)
# 63,5 mm za osią i 63,5 mm nad spodem; spód LINA 18,5 mm nad spodem płyty, oś sztycy 14,2 mm przed środkiem LINA. Szczelina z przodu
# — łuk wokół tylnej śruby (125,5 mm), przy 0° śruba skrzyni na jej dole: 61,5 mm przed osią sztycy, 52,6 mm nad spodem (u444,
# rysunek LINA 2D, „MUB-MINA_SIDE-ASSY_POLE_x2-MINA_A/B” — oba ustawienia, uchwyt obrócony o 180° wokół osi sztycy).
_UBR = {"half": 0.0762, "half_y": 0.24025, "inner": 0.2373, "plate": 0.0038, "lift": 0.0185, "axis_x": 0.0142, "bolt_x": -0.0635,
        "bolt_z": 0.0635, "slot_x": 0.06149, "slot_z": 0.05257}
_UBR_SIDE = ((-0.0762, 0.0), (0.0762, 0.0), (0.0762, 0.0572), (0.0705, 0.0978), (0.068, 0.1036), (0.0568, 0.1087), (-0.0668, 0.0758),
             (-0.0725, 0.0725), (-0.0762, 0.0635))
_MPA_OUTLINE = {
    "mpa2": ((-0.073, -0.044), (-0.067, -0.051), (0.067, -0.051), (0.073, -0.044), (0.073, -0.028), (0.022, 0.023), (0.0, 0.032),
             (-0.022, 0.023), (-0.073, -0.028)),
    "mpa3": ((-0.064, -0.062), (-0.052, -0.074), (0.073, -0.086), (0.086, -0.072), (0.086, 0.072), (0.073, 0.086), (0.066, 0.084),
             (-0.016, 0.027), (-0.029, 0.014)),
}
_MPA_Y = (0.2575, 0.2605)
HARDWARE_PART_LABELS = {"yoke": "Jarzmo MYA-MINA/LINA", "yoke-down": "Jarzmo MYA-MINA/LINA", "mpa2": "Płytki MPA-2-MINA/LINA",
                        "mpa3": "Płytki MPA-3-MINA/LINA", "ubracket": "Uchwyt MUB-MINA/LINA", "ubracket-back": "Uchwyt MUB-MINA/LINA",
                        "ubracket-hung": "Uchwyt MUB-MINA/LINA", "ubracket-hung-back": "Uchwyt MUB-MINA/LINA",
                        "ubolt": "Śruby uchwytu MUB-MINA/LINA", "adapter": "Adapter na sztycę 35 mm"}

COLORS = {
    "body": "#2a2c30", "grille": "#141517", "rig": "#4a4e55", "grid": "#33363c", "pin": "#a9aeb5", "amp": "#3b3e44",
    "handle": "#8c929a", "hole": "#0e0f11",
}


def meyer_model(entry) -> str | None:
    """Model Meyer Sound z katalogu (``mapp.model``); ``None`` — inny głośnik."""
    raw = re.sub(r"\s+", "-", str((getattr(entry, "mapp", None) or {}).get("model") or "").strip().upper())
    return raw if raw in CABINETS else None


def has_grid(entry) -> bool:
    """Rama do gron z katalogu to MG-MINA/LINA (w MAPP 3D „MG-MINA forward”)."""
    return bool(re.match(r"MG-MINA", str((getattr(entry, "mapp", None) or {}).get("array_frame") or "").strip(), re.I))


def has_lfc_grid(entry) -> bool:
    """Rama MG-LEOPARD/900 w katalogu 900-LFC (``array_frame`` zaczyna się od MG-LEOPARD)."""
    return bool(re.match(r"MG-LEOPARD", str((getattr(entry, "mapp", None) or {}).get("array_frame") or "").strip(), re.I))


_CAD: dict[str, trimesh.Trimesh | None] = {}


def cad_mesh(kind: str) -> trimesh.Trimesh | None:
    """Model z pliku CAD Meyer Sound (GLB z ``data/meyer``) w układzie skrzyni albo ramy, kolory ścian z materiałów;
    ``None`` — brak pliku. glTF: x — w lewo, y — w górę, z — w przód → układ skrzyni (x — w przód, y — w lewo, z — w górę)."""
    if kind not in _CAD:
        path = CAD_DIR / CAD_FILES[kind]
        if not path.is_file():
            _CAD[kind] = None
        else:
            from .models import GLTF_TO_LOCAL, _face_colors, scene_meshes

            meshes = []
            for _, mesh in scene_meshes(trimesh.load(str(path), force="scene")):
                colors = (np.clip(_face_colors(mesh), 0, 1) * 255).round().astype(np.uint8)
                plain = trimesh.Trimesh(vertices=mesh.vertices, faces=mesh.faces, process=False)
                plain.visual = trimesh.visual.ColorVisuals(plain, face_colors=colors)
                meshes.append(plain)
            out = trimesh.util.concatenate(meshes)
            out.apply_transform(GLTF_TO_LOCAL)
            _CAD[kind] = out
    found = _CAD[kind]
    return found.copy() if found is not None else None


# --- siatki ---------------------------------------------------------------------------------------

def _rgba(color: str) -> tuple[int, int, int, int]:
    v = color.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), 255


class _Mesh:
    """Trójkąty z kolorami ścian (jak ``Mesh`` w ``visualizationMeyer.ts``)."""

    def __init__(self) -> None:
        self.tris: list[list[tuple[float, float, float]]] = []
        self.colors: list[tuple[int, int, int, int]] = []

    def face(self, points, outward, color: str) -> None:
        pts = [tuple(float(c) for c in p) for p in points]
        n = np.zeros(3)
        for i, a in enumerate(pts):
            b = pts[(i + 1) % len(pts)]
            n += ((a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1]))
        if np.linalg.norm(n) < 1e-12:
            return
        if float(np.dot(n, outward)) < 0:
            pts = pts[::-1]
        rgba = _rgba(color)
        for i in range(1, len(pts) - 1):
            self.tris.append([pts[0], pts[i], pts[i + 1]])
            self.colors.append(rgba)

    def box(self, x0, x1, y0, y1, z0, z1, color: str) -> None:
        self.prism([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1, color)

    def prism(self, profile, y0: float, y1: float, color: str) -> None:
        """Bryła z wypukłego wielokąta w płaszczyźnie X–Z, wyciągnięta od y0 do y1."""
        cx = sum(p[0] for p in profile) / len(profile)
        cz = sum(p[1] for p in profile) / len(profile)
        for i, (ax, az) in enumerate(profile):
            bx, bz = profile[(i + 1) % len(profile)]
            self.face([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], ((ax + bx) / 2 - cx, 0, (az + bz) / 2 - cz), color)
        self.face([(x, y0, z) for x, z in profile], (0, -1, 0), color)
        self.face([(x, y1, z) for x, z in profile], (0, 1, 0), color)

    def cylinder(self, p0, p1, r: float, segments: int, color: str) -> None:
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        axis = p1 - p0
        length = float(np.linalg.norm(axis))
        if length < 1e-9:
            return
        w = axis / length
        helper = np.array([0.0, 0.0, 1.0]) if abs(w[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
        u = np.cross(w, helper)
        u /= np.linalg.norm(u)
        v = np.cross(w, u)

        def ring(p):
            return [p + u * math.cos(2 * math.pi * k / segments) * r + v * math.sin(2 * math.pi * k / segments) * r
                    for k in range(segments)]

        a, b = ring(p0), ring(p1)
        for k in range(segments):
            k1 = (k + 1) % segments
            t = 2 * math.pi * (k + 0.5) / segments
            self.face([a[k], a[k1], b[k1], b[k]], u * math.cos(t) + v * math.sin(t), color)
        self.face(a, -w, color)
        self.face(b, w, color)

    def trimesh(self) -> trimesh.Trimesh:
        vertices = np.asarray(self.tris, dtype=float).reshape(-1, 3)
        faces = np.arange(len(vertices)).reshape(-1, 3)
        mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
        mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=np.asarray(self.colors, dtype=np.uint8))
        return mesh


def _lina_top(x: float) -> float:
    return _HH if x >= _TAPER else _HH - (_TAPER - x) * _SLOPE


def _lina(m: _Mesh) -> None:
    front, rear = 0.1915, -0.1825

    def profile(x0, x1, inset):
        return [(x1, -_HH + inset), (x1, _HH - inset), (_TAPER, _HH - inset), (x0, _lina_top(x0) - inset),
                (x0, -_lina_top(x0) + inset), (_TAPER, -_HH + inset)]

    c = COLORS
    m.prism(profile(rear, front, 0.0), -_HW, _HW, c["body"])
    m.box(front, _HD, -0.2295, 0.2295, -0.1005, 0.1005, c["grille"])
    for side in (1, -1):
        y0, y1, out = side * _HW, side * 0.2435, side * 0.2445
        m.prism(profile(-0.1915, 0.1915, 0.003), min(y0, y1), max(y0, y1), c["rig"])
        m.box(-0.075, 0.095, min(y1, out), max(y1, out), -0.04, 0.045, c["hole"])
        for x, z in ((_FX, _FZ), (_FX, -_FZ), (_RX, _RZ), (_RX, -_RZ)):
            m.cylinder((x, y1, z), (x, side * 0.2575, z), 0.0085, 10, c["pin"])
    m.box(-0.1885, rear, -0.19, 0.19, -0.062, 0.062, c["amp"])
    m.box(-0.1925, -0.1885, 0.045, 0.185, -0.055, 0.055, c["amp"])
    for y, z in ((0.15, 0.025), (0.105, 0.025), (0.128, -0.03)):
        m.cylinder((-0.1925, y, z), (-0.1945, y, z), 0.011, 10, c["pin"])
    for i in range(14):
        y = -0.185 + i * 0.016
        m.box(-_HD, -0.1885, y, y + 0.004, -0.055, 0.055, c["amp"])


def _lfc(m: _Mesh) -> None:
    c = COLORS
    m.box(-0.31, 0.31, -0.311, 0.311, -0.3005, 0.2985, c["body"])
    m.box(0.31, 0.316, -0.294, 0.294, -0.2855, 0.2835, c["grille"])
    for x in (0.208, -0.208):
        m.box(x - 0.0135, x + 0.0135, -0.278, 0.278, 0.2985, 0.3105, c["rig"])
        m.box(x - 0.0135, x + 0.0135, -0.278, 0.278, -0.3105, -0.3005, c["rig"])
    for side in (1, -1):
        m.cylinder((0.283, side * 0.3365, 0.0035), (-0.13, side * 0.3365, 0.0035), 0.0125, 12, c["handle"])
        for x in (0.283, -0.13):
            y0, y1 = side * 0.311, side * 0.349
            m.box(x - 0.015, x + 0.015, min(y0, y1), max(y0, y1), -0.0315, 0.0385, c["rig"])
    m.cylinder((0, 0, 0.2985), (0, 0, 0.3015), 0.055, 24, c["rig"])
    m.cylinder((0, 0, 0.2985), (0, 0, 0.302), 0.0175, 16, c["hole"])
    m.box(-0.314, -0.31, -0.28, 0.28, 0.0985, 0.2745, c["amp"])
    m.box(-0.316, -0.314, 0.13, 0.28, 0.11, 0.265, c["amp"])
    for i in range(24):
        y = -0.275 + i * 0.0165
        m.box(-0.316, -0.314, y, y + 0.004, 0.105, 0.268, c["amp"])


def cabinet_mesh(model: str) -> trimesh.Trimesh:
    """Skrzynia modelu w układzie skrzyni (środek w (0, 0, 0)), kolory ścian — model z pliku CAD, bez niego z rysunków."""
    cad = cad_mesh(model)
    if cad is not None:
        return cad
    m = _Mesh()
    (_lina if model == "LINA" else _lfc)(m)
    return m.trimesh()


def _outline(box) -> trimesh.Trimesh:
    x0, x1, z0, z1, half = box
    m = _Mesh()
    m.box(x0, x1, -half, half, z0, z1, COLORS["grid"])
    return m.trimesh()


def lfc_grid_mesh() -> trimesh.Trimesh:
    """Rama MG-LEOPARD/900 w układzie górnej 900-LFC (położenie z pliku CAD); bez pliku — prostopadłościan z obrysu."""
    cad = cad_mesh("grid-900")
    return cad if cad is not None else _outline(LFC_GRID_BOX)


def caster_mesh() -> trimesh.Trimesh:
    """Wózek MCF-900 w układzie dolnej 900-LFC (położenie z pliku CAD); bez pliku — prostopadłościan z obrysu."""
    cad = cad_mesh("caster-900")
    return cad if cad is not None else _outline(CASTER_BOX)


def rigging_mesh() -> trimesh.Trimesh | None:
    """Olinowanie MRK-900 900-LFC (łączniki GuideALinks nad skrzynią, osie łączników, sworznie) w układzie skrzyni — z pliku CAD
    (900-LFC „with Top Links” rozdzielony na skrzynię i olinowanie); bez pliku — ``None`` (bryła z rysunków nie ma olinowania)."""
    return cad_mesh("rig-900")


def grid_mesh() -> trimesh.Trimesh:
    """Rama MG-MINA/LINA w układzie ramy: początek w osi łącznika przy końcu ramy, X — w stronę tego końca."""
    cad = cad_mesh("grid")
    if cad is not None:
        return cad
    m = _Mesh()
    c = COLORS
    z0, z1 = -_G_UP, _G_TOP
    zc = (z0 + z1) / 2
    for side in (1, -1):
        a, b = side * _G_INNER, side * _G_HALF
        m.box(-_G_BACK, _G_END, min(a, b), max(a, b), z0, z1, c["grid"])
        for x in (0.02, -0.516):
            m.cylinder((x, side * 0.2385, zc), (x, side * 0.2622, zc), 0.016, 14, c["hole"])
    m.box(_G_END - 0.02, _G_END, -_G_INNER, _G_INNER, z0, z1, c["grid"])
    m.box(-_G_BACK, -_G_BACK + 0.02, -_G_INNER, _G_INNER, z0, z1, c["grid"])
    m.box(-_G_BACK + 0.02, _G_END - 0.02, -0.0254, 0.0254, z0, z1, c["grid"])
    middle = (_G_END - _G_BACK) / 2
    for k in range(11):
        x = middle + (k - 5) * 0.0508
        m.cylinder((x, -0.0264, zc), (x, 0.0264, zc), 0.012, 12, c["hole"])
    return m.trimesh()


def links_mesh(links) -> trimesh.Trimesh:
    """Łączniki GuideALinks (pręty po obu stronach skrzyń) w układzie elementu."""
    m = _Mesh()
    for (ax, az), (bx, bz) in links:
        dx, dz = bx - ax, bz - az
        length = math.hypot(dx, dz)
        if length < 1e-4:
            continue
        d = (dx / length, dz / length)
        n = (d[1], -d[0])
        h = _LINK_WIDTH / 2
        profile = [(ax - d[0] * h - n[0] * h, az - d[1] * h - n[1] * h), (ax - d[0] * h + n[0] * h, az - d[1] * h + n[1] * h),
                   (bx + d[0] * h + n[0] * h, bz + d[1] * h + n[1] * h), (bx + d[0] * h - n[0] * h, bz + d[1] * h - n[1] * h)]
        for side in (1, -1):
            y = side * _LINK_Y
            m.prism(profile, y - _LINK_THICKNESS / 2, y + _LINK_THICKNESS / 2, COLORS["rig"])
    return m.trimesh()


def links_key(links) -> str:
    text = ";".join(f"{v:.4f}" for link in links for point in link for v in point)
    return "meyer-links:" + hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]


def _plate_yz(m: _Mesh, profile, x0: float, x1: float, color: str) -> None:
    """Płyta z wielokąta w płaszczyźnie Y–Z (X od x0 do x1) — żebra adaptera."""
    cy = sum(p[0] for p in profile) / len(profile)
    cz = sum(p[1] for p in profile) / len(profile)
    for i, (ay, az) in enumerate(profile):
        by, bz = profile[(i + 1) % len(profile)]
        m.face([(x0, ay, az), (x0, by, bz), (x1, by, bz), (x1, ay, az)], (0, (ay + by) / 2 - cy, (az + bz) / 2 - cz), color)
    m.face([(x0, y, z) for y, z in profile], (-1, 0, 0), color)
    m.face([(x1, y, z) for y, z in profile], (1, 0, 0), color)


def hardware_mesh(kind: str) -> trimesh.Trimesh:
    """Uchwyt LINA (u438) jak ``meyerHardwareMeshes`` w CRM: jarzmo (``yoke`` — podwieszone, ``yoke-down`` — odwrócone, początek w osi
    obrotu), płytki MPA (``mpa2``/``mpa3``, w osi obrotu w układzie skrzyni), uchwyt U (``ubracket``, od u444 też ``ubracket-back`` —
    obrócony o 180°) i adapter na sztycę (``adapter``) — początek na spodzie w osi sztycy; śruby uchwytu U (``ubolt``, u444) — w osi
    śruby."""
    m = _Mesh()
    c = COLORS
    steel = c["grid"]
    if kind in ("yoke", "yoke-down"):
        k = 1 if kind == "yoke" else -1
        Y = _YOKE

        def zz(a, b):
            return (a, b) if k > 0 else (-b, -a)

        m.box(-Y["tube"], Y["tube"], -Y["outer"], Y["outer"], *zz(Y["bar_bottom"], Y["bar_top"]), steel)
        for side in (1, -1):
            a, b = side * Y["inner"], side * Y["outer"]
            m.box(-Y["tube"], Y["tube"], min(a, b), max(a, b), *zz(Y["arm_end"], Y["bar_bottom"]), steel)
            plate = [(math.cos(math.pi + i / 8 * math.pi) * Y["plate_half"], k * math.sin(math.pi + i / 8 * math.pi) * Y["plate_half"])
                     for i in range(9)]
            plate += [(Y["plate_half"], k * Y["plate_top"]), (-Y["plate_half"], k * Y["plate_top"])]
            cc = side * Y["plate_in"]
            m.prism(plate, min(cc, a), max(cc, a), steel)
            m.cylinder((0, b, 0), (0, side * (Y["outer"] + Y["knob_out"]), 0), Y["knob"], 12, c["hole"])
        m.box(-Y["top_x"], Y["top_x"], -Y["top_y"], Y["top_y"], *zz(Y["bar_top"], Y["top"]), steel)
        face = k * Y["top"]
        m.cylinder((0, 0, face), (0, 0, face + k * 0.0005), 0.00635, 12, c["hole"])
    elif kind in ("mpa2", "mpa3"):
        for side in (1, -1):
            a, b = side * _MPA_Y[0], side * _MPA_Y[1]
            m.prism(_MPA_OUTLINE[kind], min(a, b), max(a, b), c["rig"])
        m.cylinder((0, -_MPA_Y[1] - 0.004, 0), (0, _MPA_Y[1] + 0.004, 0), 0.006, 10, c["pin"])
    elif kind in ("ubracket", "ubracket-back", "ubracket-hung", "ubracket-hung-back"):
        # Obrócony o 180° wokół osi sztycy (u444) — lustro w x (płyta symetryczna); podwieszony (u537) — dodatkowo lustro w z.
        U = _UBR
        back = kind.endswith("-back")
        hung = kind.startswith("ubracket-hung")
        outline = tuple((-x, z) for x, z in reversed(_UBR_SIDE)) if back else _UBR_SIDE
        if hung:
            outline = tuple((x, -z) for x, z in reversed(outline))
            m.box(-U["half"], U["half"], -U["half_y"], U["half_y"], -U["plate"], 0.0, steel)
        else:
            m.box(-U["half"], U["half"], -U["half_y"], U["half_y"], 0.0, U["plate"], steel)
        for side in (1, -1):
            a, b = side * U["inner"], side * U["half_y"]
            m.prism(outline, min(a, b), max(a, b), steel)
    elif kind == "ubolt":
        U = _UBR
        for side in (1, -1):
            m.cylinder((0.0, side * U["half_y"], 0.0), (0.0, side * (U["half_y"] + 0.008), 0.0), 0.009, 10, c["pin"])
    elif kind == "adapter":
        A = POLE_ADAPTER
        h = A["height"]
        m.box(-A["half_x"], A["half_x"], -A["half_y"], A["half_y"], h - 0.008, h, steel)
        m.cylinder((0, 0, 0), (0, 0, 0.07), 0.0225, 16, steel)
        m.cylinder((0, 0, -0.0005), (0, 0, 0), 0.0175, 14, c["hole"])
        for side in (1, -1):
            y0, y1 = side * 0.0205, side * 0.0245
            m.prism([(-0.0225, 0.03), (0.0225, 0.03), (A["half_x"], h - 0.008), (-A["half_x"], h - 0.008)], min(y0, y1), max(y0, y1), steel)
            x0, x1 = side * 0.0205, side * 0.0245
            _plate_yz(m, [(-0.0225, 0.03), (0.0225, 0.03), (A["half_y"], h - 0.008), (-A["half_y"], h - 0.008)], min(x0, x1), max(x0, x1), steel)
        m.cylinder((0.0225, 0, 0.035), (0.06, 0, 0.035), 0.005, 10, c["pin"])
        m.cylinder((0.06, -0.025, 0.035), (0.06, 0.025, 0.035), 0.007, 10, c["hole"])
    else:
        raise ValueError(f"Nieznany uchwyt LINA: {kind}.")
    return m.trimesh()


# --- olinowanie -----------------------------------------------------------------------------------

@dataclass
class Pose:
    """Środek skrzyni w układzie elementu (X — w przód, Z — w górę) i kąt [°] (+ przód w dół)."""

    x: float
    z: float
    a: float


@dataclass
class Rig:
    model: str
    cabinet: Cabinet
    array: bool
    flown: bool
    grid_orientation: str
    top: float
    base: float
    ground_frame: bool
    splays: list[float]
    cabinets: list[Pose] = field(default_factory=list)
    # Rama: początek jej układu (MG-MINA/LINA — oś łącznika przy końcu ramy; MG-LEOPARD/900 — środek górnej 900-LFC)
    # i odwrócenie (koniec z łącznikami do tyłu skrzyń); model ramy w grid_model.
    grid: tuple[float, float, bool] | None = None
    grid_model: str = "MG-MINA/LINA"
    # Wózek MCF-900 pod dolną 900-LFC (położenie tej skrzyni).
    caster: Pose | None = None
    # 900-LFC z olinowaniem MRK-900 (łączniki i sworznie na każdej skrzyni): podwieszone zawsze, w stosie — ``params["rigging"]``.
    rigging: bool = False
    links: list[tuple[tuple[float, float], tuple[float, float]]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    # Jarzmo MYA-MINA/LINA albo uchwyt MUB-MINA/LINA (u438) — ``Hardware``; ``None`` — bez uchwytu.
    hardware: "Hardware | None" = None


@dataclass
class Hardware:
    """Uchwyt LINA (u438): rodzaj, oś obrotu po pochyleniu (w układzie elementu z pochyleniem), jarzmo odwrócone (na sztycy), spód
    uchwytu U, adapter na sztycę i części z położeniami w układzie elementu bez pochylenia (``pose_matrix``; macierz elementu dodaje
    pochylenie — jarzmo i uchwyt U zostają pionowo / poziomo, płytka MPA obraca się ze skrzyniami)."""

    kind: str
    label: str
    pivot: tuple[float, float]
    inverted: bool
    base: float
    adapter: bool
    parts: list[tuple[str, "Pose"]] = field(default_factory=list)
    # Uchwyt U obrócony o 180° (u444, maksymalny downtilt — szczelina z tyłu): przy pochyleniu w dół.
    reversed: bool = False


def point(pose: Pose, px: float, pz: float) -> tuple[float, float]:
    t = math.radians(pose.a)
    return pose.x + px * math.cos(t) + pz * math.sin(t), pose.z - px * math.sin(t) + pz * math.cos(t)


def _through(at, px: float, pz: float, a: float) -> Pose:
    t = math.radians(a)
    return Pose(at[0] - (px * math.cos(t) + pz * math.sin(t)), at[1] - (-px * math.sin(t) + pz * math.cos(t)), a)


def _allowed(value, allowed, what: str, name: str) -> float:
    try:
        v = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name}: {what} musi być liczbą.") from exc
    for a in allowed:
        if abs(v - a) < 1e-6:
            return a
    options = "; ".join(f"{a:g}".replace(".", ",") for a in allowed)
    raise ValueError(f"{name}: {what} — dozwolone {options}.")


def _splays(item, count: int) -> tuple[float, list[float]]:
    """Kąty z ``params["splays"]`` (lista ``count`` kątów od góry: pierwszy — górna LINA pod ramą, dalej między skrzyniami)."""
    raw = item.params.get("splays")
    values = [0.0] * count if raw is None else list(raw)
    if len(values) != count:
        raise ValueError(f"{item.name}: splays musi mieć {count} kątów (jeden na skrzynię).")
    rest = [_allowed(v, LINA_SPLAYS, "kąty między LINA (tylne GuideALinks)", item.name) for v in values[1:]]
    return values[0], rest


def rig(item, entry) -> Rig | None:
    """Olinowanie elementu ``speaker`` z modelem Meyer Sound (``None`` — inny głośnik), jak ``meyerRig`` w CRM.

    Grono LINA (rama MG-MINA w katalogu, co najmniej dwie skrzynie, podwieszone albo na podłodze, ``params["array"]`` nie
    ``False``): każda kolejna skrzynia obraca się wokół przedniego sworznia o kąt z tylnego łącznika. Parametry:
    ``grid`` (``"down"`` — maksymalny downtilt, ``"up"`` — maksymalny uptilt), ``splays`` (pierwszy kąt — górna LINA pod ramą,
    w stosie 0), ``base`` (etykieta łącznika dolnej LINA na ramie, 5 = 0°) i ``ground_frame`` (stos na ramie).
    """
    if item.kind != "speaker":
        return None
    model = meyer_model(entry)
    if not model:
        return None
    cab = CABINETS[model]
    p = item.params
    count = int(p.get("count", 1))
    stack = p.get("stack", "ground")
    array = model == "LINA" and has_grid(entry) and count >= 2 and stack in ("flown", "ground") and p.get("array", True) is not False
    flown = stack == "flown"
    grid_orientation = p.get("grid", "down")
    if grid_orientation not in LINA_GRID_TOP:
        raise ValueError(f"{item.name}: grid musi być 'down' albo 'up'.")
    out = Rig(model=model, cabinet=cab, array=array, flown=flown, grid_orientation=grid_orientation, top=0.0,
              base=LINA_BASE_LEVEL, ground_frame=p.get("ground_frame", True) is not False, splays=[])
    kind = hardware_kind(item, model)
    if kind:
        out.array = False
        # Kąty między skrzyniami na tylnych GuideALinks (u444; pierwszy — jak w gronie, tu bez znaczenia).
        _, out.splays = _splays(item, count)
        return _hardware_rig(item, out, count, stack, kind)
    if not array:
        h = cab.height
        # 900-LFC: stos na wózku MCF-900 (spód dolnej skrzyni nad podłożem) albo grono pod ramą MG-LEOPARD/900 nad górną skrzynią.
        on_caster = model == "900-LFC" and stack == "ground" and p.get("caster") is True
        lift = CASTER_LIFT if on_caster else 0.0
        out.cabinets = [Pose(0.0, -(k + 0.5) * h if flown else lift + (count - k - 0.5) * h, 0.0) for k in range(count)]
        if model == "900-LFC" and flown and has_lfc_grid(entry):
            out.grid = (0.0, out.cabinets[0].z, False)
            out.grid_model = LFC_GRID
        out.rigging = model == "900-LFC" and (flown or p.get("rigging") is True)
        if on_caster:
            out.caster = out.cabinets[-1]
            if count > CASTER_MAX:
                out.warnings.append(f"Wózek MCF-900 przewozi najwyżej {CASTER_MAX} skrzynie 900-LFC (Meyer Sound).")
        if model == "900-LFC" and stack == "ground" and not on_caster and count > LFC_GROUND_MAX:
            out.warnings.append(f"Na podłożu najwyżej {LFC_GROUND_MAX} skrzynie 900-LFC w stosie — wyżej grozi przewróceniem (Meyer Sound).")
        return out
    first_angle, out.splays = _splays(item, count)

    def front(pose: Pose, top: bool):
        return point(pose, _FX, _FZ if top else -_FZ)

    def rear(pose: Pose, top: bool):
        return point(pose, _RX, _RZ if top else -_RZ)

    if flown:
        out.top = _allowed(first_angle, LINA_GRID_TOP[grid_orientation], "kąt górnej LINA pod ramą", item.name)
        if grid_orientation == "down":
            pin = (_FX, -_HH + _FZ)
            first = _through(pin, _FX, _FZ, out.top)
            g = (pin[0], pin[1] + _G_END_LINK)
            out.grid = (g[0], g[1], False)
            out.links += [(g, pin), ((g[0] - _G_MIDDLE, g[1]), rear(first, True))]
        else:
            pin = (_RX, -_HH + _RZ)
            first = _through(pin, _RX, _RZ, out.top)
            g = (pin[0], pin[1] + _G_END_LINK)
            out.grid = (g[0], g[1], True)
            out.links += [(g, pin), ((g[0] + _G_MIDDLE, g[1]), front(first, True))]
        out.cabinets.append(first)
        for k in range(1, count):
            upper = out.cabinets[-1]
            hinge = point(upper, _FX, _FZ - _PITCH)
            lower = _through(hinge, _FX, _FZ, upper.a + out.splays[k - 1])
            out.links += [(front(upper, False), hinge), (rear(upper, False), rear(lower, True))]
            out.cabinets.append(lower)
        if count > LINA_FLOWN_MAX:
            out.warnings.append(f"Rama MG-MINA/LINA unosi najwyżej {LINA_FLOWN_MAX} LINA (współczynnik 5:1).")
        return out

    if abs(float(first_angle)) > 1e-6:
        raise ValueError(f"{item.name}: w stosie na podłodze pierwszy kąt to 0 (kąt dolnej LINA — base).")
    out.base = _allowed(p.get("base", LINA_BASE_LEVEL), LINA_SPLAYS, "etykieta łącznika dolnej LINA na ramie", item.name)
    if out.ground_frame:
        hole = (_FX, GRID_HEIGHT + _GAP + _HH + _FZ - _PITCH)
        bottom = [_through(hole, _FX, _FZ - _PITCH, LINA_BASE_LEVEL - out.base)]
        out.grid = (hole[0] + _G_STACK_FRONT - _G_END, _G_UP, False)
        out.links += [(front(bottom[0], False), hole), (rear(bottom[0], False), (hole[0] - _G_STACK_SPAN, hole[1]))]
        if count > LINA_GROUND_MAX:
            out.warnings.append(f"Na ramie MG-MINA/LINA stoi najwyżej {LINA_GROUND_MAX} LINA.")
    else:
        bottom = [Pose(0.0, _GAP + _HH, 0.0)]
    for j in range(1, count):
        lower = bottom[-1]
        splay = out.splays[count - 1 - j]
        hinge = point(lower, _FX, _FZ)
        upper = _through(hinge, _FX, _FZ - _PITCH, lower.a - splay)
        out.links += [(front(upper, False), hinge), (rear(upper, False), rear(lower, True))]
        bottom.append(upper)
    out.cabinets = bottom[::-1]
    return out


def hardware_kind(item, model: str | None) -> str | None:
    """Uchwyt LINA z ``params["hardware"]`` (``"mya"`` albo ``"mub"``; od u537 MUB też podwieszony), inne modele — ``None``."""
    value = item.params.get("hardware")
    if value is None or value == "":
        return None
    if value not in HARDWARE:
        raise ValueError(f"{item.name}: hardware musi być 'mya' albo 'mub'.")
    if model != "LINA":
        return None
    return value


def _rotate_around(p, c, a: float) -> tuple[float, float]:
    t = math.radians(a)
    dx, dz = p[0] - c[0], p[1] - c[1]
    return c[0] + dx * math.cos(t) + dz * math.sin(t), c[1] - dx * math.sin(t) + dz * math.cos(t)


def _hardware_rig(item, out: Rig, count: int, stack: str, kind: str) -> Rig:
    """LINA na jarzmie MYA-MINA/LINA albo uchwycie U MUB-MINA/LINA (u438), jak ``hardwareRig`` w CRM: skrzynie na GuideALinks (od u444
    z kątami między skrzyniami, skrzynia na uchwycie przy 0°), oś obrotu w osi elementu, pochylenie obraca skrzynie wokół niej (uchwyt U
    przy pochyleniu w dół obrócony o 180°). Położenia zwracane bez pochylenia elementu (doda je macierz elementu): obrót o −pochylenie
    wokół początku elementu."""
    flown = stack == "flown"
    t = float(item.tilt or 0.0)
    # Skrzynia na uchwycie: MUB — dolna (podwieszony, u537 — górna), MYA — z płytką MPA (przy dwóch dolna, przy jednej i trzech środkowa).
    hung = kind == "mub" and flown
    ref = (0 if flown else count - 1) if kind == "mub" else 1 if count == 2 else (count - 1) // 2
    raw = [Pose(0.0, 0.0, 0.0)]
    raw_links = []
    for k in range(1, count):
        upper = raw[-1]
        hinge = point(upper, _FX, _FZ - _PITCH)
        lower = _through(hinge, _FX, _FZ, upper.a + out.splays[k - 1])
        raw_links += [(point(upper, _FX, -_FZ), hinge), (point(upper, _RX, -_RZ), point(lower, _RX, _RZ))]
        raw.append(lower)
    center, a0 = (raw[ref].x, raw[ref].z), raw[ref].a

    def level(p):
        return _rotate_around(p, center, -a0)

    column = [Pose(*level((pose.x, pose.z)), pose.a - a0) for pose in raw]
    links = [(level(a), level(b)) for a, b in raw_links]
    adapter = stack == "stand" or (not flown and (kind == "mya" or item.params.get("pole_mount", True) is not False))
    lift = POLE_ADAPTER["height"] if adapter else 0.0
    base = 0.0
    plate = None
    reversed_ = False
    inserts = []
    H = HARDWARE[kind]
    if kind == "mya":
        local = (column[ref].x + _YOKE["pivot_x"], column[ref].z + (_YOKE["pivot_two"] if count == 2 else 0.0))
        pivot = (0.0, -_YOKE["top"]) if flown else (0.0, lift + _YOKE["top"])
        shift = (pivot[0] - local[0], pivot[1] - local[1])
        plate = "mpa2" if count == 2 else "mpa3"
        top_n = H["flown_max"] if flown else H["pole_max"]
        if count > top_n:
            out.warnings.append(f"Jarzmo MYA-MINA/LINA {'unosi' if flown else 'utrzyma na sztycy'} najwyżej {top_n} LINA (Meyer Sound).")
        lo, hi = H["flown_tilt"] if flown else H["pole_tilt"]
        if t < lo - 1e-9 or t > hi + 1e-9:
            out.warnings.append("Jarzmo podwieszone: uptilt najwyżej 30°, downtilt najwyżej 90° (Meyer Sound)." if flown
                                else "Jarzmo na sztycy: downtilt najwyżej 30°, uptilt najwyżej 90° (Meyer Sound).")
    else:
        # Śruby skrzyni: tylna w otworze osi szczeliny, przednia na dole szczeliny. W górę albo 0° — szczelina z przodu: jedna LINA
        # wokół tylnej śruby, dwie — wokół przedniej (otwory tylne 0°, +5°, +10°); w dół — uchwyt obrócony o 180°, przednia śruba
        # skrzyni w przednim otworze osi szczeliny, obrót wokół niej.
        # Podwieszony (u537): ten sam układ odbity w pionie (z → −z, pochylenie → −pochylenie), wynik odbity z powrotem.
        mz = -1.0 if hung else 1.0
        tm = mz * t
        base = lift
        bottom = Pose(column[ref].x, mz * column[ref].z, 0.0)
        rear = (_UBR["bolt_x"] + _UBR["axis_x"], _UBR["bolt_z"] - _UBR["lift"])
        fore = (_UBR["slot_x"] + _UBR["axis_x"], _UBR["slot_z"] - _UBR["lift"])
        reversed_ = tm > 1e-9
        if reversed_:
            pivot = (-_UBR["bolt_x"], base + _UBR["bolt_z"])
            zero = (pivot[0] - fore[0], pivot[1] - fore[1])
        else:
            zero = (-_UBR["axis_x"], base + _UBR["lift"])
            held = fore if count > 1 else rear
            pivot = (zero[0] + held[0], zero[1] + held[1])
        shift = (zero[0] - bottom.x, zero[1] + _HH - bottom.z)
        inserts = [(bottom.x + x, bottom.z - _HH + z) for x, z in (rear, fore)]
        pivot = (pivot[0], mz * pivot[1])
        shift = (shift[0], mz * shift[1])
        inserts = [(x, mz * z) for x, z in inserts]
        if hung:
            if count > H["flown_max"]:
                out.warnings.append(f"Podwieszony uchwyt MUB-MINA/LINA unosi najwyżej {H['flown_max']} LINA (Meyer Sound).")
            elif count > H["truss_max"]:
                out.warnings.append(f"Z kratownicy na obejmie uchwyt MUB-MINA/LINA unosi najwyżej {H['truss_max']} LINA — więcej tylko przy mocowaniu do konstrukcji (Meyer Sound).")
            if count > 1 and not any(abs(a - t) < 1e-6 for a in H["flown_multi_tilt"]):
                out.warnings.append("Kilka LINA na podwieszonym uchwycie MUB-MINA/LINA: Meyer Sound podaje tylko +10°, 0°, −5°, −10° i −20°.")
            elif count == 1 and (t < H["flown_single_tilt"][0] - 1e-9 or t > H["flown_single_tilt"][1] + 1e-9):
                out.warnings.append("Jedna LINA na podwieszonym uchwycie MUB-MINA/LINA: od +10° do −20° (Meyer Sound).")
        else:
            if count > H["max"]:
                out.warnings.append(f"Na uchwycie MUB-MINA/LINA stoją najwyżej {H['max']} LINA (Meyer Sound).")
            if count > 1 and not any(abs(a - t) < 1e-6 for a in H["multi_tilt"]):
                out.warnings.append("Dwie LINA na uchwycie MUB-MINA/LINA: Meyer Sound podaje tylko 0°, +5° i +10° (w obu ustawieniach uchwytu).")
            elif count == 1 and (t < H["single_tilt"][0] - 1e-9 or t > H["single_tilt"][1] + 1e-9):
                out.warnings.append("Jedna LINA na uchwycie MUB-MINA/LINA: od −10° do +20° (Meyer Sound).")

    def final(p):
        return _rotate_around((p[0] + shift[0], p[1] + shift[1]), pivot, t)

    def untilt(p):
        return _rotate_around(p, (0.0, 0.0), -t)

    out.cabinets = [Pose(*untilt(final((pose.x, pose.z))), pose.a) for pose in column]
    out.links = [(untilt(final(a)), untilt(final(b))) for a, b in links]
    hw = Hardware(kind=kind, label=H["label"], pivot=pivot, inverted=kind == "mya" and not flown, base=base, adapter=adapter,
                  reversed=reversed_)
    if kind == "mya":
        hw.parts.append(("yoke-down" if hw.inverted else "yoke", Pose(*untilt(pivot), -t)))
        hw.parts.append((plate, Pose(*untilt(pivot), 0.0)))
    else:
        hw.parts.append((f"ubracket{'-hung' if hung else ''}{'-back' if reversed_ else ''}", Pose(*untilt((0.0, base)), -t)))
        for p in inserts:
            hw.parts.append(("ubolt", Pose(*untilt(final(p)), -t)))
    if adapter:
        hw.parts.append(("adapter", Pose(0.0, 0.0, -t)))
    out.hardware = hw
    return out


def pose_matrix(pose: Pose) -> np.ndarray:
    """Macierz skrzyni w układzie elementu (środek skrzyni, pochylenie wokół Y)."""
    t = math.radians(pose.a)
    m = np.eye(4)
    m[:3, :3] = [[math.cos(t), 0, math.sin(t)], [0, 1, 0], [-math.sin(t), 0, math.cos(t)]]
    m[:3, 3] = (pose.x, 0.0, pose.z)
    return m


def grid_matrix(grid: tuple[float, float, bool]) -> np.ndarray:
    m = np.eye(4)
    if grid[2]:
        m[:2, :2] = [[-1, 0], [0, -1]]
    m[:3, 3] = (grid[0], 0.0, grid[1])
    return m


def _angle_text(down: float) -> str:
    v = round(-down, 1)
    text = f"{abs(v):g}".replace(".", ",")
    return "0°" if v == 0 else f"{'−' if v < 0 else '+'}{text}°"


def describe(r: Rig, frame: str) -> str:
    """Opis grona do tabeli głośników (kolumna „Elementy”)."""
    angles = ", kąty " + " / ".join(f"{a:.1f}".replace(".", ",") + "°" for a in r.splays) if any(r.splays) else ""
    n = len(r.cabinets)
    if r.flown:
        orientation = "maksymalny downtilt" if r.grid_orientation == "down" else "maksymalny uptilt"
        return f"rama {frame} ({orientation}, górna LINA {_angle_text(r.top)}), {n} × LINA{angles}"
    base = (f"stos na ramie MG-MINA/LINA (dolna LINA {_angle_text(LINA_BASE_LEVEL - r.base)}, łącznik "
            f"{r.base:g})".replace(".", ",") if r.ground_frame else "stos bez ramy")
    return f"{base}, {n} × LINA{angles}; w MAPP 3D rama {frame} nad gronem"


def mapp_frame(r: Rig) -> tuple[float, list[float], tuple[float, float, float]]:
    """Grono do MAPP 3D (Flown Loudspeaker System z ramą): kąt górnej skrzyni jako pochylenie ramy (kąt między ramą a górną
    skrzynią 0 — tylko ten sprawdzony w MAPP 3D), kąty między skrzyniami i punkt ramy 0,04 m nad przodem górnej skrzyni
    w układzie elementu bez jego pochylenia."""
    top = r.cabinets[0]
    x, z = point(top, r.cabinet.depth / 2, r.cabinet.height / 2 + MAPP_FRAME_OFFSET)
    return top.a, [0.0] + list(r.splays), (x, 0.0, z)
