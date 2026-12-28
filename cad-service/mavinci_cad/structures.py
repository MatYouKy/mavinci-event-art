"""Konstrukcje, urządzenia oświetleniowe i gotowe modele głośników (u400, ``docs/wizualizator.md`` → „Kratownice, windy
i oświetlenie”).

Bryły z kart producentów zamiast prostopadłościanów:

- kratownica Alustage System Quadro 290 (bok 290 mm, rury główne 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe SZ02.10
  z gniazdami i sworzniami na końcach, poprzeczki przy końcach, diagonale w zygzak ok. 45°); długość i bok z karty segmentu;
  od u430 także wieża — odcinki pionowo na podstawie Quadro 60 × 60 / 80 × 80 cm, płyta 31 × 31 cm na górze; od u526 narożniki
  Corner Box Stageworx ST34B-Box i L Alustage AL34C21 (``truss_corner_parts``);
- winda Work Pro LW 265 D (5 sekcji stalowych, wysokość 1,8–6,5 m, podpory na 1,8 × 1,8 m ze stopami, korba z bębnem,
  gniazdo 35 mm z widłami na kratownicę);
- urządzenia z wymiarów karty: głowa ruchoma (podstawa z wyświetlaczem, obrotnica, jarzmo, głowica pochylona 45° do przodu —
  z jedną soczewką albo z 7 soczewkami LED, gdy karta to wash / B-EYE) i reflektor PAR płaski (7 diod, pałąk); od u413
  głowica ustawiana pochyleniem i obrotem (``aim``: głowa ruchoma — pochylenie nad poziom w przód i obrót jarzma, PAR —
  pochylenie na pałąku); od u414 lampa retro (np. Portman: okrągłe komórki z odbłyśnikiem i żarówką, w plastrze albo w rzędzie)
  i belka LED (sekcje diod w rzędzie, na nóżkach), liczba komórek / sekcji / diod (także PAR) i układ z karty;
- od u439 lampy Portman P1 EVO i P2 EVO (marka i model z karty) — bryły z rysunków wymiarowych z instrukcji producenta;
- gotowe modele z plików CAD producentów: głośniki (``data/meyer/ULTRA-X40.glb``, ``data/rcf/ART-932-A.glb``, od u417
  ``data/rcf/SUB-8004-AS.glb``) i telewizor Sony FW-85BZ40L jako inny sprzęt (``data/sony/FW-85BZ40L.glb``) — te same pliki
  co ``public/models/`` w CRM i zasoby aplikacji na Maca;
- od u441 głośniki QSC K10.2, K12.2 i subwoofer KS212C — bryły z rysunków wymiarowych z instrukcji QSC (``qsc_parts``),
  w tym samym miejscu co gotowe modele (``LIBRARY``, ``built``), bez pliku.

Te same liczby i reguły co edytor w CRM (``src/lib/CRM/visualizations/visualizationStructures.ts``,
``visualizationLibrary.ts``) i na Macu (``Visualizations/VisualizationStructures.swift``) — zmieniać we wszystkich trzech
miejscach. Układ elementu: X — w przód, Y — w lewo, Z — w górę [m]. Urządzenia w pozycji wiszącej (punkt montażu w (0, 0, 0),
korpus pod nim — jak ``fixture_mesh``); stojące dostają obrót o 180° wokół X w ``geometry.expand_item``.
"""

from __future__ import annotations

import math
import re
from pathlib import Path

import numpy as np
import trimesh

TRUSS = {
    "chord": 0.025,  # rura główna Ø50 × 2 mm
    "brace": 0.01,  # diagonale i poprzeczki Ø20 × 2 mm
    "sleeve": 0.029,  # gniazdo złącza stożkowego
    "sleeve_length": 0.05,
    "pin": 0.005,  # sworzeń Ø10 mm
    "pin_from": 0.025,
    "end_brace": 0.075,  # oś poprzeczki od końca segmentu
    "black": "#1e1f22",
    "silver": "#c4c8cc",
    "steel": "#b8bdc3",
}

LIFT = {
    "foot": 0.9,  # połowa boku podstawy (podpory na 1,8 × 1,8 m)
    "min": 1.8,
    "max": 6.5,
    "sections": (0.16, 0.135, 0.11, 0.085, 0.06),
    "step": 0.04,
    "body": "#26272a",
    "section": "#2f3135",
    "collar": "#3c3f44",
    "steel": "#8d939a",
    "knob": "#1b1c1f",
}

FIXTURE = {
    "body": "#1b1c1f",
    "yoke": "#25262a",
    "bezel": "#0f1012",
    "lens": "#a9c1d9",
    "cells": "#eef3f8",
    "display": "#35506d",
    "steel": "#8d939a",
}

SQRT1_2 = math.sqrt(0.5)


def fixture_look(entry) -> str:
    """Wygląd głowicy z nazwy karty: ``cells`` — 7 soczewek LED (wash, B-EYE / Bee Eye, K10/K15/K20), ``lens`` — jedna soczewka
    (spot, beam, profil)."""
    if entry is None:
        return "lens"
    text = " ".join(str(v) for v in (getattr(entry, "name", None), getattr(entry, "brand", None), getattr(entry, "model", None)) if v)
    return "cells" if re.search(r"b-?eye|bee\s*-?eyes?|wash|\bk\s?(10|15|20)\b", text, re.I) else "lens"


# Najwięcej diod w głowicy wash z nazwy (pełne pierścienie: 1, 7, 19, 37, 61) — jak ``HEAD_LEDS_MAX`` w CRM.
HEAD_LEDS_MAX = 61
_LEDS = re.compile(r"(?:^|[^\d.,])(\d{1,2})\s*[x×]\s*\d{1,3}(?:[.,]\d+)?\s*w?(?![\d.,])", re.I)


def led_count(entry) -> int | None:
    """Liczba diod z nazwy albo modelu karty (jak ``ledCount`` w CRM, u455): „19x15”, „19 x 15W”, „7×40 W” — pierwsza liczba
    (3–61); inne — ``None``."""
    if entry is None:
        return None
    text = " ".join(str(v) for v in (getattr(entry, "name", None), getattr(entry, "model", None)) if v)
    m = _LEDS.search(text)
    n = int(m.group(1)) if m else None
    return n if n is not None and 3 <= n <= HEAD_LEDS_MAX else None


# --- budowa siatek (jak ``Piece`` w CRM) ---------------------------------------------------------------------------------------

def _unit(a):
    n = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
    return (0.0, 0.0, 0.0) if n < 1e-12 else (a[0] / n, a[1] / n, a[2] / n)


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _scale(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _frame(w):
    helper = (0.0, 0.0, 1.0) if abs(w[2]) < 0.9 else (1.0, 0.0, 0.0)
    u = _unit(_cross(w, helper))
    return u, _cross(w, u)


class _Piece:
    def __init__(self) -> None:
        self.pos: list[tuple[float, float, float]] = []
        self.nrm: list[tuple[float, float, float]] = []

    def tri(self, a, b, c, na, nb, nc) -> None:
        self.pos += [a, b, c]
        self.nrm += [na, nb, nc]

    def flat(self, points, n) -> None:
        if len(points) < 3:
            return
        e = _cross(_sub(points[1], points[0]), _sub(points[2], points[0]))
        pts = list(reversed(points)) if _dot(e, n) < 0 else list(points)
        for i in range(1, len(pts) - 1):
            self.tri(pts[0], pts[i], pts[i + 1], n, n, n)

    def frustum(self, p0, p1, r0: float, r1: float, sides: int, caps: bool = True) -> None:
        axis = _sub(p1, p0)
        length = math.sqrt(_dot(axis, axis))
        if length < 1e-9:
            return
        w = _scale(axis, 1 / length)
        u, v = _frame(w)
        slope = (r0 - r1) / length
        ring_a, ring_b, normals = [], [], []
        for k in range(sides):
            t = k / sides * math.pi * 2
            d = _add(_scale(u, math.cos(t)), _scale(v, math.sin(t)))
            ring_a.append(_add(p0, _scale(d, r0)))
            ring_b.append(_add(p1, _scale(d, r1)))
            normals.append(_unit(_add(d, _scale(w, slope))))
        for k in range(sides):
            k1 = (k + 1) % sides
            self.tri(ring_a[k], ring_a[k1], ring_b[k1], normals[k], normals[k1], normals[k1])
            self.tri(ring_a[k], ring_b[k1], ring_b[k], normals[k], normals[k1], normals[k])
        if caps:
            if r0 > 1e-6:
                self.flat(ring_a, _scale(w, -1))
            if r1 > 1e-6:
                self.flat(ring_b, w)

    def rotate_from(self, start: int, pivot, axis, angle: float) -> None:
        """Obrót wierzchołków od indeksu ``start`` wokół osi ``axis`` (jednostkowej) przez ``pivot`` o ``angle`` [rad]."""
        c, s = math.cos(angle), math.sin(angle)

        def turn(v):
            kv = _dot(axis, v)
            kxv = _cross(axis, v)
            return tuple(v[i] * c + kxv[i] * s + axis[i] * kv * (1 - c) for i in range(3))

        for i in range(start, len(self.pos)):
            p = turn(_sub(self.pos[i], pivot))
            self.pos[i] = _add(p, pivot)
            self.nrm[i] = turn(self.nrm[i])

    def disk(self, c, n, r: float, sides: int) -> None:
        """Koło płaskie (środek ``c``, normalna ``n``) — dno odbłyśnika, tył obudowy (u414)."""
        w = _unit(n)
        u, v = _frame(w)
        ring = [_add(c, _add(_scale(u, math.cos(k / sides * math.pi * 2) * r), _scale(v, math.sin(k / sides * math.pi * 2) * r)))
                for k in range(sides)]
        self.flat(ring, w)

    def annulus(self, c, n, r0: float, r1: float, sides: int) -> None:
        """Pierścień płaski od ``r0`` do ``r1`` — front obudowy wokół odbłyśnika (u414)."""
        w = _unit(n)
        u, v = _frame(w)
        for k in range(sides):
            d0 = _add(_scale(u, math.cos(k / sides * math.pi * 2)), _scale(v, math.sin(k / sides * math.pi * 2)))
            d1 = _add(_scale(u, math.cos((k + 1) / sides * math.pi * 2)), _scale(v, math.sin((k + 1) / sides * math.pi * 2)))
            self.flat([_add(c, _scale(d0, r0)), _add(c, _scale(d0, r1)), _add(c, _scale(d1, r1)), _add(c, _scale(d1, r0))], w)

    def sphere(self, c, axis, r: float, rings: int, sides: int) -> None:
        """Kula z pasów (stożki ścięte wzdłuż ``axis``) — żarówka lampy retro (u414)."""
        a = _unit(axis)
        for i in range(rings):
            t0, t1 = math.pi * i / rings, math.pi * (i + 1) / rings
            self.frustum(_add(c, _scale(a, -r * math.cos(t0))), _add(c, _scale(a, -r * math.cos(t1))), r * math.sin(t0), r * math.sin(t1),
                         sides, False)

    def box(self, x0, x1, y0, y1, z0, z1) -> None:
        c = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        quads = [((0, 1, 2, 3), (0, 0, -1)), ((4, 5, 6, 7), (0, 0, 1)), ((0, 1, 5, 4), (0, -1, 0)),
                 ((3, 2, 6, 7), (0, 1, 0)), ((1, 2, 6, 5), (1, 0, 0)), ((0, 3, 7, 4), (-1, 0, 0))]
        for q, n in quads:
            self.flat([c[i] for i in q], tuple(float(x) for x in n))

    def beam(self, p0, p1, hw: float, hh: float, side) -> None:
        w = _unit(_sub(p1, p0))
        s = _unit(_sub(side, _scale(w, _dot(side, w))))
        t = _cross(w, s)

        def corner(p, a, b):
            return _add(p, _add(_scale(s, a * hw), _scale(t, b * hh)))

        signs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        a = [corner(p0, x, y) for x, y in signs]
        b = [corner(p1, x, y) for x, y in signs]
        normals = [_scale(t, -1), s, t, _scale(s, -1)]
        for k in range(4):
            k1 = (k + 1) % 4
            self.flat([a[k], a[k1], b[k1], b[k]], normals[k])
        self.flat(a, _scale(w, -1))
        self.flat(b, w)

    def prism_z(self, profile, z0: float, z1: float) -> None:
        n = len(profile)
        cx = sum(p[0] for p in profile) / n
        cy = sum(p[1] for p in profile) / n
        for i in range(n):
            ax, ay = profile[i]
            bx, by = profile[(i + 1) % n]
            self.flat([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], _unit(((ax + bx) / 2 - cx, (ay + by) / 2 - cy, 0.0)))
        self.flat([(x, y, z0) for x, y in profile], (0.0, 0.0, -1.0))
        self.flat([(x, y, z1) for x, y in profile], (0.0, 0.0, 1.0))


class _Pieces:
    """Części według koloru (i grupy — osobne ramki zaznaczania w edytorze), w kolejności dodania."""

    def __init__(self) -> None:
        self.items: dict[str, tuple[str, _Piece]] = {}

    def of(self, color: str, group: str = "") -> _Piece:
        key = f"{group}|{color}"
        if key not in self.items:
            self.items[key] = (color, _Piece())
        return self.items[key][1]

    def mark(self) -> dict[int, int]:
        """Stan części (liczba wierzchołków) — ``rotate_since`` obraca to, co dodano później."""
        return {id(piece): len(piece.pos) for _, piece in self.items.values()}

    def rotate_since(self, mark: dict[int, int], pivot, axis, angle: float) -> None:
        if abs(angle) < 1e-12:
            return
        for _, piece in self.items.values():
            piece.rotate_from(mark.get(id(piece), 0), pivot, axis, angle)

    def done(self, flip: bool = False) -> list[tuple[str, np.ndarray, np.ndarray]]:
        out = []
        for color, piece in self.items.values():
            if not piece.pos:
                continue
            pos = np.asarray(piece.pos, dtype=float)
            nrm = np.asarray(piece.nrm, dtype=float)
            if flip:
                pos[:, 1:] *= -1
                nrm[:, 1:] *= -1
            out.append((color, pos, nrm))
        return out


def _chamfered(hx: float, hy: float, cut: float):
    return [(-hx + cut, -hy), (hx - cut, -hy), (hx, -hy + cut), (hx, hy - cut), (hx - cut, hy), (-hx + cut, hy), (-hx, hy - cut),
            (-hx, -hy + cut)]


# --- kratownica ---------------------------------------------------------------------------------------------------------------

def truss_bays(length: float, section: float) -> int:
    span = length - 2 * TRUSS["end_brace"]
    spacing = max(0.05, section - 2 * TRUSS["chord"])
    return max(1, round_half_up(span / spacing)) if span > 0.05 else 0


def round_half_up(x: float) -> int:
    """Zaokrąglenie jak ``Math.round`` w CRM (połówki w górę)."""
    return int(math.floor(x + 0.5))


def _truss_segment(metal, pins, L: float, S: float, at3) -> None:
    """Jeden segment (rury, gniazda złączy, sworznie, poprzeczki, diagonale); ``at3(x, along, y)`` — punkt przekroju (x, y)
    i położenie wzdłuż segmentu (−L/2…L/2) na punkt bryły: poziomo wzdłuż Y albo pionowo w wieży (u430) — jak ``trussSegment`` w CRM."""
    c = S / 2 - TRUSS["chord"]
    corners = [(-c, -c), (c, -c), (c, c), (-c, c)]

    def at(k, y):
        return at3(corners[k][0], y, corners[k][1])

    h = L / 2
    sleeve = min(TRUSS["sleeve_length"], L / 4)
    for k in range(4):
        metal.frustum(at(k, -h + sleeve), at(k, h - sleeve), TRUSS["chord"], TRUSS["chord"], 12, False)
        for end in (-1, 1):
            metal.frustum(at(k, end * h), at(k, end * (h - sleeve)), TRUSS["sleeve"], TRUSS["sleeve"], 12, True)
            y = end * (h - min(TRUSS["pin_from"], sleeve / 2))
            x, z = corners[k]
            pins.frustum(at3(x - TRUSS["sleeve"] - 0.012, y, z), at3(x + TRUSS["sleeve"] + 0.012, y, z), TRUSS["pin"], TRUSS["pin"], 6, True)
    end_brace = min(TRUSS["end_brace"], L / 3)
    for end in (-1, 1):
        y = end * (h - end_brace)
        for f in range(4):
            metal.frustum(at(f, y), at((f + 1) % 4, y), TRUSS["brace"], TRUSS["brace"], 6, False)
    bays = truss_bays(L, S)
    if bays > 0:
        y0 = -h + end_brace
        step = (L - 2 * end_brace) / bays
        for f in range(4):
            a, b = f, (f + 1) % 4
            for k in range(bays):
                p, q = (a, b) if (k + f) % 2 == 0 else (b, a)
                metal.frustum(at(p, y0 + k * step), at(q, y0 + (k + 1) * step), TRUSS["brace"], TRUSS["brace"], 6, False)


def truss_parts(length: float, section: float, black: bool = True, upright: bool = False):
    """Segment kratownicy wzdłuż osi Y (środek w (0, 0, 0)) — jak ``trussMeshes`` w CRM; ``upright`` (u430) — pionowo wzdłuż Z
    (odcinek wieży)."""
    L = max(0.1, length)
    S = max(0.1, section)
    parts = _Pieces()
    metal = parts.of(TRUSS["black"] if black else TRUSS["silver"])
    pins = parts.of(TRUSS["steel"])
    if upright:
        _truss_segment(metal, pins, L, S, lambda x, along, y: (x, y, along))
    else:
        _truss_segment(metal, pins, L, S, lambda x, along, y: (x, along, y))
    return parts.done()


def truss_foot_parts(length: float, section: float, black: bool = True):
    """Trawers stabilizujący wieży na Corner Boksie (u528): odcinek poziomo wzdłuż osi X (środek w (0, 0, 0)) — jak trawersy
    w ``trussTowerMeshes`` w CRM (odcinek poziomy obrócony o 90°, rury i złącza liczone wprost w tym ułożeniu)."""
    L = max(0.1, length)
    S = max(0.1, section)
    parts = _Pieces()
    metal = parts.of(TRUSS["black"] if black else TRUSS["silver"])
    pins = parts.of(TRUSS["steel"])
    _truss_segment(metal, pins, L, S, lambda x, along, y: (-along, x, y))
    return parts.done()


# --- wieża z kratownicy (u430) ------------------------------------------------------------------------------------------------

# Odcinki Quadro 290 [m] (wieża od dołu najdłuższe; od u535 także 0,5 m — bez karty w magazynie, i kratownica pozioma z odcinków
# różnej długości) i płyty: podstawy przy podłodze (grubość blachy z karty; aluminiowa — karta bez wymiarów, 5 mm jak Alustage
# W.PDS98.00) i płyta 31 × 31 cm na górze pod lampę (grubość przyjęta 8 mm) — jak ``TRUSS_SEGMENTS`` / ``TRUSS_PLATES`` w CRM.
TRUSS_SEGMENTS = (2.0, 1.5, 1.0, 0.75, 0.5)
TRUSS_PLATES = {
    "alu60": {"label": "Podstawa aluminiowa Quadro 60 × 60 cm", "side": 0.6, "thickness": 0.005, "color": TRUSS["silver"]},
    "steel60": {"label": "Podstawa stalowa Quadro 60 × 60 cm", "side": 0.6, "thickness": 0.005, "color": TRUSS["steel"]},
    "heavy60": {"label": "Podstawa ciężka stalowa Quadro 60 × 60 cm", "side": 0.6, "thickness": 0.01, "color": TRUSS["steel"]},
    "steel80": {"label": "Podstawa stalowa Quadro 80 × 80 cm", "side": 0.8, "thickness": 0.005, "color": TRUSS["steel"]},
    "top": {"label": "Płyta Quadro 290 31 × 31 cm", "side": 0.31, "thickness": 0.008, "color": TRUSS["black"]},
}


def tower_base_thickness(base: str) -> float:
    """Grubość podstawy wieży [m] — jak ``towerBaseThickness`` w CRM: płyta — blacha, ``corner`` (u528) — bok Corner Boksu."""
    return TRUSS_CORNER["box"] if base == "corner" else TRUSS_PLATES[base]["thickness"]


def tower_height(segments, base: str | None, top: bool) -> float:
    """Wysokość wieży od spodu podstawy do wierzchu [m] — jak ``towerHeight`` w CRM."""
    return (tower_base_thickness(base) if base else 0.0) + sum(segments) + (TRUSS_PLATES["top"]["thickness"] if top else 0.0)


def plate_parts(kind: str):
    """Płyta wieży (``TRUSS_PLATES``): kwadrat w (0, 0), spód w Z = 0."""
    plate = TRUSS_PLATES[kind]
    half = plate["side"] / 2
    parts = _Pieces()
    parts.of(plate["color"]).box(-half, half, -half, half, 0.0, plate["thickness"])
    return parts.done()


# --- narożniki kratownicy (u526) ---------------------------------------------------------------------------------------------

# Narożniki Quadro 290 z magazynu (karty producentów) — jak ``TRUSS_CORNER`` / ``trussCornerMeshes`` w CRM:
# - Corner Box Stageworx ST34B-Box, sześcian 29 × 29 × 29 cm: 12 rur Ø50 na krawędziach, w każdej ścianie 4 gniazda złączy
#   stożkowych ze sworzniami (łączy się z 6 stron) i jedna diagonala Ø20 od węzła do węzła;
# - narożnik L Alustage AL34C21 (QUAD 290 2-way 90°, 500 × 500 × 290 mm): ramiona po 50 cm od zewnętrznego narożnika, rury
#   zewnętrzne i wewnętrzne zbiegają się pod kątem prostym (w zgięciu spaw), w węźle słupki, poprzeczki i diagonala, przy końcach
#   ramion poprzeczki i gniazda złączy ze sworzniami, na ścianach ramion diagonale.
# Środek bryły — węzeł (przecięcie osi ramion, w połowie wysokości przekroju).
TRUSS_CORNER = {"section": 0.29, "box": 0.29, "leg": 0.5}
TRUSS_CORNER_KINDS = ("box", "l")
TRUSS_CORNER_PLANES = ("flat", "down", "up")


def truss_corner_point(plane: str, x: float, y: float, z: float):
    """Punkt narożnika L w ułożeniu (obrót wokół osi X): ramię A wzdłuż X zostaje, ramię B (wzdłuż Y) — w dół albo w górę."""
    if plane == "down":
        return (x, z, -y)
    if plane == "up":
        return (x, -z, y)
    return (x, y, z)


def _corner_bays(span: float, section: float) -> int:
    spacing = max(0.05, section - 2 * TRUSS["chord"])
    return max(1, round_half_up(span / spacing)) if span > 0.05 else 0


def _truss_box(metal, pins, S: float, faces: int = 0b111111) -> None:
    """Corner Box: 12 rur na krawędziach z gniazdami złączy na obu końcach i diagonala na każdej ścianie — jak ``trussBox`` w CRM;
    sworznie w ścianach z maski ``faces`` (u528, bit ``2k`` — ściana −k, ``2k + 1`` — +k)."""
    c = S / 2 - TRUSS["chord"]
    h = S / 2
    sl = min(TRUSS["sleeve_length"], S / 4)

    def at(k, a, u, v):
        p = [0.0, 0.0, 0.0]
        p[k] = a
        p[(k + 1) % 3] = u
        p[(k + 2) % 3] = v
        return tuple(p)

    corners = [(-c, -c), (c, -c), (c, c), (-c, c)]
    for k in range(3):
        for u, v in corners:
            metal.frustum(at(k, -h + sl, u, v), at(k, h - sl, u, v), TRUSS["chord"], TRUSS["chord"], 12, False)
            for end in (-1, 1):
                metal.frustum(at(k, end * h, u, v), at(k, end * (h - sl), u, v), TRUSS["sleeve"], TRUSS["sleeve"], 12, True)
                if not faces & (1 << (2 * k + (1 if end > 0 else 0))):
                    continue
                a = end * (h - min(TRUSS["pin_from"], sl / 2))
                pins.frustum(at(k, a, u - TRUSS["sleeve"] - 0.012, v), at(k, a, u + TRUSS["sleeve"] + 0.012, v), TRUSS["pin"], TRUSS["pin"],
                             6, True)
        for side in (-1, 1):
            metal.frustum(at(k, side * c, -c, -side * c), at(k, side * c, c, side * c), TRUSS["brace"], TRUSS["brace"], 6, False)


def _truss_l(metal, pins, S: float, leg: float, plane: str) -> None:
    """Narożnik L w ułożeniu ``plane``: ramiona A (wzdłuż X) i B (wzdłuż Y) od węzła do ścian złączy — jak ``trussL`` w CRM."""
    c = S / 2 - TRUSS["chord"]
    f = leg - S / 2
    sl = TRUSS["sleeve_length"]

    def p(x, y, z):
        return truss_corner_point(plane, x, y, z)

    def arm(axis, a, u, z):
        return p(a, u, z) if axis == 0 else p(u, a, z)

    corners = [(-c, -c), (c, -c), (c, c), (-c, c)]
    end = f - TRUSS["end_brace"]
    bays = _corner_bays(end - c, S)
    for axis in range(2):
        for u, z in corners:
            metal.frustum(arm(axis, -c if u < 0 else c, u, z), arm(axis, f - sl, u, z), TRUSS["chord"], TRUSS["chord"], 12, False)
            metal.frustum(arm(axis, f, u, z), arm(axis, f - sl, u, z), TRUSS["sleeve"], TRUSS["sleeve"], 12, True)
            a = f - min(TRUSS["pin_from"], sl / 2)
            pins.frustum(arm(axis, a, u - TRUSS["sleeve"] - 0.012, z), arm(axis, a, u + TRUSS["sleeve"] + 0.012, z), TRUSS["pin"], TRUSS["pin"],
                         6, True)
        for k in range(4):
            u0, z0 = corners[k]
            u1, z1 = corners[(k + 1) % 4]
            metal.frustum(arm(axis, end, u0, z0), arm(axis, end, u1, z1), TRUSS["brace"], TRUSS["brace"], 6, False)
        if bays > 0:
            step = (end - c) / bays
            for face in range(4):
                fa, fb = face, (face + 1) % 4
                for k in range(bays):
                    pp, qq = (fa, fb) if (k + face) % 2 == 0 else (fb, fa)
                    metal.frustum(arm(axis, c + k * step, corners[pp][0], corners[pp][1]),
                                  arm(axis, c + (k + 1) * step, corners[qq][0], corners[qq][1]), TRUSS["brace"], TRUSS["brace"], 6, False)
    for x, y in corners:
        metal.frustum(p(x, y, -c), p(x, y, c), TRUSS["brace"], TRUSS["brace"], 6, False)
    for z in (-c, c):
        metal.frustum(p(c, -c, z), p(c, c, z), TRUSS["brace"], TRUSS["brace"], 6, False)
        metal.frustum(p(-c, c, z), p(c, c, z), TRUSS["brace"], TRUSS["brace"], 6, False)
        metal.frustum(p(-c, -c, z), p(c, c, z), TRUSS["brace"], TRUSS["brace"], 6, False)
    up = p(0.0, 0.0, 1.0)
    for x, y in ((-c, -c), (c, c)):
        for z in (-c, c):
            metal.sphere(p(x, y, z), up, TRUSS["chord"], 6, 12)


def truss_corner_parts(kind: str, plane: str = "flat", black: bool = True):
    """Narożnik kratownicy (u526): ``box`` — Corner Box, ``l`` — L 90° w ułożeniu ``plane`` (``flat`` / ``down`` / ``up``); środek
    węzła w (0, 0, 0) — jak ``trussCornerMeshes`` w CRM."""
    if kind not in TRUSS_CORNER_KINDS:
        raise ValueError(f"Nieznany narożnik kratownicy: {kind}.")
    if plane not in TRUSS_CORNER_PLANES:
        raise ValueError(f"Nieznane ułożenie narożnika: {plane}.")
    parts = _Pieces()
    metal = parts.of(TRUSS["black"] if black else TRUSS["silver"])
    pins = parts.of(TRUSS["steel"])
    if kind == "box":
        _truss_box(metal, pins, TRUSS_CORNER["section"])
    else:
        _truss_l(metal, pins, TRUSS_CORNER["section"], TRUSS_CORNER["leg"], plane)
    return parts.done()


# Ściany Corner Boksu w podstawie wieży ze sworzniami (u528, jak ``TOWER_BOX_PINS`` w CRM): trawersy (−X, +X) i odcinek wieży (+Z).
TOWER_BOX_PINS = 0b100011


def tower_box_parts(black: bool = True):
    """Corner Box w podstawie wieży (u528): jak narożnik ``box`` (środek w (0, 0, 0)), sworznie tylko w ścianach z wpiętymi
    trawersami i odcinkiem — nic nie wystaje pod podłogę."""
    parts = _Pieces()
    metal = parts.of(TRUSS["black"] if black else TRUSS["silver"])
    pins = parts.of(TRUSS["steel"])
    _truss_box(metal, pins, TRUSS_CORNER["section"], TOWER_BOX_PINS)
    return parts.done()


# --- winda --------------------------------------------------------------------------------------------------------------------

def lift_height(height: float) -> float:
    return min(12.0, max(1.0, height if math.isfinite(height) else LIFT["min"]))


def lift_parts(height: float):
    """Winda w (0, 0) na podłodze, widełki na wysokości ``height`` — jak ``liftMeshes`` w CRM."""
    H = lift_height(height)
    parts = _Pieces()
    legs = parts.of(LIFT["body"], "legs")
    feet = parts.of(LIFT["steel"], "legs")
    mast = parts.of(LIFT["section"], "mast")
    collars = parts.of(LIFT["collar"], "mast")
    base = parts.of(LIFT["body"], "mast")
    steel = parts.of(LIFT["steel"], "mast")
    knob = parts.of(LIFT["knob"], "mast")
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        d = (math.cos(a), math.sin(a), 0.0)
        reach = LIFT["foot"] * math.sqrt(2) - 0.05
        inner = _add(_scale(d, 0.12), (0.0, 0.0, 0.24))
        outer = _add(_scale(d, reach - 0.02), (0.0, 0.0, 0.1))
        legs.beam(inner, outer, 0.025, 0.035, (-d[1], d[0], 0.0))
        jack = _scale(d, reach)
        feet.frustum((jack[0], jack[1], 0.03), (jack[0], jack[1], 0.24), 0.012, 0.012, 8, True)
        feet.frustum((jack[0], jack[1], 0.0), (jack[0], jack[1], 0.03), 0.055, 0.04, 12, True)
        leg = 0.62
        t = (leg - 0.12) / (reach - 0.02 - 0.12)
        legs.frustum(_add(_scale(d, 0.07), (0.0, 0.0, 0.85)), _add(_scale(d, leg), (0.0, 0.0, 0.24 + (0.1 - 0.24) * t + 0.03)),
                     0.013, 0.013, 8, True)
    base.box(-0.13, 0.13, -0.13, 0.13, 0.06, 0.3)
    base_top = min(1.62, max(0.6, H - 0.18))
    s0 = LIFT["sections"][0]
    mast.box(-s0 / 2, s0 / 2, -s0 / 2, s0 / 2, 0.3, base_top)
    n = len(LIFT["sections"]) - 1
    extra = max(0.0, (H - 0.02 - base_top) / n - LIFT["step"])
    below = base_top
    for k in range(n + 1):
        s = LIFT["sections"][k]
        top = base_top + k * (LIFT["step"] + extra)
        if k > 0:
            mast.box(-s / 2, s / 2, -s / 2, s / 2, max(0.3, min(below, top - 1.45)), top)
        r = s / 2 + 0.008
        collars.box(-r, r, -r, r, top - 0.03, top)
        below = top
    top = base_top + n * (LIFT["step"] + extra)
    steel.frustum((0.0, 0.0, top), (0.0, 0.0, H - 0.02), 0.0175, 0.0175, 12, False)
    base.box(-0.06, 0.06, -0.175, 0.175, H - 0.02, H)
    for side in (-1, 1):
        base.box(-0.06, 0.06, side * 0.165 - 0.006, side * 0.165 + 0.006, H, H + 0.14)
    wz = min(1.05, base_top - 0.2)
    base.box(-s0 / 2 - 0.12, -s0 / 2, -0.07, 0.07, wz - 0.11, wz + 0.11)
    steel.frustum((-s0 / 2 - 0.06, -0.09, wz), (-s0 / 2 - 0.06, 0.09, wz), 0.045, 0.045, 16, True)
    steel.frustum((-s0 / 2 - 0.06, 0.09, wz), (-s0 / 2 - 0.06, 0.15, wz), 0.008, 0.008, 8, True)
    steel.beam((-s0 / 2 - 0.06, 0.15, wz), (-s0 / 2 - 0.06, 0.15, wz - 0.15), 0.012, 0.006, (1.0, 0.0, 0.0))
    knob.frustum((-s0 / 2 - 0.06, 0.15, wz - 0.15), (-s0 / 2 - 0.06, 0.23, wz - 0.15), 0.015, 0.015, 10, True)
    return parts.done()


# --- oświetlenie --------------------------------------------------------------------------------------------------------------

AIM_LIMITS = {"moving_head": {"tilt": (-45.0, 90.0), "pan": (-180.0, 180.0)}, "par": {"tilt": (-90.0, 90.0), "pan": (0.0, 0.0)},
              "retro": {"tilt": (-90.0, 90.0), "pan": (0.0, 0.0)}, "bar": {"tilt": (-90.0, 90.0), "pan": (0.0, 0.0)},
              "gobo": {"tilt": (-90.0, 90.0), "pan": (0.0, 0.0)}}
RETRO = {"pod": "#2a2b2e", "reflector": "#c8c1b2", "rim": "#141518"}
BAR_LIFT = 0.03


def fixture_kind(ftype) -> str:
    """Bryła z typu elementu: ``moving_head``, ``par``, ``retro`` (lampa retro), ``bar`` (belka LED), ``gobo`` (projektor gobo,
    u424) — jak ``fixtureKind`` w CRM."""
    return ftype if ftype in ("par", "retro", "bar", "gobo") else "moving_head"


def default_aim(ftype: str) -> tuple[float, float]:
    """Pochylenie i obrót domyślne (jak przed u413): głowica 45° w przód, PAR i belka LED przodem w górę, lampa retro przodem
    do przodu."""
    return (45.0, 0.0) if fixture_kind(ftype) == "moving_head" else (0.0, 0.0)


def clamp_aim(ftype: str, aim) -> tuple[float, float]:
    """Pochylenie i obrót w zakresie bryły, zaokrąglone do 0,1° — jak ``clampAim`` w CRM."""
    limits = AIM_LIMITS[fixture_kind(ftype)]
    tilt, pan = (aim if aim is not None else default_aim(ftype))

    def fit(v, lo_hi):
        v = float(v) if math.isfinite(float(v)) else 0.0
        return round(min(lo_hi[1], max(lo_hi[0], v)) * 10) / 10

    return fit(tilt, limits["tilt"]), fit(pan, limits["pan"])


def fixture_parts(ftype: str, look: str, mount: str, w: float, d: float, h: float, aim=None, cells=None, layout=None, portman=None,
                  leds=None, bee_eye=None, bsw=None, head=None, revue=None, matrix=None):
    """Urządzenie z wymiarów karty — jak ``fixtureMeshes`` w CRM (stojące: podstawa na z = 0; wiszące: obrót o 180° wokół X);
    ``aim`` — (pochylenie, obrót) głowicy [°], brak — domyślne; ``cells`` / ``layout`` (u414) — komórki / sekcje / diody i układ
    komórek lampy retro z karty; ``portman`` (u439, ``portman_model``) — lampa retro Portman P1 / P2 EVO z rysunków producenta
    (``mount``: ``hanging``, ``standing`` — P2 na podstawie z przedłużką — albo ``stand``); ``leds`` (u455, ``led_count``) —
    diody głowy ruchomej wash z nazwy karty („19x15” — 19), brak albo 7 — siedem soczewek; ``bee_eye`` (u470, ``bee_eye_model``) —
    głowa ruchoma Claypaky A.leda B-EYE K10 z rysunku producenta; ``bsw`` (u498, ``bsw_model``) — Stairville BSW-350 LED
    z rysunku producenta; ``head`` (u499, ``head_model``) — głowa ruchoma z opisu (SHEHDS 19x15, IMRELAX 300 W); ``revue`` (u531,
    ``revue_model``) — projektor Stairville RevueLED 150 Profile z instrukcji i zdjęć producenta; ``matrix`` (u532, ``matrix_model``)
    — lampa retro Cameo Matrix Panel 3 WW z rysunku producenta. Belka LED (u533): ``mount`` ``upright`` — stojąca pionowo na końcu,
    ``stand`` — pionowo na statywie Gravity (wisi od wierzchu sztycy za belką)."""
    W, D, Hh = max(0.05, w), max(0.05, d), max(0.05, h)
    kind = fixture_kind(ftype)
    style = ("cells" if look == "cells" else "lens") if kind == "moving_head" else "cells"
    tilt, pan = clamp_aim(kind, aim)
    if kind == "retro" and portman in ("p1", "p2"):
        return portman_parts(portman, mount, tilt)
    if kind == "retro" and matrix == "matrix3ww":
        return matrix_parts(mount, tilt)
    if kind == "moving_head" and bee_eye == "k10":
        return bee_eye_parts(mount, tilt, pan)
    if kind == "moving_head" and bsw == "bsw350":
        return bsw_parts(mount, tilt, pan)
    if kind == "moving_head" and head in HEAD_MODELS:
        return head_model_parts(head, mount, tilt, pan)
    if kind == "gobo" and revue == "revue150":
        return revue_parts(mount, tilt)
    n = cells if isinstance(cells, int) and not isinstance(cells, bool) and 1 <= cells <= 64 else None
    lay = layout if layout in ("hex", "line") else None
    parts = _Pieces()
    if kind == "par":
        _par(parts, W, D, Hh, tilt, n)
    elif kind == "retro":
        _retro(parts, W, D, Hh, tilt, n, lay)
    elif kind == "bar":
        _bar(parts, W, D, Hh, tilt, n, bar_upright_of(mount))
    elif kind == "gobo":
        _projector(parts, W, D, Hh, tilt)
    else:
        _moving_head(parts, style, W, D, Hh, tilt, pan, _head_leds(style, leds))
    return parts.done(flip=mount == "hanging")


def hex_points(n: int, center: bool = True) -> list[tuple[float, float]]:
    """Punkty siatki heksagonalnej najbliżej środka (jak ``hexPoints`` w CRM): rzędy co √3/2, co drugi przesunięty o ½."""
    reach = math.ceil(math.sqrt(n)) + 2
    pts = []
    for j in range(-reach, reach + 1):
        for i in range(-reach, reach + 1):
            x = i + (0.5 if abs(j) % 2 == 1 else 0.0)
            y = j * math.sqrt(3) / 2
            dist = math.hypot(x, y)
            if not center and dist < 1e-9:
                continue
            angle = math.atan2(y, x)
            if angle < -1e-9:
                angle += math.pi * 2
            pts.append((round_half_up(dist * 1000), round_half_up(angle * 1000), (x, y)))
    pts.sort(key=lambda p: (p[0], p[1]))
    return [p[2] for p in pts[:n]]


def _retro_frame(w: float, h: float, cells, layout):
    """Środki komórek lampy retro (y, z) i promień obudowy — jak ``retroFrame`` w CRM."""
    long, short = max(w, h), min(w, h)
    lay = layout or ("hex" if long / short < 1.6 else "line")
    n = min(64, max(1, cells if cells is not None else (7 if lay == "hex" else max(1, round_half_up(long / short)))))
    vertical = h >= w
    if lay == "hex":
        pts = hex_points(n)
    else:
        pts = [(0.0, i - (n - 1) / 2) if vertical else (i - (n - 1) / 2, 0.0) for i in range(n)]
    ys = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    mid_y = (min(ys) + max(ys)) / 2
    mid_z = (min(zs) + max(zs)) / 2
    spacing = min(w / (max(ys) - min(ys) + 1), h / (max(zs) - min(zs) + 1))
    return [((y - mid_y) * spacing, h / 2 + (z - mid_z) * spacing) for y, z in pts], 0.49 * spacing


def _retro_cup(d: float, pod: float):
    bottom = -d / 2 + 0.25 * d
    bulb = min(0.22 * pod, 0.3 * d)
    return {"bottom": bottom, "base": 0.3 * pod, "front": d / 2 - 0.004, "mouth": 0.86 * pod, "bulb_x": bottom + bulb * 1.1, "bulb": bulb}


def _retro(parts: _Pieces, w: float, d: float, h: float, tilt: float, cells, layout) -> None:
    """Lampa retro — jak ``retroMesh`` w CRM: obudowy komórek, odbłyśniki, żarówki, pierścienie frontu; przód w stronę +x."""
    pod = parts.of(RETRO["pod"])
    rim = parts.of(RETRO["rim"])
    reflector = parts.of(RETRO["reflector"])
    glass = parts.of(FIXTURE["cells"])
    centers, r = _retro_frame(w, h, cells, layout)
    cup = _retro_cup(d, r)
    x = (1.0, 0.0, 0.0)
    tilted = parts.mark()
    for y, z in centers:
        pod.frustum((-d / 2, y, z), (cup["front"], y, z), r, r, 24, False)
        pod.disk((-d / 2, y, z), (-1.0, 0.0, 0.0), r, 24)
        rim.annulus((cup["front"], y, z), x, cup["mouth"], r, 24)
        reflector.frustum((cup["bottom"], y, z), (cup["front"], y, z), cup["base"], cup["mouth"], 24, False)
        reflector.disk((cup["bottom"], y, z), x, cup["base"], 24)
        glass.sphere((cup["bulb_x"], y, z), x, cup["bulb"], 6, 12)
    parts.rotate_since(tilted, (0.0, 0.0, h / 2), (0.0, 1.0, 0.0), math.radians(-tilt))


# Soczewki belki LED (u469, jak ``BAR_LENS`` w CRM): okrągłe, promień 40% odstępu diod (najwyżej 35% głębokości korpusu), w kołnierzu
# (promień soczewki × 1,18), soczewka 3 mm nad kołnierzem.
BAR_LENS = {"pitch": 0.4, "depth": 0.35, "collar": 1.18, "rise": 0.003, "sides": 20}


def _bar_frame(w: float, d: float, h: float, cells):
    n = min(64, max(1, cells if cells is not None else max(1, round_half_up(w / 0.12))))
    inner = max(0.02, w - 0.04)
    pitch = inner / n
    top = BAR_LIFT + h
    return {"n": n, "pitch": pitch, "top": top, "lens": min(BAR_LENS["pitch"] * pitch, BAR_LENS["depth"] * d),
            "centers": [-inner / 2 + (i + 0.5) * pitch for i in range(n)], "pivot": (0.0, 0.0, BAR_LIFT + h / 2)}


# Belka LED pionowo (u533, jak ``BAR_UPRIGHT`` w CRM): pokrętło blokady na końcu belki (od końca korpusu do końca pokrętła), na
# statywie Gravity oś sztycy ``gap`` za wspornikami, uchwyt górnego wspornika ``clamp`` wysokości [m].
BAR_KNOB = 0.022
BAR_UPRIGHT = {"gap": 0.03, "clamp": 0.03}


def bar_upright_of(mount: str):
    """Belka LED pionowo (u533, jak ``barUprightOf`` w CRM): ``floor`` — stojąca na końcu, ``stand`` — na statywie; ``None`` —
    leżąca albo wisząca."""
    return "floor" if mount == "upright" else "stand" if mount == "stand" else None


def bar_upright_height(w: float) -> float:
    """Wysokość belki pionowej — od pokrętła do pokrętła [m] (jak ``barUprightHeight`` w CRM)."""
    return max(0.05, w) + 2 * BAR_KNOB


def bar_stand_offset(h: float) -> float:
    """Oś sztycy statywu za belką pionową w układzie elementu: x od środka korpusu [m] (jak ``barStandOffset`` w CRM)."""
    return -(BAR_LIFT + max(0.05, h) / 2) - BAR_UPRIGHT["gap"]


def _bar(parts: _Pieces, w: float, d: float, h: float, tilt: float, cells, upright=None) -> None:
    """Belka LED — jak ``barMesh`` w CRM: korpus na nóżkach, okrągłe soczewki diod w kołnierzach na wierzchu (u469), wsporniki na
    końcach z pokrętłem na osi. Pionowo (u533, ``upright``): ta sama belka obrócona — z leżącej z (od podłogi) → x (od środka
    korpusu), x → y, y → z; pochylenie obraca belkę wokół jej osi (dodatnie — soczewki w lewo); na statywie uchwyt górnego wspornika
    na sztycy za belką."""
    body = parts.of(FIXTURE["body"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["cells"])
    steel = parts.of(FIXTURE["steel"])
    f = _bar_frame(w, d, h, cells)
    lens = BAR_LENS
    zp = f["pivot"][2]
    lift = (-1.0 if upright == "stand" else 1.0) * (w / 2 + BAR_KNOB)

    def at(p):
        return (p[2] - zp, p[0], p[1] + lift) if upright else p

    def box(piece, x0, x1, y0, y1, z0, z1):
        if upright:
            piece.box(z0 - zp, z1 - zp, x0, x1, y0 + lift, y1 + lift)
        else:
            piece.box(x0, x1, y0, y1, z0, z1)

    tilted = parts.mark()
    box(body, -d / 2, d / 2, -w / 2, w / 2, BAR_LIFT, f["top"] - 0.003)
    box(bezel, -d / 2 + 0.004, d / 2 - 0.004, -w / 2 + 0.004, w / 2 - 0.004, f["top"] - 0.003, f["top"])
    for y in f["centers"]:
        bezel.frustum(at((0.0, y, f["top"])), at((0.0, y, f["top"] + lens["rise"])), lens["collar"] * f["lens"],
                      (lens["collar"] - 0.06) * f["lens"], lens["sides"], True)
        glass.frustum(at((0.0, y, f["top"] + lens["rise"])), at((0.0, y, f["top"] + 2 * lens["rise"])), f["lens"], 0.85 * f["lens"],
                      lens["sides"], True)
    parts.rotate_since(tilted, at(f["pivot"]), (0.0, 0.0, 1.0) if upright else (0.0, 1.0, 0.0), math.radians(tilt))
    for side in (-1, 1):
        y0, y1 = side * (w / 2 + 0.001), side * (w / 2 + 0.007)
        box(steel, -0.02, 0.02, min(y0, y1), max(y0, y1), 0.0, zp + 0.015)
        foot = max(0.05, d / 2 + 0.02)
        box(steel, -foot, foot, min(y0, y1), max(y0, y1), 0.0, 0.006)
        # Pokrętło blokady pochylenia na osi.
        steel.frustum(at((0.0, side * (w / 2 + 0.007), zp)), at((0.0, side * (w / 2 + BAR_KNOB), zp)), 0.014, 0.012, 12, True)
    # Na statywie: uchwyt górnego wspornika obejmujący sztycę za belką (oś sztycy — ``bar_stand_offset``).
    if upright == "stand":
        clamp = BAR_UPRIGHT["clamp"]
        steel.box(-zp - BAR_UPRIGHT["gap"] - 0.02, -zp, -0.015, 0.015, -BAR_KNOB + 0.004 - clamp / 2, -BAR_KNOB + 0.004 + clamp / 2)


def _moving_head_frame(look: str, w: float, d: float, h: float):
    """Wymiary głowicy: głowica mieści się między ramionami i pod górą urządzenia przy 45° (najdalej sięga) — przy innym
    pochyleniu też."""
    hb = 0.3 * h
    arm = 0.11 * w
    half = 0.18 * d
    rh = max(0.01, min(w / 2 - arm - 0.006, 0.475 * d))
    lh = (1.2 if look == "cells" else 1.9) * rh

    def reach(r, l):
        return SQRT1_2 * (l / 2 + r)

    room = (h - hb - 0.06) / 2
    k = min(1.0, room / max(1e-6, reach(rh, lh)))
    rh *= k
    lh *= k
    return hb, arm, half, rh, lh, h - reach(rh, lh)


def _head_leds(look: str, leds) -> int | None:
    """Diody w głowicy (jak ``headLeds`` w CRM): wash z liczbą diod z nazwy inną niż 7 — tyle diod; inaczej ``None``."""
    ok = isinstance(leds, int) and not isinstance(leds, bool) and 3 <= leds <= HEAD_LEDS_MAX
    return leds if look == "cells" and ok and leds != 7 else None


def _moving_head(parts: _Pieces, look: str, w: float, d: float, h: float, tilt: float = 45.0, pan: float = 0.0, leds=None) -> None:
    body = parts.of(FIXTURE["body"])
    yoke = parts.of(FIXTURE["yoke"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["cells"] if look == "cells" else FIXTURE["lens"])
    display = parts.of(FIXTURE["display"])
    hb, arm, half, rh, lh, zt = _moving_head_frame(look, w, d, h)
    body.prism_z(_chamfered(d / 2, 0.43 * w, 0.12 * min(d, 0.86 * w)), 0.0, hb)
    display.box(d / 2, d / 2 + 0.002, -0.15 * w, 0.15 * w, 0.35 * hb, 0.75 * hb)
    # Obrotnica, jarzmo i głowica — obracane razem o ``pan`` wokół pionu (podstawa zostaje).
    turned = parts.mark()
    yoke.frustum((0.0, 0.0, hb), (0.0, 0.0, hb + 0.025), 0.36 * min(w, d), 0.33 * min(w, d), 20, True)
    yoke.box(-half, half, -w / 2, w / 2, hb + 0.025, hb + 0.055)
    for side in (-1, 1):
        yoke.box(-half, half, side * (w / 2 - arm / 2) - arm / 2, side * (w / 2 - arm / 2) + arm / 2, hb + 0.055, zt + 0.3 * rh)
    t = math.radians(tilt)
    a = (math.cos(t), 0.0, math.sin(t))
    p = (0.0, 0.0, zt)
    back = _add(p, _scale(a, -lh / 2))
    front = _add(p, _scale(a, lh / 2))
    body.frustum(back, front, 0.82 * rh, rh, 20, True)
    rim = _add(front, _scale(a, 0.006))
    bezel.frustum(front, rim, rh, 0.96 * rh, 20, True)
    u = (0.0, 1.0, 0.0)
    v = _cross(a, u)
    if look == "cells" and leds:
        # Wash z liczbą diod z nazwy (u455): plaster heksagonalny w 0,9 promienia głowicy.
        pts = hex_points(leds)
        reach = max(math.hypot(x, y) for x, y in pts)
        pitch = 0.9 * rh / (reach + 0.41)
        r = 0.41 * pitch
        for x, y in pts:
            c = _add(rim, _add(_scale(u, x * pitch), _scale(v, y * pitch)))
            glass.frustum(c, _add(c, _scale(a, 0.004)), r, 0.92 * r, 12, True)
    elif look == "cells":
        cells = [(0.0, 0.0)] + [(math.cos(i * math.pi / 3) * 0.58 * rh, math.sin(i * math.pi / 3) * 0.58 * rh) for i in range(6)]
        for cu, cv in cells:
            c = _add(rim, _add(_scale(u, cu), _scale(v, cv)))
            glass.frustum(c, _add(c, _scale(a, 0.004)), 0.24 * rh, 0.22 * rh, 12, True)
    else:
        glass.frustum(rim, _add(rim, _scale(a, 0.004)), 0.72 * rh, 0.68 * rh, 20, True)
    parts.rotate_since(turned, (0.0, 0.0, 0.0), (0.0, 0.0, 1.0), math.radians(pan))


def _par_leds(w: float, d: float, cells):
    """Diody PAR (jak ``parFrame`` w CRM): bez liczby albo 7 — jak dotąd, inaczej siatka heksagonalna w obrysie przodu (u414)."""
    cy = w / 2 - 0.016
    m = min(d, 2 * cy)
    if cells is None or cells == 7:
        ring = 0.3 * m
        leds = [(0.0, 0.0)] + [(math.cos(i * math.pi / 3 + math.pi / 6) * ring, math.sin(i * math.pi / 3 + math.pi / 6) * ring)
                               for i in range(6)]
        return leds, 0.13 * m
    pts = hex_points(cells, cells in (1, 7, 19, 37, 61))
    far = max([0.0] + [math.hypot(x, y) for x, y in pts])
    s = 0.43 * m / (far + 0.42)
    return [(x * s, y * s) for x, y in pts], 0.42 * s


def _par(parts: _Pieces, w: float, d: float, h: float, tilt: float = 0.0, cells=None) -> None:
    body = parts.of(FIXTURE["body"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["cells"])
    steel = parts.of(FIXTURE["steel"])
    hb = 0.18 * h
    cx = d / 2
    cy = w / 2 - 0.016
    # Korpus, przód z diodami u góry — pochylany na pałąku o ``tilt`` w przód (oś pokręteł na 0,55 wysokości).
    tilted = parts.mark()
    profile = _chamfered(cx, cy, 0.12 * min(d, 2 * cy))
    body.prism_z(profile, hb, h - 0.004)
    bezel.prism_z([(x * 0.96, y * 0.96) for x, y in profile], h - 0.004, h)
    leds, r = _par_leds(w, d, cells)
    for x, y in leds:
        glass.frustum((x, y, h), (x, y, h + 0.004), r, 0.9 * r, 12, True)
    parts.rotate_since(tilted, (0.0, 0.0, 0.55 * h), (0.0, 1.0, 0.0), math.radians(tilt))
    for side in (-1, 1):
        y = side * (cy + 0.008)
        steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0.0, 0.62 * h)
        steel.frustum((0.0, side * (cy + 0.012), 0.55 * h), (0.0, side * (cy + 0.026), 0.55 * h), 0.012, 0.012, 10, True)
    steel.box(-0.04, 0.04, -cy - 0.012, cy + 0.012, 0.0, 0.008)


def _projector(parts: _Pieces, w: float, d: float, h: float, tilt: float = 0.0) -> None:
    """Projektor gobo (u424, jak ``projectorMesh`` w CRM): korpus z wymiarów karty, tuba obiektywu (30% długości) z soczewką,
    pałąk jak PAR; 0° — obiektywem poziomo w przód, dodatnie — w górę; oś pałąka na 0,55 wysokości."""
    body = parts.of(FIXTURE["body"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["lens"])
    steel = parts.of(FIXTURE["steel"])
    hb, cy = 0.18 * h, w / 2 - 0.016
    zc, x1, r = (hb + h) / 2, d / 2 - 0.3 * d, 0.3 * min(2 * cy, h - hb)
    tilted = parts.mark()
    body.box(-d / 2, x1, -cy, cy, hb, h)
    body.frustum((x1, 0.0, zc), (d / 2 - 0.006, 0.0, zc), r, 0.92 * r, 20, True)
    bezel.frustum((d / 2 - 0.006, 0.0, zc), (d / 2, 0.0, zc), 0.92 * r, 0.86 * r, 20, True)
    glass.frustum((d / 2, 0.0, zc), (d / 2 + 0.003, 0.0, zc), 0.78 * r, 0.74 * r, 20, True)
    parts.rotate_since(tilted, (0.0, 0.0, 0.55 * h), (0.0, 1.0, 0.0), math.radians(-tilt))
    for side in (-1, 1):
        y = side * (cy + 0.008)
        steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0.0, 0.62 * h)
        steel.frustum((0.0, side * (cy + 0.012), 0.55 * h), (0.0, side * (cy + 0.026), 0.55 * h), 0.012, 0.012, 10, True)
    steel.box(-0.04, 0.04, -cy - 0.012, cy + 0.012, 0.0, 0.008)


# --- Portman P1 EVO i P2 EVO (u439) -------------------------------------------------------------------------------------------
# Bryły z rysunków wymiarowych z instrukcji producenta (P1 EVO: 1002 × 842 × 168 mm, P2 EVO: 1687 × 189 mm, podstawa
# 324 × 286 mm, przedłużka 181 mm, wierzch na podstawie 1894 mm), niezależnie od wymiarów karty — jak sekcja „Portman” w CRM
# (``visualizationStructures.ts``) i ``SceneStructures.portman*`` na Macu: komórka sześciokątna (202 mm między wierzchołkami,
# okno plastra 166 mm cofnięte o 4 mm, soczewki plastra, pasek GLOW, radiator); P1 — dwie obręcze spięte 8 łącznikami,
# 7 komórek na 6 szprychach, skrzynka elektroniki, jarzmo z dwóch łuków z piastami, dźwigniami, poprzeczkami i stopką, oś obrotu
# 446,5 mm nad spodem jarzma, pochylenie obraca głowicę; P2 — kręgosłup 52 × 52 mm, 6 komórek w 3 ramionach, skrzynka
# elektroniki, 2 uchwyty, zawiasy z pokrętłami, stojąca na podstawie z przedłużką, bez pochylenia.

PORTMAN = {"frame": "#1c1d20", "pod": "#2a2b2e", "bezel": "#141518", "grid": "#0c0d0f", "honey": "#d8cfbe", "filament": "#6e5233",
           "steel": "#8d939a", "knob": "#0f1012", "display": "#35506d"}
PORTMAN_CELL = {"R": 0.101, "window": 0.083, "recess": 0.004, "pitch": 0.0153, "hole": 0.0115, "glow": (0.108, 0.018)}
PORTMAN_P1 = {
    "pivot": 0.4465,
    "ring": {"r": 0.3835, "tube": 0.0115, "x": 0.072},
    "link": 0.009,
    "link_angles": (0, 60, 90, 120, 180, 240, 270, 300),
    "yoke": {"r": 0.4345, "tube": 0.012, "x": 0.0595},
    "hub": {"r0": 0.403, "r1": 0.446, "half": 0.019, "x": 0.0755},
    "bolt": 0.011,
    "axle": 0.01,
    "collar": {"r1": 0.456, "radius": 0.012},
    "lever": {"r1": 0.491, "end": 0.497, "drop": 0.08},
    "brace": {"angle": 42.4, "tube": 0.0105},
    "foot": {"half": 0.04, "t": 0.006},
    "cells": {"pitch": 0.235, "x0": 0.019, "x1": 0.066},
    "sink": {"x0": -0.011, "x1": 0.019, "length": 0.131, "width": 0.059},
    "box": {"R": 0.157, "x0": -0.06, "x1": -0.013},
    "spoke": {"r0": 0.1, "half": 0.014, "x0": -0.013, "x1": 0.006},
}
PORTMAN_P2 = {
    "length": 1.687,
    "lift": 0.207,
    "spine": {"half": 0.026, "x0": -0.0225, "x1": 0.0295},
    "cells": {"first": 0.178, "pitch": 0.2743, "x0": 0.0255, "x1": 0.0945},
    "sink": {"x0": 0.0015, "x1": 0.0255, "half": 0.045, "length": 0.113},
    "box": {"half": 0.0925, "length": 0.305, "x0": -0.0875, "x1": -0.0185},
    "bracket": {"at": 0.453, "half": 0.026, "length": 0.068, "x0": -0.0945, "x1": -0.0225, "hole": 0.0065},
    "hinge": {"r": 0.04, "x": -0.0025, "y0": 0.026, "y1": 0.034, "rod": 0.005, "reach": 0.095, "ball": 0.011},
    "base": {"t": 0.007, "socket": 0.016, "socket_top": 0.049, "tube": 0.026},
}
PORTMAN_LABEL = {"p1": "Portman P1 EVO", "p2": "Portman P2 EVO"}


# --- Claypaky A.leda B-EYE K10 (u470; od u499 wzorem głów ruchomych z opisu — ``HEAD_MODELS["k10"]``) ------------------------
# Wymiary z rysunku Claypaky (jak ``BEE_EYE_K10`` w CRM i ``SceneStructures.BeeEye`` na Macu): z głowicą w górę 479 mm, poziomo
# 423 mm, jarzmo 358 mm, oś pochylenia 299 mm; wygląd jak lampa z magazynu (zaokrąglony kwadrat z 19 komórkami sześciokątnymi).
BEE_EYE_K10 = {"height": 0.479, "flat": 0.423, "width": 0.358, "base": {"d": 0.25, "w": 0.27}, "pivot": 0.299}


def bee_eye_model(entry) -> str | None:
    """Model B-EYE z karty — jak ``beeEyeModel`` w CRM: K10 w modelu albo nazwie i A.leda, Claypaky albo B-EYE / Bee Eye(s) w marce,
    modelu albo nazwie; ``None`` — inna głowa."""
    if entry is None:
        return None
    text = " ".join(str(getattr(entry, k, None) or "") for k in ("brand", "model", "name"))
    family = re.search(r"\ba[.\s-]?leda\b|clay\s*-?paky|\bb-?eye\b|\bbee\s*-?eyes?\b", text, re.I)
    return "k10" if family and re.search(r"\bk\s?-?10\b", text, re.I) else None


def bee_eye_height(tilt: float) -> float:
    """Wysokość K10 stojącej nad spodem (jak ``beeEyeHeight`` w CRM): 0° — 423 mm, 90° — 479 mm."""
    return head_model_height("k10", tilt)


def bee_eye_parts(mount: str, tilt: float = 45.0, pan: float = 0.0):
    """Części K10 (u470); ``mount`` — ``hanging`` (pod punktem montażu) albo stojąca."""
    return head_model_parts("k10", mount, tilt, pan)


# --- Głowy ruchome z opisu (u499) -------------------------------------------------------------------------------------------
# Jak sekcja „Głowy ruchome z opisu” w ``visualizationStructures.ts`` (``HEAD_MODELS``) i ``SceneStructures.headModels`` na Macu:
# podstawa na stopkach z panelem, uchwytami i kratkami; obrotnica i jarzmo z pokrywami silników i kratkami; głowica z przekrojów
# (x, pół szerokości, pół wysokości, promień narożnika) z kratką wentylatora z tyłu; czoło — plaster soczewek (``round``), komórki
# sześciokątne (``hex``) albo jedna soczewka (``lens``). Wymiary z instrukcji i kart, kształty ze zdjęć na kartach sprzętu:
# ``k10`` — A.LEDA B-EYE K10 (rysunek Claypaky: 479 / 423 / 358 mm), ``wash1915`` — SHEHDS LED Beam+Wash 19x15W (400 × 310 ×
# 220 mm), ``imrelax300`` — IMRELAX LED 300W BSW (590 × 340 × 270 mm).
def _circle(x: float, r: float):
    return (x, r, r, r)


HEAD_MODELS = {
    "k10": {
        "base": {"d": 0.25, "w": 0.27, "h": 0.115, "cut": 0.03, "feet": 0.01, "foot": 0.018, "handle": "loop", "reach": 0.03, "vents": 4},
        "pivot": 0.299,
        "yoke": {"turntable": 0.06, "plate": (0.115, 0.135, 0.165), "depth": 0.12, "inner": 0.143, "arm": 0.036, "cover": 0.05, "vents": 5},
        "sections": ((-0.11, 0.095, 0.095, 0.03), (-0.095, 0.115, 0.115, 0.035), (-0.06, 0.124, 0.124, 0.04), (0.15, 0.124, 0.124, 0.04),
                     (0.172, 0.121, 0.121, 0.039), (0.18, 0.118, 0.118, 0.037)),
        "vents": (0.0, 0.0, 0),
        "face": {"kind": "hex", "count": 19, "plate": 0.106, "recess": 0.008, "fill": 1 / math.sqrt(3), "dome": 0.007},
        "beam": (4, 60),
    },
    "wash1915": {
        "base": {"d": 0.22, "w": 0.29, "h": 0.105, "cut": 0.02, "feet": 0.012, "foot": 0.016, "handle": "grip", "reach": 0.012, "vents": 4},
        "pivot": 0.29,
        "yoke": {"turntable": 0.05, "plate": (0.105, 0.115, 0.135), "depth": 0.13, "inner": 0.123, "arm": 0.03, "cover": 0.042, "vents": 5},
        "sections": (_circle(-0.105, 0.07), _circle(-0.095, 0.095), _circle(-0.075, 0.11), _circle(-0.04, 0.115), _circle(0.07, 0.115),
                     _circle(0.095, 0.115), _circle(0.1, 0.112)),
        "vents": (0.0, 0.0, 0),
        # Soczewki w trzech pierścieniach (1 + 6 + 12, segmenty 1–3) z ringami między nimi, jak na lampie.
        "face": {"kind": "round", "count": 19, "plate": 0.098, "recess": 0.006, "fill": 0.47, "dome": 0.009,
                 "rings": ((1, 0.0), (6, 0.036), (12, 0.076)), "lens_r": 0.016, "dividers": (0.018, 0.056, 0.094)},
        "beam": (10, 60),
    },
    "imrelax300": {
        "base": {"d": 0.27, "w": 0.31, "h": 0.11, "cut": 0.055, "feet": 0.012, "foot": 0.02, "handle": "grip", "reach": 0.015, "vents": 3},
        "pivot": 0.37,
        "yoke": {"turntable": 0.07, "plate": (0.11, 0.113, 0.13), "depth": 0.15, "inner": 0.128, "arm": 0.04, "cover": 0.048, "vents": 6},
        "sections": ((-0.17, 0.075, 0.07, 0.05), (-0.15, 0.1, 0.095, 0.05), (-0.1, 0.118, 0.112, 0.05), (0.05, 0.12, 0.115, 0.05),
                     (0.15, 0.105, 0.1, 0.05), (0.2, 0.09, 0.088, 0.045), (0.22, 0.088, 0.086, 0.045)),
        "vents": (-0.09, 0.0, 5),
        "face": {"kind": "lens", "count": 1, "plate": 0.068, "recess": 0.028, "fill": 0.85, "dome": 0.006},
        "beam": (7, 21),
    },
}


def head_model(entry) -> str | None:
    """Model z karty — jak ``headModel`` w CRM: SHEHDS 19x15 — ``wash1915``, IMRELAX 300 W — ``imrelax300``; ``None`` — inna lampa."""
    if entry is None:
        return None
    text = " ".join(str(getattr(entry, k, None) or "") for k in ("brand", "model", "name"))
    if re.search(r"\bshehds\b", text, re.I) and re.search(r"\b19\s*[x×]\s*15\b", text, re.I):
        return "wash1915"
    if re.search(r"\bimrelax\b", text, re.I) and re.search(r"\b300\s*w?\b", text, re.I):
        return "imrelax300"
    return None


def head_model_height(key: str, tilt: float) -> float:
    """Wysokość lampy z opisu stojącej nad spodem przy pochyleniu ``tilt`` (jak ``headModelHeight`` w CRM)."""
    m = HEAD_MODELS[key]
    t = math.radians(max(-90.0, min(90.0, tilt)))
    head = max(x * math.sin(t) + hh * math.cos(t) for x, _, hh, _ in m["sections"])
    return m["pivot"] + max(m["yoke"]["depth"] / 2, head)


def _head_lenses(m):
    f = m["face"]
    if f.get("rings") and f.get("lens_r"):
        pts = []
        for n, R in f["rings"]:
            for j in range(n):
                a = math.pi / 2 + j * 2 * math.pi / n
                pts.append((R * math.cos(a), R * math.sin(a)) if R > 0 else (0.0, 0.0))
        return pts, f["lens_r"], 0.0
    if f["count"] <= 1:
        return [(0.0, 0.0)], f["plate"] * f["fill"], 0.0
    pts = hex_points(f["count"])
    reach = max(math.hypot(x, y) for x, y in pts)
    pitch = f["plate"] / (reach + f["fill"])
    return [(x * pitch, y * pitch) for x, y in pts], f["fill"] * pitch, pitch


def _hex_up(x: float, y: float, z: float, R: float):
    return [(x, y + R * math.cos(math.radians(30 + 60 * k)), z + R * math.sin(math.radians(30 + 60 * k))) for k in range(6)]


def _head_ring(x: float, hw: float, hh: float, r: float, z: float):
    pts, ns = [], []
    for cy, cz, a0 in ((hw - r, hh - r, 0.0), (-(hw - r), hh - r, 90.0), (-(hw - r), -(hh - r), 180.0), (hw - r, -(hh - r), 270.0)):
        for k in range(9):
            t = math.radians(a0 + k * 90 / 8)
            pts.append((x, cy + r * math.cos(t), z + cz + r * math.sin(t)))
            ns.append((0.0, math.cos(t), math.sin(t)))
    return pts, ns


def _arm_profile(m):
    r = m["yoke"]["depth"] / 2
    pts = [(-r, m["yoke"]["plate"][2]), (r, m["yoke"]["plate"][2])]
    for k in range(13):
        a = k / 12 * math.pi
        pts.append((r * math.cos(a), m["pivot"] + r * math.sin(a)))
    return pts


def _head_model(parts: _Pieces, m, tilt: float, pan: float) -> None:
    """Bryła lampy z opisu — jak ``headModelMesh`` w CRM."""
    body = parts.of(FIXTURE["body"])
    yoke = parts.of(FIXTURE["yoke"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["cells"])
    display = parts.of(FIXTURE["display"])
    steel = parts.of(FIXTURE["steel"])
    b = m["base"]
    for x, y in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        c = (x * (b["d"] / 2 - b["cut"] - 0.012), y * (b["w"] / 2 - b["cut"] - 0.012))
        bezel.frustum((c[0], c[1], 0.0), (c[0], c[1], b["feet"]), b["foot"], b["foot"], 12, True)
    body.prism_z(_chamfered(b["d"] / 2, b["w"] / 2, b["cut"]), b["feet"], b["h"])
    yoke.prism_z(_chamfered(b["d"] / 2 - 0.005, b["w"] / 2 - 0.005, b["cut"]), b["h"], b["h"] + 0.004)
    fx = b["d"] / 2
    span = b["h"] - b["feet"]
    bezel.box(fx, fx + 0.002, -0.08, 0.065, b["feet"] + 0.2 * span, b["feet"] + 0.9 * span)
    z_mid = b["feet"] + 0.55 * span
    display.box(fx + 0.002, fx + 0.0035, -0.065, -0.015, z_mid - 0.022, z_mid + 0.022)
    for y, zz in ((0.03, z_mid), (0.03, z_mid + 0.016), (0.03, z_mid - 0.016), (0.014, z_mid), (0.046, z_mid)):
        steel.box(fx + 0.002, fx + 0.005, y - 0.005, y + 0.005, zz - 0.005, zz + 0.005)
    for side in (-1, 1):
        ys = side * (b["w"] / 2)
        for i in range(b["vents"]):
            zz = b["feet"] + 0.25 * span + i * 0.012
            bezel.box(-b["d"] / 2 + b["cut"] + 0.01, -0.03, min(ys, ys + side * 0.002), max(ys, ys + side * 0.002), zz - 0.003, zz + 0.003)
        zh = b["feet"] + 0.6 * span
        yo = side * (b["w"] / 2 + b["reach"])
        if b["handle"] == "loop":
            for x in (-0.075, 0.075):
                bezel.beam((x, ys, zh), (x, yo, zh), 0.008, 0.01, (1.0, 0.0, 0.0))
            bezel.beam((-0.083, yo, zh), (0.083, yo, zh), 0.008, 0.01, (0.0, 1.0, 0.0))
        else:
            bezel.box(-0.07, 0.03, min(ys, yo), max(ys, yo), zh - 0.012, zh + 0.012)
    k = m["yoke"]
    outer = k["inner"] + k["arm"]
    pivot = m["pivot"]
    turned = parts.mark()
    steel.frustum((0.0, 0.0, k["plate"][0]), (0.0, 0.0, k["plate"][1]), k["turntable"], k["turntable"], 32, True)
    yoke.box(-k["depth"] / 2, k["depth"] / 2, -outer, outer, k["plate"][1], k["plate"][2])
    hub_r = max(s[1] for s in m["sections"])
    for side in (-1, 1):
        a0, a1 = side * k["inner"], side * outer
        _slab_y(yoke, _arm_profile(m), min(a0, a1), max(a0, a1))
        bezel.frustum((0.0, a1, pivot), (0.0, a1 + side * 0.003, pivot), k["cover"], 0.92 * k["cover"], 32, True)
        steel.disk((0.0, a1 + side * 0.0035, pivot), (0.0, float(side), 0.0), 0.012, 16)
        for i in range(k["vents"]):
            zz = k["plate"][2] + 0.025 + i * 0.012
            if zz > pivot - k["cover"] - 0.01:
                break
            bezel.box(-k["depth"] / 2 + 0.02, k["depth"] / 2 - 0.02, min(a1, a1 + side * 0.002), max(a1, a1 + side * 0.002), zz - 0.003, zz + 0.003)
        yoke.frustum((0.0, side * (hub_r - 0.004), pivot), (0.0, a0, pivot), 0.04, 0.04, 24, True)
    z = pivot
    tilted = parts.mark()
    sections = m["sections"]
    rings = [_head_ring(x, hw, hh, r, z) for x, hw, hh, r in sections]
    for (ap, an), (cp, cn) in zip(rings, rings[1:]):
        n = len(ap)
        for j in range(n):
            j1 = (j + 1) % n
            body.tri(ap[j], ap[j1], cp[j1], an[j], an[j1], cn[j1])
            body.tri(ap[j], cp[j1], cp[j], an[j], cn[j1], cn[j])
    x0, hw0, hh0, _ = sections[0]
    body.flat(rings[0][0], (-1.0, 0.0, 0.0))
    fan = 0.75 * min(hw0, hh0)
    bezel.disk((x0 - 0.001, 0.0, z), (-1.0, 0.0, 0.0), fan, 32)
    for f in (0.35, 0.65):
        yoke.annulus((x0 - 0.0015, 0.0, z), (-1.0, 0.0, 0.0), f * fan, f * fan + 0.004, 32)
    vx0, vx1, vn = m["vents"]
    for i in range(vn):
        dz = (i - (vn - 1) / 2) * 0.014
        for side in (-1, 1):
            y = side * hub_r
            bezel.box(vx0, vx1, min(y - side * 0.001, y + side * 0.002), max(y - side * 0.001, y + side * 0.002), z + dz - 0.0035, z + dz + 0.0035)
    face = m["face"]
    front = rings[-1][0]
    xf = sections[-1][0]
    rim = face["plate"] + 0.004

    def at(p):
        a = math.atan2(p[2] - z, p[1])
        return (xf, rim * math.cos(a), z + rim * math.sin(a))

    for j in range(len(front)):
        j1 = (j + 1) % len(front)
        bezel.flat([front[j], front[j1], at(front[j1]), at(front[j])], (1.0, 0.0, 0.0))
    xp = xf - face["recess"]
    bezel.frustum((xp, 0.0, z), (xf, 0.0, z), rim, rim, 48, False)
    bezel.disk((xp, 0.0, z), (1.0, 0.0, 0.0), rim, 48)
    pts, lr, pitch = _head_lenses(m)
    if face["kind"] == "hex":
        R = pitch / math.sqrt(3)
        cell = 0.006
        for ly, lz in pts:
            outer_hex = _hex_up(xp + cell, ly, z + lz, 0.97 * R)
            inner_hex = _hex_up(xp + cell, ly, z + lz, 0.8 * R)
            base0 = _hex_up(xp, ly, z + lz, 0.8 * R)
            for q in range(6):
                q1 = (q + 1) % 6
                yoke.flat([inner_hex[q], outer_hex[q], outer_hex[q1], inner_hex[q1]], (1.0, 0.0, 0.0))
                t = math.radians(60 + 60 * q)
                steel.flat([base0[q], base0[q1], inner_hex[q1], inner_hex[q]], (0.0, -math.cos(t), -math.sin(t)))
            glass.frustum((xp + 0.001, ly, z + lz), (xp + 0.001 + face["dome"], ly, z + lz), 0.62 * R, 0.35 * R, 16, True)
    else:
        # Ringi między pierścieniami soczewek: wystające o 4 mm, 2,5 mm szerokości.
        for R in face.get("dividers", ()):
            r0, r1, t = R - 0.00125, R + 0.00125, 0.004
            yoke.frustum((xp, 0.0, z), (xp + t, 0.0, z), r1, r1, 64, False)
            yoke.frustum((xp + t, 0.0, z), (xp, 0.0, z), r0, r0, 64, False)
            yoke.annulus((xp + t, 0.0, z), (1.0, 0.0, 0.0), r0, r1, 64)
        for ly, lz in pts:
            yoke.annulus((xp + 0.0005, ly, z + lz), (1.0, 0.0, 0.0), lr, min(lr * 1.12, lr + 0.006), 24)
            glass.frustum((xp, ly, z + lz), (xp + face["dome"], ly, z + lz), lr, 0.55 * lr, 40 if face["kind"] == "lens" else 18, True)
    parts.rotate_since(tilted, (0.0, 0.0, z), (0.0, 1.0, 0.0), math.radians(-tilt))
    parts.rotate_since(turned, (0.0, 0.0, 0.0), (0.0, 0.0, 1.0), math.radians(pan))


def head_model_parts(key: str, mount: str, tilt: float = 45.0, pan: float = 0.0):
    """Części lampy z opisu (u499); ``mount`` — ``hanging`` (pod punktem montażu) albo stojąca."""
    tilt, pan = clamp_aim("moving_head", (tilt, pan))
    parts = _Pieces()
    _head_model(parts, HEAD_MODELS[key], tilt, pan)
    return parts.done(flip=mount == "hanging")


# --- Stairville BSW-350 LED (u498) -----------------------------------------------------------------------------------------
# Z rysunku wymiarowego w instrukcji Thomann (jak ``BSW_350`` w CRM i ``SceneStructures.Bsw350`` na Macu): wysokość z głowicą
# w górę 698 mm, poziomo 547 mm, szerokość 420 / 422 mm, podstawa 265 × 122 mm, ramiona do 488 mm, głowica 500 mm (271 mm przed
# osią pochylenia — soczewka Ø 150 mm, 229 mm za nią — wentylator), 239 mm grubości, ok. 300 mm szerokości przy osi i 190 mm przy
# czole; oś pochylenia 427,5 mm nad spodem. Przekroje głowicy, grubość ramion i obrotnica — odczytane z rysunku.
BSW_350 = {
    "height": 0.698, "flat": 0.547, "width": 0.422,
    "base": {"d": 0.265, "w": 0.395, "h": 0.122, "cut": 0.03, "feet": 0.008, "foot": 0.02, "handle": 0.0135},
    "pivot": 0.4275,
    "head": {"front": 0.271, "back": 0.229, "hh": 0.1195, "lens": 0.075, "fan": 0.055},
    "sections": (
        (-0.229, 0.1, 0.085, 0.05), (-0.19, 0.13, 0.105, 0.06), (-0.08, 0.15, 0.118, 0.07), (0.06, 0.15, 0.1195, 0.07),
        (0.2, 0.12, 0.1195, 0.06), (0.25, 0.1, 0.1195, 0.05), (0.271, 0.095, 0.1195, 0.05),
    ),
    "yoke": {"turntable": 0.11, "plate": (0.122, 0.135, 0.165), "depth": 0.121, "arm": 0.05, "half": 0.21},
}


def bsw_model(entry) -> str | None:
    """Model Stairville z karty — jak ``bswModel`` w CRM: BSW-350 (BSW 350, BSW350) w marce, modelu albo nazwie; ``None`` — inna
    głowa."""
    if entry is None:
        return None
    text = " ".join(str(getattr(entry, k, None) or "") for k in ("brand", "model", "name"))
    return "bsw350" if re.search(r"\bbsw\s*-?\s*350\b", text, re.I) else None


def bsw_height(tilt: float) -> float:
    """Wysokość BSW-350 stojącej nad spodem (jak ``bswHeight`` w CRM): 0° — 547 mm, 90° — 698 mm."""
    k = BSW_350
    t = math.radians(max(-90.0, min(90.0, tilt)))
    head = k["pivot"] + max(k["head"]["front"] * math.sin(t), -k["head"]["back"] * math.sin(t)) + k["head"]["hh"] * math.cos(t)
    return max(k["pivot"] + k["yoke"]["depth"] / 2, head)


def _bsw_ring(x: float, hw: float, hh: float, r: float, z: float):
    """Przekrój głowicy (zaokrąglony prostokąt w płaszczyźnie y–z na wysokości osi ``z``): punkty i normalne."""
    pts, ns = [], []
    for cy, cz, a0 in ((hw - r, hh - r, 0.0), (-(hw - r), hh - r, 90.0), (-(hw - r), -(hh - r), 180.0), (hw - r, -(hh - r), 270.0)):
        for k in range(5):
            t = math.radians(a0 + k * 90 / 4)
            pts.append((x, cy + r * math.cos(t), z + cz + r * math.sin(t)))
            ns.append((0.0, math.cos(t), math.sin(t)))
    return pts, ns


def _bsw(parts: _Pieces, tilt: float, pan: float) -> None:
    """Bryła BSW-350 — jak ``bswMesh`` w CRM: podstawa na stopkach z wyświetlaczem, przyciskami i uchwytami, obrotnica, jarzmo
    z ramionami zaokrąglonymi wokół osi, głowica z przekrojów z wentylatorem z tyłu i soczewką Ø 150 mm w czole."""
    k = BSW_350
    body = parts.of(FIXTURE["body"])
    yoke = parts.of(FIXTURE["yoke"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["lens"])
    display = parts.of(FIXTURE["display"])
    b = k["base"]
    for x, y in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        c = (x * (b["d"] / 2 - 0.035), y * (b["w"] / 2 - 0.04))
        bezel.frustum((c[0], c[1], 0.0), (c[0], c[1], b["feet"]), b["foot"], b["foot"], 12, True)
    body.prism_z(_chamfered(b["d"] / 2, b["w"] / 2, b["cut"]), b["feet"], b["h"])
    display.box(b["d"] / 2, b["d"] / 2 + 0.002, -0.06, -0.01, 0.045, 0.095)
    for y, zz in ((0.01, 0.08), (0.03, 0.08), (0.01, 0.06), (0.03, 0.06)):
        bezel.box(b["d"] / 2, b["d"] / 2 + 0.003, y - 0.006, y + 0.006, zz - 0.006, zz + 0.006)
    for side in (-1, 1):
        y0, y1 = side * (b["w"] / 2), side * (b["w"] / 2 + b["handle"])
        body.box(-0.09, 0.09, min(y0, y1), max(y0, y1), 0.04, 0.09)
    yk = k["yoke"]
    turned = parts.mark()
    yoke.frustum((0.0, 0.0, yk["plate"][0]), (0.0, 0.0, yk["plate"][1]), yk["turntable"], 0.95 * yk["turntable"], 32, True)
    yoke.box(-yk["depth"] / 2, yk["depth"] / 2, -yk["half"], yk["half"], yk["plate"][1], yk["plate"][2])
    inner = yk["half"] - yk["arm"]
    pivot = k["pivot"]
    for side in (-1, 1):
        a0, a1 = side * inner, side * yk["half"]
        yoke.box(-yk["depth"] / 2, yk["depth"] / 2, min(a0, a1), max(a0, a1), yk["plate"][2], pivot)
        yoke.frustum((0.0, a0, pivot), (0.0, a1, pivot), yk["depth"] / 2, yk["depth"] / 2, 32, True)
        bezel.box(-0.025, 0.025, min(a1, a1 + side * 0.003), max(a1, a1 + side * 0.003), yk["plate"][2] + 0.06, pivot - 0.08)
        yoke.frustum((0.0, side * (k["sections"][3][1] - 0.004), pivot), (0.0, a0, pivot), 0.04, 0.04, 24, True)
    h = k["head"]
    z = pivot
    tilted = parts.mark()
    rings = [_bsw_ring(x, hw, hh, r, z) for x, hw, hh, r in k["sections"]]
    for (ap, an), (cp, cn) in zip(rings, rings[1:]):
        n = len(ap)
        for j in range(n):
            j1 = (j + 1) % n
            body.tri(ap[j], ap[j1], cp[j1], an[j], an[j1], cn[j1])
            body.tri(ap[j], cp[j1], cp[j], an[j], cn[j1], cn[j])
    body.flat(rings[0][0], (-1.0, 0.0, 0.0))
    body.flat(rings[-1][0], (1.0, 0.0, 0.0))
    bezel.disk((-h["back"] - 0.002, 0.0, z), (-1.0, 0.0, 0.0), h["fan"], 24)
    bezel.annulus((h["front"] + 0.001, 0.0, z), (1.0, 0.0, 0.0), h["lens"], h["lens"] + 0.012, 32)
    glass.frustum((h["front"], 0.0, z), (h["front"] + 0.004, 0.0, z), h["lens"], 0.96 * h["lens"], 32, True)
    parts.rotate_since(tilted, (0.0, 0.0, z), (0.0, 1.0, 0.0), math.radians(-tilt))
    parts.rotate_since(turned, (0.0, 0.0, 0.0), (0.0, 0.0, 1.0), math.radians(pan))


def bsw_parts(mount: str, tilt: float = 45.0, pan: float = 0.0):
    """Części BSW-350 (u498); ``mount`` — ``hanging`` (pod punktem montażu) albo stojąca."""
    tilt, pan = clamp_aim("moving_head", (tilt, pan))
    parts = _Pieces()
    _bsw(parts, tilt, pan)
    return parts.done(flip=mount == "hanging")


# --- Stairville RevueLED 150 Profile (u531) ----------------------------------------------------------------------------------
# Z instrukcji Thomann (W × H × D 360 × 465 × 643 mm) i zdjęć produktu (widok z boku z obrotu 360°, skala z długości 643 mm) —
# jak ``REVUE_150`` w CRM i ``SceneStructures.Revue150`` na Macu: bryła obrotowa wzdłuż osi świecenia (tylna obudowa Ø 196 mm
# z wentylatorem, wyświetlaczem i uchwytami, szyjka, korpus Ø 203–208 mm z dźwigniami noży, tubus Ø 167 mm z pokrętłami
# ostrości, rozszerzający się przód Ø 205 mm), kwadratowa ramka filtra 205 × 205 mm z otworem na soczewkę Ø 132 mm, pałąk
# z płaskownika 40 × 6,7 mm (246 mm szerokości) z piastami i pokrętłami blokady; oś pochylenia 266 mm przed tyłem i 361 mm nad
# poprzeczką. Stojąca — poprzeczka na z = 0; 0° — soczewką poziomo w przód, dodatnie — w górę.
REVUE_150 = {
    "width": 0.36, "height": 0.465, "depth": 0.643,
    "pivot": 0.3612, "rear": 0.2662, "front": 0.3768, "body": 0.1017,
    "profile": (
        (-0.2662, 0.0892), (-0.2621, 0.0963), (-0.2579, 0.098), (-0.1641, 0.098), (-0.1616, 0.0954), (-0.1574, 0.0879),
        (-0.1532, 0.077), (-0.149, 0.0548), (-0.1465, 0.0255), (-0.1306, 0.0255), (-0.1281, 0.0607), (-0.1239, 0.0783),
        (-0.1197, 0.0829), (-0.1155, 0.0883), (-0.1114, 0.0929), (-0.1072, 0.0984), (-0.103, 0.1009), (-0.0988, 0.1017),
        (0.0477, 0.1017), (0.0561, 0.1038), (0.1147, 0.1038), (0.1189, 0.0988), (0.1482, 0.0835), (0.247, 0.0835),
        (0.2487, 0.077), (0.2528, 0.0754), (0.257, 0.0758), (0.3115, 0.1009), (0.3173, 0.1026), (0.3508, 0.1026),
    ),
    "lens": 0.066, "frame": 0.1026, "fan": 0.035,
    "yoke": {"half": 0.123, "bar": 0.0067, "arm": 0.02, "hub": 0.0435, "knob": 0.157},
    "loops": {"x0": -0.2428, "x1": -0.2185, "r": 0.1381, "half": 0.05, "bar": 0.012},
    "shutters": {"x": 0.0519, "t": 0.004, "tip": 0.18, "half": 0.015},
    "focus": {"x": 0.1691, "r": 0.0085, "from": 0.0795, "top": 0.1034},
}


def revue_model(entry) -> str | None:
    """Model Stairville z karty — jak ``revueModel`` w CRM: RevueLED 150 (Revue LED 150) i „Profile” / „Profil” w marce, modelu
    albo nazwie; ``None`` — inna lampa."""
    if entry is None:
        return None
    text = " ".join(str(getattr(entry, k, None) or "") for k in ("brand", "model", "name"))
    return "revue150" if re.search(r"\brevue\s*-?\s*led\s*-?\s*150\b", text, re.I) and re.search(r"\bprofil", text, re.I) else None


def _revue_reach():
    """Punkty skrajne głowicy w płaszczyźnie x–z (od osi pochylenia, przed pochyleniem) — jak ``revueReach`` w CRM."""
    k = REVUE_150
    pts = []

    def pair(x, z):
        pts.extend(((x, z), (x, -z)))

    for x, r in k["profile"]:
        pair(x, r)
    pair(k["profile"][-1][0], k["frame"])
    pair(k["front"], k["frame"])
    pair(k["loops"]["x0"], k["loops"]["r"])
    pair(k["loops"]["x1"], k["loops"]["r"])
    s = k["shutters"]
    pair(s["x"] - s["t"] / 2, s["tip"])
    pair(s["x"] + s["t"] / 2, s["tip"])
    f = k["focus"]
    pair(f["x"] - f["r"], f["top"])
    pair(f["x"] + f["r"], f["top"])
    pair(-k["rear"] - 0.002, k["fan"])
    return pts


def revue_height(tilt: float) -> float:
    """Wysokość RevueLED 150 Profile stojącej na pałąku (jak ``revueHeight`` w CRM): 0° — 541 mm, 90° — 738 mm."""
    k = REVUE_150
    t = math.radians(max(-90.0, min(90.0, tilt)))
    head = max(x * math.sin(t) + z * math.cos(t) for x, z in _revue_reach())
    return k["pivot"] + max(k["yoke"]["hub"], head)


def _revue(parts: _Pieces, tilt: float) -> None:
    """Bryła RevueLED 150 Profile — jak ``revueMesh`` w CRM: pałąk z piastami i pokrętłami, głowica obrotowa z wentylatorem,
    wyświetlaczem i uchwytami z tyłu, dźwigniami noży, pokrętłami ostrości i ramką filtra z soczewką."""
    k = REVUE_150
    body = parts.of(FIXTURE["body"])
    yoke = parts.of(FIXTURE["yoke"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["lens"])
    display = parts.of(FIXTURE["display"])
    y = k["yoke"]
    z = k["pivot"]
    yoke.box(-y["arm"], y["arm"], -y["half"], y["half"], 0.0, y["bar"])
    inner = y["half"] - y["bar"]
    for side in (-1, 1):
        a0, a1 = side * inner, side * y["half"]
        yoke.box(-y["arm"], y["arm"], min(a0, a1), max(a0, a1), y["bar"], z)
        yoke.frustum((0.0, a0, z), (0.0, a1, z), y["arm"], y["arm"], 24, True)
        yoke.frustum((0.0, side * (k["body"] - 0.004), z), (0.0, a0, z), y["hub"], y["hub"], 32, True)
        stem = side * (y["half"] + 0.014)
        bezel.frustum((0.0, a1, z), (0.0, stem, z), 0.007, 0.007, 12, True)
        bezel.box(-0.012, 0.012, min(stem, side * y["knob"]), max(stem, side * y["knob"]), z - 0.032, z + 0.032)
    tilted = parts.mark()
    P = k["profile"]
    for (xa, ra), (xb, rb) in zip(P, P[1:]):
        body.frustum((xa, 0.0, z), (xb, 0.0, z), ra, rb, 32, False)
    body.disk((P[0][0], 0.0, z), (-1.0, 0.0, 0.0), P[0][1], 32)
    bezel.disk((-k["rear"] - 0.002, 0.0, z), (-1.0, 0.0, 0.0), k["fan"], 24)
    display.box(-k["rear"] - 0.002, -k["rear"], -0.025, 0.025, z - 0.065, z - 0.045)
    lp = k["loops"]
    for s in (-1, 1):
        r0, r1 = z + s * 0.09, z + s * lp["r"]
        for yy in (-lp["half"], lp["half"] - lp["bar"]):
            body.box(lp["x0"], lp["x1"], yy, yy + lp["bar"], min(r0, r1), max(r0, r1))
        b0, b1 = z + s * (lp["r"] - lp["bar"]), z + s * lp["r"]
        body.box(lp["x0"], lp["x1"], -lp["half"], lp["half"], min(b0, b1), max(b0, b1))
    sh = k["shutters"]
    x0, x1 = sh["x"] - sh["t"] / 2, sh["x"] + sh["t"] / 2
    for s in (-1, 1):
        r0, r1 = s * (k["body"] - 0.007), s * sh["tip"]
        bezel.box(x0, x1, -sh["half"], sh["half"], z + min(r0, r1), z + max(r0, r1))
        bezel.box(x0, x1, min(r0, r1), max(r0, r1), z - sh["half"], z + sh["half"])
    f = k["focus"]
    for s in (-1, 1):
        bezel.frustum((f["x"], 0.0, z + s * f["from"]), (f["x"], 0.0, z + s * f["top"]), f["r"], f["r"], 12, True)
    f0, f1 = P[-1][0], k["front"]
    ring = []
    for i in range(33):
        t = (i % 32) / 32 * math.pi * 2
        c, sn = math.cos(t), math.sin(t)
        q = k["frame"] / max(abs(c), abs(sn))
        ring.append(((c * k["lens"], sn * k["lens"]), (c * q, sn * q)))
    for i in range(32):
        (ac, aq), (bc, bq) = ring[i], ring[i + 1]
        for x, n in ((f1, 1.0), (f0, -1.0)):
            bezel.flat([(x, ac[0], z + ac[1]), (x, aq[0], z + aq[1]), (x, bq[0], z + bq[1]), (x, bc[0], z + bc[1])], (n, 0.0, 0.0))
        wall = _unit((0.0, -(ac[0] + bc[0]), -(ac[1] + bc[1])))
        bezel.flat([(f0, ac[0], z + ac[1]), (f1, ac[0], z + ac[1]), (f1, bc[0], z + bc[1]), (f0, bc[0], z + bc[1])], wall)
    h = k["frame"]
    bezel.flat([(f0, -h, z + h), (f1, -h, z + h), (f1, h, z + h), (f0, h, z + h)], (0.0, 0.0, 1.0))
    bezel.flat([(f0, -h, z - h), (f1, -h, z - h), (f1, h, z - h), (f0, h, z - h)], (0.0, 0.0, -1.0))
    bezel.flat([(f0, h, z - h), (f1, h, z - h), (f1, h, z + h), (f0, h, z + h)], (0.0, 1.0, 0.0))
    bezel.flat([(f0, -h, z - h), (f1, -h, z - h), (f1, -h, z + h), (f0, -h, z + h)], (0.0, -1.0, 0.0))
    glass.frustum((f0 - 0.004, 0.0, z), (f0, 0.0, z), k["lens"], 0.96 * k["lens"], 32, True)
    parts.rotate_since(tilted, (0.0, 0.0, z), (0.0, 1.0, 0.0), math.radians(-tilt))


def revue_parts(mount: str, tilt: float = 0.0):
    """Części RevueLED 150 Profile (u531); ``mount`` — ``hanging`` (pod punktem montażu) albo stojąca (na pałąku)."""
    tilt, _ = clamp_aim("gobo", (tilt, 0.0))
    parts = _Pieces()
    _revue(parts, tilt)
    return parts.done(flip=mount == "hanging")


# --- Cameo Matrix Panel 3 WW (u532) ------------------------------------------------------------------------------------------
# Z rysunku wymiarowego producenta (Adam Hall, D001819: panel 580 × 580 × 65 mm, pałąk 613 mm i 631 mm z panelem, z pokrętłami
# 637,7 mm) — jak ``MATRIX_3WW`` w CRM i ``SceneStructures.Matrix3ww`` na Macu: obudowa z frontem z 25 otworami Ø 90 mm co 116 mm
# (odbłyśniki z diodami), po dwa zatrzaski na każdym boku, z tyłu złącza, wyświetlacz i ucho do linki; pałąk z ceownika
# 40 × 10 × 2,5 mm z odgięciem do płytki z hakiem, podkładką i pokrętłem z dźwignią. Oś pochylenia w środku panelu, 33,5 mm za
# frontem, 341 mm od zewnętrznej strony poprzeczki. Stojący — poprzeczka na z = 0; 0° — frontem poziomo w przód, dodatnie — w górę.
MATRIX_3WW = {
    "width": 0.6377, "height": 0.6311, "depth": 0.065, "panel": 0.58,
    "pivot": 0.3411, "front": 0.0335, "rear": 0.0315,
    "grid": {"n": 5, "pitch": 0.116, "mouth": 0.045, "cup": 0.04, "base": 0.012, "led": 0.006},
    "bracket": {"half": 0.3065, "sheet": 0.0025, "flange": 0.01, "web": 0.02, "arm": 0.0417, "flange_end": 0.0457, "joggle": 0.025},
    "plate": {"y0": 0.2943, "y1": 0.2968, "half": 0.03, "round": 0.005, "top": 0.0252},
    "spacer": {"y0": 0.29, "r": 0.0135},
    "knob": {"y0": 0.30675, "y1": 0.3188, "hw": 0.0065, "down": 0.0192, "up": 0.0397, "bolt": 0.006},
    "latch": {"at": 0.174, "length": 0.058, "x0": -0.014, "x1": 0.0009},
    "back": {
        "sockets": (0.04, 0.149, -0.19, -0.107, 0.005),
        "display": (-0.093, -0.057, -0.106, -0.094, 0.001),
        "eyelet": (-0.271, -0.249, 0.257, 0.263, 0.018),
    },
}


def matrix_model(entry) -> str | None:
    """Model z karty — jak ``matrixModel`` w CRM: „Matrix Panel 3 WW” albo numer CLMP3WW w marce, modelu albo nazwie; ``None`` —
    inna lampa."""
    if entry is None:
        return None
    text = " ".join(str(getattr(entry, k, None) or "") for k in ("brand", "model", "name"))
    hit = re.search(r"\bmatrix\s*-?\s*panel\s*-?\s*3\s*-?\s*ww\b", text, re.I) or re.search(r"\bclmp\s*-?\s*3\s*-?\s*ww\b", text, re.I)
    return "matrix3ww" if hit else None


def _matrix_back(b):
    """Z tyłu panelu: (y0, y1, z0, z1, wysunięcie) wiszącego → stojący względem osi (obrót o 180° wokół x) — jak ``matrixBack``."""
    return -b[1], -b[0], -b[3], -b[2], b[4]


def _matrix_cells():
    """Środki diod względem osi (stojący): rzędami od lewej górnej wiszącego, patrząc na front — jak ``matrixCells`` w CRM."""
    g = MATRIX_3WW["grid"]
    half = (g["n"] - 1) / 2 * g["pitch"]
    return [(half - (k % g["n"]) * g["pitch"], -half + (k // g["n"]) * g["pitch"]) for k in range(g["n"] * g["n"])]


def _matrix_reach():
    """Punkty skrajne panelu w płaszczyźnie x–z (od osi, przed pochyleniem) — jak ``matrixReach`` w CRM."""
    k = MATRIX_3WW
    h = k["panel"] / 2
    pts = []

    def pair(x, z):
        pts.extend(((x, z), (x, -z)))

    pair(-k["rear"], h)
    pair(k["front"], h)
    pair(k["latch"]["x0"], h + 0.0005)
    pair(k["latch"]["x1"], h + 0.0005)
    for b in (k["back"]["sockets"], k["back"]["display"], k["back"]["eyelet"]):
        _, _, z0, z1, out = _matrix_back(b)
        pts.extend(((-k["rear"] - out, z0), (-k["rear"] - out, z1)))
    return pts


def matrix_height(tilt: float) -> float:
    """Wysokość stojącego na pałąku (jak ``matrixHeight`` w CRM): 0° — 632 mm, 90° — 381 mm (pokrętła)."""
    k = MATRIX_3WW
    t = math.radians(max(-90.0, min(90.0, tilt)))
    head = max(x * math.sin(t) + z * math.cos(t) for x, z in _matrix_reach())
    return k["pivot"] + max(k["knob"]["up"], head)


def _matrix_pieces(parts: _Pieces):
    """Części panelu Matrix w stałej kolejności kolorów (obudowa, pałąk, ramki, odbłyśniki, diody, wyświetlacz) — jak
    ``matrixPieces`` w CRM."""
    return (parts.of(FIXTURE["body"]), parts.of(FIXTURE["yoke"]), parts.of(FIXTURE["bezel"]), parts.of(RETRO["reflector"]),
            parts.of(FIXTURE["cells"]), parts.of(FIXTURE["display"]))


def _matrix(parts: _Pieces, tilt: float) -> None:
    """Bryła Matrix Panel 3 WW — jak ``matrixMesh`` w CRM: pałąk z ceownika z płytkami, podkładkami i pokrętłami, panel z frontem
    z otworami, odbłyśnikami i diodami, zatrzaskami i tyłem (złącza, wyświetlacz, ucho)."""
    k = MATRIX_3WW
    _, yoke, bezel, _, _, _ = _matrix_pieces(parts)
    z = k["pivot"]
    b = k["bracket"]
    yoke.box(-b["web"], b["web"], -b["half"], b["half"], 0.0, b["sheet"])
    for x in (-b["web"], b["web"] - b["sheet"]):
        yoke.box(x, x + b["sheet"], -b["half"], b["half"], b["sheet"], b["flange"])
    p = k["plate"]
    kn = k["knob"]
    for side in (-1, 1):
        w0, w1 = side * (b["half"] - b["sheet"]), side * b["half"]
        yoke.box(-b["web"], b["web"], min(w0, w1), max(w0, w1), b["sheet"], z - b["arm"])
        f0, f1 = side * (b["half"] - b["flange"]), side * (b["half"] - b["sheet"])
        for x in (-b["web"], b["web"] - b["sheet"]):
            yoke.box(x, x + b["sheet"], min(f0, f1), max(f0, f1), b["flange"], z - b["flange_end"])
        mid = b["sheet"] / 2
        yoke.beam((0.0, side * (b["half"] - mid), z - b["arm"]), (0.0, side * (p["y1"] - mid), z - b["joggle"]), b["web"], mid,
                  (1.0, 0.0, 0.0))
        p0, p1 = side * p["y0"], side * p["y1"]
        yoke.box(-p["half"], p["half"], min(p0, p1), max(p0, p1), z - p["top"], z - p["round"])
        yoke.frustum((0.0, p0, z - p["round"]), (0.0, p1, z - p["round"]), p["half"], p["half"], 24, True)
        yoke.frustum((0.0, side * (k["panel"] / 2), z), (0.0, p0, z), k["spacer"]["r"], k["spacer"]["r"], 16, True)
        bezel.frustum((0.0, p1, z), (0.0, side * kn["y0"], z), kn["bolt"], kn["bolt"], 12, True)
        k0, k1 = side * kn["y0"], side * kn["y1"]
        bezel.box(-kn["hw"], kn["hw"], min(k0, k1), max(k0, k1), z - kn["down"], z + kn["up"])
    tilted = parts.mark()
    _matrix_panel(parts, z)
    parts.rotate_since(tilted, (0.0, 0.0, z), (0.0, 1.0, 0.0), math.radians(-tilt))


def _matrix_panel(parts: _Pieces, z: float) -> None:
    """Panel Matrix (stojący, środek na wysokości ``z``) — jak ``matrixPanel`` w CRM: obudowa, front z otworami, odbłyśniki
    i diody, zatrzaski do łączenia paneli, tył (złącza, wyświetlacz, ucho)."""
    k = MATRIX_3WW
    body, yoke, bezel, reflector, glass, display = _matrix_pieces(parts)
    g = k["grid"]
    h = k["panel"] / 2
    x0, x1 = -k["rear"], k["front"]
    deep = x1 - g["cup"]
    body.box(x0, deep, -h, h, z - h, z + h)
    body.flat([(deep, -h, z + h), (x1, -h, z + h), (x1, h, z + h), (deep, h, z + h)], (0.0, 0.0, 1.0))
    body.flat([(deep, -h, z - h), (x1, -h, z - h), (x1, h, z - h), (deep, h, z - h)], (0.0, 0.0, -1.0))
    body.flat([(deep, h, z - h), (x1, h, z - h), (x1, h, z + h), (deep, h, z + h)], (0.0, 1.0, 0.0))
    body.flat([(deep, -h, z - h), (x1, -h, z - h), (x1, -h, z + h), (deep, -h, z + h)], (0.0, -1.0, 0.0))
    ring = []
    for i in range(33):
        t = (i % 32) / 32 * math.pi * 2
        c, sn = math.cos(t), math.sin(t)
        q = g["pitch"] / 2 / max(abs(c), abs(sn))
        ring.append(((c * g["mouth"], sn * g["mouth"]), (c * q, sn * q)))
    xa = (1.0, 0.0, 0.0)
    for cy, cz in _matrix_cells():
        for i in range(32):
            (ac, aq), (bc, bq) = ring[i], ring[i + 1]
            bezel.flat([
                (x1, cy + ac[0], z + cz + ac[1]), (x1, cy + aq[0], z + cz + aq[1]),
                (x1, cy + bq[0], z + cz + bq[1]), (x1, cy + bc[0], z + cz + bc[1]),
            ], xa)
        reflector.frustum((deep, cy, z + cz), (x1, cy, z + cz), g["base"], g["mouth"], 32, False)
        reflector.disk((deep, cy, z + cz), xa, g["base"], 16)
        glass.frustum((deep, cy, z + cz), (deep + 0.004, cy, z + cz), g["led"], 0.8 * g["led"], 12, True)
    lt = k["latch"]
    for s in (-1, 1):
        for at in (-lt["at"], lt["at"]):
            a0, a1 = at - lt["length"] / 2, at + lt["length"] / 2
            o0, o1 = s * h, s * (h + 0.0005)
            bezel.box(lt["x0"], lt["x1"], a0, a1, z + min(o0, o1), z + max(o0, o1))
            bezel.box(lt["x0"], lt["x1"], min(o0, o1), max(o0, o1), z + a0, z + a1)
    for piece, bk in ((bezel, k["back"]["sockets"]), (display, k["back"]["display"]), (yoke, k["back"]["eyelet"])):
        y0, y1, z0, z1, out = _matrix_back(bk)
        piece.box(x0 - out, x0, y0, y1, z + z0, z + z1)


def matrix_parts(mount: str, tilt: float = 0.0):
    """Części Matrix Panel 3 WW (u532); ``mount`` — ``hanging`` (pod punktem montażu) albo stojący (na pałąku)."""
    tilt, _ = clamp_aim("retro", (tilt, 0.0))
    parts = _Pieces()
    _matrix(parts, tilt)
    return parts.done(flip=mount == "hanging")


# Ściana z paneli Matrix bez pałąków (u534, jak ``MATRIX_WALL`` w CRM): panele w poziomie (w edytorze do 20) i w pionie (instrukcja
# Cameo: najwyżej 5 jeden nad drugim).
MATRIX_WALL = {"cols": 20, "rows": 5}


def matrix_panel_parts():
    """Panel Matrix bez pałąka (u534, jak ``matrixPanelMeshes`` w CRM): środek panelu w (0, 0, 0), front w +X, ułożony jak wiszący
    (diody rzędami od lewej górnej, patrząc na front) — ta sama bryła w każdym miejscu ściany."""
    parts = _Pieces()
    _matrix_panel(parts, 0.0)
    return parts.done(flip=True)


def matrix_panel_mesh() -> trimesh.Trimesh:
    return to_mesh(matrix_panel_parts())


def matrix_wall_panels(cols: int, rows: int, mount: str) -> list[tuple[float, float]]:
    """Środki paneli ściany (u534, jak ``matrixWallPanels`` w CRM) w układzie elementu (y, z od wysokości elementu): rzędami od góry,
    w rzędzie od lewej patrząc na front (kolejność adresów DMX); stojąca — spód ściany na wysokości elementu, wisząca — wierzch."""
    p = MATRIX_3WW["panel"]
    top = 0.0 if mount == "hanging" else rows * p
    return [(-cols * p / 2 + (k % cols + 0.5) * p, top - (k // cols + 0.5) * p) for k in range(cols * rows)]


def portman_model(entry) -> str | None:
    """Model Portman z karty — jak ``portmanModel`` w CRM: marka Portman (albo nazwa od „Portman”) i P1 / P2 w modelu albo
    nazwie, bez P1 Hexaline i wersji mini; ``None`` — inna lampa."""
    if entry is None:
        return None
    name = getattr(entry, "name", None) or ""
    brand = bool(re.search(r"portman", getattr(entry, "brand", None) or "", re.I)) or bool(re.match(r"\s*portman\b", name, re.I))
    text = f"{getattr(entry, 'model', None) or ''} {name}"
    if not brand or re.search(r"hexaline|mini", text, re.I):
        return None
    found = re.search(r"\bp\s?([12])\b", text, re.I)
    return None if not found else ("p1" if found.group(1) == "1" else "p2")


def portman_height(model: str | None, mount: str) -> float | None:
    """Wysokość lampy nad punktem montażu stojącej: P2 na podstawie — 1894 mm, P1 — 842 mm; ``None`` — inna lampa."""
    if model == "p1":
        return PORTMAN_P1["pivot"] + PORTMAN_P1["ring"]["r"] + PORTMAN_P1["ring"]["tube"]
    if model == "p2":
        return PORTMAN_P2["length"] + (PORTMAN_P2["lift"] if mount == "standing" else 0.0)
    return None


def _hex_at(x: float, y: float, z: float, R: float):
    return [(x, y + R * math.cos(k * math.pi / 3), z + R * math.sin(k * math.pi / 3)) for k in range(6)]


def _hex_prism_x(piece: _Piece, y: float, z: float, R: float, x0: float, x1: float, back: bool, front: bool, inward: bool = False) -> None:
    a = _hex_at(x0, y, z, R)
    b = _hex_at(x1, y, z, R)
    sign = -1.0 if inward else 1.0
    for k in range(6):
        k1 = (k + 1) % 6
        t = (k + 0.5) * math.pi / 3
        piece.flat([a[k], a[k1], b[k1], b[k]], (0.0, sign * math.cos(t), sign * math.sin(t)))
    if back:
        piece.flat(a, (-1.0, 0.0, 0.0))
    if front:
        piece.flat(b, (1.0, 0.0, 0.0))


def _hex_ring_x(piece: _Piece, x: float, y: float, z: float, r0: float, r1: float) -> None:
    inner = _hex_at(x, y, z, r0)
    outer = _hex_at(x, y, z, r1)
    for k in range(6):
        k1 = (k + 1) % 6
        piece.flat([inner[k], outer[k], outer[k1], inner[k1]], (1.0, 0.0, 0.0))


def _arc_tube(piece: _Piece, c, u, v, R: float, r: float, a0: float, a1: float, segments: int, sides: int) -> None:
    """Rura wygięta w łuk: oś po okręgu ``c`` + R·(cos a·u + sin a·v) od ``a0`` do ``a1``, przekrój o promieniu ``r``."""
    w = _cross(u, v)
    rings = []
    for i in range(segments + 1):
        a = a0 + (a1 - a0) * i / segments
        e = _add(_scale(u, math.cos(a)), _scale(v, math.sin(a)))
        center = _add(c, _scale(e, R))
        p, n = [], []
        for k in range(sides):
            t = k / sides * math.pi * 2
            d = _sub(_scale(e, math.cos(t)), _scale(w, math.sin(t)))
            p.append(_add(center, _scale(d, r)))
            n.append(d)
        rings.append((p, n))
    for i in range(segments):
        (ap, an), (bp, bn) = rings[i], rings[i + 1]
        for k in range(sides):
            k1 = (k + 1) % sides
            piece.tri(ap[k], ap[k1], bp[k1], an[k], an[k1], bn[k1])
            piece.tri(ap[k], bp[k1], bp[k], an[k], bn[k1], bn[k])


def _portman_honey():
    c = PORTMAN_CELL
    s = math.sqrt(3) / 2
    limit = (c["window"] - c["hole"] / 2) * s
    out = []
    for i in range(-6, 7):
        for j in range(-6, 7):
            y = 1.5 * c["pitch"] * i
            z = math.sqrt(3) * c["pitch"] * (j + (abs(i) % 2) / 2)
            if abs(z) <= limit + 1e-9 and abs(s * y + z / 2) <= limit + 1e-9 and abs(s * y - z / 2) <= limit + 1e-9:
                out.append((y, z))
    return out


PORTMAN_HONEY = _portman_honey()


def _portman_cell(parts: _Pieces, y: float, z: float, x0: float, x1: float, axis) -> None:
    c = PORTMAN_CELL
    bezel = parts.of(PORTMAN["bezel"])
    xw = x1 - c["recess"]
    _hex_prism_x(parts.of(PORTMAN["pod"]), y, z, c["R"], x0, x1, True, False)
    _hex_ring_x(bezel, x1, y, z, c["window"], c["R"])
    _hex_prism_x(bezel, y, z, c["window"], xw, x1, False, False, True)
    parts.of(PORTMAN["grid"]).flat(_hex_at(xw, y, z, c["window"]), (1.0, 0.0, 0.0))
    honey = parts.of(PORTMAN["honey"])
    for dy, dz in PORTMAN_HONEY:
        honey.flat(_hex_at(xw + 0.0005, y + dy, z + dz, c["hole"]), (1.0, 0.0, 0.0))
    ay, az = axis
    half = c["glow"][0] / 2
    xg = xw + 0.0025
    parts.of(PORTMAN["filament"]).beam((xg, y - ay * half, z - az * half), (xg, y + ay * half, z + az * half), 0.0015, c["glow"][1] / 2,
                                       (1.0, 0.0, 0.0))


def _portman_p1_cells():
    out = [(0.0, 0.0, 0.0, 1.0)]
    for k in range(6):
        t = k * math.pi / 3
        out.append((PORTMAN_P1["cells"]["pitch"] * math.sin(t), PORTMAN_P1["cells"]["pitch"] * math.cos(t), math.sin(t), math.cos(t)))
    return out


def _portman_p1(parts: _Pieces, tilt: float) -> None:
    p = PORTMAN_P1
    zp = p["pivot"]
    frame = parts.of(PORTMAN["frame"])
    knob = parts.of(PORTMAN["knob"])
    steel = parts.of(PORTMAN["steel"])
    x = (1.0, 0.0, 0.0)
    yk, hub = p["yoke"], p["hub"]
    for xl in (-yk["x"], yk["x"]):
        _arc_tube(frame, (xl, 0.0, zp), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0), yk["r"], yk["tube"], math.pi, 2 * math.pi, 24, 12)
    for side in (-1, 1):
        y0, y1 = side * hub["r0"], side * hub["r1"]
        frame.box(-hub["x"], hub["x"], min(y0, y1), max(y0, y1), zp - hub["half"], zp + hub["half"])
        yb = side * (hub["r0"] + hub["r1"]) / 2
        steel.frustum((-hub["x"] - 0.003, yb, zp), (hub["x"] + 0.003, yb, zp), p["bolt"], p["bolt"], 16, True)
        knob.frustum((0.0, y1, zp), (0.0, side * p["collar"]["r1"], zp), p["collar"]["radius"], p["collar"]["radius"], 16, True)
        l0, l1 = side * p["collar"]["r1"], side * p["lever"]["r1"]
        knob.box(-0.01, 0.01, min(l0, l1), max(l0, l1), zp - 0.01, zp + 0.01)
        knob.beam((0.0, side * (p["lever"]["r1"] - 0.002), zp), (0.0, side * p["lever"]["end"], zp - p["lever"]["drop"]), 0.008, 0.005, x)
    b = math.radians(p["brace"]["angle"])
    for side in (-1, 1):
        yb = side * yk["r"] * math.sin(b)
        zb = zp - yk["r"] * math.cos(b)
        frame.frustum((-yk["x"], yb, zb), (yk["x"], yb, zb), p["brace"]["tube"], p["brace"]["tube"], 12, False)
    bottom = zp - yk["r"] - yk["tube"]
    frame.box(-yk["x"], yk["x"], -p["foot"]["half"], p["foot"]["half"], bottom, bottom + p["foot"]["t"])
    head = parts.mark()
    ring = p["ring"]
    for xr in (-ring["x"], ring["x"]):
        _arc_tube(frame, (xr, 0.0, zp), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0), ring["r"], ring["tube"], 0.0, 2 * math.pi, 48, 12)
    for deg in p["link_angles"]:
        t = deg * math.pi / 180
        yl, zl = ring["r"] * math.sin(t), zp + ring["r"] * math.cos(t)
        frame.frustum((-ring["x"], yl, zl), (ring["x"], yl, zl), p["link"], p["link"], 12, False)
    for side in (-1, 1):
        frame.frustum((0.0, side * ring["r"], zp), (0.0, side * hub["r0"], zp), p["axle"], p["axle"], 12, True)
    sp = p["spoke"]
    xs = (sp["x0"] + sp["x1"]) / 2
    for k in range(6):
        t = k * math.pi / 3
        dy, dz = math.sin(t), math.cos(t)
        r0 = sp["r0"]
        frame.beam((xs, dy * r0, zp + dz * r0), (xs, dy * ring["r"], zp + dz * ring["r"]), (sp["x1"] - sp["x0"]) / 2, sp["half"], x)
    pod = parts.of(PORTMAN["pod"])
    box = p["box"]
    _hex_prism_x(pod, 0.0, zp, box["R"], box["x0"], box["x1"], True, True)
    parts.of(PORTMAN["display"]).box(box["x0"] - 0.0015, box["x0"], -0.03, 0.03, zp + 0.0245, zp + 0.0535)
    for yb in (-0.027, -0.009, 0.009, 0.027):
        steel.box(box["x0"] - 0.002, box["x0"], yb - 0.006, yb + 0.006, zp + 0.004, zp + 0.016)
    sink = p["sink"]
    xk = (sink["x0"] + sink["x1"]) / 2
    for cy, cz, ay, az in _portman_p1_cells():
        half = sink["length"] / 2
        zc = zp + cz
        pod.beam((xk, cy - ay * half, zc - az * half), (xk, cy + ay * half, zc + az * half), (sink["x1"] - sink["x0"]) / 2,
                 sink["width"] / 2, x)
        _portman_cell(parts, cy, zc, p["cells"]["x0"], p["cells"]["x1"], (ay, az))
    parts.rotate_since(head, (0.0, 0.0, zp), (0.0, 1.0, 0.0), math.radians(-tilt))


def _portman_p2_cell(z0: float, k: float) -> float:
    return z0 + PORTMAN_P2["length"] - PORTMAN_P2["cells"]["first"] - k * PORTMAN_P2["cells"]["pitch"]


def _portman_p2_base(frame: _Piece) -> None:
    """Podstawa z zestawu (324 × 286 mm, płyta 7 mm), gniazdo do 49 mm i przedłużka do dolnego końca kręgosłupa."""
    p = PORTMAN_P2
    b = p["base"]
    xs = (p["spine"]["x0"] + p["spine"]["x1"]) / 2
    pill = [(xs - 0.12 + 0.023 * math.cos(k / 8 * math.pi), 0.139 + 0.023 * math.sin(k / 8 * math.pi)) for k in range(9)]
    for k in range(9):
        t = math.pi + k / 8 * math.pi
        pill.append((xs - 0.12 + 0.023 * math.cos(t), -0.139 + 0.023 * math.sin(t)))
    frame.prism_z(pill, 0.0, b["t"])
    frame.prism_z([(xs - 0.1, -0.057), (xs - 0.08, -0.057), (xs - 0.08, 0.057), (xs - 0.1, 0.057)], 0.0, b["t"])
    frame.prism_z([(xs - 0.083, -0.062), (xs + 0.125, -0.162), (xs + 0.143, -0.144), (xs + 0.143, 0.144), (xs + 0.125, 0.162),
                   (xs - 0.083, 0.062)], 0.0, b["t"])
    frame.frustum((xs, 0.0, b["t"]), (xs, 0.0, b["socket_top"]), b["socket"], b["socket"], 16, True)
    frame.box(xs - b["tube"], xs + b["tube"], -b["tube"], b["tube"], b["socket_top"], p["lift"])


def _portman_p2(parts: _Pieces, base: bool) -> None:
    p = PORTMAN_P2
    z0 = p["lift"] if base else 0.0
    frame = parts.of(PORTMAN["frame"])
    pod = parts.of(PORTMAN["pod"])
    steel = parts.of(PORTMAN["steel"])
    knob = parts.of(PORTMAN["knob"])
    sp, sink, cells, box, br, hg = p["spine"], p["sink"], p["cells"], p["box"], p["bracket"], p["hinge"]
    frame.box(sp["x0"], sp["x1"], -sp["half"], sp["half"], z0, z0 + p["length"])
    for k in range(6):
        z = _portman_p2_cell(z0, k)
        pod.box(sink["x0"], sink["x1"], -sink["half"], sink["half"], z - sink["length"] / 2, z + sink["length"] / 2)
        _portman_cell(parts, 0.0, z, cells["x0"], cells["x1"], (0.0, 1.0))
    mid = _portman_p2_cell(z0, 2.5)
    pod.box(box["x0"], box["x1"], -box["half"], box["half"], mid - box["length"] / 2, mid + box["length"] / 2)
    for yb in (-0.0315, -0.0105, 0.0105, 0.0315):
        steel.box(box["x0"] - 0.002, box["x0"], yb - 0.0055, yb + 0.0055, mid - 0.0105, mid + 0.0005)
    knob.box(box["x0"] - 0.003, box["x0"], 0.056, 0.068, mid - 0.01, mid + 0.01)
    grid = parts.of(PORTMAN["grid"])
    for s in (-1, 1):
        z = mid + s * br["at"]
        frame.box(br["x0"], br["x1"], -br["half"], br["half"], z - br["length"] / 2, z + br["length"] / 2)
        grid.disk((br["x0"] - 0.0005, 0.0, z), (-1.0, 0.0, 0.0), br["hole"], 16)
    for s in (1, -1):
        z = mid + s * cells["pitch"]
        for side in (-1, 1):
            frame.frustum((hg["x"], side * hg["y0"], z), (hg["x"], side * hg["y1"], z), hg["r"], hg["r"], 24, True)
        side = -1 if s > 0 else 1
        knob.frustum((hg["x"], side * hg["y1"], z), (hg["x"], side * hg["reach"], z), hg["rod"], hg["rod"], 10, True)
        knob.sphere((hg["x"], side * (hg["reach"] + hg["ball"] / 2), z), (0.0, 1.0, 0.0), hg["ball"], 6, 12)
    if base:
        _portman_p2_base(frame)


def portman_parts(model: str, mount: str, tilt: float = 0.0):
    """Lampa Portman — jak ``portmanMeshes`` w CRM: ``mount`` — ``hanging`` (pod punktem montażu), ``standing`` (P2 na podstawie
    z przedłużką) albo ``stand`` (na statywie); ``tilt`` — pochylenie głowicy P1 (P2 się nie pochyla)."""
    parts = _Pieces()
    if model == "p1":
        _portman_p1(parts, clamp_aim("retro", (tilt, 0.0))[0])
    else:
        _portman_p2(parts, mount == "standing")
    return parts.done(flip=mount == "hanging")


def portman_base_mesh() -> trimesh.Trimesh:
    """Podstawa P2 EVO z zestawu z gniazdem i przedłużką (osobna część pod lampą stojącą)."""
    parts = _Pieces()
    _portman_p2_base(parts.of(PORTMAN["frame"]))
    return to_mesh(parts.done())


# --- siatki trimesh -----------------------------------------------------------------------------------------------------------

def _rgba(color: str) -> tuple[int, int, int, int]:
    """``#rrggbb`` albo ``#rrggbbaa`` (krycie — np. plexi stanowiska DJ, u450)."""
    v = color.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), int(v[6:8], 16) if len(v) >= 8 else 255


# --- statywy Gravity (u416) ---------------------------------------------------------------------------------------------------

# Statywy Gravity z dokumentów producenta (Adam Hall: karty, instrukcje, listy części) [m] — jak ``GRAVITY`` w CRM: podstawa WB 431 B
# (563 × 563 mm, z nóżkami 15 mm, blacha 6 mm z masy 13,8 kg, 3 gniazda M20, dwa uchwyty), sztyce TLS P 431 (1430–2400 mm) i SP 2332 B
# (820–1400 mm); rura dolna 40 / 38 mm z proporcji zdjęć producenta (rura wysuwana 35 mm z karty jako miara).
GRAVITY = {
    "plate": 0.563, "plate_t": 0.006, "feet_h": 0.009, "corner": 0.012, "foot_r": 0.018, "foot_inset": 0.028,
    "slot_w": 0.168, "slot_d": 0.048, "slot_edge": 0.035,
    "sockets": ((0.0, 0.0), (-0.21, 0.0), (-0.21, -0.2)), "socket_r": 0.022, "thread_r": 0.01,
    "tls": {"lower_r": 0.02, "upper_r": 0.0175, "min": 1.43, "max": 2.4, "reserve": 0.1},
    "sp": {"lower_r": 0.019, "upper_r": 0.0175, "min": 0.82, "max": 1.4, "reserve": 0.06},
    "plate_color": "#2a2b2f", "tube": "#18191c", "plastic": "#101113", "chrome": "#b9bcc2", "feet": "#0e0e0f",
}
GRAVITY_PLATE_TOP = GRAVITY["feet_h"] + GRAVITY["plate_t"]
GRAVITY_RANGE = (GRAVITY_PLATE_TOP + GRAVITY["sp"]["min"], GRAVITY_PLATE_TOP + GRAVITY["tls"]["max"])


def gravity_pole(top: float) -> str:
    """Sztyca pod wysokość wierzchu: do 1,415 m SP 2332 B, wyżej TLS P 431 (jak ``gravityPole`` w CRM)."""
    return gravity_pole_for(top - GRAVITY_PLATE_TOP)


def gravity_pole_for(length: float) -> str:
    """Sztyca pod długość nad gniazdem M20 (u438 — też w gnieździe subwoofera): do 1,40 m SP 2332 B, dłuższa — TLS P 431."""
    return "sp" if length <= GRAVITY["sp"]["max"] + 1e-9 else "tls"


# Długość sztycy nad gniazdem: od najkrótszej SP 2332 B do najdłuższej TLS P 431 (między 1,40 a 1,43 m — luka).
GRAVITY_POLE_RANGE = (GRAVITY["sp"]["min"], GRAVITY["tls"]["max"])
GRAVITY_POLE_LABEL = {"sp": "SP 2332 B", "tls": "TLS P 431"}


def stand_top(top: float) -> float:
    return min(4.0, max(GRAVITY_PLATE_TOP + 0.1, float(top) if math.isfinite(top) else 1.8))


# Sztyce statywu na płycie WB 431 B do wyboru (u529, jak ``STAND_POLES`` w CRM) [m nad gniazdem M20]: Gravity TLS P 431 i SP 2332 B
# oraz Athletic SAT-3 z magazynu (karta: gwint M20, rura 35 mm, 760–1160 mm, zacisk śrubą; rura dolna 38 mm jak w SP 2332 B).
STAND_POLES = {
    "sat3": {"label": "Athletic SAT-3", "lower_r": 0.019, "upper_r": 0.0175, "min": 0.76, "max": 1.16, "reserve": 0.06},
    "sp": {"label": "Gravity SP 2332 B", **GRAVITY["sp"]},
    "tls": {"label": "Gravity TLS P 431", **GRAVITY["tls"]},
}


def _corner_arc(cx: float, cy: float, r: float, a0: float, a1: float):
    return [(cx + math.cos(a0 + (a1 - a0) * k / 4) * r, cy + math.sin(a0 + (a1 - a0) * k / 4) * r) for k in range(5)]


def stand_parts(top: float, pole: str | None = None, with_plate: bool = True, with_pole: bool = True):
    """Statyw Gravity od podłogi do ``top`` (wierzch sztycy) — jak ``standMeshes`` w CRM: podstawa WB 431 B, sztyca według wysokości.
    Od u529 sztyca do wyboru (``pole``: ``sat3`` / ``sp`` / ``tls``, ``None`` — dobór Gravity po wysokości) i części osobno:
    ``with_plate`` — płyta, ``with_pole`` — sztyca (bez płyty: drugie urządzenie na płycie innego, sama sztyca od gniazda)."""
    g = GRAVITY
    T = stand_top(top)
    kind = pole or gravity_pole(T)
    parts = _Pieces()
    plate = parts.of(g["plate_color"], "stand")
    black = parts.of(g["plastic"], "stand")
    chrome = parts.of(g["chrome"], "stand")
    feet = parts.of(g["feet"], "stand")
    tube = parts.of(g["tube"], "stand")
    h = g["plate"] / 2
    r = g["corner"]
    sw = g["slot_w"] / 2
    inner = h - g["slot_edge"] - g["slot_d"]
    outer = h - g["slot_edge"]
    z0 = g["feet_h"]
    z1 = GRAVITY_PLATE_TOP
    if not with_plate:
        if with_pole:
            _gravity_pole(black, chrome, tube, z1, T, kind)
        return parts.done()
    for side in (-1, 1):
        half = [(side * sw, -h),
                *_corner_arc(side * (h - r), -h + r, r, -math.pi / 2, -math.pi if side < 0 else 0.0),
                *_corner_arc(side * (h - r), h - r, r, math.pi if side < 0 else 0.0, math.pi / 2),
                (side * sw, h)]
        plate.prism_z(half, z0, z1)
    plate.prism_z([(-sw, -inner), (sw, -inner), (sw, inner), (-sw, inner)], z0, z1)
    for side in (-1, 1):
        y0, y1 = side * outer, side * h
        plate.prism_z([(-sw, min(y0, y1)), (sw, min(y0, y1)), (sw, max(y0, y1)), (-sw, max(y0, y1))], z0, z1)
        black.box(-sw - 0.006, sw + 0.006, min(y0, y1) - 0.002, max(y0, y1) + 0.002, z1, z1 + 0.004)
    f = h - g["foot_inset"]
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        feet.frustum((sx * f, sy * f, 0.0), (sx * f, sy * f, z0), g["foot_r"], g["foot_r"], 12, True)
    for sx, sy in g["sockets"]:
        chrome.frustum((sx, sy, z1), (sx, sy, z1 + 0.003), g["socket_r"], g["socket_r"], 16, False)
        chrome.annulus((sx, sy, z1 + 0.003), (0.0, 0.0, 1.0), g["thread_r"], g["socket_r"], 16)
        black.disk((sx, sy, z1 + 0.0005), (0.0, 0.0, 1.0), g["thread_r"], 16)
    if with_pole:
        _gravity_pole(black, chrome, tube, z1, T, kind)
    return parts.done()


def _gravity_pole(black, chrome, tube, z1: float, T: float, kind: str) -> None:
    """Sztyca od gniazda M20 (``z1``) do wierzchu (``T``) — w statywie i w gnieździe subwoofera (u438), jak ``gravityPoleParts``
    w CRM: TLS P 431 z tuleją stabilizującą albo SP 2332 B / Athletic SAT-3 (u529) z nakrętką M20, rury, zacisk z pokrętłem
    (SP — z zawleczką)."""
    tls = kind == "tls"
    pole = STAND_POLES[kind]
    lower_top = min(z1 + pole["min"] - pole["reserve"], T - 0.03)
    if tls:
        black.frustum((0.0, 0.0, z1), (0.0, 0.0, z1 + 0.004), 0.028, 0.028, 20, True)
        black.frustum((0.0, 0.0, z1 + 0.004), (0.0, 0.0, z1 + 0.06), 0.024, 0.024, 20, True)
    else:
        black.frustum((0.0, 0.0, z1), (0.0, 0.0, z1 + 0.015), 0.022, 0.022, 6, True)
    tube.frustum((0.0, 0.0, z1), (0.0, 0.0, lower_top), pole["lower_r"], pole["lower_r"], 20, False)
    tube.frustum((0.0, 0.0, lower_top - 0.06), (0.0, 0.0, T - 0.02), pole["upper_r"], pole["upper_r"], 20, False)
    tube.frustum((0.0, 0.0, T - 0.02), (0.0, 0.0, T), pole["upper_r"], pole["upper_r"] - 0.003, 20, True)
    collar_r = pole["lower_r"] + 0.008
    black.frustum((0.0, 0.0, lower_top - 0.07), (0.0, 0.0, lower_top), collar_r, collar_r, 20, True)
    knob = 0.022 if tls else 0.016
    black.frustum((collar_r - 0.002, 0.0, lower_top - 0.035), (collar_r + 0.024, 0.0, lower_top - 0.035), knob, knob, 20, True)
    if tls:
        black.box(collar_r - 0.004, collar_r + 0.018, -0.012, 0.012, lower_top - 0.115, lower_top - 0.07)
    elif kind == "sp":
        chrome.frustum((0.0, -collar_r - 0.02, lower_top - 0.1), (0.0, collar_r + 0.02, lower_top - 0.1), 0.003, 0.003, 8, True)


def stand_mesh(top: float, pole: str | None = None, with_plate: bool = True, with_pole: bool = True) -> trimesh.Trimesh:
    return to_mesh(stand_parts(top, pole, with_plate, with_pole))


def pole_parts(z1: float, top: float):
    """Sztyca w gnieździe na wierzchu subwoofera (u438) od ``z1`` do ``top`` [m w układzie elementu] — jak ``poleMeshes`` w CRM."""
    base = max(0.0, float(z1) if math.isfinite(z1) else 0.0)
    T = max(base + 0.1, min(base + 4.0, float(top) if math.isfinite(top) else base + 1.0))
    g = GRAVITY
    parts = _Pieces()
    _gravity_pole(parts.of(g["plastic"], "pole"), parts.of(g["chrome"], "pole"), parts.of(g["tube"], "pole"), base, T, gravity_pole_for(T - base))
    return parts.done()


def pole_mesh(z1: float, top: float) -> trimesh.Trimesh:
    return to_mesh(pole_parts(z1, top))


# --- stanowisko DJ „na jednej nodze” (u450) ---------------------------------------------------------------------------------------

# Jak ``DJ_BOOTH`` w CRM: blat-skrzynia ze sklejki z czarnym wierzchem, w nim zawsze — zagłębione, wierzchem równo z blatem — 2 × Reloop
# RP-8000 MK2 (458 × 354 × 144,6 mm, talerz Ø 332 mm; dane producenta) po bokach Pioneer DJM-900NXS (331 × 409 × 108 mm z karty) i Pioneer
# DDJ-XP2 (333 × 235 × 42 mm z karty) na skośnej podstawce z plexi z tyłu blatu (od widowni); kolumna i płyta podstawy. Blat z karty
# (szerokość × głębokość, wysokość — do wierzchu); grubość blatu, kolumna, podstawa i podstawka — z proporcji na zdjęciach karty.
# x — do widowni (DJ stoi od −x), y — w lewo, z — w górę.
DJ_BOOTH = {
    "top": 0.11, "edge": 0.012, "frame": 0.035, "gap": 0.008, "lift": 0.003, "column": 0.245, "column_depth": 0.6,
    "base": {"w": 0.6, "d": 0.8, "t": 0.025},
    "rp8000": {"w": 0.458, "d": 0.354, "body": 0.11, "platter": 0.332, "platter_h": 0.014, "mat": 0.3, "platter_left": 0.186,
               "pivot": (0.09, -0.195), "arm_h": 0.035, "rest": (0.04, -0.19)},
    "djm900": {"w": 0.331, "d": 0.409, "h": 0.108},
    "xp2": {"w": 0.333, "d": 0.235, "h": 0.042},
    "stand": {"depth": 0.22, "front": 0.1, "back": 0.19, "t": 0.008},
    "colors": {"ply": "#c9a77c", "top": "#151515", "column": "#121212", "base": "#121212", "deck": "#1c1d20", "platter": "#b8bbc0",
               "mat": "#2a2a2e", "arm": "#9a9da2", "mixer": "#232427", "xp2": "#19191b", "plexi": "#d6e6ee"},
    "plexi_opacity": 0.35,
}


def dj_booth_look(entry) -> str | None:
    """Stanowisko DJ z gotową bryłą (u450, jak ``djBoothLook`` w CRM): „na jednej nodze” — marka, model albo nazwa karty; stół
    Gravity FDJT 01 (u560, ``dj_desk.py``) — „FDJT 01” / „GFDJT01”."""
    if entry is None:
        return None
    text = f"{getattr(entry, 'brand', None) or ''} {getattr(entry, 'model', None) or ''} {getattr(entry, 'name', None) or ''}"
    if re.search(r"ONE[\s-]*LEG|JEDNEJ\s+NODZE", text, re.IGNORECASE):
        return "one-leg"
    return "gravity" if re.search(r"G?FDJT[\s-]*0?1", text, re.IGNORECASE) else None


def _slab_y(piece: _Piece, profile, y0: float, y1: float) -> None:
    """Płyta z wielokąta wypukłego w płaszczyźnie x–z, od y0 do y1 (bok podstawki z plexi)."""
    n = len(profile)
    cx = sum(p[0] for p in profile) / n
    cz = sum(p[1] for p in profile) / n
    for i in range(n):
        ax, az = profile[i]
        bx, bz = profile[(i + 1) % n]
        mx, mz = (ax + bx) / 2 - cx, (az + bz) / 2 - cz
        nx, nz = bz - az, -(bx - ax)
        if nx * mx + nz * mz < 0:
            nx, nz = -nx, -nz
        piece.flat([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], _unit((nx, 0.0, nz)))
    piece.flat([(x, y0, z) for x, z in profile], (0.0, -1.0, 0.0))
    piece.flat([(x, y1, z) for x, z in profile], (0.0, 1.0, 0.0))


def rp8000_parts(parts: _Pieces, xf: float, yc: float, top: float) -> None:
    """Gramofon Reloop RP-8000 MK2 (u450, jak ``rp8000Parts`` w CRM) przodem do DJ-a (−x): korpus od ``xf`` w głąb, środek szerokości
    ``yc``, wierzch korpusu na ``top``; talerz po lewej (od DJ-a) stronie, ramię z prawej z tyłu, przeciwwaga za osią. Też na stole
    Gravity FDJT 01 (u560)."""
    C, T = DJ_BOOTH["colors"], DJ_BOOTH["rp8000"]
    parts.of(C["deck"]).box(xf, xf + T["d"], yc - T["w"] / 2, yc + T["w"] / 2, top - T["body"], top)
    px, py = xf + T["d"] / 2, yc + T["w"] / 2 - T["platter_left"]
    ph = T["platter_h"]
    parts.of(C["platter"]).frustum((px, py, top), (px, py, top + ph), T["platter"] / 2, T["platter"] / 2, 48)
    parts.of(C["mat"]).frustum((px, py, top + ph), (px, py, top + ph + 0.003), T["mat"] / 2, T["mat"] / 2, 48)
    arm = parts.of(C["arm"])
    ax, ay = px + T["pivot"][0], py + T["pivot"][1]
    ah = top + T["arm_h"]
    arm.frustum((ax, ay, top), (ax, ay, ah), 0.028, 0.024, 24)
    arm.beam((ax, ay, ah), (xf + T["rest"][0], yc + T["rest"][1], ah), 0.004, 0.004, (0.0, 1.0, 0.0))
    arm.frustum((ax + 0.02, ay, ah), (ax + 0.07, ay, ah), 0.017, 0.017, 20)


def dj_booth_parts(w: float, d: float, h: float):
    """Części stanowiska „na jednej nodze” (u450, jak ``djBoothMeshes`` w CRM): blat w × d, wierzch na wysokości h; środek podstawy
    w (0, 0, 0). Plexi z kryciem ``plexi_opacity`` (kolor ``#rrggbbaa``)."""
    B = DJ_BOOTH
    C = B["colors"]
    plexi_color = C["plexi"] + f"{round(B['plexi_opacity'] * 255):02x}"
    parts = _Pieces()
    parts.of(C["ply"]).box(-d / 2, d / 2, -w / 2, w / 2, h - B["top"], h - 0.004)
    e = B["edge"]
    parts.of(C["top"]).box(-d / 2 + e, d / 2 - e, -w / 2 + e, w / 2 - e, h - 0.004, h)
    cw = B["column"] * w
    cd = cw * B["column_depth"]
    parts.of(C["column"]).box(-cd / 2, cd / 2, -cw / 2, cw / 2, B["base"]["t"], h - B["top"])
    bw = B["base"]["w"] * w
    bd = max(cd + 0.1, B["base"]["d"] * d)
    parts.of(C["base"]).box(-bd / 2, bd / 2, -bw / 2, bw / 2, 0.0, B["base"]["t"])
    top = h + B["lift"]
    xf = -d / 2 + B["frame"]
    M, T = B["djm900"], B["rp8000"]
    parts.of(C["mixer"]).box(xf, xf + M["d"], -M["w"] / 2, M["w"] / 2, top - M["h"], top)
    for side in (1.0, -1.0):
        rp8000_parts(parts, xf, side * (M["w"] / 2 + B["gap"] + T["w"] / 2), top)
    S, X = B["stand"], B["xp2"]
    x1 = d / 2 - B["frame"]
    x0 = x1 - S["depth"]
    hw = X["w"] / 2 + 0.012
    plexi = parts.of(plexi_color)
    for side in (1.0, -1.0):
        _slab_y(plexi, [(x0, h), (x1, h), (x1, h + S["back"]), (x0, h + S["front"])], side * hw - S["t"] / 2, side * hw + S["t"] / 2)
    length = math.hypot(x1 - x0, S["back"] - S["front"])
    ux, uz = (x1 - x0) / length, (S["back"] - S["front"]) / length
    plexi.beam((x0, 0.0, h + S["front"] + S["t"] / 2), (x1, 0.0, h + S["back"] + S["t"] / 2), hw + S["t"] / 2, S["t"] / 2, (0.0, 1.0, 0.0))
    off = S["t"] / 2 + X["h"] / 2
    cx = (x0 + x1) / 2 - uz * off
    cz = h + (S["front"] + S["back"]) / 2 + S["t"] / 2 + ux * off
    parts.of(C["xp2"]).beam((cx - ux * X["d"] / 2, 0.0, cz - uz * X["d"] / 2), (cx + ux * X["d"] / 2, 0.0, cz + uz * X["d"] / 2),
                            X["w"] / 2, X["h"] / 2, (0.0, 1.0, 0.0))
    return parts.done()


def dj_booth_mesh(w: float, d: float, h: float) -> trimesh.Trimesh:
    return to_mesh(dj_booth_parts(w, d, h))


# --- kula lustrzana (u452) -------------------------------------------------------------------------------------------------------

# Jak ``MIRROR_BALL`` w CRM: kula z płaskich lusterek w pasach równoleżnikowych (cztery odcienie srebra, ciemna fuga pod spodem), pręt
# i silnik z magazynu — do kul mniejszych niż 40 cm Varytec Mirror Ball Motor 20 kg (19 × 19 × 13,3 cm z karty), od 40 cm Stairville
# MBM40D (28,5 × 23,5 × 19 cm z karty); bez silnika — ucho. Punkt zawieszenia (wierzch silnika) w (0, 0, 0), kula pod nim. Łańcuch
# (u555, jak ``MIRROR_BALL.chain``): kula niżej pod silnikiem o długość łańcucha, 0–5 m — ogniwa 32 × 14 mm z drutu 4 mm na przemian
# obrócone o 90°, krótszy niż ogniwo — dłuższy pręt.
MIRROR_BALL = {
    "rod": 0.05, "rod_radius": 0.005, "eye": 0.04, "max_bands": 36, "min_tile": 0.012, "grout": 0.985, "gap": 0.08,
    "motors": {"small": {"label": "Varytec Mirror Ball Motor 20 kg", "w": 0.19, "d": 0.19, "h": 0.133},
               "large": {"label": "Stairville MBM40D", "w": 0.285, "d": 0.235, "h": 0.19}},
    "large_from": 0.4,
    "chain": {"max": 5.0, "link": 0.032, "width": 0.014, "wire": 0.004, "pitch": 0.024},
    "colors": {"tiles": ["#eef1f5", "#d3d8df", "#aab1bb", "#c2c8d0"], "grout": "#3a3d42", "rod": "#8a8f96", "motor": "#1c1c1f",
               "chain": "#9aa0a7"},
}


def mirror_tile_shade(band: int, k: int) -> int:
    """Odcień lusterka 0–3 (jak ``mirrorTileShade`` w CRM): skrót liczb całkowitych 32-bitowy."""
    h = (band * 374761393 + k * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h ^= h >> 16
    return h % 4


def mirror_ball_tiles(d: float):
    """Lusterka kuli (jak ``mirrorBallTiles`` w CRM): (normalna, lat, lon, dlat, dlon, pas, numer) od bieguna do bieguna."""
    tile = max(MIRROR_BALL["min_tile"], d / 30)
    bands = max(8, min(MIRROR_BALL["max_bands"], round(math.pi * d / 2 / tile)))
    out = []
    dlat = math.pi / bands
    for j in range(bands):
        lat = -math.pi / 2 + (j + 0.5) * dlat
        count = max(4, round(2 * bands * math.cos(lat)))
        dlon = 2 * math.pi / count
        shift = dlon / 2 if j % 2 else 0.0
        for k in range(count):
            lon = shift + k * dlon
            n = (math.cos(lat) * math.cos(lon), math.cos(lat) * math.sin(lon), math.sin(lat))
            out.append((n, lat, lon, dlat, dlon, j, k))
    return out


def mirror_ball_height(d: float, motor: str | None, chain: float = 0.0) -> float:
    """Od spodu kuli do punktu zawieszenia (z łańcuchem — u555)."""
    return d + (MIRROR_BALL["rod"] + MIRROR_BALL["motors"][motor]["h"] if motor else MIRROR_BALL["eye"]) + chain


def mirror_ball_parts(d: float, motor: str | None, chain: float = 0.0):
    """Części kuli lustrzanej (u452, jak ``mirrorBallMeshes`` w CRM): średnica ``d``, silnik ``small`` / ``large`` / ``None``,
    łańcuch ``chain`` [m] między silnikiem (albo punktem zawieszenia) a kulą (u555)."""
    B = MIRROR_BALL
    if motor is not None and motor not in B["motors"]:
        raise ValueError("motor musi być 'small', 'large' albo brak.")
    if not 0 <= chain <= B["chain"]["max"]:
        raise ValueError(f"łańcuch kuli od 0 do {B['chain']['max']:g} m.")
    parts = _Pieces()
    r = d / 2
    # Spód silnika (bez silnika — punkt zawieszenia): stąd łańcuch w dół, pod nim pręt (ucho) i kula.
    hang = B["motors"][motor]["h"] if motor else 0.0
    top = (B["rod"] + B["motors"][motor]["h"] if motor else B["eye"]) + chain
    cz = -top - r

    def at(lat: float, lon: float, radius: float):
        return (radius * math.cos(lat) * math.cos(lon), radius * math.cos(lat) * math.sin(lon), cz + radius * math.sin(lat))

    tiles = mirror_ball_tiles(d)
    grout = parts.of(B["colors"]["grout"])
    g = r * B["grout"]
    for n, lat, lon, dlat, dlon, _j, _k in tiles:
        a, b = lat - dlat / 2, lat + dlat / 2
        grout.flat([at(a, lon - dlon / 2, g), at(a, lon + dlon / 2, g), at(b, lon + dlon / 2, g), at(b, lon - dlon / 2, g)], n)
    keep = 1 - B["gap"]
    for n, lat, lon, dlat, dlon, j, k in tiles:
        a, b = lat - dlat / 2 * keep, lat + dlat / 2 * keep
        w = dlon / 2 * keep
        parts.of(B["colors"]["tiles"][mirror_tile_shade(j, k)]).flat([at(a, lon - w, r), at(a, lon + w, r), at(b, lon + w, r), at(b, lon - w, r)], n)
    # Pręt (albo ucho) nad kulą, silnik i łańcuch między nimi (krótszy niż ogniwo — pręt do silnika).
    C = B["chain"]
    # Liczba ogniw: połówki w górę (nie do parzystej jak ``round``) — ten sam wzór co w CRM i na Macu.
    links = max(1, math.floor((chain - 2 * C["wire"]) / C["pitch"] + 0.5)) if chain >= C["link"] else 0
    rod_top = -hang - (chain if links else 0.0)
    parts.of(B["colors"]["rod"]).frustum((0.0, 0.0, cz + g), (0.0, 0.0, rod_top), B["rod_radius"], B["rod_radius"], 12)
    if motor:
        m = B["motors"][motor]
        parts.of(B["colors"]["motor"]).box(-m["d"] / 2, m["d"] / 2, -m["w"] / 2, m["w"] / 2, -m["h"], 0.0)
    if links:
        # Ogniwa zachodzą na siebie o grubość drutu z każdej strony; co drugie obrócone o 90° — łańcuch kończy się równo na pręcie.
        steel = parts.of(B["colors"]["chain"])
        pitch = (chain - 2 * C["wire"]) / links
        a, t, w = C["width"] / 2, C["wire"] / 2, C["wire"]
        for i in range(links):
            z1 = -hang - i * pitch
            z0 = z1 - pitch - 2 * w
            for u0, u1, b0, b1 in ((-a, -a + w, z0, z1), (a - w, a, z0, z1), (-a + w, a - w, z1 - w, z1), (-a + w, a - w, z0, z0 + w)):
                if i % 2:
                    steel.box(-t, t, u0, u1, b0, b1)
                else:
                    steel.box(u0, u1, -t, t, b0, b1)
    return parts.done()


def mirror_ball_mesh(d: float, motor: str | None, chain: float = 0.0) -> trimesh.Trimesh:
    return to_mesh(mirror_ball_parts(d, motor, chain))


# Schody sceniczne (u458, jak ``STAIRS`` / ``stairsMeshes`` w CRM; Alustage SM-04 — zdjęcie karty i producenta): stopnie jako moduły
# z ramy stalowej 30 × 30 mm (nogi na stopkach, rama pod stopniem i dolna), sklejka 12 mm „hexa” i listwa aluminiowa na przedniej
# krawędzi stopnia; obicie jak scena, przy której stoją (boki i przody stopni, wierzch).
STAIRS = {
    "tube": 0.03,
    "foot": 0.012,
    "foot_r": 0.012,
    "tread": 0.012,
    "nosing": 0.05,
    "nosing_t": 0.002,
    "rail": 0.03,
    "colors": {"frame": "#1b1c1f", "tread": "#2a2b2e", "nosing": "#c4c8cd", "foot": "#8d939a"},
    "cover": {"t": 0.01, "hips": 0.006, "pleat": 0.12, "pleat_w": 0.05, "pleat_t": 0.016, "top": (0.0025, 0.006)},
}
STAIRS_COVERS = ("none", "skirt", "molton", "hips")
STAIRS_TOPS = ("none", "molton", "hips")


def stairs_parts(w: float, d: float, h: float, steps: int, cover: dict | None = None):
    """Schody (u458): środek w (0, 0), spód na z = 0, najniższy stopień z przodu (+x); ``cover`` — ``{"cover", "color", "top",
    "top_color"}`` (obicie sceny) albo ``None``. Pierwsza część — rama."""
    S = STAIRS
    n = max(1, int(round(steps)))
    t, hw, run = S["tube"], w / 2, d / n
    parts = _Pieces()
    frame = parts.of(S["colors"]["frame"])
    tread = parts.of(S["colors"]["tread"])
    nosing = parts.of(S["colors"]["nosing"])
    feet = parts.of(S["colors"]["foot"])
    for k in range(n):
        xf = d / 2 - k * run
        xb = xf - run
        top = h * (k + 1) / n
        under = top - S["tread"]
        rail = under - t
        tread.box(xb, xf, -hw, hw, under, top)
        nosing.box(xf - S["nosing"], xf, -hw, hw, top, top + S["nosing_t"])
        frame.box(xf - t, xf, -hw, hw, rail, under)
        frame.box(xb, xb + t, -hw, hw, rail, under)
        frame.box(xb + t, xf - t, hw - t, hw, rail, under)
        frame.box(xb + t, xf - t, -hw, -hw + t, rail, under)
        for x0, x1 in ((xf - t, xf), (xb, xb + t)):
            for y0, y1 in ((hw - t, hw), (-hw, -hw + t)):
                frame.box(x0, x1, y0, y1, S["foot"], rail)
                cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
                feet.frustum((cx, cy, 0.0), (cx, cy, S["foot"]), S["foot_r"], S["foot_r"], 12, True)
        z0 = S["foot"] + S["rail"]
        if rail - (z0 + t) > 0.03:
            frame.box(xf - t, xf, -hw + t, hw - t, z0, z0 + t)
            frame.box(xb, xb + t, -hw + t, hw - t, z0, z0 + t)
            frame.box(xb + t, xf - t, hw - t, hw, z0, z0 + t)
            frame.box(xb + t, xf - t, -hw, -hw + t, z0, z0 + t)
    if cover:
        _stairs_cover(parts, w, d, h, n, cover)
    return parts.done()


def _stairs_cover(parts: _Pieces, w: float, d: float, h: float, n: int, cover: dict) -> None:
    C = STAIRS["cover"]
    hw, run = w / 2, d / n
    kind, top_kind = cover.get("cover", "none"), cover.get("top", "none")
    wrap = kind in ("molton", "hips")
    th = C["hips"] if kind == "hips" else C["t"]
    topped = top_kind != "none"
    lift = C["top"][1] if topped else 0.0
    o = 0.001
    for k in range(n):
        xf = d / 2 - k * run
        xb = xf - run
        top = h * (k + 1) / n
        if kind != "none":
            fab = parts.of(cover["color"])
            z1 = top + (C["top"][1] if topped else 0.002) if wrap else max(top - 0.002, 0.012)
            z0 = 0.005 if k == 0 else h * k / n + lift
            y = hw + o + th
            fab.box(xf + o, xf + o + th, -y, y, z0, z1)
            for side in (-1, 1):
                y0, y1 = (hw + o, hw + o + th) if side > 0 else (-hw - o - th, -hw - o)
                fab.box(xb, xf, y0, y1, 0.005, z1)
            if kind == "skirt":
                c = -y + C["pleat"] / 2
                while c < y - 0.02:
                    fab.box(xf + o + th, xf + o + th + C["pleat_t"], c - C["pleat_w"] / 2, c + C["pleat_w"] / 2, z0, z1)
                    c += C["pleat"]
                c = xb + C["pleat"] / 2
                while c < xf - 0.02:
                    fab.box(c - C["pleat_w"] / 2, c + C["pleat_w"] / 2, hw + o + th, hw + o + th + C["pleat_t"], 0.005, z1)
                    fab.box(c - C["pleat_w"] / 2, c + C["pleat_w"] / 2, -hw - o - th - C["pleat_t"], -hw - o - th, 0.005, z1)
                    c += C["pleat"]
        if topped:
            e = o + th if wrap else 0.0
            parts.of(cover["top_color"]).box(xb, xf + e, -hw - e, hw + e, top + C["top"][0], top + C["top"][1])


def stairs_mesh(w: float, d: float, h: float, steps: int, cover: dict | None = None) -> trimesh.Trimesh:
    return to_mesh(stairs_parts(w, d, h, steps, cover))


# Słupki z kordonem (u454, jak ``STANCHION`` w CRM; karta „Kordon Słupek Hotelowy” bez wymiarów): wymiary typowe dla słupków
# hotelowych — podstawa Ø 32 cm, słupek Ø 5 cm, wysokość 95 cm z kulą Ø 7 cm, haki na 88 cm, kordon Ø 3,5 cm i 150 cm długości.
STANCHION = {
    "height": 0.95,
    "base": 0.32,
    "base_h": 0.035,
    "post": 0.05,
    "finial": 0.07,
    "hook": 0.88,
    "rope": 0.035,
    "rope_length": 1.5,
    "fitting": 0.05,
    "segments": 16,
    "count": (2, 12),
    "spacing": (0.5, 1.45),
    "posts": {"gold": "#b8913a", "chrome": "#c4c9cf"},
    "ropes": {"red": "#8e1b22", "gold": "#c9a54a"},
}


def stanchion_catenary(spacing: float) -> tuple[float, float, float]:
    """Kordon między słupkami (jak ``stanchionCatenary`` w CRM): rozpiętość hak–hak, parametr ``a`` krzywej łańcuchowej o długości
    kordonu i zwis (napięty — 0)."""
    span = max(0.01, spacing - STANCHION["post"])
    q = STANCHION["rope_length"] / span
    if q <= 1 + 1e-9:
        return span, 0.0, 0.0
    lo, hi = 1e-6, 30.0
    for _ in range(100):
        u = (lo + hi) / 2
        if math.sinh(u) / u < q:
            lo = u
        else:
            hi = u
    a = span / 2 / ((lo + hi) / 2)
    return span, a, a * (math.cosh(span / 2 / a) - 1)


def stanchion_parts(count: int, spacing: float, rope: str, post: str):
    """Słupki z kordonem (u454, jak ``stanchionMeshes`` w CRM): ``count`` słupków co ``spacing`` wzdłuż osi Y (środek rzędu w 0),
    podstawa na z = 0; kordony po krzywej łańcuchowej od haka do haka, okucia na końcach. Pierwsza część — słupki."""
    S = STANCHION
    if rope not in S["ropes"] or post not in S["posts"]:
        raise ValueError("rope musi być 'red' albo 'gold', post — 'gold' albo 'chrome'.")
    parts = _Pieces()
    metal = parts.of(S["posts"][post])
    cord = parts.of(S["ropes"][rope])
    ys = [(k - (count - 1) / 2) * spacing for k in range(count)]
    fr = S["finial"] / 2
    zc = S["height"] - fr
    lats = [-math.pi / 2, -math.pi / 4, 0.0, math.pi / 4, math.pi / 2]
    for y in ys:
        metal.frustum((0.0, y, 0.0), (0.0, y, S["base_h"]), S["base"] / 2, 0.8 * (S["base"] / 2), 32, True)
        metal.frustum((0.0, y, S["base_h"]), (0.0, y, zc - 0.7 * fr), S["post"] / 2, S["post"] / 2, 16, False)
        for i in range(len(lats) - 1):
            metal.frustum((0.0, y, zc + fr * math.sin(lats[i])), (0.0, y, zc + fr * math.sin(lats[i + 1])),
                          fr * math.cos(lats[i]), fr * math.cos(lats[i + 1]), 16, False)
    _span, a, sag = stanchion_catenary(spacing)
    n = S["segments"]
    for k in range(len(ys) - 1):
        y0 = ys[k] + S["post"] / 2
        y1 = ys[k + 1] - S["post"] / 2
        yc = (y0 + y1) / 2

        def at(t: float, y0=y0, y1=y1, yc=yc):
            if not sag:
                return (0.0, y0 + (y1 - y0) * t, S["hook"])
            w = (t - 0.5) * S["rope_length"] / a
            return (0.0, yc + a * math.asinh(w), S["hook"] - sag + a * (math.sqrt(1 + w * w) - 1))

        for i in range(n):
            cord.frustum(at(i / n), at((i + 1) / n), S["rope"] / 2, S["rope"] / 2, 12, False)
        for end, nxt in ((at(0.0), at(1 / n)), (at(1.0), at(1 - 1 / n))):
            d = _sub(nxt, end)
            length = math.sqrt(_dot(d, d))
            tip = _add(end, _scale(d, S["fitting"] / length))
            metal.frustum(end, tip, 0.6 * S["rope"], 0.6 * S["rope"], 12, True)
    return parts.done()


def stanchion_mesh(count: int, spacing: float, rope: str, post: str) -> trimesh.Trimesh:
    return to_mesh(stanchion_parts(count, spacing, rope, post))


# --- telewizory (u460) ---------------------------------------------------------------------------

# Telewizor (u460, jak ``TV`` w CRM): ekran 16:9 z przekątnej w calach (z CRM — z karty albo spoza magazynu), obudowa z wymiarów
# karty (korpus — głębokość 1–15 cm, szerokość większa od wysokości; wymiary kartonu pomijane) albo z przekątnej: ramka 12 mm po
# bokach i u góry, 22 mm u dołu, głębokość 7 cm (Toshiba 65": korpus 1462 × 843 × 74 mm, ekran 1439 × 809 mm); szyba 2 mm za czołem
# ramki, płyta panelu 3 cm, z tyłu obudowa elektroniki. Sony FW-85BZ40L — gotowy model z pliku producenta (``LIBRARY``).
TV = {
    "inches": (10.0, 120.0),
    "bezel": 0.012,
    "chin": 0.022,
    "depth": 0.07,
    "panel": 0.03,
    "recess": 0.002,
    "glass": 0.001,
    "card_depth": 0.15,
    "housing": {"w": 0.72, "z0": 0.1, "z1": 0.72},
    "height": (0.3, 5.0),
    "wall": 0.03,
    "bracket": {"w": 0.6, "h": 0.4},
    "feet": {"h": 0.07, "d": 0.26, "w": 0.07, "plate": 0.012, "neck": 0.03, "inset": 0.18},
    "caster": {"r": 0.0375, "w": 0.024, "fork": 0.04, "inset": 0.045},
    # Pochył (u578): przód w dół +, w górę − [°] — na stojaku, ścianie i kratownicy (na nóżkach — bez pochyłu); zawias pochyłu —
    # klocek od płyty uchwytu do osi pochyłu (szerokość, wysokość).
    "tilt": (-10.0, 20.0),
    "hinge": {"w": 0.03, "h": 0.04},
    # Uchwyt na kratownicę (u578, jak ``TV.truss`` w CRM) — zamontowany na telewizorze, bez karty w magazynie (typowe wymiary): dwa
    # półzłącza 48–51 mm na rurze Ø50 (pierścień 6 mm, szerokość 30 mm, korpus 30 mm w przód od osi rury, wysokość 35 mm), ramiona
    # z płaskownika 40 × 8 mm do zawiasu w środku ekranu, szyny VESA (rozstaw 400 mm — Toshiba 65UA2063DG 400 × 200, Sony
    # FW-85BZ40L 400 × 400). Środek ekranu pod osią rury 0–3 m, domyślnie wierzch telewizora 5 cm pod rurą (co 1 cm).
    "truss": {
        "coupler": {"ring": 0.006, "w": 0.03, "front": 0.03, "h": 0.035},
        "arm": {"w": 0.04, "t": 0.008},
        "rails": {"h": 0.5, "spacing": 0.4, "w": 0.03, "t": 0.012},
        "drop": {"min": 0.0, "max": 3.0, "gap": 0.05},
    },
    "colors": {"frame": "#17181b", "glass": "#0a0b0d", "back": "#232428", "stand": "#1d1e21", "wheel": "#0f1012",
               "foot": "#2b2c30", "coupler": "#b9bcc2"},
}

# Stojaki z magazynu (u460, jak ``TV_STANDS`` w CRM): North Bayou AVA1500-60-1P — 32–65", środek uchwytu 1120–1520 mm nad podłogą,
# podstawa 848 × 577 mm, VESA do 600 × 400; Neomounts PLASMA-M1950E — 60–100", środek uchwytu (VESA) 134–166 cm, podstawa
# 122 × 71 cm (karta magazynu), VESA do 1000 × 600, półka na 72,5 / 77,5 / 82,5 cm. Kolumny, półka i belka — z rysunku i zdjęć
# producenta, w przybliżeniu.
TV_STANDS = {
    "ava1500": {
        "label": "North Bayou AVA1500-60-1P", "inches": (32, 65), "height": (1.12, 1.52),
        "base": {"w": 0.848, "d": 0.577}, "foot": {"w": 0.07, "z0": 0.1, "z1": 0.17}, "deck": {"d": 0.12, "z0": 0.17, "z1": 0.25},
        "pole": {"spacing": 0.16, "round": True, "lower": (0.038, 0.038), "upper": (0.03, 0.03), "joint": 0.96},
        "shelf": {"w": 0.5, "d": 0.3, "z": 0.74, "t": 0.006, "x0": -0.08},
        "plate": {"w": 0.58, "h": 0.17, "t": 0.02},
        "rails": {"h": 0.46, "spacing": 0.4, "w": 0.03, "t": 0.012},
    },
    "m1950e": {
        "label": "Neomounts PLASMA-M1950E", "inches": (60, 100), "height": (1.34, 1.66),
        "base": {"w": 1.22, "d": 0.71}, "foot": {"w": 0.08, "z0": 0.1, "z1": 0.135}, "deck": {"d": 0.42, "z0": 0.11, "z1": 0.125},
        "pole": {"spacing": 0.5, "round": False, "lower": (0.08, 0.04), "upper": (0.07, 0.035), "joint": 1.1},
        "shelf": {"w": 0.38, "d": 0.26, "z": 0.775, "t": 0.005, "x0": -0.03},
        "plate": {"w": 1.04, "h": 0.12, "t": 0.025},
        "rails": {"h": 0.62, "spacing": 0.4, "w": 0.035, "t": 0.012},
    },
}
TV_MOUNTS = ("stand", "feet", "wall", "truss")
_TV_UNIT = 0.0254 / math.sqrt(337)


def tv_screen_size(inches: float) -> tuple[float, float]:
    """Szerokość i wysokość ekranu 16:9 o przekątnej ``inches`` [m]."""
    return inches * _TV_UNIT * 16, inches * _TV_UNIT * 9


def _tv_card_body(size) -> bool:
    return bool(size) and 0.01 <= size["d"] <= TV["card_depth"] and size["w"] > size["h"] and size["h"] >= 0.1


def tv_body(inches: float, size, library: str | None) -> dict:
    """Obudowa i szyba (jak ``tvBody`` w CRM): przekątna, obudowa ``w``, ``h``, ``d``, szyba ``sw``, ``sh`` ze środkiem względem
    środka obudowy (``sy`` w lewo, ``dz`` w górę), czoło szyby od środka obudowy (``glass_x``); ``model`` — gotowy model z pliku."""
    if library:
        s, g = LIBRARY[library]["size"], LIBRARY[library]["screen"]
        return {"inches": inches, "w": s["w"], "h": s["h"], "d": s["d"], "sw": g["y1"] - g["y0"], "sh": g["z1"] - g["z0"],
                "sy": (g["y0"] + g["y1"]) / 2, "dz": (g["z0"] + g["z1"]) / 2, "glass_x": g["x"], "model": True}
    screen_w, _screen_h = tv_screen_size(inches)
    if _tv_card_body(size):
        sw = min(screen_w, size["w"] - 0.004)
        sh = sw * 9 / 16
        if sh > size["h"] - 0.004:
            sh = size["h"] - 0.004
            sw = sh * 16 / 9
        side = (size["w"] - sw) / 2
        top = min(side, (size["h"] - sh) / 2)
        bottom = size["h"] - sh - top
        return {"inches": inches, "w": size["w"], "h": size["h"], "d": size["d"], "sw": sw, "sh": sh, "sy": 0.0,
                "dz": (bottom - top) / 2, "glass_x": size["d"] / 2 - TV["recess"], "model": False}
    sw, sh = tv_screen_size(inches)
    return {"inches": inches, "w": sw + 2 * TV["bezel"], "h": sh + TV["bezel"] + TV["chin"], "d": TV["depth"], "sw": sw, "sh": sh,
            "sy": 0.0, "dz": (TV["chin"] - TV["bezel"]) / 2, "glass_x": TV["depth"] / 2 - TV["recess"], "model": False}


def tv_stand_range(S) -> tuple[float, float]:
    """Wysokość środka ekranu na stojaku (u467, jak ``tvStandRange`` w CRM): dowolna — od najniżej opuszczonej belki uchwytu
    (wysuwane kolumny całe w dolnych, belka 2 cm nad złączem) do 5 m; zakres z karty producenta zostaje tylko jako opis."""
    return round(S["pole"]["joint"] + S["plate"]["h"] / 2 + 0.02, 3), TV["height"][1]


def tv_stand_shelf(S, center: float, h: float) -> float | None:
    """Półka stojaka (u467, jak ``tvStandShelf`` w CRM): 5 cm pod spodem telewizora, nie wyżej niż na karcie; ``None`` — nie
    mieści się nad podstawą."""
    top = min(S["shelf"]["z"], center - h / 2 - 0.05)
    return top if top - S["shelf"]["t"] >= S["deck"]["z1"] + 0.1 else None


def tv_truss_drop(h: float) -> float:
    """Domyślny środek ekranu pod osią rury kratownicy (u578, jak ``tvTrussDrop`` w CRM): wierzch telewizora 5 cm pod rurą, co 1 cm."""
    return math.floor((TRUSS["chord"] + h / 2 + TV["truss"]["drop"]["gap"]) * 100 + 0.5) / 100


def _tv_face(mount: str, stand: str) -> float:
    """Płaszczyzna uchwytu (u578, jak ``tvFace`` w CRM): przód płyty stojaka, płyty ściennej albo ramion uchwytu na kratownicę."""
    if mount == "stand":
        return TV_STANDS[stand]["pole"]["upper"][1] / 2 + TV_STANDS[stand]["plate"]["t"]
    if mount == "truss":
        return TRUSS["chord"] + TV["truss"]["coupler"]["front"] + TV["truss"]["arm"]["t"]
    return TV["wall"]


def tv_rails(spec: dict) -> dict | None:
    """Szyny VESA na tyle telewizora (jak ``tvRails`` w CRM): pół długości, rozstaw od osi (``s``), szerokość, grubość; ``None`` —
    bez szyn (ściana, nóżki)."""
    mount = spec["mount"]
    r = TV_STANDS[spec["stand"]]["rails"] if mount == "stand" else TV["truss"]["rails"] if mount == "truss" else None
    if r is None:
        return None
    return {"half": min(r["h"], spec["h"] - 0.04) / 2, "s": min(r["spacing"], spec["w"] - 0.1) / 2, "w": r["w"], "t": r["t"]}


def tv_tilt_shift(tilt: float, h: float, rails: float, t: float) -> float:
    """Odsunięcie osi pochyłu od płyty uchwytu (u578, jak ``tvTiltShift`` w CRM): pochylony telewizor (obudowa ``h``) i szyny
    (``rails`` — długość, ``t`` — grubość) nie wchodzą za płytę uchwytu."""
    if not tilt:
        return 0.0
    a = abs(tilt) * math.pi / 180
    return max(0.0, rails / 2 * math.sin(a), h / 2 * math.sin(a) - t * math.cos(a))


def tv_spec(inches: float, size, library: str | None, mount: str, stand: str, height: float, tilt: float = 0.0,
            drop: float | None = None) -> dict:
    """Telewizor w elemencie (jak ``tvSpec`` w CRM): obudowa, ustawienie, stojak, środek obudowy nad podstawą (``center``)
    i w przód od punktu elementu (``x``) — przed pochyleniem; wysokość na stojaku — od najniższej belki uchwytu do 5 m
    (``tv_stand_range``). Na kratownicy (u578) punkt elementu to spód rury, środek ekranu ``drop`` pod osią rury (``None`` —
    ``tv_truss_drop``). Pochył (u578, ``tilt`` [°], przód w dół +) — wokół osi poprzecznej w (``px``, ``pz``): tył szyn (bez szyn —
    tył telewizora) na wysokości środka, odsunięty od płyty uchwytu o ``tv_tilt_shift``."""
    if mount not in TV_MOUNTS:
        raise ValueError("mount musi być 'stand', 'feet', 'wall' albo 'truss'.")
    if stand not in TV_STANDS:
        raise ValueError("stand musi być 'ava1500' albo 'm1950e'.")
    body = tv_body(inches, size, library)
    if mount == "feet":
        center = TV["feet"]["h"] + body["h"] / 2
        return {**body, "mount": mount, "stand": stand, "center": center, "x": 0.0, "tilt": 0.0, "px": -body["d"] / 2,
                "pz": center, "drop": 0.0}
    out_drop = 0.0
    if mount == "stand":
        low, high = tv_stand_range(TV_STANDS[stand])
        center = min(high, max(low, height))
    elif mount == "wall":
        center = max(body["h"] / 2, min(TV["height"][1], max(TV["height"][0], height)))
    else:
        D = TV["truss"]["drop"]
        out_drop = tv_truss_drop(body["h"]) if drop is None else min(D["max"], max(D["min"], drop))
        center = TRUSS["chord"] - out_drop
    face = _tv_face(mount, stand)
    rails = tv_rails({"mount": mount, "stand": stand, "w": body["w"], "h": body["h"]})
    t = rails["t"] if rails else 0.0
    a = min(TV["tilt"][1], max(TV["tilt"][0], tilt))
    shift = tv_tilt_shift(a, body["h"], 2 * rails["half"] if rails else 0.0, t)
    return {**body, "mount": mount, "stand": stand, "center": center, "x": face + shift + t + body["d"] / 2, "tilt": a,
            "px": face + shift, "pz": center, "drop": out_drop}


def tv_tilt_matrix(spec: dict) -> np.ndarray:
    """Pochył telewizora (u578) jako macierz 4 × 4 w układzie elementu: obrót wokół osi poprzecznej przez (``px``, ``pz``), przód
    w dół + (jak ``item_matrix``) — gotowy model Sony i grafika na szybie."""
    m = np.eye(4)
    if not spec["tilt"]:
        return m
    a = math.radians(spec["tilt"])
    c, s = math.cos(a), math.sin(a)
    m[:3, :3] = [[c, 0, s], [0, 1, 0], [-s, 0, c]]
    m[:3, 3] = (spec["px"] - c * spec["px"] - s * spec["pz"], 0.0, spec["pz"] + s * spec["px"] - c * spec["pz"])
    return m


def tv_screen_rect(spec: dict) -> tuple[float, float, float, float, float]:
    """Szyba w układzie elementu (jak ``tvScreenRect`` w CRM, przed pochyleniem — ``tv_tilt_matrix``): czoło, od lewej do prawej
    widza, spód i wierzch nad podstawą."""
    return (spec["x"] + spec["glass_x"], spec["sy"] - spec["sw"] / 2, spec["sy"] + spec["sw"] / 2,
            spec["center"] + spec["dz"] - spec["sh"] / 2, spec["center"] + spec["dz"] + spec["sh"] / 2)


def tv_body_parts(spec: dict):
    """Obudowa telewizora bez gotowego modelu (jak początek ``tvMeshes`` w CRM): płyta panelu, ramka wokół szyby, szyba
    i obudowa elektroniki z tyłu; podstawa elementu na z = 0, środek obudowy w (``x``, 0, ``center``), pochylona (u578) wokół osi
    pochyłu."""
    T = TV
    parts = _Pieces()
    frame = parts.of(T["colors"]["frame"])
    glass = parts.of(T["colors"]["glass"])
    back = parts.of(T["colors"]["back"])
    X, Z = spec["x"], spec["center"]
    w, h, d = spec["w"], spec["h"], spec["d"]
    hw = w / 2
    xf = X + d / 2
    tp = min(d, T["panel"])
    xg = xf - T["recess"]
    xb = xg - T["glass"]
    zb, zt = Z - h / 2, Z + h / 2
    ys0, ys1 = spec["sy"] - spec["sw"] / 2, spec["sy"] + spec["sw"] / 2
    zs0, zs1 = Z + spec["dz"] - spec["sh"] / 2, Z + spec["dz"] + spec["sh"] / 2
    frame.box(xf - tp, xb, -hw, hw, zb, zt)
    frame.box(xb, xf, -hw, hw, zs1, zt)
    frame.box(xb, xf, -hw, hw, zb, zs0)
    frame.box(xb, xf, -hw, ys0, zs0, zs1)
    frame.box(xb, xf, ys1, hw, zs0, zs1)
    glass.box(xb, xg, ys0, ys1, zs0, zs1)
    if d - tp > 0.002:
        bw = T["housing"]["w"] * w / 2
        back.box(X - d / 2, xf - tp, -bw, bw, zb + T["housing"]["z0"] * h, zb + T["housing"]["z1"] * h)
    parts.rotate_since({}, (spec["px"], 0.0, spec["pz"]), (0.0, 1.0, 0.0), spec["tilt"] * math.pi / 180)
    return parts.done()


def tv_mount_parts(spec: dict):
    """Stojak (nogi z kółkami, belka, kolumny, półka, belka uchwytu, szyny VESA), nóżki, uchwyt ścienny albo uchwyt na
    kratownicę (u578: półzłącza na rurze, ramiona, szyny VESA) — jak ``tvMeshes`` w CRM, po obudowie; podstawa elementu na z = 0.
    Pochył (u578): szyny obrócone razem z obudową wokół osi pochyłu, zawias na klocku od płyty uchwytu."""
    T = TV
    parts = _Pieces()
    metal = parts.of(T["colors"]["stand"], "mount")
    X, Z = spec["x"], spec["center"]
    rails = tv_rails(spec)

    def hinge(face: float, s: float) -> None:
        if spec["px"] - face < 1e-6:
            return
        H = T["hinge"]
        for sy in (-1, 1):
            metal.box(face, spec["px"], sy * s - H["w"] / 2, sy * s + H["w"] / 2, Z - H["h"] / 2, Z + H["h"] / 2)

    if spec["mount"] == "stand":
        S = TV_STANDS[spec["stand"]]
        C = T["caster"]
        wheel = parts.of(T["colors"]["wheel"], "mount")
        yc = S["base"]["w"] / 2 - S["foot"]["w"] / 2
        xc = S["base"]["d"] / 2 - C["inset"]
        for sy in (-1, 1):
            metal.box(-S["base"]["d"] / 2, S["base"]["d"] / 2, sy * yc - S["foot"]["w"] / 2, sy * yc + S["foot"]["w"] / 2,
                      S["foot"]["z0"], S["foot"]["z1"])
            for sx in (-1, 1):
                wheel.frustum((sx * xc, sy * yc - C["w"] / 2, C["r"]), (sx * xc, sy * yc + C["w"] / 2, C["r"]), C["r"], C["r"], 16, True)
                metal.box(sx * xc - C["fork"] / 2, sx * xc + C["fork"] / 2, sy * yc - C["w"] / 2 - 0.004, sy * yc + C["w"] / 2 + 0.004,
                          C["r"], S["foot"]["z0"])
        metal.box(-S["deck"]["d"] / 2, S["deck"]["d"] / 2, -yc, yc, S["deck"]["z0"], S["deck"]["z1"])
        top = Z + S["plate"]["h"] / 2
        pole = S["pole"]

        def tube(size, y, z0, z1):
            if pole["round"]:
                metal.frustum((0.0, y, z0), (0.0, y, z1), size[0] / 2, size[0] / 2, 16, True)
            else:
                metal.box(-size[1] / 2, size[1] / 2, y - size[0] / 2, y + size[0] / 2, z0, z1)

        for sy in (-1, 1):
            tube(pole["lower"], sy * pole["spacing"] / 2, S["deck"]["z1"], pole["joint"])
            tube(pole["upper"], sy * pole["spacing"] / 2, pole["joint"], top)
        sh = S["shelf"]
        shelf = tv_stand_shelf(S, Z, spec["h"])
        if shelf is not None:
            metal.box(sh["x0"], sh["x0"] + sh["d"], -sh["w"] / 2, sh["w"] / 2, shelf - sh["t"], shelf)
        xp = pole["upper"][1] / 2
        pl = S["plate"]
        metal.box(xp, xp + pl["t"], -pl["w"] / 2, pl["w"] / 2, Z - pl["h"] / 2, Z + pl["h"] / 2)
        hinge(xp + pl["t"], rails["s"])
    elif spec["mount"] == "feet":
        F = T["feet"]
        foot = parts.of(T["colors"]["foot"], "mount")
        yf = spec["w"] * (0.5 - F["inset"])
        for sy in (-1, 1):
            foot.box(X - F["d"] / 2, X + F["d"] / 2, sy * yf - F["w"] / 2, sy * yf + F["w"] / 2, 0.0, F["plate"])
            foot.box(X - F["neck"] / 2, X + F["neck"] / 2, sy * yf - F["neck"] / 2, sy * yf + F["neck"] / 2, F["plate"], F["h"] + 0.02)
    elif spec["mount"] == "truss":
        # Uchwyt na kratownicę (u578): półzłącza na rurze (oś rury w x = 0, z = promień rury nad punktem elementu — spodem rury),
        # korpus półzłącza w przód, ramiona z płaskownika od półzłączy do zawiasu na wysokości środka ekranu.
        U = T["truss"]
        C = U["coupler"]
        R = TRUSS["chord"]
        clamp = parts.of(T["colors"]["coupler"], "mount")
        xa = R + C["front"]
        for sy in (-1, 1):
            y = sy * rails["s"]
            clamp.frustum((0.0, y - C["w"] / 2, R), (0.0, y + C["w"] / 2, R), R + C["ring"], R + C["ring"], 16, True)
            clamp.box(R, xa, y - C["w"] / 2, y + C["w"] / 2, R - C["h"] / 2, R + C["h"] / 2)
            metal.box(xa, xa + U["arm"]["t"], y - U["arm"]["w"] / 2, y + U["arm"]["w"] / 2, min(Z - T["hinge"]["h"] / 2, R - C["h"] / 2),
                      max(Z + T["hinge"]["h"] / 2, R + C["h"] / 2))
        hinge(xa + U["arm"]["t"], rails["s"])
    else:
        bw = min(T["bracket"]["w"], 0.5 * spec["w"]) / 2
        bh = min(T["bracket"]["h"], 0.5 * spec["h"]) / 2
        metal.box(0.0, T["wall"], -bw, bw, Z - bh, Z + bh)
        hinge(T["wall"], bw - T["hinge"]["w"] / 2)
    mark = parts.mark()
    if rails:
        for sy in (-1, 1):
            metal.box(spec["px"], spec["px"] + rails["t"], sy * rails["s"] - rails["w"] / 2, sy * rails["s"] + rails["w"] / 2,
                      Z - rails["half"], Z + rails["half"])
    parts.rotate_since(mark, (spec["px"], 0.0, spec["pz"]), (0.0, 1.0, 0.0), spec["tilt"] * math.pi / 180)
    return parts.done()


def tv_body_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(tv_body_parts(spec))


def tv_mount_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(tv_mount_parts(spec))


def to_mesh(parts) -> trimesh.Trimesh:
    """Części (kolor, wierzchołki trójkątów, normalne) → jedna siatka z kolorami ścian (GLB, USDZ, widoki — kolor części)."""
    vertices = np.concatenate([pos for _, pos, _ in parts])
    faces = np.arange(len(vertices)).reshape(-1, 3)
    colors = np.concatenate([np.tile(np.array(_rgba(color), dtype=np.uint8), (len(pos) // 3, 1)) for color, pos, _ in parts])
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=colors)
    return mesh


def truss_mesh(length: float, section: float, black: bool = True, upright: bool = False) -> trimesh.Trimesh:
    return to_mesh(truss_parts(length, section, black, upright))


def tower_box_mesh(black: bool = True) -> trimesh.Trimesh:
    return to_mesh(tower_box_parts(black))


def truss_foot_mesh(length: float, section: float, black: bool = True) -> trimesh.Trimesh:
    return to_mesh(truss_foot_parts(length, section, black))


def plate_mesh(kind: str) -> trimesh.Trimesh:
    return to_mesh(plate_parts(kind))


def truss_corner_mesh(kind: str, plane: str = "flat", black: bool = True) -> trimesh.Trimesh:
    return to_mesh(truss_corner_parts(kind, plane, black))


def lift_mesh(height: float) -> trimesh.Trimesh:
    return to_mesh(lift_parts(height))


def fixture_mesh(ftype: str, look: str, w: float, d: float, h: float, aim=None, cells=None, layout=None, portman=None,
                 leds=None, bee_eye=None, bsw=None, head=None, revue=None, matrix=None, upright=None) -> trimesh.Trimesh:
    """Urządzenie w pozycji wiszącej (jak GDTF: korpus pod punktem montażu); ``aim`` — pochylenie i obrót głowicy, ``cells`` /
    ``layout`` — komórki i układ z karty (u414), ``portman`` — lampa Portman P1 / P2 EVO (u439; P2 bez podstawy), ``leds`` —
    diody głowy ruchomej wash (u455), ``bee_eye`` — A.leda B-EYE K10 (u470), ``bsw`` — Stairville BSW-350 LED (u498),
    ``head`` — głowa ruchoma z opisu (u499), ``revue`` — Stairville RevueLED 150 Profile (u531), ``matrix`` — Cameo Matrix Panel
    3 WW (u532). ``upright`` (u533) — belka LED pionowo (``upright`` — stojąca, ``stand`` — na statywie): bryła stojąca obrócona
    o 180° wokół X jak wisząca, na miejscu po ustawieniu stojącym (``ROT_X_180`` w geometry.py)."""
    if upright in ("upright", "stand"):
        return to_mesh([(color, pos * (1.0, -1.0, -1.0), nrm * (1.0, -1.0, -1.0)) for color, pos, nrm in fixture_parts(
            ftype, look, upright, w, d, h, aim, cells, layout, portman, leds, bee_eye, bsw, head, revue, matrix)])
    return to_mesh(fixture_parts(ftype, look, "hanging", w, d, h, aim, cells, layout, portman, leds, bee_eye, bsw, head, revue, matrix))


# --- gotowe modele głośników --------------------------------------------------------------------------------------------------

DATA_DIR = Path(__file__).resolve().parent / "data"
LIBRARY = {
    "ULTRA-X40": {"label": "Meyer Sound ULTRA-X40", "file": "meyer/ULTRA-X40.glb", "kind": "speaker",
                  "size": {"w": 0.318, "d": 0.358, "h": 0.567}},
    "ART-932-A": {"label": "RCF ART 932-A", "file": "rcf/ART-932-A.glb", "kind": "speaker", "size": {"w": 0.37, "d": 0.363, "h": 0.642}},
    # u417: plik „LINE ART 3D” RCF — 557,5 × 700 × 700 mm, z nóżkami 15 mm na spodzie i prawym boku 572,5 × 715 × 700 mm
    "SUB-8004-AS": {"label": "RCF SUB 8004-AS", "file": "rcf/SUB-8004-AS.glb", "kind": "speaker",
                    "size": {"w": 0.5725, "d": 0.7, "h": 0.715}},
    # u417: plik FBX Sony, sam telewizor (bez nóżek); szyba w ramce 1882,6 × 1063 mm, 2,1 mm za czołem ramki — tam grafika
    "FW-85BZ40L": {"label": "Sony FW-85BZ40L", "file": "sony/FW-85BZ40L.glb", "kind": "prop",
                   "size": {"w": 1.8986, "d": 0.0717, "h": 1.0886},
                   "screen": {"x": 0.03373, "y0": -0.9413, "y1": 0.94129, "z0": -0.52668, "z1": 0.53632}},
    # u441: QSC K10.2, K12.2 i KS212C — bryły zbudowane z rysunków producenta (``qsc_parts``), bez pliku
    "QSC-K10.2": {"label": "QSC K10.2", "file": None, "built": True, "kind": "speaker", "size": {"w": 0.32, "d": 0.3, "h": 0.519}},
    "QSC-K12.2": {"label": "QSC K12.2", "file": None, "built": True, "kind": "speaker", "size": {"w": 0.356, "d": 0.35, "h": 0.602}},
    "QSC-KS212C": {"label": "QSC KS212C", "file": None, "built": True, "kind": "speaker", "size": {"w": 0.394, "d": 0.851, "h": 0.622}},
    # u443: KS212C na boku — ta sama bryła położona na lewym boku; nie z karty, z ułożenia elementu (``speaker_laid``)
    "QSC-KS212C-side": {"label": "QSC KS212C (na boku)", "file": None, "built": True, "kind": "speaker",
                        "size": {"w": 0.622, "d": 0.851, "h": 0.3943}},
}


def library_model(entry, kind: str = "speaker") -> str | None:
    """Gotowy model dla karty — jak ``libraryModel`` w CRM: ULTRA-X40 (model Meyer w MAPP 3D albo marka Meyer i model
    ULTRA-X40; nie zastępczy ``proxy``), ART 932-A (marka RCF i model ART 932/912 — ta sama obudowa), SUB 8004-AS (marka RCF
    i model SUB 8004), FW-85BZ40L (marka Sony i model 85BZ40L albo 85BZ30L — ta sama obudowa), od u441 QSC K10.2, K12.2
    i KS212C (marka QSC i model — ``qsc_model``); tylko dla elementu rodzaju ``kind`` (``speaker`` albo ``prop``)."""
    if entry is None:
        return None
    found = _match_library(entry)
    return found if found and LIBRARY[found]["kind"] == kind else None


def _match_library(entry) -> str | None:
    meyer = re.sub(r"\s+", "-", str((getattr(entry, "mapp", None) or {}).get("model") or "").strip().upper())
    if meyer.startswith("ULTRA-X40"):
        return "ULTRA-X40"
    text = f"{getattr(entry, 'brand', None) or ''} {getattr(entry, 'model', None) or ''} {getattr(entry, 'name', None) or ''}".upper()
    if re.search(r"MEYER", text) and re.search(r"ULTRA[\s-]*X\s*-?40", text):
        return "ULTRA-X40"
    if re.search(r"\bRCF\b", text) and re.search(r"ART[\s-]*9[13]2", text):
        return "ART-932-A"
    if re.search(r"\bRCF\b", text) and re.search(r"SUB[\s-]*8004", text):
        return "SUB-8004-AS"
    if re.search(r"\bSONY\b", text) and re.search(r"85[\s-]*BZ[34]0[\s-]*L", text):
        return "FW-85BZ40L"
    return qsc_model(text)


_LIBRARY_CACHE: dict[str, trimesh.Trimesh | None] = {}


def library_mesh(model: str) -> trimesh.Trimesh | None:
    """Model z pliku GLB w układzie skrzyni (środek w (0, 0, 0)), kolory ścian z materiałów; ``None`` — brak pliku. Głośniki QSC
    (u441) — bryła z ``qsc_parts`` (środek wysokości w z = 0, w poziomie oś gniazda sztycy w (0, 0))."""
    if model not in _LIBRARY_CACHE and LIBRARY[model].get("built"):
        _LIBRARY_CACHE[model] = to_mesh(qsc_parts(model))
    if model not in _LIBRARY_CACHE:
        path = DATA_DIR / LIBRARY[model]["file"]
        if not path.is_file():
            _LIBRARY_CACHE[model] = None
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
            _LIBRARY_CACHE[model] = out
    found = _LIBRARY_CACHE[model]
    return found.copy() if found is not None else None


# --- głośniki QSC (u441) -------------------------------------------------------------------------------------------------------
# K10.2, K12.2 i KS212C z rysunków producenta (jak ``visualizationQsc.ts`` w CRM i ``SceneStructures.qscMeshes`` na Macu — te same
# dane i kolejność części). Rysunek [mm]: x — w lewo od środka obrysu, y — od frontu do tyłu, z — od podłogi; siatka: X — w przód,
# Y — w lewo, Z — w górę [m], wysokość od środka, w poziomie (0, 0) — oś gniazda sztycy.

QSC = {
    "body": "#1c1c1c", "grille": "#303235", "cast": "#26272a", "metal": "#2e3033", "rubber": "#111112", "hole": "#070707",
    "badge": "#0d0d0e", "logo": "#7a7e83", "led": "#4cc3ea", "module": "#141516", "panel": "#202226", "heatsink": "#18191b",
    "lcd": "#2f4c7a", "baffle": "#232426", "flange": "#151617", "caster": "#3b3d41", "wheel": "#121213",
}


def qsc_model(text: str) -> str | None:
    """Model QSC z tekstu karty: marka QSC i model K10.2, K12.2 albo KS212C."""
    t = text.upper()
    if not re.search(r"\bQSC\b", t):
        return None
    if re.search(r"\bKS[\s-]*212[\s-]*C\b", t):
        return "QSC-KS212C"
    if re.search(r"\bK[\s-]*12\.2\b", t):
        return "QSC-K12.2"
    if re.search(r"\bK[\s-]*10\.2\b", t):
        return "QSC-K10.2"
    return None


_QSC_K10 = {
    "body": {
        "front": [(-160, 40.8), (-158, 32.1), (-154.2, 23.2), (-147.6, 13.9), (-138.6, 6.2), (-126, 0), (-106.2, 2.1), (-85.4, 3.9),
                  (-63.6, 5.2), (-41.4, 6.2), (-19, 6.8), (3.8, 6.9), (22.6, 6.8), (62.4, 5.2), (83.2, 3.9), (125.2, 0), (133.8, 4.2),
                  (139, 7.5), (146.4, 13.6), (150, 17.7), (153.4, 23), (156, 28.6), (158, 35), (159, 40.3)],
        "rear": [(-160, 41.2), (-149, 171.2), (-145.4, 200.3), (-143.4, 206.6), (-141.8, 208.7), (-139, 211.1), (-16.6, 297), (-12.2, 299.2),
                 (-7.2, 300), (109.6, 300), (112.6, 299.7), (115, 299), (117.4, 297.7), (119.6, 295.9), (121.4, 293.7), (122.6, 291.5),
                 (126.2, 275.5), (131, 267.1), (133, 262.3), (134.6, 256.7), (143, 206.4), (147.4, 171.2), (151.2, 136), (159, 43.3)],
        "top": [(0, 512.8), (1.8, 516.9), (6.2, 518.6), (43, 518), (263.2, 511.4), (271.6, 510.8), (277.5, 509.5), (282.8, 507.5),
                (287.4, 504.9), (291.2, 501.7), (294, 497.9), (296, 494.7), (297.8, 489.7), (298.8, 485.9), (299.4, 482.5), (300, 474.7)],
        "bottom": [(0, 8.8), (1.8, 4.6), (149.6, 6.2), (205, 7.6), (252.1, 9.2), (253.5, 4), (255, 1.3), (291.6, 1.3), (293, 2.8),
                   (298.2, 12.8), (299.4, 15.9), (300, 17.3)],
        "cuts": [-154.65, 153.35, -49.5, -49.49, 60.49, 60.5],
        "depths": [76.99, 77],
        "recess": (-49.5, 60.5, 77, 455),
        "chamfer": 0,
        "grille": (-154.65, 153.35, 9.7, 511.6),
    },
    "height": 519,
    "socket": (4, 174.1),
    "bar": (-78.5, 87.6, 130, 166, -47.3, 56.7, 137.5, 158.7, 499, 517.2),
    "m10": [(-127.6, 64.1), (126.5, 64.5)],
    "m8": (143.9, 268.5),
    "feet": [(-120, 51.5, 12.5), (120, 51.5, 12.5)],
    "badge": (-39.45, 39.25, 10, 45),
    "logo": (-27.65, 27.65, 26.3, 36.8),
    "led": (-3.55, 3.65, 22.2, 25.2),
    "badge_y": (3.5, 8.5),
    "module": (-36, 105, 25, 379),
    "panel": (-33, 99, 31, 228),
    "heatsink": (-6, 85, 236, 365),
    "lcd": (31, 79, 185, 211),
    "pocket": (-143, -45, 199.5, 314.6),
    "handle": (-111.2, 177, 337),
    "bevel_feet": [(-122.9, 454.5, 478.4), (-122.9, 14, 37.9), (-34, 358.4, 378.7), (-32.9, 28, 52)],
}

_QSC_K12 = {
    "body": {
        "front": [(-178.1, 47.8), (-175.9, 37.6), (-171.7, 27.3), (-164.3, 16.2), (-154.3, 7.3), (-140.3, 0), (-96.7, 4.5), (-51.5, 7.3),
                  (-4.7, 8.3), (42.9, 7.4), (91.3, 4.7), (140.3, 0), (149.7, 4.9), (154.9, 8.3), (163.9, 15.9), (167.9, 20.7), (171.5, 26.6),
                  (174.5, 33.3), (176.7, 40.4), (177.9, 47.2)],
        "rear": [(-178.1, 48.1), (-165.9, 199.1), (-161.7, 234.6), (-159.5, 241.1), (-157.7, 243.6), (-154.7, 246.3), (-18.1, 346.6),
                 (-13.1, 349.1), (-7.7, 350), (122.9, 350), (125.9, 349.7), (128.9, 348.7), (131.5, 347.3), (133.7, 345.5), (135.7, 343),
                 (137.3, 339.9), (141.7, 320.2), (146.7, 311.4), (148.7, 306.5), (150.7, 299.2), (159.9, 241.6), (165.1, 198.2), (169.3, 157.4),
                 (177.9, 50.1)],
        "top": [(0, 596.5), (0.7, 598.1), (1.3, 599.5), (2.3, 600.6), (3.5, 601.6), (5, 602.1), (6.6, 602.3), (42.5, 601.7), (51.2, 601.5),
                (305.9, 593.3), (310.5, 593), (317, 592.3), (322.4, 591), (330.3, 588.1), (336.7, 583.8), (341.3, 579.2), (345.4, 573),
                (347.5, 567.5), (348.9, 557.9), (350, 548.7)],
        "bottom": [(0, 10.7), (0.9, 8.4), (2.3, 6.5), (4.3, 5.2), (38.3, 5.4), (301.4, 13.2), (303.7, 5.5), (304.6, 3.2), (306.1, 2.8),
                   (341.1, 2.9), (342.2, 3.9), (342.8, 5.3), (348.4, 16.9), (349.3, 18.9), (350, 21.4)],
        "cuts": [-172.9, 172.7, -53.5, -53.49, 67.99, 68],
        "depths": [88.99, 89],
        "recess": (-53.5, 68, 89, 538.7),
        "chamfer": 0,
        "grille": (-172.9, 172.7, 11.2, 594.5),
    },
    "height": 602,
    "socket": (4.9, 203.1),
    "bar": (-77.3, 89.1, 153.2, 189.3, -46.6, 56, 160.3, 182, 581, 599.8),
    "m10": [(-130.7, 66.3), (129.9, 64.8)],
    "m8": (172.8, 287.5),
    "feet": [(-130.2, 53, 11.5), (130.2, 53, 11.5)],
    "badge": (-39.4, 39.4, 11.2, 47.1),
    "logo": (-27.7, 27.7, 27.6, 39.1),
    "led": (-3.6, 3.6, 24.5, 27.5),
    "badge_y": (4.5, 9.5),
    "module": (-17.1, 123.9, 25, 379),
    "panel": (-14.1, 117.9, 31, 228),
    "heatsink": (12.9, 103.9, 236, 365),
    "lcd": (49.9, 97.9, 185, 211),
    "pocket": (-154, -60.5, 215.5, 330.6),
    "handle": (-126.5, 193, 353),
    "bevel_feet": [(-138.6, 534, 558), (-138.6, 14, 38), (-35.5, 533, 557), (-35.5, 358.4, 378.7), (-35.5, 28, 52)],
}

_QSC_KS = {
    "body": {
        "front": [(-193.1, 15), (-178.1, 0), (178.1, 0), (193.1, 15)],
        "rear": [(-193.1, 726.7), (-178.1, 741.7), (178.1, 741.7), (193.1, 726.7)],
        "top": [(0, 604.4), (15, 619.4), (726.7, 619.4), (741.7, 604.4)],
        "bottom": [(0, 30.2), (15, 15.2), (726.7, 15.2), (741.7, 30.2)],
        "cuts": [0],
        "depths": [],
        "recess": None,
        "chamfer": 15,
        "grille": None,
    },
    "height": 622,
    "socket": (0, 449.4),
    "baffle": [(0, 578.8), (33, 578.2), (57.5, 576), (79, 572.5), (93, 567), (104, 560.5), (113, 552.5), (121.5, 542), (126, 532),
               (129, 526), (131, 514), (133.5, 484), (137, 445), (140, 380), (140.5, 331), (140.5, 300), (138.5, 259), (136.7, 219),
               (134, 177), (131, 148), (128.7, 136), (123.7, 124), (116.5, 113.3), (110.5, 108), (101, 100.5), (91.5, 95), (78.7, 90.5),
               (58, 86.2), (33, 84.2), (0, 83.6)],
    "ports": [493.7, 170.4],
    "flange": (101.5, 55, 40),
    "opening": (88, 41.2, 30),
    "rear_ports": [518.7, 108.8],
    "rear_flange": (105, 66, 45),
    "rear_opening": (88, 50, 35),
    "badge": (-37.2, 37.2, 43.8, 74.5),
    "logo": (-22, 22, 53, 65),
    "handles": (-76.9, 76.9, 169.4, 373.6),
    "grips": [(191.1, 263.1), (279.1, 352.1)],
    "grip_x": 50,
    "socket_plate": (-54, 54, 395.4, 503.4),
    "plate_top": 621.1,
    "foot_x": [-152.7, 152.7],
    "foot_y": [(20.1, 62.3), (679.1, 721.6)],
    "side_z": [(35, 76.5), (558.1, 599.7)],
    "side_foot": 8.1,
    "side_plate": (393.1, 500.6, 264.9, 370.6),
    "side_hole": (446.9, 317.8),
    "module": (-139.9, 143.4, 196.4, 384.6),
    "panel": (-122, 124, 205, 376),
    "lcd": (-29, 7, 316, 339),
    "rails": [(137, 160.6), (-156.8, -133.2)],
    "rail_z": (147.8, 473.4),
    "caster_x": [-138.3, 138.3],
    "caster_z": [(44.3, 34.7, 129.2), (505.2, 495.6, 590.1)],
}


def _along(line, a: float) -> float:
    """Wartość łamanej (pary rosnąco po pierwszej współrzędnej) w punkcie ``a``; poza zakresem — wartość skrajna."""
    if a <= line[0][0]:
        return line[0][1]
    for i in range(1, len(line)):
        a1, b1 = line[i]
        if a <= a1:
            a0, b0 = line[i - 1]
            return b1 if a1 - a0 < 1e-9 else b0 + ((b1 - b0) * (a - a0)) / (a1 - a0)
    return line[-1][1]


def _uniq(values) -> list[float]:
    out: list[float] = []
    for v in sorted(values):
        if not out or v - out[-1] > 1e-9:
            out.append(v)
    return out


def _segment_at(line, x: float) -> int:
    for i in range(len(line) - 1):
        if line[i][0] <= x <= line[i + 1][0]:
            return i
    return 0 if x < line[0][0] else len(line) - 2


def _segment_frame(line, i: int):
    dx = line[i + 1][0] - line[i][0]
    dy = line[i + 1][1] - line[i][1]
    length = math.hypot(dx, dy) or 1
    return (dx / length, dy / length), (-dy / length, dx / length)


class _QscDraw:
    """Rysunek [mm] → układ modelu [m] (oś gniazda w (0, 0), wysokość od środka)."""

    def __init__(self, ox: float, oy: float, oz: float) -> None:
        self.ox, self.oy, self.oz = ox, oy, oz

    def p(self, x, y, z):
        return ((self.oy - y) / 1000, (x - self.ox) / 1000, (z - self.oz) / 1000)

    @staticmethod
    def d(x, y, z):
        return (-y, x, z)

    def quad(self, piece: _Piece, pts) -> None:
        def same(a, b):
            return abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2]) < 1e-9

        q = []
        for p in pts:
            if not q or not same(p, q[-1]):
                q.append(p)
        while len(q) > 1 and same(q[0], q[-1]):
            q.pop()
        if len(q) < 3:
            return
        nx = ny = nz = 0.0
        for i in range(len(q)):
            a, b = q[i], q[(i + 1) % len(q)]
            nx += (a[1] - b[1]) * (a[2] + b[2])
            ny += (a[2] - b[2]) * (a[0] + b[0])
            nz += (a[0] - b[0]) * (a[1] + b[1])
        length = math.sqrt(nx * nx + ny * ny + nz * nz)
        if length < 1e-6:
            return
        piece.flat([self.p(*p) for p in q], (-ny / length, nx / length, nz / length))

    def box(self, piece: _Piece, x0, x1, y0, y1, z0, z1) -> None:
        a = self.p(x0, y1, z0)
        b = self.p(x1, y0, z1)
        piece.box(a[0], b[0], a[1], b[1], a[2], b[2])

    def cyl(self, piece: _Piece, a, b, r: float, sides: int) -> None:
        piece.frustum(self.p(*a), self.p(*b), r / 1000, r / 1000, sides)

    def prism_y(self, piece: _Piece, poly, y0: float, y1: float) -> None:
        """Graniastosłup z wielokąta wypukłego (x, z) od głębokości y0 do y1 (y0 < y1)."""
        n = len(poly)
        cx = sum(p[0] for p in poly) / n
        cz = sum(p[1] for p in poly) / n
        for i in range(n):
            ax, az = poly[i]
            bx, bz = poly[(i + 1) % n]
            mx = (ax + bx) / 2 - cx
            mz = (az + bz) / 2 - cz
            length = math.hypot(mx, mz) or 1
            piece.flat([self.p(ax, y0, az), self.p(bx, y0, bz), self.p(bx, y1, bz), self.p(ax, y1, az)],
                       self.d(mx / length, 0, mz / length))
        piece.flat([self.p(x, y0, z) for x, z in poly], self.d(0, -1, 0))
        piece.flat([self.p(x, y1, z) for x, z in poly], self.d(0, 1, 0))

    def rear_decal(self, piece: _Piece, rear, r, off: float) -> None:
        x0, x1, z0, z1 = r
        xs = _uniq([x0, x1] + [p[0] for p in rear if x0 < p[0] < x1])
        for i in range(len(xs) - 1):
            xa, xb = xs[i], xs[i + 1]
            ya, yb = _along(rear, xa), _along(rear, xb)
            length = math.hypot(xb - xa, yb - ya)
            if length < 1e-9:
                continue
            nx, ny = -(yb - ya) / length, (xb - xa) / length
            ax, ay, bx, by = xa + nx * off, ya + ny * off, xb + nx * off, yb + ny * off
            self.quad(piece, [(ax, ay, z0), (ax, ay, z1), (bx, by, z1), (bx, by, z0)])

    def rear_beam(self, piece: _Piece, rear, x: float, z0: float, z1: float, hw: float, hh: float, off: float) -> None:
        t, n = _segment_frame(rear, _segment_at(rear, x))
        y = _along(rear, x)
        cx, cy = x + n[0] * off, y + n[1] * off
        piece.beam(self.p(cx, cy, z0), self.p(cx, cy, z1), hw / 1000, hh / 1000, self.d(t[0], t[1], 0))


def _qsc_body(d: _QscDraw, body: _Piece, grille: _Piece | None, b) -> None:
    """Korpus: przekroje x z obrysu z góry, w każdym profil z boku (wierzch, spód) między przodem a tyłem obrysu."""
    xs = _uniq([p[0] for p in b["front"]] + [p[0] for p in b["rear"]] + list(b["cuts"]))
    x0, x1 = xs[0], xs[-1]
    ds = _uniq([p[0] for p in b["top"]] + [p[0] for p in b["bottom"]] + list(b["depths"]))
    chamfer, recess = b["chamfer"], b["recess"]

    def edge(x):
        return max(0, chamfer - min(x - x0, x1 - x)) if chamfer > 0 else 0

    def zt(x, y):
        z = _along(b["top"], y)
        if recess and recess[0] < x < recess[1] and y >= recess[2]:
            z = min(z, recess[3])
        return z - edge(x)

    def zb(x, y):
        return _along(b["bottom"], y) + edge(x)

    slices = []
    for x in xs:
        yf = _along(b["front"], x)
        yr = max(yf, _along(b["rear"], x))
        ys = [yf] + [min(yr, max(yf, y)) for y in ds] + [yr]
        slices.append((x, [(x, y, zt(x, y)) for y in ys], [(x, y, zb(x, y)) for y in ys]))
    K = len(slices[0][1])
    g = b["grille"]
    for j in range(len(slices) - 1):
        ax_, at, ab = slices[j]
        cx_, ct, cb = slices[j + 1]
        for k in range(K - 1):
            d.quad(body, [at[k], ct[k], ct[k + 1], at[k + 1]])
            d.quad(body, [ab[k], ab[k + 1], cb[k + 1], cb[k]])
        if g and grille is not None and ax_ >= g[0] - 1e-9 and cx_ <= g[1] + 1e-9:
            def level(top, bot, z):
                return (bot[0][0], bot[0][1], min(top[0][2], max(bot[0][2], z)))

            a0, a1 = level(at, ab, g[2]), level(at, ab, g[3])
            c0, c1 = level(ct, cb, g[2]), level(ct, cb, g[3])
            d.quad(body, [ab[0], cb[0], c0, a0])
            d.quad(grille, [a0, c0, c1, a1])
            d.quad(body, [a1, c1, ct[0], at[0]])
        else:
            d.quad(body, [ab[0], cb[0], ct[0], at[0]])
        d.quad(body, [ab[K - 1], at[K - 1], ct[K - 1], cb[K - 1]])
    _, ft, fb = slices[0]
    _, lt, lb = slices[-1]
    for k in range(K - 1):
        d.quad(body, [fb[k], ft[k], ft[k + 1], fb[k + 1]])
        d.quad(body, [lb[k], lb[k + 1], lt[k + 1], lt[k]])


def _qsc_side_at(rear, y: float, sign: int):
    """Punkt na boku obrysu (x > 0 dla ``sign`` 1, x < 0 dla −1) na głębokości y i normalna na zewnątrz."""
    for i in range(len(rear) - 1):
        xa, ya = rear[i]
        xb, yb = rear[i + 1]
        if sign * xa > 0 and sign * xb > 0 and (ya - y) * (yb - y) <= 0 and abs(yb - ya) > 1e-9:
            return xa + ((xb - xa) * (y - ya)) / (yb - ya), _segment_frame(rear, i)[1]
    return sign * max(abs(p[0]) for p in rear), (sign, 0)


def _qsc_k2(spec):
    parts = _Pieces()
    body = parts.of(QSC["body"])
    grille = parts.of(QSC["grille"])
    d = _QscDraw(spec["socket"][0], spec["socket"][1], spec["height"] / 2)
    b = spec["body"]
    _qsc_body(d, body, grille, b)

    def top_at(y):
        return _along(b["top"], y)

    # Odlew uchwytu na wierzchu: końce na wierzchu obok wnęki, środek nad wnęką (węższy).
    cast = parts.of(QSC["cast"])
    x0, x1, y0, y1, wx0, wx1, wy0, wy1, z0, z1 = spec["bar"]
    d.box(cast, x0, wx0, y0, y1, z0, z1)
    d.box(cast, wx1, x1, y0, y1, z0, z1)
    d.box(cast, wx0, wx1, wy0, wy1, z0, z1)

    # Punkty M10 na wierzchu i M8 na bokach.
    metal = parts.of(QSC["metal"])
    hole = parts.of(QSC["hole"])
    for x, y in spec["m10"]:
        d.cyl(metal, (x, y, top_at(y) - 1.5), (x, y, top_at(y) + 0.8), 13, 20)
    for sign in (-1, 1):
        x, n = _qsc_side_at(b["rear"], spec["m8"][0], sign)
        y, z = spec["m8"]
        d.cyl(metal, (x - n[0] * 1.5, y - n[1] * 1.5, z), (x + n[0] * 1, y + n[1] * 1, z), 15.5, 20)
        d.cyl(hole, (x, y, z), (x + n[0] * 1.3, y + n[1] * 1.3, z), 6, 12)

    # Nóżki pod frontem; płytka logo z napisem i diodą na maskownicy.
    rubber = parts.of(QSC["rubber"])
    for x, y, r in spec["feet"]:
        d.cyl(rubber, (x, y, 0), (x, y, _along(b["bottom"], y) + 0.5), r, 16)
    by0, by1 = spec["badge_y"]
    bx0, bx1, bz0, bz1 = spec["badge"]
    d.box(parts.of(QSC["badge"]), bx0, bx1, by0, by1, bz0, bz1)
    lx0, lx1, lz0, lz1 = spec["logo"]
    d.box(parts.of(QSC["logo"]), lx0, lx1, by0 - 0.3, by0 + 0.5, lz0, lz1)
    ex0, ex1, ez0, ez1 = spec["led"]
    d.box(parts.of(QSC["led"]), ex0, ex1, by0 - 0.3, by0 + 0.5, ez0, ez1)

    # Tył: moduł wzmacniacza (panel, radiator, wyświetlacz), wnęka i odlew uchwytu na skosie, nóżki monitorowe.
    d.rear_decal(parts.of(QSC["module"]), b["rear"], spec["module"], 0.6)
    d.rear_decal(parts.of(QSC["panel"]), b["rear"], spec["panel"], 1)
    d.rear_decal(parts.of(QSC["heatsink"]), b["rear"], spec["heatsink"], 1)
    d.rear_decal(parts.of(QSC["lcd"]), b["rear"], spec["lcd"], 1.4)
    d.rear_decal(hole, b["rear"], spec["pocket"], 0.6)
    hx, hz0, hz1 = spec["handle"]
    d.rear_beam(cast, b["rear"], hx, hz0, hz1, 13.75, 8, -6)
    for x, fz0, fz1 in spec["bevel_feet"]:
        d.rear_beam(rubber, b["rear"], x, fz0, fz1, 15, 3, 2)
    return parts.done()


def _qsc_rounded(cx: float, cz: float, hw: float, hh: float, r: float):
    """Prostokąt zaokrąglony (x, z) — środek, połowy boków, promień; łuki po 4 odcinki."""
    out = []
    corners = [(hw - r, hh - r, 0), (-(hw - r), hh - r, 90), (-(hw - r), -(hh - r), 180), (hw - r, -(hh - r), 270)]
    for x, z, a0 in corners:
        for k in range(5):
            a = ((a0 + (k * 90) / 4) * math.pi) / 180
            out.append((cx + x + r * math.cos(a), cz + z + r * math.sin(a)))
    return out


def _qsc_ks():
    ks = _QSC_KS
    parts = _Pieces()
    body = parts.of(QSC["body"])
    d = _QscDraw(ks["socket"][0], ks["socket"][1], ks["height"] / 2)
    _qsc_body(d, body, None, ks["body"])
    back = 741.7

    # Front: płyta (owal), kołnierze i otwory, logo pod płytą.
    half = ks["baffle"]
    outline = list(reversed(half)) + [(-x, z) for x, z in half[1:-1]]
    d.prism_y(parts.of(QSC["baffle"]), outline, -0.4, 0.5)
    flange = parts.of(QSC["flange"])
    hole = parts.of(QSC["hole"])
    for z in ks["ports"]:
        d.prism_y(flange, _qsc_rounded(0, z, *ks["flange"]), -1.6, -0.2)
        d.prism_y(hole, _qsc_rounded(0, z, *ks["opening"]), -1.9, -1.4)
    for z in ks["rear_ports"]:
        d.prism_y(flange, _qsc_rounded(0, z, *ks["rear_flange"]), back - 0.5, back + 1.5)
        d.prism_y(hole, _qsc_rounded(0, z, *ks["rear_opening"]), back + 1.3, back + 1.8)
    bx0, bx1, bz0, bz1 = ks["badge"]
    d.box(parts.of(QSC["badge"]), bx0, bx1, -0.8, 0.5, bz0, bz1)
    lx0, lx1, lz0, lz1 = ks["logo"]
    d.box(parts.of(QSC["logo"]), lx0, lx1, -1.1, -0.6, lz0, lz1)

    # Wierzch: płyta uchwytów z dwoma otworami, płyta gniazda M20 z otworem.
    cast = parts.of(QSC["cast"])
    top = ks["plate_top"]
    hx0, hx1, hy0, hy1 = ks["handles"]
    d.box(cast, hx0, hx1, hy0, hy1, 617, top)
    for g0, g1 in ks["grips"]:
        d.box(hole, -ks["grip_x"], ks["grip_x"], g0, g1, top - 0.5, top + 0.2)
    sx0, sx1, sy0, sy1 = ks["socket_plate"]
    d.box(cast, sx0, sx1, sy0, sy1, 617, top)
    d.cyl(hole, (0, ks["socket"][1], top - 0.5), (0, ks["socket"][1], top + 0.2), 11.8, 20)

    # Nóżki na spodzie, nóżki na lewym boku, gniazda na nóżki i M20 na prawym boku.
    rubber = parts.of(QSC["rubber"])
    side = 193.1
    for x in ks["foot_x"]:
        for y0, y1 in ks["foot_y"]:
            d.box(rubber, x - 20, x + 20, y0, y1, 0, 15.7)
    for y0, y1 in ks["foot_y"]:
        for z0, z1 in ks["side_z"]:
            d.box(rubber, side - 0.5, side + ks["side_foot"], y0, y1, z0, z1)
            d.box(hole, -side - 0.4, -side + 0.5, y0, y1, z0, z1)
    py0, py1, pz0, pz1 = ks["side_plate"]
    d.box(cast, -side - 1.5, -side + 2, py0, py1, pz0, pz1)
    d.cyl(hole, (-side - 1.8, ks["side_hole"][0], ks["side_hole"][1]), (-side - 1, ks["side_hole"][0], ks["side_hole"][1]), 11.8, 20)

    # Tył: moduł (panel, wyświetlacz), listwy ochronne, kółka.
    mx0, mx1, mz0, mz1 = ks["module"]
    d.box(parts.of(QSC["module"]), mx0, mx1, back - 0.5, back + 1.5, mz0, mz1)
    px0, px1, pz0, pz1 = ks["panel"]
    d.box(parts.of(QSC["panel"]), px0, px1, back + 1.4, back + 2, pz0, pz1)
    cx0, cx1, cz0, cz1 = ks["lcd"]
    d.box(parts.of(QSC["lcd"]), cx0, cx1, back + 1.9, back + 2.4, cz0, cz1)
    metal = parts.of(QSC["metal"])
    for x0, x1 in ks["rails"]:
        d.box(metal, x0, x1, back - 0.5, back + 11.1, ks["rail_z"][0], ks["rail_z"][1])
    caster = parts.of(QSC["caster"])
    wheel = parts.of(QSC["wheel"])
    for x in ks["caster_x"]:
        for z, z0, z1 in ks["caster_z"]:
            d.box(caster, x - 33.6, x + 33.6, back - 0.5, back + 4.3, z0, z1)
            d.box(caster, x - 19, x - 16, back + 4.3, 826, z - 12, z + 40)
            d.box(caster, x + 16, x + 19, back + 4.3, 826, z - 12, z + 40)
            d.cyl(wheel, (x - 16, 814, z), (x + 16, 814, z), 37, 24)
    return parts.done()


# KS212C na boku (u443, instrukcja QSC KS Series, jak ``QSC_KS_SIDE`` w CRM): leży na lewym boku — na nóżkach (8,1 mm), prawy bok
# z gniazdami na nóżki i gniazdem M20 u góry; w stosie (najwyżej 2) nóżki skrzyni wyżej wchodzą w gniazda skrzyni niżej, więc skok
# stosu to szerokość skrzyni bez nóżek (386,2 mm; głębokości gniazd rysunek nie podaje — przyjęte na całe nóżki). Na boku 394,3 mm.
QSC_KS_SIDE = {
    "height": (2 * -_QSC_KS["body"]["front"][0][0] + _QSC_KS["side_foot"]) / 1000,
    "pitch": (2 * -_QSC_KS["body"]["front"][0][0]) / 1000,
    "max": 2,
}


def _qsc_laid(parts):
    """Bryła KS212C położona na lewym boku: obrót wokół osi x (lewy bok w dół: y → −z, z → y), w poziomie (0, 0) w osi gniazda M20
    prawego boku, wysokość od środka między spodem nóżek a prawym bokiem."""
    ks = _QSC_KS
    sx = (ks["socket"][1] - ks["side_hole"][0]) / 1000
    sy = (ks["side_hole"][1] - ks["height"] / 2) / 1000
    sz = -ks["side_foot"] / 2000
    out = []
    for color, pos, nrm in parts:
        p = np.column_stack((pos[:, 0] - sx, pos[:, 2] - sy, -pos[:, 1] - sz))
        n = np.column_stack((nrm[:, 0], nrm[:, 2], -nrm[:, 1]))
        out.append((color, p, n))
    return out


def qsc_parts(model: str):
    """Części modelu QSC (kolor, wierzchołki, normalne) w układzie gotowych modeli głośników; ``QSC-KS212C-side`` — KS212C
    na boku (u443)."""
    if model == "QSC-KS212C-side":
        return _qsc_laid(_qsc_ks())
    if model == "QSC-KS212C":
        return _qsc_ks()
    return _qsc_k2(_QSC_K10 if model == "QSC-K10.2" else _QSC_K12)
