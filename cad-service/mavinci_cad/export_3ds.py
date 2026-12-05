"""Minimalny zapis i odczyt 3DS w układzie, jaki stosuje eksport MVR z Capture.

Capture zapisuje geometrię w MVR jako 3DS z łańcuchem bloków:
MAIN (0x4D4D) → EDIT (0x3D3D) → OBJECT (0x4000, nazwa) → TRIMESH (0x4100)
→ VERTICES (0x4110) + FACES (0x4120), bez materiałów. Jednostka: 1 mm (specyfikacja MVR).
Jeden obiekt 3DS mieści najwyżej 65 535 wierzchołków i ścian, większe siatki są dzielone.

Każda ściana ma flagi widoczności krawędzi (bit 0 = CA, bit 1 = BC, bit 2 = AB). Capture zapisuje je w swoim
eksporcie i rysuje widoki siatki tylko z widocznych krawędzi — ``edge_flags`` ukrywa przekątne płaskich
powierzchni (podłoga, blaty, podesty), więc w rzucie zostają same kontury.
"""

from __future__ import annotations

import struct

import numpy as np

MAIN, EDIT, OBJECT, TRIMESH, VERTICES, FACES = 0x4D4D, 0x3D3D, 0x4000, 0x4100, 0x4110, 0x4120
LIMIT = 65535
DEFAULT_FACE_FLAGS = 0x7  # wszystkie krawędzie widoczne
EDGE_CA, EDGE_BC, EDGE_AB = 0x1, 0x2, 0x4


def _chunk(cid: int, body: bytes) -> bytes:
    return struct.pack("<HI", cid, 6 + len(body)) + body


def edge_flags(vertices: np.ndarray, faces: np.ndarray, *, crease_deg: float = 1.0,
               tolerance: float = 1e-3) -> np.ndarray:
    """Flagi widoczności krawędzi 3DS dla każdej ściany.

    Krawędź jest ukryta, gdy dzielą ją dokładnie dwie ściany leżące w jednej płaszczyźnie (kąt między
    normalnymi ≤ ``crease_deg``) — to przekątne prostokątów i promienie wachlarzy na płaskich okręgach.
    Krawędzie brzegowe, załamania bryły i ściany zdegenerowane zostają widoczne. Wierzchołki o tych samych
    współrzędnych (z dokładnością ``tolerance``, w jednostkach siatki) są traktowane jako jeden.
    """
    v = np.asarray(vertices, dtype=np.float64).reshape(-1, 3)
    f = np.asarray(faces, dtype=np.int64).reshape(-1, 3)
    m = len(f)
    if m == 0:
        return np.zeros(0, dtype="<u2")
    _, vid = np.unique(np.round(v / tolerance).astype(np.int64), axis=0, return_inverse=True)
    ff = np.asarray(vid).reshape(-1)[f]
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    normals = np.cross(b - a, c - a)
    length = np.linalg.norm(normals, axis=1)
    valid = length > 1e-12
    normals[valid] /= length[valid, None]
    # Półkrawędzie w kolejności AB, BC, CA; para półkrawędzi o tych samych końcach = krawędź wspólna.
    half = np.sort(np.stack([ff[:, [0, 1]], ff[:, [1, 2]], ff[:, [2, 0]]], axis=1), axis=2).reshape(-1, 2)
    face_of = np.repeat(np.arange(m), 3)
    _, inverse, counts = np.unique(half, axis=0, return_inverse=True, return_counts=True)
    inverse = np.asarray(inverse).reshape(-1)
    order = np.argsort(inverse, kind="stable")
    ordered = inverse[order]
    pair = (ordered[1:] == ordered[:-1]) & (counts[ordered[:-1]] == 2)
    first, second = order[:-1][pair], order[1:][pair]
    fa, fb = face_of[first], face_of[second]
    coplanar = (np.einsum("ij,ij->i", normals[fa], normals[fb]) >= np.cos(np.radians(crease_deg))) \
        & valid[fa] & valid[fb] & (fa != fb)
    visible = np.ones(3 * m, dtype=bool)
    visible[first[coplanar]] = False
    visible[second[coplanar]] = False
    vis = visible.reshape(m, 3)
    return (vis[:, 0] * EDGE_AB | vis[:, 1] * EDGE_BC | vis[:, 2] * EDGE_CA).astype("<u2")


def _split(vertices: np.ndarray, faces: np.ndarray, flags: np.ndarray):
    """Dzieli siatkę na kawałki ≤ 65 535 wierzchołków i ścian."""
    if len(vertices) <= LIMIT and len(faces) <= LIMIT:
        yield vertices, faces, flags
        return
    step = LIMIT // 3
    for start in range(0, len(faces), step):
        chunk = faces[start:start + step]
        used, inverse = np.unique(chunk.reshape(-1), return_inverse=True)
        yield vertices[used], inverse.reshape(-1, 3), flags[start:start + step]


def write_3ds(objects: list[tuple[np.ndarray, np.ndarray]], *, names: list[str] | None = None,
              face_flags: list[np.ndarray] | None = None) -> bytes:
    """objects: lista (wierzchołki (N,3) w mm, ściany (M,3)). Zwraca bajty pliku 3DS.

    ``face_flags`` — flagi każdej ściany (np. z ``edge_flags``); bez nich wszystkie krawędzie są widoczne.
    """
    blocks = []
    for idx, (verts, faces) in enumerate(objects):
        verts = np.asarray(verts, dtype="<f4")
        faces = np.asarray(faces, dtype=np.int64)
        flags = (np.asarray(face_flags[idx], dtype="<u2") if face_flags
                 else np.full(len(faces), DEFAULT_FACE_FLAGS, dtype="<u2"))
        name = (names[idx] if names else "").encode("latin-1", "replace")[:10]
        for v, f, fl in _split(verts, faces, flags):
            vbody = struct.pack("<H", len(v)) + np.ascontiguousarray(v, dtype="<f4").tobytes()
            frec = np.zeros((len(f), 4), dtype="<u2")
            frec[:, :3] = f
            frec[:, 3] = fl
            fbody = struct.pack("<H", len(f)) + frec.tobytes()
            trimesh_chunk = _chunk(TRIMESH, _chunk(VERTICES, vbody) + _chunk(FACES, fbody))
            blocks.append(_chunk(OBJECT, name + b"\0" + trimesh_chunk))
    return _chunk(MAIN, _chunk(EDIT, b"".join(blocks)))


def read_3ds(data: bytes) -> list[dict]:
    """Odczyt siatek (do testów i kontroli). Zwraca listę {name, vertices, faces, flags}."""
    out: list[dict] = []

    def walk(off: int, end: int, current: dict | None) -> None:
        while off + 6 <= end:
            cid, length = struct.unpack_from("<HI", data, off)
            if length < 6 or off + length > end:
                raise ValueError(f"Uszkodzony blok 3DS 0x{cid:04X} na pozycji {off}.")
            body = off + 6
            if cid in (MAIN, EDIT):
                walk(body, off + length, current)
            elif cid == OBJECT:
                zero = data.index(b"\0", body)
                obj = {"name": data[body:zero].decode("latin-1"), "vertices": None, "faces": None, "flags": None}
                walk(zero + 1, off + length, obj)
                if obj["vertices"] is not None:
                    out.append(obj)
            elif cid == TRIMESH:
                walk(body, off + length, current)
            elif cid == VERTICES and current is not None:
                n = struct.unpack_from("<H", data, body)[0]
                current["vertices"] = np.frombuffer(data, dtype="<f4", count=3 * n, offset=body + 2).reshape(n, 3)
            elif cid == FACES and current is not None:
                n = struct.unpack_from("<H", data, body)[0]
                rec = np.frombuffer(data, dtype="<u2", count=4 * n, offset=body + 2).reshape(n, 4)
                current["faces"] = rec[:, :3].astype(np.int64)
                current["flags"] = rec[:, 3].copy()
            off += length

    walk(0, len(data), None)
    return out
