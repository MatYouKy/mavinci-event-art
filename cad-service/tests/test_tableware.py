"""Nakrycie stołów (u402–u403): obrus, krzesła i zastawa jak w edytorze wizualizacji (``visualizationTableware.ts``), wymiary
zastawy z kart producentów (``tableware.WARE_MODELS``)."""

from __future__ import annotations

import numpy as np
import pytest

from mavinci_cad import tableware
from mavinci_cad.geometry import _hex_rgba, expand_scene
from mavinci_cad.scene import Item, Scene

FULL = {
    "cloth": "drop", "cloth_color": "#112233", "chair": "cover", "chair_color": "#ffffff", "sash_color": "#aa0000",
    "plates": "soup", "charger": "beads", "charger_color": "#1f1f22", "charger_size": 0.32, "napkin": "fan",
    "napkin_color": "#880000", "cutlery": "gold", "glasses": ["water", "wine", "flute"],
}


def _table(kind: str, params: dict):
    scene = Scene(name="t")
    scene.add(Item(kind, "Stół 1", params=params))
    return expand_scene(scene)


def _colors(mesh) -> set:
    return {tuple(int(v) for v in c[:3]) for c in mesh.visual.face_colors}


def _rgb(*colors) -> set:
    return {_hex_rgba(c)[:3] for c in colors}


def _role(parts, role: str) -> np.ndarray:
    return np.concatenate([pos for r, pos, _ in parts if r == role])


def test_table_dressing_defaults_like_editor():
    """Bez ustawień: obrus do ziemi, przy każdym miejscu krzesło bankietowe (ta sama bryła), bez nakrycia."""
    parts, geo = _table("table_round", {"diameter": 1.8, "seats": 10, "chair_offset": 0.275})
    table = parts[0]
    assert table.name == "Stół 1" and table.outline == "circle_table"
    assert _colors(geo.mesh(table.geom_key)) == _rgb(tableware.WARE["cloth_color"])
    chairs = [p for p in parts if p.name == "Krzesło"]
    assert len(chairs) == 10 and len({p.geom_key for p in chairs}) == 1 and not [p for p in parts if p.name == "Nakrycie"]
    assert all(p.outline == "none" and p.catalog is None for p in chairs)
    assert _colors(geo.mesh(chairs[0].geom_key)) == _rgb(tableware.WARE["chair_color"], tableware.WARE["frame"])
    # Krzesła 0,275 m od krawędzi stołu (środek siedziska) — jak w edytorze (CHAIR_ZONE_M / 2), przodem do stołu.
    first = chairs[0].matrix
    assert first[0, 3] == pytest.approx(0.9 + 0.275) and first[1, 3] == pytest.approx(0.0, abs=1e-9)
    assert first[:3, 0] @ np.array([-1.0, 0.0, 0.0]) == pytest.approx(1.0)


def test_table_dressing_full_setting():
    """Pełne nakrycie: obrus ze zwisem i nogi, pokrowce z szarfą, przy każdym miejscu nakrycie (ta sama bryła) od krawędzi stołu."""
    parts, geo = _table("table_round", {"diameter": 1.8, "seats": 10, "chair_offset": 0.275, **FULL})
    table, chairs, places = parts[0], [p for p in parts if p.name == "Krzesło"], [p for p in parts if p.name == "Nakrycie"]
    assert table.color == pytest.approx((0x11 / 255, 0x22 / 255, 0x33 / 255, 1.0))
    assert _colors(geo.mesh(table.geom_key)) == _rgb("#112233", tableware.WARE["legs"])
    assert _colors(geo.mesh(chairs[0].geom_key)) == _rgb("#ffffff", "#aa0000")
    assert len(places) == 10 and len({p.geom_key for p in places}) == 1
    place = geo.mesh(places[0].geom_key)
    assert _colors(place) == _rgb("#1f1f22", tableware.WARE["plate"], "#880000", tableware.CUTLERY["gold"], tableware.WARE["glass"])
    # Nakrycie na obrusie (2 mm nad blatem 0,76 m), od krawędzi stołu w głąb; najwyższy kieliszek do szampana 215 mm.
    m = places[0].matrix
    assert m[2, 3] == pytest.approx(0.762) and m[0, 3] == pytest.approx(0.9)
    assert place.bounds[0][2] == pytest.approx(0.0, abs=1e-6) and place.bounds[1][2] == pytest.approx(0.215)
    # Ta sama scena — te same bryły; inna serwetka — inne nakrycie, te same krzesła.
    scene = Scene(name="t")
    scene.add(Item("table_round", "A", params={"diameter": 1.8, "seats": 10, **FULL}))
    scene.add(Item("table_round", "B", x=3, params={"diameter": 1.8, "seats": 10, **FULL, "napkin_color": "#008800"}))
    parts, _ = expand_scene(scene)
    keys = {(p.item.name, p.name): p.geom_key for p in parts}
    assert keys[("A", "Krzesło")] == keys[("B", "Krzesło")] and keys[("A", "Nakrycie")] != keys[("B", "Nakrycie")]


def test_rect_table_bare_top_and_legs():
    """Stół prostokątny bez obrusa: blat i nogi, nakrycie po obu stronach (8 miejsc), krzesła chiavari z poduszką."""
    parts, geo = _table("table_rect", {"length": 2.4, "width": 0.9, "seats_per_side": 4, "sides": 2, "chair_offset": 0.275,
                                       "cloth": "none", "chair": "chiavari", "chair_color": "#c9a227", "plates": "flat",
                                       "cutlery": "silver"})
    assert _colors(geo.mesh(parts[0].geom_key)) == _rgb(tableware.WARE["top"], tableware.WARE["legs"])
    places = [p for p in parts if p.name == "Nakrycie"]
    assert len(places) == 8
    # Nakrycia przy obu długich bokach, na krawędzi stołu (x = ±0,45 m), na blacie 0,76 m, przodem do środka stołu.
    xs = sorted(round(p.matrix[0, 3], 6) for p in places)
    assert xs == [-0.45] * 4 + [0.45] * 4 and all(p.matrix[2, 3] == pytest.approx(0.76) for p in places)
    for p in places:
        assert p.matrix[:3, 0] @ np.array([-np.sign(p.matrix[0, 3]), 0.0, 0.0]) == pytest.approx(1.0)
    assert _colors(geo.mesh(places[0].geom_key)) == _rgb(tableware.WARE["plate"], tableware.CUTLERY["silver"])


def test_tableware_dimensions_from_manufacturers():
    """Wymiary zastawy jak na kartach producentów: sztućce HENDI Profi Line, porcelana Lubiana, szkło Krosno, sprzęt z magazynu."""
    m = tableware.WARE_MODELS
    d = tableware.dressing({"plates": "soup", "charger": "rim", "charger_size": 0.32, "cutlery": "silver",
                            "glasses": ["water", "wine", "flute"]})
    parts = tableware.place_parts(d)
    s, edge = 0.32, tableware.WARE["edge"]
    metal = _role(parts, "cutlery")
    # Widelec przy x = 0,04: od końca trzonka do czubków zębów 205 mm, nóż 225 mm, łyżka 205 mm.
    fork = metal[np.abs(metal[:, 1] - (s / 2 + 0.028)) < 0.02]
    assert fork[:, 0].max() - fork[:, 0].min() == pytest.approx(m["fork"]["length"], abs=1e-6)
    knife = metal[np.abs(metal[:, 1] + (s / 2 + 0.022)) < 0.015]
    assert knife[:, 0].max() - knife[:, 0].min() == pytest.approx(m["knife"]["length"], abs=1e-6)
    spoon = metal[(np.abs(metal[:, 1] + (s / 2 + 0.06)) < 0.025) & (metal[:, 0] < 0.3)]
    assert spoon[:, 0].max() - spoon[:, 0].min() == pytest.approx(m["spoon"]["length"], abs=1e-6)
    dessert = metal[metal[:, 0] > edge + s]
    assert dessert[:, 1].max() - dessert[:, 1].min() == pytest.approx(m["dessert"]["length"], abs=1e-3)
    assert fork[:, 2].max() < 0.016 and knife[:, 2].max() - knife[:, 2].min() <= 0.005 + 1e-9
    # Talerz płytki Ø 270 mm, głęboki Ø 225 mm na płytkim, podstawka Ø 320 mm ze złotym rantem 15 mm.
    plate = _role(parts, "plate")
    cx = edge + s / 2
    r = np.hypot(plate[:, 0] - cx, plate[:, 1])
    assert r.max() == pytest.approx(m["plate"]["diameter"] / 2, abs=1e-6)
    assert plate[:, 2].max() == pytest.approx(tableware.CHARGER_FLOOR + tableware.PLATE_FLOOR + m["soup"]["height"])
    charger = _role(parts, "charger")
    assert np.hypot(charger[:, 0] - cx, charger[:, 1]).max() == pytest.approx(s / 2, abs=1e-6)
    assert charger[:, 2].max() == pytest.approx(m["charger"]["rim"])
    beads = _role(tableware.place_parts(tableware.dressing({"charger": "beads", "charger_size": 0.32})), "charger")
    assert beads[:, 2].max() == pytest.approx(m["charger"]["beads"])
    # Szkło: wysokość i największa średnica każdego naczynia.
    glass = _role(parts, "glass")
    for name, (x, y) in {"water": (edge + s + 0.035, -s / 2 + 0.02), "wine": (edge + s - 0.01, -s / 2 - 0.06),
                         "flute": (edge + s + 0.065, -s / 2 + 0.1)}.items():
        rr = np.hypot(glass[:, 0] - x, glass[:, 1] - y)
        own = glass[rr <= m[name]["diameter"] / 2 + 0.001]
        assert own[:, 2].max() == pytest.approx(m[name]["height"]), name
        assert 2 * np.hypot(own[:, 0] - x, own[:, 1] - y).max() == pytest.approx(m[name]["diameter"], abs=2e-3), name
    # Wersja do plików: te same wymiary (sztućce co do 1 mm — rzadsze przekroje łuku), mniej trójkątów.
    light = tableware.place_parts(d, fine=False)
    assert sum(len(p) for _, p, _ in light) < sum(len(p) for _, p, _ in parts) / 2
    for role in ("plate", "glass", "charger", "cutlery"):
        a, b = _role(parts, role), _role(light, role)
        tol = 1e-3 if role == "cutlery" else 1e-6
        assert b.max(axis=0) == pytest.approx(a.max(axis=0), abs=tol) and b.min(axis=0) == pytest.approx(a.min(axis=0), abs=tol), role


def test_table_dressing_validation():
    with pytest.raises(ValueError, match="obrus"):
        tableware.dressing({"cloth": "silk"}, "Stół 1")
    with pytest.raises(ValueError, match="kieliszki"):
        tableware.dressing({"glasses": ["mug"]}, "Stół 1")
    with pytest.raises(ValueError, match="sztućce"):
        tableware.dressing({"cutlery": "plastic"}, "Stół 1")
    d = tableware.dressing({"cloth_color": "red", "charger_size": 0.9, "sash_color": "#ABCDEF"})
    assert d.cloth_color == tableware.WARE["cloth_color"] and d.charger_size == tableware.WARE["charger_max"] and d.sash == "#abcdef"
    # Pokrowiec bez szarfy — szarfy nie ma w siatce.
    assert tableware.look(tableware.dressing({"chair": "cover"}), "trim") is None


def test_drape_and_wreath():
    """Serweta przewieszona przez krawędź i wianek na środku stołu (u473, jak ``drapeMeshes`` / ``wreathMeshes`` w CRM)."""
    with pytest.raises(ValueError, match="wianek"):
        tableware.dressing({"wreath": "roses"}, "Stół 1")
    with pytest.raises(ValueError, match="średnica wianka"):
        tableware.dressing({"wreath_size": 0.2}, "Stół 1")
    d = tableware.dressing({"drape_color": "#B3141D", "charger": "rim", "wreath": "poinsettia", "wreath_candles": "all"})
    assert d.drape == "#b3141d" and tableware.look(d, "drape") == "#b3141d" and tableware.look(tableware.dressing({}), "drape") is None
    assert tableware.drape_parts(tableware.dressing({}), 0.9, 0.0) == [] and tableware.wreath_parts(tableware.dressing({})) == []
    # Serweta: 5 cm za podkładką Ø 32 cm, 35 cm zwisu; przy stole okrągłym zwis 0,2–1,7 mm od walca obrusa (ze zwisem — 0,91 m).
    for radius, extra in ((0.9, 0.0), (0.9, 0.01), (None, 0.0)):
        pos = _role(tableware.drape_parts(d, radius, extra), "drape")
        assert pos[:, 0].max() == pytest.approx(0.025 + 0.32 + 0.05) and pos[:, 2].min() == pytest.approx(-0.35)
        assert pos[:, 2].max() == pytest.approx(0.0017) and pos[:, 1].max() == pytest.approx(0.15, abs=0.003)
        hang = pos[pos[:, 2] < -0.01]
        gap = -hang[:, 0] - extra if radius is None else np.hypot(hang[:, 0] - radius, hang[:, 1]) - (radius + extra)
        assert gap.min() > 0.0002 - 1e-9 and gap.max() < 0.0017 + 1e-9
    # Wianek: średnica jak w ustawieniach, nic pod blatem; świece i lampiony.
    for style in ("poinsettia", "pine"):
        for size in (0.4, 0.6, 0.9):
            parts = tableware.wreath_parts(tableware.dressing({"wreath": style, "wreath_size": size}))
            pos = np.concatenate([p for _, p, _ in parts])
            assert abs(2 * np.hypot(pos[:, 0], pos[:, 1]).max() - size) < 0.012 and pos[:, 2].min() > -1e-9
    roles = {r for r, _, _ in tableware.wreath_parts(d)}
    assert roles == {"greens", "bloom", "bud", "wax", "wick", "flame", "glass", "gilt", "metal"}
    assert tableware.wreath_spots(True, 1.8) == [(0.0, 0.0)] and [y for _, y in tableware.wreath_spots(False, 6.0)] == [-2.0, 0.0, 2.0]
    # W scenie: serweta przy każdym miejscu (ta sama bryła), wianek na obrusie ze zwisem; nazwy „Nakrycie …” (bez nich USDZ).
    parts, geo = _table("table_round", {"diameter": 1.8, "seats": 8, "cloth": "drop", "drape_color": "#b3141d", "wreath": "pine",
                                        "wreath_color": "#123456", "wreath_candles": "lanterns", "wreath_size": 0.6})
    drapes = [p for p in parts if p.name == "Nakrycie — serweta"]
    wreaths = [p for p in parts if p.name == "Nakrycie — wianek"]
    assert len(drapes) == 8 and len({p.geom_key for p in drapes}) == 1 and len(wreaths) == 1
    assert drapes[0].matrix[0, 3] == pytest.approx(0.9) and drapes[0].matrix[2, 3] == pytest.approx(0.762)
    assert wreaths[0].matrix[2, 3] == pytest.approx(0.762) and wreaths[0].matrix[0, 3] == pytest.approx(0.0)
    assert _colors(geo.mesh(drapes[0].geom_key)) == _rgb("#b3141d")
    assert _colors(geo.mesh(wreaths[0].geom_key)) == _rgb(tableware.WARE["pine"], "#123456", tableware.WARE["gilt"], tableware.WARE["glass"],
                                                          tableware.WARE["metal"], tableware.WARE["wax"], tableware.WARE["wick"],
                                                          tableware.WARE["flame"])
    parts, _ = _table("table_rect", {"length": 4.0, "width": 0.9, "seats_per_side": 4, "sides": 2, "wreath": "poinsettia"})
    assert sorted(round(p.matrix[1, 3], 6) for p in parts if p.name == "Nakrycie — wianek") == [-1.0, 1.0]
