import {
  GRAPHIC_PATH, SCREEN_FITS, SCREEN_LAYOUT_LIMITS, SCREEN_LAYOUT_PARAMS, VIDEO_KINDS, VIDEO_PATH, itemGraphic, itemSpan, itemSpanGaps, itemVideo,
  type SceneCatalogEntry, type SceneItem, type SceneKind, type SceneParamValue, type ScreenFit,
} from './visualizationScene';
import { itemScreen, screenSpans } from './visualizationSolids';

/*
 * Makieta ekranu LED (u496, docs/wizualizator.md → „Makieta ekranu LED”): ekran (albo wspólny obraz kilku ekranów — u461)
 * z kabinetami, rozdzielczość z karty kabinetu („Wizualizacja” → rozdzielczość kabinetu, np. 192 × 192 px na 50 × 50 cm —
 * 384 px na metr), ułożenie materiału (`visualizationScene.ts` → `SCREEN_FITS`), skala piksel do piksela, przycięcie i czarne pola,
 * najmniejszy czytelny tekst i odległość oglądania. Te same zasady i teksty na Macu (`ScreenMockup.swift`) i w linku dla klienta.
 */

/** Ułożenie materiału: sposób, skala [%] (tylko `scale`; 100 — piksel materiału na piksel ekranu), przesunięcie środka. */
export interface ScreenLayout {
  fit: ScreenFit;
  scale: number;
  /** Przesunięcie środka materiału od środka ekranu: w częściach szerokości (w prawo) i wysokości (w dół) ekranu. */
  x: number;
  y: number;
}

export const SCREEN_LAYOUT_DEFAULT: ScreenLayout = { fit: 'fill', scale: 100, x: 0, y: 0 };

/** Oryginał materiału: grafika (albo klatka wideo), wideo i rozmiar [px]. */
export interface ScreenSource {
  image: string;
  video: string | null;
  width: number;
  height: number;
}

/** Ekran w makiecie: część płótna (od lewej, od góry, do prawej, do dołu — 0–1) i kabinety ekranu LED. */
export interface ScreenPanel {
  id: string;
  name: string;
  kind: SceneKind;
  rect: [number, number, number, number];
  /** Kabinety w poziomie i w pionie (ekran LED); `null` — inny ekran (telewizor, ścianka). */
  cabinets: { cols: number; rows: number } | null;
  /** Front [m]. */
  width: number;
  height: number;
}

/** Ekran do makiety: jeden ekran LED albo wspólny obraz kilku ekranów (z co najmniej jednym ekranem LED). */
export interface ScreenGroup {
  /** `item:<id>` albo `span:<klucz>|<grafika>`. */
  key: string;
  panels: ScreenPanel[];
  /** Płótno ekranu [m]: szerokość i wysokość (ekrany obok siebie bez przerw). */
  size: [number, number];
  /** Rozdzielczość płótna [px] z kabinetów; `null` — brak rozdzielczości kabinetu na karcie sprzętu. */
  pixels: [number, number] | null;
  /** Rozstaw pikseli [mm] (pierwszy ekran LED z rozdzielczością). */
  pitch: number | null;
  /**
   * Wspólny obraz kilku ekranów (u497): największa przerwa między ekranami obok siebie [m] (0 — stykają się) i czy obraz ją
   * uwzględnia (`image_gaps` — ekrany w miejscach jak w przestrzeni, płótno z przerwami).
   */
  gap: number;
  gaps: boolean;
  /** Grafika i wideo na ekranie teraz (po ułożeniu — złożone w rozdzielczości ekranu). */
  image: string;
  video: string | null;
  layout: ScreenLayout | null;
  source: ScreenSource | null;
}

/** Wysokość znaku czytelnego na ekranie LED [px ekranu] — orientacyjnie (cyfry i wielkie litery). */
export const SCREEN_TEXT_PX = 10;
/** Złożenie w rozdzielczości ekranu: największy bok grafiki (serwer — PNG do 4096 px) i wideo (MP4, do 4K). */
export const SCREEN_BAKE = { imageMax: 4096, videoMax: 3840 } as const;
/** Materiał przy wgrywaniu (u496): dłuższy bok jak rozdzielczość ekranu LED, od 1920 do 3840 px. */
export const SCREEN_UPLOAD = { min: 1920, max: 3840 } as const;

const number = (value: SceneParamValue | undefined, fallback: number) => {
  const n = Number(value);
  return value === undefined || value === '' || !Number.isFinite(n) ? fallback : n;
};
const cabinetsOf = (item: SceneItem) => ({
  cols: Math.max(1, Math.round(number(item.params.cols, 8))),
  rows: Math.max(1, Math.round(number(item.params.rows, 5))),
});

/** Ułożenie zapisane na ekranie; `null` — bez ułożenia (materiał wypełnia ekran). */
export function itemLayout(item: Pick<SceneItem, 'params'>): ScreenLayout | null {
  const fit = item.params.layout_fit;
  if (typeof fit !== 'string' || !(SCREEN_FITS as readonly string[]).includes(fit)) return null;
  const scale = number(item.params.layout_scale, 100);
  return {
    fit: fit as ScreenFit,
    scale: Math.min(SCREEN_LAYOUT_LIMITS.scaleMax, Math.max(SCREEN_LAYOUT_LIMITS.scaleMin, scale)),
    x: number(item.params.layout_x, 0),
    y: number(item.params.layout_y, 0),
  };
}

/** Oryginał materiału ułożonego na ekranie; `null` — bez ułożenia. */
export function itemSource(item: Pick<SceneItem, 'params'>): ScreenSource | null {
  if (!itemLayout(item)) return null;
  const { source_image: image, source_video: video, source_w: w, source_h: h } = item.params;
  if (typeof image !== 'string' || !GRAPHIC_PATH.test(image)) return null;
  const width = Number(w);
  const height = Number(h);
  if (!(width >= 1) || !(height >= 1)) return null;
  return { image, video: typeof video === 'string' && VIDEO_PATH.test(video) ? video : null, width: Math.round(width), height: Math.round(height) };
}

/** Gęstość pikseli ekranu LED [px/m] w poziomie i w pionie z karty kabinetu; `null` — brak danych. */
function density(entry: SceneCatalogEntry | null): [number, number] | null {
  const px = entry?.led_px;
  const size = entry?.size_m;
  if (!px || !size || !(px.w > 0) || !(px.h > 0) || !(size.w > 0) || !(size.h > 0)) return null;
  return [px.w / size.w, px.h / size.h];
}

/**
 * Ekrany do makiety: ekran LED z grafiką (bez wspólnego obrazu) i wspólne obrazy ekranów (`image_span`) z co najmniej jednym
 * ekranem LED. Kolejność — pierwszy element zestawu w scenie.
 */
export function screenGroups(items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null): ScreenGroup[] {
  const spans = screenSpans(items, entryOf);
  const sets = new Map<string, SceneItem[]>();
  for (const item of items) {
    const image = itemGraphic(item);
    if (!image) continue;
    const span = itemSpan(item);
    if (!span && item.kind !== 'led_wall') continue;
    const key = span ? `span:${span}|${image}` : `item:${item.id}`;
    sets.set(key, [...(sets.get(key) ?? []), item]);
  }
  const out: ScreenGroup[] = [];
  for (const [key, members] of sets) {
    if (!members.some((item) => item.kind === 'led_wall')) continue;
    const panels: ScreenPanel[] = [];
    let size: [number, number] | null = null;
    for (const item of members) {
      const screen = itemScreen(item, entryOf(item));
      if (!screen || !(screen.width > 0) || !(screen.height > 0)) continue;
      const cabinets = item.kind === 'led_wall' ? cabinetsOf(item) : null;
      if (key.startsWith('span:')) {
        const part = spans.get(item.id);
        if (!part) continue;
        size = [part.canvas[0], part.canvas[1]];
        panels.push({
          id: item.id, name: item.name, kind: item.kind, rect: [part.part[0], 1 - part.part[3], part.part[2], 1 - part.part[1]],
          cabinets, width: screen.width, height: screen.height,
        });
      } else {
        size = [screen.width, screen.height];
        panels.push({ id: item.id, name: item.name, kind: item.kind, rect: [0, 0, 1, 1], cabinets, width: screen.width, height: screen.height });
      }
    }
    if (!panels.length || !size) continue;
    let pixels: [number, number] | null = null;
    let pitch: number | null = null;
    for (const panel of panels) {
      if (panel.kind !== 'led_wall') continue;
      const item = members.find((m) => m.id === panel.id)!;
      const d = density(entryOf(item));
      if (!d) continue;
      pixels = [Math.max(1, Math.round(size[0] * d[0])), Math.max(1, Math.round(size[1] * d[1]))];
      pitch = 1000 / d[0];
      break;
    }
    const first = members.find((item) => itemLayout(item)) ?? members[0];
    const gap = key.startsWith('span:') ? Math.max(0, ...panels.map((panel) => spans.get(panel.id)?.gap ?? 0)) : 0;
    out.push({
      key, panels, size, pixels, pitch, gap, gaps: members.some(itemSpanGaps),
      image: itemGraphic(first)!, video: members.map(itemVideo).find((v): v is string => !!v) ?? null,
      layout: itemLayout(first), source: itemSource(first),
    });
  }
  return out;
}

/**
 * Środek zbliżenia (u497): wybrane miejsce na ekranie, a w przerwie między ekranami (wspólny obraz z przerwami) albo poza
 * ekranami — środek najbliższego ekranu (na wysokości wybranego miejsca).
 */
export function closeupCenter(group: ScreenGroup, center: [number, number]): [number, number] {
  let best = center;
  let distance = Infinity;
  for (const { rect: [a, b, c, d] } of group.panels) {
    const dx = Math.max(a - center[0], 0, center[0] - c);
    const dy = Math.max(b - center[1], 0, center[1] - d);
    if (dx === 0 && dy === 0) return center;
    if (dx * dx + dy * dy < distance) {
      distance = dx * dx + dy * dy;
      best = [(a + c) / 2, Math.min(d, Math.max(b, center[1]))];
    }
  }
  return best;
}

/** Ekran do makiety z tym elementem; `null` — element nie jest ekranem LED z grafiką ani częścią takiego wspólnego obrazu. */
export function screenGroupOf(items: SceneItem[], entryOf: (item: SceneItem) => SceneCatalogEntry | null, itemId: string): ScreenGroup | null {
  return screenGroups(items, entryOf).find((group) => group.panels.some((panel) => panel.id === itemId)) ?? null;
}

/** Elementy z przerwami między ekranami wspólnego obrazu włączonymi albo wyłączonymi (u497) — dla ekranów z `ids`. */
export function withSpanGaps(items: SceneItem[], ids: string[], gaps: boolean): SceneItem[] {
  const chosen = new Set(ids);
  return items.map((item) => {
    if (!chosen.has(item.id) || !itemSpan(item)) return item;
    const params = { ...item.params };
    if (gaps) params.image_gaps = true;
    else delete params.image_gaps;
    return { ...item, params };
  });
}

/**
 * Piksele płótna, do których odnosi się skala: rozdzielczość ekranu, a bez niej — płótno o dłuższym boku 1920 px w proporcjach
 * ekranu (skala orientacyjna).
 */
export function screenBase(group: Pick<ScreenGroup, 'pixels' | 'size'>): [number, number] {
  if (group.pixels) return group.pixels;
  const [w, h] = group.size;
  return w >= h ? [1920, Math.max(1, Math.round((1920 * h) / w))] : [Math.max(1, Math.round((1920 * w) / h)), 1920];
}

/** Skala materiału [piksele ekranu na piksel materiału] dla ułożenia. */
export function layoutFactor(layout: ScreenLayout, material: [number, number], base: [number, number]): number {
  const [mw, mh] = material;
  const [bw, bh] = base;
  if (layout.fit === 'fill') return Math.max(bw / mw, bh / mh);
  if (layout.fit === 'fit') return Math.min(bw / mw, bh / mh);
  return layout.scale / 100;
}

/**
 * Prostokąt materiału na płótnie `target` [px] (lewo, góra, szerokość, wysokość) — płótno o proporcjach ekranu w dowolnej
 * rozdzielczości (podgląd, złożenie w rozdzielczości ekranu albo mniejszej). Lewy górny róg materiału na pełnym pikselu ekranu
 * (`base`) — przy skali 1:1 piksel materiału trafia dokładnie w piksel ekranu, bez rozmycia.
 */
export function layoutRect(layout: ScreenLayout, material: [number, number], base: [number, number], target: [number, number]) {
  const k = layoutFactor(layout, material, base);
  const w = material[0] * k;
  const h = material[1] * k;
  const x = Math.round(base[0] * (0.5 + layout.x) - w / 2);
  const y = Math.round(base[1] * (0.5 + layout.y) - h / 2);
  const sx = target[0] / base[0];
  const sy = target[1] / base[1];
  return { x: x * sx, y: y * sy, w: w * sx, h: h * sy };
}

/** Ułożenie przy zmianie sposobu: własna skala zaczyna od skali poprzedniego sposobu (materiał nie skacze). */
export function withFit(layout: ScreenLayout, fit: ScreenFit, material: [number, number], base: [number, number]): ScreenLayout {
  if (fit === layout.fit) return layout;
  if (fit !== 'scale') return { ...layout, fit };
  const scale = Math.round(layoutFactor(layout, material, base) * 1000) / 10;
  return { ...layout, fit, scale: Math.min(SCREEN_LAYOUT_LIMITS.scaleMax, Math.max(SCREEN_LAYOUT_LIMITS.scaleMin, scale)) };
}

/** Przesunięcie do brzegu: `-1` — lewa / górna krawędź materiału przy krawędzi ekranu, `0` — środek, `1` — prawa / dolna. */
export function alignedShift(layout: ScreenLayout, material: [number, number], base: [number, number], horizontal: -1 | 0 | 1, vertical: -1 | 0 | 1): ScreenLayout {
  const k = layoutFactor(layout, material, base);
  const fx = (material[0] * k) / base[0];
  const fy = (material[1] * k) / base[1];
  const clamp = (v: number) => Math.round(Math.min(SCREEN_LAYOUT_LIMITS.shift, Math.max(-SCREEN_LAYOUT_LIMITS.shift, v)) * 1e6) / 1e6 || 0;
  return { ...layout, x: clamp((horizontal * (1 - fx)) / 2), y: clamp((vertical * (1 - fy)) / 2) };
}

/** Wymiary złożenia: płótno ekranu zmniejszone do `max` px na dłuższym boku; `even` — liczby parzyste (wideo H.264). */
export function bakeSize(pixels: [number, number], max: number, even = false): [number, number] {
  const scale = Math.min(1, max / Math.max(pixels[0], pixels[1]));
  const round = (v: number) => (even ? Math.max(2, Math.round((v * scale) / 2) * 2) : Math.max(1, Math.round(v * scale)));
  return [round(pixels[0]), round(pixels[1])];
}

/** Ułożenie bez zmian względem materiału wypełniającego ekran — zapis bez składania (oryginał wraca na ekran). */
export const isDefaultLayout = (layout: ScreenLayout) => layout.fit === 'fill' && Math.abs(layout.x) < 1e-6 && Math.abs(layout.y) < 1e-6;

/**
 * Parametry elementu po ułożeniu: złożona grafika (i wideo — tylko ekrany z wideo), oryginał i ułożenie; `null` w `layout` —
 * powrót do oryginału bez ułożenia.
 */
export function withScreenLayout(
  item: Pick<SceneItem, 'kind' | 'params'>,
  result: { image: string; video: string | null; source: ScreenSource; layout: ScreenLayout | null; gaps?: boolean },
): Record<string, SceneParamValue> {
  const params: Record<string, SceneParamValue> = { ...item.params };
  for (const key of SCREEN_LAYOUT_PARAMS) delete params[key];
  // Przerwy między ekranami wspólnego obrazu (u497) — tylko ekrany ze wspólnym obrazem.
  if (result.gaps !== undefined && typeof params.image_span === 'string') {
    if (result.gaps) params.image_gaps = true;
    else delete params.image_gaps;
  }
  const withVideo = VIDEO_KINDS.includes(item.kind) && typeof item.params.video === 'string';
  params.image = result.image;
  if (withVideo && result.video) params.video = result.video;
  else delete params.video;
  if (!result.layout) return params;
  params.layout_fit = result.layout.fit;
  if (result.layout.fit === 'scale') params.layout_scale = Math.round(result.layout.scale * 10) / 10;
  const x = Math.round(result.layout.x * 1e6) / 1e6;
  const y = Math.round(result.layout.y * 1e6) / 1e6;
  if (x !== 0) params.layout_x = x;
  if (y !== 0) params.layout_y = y;
  params.source_image = result.source.image;
  if (withVideo && result.source.video) params.source_video = result.source.video;
  params.source_w = result.source.width;
  params.source_h = result.source.height;
  return params;
}

/**
 * Dłuższy bok materiału przy wgrywaniu na ekrany (u496): rozdzielczość ekranu LED (albo wspólnego obrazu zaznaczonych ekranów)
 * od 1920 do 3840 px; bez ekranu LED z rozdzielczością kabinetu — 1920 px.
 */
export function uploadLongEdge(items: SceneItem[], ids: string[], entryOf: (item: SceneItem) => SceneCatalogEntry | null): number {
  const chosen = new Set(ids);
  const probe = items.filter((item) => chosen.has(item.id)).map((item) => ({
    ...item, params: { ...item.params, image: 'grafika/0000000000000000.png', ...(ids.length > 1 ? { image_span: 'u496' } : {}) },
  }));
  let long = 0;
  for (const group of screenGroups(probe, entryOf)) {
    if (group.pixels) long = Math.max(long, group.pixels[0], group.pixels[1]);
  }
  return long ? Math.min(SCREEN_UPLOAD.max, Math.max(SCREEN_UPLOAD.min, long)) : SCREEN_UPLOAD.min;
}

// MARK: Opis skali (makieta w edytorze i w linku dla klienta)

/** Liczba po polsku: najwyżej `digits` miejsc po przecinku, bez zbędnych zer, bez spacji tysięcy. */
export function screenNumber(value: number, digits = 2): string {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return String(Object.is(rounded, -0) ? 0 : rounded).replace('.', ',');
}

const cabinetsWord = (n: number) => (n === 1 ? 'kabinet' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'kabinety' : 'kabinetów');
const screensWord = (n: number) => (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'ekrany' : 'ekranów');

export interface ScreenInfoLine {
  label: string;
  value: string;
  /** `warn` — do sprawdzenia (np. materiał powiększony), `ok` — piksel w piksel. */
  tone?: 'warn' | 'ok';
}

/** Część materiału poza ekranem (z każdej strony, 0–1) i część ekranu bez materiału (czarne pola, 0–1). */
export function layoutCoverage(layout: ScreenLayout, material: [number, number], base: [number, number]) {
  const r = layoutRect(layout, material, base, base);
  const cut = {
    left: Math.max(0, -r.x) / r.w, right: Math.max(0, r.x + r.w - base[0]) / r.w,
    top: Math.max(0, -r.y) / r.h, bottom: Math.max(0, r.y + r.h - base[1]) / r.h,
  };
  const iw = Math.max(0, Math.min(base[0], r.x + r.w) - Math.max(0, r.x));
  const ih = Math.max(0, Math.min(base[1], r.y + r.h) - Math.max(0, r.y));
  return { cut, black: 1 - (iw * ih) / (base[0] * base[1]) };
}

/** Opis ekranu i skali materiału: ekran, rozdzielczość, materiał, skala, przycięcie, czarne pola, tekst, odległość oglądania. */
export function screenInfoLines(group: ScreenGroup, layout: ScreenLayout, material: [number, number], video: boolean): ScreenInfoLine[] {
  const lines: ScreenInfoLine[] = [];
  const [w, h] = group.size;
  const metres = `${screenNumber(w)} × ${screenNumber(h)} m`;
  if (group.panels.length === 1 && group.panels[0].cabinets) {
    const { cols, rows } = group.panels[0].cabinets;
    lines.push({ label: 'Ekran', value: `${metres} · ${cols} × ${rows} ${cabinetsWord(cols * rows)}` });
  } else {
    lines.push({ label: 'Ekran', value: `${group.panels.length} ${screensWord(group.panels.length)} jako jeden obraz · ${metres}` });
  }
  // Przerwy między ekranami wspólnego obrazu (u497).
  const gapped = group.panels.length > 1 && group.gap > 0.01;
  if (gapped) {
    lines.push({
      label: 'Przerwy między ekranami',
      value: group.gaps
        ? `uwzględnione — do ${screenNumber(group.gap)} m; obraz ciągły jak w przestrzeni, w przerwach niewidoczny`
        : `pominięte — ekrany obok siebie jak jedno wyjście procesora (przerwa do ${screenNumber(group.gap)} m)`,
    });
  }
  if (group.pixels) {
    // Rozstaw jak w nazwach kabinetów (Mavinci LIVE → ekran LED: „500×500 P2,6” — 192 px na 500 mm).
    const pitch = group.pitch ? screenNumber(group.pitch, 1) : null;
    lines.push({
      label: gapped && group.gaps ? 'Rozdzielczość płótna (z przerwami)' : 'Rozdzielczość ekranu',
      value: `${group.pixels[0]} × ${group.pixels[1]} px${pitch ? ` · rozstaw pikseli ${pitch} mm (P${pitch})` : ''}`,
    });
  } else {
    lines.push({ label: 'Rozdzielczość ekranu', value: 'nieznana — uzupełnij rozdzielczość kabinetu na karcie sprzętu (zakładka „Wizualizacja”)', tone: 'warn' });
  }
  lines.push({ label: 'Materiał', value: `${material[0]} × ${material[1]} px${video ? ' · wideo' : ''}` });
  const base = screenBase(group);
  const k = layoutFactor(layout, material, base);
  if (group.pixels) {
    if (Math.abs(k - 1) <= 0.02) {
      lines.push({ label: 'Skala', value: 'piksel w piksel (1 px materiału = 1 px ekranu)', tone: 'ok' });
    } else if (k < 1) {
      lines.push({ label: 'Skala', value: `pomniejszony ×${screenNumber(k)} — drobne detale i tekst tracą ostrość`, tone: k < 0.75 ? 'warn' : undefined });
    } else {
      lines.push({
        label: 'Skala', value: `powiększony ×${screenNumber(k)} — obraz miększy; najlepiej materiał ${group.pixels[0]} × ${group.pixels[1]} px`,
        tone: k > 1.25 ? 'warn' : undefined,
      });
    }
  } else {
    lines.push({ label: 'Skala', value: `${screenNumber(k * 100, 0)}% (orientacyjnie — bez rozdzielczości ekranu)` });
  }
  const { cut, black } = layoutCoverage(layout, material, base);
  const sides = ([['z lewej', cut.left], ['z prawej', cut.right], ['u góry', cut.top], ['u dołu', cut.bottom]] as const)
    .filter(([, v]) => v > 0.005).map(([text, v]) => `${text} ${screenNumber(v * 100, 0)}%`);
  if (sides.length) lines.push({ label: 'Przycięte', value: `${sides.join(', ')} materiału` });
  if (black > 0.005) lines.push({ label: 'Czarne pola', value: `${screenNumber(black * 100, 0)}% ekranu` });
  if (group.pixels && group.pitch) {
    const cm = (SCREEN_TEXT_PX * group.pitch) / 10;
    lines.push({ label: 'Najmniejszy czytelny tekst', value: `ok. ${SCREEN_TEXT_PX} px ekranu = ${screenNumber(cm, 1)} cm wysokości = ${screenNumber(SCREEN_TEXT_PX / k, 0)} px w materiale` });
    lines.push({ label: 'Odległość oglądania', value: `od ok. ${screenNumber(group.pitch, 1)} m (1 m na każdy mm rozstawu pikseli)` });
  }
  return lines;
}
