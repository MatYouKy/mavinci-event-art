import SwiftUI
import WidgetKit

// MARK: Komplikacje Mavinci na tarczy zegarka i w Smart Stacku (u362, u394)
//
// „Mavinci — mów” (rodzaj `MavinciCapture` — ta sama komplikacja co wcześniej, już ustawiona na tarczy): sygnet z mikrofonem;
// stuknięcie otwiera aplikację od razu w nagrywaniu (`mavinciwatch://nagraj`) — mówisz, po chwili ciszy wpis się zapisuje.
// „Mavinci” (`MavinciOpen`): sam sygnet — otwiera aplikację (Zapisz, Eventy, Spotkania). Sygnet — symbol `mavinci.signet`
// (ten sam co w Finderze na Macu, `desktop/mac/Resources/FinderSymbol.xcassets`). Komplikacje nie pobierają danych.

private enum WidgetBrand {
    static let gold = Color(red: 211 / 255, green: 187 / 255, blue: 115 / 255)
    static let navy = Color(red: 28 / 255, green: 31 / 255, blue: 51 / 255)
}

struct MavinciCaptureEntry: TimelineEntry {
    let date: Date
}

struct MavinciCaptureProvider: TimelineProvider {
    func placeholder(in context: Context) -> MavinciCaptureEntry {
        MavinciCaptureEntry(date: Date())
    }

    func getSnapshot(in context: Context, completion: @escaping (MavinciCaptureEntry) -> Void) {
        completion(MavinciCaptureEntry(date: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<MavinciCaptureEntry>) -> Void) {
        completion(Timeline(entries: [MavinciCaptureEntry(date: Date())], policy: .never))
    }
}

/// `record` — „Mavinci — mów” (sygnet z mikrofonem, nagrywanie od razu), inaczej — „Mavinci” (otwiera aplikację).
struct MavinciCaptureView: View {
    @Environment(\.widgetFamily) private var family
    let record: Bool

    var body: some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                mark(size: 24)
            }
        case .accessoryCorner:
            mark(size: 22)
                .widgetLabel { Text(record ? "Mavinci — mów" : "Mavinci") }
        case .accessoryRectangular:
            HStack(spacing: 8) {
                mark(size: 26)
                VStack(alignment: .leading, spacing: 2) {
                    Text("MAVINCI")
                        .font(.headline)
                        .widgetAccentable()
                    Text(record ? "Stuknij i mów: spotkanie, zadanie, zapytanie" : "Zapisz, eventy, spotkania")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
            }
        case .accessoryInline:
            if record {
                Label("Mavinci — mów", systemImage: "mic.fill")
            } else {
                Text("Mavinci")
            }
        default:
            mark(size: 24)
        }
    }

    /// Sygnet; przy nagrywaniu z małym mikrofonem w rogu.
    private func mark(size: CGFloat) -> some View {
        ZStack(alignment: .bottomTrailing) {
            Image("mavinci.signet")
                .font(.system(size: size))
                .foregroundStyle(WidgetBrand.gold)
                .widgetAccentable()
            if record {
                Image(systemName: "mic.fill")
                    .font(.system(size: size * 0.42, weight: .bold))
                    .foregroundStyle(.white)
                    .offset(x: size * 0.18, y: size * 0.12)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(record ? "Mavinci — mów" : "Mavinci")
    }
}

/// „Mavinci — mów”: stuknięcie otwiera aplikację od razu w nagrywaniu.
struct MavinciCaptureWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MavinciCapture", provider: MavinciCaptureProvider()) { _ in
            MavinciCaptureView(record: true)
                .widgetURL(URL(string: "mavinciwatch://nagraj"))
                .containerBackground(for: .widget) { WidgetBrand.navy }
        }
        .configurationDisplayName("Mavinci — mów")
        .description("Stuknij i mów: spotkanie, zadanie albo zapytanie. Zapis po chwili ciszy.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
    }
}

/// „Mavinci”: otwiera aplikację (Zapisz, Eventy, Spotkania).
struct MavinciOpenWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MavinciOpen", provider: MavinciCaptureProvider()) { _ in
            MavinciCaptureView(record: false)
                .containerBackground(for: .widget) { WidgetBrand.navy }
        }
        .configurationDisplayName("Mavinci")
        .description("Aplikacja Mavinci: zapis, eventy i spotkania.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct MavinciWatchWidgetsBundle: WidgetBundle {
    var body: some Widget {
        MavinciCaptureWidget()
        MavinciOpenWidget()
    }
}
