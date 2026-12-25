"""Stół DJ Gravity FDJT 01 z urządzeniami na blacie (u560) — te same liczby i bryły co ``visualizationDjDesk.ts`` w CRM
i ``VisualizationDjDesk.swift`` na Macu; rodzaj ``dj_booth`` z kartą Gravity FDJT 01 (``structures.dj_booth_look`` → ``gravity``).

Stół (karta katalogowa Gravity GFDJT01): blat 1190 × 560 mm (głębokość użytkowa 500 mm — z tyłu szyna półek), wysokość blatu
680–1090 mm (``height``), dwie półki na monitory 250 × 250 mm po bokach i półka na laptopa 480 × 330 mm na środku, na słupkach w szynie,
263–358 mm nad blatem (``trays``). Rama ze zdjęć producenta: nogi teleskopowe po bokach pochylone dołem do DJ-a (rozstaw osi 1077 mm,
rura górna 27 mm, dolna 38 mm, pokrętło z zielonym pierścieniem od środka), płozy od przodu do tyłu (52 cm) ze stopkami, rura poprzeczna
z tyłu, skośny łącznik od lewej nogi pod blatem do prawego tylnego narożnika ramy; stal czarna, zielone akcenty.

Urządzenia (``gear``), przodem do DJ-a, 3 cm od przedniej krawędzi blatu: ``flx10`` — Pioneer DJ DDJ-FLX10 (716 × 400,3 × 73,4 mm,
jog Ø 206 mm; układ z widoku z góry producenta), ``turntables`` — Pioneer DJM-900NXS (331 × 409 × 108 mm z karty) i 2 × Reloop
RP-8000 MK2 (``structures.DJ_BOOTH["rp8000"]``), ``none`` — sam stół. Laptop na półce (``laptop``): MacBook Pro 16″ (355,7 × 248,1
× 16,8 mm), otwarty ekranem do DJ-a. Karty urządzeń przychodzą z CRM (``controller_catalog``, ``mixer_catalog``, ``turntable_catalog``).

Układ: x — do widowni (szyna z półkami), DJ stoi od −x, y — w lewo, z — w górę; środek blatu w (0, 0). Stół (``desk``) od podłogi,
laptop i urządzenia od wierzchu blatu (``part_z``). Ustawienia przychodzą z CRM już rozstrzygnięte; tu tylko sprawdzenie i siatki.
"""

from __future__ import annotations

import math

import trimesh

from .structures import DJ_BOOTH, _Pieces, rp8000_parts, to_mesh

GRAVITY_DESK = {
    "w": 1.19,
    "d": 0.56,
    "height": {"min": 0.68, "max": 1.09, "def": 0.95},
    "board": 0.02,
    "frame": 0.016,
    "frame_inset": 0.004,
    "leg": {"y": 0.5385, "inner": 0.027, "outer": 0.038, "outer_length": 0.52, "x": -0.26, "slope": 0.167},
    "bracket": {"d": 0.08, "w": 0.04, "h": 0.03},
    "foot": {"x0": -0.275, "x1": 0.245, "t": 0.035, "lift": 0.012, "pad": 0.03},
    "cross": {"x": 0.215, "t": 0.03, "lift": 0.0025},
    "brace": {"t": 0.022, "drop": 0.05},
    "knob": {"r": 0.017, "l": 0.022, "ring": 0.0185, "ring_t": 0.004, "at": 0.04},
    "level": {"r": 0.012, "h": 0.012, "ring": 0.0135, "ring_t": 0.003},
    "rail": {"d": 0.045, "h": 0.012, "inset": 0.01},
    "post": {"y": 0.425, "lower": 0.016, "upper": 0.0115, "clamp": {"s": 0.05, "h": 0.028}, "head": {"d": 0.04, "w": 0.05, "h": 0.035},
             "knob": {"r": 0.011, "l": 0.016, "ring": 0.0125, "ring_t": 0.003, "below": 0.02}},
    "trays": {"min": 0.263, "max": 0.358, "def": 0.3, "t": 0.004, "flange": 0.012, "speaker": 0.25, "laptop": {"w": 0.48, "d": 0.33},
              "stop": {"w": 0.03, "d": 0.012, "h": 0.02, "y": 0.2}},
    "colors": {"steel": "#1d1e21", "board": "#2b2c30", "green": "#8cc63f", "knob": "#18191b"},
}
GEAR_FRONT = 0.03
GEAR_GAP = 0.004

FLX10 = {
    "w": 0.716, "d": 0.4003, "h": 0.0734, "body": 0.388, "panel": 0.054, "skin": 0.0005,
    "plinth": {"h": 0.01, "inset": 0.011},
    "jacks": {"half": 0.3, "z0": 0.018, "z1": 0.046},
    "mixer": {"u0": 0.247, "u1": 0.469, "inset": 0.004},
    "deck": 0.4672,
    "jog": {"u": 0.1244, "v": 0.216, "ring": 0.103, "silver": 0.0835, "platter": 0.08, "display": 0.039, "ring_h": 0.008, "silver_h": 0.0145,
            "platter_h": 0.016, "display_h": 0.0165},
    "pads": {"u": 0.0752, "pitch": 0.0319, "v": (0.0574, 0.026), "w": 0.0255, "d": 0.026, "h": 0.003},
    "cue": {"u": 0.03, "v": (0.0756, 0.0286), "r": 0.0185, "top": 0.0145, "h": 0.003, "top_h": 0.0035},
    "tempo": {"u": 0.2222, "v": 0.073, "length": 0.12, "slot": 0.003, "cap": {"d": 0.012, "w": 0.016, "h": 0.012}},
    "browse": {"u": 0.222, "v": 0.359, "r": 0.011, "h": 0.014},
    "channels": (0.302, 0.346, 0.389, 0.433),
    "rows": (0.335, 0.3066, 0.275, 0.242),
    "color_row": 0.202,
    "knobs": ((0.263, 0.335), (0.263, 0.307), (0.263, 0.275), (0.263, 0.242), (0.45, 0.345), (0.45, 0.315), (0.264, 0.132), (0.264, 0.085),
              (0.264, 0.043), (0.45, 0.098), (0.45, 0.043)),
    "knob": {"r": 0.0065, "big": 0.0085, "h": 0.0194},
    "faders": {"v0": 0.074, "v1": 0.132, "cap": 0.103, "slot": 0.002, "cap_d": 0.008, "cap_w": 0.012, "cap_h": 0.012},
    "xfader": {"u": 0.3566, "v": 0.0193, "length": 0.068, "slot": 0.003, "cap_d": 0.014, "cap_w": 0.008, "cap_h": 0.012},
    "fx": {"u": 0.45, "v": 0.0187, "r": 0.011, "h": 0.004},
    "colors": {"body": "#1d1e21", "panel": "#232427", "mixer": "#121315", "ring": "#2e2f33", "silver": "#c3c6cc", "platter": "#141518",
               "display": "#2f4a66", "pad": "#27344d", "cue": "#f0901e", "play": "#45b649", "button": "#1b1c1f", "knob": "#3a3c41",
               "color_knob": "#a3a7ad", "cap": "#cfd1d4", "slot": "#0b0b0c", "fx": "#5b8def"},
}

DJM900 = {
    "body": 0.088,
    "columns": (0.243, 0.37, 0.498, 0.625),
    "rows": (0.115, 0.184, 0.256, 0.334, 0.409),
    "color_row": 0.497,
    "knobs": ((0.052, 0.256), (0.125, 0.256), (0.087, 0.31), (0.087, 0.36), (0.741, 0.115), (0.741, 0.495), (0.741, 0.655), (0.087, 0.585),
              (0.087, 0.75), (0.087, 0.82), (0.85, 0.19), (0.88, 0.62), (0.88, 0.69), (0.88, 0.77), (0.88, 0.85)),
    "knob": {"r": 0.0065, "input": 0.007, "big": 0.0095},
    "cue": {"v": 0.567, "u": (0.243, 0.37, 0.498, 0.625, 0.741), "w": 0.016, "d": 0.01, "h": 0.004},
    "faders": {"v0": 0.669, "v1": 0.794, "cap": 0.731},
    "xfader": {"u": 0.434, "v": 0.92, "length": 0.06},
    "display": {"u0": 0.8, "u1": 0.96, "v0": 0.234, "v1": 0.33},
    "fx": {"u": 0.935, "v": 0.196, "r": 0.0095, "h": 0.004},
}

LAPTOP = {
    "w": 0.3557, "d": 0.2481, "base": 0.011, "lid": 0.006, "open": 20,
    "keys": {"from": 0.135, "to": 0.02, "half": 0.14, "h": 0.0004}, "screen": {"inset": 0.008, "t": 0.0004},
    "colors": {"body": "#c4c6ca", "keys": "#2a2b2e", "screen": "#1c2b3d"},
}

GEARS = ("flx10", "turntables", "none")
PARTS = ("desk", "laptop", "controller", "mixer", "turntable0", "turntable1")


def check_spec(p: dict, name: str) -> dict:
    """Ustawienia stołu z CRM (``params``): urządzenia, wysokość blatu i półek, laptop."""
    G = GRAVITY_DESK
    gear = p.get("gear", "flx10")
    if gear not in GEARS:
        raise ValueError(f"{name}: nieznany sprzęt na blacie ({gear!r}).")
    out = {"gear": gear}
    for key, label in (("height", "wysokość blatu"), ("trays", "wysokość półek")):
        raw = p.get(key, G[key]["def"])
        if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or not G[key]["min"] - 1e-9 <= raw <= G[key]["max"] + 1e-9:
            raise ValueError(f"{name}: {label} od {G[key]['min']} do {G[key]['max']} m.")
        out[key] = float(raw)
    laptop = p.get("laptop", True)
    if not isinstance(laptop, bool):
        raise ValueError(f"{name}: laptop — tak albo nie.")
    out["laptop"] = laptop
    return out


def parts_of(spec: dict) -> list[str]:
    """Części stołu w kolejności (pierwsza — stół)."""
    out = ["desk"]
    if spec["laptop"]:
        out.append("laptop")
    if spec["gear"] == "flx10":
        out.append("controller")
    if spec["gear"] == "turntables":
        out += ["mixer", "turntable0", "turntable1"]
    return out


def part_z(spec: dict, part: str) -> float:
    """Wysokość początku układu części: stół od podłogi, reszta od wierzchu blatu."""
    return 0.0 if part == "desk" else spec["height"]


def _post_x() -> float:
    return GRAVITY_DESK["d"] / 2 - GRAVITY_DESK["rail"]["d"] / 2


def _knob_with_ring(body, ring, p0, d, r, l, ring_r, ring_t, sides):
    ring.frustum(p0, (p0[0] + d[0] * ring_t, p0[1] + d[1] * ring_t, p0[2] + d[2] * ring_t), ring_r, ring_r, sides)
    body.frustum(p0, (p0[0] + d[0] * l, p0[1] + d[1] * l, p0[2] + d[2] * l), r, r, sides)


def _desk(spec: dict, parts: _Pieces) -> None:
    G = GRAVITY_DESK
    C = G["colors"]
    H = spec["height"]
    steel = parts.of(C["steel"])
    board = parts.of(C["board"])
    knob = parts.of(C["knob"])
    green = parts.of(C["green"])
    d, w = G["d"], G["w"]
    under = H - G["board"] - G["frame"]
    board.box(-d / 2, d / 2, -w / 2, w / 2, H - G["board"], H)
    fi = G["frame_inset"]
    steel.box(-d / 2 + fi, d / 2 - fi, -w / 2 + fi, w / 2 - fi, under, H - G["board"])
    L, F = G["leg"], G["foot"]
    z0 = F["lift"] + F["t"]
    leg_top = under - G["bracket"]["h"]
    length = math.hypot(L["slope"], 1)
    u = (L["slope"] / length, 0.0, 1 / length)

    def leg_x(z):
        return L["x"] + L["slope"] * (z - z0)

    B = G["bracket"]
    for side in (1, -1):
        y = side * L["y"]
        p0 = (L["x"], y, z0)
        p1 = (L["x"] + u[0] * L["outer_length"], y, z0 + u[2] * L["outer_length"])
        p2 = (leg_x(leg_top), y, leg_top)
        steel.beam(p0, p1, L["outer"] / 2, L["outer"] / 2, (0.0, 1.0, 0.0))
        steel.beam(p1, p2, L["inner"] / 2, L["inner"] / 2, (0.0, 1.0, 0.0))
        K = G["knob"]
        s = L["outer_length"] - K["at"]
        k = (L["x"] + u[0] * s, y - side * (L["outer"] / 2), z0 + u[2] * s)
        _knob_with_ring(knob, green, k, (0.0, -side, 0.0), K["r"], K["l"], K["ring"], K["ring_t"], 20)
        tx = leg_x(leg_top)
        steel.box(tx - B["d"] / 2, tx + B["d"] / 2, y - B["w"] / 2, y + B["w"] / 2, leg_top, under)
        steel.box(F["x0"], F["x1"], y - F["t"] / 2, y + F["t"] / 2, F["lift"], F["lift"] + F["t"])
        knob.box(F["x0"], F["x0"] + F["pad"], y - F["t"] / 2, y + F["t"] / 2, 0.0, F["lift"])
        knob.box(F["x1"] - F["pad"], F["x1"], y - F["t"] / 2, y + F["t"] / 2, 0.0, F["lift"])
        V = G["level"]
        _knob_with_ring(knob, green, (F["x1"] - F["pad"] / 2, y, F["lift"] + F["t"]), (0.0, 0.0, 1.0), V["r"], V["h"], V["ring"], V["ring_t"], 16)
    X = G["cross"]
    steel.box(X["x"] - X["t"] / 2, X["x"] + X["t"] / 2, -L["y"] + F["t"] / 2, L["y"] - F["t"] / 2, F["lift"] + X["lift"], F["lift"] + X["lift"] + X["t"])
    z_a = leg_top - G["brace"]["drop"]
    a = (leg_x(z_a), L["y"] - L["inner"] / 2 - G["brace"]["t"] / 2, z_a)
    b = (X["x"], -L["y"] + F["t"] / 2 + G["brace"]["t"], F["lift"] + X["lift"] + X["t"] / 2)
    steel.beam(a, b, G["brace"]["t"] / 2, G["brace"]["t"] / 2, (1.0, 0.0, 0.0))
    R = G["rail"]
    steel.box(d / 2 - R["d"], d / 2, -w / 2 + R["inset"], w / 2 - R["inset"], H, H + R["h"])
    P, T = G["post"], G["trays"]
    xp = _post_x()
    zt = H + spec["trays"]
    zb = zt - T["t"]
    for y in (P["y"], 0.0, -P["y"]):
        zr = H + R["h"]
        cs = P["clamp"]["s"]
        steel.box(xp - cs / 2, xp + cs / 2, y - cs / 2, y + cs / 2, zr, zr + P["clamp"]["h"])
        z_low = zr + P["clamp"]["h"]
        z_high = zb - P["head"]["h"]
        zm = (z_low + z_high) / 2
        steel.frustum((xp, y, z_low), (xp, y, zm), P["lower"], P["lower"], 20)
        steel.frustum((xp, y, zm), (xp, y, z_high), P["upper"], P["upper"], 20)
        PK = P["knob"]
        _knob_with_ring(knob, green, (xp, y - P["lower"], zm - PK["below"]), (0.0, -1.0, 0.0), PK["r"], PK["l"], PK["ring"], PK["ring_t"], 16)
        steel.box(xp - P["head"]["d"] / 2, xp + P["head"]["d"] / 2, y - P["head"]["w"] / 2, y + P["head"]["w"] / 2, z_high, zb)
        hx = T["laptop"]["d"] / 2 if y == 0 else T["speaker"] / 2
        hy = T["laptop"]["w"] / 2 if y == 0 else T["speaker"] / 2
        steel.box(xp - hx, xp + hx, y - hy, y + hy, zb, zt)
        steel.box(xp - hx, xp + hx, y + hy - T["t"], y + hy, zt - T["flange"], zb)
        steel.box(xp - hx, xp + hx, y - hy, y - hy + T["t"], zt - T["flange"], zb)
        if y == 0:
            S = T["stop"]
            for sy in (S["y"], -S["y"]):
                steel.box(xp - hx, xp - hx + S["d"], sy - S["w"] / 2, sy + S["w"] / 2, zt, zt + S["h"])


def _laptop(spec: dict, parts: _Pieces) -> None:
    L = LAPTOP
    xp = _post_x()
    z = spec["trays"]
    body = parts.of(L["colors"]["body"])
    x0, x1 = xp - L["d"] / 2, xp + L["d"] / 2
    body.box(x0, x1, -L["w"] / 2, L["w"] / 2, z, z + L["base"])
    K = L["keys"]
    parts.of(L["colors"]["keys"]).box(x1 - K["from"], x1 - K["to"], -K["half"], K["half"], z + L["base"], z + L["base"] + K["h"])
    a = L["open"] * math.pi / 180
    e = (math.sin(a), 0.0, math.cos(a))
    n = (-math.cos(a), 0.0, math.sin(a))
    h = (x1, 0.0, z + L["base"])
    body.beam(h, (h[0] + e[0] * L["d"], 0.0, h[2] + e[2] * L["d"]), L["w"] / 2, L["lid"] / 2, (0.0, 1.0, 0.0))
    S = L["screen"]
    off = L["lid"] / 2 + S["t"]
    s0 = (h[0] + n[0] * off + e[0] * S["inset"], 0.0, h[2] + n[2] * off + e[2] * S["inset"])
    s1 = (h[0] + n[0] * off + e[0] * (L["d"] - S["inset"]), 0.0, h[2] + n[2] * off + e[2] * (L["d"] - S["inset"]))
    parts.of(L["colors"]["screen"]).beam(s0, s1, L["w"] / 2 - S["inset"], S["t"], (0.0, 1.0, 0.0))


def _knob_at(piece, x, y, z0, z1, r, sides=16) -> None:
    piece.frustum((x, y, z0), (x, y, z1), r, r * 0.85, sides)


def _flx10(parts: _Pieces) -> None:
    F = FLX10
    C = F["colors"]
    xf = -GRAVITY_DESK["d"] / 2 + GEAR_FRONT

    def X(v):
        return xf + v

    def Y(u):
        return F["w"] / 2 - u

    top = F["panel"]
    body = parts.of(C["body"])
    pi = F["plinth"]["inset"]
    body.box(xf + pi, xf + F["body"] - pi, -F["w"] / 2 + pi, F["w"] / 2 - pi, 0.0, F["plinth"]["h"])
    parts.of(C["panel"]).box(xf, xf + F["body"], -F["w"] / 2, F["w"] / 2, F["plinth"]["h"], top)
    J0 = F["jacks"]
    body.box(xf + F["body"], xf + F["d"], -J0["half"], J0["half"], J0["z0"], J0["z1"])
    M = F["mixer"]
    parts.of(C["mixer"]).box(xf + M["inset"], xf + F["body"] - M["inset"], Y(M["u1"]), Y(M["u0"]), top, top + F["skin"])
    slot = parts.of(C["slot"])
    cap = parts.of(C["cap"])
    knob = parts.of(C["knob"])
    for du in (0.0, F["deck"]):
        J = F["jog"]
        jx, jy = X(J["v"]), Y(J["u"] + du)
        parts.of(C["ring"]).frustum((jx, jy, top), (jx, jy, top + J["ring_h"]), J["ring"], J["ring"], 48)
        parts.of(C["silver"]).frustum((jx, jy, top + J["ring_h"]), (jx, jy, top + J["silver_h"]), J["silver"], J["silver"], 48)
        parts.of(C["platter"]).frustum((jx, jy, top + J["ring_h"]), (jx, jy, top + J["platter_h"]), J["platter"], J["platter"], 48)
        parts.of(C["display"]).frustum((jx, jy, top + J["platter_h"]), (jx, jy, top + J["display_h"]), J["display"], J["display"], 32)
        P = F["pads"]
        for v in P["v"]:
            for k in range(4):
                pu = P["u"] + k * P["pitch"] + du
                parts.of(C["pad"]).box(X(v) - P["d"] / 2, X(v) + P["d"] / 2, Y(pu) - P["w"] / 2, Y(pu) + P["w"] / 2, top, top + P["h"])
        Q = F["cue"]
        for i, v in enumerate(Q["v"]):
            cx, cy = X(v), Y(Q["u"] + du)
            parts.of(C["cue"] if i == 0 else C["play"]).frustum((cx, cy, top), (cx, cy, top + Q["h"]), Q["r"], Q["r"], 24)
            parts.of(C["button"]).frustum((cx, cy, top), (cx, cy, top + Q["top_h"]), Q["top"], Q["top"], 24)
        T = F["tempo"]
        ty = Y(T["u"] + du)
        slot.box(X(T["v"]) - T["length"] / 2, X(T["v"]) + T["length"] / 2, ty - T["slot"], ty + T["slot"], top, top + F["skin"])
        cap.box(X(T["v"]) - T["cap"]["d"] / 2, X(T["v"]) + T["cap"]["d"] / 2, ty - T["cap"]["w"] / 2, ty + T["cap"]["w"] / 2, top, top + T["cap"]["h"])
        Bw = F["browse"]
        _knob_at(knob, X(Bw["v"]), Y(Bw["u"] + du), top, top + Bw["h"], Bw["r"])
    Kn = F["knob"]
    D = F["faders"]
    for u in F["channels"]:
        for v in F["rows"]:
            _knob_at(knob, X(v), Y(u), top, top + Kn["h"], Kn["r"])
        _knob_at(parts.of(C["color_knob"]), X(F["color_row"]), Y(u), top, top + Kn["h"], Kn["big"])
        slot.box(X(D["v0"]), X(D["v1"]), Y(u) - D["slot"], Y(u) + D["slot"], top, top + F["skin"])
        cap.box(X(D["cap"]) - D["cap_d"] / 2, X(D["cap"]) + D["cap_d"] / 2, Y(u) - D["cap_w"] / 2, Y(u) + D["cap_w"] / 2, top, top + D["cap_h"])
    for u, v in F["knobs"]:
        _knob_at(knob, X(v), Y(u), top, top + Kn["h"], Kn["r"])
    XF = F["xfader"]
    slot.box(X(XF["v"]) - XF["slot"], X(XF["v"]) + XF["slot"], Y(XF["u"]) - XF["length"] / 2, Y(XF["u"]) + XF["length"] / 2, top, top + F["skin"])
    cap.box(X(XF["v"]) - XF["cap_d"] / 2, X(XF["v"]) + XF["cap_d"] / 2, Y(XF["u"]) - XF["cap_w"] / 2, Y(XF["u"]) + XF["cap_w"] / 2, top, top + XF["cap_h"])
    FX = F["fx"]
    parts.of(C["fx"]).frustum((X(FX["v"]), Y(FX["u"]), top), (X(FX["v"]), Y(FX["u"]), top + FX["h"]), FX["r"], FX["r"], 24)


def _djm900(parts: _Pieces) -> None:
    M = DJ_BOOTH["djm900"]
    D = DJM900
    F = FLX10["colors"]
    xf = -GRAVITY_DESK["d"] / 2 + GEAR_FRONT

    def X(v):
        return xf + M["d"] * (1 - v)

    def Y(u):
        return M["w"] / 2 - u * M["w"]

    top = D["body"]
    parts.of(DJ_BOOTH["colors"]["mixer"]).box(xf, xf + M["d"], -M["w"] / 2, M["w"] / 2, 0.0, top)
    knob = parts.of(F["knob"])
    slot = parts.of(F["slot"])
    cap = parts.of(F["cap"])
    FD, XF, skin = FLX10["faders"], FLX10["xfader"], FLX10["skin"]
    for u in D["columns"]:
        for i, v in enumerate(D["rows"]):
            _knob_at(knob, X(v), Y(u), top, M["h"], D["knob"]["input"] if i == 0 else D["knob"]["r"])
        _knob_at(parts.of(F["color_knob"]), X(D["color_row"]), Y(u), top, M["h"], D["knob"]["big"])
        slot.box(X(D["faders"]["v1"]), X(D["faders"]["v0"]), Y(u) - FD["slot"], Y(u) + FD["slot"], top, top + skin)
        fx = X(D["faders"]["cap"])
        cap.box(fx - FD["cap_d"] / 2, fx + FD["cap_d"] / 2, Y(u) - FD["cap_w"] / 2, Y(u) + FD["cap_w"] / 2, top, top + FD["cap_h"])
    for u, v in D["knobs"]:
        _knob_at(knob, X(v), Y(u), top, M["h"], D["knob"]["r"])
    Q = D["cue"]
    for u in Q["u"]:
        parts.of(F["cue"]).box(X(Q["v"]) - Q["d"] / 2, X(Q["v"]) + Q["d"] / 2, Y(u) - Q["w"] / 2, Y(u) + Q["w"] / 2, top, top + Q["h"])
    xx = X(D["xfader"]["v"])
    xu = Y(D["xfader"]["u"])
    slot.box(xx - XF["slot"], xx + XF["slot"], xu - D["xfader"]["length"] / 2, xu + D["xfader"]["length"] / 2, top, top + skin)
    cap.box(xx - XF["cap_d"] / 2, xx + XF["cap_d"] / 2, xu - XF["cap_w"] / 2, xu + XF["cap_w"] / 2, top, top + XF["cap_h"])
    S = D["display"]
    parts.of(F["display"]).box(X(S["v1"]), X(S["v0"]), Y(S["u1"]), Y(S["u0"]), top, top + skin)
    FX = D["fx"]
    parts.of(F["fx"]).frustum((X(FX["v"]), Y(FX["u"]), top), (X(FX["v"]), Y(FX["u"]), top + FX["h"]), FX["r"], FX["r"], 24)


def part_parts(spec: dict, part: str):
    """Części (kolor, wierzchołki, normalne) jednej części stołu: ``desk`` od podłogi, reszta od wierzchu blatu."""
    parts = _Pieces()
    if part == "desk":
        _desk(spec, parts)
    elif part == "laptop":
        _laptop(spec, parts)
    elif part == "controller":
        _flx10(parts)
    elif part == "mixer":
        _djm900(parts)
    elif part in ("turntable0", "turntable1"):
        T = DJ_BOOTH["rp8000"]
        side = 1.0 if part == "turntable0" else -1.0
        rp8000_parts(parts, -GRAVITY_DESK["d"] / 2 + GEAR_FRONT, side * (DJ_BOOTH["djm900"]["w"] / 2 + GEAR_GAP + T["w"] / 2), T["body"])
    else:
        raise ValueError(f"Nieznana część stołu DJ: {part!r}.")
    return parts.done()


def part_mesh(spec: dict, part: str) -> trimesh.Trimesh:
    return to_mesh(part_parts(spec, part))


def part_key(spec: dict, part: str) -> tuple:
    """Klucz siatki części (jak w CRM: stół — wysokość i półki, laptop — półki, urządzenia — bez ustawień)."""
    if part == "desk":
        return (part, round(spec["height"] * 1000), round(spec["trays"] * 1000))
    if part == "laptop":
        return (part, round(spec["trays"] * 1000))
    return (part,)
