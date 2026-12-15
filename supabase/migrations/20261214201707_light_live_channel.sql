-- Light Desk na żywo w wizualizatorze (Mavinci LIVE → CRM).
-- Mavinci LIVE (zalogowany pracownik) nadaje co 100 ms wygląd urządzeń oświetleniowych (kolor, jasność, kierunek głowy)
-- broadcastem na prywatny kanał Realtime `light-live:<id wizualizacji>`; edytor wizualizacji w CRM z włączonym
-- „Na żywo z Mavinci LIVE” rysuje te światła zamiast zapisanych (bez zapisu w scenie).
-- Dostęp do kanału = dostęp do wizualizacji: warunek czyta `public.visualizations` w imieniu użytkownika (RLS wizualizacji).
-- Nic nie jest zapisywane w bazie (broadcast bez utrwalania).

DROP POLICY IF EXISTS "light_live_receive" ON realtime.messages;
CREATE POLICY "light_live_receive" ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.topic() LIKE 'light-live:%'
    AND realtime.messages.extension = 'broadcast'
    AND EXISTS (
      SELECT 1 FROM public.visualizations v
      WHERE v.id::text = substr(realtime.topic(), 12)
    )
  );

DROP POLICY IF EXISTS "light_live_send" ON realtime.messages;
CREATE POLICY "light_live_send" ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    realtime.topic() LIKE 'light-live:%'
    AND realtime.messages.extension = 'broadcast'
    AND EXISTS (
      SELECT 1 FROM public.visualizations v
      WHERE v.id::text = substr(realtime.topic(), 12)
    )
  );
