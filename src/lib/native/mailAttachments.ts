import 'server-only';
import type { NativeContext } from './auth';
import { eventsAccess } from './events';
import { FinderError, finderEvents, finderList } from './finderFiles';
import { DriveError, driveDownload, driveList, driveRoot } from '@/lib/drive/drive.server';
import { MATERIALS_BUCKET, MaterialsError, materialCompanies, materialsList } from '@/lib/materials/materials.server';
import type { DriveSection } from '@/lib/drive/driveShared';
import type {
  MailAttachmentFile,
  MailAttachmentFolder,
  MailAttachmentLink,
  MailAttachmentListing,
} from '@/lib/CRM/messages/mailAttachments';

/*
 * Załączniki okien wysyłki (CRM i Mac, `src/lib/CRM/messages/mailAttachments.ts`): okno „Dodaj z Dysku” — jedno drzewo dla
 * działów Dysku, do których pracownik ma dostęp (Eventy: rok → event → foldery z zakładki Pliki; Materiały: marka → foldery;
 * Oferty, Kalkulacje, Umowy, Magazyn, Pracownicy i Finanse — jak Dysk), skrót „Pliki tego eventu” w oknie wysyłki eventu, oferty
 * albo kalkulacji eventu, podpisany adres pobrania wybranego pliku (przeglądarka i Mac pobierają treść i dołączają ją jak plik
 * z komputera). Załączniki wysyłane przez serwer sprawdza `mailRelayAttachments` (`src/lib/CRM/messages/mailAttachments.ts`).
 * Token pracownika — RLS i zasady Dysku, Materiałów i plików eventów jak w CRM.
 *
 * Identyfikatory folderów: `` (Dysk), `events`, `events:<rok|none>`, `event:<event>[:<folder>]`, `materials`,
 * `material:<marka>[:<folder>]`, `drive:<węzeł Dysku>`; plików: `event-file:<id>`, `material:<id>`, `drive:<plik Dysku>`.
 */

type Row = Record<string, any>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_DATE = 'Bez daty';
const ROOT = { id: '', name: 'Dysk' };
/** Działy Dysku z plikami do wysłania (Programy — instalatory aplikacji — nie). */
const DRIVE_PICK_SECTIONS: DriveSection[] = ['offers', 'calculations', 'contracts', 'warehouse', 'employees', 'finance'];

export class MailAttachmentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function fail(message: string, status = 400): never {
  throw new MailAttachmentError(message, status);
}

/** Błąd Dysku, Materiałów albo plików eventów — z komunikatem i statusem dla okna. */
export function mailAttachmentFailure(error: unknown): { message: string; status: number } {
  if (error instanceof MailAttachmentError || error instanceof DriveError || error instanceof MaterialsError || error instanceof FinderError) {
    return { message: error.message, status: error.status };
  }
  return { message: 'Nie udało się otworzyć plików.', status: 500 };
}

const text = (value: unknown) => (value == null ? '' : String(value));
const day = (value: unknown) => text(value).slice(0, 10);
const eventFolderName = (event: { date: string | null; name: string }) => `${event.date || NO_DATE} ${event.name}`.trim();

function listing(node: string, title: string, path: Array<{ id: string; name: string }>, folders: MailAttachmentFolder[],
  files: MailAttachmentFile[], note: string | null = null): MailAttachmentListing {
  return { node, title, path, folders, files, note };
}

// MARK: Eventy

async function eventsYears(ctx: NativeContext): Promise<MailAttachmentListing> {
  const { events } = await finderEvents(ctx);
  const counts = new Map<string, number>();
  for (const event of events) {
    const year = event.date ? event.date.slice(0, 4) : NO_DATE;
    counts.set(year, (counts.get(year) || 0) + 1);
  }
  const years = Array.from(counts.keys()).sort((a, b) => (a === NO_DATE ? 1 : b === NO_DATE ? -1 : b.localeCompare(a)));
  return listing('events', 'Eventy', [ROOT], years.map((year) => ({
    id: `events:${year === NO_DATE ? 'none' : year}`, name: year, detail: `${counts.get(year)} ev.`,
  })), []);
}

async function eventsOfYear(ctx: NativeContext, year: string): Promise<MailAttachmentListing> {
  if (year !== 'none' && !/^\d{4}$/.test(year)) fail('Nieprawidłowy folder.');
  const { events } = await finderEvents(ctx);
  const label = year === 'none' ? NO_DATE : year;
  const rows = events
    .filter((event) => (year === 'none' ? !event.date : event.date?.startsWith(year)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name, 'pl'));
  return listing(`events:${year}`, label, [ROOT, { id: 'events', name: 'Eventy' }],
    rows.map((event) => ({ id: `event:${event.id}`, name: eventFolderName(event) })), []);
}

async function eventFolder(ctx: NativeContext, eventId: string, folderId: string | null): Promise<MailAttachmentListing> {
  if (!UUID.test(eventId) || (folderId !== null && !UUID.test(folderId))) fail('Nieprawidłowy folder.');
  const { event, folders, files } = await finderList(ctx, eventId);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  if (folderId && !byId.has(folderId)) fail('Nie znaleziono folderu.', 404);
  const year = event.date ? event.date.slice(0, 4) : 'none';
  const path = [ROOT, { id: 'events', name: 'Eventy' }, { id: `events:${year}`, name: event.date ? year : NO_DATE }];
  const chain: Array<{ id: string; name: string }> = [];
  for (let current = folderId ? byId.get(folderId) : undefined; current; current = current.parentId ? byId.get(current.parentId) : undefined) {
    chain.unshift({ id: `event:${eventId}:${current.id}`, name: current.name });
    if (chain.length > 50) break;
  }
  const eventNode = { id: `event:${eventId}`, name: eventFolderName(event) };
  const node = folderId ? `event:${eventId}:${folderId}` : eventNode.id;
  const here = folderId ? chain[chain.length - 1] : eventNode;
  return listing(
    node,
    here.name,
    folderId ? [...path, eventNode, ...chain.slice(0, -1)] : path,
    folders.filter((folder) => (folder.parentId ?? null) === folderId)
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
      .map((folder) => ({ id: `event:${eventId}:${folder.id}`, name: folder.name, detail: folder.formal ? 'Formalne' : null })),
    files.filter((file) => (file.parentId ?? null) === folderId)
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
      .map((file) => ({ id: `event-file:${file.id}`, name: file.name, size: file.size || null, mime: file.mime || 'application/octet-stream' })),
  );
}

// MARK: Materiały

async function materialsRoot(ctx: NativeContext): Promise<MailAttachmentListing> {
  const companies = await materialCompanies(ctx);
  return listing('materials', 'Materiały', [ROOT], companies.map((company) => ({ id: `material:${company.id}`, name: company.name })), []);
}

async function materialFolder(ctx: NativeContext, companyId: string, folderId: string | null): Promise<MailAttachmentListing> {
  if (!UUID.test(companyId) || (folderId !== null && !UUID.test(folderId))) fail('Nieprawidłowy folder.');
  const params = new URLSearchParams({ company: companyId, sort: 'name', limit: '500' });
  if (folderId) params.set('folder', folderId);
  const [companies, list] = await Promise.all([materialCompanies(ctx), materialsList(ctx, params)]);
  const company = companies.find((entry) => entry.id === companyId);
  const companyNode = { id: `material:${companyId}`, name: company?.name || 'Marka' };
  const trail = ((list.path || []) as Row[]).map((folder) => ({ id: `material:${companyId}:${folder.id}`, name: text(folder.name) || 'Folder' }));
  const here = folderId ? trail[trail.length - 1] || { id: `material:${companyId}:${folderId}`, name: text(list.folder?.name) || 'Folder' } : companyNode;
  const total = Number(list.total || 0);
  return listing(
    folderId ? `material:${companyId}:${folderId}` : companyNode.id,
    here.name,
    [ROOT, { id: 'materials', name: 'Materiały' }, ...(folderId ? [companyNode, ...trail.filter((entry) => entry.id !== here.id)] : [])],
    ((list.folders || []) as Row[]).map((folder) => ({ id: `material:${companyId}:${folder.id}`, name: text(folder.name) || 'Folder' })),
    ((list.files || []) as Row[]).map((file) => ({ id: `material:${file.id}`, name: text(file.name) || 'plik', size: Number(file.size) || null, mime: text(file.mime) || 'application/octet-stream' })),
    total > (list.files || []).length ? `Pokazano ${(list.files || []).length} z ${total} plików — pozostałe znajdziesz w Materiałach.` : null,
  );
}

// MARK: Dysk

async function driveFolder(ctx: NativeContext, nodeId: string): Promise<MailAttachmentListing> {
  const section = nodeId.split(':')[0] as DriveSection;
  if (!DRIVE_PICK_SECTIONS.includes(section)) fail('Nieprawidłowy folder.');
  const data = await driveList(ctx, nodeId);
  const path = (data.path || []).filter((folder) => folder.id !== data.node.id).map((folder) => ({ id: `drive:${folder.id}`, name: folder.name }));
  return listing(
    `drive:${data.node.id}`,
    data.node.name,
    [ROOT, ...path],
    data.folders.map((folder) => ({ id: `drive:${folder.id}`, name: folder.name, detail: folder.count ? `${folder.count}` : null })),
    data.files.filter((file) => file.type !== 'program')
      .map((file) => ({ id: `drive:${file.id}`, name: file.name, size: file.size, mime: file.mime || 'application/octet-stream', detail: file.detail || null })),
  );
}

async function rootListing(ctx: NativeContext, eventId: string | null): Promise<MailAttachmentListing> {
  const root = await driveRoot(ctx);
  const available = new Set(root.sections.filter((section) => section.available).map((section) => section.key));
  const folders: MailAttachmentFolder[] = [];
  if (eventId && UUID.test(eventId) && available.has('events')) {
    const { data } = await ctx.supabase.from('events').select('id,name,event_date').eq('id', eventId).maybeSingle();
    const row = data as Row | null;
    if (row) folders.push({ id: `event:${row.id}`, name: 'Pliki tego eventu', detail: eventFolderName({ date: day(row.event_date) || null, name: text(row.name).trim() || 'Event' }) });
  }
  for (const section of root.sections) {
    if (!section.available) continue;
    if (section.key === 'events') folders.push({ id: 'events', name: section.label, detail: section.description });
    else if (section.key === 'materials') folders.push({ id: 'materials', name: section.label, detail: section.description });
    else if (DRIVE_PICK_SECTIONS.includes(section.key)) folders.push({ id: `drive:${section.key}`, name: section.label, detail: section.description });
  }
  return listing('', 'Dysk', [], folders, []);
}

/** Zawartość folderu w oknie „Dodaj z Dysku” (`event` — event okna wysyłki: skrót „Pliki tego eventu” na początku). */
export async function mailAttachmentBrowse(ctx: NativeContext, nodeValue: unknown, eventValue?: unknown): Promise<MailAttachmentListing> {
  const node = text(nodeValue).trim();
  if (!node) return rootListing(ctx, text(eventValue).trim() || null);
  if (node === 'events' || node.startsWith('events:') || node.startsWith('event:')) {
    if (!eventsAccess(ctx).canView) fail('Nie masz dostępu do eventów.', 403);
    if (node === 'events') return eventsYears(ctx);
    if (node.startsWith('events:')) return eventsOfYear(ctx, node.slice('events:'.length));
    const [, eventId, folderId] = node.split(':');
    return eventFolder(ctx, eventId || '', folderId || null);
  }
  if (node === 'materials') return materialsRoot(ctx);
  if (node.startsWith('material:')) {
    const [, companyId, folderId] = node.split(':');
    return materialFolder(ctx, companyId || '', folderId || null);
  }
  if (node.startsWith('drive:')) return driveFolder(ctx, node.slice('drive:'.length));
  fail('Nieprawidłowy folder.');
}

// MARK: Pobranie

const absolute = (url: string) => /^https:\/\//i.test(url);

/** Podpisany adres wybranego pliku (bez plików z kosza): przeglądarka i Mac pobierają treść i dołączają ją do wiadomości. */
export async function mailAttachmentLink(ctx: NativeContext, idValue: unknown): Promise<MailAttachmentLink> {
  const id = text(idValue).trim();
  const s = ctx.supabase;
  if (id.startsWith('event-file:')) {
    const fileId = id.slice('event-file:'.length);
    if (!UUID.test(fileId)) fail('Nieprawidłowy plik.');
    if (!eventsAccess(ctx).canView) fail('Nie masz dostępu do eventów.', 403);
    const { data, error } = await s.from('event_files').select('id,name,original_name,file_path,file_size,mime_type').eq('id', fileId).maybeSingle();
    if (error) fail('Nie udało się odczytać pliku eventu.', 500);
    const row = data as Row | null;
    if (!row?.file_path) fail('Nie znaleziono pliku albo nie masz do niego dostępu.', 404);
    const name = text(row.name).trim() || text(row.original_name).trim() || 'plik';
    const { data: signed, error: signError } = await s.storage.from('event-files').createSignedUrl(text(row.file_path), 600);
    if (signError || !signed?.signedUrl) fail('Pliku nie ma już w magazynie.', 410);
    return { url: signed.signedUrl, name, mime: text(row.mime_type) || 'application/octet-stream', size: Number(row.file_size) || null };
  }
  if (id.startsWith('material:')) {
    const fileId = id.slice('material:'.length);
    if (!UUID.test(fileId)) fail('Nieprawidłowy plik.');
    const { data, error } = await s.from('material_files').select('id,name,storage_path,size_bytes,mime_type').eq('id', fileId).eq('status', 'ready').maybeSingle();
    if (error) fail('Nie udało się odczytać pliku z Materiałów.', 500);
    const row = data as Row | null;
    if (!row?.storage_path) fail('Nie znaleziono pliku albo nie masz do niego dostępu.', 404);
    const { data: signed, error: signError } = await s.storage.from(MATERIALS_BUCKET).createSignedUrl(text(row.storage_path), 600);
    if (signError || !signed?.signedUrl) fail('Pliku nie ma już w magazynie.', 410);
    return { url: signed.signedUrl, name: text(row.name) || 'plik', mime: text(row.mime_type) || 'application/octet-stream', size: Number(row.size_bytes) || null };
  }
  if (id.startsWith('drive:')) {
    const driveId = id.slice('drive:'.length);
    if (driveId.startsWith('program:')) fail('Instalatorów aplikacji nie dołącza się do wiadomości.');
    const result = await driveDownload(ctx, driveId, 'download');
    if (!absolute(result.url)) fail('Tego pliku nie można dołączyć — pobierz go z Dysku i dodaj z komputera.');
    return { url: result.url, name: result.name, mime: result.mime || 'application/octet-stream', size: result.size };
  }
  fail('Nieprawidłowy plik.');
}
