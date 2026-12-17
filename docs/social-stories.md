# Social media — relacje na Instagramie i Facebooku (u505)

Prośba właściciela (17.12.2026): relacje pokazują, co aktualnie robimy, i poprawiają dowód społeczny.
Decyzje: zdjęcia i wideo (wideo — u506, niżej); osoba z uprawnieniem „Publikacja” publikuje relację od razu, bez akceptacji;
pozostali wysyłają ją do akceptacji.

## Jak działa

- **Nowa relacja** — CRM („Nowa relacja” obok „Nowy post”), Mac i telefon („Relacja” w szybkim poście): kanały
  „Instagram — relacja” i „Facebook — relacja”, format 9:16, domyślny styl marki (u509; wcześniej „Samo zdjęcie”). Styl
  można zmienić na dowolny styl albo układ marki, także „Samo zdjęcie” (bez logo i napisów).
- **Klatki** — zdjęcie relacji i kolejne zdjęcia („Klatki relacji”, do 10): każda klatka to osobna relacja, publikowana
  w tej kolejności. Kolejne klatki — styl okładki bez tytułu i podpisu albo własna kompozycja (u510), napisy (u508). Post z kanałami postu i relacji publikuje w relacji okładkę
  i kolejne zdjęcia karuzeli jako klatki.
- **Akceptacja**:
  - osoba z uprawnieniem „Publikacja” — „Opublikuj relację”: zapis, zatwierdzenie z adnotacją w historii („Relacja bez
    akceptacji — uprawnienie „Publikacja””) i publikacja od razu (`publishStory`, akcja bazy `publish_story`);
  - pozostali — „Wyślij do akceptacji” (powiadomienie od razu, u502); po zatwierdzeniu relacja wychodzi od razu sama
    (najpóźniej w ciągu minuty), a gdy autor ustawił termin w przyszłości — w tym terminie.
- **Publikacja w Meta**: Instagram — kontener `STORIES` (oznaczenia kont tylko na pierwszej klatce); Facebook — zdjęcie
  strony bez publikacji, potem `photo_stories` (uprawnienia jak dla postów: `pages_manage_posts`). Kilka klatek — osobne
  wiersze publikacji (`tile` 1…10, „klatka N” w błędach); przerwana wysyłka — przed ponowieniem sprawdzamy ostatnie relacje
  (bez podwójnej publikacji).
- Relacja nie ma opisu ani komentarzy (Instagram i Facebook nie publikują opisu relacji przez API); statystyki — relacje
  Instagram przez 24 h (jak dotąd), relacje Facebook bez statystyk.

## Wideo w relacji (u506)

- **Biblioteka**: wideo MP4 / MOV do 100 MB, od 3 do 60 s (limity relacji Instagram i Facebook). CRM i Mac — „Wgraj z dysku”
  albo przeciągnięcie pliku (okładka, wymiary i długość liczone w przeglądarce / na Macu jak w Materiałach); telefon — film
  z aparatu (nagrywanie do 60 s) albo z galerii w „Relacji” (bez okładki — biblioteka pokazuje ikonę filmu). Film idzie prosto
  do magazynu (podpisany adres, postęp), serwer czyta nagłówek filmu (długość, wymiary po obrocie; `socialVideo.ts`).
- **Gdzie**: tylko w relacji — okładka 9:16 i kolejne klatki (w poście, siatce i kolażu — same zdjęcia; baza blokuje wideo
  poza relacją). Wideo trafia do relacji w całości — bez kadru, logo i napisów (grafika z szablonu tylko dla zdjęć).
- **Publikacja**: Instagram — kontener `STORIES` z `video_url` (czekamy na przetworzenie do ok. 3 minut); Facebook —
  `video_stories` (start → plik: adres `file_url`, a gdy się nie uda — plik z serwera CRM → koniec).
- **Paczka do pobrania** zawiera pliki filmów (MP4 / MOV) zamiast grafik.

## Napisy na relacji i oznaczenia w szybkiej relacji (u508)

Prośba właściciela (17.12.2026): relacje w Instagramie pozwalają dodać muzykę, GIF-y i napisy, oznaczenia i współtwórców.
API Meta nie dodaje do relacji muzyki, GIF-ów, ankiet, linków, lokalizacji ani współtwórców (to naklejki dostępne tylko
w aplikacji Instagram; muzyka przez API — tylko w rolkach). Wybór właściciela: **napisy na relacji** i **oznaczenia
w szybkiej relacji**.

- **Napisy** — na każdej klatce relacji ze zdjęciem (okładka 9:16 i kolejne klatki), do 6 na klatkę: tekst (do 140 znaków,
  4 linie), położenie w dowolnym miejscu (przeciąganie), wielkość, kolor (biały, czarny, złoty marki i kilka wyrazistych), tło
  (bez tła, pasek w kolorze napisu — tekst czarny albo biały dla kontrastu, cień) i font tytułu albo podpisu z księgi znaku.
  Serwer wypala napisy w grafice relacji (ten sam HTML i Chromium co reszta grafiki), więc wyglądają tak samo na Instagramie
  i Facebooku. Wideo trafia do relacji bez obróbki — bez napisów.
- **Gdzie edytować**:
  - CRM — format „Relacja 9:16”, okładka albo klatka: panel „Napisy” pod kadrem, numery napisów przeciągane na podglądzie
    (podgląd na żywo — ten sam HTML co render);
  - Mac — to samo (podgląd: zdjęcie w kadrze i warstwa z serwera z napisami, odświeżana po zmianie);
  - telefon — karta posta, „Napisy na relacji” → edytor na całym ekranie: klatki, napis przeciągany palcem, kolor, tło, font,
    A− / A+; podgląd: zdjęcie w kadrze, warstwa szablonu z serwera i napisy w foncie zbliżonym (font marki — na grafice po
    zapisie). Napisy zapisuje „Zapisz zmiany”.
- **Oznaczenia w szybkiej relacji** (telefon) — pole „Oznacz konta w relacji (@)” z podpowiedziami kont (jak w oznaczeniach
  na karcie posta). Instagram oznacza konta bez naklejki (konto dostaje powiadomienie) — tylko na pierwszej klatce;
  relacja na Facebooku nie ma oznaczeń.
- Zmiana napisów to zmiana treści posta (nowa wersja — jak przy kadrze i tekstach grafiki).

## Kompozycje relacji (u509)

Prośba właściciela (17.12.2026): relacje z kompozycjami jak przy dodawaniu posta — cienie i gradienty, logotypy i font
z księgi znaku.

- **Nowa relacja** (CRM, Mac, telefon) startuje od domyślnego stylu marki (przyciemnienia, logo, tytuł i podpis w foncie
  z księgi znaku); „Samo zdjęcie” — do wyboru.
- **Szybki post i relacja na telefonie** — „Kompozycja”: miniatury wszystkich stylów i układów marki z jednym zdjęciem
  (wybrane zdjęcie pod warstwą z serwera, z tytułem i podpisem; ★ — domyślny styl marki) zamiast „Samo zdjęcie / Logo i napisy”.
  Miniatury: `op=overlay` z `thumb` (ćwierć rozdzielczości).
- **Napisy**: tło „Gradient” — pas przez całą szerokość grafiki w kolorze przyciemnienia marki, zanikający w górę i w dół;
  „Dodaj logo” — logo z księgi znaku marki (wybór wariantu, wysokość, cień albo tabliczka w kolorze) w dowolnym miejscu.
  Pliki logo osadzane w renderze jak logo szablonu; nowy plik logo w księdze znaku — nowa grafika.
- **Podgląd napisów na telefonie** — warstwa z serwera z napisami w foncie z księgi znaku (chwilę po zmianie); podczas
  przeciągania i pisania — napisy rysowane w aplikacji.

## Kompozycja na każdej klatce (u510)

- Kolejna klatka relacji: „Jak okładka” (styl okładki bez tytułu i podpisu — jak dotąd) albo „Własna” — dowolny styl marki
  albo układ z jednym zdjęciem (układy marki i gotowe) oraz własny tytuł, podpis i napis nad tytułem. Napisy i logo (u508,
  u509) — na każdej klatce niezależnie od kompozycji.
- CRM — panel „Kompozycja klatki N” pod kadrem (miniatury stylów, układy, teksty; podgląd na żywo); Mac — ten sam panel
  (podgląd z serwera); telefon — w edytorze „Napisy i kompozycje klatek” (styl, układ, teksty; podgląd z serwera).
- Własny układ: kadr zdjęcia w proporcjach miejsca zdjęcia w układzie (zmiana układu — kadr od propozycji). Na telefonie
  podgląd zdjęcia w układzie wypełnia miejsce środkiem; kadr ustawisz w CRM albo na Macu.
- Zapis: `slides[].compositions['9:16']` — `{ style, headline, subline, kicker, layout: { id } | { key } | null }` albo `null`
  (styl okładki); serwer zapisuje migawkę układu (ten sam układ — dotychczasowa migawka). Zmiana kompozycji — nowa wersja posta.

## Edycja relacji na grafice (u511)

Prośba właściciela (17.12.2026): dodawanie elementów z poziomu zdjęcia, jak w Instagramie — przewijanie w dół jest uciążliwe.

- **Telefon — karta relacji**: u góry klatki relacji (przesuwane), na grafice narzędzia: „Aa” (napis), logo, kompozycja;
  dotknięcie grafiki otwiera edytor tej klatki. Post z relacją i feedem — „Edytuj relację na grafice” pod grafiką 9:16.
- **Telefon — edytor relacji** (cały ekran, czarne tło): grafika 9:16, narzędzia na grafice; napis — pisanie nad klawiaturą
  (kolory nad klawiaturą, tło: bez tła / tło / cień / gradient, font tytułu albo podpisu, A− / A+); napis i logo — przeciąganie
  palcem, dwa palce — wielkość, upuszczenie na kosz — usunięcie, dotknięcie napisu — edycja; logo — pasek z wariantami
  logo, tłem i koszem; kompozycja — arkusz z miniaturami stylów i układów marki i tekstami (okładka — styl, układ i teksty
  posta; kolejne klatki — „Jak okładka” albo własna); pasek miniatur klatek u dołu. „Gotowe” zapisuje post i generuje
  grafiki (chwilę po zamknięciu edytora); „Anuluj” przy zmianach pyta o odrzucenie.
- **CRM i Mac**: na podglądzie relacji przyciski „Aa” i logo — napis albo logo od razu na grafice (dalsza edycja w panelu
  „Napisy”).

## Migracje

`20261217200000_social_slide_compositions.sql` — kompozycja klatki: `composition jsonb` w `social_post_slides` (obiekt albo
`NULL`), zmiana kompozycji podnosi wersję posta (`social_post_slides_touch_post`). Po 20261217190000.

`20261217190000_social_story_texts.sql` — napisy na relacji: `texts jsonb` w `social_post_variants` i `social_post_slides`
(tablica, do 6 napisów), zmiana napisów podnosi wersję posta (`social_post_variants_touch_post`, `social_post_slides_touch_post`).

`20261217180000_social_story_video.sql` — wideo w bibliotece (`kind = 'video'`, `duration_ms`), magazyn `social-media` przyjmuje
MP4 / MOV do 100 MB, braki posta: wideo tylko w relacji, nie w kolażu, 3–60 s.

`20261217170000_social_stories.sql` — przed wdrożeniem CRM: kanał `facebook_story` (posty, publikacje, statystyki), klatki
9:16 (`social_post_slides`), styl `photo`, `tile` do 10, `private.social_post_is_story`, zmiany funkcji
`social_post_problems`, `social_publish_finish`, `social_post_transition` (podmiana fragmentów bieżących definicji — migracja
przerywa się, gdy definicja wygląda inaczej), `social_metrics_due` (bez relacji Facebook).

## Kod

- Wspólne: `SOCIAL_STORY_CHANNELS`, `socialIsStory`, `socialCanPublishStory`, klatki w `SOCIAL_SLIDE_FORMATS`, styl `photo`
  (`socialShared.ts`); grafika bez logo i napisów — `socialGraphic.ts`.
- Serwer: `publishStory` (`socialPosts.server.ts`, API `op=publishStory`), publikacja klatek i relacji Facebook
  (`socialMeta.server.ts`).
- CRM: „Nowa relacja” (`SocialMediaWorkspace.tsx`), „Opublikuj relację” i klatki (`SocialPostEditor.tsx`), podgląd relacji
  z klatkami (`SocialPreviews.tsx`).
- Mac: `SocialChannel.facebookStory`, styl „Samo zdjęcie”, „Opublikuj relację”, klatki (`SocialModels.swift`,
  `SocialStore.swift`, `SocialPostEditorView.swift`).
- Telefon: „Opublikuj relację”, klatki relacji (`SocialPostScreen.tsx`), szybka relacja (`SocialQuickPostScreen.tsx`).
- Wideo (u506): `assetCreate` / `assetFinish` dla wideo (`socialAssets.server.ts`), nagłówek filmu (`socialVideo.ts`, test
  `tests/social-video.test.mts`), publikacja (`socialMeta.server.ts`), wgrywanie: CRM `uploadSocialVideo` (`socialApi.ts`,
  okładka z `materialsApi.ts`), Mac `SocialStore.uploadVideo` (`MaterialMedia`, `MaterialsTransfer`), telefon `uploadSocialVideo`
  (`mobile/src/lib/socialApi.ts`).
- Kompozycja klatki (u510): `storedComposition`, `frameComposition`, `slideSource` (`socialPosts.server.ts`), CRM
  `SocialPostEditor.tsx` (`frameCrop`, panel kompozycji), Mac `frameCompositionPanel`, `SocialOverlayRequest`
  (`SocialPostEditorView.swift`), telefon `SocialStoryTextsModal.tsx`, `socialFrameInput` (`mobile/src/lib/socialApi.ts`).
- Kompozycje (u509): `newSocialStoryLogo`, `SocialStoryLogoOption` (`socialShared.ts`), gradient i logo w napisach
  (`socialGraphic.ts`), logo marki w `graphicSpec` i renderze (`socialTemplate.server.ts`), CRM `SocialStoryTexts.tsx`,
  Mac `storyTextsPanel`, telefon `SocialStoryTextsModal.tsx` (podgląd z serwera), `SocialCompositionPicker.tsx` (szybki post
  i relacja).
- Napisy (u508): `SocialStoryText`, `normalizeSocialStoryTexts`, `newSocialStoryText` (`socialShared.ts`, test
  `tests/social-story-texts.test.mts`), warstwa napisów w grafice (`socialGraphic.ts`), zapis i render (`socialPosts.server.ts`,
  `socialTemplate.server.ts`, także `op=overlay`), CRM `SocialStoryTexts.tsx`, Mac `SocialPostEditorView.swift`
  (`storyTextsPanel`, `storyTextHandles`), telefon `SocialStoryTextsModal.tsx`, `socialOverlay` (`mobile/src/lib/socialApi.ts`),
  oznaczenia w szybkiej relacji (`SocialQuickPostScreen.tsx`).
