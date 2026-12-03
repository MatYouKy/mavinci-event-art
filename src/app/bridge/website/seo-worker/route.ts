import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { runScheduledIndexPlan } from '@/lib/native/websiteSeoSchedule.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/*
 * SEO i indeksowanie — lista stron do zgłoszenia w Google na dziś (pg_cron co godzinę → `invoke_seo_index_worker`, osobno dla
 * każdej domeny z włączonym harmonogramem — `site`, od godziny z harmonogramu, gdy na dziś nie ma jeszcze gotowej listy):
 * sprawdzenie w Google, ułożenie listy według znaczenia dla ruchu i powiadomienie (`websiteSeoSchedule.server.ts`). Nagłówek
 * `x-marketing-cron-secret` = `MARKETING_CRON_SECRET` (ten sam sekret co synchronizacja marketingu i social media, w vault bazy:
 * `marketing_cron_secret`).
 */

function authorised(request: NextRequest) {
  const expected = process.env.MARKETING_CRON_SECRET || '';
  const actual = request.headers.get('x-marketing-cron-secret') || '';
  if (!expected || actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export async function POST(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ error: 'Brak dostępu.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (String(body?.task || '') !== 'daily') return NextResponse.json({ error: 'Nieznane zadanie.' }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await runScheduledIndexPlan(body?.site ? String(body.site) : null)) });
  } catch (error) {
    console.error('[seo-worker]', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Nie udało się przygotować listy.' }, { status: 500 });
  }
}
