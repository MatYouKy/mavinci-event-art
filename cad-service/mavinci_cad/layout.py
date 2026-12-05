"""Automatyczne rozstawienie stołów i krzeseł w rzucie z góry.

Odstępy są parametrami, nie normą: domyślne wartości to punkt wyjścia
do ustawienia w aplikacji (obiekty mają własne wymagania co do przejść
i dróg ewakuacyjnych).

Oznaczenia:
    chair_zone – od krawędzi stołu do tyłu odsuniętego krzesła [m],
    aisle      – wolne przejście między strefami krzeseł sąsiednich stołów [m],
    clearance  – minimalny odstęp strefy krzeseł od przeszkody (słup, bar) [m].
"""

from __future__ import annotations

import math
from dataclasses import dataclass

Rect = tuple[float, float, float, float]  # xmin, ymin, xmax, ymax


@dataclass(frozen=True)
class RoundTable:
    diameter: float = 1.8
    seats: int = 10
    height: float = 0.76
    chair_zone: float = 0.55
    chair_offset: float = 0.3  # od krawędzi stołu do środka siedziska
    chair_size: float = 0.45

    @property
    def footprint_radius(self) -> float:
        return self.diameter / 2 + self.chair_zone


@dataclass(frozen=True)
class RectTable:
    length: float = 1.8
    width: float = 0.8
    height: float = 0.76
    seats_per_side: int = 3
    sides: int = 2           # 1 – krzesła tylko z jednej strony (+X lokalnie), 2 – z obu
    seats_on_ends: int = 0   # krzesła na krótszych bokach (łącznie)
    chair_offset: float = 0.3
    chair_size: float = 0.45


@dataclass(frozen=True)
class Placement:
    x: float
    y: float
    rz: float = 0.0
    number: int = 0


def round_table_chairs(table: RoundTable) -> list[Placement]:
    """Krzesła wokół stołu, w układzie stołu. rz kieruje przód krzesła do środka stołu."""
    r = table.diameter / 2 + table.chair_offset
    out = []
    for k in range(table.seats):
        a = 2 * math.pi * k / table.seats
        out.append(Placement(r * math.cos(a), r * math.sin(a), math.degrees(a) + 180.0, k + 1))
    return out


def rect_table_chairs(table: RectTable) -> list[Placement]:
    """Krzesła przy stole prostokątnym; długość stołu wzdłuż lokalnego Y."""
    out: list[Placement] = []
    pitch = table.length / max(table.seats_per_side, 1)
    off = table.width / 2 + table.chair_offset
    sides = [1.0, -1.0] if table.sides == 2 else [1.0]
    n = 0
    for side in sides:
        for k in range(table.seats_per_side):
            y = -table.length / 2 + pitch * (k + 0.5)
            n += 1
            out.append(Placement(side * off, y, 180.0 if side > 0 else 0.0, n))
    ends = table.seats_on_ends
    for k in range(ends):
        side = 1.0 if k % 2 == 0 else -1.0
        n += 1
        out.append(Placement(0.0, side * (table.length / 2 + table.chair_offset), -90.0 * side, n))
    return out


def _distance_to_rect(x: float, y: float, rect: Rect) -> float:
    xmin, ymin, xmax, ymax = rect
    dx = max(xmin - x, 0.0, x - xmax)
    dy = max(ymin - y, 0.0, y - ymax)
    return math.hypot(dx, dy)


def layout_round_tables(
    zone: Rect,
    table: RoundTable,
    *,
    aisle: float = 0.6,
    obstacles: list[Rect] | None = None,
    clearance: float = 0.3,
    pattern: str = "grid",
    max_tables: int | None = None,
) -> list[Placement]:
    """Rozstawia stoły okrągłe w prostokątnej strefie, omijając przeszkody.

    pattern: "grid" – rzędy i kolumny, "hex" – co drugi rząd przesunięty (gęściej).
    Zwraca stoły ponumerowane od sceny w głąb sali (rosnące X), w rzędzie rosnąco po Y.
    """
    obstacles = obstacles or []
    r = table.footprint_radius
    pitch = 2 * r + aisle
    xmin, ymin, xmax, ymax = zone
    span_x = xmax - xmin - 2 * r
    span_y = ymax - ymin - 2 * r
    if span_x < 0 or span_y < 0:
        return []
    if pattern not in ("grid", "hex"):
        raise ValueError("pattern musi być 'grid' albo 'hex'.")
    row_step = pitch * (math.sqrt(3) / 2 if pattern == "hex" else 1.0)
    rows = int(math.floor(span_x / row_step + 1e-9)) + 1
    x0 = xmin + r + (span_x - (rows - 1) * row_step) / 2
    even_cols = int(math.floor(span_y / pitch + 1e-9)) + 1
    even_y0 = ymin + r + (span_y - (even_cols - 1) * pitch) / 2
    candidates: list[tuple[float, float]] = []
    for row in range(rows):
        if pattern == "hex" and row % 2 == 1:
            # Rząd przesunięty o pół rozstawu względem rzędów parzystych.
            y0 = even_y0 + pitch / 2
            room = ymax - r - y0
            cols = int(math.floor(room / pitch + 1e-9)) + 1 if room >= -1e-9 else 0
        else:
            y0, cols = even_y0, even_cols
        for col in range(cols):
            candidates.append((x0 + row * row_step, y0 + col * pitch))
    placed: list[Placement] = []
    for x, y in candidates:
        if any(_distance_to_rect(x, y, ob) < r + clearance for ob in obstacles):
            continue
        placed.append(Placement(x, y))
        if max_tables and len(placed) >= max_tables:
            break
    placed.sort(key=lambda p: (round(p.x, 3), p.y))
    return [Placement(p.x, p.y, p.rz, i + 1) for i, p in enumerate(placed)]


def min_center_distance(placements: list[Placement]) -> float:
    best = math.inf
    for i in range(len(placements)):
        for j in range(i + 1, len(placements)):
            d = math.hypot(placements[i].x - placements[j].x, placements[i].y - placements[j].y)
            best = min(best, d)
    return best
