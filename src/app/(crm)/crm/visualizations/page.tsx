import { Suspense } from 'react';
import VisualizationsWorkspace from '@/components/crm/visualizations/VisualizationsWorkspace';

export const metadata = { title: 'Wizualizacje' };

// „Wizualizacje” (osobna sekcja menu od u466): scena na rzucie sali, widoki dla klienta, pliki Capture i MAPP 3D dla magazynu
// (dostęp sprawdza API i RLS: zakresy „Wizualizacje” — podgląd, tworzenie, zarządzanie; dostęp do ofert daje je automatycznie).
export default function VisualizationsPage() {
  return (
    <Suspense fallback={<main className="text-sm text-[#e5e4e2]/60">Ładowanie wizualizacji…</main>}>
      <VisualizationsWorkspace />
    </Suspense>
  );
}
