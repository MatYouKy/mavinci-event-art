import { NextRequest, NextResponse } from 'next/server';
import { estimateInquiry, requestIp } from '@/lib/website/inquiryEstimate.server';
import { sameSiteRequest } from '@/lib/website/sameSite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

/** Kreator zapytania — orientacyjne widełki z asystenta (AI wybiera pozycje katalogu, kwoty liczy serwer). */
export async function POST(request: NextRequest) {
  if (!sameSiteRequest(request)) return NextResponse.json({ error: 'Nieprawidłowe żądanie.' }, { status: 403, headers });
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 4000) throw new Error('too_large');
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Nieprawidłowe dane.' }, { status: 400, headers });
  }
  const result = await estimateInquiry(body, requestIp(request.headers));
  return NextResponse.json(result.body, { status: result.status, headers });
}
