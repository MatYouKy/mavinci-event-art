import 'server-only';
import { createHash } from 'node:crypto';
import type { NativeContext } from '@/lib/native/auth';
import { renderHtmlToImage, renderHtmlToImages } from '@/lib/print/pdfRenderer.server';
import {
  brandbookPublicUrl, check, downloadSocialFile, fail, fetchPublicStorageFile, isUuid, pngSize, removeSocialFiles, text,
  uploadSocialFile, type Row,
} from './socialCommon.server';
import {
  buildSocialGraphicHtml, parseHexColor, parseSocialTemplateSettings, socialLayoutGuides, type SocialTemplateSettings,
} from './socialGraphic';
import {
  SOCIAL_FORMATS, SOCIAL_GRAPHIC_STYLE_LIST, formatSlug, isSocialGraphicStyle, type SocialCrop, type SocialFormat,
  type SocialGraphicStyle, type SocialStoryLogoOption, type SocialStoryText,
} from './socialShared';
import { socialCanvasTiles, socialLayoutFrame, type SocialLayoutDefinition } from './socialLayout';

/*
 * Szablon grafiki marki (`social_brand_templates`) — wyłącznie odwołania do księgi znaku (logo, fonty, kolory) i liczby
 * układu. Gotowość szablonu, dane do podglądu na żywo w CRM (publiczne adresy plików księgi znaku), skrót danych renderu
 * i render grafiki (Chromium na serwerze → JPEG w `social-media/<marka>/posts/<post>/`), wspólny dla web, Maca i telefonu.
 * Domyślny styl grafik marki (`settings.defaultStyle`) dostają nowe posty; styl i napis nad tytułem są w wariancie posta.
 */

/** Zmiana wyglądu grafik (np. nowy układ HTML) — podnieś, żeby istniejące grafiki uznać za nieaktualne. */
const RENDER_VERSION = 1;

export type BrandColor = { id: string; label: string; hex: string };
export type BrandFont = { id: string; label: string; family: string; url: string | null };
export type BrandLogo = { id: string; label: string; variant: string; url: string };

export type LoadedTemplate = {
  id: string;
  companyId: string;
  name: string;
  isDefault: boolean;
  updatedAt: string;
  settings: SocialTemplateSettings;
  /** Styl nowych postów (ustawienia szablonu) — nie wpływa na grafiki istniejących postów. */
  defaultStyle: SocialGraphicStyle;
  logo: BrandLogo | null;
  /** Wszystkie logo z księgi znaku marki (z plikiem) — logo w napisach relacji (u509). */
  logos: BrandLogo[];
  titleFont: BrandFont | null;
  captionFont: BrandFont | null;
  overlay: BrandColor | null;
  accent: BrandColor | null;
  textColor: BrandColor | null;
  problems: string[];
};

const TEMPLATE_FIELDS = 'id, company_id, name, is_default, updated_at, settings, logo_id, title_font_id, caption_font_id, overlay_color_id, accent_color_id, text_color_id';

function brandColor(row: Row | undefined): BrandColor | null {
  if (!row) return null;
  const rgb = parseHexColor(row.hex);
  if (!rgb) return null;
  return { id: String(row.id), label: text(row.label), hex: `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}` };
}

function brandFont(row: Row | undefined): BrandFont | null {
  if (!row) return null;
  return {
    id: String(row.id),
    label: text(row.label),
    family: text(row.family),
    url: brandbookPublicUrl(row.storage_path) || (/^https?:\/\//i.test(text(row.file_url)) ? text(row.file_url) : null),
  };
}

/** Szablony marki z danymi księgi znaku (domyślny pierwszy). */
export async function loadTemplates(ctx: NativeContext, companyId: string, onlyId?: string): Promise<LoadedTemplate[]> {
  let query = ctx.supabase.from('social_brand_templates').select(TEMPLATE_FIELDS).eq('company_id', companyId);
  if (onlyId) query = query.eq('id', onlyId);
  const { data, error } = await query.order('is_default', { ascending: false }).order('name');
  check(error, 'Nie udało się pobrać szablonów grafik.');
  const rows = (data || []) as Row[];
  if (!rows.length) return [];
  const [logos, fonts, colors] = await Promise.all([
    ctx.supabase.from('company_brandbook_logos').select('id, label, url, variant').eq('company_id', companyId),
    ctx.supabase.from('company_brandbook_fonts').select('id, label, family, storage_path, file_url').eq('company_id', companyId),
    ctx.supabase.from('company_brandbook_colors').select('id, label, hex').eq('company_id', companyId),
  ]);
  const byId = (list: Row[] | null) => new Map((list || []).map((row) => [String(row.id), row]));
  const logoRows = byId(logos.data as Row[] | null);
  const fontRows = byId(fonts.data as Row[] | null);
  const colorRows = byId(colors.data as Row[] | null);
  const allLogos = ((logos.data || []) as Row[]).map((row): BrandLogo | null => {
    const url = brandbookPublicUrl(row.url);
    return url ? { id: String(row.id), label: text(row.label), variant: text(row.variant), url } : null;
  }).filter((item): item is BrandLogo => Boolean(item)).sort((a, b) => (a.label || a.variant).localeCompare(b.label || b.variant, 'pl'));
  return rows.map((row) => {
    const logoRow = logoRows.get(text(row.logo_id));
    const logoUrl = logoRow ? brandbookPublicUrl(logoRow.url) : null;
    const template: LoadedTemplate = {
      id: String(row.id),
      companyId: String(row.company_id),
      name: text(row.name) || 'Szablon marki',
      isDefault: row.is_default === true,
      updatedAt: text(row.updated_at),
      settings: parseSocialTemplateSettings(row.settings),
      defaultStyle: templateDefaultStyle(row.settings),
      logo: logoRow && logoUrl ? { id: String(logoRow.id), label: text(logoRow.label), variant: text(logoRow.variant), url: logoUrl } : null,
      logos: allLogos,
      titleFont: brandFont(fontRows.get(text(row.title_font_id))),
      captionFont: brandFont(fontRows.get(text(row.caption_font_id))),
      overlay: brandColor(colorRows.get(text(row.overlay_color_id))),
      accent: brandColor(colorRows.get(text(row.accent_color_id))),
      textColor: brandColor(colorRows.get(text(row.text_color_id))),
      problems: [],
    };
    template.problems = templateProblems(template);
    return template;
  });
}

/** Domyślny styl grafik z ustawień szablonu (`settings.defaultStyle`). */
export function templateDefaultStyle(settings: unknown): SocialGraphicStyle {
  const value = settings && typeof settings === 'object' && !Array.isArray(settings) ? (settings as Row).defaultStyle : null;
  return isSocialGraphicStyle(value) ? value : 'classic';
}

function templateProblems(template: LoadedTemplate): string[] {
  const problems: string[] = [];
  if (!template.logo) problems.push('Wybierz logo z księgi znaku.');
  if (!template.titleFont?.url) problems.push('Font tytułu musi mieć plik w księdze znaku — wtedy grafika jest identyczna w CRM, na Macu i w telefonie.');
  if (!template.captionFont?.url) problems.push('Font podpisu musi mieć plik w księdze znaku.');
  if (!template.overlay) problems.push('Wybierz kolor przyciemnienia z księgi znaku.');
  if (!template.accent) problems.push('Wybierz kolor akcentu (kreska i podpis) z księgi znaku.');
  if (!template.textColor) problems.push('Wybierz kolor tytułu z księgi znaku.');
  return problems;
}

// Pliki księgi znaku (logo, fonty) w pamięci serwera — 15 min; zmiana pliku w księdze znaku zmienia adres.
const ASSET_TTL_MS = 15 * 60_000;
const brandFiles = new Map<string, { bytes: Buffer; contentType: string; at: number }>();

async function brandFile(url: string, maxBytes: number) {
  const cached = brandFiles.get(url);
  if (cached && Date.now() - cached.at < ASSET_TTL_MS) return cached;
  try {
    const file = await fetchPublicStorageFile(url, maxBytes);
    const entry = { ...file, at: Date.now() };
    brandFiles.set(url, entry);
    if (brandFiles.size > 40) brandFiles.delete(brandFiles.keys().next().value as string);
    return entry;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

const fontMime = (url: string) => {
  const ext = (/\.([a-z0-9]+)(?:[?#].*)?$/i.exec(url)?.[1] || '').toLowerCase();
  return ext === 'otf' ? 'font/otf' : ext === 'woff2' ? 'font/woff2' : ext === 'woff' ? 'font/woff' : 'font/ttf';
};

/** Proporcje logo (szerokość / wysokość) — nakładka edytora kadru. */
async function logoAspect(template: LoadedTemplate): Promise<number | null> {
  return template.logo ? fileAspect(template.logo.url) : null;
}

/** Proporcje pliku PNG z księgi znaku (inny format albo błąd — `null`). */
async function fileAspect(url: string): Promise<number | null> {
  try {
    const size = pngSize((await brandFile(url, 8_000_000)).bytes);
    return size ? size.width / size.height : null;
  } catch {
    return null;
  }
}

/** Logo marki do napisów relacji (u509) — najwyżej 12, z proporcjami (podgląd w aplikacjach). */
async function storyLogoOptions(template: LoadedTemplate): Promise<SocialStoryLogoOption[]> {
  const list = template.logos.slice(0, 12);
  const aspects = await Promise.all(list.map((logo) => fileAspect(logo.url)));
  return list.map((logo, index) => ({ id: logo.id, label: logo.label || logo.variant || 'Logo', variant: logo.variant, src: logo.url, aspect: aspects[index] }));
}

/** Logo z księgi znaku użyte w napisach (identyfikator → adres pliku); nieznane logo — pomijane. */
function storyLogoRefs(template: LoadedTemplate, texts: SocialStoryText[] | undefined): Array<[string, string]> {
  const ids = Array.from(new Set((texts || []).map((item) => item.logo).filter((id): id is string => Boolean(id))));
  return ids.map((id) => [id, template.logos.find((logo) => logo.id === id)?.url || ''] as [string, string]).filter(([, url]) => Boolean(url));
}

/** Pliki logo z napisów jako `data:` (render bez sieci). */
async function storyLogoSources(template: LoadedTemplate, texts: SocialStoryText[] | undefined): Promise<Record<string, string>> {
  const refs = storyLogoRefs(template, texts);
  const files = await Promise.all(refs.map(([, url]) => brandFile(url, 8_000_000).catch(() => null)));
  const result: Record<string, string> = {};
  refs.forEach(([id], index) => {
    const file = files[index];
    if (!file) return;
    const type = pngSize(file.bytes) ? 'image/png' : file.contentType.startsWith('image/') ? file.contentType : 'image/png';
    result[id] = `data:${type};base64,${file.bytes.toString('base64')}`;
  });
  return result;
}

export type SocialTemplateDTO = {
  id: string;
  name: string;
  isDefault: boolean;
  ready: boolean;
  problems: string[];
  logoId: string | null;
  titleFontId: string | null;
  captionFontId: string | null;
  overlayColorId: string | null;
  accentColorId: string | null;
  textColorId: string | null;
  colors: { overlay: string | null; accent: string | null; text: string | null };
  logoUrl: string | null;
  titleFontLabel: string;
  captionFontLabel: string;
  defaultStyle: SocialGraphicStyle;
  updatedAt: string;
};

export function templateDTO(template: LoadedTemplate): SocialTemplateDTO {
  return {
    id: template.id,
    name: template.name,
    isDefault: template.isDefault,
    ready: template.problems.length === 0,
    problems: template.problems,
    logoId: template.logo?.id || null,
    titleFontId: template.titleFont?.id || null,
    captionFontId: template.captionFont?.id || null,
    overlayColorId: template.overlay?.id || null,
    accentColorId: template.accent?.id || null,
    textColorId: template.textColor?.id || null,
    colors: { overlay: template.overlay?.hex || null, accent: template.accent?.hex || null, text: template.textColor?.hex || null },
    logoUrl: template.logo?.url || null,
    titleFontLabel: template.titleFont ? template.titleFont.label || template.titleFont.family : '',
    captionFontLabel: template.captionFont ? template.captionFont.label || template.captionFont.family : '',
    defaultStyle: template.defaultStyle,
    updatedAt: template.updatedAt,
  };
}

/** Dane do podglądu na żywo (CRM — ramka z tym samym HTML) i nakładki edytora kadru (Mac, CRM). */
export type SocialGraphicSpec = {
  templateId: string;
  ready: boolean;
  logo: { src: string; aspect: number | null } | null;
  titleFont: { family: string; src: string | null };
  captionFont: { family: string; src: string | null };
  colors: { overlay: string; accent: string; text: string };
  settings: SocialTemplateSettings;
  /** Strefy stylu „Klasyczny” (starsze wersje aplikacji). */
  guides: Record<SocialFormat, ReturnType<typeof socialLayoutGuides>>;
  /** Strefy każdego stylu grafiki — nakładka edytora kadru (Mac, CRM). */
  styleGuides: Record<SocialGraphicStyle, Record<SocialFormat, ReturnType<typeof socialLayoutGuides>>>;
  defaultStyle: SocialGraphicStyle;
  /** Logo z księgi znaku do napisów relacji (u509). */
  logos: SocialStoryLogoOption[];
};

export async function graphicSpec(template: LoadedTemplate): Promise<SocialGraphicSpec> {
  const [aspect, logos] = await Promise.all([logoAspect(template), storyLogoOptions(template)]);
  return {
    templateId: template.id,
    ready: template.problems.length === 0,
    logo: template.logo ? { src: template.logo.url, aspect } : null,
    titleFont: { family: template.titleFont?.family || '', src: template.titleFont?.url || null },
    captionFont: { family: template.captionFont?.family || '', src: template.captionFont?.url || null },
    colors: {
      overlay: template.overlay?.hex || '',
      accent: template.accent?.hex || '',
      text: template.textColor?.hex || '',
    },
    settings: template.settings,
    guides: Object.fromEntries(SOCIAL_FORMATS.map((format) => [format, socialLayoutGuides(template.settings, format, aspect)])) as SocialGraphicSpec['guides'],
    styleGuides: Object.fromEntries(SOCIAL_GRAPHIC_STYLE_LIST.map((style) => [style, Object.fromEntries(SOCIAL_FORMATS.map((format) => [
      format, socialLayoutGuides(template.settings, format, aspect, style),
    ]))])) as SocialGraphicSpec['styleGuides'],
    defaultStyle: template.defaultStyle,
    logos,
  };
}

export type RenderSource = {
  format: SocialFormat;
  workPath: string;
  crop: SocialCrop;
  headline: string;
  subline: string;
  style: SocialGraphicStyle;
  kicker: string;
  /** Układ jako dane (zamiast stylu) i zdjęcia kolażu: indeks = numer miejsca 1–3 (miejsce 0 — `workPath`). */
  layout?: SocialLayoutDefinition | null;
  slots?: Array<{ workPath: string; crop: SocialCrop } | null>;
  /** Napisy na relacji (u508). */
  texts?: SocialStoryText[];
};

const roundCrop = (crop: SocialCrop) => [crop.x, crop.y, crop.w, crop.h].map((value) => Math.round(value * 10000) / 10000);

/**
 * Skrót danych renderu: zmiana szablonu, księgi znaku, zdjęcia, kadru, tekstów albo stylu → grafika nieaktualna.
 * Styl „Klasyczny” bez napisu nad tytułem daje ten sam skrót co przed wprowadzeniem stylów (istniejące grafiki aktualne).
 */
export function renderHash(template: LoadedTemplate, source: RenderSource): string {
  const payload = JSON.stringify({
    v: RENDER_VERSION,
    template: template.id,
    settings: template.settings,
    logo: template.logo?.url || null,
    titleFont: template.titleFont?.url || null,
    captionFont: template.captionFont?.url || null,
    colors: [template.overlay?.hex, template.accent?.hex, template.textColor?.hex],
    format: source.format,
    photo: source.workPath,
    crop: roundCrop(source.crop),
    headline: source.headline.trim(),
    subline: source.subline.trim(),
    ...(source.style !== 'classic' ? { style: source.style } : {}),
    ...(source.kicker.trim() ? { kicker: source.kicker.trim() } : {}),
    // Układ jako dane: definicja i zdjęcia kolażu (bez układu — skrót jak dotąd).
    ...(source.layout ? {
      layout: source.layout,
      slots: (source.slots || []).map((slot) => (slot ? [slot.workPath, roundCrop(slot.crop)] : null)),
    } : {}),
    // Napisy na relacji (u508) — bez napisów skrót jak dotąd (istniejące grafiki aktualne); logo w napisach (u509) — także
    // adres pliku (nowy plik w księdze znaku → nowa grafika).
    ...(source.texts?.length ? { texts: source.texts } : {}),
    ...(storyLogoRefs(template, source.texts).length ? { storyLogos: storyLogoRefs(template, source.texts) } : {}),
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, 32);
}

/** Logo i fonty szablonu jako `data:` (render bez sieci) — wspólne dla grafiki i warstwy podglądu na żywo. */
async function brandAssets(template: LoadedTemplate) {
  if (template.problems.length) fail(`Szablon „${template.name}” nie jest gotowy: ${template.problems.join(' ')}`, 422);
  const [logo, titleFont, captionFont] = await Promise.all([
    brandFile(template.logo!.url, 8_000_000),
    brandFile(template.titleFont!.url!, 6_000_000),
    brandFile(template.captionFont!.url!, 6_000_000),
  ]);
  const logoType = pngSize(logo.bytes) ? 'image/png' : logo.contentType.startsWith('image/') ? logo.contentType : 'image/png';
  return {
    logo: { src: `data:${logoType};base64,${logo.bytes.toString('base64')}` },
    titleFont: { family: template.titleFont!.family, src: `data:${fontMime(template.titleFont!.url!)};base64,${titleFont.bytes.toString('base64')}` },
    captionFont: { family: template.captionFont!.family, src: `data:${fontMime(template.captionFont!.url!)};base64,${captionFont.bytes.toString('base64')}` },
    colors: { overlay: template.overlay!.hex, accent: template.accent!.hex, text: template.textColor!.hex },
    settings: template.settings,
  };
}

/** HTML grafiki z danymi osadzonymi jako `data:` (render bez sieci): szablon marki, zdjęcia (z kolażem), teksty, układ. */
async function graphicHtml(ctx: NativeContext, template: LoadedTemplate, source: RenderSource): Promise<string> {
  const slotSources = source.layout ? source.slots || [] : [];
  const [brand, storyLogos, photo, ...slotPhotos] = await Promise.all([
    brandAssets(template),
    storyLogoSources(template, source.texts),
    downloadSocialFile(ctx.supabase, source.workPath),
    ...slotSources.map((slot) => (slot ? downloadSocialFile(ctx.supabase, slot.workPath) : Promise.resolve(null))),
  ]);
  const html = buildSocialGraphicHtml({
    format: source.format,
    photo: { src: `data:image/jpeg;base64,${photo.toString('base64')}`, crop: source.crop },
    ...brand,
    headline: source.headline,
    subline: source.subline,
    style: source.style,
    kicker: source.kicker,
    layout: source.layout || null,
    photos: slotSources.map((slot, index) => {
      const bytes = slotPhotos[index];
      return slot && bytes ? { src: `data:image/jpeg;base64,${bytes.toString('base64')}`, crop: slot.crop } : null;
    }),
    texts: source.texts || [],
    storyLogos,
  });
  return html;
}

/** Grafika w formacie (JPEG). */
export async function renderGraphic(ctx: NativeContext, template: LoadedTemplate, source: RenderSource): Promise<Buffer> {
  const html = await graphicHtml(ctx, template, source);
  const { width, height } = socialLayoutFrame(source.layout || null, source.format);
  try {
    return await renderHtmlToImage(html, { width, height, type: 'jpeg', quality: 92 });
  } catch (error) {
    console.error('[social-render]', error);
    fail('Nie udało się wygenerować grafiki. Spróbuj ponownie za chwilę.', 502);
  }
}

/**
 * Warstwa grafiki bez zdjęcia (przyciemnienia, ramy, passe-partout, kinowe pasy, logo i teksty) — PNG z przezroczystym tłem w wymiarach
 * formatu. Podgląd kadru na żywo na Macu: zdjęcie w bieżącym kadrze + ta warstwa (ten sam HTML i Chromium co render),
 * więc podgląd wygląda jak grafika po zapisie. Zmiana kadru nie wymaga nowej warstwy — tylko zmiana tekstów, szablonu
 * albo formatu. Ostatnie warstwy są w pamięci serwera (10 min).
 */
const overlayCache = new Map<string, { bytes: Buffer; at: number }>();
const OVERLAY_TTL_MS = 10 * 60_000;

export async function renderOverlay(
  template: LoadedTemplate,
  input: {
    format: SocialFormat; headline: string; subline: string; style: SocialGraphicStyle; kicker: string; layout?: SocialLayoutDefinition | null;
    /** Napisy na relacji (u508) — także w warstwie podglądu na Macu i w edytorze napisów na telefonie. */
    texts?: SocialStoryText[];
    /** Miniatura (u509, wybór kompozycji na telefonie) — warstwa w ćwierci rozdzielczości. */
    thumb?: boolean;
  },
): Promise<Buffer> {
  const key = JSON.stringify([RENDER_VERSION, template.id, template.updatedAt, template.settings, template.logo?.url, template.titleFont?.url,
    template.captionFont?.url, template.overlay?.hex, template.accent?.hex, template.textColor?.hex, input.format, input.headline, input.subline,
    input.style, input.kicker, input.layout || null, input.texts || [], storyLogoRefs(template, input.texts), input.thumb === true]);
  const cached = overlayCache.get(key);
  if (cached && Date.now() - cached.at < OVERLAY_TTL_MS) return cached.bytes;
  const [brand, storyLogos] = await Promise.all([brandAssets(template), storyLogoSources(template, input.texts)]);
  const html = buildSocialGraphicHtml({
    format: input.format,
    photo: null,
    ...brand,
    headline: input.headline,
    subline: input.subline,
    style: input.style,
    kicker: input.kicker,
    layout: input.layout || null,
    texts: input.texts || [],
    storyLogos,
    transparent: true,
  });
  // Duża grafika (siatka, panorama) — warstwa w połowie rozdzielczości (podgląd na Macu, mniej danych); miniatura — w ćwierci.
  const { width, height } = socialLayoutFrame(input.layout || null, input.format);
  let bytes: Buffer;
  try {
    bytes = await renderHtmlToImage(html, { width, height, type: 'png', transparent: true, scale: input.thumb ? 0.25 : input.layout?.canvas ? 0.5 : 1 });
  } catch (error) {
    console.error('[social-overlay]', error);
    fail('Nie udało się przygotować podglądu grafiki. Spróbuj ponownie za chwilę.', 502);
  }
  overlayCache.set(key, { bytes, at: Date.now() });
  if (overlayCache.size > 60) overlayCache.delete(overlayCache.keys().next().value as string);
  return bytes;
}

/**
 * Render grafiki wariantu posta i zapis: `<marka>/posts/<post>/<format>-<skrót>.jpg`, wpis w `social_post_variants`
 * (ścieżka, skrót, czas), usunięcie poprzedniego pliku. Grafika aktualna (ten sam skrót) — bez renderu.
 */
export async function renderVariant(
  ctx: NativeContext,
  post: { id: string; companyId: string },
  template: LoadedTemplate,
  variant: { id: string; renderedPath: string | null; renderHash: string | null },
  source: RenderSource,
  /** Zdjęcie karuzeli: wiersz `social_post_slides` i plik `slide-<n>-<format>-<skrót>.jpg` (okładka — warianty). */
  slide?: { position: number },
): Promise<{ path: string; hash: string; rendered: boolean }> {
  const hash = renderHash(template, source);
  if (variant.renderHash === hash && variant.renderedPath) return { path: variant.renderedPath, hash, rendered: false };
  const bytes = await renderGraphic(ctx, template, source);
  const prefix = slide ? `slide-${slide.position}-` : '';
  const path = `${post.companyId}/posts/${post.id}/${prefix}${formatSlug(source.format)}-${hash.slice(0, 16)}.jpg`;
  await uploadSocialFile(ctx.supabase, path, bytes, 'image/jpeg');
  const { error } = await ctx.supabase.from(slide ? 'social_post_slides' : 'social_post_variants')
    .update({ rendered_path: path, render_hash: hash, rendered_at: new Date().toISOString() })
    .eq('id', variant.id);
  check(error, 'Nie udało się zapisać grafiki posta.');
  if (variant.renderedPath && variant.renderedPath !== path) await removeSocialFiles(ctx.supabase, [variant.renderedPath]);
  return { path, hash, rendered: true };
}

/** Kafelek dużej grafiki zapisany w `social_post_tiles`. */
export type RenderedTile = { id: string; position: number; renderedPath: string | null; renderHash: string | null };

/**
 * Duża grafika posta (siatka profilu, panorama): jeden render strony i wycinki kafelków 4:5 —
 * `<marka>/posts/<post>/tile-<nn>-<skrót>.jpg`, wiersze `social_post_tiles`, w wariancie 4:5 ścieżka pierwszego kafelka
 * (miniatury w kalendarzu i listach). Aktualne kafelki (ten sam skrót) — bez renderu. Stare pliki są usuwane.
 */
export async function renderCanvas(
  ctx: NativeContext,
  post: { id: string; companyId: string },
  template: LoadedTemplate,
  variant: { id: string; renderedPath: string | null; renderHash: string | null },
  source: RenderSource,
  current: RenderedTile[],
): Promise<{ hash: string; rendered: boolean }> {
  const canvas = source.layout?.canvas;
  if (!canvas) fail('To nie jest siatka ani panorama.', 400);
  const hash = renderHash(template, source);
  const tiles = socialCanvasTiles(canvas);
  const complete = variant.renderHash === hash && Boolean(variant.renderedPath) && current.length === tiles.length
    && tiles.every((tile) => current.some((item) => item.position === tile.position && item.renderHash === hash && item.renderedPath));
  if (complete) return { hash, rendered: false };
  const html = await graphicHtml(ctx, template, source);
  const { width, height } = socialLayoutFrame(source.layout || null, source.format);
  let images: Buffer[];
  try {
    images = await renderHtmlToImages(html, { width, height, clips: tiles.map((tile) => ({ x: tile.x, y: tile.y, width: tile.width, height: tile.height })), quality: 92 });
  } catch (error) {
    console.error('[social-render-canvas]', error);
    fail('Nie udało się wygenerować kafelków. Spróbuj ponownie za chwilę.', 502);
  }
  const paths = tiles.map((tile) => `${post.companyId}/posts/${post.id}/tile-${String(tile.position).padStart(2, '0')}-${hash.slice(0, 16)}.jpg`);
  for (const [index, bytes] of images.entries()) await uploadSocialFile(ctx.supabase, paths[index], bytes, 'image/jpeg');
  const now = new Date().toISOString();
  const { error: tileError } = await ctx.supabase.from('social_post_tiles').upsert(
    tiles.map((tile, index) => ({ post_id: post.id, position: tile.position, rendered_path: paths[index], render_hash: hash, rendered_at: now })),
    { onConflict: 'post_id,position' },
  );
  check(tileError, 'Nie udało się zapisać kafelków.');
  const extra = current.filter((item) => item.position > tiles.length);
  if (extra.length) {
    const { error } = await ctx.supabase.from('social_post_tiles').delete().in('id', extra.map((item) => item.id));
    check(error, 'Nie udało się usunąć starych kafelków.');
  }
  const { error } = await ctx.supabase.from('social_post_variants')
    .update({ rendered_path: paths[0], render_hash: hash, rendered_at: now }).eq('id', variant.id);
  check(error, 'Nie udało się zapisać grafiki posta.');
  const stale = [...current.map((item) => item.renderedPath), variant.renderedPath].filter((path): path is string => Boolean(path) && !paths.includes(path as string));
  if (stale.length) await removeSocialFiles(ctx.supabase, Array.from(new Set(stale)));
  return { hash, rendered: true };
}

/** Szablon posta: wybrany (jeśli istnieje w marce) albo domyślny marki. */
export function pickTemplate(templates: LoadedTemplate[], templateId: unknown): LoadedTemplate | null {
  if (isUuid(templateId)) {
    const chosen = templates.find((template) => template.id === String(templateId).toLowerCase());
    if (chosen) return chosen;
  }
  return templates.find((template) => template.isDefault) || templates[0] || null;
}
