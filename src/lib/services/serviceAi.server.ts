import 'server-only';
import type { NativeContext } from '@/lib/native/auth';
import { fail, isUuid, text, type Row } from '@/lib/social/socialCommon.server';
import { SERVICE_AI_FIELDS, SERVICE_AI_LIMITS, type ServiceAiField, type ServiceAiResult } from './serviceAiShared';

/*
 * Asystent AI edytora usługi na stronie (/uslugi/[slug] → „Edytuj usługę”, u556) — ta sama konfiguracja OpenAI co asystent
 * realizacji (`OPENAI_API_KEY`, `OPENAI_MARKETING_MODEL`). Z nazwy, kategorii, opisów i wskazówek pracownika proponuje:
 * szczegółowy opis, „Co oferujemy”, specyfikację techniczną (tylko gdy usługa ma mierzalne parametry — przy koordynacji,
 * obsłudze czy prowadzeniu zwraca pustą listę z wyjaśnieniem), tytuł i opis SEO oraz słowa kluczowe. Nic nie zapisuje —
 * propozycje wstawia pracownik w edytorze. Dostęp: edycja strony (`can_edit_website()`).
 */

const RULES = [
  'Jesteś copywriterem i specjalistą SEO polskiej agencji eventowej klasy premium MAVINCI (Olsztyn; realizacje w całej Polsce,',
  'najsilniej w Olsztynie i na Warmii i Mazurach). Piszesz po polsku, konkretnie i z klasą, bez wykrzykników i emoji,',
  'w drugiej osobie liczby mnogiej albo bezosobowo. Nie podajesz cen ani czasu odpowiedzi, nie obiecujesz terminów,',
  'nie wymyślasz liczby realizacji, nagród, certyfikatów, nazwisk ani opinii. Nagłośnienie agencji to wyłącznie Meyer Sound —',
  'nie wymieniasz innych marek nagłośnienia. Inny sprzęt nazywasz rodzajem (np. ekran LED, oświetlenie inteligentne), bez marek,',
  'chyba że podano je w danych. Gdy pole ma już treść, traktujesz ją jako źródło faktów i proponujesz lepszą wersję.',
  'Frazy SEO: nazwa usługi z miastem (Olsztyn) i regionem oraz rodzaje wydarzeń (konferencje, gale, eventy firmowe, wesela —',
  'tylko te pasujące do usługi), wplecione naturalnie, bez upychania.',
].join(' ');

const FIELD_RULES: Record<ServiceAiField, string> = {
  longDescription: 'longDescription: szczegółowy opis usługi, 3–5 akapitów rozdzielonych pustą linią (około 900–1600 znaków): czym jest usługa '
    + 'i dla kogo, zakres pracy (przed wydarzeniem, w trakcie, po), co zyskuje klient, jak wygląda współpraca; bez nagłówków i list.',
  features: `features: ${SERVICE_AI_LIMITS.featuresMin}–${SERVICE_AI_LIMITS.featuresMax} krótkich punktów „Co oferujemy” (każdy do `
    + `${SERVICE_AI_LIMITS.feature} znaków, zaczyna się wielką literą, bez kropki na końcu): konkretne elementy usługi.`,
  technicalSpecs: 'technicalSpecs: specyfikacja techniczna tylko wtedy, gdy usługa ma mierzalne lub sprzętowe parametry (sprzęt, ekran, '
    + 'nagłośnienie, oświetlenie, streaming, scena). Pozycje „klucz → wartość” (klucz do 40 znaków, wartość do 80), 3–8 pozycji; '
    + 'liczby tylko z danych albo ogólnie przyjęte zakresy opisane słowami („do kilkuset osób”), bez wymyślonych modeli i wartości. '
    + 'Dla usług ludzkich i organizacyjnych (koordynacja, kierownik techniczny, prowadzenie, obsługa) zwróć applicable=false, '
    + 'pustą listę i jedno zdanie w reason, dlaczego specyfikacja nie jest potrzebna (zamiast niej wystarczy „Co oferujemy”).',
  seoTitle: `seoTitle: tytuł strony w Google do ${SERVICE_AI_LIMITS.seoTitle} znaków: usługa + Olsztyn (lub region) + „MAVINCI” na końcu po „|”.`,
  seoDescription: `seoDescription: opis w wynikach Google ${SERVICE_AI_LIMITS.seoDescriptionMin}–${SERVICE_AI_LIMITS.seoDescription} znaków `
    + 'z frazą główną, miastem i zachętą do zapytania o wycenę (bez cen).',
  seoKeywords: `seoKeywords: ${SERVICE_AI_LIMITS.keywordsMin}–${SERVICE_AI_LIMITS.keywordsMax} fraz kluczowych (2–5 słów, małe litery), `
    + 'jakie wpisuje klient: usługa + miasto, usługa + rodzaj wydarzenia, synonimy usługi; bez samych ogólników.',
};

function schemaFor(fields: ServiceAiField[]) {
  const properties: Record<string, unknown> = {};
  if (fields.includes('longDescription')) properties.longDescription = { type: 'string' };
  if (fields.includes('features')) properties.features = { type: 'array', items: { type: 'string' } };
  if (fields.includes('technicalSpecs')) {
    properties.technicalSpecs = {
      type: 'object', additionalProperties: false,
      properties: {
        applicable: { type: 'boolean' },
        reason: { type: 'string' },
        items: {
          type: 'array',
          items: { type: 'object', additionalProperties: false, properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] },
        },
      },
      required: ['applicable', 'reason', 'items'],
    };
  }
  if (fields.includes('seoTitle')) properties.seoTitle = { type: 'string' };
  if (fields.includes('seoDescription')) properties.seoDescription = { type: 'string' };
  if (fields.includes('seoKeywords')) properties.seoKeywords = { type: 'array', items: { type: 'string' } };
  return { type: 'object', additionalProperties: false, properties, required: Object.keys(properties) };
}

function extractResponseText(response: any) {
  if (typeof response?.output_text === 'string') return response.output_text;
  for (const item of response?.output || []) {
    if (item?.type !== 'message') continue;
    for (const content of item.content || []) {
      if (content?.type === 'output_text' && typeof content.text === 'string') return content.text;
    }
  }
  return '';
}

const clean = (value: unknown, max: number) => String(value ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const oneLine = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const unique = (items: string[]) => items.filter((item, index) => item
  && items.findIndex((other) => other.toLocaleLowerCase('pl-PL') === item.toLocaleLowerCase('pl-PL')) === index);

/** Propozycje treści usługi (wybrane pola) — `body`: serviceId, fields, brief i bieżące (niezapisane) wartości formularza. */
export async function serviceAssist(ctx: NativeContext, body: Row): Promise<ServiceAiResult> {
  const { data: allowed, error: accessError } = await ctx.supabase.rpc('can_edit_website');
  if (accessError || allowed !== true) fail('Asystent usług wymaga uprawnienia do edycji strony (Strona — edycja).', 403);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) fail('Asystent AI wymaga konfiguracji OPENAI_API_KEY po stronie serwera.', 503);
  const fields = SERVICE_AI_FIELDS.filter((field) => Array.isArray(body.fields) && body.fields.includes(field));
  if (!fields.length) fail('Zaznacz, co ma przygotować asystent.', 400);
  const serviceId = text(body.serviceId);
  if (!isUuid(serviceId)) fail('Nieprawidłowa usługa.', 400);

  const { data: service, error } = await ctx.supabase.from('conferences_service_items').select('id, name, category_id').eq('id', serviceId).maybeSingle();
  if (error || !service) fail('Nie znaleziono usługi.', 404);
  const [{ data: category }, { data: siblings }] = await Promise.all([
    ctx.supabase.from('conferences_service_categories').select('name, description').eq('id', (service as Row).category_id).maybeSingle(),
    ctx.supabase.from('conferences_service_items').select('name').eq('category_id', (service as Row).category_id).neq('id', serviceId)
      .eq('is_active', true).order('display_order').limit(20),
  ]);

  const form = (body.form && typeof body.form === 'object' ? body.form : {}) as Row;
  const features = (Array.isArray(form.features) ? form.features : []).map((item: unknown) => oneLine(item, 200)).filter(Boolean).slice(0, 30);
  const specs = form.technicalSpecs && typeof form.technicalSpecs === 'object' ? Object.entries(form.technicalSpecs as Row)
    .slice(0, 30).map(([key, value]) => `${oneLine(key, 60)}: ${oneLine(value, 120)}`) : [];
  const facts = Object.fromEntries(Object.entries({
    nazwa: oneLine(form.name, 200) || text((service as Row).name),
    kategoria: category ? text((category as Row).name) || null : null,
    opisKategorii: category ? clean((category as Row).description, 600) || null : null,
    krótkiOpis: clean(form.description, 600) || null,
    szczegółowyOpis: clean(form.longDescription, 4000) || null,
    coOferujemy: features.length ? features : null,
    specyfikacja: specs.length ? specs : null,
    tytułSeo: oneLine(form.seoTitle, 200) || null,
    opisSeo: oneLine(form.seoDescription, 400) || null,
    słowaKluczowe: oneLine(form.seoKeywords, 600) || null,
    inneUsługiWKategorii: (siblings as Row[] | null)?.map((row) => text(row.name)).filter(Boolean) || null,
  }).filter(([, value]) => value !== null && value !== '' && !(Array.isArray(value) && !value.length)));
  const brief = clean(body.brief, 1500);
  const model = process.env.OPENAI_MARKETING_MODEL || 'gpt-5.4';
  const system = [RULES, 'Przygotuj:', ...fields.map((field) => FIELD_RULES[field])].join(' ');
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      store: false,
      input: [
        { role: 'system', content: system },
        { role: 'user', content: `Dane usługi (JSON):\n${JSON.stringify(facts)}\n\nWskazówki pracownika:\n${brief || '(brak — korzystaj z danych)'}\n\n`
          + 'Pozostałe usługi z kategorii są osobnymi stronami — nie przepisuj ich zakresu do tej usługi.' },
      ],
      text: { format: { type: 'json_schema', name: 'service_texts', strict: true, schema: schemaFor(fields) } },
    }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('[service-ai]', response.status, payload?.error?.message);
    fail('Asystent AI nie odpowiedział. Spróbuj ponownie za chwilę.', 502);
  }
  let parsed: any;
  try {
    parsed = JSON.parse(extractResponseText(payload));
  } catch {
    fail('Asystent AI zwrócił nieczytelną odpowiedź. Spróbuj ponownie.', 502);
  }

  const result: ServiceAiResult = { model };
  if (fields.includes('longDescription')) {
    result.longDescription = clean(parsed.longDescription, SERVICE_AI_LIMITS.longDescription).replace(/\n{3,}/g, '\n\n');
  }
  if (fields.includes('features')) {
    result.features = unique((Array.isArray(parsed.features) ? parsed.features : [])
      .map((item: unknown) => oneLine(item, SERVICE_AI_LIMITS.feature).replace(/[.;]$/, ''))).slice(0, SERVICE_AI_LIMITS.featuresMax);
  }
  if (fields.includes('technicalSpecs')) {
    const raw = parsed.technicalSpecs && typeof parsed.technicalSpecs === 'object' ? parsed.technicalSpecs : {};
    const items = (Array.isArray(raw.items) ? raw.items : []).map((item: any) => ({ key: oneLine(item?.key, 40), value: oneLine(item?.value, 80) }))
      .filter((item: { key: string; value: string }) => item.key && item.value);
    const keys = unique(items.map((item: { key: string }) => item.key));
    const applicable = raw.applicable === true && items.length > 0;
    result.technicalSpecs = {
      applicable,
      reason: oneLine(raw.reason, 300),
      items: applicable ? items.filter((item: { key: string }, index: number) => keys.includes(item.key)
        && items.findIndex((other: { key: string }) => other.key === item.key) === index).slice(0, 8) : [],
    };
  }
  if (fields.includes('seoTitle')) result.seoTitle = oneLine(parsed.seoTitle, SERVICE_AI_LIMITS.seoTitle + 10);
  if (fields.includes('seoDescription')) result.seoDescription = oneLine(parsed.seoDescription, SERVICE_AI_LIMITS.seoDescription + 20);
  if (fields.includes('seoKeywords')) {
    result.seoKeywords = unique((Array.isArray(parsed.seoKeywords) ? parsed.seoKeywords : [])
      .map((item: unknown) => oneLine(item, 60).toLocaleLowerCase('pl-PL').replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim()))
      .slice(0, SERVICE_AI_LIMITS.keywordsMax);
  }
  return result;
}
