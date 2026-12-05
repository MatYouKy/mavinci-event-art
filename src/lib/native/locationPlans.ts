import 'server-only';
import { randomUUID } from 'node:crypto';
import type { NativeContext } from './auth';
import { CadServiceError, runCadJob } from './cadService';
import {
  defaultPlanName, LOCATION_PLAN_BUCKET, LOCATION_PLAN_MAX_MB, locationPlanExtensionOk, locationPlanFromRow, matchPlanRooms,
  type LocationPlan,
} from '@/lib/CRM/locations/locationPlans';

/*
 * Rzuty obiektu w lokalizacji (`location_plans`): wgranie (plik → wizualizator na serwerze `POST /v1/rzut` → plik źródłowy,
 * DXF w metrach i podgląd w magazynie `location-plans`, części sal dopasowane do sal po nazwie), lista z adresami plików,
 * zmiana nazwy, usunięcie. Sesją pracownika — RLS jak w CRM (zmiany: administrator albo `locations_manage`).
 */

type Room = { id: string; name: string };

const CONTENT_TYPES: Record<string, string> = { dxf: 'image/vnd.dxf', dwg: 'image/vnd.dwg', pdf: 'application/pdf' };

async function locationRooms(ctx: NativeContext, locationId: string): Promise<{ exists: boolean; rooms: Room[] }> {
  const { data, error } = await ctx.supabase.from('locations').select('id,rooms').eq('id', locationId).maybeSingle();
  if (error) throw error;
  const rooms = Array.isArray(data?.rooms) ? (data.rooms as Record<string, unknown>[]) : [];
  return {
    exists: !!data,
    rooms: rooms.flatMap((room) => (typeof room?.id === 'string' ? [{ id: room.id, name: typeof room.name === 'string' ? room.name : '' }] : [])),
  };
}

/** Rzuty lokalizacji z adresami podglądu, pliku źródłowego i DXF (na godzinę). */
export async function listLocationPlans(ctx: NativeContext, locationId: string) {
  const [{ rooms }, { data, error }] = await Promise.all([
    locationRooms(ctx, locationId),
    ctx.supabase.from('location_plans').select('*').eq('location_id', locationId).order('sort_order').order('created_at'),
  ]);
  if (error) throw error;
  const plans = (data || []).map((row) => locationPlanFromRow(row as Record<string, unknown>, rooms)).filter((p): p is LocationPlan => !!p);
  const paths = plans.flatMap((plan) => [plan.previewPath, plan.sourcePath, ...(plan.dxfPath ? [plan.dxfPath] : [])]);
  const links = new Map<string, string>();
  if (paths.length) {
    const { data: signed, error: signError } = await ctx.supabase.storage.from(LOCATION_PLAN_BUCKET).createSignedUrls(paths, 3600);
    if (signError) throw signError;
    for (const entry of signed || []) if (entry.path && entry.signedUrl) links.set(entry.path, entry.signedUrl);
  }
  return plans.map((plan) => ({
    ...plan,
    links: { preview: links.get(plan.previewPath) ?? null, source: links.get(plan.sourcePath) ?? null, dxf: plan.dxfPath ? links.get(plan.dxfPath) ?? null : null },
  }));
}

/**
 * Wgranie rzutu: wizualizator na serwerze liczy części sal i podgląd, pliki trafiają do `location-plans`, wiersz do
 * `location_plans`. `name` — puste: z części sal („Nautica 1, … i Concordia”) albo z nazwy pliku.
 */
/**
 * Wgranie rzutu. PDF bez opisanych wymiarów (wizualizator nie zna skali) zwraca `needsScale` — CRM i Mac pytają wtedy
 * o skalę rysunku i wgrywają plik ponownie z `scale` (N dla 1:N).
 */
export async function uploadLocationPlan(
  ctx: NativeContext, locationId: string, file: { name: string; bytes: Uint8Array }, name?: string | null,
  scale?: number | null,
): Promise<{ error: string; needsScale?: boolean } | { plan: LocationPlan }> {
  const sourceName = file.name.slice(-255);
  if (!locationPlanExtensionOk(sourceName)) return { error: `Nieobsługiwany plik ${sourceName} — rzut w DXF, DWG albo PDF.` };
  if (file.bytes.byteLength > LOCATION_PLAN_MAX_MB * 1024 * 1024) return { error: `${sourceName} przekracza ${LOCATION_PLAN_MAX_MB} MB.` };
  const s = ctx.supabase;
  const [{ exists, rooms }, { data: canManage, error: rpcError }] = await Promise.all([
    locationRooms(ctx, locationId),
    s.rpc('location_plans_can_manage'),
  ]);
  if (rpcError) return { error: rpcError.message || 'Rzuty obiektu nie są jeszcze dostępne — uruchom migrację 20261212180000.' };
  if (!exists) return { error: 'Nie znaleziono lokalizacji.' };
  if (!canManage) return { error: 'Nie masz uprawnień do zmiany lokalizacji.' };
  const isPdf = sourceName.toLowerCase().endsWith('.pdf');
  const query = new URLSearchParams();
  if (isPdf && scale) query.set('skala', String(scale));
  let job;
  try {
    job = await runCadJob('/v1/rzut', file.bytes, sourceName, query);
  } catch (error) {
    if (error instanceof CadServiceError) {
      // Komunikat wizualizatora (pdf_plan.py): „… podaj skalę ręcznie (np. 1:100) albo wgraj rzut w DXF.”
      const needsScale = isPdf && !scale && /podaj skalę ręcznie/.test(error.message);
      return needsScale ? { error: error.message, needsScale } : { error: error.message };
    }
    throw error;
  }
  if (!job.files.podglad) return { error: 'Wizualizator nie zwrócił podglądu rzutu.' };
  const id = randomUUID();
  const ext = sourceName.toLowerCase().split('.').pop() || 'dxf';
  const folder = `${locationId}/${id}`;
  const uploads: [string, Uint8Array, string][] = [
    [`${folder}/zrodlo.${ext}`, file.bytes, CONTENT_TYPES[ext] || 'application/octet-stream'],
    [`${folder}/podglad.png`, job.files.podglad, 'image/png'],
  ];
  if (job.files.dxf) uploads.push([`${folder}/rzut.dxf`, job.files.dxf, 'image/vnd.dxf']);
  const bucket = s.storage.from(LOCATION_PLAN_BUCKET);
  for (const [path, bytes, contentType] of uploads) {
    const { error } = await bucket.upload(path, bytes, { contentType, cacheControl: '31536000', upsert: false });
    if (error) {
      await bucket.remove(uploads.map(([p]) => p));
      return { error: `Błąd podczas zapisywania rzutu: ${error.message}` };
    }
  }
  // Linie rzutu dla edytora wizualizacji (migracja 20261212190000: kolumna `lines_path`, JSON w magazynie) — bez nich rzut
  // i tak się zapisuje (edytor pokaże wtedy podgląd PNG).
  let linesPath: string | null = null;
  if (job.files.linie) {
    const path = `${folder}/linie.json`;
    const { error } = await bucket.upload(path, job.files.linie, { contentType: 'application/json', cacheControl: '31536000', upsert: false });
    if (!error) {
      linesPath = path;
      uploads.push([path, job.files.linie, 'application/json']);
    }
  }
  const parts = Array.isArray(job.report.czesci) ? (job.report.czesci as { nazwa?: unknown }[]) : [];
  const partNames = parts.map((part) => (typeof part.nazwa === 'string' ? part.nazwa : '')).filter(Boolean);
  const matched = matchPlanRooms(partNames, rooms);
  const report = { ...job.report };
  delete (report as Record<string, unknown>).pliki;
  const values: Record<string, unknown> = {
    id, location_id: locationId, name: (name || '').trim().slice(0, 200) || defaultPlanName(partNames, sourceName),
    source_name: sourceName, source_path: uploads[0][0], preview_path: uploads[1][0], dxf_path: job.files.dxf ? `${folder}/rzut.dxf` : null,
    report, room_ids: Object.values(matched).filter((roomId): roomId is string => !!roomId),
  };
  if (linesPath) values.lines_path = linesPath;
  let { data: row, error } = await s.from('location_plans').insert(values).select('*').maybeSingle();
  if (error && linesPath && (error.code === '42703' || error.code === 'PGRST204')) {
    // Baza bez migracji 20261212190000 — rzut bez linii dla edytora.
    delete values.lines_path;
    ({ data: row, error } = await s.from('location_plans').insert(values).select('*').maybeSingle());
  }
  if (error || !row) {
    await bucket.remove(uploads.map(([p]) => p));
    return { error: error?.message || 'Nie masz uprawnień do zmiany lokalizacji.' };
  }
  return { plan: locationPlanFromRow(row as Record<string, unknown>, rooms) as LocationPlan };
}

export async function renameLocationPlan(ctx: NativeContext, planId: string, name: string): Promise<string | null> {
  const clean = name.trim().slice(0, 200);
  if (!clean) return 'Podaj nazwę rzutu.';
  const { data, error } = await ctx.supabase.from('location_plans').update({ name: clean }).eq('id', planId).select('id');
  if (error) return error.message || 'Błąd podczas zapisywania';
  return data?.length ? null : 'Nie masz uprawnień do zmiany lokalizacji.';
}

/** Usunięcie rzutu z plikami. */
export async function deleteLocationPlan(ctx: NativeContext, planId: string): Promise<string | null> {
  const s = ctx.supabase;
  const { data: row, error: readError } = await s.from('location_plans').select('*').eq('id', planId).maybeSingle();
  if (readError) return readError.message || 'Błąd podczas usuwania';
  const plan = locationPlanFromRow(row as Record<string, unknown> | null);
  if (!plan) return null;
  const { data: removed, error } = await s.from('location_plans').delete().eq('id', planId).select('id');
  if (error) return error.message || 'Błąd podczas usuwania';
  if (!removed?.length) return 'Nie masz uprawnień do zmiany lokalizacji.';
  const { error: filesError } = await s.storage.from(LOCATION_PLAN_BUCKET)
    .remove([plan.sourcePath, plan.previewPath, ...(plan.dxfPath ? [plan.dxfPath] : [])]);
  if (filesError) console.error('[native-locations] plan files', filesError.message);
  return null;
}
