import SwiftUI
import UniformTypeIdentifiers

/// Zdjęcie pracownika i dwa kadry — 1:1 z `AvatarEditorModal` w CRM: awatar (kółko w CRM, na Macu i w telefonie) oraz karta na
/// stronie (/zespół — kwadrat, strona główna — 3:4; jeden kadr dla obu). Przeciągnij zdjęcie w podglądzie, ustaw powiększenie,
/// „Wybierz zdjęcie…” albo plik upuszczony z Findera na okno. Kadr w % rozmiaru zdjęcia (`translate(posX%, posY%) scale()`), tak jak czytają go CRM, Mac, telefon i strona.
@MainActor struct EmployeePhotoSheet: View {
    @ObservedObject var store: TeamStore
    let member: TeamMember
    @EnvironmentObject private var state: Workspace
    @Environment(\.dismiss) private var dismiss
    @Environment(\.crmTheme) private var theme
    @State private var image: NSImage?
    @State private var upload: Data?
    @State private var avatar = AvatarCrop(x: 0, y: 0, scale: 1, fit: "cover")
    @State private var site = AvatarCrop(x: 0, y: 0, scale: 1, fit: "cover")
    @State private var target: Target = .avatar
    @State private var legacy = false
    @State private var importing = false
    @State private var saving = false
    @State private var dragStart: AvatarCrop?
    /// Plik przeciągany z Findera nad okno (podświetlenie „Upuść zdjęcie”).
    @State private var dropTargeted = false

    enum Target: Hashable { case avatar, site }

    static let defaultFrame = AvatarCrop(x: 0, y: 0, scale: 1, fit: "cover")
    /// `PHOTO_FRAME_POS_LIMIT`, `PHOTO_FRAME_SCALE_MIN/MAX` z `TeamCardPhoto.tsx`.
    private static let limit = 50.0
    private static let scaleRange = 0.5...3.0

    /// `readPhotoFrame`: kadr spoza zakresu edytora (np. piksele ze starego edytora) zastępuje domyślny.
    private static func read(_ crop: AvatarCrop?) -> (frame: AvatarCrop, legacy: Bool) {
        guard let crop else { return (defaultFrame, false) }
        let valid = abs(crop.x) <= limit && abs(crop.y) <= limit && scaleRange.contains(crop.scale)
        return valid ? (AvatarCrop(x: crop.x, y: crop.y, scale: crop.scale, fit: "cover"), false) : (defaultFrame, true)
    }
    /// Przesunięcie do 0,5% i w granicach ±50%.
    private static func clamp(_ value: Double) -> Double { (min(limit, max(-limit, value)) * 2).rounded() / 2 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Zdjęcie pracownika").font(.title3)
                    Text("Przeciągnij zdjęcie w podglądzie, aby ustawić kadr. Awatar i karta na stronie mają osobne kadry. Nowe zdjęcie możesz upuścić na to okno.")
                        .font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
            }
            .padding(18)
            Divider()
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .top, spacing: 28) {
                    previewBlock("Awatar — CRM, Mac, telefon", .avatar) {
                        preview(avatar, size: CGSize(width: 200, height: 200), circle: true, which: .avatar)
                    }
                    previewBlock("Strona /zespół", .site) {
                        preview(site, size: CGSize(width: 220, height: 220), circle: false, which: .site)
                    }
                    previewBlock("Strona główna", .site) {
                        preview(site, size: CGSize(width: 165, height: 220), circle: false, which: .site)
                    }
                }
                HStack(spacing: 12) {
                    Text(target == .avatar ? "Powiększenie awatara" : "Powiększenie na stronie").font(.callout).frame(width: 180, alignment: .leading)
                    Slider(value: scaleBinding, in: Self.scaleRange, step: 0.05).frame(width: 280).disabled(image == nil || saving)
                    Text(String(format: "%.2f×", current.scale)).monospacedDigit().foregroundStyle(.secondary)
                    Button("Przywróć kadr") { set(Self.defaultFrame) }.disabled(image == nil || saving)
                }
                if legacy {
                    Label("Zapisany kadr był w starym formacie (piksele) — ustaw go ponownie i zapisz.", systemImage: "exclamationmark.triangle")
                        .font(.caption).foregroundStyle(.orange)
                }
                if !member.showOnWebsite {
                    Text("Pracownik nie jest teraz widoczny na stronie — kadr karty zapisze się na później („Widoczność na stronie” w Przeglądzie).")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .padding(18)
            Divider()
            HStack {
                Button(image == nil ? "Wybierz zdjęcie…" : "Zmień zdjęcie…", systemImage: "photo") { importing = true }.disabled(saving)
                Text("JPG, PNG, WebP albo HEIC — wybierz albo przeciągnij z Findera; zdjęcie zmniejszy się przed wysłaniem.").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Anuluj") { dismiss() }.keyboardShortcut(.cancelAction).disabled(saving)
                Button { Task { await save() } } label: { Label(saving ? "Zapisywanie…" : "Zapisz", systemImage: "checkmark") }
                    .buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction).disabled(saving || image == nil)
            }
            .padding(14)
        }
        .frame(width: 760)
        .overlay { if dropTargeted && !saving { dropHint } }
        .overlay { if saving { PendingOverlay(text: upload == nil ? "Zapisywanie kadru…" : "Wysyłanie zdjęcia…") } }
        // Plik z Findera upuszczony gdziekolwiek na okno — jak „Wybierz zdjęcie…” (przesuwanie kadru w podglądzie to gest myszy, nie przeciąganie pliku).
        .onDrop(of: [.fileURL], isTargeted: $dropTargeted) { providers in
            guard !saving, let provider = providers.first else { return false }
            _ = provider.loadObject(ofClass: URL.self) { url, _ in
                if let url { Task { @MainActor in choose(url) } }
            }
            return true
        }
        .task {
            let avatarRead = Self.read(member.avatar)
            let siteRead = member.site == nil ? avatarRead : Self.read(member.site)
            avatar = avatarRead.frame
            site = siteRead.frame
            legacy = avatarRead.legacy || siteRead.legacy
            if upload == nil { image = await AvatarCache.shared.image(for: member.avatarUrl) }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.jpeg, .png, .webP, .heic]) { result in
            if case .success(let url) = result { choose(url) }
        }
    }

    private var current: AvatarCrop { target == .avatar ? avatar : site }
    private var scaleBinding: Binding<Double> {
        Binding(get: { current.scale }, set: { value in
            var next = current
            next.scale = (value * 100).rounded() / 100
            set(next)
        })
    }
    private func set(_ frame: AvatarCrop) {
        if target == .avatar { avatar = frame } else { site = frame }
    }

    private func previewBlock<Content: View>(_ title: String, _ which: Target, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.caption).foregroundStyle(target == which ? theme.accent : Color.secondary)
            content()
        }
    }

    private func preview(_ crop: AvatarCrop, size: CGSize, circle: Bool, which: Target) -> some View {
        let shape = circle ? AnyShape(Circle()) : AnyShape(RoundedRectangle(cornerRadius: 14))
        return ZStack(alignment: .bottomLeading) {
            Rectangle().fill(Color.primary.opacity(0.06))
            if let image {
                Image(nsImage: image).resizable().aspectRatio(contentMode: .fill)
                    .frame(width: size.width, height: size.height)
                    .scaleEffect(CGFloat(crop.scale))
                    .offset(x: CGFloat(crop.x) / 100 * size.width, y: CGFloat(crop.y) / 100 * size.height)
            } else {
                Image(systemName: "person.crop.square").font(.system(size: 44)).foregroundStyle(.tertiary)
                    .frame(width: size.width, height: size.height)
            }
            if !circle {
                // Podpis jak na karcie strony (gradient, imię i stanowisko).
                LinearGradient(colors: [Color.black.opacity(0.75), .clear], startPoint: .bottom, endPoint: .center)
                VStack(alignment: .leading, spacing: 1) {
                    Text(member.fullName).font(.callout.weight(.semibold)).foregroundStyle(.white)
                    if !member.occupation.isEmpty { Text(member.occupation).font(.caption2).foregroundStyle(theme.accent) }
                }
                .padding(10)
            }
        }
        .frame(width: size.width, height: size.height)
        .clipShape(shape)
        .overlay(shape.stroke(target == which ? theme.accent : Color.primary.opacity(0.15), lineWidth: target == which ? 2 : 1))
        .contentShape(shape)
        .onTapGesture { target = which }
        .gesture(
            DragGesture(minimumDistance: 1)
                .onChanged { value in
                    guard image != nil, !saving else { return }
                    if dragStart == nil { target = which; dragStart = which == .avatar ? avatar : site }
                    guard let start = dragStart else { return }
                    let dx = Double(value.translation.width / size.width) * 100
                    let dy = Double(value.translation.height / size.height) * 100
                    var next = start
                    next.x = Self.clamp(start.x + dx)
                    next.y = Self.clamp(start.y + dy)
                    set(next)
                }
                .onEnded { _ in dragStart = nil }
        )
        .help(image == nil ? "Najpierw wybierz zdjęcie" : "Przeciągnij, aby ustawić kadr")
    }

    private var dropHint: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 12).fill(.regularMaterial)
            RoundedRectangle(cornerRadius: 12).strokeBorder(theme.accent, style: StrokeStyle(lineWidth: 2, dash: [8, 6]))
            VStack(spacing: 8) {
                Image(systemName: "photo.badge.plus").font(.system(size: 36)).foregroundStyle(theme.accent)
                Text("Upuść zdjęcie, aby je wczytać").font(.headline)
                Text("JPG, PNG, WebP albo HEIC").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(8)
        .allowsHitTesting(false)
    }

    private func choose(_ url: URL) {
        guard let data = ImageJPEG.from(url, maxSide: 2000), let picked = NSImage(data: data) else {
            state.error = "Nie udało się odczytać zdjęcia. Wybierz plik JPG, PNG, WebP albo HEIC."
            return
        }
        guard data.count <= 10 * 1024 * 1024 else {
            state.error = "Zdjęcie jest za duże nawet po zmniejszeniu — wybierz inny plik."
            return
        }
        // Nowe zdjęcie — stare kadry go nie dotyczą.
        upload = data
        image = picked
        avatar = Self.defaultFrame
        site = Self.defaultFrame
        legacy = false
        target = .avatar
    }

    private func save() async {
        guard image != nil, !saving else { return }
        saving = true
        defer { saving = false }
        do {
            try await store.savePhoto(member, image: upload, avatar: avatar, site: site)
            dismiss()
        } catch {
            state.error = store.failureText(error, "Nie udało się zapisać zdjęcia.")
        }
    }
}
