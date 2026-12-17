-- Linki dostępowe do ustawienia hasła (zaproszenie sprzedawcy i ponowne wysłanie dostępu).
--
-- Dlaczego: link z Supabase (token_hash) wygasa po czasie „Email OTP expiration” (u nas 1 godzina) i jest jednorazowy.
-- Sprzedawcy w hotelach otwierają pocztę po kilku godzinach albo dniach — dostawali „Link jest nieprawidłowy, został już
-- wykorzystany albo wygasł”. Teraz e-mail niesie nasz własny token (ważny 14 dni). Token Supabase powstaje dopiero wtedy,
-- gdy człowiek zapisze hasło na stronie /seller/set-password, więc ani czas, ani skaner poczty (który otwiera linki
-- z wiadomości) go nie zużyje.
--
-- W bazie jest tylko skrót SHA-256 tokenu. Tabela jest dostępna wyłącznie dla roli serwisowej (trasy /bridge).

CREATE TABLE IF NOT EXISTS public.password_access_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  portal text NOT NULL DEFAULT 'seller' CHECK (portal IN ('seller', 'crm')),
  link_type text NOT NULL DEFAULT 'invite' CHECK (link_type IN ('invite', 'recovery')),
  expires_at timestamptz NOT NULL,
  redeem_count integer NOT NULL DEFAULT 0,
  last_redeemed_at timestamptz,
  used_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_access_links_user_idx
  ON public.password_access_links (auth_user_id) WHERE used_at IS NULL;

ALTER TABLE public.password_access_links ENABLE ROW LEVEL SECURITY;
-- Brak polityk: klienci (anon, authenticated) nie widzą tabeli. Odczyt i zapis tylko przez service_role.
REVOKE ALL ON public.password_access_links FROM anon, authenticated;

COMMENT ON TABLE public.password_access_links IS
  'Własne linki do ustawienia hasła (14 dni). Token Supabase powstaje dopiero przy zapisie hasła — /bridge/auth/access-link.';
