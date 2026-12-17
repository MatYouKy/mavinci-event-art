# Linki do ustawienia hasła (zaproszenia sprzedawców)

## Problem (grudzień 2026)
Sprzedawcy z hoteli widzieli „Nie można otworzyć linku — Link jest nieprawidłowy, został już wykorzystany albo wygasł”.
E-mail niósł token Supabase (`token_hash`), który wygasa po „Email OTP expiration” (w projekcie: 1 godzina) i jest jednorazowy.
Logi Auth: `POST /verify` → `otp_expired` „email link has expired” (link otwarty po kilku godzinach) oraz „One-time token not found”
(starszy link po wygenerowaniu nowego).

## Rozwiązanie
- Tabela `password_access_links` (migracja `20261217120000`): własny token, w bazie tylko SHA-256, ważny 14 dni, tylko service_role.
- `/bridge/seller/invite` (e-mail i „Link do logowania” w CRM / na Macu / w mobile) wysyła `https://mavinci.pl/seller/set-password?access=…`.
- Strona przy otwarciu tylko sprawdza link (`GET /bridge/auth/access-link?token=`) — skaner poczty niczego nie zużywa.
- Przy „Zapisz hasło”: `POST {action:'redeem'}` tworzy świeży token Supabase (recovery, potwierdza też niezaakceptowane zaproszenie),
  przeglądarka od razu robi `verifyOtp`, zapisuje hasło i wywołuje `POST {action:'complete'}` — wszystkie linki tej osoby wygasają.
- Starsze, niewykorzystane linki dalej działają do ustawienia hasła. Link wykorzystany pokazuje „Hasło jest już ustawione”.
- Stare linki `?token_hash=` nadal są obsługiwane (wiadomości wysłane przed wdrożeniem).

Reset hasła z ekranu logowania (`/bridge/auth/reset-password`) dalej używa tokenu Supabase — osoba klika od razu.

Test: `node --experimental-strip-types --test tests/password-access-links.test.mts`.
