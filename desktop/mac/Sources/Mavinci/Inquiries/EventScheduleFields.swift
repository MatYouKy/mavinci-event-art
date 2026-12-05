import SwiftUI

// MARK: Termin eventu z pickerami (u357) — dzień z kalendarza, „Jednodniowy / Wielodniowy”, dzień zakończenia, godziny od / do
// z zegara (zamiast wpisywania tekstu). Karta zapytania (Ustalenia, „Termin i miejsce”) i oferta z zapytania (Informacje
// podstawowe) — zapis w zapytaniu (`save_inquiry_brief`). Reguły jak `inquiryScheduleProblem` w
// `src/lib/CRM/inquiries/inquirySchedule.ts` i w bazie: wielodniowy ma dzień zakończenia późniejszy od rozpoczęcia i godzinę
// zakończenia, jednodniowy kończy się po rozpoczęciu. Koniec przed początkiem (np. 18:00–02:00) — „Kończy się następnego dnia”
// zamienia event na wielodniowy do następnego dnia.

struct EventSchedule: Equatable {
    /// Dzień rozpoczęcia `yyyy-MM-dd` albo pusty (bez terminu).
    var termin: String
    var singleDay: Bool
    /// Dzień zakończenia eventu wielodniowego `yyyy-MM-dd`.
    var endDate: String
    /// `HH:mm` albo pusty.
    var startTime: String
    var endTime: String

    static let empty = EventSchedule(termin: "", singleDay: true, endDate: "", startTime: "", endTime: "")

    private var day: String { String(termin.prefix(10)) }

    /// Jednodniowy event z końcem przed początkiem (np. 18:00–02:00) — do zamiany na event do następnego dnia.
    var endsBeforeStart: Bool { singleDay && !startTime.isEmpty && !endTime.isEmpty && endTime <= startTime }

    /// Komunikat przed zapisem albo `nil`.
    var problem: String? {
        if !singleDay {
            if day.isEmpty { return "Podaj dzień rozpoczęcia eventu." }
            if endDate.isEmpty { return "Wybierz dzień zakończenia albo zaznacz event jednodniowy." }
            if endDate <= day { return "Dzień zakończenia musi być późniejszy od dnia rozpoczęcia." }
            if endTime.isEmpty { return "Podaj godzinę zakończenia eventu wielodniowego." }
        } else if !startTime.isEmpty, !endTime.isEmpty, endTime <= startTime {
            return "Godzina zakończenia musi być późniejsza od rozpoczęcia. Jeśli event kończy się po północy, wybierz event wielodniowy."
        }
        return nil
    }

    /// Pola jak w ustaleniach zapytania (`inquiryScheduleDetails` na serwerze).
    var json: JSONValue {
        .object([
            "termin": .string(day), "eventSingleDay": .bool(singleDay), "eventEndDate": .string(singleDay ? "" : endDate),
            "eventStartTime": .string(startTime), "eventEndTime": .string(endTime), "eventEndNextDay": .bool(false),
        ])
    }

    /// Porównanie bez pól, które nie mają znaczenia (dzień zakończenia eventu jednodniowego).
    var key: String { [day, singleDay ? "1" : "0", singleDay ? "" : endDate, startTime, endTime].joined(separator: "|") }

    static func nextDay(_ day: String) -> String {
        guard let date = EventScheduleFields.dayFormat.date(from: String(day.prefix(10))),
              let next = MeetingDates.calendar.date(byAdding: .day, value: 1, to: date) else { return "" }
        return EventScheduleFields.dayFormat.string(from: next)
    }
}

struct EventScheduleFields: View {
    @Binding var schedule: EventSchedule
    /// Przełącznik „Termin ustalony” (zapytanie może nie mieć terminu); w ofercie z zapytania także.
    var optional = true

    static let dayFormat: DateFormatter = formatter("yyyy-MM-dd")
    private static let clockFormat: DateFormatter = formatter("yyyy-MM-dd HH:mm")
    private static let hourFormat: DateFormatter = formatter("HH:mm")

    private static func formatter(_ pattern: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = MeetingDates.zone
        formatter.dateFormat = pattern
        return formatter
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if optional {
                Toggle("Termin ustalony", isOn: Binding(get: { !schedule.termin.isEmpty }, set: { on in
                    schedule.termin = on ? Self.dayFormat.string(from: Date()) : ""
                }))
            }
            if !schedule.termin.isEmpty {
                HStack(spacing: 14) {
                    Picker("", selection: Binding(get: { schedule.singleDay }, set: { setSingleDay($0) })) {
                        Text("Jednodniowy").tag(true)
                        Text("Wielodniowy").tag(false)
                    }
                    .pickerStyle(.segmented).labelsHidden().fixedSize()
                    DatePicker(schedule.singleDay ? "Dzień" : "Od", selection: day(\.termin), displayedComponents: .date)
                        .datePickerStyle(.compact).fixedSize()
                    if !schedule.singleDay {
                        DatePicker("Do", selection: day(\.endDate), in: endRange, displayedComponents: .date)
                            .datePickerStyle(.compact).fixedSize()
                    }
                }
                HStack(spacing: 18) {
                    clock("Od godziny", \.startTime, suggestion: "18:00")
                    clock(schedule.singleDay ? "Do godziny" : "Do godziny (ostatni dzień)", \.endTime, suggestion: schedule.singleDay ? "23:00" : "02:00")
                }
                if schedule.endsBeforeStart {
                    HStack(spacing: 8) {
                        Label("Koniec jest wcześniej niż początek.", systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange)
                        Button("Kończy się następnego dnia") { setSingleDay(false) }.controlSize(.small)
                    }
                } else if let problem = schedule.problem {
                    Label(problem, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .environment(\.timeZone, MeetingDates.zone)
        .environment(\.locale, Locale(identifier: "pl_PL"))
    }

    /// Godzina z zegara; bez godziny — „Ustaw”, a krzyżyk ją usuwa (godziny są opcjonalne).
    @ViewBuilder private func clock(_ label: String, _ keyPath: WritableKeyPath<EventSchedule, String>, suggestion: String) -> some View {
        HStack(spacing: 6) {
            Text(label).foregroundStyle(.secondary)
            if schedule[keyPath: keyPath].isEmpty {
                Button("Ustaw") { schedule[keyPath: keyPath] = suggestion }.controlSize(.small)
            } else {
                DatePicker(label, selection: time(keyPath), displayedComponents: .hourAndMinute).labelsHidden().fixedSize()
                Button { schedule[keyPath: keyPath] = "" } label: { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.borderless).foregroundStyle(.secondary).help("Bez godziny")
            }
        }
    }

    private var endRange: PartialRangeFrom<Date> {
        let start = Self.dayFormat.date(from: String(schedule.termin.prefix(10))) ?? Date()
        return (MeetingDates.calendar.date(byAdding: .day, value: 1, to: start) ?? start)...
    }

    private func day(_ keyPath: WritableKeyPath<EventSchedule, String>) -> Binding<Date> {
        Binding(get: {
            Self.dayFormat.date(from: String(schedule[keyPath: keyPath].prefix(10)))
                ?? Self.dayFormat.date(from: EventSchedule.nextDay(schedule.termin)) ?? Date()
        }, set: { date in
            schedule[keyPath: keyPath] = Self.dayFormat.string(from: date)
            // Nowy dzień rozpoczęcia po dniu zakończenia — koniec przesuwa się na następny dzień.
            if keyPath == \EventSchedule.termin, !schedule.singleDay, schedule.endDate <= schedule.termin {
                schedule.endDate = EventSchedule.nextDay(schedule.termin)
            }
        })
    }

    private func time(_ keyPath: WritableKeyPath<EventSchedule, String>) -> Binding<Date> {
        Binding(get: {
            Self.clockFormat.date(from: "2001-01-01 " + String(schedule[keyPath: keyPath].prefix(5))) ?? Date()
        }, set: { date in
            schedule[keyPath: keyPath] = Self.hourFormat.string(from: date)
        })
    }

    /// Wielodniowy — dzień zakończenia domyślnie następnego dnia (także „Kończy się następnego dnia”).
    private func setSingleDay(_ single: Bool) {
        schedule.singleDay = single
        if !single && (schedule.endDate.isEmpty || schedule.endDate <= String(schedule.termin.prefix(10))) {
            schedule.endDate = EventSchedule.nextDay(schedule.termin)
        }
    }
}
