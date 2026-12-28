/*
 * Instrukcja „Ekrany TV” (u576) — okno „?” w CRM (`ScreensManager`) i w aplikacji na Maca (`ScreensView.swift`, ta sama treść
 * w `ScreensHelp.sections`). Zmiana procesu ekranów = zmiana obu miejsc.
 */
export type ScreensHelpSection = { title: string; items: string[] };

export const SCREENS_HELP: ScreensHelpSection[] = [
  {
    title: 'Jak to działa',
    items: [
      'Telewizor otwiera stronę mavinci.pl/ekran — bez logowania. Pokazuje 6-cyfrowy kod i kod QR (ważne 10 minut, potem nowy).',
      'Administrator wpisuje kod w Tablice → Ekrany TV → „Sparuj nowy ekran” i nadaje nazwę (np. „Biuro — duży TV”).',
      'CRM pokazuje, co to za urządzenie i czy stoi w tej samej sieci co Ty. Paruj na miejscu, w Wi-Fi firmy — kod przysłany mailem albo telefonem może być z cudzego telewizora.',
      'Po sparowaniu telewizor pamięta parowanie także po wyłączeniu. Wraca do kodu tylko wtedy, gdy administrator go odłączy (kosz przy ekranie).',
      'Co pokazuje ekran (zegar, weekly albo wybrana tablica) przełącza każdy pracownik — tutaj albo przyciskiem „Pokaż na TV” w tablicy i w weekly.',
    ],
  },
  {
    title: 'Sony Bravia (Google TV / Android TV)',
    items: [
      'Najlepiej działa aplikacja „Ekran Mavinci” (pełny ekran, bez paska przeglądarki, ekran nie wygasza się). Plik APK buduje się z folderu tv/android w repozytorium (Android Studio → Build → Build APK).',
      'Włącz instalację: Ustawienia → System → Informacje → 7 razy „Kompilacja systemu Android TV” (opcje programisty). Potem Ustawienia → System → Opcje programisty → „Debugowanie USB” / „Debugowanie ADB” oraz Ustawienia → Aplikacje → Zabezpieczenia → „Nieznane źródła” dla instalatora.',
      'Instalacja przez sieć: na Macu z narzędziem adb (Android Platform Tools) w Terminalu „adb connect <adres IP telewizora>”, potwierdź na TV, potem „adb install app-release.apk”. Albo skopiuj APK na pendrive i otwórz menedżerem plików na telewizorze. Adres IP: Ustawienia → Sieć i internet → Twoja sieć.',
      'Uruchom „Ekran Mavinci” z listy aplikacji (ikona na pasku Aplikacje) → pojawi się kod → sparuj w CRM.',
      'Ustawienia telewizora: wyłącz automatyczne wyłączanie (Ustawienia → Energia → „Wyłącznik czasowy” i „Wyłączanie w trybie bezczynności” na „Nigdy”), tryb obrazu „Standardowy” albo „Grafika”, wyłącz wygaszacz ekranu (Ustawienia → System → Wygaszacz ekranu).',
      'Bez instalowania APK: przeglądarka z Google Play na telewizor, np. „TV Bro” (Chrome nie ma wersji na telewizory) → mavinci.pl/ekran. Działa, ale pasek przeglądarki i wygaszanie zależą od przeglądarki.',
    ],
  },
  {
    title: 'Samsung (Tizen) i LG (webOS)',
    items: [
      'Otwórz przeglądarkę „Internet” (Samsung) albo „Web Browser” (LG) → wpisz mavinci.pl/ekran → kod → sparuj w CRM.',
      'Dodaj stronę do ekranu głównego / zakładek, żeby po włączeniu telewizora wracać jednym kliknięciem.',
      'Gdy zamiast kodu jest pusty ekran, strona pokazuje przyczynę (zbyt stara przeglądarka, brak sieci). Zaktualizuj oprogramowanie telewizora.',
      'Wyłącz automatyczne wyłączanie i oszczędzanie energii (Samsung: Ustawienia → Ogólne → Eco → „Automatyczne wyłączanie”).',
    ],
  },
  {
    title: 'Inne ekrany',
    items: [
      'Chromecast z Google TV, Xiaomi Mi Box, Nvidia Shield i inne Android TV — jak Sony: aplikacja „Ekran Mavinci”.',
      'Amazon Fire TV — aplikacja „Ekran Mavinci” (instalacja przez ADB) albo przeglądarka Silk z adresem mavinci.pl/ekran.',
      'Monitor albo projektor z mini‑komputerem (np. Raspberry Pi, Intel NUC, stary Mac): przeglądarka w trybie kiosku — Chrome z opcją „--kiosk https://mavinci.pl/ekran” albo Safari na pełnym ekranie. Wyłącz usypianie komputera.',
      'Apple TV nie ma przeglądarki — użyj Maca podłączonego do telewizora (Safari na pełnym ekranie z mavinci.pl/ekran).',
      'Każdy ekran z nowoczesną przeglądarką zadziała: strona nie wymaga logowania, a dane pobiera tylko dla sparowanego ekranu.',
    ],
  },
  {
    title: 'Ustawienia i bezpieczeństwo',
    items: [
      'Motyw (ciemny / jasny) i tempo przewijania list na weekly ustawia administrator przy każdym ekranie — telewizor zmienia je od razu.',
      'Opcjonalnie strona ekranu może działać tylko z sieci biura: zmienna serwera SCREEN_ALLOWED_IPS (np. „83.12.34.56, 10.0.0.*”).',
      'Ekran widzi tylko to, co mu wybrano (tablicę albo weekly), bez kwot i danych klientów. Weekly na TV pokazuje cele, zadania „Do zrobienia” i potwierdzone wydarzenia na 14 dni.',
    ],
  },
  {
    title: 'Gdy coś nie działa',
    items: [
      'Kropka przy ekranie jest szara — telewizor nie odezwał się od 2 minut: wyłączony, uśpiony albo bez internetu.',
      '„Nie ma ekranu z takim kodem” — kod wygasł (10 minut); telewizor sam pokaże nowy.',
      '„Za dużo kodów z tej sieci” — odczekaj 10 minut albo sparuj oczekujący kod.',
      'Telewizor pokazuje kod, choć był sparowany — ekran został odłączony w CRM albo wyczyszczono dane aplikacji / przeglądarki. Sparuj go ponownie.',
      'Zmiana nie dociera na ekran — odczekaj kilka sekund (ekran sam sprawdza stan); w ostateczności zrestartuj aplikację na telewizorze.',
    ],
  },
];
