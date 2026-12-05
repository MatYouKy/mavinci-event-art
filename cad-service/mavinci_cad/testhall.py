"""Syntetyczna sala testowa (DXF) do sprawdzania konwertera.

To NIE jest rzut żadnego istniejącego obiektu. Plan jest wygenerowany po to,
żeby przetestować typowe elementy rysunków architektonicznych: ściany z otworami,
słupy z kreskowaniem, okna, drzwi jako bloki (także skalowane i obracane),
łuki i polilinie z łukami, splajn, elipsę, opisy, wymiary i warstwę zamrożoną.

Rysunek w milimetrach: sala 16 × 24 m, scena przy górnej ścianie (y = 24 000).
Środek przedniej krawędzi sceny 6 × 4 m (0,5 m od ściany): (8 000; 19 500) mm,
kierunek do widowni: w dół rysunku (270°).
"""

from __future__ import annotations

from pathlib import Path

import ezdxf
import numpy as np

from .venue import VenueTransform

W, L, T = 16000.0, 24000.0, 300.0
STAGE_REFERENCE = VenueTransform(origin=(8.0, 19.5), audience_deg=270.0)
HALL_HEIGHT_M = 4.5
LABEL = "SALA TESTOWA — PLAN SYNTETYCZNY (NIE JEST TO RZUT ISTNIEJĄCEGO OBIEKTU)"


def _wall(msp, a, b, layer="A-MURY", poly=False):
    if poly:
        msp.add_lwpolyline([a, b], dxfattribs={"layer": layer})
    else:
        msp.add_line(a, b, dxfattribs={"layer": layer})


def write_test_hall(path: str | Path, dxfversion: str = "R2013") -> Path:
    doc = ezdxf.new(dxfversion, setup=True, units=4)
    doc.header["$MEASUREMENT"] = 1
    for name, color in [("A-MURY", 7), ("A-SLUPY", 8), ("A-OKNA", 4), ("A-DRZWI", 3), ("A-BAR", 6),
                        ("A-OPISY", 2), ("A-WYMIARY", 1), ("A-KRESKOWANIE", 9), ("A-DEKOR", 5),
                        ("A-MEBLE-ISTNIEJACE", 30)]:
        doc.layers.add(name, color=color)
    doc.layers.get("A-MEBLE-ISTNIEJACE").freeze()
    msp = doc.modelspace()

    # Ściany z otworami: wejście (dół), wyjście ewakuacyjne (lewa), zaplecze (prawa).
    _wall(msp, (0, 0), (7000, 0))
    _wall(msp, (9000, 0), (W, 0))
    _wall(msp, (-T, -T), (7000, -T), poly=True)
    _wall(msp, (9000, -T), (W + T, -T), poly=True)
    for x in (7000, 9000):
        _wall(msp, (x, -T), (x, 0))
    _wall(msp, (0, 0), (0, 10000))
    _wall(msp, (0, 11200), (0, L))
    _wall(msp, (-T, -T), (-T, 10000), poly=True)
    _wall(msp, (-T, 11200), (-T, L + T), poly=True)
    for y in (10000, 11200):
        _wall(msp, (-T, y), (0, y))
    _wall(msp, (W, 0), (W, 22000))
    _wall(msp, (W, 23000), (W, L))
    _wall(msp, (W + T, -T), (W + T, 22000), poly=True)
    _wall(msp, (W + T, 23000), (W + T, L + T), poly=True)
    for y in (22000, 23000):
        _wall(msp, (W, y), (W + T, y))
    _wall(msp, (0, L), (W, L))
    _wall(msp, (-T, L + T), (W + T, L + T), poly=True)

    # Okna w prawej ścianie.
    for y0, y1 in ((3000, 5000), (8000, 10000), (13000, 15000)):
        for x in (W + 100, W + 200):
            msp.add_line((x, y0), (x, y1), dxfattribs={"layer": "A-OKNA"})
        for y in (y0, y1):
            msp.add_line((W, y), (W + T, y), dxfattribs={"layer": "A-OKNA"})

    # Drzwi: blok na warstwie 0 (dziedziczy warstwę wstawienia).
    door = doc.blocks.new("DRZWI_1000")
    door.add_line((0, 0), (0, 1000))
    door.add_arc((0, 0), 1000, 0, 90)
    msp.add_blockref("DRZWI_1000", (7000, 0), dxfattribs={"layer": "A-DRZWI"})
    msp.add_blockref("DRZWI_1000", (9000, 0), dxfattribs={"layer": "A-DRZWI", "xscale": -1})
    msp.add_blockref("DRZWI_1000", (0, 10000), dxfattribs={"layer": "A-DRZWI", "rotation": 90,
                                                           "xscale": 1.2, "yscale": 1.2})
    msp.add_blockref("DRZWI_1000", (W, 23000), dxfattribs={"layer": "A-DRZWI", "rotation": 270})

    # Słupy 50 × 50 cm z kreskowaniem.
    for cx, cy in ((4000, 8000), (12000, 8000), (4000, 14000), (12000, 14000)):
        sq = [(cx - 250, cy - 250), (cx + 250, cy - 250), (cx + 250, cy + 250), (cx - 250, cy + 250)]
        msp.add_lwpolyline(sq, close=True, dxfattribs={"layer": "A-SLUPY"})
        hatch = msp.add_hatch(color=8, dxfattribs={"layer": "A-KRESKOWANIE"})
        hatch.paths.add_polyline_path(sq, is_closed=True)

    # Bar: polilinia z łukiem (bulge) na końcu.
    msp.add_lwpolyline([(1500, 1500, 0), (2100, 1500, 0), (2100, 6200, 1.0), (1500, 6200, 0)], format="xyb",
                       close=True, dxfattribs={"layer": "A-BAR"})
    msp.add_line((300, 1500), (1500, 1500), dxfattribs={"layer": "A-BAR"})

    # Dekoracje: kotara (splajn) przy ścianie sceny i elipsa (rzeźba w rogu sali).
    fit = [(2000 + k * 1000, 23800 - (120 if k % 2 else 0)) for k in range(13)]
    msp.add_spline(fit, dxfattribs={"layer": "A-DEKOR"})
    msp.add_ellipse((13500, 2000), major_axis=(900, 0), ratio=0.5, dxfattribs={"layer": "A-DEKOR"})

    # Zamrożona warstwa z istniejącymi meblami — konwerter ma ją pominąć.
    for k in range(6):
        msp.add_circle((3000 + k * 2000, 4000), 900, dxfattribs={"layer": "A-MEBLE-ISTNIEJACE"})

    # Opisy i wymiar.
    msp.add_text(LABEL, height=350, dxfattribs={"layer": "A-OPISY"}).set_placement((-300, -2200))
    msp.add_text("WEJŚCIE GŁÓWNE", height=250, dxfattribs={"layer": "A-OPISY"}).set_placement((7000, -900))
    msp.add_text("BAR", height=250, dxfattribs={"layer": "A-OPISY"}).set_placement((2400, 4000))
    msp.add_mtext("ZAPLECZE\\PWYJŚCIE SERWISOWE", dxfattribs={"layer": "A-OPISY", "char_height": 200,
                                                             "insert": (16600, 22800)})
    msp.add_text("WYJŚCIE EWAKUACYJNE", height=200, dxfattribs={"layer": "A-OPISY", "rotation": 90}
                 ).set_placement((-700, 9800))
    dim = msp.add_linear_dim(base=(0, -1300), p1=(-T, -T), p2=(W + T, -T), dxfattribs={"layer": "A-WYMIARY"})
    dim.render()

    out = Path(path)
    doc.saveas(str(out))
    return out


def expected_scene_bounds() -> tuple[tuple[float, float], tuple[float, float]]:
    """Zakres wnętrza sali (bez grubości ścian) w układzie sceny [m]: ((Xmin, Xmax), (Ymin, Ymax))."""
    corners = [(0.0, 0.0), (W / 1000, 0.0), (0.0, L / 1000), (W / 1000, L / 1000)]
    pts = [STAGE_REFERENCE.apply(np.array([[x, y, 0.0]]))[0] for x, y in corners]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return (min(xs), max(xs)), (min(ys), max(ys))
