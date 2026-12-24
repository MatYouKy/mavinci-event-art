import SwiftUI

// „Transport z logistyki eventu” (u544, jak `LogisticsTransportModal` w CRM): auta z zakładki „Logistyka” z km, kosztem paliwa
// (stawka netto/km), opłatami i wynajmem. Zaznaczone trafiają do sekcji „Transport” kalkulacji — serwer: `eventCalculations.ts`
// (`logistics`, `importLogistics`). Pokazuje się po „Dodaj” w sekcji Transport (z „Dodaj ręcznie”) i z przycisku „Z logistyki”.

struct LogisticsTransportVehicle: Decodable, Identifiable, Hashable {
    struct Item: Decodable, Hashable {
        var name: String; var description: String; var unit: String; var quantity: Double; var days: Double; var unitPrice: Double; var vat: Double
        var net: Double { quantity * days * unitPrice }
    }
    var id: String
    var label: String
    var roleLabel: String
    var driver: String?
    var km: Double?
    var inCalculation: Bool
    var items: [Item]
}

struct LogisticsTransportList: Decodable { var vehicles: [LogisticsTransportVehicle] }
struct LogisticsTransportReply: Decodable { var message: String? }

struct LogisticsTransportSheet: View {
    let vehicles: [LogisticsTransportVehicle]
    /// Zaznaczone wpisy logistyki → wynik; błąd zostaje w oknie.
    let add: ([String]) async throws -> LogisticsTransportReply
    let done: (LogisticsTransportReply) -> Void
    /// „Dodaj ręcznie” — zwykły formularz pozycji transportu (gdy okno otworzył „Dodaj” w sekcji).
    var manual: (() -> Void)?
    let describe: (Error) -> String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var selected: Set<String> = []
    @State private var error: String?
    @State private var busy = false

    private var picked: [LogisticsTransportVehicle] { vehicles.filter { selected.contains($0.id) } }
    private var total: Double { picked.flatMap(\.items).reduce(0) { $0 + $1.net } }
    private var count: Int { picked.reduce(0) { $0 + $1.items.count } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Label("Transport z logistyki eventu", systemImage: "truck.box").font(.title3.weight(.light))
                Spacer()
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction).disabled(busy)
            }
            .padding()
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    Text("W zakładce „Logistyka” są auta z wyliczoną trasą. Zaznacz, które ująć w kalkulacji — paliwo wejdzie jako km × stawka netto/km (koszt paliwa z logistyki bez VAT 23%), opłaty i wynajem osobno. Kwoty możesz potem zmienić, np. doliczyć własną stawkę.")
                        .font(.caption).foregroundStyle(.secondary)
                    if vehicles.isEmpty {
                        Text("Auta w logistyce nie mają jeszcze kilometrów ani kosztów — uzupełnij trasę w zakładce „Logistyka” albo dodaj pozycję ręcznie.")
                            .font(.callout).foregroundStyle(.secondary)
                    }
                    ForEach(vehicles) { vehicle in row(vehicle) }
                }
                .padding()
            }
            Divider()
            HStack(spacing: 10) {
                if let error { Text(error).font(.caption).foregroundStyle(.red) }
                else if count > 0 {
                    (Text("Pozycji: \(count) · ") + Text(SettlementText.pln(total) + " netto").foregroundColor(theme.accent)).font(.callout)
                } else { Text("Nic nie zaznaczono").font(.callout).foregroundStyle(.secondary) }
                Spacer()
                if let manual {
                    Button { dismiss(); manual() } label: { Label("Dodaj ręcznie", systemImage: "plus") }.disabled(busy)
                }
                Button("Nie teraz") { dismiss() }.disabled(busy)
                Button {
                    Task { await submit() }
                } label: { Text(busy ? "Dodawanie…" : "Dodaj do kalkulacji") }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(busy || count == 0)
            }
            .padding()
        }
        .frame(minWidth: 620, idealWidth: 680, minHeight: 420, idealHeight: 520)
        .onAppear { selected = Set(vehicles.filter { !$0.inCalculation }.map(\.id)) }
    }

    private func row(_ vehicle: LogisticsTransportVehicle) -> some View {
        let on = selected.contains(vehicle.id)
        return HStack(alignment: .top, spacing: 10) {
            Toggle("", isOn: Binding(get: { on }, set: { if $0 { selected.insert(vehicle.id) } else { selected.remove(vehicle.id) } }))
                .toggleStyle(.checkbox).labelsHidden()
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(vehicle.label).font(.callout.weight(.medium))
                    Spacer()
                    if vehicle.inCalculation {
                        Text("Już w kalkulacji").font(.caption2).padding(.horizontal, 6).padding(.vertical, 2)
                            .background(Color.orange.opacity(0.15), in: Capsule()).foregroundStyle(.orange)
                    }
                }
                Text([vehicle.roleLabel, vehicle.driver.map { "kierowca: " + $0 }].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary)
                ForEach(Array(vehicle.items.enumerated()), id: \.offset) { _, item in
                    HStack {
                        Text(item.name + (item.unit == "auto" ? " · " + SettlementText.quantity(item.days) + " km × " + String(format: "%.4f", item.unitPrice).replacingOccurrences(of: ".", with: ",") + " zł/km" : ""))
                        Spacer()
                        Text(SettlementText.pln(item.net) + " netto").monospacedDigit()
                    }
                    .font(.caption)
                }
            }
        }
        .padding(10)
        .background(on ? theme.accent.opacity(0.07) : Color.primary.opacity(0.03), in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(on ? theme.accent.opacity(0.4) : Color.clear))
        .contentShape(Rectangle())
        .onTapGesture { if on { selected.remove(vehicle.id) } else { selected.insert(vehicle.id) } }
    }

    private func submit() async {
        busy = true; error = nil
        defer { busy = false }
        do {
            let reply = try await add(Array(selected))
            done(reply)
            dismiss()
        } catch { self.error = describe(error) }
    }
}
