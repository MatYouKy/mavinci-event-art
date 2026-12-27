import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/*
 * Logo z księgi znaku (brandbook) głównej firmy (`my_companies.is_default`) — GET `?variant=vertical|horizontal|icon|default`.
 * Przekierowuje na publiczny plik logo w magazynie `company-logos`, więc zmiana logo w brandbooku zmienia je wszędzie,
 * gdzie się z tego korzysta (ekrany TV: parowanie, zegar, weekly). Bez logowania — logo jest publiczne.
 */
const BUCKET = 'company-logos';
const VARIANTS = new Set(['vertical', 'horizontal', 'icon', 'default', 'monochrome']);

export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get('variant') || 'vertical';
  const variant = VARIANTS.has(requested) ? requested : 'vertical';
  const db = createSupabaseAdminClient();
  const { data: companies } = await db.from('my_companies').select('id, name, is_default').eq('is_active', true);
  const list = (companies || []) as Array<{ id: string; name: string | null; is_default: boolean | null }>;
  const company = list.find((row) => row.is_default) || list.find((row) => /mavinci/i.test(row.name || ''));
  if (!company) return new NextResponse('Brak firmy', { status: 404 });
  const { data: logos } = await db.from('company_brandbook_logos').select('url, variant, is_default, order_index')
    .eq('company_id', company.id).eq('variant', variant).order('is_default', { ascending: false }).order('order_index').limit(1);
  const path = logos?.[0]?.url ? String(logos[0].url) : '';
  if (!path) return new NextResponse('Brak logo w brandbooku', { status: 404 });
  const url = /^https?:\/\//.test(path) ? path : db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'public, max-age=3600' } });
}
