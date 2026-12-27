-- Ekrany TV (u564), uzupełnienie: sieć i urządzenie ekranu przy parowaniu (CRM pokazuje je administratorowi i blokuje
-- parowanie z obcej sieci) oraz ostatni adres ekranu. Dla baz, w których 20261226240000_display_screens weszła bez tych kolumn.
ALTER TABLE public.display_screens ADD COLUMN IF NOT EXISTS pair_ip text;
ALTER TABLE public.display_screens ADD COLUMN IF NOT EXISTS pair_agent text;
ALTER TABLE public.display_screens ADD COLUMN IF NOT EXISTS last_ip text;
