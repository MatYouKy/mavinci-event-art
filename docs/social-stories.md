# Social media — relacje na Instagramie i Facebooku (u505)

Prośba właściciela (17.12.2026): relacje pokazują, co aktualnie robimy, i poprawiają dowód społeczny.
Decyzje: zdjęcia i wideo (wideo — osobny etap, `docs/social-stories-video.md`); osoba z uprawnieniem „Publikacja” publikuje
relację od razu, bez akceptacji; pozostali wysyłają ją do akceptacji.

## Jak działa

- **Nowa relacja** — CRM („Nowa relacja” obok „Nowy post”), Mac i telefon („Relacja” w szybkim poście): kanały
  „Instagram — relacja” i „Facebook — relacja”, format 9:16, styl „Samo zdjęcie” (bez logo i napisów). Styl można zmienić
  na dowolny styl marki (logo, tytuł i podpis z księgi znaku).
- **Klatki** — zdjęcie relacji i kolejne zdjęcia („Klatki relacji”, do 10): każda klatka to osobna relacja, publikowana
  w tej kolejności. Kolejne klatki — ten sam styl, bez tekstów. Post z kanałami postu i relacji publikuje w relacji okładkę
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

## Migracja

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
