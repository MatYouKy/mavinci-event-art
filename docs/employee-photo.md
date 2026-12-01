# Zdjęcie pracownika i kadr (CRM, Mac, telefon, strona)

## Jeden format kadru

Kadr zdjęcia to `{ posX, posY, scale }`:

- `posX`, `posY` — przesunięcie w **% rozmiaru zdjęcia** (CSS `translate(posX%, posY%)`), zakres −50…50,
- `scale` — powiększenie względem dopasowania (CSS `scale()`), zakres 0,5…3.

Tak samo rysują go wszystkie miejsca:

| Gdzie | Kolumna | Układ zdjęcia |
| --- | --- | --- |
| Awatar w CRM (`src/components/EmployeeAvatar.tsx`) | `avatar_metadata.desktop` | kółko, zdjęcie „cover” |
| Mac (`desktop/mac/Sources/Mavinci/EmployeeAvatarView.swift`) | `avatar_metadata.desktop` | kółko, `.fill` |
| Telefon (`mobile/src/components/EmployeeAvatar.tsx`) | `avatar_metadata.mobile` → `desktop` | kółko |
| Strona `/zespół` (`TeamPageClient.tsx`) i strona główna (`Team.tsx`) | `team_page_metadata` → `avatar_metadata` | szerokość karty, wysokość z proporcji zdjęcia, od góry |

## Edytor — `src/components/AvatarEditorModal.tsx`

Otwiera go ołówek przy zdjęciu na karcie pracownika (`/crm/employees/[id]`) albo kliknięcie zdjęcia w trybie edycji.

- „Wybierz / Zmień zdjęcie…” — nowe zdjęcie zaczyna od domyślnego kadru.
- Podglądy: **Awatar w CRM** (kółko) oraz karty **Strona /zespół** (kwadrat) i **Strona główna** (3:4) — z imieniem
  i stanowiskiem, w prawdziwych proporcjach. Obie karty mają jeden wspólny kadr strony. Kliknięty podgląd jest aktywny;
  zdjęcie przesuwa się przeciągnięciem albo suwakami, „Resetuj kadr” wraca do 0 / 0 / 1.
- „Zapisz” — wgrywa zdjęcie (`site-images/employee-avatars`), zapisuje `avatar_url`, `avatar_metadata`
  (desktop i mobile) i `team_page_metadata` (bez `src` — strona bierze aktualne `avatar_url`).
- Kadr spoza zakresu (zapis starego edytora) edytor pokazuje jako domyślny i informuje, że trzeba go ustawić ponownie.

## Kadr na stronie — `src/components/crm/ImagePositionEditor.tsx`

Na stronie `/zespół` w trybie edycji (przycisk na karcie) — ten sam kadr strony co w okienku CRM:

- podgląd to karta `/zespół` (384 × 384) i karta strony głównej (280 × 373) rysowane 1:1 i pomniejszone
  (`src/components/team/TeamCardPhoto.tsx` → `TeamCardPhotoPreview`, wymiary w `TEAM_CARD_LAYOUTS`; przy zmianie
  wyglądu kart na stronie trzeba zmienić też te wymiary i klasy),
- przeciąganie zdjęcia w podglądzie albo suwaki X / Y / skala,
- „Zapisz” zapisuje `team_page_metadata` (bez `src`), karta na stronie zmienia się od razu, a `router.refresh()`
  odświeża dane strony (strona główna też ma już nowy kadr); błąd zostawia okno otwarte z komunikatem.

## Dlaczego

Stary edytor (`ImageEditorField` w okienku awatara) zapisywał przesunięcie w **pikselach zdjęcia w pełnej
rozdzielczości** i skalę względem oryginału (np. Y 119, skala 0,27). CRM, Mac, telefon i strona czytają te same
liczby jako % — zdjęcie lądowało poza ramką i wyglądało, jakby się nie wczytało. Migracja
`20261206100000_employee_photo_frame_fix.sql` naprawia kadr zapisany w ten sposób (jedyny taki przypadek).

## Bio na stronie

`website_bio` (karta pracownika → „Widoczność na stronie” → „Biografia (dla strony)”): 2 krótkie zdania,
każde w osobnej linii, ok. 150–170 znaków — jak pozostałe osoby. Strona główna pokazuje bio po najechaniu na kartę,
`/zespół` pod imieniem i stanowiskiem.
