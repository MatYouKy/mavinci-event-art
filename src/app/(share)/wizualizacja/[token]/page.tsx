import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SharedVisualizationView from '@/components/visualizations/SharedVisualizationView';
import { sharedVisualization } from '@/lib/visualizations/visualizationShare.server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Wizualizacja',
  referrer: 'no-referrer',
  robots: { index: false, follow: false, nocache: true, nosnippet: true, googleBot: { index: false, follow: false, nosnippet: true } },
};

/**
 * Link dla klienta do wizualizacji (`/wizualizacja/<token>`): obracany widok sceny, scena z widowni, cała sala, rzut i model
 * do rozszerzonej rzeczywistości na iPhonie. Dane — `sharedVisualization` (serwer); wyłączony link albo zły token — 404.
 */
export default async function SharedVisualizationPage({ params }: { params: { token: string } }) {
  let view;
  try {
    view = await sharedVisualization(params.token);
  } catch {
    view = null;
  }
  if (!view) notFound();
  return <SharedVisualizationView view={view} token={params.token} />;
}
