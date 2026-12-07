"""Układ sal i podział rzutu (room_layout.py, u412): sale z wymiarów i z rzutów na wspólnym rzucie, ściany przesuwne."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import ezdxf
import numpy as np
import pytest

from mavinci_cad.room_layout import check_layout, compose_layout, cut_band, label_point, place
from mavinci_cad.rooms import load_object, venue_for
from mavinci_cad.venue import VenueTransform, read_venue


def _zip(path: Path, spec: dict, files: dict[str, bytes] | None = None) -> Path:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("uklad.json", json.dumps(spec))
        for name, data in (files or {}).items():
            zf.writestr(name, data)
    path.write_bytes(buf.getvalue())
    return path


def _rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def _lines(dxf: Path, layer: str) -> np.ndarray:
    return read_venue(dxf).segments.get(layer, np.zeros((0, 2, 3)))[:, :, :2]


def _room_plan(path: Path) -> Path:
    """Rzut jednej sali 10 × 6 m (ściany podwójne co 0,2 m), z częścią sali i ścianą przesuwną z pliku."""
    doc = ezdxf.new("R2013", setup=False, units=6)
    msp = doc.modelspace()
    for layer in ("SCIANY", "CZESCI_SAL", "PODZIAL_X", "MEBLE"):
        doc.layers.add(layer)
    for ring in (_rect(0, 0, 10, 6), _rect(-0.2, -0.2, 10.2, 6.2)):
        msp.add_lwpolyline(ring, close=True, dxfattribs={"layer": "SCIANY"})
    msp.add_lwpolyline(_rect(0, 0, 10, 6), close=True, dxfattribs={"layer": "CZESCI_SAL"})
    msp.add_text("Z pliku", height=0.3, dxfattribs={"layer": "CZESCI_SAL", "insert": (5, 3)})
    msp.add_line((5, 0), (5, 6), dxfattribs={"layer": "PODZIAL_X"})
    msp.add_line((1, 1), (2, 1), dxfattribs={"layer": "MEBLE"})
    doc.saveas(path)
    return path


def test_layout_rooms_from_dimensions(tmp_path):
    """Sale z samych wymiarów (jak Nautica 1 i 2): obrysy są ścianami, między nimi ściana przesuwna — ściana stała wycięta."""
    spec = {"format": "mavinci-uklad", "version": 1, "nazwa": "Nautica", "rzuty": [],
            "sale": [{"nazwa": "Nautica 1", "obrys": _rect(0, 0, 8.2, 13.2), "wysokosc_m": 3.2, "sciany": True},
                     {"nazwa": "Nautica 2", "obrys": _rect(8.2, 0, 17.3, 13.2), "wysokosc_m": None, "sciany": True}],
            "sciany_przesuwne": [{"miedzy": ["Nautica 1", "Nautica 2"], "odcinek": [8.2, 0, 8.2, 13.2], "pas_m": 0.15}]}
    report = compose_layout(_zip(tmp_path / "u.zip", spec), tmp_path / "out", "rzut")
    assert [(p["nazwa"], p["wysokosc_m"], p["pole_m2"]) for p in report["czesci"]] == [("Nautica 1", 3.2, 108.24), ("Nautica 2", None, 120.12)]
    assert report["sciany_przesuwne"] == {"PODZIAL_1": ["Nautica 1", "Nautica 2"]}
    assert set(report["pliki"]) == {"dxf", "podglad", "linie"} and report["zrodlo"] == "Nautica"
    assert report["uklad"] == {"rzuty": 0, "sale": 2, "sciany_przesuwne": 1}
    dxf = tmp_path / "out" / "rzut.dxf"
    walls = _lines(dxf, "SCIANY")
    on_partition = [s for s in walls if np.allclose(s[:, 0], 8.2) and min(s[:, 1]) < 13.1 and max(s[:, 1]) > 0.1]
    assert not on_partition and len(walls) == 6  # 4 + 4 krawędzie bez dwóch wspólnych
    data = load_object(dxf)
    closed = venue_for(data, ["Nautica 1"], VenueTransform())
    assert closed["closed"] == ["PODZIAL_1"] and "PODZIAL_1" in closed["wall_layers"]
    joined = venue_for(data, None, VenueTransform())
    assert joined["open"] == ["PODZIAL_1"] and joined["height"] == 3.2
    assert (tmp_path / "out" / "rzut_podglad.png").read_bytes()[:4] == b"\x89PNG"


def test_layout_places_room_plan(tmp_path):
    """Rzut sali obrócony o 90° wokół środka i przesunięty; części i ściany przesuwne z pliku nie przechodzą do układu."""
    plan = _room_plan(tmp_path / "sala.dxf")
    spec = {"format": "mavinci-uklad", "version": 1, "nazwa": "Układ",
            "rzuty": [{"plik": "rzuty/0.dxf", "obrot": 90, "srodek": [5, 3], "przesuniecie": [20, 10]}],
            "sale": [{"nazwa": "Concordia", "obrys": _rect(17, 5, 23, 15), "wysokosc_m": 4, "sciany": False},
                     {"nazwa": "Hol", "obrys": _rect(23, 5, 30, 15), "sciany": True}],
            "sciany_przesuwne": [{"miedzy": ["Concordia", "Hol"], "odcinek": [23.1, 5, 23.1, 15], "pas_m": 0.3}]}
    report = compose_layout(_zip(tmp_path / "u.zip", spec, {"rzuty/0.dxf": plan.read_bytes()}), tmp_path / "out", "rzut")
    assert [p["nazwa"] for p in report["czesci"]] == ["Concordia", "Hol"]
    dxf = tmp_path / "out" / "rzut.dxf"
    venue = read_venue(dxf)
    assert "CZESCI_SAL" not in venue.segments  # warstwa części wyłączona — bez linii w rzucie
    furniture = venue.segments["MEBLE"][0, :, :2]
    assert np.allclose(sorted(map(tuple, furniture)), [(22.0, 6.0), (22.0, 7.0)])  # (1,1)→(22,6), (2,1)→(22,7)
    assert "PRZESUWNE_Z_RZUTU" in venue.segments and "PODZIAL_X" not in venue.segments
    inner = venue.segments["SCIANY"][:, :, :2]
    # Ściana sali od strony holu (x = 23 i 23,2 po obrocie) wycięta w pasie 0,3 m od ściany przesuwnej.
    assert not [s for s in inner if np.allclose(s[:, 0], s[0, 0]) and 22.9 < s[0, 0] < 23.35 and abs(s[0, 1] - s[1, 1]) > 1]
    assert report["sciany_przesuwne"] == {"PODZIAL_1": ["Concordia", "Hol"]}


def test_layout_split_object_plan(tmp_path):
    """Podział rzutu obiektu (rzut bez przesunięcia): dwie sale narysowane w CRM, ściana między nimi przesuwna."""
    doc = ezdxf.new("R2013", setup=False, units=6)
    msp = doc.modelspace()
    doc.layers.add("SCIANY")
    for a, b in (((0, 0), (24, 0)), ((24, 0), (24, 16)), ((24, 16), (0, 16)), ((0, 16), (0, 0)),
                 ((11.9, 0), (11.9, 16)), ((12.1, 0), (12.1, 16))):
        msp.add_line(a, b, dxfattribs={"layer": "SCIANY"})
    doc.saveas(tmp_path / "obiekt.dxf")
    spec = {"format": "mavinci-uklad", "version": 1, "nazwa": "Obiekt",
            "rzuty": [{"plik": "rzut.dxf", "obrot": 0, "srodek": [0, 0], "przesuniecie": [0, 0]}],
            "sale": [{"nazwa": "A", "obrys": _rect(0, 0, 11.9, 16)}, {"nazwa": "B", "obrys": _rect(12.1, 0, 24, 16)}],
            "sciany_przesuwne": [{"miedzy": ["A", "B"], "odcinek": [12, 0, 12, 16], "pas_m": 0.25}]}
    report = compose_layout(_zip(tmp_path / "u.zip", spec, {"rzut.dxf": (tmp_path / "obiekt.dxf").read_bytes()}), tmp_path / "out", "rzut")
    assert report["sciany_przesuwne"] == {"PODZIAL_1": ["A", "B"]}
    walls = _lines(tmp_path / "out" / "rzut.dxf", "SCIANY")
    assert len(walls) == 4 and not [s for s in walls if 11 < s[0, 0] < 13 and 11 < s[1, 0] < 13]


def test_layout_errors(tmp_path):
    base = {"format": "mavinci-uklad", "version": 1, "rzuty": [], "sciany_przesuwne": []}
    with pytest.raises(ValueError, match="mavinci-uklad"):
        check_layout({"format": "inne"})
    with pytest.raises(ValueError, match="powtarza się"):
        check_layout({**base, "sale": [{"nazwa": "A", "obrys": _rect(0, 0, 1, 1)}, {"nazwa": "a", "obrys": _rect(2, 0, 3, 1)}]})
    with pytest.raises(ValueError, match="0,25 m²"):
        check_layout({**base, "sale": [{"nazwa": "A", "obrys": _rect(0, 0, 0.1, 0.1)}]})
    with pytest.raises(ValueError, match="nieprawidłowa liczba"):
        check_layout({**base, "sale": [{"nazwa": "A", "obrys": [[0, 0], [1, float("nan")], [0, 1]]}]})
    assert check_layout({**base, "sale": [{"nazwa": "Sala; 2", "obrys": _rect(0, 0, 1, 1)}]})["sale"][0]["nazwa"] == "Sala, 2"
    far = {**base, "sale": [{"nazwa": "A", "obrys": _rect(0, 0, 5, 5), "sciany": True}, {"nazwa": "B", "obrys": _rect(5, 0, 10, 5), "sciany": True}],
           "sciany_przesuwne": [{"miedzy": ["A", "B"], "odcinek": [2.5, 0.5, 2.5, 4.5]}]}
    with pytest.raises(ValueError, match="przylega do 0"):
        compose_layout(_zip(tmp_path / "far.zip", far), tmp_path / "far", "rzut")
    with pytest.raises(ValueError, match="brak rzutu"):
        compose_layout(_zip(tmp_path / "miss.zip", {**base, "rzuty": [{"plik": "../x.dxf"}], "sale": []}), tmp_path / "m", "rzut")
    with pytest.raises(ValueError, match="pusty"):
        compose_layout(_zip(tmp_path / "empty.zip", {**base, "sale": []}), tmp_path / "e", "rzut")


def test_cut_band_and_helpers():
    segs = np.array([[[-5, 0], [20, 0]], [[0, 0.1], [10, 0.1]], [[0, 2], [10, 2]], [[3, -1], [3, 1]]], dtype=float)
    out = cut_band(segs, (0, 0, 10, 0), 0.2)
    kept = sorted(tuple(np.round(s.reshape(-1), 6)) for s in out)
    assert kept == sorted([(-5.0, 0.0, 0.0, 0.0), (10.0, 0.0, 20.0, 0.0), (0.0, 2.0, 10.0, 2.0), (3.0, -1.0, 3.0, 1.0)])
    assert np.allclose(place(np.array([[1.0, 0.0]]), 90, (0, 0), (5, 5)), [[5, 6]])
    u_shape = [(0, 0), (6, 0), (6, 6), (4, 6), (4, 2), (2, 2), (2, 6), (0, 6)]
    x, y = label_point(u_shape)
    from mavinci_cad.room_layout import _inside

    assert _inside((x, y), u_shape)
