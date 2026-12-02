import SwiftUI

/// Menu „⋯” z czynnościami — jeden wygląd w całej aplikacji. Wcześniej cienka ikona „⋯” / „⋯ w kółku” była słabo widoczna
/// i trudno ją było znaleźć; teraz to wypełnione kółko w kolorze akcentu motywu z ciemnymi kropkami (ok. 20 pt), bez strzałki.
/// Użycie jak `Menu { … }` bez etykiety: `MoreMenu { Button(…) … }`; dodatkowe modyfikatory (`.help`, `.disabled`, `.padding`)
/// działają jak dotąd.
struct MoreMenu<Content: View>: View {
    private let content: () -> Content
    @Environment(\.crmTheme) private var theme
    init(@ViewBuilder content: @escaping () -> Content) { self.content = content }
    var body: some View {
        Menu(content: content) {
            Image(systemName: "ellipsis.circle.fill")
                .font(.system(size: 19))
                .symbolRenderingMode(.palette)
                .foregroundStyle(Color.black.opacity(0.78), theme.accent)
                .accessibilityLabel("Więcej czynności")
        }
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .fixedSize()
    }
}
