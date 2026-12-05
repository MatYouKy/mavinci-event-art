import SwiftUI
import AppKit
import UniformTypeIdentifiers

// MARK: Strefa sprzedawcy → „Prezentacje” — okna: wybór zdjęć (baza zdjęć — Materiały i albumy, odnośniki; produkty i realizacje
// bez kopiowania; social media — kopia WebP), wybór produktów i realizacji, dział (nazwa, opis, ikona, okładka — od razu przy
// tworzeniu, z dysku, przeciągnięciem albo z bazy — widoczność) i nowa karta (z produktu albo pusta). Te same źródła i reguły co w CRM.

/// Wybrana pozycja listy (produkt albo realizacja).
struct ShowcaseListPick: Hashable {
    let id: String
    let title: String
    let thumb: String?
}

/// Pozycja zaznaczona w oknie wyboru (zostaje przy zmianie zakładki); `ready` — zdjęcie już wgrane z dysku, `file` — jego plik
/// w Materiałach (folder, do którego trafiło).
private struct ShowcasePickEntry: Hashable {
    let key: String
    let source: ShowcasePhotoSource
    let photo: ShowcasePickPhoto
    var ready: ShowcasePhotoReply?
    var file: ShowcaseUploadReply.StoredFile?
}

/// Kafelek marki albo podfolderu w widoku Materiałów (okładka — najnowsze zdjęcie).
private struct ShowcaseFolderTile: Identifiable {
    let id: String
    let name: String
    let count: Int
    let cover: String?
    let symbol: String
    let target: ShowcasePhotoPlace
}

/// Produkt albo realizacja na liście (miniatura zdjęcia głównego).
private struct ShowcaseOwnerTile: Identifiable, Hashable {
    let id: String
    let title: String
    let detail: String
    let thumb: String?
    let inCard: Bool
}

/// Przeciągnięcie kafelka bazy zdjęć na album (tekst z prefiksem, tylko w aplikacji).
private enum ShowcasePickerDrag {
    static let prefix = "mavinci-showcase-basefile:"
}

/// Wybór zdjęć do prezentacji — jak w CRM: baza zdjęć (Materiały, albumy i drzewo Materiałów — marki i foldery z liczbą zdjęć,
/// folder pokazuje podfoldery i swoje zdjęcia, wyszukiwanie obejmuje podfoldery; „Wgraj z dysku” i przeciąganie z Findera zapisują
/// w oglądanym folderze, gdy wolno w nim zmieniać, albo w Materiałach → Zdjęcia, bez duplikatów; karta trzyma odnośnik), produkty
/// i realizacje (lista z miniaturą, potem zdjęcia — bez kopiowania), social media (kopia, gdy jest już karta albo dział).
/// Kafelek bazy przeciągnięty na album — odnośnik w albumie.
@MainActor struct ShowcasePhotoPickerSheet: View {
    @ObservedObject var store: ShowcaseStore
    let target: ShowcaseUploadTarget
    /// Produkty karty — pierwsze na liście „Produkty”.
    let products: [(String, String)]
    let single: Bool
    let onPick: ([ShowcasePhotoReply]) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var source: ShowcasePhotoSource = .material
    @State private var query = ""
    @State private var base: ShowcasePhotoBaseReply?
    @State private var album: String?
    @State private var place: ShowcasePhotoPlace?
    @State private var expanded = Set<String>()
    @State private var expandedReady = false
    @State private var owners: [ShowcaseOwnerTile] = []
    @State private var owner: ShowcaseListPick?
    @State private var photos: [ShowcasePickPhoto] = []
    @State private var hasMore = false
    @State private var problem: String?
    @State private var loading = false
    @State private var selected: [ShowcasePickEntry] = []
    @State private var dropping = false
    @State private var albumDrop: String?
    @State private var newAlbum: String?

    init(store: ShowcaseStore, target: ShowcaseUploadTarget, products: [(String, String)], single: Bool, onPick: @escaping ([ShowcasePhotoReply]) -> Void) {
        _store = ObservedObject(wrappedValue: store)
        self.target = target
        self.products = products
        self.single = single
        self.onPick = onPick
    }

    private var sources: [ShowcasePhotoSource] { ShowcasePhotoSource.allCases.filter { $0 != .social || target.canCopy } }
    private var albums: [ShowcaseAlbumOption] { base?.albums ?? [] }
    private var tree: [ShowcasePhotoBrand] { base?.tree ?? [] }
    private var canUpload: Bool { base?.base != nil || target.canCopy }
    private var placeBrand: ShowcasePhotoBrand? { place?.companyId.flatMap { id in tree.first { $0.companyId == id } } }
    private var placePath: [ShowcasePhotoFolder] { Self.path(placeBrand, place?.folderId) }
    /// Oglądany folder (albo główny folder marki), gdy wolno w nim zmieniać — tam trafią zdjęcia z dysku.
    private var uploadPlace: ShowcasePhotoPlace? {
        guard source == .material, let place, let brand = placeBrand, brand.canUpload else { return nil }
        return ShowcasePhotoPlace(companyId: brand.companyId, folderId: place.folderId)
    }
    /// „Materiały → Mavinci → Zdjęcia → Wesele” — dokąd trafią zdjęcia z dysku.
    private var uploadLabel: String? {
        if let upload = uploadPlace, let brand = placeBrand {
            let photosName: String = brand.folders.first { $0.systemKey == "photos" && $0.parentId == nil }?.name ?? "Zdjęcia"
            let folders: [String] = upload.folderId == nil ? [photosName] : placePath.map(\.name)
            return (["Materiały", brand.companyName] + folders).joined(separator: " → ")
        }
        return base?.base.map { "Materiały → \($0.companyName) → \($0.folderName)" }
    }
    private var placeKey: String { place.map { "\($0.companyId ?? "*")/\($0.folderId ?? "")" } ?? "" }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Text(single ? "Wybierz zdjęcie" : "Dodaj zdjęcia").font(.title3.weight(.semibold))
                Spacer()
                Picker("Źródło", selection: $source) {
                    ForEach(sources) { item in Label(item.label, systemImage: item.symbol).tag(item) }
                }
                .pickerStyle(.segmented).labelsHidden().frame(width: CGFloat(sources.count) * 130)
            }
            .padding(.horizontal, 20).padding(.vertical, 14)
            Divider()
            HStack(spacing: 0) {
                if source == .material { sidebar.frame(width: 240); Divider() }
                VStack(alignment: .leading, spacing: 10) {
                    toolbar
                    ZStack {
                        ScrollView {
                            VStack(spacing: 8) {
                                if source.needsOwner && owner == nil { ownerGrid } else { photoGrid }
                                if hasMore && !(source.needsOwner && owner == nil) {
                                    Button("Wczytaj więcej") { Task { await loadMore() } }.disabled(loading).padding(.vertical, 10)
                                }
                            }
                        }
                        if loading { ProgressView("Wczytuję…") }
                        else if let problem, photos.isEmpty && owners.isEmpty && readyEntries.isEmpty && folderTiles.isEmpty {
                            Text(problem).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
                        } else if folderEmpty {
                            Text(uploadPlace == nil ? "W tym folderze nie ma zdjęć (JPEG, PNG, WebP)." : "W tym folderze nie ma zdjęć (JPEG, PNG, WebP) — wgraj je z dysku albo przeciągnij tutaj z Findera.")
                                .font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .padding(16)
            }
            Divider()
            HStack(spacing: 10) {
                Text(footerText).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                Spacer()
                if !selected.isEmpty && !single { Button("Wyczyść zaznaczenie") { selected = [] }.buttonStyle(.link) }
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
                Button(single ? "Wybierz" : "Dodaj (\(selected.count))") { confirm() }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(selected.isEmpty)
            }
            .padding(.horizontal, 20).padding(.vertical, 12)
        }
        .frame(width: 1180, height: 780)
        .overlay {
            if dropping {
                RoundedRectangle(cornerRadius: 12).fill(Color.black.opacity(0.45))
                    .overlay(Text(canUpload ? (uploadLabel.map { "Upuść, aby wgrać do: \($0)" } ?? "Upuść, aby dodać zdjęcia")
                                  : "Wgrywanie wymaga uprawnienia „Materiały — zarządzanie”")
                        .font(.headline).foregroundStyle(.white).padding(16).background(RoundedRectangle(cornerRadius: 10).fill(theme.accent.opacity(0.85))))
                    .allowsHitTesting(false)
            }
        }
        .onDrop(of: PortfolioDrop.types, isTargeted: $dropping) { providers in
            guard PortfolioDrop.external(providers) else { return false }
            Task {
                let urls = await PortfolioDrop.files(providers)
                await upload(urls)
                PortfolioDrop.cleanup(urls)
            }
            return true
        }
        .onChange(of: source) { _, _ in
            query = ""
            owner = nil
            photos = []
            problem = nil
            hasMore = false
        }
        .task { await loadBase() }
        .task(id: "owners|\(source.rawValue)|\(query)|\(owner?.id ?? "")") { await loadOwners() }
        .task(id: "photos|\(source.rawValue)|\(owner?.id ?? "")|\(album ?? "")|\(placeKey)|\(source.needsOwner ? "" : query)") { await loadPhotos() }
    }

    /// Zdjęcia wgrane teraz: we „Wszystkich zdjęciach” i w folderze, do którego trafiły.
    private var readyEntries: [ShowcasePickEntry] {
        guard source == .material, album == nil, query.isEmpty else { return [] }
        return selected.filter { entry in
            guard entry.ready != nil else { return false }
            guard let place else { return true }
            guard place.companyId != nil, let folder = place.folderId else { return false }
            return entry.file?.folderId?.lowercased() == folder
        }
    }

    /// Zdjęcia bez tych, które już są kafelkami „Wgrane teraz”.
    private var shownPhotos: [ShowcasePickPhoto] {
        let ready = Set(readyEntries.compactMap { $0.file?.id })
        return ready.isEmpty ? photos : photos.filter { !ready.contains($0.id) }
    }

    /// Kafelki: marki (widok „Materiały”) albo podfoldery oglądanego folderu; przy wyszukiwaniu — same zdjęcia.
    private var folderTiles: [ShowcaseFolderTile] {
        guard source == .material, let place, query.isEmpty else { return [] }
        guard let company = place.companyId else {
            return tree.map { brand in
                ShowcaseFolderTile(id: "company:" + brand.companyId, name: brand.companyName, count: brand.total, cover: brand.coverUrl,
                                   symbol: "building.2", target: ShowcasePhotoPlace(companyId: brand.companyId, folderId: nil))
            }
        }
        return (placeBrand?.folders ?? []).filter { $0.parentId == place.folderId }.map { folder in
            ShowcaseFolderTile(id: folder.id, name: folder.name, count: folder.total, cover: folder.coverUrl, symbol: Self.folderSymbol(folder.systemKey),
                               target: ShowcasePhotoPlace(companyId: company, folderId: folder.id))
        }
    }

    private var folderEmpty: Bool {
        source == .material && place?.companyId != nil && query.isEmpty && !loading && problem == nil
            && shownPhotos.isEmpty && readyEntries.isEmpty && folderTiles.isEmpty
    }

    /// Ikona folderu jak w Materiałach (`MaterialsText.folderSymbol`).
    private static func folderSymbol(_ key: String?) -> String {
        switch key {
        case "brand": return "seal"
        case "photos": return "photo.on.rectangle"
        case "video": return "film.stack"
        case "presentations": return "rectangle.stack"
        case "documents": return "doc.on.doc"
        case "social": return "square.and.arrow.up.on.square"
        default: return "folder"
        }
    }

    private static func brandKey(_ companyID: String) -> String { "company:" + companyID }

    private static func photoCount(_ count: Int) -> String { count > 0 ? "\(count) zdj." : "brak zdjęć" }

    /// Folder i jego przodkowie od głównego folderu marki.
    private static func path(_ brand: ShowcasePhotoBrand?, _ folderID: String?) -> [ShowcasePhotoFolder] {
        guard let brand, let folderID else { return [] }
        let byID = Dictionary(brand.folders.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var result: [ShowcasePhotoFolder] = []
        var current = byID[folderID]
        var depth = 0
        while let folder = current, depth < 40 {
            result.insert(folder, at: 0)
            current = folder.parentId.flatMap { byID[$0] }
            depth += 1
        }
        return result
    }

    /// Otwiera miejsce w Materiałach i rozwija drogę do niego w drzewie.
    private func openPlace(_ next: ShowcasePhotoPlace) {
        if place == next && album == nil {
            // To samo miejsce — bez czyszczenia siatki (zadanie wczytywania by nie ruszyło); wyszukiwanie wraca do folderu.
            query = ""
        } else {
            place = next
            album = nil
            query = ""
            photos = []
            hasMore = false
        }
        guard let company = next.companyId else { return }
        expanded.insert(Self.brandKey(company))
        let brand = tree.first { $0.companyId == company }
        for folder in Self.path(brand, next.folderId) { expanded.insert(folder.id) }
    }

    private func toggleExpanded(_ key: String) {
        if expanded.contains(key) { expanded.remove(key) } else { expanded.insert(key) }
    }

    private var footerText: String {
        switch source {
        case .material:
            if let label = uploadLabel { return "Zdjęcia z dysku trafiają do: \(label). Karta trzyma odnośnik, bez kopii." }
            return "Baza zdjęć — Materiały i albumy."
        case .social: return "Zdjęcie z biblioteki social media zapisze się w prezentacji."
        case .product, .site: return "Zdjęcia produktów i realizacji pokazujemy bez kopiowania."
        }
    }

    // MARK: Pasek boczny bazy: wszystkie zdjęcia, albumy (upuszczanie kafelków), nowy album, drzewo Materiałów

    private var sidebar: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 4) {
                sidebarRow(id: nil, title: "Wszystkie zdjęcia", detail: nil, thumb: nil)
                HStack {
                    Text("ALBUMY").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                    Spacer()
                    if base?.base != nil {
                        Button { newAlbum = newAlbum == nil ? "" : nil } label: { Image(systemName: "plus") }
                            .buttonStyle(.borderless).help("Nowy album (z zaznaczonych zdjęć)")
                    }
                }
                .padding(.top, 10).padding(.horizontal, 6)
                if let name = newAlbum {
                    VStack(alignment: .leading, spacing: 6) {
                        TextField("Nazwa albumu", text: Binding(get: { name }, set: { newAlbum = String($0.prefix(120)) }))
                            .textFieldStyle(.roundedBorder).onSubmit { Task { await createAlbum() } }
                        Button(materialIDs.isEmpty ? "Utwórz album" : "Utwórz z zaznaczonych (\(materialIDs.count))") { Task { await createAlbum() } }
                            .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                    .padding(.horizontal, 6)
                }
                ForEach(albums) { item in
                    sidebarRow(id: item.id, title: item.name,
                               detail: "\(item.count) zdj." + (albums.contains { $0.companyId != item.companyId } ? " · \(item.companyName)" : ""),
                               thumb: item.thumbnailUrl)
                        .background(RoundedRectangle(cornerRadius: 7).stroke(albumDrop == item.id ? theme.accent : Color.clear, lineWidth: 2))
                        .onDrop(of: ShowcaseDrag.types, isTargeted: Binding(get: { albumDrop == item.id }, set: { albumDrop = $0 ? item.id : (albumDrop == item.id ? nil : albumDrop) })) { providers in
                            ShowcaseDrag.read(providers) { text in
                                guard let id = ShowcaseDrag.value(text, ShowcasePickerDrag.prefix) else { return }
                                let many = selected.contains { $0.source == .material && $0.photo.id == id } ? materialIDs : [id]
                                Task {
                                    if await store.addToAlbum(item, fileIDs: many) != nil { await loadBase() }
                                }
                            }
                            return true
                        }
                }
                if base?.canView == true && albums.isEmpty {
                    Text("Brak albumów. Utwórz album („+”) i przeciągaj na niego zdjęcia — trafią tam jako odnośniki, bez kopii.")
                        .font(.caption).foregroundStyle(.secondary).padding(.horizontal, 6)
                }
                if !tree.isEmpty { materialsTree }
                if let base, !base.canView, let text = base.problem {
                    Text(text).font(.caption).foregroundStyle(.secondary).padding(.horizontal, 6)
                }
            }
            .padding(10)
        }
    }

    /// Drzewo Materiałów: marki i foldery (rozwijane), liczba zdjęć z podfolderami.
    private var materialsTree: some View {
        VStack(alignment: .leading, spacing: 2) {
            Button { openPlace(ShowcasePhotoPlace(companyId: nil, folderId: nil)) } label: {
                Label("MATERIAŁY", systemImage: "folder").font(.caption2.weight(.semibold))
                    .foregroundStyle(place != nil && place?.companyId == nil ? theme.accent : Color.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain).help("Materiały — marki i foldery")
            .padding(.top, 14).padding(.horizontal, 6).padding(.bottom, 2)
            ForEach(tree) { brand in
                treeRow(key: Self.brandKey(brand.companyId), name: brand.companyName, symbol: "building.2", level: 0, count: brand.total,
                        hasChildren: !brand.folders.isEmpty, target: ShowcasePhotoPlace(companyId: brand.companyId, folderId: nil))
                if expanded.contains(Self.brandKey(brand.companyId)) {
                    ForEach(treeItems(brand), id: \.folder.id) { item in
                        treeRow(key: item.folder.id, name: item.folder.name, symbol: Self.folderSymbol(item.folder.systemKey), level: item.level,
                                count: item.folder.total, hasChildren: item.hasChildren,
                                target: ShowcasePhotoPlace(companyId: brand.companyId, folderId: item.folder.id))
                    }
                }
            }
        }
    }

    /// Foldery marki widoczne w drzewie (rozwinięte gałęzie), w kolejności Materiałów.
    private func treeItems(_ brand: ShowcasePhotoBrand) -> [(folder: ShowcasePhotoFolder, level: Int, hasChildren: Bool)] {
        var result: [(folder: ShowcasePhotoFolder, level: Int, hasChildren: Bool)] = []
        func visit(_ parent: String?, _ level: Int) {
            for folder in brand.folders where folder.parentId == parent {
                let children = brand.folders.contains { $0.parentId == folder.id }
                result.append((folder: folder, level: level, hasChildren: children))
                if children && expanded.contains(folder.id) && level < 40 { visit(folder.id, level + 1) }
            }
        }
        visit(nil, 1)
        return result
    }

    private func treeRow(key: String, name: String, symbol: String, level: Int, count: Int, hasChildren: Bool, target: ShowcasePhotoPlace) -> some View {
        let active = album == nil && place == target
        let open = expanded.contains(key)
        return HStack(spacing: 6) {
            if hasChildren {
                Button { toggleExpanded(key) } label: {
                    Image(systemName: open ? "chevron.down" : "chevron.right").font(.caption2).frame(width: 12, height: 16).contentShape(Rectangle())
                }
                .buttonStyle(.plain).foregroundStyle(.secondary).help(open ? "Zwiń" : "Rozwiń")
            } else {
                Color.clear.frame(width: 12)
            }
            Image(systemName: symbol).foregroundStyle(theme.accent).frame(width: 18)
            Text(name).lineLimit(1)
            Spacer(minLength: 0)
            Text("\(count)").font(.caption2.monospacedDigit()).foregroundStyle(count > 0 ? Color.secondary : Color.secondary.opacity(0.5))
        }
        .padding(.leading, CGFloat(level) * 12).padding(.trailing, 6).padding(.vertical, 5)
        .background(RoundedRectangle(cornerRadius: 7).fill(active ? theme.accent.opacity(0.18) : Color.clear))
        .foregroundStyle(active ? theme.accent : Color.primary)
        .contentShape(Rectangle())
        .onTapGesture { openPlace(target) }
        .help(name)
    }

    private func sidebarRow(id: String?, title: String, detail: String?, thumb: String?) -> some View {
        let active = place == nil && album == id
        return Button { album = id; place = nil; query = "" } label: {
            HStack(spacing: 8) {
                if id == nil {
                    Image(systemName: "photo.stack").frame(width: 30, height: 30)
                } else {
                    Color.clear.frame(width: 30, height: 30)
                        .overlay { if let thumb { SocialImageView(url: thumb) } else { Image(systemName: "rectangle.stack").foregroundStyle(theme.accent.opacity(0.6)) } }
                        .clipShape(RoundedRectangle(cornerRadius: 5))
                }
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).lineLimit(1)
                    if let detail { Text(detail).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                }
                Spacer(minLength: 0)
            }
            .padding(6)
            .background(RoundedRectangle(cornerRadius: 7).fill(active ? theme.accent.opacity(0.18) : Color.clear))
            .foregroundStyle(active ? theme.accent : Color.primary)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: Pasek: powrót z produktu / realizacji, wyszukiwanie, wgrywanie

    private var toolbar: some View {
        VStack(alignment: .leading, spacing: 8) {
            toolbarRow
            if source == .material, place != nil { breadcrumb }
        }
    }

    /// Ścieżka w Materiałach: Materiały › marka › folder › … (z liczbą zdjęć oglądanego miejsca).
    private var breadcrumb: some View {
        let brand = placeBrand
        let folders = placePath
        return HStack(spacing: 4) {
            crumb("Materiały", symbol: "folder", current: brand == nil) { openPlace(ShowcasePhotoPlace(companyId: nil, folderId: nil)) }
            if let brand {
                Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.tertiary)
                crumb(brand.companyName, symbol: nil, current: folders.isEmpty) { openPlace(ShowcasePhotoPlace(companyId: brand.companyId, folderId: nil)) }
                ForEach(Array(folders.enumerated()), id: \.element.id) { index, folder in
                    Image(systemName: "chevron.right").font(.caption2).foregroundStyle(.tertiary)
                    crumb(folder.name, symbol: nil, current: index == folders.count - 1) {
                        openPlace(ShowcasePhotoPlace(companyId: brand.companyId, folderId: folder.id))
                    }
                }
                let count: Int = folders.last?.total ?? brand.total
                Text("· \(Self.photoCount(count))").font(.caption).foregroundStyle(.secondary).padding(.leading, 4)
            }
            Spacer(minLength: 0)
        }
        .font(.callout)
    }

    private func crumb(_ title: String, symbol: String?, current: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            if let symbol { Label(title, systemImage: symbol) } else { Text(title) }
        }
        .buttonStyle(.plain)
        .foregroundStyle(current ? Color.primary : theme.accent)
        .allowsHitTesting(!current)
        .lineLimit(1)
    }

    private var toolbarRow: some View {
        HStack(spacing: 8) {
            if let owner {
                Button { self.owner = nil; photos = [] } label: { Label(source == .product ? "Produkty" : "Realizacje", systemImage: "chevron.left") }
                Text(owner.title).font(.headline).foregroundStyle(theme.accent).lineLimit(1)
            } else {
                TextField(placeholder, text: $query).textFieldStyle(.roundedBorder).frame(maxWidth: 420)
            }
            Spacer()
            if source == .material {
                Button { chooseFiles() } label: { Label("Wgraj z dysku", systemImage: "square.and.arrow.up") }
                    .disabled(!canUpload)
                    .help(uploadLabel.map { "Zdjęcia trafią do: \($0)" } ?? (target.canCopy ? "Bez uprawnień do Materiałów zdjęcie zostanie tylko w prezentacji" : "Potrzebne uprawnienie „Materiały — zarządzanie”"))
            }
        }
    }

    private var placeholder: String {
        switch source {
        case .product: return "Szukaj produktu w katalogu"
        case .site: return "Szukaj realizacji"
        case .material:
            if let folder = placePath.last { return "Szukaj w folderze „\(folder.name)” i podfolderach" }
            if let brand = placeBrand { return "Szukaj w Materiałach marki \(brand.companyName)" }
            return album.flatMap { id in albums.first { $0.id == id }.map { "Szukaj w albumie „\($0.name)”" } } ?? "Szukaj w bazie zdjęć po nazwie pliku"
        case .social: return "Szukaj po nazwie"
        }
    }

    // MARK: Listy

    private var ownerGrid: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), spacing: 12)], spacing: 12) {
            ForEach(owners) { item in
                Button { owner = ShowcaseListPick(id: item.id, title: item.title, thumb: item.thumb) } label: {
                    VStack(alignment: .leading, spacing: 0) {
                        Color.clear.aspectRatio(4 / 3, contentMode: .fit)
                            .overlay {
                                if let thumb = item.thumb { SocialImageView(url: thumb) } else {
                                    Rectangle().fill(Color.primary.opacity(0.06))
                                        .overlay(Image(systemName: source == .product ? "shippingbox" : "rosette").font(.title2).foregroundStyle(theme.accent.opacity(0.5)))
                                }
                            }
                            .clipped()
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.title).lineLimit(1)
                            Text(item.inCard ? "W tej karcie" : item.detail).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                        .padding(8)
                    }
                    .background(RoundedRectangle(cornerRadius: 10).fill(theme.card))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.bottom, 8)
    }

    private var photoGrid: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8)], spacing: 8) {
            ForEach(folderTiles) { item in folderTile(item) }
            ForEach(readyEntries, id: \.key) { entry in readyTile(entry) }
            ForEach(shownPhotos) { photo in tile(photo) }
        }
        .padding(.bottom, 8)
    }

    private func folderTile(_ item: ShowcaseFolderTile) -> some View {
        Button { openPlace(item.target) } label: {
            Color.clear.aspectRatio(4 / 3, contentMode: .fit)
                .overlay {
                    if let cover = item.cover {
                        SocialImageView(url: cover).opacity(0.5)
                    } else {
                        Rectangle().fill(Color.primary.opacity(0.06))
                            .overlay(Image(systemName: item.symbol).font(.largeTitle).foregroundStyle(theme.accent.opacity(0.4)))
                    }
                }
                .overlay(alignment: .bottom) {
                    HStack(spacing: 6) {
                        Image(systemName: item.symbol).foregroundStyle(theme.accent)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(item.name).font(.callout.weight(.medium)).foregroundStyle(.white).lineLimit(1)
                            Text(Self.photoCount(item.count)).font(.caption2).foregroundStyle(Color.white.opacity(0.7))
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 8).padding(.top, 18).padding(.bottom, 7)
                    .background(LinearGradient(colors: [Color.black.opacity(0.85), Color.black.opacity(0)], startPoint: .bottom, endPoint: .top))
                }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(item.name)
    }

    private func key(_ photo: ShowcasePickPhoto) -> String { "\(source.rawValue):\(photo.media?.key ?? photo.id)" }

    private func tile(_ photo: ShowcasePickPhoto) -> some View {
        let entryKey = key(photo)
        let active = selected.contains { $0.key == entryKey }
        return Button { toggle(photo) } label: {
            Color.clear.aspectRatio(4 / 3, contentMode: .fit)
                .overlay { SocialImageView(url: photo.thumbnailUrl) }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(active ? theme.accent : Color.clear, lineWidth: 3))
                .overlay(alignment: .topTrailing) {
                    if active { Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(theme.accent).padding(4) }
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(photo.name)
        .onDrag {
            NSItemProvider(object: "\(ShowcasePickerDrag.prefix)\(photo.id)" as NSString)
        }
    }

    private func readyTile(_ entry: ShowcasePickEntry) -> some View {
        Button { selected.removeAll { $0.key == entry.key } } label: {
            Color.clear.aspectRatio(4 / 3, contentMode: .fit)
                .overlay { SocialImageView(url: entry.photo.thumbnailUrl) }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(theme.accent, lineWidth: 3))
                .overlay(alignment: .topLeading) {
                    Text("Wgrane teraz").font(.caption2).padding(.horizontal, 5).padding(.vertical, 2)
                        .background(Capsule().fill(Color.black.opacity(0.65))).foregroundStyle(.white).padding(5)
                }
                .overlay(alignment: .topTrailing) { Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(theme.accent).padding(4) }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help("\(entry.photo.name) — wgrane teraz (kliknij, aby odznaczyć)")
    }

    private func toggle(_ photo: ShowcasePickPhoto) {
        let entryKey = key(photo)
        if selected.contains(where: { $0.key == entryKey }) { selected.removeAll { $0.key == entryKey }; return }
        let entry = ShowcasePickEntry(key: entryKey, source: source, photo: photo, ready: nil, file: nil)
        if single { selected = [entry] } else { selected.append(entry) }
    }

    private var materialIDs: [String] {
        var seen = Set<String>()
        return selected.filter { $0.source == .material && $0.ready == nil }.map(\.photo.id).filter { seen.insert($0).inserted }
    }

    // MARK: Dane

    private func loadBase() async {
        do { base = try await store.photoBase() } catch {
            base = ShowcasePhotoBaseReply(base: nil, albums: [], canView: false, problem: store.failureText(error, "Nie udało się wczytać bazy zdjęć."))
        }
        // Drzewo Materiałów: na start rozwinięta pierwsza marka (domyślna).
        if !expandedReady, let first = tree.first {
            expandedReady = true
            expanded.insert(Self.brandKey(first.companyId))
        }
    }

    private func loadOwners() async {
        guard source.needsOwner, owner == nil else { owners = []; return }
        if !query.isEmpty { try? await Task.sleep(for: .milliseconds(250)) }
        if Task.isCancelled { return }
        loading = true
        defer { loading = false }
        do {
            if source == .product {
                let inCard = Set(products.map(\.0))
                let list = try await store.products(query: query).map { option -> ShowcaseOwnerTile in
                    ShowcaseOwnerTile(id: option.id, title: option.name, detail: option.category, thumb: option.thumbnailUrl, inCard: inCard.contains(option.id))
                }
                if Task.isCancelled { return }
                owners = list.filter(\.inCard) + list.filter { !$0.inCard }
            } else {
                let list = try await store.realizations(query: query).map { option -> ShowcaseOwnerTile in
                    let parts: [String] = [option.location, String((option.date ?? "").prefix(4)), "\(option.photos) zdj."].filter { !$0.isEmpty }
                    return ShowcaseOwnerTile(id: option.id, title: option.title, detail: parts.joined(separator: " · "), thumb: option.thumbnailUrl, inCard: false)
                }
                if Task.isCancelled { return }
                owners = list
            }
            problem = owners.isEmpty ? "Brak wyników." : nil
        } catch {
            if !Task.isCancelled { owners = []; problem = store.failureText(error, "Nie udało się pobrać listy.") }
        }
    }

    private func loadPhotos() async {
        if source.needsOwner && owner == nil { photos = []; hasMore = false; return }
        // „Materiały” bez wyszukiwania — tylko kafelki marek.
        if source == .material, let place, place.companyId == nil, query.isEmpty { photos = []; hasMore = false; problem = nil; return }
        if !source.needsOwner && !query.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
        if Task.isCancelled { return }
        loading = true
        defer { loading = false }
        do {
            let material = source == .material
            let reply = try await store.photos(source: source, owner: owner?.id, query: query, album: material && place == nil ? album : nil,
                                               folder: material ? place?.folderId : nil, company: material ? place?.companyId : nil)
            if Task.isCancelled { return }
            photos = reply.photos
            hasMore = reply.hasMore == true
            let empty = material && album == nil && place == nil && query.isEmpty
                ? "Baza zdjęć jest pusta — wgraj zdjęcia z dysku albo przeciągnij je tutaj z Findera." : "Brak zdjęć (JPEG, PNG, WebP)."
            // Folder bez zdjęć — komunikat pod kafelkami (zależy od podfolderów).
            let folderView = material && place?.companyId != nil && query.isEmpty
            problem = reply.problem ?? (reply.photos.isEmpty && !folderView ? empty : nil)
        } catch {
            if Task.isCancelled { return }
            photos = []
            problem = store.failureText(error, "Nie udało się pobrać zdjęć.")
        }
    }

    private func loadMore() async {
        loading = true
        defer { loading = false }
        do {
            let material = source == .material
            let reply = try await store.photos(source: source, owner: owner?.id, query: query, album: material && place == nil ? album : nil,
                                               folder: material ? place?.folderId : nil, company: material ? place?.companyId : nil, offset: photos.count)
            let known = Set(photos.map(\.id))
            photos += reply.photos.filter { !known.contains($0.id) }
            hasMore = reply.hasMore == true
        } catch {
            store.workspace?.error = store.failureText(error, "Nie udało się pobrać zdjęć.")
        }
    }

    private func chooseFiles() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = !single
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.jpeg, .png, .webP, .heic, .heif, .tiff]
        panel.prompt = "Wgraj do bazy zdjęć"
        guard panel.runModal() == .OK else { return }
        let urls = panel.urls
        Task { await upload(urls) }
    }

    /// Z dysku → baza zdjęć; jedno zdjęcie (zdjęcie główne, okładka) — od razu wybrane, kilka — zaznaczone do „Dodaj”.
    private func upload(_ urls: [URL]) async {
        guard !urls.isEmpty else { return }
        guard canUpload else { store.workspace?.notice = "Do wgrywania potrzebne jest uprawnienie „Materiały — zarządzanie”."; return }
        let files = single ? Array(urls.prefix(1)) : Array(urls.prefix(40))
        let destination = uploadPlace
        let uploaded = await store.uploadReplies(files, target: target, place: destination, next: single ? "" : "zaznaczone — kliknij „Dodaj”")
        guard !uploaded.isEmpty else { return }
        if single {
            dismiss()
            onPick(uploaded.map(\.reply))
            return
        }
        let entries = uploaded.map { item -> ShowcasePickEntry in
            let reply = item.reply
            let pair = reply.urls[reply.photo.key]
            let photo = ShowcasePickPhoto(id: "upload:\(reply.photo.key)", name: reply.photo.caption.isEmpty ? "Zdjęcie" : reply.photo.caption,
                                          thumbnailUrl: pair?.thumb, url: pair?.url, width: reply.photo.width.map(Double.init),
                                          height: reply.photo.height.map(Double.init), media: reply.photo)
            return ShowcasePickEntry(key: "upload:\(reply.photo.key)", source: .material, photo: photo, ready: reply, file: item.file)
        }
        selected = selected.filter { item in !entries.contains { $0.key == item.key } } + entries
        // Z głównego folderu marki zdjęcia trafiają do „Zdjęcia” — przejście tam, żeby było je widać.
        let folders = Set(uploaded.compactMap { $0.file?.folderId?.lowercased() })
        await loadBase()
        if let destination, let company = destination.companyId, destination.folderId == nil, folders.count == 1, let folder = folders.first {
            openPlace(ShowcasePhotoPlace(companyId: company, folderId: folder))
        }
    }

    private func createAlbum() async {
        guard let name = newAlbum?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty, let company = base?.base?.companyId else { return }
        if let id = await store.createAlbum(companyID: company, name: name, fileIDs: materialIDs) {
            newAlbum = nil
            await loadBase()
            place = nil
            album = id
        }
    }

    private func confirm() {
        let chosen = selected
        let destination = target
        let handler = onPick
        let pickerStore = store
        dismiss()
        Task {
            var replies: [ShowcasePhotoReply] = []
            var index = 0
            // Kolejność zaznaczenia; kolejne zdjęcia z tego samego źródła — jednym wywołaniem.
            while index < chosen.count {
                if let ready = chosen[index].ready { replies.append(ready); index += 1; continue }
                let kind = chosen[index].source
                var run: [ShowcasePickPhoto] = []
                while index < chosen.count, chosen[index].ready == nil, chosen[index].source == kind { run.append(chosen[index].photo); index += 1 }
                replies += await pickerStore.pick(run, source: kind, target: destination)
            }
            if !replies.isEmpty { handler(replies) }
        }
    }
}

/// Wybór produktów z katalogu albo realizacji ze strony.
@MainActor struct ShowcaseListPickerSheet: View {
    @ObservedObject var store: ShowcaseStore
    let realizations: Bool
    let exclude: [String]
    let single: Bool
    let title: String
    let confirm: String?
    /// Pominięte na liście (np. produkty z kartą w tym dziale) — pod listą „hiddenNote: nazwy”.
    var hide: [String] = []
    var hiddenNote = ""
    /// Dopisek przy pozycji (np. „karta w: Wesela”).
    var notes: [String: String] = [:]
    let onPick: ([ShowcaseListPick]) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var query = ""
    @State private var options: [ShowcaseListPick] = []
    @State private var subtitles: [String: String] = [:]
    @State private var problem: String?
    @State private var selected: [ShowcaseListPick] = []

    var body: some View {
        let visible = options.filter { !hide.contains($0.id) }
        let hidden = options.filter { hide.contains($0.id) }
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title).font(.title3.weight(.semibold))
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            TextField(realizations ? "Szukaj realizacji" : "Szukaj produktu w katalogu", text: $query).textFieldStyle(.roundedBorder)
            List(visible, id: \.id) { option in row(option) }
                .overlay { if visible.isEmpty { Text(problem ?? "Brak wyników.").font(.callout).foregroundStyle(.secondary) } }
            HStack {
                if !hidden.isEmpty && !hiddenNote.isEmpty {
                    Text("\(hiddenNote): \(hidden.map(\.title).joined(separator: ", "))")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
                Spacer()
                Button(confirm ?? (single ? "Wybierz" : "Dodaj (\(selected.count))")) {
                    let picked = selected
                    dismiss()
                    onPick(picked)
                }
                .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(selected.isEmpty)
            }
        }
        .padding(20)
        .frame(width: 620, height: 580)
        .task(id: query) { await reload() }
    }

    private func row(_ option: ShowcaseListPick) -> some View {
        let added = exclude.contains(option.id)
        let active = selected.contains { $0.id == option.id }
        return Button {
            guard !added else { return }
            if single { selected = active ? [] : [option] }
            else if active { selected.removeAll { $0.id == option.id } }
            else { selected.append(option) }
        } label: {
            HStack(spacing: 10) {
                Color.clear.frame(width: 64, height: 44)
                    .overlay {
                        if let thumb = option.thumb { SocialImageView(url: thumb) } else {
                            Rectangle().fill(Color.primary.opacity(0.06))
                                .overlay(Image(systemName: realizations ? "rosette" : "shippingbox").foregroundStyle(theme.accent.opacity(0.5)))
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 5))
                VStack(alignment: .leading, spacing: 2) {
                    Text(option.title).lineLimit(1)
                    Text(added ? "Już w karcie" : [subtitles[option.id], notes[option.id]].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer()
                if active { Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.accent) }
            }
            .opacity(added ? 0.45 : 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func reload() async {
        if !query.isEmpty { try? await Task.sleep(for: .milliseconds(250)) }
        if Task.isCancelled { return }
        do {
            if realizations {
                let list = try await store.realizations(query: query)
                options = list.map { ShowcaseListPick(id: $0.id, title: $0.title, thumb: $0.thumbnailUrl) }
                subtitles = Dictionary(uniqueKeysWithValues: list.map { (option: ShowcaseRealizationOption) -> (String, String) in
                    let parts: [String] = [option.location, String((option.date ?? "").prefix(10)), "\(option.photos) zdj."].filter { !$0.isEmpty }
                    return (option.id, parts.joined(separator: " · "))
                })
            } else {
                let list = try await store.products(query: query)
                options = list.map { ShowcaseListPick(id: $0.id, title: $0.name, thumb: $0.thumbnailUrl) }
                subtitles = Dictionary(uniqueKeysWithValues: list.map { (option: ShowcaseProductOption) -> (String, String) in
                    let price: String = option.priceNet.map { ShowcaseShared.price($0) + (option.unit.isEmpty ? "" : " / \(option.unit)") } ?? ""
                    return (option.id, [option.category, price].filter { !$0.isEmpty }.joined(separator: " · "))
                })
            }
            problem = nil
        } catch {
            if Task.isCancelled { return }
            options = []
            problem = store.failureText(error, "Nie udało się pobrać listy.")
        }
    }
}

/// Dział prezentacji: nazwa, opis na kafelku, ikona, okładka, widoczność; usunięcie razem z kartami.
@MainActor struct ShowcaseSectionSheet: View {
    @ObservedObject var store: ShowcaseStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State var draft: ShowcaseSectionDraft
    @State private var coverPicker = false
    @State private var confirmDelete = false
    @State private var dropping = false
    /// Okładka z dysku dla nowego działu — wgrywa się zaraz po utworzeniu działu.
    @State private var pendingCover: URL?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(draft.sectionID == nil ? "Nowy dział" : "Dział prezentacji").font(.title3.weight(.semibold))
                Spacer()
                Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            TextField("Nazwa (np. Ekrany LED)", text: Binding(get: { draft.title }, set: { draft.title = String($0.prefix(ShowcaseLimits.sectionTitle)) }))
                .textFieldStyle(.roundedBorder)
            TextField("Opis na kafelku (opcjonalnie)", text: Binding(get: { draft.subtitle }, set: { draft.subtitle = String($0.prefix(ShowcaseLimits.sectionSubtitle)) }))
                .textFieldStyle(.roundedBorder)
            if let companies = store.home?.companies {
                Picker("Marka działu", selection: Binding(get: { draft.companyId ?? "" }, set: { draft.companyId = $0.isEmpty ? nil : $0 })) {
                    Text("Bez marki — ceny z katalogu").tag("")
                    ForEach(companies) { company in Text(company.name).tag(company.id) }
                }
                Text("Oferta ze spotkania z kart tego działu dostaje tę markę i ceny z jej cennika sezonu dla terminu z rozmowy (np. Wesela → Event Rulers).")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Text("Ikona").font(.caption).foregroundStyle(.secondary)
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(44), spacing: 6), count: 9), spacing: 6) {
                ForEach(ShowcaseIconInfo.all) { icon in
                    Button { draft.icon = icon.key } label: {
                        Image(systemName: icon.symbol).font(.title3)
                            .frame(width: 44, height: 38)
                            .background(RoundedRectangle(cornerRadius: 7).fill(draft.icon == icon.key ? theme.accent.opacity(0.2) : Color.primary.opacity(0.04)))
                            .overlay(RoundedRectangle(cornerRadius: 7).stroke(draft.icon == icon.key ? theme.accent : Color.clear))
                            .foregroundStyle(draft.icon == icon.key ? theme.accent : Color.primary)
                    }
                    .buttonStyle(.plain).help(icon.label)
                }
            }
            Text("Okładka (zdjęcie na kafelku działu)").font(.caption).foregroundStyle(.secondary)
            coverRow
            Toggle(draft.isActive ? "Widoczny na spotkaniach" : "Ukryty (przygotowanie)", isOn: $draft.isActive).toggleStyle(.switch)
            Spacer(minLength: 0)
            HStack {
                if draft.sectionID != nil {
                    Button(role: .destructive) { confirmDelete = true } label: { Label("Usuń dział", systemImage: "trash") }
                }
                Spacer()
                Button(draft.sectionID == nil ? "Utwórz dział" : "Zapisz") {
                    let value = draft
                    let pending = draft.sectionID == nil ? pendingCover : nil
                    Task {
                        await store.saveSection(value, pendingCover: pending)
                        if let pending { PortfolioDrop.cleanup([pending]) }
                    }
                }
                .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                .disabled(draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 560, height: 600)
        .sheet(isPresented: $coverPicker) {
            ShowcasePhotoPickerSheet(store: store, target: draft.sectionID.map { ShowcaseUploadTarget.section($0) } ?? .none, products: [], single: true) { replies in
                if let first = replies.first {
                    draft.cover = first.photo
                    if let pendingCover { PortfolioDrop.cleanup([pendingCover]) }
                    pendingCover = nil
                }
            }
            .environment(\.crmTheme, theme)
        }
        .confirmationDialog("Usunąć dział?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Usuń dział", role: .destructive) { if let id = draft.sectionID { Task { await store.deleteSection(id) } } }
            Button("Wróć", role: .cancel) {}
        } message: {
            let count = draft.sectionID.map { store.items(in: $0).count } ?? 0
            let message: String = count > 0
                ? "Razem z działem zostaną usunięte karty (\(count)) i ich zdjęcia wgrane do prezentacji. Tej operacji nie można cofnąć."
                : "Dział jest pusty. Tej operacji nie można cofnąć."
            Text(message)
        }
    }

    private var coverRow: some View {
        HStack(spacing: 12) {
            Color.clear.frame(width: 180, height: 110)
                .overlay {
                    if let pendingCover, let image = NSImage(contentsOf: pendingCover) {
                        Image(nsImage: image).resizable().aspectRatio(contentMode: .fill)
                    } else if let cover = draft.cover { SocialImageView(url: store.url(cover.key)?.thumb) } else {
                        RoundedRectangle(cornerRadius: 8).strokeBorder(theme.accent.opacity(dropping ? 0.9 : 0.35), style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
                            .overlay(Text("Przeciągnij zdjęcie").font(.caption).foregroundStyle(.secondary))
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(dropping ? theme.accent : Color.clear, lineWidth: 2))
                .overlay(alignment: .topTrailing) {
                    if draft.cover != nil || pendingCover != nil {
                        Button {
                            draft.cover = nil
                            if let pendingCover { PortfolioDrop.cleanup([pendingCover]) }
                            pendingCover = nil
                        } label: {
                            Image(systemName: "xmark").font(.caption.weight(.semibold)).foregroundStyle(.white)
                                .frame(width: 22, height: 22).background(Circle().fill(Color.black.opacity(0.6)))
                        }
                        .buttonStyle(.plain).padding(4)
                    }
                }
                .onDrop(of: PortfolioDrop.types, isTargeted: $dropping) { providers in
                    guard PortfolioDrop.external(providers) else { return false }
                    Task {
                        let urls = await PortfolioDrop.files(providers)
                        await setCover(urls)
                    }
                    return true
                }
            VStack(alignment: .leading, spacing: 6) {
                Button { chooseFile() } label: { Label("Z dysku", systemImage: "square.and.arrow.up") }
                Button { coverPicker = true } label: { Label("Z bazy zdjęć…", systemImage: "photo.stack") }
                if pendingCover != nil {
                    Text("Okładka zapisze się w bazie zdjęć po utworzeniu działu.").font(.caption2).foregroundStyle(.secondary).frame(maxWidth: 200, alignment: .leading)
                }
            }
        }
    }

    private func chooseFile() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.jpeg, .png, .webP, .heic, .heif, .tiff]
        panel.prompt = "Ustaw okładkę"
        guard panel.runModal() == .OK else { return }
        let urls = panel.urls
        Task { await setCover(urls) }
    }

    /// Istniejący dział — od razu do bazy zdjęć i na okładkę (zapis działu — „Zapisz”); nowy — po utworzeniu działu.
    private func setCover(_ urls: [URL]) async {
        guard let first = urls.first else { return }
        guard let sectionID = draft.sectionID else {
            if let pendingCover, pendingCover != first { PortfolioDrop.cleanup([pendingCover]) }
            pendingCover = first
            draft.cover = nil
            PortfolioDrop.cleanup(Array(urls.dropFirst()))
            return
        }
        let replies = await store.upload([first], target: .section(sectionID), next: "zapisz dział")
        PortfolioDrop.cleanup(urls)
        if let reply = replies.first { draft.cover = reply.photo }
    }
}

/// Nowa karta w wybranym dziale: z produktu z katalogu (zalecane) albo pusta z tytułem.
@MainActor struct ShowcaseCreateSheet: View {
    @ObservedObject var store: ShowcaseStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var title = ""
    @State private var productPicker = false

    var body: some View {
        let section = store.selectedSection
        return VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Nowa karta — \(section?.title ?? "")").font(.title3.weight(.semibold))
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            Button { productPicker = true } label: {
                HStack(spacing: 12) {
                    Image(systemName: "shippingbox").font(.title2).foregroundStyle(theme.accent)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Z produktu z katalogu (zalecane)").font(.headline)
                        Text("Zdjęcia, wstęp, korzyści, warianty z cenami, pakiety i przygotowanie — z Oferty → Produkty.").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                }
                .padding(12)
                .background(RoundedRectangle(cornerRadius: 10).fill(theme.card))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Divider()
            Text("Albo pusta karta").font(.headline)
            HStack {
                TextField("Tytuł karty", text: Binding(get: { title }, set: { title = String($0.prefix(ShowcaseLimits.title)) }))
                    .textFieldStyle(.roundedBorder).onSubmit { create(nil) }
                Button("Utwórz") { create(nil) }.buttonStyle(.borderedProminent)
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            Spacer(minLength: 0)
        }
        .padding(20)
        .frame(width: 560, height: 300)
        .sheet(isPresented: $productPicker) {
            // Bez dubli w dziale: produkty z kartą w tym dziale są pominięte (nazwy pod listą), z kartą w innym dziale — dopisek.
            let cards = store.productCards(in: section?.id)
            ShowcaseListPickerSheet(store: store, realizations: false, exclude: [], single: true, title: "Karta z produktu", confirm: "Utwórz kartę",
                                    hide: cards.inSection, hiddenNote: "Mają już kartę w dziale „\(section?.title ?? "")”", notes: cards.notes) { picked in
                if let first = picked.first { create(first.id) }
            }
            .environment(\.crmTheme, theme)
        }
    }

    private func create(_ productID: String?) {
        guard let sectionID = store.selectedSection?.id else { return }
        let value = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if productID == nil && value.isEmpty { return }
        Task { await store.createItem(sectionID: sectionID, title: productID == nil ? value : nil, productID: productID) }
    }
}
