/*
 * Wizualizacje (osobna sekcja menu, `visualizations`, migracja 20261212190000, docs/wizualizator.md → „Wizualizacje”):
 * scena na rzucie obiektu. Elementy stoją w układzie rzutu (metry jak w DXF rzutu, kierunek w stopniach: 0° = oś +X
 * rzutu, przeciwnie do wskazówek zegara). Scena (element `stage`) wyznacza punkt 0 i kierunek widowni — przy przeliczeniu
 * (`cadScene`) wszystko przechodzi do układu wizualizatora (cad-service: 0,0 = środek przedniej krawędzi sceny, +X do
 * widowni, jak w MAPP 3D). Bez rzutu obiektu scena ma salę z wymiarów (`room`: długość wzdłuż X, szerokość wzdłuż Y, wysokość;
 * środek sali w 0,0) — z sal lokalizacji albo wpisaną szacunkowo. Ten sam moduł w CRM i na serwerze; Mac ma kopię reguł
 * w `Visualizations/VisualizationModels.swift`.
 */

import {
  FLOOR_ZONE_DEFAULT, ROOM_MAX_SHAPES, checkRoomShape, composeRoomRegion, regionTriangles, roomShapeRing, segmentsBounds, type RoomRegion,
  type SceneRoomShape,
} from './visualizationRoomShapes';
import { checkDecorConfig, decorBom, decorInfo, decorKey, type DecorConfig } from './visualizationDecor';
import { LIBRARY_MODELS, libraryModel } from './visualizationLibrary';
import { QSC_KS_SIDE } from './visualizationQsc';
import { LFC_STACK, formatSplays, meyerHardware, meyerModel, meyerRig } from './visualizationMeyer';
import { BUFFET_WARE, buffetLayout, buffetTop, checkTableDressing, tableDressingCad, tableWarehouse } from './visualizationTableware';
import {
  FURNITURE, FURNITURE_PRESETS, FURNITURE_TYPES, SCREEN_STYLES, furnitureCardType, furnitureFootprint, furnitureOf, screenCardStyle,
} from './visualizationFurniture';
import { PEOPLE, PERSON_ROLES, personBounds, personOf, personRoleLabel } from './visualizationPeople';
import { DANCERS, dancersCad, dancersFootprint, dancersOf, dancersTop } from './visualizationDancers';
import {
  DJ_GEARS, DJ_GEAR_CARD_KEYS, FLX10, GRAVITY_DESK, djDeskBounds, djDeskOf, djDeskTop, djGearCardIds, djGearWarehouse,
} from './visualizationDjDesk';
import { ROLL_CASINGS, ROLL_FORMATS, ROLL_SCREEN, rollScreenFootprint, rollScreenOf } from './visualizationRollScreen';
import {
  ATTRACTION, ATTRACTION_TYPES, LAMP_SIDES, attractionCardType, attractionCards, attractionFootprint, attractionLabel, attractionOf, attractionTop,
  type AttractionType,
} from './visualizationAttractions';
import {
  SCENERY, SCENERY_PIECES, SCENERY_SIDES, sceneryAnchor, sceneryFootprint, sceneryLabel, sceneryOf, sceneryPreset, sceneryTop,
} from './visualizationScenery';
import { BANNER, BANNER_MOUNTS, bannerFootprint, bannerOf, bannerPreset, bannerStands, bannerTopExtra } from './visualizationBanner';
import { FALLING_STAR, FALLING_STAR_CARD_KEYS, FALLING_STAR_PIECE, fallingStarCardIds, fallingStarWarehouse } from './visualizationFallingStar';
import { checkFixtureGobo, checkFixtureLight, checkSceneLighting, fixtureAim, goboFile, isGoboKey, type SceneLighting } from './visualizationLights';
import {
  REVUE_150, revueHeight, revueModel, MATRIX_3WW, MATRIX_WALL, fixtureUnits, matrixHeight, matrixModel, matrixWallOf,
  barStandOffset, barUprightBounds, barUprightHeight, fixtureMount,
  BEE_EYE_K10, BSW_350, bswHeight, bswModel, headModel, headModelHeight, headModelSize, GRAVITY_POLE_RANGE, TRUSS, TRUSS_BASES, TRUSS_PLATES, TRUSS_SEGMENTS, beeEyeHeight, beeEyeModel, defaultAim, fixtureKind,
  fixtureSpec, gravityPoleFor, GRAVITY, GRAVITY_PLATE_TOP, STAND_POLES, STAND_POLE_KINDS, gravityPole, type StandPole,
  MIRROR_BALL, MIRROR_BALL_LIMITS, STANCHION, STANCHION_POSTS, STANCHION_ROPES, mirrorBallChainOf, mirrorBallDiameter, mirrorBallMotorOf, portmanHeight,
  portmanModel,
  stanchionLength, stanchionOf, towerHeight, towerSegmentKey, type StairsCover, type TowerBase, type TrussBase,
  TRUSS_CORNER, trussCornerPoint, type TrussCornerKind, type TrussCornerPlane,
  TV, TV_STANDS, tvCardInches, tvFootprint, tvMountOf, tvRails, tvSpec, tvTop, type TvLibrary, type TvSpec, DJ_BOOTH, djBoothLook,
} from './visualizationStructures';

export const VISUALIZATION_SCENE_FORMAT = 'mavinci-wizualizacja';
export const VISUALIZATION_SCENE_VERSION = 1;
export const VISUALIZATION_BUCKET = 'visualizations';
export const VISUALIZATION_MAX_ITEMS = 1500;
/** Pliki wizualizacji kopiowane do plików eventu („Wyślij do magazynu”), w tej kolejności. */
export const VISUALIZATION_WAREHOUSE_FILES = [
  'capture_mvr', 'mapp3d', 'mapp3d_glosniki', 'rzut_png', 'widok_scena', 'widok_calosc', 'scena_usdz', 'web_glb',
] as const;
export const VISUALIZATION_EVENT_FOLDER = 'Wizualizacja';

export type SceneKind =
  | 'stage' | 'stairs' | 'led_wall' | 'truss' | 'lift' | 'fixture' | 'speaker' | 'dj_booth'
  | 'table_round' | 'table_rect' | 'buffet' | 'seating' | 'dance_floor' | 'decor' | 'composition' | 'prop' | 'column' | 'window' | 'door'
  | 'audience' | 'speaker_line' | 'mirror_ball' | 'stanchion' | 'tv' | 'furniture' | 'person' | 'projection_screen' | 'attraction' | 'scenery'
  | 'banner' | 'dancers';

export type SceneParamValue = number | string | boolean;

export interface SceneItem {
  id: string;
  kind: SceneKind;
  name: string;
  /** Sprzęt z magazynu (`equipment_items.id`, klucz katalogu wizualizatora); stoły i parkiet — `null`. */
  equipmentId: string | null;
  /** Położenie w układzie rzutu [m]: scena — środek przedniej krawędzi, reszta — środek elementu. */
  x: number;
  y: number;
  /** Wysokość podstawy [m] (kratownica — środek przekroju). */
  z: number;
  /** Kierunek przodu w stopniach (0° = +X rzutu). Scena — kierunek widowni. */
  rotation: number;
  /** Pochylenie przodu w dół [°] (głośniki). */
  tilt: number;
  params: Record<string, SceneParamValue>;
  /** Grupy elementu od najwyższej do najniższej (grupy w grupach, ⌘G); brak — element poza grupami. */
  groups?: string[];
  /**
   * Blokada (u461, kłódka): elementu nie da się przesunąć, obrócić ani usunąć w widoku, strzałkami, wyrównaniem ani z panelu —
   * do odblokowania; parametry (kąty, grafika, światło) zostają do zmiany. Kopie nie są zablokowane.
   */
  locked?: boolean;
  /**
   * Kompozycja dekoracji (rodzaj `composition`, `visualizationDecor.ts`): kopia ustawień — wazon albo świecznik i pióra
   * z magazynu; `params.library` — kompozycja z biblioteki, z której ją wstawiono.
   */
  decor?: DecorConfig;
}

/**
 * Sala bez rzutu obiektu: prostokąt długość × szerokość ze środkiem w 0,0 rzutu albo własny kształt (`outline` — wierzchołki
 * w układzie rzutu, `arcs` — łuk każdej ściany od wierzchołka i do i+1: strzałka łuku w metrach, dodatnia na zewnątrz sali).
 * Przy kształcie długość i szerokość to wymiary obrysu. Obszary dodawane, odejmowane i części wspólne — `scene.shapes`
 * (`visualizationRoomShapes.ts`): sala bazowa zostaje.
 */
export interface SceneRoom {
  /** Długość wzdłuż osi X rzutu [m]. */
  length: number;
  /** Szerokość wzdłuż osi Y rzutu [m]. */
  width: number;
  /** Wysokość do sufitu [m]. */
  height: number;
  /** Sale z karty lokalizacji, z których wzięto wymiary (puste — wymiary wpisane szacunkowo). */
  rooms: string[];
  outline?: [number, number][] | null;
  arcs?: number[] | null;
}

/** Oś symetrii sceny: punkt i kierunek (jak kierunek sceny — od sceny do widowni). */
export interface SceneAxis {
  x: number;
  y: number;
  rotation: number;
}

/**
 * Linia odniesienia (u398): prosta przez dwa punkty rzutu (zwykle ściana wskazana na widoku, np. ściana przy ekranie) — od niej
 * liczą się odległości elementów (najbliższa krawędź i środek). Strona dodatnia — po lewej od kierunku 1 → 2 (strona sali).
 */
export interface SceneReference {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Podłoga sali (u399): rodzaj i kolor — w edytorze wzór (deski 15 × 120 cm, płytki 60 × 60 cm z fugą, wykładzina, beton),
 * w plikach wizualizatora wzór kolorów (`geometry.floor_pattern_mesh`). Brak — podłoga jasna, jak dotąd. Od u407 także
 * „Ze zdjęcia”: wycięta ze zdjęcia próbka podłogi (PNG w magazynie wizualizacji, jak grafiki ekranów) powtarzana co wymiar
 * próbki na podłodze; ta sama podłoga może być nawierzchnią parkietu (`params.floor_*`).
 */
export type FloorKind = 'wood' | 'tile' | 'carpet' | 'concrete' | 'photo';
export const FLOOR_KINDS: { value: FloorKind; label: string; color: string }[] = [
  { value: 'wood', label: 'Drewno (deski)', color: '#a47148' },
  { value: 'tile', label: 'Płytki 60 × 60 cm', color: '#d8d4cc' },
  { value: 'carpet', label: 'Wykładzina / dywan', color: '#4b5160' },
  { value: 'concrete', label: 'Beton / żywica', color: '#a9a7a2' },
  { value: 'photo', label: 'Ze zdjęcia (próbka)', color: '#b9b4ab' },
];
export interface SceneFloor {
  kind: FloorKind;
  /** `#rrggbb`; brak — kolor domyślny rodzaju. Ze zdjęcia — średni kolor próbki (tło do wczytania obrazu). */
  color?: string;
  /** Ze zdjęcia (u407): próbka — ścieżka PNG w magazynie wizualizacji (`grafika/…png`). */
  image?: string;
  /** Ze zdjęcia: wymiar próbki na podłodze [m] — `x` wzdłuż osi X rzutu (parkiet: wzdłuż jego długości), `y` w poprzek. */
  tile?: { x: number; y: number };
}
/** Wymiar próbki podłogi na podłodze [m] i najdłuższy bok próbki po przygotowaniu [px] (u407). */
export const FLOOR_TILE_LIMITS = { min: 0.05, max: 20 };
export const FLOOR_SAMPLE_MAX_PX = 1024;

/** Kolor podłogi: własny albo domyślny rodzaju. */
export const floorColor = (floor: SceneFloor) =>
  (floor.color && /^#[0-9a-f]{6}$/i.test(floor.color) ? floor.color.toLowerCase() : FLOOR_KINDS.find((k) => k.value === floor.kind)?.color) ?? '#ffffff';

export interface VisualizationScene {
  format: typeof VISUALIZATION_SCENE_FORMAT;
  version: number;
  items: SceneItem[];
  /** Sala z wymiarów — tylko bez rzutu obiektu (z rzutem sala to linie i części rzutu). */
  room?: SceneRoom | null;
  /** Oś symetrii ustawiona ręcznie; brak — oś sceny (środek przedniej krawędzi, kierunek widowni). */
  axis?: SceneAxis | null;
  /** Linia odniesienia odległości (`SceneReference`); brak — odległości od osi i od sceny. */
  reference?: SceneReference | null;
  /** Podłoga sali (`SceneFloor`); brak — jasna, bez wzoru. */
  floor?: SceneFloor | null;
  /** Przejście między stołami [m] (pierścienie przejść w edytorze); brak — `CLEARANCE_DEFAULT_M`. */
  clearance?: number | null;
  /** Nazwy grup (`SceneItem.groups`); grupa bez nazwy — „Grupa”. */
  groupNames?: Record<string, string> | null;
  /**
   * Obszary sali z trybu „Sala” (dodane, odjęte, części wspólne) — na sali bez rzutu i na rzucie obiektu
   * (`visualizationRoomShapes.ts`).
   */
  shapes?: SceneRoomShape[] | null;
  /** Światła (u413, `visualizationLights.ts`): włączone, światło sali, dym; brak — wyłączone, domyślne. */
  lighting?: SceneLighting | null;
}

/** Grupy w grupach — najwyżej tyle poziomów; nazwa grupy — najwyżej tyle znaków. */
export const SCENE_GROUP_MAX_DEPTH = 8;
export const SCENE_GROUP_NAME_MAX = 80;

/** Przejście między stołami (za oparciami krzeseł) — obsługa i goście; zakres w edytorze. */
export const CLEARANCE_DEFAULT_M = 0.9;
export const CLEARANCE_LIMITS = { min: 0.3, max: 3 };
/** Elementy z przejściem dookoła (pierścienie przejść): stoły, bufety, krzesła w rzędach — mogą mieć własne `params.passage`. */
export const PASSAGE_KINDS: SceneKind[] = ['table_round', 'table_rect', 'buffet', 'seating'];
/** Przejście wokół elementu [m]: własne (`params.passage`, np. stół przy scenie z szerszym przejściem) albo przejście sali. */
export function itemPassage(item: SceneItem, fallback: number): number {
  const own = item.params.passage;
  return typeof own === 'number' && Number.isFinite(own) && own >= CLEARANCE_LIMITS.min && own <= CLEARANCE_LIMITS.max ? own : fallback;
}
/** Wysokość uszu na powierzchniach predykcji MAPP 3D (jak `SEATED_EAR_M` / `STANDING_EAR_M` w cad-service). */
export const AUDIENCE_EAR_M = { seated: 1.2, standing: 1.7 } as const;
export type AudienceKind = keyof typeof AUDIENCE_EAR_M;
export const AUDIENCE_KINDS: { value: AudienceKind; label: string }[] = [
  { value: 'seated', label: 'Siedząca (uszy 1,2 m)' }, { value: 'standing', label: 'Stojąca (uszy 1,7 m)' },
];
export const audienceKind = (item: SceneItem): AudienceKind => (item.params.ear === 'standing' ? 'standing' : 'seated');

export const ROOM_LIMITS = {
  length: { min: 2, max: 300, label: 'Długość' },
  width: { min: 2, max: 300, label: 'Szerokość' },
  height: { min: 2, max: 40, label: 'Wysokość' },
} as const;
/** Sala, gdy nic nie wiadomo (do poprawienia w edytorze). */
export const DEFAULT_ROOM: SceneRoom = { length: 20, width: 12, height: 4, rooms: [] };
/** Wysokość sali, gdy rzut ani sala jej nie podają — jak `build.py` w cad-service. */
export const DEFAULT_CEILING_M = 4;

export interface SceneCatalogEntry {
  /** Klucz = id sprzętu. Pola jak `CatalogEntry` w cad-service (`VisualCatalogEntry` z `visualProfile.ts`). */
  key: string;
  name: string;
  brand: string | null;
  model: string | null;
  equipment_id: string;
  size_m: { w: number; d: number; h: number } | null;
  weight_kg: number | null;
  quantity_owned: number | null;
  capture: Record<string, string | number>;
  mapp: Record<string, string>;
  note: string | null;
  /** Pokrycie głośnika z karty producenta [°] (katalog wizualizatora) — tylko edytor, nie idzie do cad-service. */
  coverage?: { h: number | null; v: number | null } | null;
  /** Pobór mocy jednej sztuki z karty sprzętu [W] (moc albo prąd × napięcie) — tylko edytor (źródła prądu). */
  power_w?: number | null;
  /**
   * Urządzenie oświetleniowe z karty (u414): `cells` — komórki / sekcje / diody, `layout` — układ komórek lampy retro, `beam` — kąt
   * świecenia [°]. Do wizualizatora idą jako parametry elementu (`params.cells`, `params.layout`), nie w katalogu.
   */
  light?: Record<string, string | number> | null;
  /**
   * Kabinet ekranu LED z karty (u496): rozdzielczość kabinetu [px] — skala materiału w „Makiecie ekranu” (rozdzielczość ekranu =
   * kabinety × piksele). Tylko edytor i link dla klienta, nie idzie do cad-service.
   */
  led_px?: { w: number; h: number } | null;
}

/** Pozycja katalogu w edytorze: rodzaj elementu z karty („Wizualizacja”) albo „inny element” dla sprzętu bez wpisu. */
export interface SceneCatalogItem {
  equipmentId: string;
  kind: SceneKind;
  defaults: Record<string, string>;
  catalog: SceneCatalogEntry;
  /** Model 3D z karty sprzętu (GLB w magazynie `equipment-models`). */
  hasModel: boolean;
  /** Sprzęt bez wpisu w katalogu wizualizatora — w scenie jako prostopadłościan z wymiarów karty. */
  fallback: boolean;
  /**
   * Opis lampy z biblioteki lamp (u499, `equipment_fixture_profiles`, typ `FixtureLibraryDefinition` w
   * `src/lib/CRM/equipment/fixtureLibrary.ts`: kanały, tryby DMX, gobosy, kolory) — dla Mavinci LIVE
   * (typ urządzenia przy imporcie sceny); edytor i cad-service go nie używają.
   */
  fixture?: Record<string, unknown> | null;
}

/** Grupy palety edytora (drzewo „Dodaj”). */
export type SceneGroup =
  | 'scena' | 'multimedia' | 'konstrukcje' | 'oswietlenie' | 'naglosnienie' | 'meble' | 'dekoracje' | 'scenografia' | 'atrakcje' | 'sala';
export const SCENE_GROUPS: { id: SceneGroup; label: string }[] = [
  { id: 'scena', label: 'Scena i parkiet' },
  { id: 'multimedia', label: 'Multimedia' },
  { id: 'konstrukcje', label: 'Konstrukcje' },
  { id: 'oswietlenie', label: 'Oświetlenie' },
  { id: 'naglosnienie', label: 'Nagłośnienie' },
  { id: 'meble', label: 'Stoły i meble' },
  { id: 'dekoracje', label: 'Dekoracje i dodatki' },
  { id: 'scenografia', label: 'Scenografia' },
  { id: 'atrakcje', label: 'Atrakcje' },
  { id: 'sala', label: 'Sala' },
];

export interface SceneKindInfo {
  kind: SceneKind;
  label: string;
  /** Rodzaj sprzętu z katalogu, z którego powstaje element; `null` — element bez sprzętu (stoły, parkiet). */
  equipmentKind: SceneKind | 'any' | null;
  layer: string;
  color: string;
  group: SceneGroup;
}

/** Rodzaje elementów w kolejności palety edytora; kolory jak warstwy rzutu z wizualizatora (`preview.py`). */
export const SCENE_KINDS: SceneKindInfo[] = [
  { kind: 'stage', label: 'Scena', equipmentKind: 'stage', layer: 'Scena', color: '#3a3a3c', group: 'scena' },
  { kind: 'stairs', label: 'Schody', equipmentKind: 'stairs', layer: 'Scena', color: '#55555a', group: 'scena' },
  { kind: 'dj_booth', label: 'Stanowisko DJ', equipmentKind: 'dj_booth', layer: 'Scena', color: '#495057', group: 'scena' },
  { kind: 'dance_floor', label: 'Parkiet', equipmentKind: null, layer: 'Parkiet', color: '#bde0fe', group: 'scena' },
  // Postacie na scenie (u472): DJ, wokalista, gitarzysta, basista, perkusista, klawiszowiec — z instrumentem.
  { kind: 'person', label: 'Postać', equipmentKind: null, layer: 'Scena', color: '#b08a6e', group: 'scena' },
  // Bawiący się goście (u559): symulacja parkietu dla zadeklarowanej liczby osób — solo, w parach i w grupach.
  { kind: 'dancers', label: 'Bawiący się goście', equipmentKind: null, layer: 'Parkiet', color: '#e64980', group: 'scena' },
  { kind: 'led_wall', label: 'Ekran LED', equipmentKind: 'led_wall', layer: 'Ekran LED', color: '#1d3557', group: 'multimedia' },
  // Telewizor (u460): karta z magazynu z wyszukiwania („Telewizor …”) albo spoza magazynu z dowolną przekątną (panel).
  { kind: 'tv', label: 'Telewizor', equipmentKind: null, layer: 'Ekran LED', color: '#343a40', group: 'multimedia' },
  // Ekran projekcyjny zwijany z sufitu (u475): zamontowany w sali — szerokość, format, jak nisko schodzi, kaseta.
  { kind: 'projection_screen', label: 'Ekran zwijany z sufitu', equipmentKind: null, layer: 'Ekran LED', color: '#b8bcc2', group: 'multimedia' },
  { kind: 'truss', label: 'Kratownica', equipmentKind: 'truss', layer: 'Konstrukcje', color: '#8d99ae', group: 'konstrukcje' },
  { kind: 'lift', label: 'Winda / wieża', equipmentKind: 'lift', layer: 'Konstrukcje', color: '#6c757d', group: 'konstrukcje' },
  { kind: 'fixture', label: 'Oświetlenie', equipmentKind: 'fixture', layer: 'Oświetlenie', color: '#e9c46a', group: 'oswietlenie' },
  // Kula lustrzana (u452): karta z magazynu wybierana z wyszukiwania („Kula disco …”), można też bez karty (średnica w panelu).
  { kind: 'mirror_ball', label: 'Kula lustrzana', equipmentKind: null, layer: 'Oświetlenie', color: '#c0c6cf', group: 'oswietlenie' },
  { kind: 'speaker', label: 'Nagłośnienie', equipmentKind: 'speaker', layer: 'Nagłośnienie', color: '#d62828', group: 'naglosnienie' },
  { kind: 'speaker_line', label: 'Linia głośników', equipmentKind: null, layer: 'Predykcja', color: '#e8590c', group: 'naglosnienie' },
  // Strefa widowni (u456: dawniej „Powierzchnia predykcji”) — powierzchnia predykcji w MAPP 3D i warstwa „Predykcja”.
  { kind: 'audience', label: 'Strefa widowni', equipmentKind: null, layer: 'Predykcja', color: '#4dabf7', group: 'naglosnienie' },
  { kind: 'table_round', label: 'Stół okrągły', equipmentKind: null, layer: 'Meble', color: '#c9a36b', group: 'meble' },
  { kind: 'table_rect', label: 'Stół prostokątny', equipmentKind: null, layer: 'Meble', color: '#c9a36b', group: 'meble' },
  { kind: 'buffet', label: 'Bufet', equipmentKind: null, layer: 'Meble', color: '#c9a36b', group: 'meble' },
  { kind: 'seating', label: 'Krzesła w rzędach', equipmentKind: null, layer: 'Meble', color: '#3d3f4a', group: 'meble' },
  // Meble sceniczne i parawany (u471): sofa, fotel, krzesła, hoker, parawan — gotowe albo karta z magazynu z wyszukiwania.
  { kind: 'furniture', label: 'Meble i parawany', equipmentKind: null, layer: 'Meble', color: '#6f6a64', group: 'meble' },
  { kind: 'decor', label: 'Dekoracja', equipmentKind: null, layer: 'Efekty i dodatki', color: '#adb5bd', group: 'dekoracje' },
  { kind: 'composition', label: 'Kompozycja', equipmentKind: null, layer: 'Efekty i dodatki', color: '#d3bb73', group: 'dekoracje' },
  // Słupki z kordonem (u454): karta z magazynu z wyszukiwania („Kordon Słupek Hotelowy”), można też bez karty.
  { kind: 'stanchion', label: 'Słupki z kordonem', equipmentKind: null, layer: 'Efekty i dodatki', color: '#b8913a', group: 'dekoracje' },
  { kind: 'prop', label: 'Inny sprzęt', equipmentKind: 'any', layer: 'Efekty i dodatki', color: '#6c757d', group: 'dekoracje' },
  // Atrakcje (u477): stoły do kasyna (ruletka z kołem, blackjack, poker, Texas Hold’em), koło ruletki, fotolustro, ścianka dmuchana.
  { kind: 'attraction', label: 'Atrakcja', equipmentKind: null, layer: 'Efekty i dodatki', color: '#8e3b46', group: 'atrakcje' },
  // Scenografia (u523): płyty z projektu 2D — Gatsby: boki B1, B2, B3 i góra nad ekranem z nadrukiem Art Deco, komplet wokół ekranu;
  // dekor stojący „wnęka” (u524).
  { kind: 'scenery', label: 'Scenografia', equipmentKind: null, layer: 'Efekty i dodatki', color: '#c9b375', group: 'scenografia' },
  // Plakat (u557): wydruk 2 × 3 m z tunelami na rurki 35 mm, grafika jak na ekranie; na statywach Gravity albo podwieszony.
  { kind: 'banner', label: 'Plakat', equipmentKind: null, layer: 'Efekty i dodatki', color: '#b0569b', group: 'scenografia' },
  { kind: 'column', label: 'Słup', equipmentKind: null, layer: 'Sala', color: '#a5a5a0', group: 'sala' },
  { kind: 'window', label: 'Okno', equipmentKind: null, layer: 'Sala', color: '#9ecae1', group: 'sala' },
  { kind: 'door', label: 'Drzwi', equipmentKind: null, layer: 'Sala', color: '#8d6e63', group: 'sala' },
];

/** Gotowe dekoracje i dodatki (rodzaj `decor`): kształt, wymiary (szerokość w poprzek, głębokość w przód) i kolor. */
export const DECOR_PRESETS = [
  { id: 'bemar', label: 'Bemar', shape: 'box', width: 0.55, depth: 0.35, height: 0.3, color: '#b8bec6' },
  { id: 'kwiaty', label: 'Kompozycja kwiatowa', shape: 'cylinder', width: 0.45, depth: 0.45, height: 0.6, color: '#6a994e' },
  { id: 'koktajlowy', label: 'Stolik koktajlowy', shape: 'cylinder', width: 0.6, depth: 0.6, height: 1.1, color: '#f4f1ea' },
  { id: 'scianka', label: 'Ścianka', shape: 'box', width: 3, depth: 0.1, height: 2.4, color: '#e9ecef' },
  { id: 'rollup', label: 'Roll-up', shape: 'box', width: 0.85, depth: 0.3, height: 2, color: '#d3bb73' },
  { id: 'element', label: 'Element (bryła)', shape: 'box', width: 1, depth: 1, height: 1, color: '#adb5bd' },
] as const;
export type DecorPreset = (typeof DECOR_PRESETS)[number];
export const DECOR_SHAPES = [{ value: 'box', label: 'Prostopadłościan' }, { value: 'cylinder', label: 'Walec' }];
export const DISH_SHAPES = [{ value: 'rect', label: 'Prostokątne' }, { value: 'round', label: 'Okrągłe' }];
/** Rodzaje bez wysokości podstawy (przesuwane po podłodze). */
export const LOCKED_HEIGHT_KINDS: SceneKind[] = [
  'stage', 'table_round', 'table_rect', 'buffet', 'seating', 'dance_floor', 'lift', 'column', 'window', 'door', 'audience', 'speaker_line',
];
/** Rodzaje, które stawia się na stołach, bufetach i scenie (wysokość podstawy z powierzchni pod spodem). */
export const STACKABLE_KINDS: SceneKind[] = ['decor', 'composition', 'prop', 'tv', 'furniture', 'person', 'attraction', 'scenery', 'dancers'];
/** Rodzaje przyciągane do ścian sali. */
export const WALL_KINDS: SceneKind[] = ['window', 'door'];
/** Elementy sali (grupa „Sala”: słup, okno, drzwi) — edytowane w trybie „Sala”, w aranżacji zablokowane. */
export const ROOM_KINDS: SceneKind[] = ['column', 'window', 'door'];

export const sceneKindInfo = (kind: SceneKind) => SCENE_KINDS.find((k) => k.kind === kind) ?? SCENE_KINDS[SCENE_KINDS.length - 1];
export const sceneKindLabel = (kind: SceneKind) => sceneKindInfo(kind).label;

export const FIXTURE_MOUNTS = [
  { value: 'hanging', label: 'Wisząca' }, { value: 'standing', label: 'Stojąca' }, { value: 'stand', label: 'Na statywie Gravity' },
];
/**
 * Mocowanie belki LED (u533): leżąca na podłodze (`mount: standing`), stojąca pionowo na końcu (`standing` + `upright`) albo pionowo
 * na statywie Gravity (statyw tuż za belką).
 */
export const BAR_MOUNTS = [
  { value: 'hanging', label: 'Wisząca' }, { value: 'standing', label: 'Leżąca' }, { value: 'upright', label: 'Stojąca' },
  { value: 'stand', label: 'Na statywie Gravity' },
];
/** Lista mocowań dla rodzaju urządzenia: belka LED — `BAR_MOUNTS`, inne — `FIXTURE_MOUNTS`. */
export const fixtureMounts = (type: unknown) => (fixtureKind(type) === 'bar' ? BAR_MOUNTS : FIXTURE_MOUNTS);
/** Parametry po wyborze mocowania z listy (`fixtureMounts`): `upright` — belka stojąca pionowo (`mount: standing`, `upright: true`). */
export function withFixtureMount<T extends Record<string, unknown>>(params: T, value: string): T {
  const next: Record<string, unknown> = { ...params, mount: value === 'upright' ? 'standing' : value };
  if (value === 'upright') next.upright = true;
  else delete next.upright;
  return next as T;
}
export const SPEAKER_STACKS = [
  { value: 'ground', label: 'Na podłodze (stos)' }, { value: 'stand', label: 'Na statywie' }, { value: 'flown', label: 'Podwieszony' },
];

// MARK: Subwoofery (u440)

/**
 * Subwoofer z karty (u440): „subwoofer” / „sub” / LFC w nazwie albo modelu (np. „Subwoofer Meyer Sound” 900 LFC, RCF SUB 8004-AS,
 * „Subwoofer Aktywny Kardioidalny QSC KS212C”) albo model Meyer Sound z rodziny LFC w MAPP 3D.
 */
export function speakerIsSub(entry: Pick<SceneCatalogEntry, 'name' | 'model' | 'mapp'> | null | undefined): boolean {
  if (!entry) return false;
  if (/lfc/i.test(String(entry.mapp?.model ?? ''))) return true;
  return /subwoofer|\bsub\b|\bsub[\s-]?\d|\blfc\b/i.test(`${entry.name ?? ''} ${entry.model ?? ''}`);
}

/**
 * Subwoofery z olinowaniem do podwieszenia (u440, model Meyer Sound): 900-LFC — olinowanie MRK-900 pod ramą MG-LEOPARD/900
 * (QuickFly). Inne subwoofery tylko stoją (RCF SUB 8004-AS — gniazdo M20 i kółka, QSC KS212C — bez punktów do podwieszenia).
 */
const FLYABLE_SUBS: readonly string[] = ['900-LFC'];

/** Ustawienia głośnika z karty (u440): subwoofer bez statywu, podwieszony — tylko z olinowaniem; inne — wszystkie. */
export function speakerStacks(entry: Pick<SceneCatalogEntry, 'name' | 'model' | 'mapp'> | null | undefined): typeof SPEAKER_STACKS {
  if (!speakerIsSub(entry)) return SPEAKER_STACKS;
  const flyable = FLYABLE_SUBS.includes(meyerModel(entry) ?? '');
  return SPEAKER_STACKS.filter((s) => s.value === 'ground' || (s.value === 'flown' && flyable));
}

/** Ustawienie głośnika (`params.stack`) dozwolone dla karty (u440): niedozwolone (np. subwoofer na statywie) — na podłodze. */
export function speakerStackOf(
  item: Pick<SceneItem, 'params'>, entry: Pick<SceneCatalogEntry, 'name' | 'model' | 'mapp'> | null | undefined,
): string {
  const stack = String(item.params.stack || 'ground');
  return speakerStacks(entry).some((s) => s.value === stack) ? stack : 'ground';
}

/** Rodzaj głośnika z karty (u442) — podkategoria „Nagłośnienie” w palecie (Dodaj). */
export type SpeakerFamily = 'point' | 'line' | 'sub' | 'monitor' | 'battery';
export const SPEAKER_FAMILIES: readonly { value: SpeakerFamily; label: string }[] = [
  { value: 'point', label: 'Point source' },
  { value: 'line', label: 'Line array' },
  { value: 'sub', label: 'Subwoofery' },
  { value: 'monitor', label: 'Monitory' },
  { value: 'battery', label: 'Bateryjne' },
];

/**
 * Rodzaj głośnika z nazwy i modelu karty (u442): bateryjny („bater…”, „akumul…”, „battery”), subwoofer (`speakerIsSub`), monitor
 * („monitor”, „odsłuch”, „wedge”), line array (rama do gron albo model liniowy Meyer Sound w MAPP 3D, „liniow…”, „line array”),
 * inne — point source.
 */
export function speakerFamily(entry: Pick<SceneCatalogEntry, 'name' | 'model' | 'mapp'> | null | undefined): SpeakerFamily {
  const text = `${entry?.name ?? ''} ${entry?.model ?? ''}`;
  if (/bater|akumul|battery/i.test(text)) return 'battery';
  if (speakerIsSub(entry)) return 'sub';
  if (/monitor|odsłuch|odsluch|wedge/i.test(text)) return 'monitor';
  if (String(entry?.mapp?.array_frame ?? '').trim() || meyerModel(entry) === 'LINA' || /liniow|line[\s-]?array/i.test(text)) return 'line';
  return 'point';
}

// MARK: KS212C na boku (u443)

/** Subwoofer z nóżkami na boku do ułożenia na boku i stosu (u443): QSC KS212C. */
export function speakerCanLie(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'mapp'> | null | undefined): boolean {
  return libraryModel(entry) === 'QSC-KS212C';
}

/** Ułożenie subwoofera z nóżkami na boku (`params.lay`): pionowo albo na boku. */
export const SPEAKER_LAYS = [
  { value: 'upright', label: 'Pionowo' },
  { value: 'side', label: 'Na boku' },
] as const;

/**
 * Subwoofer QSC KS212C leży na boku (u443, instrukcja QSC KS Series): stoi pionowo albo leży na lewym boku — na nóżkach,
 * z gniazdami na nóżki i drugim gniazdem M20 prawego boku u góry (`QSC_KS_SIDE`). W stos tylko na boku (nóżki skrzyni wyżej
 * w gniazdach skrzyni niżej), więc stos KS212C zawsze leży; jedna skrzynia — `params.lay` ('side' — na boku, inaczej pionowo).
 */
export function speakerLaid(item: Pick<SceneItem, 'kind' | 'params'>, entry: SceneCatalogEntry | null | undefined): boolean {
  if (item.kind !== 'speaker' || !speakerCanLie(entry)) return false;
  return Math.max(1, Math.round(num(item.params.count, 1))) > 1 || item.params.lay === 'side';
}

/**
 * Subwoofery ustawione na statywie (albo podwieszone bez olinowania) w starszych scenach (u440): na podłogę (z = 0) — edytor
 * poprawia je po wczytaniu sceny z prawem zmian. Nazwy poprawionych — do komunikatu.
 */
export function fixSpeakerStacks(
  items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null,
): { items: SceneItem[]; names: string[] } {
  const names: string[] = [];
  const out = items.map((item) => {
    if (item.kind !== 'speaker') return item;
    const entry = entryOf(item);
    const stack = String(item.params.stack || 'ground');
    if (speakerStackOf(item, entry) === stack) return item;
    names.push(item.name);
    return { ...item, z: stack === 'stand' ? 0 : item.z, params: { ...item.params, stack: 'ground' } };
  });
  return { items: names.length ? out : items, names };
}

// MARK: Skrzynie w stosie (u437)

/**
 * Skrzynia głośnika w stosie (albo jedna pod drugą w podwieszeniu): tyłem — kardioida (skrzynia obrócona o 180° wokół swojego
 * środka), opóźnienie i polaryzacja wyjścia procesora dla MAPP 3D. Kolejność od góry, jak kąty grona: `params.rear` i `params.invert`
 * — „0”/„1” rozdzielone spacjami, `params.delays` — milisekundy; brak parametru — wszystkie przodem, 0 ms, polaryzacja +.
 * Grono LINA na ramie (kąty między skrzyniami) tych ustawień nie ma — skrzynie grona zawsze przodem, jedno wyjście.
 */
export interface SpeakerCabinet {
  rear: boolean;
  /** Opóźnienie [ms]. */
  delay: number;
  /** Odwrócona polaryzacja („−”). */
  invert: boolean;
}

/** Opóźnienie skrzyni [ms] — jak wyjście procesora GALAXY. */
export const SPEAKER_DELAY_LIMITS = { min: 0, max: 1000, step: 0.01 } as const;
/** Najwięcej skrzyń w elemencie (`SCENE_NUMBER_PARAMS.speaker.count`). */
const SPEAKER_CABINETS_MAX = 24;

const cabinetTokens = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().split(/[\s;]+/) : []);
const delayNumber = (token: string | undefined) => {
  const n = Number(String(token ?? '0').replace(',', '.'));
  return Number.isFinite(n) ? Math.min(SPEAKER_DELAY_LIMITS.max, Math.max(SPEAKER_DELAY_LIMITS.min, Math.round(n * 100) / 100)) : 0;
};
/** Opóźnienie w parametrze — liczba z kropką bez zbędnych zer („3.8”, „0”). */
const delayToken = (ms: number) => String(Math.round(ms * 100) / 100);

/** Ustawienia skrzyń elementu od góry (tyle, ile skrzyń). */
export function speakerCabinets(params: Record<string, SceneParamValue>, count: number): SpeakerCabinet[] {
  const rear = cabinetTokens(params.rear);
  const invert = cabinetTokens(params.invert);
  const delays = cabinetTokens(params.delays);
  return Array.from({ length: Math.max(1, Math.round(count)) }, (_, k) => ({
    rear: rear[k] === '1', delay: delayNumber(delays[k]), invert: invert[k] === '1',
  }));
}

/** Parametry elementu z ustawieniami skrzyń (domyślne — bez parametru). */
export function withSpeakerCabinets(params: Record<string, SceneParamValue>, cabinets: SpeakerCabinet[]): Record<string, SceneParamValue> {
  const next = { ...params };
  delete next.rear;
  delete next.invert;
  delete next.delays;
  if (cabinets.some((c) => c.rear)) next.rear = cabinets.map((c) => (c.rear ? '1' : '0')).join(' ');
  if (cabinets.some((c) => c.invert)) next.invert = cabinets.map((c) => (c.invert ? '1' : '0')).join(' ');
  if (cabinets.some((c) => c.delay > 0)) next.delays = cabinets.map((c) => delayToken(c.delay)).join(' ');
  return next;
}

/**
 * Skrzynia obrócona tyłem albo przodem. 900-LFC (Meyer Sound, `LFC_STACK`): skrzynia tyłem bez własnych ustawień dostaje
 * odwróconą polaryzację i +3,8 ms, obrócona z powrotem przodem — te ustawienia zdejmuje; inne wartości zostają, jak je wpisano.
 */
export function speakerRearPatch(cabinet: SpeakerCabinet, rear: boolean, entry: Pick<SceneCatalogEntry, 'mapp'> | null): SpeakerCabinet {
  if (meyerModel(entry) !== '900-LFC') return { ...cabinet, rear };
  const plain = cabinet.delay === 0 && !cabinet.invert;
  const meyer = cabinet.delay === LFC_STACK.rearDelayMs && cabinet.invert === LFC_STACK.rearInvert;
  if (rear && plain) return { rear, delay: LFC_STACK.rearDelayMs, invert: LFC_STACK.rearInvert };
  if (!rear && meyer) return { rear, delay: 0, invert: false };
  return { ...cabinet, rear };
}

/** Opóźnienie dla ludzi („3,8 ms”). */
export const speakerDelayText = (ms: number) => `${(Math.round(ms * 100) / 100).toLocaleString('pl-PL')} ms`;

/**
 * Skrzynie stosu od góry w układzie elementu (x — w przód, z — w górę od `item.z`): środek i kąt (z pochyleniem) oraz wymiary
 * skrzyni — z olinowania Meyer Sound (`meyerRig`) albo z wymiarów karty, jak bryły w `visualizationSolids.ts`. Grono na ramie
 * (LINA na MG-MINA albo model z ramą do gron w MAPP 3D, jak `speaker_array` w cad-service), line array (u444) i element bez
 * głośnika — `null` (skrzynie grona mają kąty, nie ustawienia stosu).
 */
export function speakerStack(item: Pick<SceneItem, 'kind' | 'params' | 'tilt'>, entry: SceneCatalogEntry | null):
  { poses: { x: number; z: number; a: number }[]; depth: number; height: number; flown: boolean } | null {
  if (item.kind !== 'speaker') return null;
  // Line array (u444): skrzyń systemu liniowego nie łączy się kardioidalnie — bez obracania tyłem, opóźnień i polaryzacji skrzyń.
  if (speakerFamily(entry) === 'line') return null;
  const count = Math.max(1, Math.round(num(item.params.count, 1)));
  if (entry?.mapp?.model && entry.mapp.array_frame && count >= 2 && item.params.array !== false && !meyerHardware(item, meyerModel(entry))) return null;
  const rig = meyerRig(item, entry);
  if (rig) return rig.array ? null : { poses: rig.cabinets, depth: rig.cabinet.depth, height: rig.cabinet.height, flown: rig.flown };
  const size = entry?.size_m ?? DEFAULT_SIZE;
  const flown = item.params.stack === 'flown';
  const a = num(item.tilt, 0);
  // KS212C na boku (u443): nóżki pod dolną skrzynią, skrzynie co szerokość skrzyni (nóżki w gniazdach skrzyni niżej).
  if (speakerLaid(item, entry)) {
    const { height, pitch } = QSC_KS_SIDE;
    const poses = Array.from({ length: count }, (_, k) => ({ x: 0, z: height - pitch + (count - k - 0.5) * pitch, a }));
    return { poses, depth: size.d, height: pitch, flown: false };
  }
  const poses = Array.from({ length: count }, (_, k) => ({ x: 0, z: flown ? -(k + 0.5) * size.h : (count - k - 0.5) * size.h, a }));
  return { poses, depth: size.d, height: size.h, flown };
}

/** Skrzynia stosu (od góry) najbliżej punktu rzutu [x, y, z] — kliknięcie w widoku; `null` — element bez stosu. */
export function speakerCabinetAt(item: SceneItem, entry: SceneCatalogEntry | null, point: [number, number, number]): number | null {
  const stack = speakerStack(item, entry);
  if (!stack) return null;
  const t = (item.rotation * Math.PI) / 180;
  const lx = (point[0] - item.x) * Math.cos(t) + (point[1] - item.y) * Math.sin(t);
  const lz = point[2] - item.z;
  let best = 0;
  let distance = Infinity;
  for (let k = 0; k < stack.poses.length; k++) {
    const d = Math.hypot(lx - stack.poses[k].x, lz - stack.poses[k].z);
    if (d < distance) {
      distance = d;
      best = k;
    }
  }
  return distance <= Math.max(stack.depth, stack.height) ? best : null;
}

// MARK: Sztyca w subwooferze (u438)

/**
 * Wierzch stosu głośnika na podłodze nad `item.z` [m] — tam jest gniazdo sztycy (M20 / 35 mm na środku wierzchu górnej skrzyni,
 * np. 900-LFC, RCF SUB 8004-AS); `null` — głośnik nie stoi w stosie na podłodze (podwieszony, na statywie, grono na ramie,
 * LINA na jarzmie albo uchwycie U).
 */
export function speakerStackTop(item: Pick<SceneItem, 'kind' | 'params' | 'tilt'>, entry: SceneCatalogEntry | null): number | null {
  if (item.kind !== 'speaker' || String(item.params.stack || 'ground') !== 'ground') return null;
  const count = Math.max(1, Math.round(num(item.params.count, 1)));
  const rig = meyerRig(item, entry);
  if (rig) {
    if (rig.array || rig.hardware) return null;
    return Math.max(...rig.cabinets.map((pose) => pose.z + rig.cabinet.height / 2));
  }
  if (entry?.mapp?.model && entry.mapp.array_frame && count >= 2 && item.params.array !== false) return null;
  // KS212C na boku (u443): gniazdo M20 prawego boku górnej skrzyni.
  if (speakerLaid(item, entry)) return (count - 1) * QSC_KS_SIDE.pitch + QSC_KS_SIDE.height;
  const size = entry?.size_m ?? DEFAULT_SIZE;
  const model = libraryModel(entry);
  return model ? (count - 1) * size.h + LIBRARY_MODELS[model].size.h : count * size.h;
}

/** Długość sztycy w gnieździe subwoofera w edytorze [m] (bryła — od 10 cm do 4 m; Gravity: SP 2332 B 0,82–1,40 m, TLS P 431 1,43–2,40 m). */
export const SPEAKER_POLE_LIMITS = { min: 0.1, max: 4, step: 0.01, default: 1 };

/**
 * Sztyca w gnieździe na wierzchu stosu (u438, `params.pole` — długość nad wierzchem skrzyni [m]): od `base` do `top` nad `item.z`,
 * sztyca Gravity dobrana po długości (`gravityPoleFor`); na jej końcu staje głośnik albo LINA na uchwycie (szybkie łączenie).
 * `null` — bez sztycy albo element nie stoi w stosie na podłodze.
 */
export function speakerPole(item: Pick<SceneItem, 'kind' | 'params' | 'tilt'>, entry: SceneCatalogEntry | null):
  { base: number; top: number; length: number; kind: 'sp' | 'tls'; note: string | null } | null {
  const raw = item.params.pole;
  const length = typeof raw === 'number' ? raw : Number(raw);
  if (raw === undefined || raw === null || raw === '' || !Number.isFinite(length) || length <= 0) return null;
  const base = speakerStackTop(item, entry);
  if (base === null) return null;
  const L = Math.min(SPEAKER_POLE_LIMITS.max, Math.max(SPEAKER_POLE_LIMITS.min, length));
  const kind = gravityPoleFor(L);
  const fmt = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const note = L < GRAVITY_POLE_RANGE.min || L > GRAVITY_POLE_RANGE.max
    ? `Sztyce Gravity mają od ${fmt(GRAVITY_POLE_RANGE.min)} do ${fmt(GRAVITY_POLE_RANGE.max)} m nad gniazdem — tej długości nie ustawi żadna.`
    : L > GRAVITY_POLE_RANGE.gap[0] + 1e-9 && L < GRAVITY_POLE_RANGE.gap[1] - 1e-9
      ? `Między ${fmt(GRAVITY_POLE_RANGE.gap[0])} a ${fmt(GRAVITY_POLE_RANGE.gap[1])} m — luka między SP 2332 B i TLS P 431.`
      : null;
  return { base, top: base + L, length: L, kind, note };
}

/**
 * Elementy stojące na końcu sztycy (u438): w tej samej grupie co subwoofer, w osi sztycy (±2 cm w rzucie) i spodem na jej wierzchu
 * (±2 cm) — przy zmianie długości sztycy albo liczby skrzyń przesuwają się w górę i w dół razem z nią (`movePoleRiders`).
 */
export function poleRiders(items: SceneItem[], sub: SceneItem, top: number): string[] {
  const group = sub.groups?.[0];
  if (!group) return [];
  return items.filter((other) => other.id !== sub.id && other.groups?.[0] === group && Math.hypot(other.x - sub.x, other.y - sub.y) <= 0.02
    && Math.abs(other.z - (sub.z + top)) <= 0.02).map((other) => other.id);
}

/**
 * Do wyboru na sztycę subwoofera (u446): głośniki z katalogu bez subwooferów — wprost w gnieździe sztycy (QSC, RCF, ULTRA-X40…),
 * LINA — na uchwycie U MUB-MINA/LINA albo jarzmie MYA-MINA/LINA (oba z adapterem 35 mm). `value` — id sprzętu i uchwyt.
 */
export interface PoleRiderChoice { value: string; label: string; equipmentId: string; hardware: 'mub' | 'mya' | null }

export function poleRiderChoices(catalog: SceneCatalogItem[]): PoleRiderChoice[] {
  const out: PoleRiderChoice[] = [];
  for (const entry of catalog) {
    if (entry.kind !== 'speaker' || speakerFamily(entry.catalog) === 'sub') continue;
    const model = entry.catalog.model?.trim() || entry.catalog.name;
    const brand = entry.catalog.model?.trim() && entry.catalog.brand?.trim() ? ` (${entry.catalog.brand.trim()})` : '';
    if (meyerModel(entry.catalog) === 'LINA') {
      out.push(
        { value: `${entry.equipmentId}:mub`, label: `${model} na uchwycie U MUB`, equipmentId: entry.equipmentId, hardware: 'mub' },
        { value: `${entry.equipmentId}:mya`, label: `${model} na jarzmie MYA`, equipmentId: entry.equipmentId, hardware: 'mya' },
      );
    } else {
      out.push({ value: entry.equipmentId, label: `${model}${brand}`, equipmentId: entry.equipmentId, hardware: null });
    }
  }
  return out;
}

/** Wybór pasujący do elementu na sztycy (sprzęt i uchwyt LINA); `null` — sztyca pusta albo stoi na niej coś innego. */
export function poleRiderValue(rider: SceneItem | null): string | null {
  if (!rider?.equipmentId || rider.kind !== 'speaker') return null;
  const hw = rider.params.hardware;
  return hw === 'mub' || hw === 'mya' ? `${rider.equipmentId}:${hw}` : rider.equipmentId;
}

/**
 * Postaw na sztycy (u446, jak szybkie łączenie): to, co stało na sztycy subwoofera, zastępuje wybrany głośnik — nowy element w osi
 * sztycy, spodem (LINA — adapterem uchwytu) na jej wierzchu, obrócony jak subwoofer, w jednej grupie z subwooferem (najwyższej
 * grupie subwoofera albo nowej `groupId`); `choice` `null` — zdejmuje. `created` — nowa grupa (do nazwania w edytorze).
 */
export function placeOnPole(
  items: SceneItem[], subId: string, entryOf: (item: SceneItem) => SceneCatalogEntry | null, choice: PoleRiderChoice | null,
  entry: SceneCatalogItem | null, id: string, groupId: string,
): { items: SceneItem[]; created: boolean } {
  const sub = items.find((i) => i.id === subId);
  const pole = sub ? speakerPole(sub, entryOf(sub)) : null;
  if (!sub || !pole) return { items, created: false };
  const riders = new Set(poleRiders(items, sub, pole.top));
  let next = items.filter((i) => !riders.has(i.id));
  if (!choice || !entry) return { items: next, created: false };
  const group = sub.groups?.[0] ?? groupId;
  const created = !sub.groups?.[0];
  if (created) next = next.map((i) => (i.id === sub.id ? { ...i, groups: [groupId] } : i));
  const rider = newSceneItem('speaker', { x: sub.x, y: sub.y, rotation: sub.rotation }, entry, id);
  const params: Record<string, SceneParamValue> = { ...rider.params, count: 1, stack: 'ground' };
  if (choice.hardware) params.hardware = choice.hardware;
  next.push({ ...rider, z: Math.round((sub.z + pole.top) * 1000) / 1000, params, groups: [group] });
  return { items: next, created };
}

/** Schody przy scenie (u449): strona sceny patrząc od widowni (przód sceny — w stronę widowni). */
export type StageStairsSide = 'front' | 'left' | 'right' | 'back';
export const STAGE_STAIRS_SIDES: { value: StageStairsSide; label: string }[] = [
  { value: 'front', label: 'Z przodu' },
  { value: 'left', label: 'Z lewej' },
  { value: 'right', label: 'Z prawej' },
  { value: 'back', label: 'Z tyłu' },
];
/** Stopnie nowych schodów (jak `newSceneItem`). */
export const STAIRS_DEFAULT_STEPS = 2;
/** Tolerancja dopasowania schodów do wysokości sceny [m]. */
const STAIRS_FIT_M = 0.02;

/** Wysokość sceny [m] (parametr `height`, domyślnie 40 cm). */
export const stageHeightOf = (stage: Pick<SceneItem, 'params'>) => num(stage.params.height, 0.4);

/**
 * Schody z magazynu do sceny o wysokości `height` (u449): wierzch równo ze sceną albo jeden stopień niżej (scena jest wtedy
 * ostatnim stopniem) — np. schody 20 / 40 cm (Alustage SM-04) do sceny 40 albo 60 cm. Najpierw równe ze sceną; bez pasujących —
 * najwyższe, z `fits: false`. `null` — w katalogu nie ma schodów.
 */
export function stageStairsEntry(catalog: SceneCatalogItem[], height: number): { entry: SceneCatalogItem; fits: boolean } | null {
  const stairs = catalog.filter((c) => c.kind === 'stairs' && c.catalog.size_m);
  if (!stairs.length) return null;
  const gap = (c: SceneCatalogItem) => height - c.catalog.size_m!.h;
  const fits = (c: SceneCatalogItem) =>
    Math.abs(gap(c)) <= STAIRS_FIT_M || Math.abs(gap(c) - c.catalog.size_m!.h / STAIRS_DEFAULT_STEPS) <= STAIRS_FIT_M;
  const pick = stairs.find((c) => Math.abs(gap(c)) <= STAIRS_FIT_M) ?? stairs.find(fits)
    ?? [...stairs].sort((a, b) => b.catalog.size_m!.h - a.catalog.size_m!.h)[0];
  return { entry: pick, fits: fits(pick) };
}

/**
 * Miejsce schodów przy boku sceny (u449): na środku boku, najwyższym stopniem do sceny, najniższym na zewnątrz. Scena: przód
 * w kierunku elementu (x = 0), głębokość w tył, lewo od widowni — prawa strona sceny w jej układzie (−y).
 */
export function stageStairsAt(stage: SceneItem, side: StageStairsSide, size: { d: number }): { x: number; y: number; rotation: number } {
  const depth = num(stage.params.depth, 4);
  const width = num(stage.params.width, 6);
  const [lx, ly, turn] = side === 'front' ? [size.d / 2, 0, 0]
    : side === 'back' ? [-depth - size.d / 2, 0, 180]
      : side === 'left' ? [-depth / 2, -width / 2 - size.d / 2, -90]
        : [-depth / 2, width / 2 + size.d / 2, 90];
  const t = (stage.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return { x: r3(stage.x + lx * c - ly * s), y: r3(stage.y + lx * s + ly * c), rotation: normalizeDegrees(stage.rotation + turn) };
}

/**
 * Dodaje schody z karty przy boku sceny (u449), w grupach sceny — przesuwają się razem z nią; scena bez grupy dostaje nową
 * (`created` — nazwij ją jak przy łączeniu).
 */
export function addStageStairs(
  items: SceneItem[], stageId: string, side: StageStairsSide, entry: SceneCatalogItem, id: string, groupId: string,
): { items: SceneItem[]; created: boolean } {
  const stage = items.find((i) => i.id === stageId && i.kind === 'stage');
  const size = entry.catalog.size_m;
  if (!stage || !size) return { items, created: false };
  const created = !stage.groups?.length;
  const groups = created ? [groupId] : [...stage.groups!];
  const next = created ? items.map((i) => (i.id === stage.id ? { ...i, groups } : i)) : [...items];
  const stairs = newSceneItem('stairs', stageStairsAt(stage, side, size), entry, id);
  next.push({ ...stairs, z: stage.z, groups });
  return { items: next, created };
}

/**
 * Scena, przy której stoją schody (u458): ze wspólnej grupy (schody dodane z panelu sceny) albo ta, której bok dotyka tylna
 * krawędź schodów (do 15 cm); kilka — najbliższa. `null` — schody wolnostojące.
 */
export function stairsStage(item: SceneItem, items: SceneItem[], entry: Pick<SceneCatalogEntry, 'size_m'> | null): SceneItem | null {
  if (item.kind !== 'stairs') return null;
  const size = entry?.size_m ?? DEFAULT_SIZE;
  const t = (item.rotation * Math.PI) / 180;
  const bx = item.x - (size.d / 2) * Math.cos(t);
  const by = item.y - (size.d / 2) * Math.sin(t);
  const groups = new Set(item.groups ?? []);
  let best: SceneItem | null = null;
  let bestScore = Infinity;
  for (const stage of items) {
    if (stage.kind !== 'stage') continue;
    const r = (stage.rotation * Math.PI) / 180;
    const dx = bx - stage.x;
    const dy = by - stage.y;
    const lx = dx * Math.cos(r) + dy * Math.sin(r);
    const ly = -dx * Math.sin(r) + dy * Math.cos(r);
    const depth = num(stage.params.depth, 4);
    const half = num(stage.params.width, 6) / 2;
    const out = Math.hypot(Math.max(-depth - lx, 0, lx), Math.max(Math.abs(ly) - half, 0));
    const gap = out > 0 ? out : Math.min(-lx, lx + depth, half - Math.abs(ly));
    const shared = (stage.groups ?? []).some((g) => groups.has(g));
    if (!shared && gap > 0.15) continue;
    const score = (shared ? 0 : 1000) + gap;
    if (score < bestScore) {
      bestScore = score;
      best = stage;
    }
  }
  return best;
}

/** Obicie schodów (u458): boki i wierzch jak scena, przy której stoją (`stairsStage`); `null` — bez sceny albo scena bez obicia. */
export function stairsCoverOf(item: SceneItem, items: SceneItem[], entry: Pick<SceneCatalogEntry, 'size_m'> | null): StairsCover | null {
  const stage = stairsStage(item, items, entry);
  if (!stage) return null;
  const p = stage.params;
  const cover = stageCover(p);
  const top = stageTopCover(p);
  if (cover === 'none' && top === 'none') return null;
  return { cover, color: stageCoverColor(p), top, topColor: stageTopColor(p) };
}

/** Elementy po zmianie subwoofera: stojące na jego sztycy — o tyle w górę albo w dół, o ile przesunął się wierzch sztycy. */
export function movePoleRiders(
  before: SceneItem[], after: SceneItem[], subId: string, entryOf: (item: SceneItem) => SceneCatalogEntry | null,
): SceneItem[] {
  const old = before.find((i) => i.id === subId);
  const next = after.find((i) => i.id === subId);
  if (!old || !next) return after;
  const a = speakerPole(old, entryOf(old));
  const b = speakerPole(next, entryOf(next));
  if (!a) return after;
  const riders = new Set(poleRiders(before, old, a.top));
  if (!riders.size) return after;
  const dx = next.x - old.x;
  const dy = next.y - old.y;
  const dz = (b ? next.z + b.top : next.z + a.top) - (old.z + a.top);
  if (Math.abs(dz) < 1e-6 && Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return after;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return after.map((i) => (riders.has(i.id) && i.id !== subId ? { ...i, x: r3(i.x + dx), y: r3(i.y + dy), z: r3(i.z + dz) } : i));
}

/** Parametry liczbowe elementu: zakres i krok w edytorze. */
export interface SceneNumberParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export const SCENE_NUMBER_PARAMS: Partial<Record<SceneKind, SceneNumberParam[]>> = {
  stage: [
    { key: 'width', label: 'Szerokość', min: 1, max: 40, step: 1, unit: 'm' },
    { key: 'depth', label: 'Głębokość', min: 1, max: 30, step: 1, unit: 'm' },
    { key: 'height', label: 'Wysokość', min: 0.1, max: 2, step: 0.1, unit: 'm' },
  ],
  stairs: [{ key: 'steps', label: 'Stopnie', min: 1, max: 6, step: 1 }],
  led_wall: [
    { key: 'cols', label: 'Kabinety w poziomie', min: 1, max: 60, step: 1 },
    { key: 'rows', label: 'Kabinety w pionie', min: 1, max: 30, step: 1 },
  ],
  truss: [{ key: 'count', label: 'Odcinki', min: 1, max: 30, step: 1 }],
  lift: [{ key: 'height', label: 'Wysokość', min: 1, max: 12, step: 0.05, unit: 'm' }],
  speaker: [{ key: 'count', label: 'Skrzynie', min: 1, max: 24, step: 1 }],
  table_round: [
    { key: 'diameter', label: 'Średnica', min: 0.6, max: 3, step: 0.1, unit: 'm' },
    { key: 'seats', label: 'Miejsca', min: 0, max: 16, step: 1 },
  ],
  table_rect: [
    { key: 'length', label: 'Długość', min: 0.6, max: 6, step: 0.1, unit: 'm' },
    { key: 'width', label: 'Szerokość', min: 0.5, max: 2, step: 0.1, unit: 'm' },
    { key: 'seats_per_side', label: 'Miejsca z boku', min: 0, max: 12, step: 1 },
    { key: 'sides', label: 'Strony z krzesłami', min: 0, max: 2, step: 1 },
  ],
  dance_floor: [
    { key: 'length', label: 'Długość', min: 1, max: 40, step: 0.5, unit: 'm' },
    { key: 'width', label: 'Szerokość', min: 1, max: 40, step: 0.5, unit: 'm' },
  ],
  buffet: [
    { key: 'length', label: 'Długość', min: 0.8, max: 12, step: 0.1, unit: 'm' },
    { key: 'width', label: 'Szerokość', min: 0.4, max: 2, step: 0.1, unit: 'm' },
    { key: 'height', label: 'Wysokość', min: 0.6, max: 1.2, step: 0.05, unit: 'm' },
    { key: 'dishes', label: 'Bemary', min: 0, max: 16, step: 1 },
    // Szklanki i patery z ciastem (u540); ekspres do kawy — pole wyboru przy kształcie bemarów.
    { key: 'glasses', label: 'Szklanki', min: 0, max: BUFFET_WARE.maxGlasses, step: 1 },
    { key: 'cakes', label: 'Patery z ciastem', min: 0, max: BUFFET_WARE.maxCakes, step: 1 },
  ],
  seating: [
    { key: 'rows', label: 'Rzędy', min: 1, max: 60, step: 1 },
    { key: 'seats', label: 'Miejsca w rzędzie', min: 1, max: 80, step: 1 },
    { key: 'chair_width', label: 'Szerokość miejsca', min: 0.4, max: 1, step: 0.05, unit: 'm' },
    { key: 'row_pitch', label: 'Odstęp rzędów', min: 0.7, max: 1.6, step: 0.05, unit: 'm' },
    { key: 'aisle', label: 'Przejście w środku', min: 0, max: 5, step: 0.1, unit: 'm' },
    { key: 'curve', label: 'Łuk rzędów (promień, 0 — proste)', min: 0, max: 80, step: 0.5, unit: 'm' },
  ],
  decor: [
    { key: 'width', label: 'Szerokość', min: 0.05, max: 30, step: 0.05, unit: 'm' },
    { key: 'depth', label: 'Głębokość', min: 0.05, max: 30, step: 0.05, unit: 'm' },
    { key: 'height', label: 'Wysokość', min: 0.01, max: 10, step: 0.05, unit: 'm' },
  ],
  column: [
    { key: 'width', label: 'Szerokość', min: 0.1, max: 3, step: 0.05, unit: 'm' },
    { key: 'depth', label: 'Głębokość', min: 0.1, max: 3, step: 0.05, unit: 'm' },
  ],
  window: [
    { key: 'width', label: 'Szerokość', min: 0.3, max: 20, step: 0.1, unit: 'm' },
    { key: 'height', label: 'Wysokość', min: 0.3, max: 6, step: 0.1, unit: 'm' },
    { key: 'sill', label: 'Parapet', min: 0, max: 4, step: 0.05, unit: 'm' },
  ],
  // Słupki z kordonem (u454): liczba słupków (karta — 12 szt.) i rozstaw osi (kordon 150 cm z hakami).
  stanchion: [
    { key: 'count', label: 'Słupki', min: STANCHION.count.min, max: STANCHION.count.max, step: 1 },
    { key: 'spacing', label: 'Rozstaw słupków', min: STANCHION.spacing.min, max: STANCHION.spacing.max, step: 0.05, unit: 'm' },
  ],
  // Bawiący się goście (u559): liczba osób i parkiet (udziały par, grup i kobiet oraz ziarno układu — w panelu).
  dancers: [
    { key: 'count', label: 'Osoby na parkiecie', min: DANCERS.count.min, max: DANCERS.count.max, step: 1 },
    { key: 'length', label: 'Długość parkietu', min: DANCERS.size.min, max: DANCERS.size.max, step: 0.5, unit: 'm' },
    { key: 'width', label: 'Szerokość parkietu', min: DANCERS.size.min, max: DANCERS.size.max, step: 0.5, unit: 'm' },
  ],
  // Plakat (u557): format wydruku (domyślnie 2 × 3 m).
  banner: [
    { key: 'width', label: 'Szerokość plakatu', min: BANNER.limits.min, max: BANNER.limits.max, step: 0.05, unit: 'm' },
    { key: 'height', label: 'Wysokość plakatu', min: BANNER.limits.min, max: BANNER.limits.max, step: 0.05, unit: 'm' },
  ],
  door: [
    { key: 'width', label: 'Szerokość', min: 0.6, max: 8, step: 0.1, unit: 'm' },
    { key: 'height', label: 'Wysokość', min: 1.8, max: 6, step: 0.1, unit: 'm' },
  ],
  audience: [
    { key: 'length', label: 'Głębokość (od sceny)', min: 1, max: 300, step: 0.5, unit: 'm' },
    { key: 'width', label: 'Szerokość', min: 1, max: 300, step: 0.5, unit: 'm' },
  ],
  speaker_line: [
    { key: 'length', label: 'Długość', min: 0.5, max: 100, step: 0.1, unit: 'm' },
  ],
};

/**
 * Krzesła bloku w rzędach (rodzaj `seating`) w układzie elementu: przód bloku (pierwszy rząd) w x = 0, kolejne rzędy do tyłu,
 * miejsca w poprzek (y), z przejściem w środku. Łuk: rzędy na okręgach wokół punktu przed blokiem (x = promień), krzesła
 * przodem do niego. `face` — kierunek przodu krzesła względem elementu [°].
 */
export function seatingChairs(item: SceneItem): { lx: number; ly: number; face: number }[] {
  const p = item.params;
  const rows = Math.max(1, Math.round(num(p.rows, 8)));
  const seats = Math.max(1, Math.round(num(p.seats, 12)));
  const w = num(p.chair_width, 0.5);
  const pitch = num(p.row_pitch, 0.9);
  const aisle = num(p.aisle, 0);
  const curve = num(p.curve, 0);
  const left = aisle > 0 ? Math.ceil(seats / 2) : seats;
  // Przesunięcie w poprzek k-tego miejsca (dodatnie — w lewo).
  const lateral = (k: number) => {
    if (aisle <= 0) return ((seats - 1) / 2 - k) * w;
    return k < left ? aisle / 2 + w / 2 + (left - 1 - k) * w : -(aisle / 2 + w / 2 + (k - left) * w);
  };
  const out: { lx: number; ly: number; face: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < seats; k++) {
      const s = lateral(k);
      if (curve > 0) {
        const radius = curve + r * pitch;
        const a = s / radius;
        const lx = curve - radius * Math.cos(a);
        const ly = radius * Math.sin(a);
        out.push({ lx: round(lx), ly: round(ly), face: normalizeDegrees((Math.atan2(-ly, curve - lx) * 180) / Math.PI) });
      } else {
        out.push({ lx: round(-r * pitch), ly: round(s), face: 0 });
      }
    }
  }
  return out;
}

/** Krzesła wokół stołu: strefa krzeseł jak `RoundTable.chair_zone` w cad-service. */
export const CHAIR_ZONE_M = 0.55;
const DEFAULT_SIZE = { w: 0.5, d: 0.5, h: 0.5 };

const num = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
export const normalizeDegrees = (deg: number) => {
  const d = ((deg % 360) + 360) % 360;
  return round(d > 180 ? d - 360 : d, 2);
};

// MARK: Wieża z kratownicy (u430)

/** Odcinków jednej długości w wieży najwyżej i łączna długość odcinków [m]. */
export const TOWER_LIMITS = { each: 6, height: 10 } as const;
/** Odcinków jednej długości w kratownicy poziomej (u535) najwyżej i łączna długość [m] (jak dawniej 30 odcinków po 2 m). */
export const TRUSS_LINE_LIMITS = { each: 30, length: 60 } as const;

/** Kratownica pozioma złożona z odcinków różnej długości (u535): co najmniej jeden `seg_2000` … większy od zera. */
export const hasLineSegments = (p: Record<string, SceneParamValue>) => TRUSS_SEGMENTS.some((l) => num(p[towerSegmentKey(l)], 0) >= 1);

/**
 * Odcinki kratownicy poziomej wzdłuż osi elementu [m] (u535): z `seg_2000` … (jak wieża; od końca po prawej stronie elementu — −y —
 * najdłuższe); bez nich — `count` odcinków z karty (jak przed u535).
 */
export function trussLine(p: Record<string, SceneParamValue>, cardLength = 2): number[] {
  if (!hasLineSegments(p)) return Array<number>(Math.max(1, Math.round(num(p.count, 4)))).fill(cardLength);
  const segments: number[] = [];
  for (const length of TRUSS_SEGMENTS) {
    const n = Math.max(0, Math.min(TRUSS_LINE_LIMITS.each, Math.round(num(p[towerSegmentKey(length)], 0))));
    for (let k = 0; k < n; k++) segments.push(length);
  }
  return segments;
}

/** Długość kratownicy poziomej [m] (u535): suma odcinków. */
export const trussLineLength = (p: Record<string, SceneParamValue>, cardLength = 2) => trussLine(p, cardLength).reduce((a, b) => a + b, 0);

export interface TrussTower {
  /** Długości odcinków od dołu [m] — najdłuższe niżej. */
  segments: number[];
  /**
   * Podstawa przy podłodze; `corner` (u528) — Corner Box z trawersami w przód i w tył; `null` — bez podstawy (np. wieża
   * przykręcona do sceny).
   */
  base: TowerBase | null;
  /** Płyta 31 × 31 cm na górze — pod lampę. */
  top: boolean;
  /** Długość trawersów stabilizujących przy podstawie `corner` [m] (odcinek z magazynu, domyślnie 1 m). */
  foot: number;
}

/** Podstawa wieży „Corner Box + trawersy” (u528): opis w panelu i domyślna długość trawersów. */
export const TOWER_CORNER_BASE = { label: 'Corner Box + trawersy w przód i w tył', foot: 1 } as const;

/** Kratownica stojąca (wieża) zamiast poziomej. */
export const isTrussTower = (item: Pick<SceneItem, 'kind' | 'params'>) => item.kind === 'truss' && item.params.upright === true;

/**
 * Horyzont przy kratownicy poziomej (u448, np. rampa na windach): tkanina od wierzchu kratownicy do podłogi, na całej długości,
 * za kratownicą (`params.horizon = 'back'` — strona przeciwna do przodu elementu, zwykle od widowni) albo przed nią (`front`), 5 cm od
 * kratownicy, 2 cm grubości. Od u468: kolor (`horizon_color`, domyślnie jasna tkanina pod światło i projekcję) i delikatne fałdy
 * (`horizon_folds` — fałd na metr, 0 — gładka): pełne fale na długości, wychylenie 7% szerokości fali (od 1 do 3,5 cm w każdą
 * stronę) — fałdy pionowe jak w zawieszonej tkaninie.
 */
export const TRUSS_HORIZON = {
  gap: 0.05, thickness: 0.02, color: '#ecebe6',
  folds: { min: 0, max: 6, step: 0.5, default: 2 },
  depth: { factor: 0.07, min: 0.01, max: 0.035 },
} as const;
export const TRUSS_HORIZON_SIDES = [
  { value: '', label: 'Bez horyzontu' },
  { value: 'back', label: 'Za kratownicą' },
  { value: 'front', label: 'Przed kratownicą' },
] as const;

/** Kolor horyzontu (u468): `#rrggbb` z parametru, domyślnie jasna tkanina. */
export const horizonColor = (params: Record<string, unknown>): string =>
  (typeof params.horizon_color === 'string' && HEX_COLOR.test(params.horizon_color) ? params.horizon_color.toLowerCase() : TRUSS_HORIZON.color);
/** Fałdy horyzontu na metr (u468): z parametru w zakresie, co 0,5; bez parametru — delikatne fałdy (2 na metr), 0 — gładki. */
export function horizonFolds(params: Record<string, unknown>): number {
  const F = TRUSS_HORIZON.folds;
  const raw = Number(params.horizon_folds);
  if (params.horizon_folds === undefined || params.horizon_folds === null || params.horizon_folds === '' || !Number.isFinite(raw)) return F.default;
  return Math.min(F.max, Math.max(F.min, Math.round(raw / F.step) * F.step));
}

/** Horyzont w układzie elementu (u448, u468). */
export interface TrussHorizon {
  /** Środek tkaniny w poprzek (w fałdach — środek fal), długość, grubość tkaniny i wierzch nad `item.z` [m]. */
  x: number; length: number; thickness: number; top: number;
  /** Głębokość całości w poprzek (grubość i fałdy) [m] — obrys; najbliższy punkt tkaniny 5 cm od kratownicy. */
  depth: number;
  /** Pełne fale na długości (0 — gładka) i ich wychylenie od środka w każdą stronę [m]. */
  waves: number; amplitude: number;
  color: string;
}

/** Horyzont kratownicy poziomej w układzie elementu; `null` — bez horyzontu. */
export function trussHorizon(item: Pick<SceneItem, 'kind' | 'params'>, size: { w: number; d: number }): TrussHorizon | null {
  const side = item.params.horizon === 'back' ? -1 : item.params.horizon === 'front' ? 1 : 0;
  if (item.kind !== 'truss' || isTrussTower(item) || !side) return null;
  const H = TRUSS_HORIZON;
  const length = trussLineLength(item.params, size.d);
  const folds = horizonFolds(item.params);
  const waves = folds > 0 ? Math.max(1, Math.round(folds * length)) : 0;
  const amplitude = waves ? Math.min(H.depth.max, Math.max(H.depth.min, (H.depth.factor * length) / waves)) : 0;
  const depth = H.thickness + 2 * amplitude;
  const x = side * (size.w / 2 + H.gap + depth / 2);
  return { x, length, thickness: H.thickness, top: size.w / 2, depth, waves, amplitude, color: horizonColor(item.params) };
}

/**
 * Wieża z parametrów elementu (`seg_2000` … — sztuki odcinka, `base`, `top_plate`, u528: `foot_length` — trawersy przy
 * podstawie `corner`); bez odcinków — jeden odcinek z karty.
 */
export function trussTower(p: Record<string, SceneParamValue>, cardLength = 2): TrussTower {
  const segments: number[] = [];
  for (const length of TRUSS_SEGMENTS) {
    const n = Math.max(0, Math.min(TOWER_LIMITS.each, Math.round(num(p[towerSegmentKey(length)], 0))));
    for (let k = 0; k < n; k++) segments.push(length);
  }
  if (!segments.length) segments.push(cardLength);
  const base: TowerBase | null = p.base === 'none' ? null : p.base === 'corner' ? 'corner'
    : TRUSS_BASES.includes(p.base as TrussBase) ? (p.base as TrussBase) : 'alu60';
  const footLength = num(p.foot_length, TOWER_CORNER_BASE.foot);
  const foot = TRUSS_SEGMENTS.find((l) => Math.abs(l - footLength) < 0.005) ?? TOWER_CORNER_BASE.foot;
  return { segments, base, top: p.top_plate === true, foot };
}

/** Wysokość wieży od spodu podstawy do wierzchu [m]. */
export const trussTowerHeight = (tower: TrussTower) => towerHeight(tower.segments, tower.base, tower.top);

/** Bok kwadratu obrysu wieży w rzucie [m]: podstawa, płyta na górze albo przekrój kratownicy (Corner Box — bok sześcianu). */
export const trussTowerSide = (tower: TrussTower, section: number) =>
  Math.max(section, tower.base === 'corner' ? TRUSS_CORNER.box : tower.base ? TRUSS_PLATES[tower.base].side : 0,
    tower.top ? TRUSS_PLATES.top.side : 0);

/**
 * Obrys wieży w układzie elementu [m] (u528): kwadrat podstawy albo — przy podstawie `corner` — trawersy w przód i w tył (wzdłuż x)
 * i boks w poprzek.
 */
export function trussTowerBounds(tower: TrussTower, section: number) {
  const half = trussTowerSide(tower, section) / 2;
  const along = tower.base === 'corner' ? Math.max(half, TRUSS_CORNER.box / 2 + tower.foot) : half;
  return { x0: -along, x1: along, y0: -half, y1: half };
}

/**
 * Karty magazynu wieży i sztuki: odcinki (`seg_2000_id` …; bez wpisu — karta elementu, jeśli ma tę długość) i podstawa
 * (`base_id`; przy `corner` — Corner Box). Trawersy przy podstawie `corner` (u528): 2 sztuki karty `foot_id` (bez wpisu — karta
 * odcinka wieży tej długości albo elementu). Płyty 31 × 31 nie ma w magazynie — bez pozycji.
 */
export function trussTowerWarehouse(item: Pick<SceneItem, 'equipmentId' | 'params'>, cardLength: number | null): { equipmentId: string; count: number }[] {
  const p = item.params;
  const tower = trussTower(p, cardLength ?? 2);
  const out = segmentsWarehouse(item, tower.segments, cardLength);
  if (tower.base && typeof p.base_id === 'string' && UUID.test(p.base_id)) out.set(p.base_id, (out.get(p.base_id) ?? 0) + 1);
  if (tower.base === 'corner') {
    const own = [p.foot_id, p[`${towerSegmentKey(tower.foot)}_id`]].find((v): v is string => typeof v === 'string' && UUID.test(v));
    const id = own ?? (cardLength !== null && Math.abs(cardLength - tower.foot) < 0.005 ? item.equipmentId : null);
    if (id) out.set(id, (out.get(id) ?? 0) + 2);
  }
  return Array.from(out, ([equipmentId, count]) => ({ equipmentId, count }));
}

/** Odcinki z magazynu (u430, u535): karta długości (`seg_2000_id` …) albo karta elementu tej długości; bez karty — bez pozycji. */
function segmentsWarehouse(item: Pick<SceneItem, 'equipmentId' | 'params'>, segments: number[], cardLength: number | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const length of Array.from(new Set(segments))) {
    const n = segments.filter((l) => l === length).length;
    const own = item.params[`${towerSegmentKey(length)}_id`];
    const id = typeof own === 'string' && UUID.test(own) ? own
      : cardLength !== null && Math.abs(cardLength - length) < 0.005 ? item.equipmentId : null;
    if (id) out.set(id, (out.get(id) ?? 0) + n);
  }
  return out;
}

/**
 * Karty magazynu kratownicy poziomej (u535): odcinki różnej długości jak w wieży; bez nich — `count` sztuk karty elementu (jak
 * przed u535).
 */
export function trussLineWarehouse(item: Pick<SceneItem, 'equipmentId' | 'params'>, cardLength: number | null): { equipmentId: string; count: number }[] {
  if (!hasLineSegments(item.params)) return item.equipmentId ? [{ equipmentId: item.equipmentId, count: num(item.params.count, 4) }] : [];
  return Array.from(segmentsWarehouse(item, trussLine(item.params, cardLength ?? 2), cardLength), ([equipmentId, count]) => ({ equipmentId, count }));
}

/** Rodzaj podstawy z nazwy karty magazynu (aluminiowa / ciężka stalowa / stalowa 60 albo 80 cm); `null` — to nie podstawa Quadro. */
export function trussBaseFromName(name: string): TrussBase | null {
  const n = name.toLowerCase();
  if (!/podstaw|base/.test(n) || !/quadro/.test(n)) return null;
  if (/80\s*(cm)?\s*x\s*80/.test(n)) return 'steel80';
  if (!/60\s*(cm)?\s*x\s*60/.test(n)) return null;
  if (/alu/.test(n)) return 'alu60';
  if (/ciężk|ciezk|heavy/.test(n)) return 'heavy60';
  return 'steel60';
}

/** Długość odcinka kratownicy Quadro 290 z karty magazynu [m] (z wymiarów, inaczej z nazwy „TRAWERS 1,5m …”); `null` — to nie odcinek. */
export function trussSegmentFromCard(entry: Pick<SceneCatalogEntry, 'name' | 'size_m'>): number | null {
  const n = entry.name.toLowerCase();
  if (!/trawers|kratownic|truss/.test(n) || !/quadro|290/.test(n) || /rurk|tube|złącz|zlacz|uchwyt/.test(n)) return null;
  const fromName = /(\d+(?:[.,]\d+)?)\s*m\b/.exec(n);
  const length = entry.size_m?.d ?? (fromName ? Number(fromName[1].replace(',', '.')) : NaN);
  return TRUSS_SEGMENTS.find((l) => Math.abs(l - length) < 0.005) ?? null;
}

/**
 * Karty magazynu do wieży (u430): odcinki Quadro 290 według długości (`seg_2000` …) i podstawy według rodzaju; od u526 narożniki
 * (Corner Box, L 90°).
 */
export interface TrussTowerParts {
  segments: Record<string, SceneCatalogItem>;
  bases: Partial<Record<TrussBase, SceneCatalogItem>>;
  corners: Partial<Record<TrussCornerKind, SceneCatalogItem>>;
}

/** Rodzaj narożnika z karty magazynu (u526): Corner Box albo narożnik L 90° (2-way); `null` — to nie narożnik Quadro 290. */
export function trussCornerFromCard(card: Pick<SceneCatalogEntry, 'name' | 'model'>): TrussCornerKind | null {
  const text = `${card.name} ${card.model ?? ''}`.toLowerCase();
  if (/deco|dt\s?24/.test(text)) return null;
  if (/corner\s*-?\s*box|box\s*-?\s*corner|st34b?-?box|narożnik\w*\s+box/.test(text)) return 'box';
  if (/\bl[\s-]*corner\b|narożnik\w*\s+l\b|al34c21/.test(text)) return 'l';
  return null;
}

/**
 * Karty wieży i narożników z wyników szukania „Quadro” i „corner” w magazynie (także bez wymiarów na karcie); przy kilku kartach
 * jednego rodzaju — pierwsza po nazwie.
 */
export function trussTowerParts(items: SceneCatalogItem[]): TrussTowerParts {
  const out: TrussTowerParts = { segments: {}, bases: {}, corners: {} };
  for (const item of [...items].sort((a, b) => a.catalog.name.localeCompare(b.catalog.name, 'pl'))) {
    const length = trussSegmentFromCard(item.catalog);
    if (length !== null) {
      const key = towerSegmentKey(length);
      if (!out.segments[key]) out.segments[key] = item;
      continue;
    }
    const corner = trussCornerFromCard(item.catalog);
    if (corner) {
      if (!out.corners[corner]) out.corners[corner] = item;
      continue;
    }
    const base = trussBaseFromName(item.catalog.name);
    if (base && !out.bases[base]) out.bases[base] = item;
  }
  return out;
}

// MARK: Narożniki i złącza kratownicy (u526)

/** Narożniki w palecie i panelu: Corner Box Stageworx ST34B-Box i narożnik L Alustage AL34C21 (`TRUSS_CORNER`). */
export const TRUSS_CORNER_KINDS: { value: TrussCornerKind; label: string; detail: string }[] = [
  { value: 'box', label: 'Narożnik Corner Box', detail: 'sześcian 29 × 29 × 29 cm, złącza z 6 stron' },
  { value: 'l', label: 'Narożnik L 90°', detail: 'ramiona 50 × 50 cm, przekrój 29 cm' },
];
export const TRUSS_CORNER_PLANES: { value: TrussCornerPlane; label: string }[] = [
  { value: 'flat', label: 'Poziomo — rama' },
  { value: 'down', label: 'Pionowo — ramię w dół (na wieżę)' },
  { value: 'up', label: 'Pionowo — ramię w górę' },
];
/** Preset palety narożnika (`corner-box`, `corner-l`). */
export const trussCornerPreset = (kind: TrussCornerKind) => `corner-${kind}`;
export const trussCornerFromPreset = (preset: string | null): TrussCornerKind | null => (preset === 'corner-box' ? 'box' : preset === 'corner-l' ? 'l' : null);

/** Narożnik kratownicy (`params.corner`); `null` — odcinki w linii albo wieża. */
export const trussCornerOf = (item: Pick<SceneItem, 'kind' | 'params'>): TrussCornerKind | null =>
  (item.kind === 'truss' && (item.params.corner === 'box' || item.params.corner === 'l') ? item.params.corner : null);
/** Ułożenie narożnika L (`params.corner_plane`); Corner Box — zawsze `flat`. */
export const trussCornerPlane = (item: Pick<SceneItem, 'kind' | 'params'>): TrussCornerPlane => {
  const plane = item.params.corner_plane;
  return trussCornerOf(item) === 'l' && (plane === 'down' || plane === 'up') ? plane : 'flat';
};
/** Odległość ściany złącza od środka węzła [m]: Corner Box — pół boku, L — ramię bez pół przekroju. */
export const trussCornerReach = (kind: TrussCornerKind) => (kind === 'box' ? TRUSS_CORNER.box / 2 : TRUSS_CORNER.leg - TRUSS_CORNER.section / 2);

/** Obrys narożnika w układzie elementu [m]: w rzucie (x — w przód, y — w lewo) i w pionie względem `item.z` (środek węzła). */
export function trussCornerBounds(kind: TrussCornerKind, plane: TrussCornerPlane) {
  const h = TRUSS_CORNER.section / 2;
  if (kind === 'box') {
    const b = TRUSS_CORNER.box / 2;
    return { x0: -b, x1: b, y0: -b, y1: b, z0: -b, z1: b };
  }
  const f = trussCornerReach('l');
  if (plane === 'down') return { x0: -h, x1: f, y0: -h, y1: h, z0: -f, z1: h };
  if (plane === 'up') return { x0: -h, x1: f, y0: -h, y1: h, z0: -h, z1: f };
  return { x0: -h, x1: f, y0: -h, y1: f, z0: -h, z1: h };
}

/** Nazwa nowego narożnika bez karty w magazynie. */
export const trussCornerLabel = (kind: TrussCornerKind) => TRUSS_CORNER_KINDS.find((k) => k.value === kind)!.label;

/**
 * Złącze kratownicy (u526): środek ściany złącza (4 gniazda stożkowe) i kierunek na zewnątrz — w układzie rzutu. Kratownica
 * w linii — dwa końce, wieża — wierzch bez płyty 31 × 31 i spód bez podstawy, Corner Box — 6 ścian, L — końce obu ramion.
 */
export interface TrussJoint { x: number; y: number; z: number; nx: number; ny: number; nz: number }

/** Złącza elementu kratownicy w układzie rzutu; inne elementy — bez złączy. */
export function trussJoints(item: SceneItem, entry: SceneCatalogEntry | null): TrussJoint[] {
  if (item.kind !== 'truss') return [];
  const r = (item.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const at = (lx: number, ly: number, lz: number, nx: number, ny: number, nz: number): TrussJoint => ({
    x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c, z: item.z + lz, nx: nx * c - ny * s, ny: nx * s + ny * c, nz,
  });
  const corner = trussCornerOf(item);
  if (corner === 'box') {
    const d = trussCornerReach('box');
    return [at(d, 0, 0, 1, 0, 0), at(-d, 0, 0, -1, 0, 0), at(0, d, 0, 0, 1, 0), at(0, -d, 0, 0, -1, 0), at(0, 0, d, 0, 0, 1), at(0, 0, -d, 0, 0, -1)];
  }
  if (corner === 'l') {
    const d = trussCornerReach('l');
    const [bx, by, bz] = trussCornerPoint(trussCornerPlane(item), 0, 1, 0);
    return [at(d, 0, 0, 1, 0, 0), at(bx * d, by * d, bz * d, bx, by, bz)];
  }
  const size = entry?.size_m ?? DEFAULT_SIZE;
  if (isTrussTower(item)) {
    const tower = trussTower(item.params, size.d);
    const out: TrussJoint[] = [];
    if (!tower.base) out.push(at(0, 0, 0, 0, 0, -1));
    if (!tower.top) out.push(at(0, 0, trussTowerHeight(tower), 0, 0, 1));
    return out;
  }
  const half = trussLineLength(item.params, size.d) / 2;
  return [at(0, half, 0, 0, 1, 0), at(0, -half, 0, 0, -1, 0)];
}

/** Przyciąganie złączy przy przesuwaniu: najdalej tyle [m] między złączami (w rzucie albo w przestrzeni). */
export const TRUSS_SNAP = 0.3;
/** Złącza stykają się: środki ścian bliżej niż 1 cm, kierunki przeciwne. */
const JOINT_TOUCH = 0.01;
const touching = (a: TrussJoint, b: TrussJoint) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < JOINT_TOUCH && a.nx * b.nx + a.ny * b.ny + a.nz * b.nz < -0.99;

/** Wolne złącza kratownic sceny (bez elementów `skip`): żadne inne złącze nie przylega do nich ścianą. */
export function freeTrussJoints(
  items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, skip: ReadonlySet<string> = new Set(),
): { item: SceneItem; joint: TrussJoint; index: number }[] {
  const all = items.filter((i) => i.kind === 'truss' && !skip.has(i.id))
    .flatMap((item) => trussJoints(item, entryOf(item)).map((joint, index) => ({ item, joint, index })));
  return all.filter((a) => !all.some((b) => b.item.id !== a.item.id && touching(a.joint, b.joint)));
}

/** Ułożenie elementu kratownicy po dopasowaniu złącza: położenie, kierunek i obrót względem poprzedniego [°]. */
export interface TrussFit { x: number; y: number; z: number; rotation: number; turn: number }

/**
 * Dopasowanie złącza `index` elementu do złącza `target` innego elementu (ściana do ściany, u526): obrót wokół pionu — złącza poziome
 * kierunkami przeciw sobie, pionowe (wierzch wieży, spód i wierzch Corner Box, pionowe ramię L) z przekrojem w linii z drugim
 * elementem (co 90°) — i przesunięcie. `null` — złącza nie pasują (poziome do pionowego albo zwrócone w tę samą stronę).
 */
export function trussFit(
  item: SceneItem, index: number, target: TrussJoint, targetRotation: number, entry: SceneCatalogEntry | null,
): TrussFit | null {
  const own = trussJoints(item, entry)[index];
  if (!own) return null;
  const level = (j: TrussJoint) => Math.abs(j.nz) < 1e-6;
  let turn: number;
  if (level(own) && level(target)) {
    turn = ((Math.atan2(-target.ny, -target.nx) - Math.atan2(own.ny, own.nx)) * 180) / Math.PI;
  } else if (Math.abs(own.nz) > 0.999 && Math.abs(target.nz) > 0.999 && own.nz * target.nz < 0) {
    const d = targetRotation - item.rotation;
    turn = d - 90 * Math.round(d / 90);
  } else {
    return null;
  }
  const rotation = normalizeDegrees(item.rotation + normalizeDegrees(turn));
  const turned = trussJoints({ ...item, rotation }, entry)[index];
  return {
    x: round(item.x + target.x - turned.x), y: round(item.y + target.y - turned.y), z: round(item.z + target.z - turned.z),
    rotation, turn: normalizeDegrees(rotation - item.rotation),
  };
}

/**
 * Przyciąganie przy przesuwaniu (u526, jak w Capture): element kratownicy w ułożeniu z przeciągnięcia (`item`) dosuwa się złączem do
 * najbliższego wolnego złącza innej kratownicy — do `TRUSS_SNAP` (`plan` — w rzucie, przy przesuwaniu po podłodze), z obrotem
 * najwyżej o 45°. Wieża zostaje na swojej wysokości (stoi na podłodze albo scenie). `null` — nic w pobliżu.
 */
export function trussSnap(
  item: SceneItem, items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, plan: boolean,
): TrussFit | null {
  if (item.kind !== 'truss') return null;
  const entry = entryOf(item);
  const own = trussJoints(item, entry);
  if (!own.length) return null;
  const tower = isTrussTower(item);
  let best: { gap: number; fit: TrussFit } | null = null;
  for (const target of freeTrussJoints(items, entryOf, new Set([item.id]))) {
    own.forEach((j, index) => {
      const t = target.joint;
      const gap = plan || tower ? Math.hypot(t.x - j.x, t.y - j.y) : Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z);
      if (gap > TRUSS_SNAP) return;
      const fit = trussFit(item, index, t, target.item.rotation, entry);
      if (!fit || Math.abs(fit.turn) > 45 + 1e-9) return;
      if (!best || gap < best.gap - 1e-9 || (gap <= best.gap + 1e-9 && Math.abs(fit.turn) < Math.abs(best.fit.turn))) best = { gap, fit };
    });
  }
  const found = best as { gap: number; fit: TrussFit } | null;
  if (!found) return null;
  return tower ? { ...found.fit, z: item.z } : found.fit;
}

/**
 * Łączenie kratownic przy szybkim łączeniu (u526): przesuwana jednostka (element z grupą) obraca się wokół elementu `id`
 * (punkt `px`, `py`) o `turn` [°] i przesuwa o `dx`, `dy`, `dz`.
 */
export interface TrussLink { moveB: boolean; id: string; turn: number; px: number; py: number; dx: number; dy: number; dz: number; text: string }

/**
 * Szybkie łączenie dwóch jednostek z kratownicami (u526): najbliższa para wolnych, pasujących złączy — złącze jednej jednostki
 * dosuwa się ścianą do złącza drugiej. Zostaje na miejscu jednostka z wieżą (stoi na podłodze); gdy obie mają wieże albo żadna —
 * przesuwa się mniejsza (przy równych — druga). Przesuwana jednostka z wieżą nie zmienia wysokości — różnica w opisie. `null` —
 * w którejś jednostce nie ma kratownicy albo żadne wolne złącza nie pasują.
 */
export function trussLink(
  unitA: SceneItem[], unitB: SceneItem[], items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null,
): TrussLink | null {
  if (!unitA.some((i) => i.kind === 'truss') || !unitB.some((i) => i.kind === 'truss')) return null;
  const groundedA = unitA.some(isTrussTower);
  const groundedB = unitB.some(isTrussTower);
  const moveB = groundedA !== groundedB ? groundedA : unitB.length <= unitA.length;
  const moving = new Set((moveB ? unitB : unitA).map((i) => i.id));
  const fixed = new Set((moveB ? unitA : unitB).map((i) => i.id));
  const grounded = moveB ? groundedB : groundedA;
  const free = freeTrussJoints(items, entryOf);
  let best: { gap: number; fit: TrussFit; item: SceneItem; target: SceneItem } | null = null;
  for (const own of free.filter((f) => moving.has(f.item.id))) {
    for (const target of free.filter((f) => fixed.has(f.item.id))) {
      const j = own.joint;
      const t = target.joint;
      const fit = trussFit(own.item, own.index, t, target.item.rotation, entryOf(own.item));
      if (!fit) continue;
      const gap = Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z);
      if (!best || gap < best.gap - 1e-9 || (gap <= best.gap + 1e-9 && Math.abs(fit.turn) < Math.abs(best.fit.turn))) {
        best = { gap, fit, item: own.item, target: target.item };
      }
    }
  }
  const found = best as { gap: number; fit: TrussFit; item: SceneItem; target: SceneItem } | null;
  if (!found) return null;
  const { fit, item, target } = found;
  const dz = grounded ? 0 : round(fit.z - item.z);
  const off = grounded ? round(fit.z - item.z) : 0;
  const text = `złączem do „${target.name}”${Math.abs(off) > 0.005
    ? ` (złącza ${round(Math.abs(off), 2).toLocaleString('pl-PL')} m od siebie w pionie — zmień odcinki wieży)` : ''}`;
  return { moveB, id: item.id, turn: fit.turn, px: item.x, py: item.y, dx: round(fit.x - item.x), dy: round(fit.y - item.y), dz, text };
}

/** Przesunięcie elementów `ids` po łączeniu kratownic (`TrussLink`): obrót wokół punktu, potem przesunięcie — położenia co 1 mm. */
export function moveTrussUnit(items: SceneItem[], ids: ReadonlySet<string>, link: TrussLink): SceneItem[] {
  const t = (link.turn * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return items.map((i) => {
    if (!ids.has(i.id)) return i;
    const ox = i.x - link.px;
    const oy = i.y - link.py;
    return {
      ...i, x: round(link.px + ox * c - oy * s + link.dx), y: round(link.py + ox * s + oy * c + link.dy), z: round(i.z + link.dz),
      rotation: link.turn ? normalizeDegrees(i.rotation + link.turn) : i.rotation,
    };
  });
}

/**
 * Kotwiczenie przy szybkim łączeniu (u430): lampa stojąca, element dekoracji albo rekwizyt staje na środku wierzchu wieży;
 * urządzenie wiszące — pod kratownicą poziomą, na bliższej dolnej rurze, w obrębie odcinków; stojące — na niej; przy narożniku
 * (u526) — na środku węzła, na wierzchu albo pod spodem; głośnik — na wierzchu sztycy w subwooferze (u438); scenografia (u523) — bok
 * przy boku, góra nad ekranem na wierzchu boku. Przesunięcie dla elementu (całej jego grupy) albo `null`. Dwie kratownice — `trussLink`.
 */
export function linkAnchor(
  a: SceneItem, b: SceneItem, entryOf: (item: SceneItem) => SceneCatalogEntry | null,
): { id: string; dx: number; dy: number; dz: number; text: string; rotation?: number } | null {
  if (a.kind === 'scenery' && b.kind === 'scenery') return sceneryAnchor(a, b);
  // Sztyca w subwooferze (u438): głośnik na podłodze (też LINA na jarzmie albo uchwycie U z adapterem) staje spodem na wierzchu
  // sztycy, w jej osi.
  for (const [sub, other] of [[a, b], [b, a]] as const) {
    if (sub.kind !== 'speaker' || other.kind !== 'speaker' || String(other.params.stack || 'ground') !== 'ground') continue;
    const pole = speakerPole(sub, entryOf(sub));
    if (!pole) continue;
    const top = sub.z + pole.top;
    const dx = round(sub.x - other.x);
    const dy = round(sub.y - other.y);
    const dz = round(top - other.z);
    return dx || dy || dz ? { id: other.id, dx, dy, dz, text: `na sztycy subwoofera (${round(top, 2).toLocaleString('pl-PL')} m)` } : null;
  }
  for (const [truss, other] of [[a, b], [b, a]] as const) {
    if (truss.kind !== 'truss' || other.kind === 'truss') continue;
    // Telewizor na kratownicy (u578): półzłącza uchwytu na dolnej rurze kratownicy poziomej po stronie, w którą patrzy ekran
    // (kierunek telewizora — prostopadle do kratownicy, szerokość wzdłuż rury), w obrębie odcinków; inne ustawienia — bez zmian.
    if (other.kind === 'tv') {
      if (tvMountOf(other.params) !== 'truss' || trussCornerOf(truss) || isTrussTower(truss)) return null;
      const size = entryOf(truss)?.size_m ?? DEFAULT_SIZE;
      const r = (truss.rotation * Math.PI) / 180;
      const c = Math.cos(r);
      const s = Math.sin(r);
      const facing = Math.cos(((other.rotation - truss.rotation) * Math.PI) / 180) >= 0 ? 1 : -1;
      const spec = tvOf(other, entryOf(other));
      const reach = Math.max(0, trussLineLength(truss.params, size.d) / 2 - (tvRails(spec)?.s ?? 0) - TV.truss.coupler.w / 2);
      const along = Math.max(-reach, Math.min(reach, -(other.x - truss.x) * s + (other.y - truss.y) * c));
      const across = facing * (size.w / 2 - TRUSS.chord);
      const z = truss.z - size.w / 2;
      const rotation = normalizeDegrees(truss.rotation + (facing > 0 ? 0 : 180));
      const dx = round(truss.x + across * c - along * s - other.x);
      const dy = round(truss.y + across * s + along * c - other.y);
      const dz = round(z - other.z);
      const turn = normalizeDegrees(rotation - other.rotation) !== 0;
      return dx || dy || dz || turn
        ? { id: other.id, dx, dy, dz, ...(turn ? { rotation } : {}), text: `na uchwycie na kratownicy (rura na ${round(z, 2).toLocaleString('pl-PL')} m)` }
        : null;
    }
    // Głośnik — ustawienie dozwolone dla karty (u440: subwoofer ze starszej sceny „na statywie” — na podłodze).
    const stack = other.kind === 'speaker' ? speakerStackOf(other, entryOf(other)) : '';
    const mount = other.kind === 'fixture' ? (other.params.mount === 'hanging' ? 'hanging' : other.params.mount === 'stand' ? 'stand' : 'standing')
      : other.kind === 'speaker' ? (stack === 'flown' ? 'hanging' : stack === 'stand' ? 'stand' : 'standing')
        : ['prop', 'composition', 'decor'].includes(other.kind) ? 'standing' : other.kind === 'mirror_ball' ? 'hanging' : null;
    if (!mount || mount === 'stand') return null;
    const size = entryOf(truss)?.size_m ?? DEFAULT_SIZE;
    const move = (x: number, y: number, z: number, text: string) => {
      const dx = round(x - other.x);
      const dy = round(y - other.y);
      const dz = round(z - other.z);
      return dx || dy || dz ? { id: other.id, dx, dy, dz, text } : null;
    };
    // Narożnik (u526): na środku węzła — stojące na wierzchu, wiszące pod spodem.
    const corner = trussCornerOf(truss);
    if (corner) {
      const b = trussCornerBounds(corner, trussCornerPlane(truss));
      const z = truss.z + (mount === 'hanging' ? b.z0 : b.z1);
      return move(truss.x, truss.y, z, `${mount === 'hanging' ? 'pod narożnikiem' : 'na narożniku'} (${round(z, 2).toLocaleString('pl-PL')} m)`);
    }
    if (isTrussTower(truss)) {
      if (mount !== 'standing') return null;
      const top = truss.z + trussTowerHeight(trussTower(truss.params, size.d));
      return move(truss.x, truss.y, top, `na wierzchu wieży (${round(top, 2).toLocaleString('pl-PL')} m)`);
    }
    // Kratownica pozioma: odcinki wzdłuż lokalnej osi Y, przekrój w poprzek (`sceneItemBounds`).
    const r = (truss.rotation * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const dx = other.x - truss.x;
    const dy = other.y - truss.y;
    const half = trussLineLength(truss.params, size.d) / 2;
    const along = Math.max(-half, Math.min(half, -dx * s + dy * c));
    const chord = size.w / 2 - TRUSS.chord;
    const across = mount === 'hanging' ? (dx * c + dy * s >= 0 ? chord : -chord) : 0;
    const x = truss.x + across * c - along * s;
    const y = truss.y + across * s + along * c;
    if (mount === 'hanging') {
      const z = truss.z - size.w / 2;
      return move(x, y, z, `pod kratownicą (${round(z, 2).toLocaleString('pl-PL')} m)`);
    }
    const z = truss.z + size.w / 2;
    return move(x, y, z, `na kratownicy (${round(z, 2).toLocaleString('pl-PL')} m)`);
  }
  return null;
}

export function emptyScene(room: SceneRoom | null = null): VisualizationScene {
  return { format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items: [], ...(room ? { room } : {}) };
}

/** Sala lokalizacji (`locations.rooms`, wymiary z „Danych technicznych” sali). */
export interface LocationRoomSize {
  id: string;
  name: string;
  length: number | null;
  width: number | null;
  height: number | null;
}

/**
 * Sala do wizualizacji bez rzutu z wybranych sal lokalizacji: jedna sala — jej wymiary; kilka — obok siebie (długość
 * najdłuższej, szerokości zsumowane — jak sale łączone ścianami przesuwnymi), wysokość najniższa znana. Sale bez wymiarów
 * nie wchodzą do sumy; `null` — żadna wybrana sala nie ma długości i szerokości.
 */
export function roomFromLocationRooms(rooms: LocationRoomSize[]): SceneRoom | null {
  const sized = rooms.filter((r) => r.length && r.width && r.length > 0 && r.width > 0);
  if (!sized.length) return null;
  const heights = rooms.map((r) => r.height).filter((h): h is number => !!h && h > 0);
  const clamp = (v: number, k: keyof typeof ROOM_LIMITS) => Math.min(ROOM_LIMITS[k].max, Math.max(ROOM_LIMITS[k].min, round(v, 2)));
  return {
    length: clamp(Math.max(...sized.map((r) => r.length!)), 'length'),
    width: clamp(sized.reduce((sum, r) => sum + r.width!, 0), 'width'),
    height: clamp(heights.length ? Math.min(...heights) : DEFAULT_CEILING_M, 'height'),
    rooms: rooms.map((r) => r.name).filter(Boolean).slice(0, 20),
  };
}

/** Sala z żądania (tworzenie, zapis sceny): wymiary w zakresie — inaczej błąd po polsku. */
export function checkSceneRoom(input: unknown): { room: SceneRoom | null; error: string | null } {
  if (input === null || input === undefined) return { room: null, error: null };
  if (typeof input !== 'object') return { room: null, error: 'Nieprawidłowe wymiary sali.' };
  const raw = input as Record<string, unknown>;
  const out: Partial<SceneRoom> = {};
  for (const key of ['length', 'width', 'height'] as const) {
    const n = Number(raw[key]);
    const spec = ROOM_LIMITS[key];
    if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
      return { room: null, error: `${spec.label} sali od ${spec.min} do ${spec.max} m.` };
    }
    out[key] = round(n, 2);
  }
  const rooms = Array.isArray(raw.rooms) ? raw.rooms.map((r) => String(r ?? '').trim().slice(0, 120)).filter(Boolean).slice(0, 20) : [];
  const room: SceneRoom = { length: out.length!, width: out.width!, height: out.height!, rooms };
  if (raw.outline !== undefined && raw.outline !== null) {
    if (!Array.isArray(raw.outline) || raw.outline.length < 3 || raw.outline.length > ROOM_MAX_VERTICES) {
      return { room: null, error: `Kształt sali: od 3 do ${ROOM_MAX_VERTICES} narożników.` };
    }
    const outline: [number, number][] = [];
    for (const v of raw.outline) {
      const x = Number(Array.isArray(v) ? v[0] : NaN);
      const y = Number(Array.isArray(v) ? v[1] : NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1000 || Math.abs(y) > 1000) return { room: null, error: 'Kształt sali: narożnik poza zakresem.' };
      outline.push([round(x), round(y)]);
    }
    const arcs = outline.map((a, i) => {
      const value = Array.isArray(raw.arcs) ? Number(raw.arcs[i] ?? 0) : 0;
      const b = outline[(i + 1) % outline.length];
      const limit = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
      return Number.isFinite(value) ? round(Math.max(-limit, Math.min(limit, value)), 3) : 0;
    });
    room.outline = outline;
    room.arcs = arcs.some((a) => a !== 0) ? arcs : null;
    const [x0, y0, x1, y1] = roomBaseBounds(room);
    if (x1 - x0 > ROOM_LIMITS.length.max || y1 - y0 > ROOM_LIMITS.width.max || x1 - x0 < ROOM_LIMITS.length.min || y1 - y0 < ROOM_LIMITS.width.min) {
      return { room: null, error: `Kształt sali: wymiary obrysu od ${ROOM_LIMITS.length.min} do ${ROOM_LIMITS.length.max} m.` };
    }
    room.length = round(x1 - x0, 2);
    room.width = round(y1 - y0, 2);
  }
  return { room, error: null };
}

/**
 * Obszary sali z żądania (zapis sceny): najwyżej 30, każdy sprawdzony (`checkRoomShape`), powtórzone id — nowe. Z salą bez
 * rzutu: nie da się wyciąć całej sali, sala z obszarami do 300 × 300 m.
 */
export function checkSceneShapes(input: unknown, room: SceneRoom | null): { shapes: SceneRoomShape[]; error: string | null } {
  if (input === undefined || input === null) return { shapes: [], error: null };
  if (!Array.isArray(input) || input.length > ROOM_MAX_SHAPES) return { shapes: [], error: `Obszary sali: najwyżej ${ROOM_MAX_SHAPES}.` };
  const shapes: SceneRoomShape[] = [];
  const ids = new Set<string>();
  for (const [index, value] of input.entries()) {
    const shape = checkRoomShape(value, index);
    if (typeof shape === 'string') return { shapes: [], error: shape };
    // Strefa podłogi (u411): nawierzchnia jak podłoga sali — wzór albo próbka ze zdjęcia.
    if (shape.op === 'floor') {
      const raw = value && typeof value === 'object' ? (value as Record<string, unknown>).floor : undefined;
      if (raw !== undefined && raw !== null) {
        const surface = checkSceneFloor(raw);
        if (surface.error) return { shapes: [], error: `Strefa podłogi ${index + 1}: ${surface.error.charAt(0).toLowerCase()}${surface.error.slice(1)}` };
        if (surface.floor) shape.floor = surface.floor;
      }
    }
    if (ids.has(shape.id)) shape.id = `k${index + 1}`;
    while (ids.has(shape.id)) shape.id = `${shape.id}x`;
    ids.add(shape.id);
    shapes.push(shape);
  }
  if (room && shapes.length) {
    const bounds = segmentsBounds(composeRoomRegion(roomPolygon(room), shapes).walls);
    if (!bounds) return { shapes: [], error: 'Obszary sali: odejmowane obszary wycinają całą salę.' };
    if (bounds[2] - bounds[0] > ROOM_LIMITS.length.max || bounds[3] - bounds[1] > ROOM_LIMITS.width.max) {
      return { shapes: [], error: `Sala z obszarami: najwyżej ${ROOM_LIMITS.length.max} × ${ROOM_LIMITS.width.max} m.` };
    }
  }
  return { shapes, error: null };
}

export const ROOM_MAX_VERTICES = 200;

/** Narożniki i łuki ścian sali bez rzutu do edycji kształtu (prostokąt z wymiarów, gdy kształtu jeszcze nie ma). */
export function roomOutline(room: SceneRoom): { outline: [number, number][]; arcs: number[] } {
  if (room.outline && room.outline.length >= 3) {
    return { outline: room.outline.map((p) => [p[0], p[1]] as [number, number]), arcs: room.outline.map((_, i) => room.arcs?.[i] ?? 0) };
  }
  const x = room.length / 2;
  const y = room.width / 2;
  return { outline: [[-x, -y], [x, -y], [x, y], [-x, y]], arcs: [0, 0, 0, 0] };
}

/** Środek ściany i (od narożnika i do i+1), na łuku — jego szczyt. */
export function roomEdgeMidpoint(outline: [number, number][], arcs: number[], i: number): [number, number] {
  const n = outline.length;
  const a = outline[i];
  const b = outline[(i + 1) % n];
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const sagitta = arcs[i] ?? 0;
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!sagitta || chord < 1e-6) return [mx, my];
  let area = 0;
  for (let k = 0; k < n; k++) area += outline[k][0] * outline[(k + 1) % n][1] - outline[(k + 1) % n][0] * outline[k][1];
  const ccw = area > 0;
  const nx = (ccw ? b[1] - a[1] : a[1] - b[1]) / chord;
  const ny = (ccw ? a[0] - b[0] : b[0] - a[0]) / chord;
  return [mx + nx * sagitta, my + ny * sagitta];
}

/**
 * Obrys sali bez rzutu jako wielokąt (łuki rozpisane na odcinki co ok. 0,4 m): własny kształt albo prostokąt
 * długość × szerokość ze środkiem w 0,0.
 */
export function roomPolygon(room: SceneRoom): [number, number][] {
  const outline = room.outline && room.outline.length >= 3 ? room.outline : null;
  if (!outline) {
    const x = room.length / 2;
    const y = room.width / 2;
    return [[-x, -y], [x, -y], [x, y], [-x, y]];
  }
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % outline.length];
    area += ax * by - bx * ay;
  }
  const ccw = area > 0;
  const out: [number, number][] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    out.push(a);
    const sagitta = room.arcs?.[i] ?? 0;
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!sagitta || chord < 1e-6) continue;
    // Normalna na zewnątrz sali: po prawej od kierunku ściany przy obiegu przeciwnym do wskazówek zegara.
    const nx = (ccw ? b[1] - a[1] : a[1] - b[1]) / chord;
    const ny = (ccw ? a[0] - b[0] : b[0] - a[0]) / chord;
    const h = Math.abs(sagitta);
    const sign = Math.sign(sagitta);
    const d = chord / 2;
    const r = (d * d + h * h) / (2 * h);
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const cx = mx + nx * sign * (h - r);
    const cy = my + ny * sign * (h - r);
    const startAngle = Math.atan2(a[1] - cy, a[0] - cx);
    const span = 2 * Math.asin(Math.min(1, d / r));
    const apex = [mx + nx * sign * h, my + ny * sign * h];
    const dir = Math.sign((a[0] - cx) * (apex[1] - cy) - (a[1] - cy) * (apex[0] - cx)) || 1;
    const steps = Math.max(4, Math.min(48, Math.ceil((span * r) / 0.4)));
    for (let k = 1; k < steps; k++) {
      const angle = startAngle + dir * span * (k / steps);
      out.push([round(cx + r * Math.cos(angle)), round(cy + r * Math.sin(angle))]);
    }
  }
  return out;
}

/** Wysokość sali do sprawdzenia sufitu i ścian w 3D: najniższa z wybranych części rzutu, sala z wymiarów albo domyślna. */
export function sceneCeiling(
  planParts: { name: string; heightM: number | null }[] | null, chosen: string[], room: SceneRoom | null | undefined,
): number {
  if (planParts && planParts.length) {
    const heights = planParts.filter((p) => !chosen.length || chosen.includes(p.name)).map((p) => p.heightM).filter((h): h is number => !!h && h > 0);
    return heights.length ? Math.min(...heights) : DEFAULT_CEILING_M;
  }
  return room?.height ?? DEFAULT_CEILING_M;
}

/** Zakres sali bazowej (wymiary albo narożniki i łuki — bez kształtów): [x0, y0, x1, y1]. */
export function roomBaseBounds(room: SceneRoom): [number, number, number, number] {
  if (!room.outline || room.outline.length < 3) return [-room.length / 2, -room.width / 2, room.length / 2, room.width / 2];
  const pts = roomPolygon(room);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Bez obszarów (wspólna pusta lista — klucz pamięci podręcznej). */
const NO_SHAPES: SceneRoomShape[] = [];
/**
 * Sala bez rzutu z obszarami (ściany i pierścienie granicy) — liczona raz dla pary obiektów sala + lista obszarów (w edytorze
 * się nie zmieniają, tylko podmieniają).
 */
const regionCache = new WeakMap<SceneRoom, WeakMap<SceneRoomShape[], RoomRegion>>();
export function roomRegion(room: SceneRoom, shapes: SceneRoomShape[] | null | undefined = NO_SHAPES): RoomRegion {
  const list = shapes && shapes.length ? shapes : NO_SHAPES;
  let byShapes = regionCache.get(room);
  if (!byShapes) {
    byShapes = new WeakMap();
    regionCache.set(room, byShapes);
  }
  let region = byShapes.get(list);
  if (!region) {
    region = composeRoomRegion(roomPolygon(room), list);
    byShapes.set(list, region);
  }
  return region;
}

/** Zakres sali bez rzutu w układzie rzutu (z obszarami): [x0, y0, x1, y1]. */
export function roomBounds(room: SceneRoom, shapes?: SceneRoomShape[] | null): [number, number, number, number] {
  if (!shapes?.length) return roomBaseBounds(room);
  return segmentsBounds(roomRegion(room, shapes).walls) ?? roomBaseBounds(room);
}

/** Ściany sali bez rzutu jako odcinki (płaska lista x1, y1, x2, y2), z obszarami. */
export function roomWallSegments(room: SceneRoom, shapes?: SceneRoomShape[] | null): number[] {
  return roomRegion(room, shapes).walls;
}

/** Podłoga sali bez rzutu: trójkąty (kolejne trójki punktów), z obszarami. */
export function roomFloorTriangles(room: SceneRoom, shapes?: SceneRoomShape[] | null): [number, number][] {
  return regionTriangles(roomRegion(room, shapes).rings);
}



// MARK: Scena — podesty i obicie (u399)

/**
 * Obicie boków sceny (`cover`; dawniej `skirt` — wysłona tak / nie): wysłona — tkanina w fałdach; koc (gładki materiał) i HIPS
 * (płyty) — jednolity panel na całą długość boku, bez łączeń podestów (u401); bez — widać nogi podestów. Strony (`cover_sides`):
 * przód i boki, tylko przód albo dookoła; kolor (`cover_color`). Wierzch sceny osobno (`top_cover`, u401): podesty (sklejka), koc
 * albo HIPS na całym wierzchu, kolor (`top_color`). Te same reguły w aplikacji na Maca (`SceneStage`) i w wizualizatorze
 * (`geometry.py`).
 */
export type StageCover = 'none' | 'skirt' | 'molton' | 'hips';
export const STAGE_COVERS: { value: StageCover; label: string; color: string }[] = [
  { value: 'skirt', label: 'Wysłona (tkanina w fałdach)', color: '#141416' },
  { value: 'molton', label: 'Koc (gładki materiał)', color: '#1d1d20' },
  { value: 'hips', label: 'HIPS (płyty)', color: '#f2f2f0' },
  { value: 'none', label: 'Bez obicia (widać nogi)', color: '#1d1d20' },
];
/** Wierzch sceny (u401): podesty bez pokrycia albo koc / HIPS na całym wierzchu (bez łączeń podestów). */
export type StageTopCover = 'none' | 'molton' | 'hips';
export const STAGE_TOP_COVERS: { value: StageTopCover; label: string; color: string }[] = [
  { value: 'none', label: 'Podesty (sklejka)', color: '#3b2f27' },
  { value: 'molton', label: 'Koc', color: '#1d1d20' },
  { value: 'hips', label: 'HIPS', color: '#f2f2f0' },
];
export type StageCoverSides = 'three' | 'front' | 'all';
export const STAGE_COVER_SIDES: { value: StageCoverSides; label: string }[] = [
  { value: 'three', label: 'Przód i boki' },
  { value: 'front', label: 'Tylko przód' },
  { value: 'all', label: 'Dookoła' },
];
/** Podest jak w magazynie, gdy karta nie ma wymiarów: 1 × 2 m, rama 9 cm. */
export const DEFAULT_DECK = { w: 1, d: 2, h: 0.09 };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function stageCover(p: Record<string, SceneParamValue>): StageCover {
  const found = STAGE_COVERS.find((c) => c.value === p.cover);
  if (found) return found.value;
  return p.skirt === false ? 'none' : 'skirt';
}

export const stageCoverSides = (p: Record<string, SceneParamValue>): StageCoverSides =>
  STAGE_COVER_SIDES.find((s) => s.value === p.cover_sides)?.value ?? 'three';

/** Kolor obicia: własny (`cover_color`) albo domyślny rodzaju. */
export function stageCoverColor(p: Record<string, SceneParamValue>): string {
  if (typeof p.cover_color === 'string' && HEX_COLOR.test(p.cover_color)) return p.cover_color.toLowerCase();
  return STAGE_COVERS.find((c) => c.value === stageCover(p))!.color;
}

export const stageTopCover = (p: Record<string, SceneParamValue>): StageTopCover =>
  STAGE_TOP_COVERS.find((c) => c.value === p.top_cover)?.value ?? 'none';

/** Kolor pokrycia wierzchu: własny (`top_color`) albo domyślny rodzaju. */
export function stageTopColor(p: Record<string, SceneParamValue>): string {
  if (typeof p.top_color === 'string' && HEX_COLOR.test(p.top_color)) return p.top_color.toLowerCase();
  return STAGE_TOP_COVERS.find((c) => c.value === stageTopCover(p))!.color;
}

/**
 * Podesty sceny (blaty jak w magazynie, np. 1 × 2 m): wymiar podestu wzdłuż szerokości sceny (`across`) i głębokości (`along`)
 * — `deck_turn` obraca podesty dłuższym bokiem w poprzek — liczba w poprzek i w głąb, czy scena składa się z całych podestów
 * (inaczej ostatni rząd / kolumna jest węższa — przy „Przelicz” scena pominięta) i podesty w układzie sceny (front x = 0,
 * scena w stronę −x; `lx`, `ly` — środek podestu).
 */
export function stageDecks(item: Pick<SceneItem, 'params'>, entry: SceneCatalogEntry | null) {
  const p = item.params;
  const deck = entry?.size_m ?? DEFAULT_DECK;
  const turned = p.deck_turn === true;
  const across = turned ? deck.d : deck.w;
  const along = turned ? deck.w : deck.d;
  const width = num(p.width, 6);
  const depth = num(p.depth, 4);
  const cols = Math.max(1, Math.ceil(width / across - 1e-6));
  const rows = Math.max(1, Math.ceil(depth / along - 1e-6));
  const fits = Math.abs(cols * across - width) < 1e-6 && Math.abs(rows * along - depth) < 1e-6;
  const decks: { lx: number; ly: number; along: number; across: number }[] = [];
  for (let r = 0; r < rows; r++) {
    const a = Math.min(along, depth - r * along);
    for (let c = 0; c < cols; c++) {
      const b = Math.min(across, width - c * across);
      decks.push({ lx: -(r * along + a / 2), ly: -width / 2 + c * across + b / 2, along: a, across: b });
    }
  }
  return { across, along, thickness: Math.min(deck.h > 0 ? deck.h : DEFAULT_DECK.h, num(p.height, 0.4)), width, depth, cols, rows, fits, decks };
}

/** Ułożenie podestów sceny (u525): dłuższym bokiem prostopadle do tyłu sceny (w głąb) albo równolegle (wzdłuż tyłu). */
export type StageDeckLayout = 'perpendicular' | 'parallel';
export const STAGE_DECK_LAYOUTS: { value: StageDeckLayout; label: string }[] = [
  { value: 'perpendicular', label: 'Dłuższym bokiem prostopadle do tyłu' },
  { value: 'parallel', label: 'Dłuższym bokiem równolegle do tyłu' },
];

/** Ułożenie podestów sceny (u525); `null` — podesty kwadratowe (ułożenie bez znaczenia). */
export function stageDeckLayout(item: Pick<SceneItem, 'params'>, entry: SceneCatalogEntry | null): StageDeckLayout | null {
  const { across, along } = stageDecks(item, entry);
  if (Math.abs(across - along) < 1e-9) return null;
  return across > along ? 'parallel' : 'perpendicular';
}

/** `deck_turn` dla ułożenia podestów z karty (u525): obrót tylko wtedy, gdy karta kładzie podest inaczej. */
export function stageDeckTurn(entry: SceneCatalogEntry | null, layout: StageDeckLayout): boolean {
  const deck = entry?.size_m ?? DEFAULT_DECK;
  return layout === 'parallel' ? deck.d > deck.w : deck.w > deck.d;
}

/** Nowy element w punkcie rzutu: parametry domyślne rodzaju i wpisu katalogu. */
export function newSceneItem(
  kind: SceneKind, at: { x: number; y: number; rotation?: number }, entry: SceneCatalogItem | null, id: string,
  stageHeight = 0, preset: string | null = null,
): SceneItem {
  const params: Record<string, SceneParamValue> = {};
  let z = 0;
  let name = entry?.catalog.name || sceneKindLabel(kind);
  switch (kind) {
    case 'stage': {
      const deck = entry?.catalog.size_m ?? { w: 1, d: 2, h: 0.09 };
      params.width = round(Math.max(1, Math.round(6 / deck.w)) * deck.w);
      params.depth = round(Math.max(1, Math.round(4 / deck.d)) * deck.d);
      params.height = 0.4;
      params.cover = 'skirt';
      params.cover_sides = 'three';
      name = 'Scena';
      break;
    }
    case 'stairs':
      params.steps = STAIRS_DEFAULT_STEPS;
      break;
    case 'led_wall':
      params.cols = 8;
      params.rows = 5;
      z = stageHeight;
      name = 'Ekran LED';
      break;
    case 'truss': {
      // Narożnik (u526): Corner Box albo L 90° (poziomo) na wysokości kratownicy — karta z magazynu albo bez karty.
      const corner = trussCornerFromPreset(preset);
      if (corner) {
        params.corner = corner;
        z = 3.5;
        name = entry?.catalog.name || trussCornerLabel(corner);
        break;
      }
      // Wieża (u430): jeden odcinek z karty stojący na podstawie aluminiowej 60 × 60 cm (karty podstawy dokłada edytor).
      const segment = preset === 'tower' && entry ? trussSegmentFromCard(entry.catalog) : null;
      if (preset === 'tower') {
        params.upright = true;
        if (segment) params[towerSegmentKey(segment)] = 1;
        params.base = 'alu60';
        name = 'Wieża z kratownicy';
        break;
      }
      params.count = 4;
      z = 3.5;
      name = 'Kratownica';
      break;
    }
    case 'lift':
      params.height = 3.35;
      break;
    case 'fixture':
      params.type = entry?.defaults.type || 'moving_head';
      params.mount = entry?.defaults.mount || 'standing';
      z = params.mount === 'hanging' ? 3.35 : stageHeight;
      break;
    case 'speaker':
      params.count = 1;
      // Ustawienie domyślne z karty, gdy dozwolone (u440: subwoofer nie staje na statywie).
      params.stack = speakerStackOf({ params: { stack: entry?.defaults.stack || 'ground' } }, entry?.catalog);
      z = params.stack === 'stand' ? 1.8 : 0;
      break;
    case 'table_round':
      params.diameter = 1.8;
      params.seats = 10;
      name = 'Stół';
      break;
    case 'table_rect':
      params.length = 1.8;
      params.width = 0.8;
      params.seats_per_side = 3;
      params.sides = 2;
      name = 'Stół prostokątny';
      break;
    case 'dance_floor':
      params.length = 6;
      params.width = 6;
      name = 'Parkiet';
      break;
    case 'buffet':
      Object.assign(params, { length: 2.4, width: 0.8, height: 0.9, dishes: 3, dish_shape: 'rect' });
      name = 'Bufet';
      break;
    case 'seating':
      Object.assign(params, { rows: 8, seats: 12, chair_width: 0.5, row_pitch: 0.9, aisle: 1.2, curve: 0 });
      name = 'Krzesła';
      break;
    case 'decor': {
      const d = DECOR_PRESETS.find((x) => x.id === preset) ?? DECOR_PRESETS[DECOR_PRESETS.length - 1];
      Object.assign(params, { shape: d.shape, width: d.width, depth: d.depth, height: d.height, color: d.color, preset: d.id });
      name = d.label;
      break;
    }
    case 'column':
      Object.assign(params, { shape: 'box', width: 0.4, depth: 0.4 });
      name = 'Słup';
      break;
    case 'window':
      Object.assign(params, { width: 1.5, height: 1.5, sill: 0.9 });
      name = 'Okno';
      break;
    case 'door':
      Object.assign(params, { width: 1, height: 2.1 });
      name = 'Drzwi';
      break;
    case 'audience':
      Object.assign(params, { length: 10, width: 8, ear: 'seated' });
      name = 'Widownia';
      break;
    case 'speaker_line':
      params.length = 8;
      name = 'Linia głośników';
      break;
    case 'mirror_ball':
      // Kula lustrzana (u452): wisi z silnikiem, punkt zawieszenia jak urządzenie wiszące (3,35 m); bez karty — 50 cm.
      if (!entry?.catalog.size_m) params.diameter = 0.5;
      params.motor = true;
      z = 3.35;
      if (!entry) name = 'Kula lustrzana';
      break;
    case 'stanchion':
      // Słupki z kordonem (u454): cztery słupki co 1,4 m, kordon czerwony, słupki złote.
      Object.assign(params, { count: STANCHION.count.default, spacing: STANCHION.spacing.default, rope: 'red', post: 'gold' });
      if (!entry) name = 'Słupki z kordonem';
      break;
    case 'dancers':
      // Bawiący się goście (u559): parkiet 6 × 6 m, 40 osób (udziały par, grup i kobiet — domyślne).
      Object.assign(params, { count: DANCERS.count.default, length: DANCERS.size.default, width: DANCERS.size.default });
      z = 0;
      name = 'Bawiący się goście';
      break;
    case 'person': {
      // Postać (u472): rola z wpisu palety (`rola` albo `rola:female` — kobieta, u476); wzrost i kolory — domyślne (w ustawieniach).
      const [key, body] = (preset ?? '').split(':');
      const role = PERSON_ROLES.find((r) => r.value === key) ?? PERSON_ROLES[1];
      params.role = role.value;
      if (body === 'female') params.body = 'female';
      z = stageHeight;
      name = personRoleLabel(role.value, body === 'female' ? 'female' : 'male');
      break;
    }
    case 'furniture': {
      // Meble sceniczne i parawany (u471): rodzaj z karty magazynu albo z gotowego wpisu palety (sofa — 2 albo 3 miejsca).
      const ready = FURNITURE_PRESETS.find((f) => f.id === preset) ?? null;
      const type = (entry ? furnitureCardType(entry.catalog) : null) ?? ready?.type ?? 'chair';
      params.type = type;
      if (type === 'sofa') params.seats = ready?.seats ?? 3;
      if (type === 'screen') params.style = (entry ? screenCardStyle(entry.catalog) : null) ?? 'frame';
      z = stageHeight;
      if (!entry) name = ready?.label ?? 'Mebel';
      break;
    }
    case 'attraction': {
      // Atrakcje (u477): rodzaj z karty magazynu albo z wpisu palety; wymiary z karty albo typowe, ustawienia — domyślne.
      const ready = ATTRACTION_TYPES.find((t) => t.value === preset)?.value ?? null;
      const type: AttractionType = (entry ? attractionCardType(entry.catalog) : null) ?? ready ?? 'roulette';
      params.type = type;
      z = 0;
      if (!entry) name = attractionLabel(type);
      break;
    }
    case 'scenery': {
      // Scenografia (u523): kształt i strona z wpisu palety (`gatsby-b2:left`); góra nad ekranem — na wysokości boków (3 m).
      const chosen = sceneryPreset(preset) ?? { piece: 'gatsby-b1' as const, side: 'left' as const };
      Object.assign(params, chosen);
      z = SCENERY_PIECES.find((p) => p.value === chosen.piece)?.top ? SCENERY.set.topZ : 0;
      name = sceneryLabel(chosen.piece, chosen.side);
      break;
    }
    case 'banner': {
      // Plakat (u557): 2 × 3 m, mocowanie z wpisu palety; górna krawędź — na najdłuższej sztycy statywu albo 3,2 m podwieszony.
      const mount = bannerPreset(preset) ?? 'stands';
      Object.assign(params, { width: BANNER.size.width, height: BANNER.size.height, mount });
      z = BANNER.top[mount];
      name = 'Plakat';
      break;
    }
    case 'tv': {
      // Telewizor (u460): na stojaku (do 65" North Bayou, większy — Neomounts), środek ekranu 1,5 m; spoza magazynu — 65".
      const own = entry ? tvCardInches(entry.catalog, tvLibrary(entry.catalog)) : null;
      if (own === null) params.diagonal = TV.inches.default;
      const inches = own ?? TV.inches.default;
      Object.assign(params, { mount: 'stand', stand: inches > TV_STANDS.ava1500.inches[1] ? 'm1950e' : 'ava1500', height: TV.height.default });
      if (!entry) name = tvName(inches);
      break;
    }
    case 'projection_screen':
      // Ekran zwijany z sufitu (u475): obraz 3 m 16:9, dolna krawędź 1 m nad podłogą, biała kaseta; montaż na suficie — edytor
      // ustawia wysokość sufitu sali (bez niej 3 m).
      Object.assign(params, {
        width: ROLL_SCREEN.width.default, format: '16:9', bottom: ROLL_SCREEN.bottom.default, casing: 'white',
      });
      z = 3;
      name = 'Ekran zwijany';
      break;
    default:
      break;
  }
  return {
    id, kind, name: name.slice(0, 120), equipmentId: entry?.equipmentId ?? null,
    x: round(at.x), y: round(at.y), z: round(z), rotation: normalizeDegrees(at.rotation ?? 0), tilt: 0, params,
  };
}

/**
 * Kompozycja dekoracji w punkcie rzutu (na stole — `z` to wysokość blatu): kopia ustawień, nazwa z biblioteki albo opis
 * podstawy, `library` — kompozycja z biblioteki (do „Zastosuj z biblioteki”).
 */
export function newCompositionItem(
  config: DecorConfig, name: string, at: { x: number; y: number; rotation?: number }, id: string, z = 0, library: string | null = null,
): SceneItem {
  return {
    id, kind: 'composition', name: (name.trim() || config.base.name).slice(0, 120), equipmentId: null,
    x: round(at.x), y: round(at.y), z: round(z), rotation: normalizeDegrees(at.rotation ?? 0), tilt: 0,
    params: library && UUID.test(library) ? { library } : {}, decor: config,
  };
}

// MARK: Grafika na ekranach (u398)

/**
 * Elementy z grafiką na froncie: ekran LED, telewizor (u460 — na szybie), inny sprzęt (monitor), dekoracje-prostopadłościany
 * (ścianka, roll-up) i plakat (u557).
 */
export const GRAPHIC_KINDS: SceneKind[] = ['led_wall', 'tv', 'prop', 'decor', 'projection_screen', 'banner'];
/** Grafika w magazynie wizualizacji: `<id wizualizacji>/grafika/<skrót treści>.png` — w scenie ścieżka bez id. */
export const GRAPHIC_PATH = /^grafika\/[0-9a-f]{16}\.png$/;
export const GRAPHIC_FOLDER = 'grafika';
/** Największy bok grafiki po przygotowaniu (px) i największy plik PNG przyjmowany przez serwer. */
export const GRAPHIC_MAX_PX = 1920;
export const GRAPHIC_MAX_BYTES = 12 * 1024 * 1024;

export const canHaveGraphic = (item: Pick<SceneItem, 'kind' | 'params'>) =>
  GRAPHIC_KINDS.includes(item.kind) && !(item.kind === 'decor' && item.params.shape === 'cylinder');

/** Grafika elementu (ścieżka w magazynie wizualizacji) albo `null`. */
export function itemGraphic(item: Pick<SceneItem, 'kind' | 'params'>): string | null {
  const value = item.params.image;
  return canHaveGraphic(item) && typeof value === 'string' && GRAPHIC_PATH.test(value) ? value : null;
}

/** Wszystkie grafiki sceny (do podpisanych adresów i paczki wizualizatora). */
export const sceneGraphics = (scene: Pick<VisualizationScene, 'items' | 'floor' | 'shapes'>) => Array.from(new Set([
  ...scene.items.map(itemGraphic), ...scene.items.map((item) => itemFloor(item)?.image), scene.floor?.image,
  // Własne gobo urządzeń (u423).
  ...scene.items.map((item) => (item.kind === 'fixture' && isGoboKey(item.params.gobo) ? goboFile(item.params.gobo) : null)),
  ...(scene.shapes ?? []).map((shape) => (shape.op === 'floor' ? floorSample(shape.floor)?.image : undefined)),
].filter((v): v is string => !!v)));

// MARK: Wideo i jasność ekranów (u422)

/**
 * Ekrany z wideo i jasnością: ekran LED i inny sprzęt (telewizor, monitor). Wideo MP4 gra na froncie w pętli bez dźwięku (CRM, Mac,
 * link dla klienta); `params.image` to wtedy klatka z wideo — z niej pliki wizualizatora (GLB, Capture) i podgląd przed wczytaniem.
 */
export const VIDEO_KINDS: SceneKind[] = ['led_wall', 'tv', 'prop', 'projection_screen'];
/** Wideo w magazynie wizualizacji: `<id wizualizacji>/wideo/<skrót treści>.mp4` — w scenie ścieżka bez id. */
export const VIDEO_PATH = /^wideo\/[0-9a-f]{16}\.mp4$/;
export const VIDEO_FOLDER = 'wideo';
/** Największy plik wideo (limit koszyka `visualizations` w magazynie — 200 MB). */
export const VIDEO_MAX_BYTES = 200 * 1024 * 1024;
/** Klatka wideo na grafikę: sekunda filmu (krótszy — jego trzecia część). */
export const VIDEO_POSTER_S = 1;

/** Wideo na froncie elementu (ścieżka w magazynie wizualizacji) albo `null` — zawsze z klatką w `params.image`. */
export function itemVideo(item: Pick<SceneItem, 'kind' | 'params'>): string | null {
  const value = item.params.video;
  return VIDEO_KINDS.includes(item.kind) && typeof value === 'string' && VIDEO_PATH.test(value) && itemGraphic(item) ? value : null;
}

/**
 * Wspólny obraz na kilka ekranów (u461): ekrany z tą samą grafiką (albo wideo) i tym samym kluczem `params.image_span` to jeden
 * obraz rozłożony na wszystkie (jak jedno źródło na procesorze LED); części — `screenSpans` (`visualizationSolids.ts`).
 */
export interface ScreenSpan {
  /** Część obrazu na froncie ekranu: od lewej widza, od dołu, do prawej, do góry — w częściach całego obrazu (0–1). */
  part: [number, number, number, number];
  /**
   * Cały obraz: szerokość (ekrany obok siebie, bez przerw — a z `image_gaps`, u497, z przerwami jak w przestrzeni) i wysokość [m] —
   * obraz przycięty do tych proporcji.
   */
  canvas: [number, number];
  /** Największa przerwa między ekranami obok siebie [m] (0 — ekrany się stykają) — do „Makiety ekranu” (u497). */
  gap?: number;
}

export function itemSpan(item: Pick<SceneItem, 'kind' | 'params'>): string | null {
  const value = item.params.image_span;
  return typeof value === 'string' && value && itemGraphic(item) ? value : null;
}

/**
 * Przerwy między ekranami wspólnego obrazu (u497, `params.image_gaps`): ekrany z przerwą (np. metr między ekranami) dostają części
 * obrazu jak w przestrzeni — obraz ciągły dla widowni, w przerwie jego część niewidoczna (jak kompozycja sceny w serwerze mediów).
 * Bez tego — ekrany obok siebie bez przerw (jak jedno wyjście procesora LED).
 */
export const itemSpanGaps = (item: Pick<SceneItem, 'kind' | 'params'>) => item.params.image_gaps === true && itemSpan(item) !== null;

/**
 * Parametry bez grafiki, wideo, wspólnego obrazu ekranów, powielenia ekranu głównego i ułożenia materiału (u496) — jasność
 * ekranu zostaje.
 */
export function withoutGraphic(params: Record<string, SceneParamValue>): Record<string, SceneParamValue> {
  const out = { ...params };
  delete out.image;
  delete out.video;
  delete out.image_span;
  delete out.image_gaps;
  delete out.mirror;
  for (const key of SCREEN_LAYOUT_PARAMS) delete out[key];
  return out;
}

/** Wszystkie wideo sceny (do podpisanych adresów i kopii przy powielaniu wizualizacji; do wizualizatora nie idą). */
export const sceneVideos = (scene: Pick<VisualizationScene, 'items'>) =>
  Array.from(new Set(scene.items.map(itemVideo).filter((v): v is string => !!v)));

// MARK: Ułożenie materiału na ekranie LED (u496, „Makieta ekranu”)

/**
 * Ułożenie materiału na ekranie (ekran LED albo wspólny obraz kilku ekranów): `fill` — wypełnia ekran (przycięty do proporcji,
 * jak bez ułożenia), `fit` — cały materiał, czarne pola, `scale` — własna skala (100% — piksel materiału na piksel ekranu).
 * Edytor składa materiał na płótnie w rozdzielczości ekranu i zapisuje wynik jako zwykłą grafikę / wideo ekranu (`image`,
 * `video`) — widok, link dla klienta i pliki wizualizatora pokazują go bez zmian. Oryginał zostaje w `source_image`
 * (klatka / grafika), `source_video`, `source_w` × `source_h` [px] — do zmiany ułożenia; położenie `layout_x`, `layout_y` —
 * przesunięcie środka materiału od środka ekranu w częściach szerokości i wysokości ekranu (w prawo, w dół).
 */
export const SCREEN_FITS = ['fill', 'fit', 'scale'] as const;
export type ScreenFit = (typeof SCREEN_FITS)[number];
export const SCREEN_LAYOUT_LIMITS = { scaleMin: 1, scaleMax: 1000, shift: 2, sourceMax: 16384 } as const;
export const SCREEN_LAYOUT_PARAMS = ['source_image', 'source_video', 'source_w', 'source_h', 'layout_fit', 'layout_scale', 'layout_x', 'layout_y'] as const;

/** Oryginały materiałów ułożonych na ekranach (u496): grafiki i wideo — do podpisanych adresów w edytorze i kopii przy powielaniu. */
export function sceneSources(scene: Pick<VisualizationScene, 'items'>): { graphics: string[]; videos: string[] } {
  const graphics = new Set<string>();
  const videos = new Set<string>();
  for (const item of scene.items) {
    if (!itemGraphic(item) || typeof item.params.layout_fit !== 'string') continue;
    const image = item.params.source_image;
    const video = item.params.source_video;
    if (typeof image === 'string' && GRAPHIC_PATH.test(image)) graphics.add(image);
    if (typeof video === 'string' && VIDEO_PATH.test(video)) videos.add(video);
  }
  return { graphics: Array.from(graphics), videos: Array.from(videos) };
}

/**
 * Treść akceptacji klienta (u496, link dla klienta → „Ekran LED — materiał i skala”): ekrany LED z grafiką — sprzęt, kabinety,
 * grafika / wideo, wspólny obraz i ułożenie. Zmiana czegokolwiek z tego (po zapisie) — klient akceptuje od nowa. Pusty — w scenie
 * nie ma ekranu LED z materiałem. Serwer zapisuje skrót SHA-256 tej treści.
 */
export function screenApprovalContent(items: SceneItem[]): string {
  const rows = items
    .filter((item) => item.kind === 'led_wall' && itemGraphic(item))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item) => [
      item.id, item.equipmentId ?? '', String(item.params.cols ?? ''), String(item.params.rows ?? ''), itemGraphic(item) ?? '',
      itemVideo(item) ?? '', itemSpan(item) ?? '', ...SCREEN_LAYOUT_PARAMS.map((key) => String(item.params[key] ?? '')),
      // Przerwy między ekranami (u497) — tylko gdy włączone (treść sprzed u497 bez zmian).
      ...(itemSpanGaps(item) ? ['gaps'] : []),
    ]);
  return rows.length ? JSON.stringify(rows) : '';
}

/** Jasność ekranu [%] (ekran LED, telewizor): 100 — pełna (bez zapisu). */
export const SCREEN_LEVEL_DEFAULT = 100;
export function screenLevel(item: Pick<SceneItem, 'kind' | 'params'>): number {
  if (!VIDEO_KINDS.includes(item.kind)) return SCREEN_LEVEL_DEFAULT;
  const n = Number(item.params.screen_level);
  return item.params.screen_level === undefined || !Number.isFinite(n) ? SCREEN_LEVEL_DEFAULT : Math.min(100, Math.max(0, Math.round(n)));
}

/**
 * Mnożnik koloru obrazu dla jasności ekranu: ekran przy 50% wysyła połowę światła, a obraz jest zapisany w sRGB (gamma ok. 2,2) —
 * kolor × (jasność)^(1/2,2): 50% — 0,73, 20% — 0,48, 0% — czarny. Ten sam wzór na Macu i w plikach wizualizatora.
 */
export const screenGain = (level: number) => Math.pow(Math.min(100, Math.max(0, level)) / 100, 1 / 2.2);

/** Parametry z nową jasnością ekranu (100% — bez zapisu). */
export function withScreenLevel(params: Record<string, SceneParamValue>, level: number): Record<string, SceneParamValue> {
  const out = { ...params };
  const n = Math.min(100, Math.max(0, Math.round(Number.isFinite(level) ? level : SCREEN_LEVEL_DEFAULT)));
  if (n === SCREEN_LEVEL_DEFAULT) delete out.screen_level;
  else out.screen_level = n;
  return out;
}

/**
 * Ekran do „Powiel na telewizory” z ekranu LED: telewizor (u460), ekran zwijany z sufitu (u475) albo inny sprzęt z ekranem
 * (monitor) — gotowy model z szybą (Sony) albo nazwa z karty („telewizor”, „TV”, „monitor”, „ekran”, „display”, przekątna w calach).
 */
export function isScreenProp(item: Pick<SceneItem, 'kind'>, entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null): boolean {
  if (item.kind === 'tv' || item.kind === 'projection_screen') return true;
  if (item.kind !== 'prop' || !entry) return false;
  const text = [entry.name, entry.brand, entry.model].filter(Boolean).join(' ');
  return /telewizor|\btv\b|monitor|ekran|display|\b\d{2,3}\s?(?:"|”|cali|cal)/i.test(text);
}

// MARK: Powielenie ekranu głównego (u467)

/** Elementy, które mogą powielać ekran: telewizor, inny sprzęt z ekranem (monitor) i ekran zwijany z sufitu (u475). */
export const MIRROR_KINDS: SceneKind[] = ['tv', 'prop', 'projection_screen'];

/** Ekran, który element powiela (`params.mirror` — id ekranu w scenie), albo `null`. */
export function itemMirror(item: Pick<SceneItem, 'kind' | 'params'>): string | null {
  const value = item.params.mirror;
  return MIRROR_KINDS.includes(item.kind) && typeof value === 'string' && value ? value : null;
}

/**
 * Ekran główny do powielenia (u467): największy ekran LED w scenie — pole frontu z kabinetów karty, bez karty — liczba kabinetów;
 * kilka równych — pierwszy. `null` — w scenie nie ma ekranu LED.
 */
export function mainScreen(items: SceneItem[], entryOf: (item: SceneItem) => Pick<SceneCatalogEntry, 'size_m'> | null): SceneItem | null {
  let best: SceneItem | null = null;
  let bestArea = -1;
  for (const item of items) {
    if (item.kind !== 'led_wall') continue;
    const size = entryOf(item)?.size_m;
    const cabinets = num(item.params.cols, 8) * num(item.params.rows, 5);
    const area = size ? cabinets * size.w * size.h : cabinets;
    if (area > bestArea + 1e-9) {
      best = item;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Powielone ekrany (u467): telewizor albo monitor z `params.mirror` pokazuje to, co ekran źródłowy — jego grafikę albo wideo
 * (cały obraz, bez wspólnego obrazu ekranów), z własną jasnością. Źródło usunięte, samo powielające albo bez frontu na grafikę —
 * powielenie znika, obraz zostaje. Edytor (CRM i Mac) wywołuje to po każdej zmianie sceny, więc zapisana scena ma obraz na
 * telewizorze — pliki wizualizatora i link dla klienta pokazują go bez dodatkowych reguł. Bez zmian — ta sama lista.
 */
export function syncScreenMirrors(items: SceneItem[]): SceneItem[] {
  if (!items.some((item) => itemMirror(item))) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  let changed = false;
  const next = items.map((item) => {
    const sourceId = itemMirror(item);
    if (!sourceId) return item;
    const source = byId.get(sourceId);
    if (!source || source.id === item.id || itemMirror(source) || !canHaveGraphic(source)) {
      const params = { ...item.params };
      delete params.mirror;
      changed = true;
      return { ...item, params };
    }
    const image = itemGraphic(source);
    const video = image && VIDEO_KINDS.includes(item.kind) ? itemVideo(source) : null;
    if (item.params.image === (image ?? undefined) && item.params.video === (video ?? undefined) && item.params.image_span === undefined) return item;
    const params = { ...item.params };
    delete params.image;
    delete params.video;
    delete params.image_span;
    if (image) params.image = image;
    if (video) params.video = video;
    changed = true;
    return { ...item, params };
  });
  return changed ? next : items;
}

/** Powielenia ekranów w kopiach (u467): kopia powiela kopię źródła, gdy źródło też skopiowano (`map` — stare id → nowe). */
export function remapScreenMirrors(items: SceneItem[], map: Map<string, string>): SceneItem[] {
  return items.map((item) => {
    const source = itemMirror(item);
    const copy = source ? map.get(source) : undefined;
    return copy ? { ...item, params: { ...item.params, mirror: copy } } : item;
  });
}

// MARK: Telewizory (u460)

/** Gotowy model z szybą dla karty telewizora (Sony FW-85BZ40L) albo `null`. */
export function tvLibrary(entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'mapp'> | null): TvLibrary | null {
  const model = libraryModel(entry, 'prop');
  const info = model ? LIBRARY_MODELS[model] : null;
  return info?.screen ? { size: info.size, screen: info.screen } : null;
}

/** Telewizor elementu: obudowa, szyba, ustawienie i stojak (`visualizationStructures.ts` → `tvSpec`). */
export const tvOf = (item: Pick<SceneItem, 'params'>, entry: SceneCatalogEntry | null): TvSpec =>
  tvSpec(item.params, entry, tvLibrary(entry));

/** Nazwa telewizora spoza magazynu z przekątnej: „Telewizor 65"”. */
export const tvName = (inches: number) => `Telewizor ${String(Math.round(inches * 10) / 10).replace('.', ',')}"`;

/** Stojak telewizora z magazynu do listy sprzętu: na stojaku, z kartą stojaka (`stand_id`). */
export function tvStandCard(item: Pick<SceneItem, 'kind' | 'params'>): string | null {
  const id = item.params.stand_id;
  return item.kind === 'tv' && tvMountOf(item.params) === 'stand' && typeof id === 'string' && UUID.test(id) ? id : null;
}

// MARK: Podłoga ze zdjęcia i nawierzchnia parkietu (u407)

/**
 * Podłoga dla wizualizatora (`venue.floor`, nawierzchnia parkietu `params.floor`): rodzaj, kolor, kąt osi X wzoru w układzie
 * sceny [°]; ze zdjęcia także próbka (`grafika/…png` w paczce) i jej wymiar [m] (`tile`: wzdłuż osi X wzoru, w poprzek).
 */
export function cadFloor(floor: SceneFloor, angle: number) {
  const sample = floorSample(floor);
  return {
    kind: floor.kind, color: floorColor(floor), angle,
    ...(sample ? { image: sample.image, tile: [sample.tile.x, sample.tile.y] } : {}),
  };
}

/** Podłoga ze zdjęcia gotowa do rysowania: plik próbki i jej wymiar na podłodze; inaczej `null`. */
export const floorSample = (floor: SceneFloor | null | undefined) =>
  (floor?.kind === 'photo' && floor.image && floor.tile ? { image: floor.image, tile: floor.tile } : null);

/** Podłoga z danych (sala `scene.floor` albo nawierzchnia parkietu): rodzaj, kolor, a ze zdjęcia — próbka i jej wymiar. */
export function checkSceneFloor(raw: unknown): { floor: SceneFloor | null; error: string | null } {
  if (raw === undefined || raw === null) return { floor: null, error: null };
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = FLOOR_KINDS.find((k) => k.value === a.kind)?.value;
  if (!kind) return { floor: null, error: 'Nieznany rodzaj podłogi.' };
  const floor: SceneFloor = { kind, ...(typeof a.color === 'string' && HEX_COLOR.test(a.color) ? { color: a.color.toLowerCase() } : {}) };
  if (kind === 'photo') {
    const tile = (a.tile && typeof a.tile === 'object' ? a.tile : {}) as Record<string, unknown>;
    const x = Number(tile.x);
    const y = Number(tile.y);
    if (typeof a.image !== 'string' || !GRAPHIC_PATH.test(a.image)) return { floor: null, error: 'Podłoga ze zdjęcia: brak próbki.' };
    if (![x, y].every((n) => Number.isFinite(n) && n >= FLOOR_TILE_LIMITS.min && n <= FLOOR_TILE_LIMITS.max)) {
      return { floor: null, error: `Podłoga ze zdjęcia: wymiar próbki od ${FLOOR_TILE_LIMITS.min} do ${FLOOR_TILE_LIMITS.max} m.` };
    }
    floor.image = a.image;
    floor.tile = { x: round(x, 3), y: round(y, 3) };
  }
  return { floor, error: null };
}

/** Klucze nawierzchni parkietu w `params` (płaskie wartości jak inne parametry elementu). */
export const FLOOR_PARAM_KEYS = ['floor_kind', 'floor_color', 'floor_image', 'floor_tile_x', 'floor_tile_y'] as const;

// MARK: Adres DMX urządzeń (u408)

/** Adres DMX urządzenia oświetleniowego: uniwersum (od 1) i adres startowy w uniwersum (1–512). */
export interface DmxPatch { universe: number; address: number }
/** Najwyższe uniwersum w edytorze i kanały w uniwersum. */
export const DMX_LIMITS = { universes: 256, channels: 512 } as const;
export const DMX_PARAM_KEYS = ['dmx_universe', 'dmx_address'] as const;

/** Adres DMX urządzenia (`params.dmx_universe`, `dmx_address`); `null` — bez adresu (niezaadresowane). */
export function itemDmx(item: { kind: SceneKind; params: Record<string, unknown> }): DmxPatch | null {
  if (item.kind !== 'fixture') return null;
  const universe = Number(item.params.dmx_universe);
  const address = Number(item.params.dmx_address);
  if (!Number.isInteger(universe) || universe < 1 || universe > DMX_LIMITS.universes) return null;
  if (!Number.isInteger(address) || address < 1 || address > DMX_LIMITS.channels) return null;
  return { universe, address };
}

/** Parametry urządzenia z adresem DMX `patch` (`null` — bez adresu): pozostałe parametry bez zmian. */
export function withItemDmx(params: Record<string, SceneParamValue>, patch: DmxPatch | null): Record<string, SceneParamValue> {
  const out = { ...params };
  for (const key of DMX_PARAM_KEYS) delete out[key];
  if (patch) {
    out.dmx_universe = patch.universe;
    out.dmx_address = patch.address;
  }
  return out;
}

/** Nawierzchnia parkietu (`params.floor_*`); `null` — parkiet jak dotąd (strefa na rzucie, bez nawierzchni). */
export function itemFloor(item: Pick<SceneItem, 'kind' | 'params'>): SceneFloor | null {
  if (item.kind !== 'dance_floor' || item.params.floor_kind === undefined) return null;
  const p = item.params;
  return checkSceneFloor({
    kind: p.floor_kind, color: p.floor_color, image: p.floor_image, tile: { x: p.floor_tile_x, y: p.floor_tile_y },
  }).floor;
}

/** Parametry parkietu z nawierzchnią `floor` (`null` — bez nawierzchni): pozostałe parametry bez zmian. */
export function withItemFloor(params: Record<string, SceneParamValue>, floor: SceneFloor | null): Record<string, SceneParamValue> {
  const out = { ...params };
  for (const key of FLOOR_PARAM_KEYS) delete out[key];
  if (!floor) return out;
  out.floor_kind = floor.kind;
  if (floor.color) out.floor_color = floor.color;
  if (floor.kind === 'photo' && floor.image && floor.tile) {
    out.floor_image = floor.image;
    out.floor_tile_x = floor.tile.x;
    out.floor_tile_y = floor.tile.y;
  }
  return out;
}

export interface ScenePoint { x: number; y: number }
export type SceneShape =
  | { type: 'polygon'; points: ScenePoint[] }
  | { type: 'circle'; center: ScenePoint; radius: number; inner: number };

// MARK: Linia odniesienia (u398)

/** Punkt względem linii odniesienia [m]: `across` — odległość od prostej (dodatnia po stronie sali), `along` — wzdłuż od punktu 1. */
export function referenceCoords(ref: SceneReference, x: number, y: number): { across: number; along: number } {
  const dx = ref.x2 - ref.x1;
  const dy = ref.y2 - ref.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return { across: (x - ref.x1) * -uy + (y - ref.y1) * ux, along: (x - ref.x1) * ux + (y - ref.y1) * uy };
}

/** Normalna linii (jednostkowa, w stronę dodatnią — sali). */
export function referenceNormal(ref: SceneReference): [number, number] {
  const len = Math.hypot(ref.x2 - ref.x1, ref.y2 - ref.y1) || 1;
  return [-(ref.y2 - ref.y1) / len, (ref.x2 - ref.x1) / len];
}

/**
 * Odległość elementu od linii odniesienia: `nearest` — najbliższy punkt obrysu na rzucie (np. przód rzędu krzeseł, front głośnika
 * z kratą), `center` — środek elementu, `along` — środek wzdłuż linii od punktu 1; `point` — najbliższy punkt obrysu (do wymiaru
 * na widoku). Odległości ze znakiem (ujemne — po drugiej stronie linii).
 */
export function itemReferenceDistance(item: SceneItem, entry: SceneCatalogEntry | null, ref: SceneReference) {
  const shape = sceneItemShape(item, entry);
  const center = referenceCoords(ref, item.x, item.y);
  let nearest = center.across;
  let point: [number, number] = [item.x, item.y];
  if (shape.type === 'circle') {
    const c = referenceCoords(ref, shape.center.x, shape.center.y);
    const [nx, ny] = referenceNormal(ref);
    const toward = c.across >= 0 ? -1 : 1;
    nearest = c.across + toward * shape.radius;
    point = [shape.center.x + nx * toward * shape.radius, shape.center.y + ny * toward * shape.radius];
  } else if (shape.points.length) {
    // Najbliższy wierzchołek obrysu (po stronie środka elementu — obrys po drugiej stronie linii: najdalej wysunięty).
    let best = Infinity;
    for (const p of shape.points) {
      const a = referenceCoords(ref, p.x, p.y).across;
      const key = center.across >= 0 ? a : -a;
      if (key < best) {
        best = key;
        nearest = a;
        point = [p.x, p.y];
      }
    }
  }
  return { nearest, center: center.across, along: center.along, point };
}

/**
 * Linia odniesienia ze ściany najbliższej punktowi (płaska lista odcinków x1, y1, x2, y2) — w odległości `reach`; kierunek taki,
 * żeby `inside` (np. środek sali) był po stronie dodatniej. `null` — żadnej ściany w pobliżu.
 */
export function referenceFromWalls(walls: number[], x: number, y: number, inside: ScenePoint, reach = 1): SceneReference | null {
  let best: SceneReference | null = null;
  let bestDistance = reach;
  for (let k = 0; k + 3 < walls.length; k += 4) {
    const [ax, ay, bx, by] = [walls[k], walls[k + 1], walls[k + 2], walls[k + 3]];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 < 0.0025) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (d < bestDistance) {
      bestDistance = d;
      best = { x1: ax, y1: ay, x2: bx, y2: by };
    }
  }
  if (!best) return null;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const flip = referenceCoords(best, inside.x, inside.y).across < 0;
  return flip ? { x1: r3(best.x2), y1: r3(best.y2), x2: r3(best.x1), y2: r3(best.y1) } : { x1: r3(best.x1), y1: r3(best.y1), x2: r3(best.x2), y2: r3(best.y2) };
}

// Zmiany linii odniesienia na widoku i w panelu (u541; te same w `SceneReferenceLine` na Macu).

const r3ref = (v: number) => Math.round(v * 1000) / 1000;

/** Kierunek linii od punktu 1 do 2 [°] (0 — wzdłuż +x rzutu). */
export const referenceAngle = (ref: SceneReference) => (Math.atan2(ref.y2 - ref.y1, ref.x2 - ref.x1) * 180) / Math.PI;
export const referenceLength = (ref: SceneReference) => Math.hypot(ref.x2 - ref.x1, ref.y2 - ref.y1);

/** Przesunięta równolegle o `d` m (dodatnie — w stronę sali). */
export function referenceShifted(ref: SceneReference, d: number): SceneReference {
  const [nx, ny] = referenceNormal(ref);
  return { x1: r3ref(ref.x1 + nx * d), y1: r3ref(ref.y1 + ny * d), x2: r3ref(ref.x2 + nx * d), y2: r3ref(ref.y2 + ny * d) };
}

/** Z końcem `end` (1 albo 2) w (x, y); `snap` — kierunek co tyle stopni (np. 15 przy Shift). Krótsza niż 0,2 m — bez zmiany. */
export function referenceWithEnd(ref: SceneReference, end: 1 | 2, x: number, y: number, snap: number | null = null): SceneReference {
  const [fx, fy] = end === 1 ? [ref.x2, ref.y2] : [ref.x1, ref.y1];
  let px = x;
  let py = y;
  if (snap && snap > 0) {
    const len = Math.hypot(px - fx, py - fy);
    const a = ((Math.round((Math.atan2(py - fy, px - fx) * 180) / Math.PI / snap) * snap) * Math.PI) / 180;
    px = fx + Math.cos(a) * len;
    py = fy + Math.sin(a) * len;
  }
  if (Math.hypot(px - fx, py - fy) < 0.2) return ref;
  return end === 1 ? { ...ref, x1: r3ref(px), y1: r3ref(py) } : { ...ref, x2: r3ref(px), y2: r3ref(py) };
}

/** Obrócona wokół środka do kierunku `degrees` (długość bez zmian). */
export function referenceRotated(ref: SceneReference, degrees: number): SceneReference {
  const mx = (ref.x1 + ref.x2) / 2;
  const my = (ref.y1 + ref.y2) / 2;
  const half = referenceLength(ref) / 2;
  const a = (degrees * Math.PI) / 180;
  return { x1: r3ref(mx - Math.cos(a) * half), y1: r3ref(my - Math.sin(a) * half), x2: r3ref(mx + Math.cos(a) * half), y2: r3ref(my + Math.sin(a) * half) };
}

/** Ta sama linia (środek i kierunek) o długości `length`. */
export function referenceScaled(ref: SceneReference, length: number): SceneReference {
  const mx = (ref.x1 + ref.x2) / 2;
  const my = (ref.y1 + ref.y2) / 2;
  const k = length / 2 / Math.max(1e-9, referenceLength(ref));
  return {
    x1: r3ref(mx - (ref.x2 - ref.x1) * k), y1: r3ref(my - (ref.y2 - ref.y1) * k), x2: r3ref(mx + (ref.x2 - ref.x1) * k), y2: r3ref(my + (ref.y2 - ref.y1) * k),
  };
}

/** Strona sali na drugą stronę (końce zamienione). */
export const referenceFlipped = (ref: SceneReference): SceneReference => ({ x1: ref.x2, y1: ref.y2, x2: ref.x1, y2: ref.y1 });

/**
 * Nowa linia przez punkt, gdy w pobliżu nie ma ściany: równoległa do frontu sceny (prostopadła do osi symetrii o kierunku
 * `axisRotation`), 4 m, sala (strona dodatnia) — w kierunku widowni.
 */
export const referenceThrough = (x: number, y: number, axisRotation: number, length = 4): SceneReference =>
  referenceScaled(referenceRotated({ x1: x - 0.5, y1: y, x2: x + 0.5, y2: y }, axisRotation - 90), length);

/** Odległość punktu od odcinka linii [m] i parametr wzdłuż (0 — punkt 1, 1 — punkt 2). */
export function referenceSegmentDistance(ref: SceneReference, x: number, y: number): { distance: number; t: number } {
  const dx = ref.x2 - ref.x1;
  const dy = ref.y2 - ref.y1;
  const t = ((x - ref.x1) * dx + (y - ref.y1) * dy) / Math.max(1e-9, dx * dx + dy * dy);
  const c = Math.max(0, Math.min(1, t));
  return { distance: Math.hypot(ref.x1 + dx * c - x, ref.y1 + dy * c - y), t };
}

/** Głowa ruchoma Claypaky A.leda B-EYE K10 (u470) — bryła, obrys i wysokość z rysunku producenta. */
export const isBeeEye = (item: Pick<SceneItem, 'kind' | 'params'>, entry: SceneCatalogEntry | null | undefined) =>
  item.kind === 'fixture' && fixtureKind(item.params.type) === 'moving_head' && beeEyeModel(entry) !== null;

/** Głowa ruchoma Stairville BSW-350 LED (u498) — bryła, obrys i wysokość z rysunku producenta. */
export const isBsw = (item: Pick<SceneItem, 'kind' | 'params'>, entry: SceneCatalogEntry | null | undefined) =>
  item.kind === 'fixture' && fixtureKind(item.params.type) === 'moving_head' && bswModel(entry) !== null;

/** Reflektor profilowy Stairville RevueLED 150 Profile (u531, projektor) — bryła, obrys i wysokość z instrukcji i zdjęć producenta. */
export const isRevue = (item: Pick<SceneItem, 'kind' | 'params'>, entry: SceneCatalogEntry | null | undefined) =>
  item.kind === 'fixture' && fixtureKind(item.params.type) === 'gobo' && revueModel(entry) !== null;

/** Panel matrycowy Cameo Matrix Panel 3 WW (u532, lampa retro) — bryła, obrys i wysokość z rysunku producenta. */
export const isMatrix = (item: Pick<SceneItem, 'kind' | 'params'>, entry: SceneCatalogEntry | null | undefined) =>
  item.kind === 'fixture' && fixtureKind(item.params.type) === 'retro' && matrixModel(entry) !== null;

/** Głowa ruchoma z opisu (u499: SHEHDS 19x15, IMRELAX 300 W) — model bryły, obrys i wysokość z `HEAD_MODELS`; inna — `null`. */
export const sceneHeadModel = (item: Pick<SceneItem, 'kind' | 'params'>, entry: SceneCatalogEntry | null | undefined) =>
  item.kind === 'fixture' && fixtureKind(item.params.type) === 'moving_head' ? headModel(entry) : null;

/** Obrys elementu na rzucie (układ rzutu) — do rysowania, zaznaczania i sprawdzania kolizji. */
export function sceneItemShape(item: SceneItem, entry: SceneCatalogEntry | null): SceneShape {
  const p = item.params;
  // Claypaky A.leda B-EYE K10 (u470): obrys z rysunku producenta (podstawa 360 mm, jarzmo 358 mm), nie z karty.
  // Stairville BSW-350 LED (u498): obrys z rysunku Thomann (422 × 265 mm). Głowy z opisu (u499) — z `HEAD_MODELS`. Stairville
  // RevueLED 150 Profile (u531): 360 × 643 mm z instrukcji (niżej — od tyłu do ramki filtra względem osi pałąka). Cameo Matrix Panel
  // 3 WW (u532): 637,7 × 65 mm z rysunku (z pokrętłami pałąka; niżej — od tyłu do frontu względem osi).
  const head = sceneHeadModel(item, entry);
  const size = head ? headModelSize(head) : isBeeEye(item, entry) ? { w: BEE_EYE_K10.width, d: BEE_EYE_K10.base.d, h: BEE_EYE_K10.height }
    : isBsw(item, entry) ? { w: BSW_350.width, d: BSW_350.base.d, h: BSW_350.height }
    : isRevue(item, entry) ? { w: REVUE_150.width, d: REVUE_150.depth, h: REVUE_150.height }
    : isMatrix(item, entry) ? { w: MATRIX_3WW.width, d: MATRIX_3WW.depth, h: MATRIX_3WW.height } : entry?.size_m ?? DEFAULT_SIZE;
  if (item.kind === 'table_round') {
    const r = num(p.diameter, 1.8) / 2;
    return { type: 'circle', center: { x: item.x, y: item.y }, radius: r + (num(p.seats, 0) > 0 ? CHAIR_ZONE_M : 0), inner: r };
  }
  if (item.kind === 'composition') {
    const r = item.decor ? decorInfo(item.decor).radius : 0.15;
    return { type: 'circle', center: { x: item.x, y: item.y }, radius: r, inner: r };
  }
  if (item.kind === 'mirror_ball') {
    const r = mirrorBallDiameter(item, entry) / 2;
    return { type: 'circle', center: { x: item.x, y: item.y }, radius: r, inner: r };
  }
  if ((item.kind === 'decor' || item.kind === 'column') && p.shape === 'cylinder') {
    const r = Math.max(num(p.width, 0.5), num(p.depth, 0.5)) / 2;
    return { type: 'circle', center: { x: item.x, y: item.y }, radius: r, inner: r };
  }
  // Prostokąt w układzie elementu: x — w przód (kierunek), y — w lewo.
  let x0 = -size.d / 2;
  let x1 = size.d / 2;
  let y0 = -size.w / 2;
  let y1 = size.w / 2;
  switch (item.kind) {
    case 'stage':
      x0 = -num(p.depth, 4); x1 = 0; y0 = -num(p.width, 6) / 2; y1 = -y0;
      break;
    case 'led_wall': {
      const width = num(p.cols, 8) * size.w;
      x0 = -size.d; x1 = 0; y0 = -width / 2; y1 = width / 2;
      break;
    }
    case 'truss': {
      // Narożnik (u526): obrys ramion (L) albo sześcianu w rzucie.
      const corner = trussCornerOf(item);
      if (corner) {
        ({ x0, x1, y0, y1 } = trussCornerBounds(corner, trussCornerPlane(item)));
        break;
      }
      if (isTrussTower(item)) {
        // Wieża (u430): kwadrat podstawy; na Corner Boksie (u528) — z trawersami w przód i w tył.
        ({ x0, x1, y0, y1 } = trussTowerBounds(trussTower(p, size.d), size.w));
        break;
      }
      // Odcinki różnej długości (u535) albo `count` odcinków z karty.
      const length = trussLineLength(p, size.d);
      x0 = -size.w / 2; x1 = size.w / 2; y0 = -length / 2; y1 = length / 2;
      // Horyzont (u448) — w obrysie.
      const horizon = trussHorizon(item, size);
      if (horizon) {
        x0 = Math.min(x0, horizon.x - horizon.depth / 2);
        x1 = Math.max(x1, horizon.x + horizon.depth / 2);
      }
      break;
    }
    case 'stanchion': {
      // Słupki z kordonem (u454): rząd wzdłuż osi Y, w obrysie podstawy skrajnych słupków.
      const half = stanchionLength(stanchionOf(item)) / 2 + STANCHION.base / 2;
      x0 = -STANCHION.base / 2; x1 = STANCHION.base / 2; y0 = -half; y1 = half;
      break;
    }
    case 'tv':
      // Telewizor (u460): obudowa z podstawą stojaka, nóżkami albo uchwytem ściennym.
      ({ x0, x1, y0, y1 } = tvFootprint(tvOf(item, entry)));
      break;
    case 'projection_screen':
      // Ekran zwijany z sufitu (u475): kaseta albo maskownica w suficie.
      ({ x0, x1, y0, y1 } = rollScreenFootprint(rollScreenOf(item), item.z));
      break;
    case 'furniture':
      // Meble i parawany (u471): obrys mebla, parawan — zygzak paneli ze stopkami.
      ({ x0, x1, y0, y1 } = furnitureFootprint(furnitureOf(item, entry)));
      break;
    case 'attraction':
      // Atrakcje (u477): obrys stołu, koła, fotolustra z lampą albo ścianki na łuku.
      ({ x0, x1, y0, y1 } = attractionFootprint(attractionOf(item, entry)));
      break;
    case 'scenery':
      // Scenografia (u523): płyta z nadrukiem.
      ({ x0, x1, y0, y1 } = sceneryFootprint(sceneryOf(item)));
      break;
    case 'banner':
      // Plakat (u557): tkanina z tunelami, z płytami statywów.
      ({ x0, x1, y0, y1 } = bannerFootprint(bannerOf(item)));
      break;
    case 'person':
      // Postać (u472): obrys postaci z instrumentem (z brył).
      ({ x0, x1, y0, y1 } = personBounds(personOf(item)));
      break;
    case 'dancers':
      // Bawiący się goście (u559): parkiet.
      ({ x0, x1, y0, y1 } = dancersFootprint(dancersOf(item)));
      break;
    case 'dj_booth':
      // Stół Gravity FDJT 01 (u560): blat, półka na laptopa za szyną, gramofony za bokami blatu.
      if (djBoothLook(entry) === 'gravity') ({ x0, x1, y0, y1 } = djDeskBounds(djDeskOf(item)));
      break;
    case 'table_rect': {
      const chairs = num(p.sides, 2) > 0 && num(p.seats_per_side, 0) > 0 ? CHAIR_ZONE_M : 0;
      const half = num(p.length, 1.8) / 2;
      x0 = -num(p.width, 0.8) / 2 - (num(p.sides, 2) >= 2 ? chairs : 0); x1 = num(p.width, 0.8) / 2 + chairs;
      y0 = -half; y1 = half;
      break;
    }
    case 'dance_floor':
      x0 = 0; x1 = num(p.length, 6); y0 = -num(p.width, 6) / 2; y1 = -y0;
      break;
    case 'lift':
      // Podpory windy (Work Pro LW 265 D, `liftMeshes`: 1,8 × 1,8 m).
      x0 = -0.9; x1 = 0.9; y0 = -0.9; y1 = 0.9;
      break;
    case 'buffet':
      x0 = -num(p.width, 0.8) / 2; x1 = -x0; y0 = -num(p.length, 2.4) / 2; y1 = -y0;
      break;
    case 'seating': {
      const chairs = seatingChairs(item);
      x0 = Math.min(...chairs.map((c) => c.lx)) - 0.3; x1 = Math.max(...chairs.map((c) => c.lx)) + 0.3;
      y0 = Math.min(...chairs.map((c) => c.ly)) - 0.3; y1 = Math.max(...chairs.map((c) => c.ly)) + 0.3;
      break;
    }
    case 'decor': case 'column':
      x0 = -num(p.depth, 0.5) / 2; x1 = -x0; y0 = -num(p.width, 0.5) / 2; y1 = -y0;
      break;
    case 'window': case 'door':
      x0 = -0.08; x1 = 0.08; y0 = -num(p.width, 1) / 2; y1 = -y0;
      break;
    case 'audience':
      x0 = -num(p.length, 10) / 2; x1 = -x0; y0 = -num(p.width, 8) / 2; y1 = -y0;
      break;
    case 'speaker_line':
      x0 = -0.06; x1 = 0.06; y0 = -num(p.length, 8) / 2; y1 = -y0;
      break;
    case 'fixture':
      // Stairville RevueLED 150 Profile (u531): od tyłu obudowy do czoła ramki filtra względem osi pałąka (punktu montażu).
      if (isRevue(item, entry)) {
        x0 = -REVUE_150.rear;
        x1 = REVUE_150.front;
      }
      // Cameo Matrix Panel 3 WW (u532): od tyłu do frontu panelu względem osi pałąka; ściana z paneli (u534) — panele bez szczelin.
      if (isMatrix(item, entry)) {
        x0 = -MATRIX_3WW.rear;
        x1 = MATRIX_3WW.front;
        const wall = matrixWallOf(item, entry);
        if (wall) {
          y1 = (wall.cols * MATRIX_3WW.panel) / 2;
          y0 = -y1;
        }
      }
      // Belka LED pionowo (u533): od tyłu wsporników do soczewek, w poprzek — stopka wspornika; na statywie — ze sztycą za belką.
      if (fixtureKind(p.type) === 'bar' && (fixtureMount(p) === 'upright' || fixtureMount(p) === 'stand')) {
        ({ x0, x1, y0, y1 } = barUprightBounds(size.d, size.h));
        if (p.mount === 'stand') x0 = Math.min(x0, barStandOffset(size.h) - GRAVITY_POLE_HALF);
      }
      break;
    case 'speaker': {
      // Meyer Sound: obrys skrzyń, ramy i uchwytów z olinowania (`visualizationMeyer.ts`).
      const rig = meyerRig(item, entry);
      if (rig) {
        x0 = rig.bounds.x0; x1 = rig.bounds.x1; y0 = -rig.bounds.half; y1 = rig.bounds.half;
      } else if (speakerLaid(item, entry)) {
        // KS212C na boku (u443): w poprzek — wysokość skrzyni stojącej.
        y0 = -size.h / 2; y1 = size.h / 2;
      }
      break;
    }
    default:
      break;
  }
  const t = (item.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([lx, ly]) => ({ x: item.x + lx * c - ly * s, y: item.y + lx * s + ly * c }));
  return { type: 'polygon', points };
}

/** Wysokość blatu stołu [m]. */
export const TABLE_HEIGHT_M = 0.76;

/** Punkt (x, y) w układzie elementu (x — w przód, y — w lewo). */
const toLocal = (item: SceneItem, x: number, y: number) => {
  const t = (item.rotation * Math.PI) / 180;
  const dx = x - item.x;
  const dy = y - item.y;
  return { lx: dx * Math.cos(t) + dy * Math.sin(t), ly: -dx * Math.sin(t) + dy * Math.cos(t) };
};

/**
 * Spód statywu Gravity (u445): urządzenie albo głośnik na statywie nad podwyższeniem (scena, podest z dekoracji, stół, bufet) — statyw
 * stoi na jego wierzchu (`surfaceTop`), a nie przebija go od podłogi; 0 — podłoga (także gdy wierzch nie jest co najmniej 10 cm pod
 * spodem urządzenia). Czwarty argument `sceneItemSolids`.
 */
export function standSupport(item: SceneItem, items: SceneItem[]): number {
  // Plakat na statywach (u557): płyty na podwyższeniu pod środkiem plakatu, gdy jest niżej niż sztyca.
  if (item.kind === 'banner') {
    if (!bannerStands(bannerOf(item)).length) return 0;
    const top = surfaceTop(item.x, item.y, items, item.id);
    return top > 0 && top < item.z - 1 ? top : 0;
  }
  const onStand = (item.kind === 'fixture' && item.params.mount === 'stand') || (item.kind === 'speaker' && item.params.stack === 'stand');
  if (!onStand) return 0;
  // Na płycie innego urządzenia (u529): płyta leży tam, gdzie płyta gospodarza.
  const shared = standHostOf(item, items);
  if (shared) return standSupport(shared.host, items);
  const top = surfaceTop(item.x, item.y, items, item.id);
  return top > 0 && top < item.z - 0.1 ? top : 0;
}

// MARK: Statyw pod urządzeniem: sztyca do wyboru i dwa urządzenia na jednej płycie (u529)

/** Urządzenie oświetleniowe na statywie Gravity (u416). */
const onFixtureStand = (item: Pick<SceneItem, 'kind' | 'params'>) => item.kind === 'fixture' && item.params.mount === 'stand';

/** Promień sztycy statywu w obrysie belki na statywie (u533) [m]. */
const GRAVITY_POLE_HALF = 0.02;

/**
 * Urządzenie na statywie, które może dzielić płytę z drugim (u529); belka LED (u533) wisi pionowo przed własną sztycą — zawsze
 * z własną płytą.
 */
export const standShares = (item: Pick<SceneItem, 'kind' | 'params'>) => onFixtureStand(item) && fixtureKind(item.params.type) !== 'bar';

/** Sztyca statywu urządzenia (u529): wybrana w panelu (`stand_pole`); `null` — starsze sceny, Gravity dobierana po wysokości. */
export function standPoleOf(item: Pick<SceneItem, 'params'>): StandPole | null {
  const raw = item.params.stand_pole;
  return typeof raw === 'string' && (STAND_POLE_KINDS as string[]).includes(raw) ? (raw as StandPole) : null;
}

/** Sztyca w statywie o wysokości `height` (od spodu płyty do wierzchu sztycy): wybrana albo dobrana po wysokości. */
export const standPoleKind = (item: Pick<SceneItem, 'params'>, height: number): StandPole => standPoleOf(item) ?? gravityPole(height);

/** Gniazdo M20 płyty urządzenia `host` w rzucie [m]: `GRAVITY.sockets` w układzie urządzenia (0 — środek, 1 i 2 — z tyłu). */
export function standSocketPoint(host: Pick<SceneItem, 'x' | 'y' | 'rotation'>, socket: number): { x: number; y: number } {
  const [lx, ly] = GRAVITY.sockets[socket] ?? GRAVITY.sockets[0];
  const t = (host.rotation * Math.PI) / 180;
  return { x: host.x + lx * Math.cos(t) - ly * Math.sin(t), y: host.y + lx * Math.sin(t) + ly * Math.cos(t) };
}

/** Odległość od gniazda, przy której urządzenie jeszcze w nim stoi [m] (jak urządzenie na sztycy subwoofera — u438). */
const STAND_SOCKET_TOLERANCE = 0.02;

/** Gospodarz z `stand_host`, jeśli urządzenie stoi w jego gnieździe (bez sprawdzania, czy gospodarz sam stoi na cudzej płycie). */
function standSocketOf(item: SceneItem, items: SceneItem[]): { host: SceneItem; socket: 1 | 2 } | null {
  const id = item.params.stand_host;
  if (!standShares(item) || typeof id !== 'string' || id === item.id) return null;
  const host = items.find((other) => other.id === id);
  if (!host || !standShares(host)) return null;
  const socket = Number(item.params.stand_socket) === 2 ? 2 : 1;
  const at = standSocketPoint(host, socket);
  return Math.hypot(item.x - at.x, item.y - at.y) <= STAND_SOCKET_TOLERANCE ? { host, socket } : null;
}

/**
 * Płyta innego urządzenia pod urządzeniem (u529): drugie urządzenie na statywie stoi w gnieździe płyty WB 431 B za urządzeniem
 * `stand_host` (`stand_socket` 1 — 21 cm za środkiem, 2 — jeszcze 20 cm w prawo) — bez własnej płyty, sztyca od tego gniazda.
 * Gospodarz ma własną płytę (sztyca w środkowym gnieździe); urządzenie poza gniazdem (±2 cm w rzucie, np. przesunięte bez grupy
 * albo po obrocie gospodarza) — znów z własną płytą.
 */
export function standHostOf(item: SceneItem, items: SceneItem[]): { host: SceneItem; socket: 1 | 2 } | null {
  const shared = standSocketOf(item, items);
  return shared && !standSocketOf(shared.host, items) ? shared : null;
}

/** Urządzenia w gniazdach płyty urządzenia `host` (u529). */
export const standGuests = (host: SceneItem, items: SceneItem[]) => items.filter((other) => standHostOf(other, items)?.host.id === host.id);

/** Statyw z własną płytą (u529) — `false`: drugie urządzenie na płycie innego (sama sztyca). */
export const standPlate = (item: SceneItem, items: SceneItem[]) => !standHostOf(item, items);

/** Długość sztycy nad gniazdem [m]: od wierzchu płyty (na podłodze albo podwyższeniu) do spodu urządzenia. */
export const standPoleLength = (item: SceneItem, items: SceneItem[]) => item.z - standSupport(item, items) - GRAVITY_PLATE_TOP;

/** Uwaga, gdy wybrana sztyca nie ustawi tej długości (u529); `null` — w zakresie. */
export function standPoleNote(kind: StandPole, length: number): string | null {
  const pole = STAND_POLES[kind];
  if (length >= pole.min - 1e-6 && length <= pole.max + 1e-6) return null;
  const fmt = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${pole.label} ma od ${fmt(pole.min)} do ${fmt(pole.max)} m nad gniazdem — ${
    length < pole.min ? 'wybierz krótszą sztycę albo podnieś urządzenie' : 'wybierz dłuższą sztycę albo obniż urządzenie'}.`;
}

/**
 * Szybkie łączenie dwóch urządzeń na statywach (u529): niższe zostaje (sztyca w środku płyty), wyższe staje za nim w wolnym gnieździe
 * tej płyty — bez własnej płyty, wysokości bez zmian. `null` — to nie dwa urządzenia na statywach albo oba gniazda zajęte.
 */
export function standLink(a: SceneItem, b: SceneItem, items: SceneItem[]):
  { hostId: string; guestId: string; socket: 1 | 2; dx: number; dy: number } | null {
  if (!standShares(a) || !standShares(b) || a.id === b.id) return null;
  const [host, guest] = b.z < a.z - 1e-6 ? [b, a] : [a, b];
  // Gospodarz bez własnej płyty (sam stoi na cudzej) — nie przyjmie drugiego urządzenia.
  if (standHostOf(host, items)) return null;
  const taken = new Set(standGuests(host, items).filter((other) => other.id !== guest.id).map((other) => (Number(other.params.stand_socket) === 2 ? 2 : 1)));
  const socket = ([1, 2] as const).find((s) => !taken.has(s));
  if (!socket) return null;
  const at = standSocketPoint(host, socket);
  return { hostId: host.id, guestId: guest.id, socket, dx: round(at.x - guest.x), dy: round(at.y - guest.y) };
}

/**
 * Lampy na jednej płycie (u529): o ile przednia (w środku płyty) zasłania tylną w pionie [m] — wierzch przedniej nad spodem tylnej;
 * ≤ 0 — tylna świeci nad przednią (prześwit).
 */
export const standCover = (front: SceneItem, frontEntry: SceneCatalogEntry | null, back: SceneItem) => sceneItemTop(front, frontEntry) - back.z;

/**
 * Karty statywu z magazynu (u529): płyta WB 431 B i sztyce — rodzaj z marki, modelu albo nazwy karty; przedłużka sztycy 50 cm (u557,
 * statywy plakatów — karta „Przedłużka do sztycy dystansowej”); `null` — inna karta.
 */
export type StandCardKind = 'plate' | 'ext' | StandPole;
export function standCardKind(card: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'>): StandCardKind | null {
  const text = `${card.brand ?? ''} ${card.model ?? ''} ${card.name}`;
  if (/przedłu[zż]k/i.test(text) && /sztyc/i.test(text)) return 'ext';
  if (/TLS\s?P\s?431|GTLSP431/i.test(text)) return 'tls';
  if (/SP\s?2332/i.test(text)) return 'sp';
  if (/\bSAT[-\s]?3\b/i.test(text)) return 'sat3';
  if (/gravity/i.test(text) && /\bWB\b|WB\s?431|podstawa do sztyc/i.test(text)) return 'plate';
  return null;
}
export type StandCards = Partial<Record<StandCardKind, SceneCatalogItem>>;
/** Karty statywu z wyników szukania „Gravity”, „SAT-3” (u529) i „Przedłużka” (u557) — pierwsza karta każdego rodzaju (po nazwie). */
export function standCardsOf(items: SceneCatalogItem[]): StandCards {
  const out: StandCards = {};
  for (const item of [...items].sort((a, b) => a.catalog.name.localeCompare(b.catalog.name, 'pl'))) {
    const kind = standCardKind(item.catalog);
    if (kind && !out[kind]) out[kind] = item;
  }
  return out;
}

/** Karty statywu do listy sprzętu (u529): płyta (`stand_base_id`, tylko urządzenie z własną płytą) i sztyca (`stand_pole_id`). */
export function standWarehouse(item: SceneItem, items: SceneItem[]): string[] {
  if (!onFixtureStand(item)) return [];
  const out: string[] = [];
  const base = item.params.stand_base_id;
  if (typeof base === 'string' && UUID.test(base) && standPlate(item, items)) out.push(base);
  const pole = item.params.stand_pole_id;
  if (typeof pole === 'string' && UUID.test(pole) && standPoleOf(item)) out.push(pole);
  return out;
}

/** Wszystkie karty statywu urządzenia (u529) — do katalogu sceny (bez sprawdzania wspólnej płyty); plakat (u557) — też przedłużka. */
const standCardIds = (item: SceneItem) => (onFixtureStand(item)
  ? [item.params.stand_base_id, item.params.stand_pole_id].filter((v): v is string => typeof v === 'string' && UUID.test(v))
  : item.kind === 'banner' ? BANNER_CARD_KEYS.map((key) => item.params[key]).filter((v): v is string => typeof v === 'string' && UUID.test(v)) : []);

/** Karty statywu plakatu (u557): płyta Gravity WB, sztyca TLS P 431, przedłużka 50 cm. */
export const BANNER_CARD_KEYS = ['stand_base_id', 'stand_pole_id', 'stand_ext_id'] as const;
/** Karty statywów plakatu do listy sprzętu (u557): płyta, sztyca i przedłużka — na każdy statyw plakatu (wspólny liczy sąsiad). */
export function bannerWarehouse(item: SceneItem): string[] {
  if (item.kind !== 'banner') return [];
  const stands = bannerStands(bannerOf(item)).length;
  const cards = BANNER_CARD_KEYS.map((key) => item.params[key]).filter((v): v is string => typeof v === 'string' && UUID.test(v));
  return Array.from({ length: stands }, () => cards).flat();
}

/** Kula lustrzana (u452): średnica i silnik — w `visualizationStructures.ts` (u453: potrzebne też światłom, bez zapętlenia modułów). */
export { MIRROR_BALL_LIMITS, mirrorBallChainOf, mirrorBallDiameter, mirrorBallMotorOf };

/**
 * Wysokość powierzchni pod punktem (stoły, bufety, scena, dekoracje — np. stolik koktajlowy); 0 — podłoga. Dla dekoracji
 * i innego sprzętu stawianych na stołach (`STACKABLE_KINDS`).
 */
export function surfaceTop(x: number, y: number, items: SceneItem[], exceptId: string | null = null): number {
  let top = 0;
  for (const item of items) {
    if (item.id === exceptId) continue;
    const p = item.params;
    const { lx, ly } = toLocal(item, x, y);
    let h: number | null = null;
    switch (item.kind) {
      case 'table_round':
        if (Math.hypot(lx, ly) <= num(p.diameter, 1.8) / 2) h = TABLE_HEIGHT_M;
        break;
      case 'table_rect':
        if (Math.abs(lx) <= num(p.width, 0.8) / 2 && Math.abs(ly) <= num(p.length, 1.8) / 2) h = TABLE_HEIGHT_M;
        break;
      case 'buffet':
        if (Math.abs(lx) <= num(p.width, 0.8) / 2 && Math.abs(ly) <= num(p.length, 2.4) / 2) h = num(p.height, 0.9);
        break;
      case 'stage':
        if (lx <= 0 && lx >= -num(p.depth, 4) && Math.abs(ly) <= num(p.width, 6) / 2) h = num(p.height, 0.4);
        break;
      case 'truss': {
        // Wierzch narożnika (u526): nad węzłem (29 × 29 cm).
        const corner = trussCornerOf(item);
        if (corner) {
          if (Math.abs(lx) <= TRUSS_CORNER.section / 2 && Math.abs(ly) <= TRUSS_CORNER.section / 2) h = item.z + trussCornerBounds(corner, trussCornerPlane(item)).z1;
          break;
        }
        // Wierzch wieży (u430): płyta 31 × 31 cm albo przekrój kratownicy (29 × 29 cm).
        if (!isTrussTower(item)) break;
        const tower = trussTower(p);
        const half = (tower.top ? TRUSS_PLATES.top.side : 0.29) / 2;
        if (Math.abs(lx) <= half && Math.abs(ly) <= half) h = item.z + trussTowerHeight(tower);
        break;
      }
      case 'decor': {
        const inside = p.shape === 'cylinder'
          ? Math.hypot(lx, ly) <= Math.max(num(p.width, 1), num(p.depth, 1)) / 2
          : Math.abs(lx) <= num(p.depth, 1) / 2 && Math.abs(ly) <= num(p.width, 1) / 2;
        if (inside) h = item.z + num(p.height, 1);
        break;
      }
      default:
        break;
    }
    if (h !== null && h > top) top = h;
  }
  return Math.round(top * 1000) / 1000;
}

/** Wysokość elementu nad podłogą [m] (do opisu i sprawdzenia sufitu). */
export function sceneItemTop(item: SceneItem, entry: SceneCatalogEntry | null): number {
  const size = entry?.size_m ?? DEFAULT_SIZE;
  const p = item.params;
  switch (item.kind) {
    case 'stage': return num(p.height, 0.4);
    case 'led_wall': return item.z + num(p.rows, 5) * size.h;
    case 'truss': {
      const corner = trussCornerOf(item);
      if (corner) return item.z + trussCornerBounds(corner, trussCornerPlane(item)).z1;
      return isTrussTower(item) ? item.z + trussTowerHeight(trussTower(p, size.d)) : item.z + size.w / 2;
    }
    case 'lift': return num(p.height, 3.35);
    case 'speaker': {
      // Meyer Sound: góra brył, ramy i uchwytów z olinowania (`visualizationMeyer.ts`); sztyca w gnieździe (u438) — jej wierzch.
      const pole = speakerPole(item, entry);
      const rig = meyerRig(item, entry);
      const laid = speakerLaid(item, entry) ? speakerStackTop(item, entry) : null;
      const top = rig ? item.z + rig.bounds.z1 : laid !== null ? item.z + laid : p.stack === 'flown' ? item.z : item.z + num(p.count, 1) * size.h;
      return pole ? Math.max(top, item.z + pole.top) : top;
    }
    case 'fixture': {
      // Portman P1 / P2 EVO (u439): wysokość z rysunku producenta (P2 stojąca — z podstawą i przedłużką z zestawu); A.leda B-EYE
      // K10 (u470) — z rysunku Claypaky, z pochyleniem głowicy; RevueLED 150 Profile (u531) — z pochyleniem, z dźwigniami noży;
      // Cameo Matrix Panel 3 WW (u532) — z pochyleniem panelu na pałąku.
      const portman = fixtureKind(p.type) === 'retro' ? portmanHeight(portmanModel(entry), String(p.mount ?? 'standing')) : null;
      const head = sceneHeadModel(item, entry);
      const tilt = fixtureAim(item).tilt;
      const beeEye = head ? headModelHeight(head, tilt) : isBeeEye(item, entry) ? beeEyeHeight(tilt) : isBsw(item, entry) ? bswHeight(tilt)
        : isRevue(item, entry) ? revueHeight(tilt) : isMatrix(item, entry) ? matrixHeight(tilt) : null;
      // Ściana z paneli Matrix (u534): stojąca — spód na wysokości elementu, wisząca — wierzch.
      const wall = matrixWallOf(item, entry);
      if (wall) return p.mount === 'hanging' ? item.z : item.z + wall.rows * MATRIX_3WW.panel;
      // Belka LED pionowo (u533): stojąca — od pokrętła do pokrętła; na statywie wisi od wierzchu sztycy (`item.z`).
      const mount = fixtureMount(p);
      if (fixtureKind(p.type) === 'bar' && mount === 'upright') return item.z + barUprightHeight(size.w);
      if (fixtureKind(p.type) === 'bar' && mount === 'stand') return item.z;
      return p.mount === 'hanging' ? item.z : item.z + (portman ?? beeEye ?? size.h);
    }
    case 'table_round': case 'table_rect': return 0.76;
    case 'dance_floor': return 0.01;
    case 'buffet': return num(p.height, 0.9) + buffetTop(p);
    case 'seating': return 0.9;
    case 'decor': return item.z + num(p.height, 1);
    case 'composition': return item.z + (item.decor ? decorInfo(item.decor).height : 0.5);
    case 'column': return 0;
    case 'window': return num(p.sill, 0.9) + num(p.height, 1.5);
    case 'door': return num(p.height, 2.1);
    case 'audience': return AUDIENCE_EAR_M[audienceKind(item)];
    case 'speaker_line': return 0;
    // Kula lustrzana (u452): wysokość elementu to punkt zawieszenia (wierzch silnika).
    case 'mirror_ball': return item.z;
    case 'stanchion': return item.z + STANCHION.height;
    case 'tv': return item.z + tvTop(tvOf(item, entry));
    case 'projection_screen': return item.z;
    case 'furniture': return item.z + furnitureOf(item, entry).h;
    case 'attraction': return item.z + attractionTop(attractionOf(item, entry));
    case 'scenery': return item.z + sceneryTop(sceneryOf(item));
    // Plakat (u557): wysokość elementu to górna krawędź (obejma na statywie wystaje 5 mm).
    case 'banner': return item.z + bannerTopExtra(bannerOf(item));
    case 'person': return item.z + personBounds(personOf(item)).top;
    case 'dancers': return item.z + dancersTop(dancersOf(item));
    // Stół Gravity FDJT 01 (u560): blat z półkami, urządzeniami i laptopem (wysokość blatu z ustawień, nie z karty).
    case 'dj_booth': return item.z + (djBoothLook(entry) === 'gravity' ? djDeskTop(djDeskOf(item)) : size.h);
    default: return item.z + size.h;
  }
}

// MARK: Sprawdzenie sceny z CRM / Maca

const KIND_SET = new Set<SceneKind>(SCENE_KINDS.map((k) => k.kind));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const COORD_LIMIT = 100_000;

export type SceneCheck = { scene: VisualizationScene; error: null } | { scene: null; error: string };

/** Scena z żądania: znane rodzaje, liczby w zakresie, parametry tylko znane klucze — inaczej błąd po polsku. */
export function checkVisualizationScene(input: unknown): SceneCheck {
  if (!input || typeof input !== 'object') return { scene: null, error: 'Nieprawidłowa scena.' };
  const raw = input as Record<string, unknown>;
  if (raw.format !== undefined && raw.format !== VISUALIZATION_SCENE_FORMAT) return { scene: null, error: 'To nie jest scena wizualizacji.' };
  if (num(raw.version, VISUALIZATION_SCENE_VERSION) > VISUALIZATION_SCENE_VERSION) {
    return { scene: null, error: 'Scena pochodzi z nowszej wersji aplikacji — zaktualizuj aplikację.' };
  }
  const list = Array.isArray(raw.items) ? raw.items : null;
  if (!list) return { scene: null, error: 'Nieprawidłowa scena.' };
  if (list.length > VISUALIZATION_MAX_ITEMS) return { scene: null, error: `Scena może mieć najwyżej ${VISUALIZATION_MAX_ITEMS} elementów.` };
  const ids = new Set<string>();
  const items: SceneItem[] = [];
  for (const value of list) {
    if (!value || typeof value !== 'object') return { scene: null, error: 'Nieprawidłowy element sceny.' };
    const v = value as Record<string, unknown>;
    const kind = v.kind as SceneKind;
    if (!KIND_SET.has(kind)) return { scene: null, error: `Nieznany rodzaj elementu: ${String(v.kind)}.` };
    const id = String(v.id ?? '');
    if (!ID.test(id) || ids.has(id)) return { scene: null, error: 'Nieprawidłowy identyfikator elementu.' };
    ids.add(id);
    const equipmentId = v.equipmentId == null || v.equipmentId === '' ? null : String(v.equipmentId);
    if (equipmentId !== null && !UUID.test(equipmentId)) return { scene: null, error: 'Nieprawidłowy sprzęt w scenie.' };
    const info = sceneKindInfo(kind);
    // Narożnik kratownicy (u526) — także bez karty w magazynie (bryła z parametrów).
    const cornerParam = kind === 'truss' && v.params && typeof v.params === 'object' ? (v.params as Record<string, unknown>).corner : undefined;
    if (info.equipmentKind !== null && equipmentId === null && cornerParam !== 'box' && cornerParam !== 'l') {
      return { scene: null, error: `${info.label}: wybierz sprzęt z magazynu.` };
    }
    const coords = ['x', 'y', 'z', 'rotation', 'tilt'].map((key) => Number(v[key] ?? 0));
    if (coords.some((n) => !Number.isFinite(n) || Math.abs(n) > COORD_LIMIT)) return { scene: null, error: 'Położenie elementu poza zakresem.' };
    const [x, y, z, rotation, tilt] = coords;
    if (z < -5 || z > 50 || tilt < -90 || tilt > 90) return { scene: null, error: 'Wysokość albo pochylenie elementu poza zakresem.' };
    const params: Record<string, SceneParamValue> = {};
    const source = v.params && typeof v.params === 'object' ? (v.params as Record<string, unknown>) : {};
    for (const spec of SCENE_NUMBER_PARAMS[kind] ?? []) {
      if (source[spec.key] === undefined) continue;
      const n = Number(source[spec.key]);
      if (!Number.isFinite(n) || n < spec.min || n > spec.max) {
        return { scene: null, error: `${info.label}: ${spec.label.toLowerCase()} od ${spec.min} do ${spec.max}.` };
      }
      params[spec.key] = n;
    }
    if (kind === 'stage') {
      if (source.skirt !== undefined) params.skirt = source.skirt === true;
      // Obicie i ułożenie podestów (u399).
      if (source.cover !== undefined) {
        if (!STAGE_COVERS.some((c) => c.value === source.cover)) return { scene: null, error: `${info.label}: nieznane obicie sceny.` };
        params.cover = String(source.cover);
      }
      if (source.cover_sides !== undefined) {
        if (!STAGE_COVER_SIDES.some((s) => s.value === source.cover_sides)) return { scene: null, error: `${info.label}: nieznane strony obicia.` };
        params.cover_sides = String(source.cover_sides);
      }
      if (typeof source.cover_color === 'string' && HEX_COLOR.test(source.cover_color)) params.cover_color = source.cover_color.toLowerCase();
      // Pokrycie wierzchu (u401).
      if (source.top_cover !== undefined) {
        if (!STAGE_TOP_COVERS.some((c) => c.value === source.top_cover)) return { scene: null, error: `${info.label}: nieznane pokrycie wierzchu sceny.` };
        params.top_cover = String(source.top_cover);
      }
      if (typeof source.top_color === 'string' && HEX_COLOR.test(source.top_color)) params.top_color = source.top_color.toLowerCase();
      if (source.deck_turn !== undefined) params.deck_turn = source.deck_turn === true;
    }
    // Grafika na froncie (`GRAPHIC_KINDS`): ścieżka pliku w magazynie wizualizacji.
    if (source.image !== undefined && source.image !== null && source.image !== '') {
      if (!GRAPHIC_KINDS.includes(kind) || typeof source.image !== 'string' || !GRAPHIC_PATH.test(source.image)) {
        return { scene: null, error: `${info.label}: nieprawidłowa grafika.` };
      }
      params.image = source.image;
    }
    // Wspólny obraz na kilka ekranów (u461): klucz zestawu — tylko z grafiką.
    if (source.image_span !== undefined && source.image_span !== null && source.image_span !== '') {
      if (params.image === undefined || typeof source.image_span !== 'string' || !ID.test(source.image_span)) {
        return { scene: null, error: `${info.label}: nieprawidłowy wspólny obraz ekranów.` };
      }
      params.image_span = source.image_span;
      // Przerwy między ekranami wspólnego obrazu (u497).
      if (source.image_gaps === true) params.image_gaps = true;
    }
    // Wideo na froncie (u422): tylko z klatką w `image`; jasność ekranu 0–100% (100 — bez zapisu).
    if (source.video !== undefined && source.video !== null && source.video !== '') {
      if (!VIDEO_KINDS.includes(kind) || typeof source.video !== 'string' || !VIDEO_PATH.test(source.video) || params.image === undefined) {
        return { scene: null, error: `${info.label}: nieprawidłowe wideo.` };
      }
      params.video = source.video;
    }
    if (source.screen_level !== undefined && source.screen_level !== null && source.screen_level !== '') {
      const n = Number(source.screen_level);
      if (!VIDEO_KINDS.includes(kind) || !Number.isFinite(n) || n < 0 || n > 100) {
        return { scene: null, error: `${info.label}: jasność ekranu od 0 do 100%.` };
      }
      if (Math.round(n) !== SCREEN_LEVEL_DEFAULT) params.screen_level = Math.round(n);
    }
    // Ułożenie materiału na ekranie (u496): sposób, skala, położenie i oryginał — tylko z grafiką (wideo — z oryginałem wideo).
    if (source.layout_fit !== undefined && source.layout_fit !== null && source.layout_fit !== '') {
      const fit = source.layout_fit;
      if (params.image === undefined || typeof fit !== 'string' || !(SCREEN_FITS as readonly string[]).includes(fit)) {
        return { scene: null, error: `${info.label}: nieprawidłowe ułożenie materiału na ekranie.` };
      }
      const original = source.source_image;
      if (typeof original !== 'string' || !GRAPHIC_PATH.test(original)) return { scene: null, error: `${info.label}: brak oryginału materiału na ekranie.` };
      const sourceVideo = source.source_video;
      if (sourceVideo !== undefined && sourceVideo !== null && sourceVideo !== '') {
        if (params.video === undefined || typeof sourceVideo !== 'string' || !VIDEO_PATH.test(sourceVideo)) {
          return { scene: null, error: `${info.label}: nieprawidłowy oryginał wideo na ekranie.` };
        }
        params.source_video = sourceVideo;
      }
      const w = Number(source.source_w);
      const h = Number(source.source_h);
      if (![w, h].every((v) => Number.isInteger(v) && v >= 1 && v <= SCREEN_LAYOUT_LIMITS.sourceMax)) {
        return { scene: null, error: `${info.label}: nieprawidłowy rozmiar materiału na ekranie.` };
      }
      params.layout_fit = fit;
      params.source_image = original;
      params.source_w = w;
      params.source_h = h;
      if (fit === 'scale') {
        const scale = Number(source.layout_scale);
        if (!Number.isFinite(scale) || scale < SCREEN_LAYOUT_LIMITS.scaleMin || scale > SCREEN_LAYOUT_LIMITS.scaleMax) {
          return { scene: null, error: `${info.label}: skala materiału od ${SCREEN_LAYOUT_LIMITS.scaleMin} do ${SCREEN_LAYOUT_LIMITS.scaleMax}%.` };
        }
        params.layout_scale = Math.round(scale * 10) / 10;
      }
      for (const key of ['layout_x', 'layout_y'] as const) {
        const raw = source[key];
        if (raw === undefined || raw === null || raw === '') continue;
        const v = Number(raw);
        if (!Number.isFinite(v) || Math.abs(v) > SCREEN_LAYOUT_LIMITS.shift) return { scene: null, error: `${info.label}: nieprawidłowe położenie materiału.` };
        const rounded = Math.round(v * 1e6) / 1e6;
        if (rounded !== 0) params[key] = rounded;
      }
    }
    // Powielenie ekranu głównego (u467): id ekranu w scenie — telewizor i inny sprzęt z ekranem.
    if (source.mirror !== undefined && source.mirror !== null && source.mirror !== '') {
      if (!MIRROR_KINDS.includes(kind) || typeof source.mirror !== 'string' || !ID.test(source.mirror)) {
        return { scene: null, error: `${info.label}: nieprawidłowe powielenie ekranu.` };
      }
      params.mirror = source.mirror;
    }
    if (kind === 'truss') {
      // Horyzont przy kratownicy poziomej (u448).
      if (source.horizon === 'back' || source.horizon === 'front') params.horizon = source.horizon;
      // Kolor i fałdy horyzontu (u468).
      if (source.horizon_color !== undefined && source.horizon_color !== null && source.horizon_color !== '') {
        if (typeof source.horizon_color !== 'string' || !HEX_COLOR.test(source.horizon_color)) {
          return { scene: null, error: `${info.label}: kolor horyzontu musi być w zapisie #rrggbb.` };
        }
        params.horizon_color = source.horizon_color.toLowerCase();
      }
      if (source.horizon_folds !== undefined && source.horizon_folds !== null && source.horizon_folds !== '') {
        const folds = typeof source.horizon_folds === 'number' ? source.horizon_folds : NaN;
        const F = TRUSS_HORIZON.folds;
        if (!Number.isFinite(folds) || folds < F.min || folds > F.max) {
          return { scene: null, error: `${info.label}: fałdy horyzontu od ${F.min} do ${F.max} na metr.` };
        }
        params.horizon_folds = Math.round(folds / F.step) * F.step;
      }
      // Wieża z kratownicy (u430): sztuki odcinków z magazynu, ich karty, podstawa i płyta na górze; od u535 odcinki różnej długości
      // także w kratownicy poziomej (inne limity).
      if (source.upright !== undefined) params.upright = source.upright === true;
      const each = params.upright === true ? TOWER_LIMITS.each : TRUSS_LINE_LIMITS.each;
      let height = 0;
      let given = false;
      for (const length of TRUSS_SEGMENTS) {
        const key = towerSegmentKey(length);
        if (source[key] !== undefined && source[key] !== null) {
          const n = Number(source[key]);
          if (!Number.isInteger(n) || n < 0 || n > each) {
            return { scene: null, error: `${info.label}: odcinków ${String(length).replace('.', ',')} m od 0 do ${each}.` };
          }
          params[key] = n;
          height += n * length;
          given = true;
        }
        const card = source[`${key}_id`];
        if (card !== undefined && card !== null && card !== '') {
          if (typeof card !== 'string' || !UUID.test(card)) return { scene: null, error: `${info.label}: nieprawidłowy odcinek z magazynu.` };
          params[`${key}_id`] = card;
        }
      }
      if (params.upright === true && given && height <= 0) return { scene: null, error: `${info.label}: wieża potrzebuje co najmniej jednego odcinka.` };
      if (params.upright === true && height > TOWER_LIMITS.height + 1e-9) {
        return { scene: null, error: `${info.label}: wieża — najwyżej ${TOWER_LIMITS.height} m odcinków.` };
      }
      if (params.upright !== true && height > TRUSS_LINE_LIMITS.length + 1e-9) {
        return { scene: null, error: `${info.label}: kratownica — najwyżej ${TRUSS_LINE_LIMITS.length} m odcinków.` };
      }
      if (source.base !== undefined && source.base !== null) {
        if (source.base !== 'none' && source.base !== 'corner' && !TRUSS_BASES.includes(source.base as TrussBase)) {
          return { scene: null, error: `${info.label}: nieznana podstawa wieży.` };
        }
        params.base = source.base as string;
      }
      // Trawersy przy podstawie Corner Box (u528): długość odcinka z magazynu i jego karta.
      if (source.foot_length !== undefined && source.foot_length !== null && source.foot_length !== '') {
        const foot = Number(source.foot_length);
        if (!TRUSS_SEGMENTS.some((l) => Math.abs(l - foot) < 0.005)) {
          return { scene: null, error: `${info.label}: trawersy przy podstawie — ${TRUSS_SEGMENTS.map((l) => String(l).replace('.', ',')).join(' / ')} m.` };
        }
        params.foot_length = foot;
      }
      if (source.foot_id !== undefined && source.foot_id !== null && source.foot_id !== '') {
        if (typeof source.foot_id !== 'string' || !UUID.test(source.foot_id)) return { scene: null, error: `${info.label}: nieprawidłowy trawers z magazynu.` };
        params.foot_id = source.foot_id;
      }
      if (source.base_id !== undefined && source.base_id !== null && source.base_id !== '') {
        if (typeof source.base_id !== 'string' || !UUID.test(source.base_id)) return { scene: null, error: `${info.label}: nieprawidłowa podstawa z magazynu.` };
        params.base_id = source.base_id;
      }
      if (source.top_plate !== undefined) params.top_plate = source.top_plate === true;
      // Narożnik (u526): Corner Box albo L 90° z ułożeniem — bez odcinków i wieży.
      if (source.corner !== undefined && source.corner !== null && source.corner !== '') {
        if (source.corner !== 'box' && source.corner !== 'l') return { scene: null, error: `${info.label}: nieznany narożnik.` };
        params.corner = source.corner;
        for (const key of Object.keys(params)) {
          if (key === 'count' || key === 'upright' || key === 'top_plate' || /^(horizon|seg_|base|foot_)/.test(key)) delete params[key];
        }
        if (source.corner_plane !== undefined && source.corner_plane !== null && source.corner_plane !== '') {
          if (!TRUSS_CORNER_PLANES.some((o) => o.value === source.corner_plane)) return { scene: null, error: `${info.label}: nieznane ułożenie narożnika.` };
          if (source.corner === 'l' && source.corner_plane !== 'flat') params.corner_plane = source.corner_plane as string;
        }
      }
    }
    if (kind === 'mirror_ball') {
      // Kula lustrzana (u452): średnica bez karty, silnik, łańcuch pod silnikiem (u555).
      if (source.diameter !== undefined && source.diameter !== null && source.diameter !== '') {
        const d = Number(source.diameter);
        if (!Number.isFinite(d) || d < MIRROR_BALL_LIMITS.min || d > MIRROR_BALL_LIMITS.max) {
          return { scene: null, error: `${info.label}: średnica od ${MIRROR_BALL_LIMITS.min * 100} do ${MIRROR_BALL_LIMITS.max * 100} cm.` };
        }
        params.diameter = round(d, 3);
      }
      if (source.motor !== undefined) params.motor = source.motor !== false;
      if (source.chain !== undefined && source.chain !== null && source.chain !== '') {
        const c = Number(source.chain);
        if (!Number.isFinite(c) || c < 0 || c > MIRROR_BALL.chain.max) {
          return { scene: null, error: `${info.label}: łańcuch od 0 do ${MIRROR_BALL.chain.max} m.` };
        }
        params.chain = round(c, 3);
      }
    }
    if (kind === 'stanchion') {
      // Słupki z kordonem (u454): kolor kordonu i słupków (liczba i rozstaw — w `SCENE_NUMBER_PARAMS`).
      if (source.rope !== undefined) {
        if (!STANCHION_ROPES.some((r) => r.value === source.rope)) return { scene: null, error: `${info.label}: nieznany kolor kordonu.` };
        params.rope = String(source.rope);
      }
      if (source.post !== undefined) {
        if (!STANCHION_POSTS.some((r) => r.value === source.post)) return { scene: null, error: `${info.label}: nieznany kolor słupków.` };
        params.post = String(source.post);
      }
    }
    if (kind === 'person') {
      // Postać (u472): rola, wzrost, kolor ubrania i instrumentu.
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('role')) {
        if (!PERSON_ROLES.some((r) => r.value === source.role)) return { scene: null, error: `${info.label}: nieznana rola postaci.` };
        params.role = String(source.role);
      }
      if (given('body')) {
        if (source.body !== 'male' && source.body !== 'female') return { scene: null, error: `${info.label}: postać — mężczyzna albo kobieta.` };
        if (source.body === 'female') params.body = 'female';
      }
      if (given('height')) {
        const H = PEOPLE.height;
        const n = typeof source.height === 'number' ? source.height : NaN;
        if (!Number.isFinite(n) || n < H.min || n > H.max) return { scene: null, error: `${info.label}: wzrost od ${H.min} do ${H.max} m.` };
        params.height = round(n, 3);
      }
      for (const key of ['color', 'accent']) {
        if (!given(key)) continue;
        const v = source[key];
        if (typeof v !== 'string' || !HEX_COLOR.test(v)) return { scene: null, error: `${info.label}: kolor w zapisie #rrggbb.` };
        params[key] = v.toLowerCase();
      }
    }
    if (kind === 'dancers') {
      // Bawiący się goście (u559): udziały kobiet, par i grup (pary i grupy razem najwyżej wszyscy), ziarno układu.
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      for (const key of ['women', 'pairs', 'groups']) {
        if (!given(key)) continue;
        const n = typeof source[key] === 'number' ? (source[key] as number) : NaN;
        if (!Number.isFinite(n) || n < 0 || n > 1) return { scene: null, error: `${info.label}: udział od 0 do 1.` };
        params[key] = round(n, 3);
      }
      if (typeof params.pairs === 'number' && typeof params.groups === 'number' && params.pairs + params.groups > 1 + 1e-9) {
        return { scene: null, error: `${info.label}: pary i grupy razem najwyżej wszyscy.` };
      }
      if (given('seed')) {
        const n = typeof source.seed === 'number' ? source.seed : NaN;
        if (!Number.isInteger(n) || n < DANCERS.seed.min || n > DANCERS.seed.max) {
          return { scene: null, error: `${info.label}: układ od ${DANCERS.seed.min} do ${DANCERS.seed.max}.` };
        }
        params.seed = n;
      }
      if (typeof params.count === 'number' && !Number.isInteger(params.count)) return { scene: null, error: `${info.label}: liczba osób — całkowita.` };
    }
    if (kind === 'dj_booth') {
      // Stół Gravity FDJT 01 (u560): urządzenia na blacie, wysokość blatu i półek, laptop (wyłączony — `false`), karty urządzeń.
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('gear')) {
        if (!DJ_GEARS.some((g) => g.value === source.gear)) return { scene: null, error: `${info.label}: nieznany sprzęt na blacie.` };
        params.gear = String(source.gear);
      }
      for (const [key, label, range] of [['height', 'wysokość blatu', GRAVITY_DESK.height], ['trays', 'wysokość półek', GRAVITY_DESK.trays]] as const) {
        if (!given(key)) continue;
        const n = typeof source[key] === 'number' ? (source[key] as number) : NaN;
        if (!Number.isFinite(n) || n < range.min || n > range.max) return { scene: null, error: `${info.label}: ${label} od ${range.min} do ${range.max} m.` };
        params[key] = round(n, 3);
      }
      if (source.laptop === false) params.laptop = false;
      for (const key of DJ_GEAR_CARD_KEYS) {
        if (!given(key)) continue;
        if (typeof source[key] !== 'string' || !UUID.test(source[key] as string)) return { scene: null, error: `${info.label}: nieprawidłowa karta z magazynu.` };
        params[key] = source[key] as string;
      }
    }
    if (kind === 'furniture') {
      // Meble i parawany (u471): rodzaj, miejsca sofy, kolor, wygląd parawanu, panele, odchylenie paneli, szerokość i wysokość.
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('type')) {
        if (!FURNITURE_TYPES.some((t) => t.value === source.type)) return { scene: null, error: `${info.label}: nieznany rodzaj mebla.` };
        params.type = String(source.type);
      }
      if (given('seats')) {
        if (source.seats !== 2 && source.seats !== 3) return { scene: null, error: `${info.label}: sofa ma 2 albo 3 miejsca.` };
        params.seats = source.seats;
      }
      if (given('color')) {
        if (typeof source.color !== 'string' || !HEX_COLOR.test(source.color)) return { scene: null, error: `${info.label}: kolor w zapisie #rrggbb.` };
        params.color = source.color.toLowerCase();
      }
      if (given('style')) {
        if (!SCREEN_STYLES.some((t) => t.value === source.style)) return { scene: null, error: `${info.label}: nieznany wygląd parawanu.` };
        params.style = String(source.style);
      }
      const S = FURNITURE.screen;
      const limits: [string, string, { min: number; max: number }, boolean][] = [
        ['panels', 'panele', S.panels, true], ['fold', 'odchylenie paneli', S.fold, false],
        ['width', 'szerokość parawanu', S.width, false], ['height', 'wysokość parawanu', S.height, false],
      ];
      for (const [key, label, range, whole] of limits) {
        if (!given(key)) continue;
        const n = typeof source[key] === 'number' ? (source[key] as number) : NaN;
        if (!Number.isFinite(n) || n < range.min || n > range.max || (whole && !Number.isInteger(n))) {
          return { scene: null, error: `${info.label}: ${label} od ${range.min} do ${range.max}.` };
        }
        params[key] = whole ? n : round(n, 3);
      }
    }
    if (kind === 'attraction') {
      // Atrakcje (u477): rodzaj, kolor sukna / ścianki, koło na stole (karta, średnica), żetony, lampa fotolustra (karty lampy
      // i czaszy, strona lampy na skrzyni), łuk ścianki.
      const A = ATTRACTION;
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('type')) {
        if (!ATTRACTION_TYPES.some((t) => t.value === source.type)) return { scene: null, error: `${info.label}: nieznany rodzaj atrakcji.` };
        params.type = String(source.type);
      }
      if (given('color')) {
        if (typeof source.color !== 'string' || !HEX_COLOR.test(source.color)) return { scene: null, error: `${info.label}: kolor w zapisie #rrggbb.` };
        params.color = source.color.toLowerCase();
      }
      for (const key of ['wheel', 'chips', 'lamp']) if (source[key] === false) params[key] = false;
      for (const key of ['wheel_id', 'lamp_id', 'dish_id']) {
        if (!given(key)) continue;
        if (typeof source[key] !== 'string' || !UUID.test(source[key] as string)) return { scene: null, error: `${info.label}: nieprawidłowa karta z magazynu.` };
        params[key] = source[key] as string;
      }
      if (given('side')) {
        if (!LAMP_SIDES.some((s) => s.value === source.side)) return { scene: null, error: `${info.label}: lampa z lewej albo z prawej.` };
        params.side = String(source.side);
      }
      const limits: [string, string, { min: number; max: number }][] = [
        // Wysokość lampy fotolustra (`lamp_height`, statyw) — od u561 lampa stoi na skrzyni: wartość ze starszych scen pomijana.
        ['wheel_d', 'średnica koła', { min: A.wheel.min, max: A.wheel.max }], ['curve', 'głębokość łuku', A.wall.curve],
      ];
      for (const [key, label, range] of limits) {
        if (!given(key)) continue;
        const n = typeof source[key] === 'number' ? (source[key] as number) : NaN;
        if (!Number.isFinite(n) || n < range.min || n > range.max) return { scene: null, error: `${info.label}: ${label} od ${range.min} do ${range.max} m.` };
        params[key] = round(n, 3);
      }
    }
    if (kind === 'scenery') {
      // Scenografia (u523): kształt, strona, kolor płyty, nadruk (wyłączony — `false`), grubość płyty; dekor stojący (u524) —
      // kolor płyt złotych.
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('piece')) {
        if (!SCENERY_PIECES.some((p) => p.value === source.piece)) return { scene: null, error: `${info.label}: nieznany element scenografii.` };
        params.piece = String(source.piece);
      }
      if (given('side')) {
        if (!SCENERY_SIDES.some((s) => s.value === source.side)) return { scene: null, error: `${info.label}: element lewy albo prawy.` };
        params.side = String(source.side);
      }
      if (given('color')) {
        if (typeof source.color !== 'string' || !HEX_COLOR.test(source.color)) return { scene: null, error: `${info.label}: kolor w zapisie #rrggbb.` };
        params.color = source.color.toLowerCase();
      }
      if (given('accent')) {
        if (typeof source.accent !== 'string' || !HEX_COLOR.test(source.accent)) return { scene: null, error: `${info.label}: kolor w zapisie #rrggbb.` };
        params.accent = source.accent.toLowerCase();
      }
      if (source.print === false) params.print = false;
      if (given('thickness')) {
        const T = SCENERY.thickness;
        const n = typeof source.thickness === 'number' ? source.thickness : NaN;
        if (!Number.isFinite(n) || n < T.min || n > T.max) return { scene: null, error: `${info.label}: grubość płyty od ${T.min} do ${T.max} m.` };
        params.thickness = round(n, 4);
      }
      // Spadająca gwiazda (u558): karty gwiazdy, ogona, podstawy albo całego dekoru z magazynu.
      for (const key of FALLING_STAR_CARD_KEYS) {
        if (!given(key)) continue;
        if (typeof source[key] !== 'string' || !UUID.test(source[key] as string)) return { scene: null, error: `${info.label}: nieprawidłowa karta z magazynu.` };
        params[key] = source[key] as string;
      }
    }
    if (kind === 'banner') {
      // Plakat (u557): mocowanie, statyw z lewej / z prawej (wyłączony — `false`), karty płyty, sztycy i przedłużki z magazynu.
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('mount')) {
        if (!BANNER_MOUNTS.some((m) => m.value === source.mount)) return { scene: null, error: `${info.label}: nieznane mocowanie plakatu.` };
        params.mount = String(source.mount);
      }
      for (const key of ['stand_left', 'stand_right']) {
        if (!given(key) || source[key] === true) continue;
        if (source[key] !== false) return { scene: null, error: `${info.label}: statyw — tak albo nie.` };
        params[key] = false;
      }
      for (const key of ['stand_base_id', 'stand_pole_id', 'stand_ext_id']) {
        if (!given(key)) continue;
        if (typeof source[key] !== 'string' || !UUID.test(source[key] as string)) return { scene: null, error: `${info.label}: nieprawidłowy statyw z magazynu.` };
        params[key] = source[key] as string;
      }
    }
    if (kind === 'projection_screen') {
      // Ekran zwijany z sufitu (u475): szerokość obrazu, format, dolna krawędź po wysunięciu, zwinięty, kaseta.
      const R = ROLL_SCREEN;
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      for (const [key, label, range] of [['width', 'szerokość obrazu', R.width], ['bottom', 'dolna krawędź', R.bottom]] as const) {
        if (!given(key)) continue;
        const n = typeof source[key] === 'number' ? (source[key] as number) : NaN;
        if (!Number.isFinite(n) || n < range.min || n > range.max) return { scene: null, error: `${info.label}: ${label} od ${range.min} do ${range.max} m.` };
        params[key] = round(n, 3);
      }
      if (given('format')) {
        if (!ROLL_FORMATS.some((f) => f.value === source.format)) return { scene: null, error: `${info.label}: nieznany format.` };
        params.format = String(source.format);
      }
      if (given('casing')) {
        if (!ROLL_CASINGS.some((c) => c.value === source.casing)) return { scene: null, error: `${info.label}: nieznana kaseta.` };
        params.casing = String(source.casing);
      }
      if (source.rolled === true) params.rolled = true;
    }
    if (kind === 'tv') {
      // Telewizor (u460): przekątna bez karty ["], ustawienie, stojak (i jego karta z magazynu), wysokość środka ekranu [m];
      // u578 — na kratownicy (środek ekranu pod osią rury [m]) i pochył [°].
      const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
      if (given('diagonal')) {
        const n = Number(source.diagonal);
        if (!Number.isFinite(n) || n < TV.inches.min || n > TV.inches.max) {
          return { scene: null, error: `${info.label}: przekątna od ${TV.inches.min} do ${TV.inches.max} cali.` };
        }
        params.diagonal = round(n, 1);
      }
      if (given('mount')) {
        if (source.mount !== 'stand' && source.mount !== 'feet' && source.mount !== 'wall' && source.mount !== 'truss') {
          return { scene: null, error: `${info.label}: nieznane ustawienie.` };
        }
        params.mount = source.mount;
      }
      if (given('stand')) {
        if (source.stand !== 'ava1500' && source.stand !== 'm1950e') return { scene: null, error: `${info.label}: nieznany stojak.` };
        params.stand = source.stand;
      }
      if (given('stand_id')) {
        if (typeof source.stand_id !== 'string' || !UUID.test(source.stand_id)) return { scene: null, error: `${info.label}: nieprawidłowy stojak z magazynu.` };
        params.stand_id = source.stand_id;
      }
      if (given('height')) {
        const n = Number(source.height);
        if (!Number.isFinite(n) || n < TV.height.min || n > TV.height.max) {
          return { scene: null, error: `${info.label}: wysokość środka ekranu od ${TV.height.min} do ${TV.height.max} m.` };
        }
        params.height = round(n, 3);
      }
      if (given('drop')) {
        const n = Number(source.drop);
        if (!Number.isFinite(n) || n < TV.truss.drop.min || n > TV.truss.drop.max) {
          return { scene: null, error: `${info.label}: środek ekranu pod rurą kratownicy od ${TV.truss.drop.min} do ${TV.truss.drop.max} m.` };
        }
        params.drop = round(n, 3);
      }
      if (given('tilt')) {
        const n = Number(source.tilt);
        if (!Number.isFinite(n) || n < TV.tilt.min || n > TV.tilt.max) {
          return { scene: null, error: `${info.label}: pochył od ${TV.tilt.min}° (w górę) do ${TV.tilt.max}° (w dół).` };
        }
        if (n !== 0) params.tilt = round(n, 2);
      }
    }
    if (kind === 'fixture') {
      params.mount = source.mount === 'hanging' || source.mount === 'stand' ? source.mount : 'standing';
      params.type = typeof source.type === 'string' && /^[a-z_]{1,30}$/.test(source.type) ? source.type : 'moving_head';
      // Ściana z paneli Matrix bez pałąków (u534): łączenie i liczba paneli w poziomie i w pionie (lampa retro).
      if (source.matrix_wall !== undefined && source.matrix_wall !== null && source.matrix_wall !== false) {
        if (source.matrix_wall !== true) return { scene: null, error: `${info.label}: panele łączone bez pałąka — tak albo nie.` };
        if (fixtureKind(params.type) === 'retro') {
          params.matrix_wall = true;
          for (const [key, max, what] of [['matrix_cols', MATRIX_WALL.cols, 'w poziomie'], ['matrix_rows', MATRIX_WALL.rows, 'w pionie']] as const) {
            if (source[key] === undefined || source[key] === null || source[key] === '') continue;
            const n = Number(source[key]);
            if (!Number.isInteger(n) || n < 1 || n > max) return { scene: null, error: `${info.label}: paneli ${what} od 1 do ${max}.` };
            params[key] = n;
          }
        }
      }
      // Belka LED stojąca pionowo (u533); inne mocowania i urządzenia — bez parametru.
      if (source.upright !== undefined && source.upright !== null && source.upright !== false) {
        if (source.upright !== true) return { scene: null, error: `${info.label}: belka stojąca pionowo — tak albo nie.` };
        if (params.mount === 'standing' && fixtureKind(params.type) === 'bar') params.upright = true;
      }
      // Statyw (u529): sztyca, karty płyty i sztycy z magazynu, płyta innego urządzenia (gospodarz i gniazdo).
      if (params.mount === 'stand') {
        const has = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
        if (has('stand_pole')) {
          if (!(STAND_POLE_KINDS as unknown[]).includes(source.stand_pole)) return { scene: null, error: `${info.label}: nieznana sztyca statywu.` };
          params.stand_pole = source.stand_pole as string;
        }
        for (const key of ['stand_base_id', 'stand_pole_id']) {
          if (!has(key)) continue;
          if (typeof source[key] !== 'string' || !UUID.test(source[key] as string)) return { scene: null, error: `${info.label}: nieprawidłowy statyw z magazynu.` };
          params[key] = source[key] as string;
        }
        if (has('stand_host')) {
          if (typeof source.stand_host !== 'string' || !ID.test(source.stand_host)) return { scene: null, error: `${info.label}: nieprawidłowa płyta statywu.` };
          params.stand_host = source.stand_host;
          if (has('stand_socket')) {
            if (source.stand_socket !== 1 && source.stand_socket !== 2) return { scene: null, error: `${info.label}: gniazdo płyty 1 albo 2.` };
            params.stand_socket = source.stand_socket;
          }
        }
      }
      // Adres DMX (u408): uniwersum i adres startowy — patch do testu oświetlenia (MVR dla Capture).
      if ((source.dmx_universe ?? '') !== '' || (source.dmx_address ?? '') !== '') {
        const patch = itemDmx({ kind, params: source });
        if (!patch) {
          return { scene: null, error: `${info.label}: adres DMX — uniwersum od 1 do ${DMX_LIMITS.universes}, adres od 1 do ${DMX_LIMITS.channels}.` };
        }
        Object.assign(params, withItemDmx({}, patch));
      }
      // Światło (u413): świeci, kolor, jasność, kąt, pochylenie i obrót głowicy.
      const light = checkFixtureLight(source, fixtureKind(params.type));
      if (light.error) return { scene: null, error: `${info.label}: ${light.error}` };
      Object.assign(params, light.params);
      // Gobo (u423): wzór albo własny obraz, obrót, negatyw — głowy ruchome (spot / beam — wybór w edytorze z karty) i projektory
      // gobo (u424).
      if (fixtureKind(params.type) === 'moving_head' || fixtureKind(params.type) === 'gobo') {
        const gobo = checkFixtureGobo(source);
        if (gobo.error) return { scene: null, error: `${info.label}: ${gobo.error}` };
        Object.assign(params, gobo.params);
      }
    }
    if (kind === 'speaker') {
      params.stack = ['ground', 'stand', 'flown'].includes(String(source.stack)) ? String(source.stack) : 'ground';
      // Olinowanie Meyer Sound (`visualizationMeyer.ts`): orientacja ramy, kąt górnej LINA pod ramą, rama pod stosem, etykieta
      // łącznika dolnej LINA na ramie i kąty między skrzyniami od góry (dopasowanie do łączników — przy rysowaniu).
      if (source.grid !== undefined) params.grid = source.grid === 'up' ? 'up' : 'down';
      if (source.ground_frame !== undefined) params.ground_frame = source.ground_frame !== false;
      // LINA na jarzmie MYA-MINA/LINA albo uchwycie U MUB-MINA/LINA (u438); MUB na podłożu albo na sztycy (adapter 35 mm).
      if (source.hardware === 'mya' || source.hardware === 'mub') params.hardware = source.hardware;
      if (source.pole_mount !== undefined) params.pole_mount = source.pole_mount !== false;
      // Sztyca w gnieździe na wierzchu stosu (u438): długość nad wierzchem skrzyni [m].
      if (source.pole !== undefined && source.pole !== null && source.pole !== '') {
        const n = Number(source.pole);
        if (!Number.isFinite(n) || n < 0 || n > SPEAKER_POLE_LIMITS.max) return { scene: null, error: `${info.label}: sztyca od 0 do ${SPEAKER_POLE_LIMITS.max} m.` };
        if (n > 0) params.pole = round(n, 3);
      }
      // KS212C na boku (u443): ułożenie subwoofera z nóżkami na boku.
      if (source.lay === 'side') params.lay = 'side';
      // 900-LFC na podłożu: stos na wózku MCF-900, olinowanie MRK-900 (łączniki na skrzyniach).
      if (source.caster !== undefined) params.caster = source.caster === true;
      if (source.rigging !== undefined) params.rigging = source.rigging === true;
      for (const [key, max, text] of [['top', 20, 'kąt górnej skrzyni pod ramą'], ['base', 11, 'etykieta łącznika dolnej skrzyni']] as const) {
        if (source[key] === undefined) continue;
        const n = Number(source[key]);
        if (!Number.isFinite(n) || n < 0 || n > max) return { scene: null, error: `${info.label}: ${text} od 0 do ${max}.` };
        params[key] = round(n, 1);
      }
      if (source.splays !== undefined && source.splays !== '') {
        const list = typeof source.splays === 'string' ? source.splays.trim().split(/\s+/) : null;
        const values = (list ?? []).map(Number);
        if (!list || list.length > 23 || values.some((n) => !Number.isFinite(n) || n < 0 || n > 20)) {
          return { scene: null, error: `${info.label}: kąty między skrzyniami od 0 do 20° (najwyżej 23 kąty).` };
        }
        params.splays = formatSplays(values);
      }
      // Skrzynie w stosie (u437): tyłem, polaryzacja, opóźnienie — od góry.
      for (const key of ['rear', 'invert'] as const) {
        if (source[key] === undefined || source[key] === null || source[key] === '') continue;
        const list = cabinetTokens(source[key]);
        if (typeof source[key] !== 'string' || list.length > SPEAKER_CABINETS_MAX || list.some((t) => t !== '0' && t !== '1')) {
          return { scene: null, error: `${info.label}: nieprawidłowe ustawienie skrzyń w stosie.` };
        }
        if (list.includes('1')) params[key] = list.join(' ');
      }
      if (source.delays !== undefined && source.delays !== null && source.delays !== '') {
        const list = typeof source.delays === 'string' ? cabinetTokens(source.delays) : null;
        const values = (list ?? []).map((t) => Number(t.replace(',', '.')));
        if (!list || list.length > SPEAKER_CABINETS_MAX
          || values.some((n) => !Number.isFinite(n) || n < SPEAKER_DELAY_LIMITS.min || n > SPEAKER_DELAY_LIMITS.max)) {
          return { scene: null, error: `${info.label}: opóźnienie skrzyni od ${SPEAKER_DELAY_LIMITS.min} do ${SPEAKER_DELAY_LIMITS.max} ms.` };
        }
        if (values.some((n) => n > 0)) params.delays = values.map((n) => delayToken(n)).join(' ');
      }
    }
    if (kind === 'decor' || kind === 'column') params.shape = source.shape === 'cylinder' ? 'cylinder' : 'box';
    if (kind === 'decor') {
      params.color = typeof source.color === 'string' && /^#[0-9a-f]{6}$/i.test(source.color) ? source.color.toLowerCase() : '#adb5bd';
      if (typeof source.preset === 'string' && /^[a-z_]{1,30}$/.test(source.preset)) params.preset = source.preset;
    }
    let decor: DecorConfig | null = null;
    if (kind === 'composition') {
      const check = checkDecorConfig(v.decor);
      if (!check.config) return { scene: null, error: `${String(v.name ?? '').trim().slice(0, 60) || info.label}: ${check.error}` };
      decor = check.config;
      if (typeof source.library === 'string' && UUID.test(source.library)) params.library = source.library;
    }
    if (kind === 'buffet') {
      params.dish_shape = source.dish_shape === 'round' ? 'round' : 'rect';
      // Ekspres do kawy na bufecie (u540).
      if (source.coffee === true) params.coffee = true;
    }
    // Nawierzchnia parkietu (u407): jak podłoga sali — wzór albo próbka ze zdjęcia.
    if (kind === 'dance_floor' && source.floor_kind !== undefined) {
      const surface = checkSceneFloor({
        kind: source.floor_kind, color: source.floor_color, image: source.floor_image, tile: { x: source.floor_tile_x, y: source.floor_tile_y },
      });
      if (surface.error) return { scene: null, error: `${info.label}: ${surface.error.charAt(0).toLowerCase()}${surface.error.slice(1)}` };
      Object.assign(params, withItemFloor({}, surface.floor));
    }
    if (kind === 'audience') params.ear = source.ear === 'standing' ? 'standing' : 'seated';
    // Nakrycie stołów (u402): obrus, krzesła, zastawa i kieliszki; rzędy krzeseł — rodzaj i kolor krzeseł.
    if (kind === 'table_round' || kind === 'table_rect' || kind === 'seating') {
      const error = checkTableDressing(source, params, kind === 'seating');
      if (error) return { scene: null, error: `${info.label}: ${error}` };
    }
    if (PASSAGE_KINDS.includes(kind) && source.passage !== undefined && source.passage !== null) {
      const n = Number(source.passage);
      if (!Number.isFinite(n) || n < CLEARANCE_LIMITS.min || n > CLEARANCE_LIMITS.max) {
        return { scene: null, error: `${info.label}: przejście wokół od ${CLEARANCE_LIMITS.min} do ${CLEARANCE_LIMITS.max} m.` };
      }
      params.passage = round(n, 2);
    }
    let groups: string[] | null = null;
    if (v.groups !== undefined && v.groups !== null) {
      const list = v.groups;
      if (!Array.isArray(list) || list.length > SCENE_GROUP_MAX_DEPTH || list.some((g) => typeof g !== 'string' || !ID.test(g))
        || new Set(list).size !== list.length) {
        return { scene: null, error: 'Nieprawidłowe grupy elementów sceny.' };
      }
      if (list.length) groups = list as string[];
    }
    const name = String(v.name ?? '').trim().slice(0, 120) || info.label;
    items.push({
      id, kind, name, equipmentId, x: round(x), y: round(y), z: round(z), rotation: normalizeDegrees(rotation), tilt: round(tilt, 2), params,
      ...(groups ? { groups } : {}), ...(decor ? { decor } : {}), ...(v.locked === true ? { locked: true } : {}),
    });
  }
  // Grupa ma w każdym elemencie te same grupy nad sobą (drzewo grup).
  const above = new Map<string, string>();
  for (const item of items) {
    const path = item.groups ?? [];
    for (let k = 0; k < path.length; k++) {
      const before = path.slice(0, k).join('/');
      const known = above.get(path[k]);
      if (known === undefined) above.set(path[k], before);
      else if (known !== before) return { scene: null, error: 'Nieprawidłowe grupy elementów sceny.' };
    }
  }
  const groupNames: Record<string, string> = {};
  if (raw.groupNames && typeof raw.groupNames === 'object' && !Array.isArray(raw.groupNames)) {
    for (const [group, value] of Object.entries(raw.groupNames as Record<string, unknown>)) {
      if (!above.has(group) || typeof value !== 'string') continue;
      const clean = value.trim().slice(0, SCENE_GROUP_NAME_MAX);
      if (clean) groupNames[group] = clean;
    }
  }
  const room = checkSceneRoom(raw.room);
  if (room.error) return { scene: null, error: room.error };
  // Obszary sali; starsze zapisy (u390) — w `room.shapes`.
  const legacyShapes = raw.room && typeof raw.room === 'object' ? (raw.room as Record<string, unknown>).shapes : undefined;
  const shapes = checkSceneShapes(raw.shapes ?? legacyShapes, room.room);
  if (shapes.error) return { scene: null, error: shapes.error };
  let axis: SceneAxis | null = null;
  if (raw.axis !== undefined && raw.axis !== null) {
    const a = raw.axis as Record<string, unknown>;
    const values = ['x', 'y', 'rotation'].map((key) => Number(a && typeof a === 'object' ? a[key] : NaN));
    if (values.some((n) => !Number.isFinite(n) || Math.abs(n) > COORD_LIMIT)) return { scene: null, error: 'Nieprawidłowa oś symetrii.' };
    axis = { x: round(values[0]), y: round(values[1]), rotation: normalizeDegrees(values[2]) };
  }
  let reference: SceneReference | null = null;
  if (raw.reference !== undefined && raw.reference !== null) {
    const a = raw.reference as Record<string, unknown>;
    const values = ['x1', 'y1', 'x2', 'y2'].map((key) => Number(a && typeof a === 'object' ? a[key] : NaN));
    if (values.some((n) => !Number.isFinite(n) || Math.abs(n) > COORD_LIMIT) || Math.hypot(values[2] - values[0], values[3] - values[1]) < 0.05) {
      return { scene: null, error: 'Nieprawidłowa linia odniesienia.' };
    }
    reference = { x1: round(values[0]), y1: round(values[1]), x2: round(values[2]), y2: round(values[3]) };
  }
  const checkedFloor = checkSceneFloor(raw.floor);
  if (checkedFloor.error) return { scene: null, error: checkedFloor.error };
  const floor = checkedFloor.floor;
  const checkedLighting = checkSceneLighting(raw.lighting);
  if (checkedLighting.error) return { scene: null, error: checkedLighting.error };
  const lighting = checkedLighting.lighting;
  let clearance: number | null = null;
  if (raw.clearance !== undefined && raw.clearance !== null) {
    const n = Number(raw.clearance);
    if (!Number.isFinite(n) || n < CLEARANCE_LIMITS.min || n > CLEARANCE_LIMITS.max) {
      return { scene: null, error: `Przejście między stołami od ${CLEARANCE_LIMITS.min} do ${CLEARANCE_LIMITS.max} m.` };
    }
    clearance = round(n, 2);
  }
  return {
    scene: {
      format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items, ...(room.room ? { room: room.room } : {}),
      ...(axis ? { axis } : {}), ...(reference ? { reference } : {}), ...(floor ? { floor } : {}), ...(clearance !== null ? { clearance } : {}),
      ...(Object.keys(groupNames).length ? { groupNames } : {}), ...(shapes.shapes.length ? { shapes: shapes.shapes } : {}),
      ...(lighting ? { lighting } : {}),
    },
    error: null,
  };
}

/** Sprzęt użyty w scenie (do katalogu przy przeliczeniu), też wazony, świeczniki i pióra z kompozycji. */
export const sceneEquipmentIds = (scene: VisualizationScene) => Array.from(new Set(scene.items.flatMap((item) => [
  item.equipmentId, ...(item.decor ? decorBom(item.decor).map((line) => line.equipmentId) : []),
  ...tableWarehouse(item.kind, item.params).map((line) => line.equipmentId),
  ...(isTrussTower(item) ? trussTowerWarehouse(item, null).map((line) => line.equipmentId) : []),
  // Kratownica pozioma z odcinków różnej długości (u535) — karty odcinków.
  ...(item.kind === 'truss' && !isTrussTower(item) && !trussCornerOf(item) ? trussLineWarehouse(item, null).map((line) => line.equipmentId) : []),
  tvStandCard(item), ...attractionCards(item),
  ...standCardIds(item), ...fallingStarCardIds(item), ...djGearCardIds(item),
]).filter((id): id is string => !!id)));

/** Miejsca przy stołach i liczba stołów. */
export function sceneSeats(scene: VisualizationScene) {
  let seats = 0;
  let tables = 0;
  for (const item of scene.items) {
    if (item.kind === 'table_round') { tables++; seats += num(item.params.seats, 0); }
    if (item.kind === 'table_rect') { tables++; seats += num(item.params.seats_per_side, 0) * num(item.params.sides, 2); }
    if (item.kind === 'seating') seats += Math.round(num(item.params.rows, 8)) * Math.round(num(item.params.seats, 12));
  }
  return { seats, tables };
}

/** Sprzęt z magazynu w scenie: ile sztuk (skrzynie, kabinety LED, odcinki kratownicy, podesty) — do opisu i oferty. */
export function sceneEquipmentCounts(scene: VisualizationScene, catalog: Record<string, SceneCatalogEntry>) {
  const counts = new Map<string, number>();
  for (const item of scene.items) {
    // Kompozycja: wazon / świecznik i pióra z magazynu.
    if (item.kind === 'composition' && item.decor) {
      for (const line of decorBom(item.decor)) counts.set(line.equipmentId, (counts.get(line.equipmentId) ?? 0) + line.count);
      continue;
    }
    // Nakrycie stołu: podkładki pod talerz i kieliszki do szampana z magazynu — po sztuce na miejsce (u402).
    for (const line of tableWarehouse(item.kind, item.params)) counts.set(line.equipmentId, (counts.get(line.equipmentId) ?? 0) + line.count);
    // Stojak telewizora z magazynu (u460) — także pod telewizorem spoza magazynu.
    const stand = tvStandCard(item);
    if (stand) counts.set(stand, (counts.get(stand) ?? 0) + 1);
    // Atrakcje (u477): koło na stole do ruletki, lampa i czasza przy fotolustrze.
    for (const card of attractionCards(item)) counts.set(card, (counts.get(card) ?? 0) + 1);
    // Statyw pod urządzeniem (u529): płyta (raz na płytę — drugie urządzenie stoi na płycie pierwszego) i sztyca.
    for (const card of standWarehouse(item, scene.items)) counts.set(card, (counts.get(card) ?? 0) + 1);
    // Statywy plakatu (u557): płyta, sztyca i przedłużka na każdy statyw.
    for (const card of bannerWarehouse(item)) counts.set(card, (counts.get(card) ?? 0) + 1);
    // Spadająca gwiazda (u558): cały dekor albo gwiazda, ogon i dwie podstawy.
    for (const card of fallingStarWarehouse(item)) counts.set(card, (counts.get(card) ?? 0) + 1);
    // Stół Gravity FDJT 01 (u560): kontroler albo mikser i dwa gramofony na blacie.
    for (const card of djGearWarehouse(item)) counts.set(card, (counts.get(card) ?? 0) + 1);
    if (!item.equipmentId) continue;
    // Wieża (u430): odcinki różnej długości i podstawa — każda karta osobno; kratownica pozioma (u535) — odcinki różnej długości
    // (bez nich — `count` sztuk karty).
    if (item.kind === 'truss' && !trussCornerOf(item)) {
      const cardLength = catalog[item.equipmentId]?.size_m?.d ?? null;
      for (const line of isTrussTower(item) ? trussTowerWarehouse(item, cardLength) : trussLineWarehouse(item, cardLength)) {
        counts.set(line.equipmentId, (counts.get(line.equipmentId) ?? 0) + line.count);
      }
      continue;
    }
    const p = item.params;
    let n = 1;
    if (item.kind === 'speaker') n = num(p.count, 1);
    if (item.kind === 'led_wall') n = num(p.cols, 8) * num(p.rows, 5);
    // Ściana z paneli Matrix (u534) — każdy panel.
    if (item.kind === 'fixture') n = fixtureUnits(item, catalog[item.equipmentId]);
    // Narożnik (u526) — sztuka karty (odcinki w linii i wieża — wyżej).
    // Słupki z kordonem (u454): każdy słupek z kordonem — sztuka karty.
    if (item.kind === 'stanchion') n = stanchionOf(item).count;
    if (item.kind === 'stage') {
      const deck = catalog[item.equipmentId]?.size_m ?? { w: 1, d: 2, h: 0.09 };
      n = Math.round(num(p.width, 6) / deck.w) * Math.round(num(p.depth, 4) / deck.d);
    }
    counts.set(item.equipmentId, (counts.get(item.equipmentId) ?? 0) + n);
  }
  return Array.from(counts, ([equipmentId, count]) => ({
    equipmentId, count, name: catalog[equipmentId]?.name ?? 'Sprzęt', owned: catalog[equipmentId]?.quantity_owned ?? null,
  })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

// MARK: Scena dla wizualizatora (cad-service, format `mavinci-wizualizator`)

export interface CadSceneResult {
  scene: Record<string, unknown>;
  problems: string[];
}

/**
 * Scena w układzie wizualizatora: punkt 0 i kierunek widowni z pierwszej sceny (`stage`), elementy obrócone i przesunięte,
 * parametry jak w `geometry.py` (scena z podestów z katalogu, kratownica z odcinków, stoły numerowane po kolei).
 * Bez sceny — punkt 0 w środku zakresu elementów, widownia wzdłuż +X rzutu.
 */
/**
 * Wpis katalogu dla cad-service: pokrycie (`coverage`) i pobór (`power_w`) zna tylko edytor — cad-service przyjmuje wyłącznie
 * pola `CatalogEntry`; komórki urządzenia (`light`, u414) idą w parametrach elementu.
 */
function cadCatalogFields(entry: SceneCatalogEntry, models: Record<string, string>): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...entry };
  delete fields.coverage;
  delete fields.power_w;
  delete fields.light;
  delete fields.led_px;
  return { ...fields, ...(models[entry.key] ? { model_glb: models[entry.key] } : {}) };
}

export function cadScene(
  name: string, scene: VisualizationScene, catalog: Record<string, SceneCatalogEntry>,
  venue: { parts: string[]; room?: SceneRoom | null; ceiling?: number } | null, models: Record<string, string> = {},
  spans: Map<string, ScreenSpan> = new Map(),
): CadSceneResult {
  const problems: string[] = [];
  const stage = scene.items.find((item) => item.kind === 'stage');
  let origin = { x: 0, y: 0 };
  let audience = 0;
  if (stage) {
    origin = { x: stage.x, y: stage.y };
    audience = stage.rotation;
  } else if (scene.items.length) {
    const xs = scene.items.map((i) => i.x);
    const ys = scene.items.map((i) => i.y);
    origin = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    problems.push('W scenie nie ma sceny — punkt 0 w środku elementów, widownia wzdłuż osi X rzutu.');
  }
  const t = (-audience * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const local = (x: number, y: number) => ({ x: round((x - origin.x) * c - (y - origin.y) * s), y: round((x - origin.x) * s + (y - origin.y) * c) });
  const usedCatalog: Record<string, Record<string, unknown>> = {};
  const items: Record<string, unknown>[] = [];
  const floorZones = (scene.shapes ?? []).filter((shape) => shape.op === 'floor').map((shape) => ({
    ring: roomShapeRing(shape).map(([x, y]) => { const p = local(x, y); return [p.x, p.y]; }),
    floor: cadFloor(shape.floor ?? FLOOR_ZONE_DEFAULT, normalizeDegrees(-audience)),
  }));
  let tableNumber = 0;
  const stageHeight = stage ? num(stage.params.height, 0.4) : 0;
  const ceiling = venue?.ceiling ?? DEFAULT_CEILING_M;
  let chairs = 0;
  const areas: { name: string; kind: AudienceKind; points: number[][] }[] = [];
  /** Element bez odpowiednika w wizualizatorze → prostopadłościan `prop` z wymiarami (krzesło, bemar, dekoracja, słup). */
  const prop = (
    item: SceneItem, n: number, name: string, lx: number, ly: number, z: number, face: number, size: { w: number; d: number; h: number },
    image: string | null = null,
  ) => {
    const r = (item.rotation * Math.PI) / 180;
    const at = local(item.x + lx * Math.cos(r) - ly * Math.sin(r), item.y + lx * Math.sin(r) + ly * Math.cos(r));
    items.push({
      kind: 'prop', name: name.slice(0, 120), x: at.x, y: at.y, z: round(z), rz: normalizeDegrees(item.rotation + face - audience), tilt: 0,
      catalog: null, params: { size: { w: round(size.w), d: round(size.d), h: round(size.h) }, ...(image ? { image } : {}) }, id: `${item.id}-${n}`,
    });
  };
  for (const item of scene.items) {
    const p0 = item.params;
    if (item.kind === 'buffet') {
      const length = num(p0.length, 2.4);
      const height = num(p0.height, 0.9);
      prop(item, 0, item.name, 0, 0, 0, 0, { w: length, d: num(p0.width, 0.8), h: height });
      // Bemary, ekspres, szklanki i patery (u540): `prop` z `ware` — wizualizator buduje bryłę jak edytor (`tableware.py`).
      const names: Record<string, string> = {
        'chafer-rect': 'Bemar', 'chafer-round': 'Bemar okrągły', coffee: 'Ekspres do kawy', glasses: 'Szklanki', cake: 'Patera z ciastem',
      };
      buffetLayout(p0).forEach((slot, k) => {
        // Wymiary w układzie bufetu: `d` — w poprzek blatu (x), `w` — wzdłuż (y), jak prostopadłościan `prop` w wizualizatorze.
        const W = BUFFET_WARE;
        const across = slot.ware === 'glasses' ? slot.cols * W.glassPitch : slot.ware === 'chafer-rect' ? W.chaferRect.width
          : slot.ware === 'coffee' ? W.coffee.depth : slot.ware === 'cake' ? W.cake.diameter : W.chaferRound.diameter;
        const along = slot.ware === 'glasses' ? Math.ceil(slot.count / slot.cols) * W.glassPitch : slot.ware === 'chafer-rect' ? W.chaferRect.length
          : slot.ware === 'coffee' ? W.coffee.width : slot.ware === 'cake' ? W.cake.diameter : W.chaferRound.diameter;
        const h = slot.ware === 'coffee' ? W.coffee.height : slot.ware === 'glasses' ? 0.095 : slot.ware === 'cake' ? W.cake.height : 0.31;
        prop(item, k + 1, names[slot.ware], 0, slot.ly, height, 0, { w: along * slot.scale, d: across * slot.scale, h: h * slot.scale });
        const last = items[items.length - 1];
        last.params = { ...(last.params as Record<string, unknown>), ware: slot.ware, scale: slot.scale, ...(slot.ware === 'glasses' ? { count: slot.count, cols: slot.cols } : {}) };
      });
      continue;
    }
    if (item.kind === 'seating') {
      const list = seatingChairs(item);
      if (chairs + list.length > MAX_CAD_CHAIRS) {
        problems.push(`${item.name}: za dużo krzeseł do przeliczenia (najwyżej ${MAX_CAD_CHAIRS} w scenie) — pominięte.`);
        continue;
      }
      list.forEach((c, k) => prop(item, k, 'Krzesło', c.lx, c.ly, 0, c.face, { w: 0.45, d: 0.45, h: 0.85 }));
      chairs += list.length;
      continue;
    }
    if (item.kind === 'decor') {
      prop(item, 0, item.name, 0, 0, item.z, 0, { w: num(p0.width, 1), d: num(p0.depth, 1), h: num(p0.height, 1) }, itemGraphic(item));
      continue;
    }
    if (item.kind === 'composition') {
      if (!item.decor) continue;
      // Kompozycja: model GLB z `decorGlb` (serwer CRM dokłada go do paczki); bez modelu — walec z obrysu jako bryła zastępcza.
      const key = decorKey(item.decor);
      const info = decorInfo(item.decor);
      const size = { w: round(info.radius * 2), d: round(info.radius * 2), h: round(info.height) };
      usedCatalog[key] = { key, name: item.name.slice(0, 120), size_m: size, ...(models[key] ? { model_glb: models[key] } : {}) };
      const at = local(item.x, item.y);
      items.push({
        kind: 'prop', name: item.name.slice(0, 120), x: at.x, y: at.y, z: round(item.z), rz: normalizeDegrees(item.rotation - audience), tilt: 0,
        catalog: key, params: {}, id: item.id,
      });
      continue;
    }
    if (item.kind === 'column') {
      prop(item, 0, item.name, 0, 0, 0, 0, { w: num(p0.width, 0.4), d: num(p0.depth, 0.4), h: ceiling });
      continue;
    }
    // Okna i drzwi: w rzucie sali bez rzutu obiektu (`sceneOpenings`); rzut obiektu ma własne.
    if (item.kind === 'window' || item.kind === 'door') continue;
    // Linia głośników — tylko pomoc w edytorze; powierzchnie predykcji idą do `venue.audience_areas`.
    if (item.kind === 'speaker_line') continue;
    if (item.kind === 'audience') {
      const half = { x: num(p0.length, 10) / 2, y: num(p0.width, 8) / 2 };
      const r = (item.rotation * Math.PI) / 180;
      areas.push({
        name: item.name,
        kind: audienceKind(item),
        points: [[-half.x, -half.y], [half.x, -half.y], [half.x, half.y], [-half.x, half.y]].map(([lx, ly]) => {
          const at = local(item.x + lx * Math.cos(r) - ly * Math.sin(r), item.y + lx * Math.sin(r) + ly * Math.cos(r));
          return [at.x, at.y];
        }),
      });
      continue;
    }
    const entry = item.equipmentId ? catalog[item.equipmentId] ?? null : null;
    if (item.equipmentId && !entry) {
      problems.push(`${item.name}: sprzętu nie ma już w magazynie — pominięty.`);
      continue;
    }
    // Słupki z kordonem (u454), telewizor (u460) i meble (u471): bryła z parametrów — karta bez wymiarów dostaje wymiary słupka
    // (typowe), obudowy telewizora z przekątnej albo mebla (typowe; parawan Vonyx — z karty producenta).
    // Narożnik kratownicy (u526) — bryła z parametrów (karta L bez wymiarów).
    const corner = trussCornerOf(item);
    const own = item.kind === 'stanchion' || item.kind === 'tv' || item.kind === 'furniture' || item.kind === 'attraction' || corner !== null;
    if (entry && !entry.size_m && !own) {
      problems.push(`${item.name}: na karcie sprzętu brakuje wymiarów — pominięty.`);
      continue;
    }
    if (entry) {
      const tv = item.kind === 'tv' ? tvOf(item, entry) : null;
      const furniture = item.kind === 'furniture' ? furnitureOf(item, entry) : null;
      const attraction = item.kind === 'attraction' ? attractionOf(item, entry) : null;
      usedCatalog[entry.key] = own && !entry.size_m
        ? {
          ...cadCatalogFields(entry, models),
          size_m: tv ? { w: tv.w, d: tv.d, h: tv.h } : furniture ? { w: round(furniture.w, 3), d: round(Math.max(0.01, furniture.d), 3), h: round(furniture.h, 3) }
            : attraction ? { w: round(attraction.w, 3), d: round(attraction.d, 3), h: round(attraction.h, 3) }
              : corner === 'box' ? { w: TRUSS_CORNER.box, d: TRUSS_CORNER.box, h: TRUSS_CORNER.box }
                : corner === 'l' ? { w: TRUSS_CORNER.leg, d: TRUSS_CORNER.leg, h: TRUSS_CORNER.section }
                  : { w: STANCHION.base, d: STANCHION.base, h: STANCHION.height },
        }
        : cadCatalogFields(entry, models);
    }
    const at = local(item.x, item.y);
    const p = item.params;
    const out: Record<string, unknown> = {
      kind: item.kind, name: item.name, x: at.x, y: at.y, z: item.z, rz: normalizeDegrees(item.rotation - audience),
      tilt: item.tilt, catalog: entry?.key ?? null, params: {}, id: item.id,
    };
    const params: Record<string, unknown> = {};
    switch (item.kind) {
      case 'stage': {
        // Podesty (`stageDecks`): wizualizator kładzie `deck.w` wzdłuż szerokości i `deck.d` w głąb — obrócone podesty już tak.
        const layout = stageDecks(item, entry);
        if (!layout.fits) {
          problems.push(`${item.name}: ${layout.width} × ${layout.depth} m nie składa się z podestów ${layout.across} × ${layout.along} m — pominięta.`);
          continue;
        }
        const cover = stageCover(p);
        const top = stageTopCover(p);
        Object.assign(params, {
          width: layout.width, depth: layout.depth, height: num(p.height, 0.4),
          deck: { w: layout.across, d: layout.along, t: entry!.size_m!.h }, skirt: cover === 'skirt',
          cover, cover_sides: stageCoverSides(p), ...(typeof p.cover_color === 'string' ? { cover_color: stageCoverColor(p) } : {}),
          ...(top !== 'none' ? { top_cover: top, ...(typeof p.top_color === 'string' ? { top_color: stageTopColor(p) } : {}) } : {}),
        });
        out.z = 0;
        break;
      }
      case 'stairs': {
        params.steps = num(p.steps, 2);
        // Obicie jak scena, przy której stoją (u458, `structures.stairs_parts`).
        const cover = stairsCoverOf(item, scene.items, entry);
        if (cover) Object.assign(params, { cover: cover.cover, cover_color: cover.color, top_cover: cover.top, top_color: cover.topColor });
        break;
      }
      case 'led_wall':
        Object.assign(params, { cols: num(p.cols, 8), rows: num(p.rows, 5) });
        break;
      case 'truss': {
        // Narożnik (u526): Corner Box albo L 90° z ułożeniem — środek węzła w `z`.
        if (corner) {
          Object.assign(params, { corner, ...(corner === 'l' ? { plane: trussCornerPlane(item) } : {}), section: TRUSS_CORNER.section, black: true });
          break;
        }
        const section = entry!.size_m!.w;
        // Odcinki (wieża od dołu, pozioma od końca po prawej stronie elementu): karty z magazynu (bez karty — odcinek Quadro 290 tej
        // długości).
        const segmentKey = (length: number) => {
          const own = p[`${towerSegmentKey(length)}_id`];
          const card = typeof own === 'string' ? catalog[own] ?? null : null;
          if (card?.size_m && Math.abs(card.size_m.d - length) < 0.005) {
            usedCatalog[card.key] = cadCatalogFields(card, models);
            return card.key;
          }
          if (Math.abs(entry!.size_m!.d - length) < 0.005) return entry!.key;
          const key = `quadro290-${Math.round(length * 1000)}`;
          usedCatalog[key] = { key, name: 'Kratownica Quadro 290', size_m: { w: section, d: length, h: section } };
          return key;
        };
        if (!isTrussTower(item)) {
          // Odcinki różnej długości (u535); bez nich — `count` odcinków z karty elementu.
          const segments = hasLineSegments(p) ? trussLine(p, entry!.size_m!.d).map(segmentKey) : Array(num(p.count, 4)).fill(entry!.key);
          Object.assign(params, { segments, section, black: true });
          // Horyzont (u448): tkanina od wierzchu kratownicy do podłogi, za albo przed kratownicą.
          const horizon = trussHorizon(item, entry!.size_m!);
          if (horizon) Object.assign(params, { horizon: p.horizon as string, horizon_color: horizon.color, horizon_folds: horizonFolds(p) });
          break;
        }
        // Wieża (u430): odcinki od dołu — karty z magazynu (bez karty — odcinek Quadro 290 tej długości), podstawa i płyta na górze.
        const tower = trussTower(p, entry!.size_m!.d);
        Object.assign(params, { upright: true, segments: tower.segments.map(segmentKey), section, black: true, base: tower.base, top_plate: tower.top });
        const baseCard = tower.base && typeof p.base_id === 'string' ? catalog[p.base_id] ?? null : null;
        if (tower.base && baseCard) {
          // Podstawa: płyta (bok, blacha) albo Corner Box (u528, sześcian 29 cm).
          const box = TRUSS_CORNER.box;
          const size = tower.base === 'corner' ? { w: box, d: box, h: box }
            : { w: TRUSS_PLATES[tower.base].side, d: TRUSS_PLATES[tower.base].side, h: TRUSS_PLATES[tower.base].thickness };
          usedCatalog[baseCard.key] = { ...cadCatalogFields(baseCard, models), size_m: size };
          params.base_catalog = baseCard.key;
        }
        // Trawersy przy podstawie Corner Box (u528): karta `foot_id`, bez niej — jak odcinek wieży tej długości.
        if (tower.base === 'corner') {
          const own = typeof p.foot_id === 'string' ? catalog[p.foot_id] ?? null : null;
          let footKey: string;
          if (own?.size_m && Math.abs(own.size_m.d - tower.foot) < 0.005) {
            usedCatalog[own.key] = cadCatalogFields(own, models);
            footKey = own.key;
          } else {
            footKey = segmentKey(tower.foot);
          }
          Object.assign(params, { foot: tower.foot, foot_catalog: footKey });
        }
        break;
      }
      case 'lift':
        params.height = num(p.height, 3.35);
        break;
      case 'fixture': {
        Object.assign(params, { type: p.type || 'moving_head', mount: p.mount === 'hanging' ? 'hanging' : 'standing' });
        // Belka LED pionowo (u533): stojąca na końcu albo na statywie (sztyca za belką) — starszy wizualizator rysuje ją leżącą.
        const mount = fixtureMount(p);
        if (fixtureKind(p.type) === 'bar' && (mount === 'upright' || mount === 'stand')) params.upright = true;
        // Ściana z paneli Matrix bez pałąków (u534): każdy panel osobno (w MVR — urządzenie z kolejnym adresem DMX).
        const wall = matrixWallOf(item, entry);
        if (wall) Object.assign(params, { matrix_wall: true, matrix_cols: wall.cols, matrix_rows: wall.rows });
        // Na statywie Gravity (u416): urządzenie stojące, statyw pod nim — osobna bryła w plikach (starszy wizualizator go pomija).
        if (p.mount === 'stand') {
          params.stand = true;
          // Sztyca z panelu i wspólna płyta (u529): drugie urządzenie na płycie innego — sama sztyca od gniazda; karty płyty
          // i sztycy z magazynu — części z kartą (lista sprzętu w raporcie).
          const pole = standPoleOf(item);
          if (pole) params.stand_pole = pole;
          const plate = standPlate(item, scene.items);
          if (!plate) params.stand_plate = false;
          const plateCard = plate && typeof p.stand_base_id === 'string' ? catalog[p.stand_base_id] ?? null : null;
          if (plateCard) {
            usedCatalog[plateCard.key] = { ...cadCatalogFields(plateCard, models), size_m: { w: GRAVITY.plate, d: GRAVITY.plate, h: GRAVITY_PLATE_TOP } };
            params.stand_catalog = plateCard.key;
          }
          const poleCard = pole && typeof p.stand_pole_id === 'string' ? catalog[p.stand_pole_id] ?? null : null;
          if (pole && poleCard) {
            const r = STAND_POLES[pole].lowerR * 2;
            usedCatalog[poleCard.key] = { ...cadCatalogFields(poleCard, models), size_m: { w: r, d: r, h: STAND_POLES[pole].max } };
            params.stand_pole_catalog = poleCard.key;
          }
        }
        // Statyw na podwyższeniu (u445): spód statywu na jego wierzchu.
        const standBase = p.mount === 'stand' ? standSupport(item, scene.items) : 0;
        if (standBase > 0) params.stand_base = round(standBase, 3);
        // Adres DMX (u408) — w MVR dla Capture (`Addresses`), urządzenia przychodzą z patchem.
        const dmx = itemDmx(item);
        if (dmx) params.dmx = [dmx.universe, dmx.address];
        // Ustawienie głowicy (u413) — bryła urządzenia jak w edytorze; domyślne — bez parametru.
        const aim = fixtureAim(item);
        const base = defaultAim(fixtureKind(p.type));
        if (aim.tilt !== base.tilt || aim.pan !== base.pan) params.aim = [aim.tilt, aim.pan];
        // Lampa retro, belka LED, PAR (u414): liczba komórek / sekcji / diod i układ z karty.
        const spec = fixtureSpec(entry);
        if (spec.cells != null && fixtureKind(p.type) !== 'moving_head') params.cells = spec.cells;
        if (spec.layout && fixtureKind(p.type) === 'retro') params.layout = spec.layout;
        break;
      }
      case 'speaker': {
        // Ustawienie dozwolone dla karty (u440: subwoofer bez statywu, podwieszony tylko z olinowaniem).
        Object.assign(params, { count: num(p.count, 1), stack: speakerStackOf(item, entry), mapp_name: item.name.slice(0, 30) });
        // Statyw na podwyższeniu (u445): spód statywu na jego wierzchu.
        const standBase = params.stack === 'stand' ? standSupport(item, scene.items) : 0;
        if (standBase > 0) params.stand_base = round(standBase, 3);
        // Grono LINA na ramie (`visualizationMeyer.ts`, `arrays.py`): orientacja ramy, kąty od góry (pierwszy — górna LINA pod
        // ramą, w stosie 0), etykieta łącznika dolnej LINA na ramie i rama pod stosem.
        const rig = meyerRig(item, entry);
        if (rig?.array) {
          Object.assign(params, {
            grid: rig.params.grid, splays: [rig.flown ? rig.params.top : 0, ...rig.params.splays],
            base: rig.params.base, ground_frame: rig.params.groundFrame,
          });
        }
        // LINA na jarzmie MYA-MINA/LINA albo uchwycie U MUB-MINA/LINA (u438, `meyer.py`): skrzynie wokół osi uchwytu, adapter na sztycę.
        if (rig?.hardware) {
          params.hardware = rig.hardware.kind;
          if (rig.hardware.kind === 'mub' && !rig.hardware.adapter) params.pole_mount = false;
          // Kąty między skrzyniami na tylnych GuideALinks (u444) — jak w gronie: pierwszy (pod ramą) 0.
          if (rig.params.splays.some((v) => v !== 0)) params.splays = [0, ...rig.params.splays];
        }
        // KS212C na boku (u443, `structures.py`): bryła na lewym boku, stos z nóżkami w gniazdach, sztyca w gnieździe na boku.
        if (speakerLaid(item, entry)) params.lay = 'side';
        // Sztyca w gnieździe na wierzchu stosu (u438) — osobna część „Sztyca Gravity …”.
        const pole = speakerPole(item, entry);
        if (pole) params.pole = round(pole.length, 3);
        // 900-LFC na wózku MCF-900 (`meyer.py`: skrzynie wyżej o wózek, wózek jako osobna część).
        if (rig?.caster) params.caster = true;
        // 900-LFC z olinowaniem MRK-900 (podwieszone — zawsze, `meyer.py`).
        if (rig?.rigging) params.rigging = true;
        // Skrzynie w stosie (u437): tyłem (obrót o 180°), opóźnienie i polaryzacja od góry — bryły i tabela MAPP 3D (`export_mapp.py`).
        if (speakerStack(item, entry)) {
          const cabinets = speakerCabinets(p, num(p.count, 1));
          if (cabinets.some((c) => c.rear)) params.rear = cabinets.map((c) => c.rear);
          if (cabinets.some((c) => c.delay > 0)) params.delays = cabinets.map((c) => c.delay);
          if (cabinets.some((c) => c.invert)) params.invert = cabinets.map((c) => c.invert);
        }
        break;
      }
      case 'table_round':
        tableNumber++;
        // Krzesła w tej samej odległości od stołu co w edytorze; nakrycie (obrus, krzesła, zastawa) — `tableware.py`.
        Object.assign(params, {
          diameter: num(p.diameter, 1.8), seats: num(p.seats, 10), number: tableNumber, chair_offset: CHAIR_ZONE_M / 2, ...tableDressingCad(p),
        });
        break;
      case 'table_rect':
        tableNumber++;
        Object.assign(params, {
          length: num(p.length, 1.8), width: num(p.width, 0.8), seats_per_side: num(p.seats_per_side, 3), sides: num(p.sides, 2),
          number: tableNumber, chair_offset: CHAIR_ZONE_M / 2, ...tableDressingCad(p),
        });
        break;
      case 'mirror_ball': {
        // Kula lustrzana (u452): średnica (z karty albo z parametru), silnik i łańcuch (u555); z — punkt zawieszenia.
        const d = mirrorBallDiameter(item, entry);
        const chain = mirrorBallChainOf(item);
        Object.assign(params, { diameter: round(d, 3), motor: mirrorBallMotorOf(item, d) ?? 'none', ...(chain > 0 ? { chain: round(chain, 3) } : {}) });
        break;
      }
      case 'stanchion': {
        // Słupki z kordonem (u454): liczba, rozstaw, kordon i słupki (`structures.stanchion_parts`).
        const spec = stanchionOf(item);
        Object.assign(params, { count: spec.count, spacing: round(spec.spacing, 3), rope: spec.rope, post: spec.post });
        break;
      }
      case 'person': {
        // Postać (u472): rola, wzrost i kolory (`people.person_parts`).
        const person = personOf(item);
        Object.assign(params, {
          role: person.role, ...(person.body === 'female' ? { body: 'female' } : {}), height: round(person.height, 3), color: person.color, accent: person.accent,
        });
        break;
      }
      case 'dancers': {
        // Bawiący się goście (u559, `dancers.dancers_parts`): parkiet i gotowa lista osób z układu CRM (ten sam co na Macu).
        const spec = dancersOf(item);
        Object.assign(params, { length: round(spec.length, 3), width: round(spec.width, 3), count: spec.count, people: dancersCad(spec) });
        break;
      }
      case 'furniture': {
        // Meble i parawany (u471): rodzaj i wymiary z karty albo typowe, ustawienia (`furniture.furniture_parts`).
        const f = furnitureOf(item, entry);
        Object.assign(params, {
          type: f.type, w: round(f.w, 4), d: round(f.d, 4), h: round(f.h, 4), seats: f.seats, color: f.color, style: f.style, panels: f.panels,
          fold: round(f.fold, 2), thickness: round(f.thickness, 4),
        });
        break;
      }
      case 'attraction': {
        // Atrakcje (u477, `attractions.attraction_parts`): rodzaj i wymiary z karty albo typowe, ustawienia.
        const a = attractionOf(item, entry);
        Object.assign(params, {
          type: a.type, w: round(a.w, 4), d: round(a.d, 4), h: round(a.h, 4), color: a.color, wheel: a.wheel, wheel_d: round(a.wheelD, 4), chips: a.chips,
          lamp: a.lamp, side: a.side, curve: round(a.curve, 4),
        });
        break;
      }
      case 'scenery': {
        // Scenografia (u523, `scenery.scenery_parts`): kształt, strona, grubość, kolor płyty i płyt złotych (dekor stojący, u524), nadruk.
        const spec = sceneryOf(item);
        Object.assign(params, {
          piece: spec.piece, side: spec.side, thickness: round(spec.thickness, 4), color: spec.color, accent: spec.accent, print: spec.print,
        });
        // Spadająca gwiazda (u558): karty gwiazdy, ogona i podstaw (albo całego dekoru) — części z kartą (lista sprzętu w raporcie).
        if (spec.piece === FALLING_STAR_PIECE) {
          const S = FALLING_STAR;
          const cards: [string, string, { w: number; d: number; h: number }][] = [
            ['set_id', 'set_catalog', { w: S.w, d: S.base.length, h: S.h }],
            ['star_id', 'star_catalog', { w: S.star.w, d: spec.thickness, h: S.star.h }],
            ['tail_id', 'tail_catalog', { w: S.tail.w, d: spec.thickness, h: S.tail.h }],
            ['base_id', 'base_catalog', { w: spec.thickness, d: S.base.length, h: S.base.height }],
          ];
          for (const [key, field, dims] of cards) {
            const card = typeof p[key] === 'string' ? catalog[p[key] as string] ?? null : null;
            if (!card) continue;
            usedCatalog[card.key] = { ...cadCatalogFields(card, models), size_m: dims };
            params[field] = card.key;
          }
        }
        break;
      }
      case 'banner': {
        // Plakat (u557, `banner.banner_parts`): format, mocowanie, statywy z lewej / z prawej, spód statywów na podwyższeniu; karty
        // płyty, sztycy i przedłużki — części z kartą (lista sprzętu w raporcie).
        const spec = bannerOf(item);
        Object.assign(params, {
          width: round(spec.width, 3), height: round(spec.height, 3), mount: spec.mount, stand_left: spec.left, stand_right: spec.right,
        });
        const standBase = standSupport(item, scene.items);
        if (standBase > 0) params.stand_base = round(standBase, 3);
        const cards: [string, string, { w: number; d: number; h: number }][] = [
          ['stand_base_id', 'stand_catalog', { w: GRAVITY.plate, d: GRAVITY.plate, h: GRAVITY_PLATE_TOP }],
          ['stand_pole_id', 'stand_pole_catalog', { w: STAND_POLES.tls.lowerR * 2, d: STAND_POLES.tls.lowerR * 2, h: STAND_POLES.tls.max }],
          ['stand_ext_id', 'ext_catalog', { w: BANNER.ext.r * 2, d: BANNER.ext.r * 2, h: BANNER.ext.length }],
        ];
        for (const [key, field, dims] of cards) {
          const card = typeof p[key] === 'string' ? catalog[p[key] as string] ?? null : null;
          if (!card) continue;
          usedCatalog[card.key] = { ...cadCatalogFields(card, models), size_m: dims };
          params[field] = card.key;
        }
        break;
      }
      case 'projection_screen': {
        // Ekran zwijany z sufitu (u475, `structures.roll_screen_parts`): montaż na wysokości elementu.
        const spec = rollScreenOf(item);
        Object.assign(params, { width: spec.width, format: spec.format, bottom: spec.bottom, casing: spec.casing, ...(spec.rolled ? { rolled: true } : {}) });
        break;
      }
      case 'tv': {
        // Telewizor (u460): przekątna (z karty albo z parametru), ustawienie, stojak i wysokość środka ekranu (`structures.tv_spec`);
        // u578 — na kratownicy środek ekranu pod osią rury (`drop`), pochył (`tilt`, przód w dół +).
        const spec = tvOf(item, entry);
        Object.assign(params, { diagonal: round(spec.inches, 3), mount: spec.mount, stand: spec.stand });
        if (spec.mount === 'stand' || spec.mount === 'wall') params.height = round(spec.center, 4);
        if (spec.mount === 'truss') params.drop = round(spec.drop, 4);
        if (spec.tilt) params.tilt = round(spec.tilt, 3);
        break;
      }
      case 'dj_booth': {
        // Stół Gravity FDJT 01 (u560, `dj_desk.dj_desk_parts`): urządzenia, wysokość blatu i półek, laptop; karty kontrolera, miksera
        // i gramofonów — części z kartą (lista sprzętu w raporcie).
        if (djBoothLook(entry) !== 'gravity') break;
        const spec = djDeskOf(item);
        Object.assign(params, { gear: spec.gear, height: round(spec.height, 3), trays: round(spec.trays, 3), laptop: spec.laptop });
        const T = DJ_BOOTH.rp8000;
        const cards: [string, string, { w: number; d: number; h: number }][] = spec.gear === 'flx10'
          ? [['controller_id', 'controller_catalog', { w: FLX10.w, d: FLX10.d, h: FLX10.h }]]
          : spec.gear === 'turntables'
            ? [['mixer_id', 'mixer_catalog', DJ_BOOTH.djm900], ['turntable_id', 'turntable_catalog', { w: T.w, d: T.d, h: T.body + T.armH }]] : [];
        for (const [key, field, dims] of cards) {
          const card = typeof p[key] === 'string' ? catalog[p[key] as string] ?? null : null;
          if (!card) continue;
          usedCatalog[card.key] = { ...cadCatalogFields(card, models), size_m: { w: dims.w, d: dims.d, h: dims.h } };
          params[field] = card.key;
        }
        break;
      }
      case 'dance_floor': {
        Object.assign(params, { length: num(p.length, 6), width: num(p.width, 6) });
        const surface = itemFloor(item);
        if (surface) params.floor = cadFloor(surface, 0);
        break;
      }
      default:
        break;
    }
    // Grafika na froncie (ekran LED, telewizor, ścianka): plik z paczki (`grafika/…png`, dokłada serwer CRM); przy wideo (u422) —
    // jego klatka. Jasność ekranu (u422) — mnożnik koloru grafiki (100% — bez klucza).
    const graphic = itemGraphic(item);
    if (graphic) {
      params.image = graphic;
      if (screenLevel(item) !== SCREEN_LEVEL_DEFAULT) params.screen_level = screenLevel(item);
      // Wspólny obraz na kilka ekranów (u461): część obrazu na tym ekranie i proporcje całości (`screenSpans`).
      const span = spans.get(item.id);
      if (span && span.part.some((v, k) => v !== (k < 2 ? 0 : 1))) {
        params.image_part = span.part.map((v) => round(v, 6));
        params.image_canvas = span.canvas.map((v) => round(v, 4));
      }
    }
    out.params = params;
    items.push(out);
  }
  const transform = { origin: [round(origin.x), round(origin.y)], audience_deg: normalizeDegrees(audience), floor_z: 0 };
  // Sala bez rzutu (`room`): ściany z rzutu prostokąta (`roomPlanDxf`) do wysokości sali.
  const roomHeight = venue?.room ? { height: venue.room.height } : {};
  return {
    scene: {
      format: 'mavinci-wizualizator', version: 1, coordinates: 'MAPP 3D: X do widowni, Y w lewo, Z w górę, metry',
      name: name.slice(0, 200),
      venue: {
        transform, ...roomHeight, ...(venue && venue.parts.length ? { parts: venue.parts } : {}),
        // Podłoga sali (wzór w plikach): kierunek desek i płytek jak na rzucie (osie rzutu w układzie sceny).
        ...(scene.floor ? { floor: cadFloor(scene.floor, normalizeDegrees(-audience)) } : {}),
        // Strefy podłogi (u411): obrys w układzie sceny i nawierzchnia (wzór w kierunku osi rzutu, jak podłoga sali).
        ...(floorZones.length ? { floor_zones: floorZones } : {}),
        // Powierzchnie predykcji z edytora zastępują strefy z rzutu i części sal (`audience_source`).
        ...(areas.length ? {
          audience_areas: areas.map((a) => a.points), audience_names: areas.map((a) => a.name.slice(0, 60)),
          audience_kinds: areas.map((a) => a.kind), audience_source: 'editor',
        } : {}),
      },
      catalog: usedCatalog, items,
      notes: [`Scena ${stageHeight ? `${stageHeight} m` : 'bez sceny'}; elementy z edytora wizualizacji Mavinci.`],
    },
    problems,
  };
}

/** Najwięcej krzeseł z bloków w rzędach w jednym przeliczeniu (każde to osobny obiekt w Capture i GLB). */
export const MAX_CAD_CHAIRS = 3000;

/** Okna i drzwi z edytora jako odcinki na rzucie (do rzutu sali bez rzutu obiektu). */
export function sceneOpenings(scene: VisualizationScene): { layer: 'OKNA' | 'DRZWI'; segment: [number, number, number, number] }[] {
  return scene.items.filter((item) => item.kind === 'window' || item.kind === 'door').map((item) => {
    const half = num(item.params.width, 1) / 2;
    const r = (item.rotation * Math.PI) / 180;
    const dx = -Math.sin(r) * half;
    const dy = Math.cos(r) * half;
    return {
      layer: item.kind === 'window' ? 'OKNA' as const : 'DRZWI' as const,
      segment: [round(item.x - dx), round(item.y - dy), round(item.x + dx), round(item.y + dy)] as [number, number, number, number],
    };
  });
}

// MARK: Pliki z wizualizatora

export const VISUALIZATION_FILE_LABELS: Record<string, string> = {
  capture_mvr: 'Capture (MVR)',
  capture_mvr_glb: 'Capture (MVR, bryły GLB)',
  mapp3d: 'MAPP 3D (projekt)',
  mapp3d_dxf: 'MAPP 3D (rysunek DXF)',
  mapp3d_glosniki: 'Głośniki (CSV)',
  web_glb: 'Model 3D (GLB)',
  scena_usdz: 'Model 3D (USDZ — Quick Look, AR)',
  rzut_png: 'Rzut z góry (PNG)',
  widok_scena: 'Widok sceny (PNG)',
  widok_calosc: 'Widok całości (PNG)',
  scena: 'Scena (JSON)',
  // Kopie ze znakiem wodnym (u410) — te same obrazy co w linku dla klienta, do wysłania klientowi.
  widok_scena_znak: 'Widok sceny dla klienta (JPG, znak wodny)',
  widok_calosc_znak: 'Widok całości dla klienta (JPG, znak wodny)',
  rzut_png_znak: 'Rzut z góry dla klienta (JPG, znak wodny)',
};

/** Nazwa pliku w plikach eventu / do pobrania: „Omega — Capture.mvr”. */
export function visualizationFileName(name: string, key: string, path: string): string {
  const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : 'bin';
  const base = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Wizualizacja';
  const label: Record<string, string> = {
    capture_mvr: 'Capture', capture_mvr_glb: 'Capture GLB', mapp3d: 'MAPP 3D', mapp3d_dxf: 'MAPP 3D rysunek', mapp3d_glosniki: 'głośniki',
    web_glb: 'model 3D', scena_usdz: 'model 3D', rzut_png: 'rzut', widok_scena: 'widok sceny', widok_calosc: 'widok całości', scena: 'scena',
    widok_scena_znak: 'widok sceny dla klienta', widok_calosc_znak: 'widok całości dla klienta', rzut_png_znak: 'rzut dla klienta',
  };
  return `${base} — ${label[key] ?? key}.${ext}`;
}

/**
 * Rzut sali bez rzutu obiektu (DXF R12 w metrach: ściany z obrysu — warstwa `SCIANY`, okna i drzwi z edytora — `OKNA`,
 * `DRZWI`) dla wizualizatora, który z rzutu buduje ściany, podłogę i salę w MAPP 3D. Układ jak w edytorze.
 */
export function roomPlanDxf(
  room: SceneRoom, openings: { layer: 'OKNA' | 'DRZWI'; segment: [number, number, number, number] }[] = [], shapes: SceneRoomShape[] = [],
): string {
  const lines: string[] = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES'];
  const line = (layer: string, ax: number, ay: number, bx: number, by: number) =>
    lines.push('0', 'LINE', '8', layer, '10', String(ax), '20', String(ay), '30', '0', '11', String(bx), '21', String(by), '31', '0');
  const walls = roomWallSegments(room, shapes);
  for (let i = 0; i + 3 < walls.length; i += 4) line('SCIANY', walls[i], walls[i + 1], walls[i + 2], walls[i + 3]);
  for (const o of openings) line(o.layer, ...o.segment);
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return `${lines.join('\n')}\n`;
}

const metresText = (v: number) => String(round(v, 2)).replace('.', ',');

/** Krótki opis wizualizacji do listy. */
export function visualizationSummary(scene: VisualizationScene): string {
  const { seats, tables } = sceneSeats(scene);
  const stage = scene.items.find((i) => i.kind === 'stage');
  const parts = [`${scene.items.length} el.`];
  if (scene.room) {
    const [x0, y0, x1, y1] = roomBounds(scene.room, scene.shapes);
    parts.push(`sala ${metresText(x1 - x0)} × ${metresText(y1 - y0)} × ${metresText(scene.room.height)} m`);
  }
  if (stage) parts.push(`scena ${num(stage.params.width, 6)} × ${num(stage.params.depth, 4)} m`);
  if (tables) parts.push(`${tables} stołów, ${seats} miejsc`);
  else if (seats) parts.push(`${seats} miejsc`);
  return parts.join(' · ');
}
