import SwiftUI

// Strefa sprzedawcy → „Wizualizacje” (Mac, jak `VisualizationsWorkspace` w CRM): siatka wizualizacji z widokiem, salą,
// ofertą / eventem i stanem plików; „Nowa wizualizacja” (`VisualizationCreateSheet` — nazwa, lokalizacja, rzut i sale albo
// wymiary sali; z oferty — karta „Wizualizacje” na stronie oferty); otwarta wizualizacja — `VisualizationEditorView`.
// Zakładka „Kompozycje” (`VisualizationDecorLibraryView`) — biblioteka kompozycji dekoracji stołów i sprzęt do kompozycji.

struct VisualizationsView: View {
    @ObservedObject var store: VisualizationsStore
    @State private var removing: VisualizationListItem?
    @State private var tab = Tab.list

    enum Tab: String, CaseIterable, Identifiable {
        case list, decor
        var id: String { rawValue }
        var label: String { self == .list ? "Wizualizacje" : "Kompozycje" }
    }

    var body: some View {
        Group {
            if store.openedID != nil {
                VisualizationEditorView(store: store)
            } else if tab == .decor {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text("Kompozycje").font(.title2.weight(.light))
                        Spacer()
                        tabPicker
                    }
                    VisualizationDecorLibraryView(store: store)
                }
                .padding(20)
            } else {
                list
            }
        }
        .navigationTitle("Wizualizacje")
        .task { if store.list.isEmpty { await store.load() } }
        .sheet(isPresented: $store.creating) {
            VisualizationCreateSheet(store: store, existing: store.list) { id in
                store.creating = false
                Task { await store.open(id) }
            }
        }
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
                tabPicker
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
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if store.filtered.isEmpty {
                ContentUnavailableView(store.list.isEmpty ? "Nie ma jeszcze wizualizacji" : "Brak wyników", systemImage: "cube.transparent",
                                       description: Text(store.list.isEmpty && store.canCreate ? "Utwórz pierwszą — „Nowa wizualizacja”." : ""))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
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

    private var tabPicker: some View {
        Picker("Widok", selection: $tab) {
            ForEach(Tab.allCases) { Text($0.label).tag($0) }
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .frame(width: 240)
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
                    Button { Task { await store.duplicate(listItem: item.id) } } label: { Image(systemName: "plus.square.on.square") }
                        .infoPopover("Kopiuj", "Kopia „… (kopia)” z tą samą salą, sceną i powiązaniami — bez przeliczonych plików.")
                }
                if item.canEdit {
                    Button(role: .destructive) { removing = item } label: { Image(systemName: "trash") }
                        .infoPopover("Usuń", "Usuwa wizualizację (z pytaniem).")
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
