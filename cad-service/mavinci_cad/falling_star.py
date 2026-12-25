"""Spadająca gwiazda (u558, element scenografii ``falling-star``) — te same liczby i kształty co ``visualizationFallingStar.ts``
w CRM i ``VisualizationFallingStar.swift`` na Macu: jeden dekor z trzech kart magazynu (płyta 1 cm, złote) — gwiazda złota
pięcioramienna 125 × 125 cm (wierzchołki wewnętrzne na 0,425 promienia, jak na zdjęciu karty; na froncie trzy rowki 6 mm równoległe
do krawędzi, osie 4,2, 7,2 i 10,2 cm od krawędzi), ogon spadającej gwiazdy 121 × 139 cm (obrys ze zdjęcia karty wypoziomowany po dolnej
krawędzi, w prostokącie z karty) i dwie podstawy stabilizujące 60 × 11 cm (narożniki r 2 cm) wsunięte w nacięcia u dołu ogona (14
i 61,6 cm od lewego końca), prostopadle do ogona. Gwiazda przykręcona środkiem na froncie ogona, 12 cm pod środkiem ściętego końca na
osi ogona. Całość 166,54 × 190,7 cm.

Układ jak w scenografii: front w +x (ogon z tyłu, gwiazda przed nim), środek szerokości w y = 0, spód w z = 0; ``left`` — ogon w lewo
(jak na zdjęciu karty), ``right`` — odbity. Rowki 1 mm przed frontem gwiazdy, kolor płyty × 0,55. Karty magazynu przychodzą z CRM
(``star_catalog``, ``tail_catalog``, ``base_catalog`` albo ``set_catalog`` — cały dekor).
"""

from __future__ import annotations

import math

PIECE = "falling-star"

FALLING_STAR = {
    # Całość: szerokość i wysokość (szczyt gwiazdy: środek gwiazdy + jej wysokość nad środkiem) [m]; grubość płyt z kart, kolor płyt,
    # rowki — kolor płyty × ``shade``.
    "w": 1.6654,
    "h": 1.216 + 1.25 / (1 + math.sin(54 * math.pi / 180)),
    "thickness": 0.01,
    "color": "#ba9036",
    "shade": 0.55,
    # Gwiazda: prostokąt z karty, wierzchołki wewnętrzne, środek w układzie ogona (u od lewego końca dołu, v od dołu), osie rowków od
    # krawędzi, szerokość rowka, rowki przed frontem.
    "star": {"w": 1.25, "h": 1.25, "inner": 0.425, "center": (1.0404, 1.216), "grooves": (0.042, 0.072, 0.102), "groove": 0.006, "gap": 0.001},
    # Ogon: prostokąt z karty, obrys (u, v) przeciwnie do ruchu wskazówek zegara patrząc na front, trójkąty (indeksy obrysu).
    "tail": {"w": 1.21, "h": 1.39},
    # Podstawy: osie nacięć w ogonie (u), długość, wysokość, promień narożników, odcinki łuku narożnika.
    "base": {"at": (0.14, 0.616), "length": 0.6, "height": 0.11, "radius": 0.02, "segments": 4},
}

TAIL_POINTS = (
        (0.9945, 1.3326), (0.9084, 1.2682), (0.8286, 1.2032), (0.7482, 1.1318), (0.6709, 1.0572), (0.5936, 0.9761), (0.5197, 0.892), (0.449, 0.805),
        (0.3817, 0.7154), (0.3154, 0.6198), (0.2528, 0.5218), (0.194, 0.4218), (0.1368, 0.316), (0.0838, 0.2084), (0.0369, 0.103), (0, 0),
        (1.051, 0), (1.051, 0.004), (1.0422, 0.015), (1.029, 0.0215), (0.9719, 0.033), (0.925, 0.0454), (0.8711, 0.0629), (0.822, 0.0823),
        (0.7602, 0.1137), (0.7331, 0.1323), (0.7112, 0.1511), (0.6857, 0.1784), (0.6636, 0.2087), (0.6455, 0.2413), (0.633, 0.2718), (0.6243, 0.3033),
        (0.6197, 0.3354), (0.6189, 0.3718), (0.6223, 0.4081), (0.6309, 0.4521), (0.6434, 0.495), (0.6607, 0.5404), (0.6831, 0.5884), (0.7087, 0.6348),
        (0.7413, 0.6869), (0.8184, 0.7934), (0.9039, 0.8935), (0.9971, 0.9866), (1.1003, 1.075), (1.21, 1.1608), (1.0793, 1.39),
)
TAIL_TRIS = (
        44, 45, 46, 44, 46, 0, 44, 0, 1, 43, 44, 1, 43, 1, 2, 42, 43, 2, 42, 2, 3, 42, 3, 4, 41, 42, 4, 41, 4, 5,
        40, 41, 5, 40, 5, 6, 40, 6, 7, 40, 7, 8, 40, 8, 9, 17, 18, 19, 40, 9, 10, 17, 19, 20, 40, 10, 11, 14, 15, 16,
        13, 14, 16, 12, 13, 16, 40, 11, 12, 16, 17, 20, 16, 20, 21, 39, 40, 12, 38, 39, 12, 37, 38, 12, 36, 37, 12, 35, 36, 12,
        34, 35, 12, 33, 34, 12, 32, 33, 12, 31, 32, 12, 30, 31, 12, 29, 30, 12, 28, 29, 12, 27, 28, 12, 26, 27, 12, 25, 26, 12,
        24, 25, 12, 23, 24, 12, 16, 21, 22, 22, 23, 12, 12, 16, 22,
)


def y_of(side: str, u: float) -> float:
    """y w układzie elementu z u ogona: ``left`` — ogon w lewo, ``right`` — odbity."""
    return u - FALLING_STAR["w"] / 2 if side == "left" else FALLING_STAR["w"] / 2 - u


def star_ring(side: str):
    """Obrys gwiazdy (y, z) przeciwnie do ruchu wskazówek zegara patrząc na front: od szczytu, co 36°."""
    S = FALLING_STAR["star"]
    rx = S["w"] / (2 * math.cos(18 * math.pi / 180))
    ry = S["h"] / (1 + math.sin(54 * math.pi / 180))
    cy = y_of(side, S["center"][0])
    cz = S["center"][1]
    out = []
    for k in range(10):
        a = (90 + 36 * k) * math.pi / 180
        r = 1 if k % 2 == 0 else S["inner"]
        out.append((cy + rx * r * math.cos(a), cz + ry * r * math.sin(a)))
    return out


def tail(side: str):
    """Ogon: obrys (y, z) przeciwnie do ruchu wskazówek zegara patrząc na front i trójkąty przodu i tyłu."""
    pts = [(y_of(side, u), v) for u, v in TAIL_POINTS]
    tris = [[pts[TAIL_TRIS[k]], pts[TAIL_TRIS[k + 1]], pts[TAIL_TRIS[k + 2]]] for k in range(0, len(TAIL_TRIS) - 2, 3)]
    return (list(reversed(pts)) if side == "right" else pts), tris


def inset(ring, d: float):
    """Obrys przesunięty do środka o ``d`` (każda krawędź równolegle) — wielokąt przeciwnie do ruchu wskazówek zegara."""
    n = len(ring)
    lines = []
    for i, a in enumerate(ring):
        b = ring[(i + 1) % n]
        ey = b[0] - a[0]
        ez = b[1] - a[1]
        length = math.hypot(ey, ez)
        lines.append(((a[0] - ez / length * d, a[1] + ey / length * d), (ey, ez)))
    out = []
    for i, (p, e) in enumerate(lines):
        pp, pe = lines[(i + n - 1) % n]
        cross = pe[0] * e[1] - pe[1] * e[0]
        t = ((p[0] - pp[0]) * e[1] - (p[1] - pp[1]) * e[0]) / cross
        out.append((pp[0] + t * pe[0], pp[1] + t * pe[1]))
    return out


def grooves(side: str):
    """Rowki na froncie gwiazdy: czworokąty (y, z) między obrysami przesuniętymi o oś rowka ± połowę szerokości."""
    S = FALLING_STAR["star"]
    ring = star_ring(side)
    out = []
    for axis in S["grooves"]:
        outer = inset(ring, axis - S["groove"] / 2)
        inner = inset(ring, axis + S["groove"] / 2)
        for i in range(len(outer)):
            j = (i + 1) % len(outer)
            out.append([outer[i], outer[j], inner[j], inner[i]])
    return out


def base_ring():
    """Podstawa w płaszczyźnie (x, z) — x od osi ogona: prostokąt z zaokrąglonymi narożnikami przeciwnie do ruchu wskazówek zegara."""
    B = FALLING_STAR["base"]
    hx = B["length"] / 2 - B["radius"]
    centres = ((hx, B["radius"]), (hx, B["height"] - B["radius"]), (-hx, B["height"] - B["radius"]), (-hx, B["radius"]))
    out = []
    for c, (x, z) in enumerate(centres):
        for k in range(B["segments"] + 1):
            a = (-90 + 90 * c + 90 * k / B["segments"]) * math.pi / 180
            out.append((x + B["radius"] * math.cos(a), z + B["radius"] * math.sin(a)))
    return out


def groove_color(color: str) -> str:
    """Kolor rowków: kolor płyty przyciemniony (``shade``)."""
    return "#" + "".join(f"{int(math.floor(int(color[k:k + 2], 16) * FALLING_STAR['shade'] + 0.5)):02x}" for k in (1, 3, 5))


__all__ = ["PIECE", "FALLING_STAR", "TAIL_POINTS", "TAIL_TRIS", "y_of", "star_ring", "tail", "inset", "grooves", "base_ring", "groove_color"]
