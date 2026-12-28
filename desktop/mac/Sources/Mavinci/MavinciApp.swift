import SwiftUI
import AppKit

@main struct MavinciApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    /// Pierwszy obszar roboczy w uchwycie (`WindowWorkspaces.swift`) — scena aplikacji nie obserwuje danych, więc zmiana w jednym
    /// oknie nie przelicza pozostałych; każde okno i każda karta ma własny obszar.
    @StateObject private var hub = WorkspaceHub()
    private var workspace: Workspace { hub.primary }
    var body: some Scene {
        // Okna obszaru roboczego — każde (także karta okna) z własnym obszarem: dane, stan sekcji i nawigacja; sesja i usługi
        // wspólne w pierwszym obszarze (`WindowWorkspaces.swift`).
        WindowGroup("Mavinci", id: "main") {
            WorkspaceWindow(primary: workspace)
        }
        .defaultSize(width: 1280, height: 800)
        .windowResizability(.contentMinSize)
        .commands { MavinciCommands(hub: hub) }
        WindowGroup("Wiadomość", id: "message", for: String.self) { $key in
            MessageWindowScene(key: key ?? "", fallback: workspace)
        }
        .defaultSize(width: 900, height: 780)
        // Formularze w osobnych oknach (`FormWindows.swift`): nowa wiadomość / odpowiedź / przekazanie, faktura i dokument spoza KSeF — zwykłe okna
        // macOS (skalowanie, przesuwanie, praca obok głównego okna); każdy rodzaj pamięta swój rozmiar i położenie. Formularz
        // działa w obszarze okna, z którego go otwarto.
        WindowGroup("Wiadomość e-mail", id: FormWindowKind.compose.rawValue, for: UUID.self) { $id in
            WorkspaceScene(workspace: workspace) {
                FormWindowHost(id: id).safeAreaInset(edge: .top, spacing: 0) { TestModeBanner() }
            }
        }
        .defaultSize(width: 900, height: 880)
        WindowGroup("Faktura", id: FormWindowKind.invoice.rawValue, for: UUID.self) { $id in
            WorkspaceScene(workspace: workspace) {
                FormWindowHost(id: id).safeAreaInset(edge: .top, spacing: 0) { TestModeBanner() }
            }
        }
        .defaultSize(width: 1120, height: 940)
        // Finanse → Wszystkie dokumenty → „Dodaj dokument spoza KSeF” (`Finance/ExternalDocumentWindow.swift`).
        WindowGroup("Dokument spoza KSeF", id: FormWindowKind.externalDocument.rawValue, for: UUID.self) { $id in
            WorkspaceScene(workspace: workspace) {
                FormWindowHost(id: id).safeAreaInset(edge: .top, spacing: 0) { TestModeBanner() }
            }
        }
        .defaultSize(width: 1280, height: 880)
        // Przycisk skanu na pasku okna i Mavinci → „Skanuj dokument…” (`Scanner/ScanWindow.swift`).
        WindowGroup("Skanuj dokument", id: FormWindowKind.scan.rawValue, for: UUID.self) { $id in
            WorkspaceScene(workspace: workspace) {
                FormWindowHost(id: id).safeAreaInset(edge: .top, spacing: 0) { TestModeBanner() }
            }
        }
        .defaultSize(width: 1080, height: 760)
        // Sygnet na pasku menu (jak dawne „Mavinci Reminders”): stan, wersja, pliki w Finderze, synchronizacja, wysyłka na Dysk
        // i nieprzeczytane — aplikacja działa w tle także bez okna (`Finder/BackgroundMode.swift`).
        MenuBarExtra {
            MenuBarStatusMenu(workspace: workspace)
        } label: {
            MenuBarLabel()
        }
        .menuBarExtraStyle(.menu)
        // Ustawienia (⌘,): Wygląd, Oprogramowanie, a w kompilacji deweloperskiej także Połączenie (`SettingsWindow.swift`).
        Settings {
            WorkspaceScene(workspace: workspace) {
                SettingsTabs(updater: workspace.updater).frame(width: 600, height: 460)
            }
        }
    }
}

/// Menu aplikacji dla okna na pierwszym planie: jego obszar roboczy (`focusedSceneObject` w `WorkspaceWindow`); gdy na pierwszym
/// planie jest okno bez obszaru (Ustawienia, wiadomość, formularz) — obszar ostatnio aktywnego okna.
@MainActor struct MavinciCommands: Commands {
    let hub: WorkspaceHub
    @FocusedObject private var focused: Workspace?
    var body: some Commands {
        // Plik → Nowe okno (⇧⌘N) / Nowa karta (⇧⌘T) — ⌘N zostaje dla „Nowe zadanie / spotkanie / wiadomość” w sekcjach.
        CommandGroup(replacing: .newItem) { WindowMenuItems(workspace: focused ?? hub.keyWorkspace) }
        CommandMenu("Mavinci") {
            // Wstecz (⌘[) / Dalej (⌘]) — strony okna na pierwszym planie (`NavigationHistory.swift`).
            let workspace = focused ?? hub.keyWorkspace
            NavigationHistoryMenuItems(workspace: workspace, history: workspace.activeNavigation.history, enabled: focused != nil)
            Divider()
            MavinciMenuItems(workspace: workspace)
        }
    }
}

/// Menu „Mavinci” — czynności obszaru okna na pierwszym planie.
struct MavinciMenuItems: View {
    @ObservedObject var workspace: Workspace
    var body: some View {
        Button("Odśwież dane") { Task { await workspace.refresh(); if workspace.screen == .messages { await workspace.messages.refresh() }; if workspace.screen == .meetings { await workspace.meetings.sync(force: true) }; if workspace.selection == .inquiries { await workspace.inquiries.sync(force: true) }; if workspace.selection == .tasks || workspace.screen == .myTasks { await workspace.myTasks.sync(force: true) }; if workspace.screen == .companyTasks { await workspace.companyTasks.sync(force: true) }; if workspace.selection == .contacts { await workspace.contacts.sync(force: true) }; if workspace.selection == .events { await workspace.events.sync(force: true) }; if workspace.screen == .team { await workspace.team.sync(force: true); if let id = workspace.team.openedID { await workspace.team.loadDetail(id) } }; if workspace.screen?.isWarehouse == true { await workspace.warehouse.sync(force: true); if workspace.screen == .warehouse, let id = workspace.warehouse.openedID { await workspace.warehouse.loadDetail(id) } } } }.keyboardShortcut("r").disabled(workspace.syncing || workspace.editing)
        Divider()
        Button("Dashboard") { workspace.switchSection(.day) }.keyboardShortcut("1")
        Button("Zapytania") { if workspace.employee?.canView(.inquiries) == true { workspace.switchSection(.inquiries) } }.keyboardShortcut("2")
        Button("Moje zadania") { if workspace.employee?.canView(.tasks) == true { workspace.switchSection(.tasks) } }.keyboardShortcut("3")
        Button("Eventy") { if workspace.employee?.canView(.events) == true { workspace.switchSection(.events) } }.keyboardShortcut("4")
        Button("Kalendarz") { if workspace.employee?.canView(.calendar) == true { workspace.switchSection(.calendar) } }.keyboardShortcut("5")
        Button("Kontakty") {workspace.switchSection(.contacts)}.keyboardShortcut("6")
        Button("Oferty") {workspace.switchSection(.offers)}.keyboardShortcut("7")
        Button("Przetargi") {workspace.switchSection(.tenders)}.keyboardShortcut("8")
        Button("Powiadomienia") {workspace.notificationsVisible.toggle()}.keyboardShortcut("9")
        Button("Komunikator") { workspace.toggleChat() }.keyboardShortcut("k", modifiers: [.command, .option]).disabled(workspace.employee == nil)
        // Skan (skaner, iPhone / iPad, schowek) zapisany w CRM albo na Macu — okno „Skanuj dokument” (`Scanner/ScanWindow.swift`).
        Button("Skanuj dokument…") { workspace.activeNavigation.documentScanShown = true }.disabled(workspace.employee == nil)
        Divider()
        // Ustawienia → Oprogramowanie (wersja, co nowego, instalacja) i sprawdzenie wersji.
        CheckUpdatesCommand(updater: workspace.updater, signedIn: workspace.employee != nil)
        Divider()
        // W trybie testowym „Wyloguj” kończy tryb i przywraca sesję administratora (`Workspace.logout`).
        Button(workspace.testMode == nil ? "Wyloguj" : "Wyjdź z trybu testowego") { Task { await workspace.logout() } }
            .disabled(workspace.loading || workspace.acting || workspace.testSwitching)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        // Uruchomienie przy logowaniu: praca w tle — sygnet na pasku menu, bez okna i bez ikony w Docku (`BackgroundMode`).
        let background = BackgroundMode.launchedAtLogin
        if background {
            NSApp.setActivationPolicy(.accessory)
        } else {
            NSApp.setActivationPolicy(.regular); NSApp.activate(ignoringOtherApps: true)
        }
        BackgroundMode.didFinishLaunching(inBackground: background)
        // Ikona z brandbooka zapamiętana przy poprzednim uruchomieniu — od razu w Docku, bez czekania na sieć.
        Task { @MainActor in BrandStore.applyCached() }
    }
    /// Zamknięcie okna nie kończy aplikacji — działa dalej w tle na pasku menu (synchronizacja, komunikator, pliki w Finderze,
    /// wysyłka na Dysk); ikona w Docku znika razem z ostatnim oknem. „Zakończ Mavinci” w menu.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    /// Zakończenie z niezapisaną wizualizacją — pytanie „Zapisać zmiany?”; w trakcie wysyłki na Dysk — pytanie i zapis kolejki
    /// (pliki wyślą się po ponownym uruchomieniu).
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        VisualizationsStore.confirmQuit() ?? BackgroundMode.shouldTerminate()
    }
    func applicationWillTerminate(_ notification: Notification) { MaterialsUploadJournal.flush() }
    /// Menu ikony w Docku: okna Mavinci (macOS dodaje je sam) i „Nowe okno” — jak w VS Code.
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()
        let item = NSMenuItem(title: "Nowe okno", action: #selector(newWindowFromDock(_:)), keyEquivalent: "")
        item.target = self
        menu.addItem(item)
        return menu
    }
    @objc private func newWindowFromDock(_ sender: Any?) {
        Task { @MainActor in WorkspaceHub.current?.newWindow() }
    }
}

struct RootView: View {
    @EnvironmentObject var state: Workspace
    @EnvironmentObject var native: NativeStore
    /// Nawigacja tego okna (sekcja, karta wydarzenia, panel powiadomień) — inne okna mają własną.
    @EnvironmentObject var nav: WindowNavigation
    @Environment(\.scenePhase) private var phase
    /// Dla paska upuszczania pod kartami (osobny widok AppKit w pasku tytułu — bez środowiska sceny).
    @Environment(\.openWindow) private var openWindow
    @State private var help = false
    /// Przycisk skanu na pasku okna: „Skanuj dokument”, „Zdjęcie lub skan z iPhone'a” i „Dokument spoza KSeF” — osobne okna (`FormWindows.swift`).
    @State private var scanRequest: ScanRequest?
    @State private var externalRequest: ExternalDocumentRequest?
    var body: some View {
        Group {
            if state.employee != nil {
                NavigationSplitView(columnVisibility: $nav.sidebarVisibility) {
                    Group {
                    if !state.navigation.isEmpty { CrmSidebar() }
                    else {
                    List(selection: $nav.selection) {
                        Section("Miejsce pracy") {
                            ForEach(state.modules.filter { $0 != .notifications }) { module in
                                HStack {
                                    Label(module.title, systemImage: module.symbol)
                                    Spacer()
                                    if module == .notifications && state.unread > 0 { Text("\(state.unread)").foregroundStyle(.secondary).monospacedDigit() }
                                }.contentShape(Rectangle()).tag(module).onTapGesture{state.switchSection(module)}
                            }
                        }
                    }
                    }
                    }
                    .navigationTitle("Mavinci")
                    .background(state.theme.sidebar)
                    .navigationSplitViewColumnWidth(min: 210, ideal: 235, max: 300)
                    .safeAreaInset(edge: .bottom) {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(state.employee?.displayName ?? "").font(.headline)
                            Label(state.offline ? "Kopia lokalna · tylko odczyt" : (state.syncing ? "Odświeżanie…" : "Połączono"), systemImage: state.offline ? "wifi.slash" : "checkmark.icloud")
                                .font(.caption).foregroundStyle(state.offline ? .orange : .secondary)
                            // Nowa wersja z `yarn dmg` — kliknięcie otwiera Ustawienia → Oprogramowanie (kroki instalacji).
                            SidebarUpdateBadge(updater: state.updater)
                            if state.compatibilityMode { Text("Pełne odświeżanie danych").font(.caption2).foregroundStyle(.secondary) }
                            HStack {
                                SettingsLink { Label("Ustawienia", systemImage: "gearshape") }.labelStyle(.iconOnly)
                                Button { help = true } label: { Label("Instrukcja i zakres", systemImage: "questionmark.circle") }.labelStyle(.iconOnly)
                                Spacer()
                                Button(state.testMode == nil ? "Wyloguj" : "Wyjdź z trybu") { Task { await state.logout() } }.disabled(state.acting || state.testSwitching)
                            }.buttonStyle(.borderless)
                        }.padding().crmBar()
                    }
                } detail: {
                    VStack(spacing: 0) {
                        if let route = nav.eventRoute { EventCardView(eventID: route.id, initialTab: route.tab).id(route.id) }
                        else if let item = nav.webItem { CrmWebPlaceholder(item: item).id(item.href) }
                        else if nav.selection == .calendar { NativeCalendarView() }
                        else if nav.selection == .tasks { TasksBoardView(store: state.myTasks).id("tasks-mine") }
                        else if nav.selection == .tenders { TendersView() }
                        else if nav.selection == .inquiries, state.employee?.canView(.inquiries) == true { InquiriesFunnelView(store: state.inquiries) }
                        else if nav.selection == .contacts, state.employee?.canView(.contacts) == true { ContactsView(store: state.contacts) }
                        else if nav.selection == .events, state.employee?.canView(.events) == true { EventsListView(store: state.events) }
                        else if nav.selection == .day { DashboardView() }
                        else if nav.selection == .offers, state.employee?.canView(.offers) == true { OffersView(store: state.offers) }
                        else if let module = nav.selection, state.employee?.canView(module) == true { RecordsView(module: module).id(module) }
                        else if nav.screen == .messages { MessagesView() }
                        else if nav.screen == .meetings { MeetingsView(store: state.meetings) }
                        else if nav.screen == .companyTasks { TasksBoardView(store: state.companyTasks).id("tasks-company") }
                        else if nav.screen == .myTasks { TasksBoardView(store: state.myTasks).id("tasks-mine") }
                        else if nav.screen == .team { TeamView(store: state.team) }
                        else if nav.screen == .warehouse { WarehouseView(store: state.warehouse) }
                        else if nav.screen == .kits { KitsView(store: state.warehouse) }
                        else if nav.screen == .cables { CablesView(store: state.warehouse) }
                        else if nav.screen == .rental { RentalView(store: state.warehouse) }
                        else if nav.screen == .clientRentals { ClientRentalsView(store: state.clientRentals) }
                        else if nav.screen == .purchases { PurchasesView(store: state.purchases) }
                        else if nav.screen == .connectors { ConnectorsView(store: state.warehouse) }
                        else if nav.screen == .warehouseCategories { WarehouseCategoriesView(store: state.warehouse) }
                        else if nav.screen == .contracts { ContractsView(store: state.contracts) }
                        else if nav.screen == .contractTemplates { ContractTemplatesView(store: state.contracts) }
                        else if nav.screen == .products { ProductsView(store: state.products) }
                        else if nav.screen == .offerTemplates { OfferTemplatesView() }
                        else if nav.screen == .priceLists { PriceListsView() }
                        else if nav.screen == .brochures { BrochuresView() }
                        else if nav.screen == .sellers { SellersView(store: state.sellers) }
                        else if nav.screen == .fleet { FleetView(store: state.fleet) }
                        else if nav.screen == .timeTracking { TimeTrackingView(store: state.timeTracking) }
                        else if nav.screen == .databases { CustomDatabasesView(store: state.databases) }
                        else if nav.screen == .locations { LocationsView(store: state.locations) }
                        else if nav.screen == .website { WebsiteView(store: state.website) }
                        else if nav.screen == .campaigns { MailCampaignsView(store: state.mailCampaigns) }
                        else if nav.screen == .socialMedia { SocialMediaView(store: state.social) }
                        else if nav.screen == .portfolio { PortfolioView(store: state.portfolio) }
                        else if nav.screen == .articles { ArticlesView(store: state.articles) }
                        else if nav.screen == .presentations { ShowcaseView(store: state.showcase) }
                        else if nav.screen == .visualizations { VisualizationsView(store: state.visualizations) }
                        else if nav.screen == .whiteboards { WhiteboardsView() }
                        else if nav.screen == .weekly { WeeklyView() }
                        else if nav.screen == .screens { ScreensView() }
                        else if nav.screen == .materials { DriveView(store: state.drive, materials: state.materials) }
                        else if nav.screen == .finance { FinanceView(store: state.finance, bank: state.finance.bank) }
                        else { ContentUnavailableView("Wybierz sekcję", systemImage: "sidebar.left") }
                    }
                    // `minHeight: 0` — minimalna wysokość ekranu sekcji nie wymusza wysokości okna (`.contentMinSize`): treść wyższa od okna
                    // zostaje przycięta u dołu, zamiast powiększać okno ponad ekran i przesuwać w górę całą zawartość z paskiem bocznym.
                    .frame(maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .top)
                    .background(state.theme.page)
                    // Wysyłka plików na Dysk w tle — panel w prawym dolnym rogu, obok przycisku komunikatora; okno działa normalnie.
                    .overlay(alignment: .bottomTrailing) {
                        MaterialsUploadPanel(uploads: state.materials.uploader).padding(.trailing, 86).padding(.bottom, 20)
                    }
                    // Komunikator (jak widżet czatu w CRM) — przycisk i panel w prawym dolnym rogu; panel powiadomień go przykrywa.
                    .overlay(alignment: .bottomTrailing) { ChatWidgetHost(store: state.chat) }
                    .overlay {
                        if nav.notificationsVisible {
                            GeometryReader { available in
                                ZStack(alignment:.trailing){
                                    Color.black.opacity(0.12).contentShape(Rectangle()).onTapGesture{nav.notificationsVisible=false}
                                    NotificationsDrawer().frame(width:min(480,max(300,available.size.width-28)),height:available.size.height)
                                        .shadow(color:.black.opacity(0.16),radius:18,x:-6,y:0).transition(.move(edge:.trailing))
                                }.frame(width:available.size.width,height:available.size.height)
                            }
                        }
                    }
                    .overlay {
                        // Wskaźnik zapisu w oknie, w którym zaczęła się czynność — pozostałe okna działają dalej.
                        if let text = state.pending ?? (state.acting ? "Zapisywanie…" : nil), state.showsBusy(in: nav) {
                            PendingOverlay(text: text, progress: state.pending == nil ? nil : state.pendingProgress,
                                           detail: state.pending == nil ? nil : state.pendingDetail)
                        }
                    }
                    .overlay { SnackbarHost() }
                    .overlay {
                        // Przeciąganie pozycji paska bocznego — upuszczenie poza paskiem pod kartami niczego nie otwiera (`NavigationDrag.swift`).
                        if state.navDrag != nil { NavDropContentShield().transition(.opacity) }
                    }
                    // Pasek „W tej karcie” / „W nowej karcie” / „W nowym oknie” tuż pod kartami — tylko podczas przeciągania.
                    .background(NavDropAccessory(workspace: state, nav: nav, openWindow: openWindow, visible: state.navDrag != nil))
                    .animation(.easeOut(duration: 0.15), value: state.navDrag != nil)
                    // „Stan systemu i jakość danych” (powiadomienie o awarii integracji, `/crm/settings/system-health`).
                    .sheet(isPresented: $nav.systemHealthShown) {
                        SystemHealthView()
                            .environmentObject(state).environmentObject(nav).environment(\.crmTheme, state.theme).tint(state.theme.accent)
                    }
                    // Mavinci → „Skanuj dokument…” i przycisk skanu → „Skanuj dokument…” — okno skanu z wyborem miejsca zapisu (CRM albo ten Mac).
                    .onChange(of: nav.documentScanShown) { _, shown in
                        guard shown else { return }
                        nav.documentScanShown = false
                        scanRequest = ScanRequest(scanner: true)
                    }
                    .formWindow(item: $scanRequest, kind: .scan) { request in ScanWindow(request: request, drive: state.drive) }
                    .formWindow(item: $externalRequest, kind: .externalDocument) { request in
                        ExternalDocumentWindow(request: request, store: state.finance.bank)
                    }
                    // „Mianuj sprzedawcą” (karta i lista kontaktów, osoby organizacji) — kreator w tym oknie.
                    .sheet(item: $nav.sellerAppointment) { preset in
                        NewSellerWizard(store: state.sellers, preset: preset) { result in state.sellerAppointed(result) }
                            .environmentObject(state).environmentObject(nav).environment(\.crmTheme, state.theme).tint(state.theme.accent)
                    }
                    .toolbar {
                        // Wstecz / Dalej — poprzednia i następna strona okna (przytrzymanie — lista stron; ⌘[ / ⌘]).
                        ToolbarItemGroup(placement: .navigation) {
                            NavigationHistoryButton(history: nav.history, direction: -1)
                            NavigationHistoryButton(history: nav.history, direction: 1)
                        }
                        ToolbarItemGroup(placement: .primaryAction) {
                            // Skan i zdjęcie dokumentu (skaner, iPhone / iPad) zapisane w CRM albo na Macu; dokument spoza KSeF. Ikona skanu
                            // (dokument w wizjerze) zamiast „+”: „+” na paskach dodaje rekordy w sekcjach, a tu chodzi o skan / zdjęcie.
                            Menu {
                                Button { scanRequest = ScanRequest(scanner: true) } label: { Label("Skanuj dokument…", systemImage: "doc.viewfinder") }
                                Button { scanRequest = ScanRequest(scanner: false) } label: { Label("Zdjęcie lub skan z iPhone'a…", systemImage: "iphone") }
                                if state.finance.companies.contains(where: \.canManage) {
                                    Divider()
                                    Button { externalRequest = ExternalDocumentRequest() } label: { Label("Dokument spoza KSeF…", systemImage: "doc.badge.plus") }
                                }
                            } label: {
                                Label("Skanuj lub zrób zdjęcie", systemImage: "doc.viewfinder")
                            }
                            .menuIndicator(.hidden)
                            .help("Skanuj dokument skanerem albo zrób zdjęcie iPhone'em i zapisz w CRM albo na Macu; dodaj dokument spoza KSeF")
                            .accessibilityLabel("Skanuj lub zrób zdjęcie dokumentu")
                            if state.chat.available { ChatToolbarButton(store: state.chat, nav: nav) }
                            Button {
                                withAnimation(.easeInOut(duration:0.18)){nav.notificationsVisible.toggle()}
                            } label: {
                                ZStack(alignment: .topTrailing) {
                                    Image(systemName: "bell")
                                    if state.unread > 0 {
                                        Text(state.unread > 99 ? "99+" : "\(state.unread)")
                                            .font(.system(size: 8, weight: .bold)).padding(3)
                                            .background(.red, in: Capsule()).foregroundStyle(.white).offset(x: 9, y: -8)
                                    }
                                }.frame(width: 28, height: 26)
                            }.help("Powiadomienia: \(state.unread) nieprzeczytanych").accessibilityLabel("Powiadomienia")
                        }
                        ToolbarItem(placement: .primaryAction) {
                            Button { Task { await state.refresh(); if nav.screen == .messages { await state.messages.refresh() }; if nav.screen == .meetings { await state.meetings.sync(force: true) }; if nav.selection == .inquiries { await state.inquiries.sync(force: true) }; if nav.selection == .tasks || nav.screen == .myTasks { await state.myTasks.sync(force: true) }; if nav.screen == .companyTasks { await state.companyTasks.sync(force: true) }; if nav.screen == .sellers { await state.sellers.load() }; if nav.screen == .fleet { await state.fleet.load(); if let id = state.fleet.openedID { await state.fleet.loadDetail(id) } }; if nav.screen == .clientRentals { await state.clientRentals.load(); if let id = state.clientRentals.openedID { await state.clientRentals.loadDetail(id) } }; if nav.screen == .purchases { await state.purchases.load() }; if nav.screen == .timeTracking { await state.timeTracking.reloadVisible() }; if nav.screen == .databases { await state.databases.load(); if let id = state.databases.openedID { await state.databases.loadDetail(id) } }; if nav.screen == .locations { await state.locations.load(); if let id = state.locations.openedID { await state.locations.loadDetail(id) } }; if nav.screen == .website { await state.website.refreshVisible() }; if nav.screen == .campaigns { await state.mailCampaigns.load(); if let id = state.mailCampaigns.selectedID { await state.mailCampaigns.loadRecipients(id) } }; if nav.screen == .socialMedia { await state.social.load(); if let id = state.social.openedPostID { await state.social.loadDetail(id) }; if state.social.tab == .library { await state.social.loadLibrary() }; if state.social.tab == .comments { await state.social.loadComments(postID: nil) }; if state.social.tab == .stats { await state.social.loadStats() } }; if nav.screen == .portfolio { await state.portfolio.load(); if let id = state.portfolio.openedID { await state.portfolio.loadDetail(id) } }; if nav.screen == .presentations { await state.showcase.load(); if let id = state.showcase.openedID { await state.showcase.loadDetail(id) } }; if nav.screen == .visualizations { if let id = state.visualizations.openedID { await state.visualizations.loadDetail(id, keepItems: true) } else { await state.visualizations.load() } }; if nav.screen == .materials { await state.drive.refresh(quiet: false); if state.drive.section == .materials { await state.materials.refresh(quiet: false) } }; if nav.screen == .finance { await state.finance.sync(force: true) }; if nav.selection == .contacts { await state.contacts.sync(force: true) }; if nav.selection == .events { await state.events.sync(force: true) }; if nav.screen == .team { await state.team.sync(force: true); if let id = state.team.openedID { await state.team.loadDetail(id) } }; if nav.screen?.isWarehouse == true { await state.warehouse.sync(force: true); if nav.screen == .warehouse, let id = state.warehouse.openedID { await state.warehouse.loadDetail(id) } } } } label: { Label("Odśwież", systemImage: "arrow.clockwise") }
                                .disabled(state.syncing || state.acting || state.editing)
                        }
                        ToolbarItem(placement: .primaryAction) { if state.syncing { ProgressView().controlSize(.small) } }
                    }
                }
            } else if state.windowOpening {
                // Okno kolejnego obszaru (`WindowWorkspaces.swift`) przed przejęciem sesji — bez ekranu logowania w międzyczasie.
                VStack(spacing: 12) {
                    ProgressView().controlSize(.large)
                    Text("Otwieranie okna…").font(.headline)
                }.frame(maxWidth: .infinity, maxHeight: .infinity).background(state.theme.page)
            } else if state.testSwitching {
                // Wyjście z trybu testowego — sesja administratora wraca z pęku kluczy (bez ekranu logowania w międzyczasie).
                VStack(spacing: 12) {
                    ProgressView().controlSize(.large)
                    Text("Powrót do Twojego widoku…").font(.headline)
                }.frame(maxWidth: .infinity, maxHeight: .infinity).background(state.theme.page)
            } else { LoginView() }
        }
        // Tryb testowy „widok jako” — pasek z „Wyjdź z trybu” zawsze na górze, na środku okna (`TestMode/TestMode.swift`).
        .safeAreaInset(edge: .top, spacing: 0) { TestModeBanner() }
        .sheet(isPresented: $help) { HelpView() }
        // Historia stron okna (Wstecz / Dalej) — obserwacja nawigacji i sekcji tego okna.
        .onAppear { nav.history.attach(workspace: state, nav: nav) }
        // Sprawdzanie nowej wersji aplikacji — raz na uruchomienie, w pierwszym obszarze (kolejne okna dzielą jego aktualizacje).
        .task { if !state.isSecondary { state.updater.start() } }
        .onChange(of: nav.selection) { _, next in
            if next != nil { nav.nativeSet = nil; nav.webItem = nil; nav.screen = nil }
            if let route = nav.eventRoute, next != route.origin { nav.eventRoute = nil }
        }
        .onOpenURL { url in
            guard url.scheme == "mavinci" else { return }
            // Widżety na pulpicie (`Widgets/WidgetBridge.swift`): cały widżet — „Moje zadania” (`mavinci://tasks`), kalendarz
            // (`mavinci://calendar`), Spotkania (`mavinci://meetings`) albo Wydarzenia (`mavinci://events`); pozycja — event,
            // spotkanie, zadanie, zapytanie albo kontakt (`mavinci://<rodzaj>/<id>`).
            if url.host == "tasks" { state.inWindow(nav) { state.showMyTasks() }; return }
            if url.host == "calendar" { state.inWindow(nav) { state.showCalendarFromWidget() }; return }
            if url.host == "meetings" { state.inWindow(nav) { state.showMeetingsFromWidget() }; return }
            if url.host == "events" { state.inWindow(nav) { state.showEventsFromWidget() }; return }
            guard let id=url.pathComponents.last,UUID(uuidString:id) != nil else {return}
            // Adres otwiera się w oknie, które go otrzymało.
            state.inWindow(nav) {
                if url.host == "event" {state.showEvent(id)}
                else if url.host == "meeting" {state.showMeeting(id)}
                else if url.host == "task" {state.showTask(id)}
                else if url.host == "inquiry" {state.showInquiryWorkspace(id)}
                else if url.host == "contact" {state.showContact(id)}
            }
        }
        .onChange(of: phase) { _, next in
            // Powrót do okna — odświeżenie jego obszaru (pomija, gdy poprzednie zaczęło się przed chwilą).
            if next == .active { Task { await state.refreshIfIdle(after: 10) } }
        }
        // Komunikator (wspólny dla okien): rozmowy, połączenie na żywo i powiadomienia po zalogowaniu (raz na pracownika,
        // niezależnie od liczby okien).
        .task(id: state.employee?.id) { await state.chat.start() }
        .task(id: state.employee?.id) {
            while !Task.isCancelled && state.employee != nil {
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
                if phase == .active { await state.refreshIfIdle(after: 50) }
            }
        }
    }
}
struct MessageBar: View {
    let text: String
    let warning: Bool
    let dismiss: () -> Void
    var body: some View {
        HStack(alignment: .top) {
            Image(systemName: warning ? "exclamationmark.triangle" : "checkmark.circle")
            Text(text).textSelection(.enabled)
            Spacer()
            Button(action: dismiss) { Image(systemName: "xmark") }.buttonStyle(.plain).accessibilityLabel("Zamknij komunikat")
        }.font(.callout).padding(12).background(warning ? Color.orange.opacity(0.12) : Color.green.opacity(0.1))
    }
}

struct LoginView: View {
    @EnvironmentObject var state: Workspace
    @State private var email = ""
    @State private var password = ""
    var body: some View {
        VStack(spacing: 22) {
            Image(nsImage: NSApp.applicationIconImage).resizable().interpolation(.high).frame(width: 96, height: 96).accessibilityHidden(true)
            Text("Mavinci").font(.largeTitle.bold())
            Text("Twoje miejsce pracy").foregroundStyle(.secondary)
            if !state.connection.valid {
                #if DEBUG
                ConnectionView()
                #else
                Text("Ta kopia Mavinci nie ma wbudowanego połączenia z serwerem. Pobierz aktualny instalator: CRM → Dysk → Programy.")
                    .font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center)
                #endif
            } else {
                Form {
                    TextField("Adres e-mail", text: $email).textContentType(.username)
                    SecureField("Hasło", text: $password).textContentType(.password)
                }.formStyle(.grouped).frame(height: 130)
                if let error = state.error { Text(error).font(.callout).foregroundStyle(.red).textSelection(.enabled) }
                Button("Zaloguj się") {
                    Task { await state.login(email: email, password: password); password = "" }
                }.buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || password.isEmpty || state.loading)
                if state.loading { ProgressView().controlSize(.small) }
                Text("Użyj konta pracownika z CRM. Zakres danych wynika z jego aktualnych uprawnień.").font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
            }
        }.padding(36).frame(maxWidth: 540).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

#if DEBUG
/// Połączenie — tylko kompilacja deweloperska (Mavinci-Dev): zainstalowana aplikacja ma je wbudowane w program
/// (`EmbeddedConnection.swift`) i nie pokazuje go nigdzie.
struct ConnectionView: View {
    @EnvironmentObject var state: Workspace
    @State private var draft = Connection()
    @State private var saving = false
    var body: some View {
        Form {
            Section("Połączenie") {
                Picker("Źródło danych", selection: $draft.provider) {
                    Text("Supabase").tag(Connection.Provider.supabase)
                    Text("Własny serwer").tag(Connection.Provider.server)
                }
                TextField("Adres serwera", text: $draft.url)
                if draft.provider == .supabase { SecureField("Publiczny klucz aplikacji", text: $draft.publicKey) }
                if !draft.valid { Text("Wymagany jest adres HTTPS i klucz publiczny. Dla lokalnego serwera dopuszczalny jest HTTP na localhost.").font(.caption).foregroundStyle(.secondary) }
                if draft.provider == .server { Text("Własny serwer wymaga interfejsu /api/native/v1 opisanego w dokumentacji projektu. Samo wpisanie adresu nie uruchamia migracji danych.").font(.caption).foregroundStyle(.secondary) }
            }.disabled(!state.canConfigure || saving)
            if state.canConfigure {
                Button(saving ? "Zapisywanie…" : "Zapisz połączenie") {
                    saving = true
                    Task { await state.configure(draft); saving = false }
                }.disabled(!draft.valid || saving || state.acting || state.syncing)
                Text("Zmiana połączenia wyloguje konto i usunie jego lokalną kopię.").font(.caption).foregroundStyle(.secondary)
            } else {
                Text("Zmienne połączenia zmienia administrator po zalogowaniu. Pierwszą konfigurację aplikacji przygotowuje osoba instalująca.").font(.callout).foregroundStyle(.secondary)
            }
            if let error = state.error { Text(error).foregroundStyle(.red).font(.callout) }
        }.formStyle(.grouped).padding().onAppear { draft = state.connection }
    }
}
#endif

struct HelpView: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Praca w Mavinci na Macu").font(.title2.bold())
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Wybierz sekcję z paska bocznego. Listy zajmują całą wysokość od pierwszego wejścia; szczegóły są po prawej przy odpowiedniej szerokości, a w mniejszym oknie w modalu. Kontakty pochodzą wyłącznie z CRM — aplikacja nie odczytuje prywatnej książki adresowej urządzenia. Edycja kontaktu wymaga contacts_manage i jest sprawdzana również przez bazę.")
                    Text("Moje zadania to Kanban: Do zrobienia, W trakcie, Do sprawdzenia i Zakończone. Kliknięcie otwiera szczegóły. Przeciągnij kartę do innej kolumny lub użyj menu Przenieś do; zapis wymaga internetu i aktualnej wersji rekordu.")
                    Text("Kalendarz i Eventy używają wspólnego zakresu uprawnień i tego samego zbioru eventów. Kolorowe obramowanie wpisu odpowiada kategorii w CRM. Eventy i oferty domyślnie pomijają przeszłe i zamknięte rekordy; zaznacz Pokaż również ukryte lub Szukaj również w ukrytych, aby je odnaleźć. Filtr nie rozszerza uprawnień do danych.")
                    Text("Przetargi domyślnie pokazują aktywne sprawy. Na liście są ocena dopasowania, zamawiający i czas do terminu. Szczegóły zawierają dane jak modal CRM oraz obserwowanie, opiekuna, utworzenie zapytania, notatki, status i ocenę manualną. Starsze i ukryte pozycje włączysz filtrem.")
                    Text("⌘R odświeża dane, ⌘1 otwiera Mój dzień, ⌘2 zapytania, ⌘3 zadania. W Moich zadaniach ⌘N tworzy prywatne zadanie, a ⌘E edytuje zaznaczone.")
                    Text("Wstecz i Dalej: strzałki na pasku okna, ⌘[ i ⌘] albo boczne przyciski myszy wracają do poprzednio otwartej strony (sekcja, karta wydarzenia, kontaktu, oferty, zapytania, pracownika…) i z powrotem — bez ponownego przechodzenia ścieżki. Przytrzymaj strzałkę, aby wybrać stronę z listy. Każde okno i karta ma własną historię.")
                    Text("Okna i karty: Plik → Nowe okno (⇧⌘N) albo Nowa karta (⇧⌘T) otwiera bieżącą sekcję obok; prawy przycisk na pozycji paska bocznego albo na evencie w liście: Otwórz w nowym oknie / w nowej karcie; menu ikony Mavinci w Docku: lista okien i Nowe okno. Każde okno i każda karta ma własny stan — sekcję, podsekcję (np. Finansów), otwarty rekord i filtry — więc praca w jednym oknie nie zmienia drugiego i go nie spowalnia. Karta przeciągnięta z paska kart do osobnego okna zachowuje swój stan. Zapis w jednym oknie widać w drugim po odświeżeniu (co minutę, po przejściu do okna, ⌘R). Wylogowanie zamyka pozostałe okna. Karty obsługujesz jak w Finderze (Widok → Pokaż pasek kart, Okno → Scal wszystkie okna).")
                    Text("Zapytania: przejmij nieprzypisaną sprawę, zapisz wykonany kontakt lub odłóż przypomnienie o godzinę. Po wykonaniu kontaktu możesz wybrać termin kolejnego działania. Ostateczne uprawnienia sprawdza baza danych.")
                    Text("Zadania: twórz prywatne zadania, zmieniaj tytuł, opis, priorytet, termin i etap. Zapis wymaga połączenia. Konflikt zmian wymaga odświeżenia; formularz zachowuje wpisany tekst.")
                    Text("Bez internetu ostatnia zapisana kopia jest dostępna tylko do odczytu przez maksymalnie 24 godziny od pełnego udanego odświeżenia. Po powrocie do aplikacji uprawnienia są sprawdzane ponownie. Wylogowanie usuwa kopię i lokalną sesję.")
                    Text("Zakres pierwszej wersji").font(.headline)
                    Text("Eventy mają pełną stronę z zakładkami. Możesz edytować dane i istniejące etapy, prowadzić agendę i zadania, dodawać osoby, odpowiadać na zaproszenia, planować oczekujące koszty, oznaczać załadunek oraz dodawać i otwierać pliki. Dostępne działania realizacji wynikają z uprawnień w bazie. Poszczególne zakładki wskazują pozostałe do wdrożenia czynności; pełna obsługa ofert, umów, kalkulacji, faktur, logistyki i edytora Mavinci LIVE nie jest jeszcze gotowa.")
                    Text("Dzwonek powiadomień jest u góry po prawej, obok odświeżania. Event otworzysz zaznaczeniem wiersza listy albo z kalendarza; przycisk Wróć przywraca listę.")
                    Text("Kalendarz pokazuje eventy, własne i zaproszone spotkania oraz terminy otwartych zapytań. Połącz z Kalendarzem Apple pozwala wybrać kalendarz i ręcznie zapisać lub zaktualizować kopię eventów i spotkań. Apple nie przekazuje prywatnych wpisów do CRM. Uprawnienia kalendarza nadajesz dopiero po kliknięciu przycisku. Wylogowanie z CRM nie usuwa kopii zapisanej w Apple.")
                    Text("Dzwonek otwiera panel powiadomień po prawej. Możesz oznaczyć pojedynczy wpis lub wszystkie jako przeczytane. Otwórz sprawę przechodzi do konkretnego zadania, zapytania, eventu i obsługiwanej zakładki, kontaktu, oferty, przetargu lub spotkania, także gdy rekord jest schowany przez domyślne filtry. Sprawy bez gotowej sekcji natywnej są wyraźnie oznaczone.")
                    Text("Synchronizacja przyrostowa wymaga migracji native_workspace_sync w Supabase. Przed jej wdrożeniem aplikacja pobiera pełne listy i pokazuje informację „Pełne odświeżanie danych”.")
                }.textSelection(.enabled)
            }
            HStack { Spacer(); Button("Gotowe") { dismiss() }.keyboardShortcut(.defaultAction) }
        }.padding(28).frame(width: 650, height: 610)
    }
}
