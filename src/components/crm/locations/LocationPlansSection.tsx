'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { AlertTriangle, Download, Layers, Pencil, Trash2, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import { useGlobalLoader } from '@/contexts/GlobalLoaderContext';
import {
  LOCATION_PLAN_EXTENSIONS, LOCATION_PLAN_HINT, LOCATION_PLAN_MAX_MB, LOCATION_PLAN_SCALE_MAX, LOCATION_PLAN_SCALE_MIN,
  locationPlanExtensionOk, locationPlanScale, locationPlanSummary, type LocationPlan,
} from '@/lib/CRM/locations/locationPlans';

/*
 * Lokalizacja → „Rzuty obiektu”: rzut od hotelu albo architekta (DXF, DWG, PDF) przetwarza wizualizator na serwerze — podgląd,
 * części sal (warstwa CZESCI_SAL) dopasowane do sal lokalizacji po nazwie, ściany przesuwne (sale łączone). Wgrywanie, zmiana
 * nazwy i usuwanie: administrator albo „Lokalizacje — zarządzanie”. Serwer: `/bridge/native/v1/location-plans`.
 * PDF bez opisanych wymiarów: sekcja pyta o skalę rysunku (1:N) i wgrywa plik ponownie.
 */

type PlanWithLinks = LocationPlan & { links: { preview: string | null; source: string | null; dxf: string | null } };

interface Props {
  locationId: string;
}

const ENDPOINT = '/bridge/native/v1/location-plans';
const BUTTON = 'flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10';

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

export function LocationPlansSection({ locationId }: Props) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const { showLoader, hideLoader } = useGlobalLoader();
  const input = useRef<HTMLInputElement>(null);
  const [plans, setPlans] = useState<PlanWithLinks[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [scaleAsk, setScaleAsk] = useState<{ file: File; value: string } | null>(null);

  const load = useCallback(async () => {
    const [{ data: location }, { data: manage }] = await Promise.all([
      supabase.from('locations').select('rooms').eq('id', locationId).maybeSingle(),
      supabase.rpc('location_plans_can_manage'),
    ]);
    setRooms(Array.isArray(location?.rooms) ? location.rooms.map((room: { id: string; name: string }) => ({ id: room.id, name: room.name })) : []);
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

  const upload = async (file: File, scale?: number) => {
    if (!locationPlanExtensionOk(file.name)) {
      showSnackbar(`Nieobsługiwany plik ${file.name}. ${LOCATION_PLAN_HINT}`, 'error');
      return;
    }
    if (file.size > LOCATION_PLAN_MAX_MB * 1024 * 1024) {
      showSnackbar(`${file.name} przekracza ${LOCATION_PLAN_MAX_MB} MB.`, 'error');
      return;
    }
    showLoader('Wczytuję rzut obiektu', 'Wizualizator czyta rysunek i robi podgląd — przy dużym pliku to może potrwać...');
    try {
      const scaleQuery = scale ? `&skala=${encodeURIComponent(String(scale))}` : '';
      const reply = await call(`${ENDPOINT}?op=upload&locationId=${encodeURIComponent(locationId)}${scaleQuery}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
        body: file,
      });
      setScaleAsk(null);
      setPlans(reply.plans || []);
      const plan: PlanWithLinks | undefined = reply.plan;
      const unmatched = plan?.parts.filter((part) => !part.roomId).map((part) => part.name) ?? [];
      if (unmatched.length) {
        showSnackbar(`Rzut zapisany. Części bez sali o tej nazwie: ${unmatched.join(', ')}.`, 'warning');
      } else {
        showSnackbar('Rzut obiektu zapisany', 'success');
      }
    } catch (error) {
      if (error instanceof PlanCallError && error.needsScale) {
        setScaleAsk({ file, value: '100' });
      } else {
        showSnackbar((error as Error).message || 'Nie udało się przesłać rzutu.', 'error');
      }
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
    upload(scaleAsk.file, scale);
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

  const saveName = async () => {
    if (!editing) return;
    const plan = plans.find((p) => p.id === editing.id);
    const name = editing.name.trim();
    setEditing(null);
    if (plan && name && name !== plan.name) await post({ op: 'rename', id: plan.id, name }, 'Zapisuję nazwę', 'Nazwa rzutu zmieniona');
  };

  const remove = async (plan: PlanWithLinks) => {
    if (await showConfirm(`Usunąć rzut „${plan.name}” razem z plikami?`, 'Usuń rzut')) {
      await post({ op: 'delete', id: plan.id }, 'Usuwam rzut', 'Rzut usunięty');
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && canManage) upload(file);
  };

  const roomName = (id: string | null) => rooms.find((room) => room.id === id)?.name;

  return (
    <div
      className={`rounded-xl border bg-[#1c1f33] p-6 ${dragging ? 'border-[#d3bb73]' : 'border-[#d3bb73]/10'}`}
      onDragOver={(e) => { if (canManage) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-lg font-medium text-[#e5e4e2]"><Layers className="h-5 w-5 text-[#d3bb73]" />Rzuty obiektu</h3>
        {canManage && !unavailable && (
          <button type="button" className={BUTTON} onClick={() => input.current?.click()}>
            <Upload className="h-4 w-4" />Wgraj rzut…
          </button>
        )}
      </div>
      <p className="mb-4 text-sm text-[#e5e4e2]/60">
        Rzut sali do wizualizacji — jeden plik na obiekt (np. sale łączone na jednym rysunku). {LOCATION_PLAN_HINT}
      </p>
      {scaleAsk && (
        <div className="mb-4 rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] p-4">
          <p className="text-sm text-[#e5e4e2]">
            W „{scaleAsk.file.name}” nie ma opisanych wymiarów, więc wizualizator nie zna skali rysunku. Podaj skalę z tabelki
            rysunku albo wgraj rzut w DXF.
          </p>
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(e) => { e.preventDefault(); uploadWithScale(); }}
          >
            <label htmlFor={`plan-scale-${locationId}`} className="text-sm text-[#e5e4e2]/80">Skala 1:</label>
            <input
              id={`plan-scale-${locationId}`}
              inputMode="numeric"
              autoFocus
              value={scaleAsk.value}
              onChange={(e) => setScaleAsk({ ...scaleAsk, value: e.target.value })}
              className="w-24 rounded-lg border border-[#d3bb73]/20 bg-[#1c1f33] px-3 py-1.5 text-sm text-[#e5e4e2] focus:border-[#d3bb73] focus:outline-none"
            />
            <button type="submit" className={BUTTON}><Upload className="h-4 w-4" />Wczytaj ze skalą</button>
            <button type="button" className={BUTTON} onClick={() => setScaleAsk(null)}>Anuluj</button>
          </form>
        </div>
      )}
      {loading ? (
        <div className="flex justify-center py-6"><div className="h-6 w-6 animate-spin rounded-full border-b-2 border-[#d3bb73]" /></div>
      ) : unavailable ? (
        <p className="text-sm text-[#e5e4e2]/60">Rzuty obiektu nie są jeszcze włączone w bazie (migracja 20261212180000).</p>
      ) : plans.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#d3bb73]/30 px-6 py-8 text-center text-[#e5e4e2]/60">
          {canManage ? 'Przeciągnij tu rzut (DXF, DWG, PDF) albo wybierz „Wgraj rzut…”.' : 'Brak rzutów obiektu.'}
        </div>
      ) : (
        <div className="space-y-6">
          {plans.map((plan) => (
            <div key={plan.id} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_1fr]">
              <a href={plan.links.preview ?? undefined} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-[#fbfbf8]">
                {plan.links.preview
                  ? <Image src={plan.links.preview} alt={`Rzut: ${plan.name}`} width={1600} height={1000} unoptimized className="h-auto w-full object-contain" />
                  : <div className="aspect-video w-full" />}
              </a>
              <div className="space-y-3">
                <div>
                  {editing?.id === plan.id ? (
                    <input
                      autoFocus
                      className="w-full rounded-lg border border-[#d3bb73]/30 bg-[#0f1119] px-3 py-1.5 text-[#e5e4e2]"
                      value={editing.name}
                      maxLength={200}
                      onChange={(e) => setEditing({ id: plan.id, name: e.target.value })}
                      onBlur={saveName}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveName();
                        if (e.key === 'Escape') setEditing(null);
                      }}
                    />
                  ) : (
                    <div className="text-[#e5e4e2]">{plan.name}</div>
                  )}
                  <div className="text-sm text-[#e5e4e2]/60">{locationPlanSummary(plan)}</div>
                  <div className="text-xs text-[#e5e4e2]/40">Plik: {plan.sourceName}</div>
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
                <div className="flex flex-wrap gap-2">
                  {plan.links.source && <a className={BUTTON} href={plan.links.source}><Download className="h-4 w-4" />Plik</a>}
                  {plan.links.dxf && <a className={BUTTON} href={plan.links.dxf}><Download className="h-4 w-4" />DXF (metry)</a>}
                  {canManage && (
                    <>
                      <button type="button" className={BUTTON} onClick={() => setEditing({ id: plan.id, name: plan.name })}><Pencil className="h-4 w-4" />Nazwa</button>
                      <button type="button" className={`${BUTTON} text-red-400`} onClick={() => remove(plan)}><Trash2 className="h-4 w-4" />Usuń</button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <input
        ref={input}
        type="file"
        className="hidden"
        accept={LOCATION_PLAN_EXTENSIONS.join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) upload(file);
        }}
      />
    </div>
  );
}
