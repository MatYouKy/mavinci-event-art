import Foundation
import SwiftUI

/// Grono LINA z boku i kąty skrzynia po skrzyni — olinowanie Meyer Sound w edytorze wizualizacji (jak `MeyerArrayView.tsx`
/// w CRM). Rysunek z wymiarów producenta (`SceneMeyer.rig`: obrys skrzyń, rama MG-MINA/LINA, łączniki GuideALinks ze sworzniami;
/// przód w prawo, z pochyleniem elementu), obok wiersze od góry — jeden na skrzynię (wybór kąta i kąt skrzyni) i wiersz ramy
/// (nad gronem podwieszonym, pod stosem). Skala i przesunięcie rysunku są dobrane tak, żeby skrzynie stały na wysokości swoich
/// wierszy; cienka linia prowadzi od frontu skrzyni (i od ramy) do jej wiersza. Najechanie na wiersz albo na skrzynię podświetla
/// skrzynię, jej oś i łączniki, które ustawia jej kąt (`MeyerLink.row`); kliknięcie skrzyni na rysunku zaznacza jej wiersz. Od u444
/// także LINA na jarzmie MYA i uchwycie U MUB: zamiast ramy — uchwyt z boku (`SceneMeyer.hardwareSide`) i wiersz z jego nazwą.
struct MeyerArrayView: View {
    /// Wiersz skrzyni: wybrana wartość (`nil` — skrzynia bez kąta do ustawienia, np. dolna w stosie bez ramy), opcje, co ustawia
    /// wybór, tekst zamiast wyboru i zapis wyboru.
    struct Row {
        var value: Double?
        var options: [(value: Double, label: String)]
        var title: String
        var note = ""
        var set: (Double) -> Void
    }

    /// Wiersz ramy: orientacja ramy grona podwieszonego (`SceneMeyer.orientations`), stos na ramie MG-MINA/LINA albo uchwyt (u444 —
    /// nazwa i dymek).
    enum Frame {
        case orientation(String, (String) -> Void)
        case stand(Bool, (Bool) -> Void)
        case label(String, String)
    }

    let rig: MeyerRig
    /// Wiersze skrzyń od góry (tyle, ile skrzyń).
    let rows: [Row]
    let frame: Frame
    let canEdit: Bool
    @Environment(\.crmTheme) private var theme
    /// Wiersz pod kursorem i zaznaczony kliknięciem na rysunku: skrzynia (od 0) albo rama (−1).
    @State private var hover: Int?
    @State private var picked: Int?

    /// Wiersz listy, odstęp, szerokość rysunku i margines [pt]; promień sworznia GuideALinka [m] (jak w bryle LINA).
    private static let rowHeight: CGFloat = 24, gap: CGFloat = 4, width: CGFloat = 100, pad: CGFloat = 6
    private static let pin = 0.0085

    private var listRows: Int { rig.cabinets.count + 1 }
    private var height: CGFloat { CGFloat(listRows) * Self.rowHeight + CGFloat(listRows - 1) * Self.gap }
    private var frameRowIndex: Int { rig.flown ? 0 : listRows - 1 }
    private func cabinetRow(_ k: Int) -> Int { k + (rig.flown ? 1 : 0) }
    private func centerY(_ row: Int) -> Double { Double(row) * Double(Self.rowHeight + Self.gap) + Double(Self.rowHeight) / 2 }

    var body: some View {
        let active = hover ?? picked
        HStack(alignment: .top, spacing: 8) {
            Canvas { context, _ in draw(&context, active: active) }
                .frame(width: Self.width, height: height)
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
                .contentShape(Rectangle())
                .onContinuousHover(coordinateSpace: .local) { phase in
                    switch phase {
                    case .active(let location): hover = hit(location)
                    case .ended: hover = nil
                    }
                }
                .onTapGesture(coordinateSpace: .local) { location in picked = hit(location) }
                .accessibilityLabel("Grono z boku — przód w prawo")
            VStack(alignment: .leading, spacing: Self.gap) {
                if rig.flown { frameLine(active) }
                ForEach(rig.cabinets.indices, id: \.self) { k in cabinetLine(k, active) }
                if !rig.flown { frameLine(active) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: Wiersze

    /// Wiersz skrzyni `k`: numer, wybór kąta (albo opis) i kąt skrzyni.
    @ViewBuilder private func cabinetLine(_ k: Int, _ active: Int?) -> some View {
        HStack(spacing: 4) {
            Text("\(k + 1)").font(.caption.weight(.medium)).monospacedDigit().foregroundStyle(theme.accent).frame(width: 18)
            if k < rows.count, let value = rows[k].value {
                let row = rows[k]
                Picker(row.title, selection: Binding(get: { value }, set: { row.set($0) })) {
                    ForEach(row.options, id: \.value) { option in Text(option.label).tag(option.value) }
                }
                .labelsHidden()
                .controlSize(.small)
                .help(row.title)
                .disabled(!canEdit)
            } else {
                Text(k < rows.count ? rows[k].note : "").font(.caption).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }
            Text(SceneMeyer.angleText(rig.cabinets[k].a)).font(.caption).monospacedDigit().foregroundStyle(.secondary)
                .frame(width: 44, alignment: .trailing)
                .help("Kąt skrzyni (downtilt z minusem)")
        }
        .padding(.horizontal, 4)
        .frame(height: Self.rowHeight)
        .background(RoundedRectangle(cornerRadius: 5).fill(active == k ? theme.accent.opacity(0.15) : Color.clear))
        .onHover { inside in lineHover(k, inside) }
    }

    /// Wiersz ramy: orientacja ramy albo stos na ramie.
    @ViewBuilder private func frameLine(_ active: Int?) -> some View {
        HStack(spacing: 4) {
            switch frame {
            case let .orientation(value, set):
                Picker("Orientacja ramy MG-MINA/LINA", selection: Binding(get: { value }, set: { set($0) })) {
                    ForEach(SceneMeyer.orientations, id: \.value) { o in Text("Rama: \(o.short)").tag(o.value).help("\(o.label): \(o.hint)") }
                }
                .labelsHidden()
                .controlSize(.small)
                .disabled(!canEdit)
            case let .stand(on, set):
                Toggle("Rama pod stosem", isOn: Binding(get: { on }, set: { set($0) }))
                    .controlSize(.small)
                    .disabled(!canEdit)
                    .help("Stos na ramie MG-MINA/LINA (groundstack)")
                Spacer(minLength: 0)
            case let .label(text, help):
                Text(text).font(.caption).lineLimit(1).help(help)
                Spacer(minLength: 0)
            }
        }
        .padding(.horizontal, 4)
        .frame(height: Self.rowHeight)
        .background(RoundedRectangle(cornerRadius: 5).fill(active == -1 ? theme.accent.opacity(0.15) : Color.clear))
        .onHover { inside in lineHover(-1, inside) }
    }

    /// Kursor nad wierszem `row` albo poza nim (wyjście z wiersza czyści podświetlenie, tylko gdy nie ma już innego).
    private func lineHover(_ row: Int, _ inside: Bool) {
        if inside {
            hover = row
        } else if hover == row {
            hover = nil
        }
    }

    // MARK: Rysunek

    /// Skala [pt/m] i przesunięcie rysunku (jak `fit` w CRM): skrzynie (i rama) jak najbliżej środków swoich wierszy (najmniejsze
    /// kwadraty), skala nie większa niż pozwala szerokość i wysokość rysunku.
    private struct Fit {
        let s: Double, ox: Double, off: Double
        func at(_ p: SIMD2<Double>) -> CGPoint { CGPoint(x: ox + s * p.x, y: off - s * p.y) }
    }

    private var fit: Fit {
        var targets: [(z: Double, y: Double)] = rig.cabinets.indices.map { k in (z: rig.cabinets[k].z, y: centerY(cabinetRow(k))) }
        if let main = frameShapes.first, !main.isEmpty {
            targets.append((z: main.reduce(0.0) { $0 + $1.y } / Double(main.count), y: centerY(frameRowIndex)))
        }
        let n = Double(targets.count)
        let mz = targets.reduce(0.0) { $0 + $1.z } / n, my = targets.reduce(0.0) { $0 + $1.y } / n
        var szz = 0.0, szy = 0.0
        for t in targets {
            szz += (t.z - mz) * (t.z - mz)
            szy += (t.z - mz) * (t.y - my)
        }
        let w = Double(Self.width), h = Double(height), pad = Double(Self.pad)
        let limit = min((w - 2 * pad) / max(rig.x1 - rig.x0, 1e-3), (h - 2 * pad) / max(rig.z1 - rig.z0, 1e-3))
        let best = szz > 1e-9 ? -szy / szz : limit
        let s = best > 0 ? min(best, limit) : limit
        // y = off − s·z; rysunek w całości w ramce.
        let off = min(max(my + s * mz, pad + s * rig.z1), h - pad + s * rig.z0)
        let ox = pad + (w - 2 * pad - s * (rig.x1 - rig.x0)) * 0.35 - s * rig.x0
        return Fit(s: s, ox: ox, off: off)
    }

    private func cabinetShape(_ k: Int, _ view: Fit) -> [CGPoint] {
        SceneMeyer.sideOutline(rig.model).map { view.at(SceneMeyer.point(rig.cabinets[k], $0.x, $0.y)) }
    }

    /// Rama (obrys) albo uchwyt z boku (u444; pierwszy wielokąt — sam uchwyt, do linii od wiersza) w układzie elementu.
    private var frameShapes: [[SIMD2<Double>]] {
        if let grid = rig.grid {
            let box = SceneMeyer.gridBox(for: grid.model)
            return [[(box.x0, box.z0), (box.x1, box.z0), (box.x1, box.z1), (box.x0, box.z1)].map { SceneMeyer.gridPoint(grid, $0.0, $0.1) }]
        }
        return SceneMeyer.hardwareSide(rig)
    }

    private func frameShape(_ view: Fit) -> [[CGPoint]] { frameShapes.map { $0.map { view.at($0) } } }

    private func polygon(_ points: [CGPoint]) -> Path {
        var path = Path()
        path.addLines(points)
        path.closeSubpath()
        return path
    }

    private func line(_ a: CGPoint, _ b: CGPoint) -> Path {
        var path = Path()
        path.move(to: a)
        path.addLine(to: b)
        return path
    }

    /// Skrzynia (od 0) albo rama (−1) pod punktem rysunku.
    private func hit(_ location: CGPoint) -> Int? {
        let view = fit
        if let k = rig.cabinets.indices.last(where: { polygon(cabinetShape($0, view)).contains(location) }) { return k }
        if frameShape(view).contains(where: { polygon($0).contains(location) }) { return -1 }
        return nil
    }

    private func draw(_ context: inout GraphicsContext, active: Int?) {
        let view = fit
        let gold = theme.accent
        let light = Color.primary
        let width = Self.width, h = height
        let frontX = SceneMeyer.sideOutline(rig.model)[0].x
        if !rig.flown {
            let y = view.at(SIMD2(0, 0)).y
            context.fill(Path(CGRect(x: 0, y: y, width: width, height: max(0, h - y))), with: .color(light.opacity(0.04)))
            context.stroke(line(CGPoint(x: 0, y: y), CGPoint(x: width, y: y)), with: .color(light.opacity(0.3)), lineWidth: 1)
        }
        let dash = StrokeStyle(lineWidth: 1, dash: [2, 2])
        let frames = frameShape(view)
        if let main = frames.first, !main.isEmpty {
            let start = CGPoint(x: main.map(\.x).max() ?? 0, y: main.map(\.y).reduce(0, +) / CGFloat(main.count))
            context.stroke(line(start, CGPoint(x: width, y: CGFloat(centerY(frameRowIndex)))),
                           with: .color(active == -1 ? gold.opacity(0.8) : light.opacity(0.22)), style: dash)
        }
        for k in rig.cabinets.indices {
            let pose = rig.cabinets[k]
            let front = view.at(SceneMeyer.point(pose, frontX, 0))
            let on = active == k
            context.stroke(line(front, CGPoint(x: width, y: CGFloat(centerY(cabinetRow(k))))),
                           with: .color(on ? gold.opacity(0.5) : light.opacity(0.22)), style: dash)
            let t = pose.a * .pi / 180
            if on && cos(t) > 0.05 {
                // Oś skrzyni do prawej krawędzi rysunku — kąt jak w wierszu.
                let end = CGPoint(x: width, y: front.y + (width - front.x) * CGFloat(sin(t) / cos(t)))
                context.stroke(line(front, end), with: .color(gold.opacity(0.95)), lineWidth: 1.25)
            }
        }
        // Rama pod skrzyniami; uchwyt (u444) na skrzyniach — boki uchwytu U i płytki MPA są na zewnątrz skrzyń.
        if rig.hardware == nil { drawFrames(&context, frames, active: active) }
        let tall = CGFloat(rig.cabinet.height * view.s)
        for k in rig.cabinets.indices {
            let on = active == k
            let shape = cabinetShape(k, view)
            let path = polygon(shape)
            context.fill(path, with: .color(on ? gold.opacity(0.35) : light.opacity(0.14)))
            context.stroke(path, with: .color(on ? gold : light.opacity(0.45)), style: StrokeStyle(lineWidth: 1, lineJoin: .round))
            context.stroke(line(shape[0], shape[1]), with: .color(on ? gold : light.opacity(0.85)), lineWidth: 1.5)
            if tall >= 8 {
                let center = view.at(SIMD2(rig.cabinets[k].x, rig.cabinets[k].z))
                context.draw(Text("\(k + 1)").font(.system(size: min(10, tall * 0.6))).foregroundColor(on ? gold : light),
                             at: center, anchor: .center)
            }
        }
        let linkWidth = CGFloat(max(1.5, SceneMeyer.link.width * view.s))
        let radius = CGFloat(max(1.2, Self.pin * view.s))
        for link in rig.links {
            let on = link.row != nil && link.row == active
            let color = on ? gold : light.opacity(0.55)
            let a = view.at(link.from), b = view.at(link.to)
            context.stroke(line(a, b), with: .color(color), style: StrokeStyle(lineWidth: linkWidth, lineCap: .round))
            for p in [a, b] {
                context.fill(Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius, width: 2 * radius, height: 2 * radius)), with: .color(color))
            }
        }
        if rig.hardware != nil { drawFrames(&context, frames, active: active) }
    }

    /// Rama albo uchwyt (wiersz ramy podświetlony — złoty).
    private func drawFrames(_ context: inout GraphicsContext, _ frames: [[CGPoint]], active: Int?) {
        for shape in frames {
            let path = polygon(shape)
            context.fill(path, with: .color(active == -1 ? theme.accent.opacity(0.35) : Color.primary.opacity(rig.hardware != nil ? 0.4 : 0.3)))
            context.stroke(path, with: .color(active == -1 ? theme.accent : Color.primary.opacity(0.35)), lineWidth: 1)
        }
    }
}
