# Wizja lokalna (u575, 27.12.2026)

Opcjonalny zapis ustaleń z obiektu. Migracja: `supabase/migrations/20261227230000_event_cancellation_site_visit.sql` (tabela
`event_site_visits`). Wspólny kod: `src/lib/events/siteVisit/eventSiteVisit.ts`; CRM: przycisk **„Wizja lokalna”** w Szczegółach przy
Lokalizacji (`src/components/crm/events/siteVisit/EventSiteVisitButton.tsx`). Test: `tests/event-cancellation.test.mts`.

## Zawartość

- data wizji, kto był (nasi, obiekt, klient), kluczowe informacje;
- prąd (przyłącza, gniazda, odległość), wjazd i rozładunek (rampa, winda, schody, parking), godziny montażu i demontażu;
- wymiary — etykieta + wartość (podpowiedzi: sala, wysokość, scena, drzwi / wjazd, odległość od rozładunku), do 60;
- problemy — informacja / uwaga / **blokuje realizację**, „rozwiązane”, do 60. Nowy problem „blokuje” → powiadomienie sprzedawcy
  i kierownika realizacji (`notify_event_operation`, raz na problem);
- zdjęcia z podpisem, do 40 (do 15 MB każde) — bucket `event-files`, ścieżka `<wydarzenie>/site-visit/<wizja>/…` (baza odrzuca zdjęcia
  spoza folderu wydarzenia). Usunięcie zdjęcia / wizji usuwa pliki.

Wydarzenie może mieć kilka wizji (np. druga wizyta). Przycisk pokazuje liczbę wizji i otwarte problemy blokujące.

## Dostęp

- Odczyt: obszar „realizacja” (`operations`, docs/event-access.md).
- Zapis: `can_edit_event_site_visit` — zarządzający wydarzeniem, kierownik realizacji, prowadzący realizację, magazyn (przyjmujący).
  Portal sprzedawcy — nie.

## Karta imprezy PDF

Każda wizja trafia do „Wytyczne” (prąd, wjazd, montaż, wymiary, otwarte problemy, liczba zdjęć); otwarte problemy „blokuje” są
w ostrzeżeniach na górze karty (`loadEventCardData.server.ts`).

## Aplikacje

- Aplikacja mobilna: do zrobienia — ekran wizji z aparatem (największa wartość: zdjęcia na obiekcie). Do tego czasu w CRM w przeglądarce.
- Mac: `can_edit_event_site_visit` na liście RPC karty; widok natywny do zrobienia.
