import SwiftUI
import AppKit

// MARK: Strona → „SEO i indeksowanie” (1:1 z CRM `/crm/page/seo`, `SeoIndexingPanel.tsx`): harmonogram zgłoszeń do Google
// (`WebsiteSeoScheduleView.swift`), analiza AI, lista kontrolna SEO i adresy z map strony do zgłoszenia w Google Search Console
// („Sprawdź adres URL” → „Poproś o zindeksowanie”), stan zgłoszeń i — przy połączonym Google — stan indeksu (URL Inspection API).
// API: `op=seo`, `seoRequested`, `seoInspect` (`websiteSeo.server.ts`). Strony marek (u350): mavinci.pl i domeny marek z „Moje firmy”
// (eventrulers.pl, nastrojowo-event.pl…) — wybór strony nad sekcjami (`store.seoSite`, parametr `site` w zapytaniach).

struct SeoSiteOption: Codable, Hashable, Identifiable {
    var key: String
    var name: String
    var origin: String
    var own: Bool
    var id: String { key }
}

struct SeoGoogleState: Codable, Hashable {
    var verdict: String?
    var state: String?
    var lastCrawl: String?
    var checkedAt: String?
}

struct SeoURLItem: Codable, Hashable, Identifiable {
    var url: String
    var path: String
    var group: String
    var lastmod: String?
    var status: String
    var requestedAt: String?
    var requestedByName: String?
    var google: SeoGoogleState?
    var id: String { url }
    var todo: Bool { ["new", "changed", "stale", "problem"].contains(status) }
}

struct SeoSitemapFile: Codable, Hashable, Identifiable {
    var url: String
    var label: String
    var id: String { url }
}

struct SeoGoogleSitemap: Codable, Hashable, Identifiable {
    var path: String
    var lastSubmitted: String?
    var lastDownloaded: String?
    var pending: Bool
    var errors: Int
    var warnings: Int
    var submitted: Int
    var indexed: Int?
    var id: String { path }
}

struct SeoCheckItem: Codable, Hashable, Identifiable {
    var id: String
    var level: String
    var title: String
    var detail: String
    var href: String?
}

struct SeoState: Codable {
    struct Access: Codable { var canEdit: Bool }
    struct Google: Codable { var connected: Bool; var problem: String?; var property: String?; var via: String? }
    /// Domena wybranej strony marki i lista stron (u350; starszy serwer — brak).
    var site: String?
    var sites: [SeoSiteOption]?
    var access: Access
    var google: Google
    var inspectBase: String
    var dailyLimit: Int
    var requestedToday: Int
    var urls: [SeoURLItem]
    var checks: [SeoCheckItem]
    var inspectProblem: String?
    var sitemapsConsoleUrl: String
    var sitemapFiles: [SeoSitemapFile]
    var googleSitemaps: [SeoGoogleSitemap]?
    var canSubmitSitemap: Bool
    /// Harmonogram zgłoszeń (u349); `nil` — niedostępny (`scheduleProblem`).
    var schedule: SeoIndexSchedule?
    var scheduleProblem: String?
}

extension WebsiteStore {
    func loadSeo() async -> SeoState? {
        var query = ["op": "seo"]
        if !seoSite.isEmpty { query["site"] = seoSite }
        do { return try await get(SeoState.self, query) } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać danych SEO.")
            return nil
        }
    }

    /// Operacja SEO (oznaczenie zgłoszenia, sprawdzenie w Google) z modalnym wskaźnikiem; odpowiedź — nowy stan.
    func seoAction(_ pending: String, _ body: [String: JSONValue], success: String) async -> SeoState? {
        guard let workspace, let api else { return nil }
        guard workspace.canWrite else { workspace.error = "Zapis wymaga połączenia z serwerem CRM."; return nil }
        var payload = body
        if payload["site"] == nil, !seoSite.isEmpty { payload["site"] = .string(seoSite) }
        do {
            let data = try await workspace.withPending(pending) { try await api.post("/website", payload, timeout: 180) }
            let state = try JSONDecoder().decode(SeoState.self, from: data)
            if let problem = state.inspectProblem { workspace.notice = "\(success) Część adresów: \(problem)" } else { workspace.succeed(success) }
            return state
        } catch {
            workspace.error = failureText(error, "Operacja nie powiodła się.")
            return nil
        }
    }
}

@MainActor struct WebsiteSeoView: View {
    @ObservedObject var store: WebsiteStore
    @EnvironmentObject private var state: Workspace
    @State private var seo: SeoState?
    @State private var filter = "todo"
    @State private var group = ""
    @State private var query = ""

    private static let filters: [(String, String)] = [("todo", "Pilne"), ("unknown", "Niezgłaszane"), ("requested", "Zgłoszone"), ("indexed", "W indeksie"), ("all", "Wszystkie")]
    private static let statusLabels: [String: String] = [
        "new": "Pilne — nowa lub zmieniona", "changed": "Pilne — zmieniona po zgłoszeniu", "stale": "Pilne — zmieniona po pobraniu przez Google",
        "problem": "Pilne — nie ma jej w Google",
        "unknown": "Niezgłaszana (starsza)", "requested": "Zgłoszona", "indexed": "W indeksie Google",
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let seo {
                    if let sites = seo.sites, sites.count > 1 {
                        Picker("Strona marki", selection: Binding(get: { seo.site ?? "" }, set: { key in changeSite(key, sites) })) {
                            ForEach(sites) { item in Text("\(item.name) — \(item.key)").tag(item.key) }
                        }
                        .pickerStyle(.menu).frame(maxWidth: 380)
                    }
                    if let schedule = seo.schedule {
                        WebsiteSeoScheduleSection(
                            schedule: schedule, requestedToday: seo.requestedToday,
                            own: isOwn(seo),
                            act: { pending, body, success in await act(pending, body, success) },
                            submit: { url in submit(url, seo) },
                            openConsole: { url in openInConsole(url, seo) },
                            copy: { url in copy(url); state.succeed("Skopiowano adres") })
                    } else if let problem = seo.scheduleProblem {
                        Text("Harmonogram zgłoszeń jest niedostępny: \(problem)").font(.caption).foregroundStyle(.orange)
                    }
                    WebsiteSeoAiSection(store: store, googleConnected: seo.google.connected, own: isOwn(seo))
                    checks(seo)
                    sitemaps(seo)
                    indexing(seo)
                } else {
                    ProgressView("Ładowanie…").frame(maxWidth: .infinity).padding(40)
                }
            }
            .padding(16)
        }
        .task(id: "\(String(describing: state.employee?.id))|\(store.seoSite)") { seo = await store.loadSeo() }
        // Lista na dziś w przygotowaniu (sprawdzanie w Google) — co 5 s stan; po zakończeniu pełne odświeżenie.
        .task(id: preparingDay) {
            guard !preparingDay.isEmpty else { return }
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 5_000_000_000)
                if Task.isCancelled { return }
                if let status = await store.seoPlanStatus(), status.status != "preparing" {
                    seo = await store.loadSeo()
                    return
                }
            }
        }
        .toolbar { Button { Task { seo = await store.loadSeo() } } label: { Label("Odśwież", systemImage: "arrow.clockwise") } }
    }

    /// mavinci.pl (ta aplikacja) — inne strony marek mają kolejność ogólną i rekomendacje poza CRM.
    private func isOwn(_ seo: SeoState) -> Bool {
        seo.sites?.first { $0.key == seo.site }?.own ?? true
    }

    /// Zmiana strony marki — pusty klucz dla mavinci.pl (domyślna), widok wczytuje dane wybranej domeny.
    private func changeSite(_ key: String, _ sites: [SeoSiteOption]) {
        let own = sites.first { $0.key == key }?.own ?? false
        guard (own ? "" : key) != store.seoSite else { return }
        seo = nil
        group = ""
        query = ""
        store.seoSite = own ? "" : key
    }

    private var preparingDay: String {
        guard let today = seo?.schedule?.today, today.status == "preparing" else { return "" }
        return today.day
    }

    // MARK: Lista kontrolna
    private func checks(_ seo: SeoState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("SEO — lista kontrolna").font(.title3.weight(.light))
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 10, alignment: .top)], spacing: 10) {
                ForEach(seo.checks) { item in
                    VStack(alignment: .leading, spacing: 6) {
                        Label(item.title, systemImage: item.level == "ok" ? "checkmark.circle.fill" : item.level == "warning" ? "exclamationmark.triangle.fill" : "xmark.octagon.fill")
                            .foregroundStyle(item.level == "ok" ? Color.green : item.level == "warning" ? Color.orange : Color.red)
                            .font(.callout.weight(.medium))
                        Text(item.detail).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        if let href = item.href {
                            Button("Przejdź") { state.openCRMLink(href) }.buttonStyle(.link).font(.caption)
                        }
                    }
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                    .background(RoundedRectangle(cornerRadius: 10).fill(Color.primary.opacity(0.05)))
                }
            }
        }
    }

    // MARK: Mapa strony
    private func sitemaps(_ seo: SeoState) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("Mapa strony", systemImage: "map").font(.title3.weight(.light))
                Spacer()
                if let url = URL(string: seo.sitemapsConsoleUrl) { Link("Mapy witryn w Search Console", destination: url) }
                if seo.access.canEdit && seo.canSubmitSitemap {
                    Button { Task { await act("Wysyłam mapę strony do Google", ["op": .string("seoSitemapSubmit")], "Mapa strony wysłana do Google.") } } label: {
                        Label("Wyślij mapę do Google", systemImage: "paperplane")
                    }
                }
            }
            Text("Do Google wysyłasz jeden adres — indeks map (pierwszy poniżej); pozostałe Google pobiera sam."
                 + (seo.google.connected && !seo.canSubmitSitemap ? " Aby wysyłać mapę z CRM, w ustawieniach marketingu kliknij „Odśwież dostęp” przy Google i zgódź się na zarządzanie Search Console." : ""))
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 380), spacing: 6)], spacing: 6) {
                ForEach(Array(seo.sitemapFiles.enumerated()), id: \.element.id) { index, file in
                    HStack(spacing: 6) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(file.url).lineLimit(1).truncationMode(.middle)
                            Text(file.label).font(.caption2).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        Button("Kopiuj") { copy(file.url); state.succeed("Skopiowano adres mapy") }
                        if let url = URL(string: file.url) { Link(destination: url) { Image(systemName: "arrow.up.right.square") } }
                    }
                    .controlSize(.small)
                    .padding(.horizontal, 8).padding(.vertical, 5)
                    .background(RoundedRectangle(cornerRadius: 6).fill(index == 0 ? Color.accentColor.opacity(0.12) : Color.primary.opacity(0.05)))
                }
            }
            if let google = seo.googleSitemaps {
                if google.isEmpty { Text("Google nie ma jeszcze żadnej mapy tej strony — wyślij indeks map.").font(.caption) }
                ForEach(google) { item in Text(sitemapLine(item)).font(.caption).foregroundStyle(.secondary) }
            }
        }
    }

    private func sitemapLine(_ item: SeoGoogleSitemap) -> String {
        let submitted = item.lastSubmitted.map { day($0) } ?? "—"
        let downloaded = item.lastDownloaded.map { day($0) } ?? (item.pending ? "w kolejce" : "—")
        var parts = ["wysłana \(submitted)", "pobrana przez Google \(downloaded)"]
        parts.append("adresów \(item.submitted)")
        if let indexed = item.indexed { parts.append("w indeksie \(indexed)") }
        if item.errors > 0 { parts.append("błędy: \(item.errors)") }
        if item.warnings > 0 { parts.append("ostrzeżenia: \(item.warnings)") }
        return item.path + " — " + parts.joined(separator: ", ")
    }

    // MARK: Indeksowanie
    private func indexing(_ seo: SeoState) -> some View {
        let needle = query.trimmingCharacters(in: .whitespaces).lowercased()
        let visible = seo.urls.filter { item in
            (filter == "all" || (filter == "todo" ? item.todo : item.status == filter))
                && (group.isEmpty || item.group == group)
                && (needle.isEmpty || item.path.lowercased().contains(needle))
        }
        let groups = seo.urls.reduce(into: [String]()) { list, item in if !list.contains(item.group) { list.append(item.group) } }
        let limitReached = seo.requestedToday >= seo.dailyLimit
        return VStack(alignment: .leading, spacing: 8) {
            Text("Indeksowanie w Google").font(.title3.weight(.light))
            Text("Adresy z map strony. „Pilne” — strony nowe lub zmienione w ostatnich 30 dniach, zmienione po zgłoszeniu i takie, których Google nie indeksuje (najświeższe na górze). „Zgłoś w Google” otwiera „Sprawdź adres URL” w Search Console, kopiuje adres i oznacza go jako zgłoszony — w Search Console kliknij tylko „Poproś o zindeksowanie”. Google przyjmuje ok. \(seo.dailyLimit) zgłoszeń dziennie. Starsze, niezgłaszane strony Google zwykle zna z mapy strony — zgłaszaj je, gdy zostanie limit.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Text("Dziś oznaczono jako zgłoszone: \(seo.requestedToday) / ok. \(seo.dailyLimit)\(limitReached ? " — resztę zgłoś jutro" : "")")
                .font(.caption).padding(.horizontal, 8).padding(.vertical, 4)
                .background(RoundedRectangle(cornerRadius: 6).fill((limitReached ? Color.orange : Color.primary).opacity(0.1)))
            HStack {
                Picker("Filtr", selection: $filter) {
                    ForEach(Self.filters, id: \.0) { option in
                        Text("\(option.1) (\(count(seo, option.0)))").tag(option.0)
                    }
                }
                .pickerStyle(.segmented).labelsHidden().fixedSize()
                Picker("Sekcja", selection: $group) {
                    Text("Wszystkie sekcje").tag("")
                    ForEach(groups, id: \.self) { Text($0).tag($0) }
                }
                .labelsHidden().frame(width: 190)
                TextField("Szukaj adresu", text: $query).textFieldStyle(.roundedBorder).frame(width: 200)
                Spacer()
                if seo.access.canEdit && seo.google.connected && !visible.isEmpty {
                    Button(visible.count > 40 ? "Sprawdź widoczne w Google (40 pierwszych)" : "Sprawdź widoczne w Google") {
                        Task { await act("Sprawdzam adresy w Google", ["op": .string("seoInspect"), "urls": .array(visible.prefix(40).map { JSONValue.string($0.url) })], "Sprawdzono w Google.") }
                    }
                }
            }
            if visible.isEmpty {
                Text(filter == "todo" ? "Brak pilnych adresów — nowe i zmienione strony są zgłoszone." : "Brak adresów.")
                    .foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(24)
            }
            LazyVStack(spacing: 0) {
                ForEach(visible) { item in row(item, seo).padding(.vertical, 6); Divider() }
            }
        }
    }

    private func row(_ item: SeoURLItem, _ seo: SeoState) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                if let url = URL(string: item.url) { Link(item.path, destination: url).lineLimit(1) } else { Text(item.path) }
                Text(details(item)).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Self.statusLabels[item.status] ?? item.status).font(.caption2.weight(.semibold))
                .padding(.horizontal, 7).padding(.vertical, 3)
                .background(Capsule().fill(color(item.status).opacity(0.18)))
                .foregroundStyle(color(item.status))
            Button { copy(item.url); state.succeed("Skopiowano adres") } label: { Image(systemName: "doc.on.doc") }.help("Kopiuj adres")
            if item.status == "requested" || item.status == "indexed" {
                Button("Search Console") { openInConsole(item.url, seo) }
            } else {
                Button { submit(item.url, seo) } label: { Label("Zgłoś w Google", systemImage: "paperplane") }
                    .buttonStyle(.borderedProminent)
                    .help("Otwiera „Sprawdź adres URL” w Search Console, kopiuje adres i oznacza go jako zgłoszony")
            }
            if seo.access.canEdit && seo.google.connected {
                Button("Sprawdź w Google") {
                    Task { await act("Sprawdzam w Google", ["op": .string("seoInspect"), "urls": .array([.string(item.url)])], "Sprawdzono w Google.") }
                }
            }
            if seo.access.canEdit && item.status == "requested" {
                Button("Cofnij zgłoszenie") {
                    Task { await act("Cofam oznaczenie", ["op": .string("seoRequested"), "urls": .array([.string(item.url)]), "requested": .bool(false)], "Cofnięto oznaczenie zgłoszenia.") }
                }
            }
        }
        .controlSize(.small)
    }

    private func act(_ pending: String, _ body: [String: JSONValue], _ success: String) async {
        if let next = await store.seoAction(pending, body, success: success) { seo = next }
    }

    private func count(_ seo: SeoState, _ id: String) -> Int {
        switch id {
        case "todo": return seo.urls.filter(\.todo).count
        case "all": return seo.urls.count
        default: return seo.urls.filter { $0.status == id }.count
        }
    }

    private func details(_ item: SeoURLItem) -> String {
        var parts = [item.group]
        if let lastmod = item.lastmod { parts.append("zmiana \(day(lastmod))") }
        if let requested = item.requestedAt { parts.append("zgłoszona \(day(requested))" + (item.requestedByName.map { " (\($0))" } ?? "")) }
        if let google = item.google?.state { parts.append("Google: \(google)") }
        return parts.joined(separator: " · ")
    }

    private func day(_ iso: String) -> String {
        let value = String(iso.prefix(10)).split(separator: "-")
        return value.count == 3 ? "\(value[2]).\(value[1]).\(value[0])" : iso
    }

    private func color(_ status: String) -> Color {
        switch status {
        case "indexed": return .green
        case "requested": return .blue
        case "problem": return .red
        case "unknown": return .gray
        default: return .orange
        }
    }

    private func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    private func openInConsole(_ address: String, _ seo: SeoState) {
        copy(address)
        let encoded = address.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? address
        if let url = URL(string: "\(seo.inspectBase)\(encoded)") { NSWorkspace.shared.open(url) }
    }

    /// „Zgłoś w Google”: „Sprawdź adres URL” w Search Console, adres w schowku i oznaczenie jako zgłoszony — w Search Console
    /// zostaje jedno kliknięcie „Poproś o zindeksowanie” (Google nie pozwala zgłaszać zwykłych stron z zewnętrznych aplikacji).
    private func submit(_ address: String, _ seo: SeoState) {
        openInConsole(address, seo)
        guard seo.access.canEdit else { state.notice = "Adres skopiowany — w Search Console kliknij „Poproś o zindeksowanie”."; return }
        Task {
            await act("Zapisuję zgłoszenie", ["op": .string("seoRequested"), "urls": .array([.string(address)]), "requested": .bool(true)],
                      "Otwarto Search Console — kliknij tam „Poproś o zindeksowanie”. Adres oznaczony jako zgłoszony.")
        }
    }
}
