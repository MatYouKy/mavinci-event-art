# Zapytania — współpraca (zaproszenie i wypisanie się)

Karta zapytania → **Prowadzenie sprzedaży** → **Współpracownicy** (CRM, Mac, telefon / tablet), a pełna lista w zakładce
**Zespół**:

- **Zaproś…** — opiekun zapytania i osoby uprawnione do zarządzania nim (`can_manage_inquiry`) wybierają pracownika
  z aktywnym kontem i dostępem do zapytań (`inquiry_team_candidate`). Zaproszony dostaje powiadomienie „Zaproszenie do
  współpracy nad zapytaniem” (otwiera kartę zapytania), widzi zapytanie w zakresie „Współpracuję” i może pracować przy
  ustaleniach, notatkach, zadaniach, ofertach i kalkulacjach.
- **Wypisz się ze współpracy…** — współpracownik wypisuje się sam i podaje krótko powód (3–500 znaków). Powód trafia do
  historii zapytania, a osoba, która go zaprosiła (gdy nie ma jej albo jest nieaktywna — opiekun), dostaje powiadomienie
  „Wypisanie ze współpracy nad zapytaniem” z notatką. Gdy bez współpracy osoba nie widzi już zapytania, aplikacja wraca do
  lejka.
- Przy współpracowniku: kto go zaprosił (podpowiedź na liście w „Prowadzeniu sprzedaży”, opis w zakładce Zespół).
- Usunięcie współpracownika przez opiekuna — jak dotąd w zakładce Zespół (bez powiadomienia).

Powiadomienia respektują ustawienie „Przypisania zapytań” pracownika (`employee_notification_settings.inquiry_assignments_enabled`).

Baza (`20261210180000_inquiry_collaboration.sql`): `inquiry_team_members.left_at`, `left_note`; `set_inquiry_team_member`
(powiadomienie przy zaproszeniu), `leave_inquiry_team(p_inquiry_id, p_note)`, `get_inquiry_team` (`addedByName`, `since`,
`canLeave`), `private.notify_inquiry_collaboration`. Serwer aplikacji: `/bridge/native/v1/inquiries` — `workspace`
(`collaboration`), `team`, `workspaceTeam`, `workspaceLeave {note}`.
