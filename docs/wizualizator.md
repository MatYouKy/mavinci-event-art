# Wizualizator sceny — założenia i stan prac

Szybkie składanie wizualizacji dla klienta:

- pakiety i warianty (np. DJ eventowy) wstawiają domyślne ustawienie;
- scena z podestów z siatki, ekran LED i konstrukcje;
- swobodne przesuwanie elementów (dla oka, nie dla precyzji);
- plan sali z DWG/DXF;
- rzut z góry ze stołami okrągłymi i prostymi, krzesłami i odstępami.

Główna praca odbywa się na Macu, a prezentacja i drobne zmiany na iPadzie. Klient dostaje link do uproszczonej wersji w przeglądarce.

## Zasada: nie wymyślamy formatów od nowa

| Cel | Format | Narzędzie |
|-----|--------|-----------|
| Plan sali | DWG → DXF | LibreDWG 0.15 (GPLv3, osobny program na serwerze) |
| Odczyt DXF | DXF | ezdxf (MIT) |
| Capture (oświetlenie, inwentaryzacja) | MVR 1.4 + GDTF | jak eksport samego Capture; kontrola: pymvr |
| MAPP 3D (dźwięk) | DXF 2013, same linie, metry + tabela głośników | ezdxf |
| Przeglądarka klienta | GLB (glTF 2.0) | trimesh → three.js |
| Mac / iPad | ta sama scena JSON, RealityKit | GLB/USDZ |

## Układ współrzędnych — jeden dla wszystkiego

Układ jest taki jak w MAPP 3D:

- X — od sceny w stronę widowni;
- Y — w lewo patrząc ze sceny;
- Z — w górę;
- jednostka — metr;
- 0,0,0 — środek przedniej krawędzi sceny na podłodze sali.

Plik DXF dla MAPP 3D nie wymaga przesuwania, bo MAPP 3D zachowuje położenie rysunku. Gotowy projekt `.mapp` z eksportu ma już rysunek, głośniki, powierzchnie do predykcji i mikrofony. Współrzędne w tabeli głośników wpisuje się wprost — to położenie punktu odniesienia MAPP 3D podanego w tabeli: „Front of Loudspeaker” (domyślny; środek przedniej ściany skrzyni) dla pojedynczej skrzyni, „Front” (przód podstawy, środek szerokości, podłoga) dla systemu Groundstacked.

## Sprzęt: CRM ↔ Capture ↔ MAPP 3D

Katalog wizualizatora powstaje z magazynu CRM (`equipment_items`: wymiary w cm, waga, liczba sztuk) i z wpisów katalogu (`equipment_visual_profiles`, karta sprzętu → zakładka „Wizualizacja”). Dla każdej pozycji katalogu:

- **orientacja wymiarów** — jak `width` / `height` / `length` z CRM przechodzą na szerokość, głębokość i wysokość (w CRM bywają zapisane w różnej orientacji);
- **Capture** — producent i model w zastępczym pliku GDTF. Capture przy imporcie MVR proponuje dopasowanie do swojej biblioteki, a wybrane dopasowanie zapisujemy w katalogu. Przy ponownym eksporcie stałe UUID aktualizują te same obiekty. W `UserData` pliku MVR jest powiązanie obiekt → `equipment_id`;
- **MAPP 3D** — model Meyer Sound (LINA, 900-LFC, a wkrótce ULTRA-X40). Głośniki punktowe innych producentów mają w MAPP 3D model zastępczy ULTRA-X40 (110 x 50) do szacunków. Stos skrzyń jest jednym systemem Groundstacked tylko wtedy, gdy MAPP 3D ma taki system (np. 2 × 900-LFC: podstawa 900-LFC, wyżej „900-LFC front facing”) — w katalogu `mapp.groundstack`. LINA w MAPP 3D stoi w systemie Groundstacked tylko na 750-LFC — grono LINA (także na 900-LFC) jest systemem z ramą „MG-MINA forward” (katalog `mapp.array_frame`, niżej „Grona głośników”).

## Grona głośników (u374)

Głośniki, które łączy się w grona (np. LINA), mają w katalogu wizualizatora **ramę do gron** (karta sprzętu → „Wizualizacja” → „Rama do gron”, kolumna `mapp_array_frame`, migracja `20261212150000_equipment_visual_array_frame.sql`). Skrzynie takiego modelu ustawione w scenie razem są jednym gronem — w scenie jest wybór „grono / osobno” (`params["array"]`, domyślnie grono) i kąty między skrzyniami (`params["splays"]`, jeden kąt na skrzynię, pierwszy między ramą a górną skrzynią).

Sprawdzone w MAPP 3D 1.26.1 (05.12.2026):

- w systemie Groundstacked LINA stoi tylko na 750-LFC — lista podstaw to MG-LEOPARD (Ground Stack), 900-LFC, 500-HP, 600-HP, 700-HP, 1100-LFC, 2100-LFC, VLFC, MG-MICA (Ground Stack), MG-M'elodie (Ground Stack) i 750-LFC, bez siatki MG-MINA; na 900-LFC jako elementy wyżej są tylko 900-LFC i LEOPARD;
- grono LINA to „Flown Loudspeaker System” z ramą „MG-MINA forward” (w pliku: `FlownLSArray`, pierwszy element to rama bez procesora, dalej skrzynie z kątem względem poprzedniej);
- „Distance to base” dla 1, 2 i 3 × LINA przy kątach 0°: 0,26 / 0,48 / 0,70 m — skok skrzyń 0,22 m, punkt odniesienia ramy 0,04 m nad górą pierwszej skrzyni; punkt „Front” leży przy przedniej ścianie skrzyń.

Grono stojące na subie (np. 3 × LINA na 900-LFC) jest więc w MAPP 3D systemem z ramą u góry, ustawionym tak, żeby dół grona leżał na wierzchu suba. Od u396 stos LINA stoi na ramie MG-MINA/LINA tak jak na scenie (skrzynie o wysokość ramy wyżej), a edytor i wizualizator rysują grono z olinowaniem z rysunków Meyer Sound — niżej „Meyer Sound — bryły i olinowanie”. Wartości dla innych ram i modeli trzeba sprawdzić w MAPP 3D przed użyciem — do tego czasu tabela głośników oznacza je „rama i skok skrzyń nie sprawdzone w MAPP 3D”.

Taras budynku F (u374): `taras_grona_mapp3d.mapp` w Pobranych (`mavinci-mapp-test/taras/`) ma po stronie 900-LFC i na nim grono 3 × LINA (MAIN L, MAIN R) zamiast trzech osobnych skrzyń.

## Etapy

1. **Konwerter i test zgodności (u366)** — `cad-service/`:
   - DWG/DXF → plan sali;
   - scena JSON;
   - rozstawienie stołów;
   - eksport MVR (3DS jak w Capture i wariant GLB), DXF + CSV dla MAPP 3D, GLB, PNG;
   - scena testowa w syntetycznej sali ze sprzętem z magazynu;
   - plany w wektorowym PDF (u372);
   - testy (30).

   Capture (2026-12-05): plik testowy wczytany — położenie, skala, kierunek widowni i warstwy zgodne z rzutem. Poprawki po tym imporcie (u368):
   - ściany i słupy sali nie trafiały do pliku — zamiast nich do wysokości sali wyciągane były drzwi, okna i dekoracje;
   - Capture rysował wszystkie krawędzie trójkątów („krzyże” na podłodze, podeście i parkiecie, promienie na blatach) — przekątne płaskich ścian są teraz ukryte flagami krawędzi 3DS, tak jak w plikach z eksportu Capture.

   Ponowny import w Capture (2026-12-05): ściany, słupy, drzwi i okna na miejscu, rzut z samymi konturami, widoki z przodu i z boku poprawne. W projekcie jest 8 z 16 urządzeń. W oknie „Identyfikuj urządzenia” Capture zaproponował dla Bee Eyes K10 urządzenie Vello Light „LED Bee Eyes … IP” (21 kanałów, do sprawdzenia), a dla Spot Focus 60 LED — Light4Me „Focus 60 LED Spot” (13 kanałów). Dla „LED PAR 7x18W RGBWA+UV” (SHEHDS) nie było propozycji; bez wskazania typu przyciskiem „Identyfikuj…” Capture pominął te 8 reflektorów.

   Import z identyfikacją (Claude, 2026-12-05): w projekcie Capture jest 16 z 16 urządzeń — Clay Paky „A.leda B-EYE K10” (Standard [Control=Dual], 21 kanałów; waga 15 kg jak w CRM), Light4Me „Focus 60 LED Spot” (Standard, 13), Shehds „LED Flat Par 7x18W RGBWA+UV Light” (10 Channel, 10; wymiary 17,9 × 11,3 × 17,8 cm i 0,9 kg jak w CRM). Te nazwy i tryby są w katalogu sceny testowej (u369): przy imporcie Capture sam proponuje Focus 60 i Shehds; dla K10 propozycji nie ma (także z trybem „Standard”) — typ wskazuje się raz przyciskiem „Identyfikuj…”.

   MAPP 3D (Claude, 2026-12-05, MAPP 3D 1.26.1): `test_mapp3d.dxf` wczytany w metrach bez błędów. Sala, scena, stoły, kratownica i zarysy głośników są na miejscu; punkt zero leży na środku przedniej krawędzi sceny, a zarys SUB L w miejscu z tabeli. Głośniki wstawione na próbę (DELAY L — ULTRA-X40 z obrotem 15° i pochyleniem 8°, SUB L — Groundstacked 2 × 900-LFC, MAIN L 1 — LINA) pokazały, że MAPP 3D liczy położenie od przodu skrzyni, a tabela podawała środek podstawy — głośnik stał o pół głębokości za rysunkiem (przy domyślnym „Front of Loudspeaker” także o pół wysokości za nisko). Poprawka (u370):
   - tabela podaje X, Y, Z punktu odniesienia MAPP 3D i nazwę tego punktu, typ obiektu w MAPP 3D i elementy systemu; współrzędne z dokładnością do milimetra;
   - stos 2 × 900-LFC to jeden system Groundstacked, a każda LINA jest osobnym wierszem (Individual Loudspeaker);
   - dane testowe z magazynu jak po migracji u367 — QSC K10.2 (dogłośnienie) stoi pionowo, RCF ART 932-A bez zamiany wymiarów w katalogu.

   Po poprawce wstawione głośniki pokrywają się z rysunkiem w widoku z góry i z boku. Kierunki obrotu i pochylenia są zgodne (dodatni Tilt = w dół).

   Gotowy projekt MAPP 3D (u371, 2026-12-05): eksport tworzy `_mapp3d.mapp`. Format odczytany z projektu zapisanego w MAPP 3D 1.26.1 — archiwum ZIP z plikami XML i rysunkiem DXF. W projekcie są:
   - rysunek z eksportu;
   - wszystkie skrzynie ze sceny: 2 × 900-LFC jako Groundstacked, każda LINA i każdy głośnik punktowy osobno;
   - powierzchnie do predykcji: parkiet 1,7 m (widownia stojąca), reszta sali 1,2 m (siedząca);
   - trzy mikrofony (środek i tył sali, parkiet);
   - GALAXY 816 z osobnym wyjściem na każdy zestaw (SUB L, MAIN L, FF L, DELAY L…).

   Sprawdzone w MAPP 3D: projekt się otwiera z widokiem na całą salę, predykcja się liczy, Measurement View działa, a ponowny zapis z MAPP 3D nie zmienia głośników, geometrii ani mikrofonów. Tabela głośników podaje teraz dla pojedynczych skrzyń domyślny punkt „Front of Loudspeaker” — przy ręcznym wstawianiu nie trzeba nic przestawiać.

   Prawdziwy rzut (u372, 2026-12-05): rzut piętra budynku F z tarasem — PDF z ArchiCAD (A0, 119 tys. odcinków, bez warstw). Konwerter dostał odczyt wektorowego PDF (`pdf2dxf`): warstwa = styl kreski, skala z opisów wymiarów. Tabelka podaje 1:100, a arkusz jest wydrukowany w 1:52 — skala z 41 zgodnych wymiarów różni się o 0,01% od wymiaru całkowitego 37,50 m. Wybrane warstwy (ściany, obrys tarasu, balustrady, meble) trafiły na miejsce. Strefy widowni na tarasie podaje się w scenie (`venue.audience_areas`, trzy wypukłe części tarasu). Projekt MAPP 3D z przykładowym ustawieniem na tarasie (DJ na zachodnim końcu, 2 × 900-LFC + 3 × LINA, opóźnienia przy zgięciu) otwiera się i liczy predykcję na całym tarasie. Rzut i scena próby nie są w repozytorium (rzut architekta, prawa autorskie) — pliki są w Pobranych, `mavinci-mapp-test/taras/`.

   Do zrobienia przez użytkownika: potwierdzenie, że Wasze K10 to Clay Paky A.leda B-EYE K10 (a nie zamiennik).
2. **Katalog wizualizatora w CRM (u373)** — migracja `20261212140000_equipment_visual_profiles.sql`:
   - tabela `equipment_visual_profiles` — jeden wpis na sprzęt: czym sprzęt jest w wizualizatorze (głośnik, urządzenie oświetleniowe, podest, schody, kabinet LED, segment kratownicy, wieża, stanowisko DJ, inny element), który wymiar z karty to szerokość, głębokość i wysokość, bryła i domyślne mocowanie urządzenia, typ z biblioteki Capture (producent, nazwa, tryb DMX, kanały), model Meyer Sound albo model zastępczy w MAPP 3D, element nad podstawą (Groundstacked), domyślne ustawienie głośnika i notatka. Zasady pilnują ograniczenia tabeli i ten sam moduł w CRM, na serwerze i w telefonie (`src/lib/CRM/equipment/visualProfile.ts`, kopia `mobile/src/lib/equipmentVisualProfile.ts`);
   - odczyt — aktywni pracownicy CRM; zmiany — administrator i „Magazyn — zarządzanie”; portal sprzedawców bez dostępu;
   - karta sprzętu → „Wizualizacja”: w CRM i na Macu dodawanie, edycja i usuwanie wpisu, w telefonie odczyt. Każda zmiana trafia do historii karty („Wizualizacja”) jako opis jednym wierszem;
   - migracja wpisuje 14 pozycji sprawdzonych w Capture i MAPP 3D (scena testowa) — tylko istniejący sprzęt bez wpisu;
   - cały katalog dla cad-service i edytora: `GET /bridge/native/v1/warehouse?op=visualCatalog` (format `mavinci-visual-catalog`: wymiary w metrach z orientacją z wpisu, typy Capture, modele MAPP 3D, domyślne ustawienia, braki — np. wymiar na karcie). W cad-service czyta go `catalog_from_visual`; test sprawdza, że katalog z CRM (`examples/katalog_wizualizatora_testowy.json`, z wpisów migracji) daje ten sam sprzęt co katalog sceny testowej (testy: 32).

   Domyślne ustawienia pakietów i wariantów (np. DJ eventowy) przechodzą do etapu 3 — ustawienie zapisuje się z edytora („zapisz jako ustawienie domyślne”), bo dopiero tam jest scena do zapisania.
3. **Modele 3D i wizualizacje** (plan z 2026-12-05) — wizualizacja to narzędzie sprzedaży: **Strefa sprzedawcy → Wizualizacje** (obok Sprzedawców i Prezentacji; CRM i Mac, pokaz na iPadzie — na końcu; od u466 osobna sekcja menu „Wizualizacje”). Wizualizacja jest zapisana w CRM (format sceny z cad-service, odnośniki do rzutu obiektu i modeli sprzętu), przypięta do zapytania i oferty, a po akceptacji widoczna w evencie. Magazyn nie układa scen — dostaje gotowe pliki: **„Wyślij do magazynu”** liczy na serwerze plik do Capture (MVR) i projekt MAPP 3D z tabelą głośników i zapisuje je w plikach eventu (folder „Wizualizacja”, także w Finderze: Mavinci → Eventy). Pliki liczy wizualizator na serwerze (cad-service, ten sam `yarn deploy`). Kolejność:
   1. **serwer wizualizatora i model 3D sprzętu (u376)** — model zostaje na karcie sprzętu w magazynie (dane sprzętu), wizualizacje go używają; niżej, „Model 3D sprzętu”;
   2. **rzuty obiektu w lokalizacji** — rzut (DWG, DXF, PDF, także model 3D sali: IFC, FBX, OBJ, glTF) wgrywany raz do lokalizacji; części rzutu (`CZESCI_SAL`) dopasowane do sal CRM po nazwach, podgląd PNG robiony na serwerze;
   3. **edytor urządzenia (Mac)** — dopasowanie modelu do wymiarów z karty, punkt odniesienia MAPP 3D i punkty mocowania, tekstury i kolory (np. maskownica, logo); sprzęt bez modelu — prostopadłościan z wymiarów ze zdjęciem z karty na froncie;
   4. **Wizualizacje w Strefie sprzedawcy** (CRM i Mac) — lista wizualizacji, edytor sceny (przeciąganie sprzętu z katalogu, wybór sali i jej części — sale łączone, scena z siatki podestów, ekran LED, kratownice, stoły), domyślne ustawienia pakietów i wariantów, wizualizacja w pokazie i w ofercie, „Wyślij do magazynu” (MVR, MAPP 3D do plików eventu).
4. **Link dla klienta** — GLB i strona z three.js.
5. **iPad** — prezentacja i drobne zmiany.

## Model 3D sprzętu (u376)

Karta sprzętu → „Wizualizacja” → „Model 3D” (pod wpisem katalogu, więc najpierw wpis z rodzajem sprzętu i wymiarami):

- **wgranie** (CRM i Mac — przeciągnięcie albo wybór pliku): GLB / glTF, OBJ (z MTL i teksturami — w ZIP), STL, PLY, 3MF, OFF, 3DXML, do 250 MB. Plik idzie w treści żądania i serwer CRM przekazuje go wizualizatorowi strumieniem (bez trzymania w pamięci); tekstury w wyniku do 2048 px. Modele producentów (np. Meyer Sound przez bimobject.com: Revit, SketchUp, Archicad, 3ds Max, MicroStation, Rhino) eksportuje się z tych programów do glTF albo OBJ;
- **zamiana na serwerze** (cad-service `models.py`, usługa `mavinci-cad`): jednostka (mm, cm, m, cale) i oś pionowa pliku dobrane tak, żeby wymiary modelu zgadzały się z kartą (różnica ponad 5% — ostrzeżenie), wynik w układzie glTF (metry, Y w górę, przód +Z, początek na środku podstawy) jako GLB, USDZ i podgląd PNG. Gdy dopasowanie trzeba poprawić — „Jednostka pliku” i „Oś w górę” przy wgrywaniu, „Obróć o 180°”, gdy przód wyszedł z tyłu (obrót z zapisanego GLB, bez ponownego wgrywania);
- **podgląd**: CRM — obraz, opis (plik, wymiary modelu i karty z różnicą, jednostka i oś pliku, liczba trójkątów i tekstur), ostrzeżenia, pobranie GLB i USDZ; Mac — to samo i „Podgląd 3D” (USDZ w Quick Look). Telefon (podgląd i AR na iPhonie) — na końcu, gdy wersja na komputer będzie kompletna (decyzja z 2026-12-05);
- **dane**: migracja `20261212170000_equipment_visual_models.sql` — prywatny magazyn `equipment-models` (`<id sprzętu>/<znacznik>-model.glb|.usdz`, `-podglad.png`; odczyt — pracownicy CRM, zapis i usuwanie — administrator i „Magazyn — zarządzanie”) i pola modelu we wpisie katalogu (ścieżki, nazwa pliku od producenta, raport, data). Usunięcie wpisu katalogu usuwa też model. Zmiany modelu w historii karty („Model 3D”);
- **serwer**: CRM wysyła plik do usługi `mavinci-cad` na tym samym serwerze (`127.0.0.1:8765`, token `MAVINCI_CAD_TOKEN` w `.env` CRM, `src/lib/native/cadService.ts`); usługę stawia `yarn deploy` (`cad-service/deploy/install.sh`, PM2) — sam doinstalowuje `python3-venv` i dopisuje token do `.env` CRM; ręcznie tylko limity nginx (`cad-service/README.md` → „Serwer (VPS)”).

Nie sprawdzone przed pierwszym prawdziwym modelem: USDZ w Quick Look na Macu (plik zgodny ze specyfikacją — archiwum bez kompresji, dane od pełnych 64 bajtów, materiały `UsdPreviewSurface` — ale bez narzędzi Apple do kontroli).

### Edytor urządzenia: bryła ze zdjęcia (u380)

Sprzęt bez modelu od producenta (np. Portmany, telewizory, kolumny QSC) dostaje wygląd ze zdjęcia: w „Model 3D” zamiast pliku modelu przeciąga się zdjęcie przodu (JPG, PNG, WebP). Wizualizator (`models.photo_box`) robi prostopadłościan z wymiarów karty, a zdjęcie — przycięte do proporcji frontu, bez rozciągania — kładzie na przedniej ścianie. Reszta bryły jest ciemna jak obudowa. Dalej plik idzie jak zwykły model: GLB, USDZ, podgląd i opis „Bryła: wymiary z karty, zdjęcie na przedniej ścianie”. Bryła trafia do wizualizacji, Capture (wariant GLB), linku dla klienta i AR. Wymaga wymiarów na karcie; „Obróć o 180°” działa jak przy modelu.

## Rzuty obiektu (u376)

Lokalizacja → „Rzuty obiektu”: rzut od hotelu albo architekta (DXF, DWG, wektorowy PDF, do 100 MB) — jeden plik na obiekt, np. Nautica I–III i Concordia na jednym rysunku:

- **serwer**: wizualizator (`POST /v1/rzut`, cad-service `plans.py`) czyta rysunek, robi podgląd PNG (ściany, ściany przesuwne kreskowane, nazwy i pola części sal) i — dla DWG i PDF — DXF w metrach; części sal z warstwy `CZESCI_SAL` (nazwa, wysokość, pole, obrys) i ściany przesuwne między nimi;
- **dopasowanie do sal**: części mają nazwy jak sale lokalizacji w CRM („Nautica 1”, „Concordia”) — dopasowanie bez wielkości liter i polskich znaków; część bez sali o tej nazwie jest oznaczona;
- **dane**: migracja `20261212180000_location_plans.sql` — tabela `location_plans` (plik źródłowy, DXF, podgląd, raport, dopasowane sale, kolejność) i prywatny magazyn `location-plans` (`<lokalizacja>/<rzut>/…`); odczyt — pracownicy CRM, zmiany — administrator i „Lokalizacje — zarządzanie”;
- **CRM**: sekcja „Rzuty obiektu” na stronie lokalizacji (`LocationPlansSection.tsx`, serwer `/bridge/native/v1/location-plans`): przeciągnięcie albo wybór pliku, podgląd, części z salami, ściany przesuwne, pobranie pliku i DXF, zmiana nazwy, usunięcie. Mac — ta sama sekcja (`Locations/LocationPlansSection.swift`); telefon — później.

DWG na serwerze wymaga LibreDWG (`MAVINCI_DWG2DXF`); bez niego wizualizator prosi o eksport do DXF albo PDF.

PDF bez opisanych wymiarów (linii wymiarowych z kreskami 45° i liczbą, np. matryce hotelu) nie zdradza skali. Wtedy CRM i Mac pytają o skalę rysunku („Skala 1:…”, np. 100) i wgrywają plik ponownie (`skala=N`, u378). Do wizualizacji i sal łączonych najlepszy jest jednak DXF z częściami sal na warstwie `CZESCI_SAL` — dla Hotelu Omega to `hotel-omega/hotel_omega_nautica_concordia.dxf` z Pobranych.

## Paczka wizualizacji (u376, serwer)

Wizualizacja ze Strefy sprzedawcy trafi do wizualizatora jako paczka ZIP (`POST /v1/pakiet`, cad-service `package.py`): `scena.json`, rzut obiektu i modele 3D sprzętu (`modele/<klucz>.glb`). Wynik: MVR dla Capture (3DS i wariant GLB), projekt MAPP 3D z tabelą głośników, GLB dla przeglądarki, rzut PNG i scena. Części sal wybrane w scenie (`venue.parts`) są liczone od nowa z rzutu (sale łączone). Modele z karty sprzętu stoją w scenie zamiast brył zastępczych (z kolorami modelu). Z tego skorzysta „Wyślij do magazynu” i link dla klienta.

## Sale Hotelu Omega (u374, u375)

Rzuty z matryc hotelu (PDF od hotelu: „Concordia”, „Nautica”, „Sportina”) — wymiary z opisów, w metrach, początek w lewym dolnym narożniku sali jak na matrycy. Pliki w Pobranych, `hotel-omega/`:

- `hotel_omega_nautica_concordia.dxf` / `.png` — **sale łączone**: od lewej Nautica I, II, III i Concordia, razem 50,90 × 17,85 m; ściany przesuwne między nimi na osobnych warstwach (`PODZIAL_NAUTICA_1_2`, `PODZIAL_NAUTICA_2_3`, `PODZIAL_NAUTICA_CONCORDIA`), przejście Nautica III → Concordia 6,00 m;
- `hotel_omega_concordia.dxf` / `.png` — Concordia 25,15 × 12,95 m (wysokość 4 m); na lewej ścianie ściana mobilna 6 m do sal Nautica, drzwi na taras 2 × 95 cm i 2 × przesuwne 300 cm, drzwi do Nautica 140 cm i do lobby 200 cm;
- `hotel_omega_nautica.dxf` / `.png` — Nautica I–III razem 25,60 × 13,20 m, podział ścianami przesuwnymi (8,20 / 9,10 / 8,30 m), skos na końcu Nautica I, ściana przesuwna do Concordii 7,30 m, drzwi na taras 190 cm i trzy drzwi do foyer 170 cm;
- `hotel_omega_sportina.dxf` / `.png` — Sportina II i I razem 25,20 × 10,40 m (`PODZIAL_SPORTINA`), trzy drzwi do foyer i drzwi do lobby po 180 cm, magazyn 140 cm.

Warstwy DXF: `SCIANY`, `SCIANA_MOBILNA` (na rzucie jednej sali: ściana do sąsiedniej sali — w wizualizatorze ściana), `PODZIAL_*` (każda ściana przesuwna osobno), `DRZWI`, `OPISY` i wyłączona `CZESCI_SAL` (obrys każdej części i opis „nazwa; wysokość”). Wizualizator czyta je bez ostrzeżeń (`sala`).

Migracja `20261212160000_hotel_omega_room_dimensions.sql` wpisuje do sal lokalizacji „Hotel Omega” długość, szerokość i powierzchnię (Concordia także wysokość 4 m) — tylko tam, gdzie tych pól jeszcze nie ma. Rzuty (DXF dla wizualizatora i PNG do podglądu) dodaje się w CRM: karta lokalizacji → sala → „Edytuj” → „Przeciągnij rzuty i plany”. Rzut sal łączonych pasuje do każdej z sal Nautica I–III i Concordia.

Rozbieżności w matrycach: skos Nautica I wychodzi 8,56 m (opis 8,30 m), górny odcinek prawej ściany Nautica ma opis 160 cm, a na rysunku ok. 100 cm; ściana przesuwna Concordia ma 6,00 m, a od strony Nautica 7,30 m. Podział Sportina II | I nie ma wymiaru — 14,16 m od lewej ściany odczytane z rysunku.

Jak złożony jest rzut łączony (założenie do potwierdzenia na miejscu): matryce nie pokazują, jak sale leżą względem siebie, więc ściany przesuwne Nautica III i Concordii są wyrównane od strony tarasu — górny koniec przejścia jest w tym samym miejscu po obu stronach, a drzwi na taras w Nautica III wychodzą nad Concordią na zewnątrz. Przejście ma 6,00 m (rzut Concordii), dolne 1,30 m z 7,30 m od strony Nautica jest ścianą. Ściana między salami ma 0,15 m. Concordia zaczyna się więc 4,65 m niżej (bliżej lobby) niż Nautica.

## Sale łączone (u375)

Wizualizacja i predykcja biorą pod uwagę łączenie sal. Opis siedzi w samym rzucie DXF (cad-service, `rooms.py`): każda część sali to zamknięty obrys na warstwie `CZESCI_SAL` z opisem „nazwa; wysokość”, a każda ściana przesuwna leży na własnej warstwie `PODZIAL…`. Które części rozdziela, wynika z rysunku. Gdy rzutu od obiektu nie da się poprawić, to samo podaje się w JSON (`mavinci-obiekt`).

Przy scenie wybiera się części sal (np. Nautica III + Concordia, albo całość):

- ściany przesuwne między wybranymi częściami są otwarte (linie na podłodze), a te na granicy wyboru — zamknięte, czyli ściany w Capture, w GLB i w MAPP 3D;
- powierzchnie predykcji w MAPP 3D są tylko w wybranych częściach, po jednej na część i z jej nazwą („Widownia Nautica 3”, „Widownia Concordia”);
- części muszą się łączyć (Nautica I + Concordia bez Nautica II i III to błąd);
- wysokość sali to największa znana wysokość wybranych części; brak wysokości jest wypisany w raporcie (dla Nautica i Sportina na razie 4 m).

Polecenia: `python -m mavinci_cad obiekt rzut.dxf --czesci "Nautica 3,Concordia"` (które ściany są otwarte) i `buduj scena.json --obiekt rzut.dxf --czesci …`. Próba na Hotelu Omega (scena 6 × 4 m przy prawej ścianie Concordii, LINA w gronach na 900-LFC, opóźnienia przy przejściu): całość — 4 powierzchnie (Nautica I 89,97 m², II 120,12 m², III 109,56 m², Concordia 257,06 m² — bez pasa za sceną i pierwszego metra przed nią); sama Concordia — ściana przejścia zamknięta i 1 powierzchnia; projekty MAPP 3D poprawne w kontroli. W edytorze na Macu (etap 3) wybór części będzie przy wyborze sali.

## Projekt Hotel Omega: scena w Concordii, stoły w Nautica (u377)

Pierwszy pełny projekt z elementów, które już są (05.12.2026, skrypt poza repo, pliki w Pobranych: `hotel-omega/projekt/`, opis w `OPIS_PROJEKTU.md`):

- sale połączone: Nautica I–III i Concordia; scena 8 × 4 m, 50 cm, przy wschodniej ścianie Concordii; ekran LED 5 × 3 m na scenie;
- rampa 10 m (Quadro 290) na dwóch windach LW 265 D; K10 stoją na rampie, a P1 wiszą poza szerokością ekranu — przy suficie 4 m nic nie zasłania LED;
- LINA 2 × 4 podwieszone pod rampą, 6 × 900-LFC centralnie przed sceną, po dwa opóźnienia w każdej Nautica (czasy w raporcie);
- 3 telewizory w Nautica III z obrazem ekranu LED;
- 22 stoły okrągłe (188 miejsc): 4 na końcu Concordii, reszta w Nautica;
- obciążenie wind (reakcje podpór) i kontrola kolizji stołów, ścian i drzwi.

Przy tej okazji w cad-service:

- **mikrofony MAPP 3D w salach łączonych** — oprócz „Sala — środek” i „Sala — tył” jest mikrofon w środku każdej części („Nautica 2 — środek”). Strefy widowni mają pole `czesc`;
- **podłoga w 3D z obrysów części sal** (`venue.floor_areas` z `venue_for`, `geometry.floor_mesh`, także wielokąty wklęsłe) zamiast prostokąta obejmującego. GLB i MVR pokazują kształt sal, np. skos Nautica I i przesunięcie Concordii;
- **podpisy głośników na rzucie PNG** — sąsiednie głośniki mają jeden podpis („SUB 1–6”) zamiast nakładających się napisów;
- **`render_preview`** — kąt kamery (`azimuth_deg`, `elevation_deg`) i kadr szerszy niż wysoki (`width_px`) do widoków sceny. Bez tych opcji podgląd modelu wygląda jak dotąd.

## Wizualizacje w Strefie sprzedawcy (u379)

**Wizualizacje** — od u466 osobna sekcja menu, wcześniej Strefa sprzedawcy → Wizualizacje (CRM `/crm/visualizations`, Mac — ten sam ekran natywny; telefon i iPad — na końcu):

- **lista** — widok, sala, oferta / event, stan plików, link dla klienta; „Nowa wizualizacja”: nazwa, lokalizacja z rzutem obiektu, części sal (zaznaczone łączą się), oferta; kopia i usuwanie;
- **edytor** — rzut obiektu (linie z wizualizatora: ściany, ściany przesuwne, drzwi; części sal — wybrane jaśniej) i paleta: scena, schody, ekran LED, kratownica, winda, oświetlenie, nagłośnienie, stanowisko DJ, stoły, parkiet, inny sprzęt. Sprzęt pochodzi z katalogu wizualizatora (karta sprzętu → „Wizualizacja”); sprzęt bez wpisu dodaje się jako „inny sprzęt” (prostopadłościan z wymiarów karty);
- **obsługa rzutu** — przeciąganie (co 5 cm), uchwyt obrotu (co 15°), klawisze (Delete, R, strzałki), cofanie, „Rozstaw stoły…”. Panel elementu: położenie, kierunek, wysokość, parametry (wymiary sceny z podestów, kabinety LED, odcinki kratownicy, skrzynie, stoły), ostrzeżenie o suficie. Panel sali: części sal, oferta, event, sprzęt w scenie wobec stanu magazynu i miejsca przy stołach;
- **zapis** — przyciskiem „Zapisz” (Cmd/Ctrl+S, ⌘S na Macu), z wersją sceny (`revision`) — od u387; wcześniej automatyczny (szczegóły — „Zapis przyciskiem i przejście przy stołach (u387)”);
- **„Przelicz”** — serwer CRM składa paczkę (scena w układzie wizualizatora — punkt 0 i kierunek widowni z pierwszej sceny, rzut DXF, modele 3D z kart sprzętu) → `POST /v1/pakiet`. Pliki trafiają do magazynu `visualizations/<id>/<wersja>/` (starsze wersje są usuwane): Capture (MVR), MAPP 3D, GLB, USDZ, rzut, widoki, obrót. Podsumowanie MAPP 3D, braki w magazynie i uwagi są w panelu „Pliki i widoki”; na Macu jest też „Podgląd 3D” (USDZ w Quick Look);
- **„Wyślij do magazynu”** — pliki z aktualnego przeliczenia trafiają do folderu „Wizualizacja” w plikach eventu (event z wizualizacji albo z oferty; pliki o tych samych nazwach są zastępowane). Widać je w CRM, na Macu i w Finderze;
- **dane** — migracja `20261212190000_visualizations.sql`: tabela `visualizations` i magazyn `visualizations`. Podgląd ma każdy, kto widzi Prezentacje; tworzyć może osoba z przygotowaniem prezentacji albo ofert; zmieniać — autor, a cudze wizualizacje „Prezentacje — przygotowanie” / „Oferty — zarządzanie”. Do tego `location_plans.lines_path` (linie rzutu dla edytora; zapisywane przy wgraniu rzutu). Wspólny moduł `src/lib/CRM/visualizations/visualizationScene.ts`, serwer `src/lib/native/visualizations.ts` i `/bridge/native/v1/visualizations`, Mac `Visualizations/`.

## Link dla klienta (u379)

„Utwórz link” w edytorze daje adres `/wizualizacja/<token>` (32 losowe bajty; „Wyłącz link” go unieważnia). Strona bez logowania i poza wyszukiwarkami pokazuje:

- obracany widok sceny (8 ujęć dookoła — przeciąganie albo „Obracaj”);
- scenę z widowni, całą salę i rzut;
- na iPhonie i iPadzie — „postaw scenę w swoim otoczeniu” (AR Quick Look z USDZ).

Barwy, logo, font nagłówków i kontakt pochodzą z księgi znaku firmy z oferty (albo firmy domyślnej). Adresy plików są podpisane na godzinę i odświeżane przy każdym wejściu (`src/lib/visualizations/visualizationShare.server.ts`).

**Scena w 3D na żywo (u406).** Na górze strony jest ta sama scena co w edytorze, z zapisanej wersji (`SharedSceneViewer.tsx` → `VisualizationCanvas` w trybie podglądu `viewer`): obracanie (przeciągnięcie, jeden palec), przesuwanie (Shift albo prawy przycisk), przybliżanie (kółko albo dwa palce — gest dodany w `VisualizationCanvas`, działa też w edytorze na iPadzie), widoki 3D / 2D / Przód / Bok, „Ściany”, „Cała sala” i **warstwy** jak w plikach dla Capture: scena i parkiet, ekrany, konstrukcje, oświetlenie, nagłośnienie, stoły i krzesła, dekoracje i dodatki (przyciski pod widokiem; tylko warstwy obecne w scenie). Bez zaznaczania elementów, położenia kursora i warstw pomocniczych edytora (oś, przejścia, pokrycie, prąd), bez powierzchni i linii predykcji MAPP 3D. Dane sceny daje serwer (`visualizationShowcase` w `src/lib/native/visualizations.ts`: scena, rzut obiektu z podpisanymi adresami, wpisy katalogu bez stanów magazynu, notatek i poboru prądu, grafiki ekranów). Widoki z wizualizatora i model AR są na stronie tylko wtedy, gdy przeliczenie odpowiada zapisanej scenie — przed u406 link pokazywał widoki z ostatniego udanego przeliczenia, nawet gdy ustawienie było już inne. Link można utworzyć bez przeliczenia (wystarczy zapisana scena z elementami).

**Znak wodny (u410).** Klient nie dostaje czystych obrazów projektu. Wizualizator robi przy każdym przeliczeniu kopie widoków dla klienta (`obrot_0…7_znak`, `widok_scena_znak`, `widok_calosc_znak`, `rzut_png_znak`, JPEG, `cad-service/mavinci_cad/watermark.py`): od u427 jak w bankach zdjęć typu Shutterstock — delikatna siatka cienkich ukośnych linii (romby ok. 30°), w co drugim polu mały adres strony marki (np. www.mavinci.pl), białe z bardzo słabym ciemnym obrysem (widać na jasnych ścianach i ciemnej podłodze, scena zostaje czytelna), i półprzezroczyste logo na środku (35%) — marka z oferty, bez oferty firma domyślna (adres i logo z karty firmy / księgi znaku, logo pobierane tylko z magazynu Supabase, PNG/JPG/WebP do 5 MB; bez logo — sam adres). Link pokazuje tylko te kopie i podpisuje adresy tylko plików dla klienta (obrazy ze znakiem i model AR); przeliczenie sprzed u410 — bez widoków, do następnego zapisu. Scena 3D na żywo ma nakładkę z tym samym wzorem, adresem i logo (`VisualizationWatermark.tsx`, kafelek 360 × 208 px; w obrazach ten sam kafelek w skali wysokość obrazu / 700 px; nie przeszkadza w obracaniu). Wydruk strony pokazuje zamiast wizualizacji informację, że jest dostępna tylko online; menu „zapisz obraz” na obrazach i scenie jest wyłączone. W edytorze („Pliki i widoki”) kopie ze znakiem są na liście plików („… dla klienta (JPG, znak wodny)”) — do wysłania klientowi mailem; widoki bez znaku zostają dla zespołu. Model AR (USDZ) jest bez znaku.

## Edytor 3D, sala bez rzutu i wizualizacja z oferty (u381)

- **Edytor w 3D** — zamiast płaskiego rzutu edytor pokazuje scenę w 3D: salę (z rzutu obiektu — ściany, ściany przesuwne, podłoga części sal, linie; albo z wymiarów sali), siatkę 1 m i elementy jako bryły z wymiarów kart sprzętu (stoły z krzesłami, scena, LED, kratownice, windy, głośniki). Cztery widoki tej samej sceny: **3D**, **Z góry** (dotychczasowy rzut), **Przód** (od widowni) i **Bok**; przycisk „Ściany” chowa ściany sali, „Cała sala” dopasowuje kadr. W każdym widoku element się przesuwa (co 5 cm, z Alt / Option — dowolnie), Cmd / Ctrl + przeciągnięcie obraca (co 15°, z Shift — co 1°); na widoku z przodu i z boku przeciąganie zmienia też wysokość (kratownice, głośniki, światła, LED). PageUp / PageDown — wyżej / niżej o 10 cm. Ostatni widok edytor pamięta. Dokładne modele 3D nadal liczy wizualizator przy „Przelicz”. CRM rysuje w WebGL2 (`sceneGl.ts`, bez nowych zależności), Mac — w SceneKit; bryły są liczone tak samo (`visualizationSolids.ts` = `SceneGeometry.solids`).
- **Sala bez rzutu obiektu** — scena ma salę z wymiarów (`scene.room`: długość wzdłuż X, szerokość wzdłuż Y, wysokość, środek w 0,0): z sal lokalizacji (karta lokalizacji → sale z „Danymi technicznymi”; kilka zaznaczonych sal stoi obok siebie — długość najdłuższej, szerokości zsumowane, wysokość najniższa) albo wpisaną szacunkowo, gdy lokalizacji nie ma. Wymiary można poprawić w panelu „Sala”. Przy „Przelicz” serwer CRM wysyła wizualizatorowi rzut prostokąta tej sali (`roomPlanDxf`, warstwa `SCIANY`, metry) i wysokość — Capture i MAPP 3D dostają ściany i podłogę. Z rzutem obiektu sala zawsze pochodzi z rzutu.
- **Nowa wizualizacja** — nazwa i lokalizacja (wszystkie lokalizacje: z rzutem obiektu, z salami, pozostałe). Z rzutem — rzut i części sal; bez — sale i wymiary sali; bez lokalizacji — wymiary szacunkowe. „Utwórz” blokuje się do odpowiedzi serwera, a serwer ponowne „Utwórz” z tą samą nazwą tego samego pracownika w ciągu 20 s zamienia na już utworzoną wizualizację (wcześniej każde kliknięcie tworzyło kolejną). Ta sama nazwa na liście — ostrzeżenie z „otwórz ją”.
- **Z oferty** — karta „Wizualizacje” na stronie oferty (CRM `OfferVisualizationsPanel`, Mac `OfferVisualizationsCard`): przypięte wizualizacje i „Nowa” z ofertą przypiętą od razu; nazwa (tytuł oferty / eventu), lokalizacja oferty albo eventu i sale eventu są podpowiedziane (`op=locations&offerId=…`). Na liście wizualizacji ofertę przypina się w edytorze.
- **Hotel Omega** — lokalizacja ma sale z wymiarami (Concordia, Nautica 1–3, Sportina 1–2), ale nie ma jeszcze rzutu obiektu. Wizualizację można zacząć od sal (np. Nautica 1–3 obok siebie), a dokładny układ da rzut `hotel_omega_nautica_concordia.dxf` wgrany w lokalizacji → „Rzuty obiektu”.

## Zmiana sali, kształt sali, paleta-drzewo, bufety i krzesła w rzędach (u382)

- **Zmień salę…** — panel „Sala” w edytorze (CRM i Mac) otwiera to samo okno co nowa wizualizacja, bez nazwy: inna lokalizacja (np. Hotel Omega), inny rzut i części sal albo sale i wymiary. Elementy sceny przesuwają się o różnicę środków starej i nowej sali, potem można je poprawić. Serwer: `op=update` z `venue` (`planId`, `parts`, `locationId`, `room`) — zmienia rzut, części, lokalizację i salę w scenie razem (z `revision`).
- **Kształt sali bez rzutu** — (od u390 zamiast gotowych kształtów: „Kształty sali” — dodaj / odejmij, niżej) „Edytuj kształt na widoku”: złote narożniki przeciąga się (co 5 cm, z Alt / Option — dowolnie), kliknięcie białego punktu na środku ściany dodaje narożnik, Alt / Option + kliknięcie narożnika go usuwa (najmniej 3, najwięcej 200). Łuki — „Ściany i łuki” w panelu: strzałka łuku w metrach (dodatnia wygina ścianę na zewnątrz, ujemna — do środka, najwyżej pół ściany). Sala zapisuje się w scenie (`room.outline`, `room.arcs`); długość i szerokość to wymiary obrysu (2–300 m). Przy „Przelicz” rzut sali idzie do wizualizatora z łukami rozpisanymi na odcinki (ok. 0,4 m). Z rzutem obiektu kształt zawsze pochodzi z rzutu.
- **Słupy, okna, drzwi** (grupa „Sala”) — słup (prostopadłościan albo walec, wysokość sali), okno (szerokość, wysokość, parapet) i drzwi (szerokość, wysokość) przyciągają się do najbliższej ściany (z Alt / Option — bez przyciągania). Słupy idą do modelu 3D; okna i drzwi — do rzutu sali (warstwy `OKNA` i `DRZWI`), gdy sala jest bez rzutu obiektu.
- **Paleta „Dodaj” jako drzewo** — grupy jak kategorie sprzętu (Scena i parkiet, Multimedia, Konstrukcje, Oświetlenie, Nagłośnienie, Stoły i krzesła, Dekoracje i dodatki, Sala), w nich rodzaje i sprzęt z katalogu wizualizatora; szukanie filtruje drzewo. Kliknięcie dodaje element w środku widoku, przeciągnięcie na scenę — w miejscu upuszczenia. „Inny sprzęt z magazynu…” i „Rozstaw stoły…” zostają.
- **Bufet** — stół bufetowy (długość, szerokość, wysokość) z bemarami w rzędzie (liczba, prostokątne albo okrągłe). Na stołach, bufetach i scenie można stawiać **dekoracje i dodatki** (bemar, kompozycja kwiatowa, stolik koktajlowy, ścianka, roll-up, dowolna bryła — kształt, wymiary, kolor) i inny sprzęt: element puszczony nad stołem staje na jego blacie i przy przesuwaniu zostaje na powierzchni pod spodem.
- **Rozstaw stoły** — okrągłe (średnica, miejsca) albo prostokątne (długość, szerokość, miejsca z boku, krzesła z 0–2 stron).
- **Krzesła w rzędach** (teatralnie, konferencja) — blok: rzędy, miejsca w rzędzie, szerokość miejsca, odstęp rzędów, przejście w środku, łuk rzędów (promień; 0 — proste). Blok staje przodem do sceny; liczba miejsc wchodzi do podsumowania, a krzesła — do modelu 3D (do 3000 krzeseł na wizualizację).

## Oś symetrii, przejścia i predykcja (u383)

- **Zaznaczanie i przesuwanie** — pierwsze kliknięcie elementu tylko go zaznacza, przesuwa się (i obraca z Cmd) dopiero zaznaczony element; przypadkowe przeciągnięcie nie przesuwa sceny. (Blokada edycji przy konflikcie zapisu — zastąpiona w u387 pytaniem przy zapisie.)
- **Widoki** — 3D, **2D** (rzut z góry), Przód, Bok; na Macu przyciski widoku i warstw są zawsze jasne (w ciemnym motywie były niewidoczne). Pod kursorem — położenie w metrach: na rzucie X i Y, odległość od osi (w lewo / w prawo patrząc ze sceny) i od sceny; z przodu i z boku — w poprzek i wysokość.
- **Oś symetrii** (przycisk „Oś”) — domyślnie oś sceny (środek przedniej krawędzi, w stronę widowni); w panelu „Sala”: „Oś sceny”, „Środek sali”, „Wskaż na widoku” i kierunek osi. Przesuwany element przyciąga się do osi (10 cm, z Alt / Option — bez). W panelu elementu: położenie „Od osi” (w lewo — plus) i „Od sceny”, „Na oś” i **„Powiel symetrycznie”** — kopia po drugiej stronie osi z odbitym kierunkiem (nazwa „L” ↔ „P”). Oś zapisuje się w scenie (`scene.axis`; brak — oś sceny).
- **Przejścia** (przycisk „Przejścia”) — wokół stołów, bufetów i bloków krzeseł pierścień: krzesła i połowa przejścia (`scene.clearance`, domyślnie 0,9 m, w panelu „Sala”). Na czerwono, gdy pierścienie nachodzą na siebie (między oparciami mniej niż przejście) albo gdy do sceny, schodów, słupa, stanowiska DJ, głośnika na podłodze albo ściany sali zostaje mniej niż całe przejście; na widoku — liczba elementów z kolizją.
- **Powierzchnie predykcji** (grupa „Nagłośnienie”) — prostokątne strefy widowni siedzącej (uszy 1,2 m) albo stojącej (1,7 m) z nazwą. Gdy są w scenie, zastępują w projekcie MAPP 3D strefy liczone z sali i z części rzutu (`venue.audience_areas`, `audience_names`, `audience_kinds`, `audience_source: "editor"` — cad-service bierze nazwy z edytora, strefy stojące z uszami 1,7 m, parkiet dalej wycina strefę stojącą).
- **Linia głośników** — odcinek (długość, kierunek jak scena), do którego przesuwany głośnik przyciąga się frontem skrzyni (40 cm). Tylko w edytorze — nie trafia do plików.
- **Pokrycie** (przycisk „Pokrycie”) — z frontu każdej skrzyni oś do wysokości uszu (1,2 m, na powierzchni stojącej 1,7 m; krzyżyk w miejscu trafienia) i krawędzie pokrycia z karty producenta: poziome dla górnej i dolnej skrzyni, pionowe i ślad na wysokości uszu dla pojedynczej skrzyni. W panelu głośnika — kąty z karty i odległość, w jakiej oś trafia w widownię. Kąty to nowe pola katalogu (karta sprzętu → „Wizualizacja”: „Kąt pokrycia z karty producenta”, migracja `20261212200000_equipment_visual_coverage.sql`): QSC K10.2 90° × 90°, RCF ART 932-A 100° × 60°, LINA 100° poziomo (pionowe pokrycie grona zależy od kątów między skrzyniami), 900-LFC bez kątów. To pomoc do ustawienia — wynik predykcji daje MAPP 3D.

## Źródła prądu (u384)

- **Gdzie są zapisane** — w lokalizacji, w karcie sali („Prąd i przyłącza”): przyłącza 400 V (jak dotąd) i nowa lista **gniazd 230 V** (liczba, miejsce, obwód / faza, uwagi). Każdy punkt może mieć położenie na planie z edytora wizualizacji (`placement.room` — w układzie sali z wymiarów: środek sali, X wzdłuż długości; `placement.plans[id rzutu]` — w układzie rzutu obiektu). Migracja `20261212210000_location_power_placement.sql` sprawdza nowe pola; dane wpisane wcześniej się nie zmieniają. Formularz sali w CRM i na Macu pokazuje listę gniazd 230 V i znak „na planie wizualizacji”, a przy edycji zachowuje położenie.
- **W edytorze** — panel „Źródła prądu”: punkty z kart sal tej wizualizacji (sala z wymiarów: sale wizualizacji; rzut obiektu: wszystkie sale obiektu), „Ustaw na widoku” / „Przenieś” (kliknięcie w podłogę), „Zdejmij z planu”, nowe „Gniazdo 230 V” i „Przyłącze 400 V” (16 / 32 / 63 A) — dopisywane do karty sali pod wskazanym miejscem (z opisem „Wskazane na planie w wizualizacji …”, do uzupełnienia w lokalizacji). Zmiany zapisują się od razu w lokalizacji, poza cofaniem sceny; mogą je robić administrator i osoby z uprawnieniem „lokalizacje — zarządzanie” (inni widzą źródła bez zmian). Na widoku: słupki 230 V (niebieskie) i 400 V (czerwone) z podpisem; przycisk „Prąd” pokazuje też linie od sprzętu do najbliższego źródła.
- **Obciążenie** — pobór z karty sprzętu (moc w W albo prąd × napięcie) razy liczba sztuk w elemencie (skrzynie, kabinety LED), przypisany do najbliższego ustawionego źródła w linii prostej: obciążenie, liczba elementów i najdalszy element (szacunek długości przewodu). Limit: 230 V — jeden obwód 16 A (3,68 kW, liczba gniazd go nie zwiększa), 400 V — √3 × 400 V × prąd złącza × liczba złączy; przekroczenie na czerwono. Sprzęt bez poboru na karcie jest policzony osobno („bez danych o poborze”). To szacunek do planowania — rozdział obwodów i faz trzeba potwierdzić z techniką obiektu.

## Zapis przyciskiem i przejście przy stołach (u387)

- **Zapis** — zmiany zostają w edytorze, dopóki nie klikniesz „Zapisz” (⌘S na Macu, Cmd/Ctrl+S w CRM; zapis kończy też edycję pola, w którym jest kursor). Pasek pokazuje „Niezapisane zmiany” albo „Zapisano” (cofnięcie do zapisanego stanu — bez zmian); na Macu w przycisku zamknięcia okna jest wtedy kropka. Zapis zawsze z modalnym wskaźnikiem i komunikatem „Wizualizacja zapisana”. Wcześniejszy zapis automatyczny przerywał oczekiwanie na odpowiedź serwera, gdy przesunęło się kolejny element w trakcie zapisu — serwer zapisał scenę i podbił wersję, a edytor jej nie poznał, więc następny zapis wyglądał jak cudza zmiana („Ktoś zmienił tę wizualizację w międzyczasie”, w logach 3 razy 6 grudnia).
- **Konflikt** — gdy ktoś w międzyczasie zapisał tę samą wizualizację (drugie okno, CRM i Mac jednocześnie), zapis pyta: „Zapisz moją wersję” (zastępuje tamte zmiany), „Wczytaj zapisaną wersję” (porzuca moje) albo „Anuluj” (edycja trwa, zapis później). Edycja nie staje.
- **Wyjście z niezapisanymi zmianami** — „Wizualizacje” (powrót do listy) i otwarcie innej wizualizacji (np. z karty oferty) pytają „Zapisać zmiany?” (Zapisz / Nie zapisuj / Anuluj). Mac: także zakończenie aplikacji (⌘Q, menu ikony) — dla wszystkich okien z niezapisaną wizualizacją. CRM: zamknięcie karty przeglądarki / odświeżenie i odnośniki w aplikacji (menu, karta lokalizacji). Przejście do innej sekcji na Macu zostawia niezapisaną scenę w edytorze (wraca się do niej). Zamknięcie dodatkowego okna Maca (nie pierwszego) z niezapisaną wizualizacją nie pyta — macOS nie daje tu pewnego miejsca na pytanie bez przejmowania okna od SwiftUI.
- **Przeliczenie** zapisuje najpierw niezapisane zmiany (pliki liczą się ze sceny na serwerze); „Wyślij do magazynu” czeka na zapis i przeliczenie. **Zmiana sali** zapisuje bieżącą scenę razem z nową salą; przesunięcie elementów do nowej sali jest zmianą do zapisania. **Części sal rzutu**, nazwa, oferta / event, link i źródła prądu zapisują się od razu jak dotąd, bez ruszania niezapisanej sceny. Odświeżenie bez niezapisanych zmian bierze scenę zapisaną gdzie indziej; z nimi zostaje wersja, od której zaczęła się edycja.
- **Przejście przy stołach** — panel stołu, bufetu i bloku krzeseł: „Przejście wokół” — jak w sali (pole w panelu „Sala”) albo własne (np. szersze przy scenie, `params.passage`, 0,3–3 m) — i stan pierścienia: „Przejście zachowane” albo „Za mało przejścia: Stół 3, Słup 1, ściana sali”. Zaznaczony stół pokazuje swój pierścień także bez warstwy „Przejścia”. Pierścienie liczą się z przejściem każdego elementu (połowa jego przejścia + połowa przejścia sąsiada). „Rozstaw stoły” — „Przejście między stołami” od razu z przejścia sali; inne niż w sali zostaje własnym przejściem rozstawionych stołów. `passage` nie trafia do cad-service.

## Zaznaczanie wielu elementów, grupy i menu (u388)

- **Zaznaczanie** — kliknięcie elementu zaznacza go razem z całą najwyższą grupą, w której jest; ⌘ (CRM: Cmd/Ctrl) albo Shift + kliknięcie dodaje albo odejmuje element (grupę); dwuklik zaznacza sam element z grupy (np. jedną dekorację na bufecie); kliknięcie w tło — bez zaznaczenia; ⌘A — wszystko; Esc — nic. Przeciągnięcie zaznaczonego przesuwa całe zaznaczenie (co 5 cm, bez przyciągania pojedynczych elementów; jeden element — jak dotąd z przyciąganiem do osi, ścian i stołów), ⌘ + przeciągnięcie obraca (kilka elementów — wokół środka zaznaczenia). Strzałki, PageUp / PageDown i R działają na całym zaznaczeniu.
- **Grupy** — ⌘G grupuje zaznaczenie (co najmniej dwa elementy albo grupy; nowa grupa powstaje w najgłębszej grupie wspólnej — grupy w grupach, najwyżej 8 poziomów), ⇧⌘G rozgrupowuje zaznaczone grupy (elementy zostają na miejscu, grupa nad nimi też). Sekcja **„Grupy”** w prawym panelu: drzewo grup z liczbą elementów, nazwa do zmiany, „Zaznacz grupę”, „Powiel…”, „Rozgrupuj”. Panel elementu z grupy pokazuje „W grupie …” i „Zaznacz grupę”. Zapis w scenie: `items[].groups` — grupy elementu od najwyższej do najniższej, `scene.groupNames` — nazwy; serwer sprawdza, że każda grupa ma we wszystkich elementach te same grupy nad sobą. Grupy nie trafiają do cad-service (Capture i MAPP 3D dostają elementy jak dotąd). Cofanie obejmuje grupowanie (nazwy grup — poza cofaniem).
- **Menu pod prawym przyciskiem** (kliknięcie bez przeciągania; przeciągnięcie prawym dalej przesuwa widok): Grupuj / Rozgrupuj, Zaznacz całą grupę, **Wyrównaj (patrząc ze sceny)** — do lewej, do środka, do prawej, do przodu (bliżej sceny), do środka w głąb, do tyłu; **Rozmieść w równych odstępach** — w poprzek albo w głąb (co najmniej 3 części: skrajne zostają, przerwy między obrysami równe); Wyśrodkuj na osi, Powiel symetrycznie, **Powiel…**, Powiel obok (⌘D), Obróć o 90°, Usuń…. To samo w panelu „Zaznaczenie” (kilka elementów; obrót — w „Przesuń i obróć całość”, u554). Wyrównanie i odstępy liczą się z obrysów z krzesłami w układzie osi symetrii; grupa przesuwa się w całości.
- **Powiel…** — kopie zaznaczenia jedna za drugą: liczba kopii (1–50), kierunek względem sceny (w prawo / w lewo / dalej / bliżej), odstęp między obrysami (domyślnie przejście sali). Grupa kopiuje się jako nowa grupa z nazwą kopii („Bufet 1” → „Bufet 2”, „Bufet 3”); element z grupy zostaje w tej samej grupie. Przykład: bufet z bemarami i dekoracjami → ⌘G → „Powiel…” 3 kopie w prawo.
- **Usuwanie** — Delete / Backspace (na widoku), „Usuń” w panelach i w menu pytają „Usunąć …?” (grupa z liczbą elementów); cofnięcie ⌘Z.
- Biblioteka grup do innych projektów — „Biblioteka grup (u389)” niżej.

## Biblioteka grup (u389)

- **Zapis** — zaznaczenie (np. bufet z bemarami i dekoracjami, zestaw nagłośnienia) → „Zapisz w bibliotece…” (panel „Zaznaczenie”, sekcja „Grupy” — ikona książek, menu pod prawym przyciskiem) → nazwa. Grupa zapisuje się w bazie (`visualization_blocks`, migracja `20261212220000_visualization_blocks.sql`) w układzie względem osi sceny: x — w głąb od sceny, y — w poprzek (w lewo patrząc ze sceny), środek obrysu w 0,0, kierunek względem osi. Zaznaczona jedna grupa zapisuje się jako ta grupa (z grupami w niej), kilka części — w nowej grupie z nazwą z biblioteki. Serwer sprawdza elementy jak scenę i dopisuje opis („6 el.: Bufet, 3 × Dekoracja”).
- **Wstawianie** — paleta → „Zapisane grupy” (na początku drzewa): kliknięcie wstawia w środku widoku, przeciągnięcie — w miejscu upuszczenia. Grupa ustawia się względem osi symetrii tej wizualizacji (bufet stojący przodem do sceny stoi przodem do sceny także w innej sali), dostaje nowe id elementów i grup; nazwa grupy już użytej w scenie — nazwa kopii („Bufet” → „Bufet 2”). Wstawiona grupa jest zaznaczona — od razu „Powiel…”. Sprzęt z grup dostaje wpisy katalogu razem z biblioteką.
- **Zarządzanie** — w palecie (CRM: ikony przy pozycji po najechaniu; Mac: menu pod prawym przyciskiem pozycji): „Zmień nazwę…” i „Usuń z biblioteki…” (z pytaniem). Usunięcie nie zmienia wizualizacji, w których grupę wstawiono.
- **Dostęp** — jak wizualizacje (`visualizations_can`): widzą i wstawiają wszyscy z podglądem wizualizacji, zapisują osoby, które mogą tworzyć wizualizacje, nazwę zmienia i usuwa autor albo osoba z zarządzaniem (`visualizations_manage`, administrator; do u466 — `presentations_manage`, do u467 także `offers_manage`). Portal sprzedawców bez dostępu. Bez migracji sekcji „Zapisane grupy” nie ma (edytor działa jak dotąd).
- **Serwer** — `GET op=blocks` (grupy z elementami, katalog sprzętu, `canCreate`), `POST op=block_save` (`name`, `items`, `groupNames`), `block_rename`, `block_delete`.

## Kształty sali, cofanie ⌘Z i dymki „co to” (u390)

- **Kształty sali (sala bez rzutu)** — panel „Sala” → „Kształty sali”: „Dodaj prostokąt / owal” i „Odejmij prostokąt / owal” zamiast dawnych gotowych kształtów (Litera L, Z wnęką, Z łukiem), które zmieniały całą salę. Sala bazowa (wymiary albo narożniki i łuki) zostaje, a każdy kształt ma własne miejsce, wymiary i obrót (pola w panelu), rodzaj (Dodaj / Odejmij, prostokąt / owal) i usunięcie. Sala = (sala bazowa ∪ dodane) − odejmowane: odejmowane wycinają zawsze, także z dodanych. Na start: dodany prostokąt wystaje za ścianę +Y (dobudówka, wnęka), dodany owal — półkole za ścianą +X (apsyda), odjęty prostokąt — ścięty narożnik +X +Y (litera L), odjęty owal — otwór w środku (słup, atrium). Dodanie kształtu włącza „Edytuj kształt na widoku”: środek kształtu (kolor kształtu) przesuwa (co 5 cm, z Option / Alt dowolnie; Option / Alt + kliknięcie — usuń kształt), biały narożnik zmienia rozmiar symetrycznie wokół środka; obrysy — zielone (dodane) i czerwone (odjęte). „Przywróć prostokąt” — sala bazowa bez narożników i łuków (kształty zostają). Zapis w scenie: `room.shapes` (`id`, `op` add/cut, `kind` rect/ellipse, `x`, `y`, `length`, `width`, `rotation`; najwyżej 30, wymiary 0,1–300 m, sala z kształtami do 300 × 300 m, nie da się wyciąć całej sali). Długość i szerokość sali to nadal sala bazowa; zakres, ściany, podłoga, przejścia, przyciąganie okien i drzwi, rzut do wizualizatora (DXF `SCIANY`) i opis na liście — z kształtami.
- **Algorytm** — `visualizationRoomShapes.ts` (CRM i serwer) i `SceneRoomRegion` (Mac, ten sam algorytm): krawędzie obrysów dzielą się w punktach przecięć (i na końcach odcinków współliniowych), kawałek jest ścianą, gdy po jednej stronie jest sala, a po drugiej nie (punkty próbne 1 µm od krawędzi), punkty na siatce 0,1 mm (bliższe niż 0,2 mm — jeden punkt), pierścienie granicy z najostrzejszym skrętem w lewo (zewnętrzne przeciwnie do wskazówek zegara, otwory zgodnie). Podłoga: CRM — trójkąty (otwory dołączone mostkiem, jak w earcut), Mac — `SCNShape` z pierścieni (reguła parzystości). Wizualizator dostaje ściany z kształtami (podłoga w Capture/GLB — jak dotąd z rzutu). Testy: 14 przypadków + 60 losowych (każdy odcinek w zamkniętym pierścieniu, pole podłogi = pole pierścieni = pole z próbkowania).
- **Cofanie** — Cmd/Ctrl+Z i Cmd/Ctrl+Shift+Z cofają i ponawiają także kształt sali (narożniki, łuki, kształty, wymiary) i nazwy grup; przeciągnięcie narożnika albo kształtu to jeden krok. Nieprawidłowy kształt po przeciągnięciu wraca do stanu sprzed zmiany. Mac: kroki w menedżerze cofania okna — Edycja → Cofnij / Ponów i ⌘Z / ⇧⌘Z działają także, gdy zaznaczony jest panel (dawniej ⌘Z nic nie robił: menu „Cofnij” nie znało kroków edytora); w polu tekstowym ⌘Z cofa pisanie (jak w całym macOS).
- **Dymki „co to”** — przyciski z samą ikoną (wiersz grupy: Zaznacz, Powiel…, Zapisz w bibliotece…, Rozgrupuj; Cofnij / Ponów; Cała sala; warstwy widoku; kształty sali; lista wizualizacji: Kopiuj, Usuń; biblioteka w palecie) pokazują po najechaniu nazwę i opis. CRM: `VisualizationHint.tsx` (dymek `components/UI/Tooltip`), Mac: `infoPopover` (`InfoPopover.swift`, popover po 0,45 s jak dymek opiekuna).

## Tryb „Sala” i „Aranżacja”, obszary rysowane przeciąganiem (u391)

- **Dwa tryby** — przełącznik **Sala | Aranżacja** na pasku edytora (CRM i Mac). „Sala”: kształt sali, obszary, słupy, okna, drzwi i źródła prądu (ustawianie i dodawanie); reszta sceny przygaszona i nie do zaznaczania, paleta — tylko „Elementy sali”, panel „Sala” — części sal, wymiary i narożniki sali bez rzutu, obszary. „Aranżacja”: scena, sprzęt, stoły, dekoracje, grupy, oś i przejścia; słupy, okna i drzwi zablokowane (nie da się ich przypadkiem przesunąć), źródła prądu — tylko obciążenie. Nowa, pusta wizualizacja otwiera się w „Sali”, z elementami — w „Aranżacji”. Zaznaczenie z grupy obejmuje tylko elementy bieżącego trybu.
- **Obszary rysowane przeciąganiem** — paleta „Rysuj obszar”: działanie **Dodaj / Odejmij / Część wspólna** i narzędzie **Prostokąt / Owal**; przeciągnięcie po podłodze rysuje obszar (Shift — kwadrat / koło, Alt / Option — od środka; Esc albo ponowne kliknięcie narzędzia — koniec rysowania, bez narzędzia przeciąganie obraca widok). Sala = ((sala bazowa ∪ dodane) ∩ części wspólne) − odjęte; obszary mogą na siebie nachodzić, kolejność nie ma znaczenia. Obrysy: dodane — zielone, odjęte — czerwone, części wspólne — niebieskie. Przyciski „Prostokąt / Owal” przy każdym działaniu dodają obszar bez rysowania (część wspólna — owal / prostokąt na całą salę).
- **Przyciąganie i wyrównanie** — rysowany i przesuwany obszar przyciąga się (do 25 cm) do narożników sali, ścian z rzutu, krawędzi i środków innych obszarów (X i Y osobno), poza nimi co 5 cm; przy przesuwaniu Alt / Option — bez przyciągania, co 1 mm. Przy obszarze w panelu: działanie, rodzaj, wymiary, obrót, położenie i 6 przycisków „wyrównaj do sali” (do lewej / środka / prawej, do góry / środka / dołu krawędzi sali bazowej — jak na widoku „Z góry”).
- **Na rzucie obiektu** — sala bazowa to wybrane części sal (bez części — zakres rzutu); ściany z rzutu zostają, dochodzą ściany z krawędzi obszarów, podłoga wybranych części — z obszarami. Obszary na rzucie są na razie w edytorze (widok, przejścia, przyciąganie okien i drzwi); do plików z „Przelicz” (Capture, MAPP 3D) trafią w kolejnym etapie, razem z podwyższeniami. Sala bez rzutu — w plikach już teraz (rzut DXF z obszarami).
- **Zapis** — obszary w scenie: `scene.shapes` (zamiast `room.shapes` z u390 — starszy zapis przenosi się sam), `op`: `add` / `cut` / `intersect`; sprawdzenie `checkSceneShapes` (najwyżej 30; z salą bez rzutu — nie da się wyciąć całej sali, do 300 × 300 m). Cofanie obejmuje obszary. Zmiana sali przesuwa obszary razem z elementami.
- **Wspólne funkcje** — `visualizationRoomShapes.ts`: `composeVenueRegion` (kilka sal bazowych, `shapeWalls`), `venueBases`, `newRoomShape`, `roomShapeFromDrag`, `roomSnapTargets`, `snapRoomPoint`, `snapRoomShapeMove`, `alignRoomShape`; Mac — `SceneRoomShapes` i `SceneRoomRegion.compose(bases:shapes:)` w `VisualizationModels.swift`. Testy: 18 przypadków obszarów (w tym część wspólna, rzut z częściami, rysowanie, przyciąganie, wyrównanie) + 60 losowych sal z trzema działaniami.

## Kompozycje dekoracji stołów (u392)

- **Kompozycja** — wazon albo świecznik z magazynu i pióropusz ze strusich piór: pióra kilku rodzajów (np. białe i czarne — przeplatane), liczba, **warstwy 1–4** (zewnętrzna ma najwięcej piór i opada najniżej, wewnętrzna stoi najbardziej pionowo), **średnica parasola** i **wysokość od blatu**. Wygięcie piór dobiera się samo (`visualizationDecor.ts`: oś pióra wygięta od pionu do końca, chorągiewka z frędzlami opadająca na boki; wybór z siatki ustawień — zewnętrzna warstwa trafia w średnicę, wewnętrzna w wysokość, z ustawień o tym samym wyniku wygrywa pióro wetknięte bardziej pionowo). Pod podglądem — co faktycznie wychodzi z piór tej długości (np. pióra 60 cm, wazon spiralny: Ø 1,1 m, wierzch 0,9 m nad blatem, końce piór 0,65 m) i na ile stołów starczy sprzętu z magazynu.
- **Kształty sprzętu** (`decor_shapes`, migracja `20261212230000_decor_compositions.sql`) — szablon bryły: wazon z ażurową spiralą i czaszą, kielich ryflowany na nóżce, wazon z toczoną kolumną i czaszą, kryształowy na kulach, świecznik z prętami i kloszami (akryl, 8 prętów na czterech wysokościach), pióro strusie. Profile szablonów z proporcji zdjęć sprzętu z magazynu, skalowane do wysokości z karty (albo wpisanej w kształcie) i **największej średnicy** (czasza, wylot; świecznik — podstawa). Migracja wpisuje kształty sprzętu z magazynu po nazwie karty: 4 wazony, Świecznik 8-ramienny, pióra 60 cm białe i czarne, pióra 35 cm; średnice góry ze zdjęć (karty mają szerokość podstawy) — do sprawdzenia taśmą. Zmienia administrator albo „Magazyn — zarządzanie” (jak katalog wizualizatora).
- **Biblioteka** (`decor_compositions`) — Wizualizacje → **Kompozycje** (CRM i Mac): kompozycje z opisem i sprzętem z magazynu, konfigurator z podglądem 3D na stole Ø 1,8 m z krzesłami, „Sprzęt do kompozycji” (kształty). Dostęp jak do biblioteki grup (`visualizations_can`): podgląd — `view`, nowa — `edit`, zmiana i usunięcie — autor albo `manage`.
- **W edytorze** — paleta → **Kompozycje**: kliknięcie stawia kompozycję w środku widoku, przeciągnięcie — na stole pod kursorem; przycisk **Na stoły** — na środku zaznaczonych stołów, a bez zaznaczonych na wszystkich (kompozycja stojąca na stole jest zastępowana; jedno cofnięcie zdejmuje wszystkie); „Nowa kompozycja…” — konfigurator i kompozycja w scenie (opcjonalnie też w bibliotece). Panel kompozycji: wymiary, sprzęt z magazynu, „Zmień kompozycję…”, „Na stoły”.
- **Zapis w scenie** — element `composition` z kopią ustawień (`SceneItem.decor`, sprawdza `checkDecorConfig`; `params.library` — kompozycja z biblioteki): zmiana albo usunięcie w bibliotece nie zmienia zapisanych wizualizacji (jak ceny zamrożone w ofercie). Wazony, świeczniki i pióra liczą się w „Sprzęt w scenie” (z sztukami w magazynie) i w brakach po „Przelicz” (serwer CRM dolicza je do raportu wizualizatora).
- **Bryły** — CRM: siatki w `sceneGl.ts` (instancje tej samej siatki na wielu stołach, przezroczystość kryształu i akrylu), Mac: `VisualizationDecor.swift` (ten sam algorytm) i SceneKit. **Pliki z „Przelicz”** — serwer CRM liczy dla każdej kompozycji model GLB (`decorGlb`: glTF 2.0, PBR, ściany piór i kloszy dwustronne) i dokłada go do paczki jako model (`modele/kompozycja-….glb`); wizualizator stawia go jak model z karty sprzętu w Capture (MVR), GLB, USDZ i widokach. Wizualizator (cad-service `models.py`): model z kilkoma kolorami (złoty wazon i białe pióra) ma w USDZ osobne materiały, a w widokach — kolory ścian (dawniej jeden uśredniony kolor). MAPP 3D — bez dekoracji.
- **Testy** — kompozycje: sprawdzenie ustawień, klucz modelu, przeplatanie piór, dopasowanie parasola (4 wazony, 1–4 warstwy), element w scenie (sprawdzenie, zapotrzebowanie, obrys, wysokość, bryły i zaznaczanie), scena dla wizualizatora, GLB (struktura, wczytanie w trimesh, cała paczka `/v1/pakiet` z kompozycją); cad-service: 55 (nowy test kolorów modelu w USDZ i widokach).

## Moje i publiczne wizualizacje (u393)

- **Przypisanie** — każda wizualizacja jest przypisana do pracownika (`visualizations.owner_id`; nowa — autor, istniejące — autor). Przypisany pracownik ją zmienia, przelicza i usuwa (obok osób z zarządzaniem wizualizacjami: administrator, `visualizations_manage`; do u466 — `presentations_manage`, do u467 także `offers_manage`). „Przypisz…” (ikona osoby na karcie listy, panel edytora „Przypisana”): przypisany pracownik przekazuje wizualizację innemu, zarządzanie przypisuje każdą; do wyboru aktywni pracownicy, którzy mogą tworzyć wizualizacje (`visualization_owner_candidates`, zmiana — `visualization_assign`). Przekazanie przy niezapisanych zmianach w scenie jest zablokowane; edytor wizualizacji, której po przekazaniu już nie widać, wraca do listy.
- **Publiczna** — przełącznik na karcie (glob / kłódka) i w panelu edytora (`is_public`, `published_at`). Publiczną widzą wszyscy z dostępem do wizualizacji; prywatną — przypisany pracownik, zarządzanie i osoby, które widzą przypiętą ofertę, event albo zapytanie (RLS tych tabel). Link dla klienta działa niezależnie od tego.
- **Lista** — zakres **Moje / Publiczne / Wszystkie** (z liczbami) i **filtr lokalizacji** (z „Bez lokalizacji”): np. kilka gotowych wizualizacji jednej sali do pokazania klientowi, żeby wybrał najbardziej pasującą. Na karcie: przypisany pracownik, „publiczna”. Kopia cudzej wizualizacji („Zacznij od tej”) jest przypisana do kopiującego, prywatna i bez powiązań z cudzą ofertą i eventem; kopia własnej — jak dotąd, z powiązaniami.
- **Nowa wizualizacja z gotowej** — po wybraniu lokalizacji okno „Nowa wizualizacja” pokazuje gotowe wizualizacje tej lokalizacji (swoje, publiczne i inne widoczne) z miniaturą; „Zacznij od tej” tworzy kopię przypisaną do siebie z nazwą z pola (pusta — „… (kopia)”), przypiętą do oferty (z karty „Wizualizacje” na stronie oferty), z salą i sceną gotowej.
- **Serwer** — `op=list` z `ownerId`, `owner`, `isPublic`, `mine`, `locationId` (filtr `locationId`) i `owners` / `me` / `canManage`; `op=owners`; POST `assign` (`id`, `ownerId`), `update` z `isPublic`, `duplicate` z `name`, `offerId` i `keepLinks`. Przed migracją lista działa jak dawniej (bez zakresu).
- **Migracja `20261212240000_visualization_owner_public.sql`** (sprawdzona lokalnie w PostgreSQL 16 z RLS: widoczność prywatnych i publicznych, oferta i event współpracownika, przekazanie, przypisanie przez zarządzanie, nieaktywny pracownik, pliki) — kolumny, polityki RLS, funkcje przypisania, dostęp do plików wizualizacji jak do wiersza (funkcja z prawami wywołującego). Poprawka przy okazji: usunięcie wizualizacji kasuje teraz najpierw pliki (dawniej zostawały w magazynie, bo dostęp do plików szedł za usuniętym już wierszem).

## Widoki zawsze aktualne, szkice kompozycji (u395)

- **Pliki i widoki odświeżają się same** — 1,5 s po każdym zapisie sceny (i przy otwarciu wizualizacji, której widoki są starsze niż zapisana scena) edytor przelicza wizualizację w tle: widoki, rzut, pliki Capture i MAPP 3D, model 3D i link dla klienta. Jedno przeliczenie naraz; zapis w trakcie — jeszcze jedno po nim. Nagłówek panelu: „odświeżam w tle”, „aktualne”, „odświeżę po zapisie” (niezapisane zmiany), „nieaktualne” (bez prawa zmiany — przelicza przypisany pracownik). Stare widoki są w tym czasie przygaszone. „Przelicz” zostaje (od razu, z paskiem postępu); w trakcie przeliczenia w tle — kolejne po nim. Tylko z prawem zmiany wizualizacji (przypisany pracownik albo zarządzanie). CRM: `VisualizationEditor.tsx` (`refreshViews`, `scheduleRefresh`), Mac: `VisualizationsStore.swift` (`scheduleRefresh`, `refreshingID`, `requestBuild`).
- **Nieudane przeliczenie (u405)** — gdy wizualizator zwróci błąd, nagłówek pokazuje „nie udało się przeliczyć” (wcześniej zostawało „odświeżam w tle”), a pod nim powód i datę widoków („Widoki i pliki są z … — nie pokazują obecnego ustawienia”); nieaktualne widoki bez błędu mają tylko datę. Przyczyna zgłoszenia z 07.12.2026 („Pliki i widoki nie są adekwatne”, link pokazywał pierwsze widoki, snackbar `No module named 'scipy'`): trimesh korzysta ze scipy m.in. przy kopiowaniu siatek z kolorami ścian (bryły Meyer Sound, kratownice, gotowe modele) i porządkowaniu normalnych ścian sali, a na serwerze scipy nie było — „Przelicz” sceny z takimi elementami kończył się błędem i zostawały pliki z ostatniego udanego przeliczenia. scipy jest w `requirements-server.txt` (zainstaluje się przy `yarn deploy`), `GET /v1/zdrowie` podaje brakujące biblioteki (`brak`, ostrzeżenie w `deploy/install.sh`), a test `test_jobs_need_only_server_requirements` liczy paczkę, rzut i model z samymi bibliotekami serwera. CRM: `buildError`; Mac: `buildFailures`, `buildNote`.
- **Przeliczanie w tle (u409)** — przeliczenie trwa ponad minutę (wizualizator i wysyłka kilkunastu plików), a nginx przed CRM zrywa zapytanie po 60 s (504): edytor pokazywał „nie udało się przeliczyć”, choć serwer kończył pracę i zapisywał pliki. Od u409 `op=build` z `background: true` (CRM i Mac) zaczyna przeliczenie w procesie serwera CRM i od razu odpowiada; edytor odpytuje co 3 s lekkie `op=build_state` (aktualność plików z bazy, przeliczenie w toku i powód błędu z procesu, uwagi) — najwyżej 15 minut, przerwy w połączeniu po drodze nie przerywają czekania. Zapis sceny w trakcie — jeszcze jedno przeliczenie po bieżącym; ponowne otwarcie w trakcie — tylko czekanie. Pliki do magazynu idą po 6 naraz (wcześniej po kolei, ok. 1 s na plik). Bez `background` (starsze wersje aplikacji na Maca) — jak dotąd, odpowiedź po przeliczeniu.
- **Kompozycje — siatka szkiców** — zakładka „Kompozycje”: kafelki ze szkicem 3D kompozycji na stole (CRM: jeden ukryty renderer WebGL `DecorThumbnail`, Mac: `SCNRenderer` `DecorSnapshot`; szkic liczony raz na ustawienia), nazwa, oko — opis, sprzęt z magazynu i autor w dymku po najechaniu, zmiana i usunięcie. Kliknięcie szkicu — konfigurator.
- **Pióra w konfiguratorze** — przy każdym polu liczby: pióro w kolorze piór (zamiast kropki) i nazwa sprzętu, w CRM też stan magazynu („z 136”); na Macu pióro także w „Sprzęt do kompozycji”.

## Meyer Sound — bryły i olinowanie (u396)

- **Bryły z rysunków producenta** — głośnik z modelem Meyer Sound na karcie („Wizualizacja” → model w MAPP 3D: LINA albo 900-LFC) jest w edytorze (CRM, Mac) i w plikach (GLB, widoki, USDZ, MVR) modelem z plików CAD Meyer Sound (od u397, niżej „Meyer Sound — modele z plików CAD”); bryła z rysunków wymiarowych zostaje na czas wczytywania modelu i gdy pliku brak. LINA: korpus 471 mm z profilem bocznym zwężonym o 10° (przód 213 mm, tył 149 mm, głębokość 389 mm), maskownica, ramy olinowania z sworzniami GuideALinks (szerokość 515 mm), wnęki uchwytów, moduł wzmacniacza z radiatorem. 900-LFC: korpus 622 × 621 × 632 mm, maskownica, płozy do stosu, uchwyty boczne (szerokość 698 mm), gniazdo statywu, moduł wzmacniacza. Rama MG-MINA/LINA/750-LFC: 610 × 524 × 76 mm, belki boczne, belka środkowa z 11 otworami co 51 mm.
- **Olinowanie QuickFly** — grono LINA (rama MG-MINA w katalogu, od dwóch skrzyń):
  - podwieszone: orientacja ramy „Maksymalny downtilt” (łączniki ramy nad przodem skrzyń, górna LINA 0° albo −5°) albo „Maksymalny uptilt” (łączniki nad tyłem, −5° albo −10°); kąty między skrzyniami tylko z tylnego GuideALinka (0; 0,5; 1–11°), każda kolejna skrzynia obraca się wokół przedniego sworznia; „Pochylenie” przechyla ramę z gronem (silniki, zawiesia);
  - na podłodze: stos na ramie MG-MINA/LINA (domyślnie; wyłącznik „Na ramie” — skrzynie wprost na podłożu), kąt dolnej LINA z etykiety tylnego łącznika (0–11 = −5°…+6°), wyżej kąty jak w gronie;
  - łączniki ramy i między skrzyniami widać jako pręty w kanale olinowania między korpusem a płytą boczną (230 mm od osi skrzyni, grubość 6 mm — z pliku CAD; do u397 pręty były na zewnątrz, 239,5 mm); inspektor pokazuje kąt każdej skrzyni (jak u Meyer Sound — downtilt z minusem; od u404 przy jej wierszu), wysokość grona, masę (skrzynie + rama 15,74 kg) i limity producenta (16 LINA pod ramą przy 5:1, 6 LINA w stosie na ramie).
- **Rysunek grona z boku i kąty skrzynia po skrzyni (u404)** — panel olinowania (CRM `MeyerArrayView.tsx`, Mac `VisualizationMeyerArray.swift`) rysuje grono z boku z tych samych wymiarów (obrys LINA: przód 213 mm, tył 149 mm, głębokość 389 mm; rama, łączniki i sworznie w miejscach z rysunków; przód w prawo, z pochyleniem elementu), a obok jest jeden wiersz na skrzynię od góry: numer, kąt do wybrania i wynikowy kąt skrzyni. W wierszu jest kąt łącznika od strony ramy: w gronie podwieszonym do skrzyni wyżej (górna — kąt pod ramą), w stosie do skrzyni niżej (dolna — etykieta tylnego łącznika na ramie; bez ramy stoi na podłożu). Wiersz ramy („Rama: downtilt / uptilt” albo „Rama pod stosem”) jest nad listą w gronie podwieszonym i pod listą w stosie. Skala rysunku jest dobrana tak, żeby skrzynie stały na wysokości swoich wierszy, a przerywana linia prowadzi od frontu skrzyni do jej wiersza; najechanie na wiersz albo skrzynię podświetla skrzynię, jej oś i łączniki ustawiane tym kątem (`MeyerLink.row`), kliknięcie skrzyni na rysunku przenosi do jej wiersza. Zapis w scenie bez zmian (`splays` dalej od góry), więc pliki z „Przelicz” się nie zmieniają.
- **900-LFC** (u397) — na podłodze stos może stać na wózku MCF-900 (wyłącznik „Na wózku MCF-900”, parametr `caster`): skrzynie są 0,158 m wyżej (spód dolnej skrzyni nad podłożem, z pliku CAD), wózek z kołami i sworzniami to osobna część; Meyer Sound podaje najwyżej dwie skrzynie na wózku — przy trzech i więcej inspektor ostrzega. Podwieszone 900-LFC wiszą pod ramą MG-LEOPARD/900, gdy karta sprzętu ma „Ramę do gron w MAPP 3D” od MG-LEOPARD (położenie ramy nad górną skrzynią — z pliku CAD); bez niej inspektor podpowiada, co wpisać. Rama i wózek nie zmieniają MAPP 3D poza wysokością stosu na wózku (skrzynie 0,158 m wyżej).
- **Wymiary i źródła** — karta katalogowa i instrukcja obsługi LINA, karta 900-LFC i instrukcja ramy (PN 05.207.101.02) z docs.meyersound.com; położenia sworzni i łączników zmierzone na rysunkach w skali (±1 mm). Model zgadza się z ograniczeniami producenta: przy 11° tył sąsiednich skrzyń mija się o 2 mm, przy etykiecie 11 (+6°) tył dolnej LINA staje 1 mm nad ramą, łączniki ramy mają w obu orientacjach długość z rysunku (39,4 i 67 mm), a w orientacji „uptilt” przód górnej LINA przy −5° wypada tuż pod ramą.
- **Parametry sceny** (`params` elementu `speaker`): `grid` (`down` / `up`), `top` (górna LINA pod ramą: 0, 5 albo 10° w dół), `splays` (kąty między skrzyniami od góry, liczby rozdzielone spacją), `ground_frame` (stos na ramie), `base` (etykieta łącznika dolnej LINA, 5 = 0°), `caster` (900-LFC na wózku MCF-900). Do wizualizatora idą jako `grid`, `splays` (pierwszy — górna LINA pod ramą, w stosie 0), `base`, `ground_frame` i `caster`; wizualizator sprawdza, czy kąty są z łączników.
- **MAPP 3D** — grono jest dalej „Flown Loudspeaker System” z ramą „MG-MINA forward”. Kąt górnej skrzyni (pod ramą albo w stosie) idzie do pochylenia systemu, a kąt między ramą a górną skrzynią zostaje 0 (tylko ten jest sprawdzony w MAPP 3D) — skrzynie mają te same kąty co na scenie. Punkt ramy: 0,04 m nad przodem górnej skrzyni, w jej układzie. Stos na ramie MG-MINA/LINA jest o wysokość ramy (0,076 m) wyżej niż przed u396. Tabela głośników opisuje olinowanie, np. „rama MG-MINA forward (maksymalny downtilt, górna LINA 0°), 6 × LINA, kąty 0,5° / 1,0° / …”.
- **Pliki** — CRM: `visualizationMeyer.ts` (bryły, olinowanie), `visualizationSolids.ts`, `visualizationScene.ts` (sprawdzenie parametrów, góra, obrys, `cadScene`), `sceneGl.ts` (pochylenie siatek), `VisualizationEditor.tsx` (`MeyerRigPanel`), `MeyerArrayView.tsx` (rysunek z boku i wiersze, u404); Mac: `VisualizationMeyer.swift`, `VisualizationModels.swift`, `VisualizationCanvasView.swift`, `VisualizationEditorView.swift`, `VisualizationMeyerArray.swift` (u404), `VisualizationLayout.swift`; wizualizator: `meyer.py`, `arrays.py`, `geometry.py`, `export_mapp.py`, test `test_meyer_lina_rig`. Model 3D wgrany na kartę sprzętu ma w plikach pierwszeństwo przed bryłą z rysunków (położenia skrzyń dalej z olinowania).
- **Pliki 3D od Meyer Sound** — „3D AutoCAD” z docs.meyersound.com (`lina_3d.zip` 3,6 MB, `900-lfc_3d.zip` 10,8 MB) to rysunki DWG. Wizualizator czyta DWG tylko jako rzuty 2D (LibreDWG), a model sprzętu przyjmuje w GLB/glTF, OBJ, STL, PLY, 3MF — dlatego modele LINA, 900-LFC, ram i wózka zostały raz przygotowane z tych plików i są w repozytorium (niżej).

## Meyer Sound — modele z plików CAD (u397)

- **Skąd** — pliki „3D AutoCAD” Meyer Sound: `lina_3d.dxf` (rama MG-MINA/LINA z trzema LINA, 179 302 ściany 3DFACE, mm) i `900-lfc_3d.dwg` (bryły ACIS ASM 220 w calach: 900-LFC z górnymi łącznikami, sworzniami i śrubami, rama „900-LFC Grid Assembly” = MG-LEOPARD/900 i wózek „900-LFC Caster” = MCF-900, położone względem siebie jak w złożeniu). Z pliku LINA osobno: górna LINA i rama (bez łączników zwisających do skrzyni — te rysuje olinowanie między sworzniami); z pliku 900-LFC osobno: skrzynia, rama i wózek.
- **Jak** (jednorazowo, poza repozytorium): DWG → DXF (LibreDWG), bryły ACIS rozpisane na trójkąty własnym tesselatorem (płaszczyzny, walce, stożki, torusy, sfery, powierzchnie spline; krawędzie — odcinki, elipsy, krzywe B-spline; tolerancja 1 mm, otwory poniżej 15 mm w ścianach płaskich pominięte), maskownica 900-LFC (blacha perforowana — ok. 58 tys. ścian) zastąpiona płytą z jej obrysu, ściany niewidoczne z zewnątrz usunięte (bufor głębokości z kilkudziesięciu kierunków), siatki uproszczone (zwijanie krawędzi z błędem kwadratowym, granice kolorów zachowane), kolory z palety brył (korpus, maskownica, moduł wzmacniacza, olinowanie, rama, sworznie, koła).
- **Układ** — metry; skrzynia: środek bryły w (0, 0, 0) jak bryły z rysunków (LINA — wyśrodkowana na sworzniach GuideALinks: w pliku przednie 168/88,8 mm, tylne 142,5/61,7 mm od środka, w olinowaniu 167,5/89 i 142/62,6 mm — do 1 mm; 900-LFC — front maskownicy 316 mm przed środkiem, spód 310,5 mm pod nim); rama MG-MINA/LINA — oś łącznika przy końcu ramy (koniec ramy 57 mm dalej jak w olinowaniu, spód 13–14 mm pod osią, w olinowaniu 14,4 mm); rama MG-LEOPARD/900 i wózek MCF-900 — w układzie skrzyni 900-LFC, do której są przypięte (rama 4 mm nad górą górnej skrzyni, koła wózka 158 mm pod spodem dolnej). GLB: glTF (x — w lewo, y — w górę, z — w przód), trójkąty bez indeksów z normalnymi, jeden materiał na kolor.
- **Pliki** (`public/models/meyer/`, kopie w `cad-service/mavinci_cad/data/meyer/` — test `test_meyer_cad_models` pilnuje, żeby były identyczne; aplikacja na Maca kopiuje je przy budowaniu do zasobów `Meyer/`): `LINA.glb` (6991 trójkątów, 495 kB), `MG-MINA-LINA.glb` (2998, 212 kB), `900-LFC.glb` (8064, 570 kB; za tyłem osłona złączy z pliku Meyer; od u399 bez olinowania), `MRK-900.glb` (1394, 100 kB — łączniki GuideALinks i sworznie z tego samego pliku, w układzie skrzyni; od u399), `MG-LEOPARD-900.glb` (4999, 353 kB), `MCF-900.glb` (4999, 353 kB).
- **Gdzie** — CRM: `visualizationMeyerCad.ts` wczytuje model po pierwszym głośniku Meyer w scenie i podmienia bryłę z rysunków (`setMeyerCadMeshes`), edytor rysuje scenę od nowa; Mac: `VisualizationMeyer.swift` czyta GLB z zasobów aplikacji (bez zasobów — bryła z rysunków); wizualizator: `meyer.cad_mesh` (Capture, GLB, USDZ, widoki). Model wgrany na kartę sprzętu nadal ma w plikach pierwszeństwo.

## Grafika na ekranach, linia odniesienia, obszary po kolei i kąty narożników (u398)

- **Grafika na ekranie** — ekran LED, inny sprzęt (np. telewizor) i ścianka (dekoracja-prostopadłościan) mają front na grafikę: „Wgraj grafikę…” w panelu elementu, w menu pod prawym przyciskiem albo plik przeciągnięty z dysku (Findera) prosto na element w widoku. Obraz jest przygotowywany na miejscu (najdłuższy bok do 1920 px, przezroczystość na czarnym tle, PNG) i zapisywany w magazynie wizualizacji (`<id>/grafika/<skrót treści>.png`, ta sama grafika — ten sam plik); w scenie jest `params.image` (ścieżka bez id). Front wypełnia obraz przycięty do jego proporcji (jak „cover”, bez rozciągania): CRM — prostokąt z teksturą w WebGL (`sceneGl.ts`, `itemScreen` w `visualizationSolids.ts`), Mac — płaszczyzna SceneKit 1 cm przed frontem. „Usuń grafikę” zdejmuje ją z elementu (plik zostaje do usunięcia wizualizacji; kopia wizualizacji kopiuje grafiki). Biblioteka grup zapisuje elementy bez grafik.
- **Grafika w plikach** — paczka do wizualizatora ma pliki `grafika/*.png`; `geometry.picture_mesh` układa na froncie mozaikę kolorowych kratek (do 120 na dłuższym boku, 48 kolorów) — ta sama grafika jest w GLB dla klienta, USDZ, widokach i MVR dla Capture. Brak pliku albo uszkodzony plik — ostrzeżenie, element bez grafiki.
- **Linia odniesienia** — panel „Sala”: „Wskaż ścianę” i kliknięcie przy ścianie (do 1,5 m) ustawia linię odniesienia (`reference` w scenie, kierunek tak, by sala była po stronie dodatniej). Na widoku linia jest turkusowa, przedłużona na całą salę; zaznaczony element ma wymiar od linii do swojego najbliższego punktu. Panel elementu: „Najbliższa krawędź [m]” do wpisania (element przesuwa się w poprzek linii — np. głośniki 2 m od ściany przy ekranie, pierwszy rząd 6 m), środek i położenie wzdłuż linii; pod widokiem — odległość kursora od linii. Bez linii odległości liczą się jak dotąd od osi symetrii.
- **Obszary po kolei** — obszary sali działają jak warstwy w kolejności z listy: sala, potem 1., 2., … — dodany dochodzi, odjęty wycina, część wspólna przycina wszystko przed nią. Dzięki temu owal dodany po części wspólnej wychodzi poza nią, a ściany idą po jego łuku (wcześniej część wspólna przycinała także obszary dodane później). Strzałki „Wcześniej” / „Później” zmieniają kolejność; ⇧ przy zmianie rozmiaru za narożnik — kwadrat albo koło.
- **Kąty narożników** — złoty narożnik sali bez rzutu przyciąga się tak, by ściany po obu stronach miały kąty co 15° (0°, 30°, 45°, 90°…), ⇧ — tylko co 45°, ⌥ — bez przyciągania; pod widokiem — przyciągnięte kąty ścian.

## Olinowanie 900-LFC, podłoga sali i podesty sceny (u399)

- **Olinowanie MRK-900** — model 900-LFC z pliku Meyer („with Top Links”) jest rozdzielony na skrzynię z uchwytami (`900-LFC.glb`) i olinowanie (`MRK-900.glb`: sześć łączników GuideALinks wystających nad skrzynię, osie łączników na płytach bocznych, sworznie). W panelu głośnika 900-LFC przełącznik „Olinowanie MRK-900” (`params.rigging`): w stosie na podłodze domyślnie wyłączony (subwoofery w magazynie są bez zestawu MRK-900), podwieszone — zawsze z olinowaniem. Edytor (CRM, Mac) i pliki wizualizatora (część „Olinowanie MRK-900” na każdej skrzyni, bez pozycji magazynu).
- **Podłoga sali** — panel „Sala” → „Podłoga sali”: nieopisana (jasna), drewno (deski 15 × 120 cm przesunięte w rzędach, słoje), płytki 60 × 60 cm z fugą 3 mm, wykładzina, beton / żywica; kolor do wyboru (`floor` w scenie). W edytorze wzór jako obraz powtarzany co 1–4 m (CRM — `floorPattern.ts` i tekstura w WebGL, Mac — `SceneFloorPattern` i materiał SceneKit), deski wzdłuż osi X rzutu. W plikach (GLB, USDZ, widoki) deski i płytki są wzorem kolorów ścian na wierzchu podłogi (te same wymiary, kierunek jak na rzucie), wykładzina i beton — jednym kolorem.
- **Podesty sceny** — scena jest pokazana z podestów jak w magazynie (wymiary z karty podestu, np. 1 × 2 m): każdy podest to rama aluminiowa, sklejka antypoślizgowa w ramie, nogi pod narożnikami i szczelina 4 mm do sąsiada. „Ułożenie podestów” (od u525 lista: dłuższym bokiem prostopadle albo równolegle do tyłu sceny — `deck_turn` dobierany do wymiarów z karty; przy kwadratowych podestach bez wyboru) obraca ułożenie; panel pokazuje liczbę podestów, a gdy szerokość albo głębokość nie składa się z całych podestów — ostrzega (ostatni rząd węższy, „Przelicz” pomija taką scenę).
- **Obicie boków sceny** (`cover`, dawne `skirt` dalej działa): wysłona — tkanina w fałdach co 12 cm; koc (gładki materiał) i HIPS (płyty) — od u401 jednolity gładki panel na całą długość obitego boku (koc 10 mm, HIPS 6 mm), bez łączeń podestów, aż do wierzchu sceny; bez obicia — widać nogi; strony: przód i boki (domyślnie), tylko przód albo dookoła; kolor obicia. To samo w edytorze i w plikach (część „Wysłona / Koc / HIPS sceny”; wysłona z pozycją magazynu `skirt_catalog`, jak dotąd).
- **Wierzch sceny** (u401, `top_cover`: `none` — podesty ze sklejką, `molton` — koc, `hips` — HIPS; kolor `top_color`): koc albo HIPS przykrywa wszystkie blaty jedną płytą 3,5 mm, bez łączeń podestów, w swoim kolorze (niezależnie od obicia boków — np. biały HIPS na wierzchu i czarna wysłona). Przy bokach z kocem / HIPS-em płyta sięga do ich zewnętrznej strony (boki dochodzą do wierzchu płyty), przy wysłonie i bez obicia — do krawędzi podestów. W plikach osobna część „Koc / HIPS na wierzchu sceny".
- **Podłoga ze zdjęcia (u407)** — „Podłoga sali” → „Ze zdjęcia (próbka)” otwiera okno „Próbka podłogi”: zdjęcie podłogi (najlepiej z góry, z kilkoma płytkami albo deskami), zaznaczenie próbki na zdjęciu (przeciągnij — nowe, w środku — przesuń, złoty narożnik — rozmiar, „Kwadrat”), „Obróć o 90°”, szerokość próbki na podłodze w metrach (długość z proporcji zaznaczenia — bez rozciągania) i podgląd 3 × 3, jak próbka się powtórzy. Najlepiej zaznaczyć dokładnie jedną płytkę albo deskę z fugami — wtedy wymiar to wymiar płytki. Próbka (PNG do 1024 px) idzie do magazynu wizualizacji jak grafiki ekranów (`grafika/<skrót>.png`); w scenie `floor`: `kind: photo`, `image`, `tile` (`x` — wymiar wzdłuż osi X rzutu, `y` — w poprzek, 0,05–20 m) i `color` (kolor średni próbki — podłoga na czas wczytywania). Wymiar da się poprawić w polach „Wzdłuż” / „W poprzek” bez wycinania od nowa, „Zmień próbkę…” — nowe zdjęcie. Próbka jest powtarzana na całej podłodze sali prosto patrząc z góry (prawo obrazu wzdłuż osi X, góra obrazu wzdłuż osi Y): CRM — tekstura w WebGL (`sceneGl.ts`, `setFloor(…, upright)`), Mac — materiał SceneKit z próbką (`VisualizationFloorSample.swift`: `FloorSampleSheet`, `FloorSurfacePicker`). Tak samo w linku dla klienta.
- **Nawierzchnia parkietu (u407)** — panel parkietu → „Nawierzchnia parkietu”: bez nawierzchni (strefa na rzucie, jak dotąd), wzór (deski, płytki, wykładzina, beton z kolorem) albo próbka ze zdjęcia — na całym parkiecie, powtarzana wzdłuż parkietu od narożnika na jego początku po prawej stronie (`params.floor_kind`, `floor_color`, `floor_image`, `floor_tile_x`, `floor_tile_y`). Płyta parkietu ma wtedy kolor nawierzchni i jest nieprzezroczysta; zaznaczony parkiet ma wierzch w złotym odcieniu.
- **Podłoga ze zdjęcia w plikach (u407)** — paczka do wizualizatora ma pliki próbek (`grafika/*.png`, jak grafiki ekranów); `venue.floor` i `params.floor` parkietu dostają `image` i `tile`. Wizualizator układa próbkę na podłodze jako mozaikę kolorowych kratek w tym samym miejscu i kierunku co w edytorze (`geometry.floor_sample`, `floor_pattern_mesh`: najwyżej 40 000 kratek na podłodze, 48 na boku próbki, 32 kolory) — GLB dla klienta, USDZ, widoki i MVR dla Capture; nawierzchnia parkietu na płycie 5 mm. Brak pliku próbki — ostrzeżenie i podłoga w kolorze średnim próbki; ten kolor także przy wzorze drobniejszym niż kratka mozaiki (np. 5 cm na dużej sali). Kopia wizualizacji kopiuje próbki razem z grafikami.

## Kratownice, windy i oświetlenie z kart producentów (u400)

Zamiast prostopadłościanów — bryły z kart producentów, te same w edytorze CRM (`visualizationStructures.ts`), na Macu (`VisualizationStructures.swift`) i w plikach wizualizatora (`mavinci_cad/structures.py`; test `test_structures_match_editor` — liczby jak w CRM, zgodność siatek sprawdzona do 1e-7 m).

- **Kratownica** — Alustage System Quadro 290 (karta producenta: bok 290 mm, rury główne 50 × 2 mm, diagonale 20 × 2 mm, złącze stożkowe SZ02.10): każdy segment z karty (np. 0,75 / 1 / 1,5 / 2 m) to 4 rury główne, gniazda złączy na końcach ze sworzniami, poprzeczki 75 mm od końców i diagonale w zygzak ok. 45° (przęsło ≈ rozstaw rur: 2 m — 8 przęseł, 1 m — 4, 0,75 m — 3), sąsiednie ściany spotykają się w tych samych węzłach. Kolor czarny (wersja Black), sworznie stalowe. Element „Kratownica” rysuje tyle segmentów, ile „Odcinków” (od u535 — odcinki różnej długości, sekcja u535).
- **Winda** — Work Pro LW 265 D (karta: 1,8–6,5 m, 220 kg, 5 sekcji, podpory 1,8 × 1,8 m, gniazdo 35 mm): 4 podpory po przekątnych ze stopami śrubowymi i zastrzałami, obudowa podstawy, 5 sekcji masztu wysuwanych po równo, kołnierze sekcji, korba z bębnem z tyłu, płyta i widły na kratownicę 290 na wysokości „Wysokość” (widły 14 cm wyżej). Ramka elementu na rzucie — 1,8 × 1,8 m (było 1,6 m).
- **Oświetlenie** — z wymiarów karty urządzenia: głowa ruchoma (podstawa ze ściętymi narożnikami i wyświetlaczem z przodu, obrotnica, jarzmo, głowica pochylona 45° w przód — u stojącej w górę, u wiszącej w dół) z 7 soczewkami LED, gdy nazwa karty to wash / B-EYE / Bee Eye / K10–K20 (A.LEDA Bee Eyes K10), albo z jedną soczewką (Light4Me Focus 60 Spot); PAR płaski (korpus ze ściętymi narożnikami, 7 diod, pałąk ze stopką i pokrętłami — SHEHDS 7 × 18 W). Wiszące — pod punktem montażu, stojące — na nim. Model 3D wgrany na kartę sprzętu nadal ma pierwszeństwo w plikach wizualizatora.
- **Światło w edytorze CRM** — światło główne i wypełniające, niebo z góry i połysk zależny od kierunku patrzenia (ciemne kratownice, głośniki i urządzenia pokazują kształt); na Macu — dodatkowe światło wypełniające.
- **Biblioteka Capture** — eksport MVR z Capture zapisuje geometrię kratownic (np. DT34/3 2,5 m — 960 trójkątów), ale urządzenia tylko jako zastępcze GDTF bez brył; biblioteki Capture (plik biblioteki, bryły w projektach `.c2p`) nie rozpakowujemy — to zamknięty format i treść licencjonowana przez Capture. Kratownice, windy i urządzenia są więc zbudowane z kart producentów (szczegółowość jak w Capture: segment 2 m — ok. 1100 trójkątów), a w plikach dla Capture (MVR) dalej idą jako „Truss” i urządzenia z typem z biblioteki Capture (Capture podstawia swoje bryły).

## Gotowe modele głośników (u400)

Z plików CAD producentów przesłanych przez użytkownika (DWG → DXF LibreDWG, własny tesselator ACIS jak w u397, ściany niewidoczne usunięte, siatki uproszczone):

| Model | Plik | Wymiary (szer. × wys. × głęb.) | Trójkąty | Rozmiar |
|---|---|---|---|---|
| Meyer Sound ULTRA-X40 | `ULTRA-X40-Compact-Loudspeaker.dwg` — skrzynia (bez uchwytu montażowego z pliku) | 318 × 567 × 358 mm | 333 | 25 kB |
| RCF ART 932-A | `LINE_ART_3D-ART_932-A.dxf` (w pliku „ART912” — ta sama obudowa 12″ serii ART 9) | 370 × 642 × 363 mm | 6998 | 494 kB |

- Pliki: `public/models/meyer/ULTRA-X40.glb`, `public/models/rcf/ART-932-A.glb`; kopie w `cad-service/mavinci_cad/data/` (test `test_library_speaker_models` pilnuje identyczności), Mac kopiuje je przy budowaniu do zasobów `Meyer/` i `RCF/`. Układ skrzyni jak modele Meyer: środek w (0, 0, 0), x — przód.
- Dopasowanie do karty (`libraryModel`): ULTRA-X40 — model Meyer w MAPP 3D „ULTRA-X40…” albo marka Meyer i model ULTRA-X40 (zastępczy „ULTRA-X40 (110 x 50)” innych głośników to pole `proxy` — nie zmienia ich wyglądu); ART 932-A — marka RCF i model ART 932 albo ART 912.
- Edytor CRM wczytuje model po pierwszym takim głośniku w scenie (do tego czasu — prostopadłościan z karty), Mac czyta go z zasobów aplikacji, wizualizator stawia go w Capture, GLB, USDZ i widokach w miejscu każdej skrzyni (wyśrodkowany w wymiarach karty). Gdy ULTRA-X40 będzie w magazynie: karta sprzętu → „Wizualizacja” → model Meyer Sound w MAPP 3D „ULTRA-X40 (110 x 50)” (albo marka i model na karcie).

## Nakrycie stołów (u402)

Zaznaczony stół (okrągły albo prostokątny) ma w panelu sekcję „Nakrycie stołu” — to samo w CRM (`visualizationTableware.ts`), na Macu (`VisualizationTableware.swift`) i w plikach wizualizatora (`mavinci_cad/tableware.py`; testy `test_tableware.py`, siatki zgodne z CRM co do wierzchołka):

- **Obrus** (`cloth`): do ziemi (jak dotąd), ze zwisem 30 cm (pod obrusem widać nogi stołu) albo bez obrusa (drewniany blat na nogach); kolor obrusa (`cloth_color`).
- **Krzesła** (`chair`): bankietowe (tapicerowane siedzisko i oparcie, rama z rurek), chiavari (smukła rama ze szczebelkami, jasna poduszka) albo w pokrowcu do ziemi — z szarfą (pas na oparciu, kokarda i końce) albo bez; kolor krzeseł / pokrowców (`chair_color`) i szarfy (`sash_color`). Krzesła w rzędach (`seating`) mają ten sam wybór rodzaju i koloru.
- **Przy każdym miejscu** to samo nakrycie, przodem do krzesła: talerz płytki albo płytki i głęboki (`plates`), podkładka pod talerz (`charger`: gładka z rantem albo z kulkami na rancie, kolor i średnica), serwetka (`napkin`: złożona na talerzu, stojąca na talerzu, z lewej pod widelcem; kolor), sztućce (`cutlery`: srebrne, złote, czarne — widelec z lewej, nóż i łyżka z prawej, łyżeczka nad talerzem) i kieliszki (`glass_water`, `glass_wine`, `glass_flute` — nad nożem, półprzezroczyste).
- **Sprzęt z magazynu** — lista „Podkładka pod talerz” podpowiada podkładki z magazynu (wyszukiwanie „pod talerz”: np. „Podstawka plastikowa pod talerz — złoty rant” i „— czarne kulki”); wybranie podkładki ustawia wygląd i kolor z nazwy karty oraz średnicę z wymiarów karty (`charger_id`). Kieliszek do szampana z magazynu (wyszukiwanie „szampan”, `flute_id`) wybiera się domyślnie po zaznaczeniu „Do szampana”. Taki sprzęt liczy się w „Sprzęcie z magazynu” wizualizacji (sztuka na miejsce przy stole, ze stanem magazynu); „Inna — tylko w widoku” i pozostała zastawa (talerze, sztućce, serwetki, kieliszki do wina i wody) są tylko w widoku.
- **Szybko**: „Pełne nakrycie” (talerz płytki, serwetka stojąca, srebrne sztućce, kieliszki do wody i wina), „Bez nakrycia”, „Na wszystkie stoły” — ten sam obrus, krzesła i nakrycie na wszystkich stołach w scenie.
- **Zastawa z wymiarów producentów (u403)** — jak kratownice i Meyer Sound, bez atrap: sztućce HENDI Profi Line (HoReCa, stal 18/0: widelec 205 mm o grubości 2,5 mm z czterema zębami podgiętymi do góry, trzonkiem z zaokrąglonym końcem wygiętym w łuk i szyjką; nóż 225 mm z bolsterem, prostym ostrzem przy talerzu i grzbietem opadającym do czubka; łyżka 205 mm i łyżka deserowa 186 mm z wklęsłym czerpakiem o ściance 1,2 mm), porcelana hotelowa Lubiana (talerz płytki Ø 270 mm, wys. 23 mm — stopka, dno, rant; głęboki Ø 225 mm, wys. 46 mm), szkło Krosno (kieliszek do wina Krista 250 ml — wys. 181 mm, Ø 87 mm, czara tulipanowa; szklanka Pure 300 ml — wys. 95 mm, Ø 80 mm), z magazynu: kieliszek do szampana (wys. 215 mm, Ø 65 mm) i podstawki pod talerz Ø 320 mm (złoty rant — wys. 15 mm, czarne kulki — 30 mm, kulki Ø 10 mm). Szkło puste w środku (ścianka, rant), serwetka stojąca jako wachlarz z 14 zakładek, złożona — płat o miękkich brzegach. Sztućce przy podkładce: widelec 2,8 cm, nóż 2,2 cm, łyżka 6 cm od jej brzegu. Liczby i profile — `WARE_MODELS` w `visualizationTableware.ts` (te same w `VisualizationTableware.swift` i `tableware.py`; siatki zgodne co do wierzchołka, test `test_tableware.py` sprawdza wymiary).
- W plikach („Przelicz”) stół (obrus, blat, nogi), krzesło i nakrycie miejsca to osobne bryły z kolorami ścian; krzesła („Krzesło”) i nakrycia („Nakrycie”) stoją przy każdym miejscu jako te same bryły (w GLB — instancje), krzesła 27,5 cm od krawędzi stołu, jak w edytorze. Nakrycie w plikach ma te same wymiary w lżejszej wersji (mniej przekrojów, kulki podstawki jako wałek); w pliku AR (USDZ) stoły są bez nakrycia — przy 200 miejscach plik miałby kilkaset MB. Widoki liczą się szybciej (drobne trójkąty razem, obraz bez zmian). Stara wersja wizualizatora pomija ustawienia nakrycia (obrus do ziemi, proste krzesła).

## Podłoga ze zdjęcia i adresy DMX do testu oświetlenia (u407, u408)

Podłoga ze zdjęcia i nawierzchnia parkietu — opis w sekcji u399 („Podłoga ze zdjęcia”, „Nawierzchnia parkietu”).

- **Adres DMX urządzenia (u408)** — panel urządzenia oświetleniowego → „Adres DMX”: uniwersum (1–256) i adres startowy (1–512); w scenie `params.dmx_universe`, `params.dmx_address` (bez nich — urządzenie bez adresu). Urządzenie zajmuje tyle kanałów, ile ma tryb z karty sprzętu (Wizualizacja → Capture: tryb DMX i liczba kanałów); bez liczby kanałów liczy się 1 kanał i edytor prosi o uzupełnienie karty. Pod polami: zakres kanałów („1.001–1.021”), tryb, nakładanie się na inne urządzenia i wyjście poza kanał 512. „Pierwszy wolny adres” — pierwsze miejsce od 1.001, w które urządzenie wejdzie w całości.
- **Panel „Adresy DMX”** (tryb „Aranżacja”, CRM i Mac): lista wszystkich urządzeń z adresami i problemami (kliknięcie zaznacza urządzenie), użyte uniwersa i kanały. „Adresuj bez adresu” — urządzenia bez adresu (i z adresem nakładającym się na wcześniejsze w scenie albo wychodzącym poza 512) w wolne miejsca; „Adresuj wszystkie od 1.001” — od nowa; „Wyczyść adresy”. Kolejność: typ po typie (w kolejności pierwszego urządzenia typu w scenie), w typie — kolejność sceny; urządzenie nie dzieli się między uniwersa. Wszystko z cofaniem ⌘Z. „Kopiuj listę adresów” — tabela (urządzenie, typ, tryb, kanały, adres, ostatni kanał, adres bezwzględny) do konsoli albo arkusza. Gdy patch zajmuje więcej niż jedno uniwersum — przypomnienie: Capture Solo pokazuje 1 uniwersum (Duet 2, Quartet 4, Symphony bez limitu).
- **W plikach** — `cadScene` daje urządzeniu `params.dmx` (`[uniwersum, adres]`); MVR dla Capture ma przy urządzeniu `Addresses` z adresem bezwzględnym ((uniwersum − 1) × 512 + adres, jak w specyfikacji MVR). Capture importuje z MVR także patch, więc urządzenia przychodzą zaadresowane.
- **Test oświetlenia** — po zapisie sceny plik „Capture (MVR)” w „Pliki i widoki” ma adresy; w Capture po imporcie typy urządzeń wybiera się z biblioteki Capture (dopasowanie warto wpisać w kartę sprzętu). Konsola (albo program na komputerze) wysyła Art-Net albo sACN w sieć komputera z Capture; Capture łączy uniwersa wykryte w sieci z uniwersami projektu (zakładka Universes). Tryb DMX w konsoli i w Capture — taki jak w karcie sprzętu.
- **Kopie** — „Powiel”, ⌘D i odbicie symetryczne dają urządzenia bez adresu (adres ma jedno urządzenie). Grupa zapisana w bibliotece nie ma adresów DMX ani próbek podłogi parkietu (parkiet z próbką — bez nawierzchni), jak bez grafik ekranów.

## Próbka podłogi z upuszczenia, metr kwadratowy i strefy podłogi (u411)

- **Upuszczanie zdjęcia** — okno „Próbka podłogi” (podłoga sali, nawierzchnia parkietu, strefa podłogi) zaczyna się od strefy „Przeciągnij tu zdjęcie podłogi”: zdjęcie upuszcza się z Findera / pulpitu albo wybiera kliknięciem (JPG, PNG, WebP, HEIC). Inne zdjęcie — upuszcza się je na wczytane zdjęcie (podmiana). CRM — `FloorSurface.tsx`, Mac — `VisualizationFloorSample.swift` (`dropDestination`).
- **Kwadrat 1 m²** — po wczytaniu zdjęcia zaznaczenie jest kwadratem, a jego bok na podłodze to 1 m: złoty kwadrat ustawia się na fragmencie zdjęcia, który w rzeczywistości ma 1 × 1 m (np. metr kwadratowy wykładziny, panel parkietu modułowego), a wizualizator powiela go na całym obszarze. Na zaznaczeniu jest napis „1 m²” (przy innym wymiarze — „0,6 × 0,6 m”). Inny wymiar (np. płytka 60 cm) — pole „Bok kwadratu na podłodze [m] (1 — metr kwadratowy)”; bez „Kwadrat” — dowolny prostokąt, szerokość w metrach, długość z proporcji (jak w u407).
- **Strefy podłogi** — tryb „Sala” → „Rysuj obszar” ma czwarte działanie **Podłoga** (obok Dodaj / Odejmij / Część wspólna): prostokąt albo owal z własną nawierzchnią w części sali — np. wykładzina w części sali i parkiet w reszcie, dywan pod stołami albo parkiet modułowy na wykładzinie. Nowa strefa ma wykładzinę / dywan; w panelu obszaru „Nawierzchnia strefy”: wzór (deski, płytki, wykładzina / dywan, beton z kolorem) albo próbka ze zdjęcia (to samo okno — upuszczenie i 1 m²). Strefa nie zmienia kształtu sali ani ścian (obszary sali liczą się bez stref), rysuje się, przesuwa, przyciąga, obraca i wyrównuje jak inne obszary; nachodzące strefy — na wierzchu późniejsza z listy. Strefę rysuje się w obrysie sali — część poza ścianami też byłaby podłogą.
- **Zapis i pliki** — strefa to obszar `scene.shapes` z `op: floor` i `floor` (jak `scene.floor`; sprawdzenie w `checkSceneShapes`, próbki w `grafika/` jak inne próbki). `cadScene` daje wizualizatorowi `venue.floor_zones` (`ring` w układzie sceny, `floor` z kierunkiem wzoru względem widowni); wizualizator robi z każdej strefy płytę 2 mm na podłodze sali („Sala — strefa podłogi N”, kolejna strefa 0,5 mm wyżej, najwyżej 3,5 mm) — w GLB, USDZ, widokach i podglądach, także w linku dla klienta. Podgląd: CRM — `sceneGl.ts` (`setFloorZones`, strefy po podłodze, po kolei, bez zapisu głębi), Mac — `VisualizationCanvasView.swift` (węzły stref po podłodze sali, `renderingOrder`).
- **Nazwa** — rodzaj „Wykładzina” nazywa się teraz „Wykładzina / dywan” (podłoga sali, parkiet, strefy).

## Rzuty i układ sal w lokalizacji (u412)

Sekcja „Rzuty obiektu” na stronie lokalizacji nazywa się teraz **„Rzuty i układ sal”** i ma trzy części (CRM — `LocationPlansSection.tsx`, Mac — `Locations/LocationPlansSection.swift`, serwer — `/bridge/native/v1/location-plans`, migracja `20261212250000_location_room_plans.sql`):

- **Rzuty sal** — karta każdej sali z „Sale i przestrzenie”: rzut sali (DXF, DWG, PDF — przeciągnięty na kartę sali albo „Wgraj rzut sali…”; „Z materiałów sali…” — plik rzutu dodany wcześniej w materiałach sali, bez wgrywania drugi raz). Rzut sali ma zawsze jedną część — **obrys sali**: z pliku (część `CZESCI_SAL` o nazwie sali albo jedyna część), a bez niej na start wnętrze ścian (prostokąt po licach wewnętrznych ścian narysowanych podwójną linią). „Obrys sali” otwiera edytor, w którym obrys poprawia się na liniach rzutu. Sala bez rzutu jest opisana wymiarami („z wymiarów 13,20 × 8,20 m”) — w układzie jest prostokątem. Jedna sala — jeden rzut („Wymień rzut…” zastępuje go razem z plikami).
- **Układy sal** — „Nowy układ sal”: sale lokalizacji (rzut sali z liniami albo prostokąt z wymiarów — długość wzdłuż X) ustawia się obok siebie jak w obiekcie. Przeciągnięcie sali przyciąga ją krawędzią do krawędzi innej sali w odstępie „Grubość ściany między salami” (np. 0,15 m ściany przesuwnej; 0 — obrysy stykają się) albo do jednej linii z nią i wyrównuje narożniki (Alt / Option — bez przyciągania); strzałki — 1 cm (Shift — 10 cm), R — obrót o 90°, pola „Środek X / Y” i „Obrót” — dokładne położenie. **Styki** (krawędzie dwóch sal naprzeciw siebie, odstęp do 0,6 m, wspólna długość od 0,5 m) pojawiają się na rzucie i na liście — domyślnie jako **ściany przesuwne** (pomarańczowa kreska), kliknięcie styku albo pole na liście — ściana stała (szara). „Zapisz układ” — wizualizator składa z układu jeden rzut obiektu z częściami sal i ścianami przesuwnymi (jak rzut od architekta z warstwami `CZESCI_SAL` / `PODZIAL`): w wizualizacji wybiera się układ i sale, które mają być otwarte razem (np. Nautica 1 + 2 + 3), zamknięte ściany przesuwne stają się ścianami. Układ zna swoje sale po identyfikatorach; „Edytuj układ” otwiera go ponownie.
- **Rzuty obiektu** — jak dotąd plik od hotelu albo architekta; **„Podziel na sale”** — edytor, w którym na liniach rzutu rysuje się sale: prostokąt (przeciągnij od narożnika do narożnika) albo wielokąt (klikaj narożniki; zamknij klikając pierwszy punkt, dwuklikiem albo Enterem / Return). Punkty przyciągają się do końców linii rzutu i narożników innych sal (Alt / Option — bez przyciągania), Shift — krawędź pozioma albo pionowa; w trybie „Zaznacz” przesuwa się salę i jej narożniki, dwuklik na krawędzi — nowy narożnik, Alt / Option + klik na narożniku — usunięcie. Nowa sala dostaje nazwę wolnej sali lokalizacji o takich samych wymiarach (do 3%), inaczej pierwszej wolnej — nazwę można zmienić (dopasowanie do sal po nazwie). Styki sal — jak w układzie. Ostrzeżenia: obrys niewypukły (strefa predykcji w MAPP 3D ma być wypukła), nazwa bez sali w lokalizacji.
- **Składanie rzutu** — serwer liczy styki i ściany przesuwne tym samym algorytmem co edytory (`src/lib/CRM/locations/roomLayout.ts`, Mac — `RoomLayoutGeometry.swift`) i wysyła wizualizatorowi paczkę `uklad.json` z rzutami DXF (`POST /v1/uklad`, `cad-service/mavinci_cad/room_layout.py`): rzuty sal obrócone i przesunięte na wspólny rzut, sale z wymiarów jako ściany, ściana przesuwna na środku styku (`PODZIAL_<n>`), a ściany wzdłuż niej (do 5°, w pasie pół odstępu + 15 cm) wycięte — po otwarciu ściany przesuwnej sale są jedną salą. Wynik — DXF w metrach, podgląd, linie i raport jak przy wgraniu rzutu; błąd układu (np. ściana przesuwna, która nie leży między dwiema salami) wraca jako komunikat. Podział rzutu obiektu liczy się zawsze od DXF z pliku (`base_dxf_path`), więc można go poprawiać wiele razy; pliki rzutu mają przy każdej zmianie nowe nazwy (adresy z pamięci podręcznej nie pokażą starego rzutu).
- **Wizualizacja** — w „Nowa wizualizacja” lista rzutów lokalizacji ma rodzaj przed nazwą („Układ sal: …”, „Rzut sali: …”); domyślnie wybrany jest rzut z najwięcej salami eventu, przy remisie najpierw układy sal, potem rzuty obiektu, na końcu rzuty pojedynczych sal.
- **Poprawka u418 (CRM): pusty rzut w „Nowy układ sal” i „Podziel na sale” / „Obrys sali”** — okno edytora jest w `OverlayPortal`, który pokazuje zawartość dopiero w drugim renderze, a pomiar płótna, kółko myszy i fokus ruszały w pierwszym (gdy płótna jeszcze nie było): płótno zostawało 1 × 1 px — ciemna pusta przestrzeń nawet po zaznaczeniu sali, bez powiększania kółkiem i bez skrótów klawiszowych do pierwszego kliknięcia. Teraz zawartość edytora jest osobnym komponentem w portalu (`RoomLayoutEditor.tsx`, `PlanDrawingEditor.tsx`). Mac bez zmian (tam edytor działał).
- **Hotel Omega — rzuty Nautica 1–3 (07.12.2026)** — w CRM rzut ma tylko Concordia (z „Concordia - Matryca.pdf”), Nautica 1–3 są prostokątami z wymiarów, a Nautica 1 ma ścięty narożnik. Z rzutu łączonego `Pobrane/hotel-omega/hotel_omega_nautica_concordia.dxf` (u375) wycięte osobne rzuty `Pobrane/hotel-omega/sale/hotel_omega_nautica_1.dxf`, `_2.dxf`, `_3.dxf` (ściany po obrysie części, dawne ściany przesuwne jako ściany, drzwi z podpisami, część `CZESCI_SAL` o nazwie sali z CRM; obrysy 8,20 × 13,20 m ze ściętym narożnikiem, 9,10 × 13,20 m, 8,30 × 13,20 m — jak wymiary sal w CRM). Do przeciągnięcia na karty sal w „Rzuty sal”; plany hotelu zostają poza repozytorium.

- **Matryce sal z PDF (u420)** — rzut sali albo obiektu wgrany jako matryca od hotelu (PDF z Worda: szare pasy ścian, prostokąty drzwi z podpisem, wymiary „570cm”) czyta wizualizator wprost: wnętrze z obszaru zamkniętego ścianami, legenda stołów i krzeseł pominięta, położenia narożników, drzwi, ścian przesuwnych i podziałów z opisanych wymiarów (a nie z proporcji rysunku), części sal z dużych napisów pod salą, przejścia do innych sal („Ściana przesuwna Concordia”) i drzwi z opisem w raporcie. Bez pytania o skalę. Szczegóły: `cad-service/README.md` → „Matryca sali z PDF”.
- **Łączenie sal z różnych matryc przejściem (u421)** — CRM (`RoomLayoutEditor.tsx`, `roomLayout.ts`, `locationPlans.ts`), Mac (`RoomLayoutSheet.swift`, `RoomLayoutGeometry.swift`, `LocationPlansSection.swift`) i serwer (`lib/native/locationPlans.ts`) liczą to samo:
  - **Jedna matryca kilku sal** (np. „Nautica” z częściami I–III) wgrana do jednej sali daje rzut także pozostałym salom, których nazwy są częściami pliku („Nautica II” = sala „Nautica 2”); na liście sal układu — „z rzutu sali Nautica 1”. Sale z jednego pliku stają w układzie tak jak na matrycy i przesuwają się oraz obracają razem; linie pliku są rysowane raz.
  - **Styk tylko na przejściu** — sala z matrycy z przejściami („Ściana przesuwna Concordia”) styka się z inną salą tylko na odcinku przejścia (ściana obok przejścia zostaje ścianą), a sale z jednego pliku — na swoim podziale.
  - **„Połącz z …”** (panel zaznaczonej sali, przy każdym przejściu do sali z innego pliku; „Dodaj i połącz z …”, gdy drugiej sali nie ma jeszcze w układzie) — druga sala razem ze swoją grupą obraca się (co 90°) i przesuwa tak, że jej przejście staje naprzeciw przejścia tej sali w odstępie „Grubość ściany między salami”. Wzdłuż przejścia: końce przy drzwiach o tym samym opisie u obu sal (np. „taras” — Nautica i Concordia wyrównane od strony tarasu), bez wspólnych drzwi — środki. Przyciski „Jeden koniec / Środek / Drugi koniec” zmieniają wyrównanie ostatniego łączenia, gdy przejścia mają różne długości (Nautica 7,30 m, Concordia 6,00 m), a hotel nie podał, gdzie się pokrywają.
  - Raport rzutu sali niesie z pliku `czesci_pliku`, `sciany_przesuwne_pliku`, `podzialy_odcinki`, `przejscia` i `drzwi` (także po poprawieniu obrysu sali), więc zapisany układ składa się na serwerze z tymi samymi stykami.
  - Hotel Omega: po wgraniu matrycy Nautiki do sali Nautica 1 i matrycy Concordii do Concordii — „Nowy układ sal” → zaznaczyć Nautica 1, 2 i 3 (stają jak na matrycy), kliknąć Nautica 3 → „Dodaj i połącz z Concordia” (przejście do Concordii jest w ścianie Nautiki III): Concordia staje po prawej stronie Nautiki III, styk 6,00 m na przejściu, wyrównany od tarasu.

## Światła w wizualizacji i widok „Gość” (u413)

- **Światła** — przycisk „Światła” nad sceną (CRM, Mac i link dla klienta): sala przygaszona, a urządzenia oświetleniowe świecą — snop w powietrzu, plama światła na podłodze, ścianach i bryłach, świecące soczewki z poświatą. Zmiany widać od razu (kolor, jasność, kąt, pochylenie, przesunięcie urządzenia) — jak tryb na żywo w Capture, tylko bez konsoli. Suwaki: „Sala” — światło ogólne sali (0 — ciemno, świecą tylko urządzenia), „Dym” — jak mocno widać snopy (haze). Ustawienia zapisują się w scenie (`scene.lighting`: `on`, `ambient`, `haze`; domyślne — bez zapisu); link dla klienta otwiera się tak, jak zapisano, a klient może światła przełączyć u siebie (bez zapisu). Bez prawa zmian — przełączanie tylko we własnym widoku.
- **Światło urządzenia** — panel urządzenia oświetleniowego → „Światło” (także dla kilku zaznaczonych urządzeń naraz — zmiana dla wszystkich): „Świeci”, kolor (biel ciepła, biel, biel zimna, bursztyn, czerwony, magenta, różowy, fiolet, niebieski, turkus, zielony albo dowolny z próbnika), jasność (0–100%), kąt świecenia (2–120°, pełny kąt stożka; domyślnie PAR 25°, głowa z jedną soczewką 15°, wash z 7 soczewkami 30°), a dalej głowa ruchoma — pochylenie głowicy (−45…90°: 0° poziomo przed siebie, 90° pionowo w górę; wisząca — w dół) i obrót głowicy (−180…180°, dodatnie w lewo), PAR — pochylenie na pałąku (−90…90°: 0° przodem w górę, 90° przodem do przodu urządzenia). Suwaki działają na żywo, krok cofania ⌘Z — po puszczeniu suwaka. W scenie: `params.light_on` (tylko `false`), `light_color`, `light_level`, `beam`, `aim_tilt`, `aim_pan` — zapisane tylko różne od domyślnych. Bryła urządzenia obraca się razem z głowicą (podstawa i pałąk zostają), także w plikach wizualizatora (`params.aim` — `[pochylenie, obrót]`).
- **Architektura** — PAR-y przy ścianie pochylone do ściany (np. −20°, kąt 40°, magenta) dają podświetlenie ściany od dołu; szersza plama — większy kąt, plama wyżej — mniejsze pochylenie albo urządzenie dalej od ściany. Snop kończy się na podłodze, ścianie albo suficie (najdalej 30 m).
- **Widok „Gość”** — piąty widok obok 3D / 2D / Przód / Bok (CRM, Mac, link dla klienta): oczami człowieka na wysokości 1,65 m, start na osi sceny w stronę widowni, twarzą do sceny („Cała sala” wraca na to miejsce). W/S albo strzałki ↑/↓ — przód i tył, A/D — w bok, ←/→ — obrót, Shift — szybciej; przeciągnięcie myszką — rozglądanie się; kółko (Mac — także dwa palce na gładziku) — krok; dwuklik w podłogę — przejście tam. Klawisze działają po kliknięciu w scenę (w edytorze strzałki w tym widoku chodzą, a nie przesuwają zaznaczonych elementów). Kliknięcie elementu zaznacza go jak w 3D, przeciągnięcie zaznaczonego przesuwa go po podłodze.
- **Jak to jest rysowane** — CRM (`sceneGl.ts`): światła w shaderach (stożek z miękką krawędzią, spadek z kwadratem odległości, natężenie rośnie, gdy kąt węższy; do 256 urządzeń), w trybie świateł ściany nieprzezroczyste i oświetlone od środka sali, a ściana między kamerą a salą wycięta; snop — stożek ścięty od soczewki rysowany addytywnie (jaśniej w osi i przy urządzeniu), poświata — kwadrat zwrócony do kamery. Mac (`VisualizationCanvasView.swift`, SceneKit): reflektory oświetlają bryły (do 32 urządzeń, SceneKit liczy najwyżej 8 świateł na bryłę), plamy na podłodze i ścianach są rysowane (elipsa przecięcia stożka z podłogą albo ścianą, ta sama jasność co w CRM), snop — trzy stożki jeden w drugim, poświata — obraz zwrócony do kamery; ściany w trybie świateł jednostronne, przodem do środka sali. Wspólne reguły: `visualizationLights.ts` / `VisualizationLights.swift`, geometria głowicy — `visualizationStructures.ts`, `VisualizationStructures.swift`, `structures.py`.

## Lampy retro i belki LED (u414)

- **Karta sprzętu → „Wizualizacja”** (CRM i Mac; telefon pokazuje): bryła urządzenia oświetleniowego to także „Lampa retro” (okrągłe komórki z odbłyśnikami i żarówkami, np. Portman) i „Belka LED” (listwa z sekcjami diod w rzędzie). Nowe pola: liczba komórek / sekcji / diod (lampa retro, belka LED i PAR, 1–64 — ile widać z przodu na karcie producenta; puste — z bryły), układ komórek lampy retro („W plastrze” — rzędy przesunięte jak w Portman P1, 2 + 3 + 2; „W jednym rzędzie” — jak w P2, wzdłuż dłuższego boku; puste — z wymiarów: prawie kwadrat, do 1,6 : 1 — w plastrze, wydłużona — w rzędzie) i kąt świecenia z karty producenta (2–120°; domyślny kąt urządzenia w „Światłach”, w scenie można go zmienić). Tabela: `equipment_visual_profiles.fixture_cells`, `fixture_layout`, `beam_deg`; we wpisie katalogu sceny — `light` (`cells`, `layout`, `beam`).
- **Wpisy z migracji** `20261212260000_equipment_visual_fixture_light.sql` (tylko sprzęt bez wpisu, z opisem w historii karty): Portman P1 EVO (7 komórek w plastrze, 94°), Portman P2 EVO (6 komórek w jednym rzędzie, 94° — jak EVO Element), chińczyk 6 × 50 W retro (6 komórek w rzędzie), belki LED Light4Me Basic (8 sekcji, 30°) i Mega (8 sekcji), Pixel Bar 18 (18 sekcji), PAR 18 × 18 (18 diod) — wszystkie stojące. Kąt wpisany tylko tam, gdzie podaje go producent albo sklep; typ z biblioteki Capture — do wskazania na karcie.
- **Lampa retro** — bryła z wymiarów karty: komórki stykające się obudowami (w plastrze jak kwiat albo w jednym rzędzie), w każdej odbłyśnik w kolorze młotkowanego chromu, żarówka i ciemny pierścień frontu; przód w stronę frontu urządzenia. Pochylenie −90…90° (0° — przodem przed siebie, dodatnie — front w górę; wisząca — w dół), bez obrotu. Domyślnie świeci barwą „Żarówka” (#ffa046 — nowa pierwsza próbka kolorów), kąt bez danych z karty — 60°. Przy włączonych światłach świeci żarówka (pełną jasnością) i odbłyśnik (połową) — jak Portman w ciemnej sali.
- **Belka LED** — korpus z karty na nóżkach 3 cm, na wierzchu sekcje diod, wsporniki na końcach; pochylenie −90…90° (0° — wierzchem w górę, dodatnie — w przód), kąt bez danych z karty — 30°. Świeci z kilku odcinków wzdłuż belki (co ok. 35 cm, najwyżej 4), więc belka przy ścianie, pochylona w stronę ściany, daje równe podświetlenie ściany (wall wash) — np. w magencie do dekoracji architektonicznej.
- **PAR z liczbą diod** — przy liczbie innej niż 7 diody w siatce heksagonalnej w obrysie przodu (19, 37… — pełne pierścienie ze środkową diodą, inne liczby — od pierwszego pierścienia).
- **Jak to jest liczone** — te same wzory w `visualizationStructures.ts` (CRM), `VisualizationStructures.swift` (Mac) i `structures.py` (pliki wizualizatora: `params.cells` i `params.layout` elementu, a bez nich `light` z katalogu); plaster — `hexPoints` / `hex_points` (punkty siatki najbliżej środka, po odległości i kącie). Test `test_retro_and_bar_fixtures`.

## Statywy Gravity (u416)

- **Gdzie** (CRM i Mac): urządzenie oświetleniowe → „Mocowanie” → „Na statywie Gravity”; głośnik → „Ustawienie” → „Na statywie”. Statyw stoi pod elementem od podłogi do jego wysokości Z (wysokość statywu = Z). Przy przełączeniu na statyw wysokość spoza zakresu statywów zmienia się na 1,8 m. Pod polem — opis statywu i ostrzeżenie, gdy tej wysokości nie ustawi żaden statyw Gravity (poniżej 0,84 m, powyżej 2,42 m i między 1,42 a 1,45 m — luka między sztycami).
- **Bryła z dokumentów Adam Hall** (karty, instrukcje, listy części — `Pobrane/Mavinci-pliki-producentow/Gravity`). Podstawa WB 431 B: płyta stalowa 563 × 563 mm, z nóżkami 15 mm, 13,8 kg (blacha 6 mm — z masy), nóżki z filcem w narożnikach, trzy gniazda M20 (na środku, 210 mm w bok i jeszcze 200 mm w tył — ze zdjęcia płyty z góry w instrukcji), dwa uchwyty: wycięcia 168 × 48 mm 35 mm od krawędzi z gumową nakładką na mostku. Sztyca według wysokości: do 1,415 m SP 2332 B (820–1400 mm nad płytą, nakrętka M20, zacisk z zawleczką), wyżej TLS P 431 (1430–2400 mm, tuleja stabilizująca przy płycie, zacisk z dźwignią LockPin). Rura wysuwana 35 mm — z karty; rura dolna 40 mm (TLS) i 38 mm (SP) — z proporcji zdjęć producenta (rura 35 mm jako miara), nie z karty.
- **Pliki wizualizatora** — statyw jest osobną bryłą „Statyw Gravity WB 431 B + TLS P 431” / „… + SP 2332 B” w GLB, widokach, USDZ i MVR (w MVR — SceneObject z geometrią). Capture wczytuje go jako geometrię (MVR nie przenosi materiałów); urządzenie nad statywem zostaje osobnym obiektem z typem z biblioteki Capture.
- **Bez modelu** — statyw mikrofonowy MS 2322 B i drążek SAT 36 B (dokumenty pobrane, w wizualizacji nieużywane).
- **Jak to jest liczone** — te same wzory w `visualizationStructures.ts` (`GRAVITY`, `standMeshes`), `VisualizationStructures.swift` (`Gravity`, `stand(top:)`) i `structures.py` (`GRAVITY`, `stand_parts`); w CRM i na Macu statyw należy do zaznaczenia elementu (części `attached`). Test `test_gravity_stand`.

## RCF SUB 8004-AS i telewizor Sony FW-85BZ40L (u417)

- **RCF SUB 8004-AS** — z pliku „LINE ART 3D” RCF (DXF R2000, jedna bryła ACIS w zapisie tekstowym SAT 400, mm; plik i karta w `Pobrane/Mavinci-pliki-producentow/RCF`). Skrzynia 557,5 × 700 × 700 mm jak na rysunku 2D RCF; nóżki 15 mm na spodzie i na prawym boku (do kładzenia na boku) — z nóżkami 572,5 × 715 × 700 mm (rysunek 2D podaje nóżki 8,5 mm; model jest z pliku 3D). Przód — maskownica z logo u dołu, tył — moduł wzmacniacza, po bokach uchwyty, na górze i na lewym boku gniazdo M20. Kolory: korpus, maskownica, nóżki. Dopasowanie karty: marka RCF i model SUB 8004.
- **Sony FW-85BZ40L** — z pliku FBX Sony (`85BZ40L.fbx`, model nazwany „FW85BZ30L” — ta sama obudowa; wymiary jak w karcie Sony dla FW-85BZ40L: 1899 × 1089 × 71 mm). Sam telewizor, bez nóżek Sony (u nas stoi na stojaku albo wisi): 1898,6 × 1088,6 × 71,7 mm. Element „Inny sprzęt” z kartą Sony 85BZ40L (albo 85BZ30L) stoi dołem na wysokości elementu, ramka zaznaczania z wymiarów modelu (wymiary na karcie w magazynie mogą być z kartonu). Grafika (`params.image`) leży na szybie w ramce — 1882,6 × 1063 mm, 2,1 mm za czołem ramki — a nie na całym przodzie (CRM `itemScreen`, Mac `SceneGeometry.screen`, wizualizator `_picture_front`).
- **Osadzenie gotowych modeli** (wszystkie, od u417): model stoi dołem na spodzie miejsca skrzyni z karty (nóżki SUB 8004-AS na podłodze, nie 7,5 mm pod nią), podwieszony — wierzchem pod punktem zawieszenia; kolejne skrzynie stosu co wysokość z karty. Dla ART 932-A nic się nie zmienia (wysokość modelu = karty).
- **Jak to powstało** — bryła ACIS z SAT 400 (bez parametrów na krawędziach — łuki od wierzchołka do wierzchołka w kierunku krzywej, krzywe B-spline z najbliższych punktów) i FBX 7.5 przeczytane własnymi czytnikami, widoczne ściany, uproszczenie (SUB ok. 6 tys., telewizor ok. 10 tys. trójkątów), obrys modelu dokładnie jak w pliku. GLB w `public/models/rcf/`, `public/models/sony/`, kopie w `cad-service/mavinci_cad/data/` i w zasobach aplikacji na Maca (`build-app.sh`). Test `test_library_sub_and_tv`.
- **Karta SUB 8004-AS** — żeby subwoofer był w wizualizacji głośnikiem, na karcie trzeba ustawić „Wizualizacja” → „Głośnik” (z modelem zastępczym w MAPP 3D); bez wpisu można go postawić jako „Inny sprzęt” (wtedy bez modelu RCF).

## Wideo i jasność ekranów (u422)

- **Jasność ekranu** — ekran LED i inny sprzęt z ekranem (telewizor, monitor) → panel elementu → „Jasność ekranu” (0–100%, suwak na żywo, krok cofania po puszczeniu). Obraz albo wideo na froncie ciemnieje jak ekran przy tej jasności: kolor × (jasność)^(1/2,2) — obraz jest w sRGB, więc 50% to 0,73 koloru, 20% — 0,48, 0% — czarny ekran (`screenGain` w CRM, `SceneGraphics.gain` na Macu, `screen_gain` w plikach wizualizatora — mozaika grafiki w GLB, USDZ, widokach i MVR). W scenie `params.screen_level` (100% — bez zapisu). Ścianki i roll-upy (wydruk) jasności nie mają.
- **Wideo MP4** — „Wgraj wideo MP4…” w panelu, w menu pod prawym przyciskiem albo plik wideo przeciągnięty na ekran LED albo telewizor (CRM, Mac). Wideo gra na froncie w pętli, bez dźwięku, przycięte do proporcji frontu jak grafika — w edytorze, w linku dla klienta i na Macu. Klatka z wideo (sekunda filmu, krótszy — jego trzecia część) staje się grafiką ekranu (`params.image`): podgląd w panelu, obraz do czasu wczytania wideo i grafika w plikach wizualizatora (GLB, Capture — tam wideo nie ma). W scenie `params.video` — `wideo/<skrót treści>.mp4` w magazynie wizualizacji (koszyk `visualizations`, do 200 MB, migracja `20261212270000_visualization_video.sql`). Plik idzie prosto do magazynu podpisanym adresem (serwer: `op=video_upload` — uprawnienia, rozmiar, ten sam plik drugi raz bez wysyłania; `op=video_done` — plik jest i zaczyna się nagłówkiem MP4, inaczej usunięty). Nowa grafika zastępuje wideo, „Usuń” zdejmuje oba. Najlepiej MP4 z H.264 (odtwarza każda przeglądarka i Mac).
- **Powiel na telewizory** — panel ekranu LED z grafiką albo wideo: ta sama grafika albo wideo i jasność na wszystkich telewizorach i monitorach w scenie (inny sprzęt, którego karta ma w nazwie „telewizor”, „TV”, „monitor”, „ekran”, „display” albo przekątną w calach — np. Sony 85″), jednym krokiem cofania. Telewizorowi spoza tej listy wideo daje się osobno.
- **Pliki** — przy powielaniu wizualizacji wideo kopiuje się razem z grafikami; grupa w bibliotece nie zabiera wideo (jak grafik); przeliczenie w wizualizatorze nie usuwa folderu `wideo/`. Adresy wideo są ważne 12 godzin (grafik — godzinę).
- **Jak to jest rysowane** — CRM (`sceneGl.ts`): `<video>` bez dźwięku w pętli, klatka do tekstury przy każdej nowej klatce (`requestVideoFrameCallback`, bez niego — co klatkę ekranu), widok rysowany od nowa, gdy gra wideo; jedno wideo na kilku ekranach — jeden odtwarzacz. Mac (`VisualizationCanvasView.swift`): odtwarzacz `AVQueuePlayer` z `AVPlayerLooper` jako obraz frontu (wycinek z proporcji klatki), widok rysowany na bieżąco, dopóki gra wideo; klatka — `AVAssetImageGenerator` (`VisualizationGraphics.swift`).

## Gobo w głowach spot / beam (u423)

- **Gdzie** — panel urządzenia → „Światło” → „Gobo” (CRM i Mac; także dla kilku zaznaczonych głów naraz). Gobo mają głowy ruchome z jedną soczewką (spot / beam, np. Light4Me Spot Focus 60); wash (wiele soczewek, np. Bee Eyes K10), PAR, lampy retro i belki LED — nie.
- **Wybór** — „Bez gobo”, gotowe wzory (Kropki, Gwiazda, Pierścienie, Paski, Kwiat, Trójkąty, Rozbicie (liście) — wzory poglądowe, nie tarcze konkretnego urządzenia) albo „Własne…”: obraz tarczy urządzenia albo logo klienta (do 512 px, w magazynie wizualizacji jak grafiki na ekranach). Jasne miejsca obrazu przepuszczają światło, ciemne zatrzymują; „Negatyw” odwraca (logo czarne na białym tle → jasne logo). „Obrót gobo” −180…180° (dodatni — w lewo).
- **Na widoku** (włączone „Światła”; CRM, Mac, link dla klienta) — tarcza rzutowana w stożku światła na podłogę, ściany i bryły: obraz czytelny od strony urządzenia (nie w lustrze), wypełnia kąt świecenia (brzeg tarczy = połowa kąta). Snop w dymie słabszy o część tarczy, która zatrzymuje światło. W CRM tarcze są warstwami tekstury (najwyżej 16 różnych w scenie naraz — kolejne bez gobo), na Macu plama na podłodze i ścianie liczona tak samo jak w CRM, a na bryłach tarczę rzutuje SceneKit (`SCNLight.gobo`).
- **W scenie** — `params.gobo` (wzór albo `grafika/…png`), `gobo_angle` (bez zapisu przy 0), `gobo_invert` (tylko `true`); grupa w bibliotece bez własnego gobo (plik jednej wizualizacji), wzory zostają. Pliki wizualizatora (GLB, Capture) — bez gobo (Capture ma gobo w bibliotece urządzeń).
- **Jak to jest liczone** — `visualizationLights.ts` („Gobo”: wzory, `goboFrame` — osie tarczy w snopie), `goboImage.ts` (obraz tarczy), `sceneGl.ts` (warstwa i osie tarczy w teksturze świateł); Mac — `SceneGobos` w `VisualizationLights.swift`, plama — `goboPool` w `VisualizationCanvasView.swift`.

## Projektor gobo (u424)

- **Karta sprzętu** → „Wizualizacja” → „Urządzenie oświetleniowe” → bryła „Projektor gobo” (CRM, Mac; telefon pokazuje) — np. „Gobo projektor ADJ IKON” (na karcie trzeba ustawić bryłę i wymiary; kąt z karty producenta w „Kąt świecenia” — Ikon LED ma obiektywy 25, 32 i 43°, bez wpisu 25°). Migracja `20261212280000_equipment_visual_gobo_projector.sql` (nowa wartość `fixture_type`).
- **Bryła poglądowa z wymiarów karty** — korpus, z przodu tuba obiektywu (30% długości) z soczewką, pałąk jak PAR (płaskowniki, pokrętła na 0,55 wysokości, stopka). Pochylenie −90…90°: 0° — obiektywem poziomo w przód, dodatnie — w górę (wiszący — w dół). Te same wzory w `visualizationStructures.ts` (`projectorMesh`), `VisualizationStructures.swift` (`projector`) i `structures.py` (`_projector`, pliki wizualizatora); test `test_gobo_projector`.
- **Gobo** — jak w głowach spot / beam (u423): wzór albo własny obraz (logo), obrót, negatyw; snop i plama na podłodze i ścianach z tarczą.

## Paleta „Dodaj” z całym magazynem i szybkie łączenie (u425)

- **Szukanie w całym magazynie** (CRM, Mac) — pole „Szukaj w palecie i w całym magazynie…”: od 2 znaków, oprócz pozycji palety (sprzęt z wpisem „Wizualizacja”) grupa „Z magazynu”: sprzęt bez wpisu „Wizualizacja”, który ma wymiary na karcie — staje jako prostopadłościan z wymiarów (inny sprzęt), jak „Inny sprzęt z magazynu…”. Paleta pokazywała dotąd tylko sprzęt z wpisem „Wizualizacja” (ok. 30 pozycji) — reszta magazynu nie była widoczna; żeby sprzęt miał właściwą bryłę (np. urządzenie oświetleniowe, głośnik), trzeba mu dać wpis „Wizualizacja” na karcie.
- **Statyw Gravity w palecie** — „Konstrukcje” → „Statyw Gravity (pod zaznaczone urządzenie albo głośnik)”: zaznaczone urządzenia oświetleniowe i głośniki stają na statywie Gravity (jak „Mocowanie: Na statywie Gravity” / „Ustawienie: Na statywie”, u416; wysokość spoza zakresu statywu — 1,8 m). Statyw i podstawa nie są osobnymi elementami: rysują się pod urządzeniem z jego wysokości (dobór sztycy i podstawa WB 431 B), więc lampa i statyw zawsze przesuwają się razem.
- **Szybkie łączenie** (CRM, Mac; od u429) — ikona powiązania pojawia się obok kursora tylko wtedy, gdy zaznaczone są dokładnie dwa elementy albo dwie grupy, których obrysy na rzucie leżą najwyżej 20 cm od siebie (albo jeden na drugim — np. lampa przy rampie z kratownic, wazon na stole), a kursor jest nad jednym z nich; kliknięcie łączy oba (z grupami, do których należą) w nową grupę i ją zaznacza — przesuwają się razem, „Rozgrupuj” w panelu zaznaczenia. Trzy zaznaczone rzeczy, większy odstęp albo element sali (słup, drzwi, okno) — bez ikony. `linkPair` / `shapeGap` w `visualizationGroups.ts`, na Macu — `linkPair` / `quickLink` w `VisualizationsStore.swift`.
- **Kopia przeciąganiem z Option / Alt** (CRM, Mac; u428, jak w Illustratorze) — Option przy chwyceniu elementu i przeciągnięcie przesuwa kopię, a oryginał zostaje (także niezaznaczony element — zaznacza się jego cała grupa; zaznaczenie albo grupa — kopiuje się całe). Samo kliknięcie z Option, bez ruchu, nie kopiuje. W kopii przyciąganie i krok 5 cm działają jak zwykle; Option wciśnięty dopiero w trakcie zwykłego przeciągania wyłącza przyciąganie jak dotąd. Jeden krok cofania (kopia i przesunięcie), kopia urządzenia bez adresu DMX. `duplicateInPlace` w `visualizationGroups.ts` / `SceneGroups`, `dragCopy` w edytorze CRM i `VisualizationsStore.swift`.

## Wieża z kratownicy i kotwiczenie przy łączeniu (u430)

- **Wieża** (CRM, Mac, wizualizator) — „Dodaj” → „Konstrukcje” → „Kratownica” → „Wieża z kratownicy (stojąca)” albo w panelu kratownicy „Ustawienie: Stojąca — wieża na podstawie”. Odcinki Quadro 290 z magazynu od dołu (dłuższe niżej): 2 / 1,5 / 1 / 0,75 m, każdej długości 0–6 szt., razem do 10 m; przy każdej długości — sztuki w magazynie (na pomarańczowo, gdy w wieży jest więcej). Wysokość wieży = podstawa + odcinki + płyta na górze; „Wysokość podstawy” — spód podstawy (podłoga albo scena: wieża dodana na scenie staje na podestach). Obrys na rzucie — kwadrat podstawy.
- **Podstawa przy podłodze** — aluminiowa Quadro 60 × 60 cm (domyślna; karta bez wymiarów — blacha 5 mm jak Alustage W.PDS98.00), stalowa 60 × 60 (5 mm z karty), ciężka stalowa 60 × 60 (10 mm z karty), stalowa 80 × 80 (5 mm z karty) albo bez podstawy. Karta podstawy z magazynu liczy się do listy sprzętu; gdy jej brak — ostrzeżenie w panelu i „Policz z magazynu”.
- **Płyta 31 × 31 cm na górze** (typowa płyta Quadro 290, grubość przyjęta 8 mm) — pod lampę stojącą na wieży. Takiej karty nie ma w magazynie, więc nie liczy się do listy sprzętu (panel to mówi).
- **Lista sprzętu** — każda długość odcinka i podstawa osobno, z kart znalezionych w magazynie (szukanie „Quadro”, także karty bez wymiarów — `op=equipment&all=1`); odcinek bez karty trafia do wizualizatora jako „Kratownica Quadro 290” tej długości.
- **Kotwiczenie przy szybkim łączeniu** (CRM, Mac) — kliknięcie ikony powiązania przy wieży albo kratownicy dodatkowo ustawia drugi element: lampa stojąca, dekoracja albo inny sprzęt staje na środku wierzchu wieży; urządzenie wiszące (i głośnik podwieszony) zawisa pod kratownicą poziomą na bliższej dolnej rurze, w obrębie odcinków (telewizor „Na kratownicy” — na uchwycie, ekranem od kratownicy, u578); urządzenie stojące — na kratownicy poziomej. Przesuwa się element razem ze swoją grupą, komunikat mówi gdzie (np. „na wierzchu wieży (2,01 m)”). Urządzenia na statywie Gravity zostają na miejscu.
- **Upuszczanie na wieżę** — dekoracje, kompozycje i inny sprzęt upuszczone na wierzch wieży stają na nim (jak na stole).
- **Kod** — `TRUSS_SEGMENTS`, `TRUSS_PLATES`, `trussTowerMeshes` w `visualizationStructures.ts`; `trussTower`, `trussTowerWarehouse`, `trussTowerParts`, `linkAnchor` w `visualizationScene.ts`; `TrussPanel` w `VisualizationEditor.tsx`. Mac — `SceneTower` (`VisualizationModels.swift`), `SceneStructures.trussTower`, `trussTools` w `VisualizationEditorView.swift`, `loadTowerParts` i kotwiczenie w `quickLink` (`VisualizationsStore.swift`). Wizualizator — `truss_parts(..., upright=True)`, `plate_parts`, `tower_height` w `structures.py`, wieża w `geometry.py` (test `test_truss_tower`).

## Lista „W scenie” i obracanie widoku nad elementami (u431)

- **Lista „W scenie”** (CRM, Mac) — w lewej kolumnie nad paletą „Dodaj”: elementy już dodane, w tych samych działach co paleta (Scena i parkiet, Konstrukcje, Oświetlenie…), z liczbą w każdym dziale; w trybie „Sala” — słupy, okna i drzwi. Kliknięcie zaznacza jak na scenie (całą najwyższą grupę; ikona ogniwa — element w grupie), Cmd / Ctrl / Shift — dodaje albo odejmuje, dwuklik albo celownik przy wierszu — sam element i kadr na nim (3D — bez zmiany kierunku patrzenia, rzuty — przybliżenie, „Gość” — obrót w jego stronę). Zaznaczenie na scenie podświetla wiersz i przewija listę. Listę i działy można zwinąć.
- **Obracanie widoku nad elementami** (CRM, Mac) — przeciągnięcie zaczęte na niezaznaczonym elemencie (parkiet, scena, stół, lampa) obraca widok jak tło (w rzutach — przesuwa), a samo kliknięcie go zaznacza; przesuwa się tylko zaznaczony element. Kliknięcie z drżeniem ręki do 3 px to nadal kliknięcie (zaznacza albo odznacza).
- **Poprawka trafień** (CRM) — płaskie części brył (przód lampy retro z diodami, u414) miały grubość 0 i każdy promień „trafiał” je jako NaN: kliknięcie gdziekolwiek (np. w parkiet) zaznaczało lampę, a przeciągnięcie przesuwało ją zamiast obracać widok. `raySolid` liczy takie części jako 2 mm i odrzuca trafienia, które nie są liczbą. Mac korzysta z trafień SceneKit — tego błędu nie miał.

## Znak wodny czcionką marki, dymki z opóźnieniem (u432)

- **Znak wodny w linku dla klienta** (`/wizualizacja/<token>` — scena 3D na żywo i obrazy z wizualizatora) — gęstszy i delikatniejszy: adres strony co 280 px w rzędach co 80 px, co drugi rząd przesunięty o pół kroku (ok. 3 razy więcej napisów niż w u427), logo na środku 12% krycia; od u433 bez ukośnych linii, adres wielkimi literami („WWW.MAVINCI.PL”); od u435 napis i logo z 8% krycia. Napis czcionką nagłówków z księgi znaku (MBF Atom): nad sceną na żywo — tekstem strony z czcionką marki wczytaną przez link (`--heading`), na obrazach — plik czcionki dołączany do paczki wizualizatora (`znak/font.ttf|otf`, tylko TTF / OTF z magazynu Supabase projektu; bez niej — DejaVu Sans). Obrazy dla klienta zmienią się po najbliższym „Przelicz”.
- **Dymki przycisków w edytorze** (CRM) — pokazują się po sekundzie od najechania, kliknięcie przycisku zamyka dymek (i fokus po kliknięciu go nie otwiera — z klawiatury tak), a przyciski nad sceną mają dymki nad sobą: dymek „Światła” nie zasłania już suwaków „Sala” i „Dym”. Wspólny dymek CRM (`components/UI/Tooltip`) dostał opcje `openDelayMs` i `quietOnClick`, domyślnie bez zmian w innych miejscach.
- **Mac** — przywrócone „Statyw Gravity” w palecie (`standSelected` zniknęło przy u428 — błąd budowania aplikacji).

## Link dla klienta — pierwszy ekran bez przewijania (u434)

- **Układ** (`/wizualizacja/<token>`, `SharedVisualizationView.tsx`, `SharedSceneViewer.tsx`) — nagłówek i scena 3D zajmują dokładnie wysokość okna: logo z lewej, nazwa i „N stołów · M miejsc” na środku, „Wizualizacja” z prawej, pod spodem scena na całą resztę wysokości, a warstwy (Scena i parkiet, Ekrany…) w kolumnie po prawej stronie sceny (na telefonie — przewijany rząd pod sceną). Obracanie, przybliżanie i warstwy działają bez przewijania strony.
- **Niżej** — obracany podgląd, „Zobacz u siebie” (AR), widoki z wizualizatora i stopka z kontaktem; gdy przeliczenia nie ma (brak obrazów), stopka mieści się na pierwszym ekranie i strony nie da się przewinąć.

## Obracanie widoku wokół wskazanego miejsca (u436)

- **3D** (CRM, Mac, link dla klienta) — przeciągnięcie lewym albo prawym przyciskiem obraca widok wokół miejsca wskazanego przy naciśnięciu (element pod kursorem albo podłoga), a nie wokół środka widoku: wskazany punkt zostaje w tym samym miejscu ekranu. Patrząc ponad podłogę albo daleko za salę (przy horyzoncie) — obrót wokół środka widoku jak dawniej. Prawy przycisk niczego nie zaznacza (kliknięcie bez przeciągania — menu), w podglądzie dla klienta nic się nie zaznacza.
- **Przesuwanie** — Shift + przeciągnięcie (w CRM także środkowy przycisk); w rzutach (2D, przód, bok) przeciągnięcie przesuwa widok jak dotąd.
- Kod — `orbitAround` i `pivotAt` w `VisualizationCanvas.tsx`, na Macu w `VisualizationCanvasView.swift` (cel kamery obraca się razem z kamerą wokół punktu).

## Skrzynie w stosie — przodem / tyłem, opóźnienie i polaryzacja (u437)

- **Stos zamiast stawiania skrzyń jedna na drugiej** — głośnik w scenie ma pole „Skrzynie” (liczba skrzyń w stosie albo w podwieszeniu, jak dotąd): 3 × 900-LFC to jeden element, a nie trzy skopiowane i ułożone ręcznie. Pod olinowaniem (CRM — panel głośnika, Mac — inspektor) jest nowa sekcja „Skrzynie w stosie — od góry”: rysunek stosu z boku (przód w prawo, skrzynia tyłem na pomarańczowo ze strzałką w lewo) i wiersz na skrzynię — numer, „Przodem / Tyłem”, opóźnienie w ms (0–1000, co 0,01 ms) i polaryzacja +/−.
- **Kliknięcie skrzyni w widoku** — lewy przycisk zaznacza głośnik i wskazuje wiersz klikniętej skrzyni (przewija do niego i podświetla); prawy przycisk otwiera menu z nagłówkiem „Skrzynia k z n (od góry)” i pozycjami „Obróć tyłem / przodem” oraz „Odwróć polaryzację (−) / Polaryzacja normalna (+)” — bez szukania wiersza. Skrzynię wskazuje punkt kliknięcia (najbliższa skrzynia w układzie głośnika).
- **900-LFC według Meyer Sound** (instrukcja „QuickFly Rigging”, docs.meyersound.com) — na podłożu najwyżej 3 skrzynie w stosie (wyżej ostrzeżenie: grozi przewróceniem; na wózku MCF-900 dalej najwyżej 2); kardioida — trzy skrzynie, jedna tyłem; skrzynia tyłem ma odwróconą polaryzację i +3,8 ms. Obrócenie 900-LFC tyłem bez własnych ustawień od razu wpisuje −/3,8 ms, a powrót przodem z dokładnie tymi wartościami je zeruje (własne wartości zostają). Proporcję skrzyń przodem i tyłem trzeba sprawdzić w MAPP 3D.
- **Bryły** — skrzynia tyłem jest obrócona o 180° wokół środka korpusu (pochylenie z przeciwnym znakiem), razem z olinowaniem MRK-900; tak samo w edytorze (CRM, Mac), w linku dla klienta i w plikach wizualizatora (GLB, USDZ, widoki, MVR). Grona (LINA z ramą MG-MINA albo karta z ramą do gron w MAPP 3D, od dwóch skrzyń, bez „Skrzynie osobno”) nie mają tej sekcji — w gronie wszystkie skrzynie są przodem.
- **Parametry sceny** (`params` elementu `speaker`): `rear` i `invert` — „0 1 0” (1 — tyłem / polaryzacja odwrócona), `delays` — „0 3.8 0” (ms), po jednej wartości na skrzynię od góry; wartości domyślne (wszystkie przodem, 0 ms, +) nie są zapisywane, więc stare sceny się nie zmieniają. Sprawdzenie sceny odrzuca złą liczbę wartości i opóźnienie spoza 0–1000 ms. Do wizualizatora idą jako listy `rear`, `delays`, `invert`.
- **MAPP 3D** — stos przodem z tymi samymi ustawieniami zostaje systemem Groundstacked. Gdy któraś skrzynia stoi tyłem albo ma inne opóźnienie / polaryzację, każda skrzynia idzie jako osobny Individual Loudspeaker (tyłem — obrót o 180°, punkt odniesienia na jej przodzie, czyli z tyłu stosu), a skrzynie z innymi ustawieniami dostają osobne wyjście procesora GALAXY („SUB L TYŁ”, „… OPÓŹN.”, „… POL. −”). Tabela głośników ma kolumny „Kierunek”, „Opóźnienie wyjścia [ms]” i „Polaryzacja wyjścia”. Opóźnienia i polaryzacji nie ma jeszcze w samym pliku .mapp — w żadnym dostępnym projekcie MAPP 3D nie było wyjścia z odwróconą polaryzacją ani opóźnieniem, więc zapisu tych pól nie sprawdzono; plik ma te wyjścia z 0 ms i „+”, a notatka projektu i raport (`ustawienia_wyjsc`) mówią, co ustawić na którym wyjściu.
- **Pliki** — CRM: `visualizationScene.ts` (`speakerCabinets`, `withSpeakerCabinets`, `speakerRearPatch`, `speakerStack`, `speakerCabinetAt`, sprawdzenie, `cadScene`), `visualizationMeyer.ts` (`LFC_STACK`, ostrzeżenie), `visualizationSolids.ts`, `SpeakerStackView.tsx`, `VisualizationEditor.tsx` (`SpeakerStackPanel`, menu), `VisualizationCanvas.tsx` (skrzynia pod kursorem); Mac: `VisualizationSpeakerStack.swift`, `VisualizationModels.swift`, `VisualizationMeyer.swift`, `VisualizationsStore.swift`, `VisualizationEditorView.swift`, `VisualizationCanvasView.swift`; wizualizator: `scene.py` (`speaker_cabinets`), `geometry.py`, `meyer.py`, `export_mapp.py`, `export_mapp_project.py`, test `test_speaker_stack_cardioid`.

## Sztyca w subwooferze, jarzmo MYA i uchwyt U MUB dla LINA (u438)

- **Sztyca w subwooferze** — głośnik stojący w stosie na podłodze ma w panelu „Sztyca w gnieździe na wierzchu (M20 / 35 mm)”: włącznik i długość sztycy nad wierzchem górnej skrzyni (`params.pole`, m). Bryła to sztyca Gravity z magazynu: do 1,40 m SP 2332 B (z nakrętką M20), dłuższa TLS P 431 (z tuleją) — te same bryły co w statywie Gravity (u416); od 1,40 do 1,43 m i poza 0,82–2,40 m panel ostrzega, że takiej długości nie ustawi żadna sztyca Gravity. Gniazdo na środku wierzchu (900-LFC: Ø 35 mm z gwintem M20 w wersji europejskiej, karta Meyer Sound; RCF SUB 8004-AS: M20). Wierzch stosu: 900-LFC z olinowania (też na wózku MCF-900), gotowy model (n − 1) × wysokość z karty + model, inne — n × karta.
- **Głośnik na końcu sztycy** — postaw go przy subwooferze, zaznacz oba i kliknij ikonę łączenia (szybkie łączenie, u425): głośnik staje spodem na wierzchu sztycy, w jej osi, i oba są w jednej grupie. Przy zmianie długości sztycy, liczby skrzyń albo położenia subwoofera głośnik na sztycy idzie razem z nią (`poleRiders` / `movePoleRiders`; ta sama grupa, ±2 cm od osi i od wierzchu).
- **LINA na jarzmie MYA-MINA/LINA** (`params.hardware = "mya"`) — podwieszone do trzech LINA (wysokość elementu — wierzch płytki jarzma z otworem ½″ na zacisk, sworzeń 412,4 mm niżej) albo na sztycy do dwóch (jarzmo odwrócone na adapterze 35 mm, sworzeń 505,2 mm nad wierzchem sztycy). Sworzeń 10,6 mm przed środkiem LINA: przy jednej skrzyni w jej środku, przy dwóch 107,7 mm nad środkiem dolnej (płytka MPA-2), przy trzech w środkowej (MPA-3). „Pochylenie” obraca skrzynie wokół sworznia, jarzmo zostaje pionowo; Meyer Sound: podwieszone — uptilt do 30°, downtilt do 90°, na sztycy — downtilt do 30°, uptilt do 90° (poza zakresem ostrzeżenie).
- **LINA na uchwycie U MUB-MINA/LINA** (`params.hardware = "mub"`, na podłożu i na statywie; od u537 także podwieszony — niżej) — do dwóch LINA; „Na sztycy (adapter 35 mm pod uchwytem)” (`pole_mount`, domyślnie tak) — wysokość elementu to wierzch sztycy, bez adaptera — spód uchwytu na podłożu. Spód LINA 18,5 mm nad spodem płyty uchwytu, oś sztycy 14,2 mm przed środkiem LINA; pochylenie wokół tylnej śruby uchwytu, uchwyt zostaje poziomo. Meyer Sound: jedna LINA od −10° do +20°, kilka — tylko 0°, +5° albo +10° (uptilt; w panelu wybór z otworów uchwytu).
- **Wymiary** — z rysunku Meyer Sound „LINA 2D” (lina_2d.dwg, cale, przeczytany LibreDWG): jarzmo 572 × 444 mm z rury 25,4 × 50,8 mm, płytka górna 158,75 × 101,6 × 4,75 mm, płytki ramion 63,5 mm z dołem po łuku, płytki MPA-2 (146 × 88 mm) i MPA-3 (151 × 172 mm), uchwyt U 480,5 × 152,4 mm z bokami do 108,7 mm, adapter na sztycę 179 × 110 × 92,8 mm; położenie sworznia, osi sztycy i skrzyń — ze złożeń na tym rysunku (x1, x2, x3 podwieszone, x1 i x2 na sztycy, uchwyt U x2 na sztycy). Limity i masy (jarzmo 5,85 kg, uchwyt 2,63 kg) — „QuickFly Rigging” (docs.meyersound.com). Skrzynie na GuideALinks przy 0° (kątów między skrzyniami na jarzmie i uchwycie Meyer Sound nie podaje).
- **Pliki wizualizatora i MAPP 3D** — części „Jarzmo MYA-MINA/LINA”, „Płytki MPA-2/MPA-3-MINA/LINA”, „Uchwyt MUB-MINA/LINA”, „Adapter na sztycę 35 mm” i „Sztyca Gravity SP 2332 B / TLS P 431” (GLB, widoki, USDZ, MVR — bez pozycji magazynu). W MAPP 3D skrzynie na uchwycie idą osobno (Individual Loudspeaker): punkt odniesienia — przód skrzyni po obrocie wokół osi uchwytu, pochylenie = pochylenie elementu; uchwytu w MAPP 3D nie sprawdzono (nie ma go w żadnym projekcie MAPP 3D z wizualizatora).
- **Pliki** — CRM: `visualizationMeyer.ts` (`MEYER_HARDWARE`, `meyerHardware`, `hardwareRig`, `meyerHardwareMeshes`), `visualizationScene.ts` (`speakerStackTop`, `speakerPole`, `poleRiders`, `movePoleRiders`, `linkAnchor`, sprawdzenie, `cadScene`), `visualizationStructures.ts` (`poleMeshes`, `gravityPoleFor`), `visualizationSolids.ts`, `VisualizationEditor.tsx` (`MeyerHardwareFields`, `SpeakerPolePanel`, `update`); Mac: `VisualizationMeyer.swift`, `VisualizationSpeakerStack.swift` (`ScenePole`), `VisualizationStructures.swift`, `VisualizationModels.swift`, `VisualizationEditorView.swift`, `VisualizationsStore.swift`; wizualizator: `meyer.py`, `geometry.py` (`speaker_pole`), `structures.py` (`pole_parts`), `export_mapp.py`, test `test_lina_hardware_and_sub_pole`.

## Lampy Portman P1 EVO i P2 EVO z rysunków producenta (u439)

- **Rozpoznanie** — lampa retro (`type = retro`), której karta ma markę Portman (albo nazwę od „Portman”) i P1 / P2 w modelu albo nazwie (`portmanModel`; bez P1 Hexaline i wersji mini — inna bryła), jest rysowana z rysunków wymiarowych z instrukcji producenta, a nie z wymiarów karty i liczby komórek. Inne lampy retro — jak dotąd (u414).
- **P1 EVO** (1002 × 842 × 168 mm) — dwie obręcze z rury Ø 23 mm (przód i tył, oś obręczy r = 383,5 mm) spięte 8 łącznikami (przy szprychach i przy osiach obrotu), 7 komórek (środkowa i 6 wokół co 235 mm) na 6 szprychach, z tyłu sześciokątna skrzynka elektroniki (314 mm) z wyświetlaczem OLED i przyciskami. Jarzmo — dwa łuki z rury Ø 24 mm (r = 434,5 mm) pod osią obrotu, piasty ze śrubą poprzeczną, tuleje i dźwignie zacisku, poprzeczki i stopka z otworem 13 mm (sworzeń statywu, obejma albo śruba). Oś obrotu 446,5 mm nad spodem jarzma; „Pochylenie głowicy” obraca w jarzmie obręcze, komórki, szprychy i skrzynkę, jarzmo zostaje (wisząca — jarzmo u góry).
- **P2 EVO** (1687 × 189 mm) — kręgosłup 52 × 52 mm, 6 komórek co 274,3 mm (pierwsza 178 mm od górnego końca) w 3 ramionach na zawiasach z pokrętłami blokady, z tyłu skrzynka elektroniki (185 × 305 mm) z przełącznikiem i przyciskami oraz 2 uchwyty montażowe (otwór 13 mm). Stojąca stoi na podstawie z zestawu (płyta 324 × 286 mm, gniazdo do 49 mm) i przedłużce do 207 mm — wierzch lampy 1894 mm nad podłogą (tak liczy się też wysokość elementu przy suficie); na statywie Gravity i wisząca — bez podstawy. P2 się nie pochyla: zamiast suwaka pochylenia panel podpowiada obrót elementu (CRM i Mac).
- **Komórka** (P1 i P2) — obudowa sześciokątna wierzchołkami w bok (202 mm między wierzchołkami), ramka czoła, okno plastra (166 mm) cofnięte o 4 mm, 31 soczewek plastra (kolumny co 23 mm), pośrodku pasek GLOW 108 × 18 mm (P1 — promieniście od środka, P2 — wzdłuż kręgosłupa), z tyłu radiator. Przy włączonych światłach soczewki świecą barwą światła (0,7 jasności), pasek GLOW — pełną. P2 świeci z 3 punktów (środki ramion), P1 — ze środka czoła, kierunek z pochyleniem głowicy.
- **Źródło wymiarów** — instrukcje Portman P1 EVO i P2 EVO (rysunki wymiarowe z przodu, z boku i z tyłu, zawartość zestawu P2: podstawa, przedłużka, adapter do podwieszenia, sworznie); Capture tylko do porównania wyglądu (bez odczytu jego plików). Rysunek podstawy P2 nie podaje położenia gniazda — gniazdo w osi kręgosłupa, w środku płyty; adaptera do podwieszenia (bez wymiarów) nie rysujemy — wisząca P2 zaczyna się w punkcie montażu.
- **Pliki wizualizatora** — ta sama bryła w GLB, widokach, USDZ i MVR (lampa jako Fixture); podstawa P2 stojącej — osobna część „Podstawa Portman P2 EVO z przedłużką” (SceneObject, bez pozycji magazynu). Model 3D wgrany na kartę sprzętu ma pierwszeństwo.
- **Pliki** — CRM: `visualizationStructures.ts` (`portmanModel`, `portmanHeight`, `portmanMeshes`, `portmanBeam`, `FixtureSpec.portman`, `FIXTURE_GLOW`), `visualizationSolids.ts` i `visualizationLights.ts` (statyw jako osobny rodzaj montażu), `visualizationScene.ts` (`sceneItemTop`), `VisualizationLightFields.tsx`; Mac: `VisualizationStructures.swift` (`SceneStructures.Portman`, `portman`, `portmanHeight`), `VisualizationModels.swift`, `VisualizationLights.swift`, `VisualizationLightFields.swift`; wizualizator: `structures.py` (`portman_model`, `portman_parts`, `portman_base_mesh`), `geometry.py`, test `test_portman_fixtures`, README.

## Subwoofery bez statywu, skróty pod jedną ikoną (u440)

- **Subwoofer** — głośnik, którego karta ma „subwoofer” / „sub” / LFC w nazwie albo modelu (np. „Subwoofer Meyer Sound” 900 LFC, RCF SUB 8004-AS, „Subwoofer Aktywny Kardioidalny QSC KS212C”) albo model Meyer Sound z rodziny LFC (`speakerIsSub`). Subwoofera nie stawia się na statywie: panel „Ustawienie” ma tylko „Na podłodze (stos)” i — gdy model ma olinowanie — „Podwieszony” (900-LFC: MRK-900 pod ramą MG-LEOPARD/900, QuickFly). RCF SUB 8004-AS (karta RCF: gniazdo M20 i kółka) i QSC KS212C (QSC: bez punktów do podwieszenia) — tylko na podłodze, panel mówi dlaczego. „Statyw Gravity” z palety pomija zaznaczone subwoofery, a nowy subwoofer z karty z domyślnym „na statywie” staje na podłodze.
- **Starsze sceny** — subwoofer na statywie (albo podwieszony bez olinowania) po otwarciu sceny z prawem zmian staje na podłodze (ze statywu — z = 0); komunikat podaje które, zmianę trzeba zapisać. Bez prawa zmian i w linku dla klienta statywu pod subwooferem już nie ma, a do wizualizatora ustawienie idzie poprawione (`speakerStackOf`).
- **Skróty** — zamiast stałego paska podpowiedzi w lewym dolnym rogu widoku jest okrągły przycisk z klawiaturą; rozwija listę skrótów bieżącego widoku: elementy (w trybie „Sala” — sala), widok (obrót, przesuwanie, przybliżenie; na Macu też gładzik i uszczypnięcie), „Gość” i klawiatura edycji (zapis, cofnij / ponów, zaznacz wszystko, powiel, grupuj, usuń, strzałki, Page Up / Page Down, R, Esc). Na widoku zostają tylko podpowiedzi chwilowe: blokada, kąty ścian przy przeciąganiu narożnika, wskazywanie punktu (oś, ściana odniesienia, źródło prądu) i rysowanie obszaru. W linku dla klienta — same skróty widoku. Na Macu lista w dymku (popover) przycisku.
- **Pliki** — CRM: `visualizationScene.ts` (`speakerIsSub`, `speakerStacks`, `speakerStackOf`, `fixSpeakerStacks`, `newSceneItem`, `linkAnchor`, `cadScene`), `visualizationSolids.ts`, `VisualizationEditor.tsx` (panel, „Statyw Gravity”, wczytanie sceny), nowe `sceneShortcuts.ts` i `VisualizationShortcuts.tsx`, `VisualizationCanvas.tsx`; Mac: `VisualizationSpeakerStack.swift` (`SceneSubwoofer`), `VisualizationModels.swift`, `VisualizationEditorView.swift`, `VisualizationsStore.swift`, `VisualizationCanvasView.swift` (`SceneShortcuts`, przycisk z dymkiem).

## Głośniki QSC K10.2, K12.2 i KS212C z rysunków producenta (u441)

- **Rozpoznanie** — głośnik, którego karta ma markę QSC i model K10.2, K12.2 albo KS212C (w marce, modelu albo nazwie; `qscModel`), dostaje zamiast prostopadłościanu z karty bryłę z rysunków QSC — w tym samym miejscu co gotowe modele (`libraryModel`, wpis `built`), bez pliku i bez czekania na wczytanie. Inne głośniki QSC (np. KS112, KW122) — jak dotąd.
- **K10.2 i K12.2** (519 × 320 × 300 i 602 × 356 × 350 mm) — z rysunków wymiarowych instrukcji K.2 Series (widok z góry, z przodu i z boku w skali 1:6; obrys i profil odczytane z wektorów PDF, skalowane do wymiarów z tabeli): front lekko wklęsły (7 / 8 mm) z maskownicą stalową zachodzącą na zaokrąglone narożniki, zwężenie do tyłu i ścięty tylny narożnik („angled back” do pracy jako monitor; patrząc od tyłu — po prawej), spadek wierzchu do tyłu, zaokrąglona tylna krawędź (r ≈ 37 / 44 mm), stopka z tyłu spodu; na wierzchu wnęka uchwytu otwarta do tyłu z odlewem uchwytu i 2 punkty M10, na bokach punkty M8, z przodu nóżki i płytka logo z diodą zasilania. Tył — z rysunku cech (rys. 2–3) i zdjęcia tyłu K12.2 ze strony QSC: moduł wzmacniacza (ten sam w obu: radiator, panel z wyświetlaczem 45 × 25 mm) na płaskiej części tyłu, na skosie wnęka z odlewem uchwytu bocznego i nóżki do pracy jako monitor (K10.2 — 4, K12.2 — 5).
- **KS212C** (622 × 394 × 851 mm z kółkami; pionowo, jak w tabeli QSC) — z rysunku „KS212C Dimensions” instrukcji KS Series: skrzynia ze ściętymi krawędziami (15 mm), na froncie płyta z dwoma otworami z kołnierzami i logo, na wierzchu płyta z dwoma uchwytami i płyta gniazda M20, 4 nóżki na spodzie, na lewym boku 4 nóżki (do ustawienia poziomo), na prawym — gniazda na nóżki i drugie gniazdo M20, z tyłu moduł z wyświetlaczem, listwy ochronne, dwa otwory i 4 kółka (wystają 109 mm za tył, nie sięgają podłogi).
- **Ustawienie** — w poziomie środek elementu to oś gniazda sztycy: K10.2 / K12.2 — pionowe gniazdo w spodzie (174 / 203 mm od frontu; gniazda 7,5° nie rysujemy), KS212C — gniazdo M20 na wierzchu (449 mm od frontu), więc statyw Gravity i sztyca w subwooferze (u438) trafiają w gniazdo. Ramka elementu i wymiary — dalej z karty; wierzch stosu KS212C — 622 mm. Bryły z rysunków różnią się od wymiarów z tabel QSC najwyżej o 2 mm.
- **Katalog** — migracja `20261212290000_equipment_visual_qsc.sql` dodaje wpisy „Wizualizacja” dla K12.2 (głośnik na statywie, w MAPP 3D zastępczy ULTRA-X40 (110 x 50) jak K10.2, pokrycie 75° × 75°) i KS212C (subwoofer na podłodze; na karcie „Wysokość” 85,1 cm to głębokość z kółkami, a „Długość” 62,2 cm — wysokość, więc wymiary z karty: głębokość = Wysokość, wysokość = Długość; w MAPP 3D zastępczy 900-LFC do szacunków — KS212C jest kardioidalny). K10.2 miał wpis wcześniej. Instrukcja QSC: KS212C nie stawia się w stos pionowo (tylko poziomo, najwyżej 2) — od u443 stos KS212C leży na boku.
- **Źródło** — instrukcje QSC K.2 Series (rysunki wymiarowe K10.2 i K12.2, cechy z rys. 2–3, dane techniczne) i KS Series (rysunek wymiarowy KS212C, cechy z rys. 1, ustawianie i sztyce), zdjęcia produktów ze strony qsc.com (tył K12.2, KS212C). Bez plików CAD QSC.
- **Pliki** — CRM: nowe `visualizationQsc.ts` (`qscModel`, `qscMeshes`, `QSC_SIZES`), `visualizationLibrary.ts` (modele QSC w `LIBRARY_MODELS`, `built`), `visualizationStructures.ts` (`Pieces` eksportowane), `visualizationSolids.ts`; Mac: `VisualizationStructures.swift` (`SceneStructures.qscModel`, `qscMeshes`; `SceneLibrary`); wizualizator: `structures.py` (`qsc_model`, `qsc_parts`, `LIBRARY`, `library_mesh`), test `test_qsc_models`, README; migracja `20261212290000_equipment_visual_qsc.sql`.

## Nagłośnienie w palecie „Dodaj” z podkategoriami (u442)

- **Podkategorie** (CRM, Mac) — w palecie „Dodaj” → „Nagłośnienie” głośniki z katalogu są w podkategoriach: Point source, Line array, Subwoofery, Monitory, Bateryjne (`speakerFamily` / `SceneSpeakerFamily`). Rodzaj z nazwy i modelu karty: „bater…”, „akumul…”, „battery” — bateryjne; subwoofer jak w u440 (`speakerIsSub`); „monitor”, „odsłuch”, „wedge” — monitory; rama do gron albo LINA w MAPP 3D, „liniow…”, „line array” — line array; reszta — point source. Pusta podkategoria jest zwinięta (licznik 0, po rozwinięciu — „Brak w katalogu”), żeby nowy sprzęt z wpisem „Wizualizacja” od razu trafiał na swoje miejsce.
- **Nazwy** — w podkategorii głośnik ma nazwę modelu z karty (np. „K10.2”, „ART932-a”, „KS212C”, „LINA”) i markę obok, bo pełne nazwy kart („Kolumna Aktywna QSC K10.2”) były ucinane w wąskiej palecie; pełna nazwa — w dymku, szukanie obejmuje model, markę i pełną nazwę. Karta bez modelu — pełna nazwa jak dotąd.
- **Pliki** — CRM: `visualizationScene.ts` (`SpeakerFamily`, `SPEAKER_FAMILIES`, `speakerFamily`), `VisualizationPalette.tsx`; Mac: `VisualizationSpeakerStack.swift` (`SceneSpeakerFamily`), `VisualizationPaletteView.swift`.

## KS212C pionowo albo na boku, stos tylko na boku (u443)

- **Ułożenie** (CRM, Mac) — subwoofer QSC KS212C ma w panelu „Ułożenie”: „Pionowo” (jak dotąd — gniazdo M20 na wierzchu) albo „Na boku” (`params.lay = 'side'`). Instrukcja QSC KS Series: KS212C stawia się w stos tylko na boku, najwyżej 2 — leży na nóżkach lewego boku, a nóżki skrzyni wyżej wchodzą w gniazda prawego boku skrzyni niżej. Dlatego stos KS212C („Skrzynie” 2 i więcej) zawsze leży na boku (wybór „Ułożenie” wyłączony, dymek mówi dlaczego), a przy 3 i więcej panel ostrzega „QSC: najwyżej 2 KS212C w stosie”. Jedna skrzynia — pionowo albo na boku do wyboru.
- **Bryła na boku** — ta sama bryła z rysunku QSC (u441) położona na lewym boku (`QSC-KS212C-side`, obrót wokół osi x: nóżki w dół, gniazda na nóżki i M20 prawego boku u góry, front z otworami poziomo); w poziomie środek elementu w osi gniazda M20 na boku (446,9 mm od frontu, 317,8 mm nad podłogą skrzyni stojącej). Wysokość na boku 394,3 mm (386,2 mm skrzyni + 8,1 mm nóżek); w stosie skrzynie co 386,2 mm — nóżki w gniazdach (głębokości gniazd rysunek nie podaje — przyjęte, że nóżki wchodzą całe). Ramka elementu na rzucie: 851 × 622 mm.
- **Sztyca** (u438) — przy skrzyni na boku od gniazda M20 na boku górnej skrzyni (wierzch stosu dwóch KS212C — 780,5 mm), przy pionowej — od gniazda na wierzchu (622 mm). Wysokość elementu, panel „Skrzynie w stosie” (przodem / tyłem, opóźnienie, polaryzacja) i tabela MAPP 3D (środki skrzyń na boku, opis „na boku”) — z tych samych wymiarów; w wizualizatorze ta sama bryła i stos (`speaker_laid`, `QSC_KS_SIDE`).
- **Pliki** — CRM: `visualizationQsc.ts` (`QSC_KS_SIDE`, model `QSC-KS212C-side`), `visualizationLibrary.ts`, `visualizationScene.ts` (`SPEAKER_LAYS`, `speakerCanLie`, `speakerLaid`, `speakerStack`, `speakerStackTop`, obrys, wysokość, sprawdzenie sceny, `cadScene`), `visualizationSolids.ts`, `VisualizationEditor.tsx`; Mac: `VisualizationStructures.swift` (`qscKsSide`, `QSC-KS212C-side`), `VisualizationSpeakerStack.swift` (`SceneSpeakerLay`), `VisualizationModels.swift`, `VisualizationEditorView.swift`; wizualizator: `structures.py`, `geometry.py` (`speaker_laid`), `export_mapp.py`, test `test_qsc_ks_laid`, README.

## LINA na jarzmie i uchwycie U — rysunek z boku, uchwyt U w obu ustawieniach, line array bez kardioidy (u444)

- **Rysunek z boku** (CRM, Mac) — LINA na jarzmie MYA-MINA/LINA albo uchwycie U MUB-MINA/LINA ma ten sam rysunek z boku co grono na ramie (`MeyerArrayView`): skrzynie, łączniki GuideALinks, a zamiast ramy uchwyt z boku (`meyerHardwareSide`: bok uchwytu U ze śrubami albo jarzmo z płytką MPA, adapter na sztycę) i wiersz z nazwą uchwytu. Przy skrzyni na uchwycie (MUB — dolna, MYA — z płytką MPA) wybór pochylenia uchwytu (MUB: dwie LINA — 0°, +5°, +10°; jedna — od +20° do −10° co 1°; MYA podwieszone od +30° do −90°, na sztycy od +90° do −30° co 5°), przy pozostałych — kąt tylnego GuideALinka do skrzyni bliżej uchwytu (0–11°, jak w gronie; Meyer Sound nie podaje kątów między skrzyniami dla uchwytów — domyślnie 0°). Po prawej kąt każdej skrzyni.
- **Uchwyt U w obu ustawieniach** — instrukcja Meyer Sound „QuickFly Rigging”: na podłożu i sztycy jedna LINA w ustawieniu maksymalnego uptiltu (szczelina z przodu) od 0° do +20°, w ustawieniu maksymalnego downtiltu (uchwyt obrócony o 180°, szczelina z tyłu) od +10° do −10°; dwie LINA — tylko 0°, +5°, +10° w obu ustawieniach. Pochylenie w dół obraca uchwyt automatycznie (bryła `ubracket-back`, wiersz „Uchwyt U (obrócony)”): przednia śruba skrzyni w przednim otworze osi szczeliny i obrót wokół niej; w górę jedna LINA obraca się wokół tylnej śruby (szczelina), dwie — wokół przedniej (dół szczeliny, otwory tylne). Śruby uchwytu rysowane w punktach dolnej skrzyni — położenia z rysunku Meyer Sound „LINA 2D” (oba ustawienia uchwytu na sztycy, „MUB-MINA_SIDE-ASSY_POLE_x2-MINA_A/B”). Dwie LINA pochylone w dół — ostrzeżenie (Meyer Sound tego nie podaje), nie blokada.
- **Line array bez kardioidy** — skrzyń systemu liniowego (podkategoria „Line array”, u442; LINA także na jarzmie i uchwycie U) nie łączy się kardioidalnie: bez panelu „Skrzynie w stosie” (tyłem, opóźnienie, polaryzacja); w wizualizatorze i tabeli MAPP 3D LINA zawsze przodem.
- **Mniej opisów** — panele olinowania, sztycy i skrzyń w stosie bez długich objaśnień pod polami: zostały wybory, jedna linia z wysokością i masą, ostrzeżenia (bursztynowe) i podpowiedzi tylko tam, gdzie czegoś brakuje na karcie (rama do gron). Objaśnienia wyborów — w dymkach.
- **Pliki** — CRM: `visualizationMeyer.ts` (`hardwareRig`, `meyerHardwareRef`, `meyerHardwareTilts`, `meyerHardwareSide`, siatki `ubracket-back` i `ubolt`), `visualizationSolids.ts`, `visualizationScene.ts` (`speakerStack`, `cadScene` z kątami), `MeyerArrayView.tsx`, `VisualizationEditor.tsx`; Mac: `VisualizationMeyer.swift`, `VisualizationMeyerArray.swift`, `VisualizationModels.swift`, `VisualizationEditorView.swift`, `VisualizationSpeakerStack.swift`; wizualizator: `meyer.py`, `geometry.py`, `export_mapp.py`, test `test_mub_reversed_and_splays`, README.

## Statyw na podwyższeniu (u445)

- **Statyw Gravity na podeście** (CRM, Mac, wizualizator) — urządzenie oświetleniowe albo głośnik na statywie, stojące nad podwyższeniem (podest z dekoracji, np. „Podwyższenie +12 cm”, scena, stół, bufet, wierzch wieży), ma statyw od wierzchu podwyższenia, a nie od podłogi — podstawa WB 431 B stoi na podeście zamiast znikać w nim. Wysokość elementu (Z) dalej liczy się od podłogi; sztyca dobiera się do wysokości nad podestem, a panel mówi np. „Statyw Gravity WB 431 B + SP 2332 B · 1,48 m na podwyższeniu 0,12 m”. Podwyższenie pod środkiem elementu (`surfaceTop`), najwyżej 10 cm pod spodem urządzenia; przesunięcie podestu albo elementu od razu przestawia statyw (w edytorze i w linku dla klienta liczone przy rysowaniu, do wizualizatora idzie `stand_base`).
- **Pliki** — CRM: `visualizationScene.ts` (`surfaceTop`, `standSupport`, `TABLE_HEIGHT_M` przeniesione z `visualizationSolids.ts`, który je dalej udostępnia; `cadScene` — `stand_base`), `visualizationSolids.ts` (`sceneItemSolids` — czwarty argument), `VisualizationCanvas.tsx`, `sceneGl.ts`, `VisualizationEditor.tsx`; Mac: `VisualizationModels.swift` (`SceneGeometry.standSupport`, `solids(…, support:)`), `VisualizationCanvasView.swift`, `VisualizationEditorView.swift`; wizualizator: `geometry.py` (`stand_base`), test `test_stand_on_platform`, README.

## Co stoi na sztycy subwoofera (u446)

- **„Na sztycy”** (CRM, Mac) — w panelu sztycy subwoofera (u438) wybór, co na niej stoi: głośniki z katalogu bez subwooferów (podkategorie z u442) — wprost w gnieździe sztycy (QSC K10.2 / K12.2, RCF ART 932-A, ULTRA-X40 i inne z wpisem „Wizualizacja”), LINA — „na uchwycie U MUB” albo „na jarzmie MYA” (oba z adapterem 35 mm, u438/u444). Wybór stawia nowy element w osi sztycy, spodem (LINA — adapterem uchwytu) na jej wierzchu, obrócony jak subwoofer, w jednej grupie z subwooferem — jak szybkie łączenie, więc jeżdżą razem, a zmiana długości sztycy podnosi go razem z nią. Inny wybór zastępuje to, co stało na sztycy, „Nic” — zdejmuje; element postawiony szybkim łączeniem panel pokazuje jako „Inny element”. ULTRA-X40 na uchwycie MUB-X40 — nie (brak w magazynie i rysunku uchwytu).
- **Pliki** — CRM: `visualizationScene.ts` (`PoleRiderChoice`, `poleRiderChoices`, `poleRiderValue`, `placeOnPole`), `VisualizationEditor.tsx` (`SpeakerPolePanel`, `placeRider`); Mac: `VisualizationSpeakerStack.swift` (`ScenePole.riderChoices`, `riderValue`, `place`), `VisualizationsStore.swift` (`placeOnPole`, `poleRiderValue`), `VisualizationEditorView.swift`.

## Kamera przy samej podłodze (u447)

- **Widok 3D** (CRM, link dla klienta, Mac) — obrót widoku w pionie nie kończy się już 3° nad poziomem: kamera schodzi także poniżej punktu, wokół którego się obraca, aż jej oko jest 5 cm nad podłogą — np. obrót wokół lampy albo głośnika nad głową pozwala spojrzeć na nie z podłogi w górę. Pod podłogę kamera nie wchodzi (ruch, który by ją tam przeniósł, jest pomijany).
- **Widok „Gość”** — wysokość oczu nie jest już stała (1,65 m): Q / E — niżej / wyżej (0,8 m/s), Option / Alt + kółko albo ⌥ + przewijanie na gładziku — to samo; od 12 cm (leżąc na podłodze) do 3 m. Spojrzenie w górę i w dół — przeciąganiem, jak dotąd (do 80°). Przełączenie na „Gość” wraca do 1,65 m. Skróty (ikona klawiatury) mają nowe wiersze.
- **Pliki** — CRM: `VisualizationCanvas.tsx` (`walk.eye`, `EYE_RANGE`, `EYE_FLOOR`), `sceneShortcuts.ts`; Mac: `VisualizationCanvasView.swift` (`eye`, `eyeRange`, `eyeFloor`, `SceneShortcuts`).

### Horyzont za rampą (u448)

Kratownica pozioma (np. rampa na windach) ma pole **Horyzont**: *Bez horyzontu* / *Za kratownicą* / *Przed kratownicą*. Horyzont to biała tkanina (2 cm) napięta od wierzchu kratownicy do podłogi na całej jej długości, 5 cm za kratownicą (strona przeciwna do przodu elementu — obróć kratownicę, jeśli tkanina ma być po drugiej stronie) albo przed nią. Widać go w 3D (CRM i Mac), mieści się w obrysie elementu na rzucie i trafia do eksportu CAD jako część „Horyzont” (`params.horizon`). Nie liczy się do listy sprzętu — horyzontu nie ma w magazynie jako karty.

### Schody przy scenie (u449)

W panelu sceny jest **Schody → Dodaj schody…** z wyborem boku: *Z przodu* / *Z lewej* / *Z prawej* / *Z tyłu* (strony patrząc od widowni). Schody z magazynu (karta z „Wizualizacją” rodzaju *Schody*, u nas Alustage SM-04 20 / 40 cm, 99 × 40 × 40 cm) stają na środku boku, najwyższym stopniem przy scenie, i trafiają do grupy sceny — przesuwają się razem z nią (scena bez grupy dostaje nową). Program wybiera schody pasujące do wysokości sceny: wierzch równo ze sceną albo jeden stopień niżej (scena jest wtedy ostatnim stopniem — SM-04 pasują do sceny 40 i 60 cm); przy innej wysokości pokazuje ostrzeżenie. Schody można też postawić z palety (Scena → Schody) jak dotąd.

### Stanowisko DJ „na jednej nodze” (u450)

Karta *Stanowisko na jednej Nodze* (marka CUSTOM, model ONE-LEG — rozpoznawane po „ONE-LEG” albo „na jednej nodze” w marce, modelu lub nazwie) ma w wizualizacji gotową bryłę zamiast prostopadłościanu: blat-skrzynia ze sklejki z czarnym wierzchem, w nim zawsze — zagłębione, wierzchem równo z blatem — 2 × Reloop RP-8000 MK2 (458 × 354 × 144,6 mm, talerz Ø 332 mm, dane producenta; ustawione klasycznie, ramię z prawej z tyłu), między nimi Pioneer DJM-900NXS (331 × 409 × 108 mm z karty magazynu), a z tyłu blatu (od widowni) Pioneer DDJ-XP2 (333 × 235 × 42 mm z karty) na skośnej podstawce z plexi (półprzezroczystej). Pod blatem jedna kolumna i płyta podstawy. Przód elementu to strona widowni — DJ stoi z drugiej strony.

Wymiary blatu bierze z karty: szerokość × głębokość, wysokość — do wierzchu blatu. Grubość blatu (11 cm), kolumna (24,5% szerokości blatu × 60% tego w głąb), podstawa (60% szerokości × 80% głębokości blatu) i podstawka XP2 (przód 10 cm, tył 19 cm nad blatem) — z proporcji na zdjęciach karty. Żeby stanowisko pojawiło się w palecie, karta potrzebuje wymiarów i wpisu „Wizualizacja” rodzaju *Stanowisko DJ*. To samo w CRM, na Macu i w eksporcie CAD (`structures.DJ_BOOTH`).

### Predykcja ciśnienia (u451)

Warstwa **Predykcja** (obok „Pokrycie”, CRM i Mac) rysuje na wysokości uszu siedzących (1,2 m) półprzezroczystą mapę barw jak w MAPP 3D: czerwień — najgłośniej, dalej pomarańcz, żółć, zieleń, błękit, granat (co 3 dB, do −24 dB; ciszej — bez barwy). Legenda pod przyciskami. Gdy w scenie są powierzchnie predykcji, mapa jest tylko na nich (na stojących liczona na 1,7 m); bez nich — na całej sali.

To szacunek, nie MAPP: każda skrzynia głośnika (bez subwooferów — kąty pokrycia z kart dotyczą głośników szerokopasmowych) gra tak samo głośno, poziom spada z odległością (−6 dB na podwojenie, od 1 m) i z kątem od osi (−6 dB na krawędzi kąta pokrycia z karty, osobno w poziomie i w pionie, najwyżej −40 dB); kąt nieznany — bez tłumienia w tej płaszczyźnie. Skrzynia systemu liniowego bez kąta pionowego na karcie dostaje rozwarcie do sąsiadów w gronie (najmniej 4°). Skrzynie sumowane energetycznie, bez odbić, pochłaniania i interferencji. 0 dB to poziom, od którego głośniej jest w 5% miejsc mapy (tuż przy głośniku poziom rośnie bez końca). Do strojenia systemu nadal MAPP 3D.

### Kula lustrzana (u452)

Paleta **Oświetlenie → Kula lustrzana z magazynu…** otwiera szukanie w magazynie (od razu „kula disco”) i pokazuje tylko kule (Showgear Mirror ball 15, 20, 40, 50, 75 cm). Kula wybrana przez „Inny sprzęt z magazynu…” albo z szukania w palecie też staje jako kula. Można dodać kulę bez karty (średnica do wpisania w panelu, 10–150 cm). Kula liczy się w liście sprzętu jak jedna sztuka karty.

Bryła: kula z płaskich lusterek w pasach równoleżnikowych (bok lusterka ok. 1/30 średnicy, najmniej 1,2 cm, najwyżej 36 pasów; cztery odcienie srebra, ciemna fuga), nad nią pręt i silnik obrotowy z magazynu — do kul mniejszych niż 40 cm Varytec Mirror Ball Motor 20 kg (19 × 19 × 13,3 cm z karty), od 40 cm Stairville MBM40D (28,5 × 23,5 × 19 cm z karty, „do dużej kuli lustrzanej”); bez silnika (przełącznik „Silnik obrotowy”) — ucho. Wysokość elementu to **punkt zawieszenia** (wierzch silnika), domyślnie 3,35 m jak urządzenie wiszące; szybkie łączenie z kratownicą wiesza kulę pod dolną rurą. Silnik rysuje się, ale nie liczy w liście sprzętu. To samo w CRM, na Macu i w plikach wizualizatora (`structures.MIRROR_BALL`).

**Łańcuch (u555)** — w panelu kuli pole „Łańcuch pod silnikiem [m]” (bez silnika — „Łańcuch [m]”), 0–5 m co 5 cm, domyślnie 0: kula wisi niżej o długość łańcucha, silnik zostaje na wysokości zawieszenia (np. pod kratownicą). Pod polem — „Spód kuli na X m” (pomarańczowo „pod podłogą”, gdy łańcuch za długi). Łańcuch z ogniw stalowych 32 × 14 mm z drutu 4 mm, na przemian obróconych o 90°, od spodu silnika do pręta kuli; krótszy niż jedno ogniwo — dłuższy pręt. Odbicia od kuli liczą się od jej nowego położenia. Parametr `chain` [m] w scenie i w plikach wizualizatora; nie liczy się w liście sprzętu. Kod: `MIRROR_BALL.chain`, `mirrorBallChainOf`, `mirrorBallHeight(d, motor, chain)`, `mirrorBallMeshes(d, motor, chain)` (`visualizationStructures.ts`) = `SceneStructures.MirrorBall` / `mirrorBall(_:motor:chain:)`, `SceneGeometry.mirrorBallChain` (Mac) = `MIRROR_BALL["chain"]`, `mirror_ball_parts(d, motor, chain)` (cad-service).

### Głowy ruchome IMRELAX, BSW-350 i 19x15 (u455)

Migracja `20261212300000_equipment_visual_moving_heads.sql` dodaje wpisy „Wizualizacja” (głowa ruchoma, stojąca — w scenie można ją powiesić albo postawić na statywie) dla trzech kart, więc pojawiają się w palecie **Oświetlenie**:

- **IMRELAX LED 300W** (spot / beam / wash 3 w 1, jedna soczewka) — na karcie „Szerokość” 27 cm to głębokość, a „Długość” 34 cm — szerokość (podstawa i jarzmo są szersze niż głębokie), więc wymiary z karty: szerokość = Długość, głębokość = Szerokość.
- **Stairville BSW-350 LED** (beam / spot / wash, zoom 5–35°, soczewka Ø 150 mm) — wymiary z karty bez zamiany (42 × 26,5 × 69,8 cm).
- **SHEHDS 19x15 BEAM/WASH** (wash z zoomem 8–55°) — kąt świecenia 15° z danych producenta; na karcie „Wysokość” 27 cm wygląda na głębokość, a „Długość” 45 cm — na wysokość, więc: głębokość = Wysokość, wysokość = Długość (do sprawdzenia na urządzeniu).

Bez typu z biblioteki Capture — przy imporcie Capture zapyta o typ („Identyfikuj…”), wybrany typ warto wpisać na kartę. Wpisy tylko tam, gdzie karta nie ma jeszcze wpisu, z wpisem w historii karty.

Głowa ruchoma wash z liczbą diod w nazwie albo modelu karty („19x15”, „19 x 15W”, „7×40 W” — pierwsza liczba, 3–61) ma w głowicy tyle diod w plastrze heksagonalnym (19 — środek i dwa pierścienie) zamiast siedmiu soczewek; bez liczby albo przy 7 — siedem soczewek jak dotąd (B-EYE, K10). Każda dioda świeci (poświata). To samo w CRM, na Macu i w eksporcie CAD (`structures.led_count`).

### Odbicia od kuli lustrzanej (u453)

W trybie świateł (CRM, link dla klienta, Mac) głowa ruchoma **spot / beam** (jedna soczewka — nie wash z diodami, nie PAR) skierowana na kulę lustrzaną odbija się od niej: z oświetlonych lusterek (zwróconych do głowy, w stożku jej światła) wychodzą wąskie snopy (1,6°) w barwie światła głowy, słabsze (55% jej jasności), od lusterka do podłogi, sufitu albo ściany — z kropkami światła na ścianach i podłodze i promieniami w dymie. Kierunek każdego odbicia z prawa odbicia na płaskim lusterku (kąt padania = kąt odbicia), więc kropki rozkładają się jak na sali: dalej od kuli, gdy głowa świeci z boku, ku górze, gdy świeci z dołu. W kuli, od strony głowy, błyszczy odblask.

Lusterek oświetlonych jest setki — rysowane jest równo co któreś: najwyżej 48 odbić na parę głowa × kula, przy wielu takich parach mniej (najmniej 12), razem najwyżej 160 (światła urządzeń mają pierwszeństwo). Snop głowy węższy niż kula kończy się na niej (bez plamy za kulą); szerszy świeci dalej obok kuli. Gdy w jednej linii są dwie kule, wąski snop zatrzymuje się na bliższej. Kula w wizualizacji stoi (silnik nie obraca jej w podglądzie). Licznik „Świeci X z Y urządzeń” liczy urządzenia, nie odbicia (i belkę LED raz).

Pliki — CRM: `visualizationLights.ts` (`MIRROR_REFLECTION`, `sceneLights`), `sceneGl.ts` (kierunek odblasku `cellDir`), `VisualizationCanvas.tsx` (licznik), średnica i silnik kuli przeniesione do `visualizationStructures.ts` (`mirrorBallDiameter`, `mirrorBallMotorOf` — `visualizationScene.ts` eksportuje je dalej); Mac: `VisualizationLights.swift` (`SceneLights.Reflection`, `lights`), `VisualizationCanvasView.swift` (kule w kluczu świateł, odblask).

### Słupki z kordonem (u454)

Paleta **Dekoracje i dodatki → Słupki z kordonem z magazynu…** otwiera szukanie w magazynie (od razu „kordon”) i pokazuje tylko karty słupków („Kordon Słupek Hotelowy”, 12 szt.); można też dodać słupki bez karty. Karta wybrana przez „Inny sprzęt z magazynu…” też staje jako słupki. Element to rząd słupków wzdłuż jego osi (obrót — kierunek rzędu): **Słupki** 2–12 (domyślnie 4), **Rozstaw słupków** 0,5–1,45 m między osiami (domyślnie 1,4 m), **Kordon** czerwony albo złoty, **Słupki** złote albo srebrne (chrom). Każdy słupek liczy się w liście sprzętu jako sztuka karty (kordony nie mają osobnej karty).

Bryła: podstawa-talerz, słupek, kula na szczycie, kordon między sąsiednimi słupkami od haka do haka z okuciami na końcach. Kordon ma 150 cm i zwisa po krzywej łańcuchowej (jak prawdziwa lina) — zwis wynika z rozstawu: przy 1,4 m ok. 29 cm (najniżej ok. 59 cm nad podłogą), przy 0,5 m ok. 68 cm (prawie do podłogi). Karta nie ma wymiarów ani zdjęć, więc wymiary są typowe dla słupków hotelowych: podstawa Ø 32 cm, słupek Ø 5 cm, wysokość 95 cm z kulą Ø 7 cm, haki na 88 cm, kordon Ø 3,5 cm — po zmierzeniu prawdziwych słupków trzeba je poprawić w `STANCHION` (CRM), `SceneStructures.Stanchion` (Mac) i `structures.STANCHION` (wizualizator). W eksporcie CAD karta bez wymiarów nie jest pomijana (wymiary jednego słupka w katalogu, bryła z parametrów `count`, `spacing`, `rope`, `post`).

Pliki — CRM: `visualizationStructures.ts` (`STANCHION`, `isStanchionCard`, `stanchionOf`, `stanchionCatenary`, `stanchionMeshes`), `visualizationScene.ts` (rodzaj `stanchion`: obrys, wysokość, pola, sprawdzenie, sztuki, eksport CAD), `visualizationSolids.ts`, `VisualizationPalette.tsx`, `VisualizationEditor.tsx` (`StanchionPanel`, `PICKER_QUERY`); Mac: `VisualizationModels.swift` (`SceneKind.stanchion`, `pickerQuery`), `VisualizationStructures.swift` (`SceneStructures.Stanchion`, `stanchion(_:)`), `VisualizationEditorView.swift` (`stanchionTools`, wyszukiwanie), `VisualizationPaletteView.swift`, `VisualizationsStore.swift`; wizualizator: `structures.py` (`STANCHION`, `stanchion_catenary`, `stanchion_parts`), `scene.py`, `geometry.py`, test `test_stanchions`, README.

### Strefy widowni niewypukłe przy „Przelicz” (u456)

„Przelicz” kończył się błędem „Strefa widowni 1 nie jest wypukła — podziel ją na wypukłe części”, gdy wybrana część sali z rzutu ma obrys z wcięciem albo łukiem (np. Level 27 — „Strefa wewnętrzna” z wcięciem przy barze). Projekt MAPP 3D przyjmuje tylko wypukłe powierzchnie predykcji, więc wizualizator dzieli teraz taki obrys sam: łuki upraszcza do 10 cm, dzieli na trójkąty i łączy je, dopóki zostają wypukłe (kilka kawałków: „Widownia Strefa wewnętrzna 1, 2, …”). Błąd zostaje tylko dla obrysu przecinającego sam siebie. Wymaga wdrożenia cad-service.

Element „Powierzchnia predykcji” nazywa się teraz **Strefa widowni** (Dodaj → Nagłośnienie): prostokąt na widowni (długość, szerokość, siedząca 1,2 m / stojąca 1,7 m). Gdy w scenie jest choć jedna, zastępuje obrys sali w MAPP 3D i na warstwie „Predykcja”.

### Projektor gobo ADJ IKON w palecie (u457)

Karta „Gobo projektor ADJ IKON” nie miała wpisu „Wizualizacja”, więc nie było jej w palecie **Oświetlenie → Urządzenia**. Migracja `20261212310000_equipment_visual_gobo_ikon.sql` (po `20261212280000`, która dodaje bryłę „Projektor gobo”) dodaje wpis: projektor gobo, podwieszony (pałąk na górze obudowy — zdjęcie karty; w scenie można go postawić albo dać na statyw), wymiary z karty bez zamiany (23,6 × 23,6 × 21,5 cm), kąt 25° (obiektyw wymienny 25 / 32 / 43° — inny kąt w panelu urządzenia), bez typu z biblioteki Capture. Gobo (wzór albo logo) — w panelu urządzenia → „Światło” → „Gobo”.

### Schody Alustage SM-04 jak w magazynie, obicie ze sceny (u458)

Schody nie są już pełnymi bryłami — wyglądają jak nasze Alustage SM-04 (zdjęcie karty i producenta): każdy stopień to moduł z ramy stalowej 30 × 30 mm (czarny) — nogi w narożnikach na regulowanych stopkach, rama pod stopniem i rama dolna — ze sklejką 12 mm (czarna, antypoślizgowa) i listwą aluminiową na przedniej krawędzi stopnia. Wymiary z karty (99 × 40 × 40 cm, 2 stopnie po 20 cm).

Obicie schodów jest połączone z obiciem sceny: schody przy scenie (dodane z panelu sceny — w jej grupie — albo stojące tylną krawędzią przy jej boku, do 15 cm) mają takie obicie jak scena — wysłona w fałdach, koc albo HIPS na przodach i bokach stopni w kolorze obicia sceny, a przy pokryciu wierzchu sceny (koc / HIPS) — ten sam wierzch na stopniach. Zmiana obicia sceny od razu zmienia schody; scena bez obicia — schody z gołą ramą. To samo w CRM, na Macu i w eksporcie CAD (`cover`, `top_cover` i kolory w parametrach schodów).

Uwaga: producent podaje głębokość SM-04 400 mm, ale na zdjęciach każdy stopień wygląda na głębszy (ok. 35–40 cm). Jeśli nasze schody mają inną głębokość, wystarczy poprawić wymiar na karcie.

### Dwie LINA na sztycy subwoofera (u459)

W panelu subwoofera, pod „Na sztycy”, gdy na sztycy stoi LINA na uchwycie U MUB albo jarzmie MYA, są teraz te same ustawienia co na statywie: **LINA na uchwycie / jarzmie** — 1 albo 2 (Meyer Sound: na sztycy najwyżej dwie) i rysunek z boku z kątami — pochylenie uchwytu (MUB przy dwóch LINA — otwory 0°, +5°, +10°; jedna — od −10° do +20°; MYA na sztycy — downtilt do 30°, uptilt do 90°) i kąt tylnego GuideALinka między skrzyniami, z wysokością, masą i ostrzeżeniami. Zmiany dotyczą głośnika na sztycy (to ten sam element, który można też zaznaczyć w widoku), więc lista sprzętu liczy obie LINA, a eksport (MAPP 3D, Capture) ma obie skrzynie z kątami.

### Telewizory na stojakach, nóżkach i ścianie (u460)

Nowy element **Telewizor** (Dodaj → Multimedia): **Telewizor z magazynu…** (wyszukiwanie kart „Telewizor …” — także bez wymiarów) albo **Telewizor spoza magazynu** z dowolną przekątną w calach (pole „Przekątna” w panelu; nazwa „Telewizor 65"” idzie za przekątną). Karta telewizora wybrana jako „Inny sprzęt” od razu staje się telewizorem.

- Ekran zawsze 16:9 z przekątnej (65" — 143,9 × 80,9 cm). Obudowa z wymiarów karty, gdy to korpus telewizora (głębokość 1–15 cm — wymiary kartonu są pomijane; Toshiba 65" — 146,2 × 84,3 × 7,4 cm), albo z przekątnej: ramka 12 mm po bokach i u góry, 22 mm u dołu, głębokość 7 cm. Szyba 2 mm za czołem ramki, z tyłu obudowa elektroniki. Sony BRAVIA 85" (FW-85BZ40L) — gotowy model z pliku Sony.
- **Ustawienie**: na stojaku, na nóżkach (stół, scena, podest — podstawa elementu z powierzchni pod spodem) albo na ścianie (uchwyt płaski, tył 3 cm od punktu elementu). Od u578 także na kratownicy, z pochyłem — „Telewizor na kratownicy i pochył telewizora (u578)”.
- **Stojak**: North Bayou AVA1500-60-1P (32–65", środek uchwytu 1,12–1,52 m, podstawa 84,8 × 57,7 cm, kolumny z rur, półka) albo Neomounts PLASMA-M1950E (60–100", środek uchwytu 1,34–1,66 m, podstawa 122 × 71 cm, kolumny prostokątne, półka na 77,5 cm). Domyślnie do 65" North Bayou, większe — Neomounts. Wymiary podstaw i zakresy wysokości z kart producentów; kolumny, półki i belki uchwytów — z rysunku i zdjęć, w przybliżeniu. Przy przekątnej spoza zakresu stojaka panel to pokazuje.
- Stojak z magazynu (karty „Stojak / Statyw do Telewizora” FIBER AVA1500-60-1P i „Stojak na kółkach do telewizora 85"” Neomounts) liczy się do listy sprzętu — także pod telewizorem spoza magazynu; brak — „Policz stojak z magazynu”.
- **Środek ekranu nad podłożem** — na stojaku w zakresie stojaka, na ścianie 0,3–5 m.
- Grafika i wideo jak na ekranie LED — na szybie w ramce, z jasnością; „Powiel na telewizory” z ekranu LED obejmuje wszystkie telewizory. To samo w CRM, na Macu, w linku dla klienta i w plikach (GLB, Capture — telewizor i stojak jako osobne obiekty, warstwa „Ekran LED”).

### Kłódka, ustawienia elementów grupy, jeden obraz na kilka ekranów (u461)

- **Kłódka** — przy nazwie elementu w panelu, w panelu zaznaczenia („Zablokuj wszystkie”) i w menu pod prawym przyciskiem („Zablokuj” / „Odblokuj”). Zablokowanego elementu nie da się przesunąć (przeciąganie obraca wtedy widok, po puszczeniu — komunikat), obrócić (Cmd, „R”, „Obróć o 90°”), przesunąć strzałkami ani PageUp / PageDown, wyrównać, rozmieścić, wyśrodkować, dosunąć do linii odniesienia ani usunąć (Delete, „Usuń”; w zaznaczeniu z zablokowanymi usuwają się tylko pozostałe — pytanie o tym mówi). Pola X, Y, Kierunek, Wysokość podstawy, Od osi, Od sceny, „Na oś” i „Najbliższa krawędź” są wtedy wyłączone; reszta ustawień (kąty, LINA, uchwyty, grafika, światło, nakrycie) zostaje do zmiany. Szybkie łączenie nie dosuwa zablokowanego elementu — łączy go w grupę tam, gdzie stoi. Kopie (Powiel, Option + przeciągnięcie, biblioteka grup) nie są zablokowane. Kłódka zapisuje się w scenie (`locked`); na liście elementów — ikona kłódki.
- **Ustawienia elementów grupy** — przy zaznaczonej grupie (albo kilku elementach) pod panelem zaznaczenia są panele każdego elementu jeden pod drugim (nagłówek: nazwa i rodzaj, kliknięcie zwija / rozwija; do czterech elementów rozwinięte). Każdy panel to pełny panel elementu: kąty subwoofera, sztyca i LINA na uchwycie, paczki na statywach, telewizor, kratownica — bez rozgrupowania. „Powiel”, „Powiel symetrycznie” i „Usuń” w takim panelu dotyczą tylko tego elementu; zmiana tego, co stoi na sztycy (albo schodów przy scenie), zostawia zaznaczoną grupę.
- **Jeden obraz na kilka ekranów** — przy zaznaczeniu z co najmniej dwoma ekranami (LED, telewizory, ścianki) w panelu zaznaczenia: „Jeden obraz na N ekranów” → **Grafika…** / **Wideo MP4…** (wideo, gdy wszystkie to ekrany z wideo) / **Usuń**; to samo w menu pod prawym przyciskiem. Plik wgrywa się raz, a każdy ekran pokazuje swoją część — jak jedno źródło rozciągnięte procesorem LED na cały ekran z modułów. Kolejność od lewej do prawej patrząc na ekrany (średni kierunek frontów); ekrany jeden nad drugim są jedną kolumną. Cały obraz ma szerokość równą sumie szerokości kolumn (bez przerw między ekranami) i wysokość od najniższego spodu do najwyższego wierzchu; obraz przycina się do tych proporcji jak na jednym ekranie (wypełnia, środek zostaje). Wymiary całości są w panelu. Wideo gra na wszystkich ekranach razem (jeden odtwarzacz na zestaw). Nowa grafika albo wideo na jednym ekranie (panel elementu, przeciągnięcie pliku, „Powiel na telewizory”) zastępuje na nim część wspólnego obrazu. Kopie ekranów dostają swój wspólny obraz (przesuwanie kopii nie zmienia oryginału). To samo w CRM, na Macu, w linku dla klienta i w plikach (GLB, Capture — `image_part` / `image_canvas` do cad-service).

### Widoki ze znakiem wodnym — JPG w magazynie (u462)

Od u410 „Przelicz” zapisuje kopie widoków ze znakiem wodnym dla linku klienta jako JPG, a magazyn wizualizacji przyjmował z obrazów tylko PNG — zapis kończył się komunikatem „Błąd podczas zapisywania plików wizualizacji: mime type image/jpeg is not supported” i przeliczenie się nie zapisywało (w CRM i na Macu). Migracja 20261212320000 dopisuje JPEG do typów magazynu. Gdy magazyn nie przyjmie jakiegoś typu pliku, komunikat mówi teraz, którego i którą migrację uruchomić.

### MAPP 3D: wszystkie głośniki o tej samej nazwie i cała sala do predykcji (u463)

- **Głośniki o tej samej nazwie** — kilka elementów nazwanych tak samo (np. trzy „System Liniowy - LINA”: na statywach i na sztycy subwoofera) dostawało w projekcie MAPP 3D te same nazwy i identyfikatory, a MAPP 3D wczytywał tylko pierwszy z nich (reszta była tylko liniami rysunku). Teraz powtórzone nazwy dostają numery w kolejności sceny — „System Liniowy - LINA (1) 1”, „(1) 2”, „(2) 1” … — każdy zestaw osobno w MAPP 3D, w tabeli i na osobnym wyjściu procesora. Własne nazwy (np. „LINA L”, „LINA P”) zostają bez numerów.
- **Cała sala do predykcji bez sceny w scenie** — powierzchnie predykcji z części sali były przycinane „od 1 m przed sceną”. Gdy w scenie nie ma elementu „Scena” (np. Level 27 ze stałym podestem w rzucie), punkt 0 jest w środku elementów, więc przycięcie odcinało pół sali. Bez sceny część sali idzie teraz w całości; ze sceną — jak dotąd od 1 m przed nią. „Strefa widowni” z edytora idzie zawsze tak, jak ją narysowano (jak na warstwie „Predykcja”).
- Wymaga wdrożenia cad-service; potem „Przelicz” i nowy plik .mapp.

### Strzałki góra / dół przy polach liczb na Macu (u464)

W aplikacji na Maca pola liczb mają strzałki góra / dół obok pola (natywny `Stepper`), jak pola liczbowe w przeglądarce. Kliknięcie zmienia wartość o krok i przyciąga ją do siatki kroku (1,23 przy kroku 0,05 → 1,25 w górę, 1,20 w dół); wpisywanie działa jak dotąd. W wizualizatorze kroki jak w CRM: położenie, wysokości, przejścia, od osi i od sceny, sztyca, sala i łuki ścian — 0,05 m; kierunek, pochylenie i oś — 1°; parametry elementów — krok z listy (szerokość i głębokość sceny — wymiar podestu z karty); średnica kuli — 5 cm; podkładka i próbka podłogi — 0,01 m; stoły w „Rozstaw stoły” — 0,1 m; opóźnienie skrzyni — 0,1 ms; adres DMX i uniwersum — 1. Zablokowany element (kłódka) ma strzałki położenia wyłączone razem z polami.

### Przód sceny: odwrócenie w miejscu, scena przy ścianie (u465)

- **Odwróć przód sceny** — przycisk na górze panelu sceny i pozycja w menu pod prawym przyciskiem (gdy w zaznaczeniu jest jedna scena, także razem ze schodami). Scena zostaje w miejscu (ten sam obrys), a przód przechodzi na przeciwną krawędź — widownia jest po drugiej stronie. Od nowego przodu liczą się oś symetrii, „Od sceny”, widoki „Przód”, „Bok” i „Gość”, kierunek nowych elementów i układ plików wizualizatora (punkt 0 i kierunek widowni w Capture i MAPP 3D). Elementy z najniższej grupy sceny (np. schody dodane z panelu sceny) obracają się razem z nią wokół środka sceny — schody „Z przodu” są dalej z przodu, od strony sali. Głośniki, linie głośników, ekrany LED, telewizory, stanowiska DJ i krzesła w rzędach poza tą grupą zostają na miejscu i obracają się przodem do nowej widowni, z tym samym skosem (kierunek odbity względem poprzecznej osi sceny). Stoły, światła, kratownice i dekoracje — bez zmian; zablokowane elementy (kłódka) też, a zablokowanej sceny się nie odwraca. Komunikat mówi, ile elementów poszło z grupą, a ile obróciło się do widowni; całość cofa jedno ⌘Z. Oś symetrii ustawiona ręcznie zostaje, jak była — komunikat o tym przypomina.
- **Ostrzeżenie w panelu sceny** — „Przed sceną tylko X m do ściany”, gdy od przedniej krawędzi do ściany (w osi sceny) jest mniej niż 2 m, a za sceną więcej miejsca. Tak wygląda scena dodana w środku widoku (0°) i przesunięta pod ścianę po stronie +X rzutu: przód od strony ściany, głośniki dodane z kierunkiem sceny patrzą w ścianę, a „Od sceny” jest ujemne przed sceną.
- **Nowa scena przy ścianie** — scena dodana z palety (kliknięciem albo upuszczeniem) bliżej niż 1,5 m od ściany staje prostopadle do niej, tylną krawędzią na ścianie, przodem do sali. Dalej od ścian — jak dotąd: 0°, widownia wzdłuż +X rzutu.
- Wspólne reguły: `visualizationLayout.ts` (`wallDistance`, `stageRoom`, `stageFacesWall`, `stagePlacement`) i `visualizationGroups.ts` (`flipStage`, `stageFlipText`); Mac — `VisualizationLayout.swift`, `VisualizationGroups.swift`.

### Wizualizacje — osobna sekcja menu i własne uprawnienia (u466)

- **Menu** — „Wizualizacje” to osobna pozycja menu (CRM i Mac — ta sama lista z serwera), już nie w Strefie sprzedawcy (tam zostają Sprzedawcy i Prezentacje). Pracownikom z zapisaną kolejnością menu nowa pozycja staje za Strefą sprzedawcy — ogólnie: pozycja spoza zapisanej kolejności staje za najbliższą wcześniejszą pozycją z rejestru menu, a nie na końcu. Tytuł strony: „Wizualizacje”.
- **Uprawnienia** — własne zakresy w grupie „Wizualizacje”: **podgląd** (`visualizations_view` — publiczne, swoje i przypięte do widocznych ofert, eventów i zapytań), **tworzenie** (`visualizations_create` — nowe wizualizacje i zmiana przypisanych do siebie, też zapis grup i kompozycji) i **zarządzanie** (`visualizations_manage` — wszystkie: zmiana, przypisanie, usuwanie). Dostęp do ofert nadal daje je automatycznie (`offers_view` — podgląd, `offers_create` — tworzenie, `offers_manage` — zarządzanie); zakresy Prezentacji już nie. W „Dostępie według sekcji” osobna sekcja „Wizualizacje” (strona `/crm/visualizations`); „Prezentacje (strefa sprzedawcy)” — tylko `/crm/presentations`. Strona wizualizacji bez dostępu pokazuje „Brak uprawnień” (dotąd otwierała się bez danych).
- **Migracja 20261212330000** — `visualizations_can` i `visualization_can_own` z nowymi zakresami zamiast zakresów Prezentacji, sekcja w `admin_set_employee_section_permissions`; kto miał `presentations_view` / `presentations_manage` (pracownicy i poziomy dostępu), dostaje `visualizations_view` / `visualizations_manage` — nikt nie traci dostępu. Bez migracji menu i katalog uprawnień już się zmieniają, ale nowe zakresy nie dają dostępu do danych, a sekcji „Wizualizacje” w „Dostępie według sekcji” nie da się zapisać.

### Telewizory: powielenie ekranu głównego i stojak na dowolnej wysokości; własny dostęp do wizualizacji (u467)

- **Powiel ekran główny** — panel telewizora (i monitora — innego sprzętu z ekranem) → „Grafika na froncie ekranu”, obok „Wgraj grafikę…” i „Wgraj wideo MP4…”. Telewizor pokazuje to, co ekran główny — największy ekran LED w scenie (pole frontu z kabinetów karty): jego grafikę albo wideo, cały obraz (przy wspólnym obrazie kilku ekranów — całe źródło, jak sygnał z procesora), z własną jasnością telewizora. Zmiana grafiki albo wideo na ekranie głównym od razu zmienia telewizor; wideo gra równo z ekranem (CRM i link dla klienta — jeden odtwarzacz na plik, Mac — odtwarzacz ekranu). „Przestań powielać” zostawia obraz na telewizorze jako jego własny; własna grafika, wideo albo „Usuń” też kończą powielanie, a usunięcie ekranu głównego — powielanie (obraz zostaje). W scenie `params.mirror` — id ekranu; obraz i wideo telewizora edytor uzupełnia po każdej zmianie i zapisuje razem ze sceną, więc pliki wizualizatora, link dla klienta i starsza wersja aplikacji pokazują je bez nowych reguł. Kopia telewizora razem z ekranem (Powiel, biblioteka grup) powiela kopię ekranu.
- **„Powiel na telewizory”** w panelu ekranu LED — teraz powiela (jak wyżej), zamiast kopiować grafikę: wszystkie telewizory i monitory idą za zmianami tego ekranu.
- **Stojak na dowolnej wysokości** — „Środek ekranu nad podłożem” na stojaku od najniżej opuszczonej belki uchwytu (wysuwane kolumny całe w dolnych: North Bayou od 1,065 m, Neomounts od 1,18 m) do 5 m; zakres z karty producenta (1,12–1,52 / 1,34–1,66 m) już go nie ogranicza. Kolumny wysuwają się do belki uchwytu, półka stojaka stoi 5 cm pod telewizorem (przy nisko opuszczonym — niżej niż na karcie, bez miejsca — bez półki). To samo w CRM, na Macu i w plikach wizualizatora (`tvStandRange`, `tvStandShelf`; cad-service — `tv_stand_range`, `tv_stand_shelf`).
- **Dostęp tylko z zakresów „Wizualizacje”** — dostęp do ofert już nie daje dostępu do wizualizacji. **Korzystanie** (`visualizations_view`): wizualizacje publiczne, swoje i przypięte do widocznych ofert, eventów i zapytań — widok 3D, pliki, link dla klienta (gdy jest), bez tworzenia i zmian. **Tworzenie** (`visualizations_create`): nowe wizualizacje (też „Zacznij od tej”) i zmiana przypisanych do siebie — scena, przeliczenie, link dla klienta, wysłanie do magazynu, zapis grup i kompozycji. **Zarządzanie** (`visualizations_manage`): wszystkie. Migracja 20261212340000: `visualizations_can` i `visualization_can_own` bez zakresów ofert; kto miał dostęp do ofert, dostaje korzystanie (pracownicy i poziomy dostępu), a kto ma przypisaną wizualizację i mógł ją zmieniać — także tworzenie. Tworzenie i zarządzanie innym nadaje administrator w „Dostępie według sekcji” → „Wizualizacje”.

### Horyzont: kolor i delikatne fałdy z gęstością (u468)

- **Kolor horyzontu** — panel kratownicy poziomej → „Horyzont” (za albo przed kratownicą) → „Kolor horyzontu”. Domyślnie jasna tkanina jak dotąd (#ecebe6, pod światło i projekcję). W scenie `params.horizon_color` (`#rrggbb`).
- **Fałdy** — tkanina wisi w delikatnych, pionowych fałdach (fale wzdłuż całej długości, na końcach w osi). „Gęstość fałd” — suwak od 0 do 6 fałd na metr co 0,5; domyślnie 2 (także w horyzontach dodanych wcześniej), 0 — gładka tkanina jak dawniej. Liczba pełnych fal = gęstość × długość (zaokrąglona); wychylenie w każdą stronę to 7% szerokości fali, od 1 do 3,5 cm — im gęściej, tym płycej. Najbliższy punkt tkaniny zostaje 5 cm od kratownicy, obrys elementu obejmuje całą głębokość fałd. Suwak zmienia widok na żywo, cofanie — jeden krok po puszczeniu. W scenie `params.horizon_folds`; złe wartości (kolor nie #rrggbb, fałdy poza 0–6) — błąd zapisu.
- To samo w CRM (`TRUSS_HORIZON`, `horizonColor`, `horizonFolds`, `trussHorizon`, siatka `horizonMeshes`), na Macu (`SceneTower.horizon`, `SceneStructures.horizon`) i w plikach wizualizatora (cad-service: `horizon_folds`, `horizon_waves`, `horizon_mesh`; „Horyzont” w kolorze z CRM) — pliki z fałdami po wdrożeniu cad-service i „Przelicz”.

### Belka LED: okrągłe soczewki (u469)

- Belka LED (rodzaj bryły „belka LED”, np. Pixel Bar RGBWA+UV 18 — SHEHDS Wall Wash Light Bar 6in1, 98 × 8,2 × 8,8 cm, 18 diod) ma teraz nad każdą diodą **okrągłą soczewkę** w czarnym kołnierzu, jak w tych belkach (dawniej prostokątne sekcje). Promień soczewki — 40% odstępu diod (najwyżej 35% głębokości korpusu; w SHEHDS Ø ok. 42 mm), kołnierz × 1,18, soczewka 3 mm nad kołnierzem (`BAR_LENS`). Na końcach przy wspornikach — pokrętło blokady na osi pochylenia.
- Poświata przy włączonych światłach — z okrągłych soczewek, snop z ich czoła. Pochylenie belki („Pochylenie” w sekcji „Światło”: 0° — w górę, 90° — przodem do przodu urządzenia) bez zmian.
- To samo w CRM, na Macu i w plikach wizualizatora (cad-service: `BAR_LENS`, `_bar`) — pliki po wdrożeniu cad-service i „Przelicz”.

### Głowa ruchoma A.leda B-EYE K10 z rysunku Claypaky (u470)

- **A.LEDA Bee Eyes K10** (i każda głowa ruchoma, której karta ma K10 i A.leda / Claypaky / B-EYE / Bee Eye) ma bryłę z rysunku wymiarowego w instrukcji Claypaky (A.LEDA B-EYE K10), a nie prostopadłościany z wymiarów karty: podstawa 360 × 253 mm na 4 stopkach z wyświetlaczem z przodu i uchwytami po bokach, obrotnica, jarzmo 358 mm z ramionami zaokrąglonymi wokół osi i pokrywami silników, głowica — walec Ø 248 mm (180 mm przed osią pochylenia, 110 mm za nią) z wgłębioną kratką wentylacji, pierścieniem czoła i obrotową płytą z 19 soczewkami (1 + 6 + 12, „plaster”). Oś pochylenia 299 mm nad spodem: z głowicą w górę 479 mm, poziomo 423 mm (jak na rysunku). Grubości ramion, stopek i uchwytów — ze zdjęć (rysunek ich nie podaje).
- Pochylenie i obrót głowicy („Pochylenie głowicy”, „Obrót głowicy”) obracają głowicę w jarzmie i jarzmo na podstawie; wisząca — pod punktem montażu. Snop i poświata wychodzą z 19 soczewek czoła.
- Obrys na rzucie i wysokość elementu (np. co stoi na wierzchu) — z rysunku (360 × 358 mm), nie z karty. Karta „A.LEDA Bee Eyes K10” ma 22 × 30 × 38 cm — oryginał Claypaky to 36 × 36 × 48 cm (14,5–15 kg); jeśli Wasze głowy są oryginałami albo wiernymi kopiami, warto poprawić wymiary na karcie.
- To samo w CRM (`BEE_EYE_K10`, `beeEyeModel`, `beeEyeHeight`), na Macu (`SceneStructures.BeeEye`, `beeEyeMeshes`) i w plikach wizualizatora (cad-service: `bee_eye_model`, `bee_eye_parts`) — pliki po wdrożeniu cad-service i „Przelicz”. W Capture głowa jest nadal z biblioteki Capture (typ „A.leda B-EYE K10”).

### Meble sceniczne i parawany (u471)

- Nowy rodzaj **„Meble i parawany”** (Dodaj → Stoły i meble → Meble i parawany): **Sofa 3-osobowa**, **Sofa 2-osobowa**, **Fotel**, **Krzesło**, **Krzesło reżyserskie**, **Hoker barowy**, **Parawan** (spoza magazynu) oraz **Parawan / Krzesło / Hoker z magazynu…** — wyszukiwanie w całym magazynie (także karty bez wymiarów, np. Vonyx DJ SCREEN). Karta mebla albo parawanu wybrana jako „Inny sprzęt” też staje się meblem. Nowy mebel staje na powierzchni pod spodem (scena, podest) przodem do widowni.
- Bryły z wymiarów karty albo typowe: sofa — nóżki, cokół, poduszki siedziska i pochylone poduszki oparcia (po jednej na miejsce, 65 cm na miejsce), podłokietniki z wałkiem (88 × 80 cm, 2,27 m / 1,62 m szerokości); fotel 86 × 86 × 80 cm; krzesło — metalowe nogi, siedzisko 46 cm, oparcie; krzesło reżyserskie (karta 50 × 50 × 80 cm) — słupki, podłokietniki, krzyżaki pod siedziskiem, płótno siedziska i oparcia; hoker barowy składany (karta 45 × 40 × 96 cm) — rurki w X, podnóżek, siedzisko, poduszka oparcia.
- **Parawan**: panele w zygzak (co drugi odchylony o „Odchylenie paneli”, domyślnie 20–30°). Wygląd: **rama z tkaniną (Lycra)** — Vonyx DJ Screen z karty producenta (4 panele 70 × 120 cm, rama z rurek na stopkach; karta w magazynie nie ma wymiarów), **pikowany** — panele z guzikami pikowania co 15 cm (karta „Parawan materiałowy - czarny”: 350 × 120 cm → 7 paneli po 50 cm), **trzcinowy** — mata z pasków trzciny w dwóch odcieniach, w zygzak co 30 cm (karta „Parawan trzcinowy”: 500 × 150 cm). Panel w edytorze: wygląd, panele, odchylenie, szerokość (rozłożony) i wysokość, kolor tkaniny.
- Kolor obicia / siedziska / tkaniny w panelu; sofa — 2 albo 3 miejsca; mebel spoza magazynu — „Rodzaj”. Mebel z karty liczy się w sprzęcie jak inne karty.
- To samo w CRM (`visualizationFurniture.ts`), na Macu (`VisualizationFurniture.swift`) i w plikach wizualizatora (cad-service: `furniture.py`, rodzaj `furniture`, warstwa „Meble”) — pliki po wdrożeniu cad-service. Grupa palety „Stoły i krzesła” nazywa się teraz „Stoły i meble”.

### Postacie na scenie (u472)

- Nowy rodzaj **„Postać”** (Dodaj → Scena → Postacie): **DJ** (słuchawki przy uchu, druga ręka na sprzęcie), **Wokalista** (mikrofon przy ustach), **Gitarzysta** (gitara elektryczna na pasku), **Basista** (gitara basowa), **Perkusista** (na stołku za zestawem: centrala 22″ z pedałem, werbel 14″, tomy 12″ i 13″, kocioł 16″, hi-hat 14″, crash 16″, ride 20″, pałki) i **Klawiszowiec** (klawiatura 88 klawiszy na statywie X). Postać staje na powierzchni pod spodem (scena, podest) przodem do widowni.
- Postać 178 cm w proporcjach człowieka (głowa z włosami, tułów, ręce i nogi w postawie roli, buty); instrumenty w typowych wymiarach (gitara ok. 99 cm, bas ok. 120 cm, klawiatura 132 × 32 cm, klawisze na 1 m).
- Panel postaci: **Rola**, **Wzrost** (1,5–2,0 m — skaluje postać razem z instrumentem), kolor **Ubrania** i — gitara, bas, perkusja — kolor **Korpusu** / **Kotłów**. Zmiana roli przywraca kolory roli; nazwa nadana z roli idzie za nią, własna zostaje.
- Postać nie jest sprzętem (nie liczy się do listy sprzętu); w plikach wizualizatora — warstwa „Scena”.
- To samo w CRM (`visualizationPeople.ts`), na Macu (`VisualizationPeople.swift`) i w plikach wizualizatora (cad-service: `people.py`, rodzaj `person`) — pliki po wdrożeniu cad-service.

### Serweta przez krawędź i wianek na stół (u473)

- Panel stołu → „Nakrycie stołu”: **„Serweta przez krawędź”** + kolor (domyślnie czerwony). Przy każdym miejscu pas tkaniny 30 cm leży na blacie od 5 cm za podkładką (talerzem), przechodzi pod nakryciem przez krawędź i zwisa 35 cm. Przy stole okrągłym serweta opływa krawędź i zwisa po obrusie (do ziemi, ze zwisem 30 cm albo z blatu bez obrusa). „Bez nakrycia” zdejmuje też serwetę.
- **„Wianek na środku”**: **z gwiazd betlejemskich** (główki na wieńcu liści, na przemian bliżej środka i na zewnątrz; przykwiatki 8 + 6, kwiatki w środku) albo **iglasty z bombkami** (gałązki w pięciu rzędach, 8 bombek w kolorze wianka i 8 złotych). Do tego **kolor kwiatów / bombek**, **„Świece”** — w środku (świece słupkowe Ø 8 cm: 25, 20 i 15 cm, przy małym wianku jedna), lampiony dookoła (4 szklane lampiony 8 × 8 × 10 cm ze złotą obręczą i tealightem) albo jedno i drugie — oraz **średnica wianka** 0,4–0,9 m (domyślnie 0,6 m; tyle ma cały wianek z liśćmi). Na stole prostokątnym wianki co ok. 2 m długości.
- Płomienie świec świecą (bez cieniowania) w edytorze i na Macu. W środek wianka można też postawić kompozycję ze świecznikiem z magazynu.
- „Na wszystkie stoły” kopiuje też serwetę i wianek. Serwety i wianki są tylko w widoku (nie ma ich w magazynie).
- To samo w CRM (`visualizationTableware.ts`), na Macu (`VisualizationTableware.swift`) i w plikach wizualizatora (cad-service: `tableware.drape_parts`, `tableware.wreath_parts`; części „Nakrycie — serweta”, „Nakrycie — wianek” — bez nich USDZ) — pliki po wdrożeniu cad-service.

### Wideo na ekranach w aplikacji na Macu (u474)

- Zgłoszenie (09.12.2026): wideo wgrane na ekran LED i powielone na telewizory grało w przeglądarce i w linku dla klienta, a w aplikacji na Macu fronty ekranów i telewizorów były białe.
- Przyczyna: odtwarzacz na Macu był kolejką z zapętlaniem (`AVQueuePlayer` + `AVPlayerLooper`, pliki podmieniane w kolejce) — SceneKit nie dostawał z niego klatek.
- Teraz: jeden zwykły odtwarzacz na plik (wspólny dla ekranu, ekranów z jednym obrazem i telewizorów powielających ekran), w pętli przez przewinięcie na początek, bez dźwięku. Zanim odtwarzacz będzie gotowy, front pokazuje pierwszą klatkę wideo. Gdy pliku nie da się odtworzyć (np. kodek, którego macOS nie obsługuje), pojawia się komunikat z powodem, a na ekranie zostaje pierwsza klatka.

### Ekran zwijany z sufitu (u475)

- Nowy rodzaj **„Ekran zwijany z sufitu”** (Dodaj → Multimedia). Odpowiada elektrycznemu ekranowi projekcyjnemu zamontowanemu w sali. Nowy ekran zawiśnie na wysokości sufitu sali, a pole „Montaż (sufit)” pozwala to zmienić.
- Panel ekranu:
  - **Szerokość obrazu**: 1–8 m.
  - **Format**: 16:9, 16:10 albo 4:3.
  - **Dolna krawędź (wysunięty)**: jak nisko schodzi płótno, 0,2–6 m nad podłogą.
  - **Kaseta**: biała albo czarna pod sufitem (10 × 10 cm, zaślepki z silnikiem) albo **w suficie** (widać tylko maskownicę ze szczeliną).
  - **Zwinięty**: widać tylko kasetę i listwę.
  - Pod polami jedna linia z wymiarami obrazu i czarnym pasem u góry. Jeśli obraz z ramką nie zmieści się nad ustawioną dolną krawędzią, linia pokaże, gdzie naprawdę kończy się płótno.
- Płótno ma czarną ramkę 5 cm po bokach i na dole oraz czarny pas u góry, który wypełnia miejsce do kasety (najmniej 5 cm). Tył płótna jest czarny, a na dole jest listwa obciążająca.
- Grafikę i wideo wgrywa się jak na ekran LED i telewizor: obraz pojawia się na białej powierzchni. Działają też jasność, jeden obraz na kilka ekranów, „Powiel ekran główny” i „Powiel na telewizory” z panelu ekranu LED. Zwinięty ekran nie pokazuje grafiki.
- „Odwróć przód sceny” obraca ekran przodem do nowej widowni, tak jak ekran LED i telewizor.
- To samo działa w CRM (`visualizationRollScreen.ts`), na Macu (`VisualizationRollScreen.swift`) i w plikach wizualizatora (cad-service `rollscreen.py`, rodzaj `projection_screen`, warstwa „Ekran LED”). Pliki będą zawierać ekrany dopiero po wdrożeniu cad-service.

### Wokalistka i postacie kobiet (u476)

- Paleta „Postacie” ma nowy wpis **„Wokalistka”** (zaraz po „Wokalista”). Postać kobiety ma węższe ramiona, wcięcie w talii, szersze biodra, długie włosy do łopatek i mniejsze buty. Domyślny wzrost to 168 cm.
- Wokalistka występuje w sukience do kolan w kolorze ubrania (domyślnie bordowej), z mikrofonem w dłoni przy ustach, tak jak wokalista.
- Panel postaci ma nowe pole **„Postać”**: mężczyzna albo kobieta. Działa przy każdej roli, więc dostępne są też DJ-ka, gitarzystka, basistka, perkusistka i klawiszowczyni (w spodniach). Zmiana postaci przywraca domyślny wzrost. Nazwa nadana automatycznie zmienia się razem z rolą i postacią, a nazwa wpisana ręcznie zostaje.
- To samo działa w CRM (`visualizationPeople.ts`), na Macu (`VisualizationPeople.swift`) i w plikach wizualizatora (cad-service `people.py`, parametr `body`). Pliki pokażą postacie kobiet dopiero po wdrożeniu cad-service; do tego czasu wizualizator narysuje w ich miejscu postać mężczyzny.

### Atrakcje: stoły do kasyna i fotolustro (u477)

- Nowa grupa palety **„Atrakcje”** z dwiema gałęziami:
  - **Kasyno**: stół do ruletki, stół do blackjacka, stół do pokera, stół okrągły Texas Hold’em, koło ruletki.
  - **Fotolustro**: fotolustro, ścianka dmuchana.
  Przy dodaniu edytor sam dobiera kartę z magazynu (stół do ruletki, Hot Casino, Texas Hold’em, Fotolustro, ścianka Budka4u). Bez karty element ma wymiary typowe.
- Wymiary pochodzą z karty. Karty bez wymiarów dostają wymiary oszacowane ze zdjęć. Panel pokazuje, skąd są wymiary („z karty” albo „typowe”).
  - Hot Casino (blackjack, poker): 200 × 100 × 78 cm.
  - Koło ruletki: Ø 80 cm.
  - Fotolustro: 80 × 50 × 165 cm.
  Po wpisaniu wymiarów na karcie bryła przyjmie je sama.
- **Ruletka** (karta 245 × 145 × 90 cm):
  - blat na czterech nogach z oskrzyniem;
  - niebieskie sukno z planszą europejską: zero, 36 liczb w kolorach, kolumny 2:1, tuziny i zakłady proste;
  - czarny wałek podłokietnika z przodu i po bokach;
  - przy końcu stołu drewno z kołem: 37 pól w kolejności europejskiej, tor kulki z rombami, wieżyczka.
  W panelu: „Koło ruletki na stole” i „Średnica koła”. Koło liczy się na liście sprzętu („Koło od ruletki”).
- **Blackjack i poker (Hot Casino)**:
  - blat w kształcie jak na zdjęciach: prosta krawędź krupiera, ścięte narożniki, przód z trzech boków;
  - drewniana ramka wokół ciemnego sukna;
  - nadruk pól: 7 pól i łuk ubezpieczenia (blackjack) albo 5 par pól ANTE/BET (poker).
- **Texas Hold’em** (karta 120 × 120 × 78 cm): czarny wałek, zielone sukno z kropkowanym okręgiem i logo, składane nogi z rurek.
- **Żetony** na stołach do gry (kasetka krupiera, przy blackjacku but na karty, stosy żetonów) można wyłączyć. Są tylko w widoku. Karta „Żetony i karty do gry” nie trafia na listę sprzętu.
- **Fotolustro**:
  - czarna skrzynia z aluminiowymi krawędziami i uchwytami;
  - przód pochylony o 10° ze srebrną ramą i lustrem;
  - na wierzchu skrzyni lampa błyskowa Quadralite Move X 200 z czaszą 41,5 cm na krótkiej sztycy, skierowana na miejsce przed lustrem
    (od u561 jak na zdjęciu karty; wcześniej statyw obok skrzyni).
  W panelu: „Lampa z czaszą” i „Lampa na skrzyni” (przy lewym albo prawym boku patrząc na lustro). Lampa i czasza liczą się na liście sprzętu.
- **Ścianka dmuchana** (karta 300 × 230 × 23 cm):
  - pikowany panel 17 × 11 poduszek między wałkami po bokach;
  - łuk wklęsły do przodu; „Głębokość łuku” 0–1,2 m, domyślnie 0,6 m (oszacowane ze zdjęcia);
  - kolor do zmiany.
- Sukno stołów można przebarwić. Atrakcje stawia się na podłodze albo na scenie.
- To samo działa w CRM (`visualizationAttractions.ts`), na Macu (`VisualizationAttractions.swift`) i w plikach wizualizatora (cad-service `attractions.py`, rodzaj `attraction`, warstwa „Efekty i dodatki”). Pliki pokażą atrakcje dopiero po wdrożeniu cad-service.

### Przycisk „Podział” — ukrycie ścian przesuwnych (u490)

- Przy rzucie obiektu ze ścianami przesuwnymi (sale łączone z części) obok „Ściany” jest przycisk **„Podział”** — w CRM, w linku dla klienta i na Macu. Ukrywa przezroczyste ściany przesuwne między częściami sali i ich pomarańczowe linie na podłodze; „Ściany” nadal ukrywa wszystkie ściany razem z podziałem. Przy sali bez podziałów przycisku nie ma.
- To ustawienie widoku (jak „Ściany”) — nie zapisuje się w wizualizacji i nie zmienia plików (Capture, MAPP 3D, GLB, widoki z serwera).
- Kod: `sceneGl.ts` (`showPartitions`, linie podłogi z `partition`), `VisualizationCanvas.tsx`; Mac `VisualizationCanvasView.swift` (`controller.partitions`, `partitionNodes`).

### Duże filmy na ekranach — kompresja przy wgrywaniu (u494)

Na ekran LED, telewizor i wspólny obraz kilku ekranów można wgrać duży film (np. 500 MB z kamery, 4K, MOV, ProRes, HEVC) —
przed wysłaniem jest kompresowany do MP4 (H.264): dłuższy bok do 1920 px (jak grafika ekranu), do 30 klatek/s, bez dźwięku
(ekran gra bez dźwięku), przepływność 0,07 bita na piksel klatki, 0,8–5 Mb/s — około 30 MB na minutę filmu Full HD (500 MB
z kamery → zwykle kilkadziesiąt MB), wyraźny obraz na ekranie w scenie. Dłuższy film dostaje mniejszą przepływność, żeby plik
zmieścił się w 180 MB (magazyn przyjmuje do 200 MB, `VIDEO_MAX_BYTES`); film dłuższy niż około 50 minut — komunikat. MP4 do
1920 px i do 60 MB (na Macu: z H.264) idzie bez zmian. Klatka ekranu — z oryginału.

- **Mac** (`SceneVideoFile.compress`, `VisualizationGraphics.swift`): AVFoundation (odczyt → zapis H.264 sprzętowo) — szybko,
  w oknie „Kompresuję wideo… N%”, potem „Wgrywanie wideo…”. Wybór pliku i przeciąganie z Findera przyjmują MOV, MP4, M4V i inne
  filmy, które odtwarza macOS (także ProRes i HEVC); obrót z pliku (film pionowy z telefonu) zostaje. Plik tymczasowy usuwany po
  wysłaniu.
- **CRM** (`videoCompress.ts`): kompresja w przeglądarce w trakcie odtwarzania filmu (płótno 1920 px nagrywane do MP4 —
  Chrome, Edge, Safari), więc trwa tyle, ile film; okno postępu „Kompresuję wideo — N% · 1:02 z 2:57”. Karta w tle — kompresja
  wstrzymana do powrotu („Wstrzymane na N% — wróć do tej karty”). Przeglądarka bez nagrywania MP4 (np. Firefox) — MP4 do 200 MB
  bez zmian, większy albo inny format — komunikat z podpowiedzią (Chrome / Safari albo aplikacja na Macu). Plik, którego
  przeglądarka nie odtwarza (ProRes, MOV z nietypowym kodekiem) — wgraj w aplikacji na Macu.
- Przyciski „Wgraj wideo…” / „Wideo…” (wcześniej „… MP4”), podpowiedź pod nimi: „Wideo: MP4, MOV… — duży plik jest przy
  wgrywaniu kompresowany do 1920 px (około 30 MB na minutę filmu)”. Serwer i magazyn bez zmian.

### Pasek narzędzi widoku jak w Photoshopie (u495)

- **Przyciski jeden pod drugim** (CRM, Mac, link dla klienta) — „Światła”, „Ściany”, „Podział”, „Oś”, „Przejścia”, „Pokrycie”, „Predykcja”, „Prąd” i „Cała sala” stoją w pionowym pasku przy prawej krawędzi widoku, w trzech grupach (sala, warstwy pomocnicze, kamera) oddzielonych kreską. Panele warstw (suwaki „Światła”, legenda „Predykcja”, kolizje „Przejścia”) — obok paska, po lewej.
- **Wąski i rozciągnięty** — wąski: same ikony, nazwa i opis w dymku po lewej stronie przycisku; rozciągnięty: ikony z nazwami. Zmiana — przeciągnięcie lewej krawędzi paska (w lewo — z nazwami, w prawo — same ikony) albo przycisk « / » na górze paska. Szerokość zapamiętana (CRM — w przeglądarce, Mac — w ustawieniach aplikacji).
- **Czytelność** — pasek w ciemnym kolorze marki, włączona warstwa ma złote tło i ciemną ikonę, wyłączona — jasną ikonę; wcześniej złote napisy na jasnym tle zlewały się z tłem (Mac).
- **Dymki z boku** — `VisualizationHint` przyjmuje `placement="left"`, wspólny dymek CRM (`components/UI/Tooltip`) — strony `left` / `right` (z przeniesieniem na drugą stronę, gdy brak miejsca); na Macu `infoPopover(…, edge: .leading)`.
- **Kod** — CRM `SceneToolRail.tsx` (pasek; przyciski w `VisualizationCanvas.tsx`), Mac `SceneToolRail.swift` (przyciski w `VisualizationCanvasView.toolGroups`).
- **Ikony „Ściany” i „Podział”** (u525) — wcześniej obie miały oko (przekreślone po wyłączeniu), więc wyglądały tak samo. Teraz „Ściany” — mur (CRM `BrickWall`, Mac `cube.transparent`), „Podział” — kwadrat przedzielony (CRM `SplitSquareHorizontal`, Mac `rectangle.split.2x1`). Włączenie pokazuje złote tło, jak przy warstwach.

### Makieta ekranu LED — skala materiału i akceptacja klienta (u496)

- **Rozdzielczość kabinetu** (karta sprzętu → „Wizualizacja”, kabinet ekranu LED; CRM i Mac) — piksele kabinetu w poziomie i w pionie (`equipment_visual_profiles.led_pixels_w` / `led_pixels_h`, 8–2048, migracja 20261212375000; kabinety 50 × 50 cm bez wpisu dostały 192 × 192 px — P2,6, 384 px na metr, jak kabinety w Mavinci LIVE). Katalog wizualizatora podaje ją edytorowi jako `led_px` (do cad-service nie idzie). Rozdzielczość ekranu = kabinety × piksele kabinetu, np. 20 × 6 kabinetów P2,6 — 3840 × 1152 px; wspólny obraz kilku ekranów — płótno wszystkich ekranów w tej samej gęstości pikseli.
- **Wgrywanie na ekran LED** — grafika i wideo na ekran LED z rozdzielczością kabinetu (albo na wspólny obraz zaznaczonych ekranów) są przygotowywane do rozdzielczości ekranu (dłuższy bok 1920–3840 px) zamiast stałych 1920 px; inne ekrany — jak dotąd. PNG większy niż 12 MB jest zmniejszany o 20%, aż się zmieści; wideo 4K — do 12 Mb/s (Full HD bez zmian, ok. 4,4 Mb/s).
- **„Makieta ekranu…”** (panel ekranu LED z grafiką albo części wspólnego obrazu z ekranem LED, menu pod prawym przyciskiem; CRM `ScreenLayoutDialog`, Mac `ScreenLayoutSheet`) — cały ekran z widowni z kabinetami (części płótna poza ekranami przyciemnione), zbliżenie piksel po pikselu (×4 / ×8 / ×16 — każdy kwadrat to piksel ekranu, krawędzie kabinetów złote; kliknięcie ekranu przesuwa zbliżenie), opis: ekran i kabinety, rozdzielczość i rozstaw pikseli (P2,6), materiał, skala (piksel w piksel / pomniejszony / powiększony — z podpowiedzią rozdzielczości materiału), przycięte brzegi, czarne pola, najmniejszy czytelny tekst (ok. 10 px ekranu) i odległość oglądania (1 m na każdy mm rozstawu pikseli). Bez rozdzielczości kabinetu — skala orientacyjna, bez zbliżenia.
- **Ułożenie** — Wypełnij (przycięte brzegi, jak dotąd), Dopasuj (cały materiał, czarne pola), 1:1 px, Skala [%] (100% — piksel materiału na piksel ekranu), przeciąganie materiału na ekranie, wyrównanie do rogów / krawędzi / środka, przesunięcie w pikselach ekranu. Lewy górny róg materiału zawsze na pełnym pikselu — 1:1 bez rozmycia.
- **„Zapisz ułożenie”** — materiał złożony w rozdzielczości ekranu na czarnym tle: grafika PNG do 4096 px (12 MB), wideo MP4 do 3840 px (CRM — w przeglądarce w trakcie odtwarzania, Mac — AVFoundation i Core Image, z obrotem z pliku). Wynik to zwykła grafika / wideo ekranu, więc widok, link dla klienta, telewizory powielające ekran i pliki wizualizatora pokazują dokładnie to samo. Oryginał i ułożenie zostają w parametrach (`source_image`, `source_video`, `source_w`, `source_h`, `layout_fit`, `layout_scale`, `layout_x`, `layout_y`) do zmiany ułożenia; „Wypełnij” bez przesunięcia przywraca oryginał. Nowa grafika albo wideo usuwa ułożenie.
- **„Pobierz w rozdzielczości ekranu”** — plik dla realizatora: grafika PNG w pełnej rozdzielczości ekranu (np. 3840 × 1152), wideo — złożone wideo z ekranu (po zapisie ułożenia).
- **Akceptacja klienta** — link dla klienta ma sekcję „Ekran LED — materiał i skala”: makieta każdego ekranu LED z materiałem (zbliżenie, opis skali) i „Akceptuję materiał i skalę” z imieniem i nazwiskiem (`/bridge/public/visualization-share/screens`; zapis w `visualizations.screen_approval` — kto, kiedy, skrót SHA-256 treści ekranów: sprzęt, kabinety, grafika / wideo, ułożenie). Zmiana ekranu po akceptacji (zapisana wizualizacja) — akceptacja przestaje obowiązywać: link prosi o nią od nowa, a makieta w edytorze pokazuje „Klient zaakceptował wcześniejszą wersję”. Strona sprzed zmiany nie zaakceptuje nowej wersji (inny skrót — „odśwież stronę”).

### Makieta ekranu — przerwy między ekranami, suwaki i strzałki w polach liczb (u497)

- **Przerwy między ekranami wspólnego obrazu** — gdy ekrany jednego wspólnego obrazu nie stykają się (np. dwa ekrany boczne metr od siebie), „Makieta ekranu” ma przełącznik „Uwzględnij przerwy między ekranami (X m)” (CRM i Mac; widoczny, gdy przerwa jest większa niż 1 cm). Włączony (`params.image_gaps` na ekranach zestawu): każdy ekran dostaje część obrazu ze swojego miejsca w przestrzeni — obraz jest ciągły dla widowni, a jego część w przerwie jest niewidoczna (jak kompozycja sceny w serwerze mediów); płótno obejmuje przerwy, np. 2 × 3 m z przerwą 1 m to 7 m — 2688 px w P2,6 zamiast 2304 px. Wyłączony — jak dotąd: ekrany obok siebie bez przerw (jak jedno wyjście procesora LED). Opis skali pokazuje „Przerwy między ekranami” (uwzględnione / pominięte, do X m), a rozdzielczość — „Rozdzielczość płótna (z przerwami)”. Przełącznik działa od razu w podglądzie; zapis ułożenia zapisuje go na ekranach (także przy „Wypełnij” bez przesunięcia — wtedy oryginał trafia na ekrany z przerwami). Widok 3D, link dla klienta i pliki wizualizatora dzielą obraz tak samo. Zmiana przerw zmienia treść akceptowaną przez klienta (skrót ekranów). Wideo z ekranu do pobrania — po zapisie ułożenia z nowymi przerwami. Zbliżenie piksel po pikselu wskazane w przerwie pokazuje najbliższy ekran.
- **Suwaki z polami** — skala [%] (suwak 1–400%, pole 1–1000%) i przesunięcie w prawo / w dół [px] (suwak ± szerokość / wysokość płótna, pole ± dwie) mają suwak i pole liczby obok siebie (CRM i Mac).
- **Pola liczb na Macu** — „−” / „+” obok pól i strzałki góra / dół z klawiatury, gdy pole ma fokus: zmiana o krok pola (z Shift — o 10 kroków), nowa wartość od razu w polu, kursor zostaje w polu (wszystkie pola liczb z „−” / „+” w aplikacji, także poza wizualizatorem; liczba wpisana, a jeszcze niezatwierdzona, jest punktem wyjścia). Pola położenia i wymiarów elementów wizualizatora oraz makiety ekranu używają nowego pola liczby (`NumberField`; z suwakiem — `SliderNumberField`), pozostałe dotychczasowych pól (`numberStepper`). W CRM pola liczb (`<input type="number">`) robią to same.

### Scenografia Gatsby: boki i góra nad ekranem, łączenie i rozłączanie (u523)

- Nowa grupa palety **„Scenografia”** (CRM i Mac). Jest w niej komplet **„Backdrop Gatsby — komplet (8 elementów)”** i pojedyncze elementy, każdy w wersji lewej i prawej (patrząc na scenę):
  - **bok B1** — płyta 110 × 300 cm (plik GATSBY-DEKOR-BACKDROP-1.dxf);
  - **bok B2 z łukiem** — 110 × 300 cm (…-2.dxf);
  - **bok B3 z łukiem** — 110 × 215,18 cm (…-3.dxf);
  - **góra nad ekranem** — 280 cm: 139,46 cm o wysokości 70 cm, dalej 50,27 cm (…-GÓRA-NAD-EKRANEM.dxf).
- **Kształty z plików DXF projektu, co do milimetra**:
  - łuk B2 i B3 to ta sama krzywa Béziera 109,84 × 84,72 cm z ramionami 60,66 cm (24 odcinki);
  - po lewej łuk jest w lewym górnym narożniku, po prawej — w prawym (od zewnątrz, jak w projekcie);
  - wyższa część góry nad ekranem jest od środka.
- **Nadruk Art Deco** z projektu SCENA-BACKDROP-1.ai: białe pasy po przekątnej i wzdłuż łuków, na B3 też złote pasy. Lewy i prawy element mają własny nadruk, bo w projekcie się różnią.
  - Zapis: trójkąty w milimetrach w `sceneryPrints.json`. W projekcie część pasów zasłaniają skrzynie i scena — odtworzono je z warstw pod spodem.
  - Pominięte, bo to nie nadruk płyt: kolumny na B1, lampy, scena, skrzynie z żarówkami i białe promienie nad górą (wychodzą poza obrys z DXF).
- **Kolory płyt jak w projekcie**: B1 i B2 złote (#c9b375), B3 grafitowe (#404041), góra szara (#58595b).
- **Panel elementu**:
  - „Element” (B1, B2, B3, góra) i „Strona” (lewy, prawy) — łuk i nadruk idą za stroną;
  - „Kolor płyty”;
  - „Grubość płyty” — domyślnie 2 cm (do potwierdzenia);
  - „Nadruk Art Deco z projektu”.
- **Komplet** stoi w środku widoku albo w miejscu upuszczenia, przodem do widowni (względem osi sceny). Na scenie stoi na jej wierzchu.
  - Układ: B3, B2, B1, miejsce na ekran 3,40 m, B1, B2, B3. W projekcie ekran ma 3,5 m i zachodzi po 5 cm za boki B1. Ekranu nie ma w komplecie.
  - Góra nad ekranem (dwie części, razem 5,60 m) stoi na wierzchu boków B1 (3 m).
  - Grupy: „Backdrop Gatsby” → „Bok lewy”, „Bok prawy”, „Góra nad ekranem”.
- **Łączenie i rozłączanie**:
  - rozłączenie — „Rozgrupuj”: najpierw rozdziela boki i górę, potem pojedyncze płyty;
  - łączenie — zaznacz dwa elementy (albo grupy) i kliknij ikonę łączenia: druga płyta dosuwa się krawędzią do pierwszej (fronty w jednej linii, ta sama wysokość podstawy), a góra nad ekranem staje na wierzchu boku. Lewa góra ustawia się lewym końcem równo z lewą krawędzią boku, prawa — prawym. Przy grupach łączą się najbliższe sobie płyty;
  - dosuwanie działa przy tym samym kierunku płyt (do 0,5°); przy innym kierunku łączenie robi samą grupę.
- **Kod**:
  - CRM: `visualizationScenery.ts`, `sceneryPrints.json`;
  - Mac: `VisualizationScenery.swift`, `VisualizationSceneryPrints.swift` (generowany);
  - cad-service: `scenery.py`, `data/scenery_prints.json`; rodzaj `scenery`, warstwa „Efekty i dodatki”.
- **Zgodność**:
  - siatki CRM i cad-service są zgodne co do wierzchołka (sprawdzone dla 16 wariantów);
  - kopie nadruku sprawdza `node scripts/ci/check-scenery-prints.mjs`; `--write` odtwarza kopię i plik Swift z JSON z CRM.
- Pliki wizualizatora pokażą scenografię dopiero po wdrożeniu cad-service. Starsza aplikacja na Macu nie otworzy scen ze scenografią.

### Dekor stojący „wnęka” w stylu Gatsby (u524)

- W palecie „Scenografia”: **„Gatsby — dekor stojący (wnęka)”** — wolno stojący element z pliku STOJĄCY DEKOR - WNĘKA-1.ai (rysunek 1:1). Jeden element, bez wersji lewej i prawej.
- **Trzy warstwy płyt, jedna przed drugą**:
  - z tyłu dwa czarne skrzydła;
  - przed nimi dwa złote pasy;
  - z przodu czarny środek: 100 cm szerokości w barkach na wysokości 200 cm, szczyt 220 cm, dół 59,6 cm.
  Całość ma 211,24 × 220 cm, a przy płytach 2 cm — 6 cm głębokości.
- **Z rysunku**:
  - dolne narożniki skrzydeł (na rysunku 8–9 mm poniżej reszty) stoją na podłodze;
  - prawe skrzydło jest na rysunku o 2,5 cm wyżej niż lewe — tak zostało.
- **Panel**: „Kolor płyt” (czarne, #1d1d1b), „Kolor pasów” (złote, #d3bb73 — kolor marki), „Grubość płyty” (każdej warstwy, domyślnie 2 cm). Nadruku i strony nie ma.
- **Łączenie** z bokami: bok dosuwa się do krawędzi dekoru (fronty w jednej linii). Dekor stawia się na podłodze albo na scenie.
- **Kod**: `SCENERY.stand` i `sceneryPanels` w `visualizationScenery.ts`, `SceneScenery.standPanels` i `panels` w `VisualizationScenery.swift`, `SCENERY["stand"]` i `panels` w `scenery.py`. Parametr `accent` — kolor pasów. Zgodność siatek co do wierzchołka sprawdzona dla 20 wariantów.

### Narożniki kratownicy — Corner Box i L 90°, złącza jak w Capture (u526)

- W palecie „Konstrukcje” → „Kratownica” (CRM, Mac):
  - **„Narożnik Corner Box”** — Stageworx ST34B-Box z magazynu: sześcian 29 × 29 × 29 cm, 12 rur Ø50 na krawędziach, w każdej ścianie 4 gniazda złączy ze sworzniami (łączy się z 6 stron), na ścianach diagonale;
  - **„Narożnik L 90°”** — Alustage AL34C21 (QUAD 290 2-way 90°, 500 × 500 × 290 mm): ramiona po 50 cm od zewnętrznej krawędzi, zgięcia rur ze spawem, w węźle słupki i diagonala, przy końcach ramion poprzeczki i gniazda złączy.
- **Karta z magazynu** — dobierana przy dodaniu (szukanie „corner” obok „Quadro”, także karty bez wymiarów) i liczona do listy sprzętu po sztuce. Bez karty narożnik stoi w scenie, ale nie liczy się do listy — panel to mówi i ma „Policz z magazynu”. Karta narożnika wybrana jako „Inny sprzęt” też staje się narożnikiem.
- **Panel**: rodzaj z wymiarami i sztukami w magazynie, przy L — „Ułożenie narożnika”: poziomo (rama), pionowo — ramię w dół (na wieżę), pionowo — ramię w górę; spód i wierzch nad podłogą. „Wysokość (środek węzła)” — środek przekroju w węźle.
- **Złącza** — każdy element kratownicy ma ściany złączy: rampa — dwa końce, wieża — wierzch (bez płyty 31 × 31) i spód (bez podstawy), Corner Box — 6 ścian, L — końce obu ramion.
- **Przyciąganie przy przesuwaniu** (jak w Capture) — element kratownicy przesuwany sam dosuwa się złączem do najbliższego wolnego złącza innej kratownicy (do 30 cm, w rzucie przy przesuwaniu po podłodze), z obrotem do 45°: rampa obraca się w linię ze ścianą narożnika, narożnik na wieży — w linię z jej przekrojem. Wieża zostaje na swojej wysokości (podłoga albo scena). Zajęte złącza nie przyciągają. Alt / ⌥ — bez przyciągania.
- **Szybkie łączenie** (ikona powiązania przy dwóch zaznaczonych) — najbliższa para wolnych, pasujących złączy: jedna jednostka (element z grupą) obraca się i dosuwa ścianą do drugiej, obie w jednej grupie. Zostaje jednostka z wieżą; gdy obie mają wieże albo żadna — przesuwa się mniejsza. Wieża nie zmienia wysokości — gdy jej wierzch nie trafia w narożnik, komunikat podaje różnicę („zmień odcinki wieży”). Gdy złącza nie pasują (np. L poziomo na wieży) — samo połączenie w grupę z informacją.
- **Bramka**: wieża → Corner Box albo L (ramię w dół) na wierzchu → rampa do boku narożnika → drugi narożnik → druga wieża. Rozstaw osi wież: rampa + 2 × 29 cm (Corner Box) albo rampa + 2 × 35,5 cm (L).
- **Lampa na narożniku** — szybkie łączenie stawia lampę stojącą na środku węzła, wiszącą — pod nim.
- **Odbicie symetryczne** L poziomo daje ten sam narożnik obrócony o 90° (ramiona po drugiej stronie osi).
- **Uproszczenia** — wymiary, rury i złącza z kart producentów, rozmieszczenie diagonali ze zdjęć kart; innych narożników (3-way, T, 45°) w magazynie nie ma, więc nie są modelowane.
- **Kod**:
  - CRM: `TRUSS_CORNER`, `trussCornerMeshes` w `visualizationStructures.ts`; `trussCornerOf`, `trussJoints`, `trussFit`, `trussSnap`, `trussLink`, `moveTrussUnit` w `visualizationScene.ts`; `TrussCornerPanel` w `VisualizationEditor.tsx`, przyciąganie w `VisualizationCanvas.tsx`;
  - Mac: `SceneStructures.trussCorner` (`VisualizationStructures.swift`), `VisualizationTrussJoints.swift` (`SceneTower.joints`, `snap`, `link`), `cornerTools` w `VisualizationEditorView.swift`;
  - cad-service: `truss_corner_parts` w `structures.py`, parametry `corner` i `plane` przy rodzaju `truss` (test `test_truss_corners`).
- **Zgodność** — siatki narożników w CRM i cad-service są zgodne co do wierzchołka (8 wariantów). Pliki wizualizatora pokażą narożniki po wdrożeniu cad-service; starsza aplikacja na Macu pokaże narożnik jako kratownicę w linii.

### Wieża na Corner Boksie z trawersami w przód i w tył (u528)

- **Po co**: wieża bez płyty — na dole Corner Box, z niego trawersy leżące na podłodze w przód i w tył, żeby wieża się nie kołysała.
- **Panel wieży** (CRM, Mac) → „Podstawa przy podłodze” → **„Corner Box + trawersy w przód i w tył”**:
  - Corner Box z magazynu (Stageworx ST34B-Box, 29 × 29 × 29 cm) stoi na podłodze, odcinki wieży zaczynają się na jego wierzchu — wieża jest o 29 cm wyższa niż sama suma odcinków;
  - **„Trawersy w przód i w tył (po 1 szt.)”** — odcinek Quadro 290 z magazynu: 0,75 / 1 / 1,5 / 2 m (od u535 także 0,5 m), domyślnie 1 m;
  - trawersy idą wzdłuż przodu elementu (oś „przód–tył” wieży); kierunek zmienia obrót wieży.
- **Lista sprzętu**: Corner Box — 1 szt., trawersy — 2 szt. karty odcinka tej długości. Przy wierszu odcinka stan magazynu liczy też trawersy (np. wieża 2 × 1 m i trawersy 1 m — 4 szt.). Bez karty w magazynie panel to mówi i ma „Policz z magazynu”.
- **Obrys** na rzucie: trawersy z boksem (np. przy 1 m — 229 × 29 cm). Złącze wieży u dołu jest zajęte przez boks — przyciąganie i szybkie łączenie działają tylko u góry.
- **Bryła**: boks i trawersy jak Corner Box i odcinki w kratownicy; sworznie złączy boksu tylko w ścianach z trawersami i odcinkiem, więc nic nie wystaje pod podłogę.
- **Kod**:
  - CRM: `TowerBase` (`corner`), `towerBaseThickness`, `TOWER_BOX_PINS`, `trussTowerMeshes(…, foot)` w `visualizationStructures.ts`; `TOWER_CORNER_BASE`, `TrussTower.foot`, `trussTowerBounds`, `trussTowerWarehouse`, sprawdzenie sceny (`foot_length`, `foot_id`) i `cadScene` (`foot`, `foot_catalog`) w `visualizationScene.ts`; panel w `VisualizationEditor.tsx`;
  - Mac: `towerCornerBase`, `towerBoxPins`, `trussTower(…, foot:)` w `VisualizationStructures.swift`; `SceneTower.foot`, `bounds`, `warehouse` w `VisualizationModels.swift`; wybór trawersów w `VisualizationEditorView.swift`;
  - cad-service: `base: corner`, `foot`, `foot_catalog` przy wieży (`geometry.py`), `tower_box_parts`, `truss_foot_parts`, `tower_base_thickness` (`structures.py`), test `test_truss_tower_corner_base`.
- **Zgodność** — siatki wieży na Corner Boksie w CRM i cad-service są zgodne co do wierzchołka (3 warianty). Starsza aplikacja na Macu pokaże taką wieżę na płycie aluminiowej, a cad-service przed wdrożeniem — bez boksu i trawersów (odcinki od podłogi).

### Dwie lampy na jednej płycie Gravity, sztyca do wyboru (u529)

- **Po co**: na jednej płycie Gravity WB stawiamy dwa Portmany P1 EVO. Przedni stoi na krótkiej sztycy Athletic SAT-3, tylny — w gnieździe zaraz za nim, na sztycy Gravity 240 cm (TLS P 431). Wysokości ustawia się osobno.
- **Płyta** WB 431 B ma 3 gniazda M20 (dane Adam Hall i karta magazynu): na środku, 21 cm za środkiem i jeszcze 20 cm w prawo. Lampa ze statywem stoi w środkowym gnieździe, a gniazda poza środkiem są za nią (od widowni).
- **Sztyca** (panel lampy „Na statywie Gravity”, CRM i Mac) — do wyboru, ze sztukami w magazynie:
  - Athletic SAT-3 — 0,76–1,16 m nad gniazdem (karta magazynu: gwint M20, rura 35 mm, zacisk śrubą);
  - Gravity SP 2332 B — 0,82–1,40 m;
  - Gravity TLS P 431 — 1,43–2,40 m.

  Nowa lampa na statywie dostaje sztycę dobraną do wysokości (jak dotąd SP 2332 B albo TLS P 431). Starsze sceny zostają przy doborze po wysokości („Gravity — dobór po wysokości”), dopóki nie wybierze się sztycy. Gdy wybrana sztyca nie ustawi wysokości lampy, panel to mówi.
- **Dwie lampy na płycie**: postaw obie lampy na statywach, przysuń je, zaznacz obie i kliknij ikonę powiązania. Niższa zostaje (sztyca w środku płyty), wyższa staje w wolnym gnieździe za nią (najpierw 21 cm za środkiem, potem drugie) — bez własnej płyty, obie w jednej grupie. Wysokości się nie zmieniają.
- **Panel tylnej lampy**: „Na płycie lampy …” — gniazdo (zmiana przestawia lampę do gniazda) i „Osobny statyw z własną płytą”. Lampa przesunięta poza gniazdo (np. bez grupy albo po obrocie przedniej) wraca do własnej płyty i panel podpowiada gniazdo.
- **Zasłanianie**: panel obu lamp podaje, o ile przednia zasłania tylną (wierzch przedniej nad spodem tylnej) albo jaki jest prześwit. P1 EVO na statywie ma 84,15 cm (rysunek producenta).
- **Lista sprzętu**: płyta (karta „Gravity WB”) liczy się raz na płytę, sztyce osobno (SAT-3, SP 2332 B, GTLSP431). Karty dobierają się same z magazynu (szukanie „Gravity” i „SAT-3”); bez karty panel mówi „… nie liczy się do listy sprzętu” i ma „Policz z magazynu”. Starsze lampy na statywach bez kart — jak dotąd poza listą.
- **Pliki wizualizatora** — przy wybranej sztycy płyta i sztyca to osobne części (z kartami — nazwy z kart), tylna lampa ma samą sztycę od wierzchu płyty przedniej. Starsze sceny — jak dotąd jedna część „Statyw Gravity …”.
- **Głośniki na statywie** — bez zmian (sztyca Gravity dobierana po wysokości).
- **Kod**:
  - CRM: `STAND_POLES`, `STAND_SOCKETS`, `standMeshes(top, pole, withPlate)` w `visualizationStructures.ts`; `standPoleOf`, `standSocketPoint`, `standHostOf`, `standGuests`, `standPlate`, `standLink`, `standCover`, `standCardKind`, `standWarehouse`, sprawdzenie sceny (`stand_pole`, `stand_base_id`, `stand_pole_id`, `stand_host`, `stand_socket`) i `cadScene` w `visualizationScene.ts`; `FixtureStandPanel`, szybkie łączenie i karty z magazynu w `VisualizationEditor.tsx`; `sceneItemSolids(…, plate)`;
  - Mac: nowy `VisualizationStandPlate.swift` (`SceneStand`), `Gravity.sat3`, `stand(top:pole:withPlate:)` w `VisualizationStructures.swift`, `fixtureStandTools` w `VisualizationEditorView.swift`, `loadStandCards` i szybkie łączenie w `VisualizationsStore.swift`;
  - cad-service: `STAND_POLES`, `stand_parts(top, pole, with_plate, with_pole)` w `structures.py`, parametry `stand_pole`, `stand_plate`, `stand_catalog`, `stand_pole_catalog` (test `test_stand_shared_plate`).
- **Zgodność** — siatki statywów w CRM i cad-service zgodne co do wierzchołka (7 wariantów); starsze statywy bez zmian.

### Akumulatorowy PAR SHEHDS 6x18W (u530)

- **Sprzęt**: SHEHDS 6x18W Wireless Battery Par (SHE-RCBaP0618F) — zamówiony 21.12.2026 w zestawie 8 albo 10 szt. ze skrzynią ładującą, jeszcze niedostarczony.
- **Migracja** `20261221200000_equipment_shehds_battery_par.sql` (uruchamia właściciel) dodaje kartę w magazynie (Oświetlenie → PAR LED) bez egzemplarzy — stan 0 szt. Egzemplarze dodaje magazyn przy przyjęciu dostawy; do tego czasu lampa jest w palecie wizualizatora, a lista sprzętu sceny pokazuje 0 w magazynie.
- **Dane karty** (strona produktu SHEHDS): 6 × 18 W RGBWA+UV, kąt 40°, 13,5 × 13,5 × 20 cm, 2,35 kg, akumulator 8800 mAh (4 h pełna jasność, 20 h jeden kolor, ładowanie 7–8 h), WiFi 2,4 GHz, pilot, DMX512 6/10 kanałów, RDM, IP44. Moc pusta — w pracy bez kabla, więc „Źródła prądu” liczą ją jako sprzęt bez poboru na karcie.
- **Wizualizator**: reflektor PAR stojący (uplight), 6 diod, kąt 40° — bryła PAR z wymiarów karty (jak SHEHDS 7 × 18 W), pochylenie na pałąku z panelu „Światło”.

### Reflektor profilowy Stairville RevueLED 150 Profile (u531)

- **Sprzęt**: Stairville RevueLED 150 Profile 3200K 26° (karta w magazynie, 2 szt.) — reflektor profilowy z nożami, LED 3200 K.
- **Migracja** `20261221210000_equipment_visual_revue_profile.sql` (uruchamia właściciel) dodaje wpis wizualizatora: „Projektor gobo”, podwieszony, kąt 26°. Na karcie szerokość (46,5 cm) i wysokość (36 cm) są zamienione względem instrukcji (360 × 465 × 643 mm). Wpis przypisuje wymiary odwrotnie, więc karta zostaje bez zmian.
- **Bryła** z instrukcji Thomann (W × H × D 360 × 465 × 643 mm) i zdjęć produktu (widok z boku z obrotu 360°, skala z długości 643 mm), niezależnie od wymiarów karty. Wizualizator rozpoznaje „RevueLED 150” i „Profile” w marce, modelu albo nazwie karty:
  - tył: obudowa Ø 196 mm z wentylatorem, wyświetlaczem i uchwytami u góry i u dołu;
  - środek: szyjka Ø 51 mm i korpus Ø 203–208 mm z 4 dźwigniami noży (z nimi 360 mm w poprzek);
  - przód: tubus Ø 167 mm z pokrętłami ostrości, rozszerzający się przód Ø 205 mm i kwadratowa ramka filtra 205 × 205 mm z otworem na soczewkę Ø 132 mm;
  - pałąk: płaskownik 40 × 6,7 mm, 246 mm szerokości, z piastami i pokrętłami blokady. Oś pochylenia leży 266 mm przed tyłem i 361 mm nad poprzeczką (465 mm minus korpus Ø 208 mm).
- **Pochylenie** z panelu „Światło” (−90…90°, 0° — soczewką poziomo w przód). Wisząca — poprzeczka pałąka w punkcie montażu. Stojąca — na poprzeczce; wysokość z dźwigniami noży: 54 cm poziomo, 74 cm soczewką w górę.
- **Obrys** na rzucie: 360 × 643 mm od tyłu do ramki filtra, względem osi pałąka (punktu montażu), więc przód wystaje 377 mm, a tył 266 mm.
- **Światło**: snop z otworu ramki filtra, soczewka Ø 132 mm, kąt z wpisu (26°).
- **Uproszczenia**: dźwignie noży to proste płytki (na zdjęciach — z uchem, każda pod innym kątem). Uchwyty z tyłu i pokrętła to bryły z wymiarów odczytanych ze zdjęć.
- **Kod**:
  - CRM: `REVUE_150`, `revueModel`, `revueHeight`, `revueMeshes`, `revueBeam` w `visualizationStructures.ts`; `isRevue`, obrys i wysokość w `visualizationScene.ts`; „Bryła z rysunku i zdjęć producenta” w bibliotece lamp (`FixtureLibraryTab.tsx`);
  - Mac: `SceneStructures.Revue150`, `revueModel`, `revueMeshes`, `revueBeam` w `VisualizationStructures.swift`; `isRevue`, obrys i wysokość w `VisualizationModels.swift`;
  - cad-service: `REVUE_150`, `revue_model`, `revue_height`, `revue_parts` w `structures.py`, wykrywanie w `geometry.py` (test `test_revue_150`).
- **Zgodność** — siatki w CRM i cad-service zgodne co do wierzchołka (5 ustawień, stojąca i wisząca). Starsza aplikacja na Macu i cad-service przed wdrożeniem pokażą zwykły projektor gobo z wymiarów (przypisanych we wpisie).

### Panel matrycowy Cameo Matrix Panel 3 WW (u532)

- **Sprzęt**: Cameo MATRIX PANEL 3 WW (CLMP3WW, karta w magazynie, 6 szt.) — panel 5 × 5 diod 3 W, 3300 K, kąt 40°, DMX 2/5/10/28 kanałów (w 28 — każda dioda osobno).
- **Migracja** `20261222110000_equipment_visual_cameo_matrix.sql` (uruchamia właściciel) dodaje wpis wizualizatora: „Lampa retro”, stojący, 25 komórek, kąt 40°. Wymiary karty są bez zamiany.
- **Bryła** z rysunku wymiarowego producenta (Adam Hall, rysunek 2D D001819), niezależnie od wymiarów karty. Wizualizator rozpoznaje „Matrix Panel 3 WW” albo „CLMP3WW” w marce, modelu albo nazwie karty:
  - panel 580 × 580 × 65 mm (instrukcja podaje 67 mm);
  - front z 25 otworami Ø 90 mm co 116 mm, w każdym odbłyśnik z diodą; głębokość odbłyśnika (40 mm) i jego dno — ze zdjęć producenta;
  - na każdym boku 2 zatrzaski do łączenia paneli (58 × 15 mm, 174 mm od środka boku);
  - z tyłu złącza, wyświetlacz i ucho do linki zabezpieczającej (położenie wyświetlacza i ucha — ze zdjęć);
  - pałąk z ceownika 40 × 10 × 2,5 mm, 613 mm szerokości. Przy panelu odgięty do płytki z hakiem na śrubę, z podkładką i pokrętłem z dźwignią (z pokrętłami 637,7 mm). Oś pochylenia w środku panelu, 33,5 mm za frontem i 341 mm od poprzeczki (z panelem 631 mm).
- **Pochylenie** z panelu „Światło” (−90…90°, 0° — frontem poziomo w przód). Stojący — na poprzeczce pałąka: 63 cm wysokości frontem w przód, 38 cm frontem w górę. Wiszący — poprzeczka w punkcie montażu (jak na zdjęciach producenta).
- **Obrys** na rzucie: 637,7 × 65 mm (z pokrętłami), od tyłu do frontu względem osi pałąka.
- **Światło**: 25 diod w odbłyśnikach (świecą dioda i — połową jasności — odbłyśnik, jak w lampie retro), snop ze środka frontu, kąt z wpisu (40°). Domyślna barwa „Biel ciepła” (zamiast „Żarówka” innych lamp retro). Kolejność diod dla Mavinci LIVE: rzędami od lewej górnej, patrząc na front wiszącego panelu. Tabela DMX producenta nie podaje rozmieszczenia diod — do sprawdzenia na panelu.
- **Uproszczenia**: odbłyśniki gładkie (na zdjęciach fasetowane). Omegi do kratownicy (2 w zestawie) nie są rysowane. Od u534 panele mogą być bez pałąka, łączone w ścianę (niżej).
- **Kod**:
  - CRM: `MATRIX_3WW`, `matrixModel`, `matrixHeight`, `matrixMeshes`, `matrixBeam` w `visualizationStructures.ts`; `isMatrix`, obrys i wysokość w `visualizationScene.ts`; `MATRIX_DEFAULT_COLOR`, `defaultLightColor(type, entry)` w `visualizationLights.ts`; „Bryła z rysunku i zdjęć producenta” w bibliotece lamp (`FixtureLibraryTab.tsx`);
  - Mac: `SceneStructures.Matrix3ww`, `matrixModel`, `matrixMeshes`, `matrixBeam` w `VisualizationStructures.swift`; `isMatrix`, obrys i wysokość w `VisualizationModels.swift`; `SceneLights.matrixColor`, `defaultColor(type, entry)` w `VisualizationLights.swift`;
  - cad-service: `MATRIX_3WW`, `matrix_model`, `matrix_height`, `matrix_parts` w `structures.py`, wykrywanie w `geometry.py` (test `test_matrix_3ww`).
- **Zgodność** — siatki w CRM i cad-service zgodne co do wierzchołka (5 ustawień, stojący i wiszący). Starsza aplikacja na Macu i cad-service przed wdrożeniem pokażą zwykłą lampę retro z wymiarów karty (25 komórek).

### Belka LED: leżąca, stojąca pionowo i na statywie (u533)

- **Mocowanie** belki LED (np. Pixel Bar RGBWA+UV 18) ma 4 opcje (CRM i Mac): „Wisząca”, „Leżąca” (dawna „Stojąca” — belka leży na podłodze na wspornikach), „Stojąca” (pionowo) i „Na statywie Gravity” (pionowo, statyw tuż za belką). Inne urządzenia — bez zmian (wisząca, stojąca, na statywie).
- **W scenie**: leżąca — `mount: standing` jak dotąd; stojąca — `mount: standing` + `upright: true`; na statywie — `mount: stand` (zawsze pionowo). Starsze sceny bez zmian (belki „stojące” to teraz „Leżąca”).
- **Bryła pionowa** — ta sama belka co leżąca (korpus, soczewki, wsporniki, pokrętła z wymiarów karty), obrócona: oś belki w pionie, soczewki w przód elementu.
  - Stojąca stoi na końcu (dolne pokrętło na podłodze); wysokość = długość belki + 2 × 22 mm (pokrętła), np. SHEHDS 98 cm → 1,024 m.
  - Na statywie: belka wisi przed sztycą — wierzch belki i sztycy na wysokości elementu („Wysokość wierzchu belki”), oś sztycy 30 mm za wspornikami, górny wspornik w uchwycie 30 mm na sztycy. Płyta WB 431 B pod sztycą.
  - Przy zmianie na „Na statywie Gravity” belka staje spodem 1 cm nad płytą statywu (z leżącej albo stojącej — od jej wysokości podstawy). Przy zmianie ze statywu na leżącą albo stojącą spód belki zostaje, gdzie był. Sztyca dobrana do wysokości jak dotąd.
- **Obrót**: suwak „Pochylenie” przy belce pionowej to „Obrót belki” — obrót wokół osi belki (0° — soczewkami w przód, dodatnie — w lewo, −90…90°). Światło z tych samych odcinków i diod (od dołu do góry).
- **Obrys** na rzucie: od tyłu wsporników do soczewek, w poprzek — stopka wspornika; na statywie — ze sztycą.
- **Płyta statywu**: belka na statywie ma zawsze własną płytę — nie łączy się z drugą lampą na jednej płycie (ikona powiązania tylko grupuje).
- **Kod**:
  - CRM: `fixtureMount`, `BAR_UPRIGHT`, `barUprightOf`, `barUprightHeight`, `barStandOffset`, `barUprightBounds`, `barMesh(…, upright)` i światło belki w `fixtureBeam` (`visualizationStructures.ts`); `BAR_MOUNTS`, `fixtureMounts`, `withFixtureMount`, `standShares`, obrys, wierzch, zapis (`upright`) i pliki (`upright` do cad-service) w `visualizationScene.ts`; sztyca za belką w `visualizationSolids.ts`; `mountPatch` w `VisualizationEditor.tsx`; „Obrót belki” w `VisualizationLightFields.tsx`;
  - Mac: `FixtureAim.mount`, `SceneStructures.Bar`, `bar(…, upright:)` i światło belki w `VisualizationStructures.swift`; obrys, wierzch i sztyca za belką w `VisualizationModels.swift`; `SceneStand.mounts`, `setMount`, `shares` w `VisualizationStandPlate.swift`; „Statyw Gravity” z palety w `VisualizationsStore.swift`;
  - cad-service: `BAR_KNOB`, `BAR_UPRIGHT`, `bar_upright_of`, `bar_upright_height`, `bar_stand_offset`, `_bar(…, upright)`, `fixture_mesh(…, upright)` w `structures.py`; `upright` i statyw za belką w `geometry.py` (test `test_bar_upright`).
- **Zgodność** — siatki belki w CRM i cad-service zgodne co do wierzchołka (16 ustawień: leżąca, wisząca, stojąca, na statywie × 4 kąty). Leżąca i wisząca — bez zmian względem poprzedniej wersji. Starsza aplikacja na Macu i cad-service przed wdrożeniem pokażą belkę pionową jako leżącą.

### Cameo Matrix: panele łączone w ścianę bez pałąka (u534)

- **Panel** (CRM i Mac, tylko przy karcie Cameo Matrix Panel 3 WW): „Na pałąku” (jak w u532) albo „Bez pałąka — panele łączone”. Bez pałąka: „Panele w poziomie” (1–20) i „Panele w pionie” (1–5 — według instrukcji Cameo najwyżej 5 paneli jeden nad drugim).
- **W scenie**: `matrix_wall: true`, `matrix_cols`, `matrix_rows` (brak — 1). Jeden element to cała ściana.
- **Bryła**: ten sam panel co na pałąku (obudowa, front z otworami, odbłyśniki, zatrzaski, tył), bez pałąka, ułożony jak wiszący. Panele co 580 mm, bez szczelin.
  - Stojąca — spód ściany na wysokości elementu; wisząca — wierzch ściany w punkcie montażu.
  - W edytorze ta sama siatka panelu w każdym miejscu ściany (instancje).
- **Bez pochylenia** — panele bez pałąka się nie pochylają; kierunek ustawia obrót elementu (suwak pochylenia znika, zostaje krótka uwaga).
- **Obrys** na rzucie: szerokość ściany × głębokość panelu.
- **Kolejność** paneli (diody dla Mavinci LIVE, adresy DMX): rzędami od góry, w rzędzie od lewej patrząc na front; w panelu — diody jak w wiszącym panelu.
- **Światło**: wszystkie diody paneli (25 na panel); snopy z siatki najwyżej 4 × 3 na froncie ściany (przy małej ścianie — po jednym na panel).
- **Lista sprzętu, moc, DMX**: każdy panel to sztuka karty (lista sprzętu i pobór mocy × panele). Adres DMX elementu to adres pierwszego panelu, kolejne idą po kolei — kanały elementu = kanały trybu z karty × panele (w patchu „(6 paneli po 28)”).
- **Pliki (cad-service)**: każdy panel osobno, z kartą; w MVR każdy panel to urządzenie z kolejnym adresem (adres elementu + numer panelu × kanały trybu).
- **Kod**:
  - CRM: `MatrixWall`, `MATRIX_WALL`, `matrixWallOf`, `fixtureUnits`, `matrixPieces`, `matrixPanel`, `matrixPanelMeshes`, `matrixWallPanels`, `matrixWallBeam`, `fixtureBeam(…, wall)` w `visualizationStructures.ts`; obrys, wierzch, zapis, lista sprzętu i pliki w `visualizationScene.ts`; panele w `visualizationSolids.ts`; światło w `visualizationLights.ts`; kanały w `visualizationDmx.ts` i `VisualizationDmx.tsx`; moc w `visualizationPower.ts`; „Panel” w `VisualizationEditor.tsx`; bez pochylenia w `VisualizationLightFields.tsx`;
  - Mac: `SceneStructures.Matrix3ww.Wall`, `wall`, `units`, `wallPanels`, `matrixPanel`, `matrixPanelMeshes`, `matrixWallBeam` w `VisualizationStructures.swift`; obrys, wierzch, panele i lista sprzętu w `VisualizationModels.swift`; `matrixWallTools` w `VisualizationEditorView.swift`; `VisualizationLights.swift`, `VisualizationDmx.swift`, `VisualizationPower.swift`, `VisualizationLightFields.swift`;
  - cad-service: `MATRIX_WALL`, `_matrix_panel`, `matrix_panel_parts`, `matrix_panel_mesh`, `matrix_wall_panels` w `structures.py`; panele w `geometry.py`; adresy w `export_mvr.py` (test `test_matrix_wall`).
- **Zgodność** — siatka panelu i położenia paneli w CRM i cad-service zgodne co do wierzchołka; panel na pałąku bez zmian. Starsza aplikacja na Macu i cad-service przed wdrożeniem pokażą jeden panel na pałąku.

### Kratownica pozioma z odcinków 2 / 1,5 / 1 / 0,75 / 0,5 m (u535)

- **Odcinki** Quadro 290: 2, 1,5, 1, 0,75 i (nowy) 0,5 m — w kratownicy poziomej i w wieży (także trawersy przy Corner Boksie).
- **Kratownica pozioma** (CRM i Mac): zamiast pola „Odcinki” (liczba odcinków z karty) — w panelu kratownicy sztuki każdej długości (0–30 szt., razem do 60 m) i stan magazynu przy każdej długości, nad nimi długość całej kratownicy.
  - W scenie `seg_2000`, `seg_1500`, `seg_1000`, `seg_750`, `seg_500` i karty `seg_…_id` — jak w wieży. Pierwsza zmiana zapisuje wszystkie długości i usuwa `count`.
  - Starsze kratownice (`count`) bez zmian: `count` odcinków z karty elementu, aż do pierwszej zmiany odcinków.
  - Kolejność: od jednego końca (−y elementu) najdłuższe; drugi koniec — obrót elementu o 180°.
- **Wszystko z długości odcinków**: bryły (każdy odcinek swojej długości, bez szczelin), obrys, złącza do łączenia kratownic (u526), horyzont na całej długości, przyciąganie lamp do kratownicy.
- **Lista sprzętu**: każda długość ze swojej karty (`seg_…_id`, bez wpisu — karta elementu tej długości). Odcinka 0,5 m nie ma w magazynie — rysuje się, ale nie liczy (przy długości: „brak karty w magazynie”).
- **Pliki (cad-service)**: `segments` z kartami odcinków; odcinek bez karty — wpis katalogu `quadro290-500` (jak w wieży).
- **Przełączenie na wieżę** zaczyna wieżę od jednego odcinka z karty (odcinki poziomej nie przechodzą); wieża → pozioma — 4 odcinki z karty, jak dotąd.
- **Kod**:
  - CRM: `TRUSS_SEGMENTS` (+ 0,5 m) w `visualizationStructures.ts`; `TRUSS_LINE_LIMITS`, `hasLineSegments`, `trussLine`, `trussLineLength`, `trussLineWarehouse`, obrys, złącza, horyzont, przyciąganie, zapis, lista sprzętu i pliki w `visualizationScene.ts`; odcinki w `visualizationSolids.ts`; odcinki w `TrussPanel` (`VisualizationEditor.tsx`);
  - Mac: `SceneStructures.towerSegments` (+ 0,5 m); `SceneTower.lineEach`, `lineMaxLength`, `hasLineSegments`, `line`, `lineLength`, `lineWarehouse` w `VisualizationModels.swift` (obrys, horyzont, przyciąganie, lista sprzętu, bryły); złącza w `VisualizationTrussJoints.swift`; `lineSegmentRow`, `setLineCount` w `VisualizationEditorView.swift`;
  - cad-service: `TRUSS_SEGMENTS` (+ 0,5 m) w `structures.py`, komunikat o trawersach w `geometry.py` (test `test_truss_line_segments`).

## Światła na żywo z Mavinci LIVE (Light Desk)

Mavinci LIVE (aplikacja Electron, Light DMX → „Wizualizacja i sieć”) importuje z wizualizacji urządzenia oświetleniowe z adresami
DMX (uniwersum i adres z „Adresy DMX”), położenie na rzucie (względem przedniej krawędzi sceny) i grupy — to patch i plan sceny
Light Desk. Potem nadaje co 100 ms wygląd urządzeń (jasność, kolor, pochylenie i obrót głów) na prywatnym kanale Realtime
`light-live:<id wizualizacji>` (migracja `20261214201707_light_live_channel.sql`; dostęp do kanału = dostęp do wizualizacji).
W edytorze przycisk „Na żywo z Mavinci LIVE” włącza światła w widoku i rysuje je z tych wiadomości (`visualizationLive.ts`,
`useLightLive.ts`): nic nie trafia do sceny, a do wyłączenia podglądu scena jest tylko do oglądania. W przeglądarce działa tylko
przy źródle Control One „Light Desk” i przez internet (Realtime, co 100 ms).

**Mac — na żywo lokalnie i programowanie (u501).** Aplikacja na Maca łączy się z Mavinci LIVE bezpośrednio w sieci lokalnej albo na
tym samym Macu (Mavinci Link — jak tablet: `ws://<komputer>:8790/link`, pierwsze połączenie z kodem z Mavinci LIVE → Ustawienia
aplikacji → Mavinci Link, potem token w pęku kluczy). Bez internetu, ok. 30 klatek/s, przy każdym źródle Control One (pokaz Mavinci,
MagicQ, Light Desk). Przycisk „Na żywo” w pasku narzędzi widoku włącza światła i panel „Mavinci LIVE” po prawej: połączenie
(zapamiętane komputery, „Szukaj w sieci”, „Ten Mac”, adres IP), liczba lamp tej wizualizacji w patchu Mavinci LIVE i źródło obrazu,
programator Light Desk — lampy zaznaczone w scenie są zaznaczone w Mavinci LIVE (te z elementem tej wizualizacji w patchu), jasność,
kolor (kolor bez jasności zapala lampę na 100%), pan/tilt, „Wyczyść”, „Zapisz CUE” (nowe CUE z zaznaczonych — pad Control One
w trybie Light Desk) — oraz lista CUE i sekwencji z GO / Stop. Sekwencje (kroki, chase) tworzy się w Mavinci LIVE → Light Desk.
Scena w magazynie się nie zmienia (światła tylko w widoku). Kod: `desktop/mac/.../Visualizations/MavinciLiveLink.swift` (połączenie,
strumień `light-live`, temat `light-desk`), `VisualizationLivePanel.swift`, nakładka świateł w `VisualizationCanvasView.swift`
(`sceneItems`). Po stronie Mavinci LIVE (repo quizgame): strumień `light-live` w `electron/Link/mavinci-link.ts` i `electron/main.ts`,
`src/link/lightDeskLink.ts`. Mobile: nie dotyczy — telefon nie ma wizualizatora 3D z tym trybem.

## Ograniczenia, które trzeba znać

- LibreDWG pomija część zaawansowanych obiektów nowszych wersji DWG. Odnośniki zewnętrzne (XREF) trzeba wcześniej związać w AutoCAD.
- Plan w PDF musi być wektorowy (nie skan). Warstwy to style kresek, więc ściany i warstwy do wizualizacji wybiera się z podglądu warstw. Skala wymaga opisanych wymiarów z kreskami 45° — inaczej podaje się ją ręcznie.
- MAPP 3D nie przyjmuje polilinii, łuków, okręgów ani bloków. Dlatego eksport ma wyłącznie odcinki, a głośniki wstawia się w MAPP 3D ręcznie z tabeli.
- Grona: rama i skok skrzyń są sprawdzone w MAPP 3D tylko dla LINA z ramą MG-MINA forward przy kątach 0°. Kąty z łączników i pochylenie systemu (u396) warto raz porównać z MAPP 3D — oś obrotu między skrzyniami może tam leżeć kilka milimetrów od przedniego sworznia. Kąt górnej LINA pod ramą idzie do MAPP 3D jako pochylenie systemu, więc rama w MAPP 3D jest pochylona, a na scenie wisi poziomo. Podwieszenia głośników bez ramy w katalogu idą skrzynia po skrzyni („Front of Loudspeaker”).
- Sale łączone: obrys każdej części sali musi być wypukły (z niego jest powierzchnia predykcji), a części łączą się tylko ścianami przesuwnymi. Wysokość całej sali jest jedna — największa znana z wybranych części.
- Rzut sali i układ sal (u412): wizualizator czyta tylko rysunki wektorowe (DXF, DWG, PDF z CAD) — zdjęcie albo skan rzutu z materiałów sali zostaje materiałem, a sala wchodzi do układu jako prostokąt z wymiarów. Sala z wymiarów jest prostokątem (bez wnęk i słupów — te narysuje się w trybie „Sala” wizualizacji albo da rzut sali). Ściany przesuwne są tylko na stykach prostych krawędzi (łuk nie tworzy styku).
- Powierzchnie do predykcji to płaskie strefy na podłodze sali (bez balkonów i podwyższeń widowni). Podział na widownię siedzącą i stojącą wynika z parkietu w scenie — inny układ trzeba na razie poprawić w MAPP 3D.
- Grafika na ekranie w plikach (GLB, USDZ, widoki, MVR) to mozaika 120 kratek na dłuższym boku w 48 kolorach — wystarczy do pokazania układu i kolorów, drobny tekst będzie nieczytelny. Pełna jakość jest w edytorze (CRM, Mac).
- Kompozycje dekoracji to bryły z szablonów (proporcje ze zdjęć sprzętu), nie skany — wazon czy świecznik w podglądzie jest podobny, ale nie identyczny. Pióra w podglądzie i plikach są pełnymi pasami z frędzlami (bez tekstury puchu). Wizualizator kopiuje bryłę kompozycji na każdy stół — USDZ całej sceny rośnie o ok. 1–1,5 MB na stół z kompozycją.
- Lampy retro i belki LED (u414) to bryły uproszczone z wymiarów karty (bez uchwytów, przewodów i napisów); wizualizator sprzed wdrożenia u414 rysuje je w plikach jak głowę ruchomą.
- Światła (u413) to podgląd wyglądu, nie symulacja fotometryczna: jasność i kąt są umowne (bez danych fotometrycznych z kart sprzętu), nie ma cieni (stół nie zasłania światła), a na Macu plama na podłodze i ścianie jest rysunkiem nad nawierzchnią. Pliki wizualizatora (GLB, USDZ, widoki, MVR) nie mają świateł — tylko ustawienie głowic.
- Zastępczy GDTF niesie tylko nazwę typu. Kanały DMX i geometrię urządzenia daje biblioteka Capture po dopasowaniu.
- Capture nie wczytuje plików GDTF i nie pozwala budować własnych urządzeń. Typ, którego nie ma w bibliotece, trzeba przy imporcie zastąpić urządzeniem z biblioteki (także ogólnym, z biblioteki generycznej) albo zgłosić brak na library@capture.se. Wybrany zamiennik zapisujemy w katalogu (`capture.gdtf_manufacturer` / `capture.gdtf_name`, tryb: `capture.dmx_mode` / `capture.dmx_channels` — Capture czyta nazwę trybu i liczbę kanałów z GDTF w MVR).
- „Anuluj” w oknie „Identyfikuj urządzenia” przerywa import — Capture pokazuje wtedy „Wczytywanie nie powiodło się”.
- Od Capture 2025 ręczne identyfikacje z importu MVR są zapamiętywane, więc typ wskazany raz (np. K10) przy kolejnych importach dopasowuje się sam. Mavinci ma licencję Capture 2026 Solo (odblokowana 2026-12-05 na MacBooku; aplikacja to Capture 2026.1.8, choć w systemie nazywa się „Capture 2024”). Bez licencji Capture działa jako Demo (bez zapisu, sesja do 90 minut).

## Uchwyt U MUB-MINA/LINA podwieszony (u537)

LINA w ustawieniu „Podwieszony” ma teraz w „Uchwyt LINA” oprócz jarzma MYA także uchwyt U MUB-MINA/LINA (CRM, Mac, `meyer.py`). Uchwyt odwrócony —
płyta na górze w punkcie elementu (wysokość = spód sufitu / konstrukcji), boki w dół, skrzynie pod nim; śruby w punktach górnej skrzyni (od jej
wierzchu). Geometria to układ z podłoża odbity w pionie (`hardwareRig`: z → −z, pochylenie → −pochylenie), bryły `ubracket-hung`
i `ubracket-hung-back`, rysunek z boku — uchwyt nad skrzynią, wiersz „Uchwyt U (podwieszony)”.

Meyer Sound „QuickFly Rigging”: podwieszony uchwyt unosi do pięciu LINA, z kratownicy na obejmie (C-clamp) — do dwóch (powyżej dwóch
ostrzeżenie, powyżej pięciu — drugie). Jedna LINA: szczelina z przodu (maksymalny downtilt) płynnie od 0° do −20°, szczelina z tyłu (obrócony,
maksymalny uptilt) od +10° do −10° — razem od +10° do −20° (obrót uchwytu automatycznie przy pochyleniu w górę). Kilka LINA — tylko
+10°, 0°, −5°, −10° i −20° (otwory; szczeliny Meyer Sound nie zaleca przy kilku skrzyniach). Testy: `tests/meyer-mub-hung.test.mts`,
`cad-service/tests/test_cad.py::test_mub_hung`.


## Lista sprzętu z „Przelicz” → checklista eventu i kalkulacja (u538)

- **Zapis przy „Przelicz”** — przeliczenie zapisuje w `visualizations.build.equipment` listę użytego sprzętu z magazynu (karta, nazwa,
  sztuki, stan w magazynie w chwili przeliczenia — `sceneEquipmentCounts`, te same sztuki co „W scenie”: skrzynie, kabinety LED, odcinki
  kratownicy, podesty, statywy, nakrycia, kompozycje) z zakresem: nazwa wizualizacji, obiekt i części sali. Panel wizualizacji
  (CRM) pokazuje „Lista sprzętu (z „Przelicz”)” z datą i ostrzeżeniem, gdy scena zmieniła się od zapisu. Starsze przeliczenia —
  lista z tabeli „Magazyn” wizualizatora (`build.summary.magazyn`). Logika: `src/lib/CRM/visualizations/visualizationEquipment.ts`.
- **Event → Sprzęt → „Pobierz z wizualizacji”** (CRM i Mac) — okno z wizualizacjami eventu (przypiętymi wprost, przez ofertę eventu albo
  zapytanie, z którego powstał), ich listami i ostrzeżeniem „scena zmieniona po ostatnim Przelicz”. Zaznaczone trafiają do sprzętu
  eventu, czyli do checklisty: brakujące pozycje dochodzą, istniejące dostają co najmniej tyle sztuk, ile wymaga wizualizacja,
  w granicach dostępności (braki — jak przy imporcie z kalkulacji, do rozwiązania na liście). Kilka wizualizacji (kilka sal) — sztuki się
  sumują. Serwer: `eventEquipment.ts` (`visualizations`, `importVisualization`, wspólne `syncSelections` z importem z kalkulacji).
- **Kalkulacja → „Z wizualizacji”** (CRM i Mac, kalkulacje eventu i zapytania) — ten sam wybór; sprzęt wchodzi jako pozycje z magazynu
  (kategoria Sprzęt, źródło „warehouse”) z ceną wynajmu za dzień, poborem i wagą z karty, opisem „Z wizualizacji: …” i liczbą dni jak
  większość sprzętu w kalkulacji. Pozycja, która już jest, dostaje tyle sztuk, ile wymaga wizualizacja (nie mniej niż ma) — ponowne
  dodanie nie dubluje. Przed dodaniem edytor zapisuje zmiany. Serwer: `eventCalculations.ts` (`visualizations`, `importVisualization`).
  Zaakceptowana kalkulacja i tak trafia do sprzętu eventu przez „Importuj z kalkulacji”.
- Testy: `tests/visualization-equipment.test.mts`.

## Podkładka transparentna i kolor kulek (u539)

W nakryciu stołu podkładka pod talerz ma dwa nowe ustawienia (CRM, Mac, wizualizator `tableware.py`):
- **Transparentna** (`charger_clear`) — półprzezroczyste szkło akrylowe (`#e3ecf0`, krycie 35%); kolor podkładki wtedy znika z panelu.
- **Kolor kulek** (`charger_bead_color`) przy wyglądzie „Z kulkami na rancie” — kulki są osobną częścią (rola `bead`); domyślnie czarne.

Wybór karty z magazynu ustawia to z nazwy (`chargerFromCard`):
- kolor tuż przy słowie „kulki” / „perły” to kolor kulek („Podstawka plastikowa pod talerz – czarne kulki” → złota z czarnymi kulkami);
- „transparentna”, „przezroczysta”, „akryl” → podkładka transparentna („… transparentna – złote kulki” → transparentna ze złotymi kulkami).

Zapis w MVR / GLB — kulki osobnym kolorem, podkładka transparentna z kanałem alfa. Test `test_charger_beads_and_clear`.

## Bufet: bemary jak bemary, ekspres do kawy, szklanki, patery z ciastem (u540)

Stół bufetowy (CRM, Mac, wizualizator, Mavinci LIVE) ma bryły z wymiarów typowych wyrobów HoReCa zamiast prostopadłościanów:
- **bemar prostokątny GN 1/1**: 630 × 360 mm, wys. 310 mm — stelaż na nóżkach, wanna, pojemnik GN z rantem, pokrywa łukowa
  z czarnym uchwytem, dwa palniki;
- **bemar okrągły**: Ø 460 mm, wys. 310 mm — trzy nóżki, wanna, pokrywa kopułowa z gałką, palnik;
- **ekspres do kawy** (pole „Ekspres do kawy”, `coffee`): ekspres automatyczny jak Jura GIGA X8 Professional, 320 × 420 × 600 mm —
  obudowa, ekran, wylewka, ociekacz, pojemnik na ziarna i dwie filiżanki; przodem w +x elementu;
- **szklanki** (`glasses`, 0–60): szklanka Krosno Pure 300 ml, rzędy co 85 mm w poprzek blatu;
- **patery z ciastem** (`cakes`, 0–8): patera Ø 320 mm na nóżce z ciastem Ø 220 mm (biszkopt i polewa).

Układ wzdłuż blatu (`buffetLayout`): ekspres, szklanki, bemary, patery — w równych odstępach. Gdy się nie mieszczą
(94% długości), wszystkie bryły maleją jednakowo, jak wcześniej bemary przy krótkim bufecie. Do wizualizatora wyposażenie idzie jako
`prop` z `params.ware` (`tableware.buffet_ware_mesh`). Testy: `test_buffet_ware`.

## Linia odniesienia: warstwa „Linia”, widoczna i przeciągana na widoku (u541)

- **Warstwa „Linia”** na pasku widoku (obok „Prąd”, „Światła”, „Predykcja”) — włącza i wyłącza linię odniesienia (zapamiętane w przeglądarce
  / na Macu). Włączona bez linii — od razu wskazanie miejsca: kliknięcie przy ścianie (do 1,5 m) kładzie linię na ścianie, kliknięcie gdzie
  indziej — linię 4 m równoległą do frontu sceny (prostopadłą do osi symetrii, sala w stronę widowni).
- **Widoczna:** pas ok. 6 cm (turkusowy), strzałka w stronę sali i podpis „Linia odniesienia”. Zaznaczona — złota, z okręgami na końcach.
- **Kliknięcie linii** zaznacza ją (zaznaczona linia ma pierwszeństwo przed elementami; niezaznaczona — gdy pod kursorem nie ma elementu).
  Przeciągnięcie — przesunięcie równoległe co 5 cm (Alt / ⌥ — 1 mm); przeciągnięcie końca — obrót i długość (Shift — kierunek co 15°,
  podpowiedź „Linia: X m, kierunek Y°”). Klawisze: Esc — odznacz, Delete / ⌫ — usuń, ↑ ↓ — przesuń o 5 cm (Shift — 1 cm).
- **Panel linii** (nad widokiem w CRM, w inspektorze na Macu): kierunek [°], długość [m], „Przesuń w stronę sali” −5 / +5 / +50 cm,
  „Odwróć stronę sali”, „Do ściany”, „Usuń linię”, „Gotowe”. W panelu „Sala” — „Edytuj na widoku”.
- Kod: `referenceShifted`, `referenceWithEnd`, `referenceRotated`, `referenceScaled`, `referenceFlipped`, `referenceThrough`,
  `referenceSegmentDistance` (`visualizationScene.ts`) = `SceneReferenceLine` (`VisualizationModels.swift`). Zapis bez zmian (`scene.reference`).

## Przesuń i obróć całość: zaznaczenie albo grupa o podaną wartość (u554)

- Panel „Zaznaczenie” (CRM — po prawej, Mac — inspektor; z prawem edycji): **„Przesuń całość o [m]”** (domyślnie 0,5) i przyciski
  jak strzałki — ← w lewo, → w prawo, ↑ do góry rzutu, ↓ do dołu rzutu (te same kierunki co klawisze strzałek) oraz **Wyżej** / **Niżej**
  (jak PageUp / PageDown; stoły, scena, krzesła, parkiet itp. mają stałą wysokość — zostają, gdy zaznaczone są same takie elementy,
  przyciski są wyłączone). **„Obróć wokół środka o [°]”** (domyślnie 15) — przeciwnie do wskazówek zegara (jak R) albo zgodnie (jak Shift+R).
  Pod spodem: środek zaznaczenia (X, Y) i najniższa wysokość. Układ elementów w zaznaczeniu się nie zmienia; zablokowane — komunikat.
- **Środek obrotu** (R, Shift+R, panel; kilka elementów) to środek najmniejszego okręgu, w którym mieści się obrys zaznaczenia — przy
  obrocie się nie przesuwa: 3 × 15° daje to samo co 45°, obrót tam i z powrotem wraca na miejsce (środek prostokąta obrysu przesuwał się
  przy obrocie niesymetrycznego układu). Dla układu symetrycznego (np. kratownice na krzyż) — środek obrysu jak dotąd.
- Przycisk „Obróć o 90°” w panelu zastąpiony obrotem o podany kąt (w menu pod prawym przyciskiem zostaje).
- Kod: `moveSelection`, `selectionPlacement`, `selectionPivot`, `liftableCount` (`visualizationGroups.ts`), `SelectionMove`
  (`VisualizationEditor.tsx`) = `SceneGroups.move` / `placement` / `pivot` (`VisualizationGroups.swift`), `moveSelection(dx:dy:dz:)`,
  `selectionPlacement`, `liftableCount` (`VisualizationsStore.swift`), `SelectionMoveTools` (`VisualizationEditorView.swift`). Zapis bez zmian.

## Plakaty 2 × 3 m z tunelami na rurki 35 mm (u557)

- **Paleta** „Scenografia” → „Plakaty 2 × 3 m”: plakat na statywach Gravity, plakat podwieszony, „Rząd 2 / 3 / 4 / 5 plakatów (wspólne
  statywy)” — rząd w grupie, fronty do sali (jak komplet scenografii), sąsiednie plakaty dzielą statyw na styku (N + 1 statywów).
- **Grafika** jak na ekranie: przeciągnięcie pliku na plakat, menu „Wgraj grafikę…” albo panel; wypełnia cały front 2 × 3 m (przycięta
  do proporcji frontu). Przyjmuje też **PDF z drukarni** z jednym obrazem JPEG w środku (np. Disco-1.pdf 2000 × 3000 mm) — CRM wyjmuje
  obraz z pliku (`pdfPicture` w `visualizationsApi.ts`), Mac rysuje pierwszą stronę (`SceneGraphicFile.pdfPicture`). Wspólny obraz
  na kilka zaznaczonych plakatów — jak na ekranach (u461).
- **Bryła** (te same liczby w CRM, na Macu i w plikach wizualizatora): tkanina 1 mm, front w +x, `z` elementu — górna krawędź; tunele
  u góry i u dołu za tkaniną z wycięciami 5 cm przy krawędziach, w nich rurki Alustage Ø 35 mm na całą szerokość (dolna obciąża plakat).
  Na statywach: na każdym końcu górnej rurki obejma obrotowa 35 mm (dwie obejmy plecami, szerokość 30 mm, rozstaw osi 64 mm — typowe
  wymiary, np. Doughty Atom 35 mm; obejma dochodzi do tyłu tkaniny, wystaje 5 mm nad plakat), pod nią przedłużka 50 cm Ø 35 mm z tuleją
  (karta „Przedłużka do sztycy dystansowej”), sztyca Gravity TLS P 431 i płyta WB 431 B — oś sztycy 88,5 mm za frontem, na krawędzi
  plakatu. Statyw ustawi górną krawędź od 1,95 do 2,92 m (TLS P 431 1,43–2,40 m nad płytą); plakat 3 m przy najwyżej podniesionych
  statywach leży dołem 8 cm na podłodze. Nowy plakat: na statywach 2,91 m, podwieszony 3,2 m.
- **Panel**: format (szerokość, wysokość, 0,5–6 m), „Górna krawędź”, mocowanie, „Statyw z lewej / z prawej” (patrząc na front; bez
  statywu — wspólny z sąsiednim plakatem), sztyca TLS P 431 i zakres górnej krawędzi (uwaga, gdy sztyca nie ustawi wysokości), dół
  plakatu („leży na podłodze …”), karty statywu („Policz z magazynu”). Plakaty na scenie — statywy od jej wierzchu (`standSupport`).
- **Łączenie**: zaznacz dwa plakaty (albo rzędy) i kliknij ikonę łączenia — plakat dosuwa się krawędzią (fronty w linii, górne krawędzie
  równo), oba na statywach — wspólny statyw na styku. Rozłączenie — „Rozgrupuj” (statyw włącza się w panelu).
- **Lista sprzętu**: na każdy statyw płyta Gravity WB, sztyca TLS P 431 i przedłużka (karty z magazynu, szukanie „Gravity” i „Przedłużka”).
  Plakat, rurki i obejmy nie mają kart w magazynie — poza listą. W plikach wizualizatora płyta, sztyca i przedłużka to osobne części
  z kartą; tkanina z grafiką i „Rurki 35 mm i obejmy” — osobno.
- **Kod**: `visualizationBanner.ts` (`BANNER`, `bannerOf`, `bannerMeshes`, `bannerStands`, `bannerStandRange`, `bannerPoleLength`,
  `bannerFootprint`, `bannerRow`, `bannerLink`), rodzaj `banner` w `visualizationScene.ts` (sprawdzenie sceny, `bannerWarehouse`, `cadScene`,
  `standCardKind` — `ext`), `sceneItemSolids` (tkanina — pierwsza bryła pod grafikę, `standMeshes` pod przedłużkami), `BannerPanel`,
  `insertBannerRow`, szybkie łączenie w `VisualizationEditor.tsx`; Mac: `VisualizationBanner.swift` (`SceneBanner`), `bannerTools`,
  `insertBannerRow`, `bannerCardPatch`; cad-service: `banner.py`, rodzaj `banner` (warstwa „Efekty i dodatki”), test `test_banner`.
  Siatki CRM ↔ wizualizator zgodne co do wierzchołka (5 wariantów).


## Spadająca gwiazda: gwiazda, ogon i dwie podstawy jako jeden dekor (u558)

- **Paleta** „Scenografia” → „Spadająca gwiazda”: „Spadająca gwiazda — ogon w lewo” (jak na zdjęciu karty ogona) i „— ogon w prawo”
  (odbita). Jeden element sceny (`scenery`, `piece: falling-star`) z trzech kart magazynu: „Gwiazda złota – pięcioramienna”, „Ogoń
  spadającej gwiazdy” i „Podstawa stabilizująca do gwiazdy- złota” (dwie sztuki).
- **Bryła** (te same liczby w CRM, na Macu i w plikach wizualizatora), płyty 1 cm jak na kartach, kolor #ba9036 (ze zdjęć kart):
  - ogon 121 × 139 cm z karty — obrys ze zdjęcia karty wypoziomowany po dolnej krawędzi (47 punktów, trójkąty przodu i tyłu zapisane
    obok obrysu), stoi na podłodze, warstwa z tyłu;
  - gwiazda 125 × 125 cm z karty — pięć ramion, wierzchołki wewnętrzne na 0,425 promienia (jak na zdjęciu; gwiazda foremna ma 0,382),
    przed ogonem, przykręcona środkiem 12 cm pod środkiem ściętego końca ogona, na jego osi (ścięty koniec chowa się za gwiazdą);
    na froncie trzy rowki 6 mm równoległe do krawędzi, osie 4,2, 7,2 i 10,2 cm od krawędzi, w kolorze płyty przyciemnionym do 55 %;
  - dwie podstawy 60 × 11 cm (narożniki r 2 cm) w nacięciach u dołu ogona, 14 i 61,6 cm od jego lewego końca — prostopadle do ogona,
    po 30 cm z przodu i z tyłu.
  Całość 166,54 × 190,7 cm, na rzucie 60 cm w głąb (podstawy).
- **Panel**: element, „Ogon w lewo / w prawo”, kolor płyt, grubość płyt (domyślnie 1 cm), wymiary; „Na liście sprzętu: gwiazda, ogon,
  podstawa × 2”, brakujące karty — „Policz z magazynu”.
- **Lista sprzętu**: gwiazda × 1, ogon × 1, podstawa × 2 na każdy dekor (karty z magazynu przy dodaniu, szukanie „gwiazd”, w parametrach
  `star_id`, `tail_id`, `base_id`). Gdy w magazynie powstanie jedna pozycja na cały dekor (karta „Spadająca gwiazda…” z tymi elementami
  w składzie), nowy dekor dostaje ją w `set_id` i liczy się tylko ona (elementy składu liczy okno komponentów eventu). W plikach
  wizualizatora ogon, gwiazda z rowkami i każda podstawa to osobne części z kartą (`tail_catalog`, `star_catalog`, `base_catalog`;
  cały dekor — `set_catalog` na ogonie).
- **Kod**: `visualizationFallingStar.ts` (`FALLING_STAR`, `fallingStarStar`, `fallingStarTail`, `fallingStarInset`, `fallingStarGrooves`,
  `fallingStarBase`, karty: `fallingStarCardKind`, `fallingStarCardsOf`, `fallingStarWarehouse`, `fallingStarCardPatch`), element
  `falling-star` w `visualizationScenery.ts` (`sceneryPanels`, `sceneryFootprint`, `fallingStarExtras`), sprawdzenie sceny, lista sprzętu
  i `cadScene` w `visualizationScene.ts`, `SceneryPanel` i `loadStarCards` w `VisualizationEditor.tsx`; Mac: `VisualizationFallingStar.swift`
  (`SceneFallingStar`), `VisualizationScenery.swift`, `sceneryTools`, `loadStarCards`; cad-service: `falling_star.py`, `scenery.py`
  (`FALLING_STAR_PARTS`, `scenery_parts(spec, only)`), test `test_falling_star`. Siatki CRM ↔ wizualizator zgodne co do wierzchołka
  (4 warianty).
- **Do potwierdzenia**: na karcie gwiazdy 125 × 125 cm, a na zdjęciach jest szersza niż wyższa (ok. 125 × 119 cm); ogon na zdjęciu karty
  po wypoziomowaniu dołu ma proporcje ok. 1 : 1, a karta mówi 121 × 139 cm — w wizualizacji wymiary z kart. Miejsce przykręcenia gwiazdy
  (12 cm pod ściętym końcem ogona) — ze zdjęcia dekoru na sali.

## Bawiący się goście: symulacja parkietu dla zadeklarowanej liczby osób (u559)

- **Paleta** „Scena i parkiet” → „Bawiący się goście”. Upuszczone na parkiet (rodzaj „Parkiet”) zajmuje cały parkiet i staje na jego
  płycie (2 cm); poza parkietem — prostokąt 6 × 6 m. Element: prostokąt parkietu (`length` × `width`, środek w x, y elementu) i `count`
  osób (1–600). Pola: „Osoby na parkiecie”, „Długość parkietu”, „Szerokość parkietu”; w panelu „Kobiety”, „W parach”, „W grupach” [%]
  (domyślnie 50 %, 40 %, 35 %; reszta solo), „Ułóż inaczej” (inne losowanie, `seed`), „Na cały parkiet” (parkiet pod środkiem elementu).
- **Kto i jak się bawi**: pary kobieta + mężczyzna przodem do siebie — trzymanie taneczne (38 cm: jego lewa dłoń trzyma jej prawą w górze,
  prawa na jej plecach, jej lewa na jego ramieniu) albo wolny taniec (32 cm: on z dłońmi na jej talii, ona z dłońmi na jego ramionach);
  rozproszone grupy po 3–6 osób w kole przodem do środka; reszta solo w miejscu. Postawy solo: ręce w górze, pięść w górze, klaskanie,
  kołysanie, „disco point”, krok z wymachem rąk. Kobiety w sukienkach do kolan (70 %) albo w spodniach; kolory ubrań z palety.
- **Wzrost**: kobiety średnio 168 cm, mężczyźni 182 cm, odchylenie 4 cm (suma 12 losowań), najwyżej ±10 cm, do centymetra — pojedynczy
  mężczyźni ok. 190 cm (ok. 5 % mężczyzn ma 189–192 cm: przy 20 mężczyznach na parkiecie zwykle jeden). Postać ze sceny (178 cm) w skali wzrostu.
- **Rozstawienie**: każda osoba, para i grupa to koło — ciało 22 cm od osi osoby i przestrzeń osobista do 25 cm więcej (grupa w ścisku
  zacieśnia koło); przestrzeń dobrana z gęstości (koła do połowy parkietu), losowe miejsca bez nachodzenia, po 60 próbach bez miejsca —
  przestrzeń mniejsza o 2,5 cm; bez miejsca przy samych ciałach (180 prób) — osoby poza parkietem. Losowanie deterministyczne
  (mulberry32 z ziarna) — w CRM i na Macu ten sam układ. Przykład 6 × 6 m: 40 osób — swobodnie (przestrzeń 60 %), 80 — bez przestrzeni
  osobistej, ok. 100–105 to granica, przy 120 nie mieści się kilkanaście osób.
- **Pod panelem**: „Parkiet 36 m² · 0,9 m² na osobę · 8 par, 3 grup (14 os.), 10 solo · 20 kobiet, 20 mężczyzn”, wzrost (zakres i średnia
  kobiet i mężczyzn), „Nie mieści się N z M osób — parkiet za mały” albo „Bardzo ciasno — bez przestrzeni osobistej”.
- **Bryły**: obrys parkietu na podłodze (pasy 3 cm, 6 mm, złoty) i postacie — wspólna siatka postawy (178 cm) w skali wzrostu (instancje
  z `mesh.scale` w CRM, `meshScale` na Macu), ubranie w kolorze osoby. Pliki wizualizatora: CRM przysyła gotową listę osób (`people`),
  każda osoba osobną częścią (siatka w skali wzrostu), warstwa „Parkiet”.
- **Kod**: `visualizationDancers.ts` (`DANCERS`, `dancersOf`, `dancersLayout`, `dancersTop`, `danceFloorFit`, `dancersCad`),
  `visualizationPeople.ts` (`DANCE_POSES`, `dancerMeshes`, `figure(…, dressed)`), rodzaj `dancers` w `visualizationScene.ts` (paleta,
  pola, sprawdzenie sceny, `cadScene`), `sceneItemSolids`, `sceneGl.ts` (skala siatki), `DancersPanel` w `VisualizationEditor.tsx`;
  Mac: `VisualizationDancers.swift` (`SceneDancers`), `ScenePeople.dancerMeshes`, `dancersTools`, `fitDancers`; cad-service:
  `dancers.py`, `people.dancer_parts`, test `test_dancers`. Siatki postaci CRM ↔ wizualizator zgodne (30 wariantów); układ Maca
  sprawdzony przepisaniem 1:1 na Pythona — 36 układów zgodnych z CRM.

## Stół DJ Gravity FDJT 01: kontroler DDJ-FLX10 albo DJM-900NXS z 2 × RP-8000 MK2 (u560)

- **Magazyn**: migracja `20261225210000_equipment_gravity_fdjt01.sql` — karta „Stół DJ Gravity FDJT 01” (Gravity, model FDJT 01,
  kategoria „STANOWISKO DJ”, 119 × 56 × 109 cm, 25,24 kg, 0 szt. — egzemplarze dodaje magazyn) z wpisem „Wizualizacja” → stanowisko DJ.
  Paleta „Scena i parkiet” → „Stanowisko DJ” → karta stołu; istniejące stanowisko — „Zmień sprzęt” na tę kartę. Karta rozpoznawana po
  „FDJT 01” / „GFDJT01” w marce, modelu albo nazwie (`djBoothLook` → `gravity`); inne stanowiska bez zmian.
- **Stół** (karta katalogowa Gravity): blat 1190 × 560 mm (głębokość użytkowa 500 mm, z tyłu szyna półek), wysokość blatu 68–109 cm
  („Wysokość blatu”, domyślnie 95 cm — wysokość karty to największa), dwie półki na monitory 25 × 25 cm po bokach i półka na laptopa
  48 × 33 cm na środku, na słupkach w szynie, 26,3–35,8 cm nad blatem („Półki nad blatem”, domyślnie 30 cm). Rama ze zdjęć producenta
  (przód, tył, boki, detale): nogi teleskopowe po bokach (rura górna 27 mm, dolna 38 mm, rozstaw osi 1077 mm) pochylone dołem do DJ-a,
  pokrętło z zielonym pierścieniem od środka, płozy 52 cm od przodu do tyłu ze stopkami i gałką poziomującą, rura poprzeczna z tyłu,
  skośny łącznik od lewej nogi pod blatem do prawego tylnego narożnika; stal czarna, zielone akcenty.
- **Na blacie** („Na blacie”, przodem do DJ-a, 3 cm od przedniej krawędzi, na środku): Pioneer DDJ-FLX10 (domyślnie; 716 × 400,3 ×
  73,4 mm, jog Ø 206 mm — dane producenta; jogi z wyświetlaczem, pady 2 × 4, CUE / PLAY, tempo, sekcja miksera z gałkami i faderami
  z widoku z góry producenta), Pioneer DJM-900NXS (331 × 409 × 108 mm z karty, gałki i fadery jak na widoku z góry serii DJM-900)
  z 2 × Reloop RP-8000 MK2 po bokach (te same co w stanowisku „na jednej nodze” — razem 125,5 cm, gramofony wystają po 3,3 cm za boki
  blatu; obrys elementu je obejmuje) albo „Bez sprzętu”. „Laptop na półce” (domyślnie tak): MacBook Pro 16″ (355,7 × 248,1 × 16,8 mm,
  Apple), klapa otwarta 20° za pion, ekranem do DJ-a.
- **Lista sprzętu**: karty urządzeń z magazynu w parametrach — `controller_id` (DDJ-FLX10), `mixer_id` (DJM-900), `turntable_id`
  (RP-8000 MK2 × 2); przy dodaniu stołu i zmianie urządzeń dobierane same (szukanie „FLX10”, „DJM-900”, „RP-8000” / „RP8000”), pod
  panelem „Na liście sprzętu: …”; bez karty — „… — poza listą sprzętu (brak karty w magazynie)”, z kartą w magazynie — „Policz
  z magazynu”. Gramofonu RP-8000 MK2 nie ma jeszcze w magazynie — po dodaniu karty liczy się sam (× 2).
- **Wierzch** elementu: blat + najwyższe z półek, urządzeń i laptopa (stawianie na stole, obrys w rzucie: blat, półka na laptopa za szyną).
  Pliki wizualizatora: stół (karta stołu), laptop i urządzenia osobnymi częściami — urządzenia z kartą magazynu (`controller_catalog`,
  `mixer_catalog`, `turntable_catalog`).
- **Kod**: `visualizationDjDesk.ts` (`GRAVITY_DESK`, `FLX10`, `DJM900`, `DJ_LAPTOP`, `djDeskOf`, `djDeskPartMeshes`, `djDeskTop`,
  `djDeskBounds`, karty: `djGearCardsOf`, `djGearWarehouse`, `djGearChange`, `djDeskFromCard`), `rp8000Parts` i `djBoothLook`
  w `visualizationStructures.ts`, `sceneItemSolids`, rodzaj `dj_booth` w `visualizationScene.ts` (obrys, wierzch, sprawdzenie sceny,
  lista sprzętu, `cadScene`), `DjDeskPanel` w `VisualizationEditor.tsx`; Mac: `VisualizationDjDesk.swift` (`SceneDjDesk`),
  `SceneStructures.rp8000`, `djDeskTools`, `loadGearCards`; cad-service: `dj_desk.py`, `structures.rp8000_parts`, test
  `test_dj_gravity_desk`. Siatki CRM ↔ wizualizator zgodne (5 ustawień, wszystkie części); stanowisko „na jednej nodze” bez zmian.

## Fotolustro: lampa na skrzyni; zapis wizualizacji z postępem, ponawianiem i dziennikiem (u561)

- **Lampa fotolustra** (jak na zdjęciu karty „Fotolustro”): Quadralite Move X 200 z czaszą 41,5 cm stoi na wierzchu skrzyni, nie na
  statywie obok. Płytka 8 × 8 cm i sztyca Ø 32 mm, oś 12 cm od boku w połowie wierzchu (od tyłu skrzyni do ramy lustra), środek
  głowicy 24 cm nad wierzchem; głowica skierowana na miejsce 1,2 m przed lustrem, 1,4 m nad podłogą (czasza wystaje za bok skrzyni —
  obrys elementu ją obejmuje). Panel (CRM, Mac): „Lampa z czaszą” i „Lampa na skrzyni” — przy lewym albo prawym boku patrząc na
  lustro. Pole „Wysokość lampy” usunięte; `lamp_height` ze starszych scen jest pomijane (przy zmianie strony — czyszczone).
  Kod: `lampSpot`, `lampDish`, `lamp` w `visualizationAttractions.ts`, `VisualizationAttractions.swift` (`lampMount`) i
  `attractions.py`; siatki CRM ↔ wizualizator zgodne (5 ustawień fotolustra), test `test_attractions`.
- **Dlaczego zapis „trwał i kończył się błędem”** (dzienniki bazy 25.12): zapisy sceny docierały do bazy w ułamku sekundy (13–19 KB),
  grafiki ekranów (PNG 2,6–4,2 MB) też. Po każdym zapisie odświeżenie widoków usuwało stare przeliczenia przez `list` z magazynu —
  ten sprawdza zasady dostępu dla każdego pliku w zasobniku i przy ~2,4 tys. plików kończył się limitem czasu bazy (544 po 30 s).
  Stare przeliczenia nigdy się nie usuwały (~4,5 GB), a serwer CRM był w tym czasie zajęty przeliczeniem — zapis w trakcie mógł nie
  doczekać odpowiedzi w aplikacji, choć trafiał do bazy.
- **Serwer CRM**: migracja `20261225220000_visualization_storage_files.sql` — funkcja `visualization_storage_files(id)` (jedno
  sprawdzenie prawa zapisu, ścieżki z folderu wizualizacji, porcjami po 1000); usuwanie starych przeliczeń porcjami po 100 przez API
  magazynu; sprawdzenie, czy wideo jest już w magazynie — tą samą funkcją. Bez migracji — jak dotąd (`list`). Stare przeliczenia
  danej wizualizacji znikają przy jej następnym przeliczeniu. Ponowiony zapis tej samej sceny (pierwsze zapytanie doszło, odpowiedź
  nie) — potwierdzenie z aktualną wersją (`repeated`), nie konflikt; inna scena w międzyczasie — konflikt jak dotąd.
- **Mac — okno oczekiwania**: przy zapisie sceny i wgrywaniu grafiki pasek postępu wysyłania z procentem i rozmiarem, potem „czekam
  na potwierdzenie serwera…”; po 5 s czas oczekiwania (każde okno oczekiwania w aplikacji). Zerwane połączenie, limit czasu (90 s)
  albo błąd bramy (502–504, 520–524) — do 3 prób, przerwy 2 s i 5 s („… — ponawiam za 2 s (próba 2 z 3)”). Błąd — przyczyna
  (komunikat serwera, kod odpowiedzi albo brak połączenia), liczba prób, rozmiar i czas; przycisk „Pokaż dziennik”.
- **Dziennik na Macu**: `~/Library/Logs/Mavinci/wizualizacje.log` (wiersze JSON, ostatnie ~1 MB) — zapisy (wersja, rozmiar, próby,
  czas, powtórzony), ponowienia i błędy, konflikty, grafiki, przeliczenia po zapisie i „Przelicz”. Bez treści sceny i bez danych
  logowania. Kod: `VisualizationLog.swift`, `retrying`, `postTracked` w `VisualizationsStore.swift`, `NativeAPI.post(…, progress:)`
  i `UploadProgress` w `NativeStore.swift`, `PendingOverlay(progress:detail:)` w `Feedback.swift`.

## Link dla klienta odświeża się sam; przeliczenie przerwane restartem serwera (u577)

- **Dlaczego link „się nie aktualizował”** (dzienniki 28.12): strona linku zawsze podaje zapisaną scenę i — gdy przeliczenie
  jest aktualne — widoki z wizualizatora (bez pamięci podręcznej, `no-store`), ale tylko przy wczytaniu. Otwarta karta
  zostawała przy wersji z chwili otwarcia: link kopii otwarty o 13:34, zapisy i przeliczenia o 13:37–13:49 — strona wczytana
  ponownie dopiero o 13:52. Przeliczenie oryginału po zapisie o 13:28 nie skończyło się — po ok. 3 min zniknęło bez błędu
  i bez plików, gdy aplikacja na Macu uruchamiała się ponownie (najpewniej aktualizacja i restart serwera przy wdrożeniu) —
  w linku oryginału scena 3D z zapisu, bez widoków.
- **Strona linku**: co 30 s (karta na wierzchu) sprawdza wersję linku (`POST /bridge/public/visualization-share/state`
  `{token}` → `{version}`: numer zapisanej sceny i czy przeliczenie jest aktualne; `sharedVisualizationVersion`). Nowsza —
  pasek „Wizualizacja została zaktualizowana · Pokaż”; powrót do karty albo okna przy nowszej wersji — strona wczytuje się sama.
- **Edytor (CRM, Mac)**: w panelu „Link dla klienta” jedna linia, co widzi klient — „aktualną wersję”, „zapisaną scenę 3D;
  widoki po udanym przeliczeniu” albo „niezapisane zmiany — po zapisie”.
- **Przeliczenie, które przepadło** (serwer bez przeliczenia w toku i bez błędu, a pliki nieaktualne — np. restart CRM przy
  wdrożeniu): CRM i Mac zlecają je jeszcze raz (raz), zamiast uznać za udane. Mac zapisuje to w dzienniku
  (`przeliczenie-ponowienie`).
- Kod: `visualizationShare.server.ts` (`version`, `sharedVisualizationVersion`), `bridge/public/visualization-share/state/route.ts`,
  `SharedVisualizationView.tsx` (`useNewerVersion`), `buildInBackground` (`visualizationsApi.ts`), `pollBuild`
  (`VisualizationsStore.swift`), panele linku w `VisualizationEditor.tsx` i `VisualizationEditorView.swift`.

## Telewizor na kratownicy i pochył telewizora (u578)

- **Ustawienie „Na kratownicy”** (CRM, Mac, wizualizator) — telewizor wisi na uchwycie, który ma zamontowany: dwa półzłącza
  48–51 mm na rurze Ø50 kratownicy, ramiona z płaskownika do zawiasu w środku ekranu, szyny VESA na tyle telewizora (rozstaw
  400 mm — Toshiba 65UA2063DG ma VESA 400 × 200, Sony FW-85BZ40L — 400 × 400). Uchwyt nie ma karty w magazynie — wymiary
  typowe (półzłącze: pierścień 6 mm, szerokość 30 mm, korpus 30 mm w przód od osi rury; ramię 40 × 8 mm) i nie liczy się do
  listy sprzętu; stojak też nie (tylko „Na stojaku”).
- **Wysokość**: wysokość elementu to spód rury („Spód rury kratownicy”), pole **„Środek ekranu pod rurą”** 0–3 m (domyślnie
  wierzch telewizora ok. 5 cm pod rurą, co 1 cm — Toshiba 65": 50 cm), pod nim „Środek ekranu na X m”. Przy zmianie ustawienia
  na kratownicę i z niej środek ekranu zostaje na tej samej wysokości (zdjęty z kratownicy staje na podłożu pod sobą).
- **Szybkie łączenie z kratownicą poziomą** — półzłącza na dolnej rurze po stronie, w którą patrzy ekran; telewizor obraca
  się ekranem od kratownicy (szerokość wzdłuż rury) i zostaje w obrębie odcinków. Wieża i narożniki — bez kotwiczenia.
- **Pochył** — pole „Pochył w dół (minus — w górę)” od −10° do +20° na stojaku, ścianie i kratownicy (na nóżkach — bez).
  Obudowa i szyny VESA obracają się wokół osi za szynami na wysokości środka ekranu; oś odsuwa się od płyty uchwytu (stojak,
  płyta ścienna, ramiona) na klocku zawiasu tak, by nic nie weszło za płytę. Grafika i wideo na szybie pochylają się razem
  z telewizorem (CRM, Mac, link dla klienta, pliki). Neomounts PLASMA-M1950E ma według producenta 15° pochyłu; opisy North
  Bayou AVA1500-60-1P pochyłu nie podają (sprawdzić na stojaku przed eventem).
- Bez pochyłu i na dotychczasowych ustawieniach siatki, obrysy i wysokości są takie jak przed zmianą.
- Scena: `params.mount` `truss`, `params.drop` [m] (0–3), `params.tilt` [°] (−10…20, 0 — bez parametru); pliki wizualizatora
  dostają `drop` i `tilt` (`structures.tv_spec`, `tv_tilt_matrix` — gotowy model Sony i grafika). Kod: `TV.tilt`, `TV.hinge`,
  `TV.truss`, `tvSpec`, `tvTilted`, `tvRails`, `tvTiltShift`, `tvMeshes` (`visualizationStructures.ts`) = `SceneStructures.Tv`
  i `SceneStructures.tv` (Mac) = `TV["truss"]`, `tv_spec`, `tv_mount_parts` (cad-service); kotwiczenie — `linkAnchor`
  = `SceneTower.anchor` (`rotation`). Testy: `tests/tv-tilt-truss.test.mts`, `cad-service/tests/test_cad.py::test_tv_tilt_truss`.
