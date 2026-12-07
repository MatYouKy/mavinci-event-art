"""Układ sal i podział rzutu (u412): jeden rzut obiektu złożony z rzutów sal albo z sal narysowanych w CRM.

CRM wysyła paczkę ZIP (``POST /v1/uklad``) z ``uklad.json`` i rzutami DXF (w metrach — ``rzut.dxf`` z lokalizacji):

    {
      "format": "mavinci-uklad", "version": 1, "nazwa": "Nautica i Concordia",
      "rzuty": [{"plik": "rzuty/0.dxf", "obrot": 90, "srodek": [12.5, 6.4], "przesuniecie": [30.1, 4.2]}],
      "sale": [{"nazwa": "Concordia", "obrys": [[x, y], …], "wysokosc_m": 4.0, "sciany": false}],
      "sciany_przesuwne": [{"miedzy": ["Nautica 3", "Concordia"], "odcinek": [x1, y1, x2, y2], "pas_m": 0.25}]
    }

* ``rzuty`` — rysunki ustawione na wspólnym rzucie: punkt rysunku ``p`` trafia w ``R(obrot)·(p − srodek) + przesuniecie``
  (obrót w stopniach przeciwnie do ruchu wskazówek zegara). Warstwa ``CZESCI_SAL`` rysunku jest pomijana (części sal są w
  ``sale``), a jego ściany przesuwne (``PODZIAL…``) zostają zwykłymi liniami (``PRZESUWNE_Z_RZUTU``) — ściany przesuwne
  układu są w ``sciany_przesuwne``. Bez rzutów (sale z samych wymiarów) — pusta lista.
* ``sale`` — części sal we wspólnym układzie: obrys, nazwa (jak sala w CRM), wysokość; ``sciany: true`` — sala bez rzutu
  (z wymiarów): jej obrys jest też ścianą (warstwa ``SCIANY``).
* ``sciany_przesuwne`` — odcinek ściany przesuwnej między dwiema salami (środek styku ich obrysów). Ściany (warstwy ścian)
  wzdłuż odcinka w pasie ``pas_m`` od niego są wycinane — po otwarciu ściany przesuwnej sale są jedną salą.

Wynik jak rzut obiektu (``plans.process_plan``): DXF w metrach z warstwami ``CZESCI_SAL`` i ``PODZIAL_<n>``, raport z częściami
i ścianami przesuwnymi, podgląd PNG, linie dla edytora. Części i ściany przesuwne są sprawdzane jak w rzucie od architekta
(``rooms.object_from_dxf``) — błąd układu wraca do CRM jako komunikat.
"""

from __future__ import annotations

import json
import math
import re
import shutil
import tempfile
from pathlib import Path

import ezdxf
import numpy as np

from .package import _extract
from .plans import process_plan
from .rooms import PARTITION_PREFIX, PARTS_LAYER, load_object
from .venue import WALL_PATTERN, read_venue

LAYOUT_FORMAT = "mavinci-uklad"
LAYOUT_VERSION = 1
MAX_PLANS = 30
MAX_ROOMS = 30
MAX_SLIDING = 60
MAX_OUTLINE_POINTS = 500
WALL_LAYER = "SCIANY"
FILE_PARTITIONS_LAYER = "PRZESUWNE_Z_RZUTU"
BAND_MIN_M, BAND_MAX_M = 0.05, 0.6
PARALLEL_SIN = math.sin(math.radians(5.0))  # ściana „wzdłuż” ściany przesuwnej: do 5°
COORD_MAX_M = 100000.0


def _number(value, what: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or abs(value) > COORD_MAX_M:
        raise ValueError(f"Układ sal: {what} — nieprawidłowa liczba.")
    return float(value)


def _point(value, what: str) -> tuple[float, float]:
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise ValueError(f"Układ sal: {what} — podaj punkt [x, y].")
    return _number(value[0], what), _number(value[1], what)


def _ring_area(ring: list[tuple[float, float]]) -> float:
    return 0.5 * sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1]))


def check_layout(spec: dict) -> dict:
    """Sprawdza ``uklad.json`` i zwraca go z liczbami jako ``float`` (rzuty bez ścieżek — te sprawdza ``compose_layout``)."""
    if not isinstance(spec, dict) or spec.get("format") != LAYOUT_FORMAT:
        raise ValueError("To nie jest układ sal (mavinci-uklad).")
    if int(spec.get("version", 0) or 0) > LAYOUT_VERSION:
        raise ValueError("Układ sal pochodzi z nowszej wersji wizualizatora.")
    plans, rooms, sliding = spec.get("rzuty") or [], spec.get("sale") or [], spec.get("sciany_przesuwne") or []
    if not all(isinstance(v, list) for v in (plans, rooms, sliding)):
        raise ValueError("Układ sal: rzuty, sale i ściany przesuwne to listy.")
    if len(plans) > MAX_PLANS or len(rooms) > MAX_ROOMS or len(sliding) > MAX_SLIDING:
        raise ValueError(f"Układ sal: najwyżej {MAX_PLANS} rzutów, {MAX_ROOMS} sal i {MAX_SLIDING} ścian przesuwnych.")
    out_plans = []
    for index, plan in enumerate(plans, 1):
        if not isinstance(plan, dict) or not isinstance(plan.get("plik"), str):
            raise ValueError(f"Układ sal: rzut {index} bez pliku.")
        out_plans.append({"plik": plan["plik"], "obrot": _number(plan.get("obrot", 0.0), f"obrót rzutu {index}"),
                          "srodek": _point(plan.get("srodek", [0, 0]), f"środek rzutu {index}"),
                          "przesuniecie": _point(plan.get("przesuniecie", [0, 0]), f"położenie rzutu {index}")})
    out_rooms, names = [], set()
    for index, room in enumerate(rooms, 1):
        if not isinstance(room, dict):
            raise ValueError(f"Układ sal: sala {index} — nieprawidłowy opis.")
        name = " ".join(str(room.get("nazwa") or "").replace(";", ",").split())[:150]
        if not name:
            raise ValueError(f"Układ sal: sala {index} bez nazwy.")
        if name.lower() in names:
            raise ValueError(f"Układ sal: nazwa sali „{name}” powtarza się.")
        names.add(name.lower())
        raw = room.get("obrys")
        if not isinstance(raw, list) or not 3 <= len(raw) <= MAX_OUTLINE_POINTS:
            raise ValueError(f"{name}: obrys musi mieć od 3 do {MAX_OUTLINE_POINTS} punktów.")
        ring = [_point(p, f"obrys sali {name}") for p in raw]
        if abs(_ring_area(ring)) < 0.25:
            raise ValueError(f"{name}: obrys ma mniej niż 0,25 m².")
        height = room.get("wysokosc_m")
        height = None if height is None else _number(height, f"wysokość sali {name}")
        if height is not None and not 0.5 <= height <= 100:
            raise ValueError(f"{name}: wysokość od 0,5 do 100 m.")
        out_rooms.append({"nazwa": name, "obrys": ring, "wysokosc_m": height, "sciany": room.get("sciany") is True})
    out_sliding = []
    for index, wall in enumerate(sliding, 1):
        between = wall.get("miedzy") if isinstance(wall, dict) else None
        seg = wall.get("odcinek") if isinstance(wall, dict) else None
        if not isinstance(between, list) or len(between) != 2 or not isinstance(seg, list) or len(seg) != 4:
            raise ValueError(f"Układ sal: ściana przesuwna {index} — podaj dwie sale i odcinek.")
        x1, y1, x2, y2 = (_number(v, f"ściana przesuwna {index}") for v in seg)
        if math.hypot(x2 - x1, y2 - y1) < 0.1:
            raise ValueError(f"Układ sal: ściana przesuwna {index} krótsza niż 10 cm.")
        band = min(BAND_MAX_M, max(BAND_MIN_M, _number(wall.get("pas_m", 0.3), f"pas ściany przesuwnej {index}")))
        out_sliding.append({"miedzy": [str(between[0]), str(between[1])], "odcinek": (x1, y1, x2, y2), "pas_m": band})
    return {"nazwa": str(spec.get("nazwa") or "Układ sal")[:200], "rzuty": out_plans, "sale": out_rooms,
            "sciany_przesuwne": out_sliding}


def place(points: np.ndarray, rotation_deg: float, centre: tuple[float, float], offset: tuple[float, float]) -> np.ndarray:
    """Punkty rysunku (…, 2) na wspólny rzut: obrót wokół ``centre`` i przesunięcie (jak w CRM i na Macu)."""
    theta = math.radians(rotation_deg)
    c, s = math.cos(theta), math.sin(theta)
    pts = np.asarray(points, dtype=float)
    dx, dy = pts[..., 0] - centre[0], pts[..., 1] - centre[1]
    out = np.empty_like(pts)
    out[..., 0] = c * dx - s * dy + offset[0]
    out[..., 1] = s * dx + c * dy + offset[1]
    return out


def cut_band(segs: np.ndarray, line: tuple[float, float, float, float], band: float) -> np.ndarray:
    """Odcinki (N, 2, 2) bez części leżących wzdłuż ``line`` (do 5° od jej kierunku) w pasie ``band`` od niej i w jej zasięgu."""
    if not len(segs):
        return segs
    p = np.array(line[:2], dtype=float)
    d = np.array(line[2:], dtype=float) - p
    length = float(np.hypot(*d))
    u = d / length
    n = np.array([-u[1], u[0]])
    a, b = segs[:, 0, :], segs[:, 1, :]
    v = b - a
    vl = np.hypot(v[:, 0], v[:, 1])
    cross = np.abs(v[:, 0] * u[1] - v[:, 1] * u[0])
    near = ((np.abs((a - p) @ n) <= band) & (np.abs((b - p) @ n) <= band) & (vl > 1e-9)
            & (cross <= PARALLEL_SIN * np.maximum(vl, 1e-12)))
    ta, tb = (a - p) @ u, (b - p) @ u
    near &= (np.maximum(ta, tb) > 1e-6) & (np.minimum(ta, tb) < length - 1e-6)
    if not near.any():
        return segs
    keep = [segs[~near]]
    pieces = []
    for seg, t0, t1 in zip(segs[near], ta[near], tb[near]):
        # Część odcinka przed i za zasięgiem ściany przesuwnej (wzdłuż jej kierunku) zostaje.
        for lo, hi in ((min(t0, t1), min(max(t0, t1), 0.0)), (max(min(t0, t1), length), max(t0, t1))):
            if hi - lo > 1e-6:
                f0, f1 = ((lo - t0) / (t1 - t0), (hi - t0) / (t1 - t0))
                pieces.append([seg[0] + (seg[1] - seg[0]) * f0, seg[0] + (seg[1] - seg[0]) * f1])
    if pieces:
        keep.append(np.asarray(pieces, dtype=float).reshape(-1, 2, 2))
    return np.concatenate(keep)


def label_point(ring: list[tuple[float, float]]) -> tuple[float, float]:
    """Punkt w środku obrysu na opis części: środek ciężkości, a gdy wypada poza obrysem — środek najszerszego odcinka
    poziomej linii przez środek ciężkości wewnątrz obrysu."""
    area = _ring_area(ring)
    if abs(area) > 1e-12:
        cx = sum((a[0] + b[0]) * (a[0] * b[1] - b[0] * a[1]) for a, b in zip(ring, ring[1:] + ring[:1])) / (6 * area)
        cy = sum((a[1] + b[1]) * (a[0] * b[1] - b[0] * a[1]) for a, b in zip(ring, ring[1:] + ring[:1])) / (6 * area)
    else:
        cx, cy = (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    if _inside((cx, cy), ring):
        return cx, cy
    ys = sorted({p[1] for p in ring})
    best, best_width = None, -1.0
    for y in [cy] + [(y0 + y1) / 2 for y0, y1 in zip(ys, ys[1:])]:
        xs = sorted(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
                    for a, b in zip(ring, ring[1:] + ring[:1]) if (a[1] > y) != (b[1] > y))
        for x0, x1 in zip(xs[0::2], xs[1::2]):
            if x1 - x0 > best_width:
                best, best_width = ((x0 + x1) / 2, y), x1 - x0
    return best if best is not None else (cx, cy)


def _inside(point, ring) -> bool:
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def compose_dxf(spec: dict, work: Path, target: Path) -> list[str]:
    """Wspólny rzut DXF z ``spec`` (po ``check_layout``); ścieżki rzutów względem ``work``. Zwraca uwagi z odczytu rzutów."""
    root = work.resolve()
    layers: dict[str, list[np.ndarray]] = {}
    notes: list[str] = []
    for index, plan in enumerate(spec["rzuty"], 1):
        path = (work / plan["plik"]).resolve()
        if root not in path.parents or path.suffix.lower() != ".dxf" or not path.is_file():
            raise ValueError(f"Układ sal: brak rzutu {plan['plik']} w paczce.")
        venue = read_venue(path)
        notes += [f"Rzut {index}: {w}" for w in venue.warnings]
        for layer, segs in venue.segments.items():
            upper = layer.upper()
            if upper == PARTS_LAYER:
                continue
            target_layer = FILE_PARTITIONS_LAYER if upper.startswith(PARTITION_PREFIX) else layer
            flat = place(np.asarray(segs, dtype=float)[:, :, :2], plan["obrot"], plan["srodek"], plan["przesuniecie"])
            layers.setdefault(target_layer, []).append(flat)
    for room in spec["sale"]:
        if room["sciany"]:
            ring = room["obrys"]
            edges = np.array([[a, b] for a, b in zip(ring, ring[1:] + ring[:1])], dtype=float)
            layers.setdefault(WALL_LAYER, []).append(edges)
    merged = {name: np.concatenate(parts) for name, parts in layers.items() if parts}
    for index, wall in enumerate(spec["sciany_przesuwne"], 1):
        for name in [n for n in merged if WALL_PATTERN.search(n)]:
            merged[name] = cut_band(merged[name], wall["odcinek"], wall["pas_m"])
        x1, y1, x2, y2 = wall["odcinek"]
        merged[f"{PARTITION_PREFIX}_{index}"] = np.array([[[x1, y1], [x2, y2]]], dtype=float)
    doc = ezdxf.new("R2013", setup=False, units=6)
    msp = doc.modelspace()
    for name, segs in merged.items():
        if not len(segs):
            continue
        if name not in doc.layers:
            doc.layers.add(name)
        for (ax, ay), (bx, by) in segs.tolist():
            msp.add_line((ax, ay), (bx, by), dxfattribs={"layer": name})
    if spec["sale"]:
        doc.layers.add(PARTS_LAYER).off()  # części czyta ``object_from_dxf``; w liniach rzutu ich nie rysujemy
    for room in spec["sale"]:
        msp.add_lwpolyline(room["obrys"], close=True, dxfattribs={"layer": PARTS_LAYER})
        label = room["nazwa"] + (f"; {room['wysokosc_m']:g} m" if room["wysokosc_m"] else "")
        x, y = label_point(room["obrys"])
        msp.add_text(label, height=0.3, dxfattribs={"layer": PARTS_LAYER, "insert": (x, y)})
    doc.saveas(target)
    return notes


def compose_layout(src: str | Path, out_dir: str | Path, name: str) -> dict:
    """Paczka ZIP układu sal → rzut obiektu (DXF, podgląd, linie, raport jak ``process_plan``)."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mavinci-layout-") as tmp:
        work = Path(tmp) / "paczka"
        work.mkdir()
        _extract(Path(src), work)
        spec_file = work / "uklad.json"
        if not spec_file.is_file():
            raise ValueError("W paczce nie ma pliku uklad.json.")
        spec = check_layout(json.loads(spec_file.read_text(encoding="utf-8")))
        if not spec["rzuty"] and not spec["sale"]:
            raise ValueError("Układ sal jest pusty — dodaj sale albo rzut.")
        # Nazwa pliku = nazwa układu (tytuł podglądu rzutu).
        title = re.sub(r"[^\w\- ]+", " ", spec["nazwa"]).strip()[:80] or "Układ sal"
        composed = Path(tmp) / f"{title}.dxf"
        notes = compose_dxf(spec, work, composed)
        if spec["sale"]:
            load_object(composed)  # części i ściany przesuwne jak w rzucie od architekta — błąd wraca do CRM
        report = process_plan(composed, out, name)
        shutil.copyfile(composed, out / f"{name}.dxf")
    report["pliki"]["dxf"] = f"{name}.dxf"
    report["zrodlo"] = spec["nazwa"]
    report["ostrzezenia"] = notes + [w for w in report["ostrzezenia"] if w not in notes]
    report["uklad"] = {"rzuty": len(spec["rzuty"]), "sale": len(spec["sale"]), "sciany_przesuwne": len(spec["sciany_przesuwne"])}
    (out / f"{name}_raport.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report
