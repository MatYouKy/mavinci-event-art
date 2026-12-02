import SwiftUI

/// Dzień ustawowo wolny w miesiącu (okienko (i) kalendarza).
struct CalendarWorkHoliday: Identifiable, Hashable {
    let date: String
    let name: String
    /// „24 grudnia”.
    let label: String
    /// „czw.”.
    let weekday: String
    let saturday: Bool
    var id: String { date }
}

/// Wymiar czasu pracy pełnego etatu w miesiącu (art. 130 Kodeksu pracy) — ta sama reguła co `workingTimeNorm` w CRM
/// i w aplikacji mobilnej (`src/lib/CRM/calendar/publicHolidays.ts`): 8 h × dni od poniedziałku do piątku, minus 8 h
/// za każde święto przypadające w inny dzień niż niedziela.
struct CalendarWorkNorm {
    let workingDays: Int
    let hours: Int
    let saturdayHolidays: Int
    let holidays: [CalendarWorkHoliday]

    private static let monthsGenitive = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"]
    private static let weekdayNames = ["", "niedz.", "pon.", "wt.", "śr.", "czw.", "pt.", "sob."]

    private static func pad(_ value: Int) -> String { value < 10 ? "0\(value)" : "\(value)" }

    /// `holidays` — „RRRR-MM-DD” → nazwa święta.
    static func month(year: Int, month: Int, holidays: [String: String], calendar: Calendar) -> CalendarWorkNorm {
        guard let first = calendar.date(from: DateComponents(year: year, month: month, day: 1)),
              let range = calendar.range(of: .day, in: .month, for: first) else {
            return CalendarWorkNorm(workingDays: 0, hours: 0, saturdayHolidays: 0, holidays: [])
        }
        var mondayToFriday = 0
        var reducing = 0
        var saturdays = 0
        var list: [CalendarWorkHoliday] = []
        for day in range {
            guard let date = calendar.date(from: DateComponents(year: year, month: month, day: day)) else { continue }
            // 1 — niedziela … 7 — sobota (kalendarz gregoriański, niezależnie od pierwszego dnia tygodnia).
            let weekday = calendar.component(.weekday, from: date)
            if weekday >= 2 && weekday <= 6 { mondayToFriday += 1 }
            let iso = "\(year)-\(pad(month))-\(pad(day))"
            guard let name = holidays[iso] else { continue }
            if weekday != 1 { reducing += 1 }
            if weekday == 7 { saturdays += 1 }
            let monthName = month >= 1 && month <= 12 ? monthsGenitive[month - 1] : ""
            list.append(CalendarWorkHoliday(date: iso, name: name, label: "\(day) \(monthName)", weekday: weekdayLabel(weekday), saturday: weekday == 7))
        }
        let working = mondayToFriday - reducing
        return CalendarWorkNorm(workingDays: working, hours: 8 * working, saturdayHolidays: saturdays, holidays: list)
    }

    private static func weekdayLabel(_ index: Int) -> String { index >= 1 && index < weekdayNames.count ? weekdayNames[index] : "" }
}

/// Przycisk (i) przy nazwie miesiąca w kalendarzu — dni robocze, wymiar czasu pracy i święta w miesiącu oraz wymiar
/// w każdym miesiącu roku, jak okienko (i) w kalendarzu CRM i w aplikacji mobilnej (zamiast informacji na stałe).
/// Święta z `/meetings?op=holidays` (tabela `public_holidays`, wczytywane raz na rok).
@MainActor struct CalendarWorkInfoButton: View {
    @ObservedObject var store: MeetingsStore
    let month: Date
    @State private var shown = false

    private var calendar: Calendar { CalendarDates.calendar }
    private var year: Int { calendar.component(.year, from: month) }
    private var monthNumber: Int { calendar.component(.month, from: month) }
    private static let monthNames = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"]

    var body: some View {
        Button { shown.toggle() } label: { Image(systemName: "info.circle") }
            .buttonStyle(.borderless)
            .font(.title3)
            .help("Dni robocze, wymiar czasu pracy i święta w tym miesiącu")
            .accessibilityLabel("Dni robocze, wymiar czasu pracy i święta w tym miesiącu")
            .popover(isPresented: $shown, arrowEdge: .bottom) { details }
            .task(id: year) { await store.loadHolidays(for: [month]) }
    }

    /// Wymiar w jednym miesiącu roku (siatka w okienku).
    private struct MonthEntry: Identifiable {
        let id: Int
        let name: String
        let norm: CalendarWorkNorm
    }

    private var details: some View {
        let holidays = store.holidays
        let norm = CalendarWorkNorm.month(year: year, month: monthNumber, holidays: holidays, calendar: calendar)
        return VStack(alignment: .leading, spacing: 12) {
            summary(norm)
            holidaysSection(norm)
            yearSection(holidays)
            Text("Wymiar: 8 h × dni od poniedziałku do piątku, minus 8 h za każde święto w inny dzień niż niedziela (art. 130 Kodeksu pracy). Listę świąt aktualizuje CRM (Kalendarz → (i) → Wszystkie dni wolne).")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(16)
        .frame(width: 400, alignment: .leading)
    }

    @ViewBuilder private func summary(_ norm: CalendarWorkNorm) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Czas pracy i święta").font(.headline)
            Text(CalendarDates.title(month, format: "LLLL yyyy").capitalized).foregroundStyle(.secondary)
        }
        HStack(spacing: 8) {
            stat("\(norm.workingDays)", "dni roboczych")
            stat("\(norm.hours) h", "pełny etat")
            stat("\(norm.holidays.count)", norm.holidays.count == 1 ? "święto" : "święta")
        }
        if norm.saturdayHolidays > 0 {
            Label("Święto w sobotę — pracownikom należy się inny dzień wolny w okresie rozliczeniowym.", systemImage: "exclamationmark.triangle")
                .font(.callout).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func holidaysSection(_ norm: CalendarWorkNorm) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Dni ustawowo wolne").font(.subheadline.bold())
            if norm.holidays.isEmpty {
                Text("W tym miesiącu nie ma dni ustawowo wolnych.").foregroundStyle(.secondary)
            } else {
                ForEach(norm.holidays) { holiday in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(holiday.label).frame(width: 100, alignment: .leading)
                        Text(holiday.weekday).foregroundStyle(.secondary).frame(width: 40, alignment: .leading)
                        Text(holiday.name).foregroundStyle(CrmTheme.rgb(0xf87171))
                    }
                    .font(.callout)
                }
            }
        }
    }

    private func yearSection(_ holidays: [String: String]) -> some View {
        let entries: [MonthEntry] = Self.monthNames.enumerated().map { item in
            MonthEntry(id: item.offset + 1, name: item.element, norm: CalendarWorkNorm.month(year: year, month: item.offset + 1, holidays: holidays, calendar: calendar))
        }
        let total: Int = entries.reduce(0) { $0 + $1.norm.hours }
        return VStack(alignment: .leading, spacing: 6) {
            Text("Wymiar czasu pracy w \(String(year)) r. (pełny etat)").font(.subheadline.bold())
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
                ForEach(entries) { entry in
                    monthTile(entry.name, entry.norm, current: entry.id == monthNumber)
                }
            }
            Text("Razem w roku: \(String(total)) h. Dla części etatu pomnóż przez jego wymiar (np. ½ etatu = połowa godzin).")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.title3.weight(.semibold))
            Text(label).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.secondary.opacity(0.08)))
    }

    private func monthTile(_ name: String, _ norm: CalendarWorkNorm, current: Bool) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(name).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            Text("\(norm.hours) h").font(.callout.weight(.semibold))
            Text(norm.saturdayHolidays > 0 ? "\(norm.workingDays) dni · sob." : "\(norm.workingDays) dni")
                .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(RoundedRectangle(cornerRadius: 6).fill(Color.secondary.opacity(0.08)))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(current ? Color.accentColor : Color.clear, lineWidth: 1))
        .help(norm.saturdayHolidays > 0 ? "Święto w sobotę — dzień wolny w zamian" : "")
    }
}
