import AppKit
import Combine
import CoreServices
import ServiceManagement
import SwiftUI
@preconcurrency import UserNotifications

// MARK: Praca w tle — jak OneDrive
//
// Mavinci działa cały czas, także bez okna: sygnet na pasku menu, synchronizacja danych, komunikator z powiadomieniami,
// „Mavinci” w Finderze i wysyłka plików na Dysk. Ikona w Docku jest tylko wtedy, gdy na ekranie jest okno Mavinci
// (także zminimalizowane); po zamknięciu ostatniego okna aplikacja zostaje na pasku menu.
//
// - Start z systemem: „Uruchamiaj przy logowaniu” (pasek menu) jest domyślnie włączone — raz, w aplikacji z folderu Aplikacje.
//   Uruchomiona przy logowaniu Mavinci startuje w tle: bez okna i bez ikony w Docku; sesja wraca z pęku kluczy.
// - Synchronizacja w tle (`start`): bez okna dane odświeżają się co ~5 minut (po wybudzeniu Maca — od razu), Finder dostaje
//   sygnał zmian co 5 minut, komunikator i aktualizacje działają jak przy otwartym oknie.
// - Wysyłka na Dysk: zamknięcie okna (także kolejnego okna lub karty) jej nie przerywa; postęp i „Przerwij wysyłkę” są na pasku
//   menu, wynik — w powiadomieniu macOS, gdy nie widać go w oknie. Kolejka jest zapisana na Macu (`MaterialsUploadJournal`):
//   zakończenie aplikacji, wylogowanie z macOS albo wyłączenie Maca nie gubi plików — wysyłka rusza po ponownym uruchomieniu.
// Opis: `desktop/mac/README.md` („Praca w tle”), `docs/mac-background.md`.

@MainActor enum BackgroundMode {
    // MARK: Uruchomienie

    /// Aplikację uruchomił macOS przy logowaniu (Rzeczy otwierane podczas logowania). Odczyt tylko w `applicationDidFinishLaunching`.
    static var launchedAtLogin: Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent, event.eventID == AEEventID(kAEOpenApplication) else { return false }
        return event.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue == OSType(keyAELaunchedAsLogInItem)
    }

    /// Start w tle (przy logowaniu): pierwsze okno, które macOS otwiera na starcie, zamyka się od razu.
    private(set) static var startedInBackground = false
    private static var launchWindowHandled = false
    private static var launchDeadline = Date.distantPast
    /// Okno pierwszego obszaru przy starcie w tle — ukrywane jeszcze przed pokazaniem (`WorkspaceWindowReader`, `Workspace.attach`).
    static var hidesLaunchWindow: Bool { startedInBackground && !launchWindowHandled && Date() < launchDeadline }

    static func didFinishLaunching(inBackground: Bool) {
        startedInBackground = inBackground
        launchDeadline = Date().addingTimeInterval(6)
        installObservers()
        enableLaunchAtLoginOnce()
        guard inBackground, let primary = WorkspaceHub.current?.primary, let window = primary.activeNavigation.window else { return }
        // Okno podpięte jeszcze przed tą chwilą — zamyka się teraz; pełny ekran („Otwieraj na pełnym ekranie”) dostanie okno
        // otwarte później przez użytkownika.
        launchWindowHandled = true
        LaunchFullScreen.rearm()
        closeQuietly(window)
    }

    /// `Workspace.attach`: pierwsze okno pierwszego obszaru przy starcie w tle nie pokazuje się (sesja, synchronizacja i komunikator
    /// działają w tle; okno otwiera „Otwórz Mavinci” na pasku menu albo kliknięcie Mavinci w Aplikacjach).
    static func takeLaunchWindow(_ window: NSWindow) -> Bool {
        guard hidesLaunchWindow else { return false }
        launchWindowHandled = true
        closeQuietly(window)
        return true
    }

    /// Okno obszaru roboczego tuż po utworzeniu — przy starcie w tle niewidoczne do podpięcia (bez mignięcia na ekranie).
    static func prepare(_ window: NSWindow) {
        if hidesLaunchWindow { window.alphaValue = 0 }
    }

    private static func closeQuietly(_ window: NSWindow) {
        window.alphaValue = 0
        Task { @MainActor [weak window] in
            guard let window else { return }
            window.close()
            window.alphaValue = 1
        }
    }

    // MARK: Okno

    /// Akcja otwierania okien z widoku sygnetu na pasku menu — gdy pierwszy obszar nie zapamiętał jeszcze własnej (start w tle).
    private static var rememberedOpen: OpenWindowAction?
    static func remember(_ open: OpenWindowAction) {
        if rememberedOpen == nil { rememberedOpen = open }
    }

    /// „Otwórz Mavinci” (pasek menu, powiadomienie): okno na wierzch — albo nowe, gdy aplikacja działa w tle bez okna.
    static func showMainWindow(using fallback: OpenWindowAction? = nil) {
        launchWindowHandled = true
        if NSApp.isHidden { NSApp.unhide(nil) }
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        if let window = workspaceWindow() {
            bringForward(window)
        } else if let open = WorkspaceHub.current?.primary.openWindowAction ?? fallback ?? rememberedOpen {
            open(id: "main")
        }
        // Okno nie powstało — ikona w Docku znika po chwili.
        scheduleDockUpdate(after: 3)
    }

    /// Okno obszaru (rozmowa z powiadomienia) — jego własne, a gdy go nie ma — okno Mavinci.
    static func show(_ workspace: Workspace) {
        guard let window = workspace.activeNavigation.window, window.isVisible || window.isMiniaturized else {
            showMainWindow()
            return
        }
        launchWindowHandled = true
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        bringForward(window)
    }

    private static func bringForward(_ window: NSWindow) {
        if window.alphaValue == 0 { window.alphaValue = 1 }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
    }

    /// Okno obszaru roboczego na ekranie: ostatnio aktywne, okno pierwszego obszaru albo dowolne okno „main”.
    private static func workspaceWindow() -> NSWindow? {
        let primary = WorkspaceHub.current?.primary
        let known = [primary?.keyWorkspace?.activeNavigation.window, primary?.activeNavigation.window].compactMap { $0 }
        if let window = known.first(where: { $0.isVisible || $0.isMiniaturized }) { return window }
        return NSApp.windows.first { window in
            window.identifier?.rawValue.hasPrefix("main") == true && window.canBecomeMain && (window.isVisible || window.isMiniaturized)
        }
    }

    // MARK: Ikona w Docku

    private static var observers: [NSObjectProtocol] = []
    private static var dockTask: Task<Void, Never>?
    /// Wylogowanie z macOS, ponowne uruchomienie lub wyłączenie Maca — zamknięcie bez pytania.
    private static var poweringOff = false
    /// Mac wybudzony — odświeżenie w tle przy najbliższym przebiegu.
    private static var woke = false

    private static func installObservers() {
        guard observers.isEmpty else { return }
        let center = NotificationCenter.default
        for name in [NSWindow.didBecomeKeyNotification, NSWindow.didBecomeMainNotification, NSWindow.didDeminiaturizeNotification] {
            observers.append(center.addObserver(forName: name, object: nil, queue: .main) { _ in
                Task { @MainActor in Self.updateDock() }
            })
        }
        // Zamykane okno jest jeszcze na ekranie — sprawdzenie chwilę później.
        observers.append(center.addObserver(forName: NSWindow.willCloseNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in Self.scheduleDockUpdate(after: 0.4) }
        })
        let system = NSWorkspace.shared.notificationCenter
        observers.append(system.addObserver(forName: NSWorkspace.willPowerOffNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in Self.poweringOff = true }
        })
        observers.append(system.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in Self.woke = true }
        })
    }

    private static func scheduleDockUpdate(after seconds: Double) {
        dockTask?.cancel()
        dockTask = Task { @MainActor in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            Self.updateDock()
        }
    }

    /// Ikona w Docku tylko z oknem Mavinci na ekranie (także zminimalizowanym); bez okien — tylko sygnet na pasku menu.
    /// Ukryta aplikacja (⌘H) zostaje w Docku — stamtąd się ją pokazuje.
    private static func updateDock() {
        guard !NSApp.isHidden else { return }
        let shown = NSApp.windows.contains { window in
            !(window is NSPanel) && window.styleMask.contains(.titled) && window.level == .normal && window.alphaValue > 0
                && (window.isVisible || window.isMiniaturized)
        }
        let policy: NSApplication.ActivationPolicy = shown ? .regular : .accessory
        if NSApp.activationPolicy() != policy { NSApp.setActivationPolicy(policy) }
    }

    // MARK: Synchronizacja w tle

    private static var loop: Task<Void, Never>?
    private static var lastFinderSignal = Date()

    /// Praca w tle od startu aplikacji (`WorkspaceHub`): sesja z pęku kluczy, komunikator, aktualizacje, wznowienie wysyłki na Dysk,
    /// odświeżanie danych bez okna i sygnał zmian dla Findera.
    static func start(_ primary: Workspace) {
        guard loop == nil else { return }
        loop = Task { @MainActor [weak primary] in
            try? await Task.sleep(for: .seconds(3))
            while !Task.isCancelled {
                guard let primary else { return }
                await Self.tick(primary)
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    private static func tick(_ primary: Workspace) async {
        // Tryb testowy („widok jako”) działa w jednym oknie — bez pracy w tle.
        guard primary.testMode == nil else { return }
        guard primary.employee != nil else {
            // Start w tle: okno zamknęło się przed odtworzeniem sesji — sesja z pęku kluczy (bez niej — logowanie w oknie).
            if primary.windowFree, !primary.loading, hasStoredSession(primary) { await primary.restore() }
            return
        }
        // Wszystko poniżej działa raz na sesję albo samo pilnuje częstotliwości — przy otwartym oknie nic się nie dubluje.
        await primary.chat.start()
        primary.updater.start()
        primary.materials.resumePendingUploads()
        if Date().timeIntervalSince(lastFinderSignal) >= 300 {
            lastFinderSignal = Date()
            FinderDomain.signal()
        }
        // Bez okna pierwszego obszaru albo przy pracy w innej aplikacji: dane co ~5 minut (po wybudzeniu Maca — od razu);
        // w aktywnym oknie odświeża samo okno (co minutę).
        if primary.windowFree || !NSApp.isActive {
            let wake = woke
            woke = false
            await primary.refreshIfIdle(after: wake ? 30 : 270)
        }
    }

    private static func hasStoredSession(_ primary: Workspace) -> Bool {
        guard primary.connection.valid else { return false }
        return (try? Vault.read("session-\(primary.connection.identity)")) != nil
    }

    // MARK: Wysyłka na Dysk po zamknięciu okna

    private struct Kept {
        let workspace: Workspace
        let watch: AnyCancellable
    }
    private static var kept: [ObjectIdentifier: Kept] = [:]

    /// `Workspace.shutdown`: zamknięte okno (albo karta) kolejnego obszaru w trakcie wysyłki na Dysk — obszar zostaje w pamięci
    /// do końca wysyłki (wspólna sesja pierwszego obszaru); postęp — na pasku menu, wynik — w powiadomieniu macOS.
    static func keepUploading(_ workspace: Workspace) {
        let key = ObjectIdentifier(workspace)
        guard workspace.materials.uploading, kept[key] == nil else { return }
        let watch = workspace.materials.$uploading.sink { uploading in
            guard !uploading else { return }
            Task { @MainActor in
                // Po serii jeszcze odświeżenie folderu i komunikat — obszar zwalniany chwilę później.
                try? await Task.sleep(for: .seconds(30))
                if Self.kept[key]?.workspace.materials.uploading == false { Self.kept[key] = nil }
            }
        }
        kept[key] = Kept(workspace: workspace, watch: watch)
    }

    /// Wylogowanie i tryb testowy: koniec wysyłek z zamkniętych okien.
    static func cancelKeptUploads() {
        for item in kept.values { item.workspace.materials.cancelUploads() }
    }

    /// „Przerwij wysyłkę” na pasku menu — wszystkie wysyłki (okna, zamknięte okna).
    static func cancelUploads() {
        for store in BackgroundActivity.shared.uploadingStores { store.cancelUploads() }
    }

    // MARK: Zakończenie aplikacji

    private enum QuitChoice { case background, quit, cancel }
    /// Zamykanie trwa (wysyłki są przerywane, kolejka zapisana na Macu) — bez powiadomień i sprzątania plików z przeciągania.
    private(set) static var quitting = false

    /// `applicationShouldTerminate`: w trakcie wysyłki na Dysk — pytanie („Wysyłaj w tle” zamyka okna, aplikacja zostaje na pasku
    /// menu), potem zapis kolejki i przerwanie wysyłek; pozostałe pliki wyślą się po ponownym uruchomieniu. Wylogowanie z macOS,
    /// wyłączenie Maca i instalacja aktualizacji — bez pytania.
    static func shouldTerminate() -> NSApplication.TerminateReply {
        if quitting { return .terminateCancel }
        let stores = BackgroundActivity.shared.uploadingStores
        guard !stores.isEmpty else {
            MaterialsUploadJournal.flush()
            return .terminateNow
        }
        let restarting = WorkspaceHub.current?.primary.updater.phase == .restarting
        if !poweringOff && !restarting {
            switch askBeforeQuit() {
            case .background:
                closeWindows()
                return .terminateCancel
            case .cancel:
                return .terminateCancel
            case .quit:
                break
            }
        }
        quitting = true
        MaterialsUploadJournal.freeze()
        for store in stores { store.cancelUploads() }
        let wait: TimeInterval = poweringOff ? 3 : 5
        Task { @MainActor in
            // Plik w drodze: wpis na serwerze jest usuwany (`cancelUpload`) — najwyżej kilka sekund.
            let deadline = Date().addingTimeInterval(wait)
            while Date() < deadline, stores.contains(where: { $0.uploading }) { try? await Task.sleep(for: .milliseconds(100)) }
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    private static func askBeforeQuit() -> QuitChoice {
        let left = BackgroundActivity.shared.uploads.map { max(0, $0.total - $0.finished) } ?? 0
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "Trwa wysyłka na Dysk"
        alert.informativeText = "Do wysłania: \(files(left)). Mavinci może wysyłać dalej w tle — okna się zamkną, a aplikacja zostanie na pasku menu. Jeśli zakończysz Mavinci teraz, wysyłka wznowi się po następnym uruchomieniu."
        alert.addButton(withTitle: "Wysyłaj w tle")
        alert.addButton(withTitle: "Zakończ")
        alert.addButton(withTitle: "Anuluj").keyEquivalent = "\u{1b}"
        switch alert.runModal() {
        case .alertFirstButtonReturn: return .background
        case .alertSecondButtonReturn: return .quit
        default: return .cancel
        }
    }

    /// „Wysyłaj w tle”: zamykają się okna obszaru roboczego i wiadomości (formularze z niezapisaną treścią zostają).
    private static func closeWindows() {
        for window in NSApp.windows where window.isVisible || window.isMiniaturized {
            guard let id = window.identifier?.rawValue, id.hasPrefix("main") || id.hasPrefix("message") else { continue }
            window.performClose(nil)
        }
    }

    // MARK: Powiadomienia

    /// Wynik wysyłki na Dysk w powiadomieniu macOS — gdy nie widać go w oknie (okno zamknięte, praca w innej aplikacji).
    static func uploadsFinished(_ workspace: Workspace, done: Int, failed: Int, skipped: Int) {
        guard !quitting else { return }
        var parts = ["Wgrano: \(files(done))"]
        if skipped > 0 { parts.append("pominięto duplikaty: \(skipped)") }
        if failed > 0 { parts.append("nie udało się: \(files(failed))") }
        let title = failed > 0 ? "Wysyłka na Dysk — nie wszystkie pliki" : "Wysyłka na Dysk zakończona"
        announce(title: title, body: parts.joined(separator: " · "), for: workspace)
    }

    /// Powiadomienie macOS tylko wtedy, gdy obszar nie ma okna albo pracujesz w innej aplikacji (w oknie widać komunikat).
    static func announce(title: String, body: String, for workspace: Workspace) {
        guard workspace.windowNavigations.isEmpty || !NSApp.isActive else { return }
        guard Bundle.main.bundleURL.pathExtension == "app", Bundle.main.bundleIdentifier != nil else { return }
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.threadIdentifier = "materials-uploads"
        center.add(UNNotificationRequest(identifier: "materials-uploads", content: content, trigger: nil))
    }

    /// „1 plik”, „2 pliki”, „5 plików”.
    static func files(_ count: Int) -> String {
        let units = count % 10
        let tens = count % 100
        let word = count == 1 ? "plik" : ((2...4).contains(units) && !(12...14).contains(tens) ? "pliki" : "plików")
        return "\(count) \(word)"
    }

    // MARK: Uruchamianie przy logowaniu

    private static let launchAtLoginDefaultKey = "background.launchAtLoginDefault"

    /// „Uruchamiaj przy logowaniu” domyślnie włączone — raz, w aplikacji z folderu Aplikacje (nie z instalatora DMG ani z katalogu
    /// kompilacji); wyłączenie na pasku menu zostaje na stałe.
    private static func enableLaunchAtLoginOnce() {
        #if !DEBUG
        let defaults = UserDefaults.standard
        guard !defaults.bool(forKey: launchAtLoginDefaultKey) else { return }
        let path = Bundle.main.bundleURL.standardizedFileURL.path
        guard path.hasPrefix("/Applications/") || path.hasPrefix(NSHomeDirectory() + "/Applications/") else { return }
        defaults.set(true, forKey: launchAtLoginDefaultKey)
        if SMAppService.mainApp.status != .enabled { try? SMAppService.mainApp.register() }
        #endif
    }
}

// MARK: Stan pracy w tle na pasku menu

/// Wysyłka na Dysk ze wszystkich okien (także zamkniętych) i nieprzeczytane w komunikatorze — dla sygnetu i menu na pasku menu.
@MainActor final class BackgroundActivity: ObservableObject {
    static let shared = BackgroundActivity()

    struct Uploads: Equatable {
        /// Wysłane i pominięte duplikaty (jak w panelu wysyłki) / wszystkie pliki serii.
        var finished: Int
        var total: Int
        /// Plik w drodze z postępem.
        var current: String?
    }

    @Published private(set) var uploads: Uploads?
    /// Nieprzeczytane w komunikatorze (`ChatStore`) — kropka przy sygnecie (licznik w Docku nie jest widoczny bez okna).
    @Published var chatUnread = 0

    private struct Watch {
        weak var store: MaterialsStore?
        let sink: AnyCancellable
    }
    private var watches: [ObjectIdentifier: Watch] = [:]

    /// Seria wysyłki w Materiałach (`MaterialsStore.runUploads`) — postęp co sekundę.
    func watch(_ store: MaterialsStore) {
        let key = ObjectIdentifier(store)
        guard watches[key]?.store == nil else { return }
        let sink = store.uploader.$batch
            .throttle(for: .seconds(1), scheduler: DispatchQueue.main, latest: true)
            .sink { [weak self] _ in Task { @MainActor in self?.recount() } }
        watches[key] = Watch(store: store, sink: sink)
        recount()
    }

    /// Materiały, które teraz wysyłają pliki.
    var uploadingStores: [MaterialsStore] {
        watches.values.compactMap { $0.store }.filter { $0.uploading }
    }

    private func recount() {
        var finished = 0
        var total = 0
        var current: String?
        for (key, watch) in watches {
            guard let store = watch.store, let batch = store.uploader.batch, batch.running || store.uploading else {
                watches[key] = nil
                continue
            }
            total += batch.rows.count
            finished += batch.rows.filter { $0.status == .done || $0.status == .skipped }.count
            if current == nil, let row = batch.rows.first(where: { $0.status == .uploading }) {
                let percent = row.size > 0 ? Int(min(100, row.sent * 100 / row.size)) : 0
                current = "\(row.name) — \(percent)%"
            }
        }
        let next = total > 0 ? Uploads(finished: finished, total: total, current: current) : nil
        if next != uploads { uploads = next }
    }

    /// Sygnet: strzałka — trwa wysyłka na Dysk, kropka — nieprzeczytane wiadomości w komunikatorze.
    var icon: NSImage {
        if uploads != nil { return MenuBarSignet.uploading }
        if chatUnread > 0 { return MenuBarSignet.unread }
        return MenuBarSignet.image
    }
}

/// Sygnet na pasku menu ze stanem pracy w tle.
struct MenuBarLabel: View {
    @ObservedObject private var activity = BackgroundActivity.shared
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        Image(nsImage: activity.icon)
            .renderingMode(.template)
            .accessibilityLabel(activity.uploads != nil ? "Mavinci — wysyłanie na Dysk" : (activity.chatUnread > 0 ? "Mavinci — nieprzeczytane wiadomości" : "Mavinci"))
            .task { BackgroundMode.remember(openWindow) }
    }
}

extension MenuBarSignet {
    /// Sygnet ze strzałką w kółku (prawy dolny róg) — trwa wysyłka na Dysk.
    static let uploading: NSImage = badged { context in
        let circle = NSRect(x: 10, y: 0, width: 8, height: 8)
        context.compositingOperation = .clear
        NSBezierPath(ovalIn: circle.insetBy(dx: -1.2, dy: -1.2)).fill()
        context.compositingOperation = .sourceOver
        NSBezierPath(ovalIn: circle).fill()
        // Strzałka w górę wycięta w kółku.
        context.compositingOperation = .clear
        let arrow = NSBezierPath()
        arrow.move(to: NSPoint(x: 14, y: 6.6))
        arrow.line(to: NSPoint(x: 16.2, y: 4.2))
        arrow.line(to: NSPoint(x: 14.7, y: 4.2))
        arrow.line(to: NSPoint(x: 14.7, y: 1.5))
        arrow.line(to: NSPoint(x: 13.3, y: 1.5))
        arrow.line(to: NSPoint(x: 13.3, y: 4.2))
        arrow.line(to: NSPoint(x: 11.8, y: 4.2))
        arrow.close()
        arrow.fill()
        context.compositingOperation = .sourceOver
    }

    /// Sygnet z kropką (prawy górny róg) — nieprzeczytane wiadomości w komunikatorze.
    static let unread: NSImage = badged { context in
        let dot = NSRect(x: 12, y: 12, width: 6, height: 6)
        context.compositingOperation = .clear
        NSBezierPath(ovalIn: dot.insetBy(dx: -1.2, dy: -1.2)).fill()
        context.compositingOperation = .sourceOver
        NSBezierPath(ovalIn: dot).fill()
    }

    private static func badged(_ badge: @escaping (NSGraphicsContext) -> Void) -> NSImage {
        let base = image
        let result = NSImage(size: NSSize(width: 18, height: 18), flipped: false) { rect in
            base.draw(in: rect)
            guard let context = NSGraphicsContext.current else { return true }
            context.saveGraphicsState()
            NSColor.black.setFill()
            badge(context)
            context.restoreGraphicsState()
            return true
        }
        result.isTemplate = true
        result.accessibilityDescription = "Mavinci"
        return result
    }
}

// MARK: Kolejka wysyłki na Dysk zapisana na Macu

/// Pliki czekające na wysyłkę i plik w drodze ze wszystkich okien — zaszyfrowane na dysku (jak kopie danych), osobno dla konta.
/// Zakończenie aplikacji, wylogowanie z macOS albo wyłączenie Maca w trakcie wysyłki nie gubi plików: po następnym uruchomieniu
/// wysyłka rusza dalej (`MaterialsStore.resumePendingUploads`). „Przerwij wysyłkę” i wylogowanie z Mavinci kolejkę czyszczą.
@MainActor enum MaterialsUploadJournal {
    struct Entry: Codable {
        var path: String
        var dirs: [String]
        var parent: String?
        var replaceID: String?
        var replaceVersion: Int?
        var company: String
        var companyName: String
        /// Kopia z przeciągania (katalog tymczasowy) — usuwana po wysłaniu.
        var temporary: Bool
    }

    private struct Part {
        let namespace: String
        let entries: [Entry]
    }

    private static var parts: [ObjectIdentifier: Part] = [:]
    /// Kolejka z poprzedniego uruchomienia (do wznowienia) — wczytana przed pierwszym zapisem w tej przestrzeni.
    private static var leftovers: [String: [Entry]] = [:]
    private static var dirty: Set<String> = []
    /// Przestrzenie z niepustą kolejką na dysku (po opróżnieniu kolejki — zapis pustej listy, klucz w pęku kluczy zostaje).
    private static var stored: Set<String> = []
    private static var saveTask: Task<Void, Never>?
    /// Zamykanie aplikacji: kolejka zapisana, kolejne zmiany (przerywane wysyłki) jej nie czyszczą.
    private static var frozen = false
    private static let dropRoot = PortfolioDrop.folder().standardizedFileURL.path

    private static func file(_ namespace: String) -> SealedFile<[Entry]> {
        SealedFile(namespace: "materials-uploads-\(namespace)")
    }

    private static func loadLeftovers(_ namespace: String) {
        guard leftovers[namespace] == nil else { return }
        let saved = (try? file(namespace).load()) ?? []
        leftovers[namespace] = saved
        if !saved.isEmpty { stored.insert(namespace) }
    }

    /// Stan kolejki jednego magazynu Materiałów (plik w drodze i czekające); `namespace == nil` — magazyn bez konta (po resecie).
    static func update(_ store: MaterialsStore, namespace: String?, jobs: [MaterialsUploadJob]) {
        guard !frozen else { return }
        let key = ObjectIdentifier(store)
        if let previous = parts[key] { dirty.insert(previous.namespace) }
        if let namespace, !jobs.isEmpty {
            loadLeftovers(namespace)
            parts[key] = Part(namespace: namespace, entries: jobs.map { entry($0) })
            dirty.insert(namespace)
        } else {
            parts[key] = nil
        }
        scheduleSave()
    }

    /// Kolejka przerwana przy poprzednim uruchomieniu — do wznowienia (raz).
    static func take(namespace: String) -> [Entry] {
        loadLeftovers(namespace)
        let saved = leftovers[namespace] ?? []
        leftovers[namespace] = []
        if !saved.isEmpty {
            dirty.insert(namespace)
            scheduleSave()
        }
        return saved
    }

    /// Wylogowanie: kolejka konta znika z dysku.
    static func discard(namespace: String) {
        parts = parts.filter { $0.value.namespace != namespace }
        leftovers[namespace] = []
        dirty.remove(namespace)
        stored.remove(namespace)
        try? file(namespace).clear()
    }

    /// Zamykanie aplikacji: zapis od razu i koniec zmian.
    static func freeze() {
        flush()
        frozen = true
    }

    private static func scheduleSave() {
        guard saveTask == nil, !dirty.isEmpty else { return }
        saveTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled else { return }
            Self.saveTask = nil
            Self.flush()
        }
    }

    /// Zapis zmienionych kolejek (także przy zamykaniu aplikacji).
    static func flush() {
        saveTask?.cancel()
        saveTask = nil
        guard !frozen else { return }
        let names = dirty
        dirty = []
        for namespace in names {
            let entries = (leftovers[namespace] ?? []) + parts.values.filter { $0.namespace == namespace }.flatMap { $0.entries }
            if !entries.isEmpty {
                try? file(namespace).save(entries)
                stored.insert(namespace)
            } else if stored.contains(namespace) {
                try? file(namespace).save([])
                stored.remove(namespace)
            }
        }
    }

    private static func entry(_ job: MaterialsUploadJob) -> Entry {
        Entry(path: job.url.path, dirs: job.dirs, parent: job.parent, replaceID: job.replace?.id, replaceVersion: job.replace?.version,
              company: job.company, companyName: job.companyName,
              temporary: job.url.standardizedFileURL.path.hasPrefix(dropRoot + "/"))
    }
}
