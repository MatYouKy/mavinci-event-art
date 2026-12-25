import Foundation

// MARK: Statyw pod urządzeniem: sztyca do wyboru i dwa urządzenia na jednej płycie (u529, jak w CRM, `visualizationScene.ts`)

/// Urządzenie oświetleniowe na statywie Gravity (u416): sztyca z panelu (Athletic SAT-3, Gravity SP 2332 B, TLS P 431) i druga lampa
/// na tej samej płycie WB 431 B — w gnieździe 21 cm za środkiem (`stand_host`, `stand_socket`), bez własnej płyty. Karty płyty
/// i sztycy z magazynu (`stand_base_id`, `stand_pole_id`) — na liście sprzętu, płyta raz na płytę.
enum SceneStand {
    /// Gniazda płyty poza środkiem — drugie urządzenie na tej samej płycie (jak `STAND_SOCKETS` w CRM).
    static let sockets: [(value: Int, label: String)] = [(1, "21 cm za środkiem płyty"), (2, "21 cm za środkiem i 20 cm w prawo")]
    /// Odległość od gniazda, przy której urządzenie jeszcze w nim stoi [m].
    private static let tolerance = 0.02

    /// Urządzenie oświetleniowe na statywie Gravity.
    static func onStand(_ item: SceneItem) -> Bool { item.kind == .fixture && item.params["mount"]?.string == "stand" }

    /// Urządzenie na statywie, które może dzielić płytę z drugim (jak `standShares` w CRM); belka LED (u533) wisi pionowo przed
    /// własną sztycą — zawsze z własną płytą.
    static func shares(_ item: SceneItem) -> Bool { onStand(item) && FixtureAim.kind(item.params["type"]?.string) != "bar" }

    /// Promień sztycy statywu w obrysie belki na statywie (u533) [m].
    static let poleHalf = 0.02

    /// Mocowania belki LED (u533, jak `BAR_MOUNTS` w CRM): leżąca na podłodze, stojąca pionowo na końcu albo pionowo na statywie
    /// Gravity (statyw tuż za belką); inne urządzenia — wisząca, stojąca, na statywie.
    static func mounts(_ type: String?) -> [(value: String, label: String)] {
        FixtureAim.kind(type) == "bar"
            ? [("hanging", "Wisząca"), ("standing", "Leżąca"), ("upright", "Stojąca"), ("stand", "Na statywie Gravity")]
            : [("hanging", "Wisząca"), ("standing", "Stojąca"), ("stand", "Na statywie Gravity")]
    }

    /// Prześwit nad płytą statywu pod belką LED na statywie (u533) [m].
    private static let barClearance = 0.01

    /// Zmiana mocowania urządzenia (jak `mountPatch` w CRM; "upright" — belka stojąca pionowo, `mount` "standing" + `upright`). Belka
    /// LED (u533) na statywie wisi od wierzchu sztycy — przy przejściu na statyw stoi spodem tuż nad płytą (albo zostaje w miejscu,
    /// jeśli stała), przy zejściu ze statywu na podłogę — spód zostaje, gdzie był. Inne — na statyw spoza zakresu: 1,8 m.
    static func setMount(_ item: inout SceneItem, _ value: String, size: SceneSize?, cards: [String: SceneCatalogItem]?) {
        let wasStand = item.params["mount"]?.string == "stand"
        let wasHanging = item.params["mount"]?.string == "hanging"
        let stand = value == "stand"
        item.params["mount"] = .text(value == "upright" ? "standing" : value)
        if value == "upright" { item.params["upright"] = .flag(true) } else { item.params["upright"] = nil }
        func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        if FixtureAim.kind(item.params["type"]?.string) == "bar" && stand != wasStand {
            let length = SceneStructures.Bar.uprightHeight(size?.w ?? SceneGeometry.defaultSize.w)
            let G = SceneStructures.Gravity.self
            if !stand {
                if value != "hanging" { item.z = Swift.max(0, r3(item.z - length - G.plateTop - barClearance)) }
                return
            }
            let top = (wasHanging ? 0 : item.z) + G.plateTop + length + barClearance
            item.z = r3(Swift.min(G.range.upperBound, Swift.max(G.range.lowerBound, top)))
        } else if stand && !SceneStructures.Gravity.range.contains(item.z) {
            item.z = 1.8
        }
        if stand { choose(&item, z: item.z, cards: cards) }
    }

    /// Sztyca wybrana w panelu (`stand_pole`); `nil` — starsze sceny, Gravity dobierana po wysokości.
    static func pole(_ item: SceneItem) -> String? {
        guard let raw = item.params["stand_pole"]?.string, SceneStructures.Gravity.poleKinds.contains(raw) else { return nil }
        return raw
    }

    /// Sztyca w statywie o wysokości `height` (od spodu płyty do wierzchu sztycy): wybrana albo dobrana po wysokości.
    static func poleKind(_ item: SceneItem, height: Double) -> String { pole(item) ?? SceneStructures.Gravity.autoPole(height) }

    /// Gniazdo M20 płyty urządzenia `host` w rzucie [m] (`Gravity.sockets` w układzie urządzenia; 0 — środek, 1 i 2 — z tyłu).
    static func socketPoint(_ host: SceneItem, _ socket: Int) -> (x: Double, y: Double) {
        let list = SceneStructures.Gravity.sockets
        let local = socket >= 0 && socket < list.count ? list[socket] : list[0]
        let t = host.rotation * .pi / 180
        return (host.x + local.x * cos(t) - local.y * sin(t), host.y + local.x * sin(t) + local.y * cos(t))
    }

    /// Gospodarz z `stand_host`, jeśli urządzenie stoi w jego gnieździe (bez sprawdzania, czy gospodarz sam stoi na cudzej płycie).
    private static func socketOf(_ item: SceneItem, _ items: [SceneItem]) -> (host: SceneItem, socket: Int)? {
        guard shares(item), let id = item.params["stand_host"]?.string, id != item.id,
              let host = items.first(where: { $0.id == id }), shares(host) else { return nil }
        let socket = item.params["stand_socket"]?.number == 2 ? 2 : 1
        let at = socketPoint(host, socket)
        return hypot(item.x - at.x, item.y - at.y) <= tolerance ? (host, socket) : nil
    }

    /// Płyta innego urządzenia pod urządzeniem: gospodarz ma własną płytę (sztyca w środku), urządzenie poza gniazdem — własna płyta.
    static func host(_ item: SceneItem, _ items: [SceneItem]) -> (host: SceneItem, socket: Int)? {
        guard let shared = socketOf(item, items), socketOf(shared.host, items) == nil else { return nil }
        return shared
    }

    /// Urządzenia w gniazdach płyty urządzenia `host`.
    static func guests(_ host: SceneItem, _ items: [SceneItem]) -> [SceneItem] {
        items.filter { Self.host($0, items)?.host.id == host.id }
    }

    /// Statyw z własną płytą — `false`: drugie urządzenie na płycie innego (sama sztyca).
    static func plate(_ item: SceneItem, _ items: [SceneItem]) -> Bool { host(item, items) == nil }

    /// Długość sztycy nad gniazdem [m]: od wierzchu płyty do spodu urządzenia.
    static func poleLength(_ item: SceneItem, _ items: [SceneItem]) -> Double {
        item.z - SceneGeometry.standSupport(item, items) - SceneStructures.Gravity.plateTop
    }

    /// Uwaga, gdy wybrana sztyca nie ustawi tej długości; `nil` — w zakresie.
    static func poleNote(_ kind: String, _ length: Double) -> String? {
        let pole = SceneStructures.Gravity.standPole(kind)
        if length >= pole.min - 1e-6 && length <= pole.max + 1e-6 { return nil }
        func fmt(_ v: Double) -> String { String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") }
        return "\(SceneStructures.Gravity.poleLabel(kind)) ma od \(fmt(pole.min)) do \(fmt(pole.max)) m nad gniazdem — "
            + (length < pole.min ? "wybierz krótszą sztycę albo podnieś urządzenie." : "wybierz dłuższą sztycę albo obniż urządzenie.")
    }

    /// Szybkie łączenie dwóch urządzeń na statywach: niższe zostaje (sztyca w środku płyty), wyższe staje za nim w wolnym gnieździe.
    static func link(_ a: SceneItem, _ b: SceneItem, _ items: [SceneItem]) -> (hostId: String, guestId: String, socket: Int, dx: Double, dy: Double)? {
        guard shares(a), shares(b), a.id != b.id else { return nil }
        let (host, guest) = b.z < a.z - 1e-6 ? (b, a) : (a, b)
        guard Self.host(host, items) == nil else { return nil }
        let taken = Set(guests(host, items).filter { $0.id != guest.id }.map { $0.params["stand_socket"]?.number == 2 ? 2 : 1 })
        guard let socket = [1, 2].first(where: { !taken.contains($0) }) else { return nil }
        let at = socketPoint(host, socket)
        func round3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        return (host.id, guest.id, socket, round3(at.x - guest.x), round3(at.y - guest.y))
    }

    /// Lampy na jednej płycie: o ile przednia zasłania tylną w pionie [m] (wierzch przedniej nad spodem tylnej; ≤ 0 — prześwit).
    static func cover(_ front: SceneItem, _ frontEntry: SceneCatalogEntry?, _ back: SceneItem) -> Double {
        SceneGeometry.top(front, frontEntry) - back.z
    }

    /// Rodzaj karty statywu z magazynu: `plate` (płyta WB 431 B), sztyca (`sat3`, `sp`, `tls`) albo `ext` — przedłużka sztycy 50 cm
    /// (u557, statywy plakatów); `nil` — inna karta.
    static func cardKind(_ card: SceneCatalogEntry) -> String? {
        let text = "\(card.brand ?? "") \(card.model ?? "") \(card.name)"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        if has("przedłu[zż]k") && has("sztyc") { return "ext" }
        if has("TLS\\s?P\\s?431|GTLSP431") { return "tls" }
        if has("SP\\s?2332") { return "sp" }
        if has("\\bSAT[-\\s]?3\\b") { return "sat3" }
        if has("gravity") && has("\\bWB\\b|WB\\s?431|podstawa do sztyc") { return "plate" }
        return nil
    }

    /// Karty statywu z wyników szukania „Gravity”, „SAT-3” i „Przedłużka” (u557) — pierwsza karta każdego rodzaju (po nazwie).
    static func cards(_ items: [SceneCatalogItem]) -> [String: SceneCatalogItem] {
        var out: [String: SceneCatalogItem] = [:]
        for item in items.sorted(by: { $0.catalog.name.localizedCompare($1.catalog.name) == .orderedAscending }) {
            if let kind = cardKind(item.catalog), out[kind] == nil { out[kind] = item }
        }
        return out
    }

    private static func cardID(_ value: SceneParam?) -> String? {
        guard let text = value?.string, UUID(uuidString: text) != nil else { return nil }
        return text
    }

    /// Karty statywu do listy sprzętu: płyta (`stand_base_id`, tylko urządzenie z własną płytą) i sztyca (`stand_pole_id`).
    static func warehouse(_ item: SceneItem, _ items: [SceneItem]) -> [String] {
        guard onStand(item) else { return [] }
        var out: [String] = []
        if let base = cardID(item.params["stand_base_id"]), plate(item, items) { out.append(base) }
        if let pole = cardID(item.params["stand_pole_id"]), Self.pole(item) != nil { out.append(pole) }
        return out
    }

    /// Ustawienie na statywie: sztyca dobrana do wysokości `z` zapisana w scenie i karty płyty i sztycy z magazynu (`cards`).
    static func choose(_ item: inout SceneItem, z: Double, cards: [String: SceneCatalogItem]?) {
        guard item.kind == .fixture, pole(item) == nil else { return }
        let kind = SceneStructures.Gravity.autoPole(z)
        item.params["stand_pole"] = .text(kind)
        if item.params["stand_base_id"]?.string == nil, let plate = cards?["plate"] { item.params["stand_base_id"] = .text(plate.equipmentId) }
        if let card = cards?[kind] { item.params["stand_pole_id"] = .text(card.equipmentId) }
    }
}
