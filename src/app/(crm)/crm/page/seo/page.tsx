import SeoIndexingPanel from '@/components/crm/website/SeoIndexingPanel';

export const metadata = { title: 'SEO i indeksowanie — Strona' };

// Strona → „SEO i indeksowanie”: lista kontrolna SEO i adresy do zgłoszenia w Google Search Console (dostęp sprawdza API).
export default function SeoPage() {
  return <SeoIndexingPanel />;
}
