import SwiftUI

// MARK: Oznaczenia posta (u338) — 1:1 z CRM (`SocialTagsCard.tsx`, `socialShared.ts`)
//
// Lokalizacja z listy miejsc marki (strona na Facebooku z adresem: Instagram `location_id`, Facebook `place`), współtwórcy
// Instagram (do 3; po przyjęciu zaproszenia post jest też na ich profilu), konta oznaczone na zdjęciach posta (numer zdjęcia,
// miejsce na zdjęciu ustala serwer) i w relacji (bez naklejki). Zapis razem z postem (`savePost`, klucz `tags`).
// Tu także: oznaczenia naszych kont w skrzynce komentarzy marki i wyłączniki powiadomień social media (Ustawienia).

struct SocialTagLocation: Codable, Hashable {
    var pageId: String
    var name: String
}

struct SocialUserTag: Codable, Hashable {
    var username: String
    var photo: Int
}

struct SocialPostTags: Codable, Hashable {
    var location: SocialTagLocation?
    var collaborators: [String]
    var userTags: [SocialUserTag]
    var storyTags: [String]

    static let empty = SocialPostTags(location: nil, collaborators: [], userTags: [], storyTags: [])

    var json: JSONValue {
        .object([
            "location": location.map { JSONValue.object(["pageId": .string($0.pageId), "name": .string($0.name)]) } ?? .null,
            "collaborators": .array(collaborators.map(JSONValue.string)),
            "userTags": .array(userTags.map { JSONValue.object(["username": .string($0.username), "photo": .number(Double($0.photo))]) }),
            "storyTags": .array(storyTags.map(JSONValue.string)),
        ])
    }

    /// „Hotel X · 2 współtwórców · 3 oznaczenia” (jak `socialTagsSummary`).
    var summary: String {
        var parts: [String] = []
        if let location { parts.append(location.name) }
        if !collaborators.isEmpty { parts.append("\(collaborators.count) \(collaborators.count == 1 ? "współtwórca" : "współtwórców")") }
        let tagged = userTags.count + storyTags.count
        if tagged > 0 {
            let few = (2...4).contains(tagged % 10) && !(12...14).contains(tagged % 100)
            parts.append("\(tagged) \(tagged == 1 ? "oznaczenie" : few ? "oznaczenia" : "oznaczeń")")
        }
        return parts.joined(separator: " · ")
    }
}

struct SocialPlace: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var pageId: String
    var address: String
    /// `false` — strona bez adresu (Instagram jej nie przyjmie); `nil` — nie sprawdzono.
    var hasLocation: Bool?
}

struct SocialPlacesReply: Codable {
    var places: [SocialPlace]
    var place: SocialPlace?
}

struct SocialMention: Codable, Hashable, Identifiable {
    var id: String
    var platform: String
    var kind: String
    var authorName: String?
    var authorUsername: String?
    var message: String?
    var permalink: String?
    var mentionedAt: String?
}

struct SocialNotificationPreferences: Codable, Equatable {
    var socialPosts: Bool
    var socialComments: Bool
    var socialMentions: Bool

    func value(_ key: String) -> Bool {
        switch key {
        case "socialComments": return socialComments
        case "socialMentions": return socialMentions
        default: return socialPosts
        }
    }

    mutating func set(_ key: String, _ value: Bool) {
        switch key {
        case "socialComments": socialComments = value
        case "socialMentions": socialMentions = value
        default: socialPosts = value
        }
    }
}

struct SocialNotificationPreferencesReply: Codable { var preferences: SocialNotificationPreferences }

struct SocialNotificationOption: Identifiable {
    let key: String
    let label: String
    let description: String
    var id: String { key }
}

enum SocialTagText {
    static let collaboratorsLimit = 3
    static let userTagsLimit = 20
    static let storyTagsLimit = 20
    static let photosLimit = 20
    static let placeNameLimit = 120

    static let locationHint = "Instagram (post i karuzela) i Facebook. Relacja bez lokalizacji — API Instagrama nie publikuje naklejek."
    static let collaboratorsHint = "Instagram — post i karuzela, do 3 kont. Po przyjęciu zaproszenia post widać też na ich profilu."
    static let userTagsHint = "Instagram — tylko konta publiczne. Na Facebooku oznaczanie osób przez API nie jest możliwe."
    static let storyTagsHint = "Instagram — relacja. Oznaczenie bez naklejki (konto dostaje powiadomienie)."

    /// Wyłączniki powiadomień (kolejność i teksty jak `SOCIAL_NOTIFICATION_PREFERENCES`).
    static let notificationOptions: [SocialNotificationOption] = [
        SocialNotificationOption(key: "socialPosts", label: "Posty: akceptacja i publikacja",
                                 description: "Post czeka na akceptację, został zatwierdzony albo odesłany do poprawy, publikacja się nie udała."),
        SocialNotificationOption(key: "socialComments", label: "Komentarze pod naszymi postami",
                                 description: "Nowe komentarze na Facebooku, Instagramie i LinkedIn pod postami opublikowanymi z CRM."),
        SocialNotificationOption(key: "socialMentions", label: "Oznaczenia i współpraca",
                                 description: "Ktoś oznaczył nasze konto na Instagramie albo Facebooku; współtwórca przyjął lub odrzucił zaproszenie."),
    ]

    private static let linkPattern = try? NSRegularExpression(pattern: "instagram\\.com/([^/?#\\s]+)", options: [.caseInsensitive])

    /// Nazwa konta Instagram z „@konto”, linku do profilu albo samej nazwy (małe litery); `nil` — to nie jest nazwa konta.
    static func username(_ value: String) -> String? {
        var name = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let range = NSRange(name.startIndex..., in: name)
        if let match = linkPattern?.firstMatch(in: name, range: range), let found = Range(match.range(at: 1), in: name) {
            name = String(name[found])
        }
        while name.hasPrefix("@") { name.removeFirst() }
        name = name.trimmingCharacters(in: .whitespaces).lowercased()
        return name.range(of: "^[a-z0-9._]{1,30}$", options: .regularExpression) != nil ? name : nil
    }

    /// Konta z tekstu (przecinki, spacje, nowe wiersze) bez powtórzeń; `invalid` — wpisy, które nie są nazwą konta.
    static func usernames(_ value: String) -> (usernames: [String], invalid: [String]) {
        var result: [String] = []
        var invalid: [String] = []
        let parts = value.components(separatedBy: CharacterSet(charactersIn: ",; \n\t")).filter { !$0.isEmpty }
        for part in parts {
            if let name = username(part) {
                if !result.contains(name) { result.append(name) }
            } else {
                invalid.append(part)
            }
        }
        return (result, invalid)
    }
}

// MARK: Sekcja „Oznaczenia” w kreatorze posta

@MainActor struct SocialTagsSection: View {
    @Binding var tags: SocialPostTags
    let editable: Bool
    let channels: Set<SocialChannel>
    let photoCount: Int
    let places: [SocialPlace]
    let suggestion: SocialPlace?
    let onAddPlace: (_ facebook: String, _ name: String) async -> SocialPlace?
    let onDeletePlace: (SocialPlace) async -> Void

    @Environment(\.crmTheme) private var theme
    @State private var collaborator = ""
    @State private var tagName = ""
    @State private var tagPhoto = 1
    @State private var storyName = ""
    @State private var addingPlace = false
    @State private var facebook = ""
    @State private var placeName = ""
    @State private var error: String?
    @State private var deleting: SocialPlace?

    private var feed: Bool { channels.contains(.instagramFeed) }
    private var photos: Int { max(1, min(SocialTagText.photosLimit, photoCount)) }
    private var selected: SocialPlace? { tags.location.flatMap { location in places.first { $0.pageId == location.pageId } } }

    private var locationSelection: Binding<String?> {
        Binding(
            get: { tags.location?.pageId },
            set: { pageID in
                guard let pageID else { tags.location = nil; return }
                if let place = places.first(where: { $0.pageId == pageID }) {
                    tags.location = SocialTagLocation(pageId: place.pageId, name: place.name)
                }
            }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Oznaczenia").font(.headline)
                Spacer()
                Text(tags.summary).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            locationPart
            Divider()
            collaboratorsPart
            Divider()
            userTagsPart
            if channels.contains(.instagramStory) || !tags.storyTags.isEmpty {
                Divider()
                storyPart
            }
            if let error { Text(error).font(.caption).foregroundStyle(.red) }
        }
        .sheet(isPresented: $addingPlace) { addPlaceSheet }
        .confirmationDialog("Usunąć miejsce z listy?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            presenting: deleting) { place in
            Button("Usuń z listy", role: .destructive) { Task { await onDeletePlace(place) } }
        } message: { place in
            Text("„\(place.name)” zniknie z listy miejsc marki. Posty z tą lokalizacją ją zachowają.")
        }
    }

    private var locationPart: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Lokalizacja", systemImage: "mappin.and.ellipse").font(.caption).foregroundStyle(.secondary)
            HStack(spacing: 6) {
                Picker("Lokalizacja", selection: locationSelection) {
                    Text("Bez lokalizacji").tag(String?.none)
                    if let location = tags.location, selected == nil { Text(location.name).tag(Optional(location.pageId)) }
                    ForEach(places) { place in
                        Text(place.address.isEmpty ? place.name : "\(place.name) · \(place.address)").tag(Optional(place.pageId))
                    }
                }
                .labelsHidden()
                .disabled(!editable)
                if editable, let selected {
                    Button { deleting = selected } label: { Image(systemName: "trash") }
                        .buttonStyle(.borderless).help("Usuń „\(selected.name)” z listy miejsc")
                }
            }
            if editable, tags.location == nil, let suggestion {
                Button("Użyj miejsca eventu: \(suggestion.name)") {
                    tags.location = SocialTagLocation(pageId: suggestion.pageId, name: suggestion.name)
                }
                .buttonStyle(.link).font(.caption)
            }
            if selected?.hasLocation == false {
                Text("Ta strona nie ma adresu — Instagram nie przyjmie lokalizacji (Facebook tak).").font(.caption).foregroundStyle(.orange)
            }
            if tags.location != nil, !feed, !channels.contains(.facebookFeed) {
                Text("Lokalizacja działa w poście na Instagramie i Facebooku — włącz któryś z tych kanałów.").font(.caption).foregroundStyle(.secondary)
            }
            if editable { Button("Nowe miejsce…") { addingPlace = true }.buttonStyle(.link).font(.caption) }
            Text(SocialTagText.locationHint).font(.caption2).foregroundStyle(.secondary)
        }
    }

    private var collaboratorsPart: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Współtwórcy (Instagram)", systemImage: "person.2").font(.caption).foregroundStyle(.secondary)
            ForEach(tags.collaborators, id: \.self) { name in
                tagRow("@\(name)") { tags.collaborators.removeAll { $0 == name } }
            }
            if editable, tags.collaborators.count < SocialTagText.collaboratorsLimit {
                HStack(spacing: 6) {
                    TextField("@konto", text: $collaborator).textFieldStyle(.roundedBorder).onSubmit(addCollaborator)
                    Button(action: addCollaborator) { Image(systemName: "person.badge.plus") }
                        .disabled(collaborator.trimmingCharacters(in: .whitespaces).isEmpty).help("Dodaj współtwórcę")
                }
            }
            if !tags.collaborators.isEmpty, !feed {
                Text("Współtwórcy działają w poście na Instagramie — włącz kanał „Instagram — post”.").font(.caption).foregroundStyle(.orange)
            }
            Text(SocialTagText.collaboratorsHint).font(.caption2).foregroundStyle(.secondary)
        }
    }

    private var userTagsPart: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Oznaczone konta na zdjęciach", systemImage: "at").font(.caption).foregroundStyle(.secondary)
            ForEach(tags.userTags, id: \.self) { tag in
                tagRow(photos > 1 ? "@\(tag.username) · zdj. \(tag.photo)" : "@\(tag.username)") { tags.userTags.removeAll { $0 == tag } }
            }
            if editable, tags.userTags.count < SocialTagText.userTagsLimit {
                HStack(spacing: 6) {
                    TextField("@konto", text: $tagName).textFieldStyle(.roundedBorder).onSubmit(addUserTag)
                    if photos > 1 {
                        Picker("Zdjęcie", selection: $tagPhoto) {
                            ForEach(1...photos, id: \.self) { number in Text("zdj. \(number)").tag(number) }
                        }
                        .labelsHidden().frame(width: 90)
                    }
                    Button(action: addUserTag) { Image(systemName: "plus") }
                        .disabled(tagName.trimmingCharacters(in: .whitespaces).isEmpty).help("Dodaj oznaczenie")
                }
            }
            if !tags.userTags.isEmpty, !feed {
                Text("Oznaczenia na zdjęciach działają w poście na Instagramie — włącz kanał „Instagram — post”.").font(.caption).foregroundStyle(.orange)
            }
            Text(SocialTagText.userTagsHint).font(.caption2).foregroundStyle(.secondary)
        }
    }

    private var storyPart: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Oznaczone konta w relacji", systemImage: "at.circle").font(.caption).foregroundStyle(.secondary)
            ForEach(tags.storyTags, id: \.self) { name in
                tagRow("@\(name)") { tags.storyTags.removeAll { $0 == name } }
            }
            if editable, tags.storyTags.count < SocialTagText.storyTagsLimit {
                HStack(spacing: 6) {
                    TextField("@konto", text: $storyName).textFieldStyle(.roundedBorder).onSubmit(addStoryTag)
                    Button(action: addStoryTag) { Image(systemName: "plus") }
                        .disabled(storyName.trimmingCharacters(in: .whitespaces).isEmpty).help("Dodaj oznaczenie w relacji")
                }
            }
            Text(SocialTagText.storyTagsHint).font(.caption2).foregroundStyle(.secondary)
        }
    }

    private func tagRow(_ label: String, remove: @escaping () -> Void) -> some View {
        HStack(spacing: 6) {
            Text(label).font(.callout).lineLimit(1)
            Spacer()
            if editable {
                Button(action: remove) { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                    .buttonStyle(.borderless).help("Usuń \(label)")
            }
        }
        .padding(.horizontal, 8).padding(.vertical, 3)
        .background(RoundedRectangle(cornerRadius: 6).fill(theme.accent.opacity(0.08)))
    }

    private func merged(_ input: String, into current: [String], limit: Int, label: String) -> [String]? {
        let parsed = SocialTagText.usernames(input)
        if let wrong = parsed.invalid.first { error = "„\(wrong)” to nie jest nazwa konta Instagram."; return nil }
        var next = current
        for name in parsed.usernames where !next.contains(name) { next.append(name) }
        if next.count > limit { error = "\(label): najwyżej \(limit)."; return nil }
        error = nil
        return next
    }

    private func addCollaborator() {
        guard let next = merged(collaborator, into: tags.collaborators, limit: SocialTagText.collaboratorsLimit, label: "Współtwórcy") else { return }
        tags.collaborators = next
        collaborator = ""
    }

    private func addStoryTag() {
        guard let next = merged(storyName, into: tags.storyTags, limit: SocialTagText.storyTagsLimit, label: "Oznaczenia w relacji") else { return }
        tags.storyTags = next
        storyName = ""
    }

    private func addUserTag() {
        guard let name = SocialTagText.username(tagName) else {
            error = "„\(tagName.trimmingCharacters(in: .whitespaces))” to nie jest nazwa konta Instagram."
            return
        }
        error = nil
        let tag = SocialUserTag(username: name, photo: min(tagPhoto, photos))
        if !tags.userTags.contains(tag) { tags.userTags.append(tag) }
        tagName = ""
    }

    private var addPlaceSheet: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Nowe miejsce").font(.title3.weight(.semibold))
            TextField("Link do strony na Facebooku albo jej numer ID", text: $facebook).textFieldStyle(.roundedBorder)
            TextField("Nazwa (puste — nazwa strony z Facebooka)", text: $placeName).textFieldStyle(.roundedBorder)
            Text("Numer ID: na Facebooku strona miejsca → Informacje → Przejrzystość strony.").font(.caption).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Anuluj", role: .cancel) { addingPlace = false }.keyboardShortcut(.cancelAction)
                Button("Dodaj miejsce") {
                    Task {
                        let name = String(placeName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(SocialTagText.placeNameLimit))
                        guard let place = await onAddPlace(facebook.trimmingCharacters(in: .whitespacesAndNewlines), name) else { return }
                        tags.location = SocialTagLocation(pageId: place.pageId, name: place.name)
                        facebook = ""
                        placeName = ""
                        addingPlace = false
                    }
                }
                .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                .disabled(facebook.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 440)
    }
}

// MARK: „Oznaczyli nas” — skrzynka komentarzy marki

@MainActor struct SocialMentionsList: View {
    let mentions: [SocialMention]
    @Environment(\.crmTheme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
            Label("Oznaczyli nas", systemImage: "at").font(.headline)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 420), spacing: 12, alignment: .top)], alignment: .leading, spacing: 8) {
                ForEach(mentions) { mention in row(mention) }
            }
        }
    }

    private func row(_ mention: SocialMention) -> some View {
        let who: String = mention.authorName ?? mention.authorUsername.map { "@\($0)" } ?? "Ktoś"
        return HStack(alignment: .top, spacing: 8) {
            Image(systemName: SocialCommentPlatform.symbol(mention.platform)).font(.caption).foregroundStyle(theme.accent)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(who).font(.caption.weight(.semibold))
                    Text(mention.kind == "mention" ? "wspomina o nas" : "oznacza nas").font(.caption).foregroundStyle(.secondary)
                    if mention.mentionedAt != nil { Text(SocialDates.dateTime(mention.mentionedAt)).font(.caption2).foregroundStyle(.secondary) }
                }
                if let message = mention.message, !message.isEmpty { Text(message).font(.callout).lineLimit(3).textSelection(.enabled) }
            }
            Spacer(minLength: 0)
            if let link = mention.permalink.flatMap(URL.init(string:)) {
                Button { openURL(link) } label: { Image(systemName: "arrow.up.right.square") }
                    .buttonStyle(.borderless).help("Otwórz na platformie")
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(theme.accent.opacity(0.05)))
    }
}

// MARK: Ustawienia → Powiadomienia (social media)

@MainActor struct SocialNotificationSettings: View {
    @EnvironmentObject private var state: Workspace
    @State private var preferences: SocialNotificationPreferences?
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                if let preferences {
                    ForEach(SocialTagText.notificationOptions) { option in
                        Toggle(isOn: Binding(get: { preferences.value(option.key) }, set: { value in Task { await save(option.key, value) } })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(option.label)
                                Text(option.description).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .disabled(saving)
                    }
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity)
                }
                if let error { Text(error).font(.caption).foregroundStyle(.red) }
            } header: {
                Text("Social media")
            } footer: {
                Text("Powiadomienia w CRM, na Macu i w telefonie. Wyłączenie dotyczy tylko Twojego konta i nie zmienia uprawnień.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
        .frame(width: 520)
        .task { await load() }
    }

    private func load() async {
        guard let api = state.nativeAPI() else { error = "Brak połączenia z serwerem CRM."; return }
        do {
            let data = try await api.get("/social", query: ["op": "notificationPreferences"])
            preferences = try JSONDecoder().decode(SocialNotificationPreferencesReply.self, from: data).preferences
            error = nil
        } catch {
            self.error = "Nie udało się wczytać ustawień powiadomień."
        }
    }

    private func save(_ key: String, _ value: Bool) async {
        guard let api = state.nativeAPI(), var next = preferences else { return }
        let previous = next
        next.set(key, value)
        preferences = next
        saving = true
        defer { saving = false }
        do {
            let data = try await api.post("/social", ["op": .string("notificationPreferences"), key: .bool(value)])
            preferences = try JSONDecoder().decode(SocialNotificationPreferencesReply.self, from: data).preferences
            error = nil
        } catch {
            preferences = previous
            self.error = "Nie udało się zapisać ustawień powiadomień."
        }
    }
}
