import Foundation
import SwiftUI

// MARK: Marketing → „Poradniki” (u344) — 1:1 z CRM (`ArticlesWorkspace.tsx`): artykuły na stronę mavinci.pl/poradniki —
// kopie robocze, publikacja, okładka 1200 × 630, miasta powiązane i szkic z asystentem AI. API: `/bridge/native/v1/articles`
// (`src/lib/articles/articles.server.ts`); dostęp — edycja strony, jak Realizacje.

struct ArticleItem: Codable, Identifiable, Hashable {
    var id: String
    var slug: String
    var title: String
    var lead: String
    var body: String
    var coverUrl: String?
    var coverAlt: String
    var citySlugs: [String]
    var status: String
    var publishedAt: String?
    var updatedAt: String
    var createdByName: String?

    var published: Bool { status == "published" }
    var draft: ArticleDraft {
        ArticleDraft(title: title, slug: slug, lead: lead, body: body, coverUrl: coverUrl, coverAlt: coverAlt, citySlugs: citySlugs)
    }
}

struct ArticleCity: Codable, Hashable, Identifiable {
    var slug: String
    var name: String
    var region: String
    var id: String { slug }
}

struct ArticlesHome: Codable {
    var items: [ArticleItem]
    var cities: [ArticleCity]
    var aiEnabled: Bool
}

struct ArticleDraft: Codable, Hashable {
    var title: String
    var slug: String
    var lead: String
    var body: String
    var coverUrl: String?
    var coverAlt: String
    var citySlugs: [String]

    var json: [String: JSONValue] {
        [
            "title": .string(title), "slug": .string(slug), "lead": .string(lead), "body": .string(body),
            "coverUrl": coverUrl.map { JSONValue.string($0) } ?? .null, "coverAlt": .string(coverAlt),
            "citySlugs": .array(citySlugs.map { JSONValue.string($0) }),
        ]
    }
    var words: Int { body.split(whereSeparator: { $0.isWhitespace || $0.isNewline }).count }
}

private struct ArticleReply: Decodable { let item: ArticleItem }
private struct ArticleCoverReply: Decodable { let coverUrl: String }
private struct ArticleAssistReply: Decodable {
    struct Draft: Decodable { let title: String; let lead: String; let body: String; let coverAlt: String; let citySlugs: [String] }
    let draft: Draft
}

@MainActor final class ArticlesStore: ObservableObject {
    weak var workspace: Workspace?
    @Published private(set) var home: ArticlesHome?
    @Published private(set) var loadError: String?
    @Published var openedID: String?

    private var api: NativeAPI? { workspace?.nativeAPI() }

    func reset() {
        home = nil
        loadError = nil
        openedID = nil
    }

    private func message(_ error: Error, _ fallback: String) -> String {
        if let failure = error as? NativeFailure, !failure.message.isEmpty { return failure.message }
        return fallback
    }

    func load() async {
        guard let api else { loadError = "Brak połączenia z serwerem CRM."; return }
        do {
            home = try JSONDecoder().decode(ArticlesHome.self, from: try await api.get("/articles?op=home"))
            loadError = nil
        } catch {
            loadError = message(error, "Nie udało się pobrać poradników.")
        }
    }

    private func replace(_ item: ArticleItem) {
        guard var current = home else { return }
        current.items.removeAll { $0.id == item.id }
        current.items.insert(item, at: 0)
        home = current
    }

    /// Czynność z modalnym wskaźnikiem i komunikatem; `nil` — błąd (komunikat w obszarze roboczym).
    private func run(_ pending: String, _ op: String, _ body: [String: JSONValue], success: String?) async -> Data? {
        guard let workspace, let api else { return nil }
        guard workspace.canWrite else { workspace.error = "Zapis wymaga połączenia z serwerem CRM."; return nil }
        var payload = body
        payload["op"] = .string(op)
        do {
            let data = try await workspace.withPending(pending) { try await api.post("/articles", payload, timeout: 180) }
            if let success { workspace.succeed(success) }
            return data
        } catch {
            workspace.error = message(error, "Operacja nie powiodła się.")
            return nil
        }
    }

    func create(_ draft: ArticleDraft? = nil) async {
        let body = draft?.json ?? ["title": .string("Nowy poradnik")]
        guard let data = await run("Tworzę poradnik", "create", body, success: "Utworzono kopię roboczą poradnika"),
              let reply = try? JSONDecoder().decode(ArticleReply.self, from: data) else { return }
        replace(reply.item)
        openedID = reply.item.id
    }

    @discardableResult func save(_ item: ArticleItem, _ draft: ArticleDraft) async -> ArticleItem? {
        var body = draft.json
        body["id"] = .string(item.id)
        body["updatedAt"] = .string(item.updatedAt)
        guard let data = await run("Zapisuję poradnik", "save", body, success: "Zapisano poradnik"),
              let reply = try? JSONDecoder().decode(ArticleReply.self, from: data) else { return nil }
        replace(reply.item)
        return reply.item
    }

    func setStatus(_ id: String, publish: Bool) async {
        guard let data = await run(publish ? "Publikuję poradnik" : "Wycofuję poradnik", publish ? "publish" : "unpublish", ["id": .string(id)],
                                   success: publish ? "Poradnik jest na stronie" : "Poradnik wycofany ze strony"),
              let reply = try? JSONDecoder().decode(ArticleReply.self, from: data) else { return }
        replace(reply.item)
    }

    func delete(_ id: String) async {
        guard await run("Usuwam poradnik", "delete", ["id": .string(id)], success: "Usunięto poradnik") != nil else { return }
        home?.items.removeAll { $0.id == id }
        if openedID == id { openedID = nil }
    }

    func assist(topic: String, cities: [String]) async -> ArticleDraft? {
        let body: [String: JSONValue] = ["topic": .string(topic), "citySlugs": .array(cities.map { JSONValue.string($0) })]
        guard let data = await run("Asystent AI pisze szkic…", "assist", body, success: nil),
              let reply = try? JSONDecoder().decode(ArticleAssistReply.self, from: data) else { return nil }
        let result = reply.draft
        return ArticleDraft(title: result.title, slug: "", lead: result.lead, body: result.body, coverUrl: nil, coverAlt: result.coverAlt, citySlugs: result.citySlugs)
    }

    /// Okładka z pliku (JPEG / PNG / WebP; inne formaty — JPEG) → adres publiczny 1200 × 630 do zapisania w poradniku.
    func uploadCover(_ id: String, file: URL) async -> String? {
        guard let api, let workspace else { return nil }
        guard workspace.canWrite else { workspace.error = "Zapis wymaga połączenia z serwerem CRM."; return nil }
        do {
            return try await workspace.withPending("Przygotowuję okładkę…") {
                let (bytes, mime) = try await Task.detached(priority: .userInitiated) { try SocialStore.prepare(file) }.value
                let base = api.base.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                guard let url = URL(string: base + "/bridge/native/v1/articles?op=cover&id=\(id)") else { throw AppError.configuration }
                var request = URLRequest(url: url)
                request.httpMethod = "POST"
                request.timeoutInterval = 180
                request.setValue(mime, forHTTPHeaderField: "Content-Type")
                request.setValue("application/json", forHTTPHeaderField: "Accept")
                request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
                request.setValue("Bearer \(try await api.backend.token())", forHTTPHeaderField: "Authorization")
                let (body, response) = try await URLSession.shared.upload(for: request, from: bytes)
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                if status == 401 { throw AppError.unauthorized }
                guard (200..<300).contains(status) else {
                    let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
                    throw NativeFailure(status: status, message: object?["error"] as? String ?? "Nie udało się zapisać okładki.", fieldErrors: [:])
                }
                return try JSONDecoder().decode(ArticleCoverReply.self, from: body).coverUrl
            }
        } catch {
            workspace.error = message(error, "Nie udało się zapisać okładki.")
            return nil
        }
    }
}
