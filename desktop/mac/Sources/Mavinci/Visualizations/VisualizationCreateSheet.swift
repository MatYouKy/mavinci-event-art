import SwiftUI

// Nowa wizualizacja na Macu (jak `VisualizationCreateDialog` w CRM): nazwa i lokalizacja (opcjonalnie). Lokalizacja z rzutem
// obiektu — rzut i części sal; bez rzutu — sale z karty lokalizacji i z nich wymiary sali (długość × szerokość × wysokość,
// do poprawienia); bez lokalizacji — wymiary szacunkowe. Z oferty (`OfferVisualizationsCard`) oferta jest przypięta od razu,
// a nazwa, lokalizacja i sale są podpowiedziane z oferty i jej eventu. „Utwórz” pokazuje postęp w arkuszu i blokuje się do
// odpowiedzi serwera — ponowne kliknięcie nie tworzy drugiej wizualizacji. Z `venue` (edytor → „Zmień salę…”) to samo bez
// nazwy: arkusz zaczyna od obecnej sali i zwraca wybraną (`onVenue`). Gotowe wizualizacje wybranej lokalizacji (u393: swoje,
// publiczne i inne widoczne): „Zacznij od tej” tworzy kopię przypisaną do siebie — z nazwą z pola, przypiętą do oferty
// (z oferty), z salą i sceną gotowej wizualizacji.

struct VisualizationCreateSheet: View {
    @ObservedObject var store: VisualizationsStore
    var offerID: String? = nil
    /// Wizualizacje już na liście — ostrzeżenie przy tej samej nazwie.
    var existing: [VisualizationListItem] = []
    /// Obecna sala wizualizacji — tryb „Zmień salę…”.
    var venue: VisualizationVenueChoice? = nil
    var onVenue: ((VisualizationVenueChoice) -> Void)? = nil
    /// Utworzona (albo istniejąca o tej nazwie) wizualizacja do otwarcia.
    let opened: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var locations: [VisualizationLocation] = []
    @State private var loaded = false
    @State private var suggestion: VisualizationSuggestion?
    @State private var locationID = ""
    @State private var planID = ""
    @State private var parts: Set<String> = []
    @State private var rooms: Set<String> = []
    @State private var length = SceneRoom.standard.length
    @State private var width = SceneRoom.standard.width
    @State private var height = SceneRoom.standard.height
    @State private var problem: String?
    /// Gotowe wizualizacje lokalizacji (`op=list&locationId=…`), wczytane raz na lokalizację.
    @State private var ready: [String: [VisualizationListItem]] = [:]

    private var location: VisualizationLocation? { locations.first { $0.id == locationID } }
    private var plan: VisualizationLocation.Plan? { location?.plans.first { $0.id == planID } }
    private var withPlans: [VisualizationLocation] { locations.filter { !$0.plans.isEmpty } }
    private var withRooms: [VisualizationLocation] { locations.filter { $0.plans.isEmpty && !$0.rooms.isEmpty } }
    private var others: [VisualizationLocation] { locations.filter { $0.plans.isEmpty && $0.rooms.isEmpty } }
    private static func key(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
    private var duplicate: VisualizationListItem? {
        let wanted = Self.key(name)
        guard !wanted.isEmpty else { return nil }
        return existing.first { Self.key($0.name) == wanted }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(venue != nil ? "Sala wizualizacji" : "Nowa wizualizacja").font(.title3.weight(.light))
            if let offer = suggestion?.offer {
                Text("Oferta: \(offer.label)").font(.callout).foregroundStyle(.secondary)
            }
            if venue != nil {
                Text("Elementy sceny przesuną się do środka nowej sali.").font(.callout).foregroundStyle(.secondary)
            } else {
                TextField("Nazwa, np. Gala firmowa — Hotel Omega", text: $name)
                    .textFieldStyle(.roundedBorder)
                    .disabled(store.creatingNow)
                    .onSubmit { create() }
            }
            if venue == nil, let duplicate {
                HStack(spacing: 4) {
                    Text("Wizualizacja o tej nazwie już jest —").font(.caption).foregroundStyle(.orange)
                    Button("otwórz ją") { opened(duplicate.id) }.buttonStyle(.link).font(.caption)
                }
            }
            Picker("Lokalizacja", selection: Binding(get: { locationID }, set: { id in
                choose(id, wanted: id == suggestion?.locationId ? suggestion?.rooms ?? [] : [])
            })) {
                Text(loaded ? "Bez lokalizacji — sala z wymiarów" : "Wczytuję lokalizacje…").tag("")
                if !withPlans.isEmpty { Section("Z rzutem") { ForEach(withPlans) { Text($0.name).tag($0.id) } } }
                if !withRooms.isEmpty { Section("Z salami (bez rzutu)") { ForEach(withRooms) { Text($0.name).tag($0.id) } } }
                if !others.isEmpty { Section("Pozostałe") { ForEach(others) { Text($0.name).tag($0.id) } } }
            }
            .disabled(store.creatingNow || !loaded)
            if venue == nil, let here = ready[locationID], !here.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Gotowe wizualizacje w tej lokalizacji — „Zacznij od tej” robi kopię dla Ciebie (sala i scena z gotowej"
                         + (name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? ")" : ", nazwa z pola wyżej)"))
                        .font(.caption).foregroundStyle(.secondary)
                    ScrollView {
                        VStack(spacing: 4) {
                            ForEach(here) { item in readyRow(item) }
                        }
                    }
                    .frame(maxHeight: 200)
                }
            }
            if let location, location.plans.count > 1 {
                Picker("Rzut", selection: Binding(get: { planID }, set: { id in
                    planID = id
                    parts = Set(location.plans.first { $0.id == id }?.parts ?? [])
                })) {
                    ForEach(location.plans) { Text($0.label).tag($0.id) }
                }
            }
            if let plan, !plan.parts.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Sale z rzutu (zaznaczone łączą się — ściany przesuwne między nimi otwarte)").font(.caption).foregroundStyle(.secondary)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), alignment: .leading)], alignment: .leading, spacing: 4) {
                        ForEach(plan.parts, id: \.self) { part in
                            Toggle(part, isOn: Binding(get: { parts.contains(part) }, set: { on in if on { parts.insert(part) } else { parts.remove(part) } }))
                        }
                    }
                }
            }
            if plan == nil, let location, !location.rooms.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Sale (bez rzutu obiektu — wymiary z karty lokalizacji, zaznaczone stoją obok siebie)").font(.caption).foregroundStyle(.secondary)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), alignment: .leading)], alignment: .leading, spacing: 4) {
                        ForEach(location.rooms, id: \.name) { room in
                            Toggle(isOn: Binding(get: { rooms.contains(room.name) }, set: { on in toggleRoom(room.name, on, in: location) })) {
                                Text(room.name) + Text(Self.sizeText(room)).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            if plan == nil {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Wymiary sali — długość (X) × szerokość (Y) × wysokość (Z)" + (rooms.isEmpty ? ", szacunkowo" : ""))
                        .font(.caption).foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        dimension("Długość", $length)
                        dimension("Szerokość", $width)
                        dimension("Wysokość", $height)
                    }
                    if let location {
                        Button {
                            dismiss()
                            store.workspace?.showLocation(location.id)
                        } label: {
                            Label("Dodaj rzut obiektu w lokalizacji — sale staną w prawdziwym układzie", systemImage: "mappin.and.ellipse")
                        }
                        .buttonStyle(.link).font(.caption)
                    }
                }
            }
            if let problem {
                Label(problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.red)
            }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                    .disabled(store.creatingNow)
                Button {
                    create()
                } label: {
                    HStack(spacing: 6) {
                        if store.creatingNow { ProgressView().controlSize(.small) }
                        Text(store.creatingNow ? "Tworzę…" : venue != nil ? "Zmień salę" : "Utwórz")
                    }
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(store.creatingNow || !loaded || (venue == nil && name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
            }
        }
        .padding(20)
        .frame(width: 560)
        .interactiveDismissDisabled(store.creatingNow)
        .task(id: locationID) {
            let id = locationID
            guard venue == nil, !id.isEmpty, ready[id] == nil else { return }
            let found = await store.ready(locationID: id)
            ready[id] = found
        }
        .task {
            let result = await store.locations(offerID: offerID)
            locations = result.locations
            suggestion = result.suggestion
            loaded = true
            if name.isEmpty, let suggested = result.suggestion?.name { name = suggested }
            if let venue {
                // Obecna sala: lokalizacja, rzut i części albo sale i wymiary (z kształtem — wymiary obrysu).
                choose(venue.locationID ?? "", wanted: venue.planID != nil ? venue.parts : venue.room?.rooms ?? [])
                if let id = venue.planID, location?.plans.contains(where: { $0.id == id }) == true {
                    planID = id
                    parts = Set(venue.parts)
                }
                if let room = venue.room {
                    rooms = Set(room.rooms)
                    length = room.length; width = room.width; height = room.height
                }
            } else if let id = result.suggestion?.locationId {
                choose(id, wanted: result.suggestion?.rooms ?? [])
            }
        }
    }

    private func readyRow(_ item: VisualizationListItem) -> some View {
        HStack(spacing: 8) {
            ZStack {
                Color(red: 0.925, green: 0.933, blue: 0.949)
                if let address = item.thumbnail, let url = URL(string: address) {
                    AsyncImage(url: url) { phase in
                        if let image = phase.image { image.resizable().scaledToFill() } else { Color.clear }
                    }
                }
            }
            .frame(width: 80, height: 48)
            .clipShape(RoundedRectangle(cornerRadius: 4))
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    if item.publicFlag { Image(systemName: "globe").foregroundStyle(.secondary).help("Publiczna") }
                    Text(item.name).lineLimit(1)
                }
                Text(Self.readyDetail(item)).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Button("Zacznij od tej") { startFrom(item) }
                .disabled(store.creatingNow)
        }
        .padding(6)
        .background(RoundedRectangle(cornerRadius: 6).fill(Color.secondary.opacity(0.08)))
    }

    private static func readyDetail(_ item: VisualizationListItem) -> String {
        let owner: String? = item.owner.map { $0 + (item.mineFlag ? " (ja)" : "") }
        let parts: [String?] = [item.summary, owner]
        return parts.compactMap { $0 }.joined(separator: " · ")
    }

    /// Nowa wizualizacja z gotowej: kopia przypisana do siebie, bez powiązań gotowej (z oferty — przypięta do niej).
    private func startFrom(_ item: VisualizationListItem) {
        guard !store.creatingNow else { return }
        problem = nil
        Task {
            do {
                if let id = try await store.startFrom(item.id, name: name, offerID: offerID) { opened(id) }
            } catch {
                problem = store.failureText(error, "Nie udało się utworzyć wizualizacji z gotowej.")
            }
        }
    }

    private func dimension(_ title: String, _ value: Binding<Double>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(title) [m]").font(.caption2).foregroundStyle(.secondary)
            TextField(title, value: value, format: .number.precision(.fractionLength(0...2)))
                .textFieldStyle(.roundedBorder).labelsHidden().disabled(store.creatingNow)
                .numberStepper(value, step: 0.05, disabled: store.creatingNow)
        }
    }

    private static func sizeText(_ room: VisualizationLocationRoom) -> String {
        guard let length = room.length, let width = room.width, room.sized else { return "  bez wymiarów" }
        func m(_ v: Double) -> String { String(format: "%g", (v * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") }
        return "  \(m(length)) × \(m(width)) m"
    }

    /// Wybór lokalizacji: rzut z najwięcej podpowiedzianymi salami (przy remisie — pierwszy: układ sal, rzut obiektu, rzut sali)
    /// i jego części (podpowiedziane albo wszystkie) albo sale i wymiary sali.
    private func choose(_ id: String, wanted: [String]) {
        locationID = id
        let next = locations.first { $0.id == id }
        func hits(_ plan: VisualizationLocation.Plan) -> Int { plan.parts.filter { part in wanted.contains { Self.key($0) == Self.key(part) } }.count }
        let firstPlan = next?.plans.reduce(nil as VisualizationLocation.Plan?) { best, plan in
            guard let best else { return plan }
            return hits(plan) > hits(best) ? plan : best
        }
        planID = firstPlan?.id ?? ""
        if let firstPlan {
            let matched = firstPlan.parts.filter { part in wanted.contains { Self.key($0) == Self.key(part) } }
            parts = Set(matched.isEmpty ? firstPlan.parts : matched)
        } else {
            parts = []
        }
        var names: [String] = []
        if let next {
            let chosen = wanted.isEmpty ? Array(next.rooms.filter(\.sized).prefix(1))
                : next.rooms.filter { room in wanted.contains { Self.key($0) == Self.key(room.name) } }
            names = chosen.map(\.name)
        }
        rooms = Set(names)
        let sized = SceneGeometry.room(from: next?.rooms.filter { names.contains($0.name) } ?? []) ?? SceneRoom.standard
        length = sized.length; width = sized.width; height = sized.height
    }

    private func toggleRoom(_ name: String, _ on: Bool, in location: VisualizationLocation) {
        if on { rooms.insert(name) } else { rooms.remove(name) }
        if let sized = SceneGeometry.room(from: location.rooms.filter { rooms.contains($0.name) }) {
            length = sized.length; width = sized.width; height = sized.height
        }
    }

    private func create() {
        guard !store.creatingNow else { return }
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard venue != nil || !clean.isEmpty else { return }
        problem = nil
        var room: SceneRoom?
        if plan == nil {
            let names = location?.rooms.map(\.name).filter { rooms.contains($0) } ?? []
            var next = SceneRoom(length: length, width: width, height: height, rooms: names)
            // Ta sama lokalizacja i te same wymiary — własny kształt sali zostaje.
            if let current = venue?.room, current.hasShape, (venue?.locationID ?? "") == locationID,
               abs(current.length - length) < 0.005, abs(current.width - width) < 0.005 {
                next = current
                next.height = height
                next.rooms = names
            }
            let checked = next.checked()
            guard let valid = checked.room else { problem = checked.error; return }
            room = valid
        }
        if venue != nil {
            onVenue?(VisualizationVenueChoice(planID: plan?.id, parts: plan.map { p in p.parts.filter { parts.contains($0) } } ?? [],
                                              locationID: locationID.nonEmpty, room: room))
            return
        }
        let request = VisualizationCreateRequest(
            name: clean, locationID: locationID.nonEmpty, planID: plan?.id,
            parts: plan.map { p in p.parts.filter { parts.contains($0) } } ?? [], room: room, offerID: offerID
        )
        Task {
            do {
                if let id = try await store.create(request) { opened(id) }
            } catch {
                problem = store.failureText(error, "Nie udało się utworzyć wizualizacji.")
            }
        }
    }
}

// MARK: Karta „Wizualizacje” na stronie oferty

/// Wizualizacje przypięte do oferty i „Nowa” z ofertą przypiętą od razu (jak `OfferVisualizationsPanel` w CRM).
/// Bez dostępu do wizualizacji albo bez migracji karta się nie pokazuje.
struct OfferVisualizationsCard: View {
    let offerID: String
    @EnvironmentObject private var state: Workspace
    @State private var items: [VisualizationListItem] = []
    @State private var canCreate = false
    @State private var available = false
    @State private var creating = false

    var body: some View {
        Group {
            if available {
                OfferCard(title: "Wizualizacje", symbol: "cube.transparent", trailing: canCreate ? AnyView(
                    Button { creating = true } label: { Label("Nowa", systemImage: "plus") }.disabled(!state.canWrite)
                ) : nil) {
                    if items.isEmpty {
                        Text(canCreate ? "Scena, sprzęt i stoły w sali — widoki dla klienta i pliki dla magazynu. Utwórz wizualizację do tej oferty."
                             : "Brak wizualizacji do tej oferty.")
                            .font(.callout).foregroundStyle(.secondary)
                    } else {
                        ForEach(items) { item in
                            Button { state.showVisualization(item.id) } label: {
                                HStack(spacing: 8) {
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(item.name).lineLimit(1)
                                        Text([item.locationName, item.summary].compactMap { $0 }.joined(separator: " · "))
                                            .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                    Spacer()
                                    if item.upToDate { Image(systemName: "checkmark.circle").foregroundStyle(.green).help("Pliki aktualne") }
                                    Image(systemName: "chevron.right").foregroundStyle(.secondary)
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
        .task(id: offerID) { await load() }
        .sheet(isPresented: $creating) {
            VisualizationCreateSheet(store: state.visualizations, offerID: offerID, existing: items) { id in
                creating = false
                state.showVisualization(id)
            }
        }
    }

    private func load() async {
        if let reply = await state.visualizations.linked(offerID: offerID) {
            items = reply.items
            canCreate = reply.canCreate
            available = true
        } else {
            available = false
        }
    }
}

extension Workspace {
    /// Wizualizacja w edytorze (Strefa sprzedawcy → Wizualizacje); bez tego ekranu w nawigacji — strona CRM.
    func showVisualization(_ id: String) {
        if navigation.flatMap(\.flattened).contains(where: { $0.href == "/crm/visualizations" }) {
            openHref("/crm/visualizations")
            Task { await visualizations.open(id) }
        } else {
            openCRM("/crm/visualizations?id=\(id)")
        }
    }
}
