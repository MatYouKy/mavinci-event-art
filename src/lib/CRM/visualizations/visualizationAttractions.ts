/*
 * Atrakcje (u477, rodzaj `attraction`): stoły do kasyna i fotolustro — bryły budowane w kodzie z wymiarów kart magazynu,
 * przodem w +x (gracze, osoby przed lustrem), środek obrysu w (0, 0), podłoga w z = 0.
 * - Stół do ruletki (karta „Stół do Ruletki”, 245 × 145 × 90 cm; długość w poprzek, w +y koło): blat 4 cm na nogach 8 × 8 cm
 *   z oskrzyniem, sukno z planszą europejską (0, 3 × 12 liczb, kolumny 2:1, tuziny, zakłady proste; pole 7,5 × 10 cm), przy kole
 *   drewno, czarny wałek podłokietnika 10 cm z przodu i po bokach (wierzch na wysokości z karty), koło ruletki na blacie.
 * - Koło ruletki (karta „Koło od ruletki” bez wymiarów — 80 cm, ze zdjęć): misa, tor kulki z 8 rombami, pierścień 37 numerów
 *   w kolejności europejskiej (0 zielone), przegródki, stożek i wieżyczka; wysokości w proporcji do średnicy.
 * - Stół do blackjacka i do pokera Hot Casino (karty bez wymiarów — 200 × 100 × 78 cm, ze zdjęć): blat w ośmiokąt (prosta
 *   krawędź krupiera, ścięte narożniki, przód z trzech boków), drewniana ramka 9 cm wokół sukna, 4 nogi; nadruk — 7 pól
 *   (blackjack, łuk ubezpieczenia) albo 5 par pól ANTE / BET (poker).
 * - Stół okrągły Texas Hold’em (karta 120 × 120 × 78 cm): czarny wałek 14 cm, zielone sukno 4,5 cm niżej, kropkowany okrąg
 *   i logo, składane nogi z rurek 25 mm (dwie ramy U z zastrzałami).
 * - Żetony (karta „Żetony i karty do gry”, tylko w widoku): kasetka krupiera z 10 rzędami żetonów, przy blackjacku but na karty,
 *   przy ruletce stosy żetonów.
 * - Fotolustro (karta bez wymiarów — 80 × 50 × 165 cm, ze zdjęć): czarna skrzynia z aluminiowymi krawędziami i uchwytami,
 *   przód pochylony o 10° — srebrna rama 7 cm z lustrem; na wierzchu skrzyni (od u561 — jak na zdjęciu karty, zamiast statywu)
 *   lampa błyskowa (Quadralite Move X 200, 34 × 11,4 × 21,9 cm) z czaszą 41,5 × 17 cm z białym dyfuzorem na krótkiej sztycy
 *   z płytką, 12 cm od boku skrzyni (strona z ustawień), skierowana na miejsce przed lustrem.
 * - Ścianka dmuchana (karta Budka4u 300 × 230 × 23 cm): poduszki 17 × 11 na łuku (wklęsła do przodu, głębokość łuku z ustawień)
 *   między wałkami po bokach.
 * Wymiary z karty w granicach `ATTRACTION.limits`; bez wymiarów — z typowych wyżej. Te same liczby: `mavinci_cad/attractions.py`
 * w wizualizatorze i `VisualizationAttractions.swift` na Macu.
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneCatalogEntry, SceneItem } from './visualizationScene';
import { Pieces, cached, mm, type Piece } from './visualizationStructures';

type V3 = [number, number, number];
type P2 = [number, number];

export type AttractionType = 'roulette' | 'blackjack' | 'poker' | 'texas' | 'wheel' | 'mirror' | 'wall';
export type LampSide = 'left' | 'right';

export const ATTRACTION_TYPES: readonly { value: AttractionType; label: string; casino: boolean }[] = [
  { value: 'roulette', label: 'Stół do ruletki', casino: true },
  { value: 'blackjack', label: 'Stół do blackjacka', casino: true },
  { value: 'poker', label: 'Stół do pokera', casino: true },
  { value: 'texas', label: 'Stół okrągły Texas Hold’em', casino: true },
  { value: 'wheel', label: 'Koło ruletki', casino: true },
  { value: 'mirror', label: 'Fotolustro', casino: false },
  { value: 'wall', label: 'Ścianka dmuchana', casino: false },
];
export const LAMP_SIDES: readonly { value: LampSide; label: string }[] = [
  { value: 'left', label: 'Z lewej' },
  { value: 'right', label: 'Z prawej' },
];

/** Stoły do gry (sukno, żetony). */
export const isGameTable = (type: AttractionType) => type === 'roulette' || type === 'blackjack' || type === 'poker' || type === 'texas';
export const attractionLabel = (type: AttractionType) => ATTRACTION_TYPES.find((t) => t.value === type)?.label ?? 'Atrakcja';

/** Szukanie kart w magazynie dla rodzaju (wymiana karty, wpisy palety). */
export const attractionQuery = (type: AttractionType): string =>
  (type === 'roulette' || type === 'wheel' ? 'ruletk' : type === 'blackjack' ? 'blackjack' : type === 'poker' ? 'poker'
    : type === 'texas' ? 'texas' : type === 'mirror' ? 'fotolustr' : 'dmuchan');

/** Wymiary i kolory [m] (opis na górze pliku). */
export const ATTRACTION = {
  wood: '#4a2617', print: '#c9a54a', rail: '#151515', metal: '#c3c6ca', red: '#b3141d', black: '#141414', green: '#1d7a43',
  felt: { roulette: '#1f4e8c', blackjack: '#2f3134', poker: '#2f3134', texas: '#1f5a30' } as Record<string, string>,
  chips: ['#b3141d', '#151515', '#1d7a43', '#1f4e8c', '#e8e4dc'],
  /** Wymiary z karty — w tych granicach (stoły: dłuższy bok, krótszy, wysokość; okrągły i koło — średnica). */
  limits: {
    table: { w: [0.8, 3.5], d: [0.6, 2], h: [0.6, 1.2] }, round: [0.8, 2], wheel: [0.4, 1],
    mirror: { w: [0.5, 1.5], d: [0.3, 1], h: [1.2, 2.2] }, wall: { w: [1, 6], h: [1, 3.5], t: [0.1, 0.6] },
  },
  roulette: { length: 2.45, width: 1.45, height: 0.9, top: 0.04, rail: 0.1, border: 0.06, leg: 0.08, legInset: 0.12, apron: 0.1, cell: [0.075, 0.1] as P2, zone: 0.12 },
  wheel: { diameter: 0.8, min: 0.5, max: 0.9, height: 0.465, wood: '#6b3a1f', pocket: '#2d6a3e', turret: '#8b7a63', knob: '#e8e0d0' },
  hotCasino: { width: 2, depth: 1, height: 0.78, top: 0.045, border: 0.09, leg: 0.08 },
  texas: { diameter: 1.2, height: 0.78, rail: 0.14, tube: 0.0125, dots: '#e3c84a' },
  mirror: { width: 0.8, depth: 0.5, height: 1.65, tilt: 10, frame: 0.07, slab: 0.03, edge: 0.012, body: '#1a1a1c', trim: '#b9bcc0', frameColor: '#9ea2a6', glass: '#20262e' },
  /**
   * Lampa na wierzchu skrzyni: oś sztycy 12 cm od boku, w połowie wierzchu (od tyłu do ramy lustra); środek głowicy 24 cm nad
   * wierzchem; płytka 8 × 8 × 0,8 cm, sztyca Ø 32 mm, kołnierz pod głowicą.
   */
  lamp: {
    mount: { inset: 0.12, raise: 0.24, plate: 0.08, plateH: 0.008, post: 0.016 }, head: [0.34, 0.114, 0.219] as V3, dish: { diameter: 0.415, depth: 0.17 },
    black: '#1a1a1a', diffuser: '#f4f4f2',
  },
  wall: { width: 3, height: 2.3, thickness: 0.23, curve: { min: 0, max: 1.2, default: 0.6 }, cols: 17, rows: 11, color: '#c9cdd2' },
} as const;

/** Numery na kole europejskim (zgodnie z ruchem wskazówek zegara od zera) i czerwone pola. */
export const WHEEL_NUMBERS = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const RED_NUMBERS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];

/** Atrakcja do bryły: rodzaj, obrys bez lampy (szerokość w poprzek, głębokość w przód, wysokość) i ustawienia. */
export interface AttractionSpec {
  type: AttractionType;
  w: number; d: number; h: number;
  /** Wymiary z karty magazynu (nie typowe). */
  fromCard: boolean;
  /** Kolor sukna (stoły) albo ścianki; fotolustro i koło — pusty. */
  color: string;
  /** Ruletka: koło na stole i jego średnica; koło osobno — średnica. */
  wheel: boolean;
  wheelD: number;
  chips: boolean;
  /** Fotolustro: lampa z czaszą na wierzchu skrzyni, strona (patrząc na lustro). */
  lamp: boolean;
  side: LampSide;
  /** Ścianka: głębokość łuku osi ścianki [m]. */
  curve: number;
}

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isType = (v: unknown): v is AttractionType => ATTRACTION_TYPES.some((t) => t.value === v);
const within = (v: number, range: readonly number[]) => clamp(v, range[0], range[1]);

type Card = Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null | undefined;
const cardText = (card: NonNullable<Card>) => `${card.name ?? ''} ${card.brand ?? ''} ${card.model ?? ''}`;

/** Rodzaj atrakcji z karty magazynu (nazwa, marka, model); `null` — karta nie jest stołem do gry, kołem, fotolustrem ani ścianką. */
export function attractionCardType(card: Card): AttractionType | null {
  if (!card) return null;
  const text = cardText(card);
  if (/ko[łl]o\b.*ruletk|ruletk\w*.*\bko[łl]o|roulette\s*wheel/i.test(text)) return 'wheel';
  if (/ruletk|roulette/i.test(text)) return 'roulette';
  if (/black\s*-?jack/i.test(text)) return 'blackjack';
  if (/texas|hold.?em/i.test(text)) return 'texas';
  if (/poker/i.test(text)) return 'poker';
  if (/fotolustr|magic\s*mirror|photo\s*mirror/i.test(text)) return 'mirror';
  if (/dmuchan|inflatab/i.test(text)) return 'wall';
  return null;
}
/** Karta lampy błyskowej przy fotolustrze (Quadralite). */
export const isAttractionLampCard = (card: Card) => !!card && /quadralite|lampa\s+b[łl]yskow/i.test(cardText(card));
/** Karta czaszy fotograficznej. */
export const isAttractionDishCard = (card: Card) => !!card && /czasza/i.test(cardText(card));

/** Domyślny kolor sukna albo ścianki. */
export const attractionColor = (type: AttractionType): string => (type === 'wall' ? ATTRACTION.wall.color : ATTRACTION.felt[type] ?? '');

/** Wysokość koła ruletki (wierzch gałki wieżyczki) ze średnicy. */
export const wheelHeight = (diameter: number) => ATTRACTION.wheel.height * diameter;

/** Atrakcja z parametrów elementu i karty (rodzaj z parametru albo karty; wymiary z karty albo typowe; wartości w granicach). */
export function attractionOf(item: Pick<SceneItem, 'params'>, card?: (Pick<SceneCatalogEntry, 'name' | 'brand' | 'model' | 'size_m'>) | null): AttractionSpec {
  const p = item.params;
  const A = ATTRACTION;
  const L = A.limits;
  const type: AttractionType = isType(p.type) ? p.type : attractionCardType(card) ?? 'roulette';
  const size = card?.size_m ?? null;
  const long = size ? Math.max(size.w, size.d) : null;
  const short = size ? Math.min(size.w, size.d) : null;
  let w: number;
  let d: number;
  let h: number;
  if (type === 'roulette' || type === 'blackjack' || type === 'poker') {
    const typical = type === 'roulette' ? { w: A.roulette.length, d: A.roulette.width, h: A.roulette.height }
      : { w: A.hotCasino.width, d: A.hotCasino.depth, h: A.hotCasino.height };
    w = within(long ?? typical.w, L.table.w);
    d = within(short ?? typical.d, L.table.d);
    h = within(size?.h ?? typical.h, L.table.h);
  } else if (type === 'texas') {
    w = within(long ?? A.texas.diameter, L.round);
    d = w;
    h = within(size?.h ?? A.texas.height, L.table.h);
  } else if (type === 'wheel') {
    w = within(long ?? A.wheel.diameter, L.wheel);
    d = w;
    h = wheelHeight(w);
  } else if (type === 'mirror') {
    w = within(size?.w ?? A.mirror.width, L.mirror.w);
    d = within(size?.d ?? A.mirror.depth, L.mirror.d);
    h = within(size?.h ?? A.mirror.height, L.mirror.h);
  } else {
    w = within(long ?? A.wall.width, L.wall.w);
    d = within(short ?? A.wall.thickness, L.wall.t);
    h = within(size?.h ?? A.wall.height, L.wall.h);
  }
  const color = (type === 'wall' || isGameTable(type)) && typeof p.color === 'string' && HEX.test(p.color) ? p.color.toLowerCase() : attractionColor(type);
  const wheelD = type === 'wheel' ? w : clamp(num(p.wheel_d) ?? A.wheel.diameter, A.wheel.min, A.wheel.max);
  const curve = type === 'wall' ? clamp(num(p.curve) ?? A.wall.curve.default, A.wall.curve.min, Math.min(A.wall.curve.max, (w - d) / 2)) : 0;
  return {
    type, w, d, h, fromCard: !!size, color,
    wheel: type === 'roulette' && p.wheel !== false, wheelD,
    chips: isGameTable(type) && p.chips !== false,
    lamp: type === 'mirror' && p.lamp !== false,
    side: p.side === 'right' ? 'right' : 'left',
    curve,
  };
}

/** Karty z magazynu doliczane do listy sprzętu: koło na stole do ruletki (`wheel_id`), lampa i czasza przy fotolustrze. */
export function attractionCards(item: Pick<SceneItem, 'kind' | 'params'>): string[] {
  if (item.kind !== 'attraction') return [];
  const p = item.params;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ids: string[] = [];
  const take = (v: unknown) => { if (typeof v === 'string' && uuid.test(v)) ids.push(v); };
  if (p.type === 'roulette' && p.wheel !== false) take(p.wheel_id);
  if (p.type === 'mirror' && p.lamp !== false) { take(p.lamp_id); take(p.dish_id); }
  return ids;
}

/** Pochylenie przodu skrzyni fotolustra (tangens) i przednia krawędź wierzchu (x). */
function mirrorTop(spec: Pick<AttractionSpec, 'd' | 'h'>) {
  const tan = Math.min(Math.tan((ATTRACTION.mirror.tilt * Math.PI) / 180), (spec.d - 0.1) / spec.h);
  return { tan, xt: spec.d / 2 - spec.h * tan };
}

/**
 * Oś sztycy lampy na wierzchu fotolustra (x, y): w połowie wierzchu (od tyłu skrzyni do ramy lustra), 12 cm od boku po stronie
 * z ustawień (z lewej patrząc na lustro: −y).
 */
export function lampSpot(spec: Pick<AttractionSpec, 'w' | 'd' | 'h' | 'side'>): P2 {
  const { xt } = mirrorTop(spec);
  return [(-spec.d / 2 + xt) / 2, (spec.side === 'left' ? -1 : 1) * (spec.w / 2 - ATTRACTION.lamp.mount.inset)];
}

/** Lampa fotolustra: środek głowicy, kierunek świecenia (na miejsce 1,2 m przed skrzynią, 1,4 m nad podłogą), bok i góra głowicy. */
function lampAim(spec: Pick<AttractionSpec, 'w' | 'd' | 'h' | 'side'>) {
  const [lx, ly] = lampSpot(spec);
  const head: V3 = [lx, ly, spec.h + ATTRACTION.lamp.mount.raise];
  const a = unit(sub3([spec.d / 2 + 1.2, 0, 1.4], head));
  const sd = unit(cross(a, [0, 0, 1]));
  return { head, a, sd, up: cross(sd, a) };
}

/** Środek obręczy czaszy lampy fotolustra i jej promień. */
function lampDish(spec: Pick<AttractionSpec, 'w' | 'd' | 'h' | 'side'>): { rim: V3; r: number } {
  const P = ATTRACTION.lamp;
  const { head, a } = lampAim(spec);
  return { rim: add(head, scale(a, P.head[0] / 2 + 0.03 + P.dish.depth)), r: P.dish.diameter / 2 };
}

/** Wierzch lampy fotolustra: obręcz czaszy, uchwyt albo głowica (pochylone w stronę miejsca przed lustrem). */
function lampTop(spec: Pick<AttractionSpec, 'w' | 'd' | 'h' | 'side'>): number {
  const P = ATTRACTION.lamp;
  const { head, a, up } = lampAim(spec);
  const [hl, , hh] = P.head;
  const dish = head[2] + a[2] * (hl / 2 + 0.03 + P.dish.depth) + (P.dish.diameter / 2) * Math.sqrt(Math.max(0, 1 - a[2] * a[2]));
  const handle = head[2] + up[2] * 0.13 + Math.abs(a[2]) * 0.08 + Math.abs(up[2]) * 0.012;
  const body = head[2] + Math.abs(a[2]) * (hl / 2) + up[2] * (hh / 2);
  return Math.max(dish, handle, body);
}

/** Obrys atrakcji w układzie elementu (z czaszą lampy na fotolustrze i łukiem ścianki). */
export function attractionFootprint(spec: AttractionSpec): { x0: number; x1: number; y0: number; y1: number } {
  let x0 = -spec.d / 2;
  let x1 = spec.d / 2;
  let y0 = -spec.w / 2;
  let y1 = spec.w / 2;
  if (spec.type === 'mirror') {
    x1 += ATTRACTION.mirror.slab;
    if (spec.lamp) {
      // Czasza wystaje przed wierzch i za bok skrzyni — obrys z obręczy (z zapasem promienia).
      const { rim, r } = lampDish(spec);
      x1 = Math.max(x1, rim[0] + r); y0 = Math.min(y0, rim[1] - r); y1 = Math.max(y1, rim[1] + r);
    }
  }
  if (spec.type === 'wall') {
    x0 = -spec.curve / 2 - spec.d / 2;
    x1 = spec.curve / 2 + spec.d / 2;
  }
  return { x0, x1, y0, y1 };
}

/** Wierzch atrakcji nad jej spodem [m] (koło na stole, kasetka z żetonami, lampa fotolustra). */
export function attractionTop(spec: AttractionSpec): number {
  if (spec.type === 'roulette') return Math.max(spec.h, spec.wheel ? spec.h - 0.05 + wheelHeight(spec.wheelD) : 0);
  if (spec.type === 'blackjack' || spec.type === 'poker') return spec.h + (spec.chips ? (spec.type === 'blackjack' ? 0.11 : 0.044) : 0);
  if (spec.type === 'mirror') return Math.max(spec.h + ATTRACTION.mirror.edge, spec.lamp ? lampTop(spec) : 0);
  return spec.h;
}

// MARK: Pomocnicze

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
};

/** Trójkąt zwrócony w stronę normalnych (kolejność wierzchołków poprawiona). */
function tri(piece: Piece, a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3) {
  if (dot(cross(sub3(b, a), sub3(c, a)), add(add(na, nb), nc)) < 0) piece.tri(a, c, b, na, nc, nb);
  else piece.tri(a, b, c, na, nb, nc);
}

/** Bryła obrotowa wokół osi z przez `c`: profil (r, z) — powierzchnia widoczna po prawej stronie kierunku profilu. */
function revolve(piece: Piece, c: V3, profile: P2[], sides: number) {
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, z0] = profile[i];
    const [r1, z1] = profile[i + 1];
    const len = Math.hypot(r1 - r0, z1 - z0);
    if (len < 1e-9) continue;
    const nr = (z1 - z0) / len;
    const nz = -(r1 - r0) / len;
    for (let k = 0; k < sides; k++) {
      const t0 = (2 * Math.PI * k) / sides;
      const t1 = (2 * Math.PI * (k + 1)) / sides;
      const c0 = Math.cos(t0);
      const s0 = Math.sin(t0);
      const c1 = Math.cos(t1);
      const s1 = Math.sin(t1);
      const a: V3 = [c[0] + r0 * c0, c[1] + r0 * s0, c[2] + z0];
      const b: V3 = [c[0] + r0 * c1, c[1] + r0 * s1, c[2] + z0];
      const e: V3 = [c[0] + r1 * c1, c[1] + r1 * s1, c[2] + z1];
      const f: V3 = [c[0] + r1 * c0, c[1] + r1 * s0, c[2] + z1];
      const n0: V3 = [nr * c0, nr * s0, nz];
      const n1: V3 = [nr * c1, nr * s1, nz];
      if (r0 > 1e-9) tri(piece, a, b, e, n0, n1, n1);
      if (r1 > 1e-9) tri(piece, a, e, f, n0, n1, n0);
    }
  }
}

/** Pasek nadruku (linia o szerokości `w`) na płaszczyźnie z. */
function strip(piece: Piece, a: P2, b: P2, z: number, w: number) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (l < 1e-9) return;
  const px = (-dy / l) * (w / 2);
  const py = (dx / l) * (w / 2);
  piece.flat([[a[0] - px, a[1] - py, z], [b[0] - px, b[1] - py, z], [b[0] + px, b[1] + py, z], [a[0] + px, a[1] + py, z]], [0, 0, 1]);
}

/** Owal z `n` boków (półosie rx wzdłuż x, ry wzdłuż y) na płaszczyźnie z — znaczniki planszy. */
function oval(piece: Piece, c: P2, rx: number, ry: number, z: number, n: number) {
  const pts: V3[] = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n;
    pts.push([c[0] + rx * Math.cos(t), c[1] + ry * Math.sin(t), z]);
  }
  piece.flat(pts, [0, 0, 1]);
}

/** Wielokąt wypukły odsunięty do środka o `d` (wierzchołki przeciwnie do ruchu wskazówek zegara). */
function inset(poly: P2[], d: number): P2[] {
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const dir: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    return { p: [p[0] - dir[1] * d, p[1] + dir[0] * d] as P2, dir };
  });
  return poly.map((_, i) => {
    const a = lines[(i + n - 1) % n];
    const b = lines[i];
    const den = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
    const t = ((b.p[0] - a.p[0]) * b.dir[1] - (b.p[1] - a.p[1]) * b.dir[0]) / den;
    return [a.p[0] + a.dir[0] * t, a.p[1] + a.dir[1] * t];
  });
}

/** Ramka między wielokątem `outer` a `inner` (te same wierzchołki odsunięte): wierzch na z1, boki od z0. */
function ring(piece: Piece, outer: P2[], inner: P2[], z0: number, z1: number) {
  const n = outer.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ax, ay] = outer[i];
    const [bx, by] = outer[j];
    const [cx, cy] = inner[j];
    const [dx, dy] = inner[i];
    piece.flat([[ax, ay, z1], [bx, by, z1], [cx, cy, z1], [dx, dy, z1]], [0, 0, 1]);
    const lo = Math.hypot(bx - ax, by - ay);
    const out: V3 = [(by - ay) / lo, -(bx - ax) / lo, 0];
    piece.flat([[ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1]], out);
    piece.flat([[dx, dy, z0], [cx, cy, z0], [cx, cy, z1], [dx, dy, z1]], scale(out, -1));
  }
}

/** Prostopadłościan w układzie lokalnym (początek `o`, osie `u`, `v`, `n`, zakresy wzdłuż nich). */
function slab(piece: Piece, o: V3, u: V3, v: V3, n: V3, ur: P2, vr: P2, nr: P2) {
  const p = (a: number, b: number, c: number) => add(o, add(add(scale(u, a), scale(v, b)), scale(n, c)));
  const faces: [V3[], V3][] = [
    [[p(ur[0], vr[0], nr[1]), p(ur[1], vr[0], nr[1]), p(ur[1], vr[1], nr[1]), p(ur[0], vr[1], nr[1])], n],
    [[p(ur[0], vr[0], nr[0]), p(ur[1], vr[0], nr[0]), p(ur[1], vr[1], nr[0]), p(ur[0], vr[1], nr[0])], scale(n, -1)],
    [[p(ur[1], vr[0], nr[0]), p(ur[1], vr[1], nr[0]), p(ur[1], vr[1], nr[1]), p(ur[1], vr[0], nr[1])], u],
    [[p(ur[0], vr[0], nr[0]), p(ur[0], vr[1], nr[0]), p(ur[0], vr[1], nr[1]), p(ur[0], vr[0], nr[1])], scale(u, -1)],
    [[p(ur[0], vr[1], nr[0]), p(ur[1], vr[1], nr[0]), p(ur[1], vr[1], nr[1]), p(ur[0], vr[1], nr[1])], v],
    [[p(ur[0], vr[0], nr[0]), p(ur[1], vr[0], nr[0]), p(ur[1], vr[0], nr[1]), p(ur[0], vr[0], nr[1])], scale(v, -1)],
  ];
  for (const [pts, normal] of faces) piece.flat(pts, normal);
}

// MARK: Koło ruletki

/** Koło ruletki o średnicy `diameter` stojące na `c` (misa, tor kulki z rombami, numery, przegródki, stożek, wieżyczka). */
function wheel(parts: Pieces, c: V3, diameter: number) {
  const W = ATTRACTION.wheel;
  const R = diameter / 2;
  const S = 48;
  const wood = parts.of(W.wood);
  const at = (r: number, z: number): P2 => [r * R, z * R];
  revolve(wood, c, [at(0.86, 0), at(0.95, 0.05), at(1, 0.3), at(1, 0.42), at(0.97, 0.46), at(0.92, 0.46), at(0.9, 0.42), at(0.72, 0.34), at(0.7, 0.33)], S);
  wood.disk(c, [0, 0, -1], 0.86 * R, S);
  // Pierścień numerów (37 pól, 0 zielone) i ścianka w dół do przegródek.
  const red = parts.of(ATTRACTION.red);
  const black = parts.of(ATTRACTION.black);
  const green = parts.of(ATTRACTION.green);
  const n = WHEEL_NUMBERS.length;
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n;
    const a1 = (2 * Math.PI * (k + 1)) / n;
    const z = c[2] + 0.33 * R;
    const pt = (r: number, a: number): V3 => [c[0] + r * R * Math.cos(a), c[1] + r * R * Math.sin(a), z];
    const v = WHEEL_NUMBERS[k];
    const piece = v === 0 ? green : RED_NUMBERS.includes(v) ? red : black;
    piece.flat([pt(0.62, a0), pt(0.7, a0), pt(0.7, a1), pt(0.62, a1)], [0, 0, 1]);
  }
  revolve(wood, c, [at(0.62, 0.33), at(0.62, 0.3)], S);
  parts.of(W.pocket).annulus(add(c, [0, 0, 0.3 * R]), [0, 0, 1], 0.52 * R, 0.62 * R, S);
  const metal = parts.of(ATTRACTION.metal);
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    const z = c[2] + 0.3125 * R;
    metal.beam([c[0] + 0.52 * R * Math.cos(a), c[1] + 0.52 * R * Math.sin(a), z], [c[0] + 0.62 * R * Math.cos(a), c[1] + 0.62 * R * Math.sin(a), z],
      0.004 * R, 0.0125 * R, [-Math.sin(a), Math.cos(a), 0]);
  }
  // Romby na torze kulki (8, co 45°).
  for (let k = 0; k < 8; k++) {
    const a = (2 * Math.PI * k) / 8 + Math.PI / 8;
    const z = c[2] + (0.34 + ((0.8 - 0.72) / 0.18) * 0.08 + 0.006) * R;
    metal.beam([c[0] + 0.785 * R * Math.cos(a), c[1] + 0.785 * R * Math.sin(a), z], [c[0] + 0.815 * R * Math.cos(a), c[1] + 0.815 * R * Math.sin(a), z],
      0.012 * R, 0.006 * R, [-Math.sin(a), Math.cos(a), 0]);
  }
  // Stożek (wirnik) i wieżyczka z gałką.
  revolve(wood, c, [at(0.52, 0.3), at(0.3, 0.37), at(0.14, 0.42), at(0.1, 0.44)], S);
  revolve(parts.of(W.turret), c, [
    at(0.1, 0.44), at(0.1, 0.47), at(0.06, 0.5), at(0.085, 0.56), at(0.05, 0.62), at(0.075, 0.67), at(0.04, 0.73), at(0.065, 0.78),
    at(0.03, 0.84), at(0.03, 0.88), at(0, 0.88),
  ], 24);
  parts.of(W.knob).sphere(add(c, [0, 0, 0.9 * R]), [0, 0, 1], 0.03 * R, 6, 12);
}

// MARK: Stół do ruletki

function rouletteTable(parts: Pieces, s: AttractionSpec) {
  const R = ATTRACTION.roulette;
  const W = s.w;
  const D = s.d;
  const top = s.h - 0.05;
  const wood = parts.of(ATTRACTION.wood);
  // Nogi z oskrzyniem pod blatem.
  const lx = D / 2 - R.legInset;
  const ly = W / 2 - R.legInset;
  const lh = R.leg / 2;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) wood.box(sx * lx - lh, sx * lx + lh, sy * ly - lh, sy * ly + lh, 0, top - R.top);
  const ax = lx + lh;
  const ay = ly + lh;
  const t = 0.025;
  const az0 = top - R.top - R.apron;
  const az1 = top - R.top;
  wood.box(-ax, ax, ay - t, ay, az0, az1);
  wood.box(-ax, ax, -ay, -ay + t, az0, az1);
  wood.box(ax - t, ax, -ay + t, ay - t, az0, az1);
  wood.box(-ax, -ax + t, -ay + t, ay - t, az0, az1);
  wood.box(-D / 2, D / 2, -W / 2, W / 2, top - R.top, top);
  // Sukno od końca −y do drewna pod kołem (w +y).
  const zone = s.wheelD + R.zone;
  const fx0 = -D / 2 + R.border;
  const fx1 = D / 2 - R.rail;
  const fy0 = -W / 2 + R.rail;
  const fy1 = W / 2 - R.rail - zone;
  const fz = top + 0.001;
  parts.of(s.color).flat([[fx0, fy0, fz], [fx1, fy0, fz], [fx1, fy1, fz], [fx0, fy1, fz]], [0, 0, 1]);
  // Wałek podłokietnika z przodu i po bokach (połowa w blacie).
  const rail = parts.of(ATTRACTION.rail);
  const rr = R.rail / 2;
  const fxr = D / 2 - rr;
  rail.frustum([fxr, -W / 2 + rr, top], [fxr, W / 2 - rr, top], rr, rr, 16, false);
  for (const sy of [-1, 1]) {
    rail.frustum([-D / 2, sy * (W / 2 - rr), top], [fxr, sy * (W / 2 - rr), top], rr, rr, 16, true);
    rail.sphere([fxr, sy * (W / 2 - rr), top], [0, 0, 1], rr, 8, 16);
  }
  // Plansza (europejska): od zera przy kole do kolumn 2:1, rzędy liczb od krupiera, tuziny i zakłady proste od strony graczy.
  const k = Math.min(1, (fy1 - fy0 - 0.08) / (14 * R.cell[0]), (fx1 - fx0 - 0.08) / (5 * R.cell[1]));
  if (k > 0.2) {
    const cw = R.cell[0] * k;
    const ch = R.cell[1] * k;
    const yc = (fy0 + fy1) / 2;
    const xc = (fx0 + fx1) / 2;
    const yHi = yc + 7 * cw;
    const yLo = yc - 7 * cw;
    const xLo = xc - 2.5 * ch;
    const z = fz + 0.0005;
    const lw = 0.005;
    const gold = parts.of(ATTRACTION.print);
    for (const r of [0, 3]) strip(gold, [xLo + r * ch, yLo], [xLo + r * ch, yHi], z, lw);
    for (const r of [1, 2]) strip(gold, [xLo + r * ch, yLo], [xLo + r * ch, yHi - cw], z, lw);
    for (const r of [4, 5]) strip(gold, [xLo + r * ch, yHi - 13 * cw], [xLo + r * ch, yHi - cw], z, lw);
    strip(gold, [xLo, yHi], [xLo + 3 * ch, yHi], z, lw);
    strip(gold, [xLo, yHi - cw], [xLo + 5 * ch, yHi - cw], z, lw);
    for (let b = 1; b <= 11; b++) {
      const y = yHi - (b + 1) * cw;
      strip(gold, [xLo, y], [xLo + 3 * ch, y], z, lw);
      if (b % 4 === 0) strip(gold, [xLo + 3 * ch, y], [xLo + 4 * ch, y], z, lw);
      if (b % 2 === 0) strip(gold, [xLo + 4 * ch, y], [xLo + 5 * ch, y], z, lw);
    }
    strip(gold, [xLo, yHi - 13 * cw], [xLo + 5 * ch, yHi - 13 * cw], z, lw);
    strip(gold, [xLo, yLo], [xLo + 3 * ch, yLo], z, lw);
    const red = parts.of(ATTRACTION.red);
    const black = parts.of(ATTRACTION.black);
    oval(parts.of(ATTRACTION.green), [xLo + 1.5 * ch, yHi - 0.5 * cw], 0.6 * ch, 0.32 * cw, z, 8);
    for (let c = 0; c < 12; c++) {
      for (let r = 0; r < 3; r++) {
        const n = 3 * c + 3 - r;
        oval(RED_NUMBERS.includes(n) ? red : black, [xLo + (r + 0.5) * ch, yHi - (c + 1.5) * cw], 0.3 * ch, 0.32 * cw, z, 8);
      }
    }
    oval(red, [xLo + 4.5 * ch, yHi - 6 * cw], 0.35 * ch, 0.7 * cw, z, 4);
    oval(black, [xLo + 4.5 * ch, yHi - 8 * cw], 0.35 * ch, 0.7 * cw, z, 4);
  }
  // Koło na drewnie przy końcu +y; żetony krupiera przy kole.
  if (s.wheel) wheel(parts, [(fx0 + fx1) / 2, W / 2 - R.rail - zone / 2, top], s.wheelD);
  if (s.chips) {
    for (let i = 0; i < 5; i++) {
      parts.of(ATTRACTION.chips[i]).frustum([-D / 2 + 0.14, fy1 - 0.05 - 0.05 * i, fz], [-D / 2 + 0.14, fy1 - 0.05 - 0.05 * i, fz + 0.033], 0.02, 0.02, 16);
    }
  }
}

// MARK: Stoły Hot Casino (blackjack, poker)

/** Obrys blatu Hot Casino (przeciwnie do ruchu wskazówek zegara): krawędź krupiera w −x, ścięte narożniki, przód z trzech boków. */
export function hotCasinoOutline(W: number, D: number): P2[] {
  const c = 0.05 * W;
  const x0 = -D / 2;
  const h = W / 2;
  return [[x0, -(h - c)], [x0 + c, -h], [x0 + 0.62 * D, -0.78 * h], [D / 2, -0.42 * h], [D / 2, 0.42 * h], [x0 + 0.62 * D, 0.78 * h], [x0 + c, h], [x0, h - c]];
}

function hotCasinoTable(parts: Pieces, s: AttractionSpec) {
  const C = ATTRACTION.hotCasino;
  const W = s.w;
  const D = s.d;
  const H = s.h;
  const outline = hotCasinoOutline(W, D);
  const inner = inset(outline, C.border);
  const wood = parts.of(ATTRACTION.wood);
  for (const [u, v] of [[0.2, -0.7], [0.2, 0.7], [0.72, -0.5], [0.72, 0.5]]) {
    const x = -D / 2 + u * D;
    const y = (v * W) / 2;
    wood.box(x - C.leg / 2, x + C.leg / 2, y - C.leg / 2, y + C.leg / 2, 0, H - C.top);
  }
  wood.prismZ(outline, H - C.top, H - 0.004);
  ring(wood, outline, inner, H - 0.004, H);
  parts.of(s.color).flat(inner.map(([x, y]): V3 => [x, y, H - 0.0035]), [0, 0, 1]);
  // Nadruk: pola na elipsie wokół krupiera (środek w −x przy ściętych narożnikach).
  const gold = parts.of(ATTRACTION.print);
  const ex = -D / 2 + 0.05 * W;
  const a = D - 0.05 * W;
  const b = W / 2;
  const z = H - 0.003;
  const pointAt = (q: number, deg: number): P2 => [ex + q * a * Math.cos((deg * Math.PI) / 180), q * b * Math.sin((deg * Math.PI) / 180)];
  const box = (q: number, deg: number, ht: number, hn: number) => {
    const [cx, cy] = pointAt(q, deg);
    const f = (deg * Math.PI) / 180;
    const tl = Math.hypot(-a * Math.sin(f), b * Math.cos(f));
    const t: P2 = [(-a * Math.sin(f)) / tl, (b * Math.cos(f)) / tl];
    const nn: P2 = [t[1], -t[0]];
    const corner = (st: number, sn: number): P2 => [cx + t[0] * ht * st + nn[0] * hn * sn, cy + t[1] * ht * st + nn[1] * hn * sn];
    const pts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (let i = 0; i < 4; i++) strip(gold, pts[i], pts[(i + 1) % 4], z, 0.005);
  };
  const arc = (q: number, from: number, to: number) => {
    const steps = 20;
    for (let i = 0; i < steps; i++) strip(gold, pointAt(q, from + ((to - from) * i) / steps), pointAt(q, from + ((to - from) * (i + 1)) / steps), z, 0.004);
  };
  if (s.type === 'blackjack') {
    for (let k = 0; k < 7; k++) box(0.66, -72 + 24 * k, 0.06, 0.042);
    arc(0.4, -60, 60);
    arc(0.47, -60, 60);
  } else {
    for (let k = 0; k < 5; k++) {
      box(0.72, -60 + 30 * k, 0.05, 0.035);
      box(0.56, -60 + 30 * k, 0.05, 0.035);
    }
    arc(0.4, -65, 65);
  }
  // Kasetka krupiera z żetonami (10 rzędów) i but na karty (blackjack).
  if (s.chips) {
    const x0 = -D / 2 + 0.03;
    wood.box(x0, x0 + 0.14, -0.21, 0.21, H, H + 0.025);
    for (let k = 0; k < 10; k++) {
      const y = -0.18 + 0.04 * k;
      parts.of(ATTRACTION.chips[k % 5]).frustum([x0 + 0.01, y, H + 0.025], [x0 + 0.13, y, H + 0.025], 0.019, 0.019, 16);
    }
    if (s.type === 'blackjack') wood.box(-D / 2 + 0.05, -D / 2 + 0.37, -0.31 * W - 0.08, -0.31 * W + 0.08, H, H + 0.11);
  }
}

// MARK: Stół okrągły Texas Hold'em

function texasTable(parts: Pieces, s: AttractionSpec) {
  const T = ATTRACTION.texas;
  const R = s.w / 2;
  const H = s.h;
  const rail = parts.of(ATTRACTION.rail);
  revolve(rail, [0, 0, 0], [
    [R - 0.03, H - 0.075], [R - 0.005, H - 0.06], [R, H - 0.035], [R - 0.02, H - 0.008], [R - 0.06, H], [R - 0.11, H - 0.006],
    [R - 0.135, H - 0.025], [R - T.rail, H - 0.045],
  ], 64);
  rail.disk([0, 0, H - 0.075], [0, 0, -1], R - 0.03, 64);
  const fr = R - T.rail;
  const fz = H - 0.045;
  parts.of(s.color).disk([0, 0, fz], [0, 0, 1], fr, 64);
  // Kropkowany okrąg i logo w środku.
  const dots = parts.of(T.dots);
  for (let k = 0; k < 64; k++) {
    const a = (2 * Math.PI * k) / 64;
    oval(dots, [0.62 * fr * Math.cos(a), 0.62 * fr * Math.sin(a)], 0.004, 0.004, fz + 0.0005, 6);
  }
  parts.of(ATTRACTION.red).flat([[-0.0225, -0.08, fz + 0.0005], [0.0225, -0.08, fz + 0.0005], [0.0225, 0.08, fz + 0.0005], [-0.0225, 0.08, fz + 0.0005]], [0, 0, 1]);
  const gold = parts.of(ATTRACTION.print);
  const lz = fz + 0.0008;
  for (const [a, b] of [[[-0.0225, -0.08], [0.0225, -0.08]], [[0.0225, -0.08], [0.0225, 0.08]], [[0.0225, 0.08], [-0.0225, 0.08]], [[-0.0225, 0.08], [-0.0225, -0.08]]] as [P2, P2][]) {
    strip(gold, a, b, lz, 0.004);
  }
  // Składane nogi: dwie ramy U z rurek, zastrzały do środka, stopki.
  const tube = parts.of(ATTRACTION.rail);
  const fx = 0.5 * R;
  const fy = 0.5 * R;
  const zt = H - 0.075;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      tube.frustum([sx * fx, sy * fy, 0.03], [sx * fx, sy * fy, zt], T.tube, T.tube, 12, false);
      tube.frustum([sx * fx, sy * fy, 0], [sx * fx, sy * fy, 0.03], 0.016, 0.016, 12);
      tube.frustum([sx * fx, sy * fy, 0.42], [sx * 0.08, sy * fy, zt - 0.01], 0.009, 0.009, 10, false);
    }
    tube.frustum([sx * fx, -fy, zt - 0.025], [sx * fx, fy, zt - 0.025], T.tube, T.tube, 12, false);
  }
  if (s.chips) {
    for (let i = 0; i < 5; i++) {
      const a = (2 * Math.PI * i) / 5 + Math.PI / 5;
      const c: V3 = [0.4 * fr * Math.cos(a), 0.4 * fr * Math.sin(a), fz];
      parts.of(ATTRACTION.chips[i]).frustum(c, add(c, [0, 0, 0.033]), 0.02, 0.02, 16);
    }
  }
}

// MARK: Fotolustro z lampą

function mirrorBooth(parts: Pieces, s: AttractionSpec) {
  const M = ATTRACTION.mirror;
  const W = s.w;
  const D = s.d;
  const H = s.h;
  const { tan, xt } = mirrorTop(s);
  const tilt = Math.atan(tan);
  // Skrzynia: tył pionowy, przód pochylony.
  const body = parts.of(M.body);
  const side: P2[] = [[-D / 2, 0], [D / 2, 0], [xt, H], [-D / 2, H]];
  for (const sy of [-1, 1]) body.flat(side.map(([x, z]): V3 => [x, (sy * W) / 2, z]), [0, sy, 0]);
  body.flat([[-D / 2, -W / 2, 0], [D / 2, -W / 2, 0], [D / 2, W / 2, 0], [-D / 2, W / 2, 0]], [0, 0, -1]);
  body.flat([[-D / 2, -W / 2, H], [xt, -W / 2, H], [xt, W / 2, H], [-D / 2, W / 2, H]], [0, 0, 1]);
  body.flat([[-D / 2, -W / 2, 0], [-D / 2, W / 2, 0], [-D / 2, W / 2, H], [-D / 2, -W / 2, H]], [-1, 0, 0]);
  // Aluminiowe krawędzie skrzyni (dolne — nad podłogą, bez krawędzi przy podłodze) i uchwyty po bokach.
  const trim = parts.of(M.trim);
  const e = M.edge;
  const edges: P2[] = [[-D / 2, e], [D / 2 - e * tan, e], [xt, H], [-D / 2, H]];
  for (const [x, z] of edges) trim.beam([x, -W / 2, z], [x, W / 2, z], e, e, [1, 0, 0]);
  for (const sy of [-1, 1]) {
    for (let i = 1; i < 4; i++) {
      const [x0, z0] = edges[i];
      const [x1, z1] = edges[(i + 1) % 4];
      trim.beam([x0, (sy * W) / 2, z0], [x1, (sy * W) / 2, z1], e, e, [0, 1, 0]);
    }
    for (const z of [0.35, 1.1]) {
      if (z > H - 0.1) continue;
      const y = sy * (W / 2 + 0.001);
      trim.flat([[-0.11, y, z - 0.035], [0.01, y, z - 0.035], [0.01, y, z + 0.035], [-0.11, y, z + 0.035]], [0, sy, 0]);
      const yy = sy * (W / 2 + 0.0015);
      body.flat([[-0.09, yy, z - 0.0175], [-0.01, yy, z - 0.0175], [-0.01, yy, z + 0.0175], [-0.09, yy, z + 0.0175]], [0, sy, 0]);
    }
  }
  // Rama z lustrem na pochylonym przodzie.
  const u: V3 = [-Math.sin(tilt), 0, Math.cos(tilt)];
  const v: V3 = [0, 1, 0];
  const n: V3 = [Math.cos(tilt), 0, Math.sin(tilt)];
  const o: V3 = [D / 2, 0, 0];
  const lf = H / Math.cos(tilt);
  slab(parts.of(M.frameColor), o, u, v, n, [0, lf], [-W / 2, W / 2], [0, M.slab]);
  const g = (a: number, b: number) => add(o, add(add(scale(u, a), scale(v, b)), scale(n, M.slab + 0.001)));
  parts.of(M.glass).flat([g(M.frame, -W / 2 + M.frame), g(lf - M.frame, -W / 2 + M.frame), g(lf - M.frame, W / 2 - M.frame), g(M.frame, W / 2 - M.frame)], n);
  if (s.lamp) lamp(parts, s);
}

/**
 * Lampa błyskowa z czaszą na wierzchu fotolustra (jak na zdjęciu karty): płytka i krótka sztyca na wierzchu skrzyni, kołnierz,
 * głowica skierowana na miejsce przed lustrem (1,2 m przed skrzynią, 1,4 m nad podłogą).
 */
function lamp(parts: Pieces, s: AttractionSpec) {
  const P = ATTRACTION.lamp;
  const K = P.mount;
  const [lx, ly] = lampSpot(s);
  const H = s.h + K.raise;
  const black = parts.of(P.black);
  black.box(lx - K.plate / 2, lx + K.plate / 2, ly - K.plate / 2, ly + K.plate / 2, s.h, s.h + K.plateH);
  black.frustum([lx, ly, s.h + K.plateH], [lx, ly, H - 0.13], K.post, K.post, 12, false);
  black.frustum([lx, ly, H - 0.13], [lx, ly, H - 0.105], 0.02, 0.02, 12);
  // Głowica (34 × 11,4 × 21,9 cm) z uchwytem, mocowanie i czasza z dyfuzorem.
  const { head, a, sd, up } = lampAim(s);
  const [hl, hw, hh] = P.head;
  black.beam(sub3(head, scale(a, hl / 2)), add(head, scale(a, hl / 2)), hw / 2, hh / 2, sd);
  for (const t of [-0.08, 0.08]) black.beam(add(head, add(scale(up, hh / 2), scale(a, t))), add(head, add(scale(up, 0.13), scale(a, t))), 0.008, 0.008, sd);
  black.beam(add(head, add(scale(up, 0.13), scale(a, -0.08))), add(head, add(scale(up, 0.13), scale(a, 0.08))), 0.012, 0.012, sd);
  black.frustum(add(head, scale(a, hl / 2)), add(head, scale(a, hl / 2 + 0.03)), 0.055, 0.055, 16, false);
  const r = P.dish.diameter / 2;
  black.frustum(add(head, scale(a, hl / 2 + 0.03)), add(head, scale(a, hl / 2 + 0.03 + P.dish.depth)), 0.06, r, 32, false);
  parts.of(P.diffuser).disk(add(head, scale(a, hl / 2 + 0.03 + P.dish.depth)), a, r, 32);
}

// MARK: Ścianka dmuchana

/** Oś ścianki: punkt i normalna do przodu w odległości `u` [m] wzdłuż łuku od środka (łuk wklęsły do +x, środek obrysu w 0). */
function wallAxis(spec: Pick<AttractionSpec, 'w' | 'd' | 'curve'>) {
  const c = spec.w - spec.d;
  const s = spec.curve;
  const straight = s < 0.005;
  const rho = straight ? 0 : (c * c) / 4 / (2 * s) + s / 2;
  const len = straight ? c : 2 * rho * Math.asin(c / 2 / rho);
  const cx = rho - s / 2;
  const at = (u: number): { p: P2; n: P2 } => (straight ? { p: [0, u], n: [1, 0] }
    : { p: [cx - rho * Math.cos(u / rho), rho * Math.sin(u / rho)], n: [Math.cos(u / rho), -Math.sin(u / rho)] });
  return { len, at };
}

/** Ścianka: wałki po bokach i pikowany panel (poduszki 17 × 11, szwy w 40% grubości) z przodu i z tyłu, wierzch i spód. */
function inflatableWall(parts: Pieces, s: AttractionSpec) {
  const WL = ATTRACTION.wall;
  const piece = parts.of(s.color);
  const { len, at } = wallAxis(s);
  const r = s.d / 2;
  for (const sg of [-1, 1]) {
    const { p } = at((sg * len) / 2);
    piece.frustum([p[0], p[1], r], [p[0], p[1], s.h - r], r, r, 16, false);
    piece.sphere([p[0], p[1], r], [0, 0, 1], r, 8, 16);
    piece.sphere([p[0], p[1], s.h - r], [0, 0, 1], r, 8, 16);
  }
  const sub = 4;
  const nu = WL.cols * sub;
  const nz = WL.rows * sub;
  const ua = -len / 2 + r;
  const ub = len / 2 - r;
  const z0 = 0.03;
  const z1 = s.h - 0.03;
  const core = 0.4 * r;
  const off = (i: number, j: number) => core + (r - core) * Math.sqrt(Math.sin((Math.PI * (i % sub)) / sub) * Math.sin((Math.PI * (j % sub)) / sub));
  const axis = Array.from({ length: nu + 1 }, (_, i) => at(ua + ((ub - ua) * i) / nu));
  for (const sg of [1, -1]) {
    const grid: V3[][] = axis.map(({ p, n }, i) => Array.from({ length: nz + 1 }, (_, j) => {
      const f = sg * off(i, j);
      return [p[0] + n[0] * f, p[1] + n[1] * f, z0 + ((z1 - z0) * j) / nz] as V3;
    }));
    const normals: V3[][] = grid.map((col, i) => col.map((_, j) => {
      const du = sub3(grid[Math.min(nu, i + 1)][j], grid[Math.max(0, i - 1)][j]);
      const dz = sub3(grid[i][Math.min(nz, j + 1)], grid[i][Math.max(0, j - 1)]);
      const n = unit(cross(du, dz));
      const out: V3 = [axis[i].n[0] * sg, axis[i].n[1] * sg, 0];
      return dot(n, out) < 0 ? scale(n, -1) : n;
    }));
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nz; j++) {
        tri(piece, grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], normals[i][j], normals[i + 1][j], normals[i + 1][j + 1]);
        tri(piece, grid[i][j], grid[i + 1][j + 1], grid[i][j + 1], normals[i][j], normals[i + 1][j + 1], normals[i][j + 1]);
      }
    }
  }
  // Wierzch i spód panelu (szew przy wałkach i krawędziach).
  for (let i = 0; i < nu; i++) {
    const [a, b] = [axis[i], axis[i + 1]];
    for (const [z, nzv] of [[z1, 1], [z0, -1]] as [number, number][]) {
      piece.flat([
        [a.p[0] + a.n[0] * core, a.p[1] + a.n[1] * core, z], [b.p[0] + b.n[0] * core, b.p[1] + b.n[1] * core, z],
        [b.p[0] - b.n[0] * core, b.p[1] - b.n[1] * core, z], [a.p[0] - a.n[0] * core, a.p[1] - a.n[1] * core, z],
      ], [0, 0, nzv]);
    }
  }
}

// MARK: Bryła

/** Bryła atrakcji (u477): części według koloru, klucz z rodzaju, wymiarów i ustawień. */
export function attractionMeshes(spec: AttractionSpec): MeyerMesh[] {
  const id = `attraction:${spec.type}:${mm(spec.w)}:${mm(spec.d)}:${mm(spec.h)}:${spec.color}:${spec.wheel ? 1 : 0}:${mm(spec.wheelD)}:${spec.chips ? 1 : 0}`
    + `:${spec.lamp ? 1 : 0}:${spec.side}:${mm(spec.curve)}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    if (spec.type === 'roulette') rouletteTable(parts, spec);
    else if (spec.type === 'blackjack' || spec.type === 'poker') hotCasinoTable(parts, spec);
    else if (spec.type === 'texas') texasTable(parts, spec);
    else if (spec.type === 'wheel') wheel(parts, [0, 0, 0], spec.wheelD);
    else if (spec.type === 'mirror') mirrorBooth(parts, spec);
    else inflatableWall(parts, spec);
    return parts.done();
  });
}
