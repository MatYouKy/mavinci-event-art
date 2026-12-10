'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useCurrentEmployee } from '@/hooks/useCurrentEmployee';
import SearchCombobox, { type SearchComboboxOption } from '@/components/crm/SearchCombobox';
import FullScreenLoader from '@/components/UI/Loader/CustomModalLoader';
import PersonContactFields from './PersonContactFields';
import {
  EMPTY_PERSON_CONTACT,
  existingPersonName,
  findExistingPerson,
  linkPersonToOrganization,
  loadPersonOptions,
  personContactErrors,
  personContactRow,
  type ExistingPerson,
  type PersonContactValues,
  type PersonOption,
} from './personContact';

/*
 * „Dodaj osobę” w zakładce „Osoby kontaktowe” organizacji (u480): wybór z listy kontaktów albo nowy kontakt z pełnym
 * formularzem (te same pola, walidacja i wykrywanie duplikatów co „Nowy kontakt”), stanowisko w organizacji i „Główny kontakt”.
 */

const INPUT = 'w-full rounded-lg border border-gray-700 bg-[#0f1119] px-4 py-2 text-white focus:border-[#d3bb73] focus:outline-none';

export default function AddContactPersonModal({
  organizationId,
  organizationName,
  linkedContactIds,
  onClose,
  onSaved,
}: {
  organizationId: string;
  organizationName: string;
  linkedContactIds: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { showSnackbar } = useSnackbar();
  const { currentEmployee } = useCurrentEmployee();
  const [mode, setMode] = useState<'select' | 'create'>('select');
  const [candidates, setCandidates] = useState<PersonOption[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [candidatesFailed, setCandidatesFailed] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [position, setPosition] = useState('');
  const [primary, setPrimary] = useState(false);
  const [values, setValues] = useState<PersonContactValues>(EMPTY_PERSON_CONTACT);
  const [submitted, setSubmitted] = useState(false);
  const [duplicate, setDuplicate] = useState<ExistingPerson | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const list = await loadPersonOptions();
        if (active) setCandidates(list);
      } catch {
        if (active) setCandidatesFailed(true);
      } finally {
        if (active) setLoadingCandidates(false);
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  const options = useMemo<SearchComboboxOption[]>(() => candidates
    .filter((candidate) => !linkedContactIds.includes(candidate.id))
    .map((candidate) => ({
      id: candidate.id,
      label: candidate.full_name || `${candidate.first_name || ''} ${candidate.last_name || ''}`.trim() || 'Kontakt bez nazwy',
      description: [candidate.position, candidate.email].filter(Boolean).join(' · '),
    })), [candidates, linkedContactIds]);

  const errors = submitted ? personContactErrors(values) : {};

  const close = () => { if (!saving) onClose(); };

  const link = async (contactId: string, linkPosition: string, message: string) => {
    await linkPersonToOrganization({ contactId, organizationId, position: linkPosition, primary });
    showSnackbar(message, 'success');
    onSaved();
  };

  const linkSelected = async () => {
    if (!selectedId) {
      showSnackbar('Wybierz osobę kontaktową', 'error');
      return;
    }
    setSaving(true);
    try {
      await link(selectedId, position, 'Osoba kontaktowa przypisana do organizacji');
    } catch (error) {
      showSnackbar(error instanceof Error && error.message ? error.message : 'Błąd podczas przypisywania', 'error');
    } finally {
      setSaving(false);
    }
  };

  const linkDuplicate = async () => {
    if (!duplicate) return;
    setSaving(true);
    try {
      await link(duplicate.id, values.position || duplicate.position || '', 'Istniejący kontakt przypisany do organizacji');
    } catch (error) {
      showSnackbar(error instanceof Error && error.message ? error.message : 'Błąd podczas przypisywania', 'error');
    } finally {
      setSaving(false);
    }
  };

  const create = async () => {
    setSubmitted(true);
    setDuplicate(null);
    if (Object.keys(personContactErrors(values)).length) {
      showSnackbar('Popraw pola oznaczone na czerwono — wyjaśnienia znajdziesz pod polami.', 'error');
      return;
    }
    setSaving(true);
    try {
      const existing = await findExistingPerson(values);
      if (existing) {
        setDuplicate(existing);
        showSnackbar(`Taki kontakt prawdopodobnie już istnieje: ${existingPersonName(existing)}`, 'error');
        return;
      }
      const { data, error } = await supabase
        .from('contacts')
        .insert([personContactRow(values, currentEmployee?.id || null)])
        .select('id')
        .single();
      if (error) throw error;
      try {
        await link(String(data.id), values.position, 'Osoba kontaktowa dodana');
      } catch (linkError) {
        const reason = linkError instanceof Error && linkError.message ? `: ${linkError.message}` : '';
        showSnackbar(`Kontakt utworzono, ale nie udało się powiązać go z organizacją${reason}. Przypisz go z listy.`, 'warning');
        onSaved();
      }
    } catch (error) {
      showSnackbar(error instanceof Error && error.message ? error.message : 'Błąd podczas dodawania', 'error');
    } finally {
      setSaving(false);
    }
  };

  const primaryToggle = (
    <label className="flex items-center gap-2 text-sm text-gray-300">
      <input type="checkbox" checked={primary} onChange={(event) => setPrimary(event.target.checked)} className="h-4 w-4 accent-[#d3bb73]" />
      Główny kontakt w organizacji
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="add-contact-person-title">
      <div className={`flex max-h-[90vh] w-full flex-col rounded-lg border border-gray-700 bg-[#1a1d2e] ${mode === 'create' ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="flex items-start justify-between gap-4 border-b border-gray-700 px-6 py-4">
          <div className="min-w-0">
            <h2 id="add-contact-person-title" className="text-xl font-bold text-white">
              {mode === 'select' ? 'Wybierz osobę kontaktową' : 'Utwórz nową osobę kontaktową'}
            </h2>
            <p className="mt-1 truncate text-sm text-gray-400">{organizationName}</p>
          </div>
          <button type="button" onClick={close} className="rounded p-1 text-gray-400 hover:bg-white/5 hover:text-white" aria-label="Zamknij">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {mode === 'select' ? (
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">Wybierz z listy kontaktów</label>
                <SearchCombobox
                  value={selectedId}
                  options={options}
                  loading={loadingCandidates}
                  onChange={(id) => {
                    setSelectedId(id);
                    const chosen = candidates.find((candidate) => candidate.id === id);
                    if (chosen?.position && !position.trim()) setPosition(chosen.position);
                  }}
                  placeholder="Kliknij i zacznij pisać…"
                  emptyLabel={candidatesFailed ? 'Nie udało się wczytać listy kontaktów' : 'Brak kontaktów do wyboru'}
                  ariaLabel="Osoba kontaktowa"
                />
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-300">Stanowisko w organizacji</label>
                <input type="text" value={position} onChange={(event) => setPosition(event.target.value)} className={INPUT} placeholder="np. Menedżer" />
              </div>
              {primaryToggle}
              <div className="border-t border-gray-700 pt-4">
                <button
                  type="button"
                  data-crm-action="secondary"
                  onClick={() => setMode('create')}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#d3bb73] px-4 py-2 text-[#d3bb73] transition-colors hover:bg-[#d3bb73]/10"
                >
                  <Plus className="h-4 w-4" />
                  Lub utwórz nowy kontakt
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <button type="button" onClick={() => { setMode('select'); setDuplicate(null); }} className="text-sm text-[#d3bb73] hover:underline">
                ← Wróć do wyboru z listy
              </button>
              <PersonContactFields
                values={values}
                onChange={(patch) => { setValues((current) => ({ ...current, ...patch })); setDuplicate(null); }}
                errors={errors}
                compact
                showNotes
                autoFocus
              />
              {primaryToggle}
              {duplicate && (
                <div role="alert" className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
                  <p>Taki kontakt prawdopodobnie już istnieje: <strong>{existingPersonName(duplicate)}</strong> (ten sam e-mail, telefon albo NIP).</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void linkDuplicate()} disabled={saving} className="rounded-lg bg-[#d3bb73] px-3 py-1.5 font-medium text-[#0f1119] hover:bg-[#c4a859] disabled:opacity-50">
                      Przypisz istniejący kontakt
                    </button>
                    <Link href={`/crm/contacts/${duplicate.id}`} className="rounded-lg border border-gray-600 px-3 py-1.5 text-gray-200 hover:bg-white/5">
                      Otwórz kartę kontaktu
                    </Link>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-gray-700 px-6 py-4">
          <button type="button" onClick={close} disabled={saving} className="flex-1 rounded-lg border border-gray-700 px-4 py-2 text-gray-300 transition-colors hover:bg-[#0f1119]">
            Anuluj
          </button>
          <button
            type="button"
            onClick={() => void (mode === 'select' ? linkSelected() : create())}
            disabled={saving || (mode === 'select' && !selectedId)}
            className="flex-1 rounded-lg bg-[#d3bb73] px-4 py-2 font-medium text-[#0f1119] transition-colors hover:bg-[#c4a859] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mode === 'select' ? 'Dodaj' : 'Utwórz'}
          </button>
        </div>
      </div>
      <FullScreenLoader show={saving} title={mode === 'select' ? 'Przypisywanie osoby kontaktowej' : 'Dodawanie osoby kontaktowej'} description="Proszę poczekać..." />
    </div>
  );
}
