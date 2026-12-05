import Foundation
import Security

// MARK: Sesja zegarka — odczyt danych CRM (eventy, spotkania) jak widżety Mavinci (u365)
//
// Aplikacja na iPhonie tworzy zegarkowi osobną sesję tego samego konta (`/bridge/native/v1/device-session` — jak dla
// rozszerzenia Plików) i wysyła ją razem z kluczem wpisu głosem (WatchConnectivity). Zegarek odświeża ją sam (Supabase Auth,
// jak `FinderShared.refresh` na Macu i iPhonie) i pobiera dane z `/bridge/native/v1/widgets` — uprawnienia jak w CRM (RLS
// według konta). Sesja leży w pęku kluczy zegarka razem z identyfikatorem połączenia (`linkId` — identyfikator klucza):
// ten sam kontekst dostarczony ponownie (przy każdym uruchomieniu) nie nadpisuje odświeżonej sesji, bo jej pierwszy token
// odświeżania jest już zużyty. Nowe połączenie albo odłączenie — poprzednia sesja wylogowana (best effort).

enum WatchKeychain {
    private static let service = "pl.mavinci.watch"

    private static func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    static func read(_ account: String) -> Data? {
        var request = query(account)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess else { return nil }
        return item as? Data
    }

    static func write(_ account: String, _ data: Data) {
        SecItemDelete(query(account) as CFDictionary)
        var item = query(account)
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func delete(_ account: String) {
        SecItemDelete(query(account) as CFDictionary)
    }
}

enum WatchAPIError: Error {
    /// Brak sesji albo unieważniona — zegarek prosi iPhone'a o nowe połączenie.
    case signedOut
    case offline
    case server
}

extension Notification.Name {
    /// Nowa sesja (nowe połączenie z iPhone'em) — listy wczytują się od nowa.
    static let mavinciWatchSessionChanged = Notification.Name("MavinciWatchSessionChanged")
}

actor WatchSession {
    static let shared = WatchSession()

    private static let account = "session"
    private static let userAgent = "MavinciWatch/1.0"

    private struct Stored: Codable {
        var linkId: String
        /// JSON sesji Supabase (z dopisanym `issuedAt`).
        var session: Data
        /// Supabase Auth i klucz publiczny (odświeżanie), serwer CRM (dane).
        var url: String
        var publicKey: String
        var crm: String
    }

    private struct Fields: Decodable {
        let access_token: String
        let refresh_token: String
        let expires_in: Double?
        let expires_at: Double?
        let issuedAt: Double?
        let user: User
        struct User: Decodable { let id: String }
        var expiry: Double { expires_at ?? ((issuedAt ?? 0) + (expires_in ?? 3600)) }
    }

    private struct Connection: Decodable {
        let url: String
        let publicKey: String
        let crm: String
    }

    private var stored: Stored?
    private var refreshing: Task<String, Error>?

    init() {
        stored = WatchKeychain.read(Self.account).flatMap { try? JSONDecoder().decode(Stored.self, from: $0) }
    }

    /// Jest sesja (zegarek połączony z wersją aplikacji, która ją wysyła).
    var available: Bool { stored != nil }

    /// Konto zapisanej sesji (kopie list tylko dla tego samego konta).
    var owner: String? { stored.flatMap { Self.fields($0.session)?.user.id } }

    /// Sesja z kontekstu iPhone'a. Ten sam `linkId` — bez zmian (sesja mogła już zostać odświeżona).
    func adopt(linkId: String, session: String, connection: String) async {
        guard !linkId.isEmpty, let sessionData = session.data(using: .utf8), Self.fields(sessionData) != nil,
              let connectionData = connection.data(using: .utf8),
              let parsed = try? JSONDecoder().decode(Connection.self, from: connectionData) else { return }
        if let current = stored, current.linkId == linkId { return }
        let previous = stored
        stored = Stored(linkId: linkId, session: Self.stamped(sessionData), url: parsed.url, publicKey: parsed.publicKey, crm: parsed.crm)
        save()
        await announce()
        if let previous { await logout(previous) }
    }

    /// Odłączenie zegarka na iPhonie — sesja wylogowana i usunięta.
    func signOut() async {
        guard let previous = stored else { return }
        stored = nil
        save()
        await announce()
        await logout(previous)
    }

    /// GET z serwera CRM (`/bridge/native/v1/…`) z tokenem sesji; 401 — jedno odświeżenie i ponowna próba.
    func get<Reply: Decodable & Sendable>(_ path: String, as type: Reply.Type) async throws -> Reply {
        var token = try await accessToken(force: false)
        for attempt in 0..<2 {
            guard let current = stored, let url = URL(string: Self.trimmed(current.crm) + path) else { throw WatchAPIError.signedOut }
            var request = URLRequest(url: url, timeoutInterval: 25)
            request.setValue("application/json", forHTTPHeaderField: "Accept")
            request.setValue("phone", forHTTPHeaderField: "X-Mavinci-Client")
            request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            let data: Data
            let response: URLResponse
            do { (data, response) = try await URLSession.shared.data(for: request) } catch { throw WatchAPIError.offline }
            guard let http = response as? HTTPURLResponse else { throw WatchAPIError.server }
            if http.statusCode == 401 {
                if attempt == 0 {
                    token = try await accessToken(force: true)
                    continue
                }
                await invalidate()
                throw WatchAPIError.signedOut
            }
            guard (200..<300).contains(http.statusCode), let reply = try? JSONDecoder().decode(Reply.self, from: data) else {
                throw WatchAPIError.server
            }
            return reply
        }
        throw WatchAPIError.server
    }

    // MARK: Token

    private func accessToken(force: Bool) async throws -> String {
        guard let current = stored, let fields = Self.fields(current.session) else { throw WatchAPIError.signedOut }
        if !force, fields.expiry > Date().timeIntervalSince1970 + 90 { return fields.access_token }
        if let refreshing { return try await refreshing.value }
        let task = Task { try await self.refresh(current) }
        refreshing = task
        defer { refreshing = nil }
        return try await task.value
    }

    private func refresh(_ current: Stored) async throws -> String {
        guard let fields = Self.fields(current.session) else { throw WatchAPIError.signedOut }
        let data: Data
        do {
            data = try await Self.renew(current, refreshToken: fields.refresh_token)
        } catch WatchAPIError.signedOut {
            if stored?.linkId == current.linkId { await invalidate() }
            throw WatchAPIError.signedOut
        }
        let renewed = Self.stamped(data)
        guard let next = Self.fields(renewed), next.user.id == fields.user.id else { throw WatchAPIError.server }
        // Połączenie mogło się w tym czasie zmienić — odświeżona sesja tylko dla tego samego połączenia.
        if stored?.linkId == current.linkId {
            stored?.session = renewed
            save()
        }
        return next.access_token
    }

    /// Sesja unieważniona (np. wylogowanie na innym urządzeniu) — usunięta, iPhone poproszony o nowe połączenie.
    private func invalidate() async {
        let linkId = stored?.linkId ?? ""
        stored = nil
        save()
        await announce()
        await MainActor.run { WatchLink.shared.requestKey(rejected: linkId) }
    }

    private func logout(_ previous: Stored) async {
        guard let fields = Self.fields(previous.session) else { return }
        var token = fields.access_token
        if fields.expiry <= Date().timeIntervalSince1970 + 30 {
            guard let data = try? await Self.renew(previous, refreshToken: fields.refresh_token),
                  let renewed = Self.fields(Self.stamped(data)) else { return }
            token = renewed.access_token
        }
        guard let url = URL(string: Self.trimmed(previous.url) + "/auth/v1/logout?scope=local") else { return }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue(previous.publicKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        _ = try? await URLSession.shared.data(for: request)
    }

    private func save() {
        if let stored, let data = try? JSONEncoder().encode(stored) {
            WatchKeychain.write(Self.account, data)
        } else {
            WatchKeychain.delete(Self.account)
        }
    }

    private func announce() async {
        await MainActor.run { NotificationCenter.default.post(name: .mavinciWatchSessionChanged, object: nil) }
    }

    // MARK: Pomocnicze

    private static func trimmed(_ value: String) -> String {
        var text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        while text.hasSuffix("/") { text.removeLast() }
        return text
    }

    private static func fields(_ data: Data) -> Fields? {
        try? JSONDecoder().decode(Fields.self, from: data)
    }

    /// JSON sesji z czasem wydania (gdy serwer nie podał `expires_at`).
    private static func stamped(_ data: Data) -> Data {
        guard var object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return data }
        if object["issuedAt"] == nil { object["issuedAt"] = Date().timeIntervalSince1970 }
        return (try? JSONSerialization.data(withJSONObject: object)) ?? data
    }

    /// Odświeżenie sesji w Supabase Auth (jak `FinderShared.refresh`).
    private static func renew(_ stored: Stored, refreshToken: String) async throws -> Data {
        guard let url = URL(string: trimmed(stored.url) + "/auth/v1/token?grant_type=refresh_token") else { throw WatchAPIError.signedOut }
        var request = URLRequest(url: url, timeoutInterval: 25)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue(stored.publicKey, forHTTPHeaderField: "apikey")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["refresh_token": refreshToken])
        let data: Data
        let response: URLResponse
        do { (data, response) = try await URLSession.shared.data(for: request) } catch { throw WatchAPIError.offline }
        guard let http = response as? HTTPURLResponse else { throw WatchAPIError.server }
        if (200..<300).contains(http.statusCode) { return data }
        if [400, 401, 403].contains(http.statusCode) { throw WatchAPIError.signedOut }
        throw WatchAPIError.server
    }
}
