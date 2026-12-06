'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, CheckCircle2, ChevronRight, Plus } from 'lucide-react';
import { cardClass, primaryButton } from '../social/socialUi';
import VisualizationCreateDialog from './VisualizationCreateDialog';
import { visualizationGet, type VisualizationListItem } from './visualizationsApi';

/*
 * Karta „Wizualizacje” na stronie oferty (CRM; Mac — `OfferVisualizationsCard`): wizualizacje przypięte do oferty
 * i „Nowa wizualizacja” z ofertą przypiętą od razu (nazwa, lokalizacja i sale podpowiedziane z oferty i eventu).
 * Bez dostępu do wizualizacji albo bez migracji karta się nie pokazuje.
 */

export default function OfferVisualizationsPanel({ offerId }: { offerId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<VisualizationListItem[] | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await visualizationGet('list', { offerId });
      setItems(data.visualizations || []);
      setCanCreate(!!data.canCreate);
    } catch {
      setHidden(true);
    }
  }, [offerId]);

  useEffect(() => { load(); }, [load]);

  if (hidden || items === null) return null;
  const open = (id: string) => router.push(`/crm/visualizations?id=${id}`);

  return (
    <div className={`${cardClass} p-6`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-light text-[#e5e4e2]"><Box className="h-5 w-5 text-[#d3bb73]" />Wizualizacje</h2>
        {canCreate && <button type="button" className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Nowa</button>}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-[#e5e4e2]/60">
          {canCreate ? 'Scena, sprzęt i stoły w sali — widoki dla klienta i pliki dla magazynu. Utwórz wizualizację do tej oferty.' : 'Brak wizualizacji do tej oferty.'}
        </p>
      ) : (
        <div className="space-y-1">
          {items.map((item) => (
            <button key={item.id} type="button" onClick={() => open(item.id)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-[#d3bb73]/10">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-[#e5e4e2]">{item.name}</span>
                <span className="block truncate text-xs text-[#e5e4e2]/50">{[item.locationName, item.summary].filter(Boolean).join(' · ')}</span>
              </span>
              {item.upToDate && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-label="pliki aktualne" />}
              <ChevronRight className="h-4 w-4 shrink-0 text-[#e5e4e2]/40" />
            </button>
          ))}
        </div>
      )}
      {creating && (
        <VisualizationCreateDialog
          offerId={offerId}
          existing={items}
          onClose={() => setCreating(false)}
          onCreated={(id) => { setCreating(false); open(id); }}
          onOpen={(id) => { setCreating(false); open(id); }}
        />
      )}
    </div>
  );
}
