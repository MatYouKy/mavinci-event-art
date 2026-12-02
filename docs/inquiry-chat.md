# Zapytania: czat zapytania i „Zapytaj o postęp”

Przełożony (albo administrator) chce zapytać opiekuna, co się dzieje z zapytaniem i na jakim jest etapie — z oczekiwaniem
na odpowiedź. Rozwiązanie łączy dwie rzeczy: **czat zapytania** w Komunikatorze (rozmowa zespołu w kontekście zapytania)
i **pytanie o postęp**, które czeka na odpowiedź i jest widoczne w lejku.

## Czat zapytania

- Rozmowa grupowa w Komunikatorze przypięta do zapytania (`employee_conversations.inquiry_id`, jak czat spotkania):
  opiekun, aktywni współpracownicy i osoby, które ją otworzyły albo zapytały o postęp. Tytuł: „Zapytanie: …”.
- Powstaje przy pierwszym „Otwórz czat” (`inquiry_chat(id, true)` — każdy, kto widzi zapytanie). Skład pilnuje baza:
  nowy opiekun i zaproszeni współpracownicy dochodzą, wypisani — odchodzą (opiekun zostaje). Ręcznie w Komunikatorze nie
  zmienia się składu ani tytułu (polityki `chat_*` — `private.is_linked_conversation`).
- Wiadomości, pliki, powiadomienia (push w telefonie, macOS), „Wyświetlono” — jak w każdej rozmowie Komunikatora.

## „Zapytaj o postęp…”

| | |
| --- | --- |
| Kto pyta | administrator, przełożony z kartoteki pracownika (`employees.supervisor_id`, także pośredni — np. Mariusz swoich ludzi), kierownik zespołu sprzedaży (`is_sales_team_manager`, ten sam zespół) |
| Kogo | opiekuna (domyślnie) albo współpracownika zapytania |
| Gdzie trafia | do czatu zapytania („Pytanie o postęp: …”) i do historii zapytania |
| Odpowiedź | pierwsza wiadomość pytanej osoby w czacie zapytania zamyka jej otwarte pytania; odpowiedź trafia do historii zapytania i do pola „Czat zapytania” („… odpowiedział(a): …”) |
| Bez odpowiedzi | po 3 godzinach (dni robocze, 8–18) jedno powiadomienie „Czeka na Twoją odpowiedź” (`remind_inquiry_status_requests`, pg_cron co godzinę; ustawienie powiadomień o zapytaniach) |
| Zamknięcie ręczne | „Zamknij pytanie” — pytający albo pytany (np. odpowiedź padła telefonicznie) |

W lejku (CRM, Mac, telefon) karta zapytania pokazuje otwarte pytanie: „Czeka na Twoją odpowiedź — pyta …” (wyróżnione),
„Czekasz na odpowiedź: …” albo „Pytanie o postęp: … → …”, z czasem oczekiwania.

## Baza — `20261210200000_inquiry_chat.sql`

- `inquiry_status_requests` (RLS bez dostępu bezpośredniego): pytający, pytany, pytanie, rozmowa, odpowiedź (wiadomość,
  podgląd), przypomnienie, zamknięcie.
- Funkcje: `inquiry_chat(p_inquiry_id, p_create)`, `ask_inquiry_status(p_inquiry_id, p_question, p_to)`,
  `close_inquiry_status_request(p_request_id)`, `get_inquiry_status_requests()` (lejek), `inquiry_chat_title`;
  wyzwalacze: odpowiedź (`zz_answer_inquiry_status_requests` na `employee_messages`), skład i tytuł rozmowy
  (`sync_inquiry_chat_after_update` na `tasks`, `sync_inquiry_chat_after_team_change` na `inquiry_team_members`).
- Wymaga migracji `20261210180000_inquiry_collaboration.sql` (powiadomienia `notify_inquiry_collaboration`).

## Aplikacje

- **CRM**: `InquiryChatPanel.tsx` w „Prowadzeniu sprzedaży”, oznaczenie w lejku (`InquiriesPageClient.tsx`); wspólne
  `src/lib/CRM/inquiries/inquiryChat.ts` (kopia w `mobile/src/lib/inquiryChat.ts`).
- **Mac**: `Inquiries/InquiryChat.swift` (`InquiryChatBox`, `InquiryAskStatusSheet`, `InquiryStatusBadge`) — karta zapytania,
  szczegóły w lejku, karty lejka; serwer `/bridge/native/v1/inquiries` (`src/lib/native/inquiryChat.ts`): GET op=chat |
  statusRequests, POST op=chatOpen | statusAsk | statusClose.
- **Telefon / tablet**: `components/Inquiries/InquiryChatCard.tsx` w karcie zapytania, oznaczenie w lejku — OTA.
