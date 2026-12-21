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

## Dostęp sprzedawcy pod kontrolą opiekuna (u522, 21.12.2026)

Hotele zgłaszały „nie mogę się zalogować”, a opiekun nie widział przyczyny. Audyt (baza i dziennik Auth, 21.12.2026):
- konto zaproszone przed 17.12 bez nowego linku — dawny link wygasł po godzinie;
- link wysłany, ale nikt nie wie, czy dotarł i czy go otwarto;
- wejście z linku bez ustawienia hasła — konto wyglądało na „aktywne”, a hasłem nie dało się zalogować;
- logowanie innym adresem niż login konta (zmieniony e-mail w kontakcie) i błędne hasło po ustawieniu hasła;
- dziennik Auth w bazie (`auth.audit_log_entries`) nie zapisuje nic od 10.11.2026, a dziennik usług trzyma kilka dni.

Rozwiązanie (migracja `20261221100000_seller_portal_access_tracking.sql`):
- `password_access_links`: sprzedawca, sposób wysyłki (`email` — e-mail z CRM, `link` — skopiowany, `reset` — „Nie pamiętasz
  hasła?”), otwarcia (`open_count`, `first_opened_at`, `last_opened_at`), unieważnienie (`revoked_at`, `revoke_reason`).
  **Działa tylko najnowszy link** — nowy (po wysłaniu) zastępuje wcześniejsze; starszy pokazuje „Ten link zastąpiono nowym”.
  Link, którego nie udało się wysłać, jest usuwany (wcześniejszy działa dalej).
- `portal_access_events` (zapis tylko `record_portal_access_event`, rola serwisowa): nowy link, otwarcie strony z linku
  (z urządzeniem, np. „iPhone · Safari”), zapis hasła (rozpoczęty / błąd z powodem / ustawione), unieważnienie, logowanie
  udane i nieudane (kod błędu; adres z kontaktu, który nie jest loginem), prośba o reset, odmowa portalu po zalogowaniu.
  Adresy, które nie należą do sprzedawcy, nie są zapisywane; limit 30 zdarzeń jednego rodzaju na godzinę.
- `get_seller_portal_access(p_partner)` / `get_seller_portal_access_list()` — opiekun, zastępca, administrator (i osoby
  zarządzające warunkami sprzedawcy). Diagnoza i teksty: `src/lib/seller/portalAccess.ts` (kopia w aplikacji).
- Trasy: `/bridge/seller/invite` (`action: 'revoke'` — „Unieważnij link”), `/bridge/auth/access-link` (otwarcie, `failed`,
  `complete` z tokenem), `/bridge/auth/login-event` (logowanie z `/login`, odmowa z `/seller`), `/bridge/auth/reset-password`
  (sprzedawca dostaje własny link 14 dni zamiast tokenu Supabase ważnego godzinę).
- Ekran logowania po polsku: „Nieprawidłowy e-mail lub hasło. Pierwsze logowanie? …” zamiast „Invalid login credentials”.
- CRM: zakładka „Dostęp do portalu” w sprzedaży sprzedawcy (diagnoza, „Wyślij nowy link e-mailem”, „Skopiuj nowy link”,
  „Unieważnij link”, konto, linki, „Co robił sprzedawca”), krok „Logowanie do portalu” w „Gotowości do pracy” według diagnozy,
  znacznik na liście sprzedawców. Mac: „Dostęp do portalu” na karcie sprzedawcy, znacznik na liście. Aplikacja: sekcja
  „Dostęp do portalu” na karcie sprzedawcy („Udostępnij link”), znacznik w „Moich sprzedawcach”.

Do zrobienia ręcznie: Supabase → Authentication → URL Configuration → Site URL `https://mavinci.pl` (dziennik Auth nadal
pokazuje `http://localhost:3000`).

Testy: `node --experimental-strip-types --test tests/password-access-links.test.mts tests/seller-portal-access.test.mts`.
