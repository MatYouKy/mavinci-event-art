import { Suspense } from 'react';
import ScreensManager from '@/components/screens/ScreensManager';

export const metadata = { title: 'Ekrany TV' };

// Ekrany TV (u564): parowanie telewizorów kodem, co pokazują (tablica, weekly, wygaszacz).
export default function ScreensPage() {
  return (
    <Suspense fallback={<main className="text-sm text-[#e5e4e2]/60">Ładowanie ekranów…</main>}>
      <ScreensManager />
    </Suspense>
  );
}
