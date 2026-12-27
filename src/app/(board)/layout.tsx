import type { Metadata, Viewport } from 'next';
import '@/index.css';

// Tablica w aplikacjach (u562): strona `/tablica/<id>` dla WebView na tablecie i okna na Macu — bez menu CRM, na całym
// ekranie, poza wyszukiwarkami. Bez powiększania gestem strony (gesty obsługuje sama tablica).
export const metadata: Metadata = {
  title: 'Tablica — Mavinci',
  referrer: 'no-referrer',
  robots: { index: false, follow: false, nocache: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#121212',
};

export default function BoardLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl">
      <body className="brand-theme h-[100dvh] overflow-hidden bg-[#121212] text-[#e5e4e2] antialiased">{children}</body>
    </html>
  );
}
