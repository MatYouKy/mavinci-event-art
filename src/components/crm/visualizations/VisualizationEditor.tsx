'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Copy, Download, LayoutGrid, Link2, Maximize2, Plus, Redo2, RefreshCw, Search, Send,
  Trash2, Undo2, X,
} from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import {
  FIXTURE_MOUNTS, SCENE_KINDS, SCENE_NUMBER_PARAMS, SPEAKER_STACKS, VISUALIZATION_SCENE_FORMAT, VISUALIZATION_SCENE_VERSION,
  newSceneItem, normalizeDegrees, sceneEquipmentCounts, sceneItemTop, sceneKindInfo, sceneSeats,
  type SceneCatalogItem, type SceneItem, type SceneKind,
} from '@/lib/CRM/visualizations/visualizationScene';
import { cardClass, dangerButton, inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import VisualizationCanvas, { type CanvasView } from './VisualizationCanvas';
import {
  VisualizationCallError, errorText, eventLabel, offerLabel, visualizationGet, visualizationPost,
  type EventLink, type OfferLink, type PlanLines, type VisualizationPayload,
} from './visualizationsApi';

/*
 * Edytor wizualizacji (CRM): rzut obiektu z częściami sal, paleta elementów i sprzęt z katalogu wizualizatora, właściwości
 * zaznaczonego elementu, zapis automatyczny (z wersją sceny), cofanie, rozstawianie stołów, przeliczenie w wizualizatorze
 * (widoki, Capture, MAPP 3D), „Wyślij do magazynu” i link dla klienta. Skróty: Delete — usuń, R / Shift+R — obróć o 15°,
 * strzałki — przesuń o 10 cm (z Shift o 1 m), Cmd/Ctrl+D — powiel, Cmd/Ctrl+Z — cofnij.
 */

type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`).replace(/-/g, '').slice(0, 16);
const metres = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString('pl-PL')} m`;
const label = 'text-xs text-[#e5e4e2]/60';

export default function VisualizationEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const { showSnackbar } = useSnackbar();
  const { showLoader, hideLoader } = useGlobalLoader();
  const [payload, setPayload] = useState<VisualizationPayload | null>(null);
  const [lines, setLines] = useState<PlanLines | null>(null);
  const [items, setItems] = useState<SceneItem[]>([]);
  const [catalog, setCatalog] = useState<Record<string, SceneCatalogItem>>({});
  const [fullCatalog, setFullCatalog] = useState<SceneCatalogItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [picker, setPicker] = useState<{ kind: SceneKind; replace?: string } | null>(null);
  const [tablesOpen, setTablesOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState<'offer' | 'event' | 'send' | null>(null);
  const [name, setName] = useState('');
  const revision = useRef(0);
  const undo = useRef<SceneItem[][]>([]);
  const redo = useRef<SceneItem[][]>([]);
  const latest = useRef<SceneItem[]>([]);
  const saving = useRef<Promise<void> | null>(null);
  const viewRef = useRef<CanvasView | null>(null);
  latest.current = items;

  const load = useCallback(async (keepItems = false) => {
    try {
      const data = (await visualizationGet('get', { id })) as VisualizationPayload;
      setPayload(data);
      setName(data.visualization.name);
      revision.current = data.visualization.revision;
      setCatalog((current) => ({ ...current, ...data.catalog }));
      if (!keepItems) {
        setItems(data.visualization.scene.items);
        undo.current = [];
        redo.current = [];
        setSaveState('saved');
      }
      if (data.plan?.lines) {
        fetch(data.plan.lines).then((r) => (r.ok ? r.json() : null)).then((json) => setLines(json)).catch(() => setLines(null));
      } else {
        setLines(null);
      }
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wczytać wizualizacji.'), 'error');
    }
  }, [id, showSnackbar]);

  useEffect(() => {
    load();
    visualizationGet('catalog').then((data) => setFullCatalog(data.items || [])).catch(() => setFullCatalog([]));
  }, [load]);

  const canEdit = !!payload?.visualization.canEdit && saveState !== 'conflict';
  const viz = payload?.visualization;
  const plan = payload?.plan ?? null;
  const stage = items.find((i) => i.kind === 'stage');
  const stageHeight = stage ? Number(stage.params.height) || 0 : 0;

  // MARK: Zapis

  const save = useCallback(async () => {
    if (saving.current) await saving.current;
    const snapshot = latest.current;
    const run = (async () => {
      setSaveState('saving');
      try {
        const reply = await visualizationPost('update', {
          id, revision: revision.current,
          scene: { format: VISUALIZATION_SCENE_FORMAT, version: VISUALIZATION_SCENE_VERSION, items: snapshot },
        });
        revision.current = reply.revision;
        setSaveState(latest.current === snapshot ? 'saved' : 'dirty');
      } catch (error) {
        if (error instanceof VisualizationCallError && error.status === 409) {
          setSaveState('conflict');
          showSnackbar(error.message, 'error');
        } else {
          setSaveState('error');
          showSnackbar(errorText(error, 'Nie udało się zapisać wizualizacji.'), 'error');
        }
      }
    })();
    saving.current = run;
    await run;
    saving.current = null;
  }, [id, showSnackbar]);

  useEffect(() => {
    if (saveState !== 'dirty') return;
    const timer = setTimeout(() => { save(); }, 1200);
    return () => clearTimeout(timer);
  }, [items, saveState, save]);

  const flush = async () => {
    if (saveState === 'dirty' || saveState === 'error') await save();
    else if (saving.current) await saving.current;
  };

  const apply = useCallback((next: SceneItem[], commit = true) => {
    if (commit) {
      undo.current.push(latest.current);
      if (undo.current.length > 100) undo.current.shift();
      redo.current = [];
    }
    setItems(next);
    setSaveState((s) => (s === 'conflict' ? s : 'dirty'));
  }, []);

  const dragBase = useRef<SceneItem[] | null>(null);
  const onCanvasChange = (next: SceneItem[], commit: boolean) => {
    if (!commit) {
      if (!dragBase.current) dragBase.current = latest.current;
      setItems(next);
      return;
    }
    const base = dragBase.current ?? latest.current;
    dragBase.current = null;
    undo.current.push(base);
    redo.current = [];
    setItems(next);
    setSaveState((s) => (s === 'conflict' ? s : 'dirty'));
  };

  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(latest.current);
    setItems(prev);
    setSaveState('dirty');
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(latest.current);
    setItems(next);
    setSaveState('dirty');
  };

  const update = (itemId: string, patch: Partial<SceneItem> | ((item: SceneItem) => SceneItem)) =>
    apply(latest.current.map((item) => (item.id === itemId ? (typeof patch === 'function' ? patch(item) : { ...item, ...patch }) : item)));
  const remove = (itemId: string) => {
    apply(latest.current.filter((item) => item.id !== itemId));
    setSelectedId(null);
  };
  const duplicate = (itemId: string) => {
    const item = latest.current.find((i) => i.id === itemId);
    if (!item) return;
    const copy = { ...item, id: newId(), x: item.x + 0.5, y: item.y - 0.5, params: { ...item.params } };
    apply([...latest.current, copy]);
    setSelectedId(copy.id);
  };

  // Skróty klawiszowe (poza polami formularzy).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) doRedo(); else doUndo();
        return;
      }
      if (!selectedId || !canEdit) return;
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(selectedId); }
      else if (mod && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicate(selectedId); }
      else if (event.key.toLowerCase() === 'r') { update(selectedId, (i) => ({ ...i, rotation: normalizeDegrees(i.rotation + (event.shiftKey ? -15 : 15)) })); }
      else if (event.key === 'Escape') setSelectedId(null);
      else if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        const step = event.shiftKey ? 1 : 0.1;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
        update(selectedId, (i) => ({ ...i, x: Math.round((i.x + dx) * 1000) / 1000, y: Math.round((i.y + dy) * 1000) / 1000 }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // MARK: Dodawanie elementów

  const add = (kind: SceneKind, entry: SceneCatalogItem | null) => {
    const at = viewRef.current?.center() ?? { x: 0, y: 0 };
    // Nowy element patrzy w stronę widowni (kierunek sceny).
    const rotation = kind === 'stage' ? 0 : stage?.rotation ?? 0;
    const item = newSceneItem(kind, { ...at, rotation }, entry, newId(), stageHeight);
    if (kind === 'table_round' || kind === 'table_rect') {
      item.name = `Stół ${latest.current.filter((i) => i.kind === kind).length + 1}`;
    }
    if (entry) setCatalog((current) => ({ ...current, [entry.equipmentId]: entry }));
    apply([...latest.current, item]);
    setSelectedId(item.id);
  };

  const choose = (kind: SceneKind) => {
    const info = sceneKindInfo(kind);
    if (info.equipmentKind === null) add(kind, null);
    else setPicker({ kind });
  };

  const pick = (entry: SceneCatalogItem) => {
    if (!picker) return;
    if (picker.replace) {
      setCatalog((current) => ({ ...current, [entry.equipmentId]: entry }));
      update(picker.replace, { equipmentId: entry.equipmentId, name: entry.catalog.name });
    } else {
      add(picker.kind, entry);
    }
    setPicker(null);
  };

  const addTables = (count: number, perRow: number, diameter: number, seats: number, gap: number) => {
    const center = viewRef.current?.center() ?? { x: 0, y: 0 };
    const pitch = diameter + 2 * 0.55 + gap;
    const rows = Math.ceil(count / perRow);
    const start = latest.current.filter((i) => i.kind === 'table_round' || i.kind === 'table_rect').length;
    const created: SceneItem[] = [];
    for (let k = 0; k < count; k++) {
      const row = Math.floor(k / perRow);
      const col = k % perRow;
      const item = newSceneItem('table_round', {
        x: center.x + (col - (perRow - 1) / 2) * pitch, y: center.y - (row - (rows - 1) / 2) * pitch, rotation: stage?.rotation ?? 0,
      }, null, newId());
      item.params = { diameter, seats };
      item.name = `Stół ${start + k + 1}`;
      created.push(item);
    }
    apply([...latest.current, ...created]);
    setTablesOpen(false);
  };

  // MARK: Rzut, części sal, powiązania

  const setParts = async (parts: string[]) => {
    if (!plan) return;
    await flush();
    try {
      const reply = await visualizationPost('update', { id, revision: revision.current, planId: plan.id, parts });
      revision.current = reply.revision;
      await load(true);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać sal.'), 'error');
    }
  };

  const rename = async () => {
    const clean = name.trim();
    if (!viz || !clean || clean === viz.name) return;
    try {
      await visualizationPost('update', { id, name: clean });
      await load(true);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić nazwy.'), 'error');
    }
  };

  const link = async (patch: { offerId?: string | null; eventId?: string | null }) => {
    try {
      await visualizationPost('update', { id, ...patch });
      await load(true);
      showSnackbar('Powiązanie zapisane', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zapisać powiązania.'), 'error');
    }
  };

  // MARK: Przeliczenie, magazyn, link

  const build = async () => {
    await flush();
    showLoader('Przeliczam wizualizację', 'Wizualizator liczy pliki dla Capture i MAPP 3D, widoki i model 3D — to może potrwać kilka minut...');
    try {
      const reply = await visualizationPost('build', { id });
      await load(true);
      if (reply.problems?.length) showSnackbar(`Przeliczono z uwagami: ${reply.problems[0]}`, 'warning', 8000);
      else showSnackbar('Wizualizacja przeliczona', 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się przeliczyć wizualizacji.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const send = async (eventId?: string) => {
    showLoader('Wysyłam do magazynu', 'Kopiuję pliki do folderu „Wizualizacja” w plikach eventu...');
    try {
      const reply = await visualizationPost('send', { id, ...(eventId ? { eventId } : {}) });
      await load(true);
      showSnackbar(`Pliki w evencie: folder „${reply.folder}” (${reply.copied})`, 'success');
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się wysłać plików do eventu.'), 'error');
    } finally {
      hideLoader();
    }
  };

  const share = async (enabled: boolean) => {
    try {
      const reply = await visualizationPost('share', { id, enabled });
      await load(true);
      if (reply.shareUrl) {
        await navigator.clipboard?.writeText(reply.shareUrl).catch(() => undefined);
        showSnackbar('Link dla klienta skopiowany', 'success');
      } else {
        showSnackbar('Link wyłączony', 'success');
      }
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się zmienić linku.'), 'error');
    }
  };

  const allCatalog = useMemo(() => {
    const map = { ...catalog };
    for (const item of fullCatalog) map[item.equipmentId] = item;
    return map;
  }, [catalog, fullCatalog]);
  const entries = useMemo(() => Object.fromEntries(Object.values(allCatalog).map((i) => [i.equipmentId, i.catalog])), [allCatalog]);
  const counts = useMemo(() => sceneEquipmentCounts({ format: VISUALIZATION_SCENE_FORMAT, version: 1, items }, entries), [items, entries]);
  const seats = sceneSeats({ format: VISUALIZATION_SCENE_FORMAT, version: 1, items });
  const selected = items.find((i) => i.id === selectedId) || null;

  if (!payload || !viz) {
    return <div className="flex h-64 items-center justify-center"><div className="h-6 w-6 animate-spin rounded-full border-b-2 border-[#d3bb73]" /></div>;
  }

  const saveText = { saved: 'Zapisano', dirty: 'Zmiany…', saving: 'Zapisywanie…', error: 'Nie zapisano', conflict: 'Zmieniona gdzie indziej' }[saveState];
  const files = viz.build?.files || {};
  const heightLimit = plan?.parts.filter((p) => viz.parts.length === 0 || viz.parts.includes(p.name)).map((p) => p.heightM).filter((h): h is number => !!h);
  const ceiling = heightLimit && heightLimit.length ? Math.min(...heightLimit) : null;

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[560px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryButton} onClick={async () => { await flush(); onBack(); }}><ArrowLeft className="h-4 w-4" />Wizualizacje</button>
        <input className={`${inputClass} max-w-xs font-medium`} value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)}
          onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label="Nazwa wizualizacji" />
        <span className={`text-xs ${saveState === 'error' || saveState === 'conflict' ? 'text-red-300' : 'text-[#e5e4e2]/50'}`}>{saveText}</span>
        {saveState === 'conflict' && <button type="button" className={secondaryButton} onClick={() => load()}><RefreshCw className="h-4 w-4" />Wczytaj ponownie</button>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" className={secondaryButton} onClick={doUndo} disabled={!canEdit || !undo.current.length} title="Cofnij (Cmd/Ctrl+Z)"><Undo2 className="h-4 w-4" /></button>
          <button type="button" className={secondaryButton} onClick={doRedo} disabled={!canEdit || !redo.current.length} title="Ponów (Cmd/Ctrl+Shift+Z)"><Redo2 className="h-4 w-4" /></button>
          <button type="button" className={secondaryButton} onClick={() => viewRef.current?.fit()} title="Cały rzut"><Maximize2 className="h-4 w-4" /></button>
          <button type="button" className={primaryButton} onClick={build} disabled={!canEdit || !items.length}><RefreshCw className="h-4 w-4" />Przelicz</button>
          <button type="button" className={secondaryButton} disabled={!viz.upToDate}
            onClick={() => (viz.event || viz.offer ? send() : setLinkOpen('send'))} title={viz.upToDate ? '' : 'Najpierw przelicz wizualizację'}>
            <Send className="h-4 w-4" />Wyślij do magazynu
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        {/* Paleta */}
        <div className={`${cardClass} w-48 shrink-0 space-y-1 overflow-y-auto p-3`}>
          <h3 className="mb-2 font-atom text-sm uppercase text-[#d3bb73]">Dodaj</h3>
          {SCENE_KINDS.map((kind) => (
            <button key={kind.kind} type="button" disabled={!canEdit} onClick={() => choose(kind.kind)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10 disabled:opacity-40">
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: kind.color }} />{kind.label}
            </button>
          ))}
          <button type="button" disabled={!canEdit} onClick={() => setTablesOpen(true)}
            className="mt-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-[#d3bb73] hover:bg-[#d3bb73]/10 disabled:opacity-40">
            <LayoutGrid className="h-4 w-4" />Rozstaw stoły…
          </button>
        </div>

        {/* Rzut */}
        <div className="min-w-0 flex-1">
          <VisualizationCanvas items={items} catalog={allCatalog} plan={plan} lines={lines} parts={viz.parts} selectedId={selectedId}
            readOnly={!canEdit} viewRef={viewRef} onSelect={setSelectedId} onChange={onCanvasChange} />
        </div>

        {/* Właściwości i wyniki */}
        <div className="w-80 shrink-0 space-y-3 overflow-y-auto">
          {selected ? (
            <ItemPanel item={selected} entry={selected.equipmentId ? allCatalog[selected.equipmentId] ?? null : null} canEdit={canEdit}
              ceiling={ceiling} onChange={(patch) => update(selected.id, patch)} onRemove={() => remove(selected.id)}
              onDuplicate={() => duplicate(selected.id)} onEquipment={() => setPicker({ kind: selected.kind, replace: selected.id })} />
          ) : (
            <div className={`${cardClass} space-y-3 p-4`}>
              <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Sala</h3>
              <p className="text-sm text-[#e5e4e2]">{viz.locationName || 'Bez lokalizacji'}{plan ? ` · ${plan.name}` : ''}</p>
              {plan && plan.parts.length > 0 && (
                <div className="space-y-1">
                  <p className={label}>Części sal w wizualizacji (sale łączone — ściany przesuwne między nimi otwarte):</p>
                  {plan.parts.map((part) => (
                    <label key={part.name} className="flex items-center gap-2 text-sm text-[#e5e4e2]">
                      <input type="checkbox" disabled={!canEdit} checked={viz.parts.includes(part.name)}
                        onChange={(e) => setParts(e.target.checked ? [...viz.parts, part.name] : viz.parts.filter((p) => p !== part.name))} />
                      {part.name}{part.heightM ? <span className="text-[#e5e4e2]/50">· wys. {metres(part.heightM)}</span> : null}
                    </label>
                  ))}
                </div>
              )}
              {!plan && <p className="text-xs text-[#e5e4e2]/60">Bez rzutu obiektu — dodaj rzut w lokalizacji („Rzuty obiektu”), żeby ustawić scenę w sali.</p>}
              <div className="space-y-1 border-t border-[#d3bb73]/10 pt-3">
                <p className={label}>Oferta</p>
                <div className="flex items-center gap-2">
                  <span className="flex-1 truncate text-sm text-[#e5e4e2]">{viz.offer ? offerLabel(viz.offer) : '—'}</span>
                  {canEdit && <button type="button" className={secondaryButton} onClick={() => setLinkOpen('offer')}><Link2 className="h-4 w-4" /></button>}
                  {canEdit && viz.offer && <button type="button" className={secondaryButton} onClick={() => link({ offerId: null })}><X className="h-4 w-4" /></button>}
                </div>
                <p className={label}>Event</p>
                <div className="flex items-center gap-2">
                  <span className="flex-1 truncate text-sm text-[#e5e4e2]">{viz.event ? eventLabel(viz.event) : '—'}</span>
                  {canEdit && <button type="button" className={secondaryButton} onClick={() => setLinkOpen('event')}><Link2 className="h-4 w-4" /></button>}
                  {canEdit && viz.event && <button type="button" className={secondaryButton} onClick={() => link({ eventId: null })}><X className="h-4 w-4" /></button>}
                </div>
              </div>
              <div className="space-y-1 border-t border-[#d3bb73]/10 pt-3 text-sm text-[#e5e4e2]">
                <p className={label}>W scenie</p>
                {seats.tables > 0 && <p>{seats.tables} stołów · {seats.seats} miejsc</p>}
                {counts.map((c) => (
                  <p key={c.equipmentId} className={c.owned != null && c.count > c.owned ? 'text-red-300' : ''}>
                    {c.count} × {c.name}{c.owned != null ? <span className="text-[#e5e4e2]/50"> (w magazynie {c.owned})</span> : null}
                  </p>
                ))}
                {!items.length && <p className="text-[#e5e4e2]/60">Dodaj scenę z palety po lewej — wyznacza punkt 0 i kierunek widowni.</p>}
              </div>
            </div>
          )}

          <div className={`${cardClass} space-y-3 p-4`}>
            <div className="flex items-center justify-between">
              <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Pliki i widoki</h3>
              {viz.build && (viz.upToDate
                ? <span className="flex items-center gap-1 text-xs text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />aktualne</span>
                : <span className="flex items-center gap-1 text-xs text-amber-300"><AlertTriangle className="h-3.5 w-3.5" />przelicz ponownie</span>)}
            </div>
            {!viz.build && <p className="text-sm text-[#e5e4e2]/60">„Przelicz” — wizualizator przygotuje widoki 3D, rzut, pliki dla Capture i MAPP 3D.</p>}
            {(['widok_scena', 'widok_calosc', 'rzut_png'] as const).map((key) => files[key]?.url && (
              <a key={key} href={files[key].url!} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-[#eceef2]">
                <Image src={files[key].url!} alt={files[key].label} width={1500} height={900} unoptimized className="h-auto w-full" />
              </a>
            ))}
            {viz.build?.summary?.mapp3d && (
              <p className="text-xs text-[#e5e4e2]/70">
                MAPP 3D: {viz.build.summary.mapp3d.glosniki ?? 0} zestawów, {viz.build.summary.mapp3d.skrzynie ?? 0} skrzyń,
                {' '}{viz.build.summary.mapp3d.powierzchnie?.length ?? 0} powierzchnie, {viz.build.summary.mapp3d.mikrofony?.length ?? 0} mikrofony
                {viz.build.summary.mapp3d.pobor_pradu_230V_A ? ` · ok. ${Math.round(viz.build.summary.mapp3d.pobor_pradu_230V_A)} A (230 V)` : ''}
              </p>
            )}
            {viz.build?.summary?.magazyn?.filter((m) => m.wystarczy === false).map((m) => (
              <p key={m.sprzet} className="flex items-start gap-1 text-xs text-red-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{m.sprzet}: potrzeba {m.uzyte}, w magazynie {m.w_magazynie}</p>
            ))}
            {viz.build?.problems?.map((p) => (
              <p key={p} className="flex items-start gap-1 text-xs text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{p}</p>
            ))}
            {Object.entries(files).filter(([key]) => !key.startsWith('obrot_')).map(([key, file]) => file.url && (
              <a key={key} href={file.url} download={file.name} className="flex items-center gap-2 text-sm text-[#d3bb73] hover:underline">
                <Download className="h-4 w-4 shrink-0" />{file.label}
              </a>
            ))}
            {viz.sentToEventAt && <p className="text-xs text-[#e5e4e2]/60">Wysłane do magazynu {new Date(viz.sentToEventAt).toLocaleString('pl-PL')}</p>}
          </div>

          <div className={`${cardClass} space-y-2 p-4`}>
            <h3 className="font-atom text-sm uppercase text-[#d3bb73]">Link dla klienta</h3>
            <p className="text-xs text-[#e5e4e2]/60">Widoki z ostatniego przeliczenia, rzut i model 3D (na iPhonie — w rozszerzonej rzeczywistości), bez logowania.</p>
            {viz.shareUrl ? (
              <>
                <div className="flex items-center gap-2">
                  <input readOnly className={inputClass} value={viz.shareUrl} onFocus={(e) => e.target.select()} />
                  <button type="button" className={secondaryButton} onClick={() => navigator.clipboard?.writeText(viz.shareUrl!).then(() => showSnackbar('Skopiowano', 'success'))}><Copy className="h-4 w-4" /></button>
                </div>
                {canEdit && <button type="button" className={dangerButton} onClick={() => share(false)}>Wyłącz link</button>}
              </>
            ) : (
              canEdit && <button type="button" className={secondaryButton} disabled={!viz.build} onClick={() => share(true)}><Link2 className="h-4 w-4" />Utwórz link</button>
            )}
          </div>
        </div>
      </div>

      {picker && (
        <CatalogPicker kind={picker.kind} items={fullCatalog} onPick={pick} onClose={() => setPicker(null)} />
      )}
      {tablesOpen && <TablesDialog onClose={() => setTablesOpen(false)} onAdd={addTables} />}
      {linkOpen && (
        <LinkDialog
          mode={linkOpen}
          onClose={() => setLinkOpen(null)}
          onOffer={(offer) => { setLinkOpen(null); link({ offerId: offer.id }); }}
          onEvent={(event) => {
            const mode = linkOpen;
            setLinkOpen(null);
            if (mode === 'send') send(event.id); else link({ eventId: event.id });
          }}
        />
      )}
    </div>
  );
}

// MARK: Właściwości elementu

function ItemPanel({ item, entry, canEdit, ceiling, onChange, onRemove, onDuplicate, onEquipment }: {
  item: SceneItem; entry: SceneCatalogItem | null; canEdit: boolean; ceiling: number | null;
  onChange: (patch: Partial<SceneItem>) => void; onRemove: () => void; onDuplicate: () => void; onEquipment: () => void;
}) {
  const info = sceneKindInfo(item.kind);
  const top = sceneItemTop(item, entry?.catalog ?? null);
  const numberField = (labelText: string, value: number, onValue: (v: number) => void, step = 0.05, unit = 'm') => (
    <label className="block">
      <span className={label}>{labelText}{unit ? ` [${unit}]` : ''}</span>
      <input type="number" step={step} disabled={!canEdit} className={inputClass} value={Number.isFinite(value) ? value : 0}
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onValue(v); }} />
    </label>
  );
  const setParam = (key: string, value: number | string | boolean) => onChange({ params: { ...item.params, [key]: value } });
  return (
    <div className={`${cardClass} space-y-3 p-4`}>
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-sm" style={{ background: info.color }} />
        <h3 className="font-atom text-sm uppercase text-[#d3bb73]">{info.label}</h3>
      </div>
      <label className="block">
        <span className={label}>Nazwa</span>
        <input className={inputClass} disabled={!canEdit} value={item.name} maxLength={120} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      {info.equipmentKind !== null && (
        <div>
          <span className={label}>Sprzęt</span>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-sm text-[#e5e4e2]">{entry?.catalog.name || 'Sprzęt usunięty z magazynu'}</span>
            {canEdit && <button type="button" className={secondaryButton} onClick={onEquipment}>Zmień</button>}
          </div>
          {entry?.fallback && <p className="mt-1 text-xs text-amber-300">Bez wpisu „Wizualizacja” na karcie — prostopadłościan z wymiarów karty.</p>}
          {entry?.catalog.size_m && (
            <p className="mt-1 text-xs text-[#e5e4e2]/50">{entry.catalog.size_m.w} × {entry.catalog.size_m.d} × {entry.catalog.size_m.h} m{entry.hasModel ? ' · model 3D' : ''}</p>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {numberField('X', item.x, (v) => onChange({ x: v }))}
        {numberField('Y', item.y, (v) => onChange({ y: v }))}
        {numberField('Kierunek', item.rotation, (v) => onChange({ rotation: normalizeDegrees(v) }), 1, '°')}
        {!['stage', 'table_round', 'table_rect', 'dance_floor', 'lift'].includes(item.kind) &&
          numberField(item.kind === 'truss' ? 'Wysokość (środek)' : 'Wysokość podstawy', item.z, (v) => onChange({ z: v }))}
        {item.kind === 'speaker' && numberField('Pochylenie', item.tilt, (v) => onChange({ tilt: v }), 1, '°')}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(SCENE_NUMBER_PARAMS[item.kind] || []).map((spec) => (
          <label key={spec.key} className="block">
            <span className={label}>{spec.label}{spec.unit ? ` [${spec.unit}]` : ''}</span>
            <input type="number" min={spec.min} max={spec.max} step={item.kind === 'stage' && entry?.catalog.size_m && (spec.key === 'width' || spec.key === 'depth')
              ? (spec.key === 'width' ? entry.catalog.size_m.w : entry.catalog.size_m.d) : spec.step}
              disabled={!canEdit} className={inputClass} value={Number(item.params[spec.key] ?? spec.min)}
              onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setParam(spec.key, Math.min(spec.max, Math.max(spec.min, v))); }} />
          </label>
        ))}
      </div>
      {item.kind === 'stage' && (
        <label className="flex items-center gap-2 text-sm text-[#e5e4e2]">
          <input type="checkbox" disabled={!canEdit} checked={item.params.skirt !== false} onChange={(e) => setParam('skirt', e.target.checked)} />Wysłona
        </label>
      )}
      {item.kind === 'fixture' && (
        <label className="block">
          <span className={label}>Mocowanie</span>
          <select className={inputClass} disabled={!canEdit} value={String(item.params.mount || 'standing')} onChange={(e) => setParam('mount', e.target.value)}>
            {FIXTURE_MOUNTS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      )}
      {item.kind === 'speaker' && (
        <label className="block">
          <span className={label}>Ustawienie</span>
          <select className={inputClass} disabled={!canEdit} value={String(item.params.stack || 'ground')} onChange={(e) => setParam('stack', e.target.value)}>
            {SPEAKER_STACKS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      )}
      <p className={`text-xs ${ceiling && top > ceiling - 0.1 ? 'text-red-300' : 'text-[#e5e4e2]/50'}`}>
        Góra elementu: {metres(top)}{ceiling ? ` · sufit ${metres(ceiling)}` : ''}
      </p>
      {canEdit && (
        <div className="flex gap-2">
          <button type="button" className={secondaryButton} onClick={onDuplicate}><Copy className="h-4 w-4" />Powiel</button>
          <button type="button" className={dangerButton} onClick={onRemove}><Trash2 className="h-4 w-4" />Usuń</button>
        </div>
      )}
    </div>
  );
}

// MARK: Wybór sprzętu

function CatalogPicker({ kind, items, onPick, onClose }: {
  kind: SceneKind; items: SceneCatalogItem[]; onPick: (entry: SceneCatalogItem) => void; onClose: () => void;
}) {
  const info = sceneKindInfo(kind);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<SceneCatalogItem[]>([]);
  const list = items.filter((item) => (info.equipmentKind === 'any' || item.kind === info.equipmentKind)
    && `${item.catalog.name} ${item.catalog.brand ?? ''} ${item.catalog.model ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => {
    if (info.equipmentKind !== 'any' || query.trim().length < 2) { setFound([]); return; }
    const timer = setTimeout(() => {
      visualizationGet('equipment', { q: query }).then((data) => setFound(data.items || [])).catch(() => setFound([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [query, info.equipmentKind]);
  const rows = [...list, ...found.filter((f) => !list.some((l) => l.equipmentId === f.equipmentId))];
  return (
    <Modal open onClose={onClose} title={`${info.label} — sprzęt`}>
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#e5e4e2]/40" />
          <input autoFocus className={`${inputClass} pl-9`} placeholder="Szukaj w magazynie…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {rows.map((item) => (
            <button key={item.equipmentId} type="button" onClick={() => onPick(item)}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">
              <span>{item.catalog.name}{item.fallback ? <span className="ml-2 text-xs text-amber-300">bez wpisu „Wizualizacja”</span> : null}</span>
              <span className="shrink-0 text-xs text-[#e5e4e2]/50">{item.catalog.quantity_owned ?? '?'} szt.</span>
            </button>
          ))}
          {!rows.length && (
            <p className="px-3 py-6 text-center text-sm text-[#e5e4e2]/60">
              {info.equipmentKind === 'any' ? 'Wpisz co najmniej 2 litery nazwy sprzętu.' : `Brak sprzętu tego rodzaju w katalogu wizualizatora — dodaj wpis „Wizualizacja” na karcie sprzętu.`}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

// MARK: Rozstawianie stołów

function TablesDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (count: number, perRow: number, diameter: number, seats: number, gap: number) => void }) {
  const [count, setCount] = useState(10);
  const [perRow, setPerRow] = useState(4);
  const [diameter, setDiameter] = useState(1.8);
  const [seats, setSeats] = useState(10);
  const [gap, setGap] = useState(0.8);
  const field = (text: string, value: number, set: (v: number) => void, step: number, min: number, max: number) => (
    <label className="block">
      <span className={label}>{text}</span>
      <input type="number" className={inputClass} value={value} step={step} min={min} max={max} onChange={(e) => set(Math.min(max, Math.max(min, Number(e.target.value) || min)))} />
    </label>
  );
  return (
    <Modal open onClose={onClose} title="Rozstaw stoły okrągłe">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          {field('Liczba stołów', count, setCount, 1, 1, 100)}
          {field('W rzędzie', perRow, setPerRow, 1, 1, 20)}
          {field('Średnica [m]', diameter, setDiameter, 0.1, 0.6, 3)}
          {field('Miejsca przy stole', seats, setSeats, 1, 0, 16)}
          {field('Przejście między krzesłami [m]', gap, setGap, 0.1, 0.4, 5)}
        </div>
        <p className="text-xs text-[#e5e4e2]/60">Stoły pojawią się w środku widoku — potem przesuniesz je pojedynczo.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} onClick={() => onAdd(count, perRow, diameter, seats, gap)}><Plus className="h-4 w-4" />Dodaj stoły</button>
        </div>
      </div>
    </Modal>
  );
}

// MARK: Oferta / event

function LinkDialog({ mode, onClose, onOffer, onEvent }: {
  mode: 'offer' | 'event' | 'send'; onClose: () => void; onOffer: (offer: OfferLink) => void; onEvent: (event: EventLink) => void;
}) {
  const [query, setQuery] = useState('');
  const [offers, setOffers] = useState<OfferLink[]>([]);
  const [events, setEvents] = useState<EventLink[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      visualizationGet('links', { q: query }).then((data) => { setOffers(data.offers || []); setEvents(data.events || []); }).catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  const title = mode === 'offer' ? 'Przypnij do oferty' : mode === 'event' ? 'Przypnij do eventu' : 'Wyślij do magazynu — wybierz event';
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-3">
        <input autoFocus className={inputClass} placeholder={mode === 'offer' ? 'Numer albo tytuł oferty…' : 'Nazwa eventu…'} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {mode === 'offer'
            ? offers.map((offer) => (
              <button key={offer.id} type="button" onClick={() => onOffer(offer)} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">{offerLabel(offer)}</button>
            ))
            : events.map((event) => (
              <button key={event.id} type="button" onClick={() => onEvent(event)} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10">{eventLabel(event)}</button>
            ))}
        </div>
      </div>
    </Modal>
  );
}
