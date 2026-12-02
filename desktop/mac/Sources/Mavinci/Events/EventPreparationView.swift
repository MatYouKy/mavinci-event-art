import SwiftUI

// MARK: „Przygotowanie eventu” (przycisk w pasku karty eventu obok wydruków) — te same kroki co kreator w CRM
// (`EventPreparationWizard`): ramy czasowe → sprzęt → stanowiska i kierownik → ludzie → logistyka → kontrola i wysyłka.
// Kroki, stany i fakty liczy serwer wspólnymi zasadami (zakładka `preparation`, `src/lib/native/eventPreparation.ts`).
// Niczego nie blokuje: każdy krok można otworzyć w dowolnej chwili, „Otwórz …” przełącza zakładkę karty eventu.

struct EventPreparationData: Decodable, Hashable {
    struct Fact: Decodable, Hashable { var text: String; var tone: String }
    struct Step: Decodable, Identifiable, Hashable {
        var key: String
        var number: Int
        var title: String
        var status: String
        var summary: String
        var facts: [Fact]
        var tab: String
        var tabLabel: String
        var help: String
        var id: String { key }
    }
    struct Progress: Decodable, Hashable { var done: Int; var total: Int }
    var steps: [Step]
    var progress: Progress
    var current: Int
}

/// Przycisk w pasku narzędzi karty eventu z kreatorem w okienku.
@MainActor struct EventPreparationButton: View {
    @ObservedObject var store: EventCardStore
    let eventID: String
    /// Zakładki karty dostępne dla pracownika — „Otwórz …” tylko do nich.
    let tabs: Set<String>
    var openTab: (String) -> Void
    @State private var shown = false

    var body: some View {
        Button { shown.toggle() } label: { Label("Przygotowanie", systemImage: "checklist") }
            .help("Przygotowanie eventu krok po kroku: fazy, sprzęt, stanowiska, ludzie, logistyka, kontrola i wysyłka")
            .popover(isPresented: $shown, arrowEdge: .bottom) {
                EventPreparationView(store: store, eventID: eventID, tabs: tabs, openTab: { id in shown = false; openTab(id) })
            }
    }
}

@MainActor struct EventPreparationView: View {
    @ObservedObject var store: EventCardStore
    let eventID: String
    let tabs: Set<String>
    var openTab: (String) -> Void
    @Environment(\.crmTheme) private var theme
    @State private var selected: Int?
    @State private var showHelp = false

    private var data: EventPreparationData? { store.tab(eventID, "preparation", as: EventPreparationData.self) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            Divider()
            if let data {
                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(Array(data.steps.enumerated()), id: \.element.id) { index, step in
                            stepRow(step, index: index, active: index == current(data))
                        }
                    }
                    .padding(10)
                }
                Divider()
                footer(data)
            } else if let error = store.tabErrors["\(eventID)|preparation"] {
                VStack(spacing: 8) {
                    Text("Nie udało się wczytać stanu przygotowania.").font(.callout)
                    Text(error).font(.caption).foregroundStyle(.secondary)
                    Button("Spróbuj ponownie") { Task { await store.loadTab(eventID, "preparation") } }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity).padding(20)
            } else {
                ProgressView("Ładowanie…").frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(width: 460, height: 560)
        .task(id: eventID) { await store.loadTab(eventID, "preparation") }
    }

    private func current(_ data: EventPreparationData) -> Int {
        min(max(selected ?? data.current, 0), max(data.steps.count - 1, 0))
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text("Przygotowanie eventu").font(.headline)
                Text("Krok po kroku, w dowolnej kolejności — nic nie blokuje, kreator podpowiada i prowadzi do właściwej zakładki.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 4)
            if let progress = data?.progress {
                Text("\(progress.done)/\(progress.total) gotowe").font(.caption.weight(.medium)).foregroundStyle(theme.accent)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(theme.accent.opacity(0.12), in: Capsule())
            }
            Button { Task { await store.loadTab(eventID, "preparation") } } label: { Image(systemName: "arrow.clockwise") }
                .buttonStyle(.borderless).help("Odśwież")
                .disabled(store.tabLoading.contains("\(eventID)|preparation"))
        }
        .padding(14)
    }

    private static func color(_ status: String) -> Color {
        switch status {
        case "done": return CrmTheme.rgb(0x22c55e)
        case "attention": return CrmTheme.rgb(0xf59e0b)
        case "none": return Color.secondary.opacity(0.5)
        default: return CrmTheme.rgb(0xd3bb73)
        }
    }

    private static func statusLabel(_ status: String) -> String {
        switch status {
        case "done": return "Gotowe"
        case "attention": return "Do uwagi"
        case "none": return "Nie dotyczy"
        default: return "Do zrobienia"
        }
    }

    private static func toneColor(_ tone: String) -> Color {
        switch tone {
        case "ok": return CrmTheme.rgb(0x4ade80)
        case "warn": return CrmTheme.rgb(0xf59e0b)
        case "bad": return CrmTheme.rgb(0xf87171)
        default: return Color.secondary
        }
    }

    private static func toneIcon(_ tone: String) -> String {
        switch tone {
        case "ok": return "checkmark"
        case "warn": return "exclamationmark.triangle"
        case "bad": return "xmark.circle"
        default: return "info.circle"
        }
    }

    private func mark(_ step: EventPreparationData.Step) -> some View {
        let color = Self.color(step.status)
        return ZStack {
            if step.status == "done" || step.status == "attention" {
                Circle().fill(color)
                Image(systemName: step.status == "done" ? "checkmark" : "exclamationmark").font(.caption.weight(.bold)).foregroundStyle(.black)
            } else {
                Circle().strokeBorder(color, lineWidth: 2)
                if step.status == "none" {
                    Image(systemName: "minus").font(.caption.weight(.bold)).foregroundStyle(color)
                } else {
                    Text("\(step.number)").font(.caption.weight(.bold)).foregroundStyle(color)
                }
            }
        }
        .frame(width: 24, height: 24)
    }

    private func stepRow(_ step: EventPreparationData.Step, index: Int, active: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                selected = index
                showHelp = false
            } label: {
                HStack(alignment: .top, spacing: 10) {
                    mark(step)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text("\(step.number). \(step.title)").font(.callout.weight(.semibold))
                                .foregroundStyle(step.status == "none" ? Color.secondary : Color.primary)
                            Text(Self.statusLabel(step.status)).font(.caption2.weight(.medium)).foregroundStyle(Self.color(step.status))
                                .padding(.horizontal, 6).padding(.vertical, 1)
                                .background(Self.color(step.status).opacity(0.12), in: Capsule())
                        }
                        Text(step.summary).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: active ? "chevron.up" : "chevron.down").font(.caption).foregroundStyle(.tertiary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if active {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(step.facts.enumerated()), id: \.offset) { _, fact in
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Image(systemName: Self.toneIcon(fact.tone)).font(.caption2).foregroundStyle(Self.toneColor(fact.tone))
                            Text(fact.text).font(.caption).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    HStack(spacing: 8) {
                        if tabs.contains(step.tab) {
                            Button("Otwórz: \(step.tabLabel)") { openTab(step.tab) }.buttonStyle(.borderedProminent).controlSize(.small)
                        }
                        if step.key == "control" && tabs.contains("team") {
                            Button("Wyślij timeline: Zespół") { openTab("team") }.controlSize(.small)
                        }
                        Button { showHelp.toggle() } label: { Label("Po co ten krok?", systemImage: "questionmark.circle") }
                            .buttonStyle(.link).linkCursor().font(.caption)
                    }
                    if showHelp {
                        Text(step.help).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.leading, 34)
            }
        }
        .padding(8)
        .background(active ? Color.primary.opacity(0.05) : Color.clear, in: RoundedRectangle(cornerRadius: 8))
    }

    private func footer(_ data: EventPreparationData) -> some View {
        let index = current(data)
        return HStack {
            Button { selected = max(0, index - 1); showHelp = false } label: { Label("Wstecz", systemImage: "chevron.left") }
                .disabled(index == 0)
            Spacer()
            Text("Krok \(index + 1) z \(data.steps.count)").font(.caption).foregroundStyle(.secondary)
            Spacer()
            Button { selected = min(data.steps.count - 1, index + 1); showHelp = false } label: { Label("Dalej", systemImage: "chevron.right") }
                .disabled(index >= data.steps.count - 1)
        }
        .controlSize(.small)
        .padding(.horizontal, 14).padding(.vertical, 10)
    }
}
