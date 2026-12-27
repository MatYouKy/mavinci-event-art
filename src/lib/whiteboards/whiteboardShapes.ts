/*
 * Kształty tablicy (u565): lista zadań przypięta do kształtu i strzałki między zaznaczonymi kształtami.
 * Czyste funkcje (bez Excalidraw) — używa ich edytor, testy: `tests/whiteboard-shapes.test.mts`.
 */

export type ShapeBox = { id: string; type: string; x: number; y: number; width: number; height: number; angle?: number };
export type ArrowMode = 'forward' | 'backward' | 'both';
export type ShapeTask = { id: string; title: string; done: boolean; assignees: Array<{ id: string; name: string }> };

/** Kształty, do których przypina się listę zadań i strzałki (bez tekstu, linii, rysunku odręcznego i obrazów). */
export const BINDABLE_SHAPES = new Set(['rectangle', 'ellipse', 'diamond']);

/** Zadania przypięte do kształtu (identyfikatory zadań CRM w `customData` elementu). */
export function shapeTaskIds(element: { customData?: Record<string, any> | null } | null | undefined): string[] {
  const ids = element?.customData?.mavinciTasks;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/** Inicjały osoby („Mateusz Kwiatkowski” → „MK”). */
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase();

/** Podpis kursora na tablicy: inicjały i urządzenie — „MK (Mac)”, „MK (iOS)”, w CRM w przeglądarce same inicjały. */
export const cursorLabel = (name: string, client: string) => {
  const device = client === 'mac' ? 'Mac' : client === 'tablet' ? 'iOS' : '';
  const who = initials(name) || '?';
  return device ? `${who} (${device})` : who;
};

/** Tekst listy w kształcie: „☐ Zadanie · MK, JN” / „☑ Zadanie”, wolne zadania z dopiskiem. */
export function taskListText(tasks: ShapeTask[]): string {
  if (!tasks.length) return '';
  return tasks.map((task) => {
    const who = task.assignees.length ? task.assignees.map((person) => initials(person.name)).join(', ') : 'wolne';
    return `${task.done ? '☑' : '☐'} ${task.title}${task.done ? '' : ` · ${who}`}`;
  }).join('\n');
}

const center = (box: ShapeBox) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Kolejność kształtów do łączenia: od lewej do prawej, a gdy ułożone pionowo — z góry na dół. */
export function orderShapes<T extends ShapeBox>(shapes: T[]): T[] {
  if (shapes.length < 2) return [...shapes];
  const centers = shapes.map(center);
  const spreadX = Math.max(...centers.map((c) => c.x)) - Math.min(...centers.map((c) => c.x));
  const spreadY = Math.max(...centers.map((c) => c.y)) - Math.min(...centers.map((c) => c.y));
  const key = spreadX >= spreadY ? 'x' : 'y';
  return shapes.map((shape, index) => ({ shape, c: centers[index] })).sort((a, b) => a.c[key] - b.c[key]).map((item) => item.shape);
}

/** Punkt na krawędzi prostokąta otaczającego kształt w stronę punktu `toward`, odsunięty o `gap`. */
export function edgePoint(box: ShapeBox, toward: { x: number; y: number }, gap = 8): { x: number; y: number } {
  const c = center(box);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const halfW = box.width / 2 + gap;
  const halfH = box.height / 2 + gap;
  // Romb i elipsa: krawędź bliżej środka niż prostokąt otaczający — przybliżenie przez normę L1 / L2.
  let scale: number;
  if (box.type === 'diamond') scale = 1 / (Math.abs(dx) / halfW + Math.abs(dy) / halfH);
  else if (box.type === 'ellipse') scale = 1 / Math.sqrt((dx / halfW) ** 2 + (dy / halfH) ** 2);
  else scale = Math.min(halfW / Math.abs(dx || 1e-9), halfH / Math.abs(dy || 1e-9));
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** Odcinek strzałki z kształtu `from` do kształtu `to` (od krawędzi do krawędzi) i groty wg kierunku. */
export function arrowBetween(from: ShapeBox, to: ShapeBox, mode: ArrowMode) {
  const start = edgePoint(from, center(to));
  const end = edgePoint(to, center(from));
  return {
    x: start.x, y: start.y, dx: end.x - start.x, dy: end.y - start.y,
    startArrowhead: mode === 'backward' || mode === 'both' ? 'arrow' as const : null,
    endArrowhead: mode === 'forward' || mode === 'both' ? 'arrow' as const : null,
  };
}

// ─── Grupa: wyrównanie elementów wewnątrz grupy (u565) ───────────────────────────────────────────────────────────────

export type GroupAlign = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom' | 'center';
type GroupItem = ShapeBox & { groupIds?: readonly string[] | null; containerId?: string | null };

/** Grupa wspólna dla wszystkich zaznaczonych elementów (najbardziej zewnętrzna), gdy zaznaczone są co najmniej 2 elementy. */
export function commonGroup(items: GroupItem[]): string | null {
  const own = items.filter((item) => !item.containerId);
  if (own.length < 2) return null;
  const first = own[0].groupIds || [];
  for (let index = first.length - 1; index >= 0; index -= 1) {
    if (own.every((item) => (item.groupIds || []).includes(first[index]))) return first[index];
  }
  return null;
}

/**
 * Przesunięcia elementów grupy względem kształtu wiodącego (największy kształt, nie tekst) — Excalidraw wyrównuje
 * grupę jako całość, więc w samej grupie przyciski wyrównania nic nie robią; tu wyrównujemy elementy do kształtu.
 * Tekst w kształcie (`containerId`) idzie za swoim kształtem — nie liczy się osobno.
 */
export function alignInGroup(items: GroupItem[], mode: GroupAlign): Map<string, { dx: number; dy: number }> {
  const own = items.filter((item) => !item.containerId);
  const moves = new Map<string, { dx: number; dy: number }>();
  if (own.length < 2) return moves;
  const area = (item: GroupItem) => Math.abs(item.width * item.height) * (item.type === 'text' ? 0.001 : 1);
  const anchor = own.reduce((best, item) => (area(item) > area(best) ? item : best), own[0]);
  for (const item of own) {
    if (item.id === anchor.id) continue;
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = anchor.x - item.x;
    if (mode === 'right') dx = anchor.x + anchor.width - (item.x + item.width);
    if (mode === 'centerX' || mode === 'center') dx = anchor.x + anchor.width / 2 - (item.x + item.width / 2);
    if (mode === 'top') dy = anchor.y - item.y;
    if (mode === 'bottom') dy = anchor.y + anchor.height - (item.y + item.height);
    if (mode === 'centerY' || mode === 'center') dy = anchor.y + anchor.height / 2 - (item.y + item.height / 2);
    if (dx || dy) moves.set(item.id, { dx, dy });
  }
  return moves;
}

// ─── Decyzja (romb): podpisy wyjść (u568) ────────────────────────────────────────────────────────────────────────────

/** Gotowe pary podpisów wyjść z rombu: pierwsze — dalsza „szczęśliwa” ścieżka, drugie — wyjątek. */
export const DECISION_PAIRS: Array<[string, string]> = [
  ['Tak', 'Nie'],
  ['Prawda', 'Fałsz'],
  ['Bierzemy', 'Nie bierzemy'],
  ['Akceptacja', 'Odrzucenie'],
  ['Jest', 'Brak'],
];

type ArrowLike = { id: string; x: number; y: number; points?: ReadonlyArray<ReadonlyArray<number>> | null };

/** Kierunek strzałki (od początku do końca). */
const arrowVector = (arrow: ArrowLike) => {
  const points = arrow.points && arrow.points.length ? arrow.points : [[0, 0], [0, 0]];
  const last = points[points.length - 1];
  return { dx: Number(last[0]) - Number(points[0][0]), dy: Number(last[1]) - Number(points[0][1]) };
};

/**
 * Które wyjście rombu dostaje pierwszy podpis („Tak”), a które drugi („Nie”): pierwsze idzie najbardziej w prawo
 * (dalej po szczęśliwej ścieżce), przy równym — najbardziej w dół. Zwraca najwyżej dwie strzałki.
 */
export function orderDecisionArrows<T extends ArrowLike>(arrows: T[]): T[] {
  return [...arrows].sort((a, b) => {
    const x = arrowVector(a);
    const y = arrowVector(b);
    return (y.dx - x.dx) || (y.dy - x.dy);
  }).slice(0, 2);
}
