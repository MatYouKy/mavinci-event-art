import SwiftUI

// „Pobierz z wizualizacji” (u538, jak `VisualizationEquipmentModal` w CRM): wizualizacje przypięte do eventu / zapytania
// (wprost, przez ofertę albo zapytanie) z listą sprzętu z ostatniego „Przelicz”. Zaznaczone trafiają do zakładki Sprzęt
// (checklista) albo do kalkulacji — serwer: `eventEquipment.ts` / `eventCalculations.ts` (`visualizations`, `importVisualization`).

struct VisualizationEquipmentSource: Decodable, Identifiable, Hashable {
    struct Line: Codable, Hashable { var equipmentId: String; var name: String; var count: Int; var owned: Int? }
    struct Scope: Codable, Hashable {
        var name: String; var location: String?; var parts: [String]
        /// „Hotel Omega · Nautica I, Nautica II” (jak `scopeLabel` w CRM).
        var label: String { [location, parts.isEmpty ? nil : parts.joined(separator: ", ")].compactMap { $0 }.joined(separator: " · ") }
    }
    var id: String
    var name: String
    var scope: Scope
    var builtAt: String?
    var fresh: Bool
    var via: String
    var items: [Line]

    var scopeText: String { scope.label }
    var units: Int { items.reduce(0) { $0 + $1.count } }
    var viaText: String { via == "event" ? "przypięta do eventu" : via == "offer" ? "z oferty" : "z zapytania" }
}

struct VisualizationEquipmentList: Decodable { var visualizations: [VisualizationEquipmentSource] }

/// Wynik dodania (sprzęt eventu — z konfliktami dostępności, kalkulacja — bez).
struct VisualizationImportReply: Decodable {
    var level: String?
    var message: String?
    var conflicts: [EquipmentImportResult.Conflict]?
}

struct VisualizationEquipmentSheet: View {
    /// `true` — sprzęt eventu (checklista), `false` — kalkulacja.
    let forEquipment: Bool
    let load: () async throws -> [VisualizationEquipmentSource]
    /// Zaznaczone wizualizacje → wynik; błąd zostaje w oknie.
    let add: ([String]) async throws -> VisualizationImportReply
    let done: (VisualizationImportReply) -> Void
    /// Tekst błędu jak w reszcie karty (`store.failureText`).
    let describe: (Error) -> String
    @Environment(\.dismiss) private var dismiss
    @State private var sources: [VisualizationEquipmentSource]?
    @State private var selected: Set<String> = []
    @State private var open: Set<String> = []
    @State private var error: String?
    @State private var busy = false

    private var picked: [VisualizationEquipmentSource] { (sources ?? []).filter { selected.contains($0.id) } }
    /// Kilka wizualizacji (kilka sal) — sztuki się sumują (jak `mergeVisualizationEquipment`).
    private var merged: [(name: String, count: Int)] {
        var order: [String] = []
        var lines: [String: (name: String, count: Int)] = [:]
        for source in picked {
            for line in source.items {
                if let known = lines[line.equipmentId] { lines[line.equipmentId] = (known.name, known.count + line.count) } else {
                    order.append(line.equipmentId)
                    lines[line.equipmentId] = (line.name, line.count)
                }
            }
        }
        return order.compactMap { lines[$0] }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Label(forEquipment ? "Pobierz sprzęt z wizualizacji" : "Dodaj sprzęt z wizualizacji do kalkulacji", systemImage: "shippingbox")
                    .font(.title3.weight(.light))
                Spacer()
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .padding()
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    Text(forEquipment
                         ? "Lista sprzętu z ostatniego „Przelicz” każdej wizualizacji. Brakujące pozycje dojdą do sprzętu eventu (i checklisty), istniejące dostaną co najmniej tyle sztuk, ile wymaga wizualizacja — w granicach dostępności. Kilka wizualizacji (np. kilka sal) — sztuki się sumują."
                         : "Sprzęt z ostatniego „Przelicz” jako pozycje z magazynu z ceną wynajmu za dzień. Pozycja, która już jest w kalkulacji, dostanie tyle sztuk, ile wymaga wizualizacja — ponowne dodanie nie dubluje. Kilka wizualizacji — sztuki się sumują.")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    if sources == nil && error == nil { ProgressView("Wczytuję wizualizacje…").padding(.vertical, 20) }
                    if let sources, sources.isEmpty {
                        Text("Nie przypięto żadnej wizualizacji. Przypnij ją w wizualizacji („Event” albo „Oferta”) i użyj „Przelicz”.")
                            .foregroundStyle(.secondary).padding(.vertical, 8)
                    }
                    ForEach(sources ?? []) { source in sourceRow(source) }
                    if let error { Text(error).foregroundStyle(.red).font(.callout) }
                }
                .padding()
            }
            Divider()
            HStack {
                Text(picked.isEmpty ? "Zaznacz wizualizacje" : "Razem: \(merged.count) poz., \(merged.reduce(0) { $0 + $1.count }) szt.")
                    .font(.caption).foregroundStyle(.secondary)
                Spacer()
                if busy { ProgressView().controlSize(.small) }
                Button(forEquipment ? "Dodaj do sprzętu eventu" : "Dodaj do kalkulacji") { Task { await submit() } }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(busy || merged.isEmpty)
            }
            .padding()
        }
        .frame(minWidth: 620, idealWidth: 700, minHeight: 420, idealHeight: 560)
        .task { await reload() }
    }

    @ViewBuilder private func sourceRow(_ source: VisualizationEquipmentSource) -> some View {
        let expanded = open.contains(source.id)
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 8) {
                Toggle("", isOn: Binding(get: { selected.contains(source.id) }, set: { on in
                    if on { selected.insert(source.id) } else { selected.remove(source.id) }
                }))
                .labelsHidden().toggleStyle(.checkbox).disabled(source.items.isEmpty)
                Button {
                    if expanded { open.remove(source.id) } else { open.insert(source.id) }
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 4) {
                            Image(systemName: expanded ? "chevron.down" : "chevron.right").font(.caption)
                            Text(source.name).fontWeight(.medium)
                            Text("· \(source.viaText)").font(.caption).foregroundStyle(.secondary)
                        }
                        Text(subtitle(source)).font(.caption).foregroundStyle(.secondary)
                        if source.items.isEmpty {
                            Text("Brak listy sprzętu — otwórz wizualizację i użyj „Przelicz”.").font(.caption).foregroundStyle(.orange)
                        } else if !source.fresh {
                            Label("Scena zmieniona po ostatnim „Przelicz” — lista może być nieaktualna.", systemImage: "exclamationmark.triangle")
                                .font(.caption).foregroundStyle(.orange)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            if expanded && !source.items.isEmpty {
                VStack(spacing: 2) {
                    ForEach(source.items, id: \.equipmentId) { line in
                        HStack {
                            Text(line.name).lineLimit(1)
                            Spacer()
                            Text("\(line.count) szt.").monospacedDigit()
                            Text(line.owned.map { "w magazynie \($0)" } ?? "")
                                .foregroundStyle(line.owned.map { line.count > $0 } == true ? Color.orange : Color.secondary)
                                .frame(width: 120, alignment: .trailing)
                        }
                        .font(.caption)
                    }
                }
                .padding(.leading, 28)
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.04)))
    }

    private func subtitle(_ source: VisualizationEquipmentSource) -> String {
        var parts: [String] = []
        if !source.scopeText.isEmpty { parts.append(source.scopeText) }
        if let date = source.builtAt.flatMap(MeetingDates.parse) {
            parts.append("przeliczona " + MeetingDates.format(date, "dd.MM.yyyy, HH:mm"))
        } else {
            parts.append("nie przeliczona")
        }
        parts.append("\(source.items.count) poz., \(source.units) szt.")
        return parts.joined(separator: " · ")
    }

    private func reload() async {
        do {
            let list = try await load()
            sources = list
            selected = Set(list.filter { !$0.items.isEmpty }.map(\.id))
            if list.count == 1 { open = [list[0].id] }
        } catch {
            self.error = describe(error)
        }
    }

    private func submit() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            let reply = try await add(picked.map(\.id))
            done(reply)
            dismiss()
        } catch {
            self.error = describe(error)
        }
    }
}
