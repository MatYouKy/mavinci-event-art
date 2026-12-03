'use client';

import InquiryWizard from '@/components/inquiry/InquiryWizard';

/**
 * Zapytanie o wieczór tematyczny — od u352 kreator zapytania (rodzaj „Wieczór tematyczny”, miasto i motyw podpowiedziane),
 * z orientacyjnymi widełkami z cennika. `sourcePath` zostaje dla zgodności — podstronę wejścia zapisuje kreator.
 */
export default function ThemedPartyBriefForm({ sourcePath, motif = '', cityName = '' }: { sourcePath: string; motif?: string; cityName?: string }) {
  return (
    <div data-source={sourcePath} className="mt-7 rounded-2xl bg-[#190f1b]/60 p-5 sm:p-7">
      <h3 className="text-lg text-[#d3bb73]">Zapytaj o termin i orientacyjny koszt</h3>
      <p className="mt-2 text-sm leading-6 text-white/65">Trzy krótkie kroki. Nie musisz znać wszystkich szczegółów.</p>
      <div className="mt-6">
        <InquiryWizard
          preset={{ eventType: 'themed_party', scopes: ['decor', 'dj', 'light'], ...(cityName ? { city: cityName } : {}), ...(motif ? { note: `Motyw: ${motif}` } : {}) }}
          section="themed-party"
        />
      </div>
    </div>
  );
}
