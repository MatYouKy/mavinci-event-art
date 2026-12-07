"""Rzut obiektu dla lokalizacji w CRM: DWG, DXF albo wektorowy PDF → podsumowanie, części sal i podgląd PNG.

Jeden rzut na obiekt (np. Hotel Omega: Nautica I–III i Concordia na jednym rysunku). Części sal z warstwy
``CZESCI_SAL`` (``rooms.py``) mają nazwy jak sale w CRM — CRM dopasowuje je po nazwie. DWG i PDF są
zamieniane na DXF w metrach (``rzut.dxf`` w wyniku); DXF zostaje bez zmian.
"""

from __future__ import annotations

import json
import math
import shutil
import tempfile
from pathlib import Path

import ezdxf
import numpy as np

from .rooms import PARTITION_PREFIX, load_object
from .venue import read_venue

PLAN_FORMATS = {".dxf", ".dwg", ".pdf"}
PREVIEW_BACKGROUND = "#fbfbf8"


def plan_to_dxf(src: Path, work: Path, *, units: str | None = None, scale: float | None = None):
    """Rzut w DXF (DWG — LibreDWG, PDF — skala z opisów wymiarów albo ``scale`` = N dla 1:N) i odczyt sali.

    Zwraca (dxf, venue, uwagi).
    """
    ext = src.suffix.lower()
    notes: list[str] = []
    if ext == ".dxf":
        return src, read_venue(src, units=units), notes
    if ext == ".dwg":
        from .dwg import DwgError, dwg_to_dxf

        try:
            conv = dwg_to_dxf(src, work / (src.stem + ".dxf"))
        except DwgError as exc:
            raise ValueError(f"Nie udało się odczytać DWG: {exc} Wyeksportuj rzut do DXF albo PDF.") from exc
        notes.append(f"DWG {conv.version_name} odczytany przez LibreDWG.")
        return conv.dxf_path, read_venue(conv.dxf_path, units=units), notes
    if ext == ".pdf":
        from .pdf_matrix import matrix_to_dxf
        from .pdf_plan import PT_M, pdf_to_dxf

        # Matryca sali od hotelu (ściany jako szare pasy, wymiary „570cm”) — położenia z opisanych wymiarów (u420).
        out_dxf = work / (src.stem + ".dxf")
        info = matrix_to_dxf(src, out_dxf)
        if info is not None:
            notes.append(f"Matryca sali: {info['wymiary_w_osiach']} opisanych wymiarów, {info['wspolrzedne_z_wymiarow']} współrzędnych "
                         f"z wymiarów, {info['wspolrzedne_ze_skali']} ze skali rysunku.")
            notes.extend(info["uwagi"])
            out_dxf.with_suffix(".matryca.json").write_text(json.dumps(info, ensure_ascii=False), encoding="utf-8")
            return out_dxf, read_venue(out_dxf), notes

        info = pdf_to_dxf(src, work / (src.stem + ".dxf"), m_per_pt=PT_M * scale if scale else None)
        how = "podana ręcznie" if scale else "z opisów wymiarów"
        notes.append(f"PDF: skala {info['skala']['skala_na_papierze']} {how}; warstwy = style kresek.")
        return work / (src.stem + ".dxf"), read_venue(work / (src.stem + ".dxf")), notes
    raise ValueError(f"Nieobsługiwany format rzutu {ext or '(brak)'}. Obsługiwane: DXF, DWG, PDF (wektorowy).")


PASSAGE_LAYER = "PRZEJSCIA"


def plan_passages(dxf: Path, venue, obj: dict | None) -> tuple[list[dict], dict]:
    """Przejścia do innych sal (warstwa ``PRZEJSCIA``: odcinek i tekst z nazwą sali obok) i położenie podziałów między częściami
    (``PODZIAL*``) — w metrach w układzie rzutu. Edytor układu sal łączy sale ich przejściami (u420)."""
    from .rooms import _boundary_distance  # noqa: PLC0415

    passages: list[dict] = []
    parts = (obj or {}).get("parts") or {}
    segs = venue.segments.get(PASSAGE_LAYER)
    if segs is not None and len(segs):
        texts = []
        try:
            doc = ezdxf.readfile(str(dxf))
            k = venue.unit_to_m
            for e in doc.modelspace().query("TEXT MTEXT"):
                if e.dxf.layer.upper() == PASSAGE_LAYER:
                    text = e.dxf.text if e.dxftype() == "TEXT" else e.plain_text()
                    at = e.dxf.insert
                    texts.append((float(at.x) * k, float(at.y) * k, " ".join(str(text).split())))
        except (OSError, ezdxf.DXFError):
            texts = []
        for seg in np.asarray(segs, dtype=float)[:, :, :2]:
            mid = seg.mean(0)
            near = min(texts, key=lambda t: math.hypot(t[0] - mid[0], t[1] - mid[1]), default=None)
            partner = near[2] if near and math.hypot(near[0] - mid[0], near[1] - mid[1]) <= 3.0 else ""
            part = min(parts, key=lambda n: _boundary_distance(mid, parts[n]["area"]), default=None)
            if part is not None and _boundary_distance(mid, parts[part]["area"]) > 0.3:
                part = None
            passages.append({"do": partner, "czesc": part, "odcinek": [round(float(v), 4) for v in seg.reshape(-1)]})
    lines = {}
    for layer in ((obj or {}).get("partitions") or {}):
        s = venue.segments.get(layer)
        if s is None or not len(s):
            continue
        arr = np.asarray(s, dtype=float)[:, :, :2]
        longest = arr[int(np.argmax(np.hypot(*(arr[:, 1] - arr[:, 0]).T)))]
        lines[layer] = [round(float(v), 4) for v in longest.reshape(-1)]
    return passages, lines


LINES_FORMAT = "mavinci-rzut-linie"
MAX_LINE_SEGMENTS = 40000
_DOOR_LAYERS = ("DRZWI", "OKN", "DOOR", "WINDOW")


def plan_lines(venue, walls: list[str], partitions: dict) -> dict:
    """Linie rzutu dla edytora wizualizacji (CRM, Mac): odcinki w metrach w układzie rysunku, płaska lista
    x1,y1,x2,y2 na grupę — ściany, ściany przesuwne, drzwi i okna, reszta (najpierw ściany, razem do 40 tys.)."""
    groups: dict[str, list[np.ndarray]] = {"sciany": [], "podzialy": [], "drzwi": [], "inne": []}
    for name, segs in venue.segments.items():
        if not len(segs):
            continue
        key = ("sciany" if name in walls else "podzialy" if name in partitions
               else "drzwi" if name.upper().startswith(_DOOR_LAYERS) else "inne")
        groups[key].append(np.asarray(segs, dtype=float)[:, :, :2].reshape(-1, 4))
    budget, cut, lines = MAX_LINE_SEGMENTS, False, {}
    for key in ("sciany", "podzialy", "drzwi", "inne"):
        arr = np.concatenate(groups[key]) if groups[key] else np.zeros((0, 4))
        if len(arr) > budget:
            arr, cut = arr[:budget], True
        budget -= len(arr)
        lines[key] = [round(float(v), 3) for v in arr.reshape(-1)]
    lo, hi = venue.bounds(scene=False)
    return {"format": LINES_FORMAT, "version": 1, "zakres": [round(float(v), 3) for v in (*lo, *hi)],
            "linie": lines, "uciete": cut}


def _area(points) -> float:
    pts = np.asarray(points, dtype=float)
    x, y = pts[:, 0], pts[:, 1]
    return float(abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2)


def render_plan(venue, obj: dict | None, path: Path, *, title: str) -> None:
    """Podgląd rzutu z góry: ściany, ściany przesuwne (kreskowane), reszta cienko, nazwy i pola części sal."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection

    walls = set(venue.wall_layers() + venue.column_layers())
    fig, ax = plt.subplots(figsize=(16, 10), dpi=110, facecolor=PREVIEW_BACKGROUND)
    ax.set_facecolor(PREVIEW_BACKGROUND)
    ax.set_aspect("equal")
    for name, segs in venue.segments.items():
        lines = segs[:, :, :2]
        if name in walls:
            style = {"colors": "#2b2d42", "linewidths": 2.2, "zorder": 3}
        elif name.upper().startswith(PARTITION_PREFIX):
            style = {"colors": "#e07b00", "linewidths": 1.8, "linestyles": "--", "zorder": 2}
        else:
            style = {"colors": "#9a9a9a", "linewidths": 0.6, "zorder": 1}
        ax.add_collection(LineCollection(lines, **style))
    for name, part in ((obj or {}).get("parts") or {}).items():
        pts = np.asarray(part["area"], dtype=float)
        ax.fill(pts[:, 0], pts[:, 1], color="#d3bb73", alpha=0.08, zorder=0)
        height = ", wys. " + f"{part['height_m']:g}".replace(".", ",") + " m" if part.get("height_m") else ""
        ax.text(pts[:, 0].mean(), pts[:, 1].mean(), f"{name}\n{_area(pts):.0f} m²{height}",
                ha="center", va="center", fontsize=10, color="#444444", zorder=4)
    lo, hi = venue.bounds(scene=False)
    span = max(hi - lo)
    ax.set_xlim(lo[0] - 0.04 * span, hi[0] + 0.04 * span)
    ax.set_ylim(lo[1] - 0.08 * span, hi[1] + 0.04 * span)
    bar = 10.0 if span > 30 else 5.0 if span > 12 else 1.0
    x0, y0 = lo[0], lo[1] - 0.05 * span
    ax.plot([x0, x0 + bar], [y0, y0], color="#2b2d42", lw=3, solid_capstyle="butt")
    ax.text(x0 + bar / 2, y0 - 0.015 * span, f"{bar:g} m", ha="center", va="top", fontsize=9)
    size = hi - lo
    ax.set_title(f"{title} — {size[0]:.2f} × {size[1]:.2f} m".replace(".", ","), fontsize=12)
    ax.axis("off")
    fig.savefig(path, bbox_inches="tight", facecolor=PREVIEW_BACKGROUND)
    plt.close(fig)


def process_plan(src: str | Path, out_dir: str | Path, name: str, *, units: str | None = None,
                 scale: float | None = None) -> dict:
    """Rzut obiektu: podsumowanie, części sal (``CZESCI_SAL``) i ściany przesuwne, podgląd PNG, DXF (gdy zamieniany)."""
    src = Path(src)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    with tempfile.TemporaryDirectory(prefix="mavinci-plan-") as tmp:
        dxf, venue, notes = plan_to_dxf(src, Path(tmp), units=units, scale=scale)
        if dxf != src:
            shutil.copyfile(dxf, out / f"{name}.dxf")
            files["dxf"] = f"{name}.dxf"
        obj, warnings = None, list(notes) + list(venue.warnings)
        try:
            obj = load_object(dxf, units=units)
        except ValueError as exc:
            if "CZESCI_SAL" not in str(exc) or "nie ma części" not in str(exc):
                warnings.append(f"Części sal: {exc}")
        render_plan(venue, obj, out / f"{name}_podglad.png", title=src.stem)
        passages, partition_lines = plan_passages(dxf, venue, obj)
        side = Path(dxf).with_suffix(".matryca.json")
        matrix = json.loads(side.read_text(encoding="utf-8")) if side.is_file() else None
        walls = list((obj or {}).get("walls") or venue.wall_layers() + venue.column_layers())
        lines = plan_lines(venue, walls, (obj or {}).get("partitions") or {})
        (out / f"{name}_linie.json").write_text(json.dumps(lines, separators=(",", ":")), encoding="utf-8")
    files["podglad"] = f"{name}_podglad.png"
    files["linie"] = f"{name}_linie.json"
    parts = [{"nazwa": n, "wysokosc_m": p.get("height_m"), "pole_m2": round(_area(p["area"]), 2), "obrys": p["area"]}
             for n, p in ((obj or {}).get("parts") or {}).items()]
    report = {
        "zrodlo": src.name,
        "format": src.suffix.lower().lstrip("."),
        "sala": venue.summary(),
        "czesci": parts,
        "sciany_przesuwne": (obj or {}).get("partitions") or {},
        "podzialy_odcinki": partition_lines,
        "przejscia": passages,
        "sciany": (obj or {}).get("walls") or venue.wall_layers() + venue.column_layers(),
        "ostrzezenia": warnings,
        "pliki": files,
    }
    if matrix:
        report["matryca"] = {k: matrix[k] for k in ("nazwa", "skala_cm_na_pt", "wymiary_w_osiach", "wspolrzedne_z_wymiarow",
                                                    "wspolrzedne_ze_skali", "uwagi")}
        report["drzwi"] = matrix.get("drzwi") or []
    (out / f"{name}_raport.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report
