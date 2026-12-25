/*
 * Bawiący się goście (u559, rodzaj `dancers`): symulacja parkietu dla zadeklarowanej liczby osób — żeby ocenić, jak grupa rozłoży się
 * na pozostawionym parkiecie. Element to prostokąt parkietu (`length` wzdłuż kierunku elementu × `width` w poprzek, środek w x, y
 * elementu); na nim `count` osób: część w parach (kobieta z mężczyzną: trzymanie taneczne albo wolny taniec), część w rozproszonych
 * grupach po 3–6 osób (w kółku, przodem do środka), reszta solo w miejscu. Udziały z ustawień (`pairs`, `groups`, kobiety — `women`).
 * Wzrost: kobiety średnio 168 cm, mężczyźni 182 cm, odchylenie 4 cm (rozkład z sumy 12 losowań), najwyżej ±10 cm — pojedynczy
 * mężczyźni ok. 190 cm; zaokrąglony do centymetra. Kobiety w sukienkach (70 %) albo w spodniach, kolory ubrań z palety.
 * Układ: losowanie deterministyczne (mulberry32 z `seed` — „Ułóż inaczej” zmienia ziarno), najpierw skład i wygląd osób, potem
 * rozstawienie: każda jednostka (osoba, para, grupa) to koło — ciało (22 cm od osi osoby) i przestrzeń osobista (do 25 cm więcej;
 * grupa w ścisku zacieśnia koło: 10 → 7,5 cm na osobę, najmniej 40 → 30 cm); przestrzeń dobrana z gęstości (suma kół do połowy
 * parkietu), kolejne jednostki w losowych miejscach bez nachodzenia, a gdy przez 60 prób nie ma miejsca — przestrzeń maleje
 * o 2,5 cm; bez miejsca przy samych ciałach (180 prób) — osoby poza parkietem (`overflow`).
 * Postacie — `dancerMeshes` z `visualizationPeople.ts` (siatka 178 cm w skali wzrostu, ubranie w kolorze osoby).
 * Ten sam układ liczy Mac (`VisualizationDancers.swift`, te same działania w tej samej kolejności); wizualizator (cad-service,
 * `mavinci_cad/dancers.py`) dostaje gotową listę osób z CRM (`cadScene`).
 */

import type { SceneItem } from './visualizationScene';
import { DANCER_OUTFIT, PEOPLE, SOLO_POSES, dancerMeshes, type DancePose, type PersonBody } from './visualizationPeople';

/** Liczby (opis na górze pliku). */
export const DANCERS = {
  count: { min: 1, max: 600, default: 40 },
  /** Bok parkietu [m]. */
  size: { min: 1, max: 40, default: 6 },
  /** Domyślne udziały: kobiety, osoby w parach, osoby w grupach (reszta solo). */
  share: { women: 0.5, pairs: 0.4, groups: 0.35 },
  height: { female: 1.68, male: 1.82, sd: 0.04, spread: 0.1 },
  /** Udział kobiet w sukienkach. */
  dress: 0.7,
  /** Odległość partnerów: trzymanie taneczne, wolny taniec [m]. */
  pair: { closed: 0.38, slow: 0.32 },
  /** Promień ciała osoby i pełna przestrzeń osobista [m]. */
  body: 0.22,
  space: 0.25,
  /** Grupa: od 3 do 6 osób w kole o promieniu 10 cm na osobę (najmniej 40 cm), w ścisku 7,5 cm (najmniej 30 cm). */
  group: { min: 3, max: 6, step: 0.1, radius: 0.4, tightStep: 0.075, tightRadius: 0.3 },
  /** Próby miejsca na jednostkę przy danej przestrzeni (przy samych ciałach — trzy razy więcej); część parkietu, którą mogą zająć koła. */
  tries: 60,
  packing: 0.5,
  /** Odchylenie kierunku osoby w grupie od środka koła (±15°). */
  jitter: 30,
  /** Ziarno losowania. */
  seed: { min: 1, max: 999999 },
  /** Obrys parkietu na podłodze. */
  border: { width: 0.03, height: 0.006, color: '#d3bb73' },
  /** Wierzch płyty parkietu (rodzaj `dance_floor`, jak `DANCE_FLOOR_TOP_M` w `visualizationSolids.ts`) — tam stają goście. */
  floorTop: 0.02,
  outfits: {
    male: ['#f2f2ee', '#9fb8d6', '#1d1d21', '#2f3a5a', '#6b1f2b', '#8a8f96'],
    female: ['#b3202a', '#141418', '#1f2f5c', '#1f5c4a', '#c9a24a', '#e8b4b8', '#f2f2ee', '#5b2a6e'],
  },
} as const;

export interface DancersSpec {
  count: number;
  length: number;
  width: number;
  women: number;
  pairs: number;
  groups: number;
  seed: number;
}

/** Osoba na parkiecie w układzie elementu: miejsce, kierunek przodu [°], wzrost, postać, postawa, sukienka, kolor ubrania. */
export interface Dancer {
  x: number;
  y: number;
  yaw: number;
  height: number;
  body: PersonBody;
  pose: DancePose;
  dress: boolean;
  color: string;
}

export interface DancersLayout {
  people: Dancer[];
  /** Osoby, dla których zabrakło miejsca. */
  overflow: number;
  /** Przestrzeń osobista na końcu (1 — pełna, 0 — same ciała). */
  comfort: number;
  women: number;
  men: number;
  pairs: number;
  groups: number;
  groupPeople: number;
  solo: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const numberOr = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Parkiet z parametrów (w granicach; grupy najwyżej do reszty po parach). */
export function dancersOf(item: Pick<SceneItem, 'params'>): DancersSpec {
  const p = item.params;
  const D = DANCERS;
  const pairs = clamp(numberOr(p.pairs, D.share.pairs), 0, 1);
  return {
    count: Math.round(clamp(numberOr(p.count, D.count.default), D.count.min, D.count.max)),
    length: clamp(numberOr(p.length, D.size.default), D.size.min, D.size.max),
    width: clamp(numberOr(p.width, D.size.default), D.size.min, D.size.max),
    women: clamp(numberOr(p.women, D.share.women), 0, 1),
    pairs,
    groups: Math.min(1 - pairs, clamp(numberOr(p.groups, D.share.groups), 0, 1)),
    seed: Math.round(clamp(numberOr(p.seed, D.seed.min), D.seed.min, D.seed.max)),
  };
}

/** Liczby losowe 0–1 (mulberry32): te same działania na 32 bitach co na Macu. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Osoba jednostki: przesunięcie od środka (grupa — kąt na kole, `dx`, `dy` przy rozstawieniu), kierunek względem kąta. */
interface Member { body: PersonBody; height: number; color: string; dress: boolean; pose: DancePose; dx: number; dy: number; yaw: number; angle: number }
/** Jednostka: osoby, promień ciała (para, osoba) albo koło grupy w pełnej przestrzeni i w ścisku (`circle`). */
interface Unit { members: Member[]; reach: number; circle: [number, number] | null }

const layouts = new Map<string, DancersLayout>();

/** Układ osób na parkiecie (opis na górze pliku); ostatnie układy w pamięci. */
export function dancersLayout(spec: DancersSpec): DancersLayout {
  const key = `${spec.count}:${spec.length}:${spec.width}:${spec.women}:${spec.pairs}:${spec.groups}:${spec.seed}`;
  const known = layouts.get(key);
  if (known) return known;
  const D = DANCERS;
  const r = random(spec.seed);
  const n = spec.count;
  const women = Math.min(n, Math.floor(n * spec.women + 0.5));
  const men = n - women;
  const pairs = Math.min(women, men, Math.floor((n * spec.pairs) / 2 + 0.5));
  let groupLeft = Math.min(n - 2 * pairs, Math.floor(n * spec.groups + 0.5));
  // Osoby spoza par w losowej kolejności (Fisher–Yates).
  const pool: PersonBody[] = [];
  for (let i = 0; i < women - pairs; i++) pool.push('female');
  for (let i = 0; i < men - pairs; i++) pool.push('male');
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    const swap = pool[i];
    pool[i] = pool[j];
    pool[j] = swap;
  }
  // Grupy po 3–6 osób (bez reszty 1–2 osób), pary, solo.
  const kinds: ('group' | 'pair' | 'solo')[] = [];
  const bodies: PersonBody[][] = [];
  let k = 0;
  let groupPeople = 0;
  while (groupLeft >= D.group.min) {
    let size = Math.min(D.group.min + Math.floor(r() * (D.group.max - D.group.min + 1)), groupLeft);
    const rest = groupLeft - size;
    if (rest > 0 && rest < D.group.min) size = size + rest <= D.group.max ? size + rest : size - (D.group.min - rest);
    kinds.push('group');
    bodies.push(pool.slice(k, k + size));
    k += size;
    groupLeft -= size;
    groupPeople += size;
  }
  const groups = kinds.length;
  for (let i = 0; i < pairs; i++) {
    kinds.push('pair');
    bodies.push(['male', 'female']);
  }
  for (; k < pool.length; k++) {
    kinds.push('solo');
    bodies.push([pool[k]]);
  }
  // Wygląd osób: wzrost, kolor ubrania, sukienka (kobiety), postawa — w kolejności jednostek.
  const height = (body: PersonBody) => {
    let z = -6;
    for (let i = 0; i < 12; i++) z += r();
    const H = D.height;
    const h = (body === 'female' ? H.female : H.male) + clamp(z * H.sd, -H.spread, H.spread);
    return Math.floor(h * 100 + 0.5) / 100;
  };
  const outfit = (body: PersonBody) => {
    const list = D.outfits[body];
    return list[Math.floor(r() * list.length)];
  };
  const dressed = (body: PersonBody) => body === 'female' && r() < D.dress;
  const units: Unit[] = [];
  for (let u = 0; u < kinds.length; u++) {
    const list = bodies[u];
    if (kinds[u] === 'group') {
      const count = list.length;
      const start = r() * 360;
      const members: Member[] = [];
      for (let i = 0; i < count; i++) {
        const body = list[i];
        const h = height(body);
        const color = outfit(body);
        const dress = dressed(body);
        const pose = SOLO_POSES[Math.floor(r() * SOLO_POSES.length)];
        const jitter = (r() - 0.5) * D.jitter;
        const a = start + (360 * i) / count;
        members.push({ body, height: h, color, dress, pose, dx: 0, dy: 0, yaw: a + 180 + jitter, angle: a });
      }
      const G = D.group;
      units.push({ members, reach: 0, circle: [Math.max(G.radius, G.step * count), Math.max(G.tightRadius, G.tightStep * count)] });
    } else if (kinds[u] === 'pair') {
      const angle = r() * 360;
      const slow = r() < 0.5;
      const half = (slow ? D.pair.slow : D.pair.closed) / 2;
      const hm = height('male');
      const cm = outfit('male');
      const hw = height('female');
      const cw = outfit('female');
      const dw = dressed('female');
      const rad = (angle * Math.PI) / 180;
      const ux = Math.cos(rad);
      const uy = Math.sin(rad);
      units.push({
        members: [
          { body: 'male', height: hm, color: cm, dress: false, pose: slow ? 'slow_man' : 'closed_man', dx: -half * ux, dy: -half * uy, yaw: angle, angle: 0 },
          { body: 'female', height: hw, color: cw, dress: dw, pose: slow ? 'slow_woman' : 'closed_woman', dx: half * ux, dy: half * uy, yaw: angle + 180, angle: 0 },
        ],
        reach: half + D.body,
        circle: null,
      });
    } else {
      const yaw = r() * 360;
      const body = list[0];
      const h = height(body);
      const color = outfit(body);
      const dress = dressed(body);
      const pose = SOLO_POSES[Math.floor(r() * SOLO_POSES.length)];
      units.push({ members: [{ body, height: h, color, dress, pose, dx: 0, dy: 0, yaw, angle: 0 }], reach: D.body, circle: null });
    }
  }
  // Promień ciała jednostki przy poziomie przestrzeni (0–10): grupa — koło od ścisku do pełnej przestrzeni.
  const reach = (unit: Unit, lvl: number) => (unit.circle ? unit.circle[1] + ((unit.circle[0] - unit.circle[1]) * lvl) / 10 + D.body : unit.reach);
  // Przestrzeń osobista z gęstości: największa (krok 2,5 cm), przy której koła zajmują najwyżej `packing` parkietu.
  const step = D.space / 10;
  const area = spec.length * spec.width;
  let level = 10;
  for (; level > 0; level--) {
    let need = 0;
    for (const unit of units) {
      const q = reach(unit, level) + step * level;
      need += Math.PI * q * q;
    }
    if (need <= D.packing * area) break;
  }
  // Rozstawienie: losowe miejsca bez nachodzenia kół; brak miejsca przez `tries` prób — mniejsza przestrzeń.
  const placed: { x: number; y: number; reach: number }[] = [];
  const people: Dancer[] = [];
  let overflow = 0;
  for (const unit of units) {
    let found = false;
    let fx = 0;
    let fy = 0;
    let own = 0;
    for (;;) {
      own = reach(unit, level);
      const hx = Math.max(0, spec.length / 2 - own);
      const hy = Math.max(0, spec.width / 2 - own);
      const extra = 2 * step * level;
      const tries = level === 0 ? 3 * D.tries : D.tries;
      for (let t = 0; t < tries && !found; t++) {
        const x = (r() * 2 - 1) * hx;
        const y = (r() * 2 - 1) * hy;
        let free = true;
        for (const p of placed) {
          const dx = x - p.x;
          const dy = y - p.y;
          const m = own + p.reach + extra;
          if (dx * dx + dy * dy < m * m) {
            free = false;
            break;
          }
        }
        if (free) {
          found = true;
          fx = x;
          fy = y;
        }
      }
      if (found || level === 0) break;
      level--;
    }
    if (!found) {
      overflow += unit.members.length;
      continue;
    }
    placed.push({ x: fx, y: fy, reach: own });
    const radius = own - D.body;
    for (const m of unit.members) {
      const rad = (m.angle * Math.PI) / 180;
      const dx = unit.circle ? radius * Math.cos(rad) : m.dx;
      const dy = unit.circle ? radius * Math.sin(rad) : m.dy;
      people.push({
        x: fx + dx, y: fy + dy, yaw: ((m.yaw % 360) + 360) % 360, height: m.height, body: m.body, pose: m.pose, dress: m.dress, color: m.color,
      });
    }
  }
  const out: DancersLayout = {
    people, overflow, comfort: level / 10, women, men, pairs, groups, groupPeople, solo: n - 2 * pairs - groupPeople,
  };
  if (layouts.size > 32) layouts.clear();
  layouts.set(key, out);
  return out;
}

/** Obrys na rzucie w układzie elementu: parkiet. */
export function dancersFootprint(spec: DancersSpec): { x0: number; x1: number; y0: number; y1: number } {
  return { x0: -spec.length / 2, x1: spec.length / 2, y0: -spec.width / 2, y1: spec.width / 2 };
}

/** Najwyższy punkt osób nad spodem (ręce w górze) [m]; pusty parkiet — obrys. */
export function dancersTop(spec: DancersSpec): number {
  let top: number = DANCERS.border.height;
  for (const p of dancersLayout(spec).people) {
    const meshTop = dancerMeshes(p.pose, p.body, p.dress).reduce((v, m) => Math.max(v, m.max[2]), 0);
    top = Math.max(top, (meshTop * p.height) / PEOPLE.base);
  }
  return top;
}

/** Kolor części siatki osoby: ubranie — kolor osoby, reszta (skóra, włosy, spodnie, buty) — z siatki. */
export const dancerPartColor = (meshColor: string, dancer: Dancer) => (meshColor === DANCER_OUTFIT ? dancer.color : meshColor);

/**
 * Parkiet pod punktem (rodzaj `dance_floor`, prostokąt od krawędzi `x` na długość `length`, w poprzek `width`): środek, kierunek,
 * wymiary i wysokość stóp (wierzch płyty) dla bawiących się gości — „Na cały parkiet”; `null` — punkt poza parkietami.
 */
export function danceFloorFit(items: SceneItem[], x: number, y: number): { x: number; y: number; z: number; rotation: number; length: number; width: number } | null {
  for (const floor of items) {
    if (floor.kind !== 'dance_floor') continue;
    const length = numberOr(floor.params.length, 6);
    const width = numberOr(floor.params.width, 6);
    const t = (floor.rotation * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const lx = (x - floor.x) * c + (y - floor.y) * s;
    const ly = -(x - floor.x) * s + (y - floor.y) * c;
    if (lx < -1e-9 || lx > length + 1e-9 || Math.abs(ly) > width / 2 + 1e-9) continue;
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      x: r(floor.x + (length / 2) * c), y: r(floor.y + (length / 2) * s), z: r(floor.z + DANCERS.floorTop), rotation: floor.rotation,
      length: r(clamp(length, DANCERS.size.min, DANCERS.size.max)), width: r(clamp(width, DANCERS.size.min, DANCERS.size.max)),
    };
  }
  return null;
}

/** Lista osób dla wizualizatora (cad-service): x, y [mm dokładności], kierunek [0,1°], wzrost, m / f, postawa, sukienka, kolor. */
export function dancersCad(spec: DancersSpec): [number, number, number, number, string, DancePose, number, string][] {
  const r = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  return dancersLayout(spec).people.map((p) => [
    r(p.x, 3), r(p.y, 3), r(p.yaw, 1) % 360, p.height, p.body === 'female' ? 'f' : 'm', p.pose, p.dress ? 1 : 0, p.color,
  ]);
}
