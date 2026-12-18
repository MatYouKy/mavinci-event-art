import Foundation
import SwiftUI

// MARK: Eventy i spotkania na zegarku (u365)
//
// Te same dane co widżety Mavinci na iPhonie i Macu (`src/lib/native/widgets.ts`): `op=events` — najbliższe eventy (trwające
// i na 30 dni, jak lista Eventów; bez anulowanych), `op=meetings` — Twoje spotkania (trwające i na 14 dni; autor albo
// uczestnik, bez odwołanych i odrzuconych). Ostatnia odpowiedź zostaje w pamięci podręcznej zegarka (tylko dla tego samego
// konta) — bez internetu lista pokazuje ją z dopiskiem „bez połączenia”.

struct WatchEvent: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let start: String
    let end: String
    let allDay: Bool
    let color: String
    let location: String?
    let client: String?
    let category: String?
    /// Etap sprzedaży eventu niepotwierdzonego — tylko dla osób, które go widzą.
    let stage: String?
    /// Zapytanie albo oferta do wysłania tuż przed eventem.
    let attention: Bool
}

struct WatchEventsReply: Codable, Sendable {
    let events: [WatchEvent]
    let total: Int
    let days: Int
    /// Brak dostępu do eventów (lista zawsze pusta).
    let available: Bool?
    let generatedAt: String
}

struct WatchMeeting: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let start: String
    let end: String
    let allDay: Bool
    let color: String
    let location: String?
    /// `confirmed` | `tentative`.
    let status: String
    /// Twoja odpowiedź: `accepted` | `tentative` | `pending`.
    let response: String
    /// Organizator (gdy to nie Ty).
    let organizer: String?
    let mine: Bool
    let participants: Int
    let isPrivate: Bool
}

struct WatchMeetingsReply: Codable, Sendable {
    let meetings: [WatchMeeting]
    let total: Int
    let pending: Int
    let generatedAt: String
}

// MARK: Czas polski

enum WatchTime {
    static let zone = TimeZone(identifier: "Europe/Warsaw") ?? .current
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        calendar.locale = Locale(identifier: "pl_PL")
        return calendar
    }()
    private static let fractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
    private static let plain = ISO8601DateFormatter()
    private static func formatter(_ format: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "pl_PL")
        formatter.timeZone = zone
        formatter.dateFormat = format
        return formatter
    }
    static let clock = formatter("HH:mm")
    /// „pon. 23.11”
    static let shortDay = formatter("EEE d.MM")
    /// „środa, 26.11”
    static let longDay = formatter("EEEE, d.MM")

    static func parse(_ value: String) -> Date? {
        let normalized = value.replacingOccurrences(of: " ", with: "T")
        return fractional.date(from: normalized) ?? plain.date(from: normalized)
    }

    /// Nagłówek dnia: „Trwa”, „Dziś · pon. 23.11”, „Jutro · wt. 24.11”, „środa, 26.11”.
    static func dayTitle(_ day: Date, now: Date) -> String {
        let today = calendar.startOfDay(for: now)
        if day < today { return "Trwa" }
        if calendar.isDate(day, inSameDayAs: now) { return "Dziś · " + shortDay.string(from: day) }
        if let next = calendar.date(byAdding: .day, value: 1, to: today), calendar.isDate(day, inSameDayAs: next) {
            return "Jutro · " + shortDay.string(from: day)
        }
        return longDay.string(from: day)
    }

    /// Godziny na liście (dzień jest w nagłówku): „12:00–14:00”, „cały dzień”, „18:00 – sob. 5.12 02:00”.
    static func hours(start: Date, end: Date, allDay: Bool) -> String {
        let lastMoment = end.addingTimeInterval(-1)
        if allDay {
            return calendar.isDate(start, inSameDayAs: lastMoment) ? "cały dzień" : "do " + shortDay.string(from: lastMoment)
        }
        if calendar.isDate(start, inSameDayAs: lastMoment) || endsSameNight(start: start, end: end) {
            return clock.string(from: start) + "–" + clock.string(from: end)
        }
        return clock.string(from: start) + " – " + shortDay.string(from: end) + " " + clock.string(from: end)
    }

    /// Koniec następnego dnia najpóźniej o 06:00 (np. 19:00–02:00) — ta sama noc, bez daty końca (decyzja 18.12.2026).
    static func endsSameNight(start: Date, end: Date) -> Bool {
        guard let nextDay = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: start)) else { return false }
        return end > nextDay && end <= nextDay.addingTimeInterval(6 * 3600)
    }

    /// Termin w szczegółach: „środa, 26.11 · 12:00–14:00”, „pt. 4.12 18:00 – sob. 5.12 02:00”.
    static func range(start: Date, end: Date, allDay: Bool) -> String {
        let lastMoment = end.addingTimeInterval(-1)
        if allDay {
            return calendar.isDate(start, inSameDayAs: lastMoment)
                ? longDay.string(from: start) + " · cały dzień"
                : shortDay.string(from: start) + " – " + shortDay.string(from: lastMoment)
        }
        if calendar.isDate(start, inSameDayAs: lastMoment) {
            return longDay.string(from: start) + " · " + clock.string(from: start) + "–" + clock.string(from: end)
        }
        return shortDay.string(from: start) + " " + clock.string(from: start) + " – " + shortDay.string(from: end) + " " + clock.string(from: end)
    }
}

extension Color {
    /// Kolor z CRM („#d3bb73”, „#abc”, „#rrggbbaa”); inny zapis — złoty marki.
    init(mavinciHex value: String) {
        var hex = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if hex.hasPrefix("#") { hex.removeFirst() }
        if hex.count == 3 { hex = hex.map { "\($0)\($0)" }.joined() }
        guard [6, 8].contains(hex.count), let number = UInt64(hex, radix: 16) else {
            self = Brand.gold
            return
        }
        let rgb = hex.count == 8 ? number >> 8 : number
        self = Color(
            red: Double((rgb >> 16) & 0xff) / 255,
            green: Double((rgb >> 8) & 0xff) / 255,
            blue: Double(rgb & 0xff) / 255
        )
    }
}

/// Wpisy pogrupowane według dnia początku (trwające od wcześniej — „Trwa”).
struct AgendaSection<Item: Identifiable>: Identifiable {
    let id: Date
    let title: String
    let items: [Item]
}

func agendaSections<Item: Identifiable>(_ items: [Item], start: (Item) -> String, now: Date) -> [AgendaSection<Item>] {
    let today = WatchTime.calendar.startOfDay(for: now)
    // Trwające od wcześniejszego dnia — jedna grupa „Trwa” przed dzisiejszą.
    let ongoing = today.addingTimeInterval(-1)
    var order: [Date] = []
    var groups: [Date: [Item]] = [:]
    for item in items {
        guard let date = WatchTime.parse(start(item)) else { continue }
        let day = WatchTime.calendar.startOfDay(for: date)
        let key = day < today ? ongoing : day
        if groups[key] == nil { order.append(key) }
        groups[key, default: []].append(item)
    }
    return order.sorted().map { AgendaSection(id: $0, title: WatchTime.dayTitle($0, now: now), items: groups[$0] ?? []) }
}

// MARK: Dane

@MainActor
final class AgendaStore: ObservableObject {
    enum State: Equatable {
        case idle
        case loading
        case ready
        /// Bez połączenia — dane z kopii (albo brak danych).
        case offline
        /// Brak sesji — zegarek trzeba połączyć ponownie (iPhone).
        case signedOut
        case failed
    }

    @Published private(set) var events: WatchEventsReply?
    @Published private(set) var eventsState: State = .idle
    @Published private(set) var eventsUpdatedAt: Date?
    @Published private(set) var meetings: WatchMeetingsReply?
    @Published private(set) var meetingsState: State = .idle
    @Published private(set) var meetingsUpdatedAt: Date?

    /// Ponowne pobranie przy wejściu na listę najwcześniej po 2 minutach (odświeżenie ręczne — zawsze).
    private static let freshFor: TimeInterval = 120

    private struct Cache<Reply: Codable>: Codable {
        let owner: String
        let savedAt: Date
        let reply: Reply
    }

    func loadEvents(force: Bool) async {
        if !force, eventsState == .loading { return }
        if !force, eventsState == .ready, let updated = eventsUpdatedAt, Date().timeIntervalSince(updated) < Self.freshFor { return }
        eventsState = .loading
        let result: (WatchEventsReply?, State, Date?) = await load("/bridge/native/v1/widgets?op=events", cache: "watch-events.json")
        events = result.0 ?? events
        eventsState = result.1
        eventsUpdatedAt = result.2 ?? eventsUpdatedAt
    }

    func loadMeetings(force: Bool) async {
        if !force, meetingsState == .loading { return }
        if !force, meetingsState == .ready, let updated = meetingsUpdatedAt, Date().timeIntervalSince(updated) < Self.freshFor { return }
        meetingsState = .loading
        let result: (WatchMeetingsReply?, State, Date?) = await load("/bridge/native/v1/widgets?op=meetings", cache: "watch-meetings.json")
        meetings = result.0 ?? meetings
        meetingsState = result.1
        meetingsUpdatedAt = result.2 ?? meetingsUpdatedAt
    }

    /// Nowe połączenie albo odłączenie (`mavinciWatchSessionChanged`) — listy od nowa (kopie innego konta nie są pokazywane).
    func reset() {
        events = nil
        meetings = nil
        eventsState = .idle
        meetingsState = .idle
        eventsUpdatedAt = nil
        meetingsUpdatedAt = nil
    }

    private func load<Reply: Codable & Sendable>(_ path: String, cache name: String) async -> (Reply?, State, Date?) {
        let session = WatchSession.shared
        guard await session.available else { return (nil, .signedOut, nil) }
        do {
            let reply = try await session.get(path, as: Reply.self)
            if let owner = await session.owner, let data = try? JSONEncoder().encode(Cache(owner: owner, savedAt: Date(), reply: reply)) {
                try? data.write(to: Self.cacheURL(name), options: .atomic)
            }
            return (reply, .ready, Date())
        } catch WatchAPIError.signedOut {
            try? FileManager.default.removeItem(at: Self.cacheURL(name))
            return (nil, .signedOut, nil)
        } catch {
            let owner = await session.owner
            if let data = try? Data(contentsOf: Self.cacheURL(name)),
               let saved = try? JSONDecoder().decode(Cache<Reply>.self, from: data),
               saved.owner == owner {
                return (saved.reply, .offline, saved.savedAt)
            }
            return (nil, (error as? WatchAPIError) == .offline ? .offline : .failed, nil)
        }
    }

    private static func cacheURL(_ name: String) -> URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent(name)
    }
}
