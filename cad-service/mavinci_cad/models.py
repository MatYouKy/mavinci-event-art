"""Modele 3D sprzętu: plik od producenta → model dopasowany do wymiarów z karty CRM.

Wejście: GLB / glTF, OBJ (z MTL i teksturami), STL, PLY, 3MF, OFF, 3DXML — albo ZIP z takim plikiem
i jego teksturami (np. OBJ + MTL + PNG). Programy z własnym formatem (SketchUp, Revit, Archicad,
3ds Max, Rhino) eksportują do jednego z nich.

Wynik w układzie glTF: **metry, Y w górę, przód urządzenia w stronę +Z, początek na środku podstawy**:

* ``.glb`` — dla przeglądarki (three.js), Capture (MVR) i edytora;
* ``.usdz`` — dla Apple: Quick Look na Macu, AR Quick Look na iPhonie, RealityKit;
* ``_podglad.png`` — obraz do karty sprzętu;
* raport — jednostki, oś pionowa, wymiary modelu i karty, różnica, ostrzeżenia.

Jednostki i ułożenie: producenci zapisują modele w mm, cm, m albo calach, z osią Z albo Y w górę.
Gdy karta ma wymiary (szerokość, głębokość, wysokość w metrach), wybierana jest jednostka i ułożenie,
przy których wymiary modelu najlepiej zgadzają się z kartą. Przodu (+Z czy −Z) z wymiarów nie da się
odczytać — ``rotation_deg`` obraca model wokół osi pionowej (np. 180°).
"""

from __future__ import annotations

import io
import json
import math
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

import numpy as np
import trimesh

from trimesh.visual.material import PBRMaterial, SimpleMaterial

from .usdz import UsdMaterial, UsdMesh, check_usdz, write_usdz

MODEL_FORMATS = {".glb", ".gltf", ".obj", ".stl", ".ply", ".3mf", ".off", ".3dxml"}
# Zdjęcie przodu sprzętu (edytor urządzenia): bryła z wymiarów karty, zdjęcie na przedniej ścianie.
PHOTO_FORMATS = {".jpg", ".jpeg", ".png", ".webp"}
PHOTO_BODY = (38, 38, 42, 255)
UNITS = {"m": 1.0, "cm": 0.01, "mm": 0.001, "in": 0.0254, "ft": 0.3048}
UNIT_NAMES = {"m": "metry", "cm": "centymetry", "mm": "milimetry", "in": "cale", "ft": "stopy"}
DEFAULT_UP = {".glb": 1, ".gltf": 1, ".obj": 1, ".stl": 2, ".ply": 2, ".3mf": 2, ".off": 2, ".3dxml": 2}
MAX_TRIANGLES = 500_000
WARN_TRIANGLES = 150_000
MAX_ZIP_FILES = 400
MAX_ZIP_BYTES = 1024 * 1024 * 1024
MAX_TEXTURE_PX = 2048  # tekstury w wyniku (GLB, USDZ) — więcej nie widać w wizualizacji, a pliki rosną
FIT_OK = 0.05  # 5% — wymiary modelu zgodne z kartą
AXES = "XYZ"
PREVIEW_BACKGROUND = "#eceef2"


@dataclass
class Fit:
    unit: str
    scale: float
    up_axis: int  # oś pliku, która staje się pionem
    matrix: np.ndarray  # 4×4: plik → wynik (bez przesunięcia)
    error: float | None  # największa względna różnica wymiarów z kartą


def _safe_extract(path: Path, workdir: Path) -> Path:
    """Rozpakowuje ZIP z modelem (bez ścieżek wychodzących poza katalog, z limitami) i zwraca główny plik."""
    with zipfile.ZipFile(path) as zf:
        infos = [i for i in zf.infolist() if not i.is_dir()]
        if len(infos) > MAX_ZIP_FILES:
            raise ValueError(f"Archiwum ma za dużo plików ({len(infos)}, limit {MAX_ZIP_FILES}).")
        if sum(i.file_size for i in infos) > MAX_ZIP_BYTES:
            raise ValueError("Archiwum po rozpakowaniu jest za duże (limit 1 GB).")
        for info in infos:
            name = PurePosixPath(info.filename.replace("\\", "/"))
            if name.is_absolute() or ".." in name.parts or not name.parts:
                raise ValueError(f"Niedozwolona ścieżka w archiwum: {info.filename}")
            if name.parts[0] == "__MACOSX" or name.name.startswith("._"):
                continue
            target = workdir.joinpath(*name.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, open(target, "wb") as dst:
                dst.write(src.read())
    found = sorted(p for p in workdir.rglob("*") if p.is_file() and p.suffix.lower() in MODEL_FORMATS)
    if not found:
        raise ValueError("W archiwum nie ma modelu 3D (" + ", ".join(sorted(MODEL_FORMATS)) + ").")
    if len(found) > 1:
        # Kilka plików: bierzemy jeden, ale tylko gdy reszta to inne formaty tego samego modelu.
        stems = {p.stem.lower() for p in found}
        if len(stems) > 1:
            raise ValueError("W archiwum jest kilka modeli: " + ", ".join(p.name for p in found[:6]) + ".")
        order = [".glb", ".gltf", ".obj", ".3mf", ".ply", ".stl", ".off", ".3dxml"]
        found.sort(key=lambda p: order.index(p.suffix.lower()))
    return found[0]


def load_model(path: str | Path) -> tuple[trimesh.Scene, str, list[str]]:
    """Wczytuje model jako scenę trimesh. Zwraca też format pliku i ostrzeżenia."""
    path = Path(path)
    ext = path.suffix.lower()
    warnings: list[str] = []
    with tempfile.TemporaryDirectory(prefix="mavinci-model-") as tmp:
        main = path
        if ext == ".zip":
            main = _safe_extract(path, Path(tmp))
            ext = main.suffix.lower()
        elif ext not in MODEL_FORMATS:
            raise ValueError(f"Nieobsługiwany format {ext or '(brak)'}. Obsługiwane: "
                             + ", ".join(sorted(MODEL_FORMATS)) + " i ZIP z modelem i teksturami. "
                             "Z SketchUp, Revit, Archicad, 3ds Max czy Rhino wyeksportuj model do glTF, OBJ albo STL.")
        try:
            scene = trimesh.load(str(main), force="scene")
        except Exception as exc:  # noqa: BLE001 - plik od producenta może być uszkodzony na wiele sposobów
            raise ValueError(f"Nie udało się odczytać modelu {main.name}: {exc}") from exc
        # Tekstury w pamięci — katalog tymczasowy zaraz zniknie.
        for geom in scene.geometry.values():
            visual = getattr(geom, "visual", None)
            mat = getattr(visual, "material", None)
            for attr in ("image", "baseColorTexture"):
                img = getattr(mat, attr, None)
                if img is not None:
                    img.load()
            if isinstance(mat, SimpleMaterial) and mat.image is not None:
                # OBJ: tekstura zastępuje kolor Kd (tak pokazują programy 3D) — w glTF kolor mnoży teksturę.
                visual.material = mat = PBRMaterial(name=mat.name, baseColorTexture=mat.image,
                                                    baseColorFactor=[255, 255, 255, 255], metallicFactor=0.0,
                                                    roughnessFactor=0.6, doubleSided=True)
            if isinstance(mat, PBRMaterial):
                for attr in ("baseColorTexture", "normalTexture", "metallicRoughnessTexture", "emissiveTexture",
                             "occlusionTexture"):
                    img = getattr(mat, attr, None)
                    if img is not None and max(img.size) > MAX_TEXTURE_PX:
                        small = img.copy()
                        small.thumbnail((MAX_TEXTURE_PX, MAX_TEXTURE_PX))
                        setattr(mat, attr, small)
    meshes = [g for g in scene.geometry.values() if isinstance(g, trimesh.Trimesh) and len(g.faces)]
    if not meshes:
        raise ValueError("Model nie ma żadnych ścian (same linie albo punkty).")
    dropped = len(scene.geometry) - len(meshes)
    if dropped:
        warnings.append(f"Pominięto {dropped} elementów bez ścian (linie, punkty).")
    triangles = sum(len(g.faces) for g in meshes)
    if triangles > MAX_TRIANGLES:
        raise ValueError(f"Model ma {triangles:,} trójkątów (limit {MAX_TRIANGLES:,}).".replace(",", " ")
                         + " Uprość go w programie 3D (np. Blender → Decimate).")
    if triangles > WARN_TRIANGLES:
        warnings.append(f"Model ma {triangles:,} trójkątów — scena z wieloma takimi urządzeniami będzie wolna.".replace(",", " "))
    return scene, ext, warnings


def _candidates(up: int | None) -> list[tuple[int, int, int]]:
    """Ułożenia: (oś pliku → szerokość X, → wysokość Y, → głębokość Z)."""
    out = []
    for ix in range(3):
        for iy in range(3):
            for iz in range(3):
                if len({ix, iy, iz}) == 3 and (up is None or iy == up):
                    out.append((ix, iy, iz))
    return out


def _rotation(perm: tuple[int, int, int]) -> np.ndarray:
    """Obrót (bez odbicia): wynik X ← oś ix, Y ← oś iy (w górę), Z ← ±oś iz."""
    ix, iy, iz = perm
    m = np.zeros((3, 3))
    m[0, ix], m[1, iy], m[2, iz] = 1.0, 1.0, 1.0
    if np.linalg.det(m) < 0:
        m[2, iz] = -1.0
    out = np.eye(4)
    out[:3, :3] = m
    return out


def fit_model(extents: np.ndarray, ext: str, dims_m: tuple[float, float, float] | None, *,
              unit: str | None = None, up: str | None = None) -> Fit:
    """Jednostka i ułożenie. ``dims_m`` — (szerokość, głębokość, wysokość) z karty, w metrach."""
    if unit is not None and unit not in UNITS:
        raise ValueError(f"Nieznana jednostka {unit!r}. Dozwolone: {', '.join(UNITS)}.")
    up_axis = None if up is None else "XYZ".index(up.upper())
    default_up = DEFAULT_UP.get(ext, 1)
    units = [unit] if unit else list(UNITS)
    if dims_m is not None and all(v and v > 0 for v in dims_m):
        w, d, h = (float(v) for v in dims_m)
        best = None
        for perm in _candidates(up_axis):
            for name in units:
                k = UNITS[name]
                size = (extents[perm[0]] * k, extents[perm[1]] * k, extents[perm[2]] * k)
                err = max(abs(size[0] / w - 1), abs(size[1] / h - 1), abs(size[2] / d - 1))
                # Przy równych wynikach: oś pionowa typowa dla formatu, potem kolejność jednostek.
                rank = (round(err, 2), perm[1] != default_up, list(UNITS).index(name), perm)
                if best is None or rank < best[0]:
                    best = (rank, perm, name, err)
        _, perm, name, err = best
        return Fit(name, UNITS[name], perm[1], _rotation(perm), err)
    # Bez wymiarów na karcie: jednostka podana albo zgadywana z wielkości, oś pionowa jak w formacie.
    iy = up_axis if up_axis is not None else default_up
    if unit is None:
        biggest = float(max(extents))
        unit = "m" if ext in (".glb", ".gltf") or biggest <= 10 else ("cm" if biggest <= 300 else "mm")
    perm = (0, 1, 2) if iy == 1 else ((0, 2, 1) if iy == 2 else (1, 0, 2))
    return Fit(unit, UNITS[unit], iy, _rotation(perm), None)


def normalize(scene: trimesh.Scene, fit: Fit, rotation_deg: float = 0.0) -> trimesh.Scene:
    """Skala, ułożenie, obrót wokół pionu i przesunięcie: początek na środku podstawy."""
    out = scene.copy()
    m = fit.matrix.copy()
    m[:3, :3] *= fit.scale
    out.apply_transform(m)
    if rotation_deg:
        out.apply_transform(trimesh.transformations.rotation_matrix(math.radians(rotation_deg), [0, 1, 0]))
    lo, hi = out.bounds
    out.apply_transform(trimesh.transformations.translation_matrix([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2]))
    return out


def _material(geom: trimesh.Trimesh) -> tuple[UsdMaterial, np.ndarray | None]:
    visual = geom.visual
    if isinstance(visual, trimesh.visual.TextureVisuals):
        mat = visual.material
        if not isinstance(mat, PBRMaterial) and hasattr(mat, "to_pbr"):
            mat = mat.to_pbr()
        factor = np.asarray(mat.baseColorFactor if mat.baseColorFactor is not None else [255, 255, 255, 255],
                            dtype=float).reshape(-1)
        if factor.max() > 1.0:
            factor = factor / 255.0
        if len(factor) == 3:
            factor = np.append(factor, 1.0)
        png, alpha = None, False
        image = mat.baseColorTexture
        uv = visual.uv if visual.uv is not None and len(visual.uv) == len(geom.vertices) else None
        if image is not None and uv is not None:
            img = image.copy()
            if max(img.size) > MAX_TEXTURE_PX:
                img.thumbnail((MAX_TEXTURE_PX, MAX_TEXTURE_PX))
            alpha = img.mode in ("RGBA", "LA") and (mat.alphaMode or "OPAQUE") != "OPAQUE"
            img = img.convert("RGBA" if alpha else "RGB")
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            png = buf.getvalue()
        return UsdMaterial(color=tuple(float(c) for c in factor[:3]), opacity=float(factor[3]),
                           metallic=float(mat.metallicFactor if mat.metallicFactor is not None else 0.0),
                           roughness=float(mat.roughnessFactor if mat.roughnessFactor is not None else 0.6),
                           texture_png=png, texture_alpha=alpha), (uv if png else None)
    if getattr(visual, "kind", None) in ("face", "vertex"):  # kolory ścian albo wierzchołków (np. PLY)
        avg = np.asarray(visual.face_colors, dtype=float).mean(axis=0) / 255.0
        return UsdMaterial(color=tuple(float(c) for c in avg[:3]), opacity=float(avg[3])), None
    return UsdMaterial(), None


def scene_meshes(scene: trimesh.Scene) -> list[tuple[str, trimesh.Trimesh]]:
    """Siatki sceny w układzie świata (z przekształceniami węzłów)."""
    out = []
    for node in scene.graph.nodes_geometry:
        matrix, name = scene.graph[node]
        geom = scene.geometry[name]
        if isinstance(geom, trimesh.Trimesh) and len(geom.faces):
            mesh = geom.copy()
            mesh.apply_transform(matrix)
            out.append((str(node), mesh))
    return out


def _color_groups(mesh: trimesh.Trimesh) -> list[tuple[np.ndarray, np.ndarray]] | None:
    """Siatka z kolorami ścian (model z karty sprzętu po ``device_mesh``, kompozycja dekoracji z CRM): ściany według koloru
    (RGBA 0–255, indeksy ścian); ``None`` — jeden kolor albo kolor z materiału."""
    if isinstance(mesh.visual, trimesh.visual.TextureVisuals) or getattr(mesh.visual, "kind", None) not in ("face", "vertex"):
        return None
    colors = np.asarray(mesh.visual.face_colors, dtype=np.uint8)
    unique, inverse = np.unique(colors, axis=0, return_inverse=True)
    if len(unique) < 2:
        return None
    inverse = inverse.reshape(-1)
    return [(unique[i], np.flatnonzero(inverse == i)) for i in range(len(unique))]


def to_usdz(scene: trimesh.Scene) -> bytes:
    meshes = []
    for name, mesh in scene_meshes(scene):
        groups = _color_groups(mesh)
        if groups:
            # Kilka kolorów ścian (np. złoty wazon i białe pióra): osobna siatka z materiałem na każdy kolor.
            for k, (rgba, faces) in enumerate(groups):
                part = mesh.submesh([faces], append=True)
                material = UsdMaterial(color=tuple(float(c) / 255.0 for c in rgba[:3]), opacity=float(rgba[3]) / 255.0)
                meshes.append(UsdMesh(name=f"{name} {k + 1}", points=np.asarray(part.vertices, dtype=float),
                                      faces=np.asarray(part.faces), normals=np.asarray(part.vertex_normals, dtype=float),
                                      uv=None, material=material))
            continue
        mat, uv = _material(mesh)
        meshes.append(UsdMesh(name=name, points=np.asarray(mesh.vertices, dtype=float),
                              faces=np.asarray(mesh.faces), normals=np.asarray(mesh.vertex_normals, dtype=float),
                              uv=None if uv is None else np.asarray(uv, dtype=float), material=mat))
    return write_usdz(meshes)


def _face_colors(mesh: trimesh.Trimesh) -> np.ndarray:
    """Kolor ścian do podglądu: z tekstury w środku UV ściany, z koloru materiału albo kolorów ścian."""
    n = len(mesh.faces)
    if _color_groups(mesh):
        return np.asarray(mesh.visual.face_colors, dtype=float) / 255.0
    mat, uv = _material(mesh)
    base = np.tile(np.array([*mat.color, 1.0]), (n, 1))
    if mat.texture_png is not None and uv is not None:
        from PIL import Image

        img = np.asarray(Image.open(io.BytesIO(mat.texture_png)).convert("RGB"), dtype=float) / 255.0
        center = np.asarray(uv)[mesh.faces].mean(axis=1) % 1.0
        px = np.clip((center[:, 0] * (img.shape[1] - 1)).astype(int), 0, img.shape[1] - 1)
        py = np.clip(((1.0 - center[:, 1]) * (img.shape[0] - 1)).astype(int), 0, img.shape[0] - 1)
        base[:, :3] = img[py, px]  # jak w USDZ: tekstura zastępuje kolor
    return base


# Trójkąty o ramce do tylu pikseli rysowane razem (szybciej przy drobnych częściach, ten sam obraz).
SMALL_PX = 4


def render_preview(scene: trimesh.Scene, path: str | Path, *, size_px: int = 800, supersample: int | None = None,
                   azimuth_deg: float = 35.0, elevation_deg: float = 20.0, width_px: int | None = None) -> None:
    """Podgląd 3/4 z przodu (przód modelu = +Z): rzut prostokątny, bufor głębokości, cieniowanie płaskie,
    jasne tło (sprzęt bywa czarny). Rysuje własny prosty rasteryzator — bez OpenGL na serwerze."""
    from PIL import Image

    az, el = math.radians(azimuth_deg), math.radians(elevation_deg)
    view = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)])  # do widza
    right = np.cross([0.0, 1.0, 0.0], view)
    right /= np.linalg.norm(right)
    up = np.cross(view, right)
    light = np.array([0.35, 0.85, 0.55])
    light /= np.linalg.norm(light)
    tris, cols = [], []
    # Ta sama bryła w wielu węzłach (krzesła, nakrycia stołów, skrzynie): trójkąty, normalne i kolory liczone raz na bryłę.
    local: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
    for node in scene.graph.nodes_geometry:
        matrix, name = scene.graph[node]
        geom = scene.geometry[name]
        if not isinstance(geom, trimesh.Trimesh) or not len(geom.faces):
            continue
        if name not in local:
            local[name] = (np.asarray(geom.triangles), np.asarray(geom.face_normals), _face_colors(geom)[:, :3])
        triangles, normals, base = local[name]
        rot = np.asarray(matrix, dtype=float)[:3, :3]
        normals = normals @ rot.T
        normals = normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
        normals = np.where((normals @ view)[:, None] < 0, -normals, normals)  # ściany dwustronne
        shade = 0.38 + 0.62 * np.clip(normals @ light, 0, 1)
        tris.append(triangles @ rot.T + np.asarray(matrix, dtype=float)[:3, 3])
        cols.append(np.clip(base * shade[:, None], 0, 1))
    tri = np.concatenate(tris)
    col = np.concatenate(cols)
    if supersample is None:  # duże modele: bez wygładzania krawędzi, żeby podgląd liczył się kilka sekund
        supersample = 2 if len(tri) <= 200_000 else 1
    pts = tri.reshape(-1, 3)
    sx, sy, depth = pts @ right, pts @ up, pts @ view
    n = size_px * supersample
    nw = (width_px or size_px) * supersample
    lo_x, hi_x, lo_y, hi_y = sx.min(), sx.max(), sy.min(), sy.max()
    scale = 0.84 * min(nw / max(hi_x - lo_x, 1e-9), n / max(hi_y - lo_y, 1e-9))  # kwadrat: jak dotąd
    px = (sx - (lo_x + hi_x) / 2) * scale + nw / 2
    py = n / 2 - (sy - (lo_y + hi_y) / 2) * scale
    px, py, depth = px.reshape(-1, 3), py.reshape(-1, 3), depth.reshape(-1, 3)
    bg = np.array([int(PREVIEW_BACKGROUND[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    image = np.tile(bg, (n, nw, 1))
    zbuf = np.full((n, nw), -np.inf)
    # Ramki trójkątów w pikselach (jak `int()` — obcięcie do zera). Małe trójkąty (ramka do 4 × 4 px: sztućce, kulki podstawek,
    # dalekie skrzynie) liczone razem, pozostałe po kolei — ten sam test środka piksela i głębi (bliższy wygrywa).
    area_all = (px[:, 1] - px[:, 0]) * (py[:, 2] - py[:, 0]) - (px[:, 2] - px[:, 0]) * (py[:, 1] - py[:, 0])
    bx0 = np.maximum(px.min(axis=1).astype(np.int64), 0)
    bx1 = np.minimum(px.max(axis=1).astype(np.int64) + 1, nw)
    by0 = np.maximum(py.min(axis=1).astype(np.int64), 0)
    by1 = np.minimum(py.max(axis=1).astype(np.int64) + 1, n)
    valid = (np.abs(area_all) >= 1e-12) & (bx0 < bx1) & (by0 < by1)
    single = valid & (bx1 - bx0 <= SMALL_PX) & (by1 - by0 <= SMALL_PX)
    for k in np.nonzero(valid & ~single)[0]:
        x0, x1, x2 = px[k]
        y0, y1, y2 = py[k]
        area = area_all[k]
        ix0, ix1, iy0, iy1 = bx0[k], bx1[k], by0[k], by1[k]
        gx, gy = np.meshgrid(np.arange(ix0, ix1) + 0.5, np.arange(iy0, iy1) + 0.5)
        w0 = ((x1 - gx) * (y2 - gy) - (x2 - gx) * (y1 - gy)) / area
        w1 = ((x2 - gx) * (y0 - gy) - (x0 - gx) * (y2 - gy)) / area
        w2 = 1.0 - w0 - w1
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        z = w0 * depth[k, 0] + w1 * depth[k, 1] + w2 * depth[k, 2]
        sub = zbuf[iy0:iy1, ix0:ix1]
        closer = inside & (z > sub)
        sub[closer] = z[closer]
        image[iy0:iy1, ix0:ix1][closer] = col[k]
    small = np.nonzero(single)[0]
    cand_k, cand_z, cand_p = [], [], []
    for dy in range(SMALL_PX):
        for dx in range(SMALL_PX):
            ks = small[(bx0[small] + dx < bx1[small]) & (by0[small] + dy < by1[small])]
            if not len(ks):
                continue
            gx, gy = bx0[ks] + dx + 0.5, by0[ks] + dy + 0.5
            x0, x1, x2 = px[ks].T
            y0, y1, y2 = py[ks].T
            w0 = ((x1 - gx) * (y2 - gy) - (x2 - gx) * (y1 - gy)) / area_all[ks]
            w1 = ((x2 - gx) * (y0 - gy) - (x0 - gx) * (y2 - gy)) / area_all[ks]
            w2 = 1.0 - w0 - w1
            inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            cand_k.append(ks[inside])
            cand_z.append((w0 * depth[ks, 0] + w1 * depth[ks, 1] + w2 * depth[ks, 2])[inside])
            cand_p.append(((by0[ks] + dy) * nw + bx0[ks] + dx)[inside])
    if cand_k:
        ks, z, pix = np.concatenate(cand_k), np.concatenate(cand_z), np.concatenate(cand_p)
        order = np.lexsort((ks, -z, pix))  # piksel, najbliższy, wcześniejszy trójkąt
        first = np.ones(len(order), dtype=bool)
        first[1:] = pix[order][1:] != pix[order][:-1]
        win = order[first]
        flat_z, flat_image = zbuf.reshape(-1), image.reshape(-1, 3)
        win = win[z[win] > flat_z[pix[win]]]
        flat_z[pix[win]] = z[win]
        flat_image[pix[win]] = col[ks[win]]
    out = Image.fromarray((image * 255).round().astype(np.uint8), "RGB")
    if supersample > 1:
        out = out.resize((width_px or size_px, size_px), Image.LANCZOS)
    out.save(path, format="PNG", optimize=True)


def photo_box(image_path: str | Path, dims_m: tuple[float, float, float]) -> trimesh.Scene:
    """Sprzęt bez modelu od producenta: prostopadłościan z wymiarów karty (szerokość, głębokość, wysokość [m]) w układzie
    glTF (Y w górę, przód +Z, podstawa w y=0), zdjęcie przodu na przedniej ścianie — przycięte do jej proporcji, bez
    rozciągania — reszta ciemna jak obudowa."""
    from PIL import Image, ImageOps

    w, d, h = (float(v) for v in dims_m)
    if min(w, d, h) <= 0:
        raise ValueError("Do bryły ze zdjęcia potrzebne są wymiary sprzętu na karcie (szerokość, głębokość, wysokość).")
    with Image.open(image_path) as raw:
        image = ImageOps.exif_transpose(raw).convert("RGB")
    ratio = w / h
    iw, ih = image.size
    if iw / ih > ratio:
        cut = int(round(ih * ratio))
        image = image.crop(((iw - cut) // 2, 0, (iw - cut) // 2 + cut, ih))
    else:
        cut = int(round(iw / ratio))
        image = image.crop((0, (ih - cut) // 2, iw, (ih - cut) // 2 + cut))
    image.thumbnail((MAX_TEXTURE_PX, MAX_TEXTURE_PX))
    body = trimesh.creation.box(extents=(w, h, d))
    body.apply_translation((0, h / 2, 0))
    body.visual.face_colors = np.tile(np.array(PHOTO_BODY, dtype=np.uint8), (len(body.faces), 1))
    z = d / 2 + min(0.002, d * 0.01)
    front = trimesh.Trimesh(
        vertices=np.array([[-w / 2, 0, z], [w / 2, 0, z], [w / 2, h, z], [-w / 2, h, z]], dtype=float),
        faces=np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    front.visual = trimesh.visual.TextureVisuals(
        uv=np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=float),
        material=trimesh.visual.material.PBRMaterial(baseColorTexture=image, metallicFactor=0.0, roughnessFactor=0.8))
    scene = trimesh.Scene()
    scene.add_geometry(body, node_name="Obudowa")
    scene.add_geometry(front, node_name="Przód — zdjęcie")
    return scene


def convert_model(src: str | Path, out_dir: str | Path, name: str, *,
                  dims_m: tuple[float, float, float] | None = None, unit: str | None = None,
                  up: str | None = None, rotation_deg: float = 0.0) -> dict:
    """Pełna zamiana: GLB, USDZ, podgląd PNG i raport (zapisany też jako JSON). Zdjęcie przodu (JPG, PNG, WebP) z wymiarami
    karty daje bryłę ze zdjęciem (`photo_box`)."""
    src = Path(src)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    if src.suffix.lower() in PHOTO_FORMATS:
        if dims_m is None or not all(v and v > 0 for v in dims_m):
            raise ValueError("Do bryły ze zdjęcia potrzebne są wymiary sprzętu na karcie (szerokość, głębokość, wysokość).")
        with tempfile.TemporaryDirectory(prefix="mavinci-photo-") as tmp:
            box = Path(tmp) / f"{src.stem}.glb"
            box.write_bytes(photo_box(src, dims_m).export(file_type="glb"))
            report = convert_model(box, out, name, dims_m=dims_m, unit="m", up="Y", rotation_deg=rotation_deg)
        report["zrodlo"] = src.name
        report["format"] = "zdjecie"
        report["zdjecie"] = True
        (out / f"{name}_raport.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return report
    scene, ext, warnings = load_model(src)
    fit = fit_model(np.asarray(scene.extents, dtype=float), ext, dims_m, unit=unit, up=up)
    model = normalize(scene, fit, rotation_deg)
    size = np.asarray(model.extents, dtype=float)
    glb = model.export(file_type="glb")
    (out / f"{name}.glb").write_bytes(glb)
    usdz = to_usdz(model)
    (out / f"{name}.usdz").write_bytes(usdz)
    render_preview(model, out / f"{name}_podglad.png")
    report = {
        "zrodlo": src.name,
        "format": ext.lstrip("."),
        "trojkaty": int(sum(len(m.faces) for _, m in scene_meshes(model))),
        "siatki": len(scene_meshes(model)),
        "tekstury": int(sum(1 for _, m in scene_meshes(model) if _material(m)[0].texture_png)),
        "jednostka": fit.unit,
        "os_pionowa_w_pliku": AXES[fit.up_axis],
        "obrot_deg": float(rotation_deg),
        "wymiary_m": {"w": round(float(size[0]), 4), "d": round(float(size[2]), 4), "h": round(float(size[1]), 4)},
        "pliki": {"glb": f"{name}.glb", "usdz": f"{name}.usdz", "podglad": f"{name}_podglad.png"},
        "rozmiar_kb": {"glb": round(len(glb) / 1024), "usdz": round(len(usdz) / 1024)},
        "usdz": check_usdz(usdz),
        "ostrzezenia": warnings,
    }
    if dims_m is not None and all(v and v > 0 for v in dims_m):
        w, d, h = dims_m
        report["wymiary_karty_m"] = {"w": w, "d": d, "h": h}
        report["roznica_proc"] = round(fit.error * 100, 1)
        if fit.error > FIT_OK:
            report["ostrzezenia"].append(
                f"Wymiary modelu ({_dims(size)}) różnią się od karty ({_dims((w, h, d))}) o {fit.error * 100:.0f}% "
                "— sprawdź jednostki modelu albo wymiary na karcie.")
    else:
        report["ostrzezenia"].append(
            f"Karta nie ma wymiarów — przyjęto jednostkę: {UNIT_NAMES[fit.unit]} i oś {AXES[fit.up_axis]} w górę.")
    (out / f"{name}_raport.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def _dims(size) -> str:
    """Szerokość × głębokość × wysokość; ``size`` w układzie wyniku (X, Y, Z)."""
    w, h, d = size
    return " × ".join(f"{v:.2f}".replace(".", ",") for v in (w, d, h)) + " m"


# --- model sprzętu w scenie ------------------------------------------------------------------------

# Model z karty (glTF: Y w górę, przód +Z, X = lewa strona urządzenia) → układ elementu sceny
# (Z w górę, przód +X w stronę widowni, Y = lewa strona urządzenia): X ← Z, Y ← X, Z ← Y (obrót, bez odbicia).
GLTF_TO_LOCAL = np.array([[0.0, 0.0, 1.0, 0.0], [1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]])
ROT_X_180 = np.diag([1.0, -1.0, -1.0, 1.0])


def device_mesh(path: str | Path, *, hanging: bool = False) -> trimesh.Trimesh:
    """Model 3D z karty sprzętu (GLB po ``convert_model``) jako jedna siatka elementu sceny z kolorami ścian
    (kolor materiału albo tekstury w środku ściany). Dół na z = 0, środek podstawy w (0, 0). ``hanging`` —
    urządzenie oświetleniowe: korpus pod punktem montażu (jak bryły zastępcze, `structures.fixture_mesh`)."""
    scene = trimesh.load(str(path), force="scene")
    meshes = []
    for _, mesh in scene_meshes(scene):
        colors = (np.clip(_face_colors(mesh), 0, 1) * 255).round().astype(np.uint8)
        plain = trimesh.Trimesh(vertices=mesh.vertices, faces=mesh.faces, process=False)
        plain.visual = trimesh.visual.ColorVisuals(plain, face_colors=colors)
        meshes.append(plain)
    if not meshes:
        raise ValueError(f"Model {Path(path).name} nie ma ścian.")
    out = trimesh.util.concatenate(meshes)
    out.apply_transform(GLTF_TO_LOCAL)
    if hanging:
        out.apply_transform(ROT_X_180)
    return out
