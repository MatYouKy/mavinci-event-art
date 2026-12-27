import SwiftUI
import AppKit

// MARK: Karta wydarzenia — natywnie 1:1 z `/crm/events/[id]` (`EventDetailPageClient`): nagłówek, zakładki według dostępu z bazy
// (te same reguły co CRM), Przegląd i Szczegóły natywnie, karta imprezy PDF generowana lokalnie. Zakładki, które nie są jeszcze
// przeniesione, pokazują dane wydarzenia (widok danych) i otwierają się w CRM. Karta z kopii na dysku, odświeżana po zmianie skrótu.

@MainActor struct EventCardView: View {
    let eventID: String
    var initialTab: String?
    @EnvironmentObject private var state: Workspace
    /// Nawigacja okna — bieżąca zakładka trafia do trasy karty (Wstecz wraca na tę samą zakładkę, u493).
    @EnvironmentObject private var nav: WindowNavigation
    @Environment(\.crmTheme) private var theme
    @State private var tab = "details"
    @State private var preview: NativePreview?
    @State private var removing = false
    @State private var duplicating = false

    var body: some View {
        EventCardContent(store: state.eventCards, eventID: eventID, tab: $tab, preview: $preview, removing: $removing, duplicating: $duplicating)
            .task(id: eventID) {
                if let initialTab { tab = initialTab }
                await state.eventCards.load(eventID)
            }
            // Ponowne otwarcie tej samej karty z innej zakładki (powiadomienie, link) — przejście do wskazanej zakładki.
            .onChange(of: initialTab) { if let initialTab { tab = initialTab } }
            .onChange(of: tab) { _, next in
                if nav.eventRoute?.id == eventID, nav.eventRoute?.tab != next { nav.eventRoute?.tab = next }
            }
            .onChange(of: state.refreshEventToken) { Task { await state.eventCards.load(eventID) } }
            .sheet(item: $preview) { NativeDocumentPreview(preview: $0) }
    }
}

@MainActor private struct EventCardContent: View {
    @ObservedObject var store: EventCardStore
    let eventID: String
    @Binding var tab: String
    @Binding var preview: NativePreview?
    @Binding var removing: Bool
    @Binding var duplicating: Bool
    @EnvironmentObject private var state: Workspace
    /// Nawigacja okna, w którym jest widok (inne okna mają własną).
    @EnvironmentObject private var nav: WindowNavigation
    @Environment(\.crmTheme) private var theme

    /// Przegląd jest domyślnie otwarty. Na stałe chowa go tylko przycisk „Przegląd” / ⌥⌘I (nowy klucz — dotychczas zapamiętane
    /// ukrycie, także samoczynne przy wąskim oknie, nie obowiązuje). Zwinięcie panelu przeciągnięciem lub przez system działa
    /// tylko w tej karcie — kolejne wydarzenie otwiera się z Przeglądem.
    @AppStorage("eventCard.overviewHidden") private var overviewHidden = false
    @State private var overviewCollapsed = false
    private var overviewShown: Bool { !overviewHidden && !overviewCollapsed }
    /// Strona panelu bocznego: Przegląd albo Rozliczenie i prowizje (zapamiętana na tym Macu).
    @AppStorage("eventCard.inspectorPage") private var inspectorPage = "overview"
    /// Szuflada „Wydruki” pod przyciskiem drukarki.
    @State private var printsShown = false
    /// „Edytuj” — zmiana nazwy eventu (`EventEditSheet`, jak `EventRenameModal` w CRM).
    @State private var editingEvent = false
    /// Pasek zakładek: ramki zakładek względem widocznej części paska, jego szerokość i szerokość całej karty.
    @State private var tabFrames: [String: CGRect] = [:]
    @State private var tabViewport: CGFloat = 0
    @State private var tabBarWidth: CGFloat = 0

    private var cached: CachedEventCard? { store.card(eventID) }
    private var flags: EventCardFlags? { cached?.page.flags }

    /// Zakładki w kolejności pracy sprzedawcy; pokrewne połączone w jedną z przełącznikiem (Oferta + Kalkulacje, Zespół +
    /// Podwykonawcy, Finanse + Podsumowanie). Przegląd jest panelem z boku karty, nie zakładką.
    struct TabGroup: Identifiable {
        var members: [EventCardTabInfo]
        var label: String
        var id: String { members.first?.id ?? "" }
        var symbol: String { members.first?.symbol ?? "circle" }
        func contains(_ tab: String) -> Bool { members.contains { $0.id == tab } }
    }
    static let tabOrder: [String] = ["details", "offer", "calculations", "contract", "correspondence", "equipment", "team", "subcontractors", "phases", "logistics",
                                     "agenda", "seller-arrangements", "finances", "summary", "tasks", "files", "history"]
    static let merged: [[String]] = [["offer", "calculations"], ["team", "subcontractors"], ["finances", "summary"]]
    static func groupLabel(_ ids: [String], _ fallback: String) -> String {
        if ids == ["offer", "calculations"] { return "Oferta i kalkulacje" }
        if ids == ["team", "subcontractors"] { return "Zespół i podwykonawcy" }
        if ids == ["finances", "summary"] { return "Rozliczenie" }
        return fallback
    }
    // MARK: Zakładki
    //
    // W obramowaniu, zawsze z ikoną i pełną nazwą (bez przycisku zamykania), szerokość według nazwy; aktywna w złotym akcencie
    // motywu. Pasek ma stałą wysokość. Gdy zakładki nie mieszczą się w oknie, po bokach pojawiają się strzałki ‹ › (przewijają
    // o widoczną szerokość) i lista wszystkich zakładek; wybrana zakładka sama wjeżdża w widok (także po ⌘⇧[ / ⌘⇧]).
    // Kolejność ustawia się przeciąganiem zakładek (albo z menu pod prawym przyciskiem) — zapamiętana na tym Macu osobno
    // dla każdego pracownika.

    @AppStorage("eventCard.tabOrder") private var tabOrderStore = ""
    private var orderKey: String { state.employee?.id ?? "-" }
    private var savedOrders: [String: [String]] {
        guard let data = tabOrderStore.data(using: .utf8), let all = try? JSONDecoder().decode([String: [String]].self, from: data) else { return [:] }
        return all
    }

    /// Zakładki w kolejności pracownika (nowe, których nie ma w zapisanej kolejności, na końcu w kolejności domyślnej).
    private func ordered(_ groups: [TabGroup]) -> [TabGroup] {
        guard let order = savedOrders[orderKey], !order.isEmpty else { return groups }
        let defaults = groups.map(\.id)
        return groups.sorted { lhs, rhs in
            let l = order.firstIndex(of: lhs.id) ?? 1000 + (defaults.firstIndex(of: lhs.id) ?? 0)
            let r = order.firstIndex(of: rhs.id) ?? 1000 + (defaults.firstIndex(of: rhs.id) ?? 0)
            return l < r
        }
    }

    private func saveOrder(_ ids: [String]) {
        var all = savedOrders
        all[orderKey] = ids.isEmpty ? nil : ids
        tabOrderStore = (try? JSONEncoder().encode(all)).flatMap { String(data: $0, encoding: .utf8) } ?? ""
    }

    private func moveTab(_ id: String, to target: Int, in groups: [TabGroup]) {
        var ids = groups.map(\.id)
        guard let from = ids.firstIndex(of: id) else { return }
        ids.remove(at: from)
        ids.insert(id, at: max(0, min(target, ids.count)))
        withAnimation(.easeInOut(duration: 0.15)) { saveOrder(ids) }
    }

    private static let tabSpace = "eventCardTabs"

    /// Zakładki nie mieszczą się w szerokości karty (liczone bez strzałek, więc strzałki nie „migają”).
    private func tabsOverflow(_ ids: [String]) -> Bool {
        guard tabBarWidth > 0, let first = ids.first.flatMap({ tabFrames[$0] }), let last = ids.last.flatMap({ tabFrames[$0] }) else { return false }
        return last.maxX - first.minX + 24 > tabBarWidth + 0.5
    }

    private func tabBar(_ groups: [TabGroup], _ selected: String, _ page: EventCardPage) -> some View {
        let ids = groups.map(\.id)
        let selectedID = groups.first { $0.contains(selected) }?.id
        let overflow = tabsOverflow(ids)
        let atStart = (ids.first.flatMap { tabFrames[$0] }?.minX ?? 0) >= -0.5
        let atEnd = (ids.last.flatMap { tabFrames[$0] }?.maxX ?? 0) <= tabViewport + 0.5
        return ScrollViewReader { proxy in
            HStack(spacing: 6) {
                if overflow {
                    tabArrow("chevron.left", "Przewiń zakładki w lewo", enabled: !atStart) {
                        // Ostatnia zakładka schowana z lewej staje przy prawej krawędzi — przesunięcie o widoczną szerokość.
                        guard let target = ids.last(where: { (tabFrames[$0]?.minX ?? 0) < -0.5 }) else { return }
                        withAnimation(.easeInOut(duration: 0.2)) { proxy.scrollTo(target, anchor: .trailing) }
                    }
                }
                ScrollView(.horizontal) {
                    HStack(spacing: 4) {
                        ForEach(Array(groups.enumerated()), id: \.element.id) { index, group in
                            tabItem(group, index: index, groups: groups, selected: selected, page: page)
                                .id(group.id)
                                .background(GeometryReader { geometry in
                                    Color.clear.preference(key: EventTabFramesKey.self, value: [group.id: geometry.frame(in: .named(Self.tabSpace))])
                                })
                        }
                    }
                    .padding(.horizontal, overflow ? 2 : 12).padding(.vertical, 5)
                }
                .scrollIndicators(.never)
                .coordinateSpace(.named(Self.tabSpace))
                .background(GeometryReader { geometry in
                    Color.clear.preference(key: EventTabViewportKey.self, value: geometry.size.width)
                })
                .onPreferenceChange(EventTabFramesKey.self) { frames in MainActor.assumeIsolated { tabFrames = frames } }
                .onPreferenceChange(EventTabViewportKey.self) { width in MainActor.assumeIsolated { tabViewport = width } }
                if overflow {
                    tabArrow("chevron.right", "Przewiń zakładki w prawo", enabled: !atEnd) {
                        // Pierwsza zakładka schowana z prawej staje przy lewej krawędzi.
                        guard let target = ids.first(where: { (tabFrames[$0]?.maxX ?? 0) > tabViewport + 0.5 }) else { return }
                        withAnimation(.easeInOut(duration: 0.2)) { proxy.scrollTo(target, anchor: .leading) }
                    }
                    tabList(groups, selectedID)
                }
            }
            .padding(.horizontal, overflow ? 10 : 0)
            .onAppear { if let selectedID { proxy.scrollTo(selectedID) } }
            .onChange(of: selectedID) { _, id in
                guard let id else { return }
                withAnimation(.easeInOut(duration: 0.2)) { proxy.scrollTo(id) }
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 38)
        .background(GeometryReader { geometry in
            Color.clear.preference(key: EventTabBarWidthKey.self, value: geometry.size.width)
        })
        .onPreferenceChange(EventTabBarWidthKey.self) { width in MainActor.assumeIsolated { tabBarWidth = width } }
        .background(theme.sidebar)
    }

    private func tabArrow(_ symbol: String, _ help: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)
        return Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 11, weight: .semibold))
                .frame(width: 26, height: 28)
                .background(Color.primary.opacity(0.04), in: shape)
                .overlay(shape.strokeBorder(Color.primary.opacity(0.16), lineWidth: 1))
                .contentShape(shape)
        }
        .buttonStyle(.plain)
        .foregroundStyle(enabled ? Color.primary.opacity(0.8) : Color.secondary.opacity(0.35))
        .disabled(!enabled)
        .help(help)
    }

    /// Lista wszystkich zakładek (gdy nie mieszczą się w pasku) — przejście bez przewijania.
    private func tabList(_ groups: [TabGroup], _ selectedID: String?) -> some View {
        let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)
        return Menu {
            Picker("Zakładki", selection: Binding(
                get: { selectedID ?? "" },
                set: { id in if let group = groups.first(where: { $0.id == id }) { tab = group.members.first?.id ?? tab } }
            )) {
                ForEach(groups) { group in Label(group.label, systemImage: group.symbol).tag(group.id) }
            }
            .pickerStyle(.inline)
            .labelsHidden()
        } label: {
            Image(systemName: "chevron.down")
        }
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .frame(width: 26, height: 28)
        .background(Color.primary.opacity(0.04), in: shape)
        .overlay(shape.strokeBorder(Color.primary.opacity(0.16), lineWidth: 1))
        .help("Wszystkie zakładki")
    }

    private func tabItem(_ group: TabGroup, index: Int, groups: [TabGroup], selected: String, page: EventCardPage) -> some View {
        let active = group.contains(selected)
        let symbol: String = group.id == "agenda" && page.flags?.isWeddingEvent == true ? "heart" : group.symbol
        let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)
        return Button { if !active { tab = group.members.first?.id ?? tab } } label: {
            HStack(spacing: 6) {
                Image(systemName: symbol).font(.system(size: 12, weight: active ? .semibold : .regular))
                Text(group.label).lineLimit(1).fixedSize()
            }
            .font(.system(size: 12, weight: active ? .semibold : .regular))
            .foregroundStyle(active ? theme.accent : Color.secondary)
            .padding(.horizontal, 12)
            .frame(height: 28)
            .background(active ? theme.accent.opacity(0.16) : Color.primary.opacity(0.04), in: shape)
            .overlay(shape.strokeBorder(active ? theme.accent : Color.primary.opacity(0.16), lineWidth: active ? 1.5 : 1))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .help(group.label)
        .draggable(group.id) {
            Label(group.label, systemImage: symbol).font(.system(size: 12, weight: .semibold))
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(theme.page, in: RoundedRectangle(cornerRadius: 6))
        }
        .dropDestination(for: String.self) { items, _ in
            guard let dragged = items.first, dragged != group.id, groups.contains(where: { $0.id == dragged }) else { return false }
            moveTab(dragged, to: index, in: groups)
            return true
        }
        .contextMenu {
            Button("Przesuń w lewo") { moveTab(group.id, to: index - 1, in: groups) }.disabled(index == 0)
            Button("Przesuń w prawo") { moveTab(group.id, to: index + 1, in: groups) }.disabled(index + 1 >= groups.count)
            Divider()
            Button("Przywróć domyślną kolejność zakładek") { withAnimation(.easeInOut(duration: 0.15)) { saveOrder([]) } }
                .disabled(savedOrders[orderKey] == nil)
        }
    }

    /// Skróty klawiszowe przełączania zakładek (niewidoczne przyciski).
    private func tabShortcuts(_ groups: [TabGroup], _ selected: String) -> some View {
        let index = groups.firstIndex { $0.contains(selected) } ?? 0
        let previous: String? = index > 0 ? groups[index - 1].members.first?.id : nil
        let next: String? = index + 1 < groups.count ? groups[index + 1].members.first?.id : nil
        return ZStack {
            Button("Poprzednia zakładka") { if let previous { tab = previous } }.keyboardShortcut("[", modifiers: [.command, .shift])
            Button("Następna zakładka") { if let next { tab = next } }.keyboardShortcut("]", modifiers: [.command, .shift])
            Button("Poprzednia zakładka") { if let previous { tab = previous } }.keyboardShortcut(.tab, modifiers: [.control, .shift])
            Button("Następna zakładka") { if let next { tab = next } }.keyboardShortcut(.tab, modifiers: .control)
        }
        .frame(width: 1, height: 1)
        .opacity(0)
        .accessibilityHidden(true)
    }

    static func isSettlement(_ group: TabGroup) -> Bool { group.members.contains { $0.id == "finances" || $0.id == "summary" } }

    static func groups(_ tabs: [EventCardTabInfo]) -> [TabGroup] {
        // Mavinci LIVE wyłączone w aplikacji na Maca (na razie niepotrzebne).
        let visible = tabs.filter { $0.id != "overview" && $0.id != "mavinci-live" }
        let known = visible.filter { tabOrder.contains($0.id) }.sorted { (tabOrder.firstIndex(of: $0.id) ?? 99) < (tabOrder.firstIndex(of: $1.id) ?? 99) }
        let ordered = known + visible.filter { !tabOrder.contains($0.id) }
        var result: [TabGroup] = []
        var used: Set<String> = []
        for tab in ordered where !used.contains(tab.id) {
            let family = merged.first { $0.contains(tab.id) } ?? [tab.id]
            let members = family.compactMap { id in ordered.first { $0.id == id } }
            members.forEach { used.insert($0.id) }
            let label: String = members.count > 1 ? groupLabel(members.map(\.id), tab.label) : tab.label
            result.append(TabGroup(members: members, label: label))
        }
        return result
    }

    var body: some View {
        Group {
            if let page = cached?.page {
                switch page.kind {
                case "full": full(page)
                case "salesColleague": EventSalesColleagueCard(page: page)
                default: EventRealizationWorkspace(store: store, eventID: eventID, page: page, tab: $tab)
                }
            } else if let error = store.errors[eventID] {
                ContentUnavailableView {
                    Label("Nie można otworzyć eventu", systemImage: "calendar.badge.exclamationmark")
                } description: { Text(error) } actions: {
                    Button("Spróbuj ponownie") { Task { await store.load(eventID) } }
                }
            } else {
                ProgressView("Pobieranie eventu…").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .navigationTitle(EventFields(raw: cached?.page.event ?? [:]).name.nonEmpty ?? cached?.page.realization?.object["name"]?.text.nonEmpty ?? "Event")
        .toolbar { toolbar }
        .sheet(isPresented: $editingEvent) { EventEditSheet(store: store, eventID: eventID).warehouseSheetStyle(state) }
        .confirmationDialog("Czy na pewno chcesz usunąć ten event?", isPresented: $removing, titleVisibility: .visible) {
            Button("Usuń", role: .destructive) { Task { await deleteEvent() } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("Event \"\(EventFields(raw: cached?.page.event ?? [:]).name)\" zostanie trwale usunięty wraz z całą historią, przypisaniami i plikami. Tej operacji nie można cofnąć.")
        }
        .confirmationDialog("Duplikuj event", isPresented: $duplicating, titleVisibility: .visible) {
            Button("Duplikuj") { Task { await duplicateEvent() } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("Czy chcesz zduplikować event \"\(EventFields(raw: cached?.page.event ?? [:]).name)\"? Zostaną skopiowane wszystkie dane podstawowe, ale NIE zostaną skopiowane: przypisani ludzie, pliki i dokumenty.")
        }
    }

    // MARK: Pasek narzędzi (akcje nagłówka CRM: Karta imprezy, Edytuj, Duplikuj, Usuń)
    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if let page = cached?.page, page.kind == "full", page.flags?.tabs.contains(where: { $0.id == "overview" }) == true || EventBillingText.available(page) {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    // Jawny wybór pracownika — zapamiętany na tym Macu.
                    overviewHidden = overviewShown
                    overviewCollapsed = false
                } label: { Label("Przegląd", systemImage: "sidebar.trailing") }
                    .help("Pokaż lub ukryj panel boczny: Przegląd (kroki realizacji, kontrola przed eventem, najważniejsze informacje) oraz Rozliczenie i prowizje (⌥⌘I)")
                    .keyboardShortcut("i", modifiers: [.command, .option])
            }
        }
        ToolbarItem(placement: .navigation) {
            Button { nav.eventRoute = nil } label: { Label("Wróć", systemImage: "chevron.left") }.help("Wróć do poprzedniego widoku")
        }
        ToolbarItemGroup(placement: .primaryAction) {
            if store.loading.contains(eventID) { ProgressView().controlSize(.small).help("Odświeżanie karty") }
            if cached != nil {
                // „Przygotowanie eventu” — kreator kroków (te same co w CRM), obok wydruków.
                if flags?.canEventManage == true || cached?.page.canPrintCard == true || cached?.page.kind == "realization" {
                    EventPreparationButton(store: store, eventID: eventID, tabs: Set((flags?.tabs ?? []).map(\.id)), openTab: { id in tab = id })
                        .environment(\.crmTheme, theme)
                }
                // Tablica eventu (u562): rysowanie na żywo z CRM i tabletem — istniejąca albo nowa, w osobnym oknie.
                Button {
                    guard let api = state.nativeAPI() else { return }
                    let workspace = state
                    Task {
                        do { try await WhiteboardWindows.showLinked(eventID: eventID, title: "Tablica eventu", api: api) }
                        catch { workspace.notice = (error as? NativeFailure)?.message ?? "Nie udało się otworzyć tablicy eventu." }
                    }
                } label: { Label("Tablica", systemImage: "pencil.and.scribble") }
                .help("Tablica eventu — rysowanie na spotkaniu, na żywo z CRM i tabletem")
                // Szuflada wydruków: karta imprezy na żądanie i dokumenty wygenerowane w wydarzeniu (według zakresu pracownika).
                Button { printsShown.toggle() } label: { Label("Drukuj", systemImage: "printer") }
                    .help("Wydruki: karta imprezy, oferty, kalkulacje, umowy, agenda, checklisty sprzętu (⌥⌘P)")
                    .keyboardShortcut("p", modifiers: [.command, .option])
                    .popover(isPresented: $printsShown, arrowEdge: .bottom) {
                        EventPrintDrawer(
                            store: store, eventID: eventID,
                            canPrintCard: cached?.page.canPrintCard == true || cached?.page.kind == "realization",
                            tabs: Set((flags?.tabs ?? []).map(\.id)),
                            printCard: { printsShown = false; Task { await printCard() } },
                            openTab: { id in printsShown = false; tab = id },
                            show: { file in
                                printsShown = false
                                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { preview = file }
                            })
                        .environment(\.crmTheme, theme)
                    }
            }
            Menu {
                if let flags {
                    if flags.canEventManage {
                        Button("Edytuj", systemImage: "square.and.pencil") { editingEvent = true }
                            .help("Zmień nazwę eventu (pozostałe pola — „Edytuj” przy polach w Szczegółach)")
                        Button("Duplikuj", systemImage: "plus.square.on.square") { duplicating = true }
                    }
                    if flags.showDetailsAction && flags.canEventManage && flags.tabs.contains(where: { $0.id == "details" }) {
                        Button("Zmień status", systemImage: "flag") { tab = "details" }.help("Status eventu — Szczegóły → Akcje")
                    }
                    if flags.isAdmin {
                        Divider()
                        Button("Usuń", systemImage: "trash", role: .destructive) { removing = true }
                    }
                }
                Divider()
                Button("Odśwież", systemImage: "arrow.clockwise") { Task { await store.load(eventID) } }
                Button("Otwórz w CRM", systemImage: "safari") { state.openCRM("/crm/events/\(eventID)?tab=\(tab)") }
            } label: { Label("Więcej", systemImage: "ellipsis.circle") }
        }
    }

    // MARK: Karta pełna
    private func full(_ page: EventCardPage) -> some View {
        let event = EventFields(raw: page.event ?? [:])
        let tabs = page.flags?.tabs ?? []
        let groups = ordered(Self.groups(tabs))
        let selected: String? = groups.contains(where: { $0.contains(tab) }) ? tab : (groups.first?.members.first?.id)
        let current = groups.first { group in selected.map { group.contains($0) } ?? false }
        let hasOverview = tabs.contains { $0.id == "overview" }
        let hasBilling = EventBillingText.available(page)
        let hasSidebar = hasOverview || hasBilling
        return VStack(alignment: .leading, spacing: 0) {
            header(page, event)
            if event["seller_confirmation_required"] == "true" && page.flags?.canViewSellerCorrespondence == true && event.status != "cancelled" {
                sellerBanner(event)
            }
            if let selected {
                // Zakładki jak w Finderze (nazwy zawsze widoczne, kolejność pracownika). ⌘⇧[ / ⌘⇧] i ⌃⇥ / ⌃⇧⇥ — poprzednia / następna.
                tabBar(groups, selected, page)
                    .frame(maxWidth: .infinity)
                    .background(tabShortcuts(groups, selected))
                if let current, current.members.count > 1, !Self.isSettlement(current) {
                    Picker("", selection: $tab) {
                        ForEach(current.members) { member in Text(member.label).tag(member.id) }
                    }
                    .pickerStyle(.segmented).labelsHidden().fixedSize()
                    .padding(.horizontal, 18).padding(.bottom, 4)
                }
                if let current, Self.isSettlement(current) {
                    // Finanse i podsumowanie jako jedna zakładka „Rozliczenie” (sekcje w kolejności przepływu pieniędzy).
                    EventSettlementWorkspace(store: store, eventID: eventID, members: Set(current.members.map(\.id)))
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                } else {
                    tabContent(selected, page, event).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
            } else {
                // Bez żadnej zakładki (zakres nie obejmuje danych wydarzenia) — jak komunikat w CRM.
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: "exclamationmark.shield").font(.title3).foregroundStyle(theme.accent)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Brak dostępu do danych tego eventu").font(.callout.weight(.medium))
                        Text("Twój zakres nie obejmuje danych tego eventu. Jeśli to pomyłka, poproś administratora o dostęp.")
                            .font(.callout).foregroundStyle(.secondary)
                    }
                }
                .padding(18).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
                .padding(18)
                Spacer()
            }
        }
        // Karta nie wymusza minimalnej szerokości: szerokie zakładki (Agenda, Sprzęt) nie mogą chować paska bocznego aplikacji
        // przy panelu Przegląd — treść dopasowuje się do miejsca, które zostaje (MacBook Air 13" i Pro 16").
        .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .inspector(isPresented: Binding(get: { hasSidebar && overviewShown }, set: { shown in
            guard hasSidebar else { return }
            if shown { overviewHidden = false; overviewCollapsed = false } else { overviewCollapsed = true }
        })) {
            sidebar(page, hasOverview: hasOverview, hasBilling: hasBilling)
                .inspectorColumnWidth(min: 300, ideal: 380, max: 560)
        }
    }

    /// Panel boczny: Przegląd i — dla osób z dostępem do rozliczenia — Rozliczenie i prowizje (przełącznik u góry panelu).
    @ViewBuilder private func sidebar(_ page: EventCardPage, hasOverview: Bool, hasBilling: Bool) -> some View {
        let billing = hasBilling && (inspectorPage == "billing" || !hasOverview)
        VStack(spacing: 0) {
            if hasOverview && hasBilling {
                Picker("", selection: $inspectorPage) {
                    Text("Przegląd").tag("overview")
                    Text("Rozliczenie").tag("billing")
                }
                .pickerStyle(.segmented).labelsHidden()
                .padding(.horizontal, 14).padding(.top, 10).padding(.bottom, 2)
                .help("Przegląd eventu albo rozliczenie: kto rozlicza, numer PO, wspólne rozliczenie, sprzedawcy i prowizje")
            }
            if billing {
                EventBillingPanel(store: store, eventID: eventID, page: page, navigate: { tab = $0 })
            } else {
                EventOverviewTab(store: store, eventID: eventID, page: page, navigate: { tab = $0 }, sidebar: true, title: !hasBilling)
            }
        }
    }

    private func header(_ page: EventCardPage, _ event: EventFields) -> some View {
        let canViewClient = page.flags?.canViewClient == true
        let creator = event.object("creator")
        let author = [creator["name"]?.text ?? "", creator["surname"]?.text ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Text(event.name).font(.title2.weight(.light)).textSelection(.enabled)
                let colors = EventLabels.statusColors(event.status)
                Text(EventLabels.status(event.status)).font(.caption.weight(.medium))
                    .padding(.horizontal, 8).padding(.vertical, 3).background(colors.background, in: Capsule()).foregroundStyle(colors.text)
                if !event.categoryName.isEmpty { WarehouseBadge(text: event.categoryName, color: CrmTheme.hex(event.categoryColor) ?? theme.accent) }
                if let badge = page.equipmentBadge { equipmentBadge(badge, canOpen: page.flags?.tabs.contains(where: { $0.id == "equipment" }) == true) }
            }
            WrapLine(spacing: 14) {
                ForEach(Self.headerLines(page, event, canViewClient: canViewClient, author: author), id: \.text) { line in
                    Label(line.text, systemImage: line.symbol)
                }
            }
            .font(.callout).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18).padding(.top, 14).padding(.bottom, 4)
    }

    /// Wiersz pod nazwą: termin, miejsce, klient wg typu (firma / osoba prywatna), kontakt, autor — jak nagłówek CRM.
    static func headerLines(_ page: EventCardPage, _ event: EventFields, canViewClient: Bool, author: String) -> [(text: String, symbol: String)] {
        var lines: [(text: String, symbol: String)] = [(EventCardText.dateRange(event), "calendar")]
        if let location = EventCardText.location(page, event) { lines.append((location, "mappin")) }
        if canViewClient {
            let type = event["client_type"]
            if type == "business" {
                let org = event.organization
                let name = org["alias"]?.text.nonEmpty ?? org["name"]?.text.nonEmpty ?? "Brak klienta"
                lines.append((name, "building.2"))
                if let contact = page.contact { lines.append(("Kontakt: " + EventCardText.contactName(contact), "person")) }
            } else if type == "individual" {
                if let contact = page.contact {
                    lines.append(("Klient: " + EventCardText.contactName(contact), "person"))
                } else {
                    lines.append(("Brak klienta", "person"))
                }
            }
        }
        if !author.isEmpty { lines.append(("Autor: " + author, "person.crop.circle")) }
        return lines
    }

    private func equipmentBadge(_ badge: EventEquipmentBadge, canOpen: Bool) -> some View {
        let chip = EventStepRules.chip(badge.tone)
        return Button { if canOpen { tab = "equipment" } } label: {
            Label(badge.label, systemImage: "shippingbox").font(.caption.weight(.medium))
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background(chip.0, in: Capsule()).foregroundStyle(chip.1)
                .contentShape(Capsule())
        }
        .buttonStyle(.plain).disabled(!canOpen)
        .help(canOpen ? "Otwórz zakładkę Sprzęt" : badge.label)
    }

    /// Wydarzenie z akceptacji oferty sprzedawcy — do przygotowania i osobnego potwierdzenia realizacji.
    private func sellerBanner(_ event: EventFields) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("OFERTA SPRZEDAWCY PRZYJĘTA — EVENT DO PRZYGOTOWANIA").font(.caption.weight(.medium)).foregroundStyle(CrmTheme.rgb(0xfde68a))
            Text("Event został utworzony przy akceptacji oferty. Uzupełnij harmonogram, zespół, agendę i logistykę, a następnie osobno potwierdź realizację.")
                .font(.callout).foregroundStyle(.secondary)
            if event["seller_schedule_pending"] == "true" {
                Text("Godziny są do ustalenia. Godzina 00:00 w kalendarzu jest wyłącznie oznaczeniem daty, nie ustalonym początkiem eventu.")
                    .font(.caption).foregroundStyle(CrmTheme.rgb(0xfde68a))
            }
            Button("Przygotowanie i potwierdzenie realizacji") { tab = "seller-arrangements" }
                .buttonStyle(.borderless).foregroundStyle(theme.accent)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(theme.accent.opacity(0.15), in: RoundedRectangle(cornerRadius: 8))
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(CrmTheme.rgb(0xfcd34d).opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
        .padding(.horizontal, 18).padding(.vertical, 6)
    }

    @ViewBuilder private func tabContent(_ id: String, _ page: EventCardPage, _ event: EventFields) -> some View {
        switch id {
        case "overview", "details": EventDetailsTab(store: store, eventID: eventID, page: page, navigate: { tab = $0 })
        case "team": EventTeamTab(store: store, eventID: eventID, page: page)
        case "phases": EventPhasesTab(store: store, eventID: eventID)
        case "equipment": EventEquipmentTab(store: store, eventID: eventID)
        case "logistics": EventLogisticsTab(store: store, eventID: eventID)
        case "files": EventFilesTab(store: store, eventID: eventID)
        case "subcontractors": EventSubcontractorsTab(store: store, eventID: eventID)
        case "offer": EventOfferTab(store: store, eventID: eventID)
        case "history": EventHistoryTab(store: store, eventID: eventID)
        case "summary": EventSettlementTab(store: store, eventID: eventID)
        case "finances": EventFinancesTab(store: store, eventID: eventID, navigate: { tab = $0 })
        case "seller-arrangements": EventSellerTab(store: store, eventID: eventID, navigate: { tab = $0 })
        case "correspondence": EventCorrespondenceTab(store: store, eventID: eventID)
        case "calculations": EventCalculationsTab(store: store, eventID: eventID)
        case "contract": EventContractTab(store: store, eventID: eventID, canViewAmounts: page.flags?.canViewValues == true)
        case "tasks": TasksBoardView(store: store.tasksStore(eventID), embedded: true).id("tasks-event-\(eventID)")
        case "agenda":
            if page.flags?.isWeddingEvent == true { EventWeddingCardTab(store: store, eventID: eventID) }
            else { EventAgendaTab(store: store, eventID: eventID) }
        default:
            LegacyEventTabView(eventID: eventID, tabID: id, wedding: page.flags?.isWeddingEvent == true).id("\(eventID)-\(id)")
        }
    }

    // MARK: Czynności
    private func printCard() async {
        await state.withPending(ChromePdfEngine.available ? "Generowanie karty imprezy…" : "Pobieranie karty imprezy…") {
            do {
                let url = try await state.printDocument(path: "/bridge/events/\(eventID)/card", fallbackName: "karta-imprezy.pdf")
                preview = NativePreview(name: url.lastPathComponent, data: try Data(contentsOf: url))
            } catch {
                state.error = store.failureText(error, "Nie udało się przygotować karty imprezy. Spróbuj ponownie.")
            }
        }
    }
    private func deleteEvent() async {
        guard let api = state.nativeAPI() else { return }
        var ok = false
        await state.withPending("Usuwanie…") {
            do { _ = try await api.post("/events", ["op": .string("delete"), "id": .string(eventID)]); ok = true; state.succeed("Event został usunięty") }
            catch { state.error = store.failureText(error, "Nie udało się usunąć eventu.") }
        }
        if ok { nav.eventRoute = nil; Task { await state.events.sync(force: true) } }
    }
    private func duplicateEvent() async {
        do {
            let data = try await store.detailsRun(eventID, "duplicate", [:], success: "Event został zduplikowany", pending: "Duplikowanie…")
            struct Reply: Decodable { let id: String }
            if let reply = try? JSONDecoder().decode(Reply.self, from: data) { state.showEvent(reply.id) }
        } catch {
            state.error = store.failureText(error, "Wystąpił błąd podczas duplikowania")
        }
    }
}

/// Teksty nagłówka i pól jak w CRM.
enum EventCardText {
    static func dateRange(_ event: EventFields) -> String {
        guard let start = event.start else { return "—" }
        let day = MeetingDates.format(start, "dd.MM.yyyy HH:mm")
        guard let end = event.end, end > start else { return day }
        if Calendar.current.isDate(start, inSameDayAs: end) { return "\(day)–\(MeetingDates.format(end, "HH:mm"))" }
        return "\(day) – \(MeetingDates.format(end, "dd.MM.yyyy HH:mm"))"
    }
    static func location(_ page: EventCardPage, _ event: EventFields) -> String? {
        if let location = page.location, let name = location["name"]?.text.nonEmpty {
            let city = location["city"]?.text ?? ""
            return city.isEmpty ? name : "\(name) — \(city)"
        }
        return event["location"].nonEmpty
    }
    static func client(_ page: EventCardPage, _ event: EventFields) -> String? {
        let org = event.organization
        if let label = org["alias"]?.text.nonEmpty ?? org["name"]?.text.nonEmpty { return label }
        if let contact = page.contact {
            let name = [contact["first_name"]?.text ?? "", contact["last_name"]?.text ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
            return name.nonEmpty ?? contact["full_name"]?.text.nonEmpty
        }
        return nil
    }
    static func contactName(_ contact: [String: JSONValue]) -> String {
        contact["full_name"]?.text.nonEmpty ?? "\(contact["first_name"]?.text ?? "") \(contact["last_name"]?.text ?? "")"
    }
    static func money(_ value: Double?) -> String {
        guard let value else { return "—" }
        return value.formatted(.currency(code: "PLN").locale(Locale(identifier: "pl_PL")))
    }
}

/// Podgląd sprzedaży kolegi (`EventSalesColleagueView`): termin, miejsce, kategoria, status, klient, kto sprzedał i sprzedane
/// usługi (bez cen) — tylko odczyt, dane z `get_event_sales_overview`.
@MainActor struct EventSalesColleagueCard: View {
    let page: EventCardPage
    @Environment(\.crmTheme) private var theme

    var body: some View {
        let overview = page.overview?.object ?? [:]
        let event = overview["event"]?.object ?? [:]
        let fallback = page.fallbackEvent?.object ?? [:]
        let name = event["name"]?.text.nonEmpty ?? fallback["name"]?.text.nonEmpty ?? "Event"
        let start = event["event_date"]?.text.nonEmpty ?? fallback["event_date"]?.text.nonEmpty
        let end = event["event_end_date"]?.text.nonEmpty ?? fallback["event_end_date"]?.text.nonEmpty
        let place = page.locationName?.nonEmpty ?? event["location"]?.text.nonEmpty ?? fallback["location"]?.text.nonEmpty
        let status = event["status"]?.text.nonEmpty ?? fallback["status"]?.text.nonEmpty
        let soldBy = (overview["sold_by"]?.array ?? []).map(\.text).filter { !$0.isEmpty }
        let products = (overview["products"]?.array ?? []).map(\.object)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(name).font(.title2.weight(.light))
                    HStack(spacing: 14) {
                        Label(Self.dateRange(start, end), systemImage: "calendar")
                        if let place { Label(place, systemImage: "mappin") }
                        if let status { statusPill(status) }
                    }
                    .font(.callout).foregroundStyle(.secondary)
                }
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text("Event innego sprzedawcy").font(.headline)
                        if let status { statusPill(status) }
                    }
                    Text("Termin jest zajęty przez sprzedaż innego sprzedawcy. Szczegóły, kwoty i dokumenty prowadzi sprzedawca.")
                        .font(.callout).foregroundStyle(.secondary)
                    Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 9) {
                        row("calendar", "Termin", Self.dateRange(start, end))
                        row("mappin", "Miejsce", place ?? "Brak lokalizacji")
                        row("tag", "Kategoria", event["category"]?.text.nonEmpty ?? "Bez kategorii")
                        row("person", "Klient", overview["client_name"]?.text.nonEmpty ?? "Nie podano")
                        row("person.badge.shield.checkmark", "Sprzedał(a)", soldBy.isEmpty ? "Nie ustalono" : soldBy.joined(separator: ", "))
                    }
                    Text("SPRZEDANE USŁUGI").font(.caption.weight(.semibold)).tracking(0.6).foregroundStyle(theme.accent).padding(.top, 6)
                    if products.isEmpty {
                        Text("Brak zaakceptowanej oferty z listą usług.").font(.callout).foregroundStyle(.secondary)
                    } else {
                        ForEach(Array(products.enumerated()), id: \.offset) { _, product in
                            Text(Self.productLabel(product)).font(.callout)
                                .padding(.horizontal, 10).padding(.vertical, 7).frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }
                .padding(16).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
                if let summary = page.accessSummary?.nonEmpty { Text(summary).font(.caption).foregroundStyle(.tertiary) }
            }
            .padding(18).frame(maxWidth: 900, alignment: .leading)
        }
    }

    private func statusPill(_ status: String) -> some View {
        let colors = EventLabels.statusColors(status)
        return Text(EventLabels.status(status)).font(.caption.weight(.medium))
            .padding(.horizontal, 8).padding(.vertical, 3).background(colors.background, in: Capsule()).foregroundStyle(colors.text)
    }
    private func row(_ symbol: String, _ label: String, _ value: String) -> some View {
        GridRow {
            Label(label, systemImage: symbol).foregroundStyle(.secondary)
            Text(value).textSelection(.enabled)
        }
    }
    /// „pt., …” → „piątek, 14 listopada 2026, 18:00–23:00” (`formatDateRange` z dniem tygodnia w pełnej formie).
    static func dateRange(_ start: String?, _ end: String?) -> String {
        guard let from = start.flatMap(MeetingDates.parse) else { return "Termin nieustalony" }
        let day = MeetingDates.format(from, "EEEE, d MMMM yyyy")
        let time = { (date: Date) in MeetingDates.format(date, "HH:mm") }
        guard let to = end.flatMap(MeetingDates.parse) else { return "\(day), \(time(from))" }
        if MeetingDates.calendar.isDate(to, inSameDayAs: from) { return "\(day), \(time(from))–\(time(to))" }
        return "\(day), \(time(from)) – \(MeetingDates.format(to, "d MMMM")), \(time(to))"
    }
    /// „Taniec w Chmurach × 2 szt.” (`salesOverviewProductLabel`).
    static func productLabel(_ product: [String: JSONValue]) -> String {
        let name = product["name"]?.text ?? ""
        guard case .number(let quantity) = product["quantity"] ?? .null, quantity != 1 else { return name }
        let text = (quantity.rounded() == quantity ? String(Int(quantity)) : String(quantity)).replacingOccurrences(of: ".", with: ",")
        let unit = product["unit"]?.text.nonEmpty.map { " \($0)" } ?? ""
        return "\(name) × \(text)\(unit)"
    }
}

// MARK: Pomiar paska zakładek karty wydarzenia

/// Ramki zakładek względem widocznej części paska (strzałki ‹ › i ich wyłączanie na krańcach).
private struct EventTabFramesKey: PreferenceKey {
    static let defaultValue: [String: CGRect] = [:]
    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue()) { $1 }
    }
}

/// Szerokość widocznej części paska zakładek (między strzałkami).
private struct EventTabViewportKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// Szerokość całego paska zakładek (czy zakładki się mieszczą).
private struct EventTabBarWidthKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}
