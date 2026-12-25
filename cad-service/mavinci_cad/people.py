"""Postacie na scenie (u472, rodzaj ``person``) — te same bryły i liczby co ``visualizationPeople.ts`` w CRM
i ``VisualizationPeople.swift`` na Macu: DJ (słuchawki przy uchu), wokalista (mikrofon przy ustach), gitarzysta, basista,
perkusista (na stołku za zestawem perkusyjnym) i klawiszowiec (klawiatura 88 klawiszy na statywie X). Postać przodem w +x,
stopy na z = 0, środek w (0, 0); budowana dla wzrostu 178 cm i skalowana do wzrostu z CRM razem z instrumentem.
Od u476 postać kobiety (``body: "female"``): węższe ramiona, talia i szersze biodra, długie włosy; wokalistka w sukience do kolan.
Od u559 postacie tańczące (``dancer_parts``, bawiący się goście): postawy taneczne ``DANCE_POSES`` (solo i w parze), kobieta w sukience
albo w spodniach; siatka w skali 178 cm, ubranie w kolorze z listy osób (w CRM — ``DANCER_OUTFIT`` podmieniany na kolor osoby).
"""

from __future__ import annotations

import math
import re

import trimesh

from .structures import _Pieces, to_mesh

ROLES = ("dj", "vocalist", "guitarist", "bassist", "drummer", "keyboardist")
BODIES = ("male", "female")
HEIGHT = (1.5, 2.0)
BASE = 1.78
P = {
    "skin": "#d1a684", "hair": "#2b2119", "hair_female": "#4a2f1d", "pants": "#2c3440", "shoes": "#141414",
    "maple": "#c9a46b", "rosewood": "#3a2418", "guard": "#efede6", "chrome": "#c8ccd0", "black": "#121214", "head": "#efeee9",
    "bronze": "#c9a24a", "white": "#f2f2ee", "stick": "#d8b98a", "grille": "#a9adb3",
}
_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def check_spec(p: dict, name: str = "Postać") -> dict:
    """Ustawienia postaci z CRM (``params`` elementu ``person``) — sprawdzone; błąd — ``ValueError``."""
    role = p.get("role")
    if role not in ROLES:
        raise ValueError(f"{name}: role musi być jednym z {', '.join(ROLES)}.")
    body = p.get("body", "male")
    if body not in BODIES:
        raise ValueError(f"{name}: body musi być jednym z {', '.join(BODIES)}.")
    try:
        height = float(p.get("height"))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name}: height musi być liczbą.") from exc
    if not math.isfinite(height) or not HEIGHT[0] <= height <= HEIGHT[1]:
        raise ValueError(f"{name}: wzrost od {HEIGHT[0]:g} do {HEIGHT[1]:g} m.")
    for key in ("color", "accent"):
        if not isinstance(p.get(key), str) or not _HEX.match(p[key]):
            raise ValueError(f"{name}: {key} musi być w zapisie #rrggbb.")
    return {"role": role, "body": body, "height": height, "color": p["color"].lower(), "accent": p["accent"].lower()}


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def _unit(a):
    n = math.hypot(a[0], a[1], a[2])
    return (0.0, 0.0, 0.0) if n < 1e-12 else (a[0] / n, a[1] / n, a[2] / n)


def _ellipsoid(piece, c, r, rings: int = 10, sides: int = 16) -> None:
    """Elipsoida o osiach x, y, z (jak ``ellipsoid`` w CRM): pierścienie od dołu do góry, normalne z gradientu."""
    def pt(i, j):
        th = -math.pi / 2 + math.pi * i / rings
        ph = 2 * math.pi * j / sides
        return (c[0] + r[0] * math.cos(th) * math.cos(ph), c[1] + r[1] * math.cos(th) * math.sin(ph), c[2] + r[2] * math.sin(th))

    def nr(p):
        return _unit(((p[0] - c[0]) / (r[0] * r[0]), (p[1] - c[1]) / (r[1] * r[1]), (p[2] - c[2]) / (r[2] * r[2])))

    for i in range(rings):
        for j in range(sides):
            a, b, e, d = pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j)
            if i > 0:
                piece.tri(a, b, e, nr(a), nr(b), nr(e))
            if i < rings - 1:
                piece.tri(a, e, d, nr(a), nr(e), nr(d))


def _ball(piece, c, r: float) -> None:
    _ellipsoid(piece, c, (r, r, r), 6, 12)


def _loft(piece, rings, sides: int = 18, caps: bool = True) -> None:
    """Bryła z pierścieni eliptycznych (x, y, z, półoś x, półoś y) od dołu do góry (jak ``loft`` w CRM)."""
    def pt(i, j):
        x, y, z, rx, ry = rings[i]
        ph = 2 * math.pi * j / sides
        return (x + rx * math.cos(ph), y + ry * math.sin(ph), z)

    def nr(i, j):
        rx, ry = rings[i][3], rings[i][4]
        ph = 2 * math.pi * j / sides
        t1 = (-rx * math.sin(ph), ry * math.cos(ph), 0.0)
        t2 = _sub(pt(min(len(rings) - 1, i + 1), j), pt(max(0, i - 1), j))
        return _unit((t1[1] * t2[2] - t1[2] * t2[1], t1[2] * t2[0] - t1[0] * t2[2], t1[0] * t2[1] - t1[1] * t2[0]))

    for i in range(len(rings) - 1):
        for j in range(sides):
            piece.tri(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), nr(i, j), nr(i, j + 1), nr(i + 1, j + 1))
            piece.tri(pt(i, j), pt(i + 1, j + 1), pt(i + 1, j), nr(i, j), nr(i + 1, j + 1), nr(i + 1, j))
    if not caps:
        return
    piece.flat([pt(0, j) for j in range(sides)], (0.0, 0.0, -1.0))
    piece.flat([pt(len(rings) - 1, j) for j in range(sides)], (0.0, 0.0, 1.0))


PELVIS = [(0.84, 0.0, 0.095, 0.14), (0.9, 0.0, 0.11, 0.165), (0.97, 0.0, 0.11, 0.165), (1.03, 0.0, 0.105, 0.155)]
TORSO = [(1.0, 0.0, 0.112, 0.162), (1.1, 0.0, 0.105, 0.152), (1.2, 0.005, 0.112, 0.163), (1.3, 0.012, 0.125, 0.182),
         (1.38, 0.01, 0.122, 0.19), (1.44, 0.0, 0.105, 0.185), (1.48, 0.0, 0.08, 0.15), (1.5, 0.0, 0.05, 0.07)]
# Kobieta (u476, w skali postaci 178 cm): szersze biodra, wąska talia, biust, węższe ramiona; spódnica sukienki do kolan.
PELVIS_F = [(0.84, 0.0, 0.1, 0.15), (0.9, 0.0, 0.115, 0.18), (0.97, 0.0, 0.11, 0.175), (1.03, 0.0, 0.1, 0.16)]
TORSO_F = [(1.0, 0.0, 0.105, 0.165), (1.1, 0.0, 0.092, 0.132), (1.2, 0.008, 0.1, 0.142), (1.28, 0.03, 0.13, 0.158),
           (1.35, 0.025, 0.12, 0.165), (1.42, 0.0, 0.1, 0.165), (1.47, 0.0, 0.075, 0.13), (1.5, 0.0, 0.045, 0.06)]
SKIRT = [(1.0, 0.0, 0.108, 0.162), (0.9, 0.0, 0.125, 0.185), (0.75, 0.0, 0.15, 0.215), (0.58, 0.0, 0.175, 0.24), (0.5, 0.0, 0.18, 0.245)]
SHOULDER_IN = 0.02


def _standing(left, right):
    return {
        "dz": 0.0, "lean": 0.0, "neck": ((0.0, 0.0, 1.47), (0.005, 0.0, 1.56)), "head": (0.01, 0.0, 1.635),
        "arms": (dict(shoulder=(0.0, 0.185, 1.44), **left), dict(shoulder=(0.0, -0.185, 1.44), **right)),
        "legs": (dict(hip=(0.0, 0.09, 0.93), knee=(0.02, 0.1, 0.5), ankle=(0.0, 0.11, 0.085)),
                 dict(hip=(0.0, -0.09, 0.93), knee=(0.02, -0.1, 0.5), ankle=(0.0, -0.11, 0.085))),
    }


def _pose(role: str):
    if role == "dj":
        return _standing(dict(elbow=(0.03, 0.33, 1.36), wrist=(0.0, 0.17, 1.55), tip=(0.0, 0.115, 1.64)),
                         dict(elbow=(0.1, -0.26, 1.17), wrist=(0.32, -0.17, 1.03), tip=(0.47, -0.14, 1.0)))
    if role == "vocalist":
        return _standing(dict(elbow=(0.03, 0.26, 1.17), wrist=(0.12, 0.3, 0.97), tip=(0.16, 0.31, 0.83)),
                         dict(elbow=(0.06, -0.26, 1.2), wrist=(0.16, -0.1, 1.4), tip=(0.15, -0.03, 1.47)))
    if role == "guitarist":
        return _standing(dict(elbow=(0.15, 0.31, 1.13), wrist=(0.12, 0.47, 1.16), tip=(0.185, 0.53, 1.2)),
                         dict(elbow=(0.03, -0.27, 1.16), wrist=(0.17, -0.12, 1.02), tip=(0.22, -0.02, 0.98)))
    if role == "bassist":
        return _standing(dict(elbow=(0.15, 0.31, 1.11), wrist=(0.12, 0.49, 1.17), tip=(0.185, 0.55, 1.22)),
                         dict(elbow=(0.03, -0.27, 1.13), wrist=(0.17, -0.12, 0.98), tip=(0.22, -0.02, 0.94)))
    if role == "keyboardist":
        return _standing(dict(elbow=(0.1, 0.26, 1.18), wrist=(0.3, 0.21, 1.03), tip=(0.38, 0.2, 1.012)),
                         dict(elbow=(0.1, -0.26, 1.18), wrist=(0.3, -0.19, 1.03), tip=(0.38, -0.17, 1.012)))
    return {
        "dz": -0.31, "lean": 0.09, "neck": ((0.025, 0.0, 1.16), (0.03, 0.0, 1.25)), "head": (0.04, 0.0, 1.325),
        "arms": (dict(shoulder=(0.02, 0.185, 1.13), elbow=(0.16, 0.27, 0.9), wrist=(0.32, 0.16, 0.79), tip=(0.37, 0.14, 0.77)),
                 dict(shoulder=(0.02, -0.185, 1.13), elbow=(0.14, -0.22, 0.9), wrist=(0.33, 0.04, 0.86), tip=(0.38, 0.1, 0.87))),
        "legs": (dict(hip=(0.0, 0.09, 0.62), knee=(0.38, 0.24, 0.57), ankle=(0.43, 0.31, 0.085)),
                 dict(hip=(0.0, -0.09, 0.62), knee=(0.4, -0.14, 0.57), ankle=(0.45, -0.12, 0.085))),
    }


def _limb(piece, pts, radii) -> None:
    for k in range(len(pts) - 1):
        piece.frustum(pts[k], pts[k + 1], radii[k], radii[k + 1], 12, False)


def _figure(parts: _Pieces, spec: dict, p: dict, dressed: bool | None = None) -> None:
    female = spec.get("body") == "female"
    # Wokalistka (u476) w sukience; tańcząca kobieta (u559) — z ``dressed``.
    dress = (female and spec["role"] == "vocalist") if dressed is None else dressed
    skin = parts.of(P["skin"])
    hair = parts.of(P["hair_female"] if female else P["hair"])
    shirt = parts.of(spec["color"])
    pants = skin if dress else parts.of(P["pants"])
    shoes = parts.of(P["shoes"])
    _ellipsoid(skin, p["head"], (0.08, 0.07, 0.105) if female else (0.085, 0.075, 0.11))
    _ellipsoid(hair, _add(p["head"], (-0.022, 0.0, 0.043)), (0.088, 0.079, 0.098) if female else (0.09, 0.08, 0.1))
    if female:
        _ellipsoid(hair, _add(p["head"], (-0.05, 0.0, -0.1)), (0.06, 0.088, 0.17))
    _ellipsoid(skin, _add(p["head"], (0.08 if female else 0.085, 0.0, -0.005)), (0.02, 0.012, 0.025), 6, 10)
    skin.frustum(p["neck"][0], p["neck"][1], 0.042 if female else 0.05, 0.04 if female else 0.048, 12, False)

    def ring(r):
        z, x, rx, ry = r
        return (x + p["lean"] * (z - 0.93), 0.0, z + p["dz"], rx, ry)

    _loft(shirt if dress else pants, [ring(r) for r in (PELVIS_F if female else PELVIS)])
    _loft(shirt, [ring(r) for r in (TORSO_F if female else TORSO)])
    if dress:
        _loft(shirt, [ring(r) for r in SKIRT])
    for a in p["arms"]:
        sh = a["shoulder"]
        if female:
            sh = (sh[0], sh[1] - (1.0 if sh[1] > 0 else -1.0 if sh[1] < 0 else 0.0) * SHOULDER_IN, sh[2])
        top = skin if dress else shirt
        _ball(top, sh, 0.048 if female else 0.055)
        _limb(top, [sh, a["elbow"]], [0.042, 0.035] if female else [0.048, 0.04])
        _ball(skin, a["elbow"], 0.034 if female else 0.038)
        _limb(skin, [a["elbow"], a["wrist"], a["tip"]], [0.034, 0.026, 0.02] if female else [0.038, 0.03, 0.022])
        _ball(skin, a["tip"], 0.02 if female else 0.022)
    for leg in p["legs"]:
        _ball(pants, leg["hip"], 0.072 if female else 0.075)
        _limb(pants, [leg["hip"], leg["knee"]], [0.072, 0.05] if female else [0.075, 0.055])
        _ball(pants, leg["knee"], 0.05 if female else 0.055)
        _limb(pants, [leg["knee"], leg["ankle"]], [0.046, 0.034] if female else [0.052, 0.04])
        if female:
            _ellipsoid(shoes, (leg["ankle"][0] + 0.05, leg["ankle"][1], 0.04), (0.115, 0.042, 0.04), 6, 12)
        else:
            _ellipsoid(shoes, (leg["ankle"][0] + 0.06, leg["ankle"][1], 0.045), (0.13, 0.052, 0.045), 6, 12)


def _turn(p, pivot, axis, angle: float):
    k = _unit(axis)
    v = _sub(p, pivot)
    c, s = math.cos(angle), math.sin(angle)
    kv = (k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0])
    d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2]
    return _add(pivot, _add(_add(_mul(v, c), _mul(kv, s)), _mul(k, d * (1 - c))))


def _ellipse(cx: float, cy: float, rx: float, ry: float, n: int = 20):
    return [(cx + rx * math.cos(2 * math.pi * k / n), cy + ry * math.sin(2 * math.pi * k / n)) for k in range(n)]


def _guitar(parts: _Pieces, spec: dict, bass: bool) -> None:
    body = parts.of(spec["accent"])
    maple = parts.of(P["maple"])
    board = parts.of(P["rosewood"])
    guard = parts.of(P["guard"])
    metal = parts.of(P["chrome"])
    black = parts.of(P["black"])
    c = (0.16, -0.03, 0.95) if bass else (0.16, -0.02, 1.0)
    rise = math.radians(25 if bass else 20)
    G = ({"lower": (0.175, 0.15), "upper": (0.15, 0.12), "join": 0.2, "scale": 0.86, "head": 0.2, "strings": 4} if bass
         else {"lower": (0.165, 0.13), "upper": (0.14, 0.11), "join": 0.18, "scale": 0.65, "head": 0.18, "strings": 6})
    t = 0.0225
    mark = parts.mark()
    body.prism_z(_ellipse(c[0], c[1] - 0.06, G["lower"][0], G["lower"][1]), c[2] - t, c[2] + t)
    body.prism_z(_ellipse(c[0], c[1] + 0.1, G["upper"][0], G["upper"][1]), c[2] - t + 0.001, c[2] + t - 0.001)
    guard.prism_z(_ellipse(c[0] + 0.02, c[1] - 0.02, 0.11, 0.1), c[2] + t, c[2] + t + 0.002)
    y0 = c[1] + G["join"] - 0.06
    y1 = c[1] + G["join"] + G["scale"]
    maple.box(c[0] - 0.022, c[0] + 0.022, y0, y1, c[2] + t - 0.01, c[2] + t + 0.012)
    board.box(c[0] - 0.024, c[0] + 0.024, c[1] + G["join"], y1, c[2] + t + 0.012, c[2] + t + 0.018)
    maple.box(c[0] - 0.045, c[0] + 0.045, y1, y1 + G["head"], c[2] + t - 0.004, c[2] + t + 0.012)
    half = G["strings"] // 2
    for k in range(G["strings"]):
        y = y1 + 0.03 + (k % half) * ((G["head"] - 0.05) / (G["strings"] / 2 - 0.5))
        side = -1 if k < G["strings"] / 2 else 1
        x = c[0] + side * 0.045
        metal.frustum((x, y, c[2] + t + 0.004), (x + side * 0.018, y, c[2] + t + 0.004), 0.006, 0.006, 8, True)
    for dy in ((-0.02,) if bass else (-0.11, -0.03, 0.05)):
        black.box(c[0] - 0.038, c[0] + 0.038, c[1] + dy - 0.012, c[1] + dy + 0.012, c[2] + t + 0.002, c[2] + t + 0.008)
    metal.box(c[0] - 0.04, c[0] + 0.04, c[1] - 0.17, c[1] - 0.14, c[2] + t, c[2] + t + 0.01)
    for k in (0, 1):
        x, y = c[0] + 0.1 + 0.03 * k, c[1] - 0.16 + 0.05 * k
        metal.frustum((x, y, c[2] + t), (x, y, c[2] + t + 0.014), 0.011, 0.01, 10, True)
    parts.rotate_since(mark, c, (0.0, 1.0, 0.0), math.pi / 2)
    parts.rotate_since(mark, c, (1.0, 0.0, 0.0), rise)

    def place(p):
        return _turn(_turn(p, c, (0.0, 1.0, 0.0), math.pi / 2), c, (1.0, 0.0, 0.0), rise)

    strap = [place((c[0], c[1] + G["join"], c[2])), (0.02, 0.16, 1.49), (-0.12, 0.02, 1.3), place((c[0], c[1] - 0.06 - G["lower"][1], c[2]))]
    for k in range(len(strap) - 1):
        black.frustum(strap[k], strap[k + 1], 0.012, 0.012, 8, True)


def _microphone(parts: _Pieces) -> None:
    handle = parts.of(P["black"])
    grille = parts.of(P["grille"])
    a, b = (0.17, -0.06, 1.42), (0.125, -0.015, 1.545)
    handle.frustum(a, b, 0.017, 0.022, 12, True)
    _ball(grille, _add(b, _mul(_unit(_sub(b, a)), 0.022)), 0.028)


def _headphones(parts: _Pieces, head) -> None:
    black = parts.of(P["black"])
    for s in (1, -1):
        black.frustum((head[0] - 0.015, s * 0.078, head[2] - 0.01), (head[0] - 0.015, s * 0.112, head[2] - 0.01), 0.042, 0.04, 16, True)
    n = 10
    center = (head[0] - 0.015, 0.0, head[2] + 0.005)
    pts = []
    for k in range(n + 1):
        a = math.pi * (20 + 140 * k / n) / 180
        pts.append((center[0], center[1] + 0.118 * math.cos(a), center[2] + 0.118 * math.sin(a)))
    for k in range(n):
        black.frustum(pts[k], pts[k + 1], 0.009, 0.009, 8, True)


def _keyboard(parts: _Pieces, spec: dict) -> None:
    body = parts.of(spec["accent"])
    white = parts.of(P["white"])
    black = parts.of(P["black"])
    metal = parts.of(P["chrome"])
    body.box(0.24, 0.56, -0.66, 0.66, 0.87, 0.99)
    white.box(0.245, 0.395, -0.62, 0.62, 0.99, 1.005)
    ww = 1.24 / 52
    names = "ABCDEFG"
    for i in range(51):
        if names[i % 7] not in "ACDFG":
            continue
        y = -0.62 + (i + 1) * ww
        black.box(0.3, 0.395, y - 0.3 * ww, y + 0.3 * ww, 1.005, 1.018)
    r = 0.016
    metal.frustum((0.4, -0.42, 0.03), (0.4, 0.42, 0.85), r, r, 10, True)
    metal.frustum((0.4, 0.42, 0.03), (0.4, -0.42, 0.85), r, r, 10, True)
    for y in (-0.42, 0.42):
        metal.frustum((0.25, y, 0.86), (0.55, y, 0.86), r, r, 10, True)
        metal.frustum((0.25, y, 0.02), (0.55, y, 0.02), r, r, 10, True)
    _ball(metal, (0.4, 0.0, 0.44), 0.03)


def _drum(shell, skin, hoop, a, b, r: float) -> None:
    ax = _unit(_sub(b, a))
    shell.frustum(a, b, r, r, 24, False)
    skin.frustum(b, _add(b, _mul(ax, 0.002)), r, r, 24, True)
    hoop.frustum(_add(b, _mul(ax, -0.012)), _add(b, _mul(ax, 0.004)), r + 0.006, r + 0.006, 24, False)
    hoop.frustum(a, _add(a, _mul(ax, 0.016)), r + 0.006, r + 0.006, 24, False)


def _tripod(metal, x: float, y: float, z0: float, top: float, spread: float) -> None:
    metal.frustum((x, y, z0), (x, y, top), 0.012, 0.01, 8, True)
    for deg in (90, 210, 330):
        a = math.radians(deg)
        metal.frustum((x, y, z0), (x + spread * math.cos(a), y + spread * math.sin(a), 0.012), 0.009, 0.009, 8, True)


def _cymbal(bronze, c, r: float, tilt: float) -> None:
    ax = (-math.sin(tilt), 0.0, math.cos(tilt))
    bronze.frustum(c, _add(c, _mul(ax, 0.018)), r, 0.035, 24, True)


def _drum_kit(parts: _Pieces, spec: dict) -> None:
    shell = parts.of(spec["accent"])
    skin = parts.of(P["head"])
    hoop = parts.of(P["chrome"])
    black = parts.of(P["black"])
    bronze = parts.of(P["bronze"])
    stick = parts.of(P["stick"])
    black.frustum((0.0, 0.0, 0.48), (0.0, 0.0, 0.55), 0.18, 0.17, 20, True)
    _tripod(hoop, 0.0, 0.0, 0.15, 0.48, 0.3)
    _drum(shell, skin, hoop, (1.075, -0.02, 0.29), (0.625, -0.02, 0.29), 0.28)
    black.frustum((1.075, -0.02, 0.29), (1.077, -0.02, 0.29), 0.28, 0.28, 24, True)
    black.box(0.5, 0.62, -0.1, -0.02, 0.0, 0.035)
    hoop.frustum((0.6, -0.06, 0.04), (0.615, -0.06, 0.3), 0.006, 0.006, 8, True)
    _ball(black, (0.615, -0.06, 0.3), 0.025)
    _drum(shell, skin, hoop, (0.43, 0.1, 0.55), (0.43, 0.1, 0.69), 0.178)
    _tripod(hoop, 0.43, 0.1, 0.25, 0.55, 0.22)
    tilt = math.radians(20)
    tom_axis = (-math.sin(tilt), 0.0, math.cos(tilt))
    for y, r, depth in ((0.14, 0.152, 0.2), (-0.17, 0.165, 0.22)):
        c = (0.76, y, 0.82)
        _drum(shell, skin, hoop, _add(c, _mul(tom_axis, -depth / 2)), _add(c, _mul(tom_axis, depth / 2)), r)
    hoop.frustum((0.8, -0.02, 0.57), (0.78, -0.015, 0.72), 0.012, 0.012, 8, True)
    _drum(shell, skin, hoop, (0.4, -0.42, 0.28), (0.4, -0.42, 0.68), 0.2)
    for deg in (30, 150, 270):
        a = math.radians(deg)
        hoop.frustum((0.4 + 0.21 * math.cos(a), -0.42 + 0.21 * math.sin(a), 0.4), (0.4 + 0.25 * math.cos(a), -0.42 + 0.25 * math.sin(a), 0.012),
                     0.007, 0.007, 8, True)
    _tripod(hoop, 0.45, 0.42, 0.25, 0.95, 0.24)
    bronze.frustum((0.45, 0.42, 0.93), (0.45, 0.42, 0.912), 0.178, 0.035, 24, True)
    bronze.frustum((0.45, 0.42, 0.94), (0.45, 0.42, 0.958), 0.178, 0.035, 24, True)
    black.box(0.44, 0.56, 0.37, 0.45, 0.0, 0.035)
    _tripod(hoop, 0.8, 0.52, 0.3, 1.3, 0.26)
    _cymbal(bronze, (0.74, 0.44, 1.31), 0.203, math.radians(15))
    _tripod(hoop, 0.75, -0.6, 0.3, 1.1, 0.26)
    _cymbal(bronze, (0.68, -0.52, 1.12), 0.254, math.radians(10))
    for start, target in (((0.38, 0.1, 0.87), (0.45, 0.42, 0.97)), ((0.37, 0.14, 0.77), (0.43, 0.1, 0.7))):
        d = _unit(_sub(target, start))
        stick.frustum(_add(start, _mul(d, -0.05)), _add(start, _mul(d, 0.36)), 0.007, 0.005, 8, True)


def person_parts(spec: dict):
    """Części postaci z instrumentem (kolor, wierzchołki trójkątów, normalne) w skali wzrostu — jak ``personMeshes`` w CRM."""
    parts = _Pieces()
    p = _pose(spec["role"])
    _figure(parts, spec, p)
    role = spec["role"]
    if role in ("guitarist", "bassist"):
        _guitar(parts, spec, role == "bassist")
    elif role == "vocalist":
        _microphone(parts)
    elif role == "dj":
        _headphones(parts, p["head"])
    elif role == "keyboardist":
        _keyboard(parts, spec)
    else:
        _drum_kit(parts, spec)
    k = spec["height"] / BASE
    return [(color, pos * k, nrm) for color, pos, nrm in parts.done()]


def person_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(person_parts(spec))


# --- postacie tańczące (u559) ------------------------------------------------------------------

# Kolor ubrania w siatce CRM (podmieniany na kolor osoby).
DANCER_OUTFIT = "#808081"
SOLO_POSES = ("up", "pump", "clap", "sway", "point", "swing")
# Postawy taneczne w skali 178 cm (lewa strona — +y): ręce — łokieć, nadgarstek, czubek dłoni; nogi — biodro, kolano, kostka
# (jak ``DANCE_POSES`` w CRM). Pary: partner przodem do partnerki — trzymanie taneczne 38 cm, wolny taniec 32 cm.
DANCE_POSES = {
    "up": {
        "arms": (((0.016, 0.353, 1.663), (0.07, 0.349, 1.907), (0.09, 0.394, 2.038)), ((0.016, -0.353, 1.663), (0.07, -0.349, 1.907), (0.09, -0.394, 2.038))),
        "legs": (((0, 0.09, 0.93), (0.05, 0.1, 0.5), (0, 0.12, 0.085)), ((0, -0.09, 0.93), (0.05, -0.1, 0.5), (0, -0.12, 0.085))),
    },
    "pump": {
        "arms": (((0.022, 0.266, 1.173), (0.25, 0.22, 1.08), (0.387, 0.206, 1.053)), ((0.021, -0.341, 1.672), (0.094, -0.326, 1.91), (0.12, -0.366, 2.042))),
        "legs": (((0, 0.09, 0.93), (0.02, 0.1, 0.5), (0, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "clap": {
        "arms": (((0.22, 0.237, 1.275), (0.3, 0.05, 1.42), (0.338, 0.006, 1.547)), ((0.22, -0.237, 1.275), (0.3, -0.05, 1.42), (0.338, -0.006, 1.547))),
        "legs": (((0, 0.09, 0.93), (0.02, 0.1, 0.5), (0, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "sway": {
        "arms": (((0.061, 0.28, 1.184), (0.28, 0.16, 1.18), (0.417, 0.16, 1.207)), ((0.062, -0.281, 1.184), (0.28, -0.16, 1.2), (0.416, -0.16, 1.234))),
        "legs": (((0, 0.09, 0.93), (0.09, 0.11, 0.5), (0.02, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "point": {
        "arms": (((-0.056, 0.31, 1.196), (0.02, 0.21, 0.98), (0.074, 0.102, 0.908)), ((0.065, -0.379, 1.632), (0.13, -0.47, 1.855), (0.165, -0.547, 1.967))),
        "legs": (((0, 0.09, 0.93), (0.04, 0.17, 0.5), (0.05, 0.25, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "swing": {
        "arms": (((0.18, 0.244, 1.234), (0.42, 0.22, 1.3), (0.559, 0.22, 1.314)), ((-0.014, -0.245, 1.167), (-0.2, -0.24, 1), (-0.252, -0.24, 0.87))),
        "legs": (((0, 0.09, 0.93), (0.12, 0.1, 0.5), (0.16, 0.11, 0.085)), ((0, -0.09, 0.93), (-0.04, -0.1, 0.5), (-0.12, -0.11, 0.085))),
    },
    "closed_man": {
        "arms": (((-0.034, 0.352, 1.218), (0.16, 0.42, 1.36), (0.174, 0.42, 1.499)), ((0.202, -0.24, 1.254), (0.4, -0.12, 1.16), (0.457, 0.008, 1.16))),
        "legs": (((0, 0.09, 0.93), (0.02, 0.1, 0.5), (0, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "closed_woman": {
        "arms": (((0.212, 0.329, 1.328), (0.3, 0.17, 1.5), (0.408, 0.17, 1.59)), ((0.023, -0.384, 1.244), (0.2, -0.4, 1.42), (0.214, -0.4, 1.559))),
        "legs": (((0, 0.09, 0.93), (0.02, 0.1, 0.5), (0, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "slow_man": {
        "arms": (((0.098, 0.249, 1.186), (0.24, 0.16, 1), (0.33, 0.052, 1)), ((0.098, -0.249, 1.186), (0.24, -0.16, 1), (0.33, -0.052, 1))),
        "legs": (((0, 0.09, 0.93), (0.02, 0.1, 0.5), (0, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
    "slow_woman": {
        "arms": (((0.221, 0.327, 1.343), (0.22, 0.15, 1.52), (0.334, 0.093, 1.577)), ((0.221, -0.327, 1.343), (0.22, -0.15, 1.52), (0.334, -0.093, 1.577))),
        "legs": (((0, 0.09, 0.93), (0.02, 0.1, 0.5), (0, 0.11, 0.085)), ((0, -0.09, 0.93), (0.02, -0.1, 0.5), (0, -0.11, 0.085))),
    },
}


def _dance_pose(name: str):
    d = DANCE_POSES[name]
    pose = _standing(dict(elbow=d["arms"][0][0], wrist=d["arms"][0][1], tip=d["arms"][0][2]),
                     dict(elbow=d["arms"][1][0], wrist=d["arms"][1][1], tip=d["arms"][1][2]))
    pose["legs"] = tuple(dict(hip=leg[0], knee=leg[1], ankle=leg[2]) for leg in d["legs"])
    return pose


def dancer_parts(pose: str, body: str, dress: bool, color: str = DANCER_OUTFIT):
    """Części postaci tańczącej (u559) w skali 178 cm — jak ``dancerMeshes`` w CRM (ubranie w kolorze ``color``)."""
    parts = _Pieces()
    female = body == "female"
    _figure(parts, {"role": "dj", "body": body, "color": color}, _dance_pose(pose), bool(dress) and female)
    return parts.done()


__all__ = ["ROLES", "BODIES", "HEIGHT", "BASE", "DANCER_OUTFIT", "SOLO_POSES", "DANCE_POSES", "check_spec", "person_parts", "person_mesh",
           "dancer_parts"]
