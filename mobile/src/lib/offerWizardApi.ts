import { supabase } from './supabase';
import { showcaseOfferGeneratePdf } from './showcaseApi';
import type { ShowcaseOfferConfiguration } from './showcaseShared';

/*
 * Kreator oferty dla eventu w telefonie i na tablecie — to samo API co kreator na Macu i `OfferWizard` w CRM
 * (`/bridge/native/v1/offers`, `src/lib/native/offerWizard.ts`): dane eventu, klient (organizacja albo osoba prywatna,
 * nowy klient), katalog produktów z wariantami, pakietami, gotowością do oferty i cennikiem sezonowym marki, wycena szkicu
 * na serwerze (`wizardPreview` — pozycje, liczba osób i stoły, cena docelowa z rabatem, braki sprzętu w terminie) i utworzenie
 * oferty (`wizardCreate` — oferta, pozycje, dokładne podsumowanie, znacznik braków sprzętu w evencie). Token pracownika,
 * `x-mavinci-client: phone`; uprawnienia i RLS jak w CRM.
 */

const CRM_URL = (process.env.EXPO_PUBLIC_CRM_URL || 'https://mavinci.pl').replace(/\/+$/, '');
const ENDPOINT = `${CRM_URL}/bridge/native/v1/offers`;

async function headers(json = false): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Zaloguj się ponownie.');
  return {
    Authorization: `Bearer ${session.access_token}`, 'x-mavinci-client': 'phone', Accept: 'application/json',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function request<T>(init: () => Promise<Response>): Promise<T> {
  let response: Response;
  try {
    response = await init();
  } catch {
    throw Object.assign(new Error('Brak połączenia z serwerem CRM. Spróbuj ponownie.'), { status: 0 });
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok) throw Object.assign(new Error(body?.error || `Operacja nie powiodła się (HTTP ${response.status}).`), { status: response.status });
  return body as T;
}

/** Odczyt i zapis `/bridge/native/v1/offers` (także moduł Oferty — `offersApi.ts`). */
export const offersGet = async <T,>(op: string, params: Record<string, string> = {}) => get<T>(op, params);
export const offersPost = async <T,>(op: string, body: Record<string, unknown>) => post<T>(op, body);

const get = async <T,>(op: string, params: Record<string, string> = {}) => {
  const query = new URLSearchParams({ op, ...params }).toString();
  const head = await headers();
  return request<T>(() => fetch(`${ENDPOINT}?${query}`, { headers: head }));
};
const post = async <T,>(op: string, body: Record<string, unknown>) => {
  const head = await headers(true);
  return request<T>(() => fetch(ENDPOINT, { method: 'POST', headers: head, body: JSON.stringify({ ...body, op }) }));
};

export type WizardReadiness = { ready: boolean; summary: string };
export type WizardVariant = { id: string; name: string; priceNet: number; priceGross: number | null; recommended: boolean; quantitySource: string | null; description: string };
export type WizardPackage = { id: string; name: string; included: string; bonus: string; priceNet: number; priceOnRequest: boolean; includeProductAddons: boolean };
export type WizardProduct = {
  id: string;
  name: string;
  categoryId: string | null;
  categoryIds: string[];
  category: string | null;
  description: string;
  unit: string;
  basePrice: number;
  imageUrl: string | null;
  modular: boolean;
  quantitySource: string;
  packagesEnabled: boolean;
  variants: WizardVariant[];
  packages: WizardPackage[];
  /** Dodatki produktu w postaci serwera (przechodzą bez zmian do szkicu pozycji). */
  addons: unknown[];
  readiness: WizardReadiness;
};
export type WizardSetup = {
  event: { id: string; name: string; startsAt: string | null; endsAt: string | null; category: string | null };
  clientType: 'business' | 'individual';
  organizationId: string;
  contactId: string;
  initialStep: number;
  location: string;
  hasDescription: boolean;
  taxPercent: number;
  priceNotice: string | null;
  organizations: Array<{ id: string; name: string; nip: string; email: string; phone: string }>;
  contacts: Array<{ id: string; name: string; email: string; phone: string }>;
  categories: Array<{ id: string; name: string }>;
  products: WizardProduct[];
};

const text = (value: unknown) => (value == null ? '' : String(value));
const num = (value: unknown, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

export async function wizardSetup(eventId: string): Promise<WizardSetup> {
  const raw = await get<any>('wizardSetup', { event: eventId });
  return {
    event: {
      id: text(raw.event?.id), name: text(raw.event?.name), startsAt: raw.event?.startsAt || null, endsAt: raw.event?.endsAt || null,
      category: raw.event?.category || null,
    },
    clientType: raw.clientType === 'individual' ? 'individual' : 'business',
    organizationId: text(raw.organizationId),
    contactId: text(raw.contactId),
    initialStep: num(raw.initialStep, 1) === 2 ? 2 : 1,
    location: text(raw.location),
    hasDescription: raw.hasDescription === true,
    taxPercent: num(raw.taxPercent, 23),
    priceNotice: raw.priceNotice ? text(raw.priceNotice) : null,
    organizations: ((raw.organizations || []) as any[]).map((row) => ({ id: text(row.id), name: text(row.name), nip: text(row.nip), email: text(row.email), phone: text(row.phone) })),
    contacts: ((raw.contacts || []) as any[]).map((row) => ({ id: text(row.id), name: text(row.name), email: text(row.email), phone: text(row.phone) })),
    categories: ((raw.categories || []) as any[]).map((row) => ({ id: text(row.id), name: text(row.name) })),
    products: ((raw.products || []) as any[]).map((row) => ({
      id: text(row.id), name: text(row.name), categoryId: row.categoryId || null,
      categoryIds: Array.isArray(row.categoryIds) ? row.categoryIds.map(String) : row.categoryId ? [String(row.categoryId)] : [],
      category: row.category || null, description: text(row.description), unit: text(row.unit) || 'szt.', basePrice: num(row.basePrice),
      imageUrl: row.imageUrl || null, modular: row.modular === true, quantitySource: text(row.quantitySource) || 'manual', packagesEnabled: row.packagesEnabled === true,
      variants: ((row.variants || []) as any[]).map((variant) => ({
        id: text(variant.id), name: text(variant.name), priceNet: num(variant.priceNet), priceGross: variant.priceGross == null ? null : num(variant.priceGross),
        recommended: variant.recommended === true, quantitySource: variant.quantitySource || null, description: text(variant.description),
      })),
      packages: ((row.packages || []) as any[]).map((item) => ({
        id: text(item.id), name: text(item.name), included: text(item.included), bonus: text(item.bonus), priceNet: num(item.priceNet),
        priceOnRequest: item.priceOnRequest === true, includeProductAddons: item.includeProductAddons === true,
      })),
      addons: Array.isArray(row.addons) ? row.addons : [],
      readiness: { ready: row.readiness?.ready !== false, summary: text(row.readiness?.summary) || 'Gotowy do oferty' },
    })),
  };
}

/** Szkic pozycji (`OfferItemDraft` na Macu) — wycenę liczy serwer. */
export type WizardDraft = {
  variantId: string | null;
  packageId: string;
  quantity: number;
  quantitySource: string;
  days: number;
  unitPrice: number;
  discountPercent: number;
  addons: unknown[];
  variantPrices: Record<string, number>;
  showVariants: boolean;
  showVariantPrices: boolean;
  /** Konfiguracja zestawu (scena, LED) — wtedy bez pakietów, wariantów i dodatków. */
  modular?: Record<string, unknown> | null;
  modularManual?: boolean;
  /** Pakiety z poprawkami tej oferty (zmiana zakresu pozycji — `undefined`, pakiety jak w katalogu). */
  packageOptions?: unknown[] | null;
};
export type WizardItem = { key: string; productId: string | null; name: string; description: string; unit: string; draft: WizardDraft };

export const emptyDraft = (quantity: number, days: number, price: number): WizardDraft => ({
  variantId: null, packageId: '', quantity, quantitySource: 'manual', days, unitPrice: price, discountPercent: 0, addons: [], variantPrices: {},
  showVariants: true, showVariantPrices: true,
});

export type WizardAudience = { guestCount: number | null; guestsPerTable: number | null; tableCount: number | null };

export type WizardPreview = {
  items: Array<{
    key: string; name: string; unit: string; quantity: number; days: number; baseUnitPrice: number; unitPrice: number; subtotal: number;
    needsTables: boolean; audienceRequired: boolean; error: string | null;
  }>;
  needsTables: boolean;
  pricing: { listNet: number; targetNet: number; discountAmount: number; discountPercent: number; taxPercent: number; taxAmount: number; gross: number };
  conflicts: Array<{ key: string; name: string; required: number; available: number; shortage: number }>;
  conflictsChecked: boolean;
};

const draftBody = (eventId: string, items: WizardItem[], audience: WizardAudience, targetNet: number | null) => ({
  eventId,
  audience: { guestCount: audience.guestCount, guestsPerTable: audience.guestsPerTable ?? 10, tableCount: audience.tableCount },
  items: items.map((item) => ({ key: item.key, productId: item.productId, name: item.name, description: item.description, unit: item.unit, draft: item.draft })),
  targetNet: targetNet == null ? '' : targetNet,
});

export async function wizardPreview(eventId: string, items: WizardItem[], audience: WizardAudience, targetNet: number | null): Promise<WizardPreview> {
  const raw = await post<any>('wizardPreview', draftBody(eventId, items, audience, targetNet));
  return {
    items: ((raw.items || []) as any[]).map((item) => ({
      key: text(item.key), name: text(item.name), unit: text(item.unit), quantity: num(item.quantity), days: num(item.days, 1),
      baseUnitPrice: num(item.baseUnitPrice), unitPrice: num(item.unitPrice), subtotal: num(item.subtotal), needsTables: item.needsTables === true,
      audienceRequired: item.audienceRequired === true, error: item.error ? text(item.error) : null,
    })),
    needsTables: raw.needsTables === true,
    pricing: {
      listNet: num(raw.pricing?.listNet), targetNet: num(raw.pricing?.targetNet), discountAmount: num(raw.pricing?.discountAmount),
      discountPercent: num(raw.pricing?.discountPercent), taxPercent: num(raw.pricing?.taxPercent, 23), taxAmount: num(raw.pricing?.taxAmount), gross: num(raw.pricing?.gross),
    },
    conflicts: ((raw.conflicts || []) as any[]).map((row) => ({
      key: text(row.key), name: text(row.name), required: num(row.required), available: num(row.available), shortage: num(row.shortage),
    })),
    conflictsChecked: raw.conflictsChecked !== false,
  };
}

export type WizardOfferFields = { offerNumber: string; validUntil: string; notes: string; location: string; goal: string };

export async function wizardCreate(eventId: string, input: {
  items: WizardItem[]; audience: WizardAudience; targetNet: number | null; clientType: 'business' | 'individual'; organizationId: string; contactId: string;
  acceptShortage: boolean; offer: WizardOfferFields;
}): Promise<{ id: string; number: string; message: string; notReady: number }> {
  const raw = await post<any>('wizardCreate', {
    ...draftBody(eventId, input.items, input.audience, input.targetNet),
    clientType: input.clientType, organizationId: input.organizationId, contactId: input.contactId, acceptShortage: input.acceptShortage, offer: input.offer,
  });
  return { id: text(raw.id), number: text(raw.number), message: text(raw.message) || 'Oferta utworzona', notReady: num(raw.notReady) };
}

export async function wizardContact(input: { firstName: string; lastName: string; email: string; phone: string }) {
  const raw = await post<{ contact: any }>('wizardContact', input);
  return { id: text(raw.contact?.id), name: text(raw.contact?.name), email: text(raw.contact?.email), phone: text(raw.contact?.phone) };
}

/** Kwota „12 345,67”. */
export const amount = (value: number) =>
  new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);

/** Chwilowa niedostępność serwera (restart CRM, zerwane połączenie) — jedna ponowna próba podglądu jak na Macu. */
export const isTransient = (error: unknown) => [0, 502, 503, 504].includes(Number((error as { status?: number })?.status ?? -1));

/**
 * Konfigurator zestawu (scena, LED) w kreatorze — `op=modular` jak na Macu (uprawnienie do tworzenia ofert, nie pokaz u klienta):
 * nowa konfiguracja z produktu albo zmiany zapisanej; widok w kształcie konfiguratora aplikacji (`ShowcaseConfigurator`).
 */
export async function configureModular(body: { productId?: string; snapshot?: Record<string, unknown>; edits?: unknown[]; refresh?: boolean; quantity?: number }): Promise<ShowcaseOfferConfiguration> {
  const raw = await post<any>('modular', {
    ...(body.snapshot ? { snapshot: body.snapshot } : { productId: body.productId }),
    edits: body.edits || [], refresh: body.refresh === true, quantity: body.quantity && body.quantity >= 1 ? body.quantity : 1,
  });
  const view = (raw?.view || {}) as Record<string, any>;
  return {
    snapshot: (raw?.snapshot || {}) as Record<string, unknown>,
    view: {
      ...view,
      profile: text(view.profile), heading: text(view.heading), title: text(view.title),
      scope: Array.isArray(view.scope) ? view.scope.map(text) : [],
      error: view.error ? text(view.error) : null,
      loadError: view.loadError ? text(view.loadError) : null,
      lines: ((view.lines || []) as any[]).map((line) => ({ key: text(line.key), name: text(line.name), quantity: text(line.quantity) })),
      calculatorTotal: typeof view.calculatorTotal === 'number' ? view.calculatorTotal : null,
      totalText: text(view.totalText),
      note: view.note ? text(view.note) : null,
      roots: Array.isArray(view.roots) ? view.roots : [],
      stage: view.stage || null,
      led: view.led || null,
      legacyStage: view.legacyStage || null,
      components: view.components || null,
      area: typeof view.area === 'number' ? view.area : null,
      areaEditable: view.areaEditable === true,
    } as ShowcaseOfferConfiguration['view'],
  };
}

// ── Oferta po utworzeniu i oferty eventu: PDF, akceptacja rabatu, wysyłka (strona oferty na Macu) ─────────────────────

/** Akceptacja rabatu ponad limit / marży poniżej progu (`OfferApprovalView` — ten sam widok co w CRM i na Macu). */
export type OfferApproval = {
  tone: 'success' | 'pending' | 'warning' | 'info';
  title: string;
  reasons: string[];
  meta: string | null;
  hint: string | null;
  canRequest: boolean;
  canApprove: boolean;
  /** Akceptujący przy prośbie sprzedawcy: „Odrzuć” (powód wymagany). */
  canReject: boolean;
  approveLabel: string;
  blocksSending: boolean;
  notePlaceholder: string;
};

export type OfferDocumentState = {
  number: string;
  status: string;
  canManage: boolean;
  pdfExists: boolean;
  /** Aktualny PDF (bez zmian po wygenerowaniu i bez nowego „Tła ofert” miejsca). */
  pdfReady: boolean;
  approval: OfferApproval | null;
};

const approvalOf = (raw: any): OfferApproval | null => (raw && typeof raw === 'object' ? {
  tone: ['success', 'pending', 'warning', 'info'].includes(raw.tone) ? raw.tone : 'info',
  title: text(raw.title),
  reasons: Array.isArray(raw.reasons) ? raw.reasons.map(text).filter(Boolean) : [],
  meta: raw.meta ? text(raw.meta) : null,
  hint: raw.hint ? text(raw.hint) : null,
  canRequest: raw.canRequest === true,
  canApprove: raw.canApprove === true,
  canReject: raw.canReject === true,
  approveLabel: text(raw.approveLabel) || 'Zaakceptuj',
  blocksSending: raw.blocksSending === true,
  notePlaceholder: text(raw.notePlaceholder) || 'Uzasadnienie (opcjonalnie)',
} : null);

const documentOf = (raw: any): OfferDocumentState => ({
  number: text(raw?.offer?.number),
  status: text(raw?.offer?.status) || 'draft',
  canManage: raw?.canManage === true,
  pdfExists: raw?.pdf?.exists === true,
  pdfReady: raw?.pdf?.exists === true && raw?.pdf?.stale !== true,
  approval: approvalOf(raw?.approval),
});

export const offerDocumentState = async (id: string) => documentOf(await get<any>('offer', { id }));
export const offerPdfLink = (id: string) => get<{ url: string; name: string }>('pdf', { id, language: 'pl' });
/** PDF jak „Generuj PDF” w CRM (`/bridge/offers/generate-pdf` — do kilku minut). */
export const generateOfferPdf = (id: string) => showcaseOfferGeneratePdf(id);
export const requestOfferApproval = async (id: string, note: string) => documentOf(await post<any>('approvalRequest', { id, note }));
export const approveOffer = async (id: string, note: string) => documentOf(await post<any>('approvalDecide', { id, approve: true, note }));

export type OfferEmailSetup = { number: string; accounts: Array<{ id: string; label: string }>; to: string; recipientName: string; subject: string; text: string; pdfReady: boolean };

export async function offerEmailSetup(id: string): Promise<OfferEmailSetup> {
  const raw = await get<any>('emailSetup', { id });
  return {
    number: text(raw.number), accounts: ((raw.accounts || []) as any[]).map((account) => ({ id: text(account.id), label: text(account.label) })),
    to: text(raw.to), recipientName: text(raw.recipientName), subject: text(raw.subject), text: text(raw.text), pdfReady: raw.pdfReady === true,
  };
}

/** „Wyślij ofertę” z aktualnym PDF (stopka skrzynki jak w CRM; status eventu po wysyłce zmienia baza). */
export async function sendOfferEmail(input: { id: string; to: string; subject: string; text: string; accountId: string; recipientName: string }) {
  const raw = await post<any>('emailSend', { ...input, cc: '', bcc: '' });
  return { warning: raw?.warning ? text(raw.warning) : null, offer: documentOf(raw?.offer) };
}

// ── Podpowiedzi AI w kreatorze (przed utworzeniem oferty) ───────────────────────────────────────────────────────────────

export type WizardAssumption = { key: string; label: string; value: string; badge_value?: string };

/**
 * „Zaproponuj z AI” w kroku „Dane podstawowe”: trzy karty założeń (w kolejności z ekranu) i opcjonalnie cel eventu —
 * `wizardAssumptionsAI` (funkcja `assist-inquiry`, kontekst eventu, powiązanego zapytania i pozycji szkicu). Do 2 minut.
 */
export async function wizardAssumptionsAI(eventId: string, input: {
  items: WizardAssumption[]; goal: string; guestCount: number | null; productNames: string[]; instructions: string; generateGoal: boolean;
}) {
  const raw = await post<any>('wizardAssumptionsAI', { eventId, ...input });
  return {
    items: ((raw.items || []) as any[]).slice(0, 3).map((item) => ({
      key: text(item.key), label: text(item.label), value: text(item.value), badge_value: text(item.badge_value ?? item.badge),
    })),
    goal: raw.goal ? text(raw.goal) : null,
    sources: raw.sources ? text(raw.sources) : null,
  };
}

export type WizardSuggestion = {
  productId: string;
  name: string;
  packageId: string | null;
  variantId: string | null;
  /** Nazwa pakietu albo wariantu. */
  scope: string | null;
  /** `null` — ilość z liczby osób albo stołów. */
  quantity: number | null;
  reason: string;
};
export type WizardSuggestions = { summary: string; products: WizardSuggestion[]; questions: string[]; tips: string[]; inquiry: boolean };

/** „Dobierz z AI” w katalogu: produkty z katalogu z zakresem i ilością, pytania do klienta, wskazówki (bez zapisu). */
export async function wizardSuggest(eventId: string, input: {
  items: Array<{ productId: string | null; name: string; quantity: number }>; guestCount: number | null; goal: string; notes: string; instructions: string;
}): Promise<WizardSuggestions> {
  const raw = await post<any>('wizardSuggest', { eventId, ...input });
  return {
    summary: text(raw.summary),
    products: ((raw.products || []) as any[]).map((item) => ({
      productId: text(item.productId), name: text(item.name), packageId: item.packageId ? text(item.packageId) : null,
      variantId: item.variantId ? text(item.variantId) : null, scope: item.scope ? text(item.scope) : null,
      quantity: item.quantity == null ? null : num(item.quantity, 1), reason: text(item.reason),
    })),
    questions: ((raw.questions || []) as any[]).map(text).filter(Boolean),
    tips: ((raw.tips || []) as any[]).map(text).filter(Boolean),
    inquiry: raw.inquiry === true,
  };
}
