import SwiftUI

// Strefa sprzedawcy → „Wizualizacje” (Mac, jak `VisualizationsWorkspace` w CRM): siatka wizualizacji z widokiem, salą,
// ofertą / eventem i stanem plików; „Nowa wizualizacja” (`VisualizationCreateSheet` — nazwa, lokalizacja, rzut i sale albo
// wymiary sali; z oferty — karta „Wizualizacje” na stronie oferty); otwarta wizualizacja — `VisualizationEditorView`.
// Zakładka „Kompozycje” (`VisualizationDecorLibraryView`) — biblioteka kompozycji dekoracji stołów i sprzęt do kompozycji.
// Każda wizualizacja jest przypisana do pracownika (u393): zakres „Moje / Publiczne / Wszystkie” i filtr lokalizacji (np. kilka
// gotowych wizualizacji jednej sali do pokazania klientowi), „Publiczna” (glob / kłódka), „Przypisz…”, „Zacznij od tej”
// (kopia cudzej wizualizacji przypisana do siebie).

/// „2 wizualizacje”, „5 wizualizacji”, „22 wizualizacje”.
func visualizationCountText(_ n: Int) -> String {
    let ten = n % 10, hundred = n % 100
    if n == 1 { return "1 wizualizacja" }
    return (2...4).contains(ten) && !(12...14).contains(hundred) ? "\(n) wizualizacje" : "\(n) wizualizacji"
}

struct VisualizationsView: View {
    @ObservedObject var store: VisualizationsStore
    @State private var removing: VisualizationListItem?
    @State private var assigning: VisualizationAssignTarget?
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
        .sheet(item: $assigning) { target in
            VisualizationAssignSheet(store: store, target: target)
        }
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
            if !store.list.isEmpty && !store.unavailable { filters }
            if store.loading && store.list.isEmpty {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if store.unavailable {
                ContentUnavailableView("Wizualizacje nie są jeszcze włączone", systemImage: "cube.transparent",
                                       description: Text("Uruchom migrację 20261212190000."))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if store.filtered.isEmpty {
                VStack(spacing: 10) {
                    ContentUnavailableView(emptyTitle, systemImage: "cube.transparent", description: Text(emptyText))
                    if store.ownersEnabled, store.scope == .mine, store.list.contains(where: \.publicFlag), store.query.trimmingCharacters(in: .whitespaces).isEmpty {
                        Button { store.scope = .published } label: { Label("Pokaż publiczne", systemImage: "globe") }
                    }
                }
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

    /// Zakres listy (Moje / Publiczne / Wszystkie) i lokalizacja.
    private var filters: some View {
        HStack(spacing: 10) {
            if store.ownersEnabled {
                Picker("Zakres", selection: $store.scope) {
                    ForEach(VisualizationScope.allCases) { scope in Text("\(scope.label) \(store.scopeCount(scope))").tag(scope) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .frame(width: 330)
                .infoPopover("Zakres listy", VisualizationScope.allCases.map { "\($0.label) — \($0.hint)" }.joined(separator: "\n"))
            }
            Picker("Lokalizacja", selection: $store.locationFilter) {
                Text("Wszystkie lokalizacje").tag("")
                ForEach(store.locationOptions) { option in Text(option.name).tag(option.id) }
                if store.hasListWithoutLocation { Text("Bez lokalizacji").tag(VisualizationsStore.noLocation) }
            }
            .labelsHidden()
            .frame(width: 240)
            if !store.locationFilter.isEmpty, store.locationFilter != VisualizationsStore.noLocation, store.filtered.count > 1 {
                Text("\(visualizationCountText(store.filtered.count)) tej lokalizacji — pokaż je klientowi i wybierzcie najlepszą; kopia do dopasowania.")
                    .font(.caption).foregroundStyle(.secondary).lineLimit(2)
            }
            Spacer()
        }
    }

    private var emptyTitle: String {
        if store.list.isEmpty { return "Nie ma jeszcze wizualizacji" }
        if !store.query.trimmingCharacters(in: .whitespaces).isEmpty { return "Brak wyników" }
        if store.ownersEnabled && store.scope == .mine { return "Nie masz tu jeszcze swoich wizualizacji" }
        if store.ownersEnabled && store.scope == .published { return "Brak publicznych wizualizacji" }
        return "Brak wizualizacji"
    }

    private var emptyText: String {
        if store.list.isEmpty { return store.canCreate ? "Utwórz pierwszą — „Nowa wizualizacja”." : "" }
        if !store.query.trimmingCharacters(in: .whitespaces).isEmpty { return "Brak wizualizacji pasujących do wyszukiwania." }
        if store.ownersEnabled && store.scope == .mine { return "Utwórz nową albo zacznij od publicznej." }
        if store.ownersEnabled && store.scope == .published { return "Wizualizację udostępnia się innym ikoną globu na jej karcie." }
        return "Zmień lokalizację albo zakres listy."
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
            if store.ownersEnabled { Text("Przypisana: \(item.owner ?? "—")" + (item.mineFlag ? " (ja)" : "")).font(.caption) }
            HStack(spacing: 8) {
                if item.publicFlag { Label("publiczna", systemImage: "globe") }
                if item.upToDate { Label("pliki aktualne", systemImage: "checkmark.circle").foregroundStyle(.green) }
                if item.shared { Label("link dla klienta", systemImage: "link") }
                Spacer()
                if store.ownersEnabled && item.canEdit {
                    Button { Task { await store.setPublic(item.id, !item.publicFlag) } } label: {
                        Image(systemName: item.publicFlag ? "lock" : "globe")
                    }
                    .infoPopover(item.publicFlag ? "Publiczna — zmień na prywatną" : "Prywatna — udostępnij publicznie",
                                 item.publicFlag
                                    ? "Teraz widzą ją wszyscy z dostępem do wizualizacji. Prywatną widzi przypisany pracownik, zarządzanie i osoby z dostępem do przypiętej oferty lub eventu."
                                    : "Publiczną widzą wszyscy z dostępem do wizualizacji (lista „Publiczne”, gotowe wizualizacje lokalizacji przy nowej wizualizacji) i mogą zacząć od niej własną.")
                    Button {
                        assigning = VisualizationAssignTarget(id: item.id, name: item.name, ownerId: item.ownerId, mine: item.mineFlag, isPublic: item.publicFlag)
                    } label: { Image(systemName: "person.crop.circle") }
                        .infoPopover("Przypisz…", "Pracownik, do którego wizualizacja jest przypisana — on ją zmienia i usuwa.")
                }
                if store.canCreate {
                    Button { Task { await store.duplicate(listItem: item.id, mine: item.mineFlag) } } label: { Image(systemName: "plus.square.on.square") }
                        .infoPopover(item.mineFlag ? "Kopiuj" : "Zacznij od tej",
                                     item.mineFlag
                                        ? "Kopia „… (kopia)” z tą samą salą, sceną i powiązaniami — bez przeliczonych plików."
                                        : "Kopia przypisana do Ciebie (prywatna): ta sama sala i scena, bez powiązań z cudzą ofertą i eventem — dopasujesz ją do swojego klienta.")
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

// MARK: Przypisanie (u393)

/// Wizualizacja do przypisania (lista i panel edytora).
struct VisualizationAssignTarget: Identifiable {
    let id: String
    let name: String
    let ownerId: String?
    let mine: Bool
    let isPublic: Bool
}

/// „Przypisz…” (jak `VisualizationAssignDialog` w CRM): pracownik, do którego wizualizacja jest przypisana. Przypisany pracownik
/// może ją przekazać innemu, osoba z zarządzaniem — przypisać każdą. Do wyboru aktywni pracownicy, którzy mogą tworzyć wizualizacje.
struct VisualizationAssignSheet: View {
    @ObservedObject var store: VisualizationsStore
    let target: VisualizationAssignTarget
    @Environment(\.dismiss) private var dismiss
    @State private var owners: [VisualizationOwner]?
    @State private var chosen = ""

    private var giveAway: Bool { target.mine && !chosen.isEmpty && chosen != target.ownerId }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Przypisz wizualizację").font(.title3.weight(.light))
            Text("„\(target.name)” — przypisany pracownik zmienia ją i usuwa (obok osób z zarządzaniem wizualizacjami).")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Form {
                Picker("Pracownik", selection: $chosen) {
                    if owners == nil {
                        Text("Wczytuję pracowników…").tag(chosen)
                    } else if !(owners ?? []).contains(where: { $0.id == chosen }) {
                        Text(chosen.isEmpty ? "Wybierz pracownika" : "Obecny pracownik").tag(chosen)
                    }
                    ForEach(owners ?? []) { owner in
                        Text(owner.id == store.me ? "\(owner.name) (ja)" : owner.name).tag(owner.id)
                    }
                }
                .disabled(owners == nil)
                if giveAway {
                    Text(target.isPublic
                         ? "Wizualizacja zniknie z Twojej listy „Moje”, ale zostanie na liście „Publiczne” — zmieniać ją będzie wybrany pracownik."
                         : "Wizualizacja zniknie z Twojej listy „Moje” — zmieniać ją będzie wybrany pracownik.")
                        .font(.caption).foregroundStyle(.orange)
                }
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }
                Button("Przypisz") { save() }
                    .buttonStyle(.borderedProminent)
                    .disabled(owners == nil || chosen.isEmpty || chosen == target.ownerId)
            }
        }
        .padding(20)
        .frame(width: 460)
        .task {
            chosen = target.ownerId ?? ""
            owners = await store.owners()
        }
    }

    private func save() {
        let person = owners?.first(where: { $0.id == chosen })?.name ?? "pracownik"
        let id = target.id
        let owner = chosen
        dismiss()
        Task { await store.assign(id, to: owner, person: person) }
    }
}
