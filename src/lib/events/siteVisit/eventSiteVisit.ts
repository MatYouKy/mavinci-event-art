/*
 * Wizja lokalna (u575) — opcjonalny zapis przy wydarzeniu: kluczowe informacje, prąd, wjazd i rozładunek, godziny montażu,
 * wymiary, problemy i zdjęcia. Tabela `event_site_visits` (migracja 20261227230000_event_cancellation_site_visit.sql),
 * obszar „realizacja”. Zapis: `can_edit_event_site_visit` (zarządzający wydarzeniem, kierownik, prowadzący, magazyn).
 * Zdjęcia w buckecie `event-files`, ścieżka `<wydarzenie>/site-visit/<wizja>/…`. Opis: docs/event-site-visit.md.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const SITE_VISIT_PHOTO_BUCKET = 'event-files';
export const SITE_VISIT_PHOTO_LIMIT = 40;
export const SITE_VISIT_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const SITE_VISIT_SEVERITIES = ['info', 'warning', 'blocker'] as const;
export type SiteVisitSeverity = (typeof SITE_VISIT_SEVERITIES)[number];

export type SiteVisitDimension = { label: string; value: string };
export type SiteVisitProblem = { id: string; text: string; severity: SiteVisitSeverity; resolved: boolean };
export type SiteVisitPhoto = { path: string; caption: string | null };

export type EventSiteVisit = {
  id: string;
  event_id: string;
  visit_date: string | null;
  visited_by: string | null;
  attendees: string | null;
  key_info: string | null;
  power: string | null;
  access: string | null;
  setup_window: string | null;
  dimensions: SiteVisitDimension[];
  problems: SiteVisitProblem[];
  photos: SiteVisitPhoto[];
  updated_at: string | null;
};

export type SiteVisitDraft = Omit<EventSiteVisit, 'id' | 'event_id' | 'updated_at'> & { id: string | null };

export const SITE_VISIT_COLUMNS =
  'id, event_id, visit_date, visited_by, attendees, key_info, power, access, setup_window, dimensions, problems, photos, updated_at';

/** Podpowiedzi wymiarów przy nowej wizji — puste wartości nie są zapisywane. */
export const SITE_VISIT_DIMENSION_HINTS = ['Sala (dł. × szer.)', 'Wysokość sali', 'Scena / podest', 'Drzwi / wjazd (szer. × wys.)', 'Odległość od rozładunku'];

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

export function parseSiteVisit(raw: Record<string, unknown>): EventSiteVisit {
  const array = (value: unknown) => (Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') as Record<string, unknown>[] : []);
  return {
    id: String(raw.id),
    event_id: String(raw.event_id),
    visit_date: text(raw.visit_date),
    visited_by: text(raw.visited_by),
    attendees: text(raw.attendees),
    key_info: text(raw.key_info),
    power: text(raw.power),
    access: text(raw.access),
    setup_window: text(raw.setup_window),
    dimensions: array(raw.dimensions).map((item) => ({ label: String(item.label ?? ''), value: String(item.value ?? '') })),
    problems: array(raw.problems).map((item) => ({
      id: String(item.id ?? ''),
      text: String(item.text ?? ''),
      severity: (SITE_VISIT_SEVERITIES as readonly string[]).includes(String(item.severity)) ? item.severity as SiteVisitSeverity : 'warning',
      resolved: item.resolved === true,
    })),
    photos: array(raw.photos).map((item) => ({ path: String(item.path ?? ''), caption: text(item.caption) })),
    updated_at: text(raw.updated_at),
  };
}

export function emptySiteVisit(employeeId: string | null): SiteVisitDraft {
  return {
    id: null, visit_date: new Date().toISOString().slice(0, 10), visited_by: employeeId, attendees: null, key_info: null,
    power: null, access: null, setup_window: null,
    dimensions: SITE_VISIT_DIMENSION_HINTS.map((label) => ({ label, value: '' })),
    problems: [], photos: [],
  };
}

export const siteVisitDraft = (visit: EventSiteVisit): SiteVisitDraft => ({
  id: visit.id, visit_date: visit.visit_date, visited_by: visit.visited_by, attendees: visit.attendees, key_info: visit.key_info,
  power: visit.power, access: visit.access, setup_window: visit.setup_window,
  dimensions: visit.dimensions.length ? visit.dimensions : [{ label: '', value: '' }],
  problems: visit.problems, photos: visit.photos,
});

/** Wiersz do zapisu: puste wymiary i problemy odpadają (baza robi to samo). */
export function siteVisitPayload(eventId: string, draft: SiteVisitDraft) {
  const clean = (value: string | null) => (value && value.trim() ? value.trim() : null);
  return {
    event_id: eventId,
    visit_date: draft.visit_date || null,
    visited_by: draft.visited_by || null,
    attendees: clean(draft.attendees),
    key_info: clean(draft.key_info),
    power: clean(draft.power),
    access: clean(draft.access),
    setup_window: clean(draft.setup_window),
    dimensions: draft.dimensions.filter((item) => item.label.trim() && item.value.trim()).map((item) => ({ label: item.label.trim(), value: item.value.trim() })),
    problems: draft.problems.filter((item) => item.text.trim()).map((item) => ({ ...item, text: item.text.trim() })),
    photos: draft.photos,
  };
}

/** Nowy problem z identyfikatorem (baza nadaje go też, gdy brak). */
export const newSiteVisitProblem = (severity: SiteVisitSeverity = 'warning'): SiteVisitProblem => ({
  id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  text: '', severity, resolved: false,
});

export function siteVisitPhotoPath(eventId: string, folder: string, fileName: string): string {
  // „Zdjęcie sali ź.jpg” → „Zdjecie-sali-z.jpg”: bez znaków diakrytycznych (ł nie rozkłada się w NFKD).
  const safe = fileName.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[łŁ]/g, (c) => (c === 'ł' ? 'l' : 'L'))
    .replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/-(\.[a-zA-Z0-9]+)$/, '$1').slice(-80) || 'zdjecie.jpg';
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${eventId}/site-visit/${folder}/${unique}-${safe}`;
}

/** Otwarte problemy „blokuje” — ostrzeżenie przy wizji i na karcie imprezy. */
export const openBlockers = (visits: EventSiteVisit[]) =>
  visits.flatMap((visit) => visit.problems.filter((problem) => problem.severity === 'blocker' && !problem.resolved));

export async function fetchSiteVisits(client: SupabaseClient, eventId: string): Promise<EventSiteVisit[]> {
  const { data, error } = await client.from('event_site_visits').select(SITE_VISIT_COLUMNS).eq('event_id', eventId)
    .order('visit_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => parseSiteVisit(row as Record<string, unknown>));
}

export async function canEditSiteVisit(client: SupabaseClient, eventId: string): Promise<boolean> {
  const { data, error } = await client.rpc('can_edit_event_site_visit', { p_event: eventId });
  if (error) return false;
  return data === true;
}

export async function saveSiteVisit(client: SupabaseClient, eventId: string, draft: SiteVisitDraft): Promise<EventSiteVisit> {
  const payload = siteVisitPayload(eventId, draft);
  const query = draft.id
    ? client.from('event_site_visits').update(payload).eq('id', draft.id).select(SITE_VISIT_COLUMNS).single()
    : client.from('event_site_visits').insert(payload).select(SITE_VISIT_COLUMNS).single();
  const { data, error } = await query;
  if (error) throw error;
  return parseSiteVisit(data as Record<string, unknown>);
}

export async function deleteSiteVisit(client: SupabaseClient, visit: EventSiteVisit): Promise<void> {
  const { error } = await client.from('event_site_visits').delete().eq('id', visit.id);
  if (error) throw error;
  const paths = visit.photos.map((photo) => photo.path);
  if (paths.length) await client.storage.from(SITE_VISIT_PHOTO_BUCKET).remove(paths);
}

export const siteVisitPhotoUrl = (client: SupabaseClient, path: string) =>
  client.storage.from(SITE_VISIT_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
