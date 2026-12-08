'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers } from 'lucide-react';
import VisualizationCanvas, { type CanvasView } from '@/components/crm/visualizations/VisualizationCanvas';
import type { PlanLines } from '@/components/crm/visualizations/visualizationsApi';
import { CLEARANCE_DEFAULT_M, DEFAULT_ROOM, sceneKindInfo, type SceneItem } from '@/lib/CRM/visualizations/visualizationScene';
import { sceneAxis } from '@/lib/CRM/visualizations/visualizationLayout';
import { venueBounds } from '@/lib/CRM/visualizations/visualizationSolids';
import type { SharedScene } from '@/lib/visualizations/visualizationShare.server';
import VisualizationWatermark from './VisualizationWatermark';

/*
 * Scena w 3D na stronie linku dla klienta (u406): ten sam widok co w edytorze (`VisualizationCanvas` w trybie podglądu) z zapisanej
 * sceny — zawsze aktualny, bez czekania na przeliczenie. Obracanie, przesuwanie i przybliżanie (także dwoma palcami), widoki 3D,
 * z góry, z przodu i z boku, ściany do ukrycia i warstwy jak w plikach dla Capture (scena, ekrany, konstrukcje, oświetlenie,
 * nagłośnienie, stoły, dekoracje). Powierzchnie i linie predykcji MAPP 3D — tylko w edytorze. Od u413: „Światła” (start jak
 * zapisano w scenie, przełączane tylko w tym widoku) i widok „Gość” — oczami człowieka, chodzenie klawiszami i rozglądanie się.
 * Od u434 wypełnia wysokość rodzica (pierwszy ekran strony linku bez przewijania): warstwy po prawej stronie sceny, na telefonie —
 * rząd pod sceną.
 */

/** Warstwy do włączania na stronie linku — nazwy warstw rodzajów elementów (`SCENE_KINDS[].layer`). */
const LAYERS: { label: string; layers: string[] }[] = [
  { label: 'Scena i parkiet', layers: ['Scena', 'Parkiet'] },
  { label: 'Ekrany', layers: ['Ekran LED'] },
  { label: 'Konstrukcje', layers: ['Konstrukcje'] },
  { label: 'Oświetlenie', layers: ['Oświetlenie'] },
  { label: 'Nagłośnienie', layers: ['Nagłośnienie'] },
  { label: 'Stoły i krzesła', layers: ['Meble'] },
  { label: 'Dekoracje i dodatki', layers: ['Efekty i dodatki'] },
];
const PLANNING_LAYER = 'Predykcja';
const noop = () => undefined;

export default function SharedSceneViewer({ live, watermark }: { live: SharedScene; watermark: { text: string; logoUrl: string | null } }) {
  const { scene, plan, parts, catalog } = live;
  // Grafiki i wideo na ekranach (u422) — jeden słownik ścieżka → adres.
  const graphics = useMemo(() => ({ ...live.graphics, ...(live.videos ?? {}) }), [live.graphics, live.videos]);
  const items = scene.items;
  const viewRef = useRef<CanvasView | null>(null);
  const [lines, setLines] = useState<PlanLines | null>(null);
  const [off, setOff] = useState<string[]>([]);

  useEffect(() => {
    if (!plan?.lines) return;
    let alive = true;
    fetch(plan.lines).then((r) => (r.ok ? r.json() : null)).then((json) => { if (alive) setLines(json as PlanLines | null); }).catch(() => undefined);
    return () => { alive = false; };
  }, [plan?.lines]);

  const room = useMemo(() => (plan ? null : scene.room ?? { ...DEFAULT_ROOM }), [plan, scene.room]);
  const shapes = useMemo(() => scene.shapes ?? [], [scene.shapes]);
  const center = useMemo(() => {
    const b = venueBounds(lines, (plan?.parts ?? []).map((p) => ({ outline: p.outline })), room, shapes);
    return b ? { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 } : { x: 0, y: 0 };
  }, [lines, plan, room, shapes]);
  const axis = useMemo(() => sceneAxis({ items, axis: scene.axis }, center), [items, scene.axis, center]);
  const present = useMemo(() => LAYERS.filter((l) => items.some((i) => l.layers.includes(sceneKindInfo(i.kind).layer))), [items]);
  const hidden = useMemo(() => {
    const layers = new Set([PLANNING_LAYER, ...LAYERS.filter((l) => off.includes(l.label)).flatMap((l) => l.layers)]);
    return (item: SceneItem) => layers.has(sceneKindInfo(item.kind).layer);
  }, [off]);
  const toggle = (label: string) => setOff((current) => (current.includes(label) ? current.filter((l) => l !== label) : [...current, label]));

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 md:flex-row">
      {/* Znak wodny nad sceną (u410) — zrzut ekranu sceny zawsze go obejmuje; menu kontekstowe (zapisz obraz) wyłączone. */}
      <div className="relative min-h-[300px] min-w-0 flex-1 overflow-hidden rounded-2xl" onContextMenu={(e) => e.preventDefault()}>
        <VisualizationCanvas items={items} catalog={catalog} plan={plan} lines={lines} parts={parts} room={room} selection={[]} readOnly viewer
          hidden={hidden} viewRef={viewRef} onSelect={noop} onMenu={noop} onChange={noop} walls={[]} editorMode="arrange" onRoomChange={noop}
          shapes={shapes} onShapesChange={noop} baseRings={[]} drawTool={null} newShapeId={() => ''} onDrop={noop} axis={axis}
          passage={scene.clearance ?? CLEARANCE_DEFAULT_M} picking={false} pickHint={null} onPick={noop} power={[]} powerLinks={[]}
          lockedReason={null} graphics={graphics} onGraphicDrop={null} reference={null} floor={scene.floor ?? null}
          lighting={scene.lighting ?? null} />
        <VisualizationWatermark text={watermark.text} logoUrl={watermark.logoUrl} />
      </div>
      {/* Warstwy (u434): po prawej stronie sceny, na telefonie — przewijany rząd pod sceną. */}
      {present.length > 1 && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto text-sm md:w-52 md:flex-col md:items-stretch md:overflow-y-auto md:overflow-x-hidden"
          role="group" aria-label="Warstwy sceny">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-white/50 md:pb-1"><Layers className="h-4 w-4" />Warstwy</span>
          {present.map((layer) => {
            const on = !off.includes(layer.label);
            return (
              <button key={layer.label} type="button" aria-pressed={on} onClick={() => toggle(layer.label)}
                className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-left transition-colors md:w-full ${on
                  ? 'border-[color:var(--accent)] bg-white/10 text-white' : 'border-white/15 text-white/50 hover:bg-white/10'}`}>
                {layer.label}
              </button>
            );
          })}
          <span className="hidden pt-1 text-xs text-white/40 md:block">Kliknij warstwę, żeby ją ukryć albo pokazać.</span>
        </div>
      )}
    </div>
  );
}
