'use client';

import { supabase } from '@/lib/supabase/browser';
import { GRAPHIC_MAX_BYTES, type LocationRoomSize, type SceneCatalogItem, type VisualizationScene } from '@/lib/CRM/visualizations/visualizationScene';
import type { VisualizationPower } from '@/lib/CRM/visualizations/visualizationPower';
import type { VisualizationEquipmentLine, VisualizationEquipmentScope } from '@/lib/CRM/visualizations/visualizationEquipment';
import { compressScreenVideo, isMp4File, isVideoFile, recorderType, videoFits, type VideoLayout } from './videoCompress';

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
  let restarted = false;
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
      // Przeliczenie zniknęło bez wyniku i bez błędu (u577 — np. restart serwera CRM przy wdrożeniu w trakcie): jeszcze raz,
      // jeden raz. Zapis w trakcie przeliczenia liczy to samo przeliczenie (`again` na serwerze), więc nieaktualne pliki po
      // jego końcu znaczą, że przeliczenie przepadło.
      if (!state.upToDate && !restarted) {
        restarted = true;
        await visualizationPost('build', { id, background: true });
        continue;
      }
      return state;
    }
    if (Date.now() > until) throw new VisualizationCallError('Przeliczanie trwa zbyt długo — odśwież stronę za chwilę albo spróbuj ponownie.', 504, {});
  }
}

/**
 * Grafika na ekran (LED, telewizor, ścianka): obraz z dysku → PNG z najdłuższym bokiem do `GRAPHIC_MAX_PX` (przezroczystość
 * na czarnym tle — tak wygląda wyłączony ekran) → serwer. Zwraca ścieżkę do `params.image` i podpisany adres podglądu.
 */
/** Plik PDF (typ albo rozszerzenie nazwy). */
export const isPdfFile = (file: Blob) => file.type === 'application/pdf' || (typeof File !== 'undefined' && file instanceof File && /\.pdf$/i.test(file.name));

/**
 * Obraz z PDF z drukarni (u557 — plakaty: PDF z jednym obrazem JPEG w środku, np. Disco-1.pdf 2000 × 3000 mm): największy obraz JPEG
 * (strumień `/DCTDecode` zaczynający się od znacznika JPEG) jako plik JPEG; `null` — to nie PDF albo PDF bez obrazu JPEG (np. grafika
 * wektorowa — trzeba ją zapisać jako JPG albo PNG).
 */
export async function pdfPicture(file: Blob): Promise<Blob | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ascii = (text: string) => Array.from(text, (ch) => ch.charCodeAt(0));
  const find = (pattern: number[], from: number, to = bytes.length) => {
    for (let i = bytes.indexOf(pattern[0], from); i >= 0 && i <= to - pattern.length; i = bytes.indexOf(pattern[0], i + 1)) {
      let k = 1;
      while (k < pattern.length && bytes[i + k] === pattern[k]) k += 1;
      if (k === pattern.length) return i;
    }
    return -1;
  };
  if (find(ascii('%PDF-'), 0, Math.min(bytes.length, 1024)) < 0) return null;
  const dct = ascii('/DCTDecode');
  const stream = ascii('stream');
  const end = ascii('endstream');
  let best: [number, number] | null = null;
  for (let at = find(dct, 0); at >= 0; at = find(dct, at + dct.length)) {
    const keyword = find(stream, at);
    if (keyword < 0) break;
    let start = keyword + stream.length;
    if (bytes[start] === 0x0d) start += 1;
    if (bytes[start] === 0x0a) start += 1;
    const close = find(end, start);
    if (close < 0) break;
    let stop = close;
    while (stop > start && (bytes[stop - 1] === 0x0a || bytes[stop - 1] === 0x0d)) stop -= 1;
    if (bytes[start] === 0xff && bytes[start + 1] === 0xd8 && (!best || stop - start > best[1] - best[0])) best = [start, stop];
    at = close;
  }
  return best ? new Blob([bytes.subarray(best[0], best[1])], { type: 'image/jpeg' }) : null;
}

export async function uploadVisualizationGraphic(id: string, source: Blob, maxPx: number): Promise<{ path: string; url: string | null }> {
  // PDF z drukarni (u557, plakaty): obraz JPEG z pliku.
  const file = isPdfFile(source) ? await pdfPicture(source) : source;
  if (!file) throw new VisualizationCallError('W tym PDF nie ma obrazu JPEG — zapisz grafikę jako JPG albo PNG.', 400, {});
  if (!/^image\//.test(file.type)) throw new VisualizationCallError('To nie jest obraz (JPG, PNG, WebP, GIF, PDF z drukarni).', 400, {});
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new VisualizationCallError('Nie udało się odczytać obrazu.', 400, {});
  }
  // PNG większy niż 12 MB (np. zdjęcie 3840 px na ekran LED, u496) — mniejszy o 20%, aż się zmieści.
  let scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  let png: Blob | null = null;
  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new VisualizationCallError('Przeglądarka nie przygotowała obrazu.', 400, {});
      context.fillStyle = '#000000';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!png || png.size <= GRAPHIC_MAX_BYTES) break;
      scale *= 0.8;
    }
  } finally {
    bitmap.close();
  }
  if (!png) throw new VisualizationCallError('Przeglądarka nie przygotowała obrazu.', 400, {});
  if (png.size > GRAPHIC_MAX_BYTES) throw new VisualizationCallError('Grafika jest za duża (najwyżej 12 MB po przygotowaniu).', 413, {});
  return call(`${ENDPOINT}?${new URLSearchParams({ op: 'graphic', id }).toString()}`, {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png,
  });
}

/** Wideo z dysku w elemencie `<video>` (do klatki i sprawdzenia, czy przeglądarka je odtwarza); po użyciu — `revoke`. */
function loadVideo(file: Blob): Promise<{ video: HTMLVideoElement; revoke: () => void }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const revoke = () => {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
  return new Promise((resolve, reject) => {
    video.onloadeddata = () => resolve({ video, revoke });
    video.onerror = () => {
      revoke();
      reject(new VisualizationCallError(
        'Przeglądarka nie odtwarza tego pliku — wgraj go w aplikacji Mavinci na Maca (MOV, ProRes, HEVC) albo zapisz jako MP4 (H.264).', 400, {},
      ));
    };
    video.src = url;
  });
}

/** Okno postępu wgrywania wideo: tytuł i opis (kompresja, wysyłanie). */
export type VideoUploadStatus = (title: string, description: string) => void;

const clock = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/**
 * MP4 do magazynu wizualizacji: skrót treści, plik prosto do magazynu podpisanym adresem (`op=video_upload`) i sprawdzenie na
 * serwerze (`op=video_done`). Zwraca ścieżkę i podpisany adres.
 */
export async function sendVisualizationVideo(id: string, upload: Blob, onStatus?: VideoUploadStatus): Promise<{ path: string; url: string | null }> {
  onStatus?.('Wgrywam wideo', 'Wysyłam film do wizualizacji — nie zamykaj karty.');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await upload.arrayBuffer()));
  const hash = Array.from(digest.slice(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const prepared = await visualizationPost('video_upload', { id, hash, bytes: upload.size }) as { path: string; exists: boolean; uploadUrl: string | null };
  if (!prepared.exists && prepared.uploadUrl) {
    let ok = false;
    try {
      const res = await fetch(prepared.uploadUrl, {
        method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: upload,
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (!ok) throw new VisualizationCallError('Nie udało się wysłać wideo — sprawdź połączenie i spróbuj ponownie.', 502, {});
  }
  const done = await visualizationPost('video_done', { id, path: prepared.path }) as { path: string; url: string | null };
  return { path: done.path, url: done.url ?? null };
}

/**
 * Film złożony na płótnie ekranu (u496, „Makieta ekranu”): kompresja z ułożeniem w przeglądarce (trwa tyle, ile film) i zapis
 * w magazynie. Zwraca ścieżkę i podpisany adres.
 */
export async function uploadLaidOutVideo(id: string, file: File, layout: VideoLayout, maxBytes: number, onStatus?: VideoUploadStatus) {
  const mimeType = recorderType();
  if (!mimeType) {
    throw new VisualizationCallError('Ta przeglądarka nie składa wideo — użyj Chrome albo Safari albo aplikacji Mavinci na Maca.', 415, {});
  }
  let laid: File;
  try {
    laid = await compressScreenVideo(file, {
      mimeType, layout,
      onProgress: (progress) => onStatus?.('Układam wideo na ekranie', progress.paused
        ? `Wstrzymane na ${progress.percent}% — wróć do tej karty, aby dokończyć.`
        : `${progress.percent}% · ${clock(progress.done)} z ${clock(progress.total)} — trwa tyle, ile film; nie przełączaj karty.`),
    });
  } catch (error) {
    throw new VisualizationCallError(error instanceof Error ? error.message : 'Nie udało się ułożyć filmu na ekranie.', 415, {});
  }
  if (laid.size > maxBytes) {
    throw new VisualizationCallError(`Wideo ma ${Math.round(laid.size / 1024 / 1024)} MB — najwyżej ${Math.round(maxBytes / 1024 / 1024)} MB. Skróć film.`, 413, {});
  }
  return sendVisualizationVideo(id, laid, onStatus);
}

/**
 * Wideo na ekran LED albo telewizor (u422): plik wideo → klatka (sekunda filmu, krótszy — jego trzecia część) jako grafika ekranu
 * (`params.image` — pliki wizualizatora i podgląd), skrót treści, wysłanie pliku prosto do magazynu podpisanym adresem
 * i sprawdzenie na serwerze. Od u494 duży plik (powyżej 60 MB, ponad `maxPx`, inny format niż MP4 — np. 500 MB z kamery) jest
 * najpierw kompresowany w przeglądarce do MP4 `maxPx` (`videoCompress.ts`, postęp w `onStatus`); w magazynie do `maxBytes`.
 * `maxPx` — 1920 px, a od u496 na ekran LED z rozdzielczością kabinetu — rozdzielczość ekranu (do 3840 px; klatka tak samo).
 * Zwraca ścieżki i podpisane adresy wideo i klatki.
 */
export async function uploadVisualizationVideo(
  id: string, file: File, maxPx: number, maxBytes: number, posterAt: number, onStatus?: VideoUploadStatus,
): Promise<{ video: { path: string; url: string | null }; poster: { path: string; url: string | null } }> {
  if (!isVideoFile(file)) throw new VisualizationCallError('To nie jest plik wideo (MP4, MOV, M4V, WebM).', 400, {});
  const { video, revoke } = await loadVideo(file);
  let poster: Blob | null = null;
  let sourceWidth = 0;
  let sourceHeight = 0;
  try {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const at = duration > 3 * posterAt ? posterAt : duration / 3;
    if (at > 0) {
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        video.currentTime = at;
      });
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new VisualizationCallError('Plik nie ma obrazu wideo.', 400, {});
    sourceWidth = width;
    sourceHeight = height;
    const scale = Math.min(1, maxPx / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new VisualizationCallError('Przeglądarka nie przygotowała klatki wideo.', 400, {});
    context.fillStyle = '#000000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    poster = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    revoke();
  }
  if (!poster) throw new VisualizationCallError('Przeglądarka nie przygotowała klatki wideo.', 400, {});
  // Kompresja (u494): MP4 do `maxPx` i do 60 MB idzie bez zmian; większy albo w innym formacie — MP4 `maxPx` w przeglądarce.
  let upload: File = file;
  if (!videoFits(file, sourceWidth, sourceHeight, maxPx)) {
    const mimeType = recorderType();
    if (mimeType) {
      onStatus?.('Kompresuję wideo', 'Przygotowuję film…');
      try {
        upload = await compressScreenVideo(file, {
          mimeType, longEdge: maxPx,
          onProgress: (progress) => onStatus?.('Kompresuję wideo', progress.paused
            ? `Wstrzymane na ${progress.percent}% — wróć do tej karty, aby dokończyć.`
            : `${progress.percent}% · ${clock(progress.done)} z ${clock(progress.total)} — kompresja trwa tyle, ile film; nie przełączaj karty.`),
        });
      } catch (error) {
        throw new VisualizationCallError(error instanceof Error ? error.message : 'Nie udało się skompresować filmu.', 415, {});
      }
    } else if (!(isMp4File(file) && file.size <= maxBytes)) {
      throw new VisualizationCallError(
        'Ta przeglądarka nie kompresuje wideo — użyj Chrome albo Safari, wgraj film w aplikacji Mavinci na Maca albo zapisz go jako MP4 do 200 MB.', 415, {},
      );
    }
  }
  if (upload.size > maxBytes) {
    throw new VisualizationCallError(`Wideo ma ${Math.round(upload.size / 1024 / 1024)} MB — najwyżej ${Math.round(maxBytes / 1024 / 1024)} MB. Skróć film.`, 413, {});
  }
  const done = await sendVisualizationVideo(id, upload, onStatus);
  const image = await uploadVisualizationGraphic(id, new File([poster], 'klatka.png', { type: 'image/png' }), maxPx);
  return { video: done, poster: image };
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
    /** Lista użytego sprzętu z ostatniego przeliczenia i jej zakres (u538) — do checklisty eventu i kalkulacji. */
    equipment?: VisualizationEquipmentLine[];
    equipmentScope?: VisualizationEquipmentScope;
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
  /** Wideo na ekranach: ścieżka (`params.video`) → podpisany adres na godzinę (u422). */
  videos?: Record<string, string>;
  /** Akceptacja materiału i skali ekranu przez klienta (u496); `null` / brak — nie zaakceptował (albo starszy serwer). */
  screenApproval?: ScreenApproval | null;
}

/** Akceptacja materiału i skali ekranu LED w linku dla klienta (u496): kto, kiedy, czy dotyczy zapisanej sceny. */
export interface ScreenApproval {
  name: string;
  at: string;
  /** `false` — ekrany zmieniono po akceptacji (klient akceptuje od nowa). */
  current: boolean;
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
