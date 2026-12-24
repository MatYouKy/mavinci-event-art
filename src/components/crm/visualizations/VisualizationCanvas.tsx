'use client';

import {
  useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type MutableRefObject,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from 'react';
import { AudioWaveform, BrickWall, CircleDashed, Crosshair, Lightbulb, Link2, Maximize2, PlugZap, Radar, Ruler, SplitSquareHorizontal } from 'lucide-react';
import {
  LOCKED_HEIGHT_KINDS, ROOM_KINDS, ROOM_MAX_VERTICES, STACKABLE_KINDS, WALL_KINDS, canHaveGraphic, itemGraphic, itemReferenceDistance, itemVideo, sceneItemShape, screenGain, screenLevel,
  AUDIENCE_EAR_M, floorColor, floorSample, normalizeDegrees, referenceAngle, referenceCoords, referenceLength, referenceNormal, referenceSegmentDistance,
  referenceShifted, referenceWithEnd, roomBounds, roomEdgeMidpoint, roomOutline, sceneCeiling,
  speakerCabinetAt, stairsCoverOf, trussSnap,
  type SceneAxis, type SceneCatalogItem, type SceneFloor, type SceneItem, type ScenePoint, type SceneReference, type SceneRoom,
} from '@/lib/CRM/visualizations/visualizationScene';
import {
  RING_KINDS, SPL_LEGEND, SPL_MAP, axisCoords, axisSegment, clearanceCheck, snapToAxis, snapToSpeakerLine, speakerCoverage, splPixels,
  splPrediction, standingAreas,
} from '@/lib/CRM/visualizations/visualizationLayout';
import {
  TABLE_HEIGHT_M, itemFloorTop, itemScreen, sceneItemSolids, screenSpans, snapToWall, standPlate, standSupport, surfaceTop, type SceneSolid,
} from '@/lib/CRM/visualizations/visualizationSolids';
import { clickSelection, elementsLabel, linkPair } from '@/lib/CRM/visualizations/visualizationGroups';
import { meyerCadVersion, meyerMeshKinds, meyerRig, subscribeMeyerCad } from '@/lib/CRM/visualizations/visualizationMeyer';
import { loadMeyerCad } from '@/lib/CRM/visualizations/visualizationMeyerCad';
import { libraryModel, loadLibraryModel } from '@/lib/CRM/visualizations/visualizationLibrary';
import { FIXTURE_GLOW } from '@/lib/CRM/visualizations/visualizationStructures';
import { LIGHTING_DEFAULT, glowColor, sceneLights, type SceneLighting, type SceneLiveCells } from '@/lib/CRM/visualizations/visualizationLights';
import {
  CORNER_ANGLE_STEP, CORNER_ANGLE_STEP_SHIFT, CORNER_ANGLE_TOLERANCE, FLOOR_ZONE_DEFAULT, ROOM_SHAPE_COLORS, roomShapeCorner, roomShapeFromDrag, roomShapeRing,
  roomSnapTargets, snapCornerAngles, snapRoomPoint, snapRoomShapeMove,
  type RoomShapeKind, type RoomShapeOp, type Ring, type SceneRoomShape, type SnapTargets,
} from '@/lib/CRM/visualizations/visualizationRoomShapes';
import {
  SceneRenderer, fromGl, invert, lookAt, multiply, ortho, perspective, pickItem, project, raySolid, segmentData, toGl, venueMeshes,
  type Mat4, type RenderSolid, type ScenePicture, type Vec3,
} from './sceneGl';
import { PALETTE_MIME, type PaletteChoice } from './VisualizationPalette';
import { floorPattern, floorPatternUrl, floorPeriod } from './floorPattern';
import type { VisualizationPowerPoint } from '@/lib/CRM/visualizations/visualizationPower';
import type { PlanLines, VisualizationPlan } from './visualizationsApi';
import SceneToolRail from './SceneToolRail';
import VisualizationShortcuts from './VisualizationShortcuts';
import { sceneShortcuts } from './sceneShortcuts';

/*
 * Edytor sceny w 3D (CRM; Mac — `VisualizationCanvasView.swift` w SceneKit): sala z rzutu obiektu albo z wymiarów,
 * elementy sceny jako bryły, cztery widoki tej samej sceny — 3D (perspektywa), Z góry (rzut), Przód (od widowni), Bok.
 * Element: pierwsze kliknięcie zaznacza, przeciągnięcie zaznaczonego przesuwa (co 5 cm, z Alt wciśniętym w trakcie — dowolnie;
 * Option / Alt przy chwyceniu — przeciąga kopię, także niezaznaczonego elementu, u428; na widoku
 * z przodu i z boku także wysokość), Cmd/Ctrl + przeciągnięcie zaznaczonego obraca (co 15°, z Shift — co 1°). Przy
 * przesuwaniu element przyciąga się do osi symetrii, a głośnik frontem do linii głośników; kratownica (odcinki, wieża, narożnik —
 * u526) — złączem do wolnego złącza innej kratownicy, z obrotem do 45°. Warstwy: oś symetrii,
 * pierścienie przejść wokół stołów (kolizje na czerwono) i pokrycie głośników (oś i krawędzie do wysokości uszu). Tło: w 3D przeciągnięcie obraca widok, prawy
 * przycisk albo Shift — przesuwa; w rzutach przeciągnięcie przesuwa; kółko / gest — przybliża. Ostatni widok zostaje
 * w przeglądarce. Element z palety można upuścić na scenę. Dekoracje i inny sprzęt stają na stołach, bufetach i scenie,
 * okna i drzwi przyciągają się do ścian. Kształt sali (bez rzutu obiektu): narożniki do przeciągania, punkt na środku
 * ściany dodaje narożnik, Alt + kliknięcie narożnika go usuwa. Grafika (plik z dysku) upuszczona na ekran LED, telewizor
 * albo ściankę ląduje na ich froncie; linia odniesienia (ściana) — z wymiarem do zaznaczonego elementu (od u398).
 * „Światła” (u413): sala przygaszona, urządzenia świecą (kolor, jasność, kąt, kierunek głowicy) — zmiany widać od razu.
 * Widok „Gość” (u413): oczami człowieka na wysokości 1,65 m — W/S albo strzałki przód / tył, A/D w bok, ←/→ obrót,
 * przeciągnięcie — rozglądanie się, kółko — krok, dwuklik w podłogę — przejście tam.
 */

export interface CanvasView {
  center: () => ScenePoint;
  fit: () => void;
  /** Elementy w kadrze (u431, lista „W scenie” — dwuklik). */
  focus: (ids: string[]) => void;
}
export type SceneViewMode = 'perspective' | 'top' | 'front' | 'side' | 'walk';
export const SCENE_VIEW_MODES: { mode: SceneViewMode; label: string }[] = [
  { mode: 'perspective', label: '3D' }, { mode: 'top', label: '2D' }, { mode: 'front', label: 'Przód' }, { mode: 'side', label: 'Bok' },
  { mode: 'walk', label: 'Gość' },
];

interface Props {
  items: SceneItem[];
  catalog: Record<string, SceneCatalogItem>;
  plan: VisualizationPlan | null;
  lines: PlanLines | null;
  parts: string[];
  /** Sala z wymiarów (bez rzutu obiektu). */
  room: SceneRoom | null;
  /** Zaznaczone elementy (kliknięcie — cała najwyższa grupa albo element, ⌘/Ctrl/Shift — dodaj / odejmij, dwuklik — sam element). */
  selection: string[];
  readOnly: boolean;
  viewRef: MutableRefObject<CanvasView | null>;
  onSelect: (ids: string[]) => void;
  /** Prawy przycisk bez przeciągania: menu w punkcie okna; `hit` — element pod kursorem, `cabinet` — skrzynia stosu pod kursorem
   * (u437, od góry; `null` — nie głośnik). */
  onMenu: (at: { x: number; y: number }, hit: string | null, cabinet: number | null) => void;
  /** Kliknięcie skrzyni stosu głośników (u437, od góry) — wiersz skrzyni w panelu. */
  onCabinet?: ((id: string, index: number) => void) | null;
  /** Zmiana elementów: `commit` — koniec przeciągania (zapis i krok cofania). */
  onChange: (items: SceneItem[], commit: boolean) => void;
  /** Ściany sali (odcinki x1, y1, x2, y2) — przyciąganie okien i drzwi. */
  walls: number[];
  /**
   * Tryb edytora: „Sala” — uchwyty sali bez rzutu (narożniki), obszary (rysowanie, przesuwanie, rozmiar), tylko elementy
   * sali do zaznaczania, reszta przygaszona; „Aranżacja” — elementy sali zablokowane.
   */
  editorMode: 'room' | 'arrange';
  onRoomChange: (room: SceneRoom, commit: boolean) => void;
  /** Obszary sali i ich zmiana: na żywo, `commit` — koniec przeciągania (sprawdzenie i krok cofania). */
  shapes: SceneRoomShape[];
  onShapesChange: (shapes: SceneRoomShape[], commit: boolean) => void;
  /** Sale bazowe (przyciąganie obszarów do narożników). */
  baseRings: Ring[];
  /** Rysowanie obszaru przeciąganiem po podłodze (`null` — bez rysowania) i id nowego obszaru. */
  drawTool: { kind: RoomShapeKind; op: RoomShapeOp } | null;
  newShapeId: () => string;
  /** Element z palety upuszczony na podłogę w punkcie rzutu. */
  onDrop: (choice: PaletteChoice, at: ScenePoint) => void;
  /** Oś symetrii (ręczna albo oś sceny) i przejście między stołami [m]. */
  axis: SceneAxis;
  passage: number;
  /** Wskazanie na widoku (punkt osi, miejsce źródła prądu): następne kliknięcie w podłogę; `pickHint` — podpowiedź. */
  picking: boolean;
  pickHint: string | null;
  onPick: (at: ScenePoint) => void;
  /** Źródła prądu z lokalizacji (ustawione — znaczniki) i linie element → najbliższe źródło. */
  power: VisualizationPowerPoint[];
  powerLinks: number[];
  /** Powód blokady edycji (np. wizualizacja zmieniona gdzie indziej) — w podpowiedzi. */
  lockedReason: string | null;
  /**
   * Grafiki na ekranach: ścieżka `params.image` → adres podglądu, także wideo (u422, `params.video` → adres MP4); plik upuszczony
   * na element (ekran, telewizor, ścianka — obraz albo wideo).
   */
  graphics: Record<string, string>;
  onGraphicDrop: ((itemId: string, file: File) => void) | null;
  /** Szybkie łączenie (u425): dwa stykające się elementy w jedną grupę (ikona przy kursorze); `null` — bez łączenia. */
  onQuickLink?: ((a: string, b: string) => void) | null;
  /**
   * Option / Alt + przeciągnięcie (u428, jak w Illustratorze): kopie elementów `ids` w tym samym miejscu (scena z kopiami i nowe
   * identyfikatory, kopie zaznaczone) — przesuwa się kopia, oryginał zostaje; `null` — bez kopiowania przeciąganiem.
   */
  onDragCopy?: ((ids: string[]) => { items: SceneItem[]; map: Record<string, string> } | null) | null;
  /**
   * Próba przesunięcia albo obrócenia zablokowanych elementów (u461, kłódka): widok ich nie rusza (przeciąganie obraca widok jak
   * tło), edytor mówi dlaczego.
   */
  onLocked?: ((ids: string[]) => void) | null;
  /** Linia odniesienia (np. ściana przy ekranie): na widoku z wymiarem do zaznaczonego elementu, odległość kursora. */
  reference: SceneReference | null;
  /**
   * Linia odniesienia na widoku (u541): zaznaczona (złota, z uchwytami końców), jej zaznaczenie, zmiana przeciąganiem (`done` — koniec
   * przeciągania) i wskazanie miejsca nowej linii po włączeniu warstwy „Linia” bez linii.
   */
  referenceSelected?: boolean;
  onReferenceSelect?: ((on: boolean) => void) | null;
  onReferenceChange?: ((ref: SceneReference | null, done: boolean) => void) | null;
  onReferencePick?: (() => void) | null;
  /** Podłoga sali (deski, płytki, wykładzina, beton) — wzór na podłodze; `null` — jasna. */
  floor: SceneFloor | null;
  /**
   * Podgląd bez edycji (link dla klienta, u406): bez zaznaczania i położenia kursora, bez warstw pomocniczych (tylko ściany
   * i „Cała sala”), start w 3D, podpowiedź o obracaniu i przybliżaniu; nic nie zapisuje się w przeglądarce.
   */
  viewer?: boolean;
  /** Elementy niewidoczne (warstwy wyłączone na stronie linku) — zostają w scenie (kierunek sceny), ale nie są rysowane. */
  hidden?: (item: SceneItem) => boolean;
  /**
   * Światła (u413, `visualizationLights.ts`): ustawienia sceny i ich zmiana (zapis w scenie); bez `onLightingChange` — tylko
   * w tym widoku (link dla klienta, podgląd bez prawa zmian), od ustawień sceny.
   */
  lighting?: SceneLighting | null;
  onLightingChange?: ((lighting: SceneLighting) => void) | null;
  /** Na żywo z Mavinci LIVE: piksele i korpus urządzeń (`visualizationLive.ts`); podane — światła zawsze włączone. */
  liveCells?: SceneLiveCells | null;
}

/** Warstwy pomocnicze widoku (zapamiętane w przeglądarce). */
interface Layers { axis: boolean; rings: boolean; coverage: boolean; spl: boolean; power: boolean; reference: boolean }
const LAYERS_KEY = 'mavinci.visualizations.layers';
const DEFAULT_LAYERS: Layers = { axis: true, rings: false, coverage: false, spl: false, power: true, reference: true };
const VIEWER_LAYERS: Layers = { axis: false, rings: false, coverage: false, spl: false, power: false, reference: false };
function readLayers(): Layers {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(LAYERS_KEY) : null;
    const value = raw ? (JSON.parse(raw) as Partial<Layers>) : {};
    return {
      axis: value.axis ?? DEFAULT_LAYERS.axis, rings: value.rings ?? DEFAULT_LAYERS.rings, coverage: value.coverage ?? DEFAULT_LAYERS.coverage,
      spl: value.spl ?? DEFAULT_LAYERS.spl, power: value.power ?? DEFAULT_LAYERS.power, reference: value.reference ?? DEFAULT_LAYERS.reference,
    };
  } catch {
    return DEFAULT_LAYERS;
  }
}
const metres = (v: number) => (Math.round(v * 100) / 100).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Kamera: 3D (cel, kąty, odległość), rzuty (zakres) i widok „Gość” (miejsce, kierunek i pochylenie spojrzenia w stopniach). */
interface Camera {
  target: Vec3; azimuth: number; elevation: number; distance: number; span: number;
  /** Widok „Gość”: miejsce, kierunek, pochylenie spojrzenia i wysokość oczu (u447: Q / E, Alt + kółko — od podłogi do 3 m). */
  walk: { x: number; y: number; heading: number; pitch: number; eye: number };
}

type Drag =
  /**
   * Obrót / przesuwanie widoku; `travel` — droga kursora [px] (do 3 px to kliknięcie), `pick` — niezaznaczony element pod kursorem
   * przy naciśnięciu: kliknięcie go zaznacza, przeciągnięcie obraca widok jak tło (u431); `pivot` — punkt (układ rzutu), wokół
   * którego obraca się widok 3D: wskazany przy naciśnięciu element albo podłoga (u436); `null` — środek widoku.
   */
  | {
    mode: 'orbit' | 'pan'; x: number; y: number; moved: boolean; button: number; travel: number; pick: string | null; pivot: Vec3 | null;
  }
  | {
    mode: 'move'; id: string; point: Vec3; normal: Vec3; start: Vec3; origin: Vec3; lockZ: boolean; moved: boolean;
    /** Stawiana na stołach (leżała na podłodze albo na powierzchni) / przyciągana do ścian. */
    stack: boolean; wall: boolean;
    /** Pozostałe zaznaczone elementy przesuwane razem (położenie wyjściowe). */
    others: { id: string; origin: Vec3; lockZ: boolean }[];
    /**
     * Option / Alt + przeciągnięcie (u428): przesuwana jest kopia — `pending` do pierwszego ruchu (kliknięcie bez ruchu nie kopiuje),
     * potem identyfikatory kopii; przyciąganie i krok 5 cm jak zwykle (Alt trzymany do końca nie wyłącza przyciągania).
     */
    copy: { pending: boolean } | null;
  }
  | {
    mode: 'rotate'; id: string; moved: boolean;
    /** Kliknięcie ⌘ bez obracania odejmuje element od zaznaczenia. */
    toggle: boolean;
    /** Kilka elementów: obrót wokół środka zaznaczenia o kąt od kierunku startowego. */
    group: { center: [number, number]; start: number; origins: { id: string; x: number; y: number; rotation: number }[] } | null;
  }
  | { mode: 'vertex'; index: number; moved: boolean }
  /** Obszar sali: przesuwanie za środek (`offset` — środek minus punkt chwycenia) albo rozmiar za narożnik; przyciąganie. */
  | { mode: 'shape'; index: number; offset: [number, number]; moved: boolean; targets: SnapTargets }
  | { mode: 'shapeSize'; index: number; moved: boolean; targets: SnapTargets }
  /** Rysowanie nowego obszaru od punktu `start`. */
  | { mode: 'draw'; start: [number, number]; kind: RoomShapeKind; op: RoomShapeOp; id: string; moved: boolean; targets: SnapTargets }
  /** Linia odniesienia (u541): przesuwanie równoległe od położenia `start` (punkt chwycenia `from`) albo koniec `end`. */
  | { mode: 'reference'; start: SceneReference; from: [number, number]; moved: boolean }
  | { mode: 'referenceEnd'; end: 1 | 2; moved: boolean };

const VIEW_KEY = 'mavinci.visualizations.view';
const FOV = (45 * Math.PI) / 180;
const FAR = 1000;
/** Widok „Gość”: oczy na wysokości [m], kąt widzenia, prędkość chodu i biegu (Shift) [m/s], obrót strzałkami [°/s]. */
const EYE_HEIGHT = 1.65;
/** Wysokość oczu w widoku „Gość” (u447): od leżenia na podłodze do 3 m; oko kamery 3D najniżej 5 cm nad podłogą. */
const EYE_RANGE = { min: 0.12, max: 3, speed: 0.8 } as const;
const EYE_FLOOR = 0.05;
const WALK_FOV = (65 * Math.PI) / 180;
const WALK_SPEED = 1.4;
const RUN_SPEED = 3.5;
const TURN_SPEED = 75;
const WALK_KEYS = new Set(['w', 's', 'a', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
/** Elementy bez wysokości podstawy (jak pola w panelu elementu). */
const LOCKED_Z = new Set<string>(LOCKED_HEIGHT_KINDS);
const VERTEX_SIZE = 0.4;
/**
 * Uchwyty trybu „Sala”: narożniki (złote) i środki ścian (białe) sali bez rzutu, środki obszarów (przesuwanie; kolor jak
 * obszar) i ich narożniki (białe — rozmiar), jako bryły do rysowania i trafiania.
 */
function shapeHandles(room: SceneRoom | null, shapes: SceneRoomShape[]): { vertices: SceneSolid[]; edges: SceneSolid[]; centers: SceneSolid[]; corners: SceneSolid[] } {
  const solid = (x: number, y: number, shape: SceneSolid['shape'], size: number, color: string): SceneSolid => ({
    shape, center: [x, y, size / 2], size: [size, size, size], yaw: 0, pitch: 0, color, opacity: 1,
  });
  const base = room ? roomOutline(room) : { outline: [] as [number, number][], arcs: [] as number[] };
  return {
    vertices: base.outline.map(([x, y]) => solid(x, y, 'box', VERTEX_SIZE, '#d3bb73')),
    edges: base.outline.map((_, i) => { const [x, y] = roomEdgeMidpoint(base.outline, base.arcs, i); return solid(x, y, 'cylinder', 0.3, '#ffffff'); }),
    centers: shapes.map((s) => solid(s.x, s.y, 'cylinder', 0.5, ROOM_SHAPE_COLORS[s.op])),
    corners: shapes.map((s) => { const [x, y] = roomShapeCorner(s); return solid(x, y, 'box', 0.3, '#ffffff'); }),
  };
}
const snap = (value: number, step: number) => Math.round(Math.round(value / step) * step * 1000) / 1000;
const rad = (deg: number) => (deg * Math.PI) / 180;

function readMode(): SceneViewMode {
  try {
    const value = typeof window !== 'undefined' ? window.localStorage.getItem(VIEW_KEY) : null;
    return SCENE_VIEW_MODES.some((m) => m.mode === value) ? (value as SceneViewMode) : 'perspective';
  } catch {
    return 'perspective';
  }
}

/** Kierunek, z którego patrzy kamera w rzutach z boku (stopnie w układzie rzutu): przód — od widowni, bok — z lewej sceny. */
const sideAngle = (mode: SceneViewMode, audience: number) => (mode === 'side' ? audience + 90 : audience);

function cameraMatrices(mode: SceneViewMode, cam: Camera, audience: number, width: number, height: number) {
  const aspect = Math.max(0.1, width / Math.max(1, height));
  const [tx, ty, tz] = cam.target;
  let eye: Vec3;
  let up: Vec3 = [0, 1, 0];
  let proj: Mat4;
  if (mode === 'walk') {
    const w = cam.walk;
    const h = rad(w.heading);
    const p = rad(w.pitch);
    eye = toGl(w.x, w.y, w.eye);
    const look = toGl(w.x + Math.cos(h) * Math.cos(p), w.y + Math.sin(h) * Math.cos(p), w.eye + Math.sin(p));
    const view = lookAt(eye, look, [0, 1, 0]);
    return { view, viewProj: multiply(perspective(WALK_FOV, aspect, 0.05, FAR), view), eye };
  }
  if (mode === 'perspective') {
    const e = rad(cam.elevation);
    const a = rad(cam.azimuth);
    eye = toGl(tx + cam.distance * Math.cos(e) * Math.cos(a), ty + cam.distance * Math.cos(e) * Math.sin(a), tz + cam.distance * Math.sin(e));
    proj = perspective(FOV, aspect, 0.1, Math.max(500, cam.distance * 20));
  } else {
    if (mode === 'top') {
      eye = toGl(tx, ty, tz + FAR);
      up = toGl(0, 1, 0);
    } else {
      const a = rad(sideAngle(mode, audience));
      eye = toGl(tx + Math.cos(a) * FAR, ty + Math.sin(a) * FAR, tz);
    }
    proj = ortho(-cam.span * aspect, cam.span * aspect, -cam.span, cam.span, 1, FAR * 3);
  }
  const view = lookAt(eye, toGl(tx, ty, tz), up);
  return { view, viewProj: multiply(proj, view), eye };
}

/**
 * Obrót widoku 3D wokół punktu `pivot` (u436, jak na Macu od początku): o `da` stopni wokół pionu i o `de` w górę — przesuwa cel
 * kamery tak, jak obraca się cała kamera wokół wskazanego punktu (sam kierunek patrzenia zmienia `azimuth` / `elevation`).
 */
function orbitAround(cam: Camera, pivot: Vec3, da: number, de: number) {
  let [x, y, z] = [cam.target[0] - pivot[0], cam.target[1] - pivot[1], cam.target[2] - pivot[2]];
  const r = rad(da);
  [x, y] = [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
  // Pochylenie: wokół poziomej osi k = (sin a, −cos a, 0) przez punkt (a — kierunek kamery po obrocie wokół pionu).
  const a = rad(cam.azimuth + da);
  const k: Vec3 = [Math.sin(a), -Math.cos(a), 0];
  const t = rad(de);
  const dot = k[0] * x + k[1] * y + k[2] * z;
  const cross: Vec3 = [k[1] * z - k[2] * y, k[2] * x - k[0] * z, k[0] * y - k[1] * x];
  const c = Math.cos(t);
  const sn = Math.sin(t);
  cam.target = [
    pivot[0] + x * c + cross[0] * sn + k[0] * dot * (1 - c),
    pivot[1] + y * c + cross[1] * sn + k[1] * dot * (1 - c),
    pivot[2] + z * c + cross[2] * sn + k[2] * dot * (1 - c),
  ];
}

/** Linia odniesienia przedłużona do zakresu sali (z zapasem) — odcinek x1, y1, x2, y2. */
function referenceSegment(ref: SceneReference, bounds: [number, number, number, number]): [number, number, number, number] | null {
  const dx = ref.x2 - ref.x1;
  const dy = ref.y2 - ref.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const reach = Math.hypot(bounds[2] - bounds[0], bounds[3] - bounds[1]) + 2;
  const cx = (bounds[0] + bounds[2]) / 2;
  const cy = (bounds[1] + bounds[3]) / 2;
  // Rzut środka zakresu na linię — odcinek symetryczny wokół niego.
  const t = ((cx - ref.x1) * dx + (cy - ref.y1) * dy) / (len * len);
  const mx = ref.x1 + dx * t;
  const my = ref.y1 + dy * t;
  const ux = (dx / len) * reach;
  const uy = (dy / len) * reach;
  return [mx - ux, my - uy, mx + ux, my + uy];
}

/** Najbliżej punktu obrotu w widoku 3D [m]; dalsze przybliżanie przesuwa kamerę do przodu. */
const ORBIT_MIN_DISTANCE = 0.3;

/**
 * Przybliżanie w widoku 3D jak w programach 3D (Capture, MagicQ): w stronę punktu pod kursorem (`toward`, układ rzutu), a przy
 * samym punkcie obrotu kamera jedzie dalej do przodu razem z nim — można podejść do lampy na kilka centymetrów.
 */
function perspectiveZoom(cam: Camera, factor: number, toward: Vec3 | null) {
  if (factor < 1 && toward) {
    const k = 1 - factor;
    cam.target = [cam.target[0] + (toward[0] - cam.target[0]) * k, cam.target[1] + (toward[1] - cam.target[1]) * k, cam.target[2] + (toward[2] - cam.target[2]) * k];
  }
  const next = cam.distance * factor;
  if (factor >= 1 || next >= ORBIT_MIN_DISTANCE) {
    cam.distance = Math.min(2000, Math.max(ORBIT_MIN_DISTANCE, next));
    return;
  }
  // przy punkcie obrotu: krok do przodu wzdłuż kierunku patrzenia (ok. 15 cm na ruch kółka)
  const step = Math.max(0.02, (1 - factor) * 2);
  const e = rad(cam.elevation);
  const a = rad(cam.azimuth);
  cam.target = [
    cam.target[0] - step * Math.cos(e) * Math.cos(a),
    cam.target[1] - step * Math.cos(e) * Math.sin(a),
    Math.max(0, cam.target[2] - step * Math.sin(e)),
  ];
  cam.distance = ORBIT_MIN_DISTANCE;
}

/** Renderer na płótno — przy ponownym montażu (Strict Mode) ten sam, bez drugiego kontekstu WebGL. */
const CANVAS_RENDERERS = new WeakMap<HTMLCanvasElement, SceneRenderer>();

export default function VisualizationCanvas({
  items, catalog, plan, lines, parts, room, selection, readOnly, viewRef, onSelect, onMenu, onChange, walls: wallLines, editorMode, onRoomChange, onDrop,
  shapes, onShapesChange, baseRings, drawTool, newShapeId,
  axis, passage, picking, pickHint, onPick, lockedReason, power, powerLinks, graphics, onGraphicDrop, reference: referenceProp, floor, viewer = false, hidden,
  referenceSelected = false, onReferenceSelect = null, onReferenceChange = null, onReferencePick = null,
  onQuickLink = null, onDragCopy = null, onCabinet = null, onLocked = null,
  lighting = null, onLightingChange = null, liveCells = null,
}: Props) {
  const selectedId = selection.length === 1 ? selection[0] : null;
  const selectedSet = useMemo(() => new Set(selection), [selection]);
  const wrap = useRef<HTMLDivElement>(null);
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<SceneRenderer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<SceneViewMode>(() => (viewer ? 'perspective' : readMode()));
  const [walls, setWalls] = useState(true);
  /** Podział sali (u490): przezroczyste ściany przesuwne między częściami sali — można ukryć. */
  const [partitions, setPartitions] = useState(true);
  const hasPartitions = (lines?.linie.podzialy?.length ?? 0) > 0;
  const [layers, setLayers] = useState<Layers>(() => (viewer ? VIEWER_LAYERS : readLayers()));
  // Linia odniesienia widoczna tylko z warstwą „Linia” (u541); zaznaczona — tylko gdy widoczna.
  const reference = layers.reference ? referenceProp : null;
  const lineSelected = !!reference && referenceSelected;
  // Modele Meyer Sound z plików CAD: wczytane po pierwszym głośniku Meyer w scenie, potem scena rysowana od nowa.
  const [meyerCad, setMeyerCad] = useState(meyerCadVersion);
  /** Przyciągnięte kąty ścian przy przesuwaniu narożnika sali (podpowiedź na widoku). */
  const [angleHint, setAngleHint] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState(0);
  const readout = useRef<HTMLDivElement>(null);
  /** Szybkie łączenie (u425): para stykających się elementów pod kursorem i miejsce ikony (w pikselach widoku). */
  const [link, setLink] = useState<{ a: string; b: string; x: number; y: number; label: string } | null>(null);
  const linkHide = useRef<number | null>(null);
  const linkCheck = useRef(0);
  const toggleLayer = (key: keyof Layers) => setLayers((current) => {
    const next = { ...current, [key]: !current[key] };
    try { window.localStorage.setItem(LAYERS_KEY, JSON.stringify(next)); } catch { /* bez pamięci warstw */ }
    return next;
  });
  const camera = useRef<Camera>({ target: [0, 0, 0], azimuth: -35, elevation: 38, distance: 30, span: 15, walk: { x: 0, y: 0, heading: 0, pitch: 0, eye: EYE_HEIGHT } });
  // Światła (u413): ustawienia sceny (edytor — zapis w scenie) albo tylko tego widoku (link dla klienta, bez prawa zmian).
  const [ownLighting, setOwnLighting] = useState<SceneLighting>(() => ({ ...LIGHTING_DEFAULT, ...(lighting ?? {}) }));
  const sceneLight: SceneLighting = onLightingChange ? { ...LIGHTING_DEFAULT, ...(lighting ?? {}) } : ownLighting;
  // na żywo z Mavinci LIVE światła są zawsze włączone (sala i dym — jak w ustawieniach)
  const light: SceneLighting = liveCells ? { ...sceneLight, on: true } : sceneLight;
  const setLight = (patch: Partial<SceneLighting>) => {
    const next = { ...light, ...patch };
    if (onLightingChange) onLightingChange(next);
    else setOwnLighting(next);
  };
  /** Widok „Gość”: wciśnięte klawisze chodu, Shift (bieg), klatka animacji chodu i czas poprzedniej klatki. */
  const walkKeys = useRef(new Set<string>());
  const running = useRef(false);
  const walkFrame = useRef<number | null>(null);
  const walkTime = useRef(0);
  const drag = useRef<Drag | null>(null);
  /** Zablokowane elementy pod przeciąganiem (u461) — po przeciągnięciu (obrót widoku zamiast przesunięcia) edytor mówi dlaczego. */
  const lockedTouch = useRef<string[] | null>(null);
  const frame = useRef<number | null>(null);
  /** Zakres sali, do którego dopasowano widok (nowy zakres — np. wczytane linie rzutu — dopasowuje ponownie). */
  const fitted = useRef<string | null>(null);
  const live = useRef(items);
  live.current = items;
  const liveRoom = useRef(room);
  liveRoom.current = room;
  const liveShapes = useRef(shapes);
  liveShapes.current = shapes;
  /** Tryb „Sala”: zaznaczanie tylko elementów sali, reszta przygaszona; edycja (uchwyty, rysowanie) — z prawem zmian. */
  const inRoom = editorMode === 'room';
  const editingRoom = inRoom && !readOnly;
  /** Element do zaznaczania w bieżącym trybie (sala: słupy, okna, drzwi; aranżacja: reszta). */
  const hittable = useCallback((item: SceneItem) => ROOM_KINDS.includes(item.kind) === inRoom, [inRoom]);

  const entryOf = useCallback((item: SceneItem) => (item.equipmentId ? catalog[item.equipmentId]?.catalog ?? null : null), [catalog]);
  const stage = items.find((item) => item.kind === 'stage');
  const audience = stage?.rotation ?? 0;
  const ceiling = sceneCeiling(plan?.parts ?? null, parts, plan ? null : room);
  const venue = useMemo(() => venueMeshes({
    lines, parts: (plan?.parts ?? []).map((p) => ({ name: p.name, outline: p.outline })), chosen: parts, room: plan ? null : room, shapes, ceiling,
  }), [lines, plan, parts, room, shapes, ceiling]);

  const placedPower = useMemo(() => (layers.power ? power.filter((p) => p.at) : []), [power, layers.power]);
  const state = useRef({ mode, audience, size, items, selectedId, selectedSet, entryOf, plan, venue, axis, placedPower, reference, hidden, lineSelected });
  state.current = { mode, audience, size, items, selectedId, selectedSet, entryOf, plan, venue, axis, placedPower, reference, hidden, lineSelected };

  // MARK: Rysowanie

  const draw = useCallback(() => {
    frame.current = null;
    const r = renderer.current;
    const canvas = glCanvas.current;
    const s = state.current;
    if (!r || !canvas || s.size.w < 10 || s.size.h < 10) return;
    const dpr = window.devicePixelRatio || 1;
    const { viewProj, eye } = cameraMatrices(s.mode, camera.current, s.audience, s.size.w, s.size.h);
    r.render(viewProj, Math.round(s.size.w * dpr), Math.round(s.size.h * dpr), eye);
    const ctx = overlay.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, s.size.w, s.size.h);
    const toScreen = (x: number, y: number, z: number) => {
      const p = project(viewProj, toGl(x, y, z));
      if (!(p[3] > 0) || p[2] < -1 || p[2] > 1) return null;
      return { x: ((p[0] + 1) / 2) * s.size.w, y: ((1 - p[1]) / 2) * s.size.h };
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(31,35,48,0.35)';
    for (const part of s.plan?.parts ?? []) {
      if (!part.outline.length) continue;
      const cx = part.outline.reduce((sum, p) => sum + p[0], 0) / part.outline.length;
      const cy = part.outline.reduce((sum, p) => sum + p[1], 0) / part.outline.length;
      const at = toScreen(cx, cy, 0);
      if (at) ctx.fillText(part.name.toUpperCase(), at.x, at.y);
    }
    ctx.font = '600 11px system-ui, sans-serif';
    let table = 0;
    for (const item of s.items) {
      if (item.kind !== 'table_round' && item.kind !== 'table_rect') continue;
      table++;
      if (s.hidden?.(item)) continue;
      const at = toScreen(item.x, item.y, TABLE_HEIGHT_M + 0.01);
      if (!at) continue;
      ctx.fillStyle = '#1f2330';
      ctx.fillText(String(table), at.x, at.y);
    }
    ctx.font = '600 10px system-ui, sans-serif';
    for (const point of s.placedPower) {
      const at = toScreen(point.at!.x, point.at!.y, 0.75);
      if (!at) continue;
      const text = point.voltage === 230 ? '230 V' : `400 V${typeof point.rating === 'number' ? ` ${point.rating} A` : ''}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeText(text, at.x, at.y - 8);
      ctx.fillStyle = point.voltage === 230 ? '#1c7ed6' : '#c92a2a';
      ctx.fillText(text, at.x, at.y - 8);
    }
    // Podpis linii odniesienia (u541) przy jej środku, po stronie przeciwnej do sali.
    if (s.reference) {
      const [nx, ny] = referenceNormal(s.reference);
      const at = toScreen((s.reference.x1 + s.reference.x2) / 2 - nx * 0.3, (s.reference.y1 + s.reference.y2) / 2 - ny * 0.3, 0.05);
      if (at) {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.strokeText('Linia odniesienia', at.x, at.y);
        ctx.fillStyle = s.lineSelected ? '#8a7428' : '#0b7285';
        ctx.fillText('Linia odniesienia', at.x, at.y);
      }
    }
    const selected = s.items.find((item) => item.id === s.selectedId);
    if (selected) {
      const solids = sceneItemSolids(selected, s.entryOf(selected));
      const top = Math.max(0.2, ...solids.map((solid) => solid.center[2] + solid.size[2] / 2));
      const at = toScreen(selected.x, selected.y, top);
      if (at) {
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(selected.name, at.x + 8, at.y - 10);
        ctx.fillStyle = '#1f2330';
        ctx.fillText(selected.name, at.x + 8, at.y - 10);
      }
      // Odległość od linii odniesienia — przy środku wymiaru (linia wymiaru w warstwach pomocniczych).
      if (s.reference) {
        const d = itemReferenceDistance(selected, s.entryOf(selected), s.reference);
        const mid = toScreen(d.point[0] - referenceNormal(s.reference)[0] * d.nearest / 2, d.point[1] - referenceNormal(s.reference)[1] * d.nearest / 2, 0.05);
        if (mid) {
          const text = `${metres(Math.abs(d.nearest))} m`;
          ctx.font = '600 12px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          ctx.strokeText(text, mid.x, mid.y - 9);
          ctx.fillStyle = '#0b7285';
          ctx.fillText(text, mid.x, mid.y - 9);
        }
      }
    }
  }, []);

  const requestDraw = useCallback(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    const canvas = glCanvas.current;
    if (!canvas) return;
    try {
      // Ponowny montaż na tym samym płótnie (React Strict Mode w trybie deweloperskim) — ten sam renderer i kontekst.
      renderer.current = CANVAS_RENDERERS.get(canvas) ?? new SceneRenderer(canvas);
      CANVAS_RENDERERS.set(canvas, renderer.current);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Nie udało się uruchomić widoku 3D.');
    }
    const lost = (event: Event) => { event.preventDefault(); setFailed('Widok 3D przestał działać (karta graficzna) — odśwież stronę.'); };
    canvas.addEventListener('webglcontextlost', lost);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      // bez wyzerowania `requestDraw` uważałby, że klatka już czeka — widok zostawał czarny
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      const r = renderer.current;
      renderer.current = null;
      // zwolnienie karty graficznej dopiero, gdy płótno naprawdę zniknęło ze strony
      window.setTimeout(() => {
        if (canvas.isConnected) return;
        CANVAS_RENDERERS.delete(canvas);
        r?.dispose();
      }, 0);
    };
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ w: Math.max(200, entry.contentRect.width), h: Math.max(200, entry.contentRect.height) }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    for (const canvas of [glCanvas.current, overlay.current]) {
      if (!canvas) continue;
      canvas.width = Math.round(size.w * dpr);
      canvas.height = Math.round(size.h * dpr);
    }
    requestDraw();
  }, [size, requestDraw]);

  useEffect(() => {
    renderer.current?.setVenue(venue);
    requestDraw();
  }, [venue, requestDraw]);

  // Podłoga sali ze wzorem — obraz rysowany raz na rodzaj i kolor; ze zdjęcia (u407) — próbka z magazynu wizualizacji powtarzana
  // co jej wymiar na podłodze (do wczytania — podłoga jasna).
  const sample = floorSample(floor);
  const floorKey = JSON.stringify(sample
    ? { url: graphics[sample.image] ?? null, x: sample.tile.x, y: sample.tile.y }
    : floor ? { kind: floor.kind, color: floorColor(floor) } : null);
  useEffect(() => {
    const spec = JSON.parse(floorKey) as { url?: string | null; x?: number; y?: number; kind?: SceneFloor['kind']; color?: string } | null;
    renderer.current?.setFloor(spec?.kind ? floorPattern({ kind: spec.kind, color: spec.color }) : null);
    requestDraw();
    if (!spec?.url) return;
    let alive = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      if (!alive) return;
      renderer.current?.setFloor({ image, period: [spec.x ?? 1, spec.y ?? 1], upright: true });
      requestDraw();
    };
    image.src = spec.url;
    return () => { alive = false; };
  }, [floorKey, requestDraw]);

  // Strefy podłogi (u411): obszary „Podłoga” trybu „Sala” z nawierzchnią — wzór albo próbka ze zdjęcia (do wczytania — kolor).
  const zonesKey = JSON.stringify(shapes.filter((shape) => shape.op === 'floor').map((shape) => {
    const zone = shape.floor ?? FLOOR_ZONE_DEFAULT;
    const photo = floorSample(zone);
    return {
      ring: roomShapeRing(shape), kind: zone.kind, color: floorColor(zone),
      url: photo ? graphics[photo.image] ?? null : null, tile: photo ? [photo.tile.x, photo.tile.y] : null,
    };
  }));
  useEffect(() => {
    const specs = JSON.parse(zonesKey) as { ring: [number, number][]; kind: SceneFloor['kind']; color: string; url: string | null; tile: [number, number] | null }[];
    const images = new Map<number, HTMLImageElement>();
    let alive = true;
    const apply = () => {
      renderer.current?.setFloorZones(specs.map((spec, k) => {
        if (spec.tile) return { ring: spec.ring, image: images.get(k) ?? null, period: spec.tile, upright: true, color: spec.color };
        const pattern = floorPattern({ kind: spec.kind, color: spec.color });
        return { ring: spec.ring, image: pattern.image, period: [pattern.period, pattern.period], upright: false, color: spec.color };
      }));
      requestDraw();
    };
    apply();
    specs.forEach((spec, k) => {
      if (!spec.url) return;
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        if (!alive) return;
        images.set(k, image);
        apply();
      };
      image.src = spec.url;
    });
    return () => { alive = false; };
  }, [zonesKey, requestDraw]);

  // Grafiki na frontach ekranów, telewizorów i ścianek (tekstury wczytywane w tle — po wczytaniu widok od nowa).
  useEffect(() => {
    if (renderer.current) renderer.current.onTexture = requestDraw;
  }, [requestDraw]);
  // Wspólny obraz na kilka ekranów (u461): część obrazu na każdym ekranie zestawu.
  const spans = useMemo(() => screenSpans(items, entryOf), [items, entryOf]);
  useEffect(() => {
    const pictures: ScenePicture[] = [];
    for (const item of items) {
      if (hidden?.(item)) continue;
      // Nawierzchnia parkietu (u407): wzór albo próbka ze zdjęcia powtarzana na wierzchu płyty.
      const top = itemFloorTop(item);
      if (top) {
        const photo = floorSample(top.floor);
        const url = photo ? graphics[photo.image] : floorPatternUrl(top.floor);
        const [px, py] = photo ? [photo.tile.x, photo.tile.y] : [floorPeriod(top.floor.kind), floorPeriod(top.floor.kind)];
        if (url) {
          const [a, b, c, d] = top.corners.map(([x, y, z]) => toGl(x, y, z));
          pictures.push({
            url, corners: [a, b, c, d], width: top.length, height: top.width, repeat: [top.length / px, top.width / py], selected: selectedSet.has(item.id),
          });
        }
      }
      const path = itemGraphic(item);
      const url = path ? graphics[path] : null;
      const screen = url ? itemScreen(item, entryOf(item)) : null;
      if (!url || !screen) continue;
      const [a, b, c, d] = screen.corners.map(([x, y, z]) => toGl(x, y, z));
      // Wideo (u422) — `graphics` ma też adresy wideo (ścieżka `wideo/…mp4`); jasność ekranu LED i telewizora; wspólny obraz na kilka
      // ekranów (u461) — część obrazu na tym ekranie.
      const video = itemVideo(item);
      pictures.push({
        url, corners: [a, b, c, d], width: screen.width, height: screen.height, video: video ? graphics[video] ?? null : null,
        gain: screenGain(screenLevel(item)), span: spans.get(item.id) ?? null,
      });
    }
    renderer.current?.setPictures(pictures);
    requestDraw();
  }, [items, graphics, entryOf, requestDraw, hidden, selectedSet, spans]);

  const handles = useMemo(() => (editingRoom ? shapeHandles(plan ? null : room, shapes) : null), [editingRoom, plan, room, shapes]);

  // Predykcja ciśnienia (u451): mapa barw na wysokości uszu (siedzący — 1,2 m) nad salą albo powierzchniami predykcji.
  const spl = useMemo(() => {
    if (!layers.spl) return null;
    const shown = items.filter((i) => !hidden?.(i));
    const xs = shown.map((i) => i.x);
    const ys = shown.map((i) => i.y);
    const bounds: [number, number, number, number] = venue.bounds
      ?? (xs.length ? [Math.min(...xs) - 5, Math.min(...ys) - 5, Math.max(...xs) + 5, Math.max(...ys) + 5] : [-10, -10, 10, 10]);
    return splPrediction(shown, entryOf, bounds);
  }, [layers.spl, items, hidden, entryOf, venue.bounds]);
  useEffect(() => {
    if (!spl) {
      renderer.current?.setHeat(null);
      requestDraw();
      return;
    }
    const z = AUDIENCE_EAR_M.seated;
    const xa = spl.x0 - spl.step / 2;
    const ya = spl.y0 - spl.step / 2;
    const xb = spl.x0 + (spl.cols - 0.5) * spl.step;
    const yb = spl.y0 + (spl.rows - 0.5) * spl.step;
    renderer.current?.setHeat({
      pixels: splPixels(spl), width: spl.cols, height: spl.rows, opacity: SPL_MAP.opacity,
      corners: [toGl(xa, ya, z), toGl(xb, ya, z), toGl(xb, yb, z), toGl(xa, yb, z)],
    });
    requestDraw();
  }, [spl, requestDraw]);

  useEffect(() => subscribeMeyerCad(() => setMeyerCad(meyerCadVersion())), []);

  useEffect(() => {
    for (const item of items) {
      const rig = meyerRig(item, entryOf(item));
      if (rig) meyerMeshKinds(rig).forEach((kind) => void loadMeyerCad(kind));
      // Gotowe modele z plików CAD producentów: głośniki (ULTRA-X40, ART 932-A, SUB 8004-AS) i telewizor Sony (telewizor, inny sprzęt).
      const model = !rig && item.kind === 'speaker' ? libraryModel(entryOf(item))
        : item.kind === 'prop' || item.kind === 'tv' ? libraryModel(entryOf(item), 'prop') : null;
      if (model) void loadLibraryModel(model);
    }
  }, [items, entryOf]);

  // Światła urządzeń (u413): położenie, kierunek i snop do podłogi, sufitu albo ściany — tylko z włączonymi światłami.
  const lightsOn = light.on;
  const lights = useMemo(
    () => (lightsOn ? sceneLights(items.filter((item) => !hidden?.(item)), entryOf, ceiling, venue.segments, liveCells ?? null) : []),
    [lightsOn, items, hidden, entryOf, ceiling, venue.segments, liveCells],
  );
  // „Świeci X z Y urządzeń” — urządzenia, nie snopy (belka LED świeci z kilku odcinków, kula lustrzana odbija światło — u453).
  const lightStats = useMemo(() => {
    const fixtures = new Set(items.filter((item) => item.kind === 'fixture').map((item) => item.id));
    const own = lights.filter((l) => fixtures.has(l.itemId));
    return { all: new Set(own.map((l) => l.itemId)).size, lit: new Set(own.filter((l) => l.level > 0).map((l) => l.itemId)).size };
  }, [items, lights]);

  useEffect(() => {
    // W trybie „Sala” elementy aranżacji przygaszone (nie do zaznaczania). Światła: szkło urządzeń świeci barwą światła.
    const glowing = new Map(lights.map((l) => [l.itemId, l]));
    const solids: RenderSolid[] = items.filter((item) => !hidden?.(item)).flatMap((item) => {
      const dim = inRoom && !ROOM_KINDS.includes(item.kind);
      const lit = glowing.get(item.id);
      // Schody (u458): obicie jak scena, przy której stoją.
      const cover = item.kind === 'stairs' ? stairsCoverOf(item, items, entryOf(item)) : null;
      return sceneItemSolids(item, entryOf(item), ceiling, standSupport(item, items), cover, standPlate(item, items)).map((solid) => {
        // Szkło świeci pełną jasnością, odbłyśnik lampy retro — połową (`FIXTURE_GLOW`, u414).
        const share = lit && solid.mesh ? FIXTURE_GLOW.get(solid.color) : undefined;
        const glass = share !== undefined;
        // na żywo: szkło / korpus z własnym kolorem (aura Portmana)
        const glassLook = lit?.glass ?? lit;
        const base = glass && lit && glassLook ? { ...solid, color: glowColor({ color: glassLook.color, level: glassLook.level * share }) } : solid;
        // Płomienie świec na stołach (u473) świecą (sam kolor, bez cieniowania) — jak na Macu.
        const flame = !dim && !!solid.mesh && solid.mesh.key.endsWith(':flame');
        return {
          solid: dim ? { ...base, opacity: base.opacity * 0.3 } : base, selected: selectedSet.has(item.id),
          glow: (glass && !dim && !!lit && (lit.glass ?? lit).level > 0) || flame,
        };
      });
    });
    if (handles) solids.push(...[...handles.vertices, ...handles.edges, ...handles.centers, ...handles.corners].map((solid) => ({ solid, selected: false })));
    // Źródła prądu: słupki (230 V — niebieskie, 400 V — czerwone), nie do zaznaczania.
    for (const point of placedPower) {
      solids.push({ solid: {
        shape: point.voltage === 230 ? 'cylinder' : 'box', center: [point.at!.x, point.at!.y, 0.3], size: [0.3, 0.3, 0.6], yaw: point.at!.rotation, pitch: 0,
        color: point.voltage === 230 ? '#1c7ed6' : '#e03131', opacity: 1,
      }, selected: false });
    }
    renderer.current?.setSolids(solids);
    requestDraw();
  }, [items, selectedSet, entryOf, requestDraw, ceiling, handles, inRoom, placedPower, meyerCad, hidden, lights]);

  useEffect(() => {
    if (renderer.current) renderer.current.showWalls = walls;
    requestDraw();
  }, [walls, requestDraw]);

  useEffect(() => {
    if (renderer.current) renderer.current.showPartitions = partitions;
    requestDraw();
  }, [partitions, requestDraw]);

  useEffect(() => {
    // Własne gobo (u423) — obraz z magazynu wizualizacji (`graphics`: ścieżka → adres).
    renderer.current?.setLights(lightsOn ? lights : null, { ambient: light.ambient, haze: light.haze }, (path) => graphics[path] ?? null);
    requestDraw();
  }, [lights, lightsOn, light.ambient, light.haze, requestDraw, graphics]);

  // Widok „Gość”: chód klawiszami (W/S, strzałki ↑/↓ — przód i tył, A/D — w bok, ←/→ — obrót, Q/E — niżej i wyżej), klatka po klatce.
  const walkTick = useCallback((now: number) => {
    const keys = walkKeys.current;
    if (!keys.size || state.current.mode !== 'walk') { walkFrame.current = null; return; }
    const dt = Math.min(0.1, Math.max(0, (now - walkTime.current) / 1000));
    walkTime.current = now;
    const w = camera.current.walk;
    const has = (...names: string[]) => (names.some((n) => keys.has(n)) ? 1 : 0);
    const forward = has('w', 'arrowup') - has('s', 'arrowdown');
    const side = has('a') - has('d');
    w.heading = normalizeDegrees(w.heading + (has('arrowleft') - has('arrowright')) * TURN_SPEED * dt);
    const h = rad(w.heading);
    const step = (running.current ? RUN_SPEED : WALK_SPEED) * dt;
    w.x += (Math.cos(h) * forward - Math.sin(h) * side) * step;
    w.y += (Math.sin(h) * forward + Math.cos(h) * side) * step;
    // Q / E (u447) — niżej / wyżej, aż do podłogi.
    w.eye = Math.min(EYE_RANGE.max, Math.max(EYE_RANGE.min, w.eye + (has('e') - has('q')) * EYE_RANGE.speed * dt));
    requestDraw();
    walkFrame.current = requestAnimationFrame(walkTick);
  }, [requestDraw]);
  useEffect(() => () => { if (walkFrame.current !== null) cancelAnimationFrame(walkFrame.current); }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    running.current = event.shiftKey;
    const key = event.key.toLowerCase();
    // Zaznaczona linia odniesienia (u541): Esc — odznacz, Delete / Backspace — usuń, ↑ ↓ — przesuń równolegle o 5 cm (Shift — 1 cm).
    if (lineSelected && referenceProp && state.current.mode !== 'walk') {
      if (key === 'escape') { event.preventDefault(); event.stopPropagation(); onReferenceSelect?.(false); return; }
      if (!readOnly && onReferenceChange && (key === 'delete' || key === 'backspace')) {
        event.preventDefault(); event.stopPropagation(); onReferenceChange(null, true); onReferenceSelect?.(false); return;
      }
      if (!readOnly && onReferenceChange && (key === 'arrowup' || key === 'arrowdown')) {
        event.preventDefault(); event.stopPropagation();
        const step = event.shiftKey ? 0.01 : 0.05;
        onReferenceChange(referenceShifted(referenceProp, key === 'arrowup' ? step : -step), true);
        return;
      }
    }
    if (state.current.mode !== 'walk' || !WALK_KEYS.has(key) || event.metaKey || event.ctrlKey || event.altKey) return;
    // Klawisze chodu nie przesuwają zaznaczonych elementów (skróty edytora) i nie przewijają strony.
    event.preventDefault();
    event.stopPropagation();
    walkKeys.current.add(key);
    if (walkFrame.current === null) {
      walkTime.current = performance.now();
      walkFrame.current = requestAnimationFrame(walkTick);
    }
  };
  const onKeyUp = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    running.current = event.shiftKey;
    walkKeys.current.delete(event.key.toLowerCase());
  };
  /** Krok w widoku „Gość” w kierunku patrzenia (po podłodze) o `metres`. */
  const walkStep = (metres: number) => {
    const w = camera.current.walk;
    w.x += Math.cos(rad(w.heading)) * metres;
    w.y += Math.sin(rad(w.heading)) * metres;
    requestDraw();
  };

  // Warstwy pomocnicze: oś symetrii, pierścienie przejść, pokrycie głośników.
  useEffect(() => {
    const groups: { color: string; alpha?: number; data: Float32Array }[] = [];
    const xs = items.map((i) => i.x);
    const ys = items.map((i) => i.y);
    const bounds: [number, number, number, number] = venue.bounds
      ?? (xs.length ? [Math.min(...xs) - 5, Math.min(...ys) - 5, Math.max(...xs) + 5, Math.max(...ys) + 5] : [-10, -10, 10, 10]);
    if (layers.axis) {
      const seg = axisSegment(axis, bounds);
      if (seg.length) groups.push({ color: '#d6336c', alpha: 0.85, data: segmentData([seg[0], seg[1], 0.02, seg[2], seg[3], 0.02]) });
    }
    let found = 0;
    // Zaznaczony stół, bufet albo blok krzeseł pokazuje swój pierścień także bez warstwy „Przejścia”.
    const ringOf = !layers.rings && selectedId && items.some((i) => i.id === selectedId && RING_KINDS.includes(i.kind)) ? selectedId : null;
    if (layers.rings || ringOf) {
      const result = clearanceCheck(items, entryOf, passage, wallLines);
      if (layers.rings) found = result.conflicts;
      for (const conflict of [false, true]) {
        const flat: number[] = [];
        for (const ring of result.rings.filter((r) => r.conflict === conflict && (!ringOf || r.id === ringOf))) {
          ring.points.forEach(([x, y], k) => {
            const [nx, ny] = ring.points[(k + 1) % ring.points.length];
            flat.push(x, y, 0.015, nx, ny, 0.015);
          });
        }
        groups.push({ color: conflict ? '#e03131' : '#2f9e44', alpha: 0.9, data: segmentData(flat) });
      }
    }
    if (layers.coverage) {
      const standing = standingAreas(items);
      const reach = Math.min(80, Math.max(20, Math.hypot(bounds[2] - bounds[0], bounds[3] - bounds[1])));
      const aim: number[] = [];
      const edges: number[] = [];
      const marks: number[] = [];
      for (const item of items) {
        const cover = speakerCoverage(item, entryOf(item), standing, reach);
        if (!cover) continue;
        for (const ray of cover.rays) {
          (ray.aim ? aim : edges).push(...ray.from, ...ray.to);
          if (ray.aim && ray.hit) {
            const [x, y, z] = ray.to;
            marks.push(x - 0.25, y, z, x + 0.25, y, z, x, y - 0.25, z, x, y + 0.25, z);
          }
        }
        if (cover.footprint) cover.footprint.forEach((pt, k) => marks.push(...pt, ...cover.footprint![(k + 1) % cover.footprint!.length]));
      }
      groups.push({ color: '#e8590c', alpha: 0.95, data: segmentData(aim) });
      groups.push({ color: '#e8590c', alpha: 0.45, data: segmentData(edges) });
      groups.push({ color: '#c92a2a', alpha: 0.9, data: segmentData(marks) });
    }
    // Tryb „Sala”: obrysy obszarów dodanych (zielone), odjętych (czerwone), części wspólnych (niebieskie) i stref podłogi (złote).
    if (inRoom && shapes.length) {
      for (const op of ['add', 'cut', 'intersect', 'floor'] as const) {
        const flat: number[] = [];
        for (const shape of shapes.filter((s) => s.op === op)) {
          const ring = roomShapeRing(shape);
          ring.forEach(([x, y], k) => {
            const [nx, ny] = ring[(k + 1) % ring.length];
            flat.push(x, y, 0.02, nx, ny, 0.02);
          });
        }
        if (flat.length) groups.push({ color: ROOM_SHAPE_COLORS[op], alpha: 0.95, data: segmentData(flat) });
      }
    }
    if (layers.power && powerLinks.length) {
      const flat: number[] = [];
      for (let k = 0; k + 3 < powerLinks.length; k += 4) flat.push(powerLinks[k], powerLinks[k + 1], 0.03, powerLinks[k + 2], powerLinks[k + 3], 0.03);
      groups.push({ color: '#f59f00', alpha: 0.8, data: segmentData(flat) });
    }
    // Linia odniesienia (przedłużona na całą salę) i wymiar od niej do najbliższego punktu zaznaczonego elementu.
    if (reference) {
      const seg = referenceSegment(reference, bounds);
      if (seg) groups.push({ color: '#0b7285', alpha: 0.95, data: segmentData([seg[0], seg[1], 0.025, seg[2], seg[3], 0.025]) });
      // Widoczna linia (u541): pas między końcami (kilka równoległych kresek co 1 cm), strzałka w stronę sali; zaznaczona — złota
      // z uchwytami końców (okręgi).
      const color = lineSelected ? '#d3bb73' : '#0b7285';
      const [nx, ny] = referenceNormal(reference);
      const band: number[] = [];
      const half = lineSelected ? 4 : 3;
      for (let k = -half; k <= half; k++) {
        const o = k * 0.01;
        band.push(reference.x1 + nx * o, reference.y1 + ny * o, 0.03, reference.x2 + nx * o, reference.y2 + ny * o, 0.03);
      }
      const mx = (reference.x1 + reference.x2) / 2;
      const my = (reference.y1 + reference.y2) / 2;
      const len = referenceLength(reference) || 1;
      const ux = ((reference.x2 - reference.x1) / len) * 0.12;
      const uy = ((reference.y2 - reference.y1) / len) * 0.12;
      const tip: [number, number] = [mx + nx * 0.45, my + ny * 0.45];
      const base: [number, number] = [mx + nx * 0.15, my + ny * 0.15];
      band.push(base[0] - ux, base[1] - uy, 0.035, tip[0], tip[1], 0.035, base[0] + ux, base[1] + uy, 0.035, tip[0], tip[1], 0.035, mx, my, 0.035, tip[0], tip[1], 0.035);
      if (lineSelected) {
        for (const [cx, cy] of [[reference.x1, reference.y1], [reference.x2, reference.y2]]) {
          for (const r of [0.12, 0.1]) {
            for (let k = 0; k < 24; k++) {
              const a0 = (k / 24) * Math.PI * 2;
              const a1 = ((k + 1) / 24) * Math.PI * 2;
              band.push(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, 0.035, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, 0.035);
            }
          }
        }
      }
      groups.push({ color, alpha: 1, data: segmentData(band) });
      const selected = selectedId ? items.find((i) => i.id === selectedId) : null;
      if (selected) {
        const d = itemReferenceDistance(selected, entryOf(selected), reference);
        const [nx, ny] = referenceNormal(reference);
        const [px, py] = d.point;
        const fx = px - nx * d.nearest;
        const fy = py - ny * d.nearest;
        // Strzałka wymiaru: od linii do elementu, z kreskami na końcach.
        const ux = -ny * 0.15;
        const uy = nx * 0.15;
        groups.push({ color: '#0b7285', alpha: 1, data: segmentData([
          fx, fy, 0.05, px, py, 0.05,
          fx - ux, fy - uy, 0.05, fx + ux, fy + uy, 0.05,
          px - ux, py - uy, 0.05, px + ux, py + uy, 0.05,
        ]) });
      }
    }
    setConflicts(found);
    renderer.current?.setOverlay(groups);
    requestDraw();
  }, [items, layers, axis, passage, wallLines, entryOf, venue, requestDraw, powerLinks, selectedId, inRoom, shapes, reference, lineSelected]);

  // MARK: Widok

  const bounds = useCallback((): [number, number, number, number] => {
    const s = state.current;
    if (s.venue.bounds) return s.venue.bounds;
    if (!s.plan && room) return roomBounds(room, liveShapes.current);
    if (!s.items.length) return [-10, -10, 10, 10];
    const xs = s.items.map((i) => i.x);
    const ys = s.items.map((i) => i.y);
    return [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3];
  }, [room]);

  const fit = useCallback((target: SceneViewMode = state.current.mode) => {
    const s = state.current;
    const [x0, y0, x1, y1] = bounds();
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const aspect = s.size.w / Math.max(1, s.size.h);
    const cam = camera.current;
    if (target === 'walk') {
      // Gość na osi sceny w stronę widowni (ok. 2/3 drogi do ściany, 3–15 m od sceny), twarzą do sceny; bez sceny — z boku sali.
      const stage = s.items.find((item) => item.kind === 'stage');
      if (stage) {
        const a = rad(s.audience);
        const dir = [Math.cos(a), Math.sin(a)];
        const exits = [[x0, x1], [y0, y1]].flatMap(([lo, hi], k) => (Math.abs(dir[k]) < 1e-6 ? []
          : [((dir[k] > 0 ? hi : lo) - (k === 0 ? stage.x : stage.y)) / dir[k]]));
        const reach = exits.length ? Math.min(...exits) : 10;
        const d = Math.min(15, Math.max(3, reach > 0 ? reach * 0.66 : 8));
        cam.walk = { x: stage.x + dir[0] * d, y: stage.y + dir[1] * d, heading: normalizeDegrees(s.audience + 180), pitch: 0, eye: EYE_HEIGHT };
      } else {
        cam.walk = { x: x0 + (x1 - x0) * 0.15, y: cy, heading: 0, pitch: 0, eye: EYE_HEIGHT };
      }
    } else if (target === 'perspective') {
      cam.target = [cx, cy, 0];
      cam.distance = Math.max(x1 - x0, y1 - y0) * 1.05 + 4;
      cam.azimuth = s.audience - 35;
      cam.elevation = 38;
    } else if (target === 'top') {
      cam.target = [cx, cy, 0];
      cam.span = Math.max(y1 - y0, (x1 - x0) / aspect) / 2 * 1.08 + 0.5;
    } else {
      const a = rad(sideAngle(target, s.audience));
      const lateral = [-Math.sin(a), Math.cos(a)];
      const along = [x0, x1].flatMap((x) => [y0, y1].map((y) => x * lateral[0] + y * lateral[1]));
      const width = Math.max(...along) - Math.min(...along);
      cam.target = [cx, cy, ceiling / 2];
      cam.span = Math.max(ceiling / 2 + 0.6, (width / 2 / aspect) * 1.08);
    }
    requestDraw();
  }, [bounds, ceiling, requestDraw]);

  /**
   * Elementy w kadrze (u431): środek widoku na ich bryłach, kadr na ich rozmiar (3D — kierunek patrzenia bez zmian, najbliżej 4 m);
   * w widoku „Gość” — obrót w ich stronę.
   */
  const focus = useCallback((ids: string[]) => {
    const s = state.current;
    const chosen = new Set(ids);
    let x0 = Infinity;
    let y0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (const item of s.items) {
      if (!chosen.has(item.id)) continue;
      const cover = item.kind === 'stairs' ? stairsCoverOf(item, s.items, entryOf(item)) : null;
      for (const solid of sceneItemSolids(item, entryOf(item), ceiling, standSupport(item, s.items), cover, standPlate(item, s.items))) {
        const r = Math.hypot(solid.size[0], solid.size[1]) / 2;
        x0 = Math.min(x0, solid.center[0] - r);
        x1 = Math.max(x1, solid.center[0] + r);
        y0 = Math.min(y0, solid.center[1] - r);
        y1 = Math.max(y1, solid.center[1] + r);
        z0 = Math.min(z0, solid.center[2] - solid.size[2] / 2);
        z1 = Math.max(z1, solid.center[2] + solid.size[2] / 2);
      }
    }
    if (!Number.isFinite(x0) || !Number.isFinite(z0)) return;
    const cam = camera.current;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const cz = (z0 + z1) / 2;
    const extent = Math.max(x1 - x0, y1 - y0, z1 - z0, 1);
    if (s.mode === 'walk') {
      cam.walk.heading = normalizeDegrees((Math.atan2(cy - cam.walk.y, cx - cam.walk.x) * 180) / Math.PI);
    } else if (s.mode === 'perspective') {
      cam.target = [cx, cy, Math.max(0, cz)];
      cam.distance = Math.max(4, extent * 1.8 + 2);
    } else if (s.mode === 'top') {
      cam.target = [cx, cy, 0];
      cam.span = Math.max(2, extent * 0.8 + 1);
    } else {
      cam.target = [cx, cy, cz];
      cam.span = Math.max(1.5, extent * 0.8 + 0.5);
    }
    requestDraw();
  }, [ceiling, entryOf, requestDraw]);

  const boundsKey = venue.bounds ? venue.bounds.join(',') : '';
  useEffect(() => {
    if (failed || size.w <= 200 || fitted.current === boundsKey) return;
    const first = fitted.current === null;
    fitted.current = boundsKey;
    // W trybie „Sala” kadr zostaje — przeciągany narożnik albo rysowany obszar nie „ucieka” spod kursora.
    if (inRoom && !first) return;
    fit();
  }, [fit, failed, size.w, boundsKey, inRoom]);

  useEffect(() => {
    viewRef.current = { center: () => ({ x: camera.current.target[0], y: camera.current.target[1] }), fit: () => fit(), focus };
  }, [fit, focus, viewRef]);

  const switchMode = (next: SceneViewMode) => {
    setMode(next);
    if (!viewer) {
      try { window.localStorage.setItem(VIEW_KEY, next); } catch { /* bez pamięci widoku */ }
    }
    state.current = { ...state.current, mode: next };
    fit(next);
  };

  // MARK: Wskaźnik

  const ray = (clientX: number, clientY: number) => {
    const canvas = glCanvas.current!;
    const rect = canvas.getBoundingClientRect();
    const s = state.current;
    const { viewProj } = cameraMatrices(s.mode, camera.current, s.audience, s.size.w, s.size.h);
    const inv = invert(viewProj);
    if (!inv) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const near = project(inv, [nx, ny, -1]);
    const far = project(inv, [nx, ny, 1]);
    const origin: Vec3 = [near[0], near[1], near[2]];
    const d: Vec3 = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return { origin, dir: [d[0] / l, d[1] / l, d[2] / l] as Vec3 };
  };

  /** Punkt promienia na płaszczyźnie (układ rzutu). */
  const onPlane = (clientX: number, clientY: number, point: Vec3, normal: Vec3): Vec3 | null => {
    const r = ray(clientX, clientY);
    if (!r) return null;
    const o = fromGl(r.origin);
    const d = fromGl(r.dir);
    const denom = d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2];
    if (Math.abs(denom) < 1e-9) return null;
    const t = ((point[0] - o[0]) * normal[0] + (point[1] - o[1]) * normal[1] + (point[2] - o[2]) * normal[2]) / denom;
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  };

  /** Cele przyciągania obszarów: narożniki sal bazowych, ściany z rzutu, krawędzie i środki innych obszarów. */
  const snapTargets = (except: string | null) => roomSnapTargets(baseRings, plan ? lines?.linie.sciany ?? [] : [], liveShapes.current, except);

  /**
   * Tryb „Sala”: narożnik obszaru (rozmiar), środek obszaru (przeciąganie, Alt — usuń obszar), narożnik sali bez rzutu
   * (przeciąganie, Alt — usuń) albo środek ściany (nowy narożnik).
   */
  const shapeDown = (event: ReactPointerEvent<HTMLCanvasElement>): boolean => {
    if (!handles || event.button !== 0) return false;
    const r = ray(event.clientX, event.clientY);
    if (!r) return false;
    const nearest = (list: SceneSolid[]) => list.reduce<{ index: number; t: number } | null>((best, solid, index) => {
      const t = raySolid(r.origin, r.dir, solid);
      return t !== null && (!best || t < best.t) ? { index, t } : best;
    }, null);
    const list = liveShapes.current;
    const corner = nearest(handles.corners);
    if (corner && list[corner.index]) {
      drag.current = { mode: 'shapeSize', index: corner.index, moved: false, targets: snapTargets(list[corner.index].id) };
      return true;
    }
    const center = nearest(handles.centers);
    if (center && list[center.index]) {
      if (event.altKey) {
        onShapesChange(list.filter((_, i) => i !== center.index), true);
        drag.current = null;
        return true;
      }
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      const shape = list[center.index];
      drag.current = {
        mode: 'shape', index: center.index, offset: p ? [shape.x - p[0], shape.y - p[1]] : [0, 0], moved: false, targets: snapTargets(shape.id),
      };
      return true;
    }
    const current = liveRoom.current;
    if (plan || !current) return false;
    const { outline, arcs } = roomOutline(current);
    const vertex = nearest(handles.vertices);
    if (vertex) {
      if (event.altKey) {
        if (outline.length > 3) {
          onRoomChange({ ...current, outline: outline.filter((_, i) => i !== vertex.index), arcs: arcs.filter((_, i) => i !== vertex.index) }, true);
        }
        drag.current = null;
        return true;
      }
      drag.current = { mode: 'vertex', index: vertex.index, moved: false };
      return true;
    }
    const edge = nearest(handles.edges);
    if (edge && outline.length < ROOM_MAX_VERTICES) {
      const a = outline[edge.index];
      const b = outline[(edge.index + 1) % outline.length];
      const mid: [number, number] = [snap((a[0] + b[0]) / 2, 0.05), snap((a[1] + b[1]) / 2, 0.05)];
      const next = [...outline.slice(0, edge.index + 1), mid, ...outline.slice(edge.index + 1)];
      const nextArcs = [...arcs.slice(0, edge.index), 0, 0, ...arcs.slice(edge.index + 1)];
      onRoomChange({ ...current, outline: next, arcs: nextArcs }, false);
      drag.current = { mode: 'vertex', index: edge.index + 1, moved: true };
      return true;
    }
    return false;
  };

  /** Przybliżenie o czynnik (kółko, gest dwoma palcami): w 3D — odległość kamery, w rzutach — zakres widoku. */
  const zoomBy = (factor: number) => {
    const cam = camera.current;
    if (state.current.mode === 'walk') { walkStep(Math.max(-1, Math.min(1, (1 - factor) * 6))); return; }
    if (state.current.mode === 'perspective') perspectiveZoom(cam, factor, null);
    else cam.span = Math.min(1000, Math.max(0.5, cam.span * factor));
    requestDraw();
  };
  /** Dotyk: palce na widoku; dwa palce — przybliżanie (odległość między palcami), bez obracania i zaznaczania. */
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const touchSpread = () => {
    const [a, b] = [...touches.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    setLink(null);
    lockedTouch.current = null;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    // Widok „Gość”: fokus na widoku — klawisze chodu działają po kliknięciu w scenę.
    if (state.current.mode === 'walk') event.currentTarget.focus({ preventScroll: true });
    if (event.pointerType === 'touch') {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.current.size === 2) {
        drag.current = null;
        pinch.current = touchSpread();
        return;
      }
      if (touches.current.size > 2) return;
    }
    if (picking && event.button === 0) {
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      if (p) onPick({ x: snap(p[0], 0.05), y: snap(p[1], 0.05) });
      drag.current = null;
      return;
    }
    // Linia odniesienia (u541): zaznaczona — przed elementami (uchwyty końców i sama linia); kliknięcie obok ją odznacza.
    if (event.button === 0 && lineSelected) {
      const hit = hitReference(event.clientX, event.clientY);
      if (hit !== null) { referenceDown(hit, event.clientX, event.clientY); return; }
      onReferenceSelect?.(false);
    }
    if (editingRoom) {
      if (shapeDown(event)) return;
      // Rysowanie obszaru: przeciągnięcie po podłodze od punktu (z przyciąganiem do ścian, narożników i obszarów).
      if (drawTool && event.button === 0) {
        const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
        if (p) {
          const targets = snapTargets(null);
          const start = snapRoomPoint(p[0], p[1], targets, 0.05);
          drag.current = { mode: 'draw', start: [start.x, start.y], kind: drawTool.kind, op: drawTool.op, id: newShapeId(), moved: false, targets };
          return;
        }
      }
    }
    const r = viewer ? null : ray(event.clientX, event.clientY);
    const hit = r && event.button === 0 ? pickItem(r.origin, r.dir, live.current.filter(hittable), entryOf, ceiling) : null;
    const s = state.current;
    // Niezaznaczona linia pod kursorem, bez elementu — zaznacza ją (i od razu można ją przeciągnąć).
    if (!hit && event.button === 0 && !viewer && !editingRoom) {
      const lineHit = hitReference(event.clientX, event.clientY);
      if (lineHit !== null) { referenceDown(lineHit, event.clientX, event.clientY); return; }
    }
    if (hit) {
      // Skrzynia stosu głośników pod kursorem (u437) — jej wiersz w panelu elementu.
      const cabinet = cabinetOf(hit);
      if (cabinet !== null) onCabinet?.(hit.id, cabinet);
      const chosen = s.selectedSet;
      const mod = event.metaKey || event.ctrlKey;
      // Zablokowane (u461) wśród przesuwanych — przeciąganie obraca widok jak tło (bez przesunięcia i obrotu elementów).
      const lockedIn = (ids: Set<string>) => live.current.filter((i) => i.locked && ids.has(i.id)).map((i) => i.id);
      // ⌘ / Ctrl / Shift + kliknięcie: dodaje albo odejmuje element (całą najwyższą grupę); ⌘ + przeciągnięcie zaznaczonego obraca.
      if (mod || event.shiftKey) {
        if (mod && chosen.has(hit.id) && !readOnly && lockedIn(chosen).length) {
          onLocked?.(lockedIn(chosen));
          drag.current = null;
          return;
        }
        if (mod && chosen.has(hit.id) && !readOnly) {
          const others = live.current.filter((i) => chosen.has(i.id));
          let group: Extract<Drag, { mode: 'rotate' }>['group'] = null;
          const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
          if (others.length > 1 && p) {
            const xs = others.map((i) => i.x);
            const ys = others.map((i) => i.y);
            const center: [number, number] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
            group = {
              center, start: (Math.atan2(p[1] - center[1], p[0] - center[0]) * 180) / Math.PI,
              origins: others.map((i) => ({ id: i.id, x: i.x, y: i.y, rotation: i.rotation })),
            };
          }
          drag.current = { mode: 'rotate', id: hit.id, moved: false, toggle: true, group };
          return;
        }
        toggleUnit(hit.id);
        drag.current = null;
        return;
      }
      // Option / Alt + przeciągnięcie (u428): kopia — także niezaznaczonego elementu (zaznacza go i od razu przeciąga kopię).
      const copying = event.altKey && !readOnly && !inRoom && !!onDragCopy;
      let picked = chosen;
      if (copying && !chosen.has(hit.id)) {
        const unit = clickSelection(live.current, hit.id);
        onSelect(unit);
        picked = new Set(unit);
      }
      // Niezaznaczony element (u431): kliknięcie zaznacza, przeciągnięcie obraca widok jak tło — przesuwa się dopiero zaznaczony
      // element (bez przypadkowych przesunięć, a widok obraca się także nad parkietem, sceną czy stołami); tak samo zablokowany
      // (u461 — kopia Option / Alt + przeciągnięciem jest dozwolona: kopia nie jest zablokowana).
      const blocked = picked.has(hit.id) && !readOnly && !copying ? lockedIn(picked) : [];
      if (blocked.length) lockedTouch.current = blocked;
      if (!picked.has(hit.id) || readOnly || blocked.length) {
        const pan = s.mode !== 'walk' && (s.mode !== 'perspective' || event.shiftKey);
        drag.current = {
          mode: pan ? 'pan' : 'orbit', x: event.clientX, y: event.clientY, moved: false, button: event.button, travel: 0, pick: hit.id,
          pivot: pan ? null : pivotAt(event.clientX, event.clientY, hit.point),
        };
        return;
      }
      const item = live.current.find((i) => i.id === hit.id)!;
      const at = fromGl(hit.point);
      const horizontal = s.mode === 'perspective' || s.mode === 'top' || s.mode === 'walk';
      const a = rad(sideAngle(s.mode, s.audience));
      const normal: Vec3 = horizontal ? [0, 0, 1] : [Math.cos(a), Math.sin(a), 0];
      const stackable = horizontal && STACKABLE_KINDS.includes(item.kind)
        && Math.abs(item.z - surfaceTop(item.x, item.y, live.current, item.id)) < 0.01;
      const others = live.current.filter((i) => i.id !== item.id && picked.has(i.id))
        .map((i) => ({ id: i.id, origin: [i.x, i.y, i.z] as Vec3, lockZ: horizontal || LOCKED_Z.has(i.kind) }));
      const alone = others.length === 0;
      drag.current = {
        mode: 'move', id: item.id, point: at, normal, start: at, origin: [item.x, item.y, item.z],
        lockZ: horizontal || LOCKED_Z.has(item.kind), moved: false, stack: alone && stackable, wall: alone && horizontal && WALL_KINDS.includes(item.kind),
        others, copy: copying ? { pending: true } : null,
      };
      return;
    }
    // Widok „Gość”: przeciągnięcie (każdym przyciskiem) — rozglądanie się; 3D — obrót lewym albo prawym przyciskiem wokół wskazanego
    // punktu (u436; Shift albo środkowy — przesuwanie); rzuty — przesuwanie.
    const pan = s.mode !== 'walk' && (s.mode !== 'perspective' || event.button === 1 || event.shiftKey);
    let pivot: Vec3 | null = null;
    if (!pan && s.mode === 'perspective') {
      // Punkt obrotu: widoczny element pod kursorem (prawy przycisk i podgląd dla klienta nie zaznaczają) albo podłoga.
      const look = r ?? ray(event.clientX, event.clientY);
      const under = look ? pickItem(look.origin, look.dir, live.current.filter((i) => hittable(i) && !hidden?.(i)), entryOf, ceiling) : null;
      pivot = pivotAt(event.clientX, event.clientY, under?.point ?? null);
    }
    drag.current = { mode: pan ? 'pan' : 'orbit', x: event.clientX, y: event.clientY, moved: false, button: event.button, travel: 0, pick: null, pivot };
  };

  /** Linia odniesienia pod kursorem (u541): 1 / 2 — koniec (tylko zaznaczonej), 0 — linia; tolerancja ok. 10 px widoku. */
  const hitReference = (clientX: number, clientY: number): 0 | 1 | 2 | null => {
    if (!reference || viewer || state.current.mode === 'walk') return null;
    const at = onPlane(clientX, clientY, [0, 0, 0], [0, 0, 1]);
    const near = onPlane(clientX + 10, clientY, [0, 0, 0], [0, 0, 1]);
    if (!at || !near) return null;
    const tolerance = Math.max(0.08, Math.hypot(near[0] - at[0], near[1] - at[1]));
    if (lineSelected) {
      if (Math.hypot(at[0] - reference.x1, at[1] - reference.y1) <= tolerance + 0.12) return 1;
      if (Math.hypot(at[0] - reference.x2, at[1] - reference.y2) <= tolerance + 0.12) return 2;
    }
    return referenceSegmentDistance(reference, at[0], at[1]).distance <= tolerance + 0.045 ? 0 : null;
  };
  /** Naciśnięcie na linii odniesienia (u541): zaznacza ją; bez prawa zmian — tylko zaznaczenie. */
  const referenceDown = (hit: 0 | 1 | 2, clientX: number, clientY: number) => {
    onReferenceSelect?.(true);
    onSelect([]);
    const at = onPlane(clientX, clientY, [0, 0, 0], [0, 0, 1]);
    if (readOnly || !onReferenceChange || !reference) { drag.current = null; return; }
    drag.current = hit === 0
      ? (at ? { mode: 'reference', start: reference, from: [at[0], at[1]], moved: false } : null)
      : { mode: 'referenceEnd', end: hit, moved: false };
  };

  /**
   * Punkt obrotu widoku 3D (u436): trafiony element (punkt GL) albo podłoga pod kursorem; patrząc ponad podłogę albo daleko
   * za salę (przy horyzoncie) — `null`, obrót wokół środka widoku.
   */
  const pivotAt = (clientX: number, clientY: number, hitPoint: Vec3 | null): Vec3 | null => {
    if (state.current.mode !== 'perspective') return null;
    if (hitPoint) return fromGl(hitPoint);
    const p = onPlane(clientX, clientY, [0, 0, 0], [0, 0, 1]);
    if (!p) return null;
    const cam = camera.current;
    const eye = [
      cam.target[0] + cam.distance * Math.cos(rad(cam.elevation)) * Math.cos(rad(cam.azimuth)),
      cam.target[1] + cam.distance * Math.cos(rad(cam.elevation)) * Math.sin(rad(cam.azimuth)),
    ];
    return Math.hypot(p[0] - eye[0], p[1] - eye[1]) > Math.max(60, cam.distance * 4) ? null : p;
  };

  /** Skrzynia stosu głośników (od góry) w punkcie trafienia (u437); `null` — nie głośnik albo grono LINA. */
  const cabinetOf = (hit: { id: string; point: Vec3 } | null): number | null => {
    if (!hit) return null;
    const item = live.current.find((i) => i.id === hit.id);
    return item && item.kind === 'speaker' ? speakerCabinetAt(item, entryOf(item), fromGl(hit.point)) : null;
  };

  /** Dodanie albo odjęcie elementu (całej najwyższej grupy) od zaznaczenia. */
  const toggleUnit = (id: string) => {
    const unit = clickSelection(live.current, id);
    const chosen = state.current.selectedSet;
    if (unit.every((u) => chosen.has(u))) onSelect([...chosen].filter((u) => !unit.includes(u)));
    else onSelect([...chosen, ...unit.filter((u) => !chosen.has(u))]);
  };

  /** Dwuklik: sam element (także w grupie); w widoku „Gość” dwuklik w podłogę — przejście w to miejsce. */
  const onDoubleClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    if (picking || (editingRoom && drawTool)) return;
    const r = viewer ? null : ray(event.clientX, event.clientY);
    const hit = r ? pickItem(r.origin, r.dir, live.current.filter(hittable), entryOf, ceiling) : null;
    if (hit) { onSelect([hit.id]); return; }
    if (state.current.mode !== 'walk') return;
    const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
    if (!p) return;
    const w = camera.current.walk;
    // Najdalej 60 m (punkt przy horyzoncie).
    const dx = p[0] - w.x;
    const dy = p[1] - w.y;
    const k = Math.min(1, 60 / Math.max(1e-6, Math.hypot(dx, dy)));
    w.x += dx * k;
    w.y += dy * k;
    requestDraw();
  };

  /** Położenie kursora w metrach (rzut: X, Y i odległość od osi; przód i bok: w poprzek i wysokość). */
  const showReadout = (clientX: number, clientY: number) => {
    const el = readout.current;
    if (!el) return;
    const s = state.current;
    if (s.mode === 'front' || s.mode === 'side') {
      const a = rad(sideAngle(s.mode, s.audience));
      const p = onPlane(clientX, clientY, camera.current.target, [Math.cos(a), Math.sin(a), 0]);
      if (!p) { el.textContent = ''; return; }
      const c = axisCoords(s.axis, p[0], p[1]);
      el.textContent = s.mode === 'front'
        ? `od osi ${metres(Math.abs(c.across))} m ${c.across >= 0 ? 'w lewo' : 'w prawo'} · wysokość ${metres(p[2])} m`
        : `od sceny ${metres(c.along)} m · wysokość ${metres(p[2])} m`;
      return;
    }
    const p = onPlane(clientX, clientY, [0, 0, 0], [0, 0, 1]);
    if (!p) { el.textContent = ''; return; }
    const c = axisCoords(s.axis, p[0], p[1]);
    const fromLine = s.reference ? ` · od linii odniesienia ${metres(referenceCoords(s.reference, p[0], p[1]).across)} m` : '';
    el.textContent = `X ${metres(p[0])} · Y ${metres(p[1])} m · od osi ${metres(Math.abs(c.across))} m ${c.across >= 0 ? 'w lewo' : 'w prawo'}, od sceny ${metres(c.along)} m${fromLine}`;
  };

  /**
   * Szybkie łączenie (u425, od u429): zaznaczone dwa elementy albo grupy leżące przy sobie (obrysy do 20 cm) — gdy kursor jest
   * nad jednym z nich, obok kursora ikona powiązania (zostaje w miejscu, póki para ta sama; znika chwilę po zejściu z zaznaczenia).
   * Sprawdzane najwyżej co 80 ms.
   */
  const findLink = (clientX: number, clientY: number) => {
    const now = performance.now();
    if (now - linkCheck.current < 80) return;
    linkCheck.current = now;
    const chosen = state.current.selectedSet;
    const pair = chosen.size >= 2
      ? linkPair(live.current, chosen, (i) => sceneItemShape(i, entryOf(i)), (i) => ROOM_KINDS.includes(i.kind)) : null;
    const r = pair ? ray(clientX, clientY) : null;
    const hit = r ? pickItem(r.origin, r.dir, live.current.filter((i) => chosen.has(i.id)), entryOf, ceiling) : null;
    if (pair && hit) {
      if (linkHide.current !== null) { window.clearTimeout(linkHide.current); linkHide.current = null; }
      const rect = glCanvas.current?.getBoundingClientRect();
      setLink((current) => (current && current.a === pair[0] && current.b === pair[1] ? current : {
        a: pair[0], b: pair[1], x: clientX - (rect?.left ?? 0) + 12, y: clientY - (rect?.top ?? 0) + 12, label: 'zaznaczone elementy',
      }));
    } else if (linkHide.current === null) {
      linkHide.current = window.setTimeout(() => { linkHide.current = null; setLink(null); }, 700);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'touch' && touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch.current !== null) {
        const spread = touchSpread();
        if (spread > 10 && pinch.current > 10) zoomBy(pinch.current / spread);
        pinch.current = spread;
        return;
      }
    }
    if (!viewer) showReadout(event.clientX, event.clientY);
    const d = drag.current;
    if (!d) {
      if (onQuickLink && event.pointerType !== 'touch') findLink(event.clientX, event.clientY);
      return;
    }
    const s = state.current;
    const cam = camera.current;
    if (d.mode === 'orbit' || d.mode === 'pan') {
      const dx = event.clientX - d.x;
      const dy = event.clientY - d.y;
      d.x = event.clientX;
      d.y = event.clientY;
      // Drżenie ręki przy kliknięciu (do 3 px) to nadal kliknięcie — zaznacza albo odznacza.
      d.travel += Math.abs(dx) + Math.abs(dy);
      if (d.travel > 3) d.moved = true;
      if (d.mode === 'orbit' && s.mode === 'walk') {
        // Rozglądanie się: w prawo — patrzy w prawo, w górę — patrzy w górę.
        cam.walk.heading = normalizeDegrees(cam.walk.heading - dx * 0.25);
        cam.walk.pitch = Math.min(80, Math.max(-80, cam.walk.pitch - dy * 0.2));
      } else if (d.mode === 'orbit') {
        const da = -dx * 0.4;
        if (d.pivot) orbitAround(cam, d.pivot, da, 0);
        cam.azimuth += da;
        // W pionie (u447): także spod spodu — oko kamery najniżej 5 cm nad podłogą (np. z podłogi w górę na element nad głową).
        const elevation = Math.min(89, Math.max(-80, cam.elevation + dy * 0.3));
        const before = { target: [...cam.target] as Vec3, elevation: cam.elevation };
        if (d.pivot) orbitAround(cam, d.pivot, 0, elevation - cam.elevation);
        cam.elevation = elevation;
        if (cam.target[2] + cam.distance * Math.sin(rad(cam.elevation)) < EYE_FLOOR) {
          cam.target = before.target;
          cam.elevation = before.elevation;
        }
      } else {
        const { view } = cameraMatrices(s.mode, cam, s.audience, s.size.w, s.size.h);
        const k = s.mode === 'perspective' ? (2 * cam.distance * Math.tan(FOV / 2)) / s.size.h : (2 * cam.span) / s.size.h;
        const right = fromGl([view[0], view[4], view[8]]);
        if (s.mode === 'perspective') {
          // Przesuwanie po podłodze: w bok i w głąb.
          const forward = [Math.cos(rad(cam.azimuth + 180)), Math.sin(rad(cam.azimuth + 180))];
          cam.target = [cam.target[0] - right[0] * dx * k + forward[0] * dy * k, cam.target[1] - right[1] * dx * k + forward[1] * dy * k, cam.target[2]];
        } else {
          const up = fromGl([view[1], view[5], view[9]]);
          cam.target = [
            cam.target[0] - right[0] * dx * k + up[0] * dy * k,
            cam.target[1] - right[1] * dx * k + up[1] * dy * k,
            cam.target[2] - right[2] * dx * k + up[2] * dy * k,
          ];
        }
      }
      requestDraw();
      return;
    }
    if (d.mode === 'reference' || d.mode === 'referenceEnd') {
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      if (!p || !onReferenceChange) return;
      const step = event.altKey ? 0.001 : 0.05;
      if (d.mode === 'reference') {
        // Przesunięcie równoległe: składowa ruchu kursora w poprzek linii, co 5 cm (Alt — co 1 mm).
        const [nx, ny] = referenceNormal(d.start);
        const shift = Math.round(((p[0] - d.from[0]) * nx + (p[1] - d.from[1]) * ny) / step) * step;
        onReferenceChange(referenceShifted(d.start, shift), false);
      } else if (referenceProp) {
        const next = referenceWithEnd(referenceProp, d.end, Math.round(p[0] / step) * step, Math.round(p[1] / step) * step, event.shiftKey ? 15 : null);
        onReferenceChange(next, false);
        setAngleHint(`Linia: ${metres(referenceLength(next))} m, kierunek ${Math.round(normalizeDegrees(referenceAngle(next)))}°`);
      }
      d.moved = true;
      return;
    }
    if (d.mode === 'vertex') {
      const current = liveRoom.current;
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      if (!current || !p) return;
      const step = event.altKey ? 0.001 : 0.05;
      const { outline, arcs } = roomOutline(current);
      const n = outline.length;
      // Kąty ścian do sąsiednich narożników co 15° (Shift — co 45°), Alt — bez przyciągania (co 1 mm).
      const free: [number, number] = [snap(p[0], step), snap(p[1], step)];
      const snapped = event.altKey ? { point: free, angles: [] as number[] } : snapCornerAngles(
        [p[0], p[1]], outline[(d.index - 1 + n) % n], outline[(d.index + 1) % n],
        event.shiftKey ? CORNER_ANGLE_STEP_SHIFT : CORNER_ANGLE_STEP, CORNER_ANGLE_TOLERANCE, event.shiftKey,
      );
      outline[d.index] = snapped.angles.length ? snapped.point : free;
      setAngleHint(snapped.angles.length ? `Ściany: ${snapped.angles.map((a) => `${Math.round(a)}°`).join(' i ')}` : null);
      d.moved = true;
      onRoomChange({ ...current, outline, arcs }, false);
      return;
    }
    if (d.mode === 'shape' || d.mode === 'shapeSize') {
      const list = liveShapes.current;
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      const shape = list[d.index];
      if (!shape || !p) return;
      // Alt — bez przyciągania, co 1 mm; inaczej przyciąganie do ścian, narożników i obszarów, poza nimi co 5 cm.
      const free = event.altKey;
      let next = shape;
      if (d.mode === 'shape') {
        const x = p[0] + d.offset[0];
        const y = p[1] + d.offset[1];
        next = free ? { ...shape, x: snap(x, 0.001), y: snap(y, 0.001) } : { ...shape, ...snapRoomShapeMove(shape, x, y, d.targets, 0.05) };
      } else {
        // Narożnik w układzie obszaru (bez obrotu): rozmiar symetrycznie wokół środka.
        const corner = free ? { x: p[0], y: p[1] } : snapRoomPoint(p[0], p[1], d.targets, 0.05);
        const t = (shape.rotation * Math.PI) / 180;
        const dx = corner.x - shape.x;
        const dy = corner.y - shape.y;
        const lx = dx * Math.cos(t) + dy * Math.sin(t);
        const ly = -dx * Math.sin(t) + dy * Math.cos(t);
        const step = free ? 0.001 : 0.01;
        // Shift — kwadrat albo koło (równe boki, większy z dwóch).
        const side = Math.max(Math.abs(lx), Math.abs(ly));
        const [hx, hy] = event.shiftKey ? [side, side] : [Math.abs(lx), Math.abs(ly)];
        next = { ...shape, length: Math.max(0.1, snap(2 * hx, step)), width: Math.max(0.1, snap(2 * hy, step)) };
      }
      d.moved = true;
      onShapesChange(list.map((s, i) => (i === d.index ? next : s)), false);
      return;
    }
    if (d.mode === 'draw') {
      const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
      if (!p) return;
      const end = snapRoomPoint(p[0], p[1], d.targets, 0.05);
      const shape = roomShapeFromDrag(d.start, [end.x, end.y], d.kind, d.op, d.id, event.shiftKey, event.altKey);
      const rest = liveShapes.current.filter((s) => s.id !== d.id);
      d.moved = true;
      onShapesChange(shape ? [...rest, shape] : rest, false);
      return;
    }
    if (d.mode === 'move') {
      const p = onPlane(event.clientX, event.clientY, d.point, d.normal);
      if (!p) return;
      // Kopia przeciąganiem (u428): przy pierwszym ruchu kopie w miejscu oryginałów — dalej przesuwają się kopie.
      if (d.copy?.pending) {
        const copied = onDragCopy?.([d.id, ...d.others.map((o) => o.id)]);
        d.copy.pending = false;
        if (copied) {
          live.current = copied.items;
          d.id = copied.map[d.id] ?? d.id;
          d.others = d.others.map((o) => ({ ...o, id: copied.map[o.id] ?? o.id }));
        } else {
          d.copy = null;
        }
      }
      const free = event.altKey && !d.copy;
      const step = free ? 0.001 : 0.05;
      let x = snap(d.origin[0] + p[0] - d.start[0], step);
      let y = snap(d.origin[1] + p[1] - d.start[1], step);
      let z = d.lockZ ? d.origin[2] : Math.min(50, Math.max(-5, snap(d.origin[2] + p[2] - d.start[2], step)));
      let rotation: number | null = null;
      const id = d.id;
      if (d.stack) z = surfaceTop(x, y, live.current, id);
      if (d.others.length) {
        // Kilka elementów: przesunięcie razem (co 5 cm, bez przyciągania pojedynczych elementów).
        const dx = x - d.origin[0];
        const dy = y - d.origin[1];
        const dz = z - d.origin[2];
        const moved = new Map(d.others.map((o) => [o.id, o]));
        d.moved = true;
        onChange(live.current.map((item) => {
          if (item.id === id) return { ...item, x, y, z };
          const o = moved.get(item.id);
          if (!o) return item;
          return {
            ...item, x: Math.round((o.origin[0] + dx) * 1000) / 1000, y: Math.round((o.origin[1] + dy) * 1000) / 1000,
            z: o.lockZ ? item.z : Math.min(50, Math.max(-5, Math.round((o.origin[2] + dz) * 1000) / 1000)),
          };
        }), false);
        return;
      }
      // Kratownica (u526): złącze do najbliższego wolnego złącza innej kratownicy (jak w Capture) — Alt bez przyciągania.
      const dragged = free ? null : live.current.find((i) => i.id === id);
      const joined = dragged?.kind === 'truss' ? trussSnap({ ...dragged, x, y, z }, live.current, entryOf, d.lockZ) : null;
      if (joined) {
        x = joined.x; y = joined.y; z = joined.z; rotation = joined.rotation;
      } else if (d.wall && !free) {
        const stuck = snapToWall(x, y, wallLines);
        if (stuck) { x = stuck.x; y = stuck.y; rotation = stuck.rotation; }
      } else if (d.lockZ && !free && s.mode !== 'front' && s.mode !== 'side') {
        // Głośnik frontem do linii głośników, a każdy element — do osi symetrii (z bliska).
        const moving = live.current.find((i) => i.id === id);
        let snapped = false;
        if (moving?.kind === 'speaker') {
          const depth = entryOf(moving)?.size_m?.d ?? 0.5;
          const t = rad(moving.rotation);
          const onLine = snapToSpeakerLine(x, y, live.current, { dx: Math.cos(t) * depth / 2, dy: Math.sin(t) * depth / 2 });
          if (onLine) { x = onLine.x; y = onLine.y; snapped = true; }
        }
        if (!snapped && moving?.kind !== 'speaker_line') {
          const onAxis = snapToAxis(x, y, s.axis);
          if (onAxis) { x = onAxis.x; y = onAxis.y; }
        }
      }
      d.moved = true;
      onChange(live.current.map((item) => (item.id === id ? { ...item, x, y, z, rotation: rotation ?? item.rotation } : item)), false);
      return;
    }
    if (d.mode !== 'rotate') return;
    const id = d.id;
    const item = live.current.find((i) => i.id === id);
    if (!item) return;
    const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
    if (!p) return;
    const step = event.shiftKey ? 1 : 15;
    d.moved = true;
    const g = d.group;
    if (g) {
      // Kilka elementów: obrót wokół środka zaznaczenia (położenie i kierunek każdego).
      const angle = (Math.atan2(p[1] - g.center[1], p[0] - g.center[0]) * 180) / Math.PI;
      const delta = Math.round((angle - g.start) / step) * step;
      const t = (delta * Math.PI) / 180;
      const c = Math.cos(t);
      const sn = Math.sin(t);
      const origins = new Map(g.origins.map((o) => [o.id, o]));
      onChange(live.current.map((i) => {
        const o = origins.get(i.id);
        if (!o) return i;
        const dx = o.x - g.center[0];
        const dy = o.y - g.center[1];
        return {
          ...i, x: Math.round((g.center[0] + dx * c - dy * sn) * 1000) / 1000, y: Math.round((g.center[1] + dx * sn + dy * c) * 1000) / 1000,
          rotation: normalizeDegrees(o.rotation + delta),
        };
      }), false);
      return;
    }
    const angle = (Math.atan2(p[1] - item.y, p[0] - item.x) * 180) / Math.PI;
    onChange(live.current.map((i) => (i.id === id ? { ...i, rotation: normalizeDegrees(Math.round(angle / step) * step) } : i)), false);
  };

  /** Koniec gestu; `cancelled` (przerwany wskaźnik) — zmiany zostają, bez menu i bez zmiany zaznaczenia. */
  const endDrag = (event: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (event.pointerType === 'touch') {
      touches.current.delete(event.pointerId);
      // Po geście dwoma palcami palec, który zostaje, nie obraca widoku (dopiero nowe dotknięcie).
      if (pinch.current !== null) {
        if (touches.current.size < 2) pinch.current = null;
        drag.current = null;
        return;
      }
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.mode === 'orbit' || d.mode === 'pan') {
      const locked = lockedTouch.current;
      lockedTouch.current = null;
      if (locked && d.moved && d.travel > 6) onLocked?.(locked);
      if (d.moved || cancelled) return;
      if (d.button === 2) {
        // Prawy przycisk bez przeciągania — menu (element pod kursorem).
        const r = ray(event.clientX, event.clientY);
        const hit = r ? pickItem(r.origin, r.dir, live.current.filter(hittable), entryOf, ceiling) : null;
        onMenu({ x: event.clientX, y: event.clientY }, hit?.id ?? null, cabinetOf(hit));
        return;
      }
      if (d.button === 0) onSelect(d.pick ? (inRoom ? [d.pick] : clickSelection(live.current, d.pick)) : []);
      return;
    }
    if (d.mode === 'rotate' && !d.moved) {
      if (d.toggle && !cancelled) toggleUnit(d.id);
      return;
    }
    if (d.mode === 'vertex') {
      setAngleHint(null);
      if (d.moved && liveRoom.current) onRoomChange(liveRoom.current, true);
      return;
    }
    if (d.mode === 'reference' || d.mode === 'referenceEnd') {
      setAngleHint(null);
      if (d.moved && referenceProp) onReferenceChange?.(referenceProp, true);
      return;
    }
    if (d.mode === 'shape' || d.mode === 'shapeSize' || d.mode === 'draw') {
      if (d.moved) onShapesChange(liveShapes.current, true);
      return;
    }
    if (d.moved) onChange(live.current, true);
  };

  /** Element pod kursorem, na który można upuścić grafikę (ekran LED, telewizor, ścianka). */
  const graphicTarget = (clientX: number, clientY: number) => {
    const r = ray(clientX, clientY);
    const hit = r ? pickItem(r.origin, r.dir, live.current.filter((i) => !ROOM_KINDS.includes(i.kind)), entryOf, ceiling) : null;
    const item = hit ? live.current.find((i) => i.id === hit.id) : null;
    return item && canHaveGraphic(item) ? item : null;
  };

  const onDragOver = (event: ReactDragEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    if (onGraphicDrop && event.dataTransfer.types.includes('Files')) {
      // Plik z dysku: tylko nad ekranem, telewizorem albo ścianką (gdzie indziej — bez upuszczenia i bez otwierania pliku w karcie).
      event.preventDefault();
      event.dataTransfer.dropEffect = graphicTarget(event.clientX, event.clientY) ? 'copy' : 'none';
      return;
    }
    if (!event.dataTransfer.types.includes(PALETTE_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const onDropItem = (event: ReactDragEvent<HTMLCanvasElement>) => {
    if (readOnly) return;
    const file = event.dataTransfer.files?.[0];
    if (onGraphicDrop && file) {
      event.preventDefault();
      const target = graphicTarget(event.clientX, event.clientY);
      if (target) {
        onSelect([target.id]);
        onGraphicDrop(target.id, file);
      }
      return;
    }
    const raw = event.dataTransfer.getData(PALETTE_MIME);
    if (!raw) return;
    event.preventDefault();
    let choice: PaletteChoice;
    try { choice = JSON.parse(raw) as PaletteChoice; } catch { return; }
    const p = onPlane(event.clientX, event.clientY, [0, 0, 0], [0, 0, 1]);
    if (p) onDrop(choice, { x: snap(p[0], 0.05), y: snap(p[1], 0.05) });
  };

  /** Punkt pod kursorem do przybliżania w 3D (aktualne funkcje trafiania — efekt kółka powstaje raz). */
  const zoomPoint = useRef<(clientX: number, clientY: number) => Vec3 | null>(() => null);
  zoomPoint.current = (clientX, clientY) => {
    const look = ray(clientX, clientY);
    const under = look ? pickItem(look.origin, look.dir, live.current.filter((i) => hittable(i) && !hidden?.(i)), entryOf, ceiling) : null;
    return pivotAt(clientX, clientY, under?.point ?? null);
  };

  // Kółko / gest: przybliżenie (w rzutach wokół kursora).
  useEffect(() => {
    const el = glCanvas.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const s = state.current;
      const cam = camera.current;
      const factor = Math.exp(event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
      if (s.mode === 'walk' && event.altKey) {
        // Widok „Gość” (u447): Alt + kółko — niżej albo wyżej, aż do podłogi.
        const w = cam.walk;
        w.eye = Math.min(EYE_RANGE.max, Math.max(EYE_RANGE.min, w.eye - event.deltaY * 0.004));
      } else if (s.mode === 'walk') {
        // Widok „Gość”: kółko — krok w przód albo w tył (najwyżej 1 m na ruch kółka).
        const w = cam.walk;
        const step = Math.max(-1, Math.min(1, -event.deltaY * 0.01));
        w.x += Math.cos(rad(w.heading)) * step;
        w.y += Math.sin(rad(w.heading)) * step;
      } else if (s.mode === 'perspective') {
        // w stronę elementu albo podłogi pod kursorem
        perspectiveZoom(cam, factor, zoomPoint.current(event.clientX, event.clientY));
      } else {
        const rect = el.getBoundingClientRect();
        const { view } = cameraMatrices(s.mode, cam, s.audience, s.size.w, s.size.h);
        const before = (2 * cam.span) / s.size.h;
        cam.span = Math.min(1000, Math.max(0.5, cam.span * factor));
        const after = (2 * cam.span) / s.size.h;
        const sx = event.clientX - rect.left - rect.width / 2;
        const sy = event.clientY - rect.top - rect.height / 2;
        const right = fromGl([view[0], view[4], view[8]]);
        const up = fromGl([view[1], view[5], view[9]]);
        const k = before - after;
        cam.target = [
          cam.target[0] + right[0] * sx * k - up[0] * sy * k,
          cam.target[1] + right[1] * sx * k - up[1] * sy * k,
          cam.target[2] + right[2] * sx * k - up[2] * sy * k,
        ];
      }
      requestDraw();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [requestDraw]);

  // Podpowiedź chwilowa na widoku (blokada, kąty ścian, wskazywanie punktu, rysowanie obszaru); skróty myszy i klawiatury
  // bieżącego widoku — pod ikoną „Skróty” (u440, `VisualizationShortcuts.tsx`).
  const notice = lockedReason ? lockedReason
    : lineSelected && !readOnly && !picking
      ? (angleHint ? `${angleHint} · Shift — co 15°, Alt — co 1 mm.`
        : 'Linia odniesienia: przeciągnij — przesuwa się równolegle (co 5 cm), końce — obrót i długość (Shift — co 15°). Esc — odznacz, Delete — usuń.')
    : angleHint ? `${angleHint} · Shift — co 45°, Alt — bez przyciągania kątów.`
    : picking && pickHint ? pickHint
    : editingRoom && drawTool
      ? 'Rysowanie obszaru: przeciągnij po podłodze (Shift — kwadrat / koło, Alt — od środka). Obszar przyciąga się do ścian, narożników i innych obszarów. Esc — koniec rysowania.'
      : null;
  const shortcuts = sceneShortcuts({ mode, viewer, editingRoom, plan: !!plan, canEdit: !viewer && !readOnly });

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden rounded-lg bg-[#f4f3ee]">
      <canvas
        ref={glCanvas}
        style={{ width: size.w, height: size.h }}
        className="block touch-none select-none outline-none"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={() => walkKeys.current.clear()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => { if (readout.current) readout.current.textContent = ''; }}
        onPointerUp={(event) => endDrag(event, false)}
        onPointerCancel={(event) => endDrag(event, true)}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={onDragOver}
        onDrop={onDropItem}
        role="application"
        aria-label="Scena wizualizacji w 3D"
      />
      <canvas ref={overlay} style={{ width: size.w, height: size.h }} className="pointer-events-none absolute left-0 top-0" />
      <div className="absolute left-2 top-2 flex overflow-hidden rounded-lg border border-[#1f2330]/15 bg-white/90 text-xs shadow-sm">
        {SCENE_VIEW_MODES.map((m) => (
          <button key={m.mode} type="button" onClick={() => switchMode(m.mode)} title={m.mode === 'top' ? 'Rzut z góry (2D)' : undefined}
            className={`px-3 py-1.5 ${mode === m.mode ? 'bg-[#1c1f33] text-[#d3bb73]' : 'text-[#1f2330] hover:bg-[#1f2330]/5'}`}>
            {m.label}
          </button>
        ))}
      </div>
      {/* Pasek narzędzi widoku (u495): przyciski jeden pod drugim przy prawej krawędzi, panele warstw obok, po lewej. */}
      <div className="pointer-events-none absolute right-2 top-2 flex max-w-[80%] items-start gap-1.5">
        <div className="flex min-w-0 flex-col items-end gap-1">
          {layers.spl && !viewer && (
            <div className="pointer-events-auto w-60 space-y-1 rounded-lg border border-[#1f2330]/15 bg-white/90 p-2 text-[11px] text-[#1f2330] shadow-sm"
              title="Każda skrzynia tak samo głośna, spadek z odległością i z kątem od osi (−6 dB na krawędzi pokrycia z karty), bez subwooferów i odbić">
              {spl ? (
                <>
                  <div className="h-2 rounded" style={{ background: `linear-gradient(to right, ${SPL_LEGEND.map((s) => s.color).join(', ')})` }} />
                  <div className="flex justify-between text-[#1f2330]/70"><span>0 dB</span><span>−{Math.abs(SPL_MAP.floor)} dB</span></div>
                </>
              ) : <span className="text-[#1f2330]/70">Brak głośników do predykcji</span>}
            </div>
          )}
          {light.on && (
            <div className="pointer-events-auto w-60 space-y-1.5 rounded-lg border border-[#d3bb73]/30 bg-[#1c1f33]/90 p-2 text-[11px] text-[#e5e4e2] shadow-sm">
              {([
                { key: 'ambient', text: 'Sala', title: 'Światło sali (0 — ciemno, tylko urządzenia)' },
                { key: 'haze', text: 'Dym', title: 'Dym (haze) — snopy w powietrzu' },
              ] as const).map(({ key, text, title }) => (
                <label key={key} className="flex items-center gap-2" title={title}>
                  <span className="w-8 shrink-0">{text}</span>
                  <input type="range" min={0} max={100} step={1} value={light[key]} aria-label={title}
                    onChange={(e) => setLight({ [key]: Number(e.target.value) })} className="min-w-0 flex-1 accent-[#d3bb73]" />
                  <span className="w-9 shrink-0 text-right tabular-nums">{light[key]}%</span>
                </label>
              ))}
              <p className="text-[#e5e4e2]/60">
                {lightStats.all
                  ? `Świeci ${lightStats.lit} z ${lightStats.all} urządzeń${viewer ? '' : ' · kolor, jasność i kierunek — w panelu urządzenia'}.`
                  : 'W scenie nie ma urządzeń oświetleniowych.'}
              </p>
            </div>
          )}
          {layers.rings && (
            <div className={`pointer-events-none rounded px-2 py-1 text-[11px] ${conflicts ? 'bg-[#e03131] text-white' : 'bg-white/85 text-[#2f9e44]'}`}>
              {conflicts ? `Za mało przejścia: ${elementsLabel(conflicts)}` : 'Przejścia bez kolizji'}
            </div>
          )}
        </div>
        <SceneToolRail groups={[
          [
            {
              key: 'lights', label: 'Światła', title: light.on ? 'Wyłącz światła' : 'Światła', Icon: Lightbulb, on: light.on,
              text: 'Sala przygaszona, urządzenia świecą swoim kolorem, jasnością i kątem — plamy na podłodze i ścianach, snopy w dymie. Zmiany widać od razu.',
              onClick: () => setLight({ on: !light.on }),
            },
            {
              // Własne ikony ścian i podziału (u525) — stan pokazuje złote tło, jak przy warstwach.
              key: 'walls', label: 'Ściany', title: walls ? 'Ukryj ściany' : 'Pokaż ściany', Icon: BrickWall, on: walls,
              text: 'Ściany sali w 3D — ukryte nie zasłaniają sceny i stołów.', onClick: () => setWalls((w) => !w),
            },
            ...(hasPartitions ? [{
              key: 'partitions', label: 'Podział', title: partitions ? 'Ukryj podział sali' : 'Pokaż podział sali', Icon: SplitSquareHorizontal,
              on: partitions, text: 'Przezroczyste ściany przesuwne między częściami sali i ich linie na podłodze.', onClick: () => setPartitions((p) => !p),
            }] : []),
          ],
          viewer ? [] : ([
            { key: 'axis', label: 'Oś', text: 'Oś symetrii — elementy przyciągają się do niej', Icon: Crosshair },
            { key: 'rings', label: 'Przejścia', text: `Pierścienie przejść wokół stołów (przejście ${metres(passage)} m) — kolizje na czerwono`, Icon: CircleDashed },
            { key: 'coverage', label: 'Pokrycie', text: 'Oś i krawędzie pokrycia głośników do wysokości uszu widowni', Icon: Radar },
            { key: 'spl', label: 'Predykcja', text: 'Szacunkowe ciśnienie na wysokości uszu: gdzie najgłośniej i jak się rozchodzi (nie MAPP)', Icon: AudioWaveform },
            { key: 'power', label: 'Prąd', text: 'Źródła prądu z lokalizacji i linie od sprzętu do najbliższego źródła', Icon: PlugZap },
            {
              key: 'reference', label: 'Linia', Icon: Ruler,
              text: referenceProp
                ? 'Linia odniesienia — od niej liczą się odległości. Kliknij ją: przeciągnij — przesunięcie równoległe, końce — obrót i długość (Shift — co 15°).'
                : 'Linia odniesienia (np. ściana przy ekranie). Włącz i kliknij przy ścianie albo w dowolnym miejscu podłogi.',
            },
          ] as const).map(({ key, label, text, Icon }) => ({
            key, label, title: key === 'reference' ? 'Linia odniesienia' : label, text, Icon, on: layers[key],
            onClick: () => {
              toggleLayer(key);
              // Warstwa „Linia” (u541): włączona bez linii — od razu wskazanie miejsca; wyłączona — bez zaznaczenia linii.
              if (key === 'reference') {
                if (!layers.reference && !referenceProp && !readOnly) onReferencePick?.();
                if (layers.reference) onReferenceSelect?.(false);
              }
            },
          })),
          [{
            key: 'fit', label: 'Cała sala', title: 'Cała sala', Icon: Maximize2, onClick: () => fit(),
            text: mode === 'walk' ? 'Gość wraca na miejsce widowni, twarzą do sceny.' : 'Widok tak, żeby było widać całą salę.',
          }],
        ]} />
      </div>
      <div ref={readout} className="pointer-events-none absolute bottom-9 left-2 rounded bg-white/85 px-2 text-[11px] tabular-nums text-[#1f2330] empty:hidden" />
      {link && onQuickLink && (
        <button type="button" aria-label={`Połącz w grupę: ${link.label}`} title={`Połącz w grupę: ${link.label}`}
          style={{ left: link.x, top: link.y }}
          onMouseEnter={() => { if (linkHide.current !== null) { window.clearTimeout(linkHide.current); linkHide.current = null; } }}
          onMouseLeave={() => { linkHide.current = window.setTimeout(() => { linkHide.current = null; setLink(null); }, 700); }}
          onClick={() => { onQuickLink(link.a, link.b); setLink(null); }}
          className="absolute z-10 flex h-7 w-7 items-center justify-center rounded-full border border-[#d3bb73] bg-[#1c1f33] text-[#d3bb73] shadow-md hover:bg-[#d3bb73] hover:text-[#1c1f33]">
          <Link2 className="h-4 w-4" />
        </button>
      )}
      <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[80%] items-end gap-2">
        <VisualizationShortcuts groups={shortcuts} />
        {notice && (
          <div className={`rounded px-2 py-1 text-[11px] ${lockedReason ? 'bg-[#e03131] text-white' : 'bg-white/85 text-[#1f2330]'}`}>{notice}</div>
        )}
      </div>
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f4f3ee] p-6 text-center text-sm text-[#1f2330]">{failed}</div>
      )}
    </div>
  );
}
