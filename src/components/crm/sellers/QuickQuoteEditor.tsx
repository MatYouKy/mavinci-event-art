'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Loader2, Plus, Save, Trash2, Zap } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import SearchCombobox, { type SearchComboboxOption } from '@/components/crm/SearchCombobox';
import QuickQuoteCalculator from '@/components/seller/QuickQuoteCalculator';
import {
  QUICK_QUOTE_ANY,
  QUICK_QUOTE_EVENT_TYPES,
  QUICK_QUOTE_LIMITS,
  normalizeQuickQuoteConfig,
  quickQuoteCatalogMap,
  quickQuoteConfigProblems,
  quickQuoteEventTypeLabel,
  type QuickQuoteAddon,
  type QuickQuoteCatalogProduct,
  type QuickQuoteConfig,
  type QuickQuoteLine,
  type QuickQuoteQty,
} from '@/lib/seller/quickQuote';

/*
 * Sprzedawcy → „Szybka wycena” (`docs/seller-quick-quote.md`): reguły szybkiej wyceny w portalu, osobno dla marki — rodzaje
 * wydarzeń, suwaki, poziomy, pakiety produktów (rodzaj × poziom), dodatki. Obok podgląd tego, co zobaczy hotel (ceny
 * katalogowe MAVINCI; hotel widzi ceny ze swojego cennika). Zapis: `save_seller_quick_quote_config` (zarządzanie ofertami
 * albo administrator), z kontrolą wersji.
 */

type BrandRow = {
  my_company_id: string;
  name: string;
  is_active: boolean;
  config: unknown;
  version: number;
  updated_at: string | null;
  updated_by_name: string | null;
  sellers: number;
};
type CatalogRow = QuickQuoteCatalogProduct & { category?: string | null };

const inputClass = 'min-h-10 w-full rounded-lg bg-[#0f1119] px-3 py-2 text-sm text-[#e5e4e2] outline-none ring-1 ring-white/[0.06] placeholder:text-white/25 focus:ring-[#d3bb73]/30';
const smallInput = 'h-9 w-20 rounded-lg bg-[#0f1119] px-2 text-sm text-[#e5e4e2] outline-none ring-1 ring-white/[0.06] focus:ring-[#d3bb73]/30';
const card = 'rounded-xl bg-[#1c1f33] p-5';
const money = (value: number | null | undefined) => value === null || value === undefined ? 'brak ceny'
  : new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 }).format(Number(value));
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `l${Date.now()}${Math.random().toString(16).slice(2, 8)}`);
const slug = (text: string, taken: Set<string>) => {
  const base = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'poziom';
  let key = base;
  for (let index = 2; taken.has(key); index += 1) key = `${base}_${index}`;
  return key;
};
const numberOrNull = (value: string) => (value.trim() === '' ? null : Math.max(0, Math.round(Number(value) || 0)));

function LinesEditor({ lines, onChange, catalog, options, disabled }: {
  lines: QuickQuoteLine[];
  onChange: (lines: QuickQuoteLine[]) => void;
  catalog: Map<string, CatalogRow>;
  options: SearchComboboxOption[];
  disabled: boolean;
}) {
  const [adding, setAdding] = useState('');
  const update = (id: string, patch: Partial<QuickQuoteLine>) => onChange(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  const add = (productId: string) => {
    if (!productId || lines.length >= QUICK_QUOTE_LIMITS.lines) return;
    const product = catalog.get(productId);
    const variant = product && (product.base_price === null || product.base_price === undefined) ? product.variants[0]?.id || null : null;
    onChange([...lines, { id: newId(), product_id: productId, variant_id: variant, qty: { mode: 'fixed', value: 1 } }]);
    setAdding('');
  };
  const setQty = (line: QuickQuoteLine, mode: QuickQuoteQty['mode']) => update(line.id, {
    qty: mode === 'per_guests' ? { mode, per: 50, min: 1, max: null } : mode === 'per_extra_hour' ? { mode } : { mode: 'fixed', value: 1 },
  });

  return (
    <div className="space-y-2">
      {lines.length === 0 && <p className="rounded-lg bg-black/20 px-3 py-3 text-xs text-white/40">Brak pozycji. Dodaj produkty z katalogu.</p>}
      {lines.map((line) => {
        const qty = line.qty;
        const product = catalog.get(line.product_id);
        const variant = product?.variants.find((item) => item.id === line.variant_id);
        const price = line.variant_id ? variant?.price_net : product?.base_price;
        const problem = !product ? 'Produktu nie ma w katalogu portalu' : product.configurable ? 'Wymaga konfiguratora — hotel tego nie zobaczy'
          : product.audience_priced ? 'Pakiet z kalkulatorem osób / stołów — hotel tego nie zobaczy (użyj ceny za stół lub osobę i ilości „według liczby gości”)'
          : line.variant_id && !variant ? 'Wariant niedostępny' : price === null || price === undefined ? 'Brak ceny' : '';
        return (
          <div key={line.id} className="space-y-2 rounded-lg bg-black/20 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-sm">{product?.name || 'Nieznany produkt'}</p>
              <span className="text-xs text-white/40">{money(price)}{product?.unit ? ` / ${product.unit}` : ''}</span>
              <button type="button" onClick={() => onChange(lines.filter((item) => item.id !== line.id))} disabled={disabled} aria-label="Usuń pozycję" className="rounded-lg p-1.5 text-white/35 hover:bg-white/5 hover:text-rose-300">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            {problem && <p className="text-xs text-amber-200/80">{problem}</p>}
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/55">
              {product && product.variants.length > 0 && (
                <select value={line.variant_id || ''} disabled={disabled} onChange={(event) => update(line.id, { variant_id: event.target.value || null })} className="h-9 rounded-lg bg-[#0f1119] px-2 text-sm text-[#e5e4e2] ring-1 ring-white/[0.06]">
                  {product.base_price !== null && product.base_price !== undefined && <option value="">Bez wariantu · {money(product.base_price)}</option>}
                  {product.variants.map((item) => <option key={item.id} value={item.id}>{item.name} · {money(item.price_net)}</option>)}
                </select>
              )}
              <select value={qty.mode} disabled={disabled} onChange={(event) => setQty(line, event.target.value as QuickQuoteQty['mode'])} className="h-9 rounded-lg bg-[#0f1119] px-2 text-sm text-[#e5e4e2] ring-1 ring-white/[0.06]">
                <option value="fixed">Stała ilość</option>
                <option value="per_guests">Według liczby gości</option>
                <option value="per_extra_hour">Za każdą godzinę ponad czas w cenie</option>
              </select>
              {qty.mode === 'fixed' && (
                <label className="flex items-center gap-1.5">ilość
                  <input type="number" min={1} max={999} value={qty.value} disabled={disabled} className={smallInput}
                    onChange={(event) => update(line.id, { qty: { mode: 'fixed', value: Math.max(1, Math.round(Number(event.target.value) || 1)) } })} />
                </label>
              )}
              {qty.mode === 'per_guests' && (
                  <>
                    <label className="flex items-center gap-1.5">1 szt. na
                      <input type="number" min={1} value={qty.per} disabled={disabled} className={smallInput}
                        onChange={(event) => update(line.id, { qty: { ...qty, per: Math.max(1, Math.round(Number(event.target.value) || 1)) } })} /> os.
                    </label>
                    <label className="flex items-center gap-1.5">min
                      <input type="number" min={0} value={qty.min ?? ''} disabled={disabled} className={smallInput}
                        onChange={(event) => update(line.id, { qty: { ...qty, min: numberOrNull(event.target.value) } })} />
                    </label>
                    <label className="flex items-center gap-1.5">max
                      <input type="number" min={0} value={qty.max ?? ''} disabled={disabled} className={smallInput}
                        onChange={(event) => update(line.id, { qty: { ...qty, max: numberOrNull(event.target.value) } })} />
                    </label>
                  </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/45">
              <span>Tylko gdy gości</span>
              <label className="flex items-center gap-1.5">od
                <input type="number" min={0} value={line.guests_min ?? ''} disabled={disabled} placeholder="—" className={smallInput}
                  onChange={(event) => update(line.id, { guests_min: numberOrNull(event.target.value) })} />
              </label>
              <label className="flex items-center gap-1.5">do
                <input type="number" min={0} value={line.guests_max ?? ''} disabled={disabled} placeholder="—" className={smallInput}
                  onChange={(event) => update(line.id, { guests_max: numberOrNull(event.target.value) })} />
              </label>
              <span className="text-white/30">(puste — zawsze)</span>
            </div>
          </div>
        );
      })}
      {!disabled && lines.length < QUICK_QUOTE_LIMITS.lines && (
        <SearchCombobox value={adding} options={options} onChange={add} placeholder="Dodaj produkt z katalogu…" ariaLabel="Dodaj produkt z katalogu" emptyLabel="Brak produktów" />
      )}
    </div>
  );
}

export default function QuickQuoteEditor() {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showConfirm } = useDialog();
  const [brands, setBrands] = useState<BrandRow[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [catalogRows, setCatalogRows] = useState<CatalogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [brandId, setBrandId] = useState('');
  const [draft, setDraft] = useState<QuickQuoteConfig>(() => normalizeQuickQuoteConfig(null));
  const [active, setActive] = useState(false);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [cell, setCell] = useState<{ eventType: string; level: string }>({ eventType: QUICK_QUOTE_ANY, level: '' });
  const [previewKey, setPreviewKey] = useState(0);

  const load = useCallback(async (keepBrand?: string) => {
    setLoading(true); setLoadError('');
    const [configs, catalog] = await Promise.all([
      supabase.rpc('get_seller_quick_quote_configs'),
      supabase.rpc('get_seller_quick_quote_catalog'),
    ]);
    if (configs.error || catalog.error) {
      const missing = ['PGRST202', '42883'].includes(configs.error?.code || catalog.error?.code || '');
      setLoadError(missing ? 'Szybka wycena wymaga migracji 20261212350000_seller_quick_quote_and_tester.sql.' : (configs.error || catalog.error)?.message || 'Nie udało się wczytać reguł.');
      setLoading(false);
      return;
    }
    const rows = ((configs.data?.brands || []) as BrandRow[]);
    setBrands(rows);
    setCanManage(configs.data?.can_manage === true);
    setCatalogRows((catalog.data || []) as CatalogRow[]);
    const chosen = rows.find((row) => row.my_company_id === keepBrand) || rows.find((row) => row.sellers > 0) || rows[0];
    if (chosen) {
      setBrandId(chosen.my_company_id);
      setDraft(normalizeQuickQuoteConfig(chosen.config));
      setActive(chosen.is_active);
      setVersion(chosen.version);
      setDirty(false);
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const catalog = useMemo(() => quickQuoteCatalogMap(catalogRows), [catalogRows]);
  const options = useMemo<SearchComboboxOption[]>(() => catalogRows.filter((product) => !product.configurable && !product.audience_priced).map((product) => ({
    id: product.id,
    label: product.name,
    description: [product.category, product.variants.length ? `${product.variants.length} wariantów` : money(product.base_price)].filter(Boolean).join(' · '),
  })), [catalogRows]);
  const problems = useMemo(() => quickQuoteConfigProblems(draft, catalog), [draft, catalog]);
  const brand = brands.find((row) => row.my_company_id === brandId);

  const change = (next: QuickQuoteConfig) => { setDraft(next); setDirty(true); };
  const selectBrand = async (id: string) => {
    if (id === brandId) return;
    if (dirty && !(await showConfirm({ title: 'Niezapisane zmiany', message: 'Masz niezapisane zmiany reguł. Przełączyć markę bez zapisu?', confirmText: 'Przełącz bez zapisu' }))) return;
    const row = brands.find((item) => item.my_company_id === id);
    if (!row) return;
    setBrandId(id); setDraft(normalizeQuickQuoteConfig(row.config)); setActive(row.is_active); setVersion(row.version); setDirty(false);
    setPreviewKey((key) => key + 1);
  };

  const levelKey = cell.level && draft.levels.some((level) => level.key === cell.level) ? cell.level : draft.levels[0]?.key || '';
  const rowTypes = [QUICK_QUOTE_ANY, ...draft.event_types];
  const eventTypeRow = rowTypes.includes(cell.eventType) ? cell.eventType : QUICK_QUOTE_ANY;
  const selectedPackage = draft.packages.find((item) => item.event_type === eventTypeRow && item.level === levelKey) || null;

  const setPackageLines = (lines: QuickQuoteLine[]) => {
    const exists = draft.packages.some((item) => item.event_type === eventTypeRow && item.level === levelKey);
    change({
      ...draft,
      packages: exists
        ? draft.packages.map((item) => (item.event_type === eventTypeRow && item.level === levelKey ? { ...item, lines } : item))
        : [...draft.packages, { id: newId(), event_type: eventTypeRow, level: levelKey, lines }],
    });
  };
  const removePackage = () => change({ ...draft, packages: draft.packages.filter((item) => !(item.event_type === eventTypeRow && item.level === levelKey)) });
  const updateAddon = (key: string, patch: Partial<QuickQuoteAddon>) => change({ ...draft, addons: draft.addons.map((addon) => (addon.key === key ? { ...addon, ...patch } : addon)) });
  const moveLevel = (index: number, delta: number) => {
    const next = [...draft.levels];
    const [item] = next.splice(index, 1);
    next.splice(Math.min(Math.max(index + delta, 0), next.length), 0, item);
    change({ ...draft, levels: next });
  };

  const save = async () => {
    if (!brandId || !canManage) return;
    const normalized = normalizeQuickQuoteConfig(draft);
    if (active && !normalized.packages.some((item) => item.lines.length)) {
      showSnackbar('Włącz szybką wycenę dopiero, gdy co najmniej jeden poziom ma pozycje.', 'error');
      return;
    }
    showLoader('Zapisuję reguły szybkiej wyceny', brand?.name);
    const { data, error } = await supabase.rpc('save_seller_quick_quote_config', {
      p_company: brandId, p_config: normalized, p_active: active, p_expected_version: version,
    });
    hideLoader();
    if (error) {
      showSnackbar(error.message || 'Nie udało się zapisać reguł.', 'error', 8000);
      return;
    }
    showSnackbar(active ? 'Zapisano — hotele widzą szybką wycenę' : 'Zapisano — szybka wycena jest wyłączona dla hoteli', 'success');
    setVersion(Number(data?.version) || version + 1);
    await load(brandId);
  };

  if (loading && !brands.length) return <div className="flex min-h-[40vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-[#d3bb73]" /></div>;
  if (loadError) return <div role="alert" className="rounded-xl bg-amber-400/10 p-5 text-sm text-amber-100/85">{loadError}</div>;

  const disabled = !canManage;

  return (
    <div className="space-y-4">
      <section className={`${card} flex flex-wrap items-center gap-3`}>
        <span className="rounded-lg bg-[#d3bb73]/10 p-2"><Zap className="h-5 w-5 text-[#d3bb73]" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Szybka wycena w portalu</h2>
          <p className="text-xs text-white/45">Jeden ekran dla hotelu: rodzaj wydarzenia, liczba gości, czas, poziom i dodatki — cena od razu. Ustawienia osobno dla marki.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {brands.map((row) => (
            <button key={row.my_company_id} type="button" onClick={() => void selectBrand(row.my_company_id)}
              className={`rounded-lg px-3 py-2 text-sm ${row.my_company_id === brandId ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'bg-white/[0.04] text-white/60 hover:bg-white/[0.08]'}`}>
              {row.name}{row.is_active && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 align-middle" aria-label="włączona" />}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(460px,0.85fr)]">
        <div className="space-y-4">
          <section className={`${card} flex flex-wrap items-center gap-4`}>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={active} disabled={disabled} onChange={(event) => { setActive(event.target.checked); setDirty(true); }} className="h-5 w-5 accent-[#d3bb73]" />
              <span><span className="block text-sm font-medium">Widoczna dla hoteli</span><span className="block text-xs text-white/45">{brand?.sellers || 0} sprzedawców z tą marką</span></span>
            </label>
            <p className="min-w-0 flex-1 text-xs text-white/40">{brand?.updated_at ? `Zapisano ${new Date(brand.updated_at).toLocaleString('pl-PL')}${brand.updated_by_name ? ` · ${brand.updated_by_name}` : ''}` : 'Jeszcze nie zapisano'}</p>
            {canManage ? (
              <button type="button" onClick={() => void save()} disabled={!dirty} className="flex items-center gap-2 rounded-lg bg-[#d3bb73] px-4 py-2.5 text-sm font-medium text-[#111522] disabled:opacity-40">
                <Save className="h-4 w-4" /> Zapisz
              </button>
            ) : <p className="text-xs text-white/40">Podgląd — zmienia osoba z zarządzaniem ofertami.</p>}
          </section>

          <section className={card}>
            <h3 className="mb-3 text-sm font-medium">Rodzaje wydarzeń</h3>
            <div className="flex flex-wrap gap-2">
              {QUICK_QUOTE_EVENT_TYPES.map((type) => {
                const on = draft.event_types.includes(type.value);
                return (
                  <button key={type.value} type="button" disabled={disabled} aria-pressed={on}
                    onClick={() => change({ ...draft, event_types: on ? draft.event_types.filter((value) => value !== type.value) : [...draft.event_types, type.value] })}
                    className={`rounded-full px-3 py-1.5 text-sm ${on ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'bg-white/[0.04] text-white/50'}`}>
                    {type.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section className={`${card} grid gap-5 lg:grid-cols-2`}>
            <div>
              <h3 className="mb-3 text-sm font-medium">Liczba gości — suwak</h3>
              <div className="flex flex-wrap gap-3 text-xs text-white/55">
                {(['min', 'max', 'step', 'default'] as const).map((key) => (
                  <label key={key} className="flex flex-col gap-1">{{ min: 'Od', max: 'Do', step: 'Krok', default: 'Na start' }[key]}
                    <input type="number" min={1} value={draft.guests[key]} disabled={disabled} className={smallInput}
                      onChange={(event) => change({ ...draft, guests: { ...draft.guests, [key]: Math.max(1, Math.round(Number(event.target.value) || 1)) } })} />
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-3 flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={draft.hours.enabled} disabled={disabled} onChange={(event) => change({ ...draft, hours: { ...draft.hours, enabled: event.target.checked } })} className="h-4 w-4 accent-[#d3bb73]" />
                Czas obsługi — suwak
              </label>
              {draft.hours.enabled && (
                <div className="flex flex-wrap gap-3 text-xs text-white/55">
                  {(['min', 'max', 'default', 'included'] as const).map((key) => (
                    <label key={key} className="flex flex-col gap-1">{{ min: 'Od (h)', max: 'Do (h)', default: 'Na start', included: 'W cenie (h)' }[key]}
                      <input type="number" min={0} max={24} value={draft.hours[key]} disabled={disabled} className={smallInput}
                        onChange={(event) => change({ ...draft, hours: { ...draft.hours, [key]: Math.max(0, Math.round(Number(event.target.value) || 0)) } })} />
                    </label>
                  ))}
                </div>
              )}
              <p className="mt-2 text-[11px] text-white/35">Godziny ponad „W cenie” liczy pozycja „Za każdą godzinę ponad czas w cenie” w pakiecie.</p>
            </div>
          </section>

          <section className={card}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-medium">Poziomy</h3>
              {!disabled && draft.levels.length < QUICK_QUOTE_LIMITS.levels && (
                <button type="button" onClick={() => {
                  const key = slug(`poziom ${draft.levels.length + 1}`, new Set(draft.levels.map((level) => level.key)));
                  change({ ...draft, levels: [...draft.levels, { key, label: `Poziom ${draft.levels.length + 1}`, description: '' }] });
                }} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#d3bb73] hover:bg-white/5"><Plus className="h-3.5 w-3.5" />Dodaj poziom</button>
              )}
            </div>
            <div className="space-y-2">
              {draft.levels.map((level, index) => (
                <div key={level.key} className="flex flex-wrap items-start gap-2 rounded-lg bg-black/20 p-3">
                  <input value={level.label} disabled={disabled} maxLength={60} aria-label="Nazwa poziomu" className={`${inputClass} sm:w-48`}
                    onChange={(event) => change({ ...draft, levels: draft.levels.map((item) => (item.key === level.key ? { ...item, label: event.target.value } : item)) })} />
                  <input value={level.description} disabled={disabled} maxLength={QUICK_QUOTE_LIMITS.text} aria-label="Opis poziomu" placeholder="Jedno zdanie dla hotelu" className={`${inputClass} min-w-[12rem] flex-1`}
                    onChange={(event) => change({ ...draft, levels: draft.levels.map((item) => (item.key === level.key ? { ...item, description: event.target.value } : item)) })} />
                  {!disabled && (
                    <div className="flex">
                      <button type="button" onClick={() => moveLevel(index, -1)} disabled={index === 0} aria-label="W górę" className="rounded-lg p-2 text-white/40 hover:bg-white/5 disabled:opacity-20"><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" onClick={() => moveLevel(index, 1)} disabled={index === draft.levels.length - 1} aria-label="W dół" className="rounded-lg p-2 text-white/40 hover:bg-white/5 disabled:opacity-20"><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" aria-label="Usuń poziom" onClick={async () => {
                        if (!(await showConfirm({ title: 'Usuń poziom', message: `Usunąć poziom „${level.label}” razem z jego pakietami?`, confirmText: 'Usuń' }))) return;
                        change({ ...draft, levels: draft.levels.filter((item) => item.key !== level.key), packages: draft.packages.filter((item) => item.level !== level.key) });
                      }} className="rounded-lg p-2 text-white/40 hover:bg-white/5 hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className={card}>
            <h3 className="text-sm font-medium">Co zawiera poziom</h3>
            <p className="mb-3 mt-1 text-xs text-white/45">Wiersz „Każdy rodzaj” działa dla wszystkich rodzajów, które nie mają własnego pakietu. Kliknij pole, żeby edytować.</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-white/40">
                    <th className="pb-2 pr-3 font-normal">Rodzaj</th>
                    {draft.levels.map((level) => <th key={level.key} className="pb-2 pr-3 font-normal">{level.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rowTypes.map((type) => (
                    <tr key={type}>
                      <td className="py-1 pr-3 text-white/65">{quickQuoteEventTypeLabel(type)}</td>
                      {draft.levels.map((level) => {
                        const found = draft.packages.find((item) => item.event_type === type && item.level === level.key);
                        const selected = type === eventTypeRow && level.key === levelKey;
                        return (
                          <td key={level.key} className="py-1 pr-3">
                            <button type="button" onClick={() => setCell({ eventType: type, level: level.key })}
                              className={`w-full rounded-lg px-3 py-2 text-left text-xs ${selected ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : found?.lines.length ? 'bg-white/[0.06] text-white/75 hover:bg-white/10' : 'bg-white/[0.02] text-white/30 hover:bg-white/[0.06]'}`}>
                              {found ? `${found.lines.length} poz.` : type === QUICK_QUOTE_ANY ? '— brak' : 'jak „Każdy rodzaj”'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {levelKey && (
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm"><span className="text-white/45">Edytujesz:</span> {quickQuoteEventTypeLabel(eventTypeRow)} · {draft.levels.find((level) => level.key === levelKey)?.label}</p>
                  {selectedPackage && eventTypeRow !== QUICK_QUOTE_ANY && !disabled && (
                    <button type="button" onClick={removePackage} className="text-xs text-white/40 hover:text-rose-300">Usuń — użyj „Każdy rodzaj”</button>
                  )}
                </div>
                <LinesEditor lines={selectedPackage?.lines || []} onChange={setPackageLines} catalog={catalog} options={options} disabled={disabled} />
              </div>
            )}
          </section>

          <section className={card}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-medium">Dodatki</h3>
                <p className="mt-1 text-xs text-white/45">Przełączniki pod poziomem. Hotel widzi przy każdym, o ile zmieni się cena.</p>
              </div>
              {!disabled && draft.addons.length < QUICK_QUOTE_LIMITS.addons && (
                <button type="button" onClick={() => {
                  const key = slug(`dodatek ${draft.addons.length + 1}`, new Set(draft.addons.map((addon) => addon.key)));
                  change({ ...draft, addons: [...draft.addons, { key, label: `Dodatek ${draft.addons.length + 1}`, description: '', event_types: [], default_on: false, lines: [] }] });
                }} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#d3bb73] hover:bg-white/5"><Plus className="h-3.5 w-3.5" />Dodaj dodatek</button>
              )}
            </div>
            <div className="space-y-3">
              {draft.addons.length === 0 && <p className="rounded-lg bg-black/20 px-3 py-3 text-xs text-white/40">Bez dodatków hotel wybiera tylko poziom.</p>}
              {draft.addons.map((addon) => (
                <div key={addon.key} className="space-y-3 rounded-lg bg-black/15 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={addon.label} disabled={disabled} maxLength={60} aria-label="Nazwa dodatku" className={`${inputClass} sm:w-56`} onChange={(event) => updateAddon(addon.key, { label: event.target.value })} />
                    <input value={addon.description} disabled={disabled} maxLength={QUICK_QUOTE_LIMITS.text} aria-label="Opis dodatku" placeholder="Opis (podpowiedź po najechaniu)" className={`${inputClass} min-w-[12rem] flex-1`} onChange={(event) => updateAddon(addon.key, { description: event.target.value })} />
                    {!disabled && <button type="button" aria-label="Usuń dodatek" onClick={() => change({ ...draft, addons: draft.addons.filter((item) => item.key !== addon.key) })} className="rounded-lg p-2 text-white/40 hover:bg-white/5 hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="mr-2 flex items-center gap-2 text-white/60"><input type="checkbox" checked={addon.default_on} disabled={disabled} onChange={(event) => updateAddon(addon.key, { default_on: event.target.checked })} className="accent-[#d3bb73]" />Włączony od razu</label>
                    <span className="text-white/40">Rodzaje:</span>
                    {draft.event_types.map((type) => {
                      const on = addon.event_types.includes(type);
                      return (
                        <button key={type} type="button" disabled={disabled} aria-pressed={on}
                          onClick={() => updateAddon(addon.key, { event_types: on ? addon.event_types.filter((value) => value !== type) : [...addon.event_types, type] })}
                          className={`rounded-full px-2.5 py-1 ${on ? 'bg-[#d3bb73]/15 text-[#d3bb73]' : 'bg-white/[0.04] text-white/45'}`}>
                          {quickQuoteEventTypeLabel(type)}
                        </button>
                      );
                    })}
                    {addon.event_types.length === 0 && <span className="text-white/30">(żaden zaznaczony — przy każdym)</span>}
                  </div>
                  <LinesEditor lines={addon.lines} onChange={(lines) => updateAddon(addon.key, { lines })} catalog={catalog} options={options} disabled={disabled} />
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-4 2xl:sticky 2xl:top-4 2xl:self-start">
          <section className={card}>
            {problems.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" />Reguły kompletne</p>
            ) : (
              <div className="space-y-1.5">
                <p className="flex items-center gap-2 text-sm text-amber-200"><AlertTriangle className="h-4 w-4" />Do sprawdzenia ({problems.length})</p>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-white/55">{problems.map((problem) => <li key={problem}>• {problem}</li>)}</ul>
              </div>
            )}
          </section>
          <section className={card}>
            <h3 className="mb-1 text-sm font-medium">Podgląd — tak zobaczy hotel</h3>
            <p className="mb-4 text-xs text-white/40">Ceny katalogowe MAVINCI. Hotel widzi ceny ze swojego cennika; pozycji spoza jego cennika nie zobaczy.</p>
            <QuickQuoteCalculator key={`${brandId}:${previewKey}`} config={draft} catalog={catalog} compact />
          </section>
        </aside>
      </div>
    </div>
  );
}
