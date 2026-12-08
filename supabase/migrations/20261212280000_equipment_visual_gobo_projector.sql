-- Projektor gobo w wizualizacji (u424, docs/wizualizator.md → „Projektor gobo (u424)”).
--
-- equipment_visual_profiles.fixture_type — nowa bryła `gobo`: stały projektor z tarczą gobo (wzór albo logo) na pałąku, np. ADJ
-- Ikon. W wizualizacji: korpus z wymiarów karty, tuba obiektywu z soczewką, pałąk jak PAR; pochylenie −90…90° (0° — obiektywem
-- poziomo w przód); gobo — gotowy wzór albo własny obraz (jak w głowach spot / beam, u423). Bez wpisów dla sprzętu — model
-- projektora i wymiary ustawia się na karcie („Wizualizacja” → „Urządzenie oświetleniowe” → „Projektor gobo”).
-- Ponowne uruchomienie nic nie zmienia.

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_fixture_type_check;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_fixture_type_check
  CHECK (fixture_type IS NULL OR fixture_type = ANY (ARRAY['moving_head'::text, 'par'::text, 'retro'::text, 'bar'::text, 'gobo'::text]));
