/*
 * Postacie na scenie (u472, rodzaj `person`): DJ (słuchawki przy uchu, ręka na sprzęcie), wokalista (mikrofon przy ustach),
 * gitarzysta (gitara elektryczna), basista (gitara basowa), perkusista (na stołku za zestawem perkusyjnym) i klawiszowiec (klawiatura
 * 88 klawiszy na statywie X). Postać przodem w +x (do widowni, jak scena), stopy na z = 0, środek w (0, 0); bryły z elipsoid i stożków
 * ściętych w proporcjach człowieka 178 cm (głowa ok. 1/8 wzrostu, ramiona 37 cm, biodra na 93 cm) — wzrost z ustawień skaluje
 * postać razem z instrumentem. Instrumenty w typowych wymiarach: gitara 99 cm (korpus 45 × 32 × 4,5 cm, menzura 65 cm), bas 120 cm
 * (menzura 86 cm), perkusja — centrala 22″, werbel 14″, tomy 12″ i 13″, kocioł 16″, hi-hat 14″, crash 16″, ride 20″; klawiatura
 * 132 × 32 cm, klawisze na 1 m. Kolor ubrania (`color`) i instrumentu (`accent`: korpus gitary / basu, kotły perkusji) z ustawień.
 * Od u476 postać kobiety (`body: 'female'`, domyślnie 168 cm): węższe ramiona, talia i szersze biodra, długie włosy; wokalistka
 * w sukience do kolan (nogi w kolorze skóry, mniejsze buty), pozostałe role — w spodniach.
 * Od u559 postacie tańczące (`dancerMeshes`, bawiący się goście na parkiecie): bez instrumentów, postawy taneczne `DANCE_POSES` —
 * solo (ręce w górze, pięść w górze, klaskanie, kołysanie, „disco point”, krok z wymachem rąk) i w parze (trzymanie taneczne, wolny
 * taniec — on z dłońmi na talii, ona z dłońmi na jego ramionach); kobieta w sukience albo w spodniach. Siatka w skali postaci 178 cm
 * (wzrost — skala całej postaci), ubranie (koszula, bluzka, sukienka) w kolorze `DANCER_OUTFIT` — podmieniany na kolor osoby.
 * Te same liczby: `mavinci_cad/people.py` w wizualizatorze i `VisualizationPeople.swift` na Macu.
 */

import type { MeyerMesh } from './visualizationMeyer';
import type { SceneItem } from './visualizationScene';
import { Pieces, cached, mm, type Piece } from './visualizationStructures';

type V3 = [number, number, number];

export type PersonRole = 'dj' | 'vocalist' | 'guitarist' | 'bassist' | 'drummer' | 'keyboardist';
export type PersonBody = 'male' | 'female';

export const PERSON_ROLES: readonly { value: PersonRole; label: string }[] = [
  { value: 'dj', label: 'DJ' },
  { value: 'vocalist', label: 'Wokalista' },
  { value: 'guitarist', label: 'Gitarzysta' },
  { value: 'bassist', label: 'Basista' },
  { value: 'drummer', label: 'Perkusista' },
  { value: 'keyboardist', label: 'Klawiszowiec' },
];
/** Role kobiet (u476). */
export const PERSON_ROLES_FEMALE: Record<PersonRole, string> = {
  dj: 'DJ-ka', vocalist: 'Wokalistka', guitarist: 'Gitarzystka', bassist: 'Basistka', drummer: 'Perkusistka', keyboardist: 'Klawiszowczyni',
};
export const PERSON_BODIES: readonly { value: PersonBody; label: string }[] = [
  { value: 'male', label: 'Mężczyzna' },
  { value: 'female', label: 'Kobieta' },
];
/** Nazwa roli dla postaci (u476). */
export const personRoleLabel = (role: PersonRole, body: PersonBody) =>
  body === 'female' ? PERSON_ROLES_FEMALE[role] : PERSON_ROLES.find((r) => r.value === role)?.label ?? 'Postać';

/** Wzrost (zakres w ustawieniach) i kolory postaci i instrumentów. */
export const PEOPLE = {
  height: { min: 1.5, max: 2.0, default: 1.78, female: 1.68 },
  base: 1.78,
  skin: '#d1a684', hair: '#2b2119', hairFemale: '#4a2f1d', pants: '#2c3440', shoes: '#141414',
  shirt: { dj: '#1d1d21', vocalist: '#7a1f2b', guitarist: '#2f3a4a', bassist: '#3b3b3b', drummer: '#1d1d21', keyboardist: '#e6e3dc' },
  accent: { dj: '#1d1d21', vocalist: '#1d1d21', guitarist: '#8b1e1e', bassist: '#1c3f6e', drummer: '#7a1f2b', keyboardist: '#1a1a1c' },
  maple: '#c9a46b', rosewood: '#3a2418', guard: '#efede6', chrome: '#c8ccd0', black: '#121214', head: '#efeee9', bronze: '#c9a24a',
  white: '#f2f2ee', stick: '#d8b98a', grille: '#a9adb3',
} as const;

export interface PersonSpec { role: PersonRole; body: PersonBody; height: number; color: string; accent: string }

const HEX = /^#[0-9a-f]{6}$/i;
const isRole = (v: unknown): v is PersonRole => PERSON_ROLES.some((r) => r.value === v);

/** Postać z parametrów elementu (rola, wzrost w granicach, kolory — domyślne dla roli). */
export function personOf(item: Pick<SceneItem, 'params'>): PersonSpec {
  const p = item.params;
  const role: PersonRole = isRole(p.role) ? p.role : 'vocalist';
  const body: PersonBody = p.body === 'female' ? 'female' : 'male';
  const H = PEOPLE.height;
  const height = typeof p.height === 'number' && Number.isFinite(p.height) ? Math.min(H.max, Math.max(H.min, p.height))
    : body === 'female' ? H.female : H.default;
  const color = typeof p.color === 'string' && HEX.test(p.color) ? p.color.toLowerCase() : PEOPLE.shirt[role];
  const accent = typeof p.accent === 'string' && HEX.test(p.accent) ? p.accent.toLowerCase() : PEOPLE.accent[role];
  return { role, body, height, color, accent };
}

/** Czy rola ma instrument w kolorze `accent` (gitara, bas, perkusja). */
export const personHasAccent = (role: PersonRole) => role === 'guitarist' || role === 'bassist' || role === 'drummer';

// MARK: Bryły

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-12 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
};

/** Elipsoida o osiach x, y, z: pierścienie od dołu do góry, normalne z gradientu; bieguny bez zdegenerowanych trójkątów. */
function ellipsoid(piece: Piece, c: V3, r: V3, rings = 10, sides = 16) {
  const pt = (i: number, j: number): V3 => {
    const th = -Math.PI / 2 + (Math.PI * i) / rings;
    const ph = (2 * Math.PI * j) / sides;
    return [c[0] + r[0] * Math.cos(th) * Math.cos(ph), c[1] + r[1] * Math.cos(th) * Math.sin(ph), c[2] + r[2] * Math.sin(th)];
  };
  const nr = (p: V3): V3 => unit([(p[0] - c[0]) / (r[0] * r[0]), (p[1] - c[1]) / (r[1] * r[1]), (p[2] - c[2]) / (r[2] * r[2])]);
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const a = pt(i, j);
      const b = pt(i, j + 1);
      const e = pt(i + 1, j + 1);
      const d = pt(i + 1, j);
      if (i > 0) piece.tri(a, b, e, nr(a), nr(b), nr(e));
      if (i < rings - 1) piece.tri(a, e, d, nr(a), nr(e), nr(d));
    }
  }
}

const ball = (piece: Piece, c: V3, r: number) => ellipsoid(piece, c, [r, r, r], 6, 12);

/**
 * Bryła z pierścieni eliptycznych (x, y, z środka, półosie w x i y) od dołu do góry: normalne z obwodu i nachylenia boku,
 * dno i wierzch płaskie (`caps`).
 */
function loft(piece: Piece, rings: [number, number, number, number, number][], sides = 18, caps = true) {
  const pt = (i: number, j: number): V3 => {
    const [x, y, z, rx, ry] = rings[i];
    const ph = (2 * Math.PI * j) / sides;
    return [x + rx * Math.cos(ph), y + ry * Math.sin(ph), z];
  };
  const nr = (i: number, j: number): V3 => {
    const [, , , rx, ry] = rings[i];
    const ph = (2 * Math.PI * j) / sides;
    const t1: V3 = [-rx * Math.sin(ph), ry * Math.cos(ph), 0];
    const t2 = sub(pt(Math.min(rings.length - 1, i + 1), j), pt(Math.max(0, i - 1), j));
    return unit([t1[1] * t2[2] - t1[2] * t2[1], t1[2] * t2[0] - t1[0] * t2[2], t1[0] * t2[1] - t1[1] * t2[0]]);
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < sides; j++) {
      piece.tri(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), nr(i, j), nr(i, j + 1), nr(i + 1, j + 1));
      piece.tri(pt(i, j), pt(i + 1, j + 1), pt(i + 1, j), nr(i, j), nr(i + 1, j + 1), nr(i + 1, j));
    }
  }
  if (!caps) return;
  const ring = (i: number) => Array.from({ length: sides }, (_, j) => pt(i, j));
  piece.flat(ring(0), [0, 0, -1]);
  piece.flat(ring(rings.length - 1), [0, 0, 1]);
}

/** Tułów stojącej postaci 178 cm: miednica w spodniach i tors w koszulce (z, przesunięcie w przód, półosie x i y). */
const PELVIS: [number, number, number, number][] = [[0.84, 0, 0.095, 0.14], [0.9, 0, 0.11, 0.165], [0.97, 0, 0.11, 0.165], [1.03, 0, 0.105, 0.155]];
const TORSO: [number, number, number, number][] = [
  [1.0, 0, 0.112, 0.162], [1.1, 0, 0.105, 0.152], [1.2, 0.005, 0.112, 0.163], [1.3, 0.012, 0.125, 0.182], [1.38, 0.01, 0.122, 0.19],
  [1.44, 0, 0.105, 0.185], [1.48, 0, 0.08, 0.15], [1.5, 0, 0.05, 0.07],
];
/** Kobieta (u476, w skali postaci 178 cm): szersze biodra, wąska talia, biust, węższe ramiona. */
const PELVIS_F: [number, number, number, number][] = [[0.84, 0, 0.1, 0.15], [0.9, 0, 0.115, 0.18], [0.97, 0, 0.11, 0.175], [1.03, 0, 0.1, 0.16]];
const TORSO_F: [number, number, number, number][] = [
  [1.0, 0, 0.105, 0.165], [1.1, 0, 0.092, 0.132], [1.2, 0.008, 0.1, 0.142], [1.28, 0.03, 0.13, 0.158], [1.35, 0.025, 0.12, 0.165],
  [1.42, 0, 0.1, 0.165], [1.47, 0, 0.075, 0.13], [1.5, 0, 0.045, 0.06],
];
/** Spódnica sukienki do kolan (od talii w dół, rozszerzana). */
const SKIRT: [number, number, number, number][] = [[1.0, 0, 0.108, 0.162], [0.9, 0, 0.125, 0.185], [0.75, 0, 0.15, 0.215], [0.58, 0, 0.175, 0.24], [0.5, 0, 0.18, 0.245]];
/** Ramiona kobiety: o 2 cm bliżej środka. */
const SHOULDER_IN = 0.02;

/** Kończyna: odcinki stożków ściętych przez punkty, kule w stawach. */
function limb(piece: Piece, pts: V3[], radii: number[]) {
  for (let k = 0; k + 1 < pts.length; k++) piece.frustum(pts[k], pts[k + 1], radii[k], radii[k + 1], 12, false);
}

interface Arm { shoulder: V3; elbow: V3; wrist: V3; tip: V3 }
interface Leg { hip: V3; knee: V3; ankle: V3 }
/** Postawa: tułów przesunięty w pionie o `dz` i pochylony w przód o `lean` (przesunięcie na metr wysokości nad biodrami). */
interface Pose { dz: number; lean: number; neck: [V3, V3]; head: V3; arms: [Arm, Arm]; legs: [Leg, Leg] }

/** Postawa stojąca (lewa strona — +y): ręce z roli. */
function standing(arms: [Omit<Arm, 'shoulder'>, Omit<Arm, 'shoulder'>]): Pose {
  return {
    dz: 0, lean: 0, neck: [[0, 0, 1.47], [0.005, 0, 1.56]], head: [0.01, 0, 1.635],
    arms: [{ shoulder: [0, 0.185, 1.44], ...arms[0] }, { shoulder: [0, -0.185, 1.44], ...arms[1] }],
    legs: [{ hip: [0, 0.09, 0.93], knee: [0.02, 0.1, 0.5], ankle: [0, 0.11, 0.085] }, { hip: [0, -0.09, 0.93], knee: [0.02, -0.1, 0.5], ankle: [0, -0.11, 0.085] }],
  };
}

function pose(role: PersonRole): Pose {
  switch (role) {
    case 'dj':
      // Lewa ręka trzyma muszlę słuchawek przy uchu, prawa na sprzęcie (blat ok. 1 m).
      return standing([
        { elbow: [0.03, 0.33, 1.36], wrist: [0.0, 0.17, 1.55], tip: [0.0, 0.115, 1.64] },
        { elbow: [0.1, -0.26, 1.17], wrist: [0.32, -0.17, 1.03], tip: [0.47, -0.14, 1.0] },
      ]);
    case 'vocalist':
      return standing([
        { elbow: [0.03, 0.26, 1.17], wrist: [0.12, 0.3, 0.97], tip: [0.16, 0.31, 0.83] },
        { elbow: [0.06, -0.26, 1.2], wrist: [0.16, -0.1, 1.4], tip: [0.15, -0.03, 1.47] },
      ]);
    case 'guitarist':
      return standing([
        { elbow: [0.15, 0.31, 1.13], wrist: [0.12, 0.47, 1.16], tip: [0.185, 0.53, 1.2] },
        { elbow: [0.03, -0.27, 1.16], wrist: [0.17, -0.12, 1.02], tip: [0.22, -0.02, 0.98] },
      ]);
    case 'bassist':
      return standing([
        { elbow: [0.15, 0.31, 1.11], wrist: [0.12, 0.49, 1.17], tip: [0.185, 0.55, 1.22] },
        { elbow: [0.03, -0.27, 1.13], wrist: [0.17, -0.12, 0.98], tip: [0.22, -0.02, 0.94] },
      ]);
    case 'keyboardist':
      return standing([
        { elbow: [0.1, 0.26, 1.18], wrist: [0.3, 0.21, 1.03], tip: [0.38, 0.2, 1.012] },
        { elbow: [0.1, -0.26, 1.18], wrist: [0.3, -0.19, 1.03], tip: [0.38, -0.17, 1.012] },
      ]);
    case 'drummer':
      // Na stołku (siedzisko 55 cm): prawa ręka przez werbel do hi-hatu, lewa na werblu; prawa stopa na pedale centrali.
      return {
        dz: -0.31, lean: 0.09, neck: [[0.025, 0, 1.16], [0.03, 0, 1.25]], head: [0.04, 0, 1.325],
        arms: [
          { shoulder: [0.02, 0.185, 1.13], elbow: [0.16, 0.27, 0.9], wrist: [0.32, 0.16, 0.79], tip: [0.37, 0.14, 0.77] },
          { shoulder: [0.02, -0.185, 1.13], elbow: [0.14, -0.22, 0.9], wrist: [0.33, 0.04, 0.86], tip: [0.38, 0.1, 0.87] },
        ],
        legs: [{ hip: [0, 0.09, 0.62], knee: [0.38, 0.24, 0.57], ankle: [0.43, 0.31, 0.085] }, { hip: [0, -0.09, 0.62], knee: [0.4, -0.14, 0.57], ankle: [0.45, -0.12, 0.085] }],
      };
  }
}

/**
 * Postać: głowa z włosami i nosem, szyja, tułów (klatka, talia — koszulka; miednica — spodnie), ręce, nogi, buty; `dressed` (u559,
 * tańcząca kobieta) — w sukience niezależnie od roli.
 */
function figure(parts: Pieces, spec: PersonSpec, p: Pose, dressed?: boolean) {
  const female = spec.body === 'female';
  // Wokalistka (u476) w sukience: tułów i spódnica w kolorze ubrania, nogi w kolorze skóry.
  const dress = dressed ?? (female && spec.role === 'vocalist');
  const skin = parts.of(PEOPLE.skin);
  const hair = parts.of(female ? PEOPLE.hairFemale : PEOPLE.hair);
  const shirt = parts.of(spec.color);
  const pants = dress ? skin : parts.of(PEOPLE.pants);
  const shoes = parts.of(PEOPLE.shoes);
  ellipsoid(skin, p.head, female ? [0.08, 0.07, 0.105] : [0.085, 0.075, 0.11]);
  ellipsoid(hair, addv(p.head, [-0.022, 0, 0.043]), female ? [0.088, 0.079, 0.098] : [0.09, 0.08, 0.1]);
  // Długie włosy (u476): za głową do łopatek.
  if (female) ellipsoid(hair, addv(p.head, [-0.05, 0, -0.1]), [0.06, 0.088, 0.17]);
  ellipsoid(skin, addv(p.head, [female ? 0.08 : 0.085, 0, -0.005]), [0.02, 0.012, 0.025], 6, 10);
  skin.frustum(p.neck[0], p.neck[1], female ? 0.042 : 0.05, female ? 0.04 : 0.048, 12, false);
  const ring = ([z, x, rx, ry]: [number, number, number, number]): [number, number, number, number, number] =>
    [x + p.lean * (z - 0.93), 0, z + p.dz, rx, ry];
  loft(dress ? shirt : pants, (female ? PELVIS_F : PELVIS).map(ring));
  loft(shirt, (female ? TORSO_F : TORSO).map(ring));
  if (dress) loft(shirt, SKIRT.map(ring));
  for (const a of p.arms) {
    const shoulder: V3 = female ? [a.shoulder[0], a.shoulder[1] - Math.sign(a.shoulder[1]) * SHOULDER_IN, a.shoulder[2]] : a.shoulder;
    ball(dress ? skin : shirt, shoulder, female ? 0.048 : 0.055);
    limb(dress ? skin : shirt, [shoulder, a.elbow], female ? [0.042, 0.035] : [0.048, 0.04]);
    ball(skin, a.elbow, female ? 0.034 : 0.038);
    limb(skin, [a.elbow, a.wrist, a.tip], female ? [0.034, 0.026, 0.02] : [0.038, 0.03, 0.022]);
    ball(skin, a.tip, female ? 0.02 : 0.022);
  }
  for (const l of p.legs) {
    ball(pants, l.hip, female ? 0.072 : 0.075);
    limb(pants, [l.hip, l.knee], female ? [0.072, 0.05] : [0.075, 0.055]);
    ball(pants, l.knee, female ? 0.05 : 0.055);
    limb(pants, [l.knee, l.ankle], female ? [0.046, 0.034] : [0.052, 0.04]);
    if (female) ellipsoid(shoes, [l.ankle[0] + 0.05, l.ankle[1], 0.04], [0.115, 0.042, 0.04], 6, 12);
    else ellipsoid(shoes, [l.ankle[0] + 0.06, l.ankle[1], 0.045], [0.13, 0.052, 0.045], 6, 12);
  }
}

/** Obrót punktu wokół osi przez `pivot` (Rodrigues). */
function turn(p: V3, pivot: V3, axis: V3, angle: number): V3 {
  const k = unit(axis);
  const v = sub(p, pivot);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kv: V3 = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
  const d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  return addv(pivot, addv(addv(mul(v, c), mul(kv, s)), mul(k, d * (1 - c))));
}

/** Elipsa w płaszczyźnie x–y (wypukła) — obrys korpusu gitary. */
function ellipse(cx: number, cy: number, rx: number, ry: number, n = 20): [number, number][] {
  return Array.from({ length: n }, (_, k): [number, number] => [cx + rx * Math.cos((2 * Math.PI * k) / n), cy + ry * Math.sin((2 * Math.PI * k) / n)]);
}

/**
 * Gitara (elektryczna albo basowa) przed postacią: korpus z dwóch elips, gryf z podstrunnicą, główka z kluczami, przetworniki,
 * mostek, osłona; budowana w układzie: środek korpusu `c`, gryf wzdłuż +y, czoło +z — potem obrót czołem do przodu i gryfem
 * w górę o `rise`. Pasek przez lewe ramię.
 */
function guitar(parts: Pieces, spec: PersonSpec, bass: boolean) {
  const P = PEOPLE;
  const body = parts.of(spec.accent);
  const maple = parts.of(P.maple);
  const board = parts.of(P.rosewood);
  const guard = parts.of(P.guard);
  const metal = parts.of(P.chrome);
  const black = parts.of(P.black);
  const c: V3 = bass ? [0.16, -0.03, 0.95] : [0.16, -0.02, 1.0];
  const rise = ((bass ? 25 : 20) * Math.PI) / 180;
  const G = bass
    ? { lower: [0.175, 0.15], upper: [0.15, 0.12], join: 0.2, scale: 0.86, head: 0.2, strings: 4 }
    : { lower: [0.165, 0.13], upper: [0.14, 0.11], join: 0.18, scale: 0.65, head: 0.18, strings: 6 };
  const t = 0.0225;
  const mark = parts.mark();
  body.prismZ(ellipse(c[0], c[1] - 0.06, G.lower[0], G.lower[1]), c[2] - t, c[2] + t);
  body.prismZ(ellipse(c[0], c[1] + 0.1, G.upper[0], G.upper[1]), c[2] - t + 0.001, c[2] + t - 0.001);
  guard.prismZ(ellipse(c[0] + 0.02, c[1] - 0.02, 0.11, 0.1), c[2] + t, c[2] + t + 0.002);
  const y0 = c[1] + G.join - 0.06;
  const y1 = c[1] + G.join + G.scale;
  maple.box(c[0] - 0.022, c[0] + 0.022, y0, y1, c[2] + t - 0.01, c[2] + t + 0.012);
  board.box(c[0] - 0.024, c[0] + 0.024, c[1] + G.join, y1, c[2] + t + 0.012, c[2] + t + 0.018);
  maple.box(c[0] - 0.045, c[0] + 0.045, y1, y1 + G.head, c[2] + t - 0.004, c[2] + t + 0.012);
  for (let k = 0; k < G.strings; k++) {
    const y = y1 + 0.03 + (k % (G.strings / 2)) * ((G.head - 0.05) / (G.strings / 2 - 0.5));
    const x = c[0] + (k < G.strings / 2 ? -1 : 1) * 0.045;
    metal.frustum([x, y, c[2] + t + 0.004], [x + (k < G.strings / 2 ? -0.018 : 0.018), y, c[2] + t + 0.004], 0.006, 0.006, 8, true);
  }
  for (const dy of bass ? [-0.02] : [-0.11, -0.03, 0.05]) black.box(c[0] - 0.038, c[0] + 0.038, c[1] + dy - 0.012, c[1] + dy + 0.012, c[2] + t + 0.002, c[2] + t + 0.008);
  metal.box(c[0] - 0.04, c[0] + 0.04, c[1] - 0.17, c[1] - 0.14, c[2] + t, c[2] + t + 0.01);
  for (const k of [0, 1]) metal.frustum([c[0] + 0.1 + 0.03 * k, c[1] - 0.16 + 0.05 * k, c[2] + t], [c[0] + 0.1 + 0.03 * k, c[1] - 0.16 + 0.05 * k, c[2] + t + 0.014], 0.011, 0.01, 10, true);
  parts.rotateSince(mark, c, [0, 1, 0], Math.PI / 2);
  parts.rotateSince(mark, c, [1, 0, 0], rise);
  // Pasek: od gryfu przez lewe ramię, po plecach do dołu korpusu.
  const strap = [turn(turn([c[0], c[1] + G.join, c[2]], c, [0, 1, 0], Math.PI / 2), c, [1, 0, 0], rise), [0.02, 0.16, 1.49] as V3, [-0.12, 0.02, 1.3] as V3,
    turn(turn([c[0], c[1] - 0.06 - G.lower[1], c[2]], c, [0, 1, 0], Math.PI / 2), c, [1, 0, 0], rise)];
  for (let k = 0; k + 1 < strap.length; k++) black.frustum(strap[k], strap[k + 1], 0.012, 0.012, 8, true);
}

/** Mikrofon w prawej dłoni wokalisty: rękojeść i kula siatki przy ustach. */
function microphone(parts: Pieces) {
  const handle = parts.of(PEOPLE.black);
  const grille = parts.of(PEOPLE.grille);
  const a: V3 = [0.17, -0.06, 1.42];
  const b: V3 = [0.125, -0.015, 1.545];
  handle.frustum(a, b, 0.017, 0.022, 12, true);
  ball(grille, addv(b, mul(unit(sub(b, a)), 0.022)), 0.028);
}

/** Słuchawki DJ: muszle przy uszach i pałąk nad głową. */
function headphones(parts: Pieces, head: V3) {
  const black = parts.of(PEOPLE.black);
  for (const s of [1, -1]) black.frustum([head[0] - 0.015, s * 0.078, head[2] - 0.01], [head[0] - 0.015, s * 0.112, head[2] - 0.01], 0.042, 0.04, 16, true);
  const n = 10;
  const center: V3 = [head[0] - 0.015, 0, head[2] + 0.005];
  const pts = Array.from({ length: n + 1 }, (_, k): V3 => {
    const a = (Math.PI * (20 + (140 * k) / n)) / 180;
    return [center[0], center[1] + 0.118 * Math.cos(a), center[2] + 0.118 * Math.sin(a)];
  });
  for (let k = 0; k < n; k++) black.frustum(pts[k], pts[k + 1], 0.009, 0.009, 8, true);
}

/** Klawiatura 88 klawiszy (52 białe, 36 czarnych) na statywie X przed klawiszowcem. */
function keyboard(parts: Pieces, spec: PersonSpec) {
  const P = PEOPLE;
  const body = parts.of(spec.accent);
  const white = parts.of(P.white);
  const black = parts.of(P.black);
  const metal = parts.of(P.chrome);
  body.box(0.24, 0.56, -0.66, 0.66, 0.87, 0.99);
  white.box(0.245, 0.395, -0.62, 0.62, 0.99, 1.005);
  const ww = 1.24 / 52;
  // Od A0: czarny klawisz za A, C, D, F i G.
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  for (let i = 0; i < 51; i++) {
    if (!['A', 'C', 'D', 'F', 'G'].includes(names[i % 7])) continue;
    const y = -0.62 + (i + 1) * ww;
    black.box(0.3, 0.395, y - 0.3 * ww, y + 0.3 * ww, 1.005, 1.018);
  }
  // Statyw X: dwie rurki na krzyż (widok z przodu), u góry wsporniki, na dole stopy.
  const r = 0.016;
  metal.frustum([0.4, -0.42, 0.03], [0.4, 0.42, 0.85], r, r, 10, true);
  metal.frustum([0.4, 0.42, 0.03], [0.4, -0.42, 0.85], r, r, 10, true);
  for (const y of [-0.42, 0.42]) {
    metal.frustum([0.25, y, 0.86], [0.55, y, 0.86], r, r, 10, true);
    metal.frustum([0.25, y, 0.02], [0.55, y, 0.02], r, r, 10, true);
  }
  ball(metal, [0.4, 0, 0.44], 0.03);
}

/** Bęben: korpus od `a` do `b` (oś), naciąg na końcu `b`, obręcze chromowane na obu końcach. */
function drum(shell: Piece, skin: Piece, hoop: Piece, a: V3, b: V3, r: number) {
  const ax = unit(sub(b, a));
  shell.frustum(a, b, r, r, 24, false);
  skin.frustum(b, addv(b, mul(ax, 0.002)), r, r, 24, true);
  hoop.frustum(addv(b, mul(ax, -0.012)), addv(b, mul(ax, 0.004)), r + 0.006, r + 0.006, 24, false);
  hoop.frustum(a, addv(a, mul(ax, 0.016)), r + 0.006, r + 0.006, 24, false);
}

/** Statyw na trzech nogach: kolumna od `z0` do `top`, nogi do podłogi na promieniu `spread`. */
function tripod(metal: Piece, x: number, y: number, z0: number, top: number, spread: number) {
  metal.frustum([x, y, z0], [x, y, top], 0.012, 0.01, 8, true);
  for (const deg of [90, 210, 330]) {
    const a = (deg * Math.PI) / 180;
    metal.frustum([x, y, z0], [x + spread * Math.cos(a), y + spread * Math.sin(a), 0.012], 0.009, 0.009, 8, true);
  }
}

/** Talerz: płaski stożek (kopułka w środku) w `c`, nachylony do perkusisty o `tilt`. */
function cymbal(bronze: Piece, c: V3, r: number, tilt: number) {
  const ax: V3 = [-Math.sin(tilt), 0, Math.cos(tilt)];
  bronze.frustum(c, addv(c, mul(ax, 0.018)), r, 0.035, 24, true);
}

/** Zestaw perkusyjny przed perkusistą i stołek pod nim. */
function drumKit(parts: Pieces, spec: PersonSpec) {
  const P = PEOPLE;
  const shell = parts.of(spec.accent);
  const skin = parts.of(P.head);
  const hoop = parts.of(P.chrome);
  const black = parts.of(P.black);
  const bronze = parts.of(P.bronze);
  const stick = parts.of(P.stick);
  // Stołek.
  black.frustum([0, 0, 0.48], [0, 0, 0.55], 0.18, 0.17, 20, true);
  tripod(hoop, 0, 0, 0.15, 0.48, 0.3);
  // Centrala 22″ (oś do widowni), pedał i bijak.
  drum(shell, skin, hoop, [1.075, -0.02, 0.29], [0.625, -0.02, 0.29], 0.28);
  black.frustum([1.075, -0.02, 0.29], [1.077, -0.02, 0.29], 0.28, 0.28, 24, true);
  black.box(0.5, 0.62, -0.1, -0.02, 0, 0.035);
  hoop.frustum([0.6, -0.06, 0.04], [0.615, -0.06, 0.3], 0.006, 0.006, 8, true);
  ball(black, [0.615, -0.06, 0.3], 0.025);
  // Werbel 14″ na statywie, tomy 12″ i 13″ na centrali (pochylone do perkusisty), kocioł 16″ na nogach.
  drum(shell, skin, hoop, [0.43, 0.1, 0.55], [0.43, 0.1, 0.69], 0.178);
  tripod(hoop, 0.43, 0.1, 0.25, 0.55, 0.22);
  const tilt = (20 * Math.PI) / 180;
  const tomAxis: V3 = [-Math.sin(tilt), 0, Math.cos(tilt)];
  for (const [y, r, depth] of [[0.14, 0.152, 0.2], [-0.17, 0.165, 0.22]] as const) {
    const c: V3 = [0.76, y, 0.82];
    drum(shell, skin, hoop, addv(c, mul(tomAxis, -depth / 2)), addv(c, mul(tomAxis, depth / 2)), r);
  }
  hoop.frustum([0.8, -0.02, 0.57], [0.78, -0.015, 0.72], 0.012, 0.012, 8, true);
  drum(shell, skin, hoop, [0.4, -0.42, 0.28], [0.4, -0.42, 0.68], 0.2);
  for (const deg of [30, 150, 270]) {
    const a = (deg * Math.PI) / 180;
    hoop.frustum([0.4 + 0.21 * Math.cos(a), -0.42 + 0.21 * Math.sin(a), 0.4], [0.4 + 0.25 * Math.cos(a), -0.42 + 0.25 * Math.sin(a), 0.012], 0.007, 0.007, 8, true);
  }
  // Hi-hat 14″, crash 16″, ride 20″ na statywach.
  tripod(hoop, 0.45, 0.42, 0.25, 0.95, 0.24);
  bronze.frustum([0.45, 0.42, 0.93], [0.45, 0.42, 0.912], 0.178, 0.035, 24, true);
  bronze.frustum([0.45, 0.42, 0.94], [0.45, 0.42, 0.958], 0.178, 0.035, 24, true);
  black.box(0.44, 0.56, 0.37, 0.45, 0, 0.035);
  tripod(hoop, 0.8, 0.52, 0.3, 1.3, 0.26);
  cymbal(bronze, [0.74, 0.44, 1.31], 0.203, (15 * Math.PI) / 180);
  tripod(hoop, 0.75, -0.6, 0.3, 1.1, 0.26);
  cymbal(bronze, [0.68, -0.52, 1.12], 0.254, (10 * Math.PI) / 180);
  // Pałki: prawa do hi-hatu, lewa do werbla.
  for (const [from, to] of [[[0.38, 0.1, 0.87], [0.45, 0.42, 0.97]], [[0.37, 0.14, 0.77], [0.43, 0.1, 0.7]]] as [V3, V3][]) {
    const d = unit(sub(to, from));
    stick.frustum(addv(from, mul(d, -0.05)), addv(from, mul(d, 0.36)), 0.007, 0.005, 8, true);
  }
}

/** Siatki w skali wzrostu (postać 178 cm budowana w skali 1). */
function scaled(meshes: MeyerMesh[], k: number): MeyerMesh[] {
  if (Math.abs(k - 1) < 1e-9) return meshes;
  return meshes.map((m) => {
    const positions = new Float32Array(m.positions.length);
    for (let i = 0; i < positions.length; i++) positions[i] = m.positions[i] * k;
    return { ...m, positions, min: [m.min[0] * k, m.min[1] * k, m.min[2] * k], max: [m.max[0] * k, m.max[1] * k, m.max[2] * k] };
  });
}

/** Bryła postaci z instrumentem (u472); klucz z roli, postaci (u476), wzrostu i kolorów. */
export function personMeshes(spec: PersonSpec): MeyerMesh[] {
  const id = `person:${spec.role}:${spec.body}:${mm(spec.height)}:${spec.color}:${spec.accent}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    const p = pose(spec.role);
    figure(parts, spec, p);
    if (spec.role === 'guitarist' || spec.role === 'bassist') guitar(parts, spec, spec.role === 'bassist');
    else if (spec.role === 'vocalist') microphone(parts);
    else if (spec.role === 'dj') headphones(parts, p.head);
    else if (spec.role === 'keyboardist') keyboard(parts, spec);
    else drumKit(parts, spec);
    return scaled(parts.done(), spec.height / PEOPLE.base);
  });
}

// MARK: Postacie tańczące (u559)

export type DancePose = 'up' | 'pump' | 'clap' | 'sway' | 'point' | 'swing' | 'closed_man' | 'closed_woman' | 'slow_man' | 'slow_woman';
/** Postawy solo (w miejscu i w grupach). */
export const SOLO_POSES: readonly DancePose[] = ['up', 'pump', 'clap', 'sway', 'point', 'swing'];
/** Kolor ubrania w siatce postaci tańczącej — podmieniany na kolor osoby. */
export const DANCER_OUTFIT = '#808081';

type Joint3 = readonly [number, number, number];
type Chain = readonly [Joint3, Joint3, Joint3];
/**
 * Postawy taneczne w skali postaci 178 cm (lewa strona — +y): ręce — łokieć, nadgarstek, czubek dłoni (ramię 28 cm, przedramię
 * 25 cm, dłoń 14 cm), nogi — biodro, kolano, kostka. Pary: partner przodem do partnerki — trzymanie taneczne 38 cm (jego lewa dłoń
 * trzyma jej prawą w górze, prawa na jej plecach, jej lewa na jego prawym ramieniu), wolny taniec 32 cm.
 */
export const DANCE_POSES: Record<DancePose, { arms: readonly [Chain, Chain]; legs: readonly [Chain, Chain] }> = {
  up: {
    arms: [[[0.016, 0.353, 1.663], [0.07, 0.349, 1.907], [0.09, 0.394, 2.038]], [[0.016, -0.353, 1.663], [0.07, -0.349, 1.907], [0.09, -0.394, 2.038]]],
    legs: [[[0, 0.09, 0.93], [0.05, 0.1, 0.5], [0, 0.12, 0.085]], [[0, -0.09, 0.93], [0.05, -0.1, 0.5], [0, -0.12, 0.085]]],
  },
  pump: {
    arms: [[[0.022, 0.266, 1.173], [0.25, 0.22, 1.08], [0.387, 0.206, 1.053]], [[0.021, -0.341, 1.672], [0.094, -0.326, 1.91], [0.12, -0.366, 2.042]]],
    legs: [[[0, 0.09, 0.93], [0.02, 0.1, 0.5], [0, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  clap: {
    arms: [[[0.22, 0.237, 1.275], [0.3, 0.05, 1.42], [0.338, 0.006, 1.547]], [[0.22, -0.237, 1.275], [0.3, -0.05, 1.42], [0.338, -0.006, 1.547]]],
    legs: [[[0, 0.09, 0.93], [0.02, 0.1, 0.5], [0, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  sway: {
    arms: [[[0.061, 0.28, 1.184], [0.28, 0.16, 1.18], [0.417, 0.16, 1.207]], [[0.062, -0.281, 1.184], [0.28, -0.16, 1.2], [0.416, -0.16, 1.234]]],
    legs: [[[0, 0.09, 0.93], [0.09, 0.11, 0.5], [0.02, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  point: {
    arms: [[[-0.056, 0.31, 1.196], [0.02, 0.21, 0.98], [0.074, 0.102, 0.908]], [[0.065, -0.379, 1.632], [0.13, -0.47, 1.855], [0.165, -0.547, 1.967]]],
    legs: [[[0, 0.09, 0.93], [0.04, 0.17, 0.5], [0.05, 0.25, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  swing: {
    arms: [[[0.18, 0.244, 1.234], [0.42, 0.22, 1.3], [0.559, 0.22, 1.314]], [[-0.014, -0.245, 1.167], [-0.2, -0.24, 1], [-0.252, -0.24, 0.87]]],
    legs: [[[0, 0.09, 0.93], [0.12, 0.1, 0.5], [0.16, 0.11, 0.085]], [[0, -0.09, 0.93], [-0.04, -0.1, 0.5], [-0.12, -0.11, 0.085]]],
  },
  closed_man: {
    arms: [[[-0.034, 0.352, 1.218], [0.16, 0.42, 1.36], [0.174, 0.42, 1.499]], [[0.202, -0.24, 1.254], [0.4, -0.12, 1.16], [0.457, 0.008, 1.16]]],
    legs: [[[0, 0.09, 0.93], [0.02, 0.1, 0.5], [0, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  closed_woman: {
    arms: [[[0.212, 0.329, 1.328], [0.3, 0.17, 1.5], [0.408, 0.17, 1.59]], [[0.023, -0.384, 1.244], [0.2, -0.4, 1.42], [0.214, -0.4, 1.559]]],
    legs: [[[0, 0.09, 0.93], [0.02, 0.1, 0.5], [0, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  slow_man: {
    arms: [[[0.098, 0.249, 1.186], [0.24, 0.16, 1], [0.33, 0.052, 1]], [[0.098, -0.249, 1.186], [0.24, -0.16, 1], [0.33, -0.052, 1]]],
    legs: [[[0, 0.09, 0.93], [0.02, 0.1, 0.5], [0, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
  slow_woman: {
    arms: [[[0.221, 0.327, 1.343], [0.22, 0.15, 1.52], [0.334, 0.093, 1.577]], [[0.221, -0.327, 1.343], [0.22, -0.15, 1.52], [0.334, -0.093, 1.577]]],
    legs: [[[0, 0.09, 0.93], [0.02, 0.1, 0.5], [0, 0.11, 0.085]], [[0, -0.09, 0.93], [0.02, -0.1, 0.5], [0, -0.11, 0.085]]],
  },
};

/** Postawa taneczna: tułów, szyja i głowa jak w postawie stojącej. */
function dancePose(name: DancePose): Pose {
  const d = DANCE_POSES[name];
  const v = (p: Joint3): V3 => [p[0], p[1], p[2]];
  const base = standing([
    { elbow: v(d.arms[0][0]), wrist: v(d.arms[0][1]), tip: v(d.arms[0][2]) },
    { elbow: v(d.arms[1][0]), wrist: v(d.arms[1][1]), tip: v(d.arms[1][2]) },
  ]);
  return { ...base, legs: [{ hip: v(d.legs[0][0]), knee: v(d.legs[0][1]), ankle: v(d.legs[0][2]) }, { hip: v(d.legs[1][0]), knee: v(d.legs[1][1]), ankle: v(d.legs[1][2]) }] };
}

/** Bryła postaci tańczącej (u559) w skali 178 cm: postawa, mężczyzna albo kobieta, sukienka; ubranie w kolorze `DANCER_OUTFIT`. */
export function dancerMeshes(name: DancePose, body: PersonBody, dress: boolean): MeyerMesh[] {
  const id = `dancer:${name}:${body}:${dress && body === 'female' ? 1 : 0}`;
  return cached(id, () => {
    const parts = new Pieces(`prop:${id}`);
    figure(parts, { role: 'dj', body, height: PEOPLE.base, color: DANCER_OUTFIT, accent: DANCER_OUTFIT }, dancePose(name), dress && body === 'female');
    return parts.done();
  });
}

/** Obrys postaci z instrumentem w układzie elementu i wysokość (z brył). */
export function personBounds(spec: PersonSpec): { x0: number; x1: number; y0: number; y1: number; top: number } {
  const meshes = personMeshes(spec);
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    for (let k = 0; k < 2; k++) {
      lo[k] = Math.min(lo[k], m.min[k]);
      hi[k] = Math.max(hi[k], m.max[k]);
    }
    hi[2] = Math.max(hi[2], m.max[2]);
  }
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { x0: r(lo[0]), x1: r(hi[0]), y0: r(lo[1]), y1: r(hi[1]), top: r(hi[2]) };
}
