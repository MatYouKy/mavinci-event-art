import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Załączniki okien wysyłki (`EmailAttachmentsField` i `MailDrivePicker` w CRM, `src/lib/CRM/messages/mailAttachments.ts`):
// oferta, umowa, agenda i Karta Weselna, kalkulacja, faktura i przypomnienie, korespondencja eventu, zapytanie, nowa wiadomość.
// Pliki z komputera (przeciągnięte z Findera na okno wiadomości albo wybrane) i z Dysku („Z Dysku…”, „Z plików eventu…” —
// okno `MailDrivePickerSheet`, serwer `/bridge/native/v1/mail-attachments`): plik z Dysku pobiera się przy dodaniu do folderu
// tymczasowego i dalej jest jak plik z komputera. Serwer dostaje treść jak w Wiadomościach (`attachments`: nazwa, base64,
// typ); limit liczby i rozmiaru jak w CRM (dokument okna, np. PDF oferty, jest poza limitem).

/// Limity dodatkowych załączników jednej wiadomości (`MAIL_ATTACHMENT_LIMITS` w CRM).
enum MailAttachmentLimits {
    static let files = 20
    static let totalBytes = 20 * 1024 * 1024

    static func sizeLabel(_ bytes: Int) -> String {
        if bytes < 1024 { return "\(bytes) B" }
        let value = bytes < 1024 * 1024 ? String(format: "%.1f KB", Double(bytes) / 1024) : String(format: "%.1f MB", Double(bytes) / 1024 / 1024)
        return value.replacingOccurrences(of: ".", with: ",")
    }

    /// Komunikat, gdy dodatkowe załączniki przekraczają limit (`nil` — można wysłać).
    static func problem(count: Int, bytes: Int) -> String? {
        if count > files { return "Możesz dołączyć najwyżej \(files) plików." }
        if bytes > totalBytes {
            return "Załączniki mają łącznie \(sizeLabel(bytes)) — limit to \(sizeLabel(totalBytes)). Usuń część plików albo udostępnij je linkiem z Materiałów."
        }
        return nil
    }

    static func problem(_ files: [AttachmentFile]) -> String? {
        problem(count: files.count, bytes: files.reduce(0) { $0 + $1.size })
    }
}

extension AttachmentFile {
    /// Pliki do wysyłki przez serwer CRM (`attachments`: nazwa, treść base64, typ) — jak nowa wiadomość w Wiadomościach.
    static func payload(_ files: [AttachmentFile]) throws -> JSONValue {
        let items: [JSONValue] = try files.map { file in
            .object([
                "filename": .string(file.name), "content": .string(try Data(contentsOf: file.url).base64EncodedString()),
                "contentType": .string(file.contentType),
            ])
        }
        return .array(items)
    }

    /// Dodanie plików: bez powtórzeń (ten sam plik albo ta sama nazwa i rozmiar), bez folderów, najwyżej `MailAttachmentLimits.files`;
    /// zwraca uwagę dla pracownika (pominięte foldery i nadmiar plików).
    static func add(_ urls: [URL], to files: inout [AttachmentFile]) -> String? {
        var folders = 0
        var overflow = 0
        for url in urls {
            var directory: ObjCBool = false
            guard url.isFileURL, FileManager.default.fileExists(atPath: url.path, isDirectory: &directory), !directory.boolValue else {
                folders += 1
                continue
            }
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            if files.contains(where: { $0.url.standardizedFileURL == url.standardizedFileURL || ($0.name == url.lastPathComponent && $0.size == size) }) {
                continue
            }
            if files.count >= MailAttachmentLimits.files {
                overflow += 1
                continue
            }
            files.append(AttachmentFile(url: url, size: size))
        }
        var notes: [String] = []
        if folders > 0 { notes.append("Foldery nie są dołączane — przeciągnij pliki z ich wnętrza.") }
        if overflow > 0 { notes.append("Pominięto \(overflow) \(overflow == 1 ? "plik" : "plików") — limit to \(MailAttachmentLimits.files) załączników.") }
        return notes.isEmpty ? nil : notes.joined(separator: " ")
    }
}

// MARK: Sekcja „Załączniki”

/// Pliki z komputera i z Dysku w oknie wysyłki (wiersz formularza): przyciski „Z komputera…”, „Z plików eventu…” (okno eventu)
/// i „Z Dysku…”, lista z rozmiarami i usuwaniem, uwagi i limit.
@MainActor struct MailAttachmentsSection: View {
    @Binding var files: [AttachmentFile]
    @Binding var note: String?
    var eventID: String? = nil
    var hint: String? = nil
    @Environment(\.crmTheme) private var theme
    @State private var picker: MailDrivePickerRoute?

    private var totalBytes: Int { files.reduce(0) { $0 + $1.size } }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(files.isEmpty
                         ? "Przeciągnij pliki z Findera na okno wiadomości albo wybierz je — do \(MailAttachmentLimits.files) plików, łącznie \(MailAttachmentLimits.sizeLabel(MailAttachmentLimits.totalBytes))."
                         : "\(files.count) \(Self.filesWord(files.count)) · \(MailAttachmentLimits.sizeLabel(totalBytes)) z \(MailAttachmentLimits.sizeLabel(MailAttachmentLimits.totalBytes))")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    if let hint { Text(hint).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
                }
                Spacer(minLength: 8)
                Button { pickFiles() } label: { Label("Z komputera…", systemImage: "desktopcomputer") }
                if let eventID {
                    Button { picker = MailDrivePickerRoute(node: "event:\(eventID)") } label: { Label("Z plików eventu…", systemImage: "calendar") }
                }
                Button { picker = MailDrivePickerRoute(node: "") } label: { Label("Z Dysku…", systemImage: "externaldrive") }
            }
            .controlSize(.small)
            if !files.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) { ForEach(files) { file in chip(file) } }
                }
            }
            if let note { Text(note).font(.caption).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true) }
            if let problem = MailAttachmentLimits.problem(files) {
                Label(problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 2)
        .sheet(item: $picker) { route in
            MailDrivePickerSheet(startNode: route.node, eventID: eventID, current: files) { urls in
                note = AttachmentFile.add(urls, to: &files)
            }
        }
    }

    static func filesWord(_ count: Int) -> String {
        if count == 1 { return "plik" }
        let tens = count % 100
        return (2...4).contains(count % 10) && !(12...14).contains(tens) ? "pliki" : "plików"
    }

    private func chip(_ file: AttachmentFile) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "doc").foregroundStyle(theme.accent)
            Text(file.name).lineLimit(1).truncationMode(.middle).frame(maxWidth: 220, alignment: .leading)
            Text(MailAttachmentLimits.sizeLabel(file.size)).foregroundStyle(.secondary).monospacedDigit()
            Button {
                files.removeAll { $0.id == file.id }
                note = nil
            } label: { Image(systemName: "xmark.circle.fill") }
                .buttonStyle(.borderless).foregroundStyle(.secondary).help("Usuń załącznik")
        }
        .font(.caption)
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(Color.primary.opacity(0.06), in: Capsule())
    }

    private func pickFiles() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true; panel.canChooseDirectories = false; panel.canChooseFiles = true
        panel.prompt = "Dodaj"
        guard panel.runModal() == .OK else { return }
        note = AttachmentFile.add(panel.urls, to: &files)
    }
}

// MARK: Przeciągnięcie plików na okno

/// Pliki przeciągnięte z Findera na całe okno wiadomości trafiają do załączników (z widoczną strefą upuszczania).
private struct MailAttachmentDrop: ViewModifier {
    @Binding var files: [AttachmentFile]
    @Binding var note: String?
    let enabled: Bool
    @State private var targeted = false
    @Environment(\.crmTheme) private var theme

    func body(content: Content) -> some View {
        content
            .onDrop(of: [UTType.fileURL], isTargeted: $targeted) { providers in
                guard enabled else { return false }
                let items = providers.filter { $0.canLoadObject(ofClass: URL.self) }
                guard !items.isEmpty else { return false }
                Task { @MainActor in
                    var urls: [URL] = []
                    for provider in items {
                        if let url = await ComposeSheet.fileURL(provider) { urls.append(url) }
                    }
                    note = AttachmentFile.add(urls, to: &files)
                }
                return true
            }
            .overlay {
                if targeted && enabled {
                    RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(theme.accent, style: StrokeStyle(lineWidth: 2, dash: [8, 5]))
                        .background(theme.accent.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                        .overlay {
                            Label("Upuść, aby dołączyć pliki do wiadomości", systemImage: "paperclip").font(.headline)
                                .padding(.horizontal, 14).padding(.vertical, 8).background(.regularMaterial, in: Capsule())
                        }
                        .padding(8)
                        .allowsHitTesting(false)
                }
            }
    }
}

extension View {
    /// Upuszczenie plików z Findera na okno wysyłki — do załączników (`MailAttachmentsSection`).
    func mailAttachmentDrop(_ files: Binding<[AttachmentFile]>, note: Binding<String?>, enabled: Bool = true) -> some View {
        modifier(MailAttachmentDrop(files: files, note: note, enabled: enabled))
    }
}

// MARK: Okno „Dodaj z Dysku”

struct MailDrivePickerRoute: Identifiable {
    let id = UUID()
    /// Folder na start: `` (Dysk) albo `event:<id>` (pliki eventu).
    let node: String
}

/// Zawartość folderu (`op=browse`).
struct MailAttachmentListing: Decodable {
    struct Crumb: Decodable, Hashable {
        var id: String
        var name: String
    }
    struct Folder: Decodable, Identifiable, Hashable {
        var id: String
        var name: String
        var detail: String?
    }
    struct File: Decodable, Identifiable, Hashable {
        var id: String
        var name: String
        var size: Double?
        var mime: String
        var detail: String?
    }
    var node: String
    var title: String
    var path: [Crumb]
    var folders: [Folder]
    var files: [File]
    var note: String?
}

/// Podpisany adres pobrania pliku (`op=link`).
private struct MailAttachmentLink: Decodable {
    var url: String
    var name: String
}

/// „Dodaj z Dysku” / „Z plików eventu”: foldery działów Dysku z dostępem pracownika, zaznaczanie plików w kilku folderach,
/// „Dołącz” — pliki pobierane do folderu tymczasowego (z postępem) i dołączane jak pliki z komputera.
@MainActor struct MailDrivePickerSheet: View {
    let eventID: String?
    let current: [AttachmentFile]
    let onPick: ([URL]) -> Void
    @EnvironmentObject private var state: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var node: String
    @State private var listing: MailAttachmentListing?
    @State private var loading = true
    @State private var loadError: String?
    @State private var problem: String?
    @State private var selected: [MailAttachmentListing.File] = []
    @State private var downloaded: Int?

    init(startNode: String, eventID: String?, current: [AttachmentFile], onPick: @escaping ([URL]) -> Void) {
        self.eventID = eventID
        self.current = current
        self.onPick = onPick
        _node = State(initialValue: startNode)
    }

    private var selectedBytes: Int { selected.reduce(0) { $0 + Int($1.size ?? 0) } }
    private var limitProblem: String? {
        MailAttachmentLimits.problem(count: current.count + selected.count, bytes: current.reduce(0) { $0 + $1.size } + selectedBytes)
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Label("Dodaj z Dysku", systemImage: "externaldrive").font(.title2.bold())
                Spacer()
            }
            .padding([.horizontal, .top], 20).padding(.bottom, 8)
            breadcrumbs.padding(.horizontal, 20).padding(.bottom, 8)
            Divider()
            content.frame(maxWidth: .infinity, maxHeight: .infinity)
            Divider()
            VStack(alignment: .leading, spacing: 6) {
                if let problem { Text(problem).font(.callout).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true) }
                if let limitProblem { Text(limitProblem).font(.callout).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true) }
                HStack {
                    Text(selected.isEmpty ? "Zaznacz pliki — także w kilku folderach."
                         : "Zaznaczono: \(selected.count)\(selectedBytes > 0 ? " · \(MailAttachmentLimits.sizeLabel(selectedBytes))" : "")")
                        .font(.caption).foregroundStyle(.secondary)
                    Spacer()
                    Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction).disabled(downloaded != nil)
                    Button { Task { await attach() } } label: {
                        Label(selected.isEmpty ? "Dołącz" : "Dołącz (\(selected.count))", systemImage: "paperclip")
                    }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(selected.isEmpty || downloaded != nil || limitProblem != nil)
                }
            }
            .padding(16).crmBar()
        }
        .frame(minWidth: 620, idealWidth: 680, minHeight: 520, idealHeight: 600)
        .task(id: node) { await load() }
        .interactiveDismissDisabled(downloaded != nil)
        .overlay {
            if let downloaded { PendingOverlay(text: "Pobieranie \(min(downloaded + 1, selected.count)) z \(selected.count)…") }
        }
    }

    private var breadcrumbs: some View {
        let crumbs = listing.map { $0.path + [MailAttachmentListing.Crumb(id: $0.node, name: $0.title)] } ?? []
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                if crumbs.isEmpty { Text("Dysk").foregroundStyle(.secondary) }
                ForEach(Array(crumbs.enumerated()), id: \.offset) { index, crumb in
                    if index > 0 { Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.tertiary) }
                    if index == crumbs.count - 1 {
                        Text(crumb.name).fontWeight(.semibold).foregroundStyle(theme.accent).lineLimit(1)
                    } else {
                        Button(crumb.name) { node = crumb.id }.buttonStyle(.link).lineLimit(1).disabled(downloaded != nil)
                    }
                }
            }
            .font(.callout)
        }
    }

    @ViewBuilder private var content: some View {
        if loading && listing == nil {
            ProgressView("Wczytywanie…")
        } else if let loadError, listing == nil {
            ContentUnavailableView {
                Label("Nie udało się otworzyć folderu", systemImage: "exclamationmark.triangle")
            } description: { Text(loadError) } actions: {
                Button("Spróbuj ponownie") { Task { await load() } }
            }
        } else if let listing {
            if listing.folders.isEmpty && listing.files.isEmpty {
                ContentUnavailableView("Ten folder jest pusty", systemImage: "folder")
            } else {
                List {
                    ForEach(listing.folders) { folder in
                        Button { node = folder.id } label: {
                            HStack(spacing: 10) {
                                Image(systemName: "folder.fill").foregroundStyle(theme.accent)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(folder.name).lineLimit(1)
                                    if let detail = folder.detail, !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                                }
                                Spacer()
                                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(downloaded != nil)
                    }
                    ForEach(listing.files) { file in fileRow(file) }
                    if let note = listing.note { Text(note).font(.caption).foregroundStyle(.secondary) }
                }
                .listStyle(.inset)
                .opacity(loading ? 0.5 : 1)
            }
        }
    }

    private func fileRow(_ file: MailAttachmentListing.File) -> some View {
        let checked = selected.contains { $0.id == file.id }
        return Button {
            if checked { selected.removeAll { $0.id == file.id } } else { selected.append(file) }
        } label: {
            HStack(spacing: 10) {
                Image(systemName: checked ? "checkmark.square.fill" : "square").foregroundStyle(checked ? theme.accent : Color.secondary)
                Image(systemName: "doc").foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.name).lineLimit(1).truncationMode(.middle)
                    if let detail = file.detail, !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
                Spacer()
                if let size = file.size, size > 0 {
                    Text(MailAttachmentLimits.sizeLabel(Int(size))).font(.caption).foregroundStyle(.secondary).monospacedDigit()
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(downloaded != nil)
    }

    private static func message(_ error: Error, _ fallback: String) -> String {
        (error as? LocalizedError)?.errorDescription ?? fallback
    }

    private func load() async {
        guard let api = state.nativeAPI() else {
            loadError = "Dysk wymaga połączenia z serwerem CRM."
            loading = false
            return
        }
        loading = true
        defer { loading = false }
        var query = ["op": "browse", "node": node]
        if let eventID { query["event"] = eventID }
        do {
            listing = try JSONDecoder().decode(MailAttachmentListing.self, from: try await api.get("/mail-attachments", query: query))
            loadError = nil
            problem = nil
        } catch {
            if listing == nil { loadError = Self.message(error, "Nie udało się otworzyć folderu.") } else { problem = Self.message(error, "Nie udało się otworzyć folderu.") }
        }
    }

    /// Pobranie zaznaczonych plików do folderu tymczasowego (podpisany adres z serwera) i dołączenie ich do wiadomości.
    private func attach() async {
        guard let api = state.nativeAPI() else { problem = "Dysk wymaga połączenia z serwerem CRM."; return }
        guard !selected.isEmpty, limitProblem == nil else { return }
        problem = nil
        downloaded = 0
        defer { downloaded = nil }
        do {
            let folder = FileManager.default.temporaryDirectory
                .appendingPathComponent("Mavinci-zalaczniki", isDirectory: true)
                .appendingPathComponent(UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var urls: [URL] = []
            for (index, file) in selected.enumerated() {
                let link = try JSONDecoder().decode(MailAttachmentLink.self,
                                                    from: try await api.get("/mail-attachments", query: ["op": "link", "id": file.id]))
                guard let remote = URL(string: link.url) else {
                    throw NativeFailure(status: 0, message: "Nie udało się pobrać pliku „\(link.name)”.", fieldErrors: [:])
                }
                let (data, response) = try await URLSession.shared.data(from: remote)
                guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                    throw NativeFailure(status: 0, message: "Nie udało się pobrać pliku „\(link.name)”.", fieldErrors: [:])
                }
                let name = Self.fileName(link.name.isEmpty ? file.name : link.name)
                var target = folder.appendingPathComponent(name)
                if FileManager.default.fileExists(atPath: target.path) { target = folder.appendingPathComponent("\(index + 1)-\(name)") }
                try data.write(to: target)
                urls.append(target)
                downloaded = index + 1
            }
            onPick(urls)
            dismiss()
        } catch {
            problem = Self.message(error, "Nie udało się pobrać plików.")
        }
    }

    /// Nazwa pliku na dysku: bez ukośników i dwukropków, nie pusta.
    private static func fileName(_ value: String) -> String {
        let cleaned = value.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return cleaned.isEmpty ? "zalacznik" : String(cleaned.prefix(200))
    }
}
