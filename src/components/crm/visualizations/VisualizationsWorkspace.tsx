'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Box, CheckCircle2, Copy, Link2, Plus, Search, Trash2 } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import { cardClass, dangerButton, inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import VisualizationEditor from './VisualizationEditor';
import {
  errorText, eventLabel, offerLabel, visualizationGet, visualizationPost,
  type LocationWithPlans, type OfferLink, type VisualizationListItem,
} from './visualizationsApi';

/*
 * Strefa sprzedawcy → „Wizualizacje”: lista wizualizacji (widok, sala, oferta / event, stan plików, link) i nowa wizualizacja
 * (lokalizacja → rzut obiektu → części sal → oferta). `?id=…` otwiera edytor.
 */

export default function VisualizationsWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get('id');
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showConfirm } = useDialog();
  const [items, setItems] = useState<VisualizationListItem[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await visualizationGet('list');
      setItems(data.visualizations || []);
      setCanCreate(!!data.canCreate);
      setUnavailable(false);
    } catch (error) {
      if ((error as { payload?: { unavailable?: boolean } }).payload?.unavailable) setUnavailable(true);
      else showSnackbar(errorText(error, 'Nie udało się pobrać wizualizacji.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [showSnackbar]);

  useEffect(() => {
    if (!openId) load();
  }, [load, openId]);

  const open = (id: string | null) => router.push(id ? `/crm/visualizations?id=${id}` : '/crm/visualizations');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => [item.name, item.locationName, item.offer?.number, item.offer?.title, item.event?.name, item.author]
      .filter(Boolean).join(' ').toLowerCase().includes(q));
  }, [items, query]);

  const remove = async (item: VisualizationListItem) => {
    if (!(await showConfirm(`Usunąć wizualizację „${item.name}” razem z plikami? Link dla klienta przestanie działać.`, 'Usuń wizualizację'))) return;
    showLoader('Usuwam wizualizację', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('delete', { id: item.id });
      await load();
      showSnackbar('Wizualizacja usunięta', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się usunąć wizualizacji.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const duplicate = async (item: VisualizationListItem) => {
    showLoader('Kopiuję wizualizację', 'Proszę chwilę poczekać...');
    try {
      const reply = await visualizationPost('duplicate', { id: item.id });
      showSnackbar('Kopia utworzona', 'success');
      open(reply.id);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się skopiować wizualizacji.'), 'error');
    } finally {
      hideLoader();
    }
  };

  if (openId) return <VisualizationEditor id={openId} onBack={() => { open(null); }} />;

  return (
    <main className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-atom text-xl uppercase text-[#e5e4e2]"><Box className="h-5 w-5 text-[#d3bb73]" />Wizualizacje</h1>
          <p className="text-sm text-[#e5e4e2]/60">Scena, sprzęt i stoły na rzucie sali — widoki dla klienta, pliki Capture i MAPP 3D dla magazynu.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#e5e4e2]/40" />
            <input className={`${inputClass} w-64 pl-9`} placeholder="Szukaj…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {canCreate && <button type="button" className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Nowa wizualizacja</button>}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><div className="h-6 w-6 animate-spin rounded-full border-b-2 border-[#d3bb73]" /></div>
      ) : unavailable ? (
        <div className={`${cardClass} p-6 text-sm text-[#e5e4e2]/70`}>Wizualizacje nie są jeszcze włączone w bazie (migracja 20261212190000).</div>
      ) : filtered.length === 0 ? (
        <div className={`${cardClass} p-10 text-center text-sm text-[#e5e4e2]/60`}>
          {items.length ? 'Brak wizualizacji pasujących do wyszukiwania.' : canCreate ? 'Nie ma jeszcze wizualizacji — utwórz pierwszą.' : 'Nie ma jeszcze wizualizacji.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => (
            <div key={item.id} className={`${cardClass} flex flex-col overflow-hidden`}>
              <button type="button" onClick={() => open(item.id)} className="block aspect-[5/3] w-full bg-[#eceef2]">
                {item.thumbnail
                  ? <Image src={item.thumbnail} alt={item.name} width={750} height={450} unoptimized className="h-full w-full object-cover" />
                  : <span className="flex h-full items-center justify-center text-sm text-[#1c1f33]/50">Jeszcze nie przeliczona</span>}
              </button>
              <div className="flex flex-1 flex-col gap-1 p-4">
                <button type="button" onClick={() => open(item.id)} className="text-left text-lg font-light text-[#e5e4e2] hover:text-[#d3bb73]">{item.name}</button>
                <p className="text-xs text-[#e5e4e2]/60">{[item.locationName, item.summary].filter(Boolean).join(' · ')}</p>
                {item.offer && <p className="text-xs text-[#e5e4e2]/70">Oferta: {offerLabel(item.offer)}</p>}
                {item.event && <p className="text-xs text-[#e5e4e2]/70">Event: {eventLabel(item.event)}</p>}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 text-xs">
                  {item.upToDate && <span className="flex items-center gap-1 text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />pliki aktualne</span>}
                  {item.shared && <span className="flex items-center gap-1 text-[#d3bb73]"><Link2 className="h-3.5 w-3.5" />link dla klienta</span>}
                  <span className="text-[#e5e4e2]/40">{item.author ? `${item.author} · ` : ''}{new Date(item.updatedAt).toLocaleDateString('pl-PL')}</span>
                  <span className="ml-auto flex gap-1">
                    {canCreate && <button type="button" className={secondaryButton} onClick={() => duplicate(item)} title="Kopiuj"><Copy className="h-4 w-4" /></button>}
                    {item.canEdit && <button type="button" className={dangerButton} onClick={() => remove(item)} title="Usuń"><Trash2 className="h-4 w-4" /></button>}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && <CreateDialog onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); open(id); }} />}
    </main>
  );
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { showSnackbar } = useSnackbar();
  const [locations, setLocations] = useState<LocationWithPlans[]>([]);
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [planId, setPlanId] = useState('');
  const [parts, setParts] = useState<string[]>([]);
  const [offerQuery, setOfferQuery] = useState('');
  const [offers, setOffers] = useState<OfferLink[]>([]);
  const [offer, setOffer] = useState<OfferLink | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    visualizationGet('locations').then((data) => setLocations(data.locations || [])).catch(() => setLocations([]));
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      visualizationGet('links', { q: offerQuery }).then((data) => setOffers(data.offers || [])).catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [offerQuery]);

  const location = locations.find((l) => l.id === locationId);
  const plan = location?.plans.find((p) => p.id === planId);

  const create = async () => {
    if (!name.trim()) { showSnackbar('Podaj nazwę wizualizacji.', 'error'); return; }
    setBusy(true);
    try {
      const reply = await visualizationPost('create', { name, planId: planId || null, parts, offerId: offer?.id ?? null });
      onCreated(reply.id);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się utworzyć wizualizacji.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Nowa wizualizacja">
      <div className="space-y-4">
        <label className="block">
          <span className="text-xs text-[#e5e4e2]/60">Nazwa</span>
          <input autoFocus className={inputClass} value={name} maxLength={200} placeholder="np. Gala firmowa — Hotel Omega" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="text-xs text-[#e5e4e2]/60">Lokalizacja z rzutem obiektu</span>
          <select className={inputClass} value={locationId} onChange={(e) => { setLocationId(e.target.value); const l = locations.find((x) => x.id === e.target.value); setPlanId(l?.plans[0]?.id || ''); setParts(l?.plans[0]?.parts || []); }}>
            <option value="">Bez rzutu (pusta sala)</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          {!locations.length && <span className="mt-1 block text-xs text-[#e5e4e2]/50">Rzuty dodaje się w lokalizacji → „Rzuty obiektu” (najlepiej DXF z częściami sal).</span>}
        </label>
        {location && location.plans.length > 1 && (
          <label className="block">
            <span className="text-xs text-[#e5e4e2]/60">Rzut</span>
            <select className={inputClass} value={planId} onChange={(e) => { setPlanId(e.target.value); setParts(location.plans.find((p) => p.id === e.target.value)?.parts || []); }}>
              {location.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {plan && plan.parts.length > 0 && (
          <div>
            <span className="text-xs text-[#e5e4e2]/60">Sale (zaznaczone łączą się — ściany przesuwne między nimi otwarte)</span>
            <div className="mt-1 flex flex-wrap gap-3">
              {plan.parts.map((part) => (
                <label key={part} className="flex items-center gap-2 text-sm text-[#e5e4e2]">
                  <input type="checkbox" checked={parts.includes(part)} onChange={(e) => setParts(e.target.checked ? [...parts, part] : parts.filter((p) => p !== part))} />{part}
                </label>
              ))}
            </div>
          </div>
        )}
        <div>
          <span className="text-xs text-[#e5e4e2]/60">Oferta (opcjonalnie)</span>
          {offer ? (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm text-[#e5e4e2]">{offerLabel(offer)}</span>
              <button type="button" className={secondaryButton} onClick={() => setOffer(null)}>Zmień</button>
            </div>
          ) : (
            <>
              <input className={inputClass} placeholder="Numer albo tytuł oferty…" value={offerQuery} onChange={(e) => setOfferQuery(e.target.value)} />
              <div className="mt-1 max-h-40 overflow-y-auto">
                {offers.slice(0, 8).map((o) => (
                  <button key={o.id} type="button" onClick={() => setOffer(o)} className="block w-full rounded px-2 py-1 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">{offerLabel(o)}</button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} disabled={busy} onClick={create}><Plus className="h-4 w-4" />Utwórz</button>
        </div>
      </div>
    </Modal>
  );
}
