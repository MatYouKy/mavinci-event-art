# Zapytania z formularzy i webhooków

## Jeden lejek

Nowy wpis w `contact_messages` (również przez `contact_form_submissions`)
oraz nowe zgłoszenie w `inbound_events` tworzą zapytanie w
`/crm/inquiries`: etap **Nowe**, kolejka **Nieprzypisane**.
Nie przypisujemy automatycznego zgłoszenia pierwszemu administratorowi.

Zapytania nadal są przechowywane w `tasks` z `is_inquiry = true`.
Nie tworzymy drugiej kopii w osobnej tabeli. Zwykłe zadania są dalszymi
działaniami i mogą wskazywać zapytanie przez `inquiry_id`.
Stare adresy `/crm/tasks/[id]` dla zapytań przekierowują do lejka.

## Powiadomienia i ponowienia

Powiadomienie otwiera konkretne `/crm/inquiries/[id]`. Odbiorcy muszą mieć
dostęp do zapytania i włączoną odpowiednią subskrypcję powiadomień.
Brak subskrybentów nie blokuje utworzenia zapytania.

Standardowy odbiór webhooków używa transakcji `receive_inquiry_webhook`.
Kluczem ponowienia jest para `source_id` i `external_event_id`.
Zgłoszenia oznaczone wcześniej jako błędne nie są usuwane przy ponowieniu.
Odpowiedź zawiera `inquiry_id` oraz `inquiry_url`.
Powiadomienie push jest dodatkowym kanałem; jego błąd nie cofa zapisu.
Istniejące operacje aktualizacji karty ślubnej nie tworzą nowych leadów.

## Istniejące dane

Migracja `20260918150000_route_form_and_webhook_inquiries.sql` wiąże
starsze źródła z zapytaniami i uzupełnia brakujące wpisy. Rozpoznaje je po
identyfikatorach źródła, nie po podobnym tytule. Zachowuje istniejące
identyfikatory, opiekunów, etap pracy i historię; nie usuwa dawnych duplikatów
ani nie wysyła ponownie historycznych powiadomień.

Brakujące starsze zgłoszenia pojawiają się jako nowe elementy kolejki.
Oryginalny czas źródła pozostaje w metadanych, bez cofania daty utworzenia
zapytania i natychmiastowego zaległego SLA. Źródła zamknięte/archiwalne
bez istniejącego zapytania są pomijane.

## Wdrożenie

Najpierw zastosuj migrację w docelowej bazie. Następnie opublikuj zmienioną
funkcję Edge `receive-webhook` i aplikację. Funkcja Edge wymaga nowego RPC;
bez niego zwraca błąd zamiast potwierdzać niezapisane zgłoszenie.

Przygotowanie tych plików nie oznacza zastosowania migracji ani publikacji.
Zgodnie z polityką repozytorium w ramach tej zmiany nie uruchamiano testów,
kompilacji ani innych poleceń walidacyjnych.

## Kreator zapytania na stronie WWW (u352)

Formularze na stronie (strona główna, okna „Zapytaj”, briefy konferencji i wieczorów tematycznych) zastępuje kreator
w trzech krokach (`src/components/inquiry/InquiryWizard.tsx`). Wysłanie idzie przez serwer CRM (`POST /bridge/public/inquiry`,
`src/lib/website/inquirySubmit.server.ts`): zapis w `contact_messages` kluczem serwisowym z identyfikatorem żądania
(ponowienie nie tworzy drugiego zapytania ani drugiego potwierdzenia), limit 5 wysłań na godzinę z jednego adresu (skrót
HMAC dnia w `website_inquiry_attempts`, bez adresu IP), pole-pułapka dla botów i potwierdzenie e-mailem ze skrzynki
systemowej (`replyTo` — biuro@mavinci.pl). Starszy formularz „Dołącz do zespołu” zapisuje się jak dotąd.

`ensure_intake_inquiry` uzupełnia brief zapytania z `intake_metadata` (`website_intake_details`): `termin`,
`guest_count`, `location_text`, `scope`, `venue_text`, `preferred_contact`, `channel = website`, `landing_page`,
`referrer_host`, `utm`, a przy szacunku — `web_estimate` (z `website_inquiry_estimates`, nie z treści formularza). Klucze
zapisane przez formularz mają pierwszeństwo. Dotyczy też starszych briefów (miasto, liczba uczestników, zakres).

Widełki (`POST /bridge/public/inquiry/estimate`, `src/lib/website/inquiryEstimate.server.ts`): AI wybiera wyłącznie
produkty z katalogu i ilości (min–max, pozycje opcjonalne), kwoty liczy serwer z `price_net`. Klient widzi widełki, gdy
górna granica nie przekracza 3× dolnej; zawsze trafiają do zapytania (z informacją, czy klient je widział, i jego odpowiedzią).
Te same dane w ciągu 3 dni — wynik bez ponownego wywołania AI; limity: 8 szacunków na godzinę z adresu, 150 wywołań AI na
dobę. Wyłącznik: `inquiry_sla_settings.web_estimate_enabled` („Asystent widełek na stronie WWW” w ustawieniach SLA). Model:
`OPENAI_INQUIRY_ESTIMATE_MODEL` albo `OPENAI_INQUIRY_ASSISTANT_MODEL` (domyślnie `gpt-5-mini`), klucz `OPENAI_API_KEY`
na serwerze Next. Sprzątanie (pg_cron `website-inquiry-cleanup`): szacunki bez zapytania po 30 dniach, próby po 2 dniach.
