import SwiftUI
import AppKit

/// Ekran Wiadomości 1:1 z `/crm/messages`: skrzynki z licznikami, lista wiadomości i podgląd obok siebie (`HSplitView`).
struct MessagesView: View {
    @EnvironmentObject private var state: Workspace
    var body: some View { MessagesScreen(store: state.messages) }
}

/// Licznik nieprzeczytanych przy „Wiadomości” w pasku bocznym; odświeżany co minutę jak w CRM.
struct MessagesUnreadBadge: View {
    @ObservedObject var store: MessagesStore
    /// Ostatnia synchronizacja z licznika — każde okno ma pasek boczny z licznikiem, a synchronizacja w tle jest jedna.
    @MainActor private static var lastSync = Date.distantPast
    var body: some View {
        Text(store.unreadTotal > 0 ? (store.unreadTotal > 99 ? "99+" : "\(store.unreadTotal)") : "")
            .foregroundStyle(.secondary).monospacedDigit()
            .task {
                // Kopia Wiadomości synchronizowana w tle co 30 s (tylko zmiany), także gdy ekran Wiadomości jest zamknięty.
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(30))
                    guard !Task.isCancelled, Date().timeIntervalSince(Self.lastSync) >= 25 else { continue }
                    Self.lastSync = Date()
                    await store.backgroundSync()
                }
            }
    }
}

/// Wiadomość w osobnym oknie („Otwórz w nowym oknie”, dwuklik na liście).
struct MessageWindow: View {
    @EnvironmentObject private var state: Workspace
    let key: String
    var body: some View {
        MessageActionHost(store: state.messages) { actions in
            MessagePreviewPane(store: state.messages, key: key, actions: actions)
        }
        .frame(minWidth: 620, minHeight: 520)
        .background(state.theme.page)
        .navigationTitle(state.messages.details[key]?.item.subjectLabel ?? "Wiadomość")
        .task(id: key) {
            let parts = key.split(separator: ":", maxSplits: 1).map(String.init)
            if parts.count == 2, state.messages.details[key] == nil { _ = await state.messages.loadDetail(id: parts[1], type: parts[0]) }
        }
    }
}

/// Akcja wymagająca arkusza (przypisanie, zapytanie, zadanie). Wysyłka (nowa wiadomość, odpowiedź, przekazanie) — w osobnym
/// oknie (`ComposeSheet` przez `formWindow`).
enum MessageSheet: Identifiable {
    case assign(MessageItem), inquiry(MessageItem), task(MessageItem, MessageDetail?), spam(MessageItem), spamSenders(String)
    var id: String {
        switch self {
        case .assign(let m): return "assign:\(m.key)"
        case .inquiry(let m): return "inquiry:\(m.key)"
        case .task(let m, _): return "task:\(m.key)"
        case .spam(let m): return "spam:\(m.key)"
        case .spamSenders(let account): return "spamSenders:\(account)"
        }
    }
}

struct MessageActions {
    let compose: () -> Void
    let reply: (MessageItem) -> Void
    let forward: (MessageItem) -> Void
    let assign: (MessageItem) -> Void
    let inquiry: (MessageItem) -> Void
    let task: (MessageItem) -> Void
    let star: (MessageItem) -> Void
    let unread: (MessageItem) -> Void
    let archive: (MessageItem) -> Void
    let move: (MessageItem) -> Void
    let trash: (MessageItem, Bool) -> Void
    /// „Oznacz jako spam” (okno z blokadą nadawcy), „To nie spam” i zablokowani nadawcy skrzynki.
    let spam: (MessageItem) -> Void
    let notSpam: (MessageItem) -> Void
    let spamSenders: (String) -> Void
    let window: (MessageItem) -> Void
    let browser: (MessageItem) -> Void
    /// „Kopiuj adres e-mail” — nadawca odebranej wiadomości, odbiorcy wysłanej i wersji roboczej.
    let copyAddress: (MessageItem) -> Void
    /// Opiekun zapytania (dymek przy awatarze): komunikator z tą osobą i jej karta w nowej karcie okna.
    let chat: (String) -> Void
    let profile: (String) -> Void
    let currentEmployeeID: String?
}

/// Adresy e-mail wiadomości do skopiowania (z „Imię <adres>”, list odbiorców i formularzy).
enum MessageAddresses {
    static func of(_ message: MessageItem) -> [String] { extract(message.inbound ? message.from : message.to) }

    static func extract(_ text: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: "[A-Z0-9._%+'-]+@[A-Z0-9-]+(?:\\.[A-Z0-9-]+)*\\.[A-Z]{2,}", options: [.caseInsensitive]) else { return [] }
        var seen = Set<String>()
        var result: [String] = []
        for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let range = Range(match.range, in: text) else { continue }
            let address = String(text[range])
            if seen.insert(address.lowercased()).inserted { result.append(address) }
        }
        return result
    }
}

/// Czynności wiadomości z arkuszami i potwierdzeniem kosza — te same reguły co `MessageActionsMenu` i `MessagePreviewPane`.
@MainActor struct MessageActionHost<Content: View>: View {
    @EnvironmentObject private var state: Workspace
    @ObservedObject var store: MessagesStore
    @ViewBuilder let content: (MessageActions) -> Content
    @State private var sheet: MessageSheet?
    /// Nowa wiadomość, odpowiedź albo przekazanie — otwierane w osobnym oknie.
    @State private var composing: ComposeDraft?
    @State private var trashTarget: (message: MessageItem, restore: Bool)?
    @Environment(\.openWindow) private var openWindow
    var body: some View {
        content(actions)
            .sheet(item: $sheet) { sheet in
                switch sheet {
                case .assign(let message): AssignMessageSheet(store: store, message: message)
                case .inquiry(let message): InquiryFromMessageSheet(store: store, message: message)
                case .task(let message, let detail): TaskFromMessageSheet(store: store, message: message, detail: detail)
                case .spam(let message): SpamSheet(store: store, message: message)
                case .spamSenders(let account): SpamSendersSheet(store: store, account: account)
                }
            }
            .formWindow(item: $composing, kind: .compose) { draft in ComposeSheet(store: store, draft: draft) }
            .confirmationDialog(trashTarget?.restore == true ? "Przywróć wiadomość" : "Przenieś wiadomość do kosza",
                                isPresented: Binding(get: { trashTarget != nil }, set: { if !$0 { trashTarget = nil } }), titleVisibility: .visible) {
                if let target = trashTarget {
                    Button(target.restore ? "Przywróć" : "Przenieś do kosza", role: target.restore ? nil : .destructive) {
                        Task { await store.trash(target.message, restore: target.restore) }
                    }
                    Button("Anuluj", role: .cancel) {}
                }
            } message: {
                Text(trashTarget?.message.type == "contact_form" ? "Wiadomość można przywrócić z kosza CRM."
                     : "Zmiana zostanie zsynchronizowana z serwerem pocztowym, również w Thunderbirdzie. Wiadomość nie zostanie trwale usunięta.")
            }
    }
    private var actions: MessageActions {
        MessageActions(
            compose: { composing = store.newDraft() },
            reply: { m in Task { if let draft = await store.replyDraft(m) { composing = draft } } },
            forward: { m in Task { if let draft = await store.forwardDraft(m) { composing = draft } } },
            assign: { m in
                if let linked = m.sales?.inquiries.first, m.sales?.hasInquiry == true { store.openInquiry(linked.id) } else { sheet = .assign(m) }
            },
            inquiry: { m in
                if let sales = m.sales, sales.inquiries.count == 1, sales.hasInquiry, !sales.canClaim, let first = sales.inquiries.first { store.openInquiry(first.id) }
                else { sheet = .inquiry(m) }
            },
            task: { m in Task { let detail = await store.loadDetail(m); sheet = .task(m, detail) } },
            star: { m in Task { await store.toggleStar(m) } },
            unread: { m in Task { await store.markUnread(m) } },
            archive: { _ in state.notice = "Funkcja archiwizacji będzie wkrótce dostępna" },
            move: { _ in state.notice = "Funkcja przenoszenia będzie wkrótce dostępna" },
            trash: { m, restore in trashTarget = (m, restore) },
            spam: { m in sheet = .spam(m) },
            notSpam: { m in Task { await store.notSpam(m) } },
            spamSenders: { account in sheet = .spamSenders(account) },
            window: { m in openWindow(id: "message", value: m.key) },
            browser: { m in store.openInBrowser(m) },
            copyAddress: { m in
                let addresses = MessageAddresses.of(m)
                guard !addresses.isEmpty else { return }
                let text = addresses.joined(separator: ", ")
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
                state.succeed(addresses.count > 1 ? "Skopiowano adresy e-mail: \(text)" : "Skopiowano adres e-mail: \(text)")
            },
            chat: { id in state.openChat(employeeID: id) },
            profile: { id in
                // Karta pracownika w nowej karcie okna (ekran Zespołu); bez Zespołu w menu — CRM w przeglądarce.
                if state.navigation.flatMap(\.flattened).contains(where: { $0.href == "/crm/employees" }) {
                    state.openInWindow(.employee(id), asTab: true, using: openWindow)
                } else {
                    state.openCRM("/crm/employees/\(id)")
                }
            },
            currentEmployeeID: state.employee?.id
        )
    }
}

@MainActor struct MessagesScreen: View {
    @EnvironmentObject private var state: Workspace
    @ObservedObject var store: MessagesStore
    @State private var datesShown = false

    var body: some View {
        MessageActionHost(store: store) { actions in
            Group {
                    if let info = store.info {
                        // Szerokości skrzynek i listy zapisują się po chwili od zmiany i wracają po ponownym uruchomieniu.
                        PersistentSplitView(id: "messages", panes: [
                            .init(view: pane(MailboxList(store: store, info: info, actions: actions)), min: 210, ideal: 250, max: 420),
                            .init(view: pane(MessageListPane(store: store, actions: actions)), min: 320, ideal: 430, max: 760),
                            .init(view: pane(MessagePreviewPane(store: store, key: store.previewKey, actions: actions)), min: 380, ideal: 600),
                        ])
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else if let error = store.infoError {
                        ContentUnavailableView {
                            Label("Wiadomości", systemImage: "envelope")
                        } description: { Text(error) } actions: {
                            Button("Spróbuj ponownie") { Task { await store.loadInfo() } }
                        }
                    } else {
                        ProgressView("Ładowanie wiadomości...").frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
            }
            .toolbar {
                ToolbarItemGroup(placement: .primaryAction) {
                    Button { datesShown.toggle() } label: { Label("Zaawansowane wyszukiwanie", systemImage: "calendar") }
                        .help("Zaawansowane wyszukiwanie")
                        .popover(isPresented: $datesShown, arrowEdge: .bottom) { dateSearch }
                    if store.searchMode {
                        Button { store.clearSearch() } label: { Label("Wyczyść wyszukiwanie", systemImage: "xmark.circle") }.help("Wyczyść wyszukiwanie")
                    }
                    if store.info?.canManage == true {
                        Button { Task { await store.fetchFromServer() } } label: { Label("Pobierz z serwera", systemImage: "tray.and.arrow.down") }
                            .help("Pobierz nowe wiadomości z serwera email")
                            .disabled(store.busy || store.scope.account == "all" || store.scope.account == "contact_form")
                    }
                    if store.canSend {
                        Button { actions.compose() } label: { Label("Wyślij e-mail", systemImage: "square.and.pencil") }
                            .help("Wyślij e-mail").keyboardShortcut("n")
                    }
                }
            }
        }
        .navigationTitle("Wiadomości")
        .navigationSubtitle(store.info?.canManage == true ? "Zarządzaj komunikacją z klientami" : "Przeglądaj wiadomości email")
        .searchable(text: $store.searchText, placement: .toolbar, prompt: "Szukaj...")
        .onSubmit(of: .search) { Task { await store.search() } }
        .task(id: state.employee?.id) {
            if store.info == nil { await store.loadInfo() }
            if store.items.isEmpty { await store.backgroundSync() }
        }
    }

    /// Panel w natywnym widoku podziału — z motywem i obszarem roboczym jak reszta okna.
    private func pane<V: View>(_ view: V) -> AnyView {
        AnyView(view
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .environment(\.crmTheme, state.theme)
            .tint(state.theme.accent)
            .scrollContentBackground(.hidden)
            .background(state.theme.page)
            .environmentObject(state))
    }

    private var dateSearch: some View {
        Form {
            Toggle("Od dnia", isOn: Binding(get: { store.dateFrom != nil }, set: { store.dateFrom = $0 ? Calendar.current.date(byAdding: .month, value: -1, to: Date()) : nil }))
            if store.dateFrom != nil {
                DatePicker("Data od", selection: Binding(get: { store.dateFrom ?? Date() }, set: { store.dateFrom = $0 }), displayedComponents: .date)
            }
            Toggle("Do dnia", isOn: Binding(get: { store.dateTo != nil }, set: { store.dateTo = $0 ? Date() : nil }))
            if store.dateTo != nil {
                DatePicker("Data do", selection: Binding(get: { store.dateTo ?? Date() }, set: { store.dateTo = $0 }), displayedComponents: .date)
            }
            HStack {
                Text("Wpisz frazę w polu „Szukaj...”.").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Szukaj") { datesShown = false; Task { await store.search() } }
                    .buttonStyle(.borderedProminent).disabled(store.searchText.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }.formStyle(.grouped).frame(width: 360)
    }
}

/// Skrzynki jak `MessagesSidebar`: „Wszystkie wiadomości”, formularz kontaktowy i foldery każdej skrzynki (kolejność — przeciąganiem).
@MainActor struct MailboxList: View {
    @ObservedObject var store: MessagesStore
    let info: MailboxInfo
    var actions: MessageActions? = nil
    var body: some View {
        List {
            Section {
                if info.hasAll {
                    folderButton("Wszystkie wiadomości", symbol: "envelope", account: "all", folder: .all, badge: info.unread.total)
                }
                if (info.hasContactFormAccess || info.canManage) && info.hasContactForm {
                    folderButton("Formularz kontaktowy", symbol: "list.bullet.rectangle", account: "contact_form", folder: .contact_form, badge: info.unread.contactForm)
                }
            }
            if !info.mailboxes.isEmpty {
                Section("Skrzynki") {
                    ForEach(info.orderedMailboxes) { account in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(account.name).font(.caption.weight(.semibold)).foregroundStyle(.secondary).lineLimit(1)
                                .padding(.top, 4).help("Przeciągnij, aby zmienić kolejność skrzynki")
                            ForEach(MessageFolder.mailbox) { folder in
                                if folder == .received {
                                    folderButton(store.markingAccount == account.id ? "Oznaczanie… \(store.markedCount)" : folder.label, symbol: folder.symbol,
                                                 account: account.id, folder: folder, badge: store.unread(account: account.id), muted: info.mutedMailboxIds?.contains(account.id) == true)
                                        .contextMenu {
                                            Text("\(account.name) · Odebrane")
                                            Button("Oznacz wszystkie jako odczytane") { Task { await store.markAllRead(account.id) } }
                                                .disabled(store.markingAccount != nil)
                                        }
                                        .help("Kliknij prawym przyciskiem, aby otworzyć menu skrzynki")
                                } else if folder == .spam, let actions, info.trashMailboxIds.contains(account.id) {
                                    folderButton(folder.label, symbol: folder.symbol, account: account.id, folder: folder, badge: 0)
                                        .contextMenu {
                                            Text("\(account.name) · Spam")
                                            Button("Zablokowani nadawcy…") { actions.spamSenders(account.id) }
                                        }
                                } else {
                                    folderButton(folder.label, symbol: folder.symbol, account: account.id, folder: folder, badge: 0)
                                }
                            }
                        }.padding(.bottom, 4)
                    }
                    .onMove { store.moveMailboxes(from: $0, to: $1) }
                }
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .bottom) { MailSyncStatusView(status: store.status) }
    }
    private func folderButton(_ label: String, symbol: String, account: String, folder: MessageFolder, badge: Int, muted: Bool = false) -> some View {
        let active = store.scope.account == account && store.scope.folder == folder
        return Button { store.open(account: account, folder: folder) } label: {
            HStack(spacing: 8) {
                Image(systemName: symbol).frame(width: 16).foregroundStyle(active ? Color.accentColor : .secondary)
                Text(label).lineLimit(1)
                Spacer(minLength: 4)
                if badge > 0 {
                    Text(badge > 99 ? "99+" : "\(badge)").font(.caption2.weight(.bold)).monospacedDigit()
                        .padding(.horizontal, 6).padding(.vertical, 1)
                        .background(muted ? Color.secondary.opacity(0.35) : Color.red.opacity(0.9), in: Capsule()).foregroundStyle(.white)
                }
            }
            .padding(.vertical, 4).padding(.horizontal, 6)
            .background(active ? Color.accentColor.opacity(0.2) : .clear, in: RoundedRectangle(cornerRadius: 6))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .fontWeight(active ? .semibold : .regular)
    }
}

/// Lista jak w CRM (nadawca/odbiorca, temat, data, typ, opiekun, lejek, zajawka) — stronicowanie po 50 przy przewijaniu.
@MainActor struct MessageListPane: View {
    @ObservedObject var store: MessagesStore
    let actions: MessageActions
    /// Ręcznie rozwinięte / zwinięte wątki; domyślnie zwinięty, chyba że zaznaczona jest odpowiedź z wątku.
    @State private var threadOpen: [String: Bool] = [:]

    /// Wiersz listy: osobna wiadomość, wiadomość na górze wątku albo odpowiedź pod nią (jak w Thunderbirdzie).
    private enum Row: Identifiable {
        case single(MessageItem)
        case root(MessageItem, MailThread)
        case reply(MessageItem, last: Bool)
        var message: MessageItem {
            switch self { case .single(let m), .root(let m, _), .reply(let m, _): return m }
        }
        var id: String { message.key }
    }
    private func isOpen(_ thread: MailThread) -> Bool {
        threadOpen[thread.id] ?? thread.replies.contains { $0.key == store.selectedKey }
    }
    private func toggle(_ thread: MailThread) {
        let open = isOpen(thread)
        threadOpen[thread.id] = !open
        // Zwinięcie wątku z zaznaczoną odpowiedzią zaznacza wiadomość na górze wątku (jak Thunderbird).
        if open, thread.replies.contains(where: { $0.key == store.selectedKey }) { store.select(thread.root.key) }
        // Rozwinięcie wątku z najnowszą wiadomością w podglądzie — zaznaczenie przechodzi na nią.
        if !open, store.selectedKey == thread.root.key, let shown = store.previewKey, shown != thread.root.key { store.select(shown) }
    }
    /// Kliknięcie wiersza: wiadomość na górze zwiniętego wątku — podgląd najnowszej wiadomości wątku (u359, jak Thunderbird).
    private func choose(_ key: String?, _ threads: [MailThread]) {
        if let key, let thread = threads.first(where: { $0.root.key == key && !$0.replies.isEmpty }), !isOpen(thread) {
            store.selectThread(key, showing: thread.latest.key)
        } else {
            store.select(key)
        }
    }
    private func rows(_ threads: [MailThread]) -> [Row] {
        threads.flatMap { thread -> [Row] in
            guard !thread.replies.isEmpty else { return [.single(thread.root)] }
            var rows: [Row] = [.root(thread.root, thread)]
            if isOpen(thread) {
                rows += thread.replies.enumerated().map { Row.reply($0.element, last: $0.offset == thread.replies.count - 1) }
            }
            return rows
        }
    }

    var body: some View {
        let visible = store.visibleItems
        VStack(spacing: 0) {
            if let error = store.listError {
                HStack { Image(systemName: "exclamationmark.triangle"); Text(error); Spacer(); Button("Ponów") { Task { await store.sync() } } }
                    .font(.callout).padding(10).background(Color.orange.opacity(0.12))
            }
            if store.searchMode {
                HStack { Image(systemName: "magnifyingglass"); Text("Wyniki wyszukiwania: \(visible.count)"); Spacer(); Button("Wyczyść") { store.clearSearch() } }
                    .font(.callout).padding(.horizontal, 12).padding(.vertical, 6).crmBar()
            }
            if store.scope.folder == .spam && !store.searchMode {
                // Spam: usuwanie po 60 dniach i zablokowani nadawcy skrzynki (jak pasek nad listą w CRM).
                HStack(spacing: 6) {
                    Image(systemName: "xmark.shield").foregroundStyle(.red)
                    Text("Wiadomości w Spamie są usuwane automatycznie po \(MailSpamRules.retentionDays) dniach.")
                    Spacer()
                    if store.info?.trashMailboxIds.contains(store.scope.account) == true {
                        Button("Zablokowani nadawcy") { actions.spamSenders(store.scope.account) }.controlSize(.small)
                    }
                }
                .font(.caption).padding(.horizontal, 12).padding(.vertical, 6).crmBar()
            }
            if store.loading && visible.isEmpty {
                ProgressView(store.searchMode ? "Wyszukiwanie..." : "Pobieranie wiadomości na dysk…").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if visible.isEmpty {
                ContentUnavailableView("Brak wiadomości", systemImage: "tray").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                let threads = store.visibleThreads
                List(selection: Binding(get: { store.selectedKey }, set: { choose($0, threads) })) {
                    ForEach(rows(threads)) { row in
                        let message = row.message
                        Group {
                            switch row {
                            case .single:
                                MessageRow(message: message, store: store, actions: actions)
                            case .root(_, let thread):
                                VStack(alignment: .leading, spacing: 2) {
                                    MessageRow(message: message, store: store, actions: actions)
                                    ThreadToggle(thread: thread, open: isOpen(thread)) { toggle(thread) }
                                }
                            case .reply(_, let last):
                                HStack(spacing: 0) {
                                    ThreadConnector(last: last)
                                    MessageRow(message: message, store: store, actions: actions)
                                }
                            }
                        }
                        .tag(message.key)
                        .listRowBackground(UnreadRowBackground(unread: !message.isRead))
                    }
                    Text("Koniec listy wiadomości").font(.caption2).foregroundStyle(.tertiary).frame(maxWidth: .infinity).padding(6)
                }
                .listStyle(.inset)
                .contextMenu(forSelectionType: String.self) { keys in
                    if let key = keys.first, let message = store.item(key) {
                        MessageMenuItems(store: store, message: message, actions: actions)
                    }
                } primaryAction: { keys in
                    if let key = keys.first, let message = store.item(key) {
                        message.type == "draft" ? actions.browser(message) : actions.window(message)
                    }
                }
                // ⌫ — zaznaczona wiadomość do kosza (z potwierdzeniem), jak „Przenieś do kosza” w menu.
                .onDeleteCommand {
                    guard let key = store.selectedKey, let message = store.item(key), store.canTrash(message) else { return }
                    actions.trash(message, store.scope.folder == .trash || message.isDeleted)
                }
            }
        }
    }
}

@MainActor struct MessageRow: View {
    let message: MessageItem
    /// Z magazynem i czynnościami wiersz ma „⋯” z menu wiadomości (jak `MessageActionsMenu` przy dacie w CRM).
    var store: MessagesStore? = nil
    var actions: MessageActions? = nil
    @Environment(\.crmTheme) private var theme
    var body: some View {
        let unread = !message.isRead
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if unread {
                    Circle().fill(theme.accent).frame(width: 8, height: 8)
                        .background(Circle().fill(theme.accent.opacity(0.22)).frame(width: 14, height: 14))
                        .accessibilityLabel("Nieprzeczytana")
                }
                Text(message.counterpart).font(.callout.weight(unread ? .semibold : .regular)).lineLimit(1)
                    .foregroundStyle(unread ? Color.primary : Color.primary.opacity(0.72))
                // Oznaki oszustwa z nadawcy i tematu — szczegóły w podglądzie („Sprawdź wiadomość”).
                if let safety = message.safety {
                    Image(systemName: safety.dangerous ? "exclamationmark.octagon.fill" : "exclamationmark.triangle.fill")
                        .font(.caption2).foregroundStyle(safety.dangerous ? Color.red : Color.orange)
                        .help(([safety.title] + safety.reasons).joined(separator: "\n"))
                        .accessibilityLabel(safety.title)
                }
                // Opiekun zapytania z lejka przy nadawcy / adresacie (jak w CRM); po najechaniu — imię, wiadomość, profil.
                if let actions, let sales = message.sales, sales.hasInquiry {
                    InquiryOwnerAvatars(sales: sales, actions: actions)
                }
                if message.isStarred { Image(systemName: "star.fill").font(.caption2).foregroundStyle(.yellow) }
                Spacer(minLength: 4)
                Text(MailDates.list(message.date)).font(.caption2.weight(unread ? .semibold : .regular)).monospacedDigit()
                    .foregroundStyle(unread ? theme.accent : Color.secondary)
                    .help(MailDates.medium(message.date))
                if let store, let actions {
                    MoreMenu {
                        MessageMenuItems(store: store, message: message, actions: actions)
                    }
                    .menuStyle(.borderlessButton)
                    .menuIndicator(.hidden)
                    .fixedSize()
                    .foregroundStyle(.secondary)
                    .help("Czynności: przeczytana / nieprzeczytana, przypisanie, kosz i inne")
                }
            }
            Text(message.subjectLabel).font(.caption.weight(unread ? .medium : .regular)).lineLimit(1)
                .foregroundStyle(unread ? theme.accent : Color.secondary)
            HStack(spacing: 5) {
                Text(message.typeLabel).font(.system(size: 9, weight: .medium)).padding(.horizontal, 5).padding(.vertical, 1)
                    .background(typeColor.opacity(0.85), in: RoundedRectangle(cornerRadius: 3)).foregroundStyle(.white)
                if message.sales?.hasInquiry != true, let person = message.assigned_employee {
                    Text(person.full).font(.system(size: 9)).lineLimit(1).padding(.horizontal, 5).padding(.vertical, 1)
                        .background(Color.purple.opacity(0.18), in: RoundedRectangle(cornerRadius: 3)).foregroundStyle(.purple)
                }
                if let sales = message.sales, sales.hasInquiry, let inquiry = sales.inquiries.first {
                    Text("W lejku · \(inquiry.archived == true ? "Archiwum" : SalesContext.stages[inquiry.stage ?? ""] ?? "Zapytanie")")
                        .font(.system(size: 9)).padding(.horizontal, 5).padding(.vertical, 1)
                        .background(theme.accent.opacity(0.16), in: RoundedRectangle(cornerRadius: 3)).foregroundStyle(theme.accent)
                }
                Text(message.preview).font(.caption2).foregroundStyle(.tertiary).lineLimit(1)
            }
        }
        .padding(.vertical, 3)
    }
    private var typeColor: Color {
        if message.spamAt != nil { return .red }
        switch message.type { case "contact_form": return .blue; case "sent": return .green; case "received": return .purple; case "draft": return .yellow; default: return .gray }
    }
}

/// Opiekunowie zapytań przy nadawcy / adresacie: małe awatary (bez opiekuna — puste kółko), dymek po najechaniu.
@MainActor struct InquiryOwnerAvatars: View {
    let sales: SalesContext
    let actions: MessageActions
    @Environment(\.crmTheme) private var theme
    var body: some View {
        let owners = sales.owners
        if owners.isEmpty {
            Circle().strokeBorder(theme.accent.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: [2, 2]))
                .frame(width: 15, height: 15)
                .help("Zapytanie bez opiekuna")
                .accessibilityLabel("Zapytanie bez opiekuna")
        } else {
            HStack(spacing: -5) {
                ForEach(owners, id: \.id) { owner in OwnerAvatarPopover(owner: owner, actions: actions) }
            }
        }
    }
}

/// Awatar opiekuna z dymkiem (jak `MessageOwnerAvatars` w CRM): imię i nazwisko, „Napisz wiadomość” (komunikator)
/// i „Profil” (karta pracownika w nowej karcie). Dymek otwiera najechanie (z krótką zwłoką) albo kliknięcie i zostaje otwarty,
/// dopóki kursor jest nad awatarem albo nad dymkiem.
@MainActor struct OwnerAvatarPopover: View {
    let owner: SalesInquiry
    let actions: MessageActions
    @State private var shown = false
    @State private var overAvatar = false
    @State private var overCard = false
    private var name: String { owner.ownerName ?? "Przypisany pracownik" }
    var body: some View {
        EmployeeAvatarView(name: name, url: owner.ownerAvatarUrl, crop: owner.ownerCrop, size: 16)
            .contentShape(Circle())
            .onHover { inside in overAvatar = inside; refresh(delay: inside ? 350 : 300) }
            .onTapGesture { shown = true }
            .accessibilityLabel("Opiekun: \(name)")
            .popover(isPresented: $shown, arrowEdge: .bottom) {
                card.onHover { inside in overCard = inside; refresh(delay: 300) }
            }
    }
    private func refresh(delay milliseconds: Int) {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(milliseconds))
            let over = overAvatar || overCard
            if over != shown { shown = over }
        }
    }
    private var card: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                EmployeeAvatarView(name: name, url: owner.ownerAvatarUrl, crop: owner.ownerCrop, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.headline).lineLimit(1)
                    Text("Opiekun zapytania").font(.caption).foregroundStyle(.secondary)
                }
            }
            if let id = owner.ownerId {
                HStack(spacing: 8) {
                    if id != actions.currentEmployeeID {
                        Button {
                            shown = false
                            actions.chat(id)
                        } label: { Label("Napisz wiadomość", systemImage: "bubble.left") }
                    }
                    Button {
                        shown = false
                        actions.profile(id)
                    } label: { Label("Profil", systemImage: "arrow.up.forward.square") }
                    .help("Karta pracownika w nowej karcie")
                }
                .controlSize(.small)
            }
        }
        .padding(12)
        .frame(minWidth: 230, alignment: .leading)
    }
}

/// „N odpowiedzi ⌄” pod wiadomością na górze wątku — rozwija i zwija odpowiedzi (jak w Thunderbirdzie).
struct ThreadToggle: View {
    let thread: MailThread
    let open: Bool
    let action: () -> Void
    @Environment(\.crmTheme) private var theme
    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: "bubble.left.and.bubble.right").font(.system(size: 9))
                Text(MailThreads.repliesLabel(thread.replies.count))
                if !open && thread.unreadReplies > 0 {
                    Text("· \(MailThreads.unreadLabel(thread.unreadReplies))").fontWeight(.semibold).foregroundStyle(theme.accent)
                }
                Image(systemName: "chevron.down").font(.system(size: 8, weight: .semibold))
                    .rotationEffect(.degrees(open ? 180 : 0))
            }
            .font(.caption2)
            .foregroundStyle(.secondary)
            .padding(.horizontal, 4).padding(.vertical, 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .help(open ? "Zwiń wątek" : "Rozwiń wątek")
        .accessibilityLabel(open ? "Zwiń wątek" : "Rozwiń wątek")
        .padding(.bottom, 2)
    }
}

/// Linia wątku przy odpowiedzi: przerywana pionowa kreska i kółko (ostatnia odpowiedź — kreska do połowy).
struct ThreadConnector: View {
    let last: Bool
    @Environment(\.crmTheme) private var theme
    var body: some View {
        GeometryReader { geometry in
            let x = geometry.size.width / 2, middle = geometry.size.height / 2
            Path { path in
                path.move(to: CGPoint(x: x, y: -6))
                path.addLine(to: CGPoint(x: x, y: last ? middle : geometry.size.height + 6))
            }
            .stroke(theme.accent.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
            Circle().fill(.background)
                .overlay(Circle().strokeBorder(theme.accent.opacity(0.75), lineWidth: 1))
                .frame(width: 7, height: 7)
                .position(x: x, y: middle)
        }
        .frame(width: 20)
        .accessibilityHidden(true)
    }
}

/// Tło nieprzeczytanej wiadomości: delikatny odcień akcentu motywu i pasek akcentu z lewej (jak w CRM), przeczytana — bez tła.
struct UnreadRowBackground: View {
    let unread: Bool
    @Environment(\.crmTheme) private var theme
    var body: some View {
        if unread {
            HStack(spacing: 0) {
                Rectangle().fill(theme.accent.opacity(0.6)).frame(width: 3)
                theme.accent.opacity(0.08)
            }
        } else {
            Color.clear
        }
    }
}

/// Menu czynności wiadomości (prawy przycisk na liście, „⋯” w podglądzie) — pozycje i warunki jak `MessageActionsMenu`.
@MainActor struct MessageMenuItems: View {
    @ObservedObject var store: MessagesStore
    let message: MessageItem
    let actions: MessageActions
    var body: some View {
        let deleted = store.scope.folder == .trash || message.isDeleted
        let manage = store.info?.canManage == true
        let linked = message.sales?.hasInquiry == true && message.sales?.inquiries.first != nil
        let addresses = MessageAddresses.of(message)
        if message.type == "draft" {
            Button("Otwórz w przeglądarce") { actions.browser(message) }
            Button(addresses.count > 1 ? "Kopiuj adresy e-mail" : "Kopiuj adres e-mail", systemImage: "doc.on.doc") { actions.copyAddress(message) }
                .disabled(addresses.isEmpty)
        } else {
            // Najczęstsze czynności na górze: przeczytana / nieprzeczytana, przypisanie i kosz.
            Group {
                if message.inbound && !deleted {
                    Button(message.isRead ? "Oznacz jako nieprzeczytaną" : "Oznacz jako przeczytaną",
                           systemImage: message.isRead ? "envelope.badge" : "envelope.open") {
                        message.isRead ? actions.unread(message) : store.select(message.key)
                    }
                }
                if manage && message.type != "sent" && !deleted {
                    // Wiadomość w lejku przypisuje się w zapytaniu (jak `handleAssign` w CRM) — pozycja otwiera zapytanie.
                    Button(linked ? "Przypisz pracownika — w zapytaniu" : "Przypisz pracownika", systemImage: "person.badge.plus") { actions.assign(message) }
                }
                if store.canTrash(message) {
                    Button(deleted ? "Przywróć z kosza" : "Przenieś do kosza", systemImage: deleted ? "arrow.uturn.backward" : "trash",
                           role: deleted ? nil : .destructive) { actions.trash(message, deleted) }
                }
                if !deleted && store.canSpam(message) {
                    if message.spamAt == nil {
                        Button("Oznacz jako spam", systemImage: "xmark.shield") { actions.spam(message) }
                    } else {
                        Button("To nie spam", systemImage: "checkmark.shield") { actions.notSpam(message) }
                    }
                }
            }
            Divider()
            Group {
                // Odpowiedź na wysłaną wiadomość — do jej adresatów, w tym samym wątku (jak w Thunderbirdzie).
                if !deleted && store.canReply(message) { Button("Odpowiedz") { actions.reply(message) } }
                if (message.type == "received" || message.type == "sent") && store.canReply(message) { Button("Przekaż dalej") { actions.forward(message) } }
                if !deleted && message.type == "received" {
                    Button(message.isStarred ? "Usuń gwiazdkę" : "Oznacz gwiazdką") { actions.star(message) }
                }
                Button(addresses.count > 1 ? "Kopiuj adresy e-mail" : "Kopiuj adres e-mail", systemImage: "doc.on.doc") { actions.copyAddress(message) }
                    .disabled(addresses.isEmpty)
            }
            Divider()
            Group {
                if message.type != "sent" && !deleted { Button("Powiąż z zapytaniem") { actions.inquiry(message) } }
                if message.type != "sent" && !deleted && store.info?.canCreateTasks == true { Button("Utwórz zadanie") { actions.task(message) } }
                if !deleted && message.type == "received" {
                    Button("Archiwizuj") { actions.archive(message) }
                    Button("Przenieś do folderu") { actions.move(message) }
                }
            }
            Divider()
            Button("Otwórz w nowym oknie") { actions.window(message) }
            Button("Otwórz w przeglądarce") { actions.browser(message) }
        }
        if message.type == "draft" && store.canTrash(message) {
            Divider()
            Button(deleted ? "Przywróć z kosza" : "Przenieś do kosza", role: deleted ? nil : .destructive) { actions.trash(message, deleted) }
        }
    }
}

/// Stan kopii na dysku pod listą skrzynek: synchronizacja, praca bez połączenia, postęp pobierania treści.
struct MailSyncStatusView: View {
    @ObservedObject var status: MailSyncStatus
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if status.bodiesTotal > 0 && status.bodiesStored < status.bodiesTotal {
                ProgressView(value: Double(status.bodiesStored), total: Double(status.bodiesTotal)).controlSize(.small)
                Text("Treść na dysku: \(status.bodiesStored) z \(status.bodiesTotal)")
            }
            if status.offline {
                Label("Brak połączenia — kopia z dysku", systemImage: "wifi.slash").foregroundStyle(.orange)
            } else if status.syncing {
                Label("Synchronizacja…", systemImage: "arrow.triangle.2.circlepath")
            } else if let last = status.lastSync {
                Label("Zsynchronizowano \(last.formatted(date: .omitted, time: .shortened))", systemImage: "checkmark.icloud")
            }
        }
        .font(.caption2).foregroundStyle(.secondary)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12).padding(.vertical, 8)
        .crmBar()
    }
}

