-- Tablica „Wydarzenie — od utworzenia do rozliczenia”: anulowanie jako proces (u574) i wizja lokalna (u575) są w systemie —
-- ich kroki przestają być fioletowe („brak w systemie”), lista braków pod torami bez tych dwóch punktów.
-- Zmienia tylko te elementy (wersja +1, położenie zostaje); gdy ktoś już zmienił ich treść ręcznie albo tablicy nie ma — nic.

DO $migration$
DECLARE
  patch jsonb := $patch${"items": [{"shape": "0058ev", "text": "0059ev", "value": "Wizja lokalna\n(opcjonalna, przycisk w\nSzczegółach): problemy,\nwymiary, prąd, wjazd,\ngodziny montażu, zdjęcia\n→ karta imprezy", "original": "Wizja lokalna (opcjonalna, przycisk w Szczegółach): problemy, wymiary, prąd, wjazd, godziny montażu, zdjęcia → karta imprezy", "h": 120, "shape_h": 160}, {"shape": "0177ev", "text": "0178ev", "value": "„Anuluj wydarzenie”:\nstatus anulowane, kroki\nzarchiwizowane, auta i\nzlecenia podwykonawców\nanulowane", "original": "„Anuluj wydarzenie”: status anulowane, kroki zarchiwizowane, auta i zlecenia podwykonawców anulowane", "h": 100, "shape_h": 140}, {"shape": "017bev", "text": "017cev", "value": "Koszty anulowania wg\numowy: bez kosztów /\nzaliczka zostaje / koszt\nnetto → faktura\n(administrator)", "original": "Koszty anulowania wg umowy: bez kosztów / zaliczka zostaje / koszt netto → faktura (administrator)", "h": 100, "shape_h": 140}, {"shape": "017eev", "text": "017fev", "value": "Ekipa zwolniona z etapów\ni zespołu,\npowiadomienia;\npodwykonawców informuje\nsprzedawca", "original": "Ekipa zwolniona z etapów i zespołu, powiadomienia; podwykonawców informuje sprzedawca", "h": 100, "shape_h": 140}], "panel": "1. Zgłoszenia problemów na miejscu (sprzęt, obiekt, ekipa, klient) z eskalacją do prowadzącego i administratora — dziś tylko usterka auta.\n2. Zmiana po akceptacji: aneks z ponowną akceptacją klienta i jedno powiadomienie o zmianie dla zespołu, podwykonawców i magazynu.\n3. Protokół odbioru technicznego z klientem w aplikacji (podpis na telefonie) zamiast podpisu na papierowej karcie.\n4. Noclegi i wyżywienie ekipy przy wydarzeniach wyjazdowych i wielodniowych (rezerwacja, koszt do podsumowania).\n5. Zgody i formalności: ZAiKS / STOART, OC wydarzenia — jako kroki z terminem (wymagania wobec obiektu już są).\n6. Plan ryzyka: sprzęt zapasowy dla kluczowych pozycji, plener a pogoda, plan B.\n7. Po wydarzeniu: ankieta zadowolenia klienta i prośba o opinię Google; zdjęcia do portfolio i social mediów; wnioski zespołu; ocena podwykonawców i ekipy.\n\nZrobione 27.12.2026: anulowanie jako proces (powód, koszty wg umowy, zwolnienie ekipy, aut i podwykonawców, przywracanie) oraz wizja lokalna.", "panel_h": 202.5}$patch$::jsonb;
  board record;
  els jsonb;
  item jsonb;
  shape jsonb;
  now_ms bigint := (extract(epoch FROM now()) * 1000)::bigint;
  cy numeric;
BEGIN
  SELECT id, elements INTO board FROM public.whiteboards
   WHERE title = 'Wydarzenie — od utworzenia do rozliczenia' AND archived_at IS NULL
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(elements) e
                 WHERE e->>'id' = '0059ev' AND e->>'text' LIKE 'BRAK W SYSTEMIE: wizja%' AND COALESCE(e->>'isDeleted', 'false') = 'false')
   ORDER BY created_at LIMIT 1;
  IF board.id IS NULL THEN RETURN; END IF;
  els := board.elements;
  FOR item IN SELECT value FROM jsonb_array_elements(patch->'items') LOOP
    SELECT e INTO shape FROM jsonb_array_elements(els) e WHERE e->>'id' = item->>'shape';
    CONTINUE WHEN shape IS NULL;
    -- Kształt: zwykły (nie fioletowy, ciągła linia), wysokość pod nowy tekst, środek bez zmian.
    cy := (shape->>'y')::numeric + (shape->>'height')::numeric / 2;
    els := (SELECT jsonb_agg(CASE
        WHEN e->>'id' = item->>'shape' THEN e || jsonb_build_object('strokeColor', '#1e1e1e', 'strokeStyle', 'solid',
          'height', (item->>'shape_h')::numeric, 'y', cy - (item->>'shape_h')::numeric / 2,
          'version', COALESCE((e->>'version')::int, 0) + 1, 'versionNonce', floor(random() * 2147483647)::bigint, 'updated', now_ms)
        WHEN e->>'id' = item->>'text' THEN e || jsonb_build_object('text', item->>'value', 'originalText', item->>'original',
          'strokeColor', '#1e1e1e', 'height', (item->>'h')::numeric, 'y', cy - (item->>'h')::numeric / 2,
          'version', COALESCE((e->>'version')::int, 0) + 1, 'versionNonce', floor(random() * 2147483647)::bigint, 'updated', now_ms)
        ELSE e END ORDER BY ord)
      FROM jsonb_array_elements(els) WITH ORDINALITY x(e, ord));
  END LOOP;
  els := (SELECT jsonb_agg(CASE WHEN e->>'id' = '019dev' THEN e || jsonb_build_object('text', patch->>'panel', 'originalText', patch->>'panel',
      'height', (patch->>'panel_h')::numeric, 'version', COALESCE((e->>'version')::int, 0) + 1,
      'versionNonce', floor(random() * 2147483647)::bigint, 'updated', now_ms) ELSE e END ORDER BY ord)
    FROM jsonb_array_elements(els) WITH ORDINALITY x(e, ord));
  UPDATE public.whiteboards SET elements = els, revision = revision + 1, updated_at = now() WHERE id = board.id;
END
$migration$;
