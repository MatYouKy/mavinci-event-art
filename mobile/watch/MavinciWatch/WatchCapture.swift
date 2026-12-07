import AVFoundation
import Foundation
import WatchKit

// MARK: Wpis głosem z zegarka — `POST /bridge/public/voice` (jak skrót „Zapisz w Mavinci”)
//
// Treść `{ text }` albo po pytaniu o termin `{ option, requestId }`, nagłówek `Authorization: Bearer <klucz>`
// i `x-mavinci-client: watch` (w opisie wpisu: „Dodano głosem (Apple Watch)”). Odpowiedź: `status` (`created`,
// `needs_choice`, `failed`), `speech` — zdanie potwierdzenia, `question` i `options` — wybór terminu.
//
// „Stuknij i mów” (u394): komplikacja albo „Mów” → nagranie (`WatchRecorder`, koniec sam po ciszy) → `POST
// /bridge/public/voice/audio` (samo nagranie; serwer rozpoznaje mowę i zapisuje wpis jak tekst) → potwierdzenie z wibracją,
// „Usłyszałem: …” i — gdy włączone „Czytaj na głos” — odczytane głosem (np. w samochodzie). Bez połączenia nagranie czeka
// na zegarku: „Wyślij ponownie”.

enum WatchKind: String, CaseIterable, Identifiable {
    case meeting, task, inquiry

    var id: String { rawValue }

    var label: String {
        switch self {
        case .meeting: return "Spotkanie"
        case .task: return "Zadanie"
        case .inquiry: return "Zapytanie"
        }
    }

    var symbol: String {
        switch self {
        case .meeting: return "calendar"
        case .task: return "checklist"
        case .inquiry: return "tray.and.arrow.down"
        }
    }

    /// Podpowiedź w polu dyktowania.
    var prompt: String {
        switch self {
        case .meeting: return "Kiedy, gdzie i z kim"
        case .task: return "Co zrobić i do kiedy"
        case .inquiry: return "Kto pyta, termin, liczba gości"
        }
    }
}

private struct WatchReply: Decodable {
    let status: String
    let speech: String?
    let question: String?
    let options: [String]?
    let requestId: String?
    /// Co usłyszał serwer (tylko nagranie — `/bridge/public/voice/audio`).
    let transcript: String?
}

/// Po odczytaniu potwierdzenia — sesja dźwięku wyłączona (inne dźwięki wracają do normy).
private final class SpeechFinish: NSObject, AVSpeechSynthesizerDelegate {
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

@MainActor
final class WatchCapture: ObservableObject {
    enum Phase: Equatable {
        case idle
        /// Nagrywanie wypowiedzi („Stuknij i mów”).
        case recording
        case sending(String)
        case saved(String)
        case choice(question: String, options: [String])
        case failed(String)
        /// Nagranie nie dotarło (brak połączenia albo chwilowy błąd serwera) — „Wyślij ponownie”.
        case retry(String)
    }

    private static let readBackKey = "MavinciWatch.readBack"

    @Published private(set) var phase: Phase = .idle
    /// Co usłyszał serwer przy ostatnim nagraniu (pod potwierdzeniem: „Usłyszałem: …”).
    @Published private(set) var heard: String?
    /// „Czytaj na głos” — potwierdzenie odczytane głosem (domyślnie włączone; np. w samochodzie).
    @Published var readBack: Bool {
        didSet { UserDefaults.standard.set(readBack, forKey: Self.readBackKey) }
    }
    let recorder = WatchRecorder()
    private var requestId: String?
    private var pendingAudio: (url: URL, mime: String)?
    /// Start w toku (pytanie o mikrofon) — drugie stuknięcie nie zacznie drugiego nagrania.
    private var starting = false
    private let synthesizer = AVSpeechSynthesizer()
    private let speechFinish = SpeechFinish()

    init() {
        readBack = UserDefaults.standard.object(forKey: Self.readBackKey) as? Bool ?? true
        synthesizer.delegate = speechFinish
    }

    // MARK: „Stuknij i mów”

    /// Nagranie od razu (komplikacja albo „Mów”); w trakcie zapisu albo nagrywania — bez zmian.
    func startRecording(link: WatchLink) async {
        if case .sending = phase { return }
        guard !recorder.isRecording, !starting else { return }
        starting = true
        defer { starting = false }
        synthesizer.stopSpeaking(at: .immediate)
        guard link.credentials != nil else {
            finish(.failed("Zegarek nie jest połączony z iPhone'em."), haptic: .failure)
            return
        }
        discardPending()
        requestId = nil
        heard = nil
        guard await WatchRecorder.permission() else {
            finish(.failed("Mavinci nie ma dostępu do mikrofonu. Włącz go w ustawieniach prywatności zegarka albo podyktuj wpis przyciskiem Spotkanie, Zadanie lub Zapytanie."), haptic: .failure)
            return
        }
        phase = .recording
        WKInterfaceDevice.current().play(.start)
        recorder.start { [weak self] outcome in
            guard let self else { return }
            Task { await self.recorded(outcome, link: link) }
        }
    }

    /// „Gotowe” — koniec nagrania i wysłanie.
    func stopRecording() {
        recorder.finish()
    }

    /// „Anuluj” w trakcie nagrania.
    func cancelRecording() {
        recorder.cancel()
        phase = .idle
    }

    /// „Wyślij ponownie” — to samo nagranie (bez połączenia czekało na zegarku).
    func retry(link: WatchLink) async {
        await uploadPending(link: link)
    }

    private func recorded(_ outcome: WatchRecorder.Outcome, link: WatchLink) async {
        switch outcome {
        case .audio(let url, let mime):
            WKInterfaceDevice.current().play(.stop)
            pendingAudio = (url: url, mime: mime)
            await uploadPending(link: link)
        case .silence:
            finish(.failed("Nie usłyszałem wypowiedzi. Stuknij „Mów” i powiedz wpis."), haptic: .failure)
        case .unavailable(let message):
            finish(.failed(message), haptic: .failure)
        }
    }

    private func uploadPending(link: WatchLink) async {
        guard let pending = pendingAudio, let audio = try? Data(contentsOf: pending.url) else {
            discardPending()
            finish(.failed("Nagranie przepadło. Nagraj wpis jeszcze raz."), haptic: .failure)
            return
        }
        guard let credentials = link.credentials, let url = URL(string: credentials.origin + "/bridge/public/voice/audio") else {
            finish(.failed("Zegarek nie jest połączony z iPhone'em."), haptic: .failure)
            return
        }
        phase = .sending("Rozpoznaję i zapisuję…")
        var request = URLRequest(url: url, timeoutInterval: 90)
        request.httpMethod = "POST"
        request.setValue(pending.mime, forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(credentials.key)", forHTTPHeaderField: "Authorization")
        request.setValue("watch", forHTTPHeaderField: "x-mavinci-client")
        do {
            let (data, response) = try await URLSession.shared.upload(for: request, from: audio)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 {
                discardPending()
                link.rejectKey()
                finish(.failed("Zegarek został odłączony. Otwórz Mavinci na iPhonie — połączy go ponownie."), haptic: .failure)
                return
            }
            guard let reply = try? JSONDecoder().decode(WatchReply.self, from: data) else {
                finish(.retry("Mavinci nie odpowiada — nagranie czeka na zegarku."), haptic: .failure)
                return
            }
            if status >= 500 {
                let speech = (reply.speech ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                finish(.retry(speech.isEmpty ? "Nie udało się rozpoznać nagrania — nagranie czeka na zegarku." : speech), haptic: .failure)
                return
            }
            discardPending()
            let transcript = (reply.transcript ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            heard = transcript.isEmpty ? nil : transcript
            handle(reply)
        } catch {
            finish(.retry("Brak połączenia z Mavinci — nagranie czeka na zegarku."), haptic: .failure)
        }
    }

    private func discardPending() {
        if let pending = pendingAudio { try? FileManager.default.removeItem(at: pending.url) }
        pendingAudio = nil
    }

    // MARK: Tekst (dyktowanie systemowe)

    /// Podyktowany tekst; przycisk rodzaju dopisuje słowo na początku („Zadanie: …”), które rozstrzyga rodzaj wpisu.
    func send(_ text: String, kind: WatchKind?, link: WatchLink) async {
        let spoken = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !spoken.isEmpty else { return }
        var body = spoken
        if let kind, !spoken.lowercased().hasPrefix(kind.label.lowercased()) {
            body = "\(kind.label): \(spoken)"
        }
        requestId = nil
        heard = nil
        discardPending()
        await post(["text": body], link: link)
    }

    /// Wybór terminu po pytaniu „Który termin?”.
    func choose(_ option: String, link: WatchLink) async {
        await post(["option": option, "requestId": requestId ?? ""], link: link)
    }

    func reset() {
        synthesizer.stopSpeaking(at: .immediate)
        requestId = nil
        heard = nil
        discardPending()
        phase = .idle
    }

    private func post(_ body: [String: String], link: WatchLink) async {
        guard let credentials = link.credentials, let url = URL(string: credentials.origin + "/bridge/public/voice") else {
            phase = .failed("Zegarek nie jest połączony z iPhone'em.")
            return
        }
        phase = .sending("Zapisuję…")
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(credentials.key)", forHTTPHeaderField: "Authorization")
        request.setValue("watch", forHTTPHeaderField: "x-mavinci-client")
        do {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            let (data, response) = try await URLSession.shared.data(for: request)
            if (response as? HTTPURLResponse)?.statusCode == 401 {
                link.rejectKey()
                finish(.failed("Zegarek został odłączony. Otwórz Mavinci na iPhonie — połączy go ponownie."), haptic: .failure)
                return
            }
            handle(try JSONDecoder().decode(WatchReply.self, from: data))
        } catch {
            finish(.failed("Brak połączenia z Mavinci. Sprawdź internet i spróbuj ponownie."), haptic: .failure)
        }
    }

    /// Odpowiedź serwera (tekst albo nagranie): zapisane, pytanie o termin albo błąd.
    private func handle(_ reply: WatchReply) {
        if let id = reply.requestId, !id.isEmpty { requestId = id }
        let speech = (reply.speech ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        switch reply.status {
        case "created":
            finish(.saved(speech.isEmpty ? "Zapisano." : speech), haptic: .success)
        case "needs_choice":
            let question = (reply.question ?? "").isEmpty ? speech : (reply.question ?? "")
            let options = reply.options ?? []
            if options.isEmpty {
                finish(.failed(question.isEmpty ? "Podyktuj wpis jeszcze raz." : question), haptic: .failure)
            } else {
                finish(.choice(question: question.isEmpty ? "Który termin?" : question, options: options), haptic: .notification)
            }
        default:
            finish(.failed(speech.isEmpty ? "Nie udało się zapisać. Spróbuj ponownie." : speech), haptic: .failure)
        }
    }

    private func finish(_ next: Phase, haptic: WKHapticType) {
        phase = next
        WKInterfaceDevice.current().play(haptic)
        switch next {
        case .saved(let text), .failed(let text), .retry(let text):
            speak(text)
        case .choice(let question, _):
            speak(question)
        default:
            break
        }
    }

    /// Potwierdzenie głosem (po polsku), gdy włączone „Czytaj na głos”.
    private func speak(_ text: String) {
        guard readBack, !text.isEmpty else { return }
        synthesizer.stopSpeaking(at: .immediate)
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            return
        }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "pl-PL")
        synthesizer.speak(utterance)
    }
}
