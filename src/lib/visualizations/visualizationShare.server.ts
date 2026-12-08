import 'server-only';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { brandOf, type ShareBrand } from '@/lib/materials/materialSharePublic.server';
import { VISUALIZATION_BUCKET, sceneSeats, type SceneCatalogItem, type VisualizationScene } from '@/lib/CRM/visualizations/visualizationScene';
import { visualizationShowcase } from '@/lib/native/visualizations';
import type { VisualizationPlan } from '@/components/crm/visualizations/visualizationsApi';

/*
 * Link dla klienta (`/wizualizacja/<token>`, etap 5 wizualizatora): scena w 3D z zapisanej wersji (od u406 — ten sam widok co
 * w edytorze, tylko do oglądania: obracanie, przesuwanie, przybliżanie, widoki z góry, z przodu i z boku, warstwy), a gdy
 * przeliczenie odpowiada zapisanej scenie — także widoki z wizualizatora (obrót dookoła, scena z widowni, całość z góry,
 * rzut) i model USDZ do rozszerzonej rzeczywistości na iPhonie. Nieaktualnych widoków link nie pokazuje (do u406 klient
 * widział widoki z ostatniego udanego przeliczenia, choć scena była już inna). Marka firmy z oferty. Klucz serwisowy —
 * odbiorca nie ma konta; token to 32 losowe bajty (base64url), inne adresy dają 404. Adresy plików są podpisane na godzinę
 * (strona odświeża je przy każdym wejściu). Od u410 widoki i rzut tylko w kopiach ze znakiem wodnym (`<klucz>_znak`: adres
 * strony i logo marki na całym obrazie) — czystych obrazów link nie podaje; przeliczenie sprzed u410 — bez widoków (scena 3D
 * na żywo zostaje, z nakładką znaku).
 */

const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const TTL = 3600;

/** Scena do widoku 3D na stronie linku — dane jak w edytorze (bez stanów magazynu i poboru prądu). */
export interface SharedScene {
  scene: VisualizationScene;
  plan: VisualizationPlan | null;
  parts: string[];
  catalog: Record<string, SceneCatalogItem>;
  graphics: Record<string, string>;
  /** Wideo na ekranach (u422): ścieżka → podpisany adres. */
  videos: Record<string, string>;
}

export interface SharedVisualization {
  name: string;
  locationName: string | null;
  updatedAt: string | null;
  seats: number;
  tables: number;
  /** Widoki z wizualizatora ze znakiem wodnym — tylko gdy przeliczenie odpowiada zapisanej scenie (inaczej puste). */
  turntable: string[];
  views: { key: string; label: string; url: string }[];
  usdz: string | null;
  live: SharedScene;
  brand: ShareBrand;
  /** Znak wodny na scenie 3D: adres strony marki (bez „https://”) i logo. */
  watermark: { text: string; logoUrl: string | null };
}

export async function sharedVisualization(token: string): Promise<SharedVisualization | null> {
  if (!TOKEN.test(token)) return null;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('visualizations')
    .select('id,name,scene,build,plan_id,parts,revision,built_revision,updated_at,locations:location_id(name),offers:offer_id(my_company_id)')
    .eq('share_token', token).maybeSingle();
  if (error || !data) return null;
  const row = data as Record<string, any>;
  const upToDate = row.built_revision != null && row.built_revision === row.revision;
  const files = (upToDate ? row.build?.files || {} : {}) as Record<string, string>;
  // Podpisane adresy tylko plików dla klienta (obrazy ze znakiem wodnym i model AR).
  const shown = [...Array.from({ length: 8 }, (_, k) => `obrot_${k}_znak`), 'widok_scena_znak', 'widok_calosc_znak', 'rzut_png_znak', 'scena_usdz'];
  const paths = shown.map((key) => files[key]).filter((path): path is string => !!path);
  const [signed, live] = await Promise.all([
    paths.length ? admin.storage.from(VISUALIZATION_BUCKET).createSignedUrls(paths, TTL).then((r) => r.data) : Promise.resolve(null),
    visualizationShowcase(admin, row),
  ]);
  const url = (key: string) => {
    const path = files[key];
    return path ? signed?.find((entry) => entry.path === path)?.signedUrl || null : null;
  };
  let companyId = row.offers?.my_company_id as string | null | undefined;
  if (!companyId) {
    const { data: company } = await admin.from('my_companies').select('id').eq('is_default', true).maybeSingle();
    companyId = (company as { id?: string } | null)?.id ?? null;
  }
  const brand: ShareBrand = companyId ? await brandOf(admin, companyId) : {
    name: 'Mavinci', email: null, phone: null, website: null, logoUrl: null, accent: '#d3bb73', headingFontFamily: null, headingFontUrl: null,
  };
  const turntable = Array.from({ length: 8 }, (_, k) => url(`obrot_${k}_znak`)).filter((u): u is string => !!u);
  const views: { key: string; label: string; url: string }[] = [];
  for (const [key, label] of [['widok_scena', 'Scena z widowni'], ['widok_calosc', 'Cała sala'], ['rzut_png', 'Rzut z góry']]) {
    const link = url(`${key}_znak`);
    if (link) views.push({ key, label, url: link });
  }
  const site = (brand.website || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '').trim().slice(0, 60);
  const { seats, tables } = sceneSeats(live.scene);
  return {
    name: String(row.name || 'Wizualizacja'),
    locationName: row.locations?.name ?? null,
    updatedAt: row.updated_at ?? null,
    seats, tables, turntable, views, usdz: url('scena_usdz'), live, brand,
    watermark: { text: site || 'www.mavinci.pl', logoUrl: brand.logoUrl },
  };
}
