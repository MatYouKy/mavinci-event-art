/*
 * Grupy i zaznaczenie wielu elementów w edytorze wizualizacji (CRM; Mac — kopia reguł w `Visualizations/VisualizationGroups.swift`):
 * - grupy elementu to ścieżka `SceneItem.groups` od najwyższej do najniższej (grupy w grupach); nazwy — `scene.groupNames`;
 * - kliknięcie zaznacza całą najwyższą grupę albo sam element, jednostki zaznaczenia to największe w całości zaznaczone grupy
 *   i pojedyncze elementy poza nimi;
 * - grupowanie (⌘G) i rozgrupowanie (⇧⌘G);
 * - wyrównanie i rozmieszczanie w równych odstępach w układzie osi symetrii (w poprzek — patrząc ze sceny, w głąb — od sceny),
 *   wyśrodkowanie na osi, powielanie zaznaczenia (także grup, w kilku kopiach) i odbicie względem osi;
 * - biblioteka grup (tabela `visualization_blocks`): zaznaczenie w układzie grupy względem osi sceny i wstawienie w innej
 *   wizualizacji względem jej osi.
 * Jednostka (grupa) przesuwa się w całości — układ elementów w grupie się nie zmienia.
 */

import { axisCoords, mirrorItem, mirroredName } from './visualizationLayout';
import {
  LOCKED_HEIGHT_KINDS, SCENE_GROUP_MAX_DEPTH, normalizeDegrees, remapScreenMirrors, sceneItemShape, sceneKindInfo, withItemDmx, type SceneAxis,
  type SceneCatalogEntry, type SceneItem, type SceneKind, type SceneShape,
} from './visualizationScene';

export const groupPath = (item: SceneItem): string[] => item.groups ?? [];

/**
 * Kopia elementu (powielanie, biblioteka grup): bez blokady (u461) i z nowym kluczem wspólnego obrazu ekranów (`image_span`) —
 * kopie ekranów mają swój wspólny obraz, nie dołączają do oryginałów (`spans` — klucze w tej kopii: stary → nowy).
 */
function freshCopy(item: SceneItem, spans: Map<string, string>, newId: () => string): SceneItem {
  const out = { ...item, params: { ...item.params } };
  delete out.locked;
  const span = out.params.image_span;
  if (typeof span === 'string') {
    if (!spans.has(span)) spans.set(span, newId());
    out.params.image_span = spans.get(span)!;
  }
  return out;
}

/** „1 element”, „3 elementy”, „5 elementów”, „22 elementy” (odmiana po polsku). */
export function elementsLabel(n: number): string {
  if (n === 1) return '1 element';
  const tens = n % 100;
  const ones = n % 10;
  return `${n} ${ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? 'elementy' : 'elementów'}`;
}

/** Element z nowymi grupami (pusta ścieżka — poza grupami). */
export function withGroups(item: SceneItem, path: string[]): SceneItem {
  if (path.length) return { ...item, groups: path };
  const copy = { ...item };
  delete copy.groups;
  return copy;
}

/** Kliknięcie elementu: cała najwyższa grupa albo sam element. */
export function clickSelection(items: SceneItem[], id: string): string[] {
  const item = items.find((i) => i.id === id);
  if (!item) return [];
  const top = groupPath(item)[0];
  return top ? items.filter((i) => groupPath(i)[0] === top).map((i) => i.id) : [id];
}

/** Elementy grupy (także z grup w niej). */
export const groupMembers = (items: SceneItem[], group: string): string[] => items.filter((i) => groupPath(i).includes(group)).map((i) => i.id);

export interface SelectionUnit {
  /** Id grupy albo id elementu. */
  key: string;
  group: boolean;
  /** Grupy nad jednostką (od najwyższej). */
  context: string[];
  items: string[];
}

/** Jednostki zaznaczenia: największe w całości zaznaczone grupy i pojedyncze elementy poza nimi (kolejność jak w scenie). */
export function selectionUnits(items: SceneItem[], selection: Iterable<string>): SelectionUnit[] {
  const chosen = new Set(selection);
  const members = new Map<string, string[]>();
  for (const item of items) {
    for (const g of groupPath(item)) {
      const list = members.get(g) ?? [];
      list.push(item.id);
      members.set(g, list);
    }
  }
  const full = (g: string) => (members.get(g) ?? []).every((id) => chosen.has(id));
  const units = new Map<string, SelectionUnit>();
  for (const item of items) {
    if (!chosen.has(item.id)) continue;
    const path = groupPath(item);
    let level = path.length;
    for (let k = 0; k < path.length; k++) {
      if (full(path[k])) { level = k; break; }
    }
    const key = level < path.length ? path[level] : item.id;
    const unit = units.get(key) ?? { key, group: level < path.length, context: path.slice(0, level), items: [] };
    unit.items.push(item.id);
    units.set(key, unit);
  }
  return [...units.values()];
}

/** Zaznaczenie to dokładnie jedna grupa — jej id. */
export function selectedGroup(items: SceneItem[], selection: Iterable<string>): string | null {
  const units = selectionUnits(items, selection);
  return units.length === 1 && units[0].group ? units[0].key : null;
}

export type GroupResult = { items: SceneItem[]; error: null } | { items: null; error: string };

/** ⌘G: jednostki zaznaczenia (co najmniej dwie) w nowej grupie — wewnątrz najgłębszej grupy wspólnej dla wszystkich. */
export function groupSelection(items: SceneItem[], selection: Iterable<string>, groupId: string): GroupResult {
  const units = selectionUnits(items, selection);
  if (units.length < 2) return { items: null, error: 'Zaznacz co najmniej dwa elementy albo grupy (⌘ + kliknięcie).' };
  let common = units[0].context;
  for (const unit of units) {
    let n = 0;
    while (n < common.length && n < unit.context.length && common[n] === unit.context[n]) n++;
    common = common.slice(0, n);
  }
  const unitOf = new Map<string, SelectionUnit>();
  for (const unit of units) for (const id of unit.items) unitOf.set(id, unit);
  const next = items.map((item) => {
    const unit = unitOf.get(item.id);
    if (!unit) return item;
    return withGroups(item, [...common, groupId, ...groupPath(item).slice(unit.context.length)]);
  });
  if (next.some((item) => groupPath(item).length > SCENE_GROUP_MAX_DEPTH)) {
    return { items: null, error: `Najwyżej ${SCENE_GROUP_MAX_DEPTH} poziomów grup w grupach.` };
  }
  return { items: next, error: null };
}

/** ⇧⌘G: rozgrupowanie zaznaczonych grup (największych w całości zaznaczonych) — ich elementy i grupy idą piętro wyżej. */
export function ungroupSelection(items: SceneItem[], selection: Iterable<string>): GroupResult {
  const groups = new Set(selectionUnits(items, selection).filter((u) => u.group).map((u) => u.key));
  if (!groups.size) return { items: null, error: 'Zaznacz całą grupę (kliknięcie elementu grupy zaznacza ją całą).' };
  return { items: dissolve(items, groups), error: null };
}

/** Rozwiązanie grup (elementy zostają na miejscu, grupy nad nimi też). */
export function dissolve(items: SceneItem[], groups: Set<string>): SceneItem[] {
  return items.map((item) => {
    const path = groupPath(item);
    return path.some((g) => groups.has(g)) ? withGroups(item, path.filter((g) => !groups.has(g))) : item;
  });
}

/** Nazwy tylko grup, które są w scenie. */
export function usedGroupNames(items: SceneItem[], names: Record<string, string>): Record<string, string> {
  const used = new Set(items.flatMap(groupPath));
  return Object.fromEntries(Object.entries(names).filter(([g, name]) => used.has(g) && name.trim()));
}

/** Nazwa nowej grupy: „Grupa 1”, „Grupa 2”… (pierwsza wolna). */
export function nextGroupName(names: Record<string, string>, base = 'Grupa'): string {
  const used = new Set(Object.values(names));
  let n = 1;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Nazwa kopii: „Bufet 1” → „Bufet 2” (pierwsza wolna), „Bufet” → „Bufet 2”. */
export function copyName(name: string, used: Set<string>): string {
  const base = name.replace(/\s+\d+$/, '').trim() || name;
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

export interface SceneGroupRow { id: string; name: string; depth: number; parent: string | null; count: number }

/** Drzewo grup do listy „Grupy” (kolejność pierwszego elementu w scenie, grupy w grupach z wcięciem). */
export function groupTree(items: SceneItem[], names: Record<string, string>): SceneGroupRow[] {
  const order: string[] = [];
  const parent = new Map<string, string | null>();
  const count = new Map<string, number>();
  for (const item of items) {
    groupPath(item).forEach((g, k, path) => {
      if (!parent.has(g)) { order.push(g); parent.set(g, k ? path[k - 1] : null); }
      count.set(g, (count.get(g) ?? 0) + 1);
    });
  }
  const rows: SceneGroupRow[] = [];
  const visit = (g: string, depth: number) => {
    rows.push({ id: g, name: names[g] || 'Grupa', depth, parent: parent.get(g) ?? null, count: count.get(g) ?? 0 });
    for (const child of order) if (parent.get(child) === g) visit(child, depth + 1);
  };
  for (const g of order) if (parent.get(g) === null) visit(g, 0);
  return rows;
}

// MARK: Układ (oś symetrii)

export type AlignMode = 'left' | 'across' | 'right' | 'front' | 'along' | 'back';
export type SceneDirection = 'left' | 'right' | 'back' | 'front';

export const ALIGN_MODES: { mode: AlignMode; label: string }[] = [
  { mode: 'left', label: 'Do lewej' }, { mode: 'across', label: 'Do środka (w poprzek)' }, { mode: 'right', label: 'Do prawej' },
  { mode: 'front', label: 'Do przodu (bliżej sceny)' }, { mode: 'along', label: 'Do środka (w głąb)' }, { mode: 'back', label: 'Do tyłu (dalej od sceny)' },
];
export const SCENE_DIRECTIONS: { value: SceneDirection; label: string }[] = [
  { value: 'right', label: 'W prawo (patrząc ze sceny)' }, { value: 'left', label: 'W lewo (patrząc ze sceny)' },
  { value: 'back', label: 'Dalej od sceny' }, { value: 'front', label: 'Bliżej sceny' },
];

type EntryOf = (item: SceneItem) => SceneCatalogEntry | null;
interface Box { across: [number, number]; along: [number, number] }

/** Zakres obrysów elementów (z krzesłami) w układzie osi: w poprzek (w lewo — plus) i w głąb (od sceny). */
export function itemsBox(list: SceneItem[], entryOf: EntryOf, axis: SceneAxis): Box | null {
  if (!list.length) return null;
  const box: Box = { across: [Infinity, -Infinity], along: [Infinity, -Infinity] };
  const add = (x: number, y: number, r = 0) => {
    const c = axisCoords(axis, x, y);
    box.across = [Math.min(box.across[0], c.across - r), Math.max(box.across[1], c.across + r)];
    box.along = [Math.min(box.along[0], c.along - r), Math.max(box.along[1], c.along + r)];
  };
  for (const item of list) {
    const shape = sceneItemShape(item, entryOf(item));
    if (shape.type === 'circle') add(shape.center.x, shape.center.y, shape.radius);
    else for (const p of shape.points) add(p.x, p.y);
  }
  return box;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Przesunięcie o (w głąb, w poprzek) w układzie osi — wektor na rzucie. */
function planDelta(axis: SceneAxis, along: number, across: number) {
  const t = (axis.rotation * Math.PI) / 180;
  return { dx: along * Math.cos(t) - across * Math.sin(t), dy: along * Math.sin(t) + across * Math.cos(t) };
}

function shift(items: SceneItem[], ids: Set<string>, dx: number, dy: number): SceneItem[] {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return items;
  return items.map((item) => (ids.has(item.id) ? { ...item, x: r3(item.x + dx), y: r3(item.y + dy) } : item));
}

/** Wyrównanie jednostek zaznaczenia (co najmniej dwóch) do krawędzi albo środka całego zaznaczenia. */
export function alignSelection(items: SceneItem[], selection: Iterable<string>, mode: AlignMode, axis: SceneAxis, entryOf: EntryOf): SceneItem[] | null {
  const units = selectionUnits(items, selection);
  if (units.length < 2) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const boxes = units.map((u) => itemsBox(u.items.map((id) => byId.get(id)!), entryOf, axis)!);
  const acrossDir = mode === 'left' || mode === 'across' || mode === 'right';
  const range = (b: Box) => (acrossDir ? b.across : b.along);
  const lo = Math.min(...boxes.map((b) => range(b)[0]));
  const hi = Math.max(...boxes.map((b) => range(b)[1]));
  let next = items;
  units.forEach((unit, k) => {
    const [a, b] = range(boxes[k]);
    let d = 0;
    if (mode === 'left' || mode === 'back') d = hi - b;
    else if (mode === 'right' || mode === 'front') d = lo - a;
    else d = (lo + hi) / 2 - (a + b) / 2;
    const v = acrossDir ? planDelta(axis, 0, d) : planDelta(axis, d, 0);
    next = shift(next, new Set(unit.items), v.dx, v.dy);
  });
  return next;
}

/** Równe odstępy między jednostkami (co najmniej trzema): skrajne zostają, środkowe tak, by przerwy były równe. */
export function distributeSelection(
  items: SceneItem[], selection: Iterable<string>, across: boolean, axis: SceneAxis, entryOf: EntryOf,
): SceneItem[] | null {
  const units = selectionUnits(items, selection);
  if (units.length < 3) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const list = units.map((u) => {
    const box = itemsBox(u.items.map((id) => byId.get(id)!), entryOf, axis)!;
    const [a, b] = across ? box.across : box.along;
    return { unit: u, a, b };
  }).sort((p, q) => (p.a + p.b) - (q.a + q.b));
  const first = list[0];
  const last = list[list.length - 1];
  const sizes = list.reduce((sum, p) => sum + (p.b - p.a), 0);
  const gap = (last.b - first.a - sizes) / (list.length - 1);
  let cursor = first.b + gap;
  let next = items;
  for (const p of list.slice(1, -1)) {
    const d = cursor - p.a;
    const v = across ? planDelta(axis, 0, d) : planDelta(axis, d, 0);
    next = shift(next, new Set(p.unit.items), v.dx, v.dy);
    cursor += p.b - p.a + gap;
  }
  return next;
}

/** Całe zaznaczenie na środku osi (w poprzek) — przesunięcie razem. */
export function centerOnAxis(items: SceneItem[], selection: Iterable<string>, axis: SceneAxis, entryOf: EntryOf): SceneItem[] | null {
  const ids = new Set(selection);
  const box = itemsBox(items.filter((i) => ids.has(i.id)), entryOf, axis);
  if (!box) return null;
  const v = planDelta(axis, 0, -(box.across[0] + box.across[1]) / 2);
  return shift(items, ids, v.dx, v.dy);
}

export interface CopyResult {
  items: SceneItem[]; names: Record<string, string>; created: string[];
  /** Element → jego kopia (u428, kopia przeciąganiem z Option / Alt). */
  map?: Record<string, string>;
}

/**
 * Kopie jednostek zaznaczenia: elementy z nowymi id, grupy jednostek (i grupy w nich) z nowymi id i nazwami kopii; grupy nad
 * jednostką zostają (kopia elementu z grupy zostaje w tej grupie). `place` — położenie kopii (przesunięcie albo odbicie).
 */
function copyUnits(
  items: SceneItem[], selection: Iterable<string>, names: Record<string, string>, newId: () => string,
  place: (item: SceneItem, id: string) => SceneItem, rename: (name: string, used: Set<string>) => string,
): CopyResult {
  const units = selectionUnits(items, selection);
  const byId = new Map(items.map((i) => [i.id, i]));
  const nextNames = { ...names };
  const used = new Set(Object.values(nextNames));
  const created: SceneItem[] = [];
  const map: Record<string, string> = {};
  const spans = new Map<string, string>();
  for (const unit of units) {
    const remap = new Map<string, string>();
    for (const id of unit.items) {
      const item = byId.get(id)!;
      const path = groupPath(item);
      const own = path.slice(unit.context.length).map((g) => {
        if (!remap.has(g)) {
          const copy = newId();
          remap.set(g, copy);
          const name = rename(names[g] || 'Grupa', used);
          used.add(name);
          nextNames[copy] = name;
        }
        return remap.get(g)!;
      });
      // Kopia urządzenia bez adresu DMX (u408) — adres ma jedno urządzenie; nowe dostaje go w „Adresy DMX”.
      const copy = freshCopy(place(item, newId()), spans, newId);
      map[item.id] = copy.id;
      created.push(withGroups(copy.kind === 'fixture' ? { ...copy, params: withItemDmx(copy.params, null) } : copy, [...unit.context, ...own]));
    }
  }
  // Telewizor skopiowany razem z ekranem, który powiela (u467) — powiela kopię ekranu.
  const copies = remapScreenMirrors(created, new Map(Object.entries(map)));
  return { items: [...items, ...copies], names: nextNames, created: copies.map((i) => i.id), map };
}

/** „Powiel…”: `copies` kopii zaznaczenia w kierunku `direction` (względem sceny), z odstępem `gap` między obrysami. */
export function duplicateSelection(
  items: SceneItem[], selection: Iterable<string>, names: Record<string, string>, copies: number, direction: SceneDirection, gap: number,
  axis: SceneAxis, entryOf: EntryOf, newId: () => string,
): CopyResult | null {
  const ids = new Set(selection);
  const box = itemsBox(items.filter((i) => ids.has(i.id)), entryOf, axis);
  if (!box || copies < 1) return null;
  const across = direction === 'left' || direction === 'right';
  const size = across ? box.across[1] - box.across[0] : box.along[1] - box.along[0];
  const sign = direction === 'left' || direction === 'back' ? 1 : -1;
  let result: CopyResult = { items, names, created: [] };
  for (let k = 1; k <= copies; k++) {
    const d = sign * k * (size + gap);
    const v = across ? planDelta(axis, 0, d) : planDelta(axis, d, 0);
    const step = copyUnits(result.items, ids, result.names, newId, (item, id) => ({
      ...item, id, x: r3(item.x + v.dx), y: r3(item.y + v.dy), params: { ...item.params },
    }), copyName);
    result = { items: step.items, names: step.names, created: [...result.created, ...step.created] };
  }
  return result;
}

/** Kopia zaznaczenia w tym samym miejscu (u428, Option / Alt + przeciągnięcie — kopię przesuwa przeciąganie). */
export function duplicateInPlace(items: SceneItem[], selection: Iterable<string>, names: Record<string, string>, newId: () => string): CopyResult {
  return copyUnits(items, selection, names, newId, (item, id) => ({ ...item, id, params: { ...item.params } }), copyName);
}

/** Kopia zaznaczenia przesunięta o 0,5 m (⌘D). */
export function duplicateNearby(items: SceneItem[], selection: Iterable<string>, names: Record<string, string>, newId: () => string): CopyResult {
  return copyUnits(items, selection, names, newId, (item, id) => ({ ...item, id, x: r3(item.x + 0.5), y: r3(item.y - 0.5), params: { ...item.params } }), copyName);
}

/** „Powiel symetrycznie”: kopia zaznaczenia po drugiej stronie osi (położenie i kierunek odbite, nazwy „L” ↔ „P”). */
export function mirrorSelection(items: SceneItem[], selection: Iterable<string>, names: Record<string, string>, axis: SceneAxis, newId: () => string): CopyResult {
  return copyUnits(items, selection, names, newId, (item, id) => mirrorItem(item, axis, id), (name, used) => {
    const swapped = mirroredName(name);
    return swapped !== name && !used.has(swapped) ? swapped : copyName(name, used);
  });
}

/**
 * Położenie całego zaznaczenia (u554, panel „Zaznaczenie” → „Przesuń i obróć całość”): środek na rzucie — ten, wokół którego
 * obraca `rotateSelection` (`selectionPivot`) — i najniższa wysokość elementów, które mają wysokość (`null` — same stoły itp.).
 */
export function selectionPlacement(items: SceneItem[], selection: Iterable<string>, entryOf: EntryOf): { x: number; y: number; z: number | null } | null {
  const ids = new Set(selection);
  const chosen = items.filter((i) => ids.has(i.id));
  const pivot = selectionPivot(chosen, entryOf);
  if (!pivot) return null;
  const lifted = chosen.filter((i) => !LOCKED_HEIGHT_KINDS.includes(i.kind));
  return { x: r3(pivot.x), y: r3(pivot.y), z: lifted.length ? r3(Math.min(...lifted.map((i) => i.z))) : null };
}

type PlanPoint = { x: number; y: number };

/**
 * Środek obrotu zaznaczenia (u554): środek najmniejszego okręgu, w którym mieści się obrys zaznaczenia. Przy obrocie wokół
 * niego się nie przesuwa (środek prostokąta obrysu ucieka przy obrocie niesymetrycznego układu) — kilka obrotów po 15° daje to
 * samo co jeden o 45°, a obrót tam i z powrotem wraca na miejsce. Dla układu symetrycznego to środek obrysu.
 */
export function selectionPivot(list: SceneItem[], entryOf: EntryOf): PlanPoint | null {
  const points: PlanPoint[] = [];
  for (const item of list) {
    const shape = sceneItemShape(item, entryOf(item));
    if (shape.type === 'circle') {
      // Punkty na okręgu obracają się razem z elementem — środek obrotu się nie zmienia.
      for (let k = 0; k < 12; k++) {
        const t = ((item.rotation + k * 30) * Math.PI) / 180;
        points.push({ x: shape.center.x + shape.radius * Math.cos(t), y: shape.center.y + shape.radius * Math.sin(t) });
      }
    } else points.push(...shape.points.map((p) => ({ x: p.x, y: p.y })));
  }
  return enclosingCenter(points);
}

/** Środek najmniejszego okręgu obejmującego punkty (Welzl, w stałej kolejności bez wzorca — okrąg i tak jest jeden). */
function enclosingCenter(input: PlanPoint[]): PlanPoint | null {
  if (!input.length) return null;
  const p = input.map((q, i) => ({ q, k: (i * 2654435761) % 4294967296 })).sort((a, b) => a.k - b.k).map((e) => e.q);
  let c: PlanPoint = { x: p[0].x, y: p[0].y };
  let r = 0;
  const outside = (q: PlanPoint) => Math.hypot(q.x - c.x, q.y - c.y) > r + 1e-7;
  for (let i = 1; i < p.length; i++) {
    if (!outside(p[i])) continue;
    c = { x: p[i].x, y: p[i].y };
    r = 0;
    for (let j = 0; j < i; j++) {
      if (!outside(p[j])) continue;
      c = { x: (p[i].x + p[j].x) / 2, y: (p[i].y + p[j].y) / 2 };
      r = Math.hypot(p[i].x - c.x, p[i].y - c.y);
      for (let k = 0; k < j; k++) {
        if (!outside(p[k])) continue;
        ({ c, r } = circleThrough(p[i], p[j], p[k]));
      }
    }
  }
  return c;
}

/** Okrąg przez trzy punkty; na jednej prostej — okrąg na najdalszej parze. */
function circleThrough(a: PlanPoint, b: PlanPoint, d: PlanPoint): { c: PlanPoint; r: number } {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const dx = d.x - a.x;
  const dy = d.y - a.y;
  const det = 2 * (bx * dy - by * dx);
  if (Math.abs(det) < 1e-12) {
    const pairs: [PlanPoint, PlanPoint][] = [[a, b], [a, d], [b, d]];
    const [u, v] = pairs.reduce((best, pair) => (Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y)
      > Math.hypot(best[0].x - best[1].x, best[0].y - best[1].y) ? pair : best));
    return { c: { x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 }, r: Math.hypot(u.x - v.x, u.y - v.y) / 2 };
  }
  const b2 = bx * bx + by * by;
  const d2 = dx * dx + dy * dy;
  const ux = (dy * b2 - by * d2) / det;
  const uy = (bx * d2 - dx * b2) / det;
  return { c: { x: a.x + ux, y: a.y + uy }, r: Math.hypot(ux, uy) };
}

/** Elementy zaznaczenia, którym zmienia się wysokość (bez stołów, sceny, krzeseł itp. — `LOCKED_HEIGHT_KINDS`). */
export const liftableCount = (items: SceneItem[], selection: Iterable<string>) => {
  const ids = new Set(selection);
  return items.filter((i) => ids.has(i.id) && !LOCKED_HEIGHT_KINDS.includes(i.kind)).length;
};

/**
 * Przesunięcie całego zaznaczenia (u554): o `dx`, `dy` na rzucie i `dz` w górę — układ elementów się nie zmienia. Elementy
 * o stałej wysokości (stoły, scena, krzesła…) zostają na podłodze; wysokość w zakresie −5…50 m jak PageUp / PageDown.
 */
export function moveSelection(items: SceneItem[], selection: Iterable<string>, move: { dx: number; dy: number; dz: number }): SceneItem[] {
  const ids = new Set(selection);
  if (Math.abs(move.dx) < 1e-9 && Math.abs(move.dy) < 1e-9 && Math.abs(move.dz) < 1e-9) return items;
  return items.map((item) => {
    if (!ids.has(item.id)) return item;
    const z = LOCKED_HEIGHT_KINDS.includes(item.kind) ? item.z : Math.min(50, Math.max(-5, r3(item.z + move.dz)));
    return { ...item, x: r3(item.x + move.dx), y: r3(item.y + move.dy), z };
  });
}

/** Obrót zaznaczenia o `delta` stopni wokół jego środka (`selectionPivot`, u554) — położenie i kierunek każdego elementu. */
export function rotateSelection(items: SceneItem[], selection: Iterable<string>, delta: number, entryOf: EntryOf): SceneItem[] {
  const ids = new Set(selection);
  const chosen = items.filter((i) => ids.has(i.id));
  if (!chosen.length) return items;
  if (chosen.length === 1) {
    return items.map((i) => (ids.has(i.id) ? { ...i, rotation: normalizeDegrees(i.rotation + delta) } : i));
  }
  const { x: cx, y: cy } = selectionPivot(chosen, entryOf)!;
  const t = (delta * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return items.map((i) => {
    if (!ids.has(i.id)) return i;
    const dx = i.x - cx;
    const dy = i.y - cy;
    return { ...i, x: r3(cx + dx * c - dy * s), y: r3(cy + dx * s + dy * c), rotation: normalizeDegrees(i.rotation + delta) };
  });
}

// MARK: Przód sceny (u465)

/** Zwrócone przodem do widowni (krzesła — do sceny): przy odwróceniu przodu sceny obracają się do nowej widowni. */
export const STAGE_FACING_KINDS: SceneKind[] = ['speaker', 'speaker_line', 'led_wall', 'tv', 'projection_screen', 'dj_booth', 'seating'];

/** Odwrócenie przodu sceny: elementy po zmianie i liczby do komunikatu. */
export interface StageFlip {
  items: SceneItem[];
  /** Z najniższej grupy sceny (np. schody dodane z panelu sceny) — obrócone razem ze sceną. */
  moved: number;
  /** Poza grupą sceny, `STAGE_FACING_KINDS` — w miejscu, przodem do nowej widowni. */
  turned: number;
  /** Zablokowane (u461) — bez zmian. */
  locked: number;
}

/**
 * Odwrócenie przodu sceny (u465): scena obraca się o 180° wokół środka swojego obrysu (obrys zostaje, przód przechodzi na
 * przeciwną krawędź), elementy z jej najniższej grupy — razem z nią, wokół tego samego środka (schody z przodu sceny zostają
 * z przodu). Głośniki, linie głośników, ekrany LED, telewizory, stanowiska DJ i krzesła poza tą grupą zostają na miejscu,
 * a ich kierunek odbija się względem poprzecznej osi sceny — przodem do nowej widowni, z tym samym skosem. Zablokowane zostają;
 * `null` — brak sceny albo scena zablokowana.
 */
export function flipStage(items: SceneItem[], stageId: string): StageFlip | null {
  const stage = items.find((i) => i.id === stageId && i.kind === 'stage');
  if (!stage || stage.locked) return null;
  const d = stage.rotation;
  const depth = Number.isFinite(Number(stage.params.depth)) ? Number(stage.params.depth) : 4;
  const cx = stage.x - (depth / 2) * Math.cos((d * Math.PI) / 180);
  const cy = stage.y - (depth / 2) * Math.sin((d * Math.PI) / 180);
  const path = groupPath(stage);
  const group = path.length ? path[path.length - 1] : null;
  const turn = (item: SceneItem): SceneItem => ({ ...item, x: r3(2 * cx - item.x), y: r3(2 * cy - item.y), rotation: normalizeDegrees(item.rotation + 180) });
  let moved = 0;
  let turned = 0;
  let locked = 0;
  const next = items.map((item) => {
    if (item.id === stage.id) return turn(item);
    const inGroup = group !== null && groupPath(item).includes(group);
    if (!inGroup && !STAGE_FACING_KINDS.includes(item.kind)) return item;
    const rotation = inGroup ? item.rotation : normalizeDegrees(180 + 2 * d - item.rotation);
    if (!inGroup && Math.abs(normalizeDegrees(rotation - item.rotation)) < 0.01) return item;
    if (item.locked) {
      locked += 1;
      return item;
    }
    if (inGroup) {
      moved += 1;
      return turn(item);
    }
    turned += 1;
    return { ...item, rotation };
  });
  return { items: next, moved, turned, locked };
}

/** Komunikat po odwróceniu przodu sceny; `manualAxis` — oś symetrii ustawiona ręcznie (jej kierunek się nie zmienia). */
export function stageFlipText(flip: Pick<StageFlip, 'moved' | 'turned' | 'locked'>, manualAxis: boolean): string {
  return [
    'Przód sceny odwrócony — widownia po drugiej stronie.',
    flip.moved ? `Z grupą sceny: ${elementsLabel(flip.moved)}.` : '',
    flip.turned ? `Przodem do nowej widowni: ${elementsLabel(flip.turned)}.` : '',
    flip.locked ? `Zablokowane (${flip.locked}) bez zmian.` : '',
    manualAxis ? 'Oś symetrii jest ustawiona ręcznie — jej kierunek się nie zmienił.' : '',
  ].filter(Boolean).join(' ');
}

// MARK: Biblioteka grup

/** Zapisana grupa z biblioteki (`op=blocks`). */
export interface SceneBlock {
  id: string;
  name: string;
  summary: string | null;
  count: number;
  /** Elementy w układzie grupy: x — w głąb (od sceny), y — w poprzek (w lewo), środek obrysu w 0,0, kierunek względem osi. */
  items: SceneItem[];
  groupNames: Record<string, string>;
  author: string | null;
  createdAt: string | null;
  canEdit: boolean;
}

/** Elementy i nazwy grup do zapisu w bibliotece. */
export interface BlockDraft { items: SceneItem[]; groupNames: Record<string, string> }

export const BLOCK_NAME_MAX = 80;
export const BLOCK_MAX_ITEMS = 500;

/**
 * Zaznaczenie jako grupa do biblioteki: układ grupy względem osi (x — w głąb, y — w poprzek), środek obrysu w 0,0; całość
 * w jednej grupie z nazwą `name` (zaznaczona jedna grupa — ta grupa, inaczej nowa grupa nad zaznaczeniem).
 */
export function blockFromSelection(
  items: SceneItem[], selection: Iterable<string>, names: Record<string, string>, name: string, axis: SceneAxis, entryOf: EntryOf,
  newId: () => string,
): BlockDraft | null {
  const units = selectionUnits(items, selection);
  if (!units.length) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const chosen = units.flatMap((u) => u.items.map((id) => byId.get(id)!));
  const box = itemsBox(chosen, entryOf, axis);
  if (!box) return null;
  const along = (box.along[0] + box.along[1]) / 2;
  const across = (box.across[0] + box.across[1]) / 2;
  const single = units.length === 1 && units[0].group ? units[0].key : null;
  const wrap = single ? null : newId();
  const groupNames: Record<string, string> = {};
  const out: SceneItem[] = [];
  for (const unit of units) {
    for (const id of unit.items) {
      const item = byId.get(id)!;
      const own = groupPath(item).slice(unit.context.length);
      for (const g of own) if (!(g in groupNames)) groupNames[g] = names[g] || 'Grupa';
      const c = axisCoords(axis, item.x, item.y);
      const plain = { ...item, params: { ...item.params } };
      delete plain.locked;
      out.push(withGroups({
        ...plain, x: r3(c.along - along), y: r3(c.across - across), rotation: normalizeDegrees(item.rotation - axis.rotation),
      }, wrap ? [wrap, ...own] : own));
    }
  }
  groupNames[wrap ?? single!] = name.trim().slice(0, BLOCK_NAME_MAX) || 'Grupa';
  return { items: out, groupNames };
}

export interface PlacedBlock { items: SceneItem[]; names: Record<string, string>; created: string[] }

/**
 * Grupa z biblioteki w scenie: środek obrysu w punkcie `at`, układ względem osi sceny (w głąb — od sceny), nowe id elementów
 * i grup; nazwa grupy już użytej w scenie — nazwa kopii („Bufet” → „Bufet 2”).
 */
export function placeBlock(block: BlockDraft, at: { x: number; y: number }, axis: SceneAxis, names: Record<string, string>, newId: () => string): PlacedBlock {
  const t = (axis.rotation * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const remap = new Map<string, string>();
  const nextNames = { ...names };
  const used = new Set(Object.values(names));
  const spans = new Map<string, string>();
  const ids = new Map<string, string>();
  const created = block.items.map((item) => {
    const id = newId();
    ids.set(item.id, id);
    const groups = groupPath(item).map((g) => {
      if (!remap.has(g)) {
        const id = newId();
        remap.set(g, id);
        const base = block.groupNames[g] || 'Grupa';
        const name = used.has(base) ? copyName(base, used) : base;
        used.add(name);
        nextNames[id] = name;
      }
      return remap.get(g)!;
    });
    return withGroups({
      ...freshCopy(item, spans, newId), id,
      x: r3(at.x + item.x * c - item.y * s), y: r3(at.y + item.x * s + item.y * c), rotation: normalizeDegrees(item.rotation + axis.rotation),
    }, groups);
  });
  // Telewizor z grupy powiela ekran z tej samej grupy (u467) — wstawioną kopię ekranu.
  const placed = remapScreenMirrors(created, ids);
  return { items: placed, names: nextNames, created: placed.map((i) => i.id) };
}

/** Opis grupy z biblioteki: „6 el.: Bufet, 3 × Dekoracja, 2 × Głośnik”. */
export function blockSummary(items: SceneItem[]): string {
  const counts = new Map<SceneKind, number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const parts = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([kind, n]) => (n > 1 ? `${n} × ${sceneKindInfo(kind).label}` : sceneKindInfo(kind).label));
  return `${items.length} el.: ${parts.join(', ')}${counts.size > 4 ? '…' : ''}`;
}

// MARK: Szybkie łączenie (u425)

/**
 * Odstęp obrysów na rzucie [m], do którego dwa zaznaczone elementy (albo grupy) uznaje się za leżące przy sobie — wtedy pojawia się
 * ikona powiązania (u429: tylko przy zaznaczonych dwóch, nie przy każdym elemencie; 20 cm — lampa przy rampie, wazon na stole).
 */
export const LINK_NEAR_M = 0.2;

type Pt = { x: number; y: number };

const shapeRing = (shape: SceneShape): Pt[] => (shape.type === 'polygon'
  ? shape.points
  : Array.from({ length: 24 }, (_, k) => ({
    x: shape.center.x + Math.cos((k * Math.PI) / 12) * shape.radius, y: shape.center.y + Math.sin((k * Math.PI) / 12) * shape.radius,
  })));

function insideRing(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function pointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Najmniejsza odległość obrysów na rzucie [m]; 0 — zachodzą na siebie albo jeden w drugim. */
export function shapeGap(a: SceneShape, b: SceneShape): number {
  const ra = shapeRing(a);
  const rb = shapeRing(b);
  if (ra.some((p) => insideRing(p, rb)) || rb.some((p) => insideRing(p, ra))) return 0;
  let best = Infinity;
  for (const p of ra) for (let i = 0; i < rb.length; i++) best = Math.min(best, pointSegment(p, rb[i], rb[(i + 1) % rb.length]));
  for (const p of rb) for (let i = 0; i < ra.length; i++) best = Math.min(best, pointSegment(p, ra[i], ra[(i + 1) % ra.length]));
  return best;
}

/**
 * Szybkie łączenie (u425, od u429 tylko z zaznaczenia): zaznaczone są dokładnie dwie jednostki (elementy albo najwyższe grupy),
 * nie elementy sali, a ich obrysy leżą najwyżej `LINK_NEAR_M` od siebie — para (po jednym elemencie z każdej jednostki);
 * inaczej `null`.
 */
export function linkPair(
  items: SceneItem[], selection: Iterable<string>, shapeOf: (item: SceneItem) => SceneShape, skip: (item: SceneItem) => boolean = () => false,
): [string, string] | null {
  const ids = new Set(selection);
  const units = new Map<string, SceneItem[]>();
  for (const item of items) {
    if (!ids.has(item.id)) continue;
    if (skip(item)) return null;
    const key = groupPath(item)[0] ?? `item:${item.id}`;
    units.set(key, [...(units.get(key) ?? []), item]);
  }
  if (units.size !== 2) return null;
  const [first, second] = Array.from(units.values());
  const shapes = second.map(shapeOf);
  const near = first.some((a) => {
    const shape = shapeOf(a);
    return shapes.some((b) => shapeGap(shape, b) <= LINK_NEAR_M);
  });
  return near ? [first[0].id, second[0].id] : null;
}
