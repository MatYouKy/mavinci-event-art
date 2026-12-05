-- Audyt sprzętu magazynu (u367): uzupełnienie i korekta kart sprzętu na podstawie oficjalnej dokumentacji producentów
-- (stan bazy z 2026-12-05). Raport z linkami do źródeł: dokument „Audyt sprzętu — magazyn Mavinci” oraz claude/audyt-sprzetu.md.
-- Zakres: wymiary (dimensions_cm), waga (weight_kg), instrukcja / karta producenta (user_manual_url), zasilanie (power_specs),
-- poprawki marki i modelu. Bez zmian w aplikacjach (web, Mac, telefon) — tylko dane.
-- Zasady:
-- 1. Każda zmiana wchodzi tylko wtedy, gdy pole ma nadal wartość widzianą podczas audytu (puste albo konkretna stara wartość).
--    Jeśli ktoś z zespołu zmienił je w międzyczasie, wiersz jest pomijany (komunikat NOTICE) — nic nie zostaje nadpisane.
-- 2. Zasilanie: dopisywane są tylko puste klucze; istniejące wartości zostają. Domyślne 230 V jest zastępowane wyłącznie
--    w urządzeniach zasilanych akumulatorem, z USB albo z zasilacza DC (12 V, 15 V, 5 V).
-- 3. Każda zmiana ma wpis w historii karty (equipment_edit_history, autor „System”, change_type 'update').
-- 4. Ponowne uruchomienie niczego nie zmienia (strażniki z punktu 1).
-- Wymiary jak w CRM: length = głębokość, width = szerokość, height = wysokość (cm).

DO $audit$
DECLARE
  r record;
  e public.equipment_items;
  v_ok boolean;
  v_old text;
  v_new text;
  v_add jsonb;
  v_changed integer := 0;
  v_skipped integer := 0;
BEGIN
  FOR r IN
    SELECT *
    FROM (VALUES
        (1, 'b3ad5957-b855-4cd8-b4d1-66221e10bcbb'::uuid, 'dimensions_cm', '{"length": 30, "width": 32, "height": 51.9}'::jsonb, 'equals', '{"width": 32, "height": 30, "length": 51.9}'::jsonb),  -- QSC K10.2,
        (2, 'f21f36eb-f485-4c18-a113-dc786d3732d6'::uuid, 'dimensions_cm', '{"length": 35, "width": 35.6, "height": 60.2}'::jsonb, 'equals', '{"width": 35.6, "height": 350, "length": 60.2}'::jsonb),  -- QSC K12.2,
        (3, '6be5c33b-6f0c-4c3e-98d7-fdbbde714565'::uuid, 'dimensions_cm', '{"length": 36.3, "width": 37, "height": 64.2}'::jsonb, 'equals', '{"width": 37, "height": 36.3, "length": 64.2}'::jsonb),  -- RCF ART 932-A,
        (4, '6f2a7496-5bb9-486e-bd32-93f395dfb217'::uuid, 'dimensions_cm', '{"length": 49, "width": 32.2, "height": 55}'::jsonb, 'null', NULL),  -- JBL EON ONE MK2,
        (5, '6f2a7496-5bb9-486e-bd32-93f395dfb217'::uuid, 'weight_kg', '19.3'::jsonb, 'null', NULL),  -- JBL EON ONE MK2,
        (6, '6f2a7496-5bb9-486e-bd32-93f395dfb217'::uuid, 'user_manual_url', '"https://jblpro.com/en/products/eon-one-mk2"'::jsonb, 'null', NULL),  -- JBL EON ONE MK2,
        (7, '6f2a7496-5bb9-486e-bd32-93f395dfb217'::uuid, 'power_specs', '{"power_watts": 300, "power_notes": "Wejście AC 220–240 V (wg karty: 300 W). Akumulator Li-Ion 36 V / 97,2 Wh."}'::jsonb, 'merge', NULL),  -- JBL EON ONE MK2,
        (8, 'fe7f24cd-8382-430d-9c03-757301782063'::uuid, 'model', '"GALILEO GALAXY 816"'::jsonb, 'equals', '"GALILEO GALAXY"'::jsonb),  -- Meyer Sound Galileo GALAXY,
        (9, 'fe7f24cd-8382-430d-9c03-757301782063'::uuid, 'power_specs', '{"current_amps": 0.306, "input_connector_type_id": "8b05df8a-547d-4189-ac09-48c68c0c860a", "power_notes": "Prąd przy 230 V AC: spoczynkowy 0,229 A, maks. długotrwały 0,306 A (karta Meyer Sound). Wejście powerCON 20."}'::jsonb, 'merge', NULL),  -- Meyer Sound Galileo GALAXY,
        (10, '278b281c-9ddf-4dc3-80df-1e78c7eadc57'::uuid, 'user_manual_url', '"https://docs.meyersound.com/products/en/operating-instructions---lina.html"'::jsonb, 'equals', '"https://docs.meyersound.com/products/en/lina.html"'::jsonb),  -- Meyer Sound LINA,
        (11, '278b281c-9ddf-4dc3-80df-1e78c7eadc57'::uuid, 'power_specs', '{"input_connector_type_id": "8b05df8a-547d-4189-ac09-48c68c0c860a", "output_connector_type_id": "80473baf-1de7-40ce-a3e1-da53eec0dcb4", "power_notes": "100–240 V AC 50–60 Hz; prąd maks. długotrwały 1,16 A przy 230 V. Wejście i przelot powerCON 20."}'::jsonb, 'merge', NULL),  -- Meyer Sound LINA,
        (12, 'c2921913-6e8d-4a52-959c-775884ff87b3'::uuid, 'dimensions_cm', '{"length": 15.2, "width": 19.7, "height": 4.2}'::jsonb, 'null', NULL),  -- Shure SLXD4D+,
        (13, 'c2921913-6e8d-4a52-959c-775884ff87b3'::uuid, 'weight_kg', '0.93'::jsonb, 'null', NULL),  -- Shure SLXD4D+,
        (14, 'c2921913-6e8d-4a52-959c-775884ff87b3'::uuid, 'user_manual_url', '"https://www.shure.com/en-US/products/wireless-systems/slxd-plus/slxd4dplus"'::jsonb, 'null', NULL),  -- Shure SLXD4D+,
        (15, 'c2921913-6e8d-4a52-959c-775884ff87b3'::uuid, 'power_specs', '{"voltage_volts": 15, "current_amps": 0.36, "power_notes": "Zewnętrzny zasilacz 15 V DC, 360 mA (dodatni na środku)."}'::jsonb, 'merge', NULL),  -- Shure SLXD4D+,
        (16, 'ee23f28b-4d69-4631-bdfd-44dec9196065'::uuid, 'user_manual_url', '"https://shure.com/en-US/products/wireless-systems/slxd-plus"'::jsonb, 'null', NULL),  -- Shure SLXD2+/58,
        (17, '2fff86c2-99c1-47ce-9686-d160d969964a'::uuid, 'user_manual_url', '"https://shure.com/en-US/products/wireless-systems/slxd-plus"'::jsonb, 'null', NULL),  -- Shure SLXD1+,
        (18, 'e3e27cb9-4531-4c5b-aacd-0de155d40cfd'::uuid, 'user_manual_url', '"https://docs.meyersound.com/products/docs/mg_mina_lina_750-lfc_ag_a.pdf"'::jsonb, 'null', NULL),  -- Meyer Sound MG-MINA/LINA,
        (19, '0d3645a5-9295-4952-bcfd-55d444a97f51'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/xsw-d/xsw-d_instruction_manual_03_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser XSW-D TX 35,
        (20, '54168a03-e4e2-48ff-8c4a-d7beb34dfdb3'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/xsw-d/xsw-d_instruction_manual_03_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser XSW-D XLR Female TX,
        (21, '74ea3065-9177-441e-ba2a-4f45c6df4b01'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/xsw-d/xsw-d_instruction_manual_03_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser XSW-D RX 6,3,
        (22, 'a6af368c-830b-40ed-9265-8e4f4e037568'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/xsw-d/xsw-d_instruction_manual_03_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser XSW-D RX 35,
        (23, '0fb62042-c5c6-4c2f-9c9c-d23d9b749723'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/xsw-d/xsw-d_instruction_manual_03_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser XSW Digital (odbiornik/nadajnik),
        (24, '2aa2ec84-f823-4b76-a6d9-95edf75dd353'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/ew-d/ew-d_instruction_manual_06_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser EW-D ASA,
        (25, '7fcae6fa-c590-4aec-92df-ff8464a09046'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/ew-g4/ew-g4_bedienungsanleitung_05_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser SK 100 G4,
        (26, 'e1f50bed-f1ca-43d9-93ca-1eb559f94463'::uuid, 'user_manual_url', '"https://docs.cloud.sennheiser.com/en-us/ew-g4/ew-g4_bedienungsanleitung_05_2026_en.pdf"'::jsonb, 'null', NULL),  -- Sennheiser GW G4 (EM 100 G4?),
        (27, '0a293399-7c62-4bfc-ba8f-7ef65cb89042'::uuid, 'dimensions_cm', '{"length": 24.2, "width": 34.6, "height": 8.9}'::jsonb, 'equals', '{"width": 34.6, "height": 88, "length": 24.2}'::jsonb),  -- Allen & Heath CQ-18T,
        (28, '0a293399-7c62-4bfc-ba8f-7ef65cb89042'::uuid, 'power_specs', '{"voltage_volts": 12, "power_notes": "Zewnętrzny zasilacz 12 V DC (100–240 V AC) w zestawie."}'::jsonb, 'merge', NULL),  -- Allen & Heath CQ-18T,
        (29, '06087683-498c-4b16-9c67-414f17ca39e1'::uuid, 'model', '"DJM-900NXS"'::jsonb, 'equals', '"DJM-900 nexus"'::jsonb),  -- Pioneer DJM-900NXS,
        (30, '06087683-498c-4b16-9c67-414f17ca39e1'::uuid, 'user_manual_url', '"https://docs.pioneerdj.com/manuals/DJM_900NXS_DRB1542C_manual/"'::jsonb, 'null', NULL),  -- Pioneer DJM-900NXS,
        (31, '06087683-498c-4b16-9c67-414f17ca39e1'::uuid, 'power_specs', '{"power_watts": 41, "power_notes": "Pobór mocy 41 W, w czuwaniu 0,4 W (instrukcja Pioneer DJ)."}'::jsonb, 'merge', NULL),  -- Pioneer DJM-900NXS,
        (32, 'a9faff8c-6456-4753-9813-f5289896cb08'::uuid, 'dimensions_cm', '{"length": 40.03, "width": 71.6, "height": 7.34}'::jsonb, 'equals', '{"width": 68.6, "height": 7, "length": 34.5}'::jsonb),  -- Pioneer DJ DDJ-FLX10,
        (33, 'a9faff8c-6456-4753-9813-f5289896cb08'::uuid, 'user_manual_url', '"https://www.pioneerdj.com/en/product/controller/ddj-flx10/black/specs/"'::jsonb, 'null', NULL),  -- Pioneer DJ DDJ-FLX10,
        (34, 'a9faff8c-6456-4753-9813-f5289896cb08'::uuid, 'power_specs', '{"voltage_volts": 12, "power_notes": "Zasilacz sieciowy w zestawie, wyjście DC 12 V."}'::jsonb, 'merge', NULL),  -- Pioneer DJ DDJ-FLX10,
        (35, 'cad5ba59-52c7-4bea-b9aa-632f3c329e50'::uuid, 'model', '"DDJ-RX"'::jsonb, 'equals', '"DJ DDJ-RX"'::jsonb),  -- Pioneer DJ DDJ-RX,
        (36, 'cad5ba59-52c7-4bea-b9aa-632f3c329e50'::uuid, 'dimensions_cm', '{"length": 35.34, "width": 66.4, "height": 7.04}'::jsonb, 'equals', '{"width": 66.4, "height": 7.4, "length": 35.34}'::jsonb),  -- Pioneer DJ DDJ-RX,
        (37, 'cad5ba59-52c7-4bea-b9aa-632f3c329e50'::uuid, 'user_manual_url', '"https://www.pioneerdj.com/en-gb/product/controller/archive/ddj-rx/black/specifications/"'::jsonb, 'null', NULL),  -- Pioneer DJ DDJ-RX,
        (38, 'cad5ba59-52c7-4bea-b9aa-632f3c329e50'::uuid, 'power_specs', '{"power_notes": "Zasilacz sieciowy w zestawie (wg Pioneer DJ)."}'::jsonb, 'merge', NULL),  -- Pioneer DJ DDJ-RX,
        (39, '1ff597e3-bc6c-455d-9bb2-9f16aadc6233'::uuid, 'user_manual_url', '"https://www.pioneerdj.com/en/news/2019/ddj-xp2-dj-controller-for-rekordbox-dj-and-serato-dj-pro"'::jsonb, 'null', NULL),  -- Pioneer DJ DDJ-XP2,
        (40, '24fce6ee-8d79-4d91-b53f-68ba279fe0ae'::uuid, 'dimensions_cm', '{"length": 10.3, "width": 18.8, "height": 4}'::jsonb, 'equals', '{"width": 11, "height": 2.1, "length": 6.4}'::jsonb),  -- Shure BLX24/SM58,
        (41, '24fce6ee-8d79-4d91-b53f-68ba279fe0ae'::uuid, 'weight_kg', '0.46'::jsonb, 'null', NULL),  -- Shure BLX24/SM58,
        (42, '24fce6ee-8d79-4d91-b53f-68ba279fe0ae'::uuid, 'power_specs', '{"power_notes": "Odbiornik BLX4: zasilacz zewnętrzny 12–15 V DC, 160 mA. Nadajnik BLX2: 2 baterie AA (do 14 h)."}'::jsonb, 'merge', NULL),  -- Shure BLX24/SM58,
        (43, '932cae76-c83c-4a54-9e54-3164a42fb009'::uuid, 'user_manual_url', '"https://fast-images.static-thomann.de/pics/atg/atgdata/document/manual/c_412974_v2_r1_en_online.pdf"'::jsonb, 'like', '"%static-thomann.de%c_412974%"'::jsonb),  -- Stairville RevueLED 150 Profile,
        (44, 'a904c8db-8ca3-464a-829d-fc08bd20179d'::uuid, 'user_manual_url', '"https://fast-images.static-thomann.de/pics/atg/atgdata/document/manual/c_549467_r1_en_online.pdf"'::jsonb, 'like', '"%static-thomann.de%c_549467%"'::jsonb),  -- Stairville BSW-350 LED,
        (45, '94105a39-2b5d-48e2-8723-4eabcc221175'::uuid, 'dimensions_cm', '{"length": 14, "width": 33.3, "height": 14.9}'::jsonb, 'null', NULL),  -- Behringer XR18,
        (46, '94105a39-2b5d-48e2-8723-4eabcc221175'::uuid, 'weight_kg', '3.2'::jsonb, 'null', NULL),  -- Behringer XR18,
        (47, '94105a39-2b5d-48e2-8723-4eabcc221175'::uuid, 'user_manual_url', '"https://www.behringer.com/en/products/0605-AAD"'::jsonb, 'null', NULL),  -- Behringer XR18,
        (48, '94105a39-2b5d-48e2-8723-4eabcc221175'::uuid, 'power_specs', '{"power_watts": 30, "power_notes": "Wbudowany zasilacz impulsowy 100–240 V AC, 50/60 Hz; pobór mocy 30 W."}'::jsonb, 'merge', NULL),  -- Behringer XR18,
        (49, 'a8c1746c-04bb-4fc6-ae45-ff29214263fa'::uuid, 'weight_kg', '2.49'::jsonb, 'null', NULL),  -- dbx DriveRack VENU360,
        (50, 'a8c1746c-04bb-4fc6-ae45-ff29214263fa'::uuid, 'user_manual_url', '"https://dbxpro.com/en-US/products/driverack-venu360"'::jsonb, 'null', NULL),  -- dbx DriveRack VENU360,
        (51, 'a8c1746c-04bb-4fc6-ae45-ff29214263fa'::uuid, 'power_specs', '{"power_watts": 18}'::jsonb, 'merge', NULL),  -- dbx DriveRack VENU360,
        (52, 'fc665937-ddca-47fb-82d8-64d08331fbca'::uuid, 'model', '"DriveRack PA"'::jsonb, 'equals', '"PA"'::jsonb),  -- dbx DriveRack PA,
        (53, 'fc665937-ddca-47fb-82d8-64d08331fbca'::uuid, 'user_manual_url', '"https://dbxpro.com/en-US/product_documents/driverack_pa_manual_018-1790v-bpdf"'::jsonb, 'equals', '"https://dbxpro.com/en/products/driverack-pa-plus#downloads"'::jsonb),  -- dbx DriveRack PA,
        (54, '5eb61559-5632-40f0-8a3c-cd3b4d5a7215'::uuid, 'model', '"SUB 8004-AS"'::jsonb, 'equals', '"SUB8004as"'::jsonb),  -- RCF SUB 8004-AS,
        (55, '5eb61559-5632-40f0-8a3c-cd3b4d5a7215'::uuid, 'dimensions_cm', '{"length": 70, "width": 55.8, "height": 70}'::jsonb, 'equals', '{"width": 55.7, "height": 70, "length": 70}'::jsonb),  -- RCF SUB 8004-AS,
        (56, '5eb61559-5632-40f0-8a3c-cd3b4d5a7215'::uuid, 'weight_kg', '56'::jsonb, 'equals', '51'::jsonb),  -- RCF SUB 8004-AS,
        (57, '5eb61559-5632-40f0-8a3c-cd3b4d5a7215'::uuid, 'user_manual_url', '"https://www.rcf.it/en/products/product-detail/sub-8004-as"'::jsonb, 'null', NULL),  -- RCF SUB 8004-AS,
        (58, '5eb61559-5632-40f0-8a3c-cd3b4d5a7215'::uuid, 'power_specs', '{"input_connector_type_id": "8b05df8a-547d-4189-ac09-48c68c0c860a", "output_connector_type_id": "80473baf-1de7-40ce-a3e1-da53eec0dcb4", "power_notes": "Subwoofer aktywny (wzmacniacz 1250 W RMS / 2500 W szczyt). Zasilanie powerCON IN/OUT, wersja 220–240 V."}'::jsonb, 'merge', NULL),  -- RCF SUB 8004-AS,
        (59, '0037f92e-354f-47e8-840f-eada397a9b1c'::uuid, 'dimensions_cm', '{"length": 39.6, "width": 48.3, "height": 8.8}'::jsonb, 'null', NULL),  -- Lab.gruppen FP 14000,
        (60, 'fa2dfcd3-2370-4ffd-a74d-d251af72fc41'::uuid, 'model', '"S1 Pro+"'::jsonb, 'equals', '"S1 Pro ="'::jsonb),  -- Bose S1 Pro+,
        (61, '0c287153-62e0-4e3b-af80-b0cfc1f702e1'::uuid, 'dimensions_cm', '{"length": 10.8, "width": 7, "height": 4.4}'::jsonb, 'null', NULL),  -- Radial ProDI,
        (62, '0c287153-62e0-4e3b-af80-b0cfc1f702e1'::uuid, 'weight_kg', '0.54'::jsonb, 'null', NULL),  -- Radial ProDI,
        (63, '0c287153-62e0-4e3b-af80-b0cfc1f702e1'::uuid, 'user_manual_url', '"https://www.radialeng.com/wp-content/uploads/2018/04/smartsheet-prodi-prod2.pdf"'::jsonb, 'null', NULL),  -- Radial ProDI,
        (64, '0c287153-62e0-4e3b-af80-b0cfc1f702e1'::uuid, 'power_specs', '{"power_notes": "DI-box pasywny — nie wymaga zasilania."}'::jsonb, 'merge', NULL),  -- Radial ProDI,
        (65, '85b8c07f-a9f1-44a3-a51c-1488003bbc15'::uuid, 'dimensions_cm', '{"length": 6.7, "width": 58, "height": 58}'::jsonb, 'equals', '{"width": 69, "height": 58, "length": 58}'::jsonb),  -- Cameo MATRIX PANEL 3 WW,
        (66, '85b8c07f-a9f1-44a3-a51c-1488003bbc15'::uuid, 'user_manual_url', '"https://www.cameolight.com/es/downloads/file/id/1476589077"'::jsonb, 'null', NULL),  -- Cameo MATRIX PANEL 3 WW,
        (67, '85b8c07f-a9f1-44a3-a51c-1488003bbc15'::uuid, 'power_specs', '{"power_watts": 100, "input_connector_type_id": "8b05df8a-547d-4189-ac09-48c68c0c860a", "output_connector_type_id": "80473baf-1de7-40ce-a3e1-da53eec0dcb4", "power_notes": "100–240 V AC, 50–60 Hz; pobór 100 W; bezpiecznik F3AL/250 V; powerCON IN/OUT (niebieski/biały)."}'::jsonb, 'merge', NULL),  -- Cameo MATRIX PANEL 3 WW,
        (68, 'bd744b17-3574-4f67-a7be-d1ed68596f6d'::uuid, 'weight_kg', '18.2'::jsonb, 'equals', '23.2'::jsonb),  -- Cameo INSTANT HAZER 1500 T PRO,
        (69, 'bd744b17-3574-4f67-a7be-d1ed68596f6d'::uuid, 'user_manual_url', '"https://www.cameolight.com/fr/downloads/file/id/928754720"'::jsonb, 'like', '"%ablosklep.com%"'::jsonb),  -- Cameo INSTANT HAZER 1500 T PRO,
        (70, '342d64c5-3289-457b-904b-230a86b91fb0'::uuid, 'dimensions_cm', '{"length": 21.8, "width": 48, "height": 4.44}'::jsonb, 'equals', '{"width": 48, "height": 44.4, "length": 21.8}'::jsonb),  -- ChamSys GeNetix GN10,
        (71, '342d64c5-3289-457b-904b-230a86b91fb0'::uuid, 'power_specs', '{"power_watts": 140, "power_notes": "Zasilanie powerCON TRUE1 110–240 V AC lub PoE (port 1); maks. pobór z sieci 140 W."}'::jsonb, 'merge', NULL),  -- ChamSys GeNetix GN10,
        (72, '22157fd6-88e4-4387-9b0c-a24687a98a06'::uuid, 'user_manual_url', '"https://www.highlite.com/media/attachments/MANUAL/50786_MANUAL_GB_V1.pdf"'::jsonb, 'null', NULL),  -- Showtec DB-1-8/RDM,
        (73, '22157fd6-88e4-4387-9b0c-a24687a98a06'::uuid, 'power_specs', '{"power_watts": 5, "input_connector_type_id": "fc6d2593-9781-4936-bd1b-bff2ee048f9b", "power_notes": "100–240 V AC, 50/60 Hz; pobór 5 W; gniazdo IEC; bezpiecznik F0,5A/250V."}'::jsonb, 'merge', NULL),  -- Showtec DB-1-8/RDM,
        (74, '677d73dc-2b0c-48f4-a901-e7f3dac8214f'::uuid, 'dimensions_cm', '{"length": 13, "width": 10, "height": 4.5}'::jsonb, 'equals', '{"width": 10, "height": 405, "length": 13}'::jsonb),  -- Sigma Net Light Magic 512,
        (75, '677d73dc-2b0c-48f4-a901-e7f3dac8214f'::uuid, 'user_manual_url', '"https://sigma.net.pl/index.php?go=pok&id=21&tow=2&from=kat"'::jsonb, 'null', NULL),  -- Sigma Net Light Magic 512,
        (76, 'ef3d7bec-b3d2-4069-8370-6cb4cef83e86'::uuid, 'dimensions_cm', '{"length": 18.9, "width": 22.3, "height": 168.7}'::jsonb, 'equals', '{"width": 21, "height": 172, "length": 17}'::jsonb),  -- Portman Lights P2 EVO,
        (77, 'ef3d7bec-b3d2-4069-8370-6cb4cef83e86'::uuid, 'weight_kg', '10'::jsonb, 'equals', '12.5'::jsonb),  -- Portman Lights P2 EVO,
        (78, 'ef3d7bec-b3d2-4069-8370-6cb4cef83e86'::uuid, 'user_manual_url', '"https://portmanlights.com/download/EVO/UM_P2EVO.pdf"'::jsonb, 'null', NULL),  -- Portman Lights P2 EVO,
        (79, 'ef3d7bec-b3d2-4069-8370-6cb4cef83e86'::uuid, 'power_specs', '{"power_watts": 300, "power_notes": "100–240 V, 50/60 Hz; pobór 300 W; zasilanie powerCON TRUE1 IN/OUT."}'::jsonb, 'merge', NULL),  -- Portman Lights P2 EVO,
        (80, '50115467-2b49-4973-b211-b2d9da1d3a57'::uuid, 'user_manual_url', '"https://www.quadralite.pl/produkty/lampy-i-oswietlenie/lampy-blyskowe/lampy-do-fotografii-studyjne/move-x/"'::jsonb, 'like', '"%youtu%"'::jsonb),  -- Quadralite Move X 200,
        (81, '50115467-2b49-4973-b211-b2d9da1d3a57'::uuid, 'power_specs', '{"power_notes": "Lampa błyskowa 200 Ws; halogenowe światło modelujące 150 W (E27)."}'::jsonb, 'merge', NULL),  -- Quadralite Move X 200,
        (82, 'f287fc38-53e0-4ddc-9264-b9a888abc88f'::uuid, 'dimensions_cm', '{"length": 35.12, "width": 48.36, "height": 5.01}'::jsonb, 'null', NULL),  -- NovaStar VX1000,
        (83, 'f287fc38-53e0-4ddc-9264-b9a888abc88f'::uuid, 'weight_kg', '4'::jsonb, 'null', NULL),  -- NovaStar VX1000,
        (84, 'f287fc38-53e0-4ddc-9264-b9a888abc88f'::uuid, 'user_manual_url', '"https://oss.novastar.tech/uploads/2023/06/VX1000-All-in-One-Controller-User-Manual-V1.3.0.pdf"'::jsonb, 'null', NULL),  -- NovaStar VX1000,
        (85, 'f287fc38-53e0-4ddc-9264-b9a888abc88f'::uuid, 'power_specs', '{"power_watts": 35, "power_notes": "100–240 V AC, 50/60 Hz; moc znamionowa 35 W (karta V1.6.0; wcześniejsze wydania: 28 W)."}'::jsonb, 'merge', NULL),  -- NovaStar VX1000,
        (86, 'dacd5909-bd9e-4bf9-b6af-ee3805951abc'::uuid, 'user_manual_url', '"https://www.blackmagicdesign.com/products/blackmagicstudiocamera/techspecs"'::jsonb, 'null', NULL),  -- Blackmagic Studio Camera 4K Plus G2,
        (87, 'dacd5909-bd9e-4bf9-b6af-ee3805951abc'::uuid, 'power_specs', '{"voltage_volts": 12, "power_watts": 22, "power_notes": "Zewnętrzny zasilacz 12 V DC 60 W w zestawie; gniazdo 12 V DC 5,5 mm z blokadą; pobór 15–22 W."}'::jsonb, 'merge', NULL),  -- Blackmagic Studio Camera 4K Plus G2,
        (88, '952cd371-dea8-4caf-aac8-da663bd3755e'::uuid, 'dimensions_cm', '{"length": 19.3, "width": 31.7, "height": 7}'::jsonb, 'equals', '{"width": 19.3, "height": 7, "length": 31.7}'::jsonb),  -- Roland V-8HD,
        (89, '952cd371-dea8-4caf-aac8-da663bd3755e'::uuid, 'user_manual_url', '"https://proav.roland.com/global/products/v-8hd/"'::jsonb, 'null', NULL),  -- Roland V-8HD,
        (90, '952cd371-dea8-4caf-aac8-da663bd3755e'::uuid, 'power_specs', '{"power_watts": 39.6, "power_notes": "Zasilacz sieciowy (AC adaptor) w zestawie; pobór 39,6 W."}'::jsonb, 'merge', NULL),  -- Roland V-8HD,
        (91, 'b8d5438b-329d-4039-be9c-7dec0fa1ff04'::uuid, 'user_manual_url', '"https://oss.novastar.tech/uploads/2025/10/TB60-Multimedia-Player-Specifications-V1.2.2-1.pdf"'::jsonb, 'null', NULL),  -- NovaStar TB60,
        (92, 'b8d5438b-329d-4039-be9c-7dec0fa1ff04'::uuid, 'power_specs', '{"power_watts": 18, "power_notes": "100–240 V AC, 50/60 Hz, 0,6 A; maks. pobór 18 W."}'::jsonb, 'merge', NULL),  -- NovaStar TB60,
        (93, 'dbd192d9-b0b5-4f5b-9625-f7f499537205'::uuid, 'user_manual_url', '"https://manuals.viewsonic.com/LS710HD_Full_Guide"'::jsonb, 'null', NULL),  -- ViewSonic LS710HD,
        (94, 'db7336fc-507a-4e97-a1dc-82529b077d7b'::uuid, 'dimensions_cm', '{"length": 150, "width": 29, "height": 29}'::jsonb, 'equals', '{"width": 290, "height": 290, "length": 150}'::jsonb),  -- Alustage TRAWERS 1,5 m Quadro 290,
        (95, '135451c3-17df-4d81-8779-fdad4673d51e'::uuid, 'dimensions_cm', '{"length": 31.8, "width": 6.4, "height": 6.4}'::jsonb, 'equals', '{"width": 64, "height": 64, "length": 318}'::jsonb),  -- Shure UA860SWB,
        (96, '9e96a2a4-bd25-42eb-b0c3-b60672871664'::uuid, 'user_manual_url', '"https://www.blackmagicdesign.com/uk/products/microconverters/techspecs"'::jsonb, 'null', NULL),  -- Blackmagic Micro Converter SDI to HDMI 12G,
        (97, '41a809d8-f319-4c97-a384-afb254c54977'::uuid, 'user_manual_url', '"https://www.blackmagicdesign.com/uk/products/microconverters/techspecs"'::jsonb, 'null', NULL),  -- Blackmagic Micro Converter BiDirectional SDI/HDMI 3G,
        (98, '47f6f7bf-05b8-4d28-9f8d-88f5b03e8b18'::uuid, 'user_manual_url', '"https://www.blackmagicdesign.com/products/miniconverters/techspecs/W-CONM-00"'::jsonb, 'null', NULL),  -- Blackmagic Mini Converter Optical Fiber 12G,
        (99, '5f85edf9-e9dc-4ec0-a0f1-59cf7b0548e5'::uuid, 'user_manual_url', '"https://www.blackmagicdesign.com/products/miniconverters/techspecs/W-CONM-00"'::jsonb, 'null', NULL),  -- Blackmagic Mini Converter SDI Distribution,
        (100, '8fe80664-954d-4783-b881-d592ab8af9e8'::uuid, 'brand', '"Work Pro"'::jsonb, 'equals', '"Work"'::jsonb),  -- WorkPro LW 265 D,
        (101, '8fe80664-954d-4783-b881-d592ab8af9e8'::uuid, 'user_manual_url', '"https://www.workpro.es/productos/torres"'::jsonb, 'null', NULL),  -- WorkPro LW 265 D,
        (102, '1d1dba2e-bd04-4062-a7e7-166bb8ce0cdd'::uuid, 'model', '"APC mini mk2"'::jsonb, 'equals', '"APC MINI MK2"'::jsonb),  -- AKAI APC mini mk2,
        (103, '1d1dba2e-bd04-4062-a7e7-166bb8ce0cdd'::uuid, 'dimensions_cm', '{"length": 21, "width": 24, "height": 3.2}'::jsonb, 'null', NULL),  -- AKAI APC mini mk2,
        (104, '1d1dba2e-bd04-4062-a7e7-166bb8ce0cdd'::uuid, 'user_manual_url', '"https://www.akaipro.com/apc-mini-mk2/"'::jsonb, 'null', NULL),  -- AKAI APC mini mk2,
        (105, '1d1dba2e-bd04-4062-a7e7-166bb8ce0cdd'::uuid, 'power_specs', '{"voltage_volts": 5, "power_notes": "Zasilanie z portu USB komputera (kabel w zestawie) — bez zasilacza sieciowego."}'::jsonb, 'merge', NULL),  -- AKAI APC mini mk2,
        (106, 'f4b1f341-2500-4e49-be1f-be5533703a42'::uuid, 'dimensions_cm', '{"length": 35.2, "width": 17.6, "height": 20.9}'::jsonb, 'null', NULL),  -- ADJ Bubbletron Go,
        (107, 'f4b1f341-2500-4e49-be1f-be5533703a42'::uuid, 'weight_kg', '2'::jsonb, 'null', NULL),  -- ADJ Bubbletron Go,
        (108, 'f4b1f341-2500-4e49-be1f-be5533703a42'::uuid, 'user_manual_url', '"https://www.adj.eu/bubbletron-go"'::jsonb, 'null', NULL),  -- ADJ Bubbletron Go,
        (109, 'f4b1f341-2500-4e49-be1f-be5533703a42'::uuid, 'power_specs', '{"voltage_volts": 12, "power_watts": 17, "power_notes": "Akumulator Li-Poly 12 V 4,0 Ah (do 5 h pracy, ładowanie 6 h); ładowarka 100–240 V AC → 12 V DC 1000 mA; pobór 17 W."}'::jsonb, 'merge', NULL),  -- ADJ Bubbletron Go,
        (110, '7c954abf-b44a-47d7-859c-7447249c5a99'::uuid, 'user_manual_url', '"https://pro.sony/pl_PL/products/pro-displays/fw-85bz40l"'::jsonb, 'null', NULL),  -- Sony FW-85BZ40L,
        (111, 'e392fd2b-b2ad-483b-b499-d8a9f00472df'::uuid, 'user_manual_url', '"https://www.dnpphoto.eu/en/support-and-downloads/manuals-brochures/manuals/rx1hs-4"'::jsonb, 'like', '"%youtu%"'::jsonb),  -- DNP DS-RX1HS,
        (112, 'e392fd2b-b2ad-483b-b499-d8a9f00472df'::uuid, 'power_specs', '{"current_amps": 1.6, "power_notes": "100–240 V AC, 50/60 Hz; pobór podczas druku 1,6 A przy 240 V (3,9 A przy 100 V)."}'::jsonb, 'merge', NULL),  -- DNP DS-RX1HS,
        (113, 'd07b0cf2-6fd6-4ea7-9f45-d5b1d2cce7ac'::uuid, 'weight_kg', '6.2'::jsonb, 'null', NULL),  -- Manfrotto MVK504XTWINFA,
        (114, 'd07b0cf2-6fd6-4ea7-9f45-d5b1d2cce7ac'::uuid, 'user_manual_url', '"https://www.manfrotto.com/global-en/504x-fluid-video-head-with-645-fast-twin-alu-tripod-mvk504xtwinfa/"'::jsonb, 'null', NULL),  -- Manfrotto MVK504XTWINFA,
        (115, '1dfc5611-a9d3-423b-8e34-2582d5f2a7d3'::uuid, 'model', '"MVK608TWINGA"'::jsonb, 'equals', '"MVK608TWINGA"'::jsonb),  -- Manfrotto MVK608TWINGA,
        (116, '1dfc5611-a9d3-423b-8e34-2582d5f2a7d3'::uuid, 'weight_kg', '6.02'::jsonb, 'null', NULL),  -- Manfrotto MVK608TWINGA,
        (117, '1dfc5611-a9d3-423b-8e34-2582d5f2a7d3'::uuid, 'user_manual_url', '"https://www.manfrotto.com/ca-en/nitrotech-608-video-head-alu-twin-leg-tripod-gs-mvk608twinga/"'::jsonb, 'null', NULL),  -- Manfrotto MVK608TWINGA,
        (118, 'ef7d763e-ac93-4d0e-96c0-54cd16eeeafe'::uuid, 'model', '"GTLSP431"'::jsonb, 'equals', '"GTLS431B"'::jsonb),  -- Gravity TLS P 431,
        (119, 'ef7d763e-ac93-4d0e-96c0-54cd16eeeafe'::uuid, 'user_manual_url', '"https://www.gravitystands.com/en/products/distance-rods/20896/tls-p-431"'::jsonb, 'null', NULL),  -- Gravity TLS P 431,
        (120, 'ebf3b83f-1458-45fc-bfe4-bcebf6782865'::uuid, 'brand', '"Alustage"'::jsonb, 'equals', '"TLE-04"'::jsonb),  -- Alustage TLE-04,
        (121, 'ebf3b83f-1458-45fc-bfe4-bcebf6782865'::uuid, 'model', '"TLE-04"'::jsonb, 'equals', '"ALUSTAGE"'::jsonb),  -- Alustage TLE-04,
        (122, 'ebf3b83f-1458-45fc-bfe4-bcebf6782865'::uuid, 'user_manual_url', '"https://alustage.eu/en/legs/430-nogi-teleskopowe-tle-04.html"'::jsonb, 'null', NULL),  -- Alustage TLE-04,
        (123, '470b908a-272b-447f-9f63-26809efef07b'::uuid, 'user_manual_url', '"https://alustage.eu/pl/produkt/aludeck-light/"'::jsonb, 'null', NULL),  -- Alustage Aludeck Light 2×1 m,
        (124, '30ee6500-7c17-49b7-83ea-822dc717fbac'::uuid, 'brand', '"Baofeng"'::jsonb, 'equals', '"Boafeng"'::jsonb),  -- Radiotelefon Baofeng,
        (125, 'd58be2c4-54f3-4e94-a83a-9f59ce49ae8a'::uuid, 'brand', '"Baofeng"'::jsonb, 'equals', '"Boafeng"'::jsonb),  -- Ładowarka Baofeng,
        (126, '12b89e1d-c241-4b85-b01e-c1b7f978d22b'::uuid, 'brand', '"Baofeng"'::jsonb, 'equals', '"Boafeng"'::jsonb)  -- Słuchawka PTT Baofeng
    ) AS c(ord, equipment_id, field, new_value, expect_kind, expect_value)
    ORDER BY ord
  LOOP
    SELECT * INTO e FROM public.equipment_items WHERE id = r.equipment_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      v_skipped := v_skipped + 1;
      RAISE NOTICE 'Audyt sprzętu: pominięto % (pozycja %) — brak sprzętu albo usunięty', r.field, r.equipment_id;
      CONTINUE;
    END IF;

    v_ok := false;
    v_old := NULL;
    v_new := NULL;

    IF r.field = 'dimensions_cm' THEN
      v_ok := CASE WHEN r.expect_kind = 'null' THEN e.dimensions_cm IS NULL ELSE e.dimensions_cm = r.expect_value END
              AND e.dimensions_cm IS DISTINCT FROM r.new_value;
      IF v_ok THEN
        UPDATE public.equipment_items SET dimensions_cm = r.new_value WHERE id = e.id;
        v_old := e.dimensions_cm::text;
        v_new := r.new_value::text;
      END IF;

    ELSIF r.field = 'weight_kg' THEN
      v_ok := CASE WHEN r.expect_kind = 'null' THEN e.weight_kg IS NULL
                   ELSE e.weight_kg = (r.expect_value #>> '{}')::numeric END
              AND e.weight_kg IS DISTINCT FROM (r.new_value #>> '{}')::numeric;
      IF v_ok THEN
        UPDATE public.equipment_items SET weight_kg = (r.new_value #>> '{}')::numeric WHERE id = e.id;
        v_old := e.weight_kg::text;
        v_new := r.new_value #>> '{}';
      END IF;

    ELSIF r.field = 'user_manual_url' THEN
      v_ok := CASE r.expect_kind
                WHEN 'null' THEN nullif(btrim(e.user_manual_url), '') IS NULL
                WHEN 'equals' THEN e.user_manual_url = (r.expect_value #>> '{}')
                WHEN 'like' THEN e.user_manual_url LIKE (r.expect_value #>> '{}')
                ELSE false
              END
              AND e.user_manual_url IS DISTINCT FROM (r.new_value #>> '{}');
      IF v_ok THEN
        UPDATE public.equipment_items SET user_manual_url = r.new_value #>> '{}' WHERE id = e.id;
        v_old := nullif(btrim(e.user_manual_url), '');
        v_new := r.new_value #>> '{}';
      END IF;

    ELSIF r.field = 'model' THEN
      v_ok := btrim(e.model) = (r.expect_value #>> '{}') AND e.model IS DISTINCT FROM (r.new_value #>> '{}');
      IF v_ok THEN
        UPDATE public.equipment_items SET model = r.new_value #>> '{}' WHERE id = e.id;
        v_old := e.model;
        v_new := r.new_value #>> '{}';
      END IF;

    ELSIF r.field = 'brand' THEN
      v_ok := btrim(e.brand) = (r.expect_value #>> '{}') AND e.brand IS DISTINCT FROM (r.new_value #>> '{}');
      IF v_ok THEN
        UPDATE public.equipment_items SET brand = r.new_value #>> '{}' WHERE id = e.id;
        v_old := e.brand;
        v_new := r.new_value #>> '{}';
      END IF;

    ELSIF r.field = 'power_specs' THEN
      SELECT coalesce(jsonb_object_agg(n.key, n.value), '{}'::jsonb) INTO v_add
      FROM jsonb_each(r.new_value) AS n(key, value)
      WHERE e.power_specs -> n.key IS NULL
         OR jsonb_typeof(e.power_specs -> n.key) = 'null'
         OR (n.key = 'voltage_volts' AND (e.power_specs -> n.key) = '230'::jsonb AND (n.value) <> '230'::jsonb);
      v_ok := v_add <> '{}'::jsonb;
      IF v_ok THEN
        UPDATE public.equipment_items SET power_specs = coalesce(e.power_specs, '{}'::jsonb) || v_add WHERE id = e.id;
        v_old := e.power_specs::text;
        v_new := (coalesce(e.power_specs, '{}'::jsonb) || v_add)::text;
      END IF;
    END IF;

    IF v_ok THEN
      INSERT INTO public.equipment_edit_history (equipment_id, employee_id, field_name, old_value, new_value, change_type)
      VALUES (e.id, NULL, r.field, v_old, v_new, 'update');
      v_changed := v_changed + 1;
    ELSE
      v_skipped := v_skipped + 1;
      RAISE NOTICE 'Audyt sprzętu: pominięto % — % (wartość inna niż podczas audytu albo już uzupełniona)', e.name, r.field;
    END IF;
  END LOOP;

  RAISE NOTICE 'Audyt sprzętu: zmienione pola: %, pominięte: %', v_changed, v_skipped;
END
$audit$;
