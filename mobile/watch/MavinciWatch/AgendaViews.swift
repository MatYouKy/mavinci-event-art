import SwiftUI

// MARK: Ekrany „Eventy” i „Spotkania” na zegarku (u365)
//
// Lista pogrupowana według dnia („Trwa”, „Dziś · …”, „Jutro · …”, „środa, 26.11”), dotknięcie — szczegóły. Odświeżenie:
// przy wejściu na stronę (najwcześniej co 2 minuty) i ręcznie (pociągnięcie listy w dół albo „Odśwież” na końcu listy).

struct EventsPage: View {
    @ObservedObject var store: AgendaStore

    var body: some View {
        NavigationStack {
            AgendaListBody(
                state: store.eventsState,
                updatedAt: store.eventsUpdatedAt,
                hasData: store.events != nil,
                emptyText: store.events?.available == false
                    ? "Nie masz dostępu do eventów."
                    : "Brak eventów w ciągu \(store.events?.days ?? 30) dni.",
                sections: agendaSections(store.events?.events ?? [], start: { $0.start }, now: Date()),
                row: { EventRow(event: $0) },
                detail: { EventDetail(event: $0) },
                reload: { await store.loadEvents(force: true) }
            )
            .navigationTitle("Eventy")
        }
        .task { await store.loadEvents(force: false) }
    }
}

struct MeetingsPage: View {
    @ObservedObject var store: AgendaStore

    var body: some View {
        NavigationStack {
            AgendaListBody(
                state: store.meetingsState,
                updatedAt: store.meetingsUpdatedAt,
                hasData: store.meetings != nil,
                emptyText: "Brak spotkań w ciągu 14 dni.",
                sections: agendaSections(store.meetings?.meetings ?? [], start: { $0.start }, now: Date()),
                row: { MeetingRow(meeting: $0) },
                detail: { MeetingDetail(meeting: $0) },
                reload: { await store.loadMeetings(force: true) }
            )
            .navigationTitle("Spotkania")
        }
        .task { await store.loadMeetings(force: false) }
    }
}

/// Lista z sekcjami dni i stanami: wczytywanie, brak sesji, brak połączenia, błąd, pusta lista.
private struct AgendaListBody<Item: Identifiable & Hashable, Row: View, Detail: View>: View {
    let state: AgendaStore.State
    let updatedAt: Date?
    let hasData: Bool
    let emptyText: String
    let sections: [AgendaSection<Item>]
    @ViewBuilder let row: (Item) -> Row
    @ViewBuilder let detail: (Item) -> Detail
    let reload: () async -> Void

    var body: some View {
        if !hasData && (state == .idle || state == .loading) {
            ProgressView()
        } else if !hasData && state == .signedOut {
            AgendaMessage(
                symbol: "iphone",
                text: "Otwórz Mavinci na iPhonie — zegarek połączy się ponownie i wczyta listę.",
                reload: reload
            )
        } else if !hasData {
            AgendaMessage(
                symbol: state == .offline ? "wifi.slash" : "exclamationmark.triangle",
                text: state == .offline ? "Brak połączenia z Mavinci." : "Nie udało się wczytać listy.",
                reload: reload
            )
        } else {
            List {
                if sections.isEmpty {
                    Text(emptyText)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                ForEach(sections) { section in
                    Section(section.title) {
                        ForEach(section.items) { item in
                            NavigationLink(value: item) { row(item) }
                        }
                    }
                }
                Section {
                    Button {
                        Task { await reload() }
                    } label: {
                        Label(state == .loading ? "Odświeżam…" : "Odśwież", systemImage: "arrow.clockwise")
                    }
                    .disabled(state == .loading)
                } footer: {
                    if state == .offline, let updatedAt {
                        Text("Bez połączenia · dane z \(WatchTime.clock.string(from: updatedAt))")
                    } else if state == .signedOut {
                        Text("Zegarek odłączony — otwórz Mavinci na iPhonie.")
                    } else if state == .failed {
                        Text("Nie udało się odświeżyć listy.")
                    }
                }
            }
            .navigationDestination(for: Item.self) { item in detail(item) }
            .refreshable { await reload() }
        }
    }
}

private struct AgendaMessage: View {
    let symbol: String
    let text: String
    let reload: () async -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Image(systemName: symbol)
                    .font(.title3)
                    .foregroundStyle(Brand.gold)
                Text(text)
                    .font(.footnote)
                    .multilineTextAlignment(.center)
                Button("Spróbuj ponownie") {
                    Task { await reload() }
                }
                .tint(Brand.gold)
            }
        }
    }
}

// MARK: Eventy

private struct EventRow: View {
    let event: WatchEvent

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 5) {
                Circle()
                    .fill(Color(mavinciHex: event.color))
                    .frame(width: 7, height: 7)
                Text(times)
                    .font(.footnote)
                    .foregroundStyle(Brand.gold)
            }
            Text(event.title)
                .font(.headline)
                .lineLimit(2)
            if let place = event.location {
                Text(place)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            if let stage = event.stage {
                Text(stage)
                    .font(.caption2)
                    .foregroundStyle(event.attention ? Color.orange : Color.secondary)
            }
        }
        .padding(.vertical, 2)
    }

    private var times: String {
        guard let start = WatchTime.parse(event.start), let end = WatchTime.parse(event.end) else { return "" }
        return WatchTime.hours(start: start, end: end, allDay: event.allDay)
    }
}

private struct EventDetail: View {
    let event: WatchEvent

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text(event.title)
                    .font(.headline)
                if let start = WatchTime.parse(event.start), let end = WatchTime.parse(event.end) {
                    Label(WatchTime.range(start: start, end: end, allDay: event.allDay), systemImage: "calendar")
                        .font(.footnote)
                        .foregroundStyle(Brand.gold)
                }
                if let place = event.location {
                    Label(place, systemImage: "mappin.and.ellipse")
                        .font(.footnote)
                }
                if let client = event.client {
                    Label(client, systemImage: "person")
                        .font(.footnote)
                }
                if let category = event.category {
                    Label(category, systemImage: "tag")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if let stage = event.stage {
                    Label(stage, systemImage: event.attention ? "exclamationmark.circle" : "chart.bar")
                        .font(.footnote)
                        .foregroundStyle(event.attention ? Color.orange : Color.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle("Event")
    }
}

// MARK: Spotkania

private struct MeetingRow: View {
    let meeting: WatchMeeting

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 5) {
                Circle()
                    .fill(Color(mavinciHex: meeting.color))
                    .frame(width: 7, height: 7)
                Text(times)
                    .font(.footnote)
                    .foregroundStyle(Brand.gold)
            }
            Text(meeting.title)
                .font(.headline)
                .lineLimit(2)
            if let place = meeting.location {
                Text(place)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            if meeting.response == "pending" {
                Text("Czeka na Twoją odpowiedź")
                    .font(.caption2)
                    .foregroundStyle(Brand.gold)
            } else if meeting.status == "tentative" || meeting.response == "tentative" {
                Text("Wstępnie")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }

    private var times: String {
        guard let start = WatchTime.parse(meeting.start), let end = WatchTime.parse(meeting.end) else { return "" }
        return WatchTime.hours(start: start, end: end, allDay: meeting.allDay)
    }
}

private struct MeetingDetail: View {
    let meeting: WatchMeeting

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                Text(meeting.title)
                    .font(.headline)
                if let start = WatchTime.parse(meeting.start), let end = WatchTime.parse(meeting.end) {
                    Label(WatchTime.range(start: start, end: end, allDay: meeting.allDay), systemImage: "calendar")
                        .font(.footnote)
                        .foregroundStyle(Brand.gold)
                }
                if let place = meeting.location {
                    Label(place, systemImage: "mappin.and.ellipse")
                        .font(.footnote)
                }
                Label(meeting.mine ? "Twoje spotkanie" : "Organizator: \(meeting.organizer ?? "—")", systemImage: "person")
                    .font(.footnote)
                Label("Uczestnicy: \(meeting.participants)", systemImage: "person.2")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                if meeting.response == "pending" {
                    Label("Czeka na Twoją odpowiedź — odpowiesz w aplikacji Mavinci.", systemImage: "questionmark.circle")
                        .font(.footnote)
                        .foregroundStyle(Brand.gold)
                } else if meeting.status == "tentative" || meeting.response == "tentative" {
                    Label("Wstępnie", systemImage: "questionmark.circle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if meeting.isPrivate {
                    Label("Prywatne", systemImage: "lock")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle("Spotkanie")
    }
}
