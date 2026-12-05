import SwiftUI

// Strefa sprzedawcy → „Wizualizacje” (Mac, jak `VisualizationsWorkspace` w CRM): siatka wizualizacji z widokiem, salą,
// ofertą / eventem i stanem plików; „Nowa wizualizacja”; otwarta wizualizacja — `VisualizationEditorView`.

struct VisualizationsView: View {
    @ObservedObject var store: VisualizationsStore
    @State private var removing: VisualizationListItem?

    var body: some View {
        Group {
            if store.openedID != nil {
                VisualizationEditorView(store: store)
            } else {
                list
            }
        }
        .navigationTitle("Wizualizacje")
        .task { if store.list.isEmpty { await store.load() } }
        .sheet(isPresented: $store.creating) { VisualizationCreateSheet(store: store) }
        .confirmationDialog("Usuń wizualizację", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
            Button("Usuń", role: .destructive) {
                guard let item = removing else { return }
                Task { await store.delete(item.id) }
            }
            Button("Anuluj", role: .cancel) {}
        } message: { Text("„\(removing?.name ?? "")” zostanie usunięta razem z plikami. Link dla klienta przestanie działać.") }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Wizualizacje").font(.title2.weight(.light))
                    Text("Scena, sprzęt i stoły na rzucie sali — widoki dla klienta, pliki Capture i MAPP 3D dla magazynu.")
                        .font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                TextField("Szukaj…", text: $store.query).textFieldStyle(.roundedBorder).frame(width: 220)
                if store.canCreate {
                    Button { store.creating = true } label: { Label("Nowa wizualizacja", systemImage: "plus") }.buttonStyle(.borderedProminent)
                }
            }
            if store.loading && store.list.isEmpty {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if store.unavailable {
                ContentUnavailableView("Wizualizacje nie są jeszcze włączone", systemImage: "cube.transparent",
                                       description: Text("Uruchom migrację 20261212190000."))
            } else if store.filtered.isEmpty {
                ContentUnavailableView(store.list.isEmpty ? "Nie ma jeszcze wizualizacji" : "Brak wyników", systemImage: "cube.transparent",
                                       description: Text(store.list.isEmpty && store.canCreate ? "Utwórz pierwszą — „Nowa wizualizacja”." : ""))
            } else {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 16)], spacing: 16) {
                        ForEach(store.filtered) { item in card(item) }
                    }
                    .padding(.bottom, 16)
                }
            }
        }
        .padding(20)
    }

    private func card(_ item: VisualizationListItem) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ZStack {
                Color(red: 0.925, green: 0.933, blue: 0.949)
                if let address = item.thumbnail, let url = URL(string: address) {
                    AsyncImage(url: url) { phase in
                        if let image = phase.image { image.resizable().scaledToFill() } else { ProgressView().controlSize(.small) }
                    }
                } else {
                    Text("Jeszcze nie przeliczona").font(.callout).foregroundStyle(.secondary)
                }
            }
            .frame(height: 180)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            Text(item.name).font(.title3.weight(.light)).lineLimit(1)
            Text([item.locationName, item.summary].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
            if let offer = item.offer { Text("Oferta: \(offer.label)").font(.caption) }
            if let event = item.event { Text("Event: \(event.label)").font(.caption) }
            HStack(spacing: 8) {
                if item.upToDate { Label("pliki aktualne", systemImage: "checkmark.circle").foregroundStyle(.green) }
                if item.shared { Label("link dla klienta", systemImage: "link") }
                Spacer()
                if store.canCreate {
                    Button { Task { await store.duplicate(listItem: item.id) } } label: { Image(systemName: "plus.square.on.square") }.help("Kopiuj")
                }
                if item.canEdit {
                    Button(role: .destructive) { removing = item } label: { Image(systemName: "trash") }.help("Usuń")
                }
            }
            .font(.caption)
            .buttonStyle(.borderless)
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color.secondary.opacity(0.08)))
        .contentShape(Rectangle())
        .onTapGesture { Task { await store.open(item.id) } }
    }
}

// MARK: Nowa wizualizacja

struct VisualizationCreateSheet: View {
    @ObservedObject var store: VisualizationsStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var locations: [VisualizationLocation] = []
    @State private var locationID = ""
    @State private var planID = ""
    @State private var parts: Set<String> = []
    @State private var offerQuery = ""
    @State private var offers: [VisualizationOfferLink] = []
    @State private var offer: VisualizationOfferLink?

    private var location: VisualizationLocation? { locations.first { $0.id == locationID } }
    private var plan: VisualizationLocation.Plan? { location?.plans.first { $0.id == planID } }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Nowa wizualizacja").font(.title3.weight(.light))
            TextField("Nazwa, np. Gala firmowa — Hotel Omega", text: $name).textFieldStyle(.roundedBorder)
            Picker("Lokalizacja z rzutem", selection: $locationID) {
                Text("Bez rzutu (pusta sala)").tag("")
                ForEach(locations) { Text($0.name).tag($0.id) }
            }
            .onChange(of: locationID) { _, id in
                let first = locations.first { $0.id == id }?.plans.first
                planID = first?.id ?? ""
                parts = Set(first?.parts ?? [])
            }
            if let location, location.plans.count > 1 {
                Picker("Rzut", selection: $planID) { ForEach(location.plans) { Text($0.name).tag($0.id) } }
                    .onChange(of: planID) { _, id in parts = Set(location.plans.first { $0.id == id }?.parts ?? []) }
            }
            if locations.isEmpty {
                Text("Rzuty dodaje się w lokalizacji → „Rzuty obiektu” (najlepiej DXF z częściami sal).").font(.caption).foregroundStyle(.secondary)
            }
            if let plan, !plan.parts.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Sale (zaznaczone łączą się — ściany przesuwne między nimi otwarte)").font(.caption).foregroundStyle(.secondary)
                    HStack { ForEach(plan.parts, id: \.self) { part in Toggle(part, isOn: Binding(get: { parts.contains(part) }, set: { on in if on { parts.insert(part) } else { parts.remove(part) } })) } }
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("Oferta (opcjonalnie)").font(.caption).foregroundStyle(.secondary)
                if let offer {
                    HStack { Text(offer.label); Spacer(); Button("Zmień") { self.offer = nil } }
                } else {
                    TextField("Numer albo tytuł oferty…", text: $offerQuery).textFieldStyle(.roundedBorder)
                    ForEach(offers.prefix(6)) { item in
                        Button(item.label) { offer = item }.buttonStyle(.link)
                    }
                }
            }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button("Utwórz") {
                    let chosen = plan?.parts.filter { parts.contains($0) } ?? []
                    Task { await store.create(name: name, planID: planID.nonEmpty, parts: chosen, offerID: offer?.id) }
                }
                .buttonStyle(.borderedProminent)
                .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 520)
        .task { locations = await store.locations() }
        .task(id: offerQuery) {
            try? await Task.sleep(nanoseconds: 250_000_000)
            offers = await store.links(offerQuery).offers
        }
    }
}
