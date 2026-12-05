import Foundation
import WatchKit

// MARK: Wpis głosem z zegarka — `POST /bridge/public/voice` (jak skrót „Zapisz w Mavinci”)
//
// Treść `{ text }` albo po pytaniu o termin `{ option, requestId }`, nagłówek `Authorization: Bearer <klucz>`
// i `x-mavinci-client: watch` (w opisie wpisu: „Dodano głosem (Apple Watch)”). Odpowiedź: `status` (`created`,
// `needs_choice`, `failed`), `speech` — zdanie potwierdzenia, `question` i `options` — wybór terminu.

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
}

@MainActor
final class WatchCapture: ObservableObject {
    enum Phase: Equatable {
        case idle
        case sending
        case saved(String)
        case choice(question: String, options: [String])
        case failed(String)
    }

    @Published private(set) var phase: Phase = .idle
    private var requestId: String?

    /// Podyktowany tekst; przycisk rodzaju dopisuje słowo na początku („Zadanie: …”), które rozstrzyga rodzaj wpisu.
    func send(_ text: String, kind: WatchKind?, link: WatchLink) async {
        let spoken = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !spoken.isEmpty else { return }
        var body = spoken
        if let kind, !spoken.lowercased().hasPrefix(kind.label.lowercased()) {
            body = "\(kind.label): \(spoken)"
        }
        requestId = nil
        await post(["text": body], link: link)
    }

    /// Wybór terminu po pytaniu „Który termin?”.
    func choose(_ option: String, link: WatchLink) async {
        await post(["option": option, "requestId": requestId ?? ""], link: link)
    }

    func reset() {
        requestId = nil
        phase = .idle
    }

    private func post(_ body: [String: String], link: WatchLink) async {
        guard let credentials = link.credentials, let url = URL(string: credentials.origin + "/bridge/public/voice") else {
            phase = .failed("Zegarek nie jest połączony z iPhone'em.")
            return
        }
        phase = .sending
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
            let reply = try JSONDecoder().decode(WatchReply.self, from: data)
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
        } catch {
            finish(.failed("Brak połączenia z Mavinci. Sprawdź internet i spróbuj ponownie."), haptic: .failure)
        }
    }

    private func finish(_ next: Phase, haptic: WKHapticType) {
        phase = next
        WKInterfaceDevice.current().play(haptic)
    }
}
