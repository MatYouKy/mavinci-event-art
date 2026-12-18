import 'server-only';
import type { NativeContext } from './auth';
import { fail, offerDetail } from './offers';
import { eventConfirmationPreview, sendEventConfirmation } from './eventCard';

/*
 * Oferty na Macu, część D3 — akceptacja oferty z wydarzeniem i rezerwacja sprzętu jak `ReserveEquipmentModal`: wybór
 * akceptowanego pakietu, kontrola konfiguracji pozycji z pakietami, sprzęt z dostępnością w terminie wydarzenia
 * (`get_offer_equipment_for_reservation`), zamienniki z tej samej kategorii magazynu z dostępnością w terminie
 * (`get_offer_reservation_substitutes`, przy zestawie — jego brakującego sprzętu; z wymaganymi komponentami),
 * akceptowanie braków, opcjonalne potwierdzenie realizacji dla klienta i zapis `reserve_selected_equipment`.
 */

type Row = Record<string, any>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value: unknown, message = 'Nieprawidłowa oferta.') => {
  const id = String(value || '');
  if (!UUID.test(id)) fail(message);
  return id;
};
const text = (value: unknown) => (value == null ? '' : String(value));
const key = (type: unknown, id: unknown) => `${text(type)}-${text(id)}`;

const CONTEXT_SELECT = `id, event_id, status, sales_channel, package_mode, accepted_package_id,
  offer_items(product_variant:offer_product_variants!product_variant_id(name)),
  packages:offer_packages!offer_id(id, name, price_net, is_recommended, display_order,
    items:offer_package_items(product_variant:offer_product_variants!product_variant_id(name)))`;

async function context(ctx: NativeContext, id: string) {
  const [{ data: allowed, error: permissionError }, { data, error }] = await Promise.all([
    ctx.supabase.rpc('sales_can_manage_offer', { p_offer: id }),
    ctx.supabase.from('offers').select(CONTEXT_SELECT).eq('id', id).maybeSingle(),
  ]);
  if (error || !data) fail('Nie udało się odczytać danych oferty.');
  if (permissionError || allowed !== true) fail('Nie masz uprawnień do tej oferty.');
  const offer = data as Row;
  if (offer.sales_channel === 'seller_portal') fail('Ofertę z portalu sprzedawcy obsługujesz w obsłudze oferty sprzedawcy.');
  if (!offer.event_id) fail('Nie znaleziono eventu dla tej oferty');
  const packages = ((offer.packages || []) as Row[])
    .slice().sort((a, b) => Number(a.display_order || 0) - Number(b.display_order || 0))
    .map((pkg) => ({
      id: String(pkg.id), name: text(pkg.name), priceNet: Number(pkg.price_net || 0), recommended: Boolean(pkg.is_recommended),
      variants: ((pkg.items || []) as Row[]).map((item) => text(item.product_variant?.name)).filter(Boolean),
    }));
  const packageMode = Boolean(offer.package_mode && packages.length);
  return { offer, packages, packageMode };
}

/** Pozycje z pakietem bez wybranego pakietu albo bez zapisanego sprzętu i obsady (jak kontrola przed akceptacją w CRM). */
async function resourceIssues(ctx: NativeContext, offerId: string, packageId: string | null) {
  let query = ctx.supabase.from('offer_items').select('id, name, pricing_configuration').eq('offer_id', offerId);
  if (packageId) {
    const { data: packageItems, error } = await ctx.supabase.from('offer_package_items').select('offer_item_id').eq('package_id', packageId);
    if (error) fail(error.message || 'Nie udało się sprawdzić sprzętu oferty.');
    query = query.in('id', ((packageItems || []) as Row[]).map((item) => item.offer_item_id));
  }
  const { data, error } = await query;
  if (error) fail(error.message || 'Nie udało się sprawdzić sprzętu oferty.');
  return ((data || []) as Row[]).flatMap((item) => {
    const selection = item.pricing_configuration?.product_package;
    if (!selection) return [];
    const selected = Array.isArray(selection.options) ? selection.options.find((option: Row) => option.id === selection.selected_id) : null;
    const resources = selected?.resources;
    const missing = [!Array.isArray(resources?.equipment) && 'sprzęt', !Array.isArray(resources?.staff) && 'obsadę'].filter(Boolean).join(' i ');
    return !selected || missing
      ? [{ id: String(item.id), name: text(item.name), packageName: text(selected?.name) || 'Nie wybrano pakietu', missing: selected ? missing : 'wybór pakietu' }]
      : [];
  });
}

async function equipmentOf(ctx: NativeContext, offerId: string, packageId: string | null) {
  const { data, error } = await ctx.supabase.rpc('get_offer_equipment_for_reservation', { p_offer_id: offerId, p_package_id: packageId });
  if (error) fail(error.message || 'Nie udało się sprawdzić sprzętu oferty.');
  return ((data || []) as Row[]).map((item) => ({
    key: key(item.item_type, item.item_id),
    type: text(item.item_type) as 'item' | 'kit',
    itemId: String(item.item_id),
    name: text(item.item_name) || 'Sprzęt',
    required: Number(item.required_qty) || 0,
    total: Number(item.total_qty) || 0,
    reserved: Number(item.reserved_qty) || 0,
    available: Number(item.available_qty) || 0,
    conflict: item.has_conflict === true,
    shortage: Number(item.shortage_qty) || 0,
    // Ten sam sprzęt dodany już ręcznie do eventu — oferta go nie zdubluje (`get_offer_equipment_for_reservation`).
    inEvent: Number(item.in_event_qty) || 0,
  }));
}

/**
 * Okno „Zarezerwuj sprzęt”: pakiety (przy ofercie z pakietami), warianty zapisywane przy akceptacji, braki konfiguracji,
 * sprzęt z dostępnością i — przy nowej akceptacji — odbiorca potwierdzenia realizacji.
 */
export async function offerReservation(ctx: NativeContext, id: string, requestedPackage: string | null) {
  const offerId = uuid(id);
  const offerContext = await context(ctx, offerId);
  const { offer, packages, packageMode } = offerContext;
  const packageId = packageOf(offerContext, requestedPackage);
  const variants = packageMode
    ? packages.find((pkg) => pkg.id === packageId)?.variants || []
    : ((offer.offer_items || []) as Row[]).map((item) => text(item.product_variant?.name)).filter(Boolean);
  const isNew = offer.status !== 'accepted';
  let confirmation: Row | null = null;
  if (isNew) {
    try {
      confirmation = { preview: await eventConfirmationPreview(ctx, String(offer.event_id)), error: null };
    } catch (error) {
      confirmation = { preview: null, error: (error as Error).message || 'Nie udało się odczytać odbiorcy.' };
    }
  }
  const issues = await resourceIssues(ctx, offerId, packageId);
  const base = {
    eventId: String(offer.event_id), status: text(offer.status), isNewAcceptance: isNew, packageMode, packages, packageId, variants,
    confirmation, issues,
  };
  if (issues.length) return { ...base, error: 'Przed akceptacją uzupełnij konfigurację wskazanych pozycji oferty.', equipment: [] };
  return { ...base, error: null, equipment: await equipmentOf(ctx, offerId, packageId) };
}

// MARK: Zamienniki

type Component = Row;

/** Wymagane komponenty sprzętu (`equipment_compatible_items`, typ „required”). */
async function requiredComponents(ctx: NativeContext, equipmentId: string): Promise<Component[]> {
  const { data, error } = await ctx.supabase.from('equipment_compatible_items')
    .select(`id, compatible_equipment_id, compatible_kit_id, compatible_cable_id, compatibility_type, quantity, quantity_mode,
      compatible_equipment:equipment_items!compatible_equipment_id(id, name, model, brand),
      compatible_kit:equipment_kits!compatible_kit_id(id, name, description),
      compatible_cable:cables!compatible_cable_id(id, name, description, stock_unit)`)
    .eq('equipment_id', equipmentId).eq('compatibility_type', 'required');
  if (error) return [];
  const first = (value: unknown) => (Array.isArray(value) ? value[0] : value) as Row | undefined;
  return ((data || []) as Row[]).map((row) => {
    const equipment = first(row.compatible_equipment);
    const kit = first(row.compatible_kit);
    const cable = first(row.compatible_cable);
    const target = equipment || kit || cable;
    return {
      id: String(row.id),
      equipmentId: row.compatible_equipment_id || null,
      kitId: row.compatible_kit_id || null,
      cableId: row.compatible_cable_id || null,
      name: text(target?.name) || 'Komponent',
      kind: kit ? 'kit' : cable ? 'cable' : 'item',
      detail: kit ? text(kit.description) : cable ? text(cable.description) : [equipment?.brand, equipment?.model].filter(Boolean).join(' '),
      quantity: Math.max(1, Number(row.quantity || 1)),
      fixed: row.quantity_mode === 'fixed',
      meters: cable?.stock_unit === 'meter',
    };
  }).filter((component) => component.equipmentId || component.kitId || component.cableId);
}

type Substitute = {
  id: string; key: string; name: string; brand: string; model: string; thumbnailUrl: string | null; available: number;
  replacesId: string; replacesName: string; suggested: number;
};

/**
 * Zamienniki z bazy (`get_offer_reservation_substitutes`): brakujący sprzęt pozycji — przy zestawie jego brakujący sprzęt —
 * i aktywny sprzęt z tej samej kategorii magazynu z liczbą sztuk dostępnych w terminie eventu (reguła okna rezerwacji).
 */
async function substitutesOf(ctx: NativeContext, offerId: string, type: 'item' | 'kit', itemId: string, packageId: string | null) {
  const { data, error } = await ctx.supabase.rpc('get_offer_reservation_substitutes', {
    p_offer_id: offerId, p_item_type: type, p_item_id: itemId, p_package_id: packageId,
  });
  if (error) fail(error.message || 'Nie udało się pobrać zamienników. Spróbuj ponownie.');
  const reply = (data || {}) as Row;
  const substitutes: Substitute[] = ((reply.substitutes || []) as Row[]).map((row) => ({
    id: String(row.id), key: text(row.key) || String(row.id), name: text(row.name), brand: text(row.brand), model: text(row.model),
    thumbnailUrl: row.thumbnail_url || null, available: Math.max(0, Math.floor(Number(row.available) || 0)),
    replacesId: String(row.replaces_id), replacesName: text(row.replaces_name), suggested: Math.max(0, Math.ceil(Number(row.suggested) || 0)),
  }));
  const sources = ((reply.sources || []) as Row[]).map((row) => ({
    id: String(row.id), name: text(row.name), required: Number(row.required) || 0, missing: Number(row.missing) || 0,
  }));
  return { message: text(reply.message) || null, sources, substitutes };
}

/** Rodzaj pozycji okna rezerwacji: starsza aplikacja nie przesyła go — wtedy sprzęt albo zestaw po identyfikatorze. */
async function itemType(ctx: NativeContext, value: unknown, itemId: string): Promise<'item' | 'kit'> {
  if (value === 'item' || value === 'kit') return value;
  const { data, error } = await ctx.supabase.from('equipment_items').select('id').eq('id', itemId).maybeSingle();
  if (error) fail('Nie udało się pobrać zamienników. Spróbuj ponownie.');
  return data ? 'item' : 'kit';
}

/** Pakiet okna rezerwacji: wskazany, zaakceptowany, polecany albo pierwszy (jak `offerReservation`). */
function packageOf(context: { offer: Row; packages: { id: string; recommended: boolean }[]; packageMode: boolean }, requested: string | null) {
  const { offer, packages, packageMode } = context;
  return packageMode
    ? (packages.find((pkg) => pkg.id === requested)?.id || packages.find((pkg) => pkg.id === offer.accepted_package_id)?.id
      || packages.find((pkg) => pkg.recommended)?.id || packages[0]?.id || null)
    : null;
}

/**
 * „Rozwiąż konflikt”: zamienniki z tej samej kategorii magazynu z dostępnością w terminie eventu i wymaganymi komponentami.
 * Przy zestawie — zamienniki jego brakującego sprzętu (zapis rozkłada zestaw na sprzęt), `message` — gdy nie da się zamienić.
 */
export async function offerSubstitutes(ctx: NativeContext, id: string, itemId: string, type: string | null, requestedPackage: string | null) {
  const offerId = uuid(id);
  const offerContext = await context(ctx, offerId);
  const source = uuid(itemId, 'Nieprawidłowy sprzęt.');
  const kind = await itemType(ctx, type, source);
  const result = await substitutesOf(ctx, offerId, kind, source, packageOf(offerContext, requestedPackage));
  const components = new Map<string, Component[]>();
  for (const substitute of result.substitutes) {
    if (!components.has(substitute.id)) components.set(substitute.id, await requiredComponents(ctx, substitute.id));
  }
  return {
    itemType: kind,
    message: result.message,
    sources: result.sources,
    substitutes: result.substitutes.map((substitute) => ({ ...substitute, components: components.get(substitute.id) || [] })),
  };
}

/**
 * Zapis zamiennika (poprzedni dla tego samego sprzętu jest zastępowany); przy zestawie zamieniany jest jego brakujący sprzęt
 * (`componentId`), a zestaw rozkłada się na sprzęt (`get_offer_selected_equipment`). `addComponents` — wymagane komponenty
 * trafiają do sprzętu wydarzenia jako zarezerwowane (ilość na sztukę zamiennika albo stała).
 */
export async function saveOfferSubstitution(ctx: NativeContext, body: Row) {
  const offerId = uuid(body.id);
  const offerContext = await context(ctx, offerId);
  const { offer } = offerContext;
  const fromId = uuid(body.fromItemId, 'Nieprawidłowy sprzęt.');
  const toId = uuid(body.toItemId, 'Wybierz zamiennik.');
  const componentId = body.componentId ? uuid(body.componentId, 'Nieprawidłowy sprzęt.') : null;
  const quantity = Number(body.quantity);
  const kind = await itemType(ctx, body.itemType, fromId);
  const packageId = packageOf(offerContext, body.packageId ? text(body.packageId) : null);
  const { substitutes } = await substitutesOf(ctx, offerId, kind, fromId, packageId);
  const matches = substitutes.filter((substitute) => substitute.id === toId && (!componentId || substitute.replacesId === componentId));
  if (matches.length > 1) fail('Wybierz sprzęt zestawu, który zastępujesz — zaktualizuj aplikację.');
  const target = matches[0];
  if (!target) fail('Ten zamiennik nie jest już dostępny w terminie eventu. Odśwież listę zamienników.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > target.available) fail('Podaj pełną liczbę sztuk od 1 do dostępnej ilości.');
  if (body.addComponents === true) {
    for (const component of await requiredComponents(ctx, toId)) {
      const count = component.fixed ? component.quantity : component.quantity * quantity;
      const row = component.equipmentId ? { equipment_id: component.equipmentId } : component.kitId ? { kit_id: component.kitId } : { cable_id: component.cableId };
      const { error } = await ctx.supabase.from('event_equipment').insert({ event_id: offer.event_id, ...row, quantity: count, status: 'reserved', offer_id: offerId });
      if (error) fail(error.message || 'Błąd podczas dodawania komponentów');
    }
  }
  const { error: deleteError } = await ctx.supabase.from('offer_equipment_substitutions').delete().eq('offer_id', offerId).eq('from_item_id', target.replacesId);
  if (deleteError) fail(deleteError.message || 'Błąd podczas zapisywania substytucji');
  const { error } = await ctx.supabase.from('offer_equipment_substitutions').insert({ offer_id: offerId, from_item_id: target.replacesId, to_item_id: toId, qty: quantity });
  if (error) fail(error.message || 'Błąd podczas zapisywania substytucji');
  return offerReservation(ctx, offerId, packageId);
}

// MARK: Akceptacja i rezerwacja

/** Komunikat po akceptacji (jak w `ReserveEquipmentModal`): rezerwacja, sama oferta albo akceptacja bez rezerwacji sprzętu. */
function acceptanceMessage(kind: 'reserved' | 'offer' | 'none', rejected: number) {
  if (kind === 'reserved') {
    return rejected > 0 ? `Sprzęt zarezerwowany pomyślnie. Odrzucono ${rejected} pozostałych ofert.` : 'Sprzęt został zarezerwowany pomyślnie';
  }
  const base = kind === 'none' ? 'Oferta zaakceptowana bez rezerwacji sprzętu' : 'Oferta została zaakceptowana';
  return rejected > 0 ? `${base}. Odrzucono ${rejected} pozostałych ofert.` : base;
}

/**
 * „Potwierdź rezerwację” / „Potwierdź ofertę”: zaznaczony dostępny sprzęt i zaakceptowane braki (ilości z bieżącej
 * dostępności), akceptowany pakiet, a przy nowej akceptacji — opcjonalnie potwierdzenie realizacji do klienta.
 */
export async function confirmOfferReservation(ctx: NativeContext, body: Row, accessToken: string) {
  const offerId = uuid(body.id);
  const { offer, packages, packageMode } = await context(ctx, offerId);
  const packageId = packageMode ? packages.find((pkg) => pkg.id === text(body.packageId))?.id || null : null;
  if (packageMode && !packageId) fail('Wybierz akceptowany pakiet.');
  if ((await resourceIssues(ctx, offerId, packageId)).length) fail('Przed akceptacją uzupełnij konfigurację wskazanych pozycji oferty.');
  const equipment = await equipmentOf(ctx, offerId, packageId);
  const selected = new Set((Array.isArray(body.items) ? body.items : []).map(text));
  const shortages = new Set((Array.isArray(body.shortages) ? body.shortages : []).map(text));
  const items = equipment.filter((item) => selected.has(item.key) && !item.conflict)
    .map((item) => ({ item_type: item.type, item_id: item.itemId, qty: item.required }));
  const accepted = equipment.filter((item) => shortages.has(item.key))
    .map((item) => ({ item_type: item.type, item_id: item.itemId, shortage_qty: item.shortage }));
  // Bez zaznaczonego sprzętu i braków oferta jest akceptowana bez rezerwacji (sprzęt z produktów nie trafia do wydarzenia).
  const withoutEquipment = !items.length && !accepted.length;

  const isNew = offer.status !== 'accepted';
  const sendConfirmation = body.sendConfirmation === true && isNew;
  const expected = text(body.expectedRecipientEmail);
  if (sendConfirmation) {
    const preview = await eventConfirmationPreview(ctx, String(offer.event_id)).catch(() => null);
    if (!preview?.recipientEmail || preview.recipientEmail !== expected || preview.eventId !== String(offer.event_id)) {
      fail('Dane akceptacji lub odbiorcy zmieniły się. Otwórz okno ponownie przed wysłaniem potwierdzenia.');
    }
  }

  const { data, error } = await ctx.supabase.rpc('reserve_selected_equipment', {
    p_offer_id: offerId, p_items: items, p_accepted_shortages: accepted, p_package_id: packageId,
  });
  if (error) fail(error.message || 'Błąd podczas rezerwacji sprzętu');
  const result = (data || {}) as Row;
  if (!result.success) fail(text(result.error) || 'Nie potwierdzono zapisania akceptacji i rezerwacji.');

  let confirmation: Row | null = null;
  if (sendConfirmation) {
    try {
      const sent = await sendEventConfirmation(ctx, accessToken, String(offer.event_id), expected);
      confirmation = { sent: true, message: `Oferta zaakceptowana. Potwierdzenie wysłano do ${sent.recipientEmail}` };
    } catch (mailError) {
      confirmation = { sent: false, message: `Oferta i rezerwacja zostały zapisane. ${(mailError as Error).message || 'Nie potwierdzono wysłania wiadomości.'}` };
    }
  }
  const rejected = Number(result.rejected_offers_count) || 0;
  return {
    message: acceptanceMessage(withoutEquipment ? (equipment.length ? 'none' : 'offer') : 'reserved', rejected),
    confirmation,
    eventId: String(offer.event_id),
    offer: await offerDetail(ctx, offerId),
  };
}
