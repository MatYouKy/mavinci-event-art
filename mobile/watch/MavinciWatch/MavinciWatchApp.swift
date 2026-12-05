import SwiftUI

// MARK: Mavinci na Apple Watch (u362)
//
// Szybki wpis głosem z zegarka: spotkanie, zadanie albo zapytanie — to samo co „Głosem” w aplikacji na telefon i skrót
// „Zapisz w Mavinci” (`docs/voice-capture.md`). Dyktujesz zdanie, serwer (`POST /bridge/public/voice`) rozpoznaje rodzaj
// wpisu, zapisuje go w CRM i odpowiada zdaniem potwierdzenia.
//
// Zegarek nie loguje się sam: aplikacja na iPhonie (zalogowana) tworzy osobisty klucz „Apple Watch” i przekazuje go przez
// WatchConnectivity (`WatchLink`); klucz leży w pęku kluczy zegarka. Wylogowanie na iPhonie albo wyłączenie klucza
// w Ustawieniach odłącza zegarek — przy następnej próbie zegarek prosi iPhone'a o nowy klucz.
//
// Projekt Xcode, ikona i komplikacja: `mobile/plugins/withMavinciWatch.js` (cel `MavinciWatch`, watchOS 10).

@main
struct MavinciWatchApp: App {
    @StateObject private var link = WatchLink.shared

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(link)
        }
    }
}
