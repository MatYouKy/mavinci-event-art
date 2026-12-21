# Pro forma — kiedy jest opłacona (u527)

Pro forma to wezwanie do zapłaty, nie faktura: nie idzie do KSeF, nie jest należnością ani wpływem w raportach. Firma nie
wystawia faktury zaliczkowej, VAT ani końcowej bez wpłaty za proformę — dlatego **wystawienie takiej faktury na podstawie
proformy oznacza, że proforma jest opłacona**.

## Reguła (baza)

- Proforma (`is_proforma`, status `draft` albo `proforma`) jest opłacona, gdy istnieje wystawiona faktura — zaliczkowa, VAT
  albo końcowa, w statusie `issued`, `sent`, `paid` albo `overdue`, tej samej działalności — powiązana z nią:
  - linkiem konwersji `invoice_source_links` (`proforma_to_advance`, `proforma_to_vat`),
  - dawnym polem proformy `proforma_converted_to_invoice_id`,
  - polem faktury `related_invoice_id` wskazującym proformę.
- Wtedy `payment_status = 'paid'`, `paid_amount` = kwota proformy, data zapłaty — najwcześniejsza z faktur: wpłata zapisana na
  fakturze, nie później niż jej wystawienie i nie wcześniej niż wystawienie proformy. Szkic proformy dostaje status `proforma`.
- Faktura w szkicu nie opłaca proformy; anulowanie albo usunięcie faktury przywraca proformę do „nieopłaconej”.
- Ręczna wpłata na proformie zostaje 0 — to tylko stan do wyświetlenia. Raporty, bank, KSeF, VAT i CIT pomijają proformy,
  więc wpływ liczy się raz — z faktury.
- Wyzwalacze: `project_proforma_advance_payment_state` (BEFORE na proformie) i `refresh_proforma_advance_payment_state` (po zmianie
  linków albo faktury: status, typ, daty, działalność, `related_invoice_id`, nowa i usunięta faktura). Brak uprawnień do proformy
  nie blokuje zmiany samej faktury. Migracja `20261221190000_proforma_paid_when_invoiced.sql` przelicza też dawne proformy.
- Wcześniej (od `20261023120000`) proformę opłacała tylko jedna, w pełni opłacona zaliczka tej samej kwoty z linkiem konwersji;
  proformy sprzed linków i konwersje do faktury VAT zostawały „nieopłacone”.

## Wyświetlanie (CRM, Mac)

- Wspólny status: `src/lib/invoices/invoiceDisplayStatus.ts` — opłacona proforma jako „Opłacona”, nieopłacona — „Proforma”,
  pozostałe: Szkic, Wystawiona, Wysłana, Opłacona, Przeterminowana, Anulowana.
- Użyty na liście faktur (CRM i Mac — `financeInvoices.ts`), w rozliczeniu eventu (sekcja „Faktury”: CRM `EventFinancesTab.tsx`,
  Mac — `eventFinances.ts` i `EventFinancesTab.swift`, wcześniej faktury pokazywały statusy kosztów, np. „Oczekujący”), na
  karcie kontaktu i w „Kliencie 360°” (CRM i Mac).
- Opłacona proforma nie ma już akcji „Faktura z pro formy” (faktura na jej podstawie jest wystawiona).
- iPhone: nie pokazuje faktur sprzedaży — bez zmian.
