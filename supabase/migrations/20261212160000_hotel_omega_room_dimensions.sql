-- Hotel Omega (Olsztyn): wymiary sal z matryc hotelu (u374; rzuty DXF i podglądy PNG — docs/wizualizator.md → „Sale Hotelu Omega”).
--
-- Dla sal obiektu (locations.rooms → technical): długość, szerokość, powierzchnia, a dla Concordii także wysokość (4 m, podana
-- przez użytkownika). Wartości już wpisane w CRM zostają (nowe pola tylko tam, gdzie ich nie ma). Inne sale i dane sal bez zmian.
--   Concordia   25,15 × 12,95 m, 325,69 m², wys. 4 m;
--   Nautica 1    8,20 × 13,20 m (skos 6,30 × 5,80 m przy narożniku), 89,97 m²;
--   Nautica 2    9,10 × 13,20 m, 120,12 m²;
--   Nautica 3    8,30 × 13,20 m, 109,56 m²;
--   Sportina 1  11,04 × 10,40 m, 114,82 m² (podział Sportina II | I bez wymiaru na matrycy — odczytany z rysunku);
--   Sportina 2  14,16 × 10,40 m, 147,26 m².
-- Ponowne uruchomienie nic nie zmienia.

DO $omega$
DECLARE
  dims constant jsonb := '{
    "bf02e038-f402-4309-b5c9-a8532568405d": {"length_m": 25.15, "width_m": 12.95, "height_m": 4, "area_m2": 325.69},
    "ef476d5e-a9f8-4910-9e0a-7ebee51400e8": {"length_m": 13.2, "width_m": 8.2, "area_m2": 89.97},
    "702c98d3-5c44-4daf-bf53-75900d7bdfdf": {"length_m": 13.2, "width_m": 9.1, "area_m2": 120.12},
    "fcc7fec9-2406-4852-9c30-ec2c83bde88d": {"length_m": 13.2, "width_m": 8.3, "area_m2": 109.56},
    "c27a0d22-6e01-47d8-9872-3b563d2a8db3": {"length_m": 11.04, "width_m": 10.4, "area_m2": 114.82},
    "f8be85db-76dc-4d53-b777-dbcdebb8ea54": {"length_m": 14.16, "width_m": 10.4, "area_m2": 147.26}
  }'::jsonb;
  changed integer;
BEGIN
  UPDATE public.locations l
  SET rooms = (
    SELECT jsonb_agg(
             CASE WHEN dims ? (e.room ->> 'id') AND jsonb_typeof(coalesce(e.room -> 'technical', '{}'::jsonb)) = 'object'
               THEN jsonb_set(e.room, '{technical}', (dims -> (e.room ->> 'id')) || coalesce(e.room -> 'technical', '{}'::jsonb))
               ELSE e.room
             END ORDER BY e.ord)
    FROM jsonb_array_elements(l.rooms) WITH ORDINALITY AS e(room, ord)
  )
  WHERE l.id = '3bc22d11-2607-4793-ad7e-8eb37f521753'
    AND jsonb_typeof(l.rooms) = 'array'
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(l.rooms) AS r(room)
      WHERE dims ? (r.room ->> 'id')
        AND jsonb_typeof(coalesce(r.room -> 'technical', '{}'::jsonb)) = 'object'
        AND NOT coalesce(r.room -> 'technical', '{}'::jsonb) ?& ARRAY(SELECT jsonb_object_keys(dims -> (r.room ->> 'id')))
    );
  GET DIAGNOSTICS changed = ROW_COUNT;
  RAISE NOTICE 'Hotel Omega: wymiary sal — zmienione lokalizacje: %.', changed;
END
$omega$;
