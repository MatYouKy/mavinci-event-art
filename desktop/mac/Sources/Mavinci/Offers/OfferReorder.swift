import SwiftUI

// MARK: Przeciąganie pozycji oferty i propozycji dodatkowych („Zobacz, co warto dobrać do takiego eventu”)
// Obie listy to `LiveReorderList` (`LiveReorder.swift` — przesuwanie „jak w przeglądarce”). Uchwyt przenosi `OfferDragPayload`,
// więc wiersz można też upuścić na drugiej liście: propozycję w wycenie („Przenieś do głównej listy”) albo pozycję w propozycjach
// („Przenieś do proponowanych”) — z tym samym potwierdzeniem co w menu wiersza.

/// Wiersz oferty przeciągany uchwytem: pozycja (`offer_items`) albo propozycja dodatkowa (z nazwą do potwierdzenia, bo lista
/// pozycji nie ma danych propozycji). Lista rozpoznaje po nim kolejność we własnej liście i przeniesienie z drugiej.
enum OfferDragPayload: Equatable {
    case item(String)
    case recommendation(id: String, name: String)

    static let itemPrefix = "mavinci-offer-item:"
    static let recommendationPrefix = "mavinci-offer-rec:"

    var isItem: Bool {
        if case .item = self { return true }
        return false
    }

    var isRecommendation: Bool {
        if case .recommendation = self { return true }
        return false
    }

    var text: String {
        switch self {
        case .item(let id): return "\(Self.itemPrefix)\(id)"
        case .recommendation(let id, let name): return "\(Self.recommendationPrefix)\(id)\n\(name)"
        }
    }

    init?(_ text: String) {
        if text.hasPrefix(Self.itemPrefix) {
            let id = String(text.dropFirst(Self.itemPrefix.count))
            guard !id.isEmpty else { return nil }
            self = .item(id)
        } else if text.hasPrefix(Self.recommendationPrefix) {
            let parts = text.dropFirst(Self.recommendationPrefix.count).split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false)
            guard let id = parts.first, !id.isEmpty else { return nil }
            self = .recommendation(id: String(id), name: parts.count > 1 ? String(parts[1]) : "")
        } else {
            return nil
        }
    }
}

/// Teksty potwierdzeń przeniesienia między listami (menu wiersza i przeciąganie uchwytem).
enum OfferMoveText {
    static let toMainTitle = "Przenieść produkt do głównej listy?"
    static let toProposalsTitle = "Przenieść pozycję do proponowanych?"

    static func toMain(_ name: String) -> String {
        "„\(name)” trafi do wyceny oferty z ilością, konfiguracją i ceną z propozycji i zniknie z sekcji propozycji."
    }

    static func toProposals(_ name: String) -> String {
        "„\(name)” zniknie z wyceny oferty i trafi do sekcji „Zobacz, co warto dobrać do takiego eventu” z tą samą ilością, konfiguracją i ceną po rabacie. Koszty wewnętrzne, notatki i przypisanie do pakietów oferty nie przechodzą."
    }
}

/// Propozycja upuszczona na liście pozycji — czeka na potwierdzenie „Przenieś do głównej listy”.
struct OfferProposalDrop: Identifiable, Equatable {
    let id: String
    let name: String
    var label: String { name.isEmpty ? "Propozycja" : name }
}
