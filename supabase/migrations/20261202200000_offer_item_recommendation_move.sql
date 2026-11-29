-- „Przenieś do proponowanych” (CRM i Mac, `src/lib/native/offerRecommendations.ts`): pozycja z głównej listy oferty
-- trafia do propozycji dodatkowych („Zobacz, co warto dobrać…”) w jednej transakcji — usunięcie pozycji i dopisanie
-- propozycji na końcu listy. Propozycję (cena po rabacie, konfiguracja, zdjęcie, układ w PDF) przygotowuje serwer CRM.
-- SECURITY INVOKER: uprawnienia do oferty, ochronę zaakceptowanej oferty, brak powtórzeń produktu, przeliczenie sum
-- i unieważnienie PDF pilnują istniejące RLS i wyzwalacze. Lista propozycji musi być taka, jak przy otwarciu oferty
-- (inaczej komunikat o zmianie w innym oknie). Kierunek odwrotny („Przenieś do głównej listy”) używa istniejącej
-- funkcji `add_offer_item_without_duplicate` z `p_move_recommendation = true`.

CREATE OR REPLACE FUNCTION public.move_offer_item_to_recommendations(
  p_item_id uuid,
  p_expected_recommendations jsonb,
  p_recommendation jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  target_offer uuid;
  target_product uuid;
  current_recommendations jsonb;
  saved jsonb;
BEGIN
  IF jsonb_typeof(p_expected_recommendations) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_recommendation) IS DISTINCT FROM 'object'
     OR coalesce(p_recommendation->>'id', '') = '' THEN
    RAISE EXCEPTION 'Nieprawidłowe dane propozycji.';
  END IF;

  SELECT offer_id INTO target_offer FROM public.offer_items WHERE id = p_item_id;
  IF target_offer IS NULL THEN
    RAISE EXCEPTION 'Nie znaleziono pozycji oferty. Odśwież ofertę.';
  END IF;

  -- Najpierw oferta (ta sama kolejność blokad co przy dodawaniu pozycji i zapisie propozycji), potem pozycja.
  SELECT recommended_items INTO current_recommendations FROM public.offers WHERE id = target_offer FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nie znaleziono oferty lub nie masz prawa jej zmieniać.';
  END IF;

  SELECT product_id INTO target_product FROM public.offer_items
  WHERE id = p_item_id AND offer_id = target_offer FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pozycja została już zmieniona lub usunięta. Odśwież ofertę.';
  END IF;
  IF target_product IS NULL THEN
    RAISE EXCEPTION 'Do propozycji można przenieść tylko pozycję z produktem z katalogu.';
  END IF;
  IF p_recommendation->>'product_id' IS DISTINCT FROM target_product::text THEN
    RAISE EXCEPTION 'Propozycja nie pasuje do pozycji oferty. Odśwież ofertę.';
  END IF;

  IF current_recommendations IS DISTINCT FROM p_expected_recommendations THEN
    RAISE EXCEPTION 'Propozycje zostały zmienione w innym oknie. Odśwież ofertę i spróbuj ponownie.';
  END IF;

  DELETE FROM public.offer_items WHERE id = p_item_id AND offer_id = target_offer;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Brak uprawnień do przeniesienia pozycji.';
  END IF;

  UPDATE public.offers
  SET recommended_items = coalesce(current_recommendations, '[]'::jsonb) || jsonb_build_array(p_recommendation)
  WHERE id = target_offer
  RETURNING jsonb_build_object('id', id, 'recommended_items', recommended_items) INTO saved;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Brak uprawnień do zapisania propozycji.';
  END IF;

  RETURN saved;
END;
$function$;

REVOKE ALL ON FUNCTION public.move_offer_item_to_recommendations(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_offer_item_to_recommendations(uuid, jsonb, jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.move_offer_item_to_recommendations(uuid, jsonb, jsonb) IS
  '„Przenieś do proponowanych”: usuwa pozycję z głównej listy oferty i dopisuje gotową propozycję na końcu recommended_items w jednej transakcji (kontrola listy propozycji z chwili otwarcia).';
