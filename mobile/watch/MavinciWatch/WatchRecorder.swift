import AVFoundation
import Foundation

// MARK: Nagranie wypowiedzi na zegarku — „Stuknij i mów” (u394)
//
// Komplikacja Mavinci otwiera aplikację od razu w nagrywaniu (`mavinciwatch://nagraj`). Nagranie AAC 16 kHz mono (`.m4a`,
// ok. 4 KB na sekundę; gdy koder AAC zawiedzie — WAV) z pomiarem głośności co 0,1 s. Koniec sam: po wypowiedzi 1,6 s ciszy;
// bez wypowiedzi przez 8 s — „Nie usłyszałem”; najdłużej 90 s. Cisza liczona względem szumu tła (najcichszy poziom z ostatnich
// 4 s — w samochodzie szum jest głośniejszy), więc działa i w cichym pokoju, i w jadącym aucie. „Gotowe” kończy od razu.
// Plik idzie na serwer (`WatchCapture.sendAudio`, `POST /bridge/public/voice/audio`) — tam rozpoznanie mowy i zapis.

@MainActor
final class WatchRecorder: ObservableObject {
    enum Outcome {
        /// Nagranie z wypowiedzią do wysłania.
        case audio(URL, mime: String)
        /// Nic nie powiedziano (cisza do końca czasu na początek wypowiedzi).
        case silence
        /// Mikrofon niedostępny (brak zgody albo błąd nagrywania) — komunikat do pokazania.
        case unavailable(String)
    }

    /// Poziom głośności 0…1 (pasek na ekranie) i czas nagrania.
    @Published private(set) var level: Double = 0
    @Published private(set) var elapsed: TimeInterval = 0
    /// Słychać wypowiedź (pasek złoty zamiast szarego).
    @Published private(set) var hearing = false

    private static let tick: TimeInterval = 0.1
    private static let silenceToFinish: TimeInterval = 1.6
    private static let waitForSpeech: TimeInterval = 8
    private static let maxDuration: TimeInterval = 90
    private static let floorWindow = 40

    private var recorder: AVAudioRecorder?
    private var timer: Timer?
    private var finished: ((Outcome) -> Void)?
    private var file: URL?
    private var mime = "audio/mp4"
    private var smoothed: Float = -160
    private var recent: [Float] = []
    private var speechTime: TimeInterval = 0
    private var lastLoud: TimeInterval = 0
    /// Najgłośniej i najciszej w całym nagraniu — gdy mowa zaczęła się od razu (szum tła nieznany), rozpiętość mówi, że coś padło.
    private var peak: Float = -160
    private var lowest: Float = 0

    var isRecording: Bool { recorder != nil }

    /// Zgoda na mikrofon (pierwszy raz — pytanie systemu).
    static func permission() async -> Bool {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            return true
        case .denied:
            return false
        default:
            return await AVAudioApplication.requestRecordPermission()
        }
    }

    /// Start nagrywania; `done` — wynik po zakończeniu (samo, „Gotowe” albo „Anuluj” — wtedy bez wyniku).
    func start(_ done: @escaping (Outcome) -> Void) {
        stopTimer()
        recorder?.stop()
        recorder = nil
        finished = done
        level = 0
        elapsed = 0
        hearing = false
        smoothed = -160
        recent = []
        speechTime = 0
        lastLoud = 0
        peak = -160
        lowest = 0
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            complete(.unavailable("Nie udało się włączyć mikrofonu. Spróbuj ponownie."))
            return
        }
        let aac = FileManager.default.temporaryDirectory.appendingPathComponent("mavinci-wpis.m4a")
        let wav = FileManager.default.temporaryDirectory.appendingPathComponent("mavinci-wpis.wav")
        let attempts: [(url: URL, mime: String, settings: [String: Any])] = [
            (url: aac, mime: "audio/mp4", settings: [
                AVFormatIDKey: Int(kAudioFormatMPEG4AAC), AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 32_000, AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
            ]),
            (url: wav, mime: "audio/wav", settings: [
                AVFormatIDKey: Int(kAudioFormatLinearPCM), AVSampleRateKey: 16_000, AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false,
            ]),
        ]
        for attempt in attempts {
            try? FileManager.default.removeItem(at: attempt.url)
            guard let next = try? AVAudioRecorder(url: attempt.url, settings: attempt.settings) else { continue }
            next.isMeteringEnabled = true
            guard next.record() else { continue }
            recorder = next
            file = attempt.url
            mime = attempt.mime
            break
        }
        guard recorder != nil else {
            deactivate()
            complete(.unavailable("Nie udało się nagrać wypowiedzi. Spróbuj ponownie albo podyktuj wpis przyciskiem poniżej."))
            return
        }
        // Zegar na głównej pętli — blok biegnie w wątku głównym.
        let timer = Timer(timeInterval: Self.tick, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.measure() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    /// „Gotowe”: koniec nagrania — z wypowiedzią do wysłania, bez niej — „Nie usłyszałem”.
    func finish() {
        guard recorder != nil else { return }
        stop(send: speechTime > 0.2 || elapsed > 1.5)
    }

    /// „Anuluj”: koniec bez wysyłania.
    func cancel() {
        guard recorder != nil else { return }
        stopTimer()
        recorder?.stop()
        recorder = nil
        deactivate()
        if let file { try? FileManager.default.removeItem(at: file) }
        file = nil
        finished = nil
    }

    private func measure() {
        guard let recorder else { return }
        recorder.updateMeters()
        let power = recorder.averagePower(forChannel: 0)
        smoothed = smoothed <= -159 ? power : smoothed * 0.6 + power * 0.4
        // Czas z nagrania (nie z liczby tyknięć) — przerwa w odświeżaniu ekranu nie przesuwa liczenia ciszy.
        let now = recorder.currentTime
        let step = max(0, now - elapsed)
        elapsed = now
        recent.append(smoothed)
        if recent.count > Self.floorWindow { recent.removeFirst(recent.count - Self.floorWindow) }
        peak = max(peak, smoothed)
        lowest = min(lowest, smoothed)
        // Szum tła: najcichszy poziom z ostatnich 4 s; wypowiedź — 10 dB ponad szum (nie ciszej niż −45 dB).
        let noise = recent.min() ?? smoothed
        let loud = max(noise + 10, -45)
        let quiet = max(noise + 6, -50)
        if smoothed > loud { speechTime += step }
        if smoothed > quiet && speechTime > 0 { lastLoud = elapsed }
        hearing = smoothed > loud
        level = Double(min(1, max(0, (smoothed + 60) / 60)))
        let heard = speechTime >= 0.3
        if heard && elapsed - lastLoud >= Self.silenceToFinish {
            stop(send: true)
        } else if !heard && elapsed >= Self.waitForSpeech {
            // Bez wykrytej wypowiedzi, ale z wyraźną zmianą głośności (mowa od pierwszej chwili) — nagranie idzie do rozpoznania.
            stop(send: peak - lowest >= 15)
        } else if elapsed >= Self.maxDuration {
            stop(send: true)
        }
    }

    private func stop(send: Bool) {
        stopTimer()
        recorder?.stop()
        recorder = nil
        deactivate()
        hearing = false
        let recorded = file
        file = nil
        if send, let recorded {
            complete(.audio(recorded, mime: mime))
        } else {
            if let recorded { try? FileManager.default.removeItem(at: recorded) }
            complete(.silence)
        }
    }

    private func complete(_ outcome: Outcome) {
        let done = finished
        finished = nil
        done?(outcome)
    }

    private func stopTimer() {
        timer?.invalidate()
        timer = nil
    }

    private func deactivate() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
