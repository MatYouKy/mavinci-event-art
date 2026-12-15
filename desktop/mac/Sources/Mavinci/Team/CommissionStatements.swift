import SwiftUI

// MARK: Rozliczenia prowizji (u498) — jak `src/lib/CRM/events/commissionStatements.ts` i „Rozlicz zaznaczone” w CRM:
// okres listy (miesiąc, nierozliczone do dnia), sposób rozliczenia i wyliczenie kwoty dla osoby (z wynagrodzeniem: nasze netto
// = brutto, szacunek netto na konto; gotówka z zysku: CIT i podatek od dywidendy, reszta na rękę), zapis jednym wywołaniem
// (`commissionStatement` → `save_commission_statement`, jedna transakcja w bazie) i lista zapisanych rozliczeń. Opis:
// docs/commission-statements.md.

/// Stawki do podglądu wyliczenia (Ustawienia → Wynagrodzenia), z serwera `statementRates`.
struct CommissionStatementRates: Decodable, Hashable {
    var employeeSocialRate: Double
    var healthRate: Double
    var pitRate: Double
    var employerSocialRate: Double
    var citRate: Double
    var dividendRate: Double

    enum CodingKeys: String, CodingKey {
        case employeeSocialRate = "employee_social_rate", healthRate = "health_rate", pitRate = "pit_rate"
        case employerSocialRate = "employer_social_rate", citRate = "cit_rate", dividendRate = "dividend_rate"
    }

    /// Stawki pod etykiety wyliczenia (klucze jak w zapisanym rozliczeniu).
    var labels: [String: Double] {
        ["employee_social_rate": employeeSocialRate, "health_rate": healthRate, "pit_rate": pitRate, "employer_social_rate": employerSocialRate]
    }
}

struct CommissionStatementItem: Decodable, Hashable {
    var commissionId: String
    /// `paid` — wypłata, `offset` — potrącenie nadpłaty.
    var kind: String
    var amount: Double
    var eventId: String?
    var eventName: String?
    var eventDate: String?
}

/// Zapisane rozliczenie (zestawienie) z wyliczeniem.
struct CommissionStatementRecord: Decodable, Identifiable, Hashable {
    var id: String
    var companyId: String?
    var companyName: String?
    var method: String
    var periodFrom: String?
    var periodTo: String?
    var paymentDate: String
    var reference: String?
    var note: String?
    var commissionsAmount: Double
    var offsetAmount: Double
    var amount: Double
    var grossAmount: Double?
    var employeeSocialAmount: Double?
    var healthAmount: Double?
    var pitAmount: Double?
    var employerSocialAmount: Double?
    var employerCostAmount: Double?
    var citRate: Double?
    var citAmount: Double?
    var dividendRate: Double?
    var dividendTaxAmount: Double?
    var payoutAmount: Double
    var rates: [String: Double]?
    var createdAt: String?
    var createdByName: String?
    var items: [CommissionStatementItem]

    var breakdown: CommissionStatementBreakdown {
        let cents: (Double?) -> Int? = { value in value.map { CommissionText.cents($0) } }
        return CommissionStatementBreakdown(
            method: method, amountCents: CommissionText.cents(amount), grossCents: cents(grossAmount),
            employeeSocialCents: cents(employeeSocialAmount), healthCents: cents(healthAmount), pitCents: cents(pitAmount),
            employerSocialCents: cents(employerSocialAmount), employerCostCents: cents(employerCostAmount),
            citRate: citRate, citCents: cents(citAmount), dividendRate: dividendRate, dividendTaxCents: cents(dividendTaxAmount),
            payoutCents: CommissionText.cents(payoutAmount))
    }
}

/// Odpowiedź zapisu rozliczenia (`commissionStatement`).
struct CommissionStatementReply: Decodable {
    var ok: Bool?
    var duplicate: Bool?
    var statement: CommissionStatementRecord?
}

// MARK: Wyliczenie — ta sama arytmetyka w groszach co w CRM i w bazie

struct CommissionStatementBreakdown: Hashable {
    var method: String
    /// Kwota rozliczenia — „nasze netto” po potrąceniach.
    var amountCents: Int
    var grossCents: Int?
    var employeeSocialCents: Int?
    var healthCents: Int?
    var pitCents: Int?
    var employerSocialCents: Int?
    var employerCostCents: Int?
    var citRate: Double?
    var citCents: Int?
    var dividendRate: Double?
    var dividendTaxCents: Int?
    /// Dla osoby: na konto (szacunek), na rękę (gotówka) albo kwota (faktura, inny sposób).
    var payoutCents: Int
}

/// Sposób rozliczenia w oknie „Rozlicz zaznaczone”.
struct CommissionStatementMethod: Identifiable, Hashable {
    let id: String
    let label: String
    let hint: String
    /// Tylko konto pracownika (umowa o pracę).
    let employeeOnly: Bool
}

enum CommissionStatementCalc {
    static let methods: [CommissionStatementMethod] = [
        CommissionStatementMethod(id: "payroll", label: "Z wynagrodzeniem", hint: "Nasze netto = brutto pracownika (umowa o pracę)", employeeOnly: true),
        CommissionStatementMethod(id: "cash_dividend", label: "Gotówka z zysku", hint: "Na rękę po CIT i podatku od dywidendy", employeeOnly: false),
        CommissionStatementMethod(id: "invoice", label: "Faktura / rachunek", hint: "Kwota bez potrąceń", employeeOnly: false),
        CommissionStatementMethod(id: "other", label: "Inny sposób", hint: "Kwota bez potrąceń", employeeOnly: false),
    ]

    static func methodLabel(_ value: String) -> String {
        switch value {
        case "payroll": return "Z wynagrodzeniem (nasze netto = brutto)"
        case "cash_dividend": return "Gotówka z zysku (po CIT i dywidendzie)"
        case "invoice": return "Faktura / rachunek"
        default: return "Inny sposób"
        }
    }

    private static func basisPoints(_ rate: Double) -> Int { rate.isFinite ? Int((rate * 100).rounded()) : 0 }
    /// `cents × rate%` do grosza (połówki w górę; kwoty nieujemne).
    private static func percent(_ cents: Int, _ rate: Double) -> Int { (cents * basisPoints(rate) + 5_000) / 10_000 }
    /// `cents × rate%` do pełnych złotych (PIT), wynik w groszach.
    private static func percentToZloty(_ cents: Int, _ rate: Double) -> Int { (cents * basisPoints(rate) + 500_000) / 1_000_000 * 100 }

    static func breakdown(cents raw: Int, method: String, rates: CommissionStatementRates, citRate: Double? = nil, dividendRate: Double? = nil) -> CommissionStatementBreakdown {
        let amount = max(0, raw)
        var result = CommissionStatementBreakdown(method: method, amountCents: amount, payoutCents: amount)
        if method == "payroll" {
            let social = percent(amount, rates.employeeSocialRate)
            let health = percent(amount - social, rates.healthRate)
            let pit = max(0, percentToZloty(amount - social, rates.pitRate))
            let employer = percent(amount, rates.employerSocialRate)
            result.grossCents = amount
            result.employeeSocialCents = social
            result.healthCents = health
            result.pitCents = pit
            result.employerSocialCents = employer
            result.employerCostCents = amount + employer
            result.payoutCents = amount - social - health - pit
        } else if method == "cash_dividend" {
            let cit = ((citRate ?? rates.citRate) * 100).rounded() / 100
            let dividend = ((dividendRate ?? rates.dividendRate) * 100).rounded() / 100
            let citCents = percent(amount, cit)
            let dividendCents = percent(amount - citCents, dividend)
            result.citRate = cit
            result.citCents = citCents
            result.dividendRate = dividend
            result.dividendTaxCents = dividendCents
            result.payoutCents = amount - citCents - dividendCents
        }
        return result
    }

    /// Stawka CIT / dywidendy z pola: 0–99,99, najwyżej dwa miejsca po przecinku; `nil` — nieprawidłowa.
    static func parseRate(_ text: String) -> Double? {
        let clean = text.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: ",", with: ".").replacingOccurrences(of: "%", with: "")
        guard clean.range(of: #"^\d{1,2}(\.\d{1,2})?$"#, options: .regularExpression) != nil, let value = Double(clean), value >= 0, value < 100 else { return nil }
        return value
    }

    /// „1 prowizja”, „3 prowizje”, „5 prowizji”.
    static func commissionsWord(_ count: Int) -> String {
        if count == 1 { return "prowizja" }
        let last = count % 10, tens = count % 100
        return (2...4).contains(last) && !(12...14).contains(tens) ? "prowizje" : "prowizji"
    }
}

// MARK: Okres listy

/// Okres listy prowizji: wszystkie, miesiąc (RRRR-MM) albo wszystkie do dnia (RRRR-MM-DD).
enum CommissionPeriod: Hashable {
    case all
    case month(String)
    case until(String)

    private static let monthNames = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień",
                                     "październik", "listopad", "grudzień"]

    /// Dzień w Polsce (RRRR-MM-DD) z daty albo znacznika czasu z bazy.
    static func day(_ value: String?) -> String? {
        guard let value, !value.isEmpty else { return nil }
        if value.count > 10, let date = MeetingDates.parse(value) { return DayDates.string(date) }
        return value.count >= 10 ? String(value.prefix(10)) : nil
    }

    static func monthLabel(_ month: String) -> String {
        let parts = month.split(separator: "-")
        guard parts.count == 2, let index = Int(parts[1]), (1...12).contains(index) else { return month }
        return "\(monthNames[index - 1]) \(parts[0])"
    }

    static func dayLabel(_ day: String) -> String { day.split(separator: "-").reversed().joined(separator: ".") }

    var range: (from: String?, to: String?) {
        switch self {
        case .all: return (nil, nil)
        case .until(let date): return (nil, date)
        case .month(let month):
            let parts = month.split(separator: "-")
            guard parts.count == 2, let year = Int(parts[0]), let index = Int(parts[1]),
                  let first = MeetingDates.calendar.date(from: DateComponents(year: year, month: index, day: 1)),
                  let days = MeetingDates.calendar.range(of: .day, in: .month, for: first)?.count else { return (nil, nil) }
            return (month + "-01", month + "-" + (days < 10 ? "0\(days)" : "\(days)"))
        }
    }

    /// Czy dzień mieści się w okresie; bez daty — tylko w „Wszystkie”.
    func contains(_ day: String?) -> Bool {
        if case .all = self { return true }
        guard let day else { return false }
        let r = range
        return (r.from.map { day >= $0 } ?? true) && (r.to.map { day <= $0 } ?? true)
    }

    var label: String {
        switch self {
        case .all: return "wszystkie"
        case .month(let month): return Self.monthLabel(month)
        case .until(let date): return "do " + Self.dayLabel(date)
        }
    }

    /// Domyślny opis rozliczenia (jak w CRM).
    func reference(today: String) -> String {
        switch self {
        case .month(let month):
            let parts = month.split(separator: "-")
            return parts.count == 2 ? "Prowizje \(parts[1])/\(parts[0])" : "Prowizje"
        case .until(let date): return "Prowizje do " + Self.dayLabel(date)
        case .all: return "Prowizje — rozliczenie " + Self.dayLabel(today)
        }
    }

    /// Okres zapisany w rozliczeniu: „listopad 2026”, „do 15.12.2026”, zakres dat; `nil` — bez okresu.
    static func storedLabel(from: String?, to: String?) -> String? {
        if let from, let to {
            let month = String(from.prefix(7))
            let r = CommissionPeriod.month(month).range
            if r.from == from && r.to == to { return monthLabel(month) }
            return dayLabel(from) + " – " + dayLabel(to)
        }
        if let to { return "do " + dayLabel(to) }
        if let from { return "od " + dayLabel(from) }
        return nil
    }
}

// MARK: Wyliczenie w oknie i na liście

struct CommissionStatementBreakdownView: View {
    let breakdown: CommissionStatementBreakdown
    let commissionsCents: Int
    let offsetCents: Int
    /// Stawki składek i PIT pod etykiety.
    let rates: [String: Double]
    var estimate = false
    @Environment(\.crmTheme) private var theme

    private enum Tone { case plain, minus, strong, muted }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            line("Prowizje (nasze netto)", commissionsCents)
            if offsetCents > 0 {
                line(estimate ? "Potrącenia nadpłat (szacunek)" : "Potrącenia nadpłat", offsetCents, tone: .minus, sign: "−")
                line("Kwota rozliczenia", breakdown.amountCents, tone: .strong)
            }
            switch breakdown.method {
            case "payroll":
                if let gross = breakdown.grossCents { line("Brutto pracownika (= nasze netto)", gross, tone: offsetCents > 0 ? .plain : .strong) }
                if let value = breakdown.employeeSocialCents { line("Składki społeczne pracownika" + rate("employee_social_rate"), value, tone: .minus, sign: "−") }
                if let value = breakdown.healthCents { line("Składka zdrowotna" + rate("health_rate"), value, tone: .minus, sign: "−") }
                if let value = breakdown.pitCents { line("Zaliczka PIT" + rate("pit_rate"), value, tone: .minus, sign: "−") }
                payout
                if let value = breakdown.employerSocialCents { line("Składki pracodawcy" + rate("employer_social_rate"), value, tone: .muted, sign: "+") }
                if let value = breakdown.employerCostCents { line("Koszt firmy (brutto + składki pracodawcy)", value, tone: .muted) }
            case "cash_dividend":
                if let cit = breakdown.citCents {
                    line("CIT" + percentText(breakdown.citRate), cit, tone: .minus, sign: "−")
                    line("Dywidenda (po CIT)", breakdown.amountCents - cit)
                }
                if let value = breakdown.dividendTaxCents { line("Podatek od dywidendy" + percentText(breakdown.dividendRate), value, tone: .minus, sign: "−") }
                payout
            default:
                payout
            }
        }
        .font(.callout)
    }

    private var payout: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(breakdown.method == "payroll" ? "Na konto (szacunek netto)" : breakdown.method == "cash_dividend" ? "Na rękę" : "Do wypłaty")
                .foregroundStyle(theme.accent)
            Spacer(minLength: 12)
            Text(verbatim: CommissionText.money(cents: breakdown.payoutCents)).font(.title3.weight(.semibold)).monospacedDigit().foregroundStyle(theme.accent)
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(theme.accent.opacity(0.1), in: RoundedRectangle(cornerRadius: 8))
    }

    private func rate(_ key: String) -> String { percentText(rates[key]) }
    private func percentText(_ value: Double?) -> String { value.map { " (" + CommissionText.percent($0) + ")" } ?? "" }

    private func line(_ label: String, _ cents: Int, tone: Tone = .plain, sign: String = "") -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(verbatim: label)
            Spacer(minLength: 12)
            Text(verbatim: sign + CommissionText.money(cents: cents)).monospacedDigit()
                .foregroundStyle(tone == .minus ? CrmTheme.rgb(0xfda4af) : Color.primary.opacity(tone == .muted ? 0.5 : 0.9))
        }
        .fontWeight(tone == .strong ? Font.Weight.semibold : Font.Weight.regular)
        .foregroundStyle(tone == .muted ? Color.secondary : Color.primary)
        .padding(.top, tone == .strong ? 3 : 0)
        .overlay(alignment: .top) { if tone == .strong { Divider().offset(y: -2) } }
    }
}

/// Zapisane rozliczenie na liście: data, opis, sposób, kwota dla osoby; rozwinięcie — wyliczenie i rozliczone eventy.
struct CommissionStatementRow: View {
    let statement: CommissionStatementRecord
    @Binding var expanded: String?
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme

    private var open: Bool { expanded == statement.id }

    private struct EventLine: Identifiable {
        let id: String
        let name: String
        let day: String?
        let eventId: String?
        var paid: Int
        var offset: Int
    }

    private var events: [EventLine] {
        var order: [String] = []
        var byId: [String: EventLine] = [:]
        for item in statement.items {
            if byId[item.commissionId] == nil {
                order.append(item.commissionId)
                byId[item.commissionId] = EventLine(id: item.commissionId, name: item.eventName ?? "Event", day: item.eventDate, eventId: item.eventId, paid: 0, offset: 0)
            }
            if item.kind == "offset" { byId[item.commissionId]?.offset += CommissionText.cents(item.amount) } else { byId[item.commissionId]?.paid += CommissionText.cents(item.amount) }
        }
        return order.compactMap { byId[$0] }
    }

    var body: some View {
        let breakdown = statement.breakdown
        let lines = events
        let period = CommissionPeriod.storedLabel(from: statement.periodFrom, to: statement.periodTo)
        let payoutLabel = statement.method == "payroll" ? "na konto ≈" : statement.method == "cash_dividend" ? "na rękę" : "do wypłaty"
        return VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.easeInOut(duration: 0.15)) { expanded = open ? nil : statement.id }
            } label: {
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: "doc.text").foregroundStyle(theme.accent)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: CommissionPeriod.dayLabel(statement.paymentDate) + " · " + (statement.reference ?? "Rozliczenie prowizji")).fontWeight(.medium)
                        Text(verbatim: [CommissionStatementCalc.methodLabel(statement.method), period ?? "", statement.companyName ?? "",
                                        "\(lines.count) \(CommissionStatementCalc.commissionsWord(lines.count))"].filter { !$0.isEmpty }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 8)
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(verbatim: CommissionText.money(cents: breakdown.payoutCents)).fontWeight(.semibold).monospacedDigit().foregroundStyle(theme.accent)
                        Text(verbatim: payoutLabel + " · z " + CommissionText.money(cents: breakdown.amountCents)).font(.caption2).foregroundStyle(.secondary)
                    }
                    Image(systemName: "chevron.down").rotationEffect(.degrees(open ? 180 : 0)).foregroundStyle(.secondary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .padding(12)
            if open {
                Divider()
                HStack(alignment: .top, spacing: 20) {
                    CommissionStatementBreakdownView(breakdown: breakdown, commissionsCents: CommissionText.cents(statement.commissionsAmount),
                                                     offsetCents: CommissionText.cents(statement.offsetAmount), rates: statement.rates ?? [:])
                        .frame(maxWidth: 380)
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Rozliczone eventy").font(.caption).foregroundStyle(.secondary)
                        ForEach(lines) { line in
                            HStack(alignment: .firstTextBaseline) {
                                if let eventId = line.eventId {
                                    Button { state.showEvent(eventId, cardTab: "summary") } label: { Text(verbatim: line.name) }
                                        .buttonStyle(.link).linkCursor()
                                } else {
                                    Text(verbatim: line.name)
                                }
                                if let day = line.day { Text(verbatim: CommissionPeriod.dayLabel(day)).font(.caption).foregroundStyle(.secondary) }
                                Spacer(minLength: 8)
                                VStack(alignment: .trailing, spacing: 1) {
                                    Text(verbatim: CommissionText.money(cents: line.paid)).monospacedDigit()
                                    if line.offset > 0 { Text(verbatim: "potrącono " + CommissionText.money(cents: line.offset)).font(.caption2).foregroundStyle(.secondary) }
                                }
                            }
                            .font(.callout)
                        }
                        if statement.method == "payroll" {
                            Text("Netto to szacunek jak premia do pensji (ulga i koszty uzyskania w pensji). Dokładną kwotę liczy lista płac.")
                                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        }
                        if let note = statement.note, !note.isEmpty {
                            Text(verbatim: note).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        }
                        Text(verbatim: "Rozliczył(a): " + (statement.createdByName ?? "—") + (statement.createdAt.flatMap { MeetingDates.parse($0) }.map { " · " + MeetingDates.format($0, "dd.MM.yyyy HH:mm") } ?? ""))
                            .font(.caption).foregroundStyle(.tertiary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(12)
            }
        }
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }
}

// MARK: Okno „Rozlicz zaznaczone”

/// Zaznaczone prowizje i okres listy, z którym otwiera się okno rozliczenia.
struct CommissionStatementDraft: Identifiable {
    let id = UUID()
    let selected: Set<String>
    let period: CommissionPeriod
}

@MainActor struct CommissionStatementSheet<Store: CommissionAccountHost>: View {
    @ObservedObject var store: Store
    let accountID: String
    let name: String
    let kind: CommissionAccountKind
    let account: EmployeeCommissionAccount
    let rates: CommissionStatementRates
    let draft: CommissionStatementDraft
    @EnvironmentObject private var state: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var selected: Set<String> = []
    @State private var method = "payroll"
    @State private var citText = ""
    @State private var dividendText = ""
    @State private var date = DayDates.today
    @State private var reference = ""
    @State private var note = ""
    @State private var applyDeductions = true
    @State private var confirmed = false
    @State private var busy = false
    @State private var problem: String?
    @State private var uncertain = false
    @State private var statementKey = UUID().uuidString.lowercased()
    @State private var pending: [String: JSONValue]?
    @State private var saved: CommissionStatementRecord?
    @State private var prepared = false

    /// Prowizje do rozliczenia w okresie listy (jak zaznaczanie w CRM).
    private var candidates: [EmployeeCommission] {
        CommissionPayrollPlan.ordered(account.commissions.filter { $0.payable && draft.period.contains(CommissionPeriod.day($0.eventDate)) })
    }
    private var chosen: [EmployeeCommission] { candidates.filter { selected.contains($0.id) } }
    private var chosenCents: Int { chosen.reduce(0) { $0 + $1.remainingCents } }
    private var companies: Set<String> { Set(chosen.map { $0.companyId ?? "" }) }
    private var steps: [CommissionOffsetStep] {
        applyDeductions ? CommissionPayrollPlan.offsets(account.commissions, selected: Set(chosen.map(\.id))) : []
    }
    private var openDeductionCents: Int {
        let company = chosen.first?.companyId ?? ""
        return account.commissions.filter { $0.canManage && $0.isDeduction && $0.status == "approved" && ($0.companyId ?? "") == company }
            .reduce(0) { $0 + $1.toOffsetCents }
    }
    private var offsetCents: Int { steps.reduce(0) { $0 + $1.amountCents } }
    private var citRate: Double? { CommissionStatementCalc.parseRate(citText) }
    private var dividendRate: Double? { CommissionStatementCalc.parseRate(dividendText) }
    private var breakdown: CommissionStatementBreakdown {
        CommissionStatementCalc.breakdown(cents: chosenCents - offsetCents, method: method, rates: rates, citRate: citRate, dividendRate: dividendRate)
    }
    private var methods: [CommissionStatementMethod] {
        CommissionStatementCalc.methods.filter { !$0.employeeOnly || kind == .employee }
    }

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Rozliczenie prowizji").font(.title2.bold())
                Text(verbatim: name + " · okres: " + draft.period.label).foregroundStyle(theme.accent)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
            Divider()
            if let saved { result(saved) } else { form }
            if uncertain {
                Label("Odpowiedź serwera jest niepewna — „Ponów bezpiecznie” sprawdzi zapis i nie rozliczy drugi raz.", systemImage: "exclamationmark.triangle")
                    .font(.callout).foregroundStyle(.orange).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.top, 8)
            }
            if let problem {
                Text(verbatim: problem).font(.callout).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.top, 8)
            }
            footer
        }
        .frame(width: 860)
        .frame(minHeight: 620, idealHeight: 760)
        .background(theme.page)
        .interactiveDismissDisabled(busy || uncertain)
        .onAppear(perform: prepare)
    }

    private func prepare() {
        guard !prepared else { return }
        prepared = true
        let ids = Set(candidates.map(\.id))
        selected = draft.selected.intersection(ids)
        let chosenMethods = Set(chosen.map(\.paymentMethod))
        let only = chosenMethods.count == 1 ? chosenMethods.first : nil
        method = only == "cash_dividend" ? "cash_dividend" : only == "invoice" ? "invoice" : kind == .employee ? "payroll" : "other"
        citText = CommissionText.rateText(rates.citRate)
        dividendText = CommissionText.rateText(rates.dividendRate)
        reference = draft.period.reference(today: account.today ?? DayDates.string(Date()))
    }

    private var form: some View {
        HStack(alignment: .top, spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text(verbatim: "Zaznaczono \(chosen.count) z \(candidates.count) · " + CommissionText.money(cents: chosenCents))
                            .font(.callout.weight(.medium))
                        Spacer()
                        Button(chosen.count == candidates.count ? "Odznacz wszystkie" : "Zaznacz wszystkie") {
                            selected = chosen.count == candidates.count ? [] : Set(candidates.map(\.id))
                            pending = nil
                        }
                        .buttonStyle(.link)
                    }
                    VStack(spacing: 6) { ForEach(candidates) { row in candidateRow(row) } }
                    if companies.count > 1 {
                        Label("Jedno rozliczenie obejmuje prowizje jednej marki — zaznacz prowizje jednej marki.", systemImage: "exclamationmark.triangle")
                            .font(.caption).foregroundStyle(.orange)
                    }
                    Divider()
                    Text("Sposób rozliczenia").font(.caption).foregroundStyle(.secondary)
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                        ForEach(methods) { option in methodCard(option) }
                    }
                    if method == "cash_dividend" {
                        HStack(spacing: 16) {
                            rateField("CIT (%)", text: $citText, valid: citRate != nil)
                            rateField("Podatek od dywidendy (%)", text: $dividendText, valid: dividendRate != nil)
                        }
                    }
                    Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 10) {
                        GridRow {
                            Text("Data rozliczenia (wypłaty)").foregroundStyle(.secondary)
                            DatePicker("Data rozliczenia", selection: $date, in: ...Date(), displayedComponents: .date).labelsHidden().fixedSize()
                        }
                        GridRow {
                            Text("Opis rozliczenia").foregroundStyle(.secondary)
                            TextField("Opis rozliczenia", text: $reference, prompt: Text("np. Prowizje 11/2026")).labelsHidden().textFieldStyle(.roundedBorder)
                        }
                        GridRow {
                            Text("Notatka (opcjonalnie)").foregroundStyle(.secondary)
                            TextField("Notatka", text: $note, axis: .vertical).labelsHidden().lineLimit(1...3).textFieldStyle(.roundedBorder)
                        }
                    }
                    if openDeductionCents > 0 {
                        Toggle(isOn: $applyDeductions) {
                            Text(verbatim: "Najpierw potrąć otwarte nadpłaty tej osoby (\(CommissionText.money(cents: openDeductionCents)))")
                        }
                        .toggleStyle(.checkbox)
                    }
                    Toggle(isOn: $confirmed) {
                        Text("Potwierdzam rozliczenie — zaznaczone prowizje zostaną oznaczone jako wypłacone z tą datą. Nie zlecam przelewu.")
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .toggleStyle(.checkbox)
                }
                .padding(20)
            }
            .disabled(busy || uncertain)
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                Text("Wyliczenie").font(.caption).foregroundStyle(.secondary)
                CommissionStatementBreakdownView(breakdown: breakdown, commissionsCents: chosenCents, offsetCents: offsetCents, rates: rates.labels, estimate: true)
                if method == "payroll" {
                    Text("Szacunek jak premia do pensji. Dokładną kwotę liczy lista płac.").font(.caption).foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            .padding(20)
            .frame(width: 340)
        }
        .onChange(of: method) { _, _ in pending = nil }
        .onChange(of: selected) { _, _ in pending = nil }
    }

    private func methodCard(_ option: CommissionStatementMethod) -> some View {
        let on = method == option.id
        return Button { method = option.id } label: {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: on ? "largecircle.fill.circle" : "circle").foregroundStyle(on ? theme.accent : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: option.label).fontWeight(.medium)
                    Text(verbatim: option.hint).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(on ? theme.accent.opacity(0.12) : Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(on ? theme.accent.opacity(0.5) : Color.clear))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func rateField(_ title: String, text: Binding<String>, valid: Bool) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            TextField(title, text: text).labelsHidden().textFieldStyle(.roundedBorder).frame(width: 120)
                .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(valid ? Color.clear : Color.red.opacity(0.7)))
        }
    }

    private func candidateRow(_ row: EmployeeCommission) -> some View {
        let on = selected.contains(row.id)
        return Toggle(isOn: Binding(get: { selected.contains(row.id) }, set: { value in
            if value { selected.insert(row.id) } else { selected.remove(row.id) }
        })) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: row.eventName.isEmpty ? "Event" : row.eventName).fontWeight(.medium)
                    Text(verbatim: [row.day, row.companyName ?? "", CommissionText.method(row.paymentMethod)].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                Text(verbatim: CommissionText.money(row.remainingAmount)).monospacedDigit().foregroundStyle(on ? Color.primary : Color.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .toggleStyle(.checkbox)
        .padding(8)
        .background(on ? theme.accent.opacity(0.08) : Color.primary.opacity(0.03), in: RoundedRectangle(cornerRadius: 8))
    }

    private func result(_ statement: CommissionStatementRecord) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Label("Rozliczenie zapisane — prowizje są oznaczone jako wypłacone.", systemImage: "checkmark.circle").foregroundStyle(CrmTheme.rgb(0x6ee7b7))
                CommissionStatementRow(statement: statement, expanded: .constant(Optional(statement.id)))
            }
            .padding(20)
        }
    }

    private var footer: some View {
        HStack {
            if saved != nil {
                Spacer()
                Button("Zamknij") { dismiss() }.keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
            } else {
                Text(verbatim: draft.period.label.capitalized(with: Locale(identifier: "pl_PL"))).font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction).disabled(busy || uncertain)
                Button(busy ? "Zapisywanie…" : uncertain ? "Ponów bezpiecznie" : "Rozlicz i oznacz jako wypłacone") { Task { await submit() } }
                    .keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
                    .disabled(busy || (!uncertain && (chosen.isEmpty || !confirmed || companies.count > 1 || breakdown.amountCents <= 0)))
            }
        }
        .padding(16)
    }

    private func submit() async {
        guard !busy else { return }
        problem = nil
        if pending == nil {
            let ids = chosen.map(\.id)
            guard !ids.isEmpty else { problem = "Zaznacz prowizje do rozliczenia."; return }
            guard ids.count <= 200 else { problem = "Jednym rozliczeniem rozliczysz najwyżej 200 prowizji."; return }
            guard companies.count == 1 else { problem = "Jedno rozliczenie obejmuje prowizje jednej marki."; return }
            if method == "cash_dividend" && (citRate == nil || dividendRate == nil) { problem = "Wpisz stawki CIT i podatku od dywidendy (0–99,99%)."; return }
            let day = DayDates.string(date)
            guard day <= DayDates.string(Date()) else { problem = "Wpisz prawidłową datę rozliczenia, nie późniejszą niż dzisiaj."; return }
            guard breakdown.amountCents > 0 else { problem = "Po potrąceniach nie zostaje nic do wypłaty."; return }
            guard confirmed else { problem = "Potwierdź rozliczenie."; return }
            let ref = reference.trimmingCharacters(in: .whitespacesAndNewlines), text = note.trimmingCharacters(in: .whitespacesAndNewlines)
            guard ref.count <= 200, text.count <= 2000 else { problem = "Opis lub notatka są zbyt długie (maksymalnie 200 / 2000 znaków)."; return }
            let range = draft.period.range
            var payload: [String: JSONValue] = [
                "statementId": .string(statementKey), "commissionIds": .array(ids.map { .string($0) }), "method": .string(method),
                "paymentDate": .string(day), "reference": .string(ref), "note": .string(text),
                "applyDeductions": .bool(openDeductionCents > 0 && applyDeductions), "expectedAmount": .number(Double(chosenCents) / 100),
            ]
            payload["periodFrom"] = range.from.map { JSONValue.string($0) } ?? JSONValue.null
            payload["periodTo"] = range.to.map { JSONValue.string($0) } ?? JSONValue.null
            if method == "cash_dividend", let cit = citRate, let dividend = dividendRate {
                payload["citRate"] = .number(cit)
                payload["dividendRate"] = .number(dividend)
            }
            pending = payload
        }
        guard let payload = pending else { return }
        busy = true
        defer { busy = false }
        do {
            let reply = try await store.commissionPost("commissionStatement", accountID, payload, as: CommissionStatementReply.self)
            guard reply.ok == true, let statement = reply.statement else {
                uncertain = true
                problem = "Brak potwierdzenia zapisu rozliczenia — „Ponów bezpiecznie” nie rozliczy drugi raz."
                return
            }
            saved = statement
            uncertain = false
            pending = nil
            let count = Set(statement.items.map(\.commissionId)).count
            let payout = statement.method == "payroll" ? "na konto ≈" : statement.method == "cash_dividend" ? "na rękę" : "do wypłaty"
            let word = CommissionStatementCalc.commissionsWord(count)
            let amount = CommissionText.money(statement.amount)
            let payoutAmount = CommissionText.money(statement.payoutAmount)
            if reply.duplicate == true {
                state.succeed("To rozliczenie było już zapisane — nie zapisano go drugi raz.")
            } else {
                state.succeed("Rozliczono \(count) \(word): \(amount) (\(payout) \(payoutAmount)).")
            }
        } catch {
            if TeamStore.uncertain(error) {
                uncertain = true
                problem = store.failureText(error, "Nie udało się potwierdzić rozliczenia.")
            } else {
                // Serwer odrzucił rozliczenie przed zapisem (np. dane się zmieniły) — nic się nie zapisało, popraw i zapisz ponownie.
                pending = nil
                uncertain = false
                statementKey = UUID().uuidString.lowercased()
                problem = store.failureText(error, "Nie udało się zapisać rozliczenia.")
            }
        }
    }
}
