'use client';

import { useRef, useState } from 'react';
import { Loader2, UserMinus, UserPlus, UsersRound } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import type { InquiryTeam, InquiryTeamPerson } from './InquiryTeamPanel';

/** Odpowiedź `leave_inquiry_team`: kto dostał powiadomienie i czy osoba nadal widzi zapytanie. */
export type InquiryLeaveResult = { ok?: boolean; notifiedName?: string | null; canView?: boolean };

const personName = (person: InquiryTeamPerson) => `${person.name} ${person.surname}`.trim();

/**
 * „Prowadzenie sprzedaży” → Współpracownicy: kto pomaga przy zapytaniu, „Zaproś…” (opiekun i uprawnieni — zaproszony dostaje
 * powiadomienie) i „Wypisz się…” (współpracownik, z krótką notatką — zapraszający dostaje powiadomienie). Jak na Macu i w telefonie.
 */
export default function InquiryCollaborators({ inquiryId, hasOwner, team, onChanged, onLeft }: {
  inquiryId: string;
  hasOwner: boolean;
  team: InquiryTeam;
  onChanged: (team: InquiryTeam) => void;
  onLeft: (result: InquiryLeaveResult) => void;
}) {
  const [inviting, setInviting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const members = team.members || [];
  return (
    <div className="rounded-lg bg-white/5 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm text-white/60"><UsersRound className="h-4 w-4" />Współpracownicy</p>
        {team.canManageTeam && hasOwner && (
          <button type="button" onClick={() => setInviting(true)} className="inline-flex items-center gap-1 text-sm text-[#d3bb73] hover:underline">
            <UserPlus className="h-4 w-4" />Zaproś…
          </button>
        )}
      </div>
      {members.length ? (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {members.map((person) => (
            <li key={person.id} title={person.addedByName ? `Zaprosił(a): ${person.addedByName}` : undefined}
              className={`rounded-full px-2.5 py-1 text-xs ${person.active === false ? 'bg-white/5 text-white/40' : 'bg-[#d3bb73]/10 text-[#e5e4e2]'}`}>
              {personName(person)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-white/45">
          {team.canManageTeam && hasOwner ? 'Zaproś osobę, która ma pomóc przy tym zapytaniu — dostanie powiadomienie.' : 'Nikt jeszcze nie współpracuje przy tym zapytaniu.'}
        </p>
      )}
      {team.canLeave && (
        <button type="button" onClick={() => setLeaving(true)} className="mt-2 inline-flex items-center gap-1 text-sm text-[#d3bb73] hover:underline">
          <UserMinus className="h-4 w-4" />Wypisz się ze współpracy…
        </button>
      )}
      {inviting && <InquiryInviteModal inquiryId={inquiryId} team={team} onClose={() => setInviting(false)} onSaved={(next) => { onChanged(next); setInviting(false); }} />}
      {leaving && <InquiryLeaveModal inquiryId={inquiryId} onClose={() => setLeaving(false)} onLeft={(result) => { setLeaving(false); onLeft(result); }} />}
    </div>
  );
}

/** Zaproszenie do współpracy: wybór pracownika (aktywne konto z dostępem do zapytań); zaproszony dostaje powiadomienie. */
export function InquiryInviteModal({ inquiryId, team, onClose, onSaved }: {
  inquiryId: string;
  team: InquiryTeam;
  onClose: () => void;
  onSaved: (team: InquiryTeam) => void;
}) {
  const { showSnackbar } = useSnackbar();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const lock = useRef(false);
  const query = search.trim().toLocaleLowerCase('pl-PL');
  const candidates = (team.candidates || []).filter((person) => personName(person).toLocaleLowerCase('pl-PL').includes(query));
  const chosen = (team.candidates || []).find((person) => person.id === selected);
  const save = async () => {
    if (!chosen || lock.current) return;
    lock.current = true; setSaving(true); setProblem('');
    try {
      const { data, error } = await supabase.rpc('set_inquiry_team_member', { p_inquiry_id: inquiryId, p_employee_id: chosen.id, p_active: true });
      if (error) throw error;
      showSnackbar(`Zaproszono ${personName(chosen)} do współpracy — dostanie powiadomienie.`, 'success');
      onSaved(data as InquiryTeam);
    } catch (cause) {
      const failure = cause as { code?: string; message?: string };
      setProblem(failure.code === 'PGRST202' ? 'Zaproszenia wymagają aktualizacji bazy danych.' : failure.message || 'Nie udało się zaprosić pracownika.');
    } finally { lock.current = false; setSaving(false); }
  };
  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title="Zaproś do współpracy" scrollBody>
      <div className="space-y-3 text-sm">
        <p className="text-white/65">
          Wybrana osoba dostanie powiadomienie i zobaczy zapytanie w zakresie „Współpracuję”. Może się wypisać, podając krótko powód —
          wtedy dostaniesz powiadomienie z jej notatką.
        </p>
        <input type="search" autoFocus value={search} onChange={(event) => setSearch(event.target.value)} disabled={saving}
          placeholder="Szukaj po imieniu lub nazwisku" className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-white" />
        <ul role="listbox" aria-label="Pracownicy" className="max-h-72 space-y-1 overflow-y-auto">
          {candidates.map((person) => (
            <li key={person.id}>
              <button type="button" role="option" aria-selected={selected === person.id} disabled={saving} onClick={() => setSelected(person.id)}
                className={`w-full rounded-lg px-3 py-2 text-left ${selected === person.id ? 'bg-[#d3bb73]/20 text-white' : 'text-[#e5e4e2]/80 hover:bg-white/5'}`}>
                {personName(person)}
              </button>
            </li>
          ))}
        </ul>
        {!candidates.length && (
          <p className="text-white/50">{(team.candidates || []).length ? 'Brak pracowników pasujących do wyszukiwania.' : 'Wszyscy pracownicy z dostępem do zapytań już współpracują przy tym zapytaniu.'}</p>
        )}
        {problem && <p role="alert" className="text-amber-200">{problem}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-4 py-2 text-[#e5e4e2]/80 hover:bg-white/5 disabled:opacity-50">Anuluj</button>
          <button type="button" onClick={() => void save()} disabled={saving || !chosen}
            className="inline-flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 font-medium text-[#1c1f33] disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {chosen ? `Zaproś: ${personName(chosen)}` : 'Zaproś'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Wypisanie się ze współpracy z krótką notatką (powód) — trafia do historii zapytania i do powiadomienia dla zapraszającego. */
export function InquiryLeaveModal({ inquiryId, onClose, onLeft }: {
  inquiryId: string;
  onClose: () => void;
  onLeft: (result: InquiryLeaveResult) => void;
}) {
  const { showSnackbar } = useSnackbar();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const lock = useRef(false);
  const trimmed = note.replace(/\s+/g, ' ').trim();
  const save = async () => {
    if (trimmed.length < 3 || lock.current) return;
    lock.current = true; setSaving(true); setProblem('');
    try {
      const { data, error } = await supabase.rpc('leave_inquiry_team', { p_inquiry_id: inquiryId, p_note: trimmed });
      if (error) throw error;
      const result = (data || {}) as InquiryLeaveResult;
      showSnackbar(result.notifiedName
        ? `Wypisano Cię ze współpracy. ${result.notifiedName} dostał(a) powiadomienie z Twoją notatką.`
        : 'Wypisano Cię ze współpracy. Notatka została zapisana w historii zapytania.', 'success');
      onLeft(result);
    } catch (cause) {
      const failure = cause as { code?: string; message?: string };
      setProblem(failure.code === 'PGRST202' ? 'Wypisanie się wymaga aktualizacji bazy danych.' : failure.message || 'Nie udało się wypisać ze współpracy.');
    } finally { lock.current = false; setSaving(false); }
  };
  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title="Wypisz się ze współpracy">
      <div className="space-y-3 text-sm">
        <p className="text-white/65">Osoba, która Cię zaprosiła (albo opiekun zapytania), dostanie powiadomienie z Twoją notatką.</p>
        <label className="block">
          <span className="mb-1 block text-xs text-white/50">Dlaczego się wypisujesz?</span>
          <textarea autoFocus value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={4} disabled={saving}
            placeholder="Np. nie mam czasu w tym tygodniu — lepiej pomoże ktoś z działu wesel."
            className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-white" />
        </label>
        <p className="text-right text-xs text-white/40">{note.length}/500</p>
        {problem && <p role="alert" className="text-amber-200">{problem}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-4 py-2 text-[#e5e4e2]/80 hover:bg-white/5 disabled:opacity-50">Anuluj</button>
          <button type="button" onClick={() => void save()} disabled={saving || trimmed.length < 3}
            className="inline-flex items-center gap-2 rounded-lg bg-red-500/85 px-4 py-2 font-medium text-white hover:bg-red-500 disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserMinus className="h-4 w-4" />}
            Wypisz się
          </button>
        </div>
      </div>
    </Modal>
  );
}
