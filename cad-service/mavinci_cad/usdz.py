"""Zapis USDZ (Apple: Quick Look na Macu, AR Quick Look na iPhonie, RealityKit) bez bibliotek USD.

USDZ to archiwum ZIP bez kompresji, w którym pierwszy plik to warstwa USD (tu tekstowa ``.usda``),
a dane każdego pliku zaczynają się od pełnych 64 bajtów (wymóg formatu). Materiały —
``UsdPreviewSurface`` (kolor albo tekstura, metaliczność, chropowatość, przezroczystość),
tekstury w PNG. Układ jak w glTF: metry, Y w górę.
"""

from __future__ import annotations

import io
import re
import struct
import zipfile
from dataclasses import dataclass, field

import numpy as np

ALIGN = 64


@dataclass
class UsdMaterial:
    color: tuple[float, float, float] = (0.4, 0.4, 0.4)
    opacity: float = 1.0
    metallic: float = 0.0
    roughness: float = 0.6
    texture_png: bytes | None = None  # kolor bazowy (RGB albo RGBA)
    texture_alpha: bool = False  # przezroczystość z kanału alfa tekstury


@dataclass
class UsdMesh:
    name: str
    points: np.ndarray  # (N, 3) metry, Y w górę
    faces: np.ndarray  # (M, 3) indeksy, przeciwnie do ruchu wskazówek zegara
    normals: np.ndarray | None = None  # (N, 3) na wierzchołek
    uv: np.ndarray | None = None  # (N, 2), początek w lewym dolnym rogu tekstury
    material: UsdMaterial = field(default_factory=UsdMaterial)


def _ident(text: str, used: set[str], prefix: str) -> str:
    base = re.sub(r"[^A-Za-z0-9_]", "_", text or "")[:40] or prefix
    if base[0].isdigit():
        base = f"{prefix}_{base}"
    name, k = base, 2
    while name in used:
        name = f"{base}_{k}"
        k += 1
    used.add(name)
    return name


def _f(v: float) -> str:
    return f"{float(v):.6g}"


def _vec(rows: np.ndarray) -> str:
    return ", ".join("(" + ", ".join(_f(c) for c in row) + ")" for row in rows)


def _ints(values: np.ndarray) -> str:
    return ", ".join(str(int(v)) for v in values)


def _material_usda(path: str, name: str, mat: UsdMaterial, texture: str | None) -> str:
    lines = [f'        def Material "{name}"', "        {",
             f"            token outputs:surface.connect = <{path}/Surface.outputs:surface>"]
    lines += [
        '            def Shader "Surface"', "            {",
        '                uniform token info:id = "UsdPreviewSurface"',
        "                int inputs:useSpecularWorkflow = 0",
        f"                float inputs:metallic = {_f(mat.metallic)}",
        f"                float inputs:roughness = {_f(mat.roughness)}",
    ]
    if texture:
        lines.append(f"                color3f inputs:diffuseColor.connect = <{path}/Texture.outputs:rgb>")
        if mat.texture_alpha:
            lines.append(f"                float inputs:opacity.connect = <{path}/Texture.outputs:a>")
        elif mat.opacity < 1.0:
            lines.append(f"                float inputs:opacity = {_f(mat.opacity)}")
    else:
        lines.append("                color3f inputs:diffuseColor = (" + ", ".join(_f(c) for c in mat.color) + ")")
        lines.append(f"                float inputs:opacity = {_f(mat.opacity)}")
    lines += ["                token outputs:surface", "            }"]
    if texture:
        lines += [
            '            def Shader "StReader"', "            {",
            '                uniform token info:id = "UsdPrimvarReader_float2"',
            '                string inputs:varname = "st"',
            "                float2 outputs:result", "            }",
            '            def Shader "Texture"', "            {",
            '                uniform token info:id = "UsdUVTexture"',
            f"                asset inputs:file = @{texture}@",
            f"                float2 inputs:st.connect = <{path}/StReader.outputs:result>",
            '                token inputs:wrapS = "repeat"',
            '                token inputs:wrapT = "repeat"',
            '                token inputs:sourceColorSpace = "sRGB"',
            "                float3 outputs:rgb",
        ] + (["                float outputs:a"] if mat.texture_alpha else []) + ["            }"]
    lines.append("        }")
    return "\n".join(lines)


def usda_text(meshes: list[UsdMesh], *, root: str = "Model") -> tuple[str, dict[str, bytes]]:
    """Warstwa USDA i tekstury (ścieżka w archiwum → PNG)."""
    used: set[str] = set()
    textures: dict[str, bytes] = {}
    known: dict[bytes, str] = {}
    mats, geo = [], []
    for k, mesh in enumerate(meshes):
        mname = _ident(f"M_{mesh.name}", used, "M")
        mpath = f"/{root}/Materials/{mname}"
        tex = None
        if mesh.material.texture_png and mesh.uv is not None:
            tex = known.get(mesh.material.texture_png)
            if tex is None:
                tex = f"textures/t{len(textures)}.png"
                textures[tex] = mesh.material.texture_png
                known[mesh.material.texture_png] = tex
        mats.append(_material_usda(mpath, mname, mesh.material, tex))
        gname = _ident(mesh.name or f"Mesh{k}", used, "Mesh")
        faces = np.asarray(mesh.faces, dtype=np.int64)
        block = [
            f'    def Mesh "{gname}" (', '        prepend apiSchemas = ["MaterialBindingAPI"]', "    )", "    {",
            "        float3[] extent = [" + _vec(np.array([mesh.points.min(axis=0), mesh.points.max(axis=0)])) + "]",
            "        int[] faceVertexCounts = [" + ", ".join(["3"] * len(faces)) + "]",
            "        int[] faceVertexIndices = [" + _ints(faces.reshape(-1)) + "]",
            "        point3f[] points = [" + _vec(mesh.points) + "]",
        ]
        if mesh.normals is not None:
            block += ["        normal3f[] normals = [" + _vec(mesh.normals) + "] (", '            interpolation = "vertex"',
                      "        )"]
        if tex is not None:
            block += ["        texCoord2f[] primvars:st = [" + _vec(mesh.uv) + "] (", '            interpolation = "vertex"',
                      "        )"]
        block += ["        uniform bool doubleSided = 1", '        uniform token subdivisionScheme = "none"',
                  f"        rel material:binding = <{mpath}>", "    }"]
        geo.append("\n".join(block))
    head = "\n".join([
        "#usda 1.0", "(", f'    defaultPrim = "{root}"', "    metersPerUnit = 1", '    upAxis = "Y"', ")", "",
        f'def Xform "{root}" (', '    kind = "component"', ")", "{",
        '    def Scope "Materials"', "    {",
    ])
    text = head + "\n" + "\n".join(mats) + "\n    }\n" + "\n".join(geo) + "\n}\n"
    return text, textures


def _aligned_zip(files: list[tuple[str, bytes]]) -> bytes:
    """ZIP bez kompresji z danymi od pełnych 64 bajtów (pole „extra” wyrównuje nagłówek)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as zf:
        for name, data in files:
            info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED
            header_end = buf.tell() + 30 + len(name.encode("utf-8")) + 4
            pad = (-header_end) % ALIGN
            info.extra = struct.pack("<HH", 0x1986, pad) + b"\0" * pad
            zf.writestr(info, data)
    return buf.getvalue()


def write_usdz(meshes: list[UsdMesh], *, root: str = "Model") -> bytes:
    text, textures = usda_text(meshes, root=root)
    files = [("model.usda", text.encode("utf-8"))] + sorted(textures.items())
    return _aligned_zip(files)


def check_usdz(data: bytes) -> dict:
    """Kontrola archiwum: bez kompresji, wyrównanie 64 B, pierwszy plik .usda/.usdc, tekstury PNG/JPEG."""
    problems = []
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        infos = zf.infolist()
        if not infos or not infos[0].filename.endswith((".usda", ".usdc", ".usd")):
            problems.append("Pierwszy plik w archiwum nie jest warstwą USD.")
        for info in infos:
            if info.compress_type != zipfile.ZIP_STORED:
                problems.append(f"{info.filename}: kompresja (USDZ wymaga plików bez kompresji).")
            name_len, extra_len = struct.unpack("<HH", data[info.header_offset + 26:info.header_offset + 30])
            start = info.header_offset + 30 + name_len + extra_len
            if start % ALIGN:
                problems.append(f"{info.filename}: dane nie zaczynają się od pełnych 64 bajtów.")
            if info.filename != infos[0].filename and not info.filename.lower().endswith((".png", ".jpg", ".jpeg")):
                problems.append(f"{info.filename}: nieobsługiwany typ pliku.")
        names = [i.filename for i in infos]
    return {"poprawny": not problems, "problemy": problems, "pliki": names}
