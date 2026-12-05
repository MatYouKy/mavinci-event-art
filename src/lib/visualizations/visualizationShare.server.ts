import 'server-only';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { brandOf, type ShareBrand } from '@/lib/materials/materialSharePublic.server';
import { VISUALIZATION_BUCKET, checkVisualizationScene, sceneSeats } from '@/lib/CRM/visualizations/visualizationScene';

/*
 * Link dla klienta (`/wizualizacja/<token>`, etap 5 wizualizatora): widoki z ostatniego przeliczenia (obrót dookoła, scena
 * z widowni, całość z góry, rzut), model USDZ do rozszerzonej rzeczywistości na iPhonie i marka firmy z oferty. Klucz
 * serwisowy — odbiorca nie ma konta; token to 32 losowe bajty (base64url), inne adresy dają 404. Adresy plików są podpisane
 * na godzinę (strona odświeża je przy każdym wejściu).
 */

const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const TTL = 3600;

export interface SharedVisualization {
  name: string;
  locationName: string | null;
  updatedAt: string | null;
  seats: number;
  tables: number;
  turntable: string[];
  views: { key: string; label: string; url: string }[];
  usdz: string | null;
  brand: ShareBrand;
}

export async function sharedVisualization(token: string): Promise<SharedVisualization | null> {
  if (!TOKEN.test(token)) return null;
  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin.from('visualizations')
    .select('id,name,scene,build,updated_at,locations:location_id(name),offers:offer_id(my_company_id)')
    .eq('share_token', token).maybeSingle();
  if (error || !row) return null;
  const files = ((row as Record<string, any>).build?.files || {}) as Record<string, string>;
  const paths = Object.values(files);
  if (!paths.length) return null;
  const { data: signed } = await admin.storage.from(VISUALIZATION_BUCKET).createSignedUrls(paths, TTL);
  const url = (key: string) => {
    const path = files[key];
    return path ? signed?.find((entry) => entry.path === path)?.signedUrl || null : null;
  };
  let companyId = (row as Record<string, any>).offers?.my_company_id as string | null | undefined;
  if (!companyId) {
    const { data: company } = await admin.from('my_companies').select('id').eq('is_default', true).maybeSingle();
    companyId = (company as { id?: string } | null)?.id ?? null;
  }
  const brand: ShareBrand = companyId ? await brandOf(admin, companyId) : {
    name: 'Mavinci', email: null, phone: null, website: null, logoUrl: null, accent: '#d3bb73', headingFontFamily: null, headingFontUrl: null,
  };
  const turntable = Array.from({ length: 8 }, (_, k) => url(`obrot_${k}`)).filter((u): u is string => !!u);
  const views: { key: string; label: string; url: string }[] = [];
  for (const [key, label] of [['widok_scena', 'Scena z widowni'], ['widok_calosc', 'Cała sala'], ['rzut_png', 'Rzut z góry']]) {
    const link = url(key);
    if (link) views.push({ key, label, url: link });
  }
  const scene = checkVisualizationScene((row as Record<string, any>).scene).scene;
  const { seats, tables } = scene ? sceneSeats(scene) : { seats: 0, tables: 0 };
  return {
    name: String((row as Record<string, any>).name || 'Wizualizacja'),
    locationName: (row as Record<string, any>).locations?.name ?? null,
    updatedAt: (row as Record<string, any>).updated_at ?? null,
    seats, tables, turntable, views, usdz: url('scena_usdz'), brand,
  };
}
