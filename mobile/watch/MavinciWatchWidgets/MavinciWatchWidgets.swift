import SwiftUI
import WidgetKit

// MARK: Komplikacja Mavinci na tarczy zegarka i w Smart Stacku (u362)
//
// Sygnet Mavinci (symbol `mavinci.signet` — ten sam co w Finderze na Macu, `desktop/mac/Resources/FinderSymbol.xcassets`)
// otwiera aplikację Mavinci na zegarku: „Powiedz”, Spotkanie, Zadanie, Zapytanie. Komplikacja nie pobiera danych.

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

struct MavinciCaptureView: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                signet(size: 24)
            }
        case .accessoryCorner:
            signet(size: 22)
                .widgetLabel { Text("Mavinci") }
        case .accessoryRectangular:
            HStack(spacing: 8) {
                signet(size: 26)
                VStack(alignment: .leading, spacing: 2) {
                    Text("MAVINCI")
                        .font(.headline)
                        .widgetAccentable()
                    Text("Spotkanie, zadanie, zapytanie — głosem")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
            }
        case .accessoryInline:
            Label("Mavinci — zapisz głosem", systemImage: "mic.fill")
        default:
            signet(size: 24)
        }
    }

    private func signet(size: CGFloat) -> some View {
        Image("mavinci.signet")
            .font(.system(size: size))
            .foregroundStyle(WidgetBrand.gold)
            .widgetAccentable()
            .accessibilityLabel("Mavinci")
    }
}

struct MavinciCaptureWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MavinciCapture", provider: MavinciCaptureProvider()) { _ in
            MavinciCaptureView()
                .containerBackground(for: .widget) { WidgetBrand.navy }
        }
        .configurationDisplayName("Mavinci")
        .description("Spotkanie, zadanie albo zapytanie — głosem.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct MavinciWatchWidgetsBundle: WidgetBundle {
    var body: some Widget {
        MavinciCaptureWidget()
    }
}
