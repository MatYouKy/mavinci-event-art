'use client';

import type { ReactNode } from 'react';
import Popover from '@/components/UI/Tooltip';

/** Opóźnienie dymka po najechaniu [ms]. */
const HINT_DELAY_MS = 1000;

/**
 * Dymek „co to” przy przyciskach z samą ikoną w edytorze wizualizacji (jak `infoPopover` na Macu): po najechaniu nazwa
 * i krótki opis. Dymek CRM (`components/UI/Tooltip`). Od u432 dopiero po sekundzie od najechania, a kliknięcie przycisku
 * go zamyka (i fokus po kliknięciu go nie otwiera) — nie zasłania panelu, który przycisk otwiera (np. suwaki „Światła”).
 */
export default function VisualizationHint({ title, text, placement = 'top', className, children }: {
  title: string;
  text?: string;
  /** `left` — pionowy pasek narzędzi przy prawej krawędzi widoku (u495). */
  placement?: 'top' | 'bottom' | 'left';
  /** Klasy obudowy przycisku (np. `w-full` w siatce przycisków). */
  className?: string;
  children: ReactNode;
}) {
  return (
    <Popover trigger={children} placement={placement} offset={8} maxWidth={280} ariaLabel={title} triggerClassName={className}
      openDelayMs={HINT_DELAY_MS} quietOnClick>
      <p className="font-medium text-[#e5e4e2]">{title}</p>
      {text ? <p className="mt-0.5 text-xs text-[#e5e4e2]/70">{text}</p> : null}
    </Popover>
  );
}
