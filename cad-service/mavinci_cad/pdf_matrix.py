"""Matryca sali z PDF — rysunek sali od hotelu (zwykle z Worda, Excela albo PowerPointa) → DXF w metrach (u420).

Matryca to nie rysunek CAD: ściany są szarymi pasami (wypełnione prostokąty i wielokąty), drzwi i ściany przesuwne — białymi
prostokątami z obrysem na pasie ściany z podpisem obok („Drzwi Foyer”, „Ściana przesuwna Concordia”), podział sali na części —
cienkimi jaśniejszymi pasami, a wymiary — strzałkami z opisem „570cm”. Proporcje rysunku są przybliżone (rysowane myszką), prawdą
są opisane wymiary, więc:

* **wnętrze sali** — obszar zamknięty ścianami, drzwiami i ścianami przesuwnymi (raster, kontur, uproszczenie); z podziałami —
  części sali. Legenda (stoły, krzesła), tytuł i wymiary leżą poza ścianami — nie trafiają do rzutu;
* **wymiary** — strzałki z opisem; kolejne wymiary na jednej linii to łańcuch: punkty o znanym położeniu w cm wzdłuż osi.
  Łańcuchy z różnych stron sali łączy wspólna krawędź ściany albo podziału (np. ściana dolna łączy wymiar lewej i prawej ściany);
* **położenie** — każdy narożnik wnętrza, koniec drzwi, ściany przesuwnej i podziału trafia w punkt łańcucha (do 4 pt na
  rysunku; z łańcucha najbliżej), a bez niego — w skalę ze wszystkich wymiarów. Opisy, które nie zgadzają się z resztą
  (np. ukośna ściana), idą do uwag razem z różnicą.

Wynik (``matrix_to_dxf``): DXF w metrach z warstwami ``SCIANY`` (lica wewnętrzne ścian bez otworów drzwi), ``DRZWI``,
``PRZEJSCIA`` (ściana przesuwna do innej sali — w samej sali jest ścianą; tekst = nazwa tej sali), ``PODZIAL_<n>`` (podziały
między częściami), ``CZESCI_SAL`` (obrys i nazwa każdej części) i ``OPISY``; raport z wymiarami, rozbieżnościami
i przejściami. Matrycę rozpoznaje ``read_matrix`` — inne PDF (z CAD) idą dalej przez ``pdf_plan``.
"""

from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import ezdxf
import numpy as np

RASTER_PX_PER_PT = 5.0
MAX_RASTER_PX = 24_000_000
SNAP_PT = 4.0
DIM_LABEL = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*(cm|mm|m)\s*$", re.IGNORECASE)
TITLE = re.compile(r"^\s*(?:plan|rzut|matryca)\b[\s:–—-]*(.*)$", re.IGNORECASE)
UNIT_CM = {"cm": 1.0, "mm": 0.1, "m": 100.0}


class MatrixError(ValueError):
    pass


def _pl(value: float, digits: int = 2) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


# --- odczyt strony ------------------------------------------------------------------------------------------------------------

def _rgb(value) -> tuple[float, float, float] | None:
    if isinstance(value, (int, float)):
        return (float(value),) * 3
    if isinstance(value, (list, tuple)):
        vals = [float(v) for v in value if isinstance(v, (int, float))]
        if len(vals) == 1:
            return (vals[0],) * 3
        if len(vals) == 3:
            return (vals[0], vals[1], vals[2])
        if len(vals) == 4:  # CMYK
            c, m, y, k = vals
            return tuple(1 - min(1.0, v + k) for v in (c, m, y))  # type: ignore[return-value]
    return None


def _gray(rgb) -> float | None:
    if rgb is None or max(rgb) - min(rgb) > 0.04:
        return None
    return round(sum(rgb) / 3, 3)


def _lum(rgb) -> float:
    return 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]


@dataclass
class Shape:
    pts: np.ndarray  # (N, 2) pt, oś y w dół (jak strona PDF)
    fill: tuple | None
    stroke: tuple | None
    width: float
    rect: bool

    @property
    def box(self) -> tuple[float, float, float, float]:
        return (float(self.pts[:, 0].min()), float(self.pts[:, 1].min()), float(self.pts[:, 0].max()), float(self.pts[:, 1].max()))

    def extents(self) -> tuple[float, float, np.ndarray]:
        """Długość, grubość (w kierunkach głównych) i kierunek długiej osi."""
        if self.rect:
            x0, y0, x1, y1 = self.box
            w, h = x1 - x0, y1 - y0
            return (max(w, h), min(w, h), np.array([1.0, 0.0]) if w >= h else np.array([0.0, 1.0]))
        p = self.pts - self.pts.mean(0)
        _, _, vt = np.linalg.svd(p, full_matrices=False)
        a = p @ vt[0]
        b = p @ vt[1]
        return (float(np.ptp(a)), float(np.ptp(b)), vt[0])


@dataclass
class Text:
    text: str
    box: tuple[float, float, float, float]
    angle: float  # stopnie; 0 — poziomo, 90 — pionowo (od dołu do góry)

    @property
    def center(self) -> np.ndarray:
        x0, y0, x1, y1 = self.box
        return np.array([(x0 + x1) / 2, (y0 + y1) / 2])

    @property
    def height(self) -> float:
        x0, y0, x1, y1 = self.box
        return min(x1 - x0, y1 - y0)


@dataclass
class Page:
    width: float
    height: float
    shapes: list[Shape]
    texts: list[Text]


def _shape_points(obj: dict) -> np.ndarray | None:
    pts = obj.get("pts")
    if pts:
        arr = np.asarray([(float(a), float(b)) for a, b in pts], dtype=float)
    elif obj.get("object_type") == "rect":
        x0, x1, t, b = obj["x0"], obj["x1"], obj["top"], obj["bottom"]
        arr = np.asarray([(x0, t), (x1, t), (x1, b), (x0, b)], dtype=float)
    else:
        return None
    if len(arr) > 2 and np.allclose(arr[0], arr[-1]):
        arr = arr[:-1]
    return arr if len(arr) >= 2 else None


def _axis_quad(pts: np.ndarray) -> bool:
    """Ścieżka z 4 narożników prostokąta w osiach (PDF z innych programów rysuje prostokąty liniami, nie poleceniem ``re``)."""
    if len(pts) != 4:
        return False
    xs, ys = np.unique(np.round(pts[:, 0], 2)), np.unique(np.round(pts[:, 1], 2))
    return len(xs) == 2 and len(ys) == 2


def _texts(chars: list[dict]) -> list[Text]:
    """Napisy z kolejnych znaków strony (w kolejności z PDF) o tym samym kierunku, stykające się ramkami."""
    out: list[Text] = []
    cur: list[dict] = []
    cur_angle = 0.0

    def flush():
        if cur:
            text = "".join(c["text"] for c in cur).strip()
            if text:
                box = (min(c["x0"] for c in cur), min(c["top"] for c in cur), max(c["x1"] for c in cur), max(c["bottom"] for c in cur))
                out.append(Text(" ".join(text.split()), box, cur_angle))

    for ch in chars:
        m = ch.get("matrix") or (1, 0, 0, 1, 0, 0)
        angle = round(math.degrees(math.atan2(float(m[1]), float(m[0]))) / 5) * 5
        size = min(ch["x1"] - ch["x0"], ch["bottom"] - ch["top"]) if angle % 180 else ch["bottom"] - ch["top"]
        if cur:
            last = cur[-1]
            gap = max(ch["x0"] - last["x1"], last["x0"] - ch["x1"], ch["top"] - last["bottom"], last["top"] - ch["bottom"], 0.0)
            # odstęp między słowami (gdy PDF nie zapisuje spacji jako znaku) — do połowy wysokości litery
            limit = max(1.6, 0.5 * size)
            if angle % 180 == 0:
                near = gap <= limit and abs(ch["top"] - last["top"]) < 1.5
            elif angle % 90 == 0:
                near = gap <= limit and abs(ch["x0"] - last["x0"]) < 1.5
            else:  # ukośny napis (np. wymiar ukośnej ściany) — ramki znaków nachodzą na siebie
                near = gap <= 1.6
            if angle != cur_angle or not near:
                flush()
                cur = []
            elif gap > 0.15 * size and ch["text"] != " " and last["text"] != " ":
                cur.append({**ch, "text": " ", "x0": last["x1"], "x1": last["x1"], "top": last["top"], "bottom": last["top"]})
        if not cur:
            cur_angle = angle
        cur.append(ch)
    flush()
    return out


def read_page(path: str | Path, page: int = 1) -> Page:
    import pdfplumber  # noqa: PLC0415

    with pdfplumber.open(str(path)) as pdf:
        if not 1 <= page <= len(pdf.pages):
            raise MatrixError(f"PDF ma {len(pdf.pages)} stron(y) — nie ma strony {page}.")
        p = pdf.pages[page - 1]
        shapes: list[Shape] = []
        for kind in ("rect", "curve"):
            for obj in p.objects.get(kind, []):
                pts = _shape_points(obj)
                if pts is None:
                    continue
                fill = _rgb(obj.get("non_stroking_color")) if obj.get("fill") else None
                stroke = _rgb(obj.get("stroking_color")) if obj.get("stroke") else None
                shapes.append(Shape(pts, fill, stroke, float(obj.get("linewidth") or 0.0), kind == "rect" or _axis_quad(pts)))
        for obj in p.objects.get("line", []):
            pts = _shape_points(obj)
            if pts is not None:
                stroke = _rgb(obj.get("stroking_color")) if obj.get("stroke", True) else None
                shapes.append(Shape(pts[:2], None, stroke, float(obj.get("linewidth") or 0.0), False))
        return Page(float(p.width), float(p.height), shapes, _texts(list(p.chars)))


# --- elementy matrycy ---------------------------------------------------------------------------------------------------------

@dataclass
class Opening:
    shape: Shape
    label: str = ""
    kind: str = "drzwi"  # drzwi | przejscie
    partner: str = ""


@dataclass
class Dimension:
    a: np.ndarray  # punkt (pt) — grot strzałki
    b: np.ndarray
    value_cm: float
    text: Text

    @property
    def axis(self) -> str | None:
        d = self.b - self.a
        n = float(np.hypot(*d))
        if n < 1e-9:
            return None
        if abs(d[1]) / n < 0.02:
            return "x"
        if abs(d[0]) / n < 0.02:
            return "y"
        return None

    @property
    def span(self) -> float:
        return float(np.hypot(*(self.b - self.a)))


def _norm(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))


def _arrowheads(shapes: list[Shape]) -> list[tuple[np.ndarray, np.ndarray]]:
    """Grot strzałki: mały ciemny wypełniony trójkąt → (wierzchołek, kierunek)."""
    out = []
    for s in shapes:
        if s.fill is None or _lum(s.fill) > 0.35 or len(s.pts) != 3:
            continue
        x0, y0, x1, y1 = s.box
        if max(x1 - x0, y1 - y0) > 12 or max(x1 - x0, y1 - y0) < 1.5:
            continue
        p = s.pts
        edges = [np.hypot(*(p[(i + 1) % 3] - p[(i + 2) % 3])) for i in range(3)]  # krawędź naprzeciw wierzchołka i
        tip = int(np.argmin(edges))
        base = (p[(tip + 1) % 3] + p[(tip + 2) % 3]) / 2
        d = p[tip] - base
        n = float(np.hypot(*d))
        if n < 0.5:
            continue
        out.append((p[tip].copy(), d / n))
    return out


def _dimensions(shapes: list[Shape], texts: list[Text]) -> tuple[list[Dimension], list[Text]]:
    arrows = _arrowheads(shapes)
    segs: list[tuple[np.ndarray, np.ndarray]] = []
    used = set()
    for i, (ti, di) in enumerate(arrows):
        best = None
        for j, (tj, dj) in enumerate(arrows):
            if i == j or float(di @ dj) > -0.95:
                continue
            v = ti - tj
            dist = float(np.hypot(*v))
            if dist < 2:
                continue
            if abs(float(v[0] * di[1] - v[1] * di[0])) > 1.2 or float(v @ di) <= 0:
                continue  # nie na jednej linii albo strzałki nie od siebie
            if best is None or dist < best[0]:
                best = (dist, j)
        if best is not None:
            key = tuple(sorted((i, best[1])))
            if key not in used:
                used.add(key)
                segs.append((arrows[key[0]][0], arrows[key[1]][0]))
    labels = [t for t in texts if DIM_LABEL.match(t.text)]
    cands = []
    for si, (a, b) in enumerate(segs):
        d = b - a
        n = float(np.hypot(*d))
        u = d / n
        seg_angle = math.degrees(math.atan2(-u[1], u[0])) % 180  # oś y strony w dół
        for li, t in enumerate(labels):
            ang = t.angle % 180
            if min(abs(ang - seg_angle), 180 - abs(ang - seg_angle)) > 12:
                continue
            c = t.center - a
            along = float(c @ u) / n
            perp = abs(float(c[0] * u[1] - c[1] * u[0]))
            if -0.15 <= along <= 1.15 and perp <= 14:
                cands.append((perp + 3 * max(0.0, abs(along - 0.5) - 0.5) * n, si, li))
    dims: list[Dimension] = []
    seg_used, lab_used = set(), set()
    _dimensions.unlabeled = 0  # type: ignore[attr-defined]
    for _, si, li in sorted(cands):
        if si in seg_used or li in lab_used:
            continue
        seg_used.add(si)
        lab_used.add(li)
        m = DIM_LABEL.match(labels[li].text)
        value = float(m.group(1).replace(",", ".")) * UNIT_CM[m.group(2).lower()]
        a, b = segs[si]
        if a[0] + a[1] > b[0] + b[1]:
            a, b = b, a
        dims.append(Dimension(a, b, value, labels[li]))
    _dimensions.unlabeled = len(segs) - len(seg_used)  # type: ignore[attr-defined]
    return dims, [labels[i] for i in range(len(labels)) if i not in lab_used]


# --- łańcuchy wymiarów --------------------------------------------------------------------------------------------------------

@dataclass
class Chain:
    axis: str
    perp: float  # położenie linii wymiarowej (pt) w drugiej osi
    knots: list[tuple[float, float]] = field(default_factory=list)  # (pt wzdłuż osi, cm)
    offset: float = 0.0  # cm dodawane do knots (wspólny układ osi)
    exact: bool = True  # połączony z głównym łańcuchem krawędzią — położenie dokładne


def _chains(dims: list[Dimension], notes: list[str]) -> dict[str, list[Chain]]:
    out: dict[str, list[Chain]] = {"x": [], "y": []}
    for axis in ("x", "y"):
        k = 0 if axis == "x" else 1
        ds = [d for d in dims if d.axis == axis]
        lines: list[list[Dimension]] = []
        for d in sorted(ds, key=lambda d: d.a[1 - k]):
            for line in lines:
                if abs(line[0].a[1 - k] - d.a[1 - k]) <= 1.5:
                    line.append(d)
                    break
            else:
                lines.append([d])
        for line in lines:
            # węzły: końce wymiarów (wspólne w ±2 pt); krawędzie: wymiary — BFS po grafie
            pos: list[float] = []

            def node(v: float) -> int:
                for i, p in enumerate(pos):
                    if abs(p - v) <= 2.0:
                        return i
                pos.append(v)
                return len(pos) - 1

            edges = []
            for d in line:
                i, j = node(float(d.a[k])), node(float(d.b[k]))
                if pos[i] > pos[j]:
                    i, j = j, i
                edges.append((i, j, d.value_cm))
            seen: dict[int, float] = {}
            for start in sorted(range(len(pos)), key=lambda i: pos[i]):
                if start in seen:
                    continue
                comp = {start: 0.0}
                queue = [start]
                while queue:
                    n = queue.pop()
                    for i, j, v in edges:
                        for a, b, s in ((i, j, v), (j, i, -v)):
                            if a != n:
                                continue
                            if b not in comp:
                                comp[b] = comp[a] + s
                                queue.append(b)
                            elif abs(comp[b] - (comp[a] + s)) > 1.0:
                                notes.append(f"Wymiary na jednej linii nie zgadzają się ze sobą o {abs(comp[b] - comp[a] - s):.0f} cm.")
                seen.update(comp)
                base = min(comp.values())
                perp = float(np.mean([d.a[1 - k] for d in line]))
                out[axis].append(Chain(axis, perp, sorted((pos[i], c - base) for i, c in comp.items())))
    return out


def _edge_coverage(edges: list[tuple[float, float, float]], at: float, lo: float, hi: float, tol: float = 2.5) -> float:
    """Jaka część odcinka [lo, hi] jest pokryta krawędziami (położenie, od, do) leżącymi w ``at`` ± tol."""
    spans = sorted((max(lo, a), min(hi, b)) for p, a, b in edges if abs(p - at) <= tol and b > lo and a < hi)
    covered, cur = 0.0, lo
    for a, b in spans:
        if b <= cur:
            continue
        covered += b - max(a, cur)
        cur = b
    return covered / max(hi - lo, 1e-9)


def _link_chains(chains: list[Chain], edges: list[tuple[float, float, float]], scale: float) -> None:
    """Łańcuchy jednej osi we wspólnym układzie: para łańcuchów łączy się w punkcie, przez który biegnie wspólna krawędź ściany
    (≥ 60% odległości między liniami wymiarowymi); reszta — ze skali."""
    if not chains:
        return
    groups = [[c] for c in chains]
    while True:
        best = None
        for gi in range(len(groups)):
            for gj in range(gi + 1, len(groups)):
                offsets = []
                for ca in groups[gi]:
                    for cb in groups[gj]:
                        lo, hi = sorted((ca.perp, cb.perp))
                        for pa, va in ca.knots:
                            for pb, vb in cb.knots:
                                if abs(pa - pb) > SNAP_PT:
                                    continue
                                if _edge_coverage(edges, (pa + pb) / 2, lo, hi, tol=2.5 + abs(pa - pb) / 2) < 0.6:
                                    continue
                                offsets.append((va + ca.offset) - (vb + cb.offset))
                if not offsets:
                    continue
                arr = np.asarray(offsets)
                support = [(np.abs(arr - o) <= 2.0).sum() for o in arr]
                k = int(np.argmax(support))
                cand = (support[k], gi, gj, float(np.median(arr[np.abs(arr - arr[k]) <= 2.0])))
                if best is None or cand[0] > best[0]:
                    best = cand
        if best is None:
            break
        _, gi, gj, off = best
        for c in groups[gj]:
            c.offset += off
        groups[gi] += groups.pop(gj)
    groups.sort(key=lambda g: -sum(len(c.knots) for c in g))
    main = groups[0]
    pts = np.asarray([p for c in main for p, _ in c.knots])
    cms = np.asarray([v + c.offset for c in main for _, v in c.knots])
    base = float(np.mean(cms - scale * pts))
    for g in groups[1:]:
        gp = np.asarray([p for c in g for p, _ in c.knots])
        gc = np.asarray([v + c.offset for c in g for _, v in c.knots])
        shift = float(np.mean(scale * gp + base - gc))
        for c in g:
            c.offset += shift
            c.exact = False
    # Wspólne zero osi: najmniejsza wartość w głównej grupie
    zero = min(v + c.offset for c in main for _, v in c.knots)
    for c in chains:
        c.offset -= zero


class Snapper:
    """Położenie punktu rysunku (pt) w cm: z punktu łańcucha wymiarów (najbliższy łańcuch), bez niego — ze skali."""

    def __init__(self, chains: dict[str, list[Chain]], scale: float):
        self.chains = chains
        self.scale = scale
        self.base = {}
        for axis in ("x", "y"):
            ks = [(p, v + c.offset) for c in chains[axis] for p, v in c.knots]
            if ks:
                arr = np.asarray(ks)
                self.base[axis] = float(np.mean(arr[:, 1] - scale * arr[:, 0]))
            else:
                self.base[axis] = 0.0
        self.snapped = 0
        self.free = 0

    def coord(self, axis: str, value: float, perp: float) -> tuple[float, bool]:
        best = None
        for c in self.chains[axis]:
            for p, v in c.knots:
                d = abs(p - value)
                if d <= SNAP_PT:
                    key = (abs(c.perp - perp), d)
                    if best is None or key < best[0]:
                        best = (key, v + c.offset)
        if best is not None:
            return best[1], True
        return self.scale * value + self.base[axis], False

    def point(self, p) -> np.ndarray:
        x, sx = self.coord("x", float(p[0]), float(p[1]))
        y, sy = self.coord("y", float(p[1]), float(p[0]))
        self.snapped += int(sx) + int(sy)
        self.free += int(not sx) + int(not sy)
        return np.array([x, y])


# --- wnętrze sali (raster) ----------------------------------------------------------------------------------------------------

def _raster(page: Page, polys: list[np.ndarray], r: float):
    from PIL import Image, ImageDraw  # noqa: PLC0415

    w, h = int(math.ceil(page.width * r)) + 2, int(math.ceil(page.height * r)) + 2
    img = Image.new("1", (w, h), 0)
    draw = ImageDraw.Draw(img)
    for poly in polys:
        pts = [(float(x * r) + 1, float(y * r) + 1) for x, y in poly]
        if len(pts) >= 3:
            draw.polygon(pts, fill=1, outline=1)
        elif len(pts) == 2:
            draw.line(pts, fill=1, width=max(1, int(r)))
    return np.asarray(img, dtype=bool)


def _regions(blocked: np.ndarray, min_px: int, close_px: int = 0) -> list[np.ndarray]:
    """Obszary wolne zamknięte ze wszystkich stron; ``close_px`` — szczeliny między figurami do 2 × close_px są domykane
    (w matrycach z Worda pas ściany i prostokąt drzwi często nie stykają się o 1–2 pt)."""
    from scipy import ndimage  # noqa: PLC0415

    if close_px > 0:
        blocked = ndimage.binary_closing(blocked, structure=np.ones((3, 3), bool), iterations=close_px)
    labels, n = ndimage.label(~blocked)
    border = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])).tolist())
    sizes = ndimage.sum_labels(np.ones_like(labels), labels, index=np.arange(1, n + 1)) if n else []
    return [labels == i for i in range(1, n + 1) if i not in border and sizes[i - 1] >= min_px]


def _dp(points: np.ndarray, tol: float) -> np.ndarray:
    """Douglas–Peucker dla łamanej otwartej."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    d = b - a
    n = float(np.hypot(*d))
    if n < 1e-12:
        dist = np.hypot(*(points - a).T)
    else:
        dist = np.abs(d[0] * (points[:, 1] - a[1]) - d[1] * (points[:, 0] - a[0])) / n
    k = int(np.argmax(dist))
    if dist[k] <= tol:
        return np.asarray([a, b])
    left = _dp(points[: k + 1], tol)
    right = _dp(points[k:], tol)
    return np.concatenate([left[:-1], right])


def _contour(mask: np.ndarray, r: float) -> np.ndarray:
    """Obrys obszaru (pt): kontur na granicy pikseli, uproszczony do narożników (tolerancja 0,6 px)."""
    import contourpy  # noqa: PLC0415

    z = np.pad(mask.astype(float), 1)
    lines = contourpy.contour_generator(z=z).lines(0.5)
    ring = max(lines, key=len)
    ring = ring[:-1] if np.allclose(ring[0], ring[-1]) else ring
    # start w punkcie najdalej od środka — Douglas–Peucker nie gubi wtedy narożnika na styku końców
    c = ring.mean(0)
    k = int(np.argmax(np.hypot(*(ring - c).T)))
    ring = np.concatenate([ring[k:], ring[:k], ring[k:k + 1]])
    simple = _dp(ring, 0.6)[:-1]
    # piksele: (kolumna, wiersz) z marginesem 1 px rastra i 1 px wyrównania → pt
    pts = (simple - 2.0 + 0.5) / r
    return pts


def _signed_area(poly: np.ndarray) -> float:
    x, y = poly[:, 0], poly[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(np.roll(x, -1), y))


# --- matryca --------------------------------------------------------------------------------------------------------------------

@dataclass
class Matrix:
    title: str
    walls: list[Shape]
    partitions: list[Shape]
    openings: list[Opening]
    dims: list[Dimension]
    chains: dict[str, list[Chain]]
    scale: float  # cm na pt
    rooms: list[np.ndarray]  # obrysy (pt)
    parts: list[tuple[str, np.ndarray, int]]  # (nazwa, obrys pt, numer sali)
    notes: list[str]
    unused_labels: list[Text]


def detect(page: Page) -> tuple[list[Shape], list[Shape]] | None:
    """Ściany (szare pasy) i podziały (cieńsze, jaśniejsze pasy); ``None`` — to nie matryca."""
    groups: dict[float, list[Shape]] = {}
    for s in page.shapes:
        g = _gray(s.fill) if s.fill else None
        if g is None or not 0.3 <= g <= 0.95 or len(s.pts) < 3:
            continue
        length, thick, _ = s.extents()
        if thick <= 0.3 or length / thick < 2.5:
            continue
        groups.setdefault(g, []).append(s)
    if not groups:
        return None
    wall_g = max(groups, key=lambda g: sum(s.extents()[0] * s.extents()[1] for s in groups[g]))
    if len(groups[wall_g]) < 3 or sum(s.extents()[0] for s in groups[wall_g]) < 0.5 * (page.width + page.height) / 2:
        return None
    # ściana to też krótki kawałek pasa w tym samym kolorze (np. 1 m ściany przy narożniku — prawie kwadrat)
    walls = [s for s in page.shapes if s.fill is not None and _gray(s.fill) == wall_g and len(s.pts) >= 3]
    thick = float(np.median([s.extents()[1] for s in walls]))
    parts = [s for g, ss in groups.items() if g != wall_g and g > wall_g for s in ss if s.extents()[1] <= 0.7 * thick]
    return walls, parts


def _openings(page: Page, walls: list[Shape], thick: float) -> list[Opening]:
    boxes = [s.box for s in walls]
    out: list[Opening] = []
    seen: list[tuple] = []
    for s in page.shapes:
        if not s.rect or s.stroke is None or _lum(s.stroke) > 0.45 or s.width < 0.9:
            continue
        if s.fill is not None and _lum(s.fill) < 0.9:
            continue
        x0, y0, x1, y1 = s.box
        length, t, _ = s.extents()
        if t > 2.5 * thick or length < 1.5 * t:
            continue
        near = any(not (x1 < bx0 - 1.5 or x0 > bx1 + 1.5 or y1 < by0 - 1.5 or y0 > by1 + 1.5) for bx0, by0, bx1, by1 in boxes)
        key = tuple(round(v, 1) for v in s.box)
        if near and key not in seen:
            seen.append(key)
            out.append(Opening(s))
    return out


def _label_openings(openings: list[Opening], texts: list[Text]) -> list[Text]:
    """Podpis każdego otworu: napis w środku albo najbliżej (do 24 pt); „Drzwi …” — drzwi, „Ściana …” — przejście do sali."""
    free = [t for t in texts if not DIM_LABEL.match(t.text)]
    pairs = []
    for oi, o in enumerate(openings):
        x0, y0, x1, y1 = o.shape.box
        for ti, t in enumerate(free):
            cx, cy = t.center
            dx = max(x0 - cx, 0.0, cx - x1)
            dy = max(y0 - cy, 0.0, cy - y1)
            d = math.hypot(dx, dy)
            if d <= 24:
                pairs.append((d, oi, ti))
    used_o, used_t = set(), set()
    for _, oi, ti in sorted(pairs):
        if oi in used_o or ti in used_t:
            continue
        used_o.add(oi)
        used_t.add(ti)
        o = openings[oi]
        o.label = free[ti].text
        n = _norm(o.label)
        if not n.startswith("drzwi") and ("scian" in n or "przejscie" in n):
            o.kind = "przejscie"
            words = [w for w in o.label.split() if _norm(w) not in ("sciana", "scianka", "przesuwna", "mobilna", "do", "na", "przejscie",
                                                                     "z", "ze", "przesuwne", "mobilne")]
            o.partner = " ".join(words).strip(" -–—:")
    return [t for i, t in enumerate(free) if i not in used_t]


def read_matrix(path: str | Path, page: int = 1) -> Matrix | None:
    pg = read_page(path, page)
    found = detect(pg)
    if found is None:
        return None
    walls, partitions = found
    thick = float(np.median([s.extents()[1] for s in walls]))
    notes: list[str] = []
    dims, _ = _dimensions(pg.shapes, pg.texts)
    if len([d for d in dims if d.axis]) < 2:
        return None  # bez opisanych wymiarów nie ma skali — to nie matryca do odczytu
    unlabeled = getattr(_dimensions, "unlabeled", 0)
    if unlabeled:
        notes.append(f"{unlabeled} wymiar(y) bez opisu tekstem (np. opis zapisany jako rysunek, nie tekst) — pominięte.")
    openings = _openings(pg, walls, thick)
    rest = _label_openings(openings, pg.texts)
    # skala: średnia ważona długością (opisy zaokrąglone do 1 cm — długie wymiary najdokładniejsze)
    straight = [d for d in dims if d.axis]
    scale = float(sum(d.value_cm * d.span for d in straight) / sum(d.span ** 2 for d in straight))
    chains = _chains(dims, notes)
    edges = {"x": [], "y": []}  # krawędzie pionowe (x = const) i poziome (y = const) ścian, podziałów, otworów
    for s in walls + partitions + [o.shape for o in openings]:
        p = s.pts
        for a, b in zip(p, np.roll(p, -1, axis=0)):
            if abs(a[0] - b[0]) < 0.3:
                edges["x"].append(((a[0] + b[0]) / 2, min(a[1], b[1]), max(a[1], b[1])))
            elif abs(a[1] - b[1]) < 0.3:
                edges["y"].append(((a[1] + b[1]) / 2, min(a[0], b[0]), max(a[0], b[0])))
    _link_chains(chains["x"], edges["x"], scale)
    _link_chains(chains["y"], edges["y"], scale)
    # wnętrze: raster ścian i otworów (sale), z podziałami (części)
    r = min(RASTER_PX_PER_PT, math.sqrt(MAX_RASTER_PX / max(pg.width * pg.height, 1.0)))
    wall_polys = [s.pts for s in walls] + [o.shape.pts for o in openings]
    part_polys = []
    for s in partitions:
        length, _, u = s.extents()
        c = s.pts.mean(0)
        # podział sięga lica ścian — przedłużony o 1,5 pt, żeby domknąć części
        ext = s.pts + np.outer(np.sign((s.pts - c) @ u), u) * 1.5
        part_polys.append(ext)
    min_px = int(0.002 * pg.width * pg.height * r * r)
    close_px = int(math.ceil(1.5 * r))
    room_masks = _regions(_raster(pg, wall_polys, r), min_px, close_px)
    if not room_masks:
        raise MatrixError("Matryca: ściany nie zamykają żadnej sali (przerwa w ścianie bez drzwi?) — sprawdź PDF.")
    part_masks = _regions(_raster(pg, wall_polys + part_polys, r), min_px, close_px) if partitions else room_masks
    rooms = [_contour(m, r) for m in room_masks]
    title = next((TITLE.match(t.text).group(1).strip() for t in rest if TITLE.match(t.text) and TITLE.match(t.text).group(1).strip()), "")
    dim_h = float(np.median([d.text.height for d in dims])) if dims else 6.0
    big = [t for t in rest if t.height >= 2.0 * dim_h and not TITLE.match(t.text)]
    # nazwy części: duże napisy (≥ 2 × opis wymiaru) nad, pod albo obok części — każdy napis do najbliższej części
    parts: list[tuple[str, np.ndarray, int]] = []
    cands = []
    for pi, m in enumerate(part_masks):
        poly = _contour(m, r)
        room = int(np.argmax([(m & rm).sum() for rm in room_masks]))
        parts.append(("", poly, room))
        x0, y0 = poly.min(0)
        x1, y1 = poly.max(0)
        for ti, t in enumerate(big):
            cx, cy = t.center
            if x0 <= cx <= x1 or y0 <= cy <= y1:
                d = math.hypot(max(x0 - cx, 0, cx - x1), max(y0 - cy, 0, cy - y1))
                if d <= 0.6 * max(x1 - x0, y1 - y0):
                    cands.append((d, pi, ti))
    used_p, used_t = set(), set()
    for d, pi, ti in sorted(cands):
        if pi in used_p or ti in used_t:
            continue
        used_p.add(pi)
        used_t.add(ti)
        parts[pi] = (big[ti].text, parts[pi][1], parts[pi][2])
    for k, (name, poly, room) in enumerate(parts):
        if not name:
            same = [p for p in parts if p[2] == room]
            base = title or Path(str(path)).stem
            parts[k] = (base if len(same) == 1 else f"{base} — część {k + 1}", poly, room)
    return Matrix(title or Path(str(path)).stem, walls, partitions, openings, dims, chains, scale, rooms, parts, notes, rest)


# --- zapis DXF -------------------------------------------------------------------------------------------------------------------

def _on_ring(ring: np.ndarray, shape: Shape, thick: float) -> tuple[int, float, float] | None:
    """Krawędź obrysu (indeks), przy której leży otwór, i jego zakres wzdłuż niej (t0, t1 w [0, 1])."""
    length, _, u = shape.extents()
    c = shape.pts.mean(0)
    best = None
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        d = b - a
        n = float(np.hypot(*d))
        if n < 1e-9:
            continue
        e = d / n
        if abs(float(e @ u)) < 0.98:
            continue
        perp = abs(float((c - a)[0] * e[1] - (c - a)[1] * e[0]))
        if perp > 1.5 * thick + 2:
            continue
        ts = [(float((p - a) @ e)) / n for p in shape.pts]
        t0, t1 = max(0.0, min(ts)), min(1.0, max(ts))
        if t1 - t0 < 1e-3:
            continue
        if best is None or perp < best[0]:
            best = (perp, i, t0, t1)
    return None if best is None else best[1:]


def _clean(pt: np.ndarray, cm: np.ndarray, tol: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    """Bez powtórzonych i współliniowych wierzchołków po przeniesieniu na wymiary (np. schodek 1 pt przy prostokącie drzwi)."""
    keep = list(range(len(cm)))
    changed = True
    while changed and len(keep) > 3:
        changed = False
        for idx in range(len(keep)):
            a, b, c = cm[keep[idx - 1]], cm[keep[idx]], cm[keep[(idx + 1) % len(keep)]]
            ac = c - a
            n = float(np.hypot(*ac))
            dist = float(np.hypot(*(b - a))) if n < 1e-9 else abs(float(ac[0] * (b - a)[1] - ac[1] * (b - a)[0])) / n
            if float(np.hypot(*(b - a))) < tol or dist < tol:
                keep.pop(idx)
                changed = True
                break
    return pt[keep], cm[keep]


def matrix_to_dxf(pdf_path: str | Path, dxf_path: str | Path, *, page: int = 1) -> dict | None:
    """Matryca z PDF → DXF w metrach (warstwy w opisie modułu). ``None`` — PDF nie jest matrycą."""
    mx = read_matrix(pdf_path, page)
    if mx is None:
        return None
    thick = float(np.median([s.extents()[1] for s in mx.walls]))
    snap = Snapper(mx.chains, mx.scale)

    def edge_point(ring_pt: np.ndarray, ring_cm: np.ndarray, i: int, t: float) -> np.ndarray:
        a, b = ring_pt[i], ring_pt[(i + 1) % len(ring_pt)]
        ac, bc = ring_cm[i], ring_cm[(i + 1) % len(ring_cm)]
        p = a + (b - a) * t
        # krawędź w osi (po przeniesieniu na wymiary) — położenie wzdłuż niej też z wymiarów
        if abs(ac[0] - bc[0]) < 0.5:
            return np.array([ac[0], snap.point(p)[1]])
        if abs(ac[1] - bc[1]) < 0.5:
            return np.array([snap.point(p)[0], ac[1]])
        return ac + (bc - ac) * t

    rooms_pt, rooms_cm = [], []
    for ring in mx.rooms:
        a, b = _clean(ring, np.asarray([snap.point(p) for p in ring]))
        rooms_pt.append(a)
        rooms_cm.append(b)
    mx.rooms = rooms_pt
    parts_cm = []
    for name, poly, room in mx.parts:
        _, cm = _clean(poly, np.asarray([snap.point(p) for p in poly]))
        parts_cm.append((name, cm, room))
    all_pts = np.concatenate(rooms_cm)
    x_min, y_max = float(all_pts[:, 0].min()), float(all_pts[:, 1].max())

    def to_m(p) -> tuple[float, float]:
        return (round((float(p[0]) - x_min) / 100.0, 4), round((y_max - float(p[1])) / 100.0, 4))

    doc = ezdxf.new("R2010", setup=False, units=6)
    doc.header["$MEASUREMENT"] = 1
    for name, color in (("SCIANY", 7), ("DRZWI", 3), ("PRZEJSCIA", 30), ("OPISY", 2), ("CZESCI_SAL", 4)):
        doc.layers.add(name, color=color)
    msp = doc.modelspace()
    openings_out, passages = [], []
    for ri, (ring, ring_cm) in enumerate(zip(mx.rooms, rooms_cm)):
        cuts: dict[int, list[tuple[float, float]]] = {}
        for o in mx.openings:
            hit = _on_ring(ring, o.shape, thick)
            if hit is None:
                continue
            i, t0, t1 = hit
            p0, p1 = edge_point(ring, ring_cm, i, t0), edge_point(ring, ring_cm, i, t1)
            width = float(np.hypot(*(p1 - p0)))
            label = o.label or ("Przejście" if o.kind == "przejscie" else "Drzwi")
            mid = to_m((p0 + p1) / 2)
            if o.kind == "przejscie":
                msp.add_line(to_m(p0), to_m(p1), dxfattribs={"layer": "PRZEJSCIA"})
                msp.add_text(o.partner or label, height=0.3, dxfattribs={"layer": "PRZEJSCIA"}).set_placement(mid)
                passages.append({"do": o.partner, "opis": label, "odcinek": [*to_m(p0), *to_m(p1)], "szerokosc_m": round(width / 100, 3)})
                continue
            cuts.setdefault(i, []).append((t0, t1))
            msp.add_line(to_m(p0), to_m(p1), dxfattribs={"layer": "DRZWI"})
            # ząbki drzwi do środka sali (25 cm)
            d = np.asarray(to_m(p1)) - np.asarray(to_m(p0))
            n = float(np.hypot(*d))
            inward = np.array([-d[1], d[0]]) / n if n else np.zeros(2)
            ring_m = np.asarray([to_m(p) for p in ring_cm])
            if _signed_area(ring_m) < 0:
                inward = -inward
            for end in (to_m(p0), to_m(p1)):
                msp.add_line(end, tuple(np.asarray(end) + inward * 0.25), dxfattribs={"layer": "DRZWI"})
            msp.add_text(f"{label} {width:.0f}", height=0.2, dxfattribs={"layer": "OPISY"}).set_placement(
                tuple(np.asarray(mid) + inward * 0.45))
            openings_out.append({"opis": label, "szerokosc_m": round(width / 100, 3), "odcinek": [*to_m(p0), *to_m(p1)]})
        for i in range(len(ring)):
            spans = sorted(cuts.get(i, []))
            t = 0.0
            for c0, c1 in spans + [(1.0, 1.0)]:
                if c0 - t > 1e-6:
                    msp.add_line(to_m(edge_point(ring, ring_cm, i, t) if t > 0 else ring_cm[i]),
                                 to_m(edge_point(ring, ring_cm, i, c0) if c0 < 1 else ring_cm[(i + 1) % len(ring_cm)]),
                                 dxfattribs={"layer": "SCIANY"})
                t = max(t, c1)
    for k, s in enumerate(mx.partitions, start=1):
        length, _, u = s.extents()
        c = s.pts.mean(0)
        a, b = c - u * length / 2, c + u * length / 2
        layer = f"PODZIAL_{k}"
        doc.layers.add(layer, color=8)
        msp.add_line(to_m(snap.point(a)), to_m(snap.point(b)), dxfattribs={"layer": layer})
    parts_out = []
    for name, poly_cm, _ in parts_cm:
        pts = [to_m(p) for p in poly_cm]
        msp.add_lwpolyline(pts, close=True, dxfattribs={"layer": "CZESCI_SAL"})
        arr = np.asarray(pts)
        msp.add_text(name, height=0.4, dxfattribs={"layer": "CZESCI_SAL"}).set_placement(tuple(arr.mean(0)))
        parts_out.append({"nazwa": name, "obrys": [list(p) for p in pts]})
    doc.saveas(str(dxf_path))
    # zgodność: każdy wymiar w osi — opis vs położenie z łańcuchów (różnica oznacza sprzeczne opisy)
    checks = []
    for d in mx.dims:
        if d.axis is None:
            a, b = snap.point(d.a), snap.point(d.b)
            got = float(np.hypot(*(b - a)))
            if abs(got - d.value_cm) > max(2.0, 0.01 * d.value_cm):
                mx.notes.append(f"Wymiar „{d.text.text}” (ukośny): z pozostałych wymiarów wychodzi {got:.0f} cm — matryca jest "
                                f"tu niespójna, rzut trzyma się wymiarów w osiach.")
            checks.append({"opis": d.text.text, "z_rzutu_cm": round(got, 1)})
    for ring_cm in rooms_cm:
        for i in range(len(ring_cm)):
            d = ring_cm[(i + 1) % len(ring_cm)] - ring_cm[i]
            if abs(d[0]) > 1 and abs(d[1]) > 1:
                mx.notes.append(f"Ściana ukośna: {_pl(float(np.hypot(*d)) / 100)} m (z wymiarów w osiach: {_pl(abs(d[0]) / 100)} × "
                                f"{_pl(abs(d[1]) / 100)} m) — sprawdź z opisem na matrycy.")
    approx = [c for axis in ("x", "y") for c in mx.chains[axis] if not c.exact]
    if approx:
        mx.notes.append(f"{len(approx)} łańcuch(y) wymiarów bez wspólnej krawędzi z resztą — ustawione ze skali rysunku.")
    if snap.free:
        mx.notes.append(f"{snap.free} współrzędnych bez opisanego wymiaru — ze skali rysunku ({_pl(mx.scale, 3)} cm/pt).")
    return {
        "matryca": True, "nazwa": mx.title, "skala_cm_na_pt": round(mx.scale, 4), "wymiary": len(mx.dims),
        "wymiary_w_osiach": sum(1 for d in mx.dims if d.axis), "lancuchy": {a: len(mx.chains[a]) for a in ("x", "y")},
        "wspolrzedne_z_wymiarow": snap.snapped, "wspolrzedne_ze_skali": snap.free, "czesci": parts_out,
        "drzwi": openings_out, "przejscia": passages, "podzialy": len(mx.partitions), "uwagi": mx.notes,
        "zakres_m": [0.0, 0.0, round((float(all_pts[:, 0].max()) - x_min) / 100, 3), round((y_max - float(all_pts[:, 1].min())) / 100, 3)],
    }
