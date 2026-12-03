'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CalendarCheck, Phone } from 'lucide-react';
import { useEditMode } from '@/contexts/EditModeContext';
import { isSellerGuestPage } from '@/lib/seller/guestPages';
import { SITE } from '@/lib/SEO/site';
import { OPEN_INQUIRY_EVENT, presetFromPath, type WizardPreset } from '@/lib/website/inquiryWizard';
import InquiryWizardDialog from './InquiryWizardDialog';

/*
 * Stały przycisk „Zapytaj o termin” i numer telefonu na stronach WWW (u352). Na telefonie pasek na dole ekranu, na komputerze
 * przycisk w prawym dolnym rogu. Otwiera kreator z podpowiedzią z podstrony. Ten sam kreator otwierają: zdarzenie
 * `mavinci:open-inquiry` oraz przyciski w treści strony prowadzące do „/#kontakt” (poza nawigacją i stopką; na stronie głównej
 * kotwica przewija do formularza jak dotąd). Bez przycisku: CRM, portal sprzedawcy, strony gościa, logowanie i podobne.
 */

const HIDDEN = /^\/(crm|seller|login|reset-password|invitation|demo-sprzedawcy|subcontractor-confirmation|pobierz|technical)(\/|$)/;

export default function InquiryCta() {
  const pathname = usePathname() || '/';
  const { isEditMode } = useEditMode();
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<WizardPreset & { section?: string }>({});
  const hidden = HIDDEN.test(pathname) || isSellerGuestPage(pathname);

  const show = useCallback((next: WizardPreset & { section?: string }) => {
    setPreset({ ...presetFromPath(window.location.pathname), ...next });
    setOpen(true);
  }, []);

  useEffect(() => {
    if (hidden) return;
    const onOpen = (event: Event) => show(((event as CustomEvent).detail || {}) as WizardPreset & { section?: string });
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (window.location.pathname === '/') return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank' || anchor.closest('nav, header, footer, [data-inquiry-skip]')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== '/' || url.hash !== '#kontakt' || url.search) return;
      event.preventDefault();
      show({ section: 'page-cta' });
    };
    window.addEventListener(OPEN_INQUIRY_EVENT, onOpen);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener(OPEN_INQUIRY_EVENT, onOpen);
      document.removeEventListener('click', onClick);
    };
  }, [hidden, show]);

  if (hidden) return null;
  const bar = !isEditMode && !open;
  return (
    <>
      {bar && (
        <>
          <div className="h-16 sm:hidden" aria-hidden="true" />
          <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-[auto_1fr] gap-2 border-t border-[#d3bb73]/20 bg-[#140a10]/95 px-3 py-2 backdrop-blur sm:hidden">
            <a href={SITE.phoneHref} className="flex min-h-12 items-center gap-2 rounded-full border border-[#d3bb73]/40 px-4 text-sm text-[#d3bb73]">
              <Phone className="h-4 w-4" aria-hidden="true" />Zadzwoń
            </a>
            <button type="button" onClick={() => show({ section: 'sticky' })} className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#d3bb73] px-4 text-sm font-medium text-[#190f1b]">
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />Zapytaj o termin
            </button>
          </div>
          <div className="fixed bottom-6 right-[5.25rem] z-40 hidden items-center gap-2 sm:flex">
            <a href={SITE.phoneHref} className="flex h-12 items-center gap-2 rounded-full border border-[#d3bb73]/40 bg-[#140a10]/90 px-4 text-sm text-[#d3bb73] backdrop-blur hover:bg-[#140a10]">
              <Phone className="h-4 w-4" aria-hidden="true" />{SITE.telephone}
            </a>
            <button type="button" onClick={() => show({ section: 'sticky' })} className="flex h-12 items-center gap-2 rounded-full bg-[#d3bb73] px-5 text-sm font-medium text-[#190f1b] shadow-lg shadow-black/30 hover:bg-[#d3bb73]/90">
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />Zapytaj o termin
            </button>
          </div>
        </>
      )}
      <InquiryWizardDialog open={open} onClose={() => setOpen(false)} preset={preset} section={preset.section} />
    </>
  );
}
