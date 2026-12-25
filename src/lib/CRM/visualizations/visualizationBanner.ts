/*
 * Plakat (u557, rodzaj `banner`): wydruk na tkaninie z tunelami u góry i u dołu na rurki Ø 35 mm (Alustage) — dekoracja tematyczna
 * (Disco, docelowo Gatsby i Hollywood), domyślnie 2 × 3 m (pliki Disco-1…5.pdf: 2000 × 3000 mm). Grafika na froncie jak na ekranie
 * (`params.image`, przeciągnięcie pliku na plakat). Mocowanie (`params.mount`):
 * - `stands` — statywy Gravity na końcach górnej rurki: płyta WB 431 B, sztyca TLS P 431 (1,43–2,40 m nad gniazdem), przedłużka 50 cm
 *   Ø 35 mm (karta „Przedłużka do sztycy dystansowej”) i obejma obrotowa 35 mm na jej wierzchu, która trzyma rurkę. Obejma: dwie
 *   obejmy plecami do siebie, szerokość 30 mm, rozstaw osi 64 mm (typowe wymiary, np. Doughty Atom 35 mm — bez karty w magazynie),
 *   więc sztyca stoi 64 mm za rurką;
 * - `hanging` — podwieszony: sam plakat z rurkami (np. na kratownicy), górna krawędź na wysokości elementu.
 * Rząd plakatów: sąsiednie dzielą statyw na styku — plakat bez statywu z jednej strony (`stand_left` / `stand_right` = false, patrząc
 * na front); na wspólnym statywie jedna obejma trzyma końce obu rurek (rurka ma szerokość plakatu).
 * Układ elementu: front w +x (tkanina od x = −grubość do 0), środek szerokości w y = 0 (patrząc na front lewa strona to −y), `z`
 * elementu — górna krawędź plakatu. Rurka w tunelu za tkaniną: oś `BANNER_TUBE_X` za frontem (obejma dochodzi do tyłu tkaniny),
 * dotyka górnej krawędzi tunelu; tunel z wycięciami 5 cm przy krawędziach (tam obejmy). Rurka dolna w dolnym tunelu obciąża plakat.
 * Plakat dłuższy niż wysokość zawieszenia leży dołem na podłodze (bryła do końca — pod podłogą). Siatki tuneli, rurek, obejm
 * i przedłużek — względem górnej krawędzi; płyta i sztyca statywu — `standMeshes` (jak statyw pod lampą, u416).
 * Te same liczby: `VisualizationBanner.swift` (Mac) i `mavinci_cad/banner.py` (wizualizator).
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneItem } from './visualizationScene';
import { GRAVITY, GRAVITY_PLATE_TOP, Pieces, STAND_POLES, cached, mm } from './visualizationStructures';

/** Wymiary [m] (opis na górze pliku). */
export const BANNER = {
  /** Format domyślny (szerokość × wysokość) i zakres formatu. */
  size: { width: 2, height: 3 },
  limits: { min: 0.5, max: 6 },
  /** Grubość tkaniny w bryle. */
  fabric: 0.001,
  /** Rurka Alustage Ø 35 mm. */
  tube: { r: 0.0175, sides: 16 },
  /** Wycięcie tunelu przy krawędzi (obejma). */
  cut: 0.05,
  /** Obejma obrotowa 35 mm: promień zewnętrzny, szerokość, rozstaw osi obejm, wysokość łącznika. */
  clamp: { r: 0.0235, w: 0.03, centres: 0.064, body: 0.024 },
  /** Przedłużka sztycy 50 cm Ø 35 mm (karta magazynu) z tuleją łączącą ze sztycą. */
  ext: { length: 0.5, r: 0.0175, sleeveR: 0.0215, sleeveH: 0.06 },
  /** Górna krawędź nowego plakatu: na statywach (najdłuższa sztyca, w dół do centymetra) i podwieszonego. */
  top: { stands: 2.91, hanging: 3.2 },
  /** Rząd plakatów w palecie (ile). */
  rows: [2, 3, 4, 5],
  colors: { front: '#e9e6df', back: '#d9d6cf', tube: '#c4c8cd', clamp: '#b9bcc2', ext: '#18191c' },
} as const;

export type BannerMount = 'stands' | 'hanging';
export type BannerSide = 'left' | 'right';
export const BANNER_MOUNTS: readonly { value: BannerMount; label: string }[] = [
  { value: 'stands', label: 'Na statywach Gravity' },
  { value: 'hanging', label: 'Podwieszony' },
];

export interface BannerSpec {
  width: number;
  height: number;
  mount: BannerMount;
  /** Statyw z lewej / z prawej (patrząc na front); `false` — wspólny z sąsiednim plakatem. */
  left: boolean;
  right: boolean;
}

/** Oś rurki za frontem: obejma (promień zewnętrzny) dochodzi do tyłu tkaniny. */
export const BANNER_TUBE_X = -(BANNER.fabric + BANNER.clamp.r);
/** Oś rurki górnej poniżej górnej krawędzi (rurka dotyka górnej krawędzi tunelu). */
export const BANNER_TUBE_DROP = BANNER.fabric + BANNER.tube.r;
/** Oś sztycy statywu za frontem: rozstaw osi obejmy obrotowej. */
export const BANNER_POLE_X = BANNER_TUBE_X - BANNER.clamp.centres;
/** Wierzch przedłużki poniżej górnej krawędzi (obejma sztycy równo z wierzchem przedłużki). */
export const BANNER_EXT_DROP = BANNER_TUBE_DROP - BANNER.clamp.w / 2;
/** Głębokość tunelu (tkanina wokół rurki) i wysokość tunelu. */
const POCKET_BACK = BANNER_TUBE_X - BANNER.tube.r - BANNER.fabric;
const POCKET_H = 2 * BANNER.fabric + 2 * BANNER.tube.r;

const size = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value)
  ? Math.min(BANNER.limits.max, Math.max(BANNER.limits.min, value)) : fallback);

/** Plakat z parametrów elementu (format, mocowanie, statywy). */
export function bannerOf(item: Pick<SceneItem, 'params'>): BannerSpec {
  const p = item.params;
  return {
    width: size(p.width, BANNER.size.width),
    height: size(p.height, BANNER.size.height),
    mount: p.mount === 'hanging' ? 'hanging' : 'stands',
    left: p.stand_left !== false,
    right: p.stand_right !== false,
  };
}

/** Mocowanie z wpisu palety (`stands`, `hanging`); `null` — rząd plakatów albo nieznany wpis. */
export const bannerPreset = (preset: string | null): BannerMount | null => (preset === 'stands' || preset === 'hanging' ? preset : null);
/** Liczba plakatów w rzędzie z wpisu palety (`row:3`); `null` — pojedynczy plakat. */
export function bannerRowPreset(preset: string | null): number | null {
  const n = preset?.startsWith('row:') ? Number(preset.slice(4)) : NaN;
  return Number.isInteger(n) && (BANNER.rows as readonly number[]).includes(n) ? n : null;
}

/** Statywy plakatu: strona (patrząc na front) i y osi sztycy w układzie elementu (na krawędzi plakatu). */
export function bannerStands(spec: BannerSpec): { side: BannerSide; y: number }[] {
  if (spec.mount !== 'stands') return [];
  const out: { side: BannerSide; y: number }[] = [];
  if (spec.left) out.push({ side: 'left', y: -spec.width / 2 });
  if (spec.right) out.push({ side: 'right', y: spec.width / 2 });
  return out;
}

/** Wierzch sztycy TLS P 431 (spód przedłużki) nad podłogą przy górnej krawędzi `top`. */
export const bannerPoleTop = (top: number) => top - BANNER_EXT_DROP - BANNER.ext.length;
/** Sztyca TLS P 431 nad gniazdem płyty [m] przy górnej krawędzi `top` i płycie na `base`. */
export const bannerPoleLength = (top: number, base = 0) => bannerPoleTop(top) - base - GRAVITY_PLATE_TOP;
/** Zakres górnej krawędzi na statywach (sztyca TLS P 431 od najkrótszej do najdłuższej), płyta na `base`. */
export function bannerStandRange(base = 0): { min: number; max: number } {
  const at = (length: number) => base + GRAVITY_PLATE_TOP + length + BANNER.ext.length + BANNER_EXT_DROP;
  return { min: at(STAND_POLES.tls.min), max: at(STAND_POLES.tls.max) };
}

/** Wysokość nad górną krawędzią (obejma wystaje 5 mm nad plakat). */
export const bannerTopExtra = (spec: BannerSpec) => (bannerStands(spec).length ? Math.max(0, BANNER.clamp.r - BANNER_TUBE_DROP) : 0);

/** Obrys na rzucie w układzie elementu: tkanina z tunelami, z płytami statywów (563 mm, oś sztycy w środku płyty). */
export function bannerFootprint(spec: BannerSpec): { x0: number; x1: number; y0: number; y1: number } {
  const stands = bannerStands(spec);
  const half = GRAVITY.plate / 2;
  return {
    x0: stands.length ? Math.min(POCKET_BACK, BANNER_POLE_X - half) : POCKET_BACK,
    x1: stands.length ? BANNER_POLE_X + half : 0,
    y0: -spec.width / 2 - (stands.some((s) => s.side === 'left') ? half : 0),
    y1: spec.width / 2 + (stands.some((s) => s.side === 'right') ? half : 0),
  };
}

/**
 * Siatki plakatu bez tkaniny frontu (ta jest bryłą z grafiką w `sceneItemSolids`) i bez płyt i sztyc statywów: tunele z rurkami u góry
 * i u dołu, na statywach — obejmy obrotowe i przedłużki. Układ elementu, z względem górnej krawędzi (0 — górna krawędź).
 */
export function bannerMeshes(spec: BannerSpec): MeyerMesh[] {
  const stands = bannerStands(spec);
  const id = `banner:${mm(spec.width)}:${mm(spec.height)}:${stands.map((s) => s.side[0]).join('') || 'none'}`;
  return cached(id, () => {
    const B = BANNER;
    const parts = new Pieces(`prop:${id}`);
    const w = spec.width / 2;
    const r = B.tube.r;
    const cut = Math.min(B.cut, w / 2);
    const pocket = parts.of(B.colors.back);
    const tube = parts.of(B.colors.tube);
    // Tunele (tkanina zawinięta za frontem, z wycięciami przy krawędziach) i rurki Ø 35 mm na całą szerokość: u góry i u dołu.
    const rows: [number, number, number][] = [
      [-POCKET_H, 0, -BANNER_TUBE_DROP],
      [-spec.height, -spec.height + POCKET_H, -spec.height + BANNER_TUBE_DROP],
    ];
    for (const [z0, z1, zt] of rows) {
      pocket.box(POCKET_BACK, -B.fabric, -w + cut, w - cut, z0, z1);
      tube.frustum([BANNER_TUBE_X, -w, zt], [BANNER_TUBE_X, w, zt], r, r, B.tube.sides);
    }
    const metal = parts.of(B.colors.clamp);
    const ext = parts.of(B.colors.ext);
    const C = B.clamp;
    const zt = -BANNER_TUBE_DROP;
    const extTop = -BANNER_EXT_DROP;
    const px = BANNER_POLE_X;
    const tx = BANNER_TUBE_X;
    for (const { y } of stands) {
      // Obejma rurki (oś wzdłuż y) i obejma sztycy (oś pionowa) plecami do siebie, łącznik między nimi.
      metal.frustum([tx, y - C.w / 2, zt], [tx, y + C.w / 2, zt], C.r, C.r, B.tube.sides, false);
      metal.annulus([tx, y - C.w / 2, zt], [0, -1, 0], r, C.r, B.tube.sides);
      metal.annulus([tx, y + C.w / 2, zt], [0, 1, 0], r, C.r, B.tube.sides);
      metal.frustum([px, y, zt - C.w / 2], [px, y, zt + C.w / 2], C.r, C.r, B.tube.sides, false);
      metal.annulus([px, y, zt - C.w / 2], [0, 0, -1], B.ext.r, C.r, B.tube.sides);
      metal.annulus([px, y, zt + C.w / 2], [0, 0, 1], B.ext.r, C.r, B.tube.sides);
      metal.box(px + C.r, tx - C.r, y - C.w / 2, y + C.w / 2, zt - C.body / 2, zt + C.body / 2);
      // Przedłużka 50 cm (wierzch równo z obejmą) i tuleja na styku ze sztycą TLS P 431.
      const extBottom = extTop - B.ext.length;
      ext.frustum([px, y, extBottom], [px, y, extTop], B.ext.r, B.ext.r, B.tube.sides);
      ext.frustum([px, y, extBottom - B.ext.sleeveH / 2], [px, y, extBottom + B.ext.sleeveH / 2], B.ext.sleeveR, B.ext.sleeveR, B.tube.sides);
    }
    return parts.done();
  });
}

const round = (v: number, digits = 3) => Math.round(v * 10 ** digits) / 10 ** digits;
const sameDirection = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180) < 1;

/**
 * Rząd plakatów (wpis palety „Rząd N plakatów”): N plakatów 2 × 3 m na statywach obok siebie, od lewej (patrząc na front), sąsiednie
 * dzielą statyw na styku (N + 1 statywów). Układ grupy jak biblioteka grup: x — od sceny, y — w lewo patrząc ze sceny, fronty w +x;
 * środek rzędu w 0,0.
 */
export function bannerRow(count: number): { items: SceneItem[]; groupNames: Record<string, string> } {
  const W = BANNER.size.width;
  const items: SceneItem[] = Array.from({ length: count }, (_, k): SceneItem => ({
    id: `banner-${k + 1}`, kind: 'banner', name: `Plakat ${k + 1}`, equipmentId: null,
    x: 0, y: round(-((count - 1) * W) / 2 + k * W, 4), z: BANNER.top.stands, rotation: 0, tilt: 0,
    params: k > 0 ? { mount: 'stands', stand_left: false } : { mount: 'stands' }, groups: ['banners'],
  }));
  return { items, groupNames: { banners: `Plakaty (${count})` } };
}

/**
 * Szybkie łączenie plakatów (u557): z dwóch jednostek para najbliższych plakatów o tym samym kierunku; plakat drugiej jednostki
 * dosuwa się krawędzią do pierwszego (fronty w jednej linii, górne krawędzie na tej samej wysokości), po stronie, po której stoi.
 * Oba na statywach — wspólny statyw na styku: przesuwany traci statyw od strony styku, nieruchomy ma tam statyw. `null` — brak pary.
 */
export function bannerLink(first: SceneItem[], second: SceneItem[]): {
  fixedId: string; id: string; dx: number; dy: number; dz: number; params: Record<string, Record<string, boolean | null>>; text: string;
} | null {
  let best: { fixed: SceneItem; moved: SceneItem; d: number } | null = null;
  for (const fixed of first) {
    if (fixed.kind !== 'banner') continue;
    for (const moved of second) {
      if (moved.kind !== 'banner' || !sameDirection(fixed.rotation, moved.rotation)) continue;
      const d = Math.hypot(moved.x - fixed.x, moved.y - fixed.y);
      if (!best || d < best.d - 1e-9) best = { fixed, moved, d };
    }
  }
  if (!best) return null;
  const { fixed, moved } = best;
  const F = bannerOf(fixed);
  const M = bannerOf(moved);
  const t = (fixed.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // Po prawej (patrząc na front, +y) albo po lewej nieruchomego — tam, gdzie stoi przesuwany.
  const right = -(moved.x - fixed.x) * s + (moved.y - fixed.y) * c >= 0;
  const ty = (right ? 1 : -1) * (F.width + M.width) / 2;
  const dx = round(fixed.x - ty * s - moved.x);
  const dy = round(fixed.y + ty * c - moved.y);
  const dz = round(fixed.z - moved.z);
  const params: Record<string, Record<string, boolean | null>> = {};
  const shared = F.mount === 'stands' && M.mount === 'stands';
  if (shared) {
    params[fixed.id] = { [right ? 'stand_right' : 'stand_left']: null };
    params[moved.id] = { [right ? 'stand_left' : 'stand_right']: false };
  }
  return {
    fixedId: fixed.id, id: moved.id, dx, dy, dz, params,
    text: `obok „${fixed.name}”${shared ? ', wspólny statyw na styku' : ''}`,
  };
}
