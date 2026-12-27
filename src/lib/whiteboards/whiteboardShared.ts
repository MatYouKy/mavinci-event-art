/*
 * Tablice (u562) — wspólne dla serwera, CRM, aplikacji mobilnej i Maca: typy, kanał na żywo i scalanie elementów
 * (to samo co `whiteboard_merge_elements` w bazie: wyższa `version` wygrywa, przy równej — mniejszy `versionNonce`).
 */

export const WHITEBOARD_TOPIC = (id: string) => `whiteboard:${id}`;
/** Strona tablicy dla aplikacji (WebView na tablecie, okno na Macu) — sesja w części `#` adresu. */
export const WHITEBOARD_EMBED_PATH = (id: string) => `/tablica/${id}`;
export const WHITEBOARD_LIMITS = { title: 160, fileBytes: 3 * 1024 * 1024, saveBytes: 8_000_000 };

export type WhiteboardVisibility = 'team' | 'private';

export type WhiteboardElement = { id: string; version: number; versionNonce: number; isDeleted?: boolean; [key: string]: unknown };

export type WhiteboardSummary = {
  id: string;
  title: string;
  visibility: WhiteboardVisibility;
  meeting: { id: string; title: string; start: string | null } | null;
  event: { id: string; name: string; date: string | null } | null;
  elements: number;
  updatedAt: string;
  updatedBy: string | null;
  createdBy: string | null;
  mine: boolean;
};

export type WhiteboardDetail = WhiteboardSummary & {
  scene: { elements: WhiteboardElement[]; appState: Record<string, unknown> };
  files: string[];
  revision: number;
  /** Edycja (u569/u571): administrator i osoby z prawem edycji; pozostali — podgląd. */
  canEdit?: boolean;
  /** Zarządzanie osobami i widocznością (administrator). */
  canManage?: boolean;
  /** Osoby dodane do tablicy: podgląd albo edycja (u571). */
  members?: Array<{ id: string; name: string; canEdit?: boolean }>;
};

/** Element `remote` zastępuje `local`, gdy jest nowszy (wersja, potem mniejszy `versionNonce`). */
export function whiteboardNewer(remote: WhiteboardElement, local: WhiteboardElement | undefined): boolean {
  if (!local) return true;
  const rv = Number(remote.version) || 0;
  const lv = Number(local.version) || 0;
  if (rv !== lv) return rv > lv;
  return (Number(remote.versionNonce) || 0) < (Number(local.versionNonce) || 0);
}

/*
 * Kolejność rysowania (u573): Excalidraw trzyma ją w `index` (klucz ułamkowy, znaki 0-9A-Za-z, porównanie bajtowe).
 * Scalanie musi układać elementy po `index` — gdy zdalny element trafiał na swoje miejsce z lokalnej tablicy, Excalidraw
 * uznawał kolejność za błędną, nadawał mu nowy klucz „między sąsiadami” (dłuższy o znak) i podbijał wersję, a druga strona
 * robiła to samo: pętla, która na tablicy PIASTPOL dała wersje ~2400 i klucze po 447 znaków.
 * Klucz dłuższy niż `WHITEBOARD_INDEX_MAX` albo z innymi znakami odrzucamy — Excalidraw nada krótki od nowa.
 */
export const WHITEBOARD_INDEX_MAX = 64;
const INDEX_RE = /^[0-9A-Za-z]+$/;

export function whiteboardIndexValid(index: unknown): index is string {
  return typeof index === 'string' && index.length >= 2 && index.length <= WHITEBOARD_INDEX_MAX && INDEX_RE.test(index);
}

/** Element bez błędnego klucza kolejności (ta sama referencja, gdy klucz jest w porządku albo go nie ma). */
export function whiteboardSanitizeElement<T extends WhiteboardElement>(element: T): T {
  if (element.index === undefined || element.index === null || whiteboardIndexValid(element.index)) return element;
  const { index: _dropped, ...rest } = element as T & { index?: unknown };
  return rest as T;
}

/** Ułożenie po `index` (stabilne); element bez klucza zostaje tuż za poprzednim. */
export function whiteboardOrder<T extends WhiteboardElement>(elements: readonly T[]): T[] {
  let previous = '';
  const keyed = elements.map((element, position) => {
    if (whiteboardIndexValid(element.index)) previous = element.index;
    return { element, key: previous, position };
  });
  keyed.sort((a, b) => (a.key === b.key ? a.position - b.position : a.key < b.key ? -1 : 1));
  return keyed.map((item) => item.element);
}

/** Scalenie scen: nowsza wersja wygrywa, nowe elementy zdalne na końcu, całość ułożona po `index`; `changed` — czy coś przyszło. */
export function whiteboardMerge<T extends WhiteboardElement>(local: readonly T[], remote: readonly T[]): { elements: T[]; changed: boolean } {
  const byId = new Map(local.map((element) => [element.id, element] as const));
  let changed = false;
  const appended: T[] = [];
  for (const raw of remote) {
    if (!raw || typeof raw.id !== 'string') continue;
    const element = whiteboardSanitizeElement(raw);
    const current = byId.get(element.id);
    if (whiteboardNewer(element, current)) {
      if (!current) appended.push(element);
      byId.set(element.id, element);
      changed = true;
    }
  }
  if (!changed) return { elements: local.slice(), changed };
  const elements = local.map((element) => byId.get(element.id) as T);
  for (const element of appended) elements.push(byId.get(element.id) as T);
  return { elements: whiteboardOrder(elements), changed };
}

/** Tekst zaznaczonych elementów (tekst, tekst w kształcie) — do zadania z karteczki. */
export function whiteboardSelectionText(elements: readonly WhiteboardElement[], selectedIds: readonly string[]): string {
  const selected = new Set(selectedIds);
  const texts: string[] = [];
  for (const element of elements) {
    if (element.isDeleted || element.type !== 'text') continue;
    const container = typeof element.containerId === 'string' ? element.containerId : null;
    if (selected.has(element.id) || (container && selected.has(container))) {
      const value = String(element.originalText ?? element.text ?? '').trim();
      if (value) texts.push(value);
    }
  }
  return texts.join('\n');
}

/** Motyw tablicy wybrany przez osobę (ciemny domyślnie) — pamiętany w przeglądarce. */
export type WhiteboardTheme = 'dark' | 'light';
export const WHITEBOARD_THEME_KEY = 'mavinci-whiteboard-theme';

/**
 * Tło płótna. Excalidraw w motywie ciemnym odwraca kolory płótna, więc tło zapisujemy „jasne” (białe), a ciemne robi
 * motyw. Starsze tablice zapisały ciemne `#121212`, które po odwróceniu dawało jasnoszare płótno — traktujemy je jak białe.
 */
export function whiteboardBackground(stored: unknown): string {
  if (typeof stored !== 'string' || !stored || stored.toLowerCase() === '#121212') return '#ffffff';
  return stored;
}
