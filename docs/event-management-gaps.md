# Zarządzanie wydarzeniem — czego brakuje w systemie (przegląd 27.12.2026)

Pełna mapa procesu: tablica „Wydarzenie — od utworzenia do rozliczenia” (migracja
`20261227220000_whiteboard_event_map_full.sql`). Elementy fioletowe i przerywane na tablicy = brak w systemie.

## Co jest (sprawdzone w kodzie i bazie)

- Formalności: kroki realizacji (`docs/event-steps.md`) — dane, umowa, zaliczka, przekazanie do magazynu.
- Kreator sprzedawcy: informacje dla realizacji (`get/update_seller_realization_wizard`, `submit_seller_realization_information`).
- Etapy i harmonogram z ludźmi i autami (`event_phases`, `assign_event_employee_to_phases(_with_conflict_decision)`,
  `assign_event_vehicle_to_phases`, etapy dojazdu i powrotu), konflikty osób (`get_employee_realization_conflicts`,
  `check_employee_availability`).
- Podwykonawcy z wytycznymi i odpowiedzią (`notify_subcontractor_guidelines_response`, `reset_changed_subcontractor_guidelines`).
- Sprzęt: rezerwacja z dostępnością (zestawy, kable), synchronizacja z ofertą z przeniesieniem checklisty,
  checklista wydanie → załadunek powrotny → zwrot (`docs/equipment-checklist.md`), zgoda na brak, odblokowanie z powodem.
- Flota: dokumenty i przypomnienia, odbiór i zwrot auta z licznikiem, zgłoszenie usterki auta (`report_vehicle_issue`).
- Karta imprezy PDF z ostrzeżeniami (`docs/event-card.md`), karta weselna, agenda, Mavinci LIVE.
- Rozliczenie: koszty (faktury, zakupy, paliwo, ekipa z czasu pracy, podwykonawcy), podsumowanie, prowizje
  (`docs/event-settlement-costs.md`, `docs/event-commissions.md`).
- Zmiana po akceptacji: ponowne otwarcie zaakceptowanej oferty (`reopen_accepted_offer_draft`) i synchronizacja sprzętu.

## Braki — proponowana kolejność rozbudowy

1. **Zgłoszenia problemów na miejscu** (sprzęt, obiekt, ekipa, klient) z eskalacją do prowadzącego i administratora;
   alarm jednym przyciskiem w dniu załadunku / realizacji. Dziś tylko usterka auta.
2. ~~**Anulowanie jako proces**~~ — **zrobione 27.12.2026** (`docs/event-cancellation.md`). Zostaje: faktura za anulowanie wystawiana
   ręcznie w Finansach, natywne okno na Macu.
3. **Zmiana po akceptacji**: aneks z ponowną akceptacją klienta; jedno powiadomienie o zmianie dla zespołu,
   podwykonawców i magazynu; przy zmianie terminu — sprawdzenie dostępności sprzętu, ekipy i aut jednym widokiem.
4. ~~**Wizja lokalna**~~ — **zrobione 27.12.2026** jako opcjonalny przycisk w Szczegółach (`docs/event-site-visit.md`), wynik na karcie
   imprezy. Zostaje: ekran w aplikacji mobilnej (zdjęcia aparatem na obiekcie).
5. **Protokół odbioru technicznego** z klientem w aplikacji (podpis na telefonie) zamiast podpisu na papierowej karcie.
6. **Noclegi i wyżywienie ekipy** przy wydarzeniach wyjazdowych i wielodniowych (rezerwacja, koszt w podsumowaniu).
7. **Zgody i formalności**: ZAiKS / STOART, OC wydarzenia — jako kroki z terminem (wymagania wobec obiektu już są).
8. **Plan ryzyka**: sprzęt zapasowy dla kluczowych pozycji, plener a pogoda, plan B.
9. **Po wydarzeniu**: ankieta zadowolenia klienta i prośba o opinię Google; zdjęcia do portfolio i social mediów;
   wnioski zespołu; ocena podwykonawców i ekipy.
