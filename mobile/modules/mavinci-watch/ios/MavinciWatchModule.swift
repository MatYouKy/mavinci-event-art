import ExpoModulesCore
import Foundation
import WatchConnectivity

// MARK: Mavinci na Apple Watch — strona aplikacji na iPhone'a (u362)
//
// Aplikacja na zegarek (`mobile/watch/MavinciWatch`) zapisuje wpisy głosem przez `POST /bridge/public/voice` z osobistym
// kluczem „Apple Watch”. Klucz tworzy zalogowana aplikacja na iPhonie (`src/lib/watchLink.ts`), a ten moduł przekazuje go
// przez WatchConnectivity jako kontekst aplikacji (system dostarcza ostatni kontekst także po instalacji aplikacji na
// zegarku). Zegarek z odrzuconym kluczem (401) albo bez klucza prosi o nowy (`transferUserInfo` → `needsKey`).
// Razem z kluczem idzie osobna sesja zegarka (`session`, `connection` — u365) do odczytu eventów i spotkań.
// Na iPadzie WatchConnectivity nie działa — `supported: false`.

private final class MavinciWatchSession: NSObject, WCSessionDelegate {
  static let shared = MavinciWatchSession()

  /// Prośba zegarka o klucz: `keyId` odrzuconego klucza albo pusty tekst (zegarek bez klucza).
  private static let needsKeyFlag = "MavinciWatch.needsKey"

  private let lock = NSLock()
  private var activationRequested = false

  /// Aktywna sesja (czekanie najwyżej ok. 3 s) albo `nil` — brak WatchConnectivity albo nieudana aktywacja.
  func ready() async -> WCSession? {
    guard WCSession.isSupported() else { return nil }
    let session = WCSession.default
    lock.lock()
    let start = !activationRequested
    activationRequested = true
    lock.unlock()
    if start {
      session.delegate = self
      session.activate()
    }
    var attempts = 0
    while session.activationState != .activated && attempts < 30 {
      attempts += 1
      try? await Task.sleep(nanoseconds: 100_000_000)
    }
    return session.activationState == .activated ? session : nil
  }

  func status() async -> MavinciWatchStatus {
    var status = MavinciWatchStatus()
    guard let session = await ready() else { return status }
    status.supported = true
    status.paired = session.isPaired
    status.installed = session.isPaired && session.isWatchAppInstalled
    status.reachable = session.isReachable
    let context = session.applicationContext
    let key = context["voiceKey"] as? String ?? ""
    if !key.isEmpty {
      status.linked = true
      status.keyId = context["keyId"] as? String
      status.employeeId = context["employeeId"] as? String
      status.hasSession = !((context["session"] as? String) ?? "").isEmpty
    }
    if let reported = UserDefaults.standard.string(forKey: Self.needsKeyFlag) {
      status.needsKey = reported.isEmpty || reported == (status.keyId ?? "")
    }
    return status
  }

  func link(_ payload: MavinciWatchLink) async throws {
    guard let session = await ready() else { throw MavinciWatchException("Ten iPhone nie łączy się z Apple Watch.") }
    guard session.isPaired else { throw MavinciWatchException("Brak sparowanego Apple Watch.") }
    guard session.isWatchAppInstalled else {
      throw MavinciWatchException("Zainstaluj Mavinci na zegarku: aplikacja Watch na iPhonie → Mavinci → Instaluj.")
    }
    let context: [String: Any] = [
      "voiceKey": payload.key,
      "keyId": payload.keyId,
      "employeeId": payload.employeeId,
      "origin": payload.origin,
      "name": payload.name,
      "session": payload.session,
      "connection": payload.connection,
      "linkedAt": Date().timeIntervalSince1970,
    ]
    try session.updateApplicationContext(context)
    UserDefaults.standard.removeObject(forKey: Self.needsKeyFlag)
    // Zegarek w zasięgu z otwartą aplikacją — od razu, bez czekania na dostarczenie kontekstu.
    if session.isReachable { session.sendMessage(context, replyHandler: nil, errorHandler: nil) }
  }

  func unlink() async {
    UserDefaults.standard.removeObject(forKey: Self.needsKeyFlag)
    guard let session = await ready(), session.isPaired, session.isWatchAppInstalled else { return }
    let context: [String: Any] = ["voiceKey": "", "unlinkedAt": Date().timeIntervalSince1970]
    try? session.updateApplicationContext(context)
    if session.isReachable { session.sendMessage(context, replyHandler: nil, errorHandler: nil) }
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {}

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// Zmiana zegarka sparowanego z iPhone'em — sesja dla nowego zegarka.
  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
    guard userInfo["needsKey"] as? Bool == true else { return }
    UserDefaults.standard.set(userInfo["keyId"] as? String ?? "", forKey: Self.needsKeyFlag)
  }
}

/// Stan zegarka: `supported` — WatchConnectivity (iPhone), `paired`, `installed` — Mavinci na zegarku, `linked` — zegarek
/// dostał klucz (`keyId`, `employeeId` — czyj), `hasSession` — i sesję do odczytu, `needsKey` — zegarek prosi o nowy klucz.
struct MavinciWatchStatus: Record {
  @Field var supported: Bool = false
  @Field var paired: Bool = false
  @Field var installed: Bool = false
  @Field var reachable: Bool = false
  @Field var linked: Bool = false
  @Field var keyId: String? = nil
  @Field var employeeId: String? = nil
  @Field var hasSession: Bool = false
  @Field var needsKey: Bool = false
}

/// Klucz dla zegarka: wartość `mvk_…` (tylko w pamięci zegarka i kontekście WatchConnectivity), identyfikator klucza,
/// pracownik, adres CRM i imię; `session` — JSON osobnej sesji zegarka, `connection` — Supabase Auth, klucz publiczny i CRM.
struct MavinciWatchLink: Record {
  @Field var key: String = ""
  @Field var keyId: String = ""
  @Field var employeeId: String = ""
  @Field var origin: String = ""
  @Field var name: String = ""
  @Field var session: String = ""
  @Field var connection: String = ""
}

final class MavinciWatchException: Exception {
  private let message: String
  init(_ message: String) {
    self.message = message
    super.init()
  }
  override var reason: String { message }
}

public class MavinciWatchModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MavinciWatch")

    // Sesja aktywna od startu aplikacji — prośby zegarka o klucz docierają także przed otwarciem Ustawień.
    OnCreate {
      Task { _ = await MavinciWatchSession.shared.ready() }
    }

    AsyncFunction("status") { () async -> MavinciWatchStatus in
      await MavinciWatchSession.shared.status()
    }

    AsyncFunction("link") { (payload: MavinciWatchLink) async throws in
      try await MavinciWatchSession.shared.link(payload)
    }

    AsyncFunction("unlink") { () async in
      await MavinciWatchSession.shared.unlink()
    }
  }
}
