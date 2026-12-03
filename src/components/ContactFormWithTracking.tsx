'use client';

import InquiryWizardDialog from '@/components/inquiry/InquiryWizardDialog';
import { presetFromPath, type WizardEventType, type WizardPreset } from '@/lib/website/inquiryWizard';

interface ContactFormProps {
  isOpen: boolean;
  onClose: () => void;
  sourcePage: string;
  sourceSection?: string;
  defaultCity?: string;
  defaultEventType?: string;
}

/** Dawne pola „Typ eventu” (tekst) → rodzaj w kreatorze. */
function eventTypeOf(value: string): WizardEventType | undefined {
  const text = value.toLocaleLowerCase('pl-PL');
  if (text.includes('konferenc') || text === 'conference') return 'conference';
  if (text.includes('gala')) return 'gala';
  if (text.includes('integrac') || text.includes('firmow') || text === 'corporate') return 'corporate';
  if (text.includes('wiecz')) return 'themed_party';
  if (text.includes('quiz') || text.includes('teleturn')) return 'quiz';
  return undefined;
}

/**
 * Okno „Zapytaj” na stronach usług i konferencji — od u352 kreator zapytania (3 kroki, orientacyjne widełki, zapis w CRM).
 * Podstrona wejścia i źródło wizyty zapisuje kreator; `sourcePage` (ścieżka) podpowiada rodzaj i zakres.
 */
export default function ContactFormWithTracking({ isOpen, onClose, sourcePage, sourceSection = '', defaultCity = '', defaultEventType = '' }: ContactFormProps) {
  const fromPage = sourcePage.startsWith('/') ? presetFromPath(sourcePage) : {};
  const eventType = eventTypeOf(defaultEventType) || fromPage.eventType;
  const preset: WizardPreset = { ...fromPage, ...(eventType ? { eventType } : {}), ...(defaultCity ? { city: defaultCity } : {}) };
  return <InquiryWizardDialog open={isOpen} onClose={onClose} preset={preset} section={sourceSection || 'page-dialog'} />;
}
