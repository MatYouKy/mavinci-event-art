/*
 * Kompozycje dekoracji stołów (u392, docs/wizualizator.md → „Kompozycje dekoracji”): wazon albo świecznik z magazynu
 * i pióropusz ze strusich piór (liczba, kolory, warstwy, średnica, wysokość od blatu). Kształt sprzętu — szablon z tabeli
 * `decor_shapes` (wazon spiralny, ryflowany, ozdobny, kryształowy, świecznik akrylowy, pióro), wysokość z karty sprzętu
 * i największa średnica. Bryły są liczone tutaj i tak samo na Macu (`VisualizationDecor.swift`, ten sam algorytm):
 * edytor CRM (`sceneGl.ts`), SceneKit i pliki wizualizatora (GLB z `decorGlb` jako model w paczce `/v1/pakiet`).
 * Kompozycja w scenie to element `composition` z kopią ustawień (`SceneItem.decor`) — zmiana w bibliotece nie zmienia
 * zapisanych wizualizacji.
 *
 * Układ elementu: x — w przód, y — w lewo, z — w górę, metry; środek podstawy w 0,0,0. Profile szablonów w centymetrach
 * dla wymiarów wzorcowych (ze zdjęć sprzętu z magazynu) — skalowane do wysokości z karty i największej średnicy.
 */

export type DecorBaseTemplate = 'vase_spiral' | 'vase_fluted' | 'vase_ornate' | 'vase_crystal' | 'candelabra_rods';
export type DecorTemplate = DecorBaseTemplate | 'feather';
export type DecorMaterial = 'gold' | 'crystal' | 'acrylic' | 'chrome' | 'wax' | 'flame' | 'feather';
export type DecorDetail = 'editor' | 'export';

export interface DecorTemplateInfo {
  template: DecorTemplate;
  label: string;
  hint: string;
  /** Wymiary wzorcowe profilu [cm]: wysokość i największa średnica. */
  refHeight: number;
  refDiameter: number;
  /** Wylot na pióra [cm] (wysokość, promień) — `null`: bez piór. */
  mouth: { h: number; r: number } | null;
}

export const DECOR_TEMPLATES: DecorTemplateInfo[] = [
  { template: 'vase_spiral', label: 'Wazon z ażurową spiralą i czaszą', hint: 'Toczona nóżka, ażurowa spirala z 8 wstęg, czasza na górze (np. Wazon złoty - spiralny).', refHeight: 58, refDiameter: 20.1, mouth: { h: 57.6, r: 9.5 } },
  { template: 'vase_fluted', label: 'Wazon kielich ryflowany na nóżce', hint: 'Stopniowana stopa, cienka nóżka, kule i ryflowany kielich (np. Wazon złoty ryflowany).', refHeight: 72.5, refDiameter: 20.8, mouth: { h: 72, r: 9.5 } },
  { template: 'vase_ornate', label: 'Wazon z toczoną kolumną i czaszą', hint: 'Stopa w kształcie trąbki, toczona kolumna z kulami, płaska czasza (np. Wazon złoty ozdobny).', refHeight: 59, refDiameter: 20.2, mouth: { h: 58.6, r: 9.5 } },
  { template: 'vase_crystal', label: 'Wazon kryształowy na kulach', hint: 'Ryflowana stopa, trzy szlifowane kule ze złotymi pierścieniami, lejek (np. Wazon kryształowy).', refHeight: 63, refDiameter: 24.1, mouth: { h: 62.5, r: 11.5 } },
  { template: 'candelabra_rods', label: 'Świecznik z prętami i kloszami', hint: 'Akrylowa podstawa, 8 prętów na czterech wysokościach, szklane klosze ze świecami (np. Świecznik 8-ramienny).', refHeight: 102.8, refDiameter: 28, mouth: null },
  { template: 'feather', label: 'Pióro strusie', hint: 'Pióro do pióropusza: długość z karty sprzętu, kolor.', refHeight: 60, refDiameter: 20, mouth: null },
];
export const DECOR_BASE_TEMPLATES = DECOR_TEMPLATES.filter((t) => t.template !== 'feather');
export const decorTemplateInfo = (template: DecorTemplate) => DECOR_TEMPLATES.find((t) => t.template === template) ?? DECOR_TEMPLATES[0];
export const isDecorBaseTemplate = (value: unknown): value is DecorBaseTemplate =>
  DECOR_BASE_TEMPLATES.some((t) => t.template === value);
export const isDecorTemplate = (value: unknown): value is DecorTemplate => DECOR_TEMPLATES.some((t) => t.template === value);

export interface DecorMaterialInfo { color: string; opacity: number; metallic: number; roughness: number; label: string }
export const DECOR_MATERIALS: Record<Exclude<DecorMaterial, 'feather'>, DecorMaterialInfo> = {
  gold: { color: '#c9a227', opacity: 1, metallic: 0.75, roughness: 0.25, label: 'złoto' },
  crystal: { color: '#eef6fa', opacity: 0.35, metallic: 0.2, roughness: 0.05, label: 'kryształ' },
  acrylic: { color: '#e6f2f7', opacity: 0.32, metallic: 0.1, roughness: 0.05, label: 'akryl i szkło' },
  chrome: { color: '#d0d4d8', opacity: 1, metallic: 0.9, roughness: 0.2, label: 'chrom' },
  wax: { color: '#fbf7ee', opacity: 1, metallic: 0, roughness: 0.6, label: 'świeca' },
  flame: { color: '#ffb347', opacity: 1, metallic: 0, roughness: 0.4, label: 'płomień' },
};
/** Kolory piór do wyboru przy kształcie sprzętu (białe, czarne i inne ze sklepu). */
export const DECOR_FEATHER_COLORS = [
  { value: '#f6f3ec', label: 'Białe' }, { value: '#1c1c1c', label: 'Czarne' }, { value: '#e8d9b5', label: 'Kremowe' },
  { value: '#d4af37', label: 'Złote' }, { value: '#c9184a', label: 'Czerwone' }, { value: '#f4acb7', label: 'Różowe' },
];

/** Podstawa kompozycji (wazon, świecznik): sprzęt z magazynu i wymiary [m]. */
export interface DecorBase {
  equipmentId: string;
  name: string;
  template: DecorBaseTemplate;
  /** Wysokość [m] (z karty sprzętu). */
  height: number;
  /** Największa średnica [m] (czasza, wylot; świecznik — podstawa). */
  diameter: number;
}

/** Pióra jednego rodzaju z magazynu w pióropuszu. */
export interface DecorFeather {
  equipmentId: string;
  name: string;
  /** Długość pióra [m]. */
  length: number;
  color: string;
  count: number;
}

/** Pióropusz: pióra (kolory przeplatane), warstwy (zewnętrzna opada najniżej), średnica parasola i wysokość od blatu [m]. */
export interface DecorPlume {
  items: DecorFeather[];
  layers: number;
  diameter: number;
  height: number;
}

export interface DecorConfig {
  v: 1;
  base: DecorBase;
  plume: DecorPlume | null;
}

/** Kształt sprzętu do kompozycji (tabela `decor_shapes` z wymiarami z karty) — katalog konfiguratora. */
export interface DecorShape {
  equipmentId: string;
  name: string;
  template: DecorTemplate;
  /** Wysokość podstawy [m] (wazon, świecznik) albo `null`, gdy karta jej nie ma. */
  height: number | null;
  /** Największa średnica podstawy [m]. */
  diameter: number | null;
  /** Długość pióra [m]. */
  length: number | null;
  color: string | null;
  /** Sztuk w magazynie (karta sprzętu). */
  owned: number | null;
  /** Wysokość / długość pióra wpisana w kształcie [m] (`null` — z karty sprzętu). */
  ownSize: number | null;
  note: string | null;
}

/** Kompozycja w bibliotece (`decor_compositions`). */
export interface DecorComposition {
  id: string;
  name: string;
  config: DecorConfig;
  summary: string;
  author: string | null;
  createdAt: string | null;
  canEdit: boolean;
}

export const DECOR_LIMITS = {
  baseHeight: { min: 0.1, max: 2.5 },
  baseDiameter: { min: 0.05, max: 1.2 },
  featherLength: { min: 0.1, max: 1.2 },
  feathers: { min: 1, max: 60 },
  layers: { min: 1, max: 4 },
  plumeDiameter: { min: 0.3, max: 1.8 },
  plumeHeight: { min: 0.3, max: 3 },
} as const;
export const DECOR_NAME_MAX = 80;
const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const round = (v: number, digits = 3) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// MARK: Sprawdzenie ustawień

export type DecorCheck = { config: DecorConfig; error: null } | { config: null; error: string };

/** Ustawienia kompozycji z żądania (CRM, Mac, biblioteka): znany szablon, wymiary i liczby w zakresie — inaczej błąd po polsku. */
export function checkDecorConfig(input: unknown): DecorCheck {
  if (!input || typeof input !== 'object') return { config: null, error: 'Nieprawidłowa kompozycja.' };
  const raw = input as Record<string, unknown>;
  if (raw.v !== undefined && Number(raw.v) > 1) return { config: null, error: 'Kompozycja pochodzi z nowszej wersji aplikacji — zaktualizuj aplikację.' };
  const b = raw.base as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return { config: null, error: 'Kompozycja: wybierz wazon albo świecznik.' };
  const baseId = String(b.equipmentId ?? '');
  if (!UUID.test(baseId)) return { config: null, error: 'Kompozycja: nieprawidłowy sprzęt podstawy.' };
  if (!isDecorBaseTemplate(b.template)) return { config: null, error: 'Kompozycja: nieznany kształt podstawy.' };
  const height = Number(b.height);
  const diameter = Number(b.diameter);
  if (!Number.isFinite(height) || height < DECOR_LIMITS.baseHeight.min || height > DECOR_LIMITS.baseHeight.max) {
    return { config: null, error: `Kompozycja: wysokość podstawy od ${DECOR_LIMITS.baseHeight.min} do ${DECOR_LIMITS.baseHeight.max} m.` };
  }
  if (!Number.isFinite(diameter) || diameter < DECOR_LIMITS.baseDiameter.min || diameter > DECOR_LIMITS.baseDiameter.max) {
    return { config: null, error: `Kompozycja: średnica podstawy od ${DECOR_LIMITS.baseDiameter.min} do ${DECOR_LIMITS.baseDiameter.max} m.` };
  }
  const base: DecorBase = {
    equipmentId: baseId, name: String(b.name ?? '').trim().slice(0, 120) || 'Podstawa', template: b.template,
    height: round(height), diameter: round(diameter),
  };
  let plume: DecorPlume | null = null;
  const p = raw.plume as Record<string, unknown> | null | undefined;
  if (p !== null && p !== undefined) {
    if (typeof p !== 'object') return { config: null, error: 'Kompozycja: nieprawidłowy pióropusz.' };
    if (!decorTemplateInfo(base.template).mouth) return { config: null, error: 'Kompozycja: ta podstawa nie ma wylotu na pióra.' };
    const list = Array.isArray(p.items) ? p.items : null;
    if (!list || !list.length || list.length > 6) return { config: null, error: 'Kompozycja: wybierz od 1 do 6 rodzajów piór.' };
    const items: DecorFeather[] = [];
    for (const value of list) {
      const f = value as Record<string, unknown>;
      if (!f || typeof f !== 'object') return { config: null, error: 'Kompozycja: nieprawidłowe pióra.' };
      const id = String(f.equipmentId ?? '');
      if (!UUID.test(id)) return { config: null, error: 'Kompozycja: nieprawidłowy sprzęt piór.' };
      const length = Number(f.length);
      if (!Number.isFinite(length) || length < DECOR_LIMITS.featherLength.min || length > DECOR_LIMITS.featherLength.max) {
        return { config: null, error: `Kompozycja: długość pióra od ${DECOR_LIMITS.featherLength.min} do ${DECOR_LIMITS.featherLength.max} m.` };
      }
      const count = Number(f.count);
      if (!Number.isInteger(count) || count < 0 || count > DECOR_LIMITS.feathers.max) return { config: null, error: 'Kompozycja: nieprawidłowa liczba piór.' };
      if (!count) continue;
      const color = typeof f.color === 'string' && HEX.test(f.color) ? f.color.toLowerCase() : '#f6f3ec';
      const existing = items.find((x) => x.equipmentId === id);
      if (existing) { existing.count += count; continue; }
      items.push({ equipmentId: id, name: String(f.name ?? '').trim().slice(0, 120) || 'Pióro', length: round(length), color, count });
    }
    const total = items.reduce((s, f) => s + f.count, 0);
    if (total < DECOR_LIMITS.feathers.min || total > DECOR_LIMITS.feathers.max) {
      return { config: null, error: `Kompozycja: od ${DECOR_LIMITS.feathers.min} do ${DECOR_LIMITS.feathers.max} piór.` };
    }
    const layers = Number(p.layers);
    const pd = Number(p.diameter);
    const ph = Number(p.height);
    if (!Number.isInteger(layers) || layers < DECOR_LIMITS.layers.min || layers > DECOR_LIMITS.layers.max) {
      return { config: null, error: `Kompozycja: od ${DECOR_LIMITS.layers.min} do ${DECOR_LIMITS.layers.max} warstw piór.` };
    }
    if (!Number.isFinite(pd) || pd < DECOR_LIMITS.plumeDiameter.min || pd > DECOR_LIMITS.plumeDiameter.max) {
      return { config: null, error: `Kompozycja: średnica pióropusza od ${DECOR_LIMITS.plumeDiameter.min} do ${DECOR_LIMITS.plumeDiameter.max} m.` };
    }
    if (!Number.isFinite(ph) || ph < DECOR_LIMITS.plumeHeight.min || ph > DECOR_LIMITS.plumeHeight.max) {
      return { config: null, error: `Kompozycja: wysokość pióropusza od ${DECOR_LIMITS.plumeHeight.min} do ${DECOR_LIMITS.plumeHeight.max} m.` };
    }
    plume = { items, layers, diameter: round(pd), height: round(ph) };
  }
  return { config: { v: 1, base, plume }, error: null };
}

/** Domyślna kompozycja z podstawy i piór z katalogu: 18 piór pierwszego rodzaju, 3 warstwy, parasol 1,1 m, 32 cm nad wylotem. */
export function newDecorConfig(base: DecorShape, feathers: DecorShape[]): DecorConfig | null {
  if (!isDecorBaseTemplate(base.template) || !base.height) return null;
  const info = decorTemplateInfo(base.template);
  const diameter = base.diameter ?? round((info.refDiameter / info.refHeight) * base.height);
  const config: DecorConfig = {
    v: 1, base: { equipmentId: base.equipmentId, name: base.name, template: base.template, height: base.height, diameter }, plume: null,
  };
  const feather = feathers.find((f) => f.template === 'feather' && f.length);
  if (info.mouth && feather) {
    const top = mouthOf(config.base)!.z + 0.32;
    config.plume = {
      items: [{ equipmentId: feather.equipmentId, name: feather.name, length: feather.length!, color: feather.color ?? '#f6f3ec', count: 18 }],
      layers: 3, diameter: 1.1, height: round(clamp(Math.round(top * 20) / 20, DECOR_LIMITS.plumeHeight.min, DECOR_LIMITS.plumeHeight.max), 2),
    };
  }
  return config;
}

/** Ustawienia jako tekst w stałej kolejności pól (klucz modelu, porównanie zmian). */
export function decorCanonical(config: DecorConfig): string {
  const b = config.base;
  const p = config.plume;
  return JSON.stringify([
    1, b.equipmentId, b.template, round(b.height), round(b.diameter),
    p ? [p.layers, round(p.diameter), round(p.height), p.items.map((f) => [f.equipmentId, round(f.length), f.color, f.count])] : null,
  ]);
}

/** Klucz bryły kompozycji (te same ustawienia — ten sam model w plikach wizualizatora): `kompozycja-` + 12 znaków. */
export function decorKey(config: DecorConfig): string {
  const text = decorCanonical(config);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `kompozycja-${h1.toString(16).padStart(8, '0')}${(h2 >>> 16).toString(16).padStart(4, '0')}`;
}

/** Sprzęt z magazynu w kompozycji: podstawa i pióra (sztuki). */
export function decorBom(config: DecorConfig): { equipmentId: string; name: string; count: number }[] {
  const out = [{ equipmentId: config.base.equipmentId, name: config.base.name, count: 1 }];
  for (const f of config.plume?.items ?? []) {
    const existing = out.find((x) => x.equipmentId === f.equipmentId);
    if (existing) existing.count += f.count;
    else out.push({ equipmentId: f.equipmentId, name: f.name, count: f.count });
  }
  return out;
}

export const decorFeatherCount = (config: DecorConfig) => (config.plume?.items ?? []).reduce((s, f) => s + f.count, 0);

const cm = (v: number) => `${Math.round(v * 100)} cm`;
const metresText = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString('pl-PL')} m`;

/** Polska liczba mnoga piór: 1 pióro, 2 pióra, 5 piór. */
export function feathersLabel(n: number): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (n === 1) return '1 pióro';
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return `${n} pióra`;
  return `${n} piór`;
}

/** „Starczy na …”: 1 stół, 2–4 stoły (bez 12–14), 5 stołów. */
export function tablesLabel(n: number): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (n === 1) return '1 stół';
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return `${n} stoły`;
  return `${n} stołów`;
}

/** Krótki opis kompozycji: „Wazon złoty - spiralny · 18 piór · Ø 1,1 m · 0,9 m od blatu”. */
export function decorSummary(config: DecorConfig): string {
  const parts = [config.base.name];
  const info = decorInfo(config);
  const n = decorFeatherCount(config);
  if (n) parts.push(feathersLabel(n));
  parts.push(`Ø ${metresText(info.radius * 2)}`, `${metresText(info.height)} od blatu`);
  return parts.join(' · ');
}

// MARK: Pióropusz — dopasowanie wygięcia piór do średnicy i wysokości

interface PlumeLayer {
  /** Kąt pióra od pionu u nasady i dodatkowe wygięcie do końca [rad]. */
  t0: number;
  bend: number;
  /** Odsunięcie nasady od osi wazonu [m]. */
  r0: number;
  count: number;
  reach: number;
  top: number;
  low: number;
}
export interface DecorLayout {
  /** Wylot wazonu: wysokość nad blatem i promień [m]. */
  mouth: { z: number; r: number } | null;
  layers: PlumeLayer[];
  /** Pióra po kolei (warstwa, numer w warstwie, rodzaj): przeplatane rodzaje. */
  feathers: { layer: number; index: number; item: number }[];
  /** Długość i szerokość najdłuższego pióra [m]. */
  length: number;
  width: number;
}
export interface DecorInfo {
  /** Promień obrysu [m] (pióropusz albo podstawa). */
  radius: number;
  /** Wysokość nad blatem [m]. */
  height: number;
  /** Pióropusz: średnica, wierzch i najniższe końce piór nad blatem [m]; `null` — bez piór. */
  plume: { diameter: number; top: number; low: number; counts: number[] } | null;
}

/** Wylot podstawy na pióra w układzie kompozycji [m]. */
export function mouthOf(base: DecorBase): { z: number; r: number } | null {
  const info = decorTemplateInfo(base.template);
  if (!info.mouth) return null;
  return { z: (info.mouth.h * base.height) / info.refHeight, r: (info.mouth.r / 100) * (base.diameter * 100 / info.refDiameter) };
}

/** Szerokość pióra z długości (strusie pióro 60 cm — ok. 22 cm z rozłożonymi promieniami). */
export const featherWidth = (length: number) => 0.37 * length;

/** Szerokość chorągiewki w punkcie t (0 — nasada, 1 — koniec): goła stosina do 14% długości. */
function vane(t: number): number {
  return t <= 0.14 ? 0 : Math.sin(Math.PI * Math.min(0.97, 0.06 + ((t - 0.14) / 0.86) * 0.94)) ** 0.55 * 0.85;
}

/** Oś pióra w płaszczyźnie (x — od osi wazonu, y — w górę) i kąt od pionu w każdym punkcie. */
function featherLine(t0: number, t1: number, length: number, rows: number): { p: [number, number][]; a: number[] } {
  const p: [number, number][] = [[0, 0]];
  const a = [t0];
  let x = 0;
  let y = 0;
  for (let r = 1; r <= rows; r++) {
    const s = (r - 0.5) / rows;
    const th = t0 + (t1 - t0) * s ** 1.4;
    x += (Math.sin(th) * length) / rows;
    y += (Math.cos(th) * length) / rows;
    p.push([x, y]);
    a.push(th);
  }
  return { p, a };
}

/** Zasięg pióra (z szerokością chorągiewki i jej opadaniem): wierzch, promień i najniższy punkt względem wylotu [m]. */
function featherReach(t0: number, t1: number, r0: number, length: number, width: number) {
  const rows = 40;
  const { p, a } = featherLine(t0, t1, length, rows);
  const k = 0.9 * width;
  let top = -9;
  let reach = 0;
  let low = 9;
  for (let r = 0; r <= rows; r++) {
    const e = vane(r / rows);
    if (!e) continue;
    const [cx, cy] = p[r];
    const th = a[r];
    for (let j = 0; j <= 8; j++) {
      const u = (j / 8 - 0.5) * e;
      const X = cx + Math.cos(th) * k * u * u;
      const Y = cy - Math.sin(th) * k * u * u;
      top = Math.max(top, Y);
      low = Math.min(low, Y);
      reach = Math.max(reach, Math.hypot(X + r0, u * width));
    }
  }
  return { top, reach, low };
}

type FitResult = { t0: number; bend: number; r0: number; reach: number; top: number; low: number };

function bestFit(
  a0: number, da: number, na: number, b0: number, db: number, nb: number, r0: number, length: number, width: number,
  err: (f: { reach: number; top: number }, t0: number) => number,
): FitResult {
  let best: FitResult | null = null;
  let eb = Infinity;
  for (let a = 0; a <= na; a++) {
    for (let c = 0; c <= nb; c++) {
      const t0 = a0 + da * a;
      const bend = b0 + db * c;
      const f = featherReach(t0, t0 + bend, r0, length, width);
      const e = err(f, t0);
      if (e < eb - 1e-12) { eb = e; best = { t0, bend, r0, ...f }; }
    }
  }
  return best!;
}

/** Podział piór na warstwy: zewnętrzne warstwy mają więcej piór (większy obwód). */
export function plumeLayerCounts(total: number, layers: number): number[] {
  const k = Math.max(1, Math.min(layers, Math.floor(total / 2) || 1));
  const w: number[] = [];
  for (let j = 0; j < k; j++) w.push(1 + 0.5 * (k - 1 - j));
  const s = w.reduce((a, b) => a + b, 0);
  const c = w.map((x) => Math.floor((total * x) / s));
  const left = total - c.reduce((a, b) => a + b, 0);
  const order = w.map((x, j) => ({ f: (total * x) / s - c[j], j })).sort((x, y) => y.f - x.f || x.j - y.j);
  for (let q = 0; q < left; q++) c[order[q % k].j]++;
  return c;
}

/** Kolejność rodzajów piór: przeplatane proporcjonalnie do liczby sztuk (np. białe, czarne, białe…). */
function interleave(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  const used = counts.map(() => 0);
  const out: number[] = [];
  for (let i = 0; i < total; i++) {
    let best = -1;
    let score = -Infinity;
    for (let k = 0; k < counts.length; k++) {
      if (used[k] >= counts[k]) continue;
      const s = ((i + 1) * counts[k]) / total - used[k];
      if (s > score + 1e-12) { score = s; best = k; }
    }
    used[best]++;
    out.push(best);
  }
  return out;
}

const layoutCache = new Map<string, DecorLayout>();

/**
 * Układ pióropusza: wygięcie piór dobrane tak, żeby parasol miał zadaną średnicę i wysokość od blatu — zewnętrzna warstwa
 * wyznacza średnicę (opada najniżej), wewnętrzna — wysokość (najbardziej pionowa), pośrednie — pomiędzy. Spośród ustawień
 * o tym samym wyniku wygrywa pióro wetknięte bardziej pionowo (jak w wazonie: najpierw w górę, potem parasol).
 */
export function decorLayout(config: DecorConfig): DecorLayout {
  const key = decorCanonical(config);
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const mouth = mouthOf(config.base);
  const plume = config.plume;
  const length = plume ? Math.max(...plume.items.map((f) => f.length)) : 0;
  const width = featherWidth(length);
  const layout: DecorLayout = { mouth, layers: [], feathers: [], length, width };
  if (mouth && plume) {
    const total = plume.items.reduce((s, f) => s + f.count, 0);
    const counts = plumeLayerCounts(total, plume.layers);
    const n = counts.length;
    const Dt = plume.diameter;
    const rise = plume.height - mouth.z;
    const fits: FitResult[] = [];
    if (n === 1) {
      fits.push(bestFit(0.1, 0.05, 14, 1.1, 0.1, 15, mouth.r * 0.5, length, width,
        (f, t0) => Math.abs(2 * f.reach - Dt) + Math.abs(f.top - rise) + 0.01 * t0));
    } else {
      const outer = bestFit(0.3, 0.05, 14, 1.1, 0.11, 14, mouth.r * 0.85, length, width,
        (f, t0) => Math.abs(2 * f.reach - Dt) + 0.5 * Math.max(0, f.top - rise) + 0.01 * t0);
      const inner = bestFit(0, 0.04, 14, 1, 0.12, 10, 0.012, length, width,
        (f, t0) => Math.abs(f.top - rise) + 0.5 * Math.max(0, 2 * f.reach - Dt) + 0.01 * t0);
      for (let j = 0; j < n; j++) {
        if (j === 0) { fits.push(outer); continue; }
        if (j === n - 1) { fits.push(inner); continue; }
        const q = j / (n - 1);
        const t0 = outer.t0 + (inner.t0 - outer.t0) * q;
        const bend = outer.bend + (inner.bend - outer.bend) * q;
        const r0 = outer.r0 + (inner.r0 - outer.r0) * q;
        fits.push({ t0, bend, r0, ...featherReach(t0, t0 + bend, r0, length, width) });
      }
    }
    layout.layers = fits.map((f, j) => ({ ...f, count: counts[j] }));
    const order = interleave(plume.items.map((f) => f.count));
    let i = 0;
    counts.forEach((count, layer) => {
      for (let q = 0; q < count; q++) layout.feathers.push({ layer, index: q, item: order[i++] });
    });
  }
  if (layoutCache.size > 64) layoutCache.delete(layoutCache.keys().next().value as string);
  layoutCache.set(key, layout);
  return layout;
}

/** Wymiary kompozycji: obrys, wysokość od blatu i pióropusz (co faktycznie wychodzi z piór o tej długości). */
export function decorInfo(config: DecorConfig): DecorInfo {
  const layout = decorLayout(config);
  let radius = config.base.diameter / 2;
  let height = config.base.height;
  let plume: DecorInfo['plume'] = null;
  if (layout.mouth && layout.layers.length) {
    const reach = Math.max(...layout.layers.map((l) => l.reach));
    const top = layout.mouth.z + Math.max(...layout.layers.map((l) => l.top));
    const low = layout.mouth.z + Math.min(...layout.layers.map((l) => l.low));
    plume = { diameter: round(2 * reach), top: round(top), low: round(low), counts: layout.layers.map((l) => l.count) };
    radius = Math.max(radius, reach);
    height = Math.max(height, top);
  }
  return { radius: round(radius), height: round(height), plume };
}

// MARK: Siatki

type V3 = [number, number, number];

/** Część bryły jednego materiału: trójkąty (bez indeksów) w układzie kompozycji, normalne wierzchołków. */
export interface DecorPart {
  material: DecorMaterial;
  color: string;
  opacity: number;
  metallic: number;
  roughness: number;
  /** Obie strony ścian (pióra, klosze) — w plikach jako dwie warstwy trójkątów. */
  doubleSided: boolean;
  positions: Float32Array;
  normals: Float32Array;
  min: V3;
  max: V3;
}

class MeshOut {
  pos: number[] = [];
  nrm: number[] = [];
  tri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3) {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.nrm.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
  }
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
};

/**
 * Powierzchnia z siatki punktów `grid[i][j]` (i — wzdłuż, j — w poprzek; `wrap` — j zamknięte w pierścień): normalne
 * wierzchołków z sumy normalnych sąsiednich trójkątów (ważonych polem), trójkąty o zerowym polu pominięte.
 */
function surface(out: MeshOut, grid: V3[][], wrap: boolean) {
  const rows = grid.length;
  const cols = grid[0].length;
  const normals: V3[][] = grid.map((row) => row.map((): V3 => [0, 0, 0]));
  const quads: [number, number, number, number][] = [];
  const spans = wrap ? cols : cols - 1;
  const add = (i: number, j: number, n: V3) => {
    const t = normals[i][j];
    t[0] += n[0]; t[1] += n[1]; t[2] += n[2];
  };
  const tris: [number, number, number, number, number, number][] = [];
  for (let i = 0; i + 1 < rows; i++) {
    for (let j = 0; j < spans; j++) {
      const j1 = (j + 1) % cols;
      quads.push([i, j, i + 1, j1]);
      for (const [ai, aj, bi, bj, ci, cj] of [[i, j, i + 1, j, i + 1, j1], [i, j, i + 1, j1, i, j1]] as const) {
        const a = grid[ai][aj];
        const n = cross3(sub3(grid[bi][bj], a), sub3(grid[ci][cj], a));
        if (Math.hypot(n[0], n[1], n[2]) < 1e-12) continue;
        add(ai, aj, n); add(bi, bj, n); add(ci, cj, n);
        tris.push([ai, aj, bi, bj, ci, cj]);
      }
    }
  }
  for (const [ai, aj, bi, bj, ci, cj] of tris) {
    out.tri(grid[ai][aj], grid[bi][bj], grid[ci][cj], norm3(normals[ai][aj]), norm3(normals[bi][bj]), norm3(normals[ci][cj]));
  }
}

/** Profil z ostrymi krawędziami (kąt ponad 40°) rozdzielonymi — normalne nie wygładzają się przez krawędź. */
function creased(profile: [number, number][]): [number, number][] {
  const out: [number, number][] = [profile[0]];
  for (let i = 1; i + 1 < profile.length; i++) {
    const [r0, h0] = profile[i - 1];
    const [r1, h1] = profile[i];
    const [r2, h2] = profile[i + 1];
    const a = Math.atan2(h1 - h0, r1 - r0);
    const b = Math.atan2(h2 - h1, r2 - r1);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = 2 * Math.PI - d;
    out.push(profile[i]);
    if (d > (40 * Math.PI) / 180) out.push(profile[i]);
  }
  out.push(profile[profile.length - 1]);
  return out;
}

interface LatheOptions {
  /** Środek osi w układzie kompozycji [m]. */
  at?: [number, number];
  flutes?: { count: number; depth: number; from: number; to: number } | null;
}

/** Bryła toczona z profilu [cm] (r, h) w skali (sx — w poziomie, sz — w pionie). */
function lathe(out: MeshOut, profile: [number, number][], sx: number, sz: number, segments: number, opts: LatheOptions = {}) {
  const [ox, oy] = opts.at ?? [0, 0];
  const f = opts.flutes;
  const grid = creased(profile).map(([r, h]) => {
    const ring: V3[] = [];
    for (let j = 0; j < segments; j++) {
      const phi = (j / segments) * Math.PI * 2;
      const k = f && h >= f.from && h <= f.to ? 1 + f.depth * Math.cos(f.count * phi) : 1;
      const rr = (r / 100) * sx * k;
      ring.push([ox + rr * Math.cos(phi), oy + rr * Math.sin(phi), (h / 100) * sz]);
    }
    return ring;
  });
  surface(out, grid, true);
}

/** Rurka wzdłuż krzywej (punkty w metrach) o promieniu `radius` — wstęgi spirali wazonu. */
function tube(out: MeshOut, points: V3[], radius: number, sides: number) {
  const n = points.length;
  const tangents = points.map((_, i) => norm3(sub3(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)])));
  // Ramka przenoszona wzdłuż krzywej (bez skręcania): pierwsza normalna prostopadła do stycznej.
  let normal = norm3(cross3(tangents[0], Math.abs(tangents[0][2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const grid: V3[][] = [];
  for (let i = 0; i < n; i++) {
    const t = tangents[i];
    const d = normal[0] * t[0] + normal[1] * t[1] + normal[2] * t[2];
    normal = norm3([normal[0] - d * t[0], normal[1] - d * t[1], normal[2] - d * t[2]]);
    const bin = cross3(t, normal);
    const ring: V3[] = [];
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a) * radius;
      const s = Math.sin(a) * radius;
      ring.push([points[i][0] + normal[0] * c + bin[0] * s, points[i][1] + normal[1] * c + bin[1] * s, points[i][2] + normal[2] * c + bin[2] * s]);
    }
    grid.push(ring);
  }
  surface(out, grid, true);
}

/** Kula szlifowana (płaskie ścianki): środek, promień poziomy, spłaszczenie w pionie. */
function facetedBall(out: MeshOut, c: V3, r: number, squash: number, lat: number, lon: number) {
  const point = (i: number, j: number): V3 => {
    const th = (i / lat) * Math.PI;
    const ph = (j / lon) * Math.PI * 2 + (i % 2) * (Math.PI / lon);
    return [c[0] + r * Math.sin(th) * Math.cos(ph), c[1] + r * Math.sin(th) * Math.sin(ph), c[2] - r * squash * Math.cos(th)];
  };
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const a = point(i, j);
      const b = point(i + 1, j);
      const cc = point(i + 1, j + 1);
      const d = point(i, j + 1);
      for (const [p, q, s] of [[a, b, cc], [a, cc, d]] as const) {
        const n = cross3(sub3(q, p), sub3(s, p));
        if (Math.hypot(n[0], n[1], n[2]) < 1e-12) continue;
        const u = norm3(n);
        out.tri(p, q, s, u, u, u);
      }
    }
  }
}

// MARK: Profile wazonów [cm] (r, h) — z proporcji zdjęć sprzętu z magazynu

const SPIRAL_LOWER: [number, number][] = [[0, 0], [6.5, 0], [6.5, 1.9], [6.2, 2.1], [6.1, 3.3], [5.8, 3.6], [5.6, 5], [4.4, 5.8], [3.3, 7.2], [2.6, 9], [2.4, 10.3], [2.1, 10.5], [2.1, 12.3], [1.7, 12.6], [2.05, 13.2], [2.15, 14.1], [2.05, 15], [1.7, 15.6], [1.7, 16.8], [1.9, 17.4], [2, 18.4], [1.9, 19.2], [1.7, 19.6], [2.6, 19.8], [2.6, 21], [0, 21]];
const SPIRAL_UPPER: [number, number][] = [[0, 42.7], [2.6, 42.7], [2.6, 43.9], [2.4, 44.1], [2.4, 45.6], [2.6, 46], [2.75, 47.2], [2.6, 48.3], [2, 48.7], [2, 50.4], [1.6, 50.6], [1.6, 52.2], [3.5, 52.6], [6, 53.5], [8, 54.6], [9.3, 56], [9.9, 57.3], [10.05, 57.8], [10.05, 58], [9.6, 58], [9, 56.8], [7.5, 55.4], [5, 54.2], [0, 53.6]];
const FLUTED: [number, number][] = [[0, 0], [8, 0], [8, 0.6], [7.9, 4.4], [7.4, 4.8], [7, 5], [7, 6.6], [6, 7], [4.9, 7.4], [4, 8.4], [2.6, 9], [1.4, 9.3], [1.8, 9.8], [1.8, 10.6], [1.2, 11.1], [0.85, 11.3], [0.85, 43.6], [1.5, 43.8], [1.5, 45.1], [1.9, 45.7], [1.95, 46.5], [1.9, 47.3], [1.5, 47.9], [1.6, 48.4], [3, 48.8], [3.6, 49.5], [3.75, 50.4], [3.6, 51.3], [3.1, 52], [3.6, 52.3], [3.6, 53.7], [4.85, 54], [6.4, 58], [8, 63.2], [9.2, 69], [10.2, 71], [10.4, 72], [10.3, 72.5], [9.9, 72.5], [9.6, 71], [8.6, 68], [7.3, 63], [5.8, 58], [4.3, 55.2], [0, 55.2]];
const ORNATE: [number, number][] = [[0, 0], [6.95, 0], [6.95, 0.4], [6.2, 0.8], [5.5, 1.2], [4.4, 2.2], [3.5, 3.5], [2.7, 5.2], [2.2, 7], [1.8, 9.5], [1.6, 12.2], [1.7, 14], [2, 15.7], [2.6, 17], [2.85, 18], [2.75, 19], [2.3, 19.6], [1.9, 19.8], [1.9, 20.5], [2.4, 20.9], [2.8, 21.6], [2.85, 22], [2.8, 22.5], [2.4, 23.1], [1.6, 23.4], [1.6, 24.3], [2.3, 24.6], [2.7, 25.4], [2.7, 26.3], [2.3, 27], [1.5, 27.3], [1.5, 28.2], [1.9, 29.3], [2.5, 31], [2.8, 33], [2.6, 35], [2, 36.6], [1.5, 37.6], [1.75, 37.9], [1.75, 38.6], [1.5, 38.9], [1.75, 39.2], [1.75, 39.7], [1.4, 40.2], [1.55, 40.6], [1.6, 41.2], [1.4, 41.6], [1.6, 42.1], [1.55, 42.7], [1.4, 43], [2.4, 43.6], [3.2, 44.3], [3.45, 45.3], [3.55, 45.5], [3.2, 46.3], [2.2, 46.9], [1.75, 47.3], [1.75, 48], [1.5, 48.4], [1.75, 48.9], [1.75, 49.6], [1.5, 50], [1.9, 50.5], [2.6, 51.5], [3.8, 53], [5.2, 54.6], [5.6, 54.9], [7.5, 55.8], [9, 57], [9.8, 58.2], [10.1, 58.8], [10.1, 59], [9.7, 59], [9, 58.3], [7, 57], [4, 56.3], [0, 56.1]];
const CRYSTAL_FOOT: [number, number][] = [[0, 0], [8, 0], [8, 0.9], [7.5, 1.3], [6.4, 2.4], [5.4, 3.6], [4.3, 5.4], [3.4, 8], [2.7, 11], [2.3, 13.5], [2.15, 15.7], [0, 15.7]];
const CRYSTAL_TRUMPET: [number, number][] = [[0, 36.9], [1.7, 36.9], [2, 39], [2.5, 42], [3.2, 46], [4, 50], [5.2, 53.5], [6.5, 56], [8.2, 58.8], [9.5, 60.5], [11, 61.8], [12.05, 62.6], [12.05, 63], [11.6, 63], [10.6, 61.8], [9.1, 60.3], [6.1, 56.5], [3.6, 51], [2.2, 45], [1.3, 40], [0, 39]];
const CRYSTAL_COLLARS: [number, number][] = [[15.7, 17], [21.8, 23.3], [28.2, 29.7], [35.6, 36.9]];
const CRYSTAL_BALLS = [19.4, 25.75, 32.65];
/** Świecznik: wierzch klosza w każdej z czterech wysokości [cm] i położenie prętów (x — w przód, y — w lewo; na okręgu 11 cm). */
const CANDLE_TOPS = [99, 82, 63, 48.5];
const CANDLE_RODS: [number, number, number][] = (() => {
  const c = Math.cos(Math.PI / 8) * 11;
  const s = Math.sin(Math.PI / 8) * 11;
  return [[-c, -s, 0], [-c, s, 0], [-s, -c, 1], [-s, c, 1], [s, -c, 2], [s, c, 2], [c, -s, 3], [c, s, 3]];
})();

/**
 * Gęstość siatek: edytor (dziesiątki stołów naraz) i pliki (wizualizator kopiuje bryłę na każdy stół — USDZ i GLB rosną
 * z liczbą kompozycji, więc też oszczędnie).
 */
const DETAIL = {
  editor: { lathe: 16, small: 8, tubeSides: 3, tubeSteps: 20, featherRows: 10, ballLat: 3, ballLon: 6 },
  export: { lathe: 24, small: 12, tubeSides: 4, tubeSteps: 32, featherRows: 14, ballLat: 4, ballLon: 8 },
} as const;

function baseMeshes(base: DecorBase, detail: DecorDetail, add: (material: DecorMaterial, mesh: MeshOut) => void) {
  const info = decorTemplateInfo(base.template);
  const sx = (base.diameter * 100) / info.refDiameter;
  const sz = (base.height * 100) / info.refHeight;
  const d = DETAIL[detail];
  const gold = new MeshOut();
  switch (base.template) {
    case 'vase_spiral': {
      lathe(gold, SPIRAL_LOWER, sx, sz, d.lathe);
      lathe(gold, SPIRAL_UPPER, sx, sz, d.lathe);
      for (let i = 0; i < 8; i++) {
        const pts: V3[] = [];
        for (let k = 0; k <= d.tubeSteps; k++) {
          const t = k / d.tubeSteps;
          const r = ((2.6 + 1.95 * Math.sin(Math.PI * t)) / 100) * sx;
          const a = (i / 8) * Math.PI * 2 + Math.PI * 2 * t;
          pts.push([r * Math.cos(a), r * Math.sin(a), ((21 + 21.7 * t) / 100) * sz]);
        }
        tube(gold, pts, 0.0028 * sx, d.tubeSides);
      }
      add('gold', gold);
      break;
    }
    case 'vase_fluted':
      lathe(gold, FLUTED, sx, sz, d.lathe, { flutes: { count: 28, depth: 0.045, from: 54, to: 71 } });
      add('gold', gold);
      break;
    case 'vase_ornate':
      lathe(gold, ORNATE, sx, sz, d.lathe);
      add('gold', gold);
      break;
    case 'vase_crystal': {
      const crystal = new MeshOut();
      lathe(crystal, CRYSTAL_FOOT, sx, sz, d.lathe, { flutes: { count: 20, depth: 0.06, from: 1, to: 15 } });
      lathe(crystal, CRYSTAL_TRUMPET, sx, sz, d.lathe, { flutes: { count: 20, depth: 0.06, from: 38, to: 62.5 } });
      for (const z of CRYSTAL_BALLS) facetedBall(crystal, [0, 0, (z / 100) * sz], 0.0325 * sx, 0.85 * (sz / sx), d.ballLat, d.ballLon);
      for (const [a, b] of CRYSTAL_COLLARS) lathe(gold, [[0, a], [1.9, a], [1.9, b], [0, b]], sx, sz, d.small);
      add('crystal', crystal);
      add('gold', gold);
      break;
    }
    case 'candelabra_rods': {
      const acrylic = new MeshOut();
      const chrome = new MeshOut();
      const wax = new MeshOut();
      const flame = new MeshOut();
      lathe(acrylic, [[0, 0], [14, 0], [14, 1.2], [0, 1.2]], sx, sz, d.lathe);
      for (const [px, py, level] of CANDLE_RODS) {
        const at: [number, number] = [(px / 100) * sx, (py / 100) * sx];
        const top = CANDLE_TOPS[level];
        const gh = 24.5;
        const rt = top - gh - 3.5;
        lathe(acrylic, [[1.1, 1.2], [1.1, rt]], sx, sz, d.small, { at });
        lathe(chrome, [[0, 1.2], [1.4, 1.2], [1.4, 2.6], [0, 2.6]], sx, sz, d.small, { at });
        lathe(acrylic, [[0, rt + 0.3], [1.2, rt + 0.5], [1.7, rt + 1.2], [1.2, rt + 1.9], [0, rt + 2.1]], sx, sz, d.small, { at });
        lathe(acrylic, [[0, rt + 2.65], [3.4, rt + 2.65], [3.4, rt + 3.35], [0, rt + 3.35]], sx, sz, d.small, { at });
        lathe(acrylic, [[3.4, rt + 3.5], [3.4, top]], sx, sz, d.small, { at });
        lathe(wax, [[0, rt + 4], [1.1, rt + 4], [1.1, top + 0.5], [0, top + 0.5]], sx, sz, d.small, { at });
        lathe(flame, [[0, top + 1], [0.7, top + 1.6], [0, top + 3.8]], sx, sz, d.small, { at });
      }
      add('acrylic', acrylic);
      add('chrome', chrome);
      add('wax', wax);
      add('flame', flame);
      break;
    }
    default:
      break;
  }
}

/** Pióro: oś wygięta od pionu (t0) do końca (t0 + bend), chorągiewka z frędzlami opadająca na boki. */
function featherMesh(out: MeshOut, origin: V3, angle: number, t0: number, bend: number, r0: number, length: number, width: number, rows: number) {
  const { p, a } = featherLine(t0, t0 + bend, length, rows);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const k = 0.9 * width;
  const grid: V3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const e = vane(t);
    // Goła stosina u nasady; dalej chorągiewka z frędzlami (co drugi rząd krótsza).
    const half = e ? 0.5 * e * (r % 2 ? 0.74 : 1) : 0.004 / width;
    const [cx, cy] = p[r];
    const th = a[r];
    const row: V3[] = [];
    for (const u of [-half, 0, half]) {
      const X = r0 + cx + Math.cos(th) * k * u * u;
      const Y = cy - Math.sin(th) * k * u * u;
      const L = u * width;
      row.push([origin[0] + ux * X - uy * L, origin[1] + uy * X + ux * L, origin[2] + Y]);
    }
    grid.push(row);
  }
  surface(out, grid, false);
}

const partsCache = new Map<string, DecorPart[]>();

/** Bryły kompozycji (według materiałów i kolorów) w układzie kompozycji; wynik zapamiętany dla tych samych ustawień. */
export function decorParts(config: DecorConfig, detail: DecorDetail = 'editor'): DecorPart[] {
  const key = `${decorCanonical(config)}|${detail}`;
  const cached = partsCache.get(key);
  if (cached) return cached;
  const groups = new Map<string, { material: DecorMaterial; color: string; mesh: MeshOut[] }>();
  const add = (material: DecorMaterial, mesh: MeshOut, color?: string) => {
    if (!mesh.pos.length) return;
    const c = color ?? (material === 'feather' ? '#f6f3ec' : DECOR_MATERIALS[material].color);
    const id = `${material}:${c}`;
    const group = groups.get(id) ?? { material, color: c, mesh: [] };
    group.mesh.push(mesh);
    groups.set(id, group);
  };
  baseMeshes(config.base, detail, add);
  const layout = decorLayout(config);
  if (layout.mouth && config.plume) {
    const origin: V3 = [0, 0, layout.mouth.z];
    const rows = DETAIL[detail].featherRows;
    const meshes = config.plume.items.map(() => new MeshOut());
    layout.feathers.forEach((f, idx) => {
      const layer = layout.layers[f.layer];
      const jt = ((idx * 53 + f.layer * 17) % 11) / 11 - 0.5;
      const t0 = Math.max(0, layer.t0 + 0.08 * jt);
      const bend = layer.bend + 0.25 * jt;
      const off = (f.layer * 0.618) % 1;
      const angle = ((f.index + off) / layer.count) * Math.PI * 2 + 0.12 * jt;
      const length = config.plume!.items[f.item].length;
      featherMesh(meshes[f.item], origin, angle, t0, bend, layer.r0, length, featherWidth(length), rows);
    });
    config.plume.items.forEach((item, i) => add('feather', meshes[i], item.color));
  }
  const parts: DecorPart[] = [];
  for (const group of groups.values()) {
    const pos = group.mesh.flatMap((m) => m.pos);
    const nrm = group.mesh.flatMap((m) => m.nrm);
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k]);
        max[k] = Math.max(max[k], pos[i + k]);
      }
    }
    const look = group.material === 'feather'
      ? { color: group.color, opacity: 1, metallic: 0, roughness: 0.9 }
      : DECOR_MATERIALS[group.material];
    parts.push({
      material: group.material, color: group.color, opacity: look.opacity, metallic: look.metallic, roughness: look.roughness,
      doubleSided: group.material === 'feather' || group.material === 'acrylic' || group.material === 'crystal',
      positions: new Float32Array(pos), normals: new Float32Array(nrm), min, max,
    });
  }
  if (partsCache.size > 48) partsCache.delete(partsCache.keys().next().value as string);
  partsCache.set(key, parts);
  return parts;
}

// MARK: GLB dla wizualizatora

/**
 * Model kompozycji jako GLB (glTF 2.0) w układzie modeli z karty sprzętu (`cad-service models.convert_model`): metry, Y w górę,
 * przód +Z, środek podstawy w 0,0,0. Materiały PBR (kolor, metaliczność, chropowatość, przezroczystość), ściany pióra i kloszy
 * dwustronne. Wizualizator stawia go zamiast bryły zastępczej (`geometry._model_key`) w Capture, GLB, USDZ i widokach.
 */
export function decorGlb(config: DecorConfig, name = 'Kompozycja'): Uint8Array {
  const parts = decorParts(config, 'export');
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  const primitives: Record<string, unknown>[] = [];
  const view = (data: Float32Array) => {
    const bytes = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    chunks.push(bytes);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target: 34962 });
    offset += bytes.byteLength;
    return bufferViews.length - 1;
  };
  for (const part of parts) {
    // Układ kompozycji (x przód, y lewo, z góra) → glTF (x = lewo, y = góra, z = przód).
    const count = part.positions.length / 3;
    const both = part.doubleSided ? 2 : 1;
    const pos = new Float32Array(count * 3 * both);
    const nrm = new Float32Array(count * 3 * both);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = part.positions[i * 3 + 1];
      pos[i * 3 + 1] = part.positions[i * 3 + 2];
      pos[i * 3 + 2] = part.positions[i * 3];
      nrm[i * 3] = part.normals[i * 3 + 1];
      nrm[i * 3 + 1] = part.normals[i * 3 + 2];
      nrm[i * 3 + 2] = part.normals[i * 3];
    }
    if (both === 2) {
      // Druga strona: trójkąty w odwrotnej kolejności wierzchołków, normalne przeciwne.
      for (let t = 0; t < count / 3; t++) {
        for (let v = 0; v < 3; v++) {
          const src = t * 3 + (2 - v);
          const dst = count + t * 3 + v;
          for (let k = 0; k < 3; k++) {
            pos[dst * 3 + k] = pos[src * 3 + k];
            nrm[dst * 3 + k] = -nrm[src * 3 + k];
          }
        }
      }
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k]);
        max[k] = Math.max(max[k], pos[i + k]);
      }
    }
    const vp = view(pos);
    const vn = view(nrm);
    accessors.push({ bufferView: vp, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
    accessors.push({ bufferView: vn, componentType: 5126, count: nrm.length / 3, type: 'VEC3' });
    const rgb = [1, 3, 5].map((i) => parseInt(part.color.slice(i, i + 2), 16) / 255);
    materials.push({
      name: part.material === 'feather' ? `pióra ${part.color}` : DECOR_MATERIALS[part.material].label,
      pbrMetallicRoughness: { baseColorFactor: [...rgb, part.opacity], metallicFactor: part.metallic, roughnessFactor: part.roughness },
      ...(part.opacity < 1 ? { alphaMode: 'BLEND' } : {}),
      ...(part.material === 'flame' ? { emissiveFactor: [1, 0.55, 0.1] } : {}),
    });
    primitives.push({ attributes: { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 }, material: materials.length - 1, mode: 4 });
  }
  const binLength = offset;
  const json = {
    asset: { version: '2.0', generator: 'Mavinci — kompozycje dekoracji' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: name.slice(0, 120) }],
    meshes: [{ name: name.slice(0, 120), primitives }], materials, accessors, bufferViews, buffers: [{ byteLength: binLength }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPadded = Math.ceil(jsonBytes.length / 4) * 4;
  const binPadded = Math.ceil(binLength / 4) * 4;
  const total = 12 + 8 + jsonPadded + 8 + binPadded;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonPadded, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  for (let i = 20 + jsonBytes.length; i < 20 + jsonPadded; i++) out[i] = 0x20;
  const binStart = 20 + jsonPadded;
  dv.setUint32(binStart, binPadded, true);
  dv.setUint32(binStart + 4, 0x004e4942, true);
  let at = binStart + 8;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/** Wymiary kompozycji tekstem (konfigurator, panel elementu): „Ø 1,10 m, wierzch 0,90 m nad blatem, końce piór 0,65 m”. */
export function decorDimensionsText(config: DecorConfig): string {
  const info = decorInfo(config);
  if (!info.plume) return `${config.base.name}: wysokość ${cm(config.base.height)}, Ø ${cm(config.base.diameter)}`;
  return `Ø ${metresText(info.plume.diameter)}, wierzch ${metresText(info.plume.top)} nad blatem, końce piór ${metresText(info.plume.low)}`;
}
