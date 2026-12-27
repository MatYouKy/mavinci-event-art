-- Ekrany TV (u564): telewizor w sali (Sony Bravia — aplikacja Android TV, Samsung — przeglądarka) pokazuje stronę
-- `/ekran`: wybraną tablicę na żywo, widok weekly albo wygaszacz. Ekran nie jest pracownikiem: paruje się kodem
-- (6 cyfr, 10 min) wpisanym w CRM przez administratora, potem zna swój sekret (w bazie skrót SHA-256). Wszystkie odczyty
-- ekranu idą przez serwer (`/bridge/screen`, klucz serwisowy) — tabela bez dostępu dla `anon`/`authenticated`.
-- Na żywo: kanał `screen-live:<live_key>` (prywatny; odbiór i wysyłka dla znających klucz sparowanego ekranu) — edytor
-- tablicy przekazuje tam zmiany elementów i kursory, CRM — przełączenia i odświeżenia weekly.

CREATE TABLE IF NOT EXISTS public.display_screens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT 'Ekran' CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  pair_code text UNIQUE CHECK (pair_code ~ '^[0-9]{6}$'),
  pair_token_hash text,
  pair_expires_at timestamptz,
  secret_hash text,
  -- Sekret do odebrania przez ekran zaraz po sparowaniu (czyszczony przy odbiorze).
  delivery_secret text,
  live_key text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  paired_at timestamptz,
  paired_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  mode text NOT NULL DEFAULT 'idle' CHECK (mode IN ('idle', 'whiteboard', 'weekly')),
  board_id uuid REFERENCES public.whiteboards(id) ON DELETE SET NULL,
  week date,
  updated_by uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  -- Sieć i urządzenie ekranu przy parowaniu (CRM pokazuje je administratorowi i blokuje parowanie z obcej sieci)
  -- oraz ostatni adres, z którego ekran się odezwał.
  pair_ip text,
  pair_agent text,
  last_ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS display_screens_board_idx ON public.display_screens (board_id) WHERE board_id IS NOT NULL;

ALTER TABLE public.display_screens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.display_screens FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.screen_live_topic_ok(p_topic text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_topic LIKE 'screen-live:%' AND EXISTS (
    SELECT 1 FROM public.display_screens s
    WHERE s.live_key = substr(p_topic, 13) AND s.paired_at IS NOT NULL AND s.revoked_at IS NULL
  );
$$;
REVOKE ALL ON FUNCTION public.screen_live_topic_ok(text) FROM public;
GRANT EXECUTE ON FUNCTION public.screen_live_topic_ok(text) TO anon, authenticated;

DROP POLICY IF EXISTS screen_live_receive ON realtime.messages;
CREATE POLICY screen_live_receive ON realtime.messages FOR SELECT TO anon, authenticated
  USING (realtime.topic() LIKE 'screen-live:%' AND extension = 'broadcast' AND public.screen_live_topic_ok(realtime.topic()));
DROP POLICY IF EXISTS screen_live_send ON realtime.messages;
CREATE POLICY screen_live_send ON realtime.messages FOR INSERT TO anon, authenticated
  WITH CHECK (realtime.topic() LIKE 'screen-live:%' AND extension = 'broadcast' AND public.screen_live_topic_ok(realtime.topic()));
