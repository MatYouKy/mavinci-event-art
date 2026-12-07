'use client';

import { supabase } from '@/lib/supabase/browser';
import type { LocationRoomSize, SceneCatalogItem, VisualizationScene } from '@/lib/CRM/visualizations/visualizationScene';
import type { VisualizationPower } from '@/lib/CRM/visualizations/visualizationPower';

/* Wizualizacje w CRM — wywołania `/bridge/native/v1/visualizations` tokenem sesji (te same co Mac). */

const ENDPOINT = '/bridge/native/v1/visualizations';

export class VisualizationCallError extends Error {
  constructor(message: string, readonly status: number, readonly payload: Record<string, any>) {
    super(message);
  }
}

async function call(input: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new VisualizationCallError('Sesja wygasła — zaloguj się ponownie.', 401, {});
  const response = await fetch(input, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${session.access_token}`, 'X-Mavinci-Client': 'web' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new VisualizationCallError(payload?.error || 'Nie udało się wykonać operacji.', response.status, payload || {});
  return payload;
}

export const visualizationGet = (op: string, params: Record<string, string> = {}) =>
  call(`${ENDPOINT}?${new URLSearchParams({ op, ...params }).toString()}`);

export const visualizationPost = (op: string, body: Record<string, unknown>) =>
  call(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, ...body }) });

export const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Stan przeliczenia (`op=build_state`, u409). */
export interface BuildState {
  revision: number;
  builtRevision: number | null;
  upToDate: boolean;
  builtAt: string | null;
  problems: string[];
  running: boolean;
  since: string | null;
  error: string | null;
  errorRevision: number | null;
}

const BUILD_POLL_MS = 3000;
const BUILD_WAIT_MS = 15 * 60_000;

/**
 * Przeliczenie w tle (u409): serwer zaczyna je i od razu odpowiada (nginx zrywa zapytania po 60 s, a przeliczenie trwa
 * dłużej), a tu — odpytywanie stanu co 3 s do końca (najwyżej 15 min). Błąd przeliczenia — wyjątek z powodem z wizualizatora;
 * przerwy w połączeniu i błędy serwera po drodze (np. wdrożenie) — odpytywanie dalej.
 */
export async function buildInBackground(id: string): Promise<BuildState> {
  await visualizationPost('build', { id, background: true });
  const until = Date.now() + BUILD_WAIT_MS;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, BUILD_POLL_MS));
    let state: BuildState;
    try {
      state = await visualizationGet('build_state', { id }) as BuildState;
    } catch (error) {
      if (error instanceof VisualizationCallError && error.status >= 400 && error.status < 500) throw error;
      if (Date.now() > until) throw new VisualizationCallError('Serwer nie odpowiada — spróbuj ponownie „Przelicz”.', 504, {});
      continue;
    }
    if (!state.running) {
      if (state.error) throw new VisualizationCallError(state.error, 502, {});
      return state;
    }
    if (Date.now() > until) throw new VisualizationCallError('Przeliczanie trwa zbyt długo — odśwież stronę za chwilę albo spróbuj ponownie.', 504, {});
  }
}

/**
 * Grafika na ekran (LED, telewizor, ścianka): obraz z dysku → PNG z najdłuższym bokiem do `GRAPHIC_MAX_PX` (przezroczystość
 * na czarnym tle — tak wygląda wyłączony ekran) → serwer. Zwraca ścieżkę do `params.image` i podpisany adres podglądu.
 */
export async function uploadVisualizationGraphic(id: string, file: Blob, maxPx: number): Promise<{ path: string; url: string | null }> {
  if (!/^image\//.test(file.type)) throw new VisualizationCallError('To nie jest obraz (JPG, PNG, WebP, GIF).', 400, {});
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new VisualizationCallError('Nie udało się odczytać obrazu.', 400, {});
  }
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new VisualizationCallError('Przeglądarka nie przygotowała obrazu.', 400, {});
  context.fillStyle = '#000000';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new VisualizationCallError('Przeglądarka nie przygotowała obrazu.', 400, {});
  return call(`${ENDPOINT}?${new URLSearchParams({ op: 'graphic', id }).toString()}`, {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png,
  });
}

export interface VisualizationListItem {
  id: string;
  name: string;
  summary: string;
  locationId: string | null;
  locationName: string | null;
  /** Przypisany pracownik (u393; przed migracją 20261212240000 — autor). */
  ownerId: string | null;
  owner: string | null;
  /** Publiczna — widoczna dla wszystkich z dostępem do wizualizacji. */
  isPublic: boolean;
  /** Przypisana do mnie. */
  mine: boolean;
  offer: { id: string; number: string | null; title: string | null } | null;
  event: { id: string; name: string | null; date: string | null } | null;
  author: string | null;
  updatedAt: string;
  upToDate: boolean;
  shared: boolean;
  thumbnail: string | null;
  /** Zmiana, usunięcie, „Publiczna” i przypisanie: przypisany pracownik albo zarządzanie. */
  canEdit: boolean;
}

/** Odpowiedź `op=list`. */
export interface VisualizationList {
  canCreate: boolean;
  canManage?: boolean;
  /** Przypisanie i wizualizacje publiczne są w bazie (migracja 20261212240000). */
  owners?: boolean;
  me?: string;
  visualizations: VisualizationListItem[];
}

/** Zakres listy: przypisane do mnie, publiczne, wszystkie widoczne. */
export type VisualizationScope = 'mine' | 'public' | 'all';

export interface PlanPart { name: string; heightM: number | null; outline: [number, number][] }

export interface VisualizationPlan {
  id: string;
  name: string;
  locationId: string;
  preview: string | null;
  lines: string | null;
  parts: PlanPart[];
  partitions: Record<string, string[]>;
}

export interface BuildFile { url: string | null; name: string; label: string }

export interface VisualizationDetail {
  id: string;
  name: string;
  locationId: string | null;
  locationName: string | null;
  planId: string | null;
  parts: string[];
  scene: VisualizationScene;
  revision: number;
  offer: { id: string; number: string | null; title: string | null } | null;
  event: { id: string; name: string | null; date: string | null } | null;
  build: {
    revision: number | null;
    builtAt: string | null;
    files: Record<string, BuildFile> | null;
    summary: {
      mapp3d?: { glosniki?: number; skrzynie?: number; powierzchnie?: { nazwa: string }[]; mikrofony?: string[]; pobor_pradu_230V_A?: number } | null;
      magazyn?: { sprzet: string; uzyte: number; w_magazynie: number | null; wystarczy: boolean | null }[] | null;
    } | null;
    problems: string[];
  } | null;
  upToDate: boolean;
  shareUrl: string | null;
  sentToEventAt: string | null;
  updatedAt: string;
  canEdit: boolean;
  ownerId?: string | null;
  owner?: string | null;
  /** Przypisana do mnie. */
  mine?: boolean;
  isPublic?: boolean;
  /** Przypisanie i wizualizacje publiczne są w bazie (migracja 20261212240000). */
  owners?: boolean;
  /** Przekazanie innemu pracownikowi: przypisany pracownik albo zarządzanie. */
  canAssign?: boolean;
  /** Grafiki na ekranach: ścieżka (`params.image`) → podpisany adres na godzinę (u398). */
  graphics?: Record<string, string>;
}

export interface VisualizationPayload {
  visualization: VisualizationDetail;
  plan: VisualizationPlan | null;
  catalog: Record<string, SceneCatalogItem>;
  /** Źródła prądu z lokalizacji (u384); brak — starszy serwer. */
  power?: VisualizationPower;
}

export interface PlanLines {
  format: string;
  zakres: [number, number, number, number];
  linie: { sciany: number[]; podzialy: number[]; drzwi: number[]; inne: number[] };
  uciete: boolean;
}

export interface LocationWithPlans {
  id: string;
  name: string;
  /** Sale z karty lokalizacji (wymiary z „Danych technicznych”). */
  rooms: LocationRoomSize[];
  /** Rzuty z częściami sal: układy sal, rzuty obiektu, rzuty sal (`kind` od u412; starszy serwer — bez). */
  plans: { id: string; name: string; parts: string[]; kind?: 'object' | 'room' | 'layout' }[];
}
/** Podpowiedź do nowej wizualizacji z oferty (`op=locations&offerId=…`). */
export interface VisualizationSuggestion {
  name: string | null;
  locationId: string | null;
  rooms: string[];
  offer: { id: string; number: string | null; title: string | null };
}
export interface OfferLink { id: string; number: string | null; title: string | null; eventId: string | null }
export interface EventLink { id: string; name: string; date: string | null }

export const offerLabel = (offer: { number: string | null; title: string | null }) =>
  [offer.number, offer.title].filter(Boolean).join(' — ') || 'Oferta';
export const eventLabel = (event: { name: string | null; date: string | null }) =>
  `${event.name || 'Event'}${event.date ? ` (${new Date(event.date).toLocaleDateString('pl-PL')})` : ''}`;
