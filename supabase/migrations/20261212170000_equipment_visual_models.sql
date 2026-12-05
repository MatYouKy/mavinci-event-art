-- Katalog wizualizatora: model 3D sprzętu (u376, docs/wizualizator.md → „Model 3D sprzętu”).
--
-- 1. Magazyn plików `equipment-models` (prywatny, do 100 MB na plik): `<id sprzętu>/<znacznik>-model.glb`,
--    `<znacznik>-model.usdz` i `<znacznik>-podglad.png`. Pliki zapisuje serwer CRM po zamianie modelu od producenta
--    w wizualizatorze (cad-service) — sesją pracownika, więc zasady jak przy wpisie katalogu: odczyt — pracownicy CRM,
--    zapis i usuwanie — administrator albo „Magazyn — zarządzanie” (`equipment_visual_can_manage()`), bez portalu sprzedawców.
-- 2. equipment_visual_profiles: ścieżki plików modelu, nazwa pliku od producenta, raport zamiany (jednostka i oś pionowa pliku,
--    wymiary modelu i karty, różnica, ostrzeżenia) i data wgrania. Wszystkie pola modelu są puste albo wszystkie wypełnione.
-- Ponowne uruchomienie nic nie zmienia.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('equipment-models', 'equipment-models', false, 104857600,
        ARRAY['model/gltf-binary', 'model/vnd.usdz+zip', 'image/png'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Equipment models view" ON storage.objects;
CREATE POLICY "Equipment models view" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'equipment-models' AND public.current_crm_employee_id() IS NOT NULL
    AND NOT public.current_session_is_seller_portal()
    AND EXISTS (SELECT 1 FROM public.equipment_items i WHERE i.id::text = (storage.foldername(objects.name))[1]));

DROP POLICY IF EXISTS "Equipment models insert" ON storage.objects;
CREATE POLICY "Equipment models insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'equipment-models' AND public.equipment_visual_can_manage()
    AND EXISTS (SELECT 1 FROM public.equipment_visual_profiles p WHERE p.equipment_id::text = (storage.foldername(objects.name))[1]));

DROP POLICY IF EXISTS "Equipment models update" ON storage.objects;
CREATE POLICY "Equipment models update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'equipment-models' AND public.equipment_visual_can_manage())
  WITH CHECK (bucket_id = 'equipment-models' AND public.equipment_visual_can_manage());

DROP POLICY IF EXISTS "Equipment models delete" ON storage.objects;
CREATE POLICY "Equipment models delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'equipment-models' AND public.equipment_visual_can_manage());

ALTER TABLE public.equipment_visual_profiles
  ADD COLUMN IF NOT EXISTS model_glb_path text,
  ADD COLUMN IF NOT EXISTS model_usdz_path text,
  ADD COLUMN IF NOT EXISTS model_preview_path text,
  ADD COLUMN IF NOT EXISTS model_source_name text,
  ADD COLUMN IF NOT EXISTS model_report jsonb,
  ADD COLUMN IF NOT EXISTS model_updated_at timestamptz;

ALTER TABLE public.equipment_visual_profiles DROP CONSTRAINT IF EXISTS equipment_visual_profiles_model;
ALTER TABLE public.equipment_visual_profiles ADD CONSTRAINT equipment_visual_profiles_model CHECK (
  (model_glb_path IS NULL AND model_usdz_path IS NULL AND model_preview_path IS NULL AND model_source_name IS NULL
    AND model_report IS NULL AND model_updated_at IS NULL)
  OR (model_glb_path LIKE equipment_id::text || '/%.glb'
    AND model_usdz_path LIKE equipment_id::text || '/%.usdz'
    AND model_preview_path LIKE equipment_id::text || '/%.png'
    AND char_length(btrim(model_source_name)) BETWEEN 1 AND 255
    AND jsonb_typeof(model_report) = 'object'
    AND model_updated_at IS NOT NULL)
);

COMMENT ON COLUMN public.equipment_visual_profiles.model_glb_path IS
  'Model 3D sprzętu w magazynie equipment-models (GLB: metry, Y w górę, przód +Z, początek na środku podstawy).';
COMMENT ON COLUMN public.equipment_visual_profiles.model_usdz_path IS
  'Ten sam model w USDZ (Quick Look na Macu, AR Quick Look na iPhonie).';
COMMENT ON COLUMN public.equipment_visual_profiles.model_preview_path IS 'Podgląd modelu (PNG) na karcie sprzętu.';
COMMENT ON COLUMN public.equipment_visual_profiles.model_source_name IS 'Nazwa pliku od producenta.';
COMMENT ON COLUMN public.equipment_visual_profiles.model_report IS
  'Raport zamiany z wizualizatora: format, trójkąty, tekstury, jednostka i oś pionowa pliku, wymiary modelu i karty, różnica, ostrzeżenia.';
