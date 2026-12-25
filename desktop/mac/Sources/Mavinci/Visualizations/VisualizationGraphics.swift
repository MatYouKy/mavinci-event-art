import AppKit
import AVFoundation
import CoreImage
import CryptoKit
import ImageIO
import UniformTypeIdentifiers

// Grafika na froncie ekranu LED, telewizora albo ścianki (u398; jak `uploadVisualizationGraphic` w `visualizationsApi.ts`
// i obraz na froncie w `sceneGl.ts`): plik z dysku → PNG do 1920 px na czarnym tle (przezroczystość jak wyłączony ekran),
// zapis przez serwer CRM (`op=graphic`), podgląd w scenie przycięty do proporcji frontu („cover”, bez rozciągania).

enum SceneGraphicFile {
    /// PNG do wysłania (najdłuższy bok do `maxPixels`, bez przezroczystości); `nil` — plik nie jest obrazem. PDF z drukarni (u557,
    /// plakaty) — pierwsza strona narysowana w `maxPixels`.
    static func preparedPNG(_ url: URL, maxPixels: Int = SceneGraphics.maxPixels) -> Data? {
        if isPDF(url) { return pdfPicture(url, maxPixels: maxPixels).flatMap(png) }
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ]
        guard let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return png(picture)
    }

    /// Plik PDF (rozszerzenie albo typ pliku).
    static func isPDF(_ url: URL) -> Bool {
        url.pathExtension.lowercased() == "pdf" || (try? url.resourceValues(forKeys: [.contentTypeKey]))?.contentType?.conforms(to: .pdf) == true
    }

    /// Pierwsza strona PDF (np. plakat z drukarni 2000 × 3000 mm) jako obraz o dłuższym boku `maxPixels`, na białym tle.
    static func pdfPicture(_ url: URL, maxPixels: Int) -> CGImage? {
        guard let document = CGPDFDocument(url as CFURL), let page = document.page(at: 1) else { return nil }
        let box = page.getBoxRect(.cropBox)
        guard box.width > 0, box.height > 0 else { return nil }
        let scale = Double(maxPixels) / Double(Swift.max(box.width, box.height))
        let width = Swift.max(1, Int((Double(box.width) * scale).rounded())), height = Swift.max(1, Int((Double(box.height) * scale).rounded()))
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        context.interpolationQuality = .high
        context.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
        context.translateBy(x: -box.minX, y: -box.minY)
        context.drawPDFPage(page)
        return context.makeImage()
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

    /// Wideo do wysłania bez zmian: MP4 / M4V z H.264, dłuższy bok do `longEdge` px (domyślnie 1920; u496 — ekran LED do 3840),
    /// do 60 MB.
    static func ready(_ url: URL, size: Int, longEdge: Int = SceneGraphics.maxPixels) async -> Bool {
        guard ["mp4", "m4v"].contains(url.pathExtension.lowercased()), size <= SceneGraphics.videoPassBytes else { return false }
        let asset = AVURLAsset(url: url)
        guard let track = try? await asset.loadTracks(withMediaType: .video).first,
              let loaded = try? await track.load(.naturalSize, .formatDescriptions) else { return false }
        let (natural, formats) = loaded
        guard max(abs(natural.width), abs(natural.height)) <= CGFloat(longEdge) else { return false }
        return !formats.isEmpty && formats.allSatisfy { CMFormatDescriptionGetMediaSubType($0) == kCMVideoCodecType_H264 }
    }

    /// Kompresja filmu (MOV, ProRes, HEVC, 4K…) do MP4 z H.264: dłuższy bok do `longEdge` px (domyślnie 1920; u496 — ekran LED
    /// do 3840), do 30 klatek/s, bez dźwięku, przepływność z `SceneGraphics.videoBitrate` — plik tymczasowy do wysłania (usuwa go
    /// wywołujący). `layout` (u496, „Makieta ekranu”) — film złożony na płótnie ekranu: czarne tło, film w miejscu z ułożenia.
    /// `progress` — procent (0–99), z wątku tła.
    static func compress(_ url: URL, longEdge: Int = SceneGraphics.maxPixels, layout: SceneVideoLayout? = nil,
                         progress: @escaping @Sendable (Int) -> Void) async throws -> URL {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .video).first else {
            throw NativeFailure(status: 415, message: "„\(url.lastPathComponent)” nie ma obrazu wideo.", fieldErrors: [:])
        }
        let (natural, transform, nominal) = try await track.load(.naturalSize, .preferredTransform, .nominalFrameRate)
        let seconds = try await asset.load(.duration).seconds
        guard seconds.isFinite, seconds > 0, natural.width > 0, natural.height > 0 else {
            throw NativeFailure(status: 415, message: "Nie udało się odczytać wymiarów albo długości filmu.", fieldErrors: [:])
        }
        let scale = min(1, Double(longEdge) / Double(max(abs(natural.width), abs(natural.height))))
        let width = layout.map { max(2, $0.width / 2 * 2) } ?? max(2, Int((Double(abs(natural.width)) * scale / 2).rounded()) * 2)
        let height = layout.map { max(2, $0.height / 2 * 2) } ?? max(2, Int((Double(abs(natural.height)) * scale / 2).rounded()) * 2)
        let fps = nominal > 0 ? min(Double(nominal), SceneGraphics.videoFrameRate) : SceneGraphics.videoFrameRate
        guard let bitrate = SceneGraphics.videoBitrate(width: width, height: height, fps: fps, seconds: seconds) else {
            throw NativeFailure(status: 413, message: "Film jest za długi na ekran w wizualizacji (najwyżej około 50 minut) — skróć go.", fieldErrors: [:])
        }
        let reader = try AVAssetReader(asset: asset)
        // Ułożenie (u496): klatki w RGB — składanie na płótnie ekranu w Core Image.
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: layout == nil ? kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange : kCVPixelFormatType_32BGRA,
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
        var settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: compression,
        ]
        if layout == nil { settings[AVVideoScalingModeKey] = AVVideoScalingModeResizeAspect }
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = false
        // Obrót z pliku (film z telefonu nagrany pionowo) zostaje w MP4; przy ułożeniu — obrócony już na płótnie.
        if layout == nil { input.transform = transform }
        guard writer.canAdd(input) else {
            throw NativeFailure(status: 415, message: "Nie udało się przygotować kompresji filmu.", fieldErrors: [:])
        }
        writer.add(input)
        var composer: VideoComposer?
        if let layout {
            let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: width,
                kCVPixelBufferHeightKey as String: height,
            ])
            composer = VideoComposer(adaptor: adaptor, natural: natural, transform: transform, width: width, height: height, layout: layout)
        }
        guard reader.startReading() else {
            throw NativeFailure(status: 415, message: "Nie udało się odczytać filmu „\(url.lastPathComponent)” — \(reader.error?.localizedDescription ?? "nieznany format").", fieldErrors: [:])
        }
        guard writer.startWriting() else {
            reader.cancelReading()
            throw NativeFailure(status: 500, message: "Nie udało się zapisać skompresowanego filmu.", fieldErrors: [:])
        }
        let job = VideoCompression(reader: reader, output: output, writer: writer, input: input, composer: composer, seconds: seconds, fps: fps,
                                   progress: progress)
        do {
            try await job.run()
        } catch {
            try? FileManager.default.removeItem(at: target)
            throw error
        }
        return target
    }
}

/// Film złożony na płótnie ekranu (u496, „Makieta ekranu”): wymiary nagrania [px] i miejsce filmu (wymiary filmu po obrocie →
/// prostokąt od lewego górnego rogu płótna, jak `layoutRect` w CRM).
struct SceneVideoLayout: Sendable {
    let width: Int
    let height: Int
    let rect: @Sendable (Double, Double) -> CGRect
}

/// Składanie klatki na płótnie ekranu (u496): obrót z pliku, skala i położenie z ułożenia, czarne tło — Core Image, bez dopasowania
/// barw (wartości pikseli jak w kompresji bez ułożenia). Używane tylko na kolejce kompresji.
private final class VideoComposer: @unchecked Sendable {
    let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private let context = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull()])
    private let transform: CGAffineTransform
    private let extent: CGRect
    private let background: CIImage

    init(adaptor: AVAssetWriterInputPixelBufferAdaptor, natural: CGSize, transform: CGAffineTransform, width: Int, height: Int, layout: SceneVideoLayout) {
        let canvas = CGRect(x: 0, y: 0, width: width, height: height)
        self.adaptor = adaptor
        extent = canvas
        background = CIImage(color: CIColor(red: 0, green: 0, blue: 0)).cropped(to: canvas)
        // Obrót z pliku jest w układzie z początkiem w lewym górnym rogu, Core Image — w lewym dolnym: odbicie przed i po obrocie.
        let shown = CGRect(origin: .zero, size: natural).applying(transform)
        let displayW = abs(shown.width), displayH = abs(shown.height)
        let flipNatural = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: natural.height)
        let flipDisplay = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: displayH)
        let oriented = CGAffineTransform(a: transform.a, b: transform.b, c: transform.c, d: transform.d, tx: transform.tx - shown.minX, ty: transform.ty - shown.minY)
        let upright = flipNatural.concatenating(oriented).concatenating(flipDisplay)
        let r = layout.rect(Double(displayW), Double(displayH))
        let place = CGAffineTransform(scaleX: r.width / displayW, y: r.height / displayH)
            .concatenating(CGAffineTransform(translationX: r.minX, y: CGFloat(height) - r.minY - r.height))
        self.transform = upright.concatenating(place)
    }

    /// Klatka złożona na płótnie (bufor z puli zapisu); `nil` — brak bufora.
    func compose(_ source: CVPixelBuffer) -> CVPixelBuffer? {
        guard let pool = adaptor.pixelBufferPool else { return nil }
        var target: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &target) == kCVReturnSuccess, let target else { return nil }
        let frame = CIImage(cvPixelBuffer: source).transformed(by: transform).composited(over: background).cropped(to: extent)
        context.render(frame, to: target, bounds: extent, colorSpace: nil)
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
    /// Ułożenie na płótnie ekranu (u496); `nil` — klatki bez zmian.
    private let composer: VideoComposer?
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

    init(reader: AVAssetReader, output: AVAssetReaderTrackOutput, writer: AVAssetWriter, input: AVAssetWriterInput, composer: VideoComposer?,
         seconds: Double, fps: Double, progress: @escaping @Sendable (Int) -> Void) {
        self.reader = reader
        self.output = output
        self.writer = writer
        self.input = input
        self.composer = composer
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
            let appended: Bool
            if let composer {
                guard let source = CMSampleBufferGetImageBuffer(buffer), let frame = composer.compose(source) else {
                    finished = true
                    reader.cancelReading()
                    writer.cancelWriting()
                    continuation.resume(throwing: failure("Nie udało się ułożyć filmu na ekranie."))
                    return
                }
                appended = composer.adaptor.append(frame, withPresentationTime: time)
            } else {
                appended = input.append(buffer)
            }
            guard appended else {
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
        panel.message = "Wideo na ekran · MP4, MOV… · duży plik aplikacja skompresuje (ekran LED — do rozdzielczości ekranu) · gra w pętli bez dźwięku"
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
        panel.message = video ? "Wideo na zaznaczone ekrany · MP4, MOV… · duży plik aplikacja skompresuje (ekran LED — do rozdzielczości ekranu) · jeden obraz na wszystkie ekrany"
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
        panel.allowedContentTypes = [.image, .pdf]
        panel.message = "Grafika na ekran albo plakat · obraz (JPG, PNG, HEIC…) albo PDF z drukarni · wypełni front, przycięta do jego proporcji"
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
