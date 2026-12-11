import AppKit
import SwiftUI

/// Przycisk paska narzędzi widoku (u495): ikona, nazwa, dymek i stan — `isOn` `nil` to przycisk akcji (np. „Cała sala”).
struct SceneToolItem: Identifiable {
    let id: String
    let title: String
    let icon: String
    let hintTitle: String
    let hint: String
    let isOn: Bool?
    let action: @MainActor () -> Void
}

/// Pasek narzędzi widoku wizualizacji (u495) — jak przybornik w Photoshopie: przyciski jeden pod drugim. Wąski — same ikony
/// (nazwa w dymku), rozciągnięty — ikony z nazwami: przeciągnięcie lewej krawędzi paska albo przycisk « / » na górze.
/// Ciemne tło marki, włączona warstwa — złote tło i ciemna ikona, czytelne na jasnej i ciemnej scenie. Szerokość zapamiętana.
@MainActor struct SceneToolRail: View {
    let groups: [[SceneToolItem]]
    @AppStorage("visualizations.toolsWide") private var wide = false
    @State private var hovered: String?

    static let dark = Color(red: 0x1c / 255, green: 0x1f / 255, blue: 0x33 / 255)
    static let gold = Color(red: 0xd3 / 255, green: 0xbb / 255, blue: 0x73 / 255)
    static let light = Color(red: 0xe5 / 255, green: 0xe4 / 255, blue: 0xe2 / 255)
    /// Przycisk wąskiego paska i szerokość przycisku z nazwą [pt].
    static let button: CGFloat = 28
    static let wideButton: CGFloat = 124

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Button { setWide(!wide) } label: {
                Image(systemName: wide ? "chevron.right.2" : "chevron.left.2")
                    .font(.system(size: 9, weight: .bold))
                    .frame(width: width, height: 14)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Self.light.opacity(hovered == "wide" ? 0.9 : 0.5))
            .onHover { inside in hover("wide", inside) }
            .infoPopover(wide ? "Same ikony" : "Ikony z nazwami", "Także przeciągnięciem lewej krawędzi paska.", edge: .leading)
            ForEach(Array(groups.filter { !$0.isEmpty }.enumerated()), id: \.offset) { index, group in
                if index > 0 {
                    Rectangle().fill(Self.light.opacity(0.15)).frame(width: width, height: 1).padding(.vertical, 2)
                }
                ForEach(group) { item in toolButton(item) }
            }
        }
        .padding(4)
        .background(RoundedRectangle(cornerRadius: 10).fill(Self.dark.opacity(0.94)))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Self.gold.opacity(0.3), lineWidth: 1))
        .overlay(alignment: .leading) { SceneToolRailGrip(wide: $wide).offset(x: -3) }
        .shadow(color: .black.opacity(0.25), radius: 4, y: 1)
        .environment(\.colorScheme, .dark)
    }

    private var width: CGFloat { wide ? Self.wideButton : Self.button }

    private func setWide(_ value: Bool) {
        guard value != wide else { return }
        withAnimation(.easeOut(duration: 0.15)) { wide = value }
    }

    private func hover(_ id: String, _ inside: Bool) {
        if inside { hovered = id } else if hovered == id { hovered = nil }
    }

    private func toolButton(_ item: SceneToolItem) -> some View {
        let on = item.isOn == true
        return Button { item.action() } label: {
            HStack(spacing: 8) {
                Image(systemName: item.icon)
                    .font(.system(size: 13, weight: .medium))
                    .frame(width: 18)
                if wide {
                    Text(item.title)
                        .font(.system(size: 12, weight: on ? .semibold : .regular))
                        .lineLimit(1)
                    Spacer(minLength: 0)
                }
            }
            .padding(.horizontal, wide ? 5 : 0)
            .frame(width: width, height: Self.button, alignment: wide ? .leading : .center)
            .foregroundStyle(on ? Self.dark : Self.light.opacity(hovered == item.id ? 1 : 0.82))
            .background(RoundedRectangle(cornerRadius: 6).fill(on ? Self.gold : Self.light.opacity(hovered == item.id ? 0.12 : 0)))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { inside in hover(item.id, inside) }
        .infoPopover(item.hintTitle, item.hint, edge: .leading)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Lewa krawędź paska: przeciągnięcie w lewo — nazwy przy ikonach, w prawo — same ikony (kursor zmiany szerokości z równowagą
/// push / pop). Przesunięcie liczone w układzie okna — krawędź przesuwa się razem z paskiem, więc pasek nie „skacze”.
private struct SceneToolRailGrip: View {
    @Binding var wide: Bool
    @State private var cursor = false

    var body: some View {
        Color.clear
            .frame(width: 6)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
            .onHover { inside in
                if inside && !cursor { NSCursor.resizeLeftRight.push(); cursor = true }
                if !inside && cursor { NSCursor.pop(); cursor = false }
            }
            .onDisappear { if cursor { NSCursor.pop(); cursor = false } }
            .gesture(
                DragGesture(minimumDistance: 4, coordinateSpace: .global).onChanged { value in
                    if value.translation.width < -16 && !wide { withAnimation(.easeOut(duration: 0.15)) { wide = true } }
                    if value.translation.width > 16 && wide { withAnimation(.easeOut(duration: 0.15)) { wide = false } }
                }
            )
            .help("Przeciągnij w lewo — ikony z nazwami, w prawo — same ikony")
    }
}
