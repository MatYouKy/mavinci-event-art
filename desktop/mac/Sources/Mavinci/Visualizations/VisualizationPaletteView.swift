import SwiftUI

// Paleta edytora wizualizacji jako drzewo (Mac, jak `VisualizationPalette` w CRM): grupy (Scena i parkiet, Multimedia,
// Konstrukcje, Oświetlenie, Nagłośnienie, Stoły i meble, Dekoracje i dodatki, Scenografia, Atrakcje, Sala), w nich rodzaje elementów i sprzęt
// z katalogu wizualizatora, na początku „Zapisane grupy” (biblioteka grup — np. bufet z dekoracjami) i „Kompozycje” (wazony
// i świeczniki z piórami; „Na stoły” stawia kompozycję na zaznaczonych albo wszystkich stołach). Kliknięcie dodaje element
// w środku widoku, przeciągnięcie na scenę — w miejscu upuszczenia. Nagłośnienie (u442) — podkategorie z rodzaju głośnika
// (`SceneSpeakerFamily`: point source, line array, subwoofery, monitory, bateryjne), w nich model (marka obok, pełna nazwa w dymku).

/// Pozycja palety: rodzaj, sprzęt z katalogu, gotowa dekoracja, grupa z biblioteki (`block`) albo kompozycja z biblioteki
/// (`composition`); przy przeciąganiu zapisana jako tekst.
struct VisualizationPaletteChoice: Equatable {
    let kind: SceneKind
    var equipmentID: String? = nil
    var preset: String? = nil
    var block: String? = nil
    var composition: String? = nil

    private static let prefix = "mavinci-scene"
    private static let blockPrefix = "mavinci-block"
    private static let compositionPrefix = "mavinci-composition"

    init(kind: SceneKind, equipmentID: String? = nil, preset: String? = nil) {
        self.kind = kind; self.equipmentID = equipmentID; self.preset = preset
    }

    init(block: String) {
        kind = .prop
        self.block = block
    }

    init(composition: String) {
        kind = .composition
        self.composition = composition
    }

    init?(_ payload: String) {
        let parts = payload.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        if parts.count == 2, parts[0] == Self.blockPrefix, !parts[1].isEmpty {
            kind = .prop
            block = parts[1]
            return
        }
        if parts.count == 2, parts[0] == Self.compositionPrefix, !parts[1].isEmpty {
            kind = .composition
            composition = parts[1]
            return
        }
        guard parts.count == 4, parts[0] == Self.prefix, let kind = SceneKind(rawValue: parts[1]) else { return nil }
        self.kind = kind
        equipmentID = parts[2].isEmpty ? nil : parts[2]
        preset = parts[3].isEmpty ? nil : parts[3]
    }

    var payload: String {
        if let block { return Self.blockPrefix + "|" + block }
        if let composition { return Self.compositionPrefix + "|" + composition }
        return [Self.prefix, kind.rawValue, equipmentID ?? "", preset ?? ""].joined(separator: "|")
    }
}

private struct PaletteLeaf: Identifiable {
    enum Action { case tables, other, composition, stand }
    let id: String
    let label: String
    let color: Color
    var choice: VisualizationPaletteChoice? = nil
    var action: Action? = nil
    var disabled = false
    /// Grupa z biblioteki (opis, zmiana nazwy i usunięcie w menu pozycji).
    var block: SceneBlock? = nil
    /// Kompozycja z biblioteki (opis, „Na stoły”).
    var composition: DecorComposition? = nil
    /// Sprzęt z szukania w całym magazynie (u425) — wpis katalogu (bez wpisu „Wizualizacja” — prostopadłościan z wymiarów).
    var entry: SceneCatalogItem? = nil
    /// Tekst obok nazwy (marka głośnika) i pełna nazwa z karty — w dymku i w szukaniu (u442).
    var detail: String? = nil
    var full: String? = nil
    /// „Z magazynu…” dla rodzaju z kartą z wyszukiwania (u452: kula lustrzana): rodzaj i początkowe szukanie.
    var other: (kind: SceneKind, query: String)? = nil
}

private struct PaletteBranch: Identifiable {
    let id: String
    let label: String
    let leaves: [PaletteLeaf]
}

private struct PaletteGroup: Identifiable {
    let id: String
    let label: String
    let branches: [PaletteBranch]
}

struct VisualizationPaletteView: View {
    @ObservedObject var store: VisualizationsStore
    /// Środek widoku — tam trafia element dodany kliknięciem.
    let center: () -> CGPoint
    /// „Inny sprzęt z magazynu…” albo sprzęt rodzaju z wyszukiwania (u452: rodzaj i szukanie; `nil` — inny sprzęt).
    let pickOther: (SceneKind?, String?) -> Void
    let openTables: () -> Void
    @State private var query = ""
    @State private var found: (query: String, items: [SceneCatalogItem])?
    @State private var expanded: Set<String> = ["library", "compositions", "scena", "meble"]
    /// Rodzaje rozwinięte albo zwinięte ręcznie (domyślnie rozwinięte do 6 pozycji).
    @State private var toggled: Set<String> = []

    /// „Zapisane grupy” — biblioteka grup (bez migracji albo bez dostępu — bez sekcji).
    private var library: PaletteGroup? {
        guard let blocks = store.blocks else { return nil }
        var leaves: [PaletteLeaf] = []
        for block in blocks {
            leaves.append(PaletteLeaf(id: "block:\(block.id)", label: block.name, color: .accentColor,
                                      choice: VisualizationPaletteChoice(block: block.id), block: block))
        }
        if leaves.isEmpty {
            leaves.append(PaletteLeaf(id: "block:none", label: "Brak — zaznacz grupę na scenie i „Zapisz w bibliotece…”", color: .accentColor, disabled: true))
        }
        return PaletteGroup(id: "library", label: "Zapisane grupy", branches: [PaletteBranch(id: "library-all", label: "", leaves: leaves)])
    }

    /// „Kompozycje” — biblioteka kompozycji dekoracji (bez migracji albo bez dostępu — bez sekcji) i „Nowa kompozycja…”.
    private var compositions: PaletteGroup? {
        guard let decor = store.decor else { return nil }
        var leaves = decor.compositions.map { c in
            PaletteLeaf(id: "composition:\(c.id)", label: c.name, color: .accentColor, choice: VisualizationPaletteChoice(composition: c.id), composition: c)
        }
        leaves.append(PaletteLeaf(id: "composition:new", label: "Nowa kompozycja…", color: .accentColor, action: .composition))
        return PaletteGroup(id: "compositions", label: "Kompozycje", branches: [PaletteBranch(id: "compositions-all", label: "", leaves: leaves)])
    }

    /// Tryb „Sala” — tylko elementy sali (grupa „Sala”), aranżacja — wszystko poza nimi (jak w CRM).
    private var tree: [PaletteGroup] {
        let room = store.editorMode == .room
        let groups = SceneGroup.allCases.filter { ($0 == .sala) == room }.map { group in
            var branches: [PaletteBranch] = []
            var loose: [PaletteLeaf] = []
            // Kompozycje mają własną gałąź z biblioteki („Kompozycje”).
            for kind in group.kinds where kind != .composition {
                if kind == .speaker {
                    // Nagłośnienie (u442): podkategorie z rodzaju głośnika; w liście model (nazwy kart zaczynają się od „Kolumna Aktywna…”).
                    let entries = store.fullCatalog.filter { $0.sceneKind == .speaker }
                    for family in SceneSpeakerFamily.allCases {
                        let own = entries.filter { SceneSpeakerFamily.of($0.catalog) == family }
                        let leaves: [PaletteLeaf] = own.isEmpty
                            ? [PaletteLeaf(id: "speaker:\(family.rawValue):none", label: "Brak w katalogu — wpis „Wizualizacja” na karcie sprzętu",
                                           color: kind.color, disabled: true)]
                            : own.map { entry -> PaletteLeaf in
                                let model = (entry.catalog.model ?? "").trimmingCharacters(in: .whitespaces)
                                let brand = (entry.catalog.brand ?? "").trimmingCharacters(in: .whitespaces)
                                return PaletteLeaf(id: "speaker:\(entry.equipmentId)", label: model.isEmpty ? entry.catalog.name : model, color: kind.color,
                                                   choice: VisualizationPaletteChoice(kind: .speaker, equipmentID: entry.equipmentId),
                                                   detail: model.isEmpty || brand.isEmpty ? nil : brand, full: entry.catalog.name)
                            }
                        branches.append(PaletteBranch(id: "speaker:\(family.rawValue)", label: family.label, leaves: leaves))
                    }
                } else if let equipment = kind.equipmentKind, equipment != .prop {
                    let entries = store.fullCatalog.filter { $0.sceneKind == kind }
                    var leaves = entries.isEmpty
                        ? [PaletteLeaf(id: "\(kind.rawValue):none", label: "Brak w katalogu — wpis „Wizualizacja” na karcie sprzętu", color: kind.color, disabled: true)]
                        : entries.map { PaletteLeaf(id: "\(kind.rawValue):\($0.equipmentId)", label: $0.catalog.name, color: kind.color,
                                                    choice: VisualizationPaletteChoice(kind: kind, equipmentID: $0.equipmentId)) }
                    // Wieża (u430): kratownica stojąca z odcinków z magazynu na podstawie — odcinek z karty Quadro 290.
                    if kind == .truss, let segment = entries.first(where: { SceneTower.segmentLength($0.catalog) != nil }) {
                        leaves.append(PaletteLeaf(id: "truss:tower", label: "Wieża z kratownicy (stojąca)", color: kind.color,
                                                  choice: VisualizationPaletteChoice(kind: .truss, equipmentID: segment.equipmentId, preset: "tower")))
                    }
                    // Narożniki (u526): Corner Box i L 90° — karta z magazynu dobierana przy dodaniu (także bez karty).
                    if kind == .truss {
                        for corner in SceneTower.cornerKinds {
                            let preset = SceneTower.cornerPreset(corner.value)
                            leaves.append(PaletteLeaf(id: "truss:\(preset)", label: "\(corner.label) (\(corner.detail))", color: kind.color,
                                                      choice: VisualizationPaletteChoice(kind: .truss, preset: preset)))
                        }
                    }
                    // Oświetlenie (u452): obok urządzeń kula lustrzana — gałąź urządzeń jako „Urządzenia”.
                    branches.append(PaletteBranch(id: kind.rawValue, label: kind == .fixture ? "Urządzenia" : kind.label, leaves: leaves))
                } else if kind == .prop {
                    loose.append(PaletteLeaf(id: "prop", label: "Inny sprzęt z magazynu…", color: kind.color, action: .other))
                } else if kind == .mirror_ball {
                    // Kula lustrzana (u452): karta z magazynu z wyszukiwania („Kula disco …”).
                    loose.append(PaletteLeaf(id: "mirror_ball", label: "Kula lustrzana z magazynu…", color: kind.color, action: .other,
                                             other: (.mirror_ball, "kula disco")))
                } else if kind == .tv {
                    // Telewizor (u460): karta z magazynu z wyszukiwania („Telewizor …”) albo spoza magazynu — przekątna w panelu.
                    loose.append(PaletteLeaf(id: "tv", label: "Telewizor z magazynu…", color: kind.color, action: .other, other: (.tv, "telewizor")))
                    loose.append(PaletteLeaf(id: "tv:plain", label: "Telewizor spoza magazynu", color: kind.color,
                                             choice: VisualizationPaletteChoice(kind: .tv)))
                } else if kind == .stanchion {
                    // Słupki z kordonem (u454): karta z magazynu z wyszukiwania („Kordon Słupek Hotelowy”).
                    loose.append(PaletteLeaf(id: "stanchion", label: "Słupki z kordonem z magazynu…", color: kind.color, action: .other,
                                             other: (.stanchion, "kordon")))
                } else if kind == .person {
                    // Postacie na scenie (u472): role z instrumentem; wokalistka (u476) zaraz po wokaliście — inne role kobiet
                    // w ustawieniach („Postać”).
                    var leaves: [PaletteLeaf] = []
                    for role in ScenePeople.Role.allCases {
                        leaves.append(PaletteLeaf(id: "person:\(role.rawValue)", label: role.label, color: kind.color,
                                                  choice: VisualizationPaletteChoice(kind: .person, preset: role.rawValue)))
                        if role == .vocalist {
                            leaves.append(PaletteLeaf(id: "person:vocalist:female", label: role.title(.female), color: kind.color,
                                                      choice: VisualizationPaletteChoice(kind: .person, preset: "vocalist:female")))
                        }
                    }
                    branches.append(PaletteBranch(id: "person", label: "Postacie", leaves: leaves))
                } else if kind == .furniture {
                    // Meble i parawany (u471): gotowe meble spoza magazynu i karty z magazynu z wyszukiwania (także bez wymiarów).
                    var leaves = SceneFurniture.presets.map { f in
                        PaletteLeaf(id: "furniture:\(f.id)", label: f.label, color: kind.color, choice: VisualizationPaletteChoice(kind: .furniture, preset: f.id))
                    }
                    leaves.append(PaletteLeaf(id: "furniture:screen-card", label: "Parawan z magazynu…", color: kind.color, action: .other,
                                              other: (.furniture, "parawan")))
                    leaves.append(PaletteLeaf(id: "furniture:chair-card", label: "Krzesło z magazynu…", color: kind.color, action: .other,
                                              other: (.furniture, "krzesło")))
                    leaves.append(PaletteLeaf(id: "furniture:stool-card", label: "Hoker z magazynu…", color: kind.color, action: .other,
                                              other: (.furniture, "hoker")))
                    branches.append(PaletteBranch(id: "furniture", label: kind.label, leaves: leaves))
                } else if kind == .attraction {
                    // Atrakcje (u477): kasyno i fotolustro — karta z magazynu dobierana przy dodaniu (bez karty — wymiary typowe).
                    for casino in [true, false] {
                        let leaves = SceneAttractions.Kind.allCases.filter { $0.casino == casino }.map { type in
                            PaletteLeaf(id: "attraction:\(type.rawValue)", label: type.label, color: kind.color,
                                        choice: VisualizationPaletteChoice(kind: .attraction, preset: type.rawValue))
                        }
                        branches.append(PaletteBranch(id: casino ? "attraction:casino" : "attraction:photo", label: casino ? "Kasyno" : "Fotolustro", leaves: leaves))
                    }
                } else if kind == .scenery {
                    // Scenografia (u523, jak w CRM): komplet wokół ekranu (grupy: bok lewy, bok prawy, góra nad ekranem), pojedyncze elementy
                    // (lewe i prawe) i dekor stojący „wnęka” (u524); spadająca gwiazda (u558) — ogon w lewo albo w prawo.
                    var leaves = [PaletteLeaf(id: "scenery:set:gatsby", label: SceneScenery.setLabel, color: kind.color,
                                              choice: VisualizationPaletteChoice(kind: .scenery, preset: "set:gatsby"))]
                    var star: [PaletteLeaf] = []
                    for piece in SceneScenery.Piece.allCases {
                        for side in piece.sided ? SceneScenery.Side.allCases : [.left] {
                            let leaf = PaletteLeaf(id: "scenery:\(piece.rawValue):\(side.rawValue)", label: SceneScenery.label(piece, side),
                                                   color: Color(nsColor: NSColor(hex: piece.color) ?? .gray),
                                                   choice: VisualizationPaletteChoice(kind: .scenery, preset: "\(piece.rawValue):\(side.rawValue)"))
                            if piece == .fallingStar { star.append(leaf) } else { leaves.append(leaf) }
                        }
                    }
                    branches.append(PaletteBranch(id: "scenery:gatsby", label: "Gatsby (Art Deco)", leaves: leaves))
                    branches.append(PaletteBranch(id: "scenery:star", label: "Spadająca gwiazda", leaves: star))
                } else if kind == .banner {
                    // Plakaty (u557, jak w CRM): 2 × 3 m z tunelami na rurki 35 mm — na statywach Gravity, podwieszony, rząd ze wspólnymi
                    // statywami.
                    var leaves = [
                        PaletteLeaf(id: "banner:stands", label: "Plakat na statywach Gravity", color: kind.color,
                                    choice: VisualizationPaletteChoice(kind: .banner, preset: "stands")),
                        PaletteLeaf(id: "banner:hanging", label: "Plakat podwieszony", color: kind.color,
                                    choice: VisualizationPaletteChoice(kind: .banner, preset: "hanging")),
                    ]
                    for n in SceneBanner.rows {
                        leaves.append(PaletteLeaf(id: "banner:row:\(n)", label: "Rząd \(n) plakatów (wspólne statywy)", color: kind.color,
                                                  choice: VisualizationPaletteChoice(kind: .banner, preset: "row:\(n)")))
                    }
                    branches.append(PaletteBranch(id: "banner", label: "Plakaty 2 × 3 m", leaves: leaves))
                } else if kind == .decor {
                    for preset in DecorPreset.all {
                        loose.append(PaletteLeaf(id: "decor:\(preset.id)", label: preset.label, color: Color(nsColor: NSColor(hex: preset.color) ?? .gray),
                                                 choice: VisualizationPaletteChoice(kind: .decor, preset: preset.id)))
                    }
                } else {
                    loose.append(PaletteLeaf(id: kind.rawValue, label: kind.label, color: kind.color, choice: VisualizationPaletteChoice(kind: kind)))
                }
            }
            if group == .meble { loose.append(PaletteLeaf(id: "tables", label: "Rozstaw stoły…", color: .accentColor, action: .tables)) }
            // Statyw Gravity (u416) jest częścią urządzenia albo głośnika — z palety stawia na nim zaznaczone (u425).
            if group == .konstrukcje {
                loose.append(PaletteLeaf(id: "stand", label: "Statyw Gravity (pod zaznaczone urządzenie albo głośnik)", color: .gray, action: .stand))
            }
            if branches.count == 1 && loose.isEmpty {
                return PaletteGroup(id: group.rawValue, label: group.label, branches: [PaletteBranch(id: "\(group.rawValue)-all", label: "", leaves: branches[0].leaves)])
            }
            if !loose.isEmpty { branches.append(PaletteBranch(id: "\(group.rawValue)-loose", label: "", leaves: loose)) }
            return PaletteGroup(id: group.rawValue, label: group.label, branches: branches)
        }
        guard !room else { return groups }
        return [library, compositions].compactMap { $0 } + groups
    }

    /// Szukanie w całym magazynie (u425): sprzęt bez wpisu „Wizualizacja” (od 2 znaków) — grupa „Z magazynu”.
    private var warehouse: PaletteGroup? {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard store.editorMode != .room, q.count >= 2, let found, found.query == q else { return nil }
        let known = Set(store.fullCatalog.map(\.equipmentId))
        let leaves = found.items.filter { !known.contains($0.equipmentId) }.map { item in
            PaletteLeaf(id: "warehouse:\(item.equipmentId)", label: item.catalog.name, color: .gray, entry: item)
        }
        return leaves.isEmpty ? nil : PaletteGroup(id: "warehouse", label: "Z magazynu — bez wpisu „Wizualizacja” (prostopadłościan z wymiarów)",
                                                   branches: [PaletteBranch(id: "warehouse", label: "", leaves: leaves)])
    }

    private var filtered: [PaletteGroup] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return tree }
        return filteredTree(q) + (warehouse.map { [$0] } ?? [])
    }

    private func filteredTree(_ q: String) -> [PaletteGroup] {
        tree.compactMap { group in
            let branches = group.branches.compactMap { branch -> PaletteBranch? in
                let leaves = branch.leaves.filter { leaf in
                    !leaf.disabled && "\(branch.label) \(leaf.label) \(leaf.detail ?? "") \(leaf.full ?? "")".lowercased().contains(q)
                }
                return leaves.isEmpty ? nil : PaletteBranch(id: branch.id, label: branch.label, leaves: leaves)
            }
            return branches.isEmpty ? nil : PaletteGroup(id: group.id, label: group.label, branches: branches)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(store.editorMode == .room ? "Elementy sali" : "Dodaj").font(.headline)
            TextField(store.editorMode == .room ? "Szukaj elementu…" : "Szukaj w palecie i w całym magazynie…", text: $query)
                .textFieldStyle(.roundedBorder).controlSize(.small)
                .task(id: query) {
                    // Szukanie w magazynie po chwili od ostatniego znaku (u425).
                    let q = query.trimmingCharacters(in: .whitespaces).lowercased()
                    guard store.editorMode != .room, q.count >= 2 else { return }
                    try? await Task.sleep(nanoseconds: 300_000_000)
                    guard !Task.isCancelled else { return }
                    let items = await store.searchEquipment(q)
                    guard !Task.isCancelled else { return }
                    found = (q, items)
                }
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(filtered) { group in
                        DisclosureGroup(isExpanded: Binding(get: { !query.isEmpty || store.editorMode == .room || expanded.contains(group.id) }, set: { open in
                            if open { expanded.insert(group.id) } else { expanded.remove(group.id) }
                        })) {
                            VStack(alignment: .leading, spacing: 1) {
                                ForEach(group.branches) { branch in
                                    if branch.label.isEmpty {
                                        ForEach(branch.leaves) { leaf in leafRow(leaf) }
                                    } else {
                                        DisclosureGroup(isExpanded: Binding(get: { !query.isEmpty || (Self.opens(branch) != toggled.contains(branch.id)) }, set: { _ in
                                            if toggled.contains(branch.id) { toggled.remove(branch.id) } else { toggled.insert(branch.id) }
                                        })) {
                                            VStack(alignment: .leading, spacing: 1) { ForEach(branch.leaves) { leaf in leafRow(leaf) } }
                                        } label: {
                                            HStack {
                                                Text(branch.label)
                                                Spacer()
                                                Text("\(branch.leaves.filter { !$0.disabled }.count)").font(.caption).foregroundStyle(.secondary)
                                            }
                                        }
                                    }
                                }
                            }
                        } label: {
                            Text(group.label.uppercased()).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        }
                    }
                    if filtered.isEmpty {
                        Text("Nic nie pasuje do „\(query)”.").font(.caption).foregroundStyle(.secondary).padding(.top, 8)
                    }
                    if query.isEmpty && store.editorMode != .room {
                        Text("Brakuje sprzętu? Wpisz nazwę — szukanie obejmuje cały magazyn (sprzęt bez wpisu „Wizualizacja” stanie jako prostopadłościan z wymiarów karty).")
                            .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).padding(.top, 6)
                    }
                }
                .padding(.trailing, 4)
            }
        }
        .padding(12)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color.secondary.opacity(0.08)))
    }

    @ViewBuilder private func leafRow(_ leaf: PaletteLeaf) -> some View {
        let row = Button {
            guard store.canEdit, !leaf.disabled else { return }
            switch leaf.action {
            case .tables?: openTables()
            case .other?: pickOther(leaf.other?.kind, leaf.other?.query)
            case .composition?: store.composer = VisualizationComposerTarget(itemID: nil, at: center())
            case .stand?: store.standSelected()
            case nil:
                if let entry = leaf.entry {
                    store.add(entry.sceneKind, entry: entry, at: center())
                } else if let choice = leaf.choice {
                    store.choosePalette(choice, at: center(), dropped: false)
                }
            }
        } label: {
            HStack(spacing: 6) {
                if leaf.action == .tables {
                    Image(systemName: "square.grid.3x3").frame(width: 10)
                } else if leaf.action == .composition {
                    Image(systemName: "plus").frame(width: 10)
                } else if leaf.composition != nil {
                    Image(systemName: "wand.and.stars").foregroundStyle(Color.accentColor).frame(width: 10)
                } else if leaf.block != nil {
                    Image(systemName: "books.vertical").foregroundStyle(Color.accentColor).frame(width: 10)
                } else {
                    RoundedRectangle(cornerRadius: 2).fill(leaf.color).frame(width: 10, height: 10)
                }
                Text(leaf.label).lineLimit(1).truncationMode(.tail)
                if let detail = leaf.detail {
                    Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(1).layoutPriority(-1)
                }
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(leaf.disabled ? Color.secondary : leaf.action != nil ? Color.accentColor : Color.primary)
        .padding(.vertical, 2)
        .disabled(!store.canEdit || leaf.disabled)
        .help(help(leaf))
        .contextMenu {
            if let block = leaf.block, block.canEdit {
                Button("Zmień nazwę…") { store.blockSheet = .rename(block) }
                Button("Usuń z biblioteki…", role: .destructive) { store.pendingBlockRemoval = block }
            }
            if let composition = leaf.composition {
                Button("Postaw na stołach") { store.placeOnTables(composition.config, name: composition.name, library: composition.id) }
            }
        }
        if let choice = leaf.choice, store.canEdit {
            HStack(spacing: 4) {
                row.draggable(choice.payload)
                if let composition = leaf.composition {
                    Button { store.placeOnTables(composition.config, name: composition.name, library: composition.id) } label: {
                        Image(systemName: "square.grid.3x3")
                    }
                    .buttonStyle(.borderless)
                    .infoPopover("Na stoły", "Kompozycja na środku zaznaczonych stołów, a bez zaznaczonych — na wszystkich. Kompozycja stojąca już na stole jest zastępowana.")
                }
            }
        } else {
            row
        }
    }

    /// Rodzaj rozwinięty domyślnie: do 6 pozycji i coś z katalogu (pusta podkategoria — zwinięta).
    private static func opens(_ branch: PaletteBranch) -> Bool {
        branch.leaves.count <= 6 && branch.leaves.contains(where: { !$0.disabled })
    }

    private func help(_ leaf: PaletteLeaf) -> String {
        if leaf.action == .stand { return "Zaznacz urządzenie oświetleniowe albo głośnik — statyw Gravity stanie pod nim (Mocowanie: „Na statywie Gravity”)." }
        if leaf.entry != nil { return "Sprzęt bez wpisu „Wizualizacja” — stanie jako prostopadłościan z wymiarów karty. Kliknij — w środku widoku." }
        guard leaf.choice != nil else { return "" }
        let hint = (leaf.full.map { "\($0). " } ?? "") + "Kliknij — w środku widoku; przeciągnij na scenę — w wybranym miejscu"
        if let composition = leaf.composition { return composition.summary + ". " + hint }
        guard let block = leaf.block else { return hint }
        var text = block.summary ?? "\(block.count) el."
        if let author = block.author, !author.isEmpty { text += " · " + author }
        return text + ". " + hint
    }
}
