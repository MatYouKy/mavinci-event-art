'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { generateTimeMarkers } from '@/lib/timeline';

/**
 * Pionowa podziałka i linia „Teraz” przez cały harmonogram — od osi czasu przez fazy, inne eventy tego dnia aż po zasoby,
 * bez przerw między sekcjami. Te same znaczniki co oś (`PhaseTimelineView`): ten sam zakres, powiększenie i szerokość.
 */
export function TimelineGridLayer({
  timelineBounds,
  zoomLevel,
}: {
  timelineBounds: { start: Date; end: Date };
  zoomLevel: 'days' | 'hours' | 'quarter_hours';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(element.getBoundingClientRect().width || 1200);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const markers = useMemo(() => generateTimeMarkers(timelineBounds, zoomLevel, width), [timelineBounds, zoomLevel, width]);
  const start = timelineBounds.start.getTime();
  const total = Math.max(1, timelineBounds.end.getTime() - start);
  const nowLeft = now >= start && now <= start + total ? ((now - start) / total) * 100 : null;

  return (
    <>
      <div ref={ref} className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
        {markers.map((marker) => (
          <div
            key={marker.getTime()}
            className="absolute inset-y-0 border-l border-[#d3bb73]/10"
            style={{ left: `${((marker.getTime() - start) / total) * 100}%` }}
          />
        ))}
      </div>
      {nowLeft !== null && (
        <div
          className="pointer-events-none absolute inset-y-0 z-40 w-[2px] bg-red-500/80"
          style={{ left: `${nowLeft}%` }}
          aria-hidden="true"
        >
          <div className="absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap rounded bg-red-500 px-1 text-[10px] font-bold text-white">
            Teraz
          </div>
        </div>
      )}
    </>
  );
}
