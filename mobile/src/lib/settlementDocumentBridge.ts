/*
 * Skan dokumentu spoza KSeF z podsumowania eventu: „Dodaj fakturę kosztową” → „Zeskanuj dokument spoza KSeF” otwiera skaner
 * (`FinanceScan` z `settlementEventId`). Po zapisie w Kosztach skaner zostawia tu identyfikator nowego dokumentu i wraca do
 * eventu, a podsumowanie po powrocie od razu otwiera przypisanie tego dokumentu (część brutto, rodzaj kosztu, nazwa).
 * Jeden oczekujący dokument naraz, w pamięci aplikacji (bez zapisu na urządzeniu).
 */

let pending: { eventId: string; documentId: string } | null = null;

/** Skaner: nowy dokument spoza KSeF dla podsumowania eventu `eventId`. */
export function offerSettlementDocument(eventId: string, documentId: string) {
  pending = { eventId, documentId };
}

/** Podsumowanie eventu: dokument zeskanowany dla tego eventu (jednorazowo) albo `null`. */
export function takeSettlementDocument(eventId: string): string | null {
  if (!pending || pending.eventId !== eventId) return null;
  const { documentId } = pending;
  pending = null;
  return documentId;
}
