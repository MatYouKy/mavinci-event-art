import SwiftUI
import UniformTypeIdentifiers

// MARK: Marketing → „Poradniki” — lista poradników i edytor (1:1 z CRM `ArticlesWorkspace.tsx`): tytuł, adres, wstęp, treść
// w prostym Markdownie z podglądem, okładka 1200 × 630, miasta powiązane, szkic z AI, publikacja, wycofanie i usunięcie.

@MainActor struct ArticlesView: View {
    @ObservedObject var store: ArticlesStore
    @EnvironmentObject private var state: Workspace
    @Environment(\.crmTheme) private var theme
    @State private var query = ""
    @State private var draft: ArticleDraft?
    @State private var pendingOpen: String??
    @State private var confirmDelete = false
    @State private var confirmUnpublish = false
    @State private var aiShown = false
    @State private var pickCover = false

    private var current: ArticleItem? { store.home?.items.first { $0.id == store.openedID } }
    private var dirty: Bool { current.map { $0.draft != draft } ?? false }

    var body: some View {
        HSplitView {
            list.frame(minWidth: 260, idealWidth: 300, maxWidth: 380)
            editor.frame(minWidth: 520, maxWidth: .infinity, maxHeight: .infinity)
        }
        .navigationTitle("Poradniki")
        .navigationSubtitle("mavinci.pl/poradniki")
        .toolbar {
            if store.home?.aiEnabled == true {
                Button { aiShown = true } label: { Label("Szkic z AI", systemImage: "sparkles") }
            }
            Button { Task { await store.create() } } label: { Label("Nowy poradnik", systemImage: "plus") }
        }
        .task(id: state.employee?.id) { await store.load() }
        .onAppear { draft = current?.draft }
        .onChange(of: current) { _, item in draft = item?.draft }
        .sheet(isPresented: $aiShown) { ArticleAssistSheet(store: store, current: current, draft: $draft).environment(\.crmTheme, theme) }
        .confirmationDialog("Niezapisane zmiany", isPresented: Binding(get: { pendingOpen != nil }, set: { if !$0 { pendingOpen = nil } })) {
            Button("Przejdź bez zapisu") { if let next = pendingOpen { store.openedID = next }; pendingOpen = nil }
            Button("Zostań", role: .cancel) { pendingOpen = nil }
        } message: { Text("Poradnik ma niezapisane zmiany.") }
    }

    private func open(_ id: String?) {
        if dirty { pendingOpen = .some(id) } else { store.openedID = id }
    }

    // MARK: Lista
    private var list: some View {
        let needle = query.trimmingCharacters(in: .whitespaces).lowercased()
        let items = (store.home?.items ?? []).filter { needle.isEmpty || $0.title.lowercased().contains(needle) }
        return VStack(alignment: .leading, spacing: 8) {
            TextField("Szukaj poradnika", text: $query).textFieldStyle(.roundedBorder)
            if let error = store.loadError { Text(error).font(.callout).foregroundStyle(.red) }
            if store.home != nil && items.isEmpty {
                Text("Brak poradników — zacznij od „Nowy poradnik” albo „Szkic z AI”.").font(.callout).foregroundStyle(.secondary)
            }
            List(items, selection: Binding(get: { store.openedID }, set: { open($0) })) { item in
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.title).lineLimit(2)
                    Text("\(item.published ? "Na stronie" : "Kopia robocza") · \(max(1, item.draft.words / 200)) min")
                        .font(.caption).foregroundStyle(item.published ? Color.green : Color.secondary)
                }
            }
            .listStyle(.sidebar)
            Text("Praktyczne teksty dla organizatorów — pisz z własnego doświadczenia, bez wymyślonych realizacji i cen.")
                .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(10)
    }

    // MARK: Edytor
    @ViewBuilder private var editor: some View {
        if let current, let binding = Binding($draft) {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(current.published ? "Na stronie" : "Kopia robocza")
                            .font(.caption.weight(.semibold)).padding(.horizontal, 8).padding(.vertical, 3)
                            .background(Capsule().fill((current.published ? Color.green : Color.secondary).opacity(0.15)))
                        Spacer()
                        if current.published, let url = URL(string: "https://mavinci.pl/poradniki/\(current.slug)") {
                            Link(destination: url) { Label("Zobacz na stronie", systemImage: "arrow.up.right.square") }
                        }
                        Button("Zapisz") { Task { await store.save(current, binding.wrappedValue) } }.disabled(!dirty)
                        if current.published {
                            Button("Wycofaj ze strony") { confirmUnpublish = true }
                        } else {
                            Button("Opublikuj") { Task { await publish(current) } }.buttonStyle(.borderedProminent)
                        }
                        Button(role: .destructive) { confirmDelete = true } label: { Label("Usuń", systemImage: "trash") }
                    }
                    field("Tytuł (\(binding.wrappedValue.title.count)/70 widoczne w Google)") {
                        TextField("Tytuł", text: binding.title).textFieldStyle(.roundedBorder)
                    }
                    field(current.published ? "Adres (opublikowany — adres się nie zmienia)" : "Adres — mavinci.pl/poradniki/…") {
                        TextField("adres-poradnika", text: binding.slug).textFieldStyle(.roundedBorder).disabled(current.published)
                    }
                    field("Wstęp (\(binding.wrappedValue.lead.count)/155 widoczne w Google)") {
                        TextField("Co czytelnik zyska — 1–2 zdania", text: binding.lead, axis: .vertical).lineLimit(2...4).textFieldStyle(.roundedBorder)
                    }
                    HStack(alignment: .top, spacing: 12) {
                        field("Treść (\(binding.wrappedValue.words) słów)") {
                            TextEditor(text: binding.body).font(.system(.callout, design: .monospaced)).frame(minHeight: 420)
                                .scrollContentBackground(.hidden).padding(6)
                                .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.05)))
                            Text("## Nagłówek · ### Podnagłówek · - punkt · 1. lista · **pogrubienie** · *kursywa* · [tekst](https://… albo /oferta/…)")
                                .font(.caption2).foregroundStyle(.secondary)
                        }
                        field("Podgląd") {
                            ScrollView { ArticlePreview(markdown: binding.wrappedValue.body).padding(10) }
                                .frame(minHeight: 420)
                                .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.04)))
                        }
                    }
                    field("Okładka — 1200 × 630, kadr ze środka zdjęcia; też miniaturka linku") {
                        HStack(spacing: 10) {
                            if let cover = binding.wrappedValue.coverUrl {
                                SocialImageView(url: cover, contentMode: .fill).frame(width: 182, height: 96).clipShape(RoundedRectangle(cornerRadius: 8))
                            }
                            Button(binding.wrappedValue.coverUrl == nil ? "Wybierz okładkę…" : "Zmień okładkę…") { pickCover = true }
                            if binding.wrappedValue.coverUrl != nil { Button("Bez okładki") { binding.wrappedValue.coverUrl = nil } }
                        }
                        TextField("Opis zdjęcia (alt) — co widać na okładce", text: binding.coverAlt).textFieldStyle(.roundedBorder)
                    }
                    field("Miasta powiązane — pod poradnikiem linki do ofert w tych miastach (do 12)") {
                        ArticleCityChips(cities: store.home?.cities ?? [], selected: binding.citySlugs)
                    }
                }
                .padding(16)
            }
            .fileImporter(isPresented: $pickCover, allowedContentTypes: [.jpeg, .png, .webP, .heic, .tiff]) { result in
                guard case .success(let url) = result else { return }
                Task { if let cover = await store.uploadCover(current.id, file: url) { draft?.coverUrl = cover } }
            }
            .confirmationDialog("Usunąć poradnik?", isPresented: $confirmDelete) {
                Button("Usuń", role: .destructive) { Task { await store.delete(current.id) } }
            } message: { Text("„\(current.title)” zostanie usunięty\(current.published ? " także ze strony" : ""). Tej operacji nie można cofnąć.") }
            .confirmationDialog("Wycofać poradnik ze strony?", isPresented: $confirmUnpublish) {
                Button("Wycofaj") { Task { await store.setStatus(current.id, publish: false) } }
            } message: { Text("Poradnik zniknie ze strony i wróci do kopii roboczych.") }
        } else {
            ContentUnavailableView("Wybierz poradnik", systemImage: "book", description: Text("Wybierz poradnik z listy albo utwórz nowy."))
        }
    }

    private func publish(_ item: ArticleItem) async {
        if dirty, let draft { guard await store.save(item, draft) != nil else { return } }
        await store.setStatus(item.id, publish: true)
    }

    private func field<Content: View>(_ label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Podgląd treści: `##` / `###` nagłówki, listy i akapity (pogrubienie, kursywa i linki — Markdown wbudowany).
struct ArticlePreview: View {
    let markdown: String
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(markdown.components(separatedBy: "\n").enumerated()), id: \.offset) { _, raw in
                line(raw.trimmingCharacters(in: .whitespaces))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func line(_ text: String) -> some View {
        if text.hasPrefix("### ") {
            Text(inline(String(text.dropFirst(4)))).font(.headline)
        } else if text.hasPrefix("## ") {
            Text(inline(String(text.dropFirst(3)))).font(.title3.weight(.semibold)).padding(.top, 6)
        } else if text.hasPrefix("- ") || text.hasPrefix("* ") {
            HStack(alignment: .firstTextBaseline, spacing: 6) { Text("•"); Text(inline(String(text.dropFirst(2)))) }
        } else if !text.isEmpty {
            Text(inline(text))
        }
    }

    private func inline(_ text: String) -> AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
    }
}

/// Wybór miast (zawijane przyciski) — do 12.
struct ArticleCityChips: View {
    let cities: [ArticleCity]
    @Binding var selected: [String]
    var body: some View {
        WrapLayout(spacing: 4) {
            ForEach(cities) { city in
                let on = selected.contains(city.slug)
                Button {
                    if on { selected.removeAll { $0 == city.slug } } else if selected.count < 12 { selected.append(city.slug) }
                } label: {
                    Text(city.name).font(.caption).padding(.horizontal, 8).padding(.vertical, 4)
                        .background(RoundedRectangle(cornerRadius: 6).fill(on ? Color.accentColor.opacity(0.2) : Color.primary.opacity(0.06)))
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// Szkic z AI: temat i miasta → tytuł, wstęp, treść (do otwartego pustego poradnika albo nowej kopii roboczej).
private struct ArticleAssistSheet: View {
    @ObservedObject var store: ArticlesStore
    let current: ArticleItem?
    @Binding var draft: ArticleDraft?
    @Environment(\.dismiss) private var dismiss
    @State private var topic = ""
    @State private var cities: [String] = []

    private var intoCurrent: Bool { current != nil && (draft?.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? false) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Szkic poradnika z AI").font(.title3.weight(.light))
            Text("Asystent napisze tytuł, wstęp i treść (700–1100 słów). Nie wymyśla realizacji, klientów ani cen — przed publikacją dopisz własne doświadczenia i sprawdź fakty. "
                 + (intoCurrent ? "Szkic trafi do otwartego, pustego poradnika." : "Szkic trafi do nowej kopii roboczej."))
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Text("Temat").font(.caption).foregroundStyle(.secondary)
            TextEditor(text: $topic).frame(height: 70).scrollContentBackground(.hidden).padding(4)
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.05)))
            Text("Miasta (opcjonalnie)").font(.caption).foregroundStyle(.secondary)
            ScrollView { ArticleCityChips(cities: store.home?.cities ?? [], selected: $cities) }.frame(maxHeight: 140)
            HStack {
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Napisz szkic") {
                    Task {
                        guard let result = await store.assist(topic: topic, cities: cities) else { return }
                        if intoCurrent, var next = draft {
                            next.title = result.title; next.lead = result.lead; next.body = result.body; next.coverAlt = result.coverAlt; next.citySlugs = result.citySlugs
                            draft = next
                        } else {
                            await store.create(result)
                        }
                        state?.succeed("Szkic gotowy — sprawdź fakty, dopisz własne doświadczenia i zapisz")
                        dismiss()
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(topic.trimmingCharacters(in: .whitespacesAndNewlines).count < 10)
            }
        }
        .padding(20)
        .frame(width: 560)
    }

    private var state: Workspace? { store.workspace }
}
