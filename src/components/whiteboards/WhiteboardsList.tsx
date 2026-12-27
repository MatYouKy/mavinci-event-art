'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Loader2, Lock, PartyPopper, PenTool, Plus, Search, Trash2, Users, X } from 'lucide-react';
import type { WhiteboardSummary, WhiteboardVisibility } from '@/lib/whiteboards/whiteboardShared';
import { createWhiteboard, formatWhen, listWhiteboards, whiteboardGet, whiteboardPost, type WhiteboardLinks } from './whiteboardApi';

/**
 * Lista tablic (u562): wyszukiwanie, nowa tablica (zespołu albo prywatna, opcjonalnie przy spotkaniu/evencie), usuwanie
 * własnych. `?meetingId=` / `?eventId=` — tylko tablice spotkania/eventu (link z karty spotkania).
 */
export default function WhiteboardsList() {
  const router = useRouter();
  const params = useSearchParams();
  const [boards, setBoards] = useState<WhiteboardSummary[] | null>(null);
  // Tablice zakłada i usuwa administrator (u569); pozostali widzą tablice, do których ich dodano (podgląd).
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const filter: Record<string, string> = {};
      if (query.trim()) filter.q = query.trim();
      const meetingId = params.get('meetingId');
      const eventId = params.get('eventId');
      if (meetingId) filter.meetingId = meetingId;
      if (eventId) filter.eventId = eventId;
      const result = await listWhiteboards(filter);
      setBoards(result.boards);
      setCanCreate(result.canCreate !== false);
      setError('');
    } catch (cause) {
      setError((cause as Error).message);
    }
  }, [query, params]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  const archive = async (board: WhiteboardSummary) => {
    if (!window.confirm(`Usunąć tablicę „${board.title}”? Zniknie z list u wszystkich.`)) return;
    try {
      await whiteboardPost('archive', { id: board.id });
      setBoards((current) => (current || []).filter((item) => item.id !== board.id));
    } catch (cause) {
      window.alert((cause as Error).message);
    }
  };

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-light text-[#e5e4e2]"><PenTool className="h-6 w-6 text-[#d3bb73]" />Tablice</h1>
          <p className="mt-1 text-sm text-[#e5e4e2]/60">Rysowanie, karteczki i schematy na spotkaniach — na żywo w CRM, na Macu i na tablecie.</p>
        </div>
        <div className="flex items-center gap-2">
          {canCreate && <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] hover:bg-[#d3bb73]/90">
            <Plus className="h-4 w-4" />Nowa tablica
          </button>}
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#e5e4e2]/40" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Szukaj tablicy…"
          className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-2 pl-9 pr-3 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none" />
      </div>
      {(params.get('meetingId') || params.get('eventId')) && (
        <Link href="/crm/whiteboards" className="inline-flex items-center gap-1 text-sm text-[#d3bb73]"><X className="h-4 w-4" />Pokaż wszystkie tablice</Link>
      )}

      {error && <p className="text-sm text-red-300">{error}</p>}
      {!boards && !error && <p className="flex items-center gap-2 text-sm text-[#e5e4e2]/60"><Loader2 className="h-4 w-4 animate-spin" />Ładowanie…</p>}
      {boards && !boards.length && (
        <div className="rounded-2xl border border-dashed border-[#d3bb73]/20 p-10 text-center text-[#e5e4e2]/60">
          Nie ma jeszcze tablic. Utwórz pierwszą — albo otwórz tablicę z karty spotkania lub eventu.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(boards || []).map((board) => (
          <div key={board.id} className="group relative rounded-2xl border border-[#d3bb73]/15 bg-[#1c1f33] p-5 transition-colors hover:border-[#d3bb73]/40">
            <Link href={`/crm/whiteboards/${board.id}`} className="absolute inset-0 rounded-2xl" aria-label={`Otwórz ${board.title}`} />
            <div className="pointer-events-none relative">
              <div className="mb-2 flex items-start justify-between gap-2">
                <h3 className="text-base font-medium text-[#e5e4e2] group-hover:text-[#d3bb73]">{board.title}</h3>
                <span className="shrink-0 text-[#e5e4e2]/40" title={board.visibility === 'private' ? 'Wybrane osoby' : 'Wszyscy pracownicy'}>
                  {board.visibility === 'private' ? <Lock className="h-4 w-4" /> : <Users className="h-4 w-4" />}
                </span>
              </div>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {board.meeting && <span className="inline-flex items-center gap-1 rounded-full bg-[#d3bb73]/10 px-2 py-0.5 text-xs text-[#d3bb73]"><CalendarDays className="h-3 w-3" />{board.meeting.title}{board.meeting.start ? ` · ${formatWhen(board.meeting.start)}` : ''}</span>}
                {board.event && <span className="inline-flex items-center gap-1 rounded-full bg-[#d3bb73]/10 px-2 py-0.5 text-xs text-[#d3bb73]"><PartyPopper className="h-3 w-3" />{board.event.name}</span>}
              </div>
              <p className="text-xs text-[#e5e4e2]/50">
                {board.elements} {board.elements === 1 ? 'element' : 'elementów'} · zmiana {formatWhen(board.updatedAt)}{board.updatedBy ? ` · ${board.updatedBy}` : ''}
              </p>
            </div>
            {canCreate && (
              <button type="button" onClick={() => void archive(board)} title="Usuń tablicę"
                className="absolute bottom-4 right-4 rounded-lg p-1.5 text-[#e5e4e2]/30 opacity-0 transition-opacity hover:text-red-300 group-hover:opacity-100">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>

      {creating && (
        <NewWhiteboardModal
          initialMeetingId={params.get('meetingId')}
          initialEventId={params.get('eventId')}
          onClose={() => setCreating(false)}
          onCreated={(id) => router.push(`/crm/whiteboards/${id}`)}
        />
      )}
    </main>
  );
}

function NewWhiteboardModal({ initialMeetingId, initialEventId, onClose, onCreated }: {
  initialMeetingId: string | null;
  initialEventId: string | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [visibility, setVisibility] = useState<WhiteboardVisibility>('private');
  const [meetingId, setMeetingId] = useState(initialMeetingId || '');
  const [eventId, setEventId] = useState(initialEventId || '');
  const [links, setLinks] = useState<WhiteboardLinks | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    whiteboardGet<WhiteboardLinks>('links').then(setLinks).catch(() => setLinks({ meetings: [], events: [] }));
  }, []);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const { id } = await createWhiteboard({ title: title.trim() || undefined, visibility, meetingId: meetingId || null, eventId: eventId || null });
      onCreated(id);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  };

  const field = 'mt-1 w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none';
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg text-[#e5e4e2]">Nowa tablica</h3>
          <button type="button" onClick={onClose} className="text-[#e5e4e2]/60 hover:text-[#e5e4e2]" aria-label="Zamknij"><X className="h-5 w-5" /></button>
        </div>
        <div className="space-y-3">
          <label className="block text-sm text-[#e5e4e2]/70">Nazwa
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Np. Plan techniczny gali — spotkanie z klientem" className={field} autoFocus />
          </label>
          <label className="block text-sm text-[#e5e4e2]/70">Spotkanie (opcjonalnie)
            <select value={meetingId} onChange={(e) => setMeetingId(e.target.value)} className={field}>
              <option value="">— bez spotkania —</option>
              {(links?.meetings || []).map((meeting) => <option key={meeting.id} value={meeting.id}>{meeting.title}{meeting.start ? ` · ${formatWhen(meeting.start)}` : ''}</option>)}
            </select>
          </label>
          <label className="block text-sm text-[#e5e4e2]/70">Event (opcjonalnie)
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className={field}>
              <option value="">— bez eventu —</option>
              {(links?.events || []).map((event) => <option key={event.id} value={event.id}>{event.name}{event.date ? ` · ${formatWhen(event.date)}` : ''}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            {([['private', 'Wybrane osoby', 'Podgląd dla osób dodanych do tablicy (uczestnicy spotkania — od razu)'], ['team', 'Wszyscy pracownicy', 'Każdy pracownik ogląda; edytuje administrator']] as const).map(([value, label, hint]) => (
              <button key={value} type="button" onClick={() => setVisibility(value)}
                className={`flex-1 rounded-xl border p-3 text-left ${visibility === value ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-[#d3bb73]/15'}`}>
                <span className="block text-sm text-[#e5e4e2]">{label}</span>
                <span className="block text-xs text-[#e5e4e2]/50">{hint}</span>
              </button>
            ))}
          </div>
          {error && <p className="text-sm text-red-300">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-[#d3bb73]/20 px-4 py-2 text-sm text-[#e5e4e2]">Anuluj</button>
          <button type="button" disabled={busy} onClick={() => void submit()} className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm text-[#1c1f33] disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}Utwórz i otwórz
          </button>
        </div>
      </div>
    </div>
  );
}
