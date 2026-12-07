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

from . import meyer
from .arrays import box_matrices, speaker_array
from .layout import RectTable, RoundTable, rect_table_chairs, round_table_chairs
from .scene import Item, Scene, item_matrix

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
    "wall": (0.86, 0.85, 0.82, 1.0),
    "column": (0.80, 0.79, 0.76, 1.0),
    "floor": (0.55, 0.45, 0.35, 1.0),
    "plan": (0.35, 0.35, 0.35, 1.0),
}

ROT_X_180 = np.diag([1.0, -1.0, -1.0, 1.0])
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


# --- prymitywy -----------------------------------------------------------------------------

def box(size: tuple[float, float, float], center: tuple[float, float, float]) -> trimesh.Trimesh:
    return trimesh.creation.box(extents=size, transform=trimesh.transformations.translation_matrix(center))


def rod(p0, p1, radius: float, sections: int = 8) -> trimesh.Trimesh:
    return trimesh.creation.cylinder(radius=radius, segment=np.array([p0, p1], dtype=float), sections=sections)


def disc(radius: float, z0: float, z1: float, sections: int = 32) -> trimesh.Trimesh:
    return trimesh.creation.cylinder(radius=radius, segment=np.array([[0, 0, z0], [0, 0, z1]]), sections=sections)


def concat(meshes: list[trimesh.Trimesh]) -> trimesh.Trimesh:
    return trimesh.util.concatenate([m for m in meshes if m is not None and len(m.faces)])


# --- bryły elementów ------------------------------------------------------------------------

def deck_mesh(w: float, d: float, t: float, height: float, leg: float = 0.06) -> trimesh.Trimesh:
    """Podest: płyta d×w×t z górą na wysokości ``height`` + 4 nogi. Środek w (0,0,0)."""
    parts = [box((d, w, t), (0, 0, height - t / 2))]
    leg_h = height - t
    if leg_h > 0.005:
        ix, iy = d / 2 - 0.05 - leg / 2, w / 2 - 0.05 - leg / 2
        for sx in (-1, 1):
            for sy in (-1, 1):
                parts.append(box((leg, leg, leg_h), (sx * ix, sy * iy, leg_h / 2)))
    return concat(parts)


def skirt_mesh(width: float, depth: float, height: float, t: float = 0.01) -> trimesh.Trimesh:
    """Wysłona sceny: front (x=0) i boki, scena za frontem (x od −depth do 0)."""
    h = max(height - 0.01, 0.01)
    return concat([
        box((t, width, h), (t / 2, 0, h / 2)),
        box((depth, t, h), (-depth / 2, width / 2 + t / 2, h / 2)),
        box((depth, t, h), (-depth / 2, -width / 2 - t / 2, h / 2)),
    ])


def stairs_mesh(w: float, d: float, h: float, steps: int) -> trimesh.Trimesh:
    """Schody wchodzące w stronę −X (na scenę). Przód (najniższy stopień) przy x=+d/2."""
    parts = []
    run = d / steps
    for k in range(steps):
        top = h * (k + 1) / steps
        x_front = d / 2 - run * k
        parts.append(box((x_front + d / 2, w, top), ((x_front - d / 2) / 2, 0, top / 2)))
    return concat(parts)


def led_cabinet_mesh(w: float, h: float, d: float, gap: float = 0.002) -> trimesh.Trimesh:
    return box((d, w - gap, h - gap), (0, 0, 0))


def truss_mesh(length: float, section: float, chord_r: float = 0.024, brace_r: float = 0.01) -> trimesh.Trimesh:
    """Kratownica kwadratowa wzdłuż lokalnego Y, oś w (0,0,0)."""
    c = section / 2 - chord_r
    corners = [(-c, -c), (c, -c), (c, c), (-c, c)]  # (x, z)
    y0, y1 = -length / 2, length / 2
    parts = [rod((x, y0, z), (x, y1, z), chord_r) for x, z in corners]
    bays = max(1, int(round(length / section)))
    ys = np.linspace(y0, y1, bays + 1)
    for f in range(4):
        a = corners[f]
        b = corners[(f + 1) % 4]
        for k in range(bays):
            p, q = (a, b) if k % 2 == 0 else (b, a)
            parts.append(rod((p[0], ys[k], p[1]), (q[0], ys[k + 1], q[1]), brace_r, sections=6))
    return concat(parts)


def lift_mesh(height: float, mast: float = 0.14, foot: float = 1.6) -> trimesh.Trimesh:
    """Wieża: krzyżak podpór, maszt do wysokości wideł (punkt (0,0,height) to góra wideł)."""
    return concat([
        box((foot, 0.08, 0.08), (0, 0, 0.12)),
        box((0.08, foot, 0.08), (0, 0, 0.12)),
        box((0.45, 0.45, 0.25), (0, 0, 0.30)),
        box((mast, mast, height - 0.4), (0, 0, 0.4 + (height - 0.4) / 2)),
        box((0.35, 0.5, 0.06), (0.2, 0, height - 0.03)),
    ])


def fixture_mesh(kind: str, w: float, d: float, h: float) -> trimesh.Trimesh:
    """Urządzenie w pozycji wiszącej: punkt montażu w (0,0,0), korpus poniżej."""
    if kind == "moving_head":
        base_h = 0.28 * h
        arm_w = 0.12 * w
        head_r = 0.36 * min(w, d)
        return concat([
            box((d, w, base_h), (0, 0, -base_h / 2)),
            box((0.35 * d, arm_w, h - base_h), (0, w / 2 - arm_w / 2, -base_h - (h - base_h) / 2)),
            box((0.35 * d, arm_w, h - base_h), (0, -w / 2 + arm_w / 2, -base_h - (h - base_h) / 2)),
            disc(head_r, -h * 0.98, -base_h - 0.02),
        ])
    if kind == "par":
        r = 0.5 * min(w, d)
        return concat([
            box((0.03, w, 0.04), (0, 0, -0.02)),
            disc(r, -h, -0.04),
        ])
    # listwa, panel, profil, inne: prostopadłościan pod punktem montażu
    return box((d, w, h), (0, 0, -h / 2))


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


def chair_mesh(size: float = 0.45, seat_h: float = 0.46, back_h: float = 0.92) -> trimesh.Trimesh:
    """Krzesło przodem w +X: siedzisko, oparcie z tyłu (−X), 4 nogi."""
    leg = 0.03
    i = size / 2 - leg / 2
    parts = [box((size, size, 0.04), (0, 0, seat_h - 0.02))]
    parts.append(box((0.03, size, back_h - seat_h), (-size / 2 + 0.015, 0, seat_h + (back_h - seat_h) / 2)))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(box((leg, leg, seat_h - 0.04), (sx * i, sy * i, (seat_h - 0.04) / 2)))
    return concat(parts)


def _place(mesh: trimesh.Trimesh, x: float, y: float, rz: float) -> trimesh.Trimesh:
    m = mesh.copy()
    m.apply_transform(item_matrix(x, y, 0.0, rz))
    return m


def round_table_mesh(table: RoundTable) -> trimesh.Trimesh:
    chair = chair_mesh(table.chair_size)
    parts = [disc(table.diameter / 2, 0.0, table.height, sections=40)]
    parts += [_place(chair, p.x, p.y, p.rz) for p in round_table_chairs(table)]
    return concat(parts)


def rect_table_mesh(table: RectTable) -> trimesh.Trimesh:
    chair = chair_mesh(table.chair_size)
    parts = [box((table.width, table.length, table.height), (0, 0, table.height / 2))]
    parts += [_place(chair, p.x, p.y, p.rz) for p in rect_table_chairs(table)]
    return concat(parts)


# --- rozbicie sceny na części ------------------------------------------------------------------

def _num(value, name: str) -> float:
    try:
        out = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Parametr {name} musi być liczbą.") from exc
    if not math.isfinite(out):
        raise ValueError(f"Parametr {name} musi być skończoną liczbą.")
    return out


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

PICTURE_KINDS = ("led_wall", "prop")
PICTURE_CELLS = 120  # kratki na dłuższym boku frontu
PICTURE_COLORS = 48  # kolory po redukcji (USDZ i 3DS — materiał na kolor)
PICTURE_GAP = 0.003  # m przed frontem (bez migotania z jego ścianą)
PICTURE_MAX_PIXELS = 4096 * 4096


def picture_mesh(path: str | Path, x: float, y0: float, y1: float, z0: float, z1: float) -> trimesh.Trimesh:
    """Grafika z CRM (ekran LED, telewizor, ścianka — ``params.image``) jako mozaika kolorowych kratek na płaszczyźnie
    x = const (przodem w +X, jak front elementu), y0…y1 (od lewej widza), z0…z1. Obraz przycięty do proporcji frontu
    (bez rozciągania), zmniejszony do ``PICTURE_CELLS`` kratek i ``PICTURE_COLORS`` kolorów — kolory ścian jak w modelach
    z kart sprzętu, więc ta sama grafika jest w GLB, USDZ, widokach i MVR."""
    from PIL import Image, ImageOps

    width, height = y1 - y0, z1 - z0
    if not (width > 0 and height > 0):
        raise ValueError("Front bez wymiarów — grafika pominięta.")
    with Image.open(path) as raw:
        if raw.width * raw.height > PICTURE_MAX_PIXELS:
            raise ValueError("Grafika ma za dużo pikseli (najwyżej 4096 × 4096).")
        image = ImageOps.exif_transpose(raw).convert("RGB")
    ratio = width / height
    iw, ih = image.size
    if iw / ih > ratio:
        cut = max(1, int(round(ih * ratio)))
        image = image.crop(((iw - cut) // 2, 0, (iw - cut) // 2 + cut, ih))
    else:
        cut = max(1, int(round(iw / ratio)))
        image = image.crop((0, (ih - cut) // 2, iw, (ih - cut) // 2 + cut))
    if width >= height:
        nx, ny = PICTURE_CELLS, max(1, int(round(PICTURE_CELLS * height / width)))
    else:
        nx, ny = max(1, int(round(PICTURE_CELLS * width / height))), PICTURE_CELLS
    small = image.resize((nx, ny), Image.Resampling.BOX)
    small = small.quantize(colors=PICTURE_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    pixels = np.asarray(small, dtype=np.uint8).reshape(ny, nx, 3)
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
    if item.kind == "prop" and parts:
        # Bryła zastępcza albo model z karty sprzętu (np. telewizor): przednia ściana prostopadłościanu obejmującego.
        (_, y0, z0), (x1, y1, z1) = geo.mesh(parts[0].geom_key).bounds
        return float(x1), float(y0), float(y1), float(z0), float(z1)
    return None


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
    try:
        key = geo.register(_key("picture", path, x, y0, y1, z0, z1), lambda: picture_mesh(path, x, y0, y1, z0, z1))
    except (ValueError, OSError) as exc:  # uszkodzony albo nieobsługiwany plik — element bez grafiki, reszta sceny dalej
        note = f"{item.name}: grafika pominięta ({exc})."
        if note not in scene.notes:
            scene.notes.append(note)
        return None
    return Part(name=f"Grafika — {item.name}"[:120], matrix=item.matrix(), geom_key=key, mvr_class="SceneObject",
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

    if item.kind == "stage":
        deck = p.get("deck", {"w": 1.0, "d": 2.0, "t": 0.09})
        dw, dd, dt = _num(deck["w"], "deck.w"), _num(deck["d"], "deck.d"), _num(deck["t"], "deck.t")
        width, depth, height = _num(p["width"], "width"), _num(p["depth"], "depth"), _num(p["height"], "height")
        nw, nd = round(width / dw), round(depth / dd)
        if nw < 1 or nd < 1 or abs(nw * dw - width) > 1e-6 or abs(nd * dd - depth) > 1e-6:
            raise ValueError(f"{item.name}: wymiar sceny {width}×{depth} m nie jest wielokrotnością podestu {dw}×{dd} m.")
        key = geo.register(_key("deck", dw, dd, dt, height), lambda: deck_mesh(dw, dd, dt, height))
        deck_catalog = p.get("deck_catalog") or item.catalog
        deck_entry = scene.catalog.get(deck_catalog) if deck_catalog else None
        name = deck_entry.label() + " " + f"{dw:g}×{dd:g} m" if deck_entry else f"Podest {dw:g}×{dd:g} m"
        for i in range(nd):
            for j in range(nw):
                local = item_matrix(-dd / 2 - i * dd, -width / 2 + dw / 2 + j * dw, 0.0)
                part(name, local, key, color=COLORS["deck"], catalog=deck_catalog)
        if p.get("skirt", True):
            skey = geo.register(_key("skirt", width, depth, height), lambda: skirt_mesh(width, depth, height))
            part("Wysłona sceny", np.eye(4), skey, color=COLORS["skirt"], outline="none", catalog=p.get("skirt_catalog"))
        return out

    if item.kind == "stairs":
        w, d, h = (entry.size_m["w"], entry.size_m["d"], entry.size_m["h"]) if entry else (1.0, 0.4, 0.4)
        steps = int(p.get("steps", 2))
        key = geo.register(_key("stairs", w, d, h, steps), lambda: stairs_mesh(w, d, h, steps))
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
        segments = p["segments"]
        total = sum(scene.catalog[s].size_m["d"] for s in segments)
        y = -total / 2
        color = COLORS["truss_black"] if p.get("black") else COLORS["truss"]
        for seg_key in segments:
            seg = scene.catalog[seg_key]
            length = seg.size_m["d"]
            key = geo.register(_key("truss", length, section), lambda L=length: truss_mesh(L, section))
            part(seg.label() + f" {length:g} m", item_matrix(0, y + length / 2, 0), key, mvr="Truss",
                 color=color, catalog=seg_key)
            y += length
        return out

    if item.kind == "lift":
        height = _num(p["height"], "height")
        key = geo.register(_key("lift", height), lambda: lift_mesh(height))
        part(entry.label() if entry else item.name, np.eye(4), key, color=COLORS["lift"])
        return out

    if item.kind == "fixture":
        s = entry.size_m
        ftype = p.get("type", "moving_head")
        key = _model_key(geo, entry, hanging=True) or geo.register(
            _key("fx", ftype, s["w"], s["d"], s["h"]), lambda: fixture_mesh(ftype, s["w"], s["d"], s["h"]))
        mount = p.get("mount", "hanging")
        if mount not in ("hanging", "standing"):
            raise ValueError(f"{item.name}: mount musi być 'hanging' albo 'standing'.")
        local = np.eye(4) if mount == "hanging" else ROT_X_180
        part(entry.label(), local, key, mvr="Fixture", color=COLORS["fixture"], fixture={"mount": mount, "type": ftype})
        return out

    if item.kind == "speaker":
        s = entry.size_m
        count = int(p.get("count", 1))
        stack = p.get("stack", "ground")
        if stack not in ("ground", "stand", "flown"):
            raise ValueError(f"{item.name}: stack musi być 'ground', 'stand' albo 'flown'.")
        uploaded = _model_key(geo, entry)
        rig = meyer.rig(item, entry)
        if rig:
            # Meyer Sound (meyer.py): skrzynie z plików CAD producenta (albo model z karty), rama MG-MINA/LINA albo MG-LEOPARD/900,
            # wózek MCF-900 i łączniki GuideALinks w położeniach z olinowania — jak w edytorze wizualizacji.
            speaker_array(item, entry)  # te same błędy parametrów grona co w tabeli MAPP 3D
            model = rig.model
            key = uploaded or geo.register(_key("meyer", model), lambda: meyer.cabinet_mesh(model))
            lift = item_matrix(0, 0, -rig.cabinet.height / 2) if uploaded else np.eye(4)  # model z karty: dół w z = 0
            for pose in rig.cabinets:
                part(entry.label(), meyer.pose_matrix(pose) @ lift, key, color=COLORS["speaker"])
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
            return out
        key = uploaded or geo.register(_key("cab", s["w"], s["d"], s["h"]), lambda: cabinet_mesh(s["w"], s["d"], s["h"]))
        arr = speaker_array(item, entry)
        if arr:
            # Grono (arrays.py): skrzynie wiszą od ramy z kątami między skrzyniami, jak w MAPP 3D.
            for local in box_matrices(arr, s["d"], s["h"], stack == "flown"):
                part(entry.label(), local, key, color=COLORS["speaker"])
            return out
        for k in range(count):
            z = -(k + 1) * s["h"] if stack == "flown" else k * s["h"]
            part(entry.label(), item_matrix(0, 0, z), key, color=COLORS["speaker"])
        return out

    if item.kind == "dj_booth":
        s = entry.size_m
        key = _model_key(geo, entry) or geo.register(_key("dj", s["w"], s["d"], s["h"]), lambda: dj_mesh(s["w"], s["d"], s["h"]))
        part(entry.label(), np.eye(4), key, color=COLORS["dj"])
        return out

    if item.kind == "table_round":
        table = RoundTable(**{k: v for k, v in p.items() if k in RoundTable.__dataclass_fields__})
        key = geo.register(_key("tround", table.diameter, table.seats, table.chair_offset),
                           lambda: round_table_mesh(table))
        part(item.name, np.eye(4), key, color=COLORS["table"], outline="circle_table")
        return out

    if item.kind == "table_rect":
        table = RectTable(**{k: v for k, v in p.items() if k in RectTable.__dataclass_fields__})
        key = geo.register(_key("trect", table.length, table.width, table.seats_per_side, table.sides,
                                table.seats_on_ends), lambda: rect_table_mesh(table))
        part(item.name, np.eye(4), key, color=COLORS["table"], outline="rect_table")
        return out

    if item.kind == "dance_floor":
        length, width = _num(p["length"], "length"), _num(p["width"], "width")
        key = geo.register(_key("floor", length, width), lambda: box((length, width, 0.005), (length / 2, 0, 0.0025)))
        part(item.name, np.eye(4), key, color=COLORS["dance_floor"])
        return out

    # prop: wymiary z katalogu albo z params["size"] (element bez powiązania z magazynem)
    s = entry.size_m if entry else p.get("size", {"w": 0.5, "d": 0.5, "h": 0.5})
    key = _model_key(geo, entry) or geo.register(_key("prop", s["w"], s["d"], s["h"]),
                                                 lambda: box((s["d"], s["w"], s["h"]), (0, 0, s["h"] / 2)))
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
                floor_polygons: list | None = None) -> tuple[list[Part], Geometry]:
    """Bryły sali: ściany i słupy (wyciągnięte do wysokości), podłoga, pozostałe linie rzutu.

    ``floor_polygons`` (sale łączone: obrysy części w układzie sceny) zastępują prostokąt ``floor_rect``.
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
    if floor_polygons:
        geo.register("venue:floor", lambda: floor_mesh(floor_polygons))
        parts.append(Part("Sala — podłoga", np.eye(4), "venue:floor", "SceneObject", COLORS["floor"],
                          layer="Sala", outline="none"))
    elif floor_rect:
        x0, y0, x1, y1 = floor_rect
        geo.register("venue:floor", lambda: box((x1 - x0, y1 - y0, 0.01), ((x0 + x1) / 2, (y0 + y1) / 2, -0.005)))
        parts.append(Part("Sala — podłoga", np.eye(4), "venue:floor", "SceneObject", COLORS["floor"],
                          layer="Sala", outline="none"))
    return parts, geo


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
