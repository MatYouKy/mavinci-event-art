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
3. **Modele 3D i wizualizacje** (plan z 2026-12-05) — wizualizacja to narzędzie sprzedaży: **Strefa sprzedawcy → Wizualizacje** (obok Sprzedawców i Prezentacji; CRM i Mac, pokaz na iPadzie — na końcu). Wizualizacja jest zapisana w CRM (format sceny z cad-service, odnośniki do rzutu obiektu i modeli sprzętu), przypięta do zapytania i oferty, a po akceptacji widoczna w evencie. Magazyn nie układa scen — dostaje gotowe pliki: **„Wyślij do magazynu”** liczy na serwerze plik do Capture (MVR) i projekt MAPP 3D z tabelą głośników i zapisuje je w plikach eventu (folder „Wizualizacja”, także w Finderze: Mavinci → Eventy). Pliki liczy wizualizator na serwerze (cad-service, ten sam `yarn deploy`). Kolejność:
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

Strefa sprzedawcy → **Wizualizacje** (CRM `/crm/visualizations`, Mac — ten sam ekran natywny; telefon i iPad — na końcu):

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
- **Menu pod prawym przyciskiem** (kliknięcie bez przeciągania; przeciągnięcie prawym dalej przesuwa widok): Grupuj / Rozgrupuj, Zaznacz całą grupę, **Wyrównaj (patrząc ze sceny)** — do lewej, do środka, do prawej, do przodu (bliżej sceny), do środka w głąb, do tyłu; **Rozmieść w równych odstępach** — w poprzek albo w głąb (co najmniej 3 części: skrajne zostają, przerwy między obrysami równe); Wyśrodkuj na osi, Powiel symetrycznie, **Powiel…**, Powiel obok (⌘D), Obróć o 90°, Usuń…. To samo w panelu „Zaznaczenie” (kilka elementów). Wyrównanie i odstępy liczą się z obrysów z krzesłami w układzie osi symetrii; grupa przesuwa się w całości.
- **Powiel…** — kopie zaznaczenia jedna za drugą: liczba kopii (1–50), kierunek względem sceny (w prawo / w lewo / dalej / bliżej), odstęp między obrysami (domyślnie przejście sali). Grupa kopiuje się jako nowa grupa z nazwą kopii („Bufet 1” → „Bufet 2”, „Bufet 3”); element z grupy zostaje w tej samej grupie. Przykład: bufet z bemarami i dekoracjami → ⌘G → „Powiel…” 3 kopie w prawo.
- **Usuwanie** — Delete / Backspace (na widoku), „Usuń” w panelach i w menu pytają „Usunąć …?” (grupa z liczbą elementów); cofnięcie ⌘Z.
- Biblioteka grup do innych projektów — „Biblioteka grup (u389)” niżej.

## Biblioteka grup (u389)

- **Zapis** — zaznaczenie (np. bufet z bemarami i dekoracjami, zestaw nagłośnienia) → „Zapisz w bibliotece…” (panel „Zaznaczenie”, sekcja „Grupy” — ikona książek, menu pod prawym przyciskiem) → nazwa. Grupa zapisuje się w bazie (`visualization_blocks`, migracja `20261212220000_visualization_blocks.sql`) w układzie względem osi sceny: x — w głąb od sceny, y — w poprzek (w lewo patrząc ze sceny), środek obrysu w 0,0, kierunek względem osi. Zaznaczona jedna grupa zapisuje się jako ta grupa (z grupami w niej), kilka części — w nowej grupie z nazwą z biblioteki. Serwer sprawdza elementy jak scenę i dopisuje opis („6 el.: Bufet, 3 × Dekoracja”).
- **Wstawianie** — paleta → „Zapisane grupy” (na początku drzewa): kliknięcie wstawia w środku widoku, przeciągnięcie — w miejscu upuszczenia. Grupa ustawia się względem osi symetrii tej wizualizacji (bufet stojący przodem do sceny stoi przodem do sceny także w innej sali), dostaje nowe id elementów i grup; nazwa grupy już użytej w scenie — nazwa kopii („Bufet” → „Bufet 2”). Wstawiona grupa jest zaznaczona — od razu „Powiel…”. Sprzęt z grup dostaje wpisy katalogu razem z biblioteką.
- **Zarządzanie** — w palecie (CRM: ikony przy pozycji po najechaniu; Mac: menu pod prawym przyciskiem pozycji): „Zmień nazwę…” i „Usuń z biblioteki…” (z pytaniem). Usunięcie nie zmienia wizualizacji, w których grupę wstawiono.
- **Dostęp** — jak wizualizacje (`visualizations_can`): widzą i wstawiają wszyscy z podglądem wizualizacji, zapisują osoby, które mogą tworzyć wizualizacje, nazwę zmienia i usuwa autor albo osoba z zarządzaniem (`presentations_manage`, `offers_manage`, administrator). Portal sprzedawców bez dostępu. Bez migracji sekcji „Zapisane grupy” nie ma (edytor działa jak dotąd).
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

- **Przypisanie** — każda wizualizacja jest przypisana do pracownika (`visualizations.owner_id`; nowa — autor, istniejące — autor). Przypisany pracownik ją zmienia, przelicza i usuwa (obok osób z zarządzaniem wizualizacjami: administrator, `presentations_manage`, `offers_manage`). „Przypisz…” (ikona osoby na karcie listy, panel edytora „Przypisana”): przypisany pracownik przekazuje wizualizację innemu, zarządzanie przypisuje każdą; do wyboru aktywni pracownicy, którzy mogą tworzyć wizualizacje (`visualization_owner_candidates`, zmiana — `visualization_assign`). Przekazanie przy niezapisanych zmianach w scenie jest zablokowane; edytor wizualizacji, której po przekazaniu już nie widać, wraca do listy.
- **Publiczna** — przełącznik na karcie (glob / kłódka) i w panelu edytora (`is_public`, `published_at`). Publiczną widzą wszyscy z dostępem do wizualizacji; prywatną — przypisany pracownik, zarządzanie i osoby, które widzą przypiętą ofertę, event albo zapytanie (RLS tych tabel). Link dla klienta działa niezależnie od tego.
- **Lista** — zakres **Moje / Publiczne / Wszystkie** (z liczbami) i **filtr lokalizacji** (z „Bez lokalizacji”): np. kilka gotowych wizualizacji jednej sali do pokazania klientowi, żeby wybrał najbardziej pasującą. Na karcie: przypisany pracownik, „publiczna”. Kopia cudzej wizualizacji („Zacznij od tej”) jest przypisana do kopiującego, prywatna i bez powiązań z cudzą ofertą i eventem; kopia własnej — jak dotąd, z powiązaniami.
- **Nowa wizualizacja z gotowej** — po wybraniu lokalizacji okno „Nowa wizualizacja” pokazuje gotowe wizualizacje tej lokalizacji (swoje, publiczne i inne widoczne) z miniaturą; „Zacznij od tej” tworzy kopię przypisaną do siebie z nazwą z pola (pusta — „… (kopia)”), przypiętą do oferty (z karty „Wizualizacje” na stronie oferty), z salą i sceną gotowej.
- **Serwer** — `op=list` z `ownerId`, `owner`, `isPublic`, `mine`, `locationId` (filtr `locationId`) i `owners` / `me` / `canManage`; `op=owners`; POST `assign` (`id`, `ownerId`), `update` z `isPublic`, `duplicate` z `name`, `offerId` i `keepLinks`. Przed migracją lista działa jak dawniej (bez zakresu).
- **Migracja `20261212240000_visualization_owner_public.sql`** (sprawdzona lokalnie w PostgreSQL 16 z RLS: widoczność prywatnych i publicznych, oferta i event współpracownika, przekazanie, przypisanie przez zarządzanie, nieaktywny pracownik, pliki) — kolumny, polityki RLS, funkcje przypisania, dostęp do plików wizualizacji jak do wiersza (funkcja z prawami wywołującego). Poprawka przy okazji: usunięcie wizualizacji kasuje teraz najpierw pliki (dawniej zostawały w magazynie, bo dostęp do plików szedł za usuniętym już wierszem).

## Widoki zawsze aktualne, szkice kompozycji (u395)

- **Pliki i widoki odświeżają się same** — 1,5 s po każdym zapisie sceny (i przy otwarciu wizualizacji, której widoki są starsze niż zapisana scena) edytor przelicza wizualizację w tle: widoki, rzut, pliki Capture i MAPP 3D, model 3D i link dla klienta. Jedno przeliczenie naraz; zapis w trakcie — jeszcze jedno po nim. Nagłówek panelu: „odświeżam w tle”, „aktualne”, „odświeżę po zapisie” (niezapisane zmiany), „nieaktualne” (bez prawa zmiany — przelicza przypisany pracownik). Stare widoki są w tym czasie przygaszone. „Przelicz” zostaje (od razu, z paskiem postępu); w trakcie przeliczenia w tle — kolejne po nim. Tylko z prawem zmiany wizualizacji (przypisany pracownik albo zarządzanie). CRM: `VisualizationEditor.tsx` (`refreshViews`, `scheduleRefresh`), Mac: `VisualizationsStore.swift` (`scheduleRefresh`, `refreshingID`, `requestBuild`).
- **Kompozycje — siatka szkiców** — zakładka „Kompozycje”: kafelki ze szkicem 3D kompozycji na stole (CRM: jeden ukryty renderer WebGL `DecorThumbnail`, Mac: `SCNRenderer` `DecorSnapshot`; szkic liczony raz na ustawienia), nazwa, oko — opis, sprzęt z magazynu i autor w dymku po najechaniu, zmiana i usunięcie. Kliknięcie szkicu — konfigurator.
- **Pióra w konfiguratorze** — przy każdym polu liczby: pióro w kolorze piór (zamiast kropki) i nazwa sprzętu, w CRM też stan magazynu („z 136”); na Macu pióro także w „Sprzęt do kompozycji”.

## Meyer Sound — bryły i olinowanie (u396)

- **Bryły z rysunków producenta** — głośnik z modelem Meyer Sound na karcie („Wizualizacja” → model w MAPP 3D: LINA albo 900-LFC) jest w edytorze (CRM, Mac) i w plikach (GLB, widoki, USDZ, MVR) bryłą z rysunków wymiarowych Meyer Sound, nie prostopadłościanem. LINA: korpus 471 mm z profilem bocznym zwężonym o 10° (przód 213 mm, tył 149 mm, głębokość 389 mm), maskownica, ramy olinowania z sworzniami GuideALinks (szerokość 515 mm), wnęki uchwytów, moduł wzmacniacza z radiatorem. 900-LFC: korpus 622 × 621 × 632 mm, maskownica, płozy do stosu, uchwyty boczne (szerokość 698 mm), gniazdo statywu, moduł wzmacniacza. Rama MG-MINA/LINA/750-LFC: 610 × 524 × 76 mm, belki boczne, belka środkowa z 11 otworami co 51 mm.
- **Olinowanie QuickFly** — grono LINA (rama MG-MINA w katalogu, od dwóch skrzyń):
  - podwieszone: orientacja ramy „Maksymalny downtilt” (łączniki ramy nad przodem skrzyń, górna LINA 0° albo −5°) albo „Maksymalny uptilt” (łączniki nad tyłem, −5° albo −10°); kąty między skrzyniami tylko z tylnego GuideALinka (0; 0,5; 1–11°), każda kolejna skrzynia obraca się wokół przedniego sworznia; „Pochylenie” przechyla ramę z gronem (silniki, zawiesia);
  - na podłodze: stos na ramie MG-MINA/LINA (domyślnie; wyłącznik „Na ramie” — skrzynie wprost na podłożu), kąt dolnej LINA z etykiety tylnego łącznika (0–11 = −5°…+6°), wyżej kąty jak w gronie;
  - łączniki ramy i między skrzyniami widać jako pręty; inspektor pokazuje kąty skrzyń od góry (jak u Meyer Sound — downtilt z minusem), masę (skrzynie + rama 15,74 kg) i limity producenta (16 LINA pod ramą przy 5:1, 6 LINA w stosie na ramie).
- **Wymiary i źródła** — karta katalogowa i instrukcja obsługi LINA, karta 900-LFC i instrukcja ramy (PN 05.207.101.02) z docs.meyersound.com; położenia sworzni i łączników zmierzone na rysunkach w skali (±1 mm). Model zgadza się z ograniczeniami producenta: przy 11° tył sąsiednich skrzyń mija się o 2 mm, przy etykiecie 11 (+6°) tył dolnej LINA staje 1 mm nad ramą, łączniki ramy mają w obu orientacjach długość z rysunku (39,4 i 67 mm), a w orientacji „uptilt” przód górnej LINA przy −5° wypada tuż pod ramą.
- **Parametry sceny** (`params` elementu `speaker`): `grid` (`down` / `up`), `top` (górna LINA pod ramą: 0, 5 albo 10° w dół), `splays` (kąty między skrzyniami od góry, liczby rozdzielone spacją), `ground_frame` (stos na ramie), `base` (etykieta łącznika dolnej LINA, 5 = 0°). Do wizualizatora idą jako `grid`, `splays` (pierwszy — górna LINA pod ramą, w stosie 0), `base` i `ground_frame`; wizualizator sprawdza, czy kąty są z łączników.
- **MAPP 3D** — grono jest dalej „Flown Loudspeaker System” z ramą „MG-MINA forward”. Kąt górnej skrzyni (pod ramą albo w stosie) idzie do pochylenia systemu, a kąt między ramą a górną skrzynią zostaje 0 (tylko ten jest sprawdzony w MAPP 3D) — skrzynie mają te same kąty co na scenie. Punkt ramy: 0,04 m nad przodem górnej skrzyni, w jej układzie. Stos na ramie MG-MINA/LINA jest o wysokość ramy (0,076 m) wyżej niż przed u396. Tabela głośników opisuje olinowanie, np. „rama MG-MINA forward (maksymalny downtilt, górna LINA 0°), 6 × LINA, kąty 0,5° / 1,0° / …”.
- **Pliki** — CRM: `visualizationMeyer.ts` (bryły, olinowanie), `visualizationSolids.ts`, `visualizationScene.ts` (sprawdzenie parametrów, góra, obrys, `cadScene`), `sceneGl.ts` (pochylenie siatek), `VisualizationEditor.tsx` (`MeyerRigPanel`); Mac: `VisualizationMeyer.swift`, `VisualizationModels.swift`, `VisualizationCanvasView.swift`, `VisualizationEditorView.swift`, `VisualizationLayout.swift`; wizualizator: `meyer.py`, `arrays.py`, `geometry.py`, `export_mapp.py`, test `test_meyer_lina_rig`. Model 3D wgrany na kartę sprzętu ma w plikach pierwszeństwo przed bryłą z rysunków (położenia skrzyń dalej z olinowania).
- **Pliki 3D od Meyer Sound** — „3D AutoCAD” z docs.meyersound.com (`lina_3d.zip` 3,6 MB, `900-lfc_3d.zip` 10,8 MB) to rysunki DWG. Wizualizator czyta DWG tylko jako rzuty 2D (LibreDWG), a model sprzętu przyjmuje w GLB/glTF, OBJ, STL, PLY, 3MF — model 1:1 od producenta trzeba by najpierw wyeksportować do glTF albo OBJ (np. z modelu BIMobject w SketchUp lub Revit) i wgrać na kartę sprzętu.

## Ograniczenia, które trzeba znać

- LibreDWG pomija część zaawansowanych obiektów nowszych wersji DWG. Odnośniki zewnętrzne (XREF) trzeba wcześniej związać w AutoCAD.
- Plan w PDF musi być wektorowy (nie skan). Warstwy to style kresek, więc ściany i warstwy do wizualizacji wybiera się z podglądu warstw. Skala wymaga opisanych wymiarów z kreskami 45° — inaczej podaje się ją ręcznie.
- MAPP 3D nie przyjmuje polilinii, łuków, okręgów ani bloków. Dlatego eksport ma wyłącznie odcinki, a głośniki wstawia się w MAPP 3D ręcznie z tabeli.
- Grona: rama i skok skrzyń są sprawdzone w MAPP 3D tylko dla LINA z ramą MG-MINA forward przy kątach 0°. Kąty z łączników i pochylenie systemu (u396) warto raz porównać z MAPP 3D — oś obrotu między skrzyniami może tam leżeć kilka milimetrów od przedniego sworznia. Kąt górnej LINA pod ramą idzie do MAPP 3D jako pochylenie systemu, więc rama w MAPP 3D jest pochylona, a na scenie wisi poziomo. Podwieszenia głośników bez ramy w katalogu idą skrzynia po skrzyni („Front of Loudspeaker”).
- Sale łączone: obrys każdej części sali musi być wypukły (z niego jest powierzchnia predykcji), a części łączą się tylko ścianami przesuwnymi. Wysokość całej sali jest jedna — największa znana z wybranych części.
- Powierzchnie do predykcji to płaskie strefy na podłodze sali (bez balkonów i podwyższeń widowni). Podział na widownię siedzącą i stojącą wynika z parkietu w scenie — inny układ trzeba na razie poprawić w MAPP 3D.
- Kompozycje dekoracji to bryły z szablonów (proporcje ze zdjęć sprzętu), nie skany — wazon czy świecznik w podglądzie jest podobny, ale nie identyczny. Pióra w podglądzie i plikach są pełnymi pasami z frędzlami (bez tekstury puchu). Wizualizator kopiuje bryłę kompozycji na każdy stół — USDZ całej sceny rośnie o ok. 1–1,5 MB na stół z kompozycją.
- Zastępczy GDTF niesie tylko nazwę typu. Kanały DMX i geometrię urządzenia daje biblioteka Capture po dopasowaniu.
- Capture nie wczytuje plików GDTF i nie pozwala budować własnych urządzeń. Typ, którego nie ma w bibliotece, trzeba przy imporcie zastąpić urządzeniem z biblioteki (także ogólnym, z biblioteki generycznej) albo zgłosić brak na library@capture.se. Wybrany zamiennik zapisujemy w katalogu (`capture.gdtf_manufacturer` / `capture.gdtf_name`, tryb: `capture.dmx_mode` / `capture.dmx_channels` — Capture czyta nazwę trybu i liczbę kanałów z GDTF w MVR).
- „Anuluj” w oknie „Identyfikuj urządzenia” przerywa import — Capture pokazuje wtedy „Wczytywanie nie powiodło się”.
- Od Capture 2025 ręczne identyfikacje z importu MVR są zapamiętywane, więc typ wskazany raz (np. K10) przy kolejnych importach dopasowuje się sam. Mavinci ma licencję Capture 2026 Solo (odblokowana 2026-12-05 na MacBooku; aplikacja to Capture 2026.1.8, choć w systemie nazywa się „Capture 2024”). Bez licencji Capture działa jako Demo (bez zapisu, sesja do 90 minut).
