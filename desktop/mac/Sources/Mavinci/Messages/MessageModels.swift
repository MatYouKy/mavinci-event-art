import Foundation

/// Wiadomości CRM (`/bridge/native/v1/messages`) — te same dane co strona `/crm/messages`.
enum MessageFolder: String, CaseIterable, Identifiable {
    case all, contact_form, received, sent, drafts, spam, trash
    var id: String { rawValue }
    var label: String {
        switch self {
        case .all: return "Wszystkie wiadomości"
        case .contact_form: return "Formularz kontaktowy"
        case .received: return "Odebrane"
        case .sent: return "Wysłane"
        case .drafts: return "Wersje robocze"
        case .spam: return "Spam"
        case .trash: return "Kosz"
        }
    }
    var symbol: String {
        switch self {
        case .all: return "envelope"
        case .contact_form: return "list.bullet.rectangle"
        case .received: return "tray"
        case .sent: return "paperplane"
        case .drafts: return "doc"
        case .spam: return "xmark.shield"
        case .trash: return "trash"
        }
    }
    static let mailbox: [MessageFolder] = [.received, .sent, .drafts, .spam, .trash]
}

struct MailAccount: Codable, Identifiable, Equatable {
    let id: String
    let email_address: String
    let account_name: String?
    let display_name: String?
    let account_type: String?
    let can_send: Bool?
    /// Właściciel skrzynki osobistej i skrzynka domyślna (starszy serwer — brak).
    var employee_id: String? = nil
    var is_default: Bool? = nil
    var name: String { display_name ?? account_name ?? email_address }
    var plainName: String { account_name ?? email_address }

    /// Kolejność domyślnego nadawcy (jak `sendingAccountRank` w CRM): 0 — własna domyślna, 1 — własna osobista,
    /// 2 — osobista przypisana, 3 — wspólna, 4 — systemowa (system@ tylko, gdy nie ma innej).
    func sendingRank(employeeID: String?) -> Int {
        let type = account_type ?? "personal"
        if type == "system" { return 4 }
        if type == "personal" {
            let own = employee_id == nil || employeeID == nil || employee_id == employeeID
            return own ? (is_default == true ? 0 : 1) : 2
        }
        return 3
    }

    /// Skrzynka na start okna wysyłki: wskazana (odpowiedź, przeglądana skrzynka), o ile nie systemowa; inaczej własna skrzynka
    /// osoby wysyłającej, potem wspólne.
    static func preferredSender(_ accounts: [MailAccount], preferred: [String?], employeeID: String?) -> String {
        let usable = accounts.filter { $0.can_send != false && $0.id != "all" && $0.id != "contact_form" }
        for id in preferred.compactMap({ $0 }) {
            if let match = usable.first(where: { $0.id == id }), (match.account_type ?? "personal") != "system" { return match.id }
        }
        return usable.sorted { left, right in
            let rank = left.sendingRank(employeeID: employeeID), other = right.sendingRank(employeeID: employeeID)
            if rank != other { return rank < other }
            if (left.is_default == true) != (right.is_default == true) { return left.is_default == true }
            return left.email_address.localizedStandardCompare(right.email_address) == .orderedAscending
        }.first?.id ?? ""
    }
}

struct UnreadCounts: Codable, Equatable {
    var total: Int
    var contactForm: Int
    var byAccount: [String: Int]
    static let empty = UnreadCounts(total: 0, contactForm: 0, byAccount: [:])
}

struct MailboxInfo: Codable {
    var accounts: [MailAccount]
    let hasContactFormAccess: Bool
    let isAdmin: Bool
    let canManage: Bool
    let canView: Bool
    let canCreateTasks: Bool
    let employeeId: String
    var unread: UnreadCounts
    let trashMailboxIds: [String]
    var mailboxOrder: [String]
    let mutedMailboxIds: [String]?
    var mailboxes: [MailAccount] { accounts.filter { $0.id != "all" && $0.id != "contact_form" } }
    var sendingAccounts: [MailAccount] { mailboxes.filter { $0.can_send == true } }
    var hasContactForm: Bool { accounts.contains { $0.id == "contact_form" } }
    var hasAll: Bool { accounts.contains { $0.id == "all" } }
    /// Kolejność skrzynek zapisana w CRM (`preferences.messages.mailboxOrder`), nowe skrzynki na końcu.
    var orderedMailboxes: [MailAccount] {
        let byID = Dictionary(uniqueKeysWithValues: mailboxes.map { ($0.id, $0) })
        let order = mailboxOrder.filter { byID[$0] != nil } + mailboxes.map(\.id).filter { !mailboxOrder.contains($0) }
        return order.compactMap { byID[$0] }
    }
}

struct SalesInquiry: Codable, Equatable {
    let id: String
    let stage: String?
    let ownerId: String?
    let ownerName: String?
    let archived: Bool?
    /// Zdjęcie opiekuna i jego kadr — awatar przy nadawcy / adresacie na liście (serwer: `ownerAvatarUrl`, `ownerAvatarMetadata`).
    let ownerAvatarUrl: String?
    let ownerCrop: AvatarCrop?
    enum CodingKeys: String, CodingKey { case id, stage, ownerId, ownerName, archived, ownerAvatarUrl, ownerAvatarMetadata, ownerCrop }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        stage = try? c.decodeIfPresent(String.self, forKey: .stage)
        ownerId = try? c.decodeIfPresent(String.self, forKey: .ownerId)
        ownerName = try? c.decodeIfPresent(String.self, forKey: .ownerName)
        archived = try? c.decodeIfPresent(Bool.self, forKey: .archived)
        ownerAvatarUrl = try? c.decodeIfPresent(String.self, forKey: .ownerAvatarUrl)
        // Kopia na dysku — gotowy kadr; odpowiedź serwera — `avatar_metadata` opiekuna (jak `EmployeeAvatar` w CRM).
        ownerCrop = (try? c.decodeIfPresent(AvatarCrop.self, forKey: .ownerCrop))
            ?? (try? c.decodeIfPresent(TestModeAvatarMetadata.self, forKey: .ownerAvatarMetadata))?.crop
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encodeIfPresent(stage, forKey: .stage)
        try c.encodeIfPresent(ownerId, forKey: .ownerId)
        try c.encodeIfPresent(ownerName, forKey: .ownerName)
        try c.encodeIfPresent(archived, forKey: .archived)
        try c.encodeIfPresent(ownerAvatarUrl, forKey: .ownerAvatarUrl)
        try c.encodeIfPresent(ownerCrop, forKey: .ownerCrop)
    }
}

struct SalesContext: Codable, Equatable {
    let inquiries: [SalesInquiry]
    let aiStatus: String?
    let available: Bool
    var hasInquiry: Bool { available && !inquiries.isEmpty }
    /// Opiekunowie zapytań bez powtórzeń — awatar przy nadawcy / adresacie (`messageInquiryOwners` w CRM).
    var owners: [SalesInquiry] {
        guard hasInquiry else { return [] }
        var seen = Set<String>()
        return inquiries.filter { inquiry in
            guard let id = inquiry.ownerId else { return false }
            return seen.insert(id).inserted
        }
    }
    /// Potwierdzone zapytanie z puli bez opiekuna — można się do niego przypisać (`canClaimMessageInquiry`).
    var canClaim: Bool {
        guard hasInquiry, inquiries.count == 1, let inquiry = inquiries.first else { return false }
        return inquiry.ownerId == nil && inquiry.archived != true && !["won", "lost"].contains(inquiry.stage ?? "")
    }
    static let stages = ["new": "Nowe", "contacted": "Kontakt", "qualified": "Zakwalifikowane", "offer": "Oferta", "negotiation": "Negocjacje", "won": "Wygrane", "lost": "Przegrane"]
    var aiLabel: String? {
        ["pending": "AI: oczekuje", "processing": "AI: analizuje", "classified": "AI: przeanalizowano",
         "manual_review": "AI: wymaga sprawdzenia", "failed": "AI: analiza nieudana",
         "skipped_continuation": "Kontynuacja / istniejące zapytanie"][aiStatus ?? ""]
    }
}

struct PersonName: Codable, Equatable {
    let name: String?
    let surname: String?
    var full: String { [name, surname].compactMap { $0 }.joined(separator: " ") }
}

struct MailAttachment: Codable, Identifiable, Equatable {
    let id: String
    let filename: String
    let content_type: String?
    let size_bytes: Double?
    let storage_path: String
    var sizeLabel: String { String(format: "%.1f KB", (size_bytes ?? 0) / 1024) }
}

/// Pozycja listy (`MessageListItem`); klucz `typ:id`, bo identyfikatory pochodzą z różnych tabel. Zapisywana w kopii na dysku.
struct MessageItem: Codable, Identifiable, Equatable {
    let id: String
    let type: String
    let from: String
    let to: String
    let subject: String
    let subjectLabel: String
    var preview: String
    let date: String
    var isRead: Bool
    var isStarred: Bool
    let assigned_to: String?
    let assigned_employee: PersonName?
    let email_account_id: String?
    var isDeleted: Bool
    let status: String?
    var sales: SalesContext?
    /// `Message-ID` oraz `In-Reply-To` / `References` — wątki na liście (`MailThreads`).
    let messageId: String?
    let threadRefs: [String]?
    /// Odebrana w Spamie (od kiedy) i powód (`manual`, `sender`, `domain`) — usuwana automatycznie po 60 dniach.
    var spamAt: String?
    var spamReason: String?
    /// Oznaki oszustwa z nadawcy i tematu (`mailSafety.ts` na serwerze); brak — nic podejrzanego.
    let safety: MailSafetySummary?
    var key: String { "\(type):\(id)" }
    var inbound: Bool { type == "received" || type == "contact_form" }
    var typeLabel: String {
        if spamAt != nil { return "Spam" }
        switch type {
        case "contact_form": return "Formularz"
        case "sent": return "Wysłane"
        case "received": return "Odebrane"
        case "draft": return "Wersja robocza"
        default: return type
        }
    }
    var counterpart: String { type == "sent" ? "Do: \(to.trimmingCharacters(in: .whitespaces).isEmpty ? "Nie podano odbiorcy" : to)" : from }
    enum CodingKeys: String, CodingKey {
        case id, type, from, to, subject, subjectLabel, preview, date, isRead, isStarred, status, assigned_to, assigned_employee, email_account_id, isDeleted, sales,
             messageId, threadRefs, spamAt, spamReason, safety
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        type = try c.decode(String.self, forKey: .type)
        from = MessageItem.text(try c.decodeIfPresent(JSONValue.self, forKey: .from))
        to = MessageItem.text(try c.decodeIfPresent(JSONValue.self, forKey: .to))
        subject = (try? c.decodeIfPresent(String.self, forKey: .subject)) ?? ""
        subjectLabel = (try? c.decodeIfPresent(String.self, forKey: .subjectLabel)) ?? subject
        preview = (try? c.decodeIfPresent(String.self, forKey: .preview)) ?? ""
        date = (try? c.decodeIfPresent(String.self, forKey: .date)) ?? ""
        isRead = (try? c.decodeIfPresent(Bool.self, forKey: .isRead)) ?? true
        isStarred = (try? c.decodeIfPresent(Bool.self, forKey: .isStarred)) ?? false
        assigned_to = try? c.decodeIfPresent(String.self, forKey: .assigned_to)
        assigned_employee = try? c.decodeIfPresent(PersonName.self, forKey: .assigned_employee)
        email_account_id = try? c.decodeIfPresent(String.self, forKey: .email_account_id)
        isDeleted = (try? c.decodeIfPresent(Bool.self, forKey: .isDeleted)) ?? false
        status = try? c.decodeIfPresent(String.self, forKey: .status)
        sales = try? c.decodeIfPresent(SalesContext.self, forKey: .sales)
        messageId = try? c.decodeIfPresent(String.self, forKey: .messageId)
        threadRefs = try? c.decodeIfPresent([String].self, forKey: .threadRefs)
        spamAt = try? c.decodeIfPresent(String.self, forKey: .spamAt)
        spamReason = try? c.decodeIfPresent(String.self, forKey: .spamReason)
        safety = try? c.decodeIfPresent(MailSafetySummary.self, forKey: .safety)
    }
    /// Zapis w kopii na dysku — bez lejka sprzedaży (przechowywany osobno i odświeżany niezależnie).
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id); try c.encode(type, forKey: .type)
        try c.encode(from, forKey: .from); try c.encode(to, forKey: .to)
        try c.encode(subject, forKey: .subject); try c.encode(subjectLabel, forKey: .subjectLabel)
        try c.encode(preview, forKey: .preview); try c.encode(date, forKey: .date)
        try c.encode(isRead, forKey: .isRead); try c.encode(isStarred, forKey: .isStarred)
        try c.encodeIfPresent(status, forKey: .status)
        try c.encodeIfPresent(assigned_to, forKey: .assigned_to); try c.encodeIfPresent(assigned_employee, forKey: .assigned_employee)
        try c.encodeIfPresent(email_account_id, forKey: .email_account_id); try c.encode(isDeleted, forKey: .isDeleted)
        try c.encodeIfPresent(messageId, forKey: .messageId); try c.encodeIfPresent(threadRefs, forKey: .threadRefs)
        try c.encodeIfPresent(spamAt, forKey: .spamAt); try c.encodeIfPresent(spamReason, forKey: .spamReason)
        try c.encodeIfPresent(safety, forKey: .safety)
    }
    static func text(_ value: JSONValue?) -> String {
        switch value {
        case .string(let v): return v
        case .array(let v): return v.map(\.text).filter { !$0.isEmpty }.joined(separator: ", ")
        case .number(let v): return String(v)
        default: return ""
        }
    }
}

/// Szczegóły z podglądem HTML gotowym do `WKWebView` (bez skryptów, z obrazami stopki).
struct MessageDetail: Decodable, Equatable {
    let item: MessageItem
    let body: String
    let html: String?
    /// Treść bez własnych kolorów i tła — w ciemnym motywie pokazywana na ciemnym tle.
    let plain: Bool
    let attachments: [MailAttachment]
    let attachmentsError: String?
    let replyAddress: String
    let cc: String
    let employeeId: String?
    let phone: String?
    let deliveryArchive: JSONValue?
    /// Ocena bezpieczeństwa odebranej wiadomości (treść pobrana wcześniej jej nie ma — `MessagesStore.loadSafety`).
    let safetyReport: MailSafetyReport?
    struct Reply: Decodable { let message: MessageDetail }
    enum CodingKeys: String, CodingKey { case body, html, plain, attachments, attachmentsError, replyAddress, cc, employeeId, phone, deliveryArchive, safetyReport }
    init(from decoder: Decoder) throws {
        item = try MessageItem(from: decoder)
        let c = try decoder.container(keyedBy: CodingKeys.self)
        body = (try? c.decodeIfPresent(String.self, forKey: .body)) ?? ""
        html = try? c.decodeIfPresent(String.self, forKey: .html)
        plain = (try? c.decodeIfPresent(Bool.self, forKey: .plain)) ?? false
        attachments = (try? c.decodeIfPresent([MailAttachment].self, forKey: .attachments)) ?? []
        attachmentsError = try? c.decodeIfPresent(String.self, forKey: .attachmentsError)
        replyAddress = (try? c.decodeIfPresent(String.self, forKey: .replyAddress)) ?? ""
        cc = MessageItem.text(try? c.decodeIfPresent(JSONValue.self, forKey: .cc))
        employeeId = try? c.decodeIfPresent(String.self, forKey: .employeeId)
        phone = try? c.decodeIfPresent(String.self, forKey: .phone)
        deliveryArchive = try? c.decodeIfPresent(JSONValue.self, forKey: .deliveryArchive)
        safetyReport = try? c.decodeIfPresent(MailSafetyReport.self, forKey: .safetyReport)
    }
}

struct MailEmployee: Decodable, Identifiable, Hashable {
    let id: String
    let name: String?
    let surname: String?
    let email: String?
    var full: String { [name, surname].compactMap { $0 }.joined(separator: " ") }
}

enum MailDates {
    static let zone = TimeZone(identifier: "Europe/Warsaw") ?? .current
    private static let fractional: ISO8601DateFormatter = { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f }()
    private static let plain = ISO8601DateFormatter()
    static func parse(_ value: String) -> Date? {
        fractional.date(from: value) ?? plain.date(from: value)
            ?? plain.date(from: value.replacingOccurrences(of: " ", with: "T").replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression))
    }
    private static func formatter(_ format: String) -> DateFormatter {
        let f = DateFormatter(); f.locale = Locale(identifier: "pl_PL"); f.timeZone = zone; f.dateFormat = format; return f
    }
    private static let time = formatter("HH:mm")
    private static let day = formatter("dd.MM.yyyy")
    private static let full: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "pl_PL"); f.timeZone = zone; f.dateStyle = .medium; f.timeStyle = .short; return f }()
    private static let long: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "pl_PL"); f.timeZone = zone; f.dateStyle = .long; f.timeStyle = .short; return f }()
    /// Jak `formatDate` listy w CRM: dziś — godzina, „wczoraj o”, „przedwczoraj o”, „N dni temu”, starsze — data i godzina.
    static func list(_ value: String) -> String {
        guard let date = parse(value) else { return "Brak daty" }
        var calendar = Calendar(identifier: .gregorian); calendar.timeZone = zone
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: Date())).day ?? 0
        let hour = time.string(from: date)
        switch days {
        case 0: return hour
        case 1: return "wczoraj o \(hour)"
        case 2: return "przedwczoraj o \(hour)"
        case 3..<7: return "\(days) dni temu"
        default: return "\(day.string(from: date)), \(hour)"
        }
    }
    static func medium(_ value: String) -> String { parse(value).map { full.string(from: $0) } ?? value }
    static func longText(_ value: String) -> String { parse(value).map { long.string(from: $0) } ?? value }
}

/// Adresy e-mail z nagłówka (`Jan <jan@x.pl>, ola@y.pl`) — małymi literami, bez powtórzeń.
func emailAddresses(_ value: String) -> [String] {
    guard let regex = try? NSRegularExpression(pattern: #"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}"#, options: [.caseInsensitive]) else { return [] }
    var seen: [String] = []
    for match in regex.matches(in: value, range: NSRange(value.startIndex..., in: value)) {
        if let range = Range(match.range, in: value) {
            let address = value[range].lowercased()
            if !seen.contains(address) { seen.append(address) }
        }
    }
    return seen
}

// MARK: Wątki na liście

/// Wątek na liście wiadomości (jak Thunderbird): wiadomość, która zaczęła rozmowę, i odpowiedzi pod nią (od najstarszej).
struct MailThread: Identifiable {
    let root: MessageItem
    let replies: [MessageItem]
    /// Najnowsza wiadomość wątku — według niej wątek stoi na liście.
    let latest: MessageItem
    let unread: Int
    let unreadReplies: Int
    var id: String { root.key }
}

/// Dane wiadomości potrzebne do łączenia w wątki — liczone raz na wiadomość (`MessagesStore.visibleThreads`).
struct MailThreadMeta {
    let time: TimeInterval
    let subject: String
    let isReply: Bool
    let people: Set<String>
    let messageId: String
    let refs: [String]
}

/// Ten sam algorytm co `groupMailThreads` w CRM (`src/lib/CRM/messages/mailThreads.ts`):
/// 1. nagłówki — ten sam `Message-ID` albo `Message-ID` w `In-Reply-To` / `References` drugiej wiadomości;
/// 2. temat z „Re:”, „Fwd:”, „Odp:”, „PD:”… — dołącza do wcześniejszej o tym samym temacie (do 90 dni) z tą samą osobą po drugiej
///    stronie (adres spoza własnych skrzynek; przy wiadomości wewnętrznej — dowolny wspólny adres).
/// Wersje robocze zawsze osobno. Wątki od najnowszej wiadomości.
enum MailThreads {
    private static let prefixPattern = #"^\s*(re|odp|fwd?|pd|aw|wg|sv|tr|rv)\s*(\[\d+\])?\s*:\s*"#
    private static let subjectWindow: TimeInterval = 90 * 24 * 60 * 60

    static func messageId(_ value: String?) -> String {
        let raw = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if let open = raw.firstIndex(of: "<"), let close = raw[open...].firstIndex(of: ">"), raw.index(after: open) < close {
            return raw[raw.index(after: open)..<close].trimmingCharacters(in: .whitespaces).lowercased()
        }
        return raw.lowercased()
    }
    private static func stripPrefix(_ value: String) -> String? {
        guard let range = value.range(of: prefixPattern, options: [.regularExpression, .caseInsensitive]) else { return nil }
        return String(value[range.upperBound...])
    }
    static func isReply(_ subject: String) -> Bool { stripPrefix(subject) != nil }
    /// Temat wątku: bez „Re:”, „Odp:”, „Fwd:”… (także powtórzonych), nadmiarowych spacji i wielkości liter.
    static func subject(_ subject: String) -> String {
        var value = subject.trimmingCharacters(in: .whitespacesAndNewlines)
        while let rest = stripPrefix(value) { value = rest.trimmingCharacters(in: .whitespacesAndNewlines) }
        return value.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ").lowercased()
    }
    static func meta(_ item: MessageItem) -> MailThreadMeta {
        MailThreadMeta(
            time: MailDates.parse(item.date)?.timeIntervalSince1970 ?? 0,
            subject: subject(item.subject),
            isReply: isReply(item.subject),
            people: Set(emailAddresses(item.from) + emailAddresses(item.to)),
            messageId: messageId(item.messageId),
            refs: (item.threadRefs ?? []).map { messageId($0) }.filter { !$0.isEmpty }
        )
    }
    /// „1 odpowiedź”, „3 odpowiedzi”.
    static func repliesLabel(_ count: Int) -> String { "\(count) \(count == 1 ? "odpowiedź" : "odpowiedzi")" }
    /// „1 nowa”, „3 nowe”, „5 nowych”.
    static func unreadLabel(_ count: Int) -> String {
        let tens = count % 100, units = count % 10
        let word = count == 1 ? "nowa" : (2...4).contains(units) && !(12...14).contains(tens) ? "nowe" : "nowych"
        return "\(count) \(word)"
    }

    static func group(_ items: [MessageItem], own: Set<String>, meta: (MessageItem) -> MailThreadMeta) -> [MailThread] {
        let metas = items.map(meta)
        var parent = Array(items.indices)
        func find(_ index: Int) -> Int {
            var current = index
            while parent[current] != current { parent[current] = parent[parent[current]]; current = parent[current] }
            return current
        }
        func join(_ a: Int, _ b: Int) {
            let left = find(a), right = find(b)
            if left != right { parent[max(left, right)] = min(left, right) }
        }
        let threadable = items.map { $0.type != "draft" }

        // 1. Nagłówki.
        var byId: [String: Int] = [:]
        for index in items.indices where threadable[index] && !metas[index].messageId.isEmpty {
            if let seen = byId[metas[index].messageId] { join(seen, index) } else { byId[metas[index].messageId] = index }
        }
        for index in items.indices where threadable[index] {
            for ref in metas[index].refs { if let match = byId[ref] { join(index, match) } }
        }

        // 2. Temat z „Re:” / „Fwd:” + ta sama druga strona rozmowy.
        var bySubject: [String: [Int]] = [:]
        for index in items.indices where threadable[index] && !metas[index].subject.isEmpty {
            bySubject[metas[index].subject, default: []].append(index)
        }
        for group in bySubject.values where group.count > 1 {
            let sorted = group.sorted { metas[$0].time != metas[$1].time ? metas[$0].time < metas[$1].time : $0 < $1 }
            for (position, index) in sorted.enumerated() where metas[index].isReply {
                let mine = metas[index].people
                let external = mine.subtracting(own)
                let candidates = external.isEmpty ? mine : external
                if candidates.isEmpty { continue }
                var previous = position - 1
                while previous >= 0 {
                    let other = sorted[previous]
                    if metas[index].time - metas[other].time > subjectWindow { break }
                    if !candidates.isDisjoint(with: metas[other].people) { join(index, other); break }
                    previous -= 1
                }
            }
        }

        var groups: [Int: [Int]] = [:]
        for index in items.indices { groups[find(index), default: []].append(index) }
        let threads = groups.values.map { list -> (thread: MailThread, latest: TimeInterval, first: Int) in
            let sorted = list.sorted { metas[$0].time != metas[$1].time ? metas[$0].time < metas[$1].time : $0 < $1 }
            let ordered = sorted.map { items[$0] }
            let replies = Array(ordered.dropFirst())
            let thread = MailThread(
                root: ordered[0], replies: replies, latest: ordered[ordered.count - 1],
                unread: ordered.filter { !$0.isRead }.count, unreadReplies: replies.filter { !$0.isRead }.count
            )
            return (thread, metas[sorted[sorted.count - 1]].time, list.min() ?? 0)
        }
        return threads.sorted { $0.latest != $1.latest ? $0.latest > $1.latest : $0.first < $1.first }.map { $0.thread }
    }
}
