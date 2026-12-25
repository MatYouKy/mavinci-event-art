# Mavinci CAD — plany sal i eksport wizualizatora

Usługa w Pythonie dla wizualizatora sceny:

- czyta plany sal z **DWG** (LibreDWG) i **DXF** (ezdxf): jednostki, warstwy, bloki, łuki, polilinie, splajny;
- trzyma scenę w jednym pliku JSON (ten sam format dla Maca, iPada, przeglądarki i serwera);
- rozstawia stoły okrągłe i prostokątne z krzesłami, z odstępami i omijaniem słupów;
- eksportuje:
  - **Capture** — MVR 1.4 (geometria 3DS jak w eksporcie samego Capture albo GLB),
  - **MAPP 3D** — gotowy projekt `.mapp` (rysunek, głośniki, powierzchnie do predykcji, mikrofony), a do tego DXF 2013 z samymi liniami, w metrach, i tabela głośników CSV,
  - **przeglądarka klienta** — GLB (three.js),
  - **rzut z góry** — PNG.

Nie wymyślamy formatów od nowa: MVR/GDTF (DIN SPEC 15800/15801), DXF, glTF 2.0 i gotowe biblioteki.

## Układ współrzędnych

Taki jak w MAPP 3D, żeby nie trzeba było niczego przeliczać:

| Oś | Kierunek |
|----|----------|
| X | od sceny w stronę widowni |
| Y | w lewo patrząc ze sceny (czyli w prawo patrząc z widowni na scenę) |
| Z | w górę |
| 0,0,0 | środek przedniej krawędzi sceny na poziomie podłogi sali |

Jednostka: metr (w MVR milimetry, jak wymaga specyfikacja). Element zwrócony przodem do widowni ma obrót `rz = 0°`; dodatni obrót kieruje przód w stronę +Y. `tilt` > 0 pochyla przód w dół.

Plan sali z DWG/DXF jest w swoim układzie. Przy imporcie podaje się punkt zero (środek przedniej krawędzi sceny na rysunku) i kierunek do widowni — `VenueTransform`.

## Instalacja

Python 3.10 lub nowszy:

```bash
cd cad-service
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
```

### LibreDWG (tylko do plików DWG)

Sprawdzona wersja: **LibreDWG 0.15**. Program `dwg2dxf` musi być w `PATH` albo w zmiennej `MAVINCI_DWG2DXF`.

```bash
git clone --branch 0.15 --depth 1 https://github.com/LibreDWG/libredwg.git
cd libredwg
git submodule update --init --depth 1 jsmn
mkdir build && cd build
cmake .. -DCMAKE_BUILD_TYPE=Release -DDISABLE_WERROR=On
make -j4 dwg2dxf dxf2dwg dwgread
sudo cp dwg2dxf dxf2dwg dwgread /usr/local/bin/ && sudo cp libredwg.so* /usr/local/lib/ && sudo ldconfig
```

Na Macu: `brew install libredwg` (Homebrew ma tę samą wersję 0.15).

LibreDWG jest na licencji GPLv3, więc działa jako osobny program, uruchamiany przez usługę (limit czasu, pamięci i rozmiaru wyniku). Nie wbudowujemy go w aplikacje — konwersja DWG działa na serwerze.

## Polecenia

```bash
# DWG → DXF
python -m mavinci_cad dwg2dxf plan.dwg -o plan.dxf

# Podsumowanie planu: jednostki, warstwy, ściany, słupy, co pominięto
python -m mavinci_cad sala plan.dwg --punkt-zero 8.0,19.5 --kierunek-widowni 270

# Eksporty ze sceny JSON (i planu sali)
python -m mavinci_cad buduj scena.json --sala plan.dwg --wyjscie wynik --nazwa wesele

# Sale łączone: które ściany przesuwne są otwarte dla wybranych części (bez --czesci — wszystkie)
python -m mavinci_cad obiekt hotel_omega_nautica_concordia.dxf --czesci "Nautica 3,Concordia" --punkt-zero 46.6,1.825 --kierunek-widowni 180
python -m mavinci_cad buduj scena.json --obiekt hotel_omega_nautica_concordia.dxf --czesci "Nautica 3,Concordia" --wyjscie wynik

# Scena testowa w syntetycznej sali (DXF → DWG → DXF przez LibreDWG)
python -m mavinci_cad demo --wyjscie wynik-testu

# Model 3D sprzętu od producenta → GLB, USDZ i podgląd PNG dopasowane do wymiarów z karty (szer.,głęb.,wys. w m)
python -m mavinci_cad model lina.zip --wymiary 0.515,0.389,0.213 --wyjscie modele --nazwa lina

# Rzut obiektu dla lokalizacji (DWG, DXF, PDF): podsumowanie, części sal, ściany przesuwne, podgląd PNG
python -m mavinci_cad rzut hotel_omega_nautica_concordia.dxf --wyjscie rzut

# Układ sal albo podział rzutu z CRM (ZIP: uklad.json, rzuty DXF) → rzut obiektu z częściami sal i ścianami przesuwnymi
python -m mavinci_cad uklad uklad.zip --wyjscie rzut

# Paczka wizualizacji z CRM (ZIP: scena.json, rzut, modele/*.glb, grafika/*.png) → Capture, MAPP 3D, GLB, rzut PNG
python -m mavinci_cad pakiet wizualizacja.zip --wyjscie wynik

# Usługa HTTP dla CRM (na serwerze, tylko localhost; token w zmiennej środowiska)
MAVINCI_CAD_TOKEN=… python -m mavinci_cad serwer --port 8765

# Kontrola plików
python -m mavinci_cad sprawdz wynik/wesele_capture.mvr wynik/wesele_mapp3d.mapp wynik/wesele_mapp3d.dxf wynik/wesele_web.glb

# Testy
python -m pytest
```

Plan sali — co jest czytane:

- linie, polilinie (także z łukami), łuki, okręgi, elipsy, splajny, ściany 3D;
- bloki — rozbijane rekurencyjnie (elementy z warstwy 0 dostają warstwę wstawienia);
- warstwy wyłączone i zamrożone są pomijane;
- opisy, wymiary, kreskowania, obrazy i bryły ACIS są pomijane i liczone w podsumowaniu;
- ściany i słupy są rozpoznawane po nazwach warstw (`mur`, `ścian`, `wall`, `słup`, `column` …), a w scenie można wskazać warstwy ręcznie (`venue.wall_layers`);
- rysunek bez zapisanych jednostek dostaje jednostki z wymiarów (z ostrzeżeniem), można je wymusić: `--jednostki mm`.

Uwaga dla rysunków z odnośnikami zewnętrznymi (XREF): trzeba je wcześniej związać w AutoCAD (Bind), bo plik DWG nie zawiera ich geometrii.

### Plan sali w PDF

Architekci często wysyłają rzut tylko jako PDF. Wektorowy PDF (eksport z ArchiCAD, AutoCAD, Revit — nie skan) zamienia się na DXF w metrach:

```bash
python -m mavinci_cad pdf2dxf rzut.pdf -o rzut.dxf --obszar 110,245,2930,2140 --podglad warstwy.png
```

- Kreski czyta pdfplumber (pdfminer.six). Krzywe są przybliżane odcinkami, a opisy pomijane.
- PDF nie ma warstw CAD, więc **warstwą jest styl kreski** (kolor i grubość), np. `PDF_800000_1_91` (ciemnoczerwona, 1,91 pt). Architekt rysuje tym samym stylem te same rzeczy (ściany, balustrady, osie, kreskowanie). `--podglad` zapisuje PNG z każdą warstwą osobno — z niego wybiera się ściany i warstwy do wizualizacji.
- **Skala** pochodzi z opisów wymiarów: liczba nad poziomą linią wymiarową z kreskami 45° (ArchiCAD, AutoCAD) daje centymetry na punkt PDF. Wynik to wartość z największym poparciem (zgodne w ±1%) — średnia ważona długością wymiarów. Skali z tabelki rysunkowej nie bierzemy, bo PDF bywa wydrukowany w innym formacie: rzut z tabelką „1:100” na arkuszu A0 miał w praktyce 1:52. Bez opisanych wymiarów polecenie prosi o skalę: `--m-na-pt`.
- `--obszar x0,y0,x1,y1` (pt od lewego górnego rogu strony) odcina tabelkę i ramkę; `--pomin` pomija warstwy, np. kreskowanie (w rzucie z próby było to 98 tys. odcinków).
- `sala` i `buduj --sala` przyjmują też PDF (skala z wymiarów, bez przycinania). Wybór warstw jest w scenie: `venue.layers` — warstwy planu do użycia, `venue.wall_layers` — ściany.

Sprawdzone na rzucie piętra z ArchiCAD (A0, 119 tys. odcinków, 22 style kresek): skala z 41 zgodnych wymiarów (z 72) różni się o 0,01% od wymiaru całkowitego 37,50 m; taras i budynek trafiły na miejsce, a projekt MAPP 3D z tego rzutu liczy predykcję na tarasie.

### Matryca sali z PDF (u420)

Hotele wysyłają zwykle **matrycę sali** — rysunek z Worda, Excela albo PowerPointa zapisany do PDF: ściany jako szare pasy, drzwi i ściany przesuwne jako białe prostokąty z obrysem na pasie ściany z podpisem („Drzwi Foyer”, „Ściana przesuwna Concordia”), podział sali na części jako cienkie jaśniejsze pasy, wymiary jako strzałki z opisem „570cm”, a nad salą legenda (stoły, krzesła) i tytuł („Plan - Nautica”). `pdf_matrix.py` rozpoznaje taki PDF przed zwykłym odczytem kresek (`plans.plan_to_dxf`, `POST /v1/rzut`):

- **wnętrze sali** — obszar zamknięty ścianami, drzwiami i ścianami przesuwnymi (raster 5 px/pt, szczeliny między figurami do 3 pt domykane — w Wordzie pas ściany i prostokąt drzwi rzadko się stykają, kontur, uproszczenie); z podziałami — części sali. Legenda, tytuł i wymiary leżą poza ścianami i nie trafiają do rzutu;
- **położenia z opisanych wymiarów, nie z proporcji rysunku** (rysowane myszką): kolejne wymiary na jednej linii to łańcuch punktów o znanym położeniu w cm; łańcuchy z różnych stron sali łączy wspólna krawędź ściany albo podziału; każdy narożnik wnętrza, koniec drzwi, ściany przesuwnej i podziału trafia w punkt łańcucha (do 4 pt, z łańcucha najbliżej), bez niego — w skalę ze wszystkich wymiarów (raport podaje, ile współrzędnych jest z wymiarów, a ile ze skali);
- **nazwy części** — duże napisy nad, pod albo obok części („Nautica I”); jedna część bez napisu — nazwa z tytułu. W CRM numer rzymski na końcu nazwy = arabski („Nautica II” = sala „Nautica 2”, u421);
- **wynik** — DXF w metrach: `SCIANY` (lica wewnętrzne bez otworów drzwi; ściana przesuwna do innej sali w samej sali jest ścianą), `DRZWI` (z ząbkami), `PRZEJSCIA` (ściana przesuwna do innej sali + tekst z nazwą sali), `PODZIAL_<n>`, `CZESCI_SAL`, `OPISY`. Raport rzutu ma `przejscia` (do której sali, z której części, odcinek), `podzialy_odcinki`, `drzwi` (opis i odcinek) i `matryca` (skala, liczby, uwagi). Uwagi: wymiary bez opisu tekstem (np. opis zapisany jako rysunek) i ściany ukośne z długością wynikającą z wymiarów w osiach — do porównania z matrycą.

Sprawdzone na matrycach Hotelu Omega (Nautica, Concordia): wszystkie współrzędne z opisanych wymiarów, Nautica 25,60 × 13,20 m z częściami I–III (Nautica I ze ściętym narożnikiem 6,30 × 5,80 m) i przejściem 7,30 m do Concordii, Concordia 25,15 × 12,95 m z przejściem 6,00 m do Nautiki. Test `test_pdf_matrix` (matryca rysowana w teście — planów hotelu nie ma w repozytorium).

### Sale łączone

Część obiektów ma sale, które łączy się w jedną przez otwarcie ścian przesuwnych — np. Hotel Omega: od lewej Nautica I, II, III i przylegająca do nich Concordia. Opis takiego obiektu siedzi w samym rzucie DXF (`rooms.py`), więc do sali w CRM wystarcza jeden plik:

- ściany stałe — zwykłe warstwy ścian (`SCIANY`, `MURY` …);
- **każda ściana przesuwna na własnej warstwie** z nazwą od `PODZIAL` (np. `PODZIAL_NAUTICA_1_2`) — które części rozdziela, wynika z rysunku (ściana leży na granicy dwóch obrysów, z tolerancją 0,3 m na grubość ściany);
- **każda część sali** — zamknięta polilinia na warstwie `CZESCI_SAL` (obrys, z niego strefa predykcji — od u456 niewypukły dzielony na wypukłe kawałki) i tekst w środku na tej samej warstwie: nazwa, po średniku wysokość, np. „Concordia; 4 m”. Warstwę można wyłączyć — wizualizator i tak ją czyta, a nie rysuje.

Gdy rzutu nie da się poprawić (np. DWG od hotelu), to samo podaje się w pliku JSON `mavinci-obiekt` (przykład w `rooms.py`); `--obiekt` przyjmuje DXF albo JSON.

Wybór części (`--czesci`, w scenie `venue.parts`) decyduje o całej reszcie:

- ściana przesuwna między dwiema wybranymi częściami jest **otwarta** — zostaje tylko linią na podłodze;
- ściana na granicy wyboru jest **zamknięta** — staje się ścianą w 3D (Capture, GLB) i w MAPP 3D;
- strefy predykcji w MAPP 3D są tylko w wybranych częściach, po jednej na część, z jej nazwą (np. „Widownia Concordia”), od 1 m przed sceną (gdy w scenie jest scena — bez niej, np. sala ze stałym podestem w rzucie, cała część; u463);
- wysokość sali to największa znana wysokość wybranych części (bez żadnej — 4 m); brak wysokości jest wypisany w `uwagi` i w raporcie (`sale_laczone`);
- części muszą łączyć się ścianami przesuwnymi (np. Nautica I + Concordia bez Nautica II i III to błąd — to nie jest jedna sala).

Bez `--obiekt` warstwy `PODZIAL*` nie są rozpoznawane jako ściany — sala jest wtedy połączona w całość.

### Układ sal i podział rzutu (u412)

Gdy rzut od hotelu nie ma warstw `CZESCI_SAL` i `PODZIAL*`, CRM składa je sam (`room_layout.py`, polecenie `uklad`, `POST /v1/uklad`): paczka ZIP z `uklad.json` (`mavinci-uklad`, opis w docstringu modułu) i rzutami DXF w metrach.

- **Układ sal** — rzuty poszczególnych sal (i sale z samych wymiarów — prostokąty, których obrys jest ścianą `SCIANY`) ustawione na wspólnym rzucie: rzut przesunięty i obrócony (`R(obrot)·(p − srodek) + przesuniecie`, obrót przeciwnie do ruchu wskazówek zegara);
- **podział rzutu** — jeden rzut obiektu bez przesunięcia i sale narysowane na nim w CRM;
- **ściany przesuwne** — odcinek na środku styku obrysów dwóch sal (warstwa `PODZIAL_<n>`); odcinki warstw ścian leżące wzdłuż niego (do 5°) w pasie `pas_m` (0,05–0,6 m) i w jego zasięgu są wycinane, więc po otwarciu ściany przesuwnej sale są jedną salą, a zamknięta ściana przesuwna jest ścianą jak w „Sale łączone”;
- warstwa `CZESCI_SAL` rzutów jest pomijana (części są w `sale`), ich warstwy `PODZIAL*` zostają liniami `PRZESUWNE_Z_RZUTU`; złożony DXF ma części na wyłączonej warstwie `CZESCI_SAL` (opis „nazwa; wysokość m” w środku obrysu);
- wynik jak z `/v1/rzut`: `raport` (części, ściany przesuwne, ostrzeżenia, `uklad`: liczba rzutów, sal i ścian przesuwnych) i `pliki` (`dxf`, `podglad`, `linie`); części i ściany przesuwne są sprawdzane jak w rzucie od architekta — np. ściana przesuwna, która nie leży między dwiema salami, to błąd.

## Modele 3D sprzętu

`models.py` zamienia model od producenta na model do wizualizacji. Producenci udostępniają modele (np. Meyer Sound — Revit, SketchUp, Archicad, 3ds Max, MicroStation, Rhino przez bimobject.com i rysunki AutoCAD 3D); program, w którym je otworzysz, eksportuje do formatu wymiany.

- **Wejście:** GLB / glTF, OBJ (z MTL i teksturami), STL, PLY, 3MF, OFF, 3DXML albo ZIP z modelem i teksturami (np. OBJ + MTL + PNG). FBX, DAE, 3DS, SKP, RVT, MAX i 3DM trzeba najpierw wyeksportować (najlepiej do glTF/GLB). Limity: plik do 250 MB (przez usługę), 500 tys. trójkątów (ostrzeżenie od 150 tys.), ZIP do 400 plików i 1 GB po rozpakowaniu.
- **Jednostki i ułożenie:** producenci zapisują modele w mm, cm, m albo calach, z osią Z albo Y w górę. Gdy karta ma wymiary, wybierana jest jednostka i ułożenie (obrót, bez odbicia), przy których wymiary modelu najlepiej zgadzają się z kartą; różnica powyżej 5% daje ostrzeżenie. Przodu (+Z czy −Z) z wymiarów nie da się odczytać — `--obrot 180`. Bez wymiarów: jednostkę i oś można podać (`--jednostka`, `--os`), inaczej przyjmowane z formatu i wielkości (z ostrzeżeniem).
- **Wynik** — układ glTF: metry, Y w górę, przód w stronę +Z, początek na środku podstawy:
  - `.glb` — przeglądarka (three.js), Capture (MVR), edytor;
  - `.usdz` — Apple: Quick Look na Macu, AR Quick Look na iPhonie, RealityKit (`usdz.py`: warstwa USDA, materiały `UsdPreviewSurface`, tekstury PNG, archiwum bez kompresji z danymi od pełnych 64 bajtów — `check_usdz` to sprawdza);
  - tekstury w GLB i USDZ zmniejszane do 2048 px (dłuższy bok) — więcej nie widać w wizualizacji, a pliki rosną;
  - `_podglad.png` — obraz 800 × 800 do karty sprzętu (3/4 z przodu, jasne tło; własny rasteryzator z buforem głębokości — serwer nie ma OpenGL);
  - `_raport.json` — format, trójkąty, tekstury, jednostka, oś pionowa w pliku, wymiary modelu i karty, różnica, ostrzeżenia.
- OBJ: tekstura zastępuje kolor `Kd` (tak pokazują programy 3D), więc w GLB kolor bazowy jest biały.
- **W scenie:** wpis katalogu z `model_glb` (ścieżka do GLB po zamianie) stawia model zamiast bryły zastępczej — głośnik, urządzenie oświetleniowe (korpus pod punktem montażu, jak bryły zastępcze), stanowisko DJ, inne elementy. Model trafia do GLB dla przeglądarki i do MVR z kolorami ścian (kolor materiału albo tekstury w środku ściany; same tekstury — później). Osie: glTF (Y w górę, przód +Z) → element sceny (Z w górę, przód +X do widowni, lewa strona urządzenia +Y).

## Usługa HTTP (serwer)

`server.py` — usługa dla CRM na tym samym serwerze: `python -m mavinci_cad serwer` (domyślnie `127.0.0.1:8765`), dostęp tylko z nagłówkiem `Authorization: Bearer <MAVINCI_CAD_TOKEN>`.

- `GET /v1/zdrowie` — `{"ok": true, "wersja": 1}`;
- `POST /v1/rzut[?jednostki=…&skala=N]` — rzut obiektu (DXF, DWG, wektorowy PDF; `skala` — N dla PDF w skali 1:N bez opisanych wymiarów): `raport` (podsumowanie sali, części sal z nazwą, wysokością, polem i obrysem, ściany przesuwne, ostrzeżenia) i `pliki` (`podglad` PNG, `linie` — linie rzutu dla edytora wizualizacji w JSON `mavinci-rzut-linie`, `dxf` — gdy plik był DWG albo PDF). DWG wymaga LibreDWG na serwerze (`MAVINCI_DWG2DXF`) — bez niego komunikat, żeby wyeksportować DXF albo PDF;
- `POST /v1/uklad` — układ sal albo podział rzutu (`room_layout.py`, ZIP z `uklad.json` i rzutami DXF): `raport` i `pliki` (`dxf`, `podglad`, `linie`) jak z `/v1/rzut` (opis wyżej, „Układ sal i podział rzutu”);
- `POST /v1/pakiet` — paczka wizualizacji (`package.py`): ZIP z `scena.json`, opcjonalnie `rzut.dxf|.dwg|.pdf` (części sal wybrane w `venue.parts` liczone od nowa jak w „Sale łączone”), `modele/*.glb` i `grafika/*.png` (grafiki na frontach ekranów LED, telewizorów i ścianek — `params.image` elementu; na froncie mozaika do 120 kratek w 48 kolorach, `geometry.picture_mesh`; brak pliku — ostrzeżenie; od u461 wspólny obraz na kilka ekranów — `params.image_canvas` `[szerokość, wysokość]` całości [m] i `params.image_part` `[od lewej, od dołu, do prawej, do góry]` (0–1): obraz przycięty do proporcji całości, na froncie jego część — części liczy CRM, `screenSpans`); `pliki`: `capture_mvr`, `capture_mvr_glb`, `mapp3d`, `mapp3d_dxf`, `mapp3d_glosniki`, `web_glb`, `rzut_png`, `scena` oraz widoki z GLB (`render_views`): `widok_scena` (scena z widowni), `widok_calosc` (cała sala z góry), `obrot_0…7` (8 widoków dookoła — obracany podgląd w linku dla klienta) i `scena_usdz` (Quick Look na Macu, AR na iPhonie; od u403 bez nakrycia stołów); od u410 kopie ze znakiem wodnym dla linku klienta: `widok_scena_znak`, `widok_calosc_znak`, `rzut_png_znak`, `obrot_0_znak…obrot_7_znak` (JPEG, `watermark.py`, od u427 jak w bankach zdjęć, od u433 bez linii: mały adres strony wielkimi literami z 8% krycia (od u435) w rzędach przesuniętych co drugi o pół kroku — `znak.tekst` w `scena.json`, domyślnie www.mavinci.pl, bez „https://” — czcionką nagłówków marki — `znak.font`: `znak/font.ttf|otf` w paczce, bez niej DejaVu Sans z matplotlib — i logo marki na środku z 8% krycia — `znak.logo`: `znak/logo.png|jpg|webp` w paczce; ten sam wzór co nakładka w linku, w skali wysokość obrazu / 700 px); pliki bez znaku zostają dla zespołu; widoki rysuje `models.render_preview` (trójkąty o ramce do 4 × 4 px liczone razem, bryły powtórzone w węzłach — raz; obraz piksel w piksel jak wcześniej);
- `POST /v1/model?w=…&d=…&h=…[&jednostka=…&os=…&obrot=…]` — treść żądania to plik modelu (z `Content-Length` albo strumieniem `chunked`, do 250 MB), nazwa w nagłówku `X-Filename`; odpowiedź: `raport` i `pliki` (`glb`, `usdz`, `podglad` w base64); błąd — `{"blad": "…"}` z kodem 400/401/413/503/504.

Plik trafia od razu na dysk, kawałkami (usługa nie trzyma go w pamięci), a potem jest przetwarzany w osobnym procesie (`python -m mavinci_cad model …`) z limitem czasu (300 s), procesora i pamięci (3 GB) — uszkodzony albo ogromny plik od producenta nie zatrzymuje usługi. Jedno zadanie naraz, kolejne czeka do 5 minut. Pliki są tylko w katalogu tymczasowym zadania.

Zadanie liczy w jednym wątku (`OMP_NUM_THREADS`, `OPENBLAS_NUM_THREADS`, `MKL_NUM_THREADS` = 1, `MALLOC_ARENA_MAX` = 2): limit pamięci liczy też samą rezerwację, a biblioteki liczące i malloc rezerwują ją osobno na każdy rdzeń serwera — na wielordzeniowym VPS potrafiło to przerwać „Przelicz” wizualizacji, choć zadanie zajmuje ok. 0,6 GB. Zadanie przerwane bez komunikatu „Błąd: …” podaje w CRM przyczynę (`job_failure`: sygnał systemu — np. „zatrzymane przez system — najczęściej brak pamięci serwera” — albo ostatni wiersz błędu Pythona), a koniec błędu trafia do logu usługi (`pm2 logs mavinci-cad`).

### Serwer (VPS)

`yarn deploy` wysyła `cad-service/` na serwer (bez `.venv`) i uruchamia `deploy/install.sh`:

- środowisko `.venv` i biblioteki z `requirements-server.txt` (instalowane ponownie tylko po zmianie tego pliku); `GET /v1/zdrowie` podaje w `brak` biblioteki, których nie da się zaimportować, a skrypt wtedy ostrzega. Test `test_jobs_need_only_server_requirements` liczy paczkę, rzut i model z samymi bibliotekami z tego pliku (i ich zależnościami) — u405: trimesh korzystał po cichu ze scipy, którego na serwerze nie było, i „Przelicz” kończył się błędem `No module named 'scipy'`;
- usługa PM2 **`mavinci-cad`** (`deploy/ecosystem.config.cjs`): `127.0.0.1:8765`, token z `.env` CRM;
- sprawdzenie `GET /v1/zdrowie`.

Skrypt nie zatrzymuje wdrożenia CRM — gdy czegoś brakuje, wypisuje, co zrobić. Przy pierwszym wdrożeniu sam:

1. doinstalowuje Pythona z modułem venv (`apt-get install python3 python3-venv`, gdy działa jako root — `yarn deploy` łączy się jako root); wymagany Python 3.10 lub nowszy;
2. losuje token `MAVINCI_CAD_TOKEN` i dopisuje go do `.env` CRM (`/var/www/mavinci/frontend/.env`), gdy go tam nie ma — wartość nigdzie się nie wyświetla, a CRM wczytuje ją przy przeładowaniu w tym samym wdrożeniu;
3. pokazuje obecne limity nginx (`client_max_body_size`, `proxy_read_timeout`, `proxy_send_timeout`).

Ręcznie zostaje tylko nginx (konfiguracji serwera nie ma w repozytorium, a błędna zmiana zatrzymałaby stronę): w bloku serwera mavinci.pl `client_max_body_size 260m; proxy_read_timeout 900s; proxy_send_timeout 900s;`, potem `nginx -t && systemctl reload nginx` — inaczej modele powyżej obecnego limitu i długie zamiany się nie udadzą.

Opcjonalnie w `.env` CRM: `MAVINCI_CAD_URL` (domyślnie `http://127.0.0.1:8765`). Podgląd pracy usługi: `pm2 logs mavinci-cad`.

## Capture (MVR)

Plik ma taką strukturę, jaką zapisuje sam Capture:

- **Geometria.**
  - 3DS w milimetrach. Zapis 3DS jest bajt w bajt zgodny z plikami z eksportu Capture — sprawdzone na 891 siatkach z przykładowego MVR Capture 2023.1.6.
  - Flagi widoczności krawędzi (bit 0 = CA, bit 1 = BC, bit 2 = AB): przekątne płaskich ścian są ukryte, więc w widokach siatki Capture rysuje same kontury — bez „krzyży” na podłodze, podestach i blatach. Capture zapisuje takie flagi we własnym eksporcie.
  - Wariant `_glb.mvr` ma geometrię glTF; Capture wczytuje GLB w MVR od wersji 2023.1.2.
- **Bryły powtarzalne** (podesty, kabinety LED, segmenty kratownicy, skrzynie) są zapisane jako Symdef + Symbol. Każda sztuka jest osobnym obiektem, więc liczy się w inwentaryzacji Capture.
- **Urządzenia oświetleniowe** są zapisane jako `Fixture` z zastępczym plikiem GDTF `Producent@Model@Mavinci.gdtf` (tak jak w eksporcie Capture). Przy imporcie Capture proponuje dopasowanie do swojej biblioteki. Wybrane dopasowanie warto wpisać do katalogu (`capture.gdtf_manufacturer` / `capture.gdtf_name`, a do tego tryb `capture.dmx_mode` / `capture.dmx_channels`) — to jest powiązanie sprzętu CRM z biblioteką Capture. Typu spoza biblioteki Capture nie doda — trzeba go wskazać w oknie „Identyfikuj urządzenia” przyciskiem „Identyfikuj…”.
- **Adresy DMX** (od u408): urządzenie z adresem z edytora (`params.dmx` — `[uniwersum, adres]`, adres 1–512) ma `Addresses` z jednym `Address break="0"` — adresem bezwzględnym (uniwersum − 1) × 512 + adres, jak w specyfikacji MVR. Według podręcznika Capture MVR niesie geometrię, tekstury i patch, a Capture importuje wszystkie dane — urządzenia przychodzą zaadresowane; konsola (Art-Net / sACN) steruje nimi po połączeniu uniwersów w zakładce Universes. Liczba kanałów to tryb z katalogu (`capture.dmx_mode` / `capture.dmx_channels`) — ten sam tryb trzeba wybrać w konsoli. Bez adresu (albo z błędnym) — urządzenie bez `Addresses`, jak dotąd.
- **Mocowanie urządzeń** jest jak w GDTF: urządzenie wiszące ma macierz bez obrotu, a stojące jest obrócone o 180° wokół X.
- **Identyfikatory UUID** są stałe dla tego samego elementu sceny. Ponowny eksport aktualizuje te same obiekty.
- **Powiązanie z CRM:** w `UserData` zapisane jest powiązanie każdego obiektu z pozycją magazynu (`equipment_id`).

Warstwy w Capture: Sala, Scena, Ekran LED, Konstrukcje, Oświetlenie, Nagłośnienie, Meble, Parkiet, Efekty i dodatki.

## MAPP 3D

Główny plik to **gotowy projekt `_mapp3d.mapp`** — otwiera się w MAPP 3D (File → Open Project) i od razu da się liczyć predykcję (Predict). Sprawdzone w MAPP 3D 1.26.1: projekt się otwiera, predykcja liczy się na wszystkich powierzchniach, a zapis z MAPP 3D zostawia głośniki, geometrię i mikrofony bez zmian.

W projekcie są:

- **rysunek** `_mapp3d.dxf` jako warstwa „Layer 1 (DXF)”, w metrach (jak po File → Import → DXF);
- **wszystkie głośniki** z wizualizatora, w liczbie skrzyń jak w scenie — stos 2 × 900-LFC jako system Groundstacked, każda LINA i każdy głośnik punktowy jako Individual Loudspeaker; kilka elementów o tej samej nazwie dostaje numery („System Liniowy - LINA (2) 1”) — osobne gUID i wyjścia procesora (u463: przy powtórzonym gUID MAPP 3D wczytywał tylko pierwszy);
- **powierzchnie do predykcji** (Geometry, Predict i Through włączone) — Free Draw na podłodze sali z przesunięciem na wysokość uszu, jak radzi pomoc MAPP 3D:
  - parkiet — widownia stojąca, 1,7 m;
  - reszta sali od 1 m przed sceną do tylnej ściany, 0,5 m od ścian — widownia siedząca, 1,2 m (wycięta wokół parkietu na wypukłe kawałki, bez nakładania); bez sceny w scenie (u463) — od przedniej ściany, bez przycinania;
  - sala o nieregularnym kształcie, taras, plener — strefy widowni podane w scenie: `venue.audience_areas` (wielokąty w układzie sceny; od u456 niewypukłe — np. część sali z wcięciem przy barze albo łukiem — dzielone na wypukłe kawałki z tą samą nazwą: obrys uproszczony do 10 cm, trójkąty metodą uszu łączone, dopóki zostają wypukłe; obrys przecinający sam siebie — błąd; części sal z rzutu przycięte do 1 m przed sceną, gdy w scenie jest scena; strefy z edytora — jak narysowane, u463);
  - bez rzutu sali — prostokąt wokół stołów i parkietu z zapasem 1,5 m;
- **mikrofony**: środek i tył sali (1,2 m) oraz środek parkietu (1,7 m) — Measurement View działa od razu; gdy punkt wypada poza strefami (np. wygięty taras), mikrofon staje w strefie;
- **procesor GALAXY 816 1**: każdy zestaw (pozycja sceny) na własnym wyjściu nazwanym jak zestaw (SUB L, MAIN L…); powyżej 16 zestawów — wspólne wyjście 16 i uwaga w raporcie;
- siatka dopasowana do rysunku (zapas 5 m) i widok startowy na całą salę.

Plik `.mapp` to archiwum ZIP z plikami XML. Procesor (`deviceconfiguration.xml`, `compassimport.xml`) i ustawienia domyślne pochodzą z szablonu `mavinci_cad/data/mapp3d_szablon.zip` — projektu zapisanego w MAPP 3D 1.26.1 (bez danych projektu). Pobór prądu skrzyń jest w tabeli `MAPP_CURRENT_A` (wartości z MAPP 3D); dla modelu spoza tabeli raport ma uwagę.

Rysunek `_mapp3d.dxf` jest też osobno — do importu w innym projekcie MAPP 3D. MAPP 3D importuje DXF 2013 i nie przyjmuje polilinii, łuków, okręgów, ścian 3D, kreskowań, wymiarów, splajnów ani elips. Dlatego plik zawiera **wyłącznie odcinki (LINE)**, w metrach, bez bloków.

- Rysunek jest już w układzie sceny. MAPP 3D zachowuje położenie i obrót rysunku, a punkt zero jest tam, gdzie zwykle w MAPP 3D: na środku przedniej krawędzi sceny, na podłodze.
- Przy imporcie wybierz jednostki: **metry**.
- Warstwy:
  - `SALA_*` — rzut; ściany i słupy wyciągnięte do wysokości sali;
  - `SCENA`, `EKRAN_LED`, `KONSTRUKCJE`, `OSWIETLENIE`, `NAGLOSNIENIE`, `MEBLE`, `PARKIET`, `EFEKTY`;
  - `NAGLOSNIENIE_KIERUNEK` — strzałki 2 m w kierunku każdego zestawu;
  - `ODNIESIENIE_0` — osie w punkcie zero.

Tabela `_mapp3d_glosniki.csv` (separator `;`, przecinek dziesiętny) opisuje te same obiekty co projekt — do ręcznego wstawiania (Insert → Loudspeaker System…) w innym projekcie:

- nazwa, typ w MAPP 3D, model, elementy systemu, sprzęt z magazynu;
- punkt odniesienia (Reference Point), X, Y, Z tego punktu, z (Pan) i y (Tilt, dodatni w dół); x (Roll) zostaje 0;
- procesor i wyjście.

Punkty odniesienia (sprawdzone w MAPP 3D 1.26.1 — wstawiony głośnik pokrywa się z rysunkiem):

- **Individual Loudspeaker** — „Front of Loudspeaker” (domyślny w oknie): środek przedniej ściany skrzyni. Tak MAPP 3D zapisuje położenie w pliku projektu;
- **Groundstacked Loudspeaker System** — „Front”: przód podstawy, środek szerokości, poziom podłogi stosu;
- MAPP 3D obraca głośnik wokół punktu odniesienia (Pan, potem Tilt), a przy zmianie punktu w Object Settings przelicza współrzędne i zostawia głośnik na miejscu.

Stos jest jednym systemem Groundstacked, gdy katalog podaje `mapp.groundstack` — nazwę elementu nad podstawą z listy MAPP 3D (np. `"900-LFC front facing"` przy podstawie 900-LFC). Bez niej każda skrzynia jest osobnym głośnikiem Individual Loudspeaker.

**Skrzynie w stosie** (u437, `scene.speaker_cabinets`, jak „Skrzynie w stosie” w CRM i na Macu): `params["rear"]` i `["invert"]` — listy true/false, `["delays"]` — opóźnienia w ms (0–1000), po jednej wartości na skrzynię od góry (jak kąty grona). Skrzynia tyłem (kardioida) jest obrócona o 180° wokół środka korpusu — razem z olinowaniem MRK-900 (bryły, GLB, MVR). W MAPP 3D skrzynia tyłem to osobny Individual Loudspeaker obrócony o 180° (Pan), z punktem odniesienia na swoim przodzie, czyli z tyłu stosu; skrzynie z innym opóźnieniem albo polaryzacją idą na osobne wyjście GALAXY („SUB L TYŁ”), a tabela ma kolumny „Kierunek”, „Opóźnienie wyjścia [ms]” i „Polaryzacja wyjścia”. System Groundstacked zostaje tylko wtedy, gdy wszystkie skrzynie stoją przodem z tymi samymi ustawieniami — elementu skrzyni tyłem w systemie MAPP 3D nie sprawdzono. Opóźnienia i polaryzacji nie ma jeszcze w pliku .mapp (zapisu tych pól przez MAPP 3D nie sprawdzono na projekcie) — raport projektu (`ustawienia_wyjsc`) i ostrzeżenia przeliczenia mówią, co ustawić na którym wyjściu. 900-LFC wg Meyer Sound („QuickFly Rigging”): na podłożu najwyżej 3 skrzynie, kardioida — trzy skrzynie, jedna tyłem, skrzynia tyłem z odwróconą polaryzacją i +3,8 ms.

**Grona** (`arrays.py`): głośnik z ramą do gron w katalogu (`mapp.array_frame`, np. `"MG-MINA forward"` dla LINA) stoi w scenie jako grono — w MAPP 3D jeden „Flown Loudspeaker System” z ramą i kątami między skrzyniami (`params["splays"]`, jeden kąt na skrzynię). `params["array"] = False` — skrzynie osobno. Grono stojące (np. 3 × LINA na 900-LFC — w MAPP 3D LINA stoi w systemie Groundstacked tylko na 750-LFC) ma ramę u góry, a dół leży na wierzchu suba. Skok skrzyń i położenie ramy zmierzone w MAPP 3D 1.26.1 dla LINA z ramą MG-MINA forward: 0,22 m i 0,04 m nad górną skrzynią (`MAPP_ARRAY_PITCH`, `MAPP_FRAME_OFFSET`); dla innych ram i modeli tabela pisze „nie sprawdzone w MAPP 3D”. Podwieszenia bez ramy w katalogu idą skrzynia po skrzyni.

**Meyer Sound** (`meyer.py`, te same liczby co `visualizationMeyer.ts` w CRM i `VisualizationMeyer.swift` na Macu): LINA i 900-LFC są modelami z plików CAD producenta (`mavinci_cad/data/meyer/*.glb` — te same pliki co `public/models/meyer/` w CRM; bez pliku — bryły z rysunków wymiarowych; kolory ścian), grono LINA z ramą MG-MINA ma olinowanie QuickFly — skrzynie obracają się wokół przedniego sworznia GuideALinks, kąty tylko z łączników (0; 0,5; 1–11°), rama MG-MINA/LINA (610 × 524 × 76 mm) nad gronem w orientacji `grid` = `down` (górna LINA 0° albo 5° w dół) albo `up` (5° albo 10°), stos na podłodze stoi na ramie (`ground_frame`, domyślnie tak; kąt dolnej LINA z etykiety łącznika `base`: 0–11 = −5°…+6°). Rama i łączniki to osobne części („Rama MG-MINA/LINA”, „Łączniki GuideALinks”). W MAPP 3D kąt górnej skrzyni idzie do pochylenia systemu (kąt przy ramie 0), punkt ramy — 0,04 m nad przodem górnej skrzyni. 900-LFC: model skrzyni bez olinowania (uchwyty), olinowanie MRK-900 — łączniki GuideALinks nad skrzynią i sworznie — z osobnego pliku `MRK-900.glb` jako część „Olinowanie MRK-900” na każdej skrzyni (`rigging` w stosie, podwieszone zawsze; od u399), stos na podłodze na wózku MCF-900 (`caster`; skrzynie 0,158 m wyżej, najwyżej dwie — ostrzeżenie) i grono podwieszone pod ramą MG-LEOPARD/900, gdy katalog ma `array_frame` od MG-LEOPARD — osobne części „Wózek MCF-900” i „Rama MG-LEOPARD/900” w położeniu z pliku CAD Meyer; w MAPP 3D stos na wózku jest o wózek wyżej.

**Uchwyty LINA i sztyca w subwooferze** (u438, `meyer.py` — `hardware_kind`, `hardware_mesh`; `geometry.py` — `speaker_pole`; `structures.py` — `pole_parts`; te same liczby co `visualizationMeyer.ts`, `visualizationScene.ts` i `visualizationStructures.ts` w CRM oraz `VisualizationMeyer.swift`, `VisualizationSpeakerStack.swift` i `VisualizationStructures.swift` na Macu): `params["hardware"]` LINA — `"mya"` (jarzmo MYA-MINA/LINA: podwieszone do 3 skrzyń, `item.z` — wierzch płytki jarzma, oś obrotu 412,4 mm niżej; na podłożu i statywie — odwrócone na adapterze 35 mm, do 2 skrzyń, oś 505,2 mm nad wierzchem sztycy; płytka MPA-2 przy dwóch skrzyniach, MPA-3 przy jednej i trzech) albo `"mub"` (uchwyt U MUB-MINA/LINA na podłożu albo na sztycy, do 2 skrzyń; `params["pole_mount"] = False` — bez adaptera, na podłożu). Skrzynie na GuideALinks przy 0°; pochylenie elementu obraca je wokół osi uchwytu (sworzeń jarzma, tylna śruba uchwytu U), jarzmo zostaje pionowo, uchwyt U poziomo — położenia w `Rig.cabinets` bez pochylenia elementu (dodaje je macierz elementu), części uchwytu w `Rig.hardware.parts`. Wymiary i położenie osi względem LINA — z rysunku Meyer Sound „LINA 2D” (lina_2d.dwg), limity skrzyń i pochylenia — z „QuickFly Rigging” (ostrzeżenia, nie błędy). W MAPP 3D skrzynie na uchwycie idą osobno (Individual Loudspeaker, punkt odniesienia — przód skrzyni po obrocie, pochylenie = pochylenie elementu + kąt skrzyni; uchwytu w MAPP 3D nie sprawdzono). `params["pole"]` głośnika w stosie na podłodze — sztyca w gnieździe na wierzchu górnej skrzyni, długość nad skrzynią [m] (do 4 m): Gravity SP 2332 B do 1,40 m, dłuższa — TLS P 431, osobna część „Sztyca Gravity …” od wierzchu stosu (900-LFC z olinowania, gotowy model — (n − 1) × karta + model, inne — n × karta).

**Uchwyt U w obu ustawieniach, kąty skrzyń na uchwycie, line array bez kardioidy** (u444, `meyer.py` — `_hardware_rig`, `hardware_mesh`; jak `hardwareRig` w CRM i `SceneMeyer.hardwareRig` na Macu): Meyer Sound „QuickFly Rigging” — na podłożu i sztycy jedna LINA w ustawieniu maksymalnego uptiltu (szczelina z przodu) od 0° do +20°, w ustawieniu maksymalnego downtiltu (uchwyt obrócony o 180°, szczelina z tyłu) od +10° do −10°; dwie — tylko 0°, +5°, +10° w obu ustawieniach. Pochylenie w dół (`tilt` > 0) obraca uchwyt (`ubracket-back`, `Hardware.reversed`): przednia śruba skrzyni w przednim otworze osi szczeliny, obrót wokół niej; w górę jedna LINA obraca się wokół tylnej śruby (szczelina), dwie — wokół przedniej (dół szczeliny, otwory tylne). Śruby uchwytu (`ubolt`, „Śruby uchwytu MUB-MINA/LINA”) w punktach dolnej skrzyni: 63,5 mm za osią sztycy na 63,5 mm i 61,5 mm przed nią na 52,6 mm nad spodem płyty przy 0° — z rysunku LINA 2D („MUB-MINA_SIDE-ASSY_POLE_x2-MINA_A/B”). `params["splays"]` (jak w gronie, pierwszy 0) — kąty między skrzyniami na tylnych GuideALinks także na jarzmie i uchwycie U (Meyer Sound ich dla uchwytów nie podaje; skrzynia na uchwycie przy pochyleniu). LINA — skrzynie zawsze przodem (bez `rear`, osobnych opóźnień i polaryzacji: systemu liniowego nie łączy się kardioidalnie). Test `test_mub_reversed_and_splays`.

**Uchwyt U podwieszony** (u537, `meyer.py` — `hardware_kind`, `_hardware_rig`, `hardware_mesh`): `params["hardware"] = "mub"` także przy `stack = "flown"` — układ z podłoża odbity w pionie (płyta na górze w `item.z`, skrzynie pod nią, śruby w punktach górnej skrzyni), bryły `ubracket-hung` / `ubracket-hung-back` (szczelina z tyłu przy pochyleniu w górę). Meyer Sound „QuickFly Rigging”: do 5 LINA (z kratownicy na obejmie 2), jedna od +10° do −20°, kilka — +10°, 0°, −5°, −10°, −20° (ostrzeżenia). Test `test_mub_hung`.

**Lampy Portman P1 EVO i P2 EVO** (u439, `structures.py` — `portman_model`, `portman_parts`, `portman_base_mesh`; te same liczby co sekcja „Portman” w `visualizationStructures.ts` w CRM i `SceneStructures.portman*` w `VisualizationStructures.swift` na Macu): lampa `fixture` typu `retro`, której karta ma markę Portman (albo nazwę od „Portman”) i model P1 / P2 (bez P1 Hexaline i wersji mini), dostaje bryłę z rysunków wymiarowych z instrukcji producenta, nie z wymiarów karty ani z `cells` / `layout`. P1 EVO (1002 × 842 × 168 mm): dwie obręcze z rury Ø 23 mm spięte 8 łącznikami, 7 komórek sześciokątnych (202 mm między wierzchołkami, rozstaw 235 mm) na 6 szprychach, z tyłu skrzynka elektroniki z wyświetlaczem i przyciskami; jarzmo z dwóch łuków pod osią obrotu z piastami, tulejami i dźwigniami zacisku, poprzeczkami i stopką z otworem 13 mm; oś obrotu 446,5 mm nad spodem jarzma — `aim` obraca głowicę w jarzmie, jarzmo zostaje. P2 EVO (1687 × 189 mm): kręgosłup 52 × 52 mm, 6 komórek co 274,3 mm w 3 ramionach na zawiasach z pokrętłami, skrzynka elektroniki i 2 uchwyty montażowe z tyłu; bez pochylenia (`aim` pominięte). Komórka: ramka czoła, okno plastra cofnięte o 4 mm, 31 soczewek plastra, pasek GLOW (P1 — promieniście, P2 — wzdłuż kręgosłupa), radiator. P2 stojąca (`mount: standing` bez `stand`) stoi na podstawie z zestawu (324 × 286 mm, gniazdo do 49 mm, przedłużka do 207 mm) — osobna część „Podstawa Portman P2 EVO z przedłużką” (SceneObject), lampa 207 mm wyżej (wierzch 1894 mm); na statywie Gravity i wisząca — bez podstawy. Model 3D wgrany na kartę sprzętu ma pierwszeństwo (wtedy bez podstawy).

**Głowa ruchoma Claypaky A.leda B-EYE K10** (u470, `structures.py` — `BEE_EYE_K10`, `bee_eye_model`, `bee_eye_height`, `bee_eye_parts`; te same liczby co sekcja „A.leda B-EYE K10” w `visualizationStructures.ts` w CRM i `SceneStructures.BeeEye` w `VisualizationStructures.swift` na Macu): głowa ruchoma (`fixture` typu `moving_head`), której karta ma K10 w modelu albo nazwie i A.leda / Claypaky / B-EYE / Bee Eye(s) w marce, modelu albo nazwie, dostaje bryłę z rysunku wymiarowego z instrukcji Claypaky, niezależnie od wymiarów karty: wysokość z głowicą w górę 479 mm, poziomo 423 mm, jarzmo 358 mm, podstawa 360 × 253 mm na 4 stopkach (wyświetlacz z przodu, uchwyty po bokach), oś pochylenia 299 mm nad spodem, głowica Ø 248 mm (180 mm przed osią, 110 mm za nią) z wgłębioną kratką wentylacji, pierścieniem czoła i 19 soczewkami (1 + 6 + 12) w płycie czoła; pochylenie i obrót (`aim`) jak w innych głowach.

**Reflektor profilowy Stairville RevueLED 150 Profile** (u531, `structures.py` — `REVUE_150`, `revue_model`, `revue_height`, `revue_parts`; te same liczby co sekcja „Stairville RevueLED 150 Profile” w `visualizationStructures.ts` w CRM i `SceneStructures.Revue150` w `VisualizationStructures.swift` na Macu): projektor (`fixture` typu `gobo`), którego karta ma „RevueLED 150” i „Profile” / „Profil” w marce, modelu albo nazwie, dostaje bryłę z instrukcji Thomann (W × H × D 360 × 465 × 643 mm) i zdjęć produktu, nie z wymiarów karty: bryła obrotowa wzdłuż osi świecenia (tylna obudowa Ø 196 mm z wentylatorem, wyświetlaczem i uchwytami, szyjka, korpus Ø 203–208 mm z 4 dźwigniami noży — z nimi 360 mm w poprzek, tubus Ø 167 mm z pokrętłami ostrości, przód Ø 205 mm), kwadratowa ramka filtra 205 × 205 mm z otworem na soczewkę Ø 132 mm, pałąk z płaskownika 40 × 6,7 mm (246 mm) z piastami i pokrętłami blokady; oś pochylenia 266 mm przed tyłem i 361 mm nad poprzeczką. Stojąca stoi na poprzeczce, wisząca wisi poprzeczką w punkcie montażu; `aim` pochyla głowicę −90…90° (0° — soczewką poziomo w przód). Model 3D wgrany na kartę sprzętu ma pierwszeństwo.

**Panel matrycowy Cameo Matrix Panel 3 WW** (u532, `structures.py` — `MATRIX_3WW`, `matrix_model`, `matrix_height`, `matrix_parts`; te same liczby co sekcja „Cameo Matrix Panel 3 WW” w `visualizationStructures.ts` w CRM i `SceneStructures.Matrix3ww` w `VisualizationStructures.swift` na Macu): lampa retro (`fixture` typu `retro`), której karta ma „Matrix Panel 3 WW” albo „CLMP3WW” w marce, modelu albo nazwie, dostaje bryłę z rysunku wymiarowego producenta (Adam Hall, D001819), nie z wymiarów karty ani z `cells` / `layout`: panel 580 × 580 × 65 mm z frontem z 25 otworami Ø 90 mm co 116 mm (odbłyśniki z diodami), po dwa zatrzaski na każdym boku, z tyłu złącza, wyświetlacz i ucho do linki; pałąk z ceownika 40 × 10 × 2,5 mm (613 mm) z odgięciem do płytki z hakiem, podkładką i pokrętłem z dźwignią (z pokrętłami 637,7 mm); oś pochylenia w środku panelu, 33,5 mm za frontem i 341 mm od poprzeczki. Stojący stoi na poprzeczce, wiszący wisi poprzeczką w punkcie montażu; `aim` pochyla panel −90…90° (0° — frontem poziomo w przód). Model 3D wgrany na kartę sprzętu ma pierwszeństwo.

**Głośniki QSC K10.2, K12.2 i KS212C** (u441, `structures.py` — `qsc_model`, `qsc_parts`, wpisy `LIBRARY` z `built`; te same liczby co `visualizationQsc.ts` w CRM i `SceneStructures.qscMeshes` w `VisualizationStructures.swift` na Macu): głośnik, którego karta ma markę QSC i model K10.2, K12.2 albo KS212C, dostaje zamiast prostopadłościanu bryłę z rysunków producenta — w miejscu gotowego modelu (`library_mesh`, wysokość od środka). K10.2 i K12.2 — z rysunków wymiarowych instrukcji K.2 Series (skala 1:6, obrys z góry i profil z boku z wektorów PDF): front lekko wklęsły z maskownicą na narożnikach, zwężenie do tyłu, ścięty tylny narożnik („angled back”), spadek wierzchu i zaokrąglona tylna krawędź, wnęka uchwytu na wierzchu z odlewem, punkty M10 i M8, nóżki, logo z diodą; z tyłu moduł z panelem i wyświetlaczem (jeden moduł we wszystkich K.2), uchwyt boczny we wnęce i nóżki monitorowe na skosie. KS212C (622 × 394 × 851 mm z kółkami) — z rysunku „KS212C Dimensions”: skrzynia ze ściętymi krawędziami, płyta frontu z dwoma otworami, uchwyty i gniazdo M20 na wierzchu, nóżki na spodzie i lewym boku, gniazda na nóżki i drugie M20 na prawym boku, z tyłu moduł, listwy ochronne, otwory i cztery kółka. W poziomie (0, 0) to oś gniazda sztycy (K.2 — pionowe gniazdo w spodzie, 174 / 203 mm od frontu; KS212C — M20 na wierzchu, 449 mm od frontu), więc statyw i sztyca trafiają w gniazdo; wierzch stosu KS212C — 622 mm.

**KS212C na boku** (u443, `structures.py` — `QSC_KS_SIDE`, model `QSC-KS212C-side` w `LIBRARY`; `geometry.py` — `speaker_laid`; jak `speakerLaid` w CRM i `SceneSpeakerLay` na Macu): instrukcja QSC KS Series — KS212C w stos tylko na boku (najwyżej 2): leży na nóżkach lewego boku, nóżki skrzyni wyżej wchodzą w gniazda prawego boku skrzyni niżej. Stos KS212C (`count` > 1) zawsze leży, jedna skrzynia — `params["lay"] == "side"`. Bryła ta sama, położona na lewym boku (obrót wokół osi x), w poziomie (0, 0) w osi gniazda M20 prawego boku, wysokość na boku 394,3 mm, skok stosu 386,2 mm (szerokość bez nóżek — głębokości gniazd rysunek nie podaje, przyjęte na całe nóżki); sztyca (`pole`) od gniazda na boku górnej skrzyni, w tabeli MAPP 3D skrzynie w środkach na boku („na boku”). Test `test_qsc_ks_laid`.

**Kratownice, windy, oświetlenie i gotowe modele głośników** (`structures.py`, te same liczby co `visualizationStructures.ts` i `visualizationLibrary.ts` w CRM oraz `VisualizationStructures.swift` na Macu; od u400): segment kratownicy to Alustage System Quadro 290 (rury 50 × 2 mm, diagonale 20 × 2 mm w zygzak ok. 45°, poprzeczki przy końcach, gniazda złączy stożkowych ze sworzniami; długość i bok z karty segmentu, `black` — czarna albo srebrna), od u526 narożniki Quadro 290 — Corner Box (12 rur na krawędziach, gniazda złączy na 6 ścianach, diagonala na każdej ścianie) i L 90° (ramiona 50 cm od zewnętrznego narożnika, zgięcia rur ze spawem, słupki i diagonala w węźle), winda — Work Pro LW 265 D (podpory 1,8 × 1,8 m ze stopami, 5 sekcji, korba, widły na kratownicę na wysokości `height`), urządzenia z wymiarów karty — głowa ruchoma (głowica 45° w przód; 7 soczewek LED dla kart wash / B-EYE / Bee Eye / K10–K20, inaczej jedna soczewka; od u455 wash z liczbą diod w nazwie albo modelu karty, np. „19x15” — 19 diod w plastrze, `structures.led_count`) i PAR płaski; kolory części w siatce (GLB, USDZ, widoki). Głośniki z gotowym modelem z pliku CAD producenta (`data/meyer/ULTRA-X40.glb`, `data/rcf/ART-932-A.glb` — te same pliki co `public/models/` w CRM; dopasowanie `library_model`: model Meyer w MAPP 3D albo marka i model ULTRA-X40, RCF ART 932/912) stoją jako ten model w miejscu każdej skrzyni z karty; model 3D wgrany na kartę sprzętu ma pierwszeństwo.

MAPP 3D liczy tylko głośniki Meyer Sound. Głośniki punktowe innych producentów dostają model zastępczy **ULTRA-X40 (110 x 50)** do szacunków (`mapp.proxy` w katalogu), z adnotacją „Zastępstwo” (w projekcie — w notatce głośnika). Środek przedniej ściany liczony jest z wymiarów prawdziwej skrzyni, więc model zastępczy stoi w miejscu prawdziwego głośnika.

## Format sceny (JSON)

```json
{
  "format": "mavinci-wizualizator", "version": 1,
  "name": "…", "venue": {"file": "plan.dwg", "transform": {"origin": [8.0, 19.5], "audience_deg": 270}, "height": 4.5,
                         "layers": ["MURY", "SCHODY"], "wall_layers": ["MURY"],
                         "audience_areas": [[[1, -6], [15, -6], [15, 6], [1, 6]]]},
  "catalog": {"lina": {"equipment_id": "…", "size_m": {"w": 0.515, "d": 0.389, "h": 0.213}, "mapp": {"model": "LINA"}},
              "lfc900": {"equipment_id": "…", "size_m": {"w": 0.698, "d": 0.632, "h": 0.621},
                         "mapp": {"model": "900-LFC", "groundstack": "900-LFC front facing"}}},
  "items": [{"kind": "speaker", "name": "LINA L", "x": 0.47, "y": -3.55, "z": 1.24, "rz": 5, "catalog": "lina",
             "params": {"count": 4, "stack": "ground", "mapp_name": "MAIN L"}}]
}
```

Przy salach łączonych `venue` uzupełnia `buduj --obiekt` (albo `rooms.venue_for`): `parts` — wybrane części, `audience_areas` i `audience_names` — ich obrysy i nazwy, `wall_layers` — ściany stałe i zamknięte ściany przesuwne, `open` / `closed` — stan ścian przesuwnych, `uwagi`.

`venue.floor` (z edytora w CRM, od u399) — podłoga sali: `kind` (`wood` — deski 15 × 120 cm przesunięte w rzędach, `tile` — płytki 60 × 60 cm z fugą 3 mm, `carpet` — wykładzina, `concrete` — beton / żywica), `color` (`#rrggbb`) i `angle` (kierunek desek i płytek — oś X rzutu w układzie sceny, °). Deski i płytki to wzór kolorów ścian na wierzchu podłogi (`geometry.floor_pattern_mesh` — każdy trójkąt podłogi przycięty do płytek i desek), wykładzina i beton — jeden kolor; ten kolor ma też podłoga w widoku sceny z widowni. Bez `floor` — podłoga jak dotąd. Od u407 `kind` `photo` — podłoga ze zdjęcia: `image` (próbka `grafika/<16 znaków 0-9a-f>.png` w paczce, jak grafiki ekranów) i `tile` (`[x, y]` — wymiar próbki na podłodze w metrach, 0,05–20, wzdłuż osi X wzoru i w poprzek); próbka powtarzana na całej podłodze prosto patrząc z góry (prawo obrazu wzdłuż osi X wzoru, góra — wzdłuż osi Y) jako mozaika kolorowych kratek (`geometry.floor_sample`, `_sample_grid`: najwyżej 40 000 kratek na podłodze, 48 na boku próbki, 32 kolory — USDZ i 3DS z materiałem na kolor); `color` — kolor średni próbki: bez pliku w paczce (ostrzeżenie), z uszkodzonym plikiem albo przy wzorze drobniejszym niż kratka mozaiki podłoga ma ten kolor. Od u411 `venue.floor_zones` — strefy podłogi z edytora (obszary „Podłoga” trybu „Sala”, np. dywan w części sali): lista `{"ring": [[x, y], …], "floor": {…}}` w układzie sceny (obrys wypukły — prostokąt albo owal); każda strefa to płyta 2 mm na podłodze sali (część „Sala — strefa podłogi N”) z nawierzchnią jak `venue.floor` (wzór albo próbka ze zdjęcia z paczki), bez `floor` — wykładzina; błędny obrys jest pomijany.

Rodzaje elementów:

- `stage` (siatka podestów `deck` — rama aluminiowa, sklejka antypoślizgowa, nogi, szczeliny 4 mm między podestami; obicie boków `cover`: `skirt` — wysłona w fałdach, `molton` — koc, `hips` — płyty HIPS (koc i HIPS — jeden panel na bok, bez łączeń podestów, od u401), `none` — bez, dawne `skirt: false`; pokrycie wierzchu `top_cover` (u401): `molton` albo `hips` — płyta na całym wierzchu w kolorze `top_color` (część „Koc / HIPS na wierzchu sceny”), brak — sklejka podestów; `cover_sides`: `three` — przód i boki, `front`, `all`; `cover_color`);
- `stairs` (od u458 schody Alustage SM-04: moduły z ramy stalowej 30 × 30 mm na stopkach, stopnie ze sklejki z listwą aluminiową, wymiary z karty, `steps`; obicie jak scena, przy której stoją — `cover` / `cover_color` / `top_cover` / `top_color` z CRM; `structures.STAIRS`, `stairs_parts`), `led_wall` (kabinety), `truss` (segmenty `segments` — od u535 w kratownicy poziomej różnej długości, od końca −Y elementu w kolejności listy, odcinek bez karty — wpis katalogu `quadro290-500` …; odcinki 2 / 1,5 / 1 / 0,75 / 0,5 m, `TRUSS_SEGMENTS`; bok `section`, `black`; od u430 wieża — `upright`: odcinki `segments` pionowo od dołu, podstawa `base` — `alu60` / `steel60` / `heavy60` / `steel80` z kartą `base_catalog`, płyta 31 × 31 cm `top_plate`; `item.z` — spód podstawy; od u528 podstawa `corner` — Corner Box na podłodze (karta `base_catalog`, odcinki od jego wierzchu, 29 cm nad `item.z`) i dwa trawersy stabilizujące `foot` (0,5 / 0,75 / 1 / 1,5 / 2 m, karta `foot_catalog`) w przód i w tył wzdłuż osi X elementu, na podłodze; od u448 kratownica pozioma — `horizon`: `back` / `front` — „Horyzont”, tkanina 2 cm od wierzchu kratownicy do podłogi na całej długości, 5 cm za nią albo przed nią, `HORIZON`; od u468 kolor `horizon_color` (`#rrggbb`, domyślnie jasny) i fałdy `horizon_folds` — fałd na metr 0–6 co 0,5, domyślnie 2, 0 — gładki: pełne fale, wychylenie 7% szerokości fali (1–3,5 cm w każdą stronę), najbliższy punkt 5 cm od kratownicy — `horizon_folds`, `horizon_waves`, `horizon_mesh`; od u526 narożnik — `corner`: `box` (Corner Box Stageworx ST34B-Box, sześcian 29 cm, złącza z 6 stron) albo `l` (Alustage AL34C21, ramiona 50 × 50 cm) z ułożeniem `plane` — `flat` (poziomo), `down` / `up` (ramię B w dół / w górę); `item.z` — środek węzła; `structures.truss_corner_parts`), `lift` (`height` — widły);
- `fixture` (`type`: `moving_head`, `par`, od u414 `retro` — lampa retro (okrągłe komórki z odbłyśnikami i żarówkami, np. Portman) albo `bar` — belka LED (diody w rzędzie, na nóżkach 3 cm; od u469 każda pod okrągłą soczewką w kołnierzu — `BAR_LENS`); `mount`: `hanging` albo `standing`; od u416 `stand: true` — urządzenie stojące na statywie Gravity: podstawa WB 431 B i sztyca od podłogi do `z` jako osobna bryła „Statyw Gravity WB 431 B + TLS P 431” albo „+ SP 2332 B” (sztyca według wysokości, w MVR — SceneObject; `structures.stand_mesh`); od u529 `stand_pole` — sztyca z CRM (`sat3` — Athletic SAT-3 0,76–1,16 m, `sp` — Gravity SP 2332 B, `tls` — Gravity TLS P 431; `structures.STAND_POLES`), `stand_plate: false` — lampa na płycie innej lampy (w gnieździe 21 cm za jej środkiem): sama sztyca od wierzchu płyty, `stand_catalog` i `stand_pole_catalog` — karty płyty i sztycy; z którymkolwiek z nich płyta i sztyca to osobne części „Płyta Gravity WB 431 B” i „Sztyca …” (z kartą — nazwa z karty); od u413 `aim` — `[pochylenie, obrót]` głowicy w stopniach: głowa ruchoma — pochylenie −45…90° nad poziom w przód (wisząca — pod) i obrót jarzma −180…180°, PAR — pochylenie na pałąku −90…90°, lampa retro — front nad poziom −90…90° (od u439 Portman P1 EVO — głowica w jarzmie, P2 EVO — bez pochylenia), belka LED — wierzch w przód −90…90° (obie bez obrotu); brak — głowica 45° w przód, PAR i belka przodem w górę, lampa retro przodem przed siebie; od u414 `cells` — komórki / sekcje / diody widoczne z przodu (1–64; lampa retro, belka LED, PAR) i `layout` — `hex` (w plastrze) albo `line` (w jednym rzędzie; lampa retro); brak — z `light` wpisu katalogu (`cells`, `layout`), a bez niego z bryły; od u534 `matrix_wall: true` przy lampie retro z kartą Cameo Matrix Panel 3 WW — ściana z paneli bez pałąków, `matrix_cols` (1–20) × `matrix_rows` (1–5) paneli co 580 mm bez szczelin (`matrix_panel_mesh`, `matrix_wall_panels`): rzędami od góry, od lewej patrząc na front, stojąca — spód na `z`, wisząca — wierzch; każdy panel to osobna część z kartą, w MVR urządzenie z adresem DMX elementu + numer panelu × kanały trybu; `aim` nie działa; od u533 `upright: true` przy belce LED (`mount: standing`) — belka pionowo: stojąca na końcu (dolne pokrętło na `z`), a z `stand: true` — wisi od wierzchu sztycy (`z`) przed nią, sztyca 30 mm za wspornikami (`bar_stand_offset`), z uchwytem górnego wspornika; `aim` obraca wtedy belkę wokół jej osi; bryła jak `fixtureMeshes` w CRM);
- `speaker` (`stack`: `ground`, `stand` albo `flown` — `stand` od u416 to statyw Gravity od podłogi do `z`, osobna bryła jak przy `fixture`, od u445 na podwyższeniu — `stand_base` (wierzch podestu, sceny albo stołu pod elementem, z CRM) — statyw od niego; gotowy model z pliku CAD producenta (ULTRA-X40, ART 932-A, od u417 SUB 8004-AS — `structures.LIBRARY`; od u441 QSC K10.2, K12.2 i KS212C — bryły z rysunków, `qsc_parts`; od u443 KS212C na boku — `lay: side`, stos KS212C zawsze na boku) stoi dołem na spodzie skrzyni, podwieszony — wierzchem pod punktem; przy ramie do gron w katalogu `array` — grono albo skrzynie osobno, `splays` — kąty między skrzyniami; LINA z ramą MG-MINA także `grid`, `base` i `ground_frame`, 900-LFC na podłodze — `caster` i `rigging` — olinowanie MRK-900, podwieszone zawsze — `meyer.py`);
- `table_round` (`diameter`, `seats`), `table_rect` (`length`, `width`, `seats_per_side`, `sides`) — z krzesłami (`chair_offset` — od krawędzi stołu do środka siedziska; edytor wysyła 0,275 m) i nakryciem (`tableware.py`, od u402, te same siatki co `visualizationTableware.ts` w CRM i `VisualizationTableware.swift` na Macu): `cloth` — `floor` (obrus do ziemi), `drop` (zwis 30 cm, nogi stołu), `none` (blat bez obrusa), `cloth_color`; `chair` — `banquet`, `chiavari`, `cover` (pokrowiec, szarfa `sash_color`), `chair_color`; przy każdym miejscu `plates` (`none`, `flat`, `soup`), `charger` (`none`, `rim`, `beads`; `charger_color`, `charger_size` 0,24–0,4 m), `napkin` (`none`, `plate`, `fan`, `side`; `napkin_color`), `cutlery` (`none`, `silver`, `gold`, `black`), `glasses` (lista `water`, `wine`, `flute`). Od u403 stół (obrus, blat, nogi), krzesło („Krzesło”) i nakrycie miejsca („Nakrycie”) to osobne części z kolorami ścian — krzesła i nakrycia przy każdym miejscu jako te same bryły (w GLB instancje). Zastawa z wymiarów producentów (`tableware.WARE_MODELS`: sztućce HENDI Profi Line, talerze Lubiana, szkło Krosno, kieliszek do szampana i podstawki z magazynu), w plikach w lżejszej wersji (`place_parts(…, fine=False)`: te same wymiary, mniej przekrojów); USDZ (AR) bez nakrycia. Od u473 `drape_color` — serweta przewieszona przez krawędź stołu pod nakryciem przy każdym miejscu („Nakrycie — serweta”: pas 30 cm od 5 cm za podkładką, 35 cm zwisu, przy stole okrągłym na walcu obrusa) i wianek na środku stołu („Nakrycie — wianek”; prostokątny — co ok. 2 m długości): `wreath` — `none`, `poinsettia` (gwiazdy betlejemskie na wieńcu liści), `pine` (iglasty z bombkami), `wreath_color` (przykwiatki / bombki), `wreath_candles` — `none`, `pillars` (świece słupkowe w środku), `lanterns` (4 lampiony z tealightami dookoła), `all`, `wreath_size` — średnica 0,4–0,9 m (`tableware.drape_parts`, `tableware.wreath_parts`). Bez ustawień — obrus do ziemi i krzesła bankietowe;
- `dance_floor` (`length`, `width`) — płyta 5 mm; od u407 z nawierzchnią z edytora `floor` (jak `venue.floor`, kąt 0 — oś X wzoru wzdłuż parkietu): wzór albo próbka ze zdjęcia na wierzchu płyty, próbki od narożnika (0, −`width`/2), jak w edytorze;
- `dj_booth` (od u450 stanowisko „na jednej nodze” — marka / model / nazwa karty „ONE-LEG” albo „na jednej nodze”: blat z karty, w nim 2 × Reloop RP-8000 MK2, Pioneer DJM-900NXS i DDJ-XP2 na podstawce z plexi, kolumna i podstawa — `structures.DJ_BOOTH`, `dj_booth_parts`; plexi z kryciem w kolorze `#rrggbbaa`; od u560 stół Gravity FDJT 01 — karta „FDJT 01” / „GFDJT01”, `dj_desk.py`: `gear` — `flx10` (Pioneer DDJ-FLX10), `turntables` (DJM-900NXS i 2 × RP-8000 MK2) albo `none`, `height` — wierzch blatu [m, 0,68–1,09], `trays` — półki nad blatem [m, 0,263–0,358], `laptop` — MacBook Pro 16″ na półce; stół, laptop i urządzenia osobnymi częściami, karty `controller_catalog`, `mixer_catalog`, `turntable_catalog` — urządzenia z kartą), `prop` (od u417 telewizor Sony FW-85BZ40L — model z pliku FBX Sony dołem na `z`, grafika `image` na szybie w ramce; `structures.LIBRARY`), `mirror_ball` (od u452 kula lustrzana: `diameter` [m, 0,1–1,5], `motor`: `small` — Varytec Mirror Ball Motor 20 kg, `large` — Stairville MBM40D, `none` — ucho; `chain` — od u555 łańcuch między silnikiem (albo punktem zawieszenia) a kulą [m, 0–5, domyślnie 0]; `z` — punkt zawieszenia, kula pod nim; lusterka w pasach — `structures.MIRROR_BALL`, `mirror_ball_parts`), `stanchion` (od u454 słupki z kordonem: `count` — 2–12 słupków wzdłuż osi Y elementu, `spacing` — rozstaw osi [m, 0,5–1,45], `rope`: `red` / `gold`, `post`: `gold` / `chrome`; podstawa na `z`; wymiary typowe dla słupków hotelowych, kordon 150 cm po krzywej łańcuchowej — `structures.STANCHION`, `stanchion_parts`), `tv` (od u460 telewizor: `diagonal` — przekątna ekranu 16:9 [cale, 10–120; z CRM — z karty albo spoza magazynu], `mount`: `stand` — stojak na kółkach, `feet` — nóżki, `wall` — uchwyt ścienny płaski (tył 3 cm od punktu elementu), `stand`: `ava1500` — North Bayou AVA1500-60-1P (32–65", środek uchwytu 1,12–1,52 m, podstawa 848 × 577 mm), `m1950e` — Neomounts PLASMA-M1950E (60–100", 1,34–1,66 m, podstawa 122 × 71 cm), `height` — środek ekranu nad `z` [m, 0,3–5; od u467 na stojaku dowolny od najniżej opuszczonej belki uchwytu — `tv_stand_range`; półka 5 cm pod telewizorem — `tv_stand_shelf`]; obudowa z karty, gdy to korpus (głębokość 1–15 cm), albo z przekątnej (ramka 12 / 22 mm, głębokość 7 cm), Sony FW-85BZ40L — model z pliku; osobna część: stojak, nóżki albo uchwyt; grafika `image` na szybie — `structures.TV`, `TV_STANDS`, `tv_spec`, `tv_body_parts`, `tv_mount_parts`).
- `furniture` (od u471 meble sceniczne i parawany, `furniture.py` — te same bryły co `visualizationFurniture.ts` w CRM i `VisualizationFurniture.swift` na Macu): `type` — `sofa` (`seats` 2 albo 3), `armchair` (fotel), `chair`, `director` (krzesło reżyserskie), `bar_stool` (hoker barowy składany) albo `screen` (parawan: `style` — `frame` rama z tkaniną jak Vonyx DJ Screen, `quilted` pikowany, `reed` trzcinowy; `panels`, `fold` — odchylenie paneli w zygzak [°], `thickness`); wymiary `w` × `d` × `h` (z karty albo typowe) i `color` rozstrzyga CRM; warstwa „Meble”.
- `person` (od u472 postać na scenie z instrumentem, `people.py` — te same bryły co `visualizationPeople.ts` w CRM i `VisualizationPeople.swift` na Macu): `role` — `dj` (słuchawki), `vocalist` (mikrofon w dłoni), `guitarist` (gitara elektryczna), `bassist` (gitara basowa), `drummer` (na stołku za zestawem: centrala 22″, werbel, dwa tomy, kocioł, hi-hat, crash, ride) albo `keyboardist` (klawiatura 88 klawiszy na statywie X); `body` (od u476, opcjonalnie) — `male` (domyślnie) albo `female`: kobieta z węższymi ramionami, talią, szerszymi biodrami i długimi włosami, wokalistka w sukience do kolan; `height` 1,5–2,0 m skaluje postać razem z instrumentem; `color` — ubranie (u wokalistki — sukienka), `accent` — korpus gitary / basu, kotły perkusji, obudowa klawiatury; stopy na `z`; warstwa „Scena”.
- `dancers` (od u559 bawiący się goście na parkiecie, `dancers.py` — postacie z `people.dancer_parts`, te same co `visualizationPeople.ts` w CRM i `VisualizationPeople.swift` na Macu): `length` × `width` — parkiet [m, 1–40], środek w (0, 0) elementu; `people` — gotowa lista osób z układu CRM (najwyżej 600): `[x, y, kierunek °, wzrost m (1,5–2,0), "m" / "f", postawa, sukienka 0 / 1, kolor ubrania]` w układzie elementu; postawy: solo `up`, `pump`, `clap`, `sway`, `point`, `swing`, pary `closed_man` / `closed_woman` (trzymanie taneczne) i `slow_man` / `slow_woman` (wolny taniec); obrys parkietu (pasy 3 cm, 6 mm) i postać w skali wzrostu na każdą osobę; stopy na `z`; warstwa „Parkiet”.
- `attraction` (od u477 atrakcje, `attractions.py` — te same bryły co `visualizationAttractions.ts` w CRM i `VisualizationAttractions.swift` na Macu): `type` — `roulette` (stół z planszą europejską, wałkiem podłokietnika i kołem ruletki przy końcu +y; `wheel`, `wheel_d`), `blackjack` / `poker` (stoły Hot Casino: blat w ośmiokąt z drewnianą ramką, nadruk pól), `texas` (stół okrągły z wałkiem i składanymi nogami), `wheel` (samo koło ruletki: 37 numerów w kolejności europejskiej), `mirror` (fotolustro: skrzynia z aluminiowymi krawędziami, pochylona rama z lustrem; `lamp` — lampa z czaszą na krótkiej sztycy na wierzchu skrzyni, od u561 jak na zdjęciu karty (dawny statyw i `lamp_height` — pomijane), `side` — przy lewym albo prawym boku) albo `wall` (ścianka dmuchana: pikowany panel 17 × 11 na łuku, `curve` — głębokość łuku, wałki po bokach); `chips` — żetony na stołach; wymiary `w` × `d` × `h` (z karty albo typowe) i `color` (sukno, ścianka) rozstrzyga CRM; warstwa „Efekty i dodatki”.
- `scenery` (od u523 scenografia z projektu 2D, `scenery.py` — te same bryły co `visualizationScenery.ts` w CRM i `VisualizationScenery.swift` na Macu): `piece` — `gatsby-b1` (bok 110 × 300 cm), `gatsby-b2` (bok 110 × 300 cm z łukiem w górnym narożniku), `gatsby-b3` (bok 110 × 215,18 cm z tym samym łukiem) albo `gatsby-top` (góra nad ekranem 280 cm: 139,46 cm o wysokości 70 cm, dalej 50,27 cm) albo `gatsby-stand` (od u524 dekor stojący „wnęka” 211,24 × 220 cm: czarne skrzydła z tyłu, złote pasy, czarny środek z przodu — trzy warstwy płyt grubości `thickness`, `accent` — kolor pasów, bez nadruku i bez stron) albo `falling-star` (od u558 spadająca gwiazda, `falling_star.py`: ogon 121 × 139 cm z tyłu, gwiazda 125 × 125 cm z rowkami przed nim, dwie podstawy 60 × 11 cm prostopadle do ogona, płyty grubości `thickness`; `side` — ogon w lewo albo w prawo; karty `tail_catalog`, `star_catalog`, `base_catalog` — ogon, gwiazda i każda podstawa jako osobne części z kartą, `set_catalog` — cały dekor jedną kartą); `side` — `left` / `right` (łuk w zewnętrznym narożniku, wyższa część góry od środka, nadruk tej strony); `thickness` — grubość płyty 0,003–0,3 m; `color` — kolor płyty; `print` — nadruk Art Deco z projektu (trójkąty w `data/scenery_prints.json`, kopia `sceneryPrints.json` z CRM) 2 mm przed frontem; przodem w +x, spód na `z`; warstwa „Efekty i dodatki”.
- `banner` (od u557 plakat — wydruk na tkaninie z tunelami u góry i u dołu na rurki Ø 35 mm, `banner.py` — te same bryły co `visualizationBanner.ts` w CRM i `VisualizationBanner.swift` na Macu): `width`, `height` — format [m, 0,5–6, domyślnie 2 × 3]; `mount` — `stands` (statywy Gravity na końcach górnej rurki: płyta WB 431 B, sztyca TLS P 431, przedłużka 50 cm i obejma obrotowa 35 mm — sztyca 88,5 mm za frontem) albo `hanging` (podwieszony, same rurki); `stand_left` / `stand_right` — statyw z lewej / z prawej patrząc na front (`false` — wspólny z sąsiednim plakatem); `stand_base` — spód statywów na podwyższeniu; karty `stand_catalog`, `stand_pole_catalog`, `ext_catalog` — płyta, sztyca i przedłużka jako osobne części z kartą; `z` — górna krawędź, front w +x; grafika `image` na całym froncie tkaniny; warstwa „Efekty i dodatki”.
- `projection_screen` (od u475 ekran projekcyjny zwijany z sufitu, `rollscreen.py` — te same bryły co `visualizationRollScreen.ts` w CRM i `VisualizationRollScreen.swift` na Macu): `z` — sufit (punkt montażu, środek kasety), `width` — szerokość obrazu 1–8 m, `format` — `16:9`, `16:10` albo `4:3`, `bottom` — dolna krawędź płótna po wysunięciu 0,2–6 m nad podłogą (obraz z czarną ramką 5 cm po bokach i na dole; czarny pas u góry — reszta do kasety, najmniej 5 cm, inaczej ekran schodzi niżej), `casing` — `white` / `black` (kaseta 10 × 10 cm pod sufitem, zaślepki 8 cm) albo `ceiling` (w suficie — maskownica 7 cm ze szczeliną), `rolled: true` — zwinięty (kaseta i listwa); grafika (`image`, część wspólnego obrazu) na białej powierzchni obrazu, zwinięty — bez grafiki; warstwa „Ekran LED”.

Katalog powstaje z magazynu CRM (`equipment_items`). Przy każdej pozycji trzeba podać, jak wymiary z CRM (`width` / `height` / `length`) przechodzą na szerokość, głębokość i wysokość — w CRM bywają zapisane wymiary w różnej orientacji.

Te dane trzyma CRM: karta sprzętu → „Wizualizacja” (tabela `equipment_visual_profiles`, `docs/wizualizator.md`). Cały katalog daje `GET /bridge/native/v1/warehouse?op=visualCatalog` (format `mavinci-visual-catalog`, klucz pozycji = id sprzętu w CRM). `catalog_from_visual(dane)` zamienia go na pozycje katalogu sceny, rodzaj elementu (`kinds`) i domyślne `params` (`defaults`: mocowanie i bryła urządzenia, ustawienie głośnika). Sprzęt bez kompletu wymiarów na karcie zatrzymuje odczyt (z `strict=False` trafia do `skipped`). Przykład: `examples/katalog_wizualizatora_testowy.json` — wpisy z migracji katalogu dla sprzętu sceny testowej.

## Scena testowa

`python -m mavinci_cad demo` tworzy **syntetyczną** salę 16 × 24 m. Nie jest to rzut istniejącego obiektu.

Sala zawiera:

- ściany z otworami;
- słupy z kreskowaniem;
- okna;
- drzwi jako bloki (skalowane i obracane);
- bar z łukiem, splajn i elipsę;
- opisy i wymiar;
- zamrożoną warstwę.

Na scenie testowej stoi sprzęt z magazynu (`examples/crm_sprzet_testowy.json`):

- 12 podestów ALUDECK;
- ekran LED 8 × 5 kabinetów;
- kratownica 4 × 2 m na dwóch wieżach LW 265 D;
- ruchome głowy;
- podświetlenie ścian;
- Meyer Sound LINA i 900-LFC;
- dogłośnienie i opóźnienia (QSC, RCF — w MAPP 3D jako ULTRA-X40 (110 x 50));
- stoły na 100 miejsc.

Ustawienia są przykładowe — służą do sprawdzenia zgodności plików, to nie jest projekt nagłośnienia ani oświetlenia.

## Licencje bibliotek

| Biblioteka | Licencja |
|------------|----------|
| ezdxf | MIT |
| trimesh | MIT |
| numpy | BSD |
| matplotlib | licencja PSF |
| pdfplumber, pdfminer.six (plany w PDF) | MIT |
| scipy (dla trimesh) | BSD |
| pymvr (testy) | MIT |
| LibreDWG | GPLv3 — osobny program, patrz wyżej |
