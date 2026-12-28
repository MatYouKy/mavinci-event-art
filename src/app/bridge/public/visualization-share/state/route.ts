import { NextRequest, NextResponse } from 'next/server';
import { sharedVisualizationVersion } from '@/lib/visualizations/visualizationShare.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

/**
 * Link dla klienta do wizualizacji (`/wizualizacja/<token>`, u577): wersja treści linku — otwarta strona odpytuje ją co 30 s
 * i po zapisie albo przeliczeniu wizualizacji odświeża się (`sharedVisualizationVersion`). Token w treści żądania, nie w adresie.
 * 404 — link wyłączony albo zły token.
 */
export async function POST(request: NextRequest) {
  let token = '';
  try {
    const raw = await request.text();
    if (raw.length > 500) throw new Error('too_large');
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    token = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? String((parsed as Record<string, unknown>).token || '') : '';
  } catch {
    return NextResponse.json({ error: 'Nieprawidłowe dane.' }, { status: 400, headers });
  }
  try {
    const version = await sharedVisualizationVersion(token);
    if (!version) return NextResponse.json({ error: 'Ten link nie istnieje.' }, { status: 404, headers });
    return NextResponse.json({ version }, { headers });
  } catch (error) {
    console.error('[visualization-share] state', error);
    return NextResponse.json({ error: 'Nie udało się sprawdzić wersji.' }, { status: 500, headers });
  }
}
