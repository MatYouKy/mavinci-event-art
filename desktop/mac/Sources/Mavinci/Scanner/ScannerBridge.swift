import Foundation
import Network
import PDFKit

// MARK: Moduł skanowania CRM na tym Macu i dostęp do sieci lokalnej
//
// Przeglądarka skanuje przez lokalny moduł skanowania CRM (`scripts/scanner-bridge.mjs`, `http://127.0.0.1:47831`, instalacja:
// `yarn scanner:install` — NAPS2: sterowniki macOS i eSCL oraz skaner po adresie IP). Okno skanera na Macu łączy się ze
// skanerami samo (ImageCaptureCore, eSCL po adresie IP), a gdy moduł działa na tym Macu — dokłada jego skanery do listy
// („· moduł skanowania CRM”) i skanuje nimi tak samo jak przeglądarka. Połączenie z 127.0.0.1 nie podlega zgodzie macOS na
// sieć lokalną, więc skaner działa w aplikacji zawsze, gdy działa w przeglądarce — także zanim Mavinci dostanie tę zgodę.
//
// `LocalNetworkAccess` rozpoznaje, czy połączenie ze skanerem blokuje macOS (Ustawienia systemowe → Prywatność i ochrona →
// Sieć lokalna) — wtedy okno mówi o tym wprost zamiast „skaner nie odpowiada”.

enum ScannerBridge {
    static let base = "http://127.0.0.1:47831"

    /// Skaner z listy modułu (`GET /devices`): `escl-url:…` (adres IP), `apple:…` (sterownik macOS), `escl:…` (AirScan).
    struct Device: Decodable, Hashable, Sendable {
        let id: String
        let name: String
        let driver: String

        var choiceID: String { "bridge:" + id }
        var title: String { "\(name) · moduł skanowania CRM" }
    }

    struct Request: Sendable {
        let deviceID: String
        let address: String
        let source: ScanSource
        let dpi: Int
        let color: ScanColor
        let folder: URL
        /// Początek nazw plików stron (np. `skan-3`).
        let prefix: String
    }

    private struct DeviceList: Decodable {
        let devices: [Device]?
    }

    private struct Problem: Decodable {
        let message: String?
    }

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.urlCache = nil
        return URLSession(configuration: configuration)
    }()

    /// Skanery widoczne dla modułu (z adresem IP skanera — także skaner pod tym adresem). `nil` — moduł nie działa na tym Macu.
    static func devices(address: String) async -> [Device]? {
        guard var parts = URLComponents(string: base + "/devices") else { return nil }
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { parts.queryItems = [URLQueryItem(name: "address", value: trimmed)] }
        guard let url = parts.url else { return nil }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return nil }
            let list = try JSONDecoder().decode(DeviceList.self, from: data)
            return (list.devices ?? []).filter { !$0.id.isEmpty }
        } catch {
            return nil
        }
    }

    /// Skan przez moduł (`POST /scan` — PDF, jak w przeglądarce) → strony jako jednostronicowe PDF-y w katalogu skanera.
    static func scan(_ settings: Request) async throws -> [URL] {
        guard let url = URL(string: base + "/scan") else { throw ScanFailure(message: "Nieprawidłowy adres modułu skanowania.") }
        let body: [String: Any] = [
            "deviceId": settings.deviceID,
            "networkAddress": settings.address,
            "source": settings.source == .flatbed ? "glass" : settings.source == .feeder ? "feeder" : "duplex",
            "dpi": settings.dpi,
            "bitDepth": settings.color.rawValue,
            "pageSize": "a4",
        ]
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 6 * 60)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let reply: (Data, URLResponse)
        do {
            reply = try await session.data(for: request)
        } catch let error as URLError where error.code == .cancelled {
            throw CancellationError()
        } catch {
            throw ScanFailure(message: "Moduł skanowania CRM nie odpowiada — sprawdź, czy działa na tym Macu (yarn scanner:install).")
        }
        let (data, response) = reply
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let problem = try? JSONDecoder().decode(Problem.self, from: data)
            throw ScanFailure(message: problem?.message?.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty ?? "Moduł skanowania zwrócił błąd (HTTP \(status)).")
        }
        guard let document = PDFDocument(data: data), document.pageCount > 0 else {
            throw ScanFailure(message: "Skaner nie przysłał żadnej strony.")
        }
        var pages: [URL] = []
        for number in 0..<document.pageCount {
            guard let page = document.page(at: number) else { continue }
            let single = PDFDocument()
            single.insert((page.copy() as? PDFPage) ?? page, at: 0)
            let target = settings.folder.appendingPathComponent("\(settings.prefix)-\(number).pdf")
            guard single.write(to: target) else { throw ScanFailure(message: "Nie udało się zapisać strony skanu.") }
            pages.append(target)
        }
        return pages
    }
}

// MARK: Dostęp do sieci lokalnej

enum LocalNetworkAccess {
    enum Result: Sendable { case reachable, denied, unreachable }

    /// Ustawienia systemowe → Prywatność i ochrona → Sieć lokalna.
    static let settingsURL = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork")

    /// Połączenie TCP z urządzeniem w sieci (bez wysyłania danych): `denied` — macOS blokuje Mavinci sieć lokalną.
    static func check(host: String, port: UInt16) async -> Result {
        await withCheckedContinuation { (continuation: CheckedContinuation<Result, Never>) in
            LocalNetworkProbe(host: host, port: port) { result in continuation.resume(returning: result) }.start()
        }
    }

    /// Błąd połączenia (URLSession) z powodu odmowy dostępu do sieci lokalnej („Local network prohibited”).
    static func denied(_ error: Error) -> Bool {
        let info = (error as NSError).userInfo
        let text = info.values.map { String(describing: $0) }.joined(separator: " ")
        return text.range(of: "Local network prohibited", options: .caseInsensitive) != nil
            || text.range(of: "localNetworkDenied", options: .caseInsensitive) != nil
    }
}

/// Jedno sprawdzenie dostępu (stan tylko na własnej kolejce; wynik raz, najpóźniej po 4 s).
private final class LocalNetworkProbe: @unchecked Sendable {
    private let queue = DispatchQueue(label: "pl.mavinci.local-network-check")
    private let connection: NWConnection
    private let completion: @Sendable (LocalNetworkAccess.Result) -> Void
    private var finished = false

    init(host: String, port: UInt16, completion: @escaping @Sendable (LocalNetworkAccess.Result) -> Void) {
        connection = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port) ?? .http, using: .tcp)
        self.completion = completion
    }

    func start() {
        connection.stateUpdateHandler = { [self] state in changed(state) }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 4) { [self] in finish(blocked ? .denied : .unreachable) }
    }

    private var blocked: Bool { connection.currentPath?.unsatisfiedReason == .localNetworkDenied }

    private func changed(_ state: NWConnection.State) {
        switch state {
        case .ready:
            finish(.reachable)
        case .waiting:
            if blocked { finish(.denied) }
        case .failed:
            finish(blocked ? .denied : .unreachable)
        default:
            break
        }
    }

    private func finish(_ result: LocalNetworkAccess.Result) {
        guard !finished else { return }
        finished = true
        connection.stateUpdateHandler = nil
        connection.cancel()
        completion(result)
    }
}
