# Wiadomości — odpowiedź i przekazanie jak w Thunderbirdzie (1.12.2026)

Dotyczy Wiadomości w CRM (lista, podgląd, wiadomość w nowym oknie: `src/app/(crm)/crm/messages/*`,
`src/components/crm/MessageActionsMenu.tsx`, `src/components/crm/ComposeEmailModal.tsx`) i na Macu
(`desktop/mac/Sources/Mavinci/Messages/*`, serwer `src/app/bridge/native/v1/messages/route.ts`, `src/lib/native/messages.ts`).
Wątek liczy wspólny `src/lib/CRM/messages/mailThread.ts`.

## Wysłane

- **Odpowiedz** (menu „⋮”, podgląd, okno wiadomości; Mac — przycisk i menu kontekstowe): wiadomość do **adresatów wysłanej
  wiadomości** (jak Thunderbird przy własnej wiadomości), temat „Re: …”, cytat wysłanej treści pod nową treścią i stopką,
  w tym samym wątku (`In-Reply-To` = `sent_emails.message_id`, `References` = `email_references` + ten identyfikator). Tak
  dopisuje się coś do wysłanej wiadomości bez gubienia wątku (u klienta i w korespondencji eventu / zapytania).
- **Przekaż**: jak przy odebranej (niżej).

## Odebrane i wysłane — Przekaż

- Okno „Przekaż wiadomość”: temat „Fwd: …” (bez dublowania „Fwd:” / „PD:”), pusta treść do wpisania, pod nią (po stopce)
  **przekazywana wiadomość** w układzie Thunderbirda: „-------- Przekazana wiadomość --------”, Temat, Data, Od, Do, DW
  i cała treść oryginału (wcześniej: zwykły tekst wklejony do treści).
- **Załączniki oryginału** są od razu w załącznikach okna (pobrane z archiwum CRM; odebrana — po synchronizacji z serwerem
  poczty). Można je usunąć albo dołożyć kolejne. Limit jak w oknie wysyłki (20 plików, łącznie 20 MB); czego nie udało się
  dołączyć — komunikat.
- Przekazana wiadomość zostaje w wątku przez `References` (bez `In-Reply-To` — to nie odpowiedź).

## Odebrane — Odpowiedz

Bez zmian: do nadawcy (z „Odpowiedz wszystkim” w oknie — adresaci i DW oryginału), cytat, `In-Reply-To` i `References`.

Aplikacja mobilna nie wysyła wiadomości — odpowiedź i przekazanie w CRM albo na Macu.
