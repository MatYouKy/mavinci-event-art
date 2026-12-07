import SwiftUI
import UniformTypeIdentifiers

// Lokalizacja → „Rzuty i układ sal” (w `LocationPanel` na `LocationDetailView`) — jak `LocationPlansSection` w CRM (u377, od u412
// w trzech częściach):
// * Rzuty sal — rzut każdej sali osobno (DXF, DWG, PDF z dysku — przeciągnięty na salę — albo z materiałów sali) z obrysem
//   sali („Obrys sali”, `PlanDrawingSheet`); sala bez rzutu wchodzi do układu jako prostokąt z wymiarów.
// * Układy sal — sale ustawione obok siebie, ściany przesuwne na stykach (`RoomLayoutSheet`); wizualizator składa z nich
//   rzut obiektu z częściami sal, który wybiera się w wizualizacji.
// * Rzuty obiektu — rzut od hotelu albo architekta; „Podziel na sale” — sale i ściany przesuwne narysowane na rzucie.
// Zmiany: administrator albo „Lokalizacje — zarządzanie”. Serwer: `/bridge/native/v1/location-plans` (lista `GET ?locationId=…`,
// `op=upload` z `roomId`, `material`, `drawing`, `layout`, `rename`, `delete`). PDF bez opisanych wymiarów: serwer odpowiada
// `needsScale`, sekcja pyta o skalę rysunku (1:N) i wgrywa plik ponownie (`skala=N`).

struct LocationPlanPart: Decodable, Hashable {
    let name: String
    let heightM: Double?
    let areaM2: Double
    let roomId: String?
    /// Obrys części w układzie rzutu (starszy serwer — bez).
    let outline: [[Double]]

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        heightM = try c.decodeIfPresent(Double.self, forKey: .heightM)
        areaM2 = (try? c.decode(Double.self, forKey: .areaM2)) ?? 0
        roomId = try c.decodeIfPresent(String.self, forKey: .roomId)
        outline = (try? c.decodeIfPresent([[Double]].self, forKey: .outline)) ?? []
    }

    private enum CodingKeys: String, CodingKey { case name, heightM, areaM2, roomId, outline }

    var ring: PlanRing { outline.filter { $0.count >= 2 }.map { CGPoint(x: $0[0], y: $0[1]) } }
}

/// Przejście z pliku (matryca: „Ściana przesuwna Concordia”) — sala `to`, część pliku, odcinek x1, y1, x2, y2 (u421).
struct LocationPlanPassage: Decodable, Hashable {
    let to: String
    let part: String?
    let segment: [Double]
}

/// Drzwi z podpisem (matryca).
struct LocationPlanDoor: Decodable, Hashable {
    let label: String
    let segment: [Double]
}

struct LocationPlanLinks: Decodable, Hashable {
    let preview: String?
    let source: String?
    let dxf: String?
    /// Linie rzutu dla edytorów (od u412).
    let lines: String?
}

struct LocationPlanRow: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    let sourceName: String
    /// `object`, `room`, `layout` (u412; starszy serwer — `object`).
    let kind: String
    let roomId: String?
    let roomIds: [String]
    let parts: [LocationPlanPart]
    let partitions: [String: [String]]
    let sizeM: [Double]?
    let warnings: [String]
    let links: LocationPlanLinks
    /// Narysowane w CRM: `split` (części, `sliding`) albo `layout` (`rooms`, `sliding`, `gap`).
    let drawing: JSONValue?
    /// Części z pliku (u421) — rzut sali z matrycy kilku sal ma w `parts` tylko swoją salę, a tu wszystkie części pliku.
    let sourceParts: [LocationPlanPart]
    /// Podziały między częściami pliku (warstwa → dwie części) i ich położenie (warstwa → odcinek).
    let filePartitions: [String: [String]]
    let partitionLines: [String: [Double]]
    /// Przejścia do innych sal z pliku; `nil` — rzut bez tych danych (styki w układzie bez ograniczeń).
    let passages: [LocationPlanPassage]?
    let doors: [LocationPlanDoor]

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        sourceName = (try? c.decode(String.self, forKey: .sourceName)) ?? ""
        kind = (try? c.decodeIfPresent(String.self, forKey: .kind)) ?? "object"
        roomId = try? c.decodeIfPresent(String.self, forKey: .roomId)
        roomIds = (try? c.decodeIfPresent([String].self, forKey: .roomIds)) ?? []
        parts = (try? c.decode([LocationPlanPart].self, forKey: .parts)) ?? []
        partitions = (try? c.decode([String: [String]].self, forKey: .partitions)) ?? [:]
        sizeM = try? c.decodeIfPresent([Double].self, forKey: .sizeM)
        warnings = (try? c.decode([String].self, forKey: .warnings)) ?? []
        links = try c.decode(LocationPlanLinks.self, forKey: .links)
        drawing = try? c.decodeIfPresent(JSONValue.self, forKey: .drawing)
        sourceParts = (try? c.decodeIfPresent([LocationPlanPart].self, forKey: .sourceParts)) ?? parts
        filePartitions = (try? c.decodeIfPresent([String: [String]].self, forKey: .filePartitions)) ?? partitions
        partitionLines = (try? c.decodeIfPresent([String: [Double]].self, forKey: .partitionLines)) ?? [:]
        passages = try? c.decodeIfPresent([LocationPlanPassage].self, forKey: .passages)
        doors = (try? c.decodeIfPresent([LocationPlanDoor].self, forKey: .doors)) ?? []
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, sourceName, kind, roomId, roomIds, parts, partitions, sizeM, warnings, links, drawing
        case sourceParts, filePartitions, partitionLines, passages, doors
    }

    /// Opis jednym wierszem jak `locationPlanSummary` w CRM.
    var summary: String {
        let size = sizeM.flatMap { $0.count == 2 ? "\(Self.metres($0[0])) × \(Self.metres($0[1])) m" : nil }
        let partsText = parts.isEmpty ? "bez części sal" : "części sal: " + parts.map(\.name).joined(separator: ", ")
        return [size, partsText].compactMap { $0 }.joined(separator: " · ")
    }
    static func metres(_ value: Double) -> String { String(format: "%.2f", value).replacingOccurrences(of: ".", with: ",") }

    /// Pary z rysunku (`drawing.sliding`).
    var drawingSliding: [[String]] { drawing?.object["sliding"]?.array.map { $0.array.map(\.text) } ?? [] }
}

/// Sala w układzie sal: z którego rzutu bierze obrys, przejścia i drzwi (u421, jak `LayoutRoomSource` w CRM).
struct LayoutRoomSource {
    let plan: LocationPlanRow
    /// Sale z jednego pliku (matryca kilku sal) — wspólny układ rzutu; w układzie sal razem.
    let group: String
    let partName: String
    let outline: PlanRing
    /// Przejścia z obrysu tej części; `nil` — rzut bez tych danych.
    let passages: [PlanPassage]?
    let doors: [PlanDoor]
    /// Rzut wgrany do tej sali (`false` — z rzutu innej sali z tego samego pliku).
    let own: Bool

    private static func distance(_ ring: PlanRing, _ p: CGPoint) -> Double {
        var best = Double.infinity
        for i in ring.indices {
            let a = ring[i], b = ring[(i + 1) % ring.count]
            let dx = Double(b.x - a.x), dy = Double(b.y - a.y)
            let len2 = dx * dx + dy * dy
            let t = len2 > 0 ? max(0, min(1, (Double(p.x - a.x) * dx + Double(p.y - a.y) * dy) / len2)) : 0
            best = min(best, hypot(Double(p.x) - (Double(a.x) + t * dx), Double(p.y) - (Double(a.y) + t * dy)))
        }
        return best
    }

    /// Klucz pliku z częściami (nazwy i obrysy) — ta sama matryca wgrana do kilku sal daje jedną grupę.
    private static func groupKey(_ parts: [LocationPlanPart]) -> String {
        var items: [String] = []
        for part in parts {
            let points: [String] = part.outline.map { (xy: [Double]) -> String in
                xy.map { String(format: "%.3f", $0) }.joined(separator: ",")
            }
            items.append(part.name + ":" + points.joined(separator: ";"))
        }
        return "plik:" + items.joined(separator: "|")
    }

    /// Jak `layoutRoomSource` w CRM: własny rzut sali, a bez niego — rzut innej sali z tego samego pliku z częścią o nazwie tej sali.
    static func find(roomID: String, roomName: String, plans: [LocationPlanRow]) -> LayoutRoomSource? {
        let key = RoomLayoutGeometry.nameKey(roomName)
        let roomPlans = plans.filter { $0.kind == "room" }
        let own = roomPlans.first { $0.roomId == roomID }
        let candidates = own.map { [$0] } ?? roomPlans.filter { plan in plan.sourceParts.contains { RoomLayoutGeometry.nameKey($0.name) == key } }
        for plan in candidates {
            let named = plan.sourceParts.first { RoomLayoutGeometry.nameKey($0.name) == key } ?? plan.parts.first { RoomLayoutGeometry.nameKey($0.name) == key }
            guard let part = named ?? (own != nil ? plan.parts.first : nil), part.ring.count >= 3 else { continue }
            let outline: PlanRing = (own != nil && plan.parts.count == 1 && plan.parts[0].ring.count >= 3) ? plan.parts[0].ring : part.ring
            var passages: [PlanPassage]?
            if let list = plan.passages {
                let partKey = RoomLayoutGeometry.nameKey(part.name)
                var out: [PlanPassage] = list.filter { p in
                    guard p.segment.count == 4 else { return false }
                    if let owner = p.part, !owner.isEmpty { return RoomLayoutGeometry.nameKey(owner) == partKey }
                    let mid = CGPoint(x: (p.segment[0] + p.segment[2]) / 2, y: (p.segment[1] + p.segment[3]) / 2)
                    return distance(outline, mid) <= 0.3
                }.map { PlanPassage(to: $0.to, segment: $0.segment) }
                for (layer, pair) in plan.filePartitions.sorted(by: { $0.key < $1.key }) where pair.count == 2 {
                    guard let segment = plan.partitionLines[layer], segment.count == 4,
                          let index = pair.firstIndex(where: { RoomLayoutGeometry.nameKey($0) == partKey }) else { continue }
                    out.append(PlanPassage(to: pair[1 - index], segment: segment))
                }
                passages = out
            }
            let group: String = plan.sourceParts.count > 1 ? groupKey(plan.sourceParts) : plan.id
            let doors = plan.doors.filter { $0.segment.count == 4 }.map { PlanDoor(label: $0.label, segment: $0.segment) }
            return LayoutRoomSource(plan: plan, group: group, partName: part.name, outline: outline, passages: passages, doors: doors, own: plan.id == own?.id)
        }
        return nil
    }
}

/// Rozszerzenia rzutów (DXF, DWG, PDF).
private let planFileExtensions = ["dxf", "dwg", "pdf"]

/// Plik rzutu z materiałów sali.
private struct PlanAsset: Hashable {
    let path: String
    let name: String
}

/// Sala lokalizacji dla sekcji rzutów: wymiary i pliki rzutów z materiałów sali.
private struct PlanRoom: Identifiable {
    let id: String
    let name: String
    let lengthM: Double?
    let widthM: Double?
    let assets: [PlanAsset]

    init(_ room: CrmLocationRoom) {
        id = room.id
        name = room.name
        func positive(_ key: String) -> Double? {
            guard case .number(let value)? = room.technical[key], value.isFinite, value > 0 else { return nil }
            return value
        }
        lengthM = positive("length_m")
        widthM = positive("width_m")
        assets = (room.technical["assets"]?.array ?? []).compactMap { asset -> PlanAsset? in
            let o = asset.object
            let path = o["path"]?.text ?? ""
            guard o["kind"]?.text == "plan", planFileExtensions.contains((path as NSString).pathExtension.lowercased()) else { return nil }
            return PlanAsset(path: path, name: o["name"]?.text.nonEmpty ?? (path as NSString).lastPathComponent)
        }
    }
}

private struct DrawingTarget: Identifiable {
    let id = UUID()
    let plan: LocationPlanRow
    let roomName: String?
}

private struct LayoutTarget: Identifiable {
    let id = UUID()
    let layout: LocationPlanRow?
}

@MainActor struct LocationPlansSection: View {
    let locationID: String
    let rooms: [CrmLocationRoom]
    let canManage: Bool
    @EnvironmentObject private var workspace: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var plans: [LocationPlanRow] = []
    @State private var loading = true
    @State private var unavailable = false
    @State private var importing = false
    @State private var importRoom: String?
    @State private var dropping: String?
    @State private var removing: LocationPlanRow?
    @State private var renaming: LocationPlanRow?
    @State private var newName = ""
    @State private var scaleAsk: ScaleAsk?
    @State private var scaleText = "100"
    @State private var drawingTarget: DrawingTarget?
    @State private var layoutTarget: LayoutTarget?

    /// PDF bez opisanych wymiarów: plik z dysku (sala albo obiekt) albo plik z materiałów sali.
    private enum ScaleAsk {
        case file(URL, roomID: String?)
        case material(roomID: String, path: String, name: String)
        var name: String {
            switch self {
            case .file(let url, _): return url.lastPathComponent
            case .material(_, _, let name): return name
            }
        }
    }

    static let extensions = planFileExtensions
    static let maxMB = 100

    private var planRooms: [PlanRoom] { rooms.map(PlanRoom.init) }
    private var roomPlans: [String: LocationPlanRow] {
        Dictionary(plans.filter { $0.kind == "room" && $0.roomId != nil }.map { ($0.roomId!, $0) }, uniquingKeysWith: { first, _ in first })
    }
    private var layouts: [LocationPlanRow] { plans.filter { $0.kind == "layout" } }
    private var objects: [LocationPlanRow] { plans.filter { $0.kind != "room" && $0.kind != "layout" } }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Rzuty do wizualizacji: każda sala osobno, układ sal, które łączą się w większą (ściany przesuwne), albo rzut całego obiektu podzielony na sale. DXF, DWG albo PDF z programu CAD (nie skan), do \(Self.maxMB) MB; PDF bez opisanych wymiarów — podasz skalę rysunku.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if loading {
                ProgressView().controlSize(.small).frame(maxWidth: .infinity)
            } else if unavailable {
                Text("Rzuty obiektu nie są jeszcze włączone w bazie (migracja 20261212180000).").foregroundStyle(.secondary)
            } else {
                roomsSection
                layoutsSection
                objectsSection
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: Self.extensions.compactMap { UTType(filenameExtension: $0) }) { result in
            if case .success(let url) = result { Task { await upload(url, roomID: importRoom) } }
        }
        .confirmationDialog("Usuń", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Usuń", role: .destructive) {
                guard let plan = removing else { return }
                Task { await post(["op": .string("delete"), "id": .string(plan.id)], pending: "Usuwanie…", success: plan.kind == "layout" ? "Układ sal usunięty" : "Rzut usunięty") }
            }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("\(removing.map(Self.what) ?? "Rzut") zostanie usunięty razem z plikami.")
        }
        .alert("Skala rysunku", isPresented: Binding(get: { scaleAsk != nil }, set: { if !$0 { scaleAsk = nil } })) {
            TextField("1:", text: $scaleText)
            Button("Wczytaj ze skalą") {
                guard let ask = scaleAsk else { return }
                guard let scale = Self.scale(scaleText) else {
                    workspace.error = "Podaj skalę rysunku od 5 do 5000 (np. 100 dla 1:100)."
                    return
                }
                Task {
                    switch ask {
                    case .file(let url, let room): await upload(url, roomID: room, scale: scale)
                    case .material(let room, let path, let name): await fromMaterial(room, path: path, name: name, scale: scale)
                    }
                }
            }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("W „\(scaleAsk?.name ?? "")” nie ma opisanych wymiarów, więc wizualizator nie zna skali rysunku. Wpisz skalę z tabelki rysunku (np. 100 dla 1:100) albo wgraj rzut w DXF.")
        }
        .alert("Nazwa", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Nazwa", text: $newName)
            Button("Zapisz") {
                guard let plan = renaming else { return }
                let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
                if !name.isEmpty && name != plan.name {
                    Task { await post(["op": .string("rename"), "id": .string(plan.id), "name": .string(name)], pending: "Zapisywanie…", success: "Nazwa zmieniona") }
                }
            }
            Button("Anuluj", role: .cancel) {}
        }
        .sheet(item: $drawingTarget) { target in
            PlanDrawingSheet(
                model: PlanDrawingModel(
                    parts: Self.drawingParts(target.plan), sliding: target.plan.drawing == nil ? Array(target.plan.partitions.values) : target.plan.drawingSliding,
                    rooms: planRooms.map { PlanDrawingRoom(name: $0.name, lengthM: $0.lengthM, widthM: $0.widthM) },
                    roomName: target.roomName, linesURL: target.plan.links.lines),
                title: target.roomName.map { "Obrys sali — \($0)" } ?? "Podziel na sale — \(target.plan.name)"
            ) { drawing in
                await saveEditor(["op": .string("drawing"), "id": .string(target.plan.id), "drawing": drawing],
                                 pending: target.roomName == nil ? "Zapisywanie podziału rzutu…" : "Zapisywanie obrysu sali…",
                                 success: target.roomName == nil ? "Podział rzutu zapisany" : "Obrys sali zapisany")
            }
            .environmentObject(workspace).environment(\.crmTheme, theme).tint(theme.accent)
        }
        .sheet(item: $layoutTarget) { target in
            RoomLayoutSheet(model: layoutModel(target.layout)) { name, drawing in
                var message: [String: JSONValue] = ["op": .string("layout"), "locationId": .string(locationID), "name": .string(name), "drawing": drawing]
                if let layout = target.layout { message["id"] = .string(layout.id) }
                return await saveEditor(message, pending: "Zapisywanie układu sal…", success: "Układ sal zapisany")
            }
            .environmentObject(workspace).environment(\.crmTheme, theme).tint(theme.accent)
        }
        .task(id: locationID) { await load() }
    }

    private static func what(_ plan: LocationPlanRow) -> String {
        switch plan.kind {
        case "room": return "Rzut sali „\(plan.name)”"
        case "layout": return "Układ sal „\(plan.name)”"
        default: return "Rzut „\(plan.name)”"
        }
    }

    /// Sale do edytora: z rysunku w CRM, inaczej z rzutu (części z pliku).
    private static func drawingParts(_ plan: LocationPlanRow) -> [PlanSplitPart] {
        if let raw = plan.drawing?.object, raw["format"]?.text == "split" {
            return (raw["parts"]?.array ?? []).compactMap { part in
                let o = part.object
                let ring = (o["outline"]?.array ?? []).compactMap { p -> CGPoint? in
                    let xy = p.array
                    guard xy.count == 2 else { return nil }
                    return CGPoint(x: xy[0].number, y: xy[1].number)
                }
                return ring.count >= 3 ? PlanSplitPart(name: o["name"]?.text ?? "", outline: ring) : nil
            }
        }
        return plan.parts.filter { $0.ring.count >= 3 }.map { PlanSplitPart(name: $0.name, outline: $0.ring) }
    }

    private func layoutModel(_ layout: LocationPlanRow?) -> RoomLayoutModel {
        // Rzut sali w układzie: własny albo z pliku innej sali (matryca kilku sal) — `LayoutRoomSource`, jak w CRM i na serwerze.
        let rooms: [RoomLayoutRoom] = planRooms.map { room in
            if let source = LayoutRoomSource.find(roomID: room.id, roomName: room.name, plans: plans) {
                let from: String? = source.own ? nil : planRooms.first(where: { $0.id == source.plan.roomId })?.name
                return RoomLayoutRoom(id: room.id, name: room.name, outline: source.outline, linesURL: source.plan.links.lines, hasPlan: true,
                                      group: source.group, passages: source.passages, doors: source.doors, own: source.own, from: from)
            }
            let outline = room.lengthM.flatMap { l in room.widthM.map { w in RoomLayoutGeometry.rect(0, 0, l, w) } }
            return RoomLayoutRoom(id: room.id, name: room.name, outline: outline, linesURL: nil, hasPlan: false,
                                  group: room.id, passages: nil, doors: [], own: true, from: nil)
        }
        let raw = layout?.drawing?.object ?? [:]
        let placed = (raw["rooms"]?.array ?? []).compactMap { item -> PlanLayoutRoom? in
            let o = item.object
            guard let id = o["roomId"]?.text, !id.isEmpty else { return nil }
            return PlanLayoutRoom(roomId: id, x: o["x"]?.number ?? 0, y: o["y"]?.number ?? 0, rotation: o["rotation"]?.number ?? 0)
        }
        return RoomLayoutModel(rooms: rooms, layoutID: layout?.id, name: layout?.name ?? "", placed: placed,
                               sliding: layout?.drawingSliding ?? [], gap: raw["gap"]?.number ?? 0)
    }

    // MARK: Części sekcji

    private var roomsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Rzuty sal").font(.headline).foregroundStyle(theme.accent)
            Text("Przeciągnij rzut na salę (DXF, DWG, PDF) albo wybierz plik z materiałów sali. Rzut sali ma obrys sali — popraw go w „Obrys sali”. Sala bez rzutu wchodzi do układu jako prostokąt z długości i szerokości.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if planRooms.isEmpty {
                Text("Dodaj sale w „Sale i przestrzenie zewnętrzne”.").foregroundStyle(.secondary)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 360), spacing: 10, alignment: .top)], alignment: .leading, spacing: 10) {
                    ForEach(planRooms) { room in roomCard(room) }
                }
            }
        }
    }

    private func roomCard(_ room: PlanRoom) -> some View {
        let plan = roomPlans[room.id]
        let inLayouts = layouts.filter { $0.roomIds.contains(room.id) }.map(\.name)
        let target = "room:\(room.id)"
        let status: String = {
            if let plan {
                let area = plan.parts.first.map { " · obrys \(Int($0.areaM2.rounded())) m²" } ?? ""
                return "Rzut sali\(area)\(plan.drawing == nil ? "" : " (narysowany w CRM)")"
            }
            if let l = room.lengthM, let w = room.widthM { return "Bez rzutu — z wymiarów \(LocationPlanRow.metres(l)) × \(LocationPlanRow.metres(w)) m" }
            return "Bez rzutu i wymiarów"
        }()
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(room.name)
                    Text(status).font(.caption).foregroundStyle(.secondary)
                    if !inLayouts.isEmpty { Text("W układzie: \(inLayouts.joined(separator: ", "))").font(.caption).foregroundStyle(.tertiary) }
                }
                Spacer()
                if let address = plan?.links.preview, let url = URL(string: address) {
                    AsyncImage(url: url) { phase in
                        if let image = phase.image { image.resizable().scaledToFit() } else { ProgressView().controlSize(.mini) }
                    }
                    .frame(width: 84, height: 56)
                    .background(Color(red: 0.984, green: 0.984, blue: 0.973), in: RoundedRectangle(cornerRadius: 4))
                }
            }
            ForEach(Array((plan?.warnings ?? []).prefix(2)), id: \.self) { Text($0).font(.caption).foregroundStyle(.orange) }
            if canManage {
                HStack(spacing: 6) {
                    Button(plan == nil ? "Wgraj rzut sali…" : "Wymień rzut…", systemImage: "square.and.arrow.up") { importRoom = room.id; importing = true }
                    if !room.assets.isEmpty {
                        Menu("Z materiałów sali") {
                            ForEach(room.assets, id: \.path) { asset in
                                Button(asset.name) { Task { await fromMaterial(room.id, path: asset.path, name: asset.name) } }
                            }
                        }
                        .fixedSize()
                    }
                    if let plan {
                        Button("Obrys sali", systemImage: "ruler") { drawingTarget = DrawingTarget(plan: plan, roomName: room.name) }.disabled(plan.links.lines == nil)
                        if let dxf = plan.links.dxf.flatMap(URL.init(string:)) {
                            Button("DXF", systemImage: "arrow.down.circle") { NSWorkspace.shared.open(dxf) }
                        }
                        Button("Usuń rzut", systemImage: "trash", role: .destructive) { removing = plan }
                    }
                }
                .controlSize(.small)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(dropping == target ? theme.accent.opacity(0.14) : Color.primary.opacity(0.03)))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(dropping == target ? theme.accent : Color.clear))
        .dropDestination(for: URL.self) { urls, _ in
            guard canManage, let url = urls.first(where: \.isFileURL) else { return false }
            Task { await upload(url, roomID: room.id) }
            return true
        } isTargeted: { on in
            if on { dropping = target } else if dropping == target { dropping = nil }
        }
    }

    private var layoutsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Układy sal").font(.headline).foregroundStyle(theme.accent)
                Spacer()
                if canManage && !planRooms.isEmpty {
                    Button("Nowy układ sal", systemImage: "plus") { layoutTarget = LayoutTarget(layout: nil) }.controlSize(.small)
                }
            }
            Text("Sale ustawione obok siebie jak w obiekcie; na stykach sal — ściany przesuwne. W wizualizacji wybiera się układ i sale, które mają być otwarte razem.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if layouts.isEmpty {
                Text("Brak układów sal.").foregroundStyle(.secondary)
            } else {
                ForEach(layouts) { plan in row(plan) }
            }
        }
    }

    private var objectsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Rzuty obiektu").font(.headline).foregroundStyle(theme.accent)
                Spacer()
                if canManage {
                    Button("Wgraj rzut obiektu…", systemImage: "square.and.arrow.up") { importRoom = nil; importing = true }.controlSize(.small)
                }
            }
            Text("Jeden plik na obiekt albo jego część (np. kilka sal na jednym rysunku). „Podziel na sale” — narysuj sale na rzucie i zaznacz ściany przesuwne.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if objects.isEmpty {
                Text(canManage ? "Przeciągnij tu rzut obiektu (DXF, DWG, PDF) albo wybierz „Wgraj rzut obiektu…”." : "Brak rzutów obiektu.")
                    .foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.vertical, 20)
            } else {
                ForEach(objects) { plan in row(plan) }
            }
        }
        .padding(dropping == "object" ? 6 : 0)
        .background(RoundedRectangle(cornerRadius: 12).fill(dropping == "object" ? theme.accent.opacity(0.14) : Color.clear))
        .dropDestination(for: URL.self) { urls, _ in
            guard canManage, let url = urls.first(where: \.isFileURL) else { return false }
            Task { await upload(url, roomID: nil) }
            return true
        } isTargeted: { on in
            if on { dropping = "object" } else if dropping == "object" { dropping = nil }
        }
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
                Text(plan.kind == "layout" ? "Układ \(plan.roomIds.count) sal z CRM" : "Plik: \(plan.sourceName)\(plan.drawing == nil ? "" : " · sale narysowane w CRM")")
                    .font(.caption).foregroundStyle(.secondary)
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
                        Button { NSWorkspace.shared.open(source) } label: { Label("Plik", systemImage: "arrow.down.circle") }
                    }
                    if let dxf = plan.links.dxf.flatMap(URL.init(string:)) {
                        Button { NSWorkspace.shared.open(dxf) } label: { Label("DXF (metry)", systemImage: "arrow.down.circle") }
                    }
                    if canManage && plan.kind == "object" {
                        Button { drawingTarget = DrawingTarget(plan: plan, roomName: nil) } label: { Label("Podziel na sale", systemImage: "pencil.and.outline") }
                            .disabled(plan.links.lines == nil)
                    }
                    if canManage && plan.kind == "layout" {
                        Button { layoutTarget = LayoutTarget(layout: plan) } label: { Label("Edytuj układ", systemImage: "square.grid.3x1.below.line.grid.1x2") }
                    }
                    if canManage {
                        Button { newName = plan.name; renaming = plan } label: { Label("Nazwa", systemImage: "pencil") }
                        Button(role: .destructive) { removing = plan } label: { Label("Usuń", systemImage: "trash") }
                    }
                }
                .controlSize(.small)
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

    private struct ChangeReply: Decodable {
        let plan: LocationPlanRow?
        let plans: [LocationPlanRow]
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

    private func finish(_ reply: ChangeReply, success: String) {
        plans = reply.plans
        let unmatched = reply.plan?.kind == "object" ? (reply.plan?.parts.filter { $0.roomId == nil }.map(\.name) ?? []) : []
        if unmatched.isEmpty {
            workspace.succeed(success)
        } else {
            workspace.snack = Snack(kind: .info, text: "\(success). Sale bez sali o tej nazwie w lokalizacji: \(unmatched.joined(separator: ", ")).")
        }
    }

    private func upload(_ url: URL, roomID: String?, scale: Double? = nil) async {
        guard Self.extensions.contains(url.pathExtension.lowercased()) else {
            workspace.error = "Nieobsługiwany plik \(url.lastPathComponent) — rzut w DXF, DWG albo PDF."
            return
        }
        await workspace.withPending(roomID == nil ? "Wczytywanie rzutu obiektu…" : "Wczytywanie rzutu sali…") {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            do {
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size <= Self.maxMB * 1024 * 1024 else {
                    workspace.error = "\(url.lastPathComponent) przekracza \(Self.maxMB) MB."
                    return
                }
                var query = [URLQueryItem(name: "op", value: "upload"), URLQueryItem(name: "locationId", value: locationID)]
                if let roomID { query.append(URLQueryItem(name: "roomId", value: roomID)) }
                if let scale { query.append(URLQueryItem(name: "skala", value: String(format: "%g", scale))) }
                var request = try await request(query)
                let ascii = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
                request.httpMethod = "POST"
                request.timeoutInterval = 600
                request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
                request.setValue(url.lastPathComponent.addingPercentEncoding(withAllowedCharacters: ascii) ?? "rzut", forHTTPHeaderField: "X-Filename")
                let (data, response) = try await URLSession.shared.upload(for: request, fromFile: url)
                try check(data, response)
                finish(try JSONDecoder().decode(ChangeReply.self, from: data), success: roomID == nil ? "Rzut obiektu zapisany" : "Rzut sali zapisany")
            } catch is ScaleNeeded {
                scaleText = "100"
                scaleAsk = .file(url, roomID: roomID)
            } catch {
                workspace.error = failureText(error, "Nie udało się przesłać rzutu.")
            }
        }
    }

    private func fromMaterial(_ roomID: String, path: String, name: String, scale: Double? = nil) async {
        var body: [String: JSONValue] = ["op": .string("material"), "locationId": .string(locationID), "roomId": .string(roomID), "path": .string(path)]
        if let scale { body["skala"] = .number(scale) }
        await workspace.withPending("Wczytywanie rzutu sali z materiałów…") {
            do {
                let data = try await send(body, timeout: 600)
                finish(try JSONDecoder().decode(ChangeReply.self, from: data), success: "Rzut sali zapisany")
            } catch is ScaleNeeded {
                scaleText = "100"
                scaleAsk = .material(roomID: roomID, path: path, name: name)
            } catch {
                workspace.error = failureText(error, "Nie udało się wczytać rzutu z materiałów.")
            }
        }
    }

    private func send(_ body: [String: JSONValue], timeout: TimeInterval = 60) async throws -> Data {
        var request = try await request([])
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await URLSession.shared.data(for: request)
        try check(data, response)
        return data
    }

    /// Zapis z edytora (podział, obrys, układ): wizualizator składa rzut; `true` — zapisane (okno edytora się zamyka).
    private func saveEditor(_ body: [String: JSONValue], pending: String, success: String) async -> Bool {
        await workspace.withPending(pending) {
            do {
                let data = try await send(body, timeout: 600)
                finish(try JSONDecoder().decode(ChangeReply.self, from: data), success: success)
                return true
            } catch {
                workspace.error = failureText(error, "Nie udało się zapisać rzutu.")
                return false
            }
        }
    }

    private func post(_ body: [String: JSONValue], pending: String, success: String) async {
        await workspace.withPending(pending) {
            do {
                _ = try await send(body)
                workspace.succeed(success)
            } catch {
                workspace.error = failureText(error, "Nie udało się zapisać zmian.")
            }
        }
        await load()
    }
}
