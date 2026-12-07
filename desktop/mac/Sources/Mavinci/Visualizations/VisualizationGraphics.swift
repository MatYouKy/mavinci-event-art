import AppKit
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
        guard let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary), picture.width > 0, picture.height > 0,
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

extension VisualizationsStore {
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
