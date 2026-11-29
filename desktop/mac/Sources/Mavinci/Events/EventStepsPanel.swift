import SwiftUI
import AppKit

// MARK: Kroki realizacji w Przeglądzie (1:1 z `EventStepsPanel`, `EventStepRow`, `EventStepActionDialog`, `AddEventStepDialog`,
// `EventStepsHelpModal`, `EventStepDeadlines`, `WarehouseAcceptForDialog`). Stan z kopii przeglądu na dysku; czynności przez RPC
// `update_event_step` / `add_event_step` / `set_event_step_deadline` / `accept_warehouse_event_for`.

struct EventStepRequest: Identifiable { let step: EventStep; let action: String; var id: String { "\(step.id):\(action)" } }

@MainActor struct EventStepsPanelView: View {
    @ObservedObject var store: EventCardStore
    let eventID: String
    let state: EventStepsState
    var onNavigate: (String) -> Void
    var canOpenTab: (String) -> Bool
    @EnvironmentObject private var workspace: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var pending: (step: String, action: String)?
    @State private var request: EventStepRequest?
    @State private var helpOpen = false
    @State private var addOpen = false
    @State private var showAllWaiting = false
    @State private var stageOverrides: [String: Bool] = [:]
    /// „Przyjmij do magazynu…” — administrator (karta eventu albo tryb testowy w widoku magazyniera) wskazuje opiekuna.
    @State private var acceptFor: EventStep?

    private let waitingPreview = 4
    private var testMode: Bool { workspace.testMode != nil }

    var body: some View {
        if let snapshot = state.snapshot {
            if !snapshot.steps.isEmpty || snapshot.can_add == true { panel(snapshot) }
        } else if state.hidden != true {
            card {
                Text("Kroki realizacji").font(.headline)
                HStack(spacing: 6) {
                    Text("Nie udało się wczytać kroków realizacji.").foregroundStyle(.red)
                    Button("Spróbuj ponownie") { Task { await store.loadOverview(eventID) } }.buttonStyle(.link).linkCursor()
                }
                .font(.callout)
            }
        }
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 10) { content() }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
    }

    private func panel(_ snapshot: EventStepsSnapshot) -> some View {
        let values = Array((snapshot.progress ?? [:]).values)
        let total = values.reduce(0) { $0 + $1.total }, done = values.reduce(0) { $0 + $1.done }
        let mineOpen = snapshot.steps.filter { $0.mine && $0.live }.count
        let waiting = snapshot.waiting_for ?? []
        let allClosed = !snapshot.steps.contains { $0.live }
        return card {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Kroki realizacji").font(.headline)
                    Text("Zamknięte \(done) z \(total)" + (mineOpen > 0 ? " · Twoje do zrobienia: \(mineOpen)" : ""))
                        .font(.caption).foregroundStyle(.secondary).monospacedDigit()
                }
                Spacer()
                if store.overviewLoading.contains(eventID) { ProgressView().controlSize(.small) }
                Button { Task { await store.loadOverview(eventID) } } label: { Image(systemName: "arrow.clockwise") }
                    .buttonStyle(.borderless).help("Odśwież kroki realizacji")
                Button { helpOpen = true } label: { Image(systemName: "questionmark.circle") }
                    .buttonStyle(.borderless).help("Pomoc: kroki i odpowiedzialność")
            }
            ProgressView(value: Double(done), total: Double(max(total, 1)))
                .tint(theme.accent)
                .accessibilityLabel("Postęp kroków realizacji")
                .accessibilityValue("\(done) z \(total) kroków zamkniętych")
            if let error = store.overviewErrors[eventID] {
                HStack(spacing: 6) {
                    Text(error).foregroundStyle(CrmTheme.rgb(0xfde68a).opacity(0.85))
                    Button("Odśwież") { Task { await store.loadOverview(eventID) } }.buttonStyle(.link).linkCursor()
                }
                .font(.caption)
            }
            waitingBox(waiting, allClosed: allClosed)
            VStack(alignment: .leading, spacing: 10) {
                ForEach(EventStepRules.stages, id: \.0) { item in
                    let steps = snapshot.steps.filter { $0.stage == item.0 }
                    if !steps.isEmpty { stageGroup(item.0, item.1, steps, progress: snapshot.progress?[item.0], snapshot: snapshot) }
                }
            }
            EventStepDeadlinesSection(store: store, eventID: eventID, snapshot: snapshot)
            if snapshot.can_add == true {
                Button { addOpen = true } label: { Label("Dodaj krok", systemImage: "plus") }
                    .buttonStyle(.borderless).foregroundStyle(theme.accent)
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .background(theme.accent.opacity(0.15), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .sheet(item: $request) { request in
            EventStepActionSheet(request: request) { note, payload in await perform(request.step, request.action, note: note, payload: payload) }
                .warehouseSheetStyle(workspace)
        }
        .sheet(isPresented: $helpOpen) {
            EventStepsHelpSheet(store: store, eventID: eventID, myRoles: snapshot.my_roles).warehouseSheetStyle(workspace)
        }
        .sheet(isPresented: $addOpen) {
            AddEventStepSheet(store: store, eventID: eventID).warehouseSheetStyle(workspace)
        }
        .sheet(item: $acceptFor) { _ in
            WarehouseAcceptForSheet(store: store, eventID: eventID, testMode: testMode).warehouseSheetStyle(workspace)
        }
    }

    /// Przycisk „Przyjmij do magazynu…”: administrator w karcie eventu (`can_accept_for`) albo w trybie testowym, gdy oglądana osoba
    /// ma rolę magazynu na tym evencie (zapis i tak idzie na administratora).
    private func acceptForAllowed(_ step: EventStep, _ snapshot: EventStepsSnapshot) -> Bool {
        step.key == "warehouse_accept" && step.live && (step.can_accept_for == true || (testMode && snapshot.my_roles?["warehouse"] == true))
    }

    // MARK: Czekamy na
    private func waitingBox(_ waiting: [EventStep], allClosed: Bool) -> some View {
        let visible = showAllWaiting ? waiting : Array(waiting.prefix(waitingPreview))
        return VStack(alignment: .leading, spacing: 6) {
            Text("CZEKAMY NA").font(.caption.weight(.semibold)).foregroundStyle(theme.accent).tracking(0.6)
            if waiting.isEmpty {
                Text(allClosed ? "Wszystkie kroki są zamknięte." : "Nic nie jest teraz do zrobienia — pozostałe kroki czekają na wcześniejsze.")
                    .font(.callout).foregroundStyle(.secondary)
            } else {
                ForEach(visible) { step in waitingRow(step) }
            }
            if waiting.count > waitingPreview {
                Button(showAllWaiting ? "Pokaż mniej" : "Pokaż wszystkie (\(waiting.count))") { showAllWaiting.toggle() }
                    .buttonStyle(.link).linkCursor().font(.caption)
            }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.black.opacity(0.15), in: RoundedRectangle(cornerRadius: 9))
    }
    private func waitingRow(_ step: EventStep) -> some View {
        let due = EventStepRules.dueLabel(step)
        return HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(step.title).font(.callout)
                    if step.mine { Text("Twój krok").font(.caption).foregroundStyle(theme.accent) }
                }
                waitingMeta(step, due: due).font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            if let phone = EventStepRules.telURL(step.assignee?.phone) {
                Button { NSWorkspace.shared.open(phone) } label: { Label("Zadzwoń", systemImage: "phone").font(.caption) }
                    .buttonStyle(.borderless).foregroundStyle(theme.accent)
                    .padding(.horizontal, 8).padding(.vertical, 4)
                    .background(theme.accent.opacity(0.1), in: RoundedRectangle(cornerRadius: 7))
                    .help("Zadzwoń: \(step.assignee?.name ?? EventStepRules.roles[step.owner_role] ?? "")")
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(step.status == "problem" ? CrmTheme.rgb(0xef4444).opacity(0.1) : step.isOverdue ? CrmTheme.rgb(0xfbbf24).opacity(0.1) : Color.primary.opacity(0.03),
                    in: RoundedRectangle(cornerRadius: 7))
    }

    private func waitingMeta(_ step: EventStep, due: String) -> Text {
        var text = Text(EventStepRules.ownerLabel(step))
        if !due.isEmpty {
            let dueText = Text(due).fontWeight(step.isOverdue ? .medium : .regular)
            text = text + Text(" · ") + (step.isOverdue ? dueText.foregroundColor(CrmTheme.rgb(0xfcd34d)) : dueText)
        }
        if step.status == "problem" { text = text + Text(" · problem").foregroundColor(CrmTheme.rgb(0xfca5a5)) }
        return text
    }

    // MARK: Etapy
    private func stageGroup(_ stage: String, _ label: String, _ steps: [EventStep], progress: EventStepProgress?, snapshot: EventStepsSnapshot) -> some View {
        let open = stageOverrides[stage] ?? steps.contains { $0.live }
        return VStack(alignment: .leading, spacing: 8) {
            Button { stageOverrides[stage] = !open } label: {
                HStack {
                    Text(label.uppercased()).font(.caption.weight(.semibold)).foregroundStyle(theme.accent).tracking(0.6)
                    Spacer()
                    if let progress { Text("\(progress.done)/\(progress.total)").font(.caption).foregroundStyle(.secondary).monospacedDigit() }
                    Image(systemName: "chevron.down").font(.caption).foregroundStyle(.secondary).rotationEffect(.degrees(open ? 180 : 0))
                }
                .padding(.horizontal, 6).padding(.vertical, 4).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if open {
                ForEach(steps) { step in
                    EventStepRowView(step: step, pendingAction: pending?.step == step.id ? pending?.action : nil, disabled: pending != nil,
                                     onAction: { trigger(step, $0) }, onNavigate: onNavigate, canOpenTab: canOpenTab,
                                     onAcceptFor: acceptForAllowed(step, snapshot) ? { acceptFor = step } : nil)
                }
            }
        }
    }

    // MARK: Czynności (`useEventStepActions`)
    private func trigger(_ step: EventStep, _ action: String) {
        guard pending == nil else { return }
        if EventStepRules.needsForm(step, action) { request = EventStepRequest(step: step, action: action); return }
        Task {
            if let error = await perform(step, action, note: "", payload: [:]) { workspace.error = error }
        }
    }
    /// Zwraca komunikat błędu albo `nil` po sukcesie.
    private func perform(_ step: EventStep, _ action: String, note: String, payload: [String: JSONValue]) async -> String? {
        guard pending == nil else { return nil }
        pending = (step.id, action)
        defer { pending = nil }
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let data = try await workspace.withPending("Zapisywanie…") {
                try await store.rpc("update_event_step", [
                    "p_step_id": .string(step.id), "p_action": .string(action),
                    "p_note": trimmed.isEmpty ? .null : .string(trimmed), "p_payload": .object(payload),
                ])
            }
            if let snapshot = try? JSONDecoder().decode(EventStepsSnapshot.self, from: data) {
                store.applySteps(eventID, snapshot)
            } else {
                await store.loadOverview(eventID)
            }
            workspace.succeed(EventStepRules.successMessages[action] ?? "Zapisano.")
            return nil
        } catch {
            return store.stepError(error)
        }
    }
}

// MARK: Terminy kroków (`EventStepDeadlines`)

/// „Terminy kroków” w pasku bocznym Przeglądu: domyślne terminy z planu kroków (liczone od daty eventu) i własne terminy kroków
/// tego eventu — wcześniejsze albo późniejsze. Zmienia autor eventu, sprzedawca albo administrator (`can_set_deadlines`);
/// RPC `set_event_step_deadline` (bez terminu — powrót do domyślnego).
@MainActor struct EventStepDeadlinesSection: View {
    @ObservedObject var store: EventCardStore
    let eventID: String
    let snapshot: EventStepsSnapshot
    @EnvironmentObject private var workspace: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var open = false
    @State private var drafts: [String: Date] = [:]
    @State private var saving: String?
    @State private var failure: (key: String, message: String)?

    private var steps: [EventStep] { snapshot.steps.filter(EventStepRules.deadlineEditable) }

    var body: some View {
        if snapshot.can_set_deadlines == true && !steps.isEmpty { section }
    }

    private var section: some View {
        let overridden = steps.filter { $0.due_overridden == true }.count
        return VStack(alignment: .leading, spacing: 10) {
            Button { open.toggle() } label: {
                HStack(spacing: 6) {
                    Image(systemName: "calendar.badge.clock").foregroundStyle(theme.accent)
                    Text("TERMINY KROKÓW").font(.caption.weight(.semibold)).foregroundStyle(theme.accent).tracking(0.6)
                    Spacer()
                    Text(overridden > 0 ? "Własne: \(overridden)" : "Domyślne").font(.caption).foregroundStyle(.secondary).monospacedDigit()
                    Image(systemName: "chevron.down").font(.caption).foregroundStyle(.secondary).rotationEffect(.degrees(open ? 180 : 0))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Terminy kroków")
            .accessibilityValue(open ? "rozwinięte" : "zwinięte")
            if open {
                Text(intro).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                ForEach(steps) { step in row(step) }
            }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.black.opacity(0.15), in: RoundedRectangle(cornerRadius: 9))
    }

    private var intro: String {
        var text = "Terminy liczą się od daty eventu. Możesz ustawić własny termin kroku dla tego eventu — wcześniejszy albo późniejszy. "
            + "Przypomnienie przychodzi dopiero po terminie."
        if let label = EventStepRules.profileLabel(snapshot.step_profile), let description = EventStepRules.profileDescription(snapshot.step_profile) {
            text += " Profil kroków kategorii: \(label) — \(description)"
        }
        return text
    }

    /// Bieżący termin kroku z dokładnością do minuty (wybór daty nie pokazuje sekund).
    private static func minute(_ date: Date) -> Date { Date(timeIntervalSince1970: floor(date.timeIntervalSince1970 / 60) * 60) }
    private func current(_ step: EventStep) -> Date? { step.due_at.flatMap(MeetingDates.parse).map(Self.minute) }
    private func fallback() -> Date {
        let calendar = MeetingDates.calendar
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: Date()) ?? Date()
        return calendar.date(bySettingHour: EventStepRules.defaultHour, minute: 0, second: 0, of: tomorrow) ?? tomorrow
    }
    private func dirty(_ step: EventStep) -> Bool {
        guard let draft = drafts[step.key] else { return false }
        guard let saved = current(step) else { return true }
        return abs(draft.timeIntervalSince(saved)) >= 60
    }

    private func row(_ step: EventStep) -> some View {
        let busy = saving == step.key
        let changed = dirty(step)
        let stage = EventStepRules.stages.first { $0.0 == step.stage }?.1 ?? step.stage
        return VStack(alignment: .leading, spacing: 6) {
            Text(step.title).font(.callout).fixedSize(horizontal: false, vertical: true)
            meta(step, stage: stage).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            WrapLine(spacing: 8) {
                DatePicker("Termin: \(step.title)", selection: Binding(
                    get: { drafts[step.key] ?? current(step) ?? fallback() },
                    set: { drafts[step.key] = Self.minute($0); failure = nil }
                ), displayedComponents: [.date, .hourAndMinute])
                .labelsHidden().datePickerStyle(.compact)
                .environment(\.timeZone, MeetingDates.zone)
                .environment(\.locale, Locale(identifier: "pl_PL"))
                .disabled(busy || saving != nil)
                if changed {
                    Button { Task { await save(step, drafts[step.key]) } } label: {
                        HStack(spacing: 5) {
                            if busy { ProgressView().controlSize(.mini) }
                            Text("Zapisz termin")
                        }
                        .font(.caption.weight(.medium)).padding(.horizontal, 10).padding(.vertical, 5)
                        .foregroundStyle(CrmTheme.rgb(0x210811))
                        .background(theme.accent, in: RoundedRectangle(cornerRadius: 7))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).disabled(saving != nil)
                } else if step.due_overridden == true {
                    Button { Task { await save(step, nil) } } label: {
                        HStack(spacing: 5) {
                            if busy { ProgressView().controlSize(.mini) } else { Image(systemName: "arrow.uturn.backward") }
                            Text("Przywróć domyślny")
                        }
                        .font(.caption).padding(.horizontal, 10).padding(.vertical, 5)
                        .foregroundStyle(Color.primary.opacity(0.85))
                        .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 7))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).disabled(saving != nil)
                    .help(Self.restoreHint(step))
                }
            }
            if let failure, failure.key == step.key {
                Text(failure.message).font(.caption).foregroundStyle(CrmTheme.rgb(0xfca5a5)).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 8).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.03), in: RoundedRectangle(cornerRadius: 7))
    }

    private static func restoreHint(_ step: EventStep) -> String {
        guard let base = step.default_due_at else { return "Domyślny termin z planu kroków" }
        return "Domyślny termin: " + EventStepRules.date(base)
    }

    private func meta(_ step: EventStep, stage: String) -> Text {
        var text = Text("\(stage) · \(EventStepRules.ownerLabel(step))")
        if let base = step.default_due_at { text = text + Text(" · domyślnie \(EventStepRules.date(base))") }
        if step.due_overridden == true { text = text + Text(" · własny termin").foregroundColor(theme.accent) }
        return text
    }

    private func save(_ step: EventStep, _ date: Date?) async {
        guard saving == nil else { return }
        if let date, date < Date().addingTimeInterval(-300) { failure = (step.key, "Termin nie może być w przeszłości."); return }
        saving = step.key
        failure = nil
        defer { saving = nil }
        let due: JSONValue = date.map { JSONValue.string(MeetingDates.iso($0)) } ?? .null
        do {
            let data = try await workspace.withPending("Zapisywanie terminu…") {
                try await store.rpc("set_event_step_deadline", [
                    "p_event_id": .string(eventID), "p_step_key": .string(step.key), "p_due_at": due,
                ])
            }
            drafts[step.key] = nil
            if let next = try? JSONDecoder().decode(EventStepsSnapshot.self, from: data), !next.steps.isEmpty {
                store.applySteps(eventID, next)
            } else {
                await store.loadOverview(eventID)
            }
            workspace.succeed(date.map { "Nowy termin: \(EventStepRules.date(MeetingDates.iso($0)))." } ?? "Przywrócono domyślny termin kroku.")
        } catch {
            failure = (step.key, store.stepError(error))
        }
    }
}

// MARK: Wiersz kroku

@MainActor struct EventStepRowView: View {
    let step: EventStep
    var pendingAction: String?
    var disabled = false
    var onAction: (String) -> Void
    var onNavigate: (String) -> Void
    var canOpenTab: (String) -> Bool
    /// Tylko u administratora (panel decyduje): „Przyjmij do magazynu…” ze wskazaniem opiekuna przygotowania.
    var onAcceptFor: (() -> Void)? = nil
    @Environment(\.crmTheme) private var theme
    @State private var expanded = false

    var body: some View {
        let tone = EventStepRules.tone(step)
        let chip = EventStepRules.chip(tone)
        let actions = EventStepRules.actions(step)
        let primary = actions.isEmpty ? nil : EventStepRules.primary(step, actions)
        let link = step.live ? EventStepRules.contextLink(step.key) : nil
        let context = link.flatMap { canOpenTab($0.tab) ? $0 : nil }
        let due = EventStepRules.dueLabel(step)
        let history = step.history ?? []
        let acceptFor = onAcceptFor != nil && step.live
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 7) {
                Text(EventStepRules.statuses[step.status] ?? step.status).font(.caption2.weight(.medium))
                    .padding(.horizontal, 8).padding(.vertical, 2).background(chip.0, in: Capsule()).foregroundStyle(chip.1)
                if step.mine && step.live {
                    Text("Twój krok").font(.caption2).padding(.horizontal, 8).padding(.vertical, 2)
                        .background(theme.accent.opacity(0.15), in: Capsule()).foregroundStyle(theme.accent)
                }
                Text(EventStepRules.kinds[step.kind] ?? step.kind).font(.caption).foregroundStyle(.tertiary)
                if step.blocks_ready == true && step.live && step.stage == "preparation" {
                    Text("· wymagane przed gotowością magazynu").font(.caption).foregroundStyle(.tertiary)
                }
            }
            Text(step.title).font(.callout.weight(.medium)).foregroundStyle(step.live ? Color.primary : Color.secondary).textSelection(.enabled)
            WrapLine(spacing: 14) {
                HStack(spacing: 4) {
                    Text("Odpowiada: \(EventStepRules.ownerLabel(step))")
                    if step.live, let phone = EventStepRules.telURL(step.assignee?.phone) {
                        Button { NSWorkspace.shared.open(phone) } label: { Image(systemName: "phone") }
                            .buttonStyle(.borderless).foregroundStyle(theme.accent)
                            .help("Zadzwoń: \(step.assignee?.name ?? EventStepRules.roles[step.owner_role] ?? "")")
                    }
                }
                if !due.isEmpty {
                    Text(Self.dueText(due))
                        .fontWeight(step.isOverdue && step.live ? .medium : .regular)
                        .foregroundStyle(step.isOverdue && step.live ? CrmTheme.rgb(0xfcd34d) : Color.secondary)
                }
                ForEach(meta, id: \.self) { Text($0) }
            }
            .font(.caption).foregroundStyle(.secondary)
            if let note = step.status_note, !note.isEmpty {
                (Text("\(Self.notePrefix(step.status)): ").foregroundColor(.secondary) + Text(note))
                    .font(.caption).textSelection(.enabled)
                    .padding(.horizontal, 9).padding(.vertical, 5).frame(maxWidth: .infinity, alignment: .leading)
                    .background(step.status == "problem" ? CrmTheme.rgb(0xef4444).opacity(0.1) : Color.black.opacity(0.15), in: RoundedRectangle(cornerRadius: 6))
            }
            if !step.blockers.isEmpty && step.live {
                Label {
                    Text("Czeka na: " + step.blockers.map { "\($0.title) (\(EventStepRules.roles[$0.owner_role] ?? "inna rola"))" }.joined(separator: ", "))
                } icon: { Image(systemName: "lock").foregroundStyle(.tertiary) }
                .font(.caption).foregroundStyle(.secondary)
            }
            if !actions.isEmpty || context != nil || acceptFor {
                WrapLine(spacing: 8) {
                    if acceptFor, let onAcceptFor {
                        Button { onAcceptFor() } label: {
                            Label("Przyjmij do magazynu…", systemImage: "person.crop.circle.badge.checkmark")
                                .font(.caption.weight(.medium))
                                .padding(.horizontal, 10).padding(.vertical, 5)
                                .foregroundStyle(theme.accent)
                                .background(theme.accent.opacity(0.15), in: RoundedRectangle(cornerRadius: 7))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(disabled || pendingAction != nil)
                        .opacity(disabled || pendingAction != nil ? 0.45 : 1)
                        .help("Przyjęcie zapisze się na Ciebie, a wskazany pracownik magazynu poprowadzi przygotowanie")
                    }
                    ForEach(actions, id: \.self) { action in actionButton(action, primary: action == primary) }
                    if let context {
                        Button { onNavigate(context.tab) } label: {
                            Label(context.label, systemImage: EventStepRules.tabSymbols[context.tab] ?? "doc.text").font(.caption)
                        }
                        .buttonStyle(.borderless).foregroundStyle(theme.accent)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 7))
                        .help("Przejdź do zakładki: \(context.label)")
                    }
                }
                .padding(.top, 4)
            }
            if (step.details?.isEmpty == false) || !history.isEmpty {
                Button { expanded.toggle() } label: {
                    Label(expanded ? "Ukryj szczegóły" : (step.details?.isEmpty == false && !history.isEmpty) ? "Szczegóły i historia" : step.details?.isEmpty == false ? "Szczegóły" : "Historia",
                          systemImage: expanded ? "chevron.up" : "chevron.down")
                        .font(.caption)
                }
                .buttonStyle(.borderless).foregroundStyle(.secondary)
                if expanded {
                    if let details = step.details, !details.isEmpty {
                        Text(details).font(.caption).textSelection(.enabled)
                            .padding(.horizontal, 10).padding(.vertical, 7).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.black.opacity(0.15), in: RoundedRectangle(cornerRadius: 6))
                    }
                    ForEach(Array(history.enumerated()), id: \.offset) { _, entry in
                        VStack(alignment: .leading, spacing: 2) {
                            historyLine(entry)
                            if let note = entry.note, !note.isEmpty { Text(note).foregroundStyle(Color.primary.opacity(0.75)) }
                        }
                        .font(.caption).foregroundStyle(.secondary)
                        .padding(.horizontal, 10).padding(.vertical, 5).frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.primary.opacity(0.03), in: RoundedRectangle(cornerRadius: 6))
                    }
                }
            }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(EventStepRules.rowFill(tone), in: RoundedRectangle(cornerRadius: 9))
    }

    private func historyLine(_ entry: EventStepHistory) -> Text {
        let label = Text(EventStepRules.historyLabel(entry))
        guard let status = entry.to_status else { return label }
        return label + Text(" → \(EventStepRules.statuses[status] ?? status)").foregroundColor(Color.secondary.opacity(0.7))
    }

    static func notePrefix(_ status: String) -> String {
        switch status { case "problem": return "Problem"; case "skipped": return "Powód pominięcia"; default: return "Notatka" }
    }

    static func dueText(_ due: String) -> String {
        if due.hasPrefix("do ") || due.hasPrefix("dziś") { return "Termin: \(due)" }
        return due.prefix(1).uppercased() + String(due.dropFirst())
    }

    private var meta: [String] {
        var items: [String] = []
        let quantity = EventStepRules.quantityLabel(step)
        if !quantity.isEmpty { items.append("Ilość: \(quantity)") }
        if let supplier = step.supplier, !supplier.isEmpty { items.append("Dostawca: \(supplier)") }
        if step.ordered_at != nil { items.append("Zamówiono: \(EventStepRules.date(step.ordered_at))") }
        if step.expected_at != nil { items.append("Dostawa: \(EventStepRules.date(step.expected_at))") }
        if step.key == "warehouse_accept", let name = step.caretaker?.name, !name.isEmpty { items.append("Opiekun przygotowania: \(name)") }
        if step.due_overridden == true && step.live { items.append("Termin ustawiony dla tego eventu") }
        if let listed = EventStepRules.listedLater(step) { items.append("W „Moje kroki” od \(listed)") }
        if step.completed_at != nil && (step.status == "done" || step.status == "skipped") {
            let who = [step.completed_by_name ?? "", EventStepRules.date(step.completed_at)].filter { !$0.isEmpty }.joined(separator: " · ")
            items.append("\(step.status == "skipped" ? "Pominięte" : "Zamknięte"): \(who)")
        }
        return items
    }

    private func actionColors(_ action: String, primary: Bool) -> (Color, Color) {
        if primary { return (theme.accent, CrmTheme.rgb(0x210811)) }
        switch action {
        case "take": return (theme.accent.opacity(0.15), theme.accent)
        case "problem": return (CrmTheme.rgb(0xef4444).opacity(0.1), CrmTheme.rgb(0xfecaca))
        case "skip": return (Color.clear, Color.secondary)
        default: return (Color.primary.opacity(0.05), Color.primary.opacity(0.85))
        }
    }

    private func actionButton(_ action: String, primary: Bool) -> some View {
        let blocked = EventStepRules.blocked(step, action)
        let isPending = pendingAction == action
        let colors = actionColors(action, primary: primary)
        return Button { onAction(action) } label: {
            HStack(spacing: 5) {
                if isPending { ProgressView().controlSize(.mini) }
                if blocked { Image(systemName: "lock") }
                Text(isPending ? "Zapisywanie…" : EventStepRules.actionLabel(step, action))
            }
            .font(.caption.weight(.medium))
            .padding(.horizontal, 10).padding(.vertical, 5)
            .foregroundStyle(colors.1)
            .background(colors.0, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(disabled || pendingAction != nil || blocked)
        .opacity(disabled || pendingAction != nil || blocked ? 0.45 : 1)
        .help(blocked ? "Najpierw muszą być zamknięte: \(step.blockers.map(\.title).joined(separator: ", "))" : "")
    }
}

/// Elementy w wierszu z zawijaniem (jak `flex-wrap`).
struct WrapLine: Layout {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 4
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let finite = proposal.width.flatMap { $0.isFinite ? $0 : nil }
        let width = finite ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width { y += line + lineSpacing; x = 0; line = 0 }
            x += size.width + spacing; line = max(line, size.height); widest = max(widest, x - spacing)
        }
        return CGSize(width: finite ?? widest, height: y + line)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX { y += line + lineSpacing; x = bounds.minX; line = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing; line = max(line, size.height)
        }
    }
}
