'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Copy, Globe, Loader2, MapPin, Plus } from 'lucide-react';
import { Modal } from '@/components/UI/Modal';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { DEFAULT_ROOM, ROOM_LIMITS, roomFromLocationRooms, type SceneRoom } from '@/lib/CRM/visualizations/visualizationScene';
import { inputClass, primaryButton, secondaryButton } from '../social/socialUi';
import {
  errorText, offerLabel, visualizationGet, visualizationPost, type LocationWithPlans, type VisualizationListItem, type VisualizationSuggestion,
} from './visualizationsApi';

/*
 * Nowa wizualizacja (lista „Wizualizacje” i karta „Wizualizacje” na stronie oferty): nazwa i lokalizacja (opcjonalnie).
 * Lokalizacja z rzutem obiektu — rzut i części sal; bez rzutu — sale z karty lokalizacji, a z nich wymiary sali
 * (długość × szerokość × wysokość, do poprawienia); bez lokalizacji — wymiary szacunkowe. Z oferty: oferta przypięta od razu,
 * nazwa, lokalizacja i sale podpowiedziane z oferty i jej eventu. „Utwórz” blokuje się do odpowiedzi serwera.
 * Tryb `venue` (edytor → „Zmień salę…”): to samo bez nazwy — zwraca wybraną salę (`onVenue`).
 * Gotowe wizualizacje wybranej lokalizacji (u393: swoje, publiczne i inne widoczne): „Zacznij od tej” tworzy kopię
 * przypisaną do siebie — z tą nazwą, przypiętą do oferty (z oferty), z salą i sceną gotowej wizualizacji.
 */

/** Sala wybrana w trybie `venue`: rzut z częściami albo lokalizacja (opcjonalnie) i sala z wymiarów. */
export interface VenueChoice { planId: string | null; parts: string[]; locationId: string | null; room: SceneRoom | null }

type Dims = { length: string; width: string; height: string };
const dimsOf = (room: SceneRoom): Dims => ({ length: String(room.length), width: String(room.width), height: String(room.height) });
const parse = (value: string) => Number(value.replace(',', '.'));
const key = (value: string) => value.trim().toLowerCase();
const metres = (value: number) => `${String(Math.round(value * 100) / 100).replace('.', ',')}`;
const label = 'text-xs text-[#e5e4e2]/60';

/** Rzut z najwięcej podpowiedzianymi salami (np. sale eventu), przy remisie — pierwszy (układ sal, rzut obiektu, rzut sali). */
function bestPlan(location: LocationWithPlans | null, wanted: string[]) {
  if (!location?.plans.length) return null;
  const hits = (plan: LocationWithPlans['plans'][number]) => plan.parts.filter((part) => wanted.some((w) => key(w) === key(part))).length;
  return location.plans.reduce((best, plan) => (hits(plan) > hits(best) ? plan : best), location.plans[0]);
}

/** Rodzaj rzutu w liście wyboru (u412). */
export const planOptionLabel = (plan: { name: string; kind?: 'object' | 'room' | 'layout' }) =>
  plan.kind === 'layout' ? `Układ sal: ${plan.name}` : plan.kind === 'room' ? `Rzut sali: ${plan.name}` : plan.name;

/** Wybór dla lokalizacji: rzut z częściami (podpowiedziane albo wszystkie) albo sale i wymiary sali. */
function selectionFor(list: LocationWithPlans[], locationId: string, wanted: string[]) {
  const location = list.find((l) => l.id === locationId) ?? null;
  const plan = bestPlan(location, wanted);
  let parts: string[] = [];
  if (plan) {
    const matched = plan.parts.filter((part) => wanted.some((w) => key(w) === key(part)));
    parts = matched.length ? matched : plan.parts;
  }
  const rooms = location
    ? (wanted.length ? location.rooms.filter((room) => wanted.some((w) => key(w) === key(room.name))) : location.rooms.filter((room) => room.length && room.width).slice(0, 1))
      .map((room) => room.name)
    : [];
  const sized = location ? roomFromLocationRooms(location.rooms.filter((room) => rooms.includes(room.name))) : null;
  return { locationId, planId: plan?.id ?? '', parts, rooms, dims: dimsOf(sized ?? DEFAULT_ROOM) };
}

export default function VisualizationCreateDialog({ offerId = null, existing = [], onClose, onCreated, onOpen, mode = 'create', initial, onVenue }: {
  offerId?: string | null;
  /** Wizualizacje już na liście — ostrzeżenie przy tej samej nazwie. */
  existing?: { id: string; name: string }[];
  onClose: () => void;
  onCreated: (id: string) => void;
  onOpen?: (id: string) => void;
  mode?: 'create' | 'venue';
  /** Obecna sala (tryb `venue`). */
  initial?: { locationId: string | null; planId: string | null; parts: string[]; room: SceneRoom | null };
  onVenue?: (venue: VenueChoice) => void;
}) {
  const venueMode = mode === 'venue';
  const { showSnackbar } = useSnackbar();
  const [locations, setLocations] = useState<LocationWithPlans[] | null>(null);
  const [suggested, setSuggested] = useState<VisualizationSuggestion | null>(null);
  const [name, setName] = useState('');
  const [locationId, setLocationId] = useState('');
  const [planId, setPlanId] = useState('');
  const [parts, setParts] = useState<string[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [dims, setDims] = useState<Dims>(dimsOf(DEFAULT_ROOM));
  const [busy, setBusy] = useState(false);
  /** Gotowe wizualizacje lokalizacji (`op=list&locationId=…`), wczytane raz na lokalizację. */
  const [ready, setReady] = useState<Record<string, VisualizationListItem[]>>({});

  useEffect(() => {
    if (venueMode || !locationId || ready[locationId]) return;
    let alive = true;
    visualizationGet('list', { locationId }).then((data) => {
      if (alive) setReady((current) => ({ ...current, [locationId]: data.visualizations || [] }));
    }).catch(() => {
      if (alive) setReady((current) => ({ ...current, [locationId]: [] }));
    });
    return () => { alive = false; };
  }, [venueMode, locationId, ready]);
  const readyHere = (!venueMode && locationId ? ready[locationId] : null) ?? null;

  useEffect(() => {
    let alive = true;
    visualizationGet('locations', offerId ? { offerId } : {}).then((data) => {
      if (!alive) return;
      const list = (data.locations || []) as LocationWithPlans[];
      const hint = (data.suggested || null) as VisualizationSuggestion | null;
      setLocations(list);
      setSuggested(hint);
      if (hint?.name) setName((current) => current || hint.name || '');
      if (initial) {
        // Obecna sala wizualizacji: lokalizacja, rzut i części albo sale i wymiary.
        const next = selectionFor(list, initial.locationId ?? '', initial.planId ? initial.parts : initial.room?.rooms ?? []);
        setLocationId(next.locationId);
        const location = list.find((l) => l.id === initial.locationId);
        const keepPlan = initial.planId && location?.plans.some((p) => p.id === initial.planId);
        setPlanId(keepPlan ? initial.planId! : next.planId);
        setParts(keepPlan ? initial.parts : next.parts);
        setRooms(initial.room ? initial.room.rooms : next.rooms);
        setDims(initial.room ? dimsOf(initial.room) : next.dims);
      } else if (hint?.locationId) {
        const next = selectionFor(list, hint.locationId, hint.rooms);
        setLocationId(next.locationId);
        setPlanId(next.planId);
        setParts(next.parts);
        setRooms(next.rooms);
        setDims(next.dims);
      }
    }).catch(() => { if (alive) setLocations([]); });
    return () => { alive = false; };
    // Obecna sala (`initial`) tylko przy otwarciu okna.
  }, [offerId]);

  const location = locations?.find((l) => l.id === locationId) ?? null;
  const plan = location?.plans.find((p) => p.id === planId) ?? null;
  const groups = useMemo(() => {
    const list = locations ?? [];
    return {
      plans: list.filter((l) => l.plans.length > 0),
      rooms: list.filter((l) => !l.plans.length && l.rooms.length > 0),
      other: list.filter((l) => !l.plans.length && !l.rooms.length),
    };
  }, [locations]);
  const duplicate = existing.find((item) => name.trim() && key(item.name) === key(name));

  const chooseLocation = (id: string) => {
    const next = selectionFor(locations ?? [], id, id && id === suggested?.locationId ? suggested.rooms : []);
    setLocationId(next.locationId);
    setPlanId(next.planId);
    setParts(next.parts);
    setRooms(next.rooms);
    setDims(next.dims);
  };

  const toggleRoom = (roomName: string, on: boolean) => {
    const next = on ? [...rooms, roomName] : rooms.filter((r) => r !== roomName);
    setRooms(next);
    const sized = location ? roomFromLocationRooms(location.rooms.filter((room) => next.includes(room.name))) : null;
    if (sized) setDims(dimsOf(sized));
  };

  const create = async () => {
    if (busy) return;
    const clean = name.trim();
    if (!clean && !venueMode) { showSnackbar('Podaj nazwę wizualizacji.', 'error'); return; }
    let room: SceneRoom | null = null;
    if (!plan) {
      room = { length: parse(dims.length), width: parse(dims.width), height: parse(dims.height), rooms };
      for (const k of ['length', 'width', 'height'] as const) {
        const spec = ROOM_LIMITS[k];
        if (!Number.isFinite(room[k]) || room[k] < spec.min || room[k] > spec.max) {
          showSnackbar(`${spec.label} sali od ${spec.min} do ${spec.max} m.`, 'error');
          return;
        }
      }
      // Ta sama lokalizacja i te same wymiary — własny kształt sali zostaje.
      const same = initial?.room?.outline && (initial.locationId ?? '') === locationId
        && Math.abs(initial.room.length - room.length) < 0.005 && Math.abs(initial.room.width - room.width) < 0.005;
      if (same && initial?.room) room = { ...initial.room, height: room.height, rooms };
    }
    if (venueMode) {
      onVenue?.({ planId: plan?.id ?? null, parts: plan ? parts : [], locationId: locationId || null, room });
      return;
    }
    setBusy(true);
    try {
      const reply = await visualizationPost('create', {
        name: clean, planId: plan?.id ?? null, parts: plan ? parts : [], locationId: locationId || null, room, offerId,
      });
      onCreated(reply.id);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się utworzyć wizualizacji.'), 'error');
      setBusy(false);
    }
  };

  /** Nowa wizualizacja z gotowej: kopia przypisana do siebie, bez powiązań gotowej (z oferty — przypięta do niej). */
  const startFrom = async (item: VisualizationListItem) => {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await visualizationPost('duplicate', { id: item.id, name: name.trim() || null, offerId, keepLinks: false });
      onCreated(reply.id);
    } catch (error) {
      showSnackbar(errorText(error, 'Nie udało się utworzyć wizualizacji z gotowej.'), 'error');
      setBusy(false);
    }
  };

  const dimField = (k: keyof Dims, text: string) => (
    <label className="block">
      <span className={label}>{text} [m]</span>
      <input inputMode="decimal" className={inputClass} value={dims[k]} disabled={busy}
        onChange={(e) => setDims((current) => ({ ...current, [k]: e.target.value }))} />
    </label>
  );

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title={venueMode ? 'Sala wizualizacji' : 'Nowa wizualizacja'}>
      <div className="space-y-4">
        {suggested?.offer && <p className="text-sm text-[#e5e4e2]/70">Oferta: <span className="text-[#e5e4e2]">{offerLabel(suggested.offer)}</span></p>}
        {venueMode && <p className="text-sm text-[#e5e4e2]/70">Elementy sceny przesuną się do środka nowej sali.</p>}
        {!venueMode && <label className="block">
          <span className={label}>Nazwa</span>
          <input autoFocus className={inputClass} value={name} maxLength={200} disabled={busy} placeholder="np. Gala firmowa — Hotel Omega"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') create(); }} />
          {duplicate && (
            <span className="mt-1 block text-xs text-amber-300">
              Wizualizacja o tej nazwie już jest{onOpen ? <> — <button type="button" className="underline" onClick={() => onOpen(duplicate.id)}>otwórz ją</button></> : null}.
            </span>
          )}
        </label>}
        <label className="block">
          <span className={label}>Lokalizacja (opcjonalnie)</span>
          <select className={inputClass} value={locationId} disabled={busy || locations === null} onChange={(e) => chooseLocation(e.target.value)}>
            <option value="">{locations === null ? 'Wczytuję lokalizacje…' : 'Bez lokalizacji — sala z wymiarów'}</option>
            {groups.plans.length > 0 && <optgroup label="Z rzutem">{groups.plans.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
            {groups.rooms.length > 0 && <optgroup label="Z salami (bez rzutu)">{groups.rooms.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
            {groups.other.length > 0 && <optgroup label="Pozostałe">{groups.other.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
          </select>
        </label>
        {readyHere && readyHere.length > 0 && (
          <div className="space-y-1">
            <span className={label}>Gotowe wizualizacje w tej lokalizacji — „Zacznij od tej” robi kopię dla Ciebie (sala i scena z gotowej{name.trim() ? ', nazwa z pola wyżej' : ''})</span>
            <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {readyHere.map((item) => (
                <div key={item.id} className="flex items-center gap-3 rounded-lg bg-[#0f1119]/50 p-2">
                  <span className="block h-12 w-20 shrink-0 overflow-hidden rounded bg-[#eceef2]">
                    {item.thumbnail && <Image src={item.thumbnail} alt={item.name} width={160} height={96} unoptimized className="h-full w-full object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 truncate text-sm text-[#e5e4e2]">
                      {item.isPublic && <Globe className="h-3.5 w-3.5 shrink-0 text-[#e5e4e2]/70" aria-label="publiczna" />}{item.name}
                    </span>
                    <span className="block truncate text-xs text-[#e5e4e2]/50">{[item.summary, item.owner ? `${item.owner}${item.mine ? ' (ja)' : ''}` : null].filter(Boolean).join(' · ')}</span>
                  </span>
                  <button type="button" className={secondaryButton} disabled={busy} onClick={() => startFrom(item)}><Copy className="h-4 w-4" />Zacznij od tej</button>
                </div>
              ))}
            </div>
          </div>
        )}
        {location && location.plans.length > 1 && (
          <label className="block">
            <span className={label}>Rzut</span>
            <select className={inputClass} value={planId} disabled={busy}
              onChange={(e) => { setPlanId(e.target.value); setParts(location.plans.find((p) => p.id === e.target.value)?.parts || []); }}>
              {location.plans.map((p) => <option key={p.id} value={p.id}>{planOptionLabel(p)}</option>)}
            </select>
          </label>
        )}
        {plan && plan.parts.length > 0 && (
          <div>
            <span className={label}>Sale z rzutu (zaznaczone łączą się — ściany przesuwne między nimi otwarte)</span>
            <div className="mt-1 flex flex-wrap gap-3">
              {plan.parts.map((part) => (
                <label key={part} className="flex items-center gap-2 text-sm text-[#e5e4e2]">
                  <input type="checkbox" disabled={busy} checked={parts.includes(part)}
                    onChange={(e) => setParts(e.target.checked ? [...parts, part] : parts.filter((p) => p !== part))} />{part}
                </label>
              ))}
            </div>
          </div>
        )}
        {!plan && location && location.rooms.length > 0 && (
          <div>
            <span className={label}>Sale (bez rzutu obiektu — wymiary z karty lokalizacji, zaznaczone stoją obok siebie)</span>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {location.rooms.map((room) => (
                <label key={room.id || room.name} className="flex items-center gap-2 text-sm text-[#e5e4e2]">
                  <input type="checkbox" disabled={busy} checked={rooms.includes(room.name)} onChange={(e) => toggleRoom(room.name, e.target.checked)} />
                  {room.name}
                  <span className="text-xs text-[#e5e4e2]/50">
                    {room.length && room.width ? `${metres(room.length)} × ${metres(room.width)} m` : 'bez wymiarów'}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        {!plan && (
          <div className="space-y-2">
            <span className={label}>Wymiary sali — długość (X) × szerokość (Y) × wysokość (Z){rooms.length ? '' : ', szacunkowo'}</span>
            <div className="grid grid-cols-3 gap-2">
              {dimField('length', 'Długość')}
              {dimField('width', 'Szerokość')}
              {dimField('height', 'Wysokość')}
            </div>
            {location && (
              <Link href={`/crm/locations/${location.id}`} className="inline-flex items-center gap-1 text-xs text-[#d3bb73] hover:underline">
                <MapPin className="h-3.5 w-3.5" />Dodaj rzut obiektu w lokalizacji („Rzuty obiektu”) — sale staną w prawdziwym układzie
              </Link>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButton} disabled={busy} onClick={onClose}>Anuluj</button>
          <button type="button" className={primaryButton} disabled={busy || (!venueMode && !name.trim()) || locations === null} onClick={create}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{busy ? 'Tworzę…' : venueMode ? 'Zmień salę' : 'Utwórz'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
