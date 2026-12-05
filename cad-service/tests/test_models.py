"""Modele 3D sprzętu (models.py, usdz.py) i usługa HTTP (server.py)."""

from __future__ import annotations

import base64
import http.client
import io
import json
import threading
import urllib.error
import urllib.request
import zipfile

import numpy as np
import pytest
import trimesh
from PIL import Image

from mavinci_cad.models import MAX_TEXTURE_PX, convert_model, load_model
from mavinci_cad.server import make_server
from mavinci_cad.usdz import UsdMaterial, UsdMesh, check_usdz, write_usdz

LINA = (0.515, 0.389, 0.213)  # szerokość, głębokość, wysokość z karty [m]


def _stl_mm_z_up(path):
    """Skrzynia jak z programu CAD: milimetry, Z w górę, gdzieś w przestrzeni rysunku."""
    box = trimesh.creation.box((515, 389, 213))
    box.apply_translation((1200, -300, 106.5 + 40))
    box.export(path)
    return path


def _obj_zip_cm(path, tmp_path):
    """OBJ + MTL + PNG w ZIP (jak z SketchUp): centymetry, Y w górę."""
    box = trimesh.creation.box((51.5, 21.3, 38.9))
    uv = (box.vertices[:, [0, 1]] - box.vertices[:, [0, 1]].min(0)) / np.ptp(box.vertices[:, [0, 1]], axis=0)
    img = Image.new("RGB", (32, 32), (200, 30, 30))
    box.visual = trimesh.visual.TextureVisuals(uv=uv, image=img)
    src = tmp_path / "obj"
    src.mkdir()
    box.export(src / "glosnik.obj")
    with zipfile.ZipFile(path, "w") as zf:
        for f in src.iterdir():
            zf.write(f, "glosnik/" + f.name)
    return path


def test_model_units_and_axis_from_card(tmp_path):
    """Jednostka i oś pionowa z wymiarów karty; wynik: metry, Y w górę, początek na środku podstawy."""
    report = convert_model(_stl_mm_z_up(tmp_path / "lina.stl"), tmp_path / "out", "lina", dims_m=LINA)
    assert (report["jednostka"], report["os_pionowa_w_pliku"]) == ("mm", "Z")
    assert report["wymiary_m"] == {"w": 0.515, "d": 0.389, "h": 0.213} and report["roznica_proc"] == 0.0
    assert report["ostrzezenia"] == [] and report["usdz"]["poprawny"]
    lo, hi = trimesh.load(tmp_path / "out" / "lina.glb", force="scene").bounds
    assert lo == pytest.approx([-0.2575, 0.0, -0.1945]) and hi == pytest.approx([0.2575, 0.213, 0.1945])
    assert (tmp_path / "out" / "lina_podglad.png").stat().st_size > 1000
    assert json.loads((tmp_path / "out" / "lina_raport.json").read_text(encoding="utf-8"))["jednostka"] == "mm"


def test_model_obj_zip_with_texture(tmp_path):
    """OBJ z teksturą w ZIP: tekstura w GLB (bez przyciemnienia kolorem Kd) i w USDZ."""
    report = convert_model(_obj_zip_cm(tmp_path / "g.zip", tmp_path), tmp_path / "out", "g", dims_m=LINA)
    assert (report["format"], report["jednostka"], report["os_pionowa_w_pliku"]) == ("obj", "cm", "Y")
    assert report["tekstury"] == 1 and report["roznica_proc"] == 0.0
    mesh = next(iter(trimesh.load(tmp_path / "out" / "g.glb", force="scene").geometry.values()))
    assert mesh.visual.material.baseColorTexture is not None
    assert list(mesh.visual.material.baseColorFactor) == [255, 255, 255, 255]
    usdz = (tmp_path / "out" / "g.usdz").read_bytes()
    assert check_usdz(usdz) == {"poprawny": True, "problemy": [], "pliki": ["model.usda", "textures/t0.png"]}
    text = zipfile.ZipFile(io.BytesIO(usdz)).read("model.usda").decode()
    assert 'info:id = "UsdUVTexture"' in text and "texCoord2f[] primvars:st" in text and 'upAxis = "Y"' in text


def test_model_rotation_mismatch_and_no_dims(tmp_path):
    stl = _stl_mm_z_up(tmp_path / "lina.stl")
    turned = convert_model(stl, tmp_path / "a", "a", dims_m=LINA, rotation_deg=90)
    assert turned["wymiary_m"]["w"] == pytest.approx(0.389) and turned["wymiary_m"]["d"] == pytest.approx(0.515)
    wrong = convert_model(stl, tmp_path / "b", "b", dims_m=(0.515, 0.389, 0.4))
    assert wrong["roznica_proc"] > 40 and "różnią się od karty" in wrong["ostrzezenia"][0]
    guessed = convert_model(stl, tmp_path / "c", "c")
    assert guessed["jednostka"] == "mm" and "Karta nie ma wymiarów" in guessed["ostrzezenia"][0]
    forced = convert_model(stl, tmp_path / "d", "d", dims_m=LINA, unit="cm")
    assert forced["jednostka"] == "cm" and forced["roznica_proc"] > 100


def test_model_rejects_bad_input(tmp_path):
    bad = tmp_path / "zly.zip"
    with zipfile.ZipFile(bad, "w") as zf:
        zf.writestr("../poza.obj", "v 0 0 0\n")
    with pytest.raises(ValueError, match="Niedozwolona ścieżka"):
        load_model(bad)
    (tmp_path / "x.fbx").write_bytes(b"0")
    with pytest.raises(ValueError, match="Nieobsługiwany format"):
        load_model(tmp_path / "x.fbx")
    (tmp_path / "linie.obj").write_text("v 0 0 0\nv 1 0 0\nl 1 2\n")
    with pytest.raises(ValueError):
        load_model(tmp_path / "linie.obj")


def test_usdz_package_alignment():
    """USDZ: pliki bez kompresji, dane od pełnych 64 bajtów, pierwsza warstwa USDA."""
    png = io.BytesIO()
    Image.new("RGBA", (3, 5), (1, 2, 3, 128)).save(png, format="PNG")
    tri = UsdMesh("ściana 1", np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0.0]]), np.array([[0, 1, 2]]),
                  uv=np.array([[0, 0], [1, 0], [0, 1.0]]),
                  material=UsdMaterial(texture_png=png.getvalue(), texture_alpha=True))
    plain = UsdMesh("2", tri.points + 1, tri.faces, material=UsdMaterial(color=(1, 0, 0), opacity=0.5))
    data = write_usdz([tri, plain])
    assert check_usdz(data)["poprawny"]
    text = zipfile.ZipFile(io.BytesIO(data)).read("model.usda").decode()
    assert 'def Mesh "_ciana_1"' in text and 'def Mesh "Mesh_2"' in text  # nazwy USD z liter, cyfr i _
    assert "inputs:opacity.connect" in text and "float outputs:a" in text and "float inputs:opacity = 0.5" in text


@pytest.fixture()
def cad_server():
    server = make_server("127.0.0.1", 0, "sekret-testowy")
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def _post(url, data, *, token="sekret-testowy", name="lina.stl"):
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Authorization": f"Bearer {token}", "X-Filename": name,
                                          "Content-Type": "application/octet-stream"})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read())


def test_server_converts_model(cad_server, tmp_path):
    with urllib.request.urlopen(cad_server + "/v1/zdrowie", timeout=10) as resp:
        assert json.loads(resp.read()) == {"ok": True, "wersja": 1}
    stl = _stl_mm_z_up(tmp_path / "lina.stl").read_bytes()
    assert _post(cad_server + "/v1/model", stl, token="zly")[0] == 401
    code, body = _post(cad_server + "/v1/model?w=0.515&d=0.389&h=0.213", stl)
    assert code == 200 and body["raport"]["jednostka"] == "mm" and body["raport"]["zrodlo"] == "lina.stl"
    glb = trimesh.load(io.BytesIO(base64.b64decode(body["pliki"]["glb"])), file_type="glb", force="scene")
    assert glb.extents == pytest.approx([0.515, 0.213, 0.389])
    assert check_usdz(base64.b64decode(body["pliki"]["usdz"]))["poprawny"]
    assert base64.b64decode(body["pliki"]["podglad"])[:8] == b"\x89PNG\r\n\x1a\n"
    code, body = _post(cad_server + "/v1/model", b"abc", name="model.fbx")
    assert code == 400 and "Nieobsługiwany format" in body["blad"]
    code, body = _post(cad_server + "/v1/model", b"solid x\nendsolid x\n", name="pusty.stl")
    assert code == 400 and body["blad"]


def test_server_streams_chunked_upload(cad_server, tmp_path):
    """Treść bez Content-Length (strumień z serwera CRM) — zapis na dysk kawałkami."""
    stl = _stl_mm_z_up(tmp_path / "lina.stl").read_bytes()
    host, port = cad_server.removeprefix("http://").split(":")
    conn = http.client.HTTPConnection(host, int(port), timeout=120)
    conn.putrequest("POST", "/v1/model?w=0.515&d=0.389&h=0.213")
    conn.putheader("Authorization", "Bearer sekret-testowy")
    conn.putheader("X-Filename", "lina%20test.stl")
    conn.putheader("Transfer-Encoding", "chunked")
    conn.endheaders()
    for start in range(0, len(stl), 300):
        part = stl[start:start + 300]
        conn.send(f"{len(part):x}\r\n".encode() + part + b"\r\n")
    conn.send(b"0\r\n\r\n")
    resp = conn.getresponse()
    body = json.loads(resp.read())
    assert resp.status == 200 and body["raport"]["zrodlo"] == "lina test.stl" and body["raport"]["roznica_proc"] == 0.0


def test_model_textures_capped(tmp_path):
    """Duża tekstura od producenta: w wyniku najwyżej MAX_TEXTURE_PX (GLB i USDZ)."""
    box = trimesh.creation.box((0.515, 0.213, 0.389))
    uv = (box.vertices[:, [0, 1]] - box.vertices[:, [0, 1]].min(0)) / np.ptp(box.vertices[:, [0, 1]], axis=0)
    box.visual = trimesh.visual.TextureVisuals(uv=uv, image=Image.new("RGB", (4096, 1024), (10, 200, 10)))
    box.export(tmp_path / "duza.glb")
    convert_model(tmp_path / "duza.glb", tmp_path / "out", "d", dims_m=LINA)
    mesh = next(iter(trimesh.load(tmp_path / "out" / "d.glb", force="scene").geometry.values()))
    assert mesh.visual.material.baseColorTexture.size == (MAX_TEXTURE_PX, MAX_TEXTURE_PX // 4)
    usdz = zipfile.ZipFile(io.BytesIO((tmp_path / "out" / "d.usdz").read_bytes()))
    assert Image.open(io.BytesIO(usdz.read("textures/t0.png"))).size == (MAX_TEXTURE_PX, MAX_TEXTURE_PX // 4)
