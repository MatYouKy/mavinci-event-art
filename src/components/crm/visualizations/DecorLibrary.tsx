'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, Feather, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import Popover from '@/components/UI/Tooltip';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  DECOR_FEATHER_COLORS, DECOR_TEMPLATES, decorBom, decorTemplateInfo, type DecorComposition, type DecorShape, type DecorTemplate,
} from '@/lib/CRM/visualizations/visualizationDecor';
import type { SceneCatalogItem } from '@/lib/CRM/visualizations/visualizationScene';
import { cardClass, dangerButton, inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import DecorComposer, { DecorThumbnail, type DecorComposerResult } from './DecorComposer';
import VisualizationHint from './VisualizationHint';
import { errorText, visualizationGet, visualizationPost } from './visualizationsApi';

/*
 * Wizualizacje → „Kompozycje” (CRM; Mac — `VisualizationDecorViews.swift`): biblioteka kompozycji dekoracji stołów
 * (wazon albo świecznik i pióra — konfigurator `DecorComposer`), które w edytorze wizualizacji stawia się na stołach,
 * i „Sprzęt do kompozycji” — kształty sprzętu z magazynu (szablon bryły, wysokość / długość pióra, największa średnica,
 * kolor piór; zmienia administrator albo „Magazyn — zarządzanie”). Migracja 20261212230000. Kompozycje — siatka szkiców 3D
 * (`DecorThumbnail`), opis i sprzęt z magazynu w dymku pod ikoną oka (u395).
 */

export interface DecorData {
  shapes: DecorShape[];
  compositions: DecorComposition[];
  catalog: Record<string, SceneCatalogItem>;
  canCreate: boolean;
  canManageShapes: boolean;
  unavailable: boolean;
}

const label = 'text-xs text-[#e5e4e2]/60';
const cm = (v: number | null) => (v == null ? '—' : `${Math.round(v * 1000) / 10} cm`);

export default function DecorLibrary() {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const { showConfirm } = useDialog();
  const [data, setData] = useState<DecorData | null>(null);
  const [composer, setComposer] = useState<{ composition: DecorComposition | null } | null>(null);
  const [shapeEdit, setShapeEdit] = useState<{ equipmentId: string; name: string; shape: DecorShape | null } | null>(null);
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await visualizationGet('decor'));
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się pobrać kompozycji.'), 'error');
    }
  }, [showSnackbar]);

  useEffect(() => { load(); }, [load]);

  const saveComposition = async (result: DecorComposerResult, id: string | null) => {
    setComposer(null);
    showLoader('Zapisuję kompozycję', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('composition_save', { id, name: result.name, config: result.config });
      await load();
      showSnackbar(id ? 'Kompozycja zmieniona' : 'Kompozycja zapisana w bibliotece', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać kompozycji.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const removeComposition = async (c: DecorComposition) => {
    if (!(await showConfirm(`Usunąć kompozycję „${c.name}” z biblioteki? Wizualizacje, w których ją postawiono, się nie zmienią.`, 'Usuń kompozycję'))) return;
    showLoader('Usuwam kompozycję', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('composition_delete', { id: c.id });
      await load();
      showSnackbar('Kompozycja usunięta', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się usunąć kompozycji.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const saveShape = async (equipmentId: string, fields: ShapeFields) => {
    setShapeEdit(null);
    showLoader('Zapisuję kształt sprzętu', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('decor_shape_save', { equipmentId, ...fields });
      await load();
      showSnackbar('Kształt sprzętu zapisany', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać kształtu sprzętu.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const removeShape = async (shape: DecorShape) => {
    if (!(await showConfirm(`Usunąć kształt sprzętu „${shape.name}”? Nie będzie go w konfiguratorze; zapisane kompozycje się nie zmienią.`, 'Usuń kształt'))) return;
    showLoader('Usuwam kształt sprzętu', 'Proszę chwilę poczekać...');
    try {
      await visualizationPost('decor_shape_delete', { equipmentId: shape.equipmentId });
      await load();
      showSnackbar('Kształt sprzętu usunięty', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się usunąć kształtu sprzętu.'), 'error');
    } finally {
      hideLoader();
    }
  };

  if (!data) return <div className="flex justify-center py-12"><div className="h-6 w-6 animate-spin rounded-full border-b-2 border-[#d3bb73]" /></div>;
  if (data.unavailable) {
    return <div className={`${cardClass} p-6 text-sm text-[#e5e4e2]/70`}>Kompozycje dekoracji nie są jeszcze włączone w bazie (migracja 20261212230000).</div>;
  }
  const owned = new Map(data.shapes.map((s) => [s.equipmentId, s.owned]));

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#e5e4e2]/60">Wazony i świeczniki z piórami z magazynu — w edytorze wizualizacji stawia się je na stołach jednym kliknięciem.</p>
          {data.canCreate && (
            <button type="button" className={primaryButton} onClick={() => setComposer({ composition: null })}><Plus className="h-4 w-4" />Nowa kompozycja</button>
          )}
        </div>
        {data.compositions.length === 0 ? (
          <div className={`${cardClass} flex min-h-[24vh] flex-col items-center justify-center gap-3 p-10 text-center text-sm text-[#e5e4e2]/60`}>
            <Sparkles className="h-10 w-10 text-[#e5e4e2]/30" />
            <p className="text-lg font-light text-[#e5e4e2]/80">Nie ma jeszcze kompozycji</p>
            <p>{data.canCreate ? 'Ułóż pierwszą — „Nowa kompozycja”.' : ''}</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {data.compositions.map((c) => (
              <div key={c.id} className={`${cardClass} flex flex-col overflow-hidden`}>
                <button type="button" disabled={!c.canEdit} onClick={() => setComposer({ composition: c })} aria-label={`Zmień: ${c.name}`}
                  className="block aspect-[4/3] w-full disabled:cursor-default">
                  <DecorThumbnail config={c.config} alt={c.name} className="h-full w-full" />
                </button>
                <div className="flex items-center gap-1 p-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-[#e5e4e2]" title={c.name}>{c.name}</span>
                  <Popover openOn="auto" placement="top" offset={8} maxWidth={320} ariaLabel={`Szczegóły: ${c.name}`}
                    trigger={<span className="flex h-8 w-8 items-center justify-center rounded-md text-[#e5e4e2]/70 hover:bg-[#d3bb73]/10 hover:text-[#d3bb73]"><Eye className="h-4 w-4" /></span>}>
                    <p className="flex items-center gap-1.5 font-medium text-[#e5e4e2]"><Sparkles className="h-3.5 w-3.5 text-[#d3bb73]" />{c.name}</p>
                    <p className="mt-0.5 text-xs text-[#e5e4e2]/70">{c.summary}</p>
                    <ul className="mt-1.5 space-y-0.5 text-xs text-[#e5e4e2]/90">
                      {decorBom(c.config).map((line) => {
                        const have = owned.get(line.equipmentId);
                        return (
                          <li key={line.equipmentId}>
                            {line.count} × {line.name}
                            <span className="text-[#e5e4e2]/50">{typeof have === 'number' ? ` (w magazynie ${have})` : ''}</span>
                          </li>
                        );
                      })}
                    </ul>
                    {c.author && <p className="mt-1.5 text-[11px] text-[#e5e4e2]/50">{c.author}</p>}
                  </Popover>
                  {c.canEdit && (
                    <span className="flex gap-1">
                      <VisualizationHint title="Zmień" text="Konfigurator kompozycji. Wizualizacje, w których ją postawiono, mają własną kopię.">
                        <button type="button" aria-label="Zmień" className={secondaryButton} onClick={() => setComposer({ composition: c })}><Pencil className="h-4 w-4" /></button>
                      </VisualizationHint>
                      <VisualizationHint title="Usuń" text="Usuwa kompozycję z biblioteki (z pytaniem).">
                        <button type="button" aria-label="Usuń" className={dangerButton} onClick={() => { void removeComposition(c); }}><Trash2 className="h-4 w-4" /></button>
                      </VisualizationHint>
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={`${cardClass} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-atom text-sm uppercase text-[#d3bb73]">Sprzęt do kompozycji</h2>
            <p className="text-xs text-[#e5e4e2]/60">Kształt bryły dla sprzętu z magazynu. Wysokość i długość pióra — z karty sprzętu, chyba że wpiszesz inną.</p>
          </div>
          {data.canManageShapes && (
            <button type="button" className={secondaryButton} onClick={() => setSearching(true)}><Plus className="h-4 w-4" />Dodaj sprzęt…</button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-[#e5e4e2]/50">
              <tr><th className="py-1 pr-3 font-normal">Sprzęt</th><th className="py-1 pr-3 font-normal">Kształt</th><th className="py-1 pr-3 font-normal">Wysokość / długość</th>
                <th className="py-1 pr-3 font-normal">Największa średnica</th><th className="py-1 pr-3 font-normal">W magazynie</th><th /></tr>
            </thead>
            <tbody>
              {data.shapes.map((s) => (
                <tr key={s.equipmentId} className="border-t border-[#d3bb73]/10 text-[#e5e4e2]">
                  <td className="py-1.5 pr-3">
                    <span className="flex items-center gap-2">
                      {s.template === 'feather' && <span className="h-3 w-3 shrink-0 rounded-full border border-[#e5e4e2]/30" style={{ background: s.color ?? '#f6f3ec' }} />}
                      {s.name}
                    </span>
                    {s.note && <span className="block text-[11px] text-[#e5e4e2]/50">{s.note}</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-[#e5e4e2]/80">{decorTemplateInfo(s.template).label}</td>
                  <td className="py-1.5 pr-3">{cm(s.template === 'feather' ? s.length : s.height)}</td>
                  <td className="py-1.5 pr-3">{s.template === 'feather' ? '—' : cm(s.diameter)}</td>
                  <td className="py-1.5 pr-3">{s.owned ?? '—'}</td>
                  <td className="py-1.5 text-right">
                    {data.canManageShapes && (
                      <span className="inline-flex gap-1">
                        <button type="button" aria-label="Zmień" className={secondaryButton} onClick={() => setShapeEdit({ equipmentId: s.equipmentId, name: s.name, shape: s })}><Pencil className="h-4 w-4" /></button>
                        <button type="button" aria-label="Usuń" className={dangerButton} onClick={() => { void removeShape(s); }}><Trash2 className="h-4 w-4" /></button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {!data.shapes.length && (
                <tr><td colSpan={6} className="py-4 text-center text-xs text-[#e5e4e2]/50">Brak sprzętu z kształtem — „Dodaj sprzęt…”.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {composer && (
        <DecorComposer title={composer.composition ? `Kompozycja „${composer.composition.name}”` : 'Nowa kompozycja'} shapes={data.shapes}
          initial={composer.composition?.config ?? null} initialName={composer.composition?.name ?? ''} mode="library" canSaveLibrary
          onClose={() => setComposer(null)} onSave={(result) => { void saveComposition(result, composer.composition?.id ?? null); }} />
      )}
      {searching && (
        <EquipmentSearch onClose={() => setSearching(false)}
          onPick={(item) => { setSearching(false); setShapeEdit({ equipmentId: item.equipmentId, name: item.catalog.name, shape: data.shapes.find((s) => s.equipmentId === item.equipmentId) ?? null }); }} />
      )}
      {shapeEdit && (
        <ShapeDialog name={shapeEdit.name} shape={shapeEdit.shape} onClose={() => setShapeEdit(null)}
          onSave={(fields) => { void saveShape(shapeEdit.equipmentId, fields); }} />
      )}
    </div>
  );
}

interface ShapeFields { template: DecorTemplate; sizeCm: number | null; diameterCm: number | null; color: string | null; note: string | null }

function ShapeDialog({ name, shape, onClose, onSave }: { name: string; shape: DecorShape | null; onClose: () => void; onSave: (fields: ShapeFields) => void }) {
  const [template, setTemplate] = useState<DecorTemplate>(shape?.template ?? 'vase_spiral');
  const [size, setSize] = useState(shape?.ownSize ? String(Math.round(shape.ownSize * 1000) / 10) : '');
  const [diameter, setDiameter] = useState(shape?.diameter ? String(Math.round(shape.diameter * 1000) / 10) : '');
  const [color, setColor] = useState(shape?.color ?? DECOR_FEATHER_COLORS[0].value);
  const [note, setNote] = useState(shape?.note ?? '');
  const feather = template === 'feather';
  const parse = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);
  return (
    <Modal open onClose={onClose} title="Kształt sprzętu">
      <div className="space-y-3">
        <p className="text-sm text-[#e5e4e2]">{name}</p>
        <label className="block">
          <span className={label}>Kształt</span>
          <select className={inputClass} value={template} onChange={(e) => setTemplate(e.target.value as DecorTemplate)}>
            {DECOR_TEMPLATES.map((t) => <option key={t.template} value={t.template}>{t.label}</option>)}
          </select>
          <span className="mt-1 block text-[11px] text-[#e5e4e2]/50">{decorTemplateInfo(template).hint}</span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={label}>{feather ? 'Długość pióra [cm]' : 'Wysokość [cm]'}</span>
            <input className={inputClass} inputMode="decimal" placeholder={shape ? `z karty: ${feather ? cm(shape.length) : cm(shape.height)}` : 'z karty sprzętu'} value={size}
              onChange={(e) => setSize(e.target.value)} />
          </label>
          {feather ? (
            <label className="block">
              <span className={label}>Kolor piór</span>
              <span className="flex items-center gap-2">
                <select className={inputClass} value={DECOR_FEATHER_COLORS.some((c) => c.value === color) ? color : ''} onChange={(e) => { if (e.target.value) setColor(e.target.value); }}>
                  {DECOR_FEATHER_COLORS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  {!DECOR_FEATHER_COLORS.some((c) => c.value === color) && <option value="">Własny</option>}
                </select>
                <input type="color" className="h-9 w-12 shrink-0 cursor-pointer rounded border border-[#d3bb73]/20 bg-transparent" value={color} onChange={(e) => setColor(e.target.value)} />
              </span>
            </label>
          ) : (
            <label className="block">
              <span className={label}>Największa średnica [cm]</span>
              <input className={inputClass} inputMode="decimal" placeholder="z proporcji kształtu" value={diameter} onChange={(e) => setDiameter(e.target.value)} />
            </label>
          )}
        </div>
        {!feather && <p className="text-[11px] text-[#e5e4e2]/50">Największa średnica: czasza albo wylot wazonu, podstawa świecznika — od niej zależy, ile miejsca zajmuje na stole.</p>}
        <label className="block">
          <span className={label}>Notatka</span>
          <input className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton}
            onClick={() => onSave({ template, sizeCm: parse(size), diameterCm: feather ? null : parse(diameter), color: feather ? color : null, note: note.trim() || null })}>
            Zapisz
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EquipmentSearch({ onClose, onPick }: { onClose: () => void; onPick: (item: SceneCatalogItem) => void }) {
  const { showSnackbar } = useSnackbar();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SceneCatalogItem[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setItems([]); return undefined; }
    const timer = setTimeout(() => {
      visualizationGet('equipment', { q }).then((data) => setItems(data.items || []))
        .catch((error) => showSnackbar(errorText(error, 'Nie udało się wyszukać sprzętu.'), 'error'));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, showSnackbar]);
  return (
    <Modal open onClose={onClose} title="Sprzęt do kompozycji">
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#e5e4e2]/40" />
          <input autoFocus className={`${inputClass} pl-9`} placeholder="Szukaj w magazynie… (np. wazon, pióro)" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {items.map((item) => (
            <button key={item.equipmentId} type="button" onClick={() => onPick(item)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">
              <Feather className="h-4 w-4 shrink-0 text-[#d3bb73]" />
              <span className="flex-1 truncate">{item.catalog.name}</span>
              {item.catalog.size_m && <span className="text-xs text-[#e5e4e2]/50">{Math.round(item.catalog.size_m.h * 100)} cm</span>}
            </button>
          ))}
          {query.trim().length >= 2 && !items.length && <p className="px-3 py-4 text-center text-xs text-[#e5e4e2]/50">Nic nie pasuje do „{query}”.</p>}
        </div>
      </div>
    </Modal>
  );
}
