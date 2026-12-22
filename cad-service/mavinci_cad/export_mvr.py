"""Eksport sceny do MVR 1.4 (Capture i inne programy zgodne z GDTF/MVR).

Struktura pliku odwzorowuje to, co zapisuje sam Capture (eksport MVR 1.4):
* geometria jako 3DS w milimetrach (domyślnie) albo GLB (glTF 2.0, metry, Y w górę),
* powtarzalne bryły jako Symdef + Symbol (jak kratownice w eksporcie Capture),
* urządzenia oświetleniowe jako Fixture z zastępczym plikiem GDTF
  („Producent@Model@Mavinci.gdtf”), który identyfikuje typ — Capture przy imporcie
  proponuje dopasowanie do swojej biblioteki,
* identyfikatory UUID są stałe dla tego samego elementu sceny, więc ponowny eksport
  aktualizuje te same obiekty,
* w UserData zapisane jest powiązanie obiektów z magazynem CRM,
* urządzenia z adresem DMX z edytora (``params.dmx`` — uniwersum i adres, u408) mają ``Addresses``: adres bezwzględny
  (uniwersum − 1) × 512 + adres — Capture importuje urządzenia zaadresowane (test oświetlenia z konsoli).
"""

from __future__ import annotations

import hashlib
import io
import re
import uuid
import zipfile
from collections import Counter, OrderedDict
from pathlib import Path
from xml.etree import ElementTree as ET

import numpy as np

from . import __version__
from .export_3ds import edge_flags, write_3ds
from .geometry import Geometry, Part
from .scene import Scene

NAMESPACE = uuid.UUID("6f1c3f5e-6a8b-4c55-9d7e-1b2f0e4c9a11")
LAYER_ORDER = ["Sala", "Scena", "Ekran LED", "Konstrukcje", "Oświetlenie", "Nagłośnienie",
               "Meble", "Parkiet", "Efekty i dodatki"]
Z_UP_TO_Y_UP = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], dtype=float)
_RESERVED = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def _zip_put(z: zipfile.ZipFile, name: str, data: bytes) -> None:
    """Zapis ze stałą datą — ten sam eksport daje identyczny plik."""
    info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = z.compression
    info.external_attr = 0o644 << 16
    z.writestr(info, data)


def _uuid(*parts: str) -> str:
    return str(uuid.uuid5(NAMESPACE, "/".join(parts)))


def _fmt(value: float) -> str:
    text = format(float(value), ".9g")
    return "0" if text in ("-0", "0") else text


def _matrix_text(m: np.ndarray) -> str:
    r = m[:3, :3]
    o = m[:3, 3] * 1000.0  # MVR: 1 jednostka = 1 mm
    rows = [r[:, 0], r[:, 1], r[:, 2], o]
    return "".join("{" + ",".join(_fmt(v) for v in row) + "}" for row in rows)


def fixture_dmx(params: dict) -> tuple[int, int] | None:
    """Adres DMX urządzenia z ``params.dmx`` (``[uniwersum, adres]``: uniwersum od 1, adres 1–512); ``None`` — bez adresu."""
    value = params.get("dmx") if isinstance(params, dict) else None
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        return None
    universe, address = value
    if not all(isinstance(v, int) and not isinstance(v, bool) for v in (universe, address)):
        return None
    return (universe, address) if universe >= 1 and 1 <= address <= 512 else None


def _safe_name(text: str) -> str:
    return _RESERVED.sub("_", text).strip().strip(".") or "Mavinci"


def gdtf_placeholder(manufacturer: str, name: str, modes: "dict[str, int] | int" = 1) -> bytes:
    """Zastępczy GDTF jak w eksporcie Capture: nazwa typu i tryby DMX (nazwa → liczba kanałów).

    Capture (od 2023) czyta z GDTF w MVR nazwę trybu i liczbę kanałów, więc te same wartości co w jego
    bibliotece pozwalają mu od razu wybrać właściwy tryb. Liczba ``int`` = jeden tryb „Standard”.
    """
    if isinstance(modes, int):
        modes = {"Standard": modes}
    channels = max(modes.values())
    ftid = _uuid("gdtf", manufacturer, name)
    root = ET.Element("GDTF", DataVersion="1.0")
    ft = ET.SubElement(root, "FixtureType", Name=name, ShortName=name, LongName=name,
                       Manufacturer=manufacturer, Description="Mavinci — typ zastępczy do dopasowania w Capture",
                       FixtureTypeID=ftid, RefFT="")
    attr_defs = ET.SubElement(ft, "AttributeDefinitions")
    groups = ET.SubElement(attr_defs, "FeatureGroups")
    group = ET.SubElement(groups, "FeatureGroup", Name="Dimmer", Pretty="Dimmer")
    ET.SubElement(group, "Feature", Name="Dimmer")
    attrs = ET.SubElement(attr_defs, "Attributes")
    for k in range(1, channels + 1):
        ET.SubElement(attrs, "Attribute", Feature="Dimmer.Dimmer", Name=f"Dimmer{k}", PhysicalUnit="None",
                      Pretty=f"Dim{k}")
    models = ET.SubElement(ft, "Models")
    ET.SubElement(models, "Model", Name="Base")
    geoms = ET.SubElement(ft, "Geometries")
    ET.SubElement(geoms, "Geometry", Model="Base", Name="Base", Position="{1,0,0,0}{0,1,0,0}{0,0,1,0}{0,0,0,1}")
    modes_el = ET.SubElement(ft, "DMXModes")
    for mode_name, mode_channels in modes.items():
        mode = ET.SubElement(modes_el, "DMXMode", Name=mode_name, Geometry="Base")
        chans = ET.SubElement(mode, "DMXChannels")
        for k in range(1, mode_channels + 1):
            ch = ET.SubElement(chans, "DMXChannel", DMXBreak="1", Geometry="Base", Offset=str(k))
            lc = ET.SubElement(ch, "LogicalChannel", Attribute=f"Dimmer{k}")
            ET.SubElement(lc, "ChannelFunction", Attribute=f"Dimmer{k}", DMXFrom="0/1", Name="")
    ET.indent(root, space="\t")
    xml = b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="utf-8")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
        _zip_put(z, "description.xml", xml)
    return buf.getvalue()


def _geometry_bytes(mesh, fmt: str) -> bytes:
    if fmt == "3ds":
        # 3DS zapisuje wierzchołki jako float32 — flagi krawędzi z tych samych liczb, które czyta Capture (przy prawie płaskich
        # ścianach modeli z plików CAD zaokrąglenie potrafi przesunąć kąt przez próg).
        verts = (np.asarray(mesh.vertices) * 1000.0).astype("<f4")
        faces = np.asarray(mesh.faces)
        # Widoki siatki w Capture: kontury bez przekątnych płaskich ścian.
        return write_3ds([(verts, faces)], face_flags=[edge_flags(verts, faces)])
    if fmt == "glb":
        m = mesh.copy()
        m.apply_transform(Z_UP_TO_Y_UP)
        return m.export(file_type="glb")
    raise ValueError("Format geometrii: 3ds albo glb.")


def export_mvr(
    scene: Scene,
    parts: list[Part],
    geo: Geometry,
    path: str | Path,
    *,
    geometry_format: str = "3ds",
    extra: list[tuple[list[Part], Geometry]] | None = None,
) -> dict:
    """Zapisuje MVR. ``extra`` – dodatkowe zestawy części (np. sala) z własną geometrią."""
    groups: list[tuple[list[Part], Geometry]] = [(parts, geo)] + list(extra or [])
    files: "OrderedDict[str, bytes]" = OrderedDict()
    use_count: Counter = Counter()
    for plist, g in groups:
        for p in plist:
            if p.mvr_class != "Fixture":
                use_count[(id(g), p.geom_key)] += 1

    symdefs: "OrderedDict[tuple, tuple[str, str, str]]" = OrderedDict()  # key → (uuid, name, file)
    single_files: dict[tuple, str] = {}

    def geometry_file(g: Geometry, key: str) -> str:
        digest = hashlib.sha1(f"{scene.name}|{key}".encode("utf-8")).hexdigest()[:12]
        name = f"g{digest}.{geometry_format}"
        if name not in files:
            files[name] = _geometry_bytes(g.mesh(key), geometry_format)
        return name

    layers: "OrderedDict[str, list[ET.Element]]" = OrderedDict((n, []) for n in LAYER_ORDER)
    fixture_types: "OrderedDict[tuple[str, str], str]" = OrderedDict()
    fixture_modes: "dict[tuple[str, str], OrderedDict[str, int]]" = {}
    fixture_no = 100
    object_index: Counter = Counter()
    links: list[dict] = []
    counts: Counter = Counter()

    for plist, g in groups:
        for p in plist:
            owner = p.item.id if p.item else f"sala/{p.geom_key}"
            object_index[owner] += 1
            obj_uuid = _uuid("obj", owner, str(object_index[owner]))
            el = ET.Element(p.mvr_class, uuid=obj_uuid, name=p.name)
            ET.SubElement(el, "Matrix").text = _matrix_text(p.matrix)
            entry = scene.catalog.get(p.catalog) if p.catalog else None
            if p.mvr_class == "Fixture":
                manufacturer = (entry.capture.get("gdtf_manufacturer") if entry else None) or (entry.brand if entry else None) or "Generic"
                model = (entry.capture.get("gdtf_name") if entry else None) or (entry.model if entry else None) or p.name
                channels = int(entry.capture.get("dmx_channels", 1)) if entry else 1
                mode = (entry.capture.get("dmx_mode") if entry else None) or "Standard"
                type_key = (manufacturer, model)
                if type_key not in fixture_types:
                    fixture_types[type_key] = f"{_safe_name(manufacturer)}@{_safe_name(model)}@Mavinci.gdtf"
                    fixture_modes[type_key] = OrderedDict()
                fixture_modes[type_key].setdefault(mode, channels)
                fixture_no += 1
                ET.SubElement(el, "GDTFSpec").text = fixture_types[type_key]
                ET.SubElement(el, "GDTFMode").text = mode
                ET.SubElement(el, "FixtureID").text = str(fixture_no)
                ET.SubElement(el, "UnitNumber").text = str(fixture_no - 100)
                dmx = fixture_dmx(p.item.params) if p.item else None
                if dmx:
                    # MVR: Address — adres bezwzględny (liczba) albo „uniwersum.adres”; break 0 — jedyny break trybu. Ściana z paneli
                    # Matrix (u534): panel ``k`` — k × kanały trybu za adresem startowym elementu.
                    panel = int((p.fixture or {}).get("panel", 0))
                    address = (dmx[0] - 1) * 512 + dmx[1] + panel * channels
                    ET.SubElement(ET.SubElement(el, "Addresses"), "Address", attrib={"break": "0"}).text = str(address)
            else:
                geoms = ET.SubElement(el, "Geometries")
                gkey = (id(g), p.geom_key)
                if use_count[gkey] > 1:
                    if gkey not in symdefs:
                        symdefs[gkey] = (_uuid("symdef", scene.name, p.geom_key), p.name, geometry_file(g, p.geom_key))
                    ET.SubElement(geoms, "Symbol", uuid=_uuid("symbol", obj_uuid), symdef=symdefs[gkey][0])
                else:
                    if gkey not in single_files:
                        single_files[gkey] = geometry_file(g, p.geom_key)
                    ET.SubElement(geoms, "Geometry3D", fileName=single_files[gkey])
            layers.setdefault(p.layer, []).append(el)
            counts[(p.layer, p.name)] += 1
            links.append({"ref": obj_uuid, "item": p.item.id if p.item else "",
                          "equipment": entry.equipment_id if entry and entry.equipment_id else "",
                          "catalog": p.catalog or ""})

    for type_key, fname in fixture_types.items():
        files[fname] = gdtf_placeholder(type_key[0], type_key[1], dict(fixture_modes[type_key]))

    root = ET.Element("GeneralSceneDescription", verMajor="1", verMinor="4")
    scene_el = ET.SubElement(root, "Scene")
    if symdefs:
        aux = ET.SubElement(scene_el, "AUXData")
        for sym_uuid, sym_name, fname in symdefs.values():
            sd = ET.SubElement(aux, "Symdef", uuid=sym_uuid, name=sym_name)
            ET.SubElement(ET.SubElement(sd, "ChildList"), "Geometry3D", fileName=fname)
    layers_el = ET.SubElement(scene_el, "Layers")
    for name, elements in layers.items():
        if not elements:
            continue
        layer = ET.SubElement(layers_el, "Layer", uuid=_uuid("layer", scene.name, name), name=name)
        child_list = ET.SubElement(layer, "ChildList")
        child_list.extend(elements)
    user = ET.SubElement(root, "UserData")
    data = ET.SubElement(user, "Data", provider="Mavinci", ver=__version__)
    crm = ET.SubElement(data, "MavinciCRM", scene=scene.name)
    for link in links:
        if link["equipment"] or link["catalog"]:
            ET.SubElement(crm, "Object", link)

    ET.indent(root, space="\t")
    xml = (b'<?xml version="1.0" encoding="UTF-8"?>\n'
           + f"<!--Created by Mavinci Wizualizator {__version__}-->\n".encode("utf-8")
           + ET.tostring(root, encoding="utf-8"))
    path = Path(path)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for fname, payload in files.items():
            _zip_put(z, fname, payload)
        _zip_put(z, "GeneralSceneDescription.xml", xml)

    return {
        "plik": path.name,
        "geometria": geometry_format,
        "obiekty": sum(counts.values()),
        "warstwy": {name: len(els) for name, els in layers.items() if els},
        "typy_urzadzen": [f"{m} {n}" for m, n in fixture_types],
        "pliki_geometrii": sum(1 for f in files if f.endswith("." + geometry_format)),
        "zestawienie": [{"warstwa": layer, "nazwa": name, "ilosc": n} for (layer, name), n in counts.items()],
    }
