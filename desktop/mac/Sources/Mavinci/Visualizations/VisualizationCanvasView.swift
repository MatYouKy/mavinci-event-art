import AppKit
import AVFoundation
import Combine
import SceneKit
import SwiftUI

// Scena wizualizacji w 3D na Macu (SceneKit; jak `VisualizationCanvas` w CRM, który rysuje to samo w WebGL): sala z rzutu
// obiektu (ściany, ściany przesuwne, podłoga części sal, linie rzutu) albo z wymiarów sali, siatka 1 m, elementy sceny jako
// bryły (`SceneGeometry.solids`). Cztery widoki tej samej sceny: 3D (perspektywa), Z góry (rzut), Przód (od widowni), Bok.
// Element: pierwsze kliknięcie zaznacza (element w grupie — całą najwyższą grupę), przeciągnięcie zaznaczonego przesuwa całe
// zaznaczenie (co 5 cm, z Option — dowolnie; z przodu i z boku także wysokość), Command + przeciągnięcie zaznaczonego obraca (co 15°,
// z Shift — co 1°; kilka elementów — wokół środka zaznaczenia). Command / Shift + kliknięcie dodaje albo odejmuje element, dwuklik
// zaznacza sam element z grupy, prawy przycisk (bez przeciągania) otwiera menu: grupowanie, wyrównanie, rozmieszczanie, powielanie. Przy przesuwaniu element
// przyciąga się do osi symetrii, a głośnik frontem do linii głośników. Warstwy: oś symetrii, pierścienie przejść wokół
// stołów (kolizje na czerwono), pokrycie głośników (oś i krawędzie do wysokości uszu). Pod kursorem — położenie w metrach. Tło: w 3D przeciągnięcie obraca widok, prawy przycisk albo
// Shift — przesuwa; w rzutach przeciągnięcie przesuwa. Gładzik: dwa palce — przesuwanie, szczypanie (albo Option + dwa
// palce) — przybliżanie; kółko myszy — przybliżanie. Klawisze: Delete — usuń (z pytaniem), strzałki — przesuń o 10 cm (z Shift
// o 1 m), R / Shift+R — obróć o 15°, PageUp / PageDown — wyżej / niżej o 10 cm, ⌘G / ⇧⌘G — grupuj / rozgrupuj, ⌘D — powiel,
// ⌘A — zaznacz wszystko, Esc — bez zaznaczenia. Ostatni widok zostaje w ustawieniach.
// Element z palety można upuścić na scenę; dekoracje i inny sprzęt stają na stołach, bufetach i scenie, okna i drzwi
// przyciągają się do ścian (z Option — bez przyciągania). Kształt sali bez rzutu: narożniki (złote) do przeciągania,
// kliknięcie środka ściany (biały punkt) dodaje narożnik, Option + kliknięcie narożnika go usuwa. Grafika (plik z dysku)
// upuszczona na ekran LED, telewizor albo ściankę ląduje na ich froncie; linia odniesienia (ściana) — z wymiarem do
// zaznaczonego elementu i odległością pod kursorem (od u398).
// „Światła” (u413, `VisualizationLights.swift`): sala przygaszona, urządzenia świecą (kolor, jasność, kąt, kierunek głowicy) —
// reflektory na bryłach, plamy na podłodze i ścianach, snopy w dymie, świecące soczewki z poświatą; zmiany widać od razu.
// Widok „Gość” (u413): oczami człowieka na wysokości 1,65 m — W/S albo strzałki ↑/↓ przód i tył, A/D w bok, ←/→ obrót,
// przeciągnięcie — rozglądanie się, kółko / dwa palce — krok, dwuklik w podłogę — przejście tam.

enum SceneViewMode: String, CaseIterable, Identifiable {
    case perspective, top, front, side, walk
    var id: String { rawValue }
    var label: String {
        switch self {
        case .perspective: return "3D"
        case .top: return "2D"
        case .front: return "Przód"
        case .side: return "Bok"
        case .walk: return "Gość"
        }
    }
}

// MARK: Skróty widoku (u440)

/// Skrót: klawisze albo gest i co robi.
struct SceneShortcutRow: Hashable {
    let keys: String
    let text: String
}

/// Grupa skrótów (elementy, sala, widok, klawiatura).
struct SceneShortcutGroup: Hashable {
    let title: String
    let rows: [SceneShortcutRow]
}

/// Skróty myszy, gładzika i klawiatury bieżącego widoku (u440, jak `sceneShortcuts.ts` w CRM) — pod przyciskiem „Skróty”
/// w lewym dolnym rogu zamiast stałego paska podpowiedzi; na widoku zostają tylko podpowiedzi chwilowe.
enum SceneShortcuts {
    private static func row(_ keys: String, _ text: String) -> SceneShortcutRow { SceneShortcutRow(keys: keys, text: text) }

    static let walk: [SceneShortcutRow] = [
        row("W / S albo ↑ / ↓", "przód i tył"), row("A / D", "w bok"), row("← / →", "obrót"), row("⇧", "szybciej"),
        row("Q / E", "niżej / wyżej (do podłogi)"), row("⌥ + przewijanie", "niżej / wyżej"),
        row("Przeciągnij", "rozglądaj się"), row("Kółko albo dwa palce", "krok"), row("Dwuklik w podłogę", "przejdź tam"),
    ]
    static let select: [SceneShortcutRow] = [
        row("Klik", "zaznacz (grupę w całości)"), row("Przeciągnij zaznaczone", "przesuń"), row("⌥ + przeciągnij zaznaczone", "kopia"),
        row("⌘ / ⇧ + klik", "dodaj do zaznaczenia"), row("⌘ + przeciągnij zaznaczone", "obróć"), row("Dwuklik", "element w grupie"),
        row("Prawy przycisk", "menu"),
    ]
    static let selectSide: [SceneShortcutRow] = [
        row("Klik", "zaznacz"), row("Przeciągnij zaznaczone", "przesuń i zmień wysokość"), row("⌥ + przeciągnij zaznaczone", "kopia"),
        row("⌘ / ⇧ + klik", "dodaj do zaznaczenia"), row("Prawy przycisk", "menu"),
    ]
    static let keys: [SceneShortcutRow] = [
        row("⌘S", "zapisz"), row("⌘Z", "cofnij (z ⇧ — ponów)"), row("⌘A", "zaznacz wszystko w trybie"), row("⌘D", "powiel zaznaczone"),
        row("⌘G", "grupuj (z ⇧ — rozgrupuj), w aranżacji"), row("⌫ / ⌦", "usuń zaznaczone"),
        row("Strzałki", "przesuń o 10 cm (z ⇧ — o 1 m)"),
        row("⇞ / ⇟", "wyżej / niżej o 10 cm"), row("R", "obróć o 15° (z ⇧ — w drugą stronę)"),
        row("Esc", "odznacz, przerwij wskazywanie albo rysowanie"),
    ]

    /// Skróty widoku: `editingRoom` — tryb „Sala” z prawem zmian, `plan` — sala z rzutu (bez złotych narożników), `canEdit` — klawiatura.
    static func groups(mode: SceneViewMode, editingRoom: Bool, plan: Bool, canEdit: Bool) -> [SceneShortcutGroup] {
        if mode == .walk { return [SceneShortcutGroup(title: "Gość — oczami człowieka (od 1,65 m)", rows: walk + [row("Klik", "zaznacz")])] }
        let pan = row("Dwa palce na gładziku", "przesuń widok (z ⌥ — przybliż)")
        let zoom = row("Kółko myszy albo uszczypnięcie", "przybliż")
        let view: [SceneShortcutRow] = mode == .perspective
            ? [row("Przeciągnij tło albo niezaznaczony element (lewym albo prawym)", "obróć widok wokół wskazanego miejsca (w dół — aż do podłogi, patrząc w górę)"),
               row("⇧ + przeciągnij", "przesuń widok"), pan, zoom]
            : [row("Przeciągnij tło albo niezaznaczony element", "przesuń widok"), pan, zoom]
        var out: [SceneShortcutGroup] = []
        if editingRoom {
            var rows = [row("Środek obszaru", "przesuń (z ⌥ — bez przyciągania)"), row("⌥ + klik w obszar", "usuń obszar"),
                        row("Biały narożnik obszaru", "zmień rozmiar")]
            if !plan {
                rows += [row("Złoty narożnik sali", "przeciągnij — ściany co 15° (z ⇧ — co 45°)"),
                         row("Biały punkt na ścianie", "nowy narożnik")]
            }
            rows += [row("Słupy, okna, drzwi", "kliknij i przesuń"), row("„Prostokąt” / „Owal” w palecie", "rysowanie obszaru")]
            out.append(SceneShortcutGroup(title: "Sala", rows: rows))
        } else {
            out.append(SceneShortcutGroup(title: "Elementy", rows: mode == .front || mode == .side ? selectSide : select))
        }
        out.append(SceneShortcutGroup(title: "Widok", rows: view))
        if canEdit { out.append(SceneShortcutGroup(title: "Klawiatura", rows: keys)) }
        return out
    }
}

/// Lista skrótów w dymku przycisku „Skróty”.
private struct SceneShortcutsList: View {
    let groups: [SceneShortcutGroup]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Skróty", systemImage: "keyboard").font(.headline)
            ForEach(groups, id: \.title) { group in
                VStack(alignment: .leading, spacing: 4) {
                    Text(group.title.uppercased()).font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                    Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 12, verticalSpacing: 3) {
                        ForEach(group.rows, id: \.self) { row in
                            GridRow {
                                Text(row.keys)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(Color.accentColor)
                                    .frame(width: 170, alignment: .leading)
                                    .fixedSize(horizontal: false, vertical: true)
                                Text(row.text).font(.caption).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                }
            }
        }
        .padding(14)
        .frame(width: 400, alignment: .leading)
    }
}

/// Kamera edytora 3D: widok, cel, odległość (3D) i połowa wysokości kadru (rzuty) — wspólne dla paska edytora
/// (dopasowanie, środek widoku dla nowych elementów) i widoku SceneKit.
/// Szybkie łączenie (u425): para stykających się elementów pod kursorem i miejsce ikony (punkt widoku AppKit, y w górę).
struct SceneQuickLink: Equatable {
    let a: String
    let b: String
    let x: Double
    let y: Double
    let label: String
}

@MainActor final class VisualizationSceneController: ObservableObject {
    /// Szybkie łączenie (u425): ikona powiązania przy kursorze; kursor nad ikoną — nie znika.
    @Published var link: SceneQuickLink?
    var linkHovered = false
    static let modeKey = "visualizations.viewMode"
    @Published private(set) var mode: SceneViewMode
    @Published var walls = true
    /// Podział sali (u490): przezroczyste ściany przesuwne między częściami sali i ich linie na podłodze.
    @Published var partitions = true
    /// Warstwy pomocnicze (zapamiętane): oś symetrii, pierścienie przejść, pokrycie głośników.
    @Published var showAxis: Bool { didSet { UserDefaults.standard.set(showAxis, forKey: "visualizations.layer.axis") } }
    @Published var showRings: Bool { didSet { UserDefaults.standard.set(showRings, forKey: "visualizations.layer.rings") } }
    @Published var showCoverage: Bool { didSet { UserDefaults.standard.set(showCoverage, forKey: "visualizations.layer.coverage") } }
    /// Predykcja ciśnienia (u451): mapa barw na wysokości uszu.
    @Published var showSpl: Bool { didSet { UserDefaults.standard.set(showSpl, forKey: "visualizations.layer.spl") } }
    @Published var showPower: Bool { didSet { UserDefaults.standard.set(showPower, forKey: "visualizations.layer.power") } }
    /// Linia odniesienia (u541): widoczna i klikalna — kliknięcie zaznacza ją, przeciąganie przesuwa, końce obracają.
    @Published var showReference: Bool { didSet { UserDefaults.standard.set(showReference, forKey: "visualizations.layer.reference") } }
    /// Wskazanie na widoku (punkt osi, miejsce źródła prądu): następne kliknięcie w podłogę.
    @Published var pick: ScenePick?
    /// Przyciągnięte kąty ścian przy przesuwaniu narożnika sali (podpowiedź pod widokiem).
    @Published var angleHint: String?
    /// „Powiel…” z menu pod prawym przyciskiem (arkusz w edytorze).
    @Published var repeatOpen = false
    /// Elementy bez wystarczającego przejścia (warstwa „Przejścia”).
    @Published var conflicts = 0
    /// Na żywo z Mavinci LIVE (`MavinciLiveLink`): urządzenia świecą tym, co grają lampy (pokaz, MagicQ, Light Desk) — tylko w widoku,
    /// bez zapisu w scenie; panel „Mavinci LIVE” w edytorze programuje zaznaczone lampy.
    @Published var live = false { didSet { if live != oldValue { coordinator?.liveChanged() } } }
    /// Położenie kursora w metrach (osobny obiekt — zmienia się przy każdym ruchu myszy).
    let readout = VisualizationReadout()
    weak var coordinator: VisualizationSceneCoordinator?
    /// Punkt, na który patrzy kamera (układ rzutu, metry).
    var target = SIMD3<Double>(0, 0, 0)
    var azimuth = -35.0
    var elevation = 38.0
    var distance = 30.0
    var span = 15.0
    /// Widok „Gość” (u413): miejsce na rzucie, kierunek patrzenia i pochylenie spojrzenia [°].
    var walkX = 0.0
    var walkY = 0.0
    var heading = 0.0
    var pitch = 0.0
    /// Widok „Gość” (u447): wysokość oczu [m] — Q / E, ⌥ + przewijanie, od podłogi do 3 m.
    var eye = 1.65

    init() {
        mode = SceneViewMode(rawValue: UserDefaults.standard.string(forKey: Self.modeKey) ?? "") ?? .perspective
        let defaults = UserDefaults.standard
        showAxis = defaults.object(forKey: "visualizations.layer.axis") as? Bool ?? true
        showRings = defaults.bool(forKey: "visualizations.layer.rings")
        showCoverage = defaults.bool(forKey: "visualizations.layer.coverage")
        showSpl = defaults.bool(forKey: "visualizations.layer.spl")
        showPower = defaults.object(forKey: "visualizations.layer.power") as? Bool ?? true
        showReference = defaults.object(forKey: "visualizations.layer.reference") as? Bool ?? true
    }

    /// Środek widoku w układzie rzutu — tam pojawia się nowy element.
    var center: CGPoint { CGPoint(x: target.x, y: target.y) }

    func setMode(_ next: SceneViewMode) {
        mode = next
        UserDefaults.standard.set(next.rawValue, forKey: Self.modeKey)
        coordinator?.fit(next)
    }

    func fit() { coordinator?.fit(mode) }

    /// Elementy w kadrze (u431, lista „W scenie” — dwuklik).
    func focus(_ ids: [String]) { coordinator?.focus(ids) }

}

@MainActor final class VisualizationReadout: ObservableObject {
    @Published var text = ""
}

private struct ReadoutLabel: View {
    @ObservedObject var readout: VisualizationReadout
    var body: some View {
        if !readout.text.isEmpty {
            Text(readout.text)
                .font(.caption2.monospacedDigit())
                .foregroundStyle(Color(red: 0.12, green: 0.14, blue: 0.19))
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background(Color.white.opacity(0.85), in: RoundedRectangle(cornerRadius: 4))
                .allowsHitTesting(false)
        }
    }
}

// MARK: Widok w edytorze

struct VisualizationCanvasView: View {
    @ObservedObject var store: VisualizationsStore
    @ObservedObject var controller: VisualizationSceneController
    /// Lista skrótów pod przyciskiem „Skróty” (u440).
    @State private var showShortcuts = false

    var body: some View {
        GeometryReader { geo in
            VisualizationSceneView(store: store, controller: controller)
                .overlay(alignment: .topLeading) {
                    // Szybkie łączenie (u425): dwa stykające się elementy w jedną grupę.
                    if let link = controller.link, store.canEdit {
                        Button {
                            store.quickLink(link.a, link.b)
                            controller.link = nil
                        } label: {
                            Image(systemName: "link").font(.system(size: 12, weight: .semibold)).frame(width: 26, height: 26)
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(Color.accentColor)
                        .background(Circle().fill(Color(nsColor: .windowBackgroundColor)))
                        .overlay(Circle().stroke(Color.accentColor, lineWidth: 1))
                        .onHover { controller.linkHovered = $0 }
                        .help("Połącz w grupę: \(link.label)")
                        .offset(x: link.x + 12, y: geo.size.height - link.y + 12)
                    }
                }
                .dropDestination(for: String.self) { payloads, location in
                    // Pozycja z palety upuszczona na podłogę (punkt SwiftUI → punkt widoku AppKit, y w górę).
                    guard store.canEdit, let payload = payloads.first, let choice = VisualizationPaletteChoice(payload),
                          let at = controller.coordinator?.floorPoint(CGPoint(x: location.x, y: geo.size.height - location.y)) else { return false }
                    store.choosePalette(choice, at: at)
                    return true
                }
        }
            // Przyciski na jasnym tle sceny — zawsze w jasnym wyglądzie (w ciemnym motywie napisy byłyby białe na białym).
            .overlay(alignment: .topLeading) {
                Picker("Widok", selection: Binding(get: { controller.mode }, set: { controller.setMode($0) })) {
                    ForEach(SceneViewMode.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                .help("3D — perspektywa · 2D — rzut z góry · Przód — od widowni · Bok — z lewej strony sceny · Gość — oczami człowieka, chodzenie klawiszami")
                .padding(4)
                .background(Color.white.opacity(0.9), in: RoundedRectangle(cornerRadius: 8))
                .environment(\.colorScheme, .light)
                .padding(8)
            }
            .overlay(alignment: .topTrailing) {
                // Pasek narzędzi widoku (u495): przyciski jeden pod drugim przy prawej krawędzi, panele warstw obok.
                HStack(alignment: .top, spacing: 6) {
                    VStack(alignment: .trailing, spacing: 6) {
                        if store.lighting.on || controller.live {
                            VStack(alignment: .leading, spacing: 4) {
                                lightSlider("Sala", \.ambient, help: "Światło sali (0 — ciemno, tylko urządzenia)")
                                lightSlider("Dym", \.haze, help: "Dym (haze) — snopy w powietrzu")
                                Text(controller.live ? "Na żywo z Mavinci LIVE — światło urządzeń z Light Desk / pokazu, bez zapisu w scenie." : lightsText).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                            }
                            .frame(width: 240)
                            .padding(8)
                            .background(Color.white.opacity(0.9), in: RoundedRectangle(cornerRadius: 8))
                        }
                        if controller.showSpl {
                            // Legenda predykcji (u451): barwy od 0 dB do −24 dB.
                            VStack(spacing: 2) {
                                LinearGradient(colors: SceneLayout.Spl.stops.map { Color(red: $0.rgb.x / 255, green: $0.rgb.y / 255, blue: $0.rgb.z / 255) },
                                               startPoint: .leading, endPoint: .trailing)
                                    .frame(height: 8)
                                    .clipShape(RoundedRectangle(cornerRadius: 3))
                                HStack {
                                    Text("0 dB")
                                    Spacer()
                                    Text("−\(Int(-SceneLayout.Spl.floor)) dB")
                                }
                                .font(.caption2).foregroundStyle(.secondary)
                            }
                            .frame(width: 240)
                            .padding(8)
                            .background(Color.white.opacity(0.9), in: RoundedRectangle(cornerRadius: 8))
                            .help("Każda skrzynia tak samo głośna, spadek z odległością i z kątem od osi (−6 dB na krawędzi pokrycia z karty), bez subwooferów i odbić")
                        }
                        if controller.showRings {
                            Text(conflictsText)
                                .font(.caption2)
                                .foregroundStyle(controller.conflicts == 0 ? Color(red: 0.18, green: 0.62, blue: 0.27) : Color.white)
                                .padding(.horizontal, 8).padding(.vertical, 3)
                                .background(controller.conflicts == 0 ? Color.white.opacity(0.85) : Color(red: 0.88, green: 0.19, blue: 0.19),
                                            in: RoundedRectangle(cornerRadius: 4))
                                .allowsHitTesting(false)
                        }
                    }
                    .environment(\.colorScheme, .light)
                    SceneToolRail(groups: toolGroups)
                }
                .padding(8)
            }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 4) {
                    ReadoutLabel(readout: controller.readout)
                    HStack(alignment: .bottom, spacing: 8) {
                        // Skróty widoku pod jedną ikoną (u440); na widoku — tylko podpowiedź chwilowa.
                        Button { showShortcuts.toggle() } label: {
                            Image(systemName: "keyboard").font(.system(size: 12, weight: .semibold)).frame(width: 26, height: 26)
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(Color.accentColor)
                        .background(Circle().fill(Color(nsColor: .windowBackgroundColor)))
                        .overlay(Circle().stroke(Color.accentColor, lineWidth: 1))
                        .help("Skróty — mysz, gładzik i klawiatura w tym widoku")
                        .popover(isPresented: $showShortcuts, arrowEdge: .top) { SceneShortcutsList(groups: shortcuts) }
                        if let notice {
                            Text(notice)
                                .font(.caption2)
                                .foregroundStyle(Color(red: 0.12, green: 0.14, blue: 0.19))
                                .padding(.horizontal, 8).padding(.vertical, 4)
                                .background(Color.white.opacity(0.85), in: RoundedRectangle(cornerRadius: 4))
                                .allowsHitTesting(false)
                        }
                    }
                }
                .padding(8)
            }
            .clipShape(RoundedRectangle(cornerRadius: 8))
    }
}

extension VisualizationCanvasView {
    /// Przyciski paska narzędzi widoku (u495) w trzech grupach: sala, warstwy pomocnicze, kamera.
    var toolGroups: [[SceneToolItem]] {
        var room: [SceneToolItem] = [
            SceneToolItem(id: "lights", title: "Światła", icon: "lightbulb",
                          hintTitle: store.lighting.on ? "Wyłącz światła" : "Światła",
                          hint: "Sala przygaszona, urządzenia świecą swoim kolorem, jasnością i kątem — plamy na podłodze i ścianach, snopy w dymie. Zmiany widać od razu.",
                          isOn: store.lighting.on) {
                var next = store.lighting
                next.on.toggle()
                store.setLighting(next)
            },
            SceneToolItem(id: "live", title: "Na żywo", icon: "dot.radiowaves.left.and.right",
                          hintTitle: controller.live ? "Zakończ podgląd na żywo" : "Na żywo z Mavinci LIVE",
                          hint: "Lampy świecą tym, co grają w Mavinci LIVE (pokaz, MagicQ albo Light Desk) — w tej sieci albo na tym Macu, bez internetu. Zaznaczone lampy programujesz w panelu po prawej. Nic nie zapisuje w scenie.",
                          isOn: controller.live) { controller.live.toggle() },
            // Własne ikony ścian i podziału (u525) — stan pokazuje złote tło, jak przy warstwach.
            SceneToolItem(id: "walls", title: "Ściany", icon: "cube.transparent",
                          hintTitle: controller.walls ? "Ukryj ściany" : "Pokaż ściany",
                          hint: "Ściany sali w 3D — ukryte nie zasłaniają sceny i stołów.", isOn: controller.walls) { controller.walls.toggle() },
        ]
        if !(store.lines?.linie.podzialy ?? []).isEmpty {
            room.append(SceneToolItem(id: "partitions", title: "Podział", icon: "rectangle.split.2x1",
                                      hintTitle: controller.partitions ? "Ukryj podział sali" : "Pokaż podział sali",
                                      hint: "Przezroczyste ściany przesuwne między częściami sali i ich linie na podłodze.",
                                      isOn: controller.partitions) { controller.partitions.toggle() })
        }
        let layers: [SceneToolItem] = [
            SceneToolItem(id: "axis", title: "Oś", icon: "scope", hintTitle: "Oś", hint: "Oś symetrii — elementy przyciągają się do niej.",
                          isOn: controller.showAxis) { controller.showAxis.toggle() },
            SceneToolItem(id: "rings", title: "Przejścia", icon: "circle.dashed", hintTitle: "Przejścia", hint: ringsHint,
                          isOn: controller.showRings) { controller.showRings.toggle() },
            SceneToolItem(id: "coverage", title: "Pokrycie", icon: "dot.radiowaves.right", hintTitle: "Pokrycie",
                          hint: "Oś i krawędzie pokrycia głośników do wysokości uszu widowni.", isOn: controller.showCoverage) { controller.showCoverage.toggle() },
            SceneToolItem(id: "spl", title: "Predykcja", icon: "waveform", hintTitle: "Predykcja",
                          hint: "Szacunkowe ciśnienie na wysokości uszu: gdzie najgłośniej i jak się rozchodzi (nie MAPP).",
                          isOn: controller.showSpl) { controller.showSpl.toggle() },
            SceneToolItem(id: "power", title: "Prąd", icon: "powerplug", hintTitle: "Prąd",
                          hint: "Źródła prądu z lokalizacji i linie od sprzętu do najbliższego źródła.", isOn: controller.showPower) { controller.showPower.toggle() },
            SceneToolItem(id: "reference", title: "Linia", icon: "ruler", hintTitle: "Linia odniesienia",
                          hint: store.referenceSetting == nil
                            ? "Linia, od której liczą się odległości (np. ściana przy ekranie). Włącz i kliknij przy ścianie albo w dowolnym miejscu podłogi."
                            : "Linia, od której liczą się odległości. Kliknij ją: przeciągnij — przesunięcie równoległe, końce — obrót i długość (⇧ — co 15°).",
                          isOn: controller.showReference) { toggleReference() },
        ]
        let camera: [SceneToolItem] = [
            SceneToolItem(id: "fit", title: "Cała sala", icon: "arrow.up.left.and.arrow.down.right", hintTitle: "Cała sala",
                          hint: controller.mode == .walk ? "Gość wraca na miejsce widowni, twarzą do sceny." : "Widok tak, żeby było widać całą salę.",
                          isOn: nil) { controller.fit() },
        ]
        return [room, layers, camera]
    }

    /// Warstwa „Linia” (u541): włączona bez linii — od razu wskazanie miejsca (ściana albo podłoga); wyłączona — bez zaznaczenia.
    func toggleReference() {
        controller.showReference.toggle()
        if controller.showReference {
            if store.referenceSetting == nil && store.canEdit { controller.pick = .reference }
        } else {
            store.referenceSelected = false
            if controller.pick == .reference { controller.pick = nil }
        }
    }

    /// Suwak ustawień świateł (światło sali, dym 0–100 %).
    func lightSlider(_ title: String, _ path: WritableKeyPath<SceneLighting, Double>, help: String) -> some View {
        HStack(spacing: 6) {
            Text(title).font(.caption).frame(width: 30, alignment: .leading)
            Slider(value: Binding(get: { store.lighting[keyPath: path] }, set: { v in
                var next = store.lighting
                next[keyPath: path] = v.rounded()
                store.setLighting(next)
            }), in: 0...100)
            .controlSize(.small)
            Text("\(Int(store.lighting[keyPath: path]))%").font(.caption.monospacedDigit()).frame(width: 36, alignment: .trailing)
        }
        .help(help)
    }

    /// Ile urządzeń świeci (z ilu) i gdzie zmienia się ich światło.
    var lightsText: String {
        let fixtures = store.items.filter { $0.kind == .fixture }
        guard !fixtures.isEmpty else { return "W scenie nie ma urządzeń oświetleniowych." }
        let lit = fixtures.filter { item in
            let light = SceneLights.light(item, item.equipmentId.flatMap { store.catalog[$0]?.catalog })
            return light.on && light.level > 0
        }.count
        return "Świeci \(lit) z \(fixtures.count) urządzeń · kolor, jasność i kierunek — w panelu urządzenia."
    }

    var ringsHint: String {
        let passage = String(format: "%g", store.passage).replacingOccurrences(of: ".", with: ",")
        return "Pierścienie przejść wokół stołów (przejście \(passage) m) — kolizje na czerwono."
    }

    var conflictsText: String {
        let n = controller.conflicts
        if n == 0 { return "Przejścia bez kolizji" }
        return "Za mało przejścia: " + SceneGroups.elementsLabel(n)
    }

    /// Podpowiedź chwilowa na widoku (kąty ścian, wskazywanie punktu, rysowanie obszaru); skróty widoku — pod przyciskiem „Skróty”
    /// (u440, `SceneShortcuts`).
    var notice: String? {
        if controller.pick == nil, store.referenceSelected, controller.showReference, store.canEdit {
            if let line = controller.angleHint { return line + " · ⇧ — co 15°, ⌥ — co 1 mm." }
            return "Linia odniesienia: przeciągnij — przesuwa się równolegle (co 5 cm), końce — obrót i długość (⇧ — co 15°). Esc — odznacz, ⌫ — usuń."
        }
        if let angles = controller.angleHint { return angles + " · ⇧ — co 45°, ⌥ — bez przyciągania kątów." }
        switch controller.pick {
        case .axis?: return "Kliknij na podłodze punkt osi symetrii (kierunek osi — w panelu „Sala”). Esc — anuluj."
        case .reference?: return "Kliknij przy ścianie, od której mają się liczyć odległości (np. ściana przy ekranie), albo w dowolnym miejscu podłogi — linia równoległa do sceny. Esc — anuluj."
        case .place?: return "Kliknij na podłodze miejsce tego źródła prądu (zapis w lokalizacji). Esc — anuluj."
        case .add(let voltage, let rating)?:
            let what = voltage == 230 ? "gniazda 230 V" : "przyłącza 400 V \(rating) A"
            return "Kliknij na podłodze miejsce nowego " + what + " (zapis w karcie sali lokalizacji). Esc — anuluj."
        case nil: break
        }
        guard store.editorMode == .room, store.canEdit, let kind = store.drawKind else { return nil }
        let what = "\(store.drawOp.label.lowercased()), \(SceneRoomShape.kindLabel(kind))"
        return "Rysowanie obszaru (\(what)): przeciągnij po podłodze (⇧ — kwadrat / koło, ⌥ — od środka). Obszar przyciąga się do ścian, narożników i innych obszarów. Esc — koniec rysowania."
    }

    /// Skróty bieżącego widoku (u440).
    var shortcuts: [SceneShortcutGroup] {
        SceneShortcuts.groups(mode: controller.mode, editingRoom: store.editorMode == .room && store.canEdit,
                              plan: store.payload?.plan != nil, canEdit: store.canEdit)
    }
}

struct VisualizationSceneView: NSViewRepresentable {
    @ObservedObject var store: VisualizationsStore
    @ObservedObject var controller: VisualizationSceneController

    func makeCoordinator() -> VisualizationSceneCoordinator {
        VisualizationSceneCoordinator(store: store, controller: controller)
    }

    func makeNSView(context: Context) -> VisualizationSCNView {
        let view = VisualizationSCNView(frame: .zero, options: nil)
        context.coordinator.attach(view)
        return view
    }

    func updateNSView(_ view: VisualizationSCNView, context: Context) {
        context.coordinator.sync()
    }

    static func dismantleNSView(_ view: VisualizationSCNView, coordinator: VisualizationSceneCoordinator) {
        coordinator.stopWalking()
        coordinator.stopVideos()
        view.handler = nil
    }
}

/// SCNView z obsługą myszy, gładzika i klawiszy przez koordynatora (sterowanie kamerą SceneKit wyłączone).
final class VisualizationSCNView: SCNView {
    weak var handler: VisualizationSceneCoordinator?

    override var acceptsFirstResponder: Bool { true }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        // Pierwsze dopasowanie kadru czeka na rozmiar widoku.
        handler?.sync()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect],
                                       owner: self, userInfo: nil))
    }
    override func mouseMoved(with event: NSEvent) { handler?.hover(event) }
    override func mouseExited(with event: NSEvent) { handler?.hoverEnded() }

    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        handler?.pointerDown(event, secondary: false)
    }
    override func mouseDragged(with event: NSEvent) { handler?.pointerDragged(event) }
    override func mouseUp(with event: NSEvent) { handler?.pointerUp(event) }
    override func rightMouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        handler?.pointerDown(event, secondary: true)
    }
    override func rightMouseDragged(with event: NSEvent) { handler?.pointerDragged(event) }
    override func rightMouseUp(with event: NSEvent) { handler?.pointerUp(event) }
    override func scrollWheel(with event: NSEvent) { handler?.scroll(event) }
    override func magnify(with event: NSEvent) { handler?.magnify(event) }
    override func keyDown(with event: NSEvent) {
        if handler?.key(event) != true { super.keyDown(with: event) }
    }
    /// Widok „Gość” (u413): puszczony klawisz chodu; utrata fokusu — koniec chodu.
    override func keyUp(with event: NSEvent) {
        if handler?.keyUp(event) != true { super.keyUp(with: event) }
    }
    override func resignFirstResponder() -> Bool {
        handler?.stopWalking()
        return super.resignFirstResponder()
    }
    // Plik z dysku (grafika) upuszczony na ekran LED, telewizor albo ściankę; pozycje z palety (tekst) obsługuje SwiftUI.
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation { handler?.fileDragOperation(sender) ?? [] }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation { handler?.fileDragOperation(sender) ?? [] }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool { handler?.fileDrop(sender) ?? false }
}

// MARK: Koordynator: scena, kamera, gesty

@MainActor final class VisualizationSceneCoordinator: NSObject {
    /// Przesuwany element: płaszczyzna, punkt startu, położenie wyjściowe, blokada wysokości, stawianie na stołach,
    /// przyciąganie do ścian.
    private struct MoveDrag {
        var id: String
        let point: SIMD3<Double>
        let normal: SIMD3<Double>
        let start: SIMD3<Double>
        let origin: SIMD3<Double>
        let lockZ: Bool
        let stack: Bool
        let wall: Bool
        /// Pozostałe zaznaczone elementy przesuwane razem (położenie wyjściowe, blokada wysokości).
        var others: [(id: String, origin: SIMD3<Double>, lockZ: Bool)]
        /// Option przy chwyceniu (u428): przesuwana jest kopia — `copyPending` do pierwszego ruchu (kliknięcie bez ruchu nie
        /// kopiuje); w kopii przyciąganie i krok 5 cm jak zwykle (Option trzymany do końca nie wyłącza przyciągania).
        var copyPending = false
        var copying = false
    }

    /// Obrót: jeden element — kierunek na kursor; kilka — wokół środka zaznaczenia o kąt od kierunku startowego.
    private struct RotateDrag {
        let id: String
        /// ⌘ + kliknięcie bez obracania odejmuje element od zaznaczenia.
        let toggle: Bool
        let center: CGPoint?
        let start: Double
        let origins: [(id: String, x: Double, y: Double, rotation: Double)]
    }

    private enum Drag {
        /// Obrót / przesuwanie widoku; `travel` — droga kursora [pt] (do 3 pt to kliknięcie), `pick` — niezaznaczony element pod
        /// kursorem przy naciśnięciu: kliknięcie go zaznacza, przeciągnięcie obraca widok jak tło (u431); `pivot` — punkt (układ
        /// rzutu), wokół którego obraca się widok 3D: wskazany element albo podłoga (u436); `nil` — środek widoku.
        case camera(orbit: Bool, last: CGPoint, moved: Bool, secondary: Bool, travel: Double, pick: String?, pivot: SIMD3<Double>?)
        case move(MoveDrag, moved: Bool)
        case rotate(RotateDrag, moved: Bool)
        case vertex(index: Int, moved: Bool)
        /// Kształt sali: przesuwanie za środek (`offset` — środek minus punkt chwycenia) albo rozmiar za narożnik.
        case shape(index: Int, offset: CGPoint, moved: Bool, targets: SceneRoomShapes.SnapTargets)
        case shapeSize(index: Int, moved: Bool, targets: SceneRoomShapes.SnapTargets)
        /// Linia odniesienia (u541): przesuwanie równoległe od położenia `start` (punkt chwycenia `from`) albo koniec `end`.
        case reference(start: SceneReference, from: CGPoint, moved: Bool)
        case referenceEnd(end: Int, moved: Bool)
        /// Rysowanie nowego obszaru od punktu `start` (tryb „Sala”).
        case draw(start: CGPoint, kind: SceneRoomShape.Kind, op: SceneRoomShape.Op, id: String, moved: Bool, targets: SceneRoomShapes.SnapTargets)
    }

    private struct ItemKey: Equatable {
        let item: SceneItem
        let size: SceneSize?
        let selected: Bool
        /// Tryb „Sala”: elementy aranżacji przygaszone.
        let dimmed: Bool
        let number: Int?
        let ceiling: Double
        /// Grafika na froncie (ścieżka) i czy jej obraz jest już wczytany (u398); wideo (u422, ścieżka i czy jest jego adres)
        /// i mnożnik jasności ekranu.
        let graphic: String?
        let pictureReady: Bool
        let video: String?
        let videoReady: Bool
        let gain: Double
        /// Wspólny obraz na kilka ekranów (u461): część obrazu na tym ekranie i klucz zestawu (jeden odtwarzacz wideo na zestaw).
        let span: SceneGraphics.Span?
        let spanKey: String?
        /// Odtwarzacz wideo ekranu: zestaw wspólnego obrazu, ekran powielany przez telewizor (u467 — wideo równo z nim) albo element.
        let player: String
        /// Parkiet z próbką podłogi ze zdjęcia: czy obraz próbki jest już wczytany (u407).
        let surfaceReady: Bool
        /// Światła włączone (u413): barwa i jasność światła urządzenia (szkło i odbłyśnik świecą); `nil` — zwykły wygląd.
        let glow: ItemGlow?
        /// Spód statywu na podwyższeniu pod elementem (u445, `SceneGeometry.standSupport`).
        let support: Double
        /// Schody (u458): obicie jak scena, przy której stoją (`SceneStage.stairsCover`).
        let stairsCover: SceneStructures.StairsCover?
        /// Statyw z własną płytą (u529, `SceneStand.plate`) — `false`: lampa na płycie innej, sama sztyca.
        let standPlate: Bool
    }

    /// Barwa i jasność świecących części urządzenia.
    private struct ItemGlow: Equatable {
        let color: String
        let level: Double
    }

    /// Światła (u413): urządzenia (z wymiarami z karty), ustawienia świateł, sufit i ściany sali.
    private struct LightsKey: Equatable {
        let fixtures: [SceneItem]
        let sizes: [SceneSize?]
        let looks: [String]
        let lighting: SceneLighting
        let ceiling: Double
        let walls: [Double]
        /// Własne gobo (u423): czy obrazy tarcz są już wczytane.
        let gobosReady: [Bool]
    }

    private struct OverlayKey: Equatable {
        let items: [SceneItem]
        let axis: SceneAxis?
        /// Linia odniesienia (gdy warstwa „Linia” włączona), czy zaznaczona (u541) i zaznaczony element (wymiar od linii).
        let reference: SceneReference?
        let referenceSelected: Bool
        let selected: String?
        let passage: Double
        let walls: [Double]
        let layers: [Bool]
        let bounds: CGRect?
        let power: [VisualizationPowerPoint]
        /// Zaznaczony stół, bufet albo blok krzeseł — jego pierścień także bez warstwy „Przejścia”.
        let ringOf: String?
    }

    private struct VenueKey: Equatable {
        let lines: PlanLinesFile?
        let parts: [VisualizationPlanPart]
        let chosen: [String]
        let room: SceneRoom?
        let ceiling: Double
        let shapes: [SceneRoomShape]
        /// Podłoga sali (u399): wzór na podłodze wybranych części / sali.
        let floor: SceneFloor?
        /// Podłoga ze zdjęcia (u407): czy obraz próbki jest już wczytany.
        let floorReady: Bool
        /// Strefy podłogi ze zdjęcia (u411): czy obrazy próbek są już wczytane.
        let zonesReady: [Bool]
    }

    private let store: VisualizationsStore
    private let controller: VisualizationSceneController
    private weak var view: VisualizationSCNView?
    private let scene = SCNScene()
    private let cameraNode = SCNNode()
    private let itemsRoot = SCNNode()
    private let venueRoot = SCNNode()
    private let wallsRoot = SCNNode()
    private let handlesRoot = SCNNode()
    private var handlesKey: HandlesKey?
    private struct HandlesKey: Equatable {
        let room: SceneRoom?
        let shapes: [SceneRoomShape]
    }
    /// Warstwy pomocnicze (oś, przejścia, pokrycie) — przebudowywane, gdy zmieni się ich klucz.
    private let overlayRoot = SCNNode()
    private var overlayKey: OverlayKey?
    /// Światła (u413): reflektory na bryłach, snopy w dymie, poświaty soczewek, plamy na podłodze i ścianach.
    private let lightsRoot = SCNNode()
    private var lightsKey: LightsKey?
    private var glowByItem: [String: SceneLight] = [:]
    /// Na żywo z Mavinci LIVE: ostatnia klatka świateł i odświeżanie najwyżej ~25 razy na sekundę.
    private var liveFrame: MavinciLiveFrame?
    private var liveSubscription: AnyCancellable?
    private var liveSyncPending = false
    private var liveSyncedAt = Date.distantPast
    /// Ściany sali (odcinki) z ostatniej budowy sali — koniec snopa na ścianie.
    private var venueWalls: [Double] = []
    /// Ściany przesuwne i ich linie na podłodze (u490) — ukrywane przyciskiem „Podział”.
    private var partitionNodes: [SCNNode] = []
    private var ambientNode = SCNNode()
    private var sunNode = SCNNode()
    private var fillNode = SCNNode()
    /// Widok „Gość”: wciśnięte klawisze chodu (kody klawiszy), zegar chodu i czas poprzedniego kroku.
    private var walkKeys = Set<UInt16>()
    private var walkTimer: Timer?
    private var walkTime = Date()
    private var itemNodes: [String: (key: ItemKey, node: SCNNode)] = [:]
    private var venueKey: VenueKey?
    private var bounds: CGRect?
    private var fittedKey: String?
    private var drag: Drag?
    /// Zablokowane elementy pod przeciąganiem (u461) — po przeciągnięciu (obrót widoku zamiast przesunięcia) komunikat.
    private var lockedTouch: Set<String>?
    private var materials: [String: SCNMaterial] = [:]
    /// Siatki kompozycji dekoracji (ustawienia + część) — wspólne dla wszystkich stołów z tą samą kompozycją.
    private var decorGeometries: [String: SCNGeometry] = [:]
    /// Geometrie części brył Meyer Sound (`SceneMeyer`) według klucza siatki — stałe, wspólne dla wszystkich skrzyń.
    private var meyerGeometries: [String: SCNGeometry] = [:]
    /// Grafiki przycięte do proporcji frontów (ścieżka + proporcje).
    private var pictureCache: [String: CGImage] = [:]
    private static let itemMask = 1
    private static let venueMask = 2
    private static let handleMask = 4
    /// Snopy, poświaty i plamy świateł (u413) — bez zaznaczania i bez oświetlenia reflektorami.
    private static let lightsMask = 8
    /// Widok „Gość”: oczy [m], kąt widzenia [°], chód i bieg (⇧) [m/s], obrót strzałkami [°/s]; kody klawiszy W, S, A, D, ←, →, ↓, ↑,
    /// Q, E (u447 — niżej / wyżej: od leżenia na podłodze do 3 m, [m/s]); oko kamery 3D najniżej 5 cm nad podłogą.
    private static let eyeHeight = 1.65
    private static let eyeRange = (min: 0.12, max: 3.0, speed: 0.8)
    private static let eyeFloor = 0.05
    private static let walkFov = 65.0
    private static let walkSpeed = 1.4
    private static let runSpeed = 3.5
    private static let turnSpeed = 75.0
    private static let walkCodes: Set<UInt16> = [13, 1, 0, 2, 123, 124, 125, 126, 12, 14]
    private static let fov = 45.0
    private static let far = 1000.0
    private static let gold = NSColor(red: 0.83, green: 0.73, blue: 0.45, alpha: 1)
    private static let ink = NSColor(red: 0.12, green: 0.14, blue: 0.19, alpha: 1)

    init(store: VisualizationsStore, controller: VisualizationSceneController) {
        self.store = store
        self.controller = controller
        super.init()
        controller.coordinator = self
        liveSubscription = MavinciLiveLink.shared.frames.sink { [weak self] frame in self?.receiveLive(frame) }
    }

    // MARK: Na żywo z Mavinci LIVE

    /// Elementy do rysowania: na żywo urządzenia mają światło z Mavinci LIVE (jak `withLiveLooks` w CRM) — urządzenie bez wpisu
    /// (lampa bez odpowiednika w patchu Light Desk albo jeszcze nic nie przyszło) jest zgaszone. Scena w magazynie bez zmian.
    private var sceneItems: [SceneItem] {
        guard controller.live else { return store.items }
        let looks = liveFrame?.visualization == store.openedID ? liveFrame?.items ?? [:] : [:]
        return store.items.map { item in
            guard item.kind == .fixture else { return item }
            var next = item
            guard let look = looks[item.id] else {
                next.params["light_on"] = .flag(false)
                next.params["light_level"] = .number(0)
                return next
            }
            next.params["light_on"] = .flag(look.level > 0)
            next.params["light_color"] = .text(look.color)
            next.params["light_level"] = .number(look.level)
            if let tilt = look.tilt, let pan = look.pan {
                next.params["aim_tilt"] = .number(tilt)
                next.params["aim_pan"] = .number(pan)
            }
            return next
        }
    }

    private func receiveLive(_ frame: MavinciLiveFrame) {
        guard controller.live else { return }
        liveFrame = frame
        guard !liveSyncPending else { return }
        liveSyncPending = true
        let wait = Swift.max(0, 0.04 - Date().timeIntervalSince(liveSyncedAt))
        Task { @MainActor [weak self] in
            if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000)) }
            guard let self else { return }
            self.liveSyncPending = false
            self.liveSyncedAt = Date()
            self.syncLive()
        }
    }

    /// Tylko światła i urządzenia (bez sali, uchwytów i kamery) — klatka z Mavinci LIVE.
    private func syncLive() {
        guard view != nil, let key = venueKey else { return }
        syncLights(ceiling: key.ceiling)
        syncItems()
    }

    func liveChanged() {
        if !controller.live { liveFrame = nil }
        sync()
    }

    func attach(_ view: VisualizationSCNView) {
        self.view = view
        view.handler = self
        view.registerForDraggedTypes([.fileURL])
        view.scene = scene
        view.allowsCameraControl = false
        view.autoenablesDefaultLighting = false
        view.antialiasingMode = .multisampling4X
        view.backgroundColor = NSColor(red: 0.957, green: 0.953, blue: 0.933, alpha: 1)
        scene.background.contents = view.backgroundColor
        let camera = SCNCamera()
        camera.fieldOfView = CGFloat(Self.fov)
        cameraNode.camera = camera
        scene.rootNode.addChildNode(cameraNode)
        view.pointOfView = cameraNode
        let ambient = SCNNode()
        ambient.light = SCNLight()
        ambient.light?.type = .ambient
        ambient.light?.intensity = 480
        scene.rootNode.addChildNode(ambient)
        ambientNode = ambient
        let sun = SCNNode()
        sun.light = SCNLight()
        sun.light?.type = .directional
        sun.light?.intensity = 650
        sun.eulerAngles = SCNVector3(x: -1.05, y: 0.6, z: 0)
        scene.rootNode.addChildNode(sun)
        sunNode = sun
        // Światło wypełniające z drugiej strony (u400, jak w edytorze CRM) — ciemne kratownice, głośniki i urządzenia pokazują
        // kształt, a nie płaską czerń.
        let fill = SCNNode()
        fill.light = SCNLight()
        fill.light?.type = .directional
        fill.light?.intensity = 260
        fill.eulerAngles = SCNVector3(x: -0.45, y: 0.6 + .pi, z: 0)
        scene.rootNode.addChildNode(fill)
        fillNode = fill
        venueRoot.addChildNode(wallsRoot)
        scene.rootNode.addChildNode(venueRoot)
        scene.rootNode.addChildNode(itemsRoot)
        scene.rootNode.addChildNode(handlesRoot)
        scene.rootNode.addChildNode(overlayRoot)
        scene.rootNode.addChildNode(lightsRoot)
        sync()
    }

    // MARK: Układ współrzędnych (SceneKit: x = X rzutu, y = wysokość, z = −Y rzutu)

    private static func scn(_ x: Double, _ y: Double, _ z: Double) -> SCNVector3 {
        SCNVector3(x: CGFloat(x), y: CGFloat(z), z: CGFloat(-y))
    }
    private static func plan(_ v: SCNVector3) -> SIMD3<Double> { SIMD3(Double(v.x), Double(-v.z), Double(v.y)) }
    private static func plan(_ v: SIMD3<Float>) -> SIMD3<Double> { SIMD3(Double(v.x), Double(-v.z), Double(v.y)) }

    private var audience: Double { store.items.first { $0.kind == .stage }?.rotation ?? 0 }
    private func sideAngle(_ mode: SceneViewMode) -> Double { mode == .side ? audience + 90 : audience }

    // MARK: Synchronizacja ze sceną z magazynu

    func sync() {
        guard view != nil else { return }
        let plan = store.payload?.plan
        let chosen = store.payload?.visualization.parts ?? []
        let room = plan == nil ? store.room : nil
        let key = VenueKey(lines: store.lines, parts: plan?.parts ?? [], chosen: chosen, room: room,
                           ceiling: SceneGeometry.ceiling(plan, chosen: chosen, room: room), shapes: store.shapes, floor: store.floorSetting,
                           floorReady: store.floorSetting?.sample.map { store.graphicImages[$0.image] != nil } ?? false,
                           zonesReady: store.shapes.filter { $0.op == .floor }.map { $0.floor?.sample.map { store.graphicImages[$0.image] != nil } ?? true })
        if key != venueKey {
            venueKey = key
            buildVenue(key)
        }
        wallsRoot.isHidden = !controller.walls
        for node in partitionNodes { node.isHidden = !controller.partitions }
        syncLights(ceiling: key.ceiling)
        syncItems()
        syncHandles()
        syncOverlay()
        let boundsKey = bounds.map { "\($0.minX),\($0.minY),\($0.maxX),\($0.maxY)" } ?? ""
        if fittedKey != boundsKey, store.payload != nil, let size = view?.bounds.size, size.width > 200 {
            let first = fittedKey == nil
            fittedKey = boundsKey
            // W trybie „Sala” kadr zostaje — przeciągany narożnik albo rysowany obszar nie „ucieka” spod kursora.
            if store.editorMode == .room && !first { applyCamera() } else { fit(controller.mode) }
        } else {
            applyCamera()
        }
    }

    private func entry(_ item: SceneItem) -> SceneCatalogEntry? { item.equipmentId.flatMap { store.catalog[$0]?.catalog } }

    private func syncItems() {
        // na żywo — urządzenia ze światłem z Mavinci LIVE (kierunek głowy); poza tym elementy z magazynu
        let items = sceneItems
        var seen = Set<String>()
        var number = 0
        let spans = SceneGraphics.spans(items, entry: entry)
        for item in items {
            seen.insert(item.id)
            var tableNumber: Int?
            if item.kind == .table_round || item.kind == .table_rect { number += 1; tableNumber = number }
            let graphic = SceneGraphics.path(item)
            let video = SceneGraphics.video(item)
            let spanKey = spans[item.id] == nil ? nil : SceneGraphics.span(item)
            // Telewizor powielający ekran (u467) gra z odtwarzacza tego ekranu — wideo równo z nim.
            let source = SceneGraphics.mirror(item).flatMap { id in items.first(where: { $0.id == id }) }
            let player = source.map { spans[$0.id] == nil ? $0.id : SceneGraphics.span($0) ?? $0.id } ?? spanKey ?? item.id
            let key = ItemKey(item: item, size: entry(item)?.size, selected: store.selection.contains(item.id),
                              dimmed: store.editorMode == .room && !item.kind.roomElement, number: tableNumber,
                              ceiling: item.kind == .column ? store.ceiling : 0,
                              graphic: graphic, pictureReady: graphic.map { store.graphicImages[$0] != nil } ?? false,
                              video: video, videoReady: video.map { store.videoURLs[$0] != nil } ?? false,
                              gain: SceneGraphics.gain(SceneGraphics.level(item)),
                              span: spans[item.id], spanKey: spanKey, player: player,
                              surfaceReady: SceneFloor.of(item)?.sample.map { store.graphicImages[$0.image] != nil } ?? false,
                              glow: glowByItem[item.id].map { ItemGlow(color: $0.color, level: $0.level) },
                              support: SceneGeometry.standSupport(item, items),
                              stairsCover: item.kind == .stairs ? SceneStage.stairsCover(item, items, entry(item)) : nil,
                              standPlate: SceneStand.plate(item, items))
            if let existing = itemNodes[item.id], existing.key == key { continue }
            itemNodes[item.id]?.node.removeFromParentNode()
            let node = itemNode(item, key: key)
            itemsRoot.addChildNode(node)
            itemNodes[item.id] = (key, node)
        }
        for id in Array(itemNodes.keys) where !seen.contains(id) {
            itemNodes[id]?.node.removeFromParentNode()
            itemNodes[id] = nil
        }
        // Wideo (u422): odtwarzacze ekranów, których już nie ma (albo mają inne wideo), zatrzymane; widok rysowany na bieżąco,
        // dopóki gra jakieś wideo.
        var playing = Set<String>()
        for item in items where itemNodes[item.id]?.key.videoReady == true {
            if let video = SceneGraphics.video(item) { playing.insert(Self.playerKey(itemNodes[item.id]?.key.player ?? item.id, video)) }
        }
        for key in Array(videoPlayers.keys) where !playing.contains(key) {
            videoPlayers[key]?.stop()
            videoPlayers[key] = nil
        }
        view?.rendersContinuously = !videoPlayers.isEmpty
    }

    /// Odtwarzacz wideo ekranu (jeden na element i plik; wspólny obraz kilku ekranów — u461 — i telewizory powielające ekran —
    /// u467 — jeden na zestaw, grają razem): w pętli, bez dźwięku, strumieniem z podpisanego adresu. Od u474 zwykły `AVPlayer`
    /// z jednym plikiem, w pętli przez przewinięcie na początek — `AVQueuePlayer` z `AVPlayerLooper` (pliki podmieniane w kolejce)
    /// nie dawał SceneKitowi klatek i fronty były białe. Do gotowości odtwarzacza (i gdy pliku nie da się odtworzyć) front
    /// pokazuje pierwszą klatkę wideo (plakat).
    private final class VideoScreen {
        let player: AVPlayer
        /// Materiały frontów czekające na gotowy odtwarzacz (do tego czasu z plakatem).
        let waiting = NSHashTable<SCNMaterial>.weakObjects()
        var ready = false
        var failed = false
        var status: NSKeyValueObservation?
        var end: NSObjectProtocol?

        init(player: AVPlayer) { self.player = player }

        func stop() {
            player.pause()
            status?.invalidate()
            status = nil
            if let end { NotificationCenter.default.removeObserver(end) }
            end = nil
        }
    }

    private var videoPlayers: [String: VideoScreen] = [:]

    private static func playerKey(_ itemID: String, _ video: String) -> String { "\(itemID)|\(video)" }

    private func videoScreen(_ itemID: String, _ video: String) -> VideoScreen? {
        let key = Self.playerKey(itemID, video)
        if let existing = videoPlayers[key] { return existing }
        guard let url = store.videoURLs[video] else { return nil }
        let item = AVPlayerItem(url: url)
        let player = AVPlayer(playerItem: item)
        player.isMuted = true
        player.actionAtItemEnd = .none
        let screen = VideoScreen(player: player)
        // Pętla: na końcu pliku z powrotem na początek.
        screen.end = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.videoEnded(key) }
        }
        screen.status = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            let status = item.status
            let message = item.error?.localizedDescription
            Task { @MainActor in self?.videoStatus(key, status, message) }
        }
        videoPlayers[key] = screen
        player.play()
        return screen
    }

    private func videoEnded(_ key: String) {
        guard let screen = videoPlayers[key] else { return }
        screen.player.seek(to: .zero)
        screen.player.play()
    }

    /// Odtwarzacz gotowy — fronty czekające z plakatem dostają wideo; pliku nie da się odtworzyć — komunikat (raz), plakat zostaje.
    private func videoStatus(_ key: String, _ status: AVPlayerItem.Status, _ message: String?) {
        guard let screen = videoPlayers[key] else { return }
        switch status {
        case .readyToPlay:
            guard !screen.ready else { return }
            screen.ready = true
            for material in screen.waiting.allObjects { material.diffuse.contents = screen.player }
            screen.waiting.removeAllObjects()
        case .failed:
            guard !screen.failed else { return }
            screen.failed = true
            store.workspace?.error = "Nie udało się odtworzyć wideo na ekranie" + (message.map { " (\($0))" } ?? "") + " — na ekranie jest pierwsza klatka."
        default:
            break
        }
    }

    /// Prostokąt z obrazem przyciętym do proporcji (`crop` — wycinek obrazu: x, y od lewego górnego rogu, szerokość, wysokość
    /// w częściach obrazu) — dla wideo, którego nie da się przyciąć przed narysowaniem jak grafiki.
    private func croppedQuad(width: Double, height: Double, crop: CGRect) -> SCNGeometry {
        let w = CGFloat(width / 2), h = CGFloat(height / 2)
        let vertices = [SCNVector3(x: -w, y: -h, z: 0), SCNVector3(x: w, y: -h, z: 0), SCNVector3(x: w, y: h, z: 0), SCNVector3(x: -w, y: h, z: 0)]
        let normals = [SCNVector3](repeating: SCNVector3(x: 0, y: 0, z: 1), count: 4)
        // Współrzędne obrazu w SceneKit liczone od góry (jak w `SCNPlane`: lewy dół ma t = 1).
        let uv = [CGPoint(x: crop.minX, y: crop.maxY), CGPoint(x: crop.maxX, y: crop.maxY), CGPoint(x: crop.maxX, y: crop.minY), CGPoint(x: crop.minX, y: crop.minY)]
        let element = SCNGeometryElement(indices: [UInt16(0), 1, 2, 0, 2, 3], primitiveType: .triangles)
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), SCNGeometrySource(normals: normals), SCNGeometrySource(textureCoordinates: uv)],
                           elements: [element])
    }

    /// Wycinek obrazu na froncie: bez wspólnego obrazu — `coverCrop`; wspólny obraz kilku ekranów (u461, jak `spanCrop` w CRM) —
    /// obraz przycięty do proporcji całości, z niego część ekranu (y od góry obrazu, części — od dołu).
    private static func pictureCrop(image: Double, screen: Double, span: SceneGraphics.Span?) -> CGRect {
        guard let span else { return coverCrop(image: image, screen: screen) }
        let c = coverCrop(image: image, screen: span.width / span.height)
        let x0 = Double(c.minX), y0 = Double(c.minY), w = Double(c.width), h = Double(c.height)
        let x: Double = x0 + span.a0 * w
        let y: Double = y0 + (1 - span.b1) * h
        return CGRect(x: x, y: y, width: (span.a1 - span.a0) * w, height: (span.b1 - span.b0) * h)
    }

    /// Wycinek obrazu o proporcjach `image` wypełniający front o proporcjach `screen` (jak `coverCrop` w CRM).
    private static func coverCrop(image: Double, screen: Double) -> CGRect {
        guard image > 0, screen > 0, image.isFinite, screen.isFinite else { return CGRect(x: 0, y: 0, width: 1, height: 1) }
        if image > screen {
            let s = screen / image
            return CGRect(x: (1 - s) / 2, y: 0, width: s, height: 1)
        }
        let t = image / screen
        return CGRect(x: 0, y: (1 - t) / 2, width: 1, height: t)
    }

    private func material(_ color: NSColor, opacity: Double = 1, constant: Bool = false, doubleSided: Bool = false) -> SCNMaterial {
        let rgb = color.usingColorSpace(.sRGB) ?? NSColor(srgbRed: 0.5, green: 0.5, blue: 0.5, alpha: 1)
        let id = String(format: "%.3f-%.3f-%.3f-%.3f-%.2f-%d-%d", rgb.redComponent, rgb.greenComponent, rgb.blueComponent, rgb.alphaComponent,
                        opacity, constant ? 1 : 0, doubleSided ? 1 : 0)
        if let cached = materials[id] { return cached }
        let m = SCNMaterial()
        m.diffuse.contents = rgb
        m.lightingModel = constant ? .constant : .lambert
        m.transparency = CGFloat(opacity)
        m.isDoubleSided = doubleSided
        if opacity < 1 { m.writesToDepthBuffer = false }
        materials[id] = m
        return m
    }

    private func itemNode(_ item: SceneItem, key: ItemKey) -> SCNNode {
        let root = SCNNode()
        root.name = "item:\(item.id)"
        for solid in SceneGeometry.solids(item, entry(item), ceiling: key.ceiling > 0 ? key.ceiling : SceneRoom.defaultCeiling, support: key.support,
                                          stairsCover: key.stairsCover, plate: key.standPlate) {
            if let meshKey = solid.meshKey, let origin = solid.origin {
                // Siatka kompozycji dekoracji, bryły Meyer Sound, konstrukcji / urządzenia (`SceneStructures`) albo gotowego modelu
                // głośnika (`SceneLibrary`) w swoim układzie (wspólna geometria, własny materiał — zaznaczenie, przygaszenie),
                // obrócona o kierunek i pochylona o kąt skrzyni.
                let geometry: SCNGeometry
                if let mesh = SceneMeyer.mesh(forKey: meshKey) ?? SceneStructures.mesh(forKey: meshKey) ?? SceneLibrary.mesh(forKey: meshKey) {
                    geometry = meyerGeometry(meshKey, mesh)
                } else if let decor = item.decor {
                    geometry = decorGeometry(meshKey, decor, part: solid.meshPart)
                } else {
                    continue
                }
                let color = key.selected ? (solid.color.blended(withFraction: 0.55, of: Self.gold) ?? Self.gold) : solid.color
                let opacity = key.dimmed ? solid.opacity * 0.3 : solid.opacity
                // Światła (u413): szkło urządzenia świeci barwą światła (bez cieniowania), odbłyśnik lampy retro — połową (u414).
                if let lit = key.glow, !key.dimmed, let share = SceneStructures.glow[solid.color.hexString] {
                    geometry.materials = [material(SceneLights.glow(color: lit.color, level: lit.level * share), constant: true, doubleSided: true)]
                } else if meshKey.hasSuffix(":flame"), !key.dimmed {
                    // Płomienie świec na stołach (u473) świecą (sam kolor, bez cieniowania) — jak w CRM.
                    geometry.materials = [material(color, constant: true, doubleSided: true)]
                } else {
                    geometry.materials = [material(color, opacity: opacity, doubleSided: true)]
                }
                let node = SCNNode(geometry: geometry)
                node.position = Self.scn(origin.x, origin.y, origin.z)
                node.eulerAngles = SCNVector3(x: 0, y: CGFloat(solid.yaw * .pi / 180), z: CGFloat(-solid.pitch * .pi / 180))
                // Wzrost bawiącego się gościa (u559): skala całej siatki.
                if solid.meshScale != 1 { node.scale = SCNVector3(x: CGFloat(solid.meshScale), y: CGFloat(solid.meshScale), z: CGFloat(solid.meshScale)) }
                node.categoryBitMask = Self.itemMask
                if opacity < 1 { node.renderingOrder = 5 }
                root.addChildNode(node)
                continue
            }
            let geometry: SCNGeometry
            switch solid.shape {
            case .box:
                geometry = SCNBox(width: CGFloat(solid.forward), height: CGFloat(solid.height), length: CGFloat(solid.lateral), chamferRadius: 0)
            case .cylinder:
                geometry = SCNCylinder(radius: CGFloat(solid.forward / 2), height: CGFloat(solid.height))
            }
            let color = key.selected ? (solid.color.blended(withFraction: 0.55, of: Self.gold) ?? Self.gold) : solid.color
            let opacity = key.dimmed ? solid.opacity * 0.3 : solid.opacity
            geometry.materials = [material(color, opacity: opacity)]
            let node = SCNNode(geometry: geometry)
            node.position = Self.scn(solid.x, solid.y, solid.z)
            node.eulerAngles = SCNVector3(x: 0, y: CGFloat(solid.yaw * .pi / 180), z: CGFloat(-solid.pitch * .pi / 180))
            node.categoryBitMask = Self.itemMask
            if opacity < 1 { node.renderingOrder = 5 }
            root.addChildNode(node)
        }
        if let picture = pictureNode(item, key: key) { root.addChildNode(picture) }
        if let top = floorTopNode(item, key: key) { root.addChildNode(top) }
        if let number = key.number {
            let label = textNode("\(number)", color: Self.ink, height: 0.32)
            label.position = Self.scn(item.x, item.y, SceneGeometry.tableHeight + 0.006)
            label.categoryBitMask = Self.itemMask
            root.addChildNode(label)
        }
        return root
    }

    /// Grafika na froncie ekranu LED, telewizora albo ścianki (u398): płaszczyzna z obrazem przyciętym do proporcji frontu,
    /// 1 cm przed nim (SceneKit nie ma przesunięcia głębi jak WebGL w CRM — bliżej migotałaby z frontem z daleka).
    private func pictureNode(_ item: SceneItem, key: ItemKey) -> SCNNode? {
        guard let path = key.graphic, let image = store.graphicImages[path],
              let screen = SceneGeometry.screen(item, entry(item), gap: 0.01), screen.width > 0, screen.height > 0 else { return nil }
        let aspect = screen.width / screen.height
        let plane: SCNGeometry
        let m = SCNMaterial()
        let imageAspect = Double(image.width) / Double(max(1, image.height))
        // Wideo (u422): odtwarzacz jako obraz frontu, wycinek z proporcji klatki (klatka ma proporcje filmu); do gotowości
        // odtwarzacza — pierwsza klatka (plakat, te same proporcje).
        if let video = key.video, key.videoReady, let playback = videoScreen(key.player, video) {
            plane = croppedQuad(width: screen.width, height: screen.height, crop: Self.pictureCrop(image: imageAspect, screen: aspect, span: key.span))
            if playback.ready {
                m.diffuse.contents = playback.player
            } else {
                m.diffuse.contents = image
                playback.waiting.add(m)
            }
        } else if let span = key.span {
            // Wspólny obraz na kilka ekranów (u461): cały obraz, na froncie jego część.
            plane = croppedQuad(width: screen.width, height: screen.height, crop: Self.pictureCrop(image: imageAspect, screen: aspect, span: span))
            m.diffuse.contents = image
        } else {
            let cacheKey = "\(path)#\(String(format: "%.4f", aspect))"
            let cropped: CGImage
            if let cached = pictureCache[cacheKey] {
                cropped = cached
            } else {
                cropped = SceneGraphicFile.cover(image, aspect: aspect)
                if pictureCache.count > 32 { pictureCache.removeAll() }
                pictureCache[cacheKey] = cropped
            }
            plane = SCNPlane(width: CGFloat(screen.width), height: CGFloat(screen.height))
            m.diffuse.contents = cropped
        }
        m.diffuse.wrapS = .clamp
        m.diffuse.wrapT = .clamp
        // Jasność ekranu (u422): kolor obrazu × mnożnik.
        if key.gain < 0.999 { m.multiply.contents = NSColor(white: CGFloat(key.gain), alpha: 1) }
        m.lightingModel = .constant
        m.transparency = key.dimmed ? 0.3 : 1
        if key.dimmed { m.writesToDepthBuffer = false }
        plane.materials = [m]
        let node = SCNNode(geometry: plane)
        // Płaszczyzna SceneKit patrzy w +Z — obrót tak, by patrzyła w kierunek przodu elementu (prawa strona obrazu po prawej widza);
        // pochylony telewizor (u578) — najpierw pochył wokół poziomej osi płaszczyzny (przód w dół), potem kierunek przodu.
        if screen.pitch != 0 {
            node.transform = SCNMatrix4Mult(SCNMatrix4MakeRotation(CGFloat(screen.pitch * .pi / 180), 1, 0, 0),
                                            SCNMatrix4MakeRotation(CGFloat(screen.yaw * .pi / 180 + .pi / 2), 0, 1, 0))
        } else {
            node.eulerAngles = SCNVector3(x: 0, y: CGFloat(screen.yaw * .pi / 180 + .pi / 2), z: 0)
        }
        node.position = Self.scn(screen.center.x, screen.center.y, screen.center.z)
        node.categoryBitMask = Self.itemMask
        if key.dimmed { node.renderingOrder = 5 }
        return node
    }

    /// Nawierzchnia parkietu (u407, jak `itemFloorTop` w CRM): wzór (deski, płytki…) albo próbka ze zdjęcia powtarzana na wierzchu
    /// płyty — wzdłuż parkietu co `tile.x`, w poprzek co `tile.y` (obraz prosto patrząc z góry: prawo wzdłuż, góra w lewo parkietu).
    /// Płaszczyzna 6 mm nad płytą (SceneKit nie ma przesunięcia głębi jak WebGL — bliżej migotałaby z płytą z daleka).
    private func floorTopNode(_ item: SceneItem, key: ItemKey) -> SCNNode? {
        guard let floor = SceneFloor.of(item) else { return nil }
        let length = item.number("length", 6), width = item.number("width", 6)
        guard length > 0, width > 0 else { return nil }
        let image: CGImage
        let period: (x: Double, y: Double)
        if let sample = floor.sample {
            guard let loaded = store.graphicImages[sample.image] else { return nil }
            image = loaded
            period = (sample.tile.x, sample.tile.y)
        } else {
            let cacheKey = "floor:\(floor.kind.rawValue)#\(floor.resolvedColor)"
            if let cached = pictureCache[cacheKey] {
                image = cached
            } else {
                guard let made = SceneFloorPattern.image(floor) else { return nil }
                if pictureCache.count > 32 { pictureCache.removeAll() }
                pictureCache[cacheKey] = made
                image = made
            }
            let p = SceneFloorPattern.period(floor.kind)
            period = (p, p)
        }
        let plane = SCNPlane(width: CGFloat(length), height: CGFloat(width))
        let m = SCNMaterial()
        m.diffuse.contents = image
        m.diffuse.wrapS = .repeat
        m.diffuse.wrapT = .repeat
        m.diffuse.mipFilter = .linear
        m.diffuse.maxAnisotropy = 8
        // Powtórzenia wzdłuż i w poprzek; próbki liczone od narożnika na początku parkietu po jego prawej stronie (jak w CRM
        // i w plikach) — przesunięcie o całą szerokość, bo płaszczyzna liczy obraz od lewej krawędzi.
        var repeatTransform = SCNMatrix4MakeScale(CGFloat(length / period.x), CGFloat(width / period.y), 1)
        repeatTransform.m42 = -CGFloat(width / period.y)
        m.diffuse.contentsTransform = repeatTransform
        m.lightingModel = .lambert
        // Zaznaczony parkiet — wierzch w złotym odcieniu (płyta pod spodem jest zakryta).
        if key.selected { m.multiply.contents = NSColor.white.blended(withFraction: 0.55, of: Self.gold) ?? Self.gold }
        m.transparency = key.dimmed ? 0.3 : 1
        if key.dimmed { m.writesToDepthBuffer = false }
        plane.materials = [m]
        let surface = SCNNode(geometry: plane)
        // Płaszczyzna SceneKit leży w XY — położona na wierzchu: jej +Y w lewo parkietu (−Z sceny), środek w połowie długości.
        surface.eulerAngles = SCNVector3(x: -.pi / 2, y: 0, z: 0)
        surface.position = SCNVector3(x: CGFloat(length / 2), y: 0, z: 0)
        surface.categoryBitMask = Self.itemMask
        if key.dimmed { surface.renderingOrder = 5 }
        let node = SCNNode()
        node.position = Self.scn(item.x, item.y, item.z + 0.02 + 0.006)
        node.eulerAngles = SCNVector3(x: 0, y: CGFloat(item.rotation * .pi / 180), z: 0)
        node.addChildNode(surface)
        return node
    }

    /// Geometria części bryły Meyer Sound (kopia wspólnej siatki — materiał ustawia każdy węzeł osobno).
    private func meyerGeometry(_ key: String, _ mesh: MeyerMesh) -> SCNGeometry {
        if let cached = meyerGeometries[key] { return (cached.copy() as? SCNGeometry) ?? cached }
        let geometry = SceneMeyer.geometry(mesh)
        meyerGeometries[key] = geometry
        return (geometry.copy() as? SCNGeometry) ?? geometry
    }

    /// Geometria części kompozycji (kopia wspólnej siatki — materiał ustawia każdy węzeł osobno).
    private func decorGeometry(_ key: String, _ decor: DecorConfig, part: Int) -> SCNGeometry {
        let id = "\(key)#\(part)"
        if let cached = decorGeometries[id] { return (cached.copy() as? SCNGeometry) ?? cached }
        let parts = SceneDecor.parts(decor)
        guard parts.indices.contains(part) else { return SCNBox(width: 0.1, height: 0.1, length: 0.1, chamferRadius: 0) }
        let geometry = SceneDecor.geometry(parts[part])
        if decorGeometries.count > 64 { decorGeometries.removeAll() }
        decorGeometries[id] = geometry
        return (geometry.copy() as? SCNGeometry) ?? geometry
    }

    /// Napis leżący na płasko (czytelny z góry), wyśrodkowany w punkcie węzła.
    private func textNode(_ string: String, color: NSColor, height: Double) -> SCNNode {
        let text = SCNText(string: string, extrusionDepth: 0.1)
        text.font = NSFont.systemFont(ofSize: 10, weight: .semibold)
        text.flatness = 0.1
        text.materials = [material(color, constant: true)]
        let node = SCNNode(geometry: text)
        let (lo, hi) = node.boundingBox
        node.pivot = SCNMatrix4MakeTranslation((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, 0)
        let scale = CGFloat(height / 10)
        node.scale = SCNVector3(x: scale, y: scale, z: scale)
        node.eulerAngles = SCNVector3(x: -.pi / 2, y: 0, z: 0)
        return node
    }

    // MARK: Warstwy pomocnicze

    /// Linia odniesienia jako pas na podłodze (u541) między jej końcami, podpis „Linia odniesienia” i strzałka w stronę sali;
    /// zaznaczona — uchwyty końców (krążki). Bez zaznaczania brył (warstwa pomocnicza) — trafienie liczy `hitReference`.
    private func addReferenceBand(_ ref: SceneReference, selected: Bool, color: NSColor) {
        let length = SceneReferenceLine.length(ref)
        guard length > 1e-3 else { return }
        let mx = (ref.x1 + ref.x2) / 2, my = (ref.y1 + ref.y2) / 2
        let angle = SceneReferenceLine.angle(ref) * .pi / 180
        func flat(_ geometry: SCNGeometry, _ x: Double, _ y: Double, _ z: Double, yaw: Double) -> SCNNode {
            geometry.materials = [material(color, opacity: 0.95, constant: true)]
            let node = SCNNode(geometry: geometry)
            node.position = Self.scn(x, y, z)
            node.eulerAngles = SCNVector3(x: 0, y: CGFloat(yaw), z: 0)
            node.categoryBitMask = Self.venueMask
            node.renderingOrder = 32
            return node
        }
        overlayRoot.addChildNode(flat(SCNBox(width: CGFloat(length), height: 0.008, length: selected ? 0.09 : 0.06, chamferRadius: 0), mx, my, 0.03, yaw: angle))
        let n = SceneReferenceLine.normal(ref)
        // Strzałka (trójkąt z trzech pasów) 35 cm od środka w stronę sali.
        let tipX = mx + n.x * 0.45, tipY = my + n.y * 0.45
        let baseX = mx + n.x * 0.15, baseY = my + n.y * 0.15
        let ux = cos(angle) * 0.12, uy = sin(angle) * 0.12
        if let arrow = overlayLines([
            LayoutPoint3(baseX - ux, baseY - uy, 0.035), LayoutPoint3(tipX, tipY, 0.035),
            LayoutPoint3(baseX + ux, baseY + uy, 0.035), LayoutPoint3(tipX, tipY, 0.035),
            LayoutPoint3(mx, my, 0.035), LayoutPoint3(tipX, tipY, 0.035),
        ], color: color, opacity: 1) { overlayRoot.addChildNode(arrow) }
        // Podpis wzdłuż linii, po stronie przeciwnej do sali (płasko na podłodze — obrót wokół pionu w węźle nadrzędnym).
        let label = textNode("Linia odniesienia", color: color, height: 0.22)
        label.categoryBitMask = Self.venueMask
        label.renderingOrder = 33
        let holder = SCNNode()
        holder.position = Self.scn(mx - n.x * 0.3, my - n.y * 0.3, 0.06)
        holder.eulerAngles = SCNVector3(x: 0, y: CGFloat(angle), z: 0)
        holder.addChildNode(label)
        overlayRoot.addChildNode(holder)
        guard selected else { return }
        for (x, y) in [(ref.x1, ref.y1), (ref.x2, ref.y2)] {
            overlayRoot.addChildNode(flat(SCNCylinder(radius: 0.12, height: 0.012), x, y, 0.035, yaw: 0))
        }
    }

    /// Linia odniesienia pod kursorem (u541): `end` 1 / 2 — koniec (tylko zaznaczonej), 0 — sama linia; tolerancja ok. 10 pt widoku.
    private func hitReference(_ p: CGPoint) -> Int? {
        guard controller.showReference, controller.mode != .walk, let ref = store.referenceSetting,
              let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)),
              let near = onPlane(CGPoint(x: p.x + 10, y: p.y), point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return nil }
        let tolerance = max(0.08, hypot(near.x - at.x, near.y - at.y))
        if store.referenceSelected {
            if hypot(at.x - ref.x1, at.y - ref.y1) <= tolerance + 0.12 { return 1 }
            if hypot(at.x - ref.x2, at.y - ref.y2) <= tolerance + 0.12 { return 2 }
        }
        let d = SceneReferenceLine.segmentDistance(ref, at.x, at.y)
        return d.distance <= tolerance + 0.045 ? 0 : nil
    }

    /// Linie w przestrzeni (pary punktów w układzie rzutu) jednym węzłem, w stałym kolorze, rysowane na końcu.
    private func overlayLines(_ points: [LayoutPoint3], color: NSColor, opacity: Double) -> SCNNode? {
        guard points.count >= 2 else { return nil }
        let vertices = points.map { Self.scn($0.x, $0.y, $0.z) }
        let indices = (0..<Int32(vertices.count - vertices.count % 2)).map { $0 }
        let geometry = SCNGeometry(sources: [SCNGeometrySource(vertices: vertices)], elements: [SCNGeometryElement(indices: indices, primitiveType: .line)])
        let m = SCNMaterial()
        m.diffuse.contents = color
        m.lightingModel = .constant
        m.transparency = CGFloat(opacity)
        m.writesToDepthBuffer = false
        geometry.materials = [m]
        let node = SCNNode(geometry: geometry)
        node.renderingOrder = 30
        node.categoryBitMask = Self.venueMask
        return node
    }

    /// Mapa predykcji (u451) jako płaszczyzna z obrazem: SCNPlane pokazuje górę obrazu po +y rzutu (po obrocie), więc wiersze od końca.
    private func splNode(_ map: SceneLayout.SplMap) -> SCNNode? {
        let pixels = SceneLayout.splPixels(map)
        let rowBytes = map.cols * 4
        var flipped = [UInt8](repeating: 0, count: pixels.count)
        for r in 0..<map.rows {
            let src = (map.rows - 1 - r) * rowBytes
            flipped.replaceSubrange(r * rowBytes..<(r + 1) * rowBytes, with: pixels[src..<src + rowBytes])
        }
        guard let provider = CGDataProvider(data: Data(flipped) as CFData),
              let image = CGImage(width: map.cols, height: map.rows, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: rowBytes,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
        let plane = SCNPlane(width: CGFloat(Double(map.cols) * map.step), height: CGFloat(Double(map.rows) * map.step))
        let m = SCNMaterial()
        m.diffuse.contents = image
        m.lightingModel = .constant
        m.transparency = CGFloat(SceneLayout.Spl.opacity)
        m.writesToDepthBuffer = false
        m.isDoubleSided = true
        plane.materials = [m]
        let node = SCNNode(geometry: plane)
        node.eulerAngles.x = -.pi / 2
        node.position = Self.scn(map.x0 + Double(map.cols - 1) * map.step / 2, map.y0 + Double(map.rows - 1) * map.step / 2, AudienceKind.seated.ear)
        node.renderingOrder = 25
        node.categoryBitMask = Self.venueMask
        return node
    }

    /// Zaznaczony element z pierścieniem przejścia (bez warstwy „Przejścia” — tylko jego pierścień).
    private var selectedRing: String? {
        guard !controller.showRings, let id = store.selectedID,
              let item = store.items.first(where: { $0.id == id }), SceneLayout.ringKinds.contains(item.kind) else { return nil }
        return id
    }

    private func syncOverlay() {
        let key = OverlayKey(items: store.items, axis: controller.showAxis ? store.axis.axis : nil,
                             reference: controller.showReference ? store.referenceSetting : nil,
                             referenceSelected: controller.showReference && store.referenceSelected, selected: store.selectedID,
                             passage: store.passage, walls: store.wallSegments,
                             layers: [controller.showAxis, controller.showRings, controller.showCoverage, controller.showPower, controller.showSpl],
                             bounds: bounds,
                             power: controller.showPower ? store.power?.points ?? [] : [], ringOf: selectedRing)
        guard key != overlayKey else { return }
        overlayKey = key
        overlayRoot.childNodes.forEach { $0.removeFromParentNode() }
        var area = CGRect(x: -10, y: -10, width: 20, height: 20)
        if let bounds {
            area = bounds
        } else if let x0 = store.items.map(\.x).min(), let x1 = store.items.map(\.x).max(),
                  let y0 = store.items.map(\.y).min(), let y1 = store.items.map(\.y).max() {
            area = CGRect(x: x0 - 5, y: y0 - 5, width: x1 - x0 + 10, height: y1 - y0 + 10)
        }
        if let axis = key.axis, let segment = SceneLayout.axisSegment(axis, bounds: area),
           let node = overlayLines([LayoutPoint3(Double(segment.0.x), Double(segment.0.y), 0.02), LayoutPoint3(Double(segment.1.x), Double(segment.1.y), 0.02)],
                                   color: NSColor(red: 0.84, green: 0.20, blue: 0.42, alpha: 1), opacity: 0.85) {
            overlayRoot.addChildNode(node)
        }
        // Linia odniesienia (przedłużona na całą salę) i wymiar od niej do najbliższego punktu zaznaczonego elementu (u398).
        if let ref = key.reference {
            let teal = NSColor(red: 0.04, green: 0.45, blue: 0.52, alpha: 1)
            if let segment = SceneReferenceLine.segment(ref, bounds: area),
               let node = overlayLines([LayoutPoint3(Double(segment.0.x), Double(segment.0.y), 0.025), LayoutPoint3(Double(segment.1.x), Double(segment.1.y), 0.025)],
                                       color: teal, opacity: 0.95) {
                overlayRoot.addChildNode(node)
            }
            // Widoczna linia (u541): pas 6 cm między końcami, podpis, strzałka w stronę sali; zaznaczona — złota z uchwytami końców.
            addReferenceBand(ref, selected: key.referenceSelected, color: key.referenceSelected ? Self.gold : teal)
            if let id = key.selected, let item = store.items.first(where: { $0.id == id }) {
                let d = SceneReferenceLine.distance(item, entry(item), ref)
                let n = SceneReferenceLine.normal(ref)
                let px = Double(d.point.x), py = Double(d.point.y)
                let fx = px - n.x * d.nearest, fy = py - n.y * d.nearest
                let ux = -n.y * 0.15, uy = n.x * 0.15
                let points = [
                    LayoutPoint3(fx, fy, 0.05), LayoutPoint3(px, py, 0.05),
                    LayoutPoint3(fx - ux, fy - uy, 0.05), LayoutPoint3(fx + ux, fy + uy, 0.05),
                    LayoutPoint3(px - ux, py - uy, 0.05), LayoutPoint3(px + ux, py + uy, 0.05),
                ]
                if let node = overlayLines(points, color: teal, opacity: 1) { overlayRoot.addChildNode(node) }
                let label = textNode(String(format: "%.2f m", abs(d.nearest)).replacingOccurrences(of: ".", with: ","), color: teal, height: 0.3)
                label.position = Self.scn((fx + px) / 2 + n.y * 0.3, (fy + py) / 2 - n.x * 0.3, 0.06)
                label.categoryBitMask = Self.venueMask
                label.renderingOrder = 31
                overlayRoot.addChildNode(label)
            }
        }
        var found = 0
        if controller.showRings || key.ringOf != nil {
            let result = SceneLayout.clearance(store.items, entry: entry, passage: store.passage, walls: store.wallSegments)
            if controller.showRings { found = result.conflicts }
            for conflict in [false, true] {
                var points: [LayoutPoint3] = []
                for ring in result.rings where ring.conflict == conflict && (key.ringOf == nil || ring.id == key.ringOf) {
                    for (k, p) in ring.points.enumerated() {
                        let q = ring.points[(k + 1) % ring.points.count]
                        points.append(LayoutPoint3(Double(p.x), Double(p.y), 0.015))
                        points.append(LayoutPoint3(Double(q.x), Double(q.y), 0.015))
                    }
                }
                let color = conflict ? NSColor(red: 0.88, green: 0.19, blue: 0.19, alpha: 1) : NSColor(red: 0.18, green: 0.62, blue: 0.27, alpha: 1)
                if let node = overlayLines(points, color: color, opacity: 0.9) { overlayRoot.addChildNode(node) }
            }
        }
        if controller.showCoverage {
            let standing = SceneLayout.standingAreas(store.items)
            let reach = min(80, max(20, hypot(Double(area.width), Double(area.height))))
            var aim: [LayoutPoint3] = [], edges: [LayoutPoint3] = [], marks: [LayoutPoint3] = []
            for item in store.items {
                guard let cover = SceneLayout.coverage(item, entry(item), standing: standing, maxLength: reach) else { continue }
                for ray in cover.rays {
                    if ray.aim { aim += [ray.from, ray.to] } else { edges += [ray.from, ray.to] }
                    if ray.aim && ray.hit {
                        let p: LayoutPoint3 = ray.to
                        let dx = LayoutPoint3(0.25, 0, 0), dy = LayoutPoint3(0, 0.25, 0)
                        marks.append(p - dx); marks.append(p + dx)
                        marks.append(p - dy); marks.append(p + dy)
                    }
                }
                if let footprint = cover.footprint {
                    for (k, p) in footprint.enumerated() { marks += [p, footprint[(k + 1) % footprint.count]] }
                }
            }
            let orange = NSColor(red: 0.91, green: 0.35, blue: 0.05, alpha: 1)
            if let node = overlayLines(aim, color: orange, opacity: 0.95) { overlayRoot.addChildNode(node) }
            if let node = overlayLines(edges, color: orange, opacity: 0.45) { overlayRoot.addChildNode(node) }
            if let node = overlayLines(marks, color: NSColor(red: 0.79, green: 0.16, blue: 0.16, alpha: 1), opacity: 0.9) { overlayRoot.addChildNode(node) }
        }
        // Predykcja ciśnienia (u451): mapa barw na wysokości uszu siedzących (1,2 m), półprzezroczysta.
        if controller.showSpl, let map = SceneLayout.splPrediction(store.items, entry: { entry($0) },
                                                                    bounds: (Double(area.minX), Double(area.minY), Double(area.maxX), Double(area.maxY))),
           let node = splNode(map) {
            overlayRoot.addChildNode(node)
        }
        // Źródła prądu: słupki (230 V — niebieskie walce, 400 V — czerwone prostopadłościany), podpis i linie od sprzętu.
        if controller.showPower {
            let blue = NSColor(red: 0.11, green: 0.49, blue: 0.84, alpha: 1), red = NSColor(red: 0.88, green: 0.19, blue: 0.19, alpha: 1)
            for point in key.power {
                guard let at = point.at else { continue }
                let geometry: SCNGeometry = point.voltage == 230 ? SCNCylinder(radius: 0.15, height: 0.6) : SCNBox(width: 0.3, height: 0.6, length: 0.3, chamferRadius: 0.02)
                geometry.materials = [material(point.voltage == 230 ? blue : red)]
                let node = SCNNode(geometry: geometry)
                node.position = Self.scn(at.x, at.y, 0.3)
                node.categoryBitMask = Self.venueMask
                overlayRoot.addChildNode(node)
                let label = textNode(point.voltage == 230 ? "230 V" : point.label.components(separatedBy: " · ").first ?? "400 V",
                                     color: point.voltage == 230 ? blue : red, height: 0.28)
                label.position = Self.scn(at.x, at.y + 0.45, 0.62)
                label.categoryBitMask = Self.venueMask
                overlayRoot.addChildNode(label)
            }
            var links: [LayoutPoint3] = []
            for (from, to) in store.powerLoad.links {
                links.append(LayoutPoint3(Double(from.x), Double(from.y), 0.03))
                links.append(LayoutPoint3(Double(to.x), Double(to.y), 0.03))
            }
            if let node = overlayLines(links, color: NSColor(red: 0.96, green: 0.62, blue: 0.0, alpha: 1), opacity: 0.8) { overlayRoot.addChildNode(node) }
        }
        // Zmiana stanu poza aktualizacją widoku SwiftUI.
        if found != controller.conflicts {
            DispatchQueue.main.async { [weak self] in self?.controller.conflicts = found }
        }
    }

    // MARK: Uchwyty trybu „Sala”

    /// Tryb „Sala” z prawem zmian: uchwyty, rysowanie obszarów.
    private var editingRoom: Bool { store.editorMode == .room && store.canEdit }
    /// Sala bez rzutu z narożnikami do przeciągania (tylko w trybie „Sala”).
    private var shapeRoom: SceneRoom? { editingRoom && store.payload?.plan == nil ? store.room : nil }

    private func syncHandles() {
        let key: HandlesKey? = editingRoom ? HandlesKey(room: shapeRoom, shapes: store.shapes) : nil
        guard key != handlesKey else { return }
        handlesKey = key
        handlesRoot.childNodes.forEach { $0.removeFromParentNode() }
        guard key != nil else { return }
        // Uchwyty widać także przez ściany (bez testu głębi, rysowane na końcu).
        func onTop(_ color: NSColor) -> SCNMaterial {
            let m = SCNMaterial()
            m.diffuse.contents = color
            m.lightingModel = .constant
            m.readsFromDepthBuffer = false
            return m
        }
        let pts = shapeRoom?.editable.outline ?? []
        for (i, p) in pts.enumerated() {
            guard let room = shapeRoom else { break }
            let box = SCNBox(width: 0.4, height: 0.4, length: 0.4, chamferRadius: 0.04)
            box.materials = [onTop(Self.gold)]
            let node = SCNNode(geometry: box)
            node.name = "vertex:\(i)"
            node.position = Self.scn(Double(p.x), Double(p.y), 0.2)
            node.categoryBitMask = Self.handleMask
            node.renderingOrder = 20
            handlesRoot.addChildNode(node)
            let mid = room.edgeMidpoint(i)
            let dot = SCNCylinder(radius: 0.15, height: 0.3)
            dot.materials = [onTop(.white)]
            let edge = SCNNode(geometry: dot)
            edge.name = "edge:\(i)"
            edge.position = Self.scn(Double(mid.x), Double(mid.y), 0.15)
            edge.categoryBitMask = Self.handleMask
            edge.renderingOrder = 19
            handlesRoot.addChildNode(edge)
        }
        // Obszary sali: obrysy (dodane — zielone, odjęte — czerwone, części wspólne — niebieskie), środek do przesuwania,
        // biały narożnik — rozmiar.
        for (i, shape) in store.shapes.enumerated() {
            let color = shape.op.color
            let ring = shape.ring
            var flat: [Double] = []
            for k in ring.indices {
                let a = ring[k], b = ring[(k + 1) % ring.count]
                flat += [Double(a.x), Double(a.y), Double(b.x), Double(b.y)]
            }
            if let geometry = Self.lineGeometry(flat, z: 0.02) {
                geometry.materials = [onTop(color)]
                let outline = SCNNode(geometry: geometry)
                outline.renderingOrder = 18
                handlesRoot.addChildNode(outline)
            }
            let disc = SCNCylinder(radius: 0.25, height: 0.3)
            disc.materials = [onTop(color)]
            let center = SCNNode(geometry: disc)
            center.name = "shape:\(i)"
            center.position = Self.scn(shape.x, shape.y, 0.15)
            center.categoryBitMask = Self.handleMask
            center.renderingOrder = 21
            handlesRoot.addChildNode(center)
            let box = SCNBox(width: 0.3, height: 0.3, length: 0.3, chamferRadius: 0.03)
            box.materials = [onTop(.white)]
            let corner = SCNNode(geometry: box)
            corner.name = "size:\(i)"
            corner.position = Self.scn(Double(shape.corner.x), Double(shape.corner.y), 0.15)
            corner.categoryBitMask = Self.handleMask
            corner.renderingOrder = 22
            handlesRoot.addChildNode(corner)
        }
    }

    /// Uchwyt pod kursorem: `vertex` / `edge` (sala bazowa), `shape` / `size` (kształt sali) i jego numer.
    private func hitHandle(_ p: CGPoint) -> (kind: String, index: Int)? {
        guard let view else { return nil }
        let results = view.hitTest(p, options: [.categoryBitMask: Self.handleMask, .searchMode: SCNHitTestSearchMode.all.rawValue])
        var found: [(kind: String, index: Int)] = []
        for result in results {
            guard let name = result.node.name else { continue }
            let parts = name.split(separator: ":")
            guard parts.count == 2, let index = Int(parts[1]) else { continue }
            found.append((kind: String(parts[0]), index: index))
        }
        // Uchwyty kształtów przed narożnikami sali (kształt na ścianie ma środek na krawędzi sali).
        for kind in ["size", "shape", "vertex", "edge"] {
            if let hit = found.first(where: { $0.kind == kind }) { return hit }
        }
        return nil
    }

    // MARK: Sala

    private static func quads(_ flat: [Double], height: Double) -> SCNGeometry? {
        let count = flat.count / 4
        guard count > 0, height > 0 else { return nil }
        var vertices: [SCNVector3] = []
        var normals: [SCNVector3] = []
        var indices: [Int32] = []
        vertices.reserveCapacity(count * 4)
        normals.reserveCapacity(count * 4)
        indices.reserveCapacity(count * 6)
        for i in 0..<count {
            let x1 = flat[i * 4], y1 = flat[i * 4 + 1], x2 = flat[i * 4 + 2], y2 = flat[i * 4 + 3]
            let length = hypot(x2 - x1, y2 - y1)
            guard length > 1e-6 else { continue }
            let normal = scn(-(y2 - y1) / length, (x2 - x1) / length, 0)
            let base = Int32(vertices.count)
            vertices += [scn(x1, y1, 0), scn(x2, y2, 0), scn(x2, y2, height), scn(x1, y1, height)]
            normals += [normal, normal, normal, normal]
            indices += [base, base + 1, base + 2, base, base + 2, base + 3]
        }
        guard !indices.isEmpty else { return nil }
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), SCNGeometrySource(normals: normals)],
                           elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
    }

    /// Ściany w trybie świateł (u413): jednostronne, przodem do środka sali — z wnętrza widać ścianę (oświetloną), a ściana między
    /// kamerą a salą (widziana od tyłu) jest pomijana i nie zasłania wnętrza.
    private static func inwardQuads(_ flat: [Double], height: Double, center: SIMD2<Double>) -> SCNGeometry? {
        let count = flat.count / 4
        guard count > 0, height > 0 else { return nil }
        var vertices: [SCNVector3] = []
        var normals: [SCNVector3] = []
        var indices: [Int32] = []
        for i in 0..<count {
            var x1 = flat[i * 4], y1 = flat[i * 4 + 1], x2 = flat[i * 4 + 2], y2 = flat[i * 4 + 3]
            let length = hypot(x2 - x1, y2 - y1)
            guard length > 1e-6 else { continue }
            // Przód trójkątów (przeciwnie do wskazówek zegara) patrzy w prawo od kierunku odcinka — odcinek odwrócony, gdy środek
            // sali jest po lewej.
            let left = SIMD2<Double>(-(y2 - y1), x2 - x1) / length
            let mid = SIMD2<Double>((x1 + x2) / 2, (y1 + y2) / 2)
            if ((center - mid) * left).sum() > 0 { swap(&x1, &x2); swap(&y1, &y2) }
            let inward = scn((y2 - y1) / length, -(x2 - x1) / length, 0)
            let base = Int32(vertices.count)
            vertices += [scn(x1, y1, 0), scn(x2, y2, 0), scn(x2, y2, height), scn(x1, y1, height)]
            normals += [inward, inward, inward, inward]
            indices += [base, base + 1, base + 2, base, base + 2, base + 3]
        }
        guard !indices.isEmpty else { return nil }
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), SCNGeometrySource(normals: normals)],
                           elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
    }

    private static func lineGeometry(_ flat: [Double], z: Double) -> SCNGeometry? {
        let count = flat.count / 4
        guard count > 0 else { return nil }
        var vertices: [SCNVector3] = []
        vertices.reserveCapacity(count * 2)
        for i in 0..<count {
            vertices.append(scn(flat[i * 4], flat[i * 4 + 1], z))
            vertices.append(scn(flat[i * 4 + 2], flat[i * 4 + 3], z))
        }
        let indices = (0..<Int32(vertices.count)).map { $0 }
        return SCNGeometry(sources: [SCNGeometrySource(vertices: vertices)], elements: [SCNGeometryElement(indices: indices, primitiveType: .line)])
    }

    private func floorNode(_ outline: [[Double]], color: NSColor, pattern: SCNMaterial? = nil) -> SCNNode? {
        floorNode(rings: [outline.filter { $0.count > 1 }.map { CGPoint(x: $0[0], y: $0[1]) }], color: color, pattern: pattern)
    }

    /// Wzór podłogi (deski, płytki…) — obraz z `SceneFloorPattern`, rysowany raz na rodzaj i kolor.
    private var floorImage: (key: String, image: CGImage)?

    /// Materiał podłogi ze wzorem: obraz powtarzany co okres wzoru; współrzędne tekstury z położenia na rzucie (w układzie kształtu
    /// podłogi — punkty ścieżki to metry rzutu), jak w CRM.
    private func floorMaterial(_ floor: SceneFloor) -> SCNMaterial? {
        if floor.kind == .photo {
            // Próbka ze zdjęcia (u407): obraz powtarzany co `tile.x` wzdłuż osi X rzutu i co `tile.y` wzdłuż Y — prosto patrząc z góry
            // (jak `setFloor(…, upright)` w CRM); do wczytania obrazu — średni kolor próbki.
            guard let sample = floor.sample, let image = store.graphicImages[sample.image] else {
                return material(NSColor(hex: floor.resolvedColor) ?? .white)
            }
            let m = SCNMaterial()
            m.diffuse.contents = image
            m.diffuse.wrapS = .repeat
            m.diffuse.wrapT = .repeat
            m.diffuse.mipFilter = .linear
            m.diffuse.maxAnisotropy = 8
            m.lightingModel = .lambert
            let scale = String(format: "%.6f", 1 / sample.tile.x)
            let ratio = String(format: "%.6f", -sample.tile.x / sample.tile.y)
            m.shaderModifiers = [.geometry: "_geometry.texcoords[0] = _geometry.position.xy * \(scale);\n_geometry.texcoords[0].y *= \(ratio);"]
            return m
        }
        let key = "\(floor.kind.rawValue)#\(floor.resolvedColor)"
        let image: CGImage
        if let cached = floorImage, cached.key == key {
            image = cached.image
        } else {
            guard let made = SceneFloorPattern.image(floor) else { return nil }
            floorImage = (key, made)
            image = made
        }
        let m = SCNMaterial()
        m.diffuse.contents = image
        m.diffuse.wrapS = .repeat
        m.diffuse.wrapT = .repeat
        m.diffuse.mipFilter = .linear
        m.diffuse.maxAnisotropy = 8
        m.lightingModel = .lambert
        let scale = String(format: "%.6f", 1 / SceneFloorPattern.period(floor.kind))
        m.shaderModifiers = [.geometry: "_geometry.texcoords[0] = _geometry.position.xy * \(scale);"]
        return m
    }

    /// Podłoga z pierścieni (sala z kształtami: obrysy i otwory — reguła parzystości wycina otwory).
    private func floorNode(rings: [[CGPoint]], color: NSColor, pattern: SCNMaterial? = nil) -> SCNNode? {
        let path = NSBezierPath()
        path.windingRule = .evenOdd
        for points in rings where points.count >= 3 {
            path.move(to: points[0])
            for p in points.dropFirst() { path.line(to: p) }
            path.close()
        }
        guard !path.isEmpty else { return nil }
        let shape = SCNShape(path: path, extrusionDepth: 0.01)
        shape.materials = [pattern ?? material(color)]
        let node = SCNNode(geometry: shape)
        node.eulerAngles = SCNVector3(x: -.pi / 2, y: 0, z: 0)
        node.position = SCNVector3(x: 0, y: -0.005, z: 0)
        node.categoryBitMask = Self.venueMask
        node.renderingOrder = Self.floorOrder
        return node
    }

    /// Kolejność rysowania podłóg: przed wszystkim innym (strefy podłogi zaraz po nich, bez zapisu głębi — u411).
    private static let floorOrder = -100

    private func buildVenue(_ key: VenueKey) {
        venueRoot.childNodes.filter { $0 !== wallsRoot }.forEach { $0.removeFromParentNode() }
        wallsRoot.childNodes.forEach { $0.removeFromParentNode() }
        partitionNodes = []
        var walls: [Double] = []
        var partitions: [Double] = []
        var floors: [(outline: [[Double]], chosen: Bool)] = []
        bounds = nil
        let pattern = key.floor.flatMap { floorMaterial($0) }
        if key.lines != nil || !key.parts.isEmpty {
            walls = key.lines?.linie.sciany ?? []
            partitions = key.lines?.linie.podzialy ?? []
            for part in key.parts where part.outline.count >= 3 {
                floors.append((part.outline, key.chosen.isEmpty || key.chosen.contains(part.name)))
            }
            if let z = key.lines?.zakres, z.count == 4 {
                bounds = CGRect(x: z[0], y: z[1], width: z[2] - z[0], height: z[3] - z[1])
            } else {
                let pts = key.parts.flatMap(\.outline).filter { $0.count > 1 }
                if let x0 = pts.map({ $0[0] }).min(), let x1 = pts.map({ $0[0] }).max(), let y0 = pts.map({ $0[1] }).min(), let y1 = pts.map({ $0[1] }).max() {
                    bounds = CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
                }
            }
            if floors.isEmpty, let b = bounds {
                let x0 = Double(b.minX), x1 = Double(b.maxX), y0 = Double(b.minY), y1 = Double(b.maxY)
                floors.append(([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true))
            }
            // Obszary na rzucie: podłoga wybranych części z obszarami, ściany z rzutu i z krawędzi obszarów.
            if !key.shapes.isEmpty {
                let bases = SceneRoomShapes.venueBases(parts: key.parts, chosen: key.chosen, zakres: key.lines?.zakres)
                let region = SceneRoomRegion.compose(bases: bases, shapes: key.shapes)
                floors = floors.filter { !$0.chosen }
                if let node = floorNode(rings: region.rings, color: .white, pattern: pattern) { venueRoot.addChildNode(node) }
                walls += region.shapeWalls
                if let reach = SceneRoomShapes.bounds(region.rings) { bounds = bounds.map { $0.union(reach) } ?? reach }
            }
        } else if let room = key.room {
            // Sala z wymiarów albo z własnym kształtem (narożniki, łuki) i obszarami z trybu „Sala”.
            let region = room.region(key.shapes)
            bounds = SceneRoomRegion.bounds(region.walls) ?? room.baseBounds
            walls = region.walls
            if let node = floorNode(rings: region.rings, color: .white, pattern: pattern) { venueRoot.addChildNode(node) }
        }
        for floor in floors {
            if let node = floorNode(floor.outline, color: floor.chosen ? .white : NSColor(red: 0.87, green: 0.86, blue: 0.83, alpha: 1),
                                    pattern: floor.chosen ? pattern : nil) {
                venueRoot.addChildNode(node)
            }
        }
        // Strefy podłogi (u411, obszary „Podłoga” trybu „Sala”): nawierzchnia jak podłoga sali, wierzch 2 mm nad nią. Rysowane po
        // podłodze sali, po kolei z listy i bez zapisu głębi (jak w CRM) — nachodzące strefy nie migoczą, na wierzchu jest późniejsza.
        for (index, shape) in key.shapes.filter({ $0.op == .floor }).enumerated() {
            let zone = shape.floor ?? SceneRoomShape.floorDefault
            if let node = floorNode(rings: [shape.ring], color: NSColor(hex: zone.resolvedColor) ?? .gray, pattern: floorMaterial(zone)) {
                node.position.y += 0.002
                node.renderingOrder = Self.floorOrder + 1 + index
                // Kopia materiału — materiały kolorów są wspólne dla całej sceny.
                node.geometry?.materials = (node.geometry?.materials ?? []).compactMap { source in
                    let copy = source.copy() as? SCNMaterial
                    copy?.writesToDepthBuffer = false
                    return copy
                }
                venueRoot.addChildNode(node)
            }
        }
        if let b = bounds {
            let x0 = Double(b.minX), x1 = Double(b.maxX), y0 = Double(b.minY), y1 = Double(b.maxY)
            let extent = max(x1 - x0, y1 - y0)
            let step: Double = extent > 200 ? (extent / 200).rounded(.up) : 1
            var grid: [Double] = []
            var x = (x0 / step).rounded(.up) * step
            while x <= x1 + 1e-9 { grid += [x, y0, x, y1]; x += step }
            var y = (y0 / step).rounded(.up) * step
            while y <= y1 + 1e-9 { grid += [x0, y, x1, y]; y += step }
            addLines(grid, z: 0.003, color: NSColor(red: 0.81, green: 0.80, blue: 0.75, alpha: 1))
        }
        addLines(key.lines?.linie.inne ?? [], z: 0.006, color: NSColor(red: 0.72, green: 0.71, blue: 0.67, alpha: 1))
        addLines(key.lines?.linie.drzwi ?? [], z: 0.008, color: NSColor(red: 0.16, green: 0.62, blue: 0.56, alpha: 1))
        if let line = addLines(partitions, z: 0.01, color: NSColor(red: 0.88, green: 0.48, blue: 0.12, alpha: 1)) { partitionNodes.append(line) }
        addLines(walls, z: 0.012, color: Self.ink)
        venueWalls = walls
        if let geometry = Self.quads(walls, height: key.ceiling) {
            geometry.materials = [material(NSColor(red: 0.62, green: 0.64, blue: 0.70, alpha: 1), opacity: 0.28, doubleSided: true)]
            let node = SCNNode(geometry: geometry)
            node.name = Self.plainWalls
            node.renderingOrder = 10
            node.categoryBitMask = Self.venueMask
            wallsRoot.addChildNode(node)
        }
        // Tryb świateł (u413): ściany nieprzezroczyste, oświetlone od środka sali (widoczne tylko w trybie świateł).
        if let b = bounds, let geometry = Self.inwardQuads(walls, height: key.ceiling, center: SIMD2(Double(b.midX), Double(b.midY))) {
            geometry.materials = [material(NSColor(red: 0.6, green: 0.6, blue: 0.62, alpha: 1))]
            let node = SCNNode(geometry: geometry)
            node.name = Self.litWalls
            node.categoryBitMask = Self.venueMask
            node.isHidden = true
            wallsRoot.addChildNode(node)
        }
        if let geometry = Self.quads(partitions, height: key.ceiling) {
            geometry.materials = [material(NSColor(red: 0.88, green: 0.48, blue: 0.12, alpha: 1), opacity: 0.18, doubleSided: true)]
            let node = SCNNode(geometry: geometry)
            node.renderingOrder = 11
            node.categoryBitMask = Self.venueMask
            wallsRoot.addChildNode(node)
            partitionNodes.append(node)
        }
        for part in key.parts where part.outline.count >= 3 {
            let cx = part.outline.map { $0[0] }.reduce(0, +) / Double(part.outline.count)
            let cy = part.outline.map { $0.count > 1 ? $0[1] : 0 }.reduce(0, +) / Double(part.outline.count)
            let label = textNode(part.name.uppercased(), color: NSColor(red: 0.12, green: 0.14, blue: 0.19, alpha: 0.35), height: 0.6)
            label.position = Self.scn(cx, cy, 0.02)
            label.categoryBitMask = Self.venueMask
            venueRoot.addChildNode(label)
        }
    }

    @discardableResult private func addLines(_ flat: [Double], z: Double, color: NSColor) -> SCNNode? {
        guard let geometry = Self.lineGeometry(flat, z: z) else { return nil }
        geometry.materials = [material(color, constant: true)]
        let node = SCNNode(geometry: geometry)
        node.name = Self.lineName
        node.categoryBitMask = Self.venueMask
        venueRoot.addChildNode(node)
        return node
    }

    private static let plainWalls = "walls.plain"
    private static let litWalls = "walls.lit"
    private static let lineName = "venue.line"

    // MARK: Światła (u413)

    /// Tryb świateł: sala przygaszona (tło, światło ogólne), ściany oświetlane od środka, linie przygaszone; urządzenia —
    /// reflektory na bryłach (najwyżej `maxSpots` — SceneKit oświetla bryłę najwyżej 8 światłami), snopy w dymie, poświaty
    /// soczewek i plamy na podłodze i ścianach (rysowane, bo podłogę i ściany SceneKit oświetliłby tylko 8 światłami).
    private func syncLights(ceiling: Double) {
        var lighting = store.lighting
        // na żywo z Mavinci LIVE światła są zawsze włączone (sala przygaszona)
        if controller.live { lighting.on = true }
        let on = lighting.on
        let items = sceneItems
        // Kule lustrzane (u453) też — odbijają światło głów spot / beam.
        let fixtures = items.filter { $0.kind == .fixture || $0.kind == .mirror_ball }
        let key = LightsKey(fixtures: on ? fixtures : [], sizes: on ? fixtures.map { entry($0)?.size } : [],
                            looks: on ? fixtures.map { SceneStructures.look(entry($0)) } : [], lighting: on ? lighting : .standard,
                            ceiling: ceiling, walls: on ? venueWalls : [],
                            gobosReady: on ? fixtures.map { f in f.params["gobo"]?.string.flatMap(SceneGobos.file).map { store.graphicImages[$0] != nil } ?? true } : [])
        for node in wallsRoot.childNodes {
            if node.name == Self.litWalls { node.isHidden = !on } else if node.name == Self.plainWalls { node.isHidden = on }
        }
        for node in venueRoot.childNodes where node.name == Self.lineName { node.opacity = on ? 0.3 : 1 }
        guard key != lightsKey else { return }
        lightsKey = key
        lightsRoot.childNodes.forEach { $0.removeFromParentNode() }
        let ambient = lighting.ambient / 100
        view?.backgroundColor = on ? NSColor(red: 0.03, green: 0.03, blue: 0.04, alpha: 1) : NSColor(red: 0.957, green: 0.953, blue: 0.933, alpha: 1)
        scene.background.contents = view?.backgroundColor
        ambientNode.light?.intensity = CGFloat(on ? 480 * ambient : 480)
        sunNode.light?.intensity = CGFloat(on ? 650 * ambient : 650)
        fillNode.light?.intensity = CGFloat(on ? 260 * ambient : 260)
        guard on else { glowByItem = [:]; return }
        let lights = SceneLights.lights(items, entry: { self.entry($0) }, ceiling: ceiling, walls: venueWalls)
        glowByItem = Dictionary(lights.map { ($0.itemID, $0) }, uniquingKeysWith: { a, _ in a })
        let haze = lighting.haze / 100
        var spots = 0
        for light in lights where light.level > 0 {
            let color = (NSColor(hex: light.color) ?? .white).usingColorSpace(.sRGB) ?? .white
            let rgb = SIMD3<Double>(Double(color.redComponent), Double(color.greenComponent), Double(color.blueComponent))
            // Gobo (u423): tarcza (obraz i piksele) — wzór od razu, własne po wczytaniu obrazu (do tego czasu bez gobo).
            let gobo = light.gobo.flatMap { goboTarget($0) }
            if spots < Self.maxSpots {
                spots += 1
                lightsRoot.addChildNode(spotNode(light, color: color, gobo: gobo))
            }
            if haze > 0, let beam = beamNode(light, rgb: rgb, haze: haze * (gobo?.transmit ?? 1)) { lightsRoot.addChildNode(beam) }
            if let pool = poolNode(light, rgb: rgb, gobo: gobo) { lightsRoot.addChildNode(pool) }
            for cell in light.cells { lightsRoot.addChildNode(haloNode(cell, light: light, rgb: rgb)) }
        }
    }

    private static let maxSpots = 32

    private static func vec(_ p: SIMD3<Double>) -> SCNVector3 { scn(p.x, p.y, p.z) }

    /// Tarcza gobo do rysowania: obraz (negatyw — odwrócony), piksele (wiersz 0 — góra), część przepuszczająca światło.
    private struct GoboTarget {
        let image: CGImage
        let pixels: [UInt8]
        let invert: Bool
        let transmit: Double
    }
    /// Tarcze gobo według klucza i negatywu (obraz, piksele, część przepuszczająca światło).
    private var goboCache: [String: GoboTarget] = [:]

    private func goboTarget(_ gobo: FixtureGobo) -> GoboTarget? {
        let cacheKey = "\(gobo.key)|\(gobo.invert)"
        if let cached = goboCache[cacheKey] { return cached }
        let file = SceneGobos.file(gobo.key).flatMap { store.graphicImages[$0] }
        if SceneGobos.file(gobo.key) != nil && file == nil { return nil }
        guard let base = SceneGobos.image(gobo.key, file: file), var bitmap = SceneGobos.bitmap(base) else { return nil }
        var image = base
        if gobo.invert {
            // Negatyw: w kole tarczy jasność odwrócona, poza kołem dalej czarno.
            let n = SceneGobos.side
            let c = Double(n) / 2, r2 = pow(c * 0.98, 2)
            for y in 0..<n {
                for x in 0..<n {
                    let inside = pow(Double(x) + 0.5 - c, 2) + pow(Double(y) + 0.5 - c, 2) <= r2
                    bitmap.pixels[y * n + x] = inside ? 255 - bitmap.pixels[y * n + x] : 0
                }
            }
            bitmap.open = 1 - bitmap.open
            let data = Data(bitmap.pixels)
            if let provider = CGDataProvider(data: data as CFData),
               let made = CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: provider, decode: nil,
                                  shouldInterpolate: true, intent: .defaultIntent) {
                image = made
            }
        }
        let target = GoboTarget(image: image, pixels: bitmap.pixels, invert: gobo.invert, transmit: bitmap.open)
        if goboCache.count > 32 { goboCache.removeAll() }
        goboCache[cacheKey] = target
        return target
    }

    /// Reflektor urządzenia: oświetla tylko bryły elementów (sceny, stoły, dekoracje); stożek z miękką krawędzią; z gobo (u423) —
    /// tarcza rzutowana przez SceneKit na bryły.
    private func spotNode(_ light: SceneLight, color: NSColor, gobo: GoboTarget?) -> SCNNode {
        let spot = SCNLight()
        spot.type = .spot
        spot.color = color
        spot.intensity = CGFloat(1800 * light.level)
        spot.spotInnerAngle = CGFloat(light.beam * 0.55)
        spot.spotOuterAngle = CGFloat(min(170, light.beam * 1.15))
        spot.attenuationStartDistance = CGFloat(light.length * 0.5)
        spot.attenuationEndDistance = CGFloat(light.length * 2.5 + 2)
        spot.attenuationFalloffExponent = 2
        spot.castsShadow = false
        spot.categoryBitMask = Self.itemMask
        if let gobo { spot.gobo?.contents = gobo.image }
        let node = SCNNode()
        node.light = spot
        node.position = Self.vec(light.origin)
        let up = abs(light.dir.z) > 0.99 ? Self.scn(1, 0, 0) : SCNVector3(x: 0, y: 1, z: 0)
        node.look(at: Self.vec(light.origin + light.dir), up: up, localFront: SCNVector3(x: 0, y: 0, z: -1))
        return node
    }

    /// Materiał świateł: addytywny, bez cieniowania i bez zapisu głębi (zasłaniają go bryły, podłoga i ściany).
    private static func glowMaterial(_ contents: Any?, multiply: NSColor? = nil, doubleSided: Bool = false) -> SCNMaterial {
        let m = SCNMaterial()
        m.lightingModel = .constant
        m.diffuse.contents = contents
        if let multiply { m.multiply.contents = multiply }
        m.blendMode = .add
        m.writesToDepthBuffer = false
        m.readsFromDepthBuffer = true
        m.isDoubleSided = doubleSided
        return m
    }

    /// Snop w dymie: trzy stożki ścięte jeden w drugim (w osi jaśniej niż przy krawędzi), od soczewki do końca snopa, jasność
    /// w kolorach wierzchołków — przy urządzeniu najjaśniej, przy podłodze / ścianie ¼, dalej (snop przedłużony o 15%) do zera.
    private func beamNode(_ light: SceneLight, rgb: SIMD3<Double>, haze: Double) -> SCNNode? {
        let half = min(1.45, light.beam / 2 * .pi / 180)
        let length = light.length * 1.15
        let strength = light.level * min(2, max(0.35, 15 / light.beam)) * 0.45 * haze
        let w = light.dir
        let (u, v) = SceneStructures.frame(w)
        let rings: [(t: Double, k: Double)] = [(0, 1), (1 / 1.15, 0.25), (1, 0)]
        let sides = 24
        var vertices: [SCNVector3] = []
        var colors: [Float] = []
        var indices: [Int32] = []
        for layer in [1.0, 0.66, 0.33] {
            let r0 = light.aperture * layer, r1 = (light.aperture + length * tan(half)) * layer
            let base = Int32(vertices.count)
            for ring in rings {
                let r = r0 + (r1 - r0) * ring.t
                let c = rgb * (strength * ring.k * 0.22)
                for k in 0..<sides {
                    let a = Double(k) / Double(sides) * 2 * .pi
                    vertices.append(Self.vec(light.origin + w * (length * ring.t) + (u * cos(a) + v * sin(a)) * r))
                    colors += [Float(c.x), Float(c.y), Float(c.z), 1]
                }
            }
            for ring in 0..<(rings.count - 1) {
                for k in 0..<sides {
                    let a = base + Int32(ring * sides + k), b = base + Int32(ring * sides + (k + 1) % sides)
                    let c = a + Int32(sides), d = b + Int32(sides)
                    indices += [a, b, d, a, d, c]
                }
            }
        }
        let colorData = colors.withUnsafeBufferPointer { Data(buffer: $0) }
        let colorSource = SCNGeometrySource(data: colorData, semantic: .color, vectorCount: vertices.count, usesFloatComponents: true,
                                            componentsPerVector: 4, bytesPerComponent: MemoryLayout<Float>.size, dataOffset: 0,
                                            dataStride: MemoryLayout<Float>.size * 4)
        let geometry = SCNGeometry(sources: [SCNGeometrySource(vertices: vertices), colorSource],
                                   elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
        geometry.materials = [Self.glowMaterial(NSColor.white, doubleSided: true)]
        let node = SCNNode(geometry: geometry)
        node.categoryBitMask = Self.lightsMask
        node.renderingOrder = 40
        return node
    }

    /// Plama światła na podłodze albo ścianie, gdzie kończy się snop: elipsa przecięcia stożka z płaszczyzną (krawędzie stożka
    /// w płaszczyźnie osi i normalnej), miękki brzeg; jasność jak w CRM — z kątem i odległością (barwa × natężenie).
    private func poolNode(_ light: SceneLight, rgb: SIMD3<Double>, gobo: GoboTarget?) -> SCNNode? {
        let normal: SIMD3<Double>
        let albedo: Double
        switch light.end {
        case .floor: normal = SIMD3(0, 0, 1); albedo = 0.9
        case .wall(let n): normal = SIMD3(n.x, n.y, 0); albedo = 0.6
        case .open: return nil
        }
        let half = min(1.4, light.beam / 2 * .pi / 180)
        let d = light.dir
        let cosIn = -SceneStructures.dot(d, normal)
        guard cosIn > 0.02 else { return nil }
        let hit = light.origin + d * light.length
        let along = d - normal * SceneStructures.dot(d, normal)
        let alongLength = SceneStructures.dot(along, along).squareRoot()
        var center = hit
        var major = SIMD3<Double>(1, 0, 0)
        var a = light.length * tan(half)
        var b = a
        if alongLength > 1e-3 {
            major = along / alongLength
            // Krawędzie stożka w płaszczyźnie osi i normalnej: obrót osi o ±połowę kąta.
            let k = SceneStructures.unit(SceneStructures.cross(d, normal))
            func edge(_ angle: Double) -> SIMD3<Double> {
                let r = d * cos(angle) + SceneStructures.cross(k, d) * sin(angle) + k * (SceneStructures.dot(k, d) * (1 - cos(angle)))
                let den = -SceneStructures.dot(r, normal)
                let t = den > 0.02 ? min(light.length * 6, light.length * cosIn / den) : light.length * 6
                return light.origin + r * t
            }
            let e1 = edge(half), e2 = edge(-half)
            center = (e1 + e2) / 2
            a = max(0.02, SceneStructures.dot(e1 - e2, e1 - e2).squareRoot() / 2)
            major = SceneStructures.unit(e1 - e2)
            b = SceneStructures.dot(center - light.origin, center - light.origin).squareRoot() * tan(half)
        }
        guard a > 0.01, b > 0.01 else { return nil }
        let power = light.level * 0.35 / max(1 - cos(half), 0.004) / (light.length * light.length + 0.25) * cosIn * albedo
        let c = rgb * min(1.2, power)
        // Płaszczyzna: X — oś długa plamy, Y — w poprzek, Z — normalna (do wnętrza); 6 mm nad powierzchnią.
        let x = major, z = normal, y = SceneStructures.cross(z, x)
        let plane = SCNPlane(width: CGFloat(2 * a), height: CGFloat(2 * b))
        // Gobo (u423): plama z tarczą rzutowaną dokładnie jak w CRM (punkt plamy → tarcza: q·u / (q·w · tg), q·v / …), miękki brzeg
        // stożka jak na powierzchniach w CRM.
        let image: CGImage? = gobo.flatMap { goboPool(light, gobo: $0, center: center, x: x * a, y: y * b) } ?? Self.poolImage
        plane.materials = [Self.glowMaterial(image, multiply: NSColor(srgbRed: CGFloat(min(1, c.x)), green: CGFloat(min(1, c.y)),
                                                                        blue: CGFloat(min(1, c.z)), alpha: 1))]
        let node = SCNNode(geometry: plane)
        let p = center + normal * 0.006
        let sx = Self.vec(x), sy = Self.vec(y), sz = Self.vec(z), sp = Self.vec(p)
        node.transform = SCNMatrix4(m11: sx.x, m12: sx.y, m13: sx.z, m14: 0, m21: sy.x, m22: sy.y, m23: sy.z, m24: 0,
                                    m31: sz.x, m32: sz.y, m33: sz.z, m34: 0, m41: sp.x, m42: sp.y, m43: sp.z, m44: 1)
        node.categoryBitMask = Self.lightsMask
        node.renderingOrder = Self.floorOrder + 50
        return node
    }

    /// Obraz plamy z gobo (128 × 128, wiersz 0 — góra płaszczyzny, +Y): `x`, `y` — półosie płaszczyzny w układzie rzutu.
    private func goboPool(_ light: SceneLight, gobo: GoboTarget, center: SIMD3<Double>, x: SIMD3<Double>, y: SIMD3<Double>) -> CGImage? {
        let n = 128
        let half = min(1.45, light.beam / 2 * .pi / 180)
        let tanHalf = tan(half)
        let outer = cos(min(1.5, half * 1.15)), inner = cos(half * 0.55)
        var pixels = [UInt8](repeating: 0, count: n * n * 4)
        for j in 0..<n {
            for i in 0..<n {
                let px = (Double(i) + 0.5) / Double(n) * 2 - 1, py = 1 - (Double(j) + 0.5) / Double(n) * 2
                let q = center + x * px + y * py - light.origin
                let t = SceneStructures.dot(q, light.dir)
                let length = SceneStructures.dot(q, q).squareRoot()
                guard t > 1e-4, length > 1e-4 else { continue }
                let cosA = t / length
                let edge = min(1, max(0, (cosA - outer) / max(1e-6, inner - outer)))
                let soft = edge * edge * (3 - 2 * edge)
                let gx = SceneStructures.dot(q, light.goboU) / (t * tanHalf), gy = SceneStructures.dot(q, light.goboV) / (t * tanHalf)
                let v = UInt8(max(0, min(1, soft * SceneGobos.sample(gobo.pixels, size: SceneGobos.side, x: gx, y: gy))) * 255)
                let k = (j * n + i) * 4
                pixels[k] = v; pixels[k + 1] = v; pixels[k + 2] = v; pixels[k + 3] = v
            }
        }
        let space = CGColorSpaceCreateDeviceRGB()
        return pixels.withUnsafeMutableBytes { raw -> CGImage? in
            CGContext(data: raw.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: space,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?.makeImage()
        }
    }

    /// Poświata soczewki: kwadrat zwrócony do kamery, jasny środek i miękki brzeg w barwie światła.
    private func haloNode(_ cell: SIMD3<Double>, light: SceneLight, rgb: SIMD3<Double>) -> SCNNode {
        let size = max(0.04, light.cellRadius * 6.4)
        let plane = SCNPlane(width: CGFloat(size), height: CGFloat(size))
        let k = light.level * 0.9
        plane.materials = [Self.glowMaterial(Self.haloImage, multiply: NSColor(srgbRed: CGFloat(min(1, rgb.x * k + 0.15 * k)),
                                                                              green: CGFloat(min(1, rgb.y * k + 0.15 * k)),
                                                                              blue: CGFloat(min(1, rgb.z * k + 0.15 * k)), alpha: 1))]
        let node = SCNNode(geometry: plane)
        // Poświata przed soczewką (u453: odblask w kuli lustrzanej — od strony głowy, `cellDir`).
        node.position = Self.vec(cell + (light.cellDir ?? light.dir) * 0.02)
        node.constraints = [SCNBillboardConstraint()]
        node.categoryBitMask = Self.lightsMask
        node.renderingOrder = 41
        return node
    }

    /// Obraz plamy (biały środek do 55% promienia, miękko do zera na brzegu) i poświaty (jasny środek, łagodny spadek).
    private static let poolImage: CGImage? = radialImage { r in
        let t = min(1, max(0, (r - 0.55) / 0.45))
        return 1 - t * t * (3 - 2 * t)
    }
    private static let haloImage: CGImage? = radialImage { r in
        r >= 1 ? 0 : exp(-r * r * 5) * (1 - r * r) + exp(-r * r * 36) * 0.7
    }

    /// Obraz 128 × 128: jasność (i krycie) w zależności od odległości od środka (0 — środek, 1 — brzeg).
    private static func radialImage(_ profile: (Double) -> Double) -> CGImage? {
        let n = 128
        var pixels = [UInt8](repeating: 0, count: n * n * 4)
        for y in 0..<n {
            for x in 0..<n {
                let dx = (Double(x) + 0.5) / Double(n) * 2 - 1, dy = (Double(y) + 0.5) / Double(n) * 2 - 1
                let v = UInt8(max(0, min(1, profile((dx * dx + dy * dy).squareRoot()))) * 255)
                let i = (y * n + x) * 4
                pixels[i] = v; pixels[i + 1] = v; pixels[i + 2] = v; pixels[i + 3] = v
            }
        }
        let space = CGColorSpaceCreateDeviceRGB()
        return pixels.withUnsafeMutableBytes { raw -> CGImage? in
            guard let context = CGContext(data: raw.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: space,
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
            return context.makeImage()
        }
    }

    // MARK: Kamera

    private func applyCamera() {
        guard let camera = cameraNode.camera else { return }
        let c = controller
        let t = c.target
        if c.mode == .walk {
            // Widok „Gość”: oczy na 1,65 m, kierunek i pochylenie spojrzenia.
            camera.usesOrthographicProjection = false
            camera.fieldOfView = CGFloat(Self.walkFov)
            camera.zNear = 0.05
            camera.zFar = Self.far
            let h = c.heading * .pi / 180, p = c.pitch * .pi / 180
            cameraNode.position = Self.scn(c.walkX, c.walkY, c.eye)
            cameraNode.look(at: Self.scn(c.walkX + cos(h) * cos(p), c.walkY + sin(h) * cos(p), c.eye + sin(p)),
                            up: SCNVector3(x: 0, y: 1, z: 0), localFront: SCNNode.localFront)
        } else if c.mode == .perspective {
            camera.usesOrthographicProjection = false
            camera.fieldOfView = CGFloat(Self.fov)
            camera.zNear = 0.1
            camera.zFar = max(500, c.distance * 20)
            let e = c.elevation * .pi / 180, a = c.azimuth * .pi / 180
            cameraNode.position = Self.scn(t.x + c.distance * cos(e) * cos(a), t.y + c.distance * cos(e) * sin(a), t.z + c.distance * sin(e))
            cameraNode.look(at: Self.scn(t.x, t.y, t.z), up: SCNVector3(x: 0, y: 1, z: 0), localFront: SCNNode.localFront)
        } else {
            camera.usesOrthographicProjection = true
            camera.orthographicScale = c.span
            camera.zNear = 1
            camera.zFar = Self.far * 3
            if c.mode == .top {
                cameraNode.position = Self.scn(t.x, t.y, t.z + Self.far)
                cameraNode.look(at: Self.scn(t.x, t.y, t.z), up: Self.scn(0, 1, 0), localFront: SCNNode.localFront)
            } else {
                let a = sideAngle(c.mode) * .pi / 180
                cameraNode.position = Self.scn(t.x + cos(a) * Self.far, t.y + sin(a) * Self.far, t.z)
                cameraNode.look(at: Self.scn(t.x, t.y, t.z), up: SCNVector3(x: 0, y: 1, z: 0), localFront: SCNNode.localFront)
            }
        }
    }

    /// Cała sala w kadrze (bez sali — elementy sceny).
    func fit(_ mode: SceneViewMode) {
        let c = controller
        var x0 = -10.0, y0 = -10.0, x1 = 10.0, y1 = 10.0
        if let b = bounds {
            x0 = Double(b.minX); y0 = Double(b.minY); x1 = Double(b.maxX); y1 = Double(b.maxY)
        } else if !store.items.isEmpty {
            let xs = store.items.map(\.x), ys = store.items.map(\.y)
            x0 = (xs.min() ?? 0) - 3; x1 = (xs.max() ?? 0) + 3; y0 = (ys.min() ?? 0) - 3; y1 = (ys.max() ?? 0) + 3
        }
        let size = view?.bounds.size ?? CGSize(width: 800, height: 600)
        let aspect = Double(size.width) / Double(max(1, size.height))
        let ceiling = venueKey?.ceiling ?? SceneRoom.defaultCeiling
        let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
        switch mode {
        case .walk:
            // Gość na osi sceny w stronę widowni (ok. 2/3 drogi do ściany, 3–15 m od sceny), twarzą do sceny; bez sceny — z boku sali.
            if let stage = store.items.first(where: { $0.kind == .stage }) {
                let a = audience * .pi / 180
                let dir = SIMD2<Double>(cos(a), sin(a))
                var exits: [Double] = []
                if abs(dir.x) > 1e-6 { exits.append(((dir.x > 0 ? x1 : x0) - stage.x) / dir.x) }
                if abs(dir.y) > 1e-6 { exits.append(((dir.y > 0 ? y1 : y0) - stage.y) / dir.y) }
                let reach = exits.min() ?? 10
                let d = min(15, max(3, reach > 0 ? reach * 0.66 : 8))
                c.walkX = stage.x + dir.x * d
                c.walkY = stage.y + dir.y * d
                c.heading = SceneGeometry.normalize(audience + 180)
            } else {
                c.walkX = x0 + (x1 - x0) * 0.15
                c.walkY = cy
                c.heading = 0
            }
            c.pitch = 0
            c.eye = Self.eyeHeight
        case .perspective:
            c.target = SIMD3<Double>(cx, cy, 0)
            c.distance = max(x1 - x0, y1 - y0) * 1.05 + 4
            c.azimuth = audience - 35
            c.elevation = 38
        case .top:
            c.target = SIMD3<Double>(cx, cy, 0)
            c.span = max(y1 - y0, (x1 - x0) / aspect) / 2 * 1.08 + 0.5
        case .front, .side:
            let a = sideAngle(mode) * .pi / 180
            let along: [Double] = [x0, x1].flatMap { x in [y0, y1].map { y in -x * sin(a) + y * cos(a) } }
            let width = (along.max() ?? 0) - (along.min() ?? 0)
            c.target = SIMD3<Double>(cx, cy, ceiling / 2)
            c.span = max(ceiling / 2 + 0.6, width / 2 / aspect * 1.08)
        }
        applyCamera()
    }

    /// Elementy w kadrze (u431, jak `focus` w CRM): środek widoku na ich bryłach, kadr na ich rozmiar (3D — kierunek patrzenia
    /// bez zmian, najbliżej 4 m); w widoku „Gość” — obrót w ich stronę.
    func focus(_ ids: [String]) {
        let c = controller
        let chosen = Set(ids)
        let ceiling = venueKey?.ceiling ?? SceneRoom.defaultCeiling
        var x0 = Double.infinity, y0 = Double.infinity, z0 = Double.infinity
        var x1 = -Double.infinity, y1 = -Double.infinity, z1 = -Double.infinity
        for item in store.items where chosen.contains(item.id) {
            let entry = item.equipmentId.flatMap { store.catalog[$0]?.catalog }
            for solid in SceneGeometry.solids(item, entry, ceiling: ceiling, support: SceneGeometry.standSupport(item, store.items),
                                              plate: SceneStand.plate(item, store.items)) {
                let r = (solid.forward * solid.forward + solid.lateral * solid.lateral).squareRoot() / 2
                x0 = min(x0, solid.x - r)
                x1 = max(x1, solid.x + r)
                y0 = min(y0, solid.y - r)
                y1 = max(y1, solid.y + r)
                z0 = min(z0, solid.z - solid.height / 2)
                z1 = max(z1, solid.z + solid.height / 2)
            }
        }
        guard x0.isFinite, z0.isFinite else { return }
        let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2
        let extent = max(x1 - x0, y1 - y0, z1 - z0, 1)
        switch c.mode {
        case .walk:
            c.heading = SceneGeometry.normalize(atan2(cy - c.walkY, cx - c.walkX) * 180 / .pi)
        case .perspective:
            c.target = SIMD3<Double>(cx, cy, max(0, cz))
            c.distance = max(4, extent * 1.8 + 2)
        case .top:
            c.target = SIMD3<Double>(cx, cy, 0)
            c.span = max(2, extent * 0.8 + 1)
        case .front, .side:
            c.target = SIMD3<Double>(cx, cy, cz)
            c.span = max(1.5, extent * 0.8 + 0.5)
        }
        applyCamera()
    }

    // MARK: Promień z kamery

    private func ray(_ p: CGPoint) -> (origin: SIMD3<Double>, dir: SIMD3<Double>)? {
        guard let view else { return nil }
        let near = Self.plan(view.unprojectPoint(SCNVector3(x: p.x, y: p.y, z: 0)))
        let far = Self.plan(view.unprojectPoint(SCNVector3(x: p.x, y: p.y, z: 1)))
        let d = far - near
        let length = (d * d).sum().squareRoot()
        guard length > 1e-9 else { return nil }
        return (near, d / length)
    }

    private func onPlane(_ p: CGPoint, point: SIMD3<Double>, normal: SIMD3<Double>) -> SIMD3<Double>? {
        guard let r = ray(p) else { return nil }
        let denom = (r.dir * normal).sum()
        guard abs(denom) > 1e-9 else { return nil }
        let t = ((point - r.origin) * normal).sum() / denom
        return r.origin + r.dir * t
    }

    /// Punkt podłogi pod punktem widoku (y w górę, jak w AppKit) — upuszczanie elementów z palety.
    func floorPoint(_ p: CGPoint) -> CGPoint? {
        guard let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return nil }
        func snap(_ v: Double) -> Double { ((v / 0.05).rounded() * 0.05 * 1000).rounded() / 1000 }
        return CGPoint(x: snap(at.x), y: snap(at.y))
    }

    /// Element pod kursorem — tylko z bieżącego trybu (sala: słupy, okna, drzwi; aranżacja: reszta), najbliższy.
    private func hitItem(_ p: CGPoint) -> (id: String, point: SIMD3<Double>)? {
        guard let view else { return nil }
        let results = view.hitTest(p, options: [
            .categoryBitMask: Self.itemMask, .searchMode: SCNHitTestSearchMode.all.rawValue, .ignoreHiddenNodes: true, .sortResults: true,
        ])
        let allowed = Set(store.items.filter { store.allowed($0) }.map(\.id))
        for result in results {
            var node: SCNNode? = result.node
            while let current = node {
                if let name = current.name, name.hasPrefix("item:") {
                    let id = String(name.dropFirst(5))
                    if allowed.contains(id) { return (id, Self.plan(result.worldCoordinates)) }
                    break
                }
                node = current.parent
            }
        }
        return nil
    }

    // MARK: Grafika z dysku (u398)

    /// Plik przeciągany nad ekranem LED, telewizorem albo ścianką — kopiowanie; gdzie indziej — bez upuszczenia.
    func fileDragOperation(_ info: NSDraggingInfo) -> NSDragOperation {
        guard store.canEdit, droppedFile(info) != nil, graphicTarget(info) != nil else { return [] }
        return .copy
    }

    func fileDrop(_ info: NSDraggingInfo) -> Bool {
        guard store.canEdit, let url = droppedFile(info), let id = graphicTarget(info) else { return false }
        store.selection = [id]
        Task { await store.placeGraphic(id, url: url) }
        return true
    }

    private func droppedFile(_ info: NSDraggingInfo) -> URL? {
        (info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL])?.first
    }

    /// Ekran LED, telewizor albo ścianka pod kursorem (tryb aranżacji).
    private func graphicTarget(_ info: NSDraggingInfo) -> String? {
        guard let view else { return nil }
        let p = view.convert(info.draggingLocation, from: nil)
        guard let hit = hitItem(p), let item = store.items.first(where: { $0.id == hit.id }), SceneGraphics.canHave(item) else { return nil }
        return item.id
    }

    /// Cele przyciągania obszarów: narożniki sal bazowych, ściany z rzutu, krawędzie i środki innych obszarów.
    private func snapTargets(except: String?) -> SceneRoomShapes.SnapTargets {
        let planWalls = store.payload?.plan != nil ? (store.lines?.linie.sciany ?? []) : []
        return SceneRoomShapes.snapTargets(bases: store.baseRings, walls: planWalls, shapes: store.shapes, except: except)
    }

    // MARK: Mysz i gładzik

    /// Naciśnięcie na linii odniesienia (u541): zaznacza ją; bez prawa zmian — tylko zaznaczenie.
    private func referenceDown(_ hit: Int, _ ref: SceneReference, at p: CGPoint) {
        store.selectReference()
        guard store.canEdit else { drag = nil; return }
        if hit == 0, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) {
            drag = .reference(start: ref, from: CGPoint(x: at.x, y: at.y), moved: false)
        } else if hit > 0 {
            drag = .referenceEnd(end: hit, moved: false)
        } else {
            drag = nil
        }
    }

    func pointerDown(_ event: NSEvent, secondary: Bool) {
        guard let view else { return }
        lockedTouch = nil
        let p = view.convert(event.locationInWindow, from: nil)
        if let pick = controller.pick, !secondary {
            if let at = floorPoint(p) { store.handlePick(pick, at: at) }
            controller.pick = nil
            drag = nil
            return
        }
        // Linia odniesienia (u541): zaznaczona — przed elementami (uchwyty końców i sama linia), niezaznaczona — gdy pod kursorem
        // nie ma elementu (niżej).
        if !secondary, store.referenceSelected, let hit = hitReference(p), let ref = store.referenceSetting {
            referenceDown(hit, ref, at: p)
            return
        }
        if !secondary, store.referenceSelected { store.referenceSelected = false }
        if editingRoom && !secondary {
            // Tryb „Sala”: obszar (narożnik — rozmiar, środek — przesuwanie, ⌥ — usuń), narożnik sali bez rzutu (przeciąganie,
            // ⌥ — usuń), środek ściany (nowy narożnik), rysowanie obszaru; reszta — elementy sali i widok.
            if let handle = hitHandle(p), handle.kind == "shape" || handle.kind == "size" {
                let list = store.shapes
                guard handle.index < list.count else { return }
                let shape = list[handle.index]
                let targets = snapTargets(except: shape.id)
                if handle.kind == "size" {
                    drag = .shapeSize(index: handle.index, moved: false, targets: targets)
                    return
                }
                if event.modifierFlags.contains(.option) {
                    store.removeRoomShape(shape.id)
                    drag = nil
                    return
                }
                var offset = CGPoint.zero
                if let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) {
                    offset = CGPoint(x: shape.x - at.x, y: shape.y - at.y)
                }
                drag = .shape(index: handle.index, offset: offset, moved: false, targets: targets)
                return
            }
            if let room = shapeRoom, let handle = hitHandle(p), handle.kind == "vertex" || handle.kind == "edge" {
                var (pts, arcs) = room.editable
                if handle.kind == "vertex" {
                    if event.modifierFlags.contains(.option) {
                        if pts.count > 3 {
                            pts.remove(at: handle.index); arcs.remove(at: handle.index)
                            store.setRoomShape(room.with(outline: pts, arcs: arcs), commit: true)
                        }
                        drag = nil
                    } else {
                        drag = .vertex(index: handle.index, moved: false)
                    }
                    return
                }
                guard pts.count < SceneRoom.maxVertices, handle.index < pts.count else { return }
                let a = pts[handle.index], b = pts[(handle.index + 1) % pts.count]
                let mid = CGPoint(x: (((a.x + b.x) / 2 / 0.05).rounded() * 50).rounded() / 1000, y: (((a.y + b.y) / 2 / 0.05).rounded() * 50).rounded() / 1000)
                pts.insert(mid, at: handle.index + 1)
                arcs[handle.index] = 0
                arcs.insert(0, at: handle.index + 1)
                store.setRoomShape(room.with(outline: pts, arcs: arcs), commit: false)
                drag = .vertex(index: handle.index + 1, moved: true)
                return
            }
            if let kind = store.drawKind, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) {
                let targets = snapTargets(except: nil)
                let start = SceneRoomShapes.snap(CGPoint(x: at.x, y: at.y), targets, step: 0.05)
                drag = .draw(start: start, kind: kind, op: store.drawOp, id: store.newShapeID(), moved: false, targets: targets)
                return
            }
        }
        if !secondary, hitItem(p) == nil, let hit = hitReference(p), let ref = store.referenceSetting {
            referenceDown(hit, ref, at: p)
            return
        }
        if !secondary, let hit = hitItem(p), let item = store.items.first(where: { $0.id == hit.id }) {
            // Skrzynia stosu głośników pod kursorem (u437) — jej wiersz w panelu elementu.
            if item.kind == .speaker, let k = SceneSpeakerStack.cabinetAt(item, entry(item), hit.point) { store.focusCabinet(item.id, k) }
            itemDown(event, item: item, hit: hit.point, at: p)
            return
        }
        if controller.mode == .walk {
            // Widok „Gość”: dwuklik w podłogę — przejście tam (najwyżej 60 m); przeciągnięcie — rozglądanie się.
            if !secondary && event.clickCount == 2, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) {
                let dx = at.x - controller.walkX, dy = at.y - controller.walkY
                let k = min(1, 60 / max(1e-6, (dx * dx + dy * dy).squareRoot()))
                controller.walkX += dx * k
                controller.walkY += dy * k
                applyCamera()
                drag = nil
                return
            }
            drag = .camera(orbit: true, last: p, moved: false, secondary: secondary, travel: 0, pick: nil, pivot: nil)
            return
        }
        // 3D: obrót lewym albo prawym przyciskiem wokół wskazanego miejsca (u436 — prawy nie zaznacza, element pod kursorem tylko
        // wyznacza punkt obrotu); ⇧ — przesuwanie; rzuty — przesuwanie.
        let orbit = controller.mode == .perspective && !event.modifierFlags.contains(.shift)
        let pivot: SIMD3<Double>? = orbit ? pivotAt(p, hit: hitItem(p)?.point) : nil
        drag = .camera(orbit: orbit, last: p, moved: false, secondary: secondary, travel: 0, pick: nil, pivot: pivot)
    }

    /// Punkt obrotu widoku 3D (u436, jak `pivotAt` w CRM): trafiony element albo podłoga pod kursorem; patrząc ponad podłogę albo
    /// daleko za salę (przy horyzoncie) — `nil`, obrót wokół środka widoku.
    private func pivotAt(_ p: CGPoint, hit: SIMD3<Double>?) -> SIMD3<Double>? {
        guard controller.mode == .perspective else { return nil }
        if let hit { return hit }
        guard let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return nil }
        let c = controller
        let e = c.elevation * .pi / 180, a = c.azimuth * .pi / 180
        let eyeX = c.target.x + c.distance * cos(e) * cos(a), eyeY = c.target.y + c.distance * cos(e) * sin(a)
        let far = ((at.x - eyeX) * (at.x - eyeX) + (at.y - eyeY) * (at.y - eyeY)).squareRoot()
        return far > max(60, c.distance * 4) ? nil : at
    }

    /// Obrót widoku 3D wokół punktu `pivot` (u436, jak `orbitAround` w CRM): o `da` stopni wokół pionu i o `de` w górę — przesuwa
    /// cel kamery tak, jak obraca się cała kamera wokół wskazanego punktu (sam kierunek patrzenia zmienia azymut i wysokość).
    private func orbitAround(_ pivot: SIMD3<Double>, da: Double, de: Double) {
        let c = controller
        var v = c.target - pivot
        let r = da * .pi / 180
        v = SIMD3(v.x * cos(r) - v.y * sin(r), v.x * sin(r) + v.y * cos(r), v.z)
        // Pochylenie: wokół poziomej osi k = (sin a, −cos a, 0) przez punkt (a — kierunek kamery po obrocie wokół pionu).
        let a = (c.azimuth + da) * .pi / 180
        let k = SIMD3<Double>(sin(a), -cos(a), 0)
        let t = de * .pi / 180
        let dot = (k * v).sum()
        let cross = SIMD3<Double>(k.y * v.z - k.z * v.y, k.z * v.x - k.x * v.z, k.x * v.y - k.y * v.x)
        let rotated: SIMD3<Double> = v * cos(t) + cross * sin(t) + k * (dot * (1 - cos(t)))
        c.target = pivot + rotated
    }

    /// Kliknięcie elementu: zaznacza całą najwyższą grupę (pierwsze kliknięcie tylko zaznacza — bez przypadkowych przesunięć),
    /// ⌘ / ⇧ — dodaje albo odejmuje, dwuklik — sam element; przeciągnięcie zaznaczonego przesuwa całe zaznaczenie, ⌘ — obraca.
    private func itemDown(_ event: NSEvent, item: SceneItem, hit: SIMD3<Double>, at p: CGPoint) {
        let command = event.modifierFlags.contains(.command)
        let shift = event.modifierFlags.contains(.shift)
        let chosen = store.selection
        if event.clickCount == 2 && !command && !shift {
            store.selection = [item.id]
            drag = nil
            return
        }
        if command || shift {
            // Zablokowane (u461) — bez obrotu.
            if command && chosen.contains(item.id) && store.canEdit && store.refuseLocked(chosen, "obrócić") {
                drag = nil
                return
            }
            if command && chosen.contains(item.id) && store.canEdit {
                drag = .rotate(rotation(of: item, at: p), moved: false)
                return
            }
            store.toggleUnit(item.id)
            drag = nil
            return
        }
        // Option + przeciągnięcie (u428): kopia — także niezaznaczonego elementu (zaznacza go i od razu przeciąga kopię).
        let copying = event.modifierFlags.contains(.option) && store.canEdit && store.editorMode == .arrange
        var picked = chosen
        if copying && !chosen.contains(item.id) {
            store.selectUnit(of: item.id)
            picked = store.selection
        }
        // Niezaznaczony element (u431): kliknięcie zaznacza, przeciągnięcie obraca widok jak tło — przesuwa się dopiero zaznaczony
        // element (bez przypadkowych przesunięć, a widok obraca się także nad parkietem, sceną czy stołami); tak samo zablokowany
        // (u461 — kopia Option + przeciągnięciem jest dozwolona: kopia nie jest zablokowana).
        let blocked = picked.contains(item.id) && store.canEdit && !copying ? store.lockedAmong(picked).map(\.id) : []
        lockedTouch = blocked.isEmpty ? nil : Set(blocked)
        guard picked.contains(item.id), store.canEdit, blocked.isEmpty else {
            let orbit = controller.mode == .walk || (controller.mode == .perspective && !shift)
            drag = .camera(orbit: orbit, last: p, moved: false, secondary: false, travel: 0, pick: item.id,
                           pivot: orbit ? pivotAt(p, hit: hit) : nil)
            return
        }
        let mode = controller.mode
        let horizontal = mode == .perspective || mode == .top || mode == .walk
        let a = sideAngle(mode) * .pi / 180
        var others: [(id: String, origin: SIMD3<Double>, lockZ: Bool)] = []
        for other in store.items where other.id != item.id && picked.contains(other.id) {
            others.append((id: other.id, origin: SIMD3(other.x, other.y, other.z), lockZ: horizontal || SceneKind.lockedHeight.contains(other.kind)))
        }
        let alone = others.isEmpty
        let resting = abs(item.z - SceneGeometry.surfaceTop(item.x, item.y, items: store.items, except: item.id)) < 0.01
        let normal: SIMD3<Double> = horizontal ? SIMD3(0, 0, 1) : SIMD3(cos(a), sin(a), 0)
        drag = .move(MoveDrag(id: item.id, point: hit, normal: normal, start: hit, origin: SIMD3(item.x, item.y, item.z),
                              lockZ: horizontal || SceneKind.lockedHeight.contains(item.kind),
                              stack: alone && horizontal && item.kind.stackable && resting, wall: alone && horizontal && item.kind.onWall,
                              others: others, copyPending: copying, copying: copying), moved: false)
    }

    /// Obrót zaznaczenia: jeden element albo kilka wokół środka (kąt startowy od środka do kursora).
    private func rotation(of item: SceneItem, at p: CGPoint) -> RotateDrag {
        let chosen = store.items.filter { store.selection.contains($0.id) }
        guard chosen.count > 1, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)),
              let x0 = chosen.map(\.x).min(), let x1 = chosen.map(\.x).max(), let y0 = chosen.map(\.y).min(), let y1 = chosen.map(\.y).max() else {
            return RotateDrag(id: item.id, toggle: true, center: nil, start: 0, origins: [])
        }
        let center = CGPoint(x: (x0 + x1) / 2, y: (y0 + y1) / 2)
        let start = atan2(at.y - Double(center.y), at.x - Double(center.x)) * 180 / .pi
        var origins: [(id: String, x: Double, y: Double, rotation: Double)] = []
        for other in chosen { origins.append((id: other.id, x: other.x, y: other.y, rotation: other.rotation)) }
        return RotateDrag(id: item.id, toggle: true, center: center, start: start, origins: origins)
    }

    func pointerDragged(_ event: NSEvent) {
        guard let view, let current = drag else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        switch current {
        case .camera(let orbit, let last, let moved, let secondary, let travel, let pick, let pivot):
            let dx = Double(p.x - last.x), dy = Double(p.y - last.y)
            if controller.mode == .walk {
                // Rozglądanie się: w prawo — patrzy w prawo, w górę — patrzy w górę.
                controller.heading = SceneGeometry.normalize(controller.heading - dx * 0.25)
                controller.pitch = min(80, max(-80, controller.pitch + dy * 0.2))
            } else if orbit {
                let da = -dx * 0.4
                if let pivot { orbitAround(pivot, da: da, de: 0) }
                controller.azimuth += da
                // W pionie (u447, jak w CRM): także spod spodu — oko kamery najniżej 5 cm nad podłogą (np. z podłogi w górę na element).
                let elevation = min(89, max(-80, controller.elevation - dy * 0.3))
                let before = (target: controller.target, elevation: controller.elevation)
                if let pivot { orbitAround(pivot, da: 0, de: elevation - controller.elevation) }
                controller.elevation = elevation
                if controller.target.z + controller.distance * sin(controller.elevation * .pi / 180) < Self.eyeFloor {
                    controller.target = before.target
                    controller.elevation = before.elevation
                }
            } else {
                pan(dx: dx, dy: dy)
            }
            // Drżenie ręki przy kliknięciu (do 3 pt) to nadal kliknięcie — zaznacza albo odznacza.
            let distance = travel + abs(dx) + abs(dy)
            drag = .camera(orbit: orbit, last: p, moved: moved || distance > 3, secondary: secondary, travel: distance, pick: pick, pivot: pivot)
            applyCamera()
        case .move(var m, _):
            guard let at = onPlane(p, point: m.point, normal: m.normal) else { return }
            // Kopia przeciąganiem (u428): przy pierwszym ruchu kopie w miejscu oryginałów — dalej przesuwają się kopie.
            if m.copyPending {
                m.copyPending = false
                if let map = store.dragCopy([m.id] + m.others.map(\.id)) {
                    m.id = map[m.id] ?? m.id
                    m.others = m.others.map { (id: map[$0.id] ?? $0.id, origin: $0.origin, lockZ: $0.lockZ) }
                } else {
                    m.copying = false
                }
                drag = .move(m, moved: false)
            }
            let free = event.modifierFlags.contains(.option) && !m.copying
            let step = free ? 0.001 : 0.05
            func snap(_ v: Double) -> Double { ((v / step).rounded() * step * 1000).rounded() / 1000 }
            var x = snap(m.origin.x + at.x - m.start.x)
            var y = snap(m.origin.y + at.y - m.start.y)
            var z = m.lockZ ? m.origin.z : min(50, max(-5, snap(m.origin.z + at.z - m.start.z)))
            var rotation: Double?
            if m.stack { z = SceneGeometry.surfaceTop(x, y, items: store.items, except: m.id) }
            if !m.others.isEmpty {
                moveTogether(m, x: x, y: y, z: z)
                drag = .move(m, moved: true)
                return
            }
            // Kratownica (u526): złącze do najbliższego wolnego złącza innej kratownicy (jak w Capture) — ⌥ bez przyciągania.
            var joined: SceneTower.Fit?
            if !free, var dragged = store.items.first(where: { $0.id == m.id }), dragged.kind == .truss {
                dragged.x = x; dragged.y = y; dragged.z = z
                joined = SceneTower.snap(dragged, items: store.items, entry: { entry($0) }, plan: m.lockZ)
            }
            if let joined {
                x = joined.x; y = joined.y; z = joined.z; rotation = joined.rotation
            } else if m.wall, !free, let stuck = SceneGeometry.snapToWall(x, y, walls: store.wallSegments) {
                x = stuck.x; y = stuck.y; rotation = stuck.rotation
            } else if !m.wall, !free, m.lockZ, controller.mode == .perspective || controller.mode == .top,
                      let moving = store.items.first(where: { $0.id == m.id }) {
                // Głośnik frontem do linii głośników, a każdy element — do osi symetrii (z bliska).
                var snapped = false
                if moving.kind == .speaker {
                    let depth = entry(moving)?.size?.d ?? 0.5, t = moving.rotation * .pi / 180
                    if let onLine = SceneLayout.snapToSpeakerLine(x, y, items: store.items, front: (cos(t) * depth / 2, sin(t) * depth / 2)) {
                        x = Double(onLine.x); y = Double(onLine.y); snapped = true
                    }
                }
                if !snapped, moving.kind != .speaker_line, let onAxis = SceneLayout.snapToAxis(x, y, store.axis.axis) {
                    x = Double(onAxis.x); y = Double(onAxis.y)
                }
            }
            store.drag(store.items.map { item in
                guard item.id == m.id else { return item }
                var next = item
                next.x = x; next.y = y; next.z = z
                if let rotation { next.rotation = rotation }
                return next
            }, finished: false)
            drag = .move(m, moved: true)
        case .reference(let start, let from, _):
            // Przesunięcie równoległe: składowa ruchu kursora w poprzek linii, co 5 cm (⌥ — co 1 mm).
            guard let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let n = SceneReferenceLine.normal(start)
            let step = event.modifierFlags.contains(.option) ? 0.001 : 0.05
            let d = (((at.x - Double(from.x)) * n.x + (at.y - Double(from.y)) * n.y) / step).rounded() * step
            store.setReference(SceneReferenceLine.shifted(start, by: d))
            controller.angleHint = nil
            drag = .reference(start: start, from: from, moved: true)
        case .referenceEnd(let end, _):
            guard let ref = store.referenceSetting, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let step = event.modifierFlags.contains(.option) ? 0.001 : 0.05
            let x = (at.x / step).rounded() * step, y = (at.y / step).rounded() * step
            let next = SceneReferenceLine.withEnd(ref, end, x: x, y: y, snap: event.modifierFlags.contains(.shift) ? 15 : nil)
            store.setReference(next)
            let deg = SceneGeometry.normalize(SceneReferenceLine.angle(next))
            controller.angleHint = String(format: "Linia: %.1f m, kierunek %.0f°", SceneReferenceLine.length(next), deg).replacingOccurrences(of: ".", with: ",")
            drag = .referenceEnd(end: end, moved: true)
        case .vertex(let index, _):
            guard let room = store.room, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let step = event.modifierFlags.contains(.option) ? 0.001 : 0.05
            let editable = room.editable
            var pts = editable.outline
            guard index < pts.count else { return }
            let free = CGPoint(x: ((at.x / step).rounded() * step * 1000).rounded() / 1000, y: ((at.y / step).rounded() * step * 1000).rounded() / 1000)
            // Kąty ścian do sąsiednich narożników co 15° (⇧ — co 45°), ⌥ — bez przyciągania (co 1 mm).
            let shift = event.modifierFlags.contains(.shift)
            let n = pts.count
            let snapped = event.modifierFlags.contains(.option) ? (point: free, angles: [Double]())
                : SceneRoomShapes.snapCornerAngles(CGPoint(x: at.x, y: at.y), prev: pts[(index - 1 + n) % n], next: pts[(index + 1) % n],
                                                   step: shift ? SceneRoomShapes.cornerAngleStepShift : SceneRoomShapes.cornerAngleStep, force: shift)
            pts[index] = snapped.angles.isEmpty ? free : snapped.point
            controller.angleHint = snapped.angles.isEmpty ? nil : "Ściany: " + snapped.angles.map { "\(Int($0.rounded()))°" }.joined(separator: " i ")
            store.setRoomShape(room.with(outline: pts, arcs: editable.arcs), commit: false)
            drag = .vertex(index: index, moved: true)
        case .shape(let index, let offset, _, let targets):
            var shapes = store.shapes
            guard index < shapes.count, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            // ⌥ — bez przyciągania, co 1 mm; inaczej przyciąganie do ścian, narożników i obszarów, poza nimi co 5 cm.
            let x = at.x + Double(offset.x), y = at.y + Double(offset.y)
            if event.modifierFlags.contains(.option) {
                shapes[index].x = (x * 1000).rounded() / 1000
                shapes[index].y = (y * 1000).rounded() / 1000
            } else {
                let snapped = SceneRoomShapes.snapMove(shapes[index], x: x, y: y, targets, step: 0.05)
                shapes[index].x = Double(snapped.x)
                shapes[index].y = Double(snapped.y)
            }
            store.setShapes(shapes, commit: false)
            drag = .shape(index: index, offset: offset, moved: true, targets: targets)
        case .shapeSize(let index, _, let targets):
            var shapes = store.shapes
            guard index < shapes.count, let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let free = event.modifierFlags.contains(.option)
            let raw = CGPoint(x: at.x, y: at.y)
            let corner = free ? raw : SceneRoomShapes.snap(raw, targets, step: 0.05)
            let step = free ? 0.001 : 0.01
            func size(_ v: Double) -> Double { max(0.1, ((v / step).rounded() * step * 1000).rounded() / 1000) }
            // Narożnik w układzie obszaru (bez obrotu): rozmiar symetrycznie wokół środka.
            let shape = shapes[index]
            let t = shape.rotation * .pi / 180
            let dx = Double(corner.x) - shape.x, dy = Double(corner.y) - shape.y
            let lx = dx * cos(t) + dy * sin(t)
            let ly = -dx * sin(t) + dy * cos(t)
            // ⇧ — kwadrat albo koło (równe boki, większy z dwóch).
            let square = event.modifierFlags.contains(.shift)
            let side = max(abs(lx), abs(ly))
            shapes[index].length = size(2 * (square ? side : abs(lx)))
            shapes[index].width = size(2 * (square ? side : abs(ly)))
            store.setShapes(shapes, commit: false)
            drag = .shapeSize(index: index, moved: true, targets: targets)
        case .draw(let start, let kind, let op, let id, _, let targets):
            guard let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let end = SceneRoomShapes.snap(CGPoint(x: at.x, y: at.y), targets, step: 0.05)
            let flags = event.modifierFlags
            let shape = SceneRoomShapes.fromDrag(start, end, kind: kind, op: op, id: id, square: flags.contains(.shift), fromCenter: flags.contains(.option))
            var rest = store.shapes.filter { $0.id != id }
            if let shape { rest.append(shape) }
            store.setShapes(rest, commit: false)
            drag = .draw(start: start, kind: kind, op: op, id: id, moved: true, targets: targets)
        case .rotate(let r, _):
            guard let item = store.items.first(where: { $0.id == r.id }), let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) else { return }
            let step = event.modifierFlags.contains(.shift) ? 1.0 : 15.0
            if let center = r.center {
                rotateTogether(r, center: center, at: at, step: step)
            } else {
                let angle = atan2(at.y - item.y, at.x - item.x) * 180 / .pi
                store.drag(store.items.map { candidate in
                    guard candidate.id == r.id else { return candidate }
                    var next = candidate
                    next.rotation = SceneGeometry.normalize((angle / step).rounded() * step)
                    return next
                }, finished: false)
            }
            drag = .rotate(r, moved: true)
        }
    }

    /// Kilka elementów: przesunięcie razem (co 5 cm, bez przyciągania pojedynczych elementów).
    private func moveTogether(_ m: MoveDrag, x: Double, y: Double, z: Double) {
        let dx = x - m.origin.x
        let dy = y - m.origin.y
        let dz = z - m.origin.z
        var moved: [String: (origin: SIMD3<Double>, lockZ: Bool)] = [:]
        for other in m.others { moved[other.id] = (origin: other.origin, lockZ: other.lockZ) }
        store.drag(store.items.map { item in
            var next = item
            if item.id == m.id {
                next.x = x; next.y = y; next.z = z
                return next
            }
            guard let o = moved[item.id] else { return item }
            next.x = ((o.origin.x + dx) * 1000).rounded() / 1000
            next.y = ((o.origin.y + dy) * 1000).rounded() / 1000
            if !o.lockZ { next.z = min(50, max(-5, ((o.origin.z + dz) * 1000).rounded() / 1000)) }
            return next
        }, finished: false)
    }

    /// Kilka elementów: obrót wokół środka zaznaczenia (położenie i kierunek każdego).
    private func rotateTogether(_ r: RotateDrag, center: CGPoint, at: SIMD3<Double>, step: Double) {
        let cx = Double(center.x)
        let cy = Double(center.y)
        let angle = atan2(at.y - cy, at.x - cx) * 180 / .pi
        let delta = ((angle - r.start) / step).rounded() * step
        let t = delta * .pi / 180
        let c = cos(t), s = sin(t)
        var origins: [String: (x: Double, y: Double, rotation: Double)] = [:]
        for o in r.origins { origins[o.id] = (x: o.x, y: o.y, rotation: o.rotation) }
        store.drag(store.items.map { item in
            guard let o = origins[item.id] else { return item }
            let dx = o.x - cx
            let dy = o.y - cy
            var next = item
            next.x = ((cx + dx * c - dy * s) * 1000).rounded() / 1000
            next.y = ((cy + dx * s + dy * c) * 1000).rounded() / 1000
            next.rotation = SceneGeometry.normalize(o.rotation + delta)
            return next
        }, finished: false)
    }

    /// Położenie kursora w metrach (rzut: X, Y i odległość od osi; przód i bok: w poprzek i wysokość).
    func hover(_ event: NSEvent) {
        guard let view else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        let axis = store.axis.axis
        func m(_ v: Double) -> String { String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") }
        var text = ""
        if controller.mode == .front || controller.mode == .side {
            let a = sideAngle(controller.mode) * .pi / 180
            if let at = onPlane(p, point: controller.target, normal: SIMD3(cos(a), sin(a), 0)) {
                let c = SceneLayout.coords(axis, at.x, at.y)
                let side = c.across >= 0 ? "w lewo" : "w prawo"
                if controller.mode == .front {
                    text = "od osi \(m(abs(c.across))) m \(side) · wysokość \(m(at.z)) m"
                } else {
                    text = "od sceny \(m(c.along)) m · wysokość \(m(at.z)) m"
                }
            }
        } else if let at = onPlane(p, point: SIMD3(0, 0, 0), normal: SIMD3(0, 0, 1)) {
            let c = SceneLayout.coords(axis, at.x, at.y)
            let side = c.across >= 0 ? "w lewo" : "w prawo"
            text = "X \(m(at.x)) · Y \(m(at.y)) m · od osi \(m(abs(c.across))) m \(side), od sceny \(m(c.along)) m"
            if let ref = store.referenceSetting {
                text += " · od linii odniesienia \(m(SceneReferenceLine.coords(ref, at.x, at.y).across)) m"
            }
        }
        if controller.readout.text != text { controller.readout.text = text }
        updateLink(p)
    }

    /// Szybkie łączenie (u425, od u429 jak `findLink` w CRM): zaznaczone dwa elementy albo grupy leżące przy sobie (do 20 cm) —
    /// gdy kursor jest nad jednym z nich, ikona przy kursorze (zostaje w miejscu, póki para ta sama; znika chwilę po zejściu
    /// z zaznaczenia). Sprawdzane najwyżej co 80 ms.
    private var linkChecked = Date.distantPast
    private var linkHide: Task<Void, Never>?

    private func updateLink(_ p: CGPoint) {
        guard store.canEdit, store.editorMode == .arrange, drag == nil else { return }
        let now = Date()
        guard now.timeIntervalSince(linkChecked) > 0.08 else { return }
        linkChecked = now
        if store.selection.count >= 2, let pair = store.linkPair(), let hit = hitItem(p), store.selection.contains(hit.id) {
            linkHide?.cancel()
            linkHide = nil
            if let current = controller.link, current.a == pair.0, current.b == pair.1 { return }
            controller.link = SceneQuickLink(a: pair.0, b: pair.1, x: Double(p.x), y: Double(p.y), label: "zaznaczone elementy")
        } else if controller.link != nil, linkHide == nil {
            linkHide = Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 700_000_000)
                guard let self, !Task.isCancelled else { return }
                self.linkHide = nil
                if !self.controller.linkHovered { self.controller.link = nil }
            }
        }
    }

    func hoverEnded() {
        if !controller.readout.text.isEmpty { controller.readout.text = "" }
    }

    func pointerUp(_ event: NSEvent) {
        guard let current = drag else { return }
        drag = nil
        let locked = lockedTouch
        lockedTouch = nil
        switch current {
        case .camera(_, _, let moved, let secondary, let travel, let pick, _):
            // Przeciągnięcie zablokowanego (u461): widok się obrócił — powód zamiast przesunięcia.
            if moved, travel > 6, let locked { store.refuseLocked(locked, "przesunąć") }
            if moved { break }
            // Prawy przycisk bez przeciągania — menu; lewy w niezaznaczony element — zaznacza go, w tło — bez zaznaczenia.
            if secondary {
                showMenu(event)
            } else if let pick {
                store.selectUnit(of: pick)
            } else {
                store.selection = []
            }
        case .move(_, let moved):
            if moved { store.drag(store.items, finished: true) }
        case .rotate(let r, let moved):
            if moved {
                store.drag(store.items, finished: true)
            } else if r.toggle {
                store.toggleUnit(r.id)
            }
        case .reference, .referenceEnd:
            controller.angleHint = nil
        case .vertex(_, let moved):
            controller.angleHint = nil
            if moved, let room = store.room { store.setRoomShape(room, commit: true) }
        case .shape(_, _, let moved, _), .shapeSize(_, let moved, _), .draw(_, _, _, _, let moved, _):
            if moved { store.setShapes(store.shapes, commit: true) }
        }
    }

    /// Przesunięcie widoku o (dx, dy) punktów ekranu (y w górę, jak w AppKit).
    private func pan(dx: Double, dy: Double) {
        let c = controller
        let height = Double(max(1, view?.bounds.height ?? 600))
        let k = c.mode == .perspective ? 2 * c.distance * tan(Self.fov / 2 * .pi / 180) / height : 2 * c.span / height
        let right = Self.plan(cameraNode.simdWorldRight)
        if c.mode == .perspective {
            // Po podłodze: w bok i w głąb.
            let a = (c.azimuth + 180) * .pi / 180
            let forward = SIMD3(cos(a), sin(a), 0.0)
            c.target = SIMD3(c.target.x - right.x * dx * k - forward.x * dy * k, c.target.y - right.y * dx * k - forward.y * dy * k, c.target.z)
        } else {
            let up = Self.plan(cameraNode.simdWorldUp)
            c.target = c.target - right * (dx * k) - up * (dy * k)
        }
    }

    private func zoom(_ factor: Double, at p: CGPoint?) {
        let c = controller
        if c.mode == .walk {
            walkStep(max(-1, min(1, (1 - factor) * 6)), side: 0)
            return
        }
        if c.mode == .perspective {
            c.distance = min(2000, max(1, c.distance * factor))
        } else {
            let size = view?.bounds.size ?? CGSize(width: 800, height: 600)
            let before = 2 * c.span / Double(max(1, size.height))
            c.span = min(1000, max(0.5, c.span * factor))
            let after = 2 * c.span / Double(max(1, size.height))
            if let p {
                // Punkt pod kursorem zostaje na miejscu.
                let sx = Double(p.x - size.width / 2), sy = Double(p.y - size.height / 2)
                let right = Self.plan(cameraNode.simdWorldRight), up = Self.plan(cameraNode.simdWorldUp)
                c.target = c.target + right * (sx * (before - after)) + up * (sy * (before - after))
            }
        }
        applyCamera()
    }

    func scroll(_ event: NSEvent) {
        guard let view else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        if controller.mode == .walk && event.modifierFlags.contains(.option) {
            // Widok „Gość” (u447): ⌥ + przewijanie — niżej albo wyżej, aż do podłogi.
            let delta = Double(event.scrollingDeltaY) * (event.hasPreciseScrollingDeltas ? 0.004 : 0.04)
            controller.eye = min(Self.eyeRange.max, max(Self.eyeRange.min, controller.eye + delta))
            applyCamera()
            return
        }
        if controller.mode == .walk {
            // Widok „Gość”: dwa palce — krok w przód / w tył i w bok, kółko myszy — krok w przód / w tył (najwyżej 1 m).
            if event.hasPreciseScrollingDeltas {
                walkStep(Double(event.scrollingDeltaY) * 0.01, side: Double(event.scrollingDeltaX) * 0.01)
            } else {
                walkStep(max(-1, min(1, Double(event.scrollingDeltaY) * 0.5)), side: 0)
            }
            return
        }
        if event.hasPreciseScrollingDeltas && !event.modifierFlags.contains(.option) {
            pan(dx: Double(event.scrollingDeltaX), dy: -Double(event.scrollingDeltaY))
            applyCamera()
        } else {
            let scale = event.hasPreciseScrollingDeltas ? 0.01 : 0.1
            zoom(exp(-Double(event.scrollingDeltaY) * scale), at: p)
        }
    }

    func magnify(_ event: NSEvent) {
        guard let view else { return }
        zoom(1 / max(0.2, 1 + Double(event.magnification)), at: view.convert(event.locationInWindow, from: nil))
    }

    // MARK: Widok „Gość” (u413)

    /// Krok po podłodze: `forward` w kierunku patrzenia, `side` w lewo [m].
    private func walkStep(_ forward: Double, side: Double) {
        let c = controller
        let h = c.heading * .pi / 180
        c.walkX += cos(h) * forward - sin(h) * side
        c.walkY += sin(h) * forward + cos(h) * side
        applyCamera()
    }

    /// Klawisz chodu wciśnięty: chód klatka po klatce, dopóki któryś jest wciśnięty.
    private func walkKeyDown(_ event: NSEvent) -> Bool {
        guard controller.mode == .walk, Self.walkCodes.contains(event.keyCode),
              event.modifierFlags.intersection([.command, .control, .option]).isEmpty else { return false }
        walkKeys.insert(event.keyCode)
        if walkTimer == nil {
            walkTime = Date()
            walkTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 60, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.walkTick() }
            }
        }
        return true
    }

    func keyUp(_ event: NSEvent) -> Bool {
        guard walkKeys.remove(event.keyCode) != nil else { return false }
        if walkKeys.isEmpty { stopWalking() }
        return true
    }

    /// Koniec chodu (puszczone klawisze, utrata fokusu, zamknięcie widoku).
    /// Wideo na ekranach zatrzymane (zamknięty widok).
    func stopVideos() {
        for screen in videoPlayers.values { screen.stop() }
        videoPlayers.removeAll()
        view?.rendersContinuously = false
    }

    func stopWalking() {
        walkKeys.removeAll()
        walkTimer?.invalidate()
        walkTimer = nil
    }

    private func walkTick() {
        guard controller.mode == .walk, !walkKeys.isEmpty else { stopWalking(); return }
        let now = Date()
        let dt = min(0.1, max(0, now.timeIntervalSince(walkTime)))
        walkTime = now
        func has(_ codes: UInt16...) -> Double { codes.contains { walkKeys.contains($0) } ? 1 : 0 }
        // W (13) / ↑ (126) — przód, S (1) / ↓ (125) — tył, A (0) / D (2) — w bok, ← (123) / → (124) — obrót.
        let forward = has(13, 126) - has(1, 125)
        let side = has(0) - has(2)
        controller.heading = SceneGeometry.normalize(controller.heading + (has(123) - has(124)) * Self.turnSpeed * dt)
        // Q (12) / E (14) — niżej / wyżej (u447), aż do podłogi.
        controller.eye = min(Self.eyeRange.max, max(Self.eyeRange.min, controller.eye + (has(14) - has(12)) * Self.eyeRange.speed * dt))
        let speed = NSEvent.modifierFlags.contains(.shift) ? Self.runSpeed : Self.walkSpeed
        walkStep(forward * speed * dt, side: side * speed * dt)
    }

    // MARK: Klawisze

    func key(_ event: NSEvent) -> Bool {
        if walkKeyDown(event) { return true }
        if event.keyCode == 53 {
            if controller.pick != nil { controller.pick = nil; return true }
            if store.drawKind != nil { store.drawKind = nil; return true }
            if !store.selection.isEmpty { store.selection = []; return true }
            if store.referenceSelected { store.referenceSelected = false; return true }
            return false
        }
        // Zaznaczona linia odniesienia (u541): ⌫ — usuń, strzałki ↑ ↓ — przesuń równolegle o 5 cm (⇧ — 1 cm).
        if store.referenceSelected, store.canEdit, store.selection.isEmpty, let ref = store.referenceSetting {
            switch event.keyCode {
            case 51, 117:
                store.setReference(nil)
                return true
            case 125, 126:
                let step = event.modifierFlags.contains(.shift) ? 0.01 : 0.05
                store.setReference(SceneReferenceLine.shifted(ref, by: event.keyCode == 126 ? step : -step))
                return true
            default:
                break
            }
        }
        let shift = event.modifierFlags.contains(.shift)
        let command = event.modifierFlags.contains(.command)
        let chars = event.charactersIgnoringModifiers?.lowercased() ?? ""
        if command && chars == "a" {
            store.selectAll()
            return true
        }
        // ⌘Z / ⇧⌘Z — zwykle obsługuje Edycja → Cofnij (menedżer cofania okna); tu, gdy menu klawisza nie przejęło.
        if command && chars == "z" && store.canEdit {
            if shift { store.redo() } else { store.undo() }
            return true
        }
        // Zaznaczenie ma tylko elementy bieżącego trybu (grupy — w aranżacji).
        guard store.canEdit, !store.selection.isEmpty else { return false }
        if command {
            switch chars {
            case "g":
                guard store.editorMode == .arrange else { return false }
                if shift { store.ungroup() } else { store.group() }
                return true
            case "d":
                store.duplicateSelection()
                return true
            default:
                return false
            }
        }
        switch event.keyCode {
        case 51, 117:
            store.askRemoval()
        case 116, 121:
            store.raiseSelection(by: event.keyCode == 116 ? 0.1 : -0.1)
        case 123, 124, 125, 126:
            let step = shift ? 1.0 : 0.1
            var dx = 0.0, dy = 0.0
            if event.keyCode == 123 { dx = -step } else if event.keyCode == 124 { dx = step }
            if event.keyCode == 126 { dy = step } else if event.keyCode == 125 { dy = -step }
            store.updateSelection { item in
                item.x = ((item.x + dx) * 1000).rounded() / 1000
                item.y = ((item.y + dy) * 1000).rounded() / 1000
            }
        default:
            guard chars == "r" else { return false }
            store.rotateSelection(by: shift ? -15 : 15)
        }
        return true
    }

    // MARK: Menu pod prawym przyciskiem

    /// Menu: element spoza zaznaczenia zaznacza się (cała grupa); grupowanie, wyrównanie (patrząc ze sceny), rozmieszczanie
    /// w równych odstępach, oś, powielanie, obrót, odwrócenie przodu sceny (u465), usuwanie; skrzynia stosu pod kursorem (u437)
    /// — obrót tyłem / przodem i polaryzacja.
    private func showMenu(_ event: NSEvent) {
        guard let view else { return }
        let p = view.convert(event.locationInWindow, from: nil)
        let hit = hitItem(p)
        if let hit, !store.selection.contains(hit.id) { store.selectUnit(of: hit.id) }
        let store = self.store
        let controller = self.controller
        let edit = store.canEdit
        let menu = NSMenu(title: "Scena")
        menu.autoenablesItems = false
        if store.selection.isEmpty {
            menu.addItem(menuItem("Zaznacz wszystko", key: "a", enabled: !store.items.isEmpty) { store.selectAll() })
            NSMenu.popUpContextMenu(menu, with: event, for: view)
            return
        }
        let units = store.units
        let many = units.count >= 2
        let title = NSMenuItem(title: store.selectionTitle, action: nil, keyEquivalent: "")
        title.isEnabled = false
        menu.addItem(title)
        menu.addItem(.separator())
        menu.addItem(menuItem("Grupuj", key: "g", enabled: edit && many) { store.group() })
        menu.addItem(menuItem("Rozgrupuj", key: "g", shift: true, enabled: edit && units.contains { $0.group }) { store.ungroup() })
        if let id = store.selectedID, let item = store.items.first(where: { $0.id == id }), !SceneGroups.path(item).isEmpty {
            menu.addItem(menuItem("Zaznacz całą grupę", enabled: true) { store.selectUnit(of: id) })
        }
        // Grafika na froncie (ekran LED, telewizor, ścianka) — też przeciągnięciem pliku z Findera na element.
        if let id = store.selectedID, let item = store.items.first(where: { $0.id == id }), SceneGraphics.canHave(item) {
            let has = SceneGraphics.path(item) != nil
            let video = SceneGraphics.video(item) != nil
            menu.addItem(.separator())
            menu.addItem(menuItem(has && !video ? "Zmień grafikę na ekranie…" : "Wgraj grafikę na ekran…", enabled: edit) { store.chooseGraphic(id) })
            // Wideo MP4 (u422) — ekran LED i telewizor.
            if SceneGraphics.videoKinds.contains(item.kind) {
                menu.addItem(menuItem(video ? "Zmień wideo na ekranie…" : "Wgraj wideo na ekran…", enabled: edit) { store.chooseVideo(id) })
            }
            if has { menu.addItem(menuItem(video ? "Usuń wideo" : "Usuń grafikę", enabled: edit) { store.removeGraphic(id) }) }
            // Makieta ekranu LED (u496).
            if store.screenGroup(of: id) != nil { menu.addItem(menuItem("Makieta ekranu…", enabled: true) { store.screenSheet = id }) }
        }
        // Skrzynia stosu pod kursorem (u437): obrót tyłem / przodem (900-LFC — z ustawieniami Meyer Sound) i polaryzacja.
        if let hit, let id = store.selectedID, id == hit.id, let item = store.items.first(where: { $0.id == id }), item.kind == .speaker,
           let stack = SceneSpeakerStack.stack(item, entry(item)), let k = SceneSpeakerStack.cabinetAt(item, entry(item), hit.point) {
            store.focusCabinet(id, k)
            let cabinet = SceneSpeakerStack.cabinets(item.params, count: stack.poses.count)[k]
            menu.addItem(.separator())
            let header = NSMenuItem(title: stack.poses.count > 1 ? "Skrzynia \(k + 1) z \(stack.poses.count) (od góry)" : "Skrzynia",
                                    action: nil, keyEquivalent: "")
            header.isEnabled = false
            menu.addItem(header)
            menu.addItem(menuItem(cabinet.rear ? "Obróć przodem" : "Obróć tyłem", enabled: edit) {
                store.changeCabinet(id, k) { c, e in SceneSpeakerStack.rearPatch(c, rear: !c.rear, entry: e) }
            })
            menu.addItem(menuItem(cabinet.invert ? "Polaryzacja normalna (+)" : "Odwróć polaryzację (−)", enabled: edit) {
                store.changeCabinet(id, k) { c, _ in
                    var next = c
                    next.invert.toggle()
                    return next
                }
            })
        }
        menu.addItem(.separator())
        let align = NSMenu(title: "Wyrównaj")
        align.autoenablesItems = false
        for mode in SceneGroups.AlignMode.allCases {
            align.addItem(menuItem(mode.label, enabled: edit && many) { store.align(mode) })
        }
        let alignItem = NSMenuItem(title: "Wyrównaj (patrząc ze sceny)", action: nil, keyEquivalent: "")
        alignItem.submenu = align
        menu.addItem(alignItem)
        let spread = NSMenu(title: "Rozmieść")
        spread.autoenablesItems = false
        spread.addItem(menuItem("W poprzek", enabled: edit && units.count >= 3) { store.distribute(across: true) })
        spread.addItem(menuItem("W głąb (od sceny)", enabled: edit && units.count >= 3) { store.distribute(across: false) })
        let spreadItem = NSMenuItem(title: "Rozmieść w równych odstępach", action: nil, keyEquivalent: "")
        spreadItem.submenu = spread
        menu.addItem(spreadItem)
        menu.addItem(.separator())
        menu.addItem(menuItem("Wyśrodkuj na osi", enabled: edit) { store.centerSelection() })
        menu.addItem(menuItem("Powiel symetrycznie", enabled: edit) { store.mirrorSelection() })
        menu.addItem(menuItem("Powiel…", enabled: edit) { controller.repeatOpen = true })
        menu.addItem(menuItem("Powiel obok", key: "d", enabled: edit) { store.duplicateSelection() })
        menu.addItem(menuItem("Obróć o 90°", enabled: edit) { store.rotateSelection(by: 90) })
        // Odwrócenie przodu sceny (u465): w zaznaczeniu jedna scena (zwykle z grupą — schodami).
        let stages = store.items.filter { $0.kind == .stage && store.selection.contains($0.id) }
        if stages.count == 1 {
            let stageId = stages[0].id
            menu.addItem(menuItem("Odwróć przód sceny", enabled: edit) { store.flipStageFront(stageId) })
        }
        if store.blocks != nil {
            menu.addItem(menuItem("Zapisz w bibliotece…", enabled: store.canSaveBlocks) { store.askSaveBlock() })
        }
        // Wspólny obraz na zaznaczone ekrany (u461).
        let screens = store.spanTargets.count
        if screens >= 2 {
            menu.addItem(menuItem("Jeden obraz na \(screens) \(SceneGraphics.screensWord(screens))…", enabled: edit) { store.chooseSpan(video: false) })
        }
        menu.addItem(.separator())
        // Kłódka (u461): bez przesuwania, obracania i usuwania.
        let allLocked = store.lockedAmong(store.selection).count == store.selection.count
        menu.addItem(menuItem(allLocked ? "Odblokuj" : "Zablokuj", enabled: edit) { store.setLocked(store.selection, !allLocked) })
        menu.addItem(menuItem("Usuń…", enabled: edit) { store.askRemoval() })
        NSMenu.popUpContextMenu(menu, with: event, for: view)
    }

    /// Pozycja menu z czynnością (skrót tylko jako podpowiedź — działa na widoku sceny).
    private func menuItem(_ title: String, key: String = "", shift: Bool = false, enabled: Bool,
                          _ action: @escaping @MainActor () -> Void) -> NSMenuItem {
        let target = VisualizationMenuAction(action)
        let item = NSMenuItem(title: title, action: #selector(VisualizationMenuAction.run(_:)), keyEquivalent: key)
        if !key.isEmpty { item.keyEquivalentModifierMask = shift ? [.command, .shift] : [.command] }
        item.target = target
        // `target` w NSMenuItem jest słaby — czynność trzyma `representedObject`.
        item.representedObject = target
        item.isEnabled = enabled
        return item
    }
}

/// Czynność pozycji menu pod prawym przyciskiem (cel `NSMenuItem`).
@MainActor final class VisualizationMenuAction: NSObject {
    private let action: @MainActor () -> Void

    init(_ action: @escaping @MainActor () -> Void) {
        self.action = action
    }

    @objc func run(_ sender: Any?) { action() }
}
