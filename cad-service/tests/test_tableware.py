"""Nakrycie stołów (u402): obrus, krzesła i zastawa jak w edytorze wizualizacji (``visualizationTableware.ts``)."""

from __future__ import annotations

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
    parts, geo = expand_scene(scene)
    part = next(p for p in parts if p.name == "Stół 1")
    return part, geo.mesh(part.geom_key)


def _colors(mesh) -> set:
    return {tuple(int(v) for v in c[:3]) for c in mesh.visual.face_colors}


def test_table_dressing_defaults_like_editor():
    """Bez ustawień: obrus do ziemi w kolorze domyślnym, krzesła bankietowe, bez nakrycia (jak przed u402 w edytorze)."""
    part, mesh = _table("table_round", {"diameter": 1.8, "seats": 10, "chair_offset": 0.275})
    assert part.color == pytest.approx(tuple(c / 255 for c in _hex_rgba(tableware.WARE["cloth_color"])))
    assert _colors(mesh) == {_hex_rgba(c)[:3] for c in (tableware.WARE["cloth_color"], tableware.WARE["chair_color"], tableware.WARE["frame"])}
    assert mesh.bounds[1][2] == pytest.approx(0.926)  # słupki oparcia krzesła bankietowego
    # Krzesła 0,275 m od krawędzi stołu (środek siedziska) — jak w edytorze (CHAIR_ZONE_M / 2).
    assert mesh.bounds[1][0] == pytest.approx(0.9 + 0.275 + 0.215, abs=1e-3)


def test_table_dressing_full_setting():
    """Pełne nakrycie: obrus ze zwisem i nogi stołu, pokrowce z szarfą, podkładki z kulkami, talerze, serwetki, sztućce, kieliszki."""
    part, mesh = _table("table_round", {"diameter": 1.8, "seats": 10, "chair_offset": 0.275, **FULL})
    assert part.color == pytest.approx((0x11 / 255, 0x22 / 255, 0x33 / 255, 1.0))
    expected = {"#112233", "#ffffff", "#aa0000", "#1f1f22", tableware.WARE["plate"], "#880000", tableware.CUTLERY["gold"],
                tableware.WARE["glass"], tableware.WARE["legs"]}
    assert _colors(mesh) == {_hex_rgba(c)[:3] for c in expected}
    # Nakrycie na blacie (nad 0,762 m przy obrusie ze zwisem), kieliszek do szampana 21,5 cm.
    glass = mesh.visual.face_colors[:, :3].tolist().count(list(_hex_rgba(tableware.WARE["glass"])[:3]))
    assert glass > 0
    tops = mesh.triangles[(mesh.visual.face_colors[:, :3] == _hex_rgba(tableware.WARE["glass"])[:3]).all(axis=1)]
    assert tops[:, :, 2].min() == pytest.approx(0.762) and tops[:, :, 2].max() == pytest.approx(0.762 + 0.215)
    # Ta sama scena — ta sama siatka; inne nakrycie — inna.
    scene = Scene(name="t")
    scene.add(Item("table_round", "A", params={"diameter": 1.8, "seats": 10, **FULL}))
    scene.add(Item("table_round", "B", x=3, params={"diameter": 1.8, "seats": 10, **FULL}))
    scene.add(Item("table_round", "C", x=6, params={"diameter": 1.8, "seats": 10, **FULL, "napkin_color": "#008800"}))
    parts, _ = expand_scene(scene)
    keys = {p.name: p.geom_key for p in parts}
    assert keys["A"] == keys["B"] != keys["C"]


def test_rect_table_bare_top_and_legs():
    """Stół prostokątny bez obrusa: blat i nogi, nakrycie po obu stronach (8 miejsc), krzesła chiavari z poduszką."""
    _, mesh = _table("table_rect", {"length": 2.4, "width": 0.9, "seats_per_side": 4, "sides": 2, "chair_offset": 0.275,
                                    "cloth": "none", "chair": "chiavari", "chair_color": "#c9a227", "plates": "flat",
                                    "cutlery": "silver"})
    assert _colors(mesh) == {_hex_rgba(c)[:3] for c in (tableware.WARE["top"], tableware.WARE["legs"], "#c9a227", tableware.WARE["cushion"],
                                                         tableware.WARE["plate"], tableware.CUTLERY["silver"])}
    plates = mesh.triangles[(mesh.visual.face_colors[:, :3] == _hex_rgba(tableware.WARE["plate"])[:3]).all(axis=1)]
    # Talerze przy obu długich bokach, na blacie (0,76 m), w obrysie stołu.
    assert plates[:, :, 0].min() < -0.2 and plates[:, :, 0].max() > 0.2 and abs(plates[:, :, 0]).max() < 0.45
    assert plates[:, :, 2].min() == pytest.approx(0.76)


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
