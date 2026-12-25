/*
 * Światła w wizualizacji (u413, `docs/wizualizator.md` → „Światła w wizualizacji”): podgląd, jak urządzenia oświetleniowe
 * rysują się w sali — sala przygaszona (suwak „Sala”), każde urządzenie świeci swoim kolorem, jasnością i kątem w kierunku
 * głowicy (głowa ruchoma: pochylenie i obrót, PAR: pochylenie na pałąku), snop widać w powietrzu (suwak „Dym”), plama
 * światła pada na podłogę, ściany i bryły, soczewki świecą. To wygląd do oceny aranżacji, nie symulacja fotometryczna:
 * jasność i kąt są umowne (bez danych z kart producentów), cieni brak.
 * Ustawienia sceny: `VisualizationScene.lighting`; urządzenia: `params.light_*`, `beam`, `aim_tilt`, `aim_pan`.
 * Te same reguły: Mac `Visualizations/VisualizationLights.swift`.
 */

import {
  AIM_LIMITS, clampAim, defaultAim, fixtureBeam, fixtureKind, fixtureLook, fixtureMount, fixtureSpec, matrixModel, matrixWallOf, mirrorBallChainOf, mirrorBallDiameter,
  mirrorBallHeight, mirrorBallMotorOf, mirrorBallTiles, type FixtureAim, type FixtureLook,
} from './visualizationStructures';
import type { SceneCatalogEntry, SceneItem, SceneParamValue } from './visualizationScene';
import { liveCellIndex, mixLiveCells } from './visualizationLive';

/** Grafika w magazynie wizualizacji (jak `GRAPHIC_PATH` w `visualizationScene.ts` — tu bez importu, by nie zapętlić modułów). */
const GRAPHIC_FILE = /^grafika\/[0-9a-f]{16}\.png$/;

/** Karta urządzenia potrzebna do światła: nazwa (wygląd głowicy), komórki i kąt z karty (u414). */
type LightEntry = Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> & Partial<Pick<SceneCatalogEntry, 'light'>>;

type V3 = [number, number, number];

/** Światła sceny: włączone (sala przygaszona), światło sali i dym [0–100]. */
export interface SceneLighting { on: boolean; ambient: number; haze: number }
export const LIGHTING_DEFAULT: SceneLighting = { on: false, ambient: 20, haze: 40 };

const HEX = /^#[0-9a-f]{6}$/i;

/** Kolory do wyboru (barwy jak z filtrów i diod RGBW; „Żarówka” ok. 2400 K, „Biel ciepła” ok. 3000 K). */
export const LIGHT_COLORS: { label: string; color: string }[] = [
  { label: 'Żarówka', color: '#ffa046' },
  { label: 'Biel ciepła', color: '#ffc27a' },
  { label: 'Biel', color: '#fff3e2' },
  { label: 'Biel zimna', color: '#e4eeff' },
  { label: 'Bursztyn', color: '#ff9a1f' },
  { label: 'Czerwony', color: '#ff2a1a' },
  { label: 'Magenta', color: '#ff1ad6' },
  { label: 'Różowy', color: '#ff4f9e' },
  { label: 'Fiolet', color: '#8a3cff' },
  { label: 'Niebieski', color: '#2c5cff' },
  { label: 'Turkus', color: '#18d0c8' },
  { label: 'Zielony', color: '#2ae05a' },
];
export const LIGHT_DEFAULT_COLOR = '#fff3e2';
/** Lampa retro (u414) świeci domyślnie jak żarówka (emulacja halogenu w Portman EVO). */
export const RETRO_DEFAULT_COLOR = '#ffa046';
/** Cameo Matrix Panel 3 WW (u532, lampa retro) — diody 3300 K: „Biel ciepła”. */
export const MATRIX_DEFAULT_COLOR = '#ffc27a';
export const defaultLightColor = (type: unknown, entry?: LightEntry | null) => (fixtureKind(type) !== 'retro' ? LIGHT_DEFAULT_COLOR
  : matrixModel(entry) ? MATRIX_DEFAULT_COLOR : RETRO_DEFAULT_COLOR);

/**
 * Kąt świecenia [°] (pełny kąt stożka) — zakres i domyślny: z karty producenta (`light.beam`, u414), bez niego według bryły (wash
 * z 7 soczewkami — szerszy; lampa retro 60°, belka LED 30°).
 */
export const BEAM_LIMITS = { min: 2, max: 120 };
export function defaultBeam(type: string, look: 'cells' | 'lens', entry?: LightEntry | null): number {
  const card = Number(entry?.light?.beam);
  if (Number.isFinite(card) && card >= BEAM_LIMITS.min && card <= BEAM_LIMITS.max) return card;
  const kind = fixtureKind(type);
  if (kind === 'par') return 25;
  if (kind === 'retro') return 60;
  if (kind === 'bar') return 30;
  // Projektor gobo (u424): obiektyw ok. 25° (np. ADJ Ikon — 25, 32 albo 43° z wymiennych obiektywów).
  if (kind === 'gobo') return 25;
  return look === 'cells' ? 30 : 15;
}

/** Światło urządzenia z parametrów elementu. */
export interface FixtureLight { on: boolean; color: string; level: number; beam: number; aim: FixtureAim }
/** Zmiana światła: dowolne pola, z kierunku głowicy — samo pochylenie albo sam obrót. */
export type FixtureLightPatch = Partial<Omit<FixtureLight, 'aim'>> & { aim?: Partial<FixtureAim> };

const finite = (value: SceneParamValue | undefined) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

export function fixtureLight(item: Pick<SceneItem, 'params'>, entry: LightEntry | null): FixtureLight {
  const p = item.params;
  const type = fixtureKind(p.type);
  const look = fixtureLook(entry);
  const base = defaultAim(type);
  const level = finite(p.light_level);
  const beam = finite(p.beam);
  return {
    on: p.light_on !== false,
    color: typeof p.light_color === 'string' && HEX.test(p.light_color) ? p.light_color.toLowerCase() : defaultLightColor(type, entry),
    level: level === null ? 100 : Math.min(100, Math.max(0, level)),
    beam: beam === null ? defaultBeam(type, look, entry) : Math.min(BEAM_LIMITS.max, Math.max(BEAM_LIMITS.min, beam)),
    aim: clampAim(type, { tilt: finite(p.aim_tilt) ?? base.tilt, pan: finite(p.aim_pan) ?? base.pan }),
  };
}

/** Kierunek głowicy z parametrów (siatka urządzenia) — bez zapisanego: jak przed u413. */
export function fixtureAim(item: Pick<SceneItem, 'params'>): FixtureAim {
  const type = fixtureKind(item.params.type);
  const base = defaultAim(type);
  return clampAim(type, { tilt: finite(item.params.aim_tilt) ?? base.tilt, pan: finite(item.params.aim_pan) ?? base.pan });
}

/**
 * Parametry z nowym światłem: zapisane tylko różne od domyślnych (`light_on` tylko `false`, kolor, jasność, kąt, pochylenie i obrót
 * głowicy), domyślne usunięte.
 */
export function withFixtureLight(
  params: Record<string, SceneParamValue>, entry: LightEntry | null, patch: FixtureLightPatch,
): Record<string, SceneParamValue> {
  const type = fixtureKind(params.type);
  const current = fixtureLight({ params }, entry);
  const next: FixtureLight = { ...current, ...patch, aim: clampAim(type, { ...current.aim, ...(patch.aim ?? {}) }) };
  if (!HEX.test(next.color)) next.color = current.color;
  const out: Record<string, SceneParamValue> = { ...params };
  for (const key of ['light_on', 'light_color', 'light_level', 'beam', 'aim_tilt', 'aim_pan']) delete out[key];
  const base = defaultAim(type);
  if (!next.on) out.light_on = false;
  if (next.color.toLowerCase() !== defaultLightColor(type, entry)) out.light_color = next.color.toLowerCase();
  const level = Math.round(Math.min(100, Math.max(0, next.level)));
  if (level !== 100) out.light_level = level;
  const beam = Math.round(Math.min(BEAM_LIMITS.max, Math.max(BEAM_LIMITS.min, next.beam)));
  if (beam !== Math.round(defaultBeam(type, fixtureLook(entry), entry))) out.beam = beam;
  if (next.aim.tilt !== base.tilt) out.aim_tilt = next.aim.tilt;
  if (type === 'moving_head' && next.aim.pan !== base.pan) out.aim_pan = next.aim.pan;
  return out;
}

/**
 * Sprawdzenie światła urządzenia przy zapisie sceny: parametry do zapisania albo błąd (opis po polsku). `type` — bryła urządzenia
 * (zakres pochylenia i obrotu).
 */
export function checkFixtureLight(source: Record<string, unknown>, type: string): { params: Record<string, SceneParamValue>; error: string | null } {
  const params: Record<string, SceneParamValue> = {};
  const given = (key: string) => source[key] !== undefined && source[key] !== null && source[key] !== '';
  if (given('light_on')) {
    if (typeof source.light_on !== 'boolean') return { params, error: 'światło — „Świeci” musi być tak albo nie.' };
    if (!source.light_on) params.light_on = false;
  }
  if (given('light_color')) {
    if (typeof source.light_color !== 'string' || !HEX.test(source.light_color)) return { params, error: 'światło — nieprawidłowy kolor.' };
    params.light_color = source.light_color.toLowerCase();
  }
  const number = (key: string, min: number, max: number, text: string): string | null => {
    if (!given(key)) return null;
    const n = Number(source[key]);
    if (!Number.isFinite(n) || n < min || n > max) return `światło — ${text} od ${min} do ${max}.`;
    params[key] = Math.round(n * 10) / 10;
    return null;
  };
  const kind = fixtureKind(type);
  const limits = AIM_LIMITS[kind];
  const error = number('light_level', 0, 100, 'jasność [%]')
    ?? number('beam', BEAM_LIMITS.min, BEAM_LIMITS.max, 'kąt świecenia [°]')
    ?? number('aim_tilt', limits.tilt[0], limits.tilt[1], 'pochylenie [°]')
    ?? (kind === 'moving_head' ? number('aim_pan', limits.pan[0], limits.pan[1], 'obrót [°]') : null);
  return { params, error };
}

/** Ustawienia świateł sceny przy zapisie: domyślne — bez zapisu. */
export function checkSceneLighting(raw: unknown): { lighting: SceneLighting | null; error: string | null } {
  if (raw === undefined || raw === null) return { lighting: null, error: null };
  if (typeof raw !== 'object') return { lighting: null, error: 'Nieprawidłowe ustawienia świateł.' };
  const a = raw as Record<string, unknown>;
  const ambient = Number(a.ambient ?? LIGHTING_DEFAULT.ambient);
  const haze = Number(a.haze ?? LIGHTING_DEFAULT.haze);
  if (![ambient, haze].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)) {
    return { lighting: null, error: 'Światła: światło sali i dym od 0 do 100.' };
  }
  const lighting: SceneLighting = { on: a.on === true, ambient: Math.round(ambient), haze: Math.round(haze) };
  const plain = !lighting.on && lighting.ambient === LIGHTING_DEFAULT.ambient && lighting.haze === LIGHTING_DEFAULT.haze;
  return { lighting: plain ? null : lighting, error: null };
}

export const sceneLighting = (lighting: SceneLighting | null | undefined): SceneLighting => ({ ...LIGHTING_DEFAULT, ...(lighting ?? {}) });

// MARK: Gobo (u423)

/**
 * Kształt na tarczy gobo w kole jednostkowym (x w prawo, y w górę, promień 1 — brzeg snopa): koło `c` [x, y, r], pierścień `r`
 * [x, y, r wewn., r zewn.], wielokąt `p` [[x, y]…]. Kształty przepuszczają światło, reszta tarczy je zatrzymuje. Te same liczby
 * na Macu (`SceneGobos` w `VisualizationLights.swift`) — ten sam wzór na każdej platformie.
 */
export type GoboShape = { c: [number, number, number] } | { r: [number, number, number, number] } | { p: [number, number][] };

const star = (points: number, outer: number, inner: number, turn = 90): [number, number][] =>
  Array.from({ length: points * 2 }, (_, k) => {
    const a = ((turn + (k * 180) / points) * Math.PI) / 180;
    const r = k % 2 === 0 ? outer : inner;
    return [Math.round(Math.cos(a) * r * 1000) / 1000, Math.round(Math.sin(a) * r * 1000) / 1000];
  });
const polar = (degrees: number, r: number): [number, number] =>
  [Math.round(Math.cos((degrees * Math.PI) / 180) * r * 1000) / 1000, Math.round(Math.sin((degrees * Math.PI) / 180) * r * 1000) / 1000];
const around = (n: number, radius: number, size: number, turn = 90): GoboShape[] =>
  Array.from({ length: n }, (_, k) => {
    const a = ((turn + (k * 360) / n) * Math.PI) / 180;
    return { c: [Math.round(Math.cos(a) * radius * 1000) / 1000, Math.round(Math.sin(a) * radius * 1000) / 1000, size] };
  });

/**
 * Gotowe wzory gobo (poglądowe — nie tarcze konkretnego urządzenia): do pokazania efektu; tarczę urządzenia albo logo klienta
 * wgrywa się jako własne gobo (obraz).
 */
export const GOBO_PATTERNS: { id: string; label: string; shapes: GoboShape[] }[] = [
  { id: 'kropki', label: 'Kropki', shapes: [{ c: [0, 0, 0.17] }, ...around(6, 0.55, 0.17)] },
  { id: 'gwiazda', label: 'Gwiazda', shapes: [{ p: star(5, 0.92, 0.38) }] },
  { id: 'pierscienie', label: 'Pierścienie', shapes: [{ c: [0, 0, 0.14] }, { r: [0, 0, 0.32, 0.48] }, { r: [0, 0, 0.66, 0.84] }] },
  { id: 'paski', label: 'Paski', shapes: [-0.72, -0.36, 0, 0.36, 0.72].map((x) => ({ p: [[x - 0.09, -1], [x + 0.09, -1], [x + 0.09, 1], [x - 0.09, 1]] as [number, number][] })) },
  { id: 'kwiat', label: 'Kwiat', shapes: [{ c: [0, 0, 0.2] }, ...around(8, 0.6, 0.24)] },
  { id: 'trojkaty', label: 'Trójkąty', shapes: [90, 210, 330].map((t) => ({ p: [polar(t, 0.88), polar(t + 60, 0.3), polar(t - 60, 0.3)] })) },
  {
    id: 'lisc', label: 'Rozbicie (liście)',
    shapes: [
      [0.38, 0.53, 0.11], [-0.5, -0.11, 0.08], [-0.16, -0.01, 0.08], [0.22, 0.1, 0.13], [0.13, -0.25, 0.13], [-0.56, -0.57, 0.1],
      [-0.61, 0.46, 0.15], [-0.18, 0.73, 0.16], [0.59, 0.24, 0.16], [0.52, -0.47, 0.14], [-0.72, -0.32, 0.12], [-0.28, 0.4, 0.1],
      [0.07, 0.38, 0.12], [-0.24, -0.36, 0.2], [-0.7, 0.12, 0.09], [0.15, -0.71, 0.16], [0.5, -0.15, 0.1], [0.78, -0.19, 0.1],
    ].map(([x, y, r]) => ({ c: [x, y, r] as [number, number, number] })),
  },
];
const GOBO_IDS = new Set(GOBO_PATTERNS.map((g) => g.id));

/** Najdłuższy bok własnego gobo po przygotowaniu [px] (tarcza w widoku ma 256 px). */
export const GOBO_MAX_PX = 512;

/** Gobo urządzenia: wzór (`id` z `GOBO_PATTERNS`) albo własny obraz (`grafika/…png`), obrót [°] i negatyw (obraz odwrócony). */
export interface FixtureGobo { key: string; angle: number; invert: boolean }

/**
 * Gobo mają projektory gobo (u424) i głowy spot / beam (jedna soczewka) — wash (wiele soczewek), PAR, lampy retro i belki LED
 * go nie mają.
 */
export const goboCapable = (type: unknown, look: FixtureLook) =>
  fixtureKind(type) === 'gobo' || (fixtureKind(type) === 'moving_head' && look === 'lens');

export const isGoboKey = (value: unknown): value is string => typeof value === 'string' && (GOBO_IDS.has(value) || GRAPHIC_FILE.test(value));
export const goboPattern = (key: string) => GOBO_PATTERNS.find((g) => g.id === key) ?? null;
/** Własne gobo (obraz w magazynie wizualizacji) — ścieżka; wzór — `null`. */
export const goboFile = (key: string) => (GRAPHIC_FILE.test(key) ? key : null);

export function fixtureGobo(item: Pick<SceneItem, 'params'>, entry: Pick<SceneCatalogEntry, 'name' | 'brand' | 'model'> | null): FixtureGobo | null {
  const p = item.params;
  if (!goboCapable(p.type, fixtureLook(entry)) || !isGoboKey(p.gobo)) return null;
  const angle = finite(p.gobo_angle);
  return { key: p.gobo, angle: angle === null ? 0 : Math.min(180, Math.max(-180, angle)), invert: p.gobo_invert === true };
}

/** Parametry z nowym gobo (`null` — bez gobo); obrót 0 i bez negatywu — bez zapisu. */
export function withFixtureGobo(params: Record<string, SceneParamValue>, gobo: FixtureGobo | null): Record<string, SceneParamValue> {
  const out = { ...params };
  for (const key of ['gobo', 'gobo_angle', 'gobo_invert']) delete out[key];
  if (!gobo || !isGoboKey(gobo.key)) return out;
  out.gobo = gobo.key;
  const angle = Math.round(Math.min(180, Math.max(-180, Number.isFinite(gobo.angle) ? gobo.angle : 0)));
  if (angle !== 0) out.gobo_angle = angle;
  if (gobo.invert) out.gobo_invert = true;
  return out;
}

/** Sprawdzenie gobo przy zapisie sceny: parametry do zapisania albo błąd. */
export function checkFixtureGobo(source: Record<string, unknown>): { params: Record<string, SceneParamValue>; error: string | null } {
  const params: Record<string, SceneParamValue> = {};
  if (source.gobo === undefined || source.gobo === null || source.gobo === '') return { params, error: null };
  if (!isGoboKey(source.gobo)) return { params, error: 'nieznane gobo.' };
  params.gobo = source.gobo;
  if (source.gobo_angle !== undefined && source.gobo_angle !== null && source.gobo_angle !== '') {
    const n = Number(source.gobo_angle);
    if (!Number.isFinite(n) || n < -180 || n > 180) return { params, error: 'obrót gobo od -180 do 180°.' };
    if (Math.round(n) !== 0) params.gobo_angle = Math.round(n);
  }
  if (source.gobo_invert === true) params.gobo_invert = true;
  return { params, error: null };
}

/**
 * Układ tarczy gobo w snopie (układ rzutu): `u` — w prawo, `v` — w górę obrazu patrząc wzdłuż snopa od urządzenia (obraz czytelny
 * na ścianie i podłodze od strony urządzenia, nie w lustrze), obrócone o `angle` (dodatni — w lewo). Te same wzory na Macu.
 */
export function goboFrame(dir: V3, angle: number): { u: V3; v: V3 } {
  const w = dir;
  const helper: V3 = Math.abs(w[2]) < 0.99 ? [0, 0, 1] : [1, 0, 0];
  const cu: V3 = [w[1] * helper[2] - w[2] * helper[1], w[2] * helper[0] - w[0] * helper[2], w[0] * helper[1] - w[1] * helper[0]];
  const lu = Math.hypot(cu[0], cu[1], cu[2]) || 1;
  const u: V3 = [cu[0] / lu, cu[1] / lu, cu[2] / lu];
  const v: V3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const a = (angle * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    u: [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s],
    v: [v[0] * c - u[0] * s, v[1] * c - u[1] * s, v[2] * c - u[2] * s],
  };
}

/** Światło urządzenia w sali (układ rzutu: metry, z w górę). */
export interface SceneLight {
  itemId: string;
  /** Środek przedniej soczewki i kierunek świecenia (jednostkowy). */
  origin: V3;
  dir: V3;
  color: string;
  /** Jasność 0–1 (0 — urządzenie nie świeci, soczewki ciemne). */
  level: number;
  /** Pełny kąt stożka [°]. */
  beam: number;
  /** Promień soczewki (początek snopa) [m]. */
  aperture: number;
  /** Środki soczewek (poświata) i ich promień [m]. */
  cells: V3[];
  cellRadius: number;
  /** Kierunek poświat (u453: odblask w kuli lustrzanej — do głowy, która ją oświetla); brak — kierunek świecenia. */
  cellDir?: V3;
  /** Długość snopa: do podłogi, sufitu albo ściany, najwyżej `BEAM_REACH_M`. */
  length: number;
  /** Gobo (u423) i układ tarczy w snopie (`goboFrame`); `null` — bez gobo. */
  gobo: (FixtureGobo & { u: V3; v: V3 }) | null;
  /** Na żywo z Mavinci LIVE: barwa i jasność 0–1 każdej komórki (`cells`) osobno — żarówki, diody, segmenty. */
  cellLooks?: Array<{ color: string; level: number }>;
  /** Na żywo: szkło / korpus z własnym kolorem (aura Portmana); brak — szkło w barwie światła. */
  glass?: { color: string; level: number };
}

/** Na żywo z Mavinci LIVE: piksele i korpus urządzeń (`visualizationLive.ts`). */
export type SceneLiveCells = Record<string, { px?: Array<[number, string]>; b?: [number, string] }>;

/** Snop najdalej na tyle metrów (duże sale, światło w otwartą przestrzeń). */
export const BEAM_REACH_M = 30;

/** Odległość wzdłuż promienia do podłogi (z = 0), sufitu albo najbliższej ściany (odcinki x1, y1, x2, y2). */
export function beamLength(origin: V3, dir: V3, ceiling: number, walls: number[]): number {
  let best = BEAM_REACH_M;
  if (dir[2] < -1e-4) best = Math.min(best, -origin[2] / dir[2]);
  else if (dir[2] > 1e-4 && origin[2] < ceiling) best = Math.min(best, (ceiling - origin[2]) / dir[2]);
  for (let i = 0; i + 3 < walls.length; i += 4) {
    const ax = walls[i];
    const ay = walls[i + 1];
    const ex = walls[i + 2] - ax;
    const ey = walls[i + 3] - ay;
    const den = dir[0] * ey - dir[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const qx = ax - origin[0];
    const qy = ay - origin[1];
    const t = (qx * ey - qy * ex) / den;
    const u = (qx * dir[1] - qy * dir[0]) / den;
    if (t > 0.05 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return Math.max(0.05, best);
}

/**
 * Odbicia od kuli lustrzanej (u453): światło głowy ruchomej spot / beam (jedna soczewka), które trafia w kulę, odbija się od
 * oświetlonych lusterek (zwróconych do głowy, w stożku jej światła) — wąskie snopy (`beam` [°]) w barwie światła, słabsze
 * (`level` × jasność głowy), od lusterka do podłogi, sufitu albo ściany. Oświetlonych lusterek są setki — rysowane równo co któreś:
 * najwyżej `perHit` na trafienie (głowa × kula), przy wielu trafieniach mniej (najmniej `minPerHit`), razem najwyżej `total`
 * (światła urządzeń mają pierwszeństwo — `MAX_LIGHTS` w edytorze). Snop głowy, który cały mieści się w obrysie kuli, kończy się
 * na niej; w kuli, od strony głowy, błyszczy odblask (`glint` × promień kuli). Kula stoi (bez obrotu silnika).
 */
export const MIRROR_REFLECTION = { beam: 1.6, level: 0.55, aperture: 0.01, perHit: 48, minPerHit: 12, total: 160, glint: 0.15 } as const;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Kula lustrzana w sali: środek, promień i normalne lusterek (obrót elementu). */
interface MirrorBallSpot { id: string; center: V3; r: number; normals: V3[] }

function mirrorBallSpot(item: SceneItem, entry: SceneCatalogEntry | null): MirrorBallSpot {
  const d = mirrorBallDiameter(item, entry);
  const t = (item.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // Punkt zawieszenia na wysokości elementu, kula pod silnikiem i łańcuchem (jak `mirrorBallMeshes`).
  const center: V3 = [item.x, item.y, item.z - mirrorBallHeight(d, mirrorBallMotorOf(item, d), mirrorBallChainOf(item)) + d / 2];
  const normals = mirrorBallTiles(d).map(({ n }): V3 => [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]]);
  return { id: item.id, center, r: d / 2, normals };
}

/** Tangens połowy kąta snopu. */
const halfTan = (light: SceneLight) => Math.tan((Math.min(170, light.beam) / 2) * (Math.PI / 180));
/** Odległość punktu (względem soczewki) od osi snopu i odległość wzdłuż osi. */
function axial(light: SceneLight, q: V3): { t: number; off: number } {
  const t = dot(q, light.dir);
  return { t, off: Math.hypot(q[0] - light.dir[0] * t, q[1] - light.dir[1] * t, q[2] - light.dir[2] * t) };
}

/**
 * Czy snop `light` sięga kuli `ball` (kula przed soczewką, w stożku, nie za podłogą / ścianą). Snop, który cały mieści się w obrysie
 * kuli, kończy się na niej (`light.length` skracane).
 */
function mirrorHit(light: SceneLight, ball: MirrorBallSpot): boolean {
  const { t, off } = axial(light, sub(ball.center, light.origin));
  const spread = light.aperture + t * halfTan(light);
  if (t <= 0 || off > spread + ball.r || t - ball.r > light.length) return false;
  if (off + spread <= ball.r) light.length = Math.min(light.length, Math.max(0.05, t - Math.sqrt(ball.r ** 2 - off ** 2)));
  return true;
}

/** Odbicia światła `light` od kuli `ball` (najwyżej `count`, równo co któreś z oświetlonych lusterek). */
function mirrorReflections(light: SceneLight, ball: MirrorBallSpot, count: number, ceiling: number, walls: number[]): SceneLight[] {
  const R = MIRROR_REFLECTION;
  const tan = halfTan(light);
  // Lusterka zwrócone do głowy i w stożku jej światła; promień odbity r = d − 2 (d·n) n.
  const lit: { at: V3; dir: V3 }[] = [];
  for (const n of ball.normals) {
    const at = along(ball.center, n, ball.r);
    const q = sub(at, light.origin);
    const { t: tq, off } = axial(light, q);
    if (tq <= 0 || off > light.aperture + tq * tan) continue;
    const len = Math.hypot(q[0], q[1], q[2]);
    const d: V3 = [q[0] / len, q[1] / len, q[2] / len];
    const dn = dot(d, n);
    if (dn >= -1e-6) continue;
    lit.push({ at, dir: along(d, n, -2 * dn) });
  }
  const k = Math.min(count, lit.length);
  const toLight = sub(light.origin, ball.center);
  const away = Math.max(1e-9, Math.hypot(...toLight));
  const glintDir: V3 = [toLight[0] / away, toLight[1] / away, toLight[2] / away];
  const glint = along(ball.center, glintDir, ball.r);
  return Array.from({ length: k }, (_, i) => {
    const { at, dir } = lit[Math.floor(((i + 0.5) * lit.length) / k)];
    const l = Math.hypot(dir[0], dir[1], dir[2]);
    const unit: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
    return {
      itemId: ball.id, origin: at, dir: unit, color: light.color, level: light.level * R.level, beam: R.beam, aperture: R.aperture,
      cells: i === 0 ? [glint] : [], cellRadius: ball.r * R.glint, cellDir: glintDir, length: beamLength(at, unit, ceiling, walls), gobo: null,
    };
  });
}

/**
 * Światła urządzeń w scenie (kolejność elementów): położenie i kierunek z bryły urządzenia (`fixtureBeam`), obrót elementu
 * i wysokość montażu; snop do podłogi, sufitu albo ściany. Po nich odbicia od kul lustrzanych (u453, `MIRROR_REFLECTION`).
 */
export function sceneLights(
  items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, ceiling: number, walls: number[],
  live: SceneLiveCells | null = null,
): SceneLight[] {
  const out: SceneLight[] = [];
  // Światła głów ruchomych spot / beam (jedna soczewka) — tylko one odbijają się od kul lustrzanych (u453).
  const spots: SceneLight[] = [];
  for (const item of items) {
    if (item.kind !== 'fixture') continue;
    const entry = entryOf(item);
    const size = entry?.size_m ?? { w: 0.5, d: 0.5, h: 0.5 };
    const light = fixtureLight(item, entry);
    const type = String(item.params.type || 'moving_head');
    // Na statywie — jak stojące (u439: Portman P2 stojąca świeci z wysokości na podstawie, na statywie — bez niej); belka LED (u533)
    // pionowo — stojąca albo na statywie.
    const mount = fixtureMount(item.params);
    const beam = fixtureBeam(type, fixtureLook(entry), mount, size.w, size.d, size.h, light.aim, fixtureSpec(entry), matrixWallOf(item, entry));
    const t = (item.rotation * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const place = (p: V3): V3 => [item.x + p[0] * c - p[1] * s, item.y + p[0] * s + p[1] * c, item.z + p[2]];
    const turn = (v: V3): V3 => [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
    const dir = turn(beam.dir);
    const gobo = fixtureGobo(item, entry);
    const frame = gobo ? goboFrame(dir, gobo.angle) : null;
    const spot = fixtureKind(type) === 'moving_head' && fixtureLook(entry) === 'lens';
    // Na żywo (Mavinci LIVE): każda komórka lampy z własną barwą i jasnością; snop odcinka — z jego komórek.
    const px = live?.[item.id]?.px;
    const cellLooks = px?.length && beam.cells.length
      ? beam.cells.map((_, j) => {
        const cell = px[liveCellIndex(j, beam.cells.length, px.length, fixtureSpec(entry)?.portman === 'p1')];
        return { color: cell[1], level: cell[0] / 100 };
      })
      : null;
    const body = live?.[item.id]?.b;
    // Belka LED (u414) świeci z kilku odcinków wzdłuż belki — poświaty sekcji przy pierwszym.
    beam.origins.forEach((local, k) => {
      const origin = place(local);
      let color = light.color;
      let level = light.on ? light.level / 100 : 0;
      if (px?.length) {
        // odcinek k z O: piksele z jego części lampy (cała lampa — gdy jeden snop)
        const n = beam.origins.length;
        const from = Math.floor((k * px.length) / n);
        const to = Math.max(from + 1, Math.floor(((k + 1) * px.length) / n));
        const [l, c] = mixLiveCells(px.slice(from, to));
        color = c;
        level = l / 100;
      }
      const made: SceneLight = {
        itemId: item.id, origin, dir, color, level, beam: light.beam,
        aperture: beam.aperture, cells: k === 0 ? beam.cells.map(place) : [], cellRadius: beam.radius,
        length: beamLength(origin, dir, ceiling, walls), gobo: gobo && frame ? { ...gobo, ...frame } : null,
        ...(k === 0 && cellLooks ? { cellLooks } : {}),
        ...(body ? { glass: { color: body[1], level: body[0] / 100 } } : {}),
      };
      out.push(made);
      if (spot && made.level > 0) spots.push(made);
    });
  }
  const balls = spots.length ? items.filter((item) => item.kind === 'mirror_ball').map((item) => mirrorBallSpot(item, entryOf(item))) : [];
  if (!balls.length) return out;
  // Trafienia (głowa × kula; kule bliżej głowy najpierw — snop zatrzymany na bliższej nie sięga dalszej) dzielą `total` odbić
  // po równo.
  const R = MIRROR_REFLECTION;
  const hits = spots.flatMap((light) => balls
    .map((ball) => ({ ball, t: dot(sub(ball.center, light.origin), light.dir) }))
    .sort((a, b) => a.t - b.t)
    .filter(({ ball }) => mirrorHit(light, ball))
    .map(({ ball }) => ({ light, ball })));
  const per = Math.min(R.perHit, Math.max(R.minPerHit, Math.floor(R.total / Math.max(1, hits.length))));
  let left: number = R.total;
  for (const { light, ball } of hits) {
    if (left <= 0) break;
    const made = mirrorReflections(light, ball, Math.min(per, left), ceiling, walls);
    left -= made.length;
    out.push(...made);
  }
  return out;
}

/** Kolor `#rrggbb` → [r, g, b] 0–1. */
export function lightRgb(color: string): V3 {
  const v = HEX.test(color) ? color.slice(1) : LIGHT_DEFAULT_COLOR.slice(1);
  return [parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255];
}

/** Kolor świecącej soczewki: barwa światła rozjaśniona w środku (jasność 0 — ciemne szkło). */
export function glowColor(light: Pick<SceneLight, 'color' | 'level'>): string {
  const [r, g, b] = lightRgb(light.color);
  const k = Math.min(1, Math.max(0, light.level));
  const dark = [0.11, 0.12, 0.14];
  const lit = [r, g, b].map((v) => Math.min(1, v * 0.8 + 0.25));
  const mix = lit.map((v, i) => dark[i] + (v - dark[i]) * k);
  return `#${mix.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
}
