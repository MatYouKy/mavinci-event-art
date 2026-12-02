import SwiftUI

// MARK: Harmonogram — kontekst dnia (RPC `get_event_schedule_context`, w zakładce `phases` jako `dayContext`).
// Te same reguły co `src/lib/CRM/events/scheduleContext.ts` (CRM i telefon): inne eventy tych samych dni ze wspólnymi ludźmi,
// autami albo miejscem (półprzezroczyste tory pod fazami, tylko do odczytu), zajęcia ludzi i aut poza tym eventem w ich
// wierszach, kolizje (czerwone) i za mało czasu na przejazd (pomarańczowe). Event bez dostępu jest „zajęty” — bez nazwy,
// miejsca i nazw faz. Czasy w milisekundach od 1970 r.

struct ScheduleDayContext: Decodable, Hashable {
    struct Window: Decodable, Hashable { var start: Double; var end: Double }
    struct Place: Decodable, Hashable { var place: String?; var placeKey: String?; var lat: Double?; var lng: Double? }
    struct Phase: Decodable, Hashable, Identifiable { var id: String; var name: String?; var color: String?; var start: Double; var end: Double }
    struct Event: Decodable, Hashable, Identifiable {
        var id: String
        var visible: Bool
        var name: String?
        var tentative: Bool
        var place: String?
        var placeKey: String?
        var lat: Double?
        var lng: Double?
        var samePlace: Bool
        var start: Double
        var end: Double
        var people: [String]
        var vehicles: [String]
        var phases: [Phase]
        var location: Place { Place(place: place, placeKey: placeKey, lat: lat, lng: lng) }
    }
    /// `phase` — godziny w fazie innego eventu; `team` — w zespole innego eventu bez godzin w fazach; `meeting`; `absence`.
    struct Busy: Decodable, Hashable, Identifiable {
        var key: String
        var employeeId: String
        var kind: String
        var eventId: String?
        var phaseName: String?
        var title: String?
        var place: String?
        var start: Double
        var end: Double
        var allDay: Bool
        var tentative: Bool
        var detailed: Bool
        var id: String { key }
    }
    struct VehicleBusy: Decodable, Hashable, Identifiable {
        var key: String
        var vehicleId: String
        var kind: String
        var eventId: String
        var start: Double
        var end: Double
        var tentative: Bool
        var detailed: Bool
        var id: String { key }
    }
    var window: Window?
    var here: Place
    var events: [Event]
    var people: [Busy]
    var vehicles: [VehicleBusy]
}

struct ScheduleIssue: Identifiable, Hashable {
    enum Kind: Hashable { case overlap, travel }
    /// `conflict` — pewna kolizja; `possible` — w zespole innego eventu bez godzin w fazach (do sprawdzenia); `travel` — przejazd.
    enum Severity: Hashable { case conflict, possible, travel }
    struct Span: Hashable { var start: Date; var end: Date }
    var id: String
    var kind: Kind
    var severity: Severity
    var resourceId: String
    var start: Date
    var end: Date
    /// Dokładne odcinki kolizji (części godzin w tym evencie, bez przerw między nimi); przejazd — przerwa.
    var ranges: [Span]
    /// Inny event — tylko gdy osoba może go otworzyć.
    var eventId: String?
    var message: String
    var gapMinutes: Int?
}

enum ScheduleContextRules {
    static func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }

    static func event(_ context: ScheduleDayContext, _ id: String?) -> ScheduleDayContext.Event? {
        guard let id else { return nil }
        return context.events.first { $0.id == id }
    }

    /// Nazwa innego eventu: nazwa albo „Inny event” (osoba nie może go otworzyć).
    static func eventName(_ event: ScheduleDayContext.Event?) -> String {
        guard let event, event.visible, let name = event.name, !name.isEmpty else { return "Inny event" }
        return name
    }

    private static func openable(_ context: ScheduleDayContext, _ id: String?) -> String? {
        event(context, id)?.visible == true ? id : nil
    }

    /// „09:00–11:00”, przez północ „12.12 22:00 – 13.12 02:00”.
    static func range(_ start: Date, _ end: Date) -> String {
        if MeetingDates.calendar.isDate(start, inSameDayAs: end) {
            return "\(MeetingDates.format(start, "HH:mm"))–\(MeetingDates.format(end, "HH:mm"))"
        }
        return "\(MeetingDates.format(start, "dd.MM HH:mm")) – \(MeetingDates.format(end, "dd.MM HH:mm"))"
    }

    /// Pasek zajęcia w wierszu osoby: tytuł i szczegóły (miejsce, „w zespole…”, „wstępnie”, godziny).
    static func busyLabel(_ item: ScheduleDayContext.Busy, _ context: ScheduleDayContext) -> (title: String, detail: String) {
        let other = event(context, item.eventId)
        var parts: [String] = []
        let title: String
        switch item.kind {
        case "phase", "team":
            if item.detailed, let other, other.visible {
                let name = eventName(other)
                if item.kind == "phase", let phase = item.phaseName, !phase.isEmpty { title = "\(name) · \(phase)" } else { title = name }
                if let place = other.place { parts.append(place) }
            } else {
                title = "Zajęty — inny event"
            }
            if item.kind == "team" { parts.append("w zespole, bez godzin w fazach") }
        case "meeting":
            if item.detailed, let name = item.title { title = "Spotkanie: \(name)" } else { title = "Spotkanie" }
            if item.detailed, let place = item.place { parts.append(place) }
        default:
            title = item.title ?? "Nieobecność"
        }
        if item.tentative || other?.tentative == true { parts.append("wstępnie") }
        parts.append(item.allDay ? "cały dzień" : range(date(item.start), date(item.end)))
        return (title, parts.joined(separator: " · "))
    }

    /// Pasek innego eventu w wierszu auta.
    static func vehicleBusyLabel(_ item: ScheduleDayContext.VehicleBusy, _ context: ScheduleDayContext) -> (title: String, detail: String) {
        let other = event(context, item.eventId)
        var parts: [String] = []
        let visible = item.detailed && other?.visible == true
        if visible, let place = other?.place { parts.append(place) }
        if item.kind == "team" { parts.append("logistyka") }
        if item.tentative { parts.append("wstępnie") }
        parts.append(range(date(item.start), date(item.end)))
        return (visible ? eventName(other) : "Auto zajęte — inny event", parts.joined(separator: " · "))
    }

    /// Odległość w linii prostej (km).
    static func distanceKm(_ a: (Double, Double), _ b: (Double, Double)) -> Double {
        func rad(_ value: Double) -> Double { value * .pi / 180 }
        let dLat = rad(b.0 - a.0), dLng = rad(b.1 - a.1)
        let h = pow(sin(dLat / 2), 2) + cos(rad(a.0)) * cos(rad(b.0)) * pow(sin(dLng / 2), 2)
        return 2 * 6371 * asin(min(1, sqrt(h)))
    }

    /// Szacowany przejazd (min): to samo miejsce — 0; ze współrzędnych — 1,3 × odległość w linii prostej przy 60 km/h
    /// plus 15 min; różne miejsca bez współrzędnych — 60 min; nieznane miejsce — nil.
    static func travelMinutes(_ a: ScheduleDayContext.Place, _ b: ScheduleDayContext.Place) -> Int? {
        guard let first = a.placeKey, let second = b.placeKey else { return nil }
        if first == second { return 0 }
        if let lat1 = a.lat, let lng1 = a.lng, let lat2 = b.lat, let lng2 = b.lng {
            return 15 + Int((distanceKm((lat1, lng1), (lat2, lng2)) * 1.3).rounded(.up))
        }
        return 60
    }

    /// Wspólne odcinki godzin z zajęciem (scalone, posortowane).
    private static func intersections(_ spans: [(Date, Date)], _ start: Date, _ end: Date) -> [ScheduleIssue.Span] {
        let parts = spans.compactMap { span -> ScheduleIssue.Span? in
            let a = max(span.0, start), b = min(span.1, end)
            return b > a ? ScheduleIssue.Span(start: a, end: b) : nil
        }.sorted { $0.start < $1.start }
        var merged: [ScheduleIssue.Span] = []
        for part in parts {
            if let last = merged.last, part.start <= last.end {
                merged[merged.count - 1].end = max(last.end, part.end)
            } else {
                merged.append(part)
            }
        }
        return merged
    }

    /// Kolizje i za krótkie przerwy na przejazd osoby: jej godziny w tym evencie (`own`) wobec zajęć poza nim.
    static func personIssues(_ employeeId: String, own: [(Date, Date)], _ context: ScheduleDayContext) -> [ScheduleIssue] {
        let spans = own.filter { $0.1 > $0.0 }
        let busy = context.people.filter { $0.employeeId == employeeId }
        guard !spans.isEmpty, !busy.isEmpty else { return [] }
        var issues: [ScheduleIssue] = []
        for item in busy {
            let ranges = intersections(spans, date(item.start), date(item.end))
            guard let first = ranges.first, let last = ranges.map(\.end).max() else { continue }
            let label = busyLabel(item, context)
            let tentative = item.tentative ? " (wstępnie)" : ""
            let possible = item.kind == "team"
            let message = possible
                ? "Możliwa kolizja \(range(first.start, last)): \(label.title) — w zespole bez godzin w fazach, ustal godziny\(tentative)"
                : "Kolizja \(range(first.start, last)): \(label.title)\(tentative)"
            issues.append(ScheduleIssue(id: "\(employeeId):\(item.key):overlap", kind: .overlap, severity: possible ? .possible : .conflict,
                                        resourceId: employeeId, start: first.start, end: last, ranges: ranges,
                                        eventId: openable(context, item.eventId), message: message, gapMinutes: nil))
        }
        let timed = busy.filter { $0.kind != "absence" }
        func check(_ item: ScheduleDayContext.Busy, _ span: (Date, Date), before: Bool) {
            guard item.kind == "phase" || item.kind == "team", let other = event(context, item.eventId),
                  let needed = travelMinutes(other.location, context.here), needed > 0 else { return }
            let gapStart = before ? date(item.end) : span.1
            let gapEnd = before ? span.0 : date(item.start)
            let gap = Int((gapEnd.timeIntervalSince(gapStart) / 60).rounded())
            guard gap < needed else { return }
            let elsewhere = other.place ?? "inne miejsce"
            let here = context.here.place ?? "ten event"
            let route = before ? "\(elsewhere) → \(here)" : "\(here) → \(elsewhere)"
            issues.append(ScheduleIssue(id: "\(employeeId):\(item.key):travel:\(before ? "in" : "out")", kind: .travel, severity: .travel,
                                        resourceId: employeeId, start: gapStart, end: gapEnd, ranges: [ScheduleIssue.Span(start: gapStart, end: gapEnd)],
                                        eventId: openable(context, item.eventId),
                                        message: "Za mało czasu na przejazd \(route): \(gap) min przerwy, potrzeba ok. \(needed) min", gapMinutes: gap))
        }
        for span in spans {
            if let previous = timed.filter({ date($0.end) <= span.0 }).max(by: { $0.end < $1.end }),
               !spans.contains(where: { $0 != span && $0.1 > date(previous.end) && $0.1 <= span.0 }) {
                check(previous, span, before: true)
            }
            if let next = timed.filter({ date($0.start) >= span.1 }).min(by: { $0.start < $1.start }),
               !spans.contains(where: { $0 != span && $0.0 >= span.1 && $0.0 < date(next.start) }) {
                check(next, span, before: false)
            }
        }
        var seen = Set<String>()
        return issues.filter { seen.insert($0.id).inserted }.sorted { $0.start < $1.start }
    }

    /// Kolizje auta: jego czas w tym evencie wobec użycia w innych eventach.
    static func vehicleIssues(_ vehicleId: String, own: [(Date, Date)], _ context: ScheduleDayContext) -> [ScheduleIssue] {
        let spans = own.filter { $0.1 > $0.0 }
        return context.vehicles.filter { $0.vehicleId == vehicleId }.compactMap { item -> ScheduleIssue? in
            let ranges = intersections(spans, date(item.start), date(item.end))
            guard let first = ranges.first, let last = ranges.map(\.end).max() else { return nil }
            let name = item.detailed ? eventName(event(context, item.eventId)) : "Inny event"
            let tentative = item.tentative ? " (wstępnie)" : ""
            return ScheduleIssue(id: "\(vehicleId):\(item.key):overlap", kind: .overlap, severity: .conflict, resourceId: vehicleId,
                                 start: first.start, end: last, ranges: ranges, eventId: openable(context, item.eventId),
                                 message: "Kolizja auta \(range(first.start, last)): \(name)\(tentative)", gapMinutes: nil)
        }.sorted { $0.start < $1.start }
    }

    /// Paski toru innego eventu: fazy w dniach eventu, a bez faz — termin eventu.
    static func laneBars(_ event: ScheduleDayContext.Event) -> [ScheduleDayContext.Phase] {
        event.phases.isEmpty ? [.init(id: "\(event.id):span", name: nil, color: nil, start: event.start, end: event.end)] : event.phases
    }

    /// Zakres osi z kontekstem (tory, zajęcia ludzi i aut), przycięty do dni eventu.
    static func contextRange(_ context: ScheduleDayContext) -> (Date, Date)? {
        guard let window = context.window else { return nil }
        var spans: [(Double, Double)] = []
        for event in context.events { spans += laneBars(event).map { phase in (phase.start, phase.end) } }
        spans += context.people.filter { item in !item.allDay }.map { item in (item.start, item.end) }
        spans += context.vehicles.map { item in (item.start, item.end) }
        var from: Double?, to: Double?
        for span in spans {
            let a = max(span.0, window.start), b = min(span.1, window.end)
            guard b > a else { continue }
            from = min(from ?? a, a)
            to = max(to ?? b, b)
        }
        guard let from, let to, to > from else { return nil }
        return (date(from), date(to))
    }

    /// Opis toru: miejsce, wspólni ludzie i auta (nazwy z harmonogramu tego eventu), „wstępnie”.
    static func laneMeta(_ event: ScheduleDayContext.Event, person: (String) -> String?, vehicle: (String) -> String?) -> String {
        var parts: [String] = []
        if event.visible, let place = event.place { parts.append(place) }
        let people = event.people.compactMap(person)
        if !people.isEmpty { parts.append("wspólni: \(people.joined(separator: ", "))") }
        let vehicles = event.vehicles.compactMap(vehicle)
        if !vehicles.isEmpty { parts.append("\(vehicles.count > 1 ? "auta" : "auto"): \(vehicles.joined(separator: ", "))") }
        if event.tentative { parts.append("wstępnie") }
        return parts.joined(separator: " · ")
    }
}

/// Kolory zajęć poza eventem: inne eventy, spotkania, nieobecności (jak CRM).
enum ScheduleGhostColor {
    static let event = CrmTheme.rgb(0x94a3b8)
    static let meeting = CrmTheme.rgb(0xa78bfa)
    static let absence = CrmTheme.rgb(0xf59e0b)
}

/// Pasek w paski — event bez dostępu.
private struct ScheduleMaskedFill: View {
    var body: some View {
        Canvas { context, size in
            var x: CGFloat = -size.height
            while x < size.width {
                var path = Path()
                path.move(to: CGPoint(x: x, y: size.height))
                path.addLine(to: CGPoint(x: x + size.height, y: 0))
                context.stroke(path, with: .color(.primary.opacity(0.12)), lineWidth: 3)
                x += 9
            }
        }
    }
}

// MARK: „Inne eventy tego dnia” — niskie tory tuż pod fazami

@MainActor struct ScheduleContextLanes: View {
    let scale: TimelineScale
    let context: ScheduleDayContext
    var personName: (String) -> String?
    var vehicleName: (String) -> String?
    var onOpen: (String) -> Void
    @Environment(\.crmTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(context.events) { event in lane(event) }
        }
        .padding(.bottom, 4)
        .frame(width: scale.width, alignment: .leading)
    }

    private func lane(_ event: ScheduleDayContext.Event) -> some View {
        let start = ScheduleContextRules.date(event.start), end = ScheduleContextRules.date(event.end)
        let x = max(0, scale.x(max(start, scale.start)))
        let width = max(6, min(scale.width - x, scale.x(min(end, scale.end)) - x))
        return ZStack(alignment: .topLeading) {
            // Cały termin innego eventu — tło toru, na nim jego fazy.
            RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.12), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
                .background(Color.primary.opacity(0.02), in: RoundedRectangle(cornerRadius: 6))
                .frame(width: width, height: 28)
                .offset(x: x)
            ForEach(ScheduleContextRules.laneBars(event)) { phase in bar(phase, event) }
        }
        .frame(width: scale.width, height: 28, alignment: .topLeading)
    }

    private func bar(_ phase: ScheduleDayContext.Phase, _ event: ScheduleDayContext.Event) -> some View {
        let start = ScheduleContextRules.date(phase.start), end = ScheduleContextRules.date(phase.end)
        let x = max(0, scale.x(max(start, scale.start)))
        let width = max(6, min(scale.width - x, scale.x(min(end, scale.end)) - x))
        let color = event.visible ? (CrmTheme.hex(phase.color) ?? ScheduleGhostColor.event) : ScheduleGhostColor.event
        let name = ScheduleContextRules.eventName(event)
        let phaseName = event.visible ? (phase.name ?? "Termin eventu") : "Zajęte"
        let range = ScheduleContextRules.range(start, end)
        let meta = ScheduleContextRules.laneMeta(event, person: personName, vehicle: vehicleName)
        return HStack(spacing: 4) {
            if event.samePlace { Image(systemName: "mappin.and.ellipse").font(.caption2).foregroundStyle(theme.accent) }
            Text(name).font(.caption.weight(.semibold)).lineLimit(1)
            Text("· \(phaseName) · \(range)").font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 5)
        .frame(width: width, height: 24, alignment: .leading)
        .background {
            if event.visible { RoundedRectangle(cornerRadius: 4).fill(color.opacity(0.18)) } else { ScheduleMaskedFill().clipShape(RoundedRectangle(cornerRadius: 4)) }
        }
        .overlay(alignment: .leading) { Rectangle().fill(color).frame(width: 3) }
        .overlay { RoundedRectangle(cornerRadius: 4).strokeBorder(color.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: event.phases.isEmpty ? [4, 3] : [])) }
        .clipShape(RoundedRectangle(cornerRadius: 4))
        .opacity(0.7)
        .contentShape(RoundedRectangle(cornerRadius: 4))
        .offset(x: x, y: 2)
        .onTapGesture { if event.visible { onOpen(event.id) } }
        .help(scheduleLaneHelp(name: name, phase: phaseName, range: range, meta: meta, samePlace: event.samePlace, tentative: event.tentative, canOpen: event.visible))
    }
}

private func scheduleLaneHelp(name: String, phase: String, range: String, meta: String, samePlace: Bool, tentative: Bool, canOpen: Bool) -> String {
    var lines = ["\(name) · \(phase)", range]
    if !meta.isEmpty { lines.append(meta) }
    if samePlace { lines.append("To samo miejsce") }
    if tentative { lines.append("Wstępnie (zapytanie lub oferta)") }
    lines.append(canOpen ? "Kliknij, aby otworzyć event" : "Nie masz dostępu do tego eventu")
    return lines.joined(separator: "\n")
}

private extension ScheduleIssue.Severity {
    var color: Color {
        switch self {
        case .conflict: return CrmTheme.rgb(0xef4444)
        case .possible, .travel: return CrmTheme.rgb(0xf59e0b)
        }
    }
}

// MARK: Zajęcia poza eventem — wąski wiersz „↳” pod osobą albo autem

@MainActor struct ScheduleRowContext: View {
    struct Item: Identifiable {
        var id: String
        var start: Date
        var end: Date
        var title: String
        var detail: String
        var color: Color
        /// „W zespole, bez godzin w fazach” / dostępność auta z logistyki — przerywana ramka.
        var loose: Bool
        /// Event bez dostępu — paski zamiast koloru.
        var masked: Bool
        var eventId: String?
    }
    let scale: TimelineScale
    let items: [Item]
    let issues: [ScheduleIssue]
    var onOpen: (String) -> Void

    var body: some View {
        ZStack(alignment: .topLeading) {
            Rectangle().fill(Color.primary.opacity(0.015)).frame(width: scale.width, height: 22)
            ForEach(items) { item in ghost(item) }
            ForEach(issues) { issue in
                ForEach(Array(issue.ranges.enumerated()), id: \.offset) { index, span in segment(issue, span, badge: index == 0) }
            }
        }
        .frame(width: scale.width, height: 22, alignment: .topLeading)
    }

    private func ghost(_ item: Item) -> some View {
        let x = max(0, scale.x(max(item.start, scale.start)))
        let width = max(6, min(scale.width - x, scale.x(min(item.end, scale.end)) - x))
        return HStack(spacing: 4) {
            Text("↳").font(.caption2).foregroundStyle(.tertiary)
            Text(item.title).font(.caption2.weight(.medium)).lineLimit(1)
            Text(item.detail).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)
        .frame(width: width, height: 16, alignment: .leading)
        .background {
            if item.masked { ScheduleMaskedFill().clipShape(RoundedRectangle(cornerRadius: 3)) } else { RoundedRectangle(cornerRadius: 3).fill(item.color.opacity(0.14)) }
        }
        .overlay { RoundedRectangle(cornerRadius: 3).strokeBorder(item.color.opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: item.loose ? [4, 3] : [])) }
        .opacity(0.8)
        .contentShape(RoundedRectangle(cornerRadius: 3))
        .offset(x: x, y: 3)
        .onTapGesture { if let id = item.eventId, !item.masked { onOpen(id) } }
        .help(item.eventId != nil && !item.masked ? "Poza tym eventem: \(item.title)\n\(item.detail)\nKliknij, aby otworzyć event" : "Poza tym eventem: \(item.title)\n\(item.detail)")
    }

    private func segment(_ issue: ScheduleIssue, _ span: ScheduleIssue.Span, badge: Bool) -> some View {
        let x = max(0, scale.x(max(span.start, scale.start)))
        let width = max(3, min(scale.width - x, scale.x(min(span.end, scale.end)) - x))
        let color = issue.severity.color
        let label: String = issue.severity == .travel ? "\(issue.gapMinutes ?? 0) min na przejazd" : issue.severity == .possible ? "Sprawdź godziny" : "Kolizja"
        return ZStack(alignment: .leading) {
            RoundedRectangle(cornerRadius: 3).fill(color.opacity(0.28))
                .overlay { RoundedRectangle(cornerRadius: 3).strokeBorder(color, lineWidth: 1) }
            if badge {
                Label(label, systemImage: issue.severity == .travel ? "car.side" : "exclamationmark.triangle.fill")
                    .font(.system(size: 10, weight: .semibold)).foregroundStyle(.white)
                    .padding(.horizontal, 4)
                    .background(color, in: RoundedRectangle(cornerRadius: 3))
                    .fixedSize()
                    .padding(.leading, 2)
            }
        }
        .frame(width: width, height: 20)
        .offset(x: x, y: 1)
        .help(issue.message)
    }
}

/// W wierszu osoby albo auta: cienka linia pod godzinami, które kolidują (bez zasłaniania pasków).
@MainActor struct ScheduleConflictMarks: View {
    let scale: TimelineScale
    let issues: [ScheduleIssue]
    let rowHeight: CGFloat

    var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(issues) { issue in
                ForEach(Array(issue.ranges.enumerated()), id: \.offset) { _, span in
                    let x = max(0, scale.x(max(span.start, scale.start)))
                    Capsule().fill(issue.severity.color)
                        .frame(width: max(3, min(scale.width - x, scale.x(min(span.end, scale.end)) - x)), height: 3)
                        .offset(x: x, y: rowHeight - 3)
                }
            }
        }
        .frame(width: scale.width, height: rowHeight, alignment: .topLeading)
        .allowsHitTesting(false)
    }
}

// MARK: Lista kolizji i przejazdów nad osią

@MainActor struct ScheduleIssuesBox: View {
    struct IssueGroup { var name: String; var issues: [ScheduleIssue] }
    private struct Line: Identifiable { var name: String; var issue: ScheduleIssue; var id: String { issue.id } }
    let groups: [IssueGroup]
    var onOpen: (String) -> Void
    @State private var expanded = false

    var body: some View {
        let lines = groups.flatMap { group in group.issues.map { Line(name: group.name, issue: $0) } }
        let overlaps = lines.filter { $0.issue.severity == .conflict }.count
        let possible = lines.filter { $0.issue.severity == .possible }.count
        let travel = lines.filter { $0.issue.severity == .travel }.count
        let summary = [overlaps > 0 ? "kolizje: \(overlaps)" : nil, possible > 0 ? "do sprawdzenia: \(possible)" : nil,
                       travel > 0 ? "za mało czasu na przejazd: \(travel)" : nil].compactMap { $0 }.joined(separator: " · ")
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(overlaps > 0 ? CrmTheme.rgb(0xf87171) : CrmTheme.rgb(0xf59e0b))
                Text("Ten sam dzień w innych eventach").font(.callout.weight(.medium))
                Text(summary).font(.caption).foregroundStyle(.secondary)
            }
            ForEach(expanded ? lines : Array(lines.prefix(4))) { line in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(line.name).font(.caption.weight(.semibold))
                        .foregroundStyle(line.issue.severity == .conflict ? CrmTheme.rgb(0xf87171) : CrmTheme.rgb(0xf59e0b))
                    Text(line.issue.message).font(.caption).foregroundStyle(.secondary)
                    if let id = line.issue.eventId {
                        Button("otwórz") { onOpen(id) }.buttonStyle(.link).linkCursor().font(.caption)
                    }
                }
            }
            if lines.count > 4 {
                Button(expanded ? "Pokaż mniej" : "Pokaż wszystkie (\(lines.count))") { expanded.toggle() }.buttonStyle(.link).linkCursor().font(.caption)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background((overlaps > 0 ? Color.red : Color.orange).opacity(0.06))
    }
}
