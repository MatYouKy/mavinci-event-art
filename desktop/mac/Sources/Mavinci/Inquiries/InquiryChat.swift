import SwiftUI

// MARK: Czat zapytania i pytania o postęp (`docs/inquiry-chat.md`)
//
// Rozmowa w Komunikatorze przypięta do zapytania — opiekun, współpracownicy i osoby, które ją otworzyły (jak czat spotkania).
// „Zapytaj o postęp…” — administrator, przełożony (także pośredni) i kierownik zespołu sprzedaży pytają opiekuna albo
// współpracownika; pytanie trafia do czatu zapytania i czeka na odpowiedź („Czeka na Twoją odpowiedź”, „Czekasz na
// odpowiedź: …”). Pierwsza wiadomość pytanej osoby w czacie zamyka pytanie; „Zamknij pytanie” — pytający albo pytany.
// Serwer: `/bridge/native/v1/inquiries` — GET op=chat | statusRequests, POST op=chatOpen | statusAsk | statusClose.
// Tak samo w CRM (`InquiryChatPanel.tsx`) i w telefonie (`InquiryChatCard.tsx`).

struct InquiryStatusRequest: Decodable, Identifiable, Equatable {
    let id: String
    let inquiryId: String
    let conversationId: String?
    let askedBy: String
    let askedByName: String
    let askedTo: String
    let askedToName: String
    let question: String
    let createdAt: String
    let answeredAt: String?
    let answerPreview: String?
}

struct InquiryChatTarget: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    /// Opiekun zapytania (pozostali — współpracownicy).
    let owner: Bool
    let canAsk: Bool
}

struct InquiryChatInfo: Decodable, Equatable {
    var conversationId: String?
    var member: Bool
    var messages: Int
    var unread: Int
    var me: String?
    /// „Zapytaj o postęp…” dostępne.
    var canAsk: Bool
    var targets: [InquiryChatTarget]
    /// Otwarte pytania o postęp (od najstarszego).
    var requests: [InquiryStatusRequest]
    /// Ostatnie odpowiedzi (do 3, z 30 dni).
    var answered: [InquiryStatusRequest]
}

/// Opisy pytań o postęp — jak `inquiryChat.ts` w CRM i w telefonie.
enum InquiryStatusText {
    static let defaultQuestion = "Na jakim etapie jest to zapytanie i jaki jest następny krok?"

    static func label(_ request: InquiryStatusRequest, me: String?) -> String {
        if let me, request.askedTo == me { return "Czeka na Twoją odpowiedź — pyta \(request.askedByName)" }
        if let me, request.askedBy == me { return "Czekasz na odpowiedź: \(request.askedToName)" }
        return "Pytanie o postęp: \(request.askedByName) → \(request.askedToName)"
    }

    /// „od 5 min”, „od 2 h”, „od 1 dnia”, „od 3 dni”.
    static func waiting(_ createdAt: String, now: Date = Date()) -> String {
        guard let date = MeetingDates.parse(createdAt) else { return "" }
        let minutes = max(1, Int(now.timeIntervalSince(date) / 60))
        if minutes < 60 { return "od \(minutes) min" }
        let hours = minutes / 60
        if hours < 24 { return "od \(hours) h" }
        let days = hours / 24
        return "od \(days) \(days == 1 ? "dnia" : "dni")"
    }
}

/// Oznaczenie pytania o postęp na karcie lejka i w szczegółach — skierowane do mnie wyróżnione.
@MainActor struct InquiryStatusBadge: View {
    let requests: [InquiryStatusRequest]
    let me: String?

    var body: some View {
        if let request = requests.first(where: { $0.askedTo == me }) ?? requests.first {
            let forMe = request.askedTo == me
            let more = requests.count > 1 ? " (+\(requests.count - 1))" : ""
            Label("\(InquiryStatusText.label(request, me: me)) · \(InquiryStatusText.waiting(request.createdAt))\(more)", systemImage: "questionmark.circle")
                .font(.caption2.weight(.medium)).lineLimit(2)
                .foregroundStyle(forMe ? CrmTheme.rgb(0xfde68a) : Color.secondary)
                .padding(6).frame(maxWidth: .infinity, alignment: .leading)
                .background((forMe ? CrmTheme.rgb(0xfbbf24) : Color.primary).opacity(forMe ? 0.12 : 0.05), in: RoundedRectangle(cornerRadius: 6))
                .help(request.question)
        }
    }
}

extension InquiriesStore {
    /// Otwarte pytania o postęp widoczne dla pracownika (`get_inquiry_status_requests`) — oznaczenia w lejku. Bez migracji — puste.
    func loadStatusRequests() async {
        guard let api else { return }
        struct Reply: Decodable { let requests: [InquiryStatusRequest] }
        guard let data = try? await api.get("/inquiries", query: ["op": "statusRequests"]),
              let reply = try? JSONDecoder().decode(Reply.self, from: data) else { return }
        publishStatusRequests(Dictionary(grouping: reply.requests, by: { $0.inquiryId }))
    }
}

/// „Czat zapytania” w karcie zapytania i w szczegółach lejka: otwarcie rozmowy, otwarte pytania o postęp, ostatnie odpowiedzi
/// i „Zapytaj o postęp…”.
@MainActor struct InquiryChatBox: View {
    @ObservedObject var store: InquiriesStore
    let inquiryID: String
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var info: InquiryChatInfo?
    @State private var unavailable = false
    @State private var opening = false
    @State private var asking = false
    @State private var closing: String?

    var body: some View {
        Group {
            if let info, !unavailable { content(info) }
        }
        .task(id: inquiryID) {
            info = nil
            unavailable = false
            await load()
            // Odpowiedź przychodzi w czacie — co minutę świeże pytania i liczniki.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                if Task.isCancelled { break }
                await load()
            }
        }
        .sheet(isPresented: $asking) {
            InquiryAskStatusSheet(store: store, inquiryID: inquiryID, targets: (info?.targets ?? []).filter { $0.canAsk }) { conversation in
                await load()
                await store.loadStatusRequests()
                if let conversation { state.openChat(conversationID: conversation) }
            }
            .environmentObject(state).environment(\.crmTheme, state.theme).tint(state.theme.accent)
        }
    }

    private func content(_ info: InquiryChatInfo) -> some View {
        let unread = info.member ? info.unread : 0
        let messages = info.member ? info.messages : 0
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label("Czat zapytania", systemImage: "bubble.left.and.bubble.right").foregroundStyle(.secondary)
                Spacer()
                Button { Task { await open() } } label: {
                    HStack(spacing: 4) {
                        Text("Otwórz czat")
                        if unread > 0 {
                            Text(unread > 99 ? "99+" : "\(unread)").font(.caption2.bold()).padding(.horizontal, 5)
                                .background(Color.red, in: Capsule()).foregroundStyle(.white)
                        }
                    }
                }
                .buttonStyle(.link).disabled(opening)
            }
            Text(messages > 0 ? "\(messages == 1 ? "1 wiadomość" : "\(messages) wiadomości")\(unread > 0 ? " · nowe: \(unread)" : "")"
                              : "Rozmowa zespołu o tym zapytaniu — opiekun, współpracownicy i przełożeni.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            ForEach(info.requests) { request in requestRow(request, me: info.me) }
            ForEach(info.answered) { request in
                Text(answerLine(request))
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            }
            if info.canAsk {
                Button("Zapytaj o postęp…", systemImage: "questionmark.bubble") { asking = true }.buttonStyle(.link)
                    .help("Pytanie trafi do czatu zapytania i poczeka na odpowiedź")
            }
        }
        .padding(10).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }

    /// „Mariusz odpowiedział(a) 02.12.2026, 15:10: …”.
    private func answerLine(_ request: InquiryStatusRequest) -> String {
        let when = request.answeredAt.flatMap(MeetingDates.parse).map { " \(InquiryFormat.full($0))" } ?? ""
        return "\(request.askedToName) odpowiedział(a)\(when): \(request.answerPreview ?? "—")"
    }

    private func requestRow(_ request: InquiryStatusRequest, me: String?) -> some View {
        let forMe = request.askedTo == me
        return VStack(alignment: .leading, spacing: 4) {
            Label("\(InquiryStatusText.label(request, me: me)) · \(InquiryStatusText.waiting(request.createdAt))", systemImage: "questionmark.circle")
                .font(.caption.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
            Text(request.question).font(.caption).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            HStack(spacing: 12) {
                if forMe { Button("Odpowiedz w czacie") { Task { await open() } }.buttonStyle(.link) }
                if request.askedBy == me || forMe {
                    Button(closing == request.id ? "Zamykam…" : "Zamknij pytanie") { Task { await close(request) } }
                        .buttonStyle(.link).disabled(closing != nil)
                        .help("Np. odpowiedź padła telefonicznie")
                }
            }
            .font(.caption)
        }
        .padding(8).frame(maxWidth: .infinity, alignment: .leading)
        .background((forMe ? CrmTheme.rgb(0xfbbf24) : theme.accent).opacity(forMe ? 0.12 : 0.06), in: RoundedRectangle(cornerRadius: 8))
    }

    private func load() async {
        do {
            info = try await store.workspaceGet(InquiryChatInfo.self, "chat", inquiryID)
            unavailable = false
        } catch {
            // Przed migracją czatu zapytania (albo bez dostępu) pole się nie pokazuje.
            if info == nil { unavailable = true }
        }
    }

    private func open() async {
        opening = true
        defer { opening = false }
        struct Reply: Decodable { let chat: InquiryChatInfo }
        do {
            let reply = try await store.workspacePost(Reply.self, "chatOpen", inquiryID, refresh: false)
            info = reply.chat
            if let conversation = reply.chat.conversationId { state.openChat(conversationID: conversation) }
        } catch {
            state.error = store.failureText(error, "Nie udało się otworzyć czatu zapytania.")
        }
    }

    private func close(_ request: InquiryStatusRequest) async {
        closing = request.id
        defer { closing = nil }
        struct Reply: Decodable { let message: String }
        do {
            let reply = try await store.workspacePost(Reply.self, "statusClose", inquiryID, ["requestId": .string(request.id)], refresh: false)
            state.succeed(reply.message)
            await load()
            await store.loadStatusRequests()
        } catch {
            state.error = store.failureText(error, "Nie udało się zamknąć pytania.")
        }
    }
}

/// „Zapytaj o postęp”: do kogo (opiekun domyślnie, współpracownik) i treść pytania.
@MainActor struct InquiryAskStatusSheet: View {
    @ObservedObject var store: InquiriesStore
    let inquiryID: String
    let targets: [InquiryChatTarget]
    let sent: (String?) async -> Void
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var state: Workspace
    @State private var target = ""
    @State private var question = InquiryStatusText.defaultQuestion
    @State private var sending = false
    @State private var problem: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Zapytaj o postęp").font(.title2.bold())
            Text("Pytanie trafi do czatu zapytania i poczeka na odpowiedź. Bez odpowiedzi przez 3 godziny (dni robocze 8–18) pytana osoba dostanie przypomnienie.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if targets.count > 1 {
                Picker("Do:", selection: $target) {
                    ForEach(targets) { person in Text(person.owner ? "\(person.name) (opiekun)" : person.name).tag(person.id) }
                }
            } else if let person = targets.first {
                Text("Do: \(person.name)\(person.owner ? " (opiekun)" : "")")
            }
            TextEditor(text: $question).font(.body).frame(minHeight: 110)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.25)))
            if let problem { Text(problem).font(.callout).foregroundStyle(.orange) }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction).disabled(sending)
                Button { Task { await send() } } label: { Label("Wyślij pytanie", systemImage: "paperplane") }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(sending || targets.isEmpty)
            }
        }
        .padding(20).frame(width: 480)
        .onAppear { if target.isEmpty { target = (targets.first { $0.owner } ?? targets.first)?.id ?? "" } }
        .overlay { if sending { PendingOverlay(text: "Wysyłanie pytania…") } }
        .interactiveDismissDisabled(sending)
    }

    private func send() async {
        let text = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.count >= 3 else { problem = "Napisz pytanie (co najmniej 3 znaki)."; return }
        guard text.count <= 1000 else { problem = "Pytanie może mieć najwyżej 1000 znaków."; return }
        guard !target.isEmpty else { problem = "Wybierz osobę."; return }
        sending = true
        problem = nil
        defer { sending = false }
        struct Reply: Decodable { let conversationId: String?; let message: String }
        do {
            let reply = try await store.workspacePost(Reply.self, "statusAsk", inquiryID, ["question": .string(text), "to": .string(target)], refresh: false)
            state.succeed(reply.message)
            dismiss()
            await sent(reply.conversationId)
        } catch {
            problem = store.failureText(error, "Nie udało się zadać pytania.")
        }
    }
}
