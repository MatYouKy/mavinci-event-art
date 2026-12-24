-- System liniowy Meyer Sound LINA: procesor Galaxy wymagany raz na cały event (u553).
--
-- Wymaganie było liczone „na każdą sztukę” (1 × liczba LINA), więc 4 × LINA domagały się 4 procesorów, choć jeden
-- Galaxy obsługuje cały system — okno komponentów w evencie pokazywało brakujące procesory mimo Galaxy na liście.
-- Teraz „Stała liczba dla całego eventu”: 1 szt. Zmienia jedno powiązanie (karta LINA → Komponenty); inne bez zmian.
-- Ponowne uruchomienie niczego nie zmienia (warunek na dotychczasowy sposób liczenia).

begin;

update public.equipment_compatible_items
   set quantity_mode = 'fixed',
       quantity = 1,
       updated_at = now()
 where id = '5da13d06-c508-4b47-bc9e-cffbd4be9835'
   and equipment_id = '278b281c-9ddf-4dc3-80df-1e78c7eadc57'
   and compatible_equipment_id = 'fe7f24cd-8382-430d-9c03-757301782063'
   and quantity_mode = 'per_item';

commit;
