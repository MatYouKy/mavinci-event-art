/*
 * Nakrycie stołów w wizualizacjach (u402, `docs/wizualizator.md` → „Nakrycie stołów”): obrus (do ziemi, ze zwisem 30 cm, bez
 * obrusa) i jego kolor, krzesła (bankietowe, chiavari, w pokrowcu — z szarfą albo bez) i ich kolor oraz przy każdym miejscu:
 * podkładka pod talerz (z magazynu, np. „Podstawka plastikowa pod talerz …”, albo tylko w widoku), talerze, serwetka
 * (złożenie, kolor), sztućce i kieliszki (wino, woda, szampan — kieliszki do szampana z magazynu albo tylko w widoku).
 * Ustawienia są parametrami stołu (`table_round`, `table_rect`); sprzęt z magazynu (podkładki, kieliszki) liczy się
 * w zapotrzebowaniu: sztuk tyle, ile miejsc przy stole.
 * Te same reguły: Mac `Visualizations/VisualizationTableware.swift`, wizualizator `cad-service/mavinci_cad/tableware.py`.
 * Siatki: krzesło — przodem w +x, środek siedziska nad (0, 0), podłoga w z = 0; nakrycie — x od krawędzi stołu w głąb blatu,
 * y w lewo patrząc z krzesła, z = 0 na blacie. Części według roli (kolor z ustawień stołu; w edytorze — instancje).
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneParamValue } from './visualizationScene';
import { Piece, cached, mm } from './visualizationStructures';

type V3 = [number, number, number];

export type TableCloth = 'floor' | 'drop' | 'none';
export type ChairStyle = 'banquet' | 'chiavari' | 'cover';
export type PlateSet = 'none' | 'flat' | 'soup';
export type ChargerLook = 'none' | 'rim' | 'beads';
export type NapkinFold = 'none' | 'plate' | 'fan' | 'side';
export type CutlerySet = 'none' | 'silver' | 'gold' | 'black';
/** Rola części siatki: krzesło (`body` — obicie / rama w kolorze krzesła, `trim` — rama, poduszka albo szarfa) i nakrycie. */
export type TableRole = 'body' | 'trim' | 'charger' | 'plate' | 'napkin' | 'cutlery' | 'glass';

export const TABLE_CLOTHS: { value: TableCloth; label: string }[] = [
  { value: 'floor', label: 'Do ziemi' },
  { value: 'drop', label: 'Ze zwisem 30 cm' },
  { value: 'none', label: 'Bez obrusa' },
];
export const CHAIR_STYLES: { value: ChairStyle; label: string }[] = [
  { value: 'banquet', label: 'Bankietowe' },
  { value: 'chiavari', label: 'Chiavari' },
  { value: 'cover', label: 'W pokrowcu' },
];
export const PLATE_SETS: { value: PlateSet; label: string }[] = [
  { value: 'none', label: 'Bez talerzy' },
  { value: 'flat', label: 'Talerz płytki' },
  { value: 'soup', label: 'Płytki i głęboki' },
];
export const CHARGER_LOOKS: { value: ChargerLook; label: string }[] = [
  { value: 'none', label: 'Bez podkładki' },
  { value: 'rim', label: 'Gładka z rantem' },
  { value: 'beads', label: 'Z kulkami na rancie' },
];
export const NAPKIN_FOLDS: { value: NapkinFold; label: string }[] = [
  { value: 'none', label: 'Bez serwetek' },
  { value: 'plate', label: 'Złożona na talerzu' },
  { value: 'fan', label: 'Stojąca na talerzu' },
  { value: 'side', label: 'Z lewej, pod widelcem' },
];
export const CUTLERY_SETS: { value: CutlerySet; label: string }[] = [
  { value: 'none', label: 'Bez sztućców' },
  { value: 'silver', label: 'Srebrne' },
  { value: 'gold', label: 'Złote' },
  { value: 'black', label: 'Czarne' },
];
export const CUTLERY_COLORS: Record<Exclude<CutlerySet, 'none'>, string> = { silver: '#c9cdd2', gold: '#c9a227', black: '#2b2c30' };

/** Kolory i wymiary nakrycia [m]. */
export const TABLE_WARE = {
  clothColor: '#f4f1ea',
  chairColor: '#3d3f4a',
  chargerColor: '#c9a227',
  napkinColor: '#f4f1ea',
  /** Średnica podkładki, gdy karta sprzętu jej nie podaje (podstawki z magazynu: 32 cm). */
  chargerSize: 0.32,
  chargerMin: 0.24,
  chargerMax: 0.4,
  /** Talerz płytki (średnica), gdy stół jest bez podkładki — szerokość nakrycia. */
  plateSize: 0.27,
  plate: '#f7f6f2',
  glass: '#dde8ee',
  glassOpacity: 0.45,
  /** Rama krzesła bankietowego, poduszka krzesła chiavari. */
  frame: '#b9bdc2',
  cushion: '#f4f1ea',
  /** Blat stołu bez obrusa i nogi stołu. */
  top: '#a47d55',
  legs: '#3a3b3f',
  /** Zwis obrusa. */
  drop: 0.3,
  /** Nakrycie od krawędzi stołu. */
  edge: 0.025,
} as const;

const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parametry nakrycia w `SceneItem.params` stołu (kopiowane przez „Na wszystkie stoły”). */
export const TABLE_DRESSING_KEYS = [
  'cloth', 'cloth_color', 'chair', 'chair_color', 'sash_color', 'plates', 'charger', 'charger_color', 'charger_size', 'charger_id',
  'napkin', 'napkin_color', 'cutlery', 'glass_wine', 'glass_water', 'glass_flute', 'flute_id',
] as const;

export interface TableDressing {
  cloth: TableCloth;
  clothColor: string;
  chair: ChairStyle;
  chairColor: string;
  /** Szarfa na pokrowcu (kolor) — `null`: bez szarfy. */
  sash: string | null;
  plates: PlateSet;
  charger: ChargerLook;
  chargerColor: string;
  /** Średnica podkładki [m]. */
  chargerSize: number;
  /** Podkładka z magazynu (`equipment_items.id`) — `null`: tylko w widoku. */
  chargerId: string | null;
  napkin: NapkinFold;
  napkinColor: string;
  cutlery: CutlerySet;
  wine: boolean;
  water: boolean;
  flute: boolean;
  /** Kieliszek do szampana z magazynu — `null`: tylko w widoku. */
  fluteId: string | null;
}

const choice = <T extends string>(list: { value: T }[], value: unknown, fallback: T): T =>
  list.some((o) => o.value === value) ? (value as T) : fallback;
const color = (value: unknown, fallback: string) => (typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback);
const clampSize = (value: number) => Math.round(Math.min(TABLE_WARE.chargerMax, Math.max(TABLE_WARE.chargerMin, value)) * 1000) / 1000;

/** Nakrycie stołu z parametrów (brak ustawień — obrus do ziemi, krzesła bankietowe, bez nakrycia, jak przed u402). */
export function tableDressing(p: Record<string, SceneParamValue>): TableDressing {
  const size = typeof p.charger_size === 'number' && Number.isFinite(p.charger_size) ? clampSize(p.charger_size) : TABLE_WARE.chargerSize;
  return {
    cloth: choice(TABLE_CLOTHS, p.cloth, 'floor'),
    clothColor: color(p.cloth_color, TABLE_WARE.clothColor),
    chair: choice(CHAIR_STYLES, p.chair, 'banquet'),
    chairColor: color(p.chair_color, TABLE_WARE.chairColor),
    sash: typeof p.sash_color === 'string' && HEX.test(p.sash_color) ? p.sash_color.toLowerCase() : null,
    plates: choice(PLATE_SETS, p.plates, 'none'),
    charger: choice(CHARGER_LOOKS, p.charger, 'none'),
    chargerColor: color(p.charger_color, TABLE_WARE.chargerColor),
    chargerSize: size,
    chargerId: typeof p.charger_id === 'string' && UUID.test(p.charger_id) ? p.charger_id : null,
    napkin: choice(NAPKIN_FOLDS, p.napkin, 'none'),
    napkinColor: color(p.napkin_color, TABLE_WARE.napkinColor),
    cutlery: choice(CUTLERY_SETS, p.cutlery, 'none'),
    wine: p.glass_wine === true,
    water: p.glass_water === true,
    flute: p.glass_flute === true,
    fluteId: typeof p.flute_id === 'string' && UUID.test(p.flute_id) ? p.flute_id : null,
  };
}

/**
 * Nakrycie z zapisu sceny (`checkVisualizationScene`): wybory z list, kolory `#rrggbb` (inne pomijane), średnica podkładki,
 * sprzęt z magazynu — identyfikator. `chairsOnly` — rzędy krzeseł: tylko rodzaj i kolor krzeseł oraz szarfa.
 * Zwraca błąd albo `null`; poprawne wartości trafiają do `params`.
 */
export function checkTableDressing(source: Record<string, unknown>, params: Record<string, SceneParamValue>, chairsOnly = false): string | null {
  const lists: [string, { value: string }[], string][] = [
    ['chair', CHAIR_STYLES, 'nieznany rodzaj krzeseł.'], ['cloth', TABLE_CLOTHS, 'nieznany obrus.'],
    ['plates', PLATE_SETS, 'nieznany zestaw talerzy.'], ['charger', CHARGER_LOOKS, 'nieznana podkładka pod talerz.'],
    ['napkin', NAPKIN_FOLDS, 'nieznane złożenie serwetek.'], ['cutlery', CUTLERY_SETS, 'nieznane sztućce.'],
  ];
  for (const [key, list, error] of chairsOnly ? lists.slice(0, 1) : lists) {
    if (source[key] === undefined) continue;
    if (!list.some((o) => o.value === source[key])) return error;
    params[key] = String(source[key]);
  }
  for (const key of chairsOnly ? ['chair_color', 'sash_color'] : ['cloth_color', 'chair_color', 'sash_color', 'charger_color', 'napkin_color']) {
    if (typeof source[key] === 'string' && HEX.test(source[key] as string)) params[key] = (source[key] as string).toLowerCase();
  }
  if (chairsOnly) return null;
  if (source.charger_size !== undefined) {
    const n = Number(source.charger_size);
    if (!Number.isFinite(n) || n < TABLE_WARE.chargerMin || n > TABLE_WARE.chargerMax) {
      return `średnica podkładki od ${TABLE_WARE.chargerMin} do ${TABLE_WARE.chargerMax} m.`;
    }
    params.charger_size = clampSize(n);
  }
  for (const key of ['charger_id', 'flute_id']) {
    const value = source[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || !UUID.test(value)) return 'nieprawidłowy sprzęt nakrycia.';
    params[key] = value;
  }
  for (const key of ['glass_wine', 'glass_water', 'glass_flute']) {
    if (source[key] !== undefined) params[key] = source[key] === true;
  }
  return null;
}

/** Miejsca przy stole jak w bryłach (krzesła): okrągły — `seats`, prostokątny — `seats_per_side` × strony (najwyżej 2). */
export function tableSeatCount(kind: string, p: Record<string, SceneParamValue>): number {
  const n = (value: unknown, fallback: number) => {
    const v = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(v) ? v : fallback;
  };
  if (kind === 'table_round') return Math.max(0, Math.round(n(p.seats, 10)));
  if (kind === 'table_rect') return Math.max(0, Math.round(n(p.seats_per_side, 3))) * Math.min(2, Math.max(0, Math.round(n(p.sides, 2))));
  return 0;
}

/** Sprzęt z magazynu w nakryciu stołu: podkładki i kieliszki do szampana — po sztuce na miejsce. */
export function tableWarehouse(kind: string, p: Record<string, SceneParamValue>): { equipmentId: string; count: number }[] {
  if (kind !== 'table_round' && kind !== 'table_rect') return [];
  const d = tableDressing(p);
  const seats = tableSeatCount(kind, p);
  const out: { equipmentId: string; count: number }[] = [];
  if (seats > 0 && d.charger !== 'none' && d.chargerId) out.push({ equipmentId: d.chargerId, count: seats });
  if (seats > 0 && d.flute && d.fluteId) out.push({ equipmentId: d.fluteId, count: seats });
  return out;
}

/** Wyszukiwanie sprzętu do nakrycia w magazynie (nazwy kart): podkładki pod talerz i kieliszki do szampana. */
export const TABLEWARE_SEARCH = { charger: 'pod talerz', flute: 'szampan' } as const;
/** Karta podkładki pod talerz (z wyników wyszukiwania — bez innych rzeczy „pod talerz”). */
export const isChargerCard = (name: string) => /podstawk|podkładk|podkladk|charger/i.test(name);
/** Karta kieliszka do szampana (bez wiaderek, tac itp.). */
export const isFluteCard = (name: string) => /kielisz|flet|flute/i.test(name);

/**
 * Podkładka z karty sprzętu: wygląd i kolor z nazwy (np. „… — czarne kulki”, „… — złoty rant”), średnica z wymiarów karty.
 * Nazwa bez koloru — złota; bez kulek — gładka z rantem.
 */
export function chargerFromCard(entry: { name: string; size_m?: { w: number; d: number } | null }): {
  charger: ChargerLook; charger_color: string; charger_size: number;
} {
  const name = entry.name.toLowerCase();
  const tint: [RegExp, string][] = [
    [/czarn|black/, '#1f1f22'], [/złot|zlot|gold/, '#c9a227'], [/srebr|silver/, '#c0c4c8'], [/biał|bial|white/, '#f4f4f2'],
    [/przezrocz|transparent|kryszt/, '#e3ecf0'],
  ];
  const found = tint.find(([pattern]) => pattern.test(name));
  const size = entry.size_m ? Math.max(entry.size_m.w, entry.size_m.d) : 0;
  return {
    charger: /kulk|kulec|perł|perel|pearl|bead/.test(name) ? 'beads' : 'rim',
    charger_color: found ? found[1] : TABLE_WARE.chargerColor,
    charger_size: size > 0 ? clampSize(size) : TABLE_WARE.chargerSize,
  };
}

/** Kolor i krycie części (rola z klucza siatki) dla nakrycia stołu; `null` — część niewidoczna (pokrowiec bez szarfy). */
export function tablewareLook(d: TableDressing, role: TableRole): { color: string; opacity: number } | null {
  switch (role) {
    case 'body': return { color: d.chairColor, opacity: 1 };
    case 'trim':
      if (d.chair === 'cover') return d.sash ? { color: d.sash, opacity: 1 } : null;
      return { color: d.chair === 'chiavari' ? TABLE_WARE.cushion : TABLE_WARE.frame, opacity: 1 };
    case 'charger': return { color: d.chargerColor, opacity: 1 };
    case 'plate': return { color: TABLE_WARE.plate, opacity: 1 };
    case 'napkin': return { color: d.napkinColor, opacity: 1 };
    case 'cutlery': return d.cutlery === 'none' ? null : { color: CUTLERY_COLORS[d.cutlery], opacity: 1 };
    case 'glass': return { color: TABLE_WARE.glass, opacity: TABLE_WARE.glassOpacity };
    default: return null;
  }
}

/** Rola części z klucza siatki (`prop:…:<rola>`). */
export const tableRole = (mesh: Pick<MeyerMesh, 'key'>) => mesh.key.slice(mesh.key.lastIndexOf(':') + 1) as TableRole;

// MARK: Siatki

/** Części według roli, w kolejności pierwszego użycia; klucz siatki `prop:<id>:<rola>`. */
class Roles {
  private map = new Map<TableRole, Piece>();
  of(role: TableRole): Piece {
    let piece = this.map.get(role);
    if (!piece) {
      piece = new Piece();
      this.map.set(role, piece);
    }
    return piece;
  }
  done(id: string, colors: Partial<Record<TableRole, string>>): MeyerMesh[] {
    return Array.from(this.map).filter(([, piece]) => piece.pos.length).map(([role, piece]) => {
      const positions = new Float32Array(piece.pos);
      const min: V3 = [Infinity, Infinity, Infinity];
      const max: V3 = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < positions.length; k += 3) {
        for (let d = 0; d < 3; d++) {
          min[d] = Math.min(min[d], positions[k + d]);
          max[d] = Math.max(max[d], positions[k + d]);
        }
      }
      return { key: `prop:${id}:${role}`, color: colors[role] ?? '#808080', positions, normals: new Float32Array(piece.nrm), min, max };
    });
  }
}

/** Graniastosłup z wielokąta wypukłego w płaszczyźnie y–z, od x0 do x1 (serwetka stojąca). */
function prismX(piece: Piece, profile: [number, number][], x0: number, x1: number) {
  const n = profile.length;
  const cy = profile.reduce((s, p) => s + p[0], 0) / n;
  const cz = profile.reduce((s, p) => s + p[1], 0) / n;
  for (let i = 0; i < n; i++) {
    const [ay, az] = profile[i];
    const [by, bz] = profile[(i + 1) % n];
    const ny = (ay + by) / 2 - cy;
    const nz = (az + bz) / 2 - cz;
    const l = Math.hypot(ny, nz) || 1;
    piece.flat([[x0, ay, az], [x0, by, bz], [x1, by, bz], [x1, ay, az]], [0, ny / l, nz / l]);
  }
  piece.flat(profile.map(([y, z]): V3 => [x0, y, z]), [-1, 0, 0]);
  piece.flat(profile.map(([y, z]): V3 => [x1, y, z]), [1, 0, 0]);
}

/** Prostokąt ±hx × ±hy ze ściętymi narożnikami — obrys pokrowca krzesła. */
function chamfered(hx: number, hy: number, cut: number): [number, number][] {
  return [[-hx + cut, -hy], [hx - cut, -hy], [hx, -hy + cut], [hx, hy - cut], [hx - cut, hy], [-hx + cut, hy], [-hx, hy - cut], [-hx, -hy + cut]];
}

/**
 * Krzesło przodem w +x (środek siedziska nad 0, 0; podłoga z = 0): `body` w kolorze krzesła, `trim` — rama krzesła
 * bankietowego, poduszka chiavari albo szarfa pokrowca.
 */
export function chairMeshes(style: ChairStyle): MeyerMesh[] {
  return cached(`chair:${style}`, () => {
    const parts = new Roles();
    const body = parts.of('body');
    const trim = parts.of('trim');
    if (style === 'banquet') {
      // Krzesło bankietowe: tapicerowane siedzisko i oparcie, rama z rurek (nogi, słupki oparcia, rama siedziska).
      body.box(-0.2, 0.2, -0.2, 0.2, 0.4, 0.47);
      body.box(-0.215, -0.17, -0.195, 0.195, 0.53, 0.9);
      for (const y of [-0.18, 0.18]) {
        trim.frustum([0.18, y, 0], [0.18, y, 0.4], 0.011, 0.011, 8, true);
        trim.frustum([-0.19, y, 0], [-0.19, y, 0.92], 0.011, 0.011, 8, true);
      }
      trim.box(-0.2, 0.2, -0.2, 0.2, 0.385, 0.4);
      trim.frustum([-0.19, -0.18, 0.915], [-0.19, 0.18, 0.915], 0.011, 0.011, 8, false);
    } else if (style === 'chiavari') {
      // Chiavari: smukłe nogi z poprzeczkami, oparcie z poprzeczkami i szczebelkami, poduszka na siedzisku.
      for (const y of [-0.17, 0.17]) body.frustum([0.17, y, 0], [0.17, y, 0.45], 0.012, 0.01, 8, true);
      for (const y of [-0.165, 0.165]) body.frustum([-0.18, y, 0], [-0.18, y, 0.9], 0.012, 0.009, 8, true);
      body.box(-0.19, 0.19, -0.19, 0.19, 0.43, 0.45);
      for (const y of [-0.168, 0.168]) body.frustum([0.17, y, 0.18], [-0.18, y, 0.18], 0.006, 0.006, 6, false);
      body.frustum([0.17, -0.17, 0.18], [0.17, 0.17, 0.18], 0.006, 0.006, 6, false);
      body.frustum([-0.18, -0.165, 0.6], [-0.18, 0.165, 0.6], 0.01, 0.01, 8, false);
      body.frustum([-0.18, -0.165, 0.74], [-0.18, 0.165, 0.74], 0.007, 0.007, 8, false);
      body.frustum([-0.18, -0.165, 0.88], [-0.18, 0.165, 0.88], 0.012, 0.012, 8, false);
      for (const y of [-0.09, -0.03, 0.03, 0.09]) body.frustum([-0.18, y, 0.6], [-0.18, y, 0.88], 0.006, 0.006, 6, false);
      trim.box(-0.18, 0.18, -0.18, 0.18, 0.45, 0.49);
    } else {
      // Pokrowiec do ziemi: siedzisko z fartuchem, oparcie zaokrąglone u góry; szarfa — pas na oparciu, kokarda, końce.
      body.prismZ(chamfered(0.235, 0.235, 0.03), 0, 0.47);
      body.box(-0.235, -0.165, -0.225, 0.225, 0.47, 0.93);
      body.frustum([-0.2, -0.225, 0.93], [-0.2, 0.225, 0.93], 0.035, 0.035, 12, true);
      trim.box(-0.245, -0.155, -0.235, 0.235, 0.63, 0.71);
      trim.box(-0.29, -0.245, -0.09, 0.09, 0.625, 0.715);
      trim.box(-0.3, -0.245, -0.025, 0.025, 0.6, 0.74);
      trim.box(-0.268, -0.252, -0.065, -0.025, 0.38, 0.63);
      trim.box(-0.268, -0.252, 0.025, 0.065, 0.38, 0.63);
    }
    return parts.done(`chair:${style}`, { body: TABLE_WARE.chairColor, trim: style === 'chiavari' ? TABLE_WARE.cushion : TABLE_WARE.frame });
  });
}

/** Szerokość nakrycia [m]: podkładka albo talerz płytki. */
export const placeSize = (d: TableDressing) => (d.charger !== 'none' ? d.chargerSize : TABLE_WARE.plateSize);

/** Czy przy miejscu jest cokolwiek z nakrycia. */
export const hasPlace = (d: TableDressing) =>
  d.plates !== 'none' || d.charger !== 'none' || d.napkin !== 'none' || d.cutlery !== 'none' || d.wine || d.water || d.flute;

/**
 * Nakrycie jednego miejsca (x od krawędzi stołu w głąb, y w lewo patrząc z krzesła, z = 0 na blacie): podkładka (rant albo
 * kulki), talerz płytki i głęboki, serwetka, widelec z lewej, nóż i łyżka z prawej, łyżeczka nad talerzem, kieliszki
 * nad nożem (woda, wino, szampan). Brak nakrycia — pusta lista.
 */
export function placeMeshes(d: TableDressing): MeyerMesh[] {
  if (!hasPlace(d)) return [];
  const s = placeSize(d);
  const cut = d.cutlery !== 'none';
  const id = `place:${d.plates}:${d.charger}:${mm(s)}:${d.napkin}:${cut ? 1 : 0}:${d.wine ? 1 : 0}${d.water ? 1 : 0}${d.flute ? 1 : 0}`;
  return cached(id, () => {
    const parts = new Roles();
    const cx = TABLE_WARE.edge + s / 2;
    let z = 0;
    if (d.charger !== 'none') {
      const charger = parts.of('charger');
      charger.frustum([cx, 0, 0], [cx, 0, 0.01], s / 2 - 0.012, s / 2, 40, true);
      if (d.charger === 'rim') {
        charger.frustum([cx, 0, 0.01], [cx, 0, 0.013], s / 2 - 0.003, s / 2 - 0.011, 40, false);
      } else {
        const r = s / 2 - 0.009;
        const n = Math.max(12, Math.round((Math.PI * 2 * r) / 0.016));
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          const x = cx + Math.cos(a) * r;
          const y = Math.sin(a) * r;
          charger.frustum([x, y, 0.01], [x, y, 0.016], 0.0035, 0.006, 6, false);
          charger.frustum([x, y, 0.016], [x, y, 0.022], 0.006, 0.0035, 6, true);
        }
      }
      z = 0.01;
    }
    if (d.plates !== 'none') {
      const plate = parts.of('plate');
      plate.frustum([cx, 0, z], [cx, 0, z + 0.018], 0.085, 0.135, 40, true);
      z += 0.018;
      if (d.plates === 'soup') {
        plate.frustum([cx, 0, z], [cx, 0, z + 0.04], 0.06, 0.115, 36, true);
        z += 0.04;
      }
    }
    if (d.napkin !== 'none') {
      const napkin = parts.of('napkin');
      if (d.napkin === 'plate') napkin.box(cx - 0.065, cx + 0.065, -0.11, 0.11, z, z + 0.012);
      else if (d.napkin === 'fan') prismX(napkin, [[-0.07, z], [0.07, z], [0.07, z + 0.12], [0, z + 0.19], [-0.07, z + 0.12]], cx - 0.02, cx + 0.02);
      else napkin.box(0.04, 0.24, s / 2 + 0.03, s / 2 + 0.13, 0, 0.012);
    }
    if (cut) {
      const metal = parts.of('cutlery');
      const side = d.napkin === 'side';
      const fy = side ? s / 2 + 0.08 : s / 2 + 0.035;
      const fz = side ? 0.012 : 0;
      metal.box(0.04, 0.2, fy - 0.006, fy + 0.006, fz, fz + 0.004);
      metal.box(0.2, 0.255, fy - 0.013, fy + 0.013, fz, fz + 0.004);
      const ky = -(s / 2 + 0.03);
      metal.box(0.04, 0.15, ky - 0.009, ky + 0.009, 0, 0.009);
      metal.box(0.15, 0.27, ky - 0.008, ky + 0.008, 0, 0.003);
      const sy = -(s / 2 + 0.065);
      metal.box(0.04, 0.19, sy - 0.006, sy + 0.006, 0, 0.004);
      metal.frustum([0.215, sy, 0], [0.215, sy, 0.008], 0.017, 0.021, 12, true);
      const xd = TABLE_WARE.edge + s + 0.02;
      metal.box(xd - 0.005, xd + 0.005, -0.055, 0.05, 0, 0.004);
      metal.frustum([xd, 0.067, 0], [xd, 0.067, 0.006], 0.012, 0.016, 10, true);
    }
    if (d.wine || d.water || d.flute) {
      const glass = parts.of('glass');
      const xg = TABLE_WARE.edge + s + 0.035;
      if (d.water) {
        const [x, y] = [xg, -s / 2 + 0.035];
        glass.frustum([x, y, 0], [x, y, 0.11], 0.031, 0.037, 16, true);
      }
      if (d.wine) {
        const [x, y] = [xg - 0.045, -s / 2 - 0.035];
        glass.frustum([x, y, 0], [x, y, 0.004], 0.035, 0.033, 16, true);
        glass.frustum([x, y, 0.004], [x, y, 0.085], 0.004, 0.004, 8, false);
        glass.frustum([x, y, 0.085], [x, y, 0.14], 0.012, 0.042, 16, false);
        glass.frustum([x, y, 0.14], [x, y, 0.2], 0.042, 0.034, 16, true);
      }
      if (d.flute) {
        const [x, y] = [xg + 0.02, -s / 2 + 0.115];
        glass.frustum([x, y, 0], [x, y, 0.004], 0.032, 0.03, 16, true);
        glass.frustum([x, y, 0.004], [x, y, 0.095], 0.0035, 0.0035, 8, false);
        glass.frustum([x, y, 0.095], [x, y, 0.125], 0.008, 0.026, 16, false);
        glass.frustum([x, y, 0.125], [x, y, 0.215], 0.026, 0.023, 16, true);
      }
    }
    return parts.done(id, {
      charger: TABLE_WARE.chargerColor, plate: TABLE_WARE.plate, napkin: TABLE_WARE.napkinColor, cutlery: CUTLERY_COLORS.silver, glass: TABLE_WARE.glass,
    });
  });
}

/** Parametry nakrycia dla wizualizatora (`cadScene` → `geometry.py`): wartości po odczycie, kieliszki jako lista. */
export function tableDressingCad(p: Record<string, SceneParamValue>): Record<string, unknown> {
  const d = tableDressing(p);
  return {
    cloth: d.cloth, cloth_color: d.clothColor, chair: d.chair, chair_color: d.chairColor, ...(d.sash ? { sash_color: d.sash } : {}),
    plates: d.plates, charger: d.charger, charger_color: d.chargerColor, charger_size: d.chargerSize,
    napkin: d.napkin, napkin_color: d.napkinColor, cutlery: d.cutlery,
    glasses: [...(d.water ? ['water'] : []), ...(d.wine ? ['wine'] : []), ...(d.flute ? ['flute'] : [])],
  };
}
