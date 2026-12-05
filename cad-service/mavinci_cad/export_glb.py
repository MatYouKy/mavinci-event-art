"""Eksport GLB dla przeglądarki klienta (three.js) i innych programów 3D.

glTF ma oś Y w górę i metry, więc scena (Z w górę) jest obracana przy zapisie.
Identyczne bryły są zapisywane raz i wstawiane wielokrotnie (instancje węzłów).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial

from .export_mvr import Z_UP_TO_Y_UP
from .geometry import Geometry, Part


def export_glb(groups: list[tuple[list[Part], Geometry]], path: str | Path) -> dict:
    scene = trimesh.Scene()
    colored: dict[tuple[int, str], trimesh.Trimesh] = {}
    nodes = 0
    # Numer zestawu (nie id() obiektu w pamięci) — ten sam eksport daje identyczny plik.
    for group_no, (parts, geo) in enumerate(groups):
        for idx, part in enumerate(parts):
            key = (group_no, part.geom_key)
            if key not in colored:
                mesh = geo.mesh(part.geom_key).copy()
                if getattr(mesh.visual, "kind", None) == "face":
                    # Model 3D z karty sprzętu: własne kolory ścian (ostre krawędzie — wierzchołki osobno na ścianę).
                    mesh.unmerge_vertices()
                else:
                    r, g, b, a = part.color
                    mesh.visual = trimesh.visual.TextureVisuals(
                        material=PBRMaterial(name=part.geom_key[:60], baseColorFactor=[r, g, b, a],
                                             metallicFactor=0.1, roughnessFactor=0.7, doubleSided=True))
                colored[key] = mesh
            geom_name = f"{part.geom_key}#{group_no}"
            node_name = f"{part.name} {nodes + 1}"
            transform = Z_UP_TO_Y_UP @ part.matrix
            if geom_name in scene.geometry:
                # Ta sama bryła: nowy węzeł wskazuje istniejącą siatkę (instancja).
                scene.graph.update(frame_to=node_name, frame_from=scene.graph.base_frame, matrix=transform,
                                   geometry=geom_name)
            else:
                scene.add_geometry(colored[key], geom_name=geom_name, node_name=node_name, transform=transform)
            nodes += 1
    data = scene.export(file_type="glb")
    Path(path).write_bytes(data)
    return {"plik": Path(path).name, "wezly": nodes, "bryly": len(colored), "rozmiar_kb": round(len(data) / 1024)}


def glb_bounds_y_up(path: str | Path) -> np.ndarray:
    loaded = trimesh.load(str(path), force="scene")
    return loaded.bounds
