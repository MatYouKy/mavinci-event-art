# „Zarezerwuj sprzęt” — zaakceptowany brak i „Rozwiąż konflikt”

Okno przy akceptacji oferty z eventem: CRM — `src/components/crm/ReserveEquipmentModal.tsx`, Mac — `OfferReservationSheet.swift`
(serwer: `src/lib/native/offerReservation.ts`). Sprzęt oferty z dostępnością w terminie: `get_offer_equipment_for_reservation`,
zapis: `reserve_selected_equipment`.

## Zaakceptowany brak (18.12.2026, migracja `20261218170000_offer_reservation_kit_conflicts.sql`)

- „Zaakceptuj brak” zapisuje pozycję jako brak (`event_equipment.is_optional`, `reservation_status = 'planned'`). Brak nie
  zabiera sprzętu: nie jest wymagany na checkliście i przy pakowaniu.
- Blokada zestawów (`validate_event_kit_inventory`) braku nie sprawdza i nie wlicza do rezerwacji innych pozycji, a zajętość
  w oknie rezerwacji (`private.offer_reservation_demand`) go pomija. Wcześniej brak zestawu (np. zestaw „2 × lampa” z jedną
  niesprawną lampą) kończył zapis błędem „…: rezerwacje wymagają 2, sprawnych 1, brakuje 1” i oferty nie dało się zaakceptować.
- Zamiana braku w zwykłą rezerwację (bez `is_optional` albo z innym statusem) jest sprawdzana jak każda rezerwacja.

## „Rozwiąż konflikt”

- Zamienniki liczy baza: `get_offer_reservation_substitutes(oferta, 'item' | 'kit', id, pakiet)` — aktywny sprzęt z tej samej
  kategorii magazynu z liczbą sztuk dostępnych w terminie eventu, tą samą regułą co okno rezerwacji (sprawne sztuki minus
  rezerwacje innych eventów w terminie, sprzęt dodany ręcznie do eventu i wynajem, minus sprzęt, który zabiera już ta oferta;
  zamiennik zapisany wcześniej dla tego samego sprzętu wraca do puli, bo nowy go zastąpi). Wcześniej okno liczyło tylko
  egzemplarze o statusie „dostępny”, bez terminu, a przy zestawie lista była zawsze pusta („Nie znaleziono dostępnych
  zamienników w tej kategorii”).
- **Zestaw**: okno pokazuje brakujący sprzęt zestawu (także z zestawów w nim), np. „W zestawie brakuje: IMRELAX LED 300W —
  1 szt.”, i zamienniki tego sprzętu z dopiskiem „Zamiast: …”; domyślna ilość zamiennika to brakujące sztuki. Zapis zamienia
  brakujący sprzęt, a `get_offer_selected_equipment` rozkłada tyle zestawów, ile trzeba, na cały ich sprzęt — np. zamiast
  zestawu „Imrelax” (2 × IMRELAX) oferta rezerwuje 1 × IMRELAX i 1 × A.LEDA Bee Eyes K10.
- Okno wyjaśnia, gdy zestawu nie da się tak rozwiązać: zestaw z kablami (rezerwacja obejmuje sprzęt i zestawy), brakuje samych
  zestawów albo brakujący sprzęt jest też osobno w ofercie (zamienia się go w jego wierszu). Wtedy: „Zaakceptuj brak” albo zmiana
  sprzętu w produkcie oferty.
- Zamiennik sprzętu wybranego wprost w ofercie — bez zmian (ilość zamiennika zdejmowana z tego sprzętu).
- Mac: GET `op=substitutes&id=…&item=…&type=…&package=…`, POST `substitutionSave` z `itemType` i `componentId` (sprzęt zestawu,
  który zastępujemy). Starsza aplikacja bez tych pól: rodzaj pozycji rozpoznawany po identyfikatorze.
