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
