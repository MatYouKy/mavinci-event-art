# Administrator a własne działania — audyt akceptacji i prowizji (18.12.2026)

Zasada właściciela: administrator (rola, poziom dostępu albo uprawnienie „admin”) działa na własną odpowiedzialność — nie
akceptuje sam siebie i nie nalicza sobie prowizji od sprzedaży. Obieg akceptacji zostaje dla pozostałych osób (sprzedawca →
administrator, pracownik → finanse). Migracja: `20261219090000_admin_own_actions.sql`.

## Sprawdzone miejsca (CRM w przeglądarce, Mac, telefon)

| Miejsce | Było | Jest |
| --- | --- | --- |
| Podsumowanie eventu (Rozliczenie) | od u499: „Zatwierdź podsumowanie” od razu, bez ostrzeżenia o prowizji | bez zmian; wiersz administratora w „Prowizje” pokazuje tylko „Administrator — bez prowizji od sprzedaży” (bez „10% od …”, formy wypłaty i kosztu składek) — CRM, Mac, telefon |
| „Prowizje i polecenia” (finanse eventu) | autor-administrator: „uzupełnij prowizję” i ostrzeżenie „Nie zarejestrowano prowizji sprzedawcy” | bez wiersza i bez ostrzeżenia (CRM; Mac przez `eventFinances.ts`) |
| Oferta — rabat ponad limit / marża poniżej progu | przy własnej ofercie „Zaakceptuj warunki” i ostrzeżenie | informacja „Twoja oferta, wysyłasz bez akceptacji”, bez przycisków (`get_offer_guardrail_status.own`; CRM i Mac — wspólny `offerApproval.ts`). Prośby sprzedawców — bez zmian |
| Koszty eventu | koszt wpisany przez zatwierdzającego domyślnie „Oczekujący” (do zatwierdzenia przez niego samego) | domyślnie „Zatwierdzony” (można wybrać inny) — CRM i Mac |
| Zakupy — rozliczenie miesiąca | administrator wysyłał własne rozliczenie do zatwierdzenia i sam je zatwierdzał | „Zatwierdź rozliczenie” — od razu zatwierdzone, koszty zakupów zatwierdzone, bez powiadomień (`purchase_submit`) — CRM, Mac, telefon |
| Nieobecności | wpis administratora czekał na jego zatwierdzenie; powiadomienie o wniosku trafiało też do wnioskującego kierownika | wpis administratora (własny i za pracownika) od razu zatwierdzony; powiadomienie nie trafia do osoby nieobecnej ani wpisującego |
| Social media — posty | administrator: „Wyślij do akceptacji”, potem „Zatwierdź” własnego posta | „Zatwierdź” od razu ze szkicu i z „do poprawy” (`social_post_transition`, `socialPostActions`) — CRM, Mac, telefon |
| Kampanie mailingowe | „Przekaż do zatwierdzenia”, potem „Zatwierdź kampanię” przez tę samą osobę | osoba z prawem zatwierdzania: „Zatwierdź kampanię” od razu ze szkicu (`approve_mailing_campaign_directly`) — CRM i Mac |

Bez zmian (to nie akceptacja samego siebie): przyjęcie eventu w magazynie (krok magazynierów), zgoda na cenę sprzedawcy
zewnętrznego (portal), propozycje AI w uzgodnieniach bankowych i umowach, rozliczenia czasu pracy pracowników, potwierdzanie
netto pozycji w podsumowaniu eventu, zatwierdzenie podsumowania zapytania (decyzja prowadzącego). Rejestr i rozliczenia prowizji
nie mają wpisów administratora (sprawdzone w bazie 18.12.2026).
