import SwiftUI
import AppKit

// MARK: Ocena bezpieczeństwa i Spam — jak w CRM (`MailSafetyPanel.tsx`, `SpamDialog.tsx`) i w telefonie (`MailSafety.tsx`).
// Ocenę liczy serwer (`src/lib/CRM/messages/mailSafety.ts`): skrót na liście (`safety`), pełna w treści (`safetyReport`).

/// Skrót oceny na liście — tylko wiadomości podejrzane (`suspicious`) i niebezpieczne (`dangerous`).
struct MailSafetySummary: Codable, Equatable {
    let level: String
    let title: String
    let reasons: [String]
    var dangerous: Bool { level == "dangerous" }
}

/// Pełna ocena: poziom, powody po polsku i prawdziwe adresy linków.
struct MailSafetyReport: Codable, Equatable {
    struct Signal: Codable, Equatable { let code: String; let weight: Int; let text: String }
    struct Link: Codable, Equatable { let url: String; let domain: String; let text: String; let shownDomain: String?; let risky: Bool }
    let level: String
    let score: Int
    let title: String
    let advice: String
    let brand: String?
    let senderAddress: String?
    let senderDomain: String?
    let signals: [Signal]
    let links: [Link]
    let partial: Bool
    var warns: Bool { level != "safe" }
}

/// Zablokowany nadawca skrzynki (adres albo domena) — jego wiadomości trafiają od razu do Spamu.
struct MailSpamSender: Decodable, Identifiable, Equatable {
    let id: String
    let kind: String
    let value: String
    let created_at: String
}

enum MailSpamRules {
    /// Spam jest usuwany po tylu dniach (`private.purge_spam_emails`).
    static let retentionDays = 60
    /// Poczta ogólnodostępna — ta sama lista co `private.email_free_domain` i `mailSafety.ts` (takiej domeny nie blokujemy w całości).
    static let freeDomains: Set<String> = [
        "gmail.com", "googlemail.com", "wp.pl", "o2.pl", "onet.pl", "onet.eu", "op.pl", "poczta.onet.pl", "interia.pl", "interia.eu", "poczta.fm",
        "vp.pl", "gazeta.pl", "tlen.pl", "buziaczek.pl", "go2.pl", "spoko.pl", "autograf.pl", "outlook.com", "outlook.pl", "hotmail.com", "live.com",
        "msn.com", "yahoo.com", "yahoo.pl", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net",
        "gmx.de", "mail.com", "yandex.com", "zoho.com",
    ]
    /// Adres nadawcy z „Imię <adres>” (pierwszy w nawiasach) albo pierwszy adres w tekście — małymi literami.
    static func address(_ from: String) -> String? {
        if let open = from.firstIndex(of: "<"), let close = from[open...].firstIndex(of: ">") {
            let inner = from[from.index(after: open)..<close].trimmingCharacters(in: .whitespaces)
            if inner.contains("@") { return inner.lowercased() }
        }
        return emailAddresses(from).first
    }
    static func domain(_ address: String?) -> String? {
        guard let address, let at = address.lastIndex(of: "@") else { return nil }
        let domain = String(address[address.index(after: at)...]).lowercased()
        return domain.isEmpty ? nil : domain
    }
    /// Dzień automatycznego usunięcia wiadomości ze Spamu.
    static func purgeDate(_ spamAt: String) -> Date? {
        MailDates.parse(spamAt)?.addingTimeInterval(TimeInterval(retentionDays * 86_400))
    }
}

/// Ocena wiadomości w podglądzie: podejrzana i niebezpieczna — zawsze widoczna; bezpieczna — po „Sprawdź wiadomość”.
@MainActor struct MailSafetyPanel: View {
    let report: MailSafetyReport
    @Binding var open: Bool
    var onSpam: (() -> Void)?
    private var tint: Color { report.level == "dangerous" ? .red : report.level == "suspicious" ? .orange : .green }
    private var symbol: String {
        report.level == "dangerous" ? "xmark.shield.fill" : report.level == "suspicious" ? "exclamationmark.shield.fill" : "checkmark.shield.fill"
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: symbol).foregroundStyle(tint)
                VStack(alignment: .leading, spacing: 2) {
                    Text(report.title).font(.callout.weight(.semibold)).foregroundStyle(tint)
                    Text(report.signals.first?.text ?? report.advice).font(.caption).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 6)
                if let onSpam, report.warns {
                    Button("Przenieś do Spamu", action: onSpam).buttonStyle(.borderedProminent).tint(.red).controlSize(.small)
                }
                Button(open ? "Zwiń" : "Szczegóły") { open.toggle() }.buttonStyle(.borderless).controlSize(.small)
            }
            if open { details }
        }
        .padding(10)
        .background(tint.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(tint.opacity(0.35)))
    }
    @ViewBuilder private var details: some View {
        Divider()
        Text(report.advice).font(.caption).fixedSize(horizontal: false, vertical: true)
        ForEach(report.signals, id: \.code) { signal in
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("•")
                Text(signal.text).fixedSize(horizontal: false, vertical: true)
            }.font(.caption)
        }
        if let sender = report.senderAddress {
            Text("Faktyczny adres nadawcy: \(sender)").font(.caption).foregroundStyle(.secondary).textSelection(.enabled)
        }
        if report.links.isEmpty {
            if !report.partial { Text("Wiadomość nie zawiera linków.").font(.caption).foregroundStyle(.secondary) }
        } else {
            Text("Dokąd naprawdę prowadzą linki (\(report.links.count)):").font(.caption).foregroundStyle(.secondary)
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(report.links.enumerated()), id: \.offset) { _, link in linkRow(link) }
                }
            }.frame(maxHeight: 180)
        }
    }
    private func linkRow(_ link: MailSafetyReport.Link) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(link.shownDomain.map { "\(link.domain) — tekst linku udaje \($0)" } ?? link.domain)
                .font(.caption.weight(.semibold)).foregroundStyle(link.risky ? Color.red : Color.primary)
            Text(link.url).font(.caption2.monospaced()).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle).help(link.url)
        }
        .padding(.horizontal, 6).padding(.vertical, 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background((link.risky ? Color.red : Color.primary).opacity(0.07), in: RoundedRectangle(cornerRadius: 5))
    }
}

/// Pasek wiadomości w Spamie: powód, dzień automatycznego usunięcia i „To nie spam”.
@MainActor struct SpamNoticeBar: View {
    let spamAt: String
    let reason: String?
    var onNotSpam: (() -> Void)?
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "xmark.shield").foregroundStyle(.red)
            Text(text).font(.caption).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 6)
            if let onNotSpam { Button("To nie spam", action: onNotSpam).controlSize(.small) }
        }
        .padding(8)
        .background(Color.red.opacity(0.08), in: RoundedRectangle(cornerRadius: 8))
    }
    private var text: String {
        let why: String
        switch reason {
        case "manual": why = " — oznaczona jako spam"
        case "sender": why = " — nadawca jest zablokowany"
        case "domain": why = " — domena nadawcy jest zablokowana"
        default: why = ""
        }
        guard let date = MailSpamRules.purgeDate(spamAt) else { return "Wiadomość w Spamie\(why)." }
        return "Wiadomość w Spamie\(why). Zostanie usunięta automatycznie \(date.formatted(date: .abbreviated, time: .omitted))."
    }
}

/// „Oznacz jako spam” — zablokuj adres nadawcy (domyślnie), całą domenę (nie dla poczty ogólnodostępnej i domeny firmy) albo
/// tylko tę wiadomość. Jak „Niechciane” w Thunderbirdzie.
@MainActor struct SpamSheet: View {
    @ObservedObject var store: MessagesStore
    let message: MessageItem
    @Environment(\.dismiss) private var dismiss
    @State private var block = ""
    @State private var saving = false
    @State private var problem: String?
    var body: some View {
        let address = MailSpamRules.address(message.from)
        let domain = MailSpamRules.domain(address)
        let own = store.info?.accounts.first { $0.id == message.email_account_id }.flatMap { MailSpamRules.domain($0.email_address) }
        let fromOwn = own != nil && domain == own
        let canAddress = address != nil && !fromOwn
        let canDomain = domain.map { !fromOwn && !MailSpamRules.freeDomains.contains($0) } ?? false
        let choice = block.isEmpty ? (canAddress ? "address" : "none") : block
        VStack(alignment: .leading, spacing: 12) {
            Text("Oznacz jako spam").font(.title2.bold())
            Text("Wiadomość od \(address ?? message.from) trafi do folderu Spam.").foregroundStyle(.secondary)
            option("address", choice: choice, enabled: canAddress, title: address.map { "Zablokuj nadawcę \($0)" } ?? "Zablokuj nadawcę",
                   detail: fromOwn ? "To adres z domeny firmy — nie można go zablokować."
                       : "Kolejne wiadomości z tego adresu trafią od razu do Spamu, a wcześniejsze zostaną tam przeniesione.")
            option("domain", choice: choice, enabled: canDomain, title: canDomain ? "Zablokuj całą domenę \(domain ?? "")" : "Zablokuj całą domenę",
                   detail: canDomain ? "Wszystkie adresy z tej domeny — gdy oszuści piszą z wielu adresów jednej domeny."
                       : "Niedostępne dla poczty ogólnodostępnej (np. gmail.com, wp.pl) i domeny firmy.")
            option("none", choice: choice, enabled: true, title: "Tylko ta wiadomość", detail: "Nadawca nie zostanie zablokowany.")
            Text(retentionNote).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if let problem { Text(problem).foregroundStyle(.orange).font(.callout) }
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(saving ? "Przenoszenie…" : "Przenieś do Spamu") { Task { await save(choice) } }
                    .buttonStyle(.borderedProminent).tint(.red).keyboardShortcut(.defaultAction).disabled(saving)
            }
        }
        .padding(20).frame(width: 480)
        .overlay { if saving { PendingOverlay(text: "Przenoszenie do Spamu…") } }
    }
    private var retentionNote: String {
        "Wiadomości w Spamie nie liczą się do nieprzeczytanych i są usuwane automatycznie po \(MailSpamRules.retentionDays) dniach. "
            .appending("Na serwerze pocztowym (np. w Thunderbirdzie) wiadomość pozostaje bez zmian.")
    }
    private func option(_ value: String, choice: String, enabled: Bool, title: String, detail: String) -> some View {
        Button { block = value } label: {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: choice == value ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(choice == value ? Color.accentColor : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                    Text(detail).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            .padding(8)
            .background(choice == value ? Color.accentColor.opacity(0.1) : Color.clear, in: RoundedRectangle(cornerRadius: 6))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled || saving)
        .opacity(enabled ? 1 : 0.45)
    }
    private func save(_ choice: String) async {
        saving = true
        defer { saving = false }
        problem = await store.markSpam(message, block: choice)
        if problem == nil { dismiss() }
    }
}

/// Zablokowani nadawcy skrzynki — „Odblokuj” przywraca ich wiadomości do Odebranych.
@MainActor struct SpamSendersSheet: View {
    @ObservedObject var store: MessagesStore
    let account: String
    @Environment(\.dismiss) private var dismiss
    @State private var senders: [MailSpamSender] = []
    @State private var loading = true
    @State private var working: String?
    @State private var problem: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Zablokowani nadawcy").font(.title2.bold())
            Text("\(mailboxName) — wiadomości od tych nadawców trafiają od razu do Spamu. Odblokowanie przywraca je do Odebranych.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if loading {
                ProgressView().frame(maxWidth: .infinity, minHeight: 160)
            } else if senders.isEmpty {
                Text("Brak zablokowanych nadawców. Użyj „Oznacz jako spam” przy wiadomości, aby zablokować nadawcę.")
                    .foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 120)
            } else {
                List(senders) { sender in
                    HStack(spacing: 8) {
                        Text(sender.kind == "domain" ? "Domena" : "Adres").font(.caption)
                            .foregroundStyle(sender.kind == "domain" ? Color.red : Color.secondary).frame(width: 58, alignment: .leading)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(sender.value).textSelection(.enabled).lineLimit(1)
                            Text("od \(MailDates.medium(sender.created_at))").font(.caption2).foregroundStyle(.tertiary)
                        }
                        Spacer()
                        Button(working == sender.id ? "Odblokowywanie…" : "Odblokuj") { Task { await unblock(sender) } }.disabled(working != nil)
                    }
                }.frame(minHeight: 240)
            }
            if let problem { Text(problem).foregroundStyle(.orange).font(.callout) }
            HStack {
                Spacer()
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction)
            }
        }
        .padding(20).frame(width: 520)
        .task { await load() }
    }
    private var mailboxName: String { store.info?.accounts.first { $0.id == account }?.name ?? "Skrzynka" }
    private func load() async {
        do {
            senders = try await store.spamSenders(account: account)
            problem = nil
        } catch {
            problem = store.failureText(error, "Nie udało się odczytać zablokowanych nadawców.")
        }
        loading = false
    }
    private func unblock(_ sender: MailSpamSender) async {
        working = sender.id
        defer { working = nil }
        do {
            let feedback = try await store.unblockSender(sender)
            store.workspace?.succeed(feedback)
            senders.removeAll { $0.id == sender.id }
        } catch {
            problem = store.failureText(error, "Nie udało się odblokować nadawcy.")
        }
    }
}

/// Link z wiadomości podejrzanej lub ze Spamu — najpierw prawdziwy adres i pytanie, potem przeglądarka.
enum EmailLinkGuard {
    @MainActor static func confirm(_ url: URL) -> Bool {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Otworzyć link z podejrzanej wiadomości?"
        let address = String(url.absoluteString.prefix(300))
        let host = url.host ?? address
        alert.informativeText = "Link prowadzi do: \(host)\n\n\(address)\n\nOtwórz go tylko, jeśli znasz nadawcę i ufasz tej stronie. Nie podawaj na niej haseł, danych karty ani kodów BLIK."
        alert.addButton(withTitle: "Anuluj")
        alert.addButton(withTitle: "Otwórz mimo to")
        return alert.runModal() == .alertSecondButtonReturn
    }
}
