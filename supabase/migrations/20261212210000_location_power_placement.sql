BEGIN;

-- Źródła prądu na planie sali (u384, docs/wizualizator.md → „Źródła prądu (u384)”). Dane zasilania zostają tam, gdzie były:
-- locations.rooms[].technical / technical_details („Prąd i przyłącza”). Dodatkowo, bez zmiany istniejących danych:
-- 1. power_230v_points — gniazda 230 V jako lista (jak przyłącza 400 V): id, liczba gniazd, miejsce (opis), obwód / faza, uwagi;
--    do 40 punktów; przy braku zasilania albo braku gniazd 230 V lista musi być pusta.
-- 2. placement w punktach 230 V i 400 V — położenie na planie z edytora wizualizacji: `room` — w układzie sali z wymiarów
--    (środek sali, X wzdłuż długości), `plans` — w układzie rzutu obiektu (klucz: id rzutu, do 20 rzutów); x, y w metrach
--    (|x|, |y| ≤ 100000), rotation w stopniach (−360…360). Opis miejsca (`position`) zostaje obowiązkowy.
CREATE OR REPLACE FUNCTION public.validate_location_power_placement(placement jsonb, label text)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  spot jsonb;
  plan_key text;
  field text;
BEGIN
  IF placement IS NULL OR placement = 'null'::jsonb THEN RETURN; END IF;
  IF jsonb_typeof(placement) IS DISTINCT FROM 'object'
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(placement) k WHERE k NOT IN ('room', 'plans')) THEN
    RAISE EXCEPTION '%: nieprawidłowe położenie na planie', label;
  END IF;
  IF placement ? 'plans' THEN
    IF jsonb_typeof(placement->'plans') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION '%: nieprawidłowe położenie na rzutach', label;
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(placement->'plans')) > 20 THEN
      RAISE EXCEPTION '%: położenie najwyżej na 20 rzutach', label;
    END IF;
    FOR plan_key IN SELECT jsonb_object_keys(placement->'plans') LOOP
      IF plan_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION '%: nieprawidłowy rzut w położeniu', label;
      END IF;
    END LOOP;
  END IF;
  FOR spot IN
    SELECT placement->'room' WHERE placement ? 'room'
    UNION ALL
    SELECT value FROM jsonb_each(CASE WHEN placement ? 'plans' THEN placement->'plans' ELSE '{}'::jsonb END)
  LOOP
    IF jsonb_typeof(spot) IS DISTINCT FROM 'object'
      OR EXISTS (SELECT 1 FROM jsonb_object_keys(spot) k WHERE k NOT IN ('x', 'y', 'rotation')) THEN
      RAISE EXCEPTION '%: nieprawidłowe położenie na planie', label;
    END IF;
    FOREACH field IN ARRAY ARRAY['x', 'y', 'rotation'] LOOP
      IF jsonb_typeof(spot->field) IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION '%: położenie na planie wymaga liczb x, y i kierunku', label;
      END IF;
    END LOOP;
    IF abs((spot->>'x')::numeric) > 100000 OR abs((spot->>'y')::numeric) > 100000 OR abs((spot->>'rotation')::numeric) > 360 THEN
      RAISE EXCEPTION '%: położenie na planie poza zakresem', label;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_location_power_connection_details(details jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  point jsonb;
  amount numeric;
  field text;
BEGIN
  IF jsonb_typeof(details) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Informacje techniczne muszą być obiektem';
  END IF;
  IF details ? 'power_230v_notes' THEN
    IF jsonb_typeof(details->'power_230v_notes') IS DISTINCT FROM 'string'
      OR length(details->>'power_230v_notes') > 4000 THEN
      RAISE EXCEPTION 'Opis gniazd 230 V może mieć do 4000 znaków';
    END IF;
  END IF;

  -- Gniazda 230 V jako lista (u384).
  IF details ? 'power_230v_points' THEN
    IF jsonb_typeof(details->'power_230v_points') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Gniazda 230 V muszą być listą';
    END IF;
    IF jsonb_array_length(details->'power_230v_points') > 40 THEN
      RAISE EXCEPTION 'Możesz opisać maksymalnie 40 punktów gniazd 230 V';
    END IF;
    IF jsonb_array_length(details->'power_230v_points') > 0
      AND (details->>'power_supply' = 'unavailable' OR details->'power_230v' = 'false'::jsonb) THEN
      RAISE EXCEPTION 'Przy braku gniazd 230 V usuń ich listę albo popraw oznaczenie dostępności';
    END IF;
    FOR point IN SELECT value FROM jsonb_array_elements(details->'power_230v_points') LOOP
      IF jsonb_typeof(point) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Nieprawidłowe dane gniazda 230 V';
      END IF;
      IF jsonb_typeof(point->'id') IS DISTINCT FROM 'string'
        OR coalesce(point->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Nieprawidłowy identyfikator gniazda 230 V';
      END IF;
      IF jsonb_typeof(point->'position') IS DISTINCT FROM 'string'
        OR coalesce(length(btrim(point->>'position')),0) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'Podaj miejsce gniazd 230 V (do 1000 znaków)';
      END IF;
      IF point ? 'circuit' THEN
        IF jsonb_typeof(point->'circuit') IS DISTINCT FROM 'string' OR length(point->>'circuit') > 200 THEN
          RAISE EXCEPTION 'Opis obwodu / fazy może mieć do 200 znaków';
        END IF;
      END IF;
      IF point ? 'notes' THEN
        IF jsonb_typeof(point->'notes') IS DISTINCT FROM 'string' OR length(point->>'notes') > 2000 THEN
          RAISE EXCEPTION 'Uwagi do gniazd mogą mieć do 2000 znaków';
        END IF;
      END IF;
      IF point ? 'quantity' THEN
        IF jsonb_typeof(point->'quantity') IS DISTINCT FROM 'number' THEN
          RAISE EXCEPTION 'Liczba gniazd musi być liczbą';
        END IF;
        amount := (point->>'quantity')::numeric;
        IF amount < 1 OR amount > 1000 OR amount <> trunc(amount) THEN
          RAISE EXCEPTION 'Liczba gniazd musi być liczbą całkowitą od 1 do 1000';
        END IF;
      END IF;
      IF point ? 'placement' THEN
        PERFORM public.validate_location_power_placement(point->'placement', 'Gniazda 230 V');
      END IF;
    END LOOP;
    IF (SELECT count(*) <> count(DISTINCT item->>'id')
      FROM jsonb_array_elements(details->'power_230v_points') item) THEN
      RAISE EXCEPTION 'Gniazda 230 V nie mogą mieć powtórzonych identyfikatorów';
    END IF;
  END IF;

  IF NOT (details ? 'power_400v_points') THEN RETURN; END IF;
  IF jsonb_typeof(details->'power_400v_points') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Przyłącza 400 V muszą być listą';
  END IF;
  IF jsonb_array_length(details->'power_400v_points') > 20 THEN
    RAISE EXCEPTION 'Możesz opisać maksymalnie 20 punktów lub grup przyłączy 400 V';
  END IF;
  IF jsonb_array_length(details->'power_400v_points') > 0
    AND (details->>'power_supply' = 'unavailable' OR details->'power_400v' = 'false'::jsonb) THEN
    RAISE EXCEPTION 'Przy braku przyłączy 400 V usuń ich listę albo popraw oznaczenie dostępności';
  END IF;
  FOR point IN SELECT value FROM jsonb_array_elements(details->'power_400v_points') LOOP
    IF jsonb_typeof(point) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Nieprawidłowe dane przyłącza 400 V';
    END IF;
    IF jsonb_typeof(point->'id') IS DISTINCT FROM 'string'
      OR coalesce(point->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Nieprawidłowy identyfikator przyłącza 400 V';
    END IF;
    IF jsonb_typeof(point->'position') IS DISTINCT FROM 'string'
      OR coalesce(length(btrim(point->>'position')),0) NOT BETWEEN 1 AND 1000 THEN
      RAISE EXCEPTION 'Podaj miejsce przyłącza 400 V (do 1000 znaków)';
    END IF;
    IF point ? 'connector' THEN
      IF jsonb_typeof(point->'connector') IS DISTINCT FROM 'string' OR length(point->>'connector') > 200 THEN
        RAISE EXCEPTION 'Opis złącza może mieć do 200 znaków';
      END IF;
    END IF;
    IF point ? 'notes' THEN
      IF jsonb_typeof(point->'notes') IS DISTINCT FROM 'string' OR length(point->>'notes') > 2000 THEN
        RAISE EXCEPTION 'Uwagi do przyłącza mogą mieć do 2000 znaków';
      END IF;
    END IF;
    IF point ? 'rating_a' THEN
      IF point->'rating_a' NOT IN ('16'::jsonb,'32'::jsonb,'63'::jsonb,'"other"'::jsonb) THEN
        RAISE EXCEPTION 'Wybierz 16, 32, 63 A albo inne złącze';
      END IF;
      IF point->>'rating_a' = 'other' AND coalesce(length(btrim(point->>'connector')),0) = 0 THEN
        RAISE EXCEPTION 'Dla innego złącza podaj amperaż i rodzaj w opisie';
      END IF;
    END IF;
    FOREACH field IN ARRAY ARRAY['quantity','distance_to_stage_m'] LOOP
      IF point ? field THEN
        IF jsonb_typeof(point->field) IS DISTINCT FROM 'number' THEN
          RAISE EXCEPTION 'Liczba gniazd i odległość muszą być liczbami';
        END IF;
        amount := (point->>field)::numeric;
        IF field = 'quantity' AND (amount < 1 OR amount > 1000 OR amount <> trunc(amount)) THEN
          RAISE EXCEPTION 'Liczba gniazd musi być liczbą całkowitą od 1 do 1000';
        END IF;
        IF field = 'distance_to_stage_m' AND (amount < 0 OR amount > 10000) THEN
          RAISE EXCEPTION 'Odległość od sceny musi mieścić się w zakresie od 0 do 10000 metrów';
        END IF;
      END IF;
    END LOOP;
    IF point ? 'placement' THEN
      PERFORM public.validate_location_power_placement(point->'placement', 'Przyłącze 400 V');
    END IF;
  END LOOP;
  IF (SELECT count(*) <> count(DISTINCT item->>'id')
    FROM jsonb_array_elements(details->'power_400v_points') item) THEN
    RAISE EXCEPTION 'Przyłącza 400 V nie mogą mieć powtórzonych identyfikatorów';
  END IF;
END;
$$;

COMMIT;
