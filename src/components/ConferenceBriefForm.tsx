'use client';

import InquiryWizard from '@/components/inquiry/InquiryWizard';

/**
 * Zapytanie na stronie konferencji w mieście — od u352 kreator zapytania (rodzaj „Konferencja”, miasto i zakres podpowiedziane),
 * z orientacyjnymi widełkami z cennika. Zastępuje zwinięty „krótki brief konferencji”.
 */
export default function ConferenceBriefForm({ cityName, citySlug }: { cityName: string; citySlug: string }) {
  return (
    <div id={`zapytanie-${citySlug}`} className="mt-8 scroll-mt-24 rounded-2xl bg-[#491529]/25 p-5 sm:p-7">
      <h3 className="text-lg text-[#d3bb73]">Zapytaj o termin i orientacyjny koszt</h3>
      <p className="mt-2 text-sm leading-6 text-white/65">Trzy krótkie kroki. Nie musisz znać wszystkich szczegółów.</p>
      <div className="mt-6">
        <InquiryWizard preset={{ eventType: 'conference', city: cityName, scopes: ['sound', 'led'] }} section="conference-city" />
      </div>
    </div>
  );
}
