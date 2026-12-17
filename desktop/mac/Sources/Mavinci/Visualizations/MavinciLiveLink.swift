import Combine
import Foundation

// Mavinci LIVE (aplikacja Electron, repo quizgame) na żywo w wizualizatorze: połączenie Mavinci Link — to samo, co tablet w aplikacji
// mobilnej (`mobile/src/lib/mavinciLink.ts`): WebSocket `ws://<komputer>:8790/link`, pierwsze połączenie z 6-cyfrowym kodem
// z Mavinci LIVE (Ustawienia aplikacji → Mavinci Link), potem token (zaufane urządzenie). Bez internetu — sieć lokalna albo ten sam Mac.
//   → {t:'hello', v:1, id, name, kind:'desktop', code?|token?}       ← {t:'welcome', id, name, token} | {t:'denied', reason}
//   → {t:'cmd', rid, topic, action, payload}                           ← {t:'res', rid, ok, result?, error?}
//   ← {t:'state', topic, data}
// Tematy: `light-live` — strumień wyglądu lamp (~30/s) po subskrypcji `subscribe {key: id wizualizacji}` (każde źródło Control One:
// pokaz Mavinci, MagicQ, Light Desk); `light-desk` — programator Light Desk (zaznaczenie, jasność, kolor, pan/tilt, CUE).
// Połączenie jedno na aplikację (`shared`); komputery i tokeny w pęku kluczy (`Vault`).

/// Komputer z Mavinci LIVE (zapamiętany po sparowaniu).
struct MavinciLiveComputer: Codable, Identifiable, Equatable, Hashable {
    var id: String
    var name: String
    var host: String
    var port: Int
    var token: String?
}

/// Wygląd lampy z Mavinci LIVE: jasność 0–100, kolor `#rrggbb`, kierunek głowy [pochylenie°, obrót°].
struct MavinciLiveLook: Equatable {
    let level: Double
    let color: String
    let tilt: Double?
    let pan: Double?
}

/// Klatka świateł na żywo dla jednej wizualizacji.
struct MavinciLiveFrame: Equatable {
    let visualization: String
    let source: String
    let items: [String: MavinciLiveLook]
}

/// Stan programatora Light Desk w Mavinci LIVE (temat `light-desk`).
struct MavinciLightDeskState: Equatable {
    struct Cue: Identifiable, Equatable {
        let id: String
        let name: String
        let color: String
        let active: Bool
        let steps: Int?
        let step: Int?
    }
    /// Zaznaczone lampy jako elementy wizualizacji: (id wizualizacji, id elementu).
    var selected: [(visualization: String, item: String)] = []
    var count = 0
    var canIntensity = false
    var canColor = false
    var canPosition = false
    var intensity: Double?
    var hex: String?
    var pan: Double?
    var tilt: Double?
    var programmed = 0
    var cues: [Cue] = []

    static func == (a: MavinciLightDeskState, b: MavinciLightDeskState) -> Bool {
        a.selected.map { $0.visualization + "/" + $0.item } == b.selected.map { $0.visualization + "/" + $0.item } && a.count == b.count
            && a.canIntensity == b.canIntensity && a.canColor == b.canColor && a.canPosition == b.canPosition && a.intensity == b.intensity
            && a.hex == b.hex && a.pan == b.pan && a.tilt == b.tilt && a.programmed == b.programmed && a.cues == b.cues
    }

    init() {}

    init(_ data: [String: JSONValue]) {
        selected = (data["selected"]?.array ?? []).compactMap { pair in
            let values = pair.array
            guard values.count == 2 else { return nil }
            return (visualization: values[0].text, item: values[1].text)
        }
        count = Int(data["count"]?.number ?? 0)
        let caps = data["caps"]?.object ?? [:]
        canIntensity = caps["intensity"]?.flag ?? false
        canColor = caps["color"]?.flag ?? false
        canPosition = caps["position"]?.flag ?? false
        let look = data["look"]?.object ?? [:]
        intensity = look["intensity"].map(\.number)
        hex = look["hex"].map(\.text)
        pan = look["pan"].map(\.number)
        tilt = look["tilt"].map(\.number)
        programmed = Int(data["programmed"]?.number ?? 0)
        cues = (data["cues"]?.array ?? []).map { value in
            let cue = value.object
            return Cue(id: cue["id"]?.text ?? "", name: cue["name"]?.text ?? "", color: cue["color"]?.text ?? "#ffffff",
                       active: cue["active"]?.flag ?? false, steps: cue["steps"].map { Int($0.number) }, step: cue["step"].map { Int($0.number) })
        }
    }
}

@MainActor final class MavinciLiveLink: ObservableObject {
    static let shared = MavinciLiveLink()
    nonisolated static let port = 8790

    enum State: Equatable {
        case idle, connecting, connected, needsCode, denied, closed
        case error(String)
    }

    @Published private(set) var state: State = .idle
    @Published private(set) var computer: MavinciLiveComputer?
    @Published private(set) var saved: [MavinciLiveComputer] = []
    /// Komputery z Mavinci LIVE znalezione w sieci lokalnej (`scan`).
    @Published private(set) var found: [MavinciLiveComputer] = []
    @Published private(set) var scanning = false
    @Published private(set) var desk: MavinciLightDeskState?
    /// Wizualizacja, której światła przychodzą na żywo, i ile jej lamp jest w patchu Light Desk (`nil` — jeszcze nie wiadomo).
    @Published private(set) var watching: String?
    @Published private(set) var mappedFixtures: Int?
    /// Źródło obrazu na Control One (`show` — pokaz Mavinci, `network` — MagicQ, `desk` — Light Desk).
    @Published private(set) var source: String?
    /// Ostatnia klatka dłużej niż 3 s temu (Mavinci LIVE nie nadaje).
    @Published private(set) var stale = false
    @Published var message: String?

    /// Klatki świateł (~30/s) — bez `@Published`, żeby nie przeliczać całego edytora; scena 3D subskrybuje bezpośrednio.
    let frames = PassthroughSubject<MavinciLiveFrame, Never>()
    private(set) var lastFrame: MavinciLiveFrame?
    private var lastFrameAt = Date.distantPast

    private struct Stored: Codable {
        var deviceID: String
        var saved: [MavinciLiveComputer]
        var lastID: String?
    }
    private static let vaultKey = "mavinci-live-link.v1"
    private var stored: Stored
    private let session = URLSession(configuration: .ephemeral)
    private var task: URLSessionWebSocketTask?
    private var generation = 0
    private var wantConnected = false
    private var retry: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
    private var pending: [String: CheckedContinuation<JSONValue?, Error>] = [:]
    /// Suwaki: najnowsza wartość wysyłana najwyżej co 50 ms (klucz — akcja).
    private var throttled: [String: [String: JSONValue]] = [:]
    private var throttleTask: Task<Void, Never>?

    private init() {
        if let data = try? Vault.read(Self.vaultKey), let value = try? JSONDecoder().decode(Stored.self, from: data) {
            stored = value
        } else {
            stored = Stored(deviceID: "mac-" + UUID().uuidString.lowercased(), saved: [])
        }
        saved = stored.saved
    }

    private func persist() {
        saved = stored.saved
        if let data = try? JSONEncoder().encode(stored) { try? Vault.write(Self.vaultKey, data) }
    }

    var isConnected: Bool { state == .connected }

    // MARK: Połączenie

    /// Start trybu „Na żywo”: połączony — nic; inaczej ostatni komputer (token), a bez niego Mavinci LIVE na tym Macu.
    func autoConnect() {
        switch state {
        case .connected, .connecting, .needsCode: return
        default: break
        }
        if let last = stored.saved.first(where: { $0.id == stored.lastID }) ?? stored.saved.last {
            connect(host: last.host, port: last.port, computerID: last.id)
        } else {
            connect(host: "127.0.0.1", port: Self.port)
        }
    }

    /// `computerID` — zaufany komputer rozpoznawany po identyfikatorze (po zmianie adresu IP token nadal działa).
    func connect(host: String, port: Int = MavinciLiveLink.port, code: String? = nil, computerID: String? = nil) {
        disconnect(emit: false)
        wantConnected = true
        let known = computerID.flatMap { id in stored.saved.first { $0.id == id } }
            ?? stored.saved.first { $0.host == host && $0.port == port }
        computer = known ?? MavinciLiveComputer(id: "", name: host, host: host, port: port)
        state = .connecting
        message = nil
        guard let url = URL(string: "ws://\(host):\(port)/link") else {
            state = .error("Nieprawidłowy adres: \(host)")
            return
        }
        generation += 1
        let current = generation
        let socket = session.webSocketTask(with: url)
        task = socket
        socket.resume()
        var hello: [String: JSONValue] = [
            "t": .string("hello"), "v": .number(1), "id": .string(stored.deviceID),
            "name": .string("Mavinci na Macu"), "kind": .string("desktop"),
        ]
        if let code, !code.isEmpty { hello["code"] = .string(code.filter(\.isNumber)) } else if let token = known?.token { hello["token"] = .string(token) }
        send(hello)
        listen(socket, generation: current)
        // Bez odpowiedzi w 5 s — Mavinci LIVE nie słucha pod tym adresem.
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            guard let self, current == self.generation, self.state == .connecting else { return }
            self.state = .error("Brak odpowiedzi z \(host):\(port). W Mavinci LIVE: Ustawienia aplikacji → Mavinci Link → „Pozwól sterować tym komputerem”.")
            self.task?.cancel(with: .goingAway, reason: nil)
            self.task = nil
        }
    }

    func disconnect(emit: Bool = true) {
        wantConnected = false
        generation += 1
        retry?.cancel(); retry = nil
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        failPending("Rozłączono.")
        if emit {
            state = .idle
            computer = nil
            desk = nil
            source = nil
            mappedFixtures = nil
        }
    }

    func forget(_ id: String) {
        stored.saved.removeAll { $0.id == id }
        if stored.lastID == id { stored.lastID = nil }
        persist()
        if computer?.id == id { disconnect() }
    }

    private func send(_ message: [String: JSONValue]) {
        guard let task, let data = try? JSONEncoder().encode(message), let text = String(data: data, encoding: .utf8) else { return }
        let current = generation
        task.send(.string(text)) { [weak self] error in
            guard error != nil else { return }
            Task { @MainActor in
                guard let self, current == self.generation else { return }
                self.dropped()
            }
        }
    }

    private func listen(_ socket: URLSessionWebSocketTask, generation current: Int) {
        socket.receive { [weak self] result in
            Task { @MainActor in
                guard let self, current == self.generation else { return }
                switch result {
                case .failure:
                    self.dropped()
                case .success(let message):
                    switch message {
                    case .string(let text): self.handle(text)
                    case .data(let data): if let text = String(data: data, encoding: .utf8) { self.handle(text) }
                    @unknown default: break
                    }
                    self.listen(socket, generation: current)
                }
            }
        }
    }

    private func dropped() {
        let wasConnected = state == .connected
        task = nil
        generation += 1
        failPending("Połączenie z Mavinci LIVE zostało przerwane.")
        if case .connecting = state, let computer {
            state = .error("Nie można połączyć z \(computer.host):\(computer.port).")
        }
        guard wasConnected else { return }
        state = .closed
        desk = nil
        guard wantConnected, let computer else { return }
        // Zerwane połączenie (np. restart Mavinci LIVE) — ponawianie co 2 s.
        retry = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard let self, !Task.isCancelled, self.wantConnected else { return }
            self.connect(host: computer.host, port: computer.port, computerID: computer.id.isEmpty ? nil : computer.id)
        }
    }

    private func handle(_ text: String) {
        guard let data = text.data(using: .utf8), let incoming = try? JSONDecoder().decode([String: JSONValue].self, from: data) else { return }
        switch incoming["t"]?.text ?? "" {
        case "welcome":
            guard let current = computer else { return }
            let id = incoming["id"]?.text ?? current.host
            let token = incoming["token"]?.text
            let next = MavinciLiveComputer(id: id.isEmpty ? current.host : id, name: incoming["name"]?.text ?? current.host,
                                           host: current.host, port: current.port,
                                           token: (token?.isEmpty == false ? token : nil) ?? current.token)
            stored.saved = stored.saved.filter { $0.id != next.id && !($0.host == next.host && $0.port == next.port) } + [next]
            stored.lastID = next.id
            persist()
            computer = next
            state = .connected
            message = nil
            if let watching { subscribe(watching) }
            Task { await self.refreshDesk() }
        case "denied":
            wantConnected = false
            state = incoming["reason"]?.text == "bad-code" ? .denied : .needsCode
        case "res":
            guard let continuation = pending.removeValue(forKey: incoming["rid"]?.text ?? "") else { return }
            if incoming["ok"]?.flag == true {
                continuation.resume(returning: incoming["result"])
            } else {
                continuation.resume(throwing: LinkError(message: incoming["error"]?.text ?? "Komenda nie powiodła się."))
            }
        case "state":
            let topic = incoming["topic"]?.text ?? ""
            let payload = incoming["data"]?.object ?? [:]
            if topic == "light-live" { receiveFrame(payload) }
            if topic == "light-desk" { desk = MavinciLightDeskState(payload) }
        default:
            break
        }
    }

    struct LinkError: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    private func failPending(_ text: String) {
        let all = pending
        pending = [:]
        for continuation in all.values { continuation.resume(throwing: LinkError(message: text)) }
    }

    /// Komenda do Mavinci LIVE (wynik albo błąd z komputera; 6 s na odpowiedź).
    @discardableResult func command(_ topic: String, _ action: String, _ payload: [String: JSONValue] = [:]) async throws -> JSONValue? {
        guard state == .connected, task != nil else { throw LinkError(message: "Brak połączenia z Mavinci LIVE.") }
        let rid = UUID().uuidString
        let message: [String: JSONValue] = ["t": .string("cmd"), "rid": .string(rid), "topic": .string(topic), "action": .string(action),
                                            "payload": .object(payload)]
        return try await withCheckedThrowingContinuation { continuation in
            pending[rid] = continuation
            send(message)
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 6_000_000_000)
                guard let self, let waiting = self.pending.removeValue(forKey: rid) else { return }
                waiting.resume(throwing: LinkError(message: "Mavinci LIVE nie odpowiedział na komendę."))
            }
        }
    }

    /// Komenda bez czekania na wynik; błąd — w `message` (pod panelem).
    func run(_ topic: String, _ action: String, _ payload: [String: JSONValue] = [:]) {
        Task {
            do { try await command(topic, action, payload) } catch { message = error.localizedDescription }
        }
    }

    /// Suwak (jasność, pan, tilt): najnowsza wartość, najwyżej ~20 wysyłek/s.
    func runThrottled(_ action: String, _ payload: [String: JSONValue]) {
        throttled[action] = payload
        guard throttleTask == nil else { return }
        throttleTask = Task { @MainActor [weak self] in
            while let self, !self.throttled.isEmpty {
                let batch = self.throttled
                self.throttled = [:]
                for (action, payload) in batch { self.run("light-desk", action, payload) }
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
            self?.throttleTask = nil
        }
    }

    func refreshDesk() async {
        if let value = try? await command("light-desk", "state"), case .object(let data) = value { desk = MavinciLightDeskState(data) }
    }

    // MARK: Światła na żywo

    /// Wizualizacja, której światła mają przychodzić (`nil` — koniec podglądu).
    func watch(_ visualization: String?) {
        guard visualization != watching else { return }
        watching = visualization
        mappedFixtures = nil
        lastFrame = nil
        if let visualization {
            if state == .connected { subscribe(visualization) } else { autoConnect() }
            startWatchdog()
        } else {
            watchdog?.cancel(); watchdog = nil
            stale = false
            if state == .connected { run("light-live", "unsubscribe") }
        }
    }

    private func subscribe(_ visualization: String) {
        Task {
            do {
                let result = try await command("light-live", "subscribe", ["key": .string(visualization)])
                guard watching == visualization else { return }
                mappedFixtures = result.map { Int($0.object["fixtures"]?.number ?? 0) } ?? 0
            } catch {
                message = error.localizedDescription
            }
        }
    }

    private func startWatchdog() {
        watchdog?.cancel()
        watchdog = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                guard let self else { return }
                let next = self.state == .connected && Date().timeIntervalSince(self.lastFrameAt) > 3
                if next != self.stale { self.stale = next }
            }
        }
    }

    private func receiveFrame(_ payload: [String: JSONValue]) {
        let visualization = payload["v"]?.text ?? ""
        guard visualization == watching else { return }
        var items: [String: MavinciLiveLook] = [:]
        for (id, value) in payload["items"]?.object ?? [:] {
            let look = value.object
            guard let color = look["c"]?.text, color.count == 7, color.hasPrefix("#") else { continue }
            let aim = look["a"]?.array ?? []
            items[id] = MavinciLiveLook(level: Swift.min(100, Swift.max(0, look["l"]?.number ?? 0)), color: color.lowercased(),
                                        tilt: aim.count == 2 ? aim[0].number : nil, pan: aim.count == 2 ? aim[1].number : nil)
        }
        let frame = MavinciLiveFrame(visualization: visualization, source: payload["source"]?.text ?? "", items: items)
        lastFrameAt = Date()
        if stale { stale = false }
        if source != frame.source { source = frame.source }
        guard frame != lastFrame else { return }
        lastFrame = frame
        frames.send(frame)
    }

    // MARK: Wyszukiwanie w sieci lokalnej

    /// Mavinci LIVE w sieciach /24 tego Maca (odpowiedź JSON na `http://IP:8790/`) i na tym Macu.
    func scan() {
        guard !scanning else { return }
        scanning = true
        found = []
        let hosts = ["127.0.0.1"] + Self.localPrefixes().flatMap { prefix in (1...254).map { "\(prefix).\($0)" } }
        Task { @MainActor [weak self] in
            await withTaskGroup(of: MavinciLiveComputer?.self) { group in
                var queue = hosts.makeIterator()
                for _ in 0..<32 {
                    guard let host = queue.next() else { break }
                    group.addTask { await MavinciLiveLink.probe(host) }
                }
                for await result in group {
                    // ten sam komputer pod adresem lokalnym i sieciowym — wystarczy jeden wpis
                    if let result, let link = self, !link.found.contains(where: { $0.id == result.id }) { link.found.append(result) }
                    if let host = queue.next() { group.addTask { await MavinciLiveLink.probe(host) } }
                }
            }
            self?.scanning = false
        }
    }

    nonisolated private static func probe(_ host: String) async -> MavinciLiveComputer? {
        guard let url = URL(string: "http://\(host):\(port)/") else { return nil }
        var request = URLRequest(url: url)
        request.timeoutInterval = 0.8
        guard let (data, _) = try? await URLSession.shared.data(for: request),
              let value = try? JSONDecoder().decode([String: JSONValue].self, from: data),
              value["app"]?.text == "mavinci-live", let id = value["id"]?.text, !id.isEmpty else { return nil }
        return MavinciLiveComputer(id: id, name: value["name"]?.text ?? host, host: host, port: port)
    }

    /// Początki adresów sieci /24 interfejsów tego Maca (np. „192.168.0”).
    nonisolated static func localPrefixes() -> [String] {
        var out: [String] = []
        var pointer: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&pointer) == 0, let first = pointer else { return [] }
        defer { freeifaddrs(pointer) }
        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let entry = cursor {
            defer { cursor = entry.pointee.ifa_next }
            let flags = Int32(truncatingIfNeeded: entry.pointee.ifa_flags)
            guard let address = entry.pointee.ifa_addr, address.pointee.sa_family == UInt8(AF_INET),
                  flags & IFF_UP != 0, flags & IFF_LOOPBACK == 0 else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(address, socklen_t(address.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let parts = String(cString: host).split(separator: ".")
            // adresy samoprzydzielone (169.254) — kabel bez routera; pomijamy, bo to 65 tys. adresów, nie /24
            guard parts.count == 4, parts[0] != "169" else { continue }
            let prefix = parts.prefix(3).joined(separator: ".")
            if !out.contains(prefix) { out.append(prefix) }
        }
        return out
    }
}

extension MavinciLiveLink {
    /// Opis źródła obrazu (pod panelem).
    var sourceLabel: String? {
        switch source {
        case "show"?: return "Pokaz Mavinci"
        case "network"?: return "MagicQ (Art-Net / sACN)"
        case "desk"?: return "Light Desk"
        default: return nil
        }
    }
}
