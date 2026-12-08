"""Konstrukcje, urządzenia oświetleniowe i gotowe modele głośników (u400, ``docs/wizualizator.md`` → „Kratownice, windy
i oświetlenie”).

Bryły z kart producentów zamiast prostopadłościanów:

- kratownica Alustage System Quadro 290 (bok 290 mm, rury główne 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe SZ02.10
  z gniazdami i sworzniami na końcach, poprzeczki przy końcach, diagonale w zygzak ok. 45°); długość i bok z karty segmentu;
  od u430 także wieża — odcinki pionowo na podstawie Quadro 60 × 60 / 80 × 80 cm, płyta 31 × 31 cm na górze;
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
  co ``public/models/`` w CRM i zasoby aplikacji na Maca.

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


# --- wieża z kratownicy (u430) ------------------------------------------------------------------------------------------------

# Odcinki Quadro 290 z magazynu [m] (od dołu najdłuższe) i płyty: podstawy przy podłodze (grubość blachy z karty; aluminiowa —
# karta bez wymiarów, 5 mm jak Alustage W.PDS98.00) i płyta 31 × 31 cm na górze pod lampę (grubość przyjęta 8 mm) — jak
# ``TRUSS_SEGMENTS`` / ``TRUSS_PLATES`` w CRM.
TRUSS_SEGMENTS = (2.0, 1.5, 1.0, 0.75)
TRUSS_PLATES = {
    "alu60": {"label": "Podstawa aluminiowa Quadro 60 × 60 cm", "side": 0.6, "thickness": 0.005, "color": TRUSS["silver"]},
    "steel60": {"label": "Podstawa stalowa Quadro 60 × 60 cm", "side": 0.6, "thickness": 0.005, "color": TRUSS["steel"]},
    "heavy60": {"label": "Podstawa ciężka stalowa Quadro 60 × 60 cm", "side": 0.6, "thickness": 0.01, "color": TRUSS["steel"]},
    "steel80": {"label": "Podstawa stalowa Quadro 80 × 80 cm", "side": 0.8, "thickness": 0.005, "color": TRUSS["steel"]},
    "top": {"label": "Płyta Quadro 290 31 × 31 cm", "side": 0.31, "thickness": 0.008, "color": TRUSS["black"]},
}


def tower_height(segments, base: str | None, top: bool) -> float:
    """Wysokość wieży od spodu podstawy do wierzchu [m] — jak ``towerHeight`` w CRM."""
    return (TRUSS_PLATES[base]["thickness"] if base else 0.0) + sum(segments) + (TRUSS_PLATES["top"]["thickness"] if top else 0.0)


def plate_parts(kind: str):
    """Płyta wieży (``TRUSS_PLATES``): kwadrat w (0, 0), spód w Z = 0."""
    plate = TRUSS_PLATES[kind]
    half = plate["side"] / 2
    parts = _Pieces()
    parts.of(plate["color"]).box(-half, half, -half, half, 0.0, plate["thickness"])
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


def fixture_parts(ftype: str, look: str, mount: str, w: float, d: float, h: float, aim=None, cells=None, layout=None, portman=None):
    """Urządzenie z wymiarów karty — jak ``fixtureMeshes`` w CRM (stojące: podstawa na z = 0; wiszące: obrót o 180° wokół X);
    ``aim`` — (pochylenie, obrót) głowicy [°], brak — domyślne; ``cells`` / ``layout`` (u414) — komórki / sekcje / diody i układ
    komórek lampy retro z karty; ``portman`` (u439, ``portman_model``) — lampa retro Portman P1 / P2 EVO z rysunków producenta
    (``mount``: ``hanging``, ``standing`` — P2 na podstawie z przedłużką — albo ``stand``)."""
    W, D, Hh = max(0.05, w), max(0.05, d), max(0.05, h)
    kind = fixture_kind(ftype)
    style = ("cells" if look == "cells" else "lens") if kind == "moving_head" else "cells"
    tilt, pan = clamp_aim(kind, aim)
    if kind == "retro" and portman in ("p1", "p2"):
        return portman_parts(portman, mount, tilt)
    n = cells if isinstance(cells, int) and not isinstance(cells, bool) and 1 <= cells <= 64 else None
    lay = layout if layout in ("hex", "line") else None
    parts = _Pieces()
    if kind == "par":
        _par(parts, W, D, Hh, tilt, n)
    elif kind == "retro":
        _retro(parts, W, D, Hh, tilt, n, lay)
    elif kind == "bar":
        _bar(parts, W, D, Hh, tilt, n)
    elif kind == "gobo":
        _projector(parts, W, D, Hh, tilt)
    else:
        _moving_head(parts, style, W, D, Hh, tilt, pan)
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


def _bar_frame(w: float, d: float, h: float, cells):
    n = min(64, max(1, cells if cells is not None else max(1, round_half_up(w / 0.12))))
    inner = max(0.02, w - 0.04)
    pitch = inner / n
    top = BAR_LIFT + h
    return {"n": n, "pitch": pitch, "top": top, "half": 0.28 * d, "centers": [-inner / 2 + (i + 0.5) * pitch for i in range(n)],
            "pivot": (0.0, 0.0, BAR_LIFT + h / 2)}


def _bar(parts: _Pieces, w: float, d: float, h: float, tilt: float, cells) -> None:
    """Belka LED — jak ``barMesh`` w CRM: korpus na nóżkach, sekcje diod na wierzchu, wsporniki na końcach."""
    body = parts.of(FIXTURE["body"])
    bezel = parts.of(FIXTURE["bezel"])
    glass = parts.of(FIXTURE["cells"])
    steel = parts.of(FIXTURE["steel"])
    f = _bar_frame(w, d, h, cells)
    tilted = parts.mark()
    body.box(-d / 2, d / 2, -w / 2, w / 2, BAR_LIFT, f["top"] - 0.003)
    bezel.box(-d / 2 + 0.004, d / 2 - 0.004, -w / 2 + 0.004, w / 2 - 0.004, f["top"] - 0.003, f["top"])
    for y in f["centers"]:
        glass.box(-f["half"], f["half"], y - 0.42 * f["pitch"], y + 0.42 * f["pitch"], f["top"], f["top"] + 0.003)
    parts.rotate_since(tilted, f["pivot"], (0.0, 1.0, 0.0), math.radians(tilt))
    for side in (-1, 1):
        y0, y1 = side * (w / 2 + 0.001), side * (w / 2 + 0.007)
        steel.box(-0.02, 0.02, min(y0, y1), max(y0, y1), 0.0, f["pivot"][2] + 0.015)
        foot = max(0.05, d / 2 + 0.02)
        steel.box(-foot, foot, min(y0, y1), max(y0, y1), 0.0, 0.006)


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


def _moving_head(parts: _Pieces, look: str, w: float, d: float, h: float, tilt: float = 45.0, pan: float = 0.0) -> None:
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
    if look == "cells":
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
    v = color.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), 255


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


def _corner_arc(cx: float, cy: float, r: float, a0: float, a1: float):
    return [(cx + math.cos(a0 + (a1 - a0) * k / 4) * r, cy + math.sin(a0 + (a1 - a0) * k / 4) * r) for k in range(5)]


def stand_parts(top: float):
    """Statyw Gravity od podłogi do ``top`` (wierzch sztycy) — jak ``standMeshes`` w CRM: podstawa WB 431 B, sztyca według wysokości."""
    g = GRAVITY
    T = stand_top(top)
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
    _gravity_pole(black, chrome, tube, z1, T, gravity_pole(T))
    return parts.done()


def _gravity_pole(black, chrome, tube, z1: float, T: float, kind: str) -> None:
    """Sztyca Gravity od gniazda M20 (``z1``) do wierzchu (``T``) — w statywie i w gnieździe subwoofera (u438), jak
    ``gravityPoleParts`` w CRM: TLS P 431 z tuleją stabilizującą albo SP 2332 B z nakrętką M20, rury, zacisk z pokrętłem."""
    g = GRAVITY
    tls = kind == "tls"
    pole = g["tls"] if tls else g["sp"]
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
    else:
        chrome.frustum((0.0, -collar_r - 0.02, lower_top - 0.1), (0.0, collar_r + 0.02, lower_top - 0.1), 0.003, 0.003, 8, True)


def stand_mesh(top: float) -> trimesh.Trimesh:
    return to_mesh(stand_parts(top))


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


def plate_mesh(kind: str) -> trimesh.Trimesh:
    return to_mesh(plate_parts(kind))


def lift_mesh(height: float) -> trimesh.Trimesh:
    return to_mesh(lift_parts(height))


def fixture_mesh(ftype: str, look: str, w: float, d: float, h: float, aim=None, cells=None, layout=None, portman=None) -> trimesh.Trimesh:
    """Urządzenie w pozycji wiszącej (jak GDTF: korpus pod punktem montażu); ``aim`` — pochylenie i obrót głowicy, ``cells`` /
    ``layout`` — komórki i układ z karty (u414), ``portman`` — lampa Portman P1 / P2 EVO (u439; P2 bez podstawy)."""
    return to_mesh(fixture_parts(ftype, look, "hanging", w, d, h, aim, cells, layout, portman))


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
}


def library_model(entry, kind: str = "speaker") -> str | None:
    """Gotowy model dla karty — jak ``libraryModel`` w CRM: ULTRA-X40 (model Meyer w MAPP 3D albo marka Meyer i model
    ULTRA-X40; nie zastępczy ``proxy``), ART 932-A (marka RCF i model ART 932/912 — ta sama obudowa), SUB 8004-AS (marka RCF
    i model SUB 8004), FW-85BZ40L (marka Sony i model 85BZ40L albo 85BZ30L — ta sama obudowa); tylko dla elementu rodzaju
    ``kind`` (``speaker`` albo ``prop``)."""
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
    return None


_LIBRARY_CACHE: dict[str, trimesh.Trimesh | None] = {}


def library_mesh(model: str) -> trimesh.Trimesh | None:
    """Model z pliku GLB w układzie skrzyni (środek w (0, 0, 0)), kolory ścian z materiałów; ``None`` — brak pliku."""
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
