# Social media — zdjęcia z Materiałów (u501)

Decyzja właściciela (15.12.2026): wgrywając zdjęcia do social media korzystamy z zasobów z Materiałów (Dysk → Materiały),
a nie tylko z dysku, plików eventu i realizacji na stronie. To „Etap 4” planu Materiałów.

## Jak działa

- **„Z Materiałów”** — biblioteka social media (CRM, Mac, telefon) i wybór zdjęcia do posta: w CRM i na Macu okno wyboru
  zdjęcia w kreatorze (biblioteka w trybie wyboru), w telefonie — szybki post.
- Okno jak „Baza zdjęć” w Prezentacjach: wszystkie zdjęcia (najnowsze najpierw), albumy, marki i foldery Materiałów z liczbą
  zdjęć, wyszukiwanie po nazwie pliku; zaznaczenie wielu zdjęć (do 40) albo jednego w kreatorze posta.
- Zaznaczone zdjęcie serwer kopiuje do biblioteki marki (`assetImport` z `materialFileId`): analiza, kadry, miniatura jak przy
  innych zdjęciach; `social_assets.source = 'material'`, `source_ref` — identyfikator pliku w Materiałach. Wydarzenie pliku
  (`material_files.event_id`) — powiązanie zdjęcia i zgoda klienta, gdy pracownik to wydarzenie widzi.
- **Bez duplikatów**: zdjęcie, które już jest w bibliotece marki (z tego pliku albo ta sama treść — SHA-256), ma znacznik
  „W bibliotece”; wybór go nie kopiuje (w kreatorze posta trafia do posta zdjęcie z biblioteki). Ten sam plik wgrany drugi raz
  serwer i tak rozpozna (`assetFinish`).
- Dostęp: twórca treści marki (`social` — tworzenie) z uprawnieniem „Materiały — podgląd” (RLS Materiałów: marki z dostępem).
  Bez dostępu do Materiałów okno pokazuje, jakiego uprawnienia brakuje.

## Kod

- Serwer: `src/lib/materials/materialPhotos.server.ts` — drzewo, foldery, albumy, zdjęcia (wspólne z Prezentacjami);
  `src/lib/social/socialAssets.server.ts` — `materialsPicker`, `materialPhotos`, `assetImport`; API `/bridge/native/v1/social`
  (`op=materials`, `op=materialPhotos`, `assetImport {materialFileId}`).
- CRM: `src/components/crm/social/SocialMaterialPicker.tsx`, przycisk w `SocialLibrary.tsx`.
- Mac: `desktop/mac/Sources/Mavinci/Social/SocialMaterialPicker.swift`, `SocialLibraryView.swift`, `SocialStore.swift`.
- Telefon: `mobile/src/components/Social/SocialMaterialsModal.tsx` (biblioteka — `SocialMediaScreen`, szybki post —
  `SocialQuickPostScreen`).
- Migracja `20261215160000_social_material_source.sql` — źródło `material` w `social_assets` i indeks `source_ref`.

## Okna wyboru (u503)

- Brak dostępu do Materiałów albo błąd serwera — małe okno z komunikatem i „Zamknij” (CRM, Mac), bez pustej przeglądarki.
- Mac, „Z plików eventu” / „Z realizacji na stronie”: okno na wysokość treści, dopóki nie ma siatki zdjęć albo listy; zamknięcie
  wyboru eventu bez wyboru zamyka też okno importu (jak w CRM).
- „Nieznana operacja.” z serwera (Mac i telefon nowsze niż CRM na serwerze) — komunikat, że funkcja wymaga aktualizacji serwera.
  Nowe opcje (np. „Z Materiałów”) działają dopiero po wdrożeniu CRM (`yarn deploy`).
