import QuickLook
import SwiftUI
import UniformTypeIdentifiers

// Karta sprzętu → „Wizualizacja” → „Model 3D” — jak `VisualModelSection` w CRM. Model od producenta (GLB, OBJ, STL, ZIP
// z teksturami…, do 250 MB) zamienia wizualizator na serwerze (cad-service): dopasowany do wymiarów z karty, zapisany jako GLB,
// USDZ i podgląd PNG w magazynie `equipment-models`. Wgranie (`op=visualModel`, plik prosto z dysku), obrót o 180°
// (`op=visualModelRotate`) i usunięcie (`op=visualModelDelete`) z uprawnieniem do magazynu; podgląd 3D — USDZ w Quick Look.

/// Adresy plików modelu z serwera (ważne godzinę) — `op=visualModelLinks`.
struct EquipmentVisualModelLinks: Hashable {
    var preview: URL?
    var glb: URL?
    var usdz: URL?
}

enum VisualModelLabels {
    /// Rozszerzenia jak `VISUAL_MODEL_EXTENSIONS` w `visualProfile.ts`.
    /// Pliki modeli i zdjęcie przodu (bryła z wymiarów karty ze zdjęciem na przedniej ścianie) — jak `VISUAL_MODEL_EXTENSIONS` w CRM.
    static let extensions = ["glb", "gltf", "obj", "stl", "ply", "3mf", "off", "3dxml", "zip", "jpg", "jpeg", "png", "webp"]
    static let maxMB = 250
    static let hint = "GLB / glTF, OBJ (z teksturami — spakowany w ZIP), STL, PLY, 3MF. Z SketchUp, Revit, Archicad, 3ds Max czy Rhino wyeksportuj model do glTF albo OBJ. Bez modelu od producenta: zdjęcie przodu (JPG, PNG) — bryła z wymiarów karty ze zdjęciem na przedniej ścianie."
    static let units: [(value: String, label: String)] = [("m", "metry"), ("cm", "centymetry"), ("mm", "milimetry"), ("in", "cale"), ("ft", "stopy")]

    static func size(_ s: EquipmentVisualModelSize) -> String {
        [s.w, s.d, s.h].map { String(format: "%.2f", $0).replacingOccurrences(of: ".", with: ",") }.joined(separator: " × ") + " m"
    }
    static func unit(_ value: String) -> String { units.first { $0.value == value }?.label ?? value }
    static func decimal(_ value: Double) -> String { String(format: "%g", value).replacingOccurrences(of: ".", with: ",") }
    static func triangles(_ value: Int) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.groupingSeparator = " "
        return formatter.string(from: NSNumber(value: value)) ?? String(value)
    }

    /// Wiersze opisu jak `visualModelFacts` w `visualProfile.ts`.
    static func facts(_ m: EquipmentVisualModel) -> [(label: String, value: String)] {
        let r = m.report
        var rows: [(String, String)] = [("Plik", m.sourceName.isEmpty ? "—" : m.sourceName)]
        if let size = r.size { rows.append(("Wymiary modelu", Self.size(size))) }
        if let card = r.cardSize {
            let diff = r.differencePct.map { " (różnica \(decimal($0))%)" } ?? ""
            rows.append(("Wymiary z karty", Self.size(card) + diff))
        }
        let file = [r.unit.isEmpty ? "" : unit(r.unit), r.upAxis.isEmpty ? "" : "oś \(r.upAxis) w górę",
                    r.rotationDeg == 0 ? "" : "obrót \(decimal(r.rotationDeg))°"].filter { !$0.isEmpty }.joined(separator: ", ")
        if r.format == "zdjecie" { rows.append(("Bryła", "wymiary z karty, zdjęcie na przedniej ścianie")) }
        else if !file.isEmpty { rows.append(("Plik od producenta", file)) }
        rows.append(("Siatka", "\(triangles(r.triangles)) trójkątów" + (r.textures > 0 ? ", tekstury: \(r.textures)" : "")))
        return rows
    }
}

extension WarehouseStore {
    /// Model 3D (`op=visualModel`): plik w treści żądania, bez formularza, wysyłany prosto z dysku — serwer CRM przekazuje go
    /// wizualizatorowi strumieniem. Poprawki dopasowania (`unit`, `up`) w adresie.
    func uploadVisualModel(_ file: URL, equipmentID: String, unit: String, up: String) async throws -> [String: JSONValue] {
        guard let workspace, let backend = workspace.eventAPI(), let base = workspace.connection.crm,
              var components = URLComponents(string: base.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + "/bridge/native/v1/warehouse")
        else { throw AppError.configuration }
        var query = [URLQueryItem(name: "op", value: "visualModel"), URLQueryItem(name: "id", value: equipmentID)]
        if !unit.isEmpty { query.append(URLQueryItem(name: "unit", value: unit)) }
        if !up.isEmpty { query.append(URLQueryItem(name: "up", value: up)) }
        components.queryItems = query
        guard let url = components.url else { throw AppError.configuration }
        let ascii = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 900
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        request.setValue(file.lastPathComponent.addingPercentEncoding(withAllowedCharacters: ascii) ?? "model", forHTTPHeaderField: "X-Filename")
        request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
        request.setValue("Bearer \(try await backend.token())", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.upload(for: request, fromFile: file)
        guard let http = response as? HTTPURLResponse else { throw AppError.invalidResponse }
        if http.statusCode == 401 { throw AppError.unauthorized }
        let object = (try? JSONDecoder().decode([String: JSONValue].self, from: data)) ?? [:]
        guard (200..<300).contains(http.statusCode) else {
            throw NativeFailure(status: http.statusCode, message: object["error"]?.text.nonEmpty ?? "Nie udało się przesłać modelu.", fieldErrors: [:])
        }
        return object
    }
}

@MainActor struct EquipmentVisualModelSection: View {
    @ObservedObject var store: WarehouseStore
    let detail: EquipmentDetail
    let canEdit: Bool
    @Environment(\.crmTheme) private var theme
    @State private var links: EquipmentVisualModelLinks?
    @State private var importing = false
    @State private var removing = false
    @State private var dropping = false
    @State private var unit = ""
    @State private var upAxis = ""
    @State private var quickLook: URL?

    private var allowedTypes: [UTType] {
        VisualModelLabels.extensions.compactMap { UTType(filenameExtension: $0) } + [.zip]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Divider()
            HStack(spacing: 8) {
                Text("MODEL 3D").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                Spacer()
                actions
            }
            if let model = detail.visualModel {
                modelView(model)
            } else {
                empty
            }
            if canEdit { options }
        }
        .overlay {
            if dropping && canEdit {
                RoundedRectangle(cornerRadius: 12).fill(theme.accent.opacity(0.14))
                    .overlay { Label("Upuść model 3D", systemImage: "square.and.arrow.down").font(.title3).foregroundStyle(theme.accent) }
            }
        }
        .dropDestination(for: URL.self) { urls, _ in
            guard canEdit, let url = urls.first(where: \.isFileURL) else { return false }
            Task { await upload(url) }
            return true
        } isTargeted: { dropping = $0 }
        .fileImporter(isPresented: $importing, allowedContentTypes: allowedTypes) { result in
            if case .success(let url) = result { Task { await upload(url) } }
        }
        .confirmationDialog("Usuń model 3D", isPresented: $removing, titleVisibility: .visible) {
            Button("Usuń model", role: .destructive) { Task { await remove() } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("Pliki modelu zostaną usunięte z karty sprzętu.")
        }
        .quickLookPreview($quickLook)
        .task(id: detail.visualModel?.glbPath) { await loadLinks() }
    }

    // MARK: Przyciski

    @ViewBuilder private var actions: some View {
        HStack(spacing: 8) {
            if detail.visualModel != nil {
                Button { Task { await preview3D() } } label: { Label("Podgląd 3D", systemImage: "rotate.3d") }
                    .controlSize(.small).disabled(links?.usdz == nil)
                Menu {
                    if let glb = links?.glb { Button("GLB (przeglądarka, Capture)") { Task { await download(glb, ext: "glb") } } }
                    if let usdz = links?.usdz { Button("USDZ (Apple)") { Task { await download(usdz, ext: "usdz") } } }
                } label: { Label("Pobierz", systemImage: "arrow.down.circle") }
                    .menuStyle(.borderlessButton).fixedSize().controlSize(.small).disabled(links == nil)
                if canEdit {
                    Button { Task { await rotate() } } label: { Label("Obróć o 180°", systemImage: "arrow.triangle.2.circlepath") }
                        .controlSize(.small)
                    Button(role: .destructive) { removing = true } label: { Label("Usuń", systemImage: "trash") }.controlSize(.small)
                }
            }
            if canEdit {
                Button { importing = true } label: { Label(detail.visualModel == nil ? "Wgraj model…" : "Wgraj nowy…", systemImage: "square.and.arrow.up") }
                    .buttonStyle(.borderedProminent).controlSize(.small)
            }
        }
    }

    private var options: some View {
        HStack(spacing: 14) {
            Picker("Jednostka pliku", selection: $unit) {
                Text("automatycznie (z wymiarów karty)").tag("")
                ForEach(VisualModelLabels.units, id: \.value) { Text($0.label).tag($0.value) }
            }
            .fixedSize()
            Picker("Oś w górę", selection: $upAxis) {
                Text("automatycznie").tag("")
                ForEach(["X", "Y", "Z"], id: \.self) { Text($0).tag($0) }
            }
            .fixedSize()
        }
        .font(.caption).controlSize(.small)
    }

    // MARK: Widok

    private var empty: some View {
        VStack(spacing: 6) {
            Image(systemName: "cube").font(.largeTitle).foregroundStyle(.tertiary)
            Text(canEdit ? "Przeciągnij tu model 3D od producenta albo wybierz „Wgraj model…”" : "Brak modelu 3D").foregroundStyle(.secondary)
            if canEdit {
                Text("\(VisualModelLabels.hint) Do \(VisualModelLabels.maxMB) MB.").font(.caption).foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity).padding(.vertical, 20)
    }

    private func modelView(_ model: EquipmentVisualModel) -> some View {
        HStack(alignment: .top, spacing: 16) {
            ZStack {
                RoundedRectangle(cornerRadius: 10).fill(Color(red: 0.925, green: 0.933, blue: 0.949))
                if let url = links?.preview {
                    AsyncImage(url: url) { phase in
                        if let image = phase.image { image.resizable().scaledToFit() } else { ProgressView().controlSize(.small) }
                    }
                }
            }
            .frame(width: 240, height: 240)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .onTapGesture { Task { await preview3D() } }
            .help("Podgląd 3D")
            VStack(alignment: .leading, spacing: 10) {
                ForEach(VisualModelLabels.facts(model), id: \.label) { row in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.label).font(.caption).foregroundStyle(.secondary)
                        Text(row.value).textSelection(.enabled)
                    }
                }
                ForEach(model.report.warnings, id: \.self) { warning in
                    Label(warning, systemImage: "exclamationmark.triangle").font(.callout).foregroundStyle(.orange)
                }
                Text("Przód modelu to strona skierowana do widowni — jeśli na podglądzie jest z tyłu, użyj „Obróć o 180°”.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: Czynności

    private func loadLinks() async {
        guard detail.visualModel != nil else { links = nil; return }
        struct Reply: Decodable { let preview: String?; let glb: String?; let usdz: String? }
        do {
            let reply = try await store.post("visualModelLinks", ["id": .string(detail.id)])
            guard let value = reply["links"], let decoded = try? JSONDecoder().decode(Reply.self, from: JSONEncoder().encode(value)) else {
                links = nil
                return
            }
            let address = { (text: String?) in text.flatMap { $0.isEmpty ? nil : URL(string: $0) } }
            links = EquipmentVisualModelLinks(preview: address(decoded.preview), glb: address(decoded.glb), usdz: address(decoded.usdz))
        } catch {
            links = nil
        }
    }

    private func upload(_ url: URL) async {
        let ext = url.pathExtension.lowercased()
        guard VisualModelLabels.extensions.contains(ext) else {
            store.workspace?.error = "Nieobsługiwany plik \(url.lastPathComponent). \(VisualModelLabels.hint)"
            return
        }
        await store.workspace?.withPending("Przesyłanie i zamiana modelu 3D…") {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size <= VisualModelLabels.maxMB * 1024 * 1024 else {
                    store.workspace?.error = "\(url.lastPathComponent) przekracza \(VisualModelLabels.maxMB) MB."
                    return
                }
                let reply = try await store.uploadVisualModel(url, equipmentID: detail.id, unit: unit, up: upAxis)
                let saved = reply["model"].flatMap { try? JSONDecoder().decode(EquipmentVisualModel.self, from: JSONEncoder().encode($0)) }
                await store.loadDetail(detail.id)
                if let first = saved?.report.warnings.first {
                    store.workspace?.snack = Snack(kind: .info, text: "Model zapisany. \(first)")
                } else {
                    store.workspace?.succeed("Model 3D zapisany")
                }
            } catch {
                store.workspace?.error = store.failureText(error, "Nie udało się przesłać modelu.")
            }
        }
    }

    private func rotate() async {
        await store.run("Obracanie modelu 3D…", "visualModelRotate", ["id": .string(detail.id), "data": .object(["degrees": .number(180)])],
                        success: "Model obrócony o 180°", reload: detail.id)
    }

    private func remove() async {
        await store.run("Usuwanie modelu 3D…", "visualModelDelete", ["id": .string(detail.id)], success: "Model 3D usunięty", reload: detail.id)
    }

    /// USDZ do katalogu tymczasowego i podgląd 3D w Quick Look (obracanie, przybliżanie).
    private func preview3D() async {
        guard let remote = links?.usdz else { return }
        await store.workspace?.withPending("Pobieranie modelu…") {
            do {
                let (temporary, response) = try await URLSession.shared.download(from: remote)
                guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else { throw URLError(.badServerResponse) }
                let folder = FileManager.default.temporaryDirectory.appendingPathComponent("Mavinci-modele-3D", isDirectory: true)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let name = ((detail.visualModel?.sourceName ?? detail.name) as NSString).deletingPathExtension
                let target = folder.appendingPathComponent((name.isEmpty ? "model" : name) + ".usdz")
                try? FileManager.default.removeItem(at: target)
                try FileManager.default.moveItem(at: temporary, to: target)
                quickLook = target
            } catch {
                store.workspace?.error = "Nie udało się pobrać modelu."
            }
        }
    }

    /// Pobranie do „Pobrane” (bez nadpisywania) i pokazanie w Finderze.
    private func download(_ remote: URL, ext: String) async {
        await store.workspace?.withPending("Pobieranie…") {
            do {
                let (temporary, response) = try await URLSession.shared.download(from: remote)
                guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else { throw URLError(.badServerResponse) }
                let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
                let base = ((detail.visualModel?.sourceName ?? detail.name) as NSString).deletingPathExtension
                var target = folder.appendingPathComponent("\(base).\(ext)")
                var copy = 1
                while FileManager.default.fileExists(atPath: target.path) {
                    target = folder.appendingPathComponent("\(base) (\(copy)).\(ext)")
                    copy += 1
                }
                try FileManager.default.moveItem(at: temporary, to: target)
                NSWorkspace.shared.activateFileViewerSelecting([target])
                store.workspace?.succeed("Pobrano: \(target.lastPathComponent)")
            } catch {
                store.workspace?.error = "Nie udało się pobrać pliku."
            }
        }
    }
}
