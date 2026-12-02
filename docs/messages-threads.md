# Wiadomości — wątki na liście i opiekun zapytania

## Wątki (jak w Thunderbirdzie)

Lista Wiadomości w CRM (`MessagesPageClient.tsx`), w aplikacji na Maca (`MessagesView.swift`) i w aplikacji mobilnej
(`MessagesScreen.tsx`) grupuje wiadomości w wątki:

- na górze wiadomość, która zaczęła rozmowę, pod nią „N odpowiedzi ⌄” (i „· N nowe”, gdy w zwiniętym wątku są
  nieprzeczytane odpowiedzi);
- po rozwinięciu odpowiedzi są wcięte pod spodem, z przerywaną linią wątku i kółkiem, od najstarszej;
- wątek stoi na liście według najnowszej wiadomości; domyślnie zwinięty, rozwija się sam, gdy zaznaczona jest odpowiedź
  z wątku; zwinięcie wątku z zaznaczoną odpowiedzią zaznacza wiadomość na górze (CRM, Mac).

Algorytm: `src/lib/CRM/messages/mailThreads.ts` → `groupMailThreads` (kopia dla aplikacji mobilnej:
`mobile/src/lib/mailThreads.ts`, pilnuje `scripts/ci/check-shared-copies.mjs`; Mac: `MailThreads` w `MessageModels.swift`
— ten sam algorytm w Swift). Wiadomości łączą się:

1. **po nagłówkach** — ten sam `Message-ID` albo `Message-ID` jednej w `In-Reply-To` / `References` drugiej. Wysłane mają
   je w `sent_emails` (`message_id`, `in_reply_to`, `email_references`). Odebrana wiadomość wysłana z CRM (wiadomość
   wewnętrzna, do własnej skrzynki) bierze nagłówki z wysłanej kopii o tym samym `Message-ID`;
2. **po temacie** — wiadomość z „Re:”, „Odp:”, „Fwd:”, „PD:”, „AW:”, „WG:”… dołącza do wcześniejszej o tym samym temacie
   (do 90 dni) z tą samą osobą po drugiej stronie: wspólny adres spoza własnych skrzynek, a przy wiadomości wewnętrznej
   (sami pracownicy) — dowolny wspólny adres. Wersje robocze zawsze osobno.

Synchronizacja poczty przychodzącej (`received_emails`) nie zapisuje nagłówków `In-Reply-To` / `References` (w
`raw_headers` jest tylko znacznik pobrania załączników), dlatego odpowiedzi klientów łączą się po temacie. Gdy
synchronizacja zacznie je zapisywać, wystarczy podać je w `threadRefs` pozycji listy (`listMessages`, `src/lib/native/mail.ts`).

Dane: `MessageListItem.messageId` i `threadRefs` (`src/lib/CRM/messages/messagesQueries.ts` — lista i wyszukiwanie),
kopia na Macu — `src/lib/native/mail.ts` (`messageId`, `threadRefs` w pozycjach), telefon — odczyt w `MessagesScreen.tsx`.

## Opiekun zapytania z lejka

- Plakietki „W lejku · etap” i stan analizy AI na liście mają rozmiar etykiet „Wysłane / Odebrane”
  (`MessageSalesBadge` z `compact`), bez awatara w środku.
- Awatar opiekuna stoi przy nadawcy / adresacie (`src/components/crm/MessageOwnerAvatars.tsx`); zapytanie bez opiekuna —
  puste kółko. Po najechaniu (na dotyku — po stuknięciu): imię i nazwisko, „Napisz wiadomość” (komunikator CRM, rozmowa z tą
  osobą; bez przycisku przy sobie samym) i „Profil” (karta pracownika w nowej karcie).
- W podglądzie i oknie wiadomości plakietki mają zwykły rozmiar, a awatar opiekuna (z tym samym dymkiem) stoi obok nich.
- Mac: awatar przy nadawcy / adresacie (`InquiryOwnerAvatars`), dymek po najechaniu (`OwnerAvatarPopover`): „Napisz
  wiadomość” otwiera komunikator, „Profil” — kartę pracownika w nowej karcie okna (bez Zespołu w menu — CRM w przeglądarce).
- Telefon: awatar przy nadawcy, plakietki w rozmiarze etykiet.
- Wspólne: `salesStageLabel`, `messageInquiryOwners` w `src/lib/CRM/messages/salesContext.ts` (kopia mobilna
  `mobile/src/lib/messageSalesContext.ts`).

## Podgląd treści na liście

Wysłane i wersje robocze: podgląd bez bloków `<style>` / `<script>` (`htmlPreviewText` w `messagesQueries.ts`) — wcześniej
na liście widać było kod stylów stopki („[data-crm-email-content] > :first-child { … }”).
