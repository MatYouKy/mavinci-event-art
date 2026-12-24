import SwiftUI

// MARK: Lista do odhaczenia w zadaniu (u536)
//
// Te same dane co CRM, telefon i tablet (`task_checklist_items`, API `/bridge/native/v1/tasks`): punkty do odhaczenia z jednym
// poziomem podpunktów. `TaskChecklistSection` — panel zadania (odhaczanie, dodawanie, zmiana treści, usuwanie; każda zmiana od razu
// na serwerze), `TaskChecklistEditor` — formularz zadania (lista zapisuje się razem z zadaniem, `TasksStore.saveChecklist`).

struct TaskChecklistItem: Decodable, Identifiable, Hashable {
    let id: String
    let parentId: String?
    let content: String
    let done: Bool
    let doneByName: String
    let children: [TaskChecklistItem]

    private enum CodingKeys: String, CodingKey { case id, parentId, content, done, doneByName, children }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        parentId = try c.decodeIfPresent(String.self, forKey: .parentId)
        content = (try? c.decode(String.self, forKey: .content)) ?? ""
        done = (try? c.decode(Bool.self, forKey: .done)) ?? false
        doneByName = (try? c.decode(String.self, forKey: .doneByName)) ?? ""
        children = (try? c.decode([TaskChecklistItem].self, forKey: .children)) ?? []
    }
}

/// Punkt w formularzu zadania: `serverID` — istniejący punkt, `nil` — nowy.
struct ChecklistDraftRow: Identifiable, Equatable {
    var id = UUID()
    var serverID: String?
    var content: String = ""
    var done = false
    var children: [ChecklistDraftRow] = []

    static func rows(_ items: [TaskChecklistItem]) -> [ChecklistDraftRow] {
        items.map { item in
            ChecklistDraftRow(serverID: item.id, content: item.content, done: item.done,
                              children: item.children.map { ChecklistDraftRow(serverID: $0.id, content: $0.content, done: $0.done) })
        }
    }
    var filled: Bool { !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
}

enum TaskChecklistProgress {
    static func of(_ items: [TaskChecklistItem]) -> (done: Int, total: Int) {
        let all = items.flatMap { [$0] + $0.children }
        return (all.filter(\.done).count, all.count)
    }
}

@MainActor private struct ChecklistBox: View {
    let checked: Bool
    var small = false
    let action: () -> Void
    @Environment(\.crmTheme) private var theme
    var body: some View {
        Button(action: action) {
            Image(systemName: checked ? "checkmark.square.fill" : "square")
                .font(small ? .body : .title3).foregroundStyle(checked ? theme.accent : Color.secondary)
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(checked ? "Odhaczone" : "Do zrobienia")
        .accessibilityAddTraits(.isButton)
    }
}

@MainActor struct ChecklistProgressBar: View {
    let done: Int
    let total: Int
    @Environment(\.crmTheme) private var theme
    var body: some View {
        if total > 0 {
            HStack(spacing: 8) {
                ProgressView(value: Double(done), total: Double(total)).tint(done == total ? CrmTheme.rgb(0x22c55e) : theme.accent)
                Text("\(done)/\(total)").font(.caption.monospacedDigit()).foregroundStyle(done == total ? CrmTheme.rgb(0x4ade80) : Color.secondary)
            }
        }
    }
}

// MARK: Panel zadania

@MainActor struct TaskChecklistSection: View {
    let task: BoardTask
    @ObservedObject var store: TasksStore
    @State private var newText = ""
    @State private var addingUnder: String?
    @State private var subText = ""
    @State private var editingID: String?
    @State private var editText = ""
    @FocusState private var focus: String?

    private var items: [TaskChecklistItem]? { store.details[task.id]?.checklist }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let items {
                let progress = TaskChecklistProgress.of(items)
                ChecklistProgressBar(done: progress.done, total: progress.total)
                ForEach(items) { item in
                    line(item, child: false)
                    ForEach(item.children) { line($0, child: true) }
                    if addingUnder == item.id {
                        HStack(spacing: 6) {
                            Image(systemName: "arrow.turn.down.right").foregroundStyle(.secondary)
                            TextField("Nowy podpunkt", text: $subText).textFieldStyle(.roundedBorder).focused($focus, equals: "sub")
                                .onSubmit { addSub(item.id) }
                                .onExitCommand { addingUnder = nil; subText = "" }
                        }.padding(.leading, 24)
                    }
                }
                HStack(spacing: 6) {
                    Image(systemName: "plus").foregroundStyle(.secondary)
                    TextField(items.isEmpty ? "Dodaj listę do odhaczenia — Enter dodaje punkt" : "Dodaj punkt", text: $newText)
                        .textFieldStyle(.roundedBorder).focused($focus, equals: "new")
                        .onSubmit {
                            let text = newText.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !text.isEmpty else { return }
                            newText = ""
                            Task { await store.checklistAdd(task, text, parent: nil); focus = "new" }
                        }
                }
            } else {
                ProgressView().controlSize(.small)
            }
        }
    }

    private func addSub(_ parent: String) {
        let text = subText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { addingUnder = nil; return }
        subText = ""
        Task { await store.checklistAdd(task, text, parent: parent); focus = "sub" }
    }

    @ViewBuilder private func line(_ item: TaskChecklistItem, child: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            ChecklistBox(checked: item.done, small: child) { Task { await store.checklistDone(task, item: item.id, done: !item.done) } }
            if editingID == item.id {
                TextField("Treść punktu", text: $editText).textFieldStyle(.roundedBorder).focused($focus, equals: "edit")
                    .onSubmit { commitEdit(item) }
                    .onExitCommand { editingID = nil }
            } else {
                VStack(alignment: .leading, spacing: 1) {
                    Text(item.content).strikethrough(item.done).foregroundStyle(item.done ? .secondary : .primary)
                        .font(child ? .callout : .body).textSelection(.enabled)
                    if item.done && !item.doneByName.isEmpty { Text(item.doneByName).font(.caption2).foregroundStyle(.tertiary) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
                .onTapGesture(count: 2) { editingID = item.id; editText = item.content; focus = "edit" }
                .help("Kliknij dwukrotnie, aby zmienić treść")
            }
            Menu {
                Button("Zmień treść", systemImage: "pencil") { editingID = item.id; editText = item.content; focus = "edit" }
                if !child { Button("Dodaj podpunkt", systemImage: "arrow.turn.down.right") { addingUnder = item.id; subText = ""; focus = "sub" } }
                Divider()
                Button(item.children.isEmpty ? "Usuń punkt" : "Usuń punkt z podpunktami", systemImage: "trash", role: .destructive) {
                    Task { await store.checklistDelete(task, item: item.id) }
                }
            } label: { Image(systemName: "ellipsis") }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().foregroundStyle(.secondary)
        }
        .padding(.leading, child ? 24 : 0)
    }

    private func commitEdit(_ item: TaskChecklistItem) {
        let text = editText.trimmingCharacters(in: .whitespacesAndNewlines)
        editingID = nil
        if text.isEmpty { Task { await store.checklistDelete(task, item: item.id) }; return }
        if text != item.content { Task { await store.checklistRename(task, item: item.id, content: text) } }
    }
}

// MARK: Formularz zadania

@MainActor struct TaskChecklistEditor: View {
    @Binding var rows: [ChecklistDraftRow]
    var disabled = false
    @FocusState private var focus: UUID?

    var body: some View {
        let all = rows.flatMap { [$0] + $0.children }.filter(\.filled)
        VStack(alignment: .leading, spacing: 6) {
            ChecklistProgressBar(done: all.filter(\.done).count, total: all.count)
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                editorLine(row, index: index, child: nil)
                ForEach(Array(row.children.enumerated()), id: \.element.id) { childIndex, child in
                    editorLine(child, index: index, child: childIndex)
                }
                if !disabled && row.filled {
                    Button { addChild(index) } label: { Label("Podpunkt", systemImage: "plus").font(.caption) }
                        .buttonStyle(.borderless).foregroundStyle(.secondary).padding(.leading, 30)
                }
            }
            if !disabled {
                Button { addAfter(nil, nil) } label: { Label(rows.isEmpty ? "Dodaj listę do odhaczenia" : "Dodaj punkt", systemImage: "plus") }
                    .buttonStyle(.borderless)
                if !rows.isEmpty {
                    Text("Enter — kolejny punkt. Strzałka obok punktu robi z niego podpunkt poprzedniego punktu (albo z powrotem punkt główny).")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .disabled(disabled)
    }

    private func binding(_ index: Int, _ child: Int?) -> Binding<ChecklistDraftRow> {
        Binding(
            get: {
                guard rows.indices.contains(index) else { return ChecklistDraftRow() }
                if let child { return rows[index].children.indices.contains(child) ? rows[index].children[child] : ChecklistDraftRow() }
                return rows[index]
            },
            set: { value in
                guard rows.indices.contains(index) else { return }
                if let child { if rows[index].children.indices.contains(child) { rows[index].children[child] = value } } else { rows[index] = value }
            })
    }

    @ViewBuilder private func editorLine(_ row: ChecklistDraftRow, index: Int, child: Int?) -> some View {
        let value = binding(index, child)
        let canIndent = child != nil || (index > 0 && row.children.isEmpty)
        HStack(spacing: 8) {
            ChecklistBox(checked: row.done, small: child != nil) { value.wrappedValue.done.toggle() }
            TextField(child == nil ? "Punkt do zrobienia" : "Podpunkt", text: value.content)
                .textFieldStyle(.roundedBorder)
                .strikethrough(row.done)
                .focused($focus, equals: row.id)
                .onSubmit { if row.filled { addAfter(index, child) } }
            if canIndent {
                Button { indent(index, child) } label: { Image(systemName: child == nil ? "arrow.turn.down.right" : "arrow.turn.up.left") }
                    .buttonStyle(.borderless).foregroundStyle(.secondary)
                    .help(child == nil ? "Zrób podpunktem poprzedniego punktu" : "Zrób punktem głównym")
            }
            Button { remove(index, child) } label: { Image(systemName: "xmark.circle.fill") }
                .buttonStyle(.borderless).foregroundStyle(.secondary).help("Usuń punkt")
        }
        .padding(.leading, child == nil ? 0 : 30)
    }

    private func addAfter(_ index: Int?, _ child: Int?) {
        let row = ChecklistDraftRow()
        if let index, let child {
            rows[index].children.insert(row, at: min(child + 1, rows[index].children.count))
        } else if let index {
            rows.insert(row, at: min(index + 1, rows.count))
        } else {
            rows.append(row)
        }
        DispatchQueue.main.async { focus = row.id }
    }

    private func addChild(_ index: Int) {
        let row = ChecklistDraftRow()
        rows[index].children.append(row)
        DispatchQueue.main.async { focus = row.id }
    }

    private func remove(_ index: Int, _ child: Int?) {
        if let child { rows[index].children.remove(at: child) } else { rows.remove(at: index) }
    }

    /// Punkt główny → podpunkt poprzedniego punktu; podpunkt → punkt główny zaraz po swoim punkcie (dalsze podpunkty idą z nim).
    private func indent(_ index: Int, _ child: Int?) {
        if let child {
            var parent = rows[index]
            var moved = parent.children[child]
            moved.children = Array(parent.children[(child + 1)...])
            parent.children = Array(parent.children[..<child])
            rows[index] = parent
            rows.insert(moved, at: index + 1)
        } else {
            guard index > 0, rows[index].children.isEmpty else { return }
            let moved = rows.remove(at: index)
            rows[index - 1].children.append(moved)
        }
    }
}
