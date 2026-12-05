import SwiftUI

// MARK: Ekrany zegarka
//
// Połączony — trzy strony przewijane w pionie (koronka albo przesunięcie): „Zapisz” — „Powiedz” (rodzaj rozpozna serwer)
// i trzy przyciski: Spotkanie, Zadanie, Zapytanie (systemowe pole tekstu z dyktowaniem; po zatwierdzeniu „Zapisuję…”, potem
// potwierdzenie z wibracją albo wybór terminu); „Eventy” — najbliższe eventy (30 dni); „Spotkania” — Twoje spotkania
// (14 dni) — u365, `AgendaViews.swift`. Niepołączony: jak połączyć zegarek z iPhone'em.

enum Brand {
    /// Złoty z brand booka (`desktop/mac/Resources/Brand/brand.json`, accent).
    static let gold = Color(red: 211 / 255, green: 187 / 255, blue: 115 / 255)
    /// Krój nagłówków (MBF Atom, wielkie litery) — `mobile/src/assets/fonts/mbf-atom-v5.ttf`, `UIAppFonts`.
    static func heading(_ size: CGFloat) -> Font { .custom("MBFAtom-Regular", size: size) }
}

struct ContentView: View {
    @EnvironmentObject private var link: WatchLink
    @StateObject private var capture = WatchCapture()
    @StateObject private var agenda = AgendaStore()

    var body: some View {
        Group {
            if link.credentials != nil {
                TabView {
                    CaptureView(capture: capture)
                    EventsPage(store: agenda)
                    MeetingsPage(store: agenda)
                }
                .tabViewStyle(.verticalPage)
            } else {
                ConnectView()
            }
        }
        // Nowe połączenie albo odłączenie na iPhonie — listy wczytują się od nowa.
        .onReceive(NotificationCenter.default.publisher(for: .mavinciWatchSessionChanged)) { _ in agenda.reset() }
    }
}

private struct BrandHeader: View {
    var body: some View {
        HStack(spacing: 6) {
            Image("mavinci.signet")
                .font(.system(size: 15))
                .foregroundStyle(Brand.gold)
            Text("MAVINCI")
                .font(Brand.heading(15))
                .foregroundStyle(Brand.gold)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Mavinci")
    }
}

private struct CaptureView: View {
    @EnvironmentObject private var link: WatchLink
    @ObservedObject var capture: WatchCapture

    var body: some View {
        switch capture.phase {
        case .idle:
            menu
        case .sending:
            VStack(spacing: 10) {
                ProgressView()
                Text("Zapisuję…")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        case .saved(let speech):
            ResultView(symbol: "checkmark.circle.fill", tint: Brand.gold, text: speech) { capture.reset() }
        case .failed(let message):
            ResultView(symbol: "exclamationmark.triangle.fill", tint: .orange, text: message) { capture.reset() }
        case .choice(let question, let options):
            ScrollView {
                VStack(spacing: 8) {
                    Text(question)
                        .font(.headline)
                        .multilineTextAlignment(.center)
                    ForEach(options, id: \.self) { option in
                        Button(option) {
                            Task { await capture.choose(option, link: link) }
                        }
                        .tint(Brand.gold)
                    }
                    Button("Anuluj", role: .cancel) { capture.reset() }
                }
            }
        }
    }

    private var menu: some View {
        ScrollView {
            VStack(spacing: 8) {
                BrandHeader()
                TextFieldLink(prompt: Text("Spotkanie, zadanie albo zapytanie")) {
                    Label("Powiedz", systemImage: "mic.fill")
                        .frame(maxWidth: .infinity)
                } onSubmit: { text in
                    Task { await capture.send(text, kind: nil, link: link) }
                }
                .buttonStyle(.borderedProminent)
                .tint(Brand.gold)
                .foregroundStyle(.black)

                ForEach(WatchKind.allCases) { kind in
                    TextFieldLink(prompt: Text(kind.prompt)) {
                        Label(kind.label, systemImage: kind.symbol)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } onSubmit: { text in
                        Task { await capture.send(text, kind: kind, link: link) }
                    }
                }

                Text("Powiedz jednym zdaniem, np. „Zadanie: wysłać ofertę do Hotelu Omega do piątku”.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.top, 4)
            }
        }
    }
}

private struct ResultView: View {
    let symbol: String
    let tint: Color
    let text: String
    let done: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 34))
                    .foregroundStyle(tint)
                Text(text)
                    .font(.body)
                    .multilineTextAlignment(.center)
                Button("Nowy wpis", action: done)
                    .tint(Brand.gold)
            }
        }
    }
}

private struct ConnectView: View {
    @EnvironmentObject private var link: WatchLink

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                BrandHeader()
                Text("Połącz z iPhone'em")
                    .font(.headline)
                Text("Otwórz aplikację Mavinci na iPhonie i zaloguj się — zegarek połączy się sam.")
                    .font(.footnote)
                Text("Możesz też na iPhonie: Ustawienia → Siri i Apple Watch → „Połącz zegarek”.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        // Prośba o klucz (w kolejce, także gdy iPhone jest daleko) — aplikacja na iPhonie połączy zegarek przy otwarciu.
        .onAppear { link.requestKey() }
    }
}
