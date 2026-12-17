# Biblioteka lamp (u499)

Wszystko o lampie przy karcie sprzętu: zakładka **„Biblioteka lampy”** (CRM: `FixtureLibraryTab.tsx`, Mac: `EquipmentFixtureLibraryTab.swift`).
Pokazuje się przy urządzeniach oświetleniowych (wpis „Wizualizacja” jako lampa) i przy kartach z opisem lampy.

## Co jest w zakładce

| Część | Skąd |
|---|---|
| Instrukcja i karta producenta | `equipment_items.user_manual_url` i pliki PDF z „Pliki” (`equipment_files`) |
| Makieta 3D i wymiary | bryła z wizualizatora (`fixtureMeshes`) — podgląd z obrotem i pochyleniem głowicy, wysokość z głowicą w górę i poziomo, szerokość, głębokość (Mac: zakładka „Wizualizacja”) |
| Tryby i kanały DMX | opis lampy (`equipment_fixture_profiles.definition`) |
| Gobosy, koło kolorów, pryzmat | zakresy kanałów `gobo`, `gobo2`, `colorWheel`, `prism` (sloty z kolorami) |
| Kąt wiązki, pan / tilt, moc, waga | `definition.physical`, kąt z wpisu „Wizualizacja” albo z modelu bryły |

## Opis lampy

Tabela `equipment_fixture_profiles` (migracja `20261215180000_equipment_fixture_library.sql`): jeden wpis na kartę, `definition` — opis
urządzenia w formacie Mavinci LIVE (`FixtureDefinition` w repozytorium quizgame: producent, model, kanały z atrybutami i zakresami, tryby,
piksele, dane fizyczne). Sprawdzanie: `src/lib/CRM/equipment/fixtureLibrary.ts` (`checkFixtureDefinition`), test
`tests/fixture-library.test.mts`.

- Odczyt — pracownicy CRM (bez portalu sprzedawców); zapis i usunięcie — jak wpis „Wizualizacja” (`equipment_visual_can_manage()`).
- Wczytanie z pliku (.json z biblioteki Mavinci LIVE), pobranie i usunięcie: most `POST /bridge/native/v1/warehouse` `op=fixtureProfile`
  (`data.definition` — opis albo `null`).
- Na start migracja wpisuje 8 lamp riggu (Portman P1 / P2, A.LEDA K10, IMRELAX 300W, Stairville BSW-350, SHEHDS 19x15, Pixel Bar,
  Chińczyk YUER) z biblioteki Mavinci LIVE. PAR-y (SHEHDS 7×18, AICPOSE 18×18) i belki LED (Light4Me Basic i Mega) — do przypisania
  (w magazynie są po dwa typy, a rig ma jeden opis „PAR” / „LEDBAR”).

## Mavinci LIVE

- Katalog wizualizacji z mostu (`visualizations?op=get`) ma `catalog[id sprzętu].fixture` — opis lampy. Mavinci LIVE zapisuje go
  w aplikacji (`mavinciCrmFixtures.v1`, id `crm/<id sprzętu>`, źródło „Z CRM”) i przy imporcie sceny wybiera go przed rigiem Mavinci.
- Biblioteka urządzeń → „Pobierz z CRM” — cała biblioteka (`GET warehouse?op=fixtureLibrary`, wymaga dostępu do magazynu); opisy usunięte
  w CRM znikają z aplikacji. Opisy z CRM są tylko do odczytu (kopię można zmienić jako własne urządzenie).

## Makiety lamp (u499)

Głowy ruchome rysowane z opisu (`HEAD_MODELS` w `visualizationStructures.ts`, `SceneStructures.headModels` na Macu, `HEAD_MODELS`
w `cad-service/mavinci_cad/structures.py`) — wymiary z instrukcji i kart, kształty ze zdjęć na kartach:

- **A.LEDA K10** — 479 / 423 / 358 mm (rysunek Claypaky), głowica — zaokrąglony kwadrat z 19 komórkami sześciokątnymi, podstawa z pałąkami;
- **SHEHDS 19x15 beam/wash** — 400 × 310 × 220 mm (instrukcja SHEHDS), 19 soczewek w trzech pierścieniach (1 + 6 + 12 — segmenty)
  z ringami między nimi, zoom 10–60°;
- **IMRELAX 300W BSW** — 590 × 340 × 270 mm (karta), długa głowica spot z jedną soczewką w tubusie, kratki na bokach, zoom 7–21°.

Siatki CRM i wizualizatora sprawdzone punkt po punkcie (różnice < 0,0001 mm); test `test_head_models` w `cad-service/tests/test_cad.py`.
