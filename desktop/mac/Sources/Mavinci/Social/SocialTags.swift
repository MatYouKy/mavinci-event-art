import SwiftUI

// MARK: Oznaczenia posta (u338, podpowiedzi — u504) — 1:1 z CRM (`SocialTagsCard.tsx`, `SocialSuggest.tsx`, `socialShared.ts`)
//
// Lokalizacja wyszukiwana po nazwie lub adresie (lista miejsc marki, wcześniejsze posty, strony z Facebooka) albo z wklejonego
// linku do strony na Facebooku (Instagram `location_id`, Facebook `place`) — miejsce spoza listy trafia od razu na listę marki;
// współtwórcy Instagram (do 3; po przyjęciu zaproszenia post jest też na ich profilu), konta oznaczone na zdjęciach posta
// (numer zdjęcia, miejsce na zdjęciu ustala serwer) i w relacji (bez naklejki) — z podpowiedziami znanych kont i sprawdzeniem
// pełnej nazwy w Instagramie; @wzmianki w opisie posta. Zapis razem z postem (`savePost`, klucz `tags`).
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
    /// Lokalizacja z CRM, której to strona (u576).
    var locationId: String?
    /// Konto miejsca na Instagramie (u576) — podpowiedź przy oznaczaniu kont.
    var instagramUsername: String?
}

struct SocialPlacesReply: Codable {
    var places: [SocialPlace]
    var place: SocialPlace?
}

/// Podpowiedź lokalizacji (`placeSearch`): z listy marki, z wcześniejszego posta, z Lokalizacji CRM (u576 — bez strony na
/// Facebooku `pageId` jest puste), ze stron na Facebooku albo z wklejonego linku.
struct SocialPlaceSuggestion: Codable, Hashable, Identifiable {
    var pageId: String
    var name: String
    var address: String
    /// `false` — strona bez adresu (Instagram nie przyjmie lokalizacji); `nil` — nie sprawdzono.
    var hasLocation: Bool?
    /// `saved` | `used` | `crm` | `facebook` | `link`
    var source: String
    /// Wpis na liście miejsc marki; `nil` — miejsca nie ma jeszcze na liście.
    var placeId: String?
    /// Lokalizacja z CRM, której dotyczy podpowiedź (u576).
    var locationId: String?
    /// Jak `socialPlaceKey`: strona na Facebooku, a bez niej — lokalizacja z CRM.
    var id: String { pageId.isEmpty ? "crm:\(locationId ?? name)" : pageId }

    var sourceLabel: String {
        switch source {
        case "saved": return "Lista marki"
        case "used": return "Wcześniej"
        case "crm": return "Lokalizacje"
        case "facebook": return "Facebook"
        default: return "Z linku"
        }
    }

    /// Miejsce z listy marki albo z wcześniejszego posta — wybór bez zapisu na liście.
    var known: Bool { source == "saved" || source == "used" }

    /// Lokalizacja z CRM bez strony na Facebooku — przy wyborze trzeba raz wkleić link albo ID strony (`socialPlaceNeedsPage`).
    var needsPage: Bool { !(5...25).contains(pageId.count) || !pageId.allSatisfy { $0.isASCII && $0.isNumber } }
}

struct SocialPlaceSearchReply: Codable {
    struct FacebookSearch: Codable { var available: Bool; var problem: String? }
    var places: [SocialPlaceSuggestion]
    var facebook: FacebookSearch
}

/// Podpowiedź konta Instagram (`accountSearch`): skąd je znamy oraz — dla kont firmowych i twórców — nazwa, zdjęcie, obserwujący.
struct SocialAccountSuggestion: Codable, Hashable, Identifiable {
    var username: String
    var name: String?
    var pictureUrl: String?
    var followers: Double?
    /// `instagram` | `event` | `place` | `used` | `mentioned` | `contact` | `brand` | `team` | `commented`
    var source: String
    var id: String { username }

    var sourceLabel: String {
        switch source {
        case "instagram": return "Instagram"
        case "event": return "Event"
        case "place": return "Miejsce"
        case "used": return "Oznaczane"
        case "mentioned": return "Oznaczył nas"
        case "contact": return "Kontakt"
        case "brand": return "Marka"
        case "team": return "Zespół"
        default: return "Komentarz"
        }
    }

    var details: String {
        [name, SocialTagText.followers(followers)].compactMap { value in value.flatMap { $0.isEmpty ? nil : $0 } }.joined(separator: " · ")
    }
}

struct SocialAccountSearchReply: Codable {
    var accounts: [SocialAccountSuggestion]
    /// Pełna nazwa, której Instagram nie zna jako konta firmowego ani twórcy.
    var unknown: String?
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
    /// Jak `SOCIAL_PLACE_PAGE_HINT`, `SOCIAL_ACCOUNT_SEARCH_HINT`, `socialUnknownAccountText` (u576).
    static let placePageHint = "Wklej link do strony miejsca na Facebooku albo jej ID (Informacje → Przejrzystość strony) — zapiszemy go na stałe."
    static let accountSearchHint = "Instagram nie udostępnia wyszukiwania kont — wpisz pełną nazwę konta, sprawdzimy ją."
    static func unknownAccount(_ username: String) -> String {
        "@\(username) — nie ma takiego konta firmowego ani twórcy. Wpisz pełną nazwę z profilu."
    }

    /// Wyłączniki powiadomień (kolejność i teksty jak `SOCIAL_NOTIFICATION_PREFERENCES`).
    static let notificationOptions: [SocialNotificationOption] = [
        SocialNotificationOption(key: "socialPosts", label: "Posty: akceptacja i publikacja",
                                 description: "Post czeka na akceptację, został zatwierdzony albo odesłany do poprawy, publikacja się nie udała."),
        SocialNotificationOption(key: "socialComments", label: "Komentarze pod naszymi postami",
                                 description: "Nowe komentarze na Facebooku, Instagramie i LinkedIn pod postami opublikowanymi z CRM."),
        SocialNotificationOption(key: "socialMentions", label: "Oznaczenia i współpraca",
                                 description: "Ktoś oznaczył nasze konto na Instagramie albo Facebooku; współtwórca przyjął lub odrzucił zaproszenie."),
    ]

    /// „842 obserwujących”, „12,3 tys. obserwujących”, „1,2 mln obserwujących” (jak `socialFollowers`).
    static func followers(_ count: Double?) -> String? {
        guard let count, count.isFinite, count >= 0 else { return nil }
        func short(_ value: Double, _ unit: String) -> String {
            let rounded = (value * 10).rounded() / 10
            let text = rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded).replacingOccurrences(of: ".", with: ",")
            return "\(text) \(unit)"
        }
        let label = count >= 999_950 ? short(count / 1_000_000, "mln") : count >= 10_000 ? short(count / 1000, "tys.") : String(Int(count.rounded()))
        return "\(label) obserwujących"
    }

    private static let trailingMentionPattern = try? NSRegularExpression(pattern: "(?:^|[^A-Za-z0-9._@])@([A-Za-z0-9._]{0,30})\\z")

    /// Wzmianka „@ko…” na końcu opisu (pisanie w polu opisu Maca odbywa się zwykle na końcu): fragment nazwy (małe litery)
    /// i zakres całej wzmianki z @; `nil` — opis nie kończy się wzmianką.
    static func trailingMention(_ text: String) -> (range: Range<String.Index>, query: String)? {
        let range = NSRange(text.startIndex..., in: text)
        guard let match = trailingMentionPattern?.firstMatch(in: text, range: range),
              let name = Range(match.range(at: 1), in: text), name.lowerBound > text.startIndex else { return nil }
        let at = text.index(before: name.lowerBound)
        return (at..<text.endIndex, String(text[name]).lowercased())
    }

    /// Opis z wybranym kontem w miejscu wzmianki na końcu: „@konto ”.
    static func insertTrailingMention(_ text: String, username: String) -> String {
        guard let mention = trailingMention(text) else { return text }
        return text.replacingCharacters(in: mention.range, with: "@\(username) ")
    }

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
    /// Podpowiedzi lokalizacji (`placeSearch`).
    let searchPlaces: (_ query: String) async throws -> SocialPlaceSearchReply
    /// Podpowiedzi kont (`accountSearch`); `lookup` — sprawdzenie pełnej nazwy w Instagramie.
    let searchAccounts: (_ query: String, _ lookup: Bool) async -> SocialAccountSearchReply?
    /// Zapis miejsca na liście marki; `locationID` i `instagram` — lokalizacja z CRM i konto miejsca (u576).
    let onAddPlace: (_ facebook: String, _ name: String, _ locationID: String?, _ instagram: String?) async -> SocialPlace?
    let onDeletePlace: (SocialPlace) async -> Void

    @Environment(\.crmTheme) private var theme
    @State private var tagPhoto = 1
    @State private var error: String?
    @State private var deleting: SocialPlace?

    private var feed: Bool { channels.contains(.instagramFeed) }
    private var photos: Int { max(1, min(SocialTagText.photosLimit, photoCount)) }
    private var selected: SocialPlace? { tags.location.flatMap { location in places.first { $0.pageId == location.pageId } } }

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
            if let location = tags.location {
                HStack(spacing: 8) {
                    Image(systemName: "mappin.and.ellipse").foregroundStyle(theme.accent)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(location.name).lineLimit(1)
                        if let address = selected?.address, !address.isEmpty {
                            Text(address).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer()
                    if editable, let selected {
                        Button { deleting = selected } label: { Image(systemName: "trash") }
                            .buttonStyle(.borderless).help("Usuń „\(selected.name)” z listy miejsc")
                    }
                    if editable {
                        Button { tags.location = nil } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                            .buttonStyle(.borderless).help("Bez lokalizacji")
                    }
                }
                .padding(.horizontal, 8).padding(.vertical, 5)
                .background(RoundedRectangle(cornerRadius: 6).fill(theme.accent.opacity(0.08)))
            } else if editable {
                SocialPlaceField(search: searchPlaces) { place, instagram in await choosePlace(place, instagram: instagram) }
            } else {
                Text("Bez lokalizacji").font(.callout).foregroundStyle(.secondary)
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
                SocialAccountField(prompt: "@konto", search: searchAccounts, onAdd: { input in
                    add(input, to: \.collaborators, limit: SocialTagText.collaboratorsLimit, label: "Współtwórcy")
                }) { add, empty in
                    Button(action: add) { Image(systemName: "person.badge.plus") }.disabled(empty).help("Dodaj współtwórcę")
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
                SocialAccountField(prompt: "@konto", search: searchAccounts, onAdd: addUserTags) { add, empty in
                    if photos > 1 {
                        Picker("Zdjęcie", selection: $tagPhoto) {
                            ForEach(1...photos, id: \.self) { number in Text("zdj. \(number)").tag(number) }
                        }
                        .labelsHidden().frame(width: 90)
                    }
                    Button(action: add) { Image(systemName: "plus") }.disabled(empty).help("Dodaj oznaczenie")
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
                SocialAccountField(prompt: "@konto", search: searchAccounts, onAdd: { input in
                    add(input, to: \.storyTags, limit: SocialTagText.storyTagsLimit, label: "Oznaczenia w relacji")
                }) { add, empty in
                    Button(action: add) { Image(systemName: "plus") }.disabled(empty).help("Dodaj oznaczenie w relacji")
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

    /// Konta z pola (jedno albo kilka po przecinku); `nil` i komunikat — wpis, który nie jest nazwą konta Instagram.
    private func accountNames(_ input: String) -> [String]? {
        let parsed = SocialTagText.usernames(input)
        if let wrong = parsed.invalid.first ?? (parsed.usernames.isEmpty ? input.trimmingCharacters(in: .whitespacesAndNewlines) : nil) {
            error = "„\(wrong.prefix(60))” to nie jest nazwa konta Instagram."
            return nil
        }
        error = nil
        return parsed.usernames
    }

    private func add(_ input: String, to list: WritableKeyPath<SocialPostTags, [String]>, limit: Int, label: String) -> Bool {
        guard let names = accountNames(input) else { return false }
        var next = tags[keyPath: list]
        for name in names where !next.contains(name) { next.append(name) }
        if next.count > limit { error = "\(label): najwyżej \(limit)."; return false }
        if next != tags[keyPath: list] { tags[keyPath: list] = next }
        return true
    }

    private func addUserTags(_ input: String) -> Bool {
        guard let names = accountNames(input) else { return false }
        let photo = min(tagPhoto, photos)
        let added = names.map { SocialUserTag(username: $0, photo: photo) }.filter { !tags.userTags.contains($0) }
        if tags.userTags.count + added.count > SocialTagText.userTagsLimit {
            error = "Post może mieć najwyżej \(SocialTagText.userTagsLimit) oznaczeń kont."
            return false
        }
        if !added.isEmpty { tags.userTags.append(contentsOf: added) }
        return true
    }

    /// Miejsce z listy albo z wcześniejszego posta — od razu; strona z Facebooka, z linku albo wklejona do lokalizacji z CRM —
    /// najpierw zapis na liście marki. `false` — zapis się nie udał (formularz strony zostaje otwarty).
    private func choosePlace(_ place: SocialPlaceSuggestion, instagram: String?) async -> Bool {
        if place.known {
            tags.location = SocialTagLocation(pageId: place.pageId, name: place.name)
            return true
        }
        let crm = place.source == "crm"
        guard let saved = await onAddPlace(place.pageId, place.name, crm ? place.locationId : nil, crm ? (instagram ?? "") : nil) else { return false }
        tags.location = SocialTagLocation(pageId: saved.pageId, name: saved.name)
        return true
    }
}

// MARK: Pola z podpowiedziami (u504) — jak `RecipientField`: ↑ / ↓, ↩ lub Tab — wybór, Esc — zamknięcie listy

/// Lista podpowiedzi pod polem.
@MainActor private struct SocialSuggestionList<Item: Identifiable, Row: View>: View {
    let items: [Item]
    let selected: Int
    let footer: String?
    let label: String
    let onPick: (Item) -> Void
    let onHover: (Int) -> Void
    @ViewBuilder let row: (Item) -> Row
    @Environment(\.crmTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { entry in
                row(entry.element)
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(entry.offset == selected ? theme.accent.opacity(0.16) : Color.clear)
                    .overlay(RecipientPressArea(onPress: { onPick(entry.element) }, onHover: { inside in if inside { onHover(entry.offset) } }))
                    .accessibilityElement(children: .combine)
                    .accessibilityAction { onPick(entry.element) }
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAddTraits(entry.offset == selected ? .isSelected : [])
            }
            if let footer {
                if !items.isEmpty { Divider() }
                Text(footer).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 10).padding(.vertical, 6)
            }
        }
        .padding(.vertical, 4)
        .background(RoundedRectangle(cornerRadius: 8).fill(theme.card))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(theme.accent.opacity(0.25)))
        .accessibilityLabel(label)
    }
}

/// Wiersz konta: zdjęcie profilowe (albo pierwsza litera), @nazwa, nazwa i obserwujący, skąd znamy konto.
@MainActor private struct SocialAccountRow: View {
    let account: SocialAccountSuggestion
    @Environment(\.crmTheme) private var theme

    var body: some View {
        HStack(spacing: 8) {
            if account.pictureUrl != nil {
                SocialImageView(url: account.pictureUrl).frame(width: 24, height: 24).clipShape(Circle())
            } else {
                Text(account.username.prefix(1).uppercased()).font(.caption).foregroundStyle(theme.accent)
                    .frame(width: 24, height: 24).background(Circle().fill(theme.accent.opacity(0.12)))
            }
            VStack(alignment: .leading, spacing: 1) {
                Text("@\(account.username)").lineLimit(1)
                if !account.details.isEmpty { Text(account.details).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            }
            Spacer(minLength: 6)
            Text(account.sourceLabel).font(.caption2).foregroundStyle(theme.accent)
                .padding(.horizontal, 6).padding(.vertical, 2)
                .overlay(Capsule().stroke(theme.accent.opacity(0.35)))
        }
    }
}

/// Pole konta Instagram z podpowiedziami. ↩ bez wybranej podpowiedzi dodaje wpisany tekst — `onAdd` zwraca `true`, gdy konto
/// zostało dodane (pole się czyści). `trailing` — kontrolki w wierszu pola (numer zdjęcia, „Dodaj”).
@MainActor struct SocialAccountField<Trailing: View>: View {
    let prompt: String
    let search: (_ query: String, _ lookup: Bool) async -> SocialAccountSearchReply?
    let onAdd: (String) -> Bool
    @ViewBuilder let trailing: (_ add: @escaping () -> Void, _ empty: Bool) -> Trailing

    @FocusState private var focused: Bool
    @State private var text = ""
    @State private var reply: SocialAccountSearchReply?
    /// Fragment, dla którego przyszła odpowiedź — stopka „brak podpowiedzi” dopiero po odpowiedzi na wpisany tekst.
    @State private var answered: String?
    @State private var selected = 0
    @State private var dismissed = false
    @State private var lookup: Task<Void, Never>?

    private var accounts: [SocialAccountSuggestion] { reply?.accounts ?? [] }
    private var unknown: String? { reply?.unknown }
    private var footer: String? {
        if let unknown { return SocialTagText.unknownAccount(unknown) }
        let query = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return query.count >= 2 && answered == query && accounts.isEmpty ? SocialTagText.accountSearchHint : nil
    }
    private var showing: Bool { focused && !dismissed && (!accounts.isEmpty || footer != nil) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                TextField(prompt, text: $text).textFieldStyle(.roundedBorder)
                    .focused($focused)
                    .onSubmit { add(text) }
                    .onChange(of: text) { _, _ in dismissed = false; find() }
                    .onChange(of: focused) { _, isFocused in
                        if isFocused { find() } else { close() }
                    }
                    .onKeyPress(.downArrow, phases: .down) { _ in move(1) }
                    .onKeyPress(.upArrow, phases: .down) { _ in move(-1) }
                    .onKeyPress(.return, phases: .down) { _ in accept() }
                    .onKeyPress(.tab, phases: .down) { press in press.modifiers.contains(.shift) ? .ignored : accept() }
                    .onKeyPress(.escape, phases: .down) { _ in
                        guard showing else { return .ignored }
                        dismissed = true
                        return .handled
                    }
                    .onDisappear { lookup?.cancel() }
                trailing({ add(text) }, text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            if showing {
                SocialSuggestionList(items: accounts, selected: selected, footer: footer,
                                     label: "Podpowiedzi kont Instagram", onPick: { add($0.username) }, onHover: { selected = $0 }) { account in
                    SocialAccountRow(account: account)
                }
            }
        }
    }

    private func move(_ step: Int) -> KeyPress.Result {
        guard showing, !accounts.isEmpty else { return .ignored }
        selected = (selected + step + accounts.count) % accounts.count
        return .handled
    }

    private func accept() -> KeyPress.Result {
        guard showing, accounts.indices.contains(selected) else { return .ignored }
        add(accounts[selected].username)
        return .handled
    }

    private func add(_ input: String) {
        guard !input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, onAdd(input) else { return }
        text = ""
        close()
        focused = true
    }

    private func close() {
        lookup?.cancel()
        reply = nil
        answered = nil
        selected = 0
    }

    /// Zapytanie po krótkiej przerwie w pisaniu (300 ms); pełna nazwa od 3 znaków — także sprawdzenie w Instagramie.
    private func find() {
        lookup?.cancel()
        guard focused else { reply = nil; return }
        let query = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let check = (SocialTagText.username(query)?.count ?? 0) >= 3
        lookup = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            let result = await search(query, check)
            guard !Task.isCancelled, text.trimmingCharacters(in: .whitespacesAndNewlines) == query else { return }
            reply = result
            answered = result == nil ? nil : query
            selected = 0
        }
    }
}

/// Pole lokalizacji: wyszukiwanie miejsca po nazwie lub adresie albo wklejony link / numer ID strony na Facebooku. Lokalizacja
/// z CRM bez strony (u576) — zamiast pola krótki formularz: link albo ID strony na Facebooku (raz) i konto na Instagramie.
/// `onPick` — `false`: zapis się nie udał (formularz zostaje).
@MainActor struct SocialPlaceField: View {
    let search: (_ query: String) async throws -> SocialPlaceSearchReply
    let onPick: (_ place: SocialPlaceSuggestion, _ instagram: String?) async -> Bool

    @Environment(\.crmTheme) private var theme
    @Environment(\.openURL) private var openURL
    @FocusState private var focused: Bool
    @FocusState private var pageFocused: Bool
    @State private var linking: SocialPlaceSuggestion?
    @State private var pageText = ""
    @State private var accountText = ""
    @State private var saving = false
    @State private var text = ""
    @State private var reply: SocialPlaceSearchReply?
    @State private var failure: String?
    @State private var loading = false
    @State private var selected = 0
    @State private var dismissed = false
    @State private var lookup: Task<Void, Never>?

    private var query: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var places: [SocialPlaceSuggestion] { reply?.places ?? [] }
    private var footer: String? {
        if let failure { return failure }
        // Brak wyszukiwania stron na Facebooku — wyjaśnienie tylko, gdy nic nie znaleźliśmy.
        if query.count >= 3, places.isEmpty, let problem = reply?.facebook.problem { return problem }
        if query.count >= 2, !loading, reply != nil, places.isEmpty { return "Brak takiego miejsca — wklej link do jego strony na Facebooku." }
        return nil
    }
    private var showing: Bool { focused && !dismissed && (!places.isEmpty || footer != nil) }

    var body: some View {
        if let linking { linkForm(linking) } else { searchField }
    }

    /// Strona na Facebooku dla lokalizacji z CRM (raz) i opcjonalnie konto miejsca na Instagramie.
    private func linkForm(_ place: SocialPlaceSuggestion) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: "mappin.and.ellipse").foregroundStyle(theme.accent)
                VStack(alignment: .leading, spacing: 1) {
                    Text(place.name).lineLimit(1)
                    if !place.address.isEmpty { Text(place.address).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
                Spacer(minLength: 6)
                if let link = facebookSearchURL(place.name) {
                    Button { openURL(link) } label: { Label("Znajdź na Facebooku", systemImage: "arrow.up.right.square") }
                        .buttonStyle(.link).font(.caption)
                }
                Button { linking = nil } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                    .buttonStyle(.borderless).help("Anuluj").disabled(saving)
            }
            TextField("Link albo ID strony na Facebooku", text: $pageText).textFieldStyle(.roundedBorder)
                .focused($pageFocused).disabled(saving)
                .onSubmit { Task { await saveLinked() } }
                .onKeyPress(.escape, phases: .down) { _ in linking = nil; return .handled }
            TextField("@konto miejsca na Instagramie (opcjonalnie)", text: $accountText).textFieldStyle(.roundedBorder)
                .disabled(saving)
                .onSubmit { Task { await saveLinked() } }
            Text(SocialTagText.placePageHint).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                Spacer()
                if saving { ProgressView().controlSize(.small) }
                Button("Anuluj") { linking = nil }.disabled(saving)
                Button("Zapisz miejsce") { Task { await saveLinked() } }
                    .buttonStyle(.borderedProminent)
                    .disabled(saving || pageText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 8).fill(theme.accent.opacity(0.06)))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(theme.accent.opacity(0.25)))
        .onAppear { pageFocused = true }
    }

    private func facebookSearchURL(_ name: String) -> URL? {
        var components = URLComponents(string: "https://www.facebook.com/search/pages/")
        components?.queryItems = [URLQueryItem(name: "q", value: name)]
        return components?.url
    }

    private func saveLinked() async {
        guard let place = linking, !saving else { return }
        let page = pageText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !page.isEmpty else { return }
        saving = true
        defer { saving = false }
        var linked = place
        linked.pageId = page
        if await onPick(linked, accountText.trimmingCharacters(in: .whitespacesAndNewlines)) { linking = nil }
    }

    private var searchField: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                TextField("Szukaj miejsca albo wklej link z Facebooka", text: $text).textFieldStyle(.roundedBorder)
                    .focused($focused)
                    .onChange(of: text) { _, _ in dismissed = false; find() }
                    .onChange(of: focused) { _, isFocused in
                        if isFocused { dismissed = false; find() } else { lookup?.cancel() }
                    }
                    .onKeyPress(.downArrow, phases: .down) { _ in move(1) }
                    .onKeyPress(.upArrow, phases: .down) { _ in move(-1) }
                    .onKeyPress(.return, phases: .down) { _ in accept() }
                    .onKeyPress(.tab, phases: .down) { press in press.modifiers.contains(.shift) ? .ignored : accept() }
                    .onKeyPress(.escape, phases: .down) { _ in
                        guard showing else { return .ignored }
                        dismissed = true
                        return .handled
                    }
                    .onDisappear { lookup?.cancel() }
                if loading { ProgressView().controlSize(.small) }
            }
            if showing {
                SocialSuggestionList(items: places, selected: selected, footer: footer, label: "Podpowiedzi miejsc",
                                     onPick: pick, onHover: { selected = $0 }) { place in
                    SocialPlaceRow(place: place)
                }
            }
        }
    }

    private func move(_ step: Int) -> KeyPress.Result {
        guard showing, !places.isEmpty else { return .ignored }
        selected = (selected + step + places.count) % places.count
        return .handled
    }

    private func accept() -> KeyPress.Result {
        guard showing, places.indices.contains(selected) else { return .ignored }
        pick(places[selected])
        return .handled
    }

    private func pick(_ place: SocialPlaceSuggestion) {
        lookup?.cancel()
        text = ""
        reply = nil
        dismissed = true
        if place.needsPage {
            pageText = ""
            accountText = ""
            linking = place
            return
        }
        Task { _ = await onPick(place, nil) }
    }

    /// Lista marki od razu po wejściu w pole, dalej zapytanie po krótkiej przerwie w pisaniu (400 ms).
    private func find() {
        lookup?.cancel()
        guard focused else { return }
        let current = query
        lookup = Task {
            if !current.isEmpty { try? await Task.sleep(for: .milliseconds(400)) }
            guard !Task.isCancelled else { return }
            loading = true
            defer { loading = false }
            do {
                let result = try await search(current)
                guard !Task.isCancelled, query == current else { return }
                reply = result
                failure = nil
                selected = 0
            } catch {
                guard !Task.isCancelled, query == current else { return }
                reply = nil
                failure = (error as? NativeFailure)?.message ?? "Nie udało się wyszukać miejsca."
            }
        }
    }
}

/// Wiersz miejsca: nazwa, adres, ostrzeżenie o stronie bez adresu, skąd jest miejsce.
@MainActor private struct SocialPlaceRow: View {
    let place: SocialPlaceSuggestion
    @Environment(\.crmTheme) private var theme

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "mappin.and.ellipse").foregroundStyle(theme.accent).frame(width: 18)
            VStack(alignment: .leading, spacing: 1) {
                Text(place.name).lineLimit(1)
                if !place.address.isEmpty { Text(place.address).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            }
            Spacer(minLength: 6)
            if place.hasLocation == false {
                Image(systemName: "exclamationmark.triangle").foregroundStyle(.orange)
                    .help("Strona bez adresu — Instagram nie przyjmie lokalizacji (Facebook tak)")
            }
            Text(place.sourceLabel).font(.caption2).foregroundStyle(theme.accent)
                .padding(.horizontal, 6).padding(.vertical, 2)
                .overlay(Capsule().stroke(theme.accent.opacity(0.35)))
        }
    }
}

/// Podpowiedzi @kont do opisu posta: gdy opis kończy się wzmianką „@ko…”, pod polem pojawiają się pasujące konta — klik
/// wstawia „@konto ” w miejsce wzmianki.
@MainActor struct SocialMentionBar: View {
    @Binding var text: String
    let search: (_ query: String, _ lookup: Bool) async -> SocialAccountSearchReply?
    @State private var accounts: [SocialAccountSuggestion] = []
    @Environment(\.crmTheme) private var theme

    private var query: String? { SocialTagText.trailingMention(text)?.query }

    var body: some View {
        Group {
            if query != nil, !accounts.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(accounts) { account in
                            Button {
                                text = SocialTagText.insertTrailingMention(text, username: account.username)
                            } label: {
                                HStack(spacing: 5) {
                                    if account.pictureUrl != nil {
                                        SocialImageView(url: account.pictureUrl).frame(width: 18, height: 18).clipShape(Circle())
                                    }
                                    Text("@\(account.username)").font(.callout)
                                }
                                .padding(.horizontal, 8).padding(.vertical, 4)
                                .background(Capsule().fill(theme.accent.opacity(0.12)))
                            }
                            .buttonStyle(.plain)
                            .help(account.details.isEmpty ? account.sourceLabel : "\(account.details) · \(account.sourceLabel)")
                        }
                    }
                }
                .accessibilityLabel("Podpowiedzi kont Instagram")
            }
        }
        .task(id: query) {
            guard let query else { accounts = []; return }
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            let check = query.count >= 3
            let result = await search(query, check)
            guard !Task.isCancelled else { return }
            accounts = result?.accounts ?? []
        }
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
