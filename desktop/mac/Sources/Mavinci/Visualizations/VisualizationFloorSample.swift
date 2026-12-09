import AppKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

// Podłoga ze zdjęcia (u407; jak `FloorSurface.tsx` w CRM): wybór podłogi sali (panel „Sala”) i nawierzchni parkietu (panel
// parkietu) — rodzaj (deski, płytki, wykładzina, beton albo „Ze zdjęcia”), kolor wzoru, a ze zdjęcia: próbka i jej wymiar na
// podłodze. Próbkę wycina się ze zdjęcia w oknie „Próbka podłogi”: zaznaczenie na zdjęciu (przeciągnij — nowe, w środku —
// przesuń, złoty narożnik — rozmiar, „Kwadrat”), obrót o 90°, szerokość próbki na podłodze w metrach (długość z proporcji
// zaznaczenia — bez rozciągania) i podgląd 3 × 3. Próbka idzie do magazynu wizualizacji jak grafiki ekranów (PNG do 1024 px).
// Od u411: zdjęcie upuszcza się na okno (albo wybiera), a po wczytaniu jest kwadrat 1 × 1 m — ustawia się go na fragmencie zdjęcia,
// który na podłodze ma metr kwadratowy (inny wymiar — w polu boku).

/// Próbka gotowa do wysłania: PNG, wymiar na podłodze i średni kolor (`#rrggbb`).
struct FloorSampleResult {
    let png: Data
    let tile: SceneFloorTile
    let color: String
}

enum FloorSampleImage {
    /// Zdjęcie z pliku (orientacja z EXIF, najdłuższy bok do 2048 px); `nil` — plik nie jest obrazem.
    static func load(_ url: URL) -> CGImage? {
        guard let png = SceneGraphicFile.preparedPNG(url, maxPixels: 2048) else { return nil }
        return SceneGraphicFile.image(png)
    }

    /// Obraz obrócony o 90° w prawo.
    static func rotated(_ image: CGImage) -> CGImage? {
        let w = image.width, h = image.height
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: h, height: w, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        // Układ CGContext ma początek na dole: obrót o −90° wokół początku i przesunięcie w górę o szerokość obrazu.
        ctx.translateBy(x: 0, y: CGFloat(w))
        ctx.rotate(by: -.pi / 2)
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        return ctx.makeImage()
    }

    /// Wycięta próbka (prostokąt w pikselach obrazu, początek u góry) zmniejszona do `SceneFloor.sampleMaxPixels`: PNG i średni kolor.
    static func sample(_ image: CGImage, rect: CGRect) -> (png: Data, color: String)? {
        guard let cut = image.cropping(to: rect.integral) else { return nil }
        let scale = min(1, Double(SceneFloor.sampleMaxPixels) / Double(max(cut.width, cut.height)))
        let w = max(1, Int((Double(cut.width) * scale).rounded())), h = max(1, Int((Double(cut.height) * scale).rounded()))
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(cut, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let small = ctx.makeImage() else { return nil }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, small, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return (output as Data, average(small))
    }

    /// Średni kolor obrazu (`#rrggbb`) — podłoga na czas wczytywania próbki i kolor płyty parkietu.
    static func average(_ image: CGImage) -> String {
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return FloorKind.photo.color }
        ctx.interpolationQuality = .medium
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        guard let data = ctx.data else { return FloorKind.photo.color }
        let pixel = data.bindMemory(to: UInt8.self, capacity: 4)
        return String(format: "#%02x%02x%02x", pixel[0], pixel[1], pixel[2])
    }
}

/// Okno „Próbka podłogi”: zdjęcie, zaznaczenie próbki, obrót, wymiar na podłodze i podgląd powtórzenia.
struct FloorSampleSheet: View {
    /// Wynik (`nil` — anulowane).
    let done: (FloorSampleResult?) -> Void
    @State private var photo: CGImage?
    /// Zaznaczenie w pikselach zdjęcia (początek u góry).
    @State private var rect: CGRect?
    @State private var square = true
    @State private var width = 1.0
    /// Plik przeciągany nad oknem (podświetlenie strefy upuszczania).
    @State private var over = false
    @State private var drag: (mode: Int, start: CGPoint, from: CGRect)?
    @State private var error: String?
    @Environment(\.crmTheme) private var theme

    private static let view = CGSize(width: 620, height: 380)
    private static let preview: CGFloat = 150
    private static let handle: CGFloat = 10

    private var length: Double {
        guard let rect, rect.width > 0 else { return 0 }
        return width * Double(rect.height / rect.width)
    }

    /// Wymiar próbki na podłodze i zaznaczenia w pikselach.
    private var summary: String {
        var text = "Próbka na podłodze: \(metres(width)) × \(metres(length)) m (długość z proporcji zaznaczenia"
        if let rect { text += ", \(Int(rect.width)) × \(Int(rect.height)) px" }
        return text + ")."
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Próbka podłogi").font(.title3.weight(.light))
            if let photo {
                photoView(photo)
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(theme.accent, lineWidth: over ? 2 : 0))
                    .dropDestination(for: URL.self) { urls, _ in drop(urls) } isTargeted: { over = $0 }
            } else {
                dropZone
            }
            Text("Ustaw złoty kwadrat na fragmencie zdjęcia, który na podłodze ma 1 × 1 m (np. metr kwadratowy wykładziny, panel parkietu "
                 + "modułowego) — wizualizator powieli go na całym obszarze podłogi. Zdjęcie najlepiej z góry. W środku — przesuń, złoty "
                 + "narożnik — rozmiar, przeciągnij obok — nowe zaznaczenie. Inny wymiar (np. płytka 60 cm) — wpisz bok poniżej. Inne zdjęcie — "
                 + "upuść je na okno.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if let photo {
                HStack(alignment: .top, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Button { rotate(photo) } label: { Label("Obróć o 90°", systemImage: "rotate.right") }
                            Button { choose() } label: { Label("Inne zdjęcie…", systemImage: "photo") }
                            Toggle("Kwadrat", isOn: Binding(get: { square }, set: { on in
                                square = on
                                if on, let rect { self.rect = limit(CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: rect.width)) }
                            }))
                        }
                        HStack {
                            Text(square ? "Bok kwadratu na podłodze [m] (1 — metr kwadratowy)" : "Szerokość zaznaczenia na podłodze [m]").font(.caption)
                            TextField("Szerokość", value: $width, format: .number.precision(.fractionLength(0...3)))
                                .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 70)
                                .numberStepper($width, step: 0.01, in: SceneFloor.tileLimits.min...SceneFloor.tileLimits.max)
                        }
                        Text(summary).font(.caption).foregroundStyle(.secondary)
                    }
                    VStack(spacing: 4) {
                        previewTiles(photo).frame(width: Self.preview, height: Self.preview).clipShape(RoundedRectangle(cornerRadius: 6))
                        Text("Powtórzenie 3 × 3").font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
            if let error { Text(error).font(.caption).foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Anuluj") { done(nil) }.keyboardShortcut(.cancelAction)
                Button("Użyj próbki") { finish() }.keyboardShortcut(.defaultAction).disabled(photo == nil || rect == nil)
            }
        }
        .padding(20)
        .frame(width: Self.view.width + 40)
    }

    /// Strefa upuszczania zdjęcia (kliknięcie — wybór pliku).
    private var dropZone: some View {
        VStack(spacing: 6) {
            Image(systemName: "photo.badge.plus").font(.title2).foregroundStyle(theme.accent)
            Text("Przeciągnij tu zdjęcie podłogi").font(.callout)
            Text("lub kliknij · JPG, PNG, HEIC").font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, minHeight: 180)
        .background(RoundedRectangle(cornerRadius: 12).fill(theme.accent.opacity(over ? 0.12 : 0.03)))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(theme.accent.opacity(over ? 1 : 0.4), style: StrokeStyle(lineWidth: 1, dash: [5, 4])))
        .contentShape(Rectangle())
        .onTapGesture { choose() }
        .dropDestination(for: URL.self) { urls, _ in drop(urls) } isTargeted: { over = $0 }
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("Przeciągnij tu zdjęcie podłogi albo kliknij, żeby wybrać plik")
    }

    // MARK: Zdjęcie z zaznaczeniem

    /// Skala zdjęcia w oknie i jego przesunięcie (zdjęcie wpasowane, wyśrodkowane).
    private func fit(_ photo: CGImage) -> (scale: CGFloat, x: CGFloat, y: CGFloat) {
        let s = min(Self.view.width / CGFloat(photo.width), Self.view.height / CGFloat(photo.height))
        return (s, (Self.view.width - CGFloat(photo.width) * s) / 2, (Self.view.height - CGFloat(photo.height) * s) / 2)
    }

    private func photoView(_ photo: CGImage) -> some View {
        let f = fit(photo)
        return ZStack(alignment: .topLeading) {
            Color.black.opacity(0.85)
            Image(decorative: photo, scale: 1).resizable().interpolation(.high)
                .frame(width: CGFloat(photo.width) * f.scale, height: CGFloat(photo.height) * f.scale)
                .offset(x: f.x, y: f.y)
            if let rect {
                let r = CGRect(x: f.x + rect.minX * f.scale, y: f.y + rect.minY * f.scale, width: rect.width * f.scale, height: rect.height * f.scale)
                Path { p in
                    p.addRect(CGRect(origin: .zero, size: Self.view))
                    p.addRect(r)
                }
                .fill(Color.black.opacity(0.55), style: FillStyle(eoFill: true))
                Rectangle().stroke(theme.accent, lineWidth: 2).frame(width: r.width, height: r.height).offset(x: r.minX, y: r.minY)
                Rectangle().fill(theme.accent).frame(width: Self.handle, height: Self.handle)
                    .offset(x: r.maxX - Self.handle / 2, y: r.maxY - Self.handle / 2)
                // Wymiar zaznaczenia na podłodze: „1 m²” (kwadrat 1 × 1 m) albo „0,6 × 0,6 m”.
                Text(areaLabel).font(.system(size: 13, weight: .semibold)).foregroundStyle(theme.accent)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color.black.opacity(0.7), in: RoundedRectangle(cornerRadius: 4))
                    .fixedSize()
                    .position(x: r.midX, y: r.midY)
            }
        }
        .frame(width: Self.view.width, height: Self.view.height)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 0).onChanged { value in dragged(value, photo) }.onEnded { _ in drag = nil })
        .accessibilityLabel("Zdjęcie podłogi — zaznacz próbkę")
    }

    /// Punkt okna → piksel zdjęcia.
    private func toPhoto(_ point: CGPoint, _ photo: CGImage) -> CGPoint {
        let f = fit(photo)
        return CGPoint(x: (point.x - f.x) / f.scale, y: (point.y - f.y) / f.scale)
    }

    /// Zaznaczenie w granicach zdjęcia (co najmniej 8 px; „Kwadrat” — równe boki).
    private func limit(_ r: CGRect) -> CGRect {
        guard let photo else { return r }
        let maxW = CGFloat(photo.width), maxH = CGFloat(photo.height)
        var w = min(max(r.width, 8), maxW), h = min(max(square ? w : r.height, 8), maxH)
        if square { w = min(w, h); h = w }
        let x = min(max(r.minX, 0), maxW - w), y = min(max(r.minY, 0), maxH - h)
        return CGRect(x: x.rounded(), y: y.rounded(), width: w.rounded(), height: h.rounded())
    }

    private func dragged(_ value: DragGesture.Value, _ photo: CGImage) {
        let p = toPhoto(value.location, photo)
        if drag == nil {
            let start = toPhoto(value.startLocation, photo)
            let near = Self.handle / fit(photo).scale
            if let rect, abs(start.x - rect.maxX) < near, abs(start.y - rect.maxY) < near {
                drag = (1, start, rect)
            } else if let rect, rect.contains(start) {
                drag = (0, start, rect)
            } else {
                drag = (2, start, CGRect(origin: start, size: .zero))
            }
        }
        guard let d = drag else { return }
        let dx = p.x - d.start.x, dy = p.y - d.start.y
        switch d.mode {
        case 0: rect = limit(d.from.offsetBy(dx: dx, dy: dy))
        case 1: rect = limit(CGRect(x: d.from.minX, y: d.from.minY, width: d.from.width + dx, height: d.from.height + dy))
        default: rect = limit(CGRect(x: min(d.start.x, p.x), y: min(d.start.y, p.y), width: abs(dx), height: abs(dy)))
        }
    }

    /// Podgląd: próbka powtórzona 3 razy w poprzek (i w dół do wypełnienia).
    private func previewTiles(_ photo: CGImage) -> some View {
        Canvas { context, size in
            guard let rect, rect.width > 1, rect.height > 1, let cut = photo.cropping(to: rect.integral) else { return }
            let cell = size.width / 3, height = cell * rect.height / rect.width
            let image = Image(decorative: cut, scale: 1)
            var row: CGFloat = 0
            while row < size.height {
                for column in 0..<3 {
                    context.draw(image, in: CGRect(x: CGFloat(column) * cell, y: row, width: cell, height: height))
                }
                row += height
            }
        }
        .background(Color.black.opacity(0.85))
    }

    // MARK: Akcje

    /// Wymiar zaznaczenia na podłodze na zdjęciu.
    private var areaLabel: String {
        square && abs(width - 1) < 1e-9 ? "1 m²" : "\(metres(width)) × \(metres(length)) m"
    }

    private func choose() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.image]
        panel.message = "Zdjęcie podłogi · najlepiej zrobione z góry"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        load(url)
    }

    /// Plik upuszczony na okno (pierwszy, który jest obrazem).
    private func drop(_ urls: [URL]) -> Bool {
        guard let url = urls.first(where: { $0.isFileURL }) else { return false }
        load(url)
        return true
    }

    private func load(_ url: URL) {
        guard let image = FloorSampleImage.load(url) else {
            error = "„\(url.lastPathComponent)” nie jest zdjęciem."
            return
        }
        error = nil
        photo = image
        let side = (Double(min(image.width, image.height)) * 0.4).rounded()
        rect = CGRect(x: ((Double(image.width) - side) / 2).rounded(), y: ((Double(image.height) - side) / 2).rounded(), width: side, height: side)
    }

    private func rotate(_ image: CGImage) {
        guard let turned = FloorSampleImage.rotated(image) else { return }
        // Zaznaczenie obraca się razem ze zdjęciem (o 90° w prawo).
        if let r = rect { rect = CGRect(x: CGFloat(image.height) - r.maxY, y: r.minX, width: r.height, height: r.width) }
        photo = turned
    }

    private func finish() {
        guard let photo, let rect else { return }
        let limits = SceneFloor.tileLimits
        guard (limits.min...limits.max).contains(width), (limits.min...limits.max).contains(length) else {
            error = "Wymiar próbki na podłodze od \(metres(limits.min)) do \(metres(limits.max)) m."
            return
        }
        guard let made = FloorSampleImage.sample(photo, rect: rect) else {
            error = "Nie udało się przygotować próbki."
            return
        }
        done(FloorSampleResult(png: made.png, tile: SceneFloorTile(x: (width * 1000).rounded() / 1000, y: (length * 1000).rounded() / 1000),
                               color: made.color))
    }

    private func metres(_ value: Double) -> String {
        String(format: "%g", (value * 1000).rounded() / 1000).replacingOccurrences(of: ".", with: ",")
    }
}

/// Wybór podłogi (sala albo nawierzchnia parkietu): rodzaj, kolor wzoru, a ze zdjęcia — miniatura próbki, jej wymiar na podłodze
/// (do poprawienia bez wycinania od nowa) i „Zmień próbkę…”.
struct FloorSurfacePicker: View {
    let title: String
    /// Opis braku podłogi („Nieopisana (jasna)”, „Bez nawierzchni (strefa na rzucie)”).
    let none: String
    let value: SceneFloor?
    let canEdit: Bool
    /// Obraz próbki do miniatury (`nil` — jeszcze nie wczytany).
    let sampleImage: CGImage?
    let hint: String
    let set: (SceneFloor?) -> Void
    /// Zapis próbki (PNG) w magazynie wizualizacji — ścieżka albo `nil` (błąd w pasku).
    let upload: (Data) async -> String?
    @State private var sheet = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Picker(title, selection: Binding(get: { value?.kind }, set: { (kind: FloorKind?) in
                    if kind == .photo { sheet = true } else { set(kind.map { SceneFloor(kind: $0) }) }
                })) {
                    Text(none).tag(FloorKind?.none)
                    ForEach(FloorKind.allCases) { Text($0.label).tag(FloorKind?.some($0)) }
                }
                .disabled(!canEdit)
                if let value, value.kind != .photo {
                    ColorPicker("\(title) — kolor", selection: Binding(get: {
                        Color(nsColor: NSColor(hex: value.resolvedColor) ?? .white)
                    }, set: { color in
                        let hex = NSColor(color).hexString
                        if hex != value.resolvedColor { set(SceneFloor(kind: value.kind, color: hex)) }
                    }), supportsOpacity: false)
                    .labelsHidden()
                    .disabled(!canEdit)
                }
            }
            if let value, let sample = value.sample {
                HStack(alignment: .top, spacing: 8) {
                    Group {
                        if let sampleImage {
                            Image(decorative: sampleImage, scale: 1).resizable().scaledToFill()
                        } else {
                            Color(nsColor: NSColor(hex: value.resolvedColor) ?? .gray)
                        }
                    }
                    .frame(width: 48, height: 48)
                    .clipShape(RoundedRectangle(cornerRadius: 4))
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            tileField("Wzdłuż [m]", sample.tile.x) { x in SceneFloorTile(x: x, y: sample.tile.y) }
                            tileField("W poprzek [m]", sample.tile.y) { y in SceneFloorTile(x: sample.tile.x, y: y) }
                        }
                        if canEdit { Button("Zmień próbkę…") { sheet = true }.buttonStyle(.link).font(.caption) }
                    }
                }
            }
            Text(hint).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .sheet(isPresented: $sheet) {
            FloorSampleSheet { result in
                sheet = false
                guard let result else { return }
                Task {
                    if let path = await upload(result.png) {
                        set(SceneFloor(kind: .photo, color: result.color, image: path, tile: result.tile))
                    }
                }
            }
        }
    }

    /// Pole wymiaru próbki — zmiana w zakresie `SceneFloor.tileLimits`.
    private func tileField(_ label: String, _ current: Double, _ tile: @escaping (Double) -> SceneFloorTile) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(.secondary)
            let binding = Binding(get: { current }, set: { (v: Double) in
                guard var floor = value, (SceneFloor.tileLimits.min...SceneFloor.tileLimits.max).contains(v) else { return }
                floor.tile = tile((v * 1000).rounded() / 1000)
                set(floor)
            })
            TextField(label, value: binding, format: .number.precision(.fractionLength(0...3)))
            .textFieldStyle(.roundedBorder).labelsHidden().frame(width: 70).disabled(!canEdit)
            .numberStepper(binding, step: 0.01, in: SceneFloor.tileLimits.min...SceneFloor.tileLimits.max, disabled: !canEdit)
        }
    }
}
