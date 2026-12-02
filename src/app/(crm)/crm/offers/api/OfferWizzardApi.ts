'use client';

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react';
import { supabase } from '@/lib/supabase/browser';
import type { PostgrestError } from '@supabase/supabase-js';
import type { IEventCategory } from '@/app/(crm)/crm/event-categories/types';
import {
  CreateOfferProductEquipmentArgs,
  IOfferItemDraft,
  IProduct,
  OfferProductEquipmentRow,
} from '../types';
import { deleteOfferWithFiles } from '@/lib/CRM/Offers/deleteOfferWithFiles';

type SupabaseRTKError = {
  status: 'SUPABASE_ERROR' | 'UNKNOWN_ERROR';
  data: {
    message: string;
    code?: string;
    details?: string | null;
    hint?: string | null;
  };
};

const toRtkError = (error: PostgrestError | any): SupabaseRTKError => {
  if (!error) {
    return { status: 'UNKNOWN_ERROR', data: { message: 'Unknown error' } };
  }

  // Supabase PostgrestError shape
  if (typeof error === 'object' && 'message' in error) {
    return {
      status: 'SUPABASE_ERROR',
      data: {
        message: error.message ?? 'Supabase error',
        code: error.code,
        details: error.details ?? null,
        hint: error.hint ?? null,
      },
    };
  }

  return {
    status: 'UNKNOWN_ERROR',
    data: { message: String(error) },
  };
};

export type EquipmentConflictRow = {
  item_type: 'item' | 'kit';
  item_id: string;
  item_name: string;
  required_qty: number;
  total_qty: number;
  reserved_qty: number;
  available_qty: number;
  shortage_qty: number;
  conflict_until: string | null;
  conflicts: any[];
  alternatives: Array<{
    item_type: 'item' | 'kit';
    item_id: string;
    item_name: string;
    total_qty: number;
    reserved_qty: number;
    available_qty: number;
    warehouse_category_id?: string;
  }>;
};

export type SelectedAltMap = Record<
  string,
  {
    item_id: string; // to_item_id
    qty: number;
  }
>;

export interface OrganizationRow {
  id: string;
  name: string;
  nip?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface ContactRow {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  company_name?: string | null;
  contact_type?: string | null;
}

export interface OfferProductCategoryRow {
  id: string;
  name: string;
  icon?: string | null;
  is_active?: boolean;
  display_order?: number | null;
}

export interface EquipmentItemRow {
  id: string;
  name: string;
  brand?: string | null;
  model?: string | null;
}

export interface SubcontractorRow {
  id: string;
  contact_person?: string | null;
  company_name?: string | null;
  specialization?: string[] | null;
  status?: string | null;
}

/** ===== Helpers matching your existing logic ===== */

const buildSubstitutionsForRpc = ({
  selectedAlt,
  conflicts,
}: {
  selectedAlt: SelectedAltMap;
  conflicts: EquipmentConflictRow[];
}) => {
  return (conflicts || [])
    .map((c) => {
      const key = `${c.item_type}|${c.item_id}`;
      const pick = selectedAlt?.[key];
      if (!pick?.item_id) return null;

      return {
        from_item_id: c.item_id,
        to_item_id: pick.item_id,
        qty: pick.qty ?? c.shortage_qty ?? 1,
      };
    })
    .filter(Boolean) as Array<{ from_item_id: string; to_item_id: string; qty: number }>;
};

const buildSubstitutionsForInsert = ({
  offerId,
  selectedAlt,
  conflicts,
}: {
  offerId: string;
  selectedAlt: SelectedAltMap;
  conflicts: EquipmentConflictRow[];
}) => {
  const rows = buildSubstitutionsForRpc({ selectedAlt, conflicts });
  return rows.map((r) => ({ ...r, offer_id: offerId }));
};

/** ===== Payloads ===== */

export type CheckConflictsArgs = {
  eventId: string;
  offerItems: IOfferItemDraft[];
  selectedAlt: SelectedAltMap;
  conflicts: EquipmentConflictRow[]; // potrzebne do zbudowania substitutions payload
};

export type CreateContactIndividualArgs = {
  name: string;
  surname: string;
  email?: string;
  phone?: string;
};

export type CreateOfferWizardArgs = {
  eventId: string;

  clientType: 'individual' | 'business';
  organizationId?: string | null;
  contactId?: string | null;

  offer_number?: string | null;
  valid_until?: string | null;
  notes?: string | null;

  createdByEmployeeId: string;

  offerItems: IOfferItemDraft[];

  // do substitutions:
  selectedAlt: SelectedAltMap;
  conflicts: EquipmentConflictRow[];

  // jeśli chcesz od razu dopiąć sprzęt do eventu po stworzeniu oferty:
  syncEquipmentToEvent?: boolean;
};

export type CreateOfferWizardResult = {
  offerId: string;
  offerNumber: string | null;
};

const tagTypes = [
  'Organizations',
  'Contacts',
  'OfferProducts',
  'OfferProductCategories',
  'EquipmentItems',
  'Subcontractors',
  'OfferConflicts',
  'Offers',
  'Offer',
  'OfferProductEquipment',
] as const;

export const offerWizardApi = createApi({
  reducerPath: 'offerWizardApi',
  baseQuery: fakeBaseQuery<SupabaseRTKError>(),
  tagTypes,
  endpoints: (builder) => ({
    getOffers: builder.query<any[], void>({
      providesTags: (res) =>
        res
          ? [
              { type: 'Offers' as const, id: 'LIST' },
              ...res.map((o: any) => ({ type: 'Offer' as const, id: o.id })),
            ]
          : [{ type: 'Offers' as const, id: 'LIST' }],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('offers')
            .select(
              `
              *,
              organization:organizations!organization_id(id, name, alias, email),
              contact:contacts!contact_id(id, full_name, first_name, last_name, email, phone, mobile),
              contact_person:contacts!contact_id(id, full_name, first_name, last_name, email, phone, mobile),
              event:events!event_id(
                id,
                name,
                event_date,
                financial_source,
                accepted_calculation_id,
                accepted_calculation:event_calculations!accepted_calculation_id(
                  id,
                  name,
                  created_at,
                  is_accepted,
                  event_calculation_items(quantity, unit_price, days, vat_rate)
                ),
                client_type,
                organization_id,
                contact_person_id
              ),
              creator:employees!created_by(name, surname)
            `,
            )
            .order('created_at', { ascending: false });

          if (error) return { error: toRtkError(error) };

          // (opcjonalnie) enrichment jak u Ciebie
          const rows = data ?? [];
          if (rows.length === 0) return { data: rows };

          const orgIds = rows.map((o: any) => o.event?.organization_id).filter(Boolean);
          const contactIds = rows.map((o: any) => o.event?.contact_person_id).filter(Boolean);

          let orgsMap: Record<string, any> = {};
          let contactsMap: Record<string, any> = {};

          if (orgIds.length) {
            const { data: orgs, error: e1 } = await supabase
              .from('organizations')
              .select('id, name, alias')
              .in('id', orgIds);
            if (e1) return { error: toRtkError(e1) };
            orgsMap = Object.fromEntries((orgs || []).map((o: any) => [o.id, o]));
          }

          if (contactIds.length) {
            const { data: contacts, error: e2 } = await supabase
              .from('contacts')
              .select('id, first_name, last_name, company_name')
              .in('id', contactIds);
            if (e2) return { error: toRtkError(e2) };
            contactsMap = Object.fromEntries((contacts || []).map((c: any) => [c.id, c]));
          }

          const enriched = rows.map((offer: any) => {
            const event = offer.event as any;
            if (event) {
              if (event.organization_id && orgsMap[event.organization_id]) {
                event.organization = orgsMap[event.organization_id];
              }
              if (event.contact_person_id && contactsMap[event.contact_person_id]) {
                event.contact = contactsMap[event.contact_person_id];
              }
            }
            return offer;
          });

          return { data: enriched };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    getOfferById: builder.query<any, { offerId: string }>({
      providesTags: (_res, _err, arg) => [{ type: 'Offer' as const, id: arg.offerId }],
      queryFn: async ({ offerId }) => {
        try {
          const { data, error } = await supabase
            .from('offers')
            .select(
              `
              *,
              organization:organizations!organization_id(id, name, alias, email),
              contact:contacts!contact_id(id, full_name, first_name, last_name, email, phone, mobile),
              contact_person:contacts!contact_id(id, full_name, first_name, last_name, email, phone, mobile),
              inquiry:tasks!inquiry_id(id, title, description, inquiry_details, due_date, event_id),
              event:events!event_id(
                id,
                name,
                event_date,
                location,
                financial_source,
                accepted_calculation_id,
                accepted_calculation:event_calculations!accepted_calculation_id(
                  id,
                  name,
                  created_at,
                  is_accepted,
                  event_calculation_items(quantity, unit_price, days, vat_rate)
                ),
                category:event_categories(id, name, default_offer_template_category_id),
                contact:contacts(email, first_name, last_name)
              ),
              last_generated_by_employee:employees!last_generated_by(
                id,
                name,
                surname
              ),
              offer_items(
                id,
                offer_id,
                product_id,
                name,
                description,
                quantity,
                days,
                unit,
                unit_price,
                discount_percent,
                discount_amount,
                subtotal,
                total,
                display_order,
                product_variant_id,
                offer_page_variant_override,
                pricing_configuration,
                variant_prices_net,
                show_variant_prices_in_pdf,
                show_product_variants_in_pdf,
                product_variant:offer_product_variants!product_variant_id(
                  id, product_id, name, short_description, description, benefits,
                  price_net, price_gross, is_recommended, is_active, display_order, quantity_source,
                  offer_image_path, offer_image_alt
                ),
                product:offer_products(
                  english_version,
                  translation_revision,
                  id,
                  name,
                  description,
                  pdf_page_url,
                  pdf_thumbnail_url,
                  offer_image_path,
                  offer_page_variant,
                  pricing_addons,
                  configuration_schema,
                  sales_packages,
                  sales_packages_enabled,
                  quantity_source,
                  product_page_url,
                  offer_requirements,
                  offer_additional_requirements,
                  variants:offer_product_variants(
                    id, product_id, name, short_description, description, benefits,
                    price_net, price_gross, is_recommended, is_active, display_order, quantity_source,
                    offer_image_path, offer_image_alt
                  )
                )
              )
            `,
            )
            .eq('id', offerId)
            .maybeSingle();
    
          if (error) return { error: toRtkError(error) };
          if (!data) return { error: toRtkError({ message: 'Nie znaleziono oferty' }) as any };
    
          return { data };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    updateOfferById: builder.mutation<any, { offerId: string; patch: Record<string, any> }>({
      invalidatesTags: (_res, _err, arg) => [
        { type: 'Offer', id: arg.offerId },
        { type: 'Offers', id: 'LIST' },
      ],
      queryFn: async ({ offerId, patch }) => {
        try {
          const { data, error } = await supabase
            .from('offers')
            .update(patch)
            .eq('id', offerId)
            .select(
              `
              *,
              organization:organizations!organization_id(id, name, alias, email),
              contact:contacts!contact_id(id, full_name, first_name, last_name, email, phone, mobile),
              contact_person:contacts!contact_id(id, full_name, first_name, last_name, email, phone, mobile),
              inquiry:tasks!inquiry_id(id, title, description, inquiry_details, due_date, event_id),
              event:events!event_id(
                id,
                name,
                event_date,
                location,
                financial_source,
                accepted_calculation_id,
                accepted_calculation:event_calculations!accepted_calculation_id(
                  id,
                  name,
                  created_at,
                  is_accepted,
                  event_calculation_items(quantity, unit_price, days, vat_rate)
                ),
                category:event_categories(id, name, default_offer_template_category_id),
                contact:contacts(email, first_name, last_name)
              ),
              last_generated_by_employee:employees!last_generated_by(
                id,
                name,
                surname
              ),
              offer_items(
                id,
                offer_id,
                name,
                description,
                product_id,
                quantity,
                days,
                unit_price,
                discount_percent,
                discount_amount,
                subtotal,
                total,
                display_order,
                product_variant_id,
                offer_page_variant_override,
                pricing_configuration,
                product_variant:offer_product_variants!product_variant_id(
                  id, product_id, name, short_description, description, benefits,
                  price_net, price_gross, is_recommended, is_active, display_order, quantity_source,
                  offer_image_path, offer_image_alt
                ),
                product:offer_products(
                  english_version,
                  translation_revision,
                  id,
                  name,
                  description,
                  pdf_page_url,
                  pdf_thumbnail_url,
                  offer_image_path,
                  offer_page_variant,
                  pricing_addons,
                  configuration_schema,
                  sales_packages,
                  sales_packages_enabled,
                  quantity_source,
                  product_page_url,
                  offer_requirements,
                  offer_additional_requirements,
                  variants:offer_product_variants(
                    id, product_id, name, short_description, description, benefits,
                    price_net, price_gross, is_recommended, is_active, display_order, quantity_source,
                    offer_image_path, offer_image_alt
                  )
                )
              )
            `,
            )
            .maybeSingle();

          if (error) return { error: toRtkError(error) };
          if (!data) return { error: toRtkError({ message: 'Nie znaleziono oferty' }) as any };

          return { data };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    deleteOfferById: builder.mutation<{ success: true }, { offerId: string }>({
      invalidatesTags: (_res, _err, arg) => [
        { type: 'Offer', id: arg.offerId },
        { type: 'Offers', id: 'LIST' },
      ],
      queryFn: async ({ offerId }) => {
        try {
          // Usuwa ofertę wraz z plikami ze storage i CASCADE usuwa powiązane rekordy
          const result = await deleteOfferWithFiles(offerId);
          if (!result.success) {
            return { error: toRtkError(new Error(result.error || 'Failed to delete offer')) };
          }

          return { data: { success: true } };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    /** ===== Step 1 ===== */
    getOrganizations: builder.query<OrganizationRow[], void>({
      providesTags: ['Organizations'],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('organizations')
            .select('id, name, alias, nip, email, phone')
            .order('name');

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as OrganizationRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    getContactsIndividuals: builder.query<ContactRow[], void>({
      providesTags: ['Contacts'],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('contacts')
            .select(
              'id, first_name, last_name, full_name, email, phone, company_name, contact_type',
            )
            .eq('contact_type', 'individual')
            .order('last_name');

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as ContactRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    createContactIndividual: builder.mutation<ContactRow, CreateContactIndividualArgs>({
      invalidatesTags: ['Contacts'],
      queryFn: async (body) => {
        try {
          const { data, error } = await supabase
            .from('contacts')
            .insert([
              {
                name: body.name,
                surname: body.surname,
                email: body.email || null,
                phone: body.phone || null,
                contact_type: 'individual',
              },
            ])
            .select()
            .single();

          if (error) return { error: toRtkError(error) };
          return { data: data as ContactRow };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    /** ===== Step 3 ===== */
    getOfferProducts: builder.query<IProduct[], void>({
      providesTags: ['OfferProducts'],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('offer_products')
            .select(
              `
              *,
              category:event_categories(name, icon_id, custom_icon:custom_icons(id, name, svg_code, preview_color))
            `,
            )
            .eq('is_active', true)
            .order('display_order');

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as IProduct[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    getOfferProductCategories: builder.query<OfferProductCategoryRow[], void>({
      providesTags: ['OfferProductCategories'],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('event_categories')
            .select('*')
            .eq('is_active', true)
            .order('order_index');

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as OfferProductCategoryRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    /** ===== Step 4 (custom items) ===== */
    getEquipmentItems: builder.query<EquipmentItemRow[], void>({
      providesTags: ['EquipmentItems'],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('equipment_items')
            .select('id, name, brand, model')
            .eq('is_active', true)
            .is('deleted_at', null)
            .order('name');

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as EquipmentItemRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    getSubcontractors: builder.query<SubcontractorRow[], void>({
      providesTags: ['Subcontractors'],
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('subcontractors')
            .select('id, contact_person, company_name, specialization, status')
            .eq('status', 'active')
            .order('company_name');

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as SubcontractorRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    /** ===== Conflicts (RPC) ===== */
    checkOfferCartEquipmentConflictsV2: builder.mutation<
      EquipmentConflictRow[],
      CheckConflictsArgs
    >({
      invalidatesTags: ['OfferConflicts'],
      queryFn: async ({ eventId, offerItems, selectedAlt, conflicts }) => {
        try {
          if (!eventId) return { data: [] };

          const payload = (offerItems || [])
            .filter((i) => !!i.product_id)
            .map((i) => ({
              product_id: i.product_id,
              quantity: i.quantity ?? 1, // db: quantity
            }));

          const substitutionsPayload = buildSubstitutionsForRpc({
            selectedAlt,
            conflicts,
          });

          const { data, error } = await supabase.rpc('check_offer_cart_equipment_conflicts_v2', {
            p_event_id: eventId,
            p_items: payload,
            p_substitutions: substitutionsPayload,
          });

          if (error) return { error: toRtkError(error) };

          const rows = Array.isArray(data) ? data : [];
          return { data: rows as EquipmentConflictRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    /** ===== Create whole offer (wizard submit) ===== */
    createOfferWizard: builder.mutation<CreateOfferWizardResult, CreateOfferWizardArgs>({
      // tu możesz dodać invalidacje np. listy ofert/event equipment
      queryFn: async (args) => {
        try {
          const {
            eventId,
            clientType,
            organizationId,
            contactId,
            offer_number,
            valid_until,
            notes,
            createdByEmployeeId,
            offerItems,
            selectedAlt,
            conflicts,
            syncEquipmentToEvent = true,
          } = args;

          if (!eventId?.trim()) {
            return { error: toRtkError({ message: 'Brak ID eventu' }) as any };
          }
          if (!createdByEmployeeId?.trim()) {
            return { error: toRtkError({ message: 'Brak createdByEmployeeId' }) as any };
          }
          if (!offerItems?.length) {
            return { error: toRtkError({ message: 'Brak pozycji w ofercie' }) as any };
          }

          const totalAmount = offerItems.reduce((sum, i) => sum + (i.subtotal ?? 0), 0);

          // 1) offers
          const offerInsert: any = {
            event_id: eventId,
            client_type: clientType,
            organization_id: clientType === 'business' ? (organizationId ?? null) : null,
            // organization_id określa klienta biznesowego, a contact_id zawsze
            // wskazuje osobę kontaktową wybraną dla tej konkretnej oferty.
            contact_id: contactId ?? null,
            valid_until: valid_until || null,
            notes: notes || null,
            status: 'draft',
            total_amount: totalAmount,
            created_by: createdByEmployeeId,
            offer_number: offer_number?.trim() ? offer_number.trim() : null,
          };

          const { data: offerResult, error: offerError } = await supabase
            .from('offers')
            .insert([offerInsert])
            .select()
            .single();

          if (offerError) return { error: toRtkError(offerError) };

          const offerId = offerResult.id as string;

          // 2) offer_items
          const itemsToInsert = offerItems.map((item, index) => ({
            offer_id: offerId,
            product_id:
              item.product_id &&
              typeof item.product_id === 'string' &&
              item.product_id.trim() !== ''
                ? item.product_id
                : null,
            product_variant_id: item.product_variant_id || null,
            name: item.name,
            description: item.description || null,
            quantity: item.quantity,
            days: item.days ?? 1,
            unit: item.unit,
            unit_price: item.unit_price,
            pricing_configuration: item.pricing_configuration || null,
            unit_cost: 0,
            discount_percent: item.discount_percent || 0,
            discount_amount: 0,
            transport_cost: 0,
            logistics_cost: 0,
            display_order: index + 1,
            notes: null,
          }));

          const { error: itemsError } = await supabase.from('offer_items').insert(itemsToInsert);
          if (itemsError) return { error: toRtkError(itemsError) };

          // 3) substitutions (offer_equipment_substitutions)
          const substitutionsPayload = buildSubstitutionsForInsert({
            offerId,
            selectedAlt,
            conflicts,
          });

          if (substitutionsPayload.length > 0) {
            const { error: subsError } = await supabase
              .from('offer_equipment_substitutions')
              .insert(substitutionsPayload);

            if (subsError) return { error: toRtkError(subsError) };
          }

          // 4) (opcjonalnie) sync do event_equipment
          if (syncEquipmentToEvent) {
            const { error: syncErr } = await supabase.rpc('sync_offer_equipment_to_event', {
              p_offer_id: offerId,
            });
            if (syncErr) return { error: toRtkError(syncErr) };
          }

          return {
            data: {
              offerId,
              offerNumber: (offerResult.offer_number ?? null) as string | null,
            },
          };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),
    getOfferProductEquipmentByProductId: builder.query<
      OfferProductEquipmentRow[],
      { productId: string; productVariantId?: string | null }
    >({
      providesTags: (res, _err, arg) =>
        res
          ? [
              { type: 'OfferProductEquipment' as const, id: `PRODUCT:${arg.productId}` },
              ...res.map((r) => ({ type: 'OfferProductEquipment' as const, id: r.id })),
            ]
          : [{ type: 'OfferProductEquipment' as const, id: `PRODUCT:${arg.productId}` }],
      queryFn: async ({ productId, productVariantId = null }) => {
        try {
          let query = supabase
            .from('offer_product_equipment')
            .select(`
              *,
              rental_equipment:subcontractor_rental_equipment(
                id,
                name,
                description,
                thumbnail_url,
                rental_price_per_day:daily_rental_price,
                quantity_available,
                warehouse_category_id,
                warehouse_categories(name)
              ),
              subcontractor:subcontractors(
                id,
                organization:organizations!subcontractors_organization_id_fkey(name, alias)
              )
            `)
            .eq('product_id', productId)
            .is('replaced_by_rental_id', null);

          query = productVariantId
            ? query.eq('product_variant_id', productVariantId)
            : query.is('product_variant_id', null);

          const { data, error } = await query.order('created_at', { ascending: true });

          if (error) return { error: toRtkError(error) };
          return { data: (data ?? []) as OfferProductEquipmentRow[] };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    addOfferProductEquipment: builder.mutation<
      OfferProductEquipmentRow,
      CreateOfferProductEquipmentArgs
    >({
      invalidatesTags: (_res, _err, arg) => [
        { type: 'OfferProductEquipment', id: `PRODUCT:${arg.product_id}` },
      ],
      queryFn: async (arg) => {
        try {
          const base = {
            product_id: arg.product_id,
            product_variant_id: arg.product_variant_id ?? null,
            quantity: arg.quantity ?? 1,
            is_optional: arg.is_optional ?? false,
            notes: arg.notes ?? null,
          };

          const mergeExistingLink = async () => {
            let existingQuery = supabase
              .from('offer_product_equipment')
              .select('*')
              .eq('product_id', arg.product_id);

            existingQuery = arg.product_variant_id
              ? existingQuery.eq('product_variant_id', arg.product_variant_id)
              : existingQuery.is('product_variant_id', null);

            existingQuery = arg.mode === 'item'
              ? existingQuery.eq('equipment_item_id', arg.equipment_item_id)
              : existingQuery.eq('equipment_kit_id', arg.equipment_kit_id);

            const { data: existing, error: existingError } = await existingQuery.maybeSingle();
            if (existingError) throw existingError;
            if (!existing) return null;

            const { data: merged, error: mergeError } = await supabase
              .from('offer_product_equipment')
              .update({
                quantity: Math.max(1, Number(existing.quantity || 0) + Number(arg.quantity || 1)),
                // A required occurrence takes precedence over an optional one.
                is_optional: Boolean(existing.is_optional) && Boolean(arg.is_optional),
                notes: arg.notes?.trim() || existing.notes || null,
                replaced_by_rental_id: null,
              })
              .eq('id', existing.id)
              .select('*')
              .single();

            if (mergeError) throw mergeError;
            return merged as OfferProductEquipmentRow;
          };

          // A repeated selection means "add this quantity". This also makes
          // the operation safe when the modal opened with a stale cached list.
          const existingLink = await mergeExistingLink();
          if (existingLink) return { data: existingLink };

          // Warianty mogą korzystać z tego samego sprzętu co zakres bazowy,
          // dlatego konflikt rozstrzyga indeks obejmujący product_variant_id.
          if (arg.mode === 'item') {
            const { data, error } = await supabase
              .from('offer_product_equipment')
              .insert({
                ...base,
                equipment_item_id: arg.equipment_item_id,
                equipment_kit_id: null,
              })
              .select('*')
              .single();

            if (error?.code === '23505') {
              const racedLink = await mergeExistingLink();
              if (racedLink) return { data: racedLink };
            }
            if (error) return { error: toRtkError(error) };
            return { data: data as OfferProductEquipmentRow };
          }

          // KIT: brak unique -> insert
          const { data, error } = await supabase
            .from('offer_product_equipment')
            .insert({
              ...base,
              equipment_item_id: null,
              equipment_kit_id: arg.equipment_kit_id,
            })
            .select('*')
            .single();

          if (error?.code === '23505') {
            const racedLink = await mergeExistingLink();
            if (racedLink) return { data: racedLink };
          }
          if (error) return { error: toRtkError(error) };
          return { data: data as OfferProductEquipmentRow };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),

    deleteOfferProductEquipment: builder.mutation<
      { success: true },
      { id: string; productId: string }
    >({
      invalidatesTags: (_res, _err, arg) => [
        { type: 'OfferProductEquipment', id: `PRODUCT:${arg.productId}` },
      ],
      queryFn: async ({ id }) => {
        try {
          const { error } = await supabase.from('offer_product_equipment').delete().eq('id', id);

          if (error) return { error: toRtkError(error) };
          return { data: { success: true } };
        } catch (e) {
          return { error: toRtkError(e) };
        }
      },
    }),
    updateOfferProductEquipment: builder.mutation<
      OfferProductEquipmentRow,
      { id: string; patch: { quantity?: number; is_optional?: boolean; notes?: string | null } }
    >({
      invalidatesTags: (_res, _err, arg) => [{ type: 'OfferProductEquipment', id: arg.id }],
      queryFn: async ({ id, patch }) => {
        const { data, error } = await supabase
          .from('offer_product_equipment')
          .update(patch)
          .eq('id', id)
          .select('*')
          .single();

        if (error) return { error: toRtkError(error) };
        return { data: data as OfferProductEquipmentRow };
      },
    }),
  }),
});

export const {
  useGetOffersQuery,
  useGetOfferByIdQuery,
  useUpdateOfferByIdMutation,
  useDeleteOfferByIdMutation,
  useGetOrganizationsQuery,
  useGetContactsIndividualsQuery,
  useCreateContactIndividualMutation,

  useGetOfferProductsQuery,
  useGetOfferProductCategoriesQuery,

  useGetEquipmentItemsQuery,
  useGetSubcontractorsQuery,

  useCheckOfferCartEquipmentConflictsV2Mutation,
  useCreateOfferWizardMutation,
  useLazyGetOfferByIdQuery,

  useGetOfferProductEquipmentByProductIdQuery,
  useAddOfferProductEquipmentMutation,
  useDeleteOfferProductEquipmentMutation,
  useUpdateOfferProductEquipmentMutation,
} = offerWizardApi;
