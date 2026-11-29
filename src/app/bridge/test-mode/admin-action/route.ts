import { cookies } from 'next/headers';
import { TEST_MODE_KEY_COOKIE, bearerTestToken, parseTestKey } from '@/lib/testMode/shared';
import { TestModeError, loadTestSession, testModeErrorResponse } from '@/lib/testMode/session.server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Tryb testowy („widok jako”, `docs/test-mode.md`) — czynność administratora, która ma się wykonać naprawdę i jako on sam,
 * mimo że ogląda widok innej osoby: przyjęcie eventu do magazynu ze wskazaniem opiekuna (`accept_warehouse_event_for`).
 * Zapis idzie na administratora sesji testowej („Przyjął: …”) — nie na oglądaną osobę i bez śladu wejścia w jej widok.
 * Sesja: ciasteczko httpOnly (przeglądarka) albo klucz zastępczy (Mac, telefon). Baza sprawdza ponownie, czy sesja jest otwarta
 * i należy do administratora (`private.test_mode_session_admin`).
 *
 * POST { op: 'warehouseCandidates', eventId } → { result: [{ id, name, intake }] }
 * POST { op: 'warehouseAcceptFor', eventId, caretakerId } → { result: { ok, accepted_by_name, caretaker_id, caretaker_name } }
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reply = (body: Record<string, unknown>, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

const sameOrigin = (request: Request) => {
  try {
    const origin = request.headers.get('origin');
    return Boolean(origin) && new URL(origin as string).host === request.headers.get('host');
  } catch {
    return false;
  }
};

export async function POST(request: Request) {
  try {
    const cookieKey = parseTestKey(cookies().get(TEST_MODE_KEY_COOKIE)?.value);
    // Przeglądarka (ciasteczko) — tylko z tej samej strony; Mac i telefon — klucz zastępczy w nagłówku.
    if (cookieKey && !sameOrigin(request)) return reply({ error: 'Nieprawidłowe źródło żądania.' }, 403);
    const key = cookieKey ?? bearerTestToken(request.headers.get('authorization'));
    if (!key) return testModeErrorResponse('Tryb testowy nie jest włączony — odśwież stronę albo wyjdź z trybu.', 401);
    const session = await loadTestSession(key.id, key.secret);
    if (session.kind !== 'employee') return reply({ error: 'Ta czynność jest dostępna w widoku pracownika.' }, 400);

    const text = await request.text();
    if (text.length > 4_096) return reply({ error: 'Nieprawidłowe dane.' }, 400);
    let body: { op?: unknown; eventId?: unknown; caretakerId?: unknown };
    try {
      body = JSON.parse(text || '{}');
    } catch {
      return reply({ error: 'Nieprawidłowe dane.' }, 400);
    }
    const eventId = typeof body.eventId === 'string' && UUID.test(body.eventId) ? body.eventId : null;
    if (!eventId) return reply({ error: 'Nieprawidłowy event.' }, 400);

    const admin = createSupabaseAdminClient();
    if (body.op === 'warehouseCandidates') {
      const { data, error } = await admin.rpc('test_mode_warehouse_intake_candidates', { p_session: session.id, p_event_id: eventId });
      if (error) return reply({ error: error.message || 'Nie udało się wczytać pracowników magazynu.' }, error.code === '42501' ? 403 : 400);
      return reply({ result: data ?? [] });
    }
    if (body.op === 'warehouseAcceptFor') {
      const caretakerId = typeof body.caretakerId === 'string' && UUID.test(body.caretakerId) ? body.caretakerId : null;
      if (!caretakerId) return reply({ error: 'Wybierz pracownika magazynu, który poprowadzi przygotowanie.' }, 400);
      const { data, error } = await admin.rpc('test_mode_accept_warehouse_event_for', {
        p_session: session.id,
        p_event_id: eventId,
        p_caretaker_id: caretakerId,
      });
      if (error) return reply({ error: error.message || 'Nie udało się przyjąć eventu do magazynu.' }, error.code === '42501' ? 403 : 400);
      return reply({ result: data });
    }
    return reply({ error: 'Nieznana czynność.' }, 400);
  } catch (error) {
    if (error instanceof TestModeError) return testModeErrorResponse(error.message, error.status);
    console.error('[test-mode/admin-action]', error);
    return reply({ error: 'Tryb testowy: czynność nie powiodła się.' }, 502);
  }
}
