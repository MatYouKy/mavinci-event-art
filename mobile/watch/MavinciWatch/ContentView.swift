import SwiftUI

// MARK: Ekrany zegarka
//
// Połączony — trzy strony przewijane w pionie (koronka albo przesunięcie): „Zapisz” — „Mów” (nagranie od razu, rodzaj
// rozpozna serwer — u394) i trzy przyciski: Spotkanie, Zadanie, Zapytanie (systemowe pole tekstu z dyktowaniem; po
// zatwierdzeniu „Zapisuję…”, potem potwierdzenie z wibracją albo wybór terminu); „Eventy” — najbliższe eventy (30 dni);
// „Spotkania” — Twoje spotkania (14 dni) — u365, `AgendaViews.swift`. Niepołączony: jak połączyć zegarek z iPhone'em.
// Komplikacja „Mavinci — mów” otwiera aplikację z adresem `mavinciwatch://nagraj`: strona „Zapisz” i nagrywanie od razu.

enum Brand {
    /// Złoty z brand booka (`desktop/mac/Resources/Brand/brand.json`, accent).
    static let gold = Color(red: 211 / 255, green: 187 / 255, blue: 115 / 255)
    /// Krój nagłówków (MBF Atom, wielkie litery) — `mobile/src/assets/fonts/mbf-atom-v5.ttf`, `UIAppFonts`.
    static func heading(_ size: CGFloat) -> Font { .custom("MBFAtom-Regular", size: size) }
}

/// Adres z komplikacji „Mavinci — mów”: nagrywanie od razu.
enum WatchDeepLink {
    static let record = URL(string: "mavinciwatch://nagraj")!
    static func isRecord(_ url: URL) -> Bool { url.scheme == record.scheme && url.host == record.host }
}

struct ContentView: View {
    @EnvironmentObject private var link: WatchLink
    @StateObject private var capture = WatchCapture()
    @StateObject private var agenda = AgendaStore()
    @State private var page = 0

    var body: some View {
        Group {
            if link.credentials != nil {
                TabView(selection: $page) {
                    CaptureView(capture: capture).tag(0)
                    EventsPage(store: agenda).tag(1)
                    MeetingsPage(store: agenda).tag(2)
                }
                .tabViewStyle(.verticalPage)
            } else {
                ConnectView()
            }
        }
        // Nowe połączenie albo odłączenie na iPhonie — listy wczytują się od nowa.
        .onReceive(NotificationCenter.default.publisher(for: .mavinciWatchSessionChanged)) { _ in agenda.reset() }
        // Komplikacja „Mavinci — mów”: strona „Zapisz” i nagrywanie od razu.
        .onOpenURL { url in
            guard WatchDeepLink.isRecord(url), link.credentials != nil else { return }
            page = 0
            Task { await capture.startRecording(link: link) }
        }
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
        case .recording:
            RecordingView(capture: capture, recorder: capture.recorder)
        case .sending(let label):
            VStack(spacing: 10) {
                ProgressView()
                Text(label)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        case .saved(let speech):
            ResultView(symbol: "checkmark.circle.fill", tint: Brand.gold, text: speech, heard: capture.heard) { capture.reset() }
        case .failed(let message):
            ResultView(symbol: "exclamationmark.triangle.fill", tint: .orange, text: message, heard: capture.heard) { capture.reset() }
        case .retry(let message):
            ScrollView {
                VStack(spacing: 10) {
                    Image(systemName: "wifi.exclamationmark")
                        .font(.system(size: 30))
                        .foregroundStyle(.orange)
                    Text(message)
                        .multilineTextAlignment(.center)
                    Button("Wyślij ponownie") {
                        Task { await capture.retry(link: link) }
                    }
                    .tint(Brand.gold)
                    Button("Anuluj", role: .cancel) { capture.reset() }
                }
            }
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
                Button {
                    Task { await capture.startRecording(link: link) }
                } label: {
                    Label("Mów", systemImage: "mic.fill")
                        .frame(maxWidth: .infinity)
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

                Toggle("Czytaj na głos", isOn: $capture.readBack)
                    .font(.footnote)
                    .padding(.top, 2)

                Text("„Mów” albo komplikacja Mavinci — powiedz jednym zdaniem, np. „Zadanie: wysłać ofertę do Hotelu Omega do piątku”. Zapis po chwili ciszy.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.top, 4)
            }
        }
    }
}

/// Nagrywanie: mikrofon, poziom głosu i czas; koniec sam po chwili ciszy albo „Gotowe”.
private struct RecordingView: View {
    @ObservedObject var capture: WatchCapture
    @ObservedObject var recorder: WatchRecorder

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "mic.fill")
                .font(.system(size: 30))
                .foregroundStyle(recorder.hearing ? Brand.gold : .secondary)
                .scaleEffect(1 + recorder.level * 0.35)
                .animation(.easeOut(duration: 0.1), value: recorder.level)
            Text(prompt)
                .font(.footnote)
                .multilineTextAlignment(.center)
            ProgressView(value: recorder.level)
                .tint(recorder.hearing ? Brand.gold : .gray)
            Text(Self.clock(recorder.elapsed))
                .font(.caption2.monospacedDigit())
                .foregroundStyle(.secondary)
            HStack {
                Button("Anuluj", role: .cancel) { capture.cancelRecording() }
                Button("Gotowe") { capture.stopRecording() }
                    .tint(Brand.gold)
            }
        }
    }

    private var prompt: String {
        if recorder.elapsed < 0.5 { return "Mów…" }
        return recorder.hearing ? "Słucham…" : "Mów — zapiszę po chwili ciszy"
    }

    private static func clock(_ seconds: TimeInterval) -> String {
        let total = Int(seconds)
        return String(format: "%d:%02d", total / 60, total % 60)
    }
}

private struct ResultView: View {
    let symbol: String
    let tint: Color
    let text: String
    var heard: String? = nil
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
                if let heard {
                    Text("Usłyszałem: „\(heard)”")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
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
