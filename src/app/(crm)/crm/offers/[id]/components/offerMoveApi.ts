import { supabase } from '@/lib/supabase/browser';

/*
 * Przenoszenie między główną listą oferty a propozycjami dodatkowymi („Przenieś do proponowanych”, „Przenieś do głównej
 * listy”) — to samo API co Mac (`/bridge/native/v1/offers`, `op=itemToRecommendation` | `recommendationToItem`, token sesji
 * pracownika, `x-mavinci-client: web`). Wycenę propozycji albo pozycji i zapis w jednej transakcji robi serwer CRM
 * (`src/lib/native/offerRecommendations.ts`); po powodzeniu strona oferty sama się odświeża.
 */

export type OfferMoveRequest =
  | { op: 'itemToRecommendation'; offerId: string; itemId: string }
  | { op: 'recommendationToItem'; offerId: string; recommendationId: string };

export async function moveOfferEntry(request: OfferMoveRequest): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesja wygasła. Zaloguj się ponownie.');
  const body = request.op === 'itemToRecommendation'
    ? { op: request.op, id: request.offerId, itemId: request.itemId }
    : { op: request.op, id: request.offerId, recommendationId: request.recommendationId };
  const response = await fetch('/bridge/native/v1/offers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-mavinci-client': 'web', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const reply = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    throw new Error(reply?.error || (request.op === 'itemToRecommendation'
      ? 'Nie udało się przenieść pozycji do propozycji.'
      : 'Nie udało się przenieść propozycji do głównej listy.'));
  }
}
