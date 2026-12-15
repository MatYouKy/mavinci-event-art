/*
 * Światła na żywo z Mavinci LIVE (Light Desk, aplikacja Electron w repo quizgame): co 100 ms broadcast `look` na prywatnym
 * kanale Realtime `light-live:<id wizualizacji>` (migracja 20261214201707_light_live_channel.sql). Wpis elementu sceny:
 * obiekt `LiveLook` (cała lampa, kierunek głowy, piksele i korpus — każda komórka lampy osobno). Wygląd zastępuje zapisane
 * światło tylko w widoku edytora (bez zapisu w scenie); `bye` — Mavinci LIVE przestał nadawać.
 * Tylko CRM (przeglądarka); aplikacja mobilna i Mac nie mają podglądu na żywo.
 */
import type { SceneItem, SceneParamValue } from './visualizationScene';

/**
 * Wygląd urządzenia z Mavinci LIVE: `l` — jasność 0–100, `c` — kolor całej lampy, `a` — [pochylenie°, obrót°] głowy,
 * `px` — piksele w kolejności kanałów [jasność, kolor] (żarówki Portmana, diody listwy, segmenty washa), `b` — korpus
 * z własnym kolorem obok pikseli (aura Portmana).
 */
export interface LiveLook {
  l: number;
  c: string;
  a?: [number, number];
  px?: Array<[number, string]>;
  b?: [number, string];
}
export interface LiveLooks { at: number; items: Record<string, LiveLook> }

export const LIGHT_LIVE_TOPIC = (visualizationId: string) => `light-live:${visualizationId}`;
/** Bez wiadomości dłużej niż tyle — „brak sygnału” (Mavinci LIVE nadaje co najmniej raz na sekundę). */
export const LIGHT_LIVE_STALE_MS = 3000;

const HEX = /^#[0-9a-f]{6}$/i;

const level100 = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null;
};
const pair = (value: unknown): [number, string] | null => {
  if (!Array.isArray(value) || value.length < 2) return null;
  const l = level100(value[0]);
  const c = String(value[1]);
  return l !== null && HEX.test(c) ? [l, c.toLowerCase()] : null;
};

/** Odczyt wiadomości `look` (z zabezpieczeniem przed niepoprawnymi wpisami). */
export function parseLiveLooks(payload: unknown): LiveLooks | null {
  const raw = payload as { t?: unknown; items?: unknown } | null;
  if (!raw || typeof raw.items !== 'object' || raw.items === null) return null;
  const items: Record<string, LiveLook> = {};
  for (const [id, value] of Object.entries(raw.items as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const v = value as Record<string, unknown>;
    const main = pair([v.l, v.c]);
    if (!main) continue;
    const look: LiveLook = { l: main[0], c: main[1] };
    if (Array.isArray(v.a) && v.a.length === 2 && v.a.every((n) => Number.isFinite(Number(n)))) look.a = [Number(v.a[0]), Number(v.a[1])];
    if (Array.isArray(v.px)) {
      const cells = v.px.map(pair);
      if (cells.length && cells.every(Boolean)) look.px = cells as Array<[number, string]>;
    }
    const body = pair(v.b);
    if (body) look.b = body;
    items[id] = look;
  }
  return { at: Number(raw.t) || Date.now(), items };
}

/**
 * Piksel z Mavinci LIVE dla komórki lampy w wizualizacji (`index` z `count`): ta sama liczba — po kolei; Portman P1 (7 komórek,
 * w wizualizacji środek pierwszy, w Light Desk — ostatni); inna liczba — proporcjonalnie.
 */
export function liveCellIndex(index: number, count: number, liveCount: number, portmanP1 = false): number {
  if (liveCount <= 0) return -1;
  if (portmanP1 && count === 7 && liveCount === 7) return index === 0 ? 6 : index - 1;
  if (count === liveCount) return index;
  return Math.min(liveCount - 1, Math.floor((index * liveCount) / Math.max(1, count)));
}

/** Barwa i jasność grupy pikseli (snop odcinka listwy, ramienia P2): kolor ważony jasnością, jasność — najjaśniejszy. */
export function mixLiveCells(cells: Array<[number, string]>): [number, string] {
  let level = 0;
  let r = 0; let g = 0; let b = 0; let weight = 0;
  for (const [l, color] of cells) {
    level = Math.max(level, l);
    const n = parseInt(color.slice(1), 16);
    r += ((n >> 16) & 255) * l; g += ((n >> 8) & 255) * l; b += (n & 255) * l; weight += l;
  }
  if (weight <= 0) return [0, cells[0]?.[1] ?? '#ffffff'];
  const hex = (v: number) => Math.round(v / weight).toString(16).padStart(2, '0');
  return [level, `#${hex(r)}${hex(g)}${hex(b)}`];
}

/**
 * Elementy sceny ze światłami na żywo. Na żywo każde urządzenie słucha tylko Mavinci LIVE: bez wpisu (lampa niepowiązana
 * w Light Desk albo nic jeszcze nie przyszło) — zgaszone, zapisane światło sceny nie gra.
 */
export function withLiveLooks(items: SceneItem[], looks: Record<string, LiveLook> | null): SceneItem[] {
  return items.map((item) => {
    if (item.kind !== 'fixture') return item;
    const look = looks?.[item.id];
    if (!look) return { ...item, params: { ...item.params, light_on: false, light_level: 0 } };
    const params: Record<string, SceneParamValue> = { ...item.params, light_on: look.l > 0, light_color: look.c, light_level: look.l };
    if (look.a) {
      params.aim_tilt = look.a[0];
      params.aim_pan = look.a[1];
    }
    return { ...item, params };
  });
}
