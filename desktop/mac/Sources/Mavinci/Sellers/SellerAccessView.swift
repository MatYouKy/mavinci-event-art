import SwiftUI

import AppKit

// MARK: „Dostęp do portalu” sprzedawcy (u522) — jak `SellerPortalAccessPanel` w CRM: co się dzieje z kontem i linkiem (diagnoza
// ze wspólnego `src/lib/seller/portalAccess.ts`, liczona na serwerze), nowy link e-mailem albo do skopiowania, unieważnienie
// linku, konto, linki do ustawienia hasła i dziennik zdarzeń („otworzył link”, „nieudane logowanie”…). Dane:
// `/bridge/native/v1/sellers?op=access`; akcje — `/bridge/seller/invite`, tą samą trasą co CRM (`SellersStore`).

@MainActor struct SellerAccessSheet: View {
    @ObservedObject var store: SellersStore
    let seller: SellerCockpitState.Seller
    /// Po zmianie (nowy link, unieważnienie) — odświeżenie karty sprzedawcy.
    let onChanged: () -> Void
    /// „Ustawienia dostępu” — arkusz ustawień sprzedawcy (sekcja dostępu), otwierany po zamknięciu tego okna.
    let onOpenSettings: () -> Void
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var access: SellerAccessState?
    @State private var error: String?
    @State private var loading = false
    @State private var confirmRevoke = false
    /// Ostatnio skopiowany link (widoczny w oknie, gdyby schowek zawiódł).
    @State private var copiedLink: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Dostęp do portalu").font(.title3.weight(.light))
                    Text(seller.name).foregroundStyle(.secondary)
                }
                Spacer()
                Button { Task { await load() } } label: { Label("Odśwież", systemImage: "arrow.clockwise") }.disabled(loading)
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .padding(20)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let access {
                        diagnosis(access)
                        facts(access)
                        links(access)
                        events(access)
                    } else if let error {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(error).foregroundStyle(.red)
                            Button("Spróbuj ponownie") { Task { await load() } }
                        }
                    } else {
                        ProgressView("Wczytywanie dostępu do portalu…").frame(maxWidth: .infinity, minHeight: 160)
                    }
                }
                .padding(20)
            }
        }
        .frame(width: 860, height: 660)
        .task { await load() }
        .confirmationDialog("Unieważnić link?", isPresented: $confirmRevoke) {
            Button("Unieważnij", role: .destructive) { Task { await revoke() } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("Sprzedawca nie ustawi hasła żadnym wysłanym linkiem. Jeśli ma już hasło, nadal się zaloguje.")
        }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do { access = try await store.access(seller.id); error = nil }
        catch { self.error = store.failureText(error, "Nie udało się wczytać dostępu do portalu.") }
    }

    // MARK: Co się dzieje i co zrobić

    private func diagnosis(_ access: SellerAccessState) -> some View {
        let diagnosis = access.diagnosis
        let canRenew = access.canSend && (diagnosis.action == "invite" || diagnosis.action == "renew" || diagnosis.code == "active" || diagnosis.code == "password_set")
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 10) {
                chip(diagnosis.label, tone: diagnosis.tone)
                VStack(alignment: .leading, spacing: 4) {
                    Text(diagnosis.title).font(.headline).textSelection(.enabled)
                    if !diagnosis.detail.isEmpty {
                        Text(diagnosis.detail).font(.callout).foregroundStyle(.secondary).textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            HStack(spacing: 8) {
                if canRenew {
                    Button { Task { await send() } } label: {
                        Label(diagnosis.action == "invite" ? "Wyślij zaproszenie e-mailem" : "Wyślij nowy link e-mailem", systemImage: "envelope")
                    }
                    .buttonStyle(.borderedProminent).disabled(!state.canWrite)
                    Button { Task { await copyLink() } } label: { Label("Skopiuj nowy link", systemImage: "link") }
                        .help("Link do wysłania własną wiadomością (SMS, poczta) — bez e-maila z CRM.")
                        .disabled(!state.canWrite)
                }
                if diagnosis.action == "settings" {
                    Button { dismiss(); onOpenSettings() } label: { Label(diagnosis.actionLabel ?? "Ustawienia dostępu", systemImage: "gearshape") }
                }
                if access.hasActiveLink {
                    Button(role: .destructive) { confirmRevoke = true } label: { Label("Unieważnij link", systemImage: "nosign") }
                        .disabled(!state.canWrite)
                }
            }
            .controlSize(.small)
            if let copiedLink {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Link skopiowany do schowka — wklej go we własną wiadomość. Ważny 14 dni; poprzedni przestał działać.")
                        .font(.caption).foregroundStyle(.secondary)
                    Text(copiedLink).font(.caption.monospaced()).textSelection(.enabled).lineLimit(3)
                        .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 6))
                }
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.card, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: Konto

    private func facts(_ access: SellerAccessState) -> some View {
        let account = access.account
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 240), spacing: 12, alignment: .topLeading)], alignment: .leading, spacing: 10) {
            fact("Login (adres konta)", account?.email ?? "Brak konta")
            fact("E-mail w kontakcie", access.contactEmail ?? "—", warn: account.map { !$0.emailMatches } ?? false)
            fact("Hasło", account.map { $0.hasPassword ? "Ustawione" : "Nieustawione" } ?? "—", warn: account.map { !$0.hasPassword } ?? false)
            fact("Konto utworzone", account?.createdAt ?? "—")
            fact("Ostatnie logowanie", account?.lastSignInAt ?? "—")
            fact("Nieudane logowania od ostatniego wejścia", "\(access.failedLogins)", warn: access.failedLogins > 0)
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.card, in: RoundedRectangle(cornerRadius: 14))
    }

    private func fact(_ label: String, _ value: String, warn: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.callout).foregroundStyle(warn ? Color.orange : Color.primary).textSelection(.enabled).lineLimit(1).truncationMode(.middle)
        }
    }

    // MARK: Linki

    private func links(_ access: SellerAccessState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Linki do ustawienia hasła").font(.headline)
            if access.links.isEmpty {
                Text("Nie wysłano jeszcze żadnego linku z CRM.").font(.callout).foregroundStyle(.secondary)
            } else {
                Table(access.links) {
                    TableColumn("Utworzony") { link in
                        VStack(alignment: .leading, spacing: 1) {
                            Text(link.createdAt)
                            if let by = link.createdBy { Text(by).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                    TableColumn("Sposób") { link in
                        VStack(alignment: .leading, spacing: 1) {
                            Text(link.delivery ?? "—")
                            Text(link.kind).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    TableColumn("Ważny do") { link in Text(link.expiresAt) }
                    TableColumn("Stan") { link in chip(link.state, tone: link.stateTone) }
                    TableColumn("Otwarcia") { link in Text(link.opens) }
                    TableColumn("Zapis hasła") { link in Text(link.password) }
                }
                .frame(height: min(CGFloat(access.links.count) * 40 + 30, 250))
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.card, in: RoundedRectangle(cornerRadius: 14))
    }

    // MARK: Dziennik

    private func events(_ access: SellerAccessState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Co robił sprzedawca").font(.headline)
            if access.events.isEmpty {
                Label("Brak zdarzeń — dziennik działa od wdrożenia tej wersji CRM.", systemImage: "key").font(.callout).foregroundStyle(.secondary)
            }
            ForEach(access.events) { event in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Circle().fill(SellerTone.color(event.tone, accent: theme.accent)).frame(width: 7, height: 7)
                    (Text(event.title) + Text(event.detail.map { " · " + $0 } ?? "").foregroundColor(.secondary))
                        .font(.callout).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 8)
                    Text(event.at).font(.caption).foregroundStyle(.secondary)
                }
            }
            Text("„Otworzył link” — strona z linku wczytana w przeglądarce. Nowy link zastępuje poprzedni.")
                .font(.caption).foregroundStyle(.tertiary)
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.card, in: RoundedRectangle(cornerRadius: 14))
    }

    private func chip(_ text: String, tone: String) -> some View {
        Text(text).font(.caption2).padding(.horizontal, 7).padding(.vertical, 2)
            .background(SellerTone.color(tone, accent: theme.accent).opacity(0.13), in: Capsule())
            .foregroundStyle(SellerTone.color(tone, accent: theme.accent))
    }

    // MARK: Akcje

    private func send() async {
        if await store.resendInvite(seller.id) {
            copiedLink = nil
            await load()
            onChanged()
        }
    }

    private func copyLink() async {
        guard let result = await store.inviteLink(seller.id) else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(result.url, forType: .string)
        copiedLink = result.url
        state.succeed("Skopiowano link do logowania (\(result.email)).")
        await load()
        onChanged()
    }

    private func revoke() async {
        if await store.revokeLinks(seller.id) {
            copiedLink = nil
            await load()
            onChanged()
        }
    }
}
