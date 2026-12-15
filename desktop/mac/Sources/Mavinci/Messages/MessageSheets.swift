import SwiftUI
import AppKit
import UniformTypeIdentifiers

/// Nowa wiadomość, odpowiedź i przekazanie — pola, stopka skrzynki, cytat i planowanie jak w `ComposeEmailModal`. Otwierana
/// w osobnym oknie (`formWindow`) w rozmiarze okna modalnego: okno można skalować i przesuwać, a skrzynka w głównym oknie działa
/// dalej. U góry nadawca, adresy i temat (zawsze w całości — treść zajmuje resztę okna), niżej jeden edytor jak w Thunderbirdzie
/// (`MailRichEditor`: pogrubienie, listy, wcięcia, wyrównanie, linki, rozmiar i kolor): treść, stopka wybranej skrzynki — tak jak
/// zobaczy ją odbiorca — i pod nią cytowana wiadomość z wcześniejszą korespondencją albo przy „Przekaż” przekazywana wiadomość
/// („Przekazana wiadomość”: temat, data, nadawca, adresaci, treść; jej załączniki — w załącznikach). Cytat można skrócić
/// albo poprawić w tym samym oknie. Brakujące pola (nadawca, „Do”, temat, treść) dostają czerwoną ramkę z podpowiedzią,
/// bez okna z komunikatem; przekazanie może nie mieć własnej treści. Odpowiedź na własną wysłaną wiadomość idzie do jej
/// adresatów w tym samym wątku. Pliki przeciągnięte
/// do okna — także na treść — trafiają do załączników; „Z Dysku…” dołącza pliki z Dysku (`MailAttachmentsSection`). Wpisywany
/// tekst (adresy, temat, treść) ma osobne pola stanu — litera nie przelicza całego okna z podglądem cytatu. Pola „Do”, „DW”
/// i „UDW” podpowiadają adresatów jak Thunderbird (`RecipientField`).
@MainActor struct ComposeSheet: View {
    @ObservedObject var store: MessagesStore
    @State private var draft: ComposeDraft
    @State private var to: String
    @State private var cc: String
    @State private var bcc: String
    @State private var subject: String
    /// Treść: zwykły tekst (sprawdzenie, czy wiadomość nie jest pusta) i HTML z formatowaniem do wysyłki.
    @State private var text: String
    @State private var html: String
    /// Stopka wybranej skrzynki pod treścią (`op=signature`).
    @State private var signature = ""
    @State private var signatureLoaded = false
    @StateObject private var editor: MailEditorController
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @Environment(\.inFormWindow) private var inWindow
    @State private var attachments: [AttachmentFile] = []
    @State private var attachmentNote: String?
    @State private var dropTargeted = false
    @State private var scheduled = false
    @State private var scheduledAt = ComposeSheet.defaultSchedule
    @State private var replyAll = false
    @State private var previewHTML: String?
    @State private var previewLoading = false
    @State private var sending = false
    @State private var problem: String?
    /// Cytat odpowiedzi / przekazywana wiadomość z serwera do edytora (`nil` — jeszcze nie ma albo nie udało się wczytać).
    @State private var quote: String?
    @State private var quoteFailed = false
    /// Puste wymagane pola po próbie wysyłki — czerwona ramka i podpowiedź pod polem.
    @State private var missing: Set<ComposeField> = []
    @State private var scheduleInvalid = false
    @FocusState private var subjectFocused: Bool
    /// Pole adresu z otwartą listą podpowiedzi (`RecipientField`) — wtedy ↩ i Esc obsługuje lista, nie przyciski okna.
    @State private var recipientField: String?

    init(store: MessagesStore, draft: ComposeDraft) {
        _store = ObservedObject(wrappedValue: store)
        _draft = State(initialValue: draft)
        _to = State(initialValue: draft.to)
        _cc = State(initialValue: draft.cc)
        _bcc = State(initialValue: draft.bcc)
        _subject = State(initialValue: draft.subject)
        _text = State(initialValue: draft.text)
        let initialHTML = MailEditorText.html(draft.text)
        _html = State(initialValue: initialHTML)
        _editor = StateObject(wrappedValue: MailEditorController(initialHTML: initialHTML))
        _attachments = State(initialValue: draft.attachments)
        _attachmentNote = State(initialValue: draft.attachmentsNote)
    }

    nonisolated static var defaultSchedule: Date {
        var calendar = Calendar(identifier: .gregorian); calendar.timeZone = MailDates.zone
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: Date()) ?? Date()
        return calendar.date(bySettingHour: 7, minute: 30, second: 0, of: tomorrow) ?? tomorrow
    }
    private var accounts: [MailAccount] { store.info?.sendingAccounts ?? [] }
    private func label(_ account: MailAccount) -> String {
        let name = account.display_name ?? account.account_name ?? ""
        return "\(name.isEmpty ? "" : "\(name) — ")\(account.email_address)\(account.account_type == "shared" ? " (wspólna)" : "")"
    }
    /// „Odpowiedz wszystkim”: adresaci i DW oryginału bez własnej skrzynki i nadawcy (adresy wpisane już w „Do” — przy wyborze).
    private var replyAllCandidates: [String] {
        guard let reply = draft.reply else { return [] }
        let own = accounts.first { $0.id == draft.accountId }?.email_address ?? ""
        let excluded = Set(emailAddresses(own) + emailAddresses(reply.item.from))
        return (emailAddresses(reply.item.to) + emailAddresses(reply.cc)).filter { !excluded.contains($0) }
            .reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
    }
    /// Szkic z bieżącymi polami (do podglądu i wysyłki).
    private var current: ComposeDraft {
        var value = draft
        value.to = to; value.cc = cc; value.bcc = bcc; value.subject = subject; value.text = text; value.html = html
        value.quoteHTML = editor.currentQuote
        return value
    }

    var body: some View {
        // Odpowiedź na własną wysłaną wiadomość idzie już do wszystkich jej adresatów — bez przełącznika.
        let showsReplyAll = draft.reply != nil && draft.reply?.item.type != "sent" && !replyAllCandidates.isEmpty
        VStack(spacing: 0) {
            if !inWindow || showsReplyAll {
                HStack {
                    if !inWindow { Text(draft.title).font(.title2.bold()) }
                    Spacer()
                    if showsReplyAll {
                        Picker("", selection: $replyAll) { Text("Odpowiedz").tag(false); Text("Odpowiedz wszystkim").tag(true) }
                            .pickerStyle(.segmented).labelsHidden().fixedSize()
                            .onChange(of: replyAll) { _, all in
                                let typed = Set(emailAddresses(to))
                                cc = all ? replyAllCandidates.filter { !typed.contains($0) }.joined(separator: ", ") : ""
                            }
                    }
                }
                .padding([.horizontal, .top], 20).padding(.bottom, inWindow ? 0 : 8)
            }
            fields
                .fixedSize(horizontal: false, vertical: true)
                .layoutPriority(1)
            Divider()
            editorPane
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            Divider()
            attachmentsAndSchedule
                .fixedSize(horizontal: false, vertical: true)
                .layoutPriority(1)
            HStack {
                Button { Task { await showPreview() } } label: {
                    if previewLoading { ProgressView().controlSize(.small) } else { Label("Podgląd", systemImage: "eye") }
                }.disabled(previewLoading || draft.accountId.isEmpty)
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(recipientField == nil ? .cancelAction : nil).disabled(sending)
                Button { Task { await send() } } label: {
                    if sending { Text(scheduled ? "Planowanie..." : "Wysyłanie...") } else { Label(scheduled ? "Zaplanuj wysyłkę" : "Wyślij", systemImage: "paperplane") }
                }
                .buttonStyle(.borderedProminent).keyboardShortcut(recipientField == nil ? .defaultAction : nil)
                .disabled(sending || accounts.isEmpty)
            }.padding(16).crmBar()
        }
        .frame(minWidth: 640, idealWidth: 860, maxWidth: .infinity, minHeight: 600, idealHeight: 820, maxHeight: .infinity)
        .background(theme.page)
        .background(ComposeWindowTitle(base: draft.title, subject: $subject))
        .onDrop(of: [UTType.fileURL], isTargeted: $dropTargeted) { providers in accept(providers) }
        .overlay { if dropTargeted { dropHint } }
        .sheet(isPresented: Binding(get: { previewHTML != nil }, set: { if !$0 { previewHTML = nil } })) {
            VStack(spacing: 0) {
                HStack { Text("Podgląd wiadomości").font(.headline); Spacer(); Button("Zamknij") { previewHTML = nil }.keyboardShortcut(.cancelAction) }.padding(12)
                EmailWebView(html: previewHTML ?? "")
            }.frame(width: 760, height: 720)
        }
        .alert("Nie wysłano wiadomości", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(problem ?? "") }
        .interactiveDismissDisabled(sending)
        .overlay {
            if sending { PendingOverlay(text: scheduled ? "Planowanie wysyłki…" : "Wysyłanie wiadomości…") }
            else if previewLoading { PendingOverlay(text: "Przygotowywanie podglądu ze stopką…") }
        }
    }

    /// Nadawca, adresy i temat.
    private var fields: some View {
        Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 10, verticalSpacing: 8) {
            GridRow {
                Text("Od:").foregroundStyle(.secondary).gridColumnAlignment(.trailing)
                if accounts.isEmpty {
                    Text("Nie masz skrzynki, z której możesz wysyłać wiadomości.").foregroundStyle(.secondary)
                } else {
                    Picker("Od:", selection: $draft.accountId) { ForEach(accounts) { Text(label($0)).tag($0.id) } }
                        .labelsHidden().frame(maxWidth: 560, alignment: .leading)
                        .composeRequired(missing.contains(.account), "Wybierz skrzynkę, z której wysyłasz wiadomość.")
                        .onChange(of: draft.accountId) { _, _ in missing.remove(.account) }
                }
            }
            GridRow {
                Text("Do:").foregroundStyle(.secondary)
                RecipientField("Do:", text: $to, prompt: "Imię, nazwisko, firma albo adres e-mail", field: "to", openField: $recipientField)
                    .composeRequired(missing.contains(.to), "Podaj adresata wiadomości.")
                    .onChange(of: to) { _, value in if !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { missing.remove(.to) } }
            }
            GridRow {
                Text("DW:").foregroundStyle(.secondary)
                RecipientField("DW:", text: $cc, prompt: "Opcjonalnie", field: "cc", openField: $recipientField)
            }
            GridRow {
                Text("UDW:").foregroundStyle(.secondary)
                RecipientField("UDW:", text: $bcc, prompt: "Opcjonalnie", field: "bcc", openField: $recipientField)
            }
            GridRow {
                Text("Temat:").foregroundStyle(.secondary)
                TextField("Temat:", text: $subject, prompt: Text("Temat wiadomości")).textFieldStyle(.roundedBorder).labelsHidden()
                    .focused($subjectFocused)
                    .composeRequired(missing.contains(.subject), "Podaj temat wiadomości.")
                    .onChange(of: subject) { _, value in if !value.trimmingCharacters(in: .whitespaces).isEmpty { missing.remove(.subject) } }
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 12)
    }

    /// Treść wiadomości z paskiem formatowania i stopką skrzynki na końcu (białe tło i krój jak u odbiorcy). Obrazy upuszczone
    /// na treść trafiają do treści (u491), inne pliki — do załączników (`onFiles`, poza treścią — `onDrop` okna).
    private var editorPane: some View {
        VStack(alignment: .leading, spacing: 6) {
            MailEditorToolbar(controller: editor)
            MailRichEditor(controller: editor, signatureHTML: signature, quoteHTML: quote, onFiles: { urls in addFiles(urls) }) { html, text in
                self.html = html
                self.text = text
                if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || html.contains("<img") { missing.remove(.text) }
            }
            .frame(maxWidth: .infinity, minHeight: 150, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(missing.contains(.text) ? Color.red.opacity(0.85) : Color.primary.opacity(0.12),
                                                                    lineWidth: missing.contains(.text) ? 1.5 : 1))
            if missing.contains(.text) { Text("Napisz treść wiadomości.").font(.caption).foregroundStyle(.red) }
            if let note = editor.imageNote { Text(note).font(.caption).foregroundStyle(.orange).textSelection(.enabled) }
            Text(signatureNote).font(.caption).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 20).padding(.vertical, 12)
        .frame(minHeight: 230)
        .task(id: draft.accountId) {
            signatureLoaded = false
            signature = draft.accountId.isEmpty ? "" : await store.signature(accountId: draft.accountId)
            signatureLoaded = true
        }
        .task {
            // Odpowiedź / przekazanie: cytat w tym samym edytorze pod stopką (jak w Thunderbirdzie).
            guard quote == nil, draft.reply != nil || draft.forward != nil else { return }
            if let html = await store.quote(draft) { quote = html } else { quoteFailed = true }
        }
    }

    private var signatureNote: String {
        let quoted = draft.reply != nil || draft.forward != nil
        let quoteNote: String = !quoted ? ""
            : quoteFailed ? " Nie udało się wczytać cytowanej wiadomości — zostanie dołączona pod stopką przy wysyłce."
            : draft.forward != nil ? " Pod stopką — przekazywana wiadomość; możesz ją skrócić albo poprawić."
            : " Pod stopką — cytowana wiadomość; możesz ją skrócić albo poprawić."
        if signatureLoaded && signature.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Ta skrzynka nie ma stopki.\(quoteNote) Pełny wygląd wiadomości (z szablonem skrzynki) pokazuje „Podgląd”."
        }
        return "Na końcu treści jest stopka wybranej skrzynki — tak zobaczy ją odbiorca.\(quoteNote) Pełny wygląd z szablonem skrzynki pokazuje „Podgląd”."
    }

    /// Załączniki (przeciąganie plików, „Z komputera…” albo „Z Dysku…”) i termin wysyłki.
    private var attachmentsAndSchedule: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Załączniki").font(.callout.weight(.medium))
            MailAttachmentsSection(files: $attachments, note: $attachmentNote)
            HStack(spacing: 12) {
                Picker("Wysyłka", selection: $scheduled) { Text("Wyślij teraz").tag(false); Text("Zaplanuj wysyłkę").tag(true) }
                    .pickerStyle(.segmented).labelsHidden().fixedSize()
                if scheduled {
                    DatePicker("Termin wysyłki", selection: $scheduledAt, in: Date()...).labelsHidden()
                        .composeRequired(scheduleInvalid, "Termin wysyłki musi przypadać w przyszłości.")
                        .onChange(of: scheduledAt) { _, _ in scheduleInvalid = false }
                }
                Spacer()
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 12)
    }

    private var dropHint: some View {
        RoundedRectangle(cornerRadius: 12)
            .strokeBorder(theme.accent, style: StrokeStyle(lineWidth: 2, dash: [8, 5]))
            .background(theme.accent.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
            .overlay {
                Label("Upuść, aby dołączyć pliki", systemImage: "paperclip").font(.headline)
                    .padding(.horizontal, 14).padding(.vertical, 8).background(.regularMaterial, in: Capsule())
            }
            .padding(8)
            .allowsHitTesting(false)
    }

    /// Pliki do załączników (bez powtórzeń, bez folderów, w limicie — `AttachmentFile.add`).
    private func addFiles(_ urls: [URL]) {
        attachmentNote = AttachmentFile.add(urls, to: &attachments)
    }
    private func accept(_ providers: [NSItemProvider]) -> Bool {
        let files = providers.filter { $0.canLoadObject(ofClass: URL.self) }
        guard !files.isEmpty else { return false }
        Task {
            var urls: [URL] = []
            for provider in files {
                if let url = await Self.fileURL(provider) { urls.append(url) }
            }
            addFiles(urls)
        }
        return true
    }
    nonisolated static func fileURL(_ provider: NSItemProvider) async -> URL? {
        await withCheckedContinuation { continuation in
            _ = provider.loadObject(ofClass: URL.self) { url, _ in continuation.resume(returning: url?.isFileURL == true ? url : nil) }
        }
    }
    private func showPreview() async {
        previewLoading = true; defer { previewLoading = false }
        do { previewHTML = try await store.preview(current) }
        catch { problem = store.failureText(error, "Nie udało się przygotować podglądu.") }
    }
    private func send() async {
        let draft = current
        // Brakujące pola — czerwona ramka i podpowiedź przy polu (bez okna z komunikatem); przekazanie może nie mieć własnej treści.
        var empty: Set<ComposeField> = []
        if !accounts.contains(where: { $0.id == draft.accountId }) { empty.insert(.account) }
        if draft.to.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { empty.insert(.to) }
        if draft.subject.trimmingCharacters(in: .whitespaces).isEmpty { empty.insert(.subject) }
        // Sam obraz w treści (u491) też jest treścią wiadomości.
        if draft.forward == nil && draft.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !(draft.html ?? "").contains("<img") {
            empty.insert(.text)
        }
        missing = empty
        scheduleInvalid = scheduled && scheduledAt.timeIntervalSinceNow < 30
        if !empty.isEmpty || scheduleInvalid {
            if empty.contains(.subject) && !empty.contains(.to) { subjectFocused = true }
            return
        }
        if let limit = MailAttachmentLimits.problem(attachments) { attachmentNote = limit; return }
        // Obrazy w treści jadą w tej samej wiadomości co załączniki — wspólny limit rozmiaru (jak w CRM).
        let imageBytes = MailInlineImageSize.bytes(draft.html ?? "")
        let fileBytes = attachments.reduce(0) { $0 + $1.size }
        if imageBytes + fileBytes > MailAttachmentLimits.totalBytes {
            attachmentNote = "Załączniki i obrazy w treści mają łącznie \(MailAttachmentLimits.sizeLabel(imageBytes + fileBytes)) — limit to \(MailAttachmentLimits.sizeLabel(MailAttachmentLimits.totalBytes)). Usuń część plików albo obrazów."
            return
        }
        sending = true; defer { sending = false }
        do {
            let notice = try await store.send(draft, attachments: attachments, scheduledAt: scheduled ? scheduledAt : nil)
            store.workspace?.succeed(notice)
            dismiss()
        } catch {
            problem = store.failureText(error, "Nie udało się wysłać wiadomości")
        }
    }
}

/// Wymagane pola okna wiadomości (czerwona ramka po próbie wysyłki).
private enum ComposeField: Hashable { case account, to, subject, text }

private extension View {
    /// Puste wymagane pole: czerwona ramka i podpowiedź pod polem (jak w formularzach CRM) — bez okna z komunikatem.
    func composeRequired(_ missing: Bool, _ message: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            self.overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.red.opacity(missing ? 0.85 : 0), lineWidth: 1.5).allowsHitTesting(false))
            if missing { Text(message).font(.caption).foregroundStyle(.red) }
        }
    }
}

/// Tytuł okna wiadomości z bieżącym tematem (osobny widok — wpisywanie tematu nie przelicza całego okna).
private struct ComposeWindowTitle: View {
    let base: String
    @Binding var subject: String
    var body: some View {
        let trimmed = subject.trimmingCharacters(in: .whitespacesAndNewlines)
        Color.clear.navigationTitle(trimmed.isEmpty ? base : "\(base): \(trimmed)")
    }
}

/// „Przypisz wiadomość” — pracownicy z dostępem do wiadomości (`AssignMessageModal`).
@MainActor struct AssignMessageSheet: View {
    @ObservedObject var store: MessagesStore
    let message: MessageItem
    @Environment(\.dismiss) private var dismiss
    @State private var employees: [MailEmployee] = []
    @State private var loading = true
    @State private var selected: String?
    @State private var saving = false
    @State private var problem: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Przypisz wiadomość").font(.title2.bold())
            if loading { ProgressView("Ładowanie...").frame(maxWidth: .infinity, minHeight: 240) }
            else {
                List(employees, selection: $selected) { employee in
                    HStack {
                        Image(systemName: "person.crop.circle").foregroundStyle(.secondary)
                        VStack(alignment: .leading) { Text(employee.full); if let email = employee.email { Text(email).font(.caption).foregroundStyle(.secondary) } }
                        Spacer()
                        if employee.id == message.assigned_to { Text("Obecnie").font(.caption).foregroundStyle(.secondary) }
                    }.tag(employee.id)
                }.frame(minHeight: 280)
            }
            // Osoba wątku (u500): kolejne wiadomości klienta w tym wątku dostaje przypisana osoba.
            if message.type == "received" {
                Text("Kolejne wiadomości w tym wątku trafią do wybranej osoby.").font(.caption).foregroundStyle(.secondary)
            }
            if let problem { Text(problem).foregroundStyle(.orange).font(.callout) }
            HStack {
                if message.assigned_to != nil {
                    Button("Usuń przypisanie", role: .destructive) { Task { await save(nil) } }.disabled(saving)
                }
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(saving ? "Zapisywanie..." : "Przypisz") { Task { await save(selected) } }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(saving || selected == nil)
            }
        }
        .padding(20).frame(width: 460)
        .overlay { if saving { PendingOverlay(text: "Zapisywanie przypisania…") } }
        .task {
            selected = message.assigned_to
            employees = await store.employees(assignable: true); loading = false
            if employees.isEmpty { problem = "Błąd podczas ładowania pracowników" }
        }
    }
    private func save(_ assignee: String?) async {
        saving = true; defer { saving = false }
        do {
            let reply = try await store.perform([
                "op": .string("assign"), "id": .string(message.id), "type": .string(message.type),
                "assignee": assignee.map { .string($0) } ?? .null, "current": message.assigned_to.map { .string($0) } ?? .null,
            ])
            store.workspace?.succeed(reply["message"]?.text.nonEmpty ?? "Wiadomość została przypisana")
            await store.reloadAfterChange(message)
            dismiss()
        } catch { problem = store.failureText(error, "Błąd przypisywania wiadomości") }
    }
}

/// Zapytanie z wiadomości: nowe (z opiekunem i liczbą osób) albo dołączenie konwersacji do istniejącego (`CreateInquiryFromMessageModal`).
@MainActor struct InquiryFromMessageSheet: View {
    @ObservedObject var store: MessagesStore
    let message: MessageItem
    @Environment(\.dismiss) private var dismiss
    @State private var linkMode = false
    @State private var employees: [MailEmployee] = []
    @State private var owner: String?
    @State private var guests = ""
    @State private var query = ""
    @State private var inquiries: [(id: String, title: String)] = []
    @State private var inquiry: String?
    @State private var wholeThread = true
    @State private var saving = false
    @State private var problem: String?
    private var canLink: Bool { message.type == "received" || message.type == "sent" }
    private var claim: Bool { message.sales?.canClaim == true }
    private var me: String { store.info?.employeeId ?? "" }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(claim ? "Przypisz zapytanie" : "Dodaj zapytanie", systemImage: "list.clipboard").font(.title2.bold())
            if canLink {
                Picker("", selection: $linkMode) { Text("Nowe zapytanie").tag(false); Text("Dołącz do istniejącego zapytania").tag(true) }
                    .pickerStyle(.segmented).labelsHidden().disabled(saving)
            }
            if linkMode && canLink { linkForm } else { createForm }
            if let problem { Text(problem).foregroundStyle(.orange).font(.callout) }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                if linkMode && canLink {
                    Button(saving ? "Zapisywanie…" : "Dołącz do zapytania") { Task { await link() } }
                        .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(saving || inquiry == nil)
                } else {
                    Button(saving ? "Zapisywanie…" : claim ? (owner == me ? "Przypisz mnie" : "Przypisz pracownika") : (owner == me ? "Dodaj i przypisz mnie" : "Dodaj i przypisz pracownika")) { Task { await create() } }
                        .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(saving || owner == nil)
                }
            }
        }
        .padding(20).frame(width: 520)
        .overlay { if saving { PendingOverlay(text: linkMode ? "Wiązanie z zapytaniem…" : "Zapisywanie zapytania…") } }
        .task {
            owner = me.isEmpty ? nil : me
            employees = await store.employees(assignable: false)
            if employees.isEmpty { problem = "Błąd podczas ładowania pracowników" }
        }
        .task(id: query) {
            guard canLink else { return }
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            if let rows = await store.inquiries(matching: query) { inquiries = rows; if !rows.contains(where: { $0.id == inquiry }) { inquiry = nil } }
            else { problem = "Nie udało się pobrać zapytań." }
        }
    }
    private var createForm: some View {
        Form {
            TextField("Liczba osób — opcjonalnie", text: $guests, prompt: Text("Nie ustalono"))
            LabeledContent("Tytuł zapytania", value: "Zapytanie: \(message.subjectLabel)")
            LabeledContent("Nadawca", value: message.from.isEmpty ? "—" : message.from)
            Section("Opiekun zapytania") {
                List(employees, selection: $owner) { employee in Text(employee.full).tag(employee.id) }.frame(minHeight: 180)
            }
        }.formStyle(.grouped).frame(minHeight: 360)
    }
    private var linkForm: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(message.subjectLabel).foregroundStyle(.secondary)
            TextField("Wyszukaj zapytanie…", text: $query).textFieldStyle(.roundedBorder)
            List(inquiries, id: \.id, selection: $inquiry) { row in Text(row.title).tag(row.id) }.frame(minHeight: 220)
            Toggle("Powiąż całą konwersację i kolejne odpowiedzi", isOn: $wholeThread)
            Text("Ten sam temat i rozmówca w tej skrzynce lub identyfikatory odpowiedzi. Odznacz, aby dołączyć tylko wybrany mail.").font(.caption).foregroundStyle(.secondary)
        }
    }
    private func create() async {
        let trimmed = guests.trimmingCharacters(in: .whitespaces)
        if !trimmed.isEmpty, (Int(trimmed) ?? 0) < 1 || (Int(trimmed) ?? 0) > 100_000 { problem = "Podaj całkowitą liczbę osób od 1 do 100 000 lub zostaw pole puste."; return }
        guard let owner else { return }
        saving = true; defer { saving = false }
        do {
            let reply = try await store.perform([
                "op": .string("inquiry"), "id": .string(message.id), "type": .string(message.type), "owner": .string(owner),
                "guestCount": trimmed.isEmpty ? .null : .number(Double(Int(trimmed) ?? 0)),
            ])
            let text = reply["message"]?.text.nonEmpty ?? "Utworzono i przypisano zapytanie."
            if reply["warning"]?.flag == true { store.workspace?.error = text } else { store.workspace?.succeed(text) }
            await store.reloadAfterChange(message)
            dismiss()
        } catch { problem = store.failureText(error, "Nie udało się utworzyć zapytania") }
    }
    private func link() async {
        guard let inquiry else { return }
        saving = true; defer { saving = false }
        do {
            let reply = try await store.perform(["op": .string("link"), "inquiryId": .string(inquiry), "id": .string(message.id), "type": .string(message.type), "thread": .bool(wholeThread)])
            store.workspace?.succeed(reply["message"]?.text.nonEmpty ?? "Konwersacja została powiązana z zapytaniem.")
            await store.reloadAfterChange(message)
            dismiss()
        } catch { problem = store.failureText(error, "Nie udało się zapisać powiązania. Spróbuj ponownie.") }
    }
}

/// „Utwórz zadanie” z kontekstem wiadomości (`CreateTaskFromMessageModal`).
@MainActor struct TaskFromMessageSheet: View {
    @ObservedObject var store: MessagesStore
    let message: MessageItem
    let detail: MessageDetail?
    @Environment(\.dismiss) private var dismiss
    @State private var employees: [MailEmployee] = []
    @State private var title = ""
    @State private var description = ""
    @State private var assignee = ""
    @State private var hasDue = false
    @State private var due = Date()
    @State private var priority = "high"
    @State private var saving = false
    @State private var problem: String?
    private let priorities = [("low", "Niski"), ("medium", "Normalny"), ("high", "Wysoki"), ("urgent", "Pilny")]
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Label("Utwórz zadanie", systemImage: "checklist").font(.title2.bold())
                Text("Zadanie zachowa kontekst tej wiadomości.").font(.caption).foregroundStyle(.secondary)
            }
            Form {
                TextField("Tytuł zadania *", text: $title)
                Picker("Wykonawca", selection: $assignee) {
                    Text("Nieprzypisane").tag("")
                    ForEach(employees) { Text($0.full).tag($0.id) }
                }
                Toggle("Termin", isOn: $hasDue)
                if hasDue { DatePicker("Termin", selection: $due).labelsHidden() }
                Picker("Priorytet", selection: $priority) { ForEach(priorities, id: \.0) { Text($0.1).tag($0.0) } }
                Section("Opis i kontekst") { TextEditor(text: $description).frame(minHeight: 180).font(.callout) }
            }.formStyle(.grouped)
            if let problem { Text(problem).foregroundStyle(.orange).font(.callout) }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction).disabled(saving)
                Button(saving ? "Zapisywanie…" : "Utwórz zadanie") { Task { await create() } }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(saving)
            }
        }
        .padding(20).frame(width: 620, height: 640)
        .overlay { if saving { PendingOverlay(text: "Tworzenie zadania…") } }
        .task {
            title = "Obsłuż: \(message.subjectLabel)"
            let content = detail?.body ?? message.preview
            description = String([
                "Wiadomość źródłowa: /crm/messages/\(message.id)?type=\(message.type)",
                "Nadawca: \(message.from.isEmpty ? "Nieznany" : message.from)",
                "Data wiadomości: \(MailDates.longText(message.date))",
                "Temat wiadomości: \(message.subjectLabel)",
                "",
                "Treść wiadomości:",
                content.isEmpty ? "Brak treści wiadomości" : content,
            ].joined(separator: "\n").prefix(10000))
            employees = await store.employees(assignable: false)
            if employees.isEmpty { problem = "Nie udało się pobrać listy pracowników" }
            let me = store.info?.employeeId ?? ""
            assignee = employees.contains { $0.id == me } ? me : ""
        }
    }
    private func create() async {
        guard !title.trimmingCharacters(in: .whitespaces).isEmpty else { problem = "Podaj tytuł zadania"; return }
        saving = true; defer { saving = false }
        do {
            let reply = try await store.perform([
                "op": .string("task"), "id": .string(message.id), "type": .string(message.type),
                "title": .string(title), "description": .string(description), "priority": .string(priority),
                "assignee": assignee.isEmpty ? .null : .string(assignee),
                "dueDate": hasDue ? .string(ISO8601DateFormatter().string(from: due)) : .null,
            ])
            store.workspace?.succeed(reply["message"]?.text.nonEmpty ?? "Utworzono zadanie z wiadomości")
            dismiss()
        } catch { problem = store.failureText(error, "Nie udało się utworzyć zadania") }
    }
}
