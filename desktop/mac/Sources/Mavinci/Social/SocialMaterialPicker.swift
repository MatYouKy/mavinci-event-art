import SwiftUI

// MARK: Social media → „Z Materiałów” (u501) — 1:1 z CRM (`SocialMaterialPicker.tsx`): zdjęcia z Materiałów do biblioteki marki,
// jak „Baza zdjęć” w Prezentacjach — wszystkie zdjęcia (najnowsze), albumy i drzewo Materiałów (marki i foldery z liczbą zdjęć),
// wyszukiwanie po nazwie pliku. Zaznaczone zdjęcia serwer kopiuje do biblioteki (kadry, zgoda klienta z eventu pliku, odnośnik
// do pliku w Materiałach); zdjęcie, które już jest w bibliotece (z tego pliku albo ta sama treść), ma znacznik „W bibliotece”
// i nie kopiuje się drugi raz. `single` — wybór jednego zdjęcia do posta (kreator).

struct SocialMaterialsReply: Codable {
    var tree: [ShowcasePhotoBrand]
    var albums: [ShowcaseAlbumOption]
    var canView: Bool
    var problem: String?
}

struct SocialMaterialPhoto: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var thumbnailUrl: String?
    var width: Double?
    var height: Double?
    /// Zdjęcie jest już w bibliotece marki (zaimportowane z tego pliku albo ta sama treść).
    var assetId: String?
}

struct SocialMaterialPhotosReply: Codable {
    var photos: [SocialMaterialPhoto]
    var hasMore: Bool?
    var problem: String?
}

/// Kafelek marki albo podfolderu w oglądanym miejscu Materiałów.
private struct SocialMaterialFolderTile: Identifiable {
    let id: String
    let name: String
    let count: Int
    let cover: String?
    let symbol: String
    let target: ShowcasePhotoPlace
}

@MainActor struct SocialMaterialPickerSheet: View {
    @ObservedObject var store: SocialStore
    let single: Bool
    /// Zdjęcia w bibliotece (dodane teraz albo już wcześniej) w kolejności zaznaczenia.
    let onDone: ([SocialAsset]) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var base: SocialMaterialsReply?
    @State private var album: String?
    @State private var place: ShowcasePhotoPlace?
    @State private var expanded = Set<String>()
    @State private var expandedReady = false
    @State private var query = ""
    @State private var photos: [SocialMaterialPhoto] = []
    @State private var hasMore = false
    @State private var problem: String?
    @State private var loading = false
    @State private var selected: [SocialMaterialPhoto] = []
    @State private var importing = false

    private var albums: [ShowcaseAlbumOption] { base?.albums ?? [] }
    private var tree: [ShowcasePhotoBrand] { base?.tree ?? [] }
    private var placeBrand: ShowcasePhotoBrand? { place?.companyId.flatMap { id in tree.first { $0.companyId == id } } }
    private var placePath: [ShowcasePhotoFolder] { Self.path(placeBrand, place?.folderId) }
    private var placeKey: String { place.map { "\($0.companyId ?? "*")/\($0.folderId ?? "")" } ?? "" }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(single ? "Zdjęcie z Materiałów" : "Zdjęcia z Materiałów").font(.title3.weight(.semibold))
                Spacer()
            }
            .padding(.horizontal, 20).padding(.vertical, 14)
            Divider()
            if let base, !base.canView {
                // Brak dostępu albo błąd — okno na wysokość komunikatu.
                Text(base.problem ?? "Brak dostępu do Materiałów.").foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(20)
                Divider()
                HStack { Spacer(); Button("Zamknij") { dismiss() }.keyboardShortcut(.cancelAction) }
                    .padding(.horizontal, 20).padding(.vertical, 12)
            } else {
                HStack(spacing: 0) {
                    sidebar.frame(width: 240)
                    Divider()
                    VStack(alignment: .leading, spacing: 10) {
                        TextField(placeholder, text: $query).textFieldStyle(.roundedBorder).frame(maxWidth: 420)
                        if place != nil { breadcrumb }
                        ZStack {
                            ScrollView {
                                VStack(spacing: 8) {
                                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8)], spacing: 8) {
                                        ForEach(folderTiles) { item in folderTile(item) }
                                        ForEach(photos) { photo in tile(photo) }
                                    }
                                    .padding(.bottom, 8)
                                    if hasMore {
                                        Button("Wczytaj więcej") { Task { await loadMore() } }.disabled(loading).padding(.vertical, 10)
                                    }
                                }
                            }
                            if loading || base == nil {
                                ProgressView("Wczytuję…")
                            } else if let problem, photos.isEmpty && folderTiles.isEmpty {
                                Text(problem).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).padding()
                            } else if folderEmpty {
                                Text("W tym folderze nie ma zdjęć (JPEG, PNG, WebP).").font(.callout).foregroundStyle(.secondary).padding()
                            }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                    .padding(16)
                }
                Divider()
                HStack(spacing: 10) {
                    Text("Zdjęcie trafi do biblioteki z odnośnikiem do pliku w Materiałach; zgoda klienta — z eventu pliku.")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(2)
                    Spacer()
                    if !selected.isEmpty && !single { Button("Wyczyść zaznaczenie") { selected = [] }.buttonStyle(.link) }
                    Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction)
                    Button(single ? "Wybierz" : "Dodaj do biblioteki (\(selected.count))") { Task { await confirm() } }
                        .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(selected.isEmpty || importing)
                }
                .padding(.horizontal, 20).padding(.vertical, 12)
            }
        }
        .frame(width: blocked ? 520 : 1180, height: blocked ? nil : 780)
        .task { await loadBase() }
        .task(id: "photos|\(album ?? "")|\(placeKey)|\(query)|\(base?.canView == true)") { await loadPhotos() }
    }

    /// Brak dostępu do Materiałów albo błąd serwera — małe okno z komunikatem zamiast przeglądarki.
    private var blocked: Bool { base?.canView == false }

    // MARK: Pasek boczny: wszystkie zdjęcia, albumy, drzewo Materiałów

    private var sidebar: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 4) {
                sidebarRow(id: nil, title: "Wszystkie zdjęcia", detail: nil, thumb: nil)
                if !albums.isEmpty {
                    Text("ALBUMY").font(.caption2.weight(.semibold)).foregroundStyle(.secondary).padding(.top, 10).padding(.horizontal, 6)
                }
                ForEach(albums) { item in
                    sidebarRow(id: item.id, title: item.name, detail: albumDetail(item), thumb: item.thumbnailUrl)
                }
                if !tree.isEmpty { materialsTree }
            }
            .padding(10)
        }
    }

    private func albumDetail(_ item: ShowcaseAlbumOption) -> String {
        let otherBrands: Bool = albums.contains { $0.companyId != item.companyId }
        return "\(item.count) zdj." + (otherBrands ? " · \(item.companyName)" : "")
    }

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
                let children: Bool = brand.folders.contains { $0.parentId == folder.id }
                result.append((folder: folder, level: level, hasChildren: children))
                if children && expanded.contains(folder.id) && level < 40 { visit(folder.id, level + 1) }
            }
        }
        visit(nil, 1)
        return result
    }

    private func treeRow(key: String, name: String, symbol: String, level: Int, count: Int, hasChildren: Bool, target: ShowcasePhotoPlace) -> some View {
        let active: Bool = album == nil && place == target
        let open: Bool = expanded.contains(key)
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
        let active: Bool = place == nil && album == id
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

    // MARK: Ścieżka, kafelki

    /// Materiały › marka › folder › … (z liczbą zdjęć oglądanego miejsca).
    private var breadcrumb: some View {
        let brand: ShowcasePhotoBrand? = placeBrand
        let folders: [ShowcasePhotoFolder] = placePath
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

    private var placeholder: String {
        if let folder = placePath.last { return "Szukaj w folderze „\(folder.name)” i podfolderach" }
        if let brand = placeBrand { return "Szukaj w Materiałach marki \(brand.companyName)" }
        if let id = album, let item = albums.first(where: { $0.id == id }) { return "Szukaj w albumie „\(item.name)”" }
        return "Szukaj w Materiałach po nazwie pliku"
    }

    /// Kafelki: marki (widok „Materiały”) albo podfoldery oglądanego folderu; przy wyszukiwaniu — same zdjęcia.
    private var folderTiles: [SocialMaterialFolderTile] {
        guard let place, query.isEmpty else { return [] }
        guard let company = place.companyId else {
            return tree.map { brand in
                SocialMaterialFolderTile(id: Self.brandKey(brand.companyId), name: brand.companyName, count: brand.total, cover: brand.coverUrl,
                                         symbol: "building.2", target: ShowcasePhotoPlace(companyId: brand.companyId, folderId: nil))
            }
        }
        return (placeBrand?.folders ?? []).filter { $0.parentId == place.folderId }.map { folder in
            SocialMaterialFolderTile(id: folder.id, name: folder.name, count: folder.total, cover: folder.coverUrl,
                                     symbol: Self.folderSymbol(folder.systemKey), target: ShowcasePhotoPlace(companyId: company, folderId: folder.id))
        }
    }

    private var folderEmpty: Bool {
        place?.companyId != nil && query.isEmpty && !loading && problem == nil && photos.isEmpty && folderTiles.isEmpty
    }

    private func folderTile(_ item: SocialMaterialFolderTile) -> some View {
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

    private func tile(_ photo: SocialMaterialPhoto) -> some View {
        let active: Bool = selected.contains { $0.id == photo.id }
        return Button { toggle(photo) } label: {
            Color.clear.aspectRatio(4 / 3, contentMode: .fit)
                .overlay { SocialImageView(url: photo.thumbnailUrl) }
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(active ? theme.accent : Color.clear, lineWidth: 3))
                .overlay(alignment: .topLeading) {
                    if photo.assetId != nil {
                        Text("W bibliotece").font(.caption2).padding(.horizontal, 5).padding(.vertical, 2)
                            .background(Capsule().fill(Color.black.opacity(0.65))).foregroundStyle(.white).padding(5)
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if active { Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(theme.accent).padding(4) }
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(photo.name)
    }

    private func toggle(_ photo: SocialMaterialPhoto) {
        if selected.contains(where: { $0.id == photo.id }) { selected.removeAll { $0.id == photo.id }; return }
        if single { selected = [photo] } else if selected.count < 40 { selected.append(photo) }
    }

    // MARK: Miejsce w drzewie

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
        let byID: [String: ShowcasePhotoFolder] = Dictionary(brand.folders.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var result: [ShowcasePhotoFolder] = []
        var current: ShowcasePhotoFolder? = byID[folderID]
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
        let brand: ShowcasePhotoBrand? = tree.first { $0.companyId == company }
        for folder in Self.path(brand, next.folderId) { expanded.insert(folder.id) }
    }

    private func toggleExpanded(_ key: String) {
        if expanded.contains(key) { expanded.remove(key) } else { expanded.insert(key) }
    }

    // MARK: Dane

    private func loadBase() async {
        do { base = try await store.materialsBase() } catch {
            base = SocialMaterialsReply(tree: [], albums: [], canView: false, problem: store.failureText(error, "Nie udało się wczytać Materiałów."))
        }
        // Na start rozwinięta marka biblioteki (albo pierwsza).
        if !expandedReady, !tree.isEmpty {
            expandedReady = true
            let own: String? = store.home?.company.id
            let brand: ShowcasePhotoBrand = tree.first { $0.companyId.lowercased() == own?.lowercased() } ?? tree[0]
            expanded.insert(Self.brandKey(brand.companyId))
        }
    }

    private func loadPhotos() async {
        guard base?.canView == true else { return }
        // Lista marek bez wyszukiwania — same kafelki marek.
        if let place, place.companyId == nil, query.isEmpty { photos = []; hasMore = false; problem = nil; return }
        if !query.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
        if Task.isCancelled { return }
        loading = true
        defer { loading = false }
        do {
            let reply = try await store.materialPhotos(album: place == nil ? album : nil, folder: place?.folderId,
                                                       materialCompany: place?.folderId == nil ? place?.companyId : nil, query: query)
            if Task.isCancelled { return }
            photos = reply.photos
            hasMore = reply.hasMore == true
            let folderView: Bool = place?.companyId != nil && query.isEmpty
            let fallback: String? = reply.photos.isEmpty && !folderView ? "Brak zdjęć (JPEG, PNG, WebP)." : nil
            let serverProblem: String? = (reply.problem ?? "").isEmpty ? nil : reply.problem
            problem = serverProblem ?? fallback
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
            let reply = try await store.materialPhotos(album: place == nil ? album : nil, folder: place?.folderId,
                                                       materialCompany: place?.folderId == nil ? place?.companyId : nil, query: query, offset: photos.count)
            let known = Set(photos.map(\.id))
            photos += reply.photos.filter { !known.contains($0.id) }
            hasMore = reply.hasMore == true
        } catch {
            store.workspace?.error = store.failureText(error, "Nie udało się pobrać zdjęć.")
        }
    }

    private func confirm() async {
        importing = true
        defer { importing = false }
        let assets = await store.importMaterials(selected, announce: !single)
        guard !assets.isEmpty else { return }
        onDone(assets)
        dismiss()
    }
}
