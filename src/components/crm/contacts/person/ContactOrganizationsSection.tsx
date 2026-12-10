'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Check, Link2, Loader2, Pencil, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import OrganizationLinkFields, { useOrganizationOptions } from './OrganizationLinkFields';
import { linkPersonToOrganization } from './personContact';

/*
 * Organizacje kontaktu firmowego w karcie kontaktu (u480) — widok i edycja: lista bieżących powiązań (stanowisko,
 * „Główny kontakt”), zmiana, usunięcie powiązania i „Powiąż z organizacją”. Jak zakładka „Organizacje” w aplikacji na Maca.
 */

type Relation = { id: string; position: string; primary: boolean; organizationId: string; name: string };

const INPUT = 'w-full rounded-lg border border-gray-700 bg-[#0f1119] px-3 py-2 text-white focus:border-[#d3bb73] focus:outline-none';

export default function ContactOrganizationsSection({
  contactId,
  contactPosition,
  onChanged,
}: {
  contactId: string;
  /** Stanowisko z danych kontaktu — podpowiedź dla nowego powiązania. */
  contactPosition: string | null;
  /** Po zmianie powiązań (np. odświeżenie organizacji w nagłówku karty). */
  onChanged?: () => void;
}) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const [relations, setRelations] = useState<Relation[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ organizationId: '', primary: false, position: '' });
  const [editing, setEditing] = useState<{ id: string; position: string; primary: boolean } | null>(null);
  const organizations = useOrganizationOptions(adding);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('contact_organizations')
      .select('id, position, is_primary, organization:organizations(id, name, alias)')
      .eq('contact_id', contactId)
      .eq('is_current', true);
    if (error) {
      setFailed(true);
      setLoading(false);
      return;
    }
    const rows = ((data || []) as Array<{ id: string; position: string | null; is_primary: boolean | null; organization: unknown }>)
      .map((row) => {
        const organization = (Array.isArray(row.organization) ? row.organization[0] : row.organization) as
          { id: string; name: string | null; alias: string | null } | null;
        return organization ? {
          id: row.id, position: row.position || '', primary: !!row.is_primary, organizationId: organization.id,
          name: organization.alias || organization.name || 'Organizacja bez nazwy',
        } : null;
      })
      .filter((row): row is Relation => !!row)
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
    setRelations(rows);
    setLoading(false);
  }, [contactId]);

  useEffect(() => {
    setLoading(true);
    setRelations([]);
    setAdding(false);
    setEditing(null);
    void load();
  }, [load]);

  const finish = async (message: string) => {
    showSnackbar(message, 'success');
    await load();
    onChanged?.();
  };

  const startAdding = () => {
    setDraft({ organizationId: '', primary: false, position: contactPosition || '' });
    setAdding(true);
  };

  const add = async () => {
    if (!draft.organizationId) {
      showSnackbar('Wybierz organizację', 'error');
      return;
    }
    setBusy(true);
    try {
      await linkPersonToOrganization({ contactId, organizationId: draft.organizationId, position: draft.position, primary: draft.primary });
      setAdding(false);
      await finish('Kontakt powiązany z organizacją');
    } catch (error) {
      showSnackbar(error instanceof Error && error.message ? error.message : 'Nie udało się powiązać kontaktu z organizacją', 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from('contact_organizations')
        .update({ position: editing.position.trim() || null, is_primary: editing.primary })
        .eq('id', editing.id)
        .select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Nie znaleziono powiązania albo nie masz uprawnień do jego zmiany.');
      setEditing(null);
      await finish('Powiązanie zaktualizowane');
    } catch (error) {
      showSnackbar(error instanceof Error && error.message ? error.message : 'Nie udało się zapisać powiązania', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (relation: Relation) => {
    const confirmed = await showConfirm({
      title: 'Usunąć powiązanie?',
      message: `Kontakt przestanie być osobą kontaktową organizacji ${relation.name}. Kontakt i organizacja zostają.`,
      confirmText: 'Usuń powiązanie',
      cancelText: 'Anuluj',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from('contact_organizations').delete().eq('id', relation.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Nie znaleziono powiązania albo nie masz uprawnień do jego usunięcia.');
      await finish('Powiązanie usunięte');
    } catch (error) {
      showSnackbar(error instanceof Error && error.message ? error.message : 'Błąd podczas usuwania', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 rounded-lg border border-gray-700 bg-[#1a1d2e] p-6" aria-busy={busy}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-white">Organizacje</h2>
        {!adding && (
          <button
            type="button"
            onClick={startAdding}
            disabled={busy}
            className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#0f1119] transition-colors hover:bg-[#c4a859] disabled:opacity-50"
          >
            <Link2 className="h-4 w-4" />
            Powiąż z organizacją
          </button>
        )}
      </div>

      {adding && (
        <div className="mb-4 space-y-4 rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] p-4">
          <OrganizationLinkFields
            organizationId={draft.organizationId}
            primary={draft.primary}
            onChange={(value) => setDraft({ ...draft, ...value })}
            options={organizations.options}
            loading={organizations.loading}
            failed={organizations.failed}
            excludedIds={relations.map((relation) => relation.organizationId)}
            disabled={busy}
          />
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">Stanowisko w organizacji</label>
            <input
              type="text"
              value={draft.position}
              onChange={(event) => setDraft({ ...draft, position: event.target.value })}
              disabled={busy}
              className={INPUT}
              placeholder="np. Kierownik sprzedaży"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdding(false)} disabled={busy} className="rounded-lg border border-gray-700 px-4 py-2 text-sm text-gray-300 hover:bg-white/5">
              Anuluj
            </button>
            <button
              type="button"
              onClick={() => void add()}
              disabled={busy || !draft.organizationId}
              className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2 text-sm font-medium text-[#0f1119] hover:bg-[#c4a859] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Powiąż
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="py-4 text-sm text-gray-400">Wczytywanie organizacji…</p>
      ) : failed ? (
        <p role="alert" className="py-4 text-sm text-amber-200/80">Nie udało się wczytać organizacji kontaktu.</p>
      ) : relations.length === 0 ? (
        !adding && <p className="py-4 text-sm text-gray-400">Kontakt nie jest powiązany z żadną organizacją.</p>
      ) : (
        <ul className="space-y-3">
          {relations.map((relation) => (
            <li key={relation.id} className="rounded-lg border border-gray-700 bg-[#0f1119] p-4">
              {editing?.id === relation.id ? (
                <div className="space-y-3">
                  <p className="flex items-center gap-2 font-medium text-white">
                    <Building2 className="h-4 w-4 text-[#d3bb73]" />
                    {relation.name}
                  </p>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-gray-300">Stanowisko w organizacji</label>
                    <input
                      type="text"
                      value={editing.position}
                      onChange={(event) => setEditing({ ...editing, position: event.target.value })}
                      disabled={busy}
                      className={INPUT}
                      placeholder="np. Kierownik sprzedaży"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-gray-300">
                    <input
                      type="checkbox"
                      checked={editing.primary}
                      disabled={busy}
                      onChange={(event) => setEditing({ ...editing, primary: event.target.checked })}
                      className="h-4 w-4 accent-[#d3bb73]"
                    />
                    Główny kontakt w organizacji
                  </label>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditing(null)} disabled={busy} className="flex items-center gap-1 rounded-lg border border-gray-700 px-3 py-1.5 text-sm text-gray-300 hover:bg-white/5">
                      <X className="h-4 w-4" />
                      Anuluj
                    </button>
                    <button type="button" onClick={() => void save()} disabled={busy} className="flex items-center gap-1 rounded-lg bg-[#d3bb73] px-3 py-1.5 text-sm font-medium text-[#0f1119] hover:bg-[#c4a859] disabled:opacity-50">
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      Zapisz
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <Link
                    href={`/crm/contacts/${relation.organizationId}`}
                    className="group flex min-w-0 flex-1 items-start gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-[#d3bb73]/60"
                    title="Otwórz kartę organizacji"
                  >
                    <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-[#d3bb73]" />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="break-words font-medium text-white transition-colors group-hover:text-[#d3bb73]">{relation.name}</span>
                        {relation.primary && <span className="rounded-full bg-[#d3bb73]/20 px-2 py-0.5 text-xs text-[#d3bb73]">Główny kontakt</span>}
                      </span>
                      {relation.position && <span className="mt-1 block text-sm text-gray-400">{relation.position}</span>}
                    </span>
                  </Link>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditing({ id: relation.id, position: relation.position, primary: relation.primary })}
                      disabled={busy}
                      className="rounded p-1.5 text-gray-400 hover:bg-white/5 hover:text-white"
                      title="Zmień stanowisko lub główny kontakt"
                      aria-label={`Zmień powiązanie z organizacją ${relation.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(relation)}
                      disabled={busy}
                      className="rounded p-1.5 text-red-400 hover:bg-white/5 hover:text-red-300"
                      title="Usuń powiązanie z organizacją"
                      aria-label={`Usuń powiązanie z organizacją ${relation.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
