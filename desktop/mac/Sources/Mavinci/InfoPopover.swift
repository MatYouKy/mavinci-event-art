import SwiftUI

/// Dymek „co to” przy przyciskach z samą ikoną (jak `VisualizationHint` w CRM i jak dymek opiekuna `OwnerAvatarPopover`):
/// najechanie z krótką zwłoką pokazuje nazwę i opis, zjechanie albo kliknięcie chowa. Zamiast `.help` — podpowiedź macOS
/// pokazuje się dopiero po dłuższej chwili i bez opisu, do czego służy przycisk.
@MainActor private struct InfoPopoverModifier: ViewModifier {
    let title: String
    let text: String
    let edge: Edge
    @State private var shown = false
    @State private var over = false

    func body(content: Content) -> some View {
        content
            .onHover { inside in
                over = inside
                refresh(delay: inside ? 450 : 0)
            }
            .simultaneousGesture(TapGesture().onEnded {
                over = false
                shown = false
            })
            .accessibilityLabel(title)
            .accessibilityHint(text)
            .popover(isPresented: $shown, arrowEdge: edge) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.callout.weight(.semibold))
                    if !text.isEmpty {
                        Text(text).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(10)
                .frame(width: 260, alignment: .leading)
            }
    }

    private func refresh(delay milliseconds: Int) {
        Task { @MainActor in
            if milliseconds > 0 { try? await Task.sleep(for: .milliseconds(milliseconds)) }
            if over != shown { shown = over }
        }
    }
}

extension View {
    /// Dymek „co to”: `title` — nazwa (np. „Zaznacz grupę”), `text` — do czego służy, `edge` — strona przycisku z dymkiem
    /// (u495: pasek narzędzi wizualizacji przy prawej krawędzi — dymek po lewej).
    func infoPopover(_ title: String, _ text: String = "", edge: Edge = .bottom) -> some View {
        modifier(InfoPopoverModifier(title: title, text: text, edge: edge))
    }
}
