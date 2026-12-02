import AppKit
import PDFKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: Karta pojazdu → „Dokumenty” — 1:1 z `VehicleDocumentsPanel` (CRM): najważniejsze dokumenty (dowód rejestracyjny, polisa,
// przegląd) z terminem ważności albo „Brak skanu”, lista według rodzaju, podgląd Quick Look, pobranie do „Pobrane”, dodawanie
// („Dodaj dokument” albo pliki przeciągnięte z Findera na zakładkę lub okno, „Skanuj…” — kolejne strony ze skanera w jeden PDF,
// „Z iPhone'a”; kilka plików PDF i zdjęć łączy się w jeden PDF w kolejności z listy — `ScanPages.swift`), edycja opisu i usuwanie. Dodaje, edytuje i usuwa zarządzanie flotą i administrator; widzi także podgląd floty i kierowca pojazdu.

/// Okno dokumentu: nowy (z plikami z przeciągnięcia albo bez), nowy wybranego rodzaju („Dodaj” przy braku) albo edycja.
struct FleetDocumentRequest: Identifiable {
    let id = UUID()
    var files: [URL] = []
    var type: String?
    var document: FleetDocument?
}

private struct FleetDocumentGroup: Identifiable {
    let type: FleetDocumentType
    let items: [FleetDocument]
    var id: String { type.value }
}

private struct FleetEssentialDocument: Identifiable {
    let id: String
    let label: String
    let present: Bool
    /// `missing` | `none` | `valid` | `expiring` | `expired`.
    let state: String
    let status: String
}

enum FleetDocumentText {
    static func tone(_ state: String) -> Color {
        switch state {
        case "expired": return CrmTheme.rgb(0xf87171)
        case "expiring", "missing": return CrmTheme.rgb(0xfbbf24)
        case "valid": return CrmTheme.rgb(0x86efac)
        default: return Color.secondary
        }
    }

    static func size(_ bytes: Int?) -> String {
        let value = bytes ?? 0
        if value <= 0 { return "" }
        if value < 1024 * 1024 { return "\(max(1, Int((Double(value) / 1024).rounded()))) KB" }
        let megabytes = String(format: "%.1f", Double(value) / 1024 / 1024).replacingOccurrences(of: ".", with: ",")
        return "\(megabytes) MB"
    }

    static func symbol(_ document: FleetDocument) -> String {
        let ext = (document.fileName as NSString).pathExtension.lowercased()
        if document.fileType == "application/pdf" || ext == "pdf" { return "doc.richtext" }
        if document.fileType.hasPrefix("image/") { return "photo" }
        return "doc"
    }

    /// „2 pliki”, „5 plików”.
    static func files(_ count: Int) -> String {
        let tens = count % 100
        let few = count % 10 >= 2 && count % 10 <= 4 && (tens < 12 || tens > 14)
        return count == 1 ? "1 plik" : few ? "\(count) pliki" : "\(count) plików"
    }

    static func meta(_ document: FleetDocument) -> String {
        var parts: [String] = []
        if !document.number.isEmpty { parts.append("Nr \(document.number)") }
        if !document.issued.isEmpty { parts.append("Wydany \(FleetFormat.day(document.issued))") }
        if !document.fileName.isEmpty { parts.append(document.fileName) }
        let size = Self.size(document.fileSize)
        if !size.isEmpty { parts.append(size) }
        let createdDay: String = document.createdAt.map { (value: String) -> String in FleetFormat.day(String(value.prefix(10))) } ?? ""
        let added: [String] = [document.uploadedBy, createdDay].filter { !$0.isEmpty }
        if !added.isEmpty { parts.append(added.joined(separator: ", ")) }
        return parts.joined(separator: " · ")
    }
}

@MainActor struct FleetDocumentsTab: View {
    @ObservedObject var store: FleetStore
    let detail: FleetVehicleDetail
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var editor: FleetDocumentRequest?
    @State private var removing: FleetDocument?
    @State private var preview: URL?
    @State private var dropping = false

    private var canManage: Bool { detail.access.canManage }
    private var vehicleID: String { detail.vehicle.id }
    private var documents: [FleetDocument] { detail.documents ?? [] }
    private var types: [FleetDocumentType] { detail.documentTypes ?? [] }
    private var available: Bool { detail.documents != nil && !types.isEmpty }
    private var addAction: (String, () -> Void)? { canManage ? ("Dodaj dokument", { editor = FleetDocumentRequest() }) : nil }

    private var groups: [FleetDocumentGroup] {
        types.compactMap { (type: FleetDocumentType) -> FleetDocumentGroup? in
            let items = documents.filter { $0.type == type.value }
            return items.isEmpty ? nil : FleetDocumentGroup(type: type, items: items)
        }
    }

    /// Jak `vehicleEssentialDocuments`: najdłużej ważny dokument rodzaju; dokument bez terminu — bezterminowy.
    private var essentials: [FleetEssentialDocument] {
        types.filter(\.essential).map { (type: FleetDocumentType) -> FleetEssentialDocument in
            let own = documents.filter { $0.type == type.value }
            if own.isEmpty {
                return FleetEssentialDocument(id: type.value, label: type.label, present: false, state: "missing", status: "Brak skanu")
            }
            if own.contains(where: { $0.expires.isEmpty }) {
                return FleetEssentialDocument(id: type.value, label: type.label, present: true, state: "none", status: "Bez terminu ważności")
            }
            let latest = own.max { $0.expires < $1.expires } ?? own[0]
            return FleetEssentialDocument(id: type.value, label: type.label, present: true, state: latest.expiryState, status: latest.expiryLabel)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if available {
                essentialsGrid
                TeamCard(title: "Dokumenty", symbol: "doc.text", action: addAction) {
                    list
                }
            } else {
                TeamCard(title: "Dokumenty", symbol: "doc.text") {
                    Text("Dokumenty pojazdu pojawią się po aktualizacji serwera CRM.").foregroundStyle(.secondary)
                }
            }
        }
        .overlay {
            if dropping && canManage && available {
                RoundedRectangle(cornerRadius: 12).fill(theme.accent.opacity(0.14))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(theme.accent, style: StrokeStyle(lineWidth: 2, dash: [8, 6])))
                    .overlay { Label("Upuść pliki, aby dodać dokument", systemImage: "square.and.arrow.down").font(.title3).foregroundStyle(theme.accent) }
                    .allowsHitTesting(false)
            }
        }
        .dropDestination(for: URL.self) { urls, _ in
            guard canManage, available, editor == nil else { return false }
            let files = urls.filter(\.isFileURL)
            guard !files.isEmpty else { return false }
            editor = FleetDocumentRequest(files: files)
            return true
        } isTargeted: { dropping = $0 }
        .quickLookPreview($preview)
        .sheet(item: $editor) { request in
            FleetDocumentSheet(store: store, vehicleID: vehicleID, vehicleName: detail.vehicle.name, types: types, request: request)
                .environmentObject(state).environment(\.crmTheme, state.theme).tint(state.theme.accent)
        }
        .confirmationDialog("Usunąć dokument?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Usuń", role: .destructive) {
                guard let document = removing else { return }
                Task { await store.run("Usuwanie dokumentu…", "documentDelete", ["id": .string(document.id)], reload: vehicleID) }
            }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("„\(removing?.title ?? "")” — plik zostanie usunięty na stałe.")
        }
    }

    private var essentialsGrid: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 3), spacing: 12) {
            ForEach(essentials) { item in
                HStack(spacing: 10) {
                    let warn = !item.present || item.state == "expired" || item.state == "expiring"
                    Image(systemName: warn ? "exclamationmark.triangle" : "checkmark.circle")
                        .font(.title3)
                        .foregroundStyle(warn ? FleetDocumentText.tone(item.state) : CrmTheme.rgb(0x86efac))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.label).lineLimit(1)
                        Text(item.status).font(.caption).lineLimit(1).foregroundStyle(FleetDocumentText.tone(item.state))
                    }
                    Spacer(minLength: 4)
                    if !item.present && canManage {
                        Button("Dodaj") { editor = FleetDocumentRequest(type: item.id) }.controlSize(.small)
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(theme.card.opacity(theme == .light ? 1 : 0.9), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(item.present ? Color.primary.opacity(0.08) : FleetDocumentText.tone("missing").opacity(0.4), lineWidth: 1))
            }
        }
    }

    @ViewBuilder private var list: some View {
        if documents.isEmpty {
            VStack(spacing: 8) {
                Image(systemName: "doc.text").font(.largeTitle).foregroundStyle(.tertiary)
                Text("Brak dokumentów pojazdu").foregroundStyle(.secondary)
                if canManage {
                    Text("Kliknij „Dodaj dokument” lub przeciągnij skany z Findera tutaj").font(.callout).foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity).padding(.vertical, 28)
        } else {
            VStack(alignment: .leading, spacing: 16) {
                ForEach(groups) { group in
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(group.type.label.uppercased()) (\(group.items.count))").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        ForEach(group.items) { row($0) }
                    }
                }
            }
        }
    }

    private func row(_ document: FleetDocument) -> some View {
        let meta = FleetDocumentText.meta(document)
        return HStack(alignment: .top, spacing: 10) {
            Image(systemName: FleetDocumentText.symbol(document)).font(.title3).foregroundStyle(theme.accent)
                .frame(width: 36, height: 36).background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 8) {
                    Text(document.title).fontWeight(.medium).lineLimit(1).truncationMode(.middle)
                    if !document.expiryLabel.isEmpty { FleetPill(text: document.expiryLabel, color: FleetDocumentText.tone(document.expiryState)) }
                }
                if !meta.isEmpty { Text(meta).font(.caption).foregroundStyle(.secondary).lineLimit(2) }
                if !document.description.isEmpty { Text(document.description).font(.callout).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 8)
            Button { Task { preview = await store.previewDocument(document) } } label: { Image(systemName: "eye") }
                .buttonStyle(.borderless).help("Podgląd").disabled(!document.hasFile)
            Button { Task { await store.downloadDocument(document) } } label: { Image(systemName: "arrow.down.circle") }
                .buttonStyle(.borderless).help("Pobierz do „Pobrane”").disabled(!document.hasFile)
            if canManage {
                Button { editor = FleetDocumentRequest(document: document) } label: { Image(systemName: "pencil") }
                    .buttonStyle(.borderless).help("Edytuj")
                Button(role: .destructive) { removing = document } label: { Image(systemName: "trash") }
                    .buttonStyle(.borderless).help("Usuń")
            }
        }
        .padding(10)
        .background(rowBackground(document.expiryState), in: RoundedRectangle(cornerRadius: 8))
        .contentShape(Rectangle())
        .onTapGesture(count: 2) { Task { preview = await store.previewDocument(document) } }
    }

    private func rowBackground(_ state: String) -> Color {
        switch state {
        case "expired", "expiring": return FleetDocumentText.tone(state).opacity(0.08)
        default: return Color.primary.opacity(0.04)
        }
    }
}

// MARK: Okno dokumentu

@MainActor struct FleetDocumentSheet: View {
    @ObservedObject var store: FleetStore
    let vehicleID: String
    let vehicleName: String
    let types: [FleetDocumentType]
    let request: FleetDocumentRequest
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var type = "registration"
    @State private var title = ""
    @State private var titleTouched = false
    @State private var number = ""
    @State private var issued: Date?
    @State private var expires: Date?
    @State private var details = ""
    @State private var files: [URL] = []
    /// Pliki ze skanera — liczba stron (opis na liście zamiast nazwy pliku tymczasowego).
    @State private var scannedPages: [URL: Int] = [:]
    /// Kilka plików PDF / zdjęć — jeden PDF (strony jednego dokumentu).
    @State private var merge = true
    @State private var scanning = false
    @State private var importing = false
    @State private var dropping = false
    @State private var busy = false
    @State private var problem: String?
    @State private var prepared = false

    private static var contentTypes: [UTType] {
        let base: [UTType] = [.pdf, .image, .plainText]
        let office: [UTType] = ["doc", "docx", "xls", "xlsx"].compactMap { (ext: String) -> UTType? in UTType(filenameExtension: ext) }
        return base + office
    }

    private var editing: FleetDocument? { request.document }
    private var typeLabel: String { types.first { $0.value == type }?.label ?? "Dokument" }
    private var datesInvalid: Bool {
        guard let issued, let expires else { return false }
        return Calendar.current.startOfDay(for: expires) < Calendar.current.startOfDay(for: issued)
    }
    /// Kilka plików, wszystkie PDF albo zdjęcia — można je połączyć w jeden PDF.
    private var mergeable: Bool { files.count > 1 && files.allSatisfy { ScanPages.mergeable($0) } }
    private var merging: Bool { mergeable && merge }
    private var tooMany: Bool { files.count > 30 }
    private var valid: Bool { !datesInvalid && !tooMany && (editing != nil || !files.isEmpty) }
    private var submitTitle: String {
        if editing != nil { return "Zapisz" }
        if files.count < 2 { return "Dodaj dokument" }
        let count = FleetDocumentText.files(files.count)
        return merging ? "Dodaj (\(count) w jednym PDF)" : "Dodaj (\(count))"
    }
    private var typeBinding: Binding<String> {
        Binding(get: { type }, set: { value in
            type = value
            if !titleTouched { title = types.first { $0.value == value }?.label ?? title }
        })
    }
    private var titleBinding: Binding<String> {
        Binding(get: { title }, set: { value in
            title = value
            titleTouched = true
        })
    }

    var body: some View {
        FleetSheetFrame(title: editing == nil ? "Dodaj dokument pojazdu" : "Edytuj dokument", subtitle: vehicleName, symbol: "doc.text",
                        submitTitle: submitTitle, busy: busy, canSubmit: valid, problem: problem, height: editing == nil ? 700 : 560) { submit() } content: {
            Section {
                Picker("Rodzaj dokumentu *", selection: typeBinding) {
                    ForEach(types) { entry in Text(entry.label).tag(entry.value) }
                }
                if let hint = types.first(where: { $0.value == type })?.hint, !hint.isEmpty {
                    Text(hint).font(.caption).foregroundStyle(.secondary)
                }
                TextField("Nazwa *", text: titleBinding, prompt: Text(typeLabel))
                TextField("Numer dokumentu", text: $number, prompt: Text("np. numer polisy, seria dowodu"))
            }
            Section {
                OptionalDateField(title: "Data wydania", date: $issued)
                OptionalDateField(title: "Ważny do", date: $expires)
                if datesInvalid {
                    Text("Data ważności nie może być wcześniejsza niż data wydania.").font(.caption).foregroundStyle(.red)
                }
                TextField("Opis", text: $details, prompt: Text("Dodatkowe informacje, np. zakres polisy, uwagi z przeglądu"), axis: .vertical)
                    .lineLimit(2...5)
            }
            if let editing {
                Section {
                    LabeledContent("Plik", value: editing.fileName.isEmpty ? "dokument" : editing.fileName)
                    Text("Aby podmienić plik, dodaj nowy dokument i usuń ten.").font(.caption).foregroundStyle(.secondary)
                }
            } else {
                Section("Pliki i strony *") { filesSection }
            }
        }
        .overlay {
            if dropping && editing == nil {
                RoundedRectangle(cornerRadius: 12).fill(theme.accent.opacity(0.14))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(theme.accent, style: StrokeStyle(lineWidth: 2, dash: [8, 6])))
                    .overlay { Label("Upuść pliki, aby je dołączyć", systemImage: "square.and.arrow.down").font(.title3).foregroundStyle(theme.accent) }
                    .padding(8)
                    .allowsHitTesting(false)
            }
        }
        .dropDestination(for: URL.self) { urls, _ in
            guard editing == nil, !busy else { return false }
            add(urls.filter(\.isFileURL))
            return true
        } isTargeted: { dropping = $0 }
        .fileImporter(isPresented: $importing, allowedContentTypes: Self.contentTypes, allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { add(urls) }
        }
        .sheet(isPresented: $scanning) {
            DocumentScannerSheet(title: "Skanuj dokument pojazdu",
                                 intro: "Połóż pierwszą stronę na szybie (albo cały dokument w podajniku), potem „Dodaj stronę” dla kolejnych — np. obie strony dowodu rejestracyjnego. „Zakończ” połączy strony w jeden PDF dołączony do dokumentu.",
                                 finishLabel: "Zakończ — dołącz do dokumentu",
                                 maxBytes: FleetStore.documentLimit) { data, pages in
                addScan(data, pages: pages)
            }
        }
        .onAppear { prepare() }
    }

    @ViewBuilder private var filesSection: some View {
        HStack(spacing: 8) {
            Button { importing = true } label: { Label("Wybierz pliki…", systemImage: "doc.badge.plus") }
            Button { scanning = true } label: { Label(files.isEmpty ? "Skanuj…" : "Skanuj kolejne strony…", systemImage: "scanner") }
                .help("Skaner podłączony do Maca albo w sieci — kolejne strony w jeden PDF")
            ContinuityCameraButton { item in addImport(item) }
                .fixedSize()
        }
        Text("PDF, zdjęcia, Word i Excel do 25 MB — możesz też przeciągnąć pliki z Findera na to okno. Skaner łączy kolejne strony w jeden PDF; kilka plików PDF lub zdjęć też połączy się w jeden dokument w kolejności z listy.")
            .font(.caption).foregroundStyle(.secondary)
        ForEach(Array(files.enumerated()), id: \.element) { index, url in
            fileRow(url, index: index)
        }
        if files.count > 1 {
            if mergeable {
                Toggle(isOn: $merge) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Połącz w jeden plik PDF")
                        Text("Strony w kolejności z listy. Bez łączenia każdy plik będzie osobną częścią dokumentu.").font(.caption).foregroundStyle(.secondary)
                    }
                }
            } else {
                Text("W jeden PDF łączą się tylko pliki PDF i zdjęcia — te pliki zapiszą się jako części dokumentu („\(title.isEmpty ? typeLabel : title) (1/\(files.count))”…).")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        if tooMany {
            Text("W jednym dokumencie może być najwyżej 30 plików.").font(.caption).foregroundStyle(.red)
        }
    }

    private func fileRow(_ url: URL, index: Int) -> some View {
        let pages = scannedPages[url]
        let size = FleetDocumentText.size(try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize)
        let name: String = pages.map { "Skan — \(DocumentScanner.pagesLabel($0))" } ?? url.lastPathComponent
        return HStack(spacing: 8) {
            Text("\(index + 1).").font(.caption).foregroundStyle(.secondary).frame(width: 20, alignment: .trailing)
            Image(systemName: pages != nil ? "scanner" : "doc").foregroundStyle(theme.accent)
            Text(name).lineLimit(1).truncationMode(.middle)
            Spacer()
            Text(size).font(.caption).foregroundStyle(.secondary)
            Button { moveFile(index, by: -1) } label: { Image(systemName: "arrow.up") }
                .buttonStyle(.borderless).help("Wcześniej").disabled(index == 0)
            Button { moveFile(index, by: 1) } label: { Image(systemName: "arrow.down") }
                .buttonStyle(.borderless).help("Później").disabled(index == files.count - 1)
            Button { removeFile(url) } label: { Image(systemName: "xmark.circle.fill") }
                .buttonStyle(.borderless).foregroundStyle(.secondary).help("Usuń z listy")
        }
    }

    private func moveFile(_ index: Int, by offset: Int) {
        let target = index + offset
        guard files.indices.contains(index), files.indices.contains(target) else { return }
        files.swapAt(index, target)
    }

    private func removeFile(_ url: URL) {
        files.removeAll { $0 == url }
        scannedPages[url] = nil
    }

    /// Plik w katalogu tymczasowym (skan, zdjęcie z iPhone'a, połączony PDF) — każdy w osobnym folderze, z czytelną nazwą.
    private static func temporaryFile(_ data: Data, name: String) throws -> URL {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("Mavinci-dokumenty-pojazdow", isDirectory: true)
            .appendingPathComponent("nowe-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let clean = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
        let url = folder.appendingPathComponent(clean.isEmpty ? "dokument" : clean)
        try data.write(to: url, options: .atomic)
        return url
    }

    private var stamp: String { MeetingDates.format(Date(), "yyyy-MM-dd HH.mm.ss") }

    /// Skan (kilka stron w jednym PDF) dołączony do listy plików.
    private func addScan(_ data: Data, pages: Int) {
        do {
            let url = try Self.temporaryFile(data, name: "Skan \(typeLabel) \(stamp).pdf")
            scannedPages[url] = pages
            add([url])
        } catch {
            problem = "Nie udało się zapisać skanu: \(error.localizedDescription)"
        }
    }

    /// Zdjęcie albo skan dokumentów z iPhone'a / iPada (Continuity Camera).
    private func addImport(_ item: ContinuityImport) {
        do {
            switch item {
            case .pdf(let data):
                let url = try Self.temporaryFile(data, name: "Skan z iPhone'a \(stamp).pdf")
                scannedPages[url] = PDFDocument(data: data)?.pageCount ?? 1
                add([url])
            case .image(let data):
                let jpeg: Data? = ExtFiles.isJPEG(data) || ExtFiles.isPNG(data) ? data : ExtFiles.jpeg(data, maxPixel: nil)
                guard let jpeg else {
                    problem = "Nie udało się odczytać zdjęcia z iPhone'a."
                    return
                }
                let ext = ExtFiles.isPNG(jpeg) ? "png" : "jpg"
                add([try Self.temporaryFile(jpeg, name: "Zdjęcie z iPhone'a \(stamp).\(ext)")])
            }
        } catch {
            problem = "Nie udało się zapisać pliku: \(error.localizedDescription)"
        }
    }

    private func prepare() {
        guard !prepared else { return }
        prepared = true
        if let document = editing {
            type = types.contains { $0.value == document.type } ? document.type : "other"
            title = document.title
            titleTouched = true
            number = document.number
            issued = DayDates.parse(document.issued)
            expires = DayDates.parse(document.expires)
            details = document.description
        } else {
            let preferred = request.type ?? "registration"
            type = types.contains { $0.value == preferred } ? preferred : (types.first?.value ?? "other")
            title = typeLabel
            add(request.files)
        }
    }

    private func add(_ urls: [URL]) {
        var rejected: [String] = []
        for url in urls where !files.contains(url) {
            if let message = FleetStore.documentProblem(url) { rejected.append(message) } else { files.append(url) }
        }
        problem = rejected.isEmpty ? nil : rejected.joined(separator: "\n")
    }

    private func submit() {
        guard valid, !busy else { return }
        let data: [String: JSONValue] = [
            "type": .string(type),
            "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)),
            "number": .string(number.trimmingCharacters(in: .whitespacesAndNewlines)),
            "issued": issued.map { JSONValue.string(DayDates.string($0)) } ?? .null,
            "expires": expires.map { JSONValue.string(DayDates.string($0)) } ?? .null,
            "description": .string(details.trimmingCharacters(in: .whitespacesAndNewlines)),
        ]
        let pending = files
        let combine = merging
        let mergedName = (title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? typeLabel : title.trimmingCharacters(in: .whitespacesAndNewlines)) + ".pdf"
        Task {
            busy = true
            defer { busy = false }
            if let editing {
                let reply = await store.run("Zapisywanie dokumentu…", "documentSave", ["id": .string(editing.id), "data": .object(data)], reload: vehicleID)
                if reply != nil { dismiss() }
                return
            }
            var uploads = pending
            if combine {
                // Strony jednego dokumentu → jeden PDF (w tle), potem wysyłka jak pojedynczy plik.
                do {
                    let merged = try await Task.detached(priority: .userInitiated) { try ScanPages.merge(urls: pending) }.value
                    guard merged.count <= FleetStore.documentLimit else {
                        problem = "Połączony plik ma \(FleetDocumentText.size(merged.count)) — limit to 25 MB. Usuń część stron albo zeskanuj je w niższej jakości."
                        return
                    }
                    uploads = [try Self.temporaryFile(merged, name: mergedName)]
                } catch {
                    problem = "Nie udało się połączyć plików w jeden PDF: \(error.localizedDescription)"
                    return
                }
            }
            if await store.uploadDocuments(uploads, vehicleID: vehicleID, meta: data) {
                dismiss()
            }
        }
    }
}
