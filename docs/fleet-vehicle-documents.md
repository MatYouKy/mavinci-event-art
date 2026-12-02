# Flota — dokumenty pojazdu (1.12.2026)

Karta pojazdu ma zakładkę **„Dokumenty”** (CRM `/crm/fleet/[id]`, Mac — karta pojazdu we Flocie, telefon — sekcja
„Dokumenty” w szczegółach pojazdu): skany dowodu rejestracyjnego, polis, przeglądów, umów leasingu lub najmu, faktur zakupu,
gwarancji, dokumentów serwisowych i innych.

## Baza i pliki

- Tabela `vehicle_documents` (istniała od początku floty, bez ekranu) i prywatny magazyn `vehicle-documents`.
  Migracja **`20261208100000_vehicle_documents.sql`** (do uruchomienia) porządkuje je:
  - dodaje `updated_at` (wyzwalacz ustawiał kolumnę, której nie było — każda edycja kończyła się błędem);
  - rodzaje: `registration`, `insurance` (nowy), `technical_inspection`, `lease_agreement`, `purchase_invoice`, `warranty`,
    `service` (nowy), `other`;
  - spójne zasady RLS tabeli i magazynu (funkcje `fleet_documents_can_view(vehicle_id)`, `fleet_documents_can_manage()`,
    `fleet_documents_path_vehicle(name)`):
    - **podgląd** wpisów i plików — administrator, „Zarządzanie flotą”, „Podgląd floty” oraz kierowca, który ma pojazd
      (przypisanie, wydarzenie albo wyjazd doraźny — `can_record_vehicle_operation`, jak paragony tankowań);
    - **dodawanie, edycja, usuwanie** — administrator i „Zarządzanie flotą”;
    - wcześniejsze zasady wymagały m.in. uprawnienia `fleet_documents`, którego nie ma w katalogu uprawnień;
  - magazyn: prywatny, do 25 MB, PDF, zdjęcia (JPG, PNG, WebP, HEIC/HEIF, TIFF, GIF), Word, Excel, TXT.
- Plik: `vehicle-documents/<id pojazdu>/<znacznik>-<nazwa>`; w `vehicle_documents.file_url` zapisana jest ta **ścieżka**
  (plik otwiera się adresem podpisanym, 5 min w CRM i na Macu, 1 h w telefonie).
- Tabela była pusta (0 wpisów, 0 plików) — migracja nie zmienia danych. Przetestowana lokalnie na kopii schematu (RLS dla
  administratora, zarządzającego, podglądu floty, kierowcy, osoby bez uprawnień i nieaktywnego pracownika; dwukrotne
  uruchomienie).

## Wspólny kod

`src/lib/CRM/fleet/vehicleDocuments.ts` = `mobile/src/lib/vehicleDocuments.ts` (para w `scripts/ci/check-shared-copies.mjs`):
rodzaje z etykietami i podpowiedziami, typy plików (MIME z rozszerzenia — przeglądarki często nie podają typu HEIC), ścieżka
pliku, tytuły części („Dowód rejestracyjny (1/2)”), termin ważności („Ważny do …”, „Wygasa za N dni” — 30 dni, „Wygasł …”),
rozmiar, kolejność listy, „najważniejsze dokumenty” (dowód, polisa, przegląd) i `vehicleDocumentMergeable` (PDF, JPG, PNG — pliki,
które łączą się w jeden PDF; najwyżej `VEHICLE_DOCUMENT_MAX_PARTS` = 30).

`src/lib/CRM/fleet/vehicleDocumentPdf.ts` (pdf-lib) — łączenie stron w jeden PDF: strony z PDF bez zmian, zdjęcie JPG/PNG jako
strona w proporcjach zdjęcia mieszcząca się w A4 (bez ponownej kompresji). Używa go przeglądarka i serwer CRM.

## Kilka stron = jeden dokument (u298)

- **Skaner** w oknie „Dodaj dokument pojazdu” — jak przy fakturach i umowach: CRM `ScannerCaptureModal` w trybie
  wielostronicowym („Skanuj pierwszą stronę”, „Dodaj stronę”, „Zakończ” → jeden PDF), Mac `DocumentScannerSheet`
  („Skanuj…”, potem „Skanuj kolejne strony…”). Na Macu także „Z iPhone'a” (Continuity Camera: zdjęcie albo skan dokumentów).
- **Kilka plików** (skany, PDF-y, zdjęcia) — lista w kolejności stron ze strzałkami i usuwaniem; przy 2+ plikach PDF/JPG/PNG
  domyślnie **„Połącz w jeden plik PDF”** → jeden wpis i jeden plik. Pliki Word/Excel (albo wyłączone łączenie) zapisują się
  jak dotąd jako części „Tytuł (1/2)”.
- Łączenie: CRM — w przeglądarce (`vehicleDocumentPdf.ts`); Mac — PDFKit (`Scanner/ScanPages.swift`, zdjęcia HEIC/TIFF też);
  telefon — zdjęcia kolejnych stron („Kolejna strona”, galeria, pliki) wgrane do magazynu, a serwer CRM łączy je
  (`POST /bridge/native/v1/fleet` `documentMerge {vehicleId, paths, data}` → `mergeVehicleDocument`: tylko pliki tego pojazdu,
  limit 25 MB, części usuwane także po błędzie).

## Ekrany

- **CRM** — `src/components/crm/VehicleDocumentsPanel.tsx`: trzy kafelki najważniejszych dokumentów („Brak skanu” z „Dodaj”
  albo termin ważności), lista według rodzaju (numer, data wydania, plik, rozmiar, kto i kiedy dodał, opis, znacznik terminu),
  podgląd w nowej karcie, pobranie, edycja opisu, usuwanie (wpis i plik). **Przeciągnij i upuść**: pliki upuszczone na
  zakładkę otwierają okno nowego dokumentu, w oknie można dorzucać kolejne. Kilka plików naraz = części jednego dokumentu.
  Okno ładowania i komunikaty jak w reszcie CRM.
- **Mac** — `Fleet/FleetDocuments.swift` (`FleetDocumentsTab`, `FleetDocumentSheet`): to samo natywnie — kafelki, lista,
  Quick Look (spacja / podwójne kliknięcie / oko), pobranie do „Pobrane” z pokazaniem w Finderze, przeciąganie plików
  z Findera na zakładkę i na okno, „Wybierz pliki…”. Serwer `/bridge/native/v1/fleet`: `op=vehicle` zwraca `documents`
  i `documentTypes`; `GET op=documentUrl&id=…` (adres podpisany); `POST` multipart `?op=document&vehicleId=…`
  (pola `file` i `meta`), `documentSave {id, data}`, `documentDelete {id}`. Mac ze starszym serwerem pokazuje prośbę
  o aktualizację serwera.
- **Telefon** — `components/Fleet/VehicleDocumentsSection.tsx` w szczegółach pojazdu (`FleetScreen`): kafelki, lista
  z terminem, podgląd (WebView); zarządzający dodają zdjęcie z aparatu, z galerii albo plik (PDF, Word, Excel), edytują
  i usuwają.
- Usunięcie pojazdu (CRM i Mac) usuwa też pliki jego dokumentów z magazynu (wpisy usuwa baza kaskadowo).

## Czego nie ma

- Przypomnień o wygasających dokumentach — terminy polis i przeglądów mają już własne przypomnienia floty
  (`check_fleet_notifications`), drugie powiadomienie o tym samym byłoby zbędne; dokument pokazuje termin na karcie.
- Podmiany pliku w istniejącym dokumencie — dodaje się nowy dokument i usuwa stary.
- Dokumentów pojazdów na Dysku / w Finderze (osobny etap).
