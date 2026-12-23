import SwiftUI

// „Kopiuj do…” kalkulacji (u540, jak `CopyCalculationModal` w CRM): kalkulacja trafia do innego eventu albo zapytania z nazwą,
// notatkami i wszystkimi pozycjami (bez PDF i akceptacji) — nowa kalkulacja na bazie podobnej. Lista: najnowsze zapytania
// i eventy, wyszukiwanie po nazwie, miejscu i kliencie. Serwer: `src/lib/native/calculationCopy.ts` — odczyt `copyTargets`
// i czynność `copyTo` przez `CalculationBackend` (zakładka wydarzenia albo karta zapytania).

struct CalculationCopyTarget: Decodable, Identifiable, Hashable {
    var kind: String
    var id: String
    var name: String
    var detail: String

    var key: String { "\(kind):\(id)" }
    var isEvent: Bool { kind == "event" }
    /// Komunikat po kopii — jak `copySuccessMessage` w CRM.
    var copiedText: String { "Skopiowano kalkulację do \(isEvent ? "eventu" : "zapytania") „\(name)”." }

    /// „Kopiuj i otwórz” — karta eventu na zakładce Kalkulacje albo karta zapytania.
    @MainActor func open(in state: Workspace) {
        if isEvent { state.showEvent(id, cardTab: "calculations") } else { state.open(.inquiries, id: id) }
    }
}

struct CalculationCopyTargets: Decodable { var targets: [CalculationCopyTarget] }

/// Odpowiedź `copyTo`: nowa kalkulacja i jej właściciel.
struct CalculationCopyReply: Decodable {
    var calculationId: String
    var eventId: String?
    var inquiryId: String?
    var itemsCount: Int?
}

/// Kalkulacja wybrana do skopiowania (arkusz `CalculationCopySheet`).
struct CalculationCopyRoute: Identifiable, Hashable {
    let id: String
    let name: String
}

@MainActor struct CalculationCopySheet: View {
    let backend: CalculationBackend
    let route: CalculationCopyRoute
    /// Po kopii (arkusz już zamknięty); `open` — „Kopiuj i otwórz”.
    let onCopied: (CalculationCopyTarget, CalculationCopyReply, Bool) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var filter = "all"
    @State private var search = ""
    @State private var targets: [CalculationCopyTarget]?
    @State private var selection: String?
    @State private var problem: String?
    @State private var busy = false
    /// Jedna kopia na otwarcie arkusza — ponowienie po błędzie połączenia nie tworzy drugiej.
    @State private var requestID = UUID().uuidString.lowercased()

    private var picked: CalculationCopyTarget? { targets?.first { $0.key == selection } }
    private var inquiries: [CalculationCopyTarget] { (targets ?? []).filter { !$0.isEvent } }
    private var events: [CalculationCopyTarget] { (targets ?? []).filter(\.isEvent) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Label("Kopiuj kalkulację", systemImage: "arrow.right.doc.on.clipboard").font(.title3.weight(.light))
                    Text(route.name).font(.callout).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction).disabled(busy)
            }
            .padding()
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    Picker("Rodzaj", selection: $filter) {
                        Text("Wszystkie").tag("all")
                        Text("Zapytania").tag("inquiry")
                        Text("Eventy").tag("event")
                    }
                    .pickerStyle(.segmented).labelsHidden().fixedSize()
                    TextField("Szukaj po nazwie, miejscu lub kliencie", text: $search).textFieldStyle(.roundedBorder)
                }
                results
                if let problem { Text(problem).foregroundStyle(.red).font(.callout) }
            }
            .padding()
            Divider()
            HStack {
                Spacer()
                if busy { ProgressView().controlSize(.small) }
                Button("Kopiuj i otwórz") { Task { await copy(open: true) } }
                    .disabled(busy || picked == nil)
                Button("Kopiuj") { Task { await copy(open: false) } }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(busy || picked == nil)
            }
            .padding()
        }
        .frame(minWidth: 560, idealWidth: 640, minHeight: 460, idealHeight: 580)
        .task(id: "\(filter)|\(search)") { await reload() }
    }

    @ViewBuilder private var results: some View {
        if let targets {
            if targets.isEmpty {
                ContentUnavailableView {
                    Label(search.trimmingCharacters(in: .whitespaces).isEmpty ? "Brak eventów i zapytań" : "Brak wyników", systemImage: "magnifyingglass")
                } description: {
                    if !search.trimmingCharacters(in: .whitespaces).isEmpty { Text("Brak eventów i zapytań pasujących do wyszukiwania.") }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(selection: $selection) {
                    if filter == "all" {
                        if !inquiries.isEmpty { Section("Zapytania") { rows(inquiries) } }
                        if !events.isEmpty { Section("Eventy") { rows(events) } }
                    } else {
                        rows(targets)
                    }
                }
                .listStyle(.inset)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            ProgressView("Wyszukiwanie…").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func rows(_ items: [CalculationCopyTarget]) -> some View {
        ForEach(items, id: \.key) { target in
            HStack(spacing: 10) {
                Image(systemName: target.isEvent ? "calendar" : "tray").foregroundStyle(.secondary).frame(width: 18)
                VStack(alignment: .leading, spacing: 2) {
                    Text(target.name).lineLimit(1)
                    if !target.detail.isEmpty { Text(target.detail).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
            }
            .padding(.vertical, 2)
            .tag(target.key)
        }
    }

    /// Lista z serwera; przy wpisywaniu — po krótkiej przerwie (poprzednie wyszukiwanie przerywa `.task(id:)`).
    private func reload() async {
        let text = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty {
            try? await Task.sleep(nanoseconds: 300_000_000)
            if Task.isCancelled { return }
        }
        targets = nil
        problem = nil
        do {
            let list = try await backend.query("copyTargets", ["search": text, "filter": filter], as: CalculationCopyTargets.self).targets
            if Task.isCancelled { return }
            targets = list
            if let current = selection, !list.contains(where: { $0.key == current }) { selection = nil }
        } catch {
            if Task.isCancelled { return }
            targets = []
            problem = backend.failureText(error, "Nie udało się wyszukać eventów i zapytań.")
        }
    }

    private func copy(open: Bool) async {
        guard let target = picked, !busy else { return }
        busy = true
        problem = nil
        defer { busy = false }
        do {
            let body: [String: JSONValue] = [
                "id": .string(route.id), "to": .string(target.kind), "toId": .string(target.id), "requestId": .string(requestID),
            ]
            let data = try await backend.action("copyTo", body, reload: ["calculations"], success: nil, pending: "Kopiowanie kalkulacji…")
            let reply = try JSONDecoder().decode(CalculationCopyReply.self, from: data)
            dismiss()
            onCopied(target, reply, open)
        } catch {
            problem = backend.failureText(error, "Nie udało się skopiować kalkulacji.")
        }
    }
}
