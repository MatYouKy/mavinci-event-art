import SwiftUI

/// Komunikat po czynności (snackbar): sukces, informacja albo błąd — wyraźny kolor, ikona i treść na dole okna.
struct Snack: Equatable, Identifiable {
    enum Kind { case success, info, error }
    /// Czynność w komunikacie (np. „Cofnij”) — przycisk obok treści; komunikat z czynnością znika po 8 s.
    struct Action { let title: String; let run: @MainActor () -> Void }
    let id = UUID()
    let kind: Kind
    let text: String
    var action: Action? = nil
    static func == (lhs: Snack, rhs: Snack) -> Bool { lhs.id == rhs.id }
}

extension Workspace {
    /// Potwierdzenie udanej czynności (zielony snackbar). W trybie testowym „widok jako” zapis do bazy jest sprawdzany i wycofywany.
    func succeed(_ text: String) {
        snack = Snack(kind: .success, text: testMode == nil ? text : "Tryb testowy: zapis sprawdzony i wycofany — nic nie zostało zmienione.")
    }
    /// Czynność z modalnym wskaźnikiem postępu — okno jest zablokowane, dopóki serwer nie odpowie. Postęp i etap
    /// (`pendingProgress`, `pendingDetail`) ustawia czynność; tu zerowane na początku i na końcu.
    func withPending<T>(_ text: String, _ work: () async throws -> T) async rethrows -> T {
        pending = text; pendingProgress = nil; pendingDetail = nil
        defer { pending = nil; pendingProgress = nil; pendingDetail = nil }
        return try await work()
    }
}

/// Snackbar na dole okna: sukces 4 s, informacja 5 s, błąd 9 s (lub do zamknięcia).
struct SnackbarHost: View {
    @EnvironmentObject private var state: Workspace
    /// Nawigacja okna, w którym jest widok (inne okna mają własną).
    @EnvironmentObject private var nav: WindowNavigation
    /// Komunikat pokazywany w oknie, w którym zaczęła się czynność (`Workspace.showsSnack`).
    private var shown: Snack? { state.showsSnack(in: nav) ? state.snack : nil }
    var body: some View {
        ZStack(alignment: .bottom) {
            if let snack = shown {
                SnackbarView(snack: snack) { dismiss(snack) }
                    .id(snack.id)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .task(id: snack.id) {
                        let seconds: Double = snack.action != nil ? 8 : snack.kind == .error ? 9 : snack.kind == .info ? 5 : 4
                        try? await Task.sleep(for: .seconds(seconds))
                        if state.snack?.id == snack.id { withAnimation(.easeInOut(duration: 0.2)) { dismiss(snack) } }
                    }
            }
        }
        .padding(.bottom, 22).padding(.horizontal, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        .animation(.spring(response: 0.32, dampingFraction: 0.86), value: shown?.id)
        .allowsHitTesting(shown != nil)
    }
    private func dismiss(_ snack: Snack) {
        guard state.snack?.id == snack.id else { return }
        state.snack = nil
        if snack.kind == .error { state.error = nil } else if snack.kind == .info { state.notice = nil }
    }
}

struct SnackbarView: View {
    let snack: Snack
    let close: () -> Void
    @Environment(\.crmTheme) private var theme
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Image(systemName: symbol).font(.title2).foregroundStyle(iconColor)
            Text(snack.text).font(.body.weight(.medium)).foregroundStyle(.white).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            Spacer(minLength: 8)
            if let action = snack.action {
                Button {
                    action.run()
                    close()
                } label: {
                    Text(action.title).font(.body.weight(.semibold)).foregroundStyle(.white)
                        .padding(.horizontal, 12).padding(.vertical, 5).background(Color.white.opacity(0.2), in: Capsule())
                }
                .buttonStyle(.plain)
            }
            Button(action: close) { Image(systemName: "xmark").font(.callout.weight(.semibold)).foregroundStyle(.white.opacity(0.85)) }
                .buttonStyle(.plain).help("Zamknij komunikat").accessibilityLabel("Zamknij komunikat")
        }
        .padding(.horizontal, 18).padding(.vertical, 14)
        .frame(maxWidth: 620)
        .background(background, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .shadow(color: .black.opacity(0.35), radius: 18, y: 8)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(snack.text)
    }
    private var symbol: String {
        switch snack.kind { case .success: return "checkmark.circle.fill"; case .info: return "info.circle.fill"; case .error: return "exclamationmark.triangle.fill" }
    }
    private var iconColor: Color { snack.kind == .info ? theme.accent : .white }
    private var background: Color {
        switch snack.kind {
        case .success: return Color(red: 0.13, green: 0.52, blue: 0.33)
        case .error: return Color(red: 0.74, green: 0.19, blue: 0.20)
        case .info: return Color(red: 0.16, green: 0.17, blue: 0.22)
        }
    }
}

/// Modalny wskaźnik trwającej czynności: przyciemnione tło blokuje kliknięcia od razu, okienko pojawia się po chwili (bez migania przy szybkich czynnościach).
/// Od u561: pasek postępu (`progress`), etap pod opisem (`detail`) i czas oczekiwania po 5 s.
struct PendingOverlay: View {
    let text: String
    var progress: Double? = nil
    var detail: String? = nil
    @State private var visible = false
    @State private var started = Date()
    var body: some View {
        ZStack {
            Color.black.opacity(visible ? 0.22 : 0.001).ignoresSafeArea().contentShape(Rectangle())
            if visible {
                VStack(spacing: 14) {
                    if let progress {
                        ProgressView(value: Swift.min(1, Swift.max(0, progress))).progressViewStyle(.linear).frame(width: 260)
                    } else {
                        ProgressView().controlSize(.large)
                    }
                    Text(text).font(.headline).multilineTextAlignment(.center)
                    TimelineView(.periodic(from: started, by: 1)) { context in
                        Text(caption(at: context.date)).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center).monospacedDigit()
                            .frame(maxWidth: 380).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.horizontal, 32).padding(.vertical, 26)
                .frame(minWidth: 280)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .shadow(color: .black.opacity(0.25), radius: 24, y: 10)
                .transition(.scale(scale: 0.96).combined(with: .opacity))
            }
        }
        .task {
            try? await Task.sleep(for: .milliseconds(180))
            withAnimation(.easeOut(duration: 0.15)) { visible = true }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(text)
    }

    private func caption(at now: Date) -> String {
        let base = detail ?? "Proszę czekać — czekamy na potwierdzenie serwera."
        let seconds = Int(now.timeIntervalSince(started))
        return seconds >= 5 ? "\(base) · \(seconds) s" : base
    }
}
