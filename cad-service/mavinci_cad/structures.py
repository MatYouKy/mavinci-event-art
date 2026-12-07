"""Konstrukcje, urządzenia oświetleniowe i gotowe modele głośników (u400, ``docs/wizualizator.md`` → „Kratownice, windy
i oświetlenie”).

Bryły z kart producentów zamiast prostopadłościanów:

- kratownica Alustage System Quadro 290 (bok 290 mm, rury główne 50 × 2 mm, diagonale 20 × 2 mm, złącza stożkowe SZ02.10
  z gniazdami i sworzniami na końcach, poprzeczki przy końcach, diagonale w zygzak ok. 45°); długość i bok z karty segmentu;
- winda Work Pro LW 265 D (5 sekcji stalowych, wysokość 1,8–6,5 m, podpory na 1,8 × 1,8 m ze stopami, korba z bębnem,
  gniazdo 35 mm z widłami na kratownicę);
- urządzenia z wymiarów karty: głowa ruchoma (podstawa z wyświetlaczem, obrotnica, jarzmo, głowica pochylona 45° do przodu —
  z jedną soczewką albo z 7 soczewkami LED, gdy karta to wash / B-EYE) i reflektor PAR płaski (7 diod, pałąk); od u413
  głowica ustawiana pochyleniem i obrotem (``aim``: głowa ruchoma — pochylenie nad poziom w przód i obrót jarzma, PAR —
  pochylenie na pałąku);
- gotowe modele głośników z plików CAD producentów (``data/meyer/ULTRA-X40.glb``, ``data/rcf/ART-932-A.glb`` — te same pliki
  co ``public/models/`` w CRM i zasoby aplikacji na Maca).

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


def truss_parts(length: float, section: float, black: bool = True):
    """Segment kratownicy wzdłuż osi Y (środek w (0, 0, 0)) — jak ``trussMeshes`` w CRM."""
    L = max(0.1, length)
    S = max(0.1, section)
    parts = _Pieces()
    metal = parts.of(TRUSS["black"] if black else TRUSS["silver"])
    pins = parts.of(TRUSS["steel"])
    c = S / 2 - TRUSS["chord"]
    corners = [(-c, -c), (c, -c), (c, c), (-c, c)]

    def at(k, y):
        return (corners[k][0], y, corners[k][1])

    h = L / 2
    sleeve = min(TRUSS["sleeve_length"], L / 4)
    for k in range(4):
        metal.frustum(at(k, -h + sleeve), at(k, h - sleeve), TRUSS["chord"], TRUSS["chord"], 12, False)
        for end in (-1, 1):
            metal.frustum(at(k, end * h), at(k, end * (h - sleeve)), TRUSS["sleeve"], TRUSS["sleeve"], 12, True)
            y = end * (h - min(TRUSS["pin_from"], sleeve / 2))
            x, z = corners[k]
            pins.frustum((x - TRUSS["sleeve"] - 0.012, y, z), (x + TRUSS["sleeve"] + 0.012, y, z), TRUSS["pin"], TRUSS["pin"], 6, True)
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

AIM_LIMITS = {"moving_head": {"tilt": (-45.0, 90.0), "pan": (-180.0, 180.0)}, "par": {"tilt": (-90.0, 90.0), "pan": (0.0, 0.0)}}


def default_aim(ftype: str) -> tuple[float, float]:
    """Pochylenie i obrót domyślne (jak przed u413): głowica 45° w przód, PAR przodem w górę."""
    return (0.0, 0.0) if ftype == "par" else (45.0, 0.0)


def clamp_aim(ftype: str, aim) -> tuple[float, float]:
    """Pochylenie i obrót w zakresie bryły, zaokrąglone do 0,1° — jak ``clampAim`` w CRM."""
    limits = AIM_LIMITS["par" if ftype == "par" else "moving_head"]
    tilt, pan = (aim if aim is not None else default_aim(ftype))

    def fit(v, lo_hi):
        v = float(v) if math.isfinite(float(v)) else 0.0
        return round(min(lo_hi[1], max(lo_hi[0], v)) * 10) / 10

    return fit(tilt, limits["tilt"]), fit(pan, limits["pan"])


def fixture_parts(ftype: str, look: str, mount: str, w: float, d: float, h: float, aim=None):
    """Urządzenie z wymiarów karty — jak ``fixtureMeshes`` w CRM (stojące: podstawa na z = 0; wiszące: obrót o 180° wokół X);
    ``aim`` — (pochylenie, obrót) głowicy [°], brak — domyślne."""
    W, D, Hh = max(0.05, w), max(0.05, d), max(0.05, h)
    kind = "par" if ftype == "par" else "moving_head"
    style = "cells" if kind == "par" else ("cells" if look == "cells" else "lens")
    tilt, pan = clamp_aim(kind, aim)
    parts = _Pieces()
    if kind == "par":
        _par(parts, W, D, Hh, tilt)
    else:
        _moving_head(parts, style, W, D, Hh, tilt, pan)
    return parts.done(flip=mount == "hanging")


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


def _par(parts: _Pieces, w: float, d: float, h: float, tilt: float = 0.0) -> None:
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
    r = 0.13 * min(d, 2 * cy)
    ring = 0.3 * min(d, 2 * cy)
    leds = [(0.0, 0.0)] + [(math.cos(i * math.pi / 3 + math.pi / 6) * ring, math.sin(i * math.pi / 3 + math.pi / 6) * ring)
                           for i in range(6)]
    for x, y in leds:
        glass.frustum((x, y, h), (x, y, h + 0.004), r, 0.9 * r, 12, True)
    parts.rotate_since(tilted, (0.0, 0.0, 0.55 * h), (0.0, 1.0, 0.0), math.radians(tilt))
    for side in (-1, 1):
        y = side * (cy + 0.008)
        steel.box(-0.022, 0.022, y - 0.004, y + 0.004, 0.0, 0.62 * h)
        steel.frustum((0.0, side * (cy + 0.012), 0.55 * h), (0.0, side * (cy + 0.026), 0.55 * h), 0.012, 0.012, 10, True)
    steel.box(-0.04, 0.04, -cy - 0.012, cy + 0.012, 0.0, 0.008)


# --- siatki trimesh -----------------------------------------------------------------------------------------------------------

def _rgba(color: str) -> tuple[int, int, int, int]:
    v = color.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16), 255


def to_mesh(parts) -> trimesh.Trimesh:
    """Części (kolor, wierzchołki trójkątów, normalne) → jedna siatka z kolorami ścian (GLB, USDZ, widoki — kolor części)."""
    vertices = np.concatenate([pos for _, pos, _ in parts])
    faces = np.arange(len(vertices)).reshape(-1, 3)
    colors = np.concatenate([np.tile(np.array(_rgba(color), dtype=np.uint8), (len(pos) // 3, 1)) for color, pos, _ in parts])
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, face_colors=colors)
    return mesh


def truss_mesh(length: float, section: float, black: bool = True) -> trimesh.Trimesh:
    return to_mesh(truss_parts(length, section, black))


def lift_mesh(height: float) -> trimesh.Trimesh:
    return to_mesh(lift_parts(height))


def fixture_mesh(ftype: str, look: str, w: float, d: float, h: float, aim=None) -> trimesh.Trimesh:
    """Urządzenie w pozycji wiszącej (jak GDTF: korpus pod punktem montażu); ``aim`` — pochylenie i obrót głowicy."""
    return to_mesh(fixture_parts(ftype, look, "hanging", w, d, h, aim))


# --- gotowe modele głośników --------------------------------------------------------------------------------------------------

DATA_DIR = Path(__file__).resolve().parent / "data"
LIBRARY = {
    "ULTRA-X40": {"label": "Meyer Sound ULTRA-X40", "file": "meyer/ULTRA-X40.glb", "size": {"w": 0.318, "d": 0.358, "h": 0.567}},
    "ART-932-A": {"label": "RCF ART 932-A", "file": "rcf/ART-932-A.glb", "size": {"w": 0.37, "d": 0.363, "h": 0.642}},
}


def library_model(entry) -> str | None:
    """Gotowy model dla karty — jak ``libraryModel`` w CRM: ULTRA-X40 (model Meyer w MAPP 3D albo marka Meyer i model
    ULTRA-X40; nie zastępczy ``proxy``), ART 932-A (marka RCF i model ART 932/912 — ta sama obudowa)."""
    if entry is None:
        return None
    meyer = re.sub(r"\s+", "-", str((getattr(entry, "mapp", None) or {}).get("model") or "").strip().upper())
    if meyer.startswith("ULTRA-X40"):
        return "ULTRA-X40"
    text = f"{getattr(entry, 'brand', None) or ''} {getattr(entry, 'model', None) or ''} {getattr(entry, 'name', None) or ''}".upper()
    if re.search(r"MEYER", text) and re.search(r"ULTRA[\s-]*X\s*-?40", text):
        return "ULTRA-X40"
    if re.search(r"\bRCF\b", text) and re.search(r"ART[\s-]*9[13]2", text):
        return "ART-932-A"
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
