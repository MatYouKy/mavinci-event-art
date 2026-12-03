import SwiftUI

// MARK: Strona → „SEO i indeksowanie” → „Harmonogram zgłoszeń do Google” (1:1 z CRM `SeoSchedulePanel.tsx`, u349). Google
// przyjmuje ok. 10 próśb o zindeksowanie dziennie, więc codziennie o wybranej godzinie CRM układa listę kolejnych stron według
// znaczenia dla ruchu, sprawdza w Google, których jeszcze nie ma w indeksie, i wysyła powiadomienie. Przy każdej stronie
// „Zgłoś w Google” (Search Console → „Poproś o zindeksowanie”); niżej plan kolejnych dni i strony do poprawy.
// API: `op=seo` (pole `schedule`), `seoSchedule`, `seoPlanPrepare`, `seoPlanStatus` (`websiteSeoSchedule.server.ts`).
// u351: podsumowanie (w indeksie, czeka na Google, do zgłoszenia, błędy), faza (wszystko zgłoszone / indeksowanie zakończone),
// „Błędy i problemy” z opisem, co się stało, i dziennik zdarzeń harmonogramu.

struct SeoPlanItem: Codable, Hashable, Identifiable {
    var url: String
    var path: String
    var label: String
    var reason: String
    var score: Int
    var status: String
    var done: Bool
    var indexed: Bool
    var requestedAt: String?
    /// Błędy i problemy: od kiedy.
    var since: String?
    var id: String { url }
}

struct SeoIndexSummary: Codable, Hashable {
    var total: Int
    var indexed: Int
    var waiting: Int
    var queue: Int
    var errors: Int
}

struct SeoIndexEvent: Codable, Hashable, Identifiable {
    var id: String
    var at: String
    var kind: String
    var url: String?
    var path: String?
    var message: String
    var byName: String?
}

struct SeoPlanDay: Codable, Hashable, Identifiable {
    var day: String
    var items: [SeoPlanItem]
    var id: String { day }
}

struct SeoScheduleRecipient: Codable, Hashable, Identifiable {
    var id: String
    var name: String
}

struct SeoScheduleToday: Codable, Hashable {
    var day: String
    var status: String
    var error: String?
    var items: [SeoPlanItem]
    var source: String?
    var createdByName: String?
    var finishedAt: String?
    var checked: Int
    var skipped: Int
}

struct SeoIndexSchedule: Codable, Hashable {
    var enabled: Bool
    var dailyLimit: Int
    var sendHour: Int
    var recipients: [SeoScheduleRecipient]
    var notifyMe: Bool
    var canEdit: Bool
    var googleConnected: Bool
    var today: SeoScheduleToday
    var upcoming: [SeoPlanDay]
    var remaining: Int
    var daysNeeded: Int
    var needsFix: [SeoPlanItem]
    /// active — są strony do zgłoszenia, submitted — wszystko zgłoszone (czekamy na Google), done — indeksowanie zakończone.
    var phase: String?
    var phaseAt: String?
    var summary: SeoIndexSummary?
    var events: [SeoIndexEvent]?
}

struct SeoPlanStatus: Codable {
    var day: String
    var status: String
    var error: String?
}

extension WebsiteStore {
    /// Stan listy na dziś wybranej strony marki (odpytywanie w czasie przygotowania); błąd — nil (kolejna próba za chwilę).
    func seoPlanStatus() async -> SeoPlanStatus? {
        var query = ["op": "seoPlanStatus"]
        if !seoSite.isEmpty { query["site"] = seoSite }
        return try? await get(SeoPlanStatus.self, query)
    }
}

/// „stron” / „strona” / „strony”.
func seoPagesWord(_ count: Int) -> String {
    if count == 1 { return "strona" }
    let units = count % 10, tens = count % 100
    return (2...4).contains(units) && !(12...14).contains(tens) ? "strony" : "stron"
}

@MainActor struct WebsiteSeoScheduleSection: View {
    let schedule: SeoIndexSchedule
    let requestedToday: Int
    /// mavinci.pl (kolejność: Olsztyn, region, oferty MAVINCI) — inne strony marek mają kolejność ogólną.
    var own = true
    /// Operacja SEO z modalnym wskaźnikiem (nowy stan panelu).
    let act: (String, [String: JSONValue], String) async -> Void
    let submit: (String) -> Void
    let openConsole: (String) -> Void
    let copy: (String) -> Void
    @State private var toggledDays: Set<String> = []

    private static let hours = Array(8...14)
    private static let limits = Array(1...12)

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("Harmonogram zgłoszeń do Google", systemImage: "calendar.badge.clock").font(.title3.weight(.light))
                Spacer()
                Text(schedule.enabled ? "Codziennie o \(schedule.sendHour):00 — \(schedule.dailyLimit) \(seoPagesWord(schedule.dailyLimit))" : "Wyłączony")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(Capsule().fill((schedule.enabled ? Color.green : Color.gray).opacity(0.18)))
                    .foregroundStyle(schedule.enabled ? Color.green : Color.secondary)
            }
            Text(intro).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            settings
            if let summary = schedule.summary { summaryRow(summary) }
            phaseBanner
            todayBox
            plan
            if !schedule.needsFix.isEmpty { fixes }
            if let events = schedule.events, !events.isEmpty { journal(events) }
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color.accentColor.opacity(0.06)))
    }

    private var intro: String {
        let order = own ? "strona główna, Olsztyn i Warmia i Mazury, główne oferty, duże rynki" : "strona główna, główne sekcje oferty, usługi i atrakcje"
        let base = "Google przyjmuje ok. 10 próśb o zindeksowanie dziennie (osobno dla każdej domeny). Codziennie o wybranej godzinie CRM układa listę kolejnych stron — od najważniejszych dla ruchu: \(order), strony z wyświetleniami w Google, nowe i zmienione — sprawdza w Google, których jeszcze nie ma w indeksie, i wysyła powiadomienie. Przy każdej stronie „Zgłoś w Google”, a w Search Console „Poproś o zindeksowanie” (Google nie pozwala zgłaszać zwykłych stron automatycznie)."
        let google = " Bez połączenia z Google Search Console lista nie sprawdza, które strony są już w indeksie — połącz Google w ustawieniach marketingu."
        return schedule.googleConnected ? base : "\(base)\(google)"
    }

    // MARK: Ustawienia
    @ViewBuilder private var settings: some View {
        if schedule.canEdit {
            HStack(spacing: 18) {
                Toggle("Codziennie przygotowuj listę", isOn: Binding(get: { schedule.enabled }, set: { value in
                    save(["enabled": .bool(value)], value ? "Harmonogram włączony." : "Harmonogram wyłączony.")
                }))
                Picker("Godzina", selection: Binding(get: { schedule.sendHour }, set: { value in
                    save(["sendHour": .number(Double(value))], "Zmieniono godzinę listy.")
                })) {
                    ForEach(Self.hours, id: \.self) { hour in Text("\(hour):00").tag(hour) }
                }
                .fixedSize()
                Picker("Stron dziennie", selection: Binding(get: { schedule.dailyLimit }, set: { value in
                    save(["dailyLimit": .number(Double(value))], "Zmieniono liczbę stron dziennie.")
                })) {
                    ForEach(Self.limits, id: \.self) { limit in Text("\(limit)").tag(limit) }
                }
                .fixedSize()
                Toggle("Powiadamiaj mnie", isOn: Binding(get: { schedule.notifyMe }, set: { value in
                    save(["notifyMe": .bool(value)], value ? "Dostaniesz powiadomienie o liście." : "Wyłączono powiadomienie o liście.")
                }))
            }
            .toggleStyle(.checkbox)
            .controlSize(.small)
        } else {
            Text("Harmonogram zmienia osoba z uprawnieniem do edycji strony WWW.").font(.caption).foregroundStyle(.secondary)
        }
        Text(recipientsText).font(.caption2).foregroundStyle(.secondary)
    }

    private var recipientsText: String {
        guard !schedule.recipients.isEmpty else { return "Nikt nie dostaje powiadomienia o liście — zaznacz „Powiadamiaj mnie”." }
        let names = schedule.recipients.map(\.name).joined(separator: ", ")
        return "Powiadomienie o liście: \(names). Dochodzi między 8:00 a 15:00."
    }

    private func save(_ values: [String: JSONValue], _ success: String) {
        var body = values
        body["op"] = .string("seoSchedule")
        Task { await act("Zapisuję harmonogram", body, success) }
    }

    private func prepare() {
        Task { await act("Przygotowuję listę na dziś", ["op": .string("seoPlanPrepare")], "Przygotowuję listę — sprawdzam strony w Google.") }
    }

    // MARK: Dziś
    private var todayBox: some View {
        let today = schedule.today
        let done = today.items.filter { $0.done || $0.indexed }.count
        return VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(dayLabel(today.day)).font(.callout.weight(.medium))
                Spacer()
                if today.status == "ready" && !today.items.isEmpty {
                    Text("Zgłoszono \(done) z \(today.items.count)").font(.caption)
                    ProgressView(value: Double(done), total: Double(today.items.count)).frame(width: 120)
                }
            }
            .padding(10)
            Divider()
            switch today.status {
            case "preparing":
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Przygotowuję listę — sprawdzam w Google, których stron jeszcze nie ma w indeksie (zwykle do minuty).").font(.callout).foregroundStyle(.secondary)
                }
                .padding(10)
            case "failed":
                HStack {
                    Text(today.error ?? "Nie udało się przygotować listy.").font(.callout).foregroundStyle(.red)
                    Spacer()
                    if schedule.canEdit { Button { prepare() } label: { Label("Spróbuj ponownie", systemImage: "arrow.counterclockwise") } }
                }
                .padding(10)
            case "ready":
                if today.items.isEmpty {
                    Text(requestedToday >= schedule.dailyLimit ? "Dzisiejszy limit zgłoszeń jest już wykorzystany — kolejne strony jutro."
                         : schedule.phase == "done" ? "Indeksowanie zakończone — dziś nie ma nic do zgłoszenia."
                         : "Wszystkie strony są w indeksie albo zgłoszone — dziś nie ma nic do zgłoszenia.")
                        .font(.callout).foregroundStyle(.secondary).padding(10)
                }
                ForEach(Array(today.items.enumerated()), id: \.element.id) { index, item in
                    row(item, number: index + 1).padding(.horizontal, 10).padding(.vertical, 6)
                    Divider()
                }
                Text(footer).font(.caption2).foregroundStyle(.secondary).padding(10)
            default:
                HStack {
                    Text(schedule.enabled ? "Lista na dziś pojawi się o \(schedule.sendHour):00 — podgląd w planie poniżej." : "Harmonogram jest wyłączony — listę na dziś możesz przygotować teraz.")
                        .font(.callout).foregroundStyle(.secondary)
                    Spacer()
                    if schedule.canEdit { Button { prepare() } label: { Label("Przygotuj listę na dziś teraz", systemImage: "calendar.badge.clock") } }
                }
                .padding(10)
            }
        }
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.05)))
    }

    private var footer: String {
        let today = schedule.today
        var parts: [String] = []
        if today.source == "manual" {
            parts.append(today.createdByName.map { "Przygotowana ręcznie (\($0))" } ?? "Przygotowana ręcznie")
        } else {
            parts.append("Przygotowana z harmonogramu")
        }
        if let finished = today.finishedAt, let time = clock(finished) { parts[0] = "\(parts[0]) o \(time)" }
        if schedule.googleConnected { parts.append("sprawdzono w Google: \(today.checked), pominięto już zindeksowane: \(today.skipped)") }
        parts.append("dziś oznaczono jako zgłoszone: \(requestedToday) / ok. \(schedule.dailyLimit)")
        return parts.joined(separator: " · ")
    }

    // MARK: Plan
    private var plan: some View {
        let shown = schedule.upcoming.reduce(0) { $0 + $1.items.count }
        return VStack(alignment: .leading, spacing: 6) {
            Text("Plan na kolejne dni").font(.callout.weight(.medium))
            Text(planIntro).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            ForEach(Array(schedule.upcoming.enumerated()), id: \.element.id) { index, day in
                DisclosureGroup(isExpanded: expanded(day.day, first: index == 0)) {
                    VStack(spacing: 0) {
                        ForEach(day.items) { item in row(item, number: nil).padding(.vertical, 5); Divider() }
                    }
                } label: {
                    let preview = day.day == schedule.today.day ? " (podgląd)" : ""
                    Text("\(dayLabel(day.day))\(preview) — \(day.items.count) \(seoPagesWord(day.items.count))").font(.callout)
                }
            }
            if schedule.remaining > shown {
                Text("…i kolejne \(schedule.remaining - shown) w dalszych dniach.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private var planIntro: String {
        guard schedule.remaining > 0 else { return "Kolejka jest pusta — nowe i zmienione strony wejdą do niej same." }
        let days = schedule.daysNeeded == 1 ? "dzień" : "dni"
        return "W kolejce \(schedule.remaining) \(seoPagesWord(schedule.remaining)) — ok. \(schedule.daysNeeded) \(days) przy \(schedule.dailyLimit) dziennie. Przed każdą listą CRM sprawdza w Google, które strony są już w indeksie, więc plan może się skrócić. Gdy zostanie dzienny limit, możesz zgłosić strony z kolejnych dni wcześniej."
    }

    /// Pierwszy dzień planu rozwinięty, pozostałe zwinięte; kliknięcie zmienia stan dnia.
    private func expanded(_ day: String, first: Bool) -> Binding<Bool> {
        Binding(get: { toggledDays.contains(day) != first }, set: { value in
            if value != first { toggledDays.insert(day) } else { toggledDays.remove(day) }
        })
    }

    // MARK: Podsumowanie i faza
    private func summaryRow(_ summary: SeoIndexSummary) -> some View {
        HStack(spacing: 6) {
            badge("W indeksie: \(summary.indexed) z \(summary.total)", .green)
            badge("Czeka na Google: \(summary.waiting)", .blue)
            badge("Do zgłoszenia: \(summary.queue)", .gray)
            badge("Błędy: \(summary.errors)", summary.errors > 0 ? .orange : .gray)
        }
    }

    @ViewBuilder private var phaseBanner: some View {
        let date = schedule.phaseAt.map { String($0.prefix(10)).split(separator: "-").reversed().joined(separator: ".") }
        if schedule.phase == "submitted" {
            Label("Wszystkie strony zgłoszone\(date.map { " (\($0))" } ?? "") — czekam, aż Google je zindeksuje. Sprawdzam codziennie i dam znać, gdy indeksowanie się zakończy albo pojawi się błąd.", systemImage: "flag")
                .font(.callout).foregroundStyle(.blue).fixedSize(horizontal: false, vertical: true)
                .padding(8).background(RoundedRectangle(cornerRadius: 8).fill(Color.blue.opacity(0.1)))
        } else if schedule.phase == "done" {
            let errors = schedule.summary?.errors ?? 0
            let state = errors > 0 ? "Zostały błędy do poprawy: \(errors) — niżej." : "Wszystkie strony są w indeksie Google."
            Label("Indeksowanie zakończone\(date.map { " \($0)" } ?? ""). \(state) Harmonogram czuwa — wróci sam przy nowych lub zmienionych stronach i da znać o błędach.", systemImage: "checkmark.seal")
                .font(.callout).foregroundStyle(.green).fixedSize(horizontal: false, vertical: true)
                .padding(8).background(RoundedRectangle(cornerRadius: 8).fill(Color.green.opacity(0.1)))
        }
    }

    // MARK: Błędy i problemy
    private var fixes: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Błędy i problemy (\(schedule.needsFix.count))", systemImage: "wrench.and.screwdriver").font(.callout.weight(.medium))
            Text("Tych stron harmonogram nie zgłasza, dopóki nie usuniesz przyczyny — przy każdej opis, co się stało. Po poprawce kliknij „Sprawdź w Google”: gdy problem ustąpi, strona wróci do kolejki, a w dzienniku pojawi się wpis.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            ForEach(schedule.needsFix) { item in
                HStack(alignment: .top, spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.label).font(.callout)
                        if let url = URL(string: item.url) { Link(item.path, destination: url).font(.caption).lineLimit(1) }
                        Text(item.reason).font(.caption2).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true)
                        if let since = item.since {
                            Text("od \(String(since.prefix(10)).split(separator: "-").reversed().joined(separator: "."))").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if schedule.canEdit && schedule.googleConnected {
                        Button("Sprawdź w Google") {
                            Task { await act("Sprawdzam w Google", ["op": .string("seoInspect"), "urls": .array([.string(item.url)])], "Sprawdzono w Google.") }
                        }
                    }
                    Button("Search Console") { openConsole(item.url) }
                }
                .controlSize(.small)
                .padding(.vertical, 4)
                Divider()
            }
        }
    }

    // MARK: Dziennik
    private static let eventKinds: [String: (String, Color)] = [
        "request": ("Zgłoszenie", .blue), "request_undo": ("Cofnięcie", .gray), "indexed": ("W indeksie", .green),
        "page_error": ("Błąd strony", .orange), "page_fixed": ("Problem ustąpił", .green), "inspect_error": ("Błąd sprawdzania", .orange),
        "batch_failed": ("Nieudana lista", .red), "phase": ("Harmonogram", .accentColor),
    ]

    private func journal(_ events: [SeoIndexEvent]) -> some View {
        DisclosureGroup("Dziennik harmonogramu (ostatnie \(events.count))") {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(events) { event in
                    let kind = Self.eventKinds[event.kind] ?? (event.kind, Color.secondary)
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(eventTime(event.at)).foregroundStyle(.secondary).frame(width: 90, alignment: .leading)
                        Text(kind.0).foregroundStyle(kind.1).frame(width: 110, alignment: .leading)
                        Text(eventText(event)).frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
                    }
                    .font(.caption)
                    .padding(.vertical, 4)
                    Divider()
                }
            }
        }
        .font(.callout)
    }

    private func eventText(_ event: SeoIndexEvent) -> String {
        let path = event.path.map { "\($0) — " } ?? ""
        let by = event.byName.map { " (\($0))" } ?? ""
        return "\(path)\(event.message)\(by)"
    }

    /// „3.12 19:54” (czas lokalny).
    private func eventTime(_ iso: String) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let value = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return String(iso.prefix(10)) }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "pl_PL")
        formatter.dateFormat = "d.MM HH:mm"
        return formatter.string(from: value)
    }

    // MARK: Wiersz strony
    private func row(_ item: SeoPlanItem, number: Int?) -> some View {
        HStack(alignment: .top, spacing: 8) {
            if let number {
                Text("\(number).").font(.caption).foregroundStyle(.secondary).frame(width: 22, alignment: .trailing)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.label).font(number == nil ? .callout : .callout.weight(.medium))
                if let url = URL(string: item.url) { Link(item.path, destination: url).font(.caption).lineLimit(1) } else { Text(item.path).font(.caption) }
                Text(item.reason).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if item.indexed {
                badge("W indeksie Google", .green)
            } else if item.done {
                badge("Zgłoszona", .blue)
            }
            Button { copy(item.url) } label: { Image(systemName: "doc.on.doc") }.help("Kopiuj adres")
            if !item.indexed {
                if item.done {
                    Button("Search Console") { openConsole(item.url) }
                    if schedule.canEdit {
                        Button("Cofnij") {
                            Task { await act("Cofam oznaczenie", ["op": .string("seoRequested"), "urls": .array([.string(item.url)]), "requested": .bool(false)], "Cofnięto oznaczenie zgłoszenia.") }
                        }
                    }
                } else {
                    Button { submit(item.url) } label: { Label("Zgłoś w Google", systemImage: "paperplane") }
                        .buttonStyle(.borderedProminent)
                        .help("Otwiera „Sprawdź adres URL” w Search Console, kopiuje adres i oznacza go jako zgłoszony")
                }
            }
        }
        .controlSize(.small)
    }

    private func badge(_ text: String, _ color: Color) -> some View {
        Text(text).font(.caption2.weight(.semibold))
            .padding(.horizontal, 7).padding(.vertical, 3)
            .background(Capsule().fill(color.opacity(0.18)))
            .foregroundStyle(color)
    }

    // MARK: Daty
    private static let utc = TimeZone(identifier: "UTC") ?? TimeZone.current

    private func date(_ day: String) -> Date? {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = Self.utc
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
    }

    /// „Dziś — czwartek, 3 grudnia”, „Jutro — …”, „Sobota, 6 grudnia”.
    private func dayLabel(_ day: String) -> String {
        guard let value = date(day), let today = date(schedule.today.day) else { return day }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "pl_PL")
        formatter.timeZone = Self.utc
        formatter.dateFormat = "EEEE, d MMMM"
        let name = formatter.string(from: value)
        let diff = Int((value.timeIntervalSince(today) / 86_400).rounded())
        switch diff {
        case 0: return "Dziś — \(name)"
        case 1: return "Jutro — \(name)"
        case 2: return "Pojutrze — \(name)"
        default: return "\(name.prefix(1).uppercased())\(name.dropFirst())"
        }
    }

    /// Godzina z daty ISO (czas lokalny), np. „9:03”.
    private func clock(_ iso: String) -> String? {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let fallback = ISO8601DateFormatter()
        guard let value = parser.date(from: iso) ?? fallback.date(from: iso) else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "pl_PL")
        formatter.dateFormat = "H:mm"
        return formatter.string(from: value)
    }
}
