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

/** Scalenie scen: kolejność z lokalnej, nowe elementy zdalne na końcu; `changed` — czy coś przyszło. */
export function whiteboardMerge<T extends WhiteboardElement>(local: readonly T[], remote: readonly T[]): { elements: T[]; changed: boolean } {
  const byId = new Map(local.map((element) => [element.id, element] as const));
  let changed = false;
  const appended: T[] = [];
  for (const element of remote) {
    if (!element || typeof element.id !== 'string') continue;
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
  return { elements, changed };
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
