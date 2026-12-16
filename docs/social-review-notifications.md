# Social media — powiadomienia o akceptacji postów (u502)

Prośba właściciela (16.12.2026): powiadomienie, gdy ktoś wysyła post do akceptacji, i powiadomienie dla autora, gdy post
zostanie zatwierdzony albo odesłany do poprawy — od razu.

## Co było nie tak

Powiadomienia istniały (`social_post_transition`), ale szły przez kolejkę powiadomień biznesowych, która doręcza tylko
w godzinach 08:00–15:00 (`enqueue_crm_business_notification`, migracja 20260901130000). Post wysłany do akceptacji
o 15:30 dawał powiadomienie dopiero następnego dnia o 8:00; „Post do poprawy” wysłany po 15:00 docierał do autora rano,
choć ten zdążył już post poprawić i wysłać ponownie.

## Jak działa

- **Od razu, o każdej porze**: „Post do akceptacji” (akceptujący marki — `social_approver_user_ids`, bez osoby wysyłającej)
  i „Post zatwierdzony” / „Post do poprawy” (autor, gdy akceptuje ktoś inny). Także push na telefon. Pozostałe powiadomienia
  biznesowe — dalej w oknie 08:00–15:00. Lista rodzajów „od razu”: `private.crm_notification_is_immediate`.
- Wyłącznik w profilu („Posty: akceptacja i publikacja”) działa jak dotąd.
- **Bez nieaktualnych powiadomień** (wyzwalacz `social_posts_review_notifications` przy zmianie statusu posta):
  - post zatwierdzony, odesłany do poprawy, przywrócony do szkicu albo anulowany — „Post do akceptacji” tego posta
    przeczytane u wszystkich akceptujących (kto inny już się nim zajął);
  - post wysłany ponownie do akceptacji — wcześniejsze „Post do akceptacji” i „zatwierdzony / do poprawy” autora przeczytane;
  - takie powiadomienia czekające jeszcze w kolejce — pominięte (zostają w kolejce z adnotacją, bez doręczenia).
- Treść bez zmian: tytuł posta i termin publikacji, autor albo akceptujący, przy poprawkach — co poprawić; kliknięcie otwiera
  post (`/crm/marketing/social?post=…`) w CRM, na Macu i w telefonie.

## Migracja

`20261216090000_social_review_notifications_now.sql`: zmiana `enqueue_crm_business_notification` (podmiana dwóch fragmentów
bieżącej definicji — migracja przerywa się, gdy definicja wygląda inaczej), indeks `notifications_social_post_idx`,
wyzwalacz, jednorazowo: kolejka (aktualne doręczone, nieaktualne pominięte) i oznaczenie nieaktualnych doręczonych jako
przeczytane. Można uruchomić ponownie bez skutków ubocznych.
