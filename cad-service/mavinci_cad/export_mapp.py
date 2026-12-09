"""Eksport dla MAPP 3D (Meyer Sound): DXF 2013 z samymi liniami + tabela głośników.

Zasady z dokumentacji MAPP 3D:
* import DXF w formacie 2013, jednostki wybiera się przy imporcie (tu: metry),
* polilinie, ściany 3D, łuki i okręgi trzeba zamienić na zgodne elementy albo usunąć;
  kreskowania, wymiary, splajny, elipsy, bryły i bloki z nimi nie są importowane,
* MAPP 3D zachowuje położenie i obrót rysunku — dlatego rysunek jest już
  w układzie sceny (0,0,0 = środek przedniej krawędzi sceny na podłodze, X w stronę widowni),
* głośniki wstawia się w MAPP 3D ręcznie (typ, nazwa, warstwa, współrzędne, obrót) —
  współrzędne są w tabeli CSV, a kierunek każdego zestawu pokazuje strzałka
  na warstwie NAGLOSNIENIE_KIERUNEK.

Współrzędne w tabeli to punkt odniesienia MAPP 3D (sprawdzone w MAPP 3D 1.26.1):
* Individual Loudspeaker — „Front of Loudspeaker” (domyślny w MAPP 3D): środek przedniej
  ściany skrzyni — tak MAPP 3D zapisuje położenie w pliku projektu,
* Groundstacked Loudspeaker System — „Front”: przód podstawy, środek szerokości, podłoga stosu,
* Flown Loudspeaker System (grono, arrays.py) — „Front” ramy: przód skrzyń, 0,04 m nad górną
  skrzynią przy ramie MG-MINA forward; LINA na ramie MG-MINA (meyer.py) — 0,04 m nad przodem górnej skrzyni w jej
  układzie, kąt górnej skrzyni (pod ramą albo w stosie na ramie) jako pochylenie ramy.
MAPP 3D obraca głośnik wokół punktu odniesienia: najpierw y (Tilt, dodatni w dół),
potem z (Pan) — tak samo jak wizualizator (obrót wokół Z · pochylenie wokół lokalnego Y).
Skrzynie z ramą do gron w katalogu (np. LINA) są jednym gronem z kątami między skrzyniami —
także na subie (w MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC). Bez ramy
i bez systemu Groundstacked stos idzie do tabeli skrzynia po skrzyni.
Ten sam zestaw obiektów trafia do gotowego projektu .mapp (export_mapp_project.py).

MAPP 3D liczy tylko głośniki Meyer Sound. Głośniki punktowe innych producentów
dostają w tabeli model zastępczy (domyślnie ULTRA-X40) do szacunków.
"""

from __future__ import annotations

import csv
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path

import ezdxf
import numpy as np
from ezdxf import bbox as dxf_bbox

from .arrays import array_reference, speaker_array
from .meyer import CASTER_LIFT as MEYER_CASTER_LIFT
from .meyer import describe as meyer_describe
from .meyer import mapp_frame as meyer_mapp_frame
from .meyer import point as meyer_point
from .meyer import rig as meyer_rig
from .export_mapp_project import (PROCESSOR, assign_outputs, audience_zones, export_mapp_project, microphones,
                                  output_labels)
from .geometry import Geometry, Part, speaker_laid
from .structures import QSC_KS_SIDE
from .layout import RectTable, RoundTable, rect_table_chairs, round_table_chairs
from .scene import Scene, SpeakerCabinet, item_matrix, speaker_cabinets

LAYER_NAMES = {
    "Scena": ("SCENA", 8),
    "Ekran LED": ("EKRAN_LED", 5),
    "Konstrukcje": ("KONSTRUKCJE", 9),
    "Oświetlenie": ("OSWIETLENIE", 2),
    "Nagłośnienie": ("NAGLOSNIENIE", 1),
    "Meble": ("MEBLE", 3),
    "Parkiet": ("PARKIET", 4),
    "Efekty i dodatki": ("EFEKTY", 6),
}
AIM_LAYER = ("NAGLOSNIENIE_KIERUNEK", 1)
ORIGIN_LAYER = ("ODNIESIENIE_0", 7)
DEFAULT_PROXY = "ULTRA-X40 (110 x 50)"
PLACEMENT = {"ground": "stos (od dołu)", "stand": "na statywie", "flown": "podwieszenie (od góry)"}
MAPP_INDIVIDUAL = "Individual Loudspeaker"
MAPP_GROUNDSTACK = "Groundstacked Loudspeaker System"
MAPP_FLOWN = "Flown Loudspeaker System"
REF_FRONT_FACE = "Front of Loudspeaker"
REF_SYSTEM = "Front"
FACING = {False: "przodem", True: "tyłem"}
POLARITY = {False: "+", True: "−"}


def _turned(angle: float) -> float:
    """Kąt obrócony o 180° w zakresie (−180°, 180°]."""
    a = (angle + 180.0) % 360.0
    return round(a - 360.0 if a > 180.0 else a, 4)


def _processing_groups(name: str, cabinets: list[SpeakerCabinet]) -> dict[tuple[float, bool], str]:
    """Zestaw (osobne wyjście procesora) dla ustawień skrzyń elementu (u437): 0 ms i polaryzacja + — nazwa elementu; inne
    ustawienia — nazwa z dopiskiem („SUB L TYŁ”, gdy tak ustawione są tylko skrzynie tyłem)."""
    out: dict[tuple[float, bool], str] = {}
    used: Counter = Counter()
    for c in cabinets:
        key = c.processing()
        if key in out:
            continue
        if key == (0.0, False):
            out[key] = name
            continue
        same = [o for o in cabinets if o.processing() == key]
        base = f"{name} {'TYŁ' if all(o.rear for o in same) else 'OPÓŹN.' if c.delay else 'POL. −'}"
        used[base] += 1
        out[key] = base if used[base] == 1 else f"{base} {used[base]}"
    return out


def ascii_layer(name: str, prefix: str = "") -> str:
    text = name.replace("ł", "l").replace("Ł", "L")
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"[^A-Za-z0-9_-]+", "_", text).strip("_").upper() or "WARSTWA"
    return (prefix + text)[:60]


def _box_lines(bounds: np.ndarray, matrix: np.ndarray) -> list[tuple[np.ndarray, np.ndarray]]:
    lo, hi = bounds
    corners = np.array([[x, y, z, 1.0] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
    # kolejność: indeks = 4*ix + 2*iy + iz
    world = (matrix @ corners.T).T[:, :3]
    idx = {(ix, iy, iz): 4 * ix + 2 * iy + iz for ix in (0, 1) for iy in (0, 1) for iz in (0, 1)}
    edges = []
    for a, b in [((0, 0, 0), (1, 0, 0)), ((0, 1, 0), (1, 1, 0)), ((0, 0, 1), (1, 0, 1)), ((0, 1, 1), (1, 1, 1)),
                 ((0, 0, 0), (0, 1, 0)), ((1, 0, 0), (1, 1, 0)), ((0, 0, 1), (0, 1, 1)), ((1, 0, 1), (1, 1, 1)),
                 ((0, 0, 0), (0, 0, 1)), ((1, 0, 0), (1, 0, 1)), ((0, 1, 0), (0, 1, 1)), ((1, 1, 0), (1, 1, 1))]:
        edges.append((world[idx[a]], world[idx[b]]))
    return edges


def _polygon(points: list[np.ndarray]) -> list[tuple[np.ndarray, np.ndarray]]:
    return [(points[i], points[(i + 1) % len(points)]) for i in range(len(points))]


def _transform(matrix: np.ndarray, pts) -> list[np.ndarray]:
    arr = np.asarray(pts, dtype=float)
    hom = np.hstack([arr, np.ones((len(arr), 1))])
    return list((matrix @ hom.T).T[:, :3])


def _chair_squares(matrix: np.ndarray, chairs, size: float, z: float) -> list[tuple[np.ndarray, np.ndarray]]:
    h = size / 2
    out = []
    for c in chairs:
        local = item_matrix(c.x, c.y, 0.0, c.rz)
        sq = _transform(matrix @ local, [(-h, -h, z), (h, -h, z), (h, h, z), (-h, h, z)])
        out += _polygon(sq)
    return out


def part_lines(part: Part, geo: Geometry) -> list[tuple[np.ndarray, np.ndarray]]:
    if part.outline == "none":
        return []
    if part.outline == "circle_table":
        t = RoundTable(**{k: v for k, v in part.item.params.items() if k in RoundTable.__dataclass_fields__})
        n = 32
        ring = [(t.diameter / 2 * math.cos(2 * math.pi * k / n), t.diameter / 2 * math.sin(2 * math.pi * k / n),
                 t.height) for k in range(n)]
        return _polygon(_transform(part.matrix, ring)) + _chair_squares(part.matrix, round_table_chairs(t),
                                                                        t.chair_size, 0.46)
    if part.outline == "rect_table":
        t = RectTable(**{k: v for k, v in part.item.params.items() if k in RectTable.__dataclass_fields__})
        w, L = t.width / 2, t.length / 2
        top = _transform(part.matrix, [(-w, -L, t.height), (w, -L, t.height), (w, L, t.height), (-w, L, t.height)])
        return _polygon(top) + _chair_squares(part.matrix, rect_table_chairs(t), t.chair_size, 0.46)
    mesh = geo.mesh(part.geom_key)
    return _box_lines(mesh.bounds, part.matrix)


def _unique_names(bases: list[str], keep_first: bool = False) -> list[str]:
    """Nazwy bez powtórzeń (u463): powtórzona nazwa — z numerem w nawiasie („System Liniowy - LINA (2)”), w kolejności sceny;
    nazwy pojedyncze (i z `keep_first` — pierwsze wystąpienie) bez zmian."""
    repeated = Counter(bases)
    used = {b for b in bases if repeated[b] == 1 or keep_first}
    counts: Counter = Counter()
    out = []
    for base in bases:
        if repeated[base] == 1 or (keep_first and not counts[base]):
            counts[base] += 1
            out.append(base)
            continue
        while True:
            counts[base] += 1
            name = f"{base} ({counts[base]})"
            if name not in used:
                break
        used.add(name)
        out.append(name)
    return out


def speaker_rows(scene: Scene) -> list[dict]:
    """Obiekty do wstawienia w MAPP 3D, po jednym wierszu na obiekt.

    X, Y, Z to położenie punktu odniesienia MAPP 3D (opis na początku modułu). Stos ze skrzyń
    tego samego modelu jest jednym systemem Groundstacked, jeśli katalog podaje
    `mapp.groundstack` (nazwę elementu nad podstawą w MAPP 3D). Skrzynie z ramą do gron
    (`mapp.array_frame`) są jednym gronem — Flown Loudspeaker System z ramą i kątami
    (`params["array"] = False` — skrzynie osobno). Pozostałe skrzynie są osobnymi
    Individual Loudspeaker.
    """
    rows = []
    speakers = scene.by_kind("speaker")
    # Nazwy bez powtórzeń (u463): MAPP 3D rozpoznaje głośniki po nazwie i gUID (z nazwy) — kilka elementów o tej samej nazwie
    # (np. trzy „System Liniowy - LINA”) dawało te same gUID i MAPP 3D wczytywał tylko pierwszy; też osobne wyjścia procesora.
    set_names = _unique_names([item.params.get("mapp_name") or item.name for item in speakers])
    for item, name in zip(speakers, set_names):
        entry = scene.entry(item)
        mapp = entry.mapp if entry else {}
        model = mapp.get("model")
        proxy = None if model else (mapp.get("proxy") or DEFAULT_PROXY)
        count = int(item.params.get("count", 1))
        stack = item.params.get("stack", "ground")
        size = entry.size_m if entry else {"d": 0.4, "h": 0.5}
        depth, height = size["d"], size["h"]
        matrix = item.matrix()

        def row(nazwa: str, typ: str, punkt: str, elementy: str, liczba: int, local) -> dict:
            x, y, z = (float(round(v, 4)) for v in _transform(matrix, [local])[0])
            return {
                "nazwa": nazwa,
                "zestaw": name,
                "typ_mapp": typ,
                "model_mapp": model or proxy,
                "elementy": elementy,
                "element_nad_podstawa": element if typ == MAPP_GROUNDSTACK else "",
                "rama": arr.frame if typ == MAPP_FLOWN else "",
                "katy": list(arr.splays) if typ == MAPP_FLOWN else [],
                "punkt_odniesienia": punkt,
                "sprzet": entry.label() if entry else item.name,
                "id_sprzetu": entry.equipment_id if entry and entry.equipment_id else "",
                "zastepstwo": "" if model else f"tak — szacunek na parametrach {proxy}",
                "liczba": liczba,
                "ustawienie": item.params.get("placement") or PLACEMENT.get(stack, stack),
                "x": x, "y": y, "z": z,
                "obrot_z": item.rz, "pochylenie": item.tilt,
                "rola": item.params.get("role", ""),
                # Skrzynie w stosie (u437): kierunek i ustawienia wyjścia procesora (opóźnienie, polaryzacja).
                "kierunek": FACING[False], "opoznienie_ms": 0.0, "polaryzacja": POLARITY[False],
            }

        arr = speaker_array(item, entry)
        if arr and arr.rig:
            # LINA na ramie MG-MINA (meyer.py): kąt górnej skrzyni jako pochylenie ramy, punkt ramy nad przodem górnej skrzyni.
            top, katy, reference = meyer_mapp_frame(arr.rig)
            r = row(name, MAPP_FLOWN, REF_SYSTEM, meyer_describe(arr.rig, arr.frame), count, reference)
            r["katy"] = katy
            r["pochylenie"] = round(item.tilt + top, 4)
            rows.append(r)
            continue
        if arr:
            angles = ", kąty " + " / ".join(f"{_pl(a, 1)}°" for a in arr.splays) if any(arr.splays) else ""
            unchecked = "" if arr.checked else " (rama i skok skrzyń nie sprawdzone w MAPP 3D)"
            rows.append(row(name, MAPP_FLOWN, REF_SYSTEM, f"rama {arr.frame}, {count} × {model}{angles}{unchecked}",
                            count, array_reference(arr, depth, stack == "flown")))
            continue
        # 900-LFC na wózku MCF-900 (meyer.py): stos wyżej o wózek; LINA na jarzmie MYA albo uchwycie U MUB (u438) — skrzynie osobno
        # w położeniach i kątach z olinowania (uchwytu w MAPP 3D nie sprawdzono).
        rig = meyer_rig(item, entry) if entry else None
        hardware = rig.hardware if rig else None
        element = mapp.get("groundstack") if model and not hardware else None
        element = element if count > 1 and stack == "ground" else None
        lift = MEYER_CASTER_LIFT if rig and rig.caster else 0.0
        on_caster = ", na wózku MCF-900" if lift else ""
        if hardware:
            on_caster = f", {hardware.label[0].lower()}{hardware.label[1:]}" + (" na adapterze 35 mm" if hardware.adapter else "")
        # KS212C na boku (u443, structures.QSC_KS_SIDE): nóżki pod dolną skrzynią, skrzynie co szerokość skrzyni.
        laid = speaker_laid(item, entry)
        if laid:
            on_caster = ", na boku"
        # Skrzynie w stosie (u437, od góry): skrzynia tyłem — osobny Individual Loudspeaker obrócony o 180° (przód skrzyni z tyłu
        # stosu); inne opóźnienie albo polaryzacja — osobne wyjście procesora. System Groundstacked — tylko gdy wszystkie skrzynie
        # stoją przodem z tymi samymi ustawieniami (element skrzyni tyłem w systemie MAPP 3D nie jest sprawdzony).
        # LINA (system liniowy, u444) — skrzynie zawsze przodem, bez osobnych opóźnień i polaryzacji.
        cabinets = [SpeakerCabinet() for _ in range(count)] if rig and rig.model == "LINA" else speaker_cabinets(item, count)
        groups = _processing_groups(name, cabinets)

        def processed(r: dict, c: SpeakerCabinet) -> dict:
            r.update({"zestaw": groups[c.processing()], "kierunek": FACING[c.rear], "opoznienie_ms": c.delay,
                      "polaryzacja": POLARITY[c.invert]})
            return r

        if element and not any(c.rear for c in cabinets) and len(groups) == 1:
            rows.append(processed(row(name, MAPP_GROUNDSTACK, REF_SYSTEM, f"podstawa {model}, wyżej {count - 1} × {element}{on_caster}",
                                      count, (depth / 2, 0.0, lift)), cabinets[0]))
            continue
        flown = stack == "flown"
        for k in range(count):
            c = cabinets[k if flown else count - 1 - k]
            label = f"skrzynia {k + 1} z {count} ({'od góry' if flown else 'od dołu'}){on_caster}" if count > 1 else on_caster[2:]
            if c.rear:
                label = f"{label}, tyłem" if label else "tyłem"
            if hardware:
                # Skrzynie od góry w olinowaniu (bez pochylenia elementu); kąt skrzyni = pochylenie elementu + kąt w olinowaniu.
                pose = rig.cabinets[k if flown else count - 1 - k]
                fx, fz = meyer_point(pose, -depth / 2 if c.rear else depth / 2, 0.0)
                local, angle = (fx, 0.0, fz), item.tilt + pose.a
            elif laid:
                middle = QSC_KS_SIDE["height"] - QSC_KS_SIDE["pitch"] + (k + 0.5) * QSC_KS_SIDE["pitch"]
                local, angle = (-depth / 2 if c.rear else depth / 2, 0.0, middle), item.tilt
            else:
                middle = (k + 0.5) * height + lift
                local, angle = (-depth / 2 if c.rear else depth / 2, 0.0, -middle if flown else middle), item.tilt
            r = processed(row(f"{name} {k + 1}" if count > 1 else name, MAPP_INDIVIDUAL, REF_FRONT_FACE, label, 1, local), c)
            r["pochylenie"] = round(angle, 4)
            if c.rear:
                r["obrot_z"] = _turned(item.rz)
                r["pochylenie"] = round(-angle, 4)
            rows.append(r)
    # Skrzynie osobno (nazwa zestawu i numer) też bez powtórzeń — np. element „A 1” obok skrzyni 1 elementu „A”.
    for r, unique in zip(rows, _unique_names([r["nazwa"] for r in rows], keep_first=True)):
        r["nazwa"] = unique
    outputs, _ = assign_outputs(rows)
    labels = output_labels(outputs)
    for r in rows:
        r["wyjscie"] = f"{PROCESSOR} / {labels[outputs[r['zestaw']]]}"
    return rows


def _aim_lines(scene: Scene) -> list[tuple[np.ndarray, np.ndarray]]:
    out = []
    for item in scene.by_kind("speaker"):
        entry = scene.entry(item)
        h = entry.size_m["h"] if entry else 0.5
        d = entry.size_m["d"] if entry else 0.4
        count = int(item.params.get("count", 1))
        stack = item.params.get("stack", "ground")
        zc = -count * h / 2 if stack == "flown" else count * h / 2
        m = item.matrix()
        p0, p1, l, r = _transform(m, [(d / 2, 0, zc), (d / 2 + 2.0, 0, zc), (d / 2 + 1.7, 0.15, zc),
                                      (d / 2 + 1.7, -0.15, zc)])
        out += [(p0, p1), (p1, l), (p1, r)]
    return out


def export_mapp(
    scene: Scene,
    parts: list[Part],
    geo: Geometry,
    venue_segments: dict[str, np.ndarray] | None,
    wall_layers: list[str],
    venue_height: float,
    dxf_path: str | Path,
    csv_path: str | Path,
    mapp_path: str | Path | None = None,
    *,
    when=None,
) -> dict:
    doc = ezdxf.new("R2013", setup=False, units=6)
    doc.header["$MEASUREMENT"] = 1
    doc.header["$LUNITS"] = 2
    doc.header["$LUPREC"] = 3
    msp = doc.modelspace()
    used: Counter = Counter()

    def layer(name: str, color: int) -> str:
        if name not in doc.layers:
            doc.layers.add(name, color=color)
        return name

    def add(lines, name: str, color: int) -> None:
        lname = layer(name, color)
        for a, b in lines:
            if np.linalg.norm(np.asarray(b) - np.asarray(a)) < 1e-6:
                continue
            msp.add_line(tuple(map(float, a)), tuple(map(float, b)), dxfattribs={"layer": lname})
            used[lname] += 1

    if venue_segments:
        for vname, segs in venue_segments.items():
            is_wall = vname in wall_layers
            lname = ascii_layer(vname, "SALA_")
            lines = [(s[0], s[1]) for s in segs]
            if is_wall:
                up = np.array([0.0, 0.0, venue_height])
                lines += [(s[0] + up, s[1] + up) for s in segs]
                ends = np.unique(np.round(segs.reshape(-1, 3), 4), axis=0)
                lines += [(p, p + up) for p in ends]
            add(lines, lname, 252 if not is_wall else 7)

    for part in parts:
        name, color = LAYER_NAMES.get(part.layer, (ascii_layer(part.layer), 7))
        add(part_lines(part, geo), name, color)
    add(_aim_lines(scene), *AIM_LAYER)
    o = np.zeros(3)
    add([(o, np.array([1.0, 0, 0])), (np.array([1.0, 0, 0]), np.array([0.85, 0.08, 0])),
         (np.array([1.0, 0, 0]), np.array([0.85, -0.08, 0])), (o, np.array([0, 0.5, 0])),
         (o, np.array([0, 0, 0.5]))], *ORIGIN_LAYER)

    ext = dxf_bbox.extents(msp)
    if ext.has_data:
        doc.header["$EXTMIN"] = ext.extmin
        doc.header["$EXTMAX"] = ext.extmax
        doc.header["$LIMMIN"] = (ext.extmin.x - 1.0, ext.extmin.y - 1.0)
        doc.header["$LIMMAX"] = (ext.extmax.x + 1.0, ext.extmax.y + 1.0)
    doc.saveas(str(dxf_path))

    rows = speaker_rows(scene)
    write_speaker_csv(rows, csv_path)
    report = {"plik_dxf": Path(dxf_path).name, "plik_csv": Path(csv_path).name,
              "linie": int(sum(used.values())), "warstwy": dict(used), "glosniki": rows}
    if mapp_path is not None:
        zones = audience_zones(scene, venue_segments, wall_layers)
        report["projekt"] = export_mapp_project(scene, rows, dxf_path, mapp_path, zones=zones,
                                                mics=microphones(zones), when=when)
    return report


def _pl(value: float, digits: int = 2) -> str:
    text = f"{value:.{digits}f}"
    if float(text) == 0.0:
        text = f"{0.0:.{digits}f}"
    return text.replace(".", ",")


def write_speaker_csv(rows: list[dict], path: str | Path) -> None:
    header = ["Nazwa w MAPP 3D", "Typ w MAPP 3D", "Model w MAPP 3D", "Elementy", "Punkt odniesienia w MAPP 3D",
              "Sprzęt z magazynu", "Zastępstwo", "Liczba skrzyń", "Ustawienie", "X [m]", "Y [m]", "Z [m]",
              "z (Pan) [°]", "y (Tilt, w dół) [°]", "Kierunek", "Procesor / wyjście", "Opóźnienie wyjścia [ms]",
              "Polaryzacja wyjścia", "Rola"]
    with open(path, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(header)
        for r in rows:
            w.writerow([r["nazwa"], r["typ_mapp"], r["model_mapp"], r["elementy"], r["punkt_odniesienia"],
                        r["sprzet"], r["zastepstwo"], r["liczba"], r["ustawienie"],
                        _pl(r["x"], 3), _pl(r["y"], 3), _pl(r["z"], 3), _pl(r["obrot_z"], 1),
                        _pl(r["pochylenie"], 1), r["kierunek"], r["wyjscie"], _pl(r["opoznienie_ms"], 2), r["polaryzacja"], r["rola"]])


def validate_mapp_dxf(path: str | Path) -> dict:
    """Kontrola pliku dla MAPP 3D: wersja 2013, metry, wyłącznie LINE."""
    doc = ezdxf.readfile(str(path))
    auditor = doc.audit()
    types = Counter(e.dxftype() for e in doc.modelspace())
    return {
        "wersja": doc.dxfversion,
        "jednostki": int(doc.header.get("$INSUNITS", 0)),
        "typy": dict(types),
        "tylko_linie": set(types) <= {"LINE"},
        "bledy_audytu": len(auditor.errors),
        "bloki_uzytkownika": [b.name for b in doc.blocks if not b.name.startswith("*")],
    }
