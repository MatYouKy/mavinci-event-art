/*
 * Spadająca gwiazda (u558, element scenografii `falling-star`): jeden dekor z trzech kart magazynu (z płyty 1 cm, złote):
 * - gwiazda złota pięcioramienna 125 × 125 cm — ramiona szersze niż w gwieździe foremnej (wierzchołki wewnętrzne na 0,425 promienia,
 *   jak na zdjęciu karty; foremna — 0,382), na froncie trzy frezowane rowki 6 mm równoległe do krawędzi (osie 4,2, 7,2 i 10,2 cm od
 *   krawędzi);
 * - ogon spadającej gwiazdy 121 × 139 cm — łuk od lewego końca dołu do ściętego końca u góry, wewnętrzna krawędź zawinięta do
 *   ostrego końca przy dole; obrys ze zdjęcia karty wypoziomowany po dolnej krawędzi, w prostokącie z karty (47 punktów, trójkąty
 *   przodu i tyłu niżej);
 * - dwie podstawy stabilizujące 60 × 11 cm z zaokrąglonymi narożnikami (r 2 cm), wsunięte w nacięcia u dołu ogona (14 i 61,6 cm od
 *   lewego końca) — stoją prostopadle do ogona, po 30 cm z przodu i z tyłu.
 * Ogon stoi na podłodze, gwiazda przykręcona środkiem na jego froncie, 12 cm pod środkiem ściętego końca na osi ogona — ścięty
 * koniec chowa się za gwiazdą. Całość 166,54 × 190,7 cm (od lewego końca ogona do prawego ramienia gwiazdy, od podłogi do szczytu).
 * Układ elementu jak w scenografii: front w +x (ogon — warstwa z tyłu, gwiazda przed nim), środek szerokości w y = 0, spód w z = 0;
 * `left` — ogon w lewo (jak na zdjęciu karty), `right` — odbity, ogon w prawo. Rowki 1 mm przed frontem gwiazdy, w kolorze płyty
 * przyciemnionym do 55 %.
 * Karty magazynu w parametrach (`star_id`, `tail_id`, `base_id` — gwiazda, ogon i dwie podstawy na liście sprzętu); gdy w magazynie
 * jest jedna pozycja na cały dekor (karta „Spadająca gwiazda” z tymi elementami w składzie) — `set_id`, liczona sama.
 * Te same liczby: `VisualizationFallingStar.swift` (Mac) i `mavinci_cad/falling_star.py` (wizualizator).
 */

import type { SceneCatalogItem, SceneItem } from './visualizationScene';

type P2 = [number, number];

/** Wymiary [m] (opis na górze pliku). */
export const FALLING_STAR = {
  /** Całość: szerokość i wysokość (szczyt gwiazdy: środek gwiazdy + jej wysokość nad środkiem). */
  w: 1.6654,
  h: 1.216 + 1.25 / (1 + Math.sin((54 * Math.PI) / 180)),
  /** Grubość płyt z kart (1 cm) i kolor płyt. */
  thickness: 0.01,
  color: '#ba9036',
  /** Rowki: kolor płyty × `shade`. */
  shade: 0.55,
  /**
   * Gwiazda: prostokąt z karty, wierzchołki wewnętrzne (część promienia), środek w układzie ogona (u od lewego końca dołu ogona,
   * v od dołu), osie rowków od krawędzi, szerokość rowka, rowki przed frontem.
   */
  star: { w: 1.25, h: 1.25, inner: 0.425, center: [1.0404, 1.216], grooves: [0.042, 0.072, 0.102], groove: 0.006, gap: 0.001 },
  /** Ogon: prostokąt z karty, obrys (u, v) przeciwnie do ruchu wskazówek zegara patrząc na front, trójkąty (indeksy obrysu). */
  tail: {
    w: 1.21,
    h: 1.39,
    points: [
      [0.9945, 1.3326], [0.9084, 1.2682], [0.8286, 1.2032], [0.7482, 1.1318], [0.6709, 1.0572], [0.5936, 0.9761], [0.5197, 0.892], [0.449, 0.805],
      [0.3817, 0.7154], [0.3154, 0.6198], [0.2528, 0.5218], [0.194, 0.4218], [0.1368, 0.316], [0.0838, 0.2084], [0.0369, 0.103], [0, 0],
      [1.051, 0], [1.051, 0.004], [1.0422, 0.015], [1.029, 0.0215], [0.9719, 0.033], [0.925, 0.0454], [0.8711, 0.0629], [0.822, 0.0823],
      [0.7602, 0.1137], [0.7331, 0.1323], [0.7112, 0.1511], [0.6857, 0.1784], [0.6636, 0.2087], [0.6455, 0.2413], [0.633, 0.2718], [0.6243, 0.3033],
      [0.6197, 0.3354], [0.6189, 0.3718], [0.6223, 0.4081], [0.6309, 0.4521], [0.6434, 0.495], [0.6607, 0.5404], [0.6831, 0.5884], [0.7087, 0.6348],
      [0.7413, 0.6869], [0.8184, 0.7934], [0.9039, 0.8935], [0.9971, 0.9866], [1.1003, 1.075], [1.21, 1.1608], [1.0793, 1.39],
    ],
    tris: [
      44, 45, 46, 44, 46, 0, 44, 0, 1, 43, 44, 1, 43, 1, 2, 42, 43, 2, 42, 2, 3, 42, 3, 4, 41, 42, 4, 41, 4, 5,
      40, 41, 5, 40, 5, 6, 40, 6, 7, 40, 7, 8, 40, 8, 9, 17, 18, 19, 40, 9, 10, 17, 19, 20, 40, 10, 11, 14, 15, 16,
      13, 14, 16, 12, 13, 16, 40, 11, 12, 16, 17, 20, 16, 20, 21, 39, 40, 12, 38, 39, 12, 37, 38, 12, 36, 37, 12, 35, 36, 12,
      34, 35, 12, 33, 34, 12, 32, 33, 12, 31, 32, 12, 30, 31, 12, 29, 30, 12, 28, 29, 12, 27, 28, 12, 26, 27, 12, 25, 26, 12,
      24, 25, 12, 23, 24, 12, 16, 21, 22, 22, 23, 12, 12, 16, 22,
    ],
  },
  /** Podstawy: osie nacięć w ogonie (u), długość, wysokość, promień narożników, odcinki łuku narożnika. */
  base: { at: [0.14, 0.616], length: 0.6, height: 0.11, radius: 0.02, segments: 4 },
} as const;

/** Element scenografii (`params.piece`). */
export const FALLING_STAR_PIECE = 'falling-star';

/** y w układzie elementu z u ogona (lewy koniec dołu ogona = 0): `left` — ogon w lewo, `right` — odbity. */
export function fallingStarY(side: 'left' | 'right', u: number): number {
  return side === 'left' ? u - FALLING_STAR.w / 2 : FALLING_STAR.w / 2 - u;
}

/** Obrys gwiazdy (y, z) przeciwnie do ruchu wskazówek zegara patrząc na front: od szczytu, co 36°. */
export function fallingStarStar(side: 'left' | 'right'): P2[] {
  const S = FALLING_STAR.star;
  const rx = S.w / (2 * Math.cos((18 * Math.PI) / 180));
  const ry = S.h / (1 + Math.sin((54 * Math.PI) / 180));
  const cy = fallingStarY(side, S.center[0]);
  const cz = S.center[1];
  const out: P2[] = [];
  for (let k = 0; k < 10; k++) {
    const a = ((90 + 36 * k) * Math.PI) / 180;
    const r = k % 2 === 0 ? 1 : S.inner;
    out.push([cy + rx * r * Math.cos(a), cz + ry * r * Math.sin(a)]);
  }
  return out;
}

/** Ogon: obrys (y, z) przeciwnie do ruchu wskazówek zegara patrząc na front i trójkąty przodu i tyłu. */
export function fallingStarTail(side: 'left' | 'right'): { ring: P2[]; tris: P2[][] } {
  const T = FALLING_STAR.tail;
  const pts = T.points.map(([u, v]): P2 => [fallingStarY(side, u), v]);
  const tris: P2[][] = [];
  for (let k = 0; k + 2 < T.tris.length; k += 3) tris.push([pts[T.tris[k]], pts[T.tris[k + 1]], pts[T.tris[k + 2]]]);
  return { ring: side === 'right' ? [...pts].reverse() : pts, tris };
}

/** Obrys przesunięty do środka o `d` (każda krawędź równolegle) — wielokąt przeciwnie do ruchu wskazówek zegara. */
export function fallingStarInset(ring: P2[], d: number): P2[] {
  const n = ring.length;
  const lines = ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const ey = b[0] - a[0];
    const ez = b[1] - a[1];
    const l = Math.hypot(ey, ez);
    return { p: [a[0] - (ez / l) * d, a[1] + (ey / l) * d] as P2, e: [ey, ez] as P2 };
  });
  return lines.map((cur, i) => {
    const prev = lines[(i + n - 1) % n];
    const cross = prev.e[0] * cur.e[1] - prev.e[1] * cur.e[0];
    const t = ((cur.p[0] - prev.p[0]) * cur.e[1] - (cur.p[1] - prev.p[1]) * cur.e[0]) / cross;
    return [prev.p[0] + t * prev.e[0], prev.p[1] + t * prev.e[1]];
  });
}

/** Rowki na froncie gwiazdy: czworokąty (y, z) między obrysami przesuniętymi o oś rowka ± połowę szerokości. */
export function fallingStarGrooves(side: 'left' | 'right'): P2[][] {
  const S = FALLING_STAR.star;
  const ring = fallingStarStar(side);
  const out: P2[][] = [];
  for (const axis of S.grooves) {
    const outer = fallingStarInset(ring, axis - S.groove / 2);
    const inner = fallingStarInset(ring, axis + S.groove / 2);
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      out.push([outer[i], outer[j], inner[j], inner[i]]);
    }
  }
  return out;
}

/** Podstawa w płaszczyźnie (x, z) — x od osi ogona: prostokąt z zaokrąglonymi narożnikami przeciwnie do ruchu wskazówek zegara. */
export function fallingStarBase(): P2[] {
  const B = FALLING_STAR.base;
  const hx = B.length / 2 - B.radius;
  const centres: P2[] = [[hx, B.radius], [hx, B.height - B.radius], [-hx, B.height - B.radius], [-hx, B.radius]];
  const out: P2[] = [];
  centres.forEach(([x, z], c) => {
    for (let k = 0; k <= B.segments; k++) {
      const a = ((-90 + 90 * c + (90 * k) / B.segments) * Math.PI) / 180;
      out.push([x + B.radius * Math.cos(a), z + B.radius * Math.sin(a)]);
    }
  });
  return out;
}

/** Kolor rowków: kolor płyty przyciemniony (`FALLING_STAR.shade`). */
export function fallingStarGrooveColor(color: string): string {
  const v = (k: number) => Math.floor(parseInt(color.slice(k, k + 2), 16) * FALLING_STAR.shade + 0.5).toString(16).padStart(2, '0');
  return `#${v(1)}${v(3)}${v(5)}`;
}

// MARK: Karty magazynu

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Karta dekoru: gwiazda, ogon, podstawa albo jedna pozycja na cały dekor (zestaw); `null` — inna karta. */
export type FallingStarCardKind = 'star' | 'tail' | 'base' | 'set';
export function fallingStarCardKind(card: { name: string; brand?: string | null; model?: string | null }): FallingStarCardKind | null {
  const text = `${card.brand ?? ''} ${card.model ?? ''} ${card.name}`;
  if (!/gwiazd/i.test(text)) return null;
  if (/podstaw/i.test(text)) return 'base';
  if (/ogo[nń]/i.test(text)) return 'tail';
  if (/spadaj/i.test(text)) return 'set';
  if (/pi[eę]cioramien/i.test(text)) return 'star';
  return null;
}
export type FallingStarCards = Partial<Record<FallingStarCardKind, SceneCatalogItem>>;
/** Szukanie kart w magazynie (jedno zapytanie). */
export const FALLING_STAR_SEARCH = 'gwiazd';
/** Karty dekoru z wyników szukania — pierwsza karta każdego rodzaju (po nazwie). */
export function fallingStarCardsOf(items: SceneCatalogItem[]): FallingStarCards {
  const out: FallingStarCards = {};
  for (const item of [...items].sort((a, b) => a.catalog.name.localeCompare(b.catalog.name, 'pl'))) {
    const kind = fallingStarCardKind(item.catalog);
    if (kind && !out[kind]) out[kind] = item;
  }
  return out;
}

export const FALLING_STAR_CARD_KEYS = ['star_id', 'tail_id', 'base_id', 'set_id'] as const;
const card = (item: SceneItem, key: (typeof FALLING_STAR_CARD_KEYS)[number]) => {
  const v = item.params[key];
  return typeof v === 'string' && UUID.test(v) ? v : null;
};
const isFallingStar = (item: SceneItem) => item.kind === 'scenery' && item.params.piece === FALLING_STAR_PIECE;

/** Karty do listy sprzętu: cały dekor (`set_id`) albo gwiazda, ogon i dwie podstawy. */
export function fallingStarWarehouse(item: SceneItem): string[] {
  if (!isFallingStar(item)) return [];
  const set = card(item, 'set_id');
  if (set) return [set];
  const base = card(item, 'base_id');
  return [card(item, 'star_id'), card(item, 'tail_id'), base, base].filter((v): v is string => !!v);
}

/** Wszystkie karty dekoru w parametrach (do katalogu sceny). */
export const fallingStarCardIds = (item: SceneItem): string[] => (isFallingStar(item)
  ? FALLING_STAR_CARD_KEYS.map((key) => card(item, key)).filter((v): v is string => !!v) : []);

/** Karty z magazynu, których jeszcze nie ma w parametrach: zestaw (jest — sam) albo gwiazda, ogon i podstawa. */
export function fallingStarCardPatch(params: SceneItem['params'], cards: FallingStarCards | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cards) return out;
  if (cards.set) {
    if (typeof params.set_id !== 'string') out.set_id = cards.set.equipmentId;
    return out;
  }
  const found: [string, SceneCatalogItem | undefined][] = [['star_id', cards.star], ['tail_id', cards.tail], ['base_id', cards.base]];
  for (const [key, entry] of found) if (entry && typeof params[key] !== 'string') out[key] = entry.equipmentId;
  return out;
}
