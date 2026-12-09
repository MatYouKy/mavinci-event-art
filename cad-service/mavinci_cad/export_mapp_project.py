"""Gotowy projekt MAPP 3D (.mapp): rysunek DXF, głośniki, powierzchnie do predykcji i mikrofony.

Plik .mapp to archiwum ZIP z plikami XML (zapis MAPP 3D 1.26.1):
* project.xml — ustawienia projektu, warstwy (z warstwą zaimportowanego DXF), mikrofony,
* loudspeaker.xml — głośniki: IndividualLS, GroundStackedLSArray i FlownLSArray (grono: pierwszy
  element to rama, bez procesora; dalej skrzynie z kątem względem poprzedniej),
* geometry.xml — geometria (tu: płaskie wielokąty Free Draw z predykcją),
* microphone.xml, measurementviewer.xml — mikrofony i ustawienia Measurement View,
* deviceconfiguration.xml, compassimport.xml — procesor GALAXY 816 (nazwy wyjść),
* plik DXF z rysunkiem (MAPP 3D trzyma go w projekcie).

Pliki procesora i ustawienia domyślne pochodzą z szablonu `data/mapp3d_szablon.zip` —
projektu zapisanego w MAPP 3D 1.26.1. Pozostałe części buduje ten moduł.

Położenie w loudspeaker.xml:
* IndividualLS — X, Y, Z to środek przedniej ściany skrzyni (punkt „Front of Loudspeaker”;
  sprawdzone na projekcie zapisanym przez MAPP 3D),
* GroundStackedLSArray — punkt „Front”: przód podstawy, środek szerokości, poziom podłogi stosu.
Obrót: ToeAngle = z (Pan), TiltAngle = y (Tilt, dodatni w dół), RollAngle = x (Roll).
"""

from __future__ import annotations

import io
import math
import uuid
import zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET

import ezdxf
import numpy as np
from ezdxf import bbox as dxf_bbox

from .scene import Scene, item_matrix

TEMPLATE = Path(__file__).resolve().parent / "data" / "mapp3d_szablon.zip"
MAPP_NS = uuid.UUID("6d1c7f0e-2b4a-4f5e-9a63-1c8e0b7d5a21")
PROCESSOR = "GALAXY 816 1"
PROCESSOR_OUTPUTS = 16
PROCESSOR_CURRENT_230 = 0.3
OUTPUT_LABEL_MAX = 16
LAYER0 = "Layer 0"
DXF_LAYER = "Layer 1 (DXF)"
AUDIENCE_START_M = 1.0      # pierwsze miejsca widowni od przedniej krawędzi sceny
WALL_INSET_M = 0.5          # odstęp powierzchni od lica ścian
GRID_MARGIN_M = 5.0         # siatka MAPP 3D: zapas wokół rysunku
SEATED_EAR_M = 1.2          # wysokość uszu — widownia siedząca (pomoc MAPP 3D)
STANDING_EAR_M = 1.7        # wysokość uszu — widownia stojąca (pomoc MAPP 3D)

# Pobór prądu [A] przy 100 / 115 / 230 V na skrzynię, jak w projekcie zapisanym przez MAPP 3D 1.26.1.
MAPP_CURRENT_A = {
    "LINA": (2.8, 2.3, 1.16),
    "900-LFC": (5.2, 4.9, 2.5),
    "900-LFC front facing": (5.2, 4.9, 2.5),
    "ULTRA-X40 (110 x 50)": (2.2, 1.9, 1.0),
}

_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


# --- pomocnicze ---------------------------------------------------------------------------------

def _guid(key: str) -> str:
    return "{" + str(uuid.uuid5(MAPP_NS, key)) + "}"


def _num(value: float) -> str:
    value = round(float(value), 5)
    if value == 0:
        return "0"
    return format(value, ".10g")


def _qt_time(when: datetime) -> str:
    return f"{_DAYS[when.weekday()]} {_MONTHS[when.month - 1]} {when.day} {when:%H:%M:%S} {when.year}"


def _sub(parent: ET.Element, tag: str, text: str | None = None, **attrib) -> ET.Element:
    el = ET.SubElement(parent, tag, {k: str(v) for k, v in attrib.items()})
    if text is not None:
        el.text = text
    return el


def _xml(root: ET.Element) -> bytes:
    ET.indent(root, space="    ")
    body = ET.tostring(root, encoding="unicode", short_empty_elements=True)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n' + body).encode("utf-8")


def _text(root: ET.Element, path: str, value: str) -> None:
    el = root.find(path)
    if el is None:
        raise ValueError(f"Szablon MAPP 3D: brak {path}")
    el.text = value


# --- powierzchnie do predykcji -------------------------------------------------------------------

def _clip(poly: list[tuple[float, float]], a: np.ndarray, b: np.ndarray, keep_left: bool) -> list:
    """Przycięcie wielokąta półpłaszczyzną wyznaczoną przez prostą a→b (Sutherland–Hodgman)."""
    def side(p) -> float:
        s = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
        return s if keep_left else -s

    out: list[tuple[float, float]] = []
    for i, cur in enumerate(poly):
        prev = poly[i - 1]
        sc, sp = side(cur), side(prev)
        if sc >= 0:
            if sp < 0:
                t = sp / (sp - sc)
                out.append((prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])))
            out.append(cur)
        elif sp >= 0:
            t = sp / (sp - sc)
            out.append((prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])))
    return out


def _area(poly) -> float:
    return 0.5 * sum(poly[i - 1][0] * p[1] - p[0] * poly[i - 1][1] for i, p in enumerate(poly))


def _clean(poly, tol: float = 1e-6) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for p in poly:
        p = (float(round(p[0], 4)) + 0.0, float(round(p[1], 4)) + 0.0)
        if not pts or abs(p[0] - pts[-1][0]) > tol or abs(p[1] - pts[-1][1]) > tol:
            pts.append(p)
    if len(pts) > 1 and abs(pts[0][0] - pts[-1][0]) <= tol and abs(pts[0][1] - pts[-1][1]) <= tol:
        pts.pop()
    if len(pts) >= 3 and _area(pts) < 0:
        pts.reverse()
    return pts


def _subtract_convex(poly, hole) -> list:
    """poly − hole (hole wypukły, przeciwnie do ruchu wskazówek zegara) jako wypukłe kawałki."""
    pieces = []
    inside = list(poly)
    n = len(hole)
    for i in range(n):
        a, b = np.asarray(hole[i]), np.asarray(hole[(i + 1) % n])
        outside = _clip(inside, a, b, keep_left=False)
        if len(outside) >= 3:
            pieces.append(outside)
        inside = _clip(inside, a, b, keep_left=True)
        if len(inside) < 3:
            break
    return pieces


def _intersect_convex(poly, clip) -> list:
    out = list(poly)
    n = len(clip)
    for i in range(n):
        out = _clip(out, np.asarray(clip[i]), np.asarray(clip[(i + 1) % n]), keep_left=True)
        if len(out) < 3:
            return []
    return out


def _from_stage(scene: Scene) -> bool:
    """Widownia od AUDIENCE_START_M przed sceną — tylko gdy w scenie jest scena (punkt 0 na jej przedniej krawędzi, X w stronę
    widowni). Bez sceny (np. sala ze stałym podestem w rzucie, Level 27) punkt 0 jest w środku elementów, a X to oś rzutu —
    przycięcie odcinało pół sali (u463)."""
    return bool(scene.by_kind("stage"))


def _room_rect(scene: Scene, venue_segments, wall_layers) -> tuple[float, float, float, float] | None:
    walls = [venue_segments[n] for n in (wall_layers or []) if venue_segments and n in venue_segments]
    if walls:
        pts = np.concatenate([w.reshape(-1, 3) for w in walls])[:, :2]
        x1, y0, y1 = float(pts[:, 0].max()) - WALL_INSET_M, float(pts[:, 1].min()) + WALL_INSET_M, \
            float(pts[:, 1].max()) - WALL_INSET_M
        front = float(pts[:, 0].min()) + WALL_INSET_M
    else:
        pts = [(i.x, i.y) for i in scene.items if i.kind in ("table_round", "table_rect", "dance_floor")]
        for i in scene.by_kind("dance_floor"):
            pts += [tuple(c) for c in _floor_polygon(i)]
        if not pts:
            return None
        arr = np.asarray(pts, dtype=float)
        x1, y0, y1 = float(arr[:, 0].max()) + 1.5, float(arr[:, 1].min()) - 1.5, float(arr[:, 1].max()) + 1.5
        front = float(arr[:, 0].min()) - 1.5
    x0 = AUDIENCE_START_M if _from_stage(scene) else front
    if x1 - x0 < 0.5 or y1 - y0 < 0.5:
        return None
    return x0, y0, x1, y1


def _floor_polygon(item) -> list[tuple[float, float]]:
    length, width = float(item.params["length"]), float(item.params["width"])
    m = item_matrix(item.x, item.y, 0.0, item.rz)
    local = [(0, -width / 2), (length, -width / 2), (length, width / 2), (0, width / 2)]
    return [tuple((m @ np.array([x, y, 0.0, 1.0]))[:2]) for x, y in local]


def _is_convex(poly) -> bool:
    n = len(poly)
    for i in range(n):
        a, b, c = np.asarray(poly[i]), np.asarray(poly[(i + 1) % n]), np.asarray(poly[(i + 2) % n])
        if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-9:
            return False
    return True


def _turn(a, b, c) -> float:
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])


def _simplify(poly, tol: float = 1e-6) -> list[tuple[float, float]]:
    """Bez punktów na prostej między sąsiadami (łuki i boki z rzutu mają ich wiele)."""
    pts = list(poly)
    changed = True
    while changed and len(pts) > 3:
        changed = False
        for i in range(len(pts)):
            a, b, c = pts[i - 1], pts[i], pts[(i + 1) % len(pts)]
            ab = math.hypot(b[0] - a[0], b[1] - a[1])
            bc = math.hypot(c[0] - b[0], c[1] - b[1])
            if ab < tol or abs(_turn(a, b, c)) <= tol * max(ab, bc, 1e-9):
                del pts[i]
                changed = True
                break
    return pts


AUDIENCE_SIMPLIFY_M = 0.1   # u456: obrys niewypukłej strefy uproszczony do 10 cm (łuki z rzutu — mniej kawałków w MAPP 3D)


def _douglas(points, tol: float) -> list:
    """Łamana uproszczona metodą Douglasa–Peuckera (końce zostają)."""
    if len(points) < 3:
        return list(points)
    a, b = points[0], points[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    best, far = -1.0, 0
    for i in range(1, len(points) - 1):
        p = points[i]
        d = abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / length if length > 1e-12 else math.hypot(p[0] - a[0], p[1] - a[1])
        if d > best:
            best, far = d, i
    if best <= tol:
        return [a, b]
    return _douglas(points[:far + 1], tol)[:-1] + _douglas(points[far:], tol)


def _simplify_ring(poly, tol: float) -> list:
    """Obrys zamknięty uproszczony do `tol` (podział w wierzchołku najdalszym od pierwszego)."""
    if len(poly) < 4:
        return list(poly)
    far = max(range(len(poly)), key=lambda i: math.hypot(poly[i][0] - poly[0][0], poly[i][1] - poly[0][1]))
    first = _douglas(poly[:far + 1], tol)
    second = _douglas(poly[far:] + [poly[0]], tol)
    return first[:-1] + second[:-1]


def _in_triangle(p, a, b, c) -> bool:
    """Punkt w trójkącie przeciwnie do ruchu wskazówek zegara albo na jego brzegu."""
    eps = -1e-12
    return _turn(a, b, p) >= eps and _turn(b, c, p) >= eps and _turn(c, a, p) >= eps


def _convex_turns(pts) -> bool:
    n = len(pts)
    return all(_turn(pts[i - 1], pts[i], pts[(i + 1) % n]) >= -1e-9 for i in range(n))


def _convex_parts(poly) -> list[list[tuple[float, float]]]:
    """Wielokąt prosty (przeciwnie do ruchu wskazówek zegara) → wypukłe części (u456): podział na trójkąty metodą uszu, potem
    usuwanie przekątnych, gdy obie sąsiednie części po połączeniu zostają wypukłe (Hertel–Mehlhorn — najwyżej 4 × więcej części
    niż najmniej możliwych). Łuki z rzutu najpierw uproszczone do `AUDIENCE_SIMPLIFY_M` (mniej kawałków); gdy uproszczony obrys
    się nie dzieli — pełny. Wielokąt samoprzecinający się — pusta lista."""
    if not _convex_turns(_simplify(poly)):
        rough = _clean(_simplify_ring(list(poly), AUDIENCE_SIMPLIFY_M))
        if len(rough) >= 3 and _area(rough) > 0:
            parts = _convex_split(rough)
            if parts:
                return parts
    return _convex_split(poly)


def _self_intersects(pts) -> bool:
    """Czy boki wielokąta (niesąsiednie) przecinają się — obrys z rzutu narysowany „ósemką”."""
    n = len(pts)

    def cross(o, a, b) -> float:
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c, d = pts[j], pts[(j + 1) % n]
            d1, d2 = cross(c, d, a), cross(c, d, b)
            d3, d4 = cross(a, b, c), cross(a, b, d)
            if ((d1 > 1e-12 and d2 < -1e-12) or (d1 < -1e-12 and d2 > 1e-12)) and \
               ((d3 > 1e-12 and d4 < -1e-12) or (d3 < -1e-12 and d4 > 1e-12)):
                return True
    return False


def _convex_split(poly) -> list[list[tuple[float, float]]]:
    pts = _simplify(poly)
    n = len(pts)
    if n < 3 or _self_intersects(pts):
        return []
    if _convex_turns(pts):
        return [pts]
    idx = list(range(n))
    tris: list[list[int]] = []
    while len(idx) > 3:
        m = len(idx)
        # W uchu może leżeć tylko wierzchołek wklęsły.
        reflex = [idx[k] for k in range(m) if _turn(pts[idx[k - 1]], pts[idx[k]], pts[idx[(k + 1) % m]]) <= 1e-12]
        for k in range(m):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % m]
            a, b, c = pts[i0], pts[i1], pts[i2]
            if _turn(a, b, c) <= 1e-12:
                continue
            if any(_in_triangle(pts[j], a, b, c) for j in reflex if j not in (i0, i1, i2)):
                continue
            tris.append([i0, i1, i2])
            del idx[k]
            break
        else:
            return []
    tris.append(list(idx))
    parts: dict[int, list[int]] = dict(enumerate(tris))
    owner: dict[tuple[int, int], int] = {}
    for pi, part in parts.items():
        for k in range(3):
            owner[(part[k], part[(k + 1) % 3])] = pi
    diagonals = [(u, v) for (u, v) in owner if u < v and (v, u) in owner]
    fresh = len(parts)
    for u, v in diagonals:
        pa, pb = owner[(u, v)], owner[(v, u)]
        if pa == pb:
            continue
        a, b = parts[pa], parts[pb]
        ia, ib = a.index(v), b.index(u)
        joined = (a[ia:] + a[:ia]) + (b[ib:] + b[:ib])[1:-1]  # v … u, potem u … v bez końców
        if not _convex_turns([pts[j] for j in joined]):
            continue
        del parts[pa], parts[pb]
        owner.pop((u, v), None)
        owner.pop((v, u), None)
        parts[fresh] = joined
        for k in range(len(joined)):
            owner[(joined[k], joined[(k + 1) % len(joined)])] = fresh
        fresh += 1
    return [_clean([pts[j] for j in part]) for part in parts.values()]


def _inside(poly, point) -> bool:
    """Punkt w wielokącie wypukłym (przeciwnie do ruchu wskazówek zegara)."""
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        if (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) < -1e-9:
            return False
    return True


def _explicit_areas(scene: Scene) -> list[list[tuple[float, float]]] | None:
    """Strefy widowni podane w scenie (`venue.audience_areas`, układ sceny) — np. taras albo sala
    o nieregularnym kształcie (niewypukła — w wypukłych kawałkach); przycięta do AUDIENCE_START_M od sceny."""
    labelled = _explicit_labelled(scene)
    return None if labelled is None else [poly for _, poly in labelled]


def _explicit_labelled(scene: Scene) -> list[tuple[str | None, list[tuple[float, float]]]] | None:
    """Jak `_explicit_areas`, z nazwą strefy (`venue.audience_names`, np. części sal łączonych)."""
    zones = _explicit_zones(scene)
    return None if zones is None else [(name, poly) for name, poly, _ in zones]


AUDIENCE_KINDS = ("seated", "standing")


def _explicit_zones(scene: Scene) -> list[tuple[str | None, list[tuple[float, float]], str]] | None:
    """Strefy widowni ze sceny z nazwą i rodzajem (`venue.audience_kinds`: `seated` — uszy 1,2 m, `standing` — 1,7 m;
    bez listy — wszystkie siedzące). Niewypukłe dzielone na wypukłe kawałki (u456); części sal z rzutu przycięte do
    AUDIENCE_START_M od sceny, gdy w scenie jest scena (u463)."""
    areas = (scene.venue or {}).get("audience_areas")
    if not areas:
        return None
    names = list((scene.venue or {}).get("audience_names") or [])
    if names and len(names) != len(areas):
        raise ValueError("venue.audience_names: podaj nazwę dla każdej strefy widowni.")
    kinds = list((scene.venue or {}).get("audience_kinds") or [])
    if kinds and len(kinds) != len(areas):
        raise ValueError("venue.audience_kinds: podaj rodzaj dla każdej strefy widowni.")
    out = []
    start = [(AUDIENCE_START_M, -1e6), (1e6, -1e6), (1e6, 1e6), (AUDIENCE_START_M, 1e6)]
    # Części sal z rzutu — od AUDIENCE_START_M przed sceną, gdy scena jest (u463); strefy z edytora („Strefa widowni”) — tak,
    # jak je narysowano (jak warstwa „Predykcja” w edytorze).
    clip = _from_stage(scene) and (scene.venue or {}).get("audience_source") != "editor"
    for k, area in enumerate(areas, 1):
        kind = str(kinds[k - 1]) if kinds else "seated"
        if kind not in AUDIENCE_KINDS:
            raise ValueError(f"Strefa widowni {k}: nieznany rodzaj {kind!r} (seated albo standing).")
        poly = _clean([(float(p[0]), float(p[1])) for p in area])
        if len(poly) < 3 or _area(poly) <= 0:
            raise ValueError(f"Strefa widowni {k}: za mało punktów albo zerowe pole.")
        # Niewypukła (u456: np. część sali z wcięciem albo łukiem) — wypukłe kawałki z tą samą nazwą (MAPP 3D liczy je osobno).
        pieces = [poly] if _is_convex(poly) else _convex_parts(poly)
        if not pieces:
            label = names[k - 1] if names else k
            raise ValueError(f"Strefa widowni {label}: obrys przecina sam siebie — popraw go na rzucie.")
        for piece in pieces:
            clipped = _clean(_intersect_convex(piece, start) if clip else piece)
            if len(clipped) >= 3 and _area(clipped) > 0.25:
                out.append((str(names[k - 1]) if names else None, clipped, kind))
    return out


def audience_zones(scene: Scene, venue_segments=None, wall_layers=None) -> list[dict]:
    """Powierzchnie do predykcji: parkiet (widownia stojąca, 1,7 m) i reszta (siedząca, 1,2 m).

    Strefy widowni: podane w scenie (`venue.audience_areas`), a bez nich sala od AUDIENCE_START_M
    przed sceną do tylnej ściany, między ścianami bocznymi (bez stref za sceną). Bez rzutu sali —
    prostokąt wokół stołów i parkietu z marginesem 1,5 m. Bez sceny w scenie (u463) — bez przycinania przed sceną. Strefy
    z edytora wizualizacji (`venue.audience_source = "editor"`) mają nazwy jak w edytorze, a stojące (`audience_kinds`) — uszy
    1,7 m; nie są przycinane.
    """
    explicit = _explicit_zones(scene)
    editor = (scene.venue or {}).get("audience_source") == "editor"
    fixed_standing: list = []
    if explicit is None:
        rect = _room_rect(scene, venue_segments, wall_layers)
        if rect is None:
            return []
        x0, y0, x1, y1 = rect
        labelled = [(None, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)])]
    else:
        labelled = [(name, poly) for name, poly, kind in explicit if kind == "seated"]
        fixed_standing = [(name, poly) for name, poly, kind in explicit if kind == "standing"]
    areas = [poly for _, poly in labelled]
    seated = list(labelled)
    standing = []
    for floor in scene.by_kind("dance_floor"):
        hole = _clean(_floor_polygon(floor))
        for area in areas:
            part = _clean(_intersect_convex(hole, area))
            if len(part) >= 3 and _area(part) > 0.25:
                standing.append((floor.name, part))
        seated = [(label, p) for label, piece in seated for p in _subtract_convex(piece, hole)]
    zones = []
    seated = [(label, _clean(p)) for label, p in seated]
    seated = [(label, p) for label, p in seated if len(p) >= 3 and _area(p) > 0.25]
    per_label: dict = {}
    for label, _ in seated:
        per_label[label] = per_label.get(label, 0) + 1
    seen: dict = {}
    for k, (label, poly) in enumerate(seated, 1):
        if label is None:
            name = f"Widownia siedząca {k}" if len(seated) > 1 else "Widownia siedząca"
        else:  # nazwa części sali (z edytora — strefy), a gdy parkiet ją dzieli — z numerem kawałka
            seen[label] = seen.get(label, 0) + 1
            name = ("" if editor else "Widownia ") + label + (f" {seen[label]}" if per_label[label] > 1 else "")
        zone = {"nazwa": name, "punkty": poly, "wysokosc_uszu": SEATED_EAR_M}
        if label is not None:
            zone["czesc"] = label
        zones.append(zone)
    for k, (name, poly) in enumerate(standing, 1):
        zones.append({"nazwa": f"Parkiet {k}" if len(standing) > 1 else "Parkiet", "punkty": poly,
                      "wysokosc_uszu": STANDING_EAR_M, "element": name})
    names = [z["nazwa"] for z in zones]
    for k, (label, poly) in enumerate(fixed_standing, 1):
        name = label or (f"Widownia stojąca {k}" if len(fixed_standing) > 1 else "Widownia stojąca")
        while name in names:
            name = f"{name} {k}"
        names.append(name)
        zones.append({"nazwa": name, "punkty": poly, "wysokosc_uszu": STANDING_EAR_M})
    return zones


def microphones(zones: list[dict]) -> list[dict]:
    """Wirtualne mikrofony: środek i tył widowni siedzącej, środek każdej części sal łączonych, środek każdego parkietu."""
    mics = []
    seated = [z for z in zones if z["wysokosc_uszu"] == SEATED_EAR_M]
    if seated:
        pts = np.asarray([p for z in seated for p in z["punkty"]])
        x0, x1 = float(pts[:, 0].min()), float(pts[:, 0].max())
        y0, y1 = float(pts[:, 1].min()), float(pts[:, 1].max())
        yc = (y0 + y1) / 2

        def on_audience(point) -> bool:
            return any(_inside(z["punkty"], point) for z in seated)

        # Środek i tył zakresu widowni; gdy wypada poza strefami (np. wygięty taras) — punkt w strefie.
        middle = ((x0 + x1) / 2, yc)
        if not on_audience(middle):
            ordered = sorted(seated, key=lambda z: np.mean([p[0] for p in z["punkty"]]))
            areas = np.cumsum([_area(z["punkty"]) for z in ordered])
            zone = ordered[int(np.searchsorted(areas, areas[-1] / 2))]
            middle = tuple(np.mean(zone["punkty"], axis=0))
        back = (x1 - 1.0, yc)
        if not on_audience(back):
            zone = max(seated, key=lambda z: max(p[0] for p in z["punkty"]))
            centre = np.mean(zone["punkty"], axis=0)
            far = max(zone["punkty"], key=lambda p: p[0])
            back = tuple((centre + np.asarray(far)) / 2)
        mics.append({"nazwa": "Sala — środek", "x": float(middle[0]), "y": float(middle[1]), "z": SEATED_EAR_M})
        mics.append({"nazwa": "Sala — tył", "x": float(back[0]), "y": float(back[1]), "z": SEATED_EAR_M})
        # Sale łączone: dodatkowo mikrofon w środku każdej części (największy kawałek, gdy parkiet ją dzieli).
        parts = list(dict.fromkeys(z["czesc"] for z in seated if z.get("czesc")))
        if len(parts) > 1:
            for label in parts:
                zone = max((z for z in seated if z.get("czesc") == label), key=lambda z: _area(z["punkty"]))
                centre = tuple(np.mean(zone["punkty"], axis=0))
                if _inside(zone["punkty"], centre):
                    mics.append({"nazwa": f"{label} — środek", "x": float(centre[0]), "y": float(centre[1]),
                                 "z": SEATED_EAR_M})
    for z in zones:
        if z["wysokosc_uszu"] == STANDING_EAR_M:
            pts = np.asarray(z["punkty"])
            mics.append({"nazwa": z["nazwa"], "x": float(pts[:, 0].mean()), "y": float(pts[:, 1].mean()),
                         "z": STANDING_EAR_M})
    return [{**m, "x": round(m["x"], 3), "y": round(m["y"], 3)} for m in mics]


# --- wyjścia procesora --------------------------------------------------------------------------

def assign_outputs(rows: list[dict]) -> tuple[dict[str, int], list[str]]:
    """Każdy zestaw (pozycja sceny) dostaje własne wyjście GALAXY 816; nad 16 — wspólne wyjście 16."""
    order: list[str] = []
    for r in rows:
        if r["zestaw"] not in order:
            order.append(r["zestaw"])
    notes = []
    outputs = {}
    for k, name in enumerate(order):
        outputs[name] = min(k + 1, PROCESSOR_OUTPUTS)
    if len(order) > PROCESSOR_OUTPUTS:
        notes.append(f"Zestawów jest {len(order)}, a GALAXY 816 ma {PROCESSOR_OUTPUTS} wyjść — "
                     f"zestawy od 16. dzielą wyjście 16.")
    return outputs, notes


def _processing_text(p: dict) -> str:
    parts = []
    if p["polaryzacja"] == "−":
        parts.append("polaryzacja odwrócona (−)")
    if p["opoznienie_ms"]:
        parts.append(f"opóźnienie {p['opoznienie_ms']:g} ms".replace(".", ","))
    return ", ".join(parts)


def output_processing(rows: list[dict], outputs: dict[str, int], labels: dict[int, str], notes: list[str]) -> list[dict]:
    """Opóźnienie i polaryzacja wyjść procesora ze skrzyń w stosie (u437): wyjścia z ustawieniami innymi niż 0 ms i +; wyjście
    wspólne dla skrzyń o różnych ustawieniach — uwaga zamiast ustawień."""
    found: dict[int, set] = {}
    for r in rows:
        key = (round(float(r.get("opoznienie_ms") or 0.0), 2), r.get("polaryzacja") == "−")
        found.setdefault(outputs[r["zestaw"]], set()).add(key)
    out = []
    for n in sorted(found):
        keys = found[n]
        if keys == {(0.0, False)}:
            continue
        if len(keys) > 1:
            notes.append(f"Wyjście {n} „{labels[n]}” jest wspólne dla skrzyń z różnym opóźnieniem albo polaryzacją — "
                         "rozdziel je w MAPP 3D.")
            continue
        delay, invert = next(iter(keys))
        out.append({"wyjscie": n, "etykieta": labels[n], "opoznienie_ms": delay, "polaryzacja": "−" if invert else "+"})
    return out


def output_labels(outputs: dict[str, int]) -> dict[int, str]:
    labels: dict[int, str] = {}
    for name, n in outputs.items():
        if n in labels:
            labels[n] = "Wspólne"
            continue
        label = name[:OUTPUT_LABEL_MAX].strip() or f"Output Channel {n}"
        if label in labels.values():
            label = f"{label[:OUTPUT_LABEL_MAX - 3]} {n}"
        labels[n] = label
    return labels


# --- części projektu ----------------------------------------------------------------------------

def _current(names: list[str]) -> tuple[tuple[float, float, float], list[str]]:
    total = [0.0, 0.0, 0.0]
    unknown = []
    for name in names:
        values = MAPP_CURRENT_A.get(name)
        if values is None:
            unknown.append(name)
            continue
        total = [t + v for t, v in zip(total, values)]
    return (round(total[0], 3), round(total[1], 3), round(total[2], 3)), unknown


def loudspeaker_xml(rows: list[dict], labels_by_row: list[str], key: str) -> tuple[bytes, float, list[str]]:
    root = ET.Element("Loudspeakers")
    total_230 = 0.0
    unknown: list[str] = []
    for r, label in zip(rows, labels_by_row):
        group = r["typ_mapp"] == "Groundstacked Loudspeaker System"
        flown = r["typ_mapp"] == "Flown Loudspeaker System"
        if group:
            names = [r["model_mapp"]] + [r["element_nad_podstawa"]] * (r["liczba"] - 1)
        else:
            names = [r["model_mapp"]] * (r["liczba"] if flown else 1)
        (c100, c115, c230), missing = _current(names)
        unknown += missing
        total_230 += c230
        notes = r["sprzet"] + (f"; {r['elementy']}" if r["elementy"] else "") + \
            (f"; {r['zastepstwo']}" if r["zastepstwo"] else "")
        if group:
            ls = ET.SubElement(root, "GroundStackedLSArray")
            _sub(ls, "Name", r["nazwa"])
            _sub(ls, "TopBoxAngle", "0")
            _sub(ls, "ReferencePoint", "Front")
        elif flown:
            # Kolejność pól jak w projekcie zapisanym przez MAPP 3D 1.26.1 (grono LINA z ramą MG-MINA forward).
            ls = ET.SubElement(root, "FlownLSArray")
            _sub(ls, "Name", r["nazwa"])
            _sub(ls, "BottomBoxAngle", _num(r["pochylenie"] + sum(r["katy"])))
            _sub(ls, "ReferencePoint", "Front")
        else:
            ls = ET.SubElement(root, "IndividualLS")
            _sub(ls, "Name", r["nazwa"])
        _sub(ls, "X", _num(r["x"]))
        _sub(ls, "Y", _num(r["y"]))
        _sub(ls, "Z", _num(r["z"]))
        _sub(ls, "RollAngle", "0")
        _sub(ls, "TiltAngle", _num(r["pochylenie"]))
        _sub(ls, "ToeAngle", _num(r["obrot_z"]))
        _sub(ls, "LayerName", LAYER0)
        _sub(ls, "isGrouped", "false")
        _sub(ls, "gUID", _guid(f"{key}/ls/{r['nazwa']}"))
        _sub(ls, "ecTotal_100", _num(c100))
        _sub(ls, "ecTotal_115", _num(c115))
        _sub(ls, "ecTotal_230", _num(c230))
        if flown:
            _sub(ls, "Factor_Of_Safety", "1")
            _sub(ls, "Pick_Up_Point", "3")
        _sub(ls, "CenterLine", "On")
        _sub(ls, "Solo", "On")
        if group or flown:
            _sub(ls, "isVisible", "1")
            _sub(ls, "SectionPlane", "")
            _sub(ls, "Notes", notes)
            _sub(ls, "AnchorPoint", "0" if flown else "5")
        else:
            _sub(ls, "Inverted", "true")
            _sub(ls, "isVisible", "1")
            _sub(ls, "Notes", notes)
            _sub(ls, "AnchorPoint", "0")
        tag = "GroundStackedLSElement" if group else "FlownLSElement" if flown else "IndividualLSElement"
        if flown:
            frame = ET.SubElement(ls, tag)
            _sub(frame, "Name", r["rama"])
            _sub(frame, "ProcessorName", "")
            _sub(frame, "CenterLine", "Off")
            _sub(frame, "SplayAngle", "0")
            _sub(frame, "OutputChannelName", "")
        for k, name in enumerate(names):
            el = ET.SubElement(ls, tag)
            _sub(el, "Name", name)
            _sub(el, "ProcessorName", PROCESSOR)
            _sub(el, "CenterLine", "On")
            _sub(el, "SplayAngle", _num(r["katy"][k]) if flown else "0")
            _sub(el, "OutputChannelName", label)
    return _xml(root), total_230, sorted(set(unknown))


def geometry_xml(zones: list[dict], key: str) -> bytes:
    root = ET.Element("Geometries")
    for z in zones:
        pts = z["punkty"]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        g = ET.SubElement(root, "Geometry")
        _sub(g, "gUID", _guid(f"{key}/geo/{z['nazwa']}"))
        _sub(g, "objectName", z["nazwa"])
        _sub(g, "layerName", LAYER0)
        for tag, val in (("isOffset", "false"), ("isGrouped", "false"), ("isMultiLevelVA", "false"),
                         ("objectType", "23"), ("colorIndex", "256"), ("primitiveType", "freeDrawObject"),
                         ("dimension", "2D")):
            _sub(g, tag, val)
        _sub(g, "x", _num(cx))
        _sub(g, "y", _num(cy))
        _sub(g, "z", "0")
        for tag in ("rotX", "rotY", "rotZ"):
            _sub(g, tag, "0")
        for tag in ("length", "width", "height", "depth", "radius", "rearWidth"):
            _sub(g, tag, "1")
        _sub(g, "totalAngle", "0")
        _sub(g, "px", _num(cx))
        _sub(g, "py", _num(cy))
        _sub(g, "pz", "0")
        _sub(g, "refPointId", "-1")
        fd = _sub(g, "FreeDrawPoints", IsClosed="true", PointsCount=len(pts))
        for x, y in pts:
            _sub(fd, "Point", X=_num(x), Y=_num(y), Z="0")
        for tag, val in (("numberoftriangles", "0"), ("numberoffaces", "1"), ("isMeshed", "0"),
                         ("FacePredictionOffset0", _num(z["wysokosc_uszu"])), ("FacePredictionState0", "1"),
                         ("FaceThroughState0", "1"), ("FaceReflectiveState0", "0"),
                         ("PartialPredictionState0", "0"), ("PartialThroughState0", "1"),
                         ("PartialReflectiveState0", "0"), ("FaceName0", "Face 1")):
            _sub(g, tag, val)
    return _xml(root)


def microphone_xml(mics: list[dict], key: str) -> bytes:
    root = ET.Element("Microphones")
    for m in mics:
        el = ET.SubElement(root, "Mic")
        _sub(el, "Name", m["nazwa"])
        _sub(el, "LayerName", LAYER0)
        _sub(el, "isGrouped", "false")
        _sub(el, "X", _num(m["x"]))
        _sub(el, "Y", _num(m["y"]))
        _sub(el, "Z", _num(m["z"]))
        _sub(el, "gUID", _guid(f"{key}/mic/{m['nazwa']}"))
        _sub(el, "CurrentLayerIndex", "0")
        _sub(el, "isVisible", "1")
    return _xml(root)


def _dxf_info(dxf_path: Path) -> tuple[list[str], tuple[float, float, float, float] | None]:
    """Warstwy rysunku (kolejność jak w MAPP 3D) i zakres XY rysunku."""
    doc = ezdxf.readfile(str(dxf_path))
    layers = sorted(layer.dxf.name for layer in doc.layers)
    box = dxf_bbox.extents(doc.modelspace())
    extent = None
    if box.has_data and box.size.x > 0 and box.size.y > 0:
        extent = (float(box.extmin.x), float(box.extmin.y), float(box.extmax.x), float(box.extmax.y))
    return layers, extent


def project_xml(template: bytes, scene: Scene, *, key: str, dxf_name: str, sublayers: list[str],
                mics: list[dict], current_230: float, extent: tuple[float, float, float, float] | None,
                when: datetime) -> bytes:
    root = ET.fromstring(template)
    props = root.find("projectProperties")
    if props is None:
        raise ValueError("Szablon MAPP 3D: brak projectProperties")
    venue = (scene.venue or {}).get("file") or ""
    _text(props, "projectTitle", scene.name)
    _text(props, "venue", venue)
    _text(props, "date", f"{when:%Y/%m/%d}")
    _text(props, "notes", "Wygenerowano w wizualizatorze Mavinci (cad-service). Głośniki, powierzchnie do "
                          "predykcji i mikrofony z eksportu; ustawienia sprawdź przed pracą.")
    _text(props, "creationTime", _qt_time(when))
    _text(props, "lastSaveTime", _qt_time(when))
    total = round(current_230 + PROCESSOR_CURRENT_230, 2)
    _text(root, "predictionToolBar/electricalConsumption/maxContinuous", _num(total))
    _text(root, "predictionToolBar/electricalConsumption/maxContinuousPlus30Percent", _num(round(total * 1.3, 3)))

    layers = root.find("layers")
    base = layers.find("layer") if layers is not None else None
    if base is None:
        raise ValueError("Szablon MAPP 3D: brak warstwy Layer 0")
    layer0 = _guid(f"{key}/layer/0")
    _text(base, "layerGUID", layer0)
    dxf_layer = ET.fromstring(ET.tostring(base))
    _text(dxf_layer, "layerGUID", _guid(f"{key}/layer/dxf"))
    _text(dxf_layer, "layerName", DXF_LAYER)
    _sub(dxf_layer, "dxfFileName", dxf_name)
    _sub(dxf_layer, "dxfUnits", "Meters")
    _sub(dxf_layer, "dxfExtentFlag", "false")
    subs = _sub(dxf_layer, "DXFSubLayers")
    _sub(subs, "NumberOfSublayers", str(len(sublayers)))
    for name in sublayers:
        s = _sub(subs, "DXFSubLayer")
        _sub(s, "dxfSublayerName", name)
        _sub(s, "dxfSublayerVisibility", "true")
        _sub(s, "dxfSublayerLock", "false")
        _sub(s, "dxfColorCode", "0")
    layers.append(dxf_layer)

    for tag in ("microphone", "microphones"):
        old = root.find(tag)
        if old is None:
            raise ValueError(f"Szablon MAPP 3D: brak {tag}")
        for child in list(old):
            old.remove(child)
    legacy, listed = root.find("microphone"), root.find("microphones")
    for k, m in enumerate(mics, 1):
        el = _sub(legacy, f"microphone{k}")
        _sub(el, "microphoneLabel", m["nazwa"])
        _sub(el, "layer", "0")
        _sub(el, "x", _num(m["x"]))
        _sub(el, "y", _num(m["y"]))
        el = _sub(listed, "microphone")
        _sub(el, "x", _num(m["x"]))
        _sub(el, "y", _num(m["y"]))
        _sub(el, "z", _num(m["z"]))
        _sub(el, "microphoneName", m["nazwa"])
        _sub(el, "microphoneLayersIndex", "0")
        _sub(el, "microphoneLayer", layer0)

    # Siatka i widok startowy dopasowane do rysunku (domyślna siatka MAPP 3D ma ±300 m).
    # Kamera: kierunek z szablonu (widok izometryczny), środek w środku rysunku.
    view = root.find("viewPoints/viewPoint")
    if extent is not None:
        x0, y0, x1, y1 = extent
        height = float((scene.venue or {}).get("height") or 5.0)
        grid = {"xMin": math.floor((x0 - GRID_MARGIN_M) / 5) * 5, "xMax": math.ceil((x1 + GRID_MARGIN_M) / 5) * 5,
                "yMin": math.floor((y0 - GRID_MARGIN_M) / 5) * 5, "yMax": math.ceil((y1 + GRID_MARGIN_M) / 5) * 5,
                "zMin": -5, "zMax": math.ceil((height + GRID_MARGIN_M) / 5) * 5}
        for tag, val in grid.items():
            _text(root, f"gridLimits/{tag}", str(val))
        if view is not None:
            for tag, val in (("defaultPerspectiveGridXPos", grid["xMin"]), ("defaultPerspectiveGridYPos", grid["yMin"]),
                             ("defaultPerspectiveGridZPos", grid["zMin"]),
                             ("defaultPerspectiveGridWidth", grid["xMax"] - grid["xMin"]),
                             ("defaultPerspectiveGridHeight", grid["yMax"] - grid["yMin"]),
                             ("zAxisHieght", grid["zMax"] - grid["zMin"]), ("zAxisStartZ", grid["zMin"])):
                _text(view, tag, str(val))
    if view is not None and extent is not None:
        cam = np.array([float(view.findtext(t)) for t in ("cameraX", "cameraY", "cameraZ")])
        foc = np.array([float(view.findtext(t)) for t in ("cameraFocalPointX", "cameraFocalPointY",
                                                          "cameraFocalPointZ")])
        new_foc = np.array([(x0 + x1) / 2, (y0 + y1) / 2, 0.0])
        for tag, val in zip(("cameraX", "cameraY", "cameraZ"), cam - foc + new_foc):
            _text(view, tag, _num(val))
        for tag, val in zip(("cameraFocalPointX", "cameraFocalPointY", "cameraFocalPointZ"), new_foc):
            _text(view, tag, _num(val))
        _text(view, "cameraParallelScale", _num(round(0.55 * max(x1 - x0, y1 - y0), 2)))
    return _xml(root)


def _rename_outputs(device: bytes, compass: bytes, labels: dict[int, str]) -> tuple[bytes, bytes]:
    dev = device.decode("utf-8")
    com = compass.decode("utf-8")
    proc_end = dev.index("</SignalProcessor>")
    head, tail = dev[:proc_end], dev[proc_end:]
    for n, label in labels.items():
        default = f"Output Channel {n}"
        if label == default:
            continue
        esc = label.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        old = f"<Output{n}_Label>{default}</Output{n}_Label>"
        if head.count(old) != 1:
            raise ValueError(f"Szablon MAPP 3D: nazwa wyjścia {n} w deviceconfiguration.xml")
        head = head.replace(old, f"<Output{n}_Label>{esc}</Output{n}_Label>")
        old = f"<Address>/device/output/{n}/name</Address>\n                <Value>{default}</Value>"
        if com.count(old) != 1:
            raise ValueError(f"Szablon MAPP 3D: nazwa wyjścia {n} w compassimport.xml")
        com = com.replace(old, f"<Address>/device/output/{n}/name</Address>\n                <Value>{esc}</Value>")
    return (head + tail).encode("utf-8"), com.encode("utf-8")


def _measurement_viewer(template: bytes, mic: str, channel: str) -> bytes:
    root = ET.fromstring(template)
    _text(root, "Ifft/SelectedProcessor", PROCESSOR)
    _text(root, "Ifft/SelectedChannel", channel)
    first = root.find("ConfiguredTraces/ConfiguredTrace")
    if first is None or first.find("micName") is None:
        raise ValueError("Szablon MAPP 3D: brak ConfiguredTrace/micName")
    first.find("micName").text = mic
    return _xml(root)


def export_mapp_project(scene: Scene, rows: list[dict], dxf_path: str | Path, mapp_path: str | Path, *,
                        zones: list[dict], mics: list[dict], when: datetime | None = None) -> dict:
    when = (when or datetime.now()).replace(microsecond=0)
    dxf_path = Path(dxf_path)
    key = f"{scene.name}"
    outputs, notes = assign_outputs(rows)
    labels = output_labels(outputs)
    row_labels = [labels[outputs[r["zestaw"]]] for r in rows]
    processing = output_processing(rows, outputs, labels, notes)
    if processing:
        # Ustawienia wyjść z edytora (u437) — do ustawienia w MAPP 3D; uwaga trafia też do ostrzeżeń przeliczenia w CRM.
        text = "; ".join(f"wyjście {p['wyjscie']} „{p['etykieta']}”: {_processing_text(p)}" for p in processing)
        note = (f"MAPP 3D — ustaw na procesorze {PROCESSOR}: {text}. Plik .mapp ma te wyjścia bez opóźnienia i z polaryzacją + "
                "(zapisu tych ustawień w pliku MAPP 3D jeszcze nie sprawdzono).")
        notes.append(note)
        if note not in scene.notes:
            scene.notes.append(note)
    with zipfile.ZipFile(TEMPLATE) as z:
        tpl = {n: z.read(n) for n in z.namelist()}
    speakers, current_230, unknown = loudspeaker_xml(rows, row_labels, key)
    if unknown:
        notes.append("Brak poboru prądu w tabeli dla: " + ", ".join(unknown) + " — MAPP 3D pokaże 0 A.")
    sublayers, extent = _dxf_info(dxf_path)
    device, compass = _rename_outputs(tpl["deviceconfiguration.xml"], tpl["compassimport.xml"], labels)
    parts = {
        "compassimport.xml": compass,
        "deviceconfiguration.xml": device,
        "geometry.xml": geometry_xml(zones, key),
        "loudspeaker.xml": speakers,
        "measurementviewer.xml": _measurement_viewer(tpl["measurementviewer.xml"], mics[0]["nazwa"] if mics else "",
                                                     row_labels[0] if row_labels else "Output Channel 1"),
        "microphone.xml": microphone_xml(mics, key),
        "project.xml": project_xml(tpl["project.xml"], scene, key=key, dxf_name=dxf_path.name,
                                   sublayers=sublayers, mics=mics, current_230=current_230, extent=extent,
                                   when=when),
        dxf_path.name: dxf_path.read_bytes(),
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            info = zipfile.ZipInfo(name, date_time=(when.year, when.month, when.day, when.hour, when.minute,
                                                    when.second))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, data)
    Path(mapp_path).write_bytes(buf.getvalue())
    return {
        "plik_mapp": Path(mapp_path).name,
        "glosniki": len(rows),
        "skrzynie": sum(r["liczba"] for r in rows),
        "wyjscia": {labels[n]: n for n in sorted(labels)},
        "powierzchnie": [{"nazwa": zn["nazwa"], "wysokosc_uszu_m": zn["wysokosc_uszu"],
                          "pole_m2": round(_area(zn["punkty"]), 2)} for zn in zones],
        "mikrofony": [m["nazwa"] for m in mics],
        "pobor_pradu_230V_A": round(current_230 + PROCESSOR_CURRENT_230, 2),
        "ustawienia_wyjsc": processing,
        "uwagi": notes,
    }


def validate_mapp_project(path: str | Path) -> dict:
    """Kontrola pliku .mapp: części XML, warstwa DXF, wyjścia procesora, unikalne GUID."""
    problems: list[str] = []
    required = ("project.xml", "loudspeaker.xml", "geometry.xml", "microphone.xml", "measurementviewer.xml",
                "deviceconfiguration.xml", "compassimport.xml")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        for n in required:
            if n not in names:
                problems.append(f"Brak {n}")
        if problems:
            return {"poprawny": False, "problemy": problems}
        roots = {n: ET.fromstring(z.read(n)) for n in required}
        project = roots["project.xml"]
        dxf_files = [el.text for el in project.iter("dxfFileName")]
        for f in dxf_files:
            if f not in names:
                problems.append(f"Brak pliku rysunku {f}")
        proc = roots["deviceconfiguration.xml"].find("SignalProcessor")
        labels = {el.text for el in proc if el.tag.endswith("_Label")} if proc is not None else set()
        speakers = roots["loudspeaker.xml"]
        used = {el.text for el in speakers.iter("OutputChannelName") if el.text}
        missing = sorted(used - labels)
        if missing:
            problems.append(f"Wyjścia spoza procesora: {missing}")
        guids = [el.text for r in roots.values() for el in r.iter() if el.tag in ("gUID", "layerGUID")]
        if len(guids) != len(set(guids)):
            problems.append("Powtórzone GUID")
        geos = roots["geometry.xml"].findall("Geometry")
        for g in geos:
            pts = [(float(p.get("X")), float(p.get("Y"))) for p in g.iter("Point")]
            if len(pts) < 3 or _area(pts) <= 0:
                problems.append(f"Powierzchnia {g.findtext('objectName')}: zła orientacja lub za mało punktów")
        mics = roots["microphone.xml"].findall("Mic")
        listed = project.findall("microphones/microphone")
        if len(listed) != len(mics):
            problems.append("Liczba mikrofonów w project.xml i microphone.xml się różni")
    return {
        "glosniki_indywidualne": len(speakers.findall("IndividualLS")),
        "systemy_groundstacked": len(speakers.findall("GroundStackedLSArray")),
        "grona": len(speakers.findall("FlownLSArray")),
        # Skrzynie — bez ram gron (element bez procesora).
        "skrzynie": len(list(speakers.iter("IndividualLSElement"))) + len(list(speakers.iter("GroundStackedLSElement")))
        + sum(1 for el in speakers.iter("FlownLSElement") if el.findtext("ProcessorName")),
        "powierzchnie_predykcji": sum(1 for g in geos if g.findtext("FacePredictionState0") == "1"),
        "mikrofony": len(mics),
        "rysunek": dxf_files,
        "problemy": problems,
        "poprawny": not problems,
    }
