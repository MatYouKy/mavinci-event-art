import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Przeciąganie kolejności „jak w przeglądarce” (jak `@hello-pangea/dnd` w CRM)
//
// Uchwyt ≡ podnosi wiersz: za kursorem idzie karta wiersza, a w liście zostaje przygaszone miejsce, które przesuwa się na żywo
// między pozostałymi wierszami (pozostałe rozsuwają się z animacją). Puszczenie w liście (także między wierszami) zapisuje nową
// kolejność — lista pokazuje ją od razu, bez powrotu do starej przed odpowiedzią serwera. Puszczenie poza listą albo Esc —
// wiersz wraca na swoje miejsce. Miejsce wstawienia liczone jest względem układu z chwili podniesienia (jak w przeglądarce),
// więc wiersze różnej wysokości nie „skaczą”.
// Wiersz można też upuścić na innej liście, która go przyjmuje (np. propozycja → pozycje oferty): ta lista podświetla wiersz
// albo całą listę pod kursorem i sama decyduje, co zrobić (np. potwierdzenie przeniesienia).
// Jedno przeciąganie naraz w całej aplikacji (`LiveReorderSession.shared`); koniec — upuszczenie albo puszczenie przycisku myszy.

/// Wynik upuszczenia na liście.
enum LiveReorderDrop {
    /// Własna lista — nowa kolejność identyfikatorów.
    case reorder([String])
    /// Wiersz z innej listy — jego tekst i wiersz pod kursorem (nil — wolne miejsce listy).
    case foreign(String, row: String?)
}

/// Bieżące przeciąganie wiersza (jedno w całej aplikacji).
@MainActor final class LiveReorderSession: ObservableObject {
    static let shared = LiveReorderSession()

    /// Lista, z której podniesiono wiersz, i jego identyfikator.
    @Published private(set) var list: String?
    @Published private(set) var item: String?
    /// Bieżąca kolejność listy źródłowej (z miejscem wiersza pod kursorem).
    @Published private(set) var order: [String]?
    /// Inna lista pod kursorem i jej wiersz (nil — wolne miejsce listy).
    @Published private(set) var foreignList: String?
    @Published private(set) var foreignRow: String?
    /// Tekst przeciąganego wiersza (inne listy rozpoznają po nim swoje wiersze).
    private(set) var payload: String?
    private var original: [String] = []
    /// Ramki wierszy listy źródłowej z chwili podniesienia.
    private var frozen: [String: CGRect]?
    private var generation = 0

    private static let motion = Animation.easeInOut(duration: 0.18)

    /// Podniesienie wiersza (uchwyt): dane dla systemu przeciągania i nasłuch puszczenia przycisku myszy.
    func begin(list: String, item: String, ids: [String], payload: String) -> NSItemProvider {
        generation += 1
        let current = generation
        self.list = list
        self.item = item
        self.payload = payload
        original = ids
        order = ids
        frozen = nil
        foreignList = nil
        foreignRow = nil
        Task { [weak self] in
            // Przycisk myszy jest wciśnięty przez całe przeciąganie; po jego puszczeniu upuszczenie przychodzi od razu —
            // chwila zapasu, potem wiersz wraca na miejsce (puszczenie poza listą, Esc).
            while NSEvent.pressedMouseButtons & 1 != 0 {
                do { try await Task.sleep(nanoseconds: 50_000_000) } catch { return }
            }
            do { try await Task.sleep(nanoseconds: 350_000_000) } catch { return }
            guard let self, self.generation == current, self.item != nil else { return }
            self.end(animated: true)
        }
        return NSItemProvider(object: payload as NSString)
    }

    /// Kolejność do pokazania: lista źródłowa w trakcie przeciągania — bieżąca, inaczej `pending` (zapis w toku) albo `ids`.
    /// Identyfikatory spoza `ids` są pomijane, nowe — dopisane na końcu.
    func arranged(list: String, ids: [String], pending: [String]?) -> [String] {
        guard let preferred = self.list == list ? (order ?? pending) : pending else { return ids }
        let known = Set(ids)
        var result = preferred.filter { known.contains($0) }
        let placed = Set(result)
        result.append(contentsOf: ids.filter { !placed.contains($0) })
        return result
    }

    func isLifted(list: String, item: String) -> Bool { self.list == list && self.item == item }

    func isForeignTarget(list: String, row: String?) -> Bool { foreignList == list && foreignRow == row }

    /// Czy lista `list` przyjmie bieżące przeciąganie (własny wiersz albo tekst, który `accepts` rozpoznaje).
    func accepted(by list: String, accepts: (String) -> Bool) -> Bool {
        guard item != nil, let source = self.list else { return false }
        if source == list { return true }
        guard let payload else { return false }
        return accepts(payload)
    }

    /// Kursor nad listą `list` w punkcie `point` (układ współrzędnych listy, ramki wierszy w tym samym układzie).
    func hover(list: String, at point: CGPoint, frames: [String: CGRect]) {
        guard let item, let source = self.list else { return }
        if list == source {
            if frozen == nil { frozen = frames }
            let layout = frozen ?? frames
            let others = original.filter { $0 != item }
            let index = others.filter { (layout[$0]?.midY ?? .greatestFiniteMagnitude) < point.y }.count
            var next = others
            next.insert(item, at: min(index, next.count))
            if next != order { withAnimation(Self.motion) { order = next } }
            if foreignList != nil {
                foreignList = nil
                foreignRow = nil
            }
        } else {
            let row = frames.first { $0.value.contains(point) }?.key
            if foreignList != list || foreignRow != row {
                foreignList = list
                foreignRow = row
            }
        }
    }

    /// Kursor opuścił listę: lista źródłowa wraca do kolejności sprzed podniesienia, inna lista gasi podświetlenie.
    func leave(list: String) {
        if list == self.list {
            if let order, order != original { withAnimation(Self.motion) { self.order = original } }
        } else if foreignList == list {
            foreignList = nil
            foreignRow = nil
        }
    }

    /// Upuszczenie na liście `list` kończy przeciąganie; nil — bez zmian.
    func drop(list: String) -> LiveReorderDrop? {
        guard item != nil, let source = self.list else { return nil }
        let result: LiveReorderDrop?
        if list == source {
            let next = order ?? original
            result = next == original ? nil : .reorder(next)
        } else if let payload {
            result = .foreign(payload, row: foreignList == list ? foreignRow : nil)
        } else {
            result = nil
        }
        end(animated: false)
        return result
    }

    private func end(animated: Bool) {
        frozen = nil
        original = []
        payload = nil
        if animated {
            withAnimation(Self.motion) { reset() }
        } else {
            reset()
        }
    }

    private func reset() {
        list = nil
        item = nil
        order = nil
        foreignList = nil
        foreignRow = nil
    }
}

/// Ramki wierszy listy (do wyliczenia miejsca wstawienia).
private struct LiveReorderFramesKey: PreferenceKey {
    static let defaultValue: [String: CGRect] = [:]
    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue()) { $1 }
    }
}

/// Lista z przeciąganiem kolejności „jak w przeglądarce”; wiersze mają uchwyt `LiveReorderHandle` z tym samym `list`.
@MainActor struct LiveReorderList<Item: Identifiable, Row: View, Empty: View>: View where Item.ID == String {
    /// Klucz listy (jednoznaczny w oknie, np. z identyfikatorem oferty).
    let list: String
    let items: [Item]
    var enabled = true
    var spacing: CGFloat = 10
    /// Czy lista przyjmuje wiersz z innej listy (po tekście z uchwytu).
    var accepts: (String) -> Bool = { _ in false }
    /// Zapis nowej kolejności; do jego końca lista pokazuje nową kolejność.
    let onReorder: ([String]) async -> Void
    /// Wiersz z innej listy upuszczony na tej (tekst, wiersz pod kursorem albo nil); `true` — przyjęty.
    var onForeignDrop: (String, String?) -> Bool = { _, _ in false }
    @ViewBuilder let row: (Item) -> Row
    @ViewBuilder let empty: () -> Empty

    @ObservedObject private var session = LiveReorderSession.shared
    @State private var frames: [String: CGRect] = [:]
    @State private var pending: [String]?
    @Environment(\.crmTheme) private var theme

    private var space: String { "live-reorder-\(list)" }

    var body: some View {
        let byID = Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let shown = session.arranged(list: list, ids: items.map(\.id), pending: pending).compactMap { byID[$0] }
        VStack(alignment: .leading, spacing: spacing) {
            if shown.isEmpty { empty() }
            ForEach(shown) { item in
                row(item)
                    .background(GeometryReader { geometry in
                        Color.clear.preference(key: LiveReorderFramesKey.self, value: [item.id: geometry.frame(in: .named(space))])
                    })
                    .opacity(session.isLifted(list: list, item: item.id) ? 0.35 : 1)
                    .overlay { marker(item.id) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .coordinateSpace(.named(space))
        .onPreferenceChange(LiveReorderFramesKey.self) { value in MainActor.assumeIsolated { frames = value } }
        .overlay {
            // Wiersz z innej listy nad wolnym miejscem tej listy — podświetlona cała lista.
            if session.isForeignTarget(list: list, row: nil) {
                RoundedRectangle(cornerRadius: 9).stroke(theme.accent, lineWidth: 2)
            }
        }
        .onDrop(of: [UTType.utf8PlainText, .plainText],
                delegate: LiveReorderDropDelegate(allowed: { enabled && session.accepted(by: list, accepts: accepts) },
                                                  hover: { point in session.hover(list: list, at: point, frames: frames) },
                                                  leave: { session.leave(list: list) },
                                                  drop: { performDrop() }))
    }

    /// Przygaszone miejsce podniesionego wiersza (przerywana ramka) albo podświetlenie wiersza pod kursorem z innej listy.
    @ViewBuilder private func marker(_ id: String) -> some View {
        if session.isLifted(list: list, item: id) {
            RoundedRectangle(cornerRadius: 9).strokeBorder(theme.accent.opacity(0.8), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
        } else if session.isForeignTarget(list: list, row: id) {
            RoundedRectangle(cornerRadius: 9).stroke(theme.accent, lineWidth: 2)
        }
    }

    /// Upuszczenie: własna lista — nowa kolejność (pokazana od razu, zapis w tle), inna lista — decyzja `onForeignDrop`.
    private func performDrop() -> Bool {
        switch session.drop(list: list) {
        case .reorder(let order):
            pending = order
            Task {
                await onReorder(order)
                if pending == order { pending = nil }
            }
            return true
        case .foreign(let text, let row):
            return onForeignDrop(text, row)
        case nil:
            return true
        }
    }
}

/// Upuszczenia na liście `LiveReorderList` — jedno miejsce docelowe na całą listę (także odstępy między wierszami).
private struct LiveReorderDropDelegate: DropDelegate {
    let allowed: () -> Bool
    let hover: (CGPoint) -> Void
    let leave: () -> Void
    let drop: () -> Bool

    func validateDrop(info: DropInfo) -> Bool { allowed() }

    func dropEntered(info: DropInfo) {
        if allowed() { hover(info.location) }
    }

    func dropUpdated(info: DropInfo) -> DropProposal? {
        guard allowed() else { return DropProposal(operation: .forbidden) }
        hover(info.location)
        return DropProposal(operation: .move)
    }

    func dropExited(info: DropInfo) { leave() }

    func performDrop(info: DropInfo) -> Bool { allowed() && drop() }
}

/// Uchwyt ≡ wiersza listy `LiveReorderList`: podnosi wiersz, za kursorem idzie `preview` (np. `LiveReorderPreview`).
@MainActor struct LiveReorderHandle<Preview: View>: View {
    let list: String
    let id: String
    /// Kolejność listy w chwili podniesienia (identyfikatory wierszy).
    let ids: [String]
    /// Tekst przeciąganego wiersza (inne listy rozpoznają po nim swoje wiersze); domyślnie identyfikator.
    var payload: String? = nil
    var help = "Przeciągnij, aby zmienić kolejność"
    @ViewBuilder let preview: () -> Preview

    var body: some View {
        Image(systemName: "line.3.horizontal")
            .font(.callout)
            .foregroundStyle(.secondary)
            .frame(width: 22, height: 28)
            .contentShape(Rectangle())
            .help(help)
            .onDrag {
                LiveReorderSession.shared.begin(list: list, item: id, ids: ids, payload: payload ?? id)
            } preview: {
                preview()
            }
    }
}

/// Karta podniesionego wiersza (za kursorem): nazwa i krótki opis.
struct LiveReorderPreview: View {
    let title: String
    var subtitle: String? = nil
    var symbol = "line.3.horizontal"
    @Environment(\.crmTheme) private var theme

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: symbol).foregroundStyle(theme.accent)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.callout.weight(.semibold)).lineLimit(1)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(width: 380, alignment: .leading)
        .background(theme.card, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(theme.accent.opacity(0.7), lineWidth: 1.5))
        .shadow(color: .black.opacity(0.3), radius: 8, y: 3)
        .padding(10)
    }
}
