import 'server-only';
import { FIXTURE_LIBRARY_TABLE, fixtureLibraryFromRow } from '@/lib/CRM/equipment/fixtureLibrary';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NativeContext } from './auth';
import { can } from './auth';
import { CadServiceError, runCadJob } from './cadService';
import { storagePath } from './eventFiles';
import { createZip } from '@/lib/social/zip.server';
import { brandOf } from '@/lib/materials/materialSharePublic.server';
import {
  VISUAL_MODEL_BUCKET, visualCatalogItem, visualModelFromRow, visualProfileForKind, visualProfileFromRow,
} from '@/lib/CRM/equipment/visualProfile';
import { LOCATION_PLAN_BUCKET, planNameKey } from '@/lib/CRM/locations/locationPlans';
import {
  DEFAULT_ROOM, VISUALIZATION_BUCKET, VISUALIZATION_SCENE_FORMAT, VISUALIZATION_SCENE_VERSION, VISUALIZATION_EVENT_FOLDER, VISUALIZATION_FILE_LABELS, VISUALIZATION_WAREHOUSE_FILES, cadScene,
  DEFAULT_CEILING_M, GRAPHIC_FOLDER, GRAPHIC_MAX_BYTES, checkSceneRoom, checkVisualizationScene, emptyScene, roomPlanDxf, sceneEquipmentCounts, sceneEquipmentIds,
  itemDmx, sceneGraphics, sceneOpenings, sceneSources, sceneVideos, screenApprovalContent, withItemDmx, withItemFloor, VIDEO_FOLDER, VIDEO_MAX_BYTES,
  VIDEO_PATH,
  visualizationFileName, visualizationSummary,
  type LocationRoomSize, type SceneCatalogItem, type SceneKind, type SceneRoom, type VisualizationScene,
} from '@/lib/CRM/visualizations/visualizationScene';
import {
  POWER_POINT_LIMITS, POWER_RATINGS_400, cleanSpot, roomCentres, spotOf,
  type PowerSpot, type VisualizationPower, type VisualizationPowerPoint,
} from '@/lib/CRM/visualizations/visualizationPower';
import { BLOCK_MAX_ITEMS, BLOCK_NAME_MAX, blockSummary, type SceneBlock } from '@/lib/CRM/visualizations/visualizationGroups';
import { screenSpans } from '@/lib/CRM/visualizations/visualizationSolids';
import {
  equipmentFromBuild, scopeFromBuild, visualizationEquipmentList, type VisualizationEquipmentSource,
} from '@/lib/CRM/visualizations/visualizationEquipment';
import {
  DECOR_FEATHER_COLORS, DECOR_LIMITS, DECOR_NAME_MAX, checkDecorConfig, decorBom, decorGlb, decorKey, decorSummary, decorTemplateInfo,
  isDecorTemplate, type DecorComposition, type DecorConfig, type DecorShape,
} from '@/lib/CRM/visualizations/visualizationDecor';

/*
 * Wizualizacje (osobna sekcja menu; CRM `VisualizationsWorkspace`, Mac `Visualizations/`): lista, scena na rzucie obiektu,
 * katalog sprzętu, przeliczenie w wizualizatorze (cad-service `POST /v1/pakiet` → pliki w magazynie `visualizations`),
 * „Wyślij do magazynu” (folder „Wizualizacja” w plikach eventu) i link dla klienta. Tokenem pracownika — RLS jak w CRM
 * (migracja 20261212190000). Serwer: `/bridge/native/v1/visualizations`. Bez rzutu obiektu scena ma salę z wymiarów
 * (`scene.room` — z sal lokalizacji albo szacunkowa); przy przeliczeniu wizualizator dostaje rzut prostokąta tej sali.
 */

type Row = Record<string, any>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_TTL = 3600;
/** Adresy wideo na ekranach (u422) — na dłużej: wideo gra w pętli i przeglądarka dociąga jego części, dopóki edytor jest otwarty. */
const VIDEO_LINK_TTL = 12 * 3600;
const EQUIPMENT_FIELDS = 'id,name,brand,model,dimensions_cm,weight_kg,total_quantity,deleted_at,power_specs';

/** Pobór mocy z karty sprzętu [W]: moc albo prąd × napięcie (domyślnie 230 V); `null` — brak danych. */
function powerWatts(equipment: Row | null | undefined): number | null {
  const specs = (equipment?.power_specs && typeof equipment.power_specs === 'object' ? equipment.power_specs : {}) as Row;
  const watts = Number(specs.power_watts);
  if (specs.power_watts != null && Number.isFinite(watts) && watts > 0) return watts;
  const amps = Number(specs.current_amps);
  const volts = Number(specs.voltage_volts) || 230;
  return specs.current_amps != null && Number.isFinite(amps) && amps > 0 ? Math.round(amps * volts) : null;
}
const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', json: 'application/json', glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip', csv: 'text/csv',
  dxf: 'image/vnd.dxf', mvr: 'application/octet-stream', mapp: 'application/octet-stream', zip: 'application/zip',
};

export class VisualizationError extends Error {
  constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}
const fail = (message: string, status = 400, extra: Record<string, unknown> = {}): never => {
  throw new VisualizationError(message, status, extra);
};
const checkId = (value: unknown, what = 'wizualizacja') => {
  const id = String(value ?? '');
  if (!UUID.test(id)) fail(`Nieprawidłowa ${what}.`);
  return id;
};
const optionalId = (value: unknown, what: string) => (value === null || value === undefined || value === '' ? null : checkId(value, what));
const mime = (path: string) => MIME[path.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream';

async function rights(ctx: NativeContext) {
  const s = ctx.supabase;
  const [view, edit, manage] = await Promise.all(['view', 'edit', 'manage'].map((scope) => s.rpc('visualizations_can', { p_scope: scope })));
  if (view.error) fail('Wizualizacje nie są jeszcze włączone w bazie — uruchom migrację 20261212190000.', 503, { unavailable: true });
  return { view: view.data === true, edit: edit.data === true, manage: manage.data === true };
}
/** Przypisany pracownik (u393, `owner_id`); przed migracją 20261212240000 — autor. */
const ownerOf = (row: Row): string | null => ('owner_id' in row ? row.owner_id : row.created_by) ?? null;
const canEditRow = (r: { edit: boolean; manage: boolean }, row: Row, ctx: NativeContext) =>
  r.manage || (r.edit && ownerOf(row) === ctx.employee.id);
const personName = (person: Row | null | undefined) => (person ? `${person.name || ''} ${person.surname || ''}`.trim() || null : null);
const OWNERS_MISSING = 'Przypisanie i wizualizacje publiczne nie są jeszcze włączone w bazie — uruchom migrację 20261212240000.';
/** Brak kolumny albo powiązania (przed migracją) — PostgreSQL 42703, PostgREST PGRST200 / PGRST204. */
const missingColumn = (error: { code?: string } | null) => ['42703', 'PGRST200', 'PGRST204'].includes(error?.code || '');

function sceneOf(row: Row): VisualizationScene {
  const check = checkVisualizationScene(row.scene);
  return check.scene ?? emptyScene();
}

// MARK: Lista

const LIST_FIELDS = 'id,name,scene,revision,built_revision,build,share_token,updated_at,created_by,location_id,offer_id,event_id,locations:location_id(name),offers:offer_id(offer_number,title),events:event_id(name,event_date),employees:created_by(name,surname)';

/**
 * Lista wizualizacji widocznych dla pracownika (RLS, migracja 20261212240000: swoje, publiczne, wszystkie przy zarządzaniu
 * i przypięte do widocznych ofert / eventów / zapytań). `offerId` — tylko przypięte do tej oferty (karta „Wizualizacje” na
 * stronie oferty), `locationId` — tylko w tej lokalizacji (gotowe wizualizacje przy nowej wizualizacji). Filtry „Moje /
 * Publiczne / Wszystkie” i lokalizacja na liście — po stronie klienta (`mine`, `isPublic`, `locationId`).
 */
export async function listVisualizations(ctx: NativeContext, offerId: string | null = null, locationId: string | null = null) {
  const r = await rights(ctx);
  if (!r.view) fail('Nie masz dostępu do wizualizacji.', 403);
  const run = (fields: string) => {
    let query = ctx.supabase.from('visualizations').select(fields).order('updated_at', { ascending: false }).limit(500);
    if (offerId) query = query.eq('offer_id', checkId(offerId, 'oferta'));
    if (locationId) query = query.eq('location_id', checkId(locationId, 'lokalizacja'));
    return query;
  };
  let owners = true;
  let { data, error } = await run(`${LIST_FIELDS},owner_id,is_public,owner:owner_id(name,surname)`);
  if (missingColumn(error)) {
    owners = false;
    ({ data, error } = await run(LIST_FIELDS));
  }
  if (error) throw error;
  const rows = (data || []) as Row[];
  const thumbs = rows.map((row: Row) => row.build?.files?.widok_calosc || row.build?.files?.rzut_png).filter(Boolean) as string[];
  const signed = thumbs.length ? (await ctx.supabase.storage.from(VISUALIZATION_BUCKET).createSignedUrls(thumbs, LINK_TTL)).data || [] : [];
  const url = (path?: string) => (path ? signed.find((entry) => entry.path === path)?.signedUrl || null : null);
  return {
    canCreate: r.edit,
    /** Przypisywanie każdej wizualizacji (zarządzanie). */
    canManage: r.manage,
    /** Przypisanie i wizualizacje publiczne są w bazie (migracja 20261212240000). */
    owners,
    me: ctx.employee.id,
    visualizations: rows.map((row: Row) => ({
      id: row.id,
      name: row.name,
      summary: visualizationSummary(sceneOf(row)),
      locationId: row.location_id ?? null,
      locationName: row.locations?.name ?? null,
      ownerId: ownerOf(row),
      owner: owners ? personName(row.owner) : personName(row.employees),
      isPublic: row.is_public === true,
      mine: ownerOf(row) === ctx.employee.id,
      offer: row.offer_id ? { id: row.offer_id, number: row.offers?.offer_number ?? null, title: row.offers?.title ?? null } : null,
      event: row.event_id ? { id: row.event_id, name: row.events?.name ?? null, date: row.events?.event_date ?? null } : null,
      author: personName(row.employees),
      updatedAt: row.updated_at,
      upToDate: row.built_revision != null && row.built_revision === row.revision,
      shared: !!row.share_token,
      thumbnail: url(row.build?.files?.widok_calosc || row.build?.files?.rzut_png),
      canEdit: canEditRow(r, row, ctx),
    })),
  };
}

// MARK: Rzuty i powiązania

const positive = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Sale z karty lokalizacji (`locations.rooms`) z wymiarami z „Danych technicznych” sali. */
function locationRooms(raw: unknown): LocationRoomSize[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((room: Row) => ({
    id: String(room?.id ?? ''),
    name: String(room?.name ?? '').trim().slice(0, 120),
    length: positive(room?.technical?.length_m),
    width: positive(room?.technical?.width_m),
    height: positive(room?.technical?.height_m),
  })).filter((room) => room.name);
}

/** Podpowiedź z oferty: nazwa (tytuł oferty / eventu), lokalizacja oferty albo eventu i sale eventu. */
async function offerSuggestion(ctx: NativeContext, offerId: string) {
  const { data, error } = await ctx.supabase.from('offers')
    .select('id,title,offer_number,location_id,event_id,events:event_id(name,location_id,location_room_ids)').eq('id', offerId).maybeSingle();
  if (error || !data) return null;
  const row = data as Row;
  const event = (row.events ?? null) as Row | null;
  const locationId = (row.location_id ?? event?.location_id ?? null) as string | null;
  const roomIds = event && event.location_id && event.location_id === locationId && Array.isArray(event.location_room_ids)
    ? (event.location_room_ids as unknown[]).map(String) : [];
  const name = String(row.title || event?.name || row.offer_number || '').trim().slice(0, 200);
  return { name: name || null, locationId, roomIds, offer: { id: row.id as string, number: row.offer_number ?? null, title: row.title ?? null } };
}

/**
 * Lokalizacje do nowej wizualizacji: wszystkie (z salami i ich wymiarami) i rzuty obiektu z częściami sal. `offerId` —
 * podpowiedź z oferty (nazwa, lokalizacja, sale eventu).
 */
export async function visualizationLocations(ctx: NativeContext, offerId: string | null = null) {
  const s = ctx.supabase;
  const [locations, plans, suggestion] = await Promise.all([
    s.from('locations').select('id,name,rooms').order('name').limit(2000),
    // Wszystkie kolumny — `kind` (u412) jest dopiero po migracji 20261212250000.
    s.from('location_plans').select('*,locations:location_id(name)').order('sort_order').order('created_at'),
    offerId ? offerSuggestion(ctx, checkId(offerId, 'oferta')) : Promise.resolve(null),
  ]);
  if (plans.error) throw plans.error;
  if (locations.error) console.error('[visualizations] locations', locations.error);
  type PlanKind = 'object' | 'room' | 'layout';
  type Entry = { id: string; name: string; rooms: LocationRoomSize[]; plans: { id: string; name: string; parts: string[]; kind: PlanKind }[] };
  const byLocation = new Map<string, Entry>();
  for (const row of (locations.data || []) as Row[]) {
    byLocation.set(row.id, { id: row.id, name: String(row.name || 'Lokalizacja'), rooms: locationRooms(row.rooms), plans: [] });
  }
  for (const row of (plans.data || []) as Row[]) {
    const entry: Entry = byLocation.get(row.location_id) ?? { id: row.location_id, name: row.locations?.name || 'Lokalizacja', rooms: [], plans: [] };
    const parts = Array.isArray(row.report?.czesci) ? row.report.czesci.map((p: Row) => String(p.nazwa || '')).filter(Boolean) : [];
    const kind: PlanKind = row.kind === 'room' || row.kind === 'layout' ? row.kind : 'object';
    entry.plans.push({ id: row.id, name: row.name, parts, kind });
    byLocation.set(row.location_id, entry);
  }
  // Najpierw układy sal i rzuty obiektu (wiele sal), potem rzuty pojedynczych sal (u412).
  const rank: Record<PlanKind, number> = { layout: 0, object: 1, room: 2 };
  for (const entry of byLocation.values()) entry.plans.sort((a, b) => rank[a.kind] - rank[b.kind]);
  const list = Array.from(byLocation.values()).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  let suggested: { name: string | null; locationId: string | null; rooms: string[]; offer: { id: string; number: string | null; title: string | null } } | null = null;
  if (suggestion) {
    const location = suggestion.locationId ? byLocation.get(suggestion.locationId) : undefined;
    suggested = {
      name: suggestion.name,
      locationId: location ? location.id : null,
      rooms: location ? location.rooms.filter((room) => suggestion.roomIds.includes(room.id)).map((room) => room.name) : [],
      offer: suggestion.offer,
    };
  }
  return { locations: list, suggested };
}

/** Oferty i eventy do przypięcia (wyszukiwanie po numerze, tytule, nazwie). */
export async function visualizationLinks(ctx: NativeContext, query: string) {
  const q = query.trim().replace(/[%_,()]/g, ' ').slice(0, 80);
  const s = ctx.supabase;
  let offers = s.from('offers').select('id,offer_number,title,event_id,inquiry_id,created_at').order('created_at', { ascending: false }).limit(30);
  let events = s.from('events').select('id,name,event_date').order('event_date', { ascending: false }).limit(30);
  if (q) {
    offers = offers.or(`offer_number.ilike.%${q}%,title.ilike.%${q}%`);
    events = events.ilike('name', `%${q}%`);
  }
  const [o, e] = await Promise.all([offers, events]);
  return {
    offers: (o.data || []).map((row: Row) => ({ id: row.id, number: row.offer_number ?? null, title: row.title ?? null, eventId: row.event_id ?? null })),
    events: (e.data || []).map((row: Row) => ({ id: row.id, name: row.name ?? 'Event', date: row.event_date ?? null })),
  };
}

// MARK: Katalog sprzętu

function fallbackItem(equipment: Row): SceneCatalogItem {
  const item = visualCatalogItem(equipment as Row & { id: string }, visualProfileForKind('prop'));
  return { ...item, catalog: { ...item.catalog, power_w: powerWatts(equipment) }, kind: 'prop', defaults: {}, hasModel: false, fallback: true };
}

/** Katalog edytora: sprzęt z wpisem „Wizualizacja” (rodzaj, wymiary, model 3D); pozycje z brakami są pominięte. */
export async function visualizationCatalog(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.from('equipment_visual_profiles')
    .select(`*, equipment_items:equipment_id(${EQUIPMENT_FIELDS})`);
  if (error) throw error;
  const items: SceneCatalogItem[] = [];
  for (const row of (data || []) as Row[]) {
    const equipment = row.equipment_items as Row | null;
    const profile = visualProfileFromRow(row);
    if (!equipment || equipment.deleted_at || !profile) continue;
    const entry = visualCatalogItem(equipment as Row & { id: string }, profile);
    if (entry.problems.length) continue;
    items.push({ equipmentId: entry.equipmentId, kind: entry.kind as SceneKind, defaults: entry.defaults,
      catalog: { ...entry.catalog, coverage: entry.coverage, power_w: powerWatts(equipment), led_px: entry.ledPx },
      hasModel: !!visualModelFromRow(row), fallback: false });
  }
  items.sort((a, b) => a.catalog.name.localeCompare(b.catalog.name, 'pl'));
  return { items };
}

/**
 * Sprzęt bez wpisu „Wizualizacja” — jako „inny element” (prostopadłościan z wymiarów karty). `all` (u430, karty wieży
 * z kratownicy): także karty bez wymiarów (`size_m: null`) — np. podstawa bez wymiarów liczy się wtedy do listy sprzętu.
 */
export async function visualizationEquipmentSearch(ctx: NativeContext, query: string, all = false) {
  const q = query.trim().replace(/[%_,()]/g, ' ').slice(0, 80);
  if (q.length < 2) return { items: [] };
  const { data, error } = await ctx.supabase.from('equipment_items').select(EQUIPMENT_FIELDS)
    .is('deleted_at', null).or(`name.ilike.%${q}%,brand.ilike.%${q}%,model.ilike.%${q}%`).order('name').limit(30);
  if (error) throw error;
  return { items: (data || []).map(fallbackItem).filter((item) => all || item.catalog.size_m) };
}

/** Wpisy katalogu dla sprzętu ze sceny (z wpisem — jak w katalogu, bez wpisu — prostopadłościan) i ścieżki modeli 3D. */
async function sceneCatalog(db: NativeContext['supabase'], ids: string[]) {
  const catalog: Record<string, SceneCatalogItem> = {};
  const models: Record<string, string> = {};
  if (!ids.length) return { catalog, models };
  const s = db;
  const [profiles, equipment, fixtures] = await Promise.all([
    s.from('equipment_visual_profiles').select(`*, equipment_items:equipment_id(${EQUIPMENT_FIELDS})`).in('equipment_id', ids),
    s.from('equipment_items').select(EQUIPMENT_FIELDS).in('id', ids),
    // Biblioteka lamp (u499): opisy lamp dla Mavinci LIVE; bez tabeli (migracja jeszcze nie wgrana) — scena bez opisów.
    s.from(FIXTURE_LIBRARY_TABLE).select('equipment_id,definition,updated_at').in('equipment_id', ids),
  ]);
  if (profiles.error) throw profiles.error;
  if (equipment.error) throw equipment.error;
  for (const row of (profiles.data || []) as Row[]) {
    const item = row.equipment_items as Row | null;
    const profile = visualProfileFromRow(row);
    if (!item || item.deleted_at || !profile) continue;
    const entry = visualCatalogItem(item as Row & { id: string }, profile);
    const model = visualModelFromRow(row);
    catalog[entry.equipmentId] = { equipmentId: entry.equipmentId, kind: entry.kind as SceneKind, defaults: entry.defaults,
      catalog: { ...entry.catalog, coverage: entry.coverage, power_w: powerWatts(item), led_px: entry.ledPx }, hasModel: !!model, fallback: false };
    if (model) models[entry.equipmentId] = model.glbPath;
  }
  for (const row of (equipment.data || []) as Row[]) {
    if (!catalog[row.id] && !row.deleted_at) catalog[row.id] = fallbackItem(row);
  }
  for (const row of (fixtures.error ? [] : fixtures.data || []) as Row[]) {
    const entry = fixtureLibraryFromRow(row);
    if (entry && catalog[entry.equipmentId]) catalog[entry.equipmentId].fixture = entry.definition as unknown as Record<string, unknown>;
  }
  return { catalog, models };
}

// MARK: Szczegóły

async function readRow(ctx: NativeContext, id: string) {
  const { data, error } = await ctx.supabase.from('visualizations')
    .select('*, locations:location_id(name), offers:offer_id(offer_number,title,event_id,inquiry_id), events:event_id(name,event_date)')
    .eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) fail('Nie znaleziono wizualizacji.', 404);
  return data as Row;
}

async function planDetail(db: NativeContext['supabase'], planId: string | null) {
  if (!planId) return null;
  const { data: row, error } = await db.from('location_plans').select('*').eq('id', planId).maybeSingle();
  if (error) throw error;
  if (!row) return null;
  const paths = [row.preview_path, row.lines_path].filter(Boolean) as string[];
  const { data: signed } = await db.storage.from(LOCATION_PLAN_BUCKET).createSignedUrls(paths, LINK_TTL);
  const url = (path: string | null) => (path ? signed?.find((entry) => entry.path === path)?.signedUrl || null : null);
  const report = (row.report || {}) as Row;
  return {
    id: row.id as string,
    name: row.name as string,
    locationId: row.location_id as string,
    preview: url(row.preview_path),
    lines: url(row.lines_path ?? null),
    parts: (Array.isArray(report.czesci) ? report.czesci : []).map((p: Row) => ({
      name: String(p.nazwa || ''), heightM: typeof p.wysokosc_m === 'number' ? p.wysokosc_m : null,
      outline: Array.isArray(p.obrys) ? p.obrys : [],
    })),
    partitions: (report.sciany_przesuwne && typeof report.sciany_przesuwne === 'object' ? report.sciany_przesuwne : {}) as Record<string, string[]>,
  };
}

async function buildLinks(ctx: NativeContext, row: Row) {
  const files = (row.build?.files || {}) as Record<string, string>;
  const paths = Object.values(files);
  if (!paths.length) return null;
  const { data: signed } = await ctx.supabase.storage.from(VISUALIZATION_BUCKET).createSignedUrls(paths, LINK_TTL);
  const out: Record<string, { url: string | null; name: string; label: string }> = {};
  for (const [key, path] of Object.entries(files)) {
    out[key] = {
      url: signed?.find((entry) => entry.path === path)?.signedUrl || null,
      name: visualizationFileName(row.name, key, path),
      label: VISUALIZATION_FILE_LABELS[key] ?? key,
    };
  }
  return out;
}

/** Imię i nazwisko przypisanego pracownika. */
async function ownerName(ctx: NativeContext, ownerId: string | null) {
  if (!ownerId) return null;
  const { data } = await ctx.supabase.from('employees').select('name,surname').eq('id', ownerId).maybeSingle();
  return personName(data as Row | null);
}

/** Podpisane adresy grafik sceny (`grafika/…png` → adres na godzinę) — do podglądu w edytorze. */
async function graphicLinks(db: NativeContext['supabase'], id: string, paths: string[], ttl = LINK_TTL): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await db.storage.from(VISUALIZATION_BUCKET).createSignedUrls(paths.map((p) => `${id}/${p}`), ttl);
  const out: Record<string, string> = {};
  (data || []).forEach((entry, k) => {
    if (entry?.signedUrl) out[paths[k]] = entry.signedUrl;
  });
  return out;
}

// MARK: Akceptacja materiału i skali ekranu przez klienta (u496)

export interface ScreenApprovalState {
  /** Kto i kiedy zaakceptował w linku dla klienta. */
  name: string;
  at: string;
  /** Akceptacja dotyczy zapisanej sceny; `false` — ekrany zmieniono po akceptacji (klient akceptuje od nowa). */
  current: boolean;
}

/** Skrót treści akceptacji (`screenApprovalContent`): SHA-256, 32 znaki; pusty — w scenie nie ma ekranu LED z materiałem. */
export function screenSignature(scene: Pick<VisualizationScene, 'items'>): string {
  const content = screenApprovalContent(scene.items);
  return content ? createHash('sha256').update(content).digest('hex').slice(0, 32) : '';
}

/** Akceptacja z `visualizations.screen_approval` (migracja 20261212375000) wobec sceny; `null` — brak akceptacji. */
export function screenApprovalState(raw: unknown, scene: Pick<VisualizationScene, 'items'>): ScreenApprovalState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const approval = raw as Row;
  if (typeof approval.signature !== 'string' || typeof approval.name !== 'string' || typeof approval.accepted_at !== 'string') return null;
  const signature = screenSignature(scene);
  return { name: approval.name, at: approval.accepted_at, current: !!signature && approval.signature === signature };
}

export async function getVisualization(ctx: NativeContext, id: string, origin: string) {
  const r = await rights(ctx);
  const row = await readRow(ctx, checkId(id));
  const scene = sceneOf(row);
  // Oryginały materiałów ułożonych na ekranach (u496) — do „Makiety ekranu”.
  const sources = sceneSources(scene);
  const [plan, { catalog }, files, power, owner, graphics, videos] = await Promise.all([
    planDetail(ctx.supabase, row.plan_id ?? null), sceneCatalog(ctx.supabase, sceneEquipmentIds(scene)), buildLinks(ctx, row),
    visualizationPower(ctx, row, scene), ownerName(ctx, ownerOf(row)),
    graphicLinks(ctx.supabase, String(row.id), Array.from(new Set([...sceneGraphics(scene), ...sources.graphics]))),
    graphicLinks(ctx.supabase, String(row.id), Array.from(new Set([...sceneVideos(scene), ...sources.videos])), VIDEO_LINK_TTL),
  ]);
  return {
    visualization: {
      id: row.id,
      name: row.name,
      locationId: row.location_id ?? null,
      locationName: row.locations?.name ?? null,
      planId: row.plan_id ?? null,
      parts: row.parts || [],
      scene,
      revision: row.revision,
      offer: row.offer_id ? { id: row.offer_id, number: row.offers?.offer_number ?? null, title: row.offers?.title ?? null } : null,
      event: row.event_id ? { id: row.event_id, name: row.events?.name ?? null, date: row.events?.event_date ?? null } : null,
      build: row.build ? {
        revision: row.build.revision ?? null, builtAt: row.build.builtAt ?? null, files, summary: row.build.summary ?? null,
        problems: row.build.problems ?? [],
        // Lista użytego sprzętu z przeliczenia (u538) i jej zakres.
        equipment: equipmentFromBuild(row.build),
        equipmentScope: scopeFromBuild(row.build, rowScope(row)),
      } : null,
      upToDate: row.built_revision != null && row.built_revision === row.revision,
      shareUrl: row.share_token ? `${origin.replace(/\/+$/, '')}/wizualizacja/${row.share_token}` : null,
      sentToEventAt: row.sent_to_event_at ?? null,
      updatedAt: row.updated_at,
      canEdit: canEditRow(r, row, ctx),
      ownerId: ownerOf(row),
      owner,
      mine: ownerOf(row) === ctx.employee.id,
      isPublic: row.is_public === true,
      /** Przypisanie i wizualizacje publiczne są w bazie (migracja 20261212240000). */
      owners: 'owner_id' in row,
      /** Przekazanie innemu pracownikowi: przypisany pracownik albo zarządzanie. */
      canAssign: 'owner_id' in row && (r.manage || (r.edit && ownerOf(row) === ctx.employee.id)),
      /** Grafiki na ekranach (`params.image` → podpisany adres, u398). */
      graphics,
      /** Akceptacja materiału i skali ekranu przez klienta (u496); `null` — brak (albo baza sprzed migracji 20261212375000). */
      screenApproval: screenApprovalState(row.screen_approval, scene),
      /** Wideo na ekranach (`params.video` → podpisany adres, u422) — osobno, bo to nie obrazy. */
      videos,
    },
    plan,
    catalog,
    power,
  };
}

/**
 * Scena do pokazania bez logowania (link dla klienta, u406): zapisana scena, rzut obiektu (podpisane adresy podglądu i linii),
 * wybrane części sal, wpisy katalogu dla sprzętu ze sceny (bez stanów magazynu, notatek i poboru prądu — to dane firmy)
 * i grafiki na ekranach. Wywołuje `sharedVisualization` kluczem serwisowym, po sprawdzeniu tokenu linku.
 */
export async function visualizationShowcase(db: NativeContext['supabase'], row: Row) {
  const scene = sceneOf(row);
  const [plan, { catalog }, graphics, videos] = await Promise.all([
    planDetail(db, row.plan_id ?? null), sceneCatalog(db, sceneEquipmentIds(scene)), graphicLinks(db, String(row.id), sceneGraphics(scene)),
    graphicLinks(db, String(row.id), sceneVideos(scene), VIDEO_LINK_TTL),
  ]);
  for (const entry of Object.values(catalog)) entry.catalog = { ...entry.catalog, quantity_owned: null, note: null, power_w: null };
  return { scene, plan, parts: (Array.isArray(row.parts) ? row.parts : []) as string[], catalog, graphics, videos };
}

// MARK: Źródła prądu (lokalizacja)

const POWER_LISTS = [{ voltage: 230 as const, key: 'power_230v_points' }, { voltage: 400 as const, key: 'power_400v_points' }];
const canManagePower = (ctx: NativeContext) => ctx.employee.isAdmin || can(ctx.employee, 'locations_manage');

/** Układ położeń wizualizacji: rzut obiektu (id rzutu) albo sala z wymiarów (środki sal lokalizacji w scenie). */
function powerFrame(row: Row, scene: VisualizationScene, rooms: LocationRoomSize[]) {
  if (row.plan_id) return { frame: 'plan' as const, planId: String(row.plan_id), centres: new Map<string, { x: number; y: number; width: number }>() };
  if (scene.room && scene.room.rooms.length) {
    const centres = roomCentres(rooms, scene.room.rooms);
    if (centres.size) return { frame: 'room' as const, planId: null, centres };
  }
  return null;
}

async function readLocationPower(ctx: NativeContext, locationId: string) {
  const { data, error } = await ctx.supabase.from('locations').select('id,rooms,updated_at').eq('id', locationId).maybeSingle();
  if (error) throw error;
  if (!data) fail('Nie znaleziono lokalizacji.', 404);
  return data as Row;
}

function powerPoints(location: Row, frame: NonNullable<ReturnType<typeof powerFrame>>): VisualizationPowerPoint[] {
  const out: VisualizationPowerPoint[] = [];
  for (const room of (Array.isArray(location.rooms) ? location.rooms : []) as Row[]) {
    const roomId = String(room?.id ?? '');
    const technical = (room?.technical && typeof room.technical === 'object' ? room.technical : {}) as Row;
    // Sala z wymiarów: tylko sale wizualizacji; rzut obiektu: wszystkie sale obiektu.
    const centre = frame.frame === 'room' ? frame.centres.get(roomId) : null;
    if (frame.frame === 'room' && !centre) continue;
    for (const list of POWER_LISTS) {
      for (const point of (Array.isArray(technical[list.key]) ? technical[list.key] : []) as Row[]) {
        const placement = (point?.placement && typeof point.placement === 'object' ? point.placement : {}) as Row;
        let at: PowerSpot | null = null;
        if (frame.frame === 'plan') {
          at = spotOf(((placement.plans && typeof placement.plans === 'object' ? placement.plans : {}) as Row)[frame.planId!]);
        } else {
          const local = spotOf(placement.room);
          at = local && centre ? cleanSpot({ x: centre.x + local.x, y: centre.y + local.y, rotation: local.rotation }) : null;
        }
        const rating = list.voltage === 230 ? 16 : point.rating_a === 'other' ? 'other' : Number(point.rating_a) || null;
        out.push({
          key: `${roomId}:${list.voltage}:${String(point.id)}`, roomId, roomName: String(room?.name ?? ''), voltage: list.voltage,
          rating, quantity: Number.isInteger(point.quantity) ? point.quantity : null,
          detail: String((list.voltage === 230 ? point.circuit : point.connector) ?? '').slice(0, 200),
          position: String(point.position ?? '').slice(0, 1000), at,
        });
      }
    }
  }
  return out;
}

/** Źródła prądu dla edytora: punkty z kart sal lokalizacji z położeniem w układzie tej wizualizacji. */
async function visualizationPower(ctx: NativeContext, row: Row, scene: VisualizationScene): Promise<VisualizationPower> {
  const editable = canManagePower(ctx);
  if (!row.location_id) return { points: [], editable: false, frame: null, note: 'Bez lokalizacji — źródła prądu zapisują się w lokalizacji (wybierz salę).' };
  const location = await readLocationPower(ctx, String(row.location_id));
  const frame = powerFrame(row, scene, locationRooms(location.rooms));
  if (!frame) return { points: [], editable: false, frame: null, note: 'Sale lokalizacji bez wymiarów — uzupełnij wymiary sali albo dodaj rzut obiektu.' };
  return {
    points: powerPoints(location, frame), editable, frame: frame.frame,
    note: editable ? null : 'Położenie źródeł zmienia osoba z uprawnieniem do lokalizacji.',
  };
}

/**
 * Zmiana źródeł prądu z edytora (zapis w lokalizacji, z kontrolą zmian): `place` — położenie punktu w układzie wizualizacji,
 * `unplace` — zdjęcie z planu, `add` — nowe gniazdo 230 V albo przyłącze 400 V w sali pod wskazanym punktem.
 */
export async function updateVisualizationPower(ctx: NativeContext, body: Row) {
  if (!canManagePower(ctx)) fail('Źródła prądu zmienia osoba z uprawnieniem do lokalizacji (lokalizacje — zarządzanie).', 403);
  const row = await readRow(ctx, checkId(body.id));
  if (!row.location_id) fail('Wizualizacja nie ma lokalizacji.');
  const scene = sceneOf(row);
  const location = await readLocationPower(ctx, String(row.location_id));
  const rooms = (Array.isArray(location.rooms) ? location.rooms : []) as Row[];
  const frame = powerFrame(row, scene, locationRooms(rooms));
  if (!frame) fail('Sale lokalizacji bez wymiarów — uzupełnij wymiary sali albo dodaj rzut obiektu.');
  const at = body.at === undefined || body.at === null ? null : spotOf(body.at);
  if (at && (Math.abs(at.x) > 100000 || Math.abs(at.y) > 100000)) fail('Położenie poza zakresem.');
  /** Położenie w układzie zapisu (rzut albo sala) dla sali `roomId`. */
  const stored = (roomId: string, spot: PowerSpot): PowerSpot => {
    if (frame!.frame === 'plan') return cleanSpot(spot);
    const centre = frame!.centres.get(roomId);
    if (!centre) fail('Ta sala nie należy do sali wizualizacji.');
    return cleanSpot({ x: spot.x - centre!.x, y: spot.y - centre!.y, rotation: spot.rotation });
  };
  const withPlacement = (point: Row, roomId: string, spot: PowerSpot | null): Row => {
    const placement = { ...((point.placement && typeof point.placement === 'object' ? point.placement : {}) as Row) };
    if (frame!.frame === 'plan') {
      const plans = { ...((placement.plans && typeof placement.plans === 'object' ? placement.plans : {}) as Row) };
      if (spot) plans[frame!.planId!] = stored(roomId, spot); else delete plans[frame!.planId!];
      if (Object.keys(plans).length) placement.plans = plans; else delete placement.plans;
    } else if (spot) {
      placement.room = stored(roomId, spot);
    } else {
      delete placement.room;
    }
    const next = { ...point };
    if (Object.keys(placement).length) next.placement = placement; else delete next.placement;
    return next;
  };

  let nextRooms: Row[];
  const action = String(body.action ?? '');
  if (action === 'place' || action === 'unplace') {
    const [roomId, voltage, pointId] = String(body.key ?? '').split(':');
    const list = POWER_LISTS.find((l) => String(l.voltage) === voltage);
    if (!list || !roomId || !pointId) fail('Nieprawidłowe źródło prądu.');
    if (action === 'place' && !at) fail('Wskaż miejsce na planie.');
    let found = false;
    nextRooms = rooms.map((room) => {
      if (String(room?.id) !== roomId) return room;
      const technical = { ...((room.technical && typeof room.technical === 'object' ? room.technical : {}) as Row) };
      const points = (Array.isArray(technical[list!.key]) ? technical[list!.key] : []) as Row[];
      technical[list!.key] = points.map((point) => {
        if (String(point?.id) !== pointId) return point;
        found = true;
        return withPlacement(point, roomId, action === 'place' ? at : null);
      });
      return { ...room, technical };
    });
    if (!found) fail('Tego źródła nie ma już w lokalizacji — odśwież.', 404);
  } else if (action === 'add') {
    if (!at) fail('Wskaż miejsce na planie.');
    const voltage = Number(body.voltage) === 400 ? 400 : 230;
    const rating = voltage === 400 ? Number(body.rating) : 16;
    if (voltage === 400 && !(POWER_RATINGS_400 as readonly number[]).includes(rating)) fail('Wybierz 16, 32 albo 63 A.');
    const quantity = Number(body.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) fail('Liczba gniazd od 1 do 1000.');
    // Sala pod punktem: część rzutu o tej nazwie albo pas sali w sali z wymiarów; inaczej pierwsza sala wizualizacji.
    let roomId: string | null = null;
    if (frame!.frame === 'plan') {
      const plan = await planDetail(ctx.supabase, frame!.planId);
      const inside = (poly: number[][], x: number, y: number) => {
        let hit = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i];
          const [xj, yj] = poly[j];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
        }
        return hit;
      };
      const part = plan?.parts.find((p) => p.outline.length >= 3 && inside(p.outline, at!.x, at!.y));
      const byName = (name: string) => rooms.find((r) => String(r?.name ?? '').trim().toLowerCase() === name.trim().toLowerCase());
      const room = (part && byName(part.name)) || (row.parts || []).map((name: string) => byName(name)).find(Boolean) || (rooms.length === 1 ? rooms[0] : null);
      roomId = room ? String(room.id) : null;
      if (!roomId) fail('Nie wiem, w której sali jest to miejsce — dodaj źródło w karcie sali lokalizacji.');
    } else {
      for (const [id, centre] of frame!.centres) {
        if (Math.abs(at!.y - centre.y) <= centre.width / 2 + 0.5) { roomId = id; break; }
      }
      roomId = roomId ?? Array.from(frame!.centres.keys())[0];
    }
    const list = POWER_LISTS.find((l) => l.voltage === voltage)!;
    nextRooms = rooms.map((room) => {
      if (String(room?.id) !== roomId) return room;
      const technical = { ...((room.technical && typeof room.technical === 'object' ? room.technical : {}) as Row) };
      if (technical.power_supply === 'unavailable') fail(`${String(room.name)}: w karcie sali jest „Brak zasilania” — popraw to w lokalizacji.`);
      const flag = voltage === 230 ? 'power_230v' : 'power_400v';
      if (technical[flag] === false) fail(`${String(room.name)}: w karcie sali ${voltage} V jest oznaczone jako „Brak” — popraw to w lokalizacji.`);
      const points = (Array.isArray(technical[list.key]) ? technical[list.key] : []) as Row[];
      if (points.length >= (voltage === 230 ? POWER_POINT_LIMITS.v230 : POWER_POINT_LIMITS.v400)) fail('Ta sala ma już najwięcej opisanych punktów.');
      const point: Row = {
        id: randomUUID(), position: `Wskazane na planie w wizualizacji „${String(row.name).slice(0, 200)}”`, quantity,
        ...(voltage === 400 ? { rating_a: rating } : {}),
      };
      technical[list.key] = [...points, withPlacement(point, roomId!, at)];
      technical[flag] = true;
      return { ...room, technical };
    });
  } else {
    fail('Nieznana zmiana źródeł prądu.');
  }
  const { data, error } = await ctx.supabase.from('locations').update({ rooms: nextRooms! })
    .eq('id', location.id).eq('updated_at', location.updated_at).select('id');
  if (error) fail(error.message || 'Nie udało się zapisać źródła prądu.');
  if (!data?.length) fail('Lokalizacja zmieniła się w międzyczasie albo nie masz uprawnień — odśwież.', 409);
  return { ok: true, power: await visualizationPower(ctx, row, scene) };
}

// MARK: Zapis

function cleanName(value: unknown) {
  const name = String(value ?? '').trim().slice(0, 200);
  if (!name) fail('Podaj nazwę wizualizacji.');
  return name;
}

async function checkPlan(ctx: NativeContext, planId: string | null, parts: unknown) {
  if (!planId) return { locationId: null as string | null, parts: [] as string[] };
  const { data, error } = await ctx.supabase.from('location_plans').select('id,location_id,report').eq('id', planId).maybeSingle();
  if (error) throw error;
  if (!data) fail('Nie znaleziono rzutu obiektu.');
  const known = (Array.isArray(data!.report?.czesci) ? data!.report.czesci : []).map((p: Row) => String(p.nazwa || ''));
  const chosen = (Array.isArray(parts) ? parts : []).map(String).filter(Boolean);
  const unknown = chosen.filter((name) => !known.some((k: string) => planNameKey(k) === planNameKey(name)));
  if (unknown.length) fail(`Rzut nie ma części: ${unknown.join(', ')}.`);
  return { locationId: data!.location_id as string, parts: Array.from(new Set(chosen)).slice(0, 50) };
}

async function linkIds(ctx: NativeContext, body: Row) {
  const offerId = optionalId(body.offerId, 'oferta');
  let eventId = optionalId(body.eventId, 'event');
  let inquiryId: string | null = null;
  if (offerId) {
    const { data, error } = await ctx.supabase.from('offers').select('id,event_id,inquiry_id').eq('id', offerId).maybeSingle();
    if (error) throw error;
    if (!data) fail('Nie znaleziono oferty.');
    inquiryId = data!.inquiry_id ?? null;
    if (!eventId) eventId = data!.event_id ?? null;
  }
  return { offer_id: offerId, event_id: eventId, inquiry_id: inquiryId };
}

/**
 * Nowa wizualizacja: z rzutem obiektu (`planId`, części sal) albo bez — wtedy lokalizacja (opcjonalnie) i sala z wymiarów
 * (`room`: z sal lokalizacji albo szacunkowa; bez — domyślna 20 × 12 × 4 m). Ponowne „Utwórz” z tą samą nazwą w ciągu
 * 20 s (podwójne kliknięcie, wolne łącze) zwraca już utworzoną wizualizację zamiast drugiej.
 */
export async function createVisualization(ctx: NativeContext, body: Row) {
  const r = await rights(ctx);
  if (!r.edit) fail('Nie masz uprawnień do tworzenia wizualizacji.', 403);
  const name = cleanName(body.name);
  const planId = optionalId(body.planId, 'rzut');
  const plan = await checkPlan(ctx, planId, body.parts);
  let locationId = plan.locationId;
  let room: SceneRoom | null = null;
  if (!planId) {
    locationId = optionalId(body.locationId, 'lokalizacja');
    if (locationId) {
      const { data, error } = await ctx.supabase.from('locations').select('id').eq('id', locationId).maybeSingle();
      if (error) throw error;
      if (!data) fail('Nie znaleziono lokalizacji.');
    }
    const checked = checkSceneRoom(body.room ?? DEFAULT_ROOM);
    if (checked.error) fail(checked.error);
    room = checked.room;
  }
  const links = await linkIds(ctx, body);
  const since = new Date(Date.now() - 20_000).toISOString();
  const { data: recent } = await ctx.supabase.from('visualizations').select('id')
    .eq('created_by', ctx.employee.id).eq('name', name).gte('created_at', since).limit(1);
  if (recent?.length) return { ok: true, id: (recent[0] as Row).id as string, existing: true };
  const { data, error } = await ctx.supabase.from('visualizations').insert({
    name, plan_id: planId, location_id: locationId, parts: plan.parts, scene: emptyScene(room), ...links,
  }).select('id').single();
  if (error) fail(error.message || 'Nie udało się utworzyć wizualizacji.');
  return { ok: true, id: (data as Row).id as string, existing: false };
}

/**
 * Zmiana nazwy, rzutu, części sal, powiązań, sceny albo całej sali (`venue`: rzut i części albo lokalizacja i sala
 * z wymiarów / kształtu — elementy przesuwa klient). Scena i sala tylko z aktualną wersją (`revision`) — inaczej konflikt.
 */
export async function updateVisualization(ctx: NativeContext, body: Row) {
  const id = checkId(body.id);
  const row = await readRow(ctx, id);
  const patch: Row = {};
  if (body.name !== undefined) patch.name = cleanName(body.name);
  if (body.isPublic !== undefined) {
    // Wizualizacja publiczna (u393): widoczna dla wszystkich z dostępem do wizualizacji.
    if (!('owner_id' in row)) fail(OWNERS_MISSING, 503, { unavailable: true });
    if (typeof body.isPublic !== 'boolean') fail('Nieprawidłowa wartość „Publiczna”.');
    patch.is_public = body.isPublic;
  }
  if (body.planId !== undefined || body.parts !== undefined) {
    const planId = body.planId !== undefined ? optionalId(body.planId, 'rzut') : row.plan_id ?? null;
    const plan = await checkPlan(ctx, planId, body.parts !== undefined ? body.parts : row.parts);
    Object.assign(patch, { plan_id: planId, location_id: plan.locationId ?? row.location_id ?? null, parts: plan.parts });
  }
  if (body.offerId !== undefined || body.eventId !== undefined) {
    Object.assign(patch, await linkIds(ctx, {
      offerId: body.offerId !== undefined ? body.offerId : row.offer_id, eventId: body.eventId !== undefined ? body.eventId : row.event_id,
    }));
  }
  if (body.venue !== undefined) {
    // Zmiana sali: rzut obiektu z częściami albo lokalizacja (opcjonalnie) i sala z wymiarów / kształtu.
    const venue = (body.venue && typeof body.venue === 'object' ? body.venue : {}) as Row;
    const planId = optionalId(venue.planId, 'rzut');
    const plan = await checkPlan(ctx, planId, venue.parts);
    let locationId = plan.locationId;
    let room: VisualizationScene['room'] = null;
    if (!planId) {
      locationId = optionalId(venue.locationId, 'lokalizacja');
      if (locationId) {
        const { data, error } = await ctx.supabase.from('locations').select('id').eq('id', locationId).maybeSingle();
        if (error) throw error;
        if (!data) fail('Nie znaleziono lokalizacji.');
      }
      const checked = checkSceneRoom(venue.room ?? DEFAULT_ROOM);
      if (checked.error) fail(checked.error);
      room = checked.room;
    }
    Object.assign(patch, { plan_id: planId, location_id: locationId, parts: plan.parts });
    const base = body.scene !== undefined ? body.scene : sceneOf(row);
    const check = checkVisualizationScene(base);
    if (!check.scene) fail(check.error);
    patch.scene = { ...check.scene!, room };
  } else if (body.scene !== undefined) {
    const check = checkVisualizationScene(body.scene);
    if (!check.scene) fail(check.error);
    // Z rzutem obiektu sala to rzut — wymiary sali (`room`) tylko bez rzutu.
    const planAfter = 'plan_id' in patch ? patch.plan_id : row.plan_id;
    patch.scene = planAfter ? { ...check.scene!, room: null } : check.scene;
  }
  if (!Object.keys(patch).length) return { ok: true, revision: row.revision };
  let query = ctx.supabase.from('visualizations').update(patch).eq('id', id);
  if (patch.scene !== undefined || patch.plan_id !== undefined) {
    const expected = Number(body.revision);
    if (!Number.isInteger(expected)) fail('Brak wersji sceny.');
    query = query.eq('revision', expected);
  }
  const { data, error } = await query.select('revision');
  if (error) fail(error.message || 'Nie udało się zapisać wizualizacji.');
  if (!data?.length) {
    const current = await readRow(ctx, id);
    if (patch.scene !== undefined && current.revision !== Number(body.revision)) {
      // Ponowiony zapis tej samej sceny (u561): pierwsze zapytanie doszło do bazy, ale odpowiedź nie dotarła do aplikacji
      // (zerwane połączenie, limit czasu) — zapisana scena jest już ta sama, więc to nie konflikt, tylko potwierdzenie.
      if (Object.keys(patch).every((key) => key === 'scene') && sameJson(current.scene, patch.scene) && canEditRow(await rights(ctx), current, ctx)) {
        return {
          ok: true, revision: current.revision as number, repeated: true,
          screenApproval: screenApprovalState(current.screen_approval, patch.scene as VisualizationScene),
        };
      }
      fail('Ktoś zmienił tę wizualizację w międzyczasie — wczytaj ją ponownie.', 409, { conflict: true, revision: current.revision });
    }
    fail('Nie masz uprawnień do zmiany tej wizualizacji.', 403);
  }
  return {
    ok: true, revision: (data![0] as Row).revision as number,
    // Akceptacja ekranu przez klienta wobec zapisanej sceny (u496) — edytor pokazuje, czy zmiana ją unieważniła.
    ...(patch.scene !== undefined ? { screenApproval: screenApprovalState(row.screen_approval, patch.scene as VisualizationScene) } : {}),
  };
}

/** Ta sama treść JSON bez względu na kolejność kluczy (jsonb w bazie układa klucze po swojemu); pola `undefined` pomijane. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  const entries = Object.entries(value as Row).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function sameJson(a: unknown, b: unknown) {
  return canonicalJson(a) === canonicalJson(b);
}

/** Pliki jednej porcji usuwania z magazynu; ścieżki z bazy porcjami (limit wierszy odpowiedzi API). */
const REMOVE_CHUNK = 100;
const FILES_PAGE = 1000;

/**
 * Ścieżki plików wizualizacji w magazynie (`<id>/…`). Od u561 przez funkcję `visualization_storage_files` (jedno sprawdzenie
 * prawa zapisu i wyszukanie po prefiksie) — `list` z magazynu sprawdza zasady dostępu dla każdego pliku w zasobniku i przy
 * ponad 2 tys. plików przekraczał limit czasu bazy (544 po 30 s), więc stare przeliczenia nigdy się nie usuwały. `null` — bez
 * migracji 20261225220000 (wtedy jak dotąd `list`).
 */
async function storageFiles(ctx: NativeContext, id: string): Promise<string[] | null> {
  const names: string[] = [];
  for (let from = 0; from < FILES_PAGE * 50; from += FILES_PAGE) {
    const { data, error } = await ctx.supabase.rpc('visualization_storage_files', { p_visualization: id }).range(from, from + FILES_PAGE - 1);
    if (error) {
      if (['PGRST202', '42883'].includes(error.code || '')) return null;
      throw error;
    }
    const page = ((data as unknown[] | null) || [])
      .map((row) => (typeof row === 'string' ? row : String((row as Row)?.visualization_storage_files ?? '')));
    names.push(...page.filter((name) => name.startsWith(`${id}/`)));
    if (page.length < FILES_PAGE) break;
  }
  return names;
}

async function removeFolder(ctx: NativeContext, prefix: string, keep: string[] = []) {
  const bucket = ctx.supabase.storage.from(VISUALIZATION_BUCKET);
  const listed = await storageFiles(ctx, prefix);
  if (listed) {
    // Jak dotąd: pliki z folderów (`<id>/<folder>/…`), bez folderów z `keep`.
    const names = listed.filter((name) => {
      const rest = name.slice(prefix.length + 1);
      return rest.includes('/') && !keep.includes(rest.split('/')[0]);
    });
    for (let i = 0; i < names.length; i += REMOVE_CHUNK) {
      const { error } = await bucket.remove(names.slice(i, i + REMOVE_CHUNK));
      if (error) throw error;
    }
    return;
  }
  const { data: folders } = await bucket.list(prefix, { limit: 1000 });
  for (const folder of folders || []) {
    if (keep.includes(folder.name)) continue;
    const path = `${prefix}/${folder.name}`;
    const { data: files } = await bucket.list(path, { limit: 1000 });
    const names = (files || []).map((file) => `${path}/${file.name}`);
    if (names.length) await bucket.remove(names);
  }
}

export async function deleteVisualization(ctx: NativeContext, body: Row) {
  const id = checkId(body.id);
  const r = await rights(ctx);
  const row = await readRow(ctx, id);
  if (!canEditRow(r, row, ctx)) fail('Nie masz uprawnień do usunięcia tej wizualizacji.', 403);
  // Pliki przed wierszem: dostęp do plików idzie za wierszem (RLS magazynu), po usunięciu wiersza zostałyby w magazynie.
  try {
    await removeFolder(ctx, id);
  } catch (err) {
    console.error('[visualizations] remove files', err);
  }
  const { data, error } = await ctx.supabase.from('visualizations').delete().eq('id', id).select('id');
  if (error) fail(error.message || 'Nie udało się usunąć wizualizacji.');
  if (!data?.length) fail('Nie masz uprawnień do usunięcia tej wizualizacji.', 403);
  return { ok: true };
}

// MARK: Grafiki na ekranach (u398)

/** Wymiary PNG z nagłówka IHDR; `null` — to nie PNG. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 33 || magic.some((b, i) => bytes[i] !== b)) return null;
  if (String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

/**
 * Grafika na ekran (LED, telewizor, ścianka): PNG przygotowany przez CRM albo Maca (najdłuższy bok do 1920 px) → magazyn
 * `visualizations/<id>/grafika/<skrót treści>.png`. Zmienia przypisany pracownik albo zarządzanie. Zwraca ścieżkę do `params.image`
 * i podpisany adres do podglądu. Ten sam plik drugi raz — ta sama ścieżka.
 */
export async function uploadVisualizationGraphic(ctx: NativeContext, id: string, bytes: Uint8Array) {
  const r = await rights(ctx);
  const row = await readRow(ctx, checkId(id));
  if (!canEditRow(r, row, ctx)) fail('Nie masz uprawnień do zmiany tej wizualizacji.', 403);
  if (bytes.length > GRAPHIC_MAX_BYTES) fail('Grafika jest za duża (najwyżej 12 MB po przygotowaniu).', 413);
  const size = pngSize(bytes);
  if (!size) fail('Grafika musi być plikiem PNG.');
  if (!size!.width || !size!.height || size!.width > 4096 || size!.height > 4096) fail('Grafika do 4096 × 4096 px.');
  const path = `${GRAPHIC_FOLDER}/${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.png`;
  const bucket = ctx.supabase.storage.from(VISUALIZATION_BUCKET);
  const { error } = await bucket.upload(`${row.id}/${path}`, bytes, { contentType: 'image/png', upsert: true, cacheControl: '31536000' });
  if (error) fail(`Nie udało się zapisać grafiki: ${error.message}`);
  const links = await graphicLinks(ctx.supabase, String(row.id), [path]);
  return { ok: true, path, url: links[path] ?? null, width: size!.width, height: size!.height };
}

// MARK: Wideo na ekranach (u422)

/**
 * Wideo MP4 na ekran LED albo telewizor, krok 1: skrót treści (SHA-256, pierwsze 16 znaków — liczy CRM albo Mac) i rozmiar →
 * ścieżka `wideo/<skrót>.mp4` i podpisany adres do wysłania pliku prosto do magazynu (plik do 200 MB nie idzie przez serwer).
 * Ten sam plik drugi raz — bez wysyłania (`exists`). Zmienia przypisany pracownik albo zarządzanie.
 */
export async function prepareVisualizationVideo(ctx: NativeContext, body: Row) {
  const r = await rights(ctx);
  const row = await readRow(ctx, checkId(body.id));
  if (!canEditRow(r, row, ctx)) fail('Nie masz uprawnień do zmiany tej wizualizacji.', 403);
  const hash = String(body.hash ?? '');
  if (!/^[0-9a-f]{16}$/.test(hash)) fail('Nieprawidłowy skrót pliku wideo.');
  const bytes = Number(body.bytes);
  if (!Number.isFinite(bytes) || bytes <= 0) fail('Pusty plik wideo.');
  if (bytes > VIDEO_MAX_BYTES) fail(`Wideo jest za duże (najwyżej ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} MB).`, 413);
  const path = `${VIDEO_FOLDER}/${hash}.mp4`;
  const bucket = ctx.supabase.storage.from(VISUALIZATION_BUCKET);
  const listed = await storageFiles(ctx, String(row.id)).catch(() => null);
  const exists = listed
    ? listed.includes(`${row.id}/${path}`)
    : ((await bucket.list(`${row.id}/${VIDEO_FOLDER}`, { search: `${hash}.mp4`, limit: 1 })).data || []).some((f) => f.name === `${hash}.mp4`);
  if (exists) return { ok: true, path, exists: true, uploadUrl: null };
  const { data, error } = await bucket.createSignedUploadUrl(`${row.id}/${path}`, { upsert: true });
  if (error || !data?.signedUrl) fail(`Nie udało się przygotować wysłania wideo: ${error?.message ?? 'brak adresu'}.`);
  return { ok: true, path, exists: false, uploadUrl: data!.signedUrl };
}

/**
 * Wideo, krok 2 (po wysłaniu): plik jest w magazynie i zaczyna się od nagłówka MP4 (`ftyp`) — inaczej usunięty. Zwraca podpisany
 * adres do odtwarzania.
 */
export async function finishVisualizationVideo(ctx: NativeContext, body: Row) {
  const r = await rights(ctx);
  const row = await readRow(ctx, checkId(body.id));
  if (!canEditRow(r, row, ctx)) fail('Nie masz uprawnień do zmiany tej wizualizacji.', 403);
  const path = String(body.path ?? '');
  if (!VIDEO_PATH.test(path)) fail('Nieprawidłowa ścieżka wideo.');
  const links = await graphicLinks(ctx.supabase, String(row.id), [path], VIDEO_LINK_TTL);
  const url = links[path];
  if (!url) fail('Wideo nie dotarło do magazynu — spróbuj jeszcze raz.');
  let head: Uint8Array | null = null;
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-11' } });
    if (res.ok) head = new Uint8Array(await res.arrayBuffer()).slice(0, 12);
  } catch {
    head = null;
  }
  if (!head || head.length < 12 || String.fromCharCode(...head.slice(4, 8)) !== 'ftyp') {
    await ctx.supabase.storage.from(VISUALIZATION_BUCKET).remove([`${row.id}/${path}`]);
    fail('To nie jest plik MP4 — zapisz film jako MP4 (H.264).');
  }
  return { ok: true, path, url };
}

// MARK: Przeliczenie w wizualizatorze

async function download(ctx: NativeContext, bucket: string, path: string) {
  const { data, error } = await ctx.supabase.storage.from(bucket).download(path);
  if (error || !data) fail(`Nie udało się pobrać pliku ${path.split('/').pop()}.`);
  return Buffer.from(await data!.arrayBuffer());
}

// MARK: Znak wodny dla klienta (u410)

const WATERMARK_TEXT = 'www.mavinci.pl';
const LOGO_MAX_BYTES = 5_000_000;
type WatermarkFile = { name: string; data: Buffer };
const brandFileCache = new Map<string, WatermarkFile | null>();

/**
 * Plik marki do znaku wodnego z magazynu Supabase projektu (karta firmy → księga znaku; bez pobierania z dowolnych adresów):
 * logo (PNG, JPG, WebP → `znak/logo.*`) albo czcionka nagłówków (u432: TTF, OTF → `znak/font.*`; WOFF wizualizator nie czyta).
 * `null` — brak, inny serwer, za duży albo inny format.
 */
async function watermarkFile(url: string, kind: 'logo' | 'font'): Promise<WatermarkFile | null> {
  const cacheKey = `${kind}:${url}`;
  if (brandFileCache.has(cacheKey)) return brandFileCache.get(cacheKey) ?? null;
  let host: string | null = null;
  try {
    host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').host;
  } catch {
    host = null;
  }
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return null;
  }
  if (!host || target.protocol !== 'https:' || target.host !== host) return null;
  let file: WatermarkFile | null = null;
  try {
    const response = await fetch(target, { signal: AbortSignal.timeout(10_000) });
    const data = response.ok ? Buffer.from(await response.arrayBuffer()) : null;
    if (data && data.length <= LOGO_MAX_BYTES) {
      const head4 = data.subarray(0, 4);
      const ext = kind === 'font'
        ? (head4.equals(Buffer.from([0x00, 0x01, 0x00, 0x00])) || head4.toString('latin1') === 'true' ? 'ttf'
          : head4.toString('latin1') === 'OTTO' ? 'otf' : null)
        : data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
          : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff ? 'jpg'
            : head4.toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : null;
      if (ext) file = { name: `znak/${kind}.${ext}`, data };
    }
  } catch (error) {
    console.error(`[visualizations] watermark ${kind}`, error);
    return null;  // przerwa w połączeniu — bez zapamiętania, następnym razem jeszcze raz
  }
  if (brandFileCache.size > 20) brandFileCache.clear();
  brandFileCache.set(cacheKey, file);
  return file;
}

/**
 * Znak wodny wizualizacji: adres strony, logo i czcionka nagłówków marki oferty (bez oferty — firmy domyślnej); błąd — sam adres
 * domyślny.
 */
async function watermarkFor(ctx: NativeContext, row: Row): Promise<{ text: string; logo: WatermarkFile | null; font: WatermarkFile | null }> {
  try {
    let companyId: string | null = null;
    if (row.offer_id) {
      const { data } = await ctx.supabase.from('offers').select('my_company_id').eq('id', row.offer_id).maybeSingle();
      companyId = ((data as Row | null)?.my_company_id as string | null) ?? null;
    }
    if (!companyId) {
      const { data } = await ctx.supabase.from('my_companies').select('id').eq('is_default', true).maybeSingle();
      companyId = ((data as Row | null)?.id as string | null) ?? null;
    }
    if (!companyId) return { text: WATERMARK_TEXT, logo: null, font: null };
    const brand = await brandOf(ctx.supabase, companyId);
    const [logo, font] = await Promise.all([
      brand.logoUrl ? watermarkFile(brand.logoUrl, 'logo') : null,
      brand.headingFontUrl ? watermarkFile(brand.headingFontUrl, 'font') : null,
    ]);
    return { text: brand.website || WATERMARK_TEXT, logo, font };
  } catch (error) {
    console.error('[visualizations] watermark', error);
    return { text: WATERMARK_TEXT, logo: null, font: null };
  }
}

// MARK: Przeliczenie w tle (u409)

/*
 * Przeliczenie trwa ponad minutę (wizualizator i wysyłka plików), a nginx przed CRM zrywa zapytanie po 60 s (504) — edytor
 * pokazywał „nie udało się przeliczyć”, choć serwer kończył pracę. Od u409 `op=build` z `background: true` (CRM, Mac) tylko
 * zaczyna przeliczenie w tym procesie serwera i od razu odpowiada; klient odpytuje `op=build_state` (stan z bazy i z procesu).
 * Bez `background` (starsze wersje aplikacji na Maca) — jak dotąd, odpowiedź po przeliczeniu.
 */
type BuildJob = { revision: number | null; startedAt: string; again: boolean };
type BuildFailure = { revision: number | null; message: string; at: string };
const builds = ((globalThis as { __mavinciVisualizationBuilds?: { jobs: Map<string, BuildJob>; failures: Map<string, BuildFailure> } })
  .__mavinciVisualizationBuilds ??= { jobs: new Map(), failures: new Map() });

/** Powód błędu przeliczenia dla użytkownika (błędy z bazy i nieznane — ogólny tekst, szczegóły w logu serwera). */
function buildErrorText(error: unknown) {
  if (error instanceof VisualizationError) return error.message;
  console.error('[visualizations] build', error);
  return 'Nie udało się przeliczyć wizualizacji.';
}

/** Przeliczenie w tle; zapis sceny w trakcie (`again`) — jeszcze raz po zakończeniu. */
function startBuild(ctx: NativeContext, id: string) {
  const job: BuildJob = { revision: null, startedAt: new Date().toISOString(), again: false };
  builds.jobs.set(id, job);
  void (async () => {
    try {
      do {
        job.again = false;
        await runBuild(ctx, id, (revision) => { job.revision = revision; });
        builds.failures.delete(id);
      } while (job.again);
    } catch (error) {
      builds.failures.set(id, { revision: job.revision, message: buildErrorText(error), at: new Date().toISOString() });
    } finally {
      builds.jobs.delete(id);
    }
  })();
}

/**
 * „Przelicz” i odświeżenie widoków po zapisie: `background: true` — przeliczenie w tle (odpowiedź od razu, stan w
 * `op=build_state`), bez — odpowiedź po przeliczeniu (starsze wersje aplikacji).
 */
export async function buildVisualization(ctx: NativeContext, body: Row) {
  const id = checkId(body.id);
  const r = await rights(ctx);
  const row = await readRow(ctx, id);
  if (!canEditRow(r, row, ctx)) fail('Nie masz uprawnień do zmiany tej wizualizacji.', 403);
  if (!sceneOf(row).items.length) fail('Scena jest pusta — dodaj elementy.');
  if (body.background !== true) return runBuild(ctx, id);
  const running = builds.jobs.get(id);
  if (running) {
    // Scena zapisana po rozpoczęciu przeliczenia — jeszcze raz po nim (ponowne otwarcie w trakcie — bez powtórki).
    if (running.revision == null || (row.revision as number) > running.revision) running.again = true;
    return { ok: true, running: true, started: false };
  }
  builds.failures.delete(id);
  startBuild(ctx, id);
  return { ok: true, running: true, started: true };
}

/**
 * Stan przeliczenia do odpytywania: aktualność plików (z bazy), przeliczenie w toku w tym procesie serwera i powód ostatniego
 * nieudanego przeliczenia; uwagi ostatniego udanego przeliczenia.
 */
export async function visualizationBuildState(ctx: NativeContext, id: string) {
  const checked = checkId(id);
  const { data, error } = await ctx.supabase.from('visualizations')
    .select('id,revision,built_revision,problems:build->problems,builtAt:build->>builtAt').eq('id', checked).maybeSingle();
  if (error) throw error;
  if (!data) fail('Nie znaleziono wizualizacji.', 404);
  const row = data as Row;
  const job = builds.jobs.get(checked);
  const failure = builds.failures.get(checked);
  return {
    revision: row.revision,
    builtRevision: row.built_revision ?? null,
    upToDate: row.built_revision != null && row.built_revision === row.revision,
    builtAt: row.builtAt ?? null,
    problems: Array.isArray(row.problems) ? row.problems : [],
    running: !!job,
    since: job?.startedAt ?? null,
    error: failure?.message ?? null,
    errorRevision: failure?.revision ?? null,
  };
}

/**
 * Paczka dla wizualizatora (ZIP: `scena.json`, rzut DXF, modele 3D sprzętu) → `POST /v1/pakiet` → pliki w magazynie
 * `visualizations/<id>/<wersja>/…` (starsze wersje usunięte) i podsumowanie w `build`. `onRevision` — wersja sceny, którą
 * liczy przeliczenie (stan w tle).
 */
async function runBuild(ctx: NativeContext, id: string, onRevision?: (revision: number) => void) {
  const row = await readRow(ctx, id);
  const scene = sceneOf(row);
  if (!scene.items.length) fail('Scena jest pusta — dodaj elementy.');
  onRevision?.(row.revision as number);
  const { catalog, models } = await sceneCatalog(ctx.supabase, sceneEquipmentIds(scene));
  const files: { name: string; data: Buffer }[] = [];
  const modelPaths: Record<string, string> = {};
  for (const [key, path] of Object.entries(models)) {
    try {
      files.push({ name: `modele/${key}.glb`, data: await download(ctx, VISUAL_MODEL_BUCKET, path) });
      modelPaths[key] = `modele/${key}.glb`;
    } catch {
      // Bez modelu sprzęt stoi w scenie jako bryła zastępcza.
    }
  }
  // Grafiki na ekranach (u398): pliki PNG z magazynu wizualizacji w paczce pod tą samą ścieżką (`grafika/…png`).
  for (const path of sceneGraphics(scene)) {
    try {
      files.push({ name: path, data: await download(ctx, VISUALIZATION_BUCKET, `${id}/${path}`) });
    } catch {
      // Bez pliku ekran zostaje bez grafiki.
    }
  }
  // Kompozycje dekoracji: model GLB liczony tutaj (te same ustawienia — jeden model na wszystkich stołach).
  for (const item of scene.items) {
    if (item.kind !== 'composition' || !item.decor) continue;
    const key = decorKey(item.decor);
    if (modelPaths[key]) continue;
    files.push({ name: `modele/${key}.glb`, data: Buffer.from(decorGlb(item.decor, item.name)) });
    modelPaths[key] = `modele/${key}.glb`;
  }
  let parts: string[] = [];
  let room: SceneRoom | null = null;
  let ceiling = DEFAULT_CEILING_M;
  if (row.plan_id) {
    const { data: plan, error } = await ctx.supabase.from('location_plans').select('dxf_path,source_path,source_name,report').eq('id', row.plan_id).maybeSingle();
    if (error) throw error;
    const path = plan?.dxf_path || (String(plan?.source_name || '').toLowerCase().endsWith('.dxf') ? plan?.source_path : null);
    if (path) {
      files.push({ name: 'rzut.dxf', data: await download(ctx, LOCATION_PLAN_BUCKET, path) });
      parts = row.parts || [];
    }
    // Wysokość słupów z edytora: najniższa z wybranych części rzutu (jak sufit w edytorze).
    const heights = (Array.isArray(plan?.report?.czesci) ? plan!.report.czesci : [])
      .filter((part: Row) => !parts.length || parts.includes(String(part.nazwa || '')))
      .map((part: Row) => Number(part.wysokosc_m)).filter((h: number) => Number.isFinite(h) && h > 0);
    if (heights.length) ceiling = Math.min(...heights);
  } else if (scene.room) {
    // Sala z wymiarów albo kształtu: rzut sali (z obszarami z trybu „Sala”) z oknami i drzwiami z edytora (ściany, podłoga,
    // sala w MAPP 3D). Obszary na rzucie obiektu — w plikach od kolejnego etapu (wizualizator).
    room = scene.room;
    ceiling = room.height;
    files.push({ name: 'rzut.dxf', data: Buffer.from(roomPlanDxf(room, sceneOpenings(scene), scene.shapes ?? []), 'utf8') });
  }
  const entries = Object.fromEntries(Object.values(catalog).map((item) => [item.equipmentId, item.catalog]));
  // Wspólny obraz na kilka ekranów (u461): część obrazu na każdym ekranie — jak w edytorze.
  const spans = screenSpans(scene.items, (item) => (item.equipmentId ? entries[item.equipmentId] ?? null : null));
  const cad = cadScene(row.name, scene, entries, { parts, room, ceiling }, modelPaths, spans);
  // Znak wodny na widokach dla klienta (u410): adres strony, logo i od u432 czcionka nagłówków marki z oferty (inaczej firmy
  // domyślnej).
  const mark = await watermarkFor(ctx, row);
  if (mark.logo) files.push(mark.logo);
  if (mark.font) files.push(mark.font);
  cad.scene.znak = { tekst: mark.text, ...(mark.logo ? { logo: mark.logo.name } : {}), ...(mark.font ? { font: mark.font.name } : {}) };
  files.unshift({ name: 'scena.json', data: Buffer.from(JSON.stringify(cad.scene), 'utf8') });
  let job;
  try {
    job = await runCadJob('/v1/pakiet', new Uint8Array(createZip(files)), 'wizualizacja.zip');
  } catch (error) {
    if (error instanceof CadServiceError) fail(error.message, 502);
    throw error;
  }
  const revision = row.revision as number;
  const bucket = ctx.supabase.storage.from(VISUALIZATION_BUCKET);
  const stored: Record<string, string> = {};
  const stamp = Date.now().toString(36);
  // Pliki po 6 naraz (po kolei — ok. 1 s na plik, przy 18 plikach ponad 20 s).
  const queue = Object.entries(job!.files);
  const upload = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, bytes] = next;
      const file = String((job!.report.pliki as Row)?.[key] || `${key}.bin`).replace(/^wizualizacja_/, '');
      const path = `${id}/${revision}-${stamp}/${file}`;
      const { error } = await bucket.upload(path, bytes, { contentType: mime(path), upsert: true, cacheControl: '31536000' });
      // Typ pliku spoza listy koszyka (np. widoki ze znakiem wodnym .jpg przed migracją 20261212320000) — co zrobić.
      if (error) {
        fail(/mime type .* is not supported/i.test(error.message)
          ? `Magazyn wizualizacji nie przyjmuje plików .${path.split('.').pop()} — uruchom migrację 20261212320000. Przeliczenie się nie zapisało.`
          : `Błąd podczas zapisywania plików wizualizacji: ${error.message}`);
      }
      stored[key] = path;
    }
  };
  await Promise.all(Array.from({ length: 6 }, upload));
  const report = job!.report as Row;
  const builtAt = new Date().toISOString();
  // Lista użytego sprzętu z zakresem wizualizacji (u538) — z niej event (checklista) i kalkulacja pobierają sprzęt.
  const equipment = visualizationEquipmentList(
    sceneEquipmentCounts(scene, entries),
    { name: String(row.name || ''), location: row.locations?.name ?? null, parts: Array.isArray(row.parts) ? row.parts.map(String) : [] },
    revision, builtAt,
  );
  const build = {
    revision,
    builtAt,
    files: stored,
    equipment,
    summary: { mapp3d: report.mapp3d ?? null, magazyn: withDecorStock(report.magazyn, scene, catalog), saleLaczone: report.sale_laczone ?? null },
    problems: [...cad.problems, ...((report.ostrzezenia as string[]) || [])].slice(0, 50),
  };
  const { data: updated, error } = await ctx.supabase.from('visualizations')
    .update({ build, built_revision: revision }).eq('id', id).select('id');
  if (error || !updated?.length) fail(error?.message || 'Nie udało się zapisać przeliczenia.');
  try {
    // Stare przeliczenia; grafiki (`grafika/`) i wideo (`wideo/`) na ekranach zostają.
    await removeFolder(ctx, id, [`${revision}-${stamp}`, GRAPHIC_FOLDER, VIDEO_FOLDER]);
  } catch (err) {
    console.error('[visualizations] old files', err);
  }
  return { ok: true, revision, problems: build.problems };
}

/**
 * Sprzęt w magazynie z wizualizatora uzupełniony o kompozycje: wizualizator liczy kompozycję jako jeden model (bez sprzętu
 * z magazynu — wiersze bez `id_sprzetu`), więc wazony, świeczniki i pióra dolicza serwer CRM z ustawień kompozycji.
 */
function withDecorStock(rows: unknown, scene: VisualizationScene, catalog: Record<string, SceneCatalogItem>) {
  const list = (Array.isArray(rows) ? rows : []).filter((row: Row) => row && row.id_sprzetu);
  const used = new Map<string, { name: string; count: number }>();
  for (const item of scene.items) {
    if (item.kind !== 'composition' || !item.decor) continue;
    for (const line of decorBom(item.decor)) {
      const known = used.get(line.equipmentId);
      used.set(line.equipmentId, { name: known?.name ?? line.name, count: (known?.count ?? 0) + line.count });
    }
  }
  for (const [id, line] of used) {
    const entry = catalog[id]?.catalog;
    const owned = entry?.quantity_owned ?? null;
    const name = entry?.name || line.name;
    list.push({ sprzet: name, nazwa_w_crm: name, id_sprzetu: id, uzyte: line.count, w_magazynie: owned, wystarczy: owned === null || line.count <= owned });
  }
  return list.length || Array.isArray(rows) ? list : null;
}

// MARK: Lista sprzętu dla eventu i kalkulacji (u538)

const rowScope = (row: Row) => ({
  name: String(row.name || ''), location: row.locations?.name ?? null, parts: Array.isArray(row.parts) ? row.parts.map(String) : [],
});

/**
 * Wizualizacje eventu albo zapytania z listą sprzętu z ostatniego przeliczenia: przypięte wprost (`event_id` / `inquiry_id`),
 * przez ofertę eventu / zapytania i — dla eventu — przez zapytanie, z którego powstał. Dostęp jak w CRM (RLS).
 */
export async function visualizationEquipmentSources(
  ctx: NativeContext, owner: { eventId: string | null; inquiryId: string | null },
): Promise<VisualizationEquipmentSource[]> {
  const s = ctx.supabase;
  const fields = 'id,name,parts,build,revision,built_revision,event_id,offer_id,inquiry_id,locations:location_id(name)';
  const inquiryIds = new Set<string>(owner.inquiryId ? [owner.inquiryId] : []);
  if (owner.eventId) {
    const { data } = await s.from('tasks').select('id').eq('event_id', owner.eventId).eq('is_inquiry', true);
    for (const row of (data || []) as Row[]) inquiryIds.add(String(row.id));
  }
  const offerIds = new Set<string>();
  if (owner.eventId) {
    const { data } = await s.from('offers').select('id').eq('event_id', owner.eventId);
    for (const row of (data || []) as Row[]) offerIds.add(String(row.id));
  }
  if (inquiryIds.size) {
    const { data } = await s.from('offers').select('id').in('inquiry_id', [...inquiryIds]);
    for (const row of (data || []) as Row[]) offerIds.add(String(row.id));
  }
  const queries = [
    owner.eventId ? s.from('visualizations').select(fields).eq('event_id', owner.eventId) : null,
    offerIds.size ? s.from('visualizations').select(fields).in('offer_id', [...offerIds]) : null,
    inquiryIds.size ? s.from('visualizations').select(fields).in('inquiry_id', [...inquiryIds]) : null,
  ];
  const rows = new Map<string, Row>();
  for (const result of await Promise.all(queries.map((q) => q ?? Promise.resolve({ data: [], error: null })))) {
    if (result.error) throw result.error;
    for (const row of (result.data || []) as Row[]) rows.set(String(row.id), row);
  }
  return [...rows.values()].map((row): VisualizationEquipmentSource => ({
    id: String(row.id),
    name: String(row.name || 'Wizualizacja'),
    scope: scopeFromBuild(row.build, rowScope(row)),
    builtAt: row.build?.builtAt ?? null,
    fresh: row.built_revision != null && row.built_revision === row.revision,
    via: owner.eventId && row.event_id === owner.eventId ? 'event' : row.offer_id && offerIds.has(String(row.offer_id)) ? 'offer' : 'inquiry',
    items: equipmentFromBuild(row.build),
  })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

/** Wybrane wizualizacje z listy (identyfikatory z treści żądania); bez wyboru — wszystkie przeliczone. */
export function pickVisualizationSources(all: VisualizationEquipmentSource[], ids: unknown) {
  const wanted = Array.isArray(ids) ? new Set(ids.map(String).filter((id) => UUID.test(id))) : null;
  const picked = wanted && wanted.size ? all.filter((source) => wanted.has(source.id)) : all.filter((source) => source.items.length);
  if (!picked.length) fail(all.length ? 'Przelicz wizualizację — nie ma jeszcze listy sprzętu.' : 'Do tego wydarzenia nie przypięto żadnej wizualizacji.');
  if (!picked.some((source) => source.items.length)) fail('Wybrane wizualizacje nie mają sprzętu z magazynu — przelicz je („Przelicz”).');
  return picked;
}

// MARK: Wyślij do magazynu

/** Kopiuje pliki z ostatniego przeliczenia do folderu „Wizualizacja” w plikach eventu (pliki o tych samych nazwach zastępuje). */
export async function sendVisualizationToEvent(ctx: NativeContext, body: Row) {
  const id = checkId(body.id);
  const row = await readRow(ctx, id);
  const eventId = optionalId(body.eventId, 'event') ?? row.event_id ?? row.offers?.event_id ?? null;
  if (!eventId) fail('Przypnij wizualizację do eventu albo oferty z eventem.');
  if (row.built_revision == null || row.built_revision !== row.revision) fail('Najpierw przelicz wizualizację — scena zmieniła się od ostatnich plików.');
  const files = (row.build?.files || {}) as Record<string, string>;
  const s = ctx.supabase;
  const { data: folders, error: folderError } = await s.from('event_folders').select('id,name,parent_folder_id').eq('event_id', eventId);
  if (folderError) fail('Nie masz dostępu do plików tego eventu.', 403);
  let folderId = (folders || []).find((f: Row) => !f.parent_folder_id && f.name === VISUALIZATION_EVENT_FOLDER)?.id as string | undefined;
  if (!folderId) {
    const { data, error } = await s.from('event_folders')
      .insert({ event_id: eventId, parent_folder_id: null, name: VISUALIZATION_EVENT_FOLDER, created_by: ctx.employee.authUserId || ctx.employee.id })
      .select('id').single();
    if (error || !data) fail('Nie udało się utworzyć folderu „Wizualizacja” w plikach eventu.');
    folderId = (data as Row).id;
  }
  const { data: existing } = await s.from('event_files').select('id,name').eq('event_id', eventId).eq('folder_id', folderId);
  let copied = 0;
  for (const key of VISUALIZATION_WAREHOUSE_FILES) {
    const source = files[key];
    if (!source) continue;
    const bytes = await download(ctx, VISUALIZATION_BUCKET, source);
    const name = visualizationFileName(row.name, key, source);
    const path = storagePath(eventId, name);
    const { error: uploadError } = await s.storage.from('event-files').upload(path, bytes, { contentType: mime(source), upsert: false });
    if (uploadError) fail(`Nie udało się zapisać ${name} w plikach eventu: ${uploadError.message}`);
    const old = (existing || []).filter((f: Row) => f.name === name).map((f: Row) => f.id);
    if (old.length) await s.from('event_files').delete().eq('event_id', eventId).in('id', old);
    const { error } = await s.from('event_files').insert({
      event_id: eventId, folder_id: folderId, name, original_name: name, file_path: path, file_size: bytes.byteLength,
      mime_type: mime(source), thumbnail_url: null, uploaded_by: ctx.employee.authUserId || ctx.employee.id,
    });
    if (error) {
      await s.storage.from('event-files').remove([path]);
      fail(`Nie udało się dodać ${name} do plików eventu.`);
    }
    copied++;
  }
  await s.from('visualizations').update({ sent_to_event_at: new Date().toISOString(), sent_to_event_by: ctx.employee.id, event_id: eventId }).eq('id', id);
  return { ok: true, copied, eventId, folder: VISUALIZATION_EVENT_FOLDER };
}

// MARK: Link dla klienta

export async function shareVisualization(ctx: NativeContext, body: Row, origin: string) {
  const id = checkId(body.id);
  const row = await readRow(ctx, id);
  const enabled = body.enabled === true;
  if (enabled && !sceneOf(row).items.length) fail('Scena jest pusta — dodaj elementy i zapisz wizualizację przed utworzeniem linku.');
  const token = enabled ? row.share_token || randomBytes(32).toString('base64url') : null;
  const { data, error } = await ctx.supabase.from('visualizations')
    .update({ share_token: token, shared_at: enabled ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error || !data?.length) fail(error?.message || 'Nie masz uprawnień do zmiany tej wizualizacji.', 403);
  return { ok: true, shareUrl: token ? `${origin.replace(/\/+$/, '')}/wizualizacja/${token}` : null };
}

/**
 * Kopia wizualizacji (ta sama sala, rzut i scena, bez plików i linku), przypisana do kopiującego i prywatna. `name` — nazwa
 * kopii (domyślnie „… (kopia)”); `offerId` — kopia przypięta do tej oferty („Zacznij od tej” przy nowej wizualizacji
 * z oferty). Bez `offerId` powiązania (oferta, event, zapytanie) zostają tylko w kopii własnej wizualizacji — kopia cudzej,
 * np. publicznej, startuje bez powiązań; `keepLinks: false` — bez powiązań także z własnej (nowa wizualizacja z gotowej).
 */
export async function duplicateVisualization(ctx: NativeContext, body: Row) {
  const row = await readRow(ctx, checkId(body.id));
  const r = await rights(ctx);
  if (!r.edit) fail('Nie masz uprawnień do tworzenia wizualizacji.', 403);
  const name = body.name !== undefined && body.name !== null && String(body.name).trim()
    ? cleanName(body.name) : `${row.name} (kopia)`.slice(0, 200);
  const links = optionalId(body.offerId, 'oferta')
    ? await linkIds(ctx, { offerId: body.offerId })
    : ownerOf(row) === ctx.employee.id && body.keepLinks !== false
      ? { offer_id: row.offer_id ?? null, event_id: row.event_id ?? null, inquiry_id: row.inquiry_id ?? null }
      : { offer_id: null, event_id: null, inquiry_id: null };
  const scene = sceneOf(row);
  const { data, error } = await ctx.supabase.from('visualizations').insert({
    name, plan_id: row.plan_id, location_id: row.location_id, parts: row.parts || [], scene, ...links,
  }).select('id').single();
  if (error) fail(error.message || 'Nie udało się skopiować wizualizacji.');
  const copyId = (data as Row).id as string;
  // Grafiki i wideo na ekranach: kopia plików w folderze nowej wizualizacji (ścieżki w scenie bez id zostają te same).
  const bucket = ctx.supabase.storage.from(VISUALIZATION_BUCKET);
  const sources = sceneSources(scene);
  for (const path of Array.from(new Set([...sceneGraphics(scene), ...sceneVideos(scene), ...sources.graphics, ...sources.videos]))) {
    const { error: copyError } = await bucket.copy(`${row.id}/${path}`, `${copyId}/${path}`);
    if (copyError) console.error('[visualizations] copy graphic', copyError.message);
  }
  return { ok: true, id: copyId };
}

// MARK: Przypisanie do pracownika (u393)

/** Pracownicy, którym można przypisać wizualizację (aktywni, mogą tworzyć wizualizacje). */
export async function visualizationOwners(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.rpc('visualization_owner_candidates');
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') fail(OWNERS_MISSING, 503, { unavailable: true });
    throw error;
  }
  return {
    owners: ((data || []) as Row[]).map((row) => ({ id: row.id as string, name: personName(row) || 'Pracownik' })),
  };
}

/** Przypisanie wizualizacji pracownikowi: przypisany pracownik (przekazanie) albo zarządzanie. */
export async function assignVisualization(ctx: NativeContext, body: Row) {
  const id = checkId(body.id);
  const ownerId = checkId(body.ownerId, 'osoba');
  const { error } = await ctx.supabase.rpc('visualization_assign', { p_id: id, p_owner: ownerId });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') fail(OWNERS_MISSING, 503, { unavailable: true });
    if (error.code === '42501') fail(error.message || 'Nie masz uprawnień do zmiany przypisania.', 403);
    if (error.code === 'P0002') fail(error.message || 'Nie znaleziono wizualizacji.', 404);
    fail(error.message || 'Nie udało się przypisać wizualizacji.');
  }
  return { ok: true };
}

// MARK: Biblioteka grup

const BLOCK_FIELDS = 'id,name,items,group_names,summary,created_at,created_by,employees:created_by(name,surname)';
const missingTable = (error: { code?: string } | null) => error?.code === 'PGRST205' || error?.code === '42P01';
const BLOCKS_MISSING = 'Biblioteka grup nie jest jeszcze włączona w bazie — uruchom migrację 20261212220000.';

/** Elementy grupy sprawdzone jak scena (rodzaje, liczby, grupy); `null` — zapis z błędem albo bez elementów. */
function blockOf(row: Row, r: { edit: boolean; manage: boolean }, ctx: NativeContext): SceneBlock | null {
  const check = checkVisualizationScene({
    format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items: row.items, groupNames: row.group_names,
  });
  if (!check.scene || !check.scene.items.length) return null;
  return {
    id: row.id, name: row.name, summary: row.summary ?? null, count: check.scene.items.length, items: check.scene.items,
    groupNames: check.scene.groupNames ?? {}, author: row.employees ? `${row.employees.name || ''} ${row.employees.surname || ''}`.trim() || null : null,
    createdAt: row.created_at ?? null, canEdit: canEditRow(r, row, ctx),
  };
}

const blockName = (value: unknown) => {
  const name = String(value ?? '').trim().slice(0, BLOCK_NAME_MAX);
  if (!name) fail('Podaj nazwę grupy.');
  return name;
};

/** Biblioteka grup: zapisane grupy (z elementami) i wpisy katalogu dla sprzętu w nich. */
export async function visualizationBlocks(ctx: NativeContext) {
  const r = await rights(ctx);
  if (!r.view) fail('Nie masz dostępu do wizualizacji.', 403);
  const { data, error } = await ctx.supabase.from('visualization_blocks').select(BLOCK_FIELDS).order('name').limit(300);
  if (error) {
    if (missingTable(error)) return { blocks: [], catalog: {}, canCreate: false, unavailable: true };
    throw error;
  }
  const blocks = ((data || []) as Row[]).map((row) => blockOf(row, r, ctx)).filter((b): b is SceneBlock => !!b);
  const ids = [...new Set(blocks.flatMap((b) => b.items.map((i) => i.equipmentId).filter((v): v is string => !!v)))];
  const { catalog } = await sceneCatalog(ctx.supabase, ids);
  return { blocks, catalog, canCreate: r.edit || r.manage, unavailable: false };
}

/** Nowa grupa w bibliotece: elementy w układzie grupy (sprawdzone jak scena), nazwa, opis z rodzajów elementów. */
export async function saveVisualizationBlock(ctx: NativeContext, body: Row) {
  const r = await rights(ctx);
  if (!r.edit && !r.manage) fail('Nie masz uprawnień do zapisu grup w bibliotece.', 403);
  const name = blockName(body.name);
  const check = checkVisualizationScene({
    format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items: body.items, groupNames: body.groupNames,
  });
  if (!check.scene) fail(check.error);
  // Grafiki i wideo na ekranach i próbki podłogi parkietu są plikami jednej wizualizacji, a adres DMX — jednego urządzenia (u408):
  // grupa w bibliotece bez nich (parkiet z próbką — bez nawierzchni).
  const items = check.scene!.items.map((item) => {
    const photo = item.params.floor_image !== undefined;
    const patched = itemDmx(item) !== null;
    // Własne gobo (u423) — obraz w magazynie tej wizualizacji; wzór gobo zostaje.
    const ownGobo = typeof item.params.gobo === 'string' && item.params.gobo.startsWith('grafika/');
    if (item.params.image === undefined && item.params.video === undefined && !photo && !patched && !ownGobo) return item;
    let params = { ...item.params };
    delete params.image;
    delete params.video;
    if (ownGobo) {
      delete params.gobo;
      delete params.gobo_angle;
      delete params.gobo_invert;
    }
    if (photo) params = withItemFloor(params, null);
    if (patched) params = withItemDmx(params, null);
    return { ...item, params };
  });
  if (!items.length) fail('Grupa nie ma elementów.');
  if (items.length > BLOCK_MAX_ITEMS) fail(`Grupa w bibliotece może mieć najwyżej ${BLOCK_MAX_ITEMS} elementów.`);
  const { data, error } = await ctx.supabase.from('visualization_blocks')
    .insert({ name, items, group_names: check.scene!.groupNames ?? {}, summary: blockSummary(items).slice(0, 300) })
    .select(BLOCK_FIELDS).single();
  if (error) {
    if (missingTable(error)) fail(BLOCKS_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się zapisać grupy.');
  }
  return { ok: true, block: blockOf(data as Row, r, ctx) };
}

/** Zmiana nazwy grupy w bibliotece (autor albo `manage`). */
export async function renameVisualizationBlock(ctx: NativeContext, body: Row) {
  const id = checkId(body.id, 'grupa');
  const name = blockName(body.name);
  const { data, error } = await ctx.supabase.from('visualization_blocks').update({ name }).eq('id', id).select('id');
  if (error) {
    if (missingTable(error)) fail(BLOCKS_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się zmienić nazwy grupy.');
  }
  if (!data?.length) fail('Nie masz uprawnień do zmiany tej grupy.', 403);
  return { ok: true };
}

/** Usunięcie grupy z biblioteki (autor albo `manage`); wizualizacje, w których ją wstawiono, się nie zmieniają. */
export async function deleteVisualizationBlock(ctx: NativeContext, body: Row) {
  const id = checkId(body.id, 'grupa');
  const { data, error } = await ctx.supabase.from('visualization_blocks').delete().eq('id', id).select('id');
  if (error) {
    if (missingTable(error)) fail(BLOCKS_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się usunąć grupy.');
  }
  if (!data?.length) fail('Nie masz uprawnień do usunięcia tej grupy.', 403);
  return { ok: true };
}

// MARK: Kompozycje dekoracji (migracja 20261212230000)

const DECOR_MISSING = 'Kompozycje dekoracji nie są jeszcze włączone w bazie — uruchom migrację 20261212230000.';
const COMPOSITION_FIELDS = 'id,name,kind,config,summary,created_at,created_by,employees:created_by(name,surname)';
const SHAPE_FIELDS = 'equipment_id,template,size_cm,diameter_cm,color,note';

const positiveCm = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Kształt sprzętu do kompozycji z wymiarami: wysokość podstawy z karty (albo z `size_cm`), długość pióra — najdłuższy wymiar karty. */
function decorShapeOf(row: Row, equipment: Row): DecorShape | null {
  if (!isDecorTemplate(row.template) || !equipment || equipment.deleted_at) return null;
  const dims = (equipment.dimensions_cm || {}) as Row;
  const own = positiveCm(row.size_cm);
  const card = row.template === 'feather'
    ? Math.max(0, ...['width', 'height', 'length'].map((k) => positiveCm(dims[k]) ?? 0)) || null
    : positiveCm(dims.height);
  const size = own ?? card;
  const info = decorTemplateInfo(row.template);
  const height = row.template === 'feather' || !size ? null : Math.round(size * 10) / 1000;
  const diameterCm = positiveCm(row.diameter_cm);
  return {
    equipmentId: equipment.id, name: String(equipment.name || 'Sprzęt').trim(), template: row.template,
    height,
    diameter: row.template === 'feather' ? null
      : diameterCm ? Math.round(diameterCm * 10) / 1000 : height ? Math.round((info.refDiameter / info.refHeight) * height * 1000) / 1000 : null,
    length: row.template === 'feather' && size ? Math.round(size * 10) / 1000 : null,
    color: typeof row.color === 'string' && /^#[0-9a-f]{6}$/i.test(row.color) ? row.color.toLowerCase() : row.template === 'feather' ? '#f6f3ec' : null,
    owned: typeof equipment.total_quantity === 'number' ? equipment.total_quantity : null,
    ownSize: own ? Math.round(own * 10) / 1000 : null,
    note: row.note ?? null,
  };
}

function compositionOf(row: Row, r: { edit: boolean; manage: boolean }, ctx: NativeContext): DecorComposition | null {
  const check = checkDecorConfig(row.config);
  if (!check.config) return null;
  return {
    id: row.id, name: row.name, config: check.config, summary: row.summary ?? decorSummary(check.config),
    author: row.employees ? `${row.employees.name || ''} ${row.employees.surname || ''}`.trim() || null : null,
    createdAt: row.created_at ?? null, canEdit: canEditRow(r, row, ctx),
  };
}

async function canManageDecorShapes(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.rpc('equipment_visual_can_manage');
  return !error && data === true;
}

/**
 * Kompozycje dekoracji: kształty sprzętu (wazony, świeczniki, pióra z wymiarami z kart), biblioteka kompozycji i wpisy
 * katalogu dla tego sprzętu (nazwy i sztuki w magazynie do zapotrzebowania w edytorze).
 */
export async function visualizationDecor(ctx: NativeContext) {
  const r = await rights(ctx);
  if (!r.view) fail('Nie masz dostępu do wizualizacji.', 403);
  const s = ctx.supabase;
  const [shapes, compositions, manage] = await Promise.all([
    s.from('decor_shapes').select(`${SHAPE_FIELDS}, equipment_items:equipment_id(${EQUIPMENT_FIELDS})`),
    s.from('decor_compositions').select(COMPOSITION_FIELDS).order('name').limit(300),
    canManageDecorShapes(ctx),
  ]);
  if (shapes.error || compositions.error) {
    if (missingTable(shapes.error) || missingTable(compositions.error)) {
      return { shapes: [], compositions: [], catalog: {}, canCreate: false, canManageShapes: false, unavailable: true };
    }
    throw shapes.error || compositions.error;
  }
  const list = ((shapes.data || []) as Row[]).map((row) => decorShapeOf(row, row.equipment_items as Row)).filter((x): x is DecorShape => !!x)
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const library = ((compositions.data || []) as Row[]).map((row) => compositionOf(row, r, ctx)).filter((x): x is DecorComposition => !!x);
  const ids = [...new Set([...list.map((x) => x.equipmentId), ...library.flatMap((c) => decorBom(c.config).map((l) => l.equipmentId))])];
  const { catalog } = await sceneCatalog(ctx.supabase, ids);
  return { shapes: list, compositions: library, catalog, canCreate: r.edit || r.manage, canManageShapes: manage, unavailable: false };
}

const compositionName = (value: unknown) => {
  const name = String(value ?? '').trim().slice(0, DECOR_NAME_MAX);
  if (!name) fail('Podaj nazwę kompozycji.');
  return name;
};

/** Nowa kompozycja w bibliotece albo zmiana istniejącej (`id`; autor albo `manage`). */
export async function saveDecorComposition(ctx: NativeContext, body: Row) {
  const r = await rights(ctx);
  if (!r.edit && !r.manage) fail('Nie masz uprawnień do zapisu kompozycji.', 403);
  const name = compositionName(body.name);
  const check = checkDecorConfig(body.config);
  if (!check.config) fail(check.error);
  const config = check.config as DecorConfig;
  const fields = { name, kind: 'table', config, summary: decorSummary(config).slice(0, 300) };
  const id = optionalId(body.id, 'kompozycja');
  const query = id
    ? ctx.supabase.from('decor_compositions').update(fields).eq('id', id).select(COMPOSITION_FIELDS)
    : ctx.supabase.from('decor_compositions').insert(fields).select(COMPOSITION_FIELDS);
  const { data, error } = await query;
  if (error) {
    if (missingTable(error)) fail(DECOR_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się zapisać kompozycji.');
  }
  if (!data?.length) fail('Nie masz uprawnień do zmiany tej kompozycji.', 403);
  return { ok: true, composition: compositionOf((data as Row[])[0], r, ctx) };
}

/** Usunięcie kompozycji z biblioteki (autor albo `manage`); wizualizacje mają własną kopię i się nie zmieniają. */
export async function deleteDecorComposition(ctx: NativeContext, body: Row) {
  const id = checkId(body.id, 'kompozycja');
  const { data, error } = await ctx.supabase.from('decor_compositions').delete().eq('id', id).select('id');
  if (error) {
    if (missingTable(error)) fail(DECOR_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się usunąć kompozycji.');
  }
  if (!data?.length) fail('Nie masz uprawnień do usunięcia tej kompozycji.', 403);
  return { ok: true };
}

/**
 * Kształt sprzętu do kompozycji (administrator albo „Magazyn — zarządzanie”, jak katalog wizualizatora): szablon, własna
 * wysokość / długość pióra (gdy karta ma inną), największa średnica, kolor piór, notatka.
 */
export async function saveDecorShape(ctx: NativeContext, body: Row) {
  const equipmentId = checkId(body.equipmentId, 'sprzęt');
  if (!isDecorTemplate(body.template)) fail('Wybierz kształt sprzętu.');
  const cm = (value: unknown, label: string, min: number, max: number) => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) fail(`${label} od ${min} do ${max} cm.`);
    return Math.round(n * 10) / 10;
  };
  const feather = body.template === 'feather';
  const size = feather
    ? cm(body.sizeCm, 'Długość pióra', DECOR_LIMITS.featherLength.min * 100, DECOR_LIMITS.featherLength.max * 100)
    : cm(body.sizeCm, 'Wysokość', DECOR_LIMITS.baseHeight.min * 100, DECOR_LIMITS.baseHeight.max * 100);
  const diameter = feather ? null : cm(body.diameterCm, 'Największa średnica', DECOR_LIMITS.baseDiameter.min * 100, DECOR_LIMITS.baseDiameter.max * 100);
  const color = feather ? (typeof body.color === 'string' && /^#[0-9a-f]{6}$/i.test(body.color) ? body.color.toLowerCase() : DECOR_FEATHER_COLORS[0].value) : null;
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 300) : null;
  const { data, error } = await ctx.supabase.from('decor_shapes')
    .upsert({ equipment_id: equipmentId, template: body.template, size_cm: size, diameter_cm: diameter, color, note }, { onConflict: 'equipment_id' })
    .select('equipment_id');
  if (error) {
    if (missingTable(error)) fail(DECOR_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się zapisać kształtu sprzętu.');
  }
  if (!data?.length) fail('Nie masz uprawnień do zmiany kształtów sprzętu.', 403);
  return { ok: true };
}

/** Usunięcie kształtu sprzętu (kompozycje w bibliotece i wizualizacjach mają własne kopie wymiarów). */
export async function deleteDecorShape(ctx: NativeContext, body: Row) {
  const equipmentId = checkId(body.equipmentId, 'sprzęt');
  const { data, error } = await ctx.supabase.from('decor_shapes').delete().eq('equipment_id', equipmentId).select('equipment_id');
  if (error) {
    if (missingTable(error)) fail(DECOR_MISSING, 503, { unavailable: true });
    fail(error.message || 'Nie udało się usunąć kształtu sprzętu.');
  }
  if (!data?.length) fail('Nie masz uprawnień do zmiany kształtów sprzętu.', 403);
  return { ok: true };
}

export const newSceneItemId = () => randomUUID().replace(/-/g, '').slice(0, 16);
