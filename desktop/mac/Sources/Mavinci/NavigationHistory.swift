import SwiftUI
import AppKit
import Combine

// MARK: Wstecz / Dalej — historia stron okna (u493)
//
// Jak w Finderze i w przeglądarce: każde okno (i każda karta okna) pamięta odwiedzone strony — sekcję z paska bocznego, kartę
// wydarzenia, stronę CRM i rekord otwarty w sekcji (karta kontaktu, podwykonawcy, oferty, zapytania, pracownika, sprzętu,
// zestawu, kabla, wypożyczenia, pojazdu, produktu, lokalizacji, arkusz bazy danych, wizualizacja, część Finansów). Strzałki na
// pasku okna, Mavinci → Wstecz (⌘[) / Dalej (⌘]) i boczne przyciski myszy przechodzą do poprzedniej i następnej strony bez
// ponownego przechodzenia ścieżki; przytrzymanie strzałki — lista stron (jak w Safari).
//
// Strona to stan nawigacji okna (`WindowNavigation`) i rekord otwarty w sekcji tej strony (`NavSlot.all`). Zakładka karty
// wydarzenia, pracownika i pojazdu jest pamiętana (powrót na tę samą zakładkę), ale jej zmiana nie jest nową stroną. Strona
// widoczna krócej niż 0,6 s (pośredni krok przejścia, np. lista tuż przed otwarciem karty) nie trafia do historii.
// Przywrócenie strony działa jak przejście z paska bocznego: niezapisane zmiany w otwartej wizualizacji — pytanie jak przy
// otwieraniu innej wizualizacji (`VisualizationsStore.open`).

/// Stan sekcji zapisany w stronie historii — wartość dowolnego typu porównywalna z inną.
struct NavValue: Equatable {
    let base: Any
    private let same: (Any) -> Bool

    init<T: Equatable>(_ value: T) {
        base = value
        same = { ($0 as? T) == value }
    }

    static func == (lhs: NavValue, rhs: NavValue) -> Bool { lhs.same(rhs.base) }
}

/// Ekran strony — jak w `RootView`: karta wydarzenia, strona CRM w przeglądarce, sekcja (`Module`) albo ekran (`CrmScreen`).
enum NavPage: Equatable {
    case event, web, module(Module), screen(CrmScreen), none
}

/// Rekord otwarty w sekcji (magazyn obszaru roboczego): odczyt, część wyznaczająca stronę i przywrócenie.
@MainActor struct NavSlot {
    let key: String
    let page: NavPage
    let read: @MainActor (Workspace) -> NavValue
    /// Część stanu, która jest stroną (np. identyfikator rekordu); `nil` — stan tylko pamiętany (zakładka), bez nowej strony.
    let identity: (@MainActor (Workspace) -> NavValue)?
    let write: @MainActor (Workspace, NavValue) -> Void

    init<Store, Value: Equatable>(_ key: String, on page: NavPage, _ store: @escaping @MainActor (Workspace) -> Store,
                                  _ path: ReferenceWritableKeyPath<Store, Value>, minor: Bool = false,
                                  identity: ((Value) -> String?)? = nil, write custom: (@MainActor (Workspace, Value) -> Void)? = nil) {
        self.key = key
        self.page = page
        read = { NavValue(store($0)[keyPath: path]) }
        if minor {
            self.identity = nil
        } else if let identity {
            self.identity = { NavValue(identity(store($0)[keyPath: path])) }
        } else {
            self.identity = { NavValue(store($0)[keyPath: path]) }
        }
        write = { workspace, value in
            guard let next = value.base as? Value else { return }
            if let custom { custom(workspace, next) }
            else if store(workspace)[keyPath: path] != next { store(workspace)[keyPath: path] = next }
        }
    }

    /// Rekordy otwierane w sekcjach. Zakładki (`minor`) przed rekordem — jak `showEmployee` / `showVehicle`.
    // Każdy rekord osobno (`append`) — jedno wyrażenie z wszystkimi rekordami byłoby za trudne dla kompilatora.
    static let all: [NavSlot] = {
        var slots: [NavSlot] = []
        slots.append(NavSlot("contacts.card", on: .module(.contacts), { $0.contacts }, \.opened))
        slots.append(NavSlot("contacts.subcontractors", on: .module(.contacts), { $0.contacts }, \.subcontractorsShown))
        slots.append(NavSlot("contacts.subcontractor", on: .module(.contacts), { $0.contacts }, \.openedSubcontractor, identity: { $0?.id }))
        slots.append(NavSlot("offers.offer", on: .module(.offers), { $0.offers }, \.openedID, write: { workspace, id in
            if let id { workspace.offers.selectedID = id }
            if workspace.offers.openedID != id { workspace.offers.openedID = id }
        }))
        slots.append(NavSlot("inquiries.card", on: .module(.inquiries), { $0.inquiries }, \.openedID))
        slots.append(NavSlot("team.tab", on: .screen(.team), { $0.team }, \.openedTab, minor: true))
        slots.append(NavSlot("team.date", on: .screen(.team), { $0.team }, \.openedDate, minor: true))
        slots.append(NavSlot("team.employee", on: .screen(.team), { $0.team }, \.openedID))
        slots.append(NavSlot("warehouse.equipment", on: .screen(.warehouse), { $0.warehouse }, \.openedID))
        slots.append(NavSlot("warehouse.kit", on: .screen(.kits), { $0.warehouse }, \.openedKitID))
        slots.append(NavSlot("warehouse.cable", on: .screen(.cables), { $0.warehouse }, \.openedCableID))
        slots.append(NavSlot("warehouse.rental", on: .screen(.rental), { $0.warehouse }, \.openedRentalID))
        slots.append(NavSlot("clientRentals.rental", on: .screen(.clientRentals), { $0.clientRentals }, \.openedID))
        slots.append(NavSlot("purchases.review", on: .screen(.purchases), { $0.purchases }, \.reviewing, identity: { $0?.id }))
        slots.append(NavSlot("products.product", on: .screen(.products), { $0.products }, \.openedID, write: { workspace, id in
            if let id { workspace.products.selectedID = id }
            if workspace.products.openedID != id { workspace.products.openedID = id }
        }))
        slots.append(NavSlot("fleet.tab", on: .screen(.fleet), { $0.fleet }, \.openedTab, minor: true))
        slots.append(NavSlot("fleet.vehicle", on: .screen(.fleet), { $0.fleet }, \.openedID, write: { workspace, id in
            guard workspace.fleet.openedID != id else { return }
            workspace.fleet.creating = false
            workspace.fleet.editRequested = false
            workspace.fleet.openedID = id
        }))
        slots.append(NavSlot("timeTracking.employee", on: .screen(.timeTracking), { $0.timeTracking }, \.openedEmployeeID))
        slots.append(NavSlot("databases.sheet", on: .screen(.databases), { $0.databases }, \.openedID))
        slots.append(NavSlot("locations.location", on: .screen(.locations), { $0.locations }, \.openedID, write: { workspace, id in
            guard workspace.locations.openedID != id else { return }
            workspace.locations.creating = false
            workspace.locations.editingID = nil
            workspace.locations.openedID = id
        }))
        // Wizualizacja z niezapisanymi zmianami — najpierw pytanie, jak przy otwieraniu innej wizualizacji.
        slots.append(NavSlot("visualizations.visualization", on: .screen(.visualizations), { $0.visualizations }, \.openedID, write: { workspace, id in
            guard workspace.visualizations.openedID != id else { return }
            Task { await workspace.visualizations.open(id) }
        }))
        slots.append(NavSlot("finance.part", on: .screen(.finance), { $0.finance }, \.part))
        return slots
    }()
}

/// Strona historii: nawigacja okna, rekordy otwarte w sekcji strony i tytuł okna (lista stron pod strzałką).
struct NavPlace {
    var selection: Module?
    var screen: CrmScreen?
    var sidebarHref: String?
    var webItem: NavItem?
    var nativeSet: String?
    var eventRoute: EventRoute?
    var slots: [String: NavValue]
    var identity: [String: NavValue]
    var title: String
    /// Chwila pojawienia się strony i strona przywrócona strzałką (zawsze zostaje w historii).
    var at: Date
    var settled: Bool

    var page: NavPage {
        if eventRoute != nil { return .event }
        if webItem != nil { return .web }
        if let selection { return .module(selection) }
        if let screen { return .screen(screen) }
        return .none
    }

    /// Ta sama strona — bez zakładki karty i rekordów pamiętanych tylko jako zakładka.
    func samePage(_ other: NavPlace) -> Bool {
        selection == other.selection && screen == other.screen && sidebarHref == other.sidebarHref
            && webItem?.href == other.webItem?.href && nativeSet == other.nativeSet && eventRoute?.id == other.eventRoute?.id
            && identity == other.identity
    }
}

/// Historia stron jednego okna (`WindowNavigation.history`).
@MainActor final class NavigationHistory: ObservableObject {
    /// Poprzednie i następne strony; ostatnia w tablicy — najbliższa bieżącej.
    @Published private(set) var back: [NavPlace] = []
    @Published private(set) var forward: [NavPlace] = []
    private var current: NavPlace?
    private weak var workspace: Workspace?
    private weak var nav: WindowNavigation?
    private var observers: Set<AnyCancellable> = []
    private var sampleScheduled = false
    /// Po przywróceniu strony stan okna dochodzi do niej przez chwilę — zmiany w tym czasie nie są nowymi stronami.
    private var restoringUntil = Date.distantPast
    private var mouseMonitor: Any?
    private var titleTask: Task<Void, Never>?

    /// Najwięcej stron wstecz.
    static let limit = 60
    /// Strona widoczna krócej — pośredni krok przejścia, bez wpisu w historii.
    static let transient: TimeInterval = 0.6

    var canGoBack: Bool { !back.isEmpty }
    var canGoForward: Bool { !forward.isEmpty }

    /// Okno z obszarem roboczym: obserwacja nawigacji okna i magazynów sekcji, boczne przyciski myszy.
    func attach(workspace: Workspace, nav: WindowNavigation) {
        guard self.workspace !== workspace || self.nav !== nav || observers.isEmpty else { return }
        observers.removeAll()
        self.workspace = workspace
        self.nav = nav
        let sources: [ObservableObjectPublisher] = [
            nav.objectWillChange, workspace.contacts.objectWillChange, workspace.offers.objectWillChange,
            workspace.inquiries.objectWillChange, workspace.team.objectWillChange, workspace.warehouse.objectWillChange,
            workspace.clientRentals.objectWillChange, workspace.purchases.objectWillChange, workspace.products.objectWillChange,
            workspace.fleet.objectWillChange, workspace.timeTracking.objectWillChange, workspace.databases.objectWillChange,
            workspace.locations.objectWillChange, workspace.visualizations.objectWillChange, workspace.finance.objectWillChange,
        ]
        for source in sources {
            source.sink { [weak self] _ in self?.changed() }.store(in: &observers)
        }
        current = nil
        sample()
        installMouseMonitor()
    }

    /// Zamknięte okno — bez obserwacji (historia zostaje dla ponownie otwartego okna tej nawigacji).
    func stop() {
        observers.removeAll()
        titleTask?.cancel()
        titleTask = nil
        if let mouseMonitor { NSEvent.removeMonitor(mouseMonitor) }
        mouseMonitor = nil
    }

    /// Wylogowanie, inne konto — pusta historia.
    func clear() {
        back = []
        forward = []
        current = nil
    }

    /// Strona `offset` kroków wstecz (ujemny) albo dalej (dodatni).
    func go(_ offset: Int) {
        sample()
        guard offset != 0, let current else { return }
        if offset < 0 {
            let count = -offset
            guard back.count >= count else { return }
            let target = back[back.count - count]
            let skipped = Array(back.suffix(count - 1))
            back.removeLast(count)
            forward.append(current)
            forward.append(contentsOf: skipped.reversed())
            apply(target)
        } else {
            guard forward.count >= offset else { return }
            let target = forward[forward.count - offset]
            let skipped = Array(forward.suffix(offset - 1))
            forward.removeLast(offset)
            back.append(current)
            back.append(contentsOf: skipped.reversed())
            apply(target)
        }
    }

    /// Tytuł strony na liście; bez tytułu okna — nazwa pozycji paska bocznego.
    func label(_ place: NavPlace) -> String {
        if !place.title.isEmpty { return place.title }
        if let href = place.sidebarHref, let item = workspace?.navigation.flatMap(\.flattened).first(where: { $0.href == href }) { return item.name }
        return "Strona"
    }

    // MARK: Zapis stron

    /// Zmiana w oknie lub sekcji (`objectWillChange` — przed zmianą): odczyt stanu po jej zastosowaniu, raz na przebieg.
    private func changed() {
        guard !sampleScheduled else { return }
        sampleScheduled = true
        Task { @MainActor [weak self] in
            guard let self else { return }
            self.sampleScheduled = false
            self.sample()
        }
    }

    private func place(_ workspace: Workspace, _ nav: WindowNavigation) -> NavPlace {
        var place = NavPlace(selection: nav.selection, screen: nav.screen, sidebarHref: nav.sidebarHref, webItem: nav.webItem,
                             nativeSet: nav.nativeSet, eventRoute: nav.eventRoute, slots: [:], identity: [:], title: windowTitle(),
                             at: Date(), settled: false)
        let page = place.page
        for slot in NavSlot.all where slot.page == page {
            place.slots[slot.key] = slot.read(workspace)
            if let identity = slot.identity { place.identity[slot.key] = identity(workspace) }
        }
        return place
    }

    /// Bieżący stan okna: ta sama strona — aktualizacja (zakładka, tytuł); inna — poprzednia trafia do historii „Wstecz”.
    private func sample() {
        guard let workspace, let nav, workspace.employee != nil else { return }
        var next = place(workspace, nav)
        guard let current else {
            self.current = next
            refreshTitleSoon()
            return
        }
        if next.samePage(current) {
            next.at = current.at
            next.settled = current.settled
            if next.title.isEmpty { next.title = current.title }
            self.current = next
            return
        }
        if Date() < restoringUntil {
            next.settled = true
            self.current = next
            return
        }
        if current.settled || Date().timeIntervalSince(current.at) >= Self.transient {
            back.append(current)
            if back.count > Self.limit { back.removeFirst(back.count - Self.limit) }
        }
        if !forward.isEmpty { forward = [] }
        self.current = next
        refreshTitleSoon()
    }

    /// Tytuł okna ustawia widok strony po narysowaniu — odczyt jeszcze raz po chwili.
    private func refreshTitleSoon() {
        titleTask?.cancel()
        titleTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 700_000_000)
            guard let self, !Task.isCancelled else { return }
            let title = self.windowTitle()
            if !title.isEmpty { self.current?.title = title }
        }
    }

    private func windowTitle() -> String {
        guard let window = nav?.window else { return "" }
        let title = window.title.trimmingCharacters(in: .whitespacesAndNewlines)
        let subtitle = window.subtitle.trimmingCharacters(in: .whitespacesAndNewlines)
        if title.isEmpty || title == "Mavinci" { return subtitle }
        return subtitle.isEmpty ? title : "\(title) — \(subtitle)"
    }

    // MARK: Przywrócenie strony

    private func apply(_ target: NavPlace) {
        guard let workspace, let nav else { return }
        restoringUntil = Date().addingTimeInterval(0.35)
        var restored = target
        restored.at = Date()
        restored.settled = true
        current = restored
        nav.notificationsVisible = false
        nav.focusedID = nil
        nav.webItem = target.webItem
        nav.nativeSet = target.nativeSet
        nav.screen = target.screen
        nav.selection = target.selection
        nav.eventRoute = target.eventRoute
        nav.sidebarHref = target.sidebarHref
        let page = target.page
        for slot in NavSlot.all where slot.page == page {
            if let value = target.slots[slot.key] { slot.write(workspace, value) }
        }
    }

    /// Boczne przyciski myszy „wstecz” i „dalej” (przyciski 4 i 5) w oknie tej nawigacji.
    private func installMouseMonitor() {
        guard mouseMonitor == nil else { return }
        mouseMonitor = NSEvent.addLocalMonitorForEvents(matching: .otherMouseDown) { [weak self] event in
            let handled = MainActor.assumeIsolated { () -> Bool in
                guard let self, let window = self.nav?.window, event.window === window else { return false }
                switch event.buttonNumber {
                case 3: self.go(-1); return true
                case 4: self.go(1); return true
                default: return false
                }
            }
            return handled ? nil : event
        }
    }
}

/// Strzałka „Wstecz” albo „Dalej” na pasku okna: klik — poprzednia / następna strona, przytrzymanie — lista stron (jak w Safari).
struct NavigationHistoryButton: View {
    @ObservedObject var history: NavigationHistory
    /// -1 — wstecz, 1 — dalej.
    let direction: Int
    @EnvironmentObject private var state: Workspace

    var body: some View {
        let places = direction < 0 ? history.back : history.forward
        let name = direction < 0 ? "Wstecz" : "Dalej"
        let shortcut = direction < 0 ? "⌘[" : "⌘]"
        Menu {
            // Strony od najbliższej; wybór — przejście o tyle kroków.
            ForEach(Array(places.reversed().prefix(15).enumerated()), id: \.offset) { entry in
                Button(history.label(entry.element)) { history.go(direction * (entry.offset + 1)) }
            }
        } label: {
            Label(name, systemImage: direction < 0 ? "arrow.left" : "arrow.right")
        } primaryAction: {
            history.go(direction)
        }
        .menuIndicator(.hidden)
        .disabled(places.isEmpty || state.editing)
        .help(places.last.map { "\(name): \(history.label($0)) (\(shortcut)) — przytrzymaj, aby zobaczyć listę stron" } ?? "\(name) (\(shortcut))")
        .accessibilityLabel(name)
    }
}

/// Mavinci → Wstecz (⌘[) / Dalej (⌘]) — okno na pierwszym planie; okno bez obszaru (wiadomość, formularz) — wyłączone.
struct NavigationHistoryMenuItems: View {
    @ObservedObject var workspace: Workspace
    @ObservedObject var history: NavigationHistory
    let enabled: Bool

    var body: some View {
        Button("Wstecz") { history.go(-1) }
            .keyboardShortcut("[", modifiers: .command)
            .disabled(!enabled || workspace.editing || !history.canGoBack)
        Button("Dalej") { history.go(1) }
            .keyboardShortcut("]", modifiers: .command)
            .disabled(!enabled || workspace.editing || !history.canGoForward)
    }
}
