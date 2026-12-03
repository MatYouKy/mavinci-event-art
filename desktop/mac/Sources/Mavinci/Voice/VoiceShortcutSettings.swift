import AppKit
import SwiftUI

// MARK: Ustawienia → „Siri i Apple Watch” (u354, `docs/voice-capture.md`)
//
// Osobisty klucz do skrótu „Zapisz w Mavinci” — szybki wpis głosem (spotkanie, zadanie, zapytanie) przyciskiem czynności na zegarku
// albo frazą „Cześć Mavinci” na iPhonie (Skróty głosowe). Klucz widać tylko raz, przy tworzeniu (w bazie jest jego skrót). To samo co w CRM (Ustawienia →
// Ogólne) i w telefonie (Ustawienia). Serwer: `/bridge/native/v1/voice` (`keys`, `keyCreate`, `keyRevoke`).

struct ShortcutKeyItem: Decodable, Identifiable, Hashable {
    var id: String
    var label: String
    var hint: String
    var createdAt: String
    var lastUsedAt: String?
}

struct ShortcutSetupInfo: Decodable {
    var url: String
    var steps: [String]
    var examples: [String]
}

private struct ShortcutKeysReply: Decodable {
    var keys: [ShortcutKeyItem]
    var setup: ShortcutSetupInfo?
}

private struct ShortcutKeyCreated: Decodable {
    var key: String
    var keys: [ShortcutKeyItem]
    var setup: ShortcutSetupInfo?
}

@MainActor struct VoiceShortcutSettings: View {
    @EnvironmentObject private var state: Workspace
    @State private var keys: [ShortcutKeyItem]?
    @State private var setup: ShortcutSetupInfo?
    @State private var newKey = ""
    @State private var busy = false
    @State private var error: String?
    @State private var revoking: ShortcutKeyItem?

    var body: some View {
        Form {
            Section {
                Text("Skrót „Zapisz w Mavinci”: naciskasz przycisk czynności na zegarku albo mówisz na iPhonie „Cześć Mavinci”, dyktujesz spotkanie, zadanie albo zapytanie — CRM zapisze je i odczyta potwierdzenie.")
                    .font(.callout).fixedSize(horizontal: false, vertical: true)
                if let keys {
                    ForEach(keys) { key in
                        HStack {
                            Label {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(key.label) · …\(key.hint)")
                                    Text(usage(key)).font(.caption).foregroundStyle(.secondary)
                                }
                            } icon: { Image(systemName: "key") }
                            Spacer()
                            Button("Wyłącz", role: .destructive) { revoking = key }.disabled(busy)
                        }
                    }
                    if keys.isEmpty { Text("Nie masz jeszcze klucza.").foregroundStyle(.secondary) }
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity)
                }
                if let error { Text(error).font(.caption).foregroundStyle(.red) }
                if newKey.isEmpty {
                    Button { Task { await create() } } label: { Label("Utwórz klucz do skrótu", systemImage: "plus") }.disabled(busy || keys == nil)
                } else {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Twój klucz — widoczny tylko teraz. Wklej go w skrócie po słowie „Bearer ” (ze spacją).").font(.caption).foregroundStyle(.secondary)
                        Text(newKey).font(.system(.body, design: .monospaced)).textSelection(.enabled)
                        Button { copy(newKey, "Klucz skopiowany.") } label: { Label("Kopiuj klucz", systemImage: "doc.on.doc") }
                    }
                }
            } header: {
                Text("Siri i Apple Watch")
            }
            if let setup {
                Section {
                    ForEach(Array(setup.steps.enumerated()), id: \.offset) { index, step in
                        Text("\(index + 1). \(step)").font(.caption).fixedSize(horizontal: false, vertical: true)
                    }
                    Button { copy(setup.url, "Adres skopiowany.") } label: { Label("Kopiuj adres skrótu", systemImage: "link") }
                    Text("Przykłady: " + setup.examples.map { "„\($0)”" }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                } header: {
                    Text("Jak ustawić skrót")
                } footer: {
                    Text("„Z ostatnim numerem” łączy wpis z ostatnią rozmową wykonaną z aplikacji Mavinci na telefonie (przycisk „Zadzwoń”). iPhone nie udostępnia listy połączeń aplikacjom ani skrótom.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .formStyle(.grouped)
        .frame(width: 520)
        .task { await load() }
        .confirmationDialog("Wyłączyć klucz?", isPresented: Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } })) {
            Button("Wyłącz", role: .destructive) { if let key = revoking { Task { await revoke(key) } } }
            Button("Anuluj", role: .cancel) { revoking = nil }
        } message: {
            Text("Skrót z kluczem …\(revoking?.hint ?? "") przestanie działać.")
        }
    }

    private func usage(_ key: ShortcutKeyItem) -> String {
        if let used = key.lastUsedAt { return "Ostatnio użyty: \(display(used))" }
        return "Utworzony: \(display(key.createdAt)) · jeszcze nieużyty"
    }

    private func display(_ iso: String) -> String {
        guard let date = MeetingDates.parse(iso) else { return iso }
        return MeetingDates.format(date, "d MMM yyyy, HH:mm")
    }

    private func copy(_ value: String, _ message: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(value, forType: .string)
        state.succeed(message)
    }

    private func load() async {
        guard let api = state.nativeAPI() else { error = "Brak połączenia z serwerem CRM."; return }
        do {
            let reply = try JSONDecoder().decode(ShortcutKeysReply.self, from: try await api.get("/voice", query: ["op": "keys"]))
            keys = reply.keys
            setup = reply.setup
            error = nil
        } catch {
            self.error = (error as? NativeFailure)?.message ?? "Nie udało się wczytać kluczy skrótu."
        }
    }

    private func create() async {
        guard let api = state.nativeAPI() else { return }
        busy = true
        defer { busy = false }
        do {
            let data = try await state.withPending("Tworzę klucz…") {
                try await api.post("/voice", ["op": .string("keyCreate"), "label": .string("iPhone i Apple Watch")])
            }
            let reply = try JSONDecoder().decode(ShortcutKeyCreated.self, from: data)
            keys = reply.keys
            setup = reply.setup ?? setup
            newKey = reply.key
            state.succeed("Klucz utworzony — skopiuj go do skrótu.")
        } catch {
            state.error = (error as? NativeFailure)?.message ?? "Nie udało się utworzyć klucza."
        }
    }

    private func revoke(_ key: ShortcutKeyItem) async {
        guard let api = state.nativeAPI() else { return }
        revoking = nil
        busy = true
        defer { busy = false }
        do {
            let data = try await state.withPending("Wyłączam klucz…") {
                try await api.post("/voice", ["op": .string("keyRevoke"), "id": .string(key.id)])
            }
            keys = try JSONDecoder().decode(ShortcutKeysReply.self, from: data).keys
            state.succeed("Klucz wyłączony.")
        } catch {
            state.error = (error as? NativeFailure)?.message ?? "Nie udało się wyłączyć klucza."
        }
    }
}
