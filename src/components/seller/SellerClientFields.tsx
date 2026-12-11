'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Building2, ExternalLink, Loader2, UserPlus, UserRound } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';

/*
 * Pola „Klient” i „Firma klienta” z podpowiedziami z bazy kontaktów sprzedawcy (`sales_partner_clients`, RLS — tylko własne,
 * nieusunięte). Lista wczytuje się raz, a podpowiedzi filtrują się przy każdym znaku w przeglądarce — bez czekania na serwer.
 * Wybór osoby uzupełnia imię i nazwisko, firmę, e-mail i telefon; wybór organizacji — firmę (i zawęża podpowiedzi osób).
 * Wpis ręczny to dane tej oferty, a „Zapisz klienta do mojej bazy” dodaje go do kontaktów.
 */

export type SellerClientValue = { name: string; company: string; email: string; phone: string };
type Row = { id: string; kind: 'person' | 'organization'; name: string; company: string; email: string; phone: string; position: string; organization_id: string | null };
type Suggestion = { id: string; kind: 'person' | 'organization'; title: string; subtitle: string; value: Partial<SellerClientValue>; organizationId: string | null };

const fold = (text: string) => text.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
const LIMIT = 8;

function useSellerClients(companyId: string) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!companyId) return;
    setFailed(false);
    const { data, error } = await supabase.from('sales_partner_clients')
      .select('id,kind,name,company,email,phone,position,organization_id')
      .eq('my_company_id', companyId).is('deleted_at', null)
      .order('name').limit(3000);
    if (error) setFailed(true);
    else setRows((data || []) as Row[]);
    setLoading(false);
  }, [companyId]);
  useEffect(() => {
    setLoading(true);
    void load();
    // Kontakt dodany w innej karcie („Zarządzaj kontaktami”) pojawi się po powrocie do kreatora.
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);
  return { rows, loading, failed, reload: load };
}

function SuggestInput({ label, placeholder, value, onChange, suggestions, onPick, loading, inputClass, required }: {
  label: string; placeholder: string; value: string; onChange: (value: string) => void;
  suggestions: (query: string) => Suggestion[]; onPick: (suggestion: Suggestion) => void; loading: boolean; inputClass: string; required?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const blurTimer = useRef<number | null>(null);
  const list = useMemo(() => (open ? suggestions(value) : []), [open, suggestions, value]);
  useEffect(() => { setActive(0); }, [value]);
  const pick = (suggestion: Suggestion) => { onPick(suggestion); setOpen(false); };
  return (
    <label className="relative block text-xs text-white/55">{label}{required && <span className="text-[#d3bb73]"> *</span>}
      <input
        role="combobox" aria-expanded={open && list.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={open && list[active] ? `${id}-${list[active].id}` : undefined}
        value={value} placeholder={placeholder} className={`${inputClass} mt-1.5`}
        onChange={(event) => { onChange(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => { blurTimer.current = window.setTimeout(() => setOpen(false), 120); }}
        onKeyDown={(event) => {
          if (!list.length) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => (index + 1) % list.length); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => (index - 1 + list.length) % list.length); }
          else if (event.key === 'Enter' && open) { event.preventDefault(); pick(list[active]); }
          else if (event.key === 'Escape') setOpen(false);
        }}
      />
      {open && (list.length > 0 || (loading && value.trim())) && (
        <ul id={`${id}-list`} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg bg-[#1c1f33] p-1 shadow-2xl shadow-black/50"
          onMouseDown={(event) => { event.preventDefault(); if (blurTimer.current) window.clearTimeout(blurTimer.current); }}>
          {loading && !list.length && <li className="flex items-center gap-2 px-3 py-2 text-xs text-white/45"><Loader2 className="h-3.5 w-3.5 animate-spin" />Wczytuję kontakty…</li>}
          {list.map((suggestion, index) => {
            const Icon = suggestion.kind === 'person' ? UserRound : Building2;
            return (
              <li key={suggestion.id} id={`${id}-${suggestion.id}`} role="option" aria-selected={index === active}
                onMouseEnter={() => setActive(index)} onClick={() => pick(suggestion)}
                className={`flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 ${index === active ? 'bg-[#d3bb73]/15' : ''}`}>
                <Icon className="h-4 w-4 shrink-0 text-[#d3bb73]/70" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm text-[#e5e4e2]">{suggestion.title}</span>
                  {suggestion.subtitle && <span className="block truncate text-[11px] text-white/45">{suggestion.subtitle}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </label>
  );
}

export default function SellerClientFields({ companyId, value, onChange, inputClass, allowSave = true, nameRequired, stacked = false }: {
  companyId: string;
  value: SellerClientValue;
  onChange: (patch: Partial<SellerClientValue>) => void;
  inputClass: string;
  allowSave?: boolean;
  nameRequired?: boolean;
  /** Jedna kolumna (wąski panel, np. szybka wycena). */
  stacked?: boolean;
}) {
  const { rows, loading, failed, reload } = useSellerClients(companyId);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const organizations = useMemo(() => new Map(rows.filter((row) => row.kind === 'organization').map((row) => [row.id, row])), [rows]);
  const companyOf = useCallback((row: Row) => (row.organization_id ? organizations.get(row.organization_id)?.company : '') || row.company || '', [organizations]);
  const people = useMemo(() => rows.filter((row) => row.kind !== 'organization').map((row) => ({ row, company: companyOf(row), haystack: fold([row.name, companyOf(row), row.email, row.phone, row.position].join(' ')) })), [rows, companyOf]);
  const orgs = useMemo(() => {
    const list = [...organizations.values()].map((row) => ({ id: row.id, company: row.company, haystack: fold([row.company, row.email, row.phone].join(' ')), detail: [row.email, row.phone].filter(Boolean).join(' · ') }));
    // Firmy wpisane przy osobach (bez osobnej organizacji) — też do podpowiedzi.
    const known = new Set(list.map((org) => fold(org.company)));
    for (const person of people) {
      const key = fold(person.company);
      if (person.company && !known.has(key)) { known.add(key); list.push({ id: `company:${key}`, company: person.company, haystack: key, detail: '' }); }
    }
    return list.sort((a, b) => a.company.localeCompare(b.company, 'pl'));
  }, [organizations, people]);

  const personSuggestions = useCallback((query: string): Suggestion[] => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const company = fold(value.company.trim());
    const ranked = people
      .filter((entry) => words.every((word) => entry.haystack.includes(word)))
      // Puste pole po wyborze organizacji — osoby z tej organizacji.
      .filter((entry) => words.length > 0 || !organizationId || entry.row.organization_id === organizationId)
      .sort((a, b) => Number(Boolean(company) && fold(b.company) === company) - Number(Boolean(company) && fold(a.company) === company)
        || Number(fold(b.row.name).startsWith(words[0] || '')) - Number(fold(a.row.name).startsWith(words[0] || '')));
    return ranked.slice(0, LIMIT).map(({ row, company: name }) => ({
      id: row.id, kind: 'person', title: row.name || name, organizationId: row.organization_id,
      subtitle: [name, row.position, row.email, row.phone].filter(Boolean).join(' · '),
      value: { name: row.name, company: name, email: row.email, phone: row.phone },
    }));
  }, [people, organizationId, value.company]);

  const companySuggestions = useCallback((query: string): Suggestion[] => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return orgs.filter((org) => words.every((word) => org.haystack.includes(word))).slice(0, LIMIT).map((org) => ({
      id: org.id, kind: 'organization', title: org.company, subtitle: org.detail || 'Organizacja', organizationId: org.id.startsWith('company:') ? null : org.id,
      value: { company: org.company },
    }));
  }, [orgs]);

  const known = people.some(({ row, company }) => row.name === value.name.trim() && company === value.company.trim() && row.email === value.email.trim().toLowerCase() && row.phone === value.phone.trim())
    || (!value.name.trim() && orgs.some((org) => org.company === value.company.trim()));
  const save = async () => {
    if (saving || known || (!value.name.trim() && !value.company.trim())) return;
    setSaving(true); setMessage('');
    const { error } = await supabase.rpc('save_seller_portal_client', { p_company_id: companyId, p_client: value });
    setSaving(false);
    setMessage(error ? error.message || 'Nie udało się zapisać klienta.' : 'Klient zapisany w Twoich kontaktach.');
    if (!error) void reload();
  };

  return (
    <div className="space-y-2">
      <div className={stacked ? 'grid gap-3' : 'grid gap-4 md:grid-cols-2'}>
        <SuggestInput label="Klient — imię i nazwisko" placeholder="Zacznij pisać, np. Kamil" value={value.name} loading={loading} inputClass={inputClass} required={nameRequired}
          suggestions={personSuggestions}
          onChange={(name) => { onChange({ name }); setMessage(''); }}
          onPick={(suggestion) => { onChange(suggestion.value); setOrganizationId(suggestion.organizationId); setMessage(''); }} />
        <SuggestInput label="Firma klienta" placeholder="Opcjonalnie — zacznij pisać nazwę" value={value.company} loading={loading} inputClass={inputClass}
          suggestions={companySuggestions}
          onChange={(company) => { onChange({ company }); setOrganizationId(null); setMessage(''); }}
          onPick={(suggestion) => { onChange(suggestion.value); setOrganizationId(suggestion.organizationId); setMessage(''); }} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {failed
          ? <span className="text-amber-200">Nie udało się wczytać kontaktów — wpisz dane ręcznie. <button type="button" className="underline" onClick={() => void reload()}>Ponów</button></span>
          : <span className="text-white/40">Podpowiedzi z Twoich kontaktów ({rows.length}).</span>}
        {allowSave && !known && (value.name.trim() || value.company.trim()) && (
          <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-1 text-[#d3bb73] hover:underline disabled:opacity-50">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}Zapisz klienta do moich kontaktów
          </button>
        )}
        <Link href="/seller/contacts" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-white/45 hover:text-[#d3bb73]">Kontakty<span className="sr-only"> — otwiera nową kartę</span><ExternalLink className="h-3 w-3" /></Link>
        {message && <span role="status" className="text-[#d3bb73]">{message}</span>}
      </div>
    </div>
  );
}
