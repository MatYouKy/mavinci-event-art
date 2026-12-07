'use client';

import type { ReactNode } from 'react';
import Popover from '@/components/UI/Tooltip';

/**
 * Dymek „co to” przy przyciskach z samą ikoną w edytorze wizualizacji (jak `infoPopover` na Macu): po najechaniu nazwa
 * i krótki opis. Dymek CRM (`components/UI/Tooltip`), zamiast podpowiedzi przeglądarki (`title`), która pokazuje się
 * dopiero po dłuższej chwili.
 */
export default function VisualizationHint({ title, text, placement = 'top', children }: {
  title: string;
  text?: string;
  placement?: 'top' | 'bottom';
  children: ReactNode;
}) {
  return (
    <Popover trigger={children} placement={placement} offset={8} maxWidth={280} ariaLabel={title}>
      <p className="font-medium text-[#e5e4e2]">{title}</p>
      {text ? <p className="mt-0.5 text-xs text-[#e5e4e2]/70">{text}</p> : null}
    </Popover>
  );
}
