import { offersGet, offersPost, type OfferApproval } from './offerWizardApi';
import {
  EVENT_ASSUMPTION_VALUE_MAX_LENGTH, normalizeEventAssumptionItems, syncGuestCountAssumptions, type EventAssumptionItem, type EventAssumptionKey,
} from './eventAssumptions';

/*
 * Dział „Oferty” w telefonie i na tablecie — ten sam serwer co moduł Oferty na Macu (`/bridge/native/v1/offers`,
 * `src/lib/native/offers.ts`, `offerEdit.ts`, `offerActions.ts`): lista ofert (`op=state`), strona oferty (`op=offer` —
 * informacje podstawowe, założenia, pozycje, podsumowanie, historia, PDF, akceptacja rabatu), zmiana statusu, usuwanie,
 * założenia eventu z „Zaproponuj z AI” (`assumptions`, `assumptionsAI` — funkcja `assist-inquiry`, `assumptionsSave`),
 * redakcja wiadomości z AI (`emailAI`), decyzja o rabacie (`approvalDecide`) i wybór eventu dla nowej oferty (`wizardEvents`).
 * Uprawnienia i RLS jak w CRM (`sales_can_manage_offer`).
 */

const text = (value: unknown) => (value == null ? '' : String(value));
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const optional = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

export const OFFER_STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'Szkic', color: '#9ca3af' },
  sent: { label: 'Wysłana', color: '#60a5fa' },
  accepted: { label: 'Zaakceptowana', color: '#4ade80' },
  rejected: { label: 'Odrzucona', color: '#f87171' },
  expired: { label: 'Wygasła', color: '#facc15' },
};
export const offerStatus = (status: string) => OFFER_STATUS[status] ?? { label: 'Nieznany', color: '#facc15' };
/** Statusy ustawiane ręcznie (akceptacja — rezerwacja sprzętu albo zapytanie, jak w CRM). */
export const MANUAL_OFFER_STATUSES = ['draft', 'sent', 'rejected', 'expired'];

// ── Lista ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type OfferListItem = {
  id: string;
  number: string;
  title: string | null;
  status: string;
  client: string;
  net: number;
  gross: number;
  /** Wartość z oferty (`total_amount`) — „Łączna wartość” w licznikach jak na Macu. */
  totalAmount: number;
  validUntil: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  creator: string | null;
  eventId: string | null;
  inquiryId: string | null;
  eventName: string | null;
  eventDate: string | null;
  seller: boolean;
  /** Tekst do wyszukiwania (oferta, klient, kontakt, e-mail) i telefony same cyfry. */
  search: string;
  phones: string[];
};

export async function offersList(): Promise<{ canManage: boolean; isAdmin: boolean; offers: OfferListItem[] }> {
  const raw = await offersGet<any>('state');
  return {
    canManage: raw.canManage === true,
    isAdmin: raw.isAdmin === true,
    offers: ((raw.offers || []) as any[]).map((row) => ({
      id: text(row.id), number: text(row.number), title: optional(row.title), status: text(row.status) || 'draft', client: text(row.client),
      net: num(row.net), gross: num(row.gross), totalAmount: num(row.totalAmount), validUntil: optional(row.validUntil), createdAt: optional(row.createdAt), updatedAt: optional(row.updatedAt),
      creator: optional(row.creator), eventId: optional(row.eventId), inquiryId: optional(row.inquiryId), eventName: optional(row.eventName),
      eventDate: optional(row.eventDate), seller: row.seller === true, search: text(row.search), phones: Array.isArray(row.phones) ? row.phones.map(String) : [],
    })),
  };
}

/** Wyszukiwanie jak na Macu (`OfferText.matches`): bez wielkości liter i polskich znaków; telefon po cyfrach. */
export function offerMatches(item: OfferListItem, query: string) {
  const plain = (value: string) => value.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
  const q = plain(query.trim());
  if (!q) return true;
  const digits = query.replace(/\D/g, '');
  if (digits.length >= 3 && item.phones.some((phone) => phone.includes(digits))) return true;
  const haystack = plain(`${item.search} ${item.number} ${item.title || ''} ${item.client} ${item.eventName || ''}`);
  return q.split(/\s+/).every((part) => haystack.includes(part));
}

// ── Strona oferty ────────────────────────────────────────────────────────────────────────────────────────────────────

export type OfferItemView = {
  id: string;
  productId: string | null;
  name: string;
  description: string;
  variantName: string | null;
  quantity: number;
  unit: string;
  days: number;
  unitPrice: number;
  discountPercent: number;
  discountAmount: number;
  subtotal: number;
  net: number;
  gross: number;
  imageUrl: string | null;
  addons: Array<{ id: string; name: string; quantity: number; unit: string; days: number; unitPrice: number; subtotal: number }>;
};

export type OfferDetail = {
  canManage: boolean;
  canEdit: boolean;
  offer: {
    id: string; number: string; title: string; status: string; seller: boolean; eventId: string | null; inquiryId: string | null;
    updatedAt: string | null; createdAt: string | null; validUntil: string | null;
  };
  source: { kind: string; id: string | null; label: string } | null;
  basic: {
    title: string; clientType: string; organization: string; legalName: string | null; contactName: string; contactEmail: string | null;
    contactPhone: string | null; eventLabel: string; audience: string; guestCount: number | null; pricingSource: string; calculation: string | null;
    hero: string; start: string; end: string; location: string; notes: string | null;
    totals: { gross: number; net: number; discountAmount: number; discountPercent: number; taxAmount: number; taxPercent: number };
    lastGenerated: { name: string; at: string } | null;
  };
  assumptions: { items: Array<{ key: string; badge: string; label: string; detail: string }>; legacy: string; goal: string; guestNote: string | null };
  items: OfferItemView[];
  summary: {
    rows: Array<{ label: string; net: number; gross: number; emphasis: boolean }>;
    vat: string; logisticsNote: string | null; discountNote: string | null; calculation: boolean;
    /** Rabat całej oferty (podstawa po rabatach pozycji) i sposób pokazania w PDF (`lines` | `total` | `none`). */
    discount: { listNet: number; taxPercent: number; amount: number; percent: number; display: string };
  };
  history: Array<{ id: string; type: string; description: string; at: string | null; author: string | null }>;
  inquiry: { id: string; title: string; message: string | null; client: string | null; email: string | null; phone: string | null } | null;
  pdf: { exists: boolean; stale: boolean; venueNote: string | null; fileName: string };
  approval: OfferApproval | null;
};

const approvalOf = (raw: any): OfferApproval | null => (raw && typeof raw === 'object' ? {
  tone: ['success', 'pending', 'warning', 'info'].includes(raw.tone) ? raw.tone : 'info',
  title: text(raw.title), reasons: Array.isArray(raw.reasons) ? raw.reasons.map(text).filter(Boolean) : [], meta: optional(raw.meta), hint: optional(raw.hint),
  canRequest: raw.canRequest === true, canApprove: raw.canApprove === true, canReject: raw.canReject === true, approveLabel: text(raw.approveLabel) || 'Zaakceptuj',
  blocksSending: raw.blocksSending === true, notePlaceholder: text(raw.notePlaceholder) || 'Uzasadnienie (opcjonalnie)',
} : null);

export function offerDetailOf(raw: any): OfferDetail {
  const offer = raw?.offer || {};
  const basic = raw?.basic || {};
  const totals = basic.totals || {};
  return {
    canManage: raw?.canManage === true,
    canEdit: raw?.canEdit === true,
    offer: {
      id: text(offer.id), number: text(offer.number), title: text(offer.title) || 'Bez tytułu', status: text(offer.status) || 'draft', seller: offer.seller === true,
      eventId: optional(offer.eventId), inquiryId: optional(offer.inquiryId), updatedAt: optional(offer.updatedAt), createdAt: optional(offer.createdAt),
      validUntil: optional(offer.validUntil),
    },
    source: raw?.source ? { kind: text(raw.source.kind), id: optional(raw.source.id), label: text(raw.source.label) } : null,
    basic: {
      title: text(basic.title), clientType: text(basic.clientType), organization: text(basic.organization), legalName: optional(basic.legalName),
      contactName: text(basic.contactName), contactEmail: optional(basic.contactEmail), contactPhone: optional(basic.contactPhone),
      eventLabel: text(basic.eventLabel), audience: text(basic.audience), guestCount: basic.guestCount == null ? null : num(basic.guestCount),
      pricingSource: text(basic.pricingSource), calculation: optional(basic.calculation), hero: text(basic.hero), start: text(basic.start), end: text(basic.end),
      location: text(basic.location), notes: optional(basic.notes),
      totals: {
        gross: num(totals.gross), net: num(totals.net), discountAmount: num(totals.discountAmount), discountPercent: num(totals.discountPercent),
        taxAmount: num(totals.taxAmount), taxPercent: num(totals.taxPercent),
      },
      lastGenerated: basic.lastGenerated ? { name: text(basic.lastGenerated.name), at: text(basic.lastGenerated.at) } : null,
    },
    assumptions: {
      items: ((raw?.assumptions?.items || []) as any[]).map((item) => ({ key: text(item.key), badge: text(item.badge), label: text(item.label), detail: text(item.detail) })),
      legacy: text(raw?.assumptions?.legacy), goal: text(raw?.assumptions?.goal), guestNote: optional(raw?.assumptions?.guestNote),
    },
    items: ((raw?.items || []) as any[]).map((item) => ({
      id: text(item.id), productId: optional(item.productId), name: text(item.name), description: text(item.description), variantName: optional(item.variantName),
      quantity: num(item.quantity), unit: text(item.unit) || 'szt.', days: num(item.days) || 1, unitPrice: num(item.unitPrice),
      discountPercent: num(item.discountPercent), discountAmount: num(item.discountAmount), subtotal: num(item.subtotal), net: num(item.net), gross: num(item.gross),
      imageUrl: optional(item.imageUrl),
      addons: ((item.addons || []) as any[]).map((addon) => ({
        id: text(addon.id), name: text(addon.name), quantity: num(addon.quantity), unit: text(addon.unit), days: num(addon.days) || 1,
        unitPrice: num(addon.unitPrice), subtotal: num(addon.subtotal),
      })),
    })),
    summary: {
      rows: ((raw?.summary?.rows || []) as any[]).map((row) => ({ label: text(row.label), net: num(row.net), gross: num(row.gross), emphasis: row.emphasis === true })),
      vat: text(raw?.summary?.vat), logisticsNote: optional(raw?.summary?.logisticsNote), discountNote: optional(raw?.summary?.discountNote),
      calculation: raw?.summary?.calculation === true,
      discount: {
        listNet: num(raw?.summary?.discount?.listNet), taxPercent: num(raw?.summary?.discount?.taxPercent) || 23,
        amount: num(raw?.summary?.discount?.amount), percent: num(raw?.summary?.discount?.percent),
        display: ['total', 'none'].includes(raw?.summary?.discount?.display) ? raw.summary.discount.display : 'lines',
      },
    },
    history: ((raw?.history || []) as any[]).map((row) => ({
      id: text(row.id), type: text(row.type), description: text(row.description), at: optional(row.at), author: optional(row.author),
    })),
    inquiry: raw?.inquiry ? {
      id: text(raw.inquiry.id), title: text(raw.inquiry.title), message: optional(raw.inquiry.message), client: optional(raw.inquiry.client),
      email: optional(raw.inquiry.email), phone: optional(raw.inquiry.phone),
    } : null,
    pdf: {
      exists: raw?.pdf?.exists === true, stale: raw?.pdf?.stale === true, venueNote: optional(raw?.pdf?.venueNote), fileName: text(raw?.pdf?.fileName),
    },
    approval: approvalOf(raw?.approval),
  };
}

export const offerDetail = async (id: string) => offerDetailOf(await offersGet<any>('offer', { id }));
/** „Zmień status” (szkic, wysłana, odrzucona, wygasła) — odświeżona oferta. */
export const setOfferStatus = async (id: string, status: string) => offerDetailOf(await offersPost<any>('status', { id, status }));
export const deleteOffer = (id: string) => offersPost<{ ok: boolean }>('delete', { id });
/** „Odrzuć” rabat (akceptujący; powód wymagany) — odświeżona oferta. */
export const rejectOfferApproval = async (id: string, note: string) => offerDetailOf(await offersPost<any>('approvalDecide', { id, approve: false, note }));

// ── Założenia eventu (trzy karty do PDF) i cel ────────────────────────────────────────────────────────────────────────

export type AssumptionsEditor = { items: EventAssumptionItem[]; goal: string; guestCount: number | null };

const itemsOf = (value: unknown): EventAssumptionItem[] => ((Array.isArray(value) ? value : []) as any[]).slice(0, 3).map((item) => ({
  key: text(item?.key) as EventAssumptionKey, label: text(item?.label), value: text(item?.value).slice(0, EVENT_ASSUMPTION_VALUE_MAX_LENGTH),
  badge_value: text(item?.badge_value ?? item?.badge).slice(0, 7),
}));

export async function assumptionsEditor(id: string): Promise<AssumptionsEditor> {
  const raw = await offersGet<any>('assumptions', { id });
  const guestCount = raw.guestCount == null ? null : num(raw.guestCount);
  const items = itemsOf(raw.items);
  return { items: syncGuestCountAssumptions(items.length === 3 ? items : normalizeEventAssumptionItems(items), guestCount), goal: text(raw.goal), guestCount };
}

export const saveAssumptions = async (id: string, items: EventAssumptionItem[], goal: string) =>
  offerDetailOf(await offersPost<any>('assumptionsSave', { id, items, goal }));

/** „Zaproponuj z AI” (do 2 minut): treści trzech wybranych kart i opcjonalnie cel eventu — bez zapisu. */
export async function assumptionsAI(id: string, input: { items: EventAssumptionItem[]; goal: string; instructions: string; generateGoal: boolean }) {
  const raw = await offersPost<any>('assumptionsAI', { id, ...input });
  return { items: itemsOf(raw.items), goal: optional(raw.goal), sources: optional(raw.sources) };
}

/** „Redaguj AI” w wysyłce oferty: wiadomość według polecenia (fakty, ceny i daty bez zmian). */
export async function redactOfferEmail(id: string, subject: string, body: string, instructions: string) {
  const raw = await offersPost<{ text: string }>('emailAI', { id, subject, text: body, instructions });
  return text(raw.text);
}

// ── Nowa oferta — wybór eventu ───────────────────────────────────────────────────────────────────────────────────────

export type WizardEvent = { id: string; name: string; date: string | null; client: string };
export async function wizardEvents(): Promise<WizardEvent[]> {
  const raw = await offersGet<{ events?: any[] }>('wizardEvents');
  return (raw.events || []).map((row) => ({ id: text(row.id), name: text(row.name), date: optional(row.date), client: text(row.client) }));
}

/** Kwota „12 345,67 zł”. */
export const money = (value: number) =>
  `${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0)} zł`;
/** Data „dd.mm.rrrr” (czas polski) albo „—”. */
export function offerDay(value: string | null) {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-');
    return `${day}.${month}.${year}`;
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(time));
}
export function offerDayTime(value: string | null) {
  if (!value) return '—';
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(time));
}

// ── Pozycje: dodawanie, edycja, usuwanie, kolejność; rabat całej oferty (strona oferty na Macu) ─────────────────────────

export type OfferAudience = { guestCount: number | null; guestsPerTable: number; tableCount: number | null };
const audienceOf = (raw: any): OfferAudience => ({
  guestCount: raw?.guest_count == null ? null : num(raw.guest_count),
  guestsPerTable: num(raw?.guests_per_table) || 10,
  tableCount: raw?.table_count == null ? null : num(raw.table_count),
});

/** Dodatek pozycji w formacie serwera (`ProductAddon`) — przechodzi do szkicu bez zmian poza edytowanymi polami. */
export type ItemAddon = Record<string, any> & {
  id: string; name: string; kind: string; unit: string; quantity: number; included_quantity: number; unit_price: number; enabled: boolean;
  quantity_source?: string; price_on_request?: boolean; description?: string;
};
/** Szkic pozycji (`Draft` w `offerItems.ts`): wycenę liczy serwer. */
export type ItemDraft = {
  variantId: string | null; packageId: string; quantity: number; quantitySource: string; days: number; unitPrice: number; discountPercent: number;
  addons: ItemAddon[]; variantPrices: Record<string, number>; showVariants: boolean; showVariantPrices: boolean; name?: string; vatRate?: number | null;
  modular?: Record<string, unknown> | null; modularManual?: boolean; packageOptions?: unknown[] | null;
};
export type ItemVariant = { id: string; name: string; priceNet: number; recommended: boolean; quantitySource: string };
export type ItemPackage = { id: string; name: string; included: string; priceNet: number; priceOnRequest: boolean; includeProductAddons: boolean; resourcesMissing: boolean };
export type CatalogProduct = {
  id: string; name: string; description: string; category: string | null; unit: string; basePrice: number; imageUrl: string | null; modular: boolean;
  quantitySource: string; variants: ItemVariant[]; packages: ItemPackage[]; productAddons: ItemAddon[]; proposal: string | null; initial: ItemDraft;
};

const draftOf = (raw: any): ItemDraft => ({
  variantId: raw?.variantId ? text(raw.variantId) : null, packageId: text(raw?.packageId), quantity: num(raw?.quantity) || 1,
  quantitySource: text(raw?.quantitySource) || 'manual', days: num(raw?.days) || 1, unitPrice: num(raw?.unitPrice), discountPercent: num(raw?.discountPercent),
  addons: Array.isArray(raw?.addons) ? raw.addons.map((addon: any) => ({ ...addon })) : [],
  variantPrices: raw?.variantPrices && typeof raw.variantPrices === 'object' ? { ...raw.variantPrices } : {},
  showVariants: raw?.showVariants !== false, showVariantPrices: raw?.showVariantPrices !== false,
  ...(raw?.name != null ? { name: text(raw.name) } : {}),
  ...(raw?.vatRate != null ? { vatRate: num(raw.vatRate) } : {}),
  modular: raw?.modular && typeof raw.modular === 'object' ? raw.modular : null,
  modularManual: raw?.modularManual === true,
});
const variantsOf = (raw: any): ItemVariant[] => ((raw || []) as any[]).map((row) => ({
  id: text(row.id), name: text(row.name), priceNet: num(row.priceNet), recommended: row.recommended === true, quantitySource: text(row.quantitySource) || 'manual',
}));
const packagesOf = (raw: any): ItemPackage[] => ((raw || []) as any[]).map((row) => ({
  id: text(row.id), name: text(row.name), included: text(row.included), priceNet: num(row.priceNet), priceOnRequest: row.priceOnRequest === true,
  includeProductAddons: row.includeProductAddons === true, resourcesMissing: row.resourcesMissing === true,
}));

export async function itemCatalog(id: string) {
  const raw = await offersGet<any>('itemCatalog', { id });
  return {
    audience: audienceOf(raw.audience), vatRate: num(raw.vatRate) || 23, priceNotice: optional(raw.priceNotice),
    products: ((raw.products || []) as any[]).map((row): CatalogProduct => ({
      id: text(row.id), name: text(row.name), description: text(row.description), category: optional(row.category), unit: text(row.unit) || 'szt.',
      basePrice: num(row.basePrice), imageUrl: optional(row.imageUrl), modular: row.modular === true, quantitySource: text(row.quantitySource) || 'manual',
      variants: variantsOf(row.variants), packages: packagesOf(row.packages), productAddons: Array.isArray(row.productAddons) ? row.productAddons : [],
      proposal: optional(row.proposal), initial: draftOf(row.initial),
    })),
  };
}

export type ItemEditorData = {
  id: string; productId: string | null; productName: string | null; productUnit: string; modular: boolean; audience: OfferAudience; vatRate: number;
  variants: ItemVariant[]; packages: ItemPackage[]; productAddons: ItemAddon[]; productQuantitySource: string; productBasePrice: number;
  canUseConfigurator: boolean; allowIndividual: boolean; draft: ItemDraft;
};
export async function itemEditor(id: string, itemId: string): Promise<ItemEditorData> {
  const raw = await offersGet<any>('itemEditor', { id, item: itemId });
  return {
    id: text(raw.id), productId: optional(raw.productId), productName: optional(raw.productName), productUnit: text(raw.productUnit) || 'szt.',
    modular: raw.modular === true, audience: audienceOf(raw.audience), vatRate: num(raw.vatRate) || 23, variants: variantsOf(raw.variants),
    packages: packagesOf(raw.packages), productAddons: Array.isArray(raw.productAddons) ? raw.productAddons : [],
    productQuantitySource: text(raw.productQuantitySource) || 'manual', productBasePrice: num(raw.productBasePrice),
    canUseConfigurator: raw.canUseConfigurator === true, allowIndividual: raw.allowIndividual !== false, draft: draftOf(raw.draft),
  };
}

export type ItemPreview = {
  quantity: number; unitPrice: number; configuredPrice: number; subtotal: number; discountAmount: number; total: number; vat: number; gross: number;
  audienceRequired: boolean; needsTables: boolean; audienceNote: string | null; packageAudiencePricing: boolean; packageResourcesMissing: boolean; error: string | null;
};
export async function itemPreview(id: string, target: { productId?: string; itemId?: string }, draft: ItemDraft): Promise<ItemPreview> {
  const raw = await offersPost<any>('itemPreview', { id, ...target, draft });
  return {
    quantity: num(raw.quantity), unitPrice: num(raw.unitPrice), configuredPrice: num(raw.configuredPrice), subtotal: num(raw.subtotal),
    discountAmount: num(raw.discountAmount), total: num(raw.total), vat: num(raw.vat), gross: num(raw.gross), audienceRequired: raw.audienceRequired === true,
    needsTables: raw.needsTables === true, audienceNote: optional(raw.audienceNote), packageAudiencePricing: raw.packageAudiencePricing === true,
    packageResourcesMissing: raw.packageResourcesMissing === true, error: optional(raw.error),
  };
}

export const addOfferItem = async (id: string, productId: string, draft: ItemDraft, moveRecommendation = false) =>
  offerDetailOf(await offersPost<any>('itemAdd', { id, productId, draft, moveRecommendation }));
export const updateOfferItem = async (id: string, itemId: string, draft: ItemDraft) =>
  offerDetailOf(await offersPost<any>('itemUpdate', { id, itemId, draft }));
export const deleteOfferItem = async (id: string, itemId: string) => offerDetailOf(await offersPost<any>('itemDelete', { id, itemId }));
/** Nowa kolejność pozycji (sprawdzenie, że nikt w międzyczasie jej nie zmienił — `expectedIds`). */
export const reorderOfferItems = async (id: string, itemIds: string[], expectedIds: string[]) =>
  offerDetailOf(await offersPost<any>('itemsReorder', { id, itemIds, expectedIds }));
/** „Zapisz liczbę osób i przelicz” — zapis tylko, gdy nikt w międzyczasie nie zmienił danych (`expected`). */
export async function saveOfferAudience(id: string, next: OfferAudience, expected: OfferAudience) {
  const raw = await offersPost<any>('audienceSave', {
    id, guestCount: next.guestCount, guestsPerTable: next.guestsPerTable, tableCount: next.tableCount,
    expected: { guest_count: expected.guestCount, guests_per_table: expected.guestsPerTable, table_count: expected.tableCount },
  });
  return audienceOf(raw.audience);
}
/** Rabat całej oferty: kwota netto, procent albo cena docelowa netto (jak edytor rabatu w CRM i na Macu). */
export const saveOfferDiscount = async (id: string, mode: 'amount' | 'percent' | 'target', value: string) =>
  offerDetailOf(await offersPost<any>('discountSave', { id, mode, value }));
/** Jak klient widzi rabat w PDF: przy pozycjach, rabat łączny albo tylko ceny po rabacie. */
export const saveOfferDiscountDisplay = async (id: string, display: 'lines' | 'total' | 'none') =>
  offerDetailOf(await offersPost<any>('discountDisplaySave', { id, display }));
