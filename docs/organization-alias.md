# Alias organizacji — wyszukiwanie i wyświetlanie

## Zasada

- **W systemie (CRM, aplikacja na Maca, telefon) organizacja jest pokazywana pod aliasem** — krótką nazwą, której używamy na co dzień (np. „Hotel Warmiński”). Gdy alias jest pusty, pokazujemy pełną nazwę.
- **Wyszukiwanie organizacji zawsze działa po aliasie, pełnej nazwie i NIP** — wszędzie, gdzie wybiera się lub filtruje organizację.
- **Pełna (prawna) nazwa zostaje tam, gdzie wymaga jej prawo i dokument:**
  - faktury: nabywca, odbiorca, KSeF, PDF faktury, faktura końcowa („Podmiot”);
  - umowy (`eventContractData`) i nazwa prawna w PDF oferty (`organizationLegalName`);
  - pola „Nazwa pełna / prawna” w karcie organizacji.
  W wyborze nabywcy i odbiorcy faktury lista pokazuje pełną nazwę, a alias jest podpowiedzią obok — można go wpisać w wyszukiwarkę.

Migracja bazy nie jest potrzebna — kolumna `organizations.alias` już istnieje.

## Wspólne narzędzia

| Gdzie | Plik | Co daje |
|---|---|---|
| CRM i serwer (także serwer aplikacji na Maca) | `src/lib/CRM/organizations/organizationName.ts` | `organizationLabel` (alias → nazwa), `organizationFullNameHint` (pełna nazwa pod aliasem), `organizationMatches` (wyszukiwanie po aliasie, nazwie, NIP; bez polskich znaków i wielkości liter), `organizationSearchOr` (filtr `.or(...)` PostgREST po `name`, `alias`, `nip` i dodatkowych kolumnach) |
| Telefon | `mobile/src/lib/organizationName.ts` | ta sama kopia — pilnuje jej `scripts/ci/check-shared-copies.mjs` |
| Mac | `desktop/mac/Sources/Mavinci/OrganizationNaming.swift` | `label`, `fullNameHint`, `matches` (na `SearchText.fold`, jak na serwerze) |

## Gdzie zmieniono

**Wyszukiwanie po aliasie (serwer):** klient w zapytaniu (`InquiryClientModal`), wypożyczenia (`RentalFormModal`, `native/rental.ts`), faktura końcowa (`FinalInvoiceWizardModal`, `native/financeFinalInvoice.ts`), broszury (odbiorcy, wybór klienta, lista, `native/brochures.ts`), narzędzia zapytania (`native/inquiryWorkspaceTools.ts`).

**Wyszukiwanie po aliasie (lista w pamięci):** kreator oferty (CRM `OfferStep1`, Mac `OfferWizardView`), nabywca faktury (CRM `BuyerSearchInput` — alias dociągany obok RPC `get_business_clients`, które go nie zwraca; Mac `InvoiceFormParts`), odbiorca faktury (`InvoiceRecipientEditor`, Mac), nabywca po korekcie (Mac), kontakty (filtr organizacji), handlowcy, nowy event (Mac `EventCreateSheet`, telefon `EventCreateScreen`).

**Wyświetlanie aliasu:** kalendarz (filtr klientów — teraz organizacje pod aliasem i osoby; poprawiony błąd: filtr porównywał nazwy organizacji z identyfikatorami kontaktów), karta eventu, oferty (lista, strona, PDF broszury), wiadomości, produkty i podwykonawcy, szybkie akcje kontaktu, e-maile do klienta (nazwa adresata), posty i grafiki social media, karta eventu do druku, wszystkie odpowiedzi serwera aplikacji na Maca i telefon (`src/lib/native/*`).

## Sprawdzanie

1. CRM → Oferty → Nowa oferta → Klient biznesowy: wpisz alias — organizacja się znajduje, na liście alias, pod nim pełna nazwa.
2. CRM → Faktury → Nowa: w polu nabywcy wpisz alias — znajduje się organizacja; po wyborze faktura ma pełną nazwę.
3. Kalendarz → filtr „Klienci”: organizacje pod aliasem; zaznaczenie pokazuje eventy tej organizacji.
4. Mac → Nowy event / Nowa oferta / Faktura: wyszukiwanie po aliasie, na liście alias (oferta, event) albo pełna nazwa z aliasem obok (faktura).
5. Telefon → Nowy event: wyszukiwanie po aliasie, pod aliasem pełna nazwa.
