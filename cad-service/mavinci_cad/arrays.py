"""Grona głośników (line array): skrzynie jednego modelu jako jeden system w MAPP 3D.

Głośnik z katalogu z ramą do gron (``mapp.array_frame``, CRM: „Rama do gron w MAPP 3D”) stoi
w scenie jako grono, gdy element ma więcej niż jedną skrzynię — chyba że ``params["array"]``
jest ``False`` (skrzynie osobno). Kąty między skrzyniami: ``params["splays"]`` — jeden kąt na
skrzynię, pierwszy to kąt między ramą a górną skrzynią (domyślnie same zera).

MAPP 3D (sprawdzone w 1.26.1, 05.12.2026):
* LINA nie stoi w systemie Groundstacked na 900-LFC — podstawy z LINA to tylko 750-LFC, a siatki
  MG-MINA nie ma na liście podstaw. Grono z LINA jest więc systemem „Flown Loudspeaker System”
  z ramą „MG-MINA forward” (jak w oknie Insert → Loudspeaker System), także gdy stoi na subie:
  punkt odniesienia ramy ustawiamy tak, żeby dół grona leżał na wierzchu suba;
* „Distance to base” dla 1, 2 i 3 × LINA przy kątach 0°: 0,26 / 0,48 / 0,70 m — skok skrzyń
  0,22 m, punkt odniesienia ramy 0,04 m nad górą pierwszej skrzyni;
* punkt odniesienia „Front” systemu wiszącego leży przy przedniej ścianie skrzyń (środek
  ciężkości 3 × LINA w MAPP 3D: 0,23 m za nim).

Wizualizator rysuje grono tak jak MAPP 3D: skrzynie wiszą od ramy, każda obrócona o sumę kątów
(dodatni = w dół), przednia górna krawędź przy przedniej dolnej krawędzi poprzedniej, co skok.

LINA z ramą MG-MINA (``meyer.py``, jak edytor w CRM): olinowanie QuickFly z rysunków Meyer Sound — skrzynie obracają się
wokół przedniego sworznia GuideALinks, kąty tylko z łączników (0; 0,5; 1–11°), pierwszy kąt to górna LINA pod ramą
(``params["grid"]``: ``"down"`` — 0° albo 5°, ``"up"`` — 5° albo 10°), stos na podłodze stoi na ramie
(``params["ground_frame"]``, kąt dolnej LINA z etykiety ``params["base"]``). W MAPP 3D kąt górnej skrzyni idzie do
pochylenia ramy (kąt między ramą a górną skrzynią 0 — tylko ten sprawdzony), punkt ramy — 0,04 m nad przodem górnej skrzyni.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from . import meyer
from .scene import CatalogEntry, Item

# Skok skrzyń w gronie [m] i położenie punktu odniesienia ramy nad górną skrzynią [m] — z MAPP 3D 1.26.1.
MAPP_ARRAY_PITCH = {"LINA": 0.22}
MAPP_FRAME_OFFSET = {"MG-MINA forward": 0.04}
MAX_SPLAY_DEG = 20.0


@dataclass
class SpeakerArray:
    frame: str
    model: str
    count: int
    pitch: float
    offset: float
    splays: list[float]
    checked: bool  # skok i rama sprawdzone w MAPP 3D (inaczej: wysokość skrzyni z CRM, rama bez przesunięcia)
    rig: meyer.Rig | None = None  # LINA z ramą MG-MINA: olinowanie z rysunków Meyer Sound (meyer.py)


def speaker_array(item: Item, entry: CatalogEntry | None) -> SpeakerArray | None:
    """Grono dla elementu ``speaker`` albo ``None`` (skrzynie osobno lub stos Groundstacked)."""
    if item.kind != "speaker" or entry is None:
        return None
    mapp = entry.mapp or {}
    model, frame = mapp.get("model"), mapp.get("array_frame")
    count = int(item.params.get("count", 1))
    if not model or not frame or count < 2 or item.params.get("array", True) is False:
        return None
    if meyer.meyer_model(entry) == "LINA" and meyer.has_grid(entry):
        rig = meyer.rig(item, entry)
        if rig is None or not rig.array:
            return None
        return SpeakerArray(frame=frame, model=model, count=count, pitch=MAPP_ARRAY_PITCH["LINA"],
                            offset=MAPP_FRAME_OFFSET.get(frame, meyer.MAPP_FRAME_OFFSET),
                            splays=[rig.top if rig.flown else 0.0] + rig.splays, checked=frame in MAPP_FRAME_OFFSET, rig=rig)
    raw = item.params.get("splays")
    splays = [0.0] * count if raw is None else [float(a) for a in raw]
    if len(splays) != count:
        raise ValueError(f"{item.name}: splays musi mieć {count} kątów (jeden na skrzynię).")
    if any(not math.isfinite(a) or a < 0 or a > MAX_SPLAY_DEG for a in splays):
        raise ValueError(f"{item.name}: kąty między skrzyniami od 0 do {MAX_SPLAY_DEG:g}°.")
    checked = model in MAPP_ARRAY_PITCH and frame in MAPP_FRAME_OFFSET
    pitch = MAPP_ARRAY_PITCH.get(model, entry.size_m["h"])
    return SpeakerArray(frame=frame, model=model, count=count, pitch=pitch,
                        offset=MAPP_FRAME_OFFSET.get(frame, 0.0), splays=splays, checked=checked)


def _rot_y(deg: float) -> np.ndarray:
    t = math.radians(deg)
    m = np.eye(4)
    m[:3, :3] = [[math.cos(t), 0, math.sin(t)], [0, 1, 0], [-math.sin(t), 0, math.cos(t)]]
    return m


def _translate(x: float, y: float, z: float) -> np.ndarray:
    m = np.eye(4)
    m[:3, 3] = (x, y, z)
    return m


def array_top(arr: SpeakerArray, flown: bool) -> float:
    """Wysokość górnej krawędzi pierwszej skrzyni w układzie elementu: wiszące — 0 (punkt zawieszenia),
    stojące — dół grona w z=0 przy kątach 0°."""
    return 0.0 if flown else arr.count * arr.pitch


def array_reference(arr: SpeakerArray, depth: float, flown: bool) -> tuple[float, float, float]:
    """Punkt odniesienia ramy MAPP 3D („Front”) w układzie elementu."""
    return (depth / 2, 0.0, array_top(arr, flown) + arr.offset)


def box_matrices(arr: SpeakerArray, depth: float, height: float, flown: bool) -> list[np.ndarray]:
    """Macierze skrzyń grona w układzie elementu (bryła skrzyni: dół w z=0, przód w +X)."""
    pivot = np.array([depth / 2, 0.0, array_top(arr, flown), 1.0])
    angle = 0.0
    out = []
    for k in range(arr.count):
        angle += arr.splays[k]
        rot = _rot_y(angle)
        out.append(_translate(*pivot[:3]) @ rot @ _translate(-depth / 2, 0.0, -height))
        pivot = _translate(*pivot[:3]) @ rot @ np.array([0.0, 0.0, -arr.pitch, 1.0])
    return out
