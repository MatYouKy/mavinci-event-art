import 'server-only';
import { randomUUID } from 'node:crypto';
import type { NativeContext } from './auth';
import { can } from './auth';
import { collectionItems, collectionState, invalidateNativeSync } from './sync';
import {
  checkVisualProfile, VISUAL_MODEL_BUCKET, visualCatalog, visualCatalogItem, visualModelColumns, visualModelExtensionOk, visualModelFromRow,
  visualModelPaths, visualModelReport, visualModelRotatedReport, visualModelSummary, visualProfileColumns, visualProfileFromRow, visualProfileSummary,
  type VisualModel,
} from '@/lib/CRM/equipment/visualProfile';
import { CadServiceError, convertEquipmentModel } from './cadService';
import { FIXTURE_LIBRARY_TABLE, checkFixtureDefinition, fixtureLibraryFromRow } from '@/lib/CRM/equipment/fixtureLibrary';

/*
 * Magazyn na Macu (`/crm/equipment`): katalog sprzętu i zestawów jak `getEquipmentFeed` (z liczbą sztuk i dostępnych),
 * słowniki (kategorie, lokalizacje, wtyki) i karta sprzętu jak `/crm/equipment/[id]` (`getEquipmentDetails`, jednostki,
 * historia zmian, wpis katalogu wizualizatora). Tokenem pracownika — RLS jak w przeglądarce.
 */

export const WAREHOUSE_SET = 'warehouse-catalog';
/** Pełne karty sprzętu (dane, jednostki, skład, galeria, pliki, historia) — cały magazyn na dysku Maca. */
export const WAREHOUSE_DETAILS_SET = 'warehouse-details';
/** Zestawy z pozycjami (`/crm/equipment/kits`). */
export const WAREHOUSE_KITS_SET = 'warehouse-kits';
/** Przewody (`/crm/equipment/cables`) z historią stanu. */
export const WAREHOUSE_CABLES_SET = 'warehouse-cables';
/** Sprzęt wynajmu od podwykonawców (`/crm/equipment/rental`). */
export const WAREHOUSE_RENTAL_SET = 'warehouse-rental';
const PAGE = 1000;

export type Row = Record<string, any>;
type Item = { id: string; item: Record<string, unknown> };

export const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));
export const num = (value: unknown) => (value == null || value === '' || Number.isNaN(Number(value)) ? null : Number(value));

export async function pages(build: () => any): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
  }
}

export function warehouseAccess(ctx: NativeContext) {
  return {
    canView: can(ctx.employee, 'equipment_view') || can(ctx.employee, 'equipment_manage'),
    canManage: can(ctx.employee, 'equipment_manage'),
    canCreate: can(ctx.employee, 'equipment_manage') || can(ctx.employee, 'equipment_create'),
  };
}

async function loadCatalog(ctx: NativeContext): Promise<Item[]> {
  const s = ctx.supabase;
  const [items, kits] = await Promise.all([
    pages(() => s.from('equipment_items')
      .select('id,name,warehouse_category_id,brand,model,thumbnail_url,description,created_at,is_active,total_quantity,cable_specs,cable_stock_quantity,equipment_units:equipment_units(id,status)')
      .is('deleted_at', null)),
    pages(() => s.from('equipment_kits').select('id,name,warehouse_category_id,thumbnail_url,description,created_at,is_active').is('deleted_at', null)),
  ]);
  return [
    ...items.map((row) => {
      const units = Array.isArray(row.equipment_units) ? row.equipment_units : [];
      return {
        id: `item:${row.id}`,
        item: {
          key: `item:${row.id}`, id: String(row.id), kind: 'item', name: text(row.name), brand: text(row.brand), model: text(row.model),
          categoryId: row.warehouse_category_id || null, thumbnailUrl: row.thumbnail_url || null, description: text(row.description),
          createdAt: row.created_at || null, active: row.is_active !== false,
          unitsTotal: units.length, unitsAvailable: units.filter((unit: Row) => unit.status === 'available').length,
          simpleQuantity: row.cable_specs ? Number(row.cable_stock_quantity) || 0 : null,
          // Sprawne sztuki do kompletowania zestawów jak `usableEquipmentStock`.
          usable: row.is_active === false ? 0 : units.length
            ? units.filter((unit: Row) => ['available', 'reserved', 'in_use'].includes(unit.status)).length
            : Math.max(0, Number(row.total_quantity) || 0),
        },
      };
    }),
    ...kits.map((row) => ({
      id: `kit:${row.id}`,
      item: {
        key: `kit:${row.id}`, id: String(row.id), kind: 'kit', name: text(row.name), brand: '', model: '',
        categoryId: row.warehouse_category_id || null, thumbnailUrl: row.thumbnail_url || null, description: text(row.description),
        createdAt: row.created_at || null, active: row.is_active !== false, unitsTotal: 0, unitsAvailable: 0, simpleQuantity: null, usable: 0,
      },
    })),
  ];
}

/** Zbiory magazynu synchronizowane z Makiem (skrót zbioru → zmienione koszyki → pozycje). */
const SETS = {
  catalog: { name: WAREHOUSE_SET, load: loadCatalog },
  details: { name: WAREHOUSE_DETAILS_SET, load: (ctx: NativeContext) => loadDetailItems(ctx) },
  kits: { name: WAREHOUSE_KITS_SET, load: (ctx: NativeContext) => loadKits(ctx) },
  cables: { name: WAREHOUSE_CABLES_SET, load: (ctx: NativeContext) => loadCables(ctx) },
  rental: { name: WAREHOUSE_RENTAL_SET, load: (ctx: NativeContext) => loadRental(ctx) },
} as const;
export type WarehouseSetKey = keyof typeof SETS;
export const warehouseSetKeys = Object.keys(SETS) as WarehouseSetKey[];
export const isWarehouseSet = (value: unknown): value is WarehouseSetKey => typeof value === 'string' && value in SETS;
export const warehouseSetState = (ctx: NativeContext, key: WarehouseSetKey, hash?: string) =>
  collectionState(ctx, SETS[key].name, SETS[key].load, hash);
export const warehouseSetItems = (ctx: NativeContext, key: WarehouseSetKey, buckets: unknown[]) =>
  collectionItems(ctx, SETS[key].name, SETS[key].load, buckets);
export const warehouseState = (ctx: NativeContext, hash?: string) => warehouseSetState(ctx, 'catalog', hash);
export const warehouseItems = (ctx: NativeContext, buckets: unknown[]) => warehouseSetItems(ctx, 'catalog', buckets);
export const invalidateWarehouse = () => invalidateNativeSync(Object.values(SETS).map((set) => set.name));

/** Słowniki: kategorie (z właściwościami `special_properties`), lokalizacje magazynowe, typy wtyków i przeznaczenia przewodów. */
export async function warehouseDictionaries(ctx: NativeContext) {
  const s = ctx.supabase;
  const [categories, locations, connectors, cableCategories] = await Promise.all([
    s.from('warehouse_categories').select('id,parent_id,name,description,color,level,order_index,special_properties').eq('is_active', true)
      .order('level', { ascending: true }).order('order_index', { ascending: true }),
    s.from('storage_locations').select('id,name').eq('is_active', true).order('name'),
    s.from('connector_types').select('id,name,description,common_uses,thumbnail_url,is_active').order('name'),
    s.from('cable_categories').select('id,parent_id,name,description,color,order_index,is_active').order('order_index').order('name'),
  ]);
  for (const result of [categories, locations, connectors]) if (result.error) throw result.error;
  const properties = (value: unknown) => (Array.isArray(value) ? value : [])
    .filter((p: Row) => typeof p?.name === 'string' && p.name.trim()).map((p: Row) => ({ name: String(p.name), value: p.value === true }));
  return {
    categories: (categories.data || []).map((row: Row) => ({
      id: String(row.id), parentId: row.parent_id || null, name: text(row.name), description: text(row.description), color: text(row.color),
      level: Number(row.level) || 1, order: Number(row.order_index) || 0,
      flags: Object.fromEntries((Array.isArray(row.special_properties) ? row.special_properties : [])
        .filter((p: Row) => typeof p?.name === 'string' && typeof p?.value === 'boolean').map((p: Row) => [p.name, p.value])),
      properties: properties(row.special_properties),
    })),
    locations: (locations.data || []).map((row: Row) => ({ id: String(row.id), name: text(row.name) })),
    connectors: (connectors.data || []).map((row: Row) => ({
      id: String(row.id), name: text(row.name), thumbnailUrl: row.thumbnail_url || null, description: text(row.description),
      commonUses: text(row.common_uses), active: row.is_active !== false,
    })),
    // Brak tabeli (migracja nie wdrożona) nie blokuje magazynu — lista przeznaczeń będzie pusta.
    cableCategories: cableCategories.error ? [] : (cableCategories.data || []).map((row: Row) => ({
      id: String(row.id), parentId: row.parent_id || null, name: text(row.name), description: text(row.description),
      color: text(row.color) || '#d3bb73', order: Number(row.order_index) || 0, active: row.is_active !== false,
    })),
  };
}

const unitItem = (row: Row) => ({
  id: String(row.id), serial: text(row.unit_serial_number), status: text(row.status) || 'available',
  locationId: row.location_id || null, locationName: text(row.storage_locations?.name), notes: text(row.condition_notes),
  purchaseDate: text(row.purchase_date), lastServiceDate: text(row.last_service_date), repairDate: text(row.estimated_repair_date),
  thumbnailUrl: row.thumbnail_url || null, createdAt: row.created_at || null,
});

const group = (rows: Row[], key: string) => {
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const id = row[key] ? String(row[key]) : '';
    if (!id) continue;
    const list = map.get(id);
    if (list) list.push(row); else map.set(id, [row]);
  }
  return map;
};
const specs = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value)
  ? Object.entries(value as Row).map(([key, v]) => ({ key, value: text(v) })) : []);
const time = (value: unknown) => (typeof value === 'string' ? Date.parse(value) || 0 : 0);

/**
 * Karty sprzętu jak `/crm/equipment/[id]`: dane, flagi kategorii (dziecko nadpisuje rodzica), jednostki, skład zestawu
 * (`equipment_components`) i elementy powiązane (`equipment_compatible_items`), galeria, pliki i historia zmian.
 * Bez `ids` — cały magazyn (zbiór `warehouse-details` synchronizowany na dysk Maca).
 */
async function buildDetails(ctx: NativeContext, ids?: string[]) {
  const s = ctx.supabase;
  const scope = (query: any, column: string) => (ids ? query.in(column, ids) : query);
  const [items, categories, units, history, images, files, components, compatible, visual, fixtures] = await Promise.all([
    pages(() => scope(s.from('equipment_items').select('*').is('deleted_at', null), 'id')),
    pages(() => s.from('warehouse_categories').select('id,parent_id,special_properties')),
    pages(() => scope(s.from('equipment_units').select('*, storage_locations:storage_locations(id,name)'), 'equipment_id')),
    pages(() => scope(s.from('equipment_edit_history')
      .select('id,equipment_id,field_name,old_value,new_value,change_type,changed_at,employees:employees(name,surname)'), 'equipment_id')),
    pages(() => scope(s.from('equipment_images').select('*'), 'equipment_id')),
    pages(() => scope(s.from('equipment_files').select('*'), 'equipment_id')),
    pages(() => scope(s.from('equipment_components')
      .select('*, equipment_items:equipment_items!equipment_components_component_equipment_id_fkey(id,name,model,brand,thumbnail_url)'), 'equipment_id')),
    pages(() => scope(s.from('equipment_compatible_items').select(`*,
      compatible_equipment:compatible_equipment_id(id,name,model,brand,thumbnail_url,cable_stock_quantity,equipment_units(id,status)),
      compatible_kit:compatible_kit_id(id,name,thumbnail_url,equipment_kit_items(quantity,equipment:equipment_items(name,model))),
      compatible_cable:compatible_cable_id(id,name,thumbnail_url,stock_quantity,stock_unit,length_meters)`), 'equipment_id')),
    visualRows(ctx, { ids }),
    // Biblioteka lamp (u499); przed migracją 20261215180000 tabeli nie ma — karty bez opisu lampy.
    pages(() => scope(s.from(FIXTURE_LIBRARY_TABLE).select('equipment_id,definition,updated_at'), 'equipment_id')).catch(() => [] as Row[]),
  ]);
  const categoryById = new Map(categories.map((row) => [String(row.id), row]));
  const props = (value: unknown) => new Map((Array.isArray(value) ? value : [])
    .filter((p: Row) => typeof p?.value === 'boolean').map((p: Row) => [String(p.name), p.value as boolean]));
  const unitsBy = group(units, 'equipment_id');
  const historyBy = group(history, 'equipment_id');
  const imagesBy = group(images, 'equipment_id');
  const filesBy = group(files, 'equipment_id');
  const componentsBy = group(components, 'equipment_id');
  const compatibleBy = group(compatible, 'equipment_id');
  const visualBy = new Map(visual.map((row) => [String(row.equipment_id), row]));
  const fixtureBy = new Map((fixtures as Row[]).flatMap((row) => {
    const entry = fixtureLibraryFromRow(row);
    return entry ? [[entry.equipmentId, entry] as const] : [];
  }));
  const out = new Map<string, Record<string, unknown>>();
  for (const row of items) {
    const id = String(row.id);
    const category = row.warehouse_category_id ? categoryById.get(String(row.warehouse_category_id)) : null;
    const parent = category?.parent_id ? categoryById.get(String(category.parent_id)) : null;
    const own = props(category?.special_properties);
    const inherited = props(parent?.special_properties);
    const flag = (name: string) => own.get(name) ?? inherited.get(name) ?? false;
    const power = (row.power_specs || {}) as Row;
    const dims = (row.dimensions_cm || null) as Row | null;
    const cable = (row.cable_specs || null) as Row | null;
    const gallery = (imagesBy.get(id) || [])
      .sort((a, b) => Number(b.is_primary === true) - Number(a.is_primary === true) || (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
      .map((img) => ({
        id: String(img.id), url: text(img.image_url), title: text(img.title), primary: img.is_primary === true,
        order: Number(img.sort_order) || 0, createdAt: img.created_at || null,
      }));
    const documents = (filesBy.get(id) || []).sort((a, b) => time(b.created_at) - time(a.created_at)).map((f) => ({
      id: String(f.id), name: text(f.file_name), path: text(f.file_path), url: text(f.file_url), size: Number(f.file_size) || 0,
      mime: text(f.mime_type), createdAt: f.created_at || null,
    }));
    const parts = (componentsBy.get(id) || []).sort((a, b) => time(a.created_at) - time(b.created_at)).map((c) => ({
      id: String(c.id), name: text(c.component_name), quantity: Number(c.quantity) || 1, description: text(c.description),
      included: c.is_included !== false, integral: c.is_integral === true, optional: c.is_optional === true,
      equipmentId: c.component_equipment_id || null, thumbnailUrl: c.thumbnail_url || c.equipment_items?.thumbnail_url || null,
      specs: specs(c.technical_specs),
    }));
    const related = (compatibleBy.get(id) || [])
      .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0) || time(a.created_at) - time(b.created_at))
      .flatMap((r) => {
        const eq = r.compatible_equipment as Row | null;
        const kit = r.compatible_kit as Row | null;
        const cab = r.compatible_cable as Row | null;
        const target = kit || cab || eq;
        if (!target) return [];
        const kind = kit ? 'kit' : cab ? 'cable' : 'equipment';
        // Dostępność jak `getAvailableQuantity` w CRM: przewód — stan, sprzęt — ilość przewodów albo liczba jednostek.
        const available = kind === 'kit' ? null : kind === 'cable' ? Number(cab?.stock_quantity) || 0
          : Number(eq?.cable_stock_quantity) > 0 ? Number(eq?.cable_stock_quantity) : Array.isArray(eq?.equipment_units) ? eq!.equipment_units.length : 0;
        return [{
          id: String(r.id), kind, targetId: String(target.id), name: text(target.name), brand: text(eq?.brand), model: text(eq?.model),
          thumbnailUrl: target.thumbnail_url || null, type: ['required', 'recommended', 'optional'].includes(r.compatibility_type) ? r.compatibility_type : 'optional',
          group: text(r.compatibility_group), quantity: Number(r.quantity) || 1, mode: r.quantity_mode === 'fixed' ? 'fixed' : 'per_item',
          notes: text(r.notes), order: Number(r.display_order) || 0, available,
          unit: kind === 'cable' && cab?.stock_unit === 'meter' ? 'm' : 'szt.',
          lengthMeters: num(cab?.length_meters),
          kitItems: kind === 'kit' ? (Array.isArray(kit?.equipment_kit_items) ? kit!.equipment_kit_items : []).map((i: Row) =>
            `${text(i.equipment?.name)}${i.equipment?.model ? ` ${i.equipment.model}` : ''} x${Number(i.quantity) || 1}`) : [],
        }];
      });
    out.set(id, {
      id, name: text(row.name), brand: text(row.brand), model: text(row.model), description: text(row.description),
      notes: text(row.notes), thumbnailUrl: row.thumbnail_url || null, manualUrl: text(row.user_manual_url),
      categoryId: row.warehouse_category_id || null, locationId: row.storage_location_id || null,
      weightKg: num(row.weight_kg),
      dimensions: dims ? { length: num(dims.length), width: num(dims.width), height: num(dims.height) } : null,
      cable: cable ? { lengthMeters: num(cable.length_meters), connectorIn: text(cable.connector_in), connectorOut: text(cable.connector_out) } : null,
      cableStockQuantity: Number(row.cable_stock_quantity) || 0,
      purchaseDate: text(row.purchase_date), purchasePrice: num(row.purchase_price), currentValue: num(row.current_value),
      depreciationRate: num(row.depreciation_rate), rentalPricePerDay: num(row.rental_price_per_day), warrantyUntil: text(row.warranty_until),
      serialNumber: text(row.serial_number), barcode: text(row.barcode), active: row.is_active !== false,
      power: {
        watts: num(power.power_watts), amps: num(power.current_amps), volts: num(power.voltage_volts) ?? 230,
        phase: power.power_phase === 'three_phase' ? 'three_phase' : 'single_phase',
        inputConnectorId: power.input_connector_type_id || null, outputConnectorId: power.output_connector_type_id || null, notes: text(power.power_notes),
      },
      preCheckAvailable: 'requires_pre_check' in row,
      requiresPreCheck: row.requires_pre_check === true, preCheckInstructions: text(row.pre_check_instructions),
      flags: {
        simpleQuantity: flag('simple_quantity'), requiresSerial: flag('requires_serial'), hideEvents: flag('hide_events'),
        disableUnits: flag('disable_units'), readOnly: flag('read_only'),
      },
      counts: { images: gallery.length, files: documents.length, components: related.length },
      units: (unitsBy.get(id) || []).sort((a, b) => time(b.created_at) - time(a.created_at)).map(unitItem),
      components: parts,
      compatible: related,
      images: gallery,
      files: documents,
      history: (historyBy.get(id) || []).sort((a, b) => time(b.changed_at) - time(a.changed_at)).slice(0, 300).map((h) => ({
        id: String(h.id), field: text(h.field_name), oldValue: text(h.old_value), newValue: text(h.new_value), type: text(h.change_type),
        at: h.changed_at || null, author: [h.employees?.name, h.employees?.surname].filter(Boolean).join(' '),
      })),
      // Katalog wizualizatora (zakładka „Wizualizacja”) — `null`, gdy sprzęt nie ma wpisu; model 3D — `null`, gdy nie wgrano.
      visual: visualProfileFromRow(visualBy.get(id)),
      visualModel: visualModelFromRow(visualBy.get(id)),
      // Biblioteka lamp (zakładka „Biblioteka lampy”): opis lampy w formacie Mavinci LIVE i data zmiany; `null` — brak opisu.
      fixture: fixtureBy.get(id)?.definition ?? null,
      fixtureUpdatedAt: fixtureBy.get(id)?.updatedAt ?? null,
    });
  }
  return out;
}

async function loadDetailItems(ctx: NativeContext): Promise<Item[]> {
  return [...(await buildDetails(ctx))].map(([id, item]) => ({ id, item }));
}

/** Jedna karta sprzętu (ten sam kształt co pozycja zbioru `warehouse-details`). */
export async function equipmentDetail(ctx: NativeContext, id: string) {
  return (await buildDetails(ctx, [id])).get(id) ?? null;
}

/** Zestawy jak `fetchKits` (`equipment_kits` z `equipment_kit_items`); nazwy pozycji Mac bierze z kopii katalogu i przewodów. */
async function loadKits(ctx: NativeContext): Promise<Item[]> {
  const rows = await pages(() => ctx.supabase.from('equipment_kits').select('*, equipment_kit_items(*)').is('deleted_at', null));
  return rows.map((row) => ({
    id: String(row.id),
    item: {
      id: String(row.id), name: text(row.name), description: text(row.description), thumbnailUrl: row.thumbnail_url || null,
      categoryId: row.warehouse_category_id || null, quantity: Math.max(1, Number(row.quantity) || 1), active: row.is_active !== false,
      createdAt: row.created_at || null,
      items: (Array.isArray(row.equipment_kit_items) ? row.equipment_kit_items : [])
        .sort((a: Row, b: Row) => (Number(a.order_index) || 0) - (Number(b.order_index) || 0))
        .map((i: Row) => ({
          id: String(i.id), equipmentId: i.equipment_id || null, cableId: i.cable_id || null, quantity: Math.max(1, Number(i.quantity) || 1),
          notes: text(i.notes), order: Number(i.order_index) || 0,
        })),
    },
  }));
}

/** Przewody (`cables`, bez usuniętych) z ostatnimi zmianami stanu — lista, karta i wybór w zestawach. */
async function loadCables(ctx: NativeContext): Promise<Item[]> {
  const [rows, movements] = await Promise.all([
    pages(() => ctx.supabase.from('cables').select('*').is('deleted_at', null)),
    pages(() => ctx.supabase.from('cable_stock_movements')
      .select('id,cable_id,movement_type,quantity_delta,balance_after,reason,created_at,employee:employees!cable_stock_movements_created_by_fkey(name,surname)'))
      .catch(() => [] as Row[]),
  ]);
  const movementsBy = group(movements, 'cable_id');
  return rows.map((row) => ({
    id: String(row.id),
    item: {
      id: String(row.id), name: text(row.name), description: text(row.description), notes: text(row.notes), thumbnailUrl: row.thumbnail_url || null,
      lengthMeters: num(row.length_meters), connectorIn: row.connector_in || null, connectorOut: row.connector_out || null,
      stockQuantity: Number(row.stock_quantity) || 0, stockUnit: row.stock_unit === 'meter' ? 'meter' : 'piece',
      minimumStock: Number(row.minimum_stock_quantity) || 0, trackingMode: row.tracking_mode === 'individual' ? 'individual' : 'quantity',
      directional: row.is_directional === true, categoryId: row.warehouse_category_id || null, cableCategoryId: row.cable_category_id || null,
      locationId: row.storage_location_id || null, purchaseDate: text(row.purchase_date), purchasePrice: num(row.purchase_price),
      currentValue: num(row.current_value), specs: specs(row.technical_specs),
      tags: Array.isArray(row.usage_tags) ? row.usage_tags.map(text) : [], active: row.is_active !== false, createdAt: row.created_at || null,
      movements: (movementsBy.get(String(row.id)) || []).sort((a, b) => time(b.created_at) - time(a.created_at)).slice(0, 100).map((m) => ({
        id: String(m.id), type: text(m.movement_type), delta: Number(m.quantity_delta) || 0, balance: Number(m.balance_after) || 0,
        reason: text(m.reason), at: m.created_at || null, author: [m.employee?.name, m.employee?.surname].filter(Boolean).join(' '),
      })),
    },
  }));
}

/** Sprzęt wynajmu od podwykonawców (`subcontractor_rental_equipment`) jak `getAllRentalEquipment` i karta `/crm/subcontractors/rental/[id]`. */
async function loadRental(ctx: NativeContext): Promise<Item[]> {
  const rows = await pages(() => ctx.supabase.from('subcontractor_rental_equipment').select(`*,
    subcontractor:subcontractors(id,company_name,organization:organizations!subcontractors_organization_id_fkey(id,name,alias,email,phone))`));
  return rows.map((row) => ({
    id: String(row.id),
    item: {
      id: String(row.id), name: text(row.name), description: text(row.description), category: text(row.category),
      categoryId: row.warehouse_category_id || null, quantity: Number(row.quantity_available) || 0, active: row.is_active !== false,
      thumbnailUrl: row.thumbnail_url || null, notes: text(row.notes), vatRate: num(row.vat_rate),
      dailyNet: num(row.daily_price_net), dailyGross: num(row.daily_price_gross), weeklyNet: num(row.weekly_price_net),
      weeklyGross: num(row.weekly_price_gross), monthlyNet: num(row.monthly_price_net), monthlyGross: num(row.monthly_price_gross),
      dailyPrice: num(row.daily_rental_price),
      skills: Array.isArray(row.required_skills) ? row.required_skills.map(text).filter(Boolean) : [],
      images: (Array.isArray(row.images) ? row.images : []).filter((img: Row) => typeof img?.url === 'string')
        .map((img: Row) => ({ url: String(img.url), title: text(img.title), primary: img.isPrimary === true })),
      specifications: row.specifications && typeof row.specifications === 'object' ? JSON.stringify(row.specifications) : '',
      subcontractorId: row.subcontractor?.id || row.subcontractor_id || null,
      company: text(row.subcontractor?.company_name), organization: text(row.subcontractor?.organization?.alias) || text(row.subcontractor?.organization?.name),
      email: text(row.subcontractor?.organization?.email), phone: text(row.subcontractor?.organization?.phone),
      createdAt: row.created_at || null,
    },
  }));
}

// MARK: Katalog wizualizatora (`equipment_visual_profiles`, `docs/wizualizator.md`)

const VISUAL_SELECT = '*, employees:updated_by(name,surname)';
/** Brak tabeli (migracja 20261212140000 jeszcze nie uruchomiona): PostgREST `PGRST205`, PostgreSQL `42P01`. */
const missingTable = (error: { code?: string } | null) => error?.code === 'PGRST205' || error?.code === '42P01';

/**
 * Wpisy katalogu wizualizatora z autorem ostatniej zmiany. Przed migracją karta działa jak dotąd (bez wpisów), chyba że
 * `strict` — wtedy błąd (eksport katalogu).
 */
async function visualRows(ctx: NativeContext, options: { ids?: string[]; select?: string; strict?: boolean } = {}): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const base = ctx.supabase.from('equipment_visual_profiles').select(options.select ?? VISUAL_SELECT);
    const { data, error } = await (options.ids ? base.in('equipment_id', options.ids) : base).order('equipment_id').range(from, from + PAGE - 1);
    if (error) {
      if (missingTable(error) && !options.strict) return [];
      if (missingTable(error)) throw new Error('Katalog wizualizatora nie jest jeszcze dostępny — uruchom migrację 20261212140000.');
      throw error;
    }
    rows.push(...((data || []) as Row[]));
    if (!data || data.length < PAGE) return rows;
  }
}

/**
 * Wpis katalogu wizualizatora z karty sprzętu (Mac: „Wizualizacja” → „Zapisz”, „Usuń z katalogu”): `data.profile` — zapis,
 * `null` — usunięcie wpisu. Zasady jak w CRM (`checkVisualProfile`), opis zmiany w historii karty (`visual_profile`).
 * Zwraca opis błędu albo `null`.
 */
export async function saveVisualProfile(ctx: NativeContext, id: string, data: Row): Promise<string | null> {
  const s = ctx.supabase;
  const { data: item, error: itemError } = await s.from('equipment_items').select('id').eq('id', id).is('deleted_at', null).maybeSingle();
  if (itemError) return itemError.message || 'Błąd podczas zapisywania';
  if (!item) return 'Nie znaleziono sprzętu.';
  const { data: current, error: readError } = await s.from('equipment_visual_profiles').select('*').eq('equipment_id', id).maybeSingle();
  if (missingTable(readError)) return 'Katalog wizualizatora nie jest jeszcze dostępny — uruchom migrację 20261212140000.';
  if (readError) return readError.message || 'Błąd podczas zapisywania';
  const before = visualProfileSummary(visualProfileFromRow(current as Row | null));
  let after: string | null = null;
  if (data.profile === null) {
    if (!current) return null;
    const { data: removed, error } = await s.from('equipment_visual_profiles').delete().eq('equipment_id', id).select('equipment_id');
    if (error) return error.message || 'Błąd podczas usuwania';
    if (!removed?.length) return 'Nie masz uprawnień do zmiany katalogu wizualizatora.';
    await removeModelFiles(ctx, visualModelFromRow(current as Row));
  } else {
    const check = checkVisualProfile(data.profile);
    if (!check.profile) return check.error;
    after = visualProfileSummary(check.profile);
    const { data: saved, error } = await s.from('equipment_visual_profiles')
      .upsert({ equipment_id: id, ...visualProfileColumns(check.profile) }, { onConflict: 'equipment_id' }).select('equipment_id');
    if (error) return error.message || 'Błąd podczas zapisywania';
    if (!saved?.length) return 'Nie masz uprawnień do zmiany katalogu wizualizatora.';
  }
  if (before !== after) {
    const { error: historyError } = await s.from('equipment_edit_history').insert({
      equipment_id: id, employee_id: ctx.employee.id, field_name: 'visual_profile', old_value: before, new_value: after,
      change_type: !current ? 'create' : after == null ? 'delete' : 'update',
    });
    if (historyError) console.error('[native-warehouse] history', historyError.message);
  }
  invalidateWarehouse();
  return null;
}

// MARK: Model 3D sprzętu (`equipment-models`, wizualizator na serwerze — `cadService.ts`)

async function removeModelFiles(ctx: NativeContext, model: VisualModel | null) {
  if (!model) return;
  const { error } = await ctx.supabase.storage.from(VISUAL_MODEL_BUCKET).remove([model.glbPath, model.usdzPath, model.previewPath]);
  if (error) console.error('[native-warehouse] model remove', error.message);
}

type ModelOptions = { unit?: string | null; up?: string | null; rotation?: number | null; withoutCardSize?: boolean };

/**
 * Zamiana w wizualizatorze i zapis: GLB, USDZ i podgląd PNG w `equipment-models`, pola modelu we wpisie, poprzednie pliki
 * usunięte, zmiana w historii karty (`visual_model`). `adjust` — poprawka raportu (np. obrót liczony od poprzedniego modelu).
 */
async function convertAndStore(
  ctx: NativeContext, id: string, source: Uint8Array | ReadableStream<Uint8Array>, filename: string, sourceName: string, options: ModelOptions,
  adjust?: (report: VisualModel['report']) => VisualModel['report'],
): Promise<{ error: string } | { model: VisualModel }> {
  const s = ctx.supabase;
  const [{ data: item, error: itemError }, { data: current, error: readError }] = await Promise.all([
    s.from('equipment_items').select('id,name,brand,model,dimensions_cm,weight_kg,total_quantity').eq('id', id).is('deleted_at', null).maybeSingle(),
    s.from('equipment_visual_profiles').select('*').eq('equipment_id', id).maybeSingle(),
  ]);
  if (itemError || readError) return { error: (itemError || readError)?.message || 'Błąd podczas zapisywania' };
  if (!item) return { error: 'Nie znaleziono sprzętu.' };
  const profile = visualProfileFromRow(current as Row | null);
  if (!profile) return { error: 'Najpierw zapisz wpis w katalogu wizualizatora (rodzaj sprzętu i wymiary).' };
  let converted;
  try {
    const size = options.withoutCardSize ? null : visualCatalogItem(item as Row & { id: string }, profile).catalog.size_m;
    converted = await convertEquipmentModel(source, filename, { size, unit: options.unit, up: options.up, rotation: options.rotation });
  } catch (error) {
    if (error instanceof CadServiceError) return { error: error.message };
    throw error;
  }
  const paths = visualModelPaths(id, `${Date.now()}-${randomUUID().slice(0, 8)}`);
  const files: [string, Uint8Array, string][] = [
    [paths.glbPath, converted.glb, 'model/gltf-binary'],
    [paths.usdzPath, converted.usdz, 'model/vnd.usdz+zip'],
    [paths.previewPath, converted.preview, 'image/png'],
  ];
  const bucket = s.storage.from(VISUAL_MODEL_BUCKET);
  for (const [path, data, contentType] of files) {
    const { error } = await bucket.upload(path, data, { contentType, cacheControl: '31536000', upsert: false });
    if (error) {
      await bucket.remove(files.map(([p]) => p));
      return { error: `Błąd podczas zapisywania modelu: ${error.message}` };
    }
  }
  const report = visualModelReport(converted.report);
  const now = new Date().toISOString();
  const model: VisualModel = { ...paths, sourceName: sourceName.slice(-255), updatedAt: now, report: adjust ? adjust(report) : report };
  const { data: saved, error } = await s.from('equipment_visual_profiles').update(visualModelColumns(model, now))
    .eq('equipment_id', id).select('equipment_id');
  if (error || !saved?.length) {
    await bucket.remove(files.map(([p]) => p));
    return { error: error?.message || 'Nie masz uprawnień do zmiany katalogu wizualizatora.' };
  }
  const before = visualModelFromRow(current as Row);
  await removeModelFiles(ctx, before);
  await modelHistory(ctx, id, before, model);
  invalidateWarehouse();
  return { model };
}

/**
 * Model 3D od producenta (zakładka „Wizualizacja” → „Model 3D”): wizualizator na serwerze dopasowuje go do wymiarów z karty.
 * `body` — treść żądania (plik) przekazywana strumieniem, bez trzymania w pamięci. `options` — poprawki dopasowania
 * (jednostka, oś pionowa, obrót wokół pionu).
 */
export async function uploadVisualModel(
  ctx: NativeContext, id: string, name: string, body: ReadableStream<Uint8Array>, options: ModelOptions = {},
) {
  if (!visualModelExtensionOk(name)) return { error: `Nieobsługiwany plik ${name}.` };
  return convertAndStore(ctx, id, body, name, name, options);
}

/**
 * Obrót zapisanego modelu wokół pionu (np. 180°, gdy przód modelu wyszedł z tyłu) — z zapisanego GLB (metry, Y w górę),
 * bez ponownego wgrywania pliku od producenta i bez dopasowania do karty (to by cofnęło obrót o 90°). Raport zachowuje
 * jednostkę i oś pliku od producenta; różnica z kartą liczona na nowo.
 */
export async function rotateVisualModel(ctx: NativeContext, id: string, degrees: number) {
  const { data: row, error } = await ctx.supabase.from('equipment_visual_profiles').select('*').eq('equipment_id', id).maybeSingle();
  if (error) return { error: error.message || 'Błąd podczas zapisywania' };
  const current = visualModelFromRow(row as Row | null);
  if (!current) return { error: 'Ten sprzęt nie ma modelu 3D.' };
  const { data: glb, error: downloadError } = await ctx.supabase.storage.from(VISUAL_MODEL_BUCKET).download(current.glbPath);
  if (downloadError || !glb) return { error: `Nie udało się pobrać modelu: ${downloadError?.message || 'brak pliku'}` };
  return convertAndStore(ctx, id, new Uint8Array(await glb.arrayBuffer()), 'model.glb', current.sourceName,
    { unit: 'm', up: 'Y', rotation: degrees, withoutCardSize: true },
    (report) => visualModelRotatedReport(current.report, report.size, degrees));
}

/** Usunięcie modelu 3D z karty (pliki i pola wpisu), z historią karty. Zwraca opis błędu albo `null`. */
export async function deleteVisualModel(ctx: NativeContext, id: string): Promise<string | null> {
  const s = ctx.supabase;
  const { data: current, error: readError } = await s.from('equipment_visual_profiles').select('*').eq('equipment_id', id).maybeSingle();
  if (readError) return readError.message || 'Błąd podczas usuwania';
  const before = visualModelFromRow(current as Row | null);
  if (!before) return null;
  const { data: saved, error } = await s.from('equipment_visual_profiles').update(visualModelColumns(null, new Date().toISOString()))
    .eq('equipment_id', id).select('equipment_id');
  if (error) return error.message || 'Błąd podczas usuwania';
  if (!saved?.length) return 'Nie masz uprawnień do zmiany katalogu wizualizatora.';
  await removeModelFiles(ctx, before);
  await modelHistory(ctx, id, before, null);
  invalidateWarehouse();
  return null;
}

async function modelHistory(ctx: NativeContext, id: string, before: VisualModel | null, after: VisualModel | null) {
  const { error } = await ctx.supabase.from('equipment_edit_history').insert({
    equipment_id: id, employee_id: ctx.employee.id, field_name: 'visual_model', old_value: visualModelSummary(before),
    new_value: visualModelSummary(after), change_type: !before ? 'create' : !after ? 'delete' : 'update',
  });
  if (error) console.error('[native-warehouse] history', error.message);
}

/** Adresy plików modelu na godzinę (podgląd, GLB, USDZ — Quick Look na Macu, AR Quick Look na iPhonie). */
export async function visualModelLinks(ctx: NativeContext, id: string) {
  const { data: row, error } = await ctx.supabase.from('equipment_visual_profiles').select('*').eq('equipment_id', id).maybeSingle();
  if (error) throw error;
  const model = visualModelFromRow(row as Row | null);
  if (!model) return { model: null, links: null };
  const { data: signed, error: signError } = await ctx.supabase.storage.from(VISUAL_MODEL_BUCKET)
    .createSignedUrls([model.previewPath, model.glbPath, model.usdzPath], 3600);
  if (signError) throw signError;
  const url = (path: string) => signed?.find((entry) => entry.path === path)?.signedUrl || null;
  return { model, links: { preview: url(model.previewPath), glb: url(model.glbPath), usdz: url(model.usdzPath) } };
}

/**
 * Katalog wizualizatora dla cad-service i edytora sceny (`mavinci-visual-catalog`): sprzęt z wpisem w katalogu (bez usuniętego),
 * wymiary w metrach z orientacją z wpisu, typy Capture, modele MAPP 3D, domyślne ustawienia i braki (np. wymiar na karcie).
 */
export async function visualCatalogExport(ctx: NativeContext) {
  const rows = await visualRows(ctx, {
    select: '*, equipment_items:equipment_id(id,name,brand,model,dimensions_cm,weight_kg,total_quantity,deleted_at)', strict: true,
  });
  const items = rows.flatMap((row) => {
    const equipment = row.equipment_items as Row | null;
    const profile = visualProfileFromRow(row);
    return equipment && !equipment.deleted_at && profile ? [visualCatalogItem(equipment as Row & { id: string }, profile)] : [];
  });
  return visualCatalog(items, new Date().toISOString());
}

// MARK: Zapis karty sprzętu i nowy sprzęt (Mac: `EquipmentCardView` — edycja i dodawanie tym samym formularzem)

const ID_PATTERN = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const numberOrNull = (value: unknown) => {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const dayOrNull = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
const idOrNull = (value: unknown) => (typeof value === 'string' && ID_PATTERN.test(value) ? value : null);
const objectOf = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {});

/** Specyfikacja prądowa jak `normalizePowerSpecs` (domyślnie 230 V, 1 faza). */
function powerSpecs(value: Row) {
  return {
    power_watts: numberOrNull(value.power_watts), current_amps: numberOrNull(value.current_amps),
    voltage_volts: numberOrNull(value.voltage_volts) ?? 230, power_phase: value.power_phase === 'three_phase' ? 'three_phase' : 'single_phase',
    input_connector_type_id: idOrNull(value.input_connector_type_id), output_connector_type_id: idOrNull(value.output_connector_type_id),
    power_notes: textOrNull(value.power_notes),
  };
}

/** Kolumny `equipment_items` z formularza karty (`EquipmentDraft.json`) — te same co `handleSave` w `/crm/equipment/[id]`. */
function equipmentColumns(data: Row, preCheck: boolean) {
  const dims = objectOf(data.dimensions);
  const cable = objectOf(data.cable);
  const power = objectOf(data.power);
  const length = numberOrNull(dims.length), width = numberOrNull(dims.width), height = numberOrNull(dims.height);
  const cableLength = numberOrNull(cable.lengthMeters), connectorIn = textOrNull(cable.connectorIn), connectorOut = textOrNull(cable.connectorOut);
  const stock = numberOrNull(data.cableStockQuantity);
  return {
    name: textOrNull(data.name),
    warehouse_category_id: idOrNull(data.categoryId),
    storage_location_id: idOrNull(data.locationId),
    brand: textOrNull(data.brand), model: textOrNull(data.model), description: textOrNull(data.description),
    thumbnail_url: textOrNull(data.thumbnailUrl), user_manual_url: textOrNull(data.manualUrl),
    weight_kg: numberOrNull(data.weightKg),
    cable_specs: cableLength != null || connectorIn || connectorOut ? { length_meters: cableLength, connector_in: connectorIn, connector_out: connectorOut } : null,
    ...(stock != null ? { cable_stock_quantity: Math.max(0, Math.round(stock)) } : {}),
    dimensions_cm: length != null || width != null || height != null ? { length, width, height } : null,
    purchase_date: dayOrNull(data.purchaseDate), purchase_price: numberOrNull(data.purchasePrice),
    current_value: numberOrNull(data.currentValue), depreciation_rate: numberOrNull(data.depreciationRate),
    rental_price_per_day: numberOrNull(data.rentalPricePerDay), warranty_until: dayOrNull(data.warrantyUntil),
    serial_number: textOrNull(data.serialNumber), barcode: textOrNull(data.barcode), notes: textOrNull(data.notes),
    power_specs: powerSpecs({
      power_watts: power.watts, current_amps: power.amps, voltage_volts: power.volts, power_phase: power.phase,
      input_connector_type_id: power.inputConnectorId, output_connector_type_id: power.outputConnectorId, power_notes: power.notes,
    }),
    // Kolumny kroków realizacji — tylko gdy baza je ma (jak w CRM).
    ...(preCheck ? { requires_pre_check: data.requiresPreCheck === true, pre_check_instructions: textOrNull(data.preCheckInstructions) } : {}),
  };
}

/** Pola zapisywane w historii zmian jak `fieldsToLog` w CRM. */
const HISTORY_FIELDS = [
  'name', 'warehouse_category_id', 'brand', 'model', 'description', 'weight_kg', 'purchase_date', 'purchase_price',
  'rental_price_per_day', 'serial_number', 'power_specs', 'requires_pre_check', 'pre_check_instructions',
];
function historyValue(field: string, value: unknown): string | null {
  if (field === 'requires_pre_check') return value ? 'Tak' : 'Nie';
  if (field === 'power_specs') {
    const specs = powerSpecs(objectOf(value));
    return JSON.stringify(specs, Object.keys(specs).sort());
  }
  if (value == null || value === '') return null;
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Zapis karty sprzętu (Mac „Zapisz”): kolumny jak w CRM i wpisy historii zmian (`equipment_edit_history`). Zwraca opis błędu albo `null`. */
export async function saveEquipment(ctx: NativeContext, id: string, data: Row): Promise<string | null> {
  const s = ctx.supabase;
  const { data: current, error: readError } = await s.from('equipment_items').select('*').eq('id', id).is('deleted_at', null).maybeSingle();
  if (readError) return readError.message || 'Błąd podczas zapisywania';
  if (!current) return 'Nie znaleziono sprzętu.';
  const columns: Row = equipmentColumns(data, 'requires_pre_check' in current);
  if (!columns.name) return 'Nazwa jest wymagana.';
  const { data: updated, error } = await s.from('equipment_items').update(columns).eq('id', id).select('id');
  if (error) return error.message || 'Błąd podczas zapisywania';
  if (!updated?.length) return 'Nie masz uprawnień do edycji tego sprzętu.';
  const history = HISTORY_FIELDS.filter((field) => field in columns).flatMap((field) => {
    const before = historyValue(field, (current as Row)[field]);
    const after = historyValue(field, columns[field]);
    return before === after ? [] : [{
      equipment_id: id, employee_id: ctx.employee.id, field_name: field, old_value: before, new_value: after, change_type: 'update',
    }];
  });
  if (history.length) {
    const { error: historyError } = await s.from('equipment_edit_history').insert(history);
    if (historyError) console.error('[native-warehouse] history', historyError.message);
  }
  invalidateWarehouse();
  return null;
}

/**
 * Nowy sprzęt z pełnej karty (Mac — ten sam formularz co edycja): wszystkie kolumny `equipment_items`, potem stan początkowy jak
 * `/crm/equipment/new` — jednostki z numerami (`equipment_units`), `equipment_stock` (stan i minimum) i wpis
 * „Początkowy stan magazynowy” (`equipment_stock_history`); kategoria z ilością bez numerów — `cable_stock_quantity`.
 * Galerię, pliki i skład aplikacja dodaje zaraz potem tymi samymi operacjami co na karcie.
 */
export async function createEquipment(ctx: NativeContext, data: Row): Promise<{ id?: string; error?: string; warnings: string[] }> {
  const s = ctx.supabase;
  const columns: Row = equipmentColumns(data, true);
  if (!columns.name || !columns.warehouse_category_id) return { error: 'Wypełnij wymagane pola: Nazwa i Kategoria', warnings: [] };
  const { data: category } = await s.from('warehouse_categories').select('id,parent_id,special_properties').eq('id', columns.warehouse_category_id).maybeSingle();
  if (!category) return { error: 'Wybrana kategoria nie istnieje.', warnings: [] };
  const { data: parent } = (category as Row).parent_id
    ? await s.from('warehouse_categories').select('special_properties').eq('id', (category as Row).parent_id).maybeSingle()
    : { data: null };
  const flag = (row: Row | null, name: string) => (Array.isArray(row?.special_properties) ? row!.special_properties : [])
    .find((p: Row) => p?.name === name && typeof p.value === 'boolean')?.value as boolean | undefined;
  const simple = flag(category as Row, 'simple_quantity') ?? flag(parent as Row | null, 'simple_quantity') ?? false;
  const quantity = Math.max(0, Math.min(500, Math.round(Number(data.initialQuantity) || 0)));
  const minimum = Math.max(0, Math.min(100_000, Math.round(Number(data.minStockLevel) || 0)));
  const { cable_stock_quantity: _ignored, ...base } = columns;
  const { data: created, error } = await s.from('equipment_items')
    .insert({ ...base, ...(simple ? { cable_stock_quantity: quantity } : {}), is_active: true }).select('id').single();
  if (error || !created) return { error: error?.message || 'Błąd podczas tworzenia sprzętu', warnings: [] };
  const id = String((created as Row).id);
  const warnings: string[] = [];
  if (!simple && quantity > 0) {
    const prefix = id.slice(0, 8).toUpperCase();
    const units = Array.from({ length: quantity }, (_, index) => ({
      equipment_id: id, unit_serial_number: `${prefix}-${String(index + 1).padStart(3, '0')}`, status: 'available',
      location_id: columns.storage_location_id, purchase_date: columns.purchase_date,
    }));
    const { error: unitsError } = await s.from('equipment_units').insert(units);
    if (unitsError) warnings.push(`Nie udało się utworzyć jednostek: ${unitsError.message}`);
  }
  if (quantity > 0 || minimum > 0) {
    const { error: stockError } = await s.from('equipment_stock')
      .update({ total_quantity: quantity, available_quantity: quantity, min_stock_level: minimum }).eq('equipment_id', id);
    if (stockError) warnings.push(`Nie udało się zapisać stanu magazynowego: ${stockError.message}`);
  }
  if (quantity > 0) {
    const { error: historyError } = await s.from('equipment_stock_history').insert({
      equipment_id: id, change_type: 'purchase', quantity_change: quantity, quantity_after: quantity, employee_id: ctx.employee.id,
      notes: 'Początkowy stan magazynowy',
    });
    if (historyError) warnings.push(`Nie udało się zapisać historii stanu: ${historyError.message}`);
  }
  invalidateWarehouse();
  return { id, warnings };
}

// MARK: Biblioteka lamp (u499)

/**
 * Biblioteka lamp (`equipment_fixture_profiles`, docs/biblioteka-lamp.md): wszystkie wpisy z nazwą, marką i modelem karty — dla
 * Mavinci LIVE (`GET op=fixtureLibrary`) i Maca. Wpisy z opisem, który nie przechodzi sprawdzenia, są pomijane.
 */
export async function fixtureLibraryList(ctx: NativeContext) {
  const { data, error } = await ctx.supabase.from(FIXTURE_LIBRARY_TABLE)
    .select('equipment_id,definition,updated_at,equipment_items:equipment_id(name,brand,model,user_manual_url,deleted_at)');
  if (error) throw error;
  const fixtures = ((data || []) as Row[]).flatMap((row) => {
    const item = row.equipment_items as Row | null;
    const entry = fixtureLibraryFromRow(row);
    if (!entry || !item || item.deleted_at) return [];
    return [{ ...entry, name: String(item.name || ''), brand: item.brand ?? null, model: item.model ?? null, manualUrl: item.user_manual_url ?? null }];
  });
  fixtures.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return { fixtures };
}

/** Zapis opisu lampy na karcie (`definition` — opis w formacie Mavinci LIVE, `null` — usunięcie); błąd jako tekst. */
export async function saveFixtureProfile(ctx: NativeContext, equipmentId: string, definition: unknown): Promise<string | null> {
  if (definition === null) {
    const { error } = await ctx.supabase.from(FIXTURE_LIBRARY_TABLE).delete().eq('equipment_id', equipmentId);
    return error ? error.message : null;
  }
  const check = checkFixtureDefinition(definition);
  if (!check.definition) return check.error;
  const { data, error } = await ctx.supabase.from(FIXTURE_LIBRARY_TABLE)
    .upsert({ equipment_id: equipmentId, definition: check.definition }, { onConflict: 'equipment_id' }).select('equipment_id');
  if (error) return error.message;
  return data?.length ? null : 'Nie masz uprawnień do zmiany biblioteki lamp.';
}
