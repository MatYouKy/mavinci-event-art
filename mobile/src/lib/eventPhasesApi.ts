import { supabase } from './supabase';

/*
 * Ustalanie faz eventu w telefonie i na tablecie (zakładka „Timeline”) — te same dane co harmonogram w CRM i na Macu:
 * typy faz (bez duplikatów nazw, kolejność załadunek → rozładunek), podpowiedź godzin nowej fazy (`suggestPhaseTimes`)
 * i czasy przejazdu z logistyki liczy serwer CRM (`GET /bridge/native/v1/events/card?op=tab&tab=phases`, token sesji,
 * RLS jak w CRM). Bez połączenia z serwerem — typy faz z bazy, bez podpowiedzi (godziny wpisuje się ręcznie).
 * Zapisy faz idą wprost do bazy jak w CRM (`event_phases`, `save_flexible_travel_phase`).
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');

export type PhaseTypeOption = {
  id: string;
  name: string;
  color: string | null;
  /** Domyślny czas trwania (godziny); dojazd i powrót — z logistyki albo brak. */
  durationHours: number | null;
  /** Kolejność w harmonogramie: 1 załadunek, 2 dojazd, 3 montaż, 3,5 gotowość, 4 realizacja, 5 demontaż, 6 powrót, 7 rozładunek. */
  rank: number;
};

export type PhaseSetup = {
  phaseTypes: PhaseTypeOption[];
  /** Podpowiedź godzin nowej fazy danego typu (null — brak, np. bez trasy w logistyce). */
  suggestions: Record<string, { start: string; end: string } | null>;
  /** Planowany przejazd z logistyki (minuty) — najdłuższy z aut eventu. */
  travel: { outbound: number | null; inbound: number | null };
  eventStart: string | null;
  eventEnd: string | null;
  /** `local` — serwer CRM niedostępny: typy z bazy, bez podpowiedzi. */
  source: 'server' | 'local';
};

const RANKS: Record<string, number> = {
  załadunek: 1,
  dojazd: 2,
  montaż: 3,
  gotowość: 3.5,
  realizacja: 4,
  demontaż: 5,
  powrót: 6,
  rozładunek: 7,
};
const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl-PL');
/** Kolejność typu jak w CRM (`phaseRank`). */
export const phaseTypeRank = (name: string, priority: number | null | undefined) => RANKS[name.trim().toLocaleLowerCase('pl-PL')] ?? Number(priority ?? 0);
export const isTravelRank = (rank: number) => rank === 2 || rank === 6;

const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

async function fromServer(eventId: string): Promise<PhaseSetup> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  const response = await fetch(
    `${CRM_URL}/bridge/native/v1/events/card?op=tab&tab=phases&eventId=${encodeURIComponent(eventId)}`,
    { headers: { Authorization: `Bearer ${session.access_token}`, 'x-mavinci-client': 'phone', Accept: 'application/json' } },
  );
  const body = (await response.json().catch(() => null)) as { data?: any; error?: string } | null;
  if (!response.ok || !body?.data) throw new Error(body?.error || `Serwer CRM nie odpowiedział (HTTP ${response.status}).`);
  const data = body.data;
  const suggestions: PhaseSetup['suggestions'] = {};
  for (const [id, value] of Object.entries((data.suggestions ?? {}) as Record<string, any>)) {
    suggestions[id] = value && text(value.start) && text(value.end) ? { start: value.start, end: value.end } : null;
  }
  return {
    phaseTypes: ((data.phaseTypes ?? []) as any[])
      .filter((type) => type?.id && type?.name)
      .map((type) => ({
        id: String(type.id),
        name: String(type.name),
        color: text(type.color),
        durationHours: number(type.durationHours),
        rank: number(type.rank) ?? 0,
      })),
    suggestions,
    travel: { outbound: number(data.travel?.outbound), inbound: number(data.travel?.inbound) },
    eventStart: text(data.event?.start),
    eventEnd: text(data.event?.end),
    source: 'server',
  };
}

async function fromDatabase(eventId: string): Promise<PhaseSetup> {
  const [types, event] = await Promise.all([
    supabase
      .from('event_phase_types')
      .select('id, name, color, default_duration_hours, sequence_priority, updated_at, created_at')
      .eq('is_active', true)
      .order('sequence_priority', { ascending: true }),
    supabase.from('events').select('event_date, event_end_date').eq('id', eventId).maybeSingle(),
  ]);
  if (types.error) throw new Error('Nie udało się wczytać typów faz.');
  // Jedna definicja na nazwę — najnowsza (jak `uniquePhaseTypes`).
  const latest = new Map<string, any>();
  const stamp = (value: unknown) => {
    const parsed = Date.parse(String(value || ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  for (const type of (types.data ?? []) as any[]) {
    const key = nameKey(String(type.name || ''));
    const previous = latest.get(key);
    if (!previous || stamp(type.updated_at) - stamp(previous.updated_at) > 0
      || (stamp(type.updated_at) === stamp(previous.updated_at) && stamp(type.created_at) > stamp(previous.created_at))) latest.set(key, type);
  }
  const eventRow = event.error ? null : (event.data as any);
  return {
    phaseTypes: Array.from(latest.values()).map((type) => {
      const rank = phaseTypeRank(String(type.name), type.sequence_priority);
      return {
        id: String(type.id),
        name: String(type.name),
        color: text(type.color),
        // Dojazd i powrót — czas z logistyki liczy serwer; bez niego godziny wpisuje się ręcznie.
        durationHours: isTravelRank(rank) ? null : number(Number(type.default_duration_hours)),
        rank,
      };
    }),
    suggestions: {},
    travel: { outbound: null, inbound: null },
    eventStart: text(eventRow?.event_date),
    eventEnd: text(eventRow?.event_end_date) ?? text(eventRow?.event_date),
    source: 'local',
  };
}

/** Typy faz, podpowiedzi godzin i przejazd z logistyki (serwer CRM; bez niego — typy z bazy). */
export async function loadPhaseSetup(eventId: string): Promise<PhaseSetup> {
  try {
    return await fromServer(eventId);
  } catch {
    return fromDatabase(eventId);
  }
}

/** „6 h (360 min)”, „1 h 30 min (90 min)”, „45 min” (`TimelineText.hours`). */
export function hoursLabel(minutes: number, withMinutes = true): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const main = rest ? `${hours} h ${rest} min` : `${hours} h`;
  return withMinutes ? `${main} (${total} min)` : main;
}
