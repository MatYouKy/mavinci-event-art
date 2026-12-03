import type { NextRequest } from 'next/server';

/** Formularz wysyła żądania z tej samej strony; obce `Origin` (inna domena) odrzucamy. Brak nagłówka — przepuszczamy. */
export function sameSiteRequest(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim().toLowerCase();
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}
