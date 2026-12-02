import Foundation

/// Nazwa organizacji w aplikacji: alias (krótka nazwa), a gdy go nie ma — pełna nazwa.
/// Pełna (prawna) nazwa zostaje na fakturach (nabywca, odbiorca, KSeF), w umowach i w polach „Nazwa pełna / prawna”.
/// Wyszukiwanie organizacji — zawsze po aliasie, pełnej nazwie i NIP (jak `organizationName.ts` w CRM).
enum OrganizationNaming {
    /// Nazwa do wyświetlenia: alias, inaczej pełna nazwa.
    static func label(name: String, alias: String?) -> String {
        let short = (alias ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return short.isEmpty ? name : short
    }

    /// Pełna nazwa pod aliasem w listach wyboru (nil, gdy nie ma aliasu albo jest taki sam jak nazwa).
    static func fullNameHint(name: String, alias: String?) -> String? {
        let short = (alias ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let full = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !short.isEmpty, !full.isEmpty, SearchText.fold(short) != SearchText.fold(full) else { return nil }
        return full
    }

    /// Czy organizacja pasuje do wpisanego tekstu: każde słowo w aliasie, pełnej nazwie, NIP albo `extra` (np. miasto, e-mail).
    static func matches(_ query: String, name: String, alias: String?, nip: String = "", extra: [String] = []) -> Bool {
        let words = SearchText.fold(query).split(separator: " ").map(String.init)
        if words.isEmpty { return true }
        let digits = nip.filter(\.isNumber)
        let haystack = SearchText.fold(([alias ?? "", name, nip, digits] + extra).filter { !$0.isEmpty }.joined(separator: " "))
        return words.allSatisfy { haystack.contains($0) }
    }
}
