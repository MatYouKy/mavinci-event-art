import AppKit
import Foundation

// MARK: Dziennik zapisu wizualizacji (u561)
//
// Aplikacja na Maca nie ma narzędzi deweloperskich, a komunikat błędu zapisu był ogólny. Dziennik w
// `~/Library/Logs/Mavinci/wizualizacje.log` (wiersze JSON): zapisy sceny (rozmiar, próby, czas, wersja), ponowienia i błędy
// z odpowiedzią serwera, wgrywanie grafik i przeliczenia widoków. Bez treści sceny i bez danych logowania. Plik ponad 1 MB —
// zostaje ostatnie 512 KB. Otwiera go przycisk „Pokaż dziennik” w komunikacie o błędzie (Finder, Konsola).

enum VisualizationLog {
    static var file: URL {
        FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Logs/Mavinci/wizualizacje.log", isDirectory: false)
    }

    private static let queue = DispatchQueue(label: "pl.mavinci.visualization-log", qos: .utility)
    private static let limit = 1_048_576, keep = 524_288

    /// Wpis: zdarzenie (np. `zapis`, `zapis-blad`) i pola (liczby, teksty, wartości logiczne).
    static func write(_ event: String, _ fields: [String: Any] = [:]) {
        var entry = fields
        entry["czas"] = ISO8601DateFormatter().string(from: Date())
        entry["zdarzenie"] = event
        entry["wersja_aplikacji"] = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
        guard JSONSerialization.isValidJSONObject(entry),
              var line = try? JSONSerialization.data(withJSONObject: entry, options: [.sortedKeys, .withoutEscapingSlashes]) else { return }
        line.append(0x0A)
        let target = file
        queue.async { append(line, to: target) }
    }

    private static func append(_ line: Data, to target: URL) {
        let manager = FileManager.default
        try? manager.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let size = (try? manager.attributesOfItem(atPath: target.path))?[.size] as? Int, size > limit,
           let data = try? Data(contentsOf: target) {
            var tail = data.suffix(keep)
            if let newline = tail.firstIndex(of: 0x0A) { tail = tail[tail.index(after: newline)...] }
            try? Data(tail).write(to: target, options: .atomic)
        }
        guard manager.fileExists(atPath: target.path) else {
            try? line.write(to: target, options: .atomic)
            return
        }
        guard let handle = try? FileHandle(forWritingTo: target) else { return }
        defer { try? handle.close() }
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: line)
    }

    /// Dziennik w Finderze (pusty plik, gdy jeszcze nic nie zapisano).
    static func reveal() {
        let target = file
        queue.async {
            let manager = FileManager.default
            if !manager.fileExists(atPath: target.path) {
                try? manager.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? Data().write(to: target)
            }
            DispatchQueue.main.async { NSWorkspace.shared.activateFileViewerSelecting([target]) }
        }
    }
}
