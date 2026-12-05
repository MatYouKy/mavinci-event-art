"""Odczyt planu sali z DXF (ezdxf) i sprowadzenie go do układu sceny.

Plan jest zamieniany na odcinki 3D w metrach, pogrupowane po warstwach.
Łuki, okręgi, polilinie, splajny i elipsy są przybliżane odcinkami
(ezdxf.path, cięciwa domyślnie 1 cm). Bloki są rozbijane rekurencyjnie
(elementy z warstwy 0 dziedziczą warstwę wstawienia, jak w AutoCAD).
Opisy, wymiary, kreskowania, obrazy i bryły ACIS są pomijane i liczone
w ``Venue.skipped``.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from ezdxf import recover
from ezdxf import units as dxf_units
from ezdxf.path import make_path

# Elementy, które nie opisują geometrii sali.
SKIP_TYPES = {
    "TEXT", "MTEXT", "ATTDEF", "ATTRIB", "DIMENSION", "ARC_DIMENSION",
    "LARGE_RADIAL_DIMENSION", "LEADER", "MLEADER", "MULTILEADER", "TOLERANCE",
    "HATCH", "MPOLYGON", "WIPEOUT", "IMAGE", "PDFUNDERLAY", "DWFUNDERLAY",
    "DGNUNDERLAY", "UNDERLAY", "OLE2FRAME", "POINT", "VIEWPORT", "XLINE", "RAY",
    "SHAPE", "ACAD_TABLE", "LIGHT", "SUN", "REGION", "3DSOLID", "BODY", "SURFACE",
    "EXTRUDEDSURFACE", "LOFTEDSURFACE", "REVOLVEDSURFACE", "SWEPTSURFACE",
    "PLANESURFACE", "NURBSURFACE", "MESH", "ACAD_PROXY_ENTITY",
}
# Elementy zamieniane na odcinki.
PATH_TYPES = {
    "LINE", "LWPOLYLINE", "POLYLINE", "ARC", "CIRCLE", "ELLIPSE", "SPLINE",
    "HELIX", "SOLID", "TRACE", "3DFACE",
}

WALL_PATTERN = re.compile(r"mur|ścian|scian|ściana|sciana|wall|wand|mauer", re.IGNORECASE)
COLUMN_PATTERN = re.compile(r"słup|slup|column|kolumn|stütze|stutze|pillar", re.IGNORECASE)

UNIT_CODES = {"mm": 4, "cm": 5, "dm": 14, "m": 6, "in": 1, "ft": 2}
UNIT_NAMES = {4: "mm", 5: "cm", 14: "dm", 6: "m", 1: "cale", 2: "stopy", 7: "km"}
MAX_BLOCK_DEPTH = 16


@dataclass
class VenueTransform:
    """Przejście z układu rysunku (już w metrach) do układu sceny.

    origin       – punkt rysunku [m], który ma być 0,0 sceny
                   (środek przedniej krawędzi sceny),
    audience_deg – kierunek od sceny w stronę widowni na rysunku,
                   w stopniach przeciwnie do ruchu wskazówek zegara od osi +x rysunku,
    floor_z      – poziom podłogi sali na rysunku [m].
    """

    origin: tuple[float, float] = (0.0, 0.0)
    audience_deg: float = 0.0
    floor_z: float = 0.0

    def apply(self, pts: np.ndarray) -> np.ndarray:
        pts = np.asarray(pts, dtype=float)
        flat = pts.reshape(-1, 3)
        theta = -math.radians(self.audience_deg)
        c, s = math.cos(theta), math.sin(theta)
        dx = flat[:, 0] - self.origin[0]
        dy = flat[:, 1] - self.origin[1]
        out = np.empty_like(flat)
        out[:, 0] = c * dx - s * dy
        out[:, 1] = s * dx + c * dy
        out[:, 2] = flat[:, 2] - self.floor_z
        return out.reshape(pts.shape)

    def to_json(self) -> dict:
        return {
            "origin": [round(self.origin[0], 6), round(self.origin[1], 6)],
            "audience_deg": self.audience_deg,
            "floor_z": self.floor_z,
        }

    @classmethod
    def from_json(cls, data: dict | None) -> "VenueTransform":
        if not data:
            return cls()
        origin = data.get("origin") or [0.0, 0.0]
        return cls(
            origin=(float(origin[0]), float(origin[1])),
            audience_deg=float(data.get("audience_deg", 0.0)),
            floor_z=float(data.get("floor_z", 0.0)),
        )


@dataclass
class Venue:
    source: str
    dxf_version: str
    insunits: int
    unit_name: str
    unit_to_m: float
    segments: dict[str, np.ndarray]  # warstwa → (N, 2, 3), metry, układ rysunku
    skipped: Counter = field(default_factory=Counter)
    warnings: list[str] = field(default_factory=list)
    transform: VenueTransform = field(default_factory=VenueTransform)

    # --- warstwy -----------------------------------------------------------------
    def layers(self) -> list[str]:
        return sorted(self.segments)

    def wall_layers(self) -> list[str]:
        return [name for name in self.layers() if WALL_PATTERN.search(name)]

    def column_layers(self) -> list[str]:
        return [name for name in self.layers() if COLUMN_PATTERN.search(name)]

    def segment_count(self) -> int:
        return int(sum(len(s) for s in self.segments.values()))

    # --- geometria w układzie sceny ---------------------------------------------------
    def scene_segments(self, layers: list[str] | None = None) -> dict[str, np.ndarray]:
        names = self.layers() if layers is None else [n for n in layers if n in self.segments]
        return {name: self.transform.apply(self.segments[name]) for name in names}

    def bounds(self, *, scene: bool = True, robust: bool = True) -> tuple[np.ndarray, np.ndarray]:
        """Zakres XY [m]. ``robust`` odcina pojedyncze elementy daleko poza salą."""
        if not self.segments:
            return np.zeros(2), np.zeros(2)
        segs = self.scene_segments() if scene else self.segments
        pts = np.concatenate([s.reshape(-1, 3) for s in segs.values()])[:, :2]
        return _extent(pts, robust=robust)

    def summary(self) -> dict:
        lo, hi = self.bounds(scene=False)
        size = hi - lo
        return {
            "zrodlo": self.source,
            "wersja_dxf": self.dxf_version,
            "jednostki_rysunku": self.unit_name,
            "przelicznik_na_m": self.unit_to_m,
            "liczba_odcinkow": self.segment_count(),
            "warstwy": {name: int(len(seg)) for name, seg in sorted(self.segments.items())},
            "warstwy_scian": self.wall_layers(),
            "warstwy_slupow": self.column_layers(),
            "zakres_m": [round(float(size[0]), 3), round(float(size[1]), 3)],
            "pominiete": dict(self.skipped.most_common()),
            "ostrzezenia": list(self.warnings),
        }


def _extent(pts: np.ndarray, *, robust: bool) -> tuple[np.ndarray, np.ndarray]:
    if robust and len(pts) > 200:
        lo = np.quantile(pts, 0.002, axis=0)
        hi = np.quantile(pts, 0.998, axis=0)
    else:
        lo = pts.min(axis=0)
        hi = pts.max(axis=0)
    return lo, hi


def read_venue(
    path: str | Path,
    *,
    units: str | None = None,
    include_hidden_layers: bool = False,
    chord_m: float = 0.01,
    transform: VenueTransform | None = None,
) -> Venue:
    """Czyta plan sali z DXF. ``units`` wymusza jednostki rysunku (mm, cm, m, in, ft)."""
    path = Path(path)
    doc, auditor = recover.readfile(str(path))
    warnings: list[str] = []
    if auditor.has_errors:
        warnings.append(f"Plik DXF miał {len(auditor.errors)} błędów struktury — odczytano w trybie naprawy.")

    insunits = int(doc.header.get("$INSUNITS", 0) or 0)
    if units:
        key = units.strip().lower()
        if key not in UNIT_CODES:
            raise ValueError(f"Nieznane jednostki {units!r}. Dozwolone: {', '.join(UNIT_CODES)}.")
        insunits = UNIT_CODES[key]

    hidden: set[str] = set()
    if not include_hidden_layers:
        for layer in doc.layers:
            try:
                if layer.is_off() or layer.is_frozen():
                    hidden.add(layer.dxf.name)
            except AttributeError:
                continue

    skipped: Counter = Counter()
    raw: dict[str, list[np.ndarray]] = {}
    # Cięciwa w jednostkach rysunku; dla rysunku bez jednostek przyjmujemy mm do czasu oceny.
    provisional = dxf_units.conversion_factor(insunits, 6) if insunits else 0.001
    tolerance = max(chord_m / provisional, 1e-9)

    def add_path(p, layer: str) -> None:
        for sub in p.sub_paths():
            pts = np.array([tuple(v) for v in sub.flattening(distance=tolerance)], dtype=float)
            if len(pts) < 2:
                continue
            seg = np.stack([pts[:-1], pts[1:]], axis=1)
            keep = np.linalg.norm(seg[:, 1] - seg[:, 0], axis=1) > 1e-9
            if keep.any():
                raw.setdefault(layer, []).append(seg[keep])

    def walk(entities, inherited: str | None, depth: int) -> None:
        for entity in entities:
            kind = entity.dxftype()
            layer = entity.dxf.get("layer", "0") or "0"
            if layer == "0" and inherited:
                layer = inherited
            if layer in hidden:
                skipped["ukryta warstwa"] += 1
                continue
            if kind == "INSERT":
                if depth >= MAX_BLOCK_DEPTH:
                    skipped["zbyt głęboko zagnieżdżony blok"] += 1
                    continue
                try:
                    inserts = list(entity.multi_insert()) if entity.mcount > 1 else [entity]
                    for insert in inserts:
                        walk(list(insert.virtual_entities()), layer, depth + 1)
                except Exception:  # noqa: BLE001 - uszkodzony blok nie zatrzymuje odczytu
                    skipped["INSERT (nie do rozbicia)"] += 1
                continue
            if kind in PATH_TYPES:
                try:
                    add_path(make_path(entity), layer)
                except (TypeError, ValueError, ZeroDivisionError):
                    skipped[kind] += 1
                continue
            skipped[kind] += 1

    walk(doc.modelspace(), None, 0)

    merged = {name: np.concatenate(parts) for name, parts in raw.items() if parts}
    if insunits == 0:
        insunits = _guess_units(merged)
        warnings.append(
            "Rysunek nie ma zapisanych jednostek — przyjęto "
            f"{UNIT_NAMES.get(insunits, insunits)} na podstawie wymiarów. "
            "Jeśli skala się nie zgadza, wskaż jednostki ręcznie."
        )
    factor = dxf_units.conversion_factor(insunits, 6)
    segments = {name: seg * factor for name, seg in merged.items()}
    if not segments:
        warnings.append("W rzucie nie znaleziono linii — sprawdź, czy rysunek jest w obszarze modelu.")

    return Venue(
        source=path.name,
        dxf_version=doc.dxfversion,
        insunits=insunits,
        unit_name=UNIT_NAMES.get(insunits, f"kod {insunits}"),
        unit_to_m=factor,
        segments=segments,
        skipped=skipped,
        warnings=warnings,
        transform=transform or VenueTransform(),
    )


def _guess_units(segments: dict[str, np.ndarray]) -> int:
    if not segments:
        return UNIT_CODES["m"]
    pts = np.concatenate([s.reshape(-1, 3) for s in segments.values()])[:, :2]
    lo, hi = _extent(pts, robust=True)
    span = float(np.max(hi - lo))
    if span <= 300:
        return UNIT_CODES["m"]
    if span <= 5000:
        return UNIT_CODES["cm"]
    return UNIT_CODES["mm"]
