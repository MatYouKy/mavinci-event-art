import { Suspense } from 'react';
import VisualizationsWorkspace from '@/components/crm/visualizations/VisualizationsWorkspace';

export const metadata = { title: 'Wizualizacje — Strefa sprzedawcy' };

// Strefa sprzedawcy → „Wizualizacje”: scena na rzucie sali, widoki dla klienta, pliki Capture i MAPP 3D dla magazynu
// (dostęp sprawdza API i RLS: podgląd — jak Prezentacje, tworzenie — przygotowanie prezentacji albo ofert).
export default function VisualizationsPage() {
  return (
    <Suspense fallback={<main className="text-sm text-[#e5e4e2]/60">Ładowanie wizualizacji…</main>}>
      <VisualizationsWorkspace />
    </Suspense>
  );
}
