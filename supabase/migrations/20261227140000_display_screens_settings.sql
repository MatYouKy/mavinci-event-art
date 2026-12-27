-- Ekrany TV (u566): ustawienia ekranu od administratora — przewijanie list na weekly (czas przejścia i postoju, sekundy).
ALTER TABLE public.display_screens ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb;
