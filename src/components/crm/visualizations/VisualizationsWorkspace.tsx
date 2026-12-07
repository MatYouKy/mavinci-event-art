'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Box, CheckCircle2, Copy, Link2, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import { cardClass, dangerButton, inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import DecorLibrary from './DecorLibrary';
import VisualizationCreateDialog from './VisualizationCreateDialog';
import VisualizationEditor from './VisualizationEditor';
import VisualizationHint from './VisualizationHint';
import {
  errorText, eventLabel, offerLabel, visualizationGet, visualizationPost, type VisualizationListItem,
} from './visualizationsApi';

/*
 * Strefa sprzedawcy → „Wizualizacje”: lista wizualizacji (widok, sala, oferta / event, stan plików, link) i nowa wizualizacja
 * (`VisualizationCreateDialog`: nazwa, lokalizacja, rzut i sale albo wymiary sali). Ofertę przypina się w edytorze albo
 * tworząc wizualizację z karty „Wizualizacje” na stronie oferty. `?id=…` otwiera edytor. Zakładka „Kompozycje”
 * (`?tab=kompozycje`, `DecorLibrary`) — biblioteka kompozycji dekoracji stołów i sprzęt do kompozycji.
 */

export default function VisualizationsWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get('id');
  const tab = params.get('tab') === 'kompozycje' ? 'decor' : 'list';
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
    if (!openId && tab === 'list') load();
  }, [load, openId, tab]);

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

  const tabs = (
    <div className="flex gap-1 rounded-lg bg-[#0f1119]/60 p-1 text-sm">
      {([['list', 'Wizualizacje', Box, '/crm/visualizations'], ['decor', 'Kompozycje', Sparkles, '/crm/visualizations?tab=kompozycje']] as const).map(([key, text, Icon, href]) => (
        <button key={key} type="button" onClick={() => router.push(href)}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 ${tab === key ? 'bg-[#d3bb73] text-[#1c1f33]' : 'text-[#e5e4e2]/70 hover:text-[#e5e4e2]'}`}>
          <Icon className="h-4 w-4" />{text}
        </button>
      ))}
    </div>
  );

  if (tab === 'decor') {
    return (
      <main className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-2 font-atom text-xl uppercase text-[#e5e4e2]"><Sparkles className="h-5 w-5 text-[#d3bb73]" />Kompozycje</h1>
          {tabs}
        </div>
        <DecorLibrary />
      </main>
    );
  }

  return (
    <main className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-atom text-xl uppercase text-[#e5e4e2]"><Box className="h-5 w-5 text-[#d3bb73]" />Wizualizacje</h1>
          <p className="text-sm text-[#e5e4e2]/60">Scena, sprzęt i stoły na rzucie sali — widoki dla klienta, pliki Capture i MAPP 3D dla magazynu.</p>
        </div>
        <div className="flex items-center gap-2">
          {tabs}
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
        <div className={`${cardClass} flex min-h-[40vh] flex-col items-center justify-center gap-3 p-10 text-center text-sm text-[#e5e4e2]/60`}>
          <Box className="h-10 w-10 text-[#e5e4e2]/30" />
          <p className="text-lg font-light text-[#e5e4e2]/80">{items.length ? 'Brak wyników' : 'Nie ma jeszcze wizualizacji'}</p>
          <p>{items.length ? 'Brak wizualizacji pasujących do wyszukiwania.' : canCreate ? 'Utwórz pierwszą — „Nowa wizualizacja”.' : ''}</p>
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
                    {canCreate && (
                      <VisualizationHint title="Kopiuj" text="Kopia „… (kopia)” z tą samą salą, sceną i powiązaniami — bez przeliczonych plików.">
                        <button type="button" aria-label="Kopiuj" className={secondaryButton} onClick={() => duplicate(item)}><Copy className="h-4 w-4" /></button>
                      </VisualizationHint>
                    )}
                    {item.canEdit && (
                      <VisualizationHint title="Usuń" text="Usuwa wizualizację (z pytaniem).">
                        <button type="button" aria-label="Usuń" className={dangerButton} onClick={() => remove(item)}><Trash2 className="h-4 w-4" /></button>
                      </VisualizationHint>
                    )}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && (
        <VisualizationCreateDialog
          existing={items}
          onClose={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); open(id); }}
          onOpen={(id) => { setCreating(false); open(id); }}
        />
      )}
    </main>
  );
}
