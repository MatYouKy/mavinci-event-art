import Foundation
import SwiftUI

// Skrzynie w stosie (u437) — jak `SpeakerCabinet`, `speakerCabinets`, `speakerStack` w CRM (`visualizationScene.ts`) i panel
// „Skrzynie w stosie” (`SpeakerStackView.tsx`): każda skrzynia stosu od góry może stać tyłem (kardioida — obrót o 180° wokół jej
// środka), mieć opóźnienie i odwróconą polaryzację wyjścia procesora dla MAPP 3D. Parametry elementu: `rear` i `invert` — „0”/„1”
// rozdzielone spacjami, `delays` — milisekundy; brak — wszystkie przodem, 0 ms, polaryzacja +. Grono na ramie tych ustawień nie ma.

/// Skrzynia stosu: tyłem, opóźnienie [ms], odwrócona polaryzacja („−”).
struct SpeakerCabinet: Equatable {
    var rear = false
    var delay = 0.0
    var invert = false
}

/// Skrzynia wskazana w widoku: element, skrzynia od góry i numer wskazania (to samo wskazanie drugi raz też podświetla).
struct SpeakerCabinetFocus: Equatable {
    let id: String
    let index: Int
    let seq: Int
}

enum SceneSpeakerStack {
    /// Opóźnienie skrzyni [ms] — jak wyjście procesora GALAXY.
    static let delayMax = 1000.0

    /// Skrzynie od góry w układzie elementu (x — w przód, z — od `item.z`) i wymiary skrzyni.
    struct Stack {
        let poses: [MeyerPose]
        let depth: Double
        let height: Double
        let flown: Bool
    }

    private static func tokens(_ value: SceneParam?) -> [String] {
        guard let text = value?.string else { return [] }
        return text.split(whereSeparator: { $0 == " " || $0 == ";" || $0 == "\t" || $0 == "\n" }).map(String.init)
    }

    private static func delayValue(_ token: String?) -> Double {
        guard let token, let n = Double(token.replacingOccurrences(of: ",", with: ".")), n.isFinite else { return 0 }
        return min(delayMax, max(0, (n * 100).rounded() / 100))
    }

    /// Opóźnienie w parametrze — liczba z kropką bez zbędnych zer („3.8”, „0”).
    private static func delayToken(_ ms: Double) -> String {
        let v = (ms * 100).rounded() / 100
        return v == v.rounded() ? String(Int(v)) : String(v)
    }

    /// Ustawienia skrzyń od góry (tyle, ile skrzyń).
    static func cabinets(_ params: [String: SceneParam], count: Int) -> [SpeakerCabinet] {
        let rear = tokens(params["rear"]), invert = tokens(params["invert"]), delays = tokens(params["delays"])
        return (0..<max(1, count)).map { k in
            SpeakerCabinet(rear: k < rear.count && rear[k] == "1", delay: delayValue(k < delays.count ? delays[k] : nil),
                           invert: k < invert.count && invert[k] == "1")
        }
    }

    /// Parametry elementu z ustawieniami skrzyń (domyślne — bez parametru).
    static func with(_ params: [String: SceneParam], _ cabinets: [SpeakerCabinet]) -> [String: SceneParam] {
        var next = params
        next["rear"] = nil
        next["invert"] = nil
        next["delays"] = nil
        if cabinets.contains(where: { $0.rear }) {
            next["rear"] = .text(cabinets.map { $0.rear ? "1" : "0" }.joined(separator: " "))
        }
        if cabinets.contains(where: { $0.invert }) {
            next["invert"] = .text(cabinets.map { $0.invert ? "1" : "0" }.joined(separator: " "))
        }
        if cabinets.contains(where: { $0.delay > 0 }) {
            next["delays"] = .text(cabinets.map { delayToken($0.delay) }.joined(separator: " "))
        }
        return next
    }

    /// Skrzynia obrócona tyłem albo przodem (jak `speakerRearPatch` w CRM). 900-LFC (Meyer Sound): skrzynia tyłem bez własnych
    /// ustawień dostaje odwróconą polaryzację i +3,8 ms, obrócona z powrotem przodem — te ustawienia zdejmuje; inne zostają.
    static func rearPatch(_ cabinet: SpeakerCabinet, rear: Bool, entry: SceneCatalogEntry?) -> SpeakerCabinet {
        var next = cabinet
        next.rear = rear
        guard SceneMeyer.model(entry) == .lfc else { return next }
        let plain = cabinet.delay == 0 && !cabinet.invert
        let meyer = cabinet.delay == SceneMeyer.lfcRearDelayMs && cabinet.invert == SceneMeyer.lfcRearInvert
        if rear && plain { return SpeakerCabinet(rear: true, delay: SceneMeyer.lfcRearDelayMs, invert: SceneMeyer.lfcRearInvert) }
        if !rear && meyer { return SpeakerCabinet() }
        return next
    }

    /// Skrzynie stosu od góry — z olinowania Meyer Sound albo z wymiarów karty (jak bryły). Grono na ramie (LINA na MG-MINA albo
    /// model z ramą do gron w MAPP 3D, jak `speaker_array` w cad-service) i element bez głośnika — `nil`.
    static func stack(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Stack? {
        guard item.kind == .speaker else { return nil }
        // Line array (u444): skrzyń systemu liniowego nie łączy się kardioidalnie — bez obracania tyłem, opóźnień i polaryzacji skrzyń.
        if SceneSpeakerFamily.of(entry) == .line { return nil }
        let count = max(1, Int(item.number("count", 1).rounded()))
        if let mapp = entry?.mapp, !(mapp["model"] ?? "").isEmpty, !(mapp["array_frame"] ?? "").isEmpty, count >= 2,
           item.params["array"]?.bool != false, SceneMeyer.hardware(item, SceneMeyer.model(entry)) == nil {
            return nil
        }
        if let rig = SceneMeyer.rig(item, entry) {
            return rig.array ? nil : Stack(poses: rig.cabinets, depth: rig.cabinet.depth, height: rig.cabinet.height, flown: rig.flown)
        }
        let size = entry?.size ?? SceneGeometry.defaultSize
        // KS212C na boku (u443): nóżki pod dolną skrzynią, skrzynie co szerokość skrzyni (nóżki w gniazdach skrzyni niżej).
        if SceneSpeakerLay.laid(item, entry) {
            let side = SceneStructures.qscKsSide
            let poses = (0..<count).map { k -> MeyerPose in
                MeyerPose(x: 0, z: side.height - side.pitch + (Double(count - k) - 0.5) * side.pitch, a: item.tilt)
            }
            return Stack(poses: poses, depth: size.d, height: side.pitch, flown: false)
        }
        let flown = item.params["stack"]?.string == "flown"
        let poses = (0..<count).map { k -> MeyerPose in
            MeyerPose(x: 0, z: flown ? -(Double(k) + 0.5) * size.h : (Double(count - k) - 0.5) * size.h, a: item.tilt)
        }
        return Stack(poses: poses, depth: size.d, height: size.h, flown: flown)
    }

    /// Skrzynia stosu (od góry) najbliżej punktu rzutu — kliknięcie w widoku; `nil` — element bez stosu.
    static func cabinetAt(_ item: SceneItem, _ entry: SceneCatalogEntry?, _ point: SIMD3<Double>) -> Int? {
        guard let stack = stack(item, entry) else { return nil }
        let t = item.rotation * .pi / 180
        let lx = (point.x - item.x) * cos(t) + (point.y - item.y) * sin(t)
        let lz = point.z - item.z
        var best = 0
        var distance = Double.infinity
        for (k, pose) in stack.poses.enumerated() {
            let dx = lx - pose.x, dz = lz - pose.z
            let d = (dx * dx + dz * dz).squareRoot()
            if d < distance {
                distance = d
                best = k
            }
        }
        return distance <= max(stack.depth, stack.height) ? best : nil
    }

    /// Opóźnienie dla ludzi („3,8 ms”).
    static func delayText(_ ms: Double) -> String {
        String(format: "%g", (ms * 100).rounded() / 100).replacingOccurrences(of: ".", with: ",") + " ms"
    }
}

/// Skrzynie w stosie w panelu elementu (jak `SpeakerStackPanel` i `SpeakerStackView.tsx` w CRM): rysunek stosu z boku (front grubą
/// linią i strzałką kierunku, skrzynie tyłem — pomarańczowo) i wiersz na skrzynię od góry — przodem / tyłem, opóźnienie [ms],
/// polaryzacja. Skrzynia wskazana w widoku (`store.cabinetFocus`) i pod kursorem — podświetlona.
struct SpeakerStackView: View {
    @ObservedObject var store: VisualizationsStore
    let item: SceneItem
    let entry: SceneCatalogEntry?
    let stack: SceneSpeakerStack.Stack
    @Environment(\.crmTheme) private var theme
    @State private var hover: Int?

    private static let rowHeight: CGFloat = 24, gap: CGFloat = 4, width: CGFloat = 46
    private static let rear = Color(red: 0.88, green: 0.48, blue: 0.12)

    var body: some View {
        let count = stack.poses.count
        let cabinets = SceneSpeakerStack.cabinets(item.params, count: count)
        let focus = store.cabinetFocus?.id == item.id ? store.cabinetFocus?.index : nil
        let active = hover ?? focus
        let rearCount = cabinets.filter { $0.rear }.count
        let processed = cabinets.filter { $0.delay > 0 || $0.invert }.count
        let facing: String = rearCount > 0 ? "\(rearCount) z \(count) tyłem" : "wszystkie przodem"
        let header: String = count > 1 ? "Skrzynie w stosie — od góry (\(facing))" : "Skrzynia"
        VStack(alignment: .leading, spacing: 6) {
            Text(header).font(.caption).foregroundStyle(.secondary)
            HStack(alignment: .top, spacing: 8) {
                VStack(spacing: Self.gap) {
                    ForEach(0..<count, id: \.self) { k in
                        drawing(cabinets[k], on: active == k)
                            .frame(width: Self.width, height: Self.rowHeight)
                            .contentShape(Rectangle())
                            .onTapGesture { store.focusCabinet(item.id, k) }
                            .onHover { inside in lineHover(k, inside) }
                    }
                }
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
                .accessibilityLabel("Stos \(count) skrzyń z boku — przód w prawo")
                VStack(alignment: .leading, spacing: Self.gap) {
                    ForEach(0..<count, id: \.self) { k in line(k, cabinets[k], on: active == k) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if SceneMeyer.model(entry) == .lfc {
                Text("Kardioida 900-LFC: 3 skrzynie, 1 tyłem (polaryzacja odwrócona, +\(SceneSpeakerStack.delayText(SceneMeyer.lfcRearDelayMs)))")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            if processed > 0 {
                Text("Skrzyń z opóźnieniem albo odwróconą polaryzacją: \(processed).").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    /// Wiersz skrzyni `k`: numer, przodem / tyłem, opóźnienie i polaryzacja.
    @ViewBuilder private func line(_ k: Int, _ cabinet: SpeakerCabinet, on: Bool) -> some View {
        HStack(spacing: 4) {
            Text("\(k + 1)").font(.caption.weight(.medium)).monospacedDigit().foregroundStyle(theme.accent).frame(width: 14)
            Picker("Skrzynia \(k + 1): kierunek", selection: Binding(get: { cabinet.rear }, set: { rear in
                store.changeCabinet(item.id, k) { c, e in SceneSpeakerStack.rearPatch(c, rear: rear, entry: e) }
            })) {
                Text("Przód").tag(false)
                Text("Tył").tag(true)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .controlSize(.small)
            .frame(width: 84)
            .help("Skrzynia \(k + 1) od góry: przodem albo tyłem (kardioida)")
            let delay = Binding(get: { cabinet.delay }, set: { (v: Double) in
                let ms = min(SceneSpeakerStack.delayMax, max(0, (v * 100).rounded() / 100))
                if ms != cabinet.delay { store.changeCabinet(item.id, k) { c, _ in var n = c; n.delay = ms; return n } }
            })
            TextField("ms", value: delay, format: .number.precision(.fractionLength(0...2)))
            .textFieldStyle(.roundedBorder)
            .labelsHidden()
            .controlSize(.small)
            .multilineTextAlignment(.trailing)
            .frame(width: 50)
            .help("Skrzynia \(k + 1) od góry: opóźnienie [ms]")
            .numberStepper(delay, step: 0.1, in: 0...SceneSpeakerStack.delayMax, disabled: !store.canEdit)
            .controlSize(.small)
            Text("ms").font(.caption2).foregroundStyle(.secondary)
            Picker("Skrzynia \(k + 1): polaryzacja", selection: Binding(get: { cabinet.invert }, set: { invert in
                store.changeCabinet(item.id, k) { c, _ in var n = c; n.invert = invert; return n }
            })) {
                Text("+").tag(false)
                Text("−").tag(true)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .controlSize(.small)
            .frame(width: 52)
            .help("Skrzynia \(k + 1) od góry: polaryzacja (− — odwrócona)")
        }
        .disabled(!store.canEdit)
        .padding(.horizontal, 4)
        .frame(height: Self.rowHeight)
        .background(RoundedRectangle(cornerRadius: 5).fill(on ? theme.accent.opacity(0.15) : Color.clear))
        .onHover { inside in lineHover(k, inside) }
    }

    /// Skrzynia z boku (przód w prawo): korpus w skali stosu, front grubą linią i strzałka kierunku.
    private func drawing(_ cabinet: SpeakerCabinet, on: Bool) -> some View {
        let accent = theme.accent
        return Canvas { context, size in
            let s = min(Double(size.height - 2) / stack.height, Double(size.width - 16) / stack.depth)
            let w = stack.depth * s, h = stack.height * s
            let cx = Double(size.width) / 2, cy = Double(size.height) / 2
            let body = CGRect(x: cx - w / 2, y: cy - h / 2, width: w, height: h)
            context.fill(Path(roundedRect: body, cornerRadius: 1.5), with: .color(on ? accent.opacity(0.35) : Color(white: 0.24)))
            context.stroke(Path(roundedRect: body, cornerRadius: 1.5), with: .color(on ? accent : Color.primary.opacity(0.45)), lineWidth: 1)
            let dir: Double = cabinet.rear ? -1 : 1
            let front = cx + dir * w / 2
            let color: Color = on ? accent : cabinet.rear ? Self.rear : Color.primary.opacity(0.85)
            var edge = Path()
            edge.move(to: CGPoint(x: front, y: cy - h / 2 + 1))
            edge.addLine(to: CGPoint(x: front, y: cy + h / 2 - 1))
            context.stroke(edge, with: .color(color), lineWidth: 2.5)
            var arrow = Path()
            arrow.move(to: CGPoint(x: front + dir * 3, y: cy - 3.5))
            arrow.addLine(to: CGPoint(x: front + dir * 8, y: cy))
            arrow.addLine(to: CGPoint(x: front + dir * 3, y: cy + 3.5))
            context.stroke(arrow, with: .color(color), style: StrokeStyle(lineWidth: 1.25, lineJoin: .round))
        }
    }

    /// Kursor nad wierszem `k` albo poza nim (wyjście czyści podświetlenie, tylko gdy nie ma już innego).
    private func lineHover(_ k: Int, _ inside: Bool) {
        if inside {
            hover = k
        } else if hover == k {
            hover = nil
        }
    }
}

// MARK: Sztyca w subwooferze (u438)

/// Sztyca w gnieździe na wierzchu stosu (jak `speakerStackTop`, `speakerPole`, `poleRiders`, `movePoleRiders` w CRM): `params.pole` —
/// długość nad wierzchem górnej skrzyni [m]; sztyca Gravity SP 2332 B albo TLS P 431 po długości. Głośnik na jej końcu (szybkie
/// łączenie) jeździ w górę i w dół razem z jej wierzchem.
enum ScenePole {
    /// Długość sztycy w edytorze [m] (bryła — od 10 cm do 4 m).
    static let limits = (min: 0.1, max: 4.0, initial: 1.0)

    struct Pole {
        let base: Double, top: Double, length: Double
        let tls: Bool
        let note: String?
    }

    /// Wierzch stosu głośnika na podłodze nad `item.z` [m]; `nil` — nie stos na podłodze (podwieszony, statyw, grono, LINA na uchwycie).
    static func stackTop(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Double? {
        guard item.kind == .speaker, (item.params["stack"]?.string ?? "ground") == "ground" else { return nil }
        let count = max(1, Int(item.number("count", 1).rounded()))
        if let rig = SceneMeyer.rig(item, entry) {
            if rig.array || rig.hardware != nil { return nil }
            return rig.cabinets.map { $0.z + rig.cabinet.height / 2 }.max()
        }
        if let mapp = entry?.mapp, !(mapp["model"] ?? "").isEmpty, !(mapp["array_frame"] ?? "").isEmpty, count >= 2,
           item.params["array"]?.bool != false {
            return nil
        }
        // KS212C na boku (u443): gniazdo M20 prawego boku górnej skrzyni.
        if SceneSpeakerLay.laid(item, entry) { return Double(count - 1) * SceneStructures.qscKsSide.pitch + SceneStructures.qscKsSide.height }
        let size = entry?.size ?? SceneGeometry.defaultSize
        if let model = SceneLibrary.model(entry), let info = SceneLibrary.files[model] {
            return Double(count - 1) * size.h + info.h
        }
        return Double(count) * size.h
    }

    private static func metres(_ v: Double) -> String {
        String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",")
    }

    static func pole(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Pole? {
        guard let length = item.params["pole"]?.number, length.isFinite, length > 0, let base = stackTop(item, entry) else { return nil }
        let L = Swift.min(limits.max, Swift.max(limits.min, length))
        let range = SceneStructures.Gravity.poleRange
        let note: String?
        if L < range.min || L > range.max {
            note = "Sztyce Gravity mają od \(metres(range.min)) do \(metres(range.max)) m nad gniazdem — tej długości nie ustawi żadna."
        } else if L > range.gap.0 + 1e-9 && L < range.gap.1 - 1e-9 {
            note = "Między \(metres(range.gap.0)) a \(metres(range.gap.1)) m — luka między SP 2332 B i TLS P 431."
        } else {
            note = nil
        }
        return Pole(base: base, top: base + L, length: L, tls: SceneStructures.Gravity.isTLS(length: L), note: note)
    }

    /// Elementy na końcu sztycy: ta sama grupa co subwoofer, w osi sztycy (±2 cm) i spodem na jej wierzchu (±2 cm).
    static func riders(_ items: [SceneItem], _ sub: SceneItem, top: Double) -> Set<String> {
        guard let group = sub.groups?.first else { return [] }
        return Set(items.filter { other in
            other.id != sub.id && other.groups?.first == group && hypot(other.x - sub.x, other.y - sub.y) <= 0.02
                && abs(other.z - (sub.z + top)) <= 0.02
        }.map(\.id))
    }

    /// Do wyboru na sztycę subwoofera (u446, jak `PoleRiderChoice` w CRM): głośniki z katalogu bez subwooferów — wprost w gnieździe
    /// sztycy (QSC, RCF, ULTRA-X40…), LINA — na uchwycie U MUB-MINA/LINA albo jarzmie MYA-MINA/LINA (oba z adapterem 35 mm).
    struct RiderChoice: Hashable {
        let value: String
        let label: String
        let equipmentId: String
        let hardware: String?
    }

    static func riderChoices(_ catalog: [SceneCatalogItem]) -> [RiderChoice] {
        var out: [RiderChoice] = []
        for entry in catalog where entry.sceneKind == .speaker && SceneSpeakerFamily.of(entry.catalog) != .sub {
            let model = (entry.catalog.model ?? "").trimmingCharacters(in: .whitespaces)
            let brand = (entry.catalog.brand ?? "").trimmingCharacters(in: .whitespaces)
            let name = model.isEmpty ? entry.catalog.name : model
            if SceneMeyer.model(entry.catalog) == .lina {
                out.append(RiderChoice(value: entry.equipmentId + ":mub", label: name + " na uchwycie U MUB", equipmentId: entry.equipmentId, hardware: "mub"))
                out.append(RiderChoice(value: entry.equipmentId + ":mya", label: name + " na jarzmie MYA", equipmentId: entry.equipmentId, hardware: "mya"))
            } else {
                let suffix = !model.isEmpty && !brand.isEmpty ? " (\(brand))" : ""
                out.append(RiderChoice(value: entry.equipmentId, label: name + suffix, equipmentId: entry.equipmentId, hardware: nil))
            }
        }
        return out
    }

    /// Wybór pasujący do elementu na sztycy (sprzęt i uchwyt LINA); `nil` — sztyca pusta albo stoi na niej coś innego.
    static func riderValue(_ rider: SceneItem?) -> String? {
        guard let rider, rider.kind == .speaker, let id = rider.equipmentId else { return nil }
        let hw = rider.params["hardware"]?.string
        return hw == "mub" || hw == "mya" ? id + ":" + (hw ?? "") : id
    }

    /// Postaw na sztycy (u446, jak `placeOnPole` w CRM): to, co stało na sztycy subwoofera, zastępuje wybrany głośnik — nowy element
    /// w osi sztycy, spodem (LINA — adapterem uchwytu) na jej wierzchu, obrócony jak subwoofer, w jednej grupie z subwooferem
    /// (najwyższej grupie subwoofera albo nowej `groupId`); `choice` `nil` — zdejmuje. `created` — nowa grupa (do nazwania).
    static func place(_ items: [SceneItem], subId: String, entry: (SceneItem) -> SceneCatalogEntry?, choice: RiderChoice?,
                      catalog: SceneCatalogItem?, groupId: String) -> (items: [SceneItem], created: Bool) {
        guard let sub = items.first(where: { $0.id == subId }), let p = pole(sub, entry(sub)) else { return (items, false) }
        let on = riders(items, sub, top: p.top)
        var next = items.filter { !on.contains($0.id) }
        guard let choice, let catalog else { return (next, false) }
        let group = sub.groups?.first ?? groupId
        let created = sub.groups?.first == nil
        if created {
            next = next.map { item -> SceneItem in
                guard item.id == sub.id else { return item }
                var copy = item
                copy.groups = [groupId]
                return copy
            }
        }
        var rider = SceneGeometry.newItem(.speaker, at: CGPoint(x: sub.x, y: sub.y), rotation: sub.rotation, entry: catalog, stageHeight: 0)
        rider.z = ((sub.z + p.top) * 1000).rounded() / 1000
        rider.params["count"] = .number(1)
        rider.params["stack"] = .text("ground")
        if let hw = choice.hardware { rider.params["hardware"] = .text(hw) }
        rider.groups = [group]
        next.append(rider)
        return (next, created)
    }

    /// Elementy po zmianie subwoofera: stojące na jego sztycy — o tyle, o ile przesunął się wierzch sztycy.
    static func moveRiders(_ before: [SceneItem], _ after: [SceneItem], id: String, entry: (SceneItem) -> SceneCatalogEntry?) -> [SceneItem] {
        guard let old = before.first(where: { $0.id == id }), let next = after.first(where: { $0.id == id }),
              let a = pole(old, entry(old)) else { return after }
        let moving = riders(before, old, top: a.top)
        guard !moving.isEmpty else { return after }
        let b = pole(next, entry(next))
        let dx = next.x - old.x, dy = next.y - old.y
        let dz = (next.z + (b?.top ?? a.top)) - (old.z + a.top)
        guard abs(dx) > 1e-6 || abs(dy) > 1e-6 || abs(dz) > 1e-6 else { return after }
        func r3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }
        return after.map { item in
            guard moving.contains(item.id), item.id != id else { return item }
            var copy = item
            copy.x = r3(item.x + dx)
            copy.y = r3(item.y + dy)
            copy.z = r3(item.z + dz)
            return copy
        }
    }
}

// MARK: Subwoofery (u440)

/// Subwoofer z karty i jego ustawienia (u440, jak `speakerIsSub`, `speakerStacks`, `speakerStackOf`, `fixSpeakerStacks` w CRM):
/// subwoofera nie stawia się na statywie, podwiesić można tylko taki z olinowaniem (900-LFC — MRK-900 pod ramą MG-LEOPARD/900;
/// RCF SUB 8004-AS ma gniazdo M20 i kółka, QSC KS212C — bez punktów do podwieszenia).
enum SceneSubwoofer {
    /// Ustawienie głośnika: wartość `params["stack"]` i nazwa w panelu.
    struct Option: Hashable {
        let value: String
        let label: String
    }
    static let stacks: [Option] = [
        Option(value: "ground", label: "Na podłodze (stos)"), Option(value: "stand", label: "Na statywie"),
        Option(value: "flown", label: "Podwieszony"),
    ]
    /// Subwoofery z olinowaniem do podwieszenia (model Meyer Sound).
    private static let flyable: Set<MeyerModel> = [.lfc]

    /// Subwoofer: „subwoofer” / „sub” / LFC w nazwie albo modelu karty albo model Meyer Sound z rodziny LFC w MAPP 3D.
    static func isSub(_ entry: SceneCatalogEntry?) -> Bool {
        guard let entry else { return false }
        if (entry.mapp?["model"] ?? "").range(of: "lfc", options: .caseInsensitive) != nil { return true }
        let text = "\(entry.name) \(entry.model ?? "")"
        return text.range(of: #"subwoofer|\bsub\b|\bsub[\s-]?\d|\blfc\b"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Ustawienia dozwolone dla karty: subwoofer — na podłodze, podwieszony tylko z olinowaniem; inne — wszystkie.
    static func allowed(_ entry: SceneCatalogEntry?) -> [Option] {
        guard isSub(entry) else { return stacks }
        let canFly = SceneMeyer.model(entry).map { flyable.contains($0) } ?? false
        return stacks.filter { $0.value == "ground" || ($0.value == "flown" && canFly) }
    }

    /// Ustawienie głośnika dozwolone dla karty: niedozwolone (np. subwoofer na statywie) — na podłodze.
    static func stack(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> String {
        let raw = item.params["stack"]?.string ?? "ground"
        return allowed(entry).contains(where: { $0.value == raw }) ? raw : "ground"
    }

    /// Subwoofery na statywie (albo podwieszone bez olinowania) ze starszych scen: na podłogę (ze statywu — z = 0); nazwy poprawionych.
    static func fix(_ items: [SceneItem], entry: (SceneItem) -> SceneCatalogEntry?) -> (items: [SceneItem], names: [String]) {
        var names: [String] = []
        let out = items.map { item -> SceneItem in
            guard item.kind == .speaker else { return item }
            let raw = item.params["stack"]?.string ?? "ground"
            guard stack(item, entry(item)) != raw else { return item }
            names.append(item.name)
            var copy = item
            if raw == "stand" { copy.z = 0 }
            copy.params["stack"] = .text("ground")
            return copy
        }
        return (names.isEmpty ? items : out, names)
    }
}

// MARK: Rodzaj głośnika (u442)

/// Rodzaj głośnika z karty — podkategoria „Nagłośnienie” w palecie (jak `speakerFamily` i `SPEAKER_FAMILIES` w CRM): bateryjny
/// („bater…”, „akumul…”, „battery”), subwoofer (`SceneSubwoofer.isSub`), monitor („monitor”, „odsłuch”, „wedge”), line array (rama
/// do gron albo LINA w MAPP 3D, „liniow…”, „line array”), inne — point source.
enum SceneSpeakerFamily: String, CaseIterable, Identifiable {
    case point, line, sub, monitor, battery
    var id: String { rawValue }
    var label: String {
        switch self {
        case .point: return "Point source"
        case .line: return "Line array"
        case .sub: return "Subwoofery"
        case .monitor: return "Monitory"
        case .battery: return "Bateryjne"
        }
    }

    static func of(_ entry: SceneCatalogEntry?) -> SceneSpeakerFamily {
        let text = "\(entry?.name ?? "") \(entry?.model ?? "")"
        func has(_ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        if has("bater|akumul|battery") { return .battery }
        if SceneSubwoofer.isSub(entry) { return .sub }
        if has("monitor|odsłuch|odsluch|wedge") { return .monitor }
        let frame = (entry?.mapp?["array_frame"] ?? "").trimmingCharacters(in: .whitespaces)
        if !frame.isEmpty || SceneMeyer.model(entry) == .lina || has(#"liniow|line[\s-]?array"#) { return .line }
        return .point
    }
}

// MARK: KS212C na boku (u443)

/// Subwoofer QSC KS212C na boku (jak `speakerCanLie`, `speakerLaid` i `SPEAKER_LAYS` w CRM; instrukcja QSC KS Series): stoi pionowo
/// albo leży na lewym boku — na nóżkach, z gniazdami na nóżki i drugim gniazdem M20 prawego boku u góry (`SceneStructures.qscKsSide`).
/// W stos tylko na boku (nóżki skrzyni wyżej w gniazdach skrzyni niżej), więc stos KS212C zawsze leży; jedna skrzynia —
/// `params["lay"]` („side” — na boku, inaczej pionowo).
enum SceneSpeakerLay {
    static let options: [(value: String, label: String)] = [("upright", "Pionowo"), ("side", "Na boku")]

    /// Subwoofer z nóżkami na boku do ułożenia na boku i stosu: QSC KS212C.
    static func canLie(_ entry: SceneCatalogEntry?) -> Bool { SceneLibrary.model(entry) == "QSC-KS212C" }

    static func laid(_ item: SceneItem, _ entry: SceneCatalogEntry?) -> Bool {
        guard item.kind == .speaker, canLie(entry) else { return false }
        return Int(item.number("count", 1).rounded()) > 1 || item.params["lay"]?.string == "side"
    }
}
