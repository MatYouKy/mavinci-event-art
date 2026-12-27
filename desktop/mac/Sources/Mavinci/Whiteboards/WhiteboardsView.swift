import SwiftUI
import AppKit
import WebKit

// Tablice (u562) w aplikacji na Maca: lista jak w CRM (wyszukiwanie, nowa tablica, usuwanie własnych), tablica otwiera się
// w osobnym oknie — strona CRM `/tablica/<id>` w WKWebView, na żywo z przeglądarkami i tabletem (kanał Realtime
// `whiteboard:<id>`). Okno dostaje osobną sesję tego samego konta (`op=session`), żeby nie odświeżać tokenów aplikacji.
// Serwer: `/bridge/native/v1/whiteboards` (`src/lib/whiteboards/whiteboards.server.ts`).

struct WhiteboardSummary: Decodable, Identifiable, Hashable {
    struct Meeting: Decodable, Hashable { let id: String; let title: String; let start: String? }
    struct Event: Decodable, Hashable { let id: String; let name: String; let date: String? }
    let id: String
    let title: String
    let visibility: String
    let meeting: Meeting?
    let event: Event?
    let elements: Int
    let updatedAt: String
    let updatedBy: String?
    let mine: Bool
}

@MainActor
enum WhiteboardWindows {
    private static var open: [String: NSWindow] = [:]
    private static var observers: [String: NSObjectProtocol] = [:]
    private static func closed(_ id: String) {
        open[id] = nil
        if let token = observers.removeValue(forKey: id) { NotificationCenter.default.removeObserver(token) }
    }

    private static func base64url(_ text: String) -> String {
        Data(text.utf8).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    /// Okno tablicy (jedno na tablicę — ponowne otwarcie przenosi istniejące na wierzch).
    static func show(_ id: String, title: String, api: NativeAPI) async throws {
        if let window = open[id] { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return }
        let data = try await api.post("/whiteboards", ["op": .string("session")])
        struct Reply: Decodable { struct Session: Decodable { let access_token: String; let refresh_token: String }; let session: Session }
        let session = try JSONDecoder().decode(Reply.self, from: data).session
        let token = base64url("{\"access_token\":\"\(session.access_token)\",\"refresh_token\":\"\(session.refresh_token)\"}")
        let base = api.base.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        guard let url = URL(string: "\(base)/tablica/\(encoded)?client=mac#s=\(token)") else { throw AppError.configuration }

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.allowsMagnification = false
        web.load(URLRequest(url: url))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = title
        window.contentView = web
        window.isReleasedWhenClosed = false
        window.setFrameAutosaveName("whiteboard-window")
        window.center()
        observers[id] = NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: window, queue: .main) { _ in
            MainActor.assumeIsolated { closed(id) }
        }
        open[id] = window
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Tablica spotkania / eventu: istniejąca albo nowa (przycisk „Tablica” na kartach).
    static func showLinked(meetingID: String? = nil, eventID: String? = nil, title: String, api: NativeAPI) async throws {
        var body: [String: JSONValue] = ["op": .string("create"), "reuse": .bool(true)]
        if let meetingID { body["meetingId"] = .string(meetingID) }
        if let eventID { body["eventId"] = .string(eventID) }
        let data = try await api.post("/whiteboards", body)
        struct Reply: Decodable { let id: String }
        try await show(try JSONDecoder().decode(Reply.self, from: data).id, title: title, api: api)
    }
}

struct WhiteboardsView: View {
    @EnvironmentObject private var state: Workspace
    @State private var boards: [WhiteboardSummary] = []
    @State private var loading = false
    @State private var query = ""
    @State private var error: String?
    @State private var creating = false
    @State private var newTitle = ""
    @State private var newPrivate = false
    @State private var selection: Set<WhiteboardSummary.ID> = []

    private var filtered: [WhiteboardSummary] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return q.isEmpty ? boards : boards.filter { $0.title.lowercased().contains(q) || ($0.meeting?.title.lowercased().contains(q) ?? false) || ($0.event?.name.lowercased().contains(q) ?? false) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let error { Text(error).foregroundStyle(.red).padding(.horizontal).padding(.top, 8) }
            if boards.isEmpty && !loading {
                ContentUnavailableView {
                    Label("Brak tablic", systemImage: "pencil.and.scribble")
                } description: {
                    Text("Tablica do rysowania na spotkaniach — na żywo z CRM w przeglądarce i z tabletem.")
                } actions: {
                    Button("Nowa tablica") { creating = true }.buttonStyle(.borderedProminent)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                Table(filtered, selection: $selection) {
                    TableColumn("Tablica") { board in
                        HStack(spacing: 6) {
                            Image(systemName: board.visibility == "private" ? "lock" : "person.2").foregroundStyle(.secondary)
                            Text(board.title).fontWeight(.medium)
                        }
                    }
                    TableColumn("Spotkanie / event") { board in
                        Text(board.meeting?.title ?? board.event?.name ?? "—").foregroundStyle(.secondary)
                    }
                    TableColumn("Elementy") { board in Text("\(board.elements)").monospacedDigit() }.width(70)
                    TableColumn("Zmiana") { board in
                        Text([Self.when(board.updatedAt), board.updatedBy].compactMap { $0 }.joined(separator: " · ")).foregroundStyle(.secondary)
                    }
                }
                .contextMenu(forSelectionType: WhiteboardSummary.ID.self) { ids in
                    if let id = ids.first, let board = boards.first(where: { $0.id == id }) {
                        Button("Otwórz") { openBoard(board) }
                        if board.mine { Button("Usuń tablicę…", role: .destructive) { archive(board) } }
                    }
                } primaryAction: { ids in
                    if let id = ids.first, let board = boards.first(where: { $0.id == id }) { openBoard(board) }
                }
            }
        }
        .searchable(text: $query, prompt: "Szukaj tablicy")
        .navigationTitle("Tablice")
        .toolbar {
            ToolbarItem { Button { creating = true } label: { Label("Nowa tablica", systemImage: "plus") } }
            ToolbarItem { Button { Task { await load() } } label: { Label("Odśwież", systemImage: "arrow.clockwise") } }
        }
        .task { await load() }
        .sheet(isPresented: $creating) {
            VStack(alignment: .leading, spacing: 14) {
                Text("Nowa tablica").font(.title3.weight(.semibold))
                TextField("Nazwa tablicy", text: $newTitle).textFieldStyle(.roundedBorder).frame(minWidth: 360)
                Picker("Widoczność", selection: $newPrivate) {
                    Text("Zespołu — każdy pracownik").tag(false)
                    Text("Prywatna — Ty i uczestnicy spotkania").tag(true)
                }
                .pickerStyle(.radioGroup)
                HStack {
                    Spacer()
                    Button("Anuluj") { creating = false }.keyboardShortcut(.cancelAction)
                    Button("Utwórz i otwórz") { create() }.keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
                }
            }
            .padding(20)
        }
    }

    private static func when(_ iso: String) -> String? {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return nil }
        return date.formatted(date: .abbreviated, time: .shortened)
    }

    private func load() async {
        guard let api = state.nativeAPI() else { return }
        loading = true
        defer { loading = false }
        do {
            struct Reply: Decodable { let boards: [WhiteboardSummary] }
            boards = try JSONDecoder().decode(Reply.self, from: try await api.get("/whiteboards?op=list")).boards
            error = nil
        } catch {
            self.error = (error as? NativeFailure)?.message ?? "Nie udało się pobrać tablic."
        }
    }

    private func openBoard(_ board: WhiteboardSummary) {
        guard let api = state.nativeAPI() else { return }
        Task {
            do { try await WhiteboardWindows.show(board.id, title: board.title, api: api) }
            catch { self.error = (error as? NativeFailure)?.message ?? "Nie udało się otworzyć tablicy." }
        }
    }

    private func create() {
        guard let api = state.nativeAPI() else { return }
        let title = newTitle.trimmingCharacters(in: .whitespaces)
        creating = false
        Task {
            do {
                var body: [String: JSONValue] = ["op": .string("create"), "visibility": .string(newPrivate ? "private" : "team")]
                if !title.isEmpty { body["title"] = .string(title) }
                struct Reply: Decodable { let id: String }
                let id = try JSONDecoder().decode(Reply.self, from: try await api.post("/whiteboards", body)).id
                newTitle = ""
                await load()
                try await WhiteboardWindows.show(id, title: title.isEmpty ? "Nowa tablica" : title, api: api)
            } catch {
                self.error = (error as? NativeFailure)?.message ?? "Nie udało się utworzyć tablicy."
            }
        }
    }

    private func archive(_ board: WhiteboardSummary) {
        guard let api = state.nativeAPI() else { return }
        let alert = NSAlert()
        alert.messageText = "Usunąć tablicę „\(board.title)”?"
        alert.informativeText = "Zniknie z list u wszystkich."
        alert.addButton(withTitle: "Usuń")
        alert.addButton(withTitle: "Anuluj")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        Task {
            do {
                _ = try await api.post("/whiteboards", ["op": .string("archive"), "id": .string(board.id)])
                boards.removeAll { $0.id == board.id }
            } catch {
                self.error = (error as? NativeFailure)?.message ?? "Nie udało się usunąć tablicy."
            }
        }
    }
}
