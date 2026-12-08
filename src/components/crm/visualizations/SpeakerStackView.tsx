'use client';

import { useEffect, useRef, useState } from 'react';
import { SPEAKER_DELAY_LIMITS, type SpeakerCabinet } from '@/lib/CRM/visualizations/visualizationScene';

/**
 * Skrzynie w stosie (u437) — rysunek stosu z boku i wiersz na skrzynię od góry (jak `SpeakerStackView` na Macu): przodem / tyłem
 * (kardioida — skrzynia obrócona o 180°), opóźnienie [ms] i polaryzacja wyjścia procesora dla MAPP 3D. Skrzynie na rysunku stoją
 * na wysokości swoich wierszy, front zaznaczony grubą linią i strzałką kierunku. Kliknięcie skrzyni na rysunku przenosi do jej
 * wiersza; `focus` — skrzynia wskazana kliknięciem w widoku (podświetlona i przewinięta do widoku).
 */

/** Wiersz listy [px] i odstęp (`h-8`, `space-y-1`). */
const ROW = 32;
const GAP = 4;
const WIDTH = 72;
const PAD = 6;
const GOLD = '#d3bb73';
const LIGHT = '#e5e4e2';
const BODY = '#3a3d45';
const REAR = '#e07a1f';
const field = 'w-full min-w-0 rounded-md border border-[#d3bb73]/15 bg-[#0f1119] px-1.5 py-1 text-xs text-[#e5e4e2] outline-none '
  + 'focus:border-[#d3bb73]/40 disabled:opacity-50';
const toggle = 'shrink-0 rounded-md border px-1.5 py-1 text-xs disabled:opacity-50';

/** Opóźnienie w polu („3,8”, „0”). */
const delayText = (ms: number) => (Math.round(ms * 100) / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2, useGrouping: false });

function DelayField({ value, disabled, title, onFocus, onBlur, onCommit }: {
  value: number; disabled: boolean; title: string; onFocus: () => void; onBlur: () => void; onCommit: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.').trim() || '0');
    if (Number.isFinite(n)) onCommit(Math.min(SPEAKER_DELAY_LIMITS.max, Math.max(SPEAKER_DELAY_LIMITS.min, Math.round(n * 100) / 100)));
    setDraft(null);
  };
  return (
    <input type="text" inputMode="decimal" className={`${field} text-right tabular-nums`} disabled={disabled} title={title} aria-label={title}
      value={draft ?? delayText(value)} onChange={(e) => setDraft(e.target.value)} onFocus={onFocus}
      onBlur={() => { commit(); onBlur(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setDraft(null); (e.target as HTMLInputElement).blur(); }
      }} />
  );
}

export default function SpeakerStackView({ stack, cabinets, canEdit, focus, onRear, onCabinet }: {
  /** Skrzynie od góry w układzie elementu (`speakerStack`). */
  stack: { poses: { x: number; z: number; a: number }[]; depth: number; height: number; flown: boolean };
  cabinets: SpeakerCabinet[];
  canEdit: boolean;
  /** Skrzynia wskazana w widoku (od góry) i licznik kliknięć (to samo wskazanie drugi raz też przewija). */
  focus: { index: number; seq: number } | null;
  /** Przodem / tyłem — rodzic ustawia też opóźnienie i polaryzację z zaleceń producenta. */
  onRear: (index: number, rear: boolean) => void;
  onCabinet: (index: number, patch: Partial<SpeakerCabinet>) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const count = stack.poses.length;
  useEffect(() => {
    if (!focus || focus.index >= count) return;
    setPicked(focus.index);
    rows.current[focus.index]?.scrollIntoView({ block: 'nearest' });
  }, [focus, count]);
  const active = hover ?? edit ?? picked;
  const height = count * ROW + (count - 1) * GAP;
  const pitch = ROW + GAP;
  // Skala rysunku: skrzynia na wysokość wiersza z odstępem, w szerokości rysunku (miejsce na strzałkę kierunku).
  const s = Math.min((pitch - 2) / stack.height, (WIDTH - 2 * PAD - 14) / stack.depth);
  const w = stack.depth * s;
  const h = stack.height * s;
  const cx = WIDTH / 2;
  const centerY = (k: number) => k * pitch + ROW / 2;
  const bottom = centerY(count - 1) + h / 2;
  const top = centerY(0) - h / 2;

  return (
    <div className="flex gap-2">
      <svg width={WIDTH} height={height} viewBox={`0 0 ${WIDTH} ${height}`} className="shrink-0 rounded-md bg-[#0f1119]/60" role="img"
        aria-label={`Stos ${count} skrzyń z boku — przód w prawo`}>
        {stack.flown
          ? <line x1={cx} x2={cx} y1={0} y2={Math.max(0, top)} stroke={LIGHT} strokeOpacity={0.35} strokeDasharray="2 2" />
          : <line x1={0} x2={WIDTH} y1={Math.min(height, bottom + 1)} y2={Math.min(height, bottom + 1)} stroke={LIGHT} strokeOpacity={0.3} />}
        {stack.poses.map((_, k) => {
          const cabinet = cabinets[k];
          const on = active === k;
          const y = centerY(k);
          const front = cabinet.rear ? cx - w / 2 : cx + w / 2;
          const dir = cabinet.rear ? -1 : 1;
          const tip = front + dir * 9;
          const color = cabinet.rear ? REAR : LIGHT;
          return (
            <g key={k} className="cursor-pointer" onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}
              onClick={() => { setPicked(k); rows.current[k]?.querySelector('button')?.focus(); }}>
              <rect x={cx - w / 2} y={y - h / 2} width={w} height={h} rx={1.5} fill={on ? GOLD : BODY} fillOpacity={on ? 0.35 : 1}
                stroke={on ? GOLD : LIGHT} strokeOpacity={on ? 1 : 0.45} />
              <line x1={front} x2={front} y1={y - h / 2 + 1} y2={y + h / 2 - 1} stroke={on ? GOLD : color} strokeWidth={2.5} />
              <polyline points={`${front + dir * 3},${y - 3.5} ${tip},${y} ${front + dir * 3},${y + 3.5}`} fill="none"
                stroke={on ? GOLD : color} strokeWidth={1.25} strokeLinejoin="round" />
              {h >= 10 && (
                <text x={cx} y={y} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(10, h * 0.55)} fill={on ? GOLD : LIGHT}>
                  {k + 1}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <ol className="min-w-0 flex-1 space-y-1">
        {stack.poses.map((_, k) => {
          const cabinet = cabinets[k];
          const label = `Skrzynia ${k + 1} od góry`;
          return (
            <li key={k} ref={(el) => { rows.current[k] = el; }}
              className={`flex h-8 items-center gap-1 rounded-md px-1 ${active === k ? 'bg-[#d3bb73]/15' : ''}`}
              onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}>
              <span className="w-4 shrink-0 text-center text-xs font-medium text-[#d3bb73]">{k + 1}</span>
              <button type="button" disabled={!canEdit} onFocus={() => setEdit(k)} onBlur={() => setEdit(null)}
                className={`${toggle} w-14 ${cabinet.rear ? 'border-[#e07a1f]/50 bg-[#e07a1f]/15 text-[#f0a35e]' : 'border-[#d3bb73]/15 text-[#e5e4e2]/80'}`}
                title={`${label}: ${cabinet.rear ? 'tyłem — kliknij, żeby obrócić przodem' : 'przodem — kliknij, żeby obrócić tyłem (kardioida)'}`}
                onClick={() => onRear(k, !cabinet.rear)}>
                {cabinet.rear ? 'Tyłem' : 'Przodem'}
              </button>
              <DelayField value={cabinet.delay} disabled={!canEdit} title={`${label}: opóźnienie [ms]`} onFocus={() => setEdit(k)}
                onBlur={() => setEdit(null)} onCommit={(ms) => { if (ms !== cabinet.delay) onCabinet(k, { delay: ms }); }} />
              <span className="shrink-0 text-[11px] text-[#e5e4e2]/50">ms</span>
              <button type="button" disabled={!canEdit} onFocus={() => setEdit(k)} onBlur={() => setEdit(null)}
                className={`${toggle} w-7 font-semibold ${cabinet.invert ? 'border-[#e07a1f]/50 bg-[#e07a1f]/15 text-[#f0a35e]' : 'border-[#d3bb73]/15 text-[#e5e4e2]/80'}`}
                title={`${label}: polaryzacja ${cabinet.invert ? 'odwrócona (−) — kliknij, żeby przywrócić +' : 'normalna (+) — kliknij, żeby odwrócić'}`}
                onClick={() => onCabinet(k, { invert: !cabinet.invert })}>
                {cabinet.invert ? '−' : '+'}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
