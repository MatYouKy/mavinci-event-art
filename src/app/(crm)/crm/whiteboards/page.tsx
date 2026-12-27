import { Suspense } from 'react';
import WhiteboardsList from '@/components/whiteboards/WhiteboardsList';

export const metadata = { title: 'Tablice' };

// Tablice (u562): wspólne rysowanie na spotkaniach — na żywo w CRM, aplikacji na Maca i na tablecie.
export default function WhiteboardsPage() {
  return (
    <Suspense fallback={<main className="text-sm text-[#e5e4e2]/60">Ładowanie tablic…</main>}>
      <WhiteboardsList />
    </Suspense>
  );
}
