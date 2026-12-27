import { Suspense } from 'react';
import WeeklyWorkspace from '@/components/weekly/WeeklyWorkspace';

export const metadata = { title: 'Weekly' };

// Weekly (u563): cotygodniowe spotkanie — kierunek firmy, główne cele z krokami (zadania CRM), przegląd tygodnia, notatki.
export default function WeeklyPage() {
  return (
    <Suspense fallback={<main className="text-sm text-[#e5e4e2]/60">Ładowanie weekly…</main>}>
      <WeeklyWorkspace />
    </Suspense>
  );
}
