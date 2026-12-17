# Social media — podpowiedzi miejsc i kont (u504)

Prośba właściciela (17.12.2026): lokalizację i oznaczenia wpisywało się przez numer ID strony albo pełną nazwę konta —
ma być jak w aplikacji Instagram: „@” i początek nazwy pokazuje dopasowania.

## Jak działa

- **Lokalizacja** — jedno pole „Szukaj miejsca albo wklej link z Facebooka” (CRM, Mac, telefon). Podpowiedzi:
  - miejsca z listy marki (`social_places`) i z wcześniejszych postów — po nazwie i adresie (bez polskich znaków);
  - strony miejsc z Facebooka (`/pages/search`, token osoby, która połączyła Meta, z `appsecret_proof`) — od 3 znaków;
  - wklejony link albo numer ID strony — ta strona (nazwa i adres z Facebooka).
  Miejsce z Facebooka lub z linku trafia od razu na listę marki (`placeSave`). Wybrane miejsce: nazwa, adres, „Bez
  lokalizacji” i „Usuń z listy”.
- **Konta Instagram** — współtwórcy, oznaczenia na zdjęciach i w relacji oraz @wzmianki w opisie posta. Instagram nie
  udostępnia wyszukiwarki kont, więc podpowiadamy konta, które znamy, w tej kolejności: kontakty eventu posta, konta
  oznaczane wcześniej w postach marki, konta, które oznaczyły markę, kontakty CRM (pole Instagram), nasze marki, zespół,
  autorzy komentarzy. Pełna nazwa (od 3 znaków) — sprawdzenie w Instagramie (`business_discovery`): nazwa, zdjęcie
  profilowe i obserwujący kont firmowych i twórców; konto osobiste — informacja „Instagram nie zna takiego konta firmowego
  ani twórcy” (konto publiczne nadal da się oznaczyć — Instagram sprawdza je przy publikacji).
- **Opis posta** — po „@” lista pasujących kont, wybór wstawia „@konto ” (CRM i telefon — w miejscu kursora; Mac — wzmianka
  na końcu opisu, bo pole opisu macOS 14 nie podaje pozycji kursora).
- Klawiatura (CRM, Mac): ↑ / ↓, Enter lub Tab — wybór, Esc — zamknięcie listy. Wpisanie kilku kont po przecinku działa jak dotąd.

## Ograniczenia Meta

- Wyszukiwanie stron na Facebooku Meta udostępnia aplikacjom z funkcją **„Page Public Metadata Access”** (App Review
  i weryfikacja firmy). Bez niej pole pokazuje listę marki i wcześniejsze posty oraz krótką informację, a nowe miejsce
  dodaje się raz przez wklejenie linku do jego strony. Po przyznaniu funkcji wyszukiwanie zacznie działać samo (serwer
  ponawia próbę co godzinę).
- `business_discovery` zwraca tylko konta firmowe i twórców; limity zapytań: podpowiedzi korzystają z pamięci serwera
  (24 h znalezione, 1 h nieznalezione) i z limitu na markę (80 sprawdzeń kont i 60 wyszukiwań miejsc na 10 minut).

## Kod

- Serwer: `socialPlaceSearch`, `socialAccountSearch` (`src/lib/social/socialPosts.server.ts`); `searchFacebookPlaces`,
  `lookupInstagramAccount` (`socialMeta.server.ts`); API `GET /bridge/native/v1/social?op=placeSearch | accountSearch`.
- Wspólne: `SocialPlaceSuggestion`, `SocialAccountSuggestion`, `socialMentionAt`, `socialInsertMention`, `socialFollowers`
  (`socialShared.ts`, kopia w aplikacji mobilnej); test `tests/social-suggest.test.mts`.
- CRM: `src/components/crm/social/SocialSuggest.tsx` (pola kont i miejsc, opis z @), `SocialTagsCard.tsx`, `SocialPostEditor.tsx`.
- Mac: `Social/SocialTags.swift` (`SocialAccountField`, `SocialPlaceField`, `SocialMentionBar`), `SocialStore.swift`
  (`placeSearch`, `accountSearch`), `SocialPostEditorView.swift`; wiersze podpowiedzi jak `RecipientField` (`RecipientPressArea`).
- Telefon: `mobile/src/components/Social/SocialSuggest.tsx`, `SocialTagsSection.tsx`, `screens/SocialPostScreen.tsx`.
