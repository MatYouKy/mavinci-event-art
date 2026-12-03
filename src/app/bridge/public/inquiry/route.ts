import { NextRequest, NextResponse } from 'next/server';
import { requestIp } from '@/lib/website/inquiryEstimate.server';
import { submitInquiry } from '@/lib/website/inquirySubmit.server';
import { sameSiteRequest } from '@/lib/website/sameSite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

/** Kreator zapytania na stronie WWW — wysłanie (zapis w CRM i potwierdzenie e-mailem). */
export async function POST(request: NextRequest) {
  if (!sameSiteRequest(request)) return NextResponse.json({ error: 'Nieprawidłowe żądanie.' }, { status: 403, headers });
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 12000) throw new Error('too_large');
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Nieprawidłowe dane formularza.' }, { status: 400, headers });
  }
  try {
    const result = await submitInquiry(body, requestIp(request.headers), request.headers.get('user-agent') || '');
    return NextResponse.json(result.body, { status: result.status, headers });
  } catch (error) {
    console.error('[inquiry-submit]', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Nie udało się zapisać zapytania. Spróbuj ponownie albo zadzwoń do nas.' }, { status: 503, headers });
  }
}
