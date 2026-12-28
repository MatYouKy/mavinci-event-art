/*
 * Bryły elementów wizualizacji do edytora 3D (CRM `VisualizationCanvas` → `sceneGl.ts`; Mac — kopia reguł
 * `SceneGeometry.solids` w `Visualizations/VisualizationModels.swift`). Proste prostopadłościany i walce z wymiarów karty
 * sprzętu i parametrów elementu — podgląd do ustawiania sceny; dokładne modele 3D liczy wizualizator przy „Przelicz”.
 * Układ rzutu: metry, Z w górę, kierunek elementu w stopniach (0° = +X rzutu, przeciwnie do wskazówek zegara).
 */

import {
  CHAIR_ZONE_M, DEFAULT_CEILING_M, canHaveGraphic, floorColor, isTrussTower, itemFloor, mirrorBallChainOf, mirrorBallDiameter, mirrorBallMotorOf, roomBounds,
  sceneKindInfo,
  seatingChairs, speakerCabinets, speakerLaid, speakerPole,
  speakerStack, speakerStackOf, stageCover, stageCoverColor, stageCoverSides, stageTopColor, stageTopCover, stageDecks, trussCornerOf,
  trussCornerPlane, trussLine, trussTower,
  trussHorizon, tvOf, itemGraphic, itemSpan, itemSpanGaps, type SceneCatalogEntry, type SceneFloor, type ScreenSpan,
  type SceneItem, type SceneRoom, type SpeakerCabinet, TABLE_HEIGHT_M, standPlate, standPoleOf, standSupport, surfaceTop,
} from './visualizationScene';
import type { SceneRoomShape } from './visualizationRoomShapes';
import { decorKey, decorParts, type DecorPart } from './visualizationDecor';
import {
  MEYER_CASTER, MEYER_GRID_BOXES, MEYER_LINK, meyerGridPoint, meyerHardwareBox, meyerHardwareMeshes, meyerMeshes, meyerPoint, meyerRig,
  type MeyerHardwareMesh, type MeyerMesh, type MeyerRig,
} from './visualizationMeyer';
import { LIBRARY_MODELS, libraryMeshes, libraryModel } from './visualizationLibrary';
import { QSC_KS_SIDE } from './visualizationQsc';
import {
  DJ_BOOTH, djBoothLook, djBoothMeshes, fixtureLook, fixtureMeshes, fixtureSpec, horizonMeshes, liftMeshes, mirrorBallMeshes, poleMeshes, stairsMeshes, stanchionMeshes,
  barStandOffset, fixtureKind, fixtureMount, matrixPanelMeshes, matrixWallOf, matrixWallPanels,
  stanchionOf, standMeshes, trussMeshes, type StairsCover,
  trussCornerMeshes, trussTowerMeshes, tvMeshes, tvScreenRect, tvTilted,
} from './visualizationStructures';
import { fixtureAim } from './visualizationLights';
import { furnitureMeshes, furnitureOf } from './visualizationFurniture';
import { attractionMeshes, attractionOf } from './visualizationAttractions';
import { sceneryMeshes, sceneryOf } from './visualizationScenery';
import { DANCERS, dancerPartColor, dancersLayout, dancersOf } from './visualizationDancers';
import { djDeskOf, djDeskPartMeshes, djDeskPartZ, djDeskParts } from './visualizationDjDesk';
import { BANNER, BANNER_POLE_X, bannerMeshes, bannerOf, bannerPoleTop, bannerStands } from './visualizationBanner';
import { PEOPLE, dancerMeshes, personMeshes, personOf } from './visualizationPeople';
import { rollScreenImage, rollScreenMeshes, rollScreenOf } from './visualizationRollScreen';
import {
  TABLE_WARE, buffetLayout, buffetWareMeshes, chairMeshes, drapeMeshes, placeMeshes, tableDressing, tableRole, tablewareLook, wreathMeshes,
  wreathSpots, type TableDressing,
} from './visualizationTableware';

// Wysokość stołu, powierzchnia pod punktem i spód statywu (u445) — w `visualizationScene.ts` (paczka do wizualizatora), tu dla zgodności.
export { TABLE_HEIGHT_M, standPlate, standSupport, surfaceTop };

/** Siatka bryły (trójkąty: pozycje i normalne) — część kompozycji dekoracji albo bryły Meyer Sound. */
export type SolidMesh = Pick<DecorPart, 'positions' | 'normals'>;

export interface SceneSolid {
  shape: 'box' | 'cylinder';
  /** Środek bryły w układzie rzutu [m] (z — wysokość środka). */
  center: [number, number, number];
  /** Wymiary [m]: wzdłuż kierunku elementu, w poprzek, wysokość (walec: średnica, średnica, wysokość). */
  size: [number, number, number];
  /** Obrót wokół osi pionowej [°] — kierunek przodu bryły. */
  yaw: number;
  /** Pochylenie przodu w dół [°] (głośniki). */
  pitch: number;
  /** Kolor `#rrggbb`. */
  color: string;
  /** Krycie 0–1 (parkiet półprzezroczysty). */
  opacity: number;
  /**
   * Siatka kompozycji dekoracji (`visualizationDecor.ts`) albo bryły Meyer Sound (`visualizationMeyer.ts`): trójkąty w układzie
   * stojącym w `origin`, obróconym o `yaw` i pochylonym o `pitch`; `center` i `size` to wtedy prostopadłościan obejmujący siatkę
   * (zaznaczanie, wysokość). `key` — ta sama siatka w wielu elementach (rysowana raz, jako instancje); `scale` (u559, bawiący się
   * goście) — skala siatki we wszystkich osiach (wzrost osoby), domyślnie 1.
   */
  mesh?: { key: string; part: SolidMesh; origin: [number, number, number]; scale?: number };
  /** Część bryły bez znaczenia dla pokrycia (dalsze części skrzyni Meyer Sound, rama, łączniki) — nie jest osobną skrzynią. */
  detail?: boolean;
}

const DEFAULT_SIZE = { w: 0.5, d: 0.5, h: 0.5 };
const CLOTH = '#f4f1ea';

const num = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Podest jak w magazynie (jak `deck_mesh` w wizualizatorze): rama aluminiowa, w niej sklejka antypoślizgowa, nogi pod narożnikami. */
export const DECK_FRAME = '#a7abb1';
export const DECK_TOP = '#3b2f27';
const DECK_GAP = 0.004;
const DECK_RIM = 0.03;
const DECK_LEG = 0.05;
/** Fałdy wysłony co 12 cm. */
const SKIRT_PLEAT = 0.12;
/** Płyta obicia (koc, HIPS) na wierzchu sceny: od, do [m] nad wysokością sceny (sklejka podestów kończy się 2 mm wyżej). */
const STAGE_TOP_COVER: [number, number] = [0.0025, 0.006];
/** Strefa stojąca (powierzchnia predykcji 1,7 m). */
export const STANDING = '#f08c00';

/** Bryły elementu w układzie rzutu (z kierunkiem i pochyleniem elementu); słupy sięgają sufitu (`ceiling`). */
/**
 * Bryły elementu; `stairsCover` (u458) — obicie schodów jak scena, przy której stoją (`stairsCoverOf`); `plate` (u529, `standPlate`) —
 * `false`: urządzenie na płycie innego, pod nim sama sztyca od gniazda.
 */
export function sceneItemSolids(
  item: SceneItem, entry: SceneCatalogEntry | null, ceiling = DEFAULT_CEILING_M, support = 0, stairsCover: StairsCover | null = null,
  plate = true,
): SceneSolid[] {
  const size = entry?.size_m ?? DEFAULT_SIZE;
  const p = item.params;
  const color = sceneKindInfo(item.kind).color;
  const t = (item.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const out: SceneSolid[] = [];
  /** Bryła w układzie elementu: lx — w przód, ly — w lewo, lz — środek bryły nad podłogą. */
  const add = (
    shape: SceneSolid['shape'], lx: number, ly: number, lz: number, sx: number, sy: number, sz: number,
    fill = color, extra: { yaw?: number; pitch?: number; opacity?: number } = {},
  ) => {
    if (sx <= 0 || sy <= 0 || sz <= 0) return;
    out.push({
      shape, center: [item.x + lx * c - ly * s, item.y + lx * s + ly * c, lz], size: [sx, sy, sz],
      yaw: item.rotation + (extra.yaw ?? 0), pitch: extra.pitch ?? 0, color: fill, opacity: extra.opacity ?? 1,
    });
  };
  /**
   * Siatki konstrukcji albo urządzenia (`visualizationStructures.ts`) w punkcie lx, ly układu elementu, z = lz: każda część
   * z ramką zaznaczania z zakresu swojej siatki; pierwsza część główna, reszta — `detail` (`attached` — wszystkie, np. statyw pod
   * urządzeniem).
   */
  const parts = (list: MeyerMesh[], lx: number, ly: number, lz: number, attached = false) => {
    const origin: [number, number, number] = [item.x + lx * c - ly * s, item.y + lx * s + ly * c, lz];
    list.forEach((mesh, i) => {
      const mx = (mesh.min[0] + mesh.max[0]) / 2;
      const my = (mesh.min[1] + mesh.max[1]) / 2;
      out.push({
        shape: 'box', center: [origin[0] + mx * c - my * s, origin[1] + mx * s + my * c, lz + (mesh.min[2] + mesh.max[2]) / 2],
        size: [mesh.max[0] - mesh.min[0], mesh.max[1] - mesh.min[1], mesh.max[2] - mesh.min[2]], yaw: item.rotation, pitch: 0,
        color: mesh.color, opacity: 1, mesh: { key: mesh.key, part: mesh, origin }, detail: attached || i > 0,
      });
    });
  };
  /**
   * Siatki nakrycia stołu (`visualizationTableware.ts`: krzesło albo nakrycie miejsca) w punkcie lx, ly, lz układu elementu,
   * obrócone o `face` (kierunek przodu względem elementu); kolor i krycie części z jej roli i ustawień stołu albo rzędów krzeseł.
   */
  const tableware = (list: MeyerMesh[], dress: TableDressing, lx: number, ly: number, lz: number, face: number) => {
    const origin: [number, number, number] = [item.x + lx * c - ly * s, item.y + lx * s + ly * c, lz];
    const yaw = item.rotation + face;
    const cy = Math.cos((yaw * Math.PI) / 180);
    const sy = Math.sin((yaw * Math.PI) / 180);
    for (const mesh of list) {
      const look = tablewareLook(dress, tableRole(mesh));
      if (!look) continue;
      const mx = (mesh.min[0] + mesh.max[0]) / 2;
      const my = (mesh.min[1] + mesh.max[1]) / 2;
      out.push({
        shape: 'box', center: [origin[0] + mx * cy - my * sy, origin[1] + mx * sy + my * cy, lz + (mesh.min[2] + mesh.max[2]) / 2],
        size: [mesh.max[0] - mesh.min[0], mesh.max[1] - mesh.min[1], mesh.max[2] - mesh.min[2]], yaw, pitch: 0,
        color: look.color, opacity: look.opacity, mesh: { key: mesh.key, part: mesh, origin }, detail: true,
      });
    }
  };
  /**
   * Stół z nakryciem (u402): obrus do ziemi, ze zwisem 30 cm (nogi stołu widać pod obrusem) albo blat bez obrusa; przy każdym
   * miejscu krzesło (`chairAt`) i nakrycie od krawędzi stołu (`edgeAt`) przodem do stołu (`face`).
   */
  const table = (round: boolean, width: number, length: number, dress: TableDressing,
    seats: { chairAt: [number, number]; edgeAt: [number, number]; face: number }[]) => {
    const H = TABLE_HEIGHT_M;
    const shape = round ? 'cylinder' : 'box';
    if (dress.cloth === 'floor') {
      add(shape, 0, 0, H / 2, width, length, H, dress.clothColor);
    } else {
      if (dress.cloth === 'drop') {
        add(shape, 0, 0, H - TABLE_WARE.drop / 2 + 0.001, width + 0.02, length + 0.02, TABLE_WARE.drop + 0.002, dress.clothColor);
      } else {
        add(shape, 0, 0, H - 0.015, width, length, 0.03, TABLE_WARE.top);
      }
      const legs: [number, number][] = round
        ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => {
          const r = Math.max(0.1, Math.min(0.35, width / 2 - 0.15)) / Math.SQRT2;
          return [a * r, b * r];
        })
        : [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [a * Math.max(0.05, width / 2 - 0.06), b * Math.max(0.05, length / 2 - 0.06)]);
      for (const [lx, ly] of legs) add('box', lx, ly, (H - 0.03) / 2, 0.04, 0.04, H - 0.03, TABLE_WARE.legs);
    }
    const top = dress.cloth === 'drop' ? H + 0.002 : H;
    const chairs = chairMeshes(dress.chair);
    const place = placeMeshes(dress);
    // Serweta przewieszona przez krawędź pod nakryciem i wianek na środku stołu (u473); obrus ze zwisem wystaje 1 cm za blat.
    const drape = drapeMeshes(dress, round ? width / 2 : null, dress.cloth === 'drop' ? 0.01 : 0);
    for (const seat of seats) {
      tableware(chairs, dress, seat.chairAt[0], seat.chairAt[1], 0, seat.face);
      if (drape.length) tableware(drape, dress, seat.edgeAt[0], seat.edgeAt[1], top, seat.face);
      if (place.length) tableware(place, dress, seat.edgeAt[0], seat.edgeAt[1], top, seat.face);
    }
    const wreath = wreathMeshes(dress);
    if (wreath.length) for (const [lx, ly] of wreathSpots(round, length)) tableware(wreath, dress, lx, ly, top, 0);
  };

  switch (item.kind) {
    case 'stage': {
      // Podesty 1 × 2 m (jak w magazynie, `stageDecks`): rama, sklejka, nogi; obicie z przodu, z boków albo dookoła.
      const layout = stageDecks(item, entry);
      const height = num(p.height, 0.4);
      const frame = layout.thickness;
      for (const deck of layout.decks) {
        const fa = deck.along - DECK_GAP;
        const fc = deck.across - DECK_GAP;
        const rim = Math.min(DECK_RIM, fa / 4, fc / 4);
        add('box', deck.lx, deck.ly, height - frame / 2, fa, fc, frame, DECK_FRAME);
        add('box', deck.lx, deck.ly, height - 0.009, fa - 2 * rim, fc - 2 * rim, 0.022, DECK_TOP);
        const legH = height - frame;
        if (legH > 0.005) {
          for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
              add('box', deck.lx + sx * (fa / 2 - 0.05 - DECK_LEG / 2), deck.ly + sy * (fc / 2 - 0.05 - DECK_LEG / 2), legH / 2, DECK_LEG, DECK_LEG, legH, DECK_FRAME);
            }
          }
        }
      }
      stageCoverSolids(stageCover(p), stageCoverSides(p), stageCoverColor(p), stageTopCover(p), stageTopColor(p), layout, height, add);
      break;
    }
    case 'stairs':
      // Schody Alustage SM-04 (u458): moduły z ramy stalowej, stopnie ze sklejki z listwą; najniższy z przodu; obicie jak scena.
      parts(stairsMeshes(size.w, size.d, size.h, num(p.steps, 2), stairsCover), 0, 0, item.z);
      break;
    case 'led_wall': {
      const width = num(p.cols, 8) * size.w;
      const height = num(p.rows, 5) * size.h;
      add('box', -size.d / 2, 0, item.z + height / 2, size.d, width, height);
      break;
    }
    case 'truss': {
      // Narożnik (u526): Corner Box albo L 90° w ułożeniu — środek węzła na wysokości `item.z`.
      const corner = trussCornerOf(item);
      if (corner) {
        parts(trussCornerMeshes(corner, trussCornerPlane(item)), 0, 0, item.z);
        break;
      }
      // Wieża (u430): podstawa na wysokości `item.z`, odcinki pionowo jeden na drugim, płyta 31 × 31 cm na górze.
      if (isTrussTower(item)) {
        const tower = trussTower(p, size.d);
        parts(trussTowerMeshes(tower.segments, size.w, tower.base, tower.top, true, tower.foot), 0, 0, item.z);
        break;
      }
      // Segmenty (Alustage System Quadro 290: rury, diagonale, złącza stożkowe) wzdłuż osi elementu w poprzek — od u535 różnej
      // długości (od końca po prawej stronie elementu najdłuższe), bez nich — `count` odcinków z karty.
      const segments = trussLine(p, size.d);
      let along = -segments.reduce((a, b) => a + b, 0) / 2;
      for (const length of segments) {
        parts(trussMeshes(length, size.w), 0, along + length / 2, item.z);
        along += length;
      }
      // Horyzont (u448): tkanina od wierzchu kratownicy do podłogi, za albo przed nią; kolor i fałdy z parametrów (u468).
      const horizon = trussHorizon(item, size);
      if (horizon) {
        const top = item.z + horizon.top;
        if (horizon.waves) parts(horizonMeshes(horizon.length, top, horizon.thickness, horizon.waves, horizon.amplitude, horizon.color), horizon.x, 0, 0);
        else add('box', horizon.x, 0, top / 2, horizon.thickness, horizon.length, top, horizon.color);
      }
      break;
    }
    case 'lift':
      // Work Pro LW 265 D: podpory 1,8 × 1,8 m, 5 sekcji masztu, korba, widły na kratownicę na wysokości `height`.
      parts(liftMeshes(num(p.height, 3.35)), 0, 0, 0);
      break;
    case 'fixture':
      // Głowa ruchoma albo PAR z wymiarów karty; wiszące — pod punktem montażu (`item.z`), stojące — na nim; głowica ustawiona
      // pochyleniem i obrotem (u413). Portman P1 / P2 EVO (u439) — z rysunków producenta, P2 stojąca na podstawie z zestawu. Belka
      // LED (u533): leżąca, pionowo na końcu albo pionowo na statywie — wisi od wierzchu sztycy (`item.z`) przed nią. Ściana z paneli
      // Matrix bez pałąków (u534): ten sam panel w każdym miejscu ściany, bez szczelin.
      const wall = matrixWallOf(item, entry);
      if (wall) {
        for (const [py, pz] of matrixWallPanels(wall, String(p.mount ?? 'standing'))) parts(matrixPanelMeshes(), 0, py, item.z + pz);
      } else {
        parts(fixtureMeshes(
          String(p.type || 'moving_head'), fixtureLook(entry), fixtureMount(p), size.w, size.d, size.h, fixtureAim(item), fixtureSpec(entry),
        ), 0, 0, item.z);
      }
      // Na statywie Gravity (u416): podstawa WB 431 B i sztyca do spodu urządzenia; na podwyższeniu (u445) — od jego wierzchu. Od u529
      // sztyca z panelu, a na płycie innego urządzenia — sama sztyca od gniazda. Belka LED (u533) — sztyca za belką.
      if (p.mount === 'stand') {
        const behind = fixtureKind(p.type) === 'bar' ? barStandOffset(size.h) : 0;
        parts(standMeshes(item.z - support, standPoleOf(item), plate), behind, 0, support, true);
      }
      break;
    case 'speaker': {
      const count = Math.max(1, Math.round(num(p.count, 1)));
      // Ustawienie dozwolone dla karty (u440: subwoofer nie stoi na statywie).
      const stack = speakerStackOf(item, entry);
      // Statyw Gravity (u416): podstawa WB 431 B, sztyca SP 2332 B albo TLS P 431 do spodu skrzyni; na podwyższeniu (u445) — od jego
      // wierzchu.
      if (stack === 'stand' && item.z - support > 0.1) parts(standMeshes(item.z - support), 0, 0, support, true);
      // Sztyca w gnieździe na wierzchu stosu (u438): Gravity SP 2332 B albo TLS P 431 od wierzchu górnej skrzyni.
      const pole = speakerPole(item, entry);
      if (pole) parts(poleMeshes(pole.base, pole.top), 0, 0, item.z, true);
      // Skrzynie stosu (u437, od góry): tyłem — obrócone o 180° wokół swojego środka; grono na ramie — zawsze przodem.
      const cabinets = speakerStack(item, entry) ? speakerCabinets(p, count) : null;
      const rig = meyerRig(item, entry);
      if (rig) {
        meyerSolids(item, rig, out, cabinets);
        break;
      }
      // Gotowy model z pliku CAD producenta (ULTRA-X40, ART 932-A, SUB 8004-AS) w miejscu każdej skrzyni — po wczytaniu; od u441
      // QSC K10.2 / K12.2 / KS212C — bryły z rysunków QSC, od razu (oś gniazda sztycy w środku elementu); ramka z karty. Model stoi
      // dołem na spodzie miejsca skrzyni (nóżki SUB 8004-AS na podłodze), podwieszony — wierzchem pod punktem. KS212C na boku
      // (u443): bryła położona na lewym boku, skrzynie co szerokość skrzyni (nóżki w gniazdach skrzyni niżej).
      const laid = speakerLaid(item, entry);
      const model = laid ? 'QSC-KS212C-side' : libraryModel(entry);
      const library = model ? libraryMeshes(model) : [];
      const half = model ? LIBRARY_MODELS[model].size.h / 2 : size.h / 2;
      const step = laid ? QSC_KS_SIDE.pitch : size.h;
      const box: [number, number, number] = laid ? [size.d, size.h, QSC_KS_SIDE.height] : [size.d, size.w, size.h];
      for (let k = 0; k < count; k++) {
        const back = cabinets?.[stack === 'flown' ? k : count - 1 - k]?.rear === true;
        const pitch = back ? -item.tilt : item.tilt;
        if (!library.length) {
          const z = stack === 'flown' ? item.z - (k + 0.5) * size.h : item.z + (k + 0.5) * size.h;
          add('box', 0, 0, z, size.d, size.w, size.h, color, { pitch, yaw: back ? 180 : 0 });
          continue;
        }
        const z = stack === 'flown' ? item.z - k * size.h - half : item.z + k * step + half;
        const center: [number, number, number] = [item.x, item.y, z];
        library.forEach((mesh, i) => out.push({
          shape: 'box', center, size: box, yaw: item.rotation + (back ? 180 : 0), pitch, color: mesh.color, opacity: 1,
          mesh: { key: mesh.key, part: mesh, origin: center }, detail: i > 0,
        }));
      }
      break;
    }
    case 'table_round': {
      const diameter = num(p.diameter, 1.8);
      const seats = Math.max(0, Math.round(num(p.seats, 10)));
      const r = diameter / 2 + CHAIR_ZONE_M / 2;
      table(true, diameter, diameter, tableDressing(p), Array.from({ length: seats }, (_, k) => {
        const a = (k / seats) * 360;
        const ar = (a * Math.PI) / 180;
        return {
          chairAt: [Math.cos(ar) * r, Math.sin(ar) * r], edgeAt: [(Math.cos(ar) * diameter) / 2, (Math.sin(ar) * diameter) / 2], face: a + 180,
        };
      }));
      break;
    }
    case 'table_rect': {
      const length = num(p.length, 1.8);
      const width = num(p.width, 0.8);
      const perSide = Math.max(0, Math.round(num(p.seats_per_side, 3)));
      const sides = Math.max(0, Math.round(num(p.sides, 2)));
      const seats: { chairAt: [number, number]; edgeAt: [number, number]; face: number }[] = [];
      for (let side = 0; side < Math.min(2, sides); side++) {
        const sign = side === 0 ? 1 : -1;
        for (let k = 0; k < perSide; k++) {
          const ly = -length / 2 + ((k + 0.5) * length) / perSide;
          seats.push({ chairAt: [sign * (width / 2 + CHAIR_ZONE_M / 2), ly], edgeAt: [(sign * width) / 2, ly], face: side === 0 ? 180 : 0 });
        }
      }
      table(false, width, length, tableDressing(p), seats);
      break;
    }
    case 'dance_floor': {
      const length = num(p.length, 6);
      const width = num(p.width, 6);
      // Z nawierzchnią (u407) — płyta w kolorze nawierzchni, wzór albo próbka ze zdjęcia na wierzchu (`itemFloorTop`).
      const surface = itemFloor(item);
      add('box', length / 2, 0, DANCE_FLOOR_TOP_M / 2, length, width, DANCE_FLOOR_TOP_M, surface ? floorColor(surface) : color, { opacity: surface ? 1 : 0.8 });
      break;
    }
    case 'buffet': {
      const length = num(p.length, 2.4);
      const width = num(p.width, 0.8);
      const height = num(p.height, 0.9);
      add('box', 0, 0, height / 2, width, length, height, CLOTH);
      // Bemary, ekspres do kawy, szklanki i patery z ciastem (u540) — bryły z `visualizationTableware.ts`, kolory z ról.
      const dress = tableDressing({});
      for (const slot of buffetLayout(p)) tableware(buffetWareMeshes(slot.ware, slot.scale, slot.count, slot.cols), dress, 0, slot.ly, height, 0);
      break;
    }
    case 'seating': {
      // Krzesła jak przy stołach (u402): rodzaj i kolor z ustawień rzędów.
      const dress = tableDressing(p);
      const chairs = chairMeshes(dress.chair);
      for (const c of seatingChairs(item)) tableware(chairs, dress, c.lx, c.ly, 0, c.face);
      break;
    }
    case 'decor': {
      const height = num(p.height, 1);
      const fill = typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : color;
      add(p.shape === 'cylinder' ? 'cylinder' : 'box', 0, 0, item.z + height / 2, num(p.depth, 1), num(p.width, 1), height, fill);
      break;
    }
    case 'column':
      add(p.shape === 'cylinder' ? 'cylinder' : 'box', 0, 0, ceiling / 2, num(p.depth, 0.4), num(p.width, 0.4), ceiling);
      break;
    case 'composition': {
      if (!item.decor) {
        add('cylinder', 0, 0, item.z + 0.25, 0.3, 0.3, 0.5, color, { opacity: 0.5 });
        break;
      }
      const key = decorKey(item.decor);
      decorParts(item.decor, 'editor').forEach((part, i) => {
        const cx = (part.min[0] + part.max[0]) / 2;
        const cy = (part.min[1] + part.max[1]) / 2;
        out.push({
          shape: 'box', center: [item.x + cx * c - cy * s, item.y + cx * s + cy * c, item.z + (part.min[2] + part.max[2]) / 2],
          size: [part.max[0] - part.min[0], part.max[1] - part.min[1], part.max[2] - part.min[2]],
          yaw: item.rotation, pitch: 0, color: part.color, opacity: part.opacity,
          mesh: { key: `${key}:${i}`, part, origin: [item.x, item.y, item.z] },
        });
      });
      break;
    }
    case 'window': {
      const height = num(p.height, 1.5);
      add('box', 0, 0, num(p.sill, 0.9) + height / 2, 0.1, num(p.width, 1.5), height, color, { opacity: 0.55 });
      break;
    }
    case 'door': {
      const height = num(p.height, 2.1);
      add('box', 0, 0, height / 2, 0.12, num(p.width, 1), height);
      break;
    }
    case 'audience':
      // Powierzchnia predykcji: płaska strefa na podłodze (siedząca — niebieska, stojąca — pomarańczowa).
      add('box', 0, 0, 0.012, num(p.length, 10), num(p.width, 8), 0.02, p.ear === 'standing' ? STANDING : color, { opacity: 0.32 });
      break;
    case 'speaker_line':
      add('box', 0, 0, 0.02, 0.08, num(p.length, 8), 0.03, color);
      break;
    case 'prop': {
      // Gotowy model z pliku CAD producenta (telewizor Sony FW-85BZ40L, u417) — po wczytaniu; dołem na wysokości elementu,
      // ramka z wymiarów modelu (wymiary na karcie mogą być np. z opakowania).
      const model = libraryModel(entry, 'prop');
      const library = model ? libraryMeshes(model) : [];
      if (!model || !library.length) {
        add('box', 0, 0, item.z + size.h / 2, size.d, size.w, size.h);
        break;
      }
      const lib = LIBRARY_MODELS[model].size;
      const center: [number, number, number] = [item.x, item.y, item.z + lib.h / 2];
      library.forEach((mesh, i) => out.push({
        shape: 'box', center, size: [lib.d, lib.w, lib.h], yaw: item.rotation, pitch: 0, color: mesh.color, opacity: 1,
        mesh: { key: mesh.key, part: mesh, origin: center }, detail: i > 0,
      }));
      break;
    }
    case 'mirror_ball': {
      // Kula lustrzana (u452): lusterka, pręt, silnik i łańcuch (u555); punkt zawieszenia na wysokości elementu.
      const d = mirrorBallDiameter(item, entry);
      parts(mirrorBallMeshes(d, mirrorBallMotorOf(item, d), mirrorBallChainOf(item)), 0, 0, item.z);
      break;
    }
    case 'stanchion':
      // Słupki z kordonem (u454): słupki w rzędzie, kordony między nimi.
      parts(stanchionMeshes(stanchionOf(item)), 0, 0, item.z);
      break;
    case 'furniture':
      // Meble i parawany (u471): bryła z rodzaju, wymiarów (karta albo typowe) i ustawień; spód na wysokości elementu.
      parts(furnitureMeshes(furnitureOf(item, entry)), 0, 0, item.z);
      break;
    case 'attraction':
      // Atrakcje (u477): stół do gry, koło, fotolustro z lampą albo ścianka; spód na wysokości elementu.
      parts(attractionMeshes(attractionOf(item, entry)), 0, 0, item.z);
      break;
    case 'scenery':
      // Scenografia (u523): płyta z obrysu z nadrukiem; spód na wysokości elementu.
      parts(sceneryMeshes(sceneryOf(item)), 0, 0, item.z);
      break;
    case 'banner': {
      // Plakat (u557): tkanina — pierwsza bryła, grafika na jej froncie (`itemScreen`); tunele z rurkami, obejmy i przedłużki
      // od górnej krawędzi (wysokość elementu); pod przedłużkami statywy Gravity (płyta WB 431 B, sztyca TLS P 431) od podłogi albo
      // podwyższenia (`support`, `standSupport`).
      const spec = bannerOf(item);
      const t = BANNER.fabric;
      add('box', -t / 2, 0, item.z - spec.height / 2, t, spec.width, spec.height, BANNER.colors.front);
      parts(bannerMeshes(spec), 0, 0, item.z, true);
      for (const { y } of bannerStands(spec)) parts(standMeshes(bannerPoleTop(item.z) - support, 'tls'), BANNER_POLE_X, y, support, true);
      break;
    }
    case 'person':
      // Postać (u472): postać z instrumentem; stopy na wysokości elementu.
      parts(personMeshes(personOf(item)), 0, 0, item.z);
      break;
    case 'dancers': {
      // Bawiący się goście (u559): obrys parkietu na podłodze, osoby z układu — siatka postawy w skali wzrostu, obrócona o kierunek
      // osoby, ubranie w kolorze osoby (wspólne siatki rysowane jako instancje).
      const spec = dancersOf(item);
      const B = DANCERS.border;
      const z = item.z + B.height / 2;
      add('box', 0, (spec.width - B.width) / 2, z, spec.length, B.width, B.height, B.color);
      add('box', 0, -(spec.width - B.width) / 2, z, spec.length, B.width, B.height, B.color);
      add('box', (spec.length - B.width) / 2, 0, z, B.width, spec.width - 2 * B.width, B.height, B.color);
      add('box', -(spec.length - B.width) / 2, 0, z, B.width, spec.width - 2 * B.width, B.height, B.color);
      for (const dancer of dancersLayout(spec).people) {
        const k = dancer.height / PEOPLE.base;
        const origin: [number, number, number] = [item.x + dancer.x * c - dancer.y * s, item.y + dancer.x * s + dancer.y * c, item.z];
        const yaw = item.rotation + dancer.yaw;
        const cy = Math.cos((yaw * Math.PI) / 180);
        const sy = Math.sin((yaw * Math.PI) / 180);
        for (const mesh of dancerMeshes(dancer.pose, dancer.body, dancer.dress)) {
          const mx = ((mesh.min[0] + mesh.max[0]) / 2) * k;
          const my = ((mesh.min[1] + mesh.max[1]) / 2) * k;
          out.push({
            shape: 'box', center: [origin[0] + mx * cy - my * sy, origin[1] + mx * sy + my * cy, item.z + ((mesh.min[2] + mesh.max[2]) / 2) * k],
            size: [(mesh.max[0] - mesh.min[0]) * k, (mesh.max[1] - mesh.min[1]) * k, (mesh.max[2] - mesh.min[2]) * k], yaw, pitch: 0,
            color: dancerPartColor(mesh.color, dancer), opacity: 1, mesh: { key: mesh.key, part: mesh, origin, scale: k }, detail: true,
          });
        }
      }
      break;
    }
    case 'projection_screen':
      // Ekran zwijany z sufitu (u475): kaseta (maskownica) na suficie na wysokości elementu, płótno w dół.
      parts(rollScreenMeshes(rollScreenOf(item), item.z), 0, 0, item.z);
      break;
    case 'tv': {
      // Telewizor (u460): obudowa z ramką i szybą (Sony — gotowy model z pliku producenta, gdy wczytany) na stojaku, nóżkach,
      // uchwycie ściennym albo na kratownicy (u578), pochylona o `tilt` wokół osi pochyłu; pierwsza część — obudowa.
      const spec = tvOf(item, entry);
      const model = spec.model ? libraryModel(entry, 'prop') : null;
      const library = model ? libraryMeshes(model) : [];
      const [bx, bz] = tvTilted(spec, spec.x, spec.center);
      if (library.length) {
        const center: [number, number, number] = [item.x + bx * c, item.y + bx * s, item.z + bz];
        library.forEach((mesh, i) => out.push({
          shape: 'box', center, size: [spec.d, spec.w, spec.h], yaw: item.rotation, pitch: spec.tilt, color: mesh.color, opacity: 1,
          mesh: { key: mesh.key, part: mesh, origin: center }, detail: i > 0,
        }));
      } else if (spec.model) {
        // Model jeszcze się wczytuje — obudowa jako prostopadłościan.
        add('box', bx, 0, item.z + bz, spec.d, spec.w, spec.h, '#17181b', { pitch: spec.tilt });
      }
      parts(tvMeshes(spec), 0, 0, item.z, spec.model);
      break;
    }
    case 'dj_booth': {
      // Stanowisko „na jednej nodze” (u450): blat z kompletem (2 × RP-8000 MK2, DJM-900NXS, DDJ-XP2 na plexi), kolumna, podstawa.
      if (djBoothLook(entry) === 'one-leg') {
        const first = out.length;
        parts(djBoothMeshes(size.w, size.d, size.h), 0, 0, item.z);
        for (let i = first; i < out.length; i++) if (out[i].color === DJ_BOOTH.colors.plexi) out[i].opacity = DJ_BOOTH.plexiOpacity;
        break;
      }
      // Stół Gravity FDJT 01 (u560): stół z półkami (część główna), laptop i urządzenia na blacie.
      if (djBoothLook(entry) === 'gravity') {
        const spec = djDeskOf(item);
        for (const part of djDeskParts(spec)) parts(djDeskPartMeshes(spec, part), 0, 0, item.z + djDeskPartZ(spec, part), part !== 'desk');
        break;
      }
      add('box', 0, 0, item.z + size.h / 2, size.d, size.w, size.h);
      break;
    }
    default:
      add('box', 0, 0, item.z + size.h / 2, size.d, size.w, size.h);
      break;
  }
  return out;
}

/**
 * Bryły głośnika Meyer Sound (`visualizationMeyer.ts`): siatki skrzyń, ram MG-MINA/LINA i MG-LEOPARD/900 oraz wózka MCF-900
 * (modele z plików CAD producenta, do ich wczytania — bryły z rysunków), łączniki GuideALinks jako pręty po obu stronach skrzyń.
 * Pierwsza część każdej skrzyni to skrzynia (pokrycie, zaznaczanie), dalsze części, rama, wózek i łączniki — `detail`.
 */
function meyerSolids(item: SceneItem, rig: MeyerRig, out: SceneSolid[], cabinets: SpeakerCabinet[] | null) {
  const t = (item.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const at = (lx: number, ly: number, lz: number): [number, number, number] => [item.x + lx * c - ly * s, item.y + lx * s + ly * c, item.z + lz];
  const meshes = meyerMeshes(rig.model);
  const size: [number, number, number] = [rig.cabinet.depth, rig.cabinet.overall, rig.cabinet.height];
  // Olinowanie MRK-900 900-LFC (łączniki i sworznie z pliku CAD, w układzie skrzyni) — gdy włączone; bez niego same uchwyty.
  const rigging = rig.rigging ? meyerMeshes('rig-900') : [];
  // Skrzynia tyłem w stosie (u437) — obrócona o 180° wokół swojego środka (z olinowaniem); grono zawsze przodem (`cabinets` — `null`).
  rig.cabinets.forEach((pose, k) => {
    const center = at(pose.x, 0, pose.z);
    const back = cabinets?.[k]?.rear === true;
    const yaw = item.rotation + (back ? 180 : 0);
    const pitch = back ? -pose.a : pose.a;
    meshes.forEach((mesh, i) => out.push({
      shape: 'box', center, size, yaw, pitch, color: mesh.color, opacity: 1,
      mesh: { key: mesh.key, part: mesh, origin: center }, detail: i > 0,
    }));
    rigging.forEach((mesh) => out.push({
      shape: 'box', center, size, yaw, pitch, color: mesh.color, opacity: 1,
      mesh: { key: mesh.key, part: mesh, origin: center }, detail: true,
    }));
  });
  if (rig.grid) {
    const g = rig.grid;
    const box = MEYER_GRID_BOXES[g.model];
    const [cx, cz] = meyerGridPoint(g, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2);
    const origin = at(g.x, 0, g.z);
    for (const mesh of meyerMeshes(g.model === 'MG-LEOPARD/900' ? 'grid-900' : 'grid')) {
      out.push({
        shape: 'box', center: at(cx, 0, cz), size: [box.x1 - box.x0, box.half * 2, box.z1 - box.z0],
        yaw: item.rotation + (g.reversed ? 180 : 0), pitch: g.reversed ? -g.a : g.a, color: mesh.color, opacity: 1,
        mesh: { key: mesh.key, part: mesh, origin }, detail: true,
      });
    }
  }
  if (rig.caster) {
    const pose = rig.caster;
    const box = MEYER_CASTER.box;
    const [cx, cz] = meyerPoint(pose, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2);
    const origin = at(pose.x, 0, pose.z);
    for (const mesh of meyerMeshes('caster-900')) {
      out.push({
        shape: 'box', center: at(cx, 0, cz), size: [box.x1 - box.x0, box.half * 2, box.z1 - box.z0], yaw: item.rotation, pitch: pose.a,
        color: mesh.color, opacity: 1, mesh: { key: mesh.key, part: mesh, origin }, detail: true,
      });
    }
  }
  // Jarzmo MYA-MINA/LINA (pionowo w osi obrotu), płytka MPA (z kątem skrzyń), uchwyt U (od u444 w obu ustawieniach, ze śrubami)
  // i adapter na sztycę (u438).
  const hw = rig.hardware;
  if (hw) {
    const piece = (kind: MeyerHardwareMesh, x: number, z: number, a: number) => {
      const box = meyerHardwareBox(kind);
      const [cx, cz] = meyerPoint({ x, z, a }, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2);
      const origin = at(x, 0, z);
      for (const mesh of meyerHardwareMeshes(kind)) {
        out.push({
          shape: 'box', center: at(cx, 0, cz), size: [box.x1 - box.x0, box.half * 2, box.z1 - box.z0], yaw: item.rotation, pitch: a,
          color: mesh.color, opacity: 1, mesh: { key: mesh.key, part: mesh, origin }, detail: true,
        });
      }
    };
    if (hw.kind === 'mya') piece(hw.inverted ? 'yoke-down' : 'yoke', hw.pivot[0], hw.pivot[1], 0);
    else piece(`ubracket${hw.hung ? '-hung' : ''}${hw.reversed ? '-back' : ''}` as MeyerHardwareMesh, 0, hw.base, 0);
    // Śruby uchwytu U w punktach dolnej skrzyni (u444).
    for (const [x, z] of hw.bolts) piece('ubolt', x, z, 0);
    if (hw.plate) piece(hw.plate.kind, hw.plate.pose.x, hw.plate.pose.z, hw.plate.pose.a);
    if (hw.adapter) piece('adapter', 0, 0, 0);
  }
  for (const link of rig.links) {
    const dx = link.to[0] - link.from[0];
    const dz = link.to[1] - link.from[1];
    const length = Math.hypot(dx, dz);
    if (length < 1e-4) continue;
    // Pręt wzdłuż osi „w górę” bryły pochylonej tak, by oś szła od sworznia do sworznia.
    const pitch = (Math.atan2(dx, dz) * 180) / Math.PI;
    for (const side of [1, -1]) {
      out.push({
        shape: 'box', center: at((link.from[0] + link.to[0]) / 2, side * MEYER_LINK.offset, (link.from[1] + link.to[1]) / 2),
        size: [MEYER_LINK.width, MEYER_LINK.thickness, length + MEYER_LINK.width], yaw: item.rotation, pitch,
        color: MEYER_LINK.color, opacity: 1, detail: true,
      });
    }
  }
}

/**
 * Obicie sceny (jak `stage_cover_mesh` w wizualizatorze). Boki: wysłona — panel od podłogi do ramy podestów i fałdy co 12 cm; koc
 * i HIPS (u401) — jednolity gładki panel na całą długość boku (koc 10 mm, HIPS 6 mm), bez łączeń podestów, do wierzchu sceny.
 * Wierzch (`top`, u401): koc albo HIPS — płyta 3,5 mm na całym wierzchu, bez łączeń podestów; przy bokach z kocem / HIPS-em
 * sięga do ich zewnętrznej strony, przy wysłonie i bez obicia — do krawędzi podestów. Front x = 0, scena w stronę −x,
 * boki y = ±szerokość/2.
 */
function stageCoverSolids(
  cover: ReturnType<typeof stageCover>, sides: ReturnType<typeof stageCoverSides>, color: string, top: ReturnType<typeof stageTopCover>,
  topColor: string, layout: ReturnType<typeof stageDecks>, height: number,
  add: (shape: SceneSolid['shape'], lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, fill?: string) => void,
) {
  const { width, depth } = layout;
  const t = 0.01;
  const panels = cover === 'molton' || cover === 'hips';
  const thick = cover === 'hips' ? 0.006 : t;
  if (cover !== 'none') {
    const z0 = 0.005;
    const z1 = panels ? height + (top !== 'none' ? STAGE_TOP_COVER[1] : 0.002) : Math.max(height - 0.002, 0.012);
    const zc = (z0 + z1) / 2;
    const zh = z1 - z0;
    // Krawędź: oś panelu (y — wzdłuż frontu / tyłu, x — wzdłuż boku), położenie w poprzek, od, do, strona na zewnątrz.
    const edges: { axis: 'x' | 'y'; at: number; from: number; to: number; out: number }[] = [
      { axis: 'y', at: t / 2 + 0.001, from: -width / 2 - t, to: width / 2 + t, out: 1 },
    ];
    if (sides !== 'front') {
      edges.push({ axis: 'x', at: width / 2 + t / 2 + 0.001, from: -depth, to: 0, out: 1 });
      edges.push({ axis: 'x', at: -width / 2 - t / 2 - 0.001, from: -depth, to: 0, out: -1 });
    }
    if (sides === 'all') edges.push({ axis: 'y', at: -depth - t / 2 - 0.001, from: -width / 2 - t, to: width / 2 + t, out: -1 });
    const panel = (axis: 'x' | 'y', at: number, a: number, b: number, th: number) => {
      if (b - a <= 1e-4) return;
      if (axis === 'y') add('box', at, (a + b) / 2, zc, th, b - a, zh, color);
      else add('box', (a + b) / 2, at, zc, b - a, th, zh, color);
    };
    for (const edge of edges) {
      panel(edge.axis, edge.at, edge.from, edge.to, thick);
      if (cover === 'skirt') {
        for (let k = edge.from + SKIRT_PLEAT / 2; k < edge.to - 0.02; k += SKIRT_PLEAT) {
          panel(edge.axis, edge.at + edge.out * (t / 2 + 0.008), k - 0.025, k + 0.025, 0.016);
        }
      }
    }
  }
  if (top !== 'none') {
    const o = panels ? 0.001 + t / 2 + thick / 2 : 0;
    const x0 = -depth - (sides === 'all' ? o : 0);
    const y = width / 2 + (sides !== 'front' ? o : 0);
    const [b, z] = STAGE_TOP_COVER;
    add('box', (x0 + o) / 2, 0, height + (b + z) / 2, o - x0, 2 * y, z - b, topColor);
  }
}

/** Ucho trójkątów wielokąta (podłoga części sal): indeksy wierzchołków, wielokąt prosty, dowolny kierunek obiegu. */
export function triangulatePolygon(points: [number, number][]): number[] {
  const n = points.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    area += x0 * y1 - x1 * y0;
  }
  const ccw = area > 0;
  const idx = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  const cross = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p: number[], a: number[], b: number[], c: number[]) => {
    const d1 = cross(a, b, p);
    const d2 = cross(b, c, p);
    const d3 = cross(c, a, p);
    return ccw ? d1 >= 0 && d2 >= 0 && d3 >= 0 : d1 <= 0 && d2 <= 0 && d3 <= 0;
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length];
      const ib = idx[i];
      const ic = idx[(i + 1) % idx.length];
      const a = points[ia];
      const b = points[ib];
      const c = points[ic];
      const turn = cross(a, b, c);
      if (ccw ? turn <= 0 : turn >= 0) continue;
      if (idx.some((j) => j !== ia && j !== ib && j !== ic && inside(points[j], a, b, c))) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

// MARK: Stawianie na stołach i przyciąganie do ścian

/** Przód grafiki przed frontem elementu [m] — żeby nie migotała z jego ścianą. */
const SCREEN_GAP_M = 0.003;
/** Wysokość płyty parkietu [m]. */
const DANCE_FLOOR_TOP_M = 0.02;

/**
 * Wierzch parkietu z nawierzchnią (u407): narożniki w układzie rzutu — lewy dół, prawy dół, prawy góra, lewy góra patrząc z góry
 * wzdłuż parkietu (długość w prawo) — tuż nad płytą, długość, szerokość i nawierzchnia (wzór albo próbka ze zdjęcia powtarzana
 * na wierzchu jak na podłodze sali); `null` — parkiet bez nawierzchni.
 */
export function itemFloorTop(item: SceneItem): {
  corners: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
  length: number; width: number; floor: SceneFloor;
} | null {
  const floor = itemFloor(item);
  if (!floor) return null;
  const length = num(item.params.length, 6);
  const width = num(item.params.width, 6);
  const t = (item.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const z = item.z + DANCE_FLOOR_TOP_M + SCREEN_GAP_M;
  const at = (lx: number, ly: number): [number, number, number] => [item.x + lx * c - ly * s, item.y + lx * s + ly * c, z];
  return { corners: [at(0, -width / 2), at(length, -width / 2), at(length, width / 2), at(0, width / 2)], length, width, floor };
}

/**
 * Front elementu z grafiką (`params.image`, u398): ekran LED, inny sprzęt (np. telewizor), ścianka. Narożniki w układzie rzutu
 * (x, y, wysokość) — lewy dół, prawy dół, prawy góra, lewy góra, patrząc na front; `width`/`height` — wymiary frontu.
 * Front to przednia ściana pierwszej bryły elementu (kierunek elementu). `null` — element bez frontu na grafikę.
 */
export function itemScreen(item: SceneItem, entry: SceneCatalogEntry | null): {
  corners: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
  width: number; height: number;
} | null {
  if (!canHaveGraphic(item)) return null;
  // Ekran zwijany z sufitu (u475): grafika na białej powierzchni obrazu; zwinięty — bez grafiki.
  if (item.kind === 'projection_screen') {
    const r = rollScreenImage(rollScreenOf(item), item.z);
    if (!r) return null;
    const t = (item.rotation * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const fx = r.x + SCREEN_GAP_M;
    const at = (ly: number, lz: number): [number, number, number] => [item.x + fx * c - ly * s, item.y + fx * s + ly * c, item.z + lz];
    return { corners: [at(r.y0, r.z0), at(r.y1, r.z0), at(r.y1, r.z1), at(r.y0, r.z1)], width: r.y1 - r.y0, height: r.z1 - r.z0 };
  }
  // Telewizor (u460): grafika na szybie (w ramce), pochylona razem z telewizorem (u578).
  if (item.kind === 'tv') {
    const spec = tvOf(item, entry);
    const r = tvScreenRect(spec);
    const t = (item.rotation * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const fx = r.x + SCREEN_GAP_M;
    const at = (ly: number, lz: number): [number, number, number] => {
      const [lx, z] = tvTilted(spec, fx, lz);
      return [item.x + lx * c - ly * s, item.y + lx * s + ly * c, item.z + z];
    };
    return { corners: [at(r.y0, r.z0), at(r.y1, r.z0), at(r.y1, r.z1), at(r.y0, r.z1)], width: r.y1 - r.y0, height: r.z1 - r.z0 };
  }
  const solid = sceneItemSolids(item, entry)[0];
  // Model z szybą (telewizor Sony, u417): grafika na szybie w ramce, nie na całym przodzie.
  const model = item.kind === 'prop' ? libraryModel(entry, 'prop') : null;
  const glass = model ? LIBRARY_MODELS[model].screen : undefined;
  if (solid?.mesh && glass) {
    const t = (solid.yaw * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const [cx, cy, cz] = solid.center;
    const fx = glass.x + SCREEN_GAP_M;
    // Patrząc na front, lewa strona widza to prawa strona modelu (y0), prawa — lewa (y1).
    const at = (ly: number, lz: number): [number, number, number] => [cx + fx * c - ly * s, cy + fx * s + ly * c, cz + lz];
    return {
      corners: [at(glass.y0, glass.z0), at(glass.y1, glass.z0), at(glass.y1, glass.z1), at(glass.y0, glass.z1)],
      width: glass.y1 - glass.y0, height: glass.z1 - glass.z0,
    };
  }
  if (!solid || solid.shape !== 'box' || solid.mesh) return null;
  const [depth, width, height] = solid.size;
  const t = (solid.yaw * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const fx = solid.center[0] + c * (depth / 2 + SCREEN_GAP_M);
  const fy = solid.center[1] + s * (depth / 2 + SCREEN_GAP_M);
  const z0 = solid.center[2] - height / 2;
  const z1 = solid.center[2] + height / 2;
  // Patrząc na front, prawa strona widza to lewa strona elementu (+ly).
  const at = (side: number, z: number): [number, number, number] => [fx - s * side * (width / 2), fy + c * side * (width / 2), z];
  return { corners: [at(-1, z0), at(1, z0), at(1, z1), at(-1, z1)], width, height };
}


/**
 * Wspólny obraz na kilka ekranów (u461, jak media serwer albo procesor LED z jednym źródłem): ekrany z tym samym kluczem
 * `params.image_span` i tą samą grafiką. Kolejność od lewej do prawej widza — wzdłuż średniego kierunku „w prawo” frontów
 * (rzut środków); ekrany nachodzące na siebie w tym rzucie (jeden nad drugim) — w jednej kolumnie. Szerokość obrazu to suma
 * szerokości kolumn (ekrany obok siebie bez przerw, ekran pochylony — swoją szerokością), wysokość — od najniższego spodu do
 * najwyższego wierzchu. Pojedynczy ekran — cały obraz (jak bez wspólnego obrazu). Z przerwami (u497, `image_gaps` na którymkolwiek
 * ekranie zestawu) — każdy ekran w miejscu ze środka swojego rzutu, swoją szerokością: obraz od skrajnej lewej do skrajnej prawej
 * krawędzi, przerwy między ekranami są jego częścią (niewidoczną). `gap` — największa przerwa między kolumnami [m].
 */
export function screenSpans(items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null): Map<string, ScreenSpan> {
  type Front = { id: string; corners: [number, number, number][]; width: number };
  const sets = new Map<string, Front[]>();
  const withGaps = new Set<string>();
  for (const item of items) {
    const key = itemSpan(item);
    if (!key) continue;
    const screen = itemScreen(item, entryOf(item));
    if (!screen || !(screen.width > 0) || !(screen.height > 0)) continue;
    const id = `${key}|${itemGraphic(item)}`;
    const list = sets.get(id) ?? [];
    list.push({ id: item.id, corners: screen.corners, width: screen.width });
    sets.set(id, list);
    if (itemSpanGaps(item)) withGaps.add(id);
  }
  const out = new Map<string, ScreenSpan>();
  for (const [setId, list] of sets) {
    let rx = 0;
    let ry = 0;
    for (const f of list) {
      const dx = f.corners[1][0] - f.corners[0][0];
      const dy = f.corners[1][1] - f.corners[0][1];
      const l = Math.hypot(dx, dy);
      if (l > 1e-9) { rx += dx / l; ry += dy / l; }
    }
    const rl = Math.hypot(rx, ry);
    [rx, ry] = rl > 1e-9 ? [rx / rl, ry / rl] : [1, 0];
    const rows = list.map((f) => {
      const p0 = f.corners[0][0] * rx + f.corners[0][1] * ry;
      const p1 = f.corners[1][0] * rx + f.corners[1][1] * ry;
      const zs = f.corners.map((c) => c[2]);
      return { id: f.id, lo: Math.min(p0, p1), hi: Math.max(p0, p1), w: f.width, z0: Math.min(...zs), z1: Math.max(...zs) };
    }).sort((p, q) => (p.lo + p.hi) - (q.lo + q.hi) || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
    const columns: { lo: number; hi: number; w: number; rows: typeof rows }[] = [];
    for (const row of rows) {
      const col = columns[columns.length - 1];
      const overlap = col ? Math.min(col.hi, row.hi) - Math.max(col.lo, row.lo) : -1;
      if (col && overlap > 0.5 * Math.min(col.hi - col.lo, row.hi - row.lo)) {
        col.lo = Math.min(col.lo, row.lo);
        col.hi = Math.max(col.hi, row.hi);
        col.w = Math.max(col.w, row.w);
        col.rows.push(row);
      } else {
        columns.push({ lo: row.lo, hi: row.hi, w: row.w, rows: [row] });
      }
    }
    const Z0 = Math.min(...rows.map((r) => r.z0));
    const H = Math.max(...rows.map((r) => r.z1)) - Z0;
    let gap = 0;
    for (let k = 1; k < columns.length; k += 1) {
      const a = columns[k - 1];
      const b = columns[k];
      gap = Math.max(gap, ((b.lo + b.hi) / 2 - b.w / 2) - ((a.lo + a.hi) / 2 + a.w / 2));
    }
    gap = Math.round(gap * 1000) / 1000;
    if (withGaps.has(setId)) {
      // Z przerwami (u497): ekran w miejscu ze środka rzutu, swoją szerokością.
      const left = Math.min(...rows.map((r) => (r.lo + r.hi) / 2 - r.w / 2));
      const W = Math.max(...rows.map((r) => (r.lo + r.hi) / 2 + r.w / 2)) - left;
      for (const row of rows) {
        const u0 = (row.lo + row.hi) / 2 - row.w / 2 - left;
        out.set(row.id, { part: [u0 / W, (row.z0 - Z0) / H, (u0 + row.w) / W, (row.z1 - Z0) / H], canvas: [W, H], gap });
      }
      continue;
    }
    const W = columns.reduce((sum, col) => sum + col.w, 0);
    let u = 0;
    for (const col of columns) {
      for (const row of col.rows) {
        const u0 = u + (col.w - row.w) / 2;
        out.set(row.id, { part: [u0 / W, (row.z0 - Z0) / H, (u0 + row.w) / W, (row.z1 - Z0) / H], canvas: [W, H], gap });
      }
      u += col.w;
    }
  }
  return out;
}

/**
 * Okno / drzwi przy najbliższej ścianie (do `maxDistance` m): punkt na ścianie i kierunek prostopadły do niej. Ściany —
 * płaska lista odcinków (x1, y1, x2, y2).
 */
export function snapToWall(x: number, y: number, walls: number[], maxDistance = 0.8): { x: number; y: number; rotation: number } | null {
  let best: { x: number; y: number; rotation: number; d: number } | null = null;
  for (let i = 0; i + 3 < walls.length; i += 4) {
    const [ax, ay, bx, by] = [walls[i], walls[i + 1], walls[i + 2], walls[i + 3]];
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy;
    if (len2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
    const px = ax + vx * t;
    const py = ay + vy * t;
    const d = Math.hypot(x - px, y - py);
    if (d <= maxDistance && (!best || d < best.d)) {
      const angle = (Math.atan2(vy, vx) * 180) / Math.PI + 90;
      const normalized = ((angle % 360) + 540) % 360 - 180;
      best = { x: Math.round(px * 1000) / 1000, y: Math.round(py * 1000) / 1000, rotation: Math.round(normalized * 100) / 100, d };
    }
  }
  return best ? { x: best.x, y: best.y, rotation: best.rotation } : null;
}

/** Zakres sali [x0, y0, x1, y1]: linie rzutu, obrysy części rzutu albo sala z wymiarów (z obszarami); `null` — brak sali. */
export function venueBounds(
  lines: { zakres: [number, number, number, number] } | null, parts: { outline: [number, number][] }[], room: SceneRoom | null | undefined,
  shapes?: SceneRoomShape[] | null,
): [number, number, number, number] | null {
  if (lines) return lines.zakres;
  const pts = parts.flatMap((p) => p.outline);
  if (pts.length) {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  return room ? roomBounds(room, shapes) : null;
}
