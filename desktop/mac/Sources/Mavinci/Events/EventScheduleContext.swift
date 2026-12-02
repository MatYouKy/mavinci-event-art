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
    var id: String
    var kind: Kind
    var resourceId: String
    var start: Date
    var end: Date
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

    private static func overlap(_ spans: [(Date, Date)], _ start: Date, _ end: Date) -> (Date, Date)? {
        var from: Date?, to: Date?
        for span in spans {
            let a = max(span.0, start), b = min(span.1, end)
            if b > a {
                from = min(from ?? a, a)
                to = max(to ?? b, b)
            }
        }
        guard let from, let to, to > from else { return nil }
        return (from, to)
    }

    /// Kolizje i za krótkie przerwy na przejazd osoby: jej godziny w tym evencie (`own`) wobec zajęć poza nim.
    static func personIssues(_ employeeId: String, own: [(Date, Date)], _ context: ScheduleDayContext) -> [ScheduleIssue] {
        let spans = own.filter { $0.1 > $0.0 }
        let busy = context.people.filter { $0.employeeId == employeeId }
        guard !spans.isEmpty, !busy.isEmpty else { return [] }
        var issues: [ScheduleIssue] = []
        for item in busy {
            guard let hit = overlap(spans, date(item.start), date(item.end)) else { continue }
            let label = busyLabel(item, context)
            let team = item.kind == "team" ? " (w zespole, bez godzin w fazach)" : ""
            let tentative = item.tentative ? " (wstępnie)" : ""
            issues.append(ScheduleIssue(id: "\(employeeId):\(item.key):overlap", kind: .overlap, resourceId: employeeId, start: hit.0, end: hit.1,
                                        eventId: openable(context, item.eventId),
                                        message: "Kolizja \(range(hit.0, hit.1)): \(label.title)\(team)\(tentative)", gapMinutes: nil))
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
            issues.append(ScheduleIssue(id: "\(employeeId):\(item.key):travel:\(before ? "in" : "out")", kind: .travel, resourceId: employeeId,
                                        start: gapStart, end: gapEnd, eventId: openable(context, item.eventId),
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
            guard let hit = overlap(spans, date(item.start), date(item.end)) else { return nil }
            let name = item.detailed ? eventName(event(context, item.eventId)) : "Inny event"
            let tentative = item.tentative ? " (wstępnie)" : ""
            return ScheduleIssue(id: "\(vehicleId):\(item.key):overlap", kind: .overlap, resourceId: vehicleId, start: hit.0, end: hit.1,
                                 eventId: openable(context, item.eventId), message: "Kolizja auta \(range(hit.0, hit.1)): \(name)\(tentative)", gapMinutes: nil)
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

// MARK: „Inne eventy tego dnia” — tory pod fazami

@MainActor struct ScheduleContextLanes: View {
    let scale: TimelineScale
    let zoom: TimelineZoom
    let context: ScheduleDayContext
    var personName: (String) -> String?
    var vehicleName: (String) -> String?
    var onOpen: (String) -> Void
    @State private var open = true
    @Environment(\.crmTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Button { open.toggle() } label: {
                    HStack(spacing: 4) {
                        Image(systemName: open ? "chevron.down" : "chevron.right").font(.caption2.weight(.semibold))
                        Text("INNE EVENTY TEGO DNIA").font(.caption.weight(.semibold))
                        Text("\(context.events.count)").font(.caption2.weight(.medium)).padding(.horizontal, 6).padding(.vertical, 1)
                            .background(Color.primary.opacity(0.1), in: Capsule())
                    }
                    .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                Text("Wspólni ludzie, auta albo to samo miejsce · tylko do odczytu").font(.caption2).foregroundStyle(.tertiary)
                Spacer(minLength: 0)
            }
            .frame(width: scale.width, alignment: .leading)
            if open {
                ForEach(context.events) { event in lane(event) }
            }
        }
    }

    private func lane(_ event: ScheduleDayContext.Event) -> some View {
        let bars = ScheduleContextRules.laneBars(event)
        let firstX = max(0, scale.x(ScheduleContextRules.date(bars.map(\.start).min() ?? event.start)))
        let meta = ScheduleContextRules.laneMeta(event, person: personName, vehicle: vehicleName)
        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                if event.visible {
                    Button(ScheduleContextRules.eventName(event)) { onOpen(event.id) }
                        .buttonStyle(.link).linkCursor().font(.caption.weight(.semibold)).help("Otwórz event")
                } else {
                    Text(ScheduleContextRules.eventName(event)).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                        .help("Nie masz dostępu do tego eventu")
                }
                if event.samePlace {
                    Label("To samo miejsce", systemImage: "mappin.and.ellipse").font(.caption2).foregroundStyle(theme.accent)
                        .padding(.horizontal, 6).padding(.vertical, 1)
                        .background(theme.accent.opacity(0.12), in: Capsule())
                }
                if !meta.isEmpty { Text(meta).font(.caption2).foregroundStyle(.tertiary).lineLimit(1) }
            }
            .fixedSize()
            .offset(x: min(firstX, max(0, scale.width - 420)))
            ZStack(alignment: .topLeading) {
                TimelineGrid(scale: scale, zoom: zoom, height: 30)
                ForEach(bars) { phase in bar(phase, event) }
            }
            .frame(width: scale.width, height: 30, alignment: .topLeading)
        }
        .padding(.vertical, 2)
        .frame(width: scale.width, alignment: .leading)
    }

    private func bar(_ phase: ScheduleDayContext.Phase, _ event: ScheduleDayContext.Event) -> some View {
        let start = ScheduleContextRules.date(phase.start), end = ScheduleContextRules.date(phase.end)
        let x = max(0, scale.x(max(start, scale.start)))
        let width = max(6, min(scale.width - x, scale.x(min(end, scale.end)) - x))
        let color = event.visible ? (CrmTheme.hex(phase.color) ?? ScheduleGhostColor.event) : ScheduleGhostColor.event
        let label = event.visible ? (phase.name ?? "Termin eventu") : "Zajęte"
        let range = ScheduleContextRules.range(start, end)
        let name = ScheduleContextRules.eventName(event)
        return HStack(spacing: 6) {
            Text(label).font(.caption.weight(.medium)).lineLimit(1)
            Text(range).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 6)
        .frame(width: width, height: 30, alignment: .leading)
        .background {
            if event.visible { RoundedRectangle(cornerRadius: 6).fill(color.opacity(0.18)) } else { ScheduleMaskedFill().clipShape(RoundedRectangle(cornerRadius: 6)) }
        }
        .overlay {
            RoundedRectangle(cornerRadius: 6).strokeBorder(color.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: event.phases.isEmpty ? [4, 3] : []))
        }
        .opacity(0.7)
        .contentShape(RoundedRectangle(cornerRadius: 6))
        .offset(x: x)
        .onTapGesture { if event.visible { onOpen(event.id) } }
        .help(scheduleLaneHelp(name: name, phase: event.visible ? phase.name : nil, range: range, tentative: event.tentative, canOpen: event.visible))
    }
}

private func scheduleLaneHelp(name: String, phase: String?, range: String, tentative: Bool, canOpen: Bool) -> String {
    var lines = [phase.map { "\(name) · \($0)" } ?? name, range]
    if tentative { lines.append("Wstępnie (zapytanie lub oferta)") }
    if canOpen { lines.append("Kliknij, aby otworzyć event") }
    return lines.joined(separator: "\n")
}

// MARK: Zajęcia poza eventem w wierszu osoby albo auta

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
    let rowHeight: CGFloat
    var onOpen: (String) -> Void

    var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(items) { item in ghost(item) }
            ForEach(issues) { issue in marker(issue) }
        }
        .frame(width: scale.width, height: rowHeight, alignment: .topLeading)
    }

    private func ghost(_ item: Item) -> some View {
        let x = max(0, scale.x(max(item.start, scale.start)))
        let width = max(6, min(scale.width - x, scale.x(min(item.end, scale.end)) - x))
        let range = item.detail.components(separatedBy: " · ").last ?? ""
        return HStack(spacing: 6) {
            Text(item.title).font(.caption.weight(.medium)).lineLimit(1)
            Text(range).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 6)
        .frame(width: width, height: rowHeight - 8, alignment: .leading)
        .background {
            if item.masked { ScheduleMaskedFill().clipShape(RoundedRectangle(cornerRadius: 5)) } else { RoundedRectangle(cornerRadius: 5).fill(item.color.opacity(0.16)) }
        }
        .overlay {
            RoundedRectangle(cornerRadius: 5).strokeBorder(item.color.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: item.loose ? [4, 3] : []))
        }
        .opacity(0.6)
        .contentShape(RoundedRectangle(cornerRadius: 5))
        .offset(x: x, y: 4)
        .onTapGesture { if let id = item.eventId, !item.masked { onOpen(id) } }
        .help(item.eventId != nil && !item.masked ? "\(item.title)\n\(item.detail)\nKliknij, aby otworzyć event" : "\(item.title)\n\(item.detail)")
    }

    private func marker(_ issue: ScheduleIssue) -> some View {
        let x = max(0, scale.x(max(issue.start, scale.start)))
        let width = max(3, min(scale.width - x, scale.x(min(issue.end, scale.end)) - x))
        let color = issue.kind == .travel ? CrmTheme.rgb(0xf59e0b) : CrmTheme.rgb(0xef4444)
        let badge = issue.kind == .travel ? "\(issue.gapMinutes ?? 0) min" : "Kolizja"
        return ZStack(alignment: .top) {
            Rectangle().fill(color.opacity(0.22))
                .overlay(alignment: .leading) { Rectangle().fill(color).frame(width: 2) }
                .overlay(alignment: .trailing) { Rectangle().fill(color).frame(width: 2) }
                .allowsHitTesting(false)
            Label(badge, systemImage: issue.kind == .travel ? "car.side" : "exclamationmark.triangle.fill")
                .font(.system(size: 10, weight: .semibold)).foregroundStyle(.white)
                .padding(.horizontal, 4).padding(.vertical, 1)
                .background(color, in: RoundedRectangle(cornerRadius: 3))
                .fixedSize()
                .padding(.top, 2)
                .help(issue.message)
        }
        .frame(width: width, height: rowHeight)
        .offset(x: x)
        .zIndex(40)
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
        let overlaps = lines.filter { $0.issue.kind == .overlap }.count
        let travel = lines.count - overlaps
        let summary = [overlaps > 0 ? "kolizje: \(overlaps)" : nil, travel > 0 ? "za mało czasu na przejazd: \(travel)" : nil].compactMap { $0 }.joined(separator: " · ")
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(CrmTheme.rgb(0xf87171))
                Text("Ten sam dzień w innych eventach").font(.callout.weight(.medium))
                Text(summary).font(.caption).foregroundStyle(.secondary)
            }
            ForEach(expanded ? lines : Array(lines.prefix(4))) { line in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(line.name).font(.caption.weight(.semibold))
                        .foregroundStyle(line.issue.kind == .travel ? CrmTheme.rgb(0xf59e0b) : CrmTheme.rgb(0xf87171))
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
        .background(Color.red.opacity(0.06))
    }
}
