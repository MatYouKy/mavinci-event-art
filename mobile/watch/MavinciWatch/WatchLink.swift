import Foundation
import Security
import WatchConnectivity

// MARK: Połączenie z iPhone'em (WatchConnectivity) i klucz szybkiego wpisu
//
// iPhone (moduł `modules/mavinci-watch`) wysyła kontekst aplikacji: `voiceKey` (klucz `mvk_…`, pusty — odłączenie), `keyId`,
// `employeeId`, `origin` (adres CRM), `name` (imię pracownika) oraz `session` i `connection` — osobna sesja zegarka do odczytu
// eventów i spotkań (u365, `WatchSession`). Ostatni kontekst system dostarcza także po instalacji
// aplikacji na zegarku. Klucz odrzucony przez serwer (401) jest zapamiętany po `keyId` — stary kontekst nie przywróci go
// po ponownym uruchomieniu — a zegarek prosi iPhone'a o nowy (`transferUserInfo`, dostarczane w kolejce).

struct WatchCredentials: Codable, Equatable {
    var key: String
    var keyId: String
    var origin: String
    var name: String
}

enum WatchKeyStore {
    private static let service = "pl.mavinci.watch"
    private static let account = "voice"

    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    static func load() -> WatchCredentials? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(WatchCredentials.self, from: data)
    }

    static func save(_ credentials: WatchCredentials) {
        guard let data = try? JSONEncoder().encode(credentials) else { return }
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func clear() {
        SecItemDelete(query as CFDictionary)
    }
}

final class WatchLink: NSObject, ObservableObject, WCSessionDelegate {
    static let shared = WatchLink()

    private static let rejectedKeyId = "MavinciWatch.rejectedKeyId"
    private static let defaultOrigin = "https://mavinci.pl"

    /// Klucz zegarka; `nil` — zegarek niepołączony (ekran „Połącz z iPhone'em”).
    @Published private(set) var credentials: WatchCredentials?

    /// Prośba o nowy klucz czeka na aktywację sesji.
    private var pendingRequest: String?

    private override init() {
        credentials = WatchKeyStore.load()
        super.init()
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// Serwer odrzucił klucz (wyłączony w Ustawieniach albo przy wylogowaniu) — zegarek odłączony, prośba o nowy klucz.
    func rejectKey() {
        let keyId = credentials?.keyId ?? ""
        if !keyId.isEmpty { UserDefaults.standard.set(keyId, forKey: Self.rejectedKeyId) }
        WatchKeyStore.clear()
        credentials = nil
        requestKey(rejected: keyId)
    }

    /// Prośba do iPhone'a o klucz — iPhone połączy zegarek przy najbliższym otwarciu aplikacji Mavinci.
    func requestKey(rejected keyId: String = "") {
        guard WCSession.isSupported() else { return }
        guard WCSession.default.activationState == .activated else {
            pendingRequest = keyId
            return
        }
        WCSession.default.transferUserInfo(["needsKey": true, "keyId": keyId])
    }

    // MARK: WCSessionDelegate

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        apply(session.receivedApplicationContext)
        // Po kontekście (ta sama kolejka główna): prośba tylko wtedy, gdy zegarek nadal nie ma klucza.
        DispatchQueue.main.async {
            guard let keyId = self.pendingRequest else { return }
            self.pendingRequest = nil
            if self.credentials == nil { self.requestKey(rejected: keyId) }
        }
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        apply(applicationContext)
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        apply(message)
    }

    /// Kontekst z iPhone'a: nowy klucz albo odłączenie. Klucz odrzucony wcześniej przez serwer — pominięty.
    private func apply(_ context: [String: Any]) {
        guard let key = context["voiceKey"] as? String else { return }
        let trimmed = key.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            WatchKeyStore.clear()
            DispatchQueue.main.async { self.credentials = nil }
            Task { await WatchSession.shared.signOut() }
            return
        }
        let keyId = context["keyId"] as? String ?? ""
        if !keyId.isEmpty, keyId == UserDefaults.standard.string(forKey: Self.rejectedKeyId) { return }
        var origin = (context["origin"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        while origin.hasSuffix("/") { origin.removeLast() }
        if URL(string: origin)?.scheme != "https" { origin = Self.defaultOrigin }
        let credentials = WatchCredentials(key: trimmed, keyId: keyId, origin: origin, name: context["name"] as? String ?? "")
        WatchKeyStore.save(credentials)
        let session = context["session"] as? String ?? ""
        let connection = context["connection"] as? String ?? ""
        if !session.isEmpty {
            Task { await WatchSession.shared.adopt(linkId: keyId, session: session, connection: connection) }
        }
        DispatchQueue.main.async {
            if self.credentials != credentials { self.credentials = credentials }
        }
    }
}
