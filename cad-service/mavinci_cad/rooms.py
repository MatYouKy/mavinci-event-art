"""Sale łączone: obiekt z kilkoma częściami sal i ścianami przesuwnymi między nimi.

Przykład: Hotel Omega — od lewej Nautica I, II, III i Concordia; ściany przesuwne między nimi
można otworzyć i zrobić jedną salę.

Opis obiektu siedzi w samym rzucie DXF (jeden plik, ten sam, który trafia do sali w CRM):

* ściany stałe — warstwy ścian rozpoznawane jak zwykle (``SCIANY``, ``MURY`` …);
* każda ściana przesuwna — **osobna warstwa** z nazwą zaczynającą się od ``PODZIAL``
  (np. ``PODZIAL_NAUTICA_1_2``); które części rozdziela, wynika z rysunku;
* każda część sali — zamknięta polilinia na warstwie ``CZESCI_SAL`` (wypukły obrys — strefa widowni
  do predykcji) i tekst w jej środku na tej samej warstwie: nazwa, po średniku wysokość
  („Concordia; 4 m”). Warstwę można wyłączyć — wizualizator i tak ją przeczyta, a nie rysuje jej.

To samo można podać jako JSON (format ``mavinci-obiekt``), gdy rzutu nie da się poprawić:

    {
      "format": "mavinci-obiekt", "version": 1,
      "name": "Hotel Omega — Nautica I–III i Concordia",
      "plan": "hotel_omega_nautica_concordia.dxf",
      "walls": ["SCIANY"],
      "parts": {
        "Nautica 3": {"area": [[17.3, 0], [25.6, 0], [25.6, 13.2], [17.3, 13.2]], "height_m": null},
        "Concordia": {"area": [[25.75, -4.65], [50.9, -4.65], [50.9, 8.3], [25.75, 8.3]], "height_m": 4.0}
      },
      "partitions": {"PODZIAL_NAUTICA_CONCORDIA": ["Nautica 3", "Concordia"]}
    }

``venue_for`` składa z tego ``scene.venue`` dla wybranych części: ściany stałe i zamknięte ściany
przesuwne na granicy wyboru (``wall_layers``), otwarte ściany między wybranymi częściami zostają
tylko liniami na podłodze, a strefy widowni (``audience_areas``) to obrysy wybranych części
w układzie sceny (``audience_names`` — nazwy części, z nich nazwy powierzchni predykcji). Ten sam wybór
służy wizualizacji (ściany w 3D, Capture) i predykcji w MAPP 3D (powierzchnie tylko w wybranych częściach).
"""

from __future__ import annotations

import json
import math
import re
from collections import deque
from pathlib import Path

import numpy as np
from ezdxf import recover

from .venue import VenueTransform, read_venue

FORMAT = "mavinci-obiekt"
FORMAT_VERSION = 1
DEFAULT_HEIGHT_M = 4.0
PARTS_LAYER = "CZESCI_SAL"
PARTITION_PREFIX = "PODZIAL"
MATCH_TOLERANCE_M = 0.3  # ściana przesuwna leży na granicy części (z grubością ściany)


def load_object(path: str | Path, *, units: str | None = None) -> dict:
    """Opis obiektu z rzutu DXF (warstwy ``CZESCI_SAL`` i ``PODZIAL*``) albo z pliku JSON."""
    path = Path(path)
    if path.suffix.lower() == ".dxf":
        return object_from_dxf(path, units=units)
    data = json.loads(path.read_text(encoding="utf-8"))
    check_object(data)
    return data


def _label(text: str) -> tuple[str, float | None]:
    name, _, rest = text.partition(";")
    found = re.search(r"(\d+(?:[.,]\d+)?)\s*m\b", rest)
    return name.strip(), (float(found.group(1).replace(",", ".")) if found else None)


def _inside(point, poly) -> bool:
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def _boundary_distance(point, poly) -> float:
    px, py = point
    best = math.inf
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        dx, dy = x2 - x1, y2 - y1
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)))
    return best


def object_from_dxf(path: str | Path, *, units: str | None = None) -> dict:
    """Czyta części sal i ściany przesuwne z rzutu (opis w docstringu modułu)."""
    path = Path(path)
    venue = read_venue(path, units=units)
    k = venue.unit_to_m
    doc, _ = recover.readfile(str(path))
    polys, labels = [], []
    for entity in doc.modelspace():
        if (entity.dxf.get("layer", "") or "").upper() != PARTS_LAYER:
            continue
        kind = entity.dxftype()
        if kind == "LWPOLYLINE":
            pts = [(float(x) * k, float(y) * k) for x, y in entity.get_points("xy")]
            closed = entity.closed or (len(pts) > 2 and math.dist(pts[0], pts[-1]) < 1e-6)
            if math.dist(pts[0], pts[-1]) < 1e-6:
                pts = pts[:-1]
            if not closed or len(pts) < 3:
                raise ValueError(f"{PARTS_LAYER}: obrys części musi być zamkniętą polilinią (co najmniej 3 punkty).")
            polys.append(pts)
        elif kind == "TEXT":
            p = entity.get_placement()[1]
            labels.append((entity.dxf.text, (float(p.x) * k, float(p.y) * k)))
        elif kind == "MTEXT":
            p = entity.dxf.insert
            labels.append((entity.plain_text(), (float(p.x) * k, float(p.y) * k)))
    if not polys:
        raise ValueError(f"Rzut nie ma części sal — obrysy rysuje się na warstwie {PARTS_LAYER}.")
    parts: dict = {}
    for poly in polys:
        inside = [text for text, at in labels if _inside(at, poly)]
        if len(inside) != 1:
            raise ValueError(f"{PARTS_LAYER}: w każdym obrysie ma być dokładnie jeden opis z nazwą części "
                             f"(jest {len(inside)}).")
        name, height = _label(inside[0])
        if not name or name in parts:
            raise ValueError(f"{PARTS_LAYER}: nazwa części pusta albo powtórzona ({name!r}).")
        parts[name] = {"area": [[round(x, 4), round(y, 4)] for x, y in poly], "height_m": height}
    stray = [text for text, at in labels if not any(_inside(at, poly) for poly in polys)]
    if stray:
        raise ValueError(f"{PARTS_LAYER}: opis poza obrysami części: {', '.join(stray)}.")
    partitions: dict = {}
    for layer, segs in sorted(venue.segments.items()):
        if not layer.upper().startswith(PARTITION_PREFIX):
            continue
        samples = [tuple(seg[0, :2] + (seg[1, :2] - seg[0, :2]) * t) for seg in segs for t in (0.25, 0.5, 0.75)]
        near = [name for name, part in parts.items()
                if all(_boundary_distance(p, [tuple(v) for v in part["area"]]) <= MATCH_TOLERANCE_M for p in samples)]
        if len(near) != 2:
            raise ValueError(f"Ściana przesuwna {layer} przylega do {len(near)} części"
                             f"{' (' + ', '.join(near) + ')' if near else ''} — powinna rozdzielać dwie.")
        partitions[layer] = near
    data = {"format": FORMAT, "version": FORMAT_VERSION, "name": path.stem, "plan": path.name,
            "walls": venue.wall_layers() + venue.column_layers(), "parts": parts, "partitions": partitions}
    check_object(data)
    return data


def check_object(data: dict) -> None:
    if data.get("format") != FORMAT:
        raise ValueError("To nie jest opis obiektu z salami (mavinci-obiekt).")
    if int(data.get("version", 0)) > FORMAT_VERSION:
        raise ValueError("Opis obiektu pochodzi z nowszej wersji wizualizatora.")
    parts = data.get("parts") or {}
    if not parts:
        raise ValueError("Opis obiektu nie ma części sal.")
    for name, part in parts.items():
        area = part.get("area") or []
        if len(area) < 3:
            raise ValueError(f"{name}: obrys musi mieć co najmniej 3 punkty.")
    for layer, between in (data.get("partitions") or {}).items():
        if len(between) != 2 or any(p not in parts for p in between) or between[0] == between[1]:
            raise ValueError(f"Ściana przesuwna {layer}: podaj dwie różne części z listy części.")


def _connected(data: dict, chosen: list[str]) -> bool:
    links = {name: set() for name in chosen}
    for a, b in (data.get("partitions") or {}).values():
        if a in links and b in links:
            links[a].add(b)
            links[b].add(a)
    seen, queue = {chosen[0]}, deque([chosen[0]])
    while queue:
        for nxt in links[queue.popleft()] - seen:
            seen.add(nxt)
            queue.append(nxt)
    return len(seen) == len(chosen)


def venue_for(data: dict, parts: list[str] | None, transform: VenueTransform, *, plan_file: str | None = None) -> dict:
    """``scene.venue`` dla wybranych części (``None`` — wszystkie, czyli sale połączone w całość).

    Zwraca też ``closed`` (zamknięte ściany przesuwne), ``open`` (otwarte) i ``uwagi``
    (np. brak wysokości części — wtedy ściany mają wysokość znaną z innych części albo 4 m).
    """
    check_object(data)
    all_parts = list(data["parts"])
    chosen = list(dict.fromkeys(parts or all_parts))
    unknown = [p for p in chosen if p not in data["parts"]]
    if unknown:
        raise ValueError(f"Nieznane części sal: {', '.join(unknown)}. Są: {', '.join(all_parts)}.")
    if not _connected(data, chosen):
        raise ValueError(f"Części {', '.join(chosen)} nie łączą się ścianami przesuwnymi — to nie jest jedna sala.")
    closed, opened = [], []
    for layer, (a, b) in (data.get("partitions") or {}).items():
        inside = (a in chosen) + (b in chosen)
        if inside == 2:
            opened.append(layer)
        elif inside == 1:
            closed.append(layer)
    notes = []
    heights = [data["parts"][p].get("height_m") for p in chosen]
    known = [float(h) for h in heights if h]
    missing = [p for p, h in zip(chosen, heights) if not h]
    if missing:
        notes.append(f"Brak wysokości: {', '.join(missing)} — przyjęto "
                     f"{(max(known) if known else DEFAULT_HEIGHT_M):g} m.")
    areas = []
    for p in chosen:
        pts = np.array([[float(x), float(y), 0.0] for x, y in data["parts"][p]["area"]])
        areas.append([[round(float(x), 4), round(float(y), 4)] for x, y, _ in transform.apply(pts)])
    return {
        "file": plan_file or data.get("plan"),
        "transform": transform.to_json(),
        "height": max(known) if known else DEFAULT_HEIGHT_M,
        "wall_layers": list(data.get("walls") or []) + closed,
        "audience_areas": areas,
        "audience_names": chosen,
        "floor_areas": [list(map(list, a)) for a in areas],  # podłoga w 3D: obrysy części, nie prostokąt
        "parts": chosen,
        "closed": closed,
        "open": opened,
        "uwagi": notes,
    }
