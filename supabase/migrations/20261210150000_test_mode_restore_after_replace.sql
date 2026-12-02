-- Tryb testowy „widok jako” (`docs/test-mode.md`): po nowym wejściu na innym urządzeniu poprzednia sesja testowa kończy się
-- („Zastąpiona nowym wejściem”), ale jej zaszyfrowane dane zostają na dobę — tak jak po wygaśnięciu (`test_mode_close_expired`).
--
-- Dotąd `test_mode_open` od razu kasował dane zastąpionej sesji (`payload = NULL`), a z nimi kopię sesji administratora
-- z przeglądarki. Przeglądarka, w której tryb został zastąpiony (np. wejście w tryb na Macu albo w telefonie), nie mogła już
-- wrócić do konta administratora — „Wyjdź z trybu” prowadziło na stronę logowania, a ta przez pozostawione ciasteczka trybu
-- odpowiadała „Sesja testowa nie istnieje albo została zakończona”. Teraz wyjście z zastąpionej sesji przywraca administratora.
--
-- Bez zmian: sesja oglądanej osoby jest unieważniana od razu (`private.test_mode_revoke`), zastąpiona sesja nie obsługuje już
-- żadnych zapytań (`active = false` w `test_mode_get`), a dane zaszyfrowane kluczem z przeglądarki administratora są kasowane
-- przy wyjściu (`test_mode_close`) albo dobę po zakończeniu (`test_mode_close_expired`).

CREATE OR REPLACE FUNCTION public.test_mode_open(
  p_id uuid, p_secret_hash text, p_admin_auth uuid, p_admin_employee uuid, p_kind text, p_ref uuid, p_target_auth uuid,
  p_label text, p_auth_session uuid, p_payload text, p_expires_at timestamptz, p_user_agent text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE r record;
BEGIN
  IF private.test_mode_admin_employee(p_admin_auth) IS DISTINCT FROM p_admin_employee THEN
    RAISE EXCEPTION 'Tryb testowy jest dostępny tylko dla administratora.' USING ERRCODE = '42501';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now() OR p_expires_at > now() + interval '12 hours' THEN
    RAISE EXCEPTION 'Nieprawidłowy czas sesji testowej.' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM private.test_mode_sessions WHERE admin_auth_user_id = p_admin_auth AND ended_at IS NULL FOR UPDATE LOOP
    PERFORM private.test_mode_revoke(r.target_auth_session_id, r.target_auth_user_id);
    -- Dane zaszyfrowane zostają (wyjście z trybu w tamtej przeglądarce przywróci administratora); kasuje je wyjście albo
    -- `test_mode_close_expired` dobę po zakończeniu.
    UPDATE private.test_mode_sessions SET ended_at = now(), end_reason = 'replaced' WHERE id = r.id;
  END LOOP;
  INSERT INTO private.test_mode_sessions(id, secret_hash, admin_auth_user_id, admin_employee_id, target_kind, target_ref_id,
    target_auth_user_id, target_label, target_auth_session_id, payload, expires_at, user_agent, last_seen_at)
  VALUES (p_id, p_secret_hash, p_admin_auth, p_admin_employee, p_kind, p_ref, p_target_auth, left(p_label, 200), p_auth_session,
    p_payload, p_expires_at, left(p_user_agent, 300), now());
  RETURN p_id;
END $$;

REVOKE ALL ON FUNCTION
  public.test_mode_open(uuid, text, uuid, uuid, text, uuid, uuid, text, uuid, text, timestamptz, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.test_mode_open(uuid, text, uuid, uuid, text, uuid, uuid, text, uuid, text, timestamptz, text)
TO service_role;
