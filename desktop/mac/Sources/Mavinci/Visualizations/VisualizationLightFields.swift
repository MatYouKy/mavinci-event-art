import AppKit
import SwiftUI

// Światło urządzenia w panelu edytora (u413, jak `VisualizationLightFields.tsx` w CRM): świeci, kolor (gotowe barwy albo
// dowolny), jasność, kąt świecenia, pochylenie i obrót głowicy (PAR — pochylenie na pałąku; Portman P2 EVO — bez pochylenia,
// u439). Jedno urządzenie albo kilka zaznaczonych naraz (pokazane wartości pierwszego, zmiana — wszystkim). Suwaki i próbnik
// koloru zmieniają scenę na żywo, krok cofania — po puszczeniu suwaka (próbnik — chwilę po ostatniej zmianie).

struct FixtureLightFields: View {
    @ObservedObject var store: VisualizationsStore
    let ids: Set<String>
    @State private var colorCommit: Task<Void, Never>?

    var body: some View {
        let fixtures = store.items.filter { ids.contains($0.id) && $0.kind == .fixture }
        if let first = fixtures.first {
            content(fixtures, light: SceneLights.light(first, first.equipmentId.flatMap { store.catalog[$0]?.catalog }))
        }
    }

    private func content(_ fixtures: [SceneItem], light: FixtureLight) -> some View {
        let kinds = Set(fixtures.map { FixtureAim.kind($0.params["type"]?.string) })
        let heads = kinds == ["moving_head"]
        let pars = !kinds.contains("moving_head")
        let retro = kinds == ["retro"]
        let projector = kinds == ["gobo"]
        // Belka LED pionowo (u533): pochylenie obraca belkę wokół jej osi (w pionie).
        let upright = fixtures.allSatisfy { FixtureAim.kind($0.params["type"]?.string) == "bar" && ["upright", "stand"].contains(FixtureAim.mount($0.params)) }
        // Portman P2 EVO (u439) się nie pochyla (kręgosłup na podstawie albo w uchwycie) — bez suwaka, gdy jest wśród zaznaczonych.
        // Panele Matrix bez pałąka (u534) — bez pochylenia.
        let wallTilt = fixtures.contains { SceneStructures.Matrix3ww.wall($0, entry($0)) != nil }
        let fixedTilt = fixtures.contains {
            FixtureAim.kind($0.params["type"]?.string) == "retro" && SceneStructures.portman(entry($0)) == "p2"
        }
        let ids = Set(fixtures.map(\.id))
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(fixtures.count > 1 ? "Światło · \(fixtures.count) urządzeń" : "Światło", systemImage: "lightbulb")
                    .font(.caption.weight(.semibold))
                Spacer()
                Toggle("Świeci", isOn: Binding(get: { light.on }, set: { v in store.setFixtureLight(ids, finished: true) { $0.on = v } }))
                    .toggleStyle(.checkbox)
                    .controlSize(.small)
            }
            if !store.lighting.on {
                HStack(spacing: 4) {
                    Text("Światła w widoku są wyłączone.").font(.caption2).foregroundStyle(.secondary)
                    Button("Włącz światła") {
                        var next = store.lighting
                        next.on = true
                        store.setLighting(next)
                    }
                    .buttonStyle(.link)
                    .controlSize(.small)
                }
            }
            Text("Kolor").font(.caption2).foregroundStyle(.secondary)
            HStack(spacing: 4) {
                ForEach(SceneLights.colors) { c in
                    Button { store.setFixtureLight(ids, finished: true) { $0.color = c.hex } } label: {
                        Circle()
                            .fill(Color(nsColor: NSColor(hex: c.hex) ?? .white))
                            .frame(width: 15, height: 15)
                            .overlay(Circle().stroke(light.color == c.hex ? Color.accentColor : Color.primary.opacity(0.25),
                                                     lineWidth: light.color == c.hex ? 2 : 1))
                    }
                    .buttonStyle(.plain)
                    .help(c.label)
                }
                ColorPicker("Dowolny kolor", selection: Binding(get: { Color(nsColor: NSColor(hex: light.color) ?? .white) }, set: { v in
                    store.setFixtureLight(ids, finished: false) { $0.color = NSColor(v).hexString }
                    // Jeden krok cofania na całe wybieranie koloru (próbnik zmienia kolor na bieżąco).
                    colorCommit?.cancel()
                    colorCommit = Task { @MainActor in
                        try? await Task.sleep(nanoseconds: 600_000_000)
                        guard !Task.isCancelled else { return }
                        store.finishFixtureLight()
                    }
                }), supportsOpacity: false)
                .labelsHidden()
                .help("Dowolny kolor")
            }
            slider("Jasność", light.level, 0...100, unit: "%", path: \.level)
            slider("Kąt świecenia", light.beam, SceneLights.beamRange, unit: "°", path: \.beam,
                   help: "Pełny kąt stożka światła — wąski snop (spot) albo szeroka plama (wash).")
            if fixedTilt {
                Text("Portman P2 EVO się nie pochyla — świeci przodem do przodu; kierunek ustawisz obrotem elementu.")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else if wallTilt {
                Text("Panele bez pałąka się nie pochylają — kierunek ustawisz obrotem elementu.")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                slider(upright ? "Obrót belki" : pars ? "Pochylenie" : "Pochylenie głowicy", light.aim.tilt,
                       FixtureAim.tiltRange(pars ? "par" : "moving_head"), unit: "°", path: \.aim.tilt,
                       help: upright ? "0° — soczewkami przed siebie, dodatnie — w lewo (wokół osi belki)."
                           : retro ? "0° — przodem przed siebie, dodatnie — front w górę (wisząca — w dół)."
                           : projector ? "0° — obiektywem poziomo przed siebie, dodatnie — w górę (wiszący — w dół)."
                           : pars ? "0° — przodem w górę (wiszący — w dół), 90° — przodem do przodu urządzenia."
                           : "0° — poziomo przed siebie, 90° — pionowo w górę (wisząca — w dół).")
            }
            if heads {
                slider("Obrót głowicy", light.aim.pan, FixtureAim.panRange("moving_head"), unit: "°", path: \.aim.pan,
                       help: "Obrót jarzma wokół pionu: 0° — przód urządzenia, dodatnie — w lewo.")
            }
            // Gobo (u423): tylko gdy wszystkie zaznaczone to głowy spot / beam (jedna soczewka).
            if fixtures.allSatisfy({ SceneGobos.capable($0.params["type"]?.string, look: SceneStructures.look(entry($0))) }) {
                goboFields(ids, gobo: SceneGobos.gobo(fixtures[0], entry(fixtures[0])))
            }
        }
        .disabled(!store.canEdit)
        .padding(8)
        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
    }

    private func entry(_ item: SceneItem) -> SceneCatalogEntry? { item.equipmentId.flatMap { store.catalog[$0]?.catalog } }

    /// Podglądy wzorów gobo (obraz tarczy według klucza i negatywu).
    @MainActor private static var previews: [String: CGImage] = [:]

    private func preview(_ key: String, invert: Bool) -> CGImage? {
        let cacheKey = "\(key)|\(invert)"
        if let cached = Self.previews[cacheKey] { return cached }
        let file = SceneGobos.file(key).flatMap { store.graphicImages[$0] }
        guard let base = SceneGobos.image(key, file: file) else { return nil }
        var made = base
        if invert, let bitmap = SceneGobos.bitmap(base) {
            let n = SceneGobos.side
            let c = Double(n) / 2, r2 = pow(c * 0.98, 2)
            var pixels = bitmap.pixels
            for y in 0..<n {
                for x in 0..<n {
                    let inside = pow(Double(x) + 0.5 - c, 2) + pow(Double(y) + 0.5 - c, 2) <= r2
                    pixels[y * n + x] = inside ? 255 - pixels[y * n + x] : 0
                }
            }
            if let provider = CGDataProvider(data: Data(pixels) as CFData),
               let image = CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(),
                                   bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: provider, decode: nil,
                                   shouldInterpolate: true, intent: .defaultIntent) {
                made = image
            }
        }
        if file != nil || SceneGobos.pattern(key) != nil { Self.previews[cacheKey] = made }
        return made
    }

    /// Gobo (u423): wzór (podglądy tarcz), własne gobo z pliku, obrót tarczy i negatyw — jak w CRM.
    private func goboFields(_ ids: Set<String>, gobo: FixtureGobo?) -> some View {
        var options: [(key: String?, label: String)] = [(nil, "Bez gobo")]
        for pattern in SceneGobos.patterns { options.append((pattern.id, pattern.label)) }
        if let own = gobo.flatMap({ SceneGobos.file($0.key) }) { options.append((own, "Własne gobo")) }
        return VStack(alignment: .leading, spacing: 4) {
            Divider()
            Label("Gobo", systemImage: "camera.aperture").font(.caption2).foregroundStyle(.secondary)
            HStack(spacing: 4) {
                ForEach(options, id: \.label) { option in
                    let on = gobo?.key == option.key
                    Button {
                        store.setFixtureGobo(ids, finished: true) { current in
                            current = option.key.map { FixtureGobo(key: $0, angle: gobo?.angle ?? 0, invert: gobo?.invert ?? false) }
                        }
                    } label: {
                        Group {
                            if let key = option.key, let image = preview(key, invert: gobo?.invert ?? false) {
                                Image(decorative: image, scale: 1).resizable().interpolation(.high)
                            } else {
                                Text("Bez").font(.system(size: 8)).foregroundStyle(.white.opacity(0.7))
                            }
                        }
                        .frame(width: 24, height: 24)
                        .background(Color.black, in: Circle())
                        .clipShape(Circle())
                        .overlay(Circle().stroke(on ? Color.accentColor : Color.primary.opacity(0.25), lineWidth: on ? 2 : 1))
                    }
                    .buttonStyle(.plain)
                    .help(option.label)
                }
                Button("Własne…") { store.chooseGobo(ids) }
                    .controlSize(.small)
                    .help("Obraz tarczy albo logo: jasne przepuszcza światło, ciemne zatrzymuje.")
            }
            if let gobo {
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        Text("Obrót gobo").font(.caption2).foregroundStyle(.secondary)
                        Spacer()
                        Text("\(Int(gobo.angle.rounded()))°").font(.caption.monospacedDigit())
                    }
                    Slider(value: Binding(get: { gobo.angle }, set: { v in
                        store.setFixtureGobo(ids, finished: false) { $0?.angle = v.rounded() }
                    }), in: -180...180, step: 1) { editing in
                        if !editing { store.finishFixtureLight() }
                    }
                    .controlSize(.small)
                }
                Toggle("Negatyw", isOn: Binding(get: { gobo.invert }, set: { v in store.setFixtureGobo(ids, finished: true) { $0?.invert = v } }))
                    .toggleStyle(.checkbox)
                    .controlSize(.small)
                    .help("Negatyw: światło przechodzi tam, gdzie tarcza jest ciemna (np. logo czarne na białym tle → jasne logo).")
            }
            Text("Wzory są poglądowe. Tarczę urządzenia albo logo wgraj jako własne gobo. Gobo widać przy włączonych światłach — na podłodze, ścianach i bryłach.")
                .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Suwak na żywo (scena zmienia się przy przeciąganiu), krok cofania po puszczeniu.
    private func slider(_ title: String, _ value: Double, _ range: ClosedRange<Double>, unit: String,
                        path: WritableKeyPath<FixtureLight, Double>, help: String? = nil) -> some View {
        let ids = self.ids
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(title).font(.caption2).foregroundStyle(.secondary)
                Spacer()
                Text("\(Int(value.rounded()))\(unit)").font(.caption.monospacedDigit())
            }
            Slider(value: Binding(get: { value }, set: { v in
                store.setFixtureLight(ids, finished: false) { $0[keyPath: path] = v.rounded() }
            }), in: range, step: 1) { editing in
                if !editing { store.finishFixtureLight() }
            }
            .controlSize(.small)
        }
        .help(help ?? "")
    }
}
