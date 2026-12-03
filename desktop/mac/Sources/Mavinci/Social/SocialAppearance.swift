import Foundation
import SwiftUI
import UniformTypeIdentifiers

// MARK: Social media → „Wygląd marki” (u341) — 1:1 z CRM (`SocialAppearanceSection.tsx`): konta marki z Meta (nazwa i zdjęcie
// profilowe — te same w podglądach postów), zdjęcie profilowe marki (podglądy, zdjęcie strony Facebook na żądanie, ikona strony
// www) i link do strony www marki (tytuł i opis strony głównej, miniaturka og:image, ikona strony) z podglądem po wklejeniu.
// API — `src/lib/social/socialAppearance.server.ts`.

struct SocialBrandProfile: Codable, Hashable {
    var name: String
    var username: String?
    var pictureUrl: String?
    var link: String?
}

/// Dane kont marki do podglądów postów i zdjęcie profilowe marki z ustawień.
struct SocialBrandAppearance: Codable, Hashable {
    var profileImageUrl: String?
    var profileIconUrl: String?
    var facebook: SocialBrandProfile?
    var instagram: SocialBrandProfile?
}

struct SocialSiteShareDefaults: Codable, Hashable {
    var title: String
    var description: String
    var imageUrl: String
    var iconUrl: String
}

/// Link do strony www marki: tytuł i opis strony głównej, miniaturka (og:image) i ikona strony (favicon).
struct SocialSiteShare: Codable, Hashable {
    var url: String
    var host: String
    var title: String
    var description: String
    var imageUrl: String?
    var iconUrl: String?
    var defaults: SocialSiteShareDefaults
    var updatedAt: String?
}

struct SocialBrandSettings: Codable, Hashable {
    var profileImageUrl: String?
    var profileIconUrl: String?
    var facebook: SocialBrandProfile?
    var instagram: SocialBrandProfile?
    var site: SocialSiteShare?
    var canEditSite: Bool
    var canSetFacebookPicture: Bool
    var metaConnected: Bool

    var appearance: SocialBrandAppearance {
        SocialBrandAppearance(profileImageUrl: profileImageUrl, profileIconUrl: profileIconUrl, facebook: facebook, instagram: instagram)
    }
}

struct SocialLinkRefresh: Codable, Hashable {
    var status: String
    var error: String?

    /// Dopisek do komunikatu po zapisie: czy Facebook już odczytał nowy podgląd linku.
    var note: String {
        switch status {
        case "refreshed": return " Facebook odczytał już nowy podgląd linku."
        case "failed": return " Facebook nie odczytał jeszcze nowego podglądu (\(error ?? "błąd Meta")) — zrobi to przy następnym udostępnieniu."
        default: return " Facebook pobierze nowy podgląd linku przy następnym udostępnieniu (najpóźniej do 30 dni)."
        }
    }
}

struct SocialAppearanceReply: Decodable {
    let appearance: SocialBrandSettings
    let linkRefresh: SocialLinkRefresh?
}

struct SocialBrandImageReply: Decodable, Hashable {
    let imageUrl: String
    let iconUrl: String?
}

extension SocialStore {
    /// Wygląd marki (op=appearance); `refresh` — dane kont pobrane z Meta od nowa.
    func appearance(refresh: Bool = false) async -> SocialBrandSettings? {
        guard let api, let companyID = home?.company.id else { return nil }
        var query = ["op": "appearance", "company": companyID]
        if refresh { query["refresh"] = "1" }
        do {
            if refresh, let workspace {
                return try await workspace.withPending("Pobieram dane kont z Meta…") {
                    try JSONDecoder().decode(SocialBrandSettings.self, from: try await api.get("/social", query: query))
                }
            }
            return try JSONDecoder().decode(SocialBrandSettings.self, from: try await api.get("/social", query: query))
        } catch {
            workspace?.error = failureText(error, "Nie udało się pobrać wyglądu marki.")
            return nil
        }
    }

    /// Zdjęcie profilowe (`profile` → kwadrat i ikona) albo miniaturka linku (`share` → 1200 × 630) — adresy do zapisu.
    func uploadBrandImage(kind: String, file: URL) async -> SocialBrandImageReply? {
        guard let api, let workspace, let companyID = home?.company.id else { return nil }
        guard workspace.canWrite else { workspace.error = "Zapis wymaga połączenia z serwerem CRM."; return nil }
        do {
            return try await workspace.withPending(kind == "profile" ? "Przygotowuję zdjęcie profilowe…" : "Przygotowuję miniaturkę linku…") {
                let (bytes, mime) = try await Task.detached(priority: .userInitiated) { try SocialStore.prepare(file) }.value
                let base = api.base.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                guard let url = URL(string: base + "/bridge/native/v1/social?op=brandImage&company=\(companyID)&kind=\(kind)") else {
                    throw AppError.configuration
                }
                var request = URLRequest(url: url)
                request.httpMethod = "POST"
                request.timeoutInterval = 180
                request.setValue(mime, forHTTPHeaderField: "Content-Type")
                request.setValue("application/json", forHTTPHeaderField: "Accept")
                request.setValue("mac", forHTTPHeaderField: "X-Mavinci-Client")
                request.setValue("Bearer \(try await api.backend.token())", forHTTPHeaderField: "Authorization")
                let (body, response) = try await URLSession.shared.upload(for: request, from: bytes)
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                if status == 401 { throw AppError.unauthorized }
                guard (200..<300).contains(status) else {
                    let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
                    throw NativeFailure(status: status, message: object?["error"] as? String ?? "Nie udało się zapisać obrazu.", fieldErrors: [:])
                }
                return try JSONDecoder().decode(SocialBrandImageReply.self, from: body)
            }
        } catch {
            workspace.error = failureText(error, "Nie udało się zapisać obrazu.")
            return nil
        }
    }

    /// Zdjęcie profilowe marki (`nil` — usunięcie); `applyToSite` — także ikona strony www.
    func saveBrandProfile(_ image: SocialBrandImageReply?, applyToSite: Bool) async -> SocialBrandSettings? {
        guard let companyID = home?.company.id else { return nil }
        let body: [String: JSONValue] = [
            "companyId": .string(companyID),
            "imageUrl": image.map { JSONValue.string($0.imageUrl) } ?? .null,
            "iconUrl": image?.iconUrl.map { JSONValue.string($0) } ?? .null,
            "applyToSite": .bool(applyToSite && image != nil),
        ]
        guard let data = await run("Zapisuję zdjęcie profilowe", "brandProfile", body, success: nil),
              let reply = try? JSONDecoder().decode(SocialAppearanceReply.self, from: data) else { return nil }
        applyAppearance(reply.appearance.appearance, companyID: companyID)
        if image == nil {
            workspace?.succeed("Usunięto zdjęcie profilowe marki")
        } else if applyToSite, let site = reply.appearance.site {
            workspace?.succeed("Zapisano zdjęcie profilowe marki i ikonę strony \(site.host)." + (reply.linkRefresh?.note ?? ""))
        } else {
            workspace?.succeed("Zapisano zdjęcie profilowe marki")
        }
        return reply.appearance
    }

    /// Zdjęcie profilowe marki jako zdjęcie strony Facebook.
    func setFacebookPicture() async -> SocialBrandSettings? {
        guard let companyID = home?.company.id else { return nil }
        guard let data = await run("Ustawiam zdjęcie na Facebooku", "facebookPicture", ["companyId": .string(companyID)],
                                   success: "Zdjęcie profilowe strony na Facebooku zmienione"),
              let reply = try? JSONDecoder().decode(SocialAppearanceReply.self, from: data) else { return nil }
        applyAppearance(reply.appearance.appearance, companyID: companyID)
        return reply.appearance
    }

    /// Link do strony www: tytuł, opis, miniaturka i ikona (puste — wartości domyślne strony).
    func saveSiteShare(title: String, description: String, imageUrl: String?, iconUrl: String?) async -> SocialBrandSettings? {
        guard let companyID = home?.company.id else { return nil }
        let body: [String: JSONValue] = [
            "companyId": .string(companyID), "title": .string(title), "description": .string(description),
            "imageUrl": imageUrl.map { JSONValue.string($0) } ?? .null, "iconUrl": iconUrl.map { JSONValue.string($0) } ?? .null,
        ]
        guard let data = await run("Zapisuję link do strony", "siteShare", body, success: nil),
              let reply = try? JSONDecoder().decode(SocialAppearanceReply.self, from: data) else { return nil }
        workspace?.succeed("Zapisano wygląd linku do strony." + (reply.linkRefresh?.note ?? ""))
        return reply.appearance
    }
}

/// Konto marki z Meta: zdjęcie profilowe, nazwa i @nazwa użytkownika.
private struct SocialAccountRow: View {
    let symbol: String
    let label: String
    let profile: SocialBrandProfile?
    let fallback: String
    var body: some View {
        HStack(spacing: 10) {
            ZStack {
                Circle().fill(Color.primary.opacity(0.08))
                if let picture = profile?.pictureUrl {
                    SocialImageView(url: picture, contentMode: .fill).clipShape(Circle())
                } else {
                    Image(systemName: symbol).foregroundStyle(.secondary)
                }
            }
            .frame(width: 40, height: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption).foregroundStyle(.secondary)
                if let profile {
                    Text(accountText(profile)).lineLimit(1)
                } else {
                    Text(fallback).foregroundStyle(.secondary)
                }
            }
            Spacer()
            if let link = profile?.link, let url = URL(string: link) { Link("Otwórz", destination: url).font(.caption) }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.05)))
    }

    private func accountText(_ profile: SocialBrandProfile) -> String {
        guard let username = profile.username, username != profile.name else { return profile.name }
        return "\(profile.name) · @\(username)"
    }
}

@MainActor struct SocialAppearanceSection: View {
    @ObservedObject var store: SocialStore
    @State private var data: SocialBrandSettings?
    @State private var pendingProfile: SocialBrandImageReply?
    @State private var applyToSite = true
    @State private var title = ""
    @State private var summary = ""
    @State private var shareURL: String?
    @State private var iconURL: String?
    @State private var siteDirty = false
    @State private var confirmFacebook = false
    @State private var pickProfile = false
    @State private var pickShare = false

    private static let imageTypes: [UTType] = [.jpeg, .png, .webP, .heic, .tiff]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Wygląd marki").font(.headline)
                Spacer()
                if data?.metaConnected == true {
                    Button { Task { if let next = await store.appearance(refresh: true) { apply(next) } } } label: {
                        Label("Odśwież z Meta", systemImage: "arrow.clockwise")
                    }
                }
            }
            if let data {
                Text("Nazwy i zdjęcia kont z Facebooka i Instagrama — takie same widać w podglądach postów. Bez połączenia z Meta podglądy pokazują zdjęcie profilowe marki z ustawień.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    SocialAccountRow(symbol: "f.circle", label: "Strona Facebook", profile: data.facebook,
                                     fallback: data.metaConnected ? "Meta nie podała danych strony" : "Meta niepołączona")
                    SocialAccountRow(symbol: "camera", label: "Profil Instagram", profile: data.instagram,
                                     fallback: data.metaConnected ? "Brak połączonego konta Instagram" : "Meta niepołączona")
                }
                profileBlock(data)
                if let site = data.site { siteBlock(data, site) }
            } else {
                Text("Wczytuję wygląd marki…").font(.callout).foregroundStyle(.secondary)
            }
        }
        .task(id: store.home?.company.id) {
            if let next = await store.appearance() { apply(next) }
        }
        .confirmationDialog("Zmienić zdjęcie profilowe strony na Facebooku?", isPresented: $confirmFacebook) {
            Button("Ustaw na Facebooku") { Task { if let next = await store.setFacebookPicture() { apply(next) } } }
            Button("Anuluj", role: .cancel) {}
        } message: {
            Text("Zdjęcie profilowe marki zostanie ustawione jako zdjęcie strony „\(data?.facebook?.name ?? "marki")” na Facebooku — zobaczą je wszyscy odwiedzający. Facebook może opublikować o tym informację na stronie.")
        }
    }

    private func apply(_ next: SocialBrandSettings) {
        data = next
        pendingProfile = nil
        if let site = next.site {
            title = site.title
            summary = site.description
            shareURL = site.imageUrl
            iconURL = site.iconUrl
        }
        siteDirty = false
    }

    // MARK: Zdjęcie profilowe marki
    private func profileBlock(_ data: SocialBrandSettings) -> some View {
        let shown = pendingProfile?.imageUrl ?? data.profileImageUrl
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("Zdjęcie profilowe marki").font(.subheadline)
                Text("kwadrat, najlepiej co najmniej 1080 × 1080 px").font(.caption).foregroundStyle(.secondary)
            }
            HStack(alignment: .center, spacing: 14) {
                ZStack {
                    Circle().fill(Color.primary.opacity(0.08))
                    if let shown { SocialImageView(url: shown, contentMode: .fill).clipShape(Circle()) }
                    else { Image(systemName: "photo.badge.plus").font(.title2).foregroundStyle(.secondary) }
                }
                .frame(width: 84, height: 84)
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Button(shown == nil ? "Wybierz zdjęcie…" : "Zmień zdjęcie…") { pickProfile = true }
                        if let pendingProfile {
                            Button("Zapisz zdjęcie") {
                                let siteToo = applyToSite && data.site != nil && data.canEditSite
                                Task { if let next = await store.saveBrandProfile(pendingProfile, applyToSite: siteToo) { apply(next) } }
                            }
                            .buttonStyle(.borderedProminent)
                            Button("Anuluj") { self.pendingProfile = nil }
                        } else if data.profileImageUrl != nil {
                            if data.canSetFacebookPicture { Button("Ustaw na Facebooku") { confirmFacebook = true } }
                            Button("Usuń") { Task { if let next = await store.saveBrandProfile(nil, applyToSite: false) { apply(next) } } }
                        }
                    }
                    if pendingProfile != nil, let site = data.site, data.canEditSite {
                        Toggle("Użyj też jako ikony strony \(site.host) (favicon, ikona na telefonie)", isOn: $applyToSite)
                    }
                }
            }
            Text("Instagram nie pozwala zmienić zdjęcia profilowego ani opisu profilu z zewnętrznych aplikacji — zmienisz je w aplikacji Instagram (Edytuj profil). Nazwę strony Facebook zmienia się w ustawieniach strony na Facebooku (Meta ją weryfikuje).")
                .font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.05)))
        .fileImporter(isPresented: $pickProfile, allowedContentTypes: Self.imageTypes) { result in
            guard case .success(let url) = result else { return }
            Task { if let image = await store.uploadBrandImage(kind: "profile", file: url) { pendingProfile = image } }
        }
    }

    // MARK: Link do strony www
    private func siteBlock(_ data: SocialBrandSettings, _ site: SocialSiteShare) -> some View {
        let editable = data.canEditSite
        let previewTitle = title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? site.defaults.title : title
        let previewSummary = summary.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? site.defaults.description : summary
        let previewImage = shareURL ?? site.defaults.imageUrl
        let previewIcon = iconURL ?? site.defaults.iconUrl
        return VStack(alignment: .leading, spacing: 8) {
            Label("Link do strony \(site.host)", systemImage: "globe").font(.subheadline)
            Text("Tak wygląda link do strony po wklejeniu na Facebooku, w Messengerze, WhatsAppie czy LinkedIn. Tytuł i opis to też tytuł i opis strony głównej w Google. Miniaturka jest też domyślna dla podstron bez własnej.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if !editable {
                Text("Zmiana wymaga uprawnienia do edycji strony www.").font(.caption).foregroundStyle(.orange)
            }
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Tytuł (\(title.count)/60 widoczne w Google)").font(.caption).foregroundStyle(.secondary)
                    TextField(site.defaults.title, text: Binding(get: { title }, set: { title = String($0.prefix(120)); siteDirty = true }))
                        .textFieldStyle(.roundedBorder).disabled(!editable)
                    Text("Opis (\(summary.count)/155 widoczne w Google)").font(.caption).foregroundStyle(.secondary)
                    TextField(site.defaults.description, text: Binding(get: { summary }, set: { summary = String($0.prefix(300)); siteDirty = true }), axis: .vertical)
                        .lineLimit(3...5).textFieldStyle(.roundedBorder).disabled(!editable)
                    Text("Miniaturka linku — 1200 × 630 px, kadr ze środka zdjęcia").font(.caption).foregroundStyle(.secondary)
                    HStack {
                        Button("Wybierz miniaturkę…") { pickShare = true }.disabled(!editable)
                        if shareURL != nil { Button("Domyślna") { shareURL = nil; siteDirty = true }.disabled(!editable) }
                    }
                    Text("Ikona strony (favicon)").font(.caption).foregroundStyle(.secondary)
                    HStack {
                        SocialImageView(url: previewIcon, contentMode: .fit)
                            .frame(width: 28, height: 28).padding(4)
                            .background(RoundedRectangle(cornerRadius: 6).fill(Color.white))
                        if let icon = data.profileIconUrl, iconURL != icon {
                            Button("Zdjęcie profilowe marki") { iconURL = icon; siteDirty = true }.disabled(!editable)
                        }
                        if iconURL != nil { Button("Domyślna") { iconURL = nil; siteDirty = true }.disabled(!editable) }
                    }
                    if editable {
                        Button("Zapisz link do strony") {
                            Task {
                                if let next = await store.saveSiteShare(title: title, description: summary, imageUrl: shareURL, iconUrl: iconURL) { apply(next) }
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(!siteDirty)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                linkPreview(host: site.host, title: previewTitle, summary: previewSummary, image: previewImage, icon: previewIcon)
            }
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.05)))
        .fileImporter(isPresented: $pickShare, allowedContentTypes: Self.imageTypes) { result in
            guard case .success(let url) = result else { return }
            Task {
                if let image = await store.uploadBrandImage(kind: "share", file: url) {
                    shareURL = image.imageUrl
                    siteDirty = true
                }
            }
        }
    }

    /// Podgląd linku jak na Facebooku: miniaturka 1,91 : 1, domena, tytuł i opis.
    private func linkPreview(host: String, title: String, summary: String, image: String, icon: String) -> some View {
        let width: Double = 300
        return VStack(alignment: .leading, spacing: 0) {
            SocialImageView(url: image, contentMode: .fill)
                .frame(width: width, height: width / 1.91)
                .clipped()
                .background(Color(white: 0.9))
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    SocialImageView(url: icon, contentMode: .fit).frame(width: 12, height: 12)
                    Text(host.uppercased()).font(.caption2)
                }
                .foregroundStyle(Color(white: 0.4))
                Text(title).font(.callout.weight(.semibold)).lineLimit(2)
                Text(summary).font(.caption).foregroundStyle(Color(white: 0.4)).lineLimit(1)
            }
            .foregroundStyle(Color.black)
            .padding(8)
            .frame(width: width, alignment: .leading)
            .background(Color(white: 0.94))
        }
        .frame(width: width)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.black.opacity(0.1)))
    }
}
