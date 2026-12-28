"""Model sceny wizualizatora — wspólny format JSON.

Ten sam plik czyta aplikacja na Maca, iPada, przeglądarka klienta i ta usługa.

Układ współrzędnych (jak w MAPP 3D):
    X – od sceny w stronę widowni,
    Y – w lewo patrząc ze sceny (w prawo patrząc z widowni),
    Z – w górę,
    jednostka – metr,
    0,0,0 – środek przedniej krawędzi sceny na poziomie podłogi sali.

Układ lokalny elementu: +X to „przód” (kierunek, w który element jest zwrócony),
Y to szerokość, Z wysokość. ``rz`` obraca element wokół Z (0° = przodem do widowni,
dodatnie w stronę +Y), ``tilt`` pochyla przód w dół (dodatnie = w dół).
"""

from __future__ import annotations

import json
import math
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

FORMAT = "mavinci-wizualizator"
FORMAT_VERSION = 1
COORDINATES = (
    "MAPP 3D: X od sceny w stronę widowni, Y w lewo patrząc ze sceny, Z w górę; metry; "
    "0,0,0 = środek przedniej krawędzi sceny na poziomie podłogi sali"
)

# Rodzaje elementów sceny.
KINDS = {
    "stage",       # scena z podestów (siatka)
    "stairs",      # schody sceniczne
    "led_wall",    # ekran LED z kabinetów
    "truss",       # prosty odcinek kratownicy złożony z segmentów
    "lift",        # wieża / winda
    "fixture",     # urządzenie oświetleniowe
    "speaker",     # głośnik lub stos / zestaw głośników tego samego typu
    "dj_booth",    # stanowisko DJ
    "table_round", # stół okrągły z krzesłami
    "table_rect",  # stół prostokątny z krzesłami
    "dance_floor", # strefa parkietu (tylko rzut)
    "prop",        # inny element: prostopadłościan z wymiarów sprzętu
    "mirror_ball", # kula lustrzana z silnikiem (u452)
    "stanchion",   # słupki z kordonem (u454)
    "tv",          # telewizor na stojaku, nóżkach, ścianie (u460) albo kratownicy (u578), z pochyłem (u578)
    "furniture",   # meble sceniczne i parawany (u471)
    "person",      # postać na scenie z instrumentem (u472)
    "projection_screen",  # ekran projekcyjny zwijany z sufitu (u475)
    "attraction",  # atrakcje: stoły do kasyna, koło ruletki, fotolustro, ścianka dmuchana (u477)
    "scenery",     # scenografia z projektu 2D: boki i góra nad ekranem z nadrukiem (u523)
    "banner",      # plakat 2 × 3 m z tunelami na rurki 35 mm, na statywach Gravity albo podwieszony (u557)
    "dancers",     # bawiący się goście na parkiecie: lista osób z układu CRM (u559)
}

LAYERS = {
    "stage": "Scena",
    "stairs": "Scena",
    "dj_booth": "Scena",
    "led_wall": "Ekran LED",
    "truss": "Konstrukcje",
    "lift": "Konstrukcje",
    "fixture": "Oświetlenie",
    "speaker": "Nagłośnienie",
    "table_round": "Meble",
    "table_rect": "Meble",
    "dance_floor": "Parkiet",
    "prop": "Efekty i dodatki",
    "mirror_ball": "Oświetlenie",
    "stanchion": "Efekty i dodatki",
    "tv": "Ekran LED",
    "furniture": "Meble",
    "person": "Scena",
    "projection_screen": "Ekran LED",
    "attraction": "Efekty i dodatki",
    "scenery": "Efekty i dodatki",
    "banner": "Efekty i dodatki",
    "dancers": "Parkiet",
}


@dataclass
class CatalogEntry:
    """Sprzęt z magazynu CRM sprowadzony do potrzeb wizualizatora.

    size_m: {"w": szerokość (lokalne Y), "d": głębokość (lokalne X), "h": wysokość (Z)}.
    capture: nazwy dla Capture (producent i model w pliku GDTF; nazwa w bibliotece
             Capture po pierwszym dopasowaniu), opcjonalnie tryb DMX z biblioteki Capture:
             dmx_mode (nazwa trybu) i dmx_channels (liczba kanałów).
    mapp:    {"model": model Meyer Sound w MAPP 3D} albo {"proxy": model zastępczy}; przy modelu
             opcjonalnie "groundstack": nazwa elementu nad podstawą w systemie Groundstacked
             MAPP 3D (np. "900-LFC front facing") — bez niej stos idzie skrzynia po skrzyni.
    light:   urządzenie oświetleniowe (u414): {"cells": liczba komórek / sekcji / diod, "layout": "hex" | "line",
             "beam": kąt świecenia [°]} — z karty sprzętu.
    """

    key: str
    name: str
    brand: str | None = None
    model: str | None = None
    equipment_id: str | None = None
    size_m: dict = field(default_factory=lambda: {"w": 0.5, "d": 0.5, "h": 0.5})
    weight_kg: float | None = None
    quantity_owned: int | None = None
    capture: dict = field(default_factory=dict)
    mapp: dict = field(default_factory=dict)
    note: str | None = None
    # Urządzenie oświetleniowe z karty (u414): cells — komórki / sekcje / diody, layout — układ komórek lampy retro, beam — kąt [°].
    light: dict = field(default_factory=dict)
    model_glb: str | None = None  # model 3D z karty sprzętu (GLB po `models.convert_model`), ścieżka do pliku

    def label(self) -> str:
        parts = [p.strip() for p in (self.brand or "", self.model or "") if p and p.strip()]
        return " ".join(parts) if parts else self.name.strip()


@dataclass
class Item:
    kind: str
    name: str
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    rz: float = 0.0
    tilt: float = 0.0
    catalog: str | None = None
    params: dict = field(default_factory=dict)
    layer: str | None = None
    id: str = field(default_factory=lambda: str(uuid.uuid4()))

    def __post_init__(self) -> None:
        if self.kind not in KINDS:
            raise ValueError(f"Nieznany rodzaj elementu: {self.kind}")
        if not self.layer:
            self.layer = LAYERS[self.kind]

    def matrix(self) -> np.ndarray:
        """Macierz 4×4: przesunięcie · obrót wokół Z · pochylenie wokół lokalnego Y."""
        return item_matrix(self.x, self.y, self.z, self.rz, self.tilt)


# Opóźnienie skrzyni [ms] — jak wyjście procesora GALAXY (u437).
SPEAKER_DELAY_MAX_MS = 1000.0


@dataclass
class SpeakerCabinet:
    """Skrzynia głośnika w stosie (u437): tyłem (obrót o 180° wokół jej środka — kardioida), opóźnienie [ms] i odwrócona
    polaryzacja wyjścia procesora dla MAPP 3D."""

    rear: bool = False
    delay: float = 0.0
    invert: bool = False

    def processing(self) -> tuple[float, bool]:
        return self.delay, self.invert


def speaker_cabinets(item: Item, count: int) -> list[SpeakerCabinet]:
    """Ustawienia skrzyń od góry, jak w CRM (``speakerCabinets``): ``params["rear"]`` i ``["invert"]`` — listy true/false,
    ``["delays"]`` — milisekundy, po jednej wartości na skrzynię (jak kąty grona); brak — przodem, 0 ms, polaryzacja +."""
    p = item.params

    def flags(key: str) -> list[bool]:
        raw = p.get(key)
        if raw is None:
            return [False] * count
        if not isinstance(raw, list) or len(raw) != count or any(not isinstance(v, bool) for v in raw):
            raise ValueError(f"{item.name}: {key} musi być listą {count} wartości true/false (jedna na skrzynię, od góry).")
        return list(raw)

    rear, invert = flags("rear"), flags("invert")
    raw = p.get("delays")
    delays = [0.0] * count
    if raw is not None:
        if not isinstance(raw, list) or len(raw) != count:
            raise ValueError(f"{item.name}: delays musi być listą {count} opóźnień w ms (jedno na skrzynię, od góry).")
        delays = []
        for v in raw:
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= SPEAKER_DELAY_MAX_MS:
                raise ValueError(f"{item.name}: opóźnienie skrzyni od 0 do {SPEAKER_DELAY_MAX_MS:g} ms.")
            delays.append(round(float(v), 2))
    return [SpeakerCabinet(r, d, i) for r, d, i in zip(rear, delays, invert)]


def item_matrix(x: float, y: float, z: float, rz: float = 0.0, tilt: float = 0.0) -> np.ndarray:
    a = math.radians(rz)
    t = math.radians(tilt)
    rot_z = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
    rot_y = np.array([[math.cos(t), 0, math.sin(t)], [0, 1, 0], [-math.sin(t), 0, math.cos(t)]])
    m = np.eye(4)
    m[:3, :3] = rot_z @ rot_y
    m[:3, 3] = (x, y, z)
    return m


@dataclass
class Scene:
    name: str
    items: list[Item] = field(default_factory=list)
    catalog: dict[str, CatalogEntry] = field(default_factory=dict)
    venue: dict | None = None
    notes: list[str] = field(default_factory=list)

    def add(self, item: Item) -> Item:
        if item.catalog and item.catalog not in self.catalog:
            raise KeyError(f"Brak pozycji katalogu {item.catalog!r} dla {item.name!r}")
        self.items.append(item)
        return item

    def entry(self, item: Item) -> CatalogEntry | None:
        return self.catalog.get(item.catalog) if item.catalog else None

    def by_kind(self, *kinds: str) -> list[Item]:
        return [i for i in self.items if i.kind in kinds]

    # --- JSON -------------------------------------------------------------------------
    def to_json(self) -> dict:
        return {
            "format": FORMAT,
            "version": FORMAT_VERSION,
            "coordinates": COORDINATES,
            "name": self.name,
            "venue": self.venue,
            "catalog": {k: {f: x for f, x in asdict(v).items() if not (f == "model_glb" and x is None)}
                        for k, v in sorted(self.catalog.items())},
            "items": [asdict(i) for i in self.items],
            "notes": list(self.notes),
        }

    def save(self, path: str | Path) -> None:
        Path(path).write_text(json.dumps(self.to_json(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    @classmethod
    def from_json(cls, data: dict) -> "Scene":
        if data.get("format") != FORMAT:
            raise ValueError("To nie jest plik sceny wizualizatora Mavinci.")
        if int(data.get("version", 0)) > FORMAT_VERSION:
            raise ValueError("Plik sceny pochodzi z nowszej wersji wizualizatora.")
        catalog = {k: CatalogEntry(**v) for k, v in (data.get("catalog") or {}).items()}
        scene = cls(name=data.get("name") or "Scena", catalog=catalog, venue=data.get("venue"),
                    notes=list(data.get("notes") or []))
        for raw in data.get("items") or []:
            scene.add(Item(**raw))
        return scene

    @classmethod
    def load(cls, path: str | Path) -> "Scene":
        return cls.from_json(json.loads(Path(path).read_text(encoding="utf-8")))


def catalog_from_crm(rows: list[dict], overrides: dict[str, dict]) -> dict[str, CatalogEntry]:
    """Buduje katalog z wierszy equipment_items (CRM).

    ``overrides[key]`` musi zawierać ``equipment_id`` i ``axes`` — jak wymiary z CRM
    (width / height / length w cm) mapują się na w/d/h wizualizatora, np.
    {"w": "width", "d": "length", "h": "height"}. Może nadpisać ``size_m``,
    dodać ``capture``, ``mapp`` i ``note``.
    """

    by_id = {row["id"]: row for row in rows}
    out: dict[str, CatalogEntry] = {}
    for key, spec in overrides.items():
        row = by_id.get(spec["equipment_id"])
        if row is None:
            raise KeyError(f"Brak sprzętu {spec['equipment_id']} w danych z CRM ({key}).")
        dims = row.get("dimensions_cm") or {}
        size = spec.get("size_m")
        if size is None:
            axes = spec["axes"]
            size = {}
            for axis in ("w", "d", "h"):
                value = dims.get(axes[axis])
                if value in (None, 0):
                    raise ValueError(f"{key}: brak wymiaru {axes[axis]} w CRM — podaj size_m.")
                size[axis] = round(float(value) / 100.0, 4)
        weight = row.get("weight_kg")
        out[key] = CatalogEntry(
            key=key,
            name=(row.get("name") or "").strip(),
            brand=(row.get("brand") or "").strip() or None,
            model=(row.get("model") or "").strip() or None,
            equipment_id=row["id"],
            size_m=size,
            weight_kg=float(weight) if weight not in (None, "") else None,
            quantity_owned=row.get("total_quantity"),
            capture=spec.get("capture", {}),
            mapp=spec.get("mapp", {}),
            note=spec.get("note"),
        )
    return out


VISUAL_CATALOG_FORMAT = "mavinci-visual-catalog"
VISUAL_CATALOG_VERSION = 1


@dataclass
class VisualCatalog:
    """Katalog wizualizatora z CRM (karta sprzętu → „Wizualizacja”, tabela equipment_visual_profiles).

    entries:  pozycje katalogu (klucz = id sprzętu w CRM),
    kinds:    rodzaj elementu sceny dla każdej pozycji (``Item.kind``),
    defaults: domyślne ``Item.params`` (mocowanie i bryła urządzenia, ustawienie głośnika),
    skipped:  sprzęt pominięty, z powodem (np. brak wymiaru na karcie).
    """

    entries: dict[str, CatalogEntry]
    kinds: dict[str, str]
    defaults: dict[str, dict]
    skipped: dict[str, list[str]]


def catalog_from_visual(data: dict, *, strict: bool = True) -> VisualCatalog:
    """Czyta katalog wizualizatora wygenerowany w CRM (``visualCatalog`` w
    ``src/lib/CRM/equipment/visualProfile.ts``, plik JSON w formacie ``mavinci-visual-catalog``).

    Wymiary, typy Capture i modele MAPP 3D liczy CRM — tak samo jak ``catalog_from_crm``.
    ``strict`` — błąd, gdy któryś sprzęt nie ma kompletu wymiarów; bez niego taki sprzęt
    trafia do ``skipped``.
    """

    if data.get("format") != VISUAL_CATALOG_FORMAT:
        raise ValueError("To nie jest katalog wizualizatora z CRM Mavinci.")
    if int(data.get("version", 0)) > VISUAL_CATALOG_VERSION:
        raise ValueError("Katalog wizualizatora pochodzi z nowszej wersji CRM.")
    entries: dict[str, CatalogEntry] = {}
    kinds: dict[str, str] = {}
    defaults: dict[str, dict] = {}
    skipped: dict[str, list[str]] = {}
    for item in data.get("items") or []:
        raw = dict(item.get("catalog") or {})
        key = str(raw.get("key") or item.get("equipmentId") or "")
        problems = [str(p) for p in item.get("problems") or []]
        kind = item.get("kind")
        if kind not in KINDS:
            problems.append(f"Nieznany rodzaj elementu: {kind}")
        if not key:
            problems.append("Brak identyfikatora sprzętu.")
        if raw.get("size_m") is None and not problems:
            problems.append("Brak wymiarów.")
        if problems:
            skipped[key or "?"] = problems
            continue
        entries[key] = CatalogEntry(**{name: raw[name] for name in CatalogEntry.__dataclass_fields__ if name in raw})
        kinds[key] = kind
        defaults[key] = dict(item.get("defaults") or {})
    if strict and skipped:
        details = "; ".join(f"{key}: {' '.join(problems)}" for key, problems in skipped.items())
        raise ValueError(f"Katalog wizualizatora ma sprzęt bez kompletu danych — {details}")
    return VisualCatalog(entries=entries, kinds=kinds, defaults=defaults, skipped=skipped)
