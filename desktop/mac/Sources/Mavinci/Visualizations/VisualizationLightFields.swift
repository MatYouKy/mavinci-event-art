import AppKit
import SwiftUI

// Światło urządzenia w panelu edytora (u413, jak `VisualizationLightFields.tsx` w CRM): świeci, kolor (gotowe barwy albo
// dowolny), jasność, kąt świecenia, pochylenie i obrót głowicy (PAR — pochylenie na pałąku). Jedno urządzenie albo kilka
// zaznaczonych naraz (pokazane wartości pierwszego, zmiana — wszystkim). Suwaki i próbnik koloru zmieniają scenę na żywo,
// krok cofania — po puszczeniu suwaka (próbnik — chwilę po ostatniej zmianie).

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
            slider(pars ? "Pochylenie" : "Pochylenie głowicy", light.aim.tilt, FixtureAim.tiltRange(pars ? "par" : "moving_head"), unit: "°",
                   path: \.aim.tilt,
                   help: retro ? "0° — przodem przed siebie, dodatnie — front w górę (wisząca — w dół)."
                       : pars ? "0° — przodem w górę (wiszący — w dół), 90° — przodem do przodu urządzenia."
                       : "0° — poziomo przed siebie, 90° — pionowo w górę (wisząca — w dół).")
            if heads {
                slider("Obrót głowicy", light.aim.pan, FixtureAim.panRange("moving_head"), unit: "°", path: \.aim.pan,
                       help: "Obrót jarzma wokół pionu: 0° — przód urządzenia, dodatnie — w lewo.")
            }
        }
        .disabled(!store.canEdit)
        .padding(8)
        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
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
