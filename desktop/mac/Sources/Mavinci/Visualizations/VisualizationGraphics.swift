import AppKit
import AVFoundation
import CryptoKit
import ImageIO
import UniformTypeIdentifiers

// Grafika na froncie ekranu LED, telewizora albo ścianki (u398; jak `uploadVisualizationGraphic` w `visualizationsApi.ts`
// i obraz na froncie w `sceneGl.ts`): plik z dysku → PNG do 1920 px na czarnym tle (przezroczystość jak wyłączony ekran),
// zapis przez serwer CRM (`op=graphic`), podgląd w scenie przycięty do proporcji frontu („cover”, bez rozciągania).

enum SceneGraphicFile {
    /// PNG do wysłania (najdłuższy bok do `maxPixels`, bez przezroczystości); `nil` — plik nie jest obrazem.
    static func preparedPNG(_ url: URL, maxPixels: Int = SceneGraphics.maxPixels) -> Data? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ]
        guard let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return png(picture)
    }

    /// PNG z obrazu na czarnym tle (bez przezroczystości) — grafika albo klatka wideo; `nil` — pusty obraz.
    static func png(_ picture: CGImage) -> Data? {
        guard picture.width > 0, picture.height > 0,
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: picture.width, height: picture.height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        let rect = CGRect(x: 0, y: 0, width: picture.width, height: picture.height)
        context.setFillColor(CGColor(gray: 0, alpha: 1))
        context.fill(rect)
        context.draw(picture, in: rect)
        guard let flat = context.makeImage() else { return nil }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, flat, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }

    /// Obraz z danych PNG (wysłana grafika albo pobrana z magazynu wizualizacji).
    static func image(_ data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }

    /// Wycinek obrazu wypełniający front o proporcjach `aspect` (szerokość / wysokość) — jak „cover”, bez rozciągania.
    static func cover(_ image: CGImage, aspect: Double) -> CGImage {
        let w = Double(image.width), h = Double(image.height)
        guard w > 0, h > 0, aspect > 0, aspect.isFinite else { return image }
        let rect: CGRect
        if w / h > aspect {
            let cut = max(1, (h * aspect).rounded())
            rect = CGRect(x: ((w - cut) / 2).rounded(), y: 0, width: cut, height: h)
        } else {
            let cut = max(1, (w / aspect).rounded())
            rect = CGRect(x: 0, y: ((h - cut) / 2).rounded(), width: w, height: cut)
        }
        return image.cropping(to: rect) ?? image
    }
}

/// Wideo na ekranie LED albo telewizorze (u422, jak `uploadVisualizationVideo` w CRM): klatka (sekunda filmu, krótszy — jego
/// trzecia część) jako grafika ekranu, skrót treści (SHA-256, pierwsze 16 znaków) do ścieżki `wideo/<skrót>.mp4`.
enum SceneVideoFile {
    /// Klatka wideo (do 1920 px) z obrotem z pliku; błąd — plik bez obrazu albo nieodtwarzany.
    static func poster(_ url: URL, maxPixels: Int = SceneGraphics.maxPixels) async throws -> CGImage {
        let asset = AVURLAsset(url: url)
        let tracks = try await asset.loadTracks(withMediaType: .video)
        guard !tracks.isEmpty else {
            throw NativeFailure(status: 415, message: "„\(url.lastPathComponent)” nie ma obrazu wideo.", fieldErrors: [:])
        }
        let duration = try await asset.load(.duration).seconds
        let at = duration.isFinite && duration > 3 * SceneGraphics.posterSeconds ? SceneGraphics.posterSeconds : max(0, (duration.isFinite ? duration : 0) / 3)
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: maxPixels, height: maxPixels)
        generator.requestedTimeToleranceBefore = CMTime(seconds: 0.5, preferredTimescale: 600)
        generator.requestedTimeToleranceAfter = CMTime(seconds: 0.5, preferredTimescale: 600)
        let (image, _) = try await generator.image(at: CMTime(seconds: at, preferredTimescale: 600))
        return image
    }

    /// Skrót treści pliku: pierwsze 8 bajtów SHA-256 szesnastkowo (jak w CRM); `nil` — pliku nie da się przeczytać.
    static func hash(_ url: URL) -> String? {
        guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else { return nil }
        return SHA256.hash(data: data).prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    /// Rozmiar pliku [B]; `nil` — brak pliku.
    static func size(_ url: URL) -> Int? {
        (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize
    }

    /// Wideo do wgrania: MP4, MOV i inne filmy (rozszerzenie albo typ pliku) — przed wysłaniem kompresowane (u494).
    static func isVideo(_ url: URL) -> Bool {
        if ["mp4", "m4v", "mov"].contains(url.pathExtension.lowercased()) { return true }
        guard let type = (try? url.resourceValues(forKeys: [.contentTypeKey]))?.contentType else { return false }
        return type.conforms(to: .movie)
    }

    // MARK: Kompresja (u494)

    /// Wideo do wysłania bez zmian: MP4 / M4V z H.264, dłuższy bok do 1920 px, do 60 MB.
    static func ready(_ url: URL, size: Int) async -> Bool {
        guard ["mp4", "m4v"].contains(url.pathExtension.lowercased()), size <= SceneGraphics.videoPassBytes else { return false }
        let asset = AVURLAsset(url: url)
        guard let track = try? await asset.loadTracks(withMediaType: .video).first,
              let loaded = try? await track.load(.naturalSize, .formatDescriptions) else { return false }
        let (natural, formats) = loaded
        guard max(abs(natural.width), abs(natural.height)) <= CGFloat(SceneGraphics.maxPixels) else { return false }
        return !formats.isEmpty && formats.allSatisfy { CMFormatDescriptionGetMediaSubType($0) == kCMVideoCodecType_H264 }
    }

    /// Kompresja filmu (MOV, ProRes, HEVC, 4K…) do MP4 z H.264: dłuższy bok do 1920 px, do 30 klatek/s, bez dźwięku, przepływność
    /// z `SceneGraphics.videoBitrate` — plik tymczasowy do wysłania (usuwa go wywołujący). `progress` — procent (0–99), z wątku tła.
    static func compress(_ url: URL, progress: @escaping @Sendable (Int) -> Void) async throws -> URL {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else {
            throw NativeFailure(status: 415, message: "„\(url.lastPathComponent)” nie ma obrazu wideo.", fieldErrors: [:])
        }
        let (natural, transform, nominal) = try await track.load(.naturalSize, .preferredTransform, .nominalFrameRate)
        let seconds = try await asset.load(.duration).seconds
        guard seconds.isFinite, seconds > 0, natural.width > 0, natural.height > 0 else {
            throw NativeFailure(status: 415, message: "Nie udało się odczytać wymiarów albo długości filmu.", fieldErrors: [:])
        }
        let scale = min(1, Double(SceneGraphics.maxPixels) / Double(max(abs(natural.width), abs(natural.height))))
        let width = max(2, Int((Double(abs(natural.width)) * scale / 2).rounded()) * 2)
        let height = max(2, Int((Double(abs(natural.height)) * scale / 2).rounded()) * 2)
        let fps = nominal > 0 ? min(Double(nominal), SceneGraphics.videoFrameRate) : SceneGraphics.videoFrameRate
        guard let bitrate = SceneGraphics.videoBitrate(width: width, height: height, fps: fps, seconds: seconds) else {
            throw NativeFailure(status: 413, message: "Film jest za długi na ekran w wizualizacji (najwyżej około 50 minut) — skróć go.", fieldErrors: [:])
        }
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else {
            throw NativeFailure(status: 415, message: "Nie udało się odczytać filmu „\(url.lastPathComponent)”.", fieldErrors: [:])
        }
        reader.add(output)
        let target = FileManager.default.temporaryDirectory.appendingPathComponent("mavinci-wideo-\(UUID().uuidString).mp4")
        let writer = try AVAssetWriter(outputURL: target, fileType: .mp4)
        // Indeks filmu na początku pliku — odtwarzanie z magazynu zaczyna się przed pobraniem całości.
        writer.shouldOptimizeForNetworkUse = true
        let compression: [String: Any] = [
            AVVideoAverageBitRateKey: bitrate,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            AVVideoMaxKeyFrameIntervalKey: max(1, Int((fps * 2).rounded())),
            AVVideoExpectedSourceFrameRateKey: max(1, Int(fps.rounded())),
        ]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoScalingModeKey: AVVideoScalingModeResizeAspect,
            AVVideoCompressionPropertiesKey: compression,
        ])
        input.expectsMediaDataInRealTime = false
        // Obrót z pliku (film z telefonu nagrany pionowo) zostaje w MP4.
        input.transform = transform
        guard writer.canAdd(input) else {
            throw NativeFailure(status: 415, message: "Nie udało się przygotować kompresji filmu.", fieldErrors: [:])
        }
        writer.add(input)
        guard reader.startReading() else {
            throw NativeFailure(status: 415, message: "Nie udało się odczytać filmu „\(url.lastPathComponent)” — \(reader.error?.localizedDescription ?? "nieznany format").", fieldErrors: [:])
        }
        guard writer.startWriting() else {
            reader.cancelReading()
            throw NativeFailure(status: 500, message: "Nie udało się zapisać skompresowanego filmu.", fieldErrors: [:])
        }
        let job = VideoCompression(reader: reader, output: output, writer: writer, input: input, seconds: seconds, fps: fps, progress: progress)
        do {
            try await job.run()
        } catch {
            try? FileManager.default.removeItem(at: target)
            throw error
        }
        return target
    }
}

/// Przebieg kompresji (`SceneVideoFile.compress`): klatki z czytnika do zapisu na kolejce tła — co druga klatka filmu 60 kl./s
/// pominięta (do 30 kl./s), procent postępu przy każdej zmianie. Stan zmieniany tylko na kolejce kompresji.
private final class VideoCompression: @unchecked Sendable {
    private let reader: AVAssetReader
    private let output: AVAssetReaderTrackOutput
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let seconds: Double
    /// Najmniejszy odstęp zapisanych klatek (z zapasem na niedokładne znaczniki czasu).
    private let step: CMTime
    private let progress: @Sendable (Int) -> Void
    private let queue = DispatchQueue(label: "pl.mavinci.visualization-video")
    private var started = false
    private var finished = false
    private var start = CMTime.zero
    private var last = CMTime.invalid
    private var percent = -1

    init(reader: AVAssetReader, output: AVAssetReaderTrackOutput, writer: AVAssetWriter, input: AVAssetWriterInput,
         seconds: Double, fps: Double, progress: @escaping @Sendable (Int) -> Void) {
        self.reader = reader
        self.output = output
        self.writer = writer
        self.input = input
        self.seconds = seconds
        self.step = CMTime(seconds: 0.9 / fps, preferredTimescale: 600_000)
        self.progress = progress
    }

    func run() async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            input.requestMediaDataWhenReady(on: queue) { self.pump(continuation) }
        }
    }

    private func failure(_ text: String) -> NativeFailure { NativeFailure(status: 415, message: text, fieldErrors: [:]) }

    private func pump(_ continuation: CheckedContinuation<Void, Error>) {
        while !finished && input.isReadyForMoreMediaData {
            guard let buffer = output.copyNextSampleBuffer() else {
                finished = true
                input.markAsFinished()
                if reader.status == .failed || !started {
                    writer.cancelWriting()
                    continuation.resume(throwing: failure(started ? "Nie udało się odczytać całego filmu — plik może być uszkodzony." : "Film nie ma klatek obrazu."))
                    return
                }
                writer.finishWriting { [self] in
                    if writer.status == .completed { continuation.resume() }
                    else { continuation.resume(throwing: failure("Nie udało się zapisać skompresowanego filmu.")) }
                }
                return
            }
            let time = CMSampleBufferGetPresentationTimeStamp(buffer)
            guard time.isValid, CMSampleBufferGetImageBuffer(buffer) != nil else { continue }
            if !started {
                writer.startSession(atSourceTime: time)
                start = time
                started = true
            }
            if last.isValid && CMTimeCompare(CMTimeSubtract(time, last), step) < 0 { continue }
            guard input.append(buffer) else {
                finished = true
                reader.cancelReading()
                writer.cancelWriting()
                continuation.resume(throwing: failure("Nie udało się skompresować filmu."))
                return
            }
            last = time
            let value = min(99, max(0, Int(CMTimeSubtract(time, start).seconds / seconds * 100)))
            if value != percent {
                percent = value
                progress(value)
            }
        }
    }
}

extension VisualizationsStore {
    /// „Wgraj wideo na ekran…” (u422): wybór filmu (Finder; od u494 także MOV i duże pliki — kompresja) i wideo na froncie ekranu.
    func chooseVideo(_ itemID: String) {
        guard canEdit else { return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.movie]
        panel.message = "Wideo na ekran · MP4, MOV… · duży plik aplikacja skompresuje do 1920 px · gra w pętli bez dźwięku, wypełni front"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        Task { await placeVideo(itemID, url: url) }
    }

    /// „Własne…” gobo (u423): wybór obrazu (Finder) — tarcza albo logo dla zaznaczonych głów spot / beam.
    func chooseGobo(_ ids: Set<String>) {
        guard canEdit else { return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.image]
        panel.message = "Własne gobo · obraz tarczy albo logo · jasne przepuszcza światło, ciemne zatrzymuje"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        Task { await placeGobo(ids, url: url) }
    }

    /// Wspólny obraz na zaznaczone ekrany (u461): wybór obrazu albo filmu (Finder) — jeden obraz na wszystkie ekrany.
    func chooseSpan(video: Bool) {
        guard canEdit else { return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = video ? [.movie] : [.image]
        panel.message = video ? "Wideo na zaznaczone ekrany · MP4, MOV… · duży plik aplikacja skompresuje do 1920 px · jeden obraz na wszystkie ekrany"
            : "Grafika na zaznaczone ekrany · obraz (JPG, PNG, HEIC…) · jeden obraz na wszystkie ekrany"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        Task { await placeSpan(url: url) }
    }

    /// „Wgraj grafikę na ekran…”: wybór pliku obrazu (Finder) i grafika na froncie elementu.
    func chooseGraphic(_ itemID: String) {
        guard canEdit else { return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.image]
        panel.message = "Grafika na ekran · obraz (JPG, PNG, HEIC…) · wypełni front, przycięta do jego proporcji"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        Task { await placeGraphic(itemID, url: url) }
    }
}

// MARK: Wzór podłogi sali (u399)

/// Wzór podłogi w edytorze (jak `floorPattern.ts` w CRM, ten sam rysunek): obraz powtarzany co `period` metrów — deski
/// 15 × 120 cm przesunięte w rzędach, płytki 60 × 60 cm z fugą 3 mm, wykładzina, beton / żywica — w kolorze podłogi.
enum SceneFloorPattern {
    /// Bok obrazu wzoru [px].
    static let pixels = 1024
    private static let tile = 0.6, grout = 0.003, plankWidth = 0.15, plankLength = 1.2

    /// Okres wzoru [m].
    static func period(_ kind: FloorKind) -> Double {
        switch kind {
        case .carpet, .photo: return 1
        case .concrete: return 4
        case .wood, .tile: return 2.4
        }
    }

    /// Liczby pseudolosowe (mulberry32, jak w CRM) — ten sam wzór przy każdym rysowaniu.
    private struct Random {
        var a: UInt32
        init(_ seed: UInt32) { a = seed }
        mutating func next() -> Double {
            a = a &+ 0x6D2B_79F5
            var t = (a ^ (a >> 15)) &* (1 | a)
            t = (t &+ ((t ^ (t >> 7)) &* (61 | t))) ^ t
            return Double(t ^ (t >> 14)) / 4_294_967_296
        }
    }

    /// Obraz wzoru (kwadrat `pixels`, powtarzalny na brzegach); `nil` — brak pamięci na obraz.
    static func image(_ floor: SceneFloor) -> CGImage? {
        let size = pixels
        let side = Double(size)
        let px = side / period(floor.kind)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let base = NSColor(hex: floor.resolvedColor)?.usingColorSpace(.sRGB) else { return nil }
        let r0 = Double(base.redComponent), g0 = Double(base.greenComponent), b0 = Double(base.blueComponent)
        func color(_ factor: Double, alpha: Double = 1, toward: (Double, Double, Double)? = nil, mix: Double = 0) -> CGColor {
            var r = r0 * factor, g = g0 * factor, b = b0 * factor
            if let toward {
                r = r * (1 - mix) + toward.0 * mix
                g = g * (1 - mix) + toward.1 * mix
                b = b * (1 - mix) + toward.2 * mix
            }
            return CGColor(srgbRed: CGFloat(min(1, r)), green: CGFloat(min(1, g)), blue: CGFloat(min(1, b)), alpha: CGFloat(alpha))
        }
        var rand = Random(0x5EED &+ UInt32(floor.kind.rawValue.count))
        func grain(_ count: Int, _ spread: Double) {
            for _ in 0..<count {
                ctx.setFillColor(color(1 + (rand.next() - 0.5) * 2 * spread))
                ctx.fill(CGRect(x: (rand.next() * side).rounded(.down), y: (rand.next() * side).rounded(.down), width: 1, height: 1))
            }
        }
        switch floor.kind {
        case .tile:
            let gap = max(2, grout * px), cell = tile * px
            ctx.setFillColor(color(1, toward: (125 / 255, 122 / 255, 116 / 255), mix: 0.55))
            ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))
            let n = Int((period(.tile) / tile).rounded())
            for i in 0..<n {
                for j in 0..<n {
                    ctx.setFillColor(color(0.965 + rand.next() * 0.07))
                    ctx.fill(CGRect(x: Double(i) * cell, y: Double(j) * cell, width: cell - gap, height: cell - gap))
                }
            }
            // Ziarno tylko na płytkach (fugi zostają gładkie).
            for _ in 0..<9000 {
                let x = (rand.next() * side).rounded(.down), y = (rand.next() * side).rounded(.down)
                if x.truncatingRemainder(dividingBy: cell) > cell - gap - 1 || y.truncatingRemainder(dividingBy: cell) > cell - gap - 1 { continue }
                ctx.setFillColor(color(1 + (rand.next() - 0.5) * 0.08, alpha: 0.6))
                ctx.fill(CGRect(x: x, y: y, width: 1, height: 1))
            }
        case .wood:
            let rows = Int((period(.wood) / plankWidth).rounded())
            let row = side / Double(rows)
            let seam = max(1.5, 0.0015 * px)
            let plank = plankLength * px
            let perRow = Int((side / plank).rounded())
            for r in 0..<rows {
                let y = Double(r) * row
                let offset = (Double(r) * 0.37).truncatingRemainder(dividingBy: 1) * plank
                for k in -1...perRow {
                    let x = offset + Double(k) * plank
                    if x >= side || x + plank <= 0 { continue }
                    // Ta sama deska po obu stronach brzegu obrazu (wzór bez szwów): odcień i słoje z numeru deski w rzędzie.
                    var own = Random(UInt32(1000 + r * 31 + ((k % perRow) + perRow) % perRow))
                    let tone = 0.86 + own.next() * 0.21
                    ctx.setFillColor(color(tone))
                    ctx.fill(CGRect(x: x, y: y, width: plank, height: row))
                    // Słoje: kilka cienkich, lekko falujących linii wzdłuż deski.
                    let lines = 3 + Int(own.next() * 4)
                    for _ in 0..<lines {
                        let gy = y + 3 + own.next() * (row - 6)
                        let wave = 1 + own.next() * 2
                        let phase = own.next() * .pi * 2
                        ctx.setStrokeColor(color(tone * (0.78 + own.next() * 0.1), alpha: 0.35))
                        ctx.setLineWidth(1)
                        ctx.beginPath()
                        for s in 0...24 {
                            let point = CGPoint(x: x + plank * Double(s) / 24, y: gy + sin(phase + Double(s) * 0.5) * wave)
                            if s == 0 { ctx.move(to: point) } else { ctx.addLine(to: point) }
                        }
                        ctx.strokePath()
                    }
                    ctx.setFillColor(color(0.6))
                    ctx.fill(CGRect(x: x, y: y, width: seam, height: row))
                }
                ctx.setFillColor(color(0.6))
                ctx.fill(CGRect(x: 0, y: y + row - seam, width: side, height: seam))
            }
        case .carpet:
            ctx.setFillColor(color(1))
            ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))
            grain(60000, 0.07)
        case .photo:
            // Ze zdjęcia (u407) — obraz próbki rysuje edytor; tu tylko średni kolor (na czas wczytywania próbki).
            ctx.setFillColor(color(1))
            ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))
        case .concrete:
            ctx.setFillColor(color(1))
            ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))
            // Beton / żywica: miękkie plamy jaśniejsze i ciemniejsze (powtórzone za brzegami), potem drobne ziarno.
            for _ in 0..<70 {
                let x = rand.next() * side, y = rand.next() * side
                let radius = (0.2 + rand.next() * 0.6) * px
                let light = rand.next() < 0.5
                let inner = CGColor(gray: light ? 1 : 0, alpha: 0.07), outer = CGColor(gray: 0, alpha: 0)
                guard let gradient = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.genericGrayGamma2_2),
                                                colors: [inner, outer] as CFArray, locations: [0, 1]) else { continue }
                for dx in [-side, 0, side] {
                    for dy in [-side, 0, side] {
                        let center = CGPoint(x: x + dx, y: y + dy)
                        ctx.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius, options: [])
                    }
                }
            }
            grain(30000, 0.05)
        }
        return ctx.makeImage()
    }
}
