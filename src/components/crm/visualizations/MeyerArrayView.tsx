'use client';

import { useRef, useState } from 'react';
import {
  MEYER_GRID_BOXES, MEYER_LINK, meyerAngleText, meyerGridPoint, meyerHardwareSide, meyerPoint, meyerSideOutline, type MeyerRig,
} from '@/lib/CRM/visualizations/visualizationMeyer';

/**
 * Grono LINA z boku i kąty skrzynia po skrzyni — olinowanie Meyer Sound w edytorze wizualizacji (jak `MeyerArrayView` na Macu).
 * Rysunek z wymiarów producenta (`meyerRig`: obrys skrzyń, rama MG-MINA/LINA, łączniki GuideALinks ze sworzniami; przód w prawo,
 * z pochyleniem elementu), obok wiersze od góry — jeden na skrzynię (wybór kąta i kąt skrzyni) i wiersz ramy (nad gronem
 * podwieszonym, pod stosem). Skala i przesunięcie rysunku są dobrane tak, żeby skrzynie stały na wysokości swoich wierszy;
 * cienka linia prowadzi od frontu skrzyni (i od ramy) do jej wiersza. Najechanie na wiersz podświetla skrzynię, jej oś i łączniki,
 * które ustawia jej kąt (`MeyerLink.row`); kliknięcie skrzyni na rysunku przenosi do jej wiersza. Od u444 także LINA na jarzmie
 * MYA i uchwycie U MUB: zamiast ramy — uchwyt z boku (`meyerHardwareSide`) i wiersz z jego nazwą.
 */

export interface MeyerArrayOption { value: string; label: string; title?: string }

export interface MeyerArrayRow {
  /** Wybrana wartość (`null` — skrzynia bez kąta do ustawienia, np. dolna w stosie bez ramy). */
  value: string | null;
  options: MeyerArrayOption[];
  onChange: (value: string) => void;
  /** Co ustawia wybór (dymek i opis dla czytnika ekranu). */
  title: string;
  /** Tekst zamiast wyboru, gdy `value` to `null`. */
  note?: string;
}

/** Wiersz ramy: orientacja ramy grona podwieszonego (wybór; nazwy opcji zaczynają się od „Rama”), stos na ramie (przełącznik
 * z nazwą ramy) albo uchwyt (u444 — nazwa). */
export type MeyerArrayFrame =
  | { kind: 'select'; title: string; value: string; options: MeyerArrayOption[]; onChange: (value: string) => void }
  | { kind: 'toggle'; title: string; label: string; checked: boolean; onChange: (checked: boolean) => void }
  | { kind: 'label'; title: string; text: string };

type P2 = [number, number];

/** Wiersz listy [px]: wysokość i odstęp (`h-8`, `space-y-1`). */
const ROW = 32;
const GAP = 4;
/** Rysunek: szerokość i margines [px]. */
const WIDTH = 100;
const PAD = 6;
/** Promień sworznia GuideALinka [m] (jak w bryle LINA). */
const PIN = 0.0085;
const GOLD = '#d3bb73';
const LIGHT = '#e5e4e2';
const BODY = '#3a3d45';
const STEEL = '#a9aeb5';
const smallSelect = 'w-full min-w-0 rounded-md border border-[#d3bb73]/15 bg-[#0f1119] py-1 pl-1.5 pr-1 text-xs text-[#e5e4e2] outline-none '
  + 'focus:border-[#d3bb73]/40 disabled:opacity-50';

/** Skala [px/m] i punkt rysunku dla punktu elementu: skrzynie (i rama) jak najbliżej środków swoich wierszy (najmniejsze
 * kwadraty), skala nie większa niż pozwala szerokość i wysokość rysunku. */
function fit(rig: MeyerRig, targets: { z: number; y: number }[], height: number) {
  const n = targets.length;
  const mz = targets.reduce((sum, t) => sum + t.z, 0) / n;
  const my = targets.reduce((sum, t) => sum + t.y, 0) / n;
  let szz = 0;
  let szy = 0;
  for (const t of targets) {
    szz += (t.z - mz) ** 2;
    szy += (t.z - mz) * (t.y - my);
  }
  const { x0, x1, z0, z1 } = rig.bounds;
  const limit = Math.min((WIDTH - 2 * PAD) / Math.max(x1 - x0, 1e-3), (height - 2 * PAD) / Math.max(z1 - z0, 1e-3));
  const best = szz > 1e-9 ? -szy / szz : limit;
  const s = best > 0 ? Math.min(best, limit) : limit;
  // y = off − s·z; rysunek w całości w ramce (dół ma pierwszeństwo, gdy się nie mieści — nie zdarza się przy tej skali).
  const off = Math.min(Math.max(my + s * mz, PAD + s * z1), height - PAD + s * z0);
  const ox = PAD + (WIDTH - 2 * PAD - s * (x1 - x0)) * 0.35 - s * x0;
  return { s, at: (p: P2): P2 => [ox + s * p[0], off - s * p[1]] };
}

export default function MeyerArrayView({ rig, rows, frame, canEdit }: {
  rig: MeyerRig;
  /** Wiersze skrzyń od góry (tyle, ile skrzyń). */
  rows: MeyerArrayRow[];
  frame: MeyerArrayFrame;
  canEdit: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const selects = useRef<(HTMLSelectElement | null)[]>([]);
  /** Podświetlony wiersz: skrzynia (od 0) albo rama (−1). */
  const active = hover ?? focus;
  const count = rig.cabinets.length;
  const frameTop = rig.flown;
  const listRows = count + 1;
  const height = listRows * ROW + (listRows - 1) * GAP;
  const centerY = (row: number) => row * (ROW + GAP) + ROW / 2;
  const cabinetRow = (k: number) => k + (frameTop ? 1 : 0);
  const targets = rig.cabinets.map((pose, k) => ({ z: pose.z, y: centerY(cabinetRow(k)) }));
  const grid = rig.grid;
  const box = grid ? MEYER_GRID_BOXES[grid.model] : null;
  // Rama (obrys) albo uchwyt z boku (u444; pierwszy wielokąt — sam uchwyt, do linii od wiersza).
  const frameShapes: P2[][] | null = grid && box
    ? [([[box.x0, box.z0], [box.x1, box.z0], [box.x1, box.z1], [box.x0, box.z1]] as P2[]).map(([px, pz]) => meyerGridPoint(grid, px, pz))]
    : rig.hardware ? meyerHardwareSide(rig) : null;
  const main = frameShapes?.[0] ?? null;
  if (main) targets.push({ z: main.reduce((sum, p) => sum + p[1], 0) / main.length, y: centerY(frameTop ? 0 : listRows - 1) });
  const view = fit(rig, targets, height);
  /** Początek linii od ramy (uchwytu) do jej wiersza: przedni koniec na rysunku, w połowie wysokości. */
  const frameLeader: P2 | null = main
    ? [Math.max(...main.map((p) => view.at(p)[0])), main.reduce((sum, p) => sum + view.at(p)[1], 0) / main.length]
    : null;
  const points = (list: P2[]) => list.map((p) => view.at(p).map((v) => v.toFixed(1)).join(',')).join(' ');
  // Rama pod skrzyniami; uchwyt (u444) na skrzyniach — boki uchwytu U i płytki MPA są na zewnątrz skrzyń.
  const framePolygons = frameShapes?.map((shape, i) => (
    <polygon key={`frame-${i}`} points={points(shape)} pointerEvents="none"
      fill={active === -1 ? GOLD : '#4a4e55'} fillOpacity={active === -1 ? 0.35 : rig.hardware ? 0.85 : 1} stroke={active === -1 ? GOLD : LIGHT}
      strokeOpacity={active === -1 ? 1 : 0.35} />
  ));
  const outline = meyerSideOutline(rig.model);
  const frontX = outline[0][0];
  const linkWidth = Math.max(1.5, MEYER_LINK.width * view.s);
  const pin = Math.max(1.2, PIN * view.s);
  const floor = view.at([0, 0])[1];

  const frameRow = (
    <li className={`flex h-8 items-center gap-1 rounded-md px-1 ${active === -1 ? 'bg-[#d3bb73]/15' : ''}`}
      onMouseEnter={() => setHover(-1)} onMouseLeave={() => setHover(null)}>
      {frame.kind === 'label' ? (
        <span className="min-w-0 flex-1 truncate text-xs text-[#e5e4e2]/80" title={frame.title}>{frame.text}</span>
      ) : frame.kind === 'select' ? (
        <select className={smallSelect} disabled={!canEdit} value={frame.value} title={frame.title} aria-label={frame.title}
          onFocus={() => setFocus(-1)} onBlur={() => setFocus(null)} onChange={(e) => frame.onChange(e.target.value)}>
          {frame.options.map((o) => <option key={o.value} value={o.value} title={o.title}>{o.label}</option>)}
        </select>
      ) : (
        <label className="flex min-w-0 flex-1 items-center gap-1 text-xs text-[#e5e4e2]/80" title={frame.title}>
          <input type="checkbox" disabled={!canEdit} checked={frame.checked} onChange={(e) => frame.onChange(e.target.checked)}
            onFocus={() => setFocus(-1)} onBlur={() => setFocus(null)} />
          <span className="truncate">{frame.label}</span>
        </label>
      )}
    </li>
  );

  return (
    <div className="flex gap-2">
      <svg width={WIDTH} height={height} viewBox={`0 0 ${WIDTH} ${height}`} className="shrink-0 rounded-md bg-[#0f1119]/60" role="img"
        aria-label="Grono z boku — przód w prawo">
        {!rig.flown && (
          <>
            <rect x={0} y={floor} width={WIDTH} height={Math.max(0, height - floor)} fill={LIGHT} fillOpacity={0.04} />
            <line x1={0} x2={WIDTH} y1={floor} y2={floor} stroke={LIGHT} strokeOpacity={0.3} />
          </>
        )}
        {frameLeader && (
          <line x1={frameLeader[0]} y1={frameLeader[1]} x2={WIDTH} y2={centerY(frameTop ? 0 : listRows - 1)}
            stroke={active === -1 ? GOLD : LIGHT} strokeOpacity={active === -1 ? 0.8 : 0.22} strokeDasharray="2 2" />
        )}
        {rig.cabinets.map((pose, k) => {
          const [fx, fy] = view.at(meyerPoint(pose, frontX, 0));
          const on = active === k;
          const t = (pose.a * Math.PI) / 180;
          // Oś skrzyni (po najechaniu) do prawej krawędzi rysunku — kąt jak w wierszu.
          const axis = on && Math.cos(t) > 0.05 ? fy + ((WIDTH - fx) * Math.sin(t)) / Math.cos(t) : null;
          return (
            <g key={`leader-${k}`} pointerEvents="none">
              <line x1={fx} y1={fy} x2={WIDTH} y2={centerY(cabinetRow(k))} stroke={on ? GOLD : LIGHT} strokeOpacity={on ? 0.5 : 0.22}
                strokeDasharray="2 2" />
              {axis !== null && <line x1={fx} y1={fy} x2={WIDTH} y2={axis} stroke={GOLD} strokeOpacity={0.95} strokeWidth={1.25} />}
            </g>
          );
        })}
        {!rig.hardware && framePolygons}
        {rig.cabinets.map((pose, k) => {
          const on = active === k;
          const shape = outline.map(([px, pz]) => meyerPoint(pose, px, pz));
          const [cx, cy] = view.at([pose.x, pose.z]);
          const [a, b] = [view.at(shape[0]), view.at(shape[1])];
          const tall = rig.cabinet.height * view.s;
          return (
            <g key={`cabinet-${k}`} className={rows[k]?.value !== null ? 'cursor-pointer' : undefined}
              onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)} onClick={() => selects.current[k]?.focus()}>
              <polygon points={points(shape)} fill={on ? GOLD : BODY} fillOpacity={on ? 0.35 : 1} stroke={on ? GOLD : LIGHT}
                strokeOpacity={on ? 1 : 0.45} strokeLinejoin="round" />
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={on ? GOLD : LIGHT} strokeOpacity={0.85} strokeWidth={1.5} />
              {tall >= 8 && (
                <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(10, tall * 0.6)}
                  fill={on ? GOLD : LIGHT}>{k + 1}</text>
              )}
            </g>
          );
        })}
        {rig.links.map((link, i) => {
          const on = link.row !== undefined && link.row === active;
          const [from, to] = [view.at(link.from), view.at(link.to)];
          const color = on ? GOLD : STEEL;
          return (
            <g key={`link-${i}`} pointerEvents="none">
              <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} stroke={color} strokeOpacity={on ? 1 : 0.8} strokeWidth={linkWidth}
                strokeLinecap="round" />
              <circle cx={from[0]} cy={from[1]} r={pin} fill={color} />
              <circle cx={to[0]} cy={to[1]} r={pin} fill={color} />
            </g>
          );
        })}
        {rig.hardware && framePolygons}
      </svg>
      <ol className="min-w-0 flex-1 space-y-1">
        {frameTop && frameRow}
        {rig.cabinets.map((pose, k) => {
          const row = rows[k];
          return (
            <li key={k} className={`flex h-8 items-center gap-1 rounded-md px-1 ${active === k ? 'bg-[#d3bb73]/15' : ''}`}
              onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}>
              <span className="w-4 shrink-0 text-center text-xs font-medium text-[#d3bb73]">{k + 1}</span>
              {row && row.value !== null ? (
                <select ref={(el) => { selects.current[k] = el; }} className={smallSelect} disabled={!canEdit} value={row.value}
                  title={row.title} aria-label={`Skrzynia ${k + 1}: ${row.title}`} onFocus={() => setFocus(k)} onBlur={() => setFocus(null)}
                  onChange={(e) => row.onChange(e.target.value)}>
                  {row.options.map((o) => <option key={o.value} value={o.value} title={o.title}>{o.label}</option>)}
                </select>
              ) : (
                <span className="min-w-0 flex-1 truncate text-xs text-[#e5e4e2]/50">{row?.note ?? ''}</span>
              )}
              <span className="w-9 shrink-0 text-right text-xs tabular-nums text-[#e5e4e2]/70" title="Kąt skrzyni (downtilt z minusem)">
                {meyerAngleText(pose.a)}
              </span>
            </li>
          );
        })}
        {!frameTop && frameRow}
      </ol>
    </div>
  );
}
