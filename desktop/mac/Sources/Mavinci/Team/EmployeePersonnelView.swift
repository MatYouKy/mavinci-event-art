import SwiftUI

// MARK: Karta pracownika → „Umowy i rozliczenia” — 1:1 z CRM (`EmployeeCompensationCard` + `PersonnelContractsPanel`),
// dane z `/bridge/native/v1/employees` (`src/lib/native/teamPersonnel.ts`): wynagrodzenie i koszt pracy (z edycją sekcji jak
// w Magazynie) oraz umowy pracownika z wypłatami i rozliczeniami.

struct EmployeeCompensationProfile: Codable, Hashable {
    var employee_id: String
    var pay_basis: String
    var rate_basis: String
    var hourly_rate: Double
    var monthly_salary: Double
    var contract_kind: String
    var payment_method: String
    var funding_source: String
    /// Przy pensji miesięcznej: `fixed` — stała kwota; `hours` — kwota ÷ wymiar godzin miesiąca × godziny z ewidencji (brak — starszy serwer).
    var monthly_payout: String?
    var updated_at: String?

    var json: JSONValue {
        var fields: [String: JSONValue] = [
            "pay_basis": .string(pay_basis), "rate_basis": .string(rate_basis), "hourly_rate": .number(hourly_rate),
            "monthly_salary": .number(monthly_salary), "contract_kind": .string(contract_kind), "payment_method": .string(payment_method),
            "funding_source": .string(funding_source),
        ]
        if let monthly_payout { fields["monthly_payout"] = .string(monthly_payout) }
        return .object(fields)
    }

    /// „Sposób naliczania” w formularzu: `hourly`, `monthly` (stała pensja) albo `monthly_hours` (pensja rozliczana godzinowo).
    var payMode: String {
        get { pay_basis == "hourly" ? "hourly" : monthly_payout == "hours" ? "monthly_hours" : "monthly" }
        set {
            if newValue == "hourly" { pay_basis = "hourly"; return }
            pay_basis = "monthly"
            monthly_payout = newValue == "monthly_hours" ? "hours" : "fixed"
        }
    }
}

struct EmployeeCompensationComparison: Decodable, Hashable {
    struct Variant: Decodable, Hashable { var gross: Double; var companyCost: Double }
    var net: Double
    var hours: Double
    var dividend: Double
    var employment: Variant
    var mandate: Variant
}

struct EmployeeCompensationReply: Decodable {
    struct Settings: Decodable, Hashable {
        var citRate: Double; var dividendRate: Double; var pitRate: Double; var monthlyTaxCredit: Double; var mandateSocialRate: Double
        var referenceHours: Double
    }
    var visible: Bool
    var canEdit: Bool?
    var selfOnly: Bool?
    var exists: Bool?
    var profile: EmployeeCompensationProfile?
    var updatedAt: String?
    var settings: Settings?
    var hours: Double?
    var comparison: EmployeeCompensationComparison?
    /// Wymiar godzin bieżącego miesiąca (`working_time_norm`) — stawka pensji rozliczanej godzinowo (brak — starszy serwer).
    var month: Month?
    struct Month: Decodable, Hashable { var label: String; var normHours: Double }
}

struct EmployeeContractSettlement: Decodable, Identifiable, Hashable {
    var id: String; var contractId: String; var period: String; var currency: String; var nominal: Double; var rateBasis: String
    var net: Double; var companyCost: Double; var paid: Double; var remaining: Double; var gross: Double?
}

struct EmployeeContractsReply: Decodable {
    struct Contract: Decodable, Identifiable, Hashable {
        var id: String; var number: String; var title: String; var kind: String; var agreementForm: String; var term: String?
        var partyName: String; var signedDate: String?; var startDate: String?; var endDate: String?; var grossValue: Double?
        var plannedNet: Double?; var planBasis: String; var currency: String; var status: String; var linkedToCrm: Bool
        var paymentCount: Int; var payments: [String: Double]
    }
    var visible: Bool
    var message: String?
    var canManage: Bool
    var contracts: [Contract]
    var settlements: [EmployeeContractSettlement]
}

struct EmployeeContractDetailReply: Decodable {
    struct Contract: Decodable, Hashable {
        var id: String; var number: String; var title: String; var kind: String; var agreementForm: String; var term: String?
        var partyName: String; var partyKind: String; var signedDate: String?; var startDate: String?; var endDate: String?
        var grossValue: Double?; var plannedNet: Double?; var planBasis: String; var currency: String; var status: String
        var workScope: String; var paymentTerms: String; var paymentMethod: String; var settlementCycle: String; var notes: String
    }
    struct Rate: Decodable, Identifiable, Hashable {
        var id: String; var validFrom: String; var validTo: String?; var payBasis: String; var rateBasis: String; var rate: Double
        var companyCost: Double?; var unit: String?
    }
    struct Document: Decodable, Identifiable, Hashable { var id: String; var version: Int; var createdAt: String }
    struct Payment: Decodable, Identifiable, Hashable {
        var id: String; var date: String; var amount: Double; var currency: String; var type: String; var method: String
        var recipient: String; var title: String; var notes: String; var receipt: String; var reconciled: Bool
    }
    var contract: Contract
    var rates: [Rate]
    var documents: [Document]
    var payments: [Payment]
    var settlements: [EmployeeContractSettlement]
}

/// Etykiety jak w CRM (`EmployeeCompensationCard`, `PersonnelContractsRegistry`, `workspace.ts`).
enum PersonnelText {
    static let payBases: [(String, String)] = [("hourly", "Według godzin"), ("monthly", "Stała kwota miesięczna"),
                                               ("monthly_hours", "Kwota miesięczna rozliczana godzinowo")]
    static let rateBases: [(String, String)] = [("net", "Netto — do wypłaty"), ("gross", "Brutto — przed potrąceniami")]
    static let contractKinds: [(String, String)] = [("employment", "Umowa o pracę"), ("mandate", "Umowa zlecenie"), ("other", "Inna — ustalenia indywidualne")]
    static let payments: [(String, String)] = [("bank", "Przelew"), ("cash", "Gotówka")]
    static let fundings: [(String, String)] = [("company", "Środki firmowe"), ("dividend", "Zysk po CIT i dywidendzie")]
    static func label(_ options: [(String, String)], _ value: String) -> String { options.first { $0.0 == value }?.1 ?? value }

    static let statuses: [(String, String)] = [("draft", "Szkic"), ("active", "Aktywna"), ("completed", "Zakończona"), ("terminated", "Rozwiązana")]
    static let kinds: [(String, String)] = [("mandate", "Umowa zlecenie"), ("employment", "Umowa o pracę"), ("specific_work", "Umowa o dzieło"),
                                            ("oral", "Umowa ustna — dżentelmeńska")]
    static let terms: [(String, String)] = [("fixed", "Na czas określony"), ("indefinite", "Na czas nieokreślony")]
    static let paymentTypes: [(String, String)] = [("salary", "Wynagrodzenie"), ("advance", "Zaliczka"), ("tax", "Podatek / PIT"), ("zus", "ZUS / składki"),
                                                   ("reimbursement", "Zwrot kosztów"), ("other", "Inna opłata")]
    static let rateBasisShort: [(String, String)] = [("gross", "Brutto"), ("net", "Netto")]
    static let payBasisShort: [(String, String)] = [("hourly", "Za godzinę"), ("monthly", "Miesięcznie"), ("fixed", "Za całe zlecenie"),
                                                    ("piecework", "Akord — za jednostkę")]
    /// „Umowa ustna — dżentelmeńska” albo rodzaj umowy.
    static func kind(_ kind: String, form: String) -> String { form == "oral" ? "Umowa ustna — dżentelmeńska" : label(kinds, kind) }

    /// „1 234,56 zł” (PLN) albo kwota w walucie umowy (`personnelMoney`).
    static func money(_ value: Double, _ currency: String = "PLN") -> String {
        if currency == "PLN" { return SettlementText.pln(value) }
        let formatter = NumberFormatter()
        formatter.locale = Locale(identifier: "pl_PL"); formatter.numberStyle = .currency; formatter.currencyCode = currency
        return formatter.string(from: NSNumber(value: value)) ?? String(format: "%.2f %@", value, currency)
    }
    /// „05.11.2026” z „2026-11-05” (`personnelDate`).
    static func date(_ value: String?) -> String {
        guard let value, value.count >= 10 else { return "—" }
        return value.prefix(10).split(separator: "-").reversed().joined(separator: ".")
    }
    static let monthNames = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik",
                             "listopad", "grudzień"]
    /// „listopad 2026” z „2026-11-01”.
    static func month(_ value: String) -> String {
        let parts = value.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return value }
        var components = DateComponents(); components.year = parts[0]; components.month = parts[1]; components.day = 15
        guard let day = MeetingDates.calendar.date(from: components) else { return value }
        return MeetingDates.format(day, "LLLL yyyy")
    }
}

extension TeamStore {
    func compensationProfile(_ id: String, hours: Double? = nil) async throws -> EmployeeCompensationReply {
        guard let api else { throw AppError.configuration }
        var query = ["op": "compensation", "id": id]
        if let hours { query["hours"] = String(hours) }
        return try JSONDecoder().decode(EmployeeCompensationReply.self, from: try await api.get("/employees", query: query))
    }
    func compareCompensation(_ id: String, profile: EmployeeCompensationProfile, hours: Double) async throws -> EmployeeCompensationComparison? {
        guard let api else { throw AppError.configuration }
        struct Reply: Decodable { var comparison: EmployeeCompensationComparison? }
        let data = try await api.post("/employees", ["op": .string("compensationCompare"), "id": .string(id), "profile": profile.json, "hours": .number(hours)])
        return try JSONDecoder().decode(Reply.self, from: data).comparison
    }
    func saveCompensation(_ id: String, profile: EmployeeCompensationProfile, expected: String?, hours: Double) async throws -> EmployeeCompensationReply {
        guard let api else { throw AppError.configuration }
        let data = try await api.post("/employees", [
            "op": .string("compensationSave"), "id": .string(id), "profile": profile.json, "hours": .number(hours),
            "expectedUpdatedAt": expected.map { JSONValue.string($0) } ?? .null,
        ])
        return try JSONDecoder().decode(EmployeeCompensationReply.self, from: data)
    }
    func personnelContracts(_ id: String) async throws -> EmployeeContractsReply {
        guard let api else { throw AppError.configuration }
        return try JSONDecoder().decode(EmployeeContractsReply.self, from: try await api.get("/employees", query: ["op": "contracts", "id": id]))
    }
    func personnelContract(_ contractID: String) async throws -> EmployeeContractDetailReply {
        guard let api else { throw AppError.configuration }
        return try JSONDecoder().decode(EmployeeContractDetailReply.self, from: try await api.get("/employees", query: ["op": "contract", "contract": contractID]))
    }
}

/// Zakładka „Umowy i rozliczenia”: wynagrodzenie i koszt pracy (z „Edytuj / Zapisz” sekcji) oraz umowy pracownika.
@MainActor struct EmployeePersonnelView: View {
    @ObservedObject var store: TeamStore
    let member: TeamMember
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            EmployeeCompensationSection(store: store, member: member)
            EmployeeContractsSection(store: store, member: member)
        }
    }
}

// MARK: Wynagrodzenie i koszt pracy (`EmployeeCompensationCard`)

@MainActor private struct EmployeeCompensationSection: View {
    @ObservedObject var store: TeamStore
    let member: TeamMember
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var reply: EmployeeCompensationReply?
    @State private var failure = ""
    @State private var editing = false
    @State private var saving = false
    @State private var draft: EmployeeCompensationProfile?
    @State private var amount = ""
    @State private var hours = "160"
    @State private var comparison: EmployeeCompensationComparison?
    @State private var comparing = false
    @State private var attempt = 0

    private var profile: EmployeeCompensationProfile? { editing ? draft : reply?.profile }
    private var hoursValue: Double? {
        let value = Double(hours.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces))
        guard let value, value > 0, value <= 744 else { return nil }
        return value
    }
    private var compareKey: String {
        guard let profile else { return "" }
        let mode: String = editing ? "e" : "v"
        let parts: [String] = [profile.pay_basis, profile.rate_basis, "\(profile.hourly_rate)", "\(profile.monthly_salary)", profile.contract_kind,
                               profile.funding_source, hours, mode]
        return parts.joined(separator: "|")
    }

    var body: some View {
        Group {
            if let reply {
                if reply.visible { content(reply) }
            } else if !failure.isEmpty {
                WarehouseSectionCard(title: "Wynagrodzenie i koszt pracy", symbol: "banknote", actions: { EmptyView() }) {
                    HStack {
                        Text(failure).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true)
                        Spacer()
                        Button("Spróbuj ponownie") { attempt += 1 }
                    }
                }
            } else {
                WarehouseSectionCard(title: "Wynagrodzenie i koszt pracy", symbol: "banknote", actions: { EmptyView() }) {
                    ProgressView("Ładowanie ustawień…").controlSize(.small)
                }
            }
        }
        .task(id: "\(member.id)|\(attempt)") { await load() }
        .task(id: compareKey) { await compare() }
        .overlay { if saving { PendingOverlay(text: "Zapisywanie warunków wynagrodzenia…") } }
    }

    private func load() async {
        failure = ""
        do {
            let next = try await store.compensationProfile(member.id, hours: hoursValue)
            reply = next
            comparison = next.comparison
            if let reference = next.hours { hours = PersonnelView.number(reference) }
        } catch {
            failure = store.failureText(error, "Nie udało się pobrać ustawień wynagrodzeń.")
        }
    }

    /// Porównanie dla wpisanych godzin i formularza (także niezapisanego) — liczy serwer jak w CRM.
    private func compare() async {
        guard let profile, reply?.settings != nil, reply?.selfOnly != true else { return }
        guard let hoursValue else { comparison = nil; return }
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        comparing = true
        let result = try? await store.compareCompensation(member.id, profile: profile, hours: hoursValue)
        comparing = false
        guard !Task.isCancelled else { return }
        comparison = result
    }

    @ViewBuilder private func content(_ reply: EmployeeCompensationReply) -> some View {
        WarehouseSectionCard(title: "Wynagrodzenie i koszt pracy", symbol: "banknote", actions: {
            if reply.canEdit == true {
                SectionEditButtons(editing: editing, blocked: false, saving: saving, edit: startEdit, cancel: { editing = false; draft = nil },
                                   save: { Task { await save() } })
            }
        }) {
            VStack(alignment: .leading, spacing: 14) {
                if editing, draft != nil { form } else if let profile = reply.profile { summary(profile, exists: reply.exists == true) }
                if reply.settings != nil && reply.selfOnly != true { comparisonView(reply) }
            }
        }
    }

    private func summary(_ profile: EmployeeCompensationProfile, exists: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if !exists {
                Text(PersonnelCopy.missing(canEdit: reply?.canEdit == true))
                    .font(.callout).foregroundStyle(.secondary)
            }
            Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 10) {
                GridRow {
                    value("Sposób naliczania", PersonnelText.label(PersonnelText.payBases, profile.payMode))
                    value(PersonnelCopy.amountLabel(profile), PersonnelCopy.amount(profile))
                    value("Podana kwota", PersonnelText.label(PersonnelText.rateBases, profile.rate_basis))
                }
                GridRow {
                    value("Podstawa współpracy", PersonnelText.label(PersonnelText.contractKinds, profile.contract_kind))
                    value("Sposób wypłaty", PersonnelText.label(PersonnelText.payments, profile.payment_method))
                    value("Źródło finansowania w symulacji", PersonnelText.label(PersonnelText.fundings, profile.funding_source))
                }
            }
            if profile.payMode == "monthly_hours" {
                Text(PersonnelCopy.monthlyHours(profile, month: reply?.month)).font(.callout).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if reply?.selfOnly == true {
                Text("Twoje warunki wynagrodzenia — zmienia je kadra albo administrator.").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func value(_ label: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(text).textSelection(.enabled)
        }
    }

    private func binding(_ key: WritableKeyPath<EmployeeCompensationProfile, String>) -> Binding<String> {
        Binding(get: { draft?[keyPath: key] ?? "" }, set: { value in draft?[keyPath: key] = value; syncAmount() })
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 16) {
                Picker("Sposób naliczania", selection: binding(\.payMode)) {
                    ForEach(PersonnelText.payBases, id: \.0) { Text($0.1).tag($0.0) }
                }
                .frame(maxWidth: 420)
                VStack(alignment: .leading, spacing: 3) {
                    Text(draft.map { PersonnelCopy.amountLabel($0) + " (zł)" } ?? "Kwota (zł)").font(.caption).foregroundStyle(.secondary)
                    TextField("0,00", text: Binding(get: { amount }, set: { amount = $0; applyAmount() })).textFieldStyle(.roundedBorder).frame(width: 180)
                }
            }
            HStack(spacing: 16) {
                Picker("Podana kwota", selection: binding(\.rate_basis)) { ForEach(PersonnelText.rateBases, id: \.0) { Text($0.1).tag($0.0) } }
                    .frame(maxWidth: 320)
                Picker("Podstawa współpracy", selection: binding(\.contract_kind)) { ForEach(PersonnelText.contractKinds, id: \.0) { Text($0.1).tag($0.0) } }
                    .frame(maxWidth: 360)
            }
            HStack(spacing: 16) {
                Picker("Sposób wypłaty", selection: binding(\.payment_method)) { ForEach(PersonnelText.payments, id: \.0) { Text($0.1).tag($0.0) } }
                    .frame(maxWidth: 320)
                Picker("Źródło finansowania w symulacji", selection: binding(\.funding_source)) { ForEach(PersonnelText.fundings, id: \.0) { Text($0.1).tag($0.0) } }
                    .frame(maxWidth: 420)
            }
            if let draft, draft.payMode == "monthly_hours" {
                Text(PersonnelCopy.monthlyHours(draft, month: reply?.month)).font(.callout).foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text("Zapis zmienia warunki od teraz — historyczne stawki w czasie pracy pozostają bez zmian.").font(.caption).foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private func comparisonView(_ reply: EmployeeCompensationReply) -> some View {
        Divider()
        VStack(alignment: .leading, spacing: 10) {
            Text("Porównanie dla tej samej kwoty netto").font(.headline.weight(.medium))
            HStack(spacing: 10) {
                Text("Godziny w miesiącu porównawczym").font(.caption).foregroundStyle(.secondary)
                TextField("160", text: $hours).textFieldStyle(.roundedBorder).frame(width: 90)
                if comparing { ProgressView().controlSize(.mini) }
            }
            if let comparison, let hoursValue {
                (Text("Do wypłaty: ") + Text(PersonnelText.money(comparison.net)).bold() + Text(PersonnelCopy.perMonth(comparison.net, hoursValue)))
                    .font(.callout)
                Grid(alignment: .leading, horizontalSpacing: 28, verticalSpacing: 8) {
                    GridRow {
                        Text("Wariant"); Text("Brutto"); Text("Koszt / miesiąc"); Text("Koszt / h")
                    }
                    .font(.caption).foregroundStyle(.secondary)
                    comparisonRow("Umowa o pracę", comparison.employment, hoursValue)
                    comparisonRow("Umowa zlecenie", comparison.mandate, hoursValue)
                }
                .font(.callout.monospacedDigit())
                if profile?.funding_source == "dividend", let settings = reply.settings {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(PersonnelCopy.dividendNeed(comparison, hours: hoursValue))
                        Text(PersonnelCopy.multiplier(comparison, settings)).foregroundStyle(.secondary)
                    }
                    .font(.callout).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 8))
                }
            } else if !comparing {
                Text("Podaj liczbę godzin. Dla innej podstawy współpracy porównanie wymaga kwoty netto.").font(.callout).foregroundStyle(.orange)
            }
            if let settings = reply.settings {
                Text(PersonnelCopy.footnote(settings))
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 18) {
                Button("Ewidencja godzin", systemImage: "clock") { state.openHref("/crm/time-tracking/\(member.id)") }.buttonStyle(.link).linkCursor()
                if store.access?.isAdmin == true {
                    Button("Administracja: wspólne parametry kosztów", systemImage: "slider.horizontal.3") { state.openHref("/crm/settings/compensation") }
                        .buttonStyle(.link).linkCursor()
                }
            }
            .font(.callout)
        }
    }

    private func comparisonRow(_ name: String, _ variant: EmployeeCompensationComparison.Variant, _ hours: Double) -> some View {
        GridRow {
            Text(name)
            Text(PersonnelText.money(variant.gross))
            Text(PersonnelText.money(variant.companyCost))
            Text(PersonnelText.money(variant.companyCost / hours))
        }
    }

    private func startEdit() {
        guard let profile = reply?.profile else { return }
        draft = profile
        syncAmount()
        editing = true
    }
    /// Pole kwoty pokazuje stawkę albo pensję — zależnie od sposobu naliczania.
    private func syncAmount() {
        guard let draft else { return }
        let value = draft.pay_basis == "hourly" ? draft.hourly_rate : draft.monthly_salary
        amount = value == 0 ? "" : PersonnelView.number(value)
    }
    private func applyAmount() {
        let parsed = SettlementText.money(amount) ?? 0
        if draft?.pay_basis == "hourly" { draft?.hourly_rate = parsed } else { draft?.monthly_salary = parsed }
    }

    private func save() async {
        guard var draft, !saving else { return }
        let typed = amount.trimmingCharacters(in: .whitespaces)
        let parsed: Double? = typed.isEmpty ? 0 : SettlementText.money(typed)
        guard let value = parsed, value <= 10_000_000 else {
            state.error = "Podaj kwotę od 0 do 10 000 000 zł (np. 5000 albo 35,50)."
            return
        }
        if draft.pay_basis == "hourly" { draft.hourly_rate = value } else { draft.monthly_salary = value }
        saving = true
        defer { saving = false }
        do {
            let next = try await store.saveCompensation(member.id, profile: draft, expected: reply?.updatedAt, hours: hoursValue ?? 160)
            reply = next
            comparison = next.comparison
            editing = false
            self.draft = nil
            state.succeed("Warunki zapisane. Historyczne stawki pozostają bez zmian.")
        } catch {
            state.error = store.failureText(error, "Nie udało się zapisać")
        }
    }
}

/// Teksty z kwotami i datami — składane interpolacją w osobnych funkcjach (kompilator sprawdza je szybko; długie łańcuchy „+”
/// w widokach przekraczały limit czasu sprawdzania typów).
enum PersonnelCopy {
    static func missing(canEdit: Bool) -> String {
        canEdit ? "Brak zapisanych warunków wynagrodzenia — kliknij „Edytuj”, aby je dodać." : "Brak zapisanych warunków wynagrodzenia."
    }
    static func amount(_ profile: EmployeeCompensationProfile) -> String {
        let hourly = profile.pay_basis == "hourly"
        let money: String = PersonnelText.money(hourly ? profile.hourly_rate : profile.monthly_salary)
        if hourly { return "\(money) / h" }
        return profile.payMode == "monthly_hours" ? "\(money) / mies. ÷ wymiar godzin" : "\(money) / mies."
    }
    static func amountLabel(_ profile: EmployeeCompensationProfile) -> String {
        switch profile.payMode {
        case "hourly": return "Stawka za godzinę"
        case "monthly_hours": return "Kwota miesięczna — dzielona przez wymiar godzin"
        default: return "Wynagrodzenie miesięczne"
        }
    }
    /// Pensja rozliczana godzinowo: stawka bieżącego miesiąca i zasada wypłaty (jak w CRM).
    static func monthlyHours(_ profile: EmployeeCompensationProfile, month: EmployeeCompensationReply.Month?) -> String {
        let basis: String = profile.rate_basis == "gross" ? "brutto" : "netto"
        let cash: String = profile.payment_method == "cash" ? ", gotówką" : ""
        let rule: String = "Stawka zmienia się co miesiąc razem z wymiarem godzin (dni robocze × 8 h, bez świąt). Wypłata = godziny z ewidencji czasu pracy × stawka danego miesiąca\(cash) — Czas pracy → „Rozlicz pracownika” podpowiada godziny i kwotę za każdy miesiąc."
        guard let month, month.normHours > 0, profile.monthly_salary > 0 else { return rule }
        let rate: Double = (profile.monthly_salary / month.normHours * 100).rounded() / 100
        let salary: String = PersonnelText.money(profile.monthly_salary)
        let perHour: String = PersonnelText.money(rate)
        let hours: String = PersonnelView.number(month.normHours)
        let label: String = month.label.prefix(1).uppercased() + month.label.dropFirst()
        return "\(label): \(salary) ÷ \(hours) h = \(perHour) / h \(basis). " + rule
    }
    static func perMonth(_ net: Double, _ hours: Double) -> String {
        let perHour: String = PersonnelText.money(net / hours)
        return " / miesiąc (\(perHour) / h)"
    }
    static func dividendNeed(_ comparison: EmployeeCompensationComparison, hours: Double) -> String {
        let total: String = PersonnelText.money(comparison.dividend)
        let perHour: String = PersonnelText.money(comparison.dividend / hours)
        return "Zysk przed CIT potrzebny do wypłaty tej kwoty przez dywidendę: \(total) (\(perHour) / h)."
    }
    static func multiplier(_ comparison: EmployeeCompensationComparison, _ settings: EmployeeCompensationReply.Settings) -> String {
        let keep: Double = (1 - settings.citRate / 100) * (1 - settings.dividendRate / 100)
        let value: Double = comparison.net > 0 ? comparison.dividend / comparison.net : 1 / keep
        let factor: String = String(format: "%.3f", value)
        let cit: String = PersonnelView.number(settings.citRate)
        let dividend: String = PersonnelView.number(settings.dividendRate)
        return "Mnożnik: \(factor). CIT \(cit)%, dywidenda \(dividend)%. To zapotrzebowanie na zysk, a nie koszt płacowy spółki."
    }
    static func footnote(_ settings: EmployeeCompensationReply.Settings) -> String {
        let pit: String = PersonnelView.number(settings.pitRate)
        let credit: String = PersonnelView.number(settings.monthlyTaxCredit)
        let mandate: String = PersonnelView.number(settings.mandateSocialRate)
        let parts: [String] = [
            "Symulacja standardowego miesiąca: pełne składki, bez PPK i ulg (np. student / osoba do 26 lat), bez zbiegu tytułów i rocznego limitu ZUS.",
            "PIT \(pit)%, miesięczne odliczenie \(credit) zł. Zlecenie: składki społeczne \(mandate)%.",
            "Nie uwzględnia urlopu, absencji ani kosztów pośrednich. Wynik nie zastępuje listy płac; CIT klasyczny, bez modelu estońskiego.",
            "Gotówka i przelew mają te same obowiązki płacowe. Wyświetlane porównanie uwzględnia także niezapisane zmiany formularza.",
        ]
        return parts.joined(separator: " ")
    }
    static func settlementTotals(_ rows: [EmployeeContractSettlement], _ currency: String) -> String {
        var net = 0.0, cost = 0.0, remaining = 0.0
        for row in rows { net += row.net; cost += row.companyCost; remaining += row.remaining }
        let netText: String = PersonnelText.money(net, currency)
        let costText: String = PersonnelText.money(cost, currency)
        let remainingText: String = PersonnelText.money(remaining, currency)
        return "Netto: \(netText) · Koszt firmy: \(costText) · Pozostało: \(remainingText)"
    }
    /// „01.11.2026 – 30.11.2026”; bez końca — `openEnd` (np. „ – bezterminowo”).
    static func period(_ start: String?, _ end: String?, openEnd: String) -> String {
        let from: String = PersonnelText.date(start)
        guard let end else { return from + openEnd }
        let to: String = PersonnelText.date(end)
        return "\(from) – \(to)"
    }
    static func value(_ contract: EmployeeContractDetailReply.Contract) -> String {
        if let planned = contract.plannedNet {
            let money: String = PersonnelText.money(planned, contract.currency)
            return "\(money) (plan netto · \(contract.planBasis))"
        }
        if let gross = contract.grossValue {
            let money: String = PersonnelText.money(gross, contract.currency)
            return "\(money) (brutto)"
        }
        return "—"
    }
    /// „35,00 zł brutto · Za godzinę (montaż)”; przy wypłacie gotówką — „30,00 zł netto na rękę (gotówka) · Za godzinę” (`rateBasisText`, u514).
    static func rate(_ rate: EmployeeContractDetailReply.Rate, _ currency: String, paymentMethod: String = "") -> String {
        let money: String = PersonnelText.money(rate.rate, currency)
        let basis: String = rate.rateBasis == "net" && paymentMethod == "cash"
            ? "netto na rękę (gotówka)" : PersonnelText.label(PersonnelText.rateBasisShort, rate.rateBasis).lowercased()
        let pay: String = PersonnelText.label(PersonnelText.payBasisShort, rate.payBasis)
        guard let unit = rate.unit else { return "\(money) \(basis) · \(pay)" }
        return "\(money) \(basis) · \(pay) (\(unit))"
    }
    /// „01.11.2026 – bezterminowo · Szacowany koszt firmy: 45,00 zł”.
    static func rateValidity(_ rate: EmployeeContractDetailReply.Rate, _ currency: String) -> String {
        let from: String = PersonnelText.date(rate.validFrom)
        let to: String = rate.validTo.map { PersonnelText.date($0) } ?? "bezterminowo"
        guard let cost = rate.companyCost else { return "\(from) – \(to)" }
        let costText: String = PersonnelText.money(cost, currency)
        return "\(from) – \(to) · Szacowany koszt firmy: \(costText)"
    }
    static func paymentTitle(_ payment: EmployeeContractDetailReply.Payment) -> String {
        let type: String = PersonnelText.label(PersonnelText.paymentTypes, payment.type)
        return payment.title.isEmpty ? type : "\(type) · \(payment.title)"
    }
    static func paymentMeta(_ payment: EmployeeContractDetailReply.Payment) -> String {
        var parts: [String] = [PersonnelText.date(payment.date)]
        if !payment.recipient.isEmpty { parts.append(payment.recipient) }
        if payment.method == "cash" { parts.append("gotówka") } else if !payment.method.isEmpty { parts.append("przelew") }
        return parts.joined(separator: " · ")
    }
}

/// Liczby w tekstach („160”, „19,5”).
enum PersonnelView {
    static func number(_ value: Double) -> String {
        let rounded = (value * 100).rounded() / 100
        return (rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded)).replacingOccurrences(of: ".", with: ",")
    }
}

// MARK: Umowy (`PersonnelContractsRegistry` z filtrem pracownika)

@MainActor private struct EmployeeContractsSection: View {
    @ObservedObject var store: TeamStore
    let member: TeamMember
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var reply: EmployeeContractsReply?
    @State private var failure = ""
    @State private var attempt = 0
    @State private var year = ""
    @State private var month = 0
    @State private var mode = "signed"
    @State private var status = ""
    @State private var kind = ""
    @State private var opened: EmployeeContractsReply.Contract?

    private var period: (start: String, end: String)? {
        guard let value = Int(year.trimmingCharacters(in: .whitespaces)), (1900...9998).contains(value) else { return nil }
        if month > 0 {
            let next = month == 12 ? (value + 1, 1) : (value, month + 1)
            return (String(format: "%04d-%02d-01", value, month), String(format: "%04d-%02d-01", next.0, next.1))
        }
        return (String(format: "%04d-01-01", value), String(format: "%04d-01-01", value + 1))
    }
    private var visible: [EmployeeContractsReply.Contract] {
        (reply?.contracts ?? []).filter { contract in
            if !status.isEmpty && contract.status != status { return false }
            if kind == "oral" && contract.agreementForm != "oral" { return false }
            if !kind.isEmpty && kind != "oral" && (contract.kind != kind || contract.agreementForm == "oral") { return false }
            guard let period else { return true }
            if mode == "signed" {
                guard let signed = contract.signedDate else { return false }
                return signed >= period.start && signed < period.end
            }
            guard contract.status != "draft", let start = contract.startDate, start < period.end else { return false }
            guard let end = contract.endDate else { return true }
            return end >= period.start
        }
    }
    private var settlements: [EmployeeContractSettlement] {
        let ids = Set(visible.map(\.id))
        return (reply?.settlements ?? []).filter { settlement in
            guard ids.contains(settlement.contractId) else { return false }
            guard let period else { return true }
            return settlement.period >= period.start && settlement.period < period.end
        }
    }

    var body: some View {
        WarehouseSectionCard(title: "Umowy pracowników i wykonawców", symbol: "doc.text", actions: {
            if reply?.canManage == true {
                Button { state.openCRM("/crm/employees/\(member.id)") } label: { Label("Dodaj umowę w CRM", systemImage: "plus") }
                    .controlSize(.small).help("Kreator nowej umowy (krok po kroku z dokumentem) — w CRM")
            }
        }) {
            VStack(alignment: .leading, spacing: 12) {
                if let reply {
                    if !reply.visible {
                        Text(reply.message ?? "Nie masz uprawnień do umów i wynagrodzeń tej osoby.").foregroundStyle(.secondary)
                    } else {
                        filters
                        counters
                        if !settlements.isEmpty { settlementTotals }
                        if visible.isEmpty {
                            VStack(spacing: 8) {
                                Image(systemName: "briefcase").font(.system(size: 30)).foregroundStyle(theme.accent.opacity(0.5))
                                Text("Brak umów.").foregroundStyle(.secondary)
                            }
                            .frame(maxWidth: .infinity).padding(.vertical, 24)
                        } else {
                            VStack(spacing: 6) { ForEach(visible) { contract in row(contract) } }
                        }
                    }
                } else if !failure.isEmpty {
                    HStack {
                        Text(failure).foregroundStyle(.red)
                        Spacer()
                        Button("Spróbuj ponownie") { attempt += 1 }
                    }
                } else {
                    ProgressView("Ładowanie umów…").controlSize(.small)
                }
            }
        }
        .task(id: "\(member.id)|\(attempt)") {
            failure = ""
            do { reply = try await store.personnelContracts(member.id) } catch { failure = store.failureText(error, "Nie udało się pobrać rejestru umów") }
        }
        .sheet(item: $opened) { contract in
            EmployeeContractSheet(store: store, employeeID: member.id, summary: contract)
                .environmentObject(state).environment(\.crmTheme, state.theme).tint(state.theme.accent)
        }
    }

    private var filters: some View {
        HStack(spacing: 12) {
            TextField("Wszystkie lata", text: $year).textFieldStyle(.roundedBorder).frame(width: 110).help("Rok")
            Picker("Miesiąc", selection: $month) {
                Text("Cały rok").tag(0)
                ForEach(1...12, id: \.self) { index in Text(PersonnelText.monthNames[index - 1]).tag(index) }
            }
            .frame(width: 190).disabled(period == nil)
            Picker("Data", selection: $mode) {
                Text("Zawarte w okresie").tag("signed")
                Text("Obowiązujące w okresie").tag("active")
            }
            .frame(width: 250)
            Picker("Status", selection: $status) {
                Text("Wszystkie").tag("")
                ForEach(PersonnelText.statuses, id: \.0) { Text($0.1).tag($0.0) }
            }
            .frame(width: 190)
            Picker("Rodzaj", selection: $kind) {
                Text("Wszystkie").tag("")
                ForEach(PersonnelText.kinds, id: \.0) { Text($0.1).tag($0.0) }
            }
            .frame(width: 280)
        }
        .controlSize(.small)
    }

    private var counters: some View {
        var totals: [String: Double] = [:]
        for contract in visible { for (currency, amount) in contract.payments { totals[currency, default: 0] += amount } }
        let paid: String = totals.keys.sorted().map { (currency: String) -> String in PersonnelText.money(totals[currency] ?? 0, currency) }
            .joined(separator: " · ")
        return HStack(spacing: 22) {
            counter("Umowy", String(visible.count), .primary)
            counter("Umowy o pracę", String(visible.filter { $0.kind == "employment" }.count), CrmTheme.rgb(0xc4b5fd))
            counter(period == nil ? "Zapisane wypłaty i opłaty" : "Zapisane wypłaty i opłaty w okresie umów", paid.isEmpty ? "Brak pozycji" : paid, theme.accent)
        }
        .padding(10).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }

    private func counter(_ label: String, _ value: String, _ color: Color) -> some View {
        HStack(spacing: 6) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.callout.weight(.semibold)).foregroundStyle(color)
        }
    }

    private var settlementTotals: some View {
        let currencies = Array(Set(settlements.map(\.currency))).sorted()
        return VStack(alignment: .leading, spacing: 6) {
            ForEach(currencies, id: \.self) { currency in
                let rows = settlements.filter { $0.currency == currency }
                VStack(alignment: .leading, spacing: 2) {
                    Text(period == nil ? "Zatwierdzone rozliczenia" : "Zatwierdzone rozliczenia w okresie").font(.caption).foregroundStyle(.secondary)
                    Text(PersonnelCopy.settlementTotals(rows, currency)).font(.callout.monospacedDigit())
                }
            }
        }
        .padding(10).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
    }

    private func row(_ contract: EmployeeContractsReply.Contract) -> some View {
        let employment = contract.kind == "employment"
        return Button { opened = contract } label: {
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(PersonnelText.kind(contract.kind, form: contract.agreementForm)).font(.caption2.weight(.medium))
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background((employment ? CrmTheme.rgb(0x8b5cf6) : CrmTheme.rgb(0x10b981)).opacity(0.15), in: RoundedRectangle(cornerRadius: 4))
                        .foregroundStyle(employment ? CrmTheme.rgb(0xddd6fe) : CrmTheme.rgb(0xa7f3d0))
                    Text(contract.number).font(.callout.weight(.medium))
                    if !contract.title.isEmpty { Text(contract.title).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
                .frame(width: 230, alignment: .leading)
                VStack(alignment: .leading, spacing: 3) {
                    if let signed = contract.signedDate { Text("Zawarta: \(PersonnelText.date(signed))").font(.caption).foregroundStyle(.secondary) }
                    Text(PersonnelCopy.period(contract.startDate, contract.endDate, openEnd: "")).font(.callout)
                    if let term = contract.term { Text(PersonnelText.label(PersonnelText.terms, term)).font(.caption).foregroundStyle(.secondary) }
                }
                .frame(width: 180, alignment: .leading)
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 3) {
                    if let planned = contract.plannedNet {
                        Text(PersonnelText.money(planned, contract.currency)).font(.callout.weight(.medium))
                        Text("Plan netto · \(contract.planBasis)").font(.caption2).foregroundStyle(.secondary)
                    } else if let gross = contract.grossValue {
                        Text(PersonnelText.money(gross, contract.currency)).font(.callout.weight(.medium))
                        Text("Wartość brutto umowy").font(.caption2).foregroundStyle(.secondary)
                    } else {
                        Text("—").foregroundStyle(.secondary)
                    }
                }
                .frame(width: 170, alignment: .trailing)
                VStack(alignment: .trailing, spacing: 3) {
                    Text(PersonnelText.money(contract.payments[contract.currency] ?? 0, contract.currency)).font(.callout.weight(.medium)).foregroundStyle(theme.accent)
                    Text("\(contract.paymentCount) pozycji").font(.caption2).foregroundStyle(.secondary)
                }
                .frame(width: 140, alignment: .trailing)
                Text(PersonnelText.label(PersonnelText.statuses, contract.status)).font(.caption)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(theme.accent.opacity(0.12), in: Capsule()).foregroundStyle(theme.accent)
                    .frame(width: 100, alignment: .trailing)
                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
            }
            .monospacedDigit()
            .padding(12)
            .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help("Szczegóły umowy, stawki, wypłaty i rozliczenia")
    }
}

// MARK: Szczegóły umowy

@MainActor private struct EmployeeContractSheet: View {
    @ObservedObject var store: TeamStore
    let employeeID: String
    let summary: EmployeeContractsReply.Contract
    @EnvironmentObject private var state: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var detail: EmployeeContractDetailReply?
    @State private var failure = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Umowa i rozliczenia").font(.title3)
                    Text(summary.title.isEmpty ? summary.number : "\(summary.number) · \(summary.title)").font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                Text(PersonnelText.label(PersonnelText.statuses, summary.status)).font(.caption)
                    .padding(.horizontal, 8).padding(.vertical, 3).background(theme.accent.opacity(0.12), in: Capsule()).foregroundStyle(theme.accent)
            }
            .padding(18)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let detail { content(detail) }
                    else if !failure.isEmpty { Text(failure).foregroundStyle(.red) }
                    else { ProgressView("Ładowanie warunków…").frame(maxWidth: .infinity).padding(30) }
                }
                .padding(18)
            }
            Divider()
            HStack {
                Text("Zmiany umowy, stawek, dokumentów i rozliczeń — w kreatorze umowy w CRM.").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Otwórz w CRM", systemImage: "safari") { state.openCRM("/crm/employees/\(employeeID)") }
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .padding(14)
        }
        .frame(width: 760, height: 640)
        .task {
            do { detail = try await store.personnelContract(summary.id) } catch { failure = store.failureText(error, "Nie udało się pobrać umowy.") }
        }
    }

    @ViewBuilder private func content(_ detail: EmployeeContractDetailReply) -> some View {
        let contract = detail.contract
        section("Dane umowy") {
            Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 8) {
                GridRow { item("Rodzaj", PersonnelText.kind(contract.kind, form: contract.agreementForm)); item("Strona umowy", contract.partyName) }
                GridRow {
                    item("Zawarta", PersonnelText.date(contract.signedDate))
                    item("Okres", PersonnelCopy.period(contract.startDate, contract.endDate, openEnd: " – bezterminowo"))
                }
                GridRow {
                    item("Rodzaj okresu", contract.term.map { PersonnelText.label(PersonnelText.terms, $0) } ?? "—")
                    item("Wartość", PersonnelCopy.value(contract))
                }
            }
            if !contract.workScope.isEmpty { item("Zakres prac", contract.workScope) }
            if !contract.paymentTerms.isEmpty { item("Warunki płatności", contract.paymentTerms) }
            if !contract.notes.isEmpty { item("Notatki", contract.notes) }
        }
        section("Warunki wynagrodzenia") {
            if detail.rates.isEmpty {
                Text("Brak stawek.").foregroundStyle(.secondary)
            } else {
                ForEach(detail.rates) { rate in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(PersonnelCopy.rate(rate, contract.currency, paymentMethod: contract.paymentMethod))
                        Text(PersonnelCopy.rateValidity(rate, contract.currency)).font(.caption).foregroundStyle(.secondary)
                    }
                    .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 6))
                }
            }
        }
        section("Dokument umowy") {
            if detail.documents.isEmpty {
                Text("Brak utrwalonych wersji dokumentu.").foregroundStyle(.secondary)
            } else {
                ForEach(detail.documents) { document in
                    Text("Wersja \(document.version) · \(PersonnelText.date(document.createdAt))")
                }
                Text("Podgląd i PDF dokumentu — w CRM („Otwórz w CRM”).").font(.caption).foregroundStyle(.secondary)
            }
        }
        section("Rozliczenia") {
            if detail.settlements.isEmpty {
                Text("Brak zatwierdzonych rozliczeń.").foregroundStyle(.secondary)
            } else {
                Grid(alignment: .leading, horizontalSpacing: 18, verticalSpacing: 6) {
                    GridRow { Text("Okres"); Text("Netto"); Text("Koszt firmy"); Text("Wypłacono"); Text("Pozostało") }
                        .font(.caption).foregroundStyle(.secondary)
                    ForEach(detail.settlements) { row in
                        GridRow {
                            Text(PersonnelText.month(row.period))
                            Text(PersonnelText.money(row.net, row.currency))
                            Text(PersonnelText.money(row.companyCost, row.currency))
                            Text(PersonnelText.money(row.paid, row.currency))
                            Text(PersonnelText.money(row.remaining, row.currency)).foregroundStyle(row.remaining > 0 ? Color.orange : Color.primary)
                        }
                    }
                }
                .font(.callout.monospacedDigit())
            }
        }
        section("Wypłaty i opłaty") {
            if detail.payments.isEmpty {
                Text("Brak zapisanych wypłat.").foregroundStyle(.secondary)
            } else {
                ForEach(detail.payments) { payment in
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(PersonnelCopy.paymentTitle(payment))
                            Text(PersonnelCopy.paymentMeta(payment)).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        VStack(alignment: .trailing, spacing: 2) {
                            Text(PersonnelText.money(payment.amount, payment.currency)).monospacedDigit()
                            if payment.reconciled { Text("Powiązana z bankiem").font(.caption2).foregroundStyle(.green) }
                        }
                    }
                    .padding(8)
                    .background(Color.primary.opacity(0.04), in: RoundedRectangle(cornerRadius: 6))
                }
            }
        }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline.weight(.medium))
            content()
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.card.opacity(theme == .light ? 1 : 0.9), in: RoundedRectangle(cornerRadius: 10))
    }

    private func item(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
        }
    }
}
