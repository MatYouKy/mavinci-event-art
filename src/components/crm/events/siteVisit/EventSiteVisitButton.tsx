'use client';

/*
 * Wizja lokalna (u575): przycisk w szczegółach wydarzenia → okno z zapisanymi wizjami i formularzem: data, kto był,
 * kluczowe informacje, prąd, wjazd i rozładunek, godziny montażu, wymiary, problemy (informacja / uwaga / blokuje)
 * i zdjęcia. Opcjonalne — wydarzenie nie wymaga wizji. Opis: docs/event-site-visit.md.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, ClipboardList, ImagePlus, Loader2, Pencil, Plus, Ruler, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import { systemLabel } from '@/lib/ui/systemLabels';
import EventStepDialog from '@/components/crm/events/steps/EventStepDialog';
import {
  SITE_VISIT_PHOTO_BUCKET, SITE_VISIT_PHOTO_LIMIT, SITE_VISIT_PHOTO_MAX_BYTES, SITE_VISIT_SEVERITIES,
  canEditSiteVisit, deleteSiteVisit, emptySiteVisit, fetchSiteVisits, newSiteVisitProblem, openBlockers, saveSiteVisit,
  siteVisitDraft, siteVisitPhotoPath, siteVisitPhotoUrl, type EventSiteVisit, type SiteVisitDraft, type SiteVisitSeverity,
} from '@/lib/events/siteVisit/eventSiteVisit';

const field = 'w-full rounded-lg border border-white/10 bg-[#0f1117] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73]/50 focus:outline-none disabled:opacity-50';
const severityTone: Record<SiteVisitSeverity, string> = {
  info: 'bg-sky-500/10 text-sky-200',
  warning: 'bg-amber-500/10 text-amber-200',
  blocker: 'bg-red-500/15 text-red-200',
};
const errorText = (cause: unknown, fallback: string) => (cause as { message?: string })?.message || fallback;
const dateLabel = (value: string | null) => (value ? new Date(`${value}T12:00:00`).toLocaleDateString('pl-PL') : 'bez daty');

function TextBlock({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-[#e5e4e2]/45">{label}</p>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-[#e5e4e2]/85">{value}</p>
    </div>
  );
}

function VisitView({ visit, canEdit, onEdit, onDelete, busy }: { visit: EventSiteVisit; canEdit: boolean; onEdit: () => void; onDelete: () => void; busy: boolean }) {
  return (
    <article className="space-y-3 rounded-xl bg-white/[0.03] p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-[#e5e4e2]">Wizja lokalna — {dateLabel(visit.visit_date)}</p>
          {visit.attendees && <p className="text-xs text-[#e5e4e2]/55">Byli: {visit.attendees}</p>}
        </div>
        {canEdit && (
          <div className="flex gap-1">
            <button type="button" onClick={onEdit} disabled={busy} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[#d3bb73] hover:bg-white/5"><Pencil className="h-3.5 w-3.5" aria-hidden /> Edytuj</button>
            <button type="button" onClick={onDelete} disabled={busy} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-red-300/80 hover:bg-red-500/10"><Trash2 className="h-3.5 w-3.5" aria-hidden /> Usuń</button>
          </div>
        )}
      </header>
      {visit.problems.length > 0 && (
        <ul className="space-y-1">
          {visit.problems.map((problem) => (
            <li key={problem.id} className={`flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-sm ${problem.resolved ? 'bg-white/[0.03] text-[#e5e4e2]/50 line-through' : severityTone[problem.severity]}`}>
              {problem.resolved ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
              <span className="min-w-0 break-words"><span className="text-xs opacity-75">{systemLabel(problem.severity, 'siteVisitSeverity')}{problem.resolved ? ' · rozwiązane' : ''}: </span>{problem.text}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextBlock label="Kluczowe informacje" value={visit.key_info} />
        <TextBlock label="Prąd" value={visit.power} />
        <TextBlock label="Wjazd i rozładunek" value={visit.access} />
        <TextBlock label="Godziny montażu i demontażu" value={visit.setup_window} />
      </div>
      {visit.dimensions.length > 0 && (
        <div>
          <p className="text-xs uppercase tracking-wide text-[#e5e4e2]/45">Wymiary</p>
          <dl className="mt-1 grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-2">
            {visit.dimensions.map((item, index) => (
              <div key={index} className="flex justify-between gap-3"><dt className="text-[#e5e4e2]/60">{item.label}</dt><dd className="text-right text-[#e5e4e2]">{item.value}</dd></div>
            ))}
          </dl>
        </div>
      )}
      {visit.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {visit.photos.map((photo, index) => (
            <a key={photo.path} href={siteVisitPhotoUrl(supabase, photo.path)} target="_blank" rel="noopener noreferrer" className="group w-24" aria-label={`Zdjęcie ${index + 1}${photo.caption ? `: ${photo.caption}` : ''}`}>
              <img src={siteVisitPhotoUrl(supabase, photo.path)} alt="" loading="lazy" className="h-20 w-24 rounded-lg bg-black/20 object-cover transition-opacity group-hover:opacity-85" />
              {photo.caption && <span className="mt-0.5 block truncate text-[11px] text-[#e5e4e2]/55">{photo.caption}</span>}
            </a>
          ))}
        </div>
      )}
    </article>
  );
}

function VisitForm({ eventId, initial, busy, setBusy, onSaved, onCancel }: {
  eventId: string; initial: SiteVisitDraft; busy: boolean; setBusy: (v: boolean) => void; onSaved: (visit: EventSiteVisit) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState<SiteVisitDraft>(initial);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Folder zdjęć: id wizji albo tymczasowy dla nowej (ścieżka i tak musi być w folderze wydarzenia).
  const folder = useRef(initial.id ?? `nowa-${Date.now().toString(36)}`);
  const uploadedNow = useRef<string[]>([]);
  const set = <K extends keyof SiteVisitDraft>(key: K, value: SiteVisitDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const working = busy || uploading;

  const addPhotos = async (files: FileList | null) => {
    const images = Array.from(files || []).filter((file) => file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name));
    if (!images.length) return;
    const room = SITE_VISIT_PHOTO_LIMIT - draft.photos.length;
    if (room <= 0) { setError(`Najwyżej ${SITE_VISIT_PHOTO_LIMIT} zdjęć w jednej wizji.`); return; }
    const tooBig = images.find((file) => file.size > SITE_VISIT_PHOTO_MAX_BYTES);
    if (tooBig) { setError(`Zdjęcie „${tooBig.name}” ma więcej niż 15 MB.`); return; }
    setUploading(true); setError('');
    const added: { path: string; caption: string | null }[] = [];
    try {
      for (const file of images.slice(0, room)) {
        const path = siteVisitPhotoPath(eventId, folder.current, file.name);
        const { error: uploadError } = await supabase.storage.from(SITE_VISIT_PHOTO_BUCKET).upload(path, file, { contentType: file.type || 'image/jpeg', cacheControl: '3600', upsert: false });
        if (uploadError) throw uploadError;
        added.push({ path, caption: null });
        uploadedNow.current.push(path);
      }
    } catch (cause) {
      setError(errorText(cause, 'Nie udało się wysłać zdjęcia.'));
    } finally {
      if (added.length) setDraft((current) => ({ ...current, photos: [...current.photos, ...added] }));
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removePhoto = async (path: string) => {
    set('photos', draft.photos.filter((photo) => photo.path !== path));
    // Zdjęcie wysłane w tym oknie usuwamy od razu; zapisane wcześniej — po zapisie wizji.
    if (uploadedNow.current.includes(path)) {
      uploadedNow.current = uploadedNow.current.filter((item) => item !== path);
      await supabase.storage.from(SITE_VISIT_PHOTO_BUCKET).remove([path]);
    }
  };

  const cancel = async () => {
    if (uploadedNow.current.length) await supabase.storage.from(SITE_VISIT_PHOTO_BUCKET).remove(uploadedNow.current);
    onCancel();
  };

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const saved = await saveSiteVisit(supabase, eventId, draft);
      const removed = initial.photos.map((photo) => photo.path).filter((path) => !draft.photos.some((photo) => photo.path === path));
      if (removed.length) await supabase.storage.from(SITE_VISIT_PHOTO_BUCKET).remove(removed);
      uploadedNow.current = [];
      onSaved(saved);
    } catch (cause) {
      setError(errorText(cause, 'Nie udało się zapisać wizji lokalnej.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-[#e5e4e2]/70">Data wizji
          <input type="date" value={draft.visit_date ?? ''} onChange={(e) => set('visit_date', e.target.value || null)} disabled={working} className={`${field} mt-1`} data-autofocus />
        </label>
        <label className="block text-sm text-[#e5e4e2]/70">Kto był (nasi, obiekt, klient)
          <input value={draft.attendees ?? ''} onChange={(e) => set('attendees', e.target.value)} disabled={working} maxLength={500} className={`${field} mt-1`} />
        </label>
      </div>
      <label className="block text-sm text-[#e5e4e2]/70">Kluczowe informacje
        <textarea value={draft.key_info ?? ''} onChange={(e) => set('key_info', e.target.value)} disabled={working} rows={3} maxLength={5000} placeholder="Ustalenia z obiektem i klientem, układ sali, ograniczenia" className={`${field} mt-1`} />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm text-[#e5e4e2]/70">Prąd
          <textarea value={draft.power ?? ''} onChange={(e) => set('power', e.target.value)} disabled={working} rows={3} maxLength={2000} placeholder="Przyłącza (np. 32 A), gniazda, odległość" className={`${field} mt-1`} />
        </label>
        <label className="block text-sm text-[#e5e4e2]/70">Wjazd i rozładunek
          <textarea value={draft.access ?? ''} onChange={(e) => set('access', e.target.value)} disabled={working} rows={3} maxLength={2000} placeholder="Wjazd, rampa, winda, schody, parking" className={`${field} mt-1`} />
        </label>
        <label className="block text-sm text-[#e5e4e2]/70">Godziny montażu i demontażu
          <textarea value={draft.setup_window ?? ''} onChange={(e) => set('setup_window', e.target.value)} disabled={working} rows={3} maxLength={1000} placeholder="Od kiedy montaż, do kiedy demontaż" className={`${field} mt-1`} />
        </label>
      </div>

      <fieldset>
        <legend className="mb-1 flex items-center gap-1.5 text-sm text-[#e5e4e2]/70"><Ruler className="h-4 w-4 text-[#d3bb73]" aria-hidden /> Wymiary</legend>
        <div className="space-y-1.5">
          {draft.dimensions.map((item, index) => (
            <div key={index} className="flex gap-2">
              <input value={item.label} onChange={(e) => set('dimensions', draft.dimensions.map((d, i) => (i === index ? { ...d, label: e.target.value } : d)))} disabled={working} maxLength={120} placeholder="Co (np. scena)" aria-label="Co mierzymy" className={field} />
              <input value={item.value} onChange={(e) => set('dimensions', draft.dimensions.map((d, i) => (i === index ? { ...d, value: e.target.value } : d)))} disabled={working} maxLength={120} placeholder="Wymiar (np. 6 × 4 m)" aria-label="Wymiar" className={field} />
              <button type="button" onClick={() => set('dimensions', draft.dimensions.filter((_, i) => i !== index))} disabled={working} aria-label="Usuń wymiar" className="rounded-md px-2 text-[#e5e4e2]/50 hover:bg-white/5"><X className="h-4 w-4" aria-hidden /></button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => set('dimensions', [...draft.dimensions, { label: '', value: '' }])} disabled={working} className="mt-1.5 inline-flex items-center gap-1 text-xs text-[#d3bb73] hover:text-[#d3bb73]/80"><Plus className="h-3.5 w-3.5" aria-hidden /> Dodaj wymiar</button>
      </fieldset>

      <fieldset>
        <legend className="mb-1 flex items-center gap-1.5 text-sm text-[#e5e4e2]/70"><AlertTriangle className="h-4 w-4 text-[#d3bb73]" aria-hidden /> Problemy</legend>
        <div className="space-y-1.5">
          {draft.problems.map((problem, index) => (
            <div key={problem.id} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <select value={problem.severity} onChange={(e) => set('problems', draft.problems.map((p, i) => (i === index ? { ...p, severity: e.target.value as SiteVisitSeverity } : p)))} disabled={working} aria-label="Waga problemu" className={`${field} sm:w-48`}>
                {SITE_VISIT_SEVERITIES.map((value) => <option key={value} value={value}>{systemLabel(value, 'siteVisitSeverity')}</option>)}
              </select>
              <input value={problem.text} onChange={(e) => set('problems', draft.problems.map((p, i) => (i === index ? { ...p, text: e.target.value } : p)))} disabled={working} maxLength={500} placeholder="Opis problemu" aria-label="Opis problemu" className={field} />
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-[#e5e4e2]/60">
                <input type="checkbox" checked={problem.resolved} onChange={(e) => set('problems', draft.problems.map((p, i) => (i === index ? { ...p, resolved: e.target.checked } : p)))} disabled={working} className="accent-[#d3bb73]" /> rozwiązane
              </label>
              <button type="button" onClick={() => set('problems', draft.problems.filter((_, i) => i !== index))} disabled={working} aria-label="Usuń problem" className="rounded-md px-2 text-[#e5e4e2]/50 hover:bg-white/5"><X className="h-4 w-4" aria-hidden /></button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => set('problems', [...draft.problems, newSiteVisitProblem()])} disabled={working} className="mt-1.5 inline-flex items-center gap-1 text-xs text-[#d3bb73] hover:text-[#d3bb73]/80"><Plus className="h-3.5 w-3.5" aria-hidden /> Dodaj problem</button>
        <p className="mt-1 text-xs text-[#e5e4e2]/40">Problem „Blokuje realizację” wysyła powiadomienie do sprzedawcy i kierownika realizacji.</p>
      </fieldset>

      <fieldset>
        <legend className="mb-1 flex items-center gap-1.5 text-sm text-[#e5e4e2]/70"><Camera className="h-4 w-4 text-[#d3bb73]" aria-hidden /> Zdjęcia ({draft.photos.length}/{SITE_VISIT_PHOTO_LIMIT})</legend>
        <div className="flex flex-wrap gap-2">
          {draft.photos.map((photo, index) => (
            <div key={photo.path} className="w-28 space-y-1">
              <div className="relative">
                <img src={siteVisitPhotoUrl(supabase, photo.path)} alt="" className="h-20 w-28 rounded-lg bg-black/20 object-cover" />
                <button type="button" onClick={() => void removePhoto(photo.path)} disabled={working} aria-label={`Usuń zdjęcie ${index + 1}`} className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80"><X className="h-3 w-3" aria-hidden /></button>
              </div>
              <input value={photo.caption ?? ''} onChange={(e) => set('photos', draft.photos.map((p) => (p.path === photo.path ? { ...p, caption: e.target.value || null } : p)))} disabled={working} maxLength={200} placeholder="Podpis" aria-label={`Podpis zdjęcia ${index + 1}`} className="w-full rounded-md border border-white/10 bg-[#0f1117] px-2 py-1 text-xs text-[#e5e4e2] focus:outline-none" />
            </div>
          ))}
          <button type="button" onClick={() => fileRef.current?.click()} disabled={working || draft.photos.length >= SITE_VISIT_PHOTO_LIMIT}
            className="flex h-20 w-28 flex-col items-center justify-center gap-1 rounded-lg bg-white/[0.04] text-xs text-[#e5e4e2]/70 hover:bg-white/[0.08] disabled:opacity-50">
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ImagePlus className="h-5 w-5" aria-hidden />}
            {uploading ? 'Wysyłanie…' : 'Dodaj zdjęcia'}
          </button>
          <input ref={fileRef} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
        </div>
      </fieldset>

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => void cancel()} disabled={working} className="rounded-lg px-4 py-2 text-sm text-[#e5e4e2]/70 hover:bg-white/5">Wróć</button>
        <button type="button" onClick={submit} disabled={working} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73]/15 px-4 py-2 text-sm font-medium text-[#d3bb73] hover:bg-[#d3bb73]/25 disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Zapisz wizję
        </button>
      </div>
    </div>
  );
}

export default function EventSiteVisitButton({ eventId }: { eventId: string }) {
  const { showSnackbar } = useSnackbar();
  const { employee } = useCurrentEmployee();
  const [visits, setVisits] = useState<EventSiteVisit[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SiteVisitDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [rows, editable] = await Promise.all([fetchSiteVisits(supabase, eventId), canEditSiteVisit(supabase, eventId)]);
      setVisits(rows);
      setCanEdit(editable);
      setError('');
    } catch (cause) {
      setVisits([]);
      setError(errorText(cause, 'Nie udało się wczytać wizji lokalnej.'));
    }
  }, [eventId]);

  useEffect(() => { void load(); }, [load]);

  // Bez wizji i bez prawa zapisu nie ma czego pokazać.
  if (visits === null || (!visits.length && !canEdit && !error)) return null;
  const blockers = openBlockers(visits);

  const remove = async (visit: EventSiteVisit) => {
    if (!window.confirm('Usunąć tę wizję lokalną razem ze zdjęciami? Tego nie można cofnąć.')) return;
    setBusy(true);
    try {
      await deleteSiteVisit(supabase, visit);
      setVisits((current) => (current || []).filter((item) => item.id !== visit.id));
      showSnackbar('Usunięto wizję lokalną.', 'success');
    } catch (cause) {
      showSnackbar(errorText(cause, 'Nie udało się usunąć wizji lokalnej.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => { setEditing(null); setOpen(true); }}
        className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2.5 py-1 text-xs text-[#d3bb73] transition-colors hover:bg-white/[0.08]">
        <ClipboardList className="h-3.5 w-3.5" aria-hidden />
        Wizja lokalna{visits.length ? ` (${visits.length})` : ''}
        {blockers.length > 0 && <span className="rounded bg-red-500/20 px-1.5 text-[10px] text-red-200" title="Otwarte problemy blokujące">{blockers.length} blok.</span>}
      </button>

      <EventStepDialog open={open} wide busy={busy} title={editing ? (editing.id ? 'Edytuj wizję lokalną' : 'Nowa wizja lokalna') : 'Wizja lokalna'}
        description={editing ? undefined : 'Ustalenia z obiektu: problemy, wymiary, zdjęcia i kluczowe informacje dla ekipy.'}
        onClose={() => { if (!busy) { setOpen(false); setEditing(null); } }}>
        {editing ? (
          <VisitForm eventId={eventId} initial={editing} busy={busy} setBusy={setBusy} onCancel={() => setEditing(null)}
            onSaved={(saved) => {
              setVisits((current) => [saved, ...(current || []).filter((item) => item.id !== saved.id)]);
              setEditing(null);
              showSnackbar('Zapisano wizję lokalną.', 'success');
            }} />
        ) : (
          <div className="space-y-3">
            {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
            {blockers.length > 0 && (
              <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">Otwarte problemy blokujące: {blockers.length}. Rozwiąż je przed realizacją albo ustal z klientem i obiektem.</p>
            )}
            {!visits.length && <p className="text-sm text-[#e5e4e2]/60">Brak zapisanej wizji lokalnej. Wizja jest opcjonalna — dodaj ją, gdy ktoś był na obiekcie.</p>}
            {visits.map((visit) => (
              <VisitView key={visit.id} visit={visit} canEdit={canEdit} busy={busy} onEdit={() => setEditing(siteVisitDraft(visit))} onDelete={() => void remove(visit)} />
            ))}
            {canEdit && (
              <button type="button" onClick={() => setEditing(emptySiteVisit(employee?.id ?? null))}
                className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73]/15 px-4 py-2 text-sm font-medium text-[#d3bb73] hover:bg-[#d3bb73]/25">
                <Plus className="h-4 w-4" aria-hidden /> Dodaj wizję lokalną
              </button>
            )}
          </div>
        )}
      </EventStepDialog>
    </>
  );
}
