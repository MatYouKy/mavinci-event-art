import AppKit
import SwiftUI

/// Lista „W scenie” nad paletą „Dodaj” (u431, jak `VisualizationSceneList` w CRM): elementy już dodane, w tych samych działach
/// co paleta (Scena i parkiet, Konstrukcje, Oświetlenie…), w trybie „Sala” — słupy, okna i drzwi. Kliknięcie zaznacza jak
/// na scenie (całą najwyższą grupę; w trybie „Sala” — sam element), ⌘ / ⇧ — dodaje albo odejmuje, dwuklik albo celownik —
/// sam element w kadrze. Zaznaczenie ze sceny podświetla wiersz i przewija listę do niego.
struct VisualizationSceneListView: View {
    @ObservedObject var store: VisualizationsStore
    /// Kadr na elementach (widok sceny).
    let focus: ([String]) -> Void
    @State private var open = true
    @State private var closed: Set<String> = []

    private struct ListSection: Identifiable {
        let id: String
        let label: String
        let items: [SceneItem]
    }

    private var sections: [ListSection] {
        let room = store.editorMode == .room
        let visible = store.items.filter { $0.kind.roomElement == room }
        return SceneGroup.allCases.compactMap { group in
            let list = visible.filter { $0.kind.group == group }
                .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
            return list.isEmpty ? nil : ListSection(id: group.rawValue, label: group.label, items: list)
        }
    }

    var body: some View {
        let sections = self.sections
        let total = sections.reduce(0) { $0 + $1.items.count }
        let rows = sections.reduce(0) { $0 + 1 + (closed.contains($1.id) ? 0 : $1.items.count) }
        return VStack(alignment: .leading, spacing: 6) {
            Button { open.toggle() } label: {
                HStack(spacing: 4) {
                    Image(systemName: "chevron.right").rotationEffect(.degrees(open ? 90 : 0)).font(.caption)
                    Text("W scenie").font(.headline)
                    Spacer()
                    Text("\(total)").font(.caption).foregroundStyle(.secondary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if open {
                if total == 0 {
                    Text(store.editorMode == .room ? "Brak słupów, okien i drzwi — dodaj je z listy poniżej." : "Nic jeszcze nie dodano — wybierz element z „Dodaj” poniżej.")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                } else if rows > 10 {
                    ScrollViewReader { proxy in
                        ScrollView { list(sections) }
                            .frame(height: 240)
                            .onChange(of: store.selection) { _, selected in
                                let first = sections.flatMap(\.items).first { selected.contains($0.id) }
                                if let first { proxy.scrollTo(first.id) }
                            }
                    }
                } else {
                    list(sections)
                }
            }
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color.secondary.opacity(0.08)))
    }

    private func list(_ sections: [ListSection]) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            ForEach(sections) { section in
                Button {
                    if closed.contains(section.id) { closed.remove(section.id) } else { closed.insert(section.id) }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "chevron.right").rotationEffect(.degrees(closed.contains(section.id) ? 0 : 90)).font(.caption2)
                        Text(section.label.uppercased()).font(.caption.weight(.semibold)).lineLimit(1)
                        Spacer()
                        Text("\(section.items.count)").font(.caption).foregroundStyle(.secondary)
                    }
                    .foregroundStyle(.secondary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                if !closed.contains(section.id) {
                    ForEach(section.items) { item in row(item) }
                }
            }
        }
        .padding(.trailing, 4)
    }

    private func row(_ item: SceneItem) -> some View {
        let selected = store.selection.contains(item.id)
        let top = SceneGroups.path(item).first
        let group: String? = top.map { store.groupNames[$0] ?? "Grupa" }
        var help = "\(item.name) — \(item.kind.label)"
        if let group { help += " · w grupie „\(group)”" }
        help += group == nil ? ". Kliknij — zaznacz" : ". Kliknij — zaznacz grupę"
        help += ", ⌘ / ⇧ — dodaj, dwuklik — sam element w kadrze."
        return HStack(spacing: 4) {
            Button {
                let flags = NSEvent.modifierFlags
                if flags.contains(.command) || flags.contains(.shift) { store.toggleUnit(item.id) } else { store.selectUnit(of: item.id) }
            } label: {
                HStack(spacing: 6) {
                    RoundedRectangle(cornerRadius: 2).fill(item.kind.color).frame(width: 10, height: 10)
                    Text(item.name).lineLimit(1).truncationMode(.tail)
                    Spacer(minLength: 0)
                    // Kłódka (u461): zablokowany element.
                    if item.isLocked { Image(systemName: "lock.fill").font(.caption2).foregroundStyle(.secondary) }
                    if group != nil { Image(systemName: "link").font(.caption2).foregroundStyle(.secondary) }
                }
                .padding(.vertical, 2)
                .padding(.leading, 14)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(selected ? Color.accentColor : Color.primary)
            .simultaneousGesture(TapGesture(count: 2).onEnded {
                // Po akcji pojedynczego kliknięcia (zaznacza grupę) — sam element i kadr na nim.
                DispatchQueue.main.async { only(item.id) }
            })
            .help(help)
            Button { only(item.id) } label: { Image(systemName: "scope") }
                .buttonStyle(.borderless)
                .foregroundStyle(.secondary)
                .help("Pokaż w widoku (sam element)")
        }
        .background(RoundedRectangle(cornerRadius: 5).fill(selected ? Color.accentColor.opacity(0.15) : Color.clear))
        .id(item.id)
    }

    private func only(_ id: String) {
        store.selectOnly(id)
        focus([id])
    }
}
