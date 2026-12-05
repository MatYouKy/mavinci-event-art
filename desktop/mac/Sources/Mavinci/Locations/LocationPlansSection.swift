import SwiftUI
import UniformTypeIdentifiers

// Lokalizacja → „Rzuty obiektu” (w `LocationPanel` na `LocationDetailView`) — jak `LocationPlansSection` w CRM. Rzut od hotelu albo architekta (DXF, DWG, PDF, do 100 MB)
// przetwarza wizualizator na serwerze: podgląd, części sal (warstwa CZESCI_SAL) dopasowane do sal po nazwie, ściany przesuwne.
// Wgrywanie (plik prosto z dysku), zmiana nazwy i usuwanie: administrator albo „Lokalizacje — zarządzanie”.
// Serwer: `/bridge/native/v1/location-plans` (lista `GET ?locationId=…`, `op=upload|rename|delete`).
// PDF bez opisanych wymiarów: serwer odpowiada `needsScale`, sekcja pyta o skalę rysunku (1:N) i wgrywa plik ponownie (`skala=N`).

struct LocationPlanPart: Decodable, Hashable {
    let name: String
    let heightM: Double?
    let areaM2: Double
    let roomId: String?
}

struct LocationPlanLinks: Decodable, Hashable {
    let preview: String?
    let source: String?
    let dxf: String?
}

struct LocationPlanRow: Decodable, Hashable, Identifiable {
    let id: String
    let name: String
    let sourceName: String
    let parts: [LocationPlanPart]
    let partitions: [String: [String]]
    let sizeM: [Double]?
    let warnings: [String]
    let links: LocationPlanLinks

    /// Opis jednym wierszem jak `locationPlanSummary` w CRM.
    var summary: String {
        let size = sizeM.flatMap { $0.count == 2 ? "\(Self.metres($0[0])) × \(Self.metres($0[1])) m" : nil }
        let partsText = parts.isEmpty ? "bez części sal" : "części sal: " + parts.map(\.name).joined(separator: ", ")
        return [size, partsText].compactMap { $0 }.joined(separator: " · ")
    }
    static func metres(_ value: Double) -> String { String(format: "%.2f", value).replacingOccurrences(of: ".", with: ",") }
}

@MainActor struct LocationPlansSection: View {
    let locationID: String
    let rooms: [(id: String, name: String)]
    let canManage: Bool
    @EnvironmentObject private var workspace: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var plans: [LocationPlanRow] = []
    @State private var loading = true
    @State private var unavailable = false
    @State private var importing = false
    @State private var dropping = false
    @State private var removing: LocationPlanRow?
    @State private var renaming: LocationPlanRow?
    @State private var newName = ""
    @State private var scaleFile: URL?
    @State private var scaleText = "100"

    static let extensions = ["dxf", "dwg", "pdf"]
    static let maxMB = 100

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 8) {
                Text("Rzut sali do wizualizacji — jeden plik na obiekt (np. sale łączone na jednym rysunku). DXF, DWG albo PDF z programu CAD (nie skan), do \(Self.maxMB) MB; PDF bez opisanych wymiarów — podasz skalę rysunku. Części sal na warstwie CZESCI_SAL (obrys i nazwa jak sala w CRM) pozwalają łączyć sale w wizualizacji.")
                .font(.callout).foregroundStyle(.secondary)
                Spacer()
                if canManage && !unavailable {
                    Button { importing = true } label: { Label("Wgraj rzut…", systemImage: "square.and.arrow.up") }
                        .buttonStyle(.borderedProminent).controlSize(.small)
                }
            }
            if loading {
                ProgressView().controlSize(.small).frame(maxWidth: .infinity)
            } else if unavailable {
                Text("Rzuty obiektu nie są jeszcze włączone w bazie (migracja 20261212180000).").foregroundStyle(.secondary)
            } else if plans.isEmpty {
                Text(canManage ? "Przeciągnij tu rzut (DXF, DWG, PDF) albo wybierz „Wgraj rzut…”." : "Brak rzutów obiektu.")
                    .foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.vertical, 20)
            } else {
                ForEach(plans) { plan in row(plan) }
            }
        }
        .overlay {
            if dropping && canManage {
                RoundedRectangle(cornerRadius: 12).fill(theme.accent.opacity(0.14))
                    .overlay { Label("Upuść rzut", systemImage: "square.and.arrow.down").font(.title3).foregroundStyle(theme.accent) }
            }
        }
        .dropDestination(for: URL.self) { urls, _ in
            guard canManage, let url = urls.first(where: \.isFileURL) else { return false }
            Task { await upload(url) }
            return true
        } isTargeted: { dropping = $0 }
        .fileImporter(isPresented: $importing, allowedContentTypes: Self.extensions.compactMap { UTType(filenameExtension: $0) }) { result in
            if case .success(let url) = result { Task { await upload(url) } }
        }
        .confirmationDialog("Usuń rzut", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Usuń rzut", role: .destructive) {
                guard let plan = removing else { return }
                Task { await post(["op": "delete", "id": plan.id], pending: "Usuwanie rzutu…", success: "Rzut usunięty") }
            }
            Button("Anuluj", role: .cancel) {}
        } message: { Text("Rzut „\(removing?.name ?? "")” zostanie usunięty razem z plikami.") }
        .alert("Skala rysunku", isPresented: Binding(get: { scaleFile != nil }, set: { if !$0 { scaleFile = nil } })) {
            TextField("1:", text: $scaleText)
            Button("Wczytaj ze skalą") {
                guard let url = scaleFile else { return }
                guard let scale = Self.scale(scaleText) else {
                    workspace.error = "Podaj skalę rysunku od 5 do 5000 (np. 100 dla 1:100)."
                    return
                }
                Task { await upload(url, scale: scale) }
            }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("W „\(scaleFile?.lastPathComponent ?? "")” nie ma opisanych wymiarów, więc wizualizator nie zna skali rysunku. Wpisz skalę z tabelki rysunku (np. 100 dla 1:100) albo wgraj rzut w DXF.")
        }
        .alert("Nazwa rzutu", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Nazwa", text: $newName)
            Button("Zapisz") {
                guard let plan = renaming else { return }
                let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
                if !name.isEmpty && name != plan.name {
                    Task { await post(["op": "rename", "id": plan.id, "name": name], pending: "Zapisywanie…", success: "Nazwa rzutu zmieniona") }
                }
            }
            Button("Anuluj", role: .cancel) {}
        }
        .task(id: locationID) { await load() }
    }

    private func roomName(_ id: String?) -> String? { rooms.first { $0.id == id }?.name }

    /// Skala z pola — liczba N albo „1:N”, od 5 do 5000 (jak `locationPlanScale` w CRM).
    static func scale(_ text: String) -> Double? {
        var value = text.filter { !$0.isWhitespace }.replacingOccurrences(of: ",", with: ".")
        if value.hasPrefix("1:") { value.removeFirst(2) }
        guard let number = Double(value), number.isFinite, (5...5000).contains(number) else { return nil }
        return number
    }

    /// PDF bez opisanych wymiarów — serwer prosi o skalę rysunku.
    private struct ScaleNeeded: Error {}

    private func row(_ plan: LocationPlanRow) -> some View {
        HStack(alignment: .top, spacing: 16) {
            ZStack {
                RoundedRectangle(cornerRadius: 8).fill(Color(red: 0.984, green: 0.984, blue: 0.973))
                if let address = plan.links.preview, let url = URL(string: address) {
                    AsyncImage(url: url) { phase in
                        if let image = phase.image { image.resizable().scaledToFit() } else { ProgressView().controlSize(.small) }
                    }
                }
            }
            .frame(width: 420, height: 260)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 8) {
                Text(plan.name).font(.title3.weight(.light))
                Text(plan.summary).font(.callout).foregroundStyle(.secondary)
                Text("Plik: \(plan.sourceName)").font(.caption).foregroundStyle(.secondary)
                ForEach(plan.parts, id: \.name) { part in
                    HStack {
                        Text(part.name)
                        Spacer()
                        let height = part.heightM.map { ", wys. \(String(format: "%g", $0).replacingOccurrences(of: ".", with: ",")) m" } ?? ""
                        Text("\(Int(part.areaM2.rounded())) m²\(height) · " + (roomName(part.roomId).map { "sala „\($0)”" } ?? "brak sali o tej nazwie"))
                            .foregroundStyle(part.roomId == nil ? Color.orange : Color.secondary)
                    }
                    .font(.callout)
                }
                if !plan.partitions.isEmpty {
                    Text("Ściany przesuwne: " + plan.partitions.values.map { $0.joined(separator: " | ") }.sorted().joined(separator: ", ")
                         + " — sale można łączyć w wizualizacji.").font(.caption).foregroundStyle(.secondary)
                }
                ForEach(plan.warnings, id: \.self) { Label($0, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange) }
                HStack(spacing: 8) {
                    if let source = plan.links.source.flatMap(URL.init(string:)) {
                        Button { NSWorkspace.shared.open(source) } label: { Label("Plik", systemImage: "arrow.down.circle") }.controlSize(.small)
                    }
                    if let dxf = plan.links.dxf.flatMap(URL.init(string:)) {
                        Button { NSWorkspace.shared.open(dxf) } label: { Label("DXF (metry)", systemImage: "arrow.down.circle") }.controlSize(.small)
                    }
                    if canManage {
                        Button { newName = plan.name; renaming = plan } label: { Label("Nazwa", systemImage: "pencil") }.controlSize(.small)
                        Button(role: .destructive) { removing = plan } label: { Label("Usuń", systemImage: "trash") }.controlSize(.small)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 6)
    }

    // MARK: Serwer

    private struct ListReply: Decodable {
        let plans: [LocationPlanRow]
        let unavailable: Bool?
    }

    private func request(_ query: [URLQueryItem]) async throws -> URLRequest {
        guard let backend = workspace.eventAPI(), let base = workspace.connection.crm,
              var components = URLComponents(string: base.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/bridge/native/v1/location-plans")
        else { throw AppError.configuration }
        components.queryItems = query.isEmpty ? nil : query
        guard let url = components.url else { throw AppError.configuration }
        var request = URLRequest(url: url)
        request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
        request.setValue("Bearer \(try await backend.token())", forHTTPHeaderField: "Authorization")
        return request
    }

    private func check(_ data: Data, _ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse else { throw AppError.invalidResponse }
        if http.statusCode == 401 { throw AppError.unauthorized }
        guard (200..<300).contains(http.statusCode) else {
            let object = (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
            if case .bool(true) = object["needsScale"] { throw ScaleNeeded() }
            throw NativeFailure(status: http.statusCode, message: object["error"]?.text.nonEmpty ?? "Nie udało się wykonać operacji.", fieldErrors: [:])
        }
    }

    private func failureText(_ error: Error, _ fallback: String) -> String {
        if let failure = error as? NativeFailure { return failure.message }
        if error is URLError { return "Brak połączenia z serwerem CRM. Spróbuj ponownie." }
        return fallback
    }

    private func load() async {
        do {
            let request = try await request([URLQueryItem(name: "locationId", value: locationID)])
            let (data, response) = try await URLSession.shared.data(for: request)
            try check(data, response)
            let reply = try JSONDecoder().decode(ListReply.self, from: data)
            plans = reply.plans
            unavailable = reply.unavailable ?? false
        } catch {
            workspace.error = failureText(error, "Nie udało się pobrać rzutów.")
        }
        loading = false
    }

    private func upload(_ url: URL, scale: Double? = nil) async {
        guard Self.extensions.contains(url.pathExtension.lowercased()) else {
            workspace.error = "Nieobsługiwany plik \(url.lastPathComponent) — rzut w DXF, DWG albo PDF."
            return
        }
        await workspace.withPending("Wczytywanie rzutu…") {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size <= Self.maxMB * 1024 * 1024 else {
                    workspace.error = "\(url.lastPathComponent) przekracza \(Self.maxMB) MB."
                    return
                }
                var query = [URLQueryItem(name: "op", value: "upload"), URLQueryItem(name: "locationId", value: locationID)]
                if let scale { query.append(URLQueryItem(name: "skala", value: String(format: "%g", scale))) }
                var request = try await request(query)
                let ascii = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
                request.httpMethod = "POST"
                request.timeoutInterval = 600
                request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
                request.setValue(url.lastPathComponent.addingPercentEncoding(withAllowedCharacters: ascii) ?? "rzut", forHTTPHeaderField: "X-Filename")
                let (data, response) = try await URLSession.shared.upload(for: request, fromFile: url)
                try check(data, response)
                struct Reply: Decodable { let plan: LocationPlanRow?; let plans: [LocationPlanRow] }
                let reply = try JSONDecoder().decode(Reply.self, from: data)
                plans = reply.plans
                let unmatched = reply.plan?.parts.filter { $0.roomId == nil }.map(\.name) ?? []
                if unmatched.isEmpty {
                    workspace.succeed("Rzut obiektu zapisany")
                } else {
                    workspace.snack = Snack(kind: .info, text: "Rzut zapisany. Części bez sali o tej nazwie: \(unmatched.joined(separator: ", ")).")
                }
            } catch is ScaleNeeded {
                scaleText = "100"
                scaleFile = url
            } catch {
                workspace.error = failureText(error, "Nie udało się przesłać rzutu.")
            }
        }
    }

    private func post(_ body: [String: String], pending: String, success: String) async {
        await workspace.withPending(pending) {
            do {
                var request = try await request([])
                request.httpMethod = "POST"
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.httpBody = try JSONEncoder().encode(body)
                let (data, response) = try await URLSession.shared.data(for: request)
                try check(data, response)
                workspace.succeed(success)
            } catch {
                workspace.error = failureText(error, "Nie udało się zapisać zmian.")
            }
        }
        await load()
    }
}
