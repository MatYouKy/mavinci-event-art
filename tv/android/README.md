# Ekran Mavinci — aplikacja Android TV (u564)

Pełnoekranowa strona `https://mavinci.pl/ekran` na telewizorze z Android TV / Google TV (np. Sony Bravia).

## Budowanie i instalacja
1. Otwórz folder `tv/android` w Android Studio (Gradle i wrapper pobierze samo).
2. Build → Build App Bundle(s) / APK(s) → Build APK(s) — plik `app/build/outputs/apk/release/app-release.apk`
   (albo `debug`).
3. Telewizor Sony: Ustawienia → System → Informacje → 7 × „Kompilacja systemu Android TV” (opcje programisty) → włącz
   „Debugowanie USB/ADB” i „Nieznane źródła”. Instalacja: `adb connect <IP telewizora>` → `adb install app-release.apk`, albo plik APK na pendrive
   i menedżer plików na TV.
4. Uruchom „Ekran Mavinci” z listy aplikacji → kod parowania → CRM: Tablice → Ekrany TV → wpisz kod.

Samsung (Tizen, bez Androida): przeglądarka „Internet” → `mavinci.pl/ekran` → dodaj do ekranu głównego.

Pełna instrukcja dla użytkowników (Sony, Samsung, LG, inne ekrany, problemy): CRM → Tablice → Ekrany TV → ikona „?”
(`src/lib/screens/screensHelp.ts`).
