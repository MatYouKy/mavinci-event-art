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

## Osoba wątku w skrzynce wspólnej (u500)

Decyzja: skrzynka wspólna (np. biuro@) zostaje jedynym adresem dla klienta — cała korespondencja jest w CRM i widzą ją
członkowie skrzynki — ale odpowiedzi klienta trafiają do osoby, która prowadzi rozmowę. Bez „Adresu do odpowiedzi”
(Reply-To) na prywatną skrzynkę pracownika: rozmowa nie wychodzi z firmowej skrzynki (urlop, zastępstwo, zmiana opiekuna).

- **Osoba wątku** — nowa wiadomość w skrzynce wspólnej dostaje przypisanie od razu przy zapisie (wyzwalacz
  `ab_received_email_thread_owner`, `private.mail_thread_owner`), według pierwszej pasującej reguły:
  1. wątek zapytania — opiekun zapytania (`inquiry_owner_id`, przez `crm_message_sales_context`);
  2. osoba przypisana do ostatniej odebranej wiadomości wątku;
  3. nikt nie był przypisany — osoba, która ostatnia odpowiedziała z tej skrzynki po ostatniej odebranej wiadomości.
  Wątek liczy się jak na liście: nagłówki (`In-Reply-To` / `References` z `raw_headers`, gdy synchronizacja je zapisze,
  oraz ten sam `Message-ID`) albo „Re:” / „Odp:” / „Fwd:”… z tym samym tematem (do 90 dni) i tą samą osobą po drugiej
  stronie (`private.mail_thread_subject`, `private.mail_addresses` — jak `mailThreadSubject`, `mailAddresses`). Osoba musi
  być aktywna i mieć dostęp do Wiadomości (`messages_view` / `messages_manage`), inaczej — następna reguła.
- **Odpowiedź przejmuje nieprzypisany wątek** — odpowiedź z CRM ze skrzynki wspólnej przypisuje wiadomość, na którą
  odpowiedziano (`In-Reply-To`), do osoby odpowiadającej (`sent_email_claims_thread`). Wątku przypisanego komuś innemu
  odpowiedź nie przejmuje (pomoc w cudzym wątku), a wiadomości zapytania przypisuje dalej zapytanie.
- **Ręczne przypisanie** („Przypisz”) wskazuje osobę dla kolejnych wiadomości wątku (okno przypisania w CRM, na Macu i w
  aplikacji pokazuje to jednym zdaniem). „Usuń przypisanie” ostatniej wiadomości — kolejne trafiają znów do całej skrzynki.
- **Powiadomienia** (`notify_new_received_email`): wiadomość w przypisanym wątku — tylko osoba wątku, także gdy nie jest
  członkiem skrzynki albo skrzynkę wyciszyła (wyciszenie i ukrycie dotyczą wiadomości nieprzypisanych); wyłączone
  powiadomienia o e-mailach w ustawieniach obowiązują. Nikt nie dostaje powiadomienia o własnej wiadomości (odebrana kopia
  wysłanej z CRM, wiadomość z adresu pracownika). Przypisanie samemu sobie — także odpowiedzią — nie powiadamia
  (`notify_message_assignment`); powiadomienie o przypisaniu otwiera wiadomość (`/crm/messages/<id>?type=received`).
- **Nadawca** — wysyłka ze skrzynki wspólnej przez pracownika: „Imię Nazwisko | nazwa skrzynki” <adres skrzynki>
  (`mailboxSenderName`, `src/lib/CRM/messages/mailSenderName.ts`; kopie w `send-email` i `send-offer-email`, test
  `tests/mail-sender-name.test.mts`). Odpowiedź klienta wraca na adres skrzynki. Skrzynka osobista, systemowa i wiadomości
  serwera — nazwa skrzynki jak dotąd. Stopka jest już osobista (szablon firmy z danymi osoby wysyłającej).
- Błąd ustalania osoby nie blokuje zapisu poczty ani wysłanej wiadomości (ostrzeżenie w logu bazy) — wiadomość zostaje
  nieprzypisana i powiadamia całą skrzynkę jak dotąd.
- Migracja `20261215140000_mail_thread_owner.sql`; funkcje `send-email` i `send-offer-email` trzeba wdrożyć
  (`supabase functions deploy send-email send-offer-email`). Bez wdrożenia funkcji — przypisania działają, nadawca jak dotąd.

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
