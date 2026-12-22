'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Box, Download, ExternalLink, FileText, Trash2, Upload } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { useSnackbar } from '@/contexts/SnackbarContext';
import { useDialog } from '@/contexts/DialogContext';
import {
  FIXTURE_LIBRARY_TABLE, checkFixtureDefinition, fixtureAttributeFamily, fixtureAttributeLabel, fixtureLibraryFromRow, fixtureModeRows,
  fixtureWheels, type FixtureLibraryEntry,
} from '@/lib/CRM/equipment/fixtureLibrary';
import { visualCatalogItem, visualProfileFromRow, type VisualCatalogItem } from '@/lib/CRM/equipment/visualProfile';
import { fixtureLook, fixtureMeshes, fixtureSpec, headModel, HEAD_MODELS } from '@/lib/CRM/visualizations/visualizationStructures';
import { newSceneItem, type SceneCatalogItem, type SceneItem } from '@/lib/CRM/visualizations/visualizationScene';
import { sceneItemSolids } from '@/lib/CRM/visualizations/visualizationSolids';
import { SceneRenderer, lookAt, multiply, perspective, toGl, venueMeshes } from '@/components/crm/visualizations/sceneGl';

/*
 * „Biblioteka lampy” na karcie sprzętu (u499, docs/biblioteka-lamp.md): wszystko o lampie w jednym miejscu — instrukcja i karta
 * producenta (link z karty i pliki PDF z „Pliki”), makieta 3D z wizualizatora z wymiarami (podgląd z obrotem i pochyleniem
 * głowicy), tryby i kanały DMX, gobosy, koło kolorów, kąt wiązki i zakres ruchu. Opis lampy (kanały, tryby, zakresy) to opis
 * urządzenia Mavinci LIVE w `equipment_fixture_profiles` — Mavinci LIVE używa go przy imporcie sceny. Wczytanie z pliku (.json
 * z Mavinci LIVE), pobranie i usunięcie przez most CRM (`/bridge/native/v1/warehouse`, `op=fixtureProfile`).
 */

interface Props {
  equipment: any;
  canManage: boolean;
  onOpenFiles?: () => void;
}

const BRIDGE = '/bridge/native/v1/warehouse';
const CARD = 'rounded-xl border border-[#d3bb73]/10 bg-[#1c1f33] p-5';
const TITLE = 'mb-3 flex items-center gap-2 text-base font-medium text-[#e5e4e2]';
const BUTTON = 'flex items-center gap-2 rounded-lg border border-[#d3bb73]/20 px-3 py-1.5 text-sm text-[#e5e4e2] hover:bg-[#d3bb73]/10';
const MUTED = 'text-sm text-[#e5e4e2]/60';
const FAMILY_COLOR: Record<string, string> = {
  intensity: 'bg-amber-400/15 text-amber-200', color: 'bg-pink-400/15 text-pink-200', position: 'bg-sky-400/15 text-sky-200',
  beam: 'bg-violet-400/15 text-violet-200', control: 'bg-white/10 text-[#e5e4e2]/70',
};

async function bridge(body: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sesja wygasła — zaloguj się ponownie.');
  const response = await fetch(BRIDGE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'X-Mavinci-Client': 'web' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Nie udało się zapisać.');
  return payload;
}

const mm = (m: number) => `${Math.round(m * 1000)} mm`;

/** Wymiary bryły z wizualizatora: wysokość z głowicą w górę i poziomo, szerokość i głębokość (z obrysu siatek). */
function bodyFacts(entry: VisualCatalogItem | null) {
  if (!entry) return null;
  const c = entry.catalog;
  const size = c.size_m ?? { w: 0.3, d: 0.3, h: 0.4 };
  const spec = fixtureSpec({ ...c, light: c.light });
  const type = entry.defaults.type || 'moving_head';
  const box = (tilt: number) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const m of fixtureMeshes(type, fixtureLook(c), 'standing', size.w, size.d, size.h, { tilt, pan: 0 }, spec)) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], m.min[k]);
        max[k] = Math.max(max[k], m.max[k]);
      }
    }
    return { w: max[1] - min[1], d: max[0] - min[0], h: max[2] - min[2] };
  };
  const moving = type === 'moving_head';
  const up = box(moving ? 90 : 0);
  const flat = moving ? box(0) : null;
  const head = moving ? headModel(c) : null;
  const drawn = moving ? spec.beeEye || spec.bsw || head : (type === 'retro' && (spec.portman || spec.matrix)) || (type === 'gobo' && spec.revue);
  return {
    up, flat,
    source: drawn ? 'Bryła z rysunku i zdjęć producenta (wizualizator)' : 'Bryła z wymiarów karty (wizualizator)',
    beam: head ? HEAD_MODELS[head].beam : null,
  };
}

/** Podgląd 3D lampy (jak podgląd kompozycji): przeciąganie obraca, kółko przybliża, suwak pochyla głowicę. */
function FixturePreview({ entry, tilt, height = 320 }: { entry: VisualCatalogItem; tilt: number; height?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<SceneRenderer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [width, setWidth] = useState(480);
  const [cam, setCam] = useState({ azimuth: 30, elevation: 15, distance: 1.6 });
  const drag = useRef<{ x: number; y: number; azimuth: number; elevation: number } | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    try {
      const r = new SceneRenderer(el);
      r.showWalls = false;
      r.setVenue(venueMeshes({ lines: null, parts: [], chosen: [], room: { length: 3, width: 3, height: 3, rooms: [] }, shapes: [], ceiling: 3 }));
      renderer.current = r;
    } catch (error) {
      setFailed(error instanceof Error ? error.message : 'Nie udało się uruchomić podglądu 3D.');
    }
    return () => {
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(200, e.contentRect.width)));
    observer.observe(el);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setCam((c) => ({ ...c, distance: Math.max(0.6, Math.min(5, c.distance * (event.deltaY > 0 ? 1.1 : 0.9))) }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  const item = useMemo<SceneItem>(() => {
    const it = newSceneItem('fixture', { x: 0, y: 0 }, entry as unknown as SceneCatalogItem, 'lampa');
    return { ...it, z: 0, params: { ...it.params, mount: 'standing', aim_tilt: tilt, aim_pan: 0 } };
  }, [entry, tilt]);

  useEffect(() => {
    const r = renderer.current;
    const el = canvas.current;
    if (!r || !el) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    r.setSolids(sceneItemSolids(item, entry.catalog as never).map((solid) => ({ solid, selected: false })));
    const tz = 0.28;
    const a = (cam.azimuth * Math.PI) / 180;
    const e = (cam.elevation * Math.PI) / 180;
    const eye = toGl(cam.distance * Math.cos(e) * Math.cos(a), cam.distance * Math.cos(e) * Math.sin(a), tz + cam.distance * Math.sin(e));
    const view = lookAt(eye, toGl(0, 0, tz), [0, 1, 0]);
    const proj = perspective((38 * Math.PI) / 180, width / height, 0.05, 50);
    const frame = requestAnimationFrame(() => r.render(multiply(proj, view), el.width, el.height));
    return () => cancelAnimationFrame(frame);
  }, [item, entry, cam, width, height]);

  if (failed) return <p className="rounded-lg bg-[#0f1119]/50 p-4 text-sm text-red-300">{failed}</p>;
  return (
    <div ref={wrap} className="overflow-hidden rounded-lg bg-[#0f1119]" style={{ height }}>
      <canvas ref={canvas} className="h-full w-full cursor-grab touch-none" style={{ width, height }}
        onPointerDown={(ev) => { drag.current = { x: ev.clientX, y: ev.clientY, azimuth: cam.azimuth, elevation: cam.elevation }; ev.currentTarget.setPointerCapture(ev.pointerId); }}
        onPointerMove={(ev) => {
          const d = drag.current;
          if (!d) return;
          setCam((c) => ({ ...c, azimuth: d.azimuth - (ev.clientX - d.x) * 0.4, elevation: Math.max(-5, Math.min(80, d.elevation + (ev.clientY - d.y) * 0.3)) }));
        }}
        onPointerUp={() => { drag.current = null; }} />
    </div>
  );
}

export function FixtureLibraryTab({ equipment, canManage, onOpenFiles }: Props) {
  const { showSnackbar } = useSnackbar();
  const { showConfirm } = useDialog();
  const input = useRef<HTMLInputElement>(null);
  const [entry, setEntry] = useState<FixtureLibraryEntry | null>(null);
  const [visual, setVisual] = useState<VisualCatalogItem | null>(null);
  const [files, setFiles] = useState<{ id: string; file_name: string; file_url: string; mime_type: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [modeIndex, setModeIndex] = useState(0);
  const [tilt, setTilt] = useState(20);
  const id: string = equipment?.id;

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [fixture, profile, docs] = await Promise.all([
        supabase.from(FIXTURE_LIBRARY_TABLE).select('*').eq('equipment_id', id).maybeSingle(),
        supabase.from('equipment_visual_profiles').select('*').eq('equipment_id', id).maybeSingle(),
        supabase.from('equipment_files').select('id,file_name,file_url,mime_type').eq('equipment_id', id).order('created_at'),
      ]);
      setEntry(fixture.error ? null : fixtureLibraryFromRow(fixture.data));
      const record = profile.data ? visualProfileFromRow(profile.data) : null;
      setVisual(record && record.kind === 'fixture' ? visualCatalogItem({ ...equipment, id }, record) : null);
      setFiles((docs.data || []) as never);
    } finally {
      setLoading(false);
    }
  }, [id, equipment]);

  useEffect(() => {
    load().catch((error) => console.error('FixtureLibraryTab', error));
  }, [load]);

  const definition = entry?.definition ?? null;
  const mode = definition?.modes[Math.min(modeIndex, definition.modes.length - 1)] ?? null;
  const wheels = useMemo(() => (definition ? fixtureWheels(definition) : []), [definition]);
  const facts = useMemo(() => bodyFacts(visual), [visual]);
  const manuals = files.filter((f) => /pdf/i.test(f.mime_type) || /\.pdf$/i.test(f.file_name));
  const beam = definition?.physical?.beamDeg ?? facts?.beam ?? null;
  const p = definition?.physical;

  const importFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      // Plik projektu / biblioteki Mavinci LIVE może mieć listę urządzeń — bierzemy pierwsze z kanałami i trybami.
      const candidate = Array.isArray(parsed) ? parsed[0] : Array.isArray(parsed?.fixtures) ? parsed.fixtures[0] : parsed;
      const check = checkFixtureDefinition(candidate);
      if (!check.definition) throw new Error(check.error);
      await bridge({ op: 'fixtureProfile', id, data: { definition: check.definition } });
      showSnackbar('Opis lampy zapisany w bibliotece.', 'success');
      await load();
    } catch (error) {
      showSnackbar(error instanceof Error ? error.message : 'Nie udało się wczytać pliku.', 'error');
    }
  };

  const download = () => {
    if (!definition) return;
    const blob = new Blob([JSON.stringify(definition, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${definition.manufacturer} ${definition.model}.json`.replace(/[^\p{L}\d .\-_]/gu, '');
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async () => {
    if (!(await showConfirm('Usunąć opis lampy z biblioteki? Mavinci LIVE przestanie go dostawać z CRM (patch już zrobiony zostaje).'))) return;
    try {
      await bridge({ op: 'fixtureProfile', id, data: { definition: null } });
      showSnackbar('Opis lampy usunięty.', 'success');
      await load();
    } catch (error) {
      showSnackbar(error instanceof Error ? error.message : 'Nie udało się usunąć.', 'error');
    }
  };

  if (loading) return <p className={`${MUTED} p-6`}>Wczytywanie biblioteki lampy…</p>;

  return (
    <div className="space-y-4">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h3 className="flex items-center gap-2 text-lg font-medium text-[#e5e4e2]"><BookOpen className="h-5 w-5 text-[#d3bb73]" />Biblioteka lampy</h3>
          <p className={MUTED}>
            {definition
              ? `${definition.manufacturer} ${definition.model} · ${definition.modes.length} ${definition.modes.length === 1 ? 'tryb' : 'tryby'} DMX`
                + (entry?.updatedAt ? ` · zmieniony ${new Date(entry.updatedAt).toLocaleDateString('pl-PL')}` : '')
              : 'Ta lampa nie ma jeszcze opisu kanałów. Wczytaj plik urządzenia (.json) z biblioteki Mavinci LIVE.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {definition && <button className={BUTTON} onClick={download}><Download className="h-4 w-4" />Pobierz opis</button>}
          {canManage && (
            <>
              <button className={BUTTON} onClick={() => input.current?.click()}><Upload className="h-4 w-4" />{definition ? 'Zastąp z pliku' : 'Wczytaj z pliku'}</button>
              {definition && <button className={BUTTON} onClick={remove}><Trash2 className="h-4 w-4" />Usuń</button>}
              <input ref={input} type="file" accept=".json,application/json" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={CARD}>
          <h4 className={TITLE}><Box className="h-4 w-4 text-[#d3bb73]" />Makieta 3D i wymiary</h4>
          {visual ? (
            <>
              <FixturePreview entry={visual} tilt={tilt} />
              {visual.defaults.type === 'moving_head' && (
                <label className="mt-3 block text-sm text-[#e5e4e2]/80">
                  Pochylenie głowicy: {tilt}°
                  <input type="range" min={-45} max={90} step={5} value={tilt} onChange={(e) => setTilt(Number(e.target.value))} className="w-full accent-[#d3bb73]" />
                </label>
              )}
              {facts && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className={MUTED}>{facts.flat ? 'Wysokość (głowica w górę)' : 'Wysokość'}</dt><dd className="text-[#e5e4e2]">{mm(facts.up.h)}</dd>
                  {facts.flat && (<><dt className={MUTED}>Wysokość (głowica poziomo)</dt><dd className="text-[#e5e4e2]">{mm(facts.flat.h)}</dd></>)}
                  <dt className={MUTED}>Szerokość</dt><dd className="text-[#e5e4e2]">{mm(facts.up.w)}</dd>
                  <dt className={MUTED}>Głębokość</dt><dd className="text-[#e5e4e2]">{mm(facts.up.d)}</dd>
                  <dt className={MUTED}>Bryła</dt><dd className="text-[#e5e4e2]">{facts.source}</dd>
                </dl>
              )}
            </>
          ) : (
            <p className={MUTED}>Brak wpisu „Wizualizacja” jako urządzenie oświetleniowe — dodaj go w zakładce „Wizualizacja”, żeby zobaczyć makietę.</p>
          )}
        </section>

        <div className="space-y-4">
          <section className={CARD}>
            <h4 className={TITLE}><FileText className="h-4 w-4 text-[#d3bb73]" />Instrukcja i karta producenta</h4>
            <ul className="space-y-2 text-sm">
              {equipment?.user_manual_url && (
                <li><a href={equipment.user_manual_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-[#d3bb73] hover:underline"><ExternalLink className="h-4 w-4" />Instrukcja (link z karty)</a></li>
              )}
              {manuals.map((f) => (
                <li key={f.id}><a href={f.file_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-[#d3bb73] hover:underline"><FileText className="h-4 w-4" />{f.file_name}</a></li>
              ))}
              {!equipment?.user_manual_url && !manuals.length && <li className={MUTED}>Brak instrukcji. Dodaj link w „Podstawowe” albo plik PDF w „Pliki”.</li>}
            </ul>
            {onOpenFiles && <button className={`${BUTTON} mt-3`} onClick={onOpenFiles}>Pliki lampy</button>}
          </section>

          <section className={CARD}>
            <h4 className={TITLE}>Wiązka, ruch i zasilanie</h4>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className={MUTED}>Kąt wiązki</dt><dd className="text-[#e5e4e2]">{beam ? (beam[0] === beam[1] ? `${beam[0]}°` : `${beam[0]}–${beam[1]}° (zoom)`) : visual?.catalog.light.beam ? `${visual.catalog.light.beam}°` : '—'}</dd>
              <dt className={MUTED}>Pan / tilt</dt><dd className="text-[#e5e4e2]">{p?.panMaxDeg || p?.tiltMaxDeg ? `${p?.panMaxDeg ?? '—'}° / ${p?.tiltMaxDeg ?? '—'}°` : '—'}</dd>
              <dt className={MUTED}>Moc</dt><dd className="text-[#e5e4e2]">{p?.powerW ? `${p.powerW} W` : '—'}</dd>
              <dt className={MUTED}>Waga</dt><dd className="text-[#e5e4e2]">{p?.weightKg ?? equipment?.weight_kg ? `${p?.weightKg ?? equipment.weight_kg} kg` : '—'}</dd>
            </dl>
          </section>
        </div>
      </div>

      {definition && (
        <section className={CARD}>
          <h4 className={TITLE}>Gobosy, koło kolorów i pryzmat</h4>
          {wheels.length ? (
            <div className="space-y-3">
              {wheels.map((w) => (
                <div key={w.key}>
                  <p className="mb-1 text-sm text-[#e5e4e2]/80">{w.title}{w.rotation ? ' · z obrotem koła' : ''}</p>
                  <div className="flex flex-wrap gap-2">
                    {w.slots.map((s) => (
                      <span key={`${s.from}-${s.to}`} className="flex items-center gap-1.5 rounded-md border border-[#d3bb73]/10 bg-[#0f1119] px-2 py-1 text-xs text-[#e5e4e2]">
                        {s.color && <span className="h-3 w-3 rounded-full border border-white/20" style={{ background: s.color }} />}
                        {s.label || `${s.from}–${s.to}`}<span className="text-[#e5e4e2]/40">{s.from}–{s.to}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : <p className={MUTED}>Lampa nie ma kół gobo ani koła kolorów (kolor z diod).</p>}
        </section>
      )}

      {definition && mode && (
        <section className={CARD}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-base font-medium text-[#e5e4e2]">Tryby i kanały DMX</h4>
            <div className="flex flex-wrap gap-1">
              {definition.modes.map((m, i) => (
                <button key={m.name} onClick={() => setModeIndex(i)}
                  className={`rounded-md px-2.5 py-1 text-xs ${i === modeIndex ? 'bg-[#d3bb73] text-[#1c1f33]' : 'border border-[#d3bb73]/20 text-[#e5e4e2]/80 hover:bg-[#d3bb73]/10'}`}>
                  {m.name} · {m.channels.length} kan.
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-[#e5e4e2]/50"><th className="py-1 pr-3">Kanał</th><th className="py-1 pr-3">Nazwa</th><th className="py-1 pr-3">Funkcja</th><th className="py-1">Zakresy</th></tr></thead>
              <tbody>
                {fixtureModeRows(definition, mode).map(({ dmx, key, channel }) => (
                  <tr key={dmx} className="border-t border-[#d3bb73]/5 align-top">
                    <td className="py-1.5 pr-3 font-mono text-[#e5e4e2]/70">{dmx}</td>
                    <td className="py-1.5 pr-3 text-[#e5e4e2]">{channel ? channel.name : <span className="text-[#e5e4e2]/40">rezerwa</span>}{channel?.pixel ? <span className="ml-1 text-xs text-[#e5e4e2]/40">({channel.pixel})</span> : null}</td>
                    <td className="py-1.5 pr-3">
                      {channel && <span className={`rounded px-1.5 py-0.5 text-xs ${FAMILY_COLOR[fixtureAttributeFamily(channel.attribute)]}`}>{fixtureAttributeLabel(channel.attribute)}{channel.fineOf ? ' (dokładny)' : ''}</span>}
                    </td>
                    <td className="py-1.5 text-xs text-[#e5e4e2]/60">
                      {channel?.ranges?.length
                        ? <details><summary className="cursor-pointer">{channel.ranges.length} {channel.ranges.length === 1 ? 'zakres' : 'zakresów'}</summary>
                          <ul className="mt-1 space-y-0.5">{channel.ranges.map((r) => <li key={`${r.from}-${r.to}`}><span className="font-mono">{r.from}–{r.to}</span> {r.label}</li>)}</ul></details>
                        : key ? '0–255' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
