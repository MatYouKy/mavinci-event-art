# Anulowanie wydarzenia (u574, 27.12.2026)

Migracja: `supabase/migrations/20261227230000_event_cancellation_site_visit.sql`. Wspólny kod: `src/lib/events/cancellation/eventCancellation.ts`,
interfejs CRM: `src/components/crm/events/cancellation/EventCancellationPanel.tsx` (Szczegóły → pod statusem). Test: `tests/event-cancellation.test.mts`.

## Przebieg

1. **„Anuluj wydarzenie”** (osoby zarządzające wydarzeniem — `current_employee_can_manage_event`): powód (rezygnacja klienta, brak zaliczki,
   zmiana terminu poza nasz kalendarz, siła wyższa, decyzja firmy, inny) i opis (min. 5 znaków).
2. **Koszty anulowania według umowy** — tylko z obszarem „kwoty” (`values`): do decyzji administratora / bez kosztów / zaliczka zostaje /
   koszt anulowania netto (kwota > 0) + podstawa (np. paragraf umowy). Bez obszaru „kwoty” decyzja trafia do administratora.
3. Okno pokazuje, **co zostanie zwolnione**: ekipa i przydziały do etapów, auta z kierowcami, podwykonawcy (z kontaktem — system nie wysyła
   do nich wiadomości, informuje sprzedawca), sprzęt poza magazynem, podpisana umowa, wystawione dokumenty, wpłacone zaliczki (z „kwotami”),
   niezapłacone pozycje harmonogramu płatności.
4. `cancel_event` w jednej transakcji:
   - status „Anulowany”; kroki realizacji archiwizuje `sync_event_steps`, rezerwacje sprzętu zwalniają funkcje dostępności (pomijają anulowane);
   - `event_vehicles.status = 'cancelled'`, `subcontractor_tasks.status = 'cancelled'` (planowane / w trakcie);
   - przydziały do etapów i zespół usunięte (oprócz autora wydarzenia) — lista zostaje w `event_cancellations.released`; konflikty obsady
     i dostępność ekipy przestają liczyć to wydarzenie;
   - niezapłacone pozycje harmonogramu płatności → „odstąpione” (`waived`);
   - zapis `event_cancellations` (poprzedni status, powód, decyzja o kosztach, co zwolniono, kto i kiedy);
   - powiadomienie „Wydarzenie anulowane” dla zespołu, osób z etapów, kierowców, kierownika realizacji, magazynu (przyjmujący) i autora;
     administratorzy dostają „decyzja o kosztach” albo „faktura za anulowanie”.
5. Po anulowaniu karta w Szczegółach pokazuje powód, decyzję o kosztach (kwota tylko z „kwotami”), listę zwolnionych. „Zdecyduj o kosztach” /
   „Zmień decyzję” — `set_event_cancellation_fee` (z „kwotami”: administrator albo zarządzający). Fakturę za anulowanie wystawia administrator
   w zakładce Finanse (dotychczasowy proces faktur).
6. **„Przywróć wydarzenie”** — tylko administrator, z powodem (`restore_cancelled_event`). Status wraca do poprzedniego (stany magazynu →
   „Oferta zaakceptowana”, magazyn przyjmuje realizację od nowa). Ekipę, auta i podwykonawców planuje się ponownie — lista zwolnionych zostaje.

## Blokady w bazie

- Trigger `a_guard_event_cancel_status`: bezpośrednia zmiana statusu na „Anulowany” i z „Anulowany” (CRM, aplikacje, most) jest odrzucana
  dla zalogowanych użytkowników — tylko przez `cancel_event` / `restore_cancelled_event`. Procesy serwerowe (`service_role`) bez zmian.
- Nie anulujemy wydarzeń „Zafakturowany” / „Rozliczony” — wymaga korekty faktury i ponownego otwarcia rozliczenia.
- `event_cancellations`: bez bezpośredniego zapisu; odczyt tabeli tylko administrator, pozostali przez `get_event_cancellation`
  (kwoty zamaskowane bez obszaru „kwoty”).

## Gdzie

- CRM: Szczegóły wydarzenia (panel pod statusem); lista wydarzeń i lista statusów nie oferują już „Anulowany”.
- Mac: lista statusów bez „Anulowany” (`EventStatusSheet`, `EventDetailsAction.swift`), most odrzuca status `cancelled`; RPC anulowania są
  na liście `EVENT_CARD_RPCS` (op `rpc` karty) — natywne okno anulowania do zrobienia, do tego czasu w CRM.
- Aplikacja mobilna: nie zmienia statusu wydarzenia — nie dotyczy (anulowane wydarzenia są wyszarzone jak dotąd, powiadomienie przychodzi).
- Prowizje: bez zmian automatycznych — rozliczenie anulowanego wydarzenia (np. koszt anulowania) przez Podsumowanie.
