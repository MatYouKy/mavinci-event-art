"""Plakat (u557, rodzaj ``banner``) — te same liczby i bryły co ``visualizationBanner.ts`` w CRM i ``VisualizationBanner.swift``
na Macu: wydruk na tkaninie z tunelami u góry i u dołu na rurki Ø 35 mm (Alustage), domyślnie 2 × 3 m (pliki Disco-1…5.pdf:
2000 × 3000 mm), grafika na froncie jak na ekranie (``params.image``). Mocowanie (``mount``): ``stands`` — statywy Gravity na końcach
górnej rurki (płyta WB 431 B, sztyca TLS P 431, przedłużka 50 cm Ø 35 mm i obejma obrotowa 35 mm: dwie obejmy plecami, szerokość
30 mm, rozstaw osi 64 mm — typowe wymiary, np. Doughty Atom 35 mm, bez karty), ``hanging`` — podwieszony (rurki w tunelach). Rząd
plakatów: sąsiednie dzielą statyw na styku (``stand_left`` / ``stand_right`` = false, patrząc na front).

Układ elementu: front w +x (tkanina od x = −grubość do 0), środek szerokości w y = 0 (patrząc na front lewa strona to −y), ``z``
elementu — górna krawędź plakatu. Rurka w tunelu za tkaniną (obejma dochodzi do tyłu tkaniny), tunel z wycięciami 5 cm przy
krawędziach. Siatki tuneli, rurek, obejm i przedłużek — względem górnej krawędzi; płyta i sztyca — ``structures.stand_parts``.
Format, mocowanie i statywy przychodzą z CRM już rozstrzygnięte; tu tylko sprawdzenie i siatka.
"""

from __future__ import annotations

import math

import trimesh

from .structures import GRAVITY, GRAVITY_PLATE_TOP, STAND_POLES, _Pieces, to_mesh

BANNER = {
    "size": {"width": 2.0, "height": 3.0},
    "limits": (0.5, 6.0),
    "fabric": 0.001,
    "tube": {"r": 0.0175, "sides": 16},
    "cut": 0.05,
    "clamp": {"r": 0.0235, "w": 0.03, "centres": 0.064, "body": 0.024},
    "ext": {"length": 0.5, "r": 0.0175, "sleeve_r": 0.0215, "sleeve_h": 0.06},
    "colors": {"front": "#e9e6df", "back": "#d9d6cf", "tube": "#c4c8cd", "clamp": "#b9bcc2", "ext": "#18191c"},
}
MOUNTS = ("stands", "hanging")

# Oś rurki za frontem (obejma dochodzi do tyłu tkaniny), oś rurki górnej poniżej górnej krawędzi, oś sztycy za frontem (rozstaw osi
# obejmy obrotowej), wierzch przedłużki poniżej górnej krawędzi (obejma sztycy równo z wierzchem przedłużki).
TUBE_X = -(BANNER["fabric"] + BANNER["clamp"]["r"])
TUBE_DROP = BANNER["fabric"] + BANNER["tube"]["r"]
POLE_X = TUBE_X - BANNER["clamp"]["centres"]
EXT_DROP = TUBE_DROP - BANNER["clamp"]["w"] / 2
_POCKET_BACK = TUBE_X - BANNER["tube"]["r"] - BANNER["fabric"]
_POCKET_H = 2 * BANNER["fabric"] + 2 * BANNER["tube"]["r"]


def check_spec(p: dict, name: str = "Plakat") -> dict:
    """Plakat z parametrów CRM: ``width``, ``height`` [m, 0,5–6], ``mount``, ``stand_left`` / ``stand_right`` (bool)."""
    lo, hi = BANNER["limits"]
    out = {}
    for key in ("width", "height"):
        raw = p.get(key, BANNER["size"][key])
        if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or not lo <= raw <= hi:
            raise ValueError(f"{name}: {key} plakatu od {lo:g} do {hi:g} m.")
        out[key] = float(raw)
    mount = p.get("mount", "stands")
    if mount not in MOUNTS:
        raise ValueError(f"{name}: mount musi być 'stands' albo 'hanging'.")
    out["mount"] = mount
    for key, side in (("stand_left", "left"), ("stand_right", "right")):
        raw = p.get(key, True)
        if not isinstance(raw, bool):
            raise ValueError(f"{name}: {key} musi być true albo false.")
        out[side] = raw
    return out


def stands(spec: dict) -> list[tuple[str, float]]:
    """Statywy plakatu: strona (patrząc na front) i y osi sztycy w układzie elementu (na krawędzi plakatu)."""
    if spec["mount"] != "stands":
        return []
    out = []
    if spec["left"]:
        out.append(("left", -spec["width"] / 2))
    if spec["right"]:
        out.append(("right", spec["width"] / 2))
    return out


def pole_top(top: float) -> float:
    """Wierzch sztycy TLS P 431 (spód przedłużki) nad podłogą przy górnej krawędzi ``top``."""
    return top - EXT_DROP - BANNER["ext"]["length"]


def stand_range(base: float = 0.0) -> tuple[float, float]:
    """Zakres górnej krawędzi na statywach (sztyca TLS P 431 od najkrótszej do najdłuższej), płyta na ``base``."""
    def at(length: float) -> float:
        return base + GRAVITY_PLATE_TOP + length + BANNER["ext"]["length"] + EXT_DROP
    return at(STAND_POLES["tls"]["min"]), at(STAND_POLES["tls"]["max"])


def banner_parts(spec: dict, extensions: bool = True):
    """Części bez tkaniny frontu i bez płyt i sztyc (jak ``bannerMeshes`` w CRM): tunele z rurkami u góry i u dołu, na statywach —
    obejmy obrotowe i (``extensions``) przedłużki; z względem górnej krawędzi."""
    B = BANNER
    parts = _Pieces()
    w = spec["width"] / 2
    r = B["tube"]["r"]
    sides = B["tube"]["sides"]
    cut = min(B["cut"], w / 2)
    pocket = parts.of(B["colors"]["back"])
    tube = parts.of(B["colors"]["tube"])
    for z0, z1, zt in ((-_POCKET_H, 0.0, -TUBE_DROP), (-spec["height"], -spec["height"] + _POCKET_H, -spec["height"] + TUBE_DROP)):
        pocket.box(_POCKET_BACK, -B["fabric"], -w + cut, w - cut, z0, z1)
        tube.frustum((TUBE_X, -w, zt), (TUBE_X, w, zt), r, r, sides)
    metal = parts.of(B["colors"]["clamp"])
    ext = parts.of(B["colors"]["ext"])
    C = B["clamp"]
    zt = -TUBE_DROP
    ext_top = -EXT_DROP
    px, tx = POLE_X, TUBE_X
    for _side, y in stands(spec):
        # Obejma rurki (oś wzdłuż y) i obejma sztycy (oś pionowa) plecami do siebie, łącznik między nimi.
        metal.frustum((tx, y - C["w"] / 2, zt), (tx, y + C["w"] / 2, zt), C["r"], C["r"], sides, False)
        metal.annulus((tx, y - C["w"] / 2, zt), (0.0, -1.0, 0.0), r, C["r"], sides)
        metal.annulus((tx, y + C["w"] / 2, zt), (0.0, 1.0, 0.0), r, C["r"], sides)
        metal.frustum((px, y, zt - C["w"] / 2), (px, y, zt + C["w"] / 2), C["r"], C["r"], sides, False)
        metal.annulus((px, y, zt - C["w"] / 2), (0.0, 0.0, -1.0), B["ext"]["r"], C["r"], sides)
        metal.annulus((px, y, zt + C["w"] / 2), (0.0, 0.0, 1.0), B["ext"]["r"], C["r"], sides)
        metal.box(px + C["r"], tx - C["r"], y - C["w"] / 2, y + C["w"] / 2, zt - C["body"] / 2, zt + C["body"] / 2)
        if extensions:
            _extension(ext, px, y, ext_top)
    return parts.done()


def _extension(piece, x: float, y: float, top: float) -> None:
    """Przedłużka 50 cm (wierzch na ``top``) i tuleja na styku ze sztycą TLS P 431."""
    E = BANNER["ext"]
    sides = BANNER["tube"]["sides"]
    bottom = top - E["length"]
    piece.frustum((x, y, bottom), (x, y, top), E["r"], E["r"], sides)
    piece.frustum((x, y, bottom - E["sleeve_h"] / 2), (x, y, bottom + E["sleeve_h"] / 2), E["sleeve_r"], E["sleeve_r"], sides)


def extension_parts():
    """Sama przedłużka z tuleją w osi (0, 0), wierzch w z = 0 — osobna część z kartą magazynu (lista sprzętu w raporcie)."""
    parts = _Pieces()
    _extension(parts.of(BANNER["colors"]["ext"]), 0.0, 0.0, 0.0)
    return parts.done()


def fabric_parts(spec: dict):
    """Tkanina frontu (prostopadłościan grubości tkaniny, front w x = 0) — z górną krawędzią w z = 0."""
    parts = _Pieces()
    parts.of(BANNER["colors"]["front"]).box(-BANNER["fabric"], 0.0, -spec["width"] / 2, spec["width"] / 2, -spec["height"], 0.0)
    return parts.done()


def banner_mesh(spec: dict, extensions: bool = True) -> trimesh.Trimesh:
    return to_mesh(banner_parts(spec, extensions))


def extension_mesh() -> trimesh.Trimesh:
    return to_mesh(extension_parts())


def fabric_mesh(spec: dict) -> trimesh.Trimesh:
    return to_mesh(fabric_parts(spec))


def plate_size() -> dict:
    """Wymiary płyty WB 431 B (do części z kartą)."""
    return {"w": GRAVITY["plate"], "d": GRAVITY["plate"], "h": GRAVITY_PLATE_TOP}
