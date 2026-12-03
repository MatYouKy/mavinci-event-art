import type { SupabaseClient } from '@supabase/supabase-js';

/*
 * „Inne eventy tego dnia” w zapytaniu (u352) — liczba eventów (bez anulowanych i bez eventu tego zapytania), które trwają
 * w dniu terminu zapytania (strefa Warszawy, także wielodniowe). Liczone uprawnieniami oglądającego (RLS), tylko w CRM —
 * klient na stronie tego nie widzi. Pusty tekst, gdy zapytanie nie ma konkretnej daty.
 */

/** Początek i koniec dnia YYYY-MM-DD w Warszawie jako ISO UTC. */
export function warsawDayRange(day: string): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const noon = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(noon.getTime()) || noon.toISOString().slice(0, 10) !== day) return null;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' }).format(noon));
  const offsetMs = (hour - 12) * 3_600_000;
  const start = Date.parse(`${day}T00:00:00Z`) - offsetMs;
  const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
  return { start: iso(start), end: iso(start + 86_400_000) };
}

export function sameDayLabel(count: number) {
  if (count === 0) return 'Brak innych eventów tego dnia';
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return `W tym dniu: ${count} ${count === 1 ? 'inny event' : few ? 'inne eventy' : 'innych eventów'}`;
}

export async function sameDayEventsText(supabase: SupabaseClient, termin: unknown, excludeEventId?: string | null): Promise<string> {
  const day = typeof termin === 'string' ? termin.slice(0, 10) : '';
  const range = warsawDayRange(day);
  if (!range) return '';
  let query = supabase.from('events').select('id', { count: 'exact', head: true })
    .lt('event_date', range.end)
    .or(`event_end_date.gte.${range.start},and(event_end_date.is.null,event_date.gte.${range.start})`)
    .neq('status', 'cancelled');
  if (excludeEventId) query = query.neq('id', excludeEventId);
  const { count, error } = await query;
  if (error) return '';
  return sameDayLabel(Number(count || 0));
}
