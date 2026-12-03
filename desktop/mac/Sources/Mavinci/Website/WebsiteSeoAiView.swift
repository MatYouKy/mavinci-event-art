import SwiftUI
import AppKit

// MARK: SEO i indeksowanie → „Analiza AI” (1:1 z CRM `SeoAiPanel.tsx`): raport z danych Google Search Console (28 dni), treści
// stron i wyszukiwania konkurencji — priorytety, strony z za małą treścią, tytuły i opisy, pomysły na treści, konkurencja.
// API: `op=seoAi[&id]`, `op=seoAiRun` (`websiteSeoAi.server.ts`).

struct SeoAiReport: Codable, Hashable {
    struct Priority: Codable, Hashable { var title: String; var why: String; var action: String; var pages: [String]; var impact: String }
    struct Thin: Codable, Hashable { var page: String; var problem: String; var add: String }
    struct TitleFix: Codable, Hashable { var page: String; var title: String; var description: String; var reason: String }
    struct Idea: Codable, Hashable { var topic: String; var type: String; var queries: [String]; var why: String }
    struct Competitor: Codable, Hashable { var query: String; var competitor: String; var url: String; var strengths: String; var action: String }
    var summary: String
    var priorities: [Priority]
    var thinContent: [Thin]
    var titleFixes: [TitleFix]
    var contentIdeas: [Idea]
    var competitors: [Competitor]
}

struct SeoAiTotals: Codable, Hashable { var clicks: Int; var impressions: Int }
struct SeoAiData: Codable, Hashable {
    struct Sitemap: Codable, Hashable { var urls: Int; var withoutImpressions: Int }
    var totals: SeoAiTotals?
    var previousTotals: SeoAiTotals?
    var sitemap: Sitemap?
    var competitorProblem: String?
}

struct SeoAiState: Codable {
    struct Item: Codable, Hashable, Identifiable { var id: String; var createdAt: String; var status: String; var createdByName: String? }
    struct Current: Codable {
        var status: String; var error: String?
        var id: String; var createdAt: String; var createdByName: String?; var periodStart: String; var periodEnd: String
        var model: String; var data: SeoAiData; var report: SeoAiReport
    }
    var canRun: Bool
    var runProblem: String?
    var reports: [Item]
    var current: Current?
}

extension WebsiteStore {
    func loadSeoAi(_ id: String? = nil) async -> SeoAiState? {
        var query = ["op": "seoAi"]
        if let id { query["id"] = id }
        if !seoSite.isEmpty { query["site"] = seoSite }
        do { return try await get(SeoAiState.self, query) } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać analiz AI.")
            return nil
        }
    }

    /// Start analizy — serwer liczy w tle (2–5 minut); widok odpytuje `loadSeoAi`, aż analiza będzie gotowa.
    func runSeoAi() async -> SeoAiState? {
        guard let workspace, let api else { return nil }
        guard workspace.canWrite else { workspace.error = "Zapis wymaga połączenia z serwerem CRM."; return nil }
        var body: [String: JSONValue] = ["op": .string("seoAiRun")]
        if !seoSite.isEmpty { body["site"] = .string(seoSite) }
        do {
            let data = try await workspace.withPending("Uruchamiam analizę AI") {
                try await api.post("/website", body, timeout: 120)
            }
            workspace.notice = "Analiza ruszyła — potrwa 2–5 minut, wynik pojawi się w zakładce."
            return try JSONDecoder().decode(SeoAiState.self, from: data)
        } catch {
            workspace.error = failureText(error, "Analiza nie powiodła się.")
            return nil
        }
    }
}

@MainActor struct WebsiteSeoAiSection: View {
    @ObservedObject var store: WebsiteStore
    let googleConnected: Bool
    /// mavinci.pl — przyciski „Poradniki” i „Realizacje” przy pomysłach (moduły CRM tylko tej strony).
    var own = true
    @EnvironmentObject private var state: Workspace
    @State private var ai: SeoAiState?
    @State private var selected = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Analiza AI", systemImage: "sparkles").font(.title3.weight(.light))
                Spacer()
                if let ai, ai.reports.count > 1 {
                    Picker("Analiza", selection: Binding(get: { ai.current?.id ?? "" }, set: { id in Task { if let next = await store.loadSeoAi(id) { self.ai = next } } })) {
                        ForEach(ai.reports) { item in Text(reportLabel(item)).tag(item.id) }
                    }
                    .labelsHidden().frame(width: 240)
                }
                Button { Task { if let next = await store.runSeoAi() { ai = next } } } label: { Label("Analizuj z AI", systemImage: "sparkles") }
                    .buttonStyle(.borderedProminent)
                    .disabled(!(ai?.canRun ?? false) || !googleConnected || ai?.current?.status == "running")
            }
            Text(intro).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if let current = ai?.current, current.status == "running" {
                Label("Analiza w toku (rozpoczęta \(when(current.createdAt))) — zwykle 2–5 minut. Możesz w tym czasie korzystać z aplikacji.", systemImage: "hourglass")
                    .font(.callout).foregroundStyle(Color.accentColor)
            } else if let current = ai?.current, current.status == "failed" {
                Text(current.error ?? "Analiza nie powiodła się.").font(.callout).foregroundStyle(.red)
            } else if let current = ai?.current {
                report(current)
            } else if ai != nil {
                Text("Brak analiz — kliknij „Analizuj z AI”.").font(.callout).foregroundStyle(.secondary)
            }
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color.primary.opacity(0.05)))
        .task(id: "\(String(describing: state.employee?.id))|\(store.seoSite)") { ai = await store.loadSeoAi() }
        // Analiza w toku — odświeżanie co 6 s, aż będzie gotowa albo nieudana.
        .task(id: ai?.current?.status == "running" ? ai?.current?.id : nil) {
            guard let id = ai?.current?.id, ai?.current?.status == "running" else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(6))
                guard !Task.isCancelled, let next = await store.loadSeoAi(id) else { continue }
                ai = next
                if next.current?.status == "ready" { state.succeed("Analiza AI gotowa"); return }
                if next.current?.status == "failed" { state.error = next.current?.error ?? "Analiza AI nie powiodła się."; return }
            }
        }
    }

    private func reportLabel(_ item: SeoAiState.Item) -> String {
        let who = item.createdByName.map { " — \($0)" } ?? ""
        let status = item.status == "failed" ? " (nieudana)" : item.status == "running" ? " (w toku)" : ""
        return when(item.createdAt) + who + status
    }

    private var intro: String {
        var parts = ["AI analizuje dane z Google Search Console z ostatnich 28 dni (frazy, strony, pozycje, kliknięcia — wobec poprzednich 28 dni), treść naszych stron (długość, nagłówki, tytuły) i stronę konkurencji widoczną w wyszukiwaniu dla fraz, na których jesteśmy blisko pierwszej strony. Konkurencja to obraz z wyszukiwania w sieci, nie dokładne pozycje Google."]
        if !googleConnected { parts.append("Analiza wymaga połączenia z Google Search Console.") }
        else if let problem = ai?.runProblem { parts.append(problem) }
        return parts.joined(separator: " ")
    }

    @ViewBuilder private func report(_ current: SeoAiState.Current) -> some View {
        let report = current.report
        VStack(alignment: .leading, spacing: 12) {
            Text(stats(current)).font(.caption).foregroundStyle(.secondary)
            Text(report.summary).fixedSize(horizontal: false, vertical: true)
            if !report.priorities.isEmpty {
                block("Priorytety") {
                    ForEach(Array(report.priorities.enumerated()), id: \.offset) { index, item in
                        card {
                            HStack { Text("\(index + 1). \(item.title)").font(.callout.weight(.medium)); Text("wpływ: \(item.impact)").font(.caption2).foregroundStyle(impactColor(item.impact)) }
                            Text(item.why).font(.caption).foregroundStyle(.secondary)
                            Text("Co zrobić: \(item.action)").font(.caption)
                            if !item.pages.isEmpty { Text(item.pages.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary) }
                        }
                    }
                }
            }
            if !report.thinContent.isEmpty {
                block("Strony z za małą treścią") {
                    ForEach(Array(report.thinContent.enumerated()), id: \.offset) { _, item in
                        card {
                            Text(item.page).font(.callout.weight(.medium))
                            Text(item.problem).font(.caption).foregroundStyle(.secondary)
                            Text("Dopisz: \(item.add)").font(.caption)
                        }
                    }
                }
            }
            if !report.titleFixes.isEmpty {
                block("Tytuły i opisy w Google") {
                    ForEach(Array(report.titleFixes.enumerated()), id: \.offset) { _, item in
                        card {
                            Text(item.page).font(.callout.weight(.medium))
                            HStack(alignment: .top) { Text("Tytuł (\(item.title.count)): \(item.title)").font(.caption); Spacer(); Button("Kopiuj") { copy(item.title) }.controlSize(.small) }
                            HStack(alignment: .top) { Text("Opis (\(item.description.count)): \(item.description)").font(.caption); Spacer(); Button("Kopiuj") { copy(item.description) }.controlSize(.small) }
                            Text(item.reason).font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    Text("Wklej w trybie edycji strony (Metadane strony); stronę główną zmienisz w Marketing → Social media → Wygląd marki.").font(.caption2).foregroundStyle(.secondary)
                }
            }
            if !report.contentIdeas.isEmpty {
                block("Pomysły na treści") {
                    ForEach(Array(report.contentIdeas.enumerated()), id: \.offset) { _, item in
                        card {
                            HStack {
                                Text(item.topic).font(.callout.weight(.medium))
                                Text(item.type).font(.caption2).padding(.horizontal, 6).padding(.vertical, 2).background(Capsule().fill(Color.primary.opacity(0.08)))
                                if own && item.type == "poradnik" { Button("Poradniki") { state.openCRMLink("/crm/marketing/poradniki") }.buttonStyle(.link).font(.caption) }
                                if own && item.type == "realizacja" { Button("Realizacje") { state.openCRMLink("/crm/marketing/portfolio") }.buttonStyle(.link).font(.caption) }
                            }
                            Text(item.why).font(.caption).foregroundStyle(.secondary)
                            if !item.queries.isEmpty { Text("Frazy: \(item.queries.joined(separator: ", "))").font(.caption2).foregroundStyle(.secondary) }
                        }
                    }
                }
            }
            block("Konkurencja w wyszukiwaniu") {
                if report.competitors.isEmpty {
                    Text(current.data.competitorProblem.map { "Wyszukiwanie konkurencji nie powiodło się: \($0)" } ?? "Brak wniosków z konkurencji w tej analizie.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                ForEach(Array(report.competitors.enumerated()), id: \.offset) { _, item in
                    card {
                        HStack {
                            Text("„\(item.query)”").font(.caption).foregroundStyle(.secondary)
                            if let url = URL(string: item.url) { Link(item.competitor, destination: url).font(.callout) } else { Text(item.competitor) }
                        }
                        Text(item.strengths).font(.caption).foregroundStyle(.secondary)
                        Text("U nas: \(item.action)").font(.caption)
                    }
                }
            }
        }
    }

    private func block<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title.uppercased()).font(.caption.weight(.semibold)).foregroundStyle(Color.accentColor)
            content()
        }
    }

    private func card<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) { content() }
            .padding(8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.05)))
    }

    private func stats(_ current: SeoAiState.Current) -> String {
        var parts = ["Okres \(current.periodStart) – \(current.periodEnd)"]
        if let totals = current.data.totals {
            parts.append("kliknięcia \(totals.clicks) (\(change(totals.clicks, current.data.previousTotals?.clicks)))")
            parts.append("wyświetlenia \(totals.impressions) (\(change(totals.impressions, current.data.previousTotals?.impressions)))")
        }
        if let sitemap = current.data.sitemap { parts.append("adresy bez wyświetleń: \(sitemap.withoutImpressions) z \(sitemap.urls)") }
        parts.append(when(current.createdAt) + (current.createdByName.map { " · \($0)" } ?? ""))
        return parts.joined(separator: " · ")
    }

    private func change(_ now: Int, _ before: Int?) -> String {
        guard let before, before > 0 else { return "—" }
        let percent = Int((Double(now - before) / Double(before) * 100).rounded())
        return (percent >= 0 ? "+" : "") + "\(percent)%"
    }

    private func when(_ iso: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
        guard let date else { return iso }
        return date.formatted(date: .numeric, time: .shortened)
    }

    private func impactColor(_ impact: String) -> Color {
        switch impact {
        case "wysoki": return .red
        case "średni": return .orange
        default: return .secondary
        }
    }

    private func copy(_ value: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(value, forType: .string)
        state.succeed("Skopiowano")
    }
}
