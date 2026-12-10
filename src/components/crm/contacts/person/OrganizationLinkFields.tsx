'use client';

import { useEffect, useState } from 'react';
import SearchCombobox from '@/components/crm/SearchCombobox';
import { loadOrganizationOptions, type OrganizationOption } from './personContact';

/** Organizacje do wyboru — wczytane raz na widok; błąd — pusta lista z opisem. */
export function useOrganizationOptions(enabled = true) {
  const [options, setOptions] = useState<OrganizationOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setLoading(true);
    setFailed(false);
    loadOrganizationOptions()
      .then((list) => { if (active) setOptions(list); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled]);
  return { options, loading, failed };
}

/**
 * Wybór organizacji kontaktu i „Główny kontakt” (u480) — „Nowy kontakt” i organizacje w karcie kontaktu. Stanowisko w organizacji
 * podaje formularz obok (w „Nowy kontakt” — pole „Stanowisko”).
 */
export default function OrganizationLinkFields({
  organizationId,
  primary,
  onChange,
  options,
  loading,
  failed,
  excludedIds = [],
  disabled = false,
}: {
  organizationId: string;
  primary: boolean;
  onChange: (value: { organizationId: string; primary: boolean }) => void;
  options: OrganizationOption[];
  loading: boolean;
  failed: boolean;
  excludedIds?: string[];
  disabled?: boolean;
}) {
  const available = excludedIds.length ? options.filter((option) => option.id === organizationId || !excludedIds.includes(option.id)) : options;
  return (
    <div className="space-y-3">
      <div>
        <label className="mb-2 block text-sm font-medium text-gray-300">Organizacja</label>
        <SearchCombobox
          value={organizationId}
          options={available}
          onChange={(id) => onChange({ organizationId: id, primary: id ? primary : false })}
          placeholder="Wyszukaj organizację po nazwie, NIP-ie lub mieście…"
          emptyLabel={failed ? 'Nie udało się wczytać organizacji' : 'Brak pasujących organizacji'}
          ariaLabel="Organizacja kontaktu"
          loading={loading}
          disabled={disabled}
        />
      </div>
      <label className={`flex items-center gap-2 text-sm ${organizationId ? 'text-gray-300' : 'text-gray-500'}`}>
        <input
          type="checkbox"
          checked={primary}
          disabled={disabled || !organizationId}
          onChange={(event) => onChange({ organizationId, primary: event.target.checked })}
          className="h-4 w-4 accent-[#d3bb73]"
        />
        Główny kontakt w organizacji
      </label>
    </div>
  );
}
