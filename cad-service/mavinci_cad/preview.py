"""Rzut z góry (PNG) — szybki podgląd rozstawienia.

Rysunek: scena na górze, widownia w dół. Oś X sceny biegnie w dół kartki,
oś Y w prawo (patrząc z widowni na scenę).
"""

from __future__ import annotations

import math
import re
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.collections import LineCollection, PatchCollection  # noqa: E402
from matplotlib.patches import Circle, FancyArrowPatch, Polygon, Rectangle  # noqa: E402

from .geometry import Geometry, Part  # noqa: E402
from .layout import RectTable, RoundTable, rect_table_chairs, round_table_chairs  # noqa: E402
from .scene import Scene, item_matrix  # noqa: E402

LAYER_STYLE = {
    "Scena": ("#3a3a3c", 0.85),
    "Ekran LED": ("#1d3557", 1.0),
    "Konstrukcje": ("#8d99ae", 0.9),
    "Oświetlenie": ("#e9c46a", 1.0),
    "Nagłośnienie": ("#d62828", 1.0),
    "Meble": ("#f1faee", 1.0),
    "Parkiet": ("#bde0fe", 0.6),
    "Efekty i dodatki": ("#6c757d", 0.9),
}


def _paper(points: np.ndarray) -> np.ndarray:
    pts = np.asarray(points, dtype=float).reshape(-1, points.shape[-1])
    return np.stack([pts[:, 1], -pts[:, 0]], axis=1)


def _footprint(part: Part, geo: Geometry) -> np.ndarray:
    lo, hi = geo.mesh(part.geom_key).bounds
    corners = np.array([[lo[0], lo[1], 0, 1], [hi[0], lo[1], 0, 1], [hi[0], hi[1], 0, 1], [lo[0], hi[1], 0, 1]])
    return _paper((part.matrix @ corners.T).T[:, :3])


def speaker_labels(points: list[tuple[float, float, str]], join_m: float = 0.9) -> list[tuple[float, float, str]]:
    """Podpisy głośników na rzucie: sąsiednie (np. rząd subów) jednym podpisem — „SUB 1–6” zamiast nakładek."""
    groups: list[list[tuple[int, float, float, str]]] = []
    for k, (u, v, name) in enumerate(points):
        near = [g for g in groups if any(math.hypot(u - q[1], v - q[2]) < join_m for q in g)]
        merged = [(k, u, v, name)]
        for g in near:
            merged += g
            groups.remove(g)
        groups.append(merged)
    groups.sort(key=lambda g: min(q[0] for q in g))
    out = []
    for g in groups:
        g.sort()  # kolejność jak w scenie
        names = list(dict.fromkeys(q[3] for q in g))
        found = [re.fullmatch(r"(.*?)(\d+)", n) for n in names]
        if len(names) > 2 and all(found) and len({f.group(1) for f in found}) == 1:
            nums = sorted(int(f.group(2)) for f in found)
            if nums == list(range(nums[0], nums[-1] + 1)):
                names = [f"{found[0].group(1)}{nums[0]}–{nums[-1]}"]
        out.append((sum(q[1] for q in g) / len(g), sum(q[2] for q in g) / len(g), " + ".join(names)))
    return out


def render_top_view(scene: Scene, parts: list[Part], geo: Geometry, venue_segments: dict | None,
                    wall_layers: list[str], path: str | Path, *, title: str, footer: str | None = None) -> None:
    fig, ax = plt.subplots(figsize=(14, 18), dpi=110)
    ax.set_aspect("equal")
    ax.set_facecolor("#fbfbf8")

    if venue_segments:
        for name, segs in venue_segments.items():
            wall = name in wall_layers
            lines = [_paper(s[:, :3]) for s in segs]
            ax.add_collection(LineCollection(lines, colors="#2b2d42" if wall else "#9a9a9a",
                                             linewidths=1.6 if wall else 0.6, zorder=1))

    patches, colors = [], []
    seats = 0
    for part in parts:
        item = part.item
        style = LAYER_STYLE.get(part.layer, ("#adb5bd", 1.0))
        if part.outline == "circle_table":
            t = RoundTable(**{k: v for k, v in item.params.items() if k in RoundTable.__dataclass_fields__})
            c = _paper(part.matrix[:3, 3][None, :])[0]
            ax.add_patch(Circle(c, t.diameter / 2, facecolor="white", edgecolor="#495057", lw=0.8, zorder=4))
            for ch in round_table_chairs(t):
                _chair(ax, part.matrix @ item_matrix(ch.x, ch.y, 0, ch.rz), t.chair_size)
            seats += t.seats
            ax.text(c[0], c[1], str(item.params.get("number", "")), ha="center", va="center", fontsize=9,
                    color="#212529", zorder=6)
            continue
        if part.outline == "rect_table":
            t = RectTable(**{k: v for k, v in item.params.items() if k in RectTable.__dataclass_fields__})
            corners = np.array([[-t.width / 2, -t.length / 2, 0, 1], [t.width / 2, -t.length / 2, 0, 1],
                                [t.width / 2, t.length / 2, 0, 1], [-t.width / 2, t.length / 2, 0, 1]])
            ax.add_patch(Polygon(_paper((part.matrix @ corners.T).T[:, :3]), closed=True, facecolor="white",
                                 edgecolor="#495057", lw=0.8, zorder=4))
            chairs = rect_table_chairs(t)
            for ch in chairs:
                _chair(ax, part.matrix @ item_matrix(ch.x, ch.y, 0, ch.rz), t.chair_size)
            seats += len(chairs)
            continue
        if part.outline == "none" and part.layer != "Scena":
            continue
        if part.mvr_class == "Fixture":
            c = _paper(part.matrix[:3, 3][None, :])[0]
            ax.add_patch(Circle(c, 0.16, facecolor=style[0], edgecolor="#6c4f00", lw=0.8, zorder=7))
            continue
        if part.outline == "none":
            continue
        patches.append(Polygon(_footprint(part, geo), closed=True))
        colors.append(style)

    if patches:
        ax.add_collection(PatchCollection(patches, facecolors=[c for c, _ in colors], edgecolors="#212529",
                                          linewidths=0.4, zorder=3))

    points: list[tuple[float, float, str]] = []
    for item in scene.by_kind("speaker"):
        m = item.matrix()
        p0 = _paper((m @ np.array([[0, 0, 0, 1.0]]).T).T[:, :3])[0]
        p1 = _paper((m @ np.array([[1.6, 0, 0, 1.0]]).T).T[:, :3])[0]
        ax.add_patch(FancyArrowPatch(p0, p1, arrowstyle="-|>", mutation_scale=12, color="#d62828", lw=1.4, zorder=8))
        points.append((float(p0[0]), float(p0[1]), item.params.get("mapp_name", item.name)))
    for u, v, text in speaker_labels(points):
        side = 1 if u >= 0 else -1
        ax.text(u + side * 0.55, v, text, fontsize=7.5, color="#9d0208", va="center",
                ha="left" if side > 0 else "right", zorder=10,
                bbox={"facecolor": "white", "edgecolor": "none", "alpha": 0.85, "pad": 1.0})

    for item in scene.by_kind("dance_floor"):
        c = _paper(np.array([[item.x + item.params["length"] / 2, item.y, 0]]))[0]
        ax.text(c[0], c[1], "PARKIET", ha="center", va="center", fontsize=11, color="#1d3557", zorder=5)

    # Punkt 0 i osie MAPP 3D.
    ax.add_patch(FancyArrowPatch((0, 0), (0, -1.5), arrowstyle="-|>", mutation_scale=12, color="#0077b6", lw=1.6, zorder=9))
    ax.add_patch(FancyArrowPatch((0, 0), (1.2, 0), arrowstyle="-|>", mutation_scale=12, color="#2a9d8f", lw=1.6, zorder=9))
    ax.text(0.15, -1.6, "+X", color="#0077b6", fontsize=9, zorder=9)
    ax.text(1.2, -0.3, "+Y", color="#2a9d8f", fontsize=9, va="top", zorder=9)
    ax.text(-0.25, -0.35, "0,0 (MAPP 3D)", color="#0077b6", fontsize=8, ha="right", va="top", zorder=10,
            bbox={"facecolor": "white", "edgecolor": "none", "alpha": 0.85, "pad": 1.0})

    ax.autoscale_view()
    x0, x1 = ax.get_xlim()
    y0, y1 = ax.get_ylim()
    pad = 1.0
    ax.set_xlim(x0 - pad, x1 + pad)
    ax.set_ylim(y0 - pad - 2.2, y1 + pad)
    sx, sy = x0, y0 - 0.9
    ax.add_patch(Rectangle((sx, sy), 5.0, 0.12, color="#212529", zorder=9))
    for k in range(6):
        ax.plot([sx + k, sx + k], [sy, sy + 0.3], color="#212529", lw=0.8, zorder=9)
    ax.text(sx + 2.5, sy - 0.45, "5 m", ha="center", fontsize=9)
    ax.set_title(title, fontsize=15, loc="left", pad=14)
    if footer:
        ax.text(x0, y0 - pad - 2.0, footer, ha="left", va="bottom", fontsize=8.5, color="#495057")
    if seats:
        ax.text(x0 - pad + 0.2, y1 + pad - 0.4, f"Miejsca przy stołach: {seats}", fontsize=11, va="top",
                color="#212529", bbox={"facecolor": "white", "edgecolor": "#ced4da"})
    handles = [Rectangle((0, 0), 1, 1, facecolor=c, edgecolor="#212529", lw=0.4, label=n)
               for n, (c, _) in LAYER_STYLE.items() if n not in ("Meble",)]
    ax.legend(handles=handles, loc="lower right", fontsize=8.5, framealpha=0.95)
    ax.set_xticks([])
    ax.set_yticks([])
    for spine in ax.spines.values():
        spine.set_visible(False)
    fig.tight_layout()
    fig.savefig(str(path))
    plt.close(fig)


def _chair(ax, matrix: np.ndarray, size: float) -> None:
    h = size / 2
    corners = np.array([[-h, -h, 0, 1], [h, -h, 0, 1], [h, h, 0, 1], [-h, h, 0, 1]])
    ax.add_patch(Polygon(_paper((matrix @ corners.T).T[:, :3]), closed=True, facecolor="#c9a96e",
                         edgecolor="#7f5539", lw=0.4, zorder=5))
    back = np.array([[-h, -h, 0, 1], [-h + 0.06, -h, 0, 1], [-h + 0.06, h, 0, 1], [-h, h, 0, 1]])
    ax.add_patch(Polygon(_paper((matrix @ back.T).T[:, :3]), closed=True, facecolor="#7f5539", lw=0, zorder=5))
