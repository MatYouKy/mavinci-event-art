import SwiftUI
import AppKit

// Weekly i cele firmy (u563/u567, na Macu od u576) — jak `/crm/weekly` (`WeeklyWorkspace.tsx`): tydzień, kierunek firmy
// (wizja, misja, wartości), cele z krokami (zadania firmowe), notatki i decyzje tygodnia, przegląd tygodnia, uczestnicy
// weekly (podgląd bez zmian) i „Pokaż na TV”. Serwer: `/bridge/native/v1/weekly` (uprawnienia w bazie: `can_view_weekly`,
// `can_manage_goals`), kroki — `/bridge/native/v1/tasks`. Po zmianie serwer sam odświeża ekrany TV z weekly.

struct WeeklyData: Decodable {
    struct Week: Decodable { let start: String; let end: String; let label: String }
    struct Direction: Decodable { let vision: String; let mission: String; let values: String; let updatedAt: String? }
    struct Step: Decodable, Identifiable, Hashable {
        let taskId: String
        let title: String
        let status: String
        let column: String
        let dueDate: String?
        let done: Bool
        let eventId: String?
        let assignees: [String]
        var id: String { taskId }
    }
    struct Goal: Decodable, Identifiable {
        let id: String
        let title: String
        let description: String
        let serves: String
        let ownerId: String?
        let ownerName: String?
        let targetDate: String?
        let status: String
        let color: String
        let showOnScreen: Bool?
        let canEdit: Bool
        let steps: [Step]
        var progress: Double {
            if status == "done" { return 1 }
            guard !steps.isEmpty else { return 0 }
            return Double(steps.filter(\.done).count) / Double(steps.count)
        }
    }
    struct Notes: Decodable { let notes: String; let decisions: String; let updatedAt: String?; let updatedBy: String? }
    struct Item: Decodable, Identifiable { let id: String; let title: String; let when: String?; let extra: String?; let href: String }
    struct Overview: Decodable {
        let events: [Item]
        let meetings: [Item]
        let tasksDue: [Item]
        let overdue: [Item]
        let inquiries: [Item]
        let completedLastWeek: Int
    }
    struct Person: Decodable, Identifiable, Hashable { let id: String; let name: String }
    let week: Week
    let direction: Direction
    let goals: [Goal]
    let notes: Notes
    let overview: Overview
    let canManageGoals: Bool
    let canEditDirection: Bool
    let employees: [Person]
    let members: [Person]?
}

enum WeeklyText {
    static func status(_ value: String) -> String {
        switch value { case "paused": return "Wstrzymany"; case "done": return "Osiągnięty"; default: return "W realizacji" }
    }
    static func statusColor(_ value: String) -> Color {
        switch value { case "paused": return .orange; case "done": return CrmTheme.rgb(0xd3bb73); default: return .green }
    }
    static let colors = ["#d3bb73", "#4dabf7", "#69db7c", "#ff8787", "#da77f2", "#ffa94d", "#3bc9db"]
    /// „2027-01-15” → „15 sty 2027”.
    static func day(_ value: String?) -> String? {
        guard let value, let date = WeekDay.date(String(value.prefix(10))) else { return nil }
        return date.formatted(date: .abbreviated, time: .omitted)
    }
    static func when(_ value: String?) -> String? {
        guard let value else { return nil }
        if value.count <= 10 { return day(value) }
        return ISO8601DateFormatter.flexible(value)?.formatted(date: .abbreviated, time: .shortened) ?? day(value)
    }
}

struct WeeklyView: View {
    @EnvironmentObject private var state: Workspace
    @State private var week = WeekDay.monday()
    @State private var data: WeeklyData?
    @State private var error: String?
    @State private var notes = ""
    @State private var decisions = ""
    @State private var notesDirty = false
    @State private var editingDirection = false
    @State private var goalForm: GoalForm?
    @State private var stepFor: WeeklyData.Goal?
    @State private var membersShown = false
    @State private var screens: [ScreenItem] = []

    var body: some View {
        Group {
            if let data { content(data) }
            else if let error { ContentUnavailableView("Weekly", systemImage: "target", description: Text(error)) }
            else { ProgressView("Ładowanie weekly…").frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .navigationTitle("Weekly")
        .toolbar {
            ToolbarItemGroup {
                Button { go(WeekDay.adding(-7, to: week)) } label: { Label("Poprzedni tydzień", systemImage: "chevron.left") }
                Text(data?.week.label ?? "").font(.callout).monospacedDigit()
                Button { go(WeekDay.adding(7, to: week)) } label: { Label("Następny tydzień", systemImage: "chevron.right") }
                if week != WeekDay.monday() { Button("Ten tydzień") { go(WeekDay.monday()) } }
            }
            ToolbarItemGroup {
                if data?.canManageGoals == true {
                    Menu {
                        if screens.isEmpty { Text("Brak sparowanych ekranów") }
                        ForEach(screens) { screen in
                            Button(screen.online ? screen.name : "\(screen.name) (wyłączony)") { showOnTV(screen) }
                        }
                        Divider()
                        Button("Ekrany TV…") { state.showScreen(.screens, fallback: "/crm/screens") }
                    } label: { Label("Pokaż na TV", systemImage: "tv") }
                    Button { membersShown = true } label: { Label("Uczestnicy", systemImage: "person.2") }
                    Button { goalForm = GoalForm() } label: { Label("Nowy cel", systemImage: "plus") }
                }
                Button { Task { await load() } } label: { Label("Odśwież", systemImage: "arrow.clockwise") }
            }
        }
        .task(id: week) { await load() }
        .task { await loadScreens() }
        .sheet(isPresented: $editingDirection) {
            if let data { DirectionSheet(direction: data.direction) { vision, mission, values in
                post(["op": .string("direction"), "vision": .string(vision), "mission": .string(mission), "values": .string(values)])
            } }
        }
        .sheet(item: $goalForm) { form in
            GoalSheet(form: form, employees: data?.employees ?? []) { saved in
                var body: [String: JSONValue] = [
                    "op": .string("goalSave"), "title": .string(saved.title), "description": .string(saved.description), "serves": .string(saved.serves),
                    "status": .string(saved.status), "color": .string(saved.color), "showOnScreen": .bool(saved.showOnScreen),
                    "ownerId": saved.ownerId.isEmpty ? .null : .string(saved.ownerId),
                    "targetDate": saved.hasTarget ? .string(WeekDay.string(saved.targetDate)) : .null,
                ]
                if let id = saved.goalID { body["id"] = .string(id) }
                post(body)
            }
        }
        .sheet(item: $stepFor) { goal in
            StepSheet(goal: goal, employees: data?.employees ?? []) { title, details, due, assignees in addStep(goal, title, details, due, assignees) }
        }
        .sheet(isPresented: $membersShown) {
            if let data { MembersSheet(members: data.members ?? [], employees: data.employees) { id, remove in saveMember(id, remove: remove) } }
        }
    }

    // MARK: Treść

    private func content(_ data: WeeklyData) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if !data.canManageGoals {
                    Label("Podgląd — cele, kroki i notatki zmienia zarządzający weekly.", systemImage: "eye").foregroundStyle(.secondary)
                }
                direction(data)
                goals(data)
                overview(data)
                notesSection(data)
            }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func direction(_ data: WeeklyData) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Kierunek firmy").font(.title3.weight(.semibold))
                Spacer()
                if data.canEditDirection { Button("Edytuj") { editingDirection = true } }
            }
            HStack(alignment: .top, spacing: 12) {
                directionCard("Wizja", data.direction.vision, "Dokąd zmierzamy — jak firma ma wyglądać za kilka lat.")
                directionCard("Misja", data.direction.mission, "Po co jesteśmy i co codziennie robimy dla klientów.")
                directionCard("Wartości", data.direction.values, "Jak pracujemy i jak podejmujemy decyzje.")
            }
        }
    }

    private func directionCard(_ title: String, _ value: String, _ hint: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.headline).foregroundStyle(state.theme.accent)
            Text(value.isEmpty ? hint : value).foregroundStyle(value.isEmpty ? .secondary : .primary)
                .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(state.theme.card, in: RoundedRectangle(cornerRadius: 10))
    }

    private func goals(_ data: WeeklyData) -> some View {
        let active = data.goals.filter { $0.status != "done" }
        let done = data.goals.filter { $0.status == "done" }
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Cele").font(.title3.weight(.semibold))
                Spacer()
                if data.canManageGoals && data.goals.isEmpty { Button("Dodaj pierwszy cel") { goalForm = GoalForm() }.buttonStyle(.borderedProminent) }
            }
            if data.goals.isEmpty { Text("Brak celów.").foregroundStyle(.secondary) }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 380), spacing: 14, alignment: .top)], spacing: 14) {
                ForEach(active) { goal in goalCard(goal, manage: data.canManageGoals) }
            }
            if !done.isEmpty {
                DisclosureGroup("Osiągnięte (\(done.count))") {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 380), spacing: 14, alignment: .top)], spacing: 14) {
                        ForEach(done) { goal in goalCard(goal, manage: data.canManageGoals) }
                    }
                }
            }
        }
    }

    private func goalCard(_ goal: WeeklyData.Goal, manage: Bool) -> some View {
        let editable = manage && goal.canEdit
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                RoundedRectangle(cornerRadius: 2).fill(CrmTheme.hex(goal.color) ?? state.theme.accent).frame(width: 4)
                VStack(alignment: .leading, spacing: 3) {
                    Text(goal.title).font(.headline)
                    HStack(spacing: 6) {
                        Text(WeeklyText.status(goal.status)).font(.caption).padding(.horizontal, 6).padding(.vertical, 2)
                            .background(WeeklyText.statusColor(goal.status).opacity(0.18), in: Capsule())
                        if let owner = goal.ownerName { Text(owner).font(.caption).foregroundStyle(.secondary) }
                        if let target = WeeklyText.day(goal.targetDate) { Text("do \(target)").font(.caption).foregroundStyle(.secondary) }
                        if goal.showOnScreen != false && goal.status != "done" {
                            Label("na TV", systemImage: "tv").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                Spacer()
                if editable {
                    Menu {
                        Button("Edytuj cel") { goalForm = GoalForm(goal) }
                        Button("Dodaj krok") { stepFor = goal }
                        Divider()
                        Button("Usuń cel…", role: .destructive) { archive(goal) }
                    } label: { Image(systemName: "ellipsis.circle") }
                    .menuStyle(.borderlessButton).fixedSize()
                }
            }
            ProgressView(value: goal.progress).tint(CrmTheme.hex(goal.color) ?? state.theme.accent)
            if !goal.description.isEmpty { Text(goal.description).font(.callout).fixedSize(horizontal: false, vertical: true) }
            if !goal.serves.isEmpty { Text(goal.serves).font(.callout).italic().foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
            ForEach(goal.steps) { step in
                HStack(spacing: 8) {
                    Button { toggle(step) } label: {
                        Image(systemName: step.done ? "checkmark.circle.fill" : "circle").foregroundStyle(step.done ? Color.green : .secondary)
                    }
                    .buttonStyle(.borderless).disabled(!editable)
                    Text(step.title).strikethrough(step.done).foregroundStyle(step.done ? .secondary : .primary)
                    Spacer()
                    if let due = WeeklyText.day(step.dueDate) { Text(due).font(.caption).foregroundStyle(.secondary) }
                    if !step.assignees.isEmpty { Text(step.assignees.joined(separator: ", ")).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
                .contextMenu {
                    Button("Otwórz zadanie") { Task { await state.openLink(step.eventId.map { "/crm/events/\($0)?tab=tasks" } ?? "/crm/tasks/\(step.taskId)") } }
                    if editable { Button("Odepnij od celu…") { unlink(goal, step) } }
                }
            }
            if editable { Button { stepFor = goal } label: { Label("Dodaj krok", systemImage: "plus") }.buttonStyle(.link) }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(state.theme.card, in: RoundedRectangle(cornerRadius: 10))
    }

    private func overview(_ data: WeeklyData) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Przegląd tygodnia").font(.title3.weight(.semibold))
                Spacer()
                Text("Zamknięte zadania w poprzednim tygodniu: \(data.overview.completedLastWeek)").foregroundStyle(.secondary)
            }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 14, alignment: .top)], spacing: 14) {
                overviewList("Eventy", "sparkles", data.overview.events, empty: "Brak eventów w tym tygodniu.")
                overviewList("Spotkania", "calendar", data.overview.meetings, empty: "Brak spotkań.")
                overviewList("Nowe zapytania", "tray", data.overview.inquiries, empty: "Brak nowych zapytań.")
                overviewList("Zadania z terminem w tym tygodniu", "checklist", data.overview.tasksDue, empty: "Brak zadań z terminem.")
                overviewList("Po terminie", "exclamationmark.triangle", data.overview.overdue, empty: "Nic po terminie.", danger: true)
            }
        }
    }

    private func overviewList(_ title: String, _ symbol: String, _ items: [WeeklyData.Item], empty: String, danger: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("\(title) (\(items.count))", systemImage: symbol).font(.headline).foregroundStyle(danger && !items.isEmpty ? Color.red : .primary)
            if items.isEmpty { Text(empty).font(.callout).foregroundStyle(.secondary) }
            ForEach(items.prefix(12)) { item in
                Button { Task { await state.openLink(item.href) } } label: {
                    HStack(alignment: .firstTextBaseline) {
                        Text(item.title).lineLimit(1)
                        Spacer()
                        Text([WeeklyText.when(item.when), item.extra].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            if items.count > 12 { Text("i \(items.count - 12) więcej").font(.caption).foregroundStyle(.secondary) }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(state.theme.card, in: RoundedRectangle(cornerRadius: 10))
    }

    private func notesSection(_ data: WeeklyData) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Notatki i decyzje tygodnia").font(.title3.weight(.semibold))
                Spacer()
                if let by = data.notes.updatedBy, let at = WeeklyText.when(data.notes.updatedAt) { Text("\(by) · \(at)").font(.caption).foregroundStyle(.secondary) }
                if data.canManageGoals {
                    Button("Zapisz") { saveNotes() }.buttonStyle(.borderedProminent).disabled(!notesDirty)
                }
            }
            HStack(alignment: .top, spacing: 12) {
                notesEditor("Notatki ze spotkania", text: $notes, editable: data.canManageGoals)
                notesEditor("Decyzje i ustalenia", text: $decisions, editable: data.canManageGoals)
            }
        }
    }

    private func notesEditor(_ title: String, text: Binding<String>, editable: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            if editable {
                TextEditor(text: Binding(get: { text.wrappedValue }, set: { text.wrappedValue = $0; notesDirty = true }))
                    .font(.body).frame(minHeight: 160).scrollContentBackground(.hidden)
                    .padding(6).background(state.theme.card, in: RoundedRectangle(cornerRadius: 8))
            } else {
                Text(text.wrappedValue.isEmpty ? "—" : text.wrappedValue).textSelection(.enabled)
                    .frame(maxWidth: .infinity, minHeight: 80, alignment: .topLeading)
                    .padding(8).background(state.theme.card, in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: Serwer

    private func go(_ start: String) {
        if notesDirty { saveNotes() }
        week = start
    }

    private func load() async {
        guard let api = state.nativeAPI() else { return }
        do {
            let loaded = try JSONDecoder().decode(WeeklyData.self, from: try await api.get("/weekly?op=overview&week=\(week)"))
            data = loaded
            notes = loaded.notes.notes
            decisions = loaded.notes.decisions
            notesDirty = false
            error = nil
        } catch {
            if data == nil { self.error = (error as? NativeFailure)?.message ?? "Nie udało się pobrać weekly." }
            else { state.notice = (error as? NativeFailure)?.message ?? "Nie udało się odświeżyć weekly." }
        }
    }

    private func loadScreens() async {
        guard let api = state.nativeAPI() else { return }
        struct Reply: Decodable { let screens: [ScreenItem] }
        if let raw = try? await api.get("/screens?op=list"), let reply = try? JSONDecoder().decode(Reply.self, from: raw) { screens = reply.screens }
    }

    private func post(_ body: [String: JSONValue], success: String? = nil) {
        guard let api = state.nativeAPI() else { return }
        Task {
            do {
                _ = try await api.post("/weekly", body)
                if let success { state.notice = success }
                await load()
            } catch {
                state.notice = (error as? NativeFailure)?.message ?? "Nie udało się zapisać zmian."
            }
        }
    }

    private func saveNotes() {
        notesDirty = false
        post(["op": .string("notes"), "week": .string(week), "notes": .string(notes), "decisions": .string(decisions)], success: "Zapisano notatki tygodnia")
    }

    private func toggle(_ step: WeeklyData.Step) {
        guard let api = state.nativeAPI() else { return }
        var body: [String: JSONValue] = ["op": .string("move"), "id": .string(step.taskId), "column": .string(step.done ? "todo" : "completed"),
                                          "board": .string(step.eventId == nil ? "company" : "event")]
        if let eventID = step.eventId { body["eventId"] = .string(eventID) }
        Task {
            do { _ = try await api.post("/tasks", body); await load() }
            catch { state.notice = (error as? NativeFailure)?.message ?? "Nie udało się zmienić kroku." }
        }
    }

    private func addStep(_ goal: WeeklyData.Goal, _ title: String, _ details: String, _ due: Date?, _ assignees: [String]) {
        guard let api = state.nativeAPI() else { return }
        let description = [details.trimmingCharacters(in: .whitespacesAndNewlines), "Krok celu: \(goal.title)"].filter { !$0.isEmpty }.joined(separator: "\n\n")
        Task {
            do {
                let data = try await api.post("/tasks", [
                    "op": .string("save"), "board": .string("company"),
                    "data": .object(["title": .string(title), "description": .string(description), "dueDate": due.map { JSONValue.string(WeekDay.string($0)) } ?? JSONValue.null,
                                     "boardColumn": .string("todo"), "priority": .string("medium")]),
                    "assignees": .array(assignees.map { .string($0) }),
                ])
                struct Reply: Decodable { let id: String }
                let taskID = try JSONDecoder().decode(Reply.self, from: data).id
                _ = try await api.post("/weekly", ["op": .string("stepLink"), "goalId": .string(goal.id), "taskId": .string(taskID)])
                state.notice = "Dodano krok — zadanie jest w zadaniach firmowych"
                await load()
            } catch {
                state.notice = (error as? NativeFailure)?.message ?? "Nie udało się dodać kroku."
            }
        }
    }

    private func unlink(_ goal: WeeklyData.Goal, _ step: WeeklyData.Step) {
        guard confirm("Odpiąć krok od celu?", "Zadanie zostaje w CRM.", "Odepnij") else { return }
        post(["op": .string("stepUnlink"), "goalId": .string(goal.id), "taskId": .string(step.taskId)])
    }

    private func archive(_ goal: WeeklyData.Goal) {
        guard confirm("Usunąć cel „\(goal.title)”?", "Zadania kroków zostają w CRM.", "Usuń") else { return }
        post(["op": .string("goalArchive"), "id": .string(goal.id)])
    }

    private func saveMember(_ employeeID: String, remove: Bool) {
        post(["op": .string("member"), "employeeId": .string(employeeID), "remove": .bool(remove)])
    }

    private func showOnTV(_ screen: ScreenItem) {
        guard let api = state.nativeAPI() else { return }
        Task {
            do {
                _ = try await api.post("/screens", ["op": .string("show"), "id": .string(screen.id), "mode": .string("weekly"), "week": .string(week)])
                state.notice = "Ekran „\(screen.name)” pokazuje weekly"
            } catch {
                state.notice = (error as? NativeFailure)?.message ?? "Nie udało się przełączyć ekranu."
            }
        }
    }

    private func confirm(_ title: String, _ text: String, _ action: String) -> Bool {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.addButton(withTitle: action)
        alert.addButton(withTitle: "Anuluj")
        return alert.runModal() == .alertFirstButtonReturn
    }
}

// MARK: Formularze

struct GoalForm: Identifiable {
    var goalID: String?
    var title = ""
    var description = ""
    var serves = ""
    var ownerId = ""
    var hasTarget = false
    var targetDate = Date()
    var status = "active"
    var color = WeeklyText.colors[0]
    var showOnScreen = true
    var formID = UUID()

    init() {}
    init(_ goal: WeeklyData.Goal) {
        goalID = goal.id
        title = goal.title
        description = goal.description
        serves = goal.serves
        ownerId = goal.ownerId ?? ""
        if let target = goal.targetDate, let date = WeekDay.date(String(target.prefix(10))) { hasTarget = true; targetDate = date }
        status = goal.status
        color = goal.color
        showOnScreen = goal.showOnScreen ?? true
    }
}

extension GoalForm {
    var id: UUID { formID }
}

private struct GoalSheet: View {
    @State var form: GoalForm
    let employees: [WeeklyData.Person]
    let save: (GoalForm) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(form.goalID == nil ? "Nowy cel" : "Edytuj cel").font(.title2.weight(.light))
            Form {
                TextField("Cel", text: $form.title, prompt: Text("Np. 10 gal firmowych w 2027"))
                TextField("Opis", text: $form.description, axis: .vertical).lineLimit(2...5)
                TextField("Jak wspiera wizję i misję", text: $form.serves, axis: .vertical).lineLimit(1...3)
                Picker("Odpowiedzialny", selection: $form.ownerId) {
                    Text("—").tag("")
                    ForEach(employees) { person in Text(person.name).tag(person.id) }
                }
                Toggle("Termin", isOn: $form.hasTarget)
                if form.hasTarget { DatePicker("Do kiedy", selection: $form.targetDate, displayedComponents: .date) }
                Picker("Stan", selection: $form.status) {
                    Text("W realizacji").tag("active")
                    Text("Wstrzymany").tag("paused")
                    Text("Osiągnięty").tag("done")
                }
                .pickerStyle(.segmented)
                HStack {
                    Text("Kolor")
                    Spacer()
                    ForEach(WeeklyText.colors, id: \.self) { color in
                        Button { form.color = color } label: {
                            Circle().fill(CrmTheme.hex(color) ?? .gray).frame(width: 18, height: 18)
                                .overlay(Circle().stroke(Color.primary.opacity(form.color == color ? 0.8 : 0), lineWidth: 2).padding(-3))
                        }
                        .buttonStyle(.plain)
                    }
                }
                Toggle("Pokazuj na ekranie TV (weekly w biurze) — gdy cel jest aktywny albo wstrzymany", isOn: $form.showOnScreen)
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Zapisz") { save(form); dismiss() }
                    .keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
                    .disabled(form.title.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 560)
    }
}

private struct StepSheet: View {
    let goal: WeeklyData.Goal
    let employees: [WeeklyData.Person]
    let save: (String, String, Date?, [String]) -> Void
    @State private var title = ""
    @State private var details = ""
    @State private var hasDue = false
    @State private var due = Date()
    @State private var assignees: Set<String> = []
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Krok celu: \(goal.title)").font(.title3.weight(.semibold))
            Form {
                TextField("Co trzeba zrobić", text: $title, prompt: Text("Np. Przygotować ofertę pakietu gali dla hoteli"))
                TextField("Szczegóły (opcjonalnie)", text: $details, axis: .vertical).lineLimit(2...5)
                Toggle("Termin", isOn: $hasDue)
                if hasDue { DatePicker("Do kiedy", selection: $due, displayedComponents: .date) }
                Section("Kto") {
                    ForEach(employees) { person in
                        Toggle(person.name, isOn: Binding(get: { assignees.contains(person.id) }, set: { on in
                            if on { assignees.insert(person.id) } else { assignees.remove(person.id) }
                        }))
                    }
                }
            }
            .formStyle(.grouped)
            Text("Krok trafi do zadań firmowych w CRM — z powiadomieniem dla wybranych osób. Odhaczenie kroku w weekly zamyka zadanie.")
                .font(.caption).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Dodaj krok") {
                    save(title.trimmingCharacters(in: .whitespaces), details, hasDue ? due : nil, Array(assignees))
                    dismiss()
                }
                .keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
                .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 520, height: 560)
        .onAppear { if let owner = goal.ownerId { assignees = [owner] } }
    }
}

private struct DirectionSheet: View {
    let direction: WeeklyData.Direction
    let save: (String, String, String) -> Void
    @State private var vision = ""
    @State private var mission = ""
    @State private var values = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Kierunek firmy").font(.title2.weight(.light))
            field("Wizja", $vision)
            field("Misja", $mission)
            field("Wartości", $values)
            HStack {
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Zapisz") { save(vision, mission, values); dismiss() }.keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 600)
        .onAppear { vision = direction.vision; mission = direction.mission; values = direction.values }
    }

    private func field(_ title: String, _ text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            TextEditor(text: text).frame(height: 90).padding(4).background(Color.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 6))
        }
    }
}

private struct MembersSheet: View {
    let members: [WeeklyData.Person]
    let employees: [WeeklyData.Person]
    let save: (String, Bool) -> Void
    @State private var current: [WeeklyData.Person] = []
    @State private var adding = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Uczestnicy weekly").font(.title2.weight(.light))
            Text("Widzą weekly w swoim CRM i na Macu (menu Tablice → Weekly), bez zmian.").font(.callout).foregroundStyle(.secondary)
            List {
                if current.isEmpty { Text("Brak uczestników.").foregroundStyle(.secondary) }
                ForEach(current) { person in
                    HStack {
                        Text(person.name)
                        Spacer()
                        Button("Usuń") { save(person.id, true); current.removeAll { $0.id == person.id } }.buttonStyle(.link)
                    }
                }
            }
            .frame(minHeight: 180)
            HStack {
                Picker("Dodaj osobę", selection: $adding) {
                    Text("Wybierz…").tag("")
                    ForEach(employees.filter { person in !current.contains(where: { $0.id == person.id }) }) { person in Text(person.name).tag(person.id) }
                }
                Button("Dodaj") {
                    guard let person = employees.first(where: { $0.id == adding }) else { return }
                    save(person.id, false)
                    current.append(person)
                    adding = ""
                }
                .disabled(adding.isEmpty)
            }
            HStack { Spacer(); Button("Gotowe") { dismiss() }.keyboardShortcut(.defaultAction) }
        }
        .padding(20)
        .frame(width: 460, height: 460)
        .onAppear { current = members }
    }
}
