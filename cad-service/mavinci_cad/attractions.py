"""Atrakcje (u477, rodzaj ``attraction``) — te same liczby i bryły co ``visualizationAttractions.ts`` w CRM
i ``VisualizationAttractions.swift`` na Macu: stół do ruletki z kołem, koło ruletki, stoły Hot Casino (blackjack, poker), stół
okrągły Texas Hold'em, fotolustro z lampą i czaszą na wierzchu skrzyni (od u561, jak na zdjęciu karty), ścianka dmuchana. Bryła przodem w +x (gracze, osoby przed
lustrem), środek obrysu w (0, 0), podłoga w z = 0.

Wymiary i ustawienia przychodzą z CRM już rozstrzygnięte (``w``, ``d``, ``h`` — z karty albo typowe; ``color``, ``wheel``,
``wheel_d``, ``chips``, ``lamp``, ``side``, ``curve``; ``lamp_height`` ze starszych wersji — pomijane); tu tylko sprawdzenie
zakresów i budowa siatki.
"""

from __future__ import annotations

import math
import re

import trimesh

from .structures import _Pieces, to_mesh

TYPES = ("roulette", "blackjack", "poker", "texas", "wheel", "mirror", "wall")
SIDES = ("left", "right")

A = {
    "wood": "#4a2617", "print": "#c9a54a", "rail": "#151515", "metal": "#c3c6ca", "red": "#b3141d", "black": "#141414", "green": "#1d7a43",
    "chips": ("#b3141d", "#151515", "#1d7a43", "#1f4e8c", "#e8e4dc"),
    "limits": {"w": (0.4, 6.0), "d": (0.1, 2.0), "h": (0.1, 3.5)},
    "roulette": {"top": 0.04, "rail": 0.1, "border": 0.06, "leg": 0.08, "leg_inset": 0.12, "apron": 0.1, "cell": (0.075, 0.1), "zone": 0.12},
    "wheel": {"diameter": 0.8, "min": 0.5, "max": 0.9, "height": 0.465, "wood": "#6b3a1f", "pocket": "#2d6a3e", "turret": "#8b7a63",
              "knob": "#e8e0d0"},
    "hot_casino": {"top": 0.045, "border": 0.09, "leg": 0.08},
    "texas": {"rail": 0.14, "tube": 0.0125, "dots": "#e3c84a"},
    "mirror": {"tilt": 10.0, "frame": 0.07, "slab": 0.03, "edge": 0.012, "body": "#1a1a1c", "trim": "#b9bcc0", "frame_color": "#9ea2a6",
               "glass": "#20262e"},
    # Lampa na wierzchu skrzyni: oś sztycy 12 cm od boku w połowie wierzchu, środek głowicy 24 cm nad wierzchem, płytka 8 × 8 × 0,8 cm,
    # sztyca Ø 32 mm.
    "lamp": {"mount": {"inset": 0.12, "raise": 0.24, "plate": 0.08, "plate_h": 0.008, "post": 0.016}, "head": (0.34, 0.114, 0.219),
             "dish": (0.415, 0.17), "black": "#1a1a1a", "diffuser": "#f4f4f2"},
    "wall": {"curve": (0.0, 1.2), "cols": 17, "rows": 11},
}

WHEEL_NUMBERS = (0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28,
                 12, 35, 3, 26)
RED_NUMBERS = frozenset((1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36))

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def check_spec(p: dict, name: str = "Atrakcja") -> dict:
    """Ustawienia atrakcji z CRM (``params`` elementu ``attraction``) — sprawdzone; błąd — ``ValueError``."""
    kind = p.get("type")
    if kind not in TYPES:
        raise ValueError(f"{name}: type musi być jednym z {', '.join(TYPES)}.")

    def number(key, lo, hi):
        try:
            v = float(p.get(key))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{name}: {key} musi być liczbą.") from exc
        if not math.isfinite(v) or not lo <= v <= hi:
            raise ValueError(f"{name}: {key} od {lo:g} do {hi:g}.")
        return v

    def flag(key):
        v = p.get(key, False)
        if not isinstance(v, bool):
            raise ValueError(f"{name}: {key} musi być true albo false.")
        return v

    L = A["limits"]
    color = p.get("color", "")
    if color != "" and (not isinstance(color, str) or not _HEX.match(color)):
        raise ValueError(f"{name}: color w zapisie #rrggbb.")
    side = p.get("side", "left")
    if side not in SIDES:
        raise ValueError(f"{name}: side musi być 'left' albo 'right'.")
    w = number("w", *L["w"])
    d = number("d", *L["d"])
    return {
        "type": kind, "w": w, "d": d, "h": number("h", *L["h"]), "color": color.lower(),
        "wheel": flag("wheel"), "wheel_d": number("wheel_d", 0.4, 1.0), "chips": flag("chips"),
        "lamp": flag("lamp"), "side": side,
        "curve": min(number("curve", *A["wall"]["curve"]), max(0.0, (w - d) / 2)),
    }


def wheel_height(diameter: float) -> float:
    return A["wheel"]["height"] * diameter


# --- pomocnicze (jak w CRM) -----------------------------------------------------------------------------------------------------

def _add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _scale(a, k):
    return (a[0] * k, a[1] * k, a[2] * k)


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _unit(a):
    n = math.hypot(a[0], a[1], a[2])
    return (a[0] / n, a[1] / n, a[2] / n) if n > 1e-12 else (0.0, 0.0, 1.0)


def _tri(piece, a, b, c, na, nb, nc) -> None:
    """Trójkąt zwrócony w stronę normalnych (kolejność wierzchołków poprawiona)."""
    if _dot(_cross(_sub(b, a), _sub(c, a)), _add(_add(na, nb), nc)) < 0:
        piece.tri(a, c, b, na, nc, nb)
    else:
        piece.tri(a, b, c, na, nb, nc)


def _revolve(piece, c, profile, sides: int) -> None:
    """Bryła obrotowa wokół osi z przez ``c``: profil (r, z) — powierzchnia widoczna po prawej stronie kierunku profilu."""
    for i in range(len(profile) - 1):
        r0, z0 = profile[i]
        r1, z1 = profile[i + 1]
        length = math.hypot(r1 - r0, z1 - z0)
        if length < 1e-9:
            continue
        nr = (z1 - z0) / length
        nz = -(r1 - r0) / length
        for k in range(sides):
            t0 = 2 * math.pi * k / sides
            t1 = 2 * math.pi * (k + 1) / sides
            c0, s0, c1, s1 = math.cos(t0), math.sin(t0), math.cos(t1), math.sin(t1)
            a = (c[0] + r0 * c0, c[1] + r0 * s0, c[2] + z0)
            b = (c[0] + r0 * c1, c[1] + r0 * s1, c[2] + z0)
            e = (c[0] + r1 * c1, c[1] + r1 * s1, c[2] + z1)
            f = (c[0] + r1 * c0, c[1] + r1 * s0, c[2] + z1)
            n0 = (nr * c0, nr * s0, nz)
            n1 = (nr * c1, nr * s1, nz)
            if r0 > 1e-9:
                _tri(piece, a, b, e, n0, n1, n1)
            if r1 > 1e-9:
                _tri(piece, a, e, f, n0, n1, n0)


def _strip(piece, a, b, z: float, w: float) -> None:
    """Pasek nadruku (linia o szerokości ``w``) na płaszczyźnie z."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    if length < 1e-9:
        return
    px, py = -dy / length * (w / 2), dx / length * (w / 2)
    piece.flat([(a[0] - px, a[1] - py, z), (b[0] - px, b[1] - py, z), (b[0] + px, b[1] + py, z), (a[0] + px, a[1] + py, z)], (0.0, 0.0, 1.0))


def _oval(piece, c, rx: float, ry: float, z: float, n: int) -> None:
    pts = [(c[0] + rx * math.cos(2 * math.pi * k / n), c[1] + ry * math.sin(2 * math.pi * k / n), z) for k in range(n)]
    piece.flat(pts, (0.0, 0.0, 1.0))


def _inset(poly, d: float):
    """Wielokąt wypukły odsunięty do środka o ``d`` (wierzchołki przeciwnie do ruchu wskazówek zegara)."""
    n = len(poly)
    lines = []
    for i, p in enumerate(poly):
        q = poly[(i + 1) % n]
        length = math.hypot(q[0] - p[0], q[1] - p[1])
        dx, dy = (q[0] - p[0]) / length, (q[1] - p[1]) / length
        lines.append(((p[0] - dy * d, p[1] + dx * d), (dx, dy)))
    out = []
    for i in range(n):
        (ap, ad), (bp, bd) = lines[(i + n - 1) % n], lines[i]
        den = ad[0] * bd[1] - ad[1] * bd[0]
        t = ((bp[0] - ap[0]) * bd[1] - (bp[1] - ap[1]) * bd[0]) / den
        out.append((ap[0] + ad[0] * t, ap[1] + ad[1] * t))
    return out


def _ring(piece, outer, inner, z0: float, z1: float) -> None:
    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        ax, ay = outer[i]
        bx, by = outer[j]
        cx, cy = inner[j]
        dx, dy = inner[i]
        piece.flat([(ax, ay, z1), (bx, by, z1), (cx, cy, z1), (dx, dy, z1)], (0.0, 0.0, 1.0))
        lo = math.hypot(bx - ax, by - ay)
        out = ((by - ay) / lo, -(bx - ax) / lo, 0.0)
        piece.flat([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)], out)
        piece.flat([(dx, dy, z0), (cx, cy, z0), (cx, cy, z1), (dx, dy, z1)], _scale(out, -1))


def _slab(piece, o, u, v, n, ur, vr, nr) -> None:
    def p(a, b, c):
        return _add(o, _add(_add(_scale(u, a), _scale(v, b)), _scale(n, c)))

    faces = [
        ([p(ur[0], vr[0], nr[1]), p(ur[1], vr[0], nr[1]), p(ur[1], vr[1], nr[1]), p(ur[0], vr[1], nr[1])], n),
        ([p(ur[0], vr[0], nr[0]), p(ur[1], vr[0], nr[0]), p(ur[1], vr[1], nr[0]), p(ur[0], vr[1], nr[0])], _scale(n, -1)),
        ([p(ur[1], vr[0], nr[0]), p(ur[1], vr[1], nr[0]), p(ur[1], vr[1], nr[1]), p(ur[1], vr[0], nr[1])], u),
        ([p(ur[0], vr[0], nr[0]), p(ur[0], vr[1], nr[0]), p(ur[0], vr[1], nr[1]), p(ur[0], vr[0], nr[1])], _scale(u, -1)),
        ([p(ur[0], vr[1], nr[0]), p(ur[1], vr[1], nr[0]), p(ur[1], vr[1], nr[1]), p(ur[0], vr[1], nr[1])], v),
        ([p(ur[0], vr[0], nr[0]), p(ur[1], vr[0], nr[0]), p(ur[1], vr[0], nr[1]), p(ur[0], vr[0], nr[1])], _scale(v, -1)),
    ]
    for pts, normal in faces:
        piece.flat(pts, normal)


# --- koło ruletki ---------------------------------------------------------------------------------------------------------------

def _wheel(parts: _Pieces, c, diameter: float) -> None:
    W = A["wheel"]
    R = diameter / 2
    S = 48
    wood = parts.of(W["wood"])

    def at(r, z):
        return (r * R, z * R)

    _revolve(wood, c, [at(0.86, 0), at(0.95, 0.05), at(1, 0.3), at(1, 0.42), at(0.97, 0.46), at(0.92, 0.46), at(0.9, 0.42), at(0.72, 0.34),
                       at(0.7, 0.33)], S)
    wood.disk(c, (0.0, 0.0, -1.0), 0.86 * R, S)
    red, black, green = parts.of(A["red"]), parts.of(A["black"]), parts.of(A["green"])
    n = len(WHEEL_NUMBERS)
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        z = c[2] + 0.33 * R

        def pt(r, a, z=z):
            return (c[0] + r * R * math.cos(a), c[1] + r * R * math.sin(a), z)

        v = WHEEL_NUMBERS[k]
        piece = green if v == 0 else red if v in RED_NUMBERS else black
        piece.flat([pt(0.62, a0), pt(0.7, a0), pt(0.7, a1), pt(0.62, a1)], (0.0, 0.0, 1.0))
    _revolve(wood, c, [at(0.62, 0.33), at(0.62, 0.3)], S)
    parts.of(W["pocket"]).annulus(_add(c, (0.0, 0.0, 0.3 * R)), (0.0, 0.0, 1.0), 0.52 * R, 0.62 * R, S)
    metal = parts.of(A["metal"])
    for k in range(n):
        a = 2 * math.pi * k / n
        z = c[2] + 0.3125 * R
        metal.beam((c[0] + 0.52 * R * math.cos(a), c[1] + 0.52 * R * math.sin(a), z), (c[0] + 0.62 * R * math.cos(a), c[1] + 0.62 * R * math.sin(a), z),
                   0.004 * R, 0.0125 * R, (-math.sin(a), math.cos(a), 0.0))
    for k in range(8):
        a = 2 * math.pi * k / 8 + math.pi / 8
        z = c[2] + (0.34 + (0.8 - 0.72) / 0.18 * 0.08 + 0.006) * R
        metal.beam((c[0] + 0.785 * R * math.cos(a), c[1] + 0.785 * R * math.sin(a), z), (c[0] + 0.815 * R * math.cos(a), c[1] + 0.815 * R * math.sin(a), z),
                   0.012 * R, 0.006 * R, (-math.sin(a), math.cos(a), 0.0))
    _revolve(wood, c, [at(0.52, 0.3), at(0.3, 0.37), at(0.14, 0.42), at(0.1, 0.44)], S)
    _revolve(parts.of(W["turret"]), c, [at(0.1, 0.44), at(0.1, 0.47), at(0.06, 0.5), at(0.085, 0.56), at(0.05, 0.62), at(0.075, 0.67), at(0.04, 0.73),
                                        at(0.065, 0.78), at(0.03, 0.84), at(0.03, 0.88), at(0, 0.88)], 24)
    parts.of(W["knob"]).sphere(_add(c, (0.0, 0.0, 0.9 * R)), (0.0, 0.0, 1.0), 0.03 * R, 6, 12)


# --- stół do ruletki ------------------------------------------------------------------------------------------------------------

def _roulette_table(parts: _Pieces, s: dict) -> None:
    R = A["roulette"]
    W, D = s["w"], s["d"]
    top = s["h"] - 0.05
    wood = parts.of(A["wood"])
    lx, ly, lh = D / 2 - R["leg_inset"], W / 2 - R["leg_inset"], R["leg"] / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            wood.box(sx * lx - lh, sx * lx + lh, sy * ly - lh, sy * ly + lh, 0.0, top - R["top"])
    ax, ay, t = lx + lh, ly + lh, 0.025
    az0, az1 = top - R["top"] - R["apron"], top - R["top"]
    wood.box(-ax, ax, ay - t, ay, az0, az1)
    wood.box(-ax, ax, -ay, -ay + t, az0, az1)
    wood.box(ax - t, ax, -ay + t, ay - t, az0, az1)
    wood.box(-ax, -ax + t, -ay + t, ay - t, az0, az1)
    wood.box(-D / 2, D / 2, -W / 2, W / 2, top - R["top"], top)
    zone = s["wheel_d"] + R["zone"]
    fx0, fx1 = -D / 2 + R["border"], D / 2 - R["rail"]
    fy0, fy1 = -W / 2 + R["rail"], W / 2 - R["rail"] - zone
    fz = top + 0.001
    parts.of(s["color"]).flat([(fx0, fy0, fz), (fx1, fy0, fz), (fx1, fy1, fz), (fx0, fy1, fz)], (0.0, 0.0, 1.0))
    rail = parts.of(A["rail"])
    rr = R["rail"] / 2
    fxr = D / 2 - rr
    rail.frustum((fxr, -W / 2 + rr, top), (fxr, W / 2 - rr, top), rr, rr, 16, False)
    for sy in (-1, 1):
        rail.frustum((-D / 2, sy * (W / 2 - rr), top), (fxr, sy * (W / 2 - rr), top), rr, rr, 16, True)
        rail.sphere((fxr, sy * (W / 2 - rr), top), (0.0, 0.0, 1.0), rr, 8, 16)
    cw0, ch0 = R["cell"]
    k = min(1.0, (fy1 - fy0 - 0.08) / (14 * cw0), (fx1 - fx0 - 0.08) / (5 * ch0))
    if k > 0.2:
        cw, ch = cw0 * k, ch0 * k
        yc, xc = (fy0 + fy1) / 2, (fx0 + fx1) / 2
        y_hi, y_lo, x_lo = yc + 7 * cw, yc - 7 * cw, xc - 2.5 * ch
        z = fz + 0.0005
        lw = 0.005
        gold = parts.of(A["print"])
        for r in (0, 3):
            _strip(gold, (x_lo + r * ch, y_lo), (x_lo + r * ch, y_hi), z, lw)
        for r in (1, 2):
            _strip(gold, (x_lo + r * ch, y_lo), (x_lo + r * ch, y_hi - cw), z, lw)
        for r in (4, 5):
            _strip(gold, (x_lo + r * ch, y_hi - 13 * cw), (x_lo + r * ch, y_hi - cw), z, lw)
        _strip(gold, (x_lo, y_hi), (x_lo + 3 * ch, y_hi), z, lw)
        _strip(gold, (x_lo, y_hi - cw), (x_lo + 5 * ch, y_hi - cw), z, lw)
        for b in range(1, 12):
            y = y_hi - (b + 1) * cw
            _strip(gold, (x_lo, y), (x_lo + 3 * ch, y), z, lw)
            if b % 4 == 0:
                _strip(gold, (x_lo + 3 * ch, y), (x_lo + 4 * ch, y), z, lw)
            if b % 2 == 0:
                _strip(gold, (x_lo + 4 * ch, y), (x_lo + 5 * ch, y), z, lw)
        _strip(gold, (x_lo, y_hi - 13 * cw), (x_lo + 5 * ch, y_hi - 13 * cw), z, lw)
        _strip(gold, (x_lo, y_lo), (x_lo + 3 * ch, y_lo), z, lw)
        red, black = parts.of(A["red"]), parts.of(A["black"])
        _oval(parts.of(A["green"]), (x_lo + 1.5 * ch, y_hi - 0.5 * cw), 0.6 * ch, 0.32 * cw, z, 8)
        for col in range(12):
            for row in range(3):
                n = 3 * col + 3 - row
                _oval(red if n in RED_NUMBERS else black, (x_lo + (row + 0.5) * ch, y_hi - (col + 1.5) * cw), 0.3 * ch, 0.32 * cw, z, 8)
        _oval(red, (x_lo + 4.5 * ch, y_hi - 6 * cw), 0.35 * ch, 0.7 * cw, z, 4)
        _oval(black, (x_lo + 4.5 * ch, y_hi - 8 * cw), 0.35 * ch, 0.7 * cw, z, 4)
    if s["wheel"]:
        _wheel(parts, ((fx0 + fx1) / 2, W / 2 - R["rail"] - zone / 2, top), s["wheel_d"])
    if s["chips"]:
        for i in range(5):
            y = fy1 - 0.05 - 0.05 * i
            parts.of(A["chips"][i]).frustum((-D / 2 + 0.14, y, fz), (-D / 2 + 0.14, y, fz + 0.033), 0.02, 0.02, 16)


# --- stoły Hot Casino (blackjack, poker) ----------------------------------------------------------------------------------------

def hot_casino_outline(W: float, D: float):
    c = 0.05 * W
    x0, h = -D / 2, W / 2
    return [(x0, -(h - c)), (x0 + c, -h), (x0 + 0.62 * D, -0.78 * h), (D / 2, -0.42 * h), (D / 2, 0.42 * h), (x0 + 0.62 * D, 0.78 * h), (x0 + c, h),
            (x0, h - c)]


def _hot_casino_table(parts: _Pieces, s: dict) -> None:
    C = A["hot_casino"]
    W, D, H = s["w"], s["d"], s["h"]
    outline = hot_casino_outline(W, D)
    inner = _inset(outline, C["border"])
    wood = parts.of(A["wood"])
    for u, v in ((0.2, -0.7), (0.2, 0.7), (0.72, -0.5), (0.72, 0.5)):
        x, y = -D / 2 + u * D, v * W / 2
        wood.box(x - C["leg"] / 2, x + C["leg"] / 2, y - C["leg"] / 2, y + C["leg"] / 2, 0.0, H - C["top"])
    wood.prism_z(outline, H - C["top"], H - 0.004)
    _ring(wood, outline, inner, H - 0.004, H)
    parts.of(s["color"]).flat([(x, y, H - 0.0035) for x, y in inner], (0.0, 0.0, 1.0))
    gold = parts.of(A["print"])
    ex, a, b, z = -D / 2 + 0.05 * W, D - 0.05 * W, W / 2, H - 0.003

    def point_at(q, deg):
        f = deg * math.pi / 180
        return (ex + q * a * math.cos(f), q * b * math.sin(f))

    def box(q, deg, ht, hn):
        cx, cy = point_at(q, deg)
        f = deg * math.pi / 180
        tl = math.hypot(-a * math.sin(f), b * math.cos(f))
        t = (-a * math.sin(f) / tl, b * math.cos(f) / tl)
        nn = (t[1], -t[0])

        def corner(st, sn):
            return (cx + t[0] * ht * st + nn[0] * hn * sn, cy + t[1] * ht * st + nn[1] * hn * sn)

        pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
        for i in range(4):
            _strip(gold, pts[i], pts[(i + 1) % 4], z, 0.005)

    def arc(q, start, end):
        steps = 20
        for i in range(steps):
            _strip(gold, point_at(q, start + (end - start) * i / steps), point_at(q, start + (end - start) * (i + 1) / steps), z, 0.004)

    if s["type"] == "blackjack":
        for k in range(7):
            box(0.66, -72 + 24 * k, 0.06, 0.042)
        arc(0.4, -60, 60)
        arc(0.47, -60, 60)
    else:
        for k in range(5):
            box(0.72, -60 + 30 * k, 0.05, 0.035)
            box(0.56, -60 + 30 * k, 0.05, 0.035)
        arc(0.4, -65, 65)
    if s["chips"]:
        x0 = -D / 2 + 0.03
        wood.box(x0, x0 + 0.14, -0.21, 0.21, H, H + 0.025)
        for k in range(10):
            y = -0.18 + 0.04 * k
            parts.of(A["chips"][k % 5]).frustum((x0 + 0.01, y, H + 0.025), (x0 + 0.13, y, H + 0.025), 0.019, 0.019, 16)
        if s["type"] == "blackjack":
            wood.box(-D / 2 + 0.05, -D / 2 + 0.37, -0.31 * W - 0.08, -0.31 * W + 0.08, H, H + 0.11)


# --- stół okrągły Texas Hold'em -------------------------------------------------------------------------------------------------

def _texas_table(parts: _Pieces, s: dict) -> None:
    T = A["texas"]
    R, H = s["w"] / 2, s["h"]
    rail = parts.of(A["rail"])
    _revolve(rail, (0.0, 0.0, 0.0), [(R - 0.03, H - 0.075), (R - 0.005, H - 0.06), (R, H - 0.035), (R - 0.02, H - 0.008), (R - 0.06, H),
                                     (R - 0.11, H - 0.006), (R - 0.135, H - 0.025), (R - T["rail"], H - 0.045)], 64)
    rail.disk((0.0, 0.0, H - 0.075), (0.0, 0.0, -1.0), R - 0.03, 64)
    fr, fz = R - T["rail"], H - 0.045
    parts.of(s["color"]).disk((0.0, 0.0, fz), (0.0, 0.0, 1.0), fr, 64)
    dots = parts.of(T["dots"])
    for k in range(64):
        a = 2 * math.pi * k / 64
        _oval(dots, (0.62 * fr * math.cos(a), 0.62 * fr * math.sin(a)), 0.004, 0.004, fz + 0.0005, 6)
    parts.of(A["red"]).flat([(-0.0225, -0.08, fz + 0.0005), (0.0225, -0.08, fz + 0.0005), (0.0225, 0.08, fz + 0.0005), (-0.0225, 0.08, fz + 0.0005)],
                            (0.0, 0.0, 1.0))
    gold = parts.of(A["print"])
    lz = fz + 0.0008
    for a, b in (((-0.0225, -0.08), (0.0225, -0.08)), ((0.0225, -0.08), (0.0225, 0.08)), ((0.0225, 0.08), (-0.0225, 0.08)),
                 ((-0.0225, 0.08), (-0.0225, -0.08))):
        _strip(gold, a, b, lz, 0.004)
    tube = parts.of(A["rail"])
    fx, fy, zt = 0.5 * R, 0.5 * R, H - 0.075
    for sx in (-1, 1):
        for sy in (-1, 1):
            tube.frustum((sx * fx, sy * fy, 0.03), (sx * fx, sy * fy, zt), T["tube"], T["tube"], 12, False)
            tube.frustum((sx * fx, sy * fy, 0.0), (sx * fx, sy * fy, 0.03), 0.016, 0.016, 12)
            tube.frustum((sx * fx, sy * fy, 0.42), (sx * 0.08, sy * fy, zt - 0.01), 0.009, 0.009, 10, False)
        tube.frustum((sx * fx, -fy, zt - 0.025), (sx * fx, fy, zt - 0.025), T["tube"], T["tube"], 12, False)
    if s["chips"]:
        for i in range(5):
            a = 2 * math.pi * i / 5 + math.pi / 5
            c = (0.4 * fr * math.cos(a), 0.4 * fr * math.sin(a), fz)
            parts.of(A["chips"][i]).frustum(c, _add(c, (0.0, 0.0, 0.033)), 0.02, 0.02, 16)


# --- fotolustro z lampą ---------------------------------------------------------------------------------------------------------

def _mirror_top(s: dict):
    """Pochylenie przodu skrzyni fotolustra (tangens) i przednia krawędź wierzchu (x)."""
    tan = min(math.tan(A["mirror"]["tilt"] * math.pi / 180), (s["d"] - 0.1) / s["h"])
    return tan, s["d"] / 2 - s["h"] * tan


def lamp_spot(s: dict):
    """Oś sztycy lampy na wierzchu fotolustra: w połowie wierzchu, 12 cm od boku po stronie ``side`` (z lewej — −y)."""
    _tan, xt = _mirror_top(s)
    return ((-s["d"] / 2 + xt) / 2, (-1 if s["side"] == "left" else 1) * (s["w"] / 2 - A["lamp"]["mount"]["inset"]))


def _lamp_aim(s: dict):
    lx, ly = lamp_spot(s)
    head = (lx, ly, s["h"] + A["lamp"]["mount"]["raise"])
    a = _unit(_sub((s["d"] / 2 + 1.2, 0.0, 1.4), head))
    sd = _unit(_cross(a, (0.0, 0.0, 1.0)))
    return head, a, sd, _cross(sd, a)


def _mirror_booth(parts: _Pieces, s: dict) -> None:
    M = A["mirror"]
    W, D, H = s["w"], s["d"], s["h"]
    tan, xt = _mirror_top(s)
    tilt = math.atan(tan)
    body = parts.of(M["body"])
    side = [(-D / 2, 0.0), (D / 2, 0.0), (xt, H), (-D / 2, H)]
    for sy in (-1, 1):
        body.flat([(x, sy * W / 2, z) for x, z in side], (0.0, float(sy), 0.0))
    body.flat([(-D / 2, -W / 2, 0.0), (D / 2, -W / 2, 0.0), (D / 2, W / 2, 0.0), (-D / 2, W / 2, 0.0)], (0.0, 0.0, -1.0))
    body.flat([(-D / 2, -W / 2, H), (xt, -W / 2, H), (xt, W / 2, H), (-D / 2, W / 2, H)], (0.0, 0.0, 1.0))
    body.flat([(-D / 2, -W / 2, 0.0), (-D / 2, W / 2, 0.0), (-D / 2, W / 2, H), (-D / 2, -W / 2, H)], (-1.0, 0.0, 0.0))
    trim = parts.of(M["trim"])
    e = M["edge"]
    edges = [(-D / 2, e), (D / 2 - e * tan, e), (xt, H), (-D / 2, H)]
    for x, z in edges:
        trim.beam((x, -W / 2, z), (x, W / 2, z), e, e, (1.0, 0.0, 0.0))
    for sy in (-1, 1):
        for i in range(1, 4):
            x0, z0 = edges[i]
            x1, z1 = edges[(i + 1) % 4]
            trim.beam((x0, sy * W / 2, z0), (x1, sy * W / 2, z1), e, e, (0.0, 1.0, 0.0))
        for z in (0.35, 1.1):
            if z > H - 0.1:
                continue
            y = sy * (W / 2 + 0.001)
            trim.flat([(-0.11, y, z - 0.035), (0.01, y, z - 0.035), (0.01, y, z + 0.035), (-0.11, y, z + 0.035)], (0.0, float(sy), 0.0))
            yy = sy * (W / 2 + 0.0015)
            body.flat([(-0.09, yy, z - 0.0175), (-0.01, yy, z - 0.0175), (-0.01, yy, z + 0.0175), (-0.09, yy, z + 0.0175)], (0.0, float(sy), 0.0))
    u = (-math.sin(tilt), 0.0, math.cos(tilt))
    v = (0.0, 1.0, 0.0)
    n = (math.cos(tilt), 0.0, math.sin(tilt))
    o = (D / 2, 0.0, 0.0)
    lf = H / math.cos(tilt)
    _slab(parts.of(M["frame_color"]), o, u, v, n, (0.0, lf), (-W / 2, W / 2), (0.0, M["slab"]))

    def g(a, b):
        return _add(o, _add(_add(_scale(u, a), _scale(v, b)), _scale(n, M["slab"] + 0.001)))

    f = M["frame"]
    parts.of(M["glass"]).flat([g(f, -W / 2 + f), g(lf - f, -W / 2 + f), g(lf - f, W / 2 - f), g(f, W / 2 - f)], n)
    if s["lamp"]:
        _lamp(parts, s)


def _lamp(parts: _Pieces, s: dict) -> None:
    """Lampa z czaszą na wierzchu fotolustra (jak ``lamp`` w CRM): płytka i krótka sztyca, kołnierz, głowica skierowana na miejsce
    przed lustrem."""
    P = A["lamp"]
    K = P["mount"]
    lx, ly = lamp_spot(s)
    H = s["h"] + K["raise"]
    black = parts.of(P["black"])
    half = K["plate"] / 2
    black.box(lx - half, lx + half, ly - half, ly + half, s["h"], s["h"] + K["plate_h"])
    black.frustum((lx, ly, s["h"] + K["plate_h"]), (lx, ly, H - 0.13), K["post"], K["post"], 12, False)
    black.frustum((lx, ly, H - 0.13), (lx, ly, H - 0.105), 0.02, 0.02, 12)
    head, a, sd, up = _lamp_aim(s)
    hl, hw, hh = P["head"]
    black.beam(_sub(head, _scale(a, hl / 2)), _add(head, _scale(a, hl / 2)), hw / 2, hh / 2, sd)
    for t in (-0.08, 0.08):
        black.beam(_add(head, _add(_scale(up, hh / 2), _scale(a, t))), _add(head, _add(_scale(up, 0.13), _scale(a, t))), 0.008, 0.008, sd)
    black.beam(_add(head, _add(_scale(up, 0.13), _scale(a, -0.08))), _add(head, _add(_scale(up, 0.13), _scale(a, 0.08))), 0.012, 0.012, sd)
    black.frustum(_add(head, _scale(a, hl / 2)), _add(head, _scale(a, hl / 2 + 0.03)), 0.055, 0.055, 16, False)
    diameter, depth = P["dish"]
    r = diameter / 2
    black.frustum(_add(head, _scale(a, hl / 2 + 0.03)), _add(head, _scale(a, hl / 2 + 0.03 + depth)), 0.06, r, 32, False)
    parts.of(P["diffuser"]).disk(_add(head, _scale(a, hl / 2 + 0.03 + depth)), a, r, 32)


# --- ścianka dmuchana -----------------------------------------------------------------------------------------------------------

def _wall_axis(s: dict):
    c = s["w"] - s["d"]
    sag = s["curve"]
    straight = sag < 0.005
    rho = 0.0 if straight else c * c / 4 / (2 * sag) + sag / 2
    length = c if straight else 2 * rho * math.asin(c / 2 / rho)
    cx = rho - sag / 2

    def at(u):
        if straight:
            return (0.0, u), (1.0, 0.0)
        return (cx - rho * math.cos(u / rho), rho * math.sin(u / rho)), (math.cos(u / rho), -math.sin(u / rho))

    return length, at


def _inflatable_wall(parts: _Pieces, s: dict) -> None:
    piece = parts.of(s["color"])
    length, at = _wall_axis(s)
    r = s["d"] / 2
    for sg in (-1, 1):
        p, _ = at(sg * length / 2)
        piece.frustum((p[0], p[1], r), (p[0], p[1], s["h"] - r), r, r, 16, False)
        piece.sphere((p[0], p[1], r), (0.0, 0.0, 1.0), r, 8, 16)
        piece.sphere((p[0], p[1], s["h"] - r), (0.0, 0.0, 1.0), r, 8, 16)
    sub = 4
    nu, nz = A["wall"]["cols"] * sub, A["wall"]["rows"] * sub
    ua, ub = -length / 2 + r, length / 2 - r
    z0, z1 = 0.03, s["h"] - 0.03
    core = 0.4 * r

    def off(i, j):
        return core + (r - core) * math.sqrt(math.sin(math.pi * (i % sub) / sub) * math.sin(math.pi * (j % sub) / sub))

    axis = [at(ua + (ub - ua) * i / nu) for i in range(nu + 1)]
    for sg in (1, -1):
        grid = []
        for i, (p, n) in enumerate(axis):
            col = []
            for j in range(nz + 1):
                f = sg * off(i, j)
                col.append((p[0] + n[0] * f, p[1] + n[1] * f, z0 + (z1 - z0) * j / nz))
            grid.append(col)
        normals = []
        for i in range(nu + 1):
            col = []
            for j in range(nz + 1):
                du = _sub(grid[min(nu, i + 1)][j], grid[max(0, i - 1)][j])
                dz = _sub(grid[i][min(nz, j + 1)], grid[i][max(0, j - 1)])
                nv = _unit(_cross(du, dz))
                out = (axis[i][1][0] * sg, axis[i][1][1] * sg, 0.0)
                col.append(_scale(nv, -1) if _dot(nv, out) < 0 else nv)
            normals.append(col)
        for i in range(nu):
            for j in range(nz):
                _tri(piece, grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], normals[i][j], normals[i + 1][j], normals[i + 1][j + 1])
                _tri(piece, grid[i][j], grid[i + 1][j + 1], grid[i][j + 1], normals[i][j], normals[i + 1][j + 1], normals[i][j + 1])
    for i in range(nu):
        (ap, an), (bp, bn) = axis[i], axis[i + 1]
        for z, nzv in ((z1, 1.0), (z0, -1.0)):
            piece.flat([
                (ap[0] + an[0] * core, ap[1] + an[1] * core, z), (bp[0] + bn[0] * core, bp[1] + bn[1] * core, z),
                (bp[0] - bn[0] * core, bp[1] - bn[1] * core, z), (ap[0] - an[0] * core, ap[1] - an[1] * core, z),
            ], (0.0, 0.0, nzv))


# --- bryła ----------------------------------------------------------------------------------------------------------------------

def attraction_parts(spec: dict):
    """Części atrakcji (kolor, wierzchołki trójkątów, normalne) — jak ``attractionMeshes`` w CRM; ``spec`` z ``check_spec``."""
    parts = _Pieces()
    kind = spec["type"]
    if kind == "roulette":
        _roulette_table(parts, spec)
    elif kind in ("blackjack", "poker"):
        _hot_casino_table(parts, spec)
    elif kind == "texas":
        _texas_table(parts, spec)
    elif kind == "wheel":
        _wheel(parts, (0.0, 0.0, 0.0), spec["wheel_d"])
    elif kind == "mirror":
        _mirror_booth(parts, spec)
    else:
        _inflatable_wall(parts, spec)
    return parts.done()


def attraction_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(attraction_parts(spec))


__all__ = ["TYPES", "SIDES", "WHEEL_NUMBERS", "RED_NUMBERS", "check_spec", "wheel_height", "hot_casino_outline", "lamp_spot",
           "attraction_parts", "attraction_mesh"]
