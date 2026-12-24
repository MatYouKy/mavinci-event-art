/*
 * Nakrycie stołów w wizualizacjach (u402, `docs/wizualizator.md` → „Nakrycie stołów”): obrus (do ziemi, ze zwisem 30 cm, bez
 * obrusa) i jego kolor, krzesła (bankietowe, chiavari, w pokrowcu — z szarfą albo bez) i ich kolor oraz przy każdym miejscu:
 * podkładka pod talerz (z magazynu, np. „Podstawka plastikowa pod talerz …”, albo tylko w widoku), talerze, serwetka
 * (złożenie, kolor), sztućce i kieliszki (wino, woda, szampan — kieliszki do szampana z magazynu albo tylko w widoku),
 * serweta przewieszona przez krawędź stołu pod nakryciem (u473) oraz wianek na środku stołu — z gwiazd betlejemskich albo
 * iglasty z bombkami, ze świecami w środku i lampionami dookoła (u473).
 * Od u539 podkładka z kulkami ma osobny kolor kulek (np. czarne kulki) i może być transparentna (np. ze złotymi kulkami).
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
export type WreathStyle = 'none' | 'poinsettia' | 'pine';
export type WreathCandles = 'none' | 'pillars' | 'lanterns' | 'all';
/**
 * Rola części siatki: krzesło (`body` — obicie / rama w kolorze krzesła, `trim` — rama, poduszka albo szarfa), nakrycie
 * (`charger` — podkładka, `bead` — kulki na jej rancie, u539),
 * serweta (`drape`) i wianek (`greens` — liście i gałązki, `bloom` — przykwiatki albo bombki w kolorze wianka, `bud` — środki
 * kwiatów, `gilt` — złote bombki i obręcze lampionów, `wax`, `wick`, `flame` — świece, `metal` — kubki tealightów).
 */
export type TableRole = 'body' | 'trim' | 'charger' | 'bead' | 'plate' | 'napkin' | 'cutlery' | 'glass' | 'drape' | 'greens' | 'bloom' | 'bud'
  | 'gilt' | 'wax' | 'wick' | 'flame' | 'metal'
  // Bufet (u540): stal bemarów, uchwyty i palniki, obudowa i ekran ekspresu, filiżanki, patery, ciasto i polewa.
  | 'steel' | 'handle' | 'machine' | 'screen' | 'cup' | 'stand' | 'cake' | 'icing';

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
export const WREATH_STYLES: { value: WreathStyle; label: string }[] = [
  { value: 'none', label: 'Bez wianka' },
  { value: 'poinsettia', label: 'Z gwiazd betlejemskich' },
  { value: 'pine', label: 'Iglasty z bombkami' },
];
export const WREATH_CANDLES: { value: WreathCandles; label: string }[] = [
  { value: 'none', label: 'Bez świec' },
  { value: 'pillars', label: 'Świece w środku' },
  { value: 'lanterns', label: 'Lampiony dookoła' },
  { value: 'all', label: 'Świece i lampiony' },
];

/** Kolory i wymiary nakrycia [m]. */
export const TABLE_WARE = {
  clothColor: '#f4f1ea',
  chairColor: '#3d3f4a',
  chargerColor: '#c9a227',
  /** Kulki na rancie podkładki (u539) — domyślnie czarne, jak „Podstawka plastikowa pod talerz — czarne kulki”. */
  beadColor: '#1f1f22',
  /** Podkładka transparentna (u539): szkło akrylowe — lekko niebieskawe, półprzezroczyste. */
  clearCharger: '#e3ecf0',
  clearOpacity: 0.35,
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
  /** Serweta przewieszona przez krawędź (u473) i wianek na środku stołu: kolory domyślne, średnica wianka [m]. */
  drapeColor: '#b3141d',
  wreathColor: '#c8102e',
  wreathSize: 0.6,
  wreathMin: 0.4,
  wreathMax: 0.9,
  leaf: '#2c5a34',
  pine: '#1d3a27',
  bud: '#cdbb3c',
  gilt: '#c9a227',
  wax: '#fbf7ee',
  wick: '#2b2b2b',
  flame: '#ffb347',
  metal: '#c9cdd2',
} as const;

const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parametry nakrycia w `SceneItem.params` stołu (kopiowane przez „Na wszystkie stoły”). */
export const TABLE_DRESSING_KEYS = [
  'cloth', 'cloth_color', 'chair', 'chair_color', 'sash_color', 'plates', 'charger', 'charger_color', 'charger_size', 'charger_id',
  'charger_clear', 'charger_bead_color',
  'napkin', 'napkin_color', 'cutlery', 'glass_wine', 'glass_water', 'glass_flute', 'flute_id',
  'drape_color', 'wreath', 'wreath_color', 'wreath_candles', 'wreath_size',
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
  /** Podkładka transparentna (u539) — kolor podkładki wtedy nie gra roli. */
  chargerClear: boolean;
  /** Kolor kulek na rancie (u539). */
  beadColor: string;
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
  /** Serweta przewieszona przez krawędź stołu pod nakryciem (kolor) — `null`: bez serwety (u473). */
  drape: string | null;
  /** Wianek na środku stołu (u473): rodzaj, kolor przykwiatków albo bombek, świece, średnica [m]. */
  wreath: WreathStyle;
  wreathColor: string;
  wreathCandles: WreathCandles;
  wreathSize: number;
}

const choice = <T extends string>(list: { value: T }[], value: unknown, fallback: T): T =>
  list.some((o) => o.value === value) ? (value as T) : fallback;
const color = (value: unknown, fallback: string) => (typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback);
const clampSize = (value: number) => Math.round(Math.min(TABLE_WARE.chargerMax, Math.max(TABLE_WARE.chargerMin, value)) * 1000) / 1000;
const clampWreath = (value: number) => Math.round(Math.min(TABLE_WARE.wreathMax, Math.max(TABLE_WARE.wreathMin, value)) * 1000) / 1000;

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
    chargerClear: p.charger_clear === true,
    beadColor: color(p.charger_bead_color, TABLE_WARE.beadColor),
    chargerSize: size,
    chargerId: typeof p.charger_id === 'string' && UUID.test(p.charger_id) ? p.charger_id : null,
    napkin: choice(NAPKIN_FOLDS, p.napkin, 'none'),
    napkinColor: color(p.napkin_color, TABLE_WARE.napkinColor),
    cutlery: choice(CUTLERY_SETS, p.cutlery, 'none'),
    wine: p.glass_wine === true,
    water: p.glass_water === true,
    flute: p.glass_flute === true,
    fluteId: typeof p.flute_id === 'string' && UUID.test(p.flute_id) ? p.flute_id : null,
    drape: typeof p.drape_color === 'string' && HEX.test(p.drape_color) ? p.drape_color.toLowerCase() : null,
    wreath: choice(WREATH_STYLES, p.wreath, 'none'),
    wreathColor: color(p.wreath_color, TABLE_WARE.wreathColor),
    wreathCandles: choice(WREATH_CANDLES, p.wreath_candles, 'none'),
    wreathSize: typeof p.wreath_size === 'number' && Number.isFinite(p.wreath_size) ? clampWreath(p.wreath_size) : TABLE_WARE.wreathSize,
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
    ['wreath', WREATH_STYLES, 'nieznany wianek.'], ['wreath_candles', WREATH_CANDLES, 'nieznane świece wianka.'],
  ];
  for (const [key, list, error] of chairsOnly ? lists.slice(0, 1) : lists) {
    if (source[key] === undefined) continue;
    if (!list.some((o) => o.value === source[key])) return error;
    params[key] = String(source[key]);
  }
  for (const key of chairsOnly ? ['chair_color', 'sash_color']
    : ['cloth_color', 'chair_color', 'sash_color', 'charger_color', 'charger_bead_color', 'napkin_color', 'drape_color', 'wreath_color']) {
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
  if (source.wreath_size !== undefined) {
    const n = Number(source.wreath_size);
    if (!Number.isFinite(n) || n < TABLE_WARE.wreathMin || n > TABLE_WARE.wreathMax) {
      return `średnica wianka od ${TABLE_WARE.wreathMin} do ${TABLE_WARE.wreathMax} m.`;
    }
    params.wreath_size = clampWreath(n);
  }
  for (const key of ['charger_id', 'flute_id']) {
    const value = source[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || !UUID.test(value)) return 'nieprawidłowy sprzęt nakrycia.';
    params[key] = value;
  }
  for (const key of ['glass_wine', 'glass_water', 'glass_flute', 'charger_clear']) {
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
 * Podkładka z karty sprzętu: wygląd i kolory z nazwy, średnica z wymiarów karty. Kolor przy słowie „kulki” to kolor kulek
 * („… — czarne kulki”, „… transparentna, złote kulki”), pozostały — kolor podkładki („… — złoty rant”); „transparentna”,
 * „przezroczysta”, „akryl” — podkładka transparentna (u539). Nazwa bez koloru — złota; bez kulek — gładka z rantem.
 */
export function chargerFromCard(entry: { name: string; size_m?: { w: number; d: number } | null }): {
  charger: ChargerLook; charger_color: string; charger_size: number; charger_clear: boolean; charger_bead_color: string;
} {
  const name = entry.name.toLowerCase();
  const tint: [string, string][] = [
    ['czarn|black', '#1f1f22'], ['złot|zlot|gold', '#c9a227'], ['srebr|silver', '#c0c4c8'], ['biał|bial|white', '#f4f4f2'],
  ];
  const beads = /kulk|kulec|perł|perel|pearl|bead/.test(name);
  const clear = /przezrocz|transparent|akryl|acryl|kryszt|clear/.test(name);
  // Kolor kulek: słowo koloru tuż przed albo po „kulki” / „perły”.
  const beadWord = '(?:kulk\\w*|kulecz\\w*|perł\\w*|perel\\w*|pearl\\w*|bead\\w*)';
  let bead: string | null = null;
  let rest = name;
  for (const [pattern, hex] of tint) {
    const near = new RegExp(`(?:\\b(?:${pattern})\\S*\\s+${beadWord})|(?:${beadWord}\\s+(?:w\\s+kolorze\\s+)?(?:${pattern})\\S*)`);
    const match = name.match(near);
    if (beads && match) {
      bead = hex;
      rest = name.replace(match[0], ' ');
      break;
    }
  }
  const found = tint.find(([pattern]) => new RegExp(pattern).test(rest));
  const size = entry.size_m ? Math.max(entry.size_m.w, entry.size_m.d) : 0;
  return {
    charger: beads ? 'beads' : 'rim',
    charger_color: found ? found[1] : TABLE_WARE.chargerColor,
    charger_size: size > 0 ? clampSize(size) : TABLE_WARE.chargerSize,
    charger_clear: clear,
    charger_bead_color: bead ?? TABLE_WARE.beadColor,
  };
}

/** Kolor i krycie części (rola z klucza siatki) dla nakrycia stołu; `null` — część niewidoczna (pokrowiec bez szarfy). */
export function tablewareLook(d: TableDressing, role: TableRole): { color: string; opacity: number } | null {
  switch (role) {
    case 'body': return { color: d.chairColor, opacity: 1 };
    case 'trim':
      if (d.chair === 'cover') return d.sash ? { color: d.sash, opacity: 1 } : null;
      return { color: d.chair === 'chiavari' ? TABLE_WARE.cushion : TABLE_WARE.frame, opacity: 1 };
    case 'charger': return d.chargerClear ? { color: TABLE_WARE.clearCharger, opacity: TABLE_WARE.clearOpacity } : { color: d.chargerColor, opacity: 1 };
    case 'bead': return { color: d.beadColor, opacity: 1 };
    case 'plate': return { color: TABLE_WARE.plate, opacity: 1 };
    case 'napkin': return { color: d.napkinColor, opacity: 1 };
    case 'cutlery': return d.cutlery === 'none' ? null : { color: CUTLERY_COLORS[d.cutlery], opacity: 1 };
    case 'glass': return { color: TABLE_WARE.glass, opacity: TABLE_WARE.glassOpacity };
    case 'drape': return d.drape ? { color: d.drape, opacity: 1 } : null;
    case 'greens': return { color: d.wreath === 'pine' ? TABLE_WARE.pine : TABLE_WARE.leaf, opacity: 1 };
    case 'bloom': return { color: d.wreathColor, opacity: 1 };
    case 'bud': return { color: TABLE_WARE.bud, opacity: 1 };
    case 'gilt': return { color: TABLE_WARE.gilt, opacity: 1 };
    case 'wax': return { color: TABLE_WARE.wax, opacity: 1 };
    case 'wick': return { color: TABLE_WARE.wick, opacity: 1 };
    case 'flame': return { color: TABLE_WARE.flame, opacity: 1 };
    case 'metal': return { color: TABLE_WARE.metal, opacity: 1 };
    case 'steel': case 'handle': case 'machine': case 'screen': case 'cup': case 'stand': case 'cake': case 'icing':
      return { color: BUFFET_COLORS[role], opacity: 1 };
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
  /** Całość w skali `k` (bufet przepełniony — mniejsze naczynia, u540); normalne bez zmian (skala jednakowa). */
  scale(k: number) {
    if (k === 1) return;
    for (const piece of this.map.values()) for (let i = 0; i < piece.pos.length; i++) piece.pos[i] *= k;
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

// MARK: Bryły nakrycia z wymiarów producentów (u403)

/**
 * Wzorce nakrycia — wymiary z kart producentów (jak kratownice i Meyer Sound): sztućce HENDI Profi Line (HoReCa, stal 18/0;
 * widelec 205 mm, grubość 2,5 mm, nóż 225 mm, łyżka 205 mm, łyżka deserowa 186 mm), porcelana hotelowa Lubiana (talerz płytki
 * Ø 270 mm, głęboki Ø 225 mm), szkło Krosno (kieliszek do wina Krista 250 ml — wys. 181 mm, Ø 87 mm; szklanka Pure 300 ml —
 * wys. 95 mm, Ø 80 mm), z magazynu: kieliszek do szampana (wys. 215 mm, Ø 65 mm) i podstawki pod talerz (Ø 320 mm; złoty
 * rant — wys. 15 mm, czarne kulki — 30 mm). Kształty (przekroje, łuk trzonka, zęby widelca, czerpak łyżki, profile talerzy
 * i szkła, ścianki 1,2 mm) — z rysunków i zdjęć tych wyrobów.
 */
export const WARE_MODELS = {
  fork: { length: 0.205, thickness: 0.0025, tines: 4 },
  knife: { length: 0.225 },
  spoon: { length: 0.205 },
  dessert: { length: 0.186 },
  plate: { diameter: 0.27, height: 0.0233 },
  soup: { diameter: 0.225, height: 0.0458 },
  wine: { height: 0.181, diameter: 0.087 },
  water: { height: 0.095, diameter: 0.08 },
  flute: { height: 0.215, diameter: 0.065 },
  charger: { rim: 0.015, beads: 0.03 },
} as const;

type Curve = [number, number][];

const FORK = {
  width: [[0, 0], [0.001, 0.0096], [0.003, 0.0159], [0.006, 0.0208], [0.009, 0.0232], [0.012, 0.024], [0.06, 0.0195], [0.118, 0.0085],
    [0.135, 0.0105], [0.15, 0.0175], [0.162, 0.0235], [0.168, 0.026]] as Curve,
  thick: [[0, 0.0022], [0.1, 0.0025], [0.125, 0.003], [0.148, 0.0022], [0.168, 0.0018]] as Curve,
  bottom: [[0, 0], [0.05, 0.002], [0.1, 0.0068], [0.125, 0.0102], [0.145, 0.0082], [0.16, 0.003], [0.172, 0.0012], [0.19, 0.0016],
    [0.205, 0.004]] as Curve,
  tineWidth: [[0.164, 0.0042], [0.195, 0.0031], [0.205, 0.0027]] as Curve,
  pitch: 0.00733,
};
const KNIFE = {
  width: [[0, 0], [0.001, 0.0085], [0.0025, 0.0128], [0.005, 0.0167], [0.0075, 0.0186], [0.0095, 0.019], [0.08, 0.017], [0.112, 0.0128],
    [0.122, 0.0108], [0.135, 0.0148], [0.165, 0.0185], [0.19, 0.0175], [0.205, 0.0145], [0.215, 0.0102], [0.221, 0.0058], [0.2245, 0.0016],
    [0.225, 0]] as Curve,
  thick: [[0, 0.0042], [0.06, 0.005], [0.11, 0.0045], [0.12, 0.0028], [0.13, 0.0017], [0.225, 0.0011]] as Curve,
  bottom: [[0, 0], [0.11, 0], [0.125, 0.0012], [0.17, 0.0008], [0.225, 0.0002]] as Curve,
  /** Ostrze od tej odległości; ostrze proste po stronie +y (przy talerzu), grzbiet opada do czubka. */
  blade: 0.122,
  edge: 0.0054,
};
const SPOON = {
  width: [[0, 0], [0.001, 0.0096], [0.003, 0.0159], [0.006, 0.0208], [0.009, 0.0232], [0.012, 0.024], [0.06, 0.0195], [0.118, 0.0085],
    [0.13, 0.0095], [0.141, 0.0112]] as Curve,
  thick: [[0, 0.0022], [0.1, 0.0025], [0.125, 0.003], [0.141, 0.0016]] as Curve,
  bottom: [[0, 0], [0.05, 0.002], [0.1, 0.0068], [0.125, 0.0102], [0.141, 0.0083]] as Curve,
  /** Czerpak: środek, półosie (wzdłuż, w poprzek), poszerzenie ku czubkowi, głębokość, ścianka [m]. */
  bowl: { cx: 0.1725, a: 0.0325, b: 0.021, egg: 0.1, depth: 0.0085, wall: 0.0012 },
};
/** Profile brył obrotowych (r, z) [m]: od środka spodu na zewnątrz, w górę i z powrotem do środka wierzchu. */
const PROFILES = {
  plate: [[0, 0.004], [0.072, 0.004], [0.074, 0.0006], [0.0765, 0], [0.0835, 0], [0.086, 0.0012], [0.088, 0.004], [0.105, 0.0085],
    [0.125, 0.0137], [0.1333, 0.0168], [0.135, 0.0192], [0.1343, 0.0214], [0.1324, 0.0228], [0.1295, 0.0233], [0.124, 0.0205],
    [0.103, 0.0148], [0.095, 0.0112], [0.088, 0.009], [0.08, 0.008], [0, 0.008]] as Curve,
  soup: [[0, 0.004], [0.046, 0.004], [0.048, 0.0006], [0.0505, 0], [0.0555, 0], [0.058, 0.0012], [0.06, 0.004], [0.068, 0.013], [0.076, 0.024],
    [0.083, 0.031], [0.09, 0.0345], [0.104, 0.0385], [0.1105, 0.0405], [0.1125, 0.0428], [0.1119, 0.0448], [0.11, 0.0458], [0.105, 0.0452],
    [0.093, 0.0418], [0.086, 0.0392], [0.081, 0.0355], [0.074, 0.0275], [0.066, 0.018], [0.058, 0.011], [0.05, 0.0085], [0.04, 0.008],
    [0, 0.008]] as Curve,
  wine: [[0, 0.0016], [0.02, 0.0009], [0.0335, 0.0002], [0.0352, 0.0008], [0.0353, 0.0018], [0.034, 0.0028], [0.022, 0.0042], [0.012, 0.0065],
    [0.006, 0.0105], [0.0042, 0.016], [0.0037, 0.035], [0.0036, 0.055], [0.0039, 0.068], [0.0055, 0.074], [0.0095, 0.079], [0.017, 0.0845],
    [0.027, 0.0925], [0.0365, 0.104], [0.0425, 0.118], [0.0435, 0.128], [0.0425, 0.141], [0.0393, 0.155], [0.0347, 0.169], [0.0313, 0.1797],
    [0.0306, 0.181], [0.0298, 0.1802], [0.03, 0.179], [0.0333, 0.169], [0.0379, 0.155], [0.0412, 0.141], [0.0422, 0.128], [0.0412, 0.118],
    [0.0352, 0.1045], [0.0258, 0.0935], [0.016, 0.086], [0.0085, 0.0812], [0.0035, 0.0795], [0, 0.079]] as Curve,
  water: [[0, 0.0012], [0.026, 0.0005], [0.0305, 0], [0.032, 0.001], [0.0325, 0.004], [0.0355, 0.04], [0.0385, 0.075], [0.0398, 0.0935],
    [0.0394, 0.095], [0.0386, 0.0946], [0.0386, 0.0935], [0.0373, 0.075], [0.0343, 0.04], [0.0313, 0.012], [0.028, 0.0085], [0, 0.008]] as Curve,
  flute: [[0, 0.0014], [0.02, 0.0008], [0.0315, 0.0002], [0.0325, 0.0008], [0.0324, 0.0018], [0.031, 0.0026], [0.02, 0.0038], [0.01, 0.006],
    [0.005, 0.0095], [0.0036, 0.015], [0.0032, 0.05], [0.0033, 0.085], [0.0045, 0.093], [0.008, 0.099], [0.0145, 0.108], [0.0215, 0.122],
    [0.0262, 0.14], [0.0275, 0.16], [0.0272, 0.18], [0.0262, 0.2], [0.0254, 0.2135], [0.0248, 0.215], [0.0241, 0.2143], [0.0243, 0.2132],
    [0.025, 0.2], [0.026, 0.18], [0.0263, 0.16], [0.025, 0.141], [0.0203, 0.1235], [0.0134, 0.1095], [0.0068, 0.1005], [0.003, 0.097],
    [0, 0.0965]] as Curve,
};
/** Podstawka pod talerz: profil względem promienia `R` (rant 15 mm albo ścianka pod kulki — z kulkami 30 mm). */
function chargerProfile(look: 'rim' | 'beads', R: number): Curve {
  const rim: Curve = [[0, 0], [R - 0.03, 0], [R - 0.018, 0.0025], [R - 0.008, 0.0075], [R - 0.0025, 0.0115], [R, 0.0135], [R - 0.0005, 0.0146],
    [R - 0.0025, 0.015], [R - 0.006, 0.0143], [R - 0.012, 0.0105], [R - 0.02, 0.006], [R - 0.028, 0.003], [R - 0.036, 0.0025], [0, 0.0025]];
  const beads: Curve = [[0, 0], [R - 0.034, 0], [R - 0.02, 0.004], [R - 0.011, 0.012], [R - 0.006, 0.018], [R - 0.0035, 0.0195],
    [R - 0.0055, 0.0205], [R - 0.0095, 0.0205], [R - 0.013, 0.0175], [R - 0.02, 0.01], [R - 0.028, 0.0045], [R - 0.038, 0.0025], [0, 0.0025]];
  return look === 'rim' ? rim : beads;
}
/** Wierzch środka podstawki (talerz stoi na nim), kulki: promień, odległość środka od brzegu, wysokość środka. */
const CHARGER_FLOOR = 0.0025;
const BEAD = { r: 0.005, inset: 0.0055, z: 0.025, pitch: 0.0105 };
/** Wierzch dna talerza płytkiego i głębokiego (od spodu talerza). */
const PLATE_FLOOR = 0.008;

const vsub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vcross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vdot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vunit = (a: V3): V3 => {
  const l = Math.sqrt(vdot(a, a));
  return l < 1e-15 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
};

/** Położenie części nakrycia w układzie nakrycia: przesunięcie i obrót wokół pionu `a` [rad]. */
interface Place { x: number; y: number; z: number; a: number }
const ORIGIN: Place = { x: 0, y: 0, z: 0, a: 0 };
const placeAt = (f: Place, p: V3): V3 => {
  const c = Math.cos(f.a);
  const s = Math.sin(f.a);
  return [f.x + p[0] * c - p[1] * s, f.y + p[0] * s + p[1] * c, f.z + p[2]];
};
const turnAt = (f: Place, n: V3): V3 => {
  const c = Math.cos(f.a);
  const s = Math.sin(f.a);
  return [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]];
};

/** Trójkąt przodem w stronę normalnych wierzchołków (zdegenerowany — pomijany). */
function face(piece: Piece, a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3) {
  const e = vcross(vsub(b, a), vsub(c, a));
  if (vdot(e, e) < 1e-30) return;
  const n: V3 = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
  if (vdot(e, n) < 0) piece.tri(a, c, b, na, nc, nb);
  else piece.tri(a, b, c, na, nb, nc);
}

/** Czworokąty między kolejnymi wierszami punktów (`closed` — wiersz zamknięty w pierścień), położone w `f`. */
function quads(piece: Piece, rows: V3[][], normals: V3[][], closed: boolean, f: Place) {
  const P = rows.map((row) => row.map((p) => placeAt(f, p)));
  const N = normals.map((row) => row.map((n) => turnAt(f, n)));
  const m = rows[0].length;
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j < (closed ? m : m - 1); j++) {
      const j1 = (j + 1) % m;
      face(piece, P[i][j], P[i + 1][j], P[i + 1][j1], N[i][j], N[i + 1][j], N[i + 1][j1]);
      face(piece, P[i][j], P[i + 1][j1], P[i][j1], N[i][j], N[i + 1][j1], N[i][j1]);
    }
  }
}

/**
 * Powierzchnia z siatki punktów (wiersze `rows[i]`, w wierszu punkty zamknięte w pierścień): normalne z różnic sąsiednich
 * punktów (pierścień zwinięty w punkt — z sąsiedniego wiersza), `flip` — w drugą stronę.
 */
function grid(piece: Piece, rows: V3[][], flip: boolean, f: Place) {
  const n = rows.length;
  const m = rows[0].length;
  const at = (i: number, j: number) => rows[i][(j + m) % m];
  const normals = rows.map((row, i) => row.map((_, j) => {
    let du = vsub(at(i, j + 1), at(i, j - 1));
    if (vdot(du, du) < 1e-20) {
      const k = i === 0 ? 1 : i === n - 1 ? n - 2 : i;
      du = vsub(at(k, j + 1), at(k, j - 1));
    }
    const dv = vsub(at(Math.min(n - 1, i + 1), j), at(Math.max(0, i - 1), j));
    const c = vunit(vcross(du, dv));
    return (flip ? [-c[0], -c[1], -c[2]] : c) as V3;
  }));
  quads(piece, rows, normals, true, f);
}

/** Zamknięcie pierścienia płaskim wachlarzem z normalną `n`. */
function cap(piece: Piece, ring: V3[], n: V3, f: Place) {
  const k = ring.length;
  const c: V3 = [0, 0, 0];
  for (const p of ring) for (let d = 0; d < 3; d++) c[d] += p[d] / k;
  const C = placeAt(f, c);
  const N = turnAt(f, n);
  for (let j = 0; j < k; j++) face(piece, C, placeAt(f, ring[j]), placeAt(f, ring[(j + 1) % k]), N, N, N);
}

/** Wartość z punktów kontrolnych (x rosnąco): przejście kosinusowe między punktami, poza zakresem — skrajna. */
function curve(points: Curve, x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      const u = (x - x0) / (x1 - x0);
      return y0 + ((y1 - y0) * (1 - Math.cos(Math.PI * u))) / 2;
    }
  }
  return points[points.length - 1][1];
}

/** Punkty od x0 (z nim) do x1 (bez niego) co ok. `step`. */
function steps(x0: number, x1: number, step: number): number[] {
  const n = Math.max(1, Math.round((x1 - x0) / step));
  return Array.from({ length: n }, (_, k) => x0 + ((x1 - x0) * k) / n);
}
/** Zaokrąglony koniec trzonka (gęściej przy końcu). */
const HANDLE_END = [0, 0.0005, 0.001, 0.002, 0.003, 0.0045, 0.006, 0.0075, 0.009, 0.0105];

const superellipse = (v: number, p: number) => (v < 0 ? -1 : 1) * Math.pow(Math.abs(v), p);

interface Station { x: number; y: number; z: number; w: number; t: number }
/**
 * Bryła wzdłuż osi x (sztućce, serwetki): w każdym przekroju superelipsa o szerokości `w` i grubości `t` (wykładnik `p` — 1:
 * elipsa, mniej — prostokąt z zaokrąglonymi brzegami), środek `y`, spód `z`; `caps` — zamknięta na początku i końcu.
 */
function loft(piece: Piece, stations: Station[], f: Place, ring: number, p: number, caps: [boolean, boolean]) {
  const rows = stations.map((s) => Array.from({ length: ring }, (_, j) => {
    const a = (j / ring) * Math.PI * 2;
    return [s.x, s.y + (s.w / 2) * superellipse(Math.cos(a), p), s.z + s.t / 2 + (s.t / 2) * superellipse(Math.sin(a), p)] as V3;
  }));
  grid(piece, rows, false, f);
  if (caps[0]) cap(piece, rows[0], [-1, 0, 0], f);
  if (caps[1]) cap(piece, rows[rows.length - 1], [1, 0, 0], f);
}

/**
 * Bryła obrotowa wokół pionu w (cx, cy, z0): profil (r, z) od środka spodu na zewnątrz, w górę i z powrotem (bryła po lewej
 * stronie profilu) — normalne z kierunku profilu.
 */
function lathe(piece: Piece, profile: Curve, cx: number, cy: number, z0: number, segs: number, f: Place) {
  const n = profile.length;
  const rows: V3[][] = [];
  const normals: V3[][] = [];
  for (let i = 0; i < n; i++) {
    const [r, z] = profile[i];
    const a = profile[Math.max(0, i - 1)];
    const b = profile[Math.min(n - 1, i + 1)];
    const dr = b[0] - a[0];
    const dz = b[1] - a[1];
    const row: V3[] = [];
    const nrow: V3[] = [];
    for (let j = 0; j < segs; j++) {
      const t = (j / segs) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      row.push([cx + r * c, cy + r * s, z0 + z]);
      nrow.push(vunit([dz * c, dz * s, -dr]));
    }
    rows.push(row);
    normals.push(nrow);
  }
  quads(piece, rows, normals, true, f);
}

/** Widelec (HENDI Profi Line 205 mm): trzonek z zaokrąglonym końcem wygięty w łuk, szyjka, czerpak i 4 zęby podgięte do góry. */
function fork(piece: Piece, f: Place) {
  const xs = [...HANDLE_END, ...steps(0.012, 0.168, 0.006), 0.168];
  loft(piece, xs.map((x) => ({ x, y: 0, z: curve(FORK.bottom, x), w: curve(FORK.width, x), t: curve(FORK.thick, x) })), f, 12, 0.5, [false, true]);
  const tx = [0.164, 0.168, 0.173, 0.178, 0.183, 0.188, 0.193, 0.197, 0.2, 0.2025, 0.204, 0.205];
  for (let k = 0; k < 4; k++) {
    const y = (k - 1.5) * FORK.pitch;
    loft(piece, tx.map((x) => {
      const tip = x > 0.2015 ? Math.sqrt(Math.max(0, 1 - ((x - 0.2015) / 0.0035) ** 2)) : 1;
      return { x, y, z: curve(FORK.bottom, x), w: curve(FORK.tineWidth, x) * tip, t: 0.0016 };
    }), f, 8, 0.6, [false, false]);
  }
}

/** Nóż (HENDI Profi Line 225 mm): trzonek, bolster, ostrze prosto przy talerzu, grzbiet opadający do zaokrąglonego czubka. */
function knife(piece: Piece, f: Place) {
  const xs = [...HANDLE_END, ...steps(0.0095, 0.12, 0.006), 0.12, 0.122, 0.126, 0.13, ...steps(0.135, 0.215, 0.006), 0.215, 0.218, 0.221,
    0.223, 0.2245, 0.225];
  loft(piece, xs.map((x) => {
    const w = curve(KNIFE.width, x);
    return { x, y: x <= KNIFE.blade ? 0 : KNIFE.edge - w / 2, z: curve(KNIFE.bottom, x), w, t: curve(KNIFE.thick, x) };
  }), f, 12, 0.5, [false, false]);
}

/** Łyżka (HENDI Profi Line 205 mm; `k` — skala długości i szerokości, łyżka deserowa 186 mm): trzonek i czerpak z wklęsłym wnętrzem. */
function spoon(piece: Piece, f: Place, k: number) {
  const xs = [...HANDLE_END, ...steps(0.012, 0.141, 0.006), 0.141];
  loft(piece, xs.map((x) => ({ x: x * k, y: 0, z: curve(SPOON.bottom, x), w: curve(SPOON.width, x) * k, t: curve(SPOON.thick, x) })),
    f, 12, 0.5, [false, true]);
  const { cx, a, b, egg, depth, wall } = SPOON.bowl;
  const top = depth + wall;
  const rings = [0, 0.2, 0.4, 0.55, 0.68, 0.79, 0.88, 0.95, 1];
  const at = (r: number, j: number, z: number): V3 => {
    const t = (j / 24) * Math.PI * 2;
    return [k * (cx + a * r * Math.cos(t)), k * b * r * Math.sin(t) * (1 + egg * Math.cos(t)), z];
  };
  const inner = rings.map((r) => Array.from({ length: 24 }, (_, j) => at(r, j, top - depth * (1 - r * r))));
  const outer = rings.map((r) => Array.from({ length: 24 }, (_, j) => at(r, j, top - depth * (1 - r * r) - wall)));
  grid(piece, inner, true, f);
  grid(piece, outer, false, f);
  grid(piece, [outer[outer.length - 1], inner[inner.length - 1]], false, f);
}

/** Serwetka złożona: płat o zaokrąglonych brzegach (`p` 0,25) od x0 do x1, szerokość `w`, grubość `t`, środek `y`, spód `z`. */
function napkinSlab(piece: Piece, x0: number, x1: number, y: number, z: number, w: number, t: number) {
  const xs = [x0, x0 + 0.002, x1 - 0.002, x1];
  loft(piece, xs.map((x, i) => {
    const end = i === 0 || i === xs.length - 1;
    return { x, y, z, w: end ? w - 0.004 : w, t: end ? t * 0.6 : t };
  }), ORIGIN, 16, 0.25, [true, true]);
}

/** Serwetka stojąca: wachlarz z 14 zakładek zebrany u dołu (y ±2,2 cm), promień 16,5 cm, zakładki ±12 mm. */
function napkinFan(piece: Piece, cx: number, z: number) {
  const K = 14;
  const R = 0.165;
  const ray = (k: number) => {
    const e = k % 2 === 0 ? -1 : 1;
    const al = -1.2 + (2.4 * k) / K;
    const base: V3 = [cx + e * 0.002, -0.022 + (0.044 * k) / K, z];
    const out: V3 = [cx + e * 0.012, R * Math.sin(al), z + R * Math.cos(al)];
    const mid: V3 = [cx + e * 0.008, base[1] + 0.55 * (out[1] - base[1]), base[2] + 0.55 * (out[2] - base[2])];
    return [base, mid, out];
  };
  for (let k = 0; k < K; k++) {
    const r0 = ray(k);
    const r1 = ray(k + 1);
    for (let s = 0; s < 2; s++) {
      for (const [a, b, c] of [[r0[s], r0[s + 1], r1[s + 1]], [r0[s], r1[s + 1], r1[s]]]) {
        const n = vunit(vcross(vsub(b, a), vsub(c, a)));
        const m: V3 = [-n[0], -n[1], -n[2]];
        piece.tri(a, b, c, n, n, n);
        piece.tri(a, c, b, m, m, m);
      }
    }
  }
}

/**
 * Nakrycie jednego miejsca (x od krawędzi stołu w głąb, y w lewo patrząc z krzesła, z = 0 na blacie): podkładka (rant albo
 * kulki), talerz płytki i głęboki, serwetka, widelec z lewej, nóż i łyżka z prawej, łyżka deserowa nad talerzem, szklanka
 * do wody, kieliszki do wina i szampana nad nożem — z wymiarów `WARE_MODELS`. Brak nakrycia — pusta lista.
 */
export function placeMeshes(d: TableDressing): MeyerMesh[] {
  if (!hasPlace(d)) return [];
  const s = placeSize(d);
  const cut = d.cutlery !== 'none';
  const id = `place:${d.plates}:${d.charger}:${mm(s)}:${d.napkin}:${cut ? 1 : 0}:${d.wine ? 1 : 0}${d.water ? 1 : 0}${d.flute ? 1 : 0}`;
  return cached(id, () => {
    const parts = new Roles();
    const cx = TABLE_WARE.edge + s / 2;
    let base = 0;
    if (d.charger !== 'none') {
      const charger = parts.of('charger');
      const R = s / 2;
      lathe(charger, chargerProfile(d.charger, R), cx, 0, 0, 48, ORIGIN);
      if (d.charger === 'beads') {
        // Kulki osobno (u539) — własny kolor, np. czarne na złotej albo złote na transparentnej.
        const bead = parts.of('bead');
        const r = R - BEAD.inset;
        const n = Math.max(12, Math.round((Math.PI * 2 * r) / BEAD.pitch));
        const ball: Curve = [0, 1, 2, 3, 4].map((i) => [BEAD.r * Math.sin((i * Math.PI) / 4), -BEAD.r * Math.cos((i * Math.PI) / 4)]);
        for (let k = 0; k < n; k++) {
          const t = (k / n) * Math.PI * 2;
          lathe(bead, ball, cx + r * Math.cos(t), r * Math.sin(t), BEAD.z, 6, ORIGIN);
        }
      }
      base = CHARGER_FLOOR;
    }
    let top = base;
    if (d.plates !== 'none') {
      const plate = parts.of('plate');
      lathe(plate, PROFILES.plate, cx, 0, base, 40, ORIGIN);
      top = base + PLATE_FLOOR;
      if (d.plates === 'soup') {
        lathe(plate, PROFILES.soup, cx, 0, top, 40, ORIGIN);
        top += PLATE_FLOOR;
      }
    }
    if (d.napkin !== 'none') {
      const napkin = parts.of('napkin');
      if (d.napkin === 'plate') {
        // Na talerzu głębokim serwetka leży na jego rancie.
        const z = d.plates === 'soup' ? base + PLATE_FLOOR + WARE_MODELS.soup.height : top;
        napkinSlab(napkin, cx - 0.065, cx + 0.065, 0, z, 0.22, 0.004);
        napkinSlab(napkin, cx - 0.06, cx + 0.05, 0.01, z + 0.004, 0.16, 0.003);
      } else if (d.napkin === 'fan') {
        napkinFan(napkin, cx, top);
      } else {
        napkinSlab(napkin, 0.04, 0.24, s / 2 + 0.075, 0, 0.1, 0.005);
      }
    }
    if (cut) {
      const metal = parts.of('cutlery');
      const side = d.napkin === 'side';
      fork(metal, { x: 0.04, y: side ? s / 2 + 0.075 : s / 2 + 0.028, z: side ? 0.005 : 0, a: 0 });
      knife(metal, { x: 0.04, y: -(s / 2 + 0.022), z: 0, a: 0 });
      spoon(metal, { x: 0.04, y: -(s / 2 + 0.06), z: 0, a: 0 }, 1);
      const k = WARE_MODELS.dessert.length / WARE_MODELS.spoon.length;
      spoon(metal, { x: TABLE_WARE.edge + s + 0.02, y: -WARE_MODELS.dessert.length / 2, z: 0, a: Math.PI / 2 }, k);
    }
    if (d.wine || d.water || d.flute) {
      const glass = parts.of('glass');
      const xg = TABLE_WARE.edge + s + 0.035;
      if (d.water) lathe(glass, PROFILES.water, xg, -s / 2 + 0.02, 0, 32, ORIGIN);
      if (d.wine) lathe(glass, PROFILES.wine, xg - 0.045, -s / 2 - 0.06, 0, 32, ORIGIN);
      if (d.flute) lathe(glass, PROFILES.flute, xg + 0.03, -s / 2 + 0.1, 0, 32, ORIGIN);
    }
    return parts.done(id, {
      charger: TABLE_WARE.chargerColor, bead: TABLE_WARE.beadColor, plate: TABLE_WARE.plate, napkin: TABLE_WARE.napkinColor, cutlery: CUTLERY_COLORS.silver, glass: TABLE_WARE.glass,
    });
  });
}

// MARK: Serweta przewieszona i wianek na stół (u473)

/**
 * Serweta przewieszona przez krawędź stołu pod nakryciem (u473): pas tkaniny szer. 30 cm i grubości 1,5 mm leży na blacie od
 * 5 cm za podkładką (talerzem) do krawędzi, przechodzi przez krawędź i zwisa 35 cm; przy stole okrągłym opływa krawędź
 * (każdy punkt w poprzek pasa zagina się na okręgu obrusa i zwisa po walcu obrusa).
 */
export const DRAPE = { width: 0.3, beyond: 0.05, hang: 0.35, thickness: 0.0015, lift: 0.0002, across: 12, bend: 3 } as const;

/**
 * Serweta przy jednym miejscu (układ nakrycia: x od krawędzi stołu w głąb, y w lewo, z = 0 na blacie). `radius` — odległość
 * miejsca od środka stołu okrągłego (`null` — prosta krawędź), `extra` — obrus wystaje poza krawędź blatu (ze zwisem: 1 cm).
 * Bez serwety — pusta lista.
 */
export function drapeMeshes(d: TableDressing, radius: number | null, extra: number): MeyerMesh[] {
  if (!d.drape) return [];
  const L = TABLE_WARE.edge + placeSize(d) + DRAPE.beyond;
  const id = `drape:${radius === null ? 'flat' : mm(radius)}:${mm(extra)}:${mm(L)}`;
  return cached(id, () => {
    const parts = new Roles();
    const piece = parts.of('drape');
    const t = DRAPE.thickness;
    const r0 = t / 2 + DRAPE.lift;
    const J = radius === null ? 1 : DRAPE.across;
    const rc = radius === null ? 0 : radius + extra;
    // Środek grubości pasa i kierunek „na zewnątrz” tkaniny w stacjach wzdłuż pasa: na blacie, przez krawędź, na dole zwisu.
    const centers: V3[][] = [];
    const outward: V3[][] = [];
    const stations = 3 + DRAPE.bend;
    for (let i = 0; i < stations; i++) {
      centers.push([]);
      outward.push([]);
    }
    for (let j = 0; j <= J; j++) {
      const v = -DRAPE.width / 2 + (DRAPE.width * j) / J;
      let corner: V3;
      let n: V3;
      if (radius === null) {
        corner = [-extra, v, 0];
        n = [-1, 0, 0];
      } else {
        const th = Math.asin(v / rc);
        corner = [radius - rc * Math.cos(th), rc * Math.sin(th), 0];
        n = [-Math.cos(th), Math.sin(th), 0];
      }
      const at = (i: number, p: V3, o: V3) => {
        centers[i].push(p);
        outward[i].push(o);
      };
      at(0, [L, v, r0], [0, 0, 1]);
      for (let k = 0; k <= DRAPE.bend; k++) {
        const a = (k / DRAPE.bend) * (Math.PI / 2);
        const o: V3 = [n[0] * Math.sin(a), n[1] * Math.sin(a), Math.cos(a)];
        at(1 + k, [corner[0] + r0 * o[0], corner[1] + r0 * o[1], r0 * o[2]], o);
      }
      at(stations - 1, [corner[0] + r0 * n[0], corner[1] + r0 * n[1], -DRAPE.hang], n);
    }
    const off = (i: number, j: number, s: number): V3 => {
      const c = centers[i][j];
      const o = outward[i][j];
      return [c[0] + (s * t * o[0]) / 2, c[1] + (s * t * o[1]) / 2, c[2] + (s * t * o[2]) / 2];
    };
    const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
    const quad = (a: V3, b: V3, c: V3, e: V3, na: V3, nb: V3, nc: V3, ne: V3) => {
      face(piece, a, b, c, na, nb, nc);
      face(piece, a, c, e, na, nc, ne);
    };
    for (let i = 0; i + 1 < stations; i++) {
      for (let j = 0; j < J; j++) {
        // Wierzch (na zewnątrz) i spód pasa.
        quad(off(i, j, 1), off(i + 1, j, 1), off(i + 1, j + 1, 1), off(i, j + 1, 1), outward[i][j], outward[i + 1][j], outward[i + 1][j + 1], outward[i][j + 1]);
        quad(off(i, j, -1), off(i, j + 1, -1), off(i + 1, j + 1, -1), off(i + 1, j, -1),
          neg(outward[i][j]), neg(outward[i][j + 1]), neg(outward[i + 1][j + 1]), neg(outward[i + 1][j]));
      }
      // Boki pasa (brzegi wzdłuż).
      for (const [j, k] of [[0, 1], [J, J - 1]]) {
        const side = vunit(vsub(centers[i][j], centers[i][k]));
        const side1 = vunit(vsub(centers[i + 1][j], centers[i + 1][k]));
        quad(off(i, j, 1), off(i, j, -1), off(i + 1, j, -1), off(i + 1, j, 1), side, side, side1, side1);
      }
    }
    // Końce: na blacie (w głąb stołu) i dół zwisu.
    for (let j = 0; j < J; j++) {
      quad(off(0, j, 1), off(0, j + 1, 1), off(0, j + 1, -1), off(0, j, -1), [1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]);
      const e = stations - 1;
      quad(off(e, j, 1), off(e, j, -1), off(e, j + 1, -1), off(e, j + 1, 1), [0, 0, -1], [0, 0, -1], [0, 0, -1], [0, 0, -1]);
    }
    return parts.done(id, { drape: TABLE_WARE.drapeColor });
  });
}

/**
 * Wianek na środek stołu (u473) — wymiary [m]. Gwiazdy betlejemskie: główki na obwodzie wianka (ok. co 11 cm, na przemian
 * bliżej środka i na zewnątrz — pełny wieniec), przykwiatki 8 + 6 (lancetowate, ze zgiętym nerwem), 7 kwiatów w środku
 * główki, 6 liści pod główką i wieniec liści na brzegach pierścienia zieleni.
 * Iglasty: pierścień z gałązkami w pięciu rzędach (co ok. 2,4 cm), 8 bombek w kolorze wianka (Ø 5,6 cm) i 8 złotych (Ø 4 cm).
 * Świece słupkowe Ø 8 cm (25, 20 i 15 cm; przy małym wianku jedna 20 cm) w środku, lampiony 8 × 8 × 10 cm z tealightami
 * dookoła (cztery, 7 cm za wiankiem).
 */
export const WREATH = {
  head: { pitch: 0.11, z: 0.065, maxR: 0.09, overlap: 1.5, stagger: 0.03, leaf: 0.1 },
  base: { inset: { poinsettia: 0.126, pine: 0.1 }, poinsettia: [0.05, 0.04], pine: [0.06, 0.045] },
  sprig: { pitch: 0.024, rows: 0.025, length: 0.085, r: 0.014 },
  bauble: { r: 0.028, gold: 0.02 },
  pillar: { r: 0.04, heights: [0.25, 0.2, 0.15], ring: 0.05, single: 0.2 },
  lantern: { size: 0.08, height: 0.1, wall: 0.003, gap: 0.07 },
} as const;

/** Płomień świecy (profil r, z od dołu) i kubek tealighta. */
const FLAME: Curve = [[0, 0], [0.0035, 0.004], [0.0048, 0.01], [0.004, 0.017], [0.0022, 0.024], [0, 0.03]];
const TEALIGHT: Curve = [[0, 0], [0.019, 0], [0.019, 0.016], [0.0185, 0.016], [0.0185, 0.0015], [0, 0.0015]];

/**
 * Liść albo przykwiatek: lancetowaty płat od nasady `o` wzdłuż `dir` (jednostkowy), `up` — prostopadle do płata; szerokość
 * najwięcej w 40% długości, nerw środkowy wyżej od brzegów o `fold` × półszerokość, koniec opada o `droop` × długość.
 */
function leaf(piece: Piece, o: V3, dir: V3, up: V3, L: number, W: number, fold: number, droop: number) {
  const side = vunit(vcross(up, dir));
  const n = 6;
  const rows: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const hw = (W / 2) * Math.sin(Math.PI * Math.pow(u, 0.75));
    const lift = droop * L * u * u;
    rows.push([-1, 0, 1].map((s) => {
      const h = lift + (1 - Math.abs(s)) * fold * hw;
      return [o[0] + dir[0] * u * L + side[0] * s * hw + up[0] * h, o[1] + dir[1] * u * L + side[1] * s * hw + up[1] * h,
        o[2] + dir[2] * u * L + side[2] * s * hw + up[2] * h] as V3;
    }));
  }
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < 2; s++) {
      for (const [a, b, c] of [[rows[i][s], rows[i + 1][s], rows[i + 1][s + 1]], [rows[i][s], rows[i + 1][s + 1], rows[i][s + 1]]]) {
        const e = vcross(vsub(b, a), vsub(c, a));
        if (vdot(e, e) < 1e-20) continue;
        const nn = vunit(e);
        const m: V3 = [-nn[0], -nn[1], -nn[2]];
        piece.tri(a, b, c, nn, nn, nn);
        piece.tri(a, c, b, m, m, m);
      }
    }
  }
}

/** Liść w płaszczyźnie główki: kierunek `beta` [rad] w bazie (e1, e2), uniesiony o `elev` [rad] ku normalnej `c`. */
function leafAt(piece: Piece, o: V3, e1: V3, e2: V3, c: V3, beta: number, elev: number, L: number, W: number, fold: number, droop: number) {
  const d: V3 = [e1[0] * Math.cos(beta) + e2[0] * Math.sin(beta), e1[1] * Math.cos(beta) + e2[1] * Math.sin(beta), e1[2] * Math.cos(beta) + e2[2] * Math.sin(beta)];
  const dir: V3 = [d[0] * Math.cos(elev) + c[0] * Math.sin(elev), d[1] * Math.cos(elev) + c[1] * Math.sin(elev), d[2] * Math.cos(elev) + c[2] * Math.sin(elev)];
  const up: V3 = [c[0] * Math.cos(elev) - d[0] * Math.sin(elev), c[1] * Math.cos(elev) - d[1] * Math.sin(elev), c[2] * Math.cos(elev) - d[2] * Math.sin(elev)];
  leaf(piece, o, dir, up, L, W, fold, droop);
}

/** Pierścień (przekrój — półelipsa o półszerokości `hw` i wysokości `hb`) na promieniu `R`. */
function ringBase(piece: Piece, R: number, hw: number, hb: number) {
  const profile: Curve = [[R - hw, 0], [R + hw, 0]];
  for (let k = 0; k <= 8; k++) {
    const a = (k / 8) * Math.PI;
    profile.push([R + hw * Math.cos(a), hb * Math.sin(a)]);
  }
  lathe(piece, profile, 0, 0, 0, 48, ORIGIN);
}

/** Świeca słupkowa (promień `r`, wysokość `h`) z knotem i płomieniem w (x, y, z). */
function pillar(parts: Roles, x: number, y: number, z: number, r: number, h: number) {
  lathe(parts.of('wax'), [[0, 0], [r, 0], [r, h - 0.006], [r - 0.004, h], [0, h - 0.003]], x, y, z, 24, ORIGIN);
  parts.of('wick').frustum([x, y, z + h - 0.004], [x, y, z + h + 0.008], 0.0012, 0.0008, 5, true);
  lathe(parts.of('flame'), FLAME, x, y, z + h + 0.004, 10, ORIGIN);
}

/** Lampion: szklany kubik bez wieka, złota obręcz u góry i tealight w środku. */
function lantern(parts: Roles, x: number, y: number) {
  const { size, height, wall } = WREATH.lantern;
  const h = size / 2;
  const glass = parts.of('glass');
  glass.box(x - h, x + h, y - h, y + h, 0, 0.004);
  glass.box(x - h, x - h + wall, y - h, y + h, 0.004, height);
  glass.box(x + h - wall, x + h, y - h, y + h, 0.004, height);
  glass.box(x - h + wall, x + h - wall, y - h, y - h + wall, 0.004, height);
  glass.box(x - h + wall, x + h - wall, y + h - wall, y + h, 0.004, height);
  const gilt = parts.of('gilt');
  gilt.box(x - h - 0.001, x + h + 0.001, y - h - 0.001, y - h + 0.004, height - 0.006, height);
  gilt.box(x - h - 0.001, x + h + 0.001, y + h - 0.004, y + h + 0.001, height - 0.006, height);
  gilt.box(x - h - 0.001, x - h + 0.004, y - h + 0.004, y + h - 0.004, height - 0.006, height);
  gilt.box(x + h - 0.004, x + h + 0.001, y - h + 0.004, y + h - 0.004, height - 0.006, height);
  lathe(parts.of('metal'), TEALIGHT, x, y, 0.004, 20, ORIGIN);
  lathe(parts.of('wax'), [[0, 0], [0.0182, 0], [0.0182, 0.0105], [0, 0.0105]], x, y, 0.0055, 20, ORIGIN);
  parts.of('wick').frustum([x, y, 0.015], [x, y, 0.022], 0.001, 0.0007, 5, true);
  lathe(parts.of('flame'), FLAME.map(([r, z]) => [r * 0.8, z * 0.75] as [number, number]), x, y, 0.019, 10, ORIGIN);
}

/** Gwiazdy betlejemskie na pierścieniu zieleni (promień główek `R`). */
function poinsettias(parts: Roles, R: number) {
  const H = WREATH.head;
  const greens = parts.of('greens');
  ringBase(greens, R, WREATH.base.poinsettia[0], WREATH.base.poinsettia[1]);
  const bloom = parts.of('bloom');
  const bud = parts.of('bud');
  const N = Math.max(5, Math.round((Math.PI * 2 * R) / H.pitch));
  const rh = Math.min(H.maxR, ((Math.PI * R) / N) * H.overlap);
  // Wieniec liści na brzegach pierścienia: na zewnątrz i do środka, opadające.
  const M = Math.max(8, Math.round((Math.PI * 2 * R) / 0.06));
  const up: V3 = [0, 0, 1];
  for (let k = 0; k < M; k++) {
    const phi = ((k + 0.5) / M) * Math.PI * 2;
    const radial: V3 = [Math.cos(phi), Math.sin(phi), 0];
    const tangent: V3 = [-Math.sin(phi), Math.cos(phi), 0];
    const [hw, hb] = WREATH.base.poinsettia;
    for (const side of [1, -1]) {
      const r = R + side * hw * 0.6;
      leafAt(greens, [r * radial[0], r * radial[1], hb * 0.8], [side * radial[0], side * radial[1], 0], tangent, up, (k % 2) * 0.3 - 0.15,
        -0.2, H.leaf * (side > 0 ? 1 : 0.8), H.leaf * 0.45, 0.12, -0.06);
    }
  }
  for (let k = 0; k < N; k++) {
    const phi = (k / N) * Math.PI * 2;
    const radial: V3 = [Math.cos(phi), Math.sin(phi), 0];
    const e1: V3 = [-Math.sin(phi), Math.cos(phi), 0];
    const out = k % 2 === 0 ? 1 : -1;
    const tilt = out * 0.35;
    const r = R + out * H.stagger;
    const c: V3 = [radial[0] * Math.sin(tilt), radial[1] * Math.sin(tilt), Math.cos(tilt)];
    const e2 = vcross(c, e1);
    const o: V3 = [r * radial[0], r * radial[1], H.z + (out > 0 ? 0 : 0.012)];
    const spin = k * 0.37;
    for (let i = 0; i < 6; i++) {
      leafAt(greens, [o[0] - c[0] * 0.01, o[1] - c[1] * 0.01, o[2] - c[2] * 0.01], e1, e2, c, spin + 0.3 + (i / 6) * Math.PI * 2, -0.05,
        1.25 * rh, 0.5 * rh, 0.12, -0.1);
    }
    for (let i = 0; i < 8; i++) leafAt(bloom, o, e1, e2, c, spin + (i / 8) * Math.PI * 2, 0.1, rh, 0.42 * rh, 0.18, -0.12);
    const o2: V3 = [o[0] + c[0] * 0.006, o[1] + c[1] * 0.006, o[2] + c[2] * 0.006];
    for (let i = 0; i < 6; i++) leafAt(bloom, o2, e1, e2, c, spin + Math.PI / 6 + (i / 6) * Math.PI * 2, 0.45, 0.62 * rh, 0.28 * rh, 0.15, -0.05);
    const center: V3 = [o[0] + c[0] * 0.012, o[1] + c[1] * 0.012, o[2] + c[2] * 0.012];
    bud.sphere(center, c, 0.0045, 4, 6);
    for (let i = 0; i < 6; i++) {
      const b = (i / 6) * Math.PI * 2;
      const p: V3 = [center[0] + 0.008 * (e1[0] * Math.cos(b) + e2[0] * Math.sin(b)), center[1] + 0.008 * (e1[1] * Math.cos(b) + e2[1] * Math.sin(b)),
        center[2] + 0.008 * (e1[2] * Math.cos(b) + e2[2] * Math.sin(b)) - 0.002];
      bud.sphere(p, c, 0.0045, 4, 6);
    }
  }
}

/** Wianek iglasty: pierścień z gałązkami (trzy rzędy, wszystkie w tę samą stronę obwodu) i bombki. */
function pineWreath(parts: Roles, R: number) {
  const S = WREATH.sprig;
  const [hw, hb] = WREATH.base.pine;
  const greens = parts.of('greens');
  ringBase(greens, R, hw, hb);
  for (const row of [-2, -1, 0, 1, 2]) {
    const r = R + row * S.rows;
    const n = Math.max(8, Math.round((Math.PI * 2 * r) / S.pitch));
    const z = hb * Math.sqrt(Math.max(0, 1 - ((row * S.rows) / hw) ** 2));
    for (let j = 0; j < n; j++) {
      const phi = (j / n) * Math.PI * 2 + row * 0.4;
      const radial: V3 = [Math.cos(phi), Math.sin(phi), 0];
      const tangent: V3 = [-Math.sin(phi), Math.cos(phi), 0];
      const dir = vunit([0.75 * tangent[0] + 0.2 * row * radial[0], 0.75 * tangent[1] + 0.2 * row * radial[1], 0.45 - 0.12 * Math.abs(row)]);
      const b: V3 = [r * radial[0], r * radial[1], z];
      greens.frustum([b[0] - dir[0] * 0.01, b[1] - dir[1] * 0.01, b[2] - dir[2] * 0.01],
        [b[0] + dir[0] * S.length, b[1] + dir[1] * S.length, b[2] + dir[2] * S.length], S.r, 0.003, 5, true);
    }
  }
  const bloom = parts.of('bloom');
  const gilt = parts.of('gilt');
  for (let k = 0; k < 8; k++) {
    const phi = (k / 8) * Math.PI * 2;
    const r = R + (k % 2 === 0 ? 0.03 : -0.02);
    const c: V3 = [r * Math.cos(phi), r * Math.sin(phi), 0.085];
    bloom.sphere(c, [0, 0, 1], WREATH.bauble.r, 8, 12);
    gilt.frustum([c[0], c[1], c[2] + WREATH.bauble.r - 0.003], [c[0], c[1], c[2] + WREATH.bauble.r + 0.007], 0.007, 0.007, 8, true);
    const g = phi + Math.PI / 8;
    gilt.sphere([R * Math.cos(g), R * Math.sin(g), 0.085], [0, 0, 1], WREATH.bauble.gold, 6, 10);
  }
}

/**
 * Wianek na środek stołu (u473): środek w (0, 0), z = 0 na blacie; średnica, rodzaj i świece z ustawień stołu. Bez wianka —
 * pusta lista.
 */
export function wreathMeshes(d: TableDressing): MeyerMesh[] {
  const style = d.wreath;
  if (style === 'none') return [];
  const D = d.wreathSize;
  const id = `wreath:${d.wreath}:${mm(D)}:${d.wreathCandles}`;
  return cached(id, () => {
    const parts = new Roles();
    const R = Math.max(0.06, D / 2 - WREATH.base.inset[style]);
    if (style === 'poinsettia') poinsettias(parts, R);
    else pineWreath(parts, R);
    if (d.wreathCandles === 'pillars' || d.wreathCandles === 'all') {
      const P = WREATH.pillar;
      if (R - 0.07 >= 0.095) {
        P.heights.forEach((h, k) => {
          const a = Math.PI / 2 + (k * Math.PI * 2) / 3;
          pillar(parts, P.ring * Math.cos(a), P.ring * Math.sin(a), 0, P.r, h);
        });
      } else {
        pillar(parts, 0, 0, 0, P.r, P.single);
      }
    }
    if (d.wreathCandles === 'lanterns' || d.wreathCandles === 'all') {
      const r = D / 2 + WREATH.lantern.gap;
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + (k * Math.PI) / 2;
        lantern(parts, r * Math.cos(a), r * Math.sin(a));
      }
    }
    return parts.done(id, {
      greens: TABLE_WARE.leaf, bloom: TABLE_WARE.wreathColor, bud: TABLE_WARE.bud, gilt: TABLE_WARE.gilt, wax: TABLE_WARE.wax,
      wick: TABLE_WARE.wick, flame: TABLE_WARE.flame, metal: TABLE_WARE.metal, glass: TABLE_WARE.glass,
    });
  });
}

/** Środki wianków na stole (układ stołu, długość wzdłuż y): okrągły — jeden, prostokątny — co ok. 2 m długości. */
export function wreathSpots(round: boolean, length: number): [number, number][] {
  if (round) return [[0, 0]];
  const n = Math.max(1, Math.round(length / 2));
  return Array.from({ length: n }, (_, k) => [0, -length / 2 + ((k + 0.5) * length) / n] as [number, number]);
}

/** Parametry nakrycia dla wizualizatora (`cadScene` → `geometry.py`): wartości po odczycie, kieliszki jako lista. */
export function tableDressingCad(p: Record<string, SceneParamValue>): Record<string, unknown> {
  const d = tableDressing(p);
  return {
    cloth: d.cloth, cloth_color: d.clothColor, chair: d.chair, chair_color: d.chairColor, ...(d.sash ? { sash_color: d.sash } : {}),
    plates: d.plates, charger: d.charger, charger_color: d.chargerColor, charger_size: d.chargerSize,
    charger_clear: d.chargerClear, charger_bead_color: d.beadColor,
    napkin: d.napkin, napkin_color: d.napkinColor, cutlery: d.cutlery,
    glasses: [...(d.water ? ['water'] : []), ...(d.wine ? ['wine'] : []), ...(d.flute ? ['flute'] : [])],
    ...(d.drape ? { drape_color: d.drape } : {}),
    wreath: d.wreath, wreath_color: d.wreathColor, wreath_candles: d.wreathCandles, wreath_size: d.wreathSize,
  };
}

// MARK: Bufet: bemary, ekspres do kawy, szklanki, patery z ciastem (u540)

/**
 * Wyposażenie stołu bufetowego (u540) — bryły z wymiarów typowych wyrobów HoReCa (te same w Swift i w `tableware.py`):
 * - bemar prostokątny GN 1/1 (np. Hendi / Bartscher): 630 × 360 mm, wys. 310 mm — stelaż na czterech nóżkach, wanna na wodę,
 *   pojemnik GN z rantem, pokrywa łukowa z uchwytem, dwa palniki;
 * - bemar okrągły: Ø 460 mm, wys. 310 mm — trzy nóżki, wanna, pokrywa kopułowa z gałką, palnik;
 * - ekspres automatyczny (jak Jura GIGA X8 Professional): 320 × 420 × 600 mm — obudowa, ekran, wylewka, ociekacz, pojemnik
 *   na ziarna i dwie filiżanki;
 * - szklanki (jak Krosno Pure 300 ml, profil `water`) w rzędach co 85 mm;
 * - patera Ø 320 mm na nóżce (wys. 120 mm) z ciastem Ø 220 mm (biszkopt 70 mm, polewa 15 mm).
 * Układ elementu bufetu: x w poprzek blatu, y wzdłuż, z = 0 na blacie; bryły — początek na blacie w środku podstawy.
 */
export type BuffetWare = 'chafer-rect' | 'chafer-round' | 'coffee' | 'glasses' | 'cake';
export const BUFFET_WARE = {
  chaferRect: { length: 0.63, width: 0.36, height: 0.31 },
  chaferRound: { diameter: 0.46, height: 0.31 },
  coffee: { width: 0.32, depth: 0.42, height: 0.6 },
  glassPitch: 0.085,
  cake: { diameter: 0.32, height: 0.205 },
  maxGlasses: 60,
  maxCakes: 8,
} as const;
export const BUFFET_COLORS: Record<'steel' | 'handle' | 'machine' | 'screen' | 'cup' | 'stand' | 'cake' | 'icing', string> = {
  steel: '#c9cdd2', handle: '#2b2c30', machine: '#26272b', screen: '#24384d', cup: '#f7f6f2', stand: '#f7f6f2', cake: '#c98f5a', icing: '#f4ead8',
};

export interface BuffetSlot {
  ware: BuffetWare;
  /** Środek wzdłuż blatu [m]. */
  ly: number;
  /** Skala brył (1 — pełny rozmiar; mniej, gdy wyposażenie nie mieści się na blacie). */
  scale: number;
  /** Szklanki: liczba i kolumny w poprzek blatu. */
  count: number;
  cols: number;
}

const intIn = (value: unknown, lo: number, hi: number) => {
  const v = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo;
};
const numOr = (value: unknown, fallback: number) => {
  const v = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(v) ? v : fallback;
};

/**
 * Wyposażenie bufetu wzdłuż blatu (u540): ekspres na początku, za nim szklanki, bemary i patery z ciastem, w równych odstępach.
 * Gdy wszystko się nie mieści (94% długości), bryły maleją jednakowo — jak wcześniej bemary przy krótkim bufecie.
 */
export function buffetLayout(p: Record<string, SceneParamValue>): BuffetSlot[] {
  const length = numOr(p.length, 2.4);
  const width = numOr(p.width, 0.8);
  const pitch = BUFFET_WARE.glassPitch;
  const cols = Math.max(1, Math.min(6, Math.floor((width - 0.12) / pitch)));
  const glasses = intIn(p.glasses, 0, BUFFET_WARE.maxGlasses);
  const dishes = intIn(p.dishes, 0, 16);
  const cakes = intIn(p.cakes, 0, BUFFET_WARE.maxCakes);
  const round = p.dish_shape === 'round';
  const list: { ware: BuffetWare; foot: number; count: number }[] = [];
  if (p.coffee === true) list.push({ ware: 'coffee', foot: BUFFET_WARE.coffee.width, count: 0 });
  if (glasses) list.push({ ware: 'glasses', foot: Math.ceil(glasses / cols) * pitch, count: glasses });
  for (let k = 0; k < dishes; k++) {
    list.push(round ? { ware: 'chafer-round', foot: BUFFET_WARE.chaferRound.diameter, count: 0 } : { ware: 'chafer-rect', foot: BUFFET_WARE.chaferRect.length, count: 0 });
  }
  for (let k = 0; k < cakes; k++) list.push({ ware: 'cake', foot: BUFFET_WARE.cake.diameter, count: 0 });
  if (!list.length || length <= 0) return [];
  const total = list.reduce((sum, slot) => sum + slot.foot, 0);
  const scale = Math.round(Math.min(1, (length * 0.94) / total) * 1000) / 1000;
  const gap = (length - total * scale) / (list.length + 1);
  let y = -length / 2 + gap;
  return list.map((slot) => {
    const ly = y + (slot.foot * scale) / 2;
    y += slot.foot * scale + gap;
    return { ware: slot.ware, ly, scale, count: slot.count, cols: slot.ware === 'glasses' ? cols : 1 };
  });
}

/** Najwyższe wyposażenie bufetu nad blatem [m] (do „Góra elementu”). */
export function buffetTop(p: Record<string, SceneParamValue>): number {
  const tops: Record<BuffetWare, number> = {
    'chafer-rect': BUFFET_WARE.chaferRect.height, 'chafer-round': BUFFET_WARE.chaferRound.height, coffee: BUFFET_WARE.coffee.height,
    glasses: 0.095, cake: BUFFET_WARE.cake.height,
  };
  return buffetLayout(p).reduce((top, slot) => Math.max(top, tops[slot.ware] * slot.scale), 0);
}

/** Łuk pokrywy bemara prostokątnego: półelipsa w poprzek (x), wzdłuż y od y0 do y1, z dnami na końcach. */
function lidArch(piece: Piece, hw: number, h: number, y0: number, y1: number, z0: number, segs: number) {
  const pts: [number, number, V3][] = [];
  for (let i = 0; i <= segs; i++) {
    const t = Math.PI - (i / segs) * Math.PI;
    const x = hw * Math.cos(t);
    const z = z0 + h * Math.sin(t);
    pts.push([x, z, vunit([Math.cos(t) / hw, 0, Math.sin(t) / h])]);
  }
  for (let i = 0; i < segs; i++) {
    const [xa, za, na] = pts[i];
    const [xb, zb, nb] = pts[i + 1];
    face(piece, [xa, y0, za], [xa, y1, za], [xb, y1, zb], na, na, nb);
    face(piece, [xa, y0, za], [xb, y1, zb], [xb, y0, zb], na, nb, nb);
  }
  piece.flat(pts.map(([x, z]): V3 => [x, y0, z]), [0, -1, 0]);
  piece.flat(pts.map(([x, z]): V3 => [x, y1, z]), [0, 1, 0]);
}

/** Bryły wyposażenia bufetu (u540) w skali `scale`; szklanki — `count` sztuk w `cols` kolumnach. */
export function buffetWareMeshes(ware: BuffetWare, scale = 1, count = 0, cols = 1): MeyerMesh[] {
  const id = `buffet:${ware}:${mm(scale)}:${count}:${cols}`;
  return cached(id, () => {
    const parts = new Roles();
    if (ware === 'chafer-rect') {
      const steel = parts.of('steel');
      const dark = parts.of('handle');
      // Stelaż: nóżki, rama; wanna na wodę, pojemnik GN 1/1 z rantem, pokrywa łukowa z uchwytem; palniki pod wanną.
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        steel.box(sx * 0.165 - 0.008, sx * 0.165 + 0.008, sy * 0.29 - 0.008, sy * 0.29 + 0.008, 0, 0.1);
      }
      for (const sx of [1, -1]) steel.box(sx * 0.172 - 0.006, sx * 0.172 + 0.006, -0.3, 0.3, 0.085, 0.1);
      for (const sy of [1, -1]) steel.box(-0.178, 0.178, sy * 0.3 - 0.006, sy * 0.3 + 0.006, 0.085, 0.1);
      steel.box(-0.16, 0.16, -0.285, 0.285, 0.1, 0.17);
      steel.box(-0.172, 0.172, -0.297, 0.297, 0.17, 0.178);
      lidArch(steel, 0.165, 0.11, -0.283, 0.283, 0.178, 12);
      dark.box(-0.0125, 0.0125, -0.07, 0.07, 0.288, 0.31);
      for (const y of [-0.14, 0.14]) dark.frustum([0, y, 0.02], [0, y, 0.07], 0.033, 0.033, 16);
    } else if (ware === 'chafer-round') {
      const steel = parts.of('steel');
      const dark = parts.of('handle');
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
        const x = 0.2 * Math.cos(a);
        const y = 0.2 * Math.sin(a);
        steel.box(x - 0.008, x + 0.008, y - 0.008, y + 0.008, 0, 0.1);
      }
      steel.frustum([0, 0, 0.085], [0, 0, 0.1], 0.23, 0.23, 40);
      steel.frustum([0, 0, 0.1], [0, 0, 0.17], 0.2, 0.205, 40);
      lathe(steel, [[0, 0.17], [0.215, 0.17], [0.215, 0.178], [0.2, 0.18], [0.19, 0.215], [0.165, 0.245], [0.12, 0.272], [0.06, 0.286], [0, 0.288]], 0, 0, 0, 40, ORIGIN);
      lathe(dark, [[0, 0.286], [0.012, 0.286], [0.022, 0.296], [0.02, 0.306], [0.01, 0.31], [0, 0.31]], 0, 0, 0, 16, ORIGIN);
      dark.frustum([0, 0, 0.02], [0, 0, 0.07], 0.033, 0.033, 16);
    } else if (ware === 'coffee') {
      // Przodem w +x: obudowa, ekran, wylewka, ociekacz, pojemnik na ziarna, dwie filiżanki na ociekaczu.
      const body = parts.of('machine');
      const steel = parts.of('steel');
      body.box(-0.21, 0.17, -0.16, 0.16, 0.035, 0.56);
      body.box(-0.21, 0.21, -0.16, 0.16, 0.34, 0.56);
      body.box(-0.21, 0.1, -0.16, 0.16, 0, 0.035);
      parts.of('screen').box(0.21, 0.214, -0.07, 0.07, 0.43, 0.52);
      steel.box(0.12, 0.2, -0.045, 0.045, 0.3, 0.34);
      steel.box(0.1, 0.25, -0.14, 0.14, 0, 0.025);
      body.frustum([-0.07, 0, 0.56], [-0.07, 0, 0.6], 0.075, 0.07, 24);
      const cup = parts.of('cup');
      const cupProfile: Curve = [[0, 0], [0.028, 0], [0.034, 0.01], [0.037, 0.055], [0.034, 0.057], [0.031, 0.012], [0, 0.008]];
      for (const y of [-0.04, 0.04]) lathe(cup, cupProfile, 0.17, y, 0.025, 16, ORIGIN);
    } else if (ware === 'glasses') {
      const glass = parts.of('glass');
      const rows = Math.max(1, Math.ceil(count / cols));
      const pitch = BUFFET_WARE.glassPitch;
      for (let k = 0; k < count; k++) {
        const r = Math.floor(k / cols);
        const c = k % cols;
        lathe(glass, PROFILES.water, (c - (cols - 1) / 2) * pitch, (r - (rows - 1) / 2) * pitch, 0, 12, ORIGIN);
      }
    } else {
      // Patera na nóżce i ciasto: biszkopt i polewa z lekką kopułą.
      lathe(parts.of('stand'), [[0, 0], [0.085, 0], [0.085, 0.006], [0.03, 0.02], [0.016, 0.05], [0.016, 0.1], [0.03, 0.11], [0.16, 0.112],
        [0.162, 0.12], [0.15, 0.12], [0, 0.118]], 0, 0, 0, 40, ORIGIN);
      lathe(parts.of('cake'), [[0, 0.118], [0.11, 0.118], [0.11, 0.188], [0, 0.188]], 0, 0, 0, 40, ORIGIN);
      lathe(parts.of('icing'), [[0, 0.186], [0.112, 0.186], [0.113, 0.194], [0.108, 0.2], [0.07, 0.204], [0, 0.205]], 0, 0, 0, 40, ORIGIN);
    }
    parts.scale(scale);
    return parts.done(id, { ...BUFFET_COLORS, glass: TABLE_WARE.glass });
  });
}

