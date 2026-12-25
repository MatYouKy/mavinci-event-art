/*
 * Stół DJ Gravity FDJT 01 z urządzeniami na blacie (u560) — rodzaj `dj_booth` z kartą Gravity FDJT 01 (`djBoothLook` → `gravity`).
 * Stół (karta katalogowa Gravity GFDJT01): blat 1190 × 560 mm (głębokość użytkowa 500 mm — z tyłu szyna półek), wysokość blatu
 * 680–1090 mm (parametr `height`, domyślnie 95 cm), dwie półki na monitory 250 × 250 mm po bokach i półka na laptopa 480 × 330 mm
 * na środku, na słupkach w szynie, 263–358 mm nad blatem (parametr `trays`, domyślnie 30 cm). Rama ze zdjęć producenta (przód, tył,
 * boki): nogi teleskopowe po bokach pochylone dołem do DJ-a (rozstaw osi 1077 mm, rura górna 27 mm, dolna 38 mm, pokrętło z zielonym
 * pierścieniem od środka), na podłodze płozy od przodu do tyłu (52 cm) ze stopkami i rura poprzeczna z tyłu, skośny łącznik od lewej
 * nogi pod blatem do prawego tylnego narożnika ramy; stal czarna, zielone akcenty.
 * Urządzenia (`gear`), przodem do DJ-a, 3 cm od przedniej krawędzi blatu, na środku szerokości:
 * - `flx10` (domyślnie) — Pioneer DJ DDJ-FLX10: 716 × 400,3 × 73,4 mm, jog Ø 206 mm (dane producenta, wymiary jak na karcie
 *   magazynu); jogi, pady, fadery, gałki i sekcja miksera z widoku z góry producenta;
 * - `turntables` — Pioneer DJM-900NXS (331 × 409 × 108 mm z karty magazynu; gałki i fadery jak na widoku z góry serii DJM-900),
 *   po bokach 2 × Reloop RP-8000 MK2 (jak w stanowisku „na jednej nodze”, `DJ_BOOTH.rp8000`) — razem 1,25 m: gramofony wystają ok.
 *   3 cm za boki blatu;
 * - `none` — sam stół.
 * Laptop na półce (`laptop`, domyślnie tak): MacBook Pro 16″ (355,7 × 248,1 × 16,8 mm, Apple), otwarty, ekranem do DJ-a.
 * Karty urządzeń z magazynu w parametrach (`controller_id`, `mixer_id`, `turntable_id` — gramofon × 2) liczą się do listy sprzętu.
 * Układ elementu jak stanowisko „na jednej nodze”: x — do widowni (szyna z półkami), DJ stoi od −x, y — w lewo, z — w górę; środek
 * blatu w (0, 0). Siatka stołu — od podłogi; laptop i urządzenia — od wierzchu blatu (z = 0 na blacie).
 * Te same liczby: `VisualizationDjDesk.swift` (Mac) i `mavinci_cad/dj_desk.py` (wizualizator).
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneCatalogItem, SceneItem } from './visualizationScene';
import { DJ_BOOTH, Pieces, cached, djBoothLook, mm, rp8000Parts, type Piece } from './visualizationStructures';

type V3 = [number, number, number];

/** Wymiary stołu [m] (opis na górze pliku). */
export const GRAVITY_DESK = {
  w: 1.19,
  d: 0.56,
  height: { min: 0.68, max: 1.09, def: 0.95 },
  /** Płyta blatu i stalowa rama pod nią (krawędź 36 mm), rama cofnięta od krawędzi płyty. */
  board: 0.02,
  frame: 0.016,
  frameInset: 0.004,
  /** Nogi: oś od środka (y), rura górna i dolna, długość dolnej wzdłuż osi, oś przy płozie (x), pochylenie (tangens, dołem do DJ-a). */
  leg: { y: 0.5385, inner: 0.027, outer: 0.038, outerLength: 0.52, x: -0.26, slope: 0.167 },
  /** Wspornik pod blatem na górze nogi: głębokość, szerokość, wysokość. */
  bracket: { d: 0.08, w: 0.04, h: 0.03 },
  /** Płoza: od przodu do tyłu, przekrój, stopki (wysokość, długość). */
  foot: { x0: -0.275, x1: 0.245, t: 0.035, lift: 0.012, pad: 0.03 },
  /** Rura poprzeczna z tyłu na płozach. */
  cross: { x: 0.215, t: 0.03, lift: 0.0025 },
  /** Skośny łącznik: przekrój, mocowanie pod wspornikiem nogi. */
  brace: { t: 0.022, drop: 0.05 },
  /** Pokrętło nogi (od środka) z zielonym pierścieniem; gałka poziomująca na tylnym końcu płozy. */
  knob: { r: 0.017, l: 0.022, ring: 0.0185, ringT: 0.004, at: 0.04 },
  level: { r: 0.012, h: 0.012, ring: 0.0135, ringT: 0.003 },
  /** Szyna półek wzdłuż tylnej krawędzi blatu. */
  rail: { d: 0.045, h: 0.012, inset: 0.01 },
  /** Słupki półek: y półek na monitory, rury, zacisk w szynie, głowica pod półką, pokrętło (w prawo od DJ-a). */
  post: {
    y: 0.425, lower: 0.016, upper: 0.0115, clamp: { s: 0.05, h: 0.028 }, head: { d: 0.04, w: 0.05, h: 0.035 },
    knob: { r: 0.011, l: 0.016, ring: 0.0125, ringT: 0.003, below: 0.02 },
  },
  /** Półki: wysokość wierzchu nad blatem, grubość, rant w dół po bokach, półka na monitor, na laptopa, ograniczniki z przodu. */
  trays: {
    min: 0.263, max: 0.358, def: 0.3, t: 0.004, flange: 0.012, speaker: 0.25, laptop: { w: 0.48, d: 0.33 },
    stop: { w: 0.03, d: 0.012, h: 0.02, y: 0.2 },
  },
  colors: { steel: '#1d1e21', board: '#2b2c30', green: '#8cc63f', knob: '#18191b' },
} as const;

/** Urządzenia na blacie: od przedniej krawędzi blatu, odstęp mikser–gramofon. */
export const DJ_GEAR_FRONT = 0.03;
export const DJ_GEAR_GAP = 0.004;

/**
 * Pioneer DJ DDJ-FLX10 [m]: szerokość, głębokość (z gniazdami z tyłu), wysokość (gałki), korpus (głębokość, wysokość płyty), podstawa
 * cofnięta, gniazda z tyłu. Na płycie — `u` od lewej krawędzi (od DJ-a), `v` od przedniej (widok z góry producenta).
 */
export const FLX10 = {
  w: 0.716, d: 0.4003, h: 0.0734, body: 0.388, panel: 0.054, skin: 0.0005,
  plinth: { h: 0.01, inset: 0.011 },
  jacks: { half: 0.3, z0: 0.018, z1: 0.046 },
  /** Sekcja miksera (ciemniejsza płyta) od `u0` do `u1`; prawy pokład przesunięty o `deck`. */
  mixer: { u0: 0.247, u1: 0.469, inset: 0.004 },
  deck: 0.4672,
  /** Jog: środek lewego, pierścień Ø 206 mm, srebrny rant, talerz, wyświetlacz; wierzchy nad płytą. */
  jog: { u: 0.1244, v: 0.216, ring: 0.103, silver: 0.0835, platter: 0.08, display: 0.039, ringH: 0.008, silverH: 0.0145, platterH: 0.016, displayH: 0.0165 },
  pads: { u: 0.0752, pitch: 0.0319, v: [0.0574, 0.026], w: 0.0255, d: 0.026, h: 0.003 },
  cue: { u: 0.03, v: [0.0756, 0.0286], r: 0.0185, top: 0.0145, h: 0.003, topH: 0.0035 },
  tempo: { u: 0.2222, v: 0.073, length: 0.12, slot: 0.003, cap: { d: 0.012, w: 0.016, h: 0.012 } },
  browse: { u: 0.222, v: 0.359, r: 0.011, h: 0.014 },
  channels: [0.302, 0.346, 0.389, 0.433],
  rows: [0.335, 0.3066, 0.275, 0.242],
  colorRow: 0.202,
  /** Pozostałe gałki: mikrofon, master i booth, sampler, słuchawki, Beat FX, level/depth. */
  knobs: [[0.263, 0.335], [0.263, 0.307], [0.263, 0.275], [0.263, 0.242], [0.45, 0.345], [0.45, 0.315], [0.264, 0.132], [0.264, 0.085],
    [0.264, 0.043], [0.45, 0.098], [0.45, 0.043]],
  knob: { r: 0.0065, big: 0.0085, h: 0.0194 },
  faders: { v0: 0.074, v1: 0.132, cap: 0.103, slot: 0.002, capD: 0.008, capW: 0.012, capH: 0.012 },
  xfader: { u: 0.3566, v: 0.0193, length: 0.068, slot: 0.003, capD: 0.014, capW: 0.008, capH: 0.012 },
  fx: { u: 0.45, v: 0.0187, r: 0.011, h: 0.004 },
  colors: {
    body: '#1d1e21', panel: '#232427', mixer: '#121315', ring: '#2e2f33', silver: '#c3c6cc', platter: '#141518', display: '#2f4a66',
    pad: '#27344d', cue: '#f0901e', play: '#45b649', button: '#1b1c1f', knob: '#3a3c41', colorKnob: '#a3a7ad', cap: '#cfd1d4',
    slot: '#0b0b0c', fx: '#5b8def',
  },
} as const;

/**
 * Pioneer DJM-900NXS (wymiary — `DJ_BOOTH.djm900`, z karty): korpus do wysokości `body`, na wierzchu gałki do pełnej wysokości.
 * Miejsca na wierzchu jako części szerokości (`u` od lewej) i głębokości (`v` od tyłu) — widok z góry serii DJM-900.
 */
export const DJM900 = {
  body: 0.088,
  columns: [0.243, 0.37, 0.498, 0.625],
  /** Kanały: wybór wejścia, TRIM, HI, MID, LOW; COLOR (większa, srebrna). */
  rows: [0.115, 0.184, 0.256, 0.334, 0.409],
  colorRow: 0.497,
  knobs: [[0.052, 0.256], [0.125, 0.256], [0.087, 0.31], [0.087, 0.36], [0.741, 0.115], [0.741, 0.495], [0.741, 0.655], [0.087, 0.585],
    [0.087, 0.75], [0.087, 0.82], [0.85, 0.19], [0.88, 0.62], [0.88, 0.69], [0.88, 0.77], [0.88, 0.85]],
  knob: { r: 0.0065, input: 0.007, big: 0.0095 },
  cue: { v: 0.567, u: [0.243, 0.37, 0.498, 0.625, 0.741], w: 0.016, d: 0.01, h: 0.004 },
  faders: { v0: 0.669, v1: 0.794, cap: 0.731 },
  xfader: { u: 0.434, v: 0.92, length: 0.06 },
  display: { u0: 0.8, u1: 0.96, v0: 0.234, v1: 0.33 },
  fx: { u: 0.935, v: 0.196, r: 0.0095, h: 0.004 },
} as const;

/** Laptop na półce: MacBook Pro 16″ (Apple): szerokość, głębokość, podstawa, klapa, otwarcie (od pionu do tyłu) [m, °]. */
export const DJ_LAPTOP = {
  w: 0.3557, d: 0.2481, base: 0.011, lid: 0.006, open: 20,
  keys: { from: 0.135, to: 0.02, half: 0.14, h: 0.0004 }, screen: { inset: 0.008, t: 0.0004 },
  colors: { body: '#c4c6ca', keys: '#2a2b2e', screen: '#1c2b3d' },
} as const;

// MARK: Ustawienia

export type DjGear = 'flx10' | 'turntables' | 'none';
export const DJ_GEARS: { value: DjGear; label: string }[] = [
  { value: 'flx10', label: 'Pioneer DDJ-FLX10' },
  { value: 'turntables', label: 'Pioneer DJM-900NXS + 2 × Reloop RP-8000 MK2' },
  { value: 'none', label: 'Bez sprzętu' },
];
export const DJ_GEAR_DEFAULT: DjGear = 'flx10';

export type DjDeskSpec = { gear: DjGear; height: number; trays: number; laptop: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const numberOr = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Ustawienia stołu z parametrów elementu (poza zakresem — do granic). */
export function djDeskOf(item: Pick<SceneItem, 'params'>): DjDeskSpec {
  const p = item.params;
  const G = GRAVITY_DESK;
  const gear = DJ_GEARS.some((g) => g.value === p.gear) ? (p.gear as DjGear) : DJ_GEAR_DEFAULT;
  return {
    gear,
    height: clamp(numberOr(p.height, G.height.def), G.height.min, G.height.max),
    trays: clamp(numberOr(p.trays, G.trays.def), G.trays.min, G.trays.max),
    laptop: p.laptop !== false,
  };
}

/** Oś słupków półek (x): środek szyny. */
const postX = () => GRAVITY_DESK.d / 2 - GRAVITY_DESK.rail.d / 2;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Wierzch laptopa nad blatem (klapa otwarta). */
function laptopTop(trays: number) {
  const L = DJ_LAPTOP;
  const a = rad(L.open);
  return trays + L.base + L.d * Math.cos(a) + (L.lid / 2) * Math.sin(a);
}

/** Wierzch stołu z półkami, urządzeniami i laptopem nad podłogą. */
export function djDeskTop(spec: DjDeskSpec): number {
  const gear = spec.gear === 'flx10' ? FLX10.h : spec.gear === 'turntables' ? Math.max(DJ_BOOTH.djm900.h, DJ_BOOTH.rp8000.body + DJ_BOOTH.rp8000.armH) : 0;
  return spec.height + Math.max(spec.trays + GRAVITY_DESK.trays.stop.h, gear, spec.laptop ? laptopTop(spec.trays) : 0);
}

/** Szerokość kompletu z gramofonami (mikser i dwa gramofony). */
export const djTurntablesWidth = () => DJ_BOOTH.djm900.w + 2 * (DJ_GEAR_GAP + DJ_BOOTH.rp8000.w);

/** Obrys na rzucie w układzie elementu: blat, półka na laptopa za szyną, gramofony za bokami blatu. */
export function djDeskBounds(spec: DjDeskSpec) {
  const G = GRAVITY_DESK;
  const half = spec.gear === 'turntables' ? Math.max(G.w / 2, djTurntablesWidth() / 2) : G.w / 2;
  return { x0: -G.d / 2, x1: Math.max(G.d / 2, postX() + G.trays.laptop.d / 2), y0: -half, y1: half };
}

// MARK: Siatki

export type DjDeskPart = 'desk' | 'laptop' | 'controller' | 'mixer' | 'turntable0' | 'turntable1';

/** Części stołu w kolejności (pierwsza — stół). */
export function djDeskParts(spec: DjDeskSpec): DjDeskPart[] {
  const out: DjDeskPart[] = ['desk'];
  if (spec.laptop) out.push('laptop');
  if (spec.gear === 'flx10') out.push('controller');
  if (spec.gear === 'turntables') out.push('mixer', 'turntable0', 'turntable1');
  return out;
}

/** Wysokość początku układu części: stół od podłogi, reszta od wierzchu blatu. */
export const djDeskPartZ = (spec: DjDeskSpec, part: DjDeskPart) => (part === 'desk' ? 0 : spec.height);

/** Pokrętło: walec od `p0` w kierunku `dir` (jednostkowym, osiowym) z pierścieniem przy nasadzie. */
function knobWithRing(body: Piece, ring: Piece, p0: V3, dir: V3, r: number, l: number, ringR: number, ringT: number, sides: number) {
  ring.frustum(p0, [p0[0] + dir[0] * ringT, p0[1] + dir[1] * ringT, p0[2] + dir[2] * ringT], ringR, ringR, sides);
  body.frustum(p0, [p0[0] + dir[0] * l, p0[1] + dir[1] * l, p0[2] + dir[2] * l], r, r, sides);
}

/** Stół: blat z ramą, nogi, płozy, rura poprzeczna, łącznik, szyna, słupki i półki; od podłogi. */
function deskMeshes(spec: DjDeskSpec, parts: Pieces) {
  const G = GRAVITY_DESK;
  const C = G.colors;
  const H = spec.height;
  const steel = parts.of(C.steel);
  const board = parts.of(C.board);
  const knob = parts.of(C.knob);
  const green = parts.of(C.green);
  const under = H - G.board - G.frame;
  // Blat: płyta i stalowa rama pod nią.
  board.box(-G.d / 2, G.d / 2, -G.w / 2, G.w / 2, H - G.board, H);
  const fi = G.frameInset;
  steel.box(-G.d / 2 + fi, G.d / 2 - fi, -G.w / 2 + fi, G.w / 2 - fi, under, H - G.board);
  // Nogi: dolna rura od płozy wzdłuż osi pochylonej dołem do DJ-a, górna do wspornika pod blatem.
  const L = G.leg;
  const F = G.foot;
  const z0 = F.lift + F.t;
  const legTop = under - G.bracket.h;
  const len = Math.hypot(L.slope, 1);
  const u: V3 = [L.slope / len, 0, 1 / len];
  const legX = (z: number) => L.x + L.slope * (z - z0);
  for (const side of [1, -1]) {
    const y = side * L.y;
    const p0: V3 = [L.x, y, z0];
    const p1: V3 = [L.x + u[0] * L.outerLength, y, z0 + u[2] * L.outerLength];
    const p2: V3 = [legX(legTop), y, legTop];
    steel.beam(p0, p1, L.outer / 2, L.outer / 2, [0, 1, 0]);
    steel.beam(p1, p2, L.inner / 2, L.inner / 2, [0, 1, 0]);
    // Pokrętło zacisku od środka stołu, pod końcem dolnej rury.
    const s = L.outerLength - G.knob.at;
    const k: V3 = [L.x + u[0] * s, y - side * (L.outer / 2), z0 + u[2] * s];
    knobWithRing(knob, green, k, [0, -side, 0], G.knob.r, G.knob.l, G.knob.ring, G.knob.ringT, 20);
    // Wspornik pod blatem.
    const tx = legX(legTop);
    steel.box(tx - G.bracket.d / 2, tx + G.bracket.d / 2, y - G.bracket.w / 2, y + G.bracket.w / 2, legTop, under);
    // Płoza ze stopkami i gałką poziomującą z tyłu.
    steel.box(F.x0, F.x1, y - F.t / 2, y + F.t / 2, F.lift, F.lift + F.t);
    knob.box(F.x0, F.x0 + F.pad, y - F.t / 2, y + F.t / 2, 0, F.lift);
    knob.box(F.x1 - F.pad, F.x1, y - F.t / 2, y + F.t / 2, 0, F.lift);
    const lx = F.x1 - F.pad / 2;
    knobWithRing(knob, green, [lx, y, F.lift + F.t], [0, 0, 1], G.level.r, G.level.h, G.level.ring, G.level.ringT, 16);
  }
  // Rura poprzeczna z tyłu na płozach.
  const X = G.cross;
  steel.box(X.x - X.t / 2, X.x + X.t / 2, -L.y + F.t / 2, L.y - F.t / 2, F.lift + X.lift, F.lift + X.lift + X.t);
  // Skośny łącznik: od lewej nogi pod wspornikiem do prawego końca rury poprzecznej.
  const zA = legTop - G.brace.drop;
  const a: V3 = [legX(zA), L.y - L.inner / 2 - G.brace.t / 2, zA];
  const b: V3 = [X.x, -L.y + F.t / 2 + G.brace.t, F.lift + X.lift + X.t / 2];
  steel.beam(a, b, G.brace.t / 2, G.brace.t / 2, [1, 0, 0]);
  // Szyna półek wzdłuż tylnej krawędzi blatu.
  const R = G.rail;
  steel.box(G.d / 2 - R.d, G.d / 2, -G.w / 2 + R.inset, G.w / 2 - R.inset, H, H + R.h);
  // Słupki z półkami: monitory po bokach, laptop na środku.
  const P = G.post;
  const T = G.trays;
  const xp = postX();
  const zt = H + spec.trays;
  const zb = zt - T.t;
  for (const y of [P.y, 0, -P.y]) {
    const zr = H + R.h;
    steel.box(xp - P.clamp.s / 2, xp + P.clamp.s / 2, y - P.clamp.s / 2, y + P.clamp.s / 2, zr, zr + P.clamp.h);
    const zLow = zr + P.clamp.h;
    const zHigh = zb - P.head.h;
    const zm = (zLow + zHigh) / 2;
    steel.frustum([xp, y, zLow], [xp, y, zm], P.lower, P.lower, 20);
    steel.frustum([xp, y, zm], [xp, y, zHigh], P.upper, P.upper, 20);
    knobWithRing(knob, green, [xp, y - P.lower, zm - P.knob.below], [0, -1, 0], P.knob.r, P.knob.l, P.knob.ring, P.knob.ringT, 16);
    steel.box(xp - P.head.d / 2, xp + P.head.d / 2, y - P.head.w / 2, y + P.head.w / 2, zHigh, zb);
    const hx = y === 0 ? T.laptop.d / 2 : T.speaker / 2;
    const hy = y === 0 ? T.laptop.w / 2 : T.speaker / 2;
    steel.box(xp - hx, xp + hx, y - hy, y + hy, zb, zt);
    steel.box(xp - hx, xp + hx, y + hy - T.t, y + hy, zt - T.flange, zb);
    steel.box(xp - hx, xp + hx, y - hy, y - hy + T.t, zt - T.flange, zb);
    if (y === 0) {
      for (const sy of [T.stop.y, -T.stop.y]) steel.box(xp - hx, xp - hx + T.stop.d, sy - T.stop.w / 2, sy + T.stop.w / 2, zt, zt + T.stop.h);
    }
  }
}

/** Laptop na półce (od wierzchu blatu): podstawa z klawiaturą, klapa otwarta do tyłu, ekran do DJ-a. */
function laptopMeshes(spec: DjDeskSpec, parts: Pieces) {
  const L = DJ_LAPTOP;
  const xp = postX();
  const z = spec.trays;
  const body = parts.of(L.colors.body);
  const x0 = xp - L.d / 2;
  const x1 = xp + L.d / 2;
  body.box(x0, x1, -L.w / 2, L.w / 2, z, z + L.base);
  parts.of(L.colors.keys).box(x1 - L.keys.from, x1 - L.keys.to, -L.keys.half, L.keys.half, z + L.base, z + L.base + L.keys.h);
  const a = rad(L.open);
  const e: V3 = [Math.sin(a), 0, Math.cos(a)];
  const n: V3 = [-Math.cos(a), 0, Math.sin(a)];
  const h: V3 = [x1, 0, z + L.base];
  body.beam(h, [h[0] + e[0] * L.d, 0, h[2] + e[2] * L.d], L.w / 2, L.lid / 2, [0, 1, 0]);
  const off = L.lid / 2 + L.screen.t;
  const s0: V3 = [h[0] + n[0] * off + e[0] * L.screen.inset, 0, h[2] + n[2] * off + e[2] * L.screen.inset];
  const s1: V3 = [h[0] + n[0] * off + e[0] * (L.d - L.screen.inset), 0, h[2] + n[2] * off + e[2] * (L.d - L.screen.inset)];
  parts.of(L.colors.screen).beam(s0, s1, L.w / 2 - L.screen.inset, L.screen.t, [0, 1, 0]);
}

/** Gałka: walec zwężony ku górze od `z0` do `z1`. */
const knobAt = (piece: Piece, x: number, y: number, z0: number, z1: number, r: number, sides = 16) => piece.frustum([x, y, z0], [x, y, z1], r, r * 0.85, sides);

/** Pioneer DDJ-FLX10 (od wierzchu blatu): przód 3 cm od krawędzi blatu, środek szerokości w y = 0. */
function flx10Meshes(parts: Pieces) {
  const F = FLX10;
  const C = F.colors;
  const xf = -GRAVITY_DESK.d / 2 + DJ_GEAR_FRONT;
  const X = (v: number) => xf + v;
  const Y = (u: number) => F.w / 2 - u;
  const top = F.panel;
  const body = parts.of(C.body);
  body.box(xf + F.plinth.inset, xf + F.body - F.plinth.inset, -F.w / 2 + F.plinth.inset, F.w / 2 - F.plinth.inset, 0, F.plinth.h);
  parts.of(C.panel).box(xf, xf + F.body, -F.w / 2, F.w / 2, F.plinth.h, top);
  body.box(xf + F.body, xf + F.d, -F.jacks.half, F.jacks.half, F.jacks.z0, F.jacks.z1);
  parts.of(C.mixer).box(xf + F.mixer.inset, xf + F.body - F.mixer.inset, Y(F.mixer.u1), Y(F.mixer.u0), top, top + F.skin);
  const slot = parts.of(C.slot);
  const cap = parts.of(C.cap);
  const knob = parts.of(C.knob);
  for (const du of [0, F.deck]) {
    // Jog: pierścień, srebrny rant, talerz i wyświetlacz.
    const J = F.jog;
    const jx = X(J.v);
    const jy = Y(J.u + du);
    parts.of(C.ring).frustum([jx, jy, top], [jx, jy, top + J.ringH], J.ring, J.ring, 48);
    parts.of(C.silver).frustum([jx, jy, top + J.ringH], [jx, jy, top + J.silverH], J.silver, J.silver, 48);
    parts.of(C.platter).frustum([jx, jy, top + J.ringH], [jx, jy, top + J.platterH], J.platter, J.platter, 48);
    parts.of(C.display).frustum([jx, jy, top + J.platterH], [jx, jy, top + J.displayH], J.display, J.display, 32);
    // Pady 2 × 4.
    const P = F.pads;
    for (const v of P.v) {
      for (let k = 0; k < 4; k++) {
        const pu = P.u + k * P.pitch + du;
        parts.of(C.pad).box(X(v) - P.d / 2, X(v) + P.d / 2, Y(pu) - P.w / 2, Y(pu) + P.w / 2, top, top + P.h);
      }
    }
    // CUE i PLAY: kolorowy pierścień, ciemny przycisk.
    const Q = F.cue;
    Q.v.forEach((v, i) => {
      const cx = X(v);
      const cy = Y(Q.u + du);
      parts.of(i === 0 ? C.cue : C.play).frustum([cx, cy, top], [cx, cy, top + Q.h], Q.r, Q.r, 24);
      parts.of(C.button).frustum([cx, cy, top], [cx, cy, top + Q.topH], Q.top, Q.top, 24);
    });
    // Tempo: szczelina i suwak.
    const T = F.tempo;
    const ty = Y(T.u + du);
    slot.box(X(T.v) - T.length / 2, X(T.v) + T.length / 2, ty - T.slot, ty + T.slot, top, top + F.skin);
    cap.box(X(T.v) - T.cap.d / 2, X(T.v) + T.cap.d / 2, ty - T.cap.w / 2, ty + T.cap.w / 2, top, top + T.cap.h);
    // Enkoder przeglądania.
    knobAt(knob, X(F.browse.v), Y(F.browse.u + du), top, top + F.browse.h, F.browse.r);
  }
  // Mikser: gałki kanałów, COLOR, pozostałe gałki, fadery kanałów, crossfader, FX ON.
  for (const u of F.channels) {
    for (const v of F.rows) knobAt(knob, X(v), Y(u), top, top + F.knob.h, F.knob.r);
    knobAt(parts.of(C.colorKnob), X(F.colorRow), Y(u), top, top + F.knob.h, F.knob.big);
    const D = F.faders;
    slot.box(X(D.v0), X(D.v1), Y(u) - D.slot, Y(u) + D.slot, top, top + F.skin);
    cap.box(X(D.cap) - D.capD / 2, X(D.cap) + D.capD / 2, Y(u) - D.capW / 2, Y(u) + D.capW / 2, top, top + D.capH);
  }
  for (const [u, v] of F.knobs) knobAt(knob, X(v), Y(u), top, top + F.knob.h, F.knob.r);
  const XF = F.xfader;
  slot.box(X(XF.v) - XF.slot, X(XF.v) + XF.slot, Y(XF.u) - XF.length / 2, Y(XF.u) + XF.length / 2, top, top + FLX10.skin);
  cap.box(X(XF.v) - XF.capD / 2, X(XF.v) + XF.capD / 2, Y(XF.u) - XF.capW / 2, Y(XF.u) + XF.capW / 2, top, top + XF.capH);
  parts.of(C.fx).frustum([X(F.fx.v), Y(F.fx.u), top], [X(F.fx.v), Y(F.fx.u), top + F.fx.h], F.fx.r, F.fx.r, 24);
}

/** Pioneer DJM-900NXS (od wierzchu blatu): przód 3 cm od krawędzi blatu, środek szerokości w y = 0. */
function djm900Meshes(parts: Pieces) {
  const M = DJ_BOOTH.djm900;
  const D = DJM900;
  const F = FLX10.colors;
  const xf = -GRAVITY_DESK.d / 2 + DJ_GEAR_FRONT;
  const X = (v: number) => xf + M.d * (1 - v);
  const Y = (u: number) => M.w / 2 - u * M.w;
  const top = D.body;
  parts.of(DJ_BOOTH.colors.mixer).box(xf, xf + M.d, -M.w / 2, M.w / 2, 0, top);
  const knob = parts.of(F.knob);
  const slot = parts.of(F.slot);
  const cap = parts.of(F.cap);
  for (const u of D.columns) {
    D.rows.forEach((v, i) => knobAt(knob, X(v), Y(u), top, M.h, i === 0 ? D.knob.input : D.knob.r));
    knobAt(parts.of(F.colorKnob), X(D.colorRow), Y(u), top, M.h, D.knob.big);
    slot.box(X(D.faders.v1), X(D.faders.v0), Y(u) - FLX10.faders.slot, Y(u) + FLX10.faders.slot, top, top + FLX10.skin);
    const fx = X(D.faders.cap);
    cap.box(fx - FLX10.faders.capD / 2, fx + FLX10.faders.capD / 2, Y(u) - FLX10.faders.capW / 2, Y(u) + FLX10.faders.capW / 2, top, top + FLX10.faders.capH);
  }
  for (const [u, v] of D.knobs) knobAt(knob, X(v), Y(u), top, M.h, D.knob.r);
  for (const u of D.cue.u) parts.of(F.cue).box(X(D.cue.v) - D.cue.d / 2, X(D.cue.v) + D.cue.d / 2, Y(u) - D.cue.w / 2, Y(u) + D.cue.w / 2, top, top + D.cue.h);
  const XF = FLX10.xfader;
  const xx = X(D.xfader.v);
  slot.box(xx - XF.slot, xx + XF.slot, Y(D.xfader.u) - D.xfader.length / 2, Y(D.xfader.u) + D.xfader.length / 2, top, top + FLX10.skin);
  cap.box(xx - XF.capD / 2, xx + XF.capD / 2, Y(D.xfader.u) - XF.capW / 2, Y(D.xfader.u) + XF.capW / 2, top, top + XF.capH);
  parts.of(F.display).box(X(D.display.v1), X(D.display.v0), Y(D.display.u1), Y(D.display.u0), top, top + FLX10.skin);
  parts.of(F.fx).frustum([X(D.fx.v), Y(D.fx.u), top], [X(D.fx.v), Y(D.fx.u), top + D.fx.h], D.fx.r, D.fx.r, 24);
}

/**
 * Siatki części stołu: `desk` — od podłogi, pozostałe od wierzchu blatu (`djDeskPartZ`). Gramofony: `turntable0` po lewej (od DJ-a),
 * `turntable1` po prawej, przody równo z mikserem.
 */
export function djDeskPartMeshes(spec: DjDeskSpec, part: DjDeskPart): MeyerMesh[] {
  const key = part === 'desk' ? `dj-gravity:desk:${mm(spec.height)}:${mm(spec.trays)}` : part === 'laptop' ? `dj-gravity:laptop:${mm(spec.trays)}` : `dj-gravity:${part}`;
  return cached(key, () => {
    const parts = new Pieces(`prop:${key}`);
    if (part === 'desk') deskMeshes(spec, parts);
    else if (part === 'laptop') laptopMeshes(spec, parts);
    else if (part === 'controller') flx10Meshes(parts);
    else if (part === 'mixer') djm900Meshes(parts);
    else {
      const T = DJ_BOOTH.rp8000;
      const side = part === 'turntable0' ? 1 : -1;
      rp8000Parts(parts, -GRAVITY_DESK.d / 2 + DJ_GEAR_FRONT, side * (DJ_BOOTH.djm900.w / 2 + DJ_GEAR_GAP + T.w / 2), T.body);
    }
    return parts.done();
  });
}

// MARK: Karty magazynu

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Karta urządzenia na blacie: kontroler FLX10, mikser DJM-900, gramofon RP-8000 MK2; `null` — inna karta. */
export type DjGearCardKind = 'controller' | 'mixer' | 'turntable';
export function djGearCardKind(card: { name: string; brand?: string | null; model?: string | null }): DjGearCardKind | null {
  const text = `${card.brand ?? ''} ${card.model ?? ''} ${card.name}`;
  if (/FLX[\s-]*10/i.test(text)) return 'controller';
  if (/DJM[\s-]*900/i.test(text)) return 'mixer';
  if (/RP[\s-]*8000\s*-?\s*MK\s*-?\s*2/i.test(text)) return 'turntable';
  return null;
}
export type DjGearCards = Partial<Record<DjGearCardKind, SceneCatalogItem>>;
/** Szukanie kart w magazynie (po zapytaniu na urządzenie). */
export const DJ_GEAR_SEARCH = ['FLX10', 'DJM-900', 'RP-8000', 'RP8000'];
/** Karty urządzeń z wyników szukania — pierwsza karta każdego rodzaju (po nazwie). */
export function djGearCardsOf(items: SceneCatalogItem[]): DjGearCards {
  const out: DjGearCards = {};
  for (const item of [...items].sort((a, b) => a.catalog.name.localeCompare(b.catalog.name, 'pl'))) {
    const kind = djGearCardKind(item.catalog);
    if (kind && !out[kind]) out[kind] = item;
  }
  return out;
}

export const DJ_GEAR_CARD_KEYS = ['controller_id', 'mixer_id', 'turntable_id'] as const;
/** Karty potrzebne urządzeniom: klucz parametru, rodzaj karty, opis (bez karty — „poza listą sprzętu”). */
const GEAR_CARDS: Record<DjGear, [(typeof DJ_GEAR_CARD_KEYS)[number], DjGearCardKind, string][]> = {
  flx10: [['controller_id', 'controller', 'kontroler DDJ-FLX10']],
  turntables: [['mixer_id', 'mixer', 'mikser DJM-900NXS'], ['turntable_id', 'turntable', 'gramofony RP-8000 MK2 × 2']],
  none: [],
};
const card = (item: Pick<SceneItem, 'params'>, key: string) => {
  const v = item.params[key];
  return typeof v === 'string' && UUID.test(v) ? v : null;
};

/** Karty do listy sprzętu: kontroler albo mikser i dwa gramofony (według urządzeń na blacie). */
export function djGearWarehouse(item: Pick<SceneItem, 'kind' | 'params'>): string[] {
  if (item.kind !== 'dj_booth') return [];
  const gear = djDeskOf(item).gear;
  if (gear === 'flx10') return [card(item, 'controller_id')].filter((v): v is string => !!v);
  if (gear === 'turntables') {
    const deck = card(item, 'turntable_id');
    return [card(item, 'mixer_id'), deck, deck].filter((v): v is string => !!v);
  }
  return [];
}

/** Wszystkie karty urządzeń w parametrach (do katalogu sceny). */
export const djGearCardIds = (item: Pick<SceneItem, 'kind' | 'params'>): string[] => (item.kind === 'dj_booth'
  ? DJ_GEAR_CARD_KEYS.map((key) => card(item, key)).filter((v): v is string => !!v) : []);

/** Karty z magazynu potrzebne urządzeniom `gear`, których jeszcze nie ma w parametrach. */
export function djGearCardPatch(params: SceneItem['params'], cards: DjGearCards | null, gear: DjGear): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cards) return out;
  for (const [key, kind] of GEAR_CARDS[gear]) {
    const entry = cards[kind];
    if (entry && typeof params[key] !== 'string') out[key] = entry.equipmentId;
  }
  return out;
}

/** Urządzenia na blacie bez karty w parametrach (poza listą sprzętu) — opisy. */
export function djGearMissing(item: Pick<SceneItem, 'params'>): string[] {
  return GEAR_CARDS[djDeskOf(item).gear].filter(([key]) => !card(item, key)).map(([, , text]) => text);
}

/** Zmiana urządzeń: nowe urządzenia (domyślne — bez klucza), bez kart innych urządzeń, z kartami nowych z magazynu. */
export function djGearChange(params: SceneItem['params'], cards: DjGearCards | null, gear: DjGear): Record<string, string | null> {
  const keep = new Set<string>(GEAR_CARDS[gear].map(([key]) => key));
  const out: Record<string, string | null> = { gear: gear === DJ_GEAR_DEFAULT ? null : gear };
  const rest: SceneItem['params'] = {};
  for (const [key, value] of Object.entries(params)) {
    if ((DJ_GEAR_CARD_KEYS as readonly string[]).includes(key) && !keep.has(key)) out[key] = null;
    else rest[key] = value;
  }
  return { ...out, ...djGearCardPatch(rest, cards, gear) };
}

/** Wszystkie ustawienia stołu Gravity (zdejmowane przy zmianie karty na inne stanowisko). */
export const DJ_DESK_KEYS = ['gear', 'height', 'trays', 'laptop', ...DJ_GEAR_CARD_KEYS] as const;

/** Parametry po zmianie karty stanowiska: stół Gravity — z kartami urządzeń z magazynu, inne stanowisko — bez ustawień stołu. */
export function djDeskFromCard(
  params: SceneItem['params'], entry: Pick<SceneCatalogItem['catalog'], 'name' | 'brand' | 'model'>, cards: DjGearCards | null,
): SceneItem['params'] {
  if (djBoothLook(entry) === 'gravity') return { ...params, ...djGearCardPatch(params, cards, djDeskOf({ params }).gear) };
  const out: SceneItem['params'] = {};
  for (const [key, value] of Object.entries(params)) if (!(DJ_DESK_KEYS as readonly string[]).includes(key)) out[key] = value;
  return out;
}
