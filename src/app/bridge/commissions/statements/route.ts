import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server.app';
import { commissionStatementParams, parseCommissionStatement } from '@/lib/CRM/events/commissionStatements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Rozliczenie prowizji (u498): zaznaczone prowizje osoby jednym zapisem — potrącenia, wypłaty i zestawienie z wyliczeniem
 * (`save_commission_statement`, jedna transakcja). Ponowienie z tym samym `id` nie zapisze drugi raz. Opis:
 * docs/commission-statements.md.
 */

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return fail('Niedozwolone źródło żądania.', 403);
    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('Nieprawidłowe dane rozliczenia.');
      body = parsed;
    } catch { return fail('Nieprawidłowe dane rozliczenia.'); }
    const checked = commissionStatementParams(body);
    if (!checked.ok) return fail(checked.error);
    const client = createSupabaseServerClient(cookies());
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) return fail('Zaloguj się ponownie.', 401);
    const { data, error } = await client.rpc('save_commission_statement', checked.params);
    if (error) {
      if (['PGRST202', '42883', '42P01', '42703'].includes(error.code || '')) {
        return fail('Rozliczenia prowizji wymagają aktualizacji bazy danych (migracja 20261215100000).', 503);
      }
      if (error.code === '42501') return fail(error.message || 'Nie masz uprawnień do rozliczania prowizji.', 403);
      if (['P0001', '22023', '22P02', '40001', '23505', '23514'].includes(error.code || '')) {
        return fail(error.message || 'Dane zmieniły się. Odśwież prowizje.', 409);
      }
      console.error('Commission statement database error:', error.code);
      return fail('Nie udało się potwierdzić zapisu rozliczenia. Ponów — ten sam identyfikator nie zapisze go drugi raz.', 500);
    }
    const result = (data || {}) as Record<string, unknown>;
    const statement = parseCommissionStatement(result.statement);
    if (result.ok !== true || !statement) return fail('Brak potwierdzenia zapisu rozliczenia. Ponów — nie zapisze się drugi raz.', 500);
    return NextResponse.json({ ok: true, duplicate: result.duplicate === true, statement }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return fail('Nie udało się potwierdzić zapisu rozliczenia. Ponów — ten sam identyfikator nie zapisze go drugi raz.', 500);
  }
}
