import 'server-only';
import type { NativeContext } from '@/lib/native/auth';
import { publicStorageUrl } from '@/lib/supabase/projectUrl';
import { check, employeeNames, fail, isUuid, sniffImageType, text, type Row } from '@/lib/social/socialCommon.server';
import { coverImage } from '@/lib/social/socialAppearance.server';
import { portfolioSlug } from '@/lib/portfolio/portfolioShared';
import { regionSlug } from '@/lib/SEO/regions';
import { SITE } from '@/lib/SEO/site';
import { ARTICLE_LIMITS, type ArticleCity, type ArticleItem, type ArticlesHome } from './articlesShared';

/*
 * Marketing → „Poradniki” (strona /poradniki): artykuły dla organizatorów wydarzeń — kopia robocza, publikacja, okładka
 * 1200×630 (publiczny `site-images/articles/`), miasta powiązane (linki do stron ofert w miastach) i asystent AI szkicu
 * (OpenAI marketingu; bez wymyślonych realizacji, klientów i cen). Dostęp — edycja strony (`can_edit_website`), jak Realizacje.
 */

const FIELDS = 'id, slug, title, lead, body, cover_url, cover_alt, city_slugs, status, published_at, updated_at, created_by';
const SITE_BUCKET = 'site-images';
export const ARTICLE_COVER_MAX_BYTES = 15 * 1024 * 1024;

async function requireEditor(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.rpc('can_edit_website');
  if (error || data !== true) fail('Poradniki prowadzi osoba z uprawnieniem do edycji strony (Strona — edycja).', 403);
}

async function articleCities(ctx: NativeContext): Promise<ArticleCity[]> {
  const { data } = await ctx.supabase.from('schema_org_places').select('locality, name, region').eq('is_global', true).eq('is_active', true).order('name');
  return ((data || []) as Row[]).filter((row) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text(row.locality)))
    .map((row) => ({ slug: text(row.locality), name: text(row.name) || text(row.locality), region: regionSlug(text(row.region)) }));
}

function itemDTO(row: Row, names: Map<string, string>): ArticleItem {
  return {
    id: String(row.id), slug: text(row.slug), title: text(row.title), lead: text(row.lead), body: text(row.body),
    coverUrl: text(row.cover_url) || null, coverAlt: text(row.cover_alt),
    citySlugs: Array.isArray(row.city_slugs) ? (row.city_slugs as unknown[]).map(text) : [],
    status: row.status === 'published' ? 'published' : 'draft', publishedAt: text(row.published_at) || null,
    updatedAt: text(row.updated_at), createdByName: row.created_by ? names.get(String(row.created_by).toLowerCase()) || null : null,
  };
}

async function itemsDTO(ctx: NativeContext, rows: Row[]) {
  const names = await employeeNames(ctx.supabase, rows.map((row) => row.created_by));
  return rows.map((row) => itemDTO(row, names));
}

async function loadItem(ctx: NativeContext, id: unknown) {
  if (!isUuid(id)) fail('Nie znaleziono poradnika.', 404);
  const { data, error } = await ctx.supabase.from('site_articles').select(FIELDS).eq('id', id).maybeSingle();
  check(error, 'Nie udało się pobrać poradnika.');
  if (!data) fail('Nie znaleziono poradnika.', 404);
  return data as Row;
}

/** GET op=home — lista poradników (kopie robocze i opublikowane), miasta do powiązań, dostępność AI. */
export async function articlesHome(ctx: NativeContext): Promise<ArticlesHome> {
  await requireEditor(ctx);
  const [{ data, error }, cities] = await Promise.all([
    ctx.supabase.from('site_articles').select(FIELDS).order('updated_at', { ascending: false }).limit(300),
    articleCities(ctx),
  ]);
  check(error, 'Nie udało się pobrać poradników.');
  return { items: await itemsDTO(ctx, (data || []) as Row[]), cities, aiEnabled: Boolean(process.env.OPENAI_API_KEY) };
}

async function freeSlug(ctx: NativeContext, title: string, exceptId?: string) {
  const base = (portfolioSlug(title) || 'poradnik').slice(0, ARTICLE_LIMITS.slug - 4).replace(/-+$/, '');
  for (let index = 1; index < 50; index += 1) {
    const slug = index === 1 ? base : `${base}-${index}`;
    let query = ctx.supabase.from('site_articles').select('id').eq('slug', slug).limit(1);
    if (exceptId) query = query.neq('id', exceptId);
    const { data } = await query;
    if (!data?.length) return slug;
  }
  fail('Nie udało się dobrać adresu poradnika — zmień tytuł.');
}

function values(body: Row, cities: ArticleCity[]) {
  const title = text(body.title).replace(/\s+/g, ' ').trim().slice(0, ARTICLE_LIMITS.title);
  if (title.length < 3) fail('Podaj tytuł poradnika (co najmniej 3 znaki).');
  const known = new Set(cities.map((city) => city.slug));
  const citySlugs = Array.from(new Set((Array.isArray(body.citySlugs) ? body.citySlugs : []).map(text).filter((slug: string) => known.has(slug))))
    .slice(0, ARTICLE_LIMITS.cities);
  const cover = text(body.coverUrl).trim();
  if (cover && !cover.startsWith(publicStorageUrl(SITE_BUCKET, 'articles/'))) fail('Okładkę wgraj w edytorze poradnika.');
  return {
    title,
    lead: text(body.lead).replace(/\s+/g, ' ').trim().slice(0, ARTICLE_LIMITS.lead),
    body: text(body.body).slice(0, ARTICLE_LIMITS.body),
    cover_url: cover || null,
    cover_alt: text(body.coverAlt).replace(/\s+/g, ' ').trim().slice(0, ARTICLE_LIMITS.coverAlt),
    city_slugs: citySlugs,
  };
}

/** POST op=create {title, lead?, body?, citySlugs?} — nowa kopia robocza. */
export async function articleCreate(ctx: NativeContext, body: Row) {
  await requireEditor(ctx);
  const fields = values(body, await articleCities(ctx));
  const { data, error } = await ctx.supabase.from('site_articles')
    .insert({ ...fields, slug: await freeSlug(ctx, fields.title), status: 'draft' }).select(FIELDS).single();
  check(error, 'Nie udało się utworzyć poradnika.');
  return { item: (await itemsDTO(ctx, [data as Row]))[0] };
}

/** POST op=save {id, updatedAt, title, slug, lead, body, coverUrl, coverAlt, citySlugs} — zapis (ochrona przed nadpisaniem). */
export async function articleSave(ctx: NativeContext, body: Row) {
  await requireEditor(ctx);
  const current = await loadItem(ctx, body.id);
  if (text(body.updatedAt) && text(body.updatedAt) !== text(current.updated_at)) {
    fail('Poradnik zmienił się w innym oknie — odśwież i wprowadź zmiany ponownie.', 409);
  }
  const fields = values(body, await articleCities(ctx));
  const wanted = portfolioSlug(text(body.slug)).slice(0, ARTICLE_LIMITS.slug);
  // Opublikowany poradnik zachowuje adres (linki z zewnątrz); kopia robocza może zmienić adres.
  const slug = current.status === 'published' ? text(current.slug) : await freeSlug(ctx, wanted || fields.title, String(current.id));
  const { data, error } = await ctx.supabase.from('site_articles').update({ ...fields, slug }).eq('id', current.id).select(FIELDS).single();
  check(error, 'Nie udało się zapisać poradnika.');
  return { item: (await itemsDTO(ctx, [data as Row]))[0] };
}

/** POST op=publish|unpublish {id} — publikacja na stronie (wymaga tytułu, wstępu i treści) albo powrót do kopii roboczej. */
export async function articleStatus(ctx: NativeContext, body: Row, publish: boolean) {
  await requireEditor(ctx);
  const current = await loadItem(ctx, body.id);
  if (publish) {
    const problems = [
      text(current.lead).length < 50 ? 'wstęp (co najmniej 50 znaków — trafia też do Google)' : '',
      text(current.body).split(/\s+/).filter(Boolean).length < 150 ? 'treść (co najmniej 150 słów)' : '',
    ].filter(Boolean);
    if (problems.length) fail(`Przed publikacją uzupełnij: ${problems.join(', ')}.`);
  }
  const { data, error } = await ctx.supabase.from('site_articles').update({ status: publish ? 'published' : 'draft' })
    .eq('id', current.id).select(FIELDS).single();
  check(error, publish ? 'Nie udało się opublikować poradnika.' : 'Nie udało się wycofać poradnika.');
  return { item: (await itemsDTO(ctx, [data as Row]))[0], url: `${SITE.url}/poradniki/${text(current.slug)}` };
}

/** POST op=delete {id} — usunięcie poradnika (także ze strony). */
export async function articleDelete(ctx: NativeContext, body: Row) {
  await requireEditor(ctx);
  const current = await loadItem(ctx, body.id);
  const { error } = await ctx.supabase.from('site_articles').delete().eq('id', current.id);
  check(error, 'Nie udało się usunąć poradnika.');
  return { ok: true };
}

/** POST ?op=cover&id — bajty obrazu (do 15 MB) → okładka 1200×630 JPG w `site-images/articles/<id>/`. */
export async function articleCover(ctx: NativeContext, id: unknown, bytes: Buffer) {
  await requireEditor(ctx);
  const current = await loadItem(ctx, id);
  if (!bytes.length || !sniffImageType(bytes)) fail('Wybierz plik JPG, PNG albo WebP.');
  const cover = await coverImage(bytes, 1200, 630, 'jpeg');
  if (cover.source.width < 600 || cover.source.height < 315) fail('Okładka musi mieć co najmniej 600 × 315 px (najlepiej 1200 × 630).');
  const path = `articles/${current.id}/cover-${Date.now()}.jpg`;
  const { error } = await ctx.supabase.storage.from(SITE_BUCKET).upload(path, cover.buffer, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  check(error, 'Nie udało się zapisać okładki.');
  return { coverUrl: publicStorageUrl(SITE_BUCKET, path) };
}

const AI_RULES = [
  'Piszesz po polsku poradnik na stronę MAVINCI Event & ART — agencji eventowej z Olsztyna (biuro i magazyn: ul. Towarowa 20B),',
  'która organizuje eventy firmowe i zapewnia technikę: nagłośnienie Meyer Sound LINA, ekrany LED, oświetlenie, multimedia, streaming.',
  'Działamy na Warmii i Mazurach i dojeżdżamy z własnym sprzętem do innych regionów Polski (koszt dojazdu podajemy osobno w ofercie).',
  'Pisz praktycznie dla organizatora wydarzenia (firma, hotel, agencja): konkretne kroki, pytania do obiektu, typowe błędy, lista kontrolna.',
  'Nie wymyślaj realizacji, klientów, opinii, nagród, certyfikatów, liczb ani cen — gdy temat dotyczy kosztów, opisz, od czego zależą.',
  'Nie wymieniaj innych marek sprzętu niż Meyer Sound. Bez języka reklamowego i superlatywów. Najwyżej jedno krótkie zaproszenie do kontaktu na końcu.',
  'Format treści: Markdown — nagłówki `##` (4–7 sekcji), akapity, listy `- `; bez tabel, obrazów i HTML. Długość treści: 700–1100 słów.',
  'Wstęp (lead): 1–2 zdania, do 300 znaków, opisuje, co czytelnik zyska; trafia też do Google.',
].join(' ');

/** POST op=assist {topic, citySlugs?} — szkic poradnika z AI (tytuł, wstęp, treść, opis okładki); nic nie jest zapisywane. */
export async function articleAssist(ctx: NativeContext, body: Row) {
  await requireEditor(ctx);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) fail('Asystent AI wymaga konfiguracji OPENAI_API_KEY po stronie serwera.', 503);
  const topic = text(body.topic).replace(/\s+/g, ' ').trim().slice(0, ARTICLE_LIMITS.topic);
  if (topic.length < 10) fail('Opisz temat poradnika (co najmniej 10 znaków).');
  const cities = await articleCities(ctx);
  const wanted = new Set((Array.isArray(body.citySlugs) ? body.citySlugs : []).map(text));
  const cityNames = cities.filter((city) => wanted.has(city.slug)).map((city) => city.name);
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_MARKETING_MODEL || 'gpt-5.4',
      store: false,
      input: [
        { role: 'system', content: AI_RULES },
        { role: 'user', content: `Temat poradnika: ${topic}${cityNames.length ? `\nMiasta, których dotyczy: ${cityNames.join(', ')}` : ''}` },
      ],
      text: { format: { type: 'json_schema', name: 'article_draft', strict: true, schema: {
        type: 'object', additionalProperties: false, required: ['title', 'lead', 'body', 'coverAlt'],
        properties: {
          title: { type: 'string', description: 'Tytuł do 70 znaków, z główną frazą na początku.' },
          lead: { type: 'string' }, body: { type: 'string' },
          coverAlt: { type: 'string', description: 'Opis zdjęcia okładki pasującego do tematu (alt), do 120 znaków.' },
        },
      } } },
    }),
    signal: AbortSignal.timeout(120_000),
  }).catch(() => null);
  if (!response?.ok) fail('Asystent AI nie odpowiedział — spróbuj ponownie za chwilę.', 502);
  const payload = await response.json().catch(() => null) as Row | null;
  const output = Array.isArray(payload?.output) ? payload!.output as Row[] : [];
  const raw = output.flatMap((item) => (Array.isArray(item.content) ? item.content as Row[] : []))
    .map((part) => text(part.text)).find(Boolean) || '';
  let draft: Row;
  try {
    draft = JSON.parse(raw) as Row;
  } catch {
    fail('Asystent AI zwrócił niepełny szkic — spróbuj ponownie.', 502);
  }
  return {
    draft: {
      title: text(draft.title).slice(0, ARTICLE_LIMITS.title), lead: text(draft.lead).slice(0, ARTICLE_LIMITS.lead),
      body: text(draft.body).slice(0, ARTICLE_LIMITS.body), coverAlt: text(draft.coverAlt).slice(0, ARTICLE_LIMITS.coverAlt),
      citySlugs: cities.filter((city) => wanted.has(city.slug)).map((city) => city.slug),
    },
  };
}

