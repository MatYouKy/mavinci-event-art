import SwiftUI
import AppKit

// Ekrany TV (u564, na Macu od u576) — jak `/crm/screens` (`ScreensManager.tsx`): lista telewizorów z tym, co pokazują,
// przełączanie (zegar, weekly, tablica) — każdy pracownik; parowanie kodem z telewizora, nazwy, odłączanie, motyw i tempo
// przewijania weekly — administrator. Serwer: `/bridge/native/v1/screens`; po przełączeniu serwer sam wysyła telewizorowi
// sygnał (`screenSignal`), więc ekran zmienia się od razu. Instrukcja podłączania („?”) — ta sama treść co w CRM
// (`src/lib/screens/screensHelp.ts` → `ScreensHelp.sections`).

struct ScreenItem: Decodable, Identifiable, Hashable {
    struct Settings: Decodable, Hashable {
        let scrollTransition: Double
        let scrollPause: Double
        let theme: String
    }
    let id: String
    let name: String
    let mode: String
    let boardId: String?
    let boardTitle: String?
    let week: String?
    let liveKey: String
    let lastSeenAt: String?
    let online: Bool
    let lastIp: String?
    let settings: Settings?
}

/// Poniedziałek bieżącego tygodnia w Polsce (YYYY-MM-DD) — jak `weekStart(todayWarsaw())` w CRM.
enum WeekDay {
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .iso8601)
        calendar.timeZone = TimeZone(identifier: "Europe/Warsaw") ?? .current
        return calendar
    }
    static func string(_ date: Date) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 2000, parts.month ?? 1, parts.day ?? 1)
    }
    static func date(_ day: String) -> Date? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }
    static func monday(_ date: Date = Date()) -> String {
        let start = calendar.dateInterval(of: .weekOfYear, for: date)?.start ?? date
        return string(start)
    }
    static func adding(_ days: Int, to day: String) -> String {
        guard let date = date(day), let next = calendar.date(byAdding: .day, value: days, to: date) else { return day }
        return string(next)
    }
}

/// Instrukcja „Jak podłączyć ekran” — kopia `SCREENS_HELP` z `src/lib/screens/screensHelp.ts`.
enum ScreensHelp {
    static let sections: [(String, [String])] = [
        ("Jak to działa", [
            "Telewizor otwiera stronę mavinci.pl/ekran — bez logowania. Pokazuje 6-cyfrowy kod i kod QR (ważne 10 minut, potem nowy).",
            "Administrator wpisuje kod w Tablice → Ekrany TV → „Sparuj nowy ekran” i nadaje nazwę (np. „Biuro — duży TV”).",
            "CRM pokazuje, co to za urządzenie i czy stoi w tej samej sieci co Ty. Paruj na miejscu, w Wi-Fi firmy — kod przysłany mailem albo telefonem może być z cudzego telewizora.",
            "Po sparowaniu telewizor pamięta parowanie także po wyłączeniu. Wraca do kodu tylko wtedy, gdy administrator go odłączy (kosz przy ekranie).",
            "Co pokazuje ekran (zegar, weekly albo wybrana tablica) przełącza każdy pracownik — tutaj albo przyciskiem „Pokaż na TV” w tablicy i w weekly.",
        ]),
        ("Sony Bravia (Google TV / Android TV)", [
            "Najlepiej działa aplikacja „Ekran Mavinci” (pełny ekran, bez paska przeglądarki, ekran nie wygasza się). Plik APK buduje się z folderu tv/android w repozytorium (Android Studio → Build → Build APK).",
            "Włącz instalację: Ustawienia → System → Informacje → 7 razy „Kompilacja systemu Android TV” (opcje programisty). Potem Ustawienia → System → Opcje programisty → „Debugowanie USB” / „Debugowanie ADB” oraz Ustawienia → Aplikacje → Zabezpieczenia → „Nieznane źródła” dla instalatora.",
            "Instalacja przez sieć: na Macu z narzędziem adb (Android Platform Tools) w Terminalu „adb connect <adres IP telewizora>”, potwierdź na TV, potem „adb install app-release.apk”. Albo skopiuj APK na pendrive i otwórz menedżerem plików na telewizorze. Adres IP: Ustawienia → Sieć i internet → Twoja sieć.",
            "Uruchom „Ekran Mavinci” z listy aplikacji (ikona na pasku Aplikacje) → pojawi się kod → sparuj w CRM.",
            "Ustawienia telewizora: wyłącz automatyczne wyłączanie (Ustawienia → Energia → „Wyłącznik czasowy” i „Wyłączanie w trybie bezczynności” na „Nigdy”), tryb obrazu „Standardowy” albo „Grafika”, wyłącz wygaszacz ekranu (Ustawienia → System → Wygaszacz ekranu).",
            "Bez instalowania APK: przeglądarka z Google Play na telewizor, np. „TV Bro” (Chrome nie ma wersji na telewizory) → mavinci.pl/ekran. Działa, ale pasek przeglądarki i wygaszanie zależą od przeglądarki.",
        ]),
        ("Samsung (Tizen) i LG (webOS)", [
            "Otwórz przeglądarkę „Internet” (Samsung) albo „Web Browser” (LG) → wpisz mavinci.pl/ekran → kod → sparuj w CRM.",
            "Dodaj stronę do ekranu głównego / zakładek, żeby po włączeniu telewizora wracać jednym kliknięciem.",
            "Gdy zamiast kodu jest pusty ekran, strona pokazuje przyczynę (zbyt stara przeglądarka, brak sieci). Zaktualizuj oprogramowanie telewizora.",
            "Wyłącz automatyczne wyłączanie i oszczędzanie energii (Samsung: Ustawienia → Ogólne → Eco → „Automatyczne wyłączanie”).",
        ]),
        ("Inne ekrany", [
            "Chromecast z Google TV, Xiaomi Mi Box, Nvidia Shield i inne Android TV — jak Sony: aplikacja „Ekran Mavinci”.",
            "Amazon Fire TV — aplikacja „Ekran Mavinci” (instalacja przez ADB) albo przeglądarka Silk z adresem mavinci.pl/ekran.",
            "Monitor albo projektor z mini‑komputerem (np. Raspberry Pi, Intel NUC, stary Mac): przeglądarka w trybie kiosku — Chrome z opcją „--kiosk https://mavinci.pl/ekran” albo Safari na pełnym ekranie. Wyłącz usypianie komputera.",
            "Apple TV nie ma przeglądarki — użyj Maca podłączonego do telewizora (Safari na pełnym ekranie z mavinci.pl/ekran).",
            "Każdy ekran z nowoczesną przeglądarką zadziała: strona nie wymaga logowania, a dane pobiera tylko dla sparowanego ekranu.",
        ]),
        ("Ustawienia i bezpieczeństwo", [
            "Motyw (ciemny / jasny) i tempo przewijania list na weekly ustawia administrator przy każdym ekranie — telewizor zmienia je od razu.",
            "Opcjonalnie strona ekranu może działać tylko z sieci biura: zmienna serwera SCREEN_ALLOWED_IPS (np. „83.12.34.56, 10.0.0.*”).",
            "Ekran widzi tylko to, co mu wybrano (tablicę albo weekly), bez kwot i danych klientów. Weekly na TV pokazuje cele, zadania „Do zrobienia” i potwierdzone wydarzenia na 14 dni.",
        ]),
        ("Gdy coś nie działa", [
            "Kropka przy ekranie jest szara — telewizor nie odezwał się od 2 minut: wyłączony, uśpiony albo bez internetu.",
            "„Nie ma ekranu z takim kodem” — kod wygasł (10 minut); telewizor sam pokaże nowy.",
            "„Za dużo kodów z tej sieci” — odczekaj 10 minut albo sparuj oczekujący kod.",
            "Telewizor pokazuje kod, choć był sparowany — ekran został odłączony w CRM albo wyczyszczono dane aplikacji / przeglądarki. Sparuj go ponownie.",
            "Zmiana nie dociera na ekran — odczekaj kilka sekund (ekran sam sprawdza stan); w ostateczności zrestartuj aplikację na telewizorze.",
        ]),
    ]
}

struct ScreensHelpSheet: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Jak podłączyć ekran").font(.title2.weight(.light))
                    Text("Sony Bravia, Samsung, LG i inne ekrany — parowanie, instalacja i rozwiązywanie problemów.")
                        .font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .padding(20)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(Array(ScreensHelp.sections.enumerated()), id: \.offset) { _, section in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(section.0).font(.headline)
                            ForEach(Array(section.1.enumerated()), id: \.offset) { index, item in
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text("\(index + 1).").foregroundStyle(.tertiary).monospacedDigit()
                                    Text(item).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                                }
                            }
                        }
                    }
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .frame(width: 680, height: 620)
    }
}

/// Co pokazuje ekran — jedna linia stanu.
private func screenStatus(_ screen: ScreenItem) -> String {
    var parts: [String] = []
    if screen.online {
        parts.append(screen.lastIp.map { "Włączony · \($0)" } ?? "Włączony")
    } else if let seen = screen.lastSeenAt, let date = ISO8601DateFormatter.flexible(seen) {
        parts.append("Ostatnio \(date.formatted(date: .abbreviated, time: .shortened))")
    } else {
        parts.append("Jeszcze się nie odezwał")
    }
    switch screen.mode {
    case "whiteboard": parts.append("Pokazuje: tablicę „\(screen.boardTitle ?? "—")”")
    case "weekly": parts.append("Pokazuje: weekly")
    default: parts.append("Pokazuje: zegar")
    }
    return parts.joined(separator: " · ")
}

extension ISO8601DateFormatter {
    /// Data z ISO 8601 z ułamkiem sekund albo bez.
    static func flexible(_ text: String) -> Date? {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }
}

struct ScreensView: View {
    @EnvironmentObject private var state: Workspace
    @State private var screens: [ScreenItem] = []
    @State private var loaded = false
    @State private var canManage = false
    @State private var boards: [WhiteboardSummary] = []
    @State private var error: String?
    @State private var busy: String?
    @State private var helpShown = false
    // Parowanie
    @State private var code = ""
    @State private var name = ""
    @State private var preview: Preview?
    @State private var previewError: String?
    @State private var otherNetwork = false
    @State private var renaming: ScreenItem?
    @State private var newName = ""

    struct Preview: Decodable { let device: String; let ip: String?; let sameNetwork: Bool }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text("Telewizor w sali pokazuje tablicę na żywo, weekly albo zegar. Na Sony Bravia — aplikacja „Ekran Mavinci”, na Samsungu — przeglądarka z adresem mavinci.pl/ekran. Jak podłączyć ekran — ikona „?” na pasku.")
                    .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if let error { Text(error).foregroundStyle(.red) }
                if canManage { pairing }
                if !loaded {
                    ProgressView("Ładowanie…").frame(maxWidth: .infinity)
                } else if screens.isEmpty {
                    ContentUnavailableView {
                        Label("Brak ekranów", systemImage: "tv")
                    } description: {
                        Text("Otwórz na telewizorze mavinci.pl/ekran (albo aplikację „Ekran Mavinci” na Sony) i wpisz tutaj pokazany kod.")
                    } actions: {
                        Button("Jak podłączyć ekran") { helpShown = true }
                    }
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 420), spacing: 16, alignment: .top)], spacing: 16) {
                        ForEach(screens) { screen in card(screen) }
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle("Ekrany TV")
        .toolbar {
            ToolbarItem {
                Button { helpShown = true } label: { Label("Jak podłączyć ekran", systemImage: "questionmark.circle") }
                    .infoPopover("Jak podłączyć ekran", "Sony Bravia, Samsung, LG i inne ekrany — parowanie i rozwiązywanie problemów.")
            }
            ToolbarItem {
                Button { state.showScreen(.weekly, fallback: "/crm/weekly") } label: { Label("Weekly", systemImage: "target") }
            }
            ToolbarItem { Button { Task { await load() } } label: { Label("Odśwież", systemImage: "arrow.clockwise") } }
        }
        .sheet(isPresented: $helpShown) { ScreensHelpSheet() }
        .sheet(item: $renaming) { screen in
            VStack(alignment: .leading, spacing: 12) {
                Text("Nazwa ekranu").font(.title3.weight(.semibold))
                TextField("Np. Sala spotkań", text: $newName).textFieldStyle(.roundedBorder).frame(minWidth: 320)
                HStack {
                    Spacer()
                    Button("Anuluj") { renaming = nil }.keyboardShortcut(.cancelAction)
                    Button("Zapisz") {
                        let value = newName.trimmingCharacters(in: .whitespaces)
                        renaming = nil
                        guard !value.isEmpty else { return }
                        run("rename-\(screen.id)", ["op": .string("rename"), "id": .string(screen.id), "name": .string(value)], success: nil)
                    }
                    .keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
                }
            }
            .padding(20)
        }
        .task {
            // Lista odświeża się co 20 s (stan „włączony” i co pokazuje ekran) — jak w CRM.
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(20))
            }
        }
        .onChange(of: code) { _, value in
            let digits = String(value.filter(\.isNumber).prefix(6))
            if digits != value { code = digits; return }
            Task { await loadPreview(digits) }
        }
    }

    // MARK: Parowanie (administrator)

    private var pairing: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .bottom, spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Kod z telewizora").font(.caption).foregroundStyle(.secondary)
                        TextField("123456", text: $code).textFieldStyle(.roundedBorder).font(.title3.monospacedDigit()).frame(width: 140)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Nazwa").font(.caption).foregroundStyle(.secondary)
                        TextField("Np. Sala spotkań", text: $name).textFieldStyle(.roundedBorder).frame(width: 260)
                    }
                    Button(busy == "pair" ? "Parowanie…" : "Sparuj") { pair() }
                        .buttonStyle(.borderedProminent).disabled(!canPair)
                }
                if let previewError { Text(previewError).foregroundStyle(.orange) }
                if let preview {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Urządzenie: ").foregroundStyle(.secondary) + Text(preview.device).bold() + Text(preview.ip.map { " · adres \($0)" } ?? "").foregroundStyle(.secondary)
                        if preview.sameNetwork {
                            Label("Ta sama sieć co Twoja — to ekran z firmy.", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                        } else {
                            Label("Ten ekran jest w innej sieci niż Ty. Jeśli ktoś przesłał Ci kod (mailem, telefonem), nie paruj — taki ekran widziałby nasze tablice i weekly. Najlepiej paruj na miejscu, w Wi-Fi firmy.", systemImage: "exclamationmark.triangle.fill")
                                .foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
                            Toggle("Widzę ten kod na naszym telewizorze (np. telewizor w innej sieci niż mój komputer)", isOn: $otherNetwork)
                        }
                    }
                    .padding(10)
                    .background((preview.sameNetwork ? Color.green : Color.red).opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
                }
            }
            .padding(6)
        } label: {
            Label("Sparuj nowy ekran", systemImage: "link")
        }
    }

    private var canPair: Bool {
        guard code.count == 6, busy != "pair", let preview else { return false }
        return preview.sameNetwork || otherNetwork
    }

    // MARK: Karta ekranu

    private func card(_ screen: ScreenItem) -> some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top) {
                    Circle().fill(screen.online ? Color.green : Color.secondary.opacity(0.4)).frame(width: 10, height: 10).padding(.top, 5)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(screen.name).font(.headline)
                        Text(screenStatus(screen)).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if canManage {
                        Button("Zmień nazwę") { newName = screen.name; renaming = screen }.buttonStyle(.link)
                        Button { remove(screen) } label: { Image(systemName: "trash") }
                            .buttonStyle(.borderless).help("Odłącz ekran")
                    }
                }
                HStack(spacing: 8) {
                    modeButton("Zegar", "clock", active: screen.mode == "idle") {
                        run("idle-\(screen.id)", ["op": .string("show"), "id": .string(screen.id), "mode": .string("idle")], success: nil)
                    }
                    modeButton("Weekly", "target", active: screen.mode == "weekly") {
                        run("weekly-\(screen.id)", ["op": .string("show"), "id": .string(screen.id), "mode": .string("weekly"), "week": .string(WeekDay.monday())], success: nil)
                    }
                    Picker(selection: Binding(get: { screen.mode == "whiteboard" ? (screen.boardId ?? "") : "" }, set: { boardID in
                        guard !boardID.isEmpty else { return }
                        run("board-\(screen.id)", ["op": .string("show"), "id": .string(screen.id), "mode": .string("whiteboard"), "boardId": .string(boardID)], success: nil)
                    })) {
                        Text("Wybierz tablicę…").tag("")
                        ForEach(boards) { board in Text(board.title).tag(board.id) }
                    } label: {
                        Label("Tablica", systemImage: "pencil.and.scribble")
                    }
                    .frame(minWidth: 220, maxWidth: 360)
                    .disabled(busy != nil)
                }
                if canManage { ScreenSettingsEditor(screen: screen, save: { settings in saveSettings(screen, settings) }) }
            }
            .padding(6)
        }
    }

    private func modeButton(_ title: String, _ symbol: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) { Label(title, systemImage: symbol) }
            .buttonStyle(.bordered)
            .tint(active ? state.theme.accent : nil)
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(active ? state.theme.accent : .clear, lineWidth: 1))
            .disabled(busy != nil)
    }

    // MARK: Serwer

    private func load() async {
        guard let api = state.nativeAPI() else { return }
        do {
            struct Reply: Decodable { let screens: [ScreenItem]; let canManage: Bool }
            let reply = try JSONDecoder().decode(Reply.self, from: try await api.get("/screens?op=list"))
            screens = reply.screens
            canManage = reply.canManage
            error = nil
        } catch {
            self.error = (error as? NativeFailure)?.message ?? "Nie udało się pobrać ekranów."
        }
        loaded = true
        if boards.isEmpty {
            struct Boards: Decodable { let boards: [WhiteboardSummary] }
            if let data = try? await api.get("/whiteboards?op=list"), let reply = try? JSONDecoder().decode(Boards.self, from: data) { boards = reply.boards }
        }
    }

    private func loadPreview(_ digits: String) async {
        otherNetwork = false
        guard digits.count == 6, canManage, let api = state.nativeAPI() else { preview = nil; previewError = nil; return }
        do {
            let result = try JSONDecoder().decode(Preview.self, from: try await api.post("/screens", ["op": .string("preview"), "code": .string(digits)]))
            if code == digits { preview = result; previewError = nil }
        } catch {
            if code == digits { preview = nil; previewError = (error as? NativeFailure)?.message ?? "Nie udało się sprawdzić kodu." }
        }
    }

    private func run(_ key: String, _ body: [String: JSONValue], success: String?) {
        guard let api = state.nativeAPI() else { return }
        busy = key
        Task {
            defer { busy = nil }
            do {
                _ = try await api.post("/screens", body)
                if let success { state.notice = success }
                await load()
            } catch {
                self.error = (error as? NativeFailure)?.message ?? "Operacja na ekranie nie powiodła się."
            }
        }
    }

    private func pair() {
        let value = name.trimmingCharacters(in: .whitespaces)
        run("pair", ["op": .string("pair"), "code": .string(code), "name": .string(value.isEmpty ? "Ekran" : value), "otherNetwork": .bool(otherNetwork)],
            success: "Ekran sparowany — za chwilę pokaże wygaszacz.")
        code = ""
        name = ""
        preview = nil
    }

    private func remove(_ screen: ScreenItem) {
        let alert = NSAlert()
        alert.messageText = "Odłączyć ekran „\(screen.name)”?"
        alert.informativeText = "Telewizor wróci do parowania."
        alert.addButton(withTitle: "Odłącz")
        alert.addButton(withTitle: "Anuluj")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        run("remove-\(screen.id)", ["op": .string("remove"), "id": .string(screen.id)], success: "Ekran odłączony")
    }

    private func saveSettings(_ screen: ScreenItem, _ settings: ScreenItem.Settings) {
        run("settings-\(screen.id)", ["op": .string("settings"), "id": .string(screen.id), "settings": .object([
            "scrollTransition": .number(settings.scrollTransition), "scrollPause": .number(settings.scrollPause), "theme": .string(settings.theme),
        ])], success: "Zapisano — ekran od razu przełącza się na nowe ustawienia.")
    }
}

/// Motyw ekranu i tempo przewijania list weekly (administrator) — jak `ScreenScrollSettings` w CRM.
private struct ScreenSettingsEditor: View {
    let screen: ScreenItem
    let save: (ScreenItem.Settings) -> Void
    @State private var transition = 0.6
    @State private var pause = 1.5

    var body: some View {
        let current = screen.settings ?? ScreenItem.Settings(scrollTransition: 0.6, scrollPause: 1.5, theme: "dark")
        VStack(alignment: .leading, spacing: 10) {
            Divider()
            HStack {
                Text("Motyw ekranu").font(.caption).foregroundStyle(.secondary)
                Picker("Motyw ekranu", selection: Binding(get: { current.theme }, set: { theme in
                    save(ScreenItem.Settings(scrollTransition: current.scrollTransition, scrollPause: current.scrollPause, theme: theme))
                })) {
                    Label("Ciemny", systemImage: "moon").tag("dark")
                    Label("Jasny", systemImage: "sun.max").tag("light")
                }
                .pickerStyle(.segmented).labelsHidden().frame(width: 200)
            }
            HStack(spacing: 12) {
                Text("Przewijanie weekly").font(.caption).foregroundStyle(.secondary)
                Text("Przejście (s)").font(.caption)
                TextField("", value: $transition, format: .number.precision(.fractionLength(0...1))).frame(width: 60).textFieldStyle(.roundedBorder)
                    .help("Jak długo trwa płynne przesunięcie o jedną pozycję (0,1–5 s)")
                Text("Postój (s)").font(.caption)
                TextField("", value: $pause, format: .number.precision(.fractionLength(0...1))).frame(width: 60).textFieldStyle(.roundedBorder)
                    .help("Jak długo pozycja stoi przed kolejnym przesunięciem (0–60 s)")
                Button("Zapisz") {
                    save(ScreenItem.Settings(scrollTransition: transition, scrollPause: pause, theme: current.theme))
                }
                .disabled(transition == current.scrollTransition && pause == current.scrollPause)
            }
        }
        .onAppear { transition = current.scrollTransition; pause = current.scrollPause }
        .onChange(of: screen.settings) { _, value in
            transition = value?.scrollTransition ?? 0.6
            pause = value?.scrollPause ?? 1.5
        }
    }
}
