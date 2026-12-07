'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { AlertTriangle, Download, LayoutGrid, Layers, PenLine, Pencil, Plus, Ruler, Trash2, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import {
  LOCATION_PLAN_EXTENSIONS, LOCATION_PLAN_HINT, LOCATION_PLAN_MAX_MB, LOCATION_PLAN_SCALE_MAX, LOCATION_PLAN_SCALE_MIN,
  layoutRoomSource, locationPlanExtensionOk, locationPlanScale, locationPlanSummary, type LocationPlan,
} from '@/lib/CRM/locations/locationPlans';
import type { LayoutDrawing, SplitPart } from '@/lib/CRM/locations/roomLayout';
import PlanDrawingEditor from './PlanDrawingEditor';
import RoomLayoutEditor, { type LayoutRoomInfo } from './RoomLayoutEditor';
import { metres } from './planCanvas';

/*
 * Lokalizacja → „Rzuty i układ sal” (u377, od u412 w trzech częściach — `docs/wizualizator.md` → „Rzuty i układ sal”):
 * * Rzuty sal — rzut każdej sali osobno (DXF, DWG, PDF; przeciągnięty na salę albo z materiałów sali) z obrysem sali
 *   („Obrys sali”); sala bez rzutu wchodzi do układu jako prostokąt z wymiarów.
 * * Układy sal — sale ustawione obok siebie z ścianami przesuwnymi na stykach (`RoomLayoutEditor`); wizualizator składa z nich
 *   rzut obiektu z częściami sal, który wybiera się w wizualizacji.
 * * Rzuty obiektu — rzut od hotelu albo architekta; „Podziel na sale” (`PlanDrawingEditor`) — sale i ściany przesuwne
 *   narysowane na rzucie (bez warstw CZESCI_SAL i PODZIAL w pliku).
 * Zmiany: administrator albo „Lokalizacje — zarządzanie”. Serwer: `/bridge/native/v1/location-plans`. PDF bez opisanych
 * wymiarów: sekcja pyta o skalę rysunku (1:N) i wgrywa plik ponownie. Mac — `LocationPlansSection.swift`.
 */

type PlanWithLinks = LocationPlan & { links: { preview: string | null; source: string | null; dxf: string | null; lines?: string | null } };
type RoomRow = { id: string; name: string; lengthM: number | null; widthM: number | null; assets: { path: string; name: string }[] };
type ScaleAsk = { value: string; name: string } & ({ file: File; roomId: string | null } | { material: { roomId: string; path: string } });

interface Props {
  locationId: string;
}

const ENDPOINT = '/bridge/native/v1/location-plans';
const BUTTON = 'flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10 disabled:opacity-40';
const SMALL = 'flex items-center gap-1.5 rounded-lg border border-[#d3bb73]/20 px-2 py-1 text-xs text-[#e5e4e2] hover:bg-[#d3bb73]/10';
const positive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/** Błąd z serwera; `needsScale` — PDF bez opisanych wymiarów, trzeba podać skalę rysunku. */
class PlanCallError extends Error {
  constructor(message: string, readonly needsScale = false) {
    super(message);
  }
}

async function call(input: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sesja wygasła — zaloguj się ponownie.');
  const response = await fetch(input, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${session.access_token}`, 'X-Mavinci-Client': 'web' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new PlanCallError(payload?.error || 'Nie udało się wykonać operacji.', payload?.needsScale === true);
  return payload;
}

function parseRooms(value: unknown): RoomRow[] {
  return (Array.isArray(value) ? value : []).flatMap((room: Record<string, any>) => {
    if (typeof room?.id !== 'string') return [];
    const technical = room.technical && typeof room.technical === 'object' ? room.technical : {};
    const assets = Array.isArray(technical.assets) ? technical.assets : [];
    return [{
      id: room.id, name: String(room.name || ''), lengthM: positive(technical.length_m), widthM: positive(technical.width_m),
      assets: assets.filter((a: Record<string, any>) => a?.kind === 'plan' && typeof a.path === 'string' && locationPlanExtensionOk(a.path))
        .map((a: Record<string, any>) => ({ path: a.path as string, name: String(a.name || a.path) })),
    }];
  });
}

export function LocationPlansSection({ locationId }: Props) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const { showLoader, hideLoader } = useGlobalLoader();
  const input = useRef<HTMLInputElement>(null);
  const uploadRoom = useRef<string | null>(null);
  const [plans, setPlans] = useState<PlanWithLinks[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [scaleAsk, setScaleAsk] = useState<ScaleAsk | null>(null);
  const [drawing, setDrawing] = useState<{ plan: PlanWithLinks; roomName: string | null } | null>(null);
  const [layoutEdit, setLayoutEdit] = useState<{ layout: PlanWithLinks | null } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [{ data: location }, { data: manage }] = await Promise.all([
      supabase.from('locations').select('rooms').eq('id', locationId).maybeSingle(),
      supabase.rpc('location_plans_can_manage'),
    ]);
    setRooms(parseRooms(location?.rooms));
    setCanManage(manage === true);
    try {
      const reply = await call(`${ENDPOINT}?locationId=${encodeURIComponent(locationId)}`);
      setPlans(reply.plans || []);
      setUnavailable(!!reply.unavailable);
    } catch (error) {
      showSnackbar((error as Error).message || 'Nie udało się pobrać rzutów.', 'error');
    } finally {
      setLoading(false);
    }
  }, [locationId, showSnackbar]);

  useEffect(() => {
    load();
  }, [load]);

  const roomPlans = useMemo(() => new Map(plans.filter((p) => p.kind === 'room' && p.roomId).map((p) => [p.roomId as string, p])), [plans]);
  const layouts = useMemo(() => plans.filter((p) => p.kind === 'layout'), [plans]);
  const objects = useMemo(() => plans.filter((p) => p.kind !== 'room' && p.kind !== 'layout'), [plans]);

  const finish = (reply: { plan?: PlanWithLinks; plans?: PlanWithLinks[] }, success: string) => {
    setScaleAsk(null);
    if (reply.plans) setPlans(reply.plans);
    const unmatched = reply.plan?.kind === 'object' ? reply.plan.parts.filter((part) => !part.roomId).map((part) => part.name) : [];
    if (unmatched.length) showSnackbar(`${success}. Sale bez sali o tej nazwie w lokalizacji: ${unmatched.join(', ')}.`, 'warning');
    else showSnackbar(success, 'success');
  };

  const upload = async (file: File, roomId: string | null, scale?: number) => {
    if (!locationPlanExtensionOk(file.name)) {
      showSnackbar(`Nieobsługiwany plik ${file.name}. ${LOCATION_PLAN_HINT}`, 'error');
      return;
    }
    if (file.size > LOCATION_PLAN_MAX_MB * 1024 * 1024) {
      showSnackbar(`${file.name} przekracza ${LOCATION_PLAN_MAX_MB} MB.`, 'error');
      return;
    }
    showLoader(roomId ? 'Wczytuję rzut sali' : 'Wczytuję rzut obiektu', 'Wizualizator czyta rysunek i robi podgląd — przy dużym pliku to może potrwać...');
    try {
      const params = new URLSearchParams({ op: 'upload', locationId });
      if (roomId) params.set('roomId', roomId);
      if (scale) params.set('skala', String(scale));
      const reply = await call(`${ENDPOINT}?${params}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
        body: file,
      });
      finish(reply, roomId ? 'Rzut sali zapisany' : 'Rzut obiektu zapisany');
    } catch (error) {
      if (error instanceof PlanCallError && error.needsScale) setScaleAsk({ value: '100', name: file.name, file, roomId });
      else showSnackbar((error as Error).message || 'Nie udało się przesłać rzutu.', 'error');
    } finally {
      hideLoader();
    }
  };

  const fromMaterial = async (roomId: string, asset: { path: string; name: string }, scale?: number) => {
    showLoader('Wczytuję rzut sali z materiałów', 'Wizualizator czyta rysunek i robi podgląd — przy dużym pliku to może potrwać...');
    try {
      const reply = await call(ENDPOINT, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'material', locationId, roomId, path: asset.path, ...(scale ? { skala: scale } : {}) }),
      });
      finish(reply, 'Rzut sali zapisany');
    } catch (error) {
      if (error instanceof PlanCallError && error.needsScale) setScaleAsk({ value: '100', name: asset.name, material: { roomId, path: asset.path } });
      else showSnackbar((error as Error).message || 'Nie udało się wczytać rzutu z materiałów.', 'error');
    } finally {
      hideLoader();
    }
  };

  const uploadWithScale = () => {
    if (!scaleAsk) return;
    const scale = locationPlanScale(scaleAsk.value);
    if (scale === null) {
      showSnackbar(`Podaj skalę rysunku od ${LOCATION_PLAN_SCALE_MIN} do ${LOCATION_PLAN_SCALE_MAX} (np. 100 dla 1:100).`, 'error');
      return;
    }
    if ('file' in scaleAsk) upload(scaleAsk.file, scaleAsk.roomId, scale);
    else fromMaterial(scaleAsk.material.roomId, { path: scaleAsk.material.path, name: scaleAsk.name }, scale);
  };

  const post = async (body: Record<string, unknown>, pending: string, success: string) => {
    showLoader(pending, 'Proszę chwilę poczekać...');
    try {
      await call(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await load();
      showSnackbar(success, 'success');
    } catch (error) {
      showSnackbar((error as Error).message || 'Nie udało się zapisać zmian.', 'error');
    } finally {
      hideLoader();
    }
  };

  /** Zapis z edytora (podział, obrys, układ): wizualizator składa rzut — edytor zostaje otwarty przy błędzie. */
  const saveFromEditor = async (body: Record<string, unknown>, pending: string, success: string) => {
    setSaving(true);
    showLoader(pending, 'Wizualizator składa rzut z salami i ścianami przesuwnymi — to może potrwać...');
    try {
      const reply = await call(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setDrawing(null);
      setLayoutEdit(null);
      finish(reply, success);
    } catch (error) {
      showSnackbar((error as Error).message || 'Nie udało się zapisać rzutu.', 'error');
    } finally {
      setSaving(false);
      hideLoader();
    }
  };

  const saveName = async () => {
    if (!editing) return;
    const plan = plans.find((p) => p.id === editing.id);
    const name = editing.name.trim();
    setEditing(null);
    if (plan && name && name !== plan.name) await post({ op: 'rename', id: plan.id, name }, 'Zapisuję nazwę', 'Nazwa zmieniona');
  };

  const remove = async (plan: PlanWithLinks) => {
    const what = plan.kind === 'room' ? `rzut sali „${plan.name}”` : plan.kind === 'layout' ? `układ sal „${plan.name}”` : `rzut „${plan.name}”`;
    if (await showConfirm(`Usunąć ${what} razem z plikami?`, 'Usuń')) {
      await post({ op: 'delete', id: plan.id }, 'Usuwam', plan.kind === 'layout' ? 'Układ sal usunięty' : 'Rzut usunięty');
    }
  };

  const dropProps = (target: string, roomId: string | null) => ({
    onDragOver: (e: DragEvent) => { if (canManage && !unavailable) { e.preventDefault(); e.stopPropagation(); setDragging(target); } },
    onDragLeave: () => setDragging((current) => (current === target ? null : current)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragging(null);
      const file = e.dataTransfer.files?.[0];
      if (file && canManage && !unavailable) upload(file, roomId);
    },
  });

  const roomName = (id: string | null) => rooms.find((room) => room.id === id)?.name;
  // Rzut sali w układzie: własny albo z pliku innej sali (matryca kilku sal) — `layoutRoomSource`, jak na serwerze.
  const layoutRooms: LayoutRoomInfo[] = rooms.map((room) => {
    const source = layoutRoomSource(room, plans);
    const plan = source ? plans.find((p) => p.id === source.planId) : undefined;
    return {
      id: room.id, name: room.name, lengthM: room.lengthM, widthM: room.widthM,
      plan: source && plan ? {
        outline: source.outline, linesUrl: plan.links.lines ?? null, group: source.group, passages: source.passages, doors: source.doors,
        own: source.own, from: source.own ? undefined : roomName(plan.roomId) ?? undefined,
      } : null,
    };
  });

  const planActions = (plan: PlanWithLinks) => (
    <div className="flex flex-wrap gap-2">
      {plan.links.source && <a className={BUTTON} href={plan.links.source}><Download className="h-4 w-4" />Plik</a>}
      {plan.links.dxf && <a className={BUTTON} href={plan.links.dxf}><Download className="h-4 w-4" />DXF (metry)</a>}
      {canManage && plan.kind === 'object' && (
        <button type="button" className={BUTTON} onClick={() => setDrawing({ plan, roomName: null })} disabled={!plan.links.lines}>
          <PenLine className="h-4 w-4" />Podziel na sale
        </button>
      )}
      {canManage && plan.kind === 'layout' && (
        <button type="button" className={BUTTON} onClick={() => setLayoutEdit({ layout: plan })}><LayoutGrid className="h-4 w-4" />Edytuj układ</button>
      )}
      {canManage && (
        <>
          <button type="button" className={BUTTON} onClick={() => setEditing({ id: plan.id, name: plan.name })}><Pencil className="h-4 w-4" />Nazwa</button>
          <button type="button" className={`${BUTTON} text-red-400`} onClick={() => remove(plan)}><Trash2 className="h-4 w-4" />Usuń</button>
        </>
      )}
    </div>
  );

  const planRow = (plan: PlanWithLinks) => (
    <div key={plan.id} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_1fr]">
      <a href={plan.links.preview ?? undefined} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-[#fbfbf8]">
        {plan.links.preview
          ? <Image src={plan.links.preview} alt={`Rzut: ${plan.name}`} width={1600} height={1000} unoptimized className="h-auto w-full object-contain" />
          : <div className="aspect-video w-full" />}
      </a>
      <div className="space-y-3">
        <div>
          {editing?.id === plan.id ? (
            <input autoFocus className="w-full rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] px-3 py-1.5 text-[#e5e4e2]" value={editing.name} maxLength={200}
              onChange={(e) => setEditing({ id: plan.id, name: e.target.value })} onBlur={saveName}
              onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setEditing(null); }} />
          ) : (
            <div className="text-[#e5e4e2]">{plan.name}</div>
          )}
          <div className="text-sm text-[#e5e4e2]/60">{locationPlanSummary(plan)}</div>
          <div className="text-xs text-[#e5e4e2]/40">
            {plan.kind === 'layout' ? `Układ ${plan.roomIds.length} sal z CRM` : `Plik: ${plan.sourceName}`}
            {plan.kind === 'object' && plan.drawing ? ' · sale narysowane w CRM' : ''}
          </div>
        </div>
        {plan.parts.length > 0 && (
          <div className="space-y-1 text-sm">
            {plan.parts.map((part) => (
              <div key={part.name} className="flex justify-between gap-3">
                <span className="text-[#e5e4e2]">{part.name}</span>
                <span className={part.roomId ? 'text-[#e5e4e2]/60' : 'text-amber-300'}>
                  {`${Math.round(part.areaM2)} m²`}
                  {part.heightM ? `, wys. ${String(part.heightM).replace('.', ',')} m` : ''}
                  {part.roomId ? ` · sala „${roomName(part.roomId)}”` : ' · brak sali o tej nazwie'}
                </span>
              </div>
            ))}
            {Object.keys(plan.partitions).length > 0 && (
              <div className="pt-1 text-xs text-[#e5e4e2]/40">
                Ściany przesuwne: {Object.values(plan.partitions).map(([a, b]) => `${a} | ${b}`).join(', ')} — sale można łączyć w wizualizacji.
              </div>
            )}
          </div>
        )}
        {plan.warnings.map((warning) => (
          <div key={warning} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-2 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}
          </div>
        ))}
        {planActions(plan)}
      </div>
    </div>
  );

  const roomCard = (room: RoomRow) => {
    const plan = roomPlans.get(room.id);
    const inLayouts = layouts.filter((l) => l.roomIds.includes(room.id)).map((l) => l.name);
    const part = plan?.parts[0];
    const target = `room:${room.id}`;
    return (
      <div key={room.id} {...dropProps(target, room.id)}
        className={`flex flex-col gap-2 rounded-xl border p-3 ${dragging === target ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-[#d3bb73]/10 bg-[#0f1119]/40'}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[#e5e4e2]">{room.name}</div>
            <div className="text-xs text-[#e5e4e2]/55">
              {plan
                ? `Rzut sali${part ? ` · obrys ${Math.round(part.areaM2)} m²` : ''}${plan.drawing ? ' (narysowany w CRM)' : ''}`
                : room.lengthM && room.widthM ? `Bez rzutu — z wymiarów ${metres(room.lengthM)} × ${metres(room.widthM)} m` : 'Bez rzutu i wymiarów'}
            </div>
            {inLayouts.length > 0 && <div className="text-xs text-[#e5e4e2]/40">W układzie: {inLayouts.join(', ')}</div>}
          </div>
          {plan?.links.preview && (
            <a href={plan.links.preview} target="_blank" rel="noreferrer" className="block h-14 w-20 shrink-0 overflow-hidden rounded bg-[#fbfbf8]">
              <Image src={plan.links.preview} alt={`Rzut sali ${room.name}`} width={160} height={112} unoptimized className="h-full w-full object-contain" />
            </a>
          )}
        </div>
        {plan?.warnings.slice(0, 2).map((warning) => <div key={warning} className="text-xs text-amber-300">{warning}</div>)}
        {canManage && !unavailable && (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={SMALL} onClick={() => { uploadRoom.current = room.id; input.current?.click(); }}>
              <Upload className="h-3.5 w-3.5" />{plan ? 'Wymień rzut…' : 'Wgraj rzut sali…'}
            </button>
            {room.assets.length > 0 && (
              <select className="rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-2 py-1 text-xs text-[#e5e4e2]" value=""
                aria-label={`Rzut sali ${room.name} z materiałów`}
                onChange={(e) => { const asset = room.assets.find((a) => a.path === e.target.value); if (asset) fromMaterial(room.id, asset); }}>
                <option value="">Z materiałów sali…</option>
                {room.assets.map((asset) => <option key={asset.path} value={asset.path}>{asset.name}</option>)}
              </select>
            )}
            {plan && (
              <button type="button" className={SMALL} onClick={() => setDrawing({ plan, roomName: room.name })} disabled={!plan.links.lines}>
                <Ruler className="h-3.5 w-3.5" />Obrys sali
              </button>
            )}
            {plan?.links.dxf && <a className={SMALL} href={plan.links.dxf}><Download className="h-3.5 w-3.5" />DXF</a>}
            {plan && <button type="button" className={`${SMALL} text-red-400`} onClick={() => remove(plan)}><Trash2 className="h-3.5 w-3.5" />Usuń rzut</button>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-6">
      <div>
        <h3 className="flex items-center gap-2 text-lg font-medium text-[#e5e4e2]"><Layers className="h-5 w-5 text-[#d3bb73]" />Rzuty i układ sal</h3>
        <p className="mt-2 text-sm text-[#e5e4e2]/60">
          Rzuty do wizualizacji: każda sala osobno, układ sal, które łączą się w większą (ściany przesuwne), albo rzut całego obiektu
          podzielony na sale. {LOCATION_PLAN_HINT}
        </p>
      </div>
      {scaleAsk && (
        <div className="rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] p-4">
          <p className="text-sm text-[#e5e4e2]">
            W „{scaleAsk.name}” nie ma opisanych wymiarów, więc wizualizator nie zna skali rysunku. Podaj skalę z tabelki rysunku albo wgraj rzut w DXF.
          </p>
          <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); uploadWithScale(); }}>
            <label htmlFor={`plan-scale-${locationId}`} className="text-sm text-[#e5e4e2]/80">Skala 1:</label>
            <input id={`plan-scale-${locationId}`} inputMode="numeric" autoFocus value={scaleAsk.value}
              onChange={(e) => setScaleAsk({ ...scaleAsk, value: e.target.value })}
              className="w-24 rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-3 py-1.5 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none" />
            <button type="submit" className={BUTTON}><Upload className="h-4 w-4" />Wczytaj ze skalą</button>
            <button type="button" className={BUTTON} onClick={() => setScaleAsk(null)}>Anuluj</button>
          </form>
        </div>
      )}
      {loading ? (
        <div className="flex justify-center py-6"><div className="h-6 w-6 animate-spin rounded-full border-b-2 border-[#d3bb73]" /></div>
      ) : unavailable ? (
        <p className="text-sm text-[#e5e4e2]/60">Rzuty obiektu nie są jeszcze włączone w bazie (migracja 20261212180000).</p>
      ) : (
        <>
          <section className="space-y-3">
            <h4 className="text-sm uppercase tracking-wide text-[#d3bb73]">Rzuty sal</h4>
            <p className="text-xs text-[#e5e4e2]/55">Przeciągnij rzut na salę (DXF, DWG, PDF) albo wybierz plik z materiałów sali. Rzut sali ma obrys sali — popraw go w „Obrys sali”. Sala bez rzutu wchodzi do układu jako prostokąt z długości i szerokości.</p>
            {rooms.length === 0
              ? <p className="text-sm text-[#e5e4e2]/50">Dodaj sale w „Sale i przestrzenie zewnętrzne”.</p>
              : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">{rooms.map(roomCard)}</div>}
          </section>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm uppercase tracking-wide text-[#d3bb73]">Układy sal</h4>
              {canManage && rooms.length > 0 && (
                <button type="button" className={BUTTON} onClick={() => setLayoutEdit({ layout: null })}><Plus className="h-4 w-4" />Nowy układ sal</button>
              )}
            </div>
            <p className="text-xs text-[#e5e4e2]/55">Sale ustawione obok siebie jak w obiekcie; na stykach sal — ściany przesuwne. W wizualizacji wybiera się układ i sale, które mają być otwarte razem.</p>
            {layouts.length === 0
              ? <p className="text-sm text-[#e5e4e2]/50">Brak układów sal.</p>
              : <div className="space-y-6">{layouts.map(planRow)}</div>}
          </section>
          <section className="space-y-3" {...dropProps('object', null)}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-sm uppercase tracking-wide text-[#d3bb73]">Rzuty obiektu</h4>
              {canManage && (
                <button type="button" className={BUTTON} onClick={() => { uploadRoom.current = null; input.current?.click(); }}><Upload className="h-4 w-4" />Wgraj rzut obiektu…</button>
              )}
            </div>
            <p className="text-xs text-[#e5e4e2]/55">Jeden plik na obiekt albo jego część (np. kilka sal na jednym rysunku). „Podziel na sale” — narysuj sale na rzucie i zaznacz ściany przesuwne.</p>
            {objects.length === 0 ? (
              <div className={`rounded-xl border border-dashed px-6 py-8 text-center text-[#e5e4e2]/60 ${dragging === 'object' ? 'border-[#d3bb73] bg-[#d3bb73]/10' : 'border-[#d3bb73]/30'}`}>
                {canManage ? 'Przeciągnij tu rzut obiektu (DXF, DWG, PDF) albo wybierz „Wgraj rzut obiektu…”.' : 'Brak rzutów obiektu.'}
              </div>
            ) : (
              <div className={`space-y-6 rounded-xl ${dragging === 'object' ? 'ring-2 ring-[#d3bb73]' : ''}`}>{objects.map(planRow)}</div>
            )}
          </section>
        </>
      )}
      <input ref={input} type="file" className="hidden" accept={LOCATION_PLAN_EXTENSIONS.join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) upload(file, uploadRoom.current);
        }} />
      {drawing && (
        <PlanDrawingEditor plan={{ ...drawing.plan, links: { lines: drawing.plan.links.lines ?? null } }} roomName={drawing.roomName}
          rooms={rooms} saving={saving} onClose={() => setDrawing(null)}
          onSave={(value: { parts: SplitPart[]; sliding: [string, string][] }) => saveFromEditor(
            { op: 'drawing', id: drawing.plan.id, drawing: value },
            drawing.roomName ? 'Zapisuję obrys sali' : 'Zapisuję podział rzutu',
            drawing.roomName ? 'Obrys sali zapisany' : 'Podział rzutu zapisany',
          )} />
      )}
      {layoutEdit && (
        <RoomLayoutEditor rooms={layoutRooms} saving={saving} onClose={() => setLayoutEdit(null)}
          layout={layoutEdit.layout ? { id: layoutEdit.layout.id, name: layoutEdit.layout.name, drawing: layoutEdit.layout.drawing?.format === 'layout' ? layoutEdit.layout.drawing as LayoutDrawing : null } : null}
          onSave={(name, value) => saveFromEditor(
            { op: 'layout', locationId, ...(layoutEdit.layout ? { id: layoutEdit.layout.id } : {}), name, drawing: value },
            'Zapisuję układ sal', 'Układ sal zapisany',
          )} />
      )}
    </div>
  );
}
