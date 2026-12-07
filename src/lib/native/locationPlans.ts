import 'server-only';
import { randomUUID } from 'node:crypto';
import type { NativeContext } from './auth';
import { CadServiceError, runCadJob } from './cadService';
import { createZip } from '@/lib/social/zip.server';
import {
  defaultPlanName, layoutRoomSource, LOCATION_PLAN_BUCKET, LOCATION_PLAN_MAX_MB, locationPlanExtensionOk, locationPlanFromRow,
  matchPlanRooms, planNameKey, type LocationPlan,
} from '@/lib/CRM/locations/locationPlans';
import {
  checkLayoutDrawing, checkSplitDrawing, contacts, placePoint, placeRect, placeRing, rectRing, ringCentre, slidingBand, slidingContacts,
  wallsInnerRect, type LayoutDrawing, type PlanLinesLike, type Rect, type Ring, type SplitDrawing,
} from '@/lib/CRM/locations/roomLayout';

/*
 * Rzuty w lokalizacji (`location_plans`): wgranie (plik → wizualizator na serwerze `POST /v1/rzut` → plik źródłowy, DXF
 * w metrach, podgląd i linie w magazynie `location-plans`, części sal dopasowane do sal po nazwie), lista z adresami plików,
 * zmiana nazwy, usunięcie. Od u412 (migracja 20261212250000, `roomLayout.ts`):
 * * rzut sali (`kind: room`) — z pliku albo z materiałów sali; zawsze z jedną częścią — obrysem sali (z pliku, narysowanym
 *   w CRM albo na start prostokątem ścian rzutu);
 * * podział (`op=drawing`) — sale narysowane na rzucie obiektu (albo obrys sali na jej rzucie): wizualizator składa DXF
 *   z częściami i ścianami przesuwnymi (`POST /v1/uklad`), zawsze od DXF z pliku (`base_dxf_path`);
 * * układ sal (`op=layout`, `kind: layout`) — rzuty sal i sale z wymiarów ustawione obok siebie; wizualizator składa z nich
 *   jeden rzut obiektu.
 * Sesją pracownika — RLS jak w CRM (zmiany: administrator albo `locations_manage`).
 */

type Row = Record<string, any>;
type Asset = { path: string; name: string; kind: string };
type Room = { id: string; name: string; heightM: number | null; lengthM: number | null; widthM: number | null; assets: Asset[] };
type JobResult = { report: Record<string, unknown>; files: Record<string, Uint8Array> };
type Failure = { error: string; needsScale?: boolean };

const CONTENT_TYPES: Record<string, string> = { dxf: 'image/vnd.dxf', dwg: 'image/vnd.dwg', pdf: 'application/pdf' };
const MATERIALS_BUCKET = 'location-materials';
const MIGRATION_HINT = 'Rzuty sal i układy sal nie są jeszcze włączone w bazie — uruchom migrację 20261212250000.';
const positive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
/** Nowe nazwy plików przy każdej zmianie — adresy z pamięci podręcznej nie pokażą starego rzutu. */
const version = () => `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
const missingColumn = (error: { code?: string } | null) => error?.code === '42703' || error?.code === 'PGRST204';

function parseRooms(value: unknown): Room[] {
  const rooms = Array.isArray(value) ? (value as Row[]) : [];
  return rooms.flatMap((room) => {
    if (typeof room?.id !== 'string') return [];
    const technical = (room.technical && typeof room.technical === 'object' ? room.technical : {}) as Row;
    const assets = Array.isArray(technical.assets) ? (technical.assets as Row[]) : [];
    return [{
      id: room.id, name: typeof room.name === 'string' ? room.name.trim() : '',
      heightM: positive(technical.height_m), lengthM: positive(technical.length_m), widthM: positive(technical.width_m),
      assets: assets.flatMap((a) => (typeof a?.path === 'string' ? [{ path: a.path, name: String(a.name || a.path.split('/').pop()), kind: String(a.kind || '') }] : [])),
    }];
  });
}

async function locationRooms(ctx: NativeContext, locationId: string): Promise<{ exists: boolean; rooms: Room[] }> {
  const { data, error } = await ctx.supabase.from('locations').select('id,rooms').eq('id', locationId).maybeSingle();
  if (error) throw error;
  return { exists: !!data, rooms: parseRooms(data?.rooms) };
}

async function canManage(ctx: NativeContext): Promise<string | null> {
  const { data, error } = await ctx.supabase.rpc('location_plans_can_manage');
  if (error) return error.message || 'Rzuty obiektu nie są jeszcze dostępne — uruchom migrację 20261212180000.';
  return data ? null : 'Nie masz uprawnień do zmiany lokalizacji.';
}

/** Rzuty lokalizacji z adresami podglądu, pliku źródłowego, DXF i linii (na godzinę). */
export async function listLocationPlans(ctx: NativeContext, locationId: string) {
  const [{ rooms }, { data, error }] = await Promise.all([
    locationRooms(ctx, locationId),
    ctx.supabase.from('location_plans').select('*').eq('location_id', locationId).order('sort_order').order('created_at'),
  ]);
  if (error) throw error;
  const plans = (data || []).map((row) => locationPlanFromRow(row as Row, rooms)).filter((p): p is LocationPlan => !!p);
  const paths = plans.flatMap((plan) => [plan.previewPath, plan.sourcePath, ...(plan.dxfPath ? [plan.dxfPath] : []), ...(plan.linesPath ? [plan.linesPath] : [])]);
  const links = new Map<string, string>();
  if (paths.length) {
    const { data: signed, error: signError } = await ctx.supabase.storage.from(LOCATION_PLAN_BUCKET).createSignedUrls(paths, 3600);
    if (signError) throw signError;
    for (const entry of signed || []) if (entry.path && entry.signedUrl) links.set(entry.path, entry.signedUrl);
  }
  return plans.map((plan) => ({
    ...plan,
    links: {
      preview: links.get(plan.previewPath) ?? null,
      source: plan.kind === 'layout' ? null : links.get(plan.sourcePath) ?? null,
      dxf: plan.dxfPath ? links.get(plan.dxfPath) ?? null : null,
      lines: plan.linesPath ? links.get(plan.linesPath) ?? null : null,
    },
  }));
}

/** Zadanie wizualizatora; komunikat wizualizatora jako błąd (PDF bez wymiarów — `needsScale`). */
async function cadJob(path: '/v1/rzut' | '/v1/uklad', bytes: Uint8Array, name: string, query?: URLSearchParams): Promise<JobResult | Failure> {
  try {
    return await runCadJob(path, bytes, name, query);
  } catch (error) {
    if (error instanceof CadServiceError) {
      // Komunikat wizualizatora (pdf_plan.py): „… podaj skalę ręcznie (np. 1:100) albo wgraj rzut w DXF.”
      const needsScale = path === '/v1/rzut' && !query?.get('skala') && name.toLowerCase().endsWith('.pdf') && /podaj skalę ręcznie/.test(error.message);
      return needsScale ? { error: error.message, needsScale } : { error: error.message };
    }
    throw error;
  }
}

/** Pliki do magazynu; błąd — usuwa już wgrane i zwraca komunikat. */
async function storeFiles(ctx: NativeContext, uploads: [string, Uint8Array, string][]): Promise<string | null> {
  const bucket = ctx.supabase.storage.from(LOCATION_PLAN_BUCKET);
  const done: string[] = [];
  for (const [path, bytes, contentType] of uploads) {
    const { error } = await bucket.upload(path, bytes, { contentType, cacheControl: '31536000', upsert: false });
    if (error) {
      if (done.length) await bucket.remove(done);
      return `Błąd podczas zapisywania rzutu: ${error.message}`;
    }
    done.push(path);
  }
  return null;
}

async function removeFiles(ctx: NativeContext, paths: (string | null | undefined)[]) {
  const list = Array.from(new Set(paths.filter((p): p is string => !!p)));
  if (!list.length) return;
  const { error } = await ctx.supabase.storage.from(LOCATION_PLAN_BUCKET).remove(list);
  if (error) console.error('[native-locations] plan files', error.message);
}

async function downloadFile(ctx: NativeContext, bucket: string, path: string): Promise<Uint8Array | null> {
  const { data, error } = await ctx.supabase.storage.from(bucket).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

const reportWithoutFiles = (report: Record<string, unknown>) => {
  const copy = { ...report };
  delete copy.pliki;
  return copy;
};
const reportParts = (report: Row | null | undefined) => (Array.isArray(report?.czesci) ? (report!.czesci as Row[]) : []);

/**
 * Dane pliku zachowane w rzucie sali po złożeniu z obrysem sali (u421): wszystkie części pliku (matryca kilku sal — inne sale
 * korzystają z nich w układzie), podziały z położeniem, przejścia do innych sal, drzwi z opisem, opis matrycy. Z raportu
 * wgranego pliku albo z dotychczasowego wiersza (po zmianie obrysu).
 */
function fileExtras(report: Row | null | undefined): Row {
  const r = (report || {}) as Row;
  const out: Row = {};
  const parts = r.czesci_pliku ?? r.czesci;
  if (Array.isArray(parts)) out.czesci_pliku = parts;
  const pairs = r.sciany_przesuwne_pliku ?? r.sciany_przesuwne;
  if (pairs && typeof pairs === 'object') out.sciany_przesuwne_pliku = pairs;
  for (const key of ['podzialy_odcinki', 'przejscia', 'drzwi', 'matryca']) if (r[key] !== undefined) out[key] = r[key];
  return out;
}
const partOutline = (part: Row | undefined): Ring | null => {
  const ring = Array.isArray(part?.obrys)
    ? (part!.obrys as unknown[]).flatMap((p) => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [[Number(p[0]), Number(p[1])] as [number, number]] : []))
    : [];
  return ring.length >= 3 ? ring : null;
};

/** Paczka dla `POST /v1/uklad`: `uklad.json` i rzuty DXF. */
function layoutZip(spec: Record<string, unknown>, plans: { name: string; data: Uint8Array }[]) {
  return new Uint8Array(createZip([
    { name: 'uklad.json', data: Buffer.from(JSON.stringify({ format: 'mavinci-uklad', version: 1, ...spec }), 'utf8') },
    ...plans.map((plan) => ({ name: plan.name, data: Buffer.from(plan.data) })),
  ]));
}

/** Wysokość części: z sali o tej nazwie (dane techniczne), inaczej z rzutu. */
function partHeight(name: string, rooms: Room[], report: Row | null | undefined): number | null {
  const room = rooms.find((r) => planNameKey(r.name) === planNameKey(name));
  if (room?.heightM) return room.heightM;
  const part = reportParts(report).find((p) => planNameKey(String(p.nazwa || '')) === planNameKey(name));
  return positive(part?.wysokosc_m);
}

/** Rzut sali: obrys z części rzutu o nazwie sali, z jedynej części albo prostokąt ścian z linii rzutu. */
function roomOutlineFrom(report: Row, lines: PlanLinesLike | null, roomName: string): { outline: Ring | null; ready: boolean } {
  const parts = reportParts(report);
  const named = parts.find((p) => planNameKey(String(p.nazwa || '')) === planNameKey(roomName));
  if (named && parts.length === 1) return { outline: partOutline(named), ready: true };
  const only = named ?? (parts.length === 1 ? parts[0] : undefined);
  const fromPart = partOutline(only);
  if (fromPart) return { outline: fromPart, ready: false };
  const rect = wallsInnerRect(lines);
  return { outline: rect ? rectRing(rect[0], rect[1], rect[2], rect[3]) : null, ready: false };
}

/** Rzut wgrany do tej sali (bez względu na to, czy da się z niego wziąć obrys). */
const plansById = (plans: LocationPlan[], roomId: string) => plans.find((p) => p.kind === 'room' && p.roomId === roomId) ?? null;

const fileBase = (row: Row): string | null => row.base_dxf_path || row.dxf_path
  || (String(row.source_name || '').toLowerCase().endsWith('.dxf') ? row.source_path : null) || null;

/**
 * Wgranie rzutu (obiektu albo sali — `roomId`): wizualizator na serwerze liczy części sal i podgląd, pliki trafiają do
 * `location-plans`, wiersz do `location_plans`. Rzut sali zastępuje poprzedni rzut tej sali; dostaje jedną część — obrys sali.
 * PDF bez opisanych wymiarów (wizualizator nie zna skali) zwraca `needsScale` — CRM i Mac pytają wtedy o skalę rysunku
 * i wgrywają plik ponownie z `scale` (N dla 1:N).
 */
export async function uploadLocationPlan(
  ctx: NativeContext, locationId: string, file: { name: string; bytes: Uint8Array }, name?: string | null,
  scale?: number | null, roomId?: string | null,
): Promise<Failure | { plan: LocationPlan }> {
  const sourceName = file.name.slice(-255);
  if (!locationPlanExtensionOk(sourceName)) return { error: `Nieobsługiwany plik ${sourceName} — rzut w DXF, DWG albo PDF.` };
  if (file.bytes.byteLength > LOCATION_PLAN_MAX_MB * 1024 * 1024) return { error: `${sourceName} przekracza ${LOCATION_PLAN_MAX_MB} MB.` };
  const s = ctx.supabase;
  const [{ exists, rooms }, denied] = await Promise.all([locationRooms(ctx, locationId), canManage(ctx)]);
  if (denied) return { error: denied };
  if (!exists) return { error: 'Nie znaleziono lokalizacji.' };
  const room = roomId ? rooms.find((r) => r.id === roomId) : null;
  if (roomId && !room) return { error: 'Nie znaleziono sali w lokalizacji.' };
  let previous: Row | null = null;
  if (room) {
    const { data, error } = await s.from('location_plans').select('*').eq('location_id', locationId).eq('kind', 'room').eq('room_id', room.id).maybeSingle();
    if (error) return { error: missingColumn(error) ? MIGRATION_HINT : error.message };
    previous = data as Row | null;
  }
  const ext = sourceName.toLowerCase().split('.').pop() || 'dxf';
  const query = new URLSearchParams();
  if (ext === 'pdf' && scale) query.set('skala', String(scale));
  const job = await cadJob('/v1/rzut', file.bytes, sourceName, query);
  if ('error' in job) return job;
  if (!job.files.podglad) return { error: 'Wizualizator nie zwrócił podglądu rzutu.' };
  const fileDxf = job.files.dxf ?? (ext === 'dxf' ? file.bytes : null);
  let final = job;
  let outline: Ring | null = null;
  if (room) {
    // Rzut sali ma zawsze jedną część — obrys sali (dopóki nie narysowano go w CRM: z pliku albo prostokąt ścian).
    if (!fileDxf) return { error: 'Wizualizator nie zwrócił DXF rzutu sali.' };
    let lines: PlanLinesLike | null = null;
    try {
      lines = job.files.linie ? JSON.parse(Buffer.from(job.files.linie).toString('utf8')) as PlanLinesLike : null;
    } catch {
      lines = null;
    }
    const found = roomOutlineFrom(job.report, lines, room.name);
    if (!found.outline) return { error: 'W rzucie sali nie ma linii, z których da się wyznaczyć obrys sali.' };
    outline = found.outline;
    if (!found.ready) {
      const composed = await cadJob('/v1/uklad', layoutZip({
        nazwa: room.name,
        rzuty: [{ plik: 'rzuty/0.dxf', obrot: 0, srodek: [0, 0], przesuniecie: [0, 0] }],
        sale: [{ nazwa: room.name, obrys: outline, wysokosc_m: room.heightM ?? partHeight(room.name, [], job.report), sciany: false }],
        sciany_przesuwne: [],
      }, [{ name: 'rzuty/0.dxf', data: fileDxf }]), 'uklad.zip');
      if ('error' in composed) return composed;
      if (!composed.files.podglad || !composed.files.dxf) return { error: 'Wizualizator nie zwrócił rzutu sali.' };
      final = composed;
    }
  }
  const id = (previous?.id as string | undefined) ?? randomUUID();
  const v = version();
  const folder = `${locationId}/${id}`;
  const paths = {
    source: `${folder}/zrodlo-${v}.${ext}`,
    preview: `${folder}/podglad-${v}.png`,
    lines: final.files.linie ? `${folder}/linie-${v}.json` : null,
    base: job.files.dxf ? `${folder}/plik-${v}.dxf` : null,
    dxf: final !== job ? `${folder}/rzut-${v}.dxf` : null,
  };
  const uploads: [string, Uint8Array, string][] = [
    [paths.source, file.bytes, CONTENT_TYPES[ext] || 'application/octet-stream'],
    [paths.preview, final.files.podglad, 'image/png'],
  ];
  if (paths.base) uploads.push([paths.base, job.files.dxf, 'image/vnd.dxf']);
  if (paths.dxf) uploads.push([paths.dxf, final.files.dxf, 'image/vnd.dxf']);
  if (paths.lines) uploads.push([paths.lines, final.files.linie, 'application/json']);
  const stored = await storeFiles(ctx, uploads);
  if (stored) return { error: stored };
  const parts = reportParts(final.report).map((part) => String(part.nazwa || '')).filter(Boolean);
  const matched = matchPlanRooms(parts, rooms);
  const baseDxf = paths.base ?? (ext === 'dxf' ? paths.source : null);
  const values: Row = {
    name: room ? room.name : (name || '').trim().slice(0, 200) || defaultPlanName(parts, sourceName),
    source_name: sourceName, source_path: paths.source, preview_path: paths.preview,
    dxf_path: paths.dxf ?? paths.base, report: { ...reportWithoutFiles(final.report), ...(final !== job ? fileExtras(job.report) : {}) },
    room_ids: room ? [room.id] : Object.values(matched).filter((rid): rid is string => !!rid),
  };
  if (paths.lines || previous) values.lines_path = paths.lines;
  if (room) {
    Object.assign(values, {
      kind: 'room', room_id: room.id, base_dxf_path: paths.dxf ? baseDxf : null,
      drawing: paths.dxf && outline ? { format: 'split', parts: [{ name: room.name, outline }], sliding: [] } : null,
    });
  }
  let row: Row | null = null;
  let error: { code?: string; message?: string } | null = null;
  if (previous) {
    ({ data: row, error } = await s.from('location_plans').update(values).eq('id', id).select('*').maybeSingle());
  } else {
    ({ data: row, error } = await s.from('location_plans').insert({ id, location_id: locationId, ...values }).select('*').maybeSingle());
    if (error && !room && paths.lines && missingColumn(error)) {
      // Baza bez migracji 20261212190000 — rzut bez linii dla edytora.
      delete values.lines_path;
      ({ data: row, error } = await s.from('location_plans').insert({ id, location_id: locationId, ...values }).select('*').maybeSingle());
    }
  }
  if (error || !row) {
    await removeFiles(ctx, uploads.map(([p]) => p));
    return { error: missingColumn(error) ? MIGRATION_HINT : error?.message || 'Nie masz uprawnień do zmiany lokalizacji.' };
  }
  if (previous) {
    const kept = new Set(uploads.map(([p]) => p));
    await removeFiles(ctx, [previous.source_path, previous.preview_path, previous.dxf_path, previous.base_dxf_path, previous.lines_path].filter((p) => !kept.has(p)));
  }
  return { plan: locationPlanFromRow(row, rooms) as LocationPlan };
}

/** Rzut sali z pliku z materiałów sali (DXF, DWG, PDF z „Sale i przestrzenie”). */
export async function uploadRoomPlanFromMaterial(
  ctx: NativeContext, locationId: string, roomId: string, path: string, scale?: number | null,
): Promise<Failure | { plan: LocationPlan }> {
  const { exists, rooms } = await locationRooms(ctx, locationId);
  if (!exists) return { error: 'Nie znaleziono lokalizacji.' };
  const room = rooms.find((r) => r.id === roomId);
  const asset = room?.assets.find((a) => a.path === path);
  if (!room || !asset) return { error: 'Nie znaleziono pliku w materiałach sali.' };
  if (!locationPlanExtensionOk(asset.path)) return { error: `${asset.name} nie jest rzutem w DXF, DWG albo PDF — zdjęcia rzutu wizualizator nie odczyta.` };
  const bytes = await downloadFile(ctx, MATERIALS_BUCKET, asset.path);
  if (!bytes) return { error: `Nie udało się pobrać pliku ${asset.name} z materiałów sali.` };
  const ext = asset.path.toLowerCase().split('.').pop();
  const name = locationPlanExtensionOk(asset.name) ? asset.name : `${asset.name}.${ext}`;
  return uploadLocationPlan(ctx, locationId, { name, bytes }, null, scale, roomId);
}

async function planRow(ctx: NativeContext, planId: string): Promise<Row | string> {
  const { data, error } = await ctx.supabase.from('location_plans').select('*').eq('id', planId).maybeSingle();
  if (error) return error.message || 'Błąd podczas wczytywania rzutu.';
  return data ? (data as Row) : 'Nie znaleziono rzutu.';
}

/** Zapis wyniku `/v1/uklad` w wierszu rzutu: nowe pliki, potem usunięcie starych (bez pliku źródłowego i DXF z pliku). */
async function saveComposed(ctx: NativeContext, row: Row, job: JobResult, values: Row, rooms: Room[], extra: [string, Uint8Array, string][] = []) {
  if (!job.files.podglad || !job.files.dxf) return { error: 'Wizualizator nie zwrócił rzutu.' };
  const v = version();
  const folder = `${row.location_id}/${row.id}`;
  const paths = { dxf: `${folder}/rzut-${v}.dxf`, preview: `${folder}/podglad-${v}.png`, lines: job.files.linie ? `${folder}/linie-${v}.json` : null };
  const uploads: [string, Uint8Array, string][] = [
    [paths.dxf, job.files.dxf, 'image/vnd.dxf'], [paths.preview, job.files.podglad, 'image/png'], ...extra,
  ];
  if (paths.lines) uploads.push([paths.lines, job.files.linie, 'application/json']);
  const stored = await storeFiles(ctx, uploads);
  if (stored) return { error: stored };
  const parts = reportParts(job.report).map((part) => String(part.nazwa || '')).filter(Boolean);
  const update: Row = {
    dxf_path: paths.dxf, preview_path: paths.preview, lines_path: paths.lines, report: reportWithoutFiles(job.report),
    room_ids: Object.values(matchPlanRooms(parts, rooms)).filter((rid): rid is string => !!rid), ...values,
  };
  const { data, error } = await ctx.supabase.from('location_plans').update(update).eq('id', row.id).select('*').maybeSingle();
  if (error || !data) {
    await removeFiles(ctx, uploads.map(([p]) => p));
    return { error: missingColumn(error) ? MIGRATION_HINT : error?.message || 'Nie masz uprawnień do zmiany lokalizacji.' };
  }
  const keep = new Set([data.source_path, data.base_dxf_path, ...uploads.map(([p]) => p)]);
  await removeFiles(ctx, [row.dxf_path, row.preview_path, row.lines_path, row.kind === 'layout' ? row.source_path : null].filter((p) => !keep.has(p)));
  return { plan: locationPlanFromRow(data as Row, rooms) as LocationPlan };
}

/**
 * Podział rzutu obiektu albo obrys sali na jej rzucie: sale (obrysy w układzie rzutu) i pary sal ze ścianą przesuwną (na styku
 * obrysów). Wizualizator składa DXF od rzutu z pliku. Bez sal (podział usunięty) — rzut z pliku bez części.
 */
export async function saveLocationPlanDrawing(ctx: NativeContext, planId: string, input: unknown): Promise<Failure | { plan: LocationPlan }> {
  const row = await planRow(ctx, planId);
  if (typeof row === 'string') return { error: row };
  if (row.kind === 'layout') return { error: 'Układ sal zmienia się w edytorze układu.' };
  const checked = checkSplitDrawing(input);
  if ('error' in checked) return checked;
  const [{ rooms }, denied] = await Promise.all([locationRooms(ctx, row.location_id), canManage(ctx)]);
  if (denied) return { error: denied };
  let drawing: SplitDrawing = checked.drawing;
  if (row.kind === 'room') {
    const room = rooms.find((r) => r.id === row.room_id);
    if (!room) return { error: 'Sali tego rzutu nie ma już w lokalizacji.' };
    if (drawing.parts.length !== 1) return { error: 'Rzut sali ma jeden obrys — narysuj obrys sali.' };
    drawing = { format: 'split', parts: [{ name: room.name, outline: drawing.parts[0].outline }], sliding: [] };
  }
  const base = fileBase(row);
  if (!base) return { error: 'Rzut nie ma DXF — wgraj plik ponownie.' };
  const bytes = await downloadFile(ctx, LOCATION_PLAN_BUCKET, base);
  if (!bytes) return { error: 'Nie udało się pobrać rzutu z pliku.' };
  const sliding = slidingContacts(contacts(drawing.parts.map((p) => ({ key: p.name, ring: p.outline }))), drawing.sliding);
  const job = await cadJob('/v1/uklad', layoutZip({
    nazwa: row.name,
    rzuty: [{ plik: 'rzuty/0.dxf', obrot: 0, srodek: [0, 0], przesuniecie: [0, 0] }],
    sale: drawing.parts.map((p) => ({ nazwa: p.name, obrys: p.outline, wysokosc_m: partHeight(p.name, rooms, row.report), sciany: false })),
    sciany_przesuwne: sliding.map((c) => ({ miedzy: [c.a, c.b], odcinek: c.segment, pas_m: slidingBand(c.gap) })),
  }, [{ name: 'rzuty/0.dxf', data: bytes }]), 'uklad.zip');
  if ('error' in job) return job;
  const extras = row.kind === 'room' ? { report: { ...reportWithoutFiles(job.report), ...fileExtras(row.report) } } : {};
  return saveComposed(ctx, row, job, { base_dxf_path: base, drawing: drawing.parts.length ? drawing : null, ...extras }, rooms);
}

/**
 * Układ sal: nowy (`planId` puste) albo zmiana istniejącego. Sale z rzutem sali — rzut z obrysem; bez rzutu — prostokąt
 * z wymiarów sali (długość wzdłuż X, szerokość wzdłuż Y), którego obrys jest też ścianą. Ściany przesuwne — na stykach par
 * sal zaznaczonych w edytorze.
 */
export async function saveLocationLayout(
  ctx: NativeContext, locationId: string, planId: string | null, name: string, input: unknown,
): Promise<Failure | { plan: LocationPlan }> {
  const checked = checkLayoutDrawing(input);
  if ('error' in checked) return checked;
  const drawing: LayoutDrawing = checked.drawing;
  const [{ exists, rooms }, denied, roomPlans] = await Promise.all([
    locationRooms(ctx, locationId), canManage(ctx),
    ctx.supabase.from('location_plans').select('*').eq('location_id', locationId).eq('kind', 'room'),
  ]);
  if (denied) return { error: denied };
  if (!exists) return { error: 'Nie znaleziono lokalizacji.' };
  if (roomPlans.error) return { error: missingColumn(roomPlans.error) ? MIGRATION_HINT : roomPlans.error.message };
  let row: Row | null = null;
  if (planId) {
    const found = await planRow(ctx, planId);
    if (typeof found === 'string') return { error: found };
    if (found.kind !== 'layout' || found.location_id !== locationId) return { error: 'To nie jest układ sal tej lokalizacji.' };
    row = found;
  }
  // Rzut każdej sali: własny albo z pliku innej sali (matryca kilku sal) — `layoutRoomSource`, jak w edytorach (u421).
  const rowsById = new Map(((roomPlans.data || []) as Row[]).map((plan) => [String(plan.id), plan]));
  const plans = ((roomPlans.data || []) as Row[]).map((plan) => locationPlanFromRow(plan, rooms)).filter((p): p is LocationPlan => !!p);
  const placed: {
    roomId: string; name: string; ring: Ring; heightM: number | null; walls: boolean; plan: Row | null; centre: [number, number];
    group: string; passages?: Rect[];
  }[] = [];
  for (const entry of drawing.rooms) {
    const room = rooms.find((r) => r.id === entry.roomId);
    if (!room) return { error: 'W układzie jest sala, której nie ma już w lokalizacji — usuń ją z układu.' };
    const source = layoutRoomSource(room, plans);
    const plan = source ? rowsById.get(source.planId) ?? null : null;
    let outline: Ring | null = null;
    if (source && plan) {
      outline = source.outline;
    } else if (plansById(plans, room.id)) {
      return { error: `Rzut sali „${room.name}” nie ma obrysu — narysuj obrys sali.` };
    } else if (room.lengthM && room.widthM) {
      outline = rectRing(0, 0, room.lengthM, room.widthM);
    } else {
      return { error: `Sala „${room.name}” nie ma rzutu ani wymiarów — wgraj rzut sali albo wpisz jej długość i szerokość.` };
    }
    const centre = ringCentre(outline);
    placed.push({
      roomId: room.id, name: room.name, ring: placeRing(outline, entry.rotation, centre, [entry.x, entry.y]),
      heightM: room.heightM ?? (plan ? partHeight(room.name, [], plan.report) : null), walls: !plan, plan, centre,
      group: source?.group ?? room.id,
      passages: source?.passages?.map((p) => placeRect(p.segment, entry.rotation, centre, [entry.x, entry.y])),
    });
  }
  const files: { name: string; data: Uint8Array }[] = [];
  const planSpecs: Row[] = [];
  const drawn = new Set<string>();
  for (const [index, item] of placed.entries()) {
    if (!item.plan) continue;
    const entry = drawing.rooms[index];
    // Sale z jednego pliku w tym samym położeniu — rysunek raz (inaczej ściany i linie byłyby podwójne).
    const origin = placePoint([0, 0], entry.rotation, item.centre, [entry.x, entry.y]);
    const key = `${item.group}|${entry.rotation.toFixed(3)}|${origin[0].toFixed(3)}|${origin[1].toFixed(3)}`;
    if (drawn.has(key)) continue;
    drawn.add(key);
    const base = fileBase(item.plan);
    const bytes = base ? await downloadFile(ctx, LOCATION_PLAN_BUCKET, base) : null;
    if (!bytes) return { error: `Nie udało się pobrać rzutu sali „${item.name}”.` };
    files.push({ name: `rzuty/${index}.dxf`, data: bytes });
    planSpecs.push({ plik: `rzuty/${index}.dxf`, obrot: entry.rotation, srodek: item.centre, przesuniecie: [entry.x, entry.y] });
  }
  const names = new Map(placed.map((p) => [p.roomId, p.name]));
  const sliding = slidingContacts(contacts(placed.map((p) => ({ key: p.roomId, ring: p.ring, passages: p.passages }))), drawing.sliding);
  const title = name.trim().slice(0, 200) || (row?.name as string | undefined) || defaultPlanName(placed.map((p) => p.name), 'Układ sal');
  const spec = {
    nazwa: title, rzuty: planSpecs,
    sale: placed.map((p) => ({ nazwa: p.name, obrys: p.ring, wysokosc_m: p.heightM, sciany: p.walls })),
    sciany_przesuwne: sliding.map((c) => ({ miedzy: [names.get(c.a), names.get(c.b)], odcinek: c.segment, pas_m: slidingBand(c.gap) })),
  };
  const job = await cadJob('/v1/uklad', layoutZip(spec, files), 'uklad.zip');
  if ('error' in job) return job;
  const specBytes = new Uint8Array(Buffer.from(JSON.stringify({ format: 'mavinci-uklad', version: 1, ...spec }, null, 1), 'utf8'));
  const v = version();
  if (!row) {
    // Nowy układ: wiersz z plikami od razu (ścieżki muszą zawierać identyfikator wiersza).
    const id = randomUUID();
    const folder = `${locationId}/${id}`;
    const paths = { source: `${folder}/uklad-${v}.json`, dxf: `${folder}/rzut-${v}.dxf`, preview: `${folder}/podglad-${v}.png`, lines: job.files.linie ? `${folder}/linie-${v}.json` : null };
    if (!job.files.podglad || !job.files.dxf) return { error: 'Wizualizator nie zwrócił rzutu.' };
    const uploads: [string, Uint8Array, string][] = [
      [paths.source, specBytes, 'application/json'], [paths.dxf, job.files.dxf, 'image/vnd.dxf'], [paths.preview, job.files.podglad, 'image/png'],
    ];
    if (paths.lines) uploads.push([paths.lines, job.files.linie, 'application/json']);
    const stored = await storeFiles(ctx, uploads);
    if (stored) return { error: stored };
    const { data, error } = await ctx.supabase.from('location_plans').insert({
      id, location_id: locationId, kind: 'layout', name: title, source_name: 'Układ sal', source_path: paths.source,
      dxf_path: paths.dxf, preview_path: paths.preview, lines_path: paths.lines, report: reportWithoutFiles(job.report),
      room_ids: placed.map((p) => p.roomId), drawing,
    }).select('*').maybeSingle();
    if (error || !data) {
      await removeFiles(ctx, uploads.map(([p]) => p));
      return { error: missingColumn(error) ? MIGRATION_HINT : error?.message || 'Nie masz uprawnień do zmiany lokalizacji.' };
    }
    return { plan: locationPlanFromRow(data as Row, rooms) as LocationPlan };
  }
  const source = `${row.location_id}/${row.id}/uklad-${v}.json`;
  // Układ zna swoje sale po identyfikatorach (nie po nazwach części).
  return saveComposed(ctx, row, job, { name: title, source_path: source, drawing, room_ids: placed.map((p) => p.roomId) }, rooms,
    [[source, specBytes, 'application/json']]);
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
  if (!row) return null;
  const { data: removed, error } = await s.from('location_plans').delete().eq('id', planId).select('id');
  if (error) return error.message || 'Błąd podczas usuwania';
  if (!removed?.length) return 'Nie masz uprawnień do zmiany lokalizacji.';
  await removeFiles(ctx, [row.source_path, row.preview_path, row.dxf_path, row.base_dxf_path, row.lines_path]);
  return null;
}
