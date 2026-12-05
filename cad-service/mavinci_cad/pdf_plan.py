"""Plan sali z wektorowego PDF (eksport z ArchiCAD, AutoCAD, Revit…) → DXF w metrach.

Architekci często wysyłają rzut tylko jako PDF. Jeśli PDF jest wektorowy (linie, nie skan),
da się z niego odtworzyć rysunek:

* kreski czyta pdfplumber (pdfminer.six): odcinki, prostokąty i krzywe Béziera (przybliżane
  odcinkami); opisy są pomijane;
* PDF nie ma warstw CAD — warstwą jest **styl kreski** (kolor i grubość), np. ``PDF_800000_1_91``
  (ciemnoczerwona, 1,91 pt). W tym samym stylu architekt zwykle rysuje te same rzeczy (ściany,
  balustrady, osie, kreskowanie), więc wybór warstw działa jak w DWG;
* **skala** z opisów wymiarów: liczba nad poziomą linią wymiarową z kreskami 45° (ArchiCAD,
  AutoCAD — kreska architektoniczna) daje stosunek „centymetry na punkt PDF”. Wynik to wartość
  z największym poparciem (zgodne w ±1%). Skala z tabelki rysunkowej bywa nieprawdziwa —
  PDF bywa wydrukowany w innym formacie niż rysunek (np. rzut 1:100 na arkuszu A0 to w praktyce 1:52);
* PDF ma oś y w dół — w DXF oś y jest w górę.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import ezdxf
import numpy as np

PT_M = 0.0254 / 72  # 1 pt PDF w metrach na papierze
UNIT_M = {"cm": 0.01, "mm": 0.001, "m": 1.0}
NUMBER = re.compile(r"^\d{1,3}(?:[  ]\d{3})*(?:[.,]\d+)?$")
BEZIER_STEPS = 8


class PdfPlanError(ValueError):
    pass


@dataclass
class PdfStrokes:
    """Kreski strony PDF: odcinki (N, 4) w pt z osią y w dół i numer stylu każdego odcinka."""

    segments: np.ndarray
    style_ids: np.ndarray
    styles: list[tuple[tuple[float, float, float], float]]
    words: list[dict]
    page_size: tuple[float, float]
    skipped: dict = field(default_factory=dict)


def _rgb(value) -> tuple[float, float, float] | None:
    if isinstance(value, (int, float)):
        return (round(float(value), 3),) * 3
    if isinstance(value, (list, tuple)):
        vals = [float(v) for v in value]
        if len(vals) == 1:
            return (round(vals[0], 3),) * 3
        if len(vals) == 3:
            return tuple(round(v, 3) for v in vals)  # type: ignore[return-value]
        if len(vals) == 4:  # CMYK
            c, m, y, k = vals
            return tuple(round((1 - min(1.0, v + k)), 3) for v in (c, m, y))  # type: ignore[return-value]
    return None


def _path_points(obj: dict) -> list[list[tuple[float, float]]]:
    """Ciągi punktów figury (krzywe Béziera przybliżone odcinkami)."""
    path = obj.get("path")
    if not path:
        return [list(obj.get("pts") or [])]
    runs: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    for cmd in path:
        op = cmd[0]
        if op == "m":
            if len(current) > 1:
                runs.append(current)
            current = [tuple(cmd[1])]
        elif op == "l":
            current.append(tuple(cmd[1]))
        elif op in ("c", "v", "y") and current:
            p0 = np.array(current[-1])
            ctrl = [np.array(c) for c in cmd[1:]]
            if op == "c":
                c1, c2, end = ctrl[0], ctrl[1], ctrl[2]
            elif op == "v":
                c1, c2, end = p0, ctrl[0], ctrl[1]
            else:
                c1, c2, end = ctrl[0], ctrl[1], ctrl[1]
            for t in np.linspace(1 / BEZIER_STEPS, 1, BEZIER_STEPS):
                q = (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * c1 + 3 * (1 - t) * t ** 2 * c2 + t ** 3 * end
                current.append((float(q[0]), float(q[1])))
        elif op == "h" and current:
            current.append(current[0])
    if len(current) > 1:
        runs.append(current)
    return runs


def read_pdf_strokes(path: str | Path, page: int = 1) -> PdfStrokes:
    try:
        import pdfplumber  # noqa: PLC0415 — zależność opcjonalna (tylko dla planów w PDF)
    except ImportError as exc:  # pragma: no cover
        raise PdfPlanError("Do planów w PDF potrzebny jest pakiet pdfplumber (pip install pdfplumber).") from exc
    with pdfplumber.open(str(path)) as pdf:
        if not 1 <= page <= len(pdf.pages):
            raise PdfPlanError(f"PDF ma {len(pdf.pages)} stron(y) — nie ma strony {page}.")
        p = pdf.pages[page - 1]
        styles: dict[tuple, int] = {}
        segs: list[tuple[float, float, float, float]] = []
        ids: list[int] = []
        skipped = {"bez_obrysu": 0}
        for kind in ("line", "curve", "rect"):
            for obj in p.objects.get(kind, []):
                color = _rgb(obj.get("stroking_color"))
                if not obj.get("stroke") or color is None:
                    skipped["bez_obrysu"] += 1
                    continue
                key = (color, round(float(obj.get("linewidth") or 0.0), 3))
                sid = styles.setdefault(key, len(styles))
                if kind == "rect":
                    x0, x1, t, b = obj["x0"], obj["x1"], obj["top"], obj["bottom"]
                    runs = [[(x0, t), (x1, t), (x1, b), (x0, b), (x0, t)]]
                else:
                    runs = _path_points(obj)
                for run in runs:
                    for a, b in zip(run[:-1], run[1:]):
                        if abs(a[0] - b[0]) + abs(a[1] - b[1]) < 1e-6:
                            continue
                        segs.append((float(a[0]), float(a[1]), float(b[0]), float(b[1])))
                        ids.append(sid)
        words = p.extract_words(keep_blank_chars=True, x_tolerance=1.5, extra_attrs=["upright", "size"])
        size = (float(p.width), float(p.height))
    if not segs:
        raise PdfPlanError("W PDF nie ma linii — to pewnie skan. Potrzebny jest PDF wektorowy albo DWG/DXF.")
    order = sorted(styles, key=styles.get)
    return PdfStrokes(np.asarray(segs, dtype=float), np.asarray(ids, dtype=int), order,
                      [{k: w[k] for k in ("text", "x0", "x1", "top", "bottom", "upright", "size")} for w in words],
                      size, skipped)


def calibrate_scale(strokes: PdfStrokes, unit: str = "cm") -> dict:
    """Skala z opisów wymiarów (poziome linie wymiarowe z kreskami 45°)."""
    segs = strokes.segments
    dx, dy = segs[:, 2] - segs[:, 0], segs[:, 3] - segs[:, 1]
    length = np.hypot(dx, dy)
    horizontal = np.nonzero((np.abs(dy) < 0.05) & (length > 15))[0]
    tick = (length > 3) & (length < 16) & (np.abs(np.abs(dx) - np.abs(dy)) < 0.35 * length)
    tick_x = (segs[tick, 0] + segs[tick, 2]) / 2
    tick_y = (segs[tick, 1] + segs[tick, 3]) / 2
    labels = [w for w in strokes.words if w.get("upright") and NUMBER.match(w["text"].strip())]
    ratios: list[tuple[float, float]] = []  # (opis, długość odcinka w pt)
    for i in horizontal:
        x0, x1 = sorted((segs[i, 0], segs[i, 2]))
        y = segs[i, 1]
        hit = (np.abs(tick_y - y) < 1.0) & (tick_x > x0 - 1) & (tick_x < x1 + 1)
        ticks = np.unique(np.round(tick_x[hit], 1))
        if len(ticks) < 2:
            continue
        for w in labels:
            if not y - 14 <= w["bottom"] <= y + 3:
                continue
            k = int(np.searchsorted(ticks, (w["x0"] + w["x1"]) / 2))
            if k == 0 or k >= len(ticks):
                continue
            span = float(ticks[k] - ticks[k - 1])
            value = float(w["text"].strip().replace(" ", "").replace(" ", "").replace(",", "."))
            if span >= 5 and value > 0:
                ratios.append((value, span))
    if not ratios:
        raise PdfPlanError("Nie znaleziono opisanych wymiarów (linia wymiarowa z kreskami 45° i liczbą), więc nie wiadomo, "
                           "w jakiej skali jest rysunek — podaj skalę ręcznie (np. 1:100) albo wgraj rzut w DXF.")
    values = np.asarray([v for v, _ in ratios])
    spans = np.asarray([s for _, s in ratios])
    arr = values / spans
    support = np.array([(np.abs(arr / r - 1) <= 0.01).sum() for r in arr])
    best = arr[int(np.argmax(support))]
    chosen = np.abs(arr / best - 1) <= 0.01
    group = arr[chosen]
    if len(group) < 4 or len(group) / len(arr) < 0.25:
        raise PdfPlanError(f"Opisy wymiarów nie dają jednej skali ({len(group)} z {len(arr)} zgodnych) — podaj skalę ręcznie "
                           "(np. 1:100) albo wgraj rzut w DXF.")
    # Średnia ważona długością odcinków — długie wymiary są najdokładniejsze (opis zaokrąglony do 1 cm).
    m_per_pt = float(values[chosen].sum() / spans[chosen].sum()) * UNIT_M[unit]
    paper = m_per_pt / PT_M
    if not 5 <= paper <= 5000:
        raise PdfPlanError(f"Skala z wymiarów wychodzi 1:{paper:.0f} — sprawdź jednostkę wymiarów (teraz: {unit}).")
    return {"m_na_pt": m_per_pt, "skala_na_papierze": f"1:{paper:.0f}", "wymiary_zgodne": int(len(group)),
            "wymiary_razem": int(len(arr)), "rozrzut_proc": round(float((group.max() / group.min() - 1) * 100), 3),
            "jednostka_wymiarow": unit}


def layer_name(color: tuple[float, float, float], width: float) -> str:
    hexa = "".join(f"{round(c * 255):02X}" for c in color)
    return f"PDF_{hexa}_{width:.2f}".replace(".", "_")


def pdf_to_dxf(pdf_path: str | Path, dxf_path: str | Path, *, page: int = 1, m_per_pt: float | None = None,
               unit: str = "cm", crop: tuple[float, float, float, float] | None = None,
               skip_layers: list[str] | None = None) -> dict:
    """Zapisuje rysunek z PDF jako DXF (same odcinki, metry, warstwa = styl kreski).

    crop — prostokąt (x0, y0, x1, y1) w pt strony PDF liczonych od lewego górnego rogu: zostają odcinki
    w całości w środku (np. bez tabelki rysunkowej i ramki).
    """
    strokes = read_pdf_strokes(pdf_path, page)
    scale = calibrate_scale(strokes, unit) if m_per_pt is None else {
        "m_na_pt": float(m_per_pt), "skala_na_papierze": f"1:{m_per_pt / PT_M:.0f}", "recznie": True}
    k = scale["m_na_pt"]
    segs, ids = strokes.segments, strokes.style_ids
    if crop is not None:
        x0, y0, x1, y1 = crop
        inside = ((segs[:, [0, 2]] >= x0) & (segs[:, [0, 2]] <= x1)
                  & (segs[:, [1, 3]] >= y0) & (segs[:, [1, 3]] <= y1)).all(axis=1)
        segs, ids = segs[inside], ids[inside]
    names = [layer_name(c, w) for c, w in strokes.styles]
    skip = set(skip_layers or [])
    doc = ezdxf.new("R2013", setup=False, units=6)
    doc.header["$MEASUREMENT"] = 1
    msp = doc.modelspace()
    page_h = strokes.page_size[1]
    layers = []
    for sid, (color, width) in enumerate(strokes.styles):
        name = names[sid]
        mask = ids == sid
        count = int(mask.sum())
        if count == 0:
            continue
        s = segs[mask]
        lengths = np.hypot(s[:, 2] - s[:, 0], s[:, 3] - s[:, 1]) * k
        info = {"warstwa": name, "kolor": "#" + name.split("_")[1], "grubosc_pt": width, "odcinki": count,
                "dlugosc_m": round(float(lengths.sum()), 1)}
        if name in skip:
            info["pominieta"] = True
            layers.append(info)
            continue
        layer = doc.layers.add(name)
        layer.rgb = tuple(round(c * 255) for c in color)
        for x_a, y_a, x_b, y_b in s:
            msp.add_line((x_a * k, (page_h - y_a) * k, 0.0), (x_b * k, (page_h - y_b) * k, 0.0), dxfattribs={"layer": name})
        layers.append(info)
    doc.saveas(str(dxf_path))
    kept = segs[[i for i, sid in enumerate(ids) if names[sid] not in skip]] if len(segs) else segs
    extent = None
    if len(kept):
        xs = kept[:, [0, 2]] * k
        ys = (page_h - kept[:, [1, 3]]) * k
        extent = [round(float(xs.min()), 3), round(float(ys.min()), 3), round(float(xs.max()), 3), round(float(ys.max()), 3)]
    return {"plik_dxf": Path(dxf_path).name, "skala": scale, "zakres_m": extent,
            "warstwy": sorted(layers, key=lambda r: -r["odcinki"]), "pominiete_figury": strokes.skipped}


def style_sheet(pdf_or_dxf_summary: dict, dxf_path: str | Path, png_path: str | Path, columns: int = 4) -> None:
    """Podgląd każdej warstwy osobno (PNG) — pomaga wybrać ściany i warstwy do wizualizacji."""
    import matplotlib  # noqa: PLC0415
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt  # noqa: PLC0415
    from matplotlib.collections import LineCollection  # noqa: PLC0415

    doc = ezdxf.readfile(str(dxf_path))
    by_layer: dict[str, list] = {}
    for e in doc.modelspace().query("LINE"):
        by_layer.setdefault(e.dxf.layer, []).append(((e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y)))
    rows = [r for r in pdf_or_dxf_summary["warstwy"] if r["warstwa"] in by_layer]
    if not rows:
        return
    extent = pdf_or_dxf_summary["zakres_m"]
    n_rows = (len(rows) + columns - 1) // columns
    fig, axes = plt.subplots(n_rows, columns, figsize=(columns * 5, n_rows * 3.8), squeeze=False)
    for ax in axes.flat:
        ax.set_axis_off()
    for ax, row in zip(axes.flat, rows):
        ax.add_collection(LineCollection(by_layer[row["warstwa"]], linewidths=0.4, colors=row["kolor"]))
        ax.set_xlim(extent[0], extent[2])
        ax.set_ylim(extent[1], extent[3])
        ax.set_aspect("equal")
        ax.set_title(f"{row['warstwa']} — {row['odcinki']} odc.", fontsize=8)
    fig.tight_layout()
    fig.savefig(str(png_path), dpi=80)
    plt.close(fig)
